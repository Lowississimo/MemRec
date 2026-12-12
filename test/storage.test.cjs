const test = require('node:test');
const assert = require('node:assert/strict');
const schema = require('../src/core/schema.js');
const { createStore } = require('../src/core/storage.js');

/** In-memory stand-in for chrome.storage.local (promise API). */
function memoryArea(initial = {}) {
  const data = structuredClone(initial);
  return {
    data,
    async get(keys) {
      if (keys === null) return structuredClone(data);
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (k in data) out[k] = structuredClone(data[k]);
      return out;
    },
    async set(items) {
      Object.assign(data, structuredClone(items));
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete data[k];
    },
  };
}

const ID = 'dQw4w9WgXcQ';
const seg = (id, start, end, status = 'new') => ({ id, start, end, status, plays: 0, createdAt: 1, updatedAt: 1 });

test('settings fall back to defaults and are validated', async () => {
  const store = createStore(memoryArea());
  assert.deepEqual(await store.getSettings(), { ...schema.DEFAULT_SETTINGS });
  const s = await store.saveSettings({ pauseMode: 'fixed', pauseSeconds: 999, brush: 'pink' });
  assert.equal(s.pauseMode, 'fixed');
  assert.equal(s.pauseSeconds, 120);
  assert.equal(s.brush, 'new');
});

test('videos round-trip and empty records are deleted', async () => {
  const area = memoryArea();
  const store = createStore(area);
  assert.deepEqual((await store.getVideo(ID)).segments, []);
  await store.saveVideo({ id: ID, title: 'T', duration: 200, updatedAt: 5, segments: [seg('a', 1, 5)] });
  assert.equal((await store.getVideo(ID)).segments.length, 1);
  assert.equal((await store.listVideos()).length, 1);
  await store.saveVideo({ id: ID, title: 'T', duration: 200, updatedAt: 6, segments: [] });
  assert.equal(schema.videoKey(ID) in area.data, false);
});

test('a video with only flags is kept, and flags are cleaned', async () => {
  const area = memoryArea();
  const store = createStore(area);
  await store.saveVideo({ id: ID, title: 'T', duration: 200, updatedAt: 7, segments: [], flags: [{ id: 'f', time: 12 }] });
  assert.deepEqual((await store.getVideo(ID)).flags, [{ id: 'f', time: 12, label: '' }]);
  const clean = schema.sanitizeFlags([
    { id: 'b', time: 30 },
    { id: 'a', time: 10 },
    { id: 'c', time: 10.05 }, // too close to a
    { id: 'd', time: -1 },
    { id: 'a', time: 50 }, // duplicate id
    { time: 60 },
    null,
  ]);
  assert.deepEqual(clean.map((f) => f.id), ['a', 'b']);
});

test('the recycle bin keeps deleted videos and gives them back', async () => {
  const area = memoryArea();
  const store = createStore(area);
  await store.saveVideo({ id: ID, title: 'Song', duration: 200, updatedAt: 5, segments: [seg('a', 1, 5)] });
  await store.trashVideo(ID, 1000);
  assert.equal((await store.listVideos()).length, 0);
  const bin = await store.listTrash(2000);
  assert.deepEqual(bin.map((v) => [v.id, v.deletedAt]), [[ID, 1000]]);

  // Marked again after deleting: restoring keeps both.
  await store.saveVideo({ id: ID, title: 'Song', duration: 200, updatedAt: 9, segments: [seg('b', 10, 20)] });
  await store.restoreVideo(ID);
  assert.deepEqual((await store.getVideo(ID)).segments.map((s) => s.id), ['a', 'b']);
  assert.equal((await store.listTrash(2000)).length, 0);
});

test('the bin forgets videos after TRASH_DAYS and can be emptied', async () => {
  const store = createStore(memoryArea());
  const day = 24 * 60 * 60 * 1000;
  await store.saveVideo({ id: ID, title: 'Old', duration: 200, updatedAt: 5, segments: [seg('a', 1, 5)] });
  await store.trashVideo(ID, 0);
  assert.equal((await store.listTrash((schema.TRASH_DAYS + 1) * day)).length, 0);

  await store.saveVideo({ id: ID, title: 'New', duration: 200, updatedAt: 5, segments: [seg('a', 1, 5)] });
  await store.trashVideo(ID, 0);
  await store.emptyTrash();
  assert.equal((await store.listTrash(day)).length, 0);
});

test('sanitize drops broken segments but keeps overlapping layers', () => {
  const clean = schema.sanitizeSegments([
    seg('a', 0, 10),
    seg('b', 5, 15), // overlaps a: a layer, kept
    seg('c', 20, 10), // end before start
    { ...seg('d', 30, 40), status: 'purple' },
    seg('a', 50, 60), // duplicate id
    seg('e', 70, 80, 'learned'),
    null,
  ]);
  assert.deepEqual(clean.map((s) => s.id), ['a', 'b', 'e']);
});

test('invalid video ids are rejected', () => {
  assert.equal(schema.sanitizeVideo({ id: 'short', segments: [] }), null);
  assert.equal(schema.isVideoId(ID), true);
});

test('export then import into an empty store restores everything', async () => {
  const source = createStore(memoryArea());
  await source.saveVideo({ id: ID, title: 'Song', duration: 200, updatedAt: 5, segments: [seg('a', 1, 5)] });
  await source.saveSettings({ pauseMode: 'off' });
  const text = JSON.stringify(await source.exportBackup(0));

  const target = createStore(memoryArea());
  const res = await target.importBackup(text, { importSettings: true });
  assert.deepEqual(res, { added: 1, updated: 0, skipped: 0 });
  assert.equal((await target.getVideo(ID)).title, 'Song');
  assert.equal((await target.getSettings()).pauseMode, 'off');
});

test('import keeps the newer copy of a video', async () => {
  const store = createStore(memoryArea());
  await store.saveVideo({ id: ID, title: 'Mine', duration: 200, updatedAt: 10, segments: [seg('a', 1, 5)] });
  const older = schema.buildBackup(
    [{ id: ID, title: 'Old', duration: 200, updatedAt: 5, segments: [seg('x', 1, 5)] }],
    {}
  );
  assert.deepEqual(await store.importBackup(JSON.stringify(older)), { added: 0, updated: 0, skipped: 1 });
  assert.equal((await store.getVideo(ID)).title, 'Mine');

  const newer = schema.buildBackup(
    [{ id: ID, title: 'New', duration: 200, updatedAt: 20, segments: [seg('y', 1, 5)] }],
    {}
  );
  assert.deepEqual(await store.importBackup(JSON.stringify(newer)), { added: 0, updated: 1, skipped: 0 });
  assert.equal((await store.getVideo(ID)).title, 'New');
});

test('parseBackup reports why a file was rejected', () => {
  assert.throws(() => schema.parseBackup('{oops'), { code: 'json' });
  assert.throws(() => schema.parseBackup('{"app":"other","videos":[]}'), { code: 'format' });
  assert.throws(() => schema.parseBackup('{"app":"memrec","schema":99,"videos":[]}'), { code: 'version' });
});
