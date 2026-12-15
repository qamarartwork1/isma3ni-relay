/* «هل تسمعني» — ريلاي صوت على WebSocket. مجاني بالكامل: بيطلع من التليفون كـ TLS عادي، فبيعدي CGNAT وأي شبكة. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8801;
const MAX_ROOM = 8;            // أقصى عدد في الروم
const MAX_ROOMS = 400;         // أقصى عدد رومات في نفس الوقت
const MSG_PER_SEC = 140;       // إطارات + تحكم في الثانية للسوكت الواحد
const IDLE_MS = 75000;         // سوكت ساكت يتقفل
const JOIN_MAX = 15;            // محاولات دخول في الدقيقة للجهاز الواحد
const JOIN_WINDOW = 60000;
const joins = new Map();       // ip -> { n, t }
const blocked = new Map();     // ip -> وقت فك الحظر
const rooms = new Map(); // code -> Set(ws)

function ipOf(req) {
  const xf = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || (req.socket && req.socket.remoteAddress) || 'x';
}
function joinAllowed(ip) {
  const now = Date.now();
  const until = blocked.get(ip) || 0;
  if (until > now) return false;
  let rec = joins.get(ip);
  if (!rec || now - rec.t > JOIN_WINDOW) { rec = { n: 0, t: now }; joins.set(ip, rec); }
  rec.n++;
  if (rec.n > JOIN_MAX) {
    blocked.set(ip, now + 3 * 60000);
    console.warn('JOIN-BLOCK', ip, rec.n, new Date(now).toISOString());
    return false;
  }
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, r] of joins) if (now - r.t > JOIN_WINDOW * 3) joins.delete(ip);
  for (const [ip, t] of blocked) if (t < now) blocked.delete(ip);
}, 60000).unref();
let frames = 0, bytes = 0;

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/presence') {
    const room = (u.searchParams.get('room') || '').toUpperCase().slice(0, 8);
    const set = rooms.get(room) || new Set();
    const count = [...set].filter(w => w.readyState === 1).length;
    res.writeHead(200, {'content-type':'application/json','access-control-allow-origin':'*','cache-control':'no-store'});
    return res.end(JSON.stringify({ count }));   // العدد بس: أسماء الناس مش متاحة من بره
  }
  if (u.pathname === '/health') { res.writeHead(200, {'content-type':'application/json'}); return res.end(JSON.stringify({ok:true, rooms:rooms.size, frames, bytes})); }
  const f = path.join(__dirname, u.pathname === '/' ? 'relay.html' : u.pathname.replace(/^\/+/, ''));
  fs.readFile(f, (e, b) => {
    if (e) { res.writeHead(404); return res.end('no'); }
    const ext = path.extname(f);
    res.writeHead(200, {'content-type': ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'text/javascript' : 'application/octet-stream'});
    res.end(b);
  });
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8801;
const MAX_ROOM = 8;            // أقصى عدد في الروم
const MAX_ROOMS = 400;         // أقصى عدد رومات في نفس الوقت
const MSG_PER_SEC = 140;       // إطارات + تحكم في الثانية للسوكت الواحد
const IDLE_MS = 75000;         // سوكت ساكت يتقفل
const JOIN_MAX = 15;            // محاولات دخول في الدقيقة للجهاز الواحد
const JOIN_WINDOW = 60000;
const joins = new Map();       // ip -> { n, t }
const blocked = new Map();     // ip -> وقت فك الحظر
const rooms = new Map(); // code -> Set(ws)

function ipOf(req) {
  const xf = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || (req.socket && req.socket.remoteAddress) || 'x';
}
function joinAllowed(ip) {
  const now = Date.now();
  const until = blocked.get(ip) || 0;
  if (until > now) return false;
  let rec = joins.get(ip);
  if (!rec || now - rec.t > JOIN_WINDOW) { rec = { n: 0, t: now }; joins.set(ip, rec); }
  rec.n++;
  if (rec.n > JOIN_MAX) {
    blocked.set(ip, now + 3 * 60000);
    console.warn('JOIN-BLOCK', ip, rec.n, new Date(now).toISOString());
    return false;
  }
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, r] of joins) if (now - r.t > JOIN_WINDOW * 3) joins.delete(ip);
  for (const [ip, t] of blocked) if (t < now) blocked.delete(ip);
}, 60000).unref();
let frames = 0, bytes = 0;

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/presence') {
    const room = (u.searchParams.get('room') || '').toUpperCase().slice(0, 8);
    const set = rooms.get(room) || new Set();
    const count = [...set].filter(w => w.readyState === 1).length;
    res.writeHead(200, {'content-type':'application/json','access-control-allow-origin':'*','cache-control':'no-store'});
    return res.end(JSON.stringify({ count }));   // العدد بس: أسماء الناس مش متاحة من بره
  }
  if (u.pathname === '/health') { res.writeHead(200, {'content-type':'application/json'}); return res.end(JSON.stringify({ok:true, rooms:rooms.size, frames, bytes})); }
  const f = path.join(__dirname, u.pathname === '/' ? 'relay.html' : u.pathname.replace(/^\/+/, ''));
  fs.readFile(f, (e, b) => {
    if (e) { res.writeHead(404); return res.end('no'); }
    const ext = path.extname(f);
    res.writeHead(200, {'content-type': ext === '.html' ? 'text/html; charset=utf-8' : ext === '.js' ? 'text/javascript' : 'application/octet-stream'});
    res.end(b);
  });
});

process.on('uncaughtException', (e) => console.error('UE', e && e.message));
process.on('unhandledRejection', (e) => console.error('UR', e && e.message));
const wss = new WebSocketServer({ server: srv, maxPayload: 1 << 16 });
wss.on('connection', (ws, req) => {
  const u = new URL(req.url, 'http://x');
  const room = (u.searchParams.get('room') || '').toUpperCase().slice(0, 8);
  if (!room) return ws.close();
  const ip = ipOf(req);
  if (!joinAllowed(ip)) { try { ws.send(JSON.stringify({ t: 'blocked' })); } catch (e) {} return ws.close(); }
  if (rooms.size >= MAX_ROOMS && !rooms.has(room)) return ws.close();
  if ((rooms.get(room) || { size: 0 }).size >= MAX_ROOM) return ws.close();
  ws.room = room; ws.alive = true; ws.last = Date.now(); ws.budget = MSG_PER_SEC; ws.over = 0;
  if (!rooms.has(room)) rooms.set(room, new Set());
  rooms.get(room).add(ws);
  const peers = () => [...rooms.get(room)].filter(x => x !== ws && x.readyState === 1);
  ws.send(JSON.stringify({ t: 'hello', room, peers: peers().length }));
  peers().forEach(p => { try { p.send(JSON.stringify({ t: 'join' })); } catch (e) {} });
  ws.on('message', (data, isBinary) => {
    ws.last = Date.now();
    if (ws.budget-- <= 0) { ws.over++; if (ws.over > 60) { try { ws.close(); } catch (e) {} } return; }
    if (!isBinary) { // control
      let m; try { m = JSON.parse(data.toString()); } catch (e) { return; }
      if (m.t === 'ping') return ws.send(JSON.stringify({ t: 'pong', at: m.at }));
      if (m.t === 'hi') { ws.name = String(m.name || '').slice(0, 14); return; }
      peers().forEach(p => { try { p.send(JSON.stringify(m)); } catch (e) {} });   // talk / heard / أي تحكم
      return;
    }
    frames++; bytes += data.length;
    peers().forEach(p => { try { p.send(data, { binary: true }); } catch (e) {} });
  });
  ws.on('pong', () => { ws.alive = true; });
  ws.on('close', () => {
    const set = rooms.get(room); if (set) { set.delete(ws); if (!set.size) rooms.delete(room); }
    try { peers().forEach(p => { try { p.send(JSON.stringify({ t: 'leave' })); } catch (e) {} }); } catch (e) {}
  });
  ws.on('error', () => {});
});
setInterval(() => {
  wss.clients.forEach(ws => {
    if (!ws.alive || (Date.now() - (ws.last || 0)) > IDLE_MS) { try { ws.terminate(); } catch (e) {} return; }
    ws.alive = false; try { ws.ping(); } catch (e) {}
  });
}, 20000);
setInterval(() => { wss.clients.forEach(ws => { ws.budget = MSG_PER_SEC; }); }, 1000);
srv.listen(PORT, () => console.log('relay on ' + PORT));
