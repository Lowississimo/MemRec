/*
 * MEMREC — magnetic snapping for the progress bar.
 *
 * Pure functions, no DOM: the caller turns its pixel threshold into seconds
 * (threshold = px * duration / barWidth) so the magnet feels the same on a
 * 3-minute and a 2-hour video.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MemRec = root.MemRec || {}).snap = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * Every place worth snapping to: the start and end of the video and the
   * edges of each segment. opts.excludeId leaves out one segment (the one
   * being dragged); opts.extra adds more times (e.g. the playhead).
   */
  function edgeTargets(segments, duration, opts = {}) {
    const out = [0];
    if (Number.isFinite(duration) && duration > 0) out.push(duration);
    for (const s of segments) {
      if (s.id === opts.excludeId) continue;
      out.push(s.start, s.end);
    }
    for (const t of opts.extra || []) if (Number.isFinite(t)) out.push(t);
    return [...new Set(out)].sort((a, b) => a - b);
  }

  /**
   * The nearest target within `threshold` seconds of `time`.
   * Returns { time, target } where target is null when nothing was close.
   */
  function snap(time, targets, threshold) {
    let best = null;
    let bestDist = Infinity;
    if (Number.isFinite(threshold) && threshold > 0) {
      for (const target of targets) {
        const dist = Math.abs(target - time);
        if (dist <= threshold && dist < bestDist) {
          best = target;
          bestDist = dist;
        }
      }
    }
    return best == null ? { time, target: null } : { time: best, target: best };
  }

  /**
   * The segment edge closest to `time` within `threshold` seconds, or, when
   * `time` is inside a segment, that segment's nearer edge.
   * Returns { id, which: 'start'|'end' } or null.
   */
  function grabEdge(segments, time, threshold) {
    let best = null;
    let bestDist = Infinity;
    for (const s of segments) {
      for (const which of ['start', 'end']) {
        const dist = Math.abs(s[which] - time);
        if (dist <= threshold && dist < bestDist) {
          best = { id: s.id, which };
          bestDist = dist;
        }
      }
    }
    if (best) return best;
    const inside = segments.find((s) => time >= s.start && time < s.end);
    if (!inside) return null;
    return { id: inside.id, which: time - inside.start < inside.end - time ? 'start' : 'end' };
  }

  return { edgeTargets, snap, grabEdge };
});
