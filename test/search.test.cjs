const test = require('node:test');
const assert = require('node:assert/strict');
const { fold, search, videoUrl } = require('../src/core/search.js');

const videos = [
  {
    id: 'aaaaaaaaaaa',
    title: 'Dynamic Programming dersi',
    flags: [
      { id: 'f1', time: 250, label: 'Örnek 1' },
      { id: 'f2', time: 30, label: 'Konu anlatımı' },
      { id: 'f3', time: 900, label: '' },
    ],
    segments: [{ id: 's1', start: 1200, end: 1300, status: 'learned', label: 'Özet' }],
  },
  {
    id: 'bbbbbbbbbbb',
    title: 'İstiklal Marşı',
    flags: [],
    segments: [{ id: 's2', start: 10, end: 40, status: 'new', label: 'İlk kıta' }],
  },
];

test('fold ignores case, accents and Turkish letters', () => {
  assert.equal(fold('ÖZET Işık İçin ŞÇĞÜ'), 'ozet isik icin scgu');
});

test('finds flag names and part labels, without accents', () => {
  const hits = search(videos, 'ozet');
  assert.equal(hits.length, 1);
  assert.deepEqual(
    { kind: hits[0].kind, time: hits[0].time, videoId: hits[0].videoId },
    { kind: 'part', time: 1200, videoId: 'aaaaaaaaaaa' }
  );
  assert.equal(search(videos, 'örnek')[0].kind, 'flag');
});

test('a title hit comes first, then labels in time order', () => {
  const hits = search(videos, 'istiklal');
  assert.deepEqual(hits.map((h) => h.kind), ['video']);
  const dp = search(videos, 'dynamic konu');
  assert.deepEqual(dp.map((h) => h.label), ['Konu anlatımı']);
});

test('every word must match and empty queries find nothing', () => {
  assert.equal(search(videos, 'ilk kıta').length, 1);
  assert.equal(search(videos, 'ilk özet').length, 0);
  assert.equal(search(videos, '   ').length, 0);
});

test('videoUrl starts the video at the given second', () => {
  assert.equal(videoUrl('aaaaaaaaaaa', 250.7), 'https://www.youtube.com/watch?v=aaaaaaaaaaa&t=250s');
  assert.equal(videoUrl('aaaaaaaaaaa', 0), 'https://www.youtube.com/watch?v=aaaaaaaaaaa');
});
