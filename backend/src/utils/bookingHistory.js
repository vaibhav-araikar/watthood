const statuses = new Set(['requested','confirmed','rejected','expired','cancelled','in_progress','completed','no_show']);
const idPattern = /^[a-f0-9]{24}$/;
const invalid = () => Object.assign(new Error('Invalid booking history query'), {status:400});
export function parseHistoryQuery(query) {
  if (!query || Object.keys(query).some(k=>!['as','status','limit','cursor'].includes(k))) throw invalid();
  const {as='driver',status,limit='20',cursor}=query;
  if (!['driver','host'].includes(as) || (status!==undefined&&!statuses.has(status)) || typeof limit!=='string' || !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)) throw invalid();
  let after;
  if (cursor!==undefined) {
    if(typeof cursor!=='string'||cursor.length>128||! /^[A-Za-z0-9_-]+$/.test(cursor)) throw invalid();
    const decoded=Buffer.from(cursor,'base64url').toString('utf8');
    const [date,id,...rest]=decoded.split('|');
    const time=new Date(date);
    if(rest.length||!idPattern.test(id||'')||!Number.isFinite(time.getTime())||time.toISOString()!==date||Buffer.from(decoded).toString('base64url')!==cursor) throw invalid();
    after={createdAt:time,id};
  }
  return {as,status,limit:Number(limit),after};
}
export function historyCursor(record) {
  return Buffer.from(record.createdAt.toISOString()+'|'+String(record._id)).toString('base64url');
}
export function historyFilter(query,ownerId) {
  if(!ownerId) throw invalid();
  const filter={[query.as==='host'?'hostId':'driverId']:ownerId};
  if(query.status) filter.status=query.status;
  if(query.after) filter.$or=[{createdAt:{$lt:query.after.createdAt}},{createdAt:query.after.createdAt,_id:{$lt:query.after.id}}];
  return filter;
}
