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
      listVideos,
      exportBackup,
      importBackup,
    };
  }

  return { createStore };
});
