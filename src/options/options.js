/*
 * MEMREC — library and settings page.
 */
(function () {
  'use strict';

  const M = globalThis.MemRec;
  const S = M.segments;
  const { t, apply } = M.i18n;
  const store = M.storage.createStore(chrome.storage.local);

  const $ = (id) => document.getElementById(id);
  const els = {
    library: $('library'),
    empty: $('library-empty'),
    total: $('library-total'),
    pauseMode: $('pause-mode'),
    pauseMult: $('pause-mult'),
    pauseSec: $('pause-sec'),
    pauseUnit: $('pause-unit'),
    showLayer: $('show-layer'),
    chainRepeats: $('chain-repeats'),
    settingsStatus: $('settings-status'),
    exportBtn: $('export'),
    importFile: $('import-file'),
    importSettings: $('import-settings'),
    backupStatus: $('backup-status'),
  };

  function setStatus(el, text, isError) {
    el.textContent = text;
    el.classList.toggle('error', !!isError);
    if (!isError) {
      clearTimeout(el._timer);
      el._timer = setTimeout(() => (el.textContent = ''), 3000);
    }
  }

  function formatDate(ms) {
    if (!ms) return '';
    return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function videoItem(video) {
    const st = S.stats(video.segments, video.duration);
    const li = document.createElement('li');
    li.className = 'video';

    const link = document.createElement('a');
    link.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(video.id);
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = video.title || video.id;
    link.title = video.title || video.id;

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = [
      t('optSegmentsCount', [String(st.count)]),
      t('optLearnedOf', [S.formatTime(st.learned, { tenths: false }), S.formatTime(st.marked, { tenths: false })]),
      formatDate(video.updatedAt),
    ].join(' · ');

    const actions = document.createElement('div');
    actions.className = 'actions';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'delete';
    del.textContent = t('optDelete');
    del.addEventListener('click', async () => {
      // Two clicks to delete, no browser dialog.
      if (!del.classList.contains('confirm')) {
        del.classList.add('confirm');
        del.textContent = t('optConfirmDelete');
        setTimeout(() => {
          del.classList.remove('confirm');
          del.textContent = t('optDelete');
        }, 4000);
        return;
      }
      await store.deleteVideo(video.id);
    });
    actions.append(del);

    const map = document.createElement('div');
    map.className = 'map';
    map.setAttribute('aria-hidden', 'true');
    const duration = video.duration || (video.segments.length ? video.segments[video.segments.length - 1].end : 0);
    for (const p of S.toPercent(video.segments, duration)) {
      const span = document.createElement('span');
      span.className = p.status;
      span.style.left = p.left + '%';
      span.style.width = p.width + '%';
      map.append(span);
    }

    li.append(link, actions, meta, map);
    return li;
  }

  async function renderLibrary() {
    const videos = await store.listVideos();
    els.library.replaceChildren(...videos.map(videoItem));
    els.empty.hidden = videos.length > 0;
    els.total.textContent = videos.length ? t('optVideosCount', [String(videos.length)]) : '';
  }

  function showSettings(settings) {
    els.pauseMode.value = settings.pauseMode;
    els.pauseMult.value = String(settings.pauseMultiplier);
    els.pauseSec.value = String(settings.pauseSeconds);
    els.pauseMult.hidden = settings.pauseMode !== 'auto';
    els.pauseSec.hidden = settings.pauseMode !== 'fixed';
    els.pauseUnit.hidden = settings.pauseMode !== 'fixed';
    els.showLayer.checked = settings.showLayer;
    els.chainRepeats.value = String(settings.chainRepeats);
  }

  async function saveSettings(patch) {
    const settings = await store.saveSettings(patch);
    showSettings(settings);
    setStatus(els.settingsStatus, t('optSaved'));
  }

  async function exportBackup() {
    const backup = await store.exportBackup();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'memrec-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importBackup(file) {
    try {
      const text = await file.text();
      const res = await store.importBackup(text, { importSettings: els.importSettings.checked });
      setStatus(
        els.backupStatus,
        t('optImportResult', [String(res.added), String(res.updated), String(res.skipped)])
      );
      showSettings(await store.getSettings());
    } catch (err) {
      const key = { json: 'optImportErrorJson', format: 'optImportErrorFormat', version: 'optImportErrorVersion' }[err.code];
      setStatus(els.backupStatus, key ? t(key) : String(err.message || err), true);
    } finally {
      els.importFile.value = '';
    }
  }

  /** Put each step's GIF in place, or a "coming soon" note while it is missing. */
  function loadGifs() {
    for (const fig of document.querySelectorAll('.gif[data-gif]')) {
      fig.textContent = t('optGifSoon');
      const img = new Image();
      img.alt = '';
      img.addEventListener('load', () => {
        fig.replaceChildren(img);
        fig.classList.add('ready');
      });
      img.src = 'tutorial/' + fig.dataset.gif + '.gif';
    }
  }

  /**
   * The shortcuts table. Keys are physical positions (KeyboardEvent.code), so
   * the label comes from the user's layout: KeyR and KeyJ are R and J
   * everywhere, Backquote is " on Turkish Q.
   */
  async function renderKeys() {
    let layout = null;
    try {
      if (navigator.keyboard && navigator.keyboard.getLayoutMap) layout = await navigator.keyboard.getLayoutMap();
    } catch (_) {
      /* fall back to US labels */
    }
    const key = (code, fallback) => ((layout && layout.get(code)) || fallback).toLocaleUpperCase();
    const rows = [
      [[key('KeyR', 'r')], 'shortcutMark'],
      [[key('Backquote', '`')], 'shortcutCycle'],
      [[key('KeyJ', 'j')], 'shortcutLoop'],
      [['Shift', key('KeyJ', 'j')], 'shortcutChain'],
      [[key('KeyB', 'b')], 'shortcutFlag'],
      [['Ctrl', key('KeyZ', 'z')], 'shortcutUndo'],
      [['Esc'], 'shortcutEsc'],
      [[t('optMouseAlt')], 'shortcutAltClick'],
      [[t('optMouseMiddle')], 'shortcutMiddleDrag'],
      [['Shift'], 'shortcutShift'],
    ];
    $('keys').replaceChildren(
      ...rows.map(([keys, message]) => {
        const tr = document.createElement('tr');
        const k = document.createElement('td');
        for (const label of keys) {
          const kbd = document.createElement('kbd');
          kbd.textContent = label;
          k.append(kbd);
        }
        const what = document.createElement('td');
        what.textContent = t(message);
        tr.append(k, what);
        return tr;
      })
    );
  }

  async function init() {
    const first = await store.getSettings();
    await M.i18n.load(first.language);
    apply(document);
    loadGifs();
    renderKeys();
    document.documentElement.lang = first.language;
    const language = document.getElementById('language');
    language.value = first.language;
    // Saving triggers storage.onChanged below, which reloads the page in the new language.
    language.addEventListener('change', () => store.saveSettings({ language: language.value }));
    document.title = t('optTitle');
    showSettings(await store.getSettings());
    await renderLibrary();

    els.pauseMode.addEventListener('change', () => saveSettings({ pauseMode: els.pauseMode.value }));
    els.pauseMult.addEventListener('change', () => saveSettings({ pauseMultiplier: Number(els.pauseMult.value) }));
    els.pauseSec.addEventListener('change', () => saveSettings({ pauseSeconds: Number(els.pauseSec.value) }));
    els.showLayer.addEventListener('change', () => saveSettings({ showLayer: els.showLayer.checked }));
    els.chainRepeats.addEventListener('change', () => saveSettings({ chainRepeats: Number(els.chainRepeats.value) }));
    els.exportBtn.addEventListener('click', exportBackup);
    els.importFile.addEventListener('change', () => {
      const file = els.importFile.files && els.importFile.files[0];
      if (file) importBackup(file);
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (Object.keys(changes).some(M.schema.isVideoKey)) renderLibrary();
      if (changes.settings) {
        const next = M.schema.sanitizeSettings(changes.settings.newValue);
        if (next.language !== M.i18n.language) location.reload(); // redraw every string
        else showSettings(next);
      }
    });
  }

  init();
})();
