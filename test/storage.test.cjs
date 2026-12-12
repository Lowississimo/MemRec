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

test('folders: create, move, rename, delete keeps the videos', async () => {
  const store = createStore(memoryArea());
  await store.saveVideo({ id: ID, segments: [seg('a', 1, 2)] });
  assert.equal(await store.createFolder('   '), null);
  const f = await store.createFolder('  Physics   101 ');
  assert.equal(f.name, 'Physics 101');
  await store.moveToFolder(ID, f.id);
  assert.equal((await store.getFolders()).of[ID], f.id);
  await store.renameFolder(f.id, 'Mechanics');
  assert.equal((await store.getFolders()).list[0].name, 'Mechanics');
  await store.moveToFolder(ID, '');
  assert.equal(ID in (await store.getFolders()).of, false);
  await store.moveToFolder(ID, f.id);
  await store.deleteFolder(f.id);
  const after = await store.getFolders();
  assert.deepEqual(after, { list: [], of: {} });
  assert.equal((await store.listVideos()).length, 1);
});

test('folders: a video keeps its folder through the bin, and loses it when deleted forever', async () => {
  const store = createStore(memoryArea());
  await store.saveVideo({ id: ID, segments: [seg('a', 1, 2)] });
  const f = await store.createFolder('Spanish');
  await store.moveToFolder(ID, f.id);
  await store.trashVideo(ID);
  await store.restoreVideo(ID);
  assert.equal((await store.getFolders()).of[ID], f.id);
  await store.trashVideo(ID);
  await store.emptyTrash();
  assert.equal(ID in (await store.getFolders()).of, false);
});

test('folders: sanitize drops broken entries and links to missing folders', () => {
  const clean = schema.sanitizeFolders({
    list: [{ id: 'x', name: 'A' }, { id: 'x', name: 'dup' }, { id: 'y', name: '' }, null],
    of: { [ID]: 'x', 'bad id': 'x', aaaaaaaaaaa: 'missing' },
  });
  assert.deepEqual(clean, { list: [{ id: 'x', name: 'A' }], of: { [ID]: 'x' } });
});

test('folders travel with a backup and join folders of the same name', async () => {
  const source = createStore(memoryArea());
  await source.saveVideo({ id: ID, segments: [seg('a', 1, 2)], updatedAt: 5 });
  const f = await source.createFolder('History');
  await source.moveToFolder(ID, f.id);
  const text = JSON.stringify(await source.exportBackup());

  const target = createStore(memoryArea());
  const mine = await target.createFolder('history');
  await target.importBackup(text);
  const folders = await target.getFolders();
  assert.equal(folders.list.length, 1);
  assert.equal(folders.of[ID], mine.id);
});
