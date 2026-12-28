// FreeTunes (https://github.com/scobru/freetunes) lives on Freenet: the directory, each release and every audio slice
// are contracts. SporeFM reads them through a Freenet node's WebSocket API (FREENET_WS) and serves each track's
// slices, joined, at /freetunes/<release>/<track>.mp3. Contract ids and shapes are FreeTunes' own (ui/src/lib.ts).
import { ContractKey, FreenetWsApi, GetRequest } from '@freenetorg/freenet-stdlib';

export const DIRECTORY = process.env.FT_DIRECTORY || 'HSd7J53cUMHhakraWyMhWgdPQo3wNhYb6Z4UNx67Bpw';
export const REPORTS = process.env.FT_REPORTS || '2rkGgpjMYSqDg4vnhftCfdqWEVSDjCRS9x5nVdeVwgia';
export const APP_URL = process.env.FT_APP_URL || 'https://freenet-gateway.scobrudot.dev/v1/contract/web/HiAQ4ucHkDKw6ShMa9ipX73h9XxdyGD5cN2DSW78Mqev/';
const TIMEOUT_MS = 45_000;
export const ID_RE = /^[1-9A-HJ-NP-Za-km-z]{43,44}$/;

const withTimeout = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('Freenet request timeout')), TIMEOUT_MS))]);

let api = null; // a promise, so concurrent first reads share one connection
function connect(url) {
  return withTimeout(new Promise((resolve, reject) => {
    const a = new FreenetWsApi(new URL(url), {
      onContractPut() {}, onContractGet() {}, onContractUpdate() {}, onContractUpdateNotification() {},
      onContractNotFound() {}, onDelegateResponse() {},
      onErr: (e) => console.warn('[freenet]', e?.cause ?? e),
      onOpen: () => resolve(a),
      onClose: () => { a.closed = true; reject(new Error('Freenet WebSocket closed')); },
    }, '');
  }));
}

/** A contract's state by instance id, over one shared connection that is reopened after the node restarts. */
export async function getState(instance, url = process.env.FREENET_WS) {
  if (!url) throw new Error('FREENET_WS not set');
  if (!api || (await api.catch(() => ({ closed: true }))).closed) api = connect(url);
  const r = await withTimeout((await api).get(new GetRequest(ContractKey.fromInstanceId(instance), false, false)));
  return Uint8Array.from(r.state);
}
const getText = async (instance) => new TextDecoder().decode(await getState(instance));

/** Listed releases: not taken down, not on the moderator's blocklist (id or owner), no copyright report. */
export function liveReleases(dir, reported = new Set()) {
  const blocked = new Set(dir?.blocked?.list ?? []);
  const blockedOwners = new Set((dir?.blocked?.owners ?? []).filter((o) => typeof o === 'string').map((o) => o.toLowerCase()));
  return Object.entries(dir?.entries ?? {})
    .filter(([id, e]) => {
      if (!e || e.removed || blocked.has(id) || reported.has(id) || !ID_RE.test(id) || typeof e.params !== 'string') return false;
      const owner = e.params.slice(0, 64).toLowerCase();
      return !blockedOwners.has(owner);
    });
}

export function copyrightTargets(reports) {
  const mod = reports?.moderation;
  const dismissedKeys = new Set(Array.isArray(mod?.dismissed_keys) ? mod.dismissed_keys : []);
  const dismissedTargets = new Set(Array.isArray(mod?.dismissed_targets) ? mod.dismissed_targets : []);
  const banned = new Set(Array.isArray(mod?.banned_identities) ? mod.banned_identities.filter((b) => typeof b === 'string').map((b) => b.toLowerCase()) : []);
  return new Set(
    Object.entries(reports?.reports ?? {})
      .filter(([key, e]) => {
        if (!e || e.kind !== 'copyright' || typeof e.target !== 'string') return false;
        if (dismissedKeys.has(key) || dismissedTargets.has(e.target)) return false;
        if (typeof e.a === 'string' && banned.has(e.a.toLowerCase())) return false;
        return true;
      })
      .map(([, e]) => e.target),
  );
}

