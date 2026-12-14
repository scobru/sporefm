import test from 'node:test';
import assert from 'node:assert/strict';
import { tracksFromTunecamp, shuffle, onAir } from './schedule.js';

const catalog = {
  releases: [
    { id: 1, slug: 'cc', title: 'CC', artistName: 'A', license: 'cc-by-sa',
      tracks: [{ id: 10, title: 'x', duration: 100, license: 'cc-by-sa' }, { id: 11, title: 'y', duration: 50 }] },
    { id: 2, title: 'Closed', license: 'copyright', tracks: [{ id: 20, title: 'z', duration: 60, license: 'copyright' }] },
    { id: 3, title: 'Unknown', license: null, tracks: [{ id: 30, title: 'w', duration: 60, license: null }] },
  ],
};

test('keeps only CC tracks, inheriting the release licence', () => {
  const t = tracksFromTunecamp('https://tc.example', catalog);
  assert.deepEqual(t.map(x => x.key), ['https://tc.example#10', 'https://tc.example#11']);
  assert.equal(t[1].license, 'cc-by-sa');
  assert.equal(t[0].src, 'https://tc.example/api/tracks/10/stream');
});

test('shuffle is deterministic per seed and input order', () => {
  const t = tracksFromTunecamp('https://tc.example', catalog);
  assert.deepEqual(shuffle(t, 'ambient'), shuffle([...t].reverse(), 'ambient'));
});

test('onAir walks the loop by wall clock', () => {
  const pl = [{ duration: 100 }, { duration: 50 }];
  assert.deepEqual([onAir(pl, 0).index, onAir(pl, 0).offset], [0, 0]);
  assert.deepEqual([onAir(pl, 120_000).index, onAir(pl, 120_000).offset], [1, 20]);
  assert.equal(onAir(pl, 150_000).index, 0); // wraps
  assert.equal(onAir([], 0), null);
});
