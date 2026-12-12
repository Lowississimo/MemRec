/*
 * MEMREC — segment logic.
 *
 * Pure functions, no DOM and no chrome.* APIs, so they run both inside the
 * extension and under `node --test`.
 *
 * A "segment" is a marked range of a video with a memorization status:
 *   { id, start, end, status, plays, createdAt, updatedAt }
 * Times are in seconds. Parts may overlap: they stack like layers, the
 * newest (latest createdAt) on top. Overlapping never cuts or merges the
 * part underneath; what shows at a moment is the top part there.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MemRec = root.MemRec || {}).segments = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** learned = memorized (green), shaky = mixing it up (orange), new = not yet (red). */
  const STATUSES = Object.freeze(['learned', 'shaky', 'new']);
  const CYCLE = Object.freeze(['new', 'shaky', 'learned']);

  /** Pieces shorter than this (seconds) are dropped instead of kept as slivers. */
  const MIN_LENGTH = 0.25;

  function isStatus(s) {
    return STATUSES.includes(s);
  }

  let counter = 0;
  function makeId() {
    counter = (counter + 1) % 1e6;
    return (
      Date.now().toString(36) +
      '-' +
      counter.toString(36) +
      '-' +
      Math.random().toString(36).slice(2, 6)
    );
  }

  function round(t) {
    return Math.round(t * 1000) / 1000;
  }

  /**
   * Order and clamp a start/end pair. Returns null when the range is not
   * usable (not a number, or shorter than MIN_LENGTH after clamping).
   */
  function normalize(start, end, duration) {
    let a = Number(start);
    let b = Number(end);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (a > b) [a, b] = [b, a];
    a = Math.max(0, a);
    if (Number.isFinite(duration) && duration > 0) b = Math.min(b, duration);
    a = round(a);
    b = round(b);
    if (b - a < MIN_LENGTH) return null;
    return { start: a, end: b };
  }

  function sort(list) {
    return list.slice().sort((x, y) => x.start - y.start || x.end - y.end);
  }

  /** Bottom to top: oldest first; equal times keep their list order. */
  function layerOrder(list) {
    return list
      .map((s, i) => [s, i])
      .sort((x, y) => (x[0].createdAt || 0) - (y[0].createdAt || 0) || x[1] - y[1])
      .map((x) => x[0]);
  }

  /**
   * Add a part on top of the others. Parts underneath are left as they are.
   * Returns the new list (sorted by start) and the created segment. The input
   * list is not modified.
   *
   * opts: { duration, now, makeId }
   */
  function paint(segments, input, opts = {}) {
    const now = opts.now ?? Date.now();
    const newId = opts.makeId || makeId;
    const range = normalize(input.start, input.end, opts.duration);
    if (!range) throw new RangeError('Segment is too short or invalid');
    const status = input.status ?? 'new';
    if (!isStatus(status)) throw new TypeError('Unknown status: ' + status);

    const out = segments.slice();
    const created = {
      id: input.id || newId(),
      start: range.start,
      end: range.end,
      status,
      plays: Number.isInteger(input.plays) ? input.plays : 0,
      createdAt: input.createdAt ?? now,
      updatedAt: now,
    };
    out.push(created);
    return { segments: sort(out), segment: created };
  }

  /** Move a segment's bounds. It keeps its layer; other parts are not touched. */
  function resize(segments, id, start, end, opts = {}) {
    const seg = find(segments, id);
    if (!seg) throw new RangeError('No segment with id ' + id);
    return paint(remove(segments, id), { ...seg, start, end }, opts);
  }

  function setStatus(segments, id, status, now = Date.now()) {
    if (!isStatus(status)) throw new TypeError('Unknown status: ' + status);
    return segments.map((s) => (s.id === id ? { ...s, status, updatedAt: now } : s));
  }

  function setLabel(segments, id, label, now = Date.now()) {
    return segments.map((s) => (s.id === id ? { ...s, label, updatedAt: now } : s));
  }

  function nextStatus(status) {
    const i = CYCLE.indexOf(status);
    return CYCLE[(i + 1) % CYCLE.length];
  }

  function addPlay(segments, id, now = Date.now()) {
    return segments.map((s) =>
      s.id === id ? { ...s, plays: (s.plays || 0) + 1, updatedAt: now } : s
    );
  }

  function remove(segments, id) {
    return segments.filter((s) => s.id !== id);
  }

  function find(segments, id) {
    return segments.find((s) => s.id === id) || null;
  }

  /** The top part covering time t (start inclusive, end exclusive), or null. */
  function at(segments, t) {
    const here = layerOrder(segments.filter((s) => t >= s.start && t < s.end));
    return here.length ? here[here.length - 1] : null;
  }

  /**
   * The part J should loop at time t: the top part under t; else the part
   * that ended last before t (the one just heard or just marked); else the
   * first part after t. null only when there are no parts.
   */
  function nearest(segments, t) {
    const here = at(segments, t);
    if (here) return here;
    let best = null;
    for (const s of segments) {
      if (s.end <= t && (!best || s.end > best.end)) best = s;
    }
    if (best) return best;
    for (const s of segments) {
      if (s.start > t && (!best || s.start < best.start)) best = s;
    }
    return best;
  }

  /**
   * Playing several parts in a row (a chain): when the playhead is in the gap
   * after one part, the time to jump to (the start of the next part); null
   * while it is inside a part, or before the first / after the last one.
   * `parts` is in playing order (by start).
   */
  function gapJump(parts, t) {
    if (parts.length < 2 || t < parts[0].start) return null;
    if (parts.some((s) => t >= s.start && t < s.end)) return null;
    const next = parts.find((s) => s.start > t);
    return next ? next.start : null;
  }

  /** Seconds actually heard when parts are played in a row (gaps skipped, overlaps once). */
  function heardLength(parts) {
    return visible(parts).reduce((sum, p) => sum + (p.end - p.start), 0);
  }

  /**
   * What shows on the bar: the timeline cut at every edge, each piece taking
   * the status of the top part over it. [{ start, end, status }]
   */
  function visible(segments) {
    const edges = [...new Set(segments.flatMap((s) => [s.start, s.end]))].sort((a, b) => a - b);
    const out = [];
    for (let i = 1; i < edges.length; i++) {
      const top = at(segments, (edges[i - 1] + edges[i]) / 2);
      if (!top) continue;
      const last = out[out.length - 1];
      // Pieces of the same part that touch are one visible stretch.
      if (last && last.id === top.id && last.end === edges[i - 1]) last.end = edges[i];
      else out.push({ id: top.id, start: edges[i - 1], end: edges[i], status: top.status });
    }
    return out;
  }

  /**
   * Totals per status in seconds, counting only what shows (the top part
   * where parts overlap), so overlapping time is not counted twice.
   * learnedShare = learned / marked time; coverage = marked time / duration;
   * videoShare = learned / duration (how much of the whole video is memorized).
   */
  function stats(segments, duration) {
    const totals = { learned: 0, shaky: 0, new: 0 };
    for (const s of visible(segments)) {
      if (isStatus(s.status)) totals[s.status] += s.end - s.start;
    }
    const marked = totals.learned + totals.shaky + totals.new;
    const d = Number.isFinite(duration) && duration > 0 ? duration : null;
    return {
      count: segments.length,
      learned: round(totals.learned),
      shaky: round(totals.shaky),
      new: round(totals.new),
      marked: round(marked),
      learnedShare: marked > 0 ? totals.learned / marked : 0,
      coverage: d ? Math.min(1, marked / d) : null,
      videoShare: d ? Math.min(1, totals.learned / d) : null,
    };
  }

  /** Percent positions for drawing segments on a bar, bottom layer first. */
  function toPercent(segments, duration) {
    if (!(Number.isFinite(duration) && duration > 0)) return [];
    return layerOrder(segments)
      .filter((s) => s.end > 0 && s.start < duration)
      .map((s) => {
        const a = Math.max(0, s.start) / duration;
        const b = Math.min(duration, s.end) / duration;
        return { id: s.id, status: s.status, left: a * 100, width: (b - a) * 100 };
      });
  }

  /** 65.34 -> "1:05.3", 3725 -> "1:02:05.0". */
  function formatTime(sec, opts = {}) {
    const tenths = opts.tenths !== false;
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const totalTenths = Math.round(sec * 10);
    const t = tenths ? totalTenths / 10 : Math.round(sec);
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    const ss = tenths ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }

  /** "1:05.3" -> 65.3, "90" -> 90, "1:02:03" -> 3723. NaN when unparseable. */
  function parseTime(str) {
    if (typeof str === 'number') return str;
    const text = String(str).trim().replace(',', '.');
    if (!/^\d+(\.\d+)?$|^\d+:\d{1,2}(\.\d+)?$|^\d+:\d{1,2}:\d{1,2}(\.\d+)?$/.test(text)) return NaN;
    return text.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
  }

  return {
    STATUSES,
    MIN_LENGTH,
    isStatus,
    makeId,
    normalize,
    paint,
    resize,
    setStatus,
    setLabel,
    nextStatus,
    addPlay,
    remove,
    find,
    at,
    nearest,
    gapJump,
    heardLength,
    layerOrder,
    visible,
    stats,
    toPercent,
    formatTime,
    parseTime,
  };
});
