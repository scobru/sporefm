// Live Spore stations announced by Spore clients (POST /api/live, or /api/unlisted to stay off the public list).
// Stations are kept in memory; who owns a room outlives the broadcast, so its short link (/r/<room>) can't be taken over.
import { createHash } from 'node:crypto';

export const TTL_MS = 90_000;        // Spore beats every 30s: 3 missed beats = off air
const MAX_STATIONS = 200;
const MAX_OWNERS = 10_000;
const OWNER_TTL_MS = 180 * 86_400_000; // a room unused this long is free again
const OWNER_TOUCH_MS = 86_400_000;      // how often a room in use is re-dated (and saved)
export const ROOM = /^[\w-]{3,64}$/;
const RATE = { windowMs: 60_000, max: 20 }; // per IP; a station needs 2/min

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const hash = (s) => createHash('sha256').update(s).digest('hex');

// `saved`: what onOwners last got, [[room, { hash, ts }], ...], least recently used first.
export function createLiveRegistry(now = () => Date.now(), { saved = [], onOwners = () => {} } = {}) {
  const stations = new Map(); // room -> station
  const owners = new Map(saved); // room -> { hash: sha256(secret), ts }: only the first announcer may update it
  const hits = new Map();     // ip -> { start, count }

  const sweep = () => {
    const t = now();
    for (const [room, s] of stations) if (t - s.ts > TTL_MS) stations.delete(room);
    for (const [room, o] of owners) {
      if (t - o.ts <= OWNER_TTL_MS) break; // the rest were used later
      owners.delete(room);
    }
    for (const [ip, h] of hits) if (t - h.start > RATE.windowMs) hits.delete(ip);
  };

  function own(room, secretHash) {
    const owner = owners.get(room);
    if (owner && now() - owner.ts < OWNER_TOUCH_MS) return;
    owners.delete(room); // re-added at the end: the map stays in order of use
    if (owners.size >= MAX_OWNERS) owners.delete([...owners.keys()].find((r) => !stations.has(r)));
    owners.set(room, { hash: secretHash, ts: now() });
    onOwners([...owners]);
  }

  // Returns [httpStatus, message]. `body` is untrusted JSON from the internet.
  function announce(body, ip, unlisted = false) {
    sweep();
    const h = hits.get(ip) || { start: now(), count: 0 };
    hits.set(ip, h);
    if (++h.count > RATE.max) return [429, 'too many requests'];

    if (!body || typeof body !== 'object') return [400, 'bad body'];
    const room = text(body.room, 64);
    const secret = text(body.secret, 128);
    if (!ROOM.test(room) || secret.length < 16) return [400, 'bad room or secret'];

    const owner = owners.get(room);
    if (owner && owner.hash !== hash(secret)) return [403, 'room belongs to another install'];

    if (body.live === false) { stations.delete(room); return [200, 'off air']; }

    const link = text(body.link, 100);
    const invite = text(body.invite, 4096);
    if (link && !/^spore:radio:[\w-]+$/.test(link)) return [400, 'bad link'];
    if (invite && !/^lp2p:[A-Za-z0-9+/=]+$/.test(invite)) return [400, 'bad invite'];
    if (!link && !invite) return [400, 'nothing to listen to'];
    if (!stations.has(room) && stations.size >= MAX_STATIONS) return [503, 'directory full'];

    own(room, hash(secret));
    stations.set(room, {
      name: text(body.station_name, 80) || 'Spore station',
      dj: text(body.dj_name, 60),
      genre: text(body.genre, 80),
      nowPlaying: text(body.now_playing, 200),
      spore: link,
      lp2p: invite,
      unlisted,
      ts: now(),
    });
    return [200, unlisted ? 'unlisted' : 'listed'];
  }

  function list() {
    sweep();
    return [...stations.values()].filter((s) => !s.unlisted).sort((a, b) => a.name.localeCompare(b.name));
  }

  // One station by room, listed or not: what a short link opens. Undefined when off air.
  function get(room) {
    sweep();
    return stations.get(room);
  }

  return { announce, list, get };
}
