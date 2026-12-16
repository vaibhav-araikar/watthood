// Each candidate owns its transaction. A failed candidate must not abort its neighbours.
export async function processExpirationCandidates(candidates, expireOne, limit) {
  let expired=0, failed=0;
  for (const candidate of candidates) {
    try { if (await expireOne(candidate)) expired++; }
    catch { failed++; }
  }
  const last=candidates.at(-1);
  return {examined:candidates.length,expired,failed,nextCursor:candidates.length===limit&&last
    ? {responseDeadline:last.responseDeadline,id:String(last._id)} : null};
}

// Stable ordering across bounded passes; wrap at the end to retry earlier failures.
export function expirationFilter(now, cursor=null) {
  const filter={status:'requested',responseDeadline:{$lte:now}};
  if(cursor!==null) {
    if(!(cursor.responseDeadline instanceof Date)||!Number.isFinite(+cursor.responseDeadline)||typeof cursor.id!=='string'||!/^[a-f0-9]{24}$/i.test(cursor.id)) throw new TypeError('Invalid expiration cursor');
    filter.$or=[{responseDeadline:{$gt:cursor.responseDeadline}},{responseDeadline:cursor.responseDeadline,_id:{$gt:cursor.id}}];
  }
  return filter;
}
