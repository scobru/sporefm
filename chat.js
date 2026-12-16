// Ephemeral listener chat: last messages kept in memory only, pushed to open SSE streams.
export const HISTORY = 50;
const RATE = { windowMs: 10_000, max: 5 }; // per IP
const MAX_CLIENTS = 1000;

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function createChat(now = () => Date.now()) {
  const messages = [];
  const clients = new Set(); // objects with send(event, data)
  const hits = new Map();    // ip -> { start, count }

  const broadcast = (event, data) => { for (const c of clients) c.send(event, data); };
  const online = () => broadcast('online', clients.size);

  // Returns false when full; otherwise registers the client and returns its unsubscribe function.
  function join(client) {
    if (clients.size >= MAX_CLIENTS) return false;
    clients.add(client);
    for (const m of messages) client.send('message', m);
    online();
    return () => { clients.delete(client); online(); };
  }

  // Returns [httpStatus, message]. `body` is untrusted JSON from the internet.
  function post(body, ip) {
    const t = now();
    for (const [k, h] of hits) if (t - h.start > RATE.windowMs) hits.delete(k);
    const h = hits.get(ip) || { start: t, count: 0 };
    hits.set(ip, h);
    if (++h.count > RATE.max) return [429, 'slow down'];
    const msg = text(body?.text, 280);
    if (!msg) return [400, 'empty message'];
    const m = { nick: text(body.nick, 24) || 'listener', text: msg, ts: t };
    messages.push(m);
    if (messages.length > HISTORY) messages.shift();
    broadcast('message', m);
    return [200, 'sent'];
  }

  return { join, post, size: () => clients.size };
}
