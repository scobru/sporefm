import test from 'node:test';
import assert from 'node:assert/strict';
import { providers, firstSubject } from './providers.js';

test('firstSubject reads string, comma list and array forms', () => {
  assert.equal(firstSubject('Blues, Rock'), 'blues');
  assert.equal(firstSubject(['', 'Jazz;Funk']), 'jazz');
  assert.equal(firstSubject(undefined), '');
});

test('archive primary keeps only items whose first tag is a query genre', async () => {
  const urls = [];
  const getJson = async (url) => {
    urls.push(url);
    if (url.includes('advancedsearch')) return { response: { docs: [
      { identifier: 'compilation', subject: ['jazz', 'blues', 'funk'] },
      { identifier: 'deltablues', subject: 'Blues,Delta' },
      { identifier: 'electric', subject: ['electric blues'] },
    ] } };
    return { metadata: { creator: 'A', licenseurl: 'https://creativecommons.org/licenses/by/4.0/' },
      files: [{ name: 't.mp3', format: 'VBR MP3', length: '120' }] };
  };
  const tracks = await providers.archive({ query: 'collection:netlabels AND subject:(blues OR "electric blues")', items: 5, primary: true }, getJson);
  assert.deepEqual(tracks.map(t => t.page.split('/').pop()), ['deltablues', 'electric']);
  assert.match(urls[0], /rows=400/);
});
