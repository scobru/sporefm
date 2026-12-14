// Pure scheduling logic: every listener computes the same "now playing" from the clock.

// Licences SporeFM may broadcast. NC is included: SporeFM is non-commercial (no ads, no paywall).
export const ALLOWED_LICENSES = new Set([
  'public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'cc-by-nc', 'cc-by-nc-sa', 'cc-by-nd', 'cc-by-nc-nd',
]);

export const LICENSE_URLS = {
  'public-domain': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'cc0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'cc-by': 'https://creativecommons.org/licenses/by/4.0/',
  'cc-by-sa': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'cc-by-nc': 'https://creativecommons.org/licenses/by-nc/4.0/',
  'cc-by-nc-sa': 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
  'cc-by-nd': 'https://creativecommons.org/licenses/by-nd/4.0/',
  'cc-by-nc-nd': 'https://creativecommons.org/licenses/by-nc-nd/4.0/',
};

// Turn one TuneCamp /api/catalog/full response into playable tracks. Unknown licence = skipped.
export function tracksFromTunecamp(base, catalog, allowed = ALLOWED_LICENSES) {
  const out = [];
  for (const release of catalog?.releases || []) {
    for (const t of release.tracks || []) {
      const license = t.license ?? release.license;
      const duration = Number(t.duration);
      if (!allowed.has(license) || !(duration > 0) || t.id == null) continue;
      out.push({
        key: `${base}#${t.id}`,
        title: t.title || 'Untitled',
        artist: t.artist_name || t.artistName || release.artistName || release.artist_name || 'Unknown artist',
        album: release.title || '',
        duration,
        license,
        src: `${base}/api/tracks/${t.id}/stream`,
        page: `${base}/#/album/${release.slug || release.id}`,
        source: new URL(base).hostname,
      });
    }
  }
  return out;
}

// Deterministic shuffle (mulberry32 seeded from the channel id) so every listener gets the same order.
export function shuffle(tracks, seedText) {
  let seed = 0;
  for (const c of seedText) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) | 0;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const a = [...tracks].sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Which track is on air at `nowMs`, and how many seconds into it.
export function onAir(playlist, nowMs) {
  const total = playlist.reduce((s, t) => s + t.duration, 0);
  if (!total) return null;
  let pos = (nowMs / 1000) % total;
  for (let i = 0; i < playlist.length; i++) {
    if (pos < playlist[i].duration) return { index: i, offset: pos, track: playlist[i] };
    pos -= playlist[i].duration;
  }
  return { index: 0, offset: 0, track: playlist[0] };
}