// release instance -> its tracks' audio slices, filled by the provider; the stream route serves only these.
export const catalog = new Map();

/** One release state as SporeFM tracks; a tombstone or unparsable state gives none. */
export function releaseTracks(instance, params, state, into = catalog) {
  let m;
  try { m = JSON.parse(JSON.parse(state).meta_json); } catch { return []; }
  if (m.deleted || !Array.isArray(m.tracks)) return [];
  const tracks = [];
  m.tracks.forEach((t, i) => {
    // parity slices (Reed-Solomon) are for repairing a lost slice; playback needs only the data slices, in order
    const chunks = (t?.chunks ?? []).filter((c) => !c.is_parity && ID_RE.test(c.a) && c.n > 0);
    if (!chunks.length) return;
    into.set(`${instance}/${i}`, chunks.map((c) => ({ a: c.a, n: c.n })));
    tracks.push({
      key: `freetunes:${instance}/${i}`,
      title: String(t.title || 'Untitled'),
      artist: String(m.artist || 'Unknown artist'),
      album: String(m.title || ''),
      duration: chunks.reduce((s, c) => s + (c.ms || 0), 0) / 1000,
      license: m.license ?? null,
      src: `/freetunes/${instance}/${i}.mp3`,
      page: `${APP_URL}#/r/${instance}.${params}/${i}`,
      source: 'FreeTunes',
    });
  });
  return tracks;
}

/** Every listed FreeTunes track. A release that cannot be read is skipped. */
export async function freetunesTracks() {
  const [dir, reports] = await Promise.all([getText(DIRECTORY), getText(REPORTS).catch(() => '{}')]);
  const releases = liveReleases(JSON.parse(dir), copyrightTargets(JSON.parse(reports)));
  const out = [], next = new Map();
  for (const [instance, e] of releases) {
    try { out.push(...releaseTracks(instance, e.params, await getText(instance), next)); }
    catch (err) { console.warn(`  freetunes ${instance}: ${err.message}`); }
  }
  // swap in one go: a release taken down since the last build stops being served
  catalog.clear();
  for (const [k, v] of next) catalog.set(k, v);
  return out;
}

// Recently served slices, so listeners on the same track do not each refetch it from the node.
const cache = new Map();
const CACHE_SLICES = 64; // about 32 MB at FreeTunes' ~512 KB slices
async function slice(addr) {
  if (cache.has(addr)) return cache.get(addr);
  const bytes = await getState(addr);
  cache.set(addr, bytes);
  if (cache.size > CACHE_SLICES) cache.delete(cache.keys().next().value);
  return bytes;
}

/** Serve a catalogued track, honouring one byte range so the player can seek to the scheduled second. */
export async function serveTrack(id, rangeHeader, res, fetchSlice = slice) {
  const chunks = catalog.get(id);
  if (!chunks) return res.writeHead(404).end('Not found');
  const total = chunks.reduce((s, c) => s + c.n, 0);
  let start = 0, end = total - 1;
  const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), total - 1); }
    else start = Math.max(0, total - Number(m[2]));
    if (start > end || start >= total) return res.writeHead(416, { 'content-range': `bytes */${total}` }).end();
  }
  res.writeHead(m ? 206 : 200, {
    'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'content-length': end - start + 1,
    'cache-control': 'public, max-age=86400', ...(m && { 'content-range': `bytes ${start}-${end}/${total}` }),
  });
  let off = 0;
  for (const c of chunks) {
    const from = off, to = off + c.n - 1;
    off += c.n;
    if (to < start) continue;
    if (from > end || res.destroyed) break;
    const bytes = await fetchSlice(c.a);
    res.write(bytes.subarray(Math.max(0, start - from), Math.min(c.n, end - from + 1)));
  }
  res.end();
}
