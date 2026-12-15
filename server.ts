/* «هل تسمعني» — ريلاي صوت. Deno Deploy: مجاني، WebSocket أصلي، بيعدي CGNAT لأنه TLS عادي على 443.
   بيوصّل الإطارات بس؛ مش بيسجّل ومش بيخزّن. */
type Peer = { ws: WebSocket; room: string };
const rooms = new Map<string, Set<Peer>>();
let frames = 0, bytes = 0;

function peersOf(room: string, except: Peer | null) {
  const set = rooms.get(room);
  if (!set) return [];
  return [...set].filter((p) => p !== except);
}

Deno.serve((req: Request) => {
  const url = new URL(req.url);
  if (url.pathname === "/health") {
    return Response.json({ ok: true, rooms: rooms.size, frames, bytes });
  }
  if (url.pathname === "/rtc" || url.pathname === "/") {
    const room = (url.searchParams.get("room") || "").toUpperCase().slice(0, 6);
    if (!room) return new Response("room?", { status: 400 });
    if (req.headers.get("upgrade") !== "websocket") return new Response("ws only", { status: 426 });
    const { socket, response } = Deno.upgradeWebSocket(req);
    const me: Peer = { ws: socket, room };
    socket.onopen = () => {
      if (!rooms.has(room)) rooms.set(room, new Set());
      rooms.get(room)!.add(me);
      try { socket.send(JSON.stringify({ t: "hello", room, peers: peersOf(room, me).length })); } catch (_) {}
      for (const p of peersOf(room, me)) { try { p.ws.send(JSON.stringify({ t: "join" })); } catch (_) {} }
    };
    socket.onmessage = (ev) => {
      const data = ev.data;
      if (typeof data === "string") {
        let m: { t?: string; at?: number };
        try { m = JSON.parse(data); } catch (_) { return; }
        if (m.t === "ping") { try { socket.send(JSON.stringify({ t: "pong", at: m.at })); } catch (_) {} return; }
        for (const p of peersOf(room, me)) { try { p.ws.send(data); } catch (_) {} }
        return;
      }
      const buf = data instanceof ArrayBuffer ? new Uint8Array(data) : data as Uint8Array;
      frames++; bytes += buf.byteLength;
      for (const p of peersOf(room, me)) { try { p.ws.send(buf); } catch (_) {} }
    };
    socket.onclose = () => {
      const set = rooms.get(room);
      if (set) { set.delete(me); if (!set.size) rooms.delete(room); }
      for (const p of peersOf(room, me)) { try { p.ws.send(JSON.stringify({ t: "leave" })); } catch (_) {} }
    };
    socket.onerror = () => {};
    return response;
  }
  return new Response("isma3ni relay", { status: 200 });
});
