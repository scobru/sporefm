import test from 'node:test';
import assert from 'node:assert/strict';
import { createChat, HISTORY } from './chat.js';

const client = () => { const got = []; return { got, send: (e, d) => got.push([e, d]) }; };

test('broadcasts messages and online count, replays history to newcomers', () => {
  const chat = createChat(() => 1);
  const a = client();
  const leave = chat.join(a);
  assert.deepEqual(a.got, [['online', 1]]);
  assert.deepEqual(chat.post({ nick: ' myco ', text: 'hi\n there' }, 'ip'), [200, 'sent']);
  assert.deepEqual(a.got[1], ['message', { nick: 'myco', text: 'hi there', ts: 1 }]);
  const b = client();
  chat.join(b);
  assert.deepEqual(b.got, [['message', { nick: 'myco', text: 'hi there', ts: 1 }], ['online', 2]]);
  leave();
  assert.deepEqual(b.got.at(-1), ['online', 1]);
});

test('rejects empty and junk bodies, defaults nick, trims length', () => {
  const chat = createChat();
  assert.equal(chat.post({ text: '   ' }, 'ip')[0], 400);
  assert.equal(chat.post(null, 'ip')[0], 400);
  const a = client();
  chat.join(a);
  chat.post({ nick: 5, text: 'x'.repeat(500) }, 'ip2');
  assert.equal(a.got.at(-1)[1].nick, 'listener');
  assert.equal(a.got.at(-1)[1].text.length, 280);
});

test('rate limits per IP and keeps only recent history', () => {
  let t = 0;
  const chat = createChat(() => t);
  for (let i = 0; i < 5; i++) assert.equal(chat.post({ text: 'x' }, 'ip')[0], 200);
  assert.equal(chat.post({ text: 'x' }, 'ip')[0], 429);
  assert.equal(chat.post({ text: 'x' }, 'other')[0], 200);
  t = 20_000;
  for (let i = 0; i < HISTORY + 5; i++) chat.post({ text: String(i) }, `ip${i}`);
  const a = client();
  chat.join(a);
  assert.equal(a.got.filter(([e]) => e === 'message').length, HISTORY);
});
