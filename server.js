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
const seen = new Map();        // "ip|room" -> آخر مرة دخل الروم دي (الرجوع مش محاولة جديدة)
const RETURN_MS = 10 * 60000;  // الرجوع لنفس الروم خلال ١٠ دقايق = نفس الجهاز بيكمل، مش محاولة
function joinAllowed(ip, room) {
  const now = Date.now();
  const key = ip + '|' + room;
  const prev = seen.get(key) || 0;
  seen.set(key, now);
  const returning = prev > 0 && now - prev < RETURN_MS;
  if (returning) return true;                    // نفس الجهاز راجع لنفس الروم: مسموح دايماً، ومش بيتحسب
  const until = blocked.get(ip) || 0;
  if (until > now) return false;                 // محظور ومحاولة روم جديدة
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
  for (const [k, t] of seen) if (now - t > RETURN_MS * 2) seen.delete(k);
}, 60000).unref();
let frames = 0, bytes = 0;
const STATS_KEY = process.env.STATS_KEY || 'isma3ni-owner-7f3q';
const AGG = { rooms: 0, sessions: 0, bursts: 0, framesOut: 0, blocked: 0, since: Date.now(),
  talkSec: 0, sessionsClient: 0, framesSent: 0, framesRecv: 0, decryptBad: 0, resends: 0, reconnects: 0, relayMode: 0, directMode: 0, receiptFails: 0 };

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/presence') {
    const room = (u.searchParams.get('room') || '').toUpperCase().slice(0, 8);
    const set = rooms.get(room) || new Set();
    const count = [...set].filter(w => w.readyState === 1).length;
    res.writeHead(200, {'content-type':'application/json','access-control-allow-origin':'*','cache-control':'no-store'});
    return res.end(JSON.stringify({ count }));   // العدد بس: أسماء الناس مش متاحة من بره
  }
  if (u.pathname === '/stat' && req.method === 'POST') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 2000) req.destroy(); });
    req.on('end', () => {
      try {
        const d = JSON.parse(body || '{}');
        const n = (v, max) => Math.max(0, Math.min(max || 1e9, Number(v) || 0));
        AGG.sessionsClient++;
        AGG.talkSec += n(d.dur, 86400);
        AGG.framesSent += n(d.sent);
        AGG.framesRecv += n(d.recv);
        AGG.decryptBad += n(d.bad);
        AGG.resends += n(d.resends);
        AGG.reconnects += n(d.reconnects);
        AGG.receiptFails += n(d.receiptFails);
        if (d.mode === 'relay') AGG.relayMode++; else AGG.directMode++;
        frames += 0;
      } catch (e) {}
      res.writeHead(204, {'access-control-allow-origin': '*'}); res.end();
    });
    return;
  }
  if (u.pathname === '/stats') {
    if (u.searchParams.get('key') !== STATS_KEY) { res.writeHead(403); return res.end('no'); }
    const up = Math.round((Date.now() - AGG.since) / 1000);
    const data = { roomsCreated: AGG.rooms, sessions: AGG.sessions, bursts: AGG.bursts, framesIn: frames, bytesIn: bytes,
      liveRooms: rooms.size, liveSockets: wss.clients ? [...wss.clients].filter(w => w.readyState === 1).length : 0,
      blockedJoins: AGG.blocked, uptimeSec: up,
      client: { reports: AGG.sessionsClient, talkSec: AGG.talkSec, framesSent: AGG.framesSent, framesRecv: AGG.framesRecv,
        decryptBad: AGG.decryptBad, resends: AGG.resends, reconnects: AGG.reconnects, receiptFails: AGG.receiptFails,
        relayMode: AGG.relayMode, directMode: AGG.directMode } };
    const okRate = AGG.framesSent ? (100 * (AGG.framesSent - AGG.decryptBad) / AGG.framesSent).toFixed(2) : '—';
    const html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>أرقام الخط</title><style>body{background:#080d11;color:#e8f2ee;font:16px/1.5 system-ui;margin:0;padding:22px}
h1{font-size:20px;margin:0 0 4px}p.s{color:#7d8f89;font-size:12px;margin:0 0 18px}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}div.c{background:#0f171b;border:1px solid #1b2a2f;border-radius:14px;padding:12px}
b{display:block;font-size:22px;color:#3bf0b0;font-variant-numeric:tabular-nums}span{font-size:11.5px;color:#8fa39d}
pre{background:#0f171b;border:1px solid #1b2a2f;border-radius:12px;padding:10px;font-size:11px;overflow:auto;color:#9fb3ad}</style>
<h1>أرقام الخط</h1><p class="s">عدادات مجمّعة بس — مفيش أسماء ولا صوت ولا عناوين. مدة التشغيل: ${Math.floor(up/3600)}س ${Math.floor(up%3600/60)}د</p>
<div class="grid">
<div class="c"><b>${data.roomsCreated}</b><span>رومات اتفتحت</span></div>
<div class="c"><b>${data.sessions}</b><span>دخول على الريلاي</span></div>
<div class="c"><b>${data.client.reports}</b><span>جلسات اتسجلت من الأجهزة</span></div>
<div class="c"><b>${Math.round(data.client.talkSec/60)}</b><span>دقايق كلام</span></div>
<div class="c"><b>${data.client.framesSent}</b><span>إطار متبعت</span></div>
<div class="c"><b>${data.client.framesRecv}</b><span>إطار وصل</span></div>
<div class="c"><b>${okRate}%</b><span>نسبة الوصول</span></div>
<div class="c"><b>${data.client.decryptBad}</b><span>إطار مش اتفك</span></div>
<div class="c"><b>${data.client.resends}</b><span>إعادة إرسال</span></div>
<div class="c"><b>${data.client.reconnects}</b><span>إعادة اتصال</span></div>
<div class="c"><b>${data.client.receiptFails}</b><span>مرة مسمعكش</span></div>
<div class="c"><b>${data.client.relayMode}/${data.client.directMode}</b><span>ريلاي / مباشر</span></div>
<div class="c"><b>${data.liveRooms}</b><span>رومات شغالة دلوقتي</span></div>
<div class="c"><b>${data.blockedJoins}</b><span>محاولات اتقفلت</span></div>
</div>
<p class="s" style="margin-top:16px">العينة: ${data.client.reports} جلسة و${data.roomsCreated} روم. أي رقم فوق ٣٠ جلسة يبدأ يبقى له معنى؛ أقل من كده مش اتجاه.</p>
<pre>${JSON.stringify(data, null, 1)}</pre></html>`;
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'});
    return res.end(html);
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
  if (!joinAllowed(ip, room)) { AGG.blocked++; try { ws.send(JSON.stringify({ t: 'blocked' })); } catch (e) {} return ws.close(); }
  if (rooms.size >= MAX_ROOMS && !rooms.has(room)) return ws.close();
  if ((rooms.get(room) || { size: 0 }).size >= MAX_ROOM) return ws.close();
  ws.room = room; ws.alive = true; ws.last = Date.now(); ws.budget = MSG_PER_SEC; ws.over = 0;
  if (!rooms.has(room)) { rooms.set(room, new Set()); AGG.rooms++; }
  AGG.sessions++;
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
        if (m.t === 'talk' && m.on) AGG.bursts++;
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
