// SporeFM server: serves the site and refreshes playlists on a timer.
// Usage: PORT=8080 REFRESH_HOURS=6 JAMENDO_CLIENT_ID=... node server.mjs
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const REFRESH_MS = Number(process.env.REFRESH_HOURS || 6) * 3600_000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
// Only these are public; server code, package files and dotfiles are not served.
const PUBLIC = /^\/(index\.html|app\.js|schedule\.js|style\.css|channels\.json|playlists\/[\w-]+\.json)$/;

let building = false;
async function refresh() {
  if (building) return;
  building = true;
  try { await build(); } catch (e) { console.error('playlist build failed:', e); } finally { building = false; }
}

http.createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = path === '/' ? '/index.html' : path;
    if (req.method !== 'GET' || !PUBLIC.test(file)) throw new Error('not public');
    const body = await readFile(join(root, file));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, () => console.log(`SporeFM on http://localhost:${PORT}, playlists refresh every ${REFRESH_MS / 3600_000}h`));

refresh();
setInterval(refresh, REFRESH_MS);
