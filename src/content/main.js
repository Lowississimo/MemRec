/*
 * MEMREC — content script entry point. Connects YouTube's page, the stored
 * data, the loop controller, the bar layer and the panel.
 */
(function (root) {
  'use strict';

  const M = root.MemRec;
  const S = M.segments;
  const SN = M.snap;
  const yt = M.youtube;
  const schema = M.schema;
  const { t } = M.i18n;
  const store = M.storage.createStore(chrome.storage.local);

  const TICK_MS = 50;
  const SCAN_MS = 500;
  const SAVE_DELAY_MS = 400;

  // Keyboard shortcuts live in settings.keys (see core/keys.js): physical keys,
  // one key or one modifier plus a key. Defaults: R marks, E loops, Shift + E
  // chains, G changes the colour, B puts a flag; none is a YouTube shortcut.
  const KEYS = M.keys;

  // Magnet, in pixels of the progress bar (same feel on short and long videos).
  const SNAP_PX = 8; // pull towards an edge from this close
  const GRAB_PX = 10; // middle-press this close to an edge to grab it
  const DELETE_PX = 6; // drop an edge this close to the other one to delete the part
  const MARK_SNAP_MAX = 0.35; // seconds: R presses snap at most this far
  const FLAG_NEAR_MAX = 0.5; // seconds: B this close to a flag removes it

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
    history: { past: [], future: [] }, // Ctrl+Z / Ctrl+Y: { segments, flags } snapshots
    drag: null, // { id, which, time, deleting, buttons } while an edge is dragged
    scrubbing: false, // left button held on YouTube's bar
    scrubTarget: null,
    eatClicksUntil: 0, // after an edge drag, the trailing mouseup/click must not seek
    off: false, // MEMREC switched off in the popup
    chain: null, // { ids, rounds, done, nextPause } while a chain loop runs or waits to be replayed
  };

  // When the extension is reloaded or updated, this copy of the script keeps
  // running in open tabs but can no longer reach chrome.* APIs. The message
  // is read ahead of time, while it still can be.
  let reloadMsg = t('extReloaded');
  const timers = [];
  let dead = false;

  const layer = M.layer.createLayer();
  const looper = M.looper.createLooper({ video: null, onChange: onLoopChange, onPass: onPass });
  // Built in buildUi() once the chosen language is loaded, rebuilt when it changes.
  let countdown = null;
  let panel = null;
  const panelActions = {
    cancelMark,
    setBrush: (status) => saveSettings({ brush: status }),
    stopLoop,
    toggleChain,
    loopSegment: (id) => startLoop(S.find(segments(), id)),
    setStatus: (id, status) => commit(S.setStatus(segments(), id, status)),
    setLabel: (id, label) => {
      const seg = S.find(segments(), id);
      const clean = schema.sanitizeLabel(label);
      if (seg && (seg.label || '') !== clean) commit(S.setLabel(segments(), id, clean));
    },
    remove: removeSegment,
    seek: (id) => {
      const seg = S.find(segments(), id);
      if (seg && app.video) app.video.currentTime = seg.start;
    },
    seekTo: (time) => {
      if (app.video) app.video.currentTime = time;
    },
    setFlagLabel: (id, label) => {
      const flag = flags().find((f) => f.id === id);
      const clean = schema.sanitizeLabel(label);
      if (flag && (flag.label || '') !== clean) commitFlags(flags().map((f) => (f.id === id ? { ...f, label: clean } : f)));
    },
    removeFlag,
    setBound,
    saveSettings,
    toggleCollapsed: () => saveSettings({ panelCollapsed: !app.settings.panelCollapsed }),
    openHelp: () => {
      if (!contextAlive()) return shutdown();
      chrome.runtime.sendMessage({ type: 'memrec:openHelp' }).catch(() => {});
    },
  };

  /** (Re)create the panel and countdown with the current language's strings. */
  function buildUi() {
    if (panel) panel.unmount();
    if (countdown) countdown.detach();
    panel = M.panel.createPanel(panelActions);
    countdown = M.layer.createCountdown({ onSkip: () => looper.skipWait(performance.now()) });
    reloadMsg = t('extReloaded');
  }

  // ---------------------------------------------------------------- helpers

  function segments() {
    return app.record ? app.record.segments : [];
  }

  function flags() {
    return (app.record && app.record.flags) || [];
  }

  /** Where edges and the playhead may settle: part edges and flags. */
  function targets(opts = {}) {
    const extra = flags().map((f) => f.time).concat(opts.extra || []);
    return SN.edgeTargets(segments(), opts.duration ?? duration(), { excludeId: opts.excludeId, extra });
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
      flags: flags(),
      duration: duration(),
      armedA: app.armedA,
      settings: app.settings,
      loop: { ...looper.snapshot(), chain: chainInfo() },
      notice: notice(),
    };
  }

  /** Segments as drawn: while an edge is dragged, that edge follows the pointer. */
  function drawnSegments() {
    const d = app.drag;
    if (!d || d.time == null || d.deleting) return segments();
    return segments().map((s) => {
      if (s.id !== d.id) return s;
      const start = d.which === 'start' ? d.time : s.start;
      const end = d.which === 'end' ? d.time : s.end;
      return { ...s, start: Math.min(start, end), end: Math.max(start, end) };
    });
  }

  function renderLayer() {
    const active = app.chain ? chainParts().map((s) => s.id) : looper.segmentId;
    layer.render(drawnSegments(), duration(), active, app.drag);
    layer.setFlags(flags(), duration());
  }

  function render() {
    if (app.off || !panel) return;
    renderLayer();
    layer.setVisible(app.settings.showLayer && !yt.isAdPlaying(app.player));
    if (app.player) app.player.classList.toggle('memrec-on', app.settings.showLayer && !yt.isAdPlaying(app.player));
    panel.update(panelState());
  }

  // ---------------------------------------------------------------- saving

  const HISTORY_MAX = 100;

  /** Remember the parts and flags as they are now, before a change Ctrl+Z can take back. */
  function remember() {
    if (!app.record) return;
    const h = app.history;
    h.past.push({ segments: app.record.segments, flags: app.record.flags || [] });
    if (h.past.length > HISTORY_MAX) h.past.shift();
    h.future = [];
  }

  /** Ctrl+Z (back = true) or Ctrl+Y / Ctrl+Shift+Z. */
  function stepHistory(back) {
    const h = app.history;
    const from = back ? h.past : h.future;
    const to = back ? h.future : h.past;
    if (!app.record || from.length === 0) {
      panel.toast(t(back ? 'toastNothingToUndo' : 'toastNothingToRedo'));
      return;
    }
    to.push({ segments: app.record.segments, flags: app.record.flags || [] });
    const snap = from.pop();
    app.record = { ...app.record, flags: snap.flags };
    commit(snap.segments, { history: false });
    panel.toast(t(back ? 'toastUndone' : 'toastRedone'));
  }

  /**
   * Replace the segment list, redraw, and save shortly after.
   * opts.history = false for changes Ctrl+Z should skip (play counts).
   */
  function commit(list, opts = {}) {
    if (!app.record) return;
    if (opts.history !== false) remember();
    app.record = {
      ...app.record,
      segments: list,
      title: yt.title() || app.record.title,
      duration: duration() || app.record.duration,
      updatedAt: Date.now(),
    };
    if (app.chain) {
      const chained = chainSegment();
      if (chained) looper.updateSegment(chained);
      else {
        app.chain = null;
        looper.stop();
      }
    } else {
      const active = looper.segmentId && S.find(list, looper.segmentId);
      if (looper.segmentId && !active) looper.stop();
      else if (active) looper.updateSegment(active);
    }
    render();
    scheduleSave();
  }

  /** Replace the flag list, redraw, and save shortly after. */
  function commitFlags(list) {
    if (!app.record) return;
    remember();
    app.record = {
      ...app.record,
      flags: schema.sanitizeFlags(list),
      title: yt.title() || app.record.title,
      duration: duration() || app.record.duration,
      updatedAt: Date.now(),
    };
    render();
    scheduleSave();
  }

  function scheduleSave() {
    clearTimeout(app.saveTimer);
    app.saveTimer = setTimeout(flushSave, SAVE_DELAY_MS);
  }

  function contextAlive() {
    try {
      return !!(chrome.runtime && chrome.runtime.id);
    } catch (_) {
      return false;
    }
  }

  /** The extension was reloaded: stop everything and ask for a page refresh. */
  function shutdown() {
    if (dead) return;
    dead = true;
    for (const id of timers) clearInterval(id);
    clearTimeout(app.saveTimer);
    looper.stop();
    layer.detach();
    if (countdown) countdown.detach();
    if (M.onKey === onKeyDown) M.onKey = null;
    for (const type of POINTER_TYPES) window.removeEventListener(type, onBarPointer, true);
    if (panel && !app.off) panel.fatal(reloadMsg);
  }

  function flushSave() {
    clearTimeout(app.saveTimer);
    app.saveTimer = 0;
    if (!app.record || dead) return;
    if (!contextAlive()) {
      shutdown();
      return;
    }
    store.saveVideo(app.record).catch((err) => console.warn('[MEMREC] save failed', err));
  }

  async function saveSettings(patch) {
    if (!contextAlive()) {
      shutdown();
      return;
    }
    app.settings = schema.sanitizeSettings({ ...app.settings, ...patch });
    render();
    const seg = app.chain ? chainSegment() : looper.segmentId && S.find(segments(), looper.segmentId);
    if (seg) looper.setPause(pauseFor(seg));
    try {
      app.settings = await store.saveSettings(patch);
    } catch (err) {
      console.warn('[MEMREC] settings save failed', err);
    }
  }

  // ---------------------------------------------------------------- actions

  /** Seconds covered by `px` pixels of the progress bar, or 0 when it can't be measured. */
  function pxToSec(px, rect) {
    const r = rect || (layer.attachedTo && layer.attachedTo.getBoundingClientRect());
    return r && r.width > 0 ? (px * duration()) / r.width : 0;
  }

  /** The playhead time, pulled onto a nearby edge so parts meet without gaps. */
  function markTime() {
    const time = currentTime();
    const threshold = Math.min(pxToSec(SNAP_PX), MARK_SNAP_MAX);
    return SN.snap(time, targets(), threshold).time;
  }

  function setA() {
    if (!app.video || notice()) return;
    app.armedA = markTime();
    panel.updateMark(app.armedA);
  }

  /** R: first press marks the start, the next one the end. */
  function toggleMark() {
    if (app.armedA == null) setA();
    else setB();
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
        { start: app.armedA, end: markTime(), status: app.settings.brush },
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

  /** B: put a flag here, or take away the flag that is already here. */
  function toggleFlag() {
    if (!app.video || notice()) return;
    const time = currentTime();
    const near = Math.max(Math.min(pxToSec(GRAB_PX), FLAG_NEAR_MAX), 0.15);
    const hit = flags().find((f) => Math.abs(f.time - time) <= near);
    if (hit) {
      removeFlag(hit.id);
      return;
    }
    const id = S.makeId();
    commitFlags([...flags(), { id, time, label: '' }]);
    panel.toast(t('toastFlagAdded'), { label: t('flagNameIt'), run: () => panel.focusLabel(id) });
  }

  function removeFlag(id) {
    const flag = flags().find((f) => f.id === id);
    if (!flag) return;
    commitFlags(flags().filter((f) => f.id !== id));
    panel.toast(t('toastFlagRemoved'), {
      label: t('undo'),
      run: () => commitFlags([...flags(), flag]),
    });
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

  /** Returns false when there was nothing to do, so the key can go to YouTube. */
  function toggleLoop() {
    if (looper.state !== 'idle') {
      stopLoop();
      return true;
    }
    const seg = S.nearest(segments(), currentTime());
    if (!seg) {
      panel.toast(t('toastNoSegmentHere'));
      return true;
    }
    startLoop(seg);
    return true;
  }

  function startLoop(seg) {
    if (!seg || !app.video) return;
    app.chain = null;
    looper.start(seg, M.looper.pauseMs(seg, app.settings), now());
  }

  // ---------------------------------------------------------------- chain loop
  //
  // Shift + E (or the Chain button): every part of the video, one after the
  // other, from the first. When a part ends the video jumps straight to the
  // next one (no pause, no loop in between). After the last part one round is
  // over: the usual pause, then back to the first part. After
  // settings.chainRepeats rounds the chain stops. The looper only sees one
  // stretch, first start to last end; tick() skips the gaps.

  const CHAIN_ID = 'memrec-chain';

  /** The parts in the chain, in playing order. */
  function chainParts() {
    const c = app.chain;
    if (!c) return [];
    return c.ids
      .map((id) => S.find(segments(), id))
      .filter(Boolean)
      .sort((a, b) => a.start - b.start);
  }

  function chainSegment() {
    const parts = chainParts();
    if (parts.length === 0) return null;
    return { id: CHAIN_ID, start: parts[0].start, end: Math.max(...parts.map((s) => s.end)) };
  }

  /** Pause after a round: based on what was heard, not on the gaps. */
  function pauseFor(seg) {
    if (seg && seg.id === CHAIN_ID) return M.looper.pauseMs({ start: 0, end: S.heardLength(chainParts()) }, app.settings);
    return M.looper.pauseMs(seg, app.settings);
  }

  /** While a chain plays: jump over the gap after a part to the next part. */
  function skipChainGap() {
    if (!app.chain || looper.state !== 'playing' || !app.video || app.video.paused || app.video.seeking) return;
    const to = S.gapJump(chainParts(), currentTime());
    if (to != null) app.video.currentTime = to;
  }

  function chainInfo() {
    const c = app.chain;
    if (!c) return null;
    const rounds = app.settings.chainRepeats;
    return { total: chainParts().length, round: Math.min(c.rounds + 1, rounds), rounds, done: !!c.done };
  }

  function startChain() {
    const list = segments();
    if (list.length === 0 || !app.video || notice()) {
      panel.toast(t('toastNoSegmentHere'));
      return;
    }
    if (looper.state !== 'idle') looper.stop();
    app.chain = { ids: list.map((s) => s.id), rounds: 0, done: false, nextPause: null };
    const seg = chainSegment();
    looper.start(seg, pauseFor(seg), now());
  }

  function toggleChain() {
    if (app.chain) stopLoop();
    else startChain();
  }

  /** A round is over (the last part ended): count it, or finish the chain. */
  function chainPass() {
    const c = app.chain;
    // Every part heard in this round counts as played.
    let list = segments();
    for (const s of chainParts()) list = S.addPlay(list, s.id);
    commit(list, { history: false });
    if (!app.chain) return; // the parts were deleted meanwhile
    c.rounds += 1;
    if (c.rounds < app.settings.chainRepeats) {
      render();
      return;
    }
    // Finished, but still armed: go back into the chain (e.g. to the first
    // part) and it starts over. Stop / Esc ends it. The video keeps playing
    // from where it is.
    c.done = true;
    c.doneAt = currentTime();
    looper.stop();
    panel.toast(t('toastChainDone'));
    render();
  }

  /** A finished chain starts over when the video plays again inside it. */
  function replayChain() {
    const c = app.chain;
    if (!c || !c.done || looper.state !== 'idle' || !app.video || app.video.paused || app.video.seeking) return;
    const seg = chainSegment();
    const t = currentTime();
    // Only after the user went back: right after finishing the playhead is
    // still at the end of the last part and plays on from there.
    if (!seg || t < seg.start - 0.5 || t >= seg.end || t > c.doneAt - 1) return;
    c.done = false;
    c.rounds = 0;
    looper.start(seg, pauseFor(seg), now());
  }

  function stopLoop() {
    const hadChain = !!app.chain;
    app.chain = null;
    looper.stop();
    if (hadChain) render();
  }

  function removeSegment(id) {
    const seg = S.find(segments(), id);
    if (!seg) return;
    const before = segments();
    commit(S.remove(before, id));
    panel.toast(t('toastDeleted'), {
      label: t('undo'),
      run: () => {
        if (!S.find(segments(), seg.id)) commit([...segments(), seg].sort((x, y) => x.start - y.start));
      },
    });
  }

  function setBound(id, which) {
    setBoundTo(id, which, currentTime());
  }

  function setBoundTo(id, which, time) {
    const seg = S.find(segments(), id);
    if (!seg) return;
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
    if (snap.state === 'idle' && app.chain && !app.chain.done) app.chain = null;
    if (app.chain && snap.state === 'playing' && app.chain.nextPause != null) {
      const pause = app.chain.nextPause;
      app.chain.nextPause = null;
      looper.setPause(pause); // emits again, with nextPause cleared
      return;
    }
    snap = { ...snap, chain: chainInfo() };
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
    if (id === CHAIN_ID) chainPass();
    else commit(S.addPlay(segments(), id), { history: false });
  }

  // ---------------------------------------------------------------- page wiring

  async function switchVideo(id) {
    flushSave();
    looper.stop();
    app.videoId = id;
    app.record = null;
    app.history = { past: [], future: [] };
    app.armedA = null;
    app.drag = null;
    app.scrubbing = false;
    layer.setPreview(null);
    layer.setSnap(null);
    layer.setHoverTip(null);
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

  /** Switched off in the popup: take everything off the page. */
  function goOff() {
    flushSave();
    looper.stop();
    app.off = true;
    app.armedA = null;
    app.drag = null;
    app.scrubbing = false;
    layer.setPreview(null);
    layer.setSnap(null);
    layer.detach();
    if (countdown) countdown.detach();
    if (panel) panel.unmount();
    if (app.player) app.player.classList.remove('memrec-on');
  }

  function scan() {
    if (dead) return;
    if (!contextAlive()) {
      shutdown();
      return;
    }
    if (!app.settings.enabled) {
      if (!app.off) goOff();
      return;
    }
    if (app.off) {
      // Back on: the checks below attach the layer and panel again.
      app.off = false;
      app.videoId = undefined; // forces a fresh load of the current video
    }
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
    if (dead || app.off || !app.video || !app.record) return;
    skipChainGap();
    replayChain();
    const result = looper.tick(now());
    if (result === 'stopped') render();
    const d = duration();
    const time = currentTime();
    layer.setPlayhead(time, d);
    layer.setPreview(app.armedA, time, d, app.settings.brush);
  }

  function onKeyDown(e) {
    // Ctrl+Z undoes the last change to parts and flags; Ctrl+Y or Ctrl+Shift+Z redoes it.
    if (!app.off && app.videoId && (e.ctrlKey || e.metaKey) && !e.altKey && !app.drag && !yt.isTyping(e)) {
      const undo = e.code === 'KeyZ' && !e.shiftKey;
      const redo = e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey);
      if (undo || redo) {
        stepHistory(undo);
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
    }
    if (app.off || !app.videoId || yt.isTyping(e)) return;
    if (app.drag) {
      if (e.code === 'Escape') {
        dragEnd(true);
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    let handled = true;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    if (e.code === 'Escape' && plain) {
      if (app.armedA != null) cancelMark();
      else if (looper.state !== 'idle' || app.chain) stopLoop();
      else handled = false;
    } else {
      switch (KEYS.actionFor(app.settings.keys || KEYS.DEFAULT_KEYS, e)) {
        case 'mark':
          toggleMark();
          break;
        case 'loop':
          handled = toggleLoop();
          break;
        case 'chain':
          toggleChain();
          break;
        case 'cycle':
          cycleStatus();
          break;
        case 'flag':
          toggleFlag();
          break;
        default:
          handled = false;
      }
    }
    if (handled) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  // ---------------------------------------------------------------- progress bar pointer
  //
  //   Alt + click            loop the part under the pointer
  //   middle button + drag   move the nearest edge of a part (magnetic);
  //   or Alt + left drag     dropping it on the other edge deletes the part
  //   left button (YouTube)  seeking as usual, but the playhead snaps to edges
  //   Shift                  hold to turn the magnet off

  const POINTER_TYPES = ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick'];

  function swallow(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function barRect() {
    const bar = layer.attachedTo;
    return bar ? bar.getBoundingClientRect() : null;
  }

  function timeAt(e, rect) {
    if (!rect || !(rect.width > 0)) return 0;
    const x = Math.min(rect.width, Math.max(0, e.clientX - rect.left));
    return (x / rect.width) * duration();
  }

  /** Can parts be edited on the bar right now? */
  function barEditable() {
    return !!app.record && !!app.video && app.settings.showLayer && !notice() && duration() > 0;
  }

  function loopAt(e) {
    const seg = S.at(segments(), timeAt(e, barRect()));
    if (seg) startLoop(seg);
    else panel.toast(t('toastNoSegmentHere'));
  }

  function updateEdgeHover(e) {
    const bar = layer.attachedTo;
    if (!bar) return;
    let near = false;
    if (barEditable()) {
      const rect = bar.getBoundingClientRect();
      const time = timeAt(e, rect);
      const threshold = pxToSec(GRAB_PX, rect);
      near = segments().some((s) => Math.abs(s.start - time) <= threshold || Math.abs(s.end - time) <= threshold);
    }
    bar.classList.toggle('memrec-edge-hover', near);
  }

  /** The part edge under the pointer, or null. */
  function edgeAt(e) {
    if (!barEditable()) return null;
    const rect = barRect();
    return SN.grabEdge(segments(), timeAt(e, rect), pxToSec(GRAB_PX, rect));
  }

  /** Start dragging an edge; `buttons` is the mouse button holding it (4 middle, 1 left). */
  /** Hovering the bar: a flag shows its name (or time), a labelled part its label. */
  function updateHoverTip(e) {
    const bar = layer.attachedTo;
    if (!bar || !barEditable()) {
      layer.setHoverTip(null);
      return;
    }
    const rect = bar.getBoundingClientRect();
    const time = timeAt(e, rect);
    const near = pxToSec(GRAB_PX, rect);
    let best = null;
    for (const f of flags()) {
      const dist = Math.abs(f.time - time);
      if (dist <= near && (!best || dist < best.dist)) best = { flag: f, dist };
    }
    if (best) {
      layer.setHoverTip(best.flag.time, duration(), best.flag.label || S.formatTime(best.flag.time), true);
      return;
    }
    const seg = S.at(segments(), time);
    if (seg && seg.label) layer.setHoverTip(time, duration(), seg.label, false);
    else layer.setHoverTip(null);
  }

  function dragStart(grab, buttons) {
    layer.setHoverTip(null);
    const seg = S.find(segments(), grab.id);
    app.drag = { ...grab, time: seg[grab.which], deleting: false, buttons };
    layer.setPreview(null);
    layer.setTip(app.drag.time, duration(), S.formatTime(app.drag.time));
    renderLayer();
  }

  function dragMove(e) {
    const d = app.drag;
    const seg = d && S.find(segments(), d.id);
    if (!seg) {
      dragEnd(true);
      return;
    }
    const rect = barRect();
    const raw = timeAt(e, rect);
    const near = targets({ excludeId: d.id, extra: [currentTime()] });
    const res = e.shiftKey ? { time: raw, target: null } : SN.snap(raw, near, pxToSec(SNAP_PX, rect));
    const other = d.which === 'start' ? seg.end : seg.start;
    const gap = Math.max(pxToSec(DELETE_PX, rect), S.MIN_LENGTH);
    d.time = res.time;
    // Past or onto the other edge: the part is about to be deleted.
    d.deleting = d.which === 'start' ? res.time > other - gap : res.time < other + gap;
    layer.setSnap(d.deleting ? null : res.target, duration());
    layer.setTip(res.time, duration(), d.deleting ? '✕' : S.formatTime(res.time));
    renderLayer();
  }

  function dragEnd(cancel) {
    const d = app.drag;
    app.drag = null;
    layer.setSnap(null);
    layer.setTip(null);
    if (!d) return;
    if (cancel) render();
    else if (d.deleting) removeSegment(d.id);
    else setBoundTo(d.id, d.which, d.time);
  }

  function scrubMove(e) {
    if (e.shiftKey || !barEditable()) {
      app.scrubTarget = null;
    } else {
      const rect = barRect();
      // Not the very end: snapping there would finish the video.
      app.scrubTarget = SN.snap(timeAt(e, rect), targets({ duration: 0 }), pxToSec(SNAP_PX, rect)).target;
    }
    layer.setSnap(app.scrubTarget, duration());
  }

  function scrubEnd(e) {
    scrubMove(e);
    const target = app.scrubTarget;
    app.scrubbing = false;
    app.scrubTarget = null;
    layer.setSnap(null);
    if (target == null) return;
    // YouTube seeks on release first; move the playhead onto the edge after it.
    const place = () => {
      if (app.video) app.video.currentTime = target;
    };
    setTimeout(place, 0);
    setTimeout(place, 80);
  }

  function onBarPointer(e) {
    if (app.off || !app.record) return;

    // An edge drag owns every pointer event until the button is released.
    if (app.drag) {
      swallow(e);
      if (e.type === 'pointermove') {
        if (e.buttons & app.drag.buttons) dragMove(e);
        else dragEnd(false); // released outside the window
      } else if (e.type === 'pointerup') {
        dragMove(e);
        dragEnd(false);
        app.eatClicksUntil = now() + 300;
      }
      return;
    }
    if ((e.type === 'mouseup' || e.type === 'click' || e.type === 'auxclick') && now() < app.eatClicksUntil) {
      swallow(e);
      return;
    }

    // While YouTube seeks, only watch where the pointer is.
    if (app.scrubbing) {
      if (e.type === 'pointermove') scrubMove(e);
      else if (e.type === 'pointerup') scrubEnd(e);
      return;
    }

    const bar = layer.attachedTo;
    if (!bar || !bar.contains(e.target)) {
      if (bar && e.type === 'pointermove') {
        bar.classList.remove('memrec-edge-hover');
        layer.setHoverTip(null);
      }
      return;
    }
    if (e.type === 'pointermove') {
      updateEdgeHover(e);
      updateHoverTip(e);
      return;
    }
    if (e.altKey) {
      swallow(e);
      if (e.type === 'pointerdown' && e.button === 0) {
        // On an edge Alt + left drag moves it, anywhere else it loops the part.
        const grab = edgeAt(e);
        if (grab) dragStart(grab, 1);
        else loopAt(e);
      }
      return;
    }
    if (e.button === 1) {
      if (e.type === 'pointerdown') {
        // Not cancelled here, so mousedown still fires and is cancelled
        // below: that is what stops the middle-button autoscroll.
        e.stopImmediatePropagation();
        const grab = edgeAt(e);
        if (grab) dragStart(grab, 4);
        else if (barEditable()) panel.toast(t('toastNoSegmentHere'));
      } else {
        swallow(e);
      }
      return;
    }
    if (e.type === 'pointerdown' && e.button === 0) {
      app.scrubbing = true;
      layer.setHoverTip(null);
      scrubMove(e);
    }
  }

  async function onStorageChanged(changes, area) {
    if (area !== 'local' || dead) return;
    if (changes.settings) {
      const before = app.settings;
      app.settings = schema.sanitizeSettings(changes.settings.newValue);
      if (app.settings.language !== before.language) {
        await M.i18n.load(app.settings.language);
        buildUi();
        if (!app.off) scan(); // mounts the new panel
      }
      if (app.settings.enabled !== before.enabled) scan();
      render();
    }
    if (!app.videoId) return;
    const change = changes[schema.videoKey(app.videoId)];
    if (!change || app.saveTimer) return; // ignore while our own edit is pending
    const incoming = schema.sanitizeVideo(change.newValue) || schema.emptyVideo(app.videoId);
    if (!app.record || incoming.updatedAt !== app.record.updatedAt) {
      app.record = incoming;
      if (app.chain) {
        if (!chainSegment()) {
          app.chain = null;
          looper.stop();
        }
      } else {
        const active = looper.segmentId && S.find(incoming.segments, looper.segmentId);
        if (looper.segmentId && !active) looper.stop();
      }
      render();
    }
  }

  async function init() {
    try {
      app.settings = await store.getSettings();
    } catch (_) {
      /* defaults */
    }
    await M.i18n.load(app.settings.language);
    buildUi();
    chrome.storage.onChanged.addListener(onStorageChanged);
    M.onKey = onKeyDown; // called by early.js, ahead of YouTube's listeners
    for (const type of POINTER_TYPES) {
      window.addEventListener(type, onBarPointer, true);
    }
    window.addEventListener('blur', () => {
      if (app.drag) dragEnd(true);
      app.scrubbing = false;
      layer.setSnap(null);
    });
    document.addEventListener('yt-navigate-finish', scan);
    window.addEventListener('popstate', scan);
    window.addEventListener('pagehide', flushSave);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushSave();
    });
    timers.push(setInterval(scan, SCAN_MS), setInterval(tick, TICK_MS));
    scan();
  }

  init();
})(globalThis);
