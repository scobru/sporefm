import test from 'node:test';
import assert from 'node:assert/strict';
import { shuffle, onAir, licenseFromUrl, parseDuration } from './schedule.js';
import { providers } from './providers.js';
import { clean } from './build.mjs';

// Fake getJson: returns the fixture whose key is contained in the requested URL.
const fake = (fixtures) => async (url) => {
  const hit = Object.keys(fixtures).find(k => url.includes(k));
  if (!hit) throw new Error(`unexpected ${url}`);
  return fixtures[hit];
};

test('licence and duration parsing', () => {
  assert.equal(licenseFromUrl('http://creativecommons.org/licenses/by-nc-nd/3.0/'), 'cc-by-nc-nd');
  assert.equal(licenseFromUrl('https://creativecommons.org/publicdomain/zero/1.0/'), 'cc0');
  assert.equal(licenseFromUrl('https://example.com/all-rights'), null);
  assert.equal(parseDuration('262.28'), 262.28);
  assert.equal(parseDuration('04:22'), 262);
  assert.equal(parseDuration('1:02:03'), 3723);
  assert.equal(parseDuration('n/a'), 0);
});

test('tunecamp: tracks inherit release licence; clean drops copyright and unknown', async () => {
  const tracks = await providers.tunecamp({ url: 'https://tc.example/' }, fake({
    '/api/catalog/full': { releases: [
      { id: 1, slug: 'cc', title: 'CC', artistName: 'A', license: 'cc-by-sa', tracks: [{ id: 10, title: 'x', duration: 100 }] },
      { id: 2, title: 'Closed', license: 'copyright', tracks: [{ id: 20, title: 'z', duration: 60 }] },
      { id: 3, title: 'Unknown', license: null, tracks: [{ id: 30, title: 'w', duration: 60 }] },
    ] },
  }));
  const kept = clean(tracks);
  assert.deepEqual(kept.map(t => t.key), ['tunecamp:tc.example:10']);
  assert.equal(kept[0].src, 'https://tc.example/api/tracks/10/stream');
  assert.equal(kept[0].page, 'https://tc.example/releases/cc');
});

test('archive: one entry per title, licence from item, src under /download', async () => {
  const tracks = await providers.archive({ query: 'subject:ambient', items: 1 }, fake({
    'advancedsearch.php': { response: { docs: [{ identifier: 'ca015_va_cs' }] } },
    '/metadata/ca015_va_cs': {
      metadata: { title: 'Comp', creator: 'Various', licenseurl: 'http://creativecommons.org/licenses/by-nc-nd/3.0/' },
      files: [
        { name: '101 a.mp3', format: 'VBR MP3', length: '262.28', title: '101 a', creator: 'Etat Des Stocks' },
        { name: '101 a_vbr.mp3', format: 'VBR MP3', length: '04:22', title: '101 a', creator: 'Etat Des Stocks' },
        { name: 'cover.jpg', format: 'JPEG' },
      ],
    },
  }));
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].license, 'cc-by-nc-nd');
  assert.equal(tracks[0].src, 'https://archive.org/download/ca015_va_cs/101%20a.mp3');
  assert.equal(tracks[0].artist, 'Etat Des Stocks');
});

test('ccmixter: mp3 file, ps duration, licence url', async () => {
  const tracks = await providers.ccmixter({ tags: 'ambient' }, fake({
    'api/query': [{
      upload_id: 71567, upload_name: 'Weather Station', user_name: 'Javolenus', user_real_name: 'Javolenus',
      license_url: 'https://creativecommons.org/licenses/by-nc/4.0/', file_page_url: 'https://ccmixter.org/files/Javolenus/71567',
      files: [{ download_url: 'https://ccmixter.org/content/Javolenus/a.mp3', file_format_info: { mime_type: 'audio/mpeg', ps: '8:00' } }],
    }],
  }));
  assert.deepEqual([tracks[0].duration, tracks[0].license], [480, 'cc-by-nc']);
});

test('jamendo needs a client id', async () => {
  await assert.rejects(providers.jamendo({ tags: 'ambient' }, fake({}), {}), /JAMENDO_CLIENT_ID/);
});

test('shuffle is deterministic per seed and input order', () => {
  const t = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }];
  assert.deepEqual(shuffle(t, 'ambient'), shuffle([...t].reverse(), 'ambient'));
});

test('onAir walks the loop by wall clock', () => {
  const pl = [{ duration: 100 }, { duration: 50 }];
  assert.deepEqual([onAir(pl, 0).index, onAir(pl, 0).offset], [0, 0]);
  assert.deepEqual([onAir(pl, 120_000).index, onAir(pl, 120_000).offset], [1, 20]);
  assert.equal(onAir(pl, 150_000).index, 0); // wraps
  assert.equal(onAir([], 0), null);
});

test('tunecamp-network: reads every reachable instance, survives a dead one', async () => {
  const release = { id: 1, slug: 'r', title: 'R', license: 'cc-by', tracks: [{ id: 5, title: 't', duration: 60 }] };
  const tracks = await providers['tunecamp-network']({}, fake({
    'tunecamp.org/api/network': { nodes: [
      { url: 'https://a.example', reachable: true },
      { url: 'https://dead.example', reachable: true },
      { url: 'https://down.example', reachable: false },
    ] },
    'a.example/api/catalog/full': { releases: [release] },
  }));
  assert.deepEqual(tracks.map(t => t.key), ['tunecamp:a.example:5']);
});

test('clean drops tracks longer than 25 minutes', () => {
  const t = { license: 'cc-by', src: 'x', key: 'k' };
  assert.deepEqual(clean([{ ...t, duration: 300 }, { ...t, key: 'long', duration: 3600 }]).map(x => x.key), ['k']);
});

test('cleanTitle strips track numbers and a repeated artist', async () => {
  const { cleanTitle } = await import('./providers.js');
  assert.equal(cleanTitle('703. Magical Unicellular Music - Kamen Part One', 'Magical Unicellular Music'), 'Kamen Part One');
  assert.equal(cleanTitle('01 - Nakurilah', 'Opa!'), 'Nakurilah');
  assert.equal(cleanTitle('1999', 'Prince'), '1999');
  assert.equal(cleanTitle('Daily Dozen', 'Astat'), 'Daily Dozen');
});
