// SporeFM server: serves the site and refreshes playlists on a timer.
// Usage: PORT=8080 REFRESH_HOURS=6 JAMENDO_CLIENT_ID=... node server.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';
import { createLiveRegistry } from './live.js';
import { createChat } from './chat.js';
import { serveTrack } from './freetunes.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const REFRESH_MS = Number(process.env.REFRESH_HOURS || 6) * 3600_000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
// Only these are public; server code, package files and dotfiles are not served.
const PUBLIC = /^\/(index\.html|app\.js|schedule\.js|style\.css|channels\.json|playlists\/[\w-]+\.json|icons\/[\w-]+\.svg|fonts\/[\w-]+\.woff2)$/;
// Spore's landing page and browser radio listener, built into site/ by the Dockerfile.
const SITE = /^\/(spore|listen)(\/|$)/;

const live = createLiveRegistry();
const chat = createChat();
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type' };

// Behind CapRover/nginx the client is the last X-Forwarded-For hop (earlier hops are client-supplied).
const clientIp = (req) => (req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;

async function readJson(req, limit = 8192) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    if ((size += c.length) > limit) throw new Error('too large');
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function handleLive(req, res) {
  const json = (status, body) => res.writeHead(status, { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));
  if (req.method === 'OPTIONS') return res.writeHead(204, CORS).end();
  if (req.method === 'GET') return json(200, { stations: live.list() });
  if (req.method !== 'POST') return json(405, { error: 'method not allowed' });
  let body;
  try { body = await readJson(req); } catch { return json(400, { error: 'bad body' }); }
  const [status, message] = live.announce(body, clientIp(req));
  return json(status, status === 200 ? { ok: message } : { error: message });
}

async function handleChat(req, res) {
  if (req.method === 'POST') {
    let body;
    try { body = await readJson(req, 2048); } catch { return res.writeHead(400).end(); }
    const [status, message] = chat.post(body, clientIp(req));
    return res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ [status === 200 ? 'ok' : 'error']: message }));
  }
  if (req.method !== 'GET') return res.writeHead(405).end();
  // Server-sent events; X-Accel-Buffering stops nginx (CapRover) from holding them back.
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  const leave = chat.join({ send: (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`) });
  if (!leave) return res.end();
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000); // keeps proxies from closing idle streams
  req.on('close', () => { clearInterval(ping); leave(); });
}

let building = false;
async function refresh() {
  if (building) return;
  building = true;
  try { await build(); } catch (e) { console.error('playlist build failed:', e); } finally { building = false; }
}

http.createServer(async (req, res) => {
  if (req.url.split('?')[0] === '/api/chat') return handleChat(req, res).catch(() => res.writeHead(500).end());
  if (req.url.split('?')[0] === '/api/live') return handleLive(req, res).catch(() => res.writeHead(500).end());
  const ft = /^\/freetunes\/([1-9A-HJ-NP-Za-km-z]{43,44}\/\d{1,2})\.mp3$/.exec(req.url.split('?')[0]);
  if (ft && req.method === 'GET') return serveTrack(ft[1], req.headers.range, res).catch((e) => {
    console.warn('freetunes stream:', e.message);
    if (!res.headersSent) res.writeHead(502).end(); else res.destroy();
  });
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (req.method !== 'GET') throw new Error('not public');
    // Both are relative-path static sites: they need the trailing slash.
    if (/^\/(spore|listen)$/.test(path)) return res.writeHead(301, { location: `${path}/` }).end();
    const site = SITE.test(path);
    const file = path === '/' ? '/index.html' : site && path.endsWith('/') ? `${path}index.html` : path;
    if (!site && !PUBLIC.test(file)) throw new Error('not public');
    // normalize() has already resolved any '..', so site paths stay inside site/.
    const body = await readFile(join(root, site ? 'site' : '', file));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, () => console.log(`SporeFM on http://localhost:${PORT}, playlists refresh every ${REFRESH_MS / 3600_000}h`));

refresh();
setInterval(refresh, REFRESH_MS);
