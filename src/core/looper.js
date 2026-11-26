/*
 * MEMREC — loop controller.
 *
 * A small state machine that repeats one segment of a <video>, with an
 * optional pause after each pass so the user can recite what they heard.
 *
 *   idle ──start()──▶ playing ──reaches end──▶ waiting ──pause over──▶ playing …
 *                        │                        │
 *                        └── seek outside ──▶ idle └── user presses play ──▶ playing
 *
 * It has no timers of its own: the caller drives it with tick(now), so the
 * same code runs in the page (setInterval + media events) and in tests (a
 * fake video and a fake clock).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MemRec = root.MemRec || {}).looper = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** How close to the end (s) counts as "reached the end". */
  const END_EPSILON = 0.05;
  /** A jump further than this outside the segment means the user seeked away. */
  const SEEK_TOLERANCE = 1.0;
  /** After we seek, ignore position checks for this long (ms) while the video catches up. */
  const SEEK_GUARD_MS = 600;
  /** Stop this far before the very end of the video so the player doesn't end/autoplay. */
  const VIDEO_END_MARGIN = 0.3;
  const MAX_PAUSE_MS = 120000;

  /**
   * How long to wait after each pass.
   * settings.pauseMode: 'auto' (segment length × multiplier) | 'fixed' | 'off'
   */
  function pauseMs(segment, settings) {
    const mode = settings && settings.pauseMode;
    if (mode === 'off') return 0;
    let ms;
    if (mode === 'fixed') {
      ms = Number(settings.pauseSeconds) * 1000;
    } else {
      const len = Math.max(0, segment.end - segment.start);
      const k = Number(settings && settings.pauseMultiplier);
      ms = len * (Number.isFinite(k) ? k : 1) * 1000;
    }
    if (!Number.isFinite(ms) || ms < 0) ms = 0;
    return Math.min(MAX_PAUSE_MS, Math.round(ms / 100) * 100);
  }

  function playQuietly(video) {
    try {
      const p = video.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {
      /* autoplay blocked or element gone; the next tick will retry */
    }
  }

  /**
   * options: { video, onChange(snapshot), onPass(segmentId) }
   * snapshot: { state, segmentId, passes, remainingMs, pauseMs }
   */
  function createLooper(options) {
    let video = options.video;
    const onChange = options.onChange || function () {};
    const onPass = options.onPass || function () {};

    let state = 'idle';
    let seg = null;
    let waitMs = 0;
    let waitUntil = 0;
    let guardUntil = 0;
    let passes = 0;
    let lastNow = 0;

    function effectiveEnd() {
      const d = video && video.duration;
      if (Number.isFinite(d) && d > 0) return Math.min(seg.end, d - VIDEO_END_MARGIN);
      return seg.end;
    }

    function snapshot() {
      return {
        state,
        segmentId: seg ? seg.id : null,
        passes,
        pauseMs: waitMs,
        remainingMs: state === 'waiting' ? Math.max(0, waitUntil - lastNow) : 0,
      };
    }

    function emit() {
      onChange(snapshot());
    }

    function jumpToStart(now) {
      video.currentTime = seg.start;
      guardUntil = now + SEEK_GUARD_MS;
      state = 'playing';
      playQuietly(video);
      emit();
    }

    function start(segment, pause, now) {
      lastNow = now;
      seg = { id: segment.id, start: segment.start, end: segment.end };
      waitMs = Math.max(0, pause || 0);
      passes = 0;
      jumpToStart(now);
    }

    function stop() {
      if (state === 'idle') return;
      state = 'idle';
      seg = null;
      emit();
    }

    /** Keep looping the same segment after its bounds changed. */
    function updateSegment(segment) {
      if (seg && segment && segment.id === seg.id) {
        seg = { id: segment.id, start: segment.start, end: segment.end };
        emit();
      }
    }

    function setPause(ms) {
      waitMs = Math.max(0, ms || 0);
      if (state === 'waiting') waitUntil = Math.min(waitUntil, lastNow + waitMs);
      emit();
    }

    /** Skip the remaining pause and replay now. */
    function skipWait(now) {
      if (state === 'waiting') jumpToStart(now);
    }

    function setVideo(v) {
      stop();
      video = v;
    }

    /** Returns 'stopped' when the loop ended because the user seeked away. */
    function tick(now) {
      lastNow = now;
      if (state === 'idle' || !video) return null;
      const t = video.currentTime;

      if (state === 'playing') {
        if (now >= guardUntil && (t < seg.start - SEEK_TOLERANCE || t > seg.end + SEEK_TOLERANCE)) {
          stop();
          return 'stopped';
        }
        if (now >= guardUntil && (t >= effectiveEnd() - END_EPSILON || video.ended)) {
          passes += 1;
          onPass(seg.id);
          if (state === 'idle') return null; // onPass ended the loop (a finished chain)
          if (waitMs > 0) {
            video.pause();
            state = 'waiting';
            waitUntil = now + waitMs;
            emit();
          } else {
            jumpToStart(now);
          }
        }
        return null;
      }

      // waiting
      if (!video.paused) {
        // The user pressed play during the pause: start the next pass right away.
        jumpToStart(now);
      } else if (now >= waitUntil) {
        jumpToStart(now);
      } else {
        emit(); // countdown update
      }
      return null;
    }

    return {
      start,
      stop,
      tick,
      skipWait,
      setPause,
      setVideo,
      updateSegment,
      snapshot,
      get state() {
        return state;
      },
      get segmentId() {
        return seg ? seg.id : null;
      },
    };
  }

  return { createLooper, pauseMs, END_EPSILON, SEEK_TOLERANCE, SEEK_GUARD_MS, VIDEO_END_MARGIN };
});
