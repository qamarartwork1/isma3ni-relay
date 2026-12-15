/* «هل تسمعني» — ريلاي صوت على WebSocket. مجاني بالكامل: بيطلع من التليفون كـ TLS عادي، فبيعدي CGNAT وأي شبكة. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8801;
const rooms = new Map(); // code -> Set(ws)
let frames = 0, bytes = 0;

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/presence') {
    const room = (u.searchParams.get('room') || '').toUpperCase().slice(0, 6);
    const set = rooms.get(room) || new Set();
    const names = [...set].filter(w => w.readyState === 1).map(w => w.name || 'حد');
    res.writeHead(200, {'content-type':'application/json','access-control-allow-origin':'*','cache-control':'no-store'});
    return res.end(JSON.stringify({ room, count: names.length, names }));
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
  const room = (u.searchParams.get('room') || '').toUpperCase().slice(0, 6);
  if (!room) return ws.close();
  ws.room = room; ws.alive = true;
  if (!rooms.has(room)) rooms.set(room, new Set());
  rooms.get(room).add(ws);
  const peers = () => [...rooms.get(room)].filter(x => x !== ws && x.readyState === 1);
  ws.send(JSON.stringify({ t: 'hello', room, peers: peers().length }));
  peers().forEach(p => { try { p.send(JSON.stringify({ t: 'join' })); } catch (e) {} });
  ws.on('message', (data, isBinary) => {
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
setInterval(() => { wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch (e) {} }); }, 20000);
srv.listen(PORT, () => console.log('relay on ' + PORT));
