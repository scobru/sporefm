import test from 'node:test';
import assert from 'node:assert/strict';
import { DIRECTORY, REPORTS, catalog, copyrightTargets, liveReleases, releaseTracks, serveTrack } from './freetunes.js';

const A = 'A'.repeat(44), B = 'B'.repeat(44), C = 'C'.repeat(44), D = 'D'.repeat(44), R = 'R'.repeat(44), E = 'E'.repeat(44);
const state = (meta) => JSON.stringify({ meta_json: JSON.stringify(meta) });

test('default FreeTunes contract IDs point to hardened directory and reports', () => {
  assert.equal(DIRECTORY, 'HSd7J53cUMHhakraWyMhWgdPQo3wNhYb6Z4UNx67Bpw');
  assert.equal(REPORTS, '2rkGgpjMYSqDg4vnhftCfdqWEVSDjCRS9x5nVdeVwgia');
});

test('liveReleases drops removed, blocked, owner-banned and copyright-reported releases', () => {
  const goodOwner = 'aa'.repeat(32);
  const bannedOwner = 'bb'.repeat(32);
  const dir = {
    entries: {
      [A]: { params: goodOwner + '11'.repeat(16) },
      [B]: { params: goodOwner + '11'.repeat(16), removed: true },
      [C]: { params: goodOwner + '11'.repeat(16) },
      [D]: { params: bannedOwner.toUpperCase() + '11'.repeat(16) },
      [R]: { params: goodOwner + '11'.repeat(16) },
      [E]: { params: goodOwner + '11'.repeat(16) },
    },
    blocked: { list: [C], owners: [bannedOwner] },
  };
  const reported = copyrightTargets({
    reports: {
      x: { kind: 'copyright', target: R, a: 'cc'.repeat(32) },
      y: { kind: 'other', target: A, a: 'cc'.repeat(32) },
      dk: { kind: 'copyright', target: E, a: 'cc'.repeat(32) },
      dt: { kind: 'copyright', target: A, a: 'cc'.repeat(32) },
      bi: { kind: 'copyright', target: E, a: 'DD'.repeat(32) },
    },
    moderation: {
      dismissed_keys: ['dk'],
      dismissed_targets: [A],
      banned_identities: ['dd'.repeat(32)],
    },
  });
  assert.deepEqual([...reported], [R]);
  assert.deepEqual(liveReleases(dir, reported).map(([id]) => id), [A, E]);
});

test('releaseTracks keeps data slices in order and skips tombstones', () => {
  const into = new Map();
  const tracks = releaseTracks(R, 'pp', state({
    title: 'LP', artist: 'Ar', license: 'cc-by', tracks: [
      { title: 'One', chunks: [{ a: A, ms: 1000, n: 3 }, { a: C, ms: 0, n: 9, is_parity: true }, { a: B, ms: 500, n: 2 }] },
      { title: 'Empty', chunks: [] },
    ],
  }), into);
  assert.equal(tracks.length, 1);
  assert.deepEqual({ ...tracks[0], page: undefined }, {
    key: `freetunes:${R}/0`, title: 'One', artist: 'Ar', album: 'LP', duration: 1.5, license: 'cc-by',
    src: `/freetunes/${R}/0.mp3`, page: undefined, source: 'FreeTunes',
  });
  assert.match(tracks[0].page, new RegExp(`#/r/${R}\\.pp/0$`));
  assert.deepEqual(into.get(`${R}/0`), [{ a: A, n: 3 }, { a: B, n: 2 }]);
  assert.deepEqual(releaseTracks(R, 'pp', state({ deleted: true }), new Map()), []);
  assert.deepEqual(releaseTracks(R, 'pp', 'not json', new Map()), []);
});

const fakeRes = () => {
  const r = { body: [], writeHead(s, h) { r.status = s; r.headers = h; return r; }, write(b) { r.body.push(...b); }, end(b) { if (b) r.body.push(...Buffer.from(b)); r.done = true; return r; } };
  return r;
};
const slices = { [A]: Uint8Array.from([1, 2, 3]), [B]: Uint8Array.from([4, 5]) };

test('serveTrack joins slices and answers byte ranges across them', async () => {
  catalog.set('t/0', [{ a: A, n: 3 }, { a: B, n: 2 }]);
  const fetchSlice = async (a) => slices[a];
  let res = fakeRes();
  await serveTrack('t/0', undefined, res, fetchSlice);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [1, 2, 3, 4, 5]);
  res = fakeRes();
  await serveTrack('t/0', 'bytes=2-3', res, fetchSlice);
  assert.equal(res.status, 206);
  assert.equal(res.headers['content-range'], 'bytes 2-3/5');
  assert.deepEqual(res.body, [3, 4]);
  res = fakeRes();
  await serveTrack('t/0', 'bytes=-2', res, fetchSlice);
  assert.deepEqual(res.body, [4, 5]);
  res = fakeRes();
  await serveTrack('t/0', 'bytes=9-', res, fetchSlice);
  assert.equal(res.status, 416);
  res = fakeRes();
  await serveTrack('nope/0', undefined, res, fetchSlice);
  assert.equal(res.status, 404);
});
