/*
 * MEMREC — thin wrapper around chrome.storage.local.
 *
 * createStore(area) takes any object with the chrome.storage.local promise API
 * (get/set/remove), which lets the tests pass an in-memory fake.
 */
(function (root, factory) {
  const schema =
    typeof module === 'object' && module.exports ? require('./schema.js') : root.MemRec.schema;
  const api = factory(schema);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MemRec = root.MemRec || {}).storage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (schema) {
  'use strict';

  function createStore(area) {
    async function getSettings() {
      const res = await area.get('settings');
      return schema.sanitizeSettings(res.settings);
    }

    async function saveSettings(patch) {
      const current = await getSettings();
      const next = schema.sanitizeSettings({ ...current, ...patch });
      await area.set({ settings: next });
      return next;
    }

    async function getVideo(id) {
      const key = schema.videoKey(id);
      const res = await area.get(key);
      return schema.sanitizeVideo(res[key]) || schema.emptyVideo(id);
    }

    /** Saves the record; a record with no parts and no flags is deleted instead. */
    async function saveVideo(record) {
      const clean = schema.sanitizeVideo(record);
      if (!clean) throw new TypeError('Invalid video record');
      if (clean.segments.length === 0 && clean.flags.length === 0) {
        await area.remove(schema.videoKey(clean.id));
        return clean;
      }
      await area.set({ [schema.videoKey(clean.id)]: clean });
      return clean;
    }

    async function deleteVideo(id) {
      await area.remove(schema.videoKey(id));
    }

    // ----- recycle bin

    /** Moves a video to the bin. Returns the record, or null if there was none. */
    async function trashVideo(id, now = Date.now()) {
      const key = schema.videoKey(id);
      const res = await area.get(key);
      const video = schema.sanitizeVideo(res[key]);
      if (!video) return null;
      await area.set({ [schema.trashKey(id)]: { ...video, deletedAt: now } });
      await area.remove(key);
      return video;
    }

    /** Videos in the bin, most recently deleted first. Ones older than TRASH_DAYS are removed. */
    async function listTrash(now = Date.now()) {
      const all = await area.get(null);
      const maxAge = schema.TRASH_DAYS * 24 * 60 * 60 * 1000;
      const out = [];
      const expired = [];
      for (const key of Object.keys(all).filter(schema.isTrashKey)) {
        const video = schema.sanitizeVideo(all[key]);
        const deletedAt = Number(all[key] && all[key].deletedAt) || 0;
        if (!video || now - deletedAt > maxAge) expired.push(key);
        else out.push({ ...video, deletedAt });
      }
      if (expired.length) await area.remove(expired);
      return out.sort((a, b) => b.deletedAt - a.deletedAt);
    }

    /**
     * Takes a video out of the bin. If the video was marked again since it
     * was deleted, the old parts and flags are added to the new ones.
     */
    async function restoreVideo(id) {
      const tKey = schema.trashKey(id);
      const res = await area.get(tKey);
      const trashed = schema.sanitizeVideo(res[tKey]);
      if (!trashed) return null;
      const current = await getVideo(id);
      const byId = (list) => [...new Map(list.map((x) => [x.id, x])).values()];
      const merged = {
        ...trashed,
        segments: byId([...trashed.segments, ...current.segments]),
        flags: byId([...trashed.flags, ...current.flags]),
        updatedAt: Math.max(trashed.updatedAt, current.updatedAt),
      };
      const saved = await saveVideo(merged);
      await area.remove(tKey);
      return saved;
    }

    async function forgetFolders(videoIds) {
      const folders = await getFolders();
      const of = { ...folders.of };
      let changed = false;
      for (const id of videoIds) {
        if (id in of) {
          delete of[id];
          changed = true;
        }
      }
      if (changed) await writeFolders({ ...folders, of });
    }

    async function deleteForever(id) {
      await area.remove(schema.trashKey(id));
      await forgetFolders([id]);
    }

    async function emptyTrash() {
      const all = await area.get(null);
      const keys = Object.keys(all).filter(schema.isTrashKey);
      if (keys.length) await area.remove(keys);
      await forgetFolders(keys.map((k) => k.slice(schema.TRASH_PREFIX.length)));
    }

    // ----- folders (one level; a video is in at most one folder)

    async function getFolders() {
      const res = await area.get('folders');
      return schema.sanitizeFolders(res.folders);
    }

    async function writeFolders(folders) {
      const clean = schema.sanitizeFolders(folders);
      await area.set({ folders: clean });
      return clean;
    }

    function newId() {
      return 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    /** Creates a folder and returns it; null when the name is empty. */
    async function createFolder(name) {
      const clean = schema.sanitizeFolderName(name);
      if (!clean) return null;
      const folders = await getFolders();
      const folder = { id: newId(), name: clean };
      await writeFolders({ ...folders, list: [...folders.list, folder] });
      return folder;
    }

    async function renameFolder(id, name) {
      const clean = schema.sanitizeFolderName(name);
      if (!clean) return null;
      const folders = await getFolders();
      return writeFolders({ ...folders, list: folders.list.map((f) => (f.id === id ? { ...f, name: clean } : f)) });
    }

    /** Deletes the folder only: its videos stay, without a folder. */
    async function deleteFolder(id) {
      const folders = await getFolders();
      return writeFolders({ ...folders, list: folders.list.filter((f) => f.id !== id) });
    }

    /** Puts a video in a folder; '' or null takes it out of its folder. */
    async function moveToFolder(videoId, folderId) {
      const folders = await getFolders();
      const of = { ...folders.of };
      if (folderId) of[videoId] = folderId;
      else delete of[videoId];
      return writeFolders({ ...folders, of });
    }

    async function listVideos() {
      const all = await area.get(null);
      return Object.keys(all)
        .filter(schema.isVideoKey)
        .map((k) => schema.sanitizeVideo(all[k]))
        .filter(Boolean)
        .sort((a, b) => b.updatedAt - a.updatedAt);
    }

    async function exportBackup(now = Date.now()) {
      const [videos, settings, folders] = await Promise.all([listVideos(), getSettings(), getFolders()]);
      return schema.buildBackup(videos, settings, now, folders);
    }

    /**
     * Adds a backup's folders: one with the same name as an existing folder
     * is joined to it. Videos already in a folder here stay where they are.
     * Returns the new folders value, or null when nothing changes.
     */
    function mergeFolders(current, incoming) {
      if (!incoming.list.length) return null;
      const list = [...current.list];
      const of = { ...current.of };
      const target = {};
      for (const f of incoming.list) {
        const same = list.find((x) => x.name.toLocaleLowerCase() === f.name.toLocaleLowerCase());
        if (same) target[f.id] = same.id;
        else {
          const id = list.some((x) => x.id === f.id) ? newId() : f.id;
          list.push({ id, name: f.name });
          target[f.id] = id;
        }
      }
      for (const [videoId, folderId] of Object.entries(incoming.of)) {
        if (!(videoId in of) && target[folderId]) of[videoId] = target[folderId];
      }
      return schema.sanitizeFolders({ list, of });
    }

    /** Imports a backup file's text. Settings are kept unless importSettings is true. */
    async function importBackup(text, options = {}) {
      const parsed = schema.parseBackup(text);
      const existing = await listVideos();
      const byId = Object.fromEntries(existing.map((v) => [v.id, v]));
      const plan = schema.planImport(byId, parsed.videos);
      const items = {};
      for (const v of plan.writes) items[schema.videoKey(v.id)] = v;
      if (options.importSettings) items.settings = parsed.settings;
      const folders = mergeFolders(await getFolders(), parsed.folders);
      if (folders) items.folders = folders;
      if (Object.keys(items).length > 0) await area.set(items);
      return { added: plan.added, updated: plan.updated, skipped: plan.skipped };
    }

    return {
      getSettings,
      saveSettings,
      getVideo,
      saveVideo,
      deleteVideo,
      trashVideo,
      listTrash,
      restoreVideo,
      deleteForever,
      emptyTrash,
      listVideos,
      getFolders,
      createFolder,
      renameFolder,
      deleteFolder,
      moveToFolder,
      exportBackup,
      importBackup,
    };
  }

  return { createStore };
});
