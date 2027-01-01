import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveRegistry, TTL_MS } from './live.js';

const station = (extra = {}) => ({
  room: 'sp-abc123', secret: 'a'.repeat(32), live: true, station_name: 'Night Spores', dj_name: 'myco',
  genre: 'ambient', now_playing: 'A - B', link: 'spore:radio:sp-abc123', invite: 'lp2p:eyJwZWVyIjoiMTIifQ==', ...extra,
});

test('lists, then expires after the TTL', () => {
  let t = 0;
  const reg = createLiveRegistry(() => t);
  assert.deepEqual(reg.announce(station(), 'ip'), [200, 'listed']);
  assert.equal(reg.list()[0].lp2p, 'lp2p:eyJwZWVyIjoiMTIifQ==');
  assert.equal(reg.list()[0].secret, undefined);
  t = TTL_MS + 1;
  assert.equal(reg.list().length, 0);
});

test('only the first install may update or unlist a room', () => {
  const reg = createLiveRegistry();
  reg.announce(station(), 'ip1');
  assert.equal(reg.announce(station({ secret: 'b'.repeat(32), station_name: 'Hijack' }), 'ip2')[0], 403);
  assert.equal(reg.announce(station({ secret: 'b'.repeat(32), live: false }), 'ip2')[0], 403);
  assert.equal(reg.list()[0].name, 'Night Spores');
  assert.deepEqual(reg.announce(station({ live: false }), 'ip1'), [200, 'off air']);
  assert.equal(reg.list().length, 0);
});

test('rejects bad links, invites and missing secrets', () => {
  const reg = createLiveRegistry();
  assert.equal(reg.announce(station({ link: 'javascript:alert(1)' }), 'ip')[0], 400);
  assert.equal(reg.announce(station({ invite: 'https://evil' }), 'ip')[0], 400);
  assert.equal(reg.announce(station({ link: '', invite: '' }), 'ip')[0], 400);
  assert.equal(reg.announce(station({ secret: 'short' }), 'ip')[0], 400);
  assert.equal(reg.announce(null, 'ip')[0], 400);
});

test('rate-limits one IP', () => {
  const reg = createLiveRegistry();
  const codes = Array.from({ length: 25 }, () => reg.announce(station(), 'ip')[0]);
  assert.equal(codes.at(-1), 429);
});

test('an unlisted station is found by room only', () => {
  const reg = createLiveRegistry();
  assert.deepEqual(reg.announce(station(), 'ip', true), [200, 'unlisted']);
  assert.equal(reg.list().length, 0);
  assert.equal(reg.get('sp-abc123').lp2p, 'lp2p:eyJwZWVyIjoiMTIifQ==');
  reg.announce(station(), 'ip');
  assert.equal(reg.list().length, 1);
  reg.announce(station({ live: false }), 'ip');
  assert.equal(reg.get('sp-abc123'), undefined);
});

test('a room stays with its install off air and across restarts, until long unused', () => {
  let t = 0;
  let saved = [];
  const reg = createLiveRegistry(() => t, { onOwners: (o) => { saved = JSON.parse(JSON.stringify(o)); } });
  const thief = station({ secret: 'b'.repeat(32) });
  reg.announce(station(), 'ip');
  reg.announce(station({ live: false }), 'ip');
  assert.equal(reg.announce(thief, 'ip2')[0], 403);
  assert.ok(!JSON.stringify(saved).includes('a'.repeat(32)), 'the secret itself is not saved');

  const restarted = createLiveRegistry(() => t, { saved });
  t = TTL_MS * 10;
  assert.equal(restarted.announce(thief, 'ip2')[0], 403);
  assert.equal(restarted.announce(station(), 'ip')[0], 200);
  t = 200 * 86_400_000;
  assert.equal(restarted.announce(thief, 'ip2')[0], 200);
});
