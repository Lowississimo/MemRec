/*
 * MEMREC — everything that depends on YouTube's page structure lives here.
 *
 * YouTube changes its markup from time to time. When the extension stops
 * finding the player or the progress bar, this is the only file to fix:
 * each entry is a list of selectors tried in order.
 */
(function (root) {
  'use strict';

  const SELECTORS = {
    player: ['#movie_player', '.html5-video-player'],
    video: ['#movie_player video.html5-main-video', '#movie_player video', 'video.html5-main-video'],
    progressBar: ['#movie_player .ytp-progress-bar', '.ytp-progress-bar'],
    panelHost: ['ytd-watch-flexy #below', '#below'],
    title: ['ytd-watch-metadata h1 yt-formatted-string', 'ytd-watch-metadata h1', 'h1.title'],
  };

  function first(list, scope) {
    const base = scope || document;
    for (const sel of list) {
      const el = base.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  /** Video id of a /watch page, or null (home, search, Shorts, …). */
  function videoIdFromUrl(href) {
    try {
      const url = new URL(href);
      if (!/(^|\.)youtube\.com$/.test(url.hostname) || url.pathname !== '/watch') return null;
      const id = url.searchParams.get('v');
      return root.MemRec.schema.isVideoId(id) ? id : null;
    } catch (_) {
      return null;
    }
  }

  function findPlayer() {
    return first(SELECTORS.player);
  }

  function findVideo() {
    return first(SELECTORS.video);
  }

  /** The main player's progress bar; when there are several, the one that is laid out. */
  function findProgressBar() {
    for (const sel of SELECTORS.progressBar) {
      const all = document.querySelectorAll(sel);
      for (const el of all) if (el.getBoundingClientRect().width > 0) return el;
      if (all.length) return all[0];
    }
    return null;
  }

  function findPanelHost() {
    return first(SELECTORS.panelHost);
  }

  function title() {
    const el = first(SELECTORS.title);
    const text = el && el.textContent ? el.textContent.trim() : '';
    return text || document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube\s*$/, '').trim();
  }

  function isAdPlaying(player) {
    return !!player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'));
  }

  /** True when a key press is meant for a text field (search box, comments, our inputs). */
  function isTyping(event) {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
    return path.some(
      (el) =>
        el &&
        el.nodeType === 1 &&
        (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
    );
  }

  (root.MemRec = root.MemRec || {}).youtube = {
    SELECTORS,
    videoIdFromUrl,
    findPlayer,
    findVideo,
    findProgressBar,
    findPanelHost,
    title,
    isAdPlaying,
    isTyping,
  };
})(globalThis);
