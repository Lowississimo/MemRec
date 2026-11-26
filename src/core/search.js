/*
 * MEMREC — search across every saved video: flag names, part labels and
 * video titles. Pure functions, no DOM.
 *
 * Matching ignores case and accents and treats Turkish letters as their
 * plain forms (ı/i/İ, ş, ç, ğ, ö, ü), so "ozet" finds "Özet". Every word of
 * the query must appear; a label hit must contain at least one of them in
 * the label itself, so a matching title does not list every label of that
 * video.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MemRec = root.MemRec || {}).search = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** Lower case, no accents, ı → i. */
  function fold(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/ı/g, 'i')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
  }

  function words(query) {
    return fold(query).split(/\s+/).filter(Boolean);
  }

  /**
   * Results in the order of `videos` (most recent first); inside a video the
   * title hit comes first, then flags and parts by time.
   * Each result: { videoId, title, kind: 'video' | 'flag' | 'part', label, time, status }
   */
  function search(videos, query, limit = 50) {
    const terms = words(query);
    if (terms.length === 0) return [];
    const out = [];
    for (const video of videos) {
      const title = fold(video.title);
      if (terms.every((w) => title.includes(w))) {
        out.push({ videoId: video.id, title: video.title || video.id, kind: 'video', label: '', time: 0, status: null });
      }
      const labelled = [
        ...(video.flags || []).map((f) => ({ kind: 'flag', label: f.label, time: f.time, status: null })),
        ...(video.segments || []).map((s) => ({ kind: 'part', label: s.label, time: s.start, status: s.status })),
      ]
        .filter((x) => x.label)
        .sort((a, b) => a.time - b.time);
      for (const x of labelled) {
        const label = fold(x.label);
        const both = label + ' ' + title;
        if (terms.some((w) => label.includes(w)) && terms.every((w) => both.includes(w))) {
          out.push({ videoId: video.id, title: video.title || video.id, ...x });
        }
      }
      if (out.length >= limit) break;
    }
    return out.slice(0, limit);
  }

  /** YouTube link that starts the video at `time` seconds. */
  function videoUrl(videoId, time) {
    const base = 'https://www.youtube.com/watch?v=' + encodeURIComponent(videoId);
    return time >= 1 ? base + '&t=' + Math.floor(time) + 's' : base;
  }

  return { fold, search, videoUrl };
});
