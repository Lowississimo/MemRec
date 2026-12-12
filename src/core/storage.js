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

    async function deleteForever(id) {
      await area.remove(schema.trashKey(id));
    }

    async function emptyTrash() {
      const all = await area.get(null);
      const keys = Object.keys(all).filter(schema.isTrashKey);
      if (keys.length) await area.remove(keys);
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
      const [videos, settings] = await Promise.all([listVideos(), getSettings()]);
      return schema.buildBackup(videos, settings, now);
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
      exportBackup,
      importBackup,
    };
  }

  return { createStore };
});
