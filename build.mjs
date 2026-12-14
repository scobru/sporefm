// Builds playlists/<channel>.json from the sources in channels.json.
// Usage: JAMENDO_CLIENT_ID=... node build.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { providers } from './providers.js';
import { ALLOWED_LICENSES } from './schedule.js';

const getJson = async (url) => {
  const res = await fetch(url, { headers: { 'user-agent': 'SporeFM playlist builder' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
  return res.json();
};

const MAX_TRACK_SECONDS = 25 * 60; // longer items are talks, DJ sets or whole albums, not radio tracks

// Keep only tracks a CC radio may play and a player can schedule.
export function clean(tracks) {
  const seen = new Set();
  return tracks.filter(t =>
    ALLOWED_LICENSES.has(t.license) && t.duration > 0 && t.duration <= MAX_TRACK_SECONDS && t.src && !seen.has(t.key) && seen.add(t.key));
}

const dir = new URL('.', import.meta.url);

export async function build() {
  const { channels } = JSON.parse(await readFile(new URL('channels.json', dir), 'utf8'));
  await mkdir(new URL('playlists/', dir), { recursive: true });
  let failed = 0;
  for (const ch of channels) {
    const all = [];
    for (const src of ch.sources || []) {
      const provider = providers[src.type];
      try {
        if (!provider) throw new Error(`unknown source type "${src.type}"`);
        const tracks = await provider(src, getJson, process.env);
        all.push(...tracks);
        console.log(`${ch.id} ← ${src.type}: ${tracks.length} tracks`);
      } catch (e) {
        failed++;
        console.warn(`${ch.id} ← ${src.type}: FAILED (${e.message}${e.cause ? `: ${e.cause.code || e.cause.message}` : ''})`);
      }
    }
    const tracks = clean(all);
    // Never overwrite a working playlist with an empty one because sources were down.
    if (!tracks.length) { console.warn(`${ch.id}: 0 playable tracks, keeping previous playlist`); continue; }
    await writeFile(new URL(`playlists/${ch.id}.json`, dir), JSON.stringify({ generated: new Date().toISOString(), tracks }, null, 1));
    console.log(`${ch.id}: ${tracks.length} playable tracks written`);
  }
  if (failed) console.warn(`${failed} source(s) failed`);
}

if (import.meta.url === `file://${process.argv[1]}`) build();
