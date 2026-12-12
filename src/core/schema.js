/*
 * MEMREC — stored data shapes, defaults, validation and backup files.
 *
 * Storage layout (chrome.storage.local):
 *   "settings"        -> Settings
 *   "video:<videoId>" -> VideoRecord { id, title, duration, segments, flags, updatedAt }
 *   flags are bookmarks on important moments: [{ id, time, label }]
 *   "folders"         -> Folders { list: [{ id, name }], of: { <videoId>: <folderId> } }
 *                        (kept apart from the videos, so a YouTube tab saving its
 *                        record can never undo a move made in the library)
 *
 * Everything read from storage or from an imported file goes through the
 * sanitize* functions, so a broken or hand-edited file cannot crash the UI.
 */
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./keys.js') : root.MemRec.keys);
  if (node) module.exports = api;
  else (root.MemRec = root.MemRec || {}).schema = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (K) {
  'use strict';

  const APP = 'memrec';
  const SCHEMA_VERSION = 1;
  const VIDEO_PREFIX = 'video:';
  const STATUSES = ['learned', 'shaky', 'new'];
  const PAUSE_MODES = ['auto', 'fixed', 'off'];
  const LABEL_MAX = 60; // characters in a part's label

  const DEFAULT_SETTINGS = Object.freeze({
    pauseMode: 'fixed', // wait pauseSeconds after each pass ('auto': as long as the part)
    pauseMultiplier: 1,
    pauseSeconds: 5,
    brush: 'new', // status used when a segment is saved with the keyboard
    showLayer: true,
    panelCollapsed: false,
    chainRepeats: 1, // chain loop: how many times all parts are played in a row
    enabled: true, // master on/off switch in the popup
    language: 'en', // one of LANGUAGES; English unless the user picks another
    keys: K.DEFAULT_KEYS, // keyboard shortcuts, see keys.js
  });

  /** Languages the user can pick in the popup (folders under _locales). */
  const LANGUAGES = Object.freeze(['en', 'tr']);

  /** Deleted videos wait in the recycle bin under "trash:<id>" for TRASH_DAYS. */
  const TRASH_PREFIX = 'trash:';
  const TRASH_DAYS = 30;

  function trashKey(id) {
    return TRASH_PREFIX + id;
  }

  function isTrashKey(key) {
    return typeof key === 'string' && key.startsWith(TRASH_PREFIX);
  }

  function videoKey(id) {
    return VIDEO_PREFIX + id;
  }

  function isVideoKey(key) {
    return typeof key === 'string' && key.startsWith(VIDEO_PREFIX);
  }

  /** YouTube video ids are 11 characters of [A-Za-z0-9_-]. */
  function isVideoId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id);
  }

  function clampNumber(value, min, max, fallback) {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function sanitizeSettings(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    return {
      pauseMode: PAUSE_MODES.includes(s.pauseMode) ? s.pauseMode : DEFAULT_SETTINGS.pauseMode,
      pauseMultiplier: clampNumber(s.pauseMultiplier, 0.1, 5, DEFAULT_SETTINGS.pauseMultiplier),
      pauseSeconds: clampNumber(s.pauseSeconds, 0, 120, DEFAULT_SETTINGS.pauseSeconds),
      brush: STATUSES.includes(s.brush) ? s.brush : DEFAULT_SETTINGS.brush,
      showLayer: typeof s.showLayer === 'boolean' ? s.showLayer : DEFAULT_SETTINGS.showLayer,
      panelCollapsed:
        typeof s.panelCollapsed === 'boolean' ? s.panelCollapsed : DEFAULT_SETTINGS.panelCollapsed,
      chainRepeats: Math.round(clampNumber(s.chainRepeats, 1, 20, DEFAULT_SETTINGS.chainRepeats)),
      enabled: typeof s.enabled === 'boolean' ? s.enabled : DEFAULT_SETTINGS.enabled,
      language: LANGUAGES.includes(s.language) ? s.language : DEFAULT_SETTINGS.language,
      keys: K.sanitizeKeys(s.keys),
    };
  }

  /** A part's label: one line of plain text, at most LABEL_MAX characters. */
  function sanitizeLabel(raw) {
    if (typeof raw !== 'string') return '';
    return raw.replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX);
  }

  function sanitizeSegment(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const start = Number(raw.start);
    const end = Number(raw.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
    if (!STATUSES.includes(raw.status)) return null;
    const id = typeof raw.id === 'string' && raw.id.length > 0 && raw.id.length <= 64 ? raw.id : null;
    if (!id) return null;
    const time = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
    return {
      id,
      start,
      end,
      status: raw.status,
      plays: Number.isInteger(raw.plays) && raw.plays >= 0 ? raw.plays : 0,
      label: sanitizeLabel(raw.label),
      createdAt: time(raw.createdAt),
      updatedAt: time(raw.updatedAt),
    };
  }

  /** Drops invalid segments and repeated ids. Overlaps are allowed (layers). */
  function sanitizeSegments(list) {
    if (!Array.isArray(list)) return [];
    const valid = list.map(sanitizeSegment).filter(Boolean);
    valid.sort((a, b) => a.start - b.start || a.end - b.end);
    const out = [];
    const ids = new Set();
    for (const s of valid) {
      if (ids.has(s.id)) continue;
      ids.add(s.id);
      out.push(s);
    }
    return out;
  }

  /** Valid flags sorted by time; two flags closer than 0.1 s become one. */
  function sanitizeFlags(list) {
    if (!Array.isArray(list)) return [];
    const valid = list
      .filter((f) => f && typeof f === 'object')
      .map((f) => ({ id: f.id, time: Number(f.time), label: sanitizeLabel(f.label) }))
      .filter((f) => typeof f.id === 'string' && f.id.length > 0 && f.id.length <= 64)
      .filter((f) => Number.isFinite(f.time) && f.time >= 0)
      .sort((a, b) => a.time - b.time);
    const out = [];
    const ids = new Set();
    for (const f of valid) {
      const prev = out[out.length - 1];
      if (prev && f.time - prev.time < 0.1) continue;
      if (ids.has(f.id)) continue;
      ids.add(f.id);
      out.push(f);
    }
    return out;
  }

  function sanitizeVideo(raw) {
    if (!raw || typeof raw !== 'object' || !isVideoId(raw.id)) return null;
    const duration = Number(raw.duration);
    return {
      id: raw.id,
      title: typeof raw.title === 'string' ? raw.title.slice(0, 300) : '',
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
      segments: sanitizeSegments(raw.segments),
      flags: sanitizeFlags(raw.flags),
      updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0,
    };
  }

  const FOLDER_NAME_MAX = 40;
  const FOLDERS_MAX = 200;

  function sanitizeFolderName(raw) {
    if (typeof raw !== 'string') return '';
    return raw.replace(/\s+/g, ' ').trim().slice(0, FOLDER_NAME_MAX);
  }

  /** Folder list (unique ids, non-empty names) and video -> folder map (only to listed folders). */
  function sanitizeFolders(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const list = [];
    const ids = new Set();
    for (const f of Array.isArray(src.list) ? src.list : []) {
      if (!f || typeof f !== 'object') continue;
      const id = typeof f.id === 'string' && f.id.length > 0 && f.id.length <= 64 ? f.id : null;
      const name = sanitizeFolderName(f.name);
      if (!id || !name || ids.has(id) || list.length >= FOLDERS_MAX) continue;
      ids.add(id);
      list.push({ id, name });
    }
    const of = {};
    const map = src.of && typeof src.of === 'object' ? src.of : {};
    for (const videoId of Object.keys(map)) {
      if (isVideoId(videoId) && ids.has(map[videoId])) of[videoId] = map[videoId];
    }
    return { list, of };
  }

  function emptyVideo(id) {
    return { id, title: '', duration: 0, segments: [], flags: [], updatedAt: 0 };
  }

  function buildBackup(videos, settings, now = Date.now(), folders) {
    return {
      app: APP,
      schema: SCHEMA_VERSION,
      exportedAt: new Date(now).toISOString(),
      settings: sanitizeSettings(settings),
      videos: videos.map(sanitizeVideo).filter(Boolean),
      folders: sanitizeFolders(folders),
    };
  }

  /**
   * Parse a backup file's text. Throws an Error with a `code` of
   * 'json' | 'format' | 'version' so the UI can show a helpful message.
   */
  function parseBackup(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (_) {
      throw Object.assign(new Error('Not valid JSON'), { code: 'json' });
    }
    if (!data || data.app !== APP || !Array.isArray(data.videos)) {
      throw Object.assign(new Error('Not a MEMREC backup'), { code: 'format' });
    }
    if (!Number.isInteger(data.schema) || data.schema > SCHEMA_VERSION) {
      throw Object.assign(new Error('Backup is from a newer version'), { code: 'version' });
    }
    return {
      settings: sanitizeSettings(data.settings),
      videos: data.videos.map(sanitizeVideo).filter(Boolean),
      folders: sanitizeFolders(data.folders), // older backups have none
    };
  }

  /**
   * Decide what an import changes. For a video present in both, the record
   * with the newer updatedAt wins. Returns the records to write and counts.
   */
  function planImport(existingById, incoming) {
    const writes = [];
    let added = 0;
    let updated = 0;
    let skipped = 0;
    for (const video of incoming) {
      const current = existingById[video.id];
      if (!current) {
        writes.push(video);
        added += 1;
      } else if (video.updatedAt > current.updatedAt) {
        writes.push(video);
        updated += 1;
      } else {
        skipped += 1;
      }
    }
    return { writes, added, updated, skipped };
  }

  return {
    APP,
    SCHEMA_VERSION,
    VIDEO_PREFIX,
    TRASH_PREFIX,
    TRASH_DAYS,
    trashKey,
    isTrashKey,
    DEFAULT_SETTINGS,
    LANGUAGES,
    LABEL_MAX,
    sanitizeLabel,
    videoKey,
    isVideoKey,
    isVideoId,
    sanitizeSettings,
    sanitizeSegment,
    sanitizeSegments,
    sanitizeFlags,
    sanitizeVideo,
    FOLDER_NAME_MAX,
    sanitizeFolderName,
    sanitizeFolders,
    emptyVideo,
    buildBackup,
    parseBackup,
    planImport,
  };
});
