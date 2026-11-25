/*
 * MEMREC — content script entry point. Connects YouTube's page, the stored
 * data, the loop controller, the bar layer and the panel.
 */
(function (root) {
  'use strict';

  const M = root.MemRec;
  const S = M.segments;
  const yt = M.youtube;
  const schema = M.schema;
  const { t } = M.i18n;
  const store = M.storage.createStore(chrome.storage.local);

  const TICK_MS = 50;
  const SCAN_MS = 500;
  const SAVE_DELAY_MS = 400;

  // Physical keys (KeyboardEvent.code), so they sit in the same place on every
  // layout: on Turkish Q they are Ğ, Ü, ", Ş. None of them is a YouTube shortcut.
  const KEY_CODES = { a: 'BracketLeft', b: 'BracketRight', cycle: 'Backquote', loop: 'Semicolon' };

  const app = {
    videoId: null,
    record: null,
    settings: { ...schema.DEFAULT_SETTINGS },
    armedA: null,
    video: null,
    player: null,
    loadToken: 0,
    lastNotice: null,
    saveTimer: 0,
    lastLoopKey: '',
    undo: null,
  };

  const layer = M.layer.createLayer();
  const countdown = M.layer.createCountdown({ onSkip: () => looper.skipWait(performance.now()) });
  const looper = M.looper.createLooper({ video: null, onChange: onLoopChange, onPass: onPass });
  const panel = M.panel.createPanel({
    setA,
    setB,
    cancelMark,
    setBrush: (status) => saveSettings({ brush: status }),
    stopLoop,
    loopSegment: (id) => startLoop(S.find(segments(), id)),
    setStatus: (id, status) => commit(S.setStatus(segments(), id, status)),
    remove: removeSegment,
    seek: (id) => {
      const seg = S.find(segments(), id);
      if (seg && app.video) app.video.currentTime = seg.start;
    },
    setBound,
    saveSettings,
    toggleCollapsed: () => saveSettings({ panelCollapsed: !app.settings.panelCollapsed }),
    openLibrary: () => chrome.runtime.sendMessage({ type: 'memrec:openLibrary' }).catch(() => {}),
  });

  // ---------------------------------------------------------------- helpers

  function segments() {
    return app.record ? app.record.segments : [];
  }

  function duration() {
    const d = app.video && app.video.duration;
    if (Number.isFinite(d) && d > 0) return d;
    return app.record && app.record.duration > 0 ? app.record.duration : 0;
  }

  function now() {
    return performance.now();
  }

  function currentTime() {
    return app.video ? app.video.currentTime : 0;
  }

  /** Why marking is unavailable right now, as a message key, or null. */
  function notice() {
    if (app.video && app.video.duration === Infinity) return 'liveNotSupported';
    if (yt.isAdPlaying(app.player)) return 'adPlaying';
    return null;
  }

  function panelState() {
    return {
      segments: segments(),
      duration: duration(),
      armedA: app.armedA,
      settings: app.settings,
      loop: looper.snapshot(),
      notice: notice(),
    };
  }

  function render() {
    const activeId = looper.segmentId;
    layer.render(segments(), duration(), activeId);
    layer.setVisible(app.settings.showLayer && !yt.isAdPlaying(app.player));
    if (app.player) app.player.classList.toggle('memrec-on', app.settings.showLayer && !yt.isAdPlaying(app.player));
    panel.update(panelState());
  }

  // ---------------------------------------------------------------- saving

  /** Replace the segment list, redraw, and save shortly after. */
  function commit(list) {
    if (!app.record) return;
    app.record = {
      ...app.record,
      segments: list,
      title: yt.title() || app.record.title,
      duration: duration() || app.record.duration,
      updatedAt: Date.now(),
    };
    const active = looper.segmentId && S.find(list, looper.segmentId);
    if (looper.segmentId && !active) looper.stop();
    else if (active) looper.updateSegment(active);
    render();
    scheduleSave();
  }

  function scheduleSave() {
    clearTimeout(app.saveTimer);
    app.saveTimer = setTimeout(flushSave, SAVE_DELAY_MS);
  }

  function flushSave() {
    clearTimeout(app.saveTimer);
    app.saveTimer = 0;
    if (!app.record) return;
    store.saveVideo(app.record).catch((err) => console.warn('[MEMREC] save failed', err));
  }

  async function saveSettings(patch) {
    app.settings = schema.sanitizeSettings({ ...app.settings, ...patch });
    render();
    const seg = looper.segmentId && S.find(segments(), looper.segmentId);
    if (seg) looper.setPause(M.looper.pauseMs(seg, app.settings));
    try {
      app.settings = await store.saveSettings(patch);
    } catch (err) {
      console.warn('[MEMREC] settings save failed', err);
    }
  }

  // ---------------------------------------------------------------- actions

  function setA() {
    if (!app.video || notice()) return;
    app.armedA = currentTime();
    panel.updateMark(app.armedA);
  }

  function setB() {
    if (!app.video || notice()) return;
    if (app.armedA == null) {
      panel.toast(t('toastNoStart'));
      return;
    }
    try {
      const res = S.paint(
        segments(),
        { start: app.armedA, end: currentTime(), status: app.settings.brush },
        { duration: duration() }
      );
      app.armedA = null;
      commit(res.segments);
    } catch (err) {
      if (err instanceof RangeError) panel.toast(t('toastTooShort'));
      else throw err;
    }
  }

  function cancelMark() {
    app.armedA = null;
    layer.setPreview(null);
    panel.updateMark(null);
  }

  /** The segment the user means: the one being looped, else the one under the playhead. */
  function targetSegment() {
    const looping = looper.segmentId && S.find(segments(), looper.segmentId);
    return looping || S.at(segments(), currentTime());
  }

  function cycleStatus() {
    const seg = targetSegment();
    if (!seg) {
      panel.toast(t('toastNoSegmentHere'));
      return;
    }
    commit(S.setStatus(segments(), seg.id, S.nextStatus(seg.status)));
  }

  function toggleLoop() {
    if (looper.state !== 'idle') {
      stopLoop();
      return;
    }
    const seg = S.at(segments(), currentTime());
    if (seg) startLoop(seg);
    else panel.toast(t('toastNoSegmentHere'));
  }

  function startLoop(seg) {
    if (!seg || !app.video) return;
    looper.start(seg, M.looper.pauseMs(seg, app.settings), now());
  }

  function stopLoop() {
    looper.stop();
  }

  function removeSegment(id) {
    const seg = S.find(segments(), id);
    if (!seg) return;
    const before = segments();
    commit(S.remove(before, id));
    panel.toast(t('toastDeleted'), {
      label: t('undo'),
      run: () => {
        // Put it back only if nothing has been painted over that range meanwhile.
        if (!segments().some((s) => s.start < seg.end && s.end > seg.start)) {
          commit([...segments(), seg].sort((x, y) => x.start - y.start));
        }
      },
    });
  }

  function setBound(id, which) {
    const seg = S.find(segments(), id);
    if (!seg) return;
    const time = currentTime();
    const start = which === 'start' ? time : seg.start;
    const end = which === 'end' ? time : seg.end;
    try {
      commit(S.resize(segments(), id, start, end, { duration: duration() }).segments);
    } catch (err) {
      if (err instanceof RangeError) panel.toast(t('toastTooShort'));
      else throw err;
    }
  }

  // ---------------------------------------------------------------- loop callbacks

  function onLoopChange(snap) {
    if (snap.state === 'waiting') countdown.show(snap.remainingMs);
    else countdown.hide();
    const key = snap.state + '|' + snap.segmentId;
    if (key !== app.lastLoopKey) {
      app.lastLoopKey = key;
      render(); // highlight changes
    } else {
      panel.updateLoop(snap);
    }
  }

  function onPass(id) {
    commit(S.addPlay(segments(), id));
  }

  // ---------------------------------------------------------------- page wiring

  async function switchVideo(id) {
    flushSave();
    looper.stop();
    app.videoId = id;
    app.record = null;
    app.armedA = null;
    layer.setPreview(null);
    const token = ++app.loadToken;
    if (!id) {
      layer.detach();
      countdown.detach();
      panel.unmount();
      return;
    }
    const record = await store.getVideo(id);
    if (token !== app.loadToken) return; // the user navigated again meanwhile
    app.record = record;
    render();
  }

  function onMediaEvent() {
    tick();
  }

  function bindVideo(video) {
    if (app.video) {
      app.video.removeEventListener('timeupdate', onMediaEvent);
      app.video.removeEventListener('durationchange', render);
    }
    app.video = video;
    looper.setVideo(video);
    // Media events keep firing in background tabs, where timers are throttled.
    video.addEventListener('timeupdate', onMediaEvent);
    video.addEventListener('durationchange', render);
  }

  function scan() {
    const id = yt.videoIdFromUrl(location.href);
    if (id !== app.videoId) switchVideo(id);
    if (!id) return;

    const video = yt.findVideo();
    if (video && video !== app.video) bindVideo(video);
    const player = yt.findPlayer();
    if (player && player !== app.player) app.player = player;
    if (app.player) countdown.attach(app.player);

    // Ads and live streams change what can be done; redraw when that changes.
    const currentNotice = notice();
    if (currentNotice !== app.lastNotice) {
      app.lastNotice = currentNotice;
      render();
    }

    const bar = yt.findProgressBar();
    if (bar && layer.attachedTo !== bar) {
      layer.attach(bar);
      render();
    }

    const host = yt.findPanelHost();
    if (!panel.mounted || panel.mountedIn !== (host || document.body)) {
      panel.mount(host);
      render();
    }
  }

  function tick() {
    if (!app.video || !app.record) return;
    const result = looper.tick(now());
    if (result === 'stopped') render();
    const d = duration();
    const time = currentTime();
    layer.setPlayhead(time, d);
    layer.setPreview(app.armedA, time, d);
  }

  function onKeyDown(e) {
    if (!app.videoId || e.ctrlKey || e.metaKey || e.altKey || yt.isTyping(e)) return;
    let handled = true;
    switch (e.code) {
      case KEY_CODES.a:
        setA();
        break;
      case KEY_CODES.b:
        setB();
        break;
      case KEY_CODES.cycle:
        cycleStatus();
        break;
      case KEY_CODES.loop:
        toggleLoop();
        break;
      case 'Escape':
        if (app.armedA != null) cancelMark();
        else if (looper.state !== 'idle') stopLoop();
        else handled = false;
        break;
      default:
        handled = false;
    }
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  /** Alt + click on the progress bar loops the segment under the click. */
  function onBarPointer(e) {
    if (!e.altKey || !app.record) return;
    const bar = layer.attachedTo;
    if (!bar || !bar.contains(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type !== 'pointerdown') return;
    const rect = bar.getBoundingClientRect();
    const time = ((e.clientX - rect.left) / rect.width) * duration();
    const seg = S.at(segments(), time);
    if (seg) startLoop(seg);
    else panel.toast(t('toastNoSegmentHere'));
  }

  /** Show the real key labels of the user's keyboard layout (e.g. Ğ Ü on Turkish Q). */
  async function loadKeyLabels() {
    try {
      if (!navigator.keyboard || !navigator.keyboard.getLayoutMap) return;
      const map = await navigator.keyboard.getLayoutMap();
      const label = (code, fallback) => (map.get(code) || fallback).toLocaleUpperCase();
      panel.setKeys({
        a: label(KEY_CODES.a, '['),
        b: label(KEY_CODES.b, ']'),
        cycle: label(KEY_CODES.cycle, '`'),
        loop: label(KEY_CODES.loop, ';'),
      });
    } catch (_) {
      /* keep the defaults */
    }
  }

  function onStorageChanged(changes, area) {
    if (area !== 'local') return;
    if (changes.settings) {
      app.settings = schema.sanitizeSettings(changes.settings.newValue);
      render();
    }
    if (!app.videoId) return;
    const change = changes[schema.videoKey(app.videoId)];
    if (!change || app.saveTimer) return; // ignore while our own edit is pending
    const incoming = schema.sanitizeVideo(change.newValue) || schema.emptyVideo(app.videoId);
    if (!app.record || incoming.updatedAt !== app.record.updatedAt) {
      app.record = incoming;
      const active = looper.segmentId && S.find(incoming.segments, looper.segmentId);
      if (looper.segmentId && !active) looper.stop();
      render();
    }
  }

  async function init() {
    try {
      app.settings = await store.getSettings();
    } catch (_) {
      /* defaults */
    }
    chrome.storage.onChanged.addListener(onStorageChanged);
    document.addEventListener('keydown', onKeyDown, true);
    for (const type of ['pointerdown', 'mousedown', 'click']) {
      window.addEventListener(type, onBarPointer, true);
    }
    document.addEventListener('yt-navigate-finish', scan);
    window.addEventListener('popstate', scan);
    window.addEventListener('pagehide', flushSave);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushSave();
    });
    setInterval(scan, SCAN_MS);
    setInterval(tick, TICK_MS);
    loadKeyLabels();
    scan();
  }

  init();
})(globalThis);
