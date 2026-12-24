import {createServer} from 'node:https';
import {get} from 'node:http';
import {once} from 'node:events';
import {isHealthResponse} from '../shared/index.js';

// Local rehearsal only. The two authorities share a TLS port, never a file map.
export const customer = 'app.example.test';
export const admin = 'admin.example.test';
// Only the two fixed test profiles are accepted. No hostname comes from a ZIP.
export function routingHosts(profile='local') {
  if (profile==='local') return [customer,admin];
  if (profile==='package') return ['app.stage.example.test','admin.stage.example.test'];
  throw new Error('Unknown local routing profile');
}
const health = '/api/v1/health';
const pages = new Set(['/', '/login', '/register', '/verify', '/forgot-password', '/reset-password',
  '/discover', '/notifications', '/bookings', '/host/bookings', '/account', '/account/profile',
  '/account/security', '/account/devices', '/account/notifications', '/account/preferences',
  '/account/vehicles', '/account/host', '/account/chargers']);
const detail = /^\/(?:book\/[a-f0-9]{24}|bookings\/[a-f0-9]{24}(?:\/charging)?|host\/bookings\/[a-f0-9]{24}\/charging)$/;
const types = {js:'text/javascript',css:'text/css',woff2:'font/woff2',svg:'image/svg+xml',html:'text/html'};

export function route(host,method,raw) {
  if (![customer,admin].includes(host) || typeof raw !== 'string' || raw.length > 4096) return null;
  if (raw === health && method === 'GET') return 'health';
  if (method !== 'GET' && method !== 'HEAD') return null;
  // Match the raw path before a browser URL parser could normalize dot segments.
  const path = raw.split('?',1)[0];
  if (path === '/' || (host === customer && (pages.has(path) || detail.test(path)))) return 'index.html';
  if (host === customer && path === '/favicon.svg') return 'favicon.svg';
  if (/^\/assets\/wh-jakarta-(?:latin|latin-ext|vietnamese)-[A-Za-z0-9_-]{8,}\.woff2$/.test(path)) return path.slice(1);
  if (/^\/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(path)) return path.slice(1);
  return null;
}

export function validHealth(status,body) {
  if (![200,503].includes(status) || !isHealthResponse(body) || body.success !== (status === 200)) return false;
  if (Object.keys(body).sort().join(',') !== 'database,message,success,timestamp') return false;
  return body.message === (body.success ? 'WattHood backend is running' : 'Database is unavailable') &&
    new Date(body.timestamp).toISOString() === body.timestamp;
}

// The only upstream request is a fixed credential-free GET on the same machine.
function probe(port) {
  return new Promise((resolve,reject) => {
    const request = get({hostname:'127.0.0.1',port,path:health,agent:false,signal:AbortSignal.timeout(4000)},res => {
      res.on('error',reject);
      if (!/^application\/json(?:;|$)/i.test(res.headers['content-type'] ?? '') ||
          res.headers['set-cookie'] || res.headers.location) {
        res.destroy();
        return reject(new Error('Unexpected upstream headers'));
      }
      let text = '';
      res.setEncoding('utf8');
      res.on('data',chunk => {
        text += chunk;
        if (Buffer.byteLength(text) > 2048) res.destroy(new Error('Oversized upstream response'));
      });
      res.on('end',() => {
        try {
          const body = JSON.parse(text);
          if (!validHealth(res.statusCode,body)) throw new Error('Invalid health');
          resolve({status:res.statusCode,body});
        } catch (error) { reject(error); }
      });
    });
    request.on('error',reject);
  });
}

export async function openRouting({cert,key,frontend,adminFiles,port,offline=false,profile='local'}) {
  const hosts=routingHosts(profile);
  if (offline === true ? port !== undefined : (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error('Invalid loopback port');
  const server = createServer({cert,key,minVersion:'TLSv1.2'},async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    function json(status,body = {success:false,message:'Not found'}) {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(body));
    }
    const index = hosts.indexOf(req.socket.servername);
    const authority = req.socket.servername+':'+req.socket.localPort;
    if (index < 0 || req.headers.host !== authority ||
        req.headersDistinct.host?.length !== 1) return json(421);
    const host = index === 0 ? customer : admin;
    if (req.headers.origin && req.headers.origin !== 'https://'+authority) return json(403);
    // These local denials never parse or forward form bodies to Express.
    if (req.method === 'POST') {
      const login = host === customer ? '/api/v1/auth/login' : '/api/v1/admin/auth/login';
      if (req.url === login || (host === customer && req.url === '/api/v1/auth/refresh')) {
        res.setHeader('Connection','close');
        const message = req.url === login ? 'Sign-in is disabled in this preview.' : 'Session recovery is disabled in this preview.';
        return json(404,{success:false,message});
      }
    }
    if (req.headers['transfer-encoding'] || (req.headers['content-length'] ?? '0') !== '0') return json(400);
    if (req.method === 'GET' && req.url === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }
    const file = route(host,req.method,req.url);
    if (!file) return json(404);
    if (file === 'health') {
      if (offline === true) return json(502,{success:false,message:'Health unavailable'});
      try {
        const reply = await probe(port);
        return json(reply.status,reply.body);
      } catch {
        return json(502,{success:false,message:'Health unavailable'});
      }
    }
    const bytes = (host === customer ? frontend : adminFiles).get(file);
    if (!bytes) return json(404);
    if (file.startsWith('assets/')) res.setHeader('Cache-Control','public, max-age=31536000, immutable');
    res.writeHead(200,{'Content-Type':types[file.split('.').at(-1)]+'; charset=utf-8','Content-Length':bytes.length});
    res.end(req.method === 'HEAD' ? undefined : bytes);
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {port:server.address().port,stop:() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  })};
}
