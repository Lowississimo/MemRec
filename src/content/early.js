/*
 * MEMREC — runs at document_start, before YouTube's own scripts, so this
 * keydown listener is the first one called for every key on the page. It
 * hands the event to main.js (MemRec.onKey), which can stop it before
 * YouTube's player shortcuts see it.
 */
(function (root) {
  'use strict';
  root.addEventListener(
    'keydown',
    (e) => {
      const handler = root.MemRec && root.MemRec.onKey;
      if (handler) handler(e);
    },
    true
  );
})(globalThis);
