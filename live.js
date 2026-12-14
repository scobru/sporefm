// Live Spore stations announced by Spore clients (POST /api/live), kept in memory.
import { createHash } from 'node:crypto';

export const TTL_MS = 90_000;        // Spore beats every 30s: 3 missed beats = off air
const MAX_STATIONS = 200;
const RATE = { windowMs: 60_000, max: 20 }; // per IP; a station needs 2/min

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const hash = (s) => createHash('sha256').update(s).digest('hex');

export function createLiveRegistry(now = () => Date.now()) {
  const stations = new Map(); // room -> station
  const owners = new Map();   // room -> sha256(secret): only the first announcer may update it
  const hits = new Map();     // ip -> { start, count }

  const sweep = () => {
    const t = now();
    for (const [room, s] of stations) if (t - s.ts > TTL_MS) { stations.delete(room); owners.delete(room); }
    for (const [ip, h] of hits) if (t - h.start > RATE.windowMs) hits.delete(ip);
  };

  // Returns [httpStatus, message]. `body` is untrusted JSON from the internet.
  function announce(body, ip) {
    sweep();
    const h = hits.get(ip) || { start: now(), count: 0 };
    hits.set(ip, h);
    if (++h.count > RATE.max) return [429, 'too many requests'];

    if (!body || typeof body !== 'object') return [400, 'bad body'];
    const room = text(body.room, 64);
    const secret = text(body.secret, 128);
    if (!/^[\w-]{3,64}$/.test(room) || secret.length < 16) return [400, 'bad room or secret'];

    const owner = owners.get(room);
    if (owner && owner !== hash(secret)) return [403, 'room belongs to another install'];

    if (body.live === false) { stations.delete(room); owners.delete(room); return [200, 'unlisted']; }

    const link = text(body.link, 100);
    const invite = text(body.invite, 4096);
    if (link && !/^spore:radio:[\w-]+$/.test(link)) return [400, 'bad link'];
    if (invite && !/^lp2p:[A-Za-z0-9+/=]+$/.test(invite)) return [400, 'bad invite'];
    if (!link && !invite) return [400, 'nothing to listen to'];
    if (!stations.has(room) && stations.size >= MAX_STATIONS) return [503, 'directory full'];

    owners.set(room, owner || hash(secret));
    stations.set(room, {
      name: text(body.station_name, 80) || 'Spore station',
      dj: text(body.dj_name, 60),
      genre: text(body.genre, 80),
      nowPlaying: text(body.now_playing, 200),
      spore: link,
      lp2p: invite,
      ts: now(),
    });
    return [200, 'listed'];
  }

  function list() {
    sweep();
    return [...stations.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  return { announce, list };
}
