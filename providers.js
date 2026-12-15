// Each provider turns one `sources[]` entry of channels.json into normalized tracks:
// { key, title, artist, album, duration (s), license, src, page, source }
// `getJson(url)` is injected so tests can feed recorded responses.
import { licenseFromUrl, parseDuration } from './schedule.js';
import { freetunesTracks } from './freetunes.js';

// Archive file titles often repeat the track number and artist: "703. Artist - Title" -> "Title".
export function cleanTitle(title, artist) {
  let t = title.replace(/^\s*\d{1,4}\s*[.\-_)]\s*/, '').trim();
  const prefix = `${artist} - `;
  if (artist && t.toLowerCase().startsWith(prefix.toLowerCase())) t = t.slice(prefix.length);
  return t.trim() || title;
}

// Archive `subject` is a string or an array, and a single string often holds "a,b;c".
export const firstSubject = (subject) =>
  [subject].flat().filter(Boolean).flatMap(s => String(s).split(/[,;]/)).map(s => s.trim().toLowerCase()).find(Boolean) ?? '';

const q = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString();

export const providers = {
  // TuneCamp federated catalog; licence is per release, repeated on each track since 7.0.2.
  async tunecamp({ url }, getJson) {
    const base = url.replace(/\/+$/, '');
    const catalog = await getJson(`${base}/api/catalog/full`);
    const host = new URL(base).hostname;
    return (catalog.releases || []).flatMap(release => (release.tracks || []).map(t => ({
      key: `tunecamp:${host}:${t.id}`,
      title: t.title || 'Untitled',
      artist: t.artist_name || t.artistName || release.artistName || release.artist_name || 'Unknown artist',
      album: release.title || '',
      duration: parseDuration(t.duration),
      license: t.license ?? release.license ?? null,
      src: `${base}/api/tracks/${t.id}/stream`,
      page: `${base}/releases/${release.slug || release.id}`,
      source: host,
    })));
  },

  // Whole TuneCamp federation: instance list from tunecamp.org's crawler, then each catalog.
  // FreeTunes on Freenet, through the node at FREENET_WS (see freetunes.js).
  freetunes: () => freetunesTracks(),

  async 'tunecamp-network'({ directory = 'https://www.tunecamp.org' }, getJson) {
    const { nodes = [] } = await getJson(`${directory.replace(/\/+$/, '')}/api/network?depth=3`);
    const urls = nodes.filter(n => n.reachable).map(n => n.url);
    const results = await Promise.allSettled(urls.map(url => providers.tunecamp({ url }, getJson)));
    results.forEach((r, i) => r.status === 'rejected' && console.warn(`  tunecamp ${urls[i]}: ${r.reason.message}`));
    return results.flatMap(r => (r.status === 'fulfilled' ? r.value : []));
  },

  // https://developer.jamendo.com/v3.0/tracks — needs JAMENDO_CLIENT_ID.
  async jamendo({ tags, search, limit = 200 }, getJson, env) {
    if (!env.JAMENDO_CLIENT_ID) throw new Error('JAMENDO_CLIENT_ID not set');
    const data = await getJson(`https://api.jamendo.com/v3.0/tracks/?${q({
      client_id: env.JAMENDO_CLIENT_ID, format: 'json', audioformat: 'mp32',
      tags, search, limit: Math.min(limit, 200), order: 'popularity_total', include: 'licenses',
    })}`);
    if (data.headers?.status && data.headers.status !== 'success') throw new Error(`Jamendo: ${data.headers.error_message}`);
    return (data.results || []).map(t => ({
      key: `jamendo:${t.id}`,
      title: t.name,
      artist: t.artist_name,
      album: t.album_name || '',
      duration: parseDuration(t.duration),
      license: licenseFromUrl(t.license_ccurl),
      src: t.audio,
      page: t.shareurl,
      source: 'jamendo.com',
    }));
  },

  // Internet Archive: search items, then list each item's MP3s.
  // `primary: true` keeps only items whose first subject tag is one of the query's `subject:(...)` terms:
  // the most downloaded matches are otherwise multi-genre compilations that land in every channel.
  async archive({ query, items = 20, primary = false }, getJson) {
    const search = await getJson(`https://archive.org/advancedsearch.php?${q({
      q: `(${query}) AND mediatype:audio AND format:"VBR MP3" AND licenseurl:*creativecommons*`,
      'fl[]': primary ? 'identifier,subject' : 'identifier', rows: primary ? 400 : items, 'sort[]': 'downloads desc', output: 'json',
    })}`);
    let docs = search.response?.docs || [];
    if (primary) {
      const terms = new Set([...query.matchAll(/subject:\(([^)]*)\)|subject:(\w+)/g)]
        .flatMap(m => (m[1] ?? m[2]).split(/\s+OR\s+/)).map(t => t.replace(/"/g, '').trim().toLowerCase()));
      docs = docs.filter(d => terms.has(firstSubject(d.subject))).slice(0, items);
    }
    const ids = docs.map(d => d.identifier);
    const metas = await Promise.allSettled(ids.map(id => getJson(`https://archive.org/metadata/${encodeURIComponent(id)}`)));
    return metas.flatMap((r, i) => {
      if (r.status !== 'fulfilled') return [];
      const id = ids[i];
      const md = r.value.metadata || {};
      const seen = new Set();
      return (r.value.files || [])
        .filter(f => f.format === 'VBR MP3' && !seen.has(f.title || f.name) && seen.add(f.title || f.name))
        .map(f => {
          const artist = f.creator || [md.creator].flat()[0] || 'Unknown artist';
          return {
          key: `archive:${id}/${f.name}`,
          title: cleanTitle(f.title || f.name.replace(/\.mp3$/i, ''), artist),
          artist,
          album: [md.title].flat()[0] || '',
          duration: parseDuration(f.length),
          license: licenseFromUrl(md.licenseurl),
          src: `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(f.name)}`,
          page: `https://archive.org/details/${encodeURIComponent(id)}`,
          source: 'archive.org',
          };
        });
    });
  },

  // ccMixter query API (no CORS: build-time only).
  async ccmixter({ tags, limit = 100 }, getJson) {
    const rows = await getJson(`https://ccmixter.org/api/query?${q({ f: 'json', tags, limit, sort: 'rank' })}`);
    return (rows || []).flatMap(u => {
      const f = (u.files || []).find(x => x.file_format_info?.mime_type === 'audio/mpeg');
      if (!f) return [];
      return [{
        key: `ccmixter:${u.upload_id}`,
        title: u.upload_name,
        artist: u.user_real_name || u.user_name,
        album: '',
        duration: parseDuration(f.file_format_info.ps),
        license: licenseFromUrl(u.license_url),
        src: f.download_url,
        page: u.file_page_url,
        source: 'ccmixter.org',
      }];
    });
  },

  // https://api.openverse.org/v1/audio/ — anonymous is rate-limited; fine for a daily build.
  async openverse({ q: query, limit = 100 }, getJson) {
    const data = await getJson(`https://api.openverse.org/v1/audio/?${q({
      q: query, page_size: Math.min(limit, 20), license_type: 'all-cc', // anonymous max page size is 20
    })}`);
    return (data.results || []).map(t => ({
      key: `openverse:${t.id}`,
      title: t.title,
      artist: t.creator || 'Unknown artist',
      album: t.audio_set?.title || '',
      duration: (t.duration || 0) / 1000, // Openverse gives milliseconds
      license: t.license === 'pdm' || t.license === 'cc0' ? 'cc0' : `cc-${t.license}`,
      src: t.url,
      page: t.foreign_landing_url,
      source: t.source || 'openverse',
    }));
  },
};
