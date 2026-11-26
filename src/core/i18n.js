/*
 * MEMREC — translation helper. Strings live in _locales/<lang>/messages.json.
 *
 * chrome.i18n always follows the browser's language and can't be switched,
 * so the language picked in the popup is loaded here by hand with load().
 * Until then (or if loading fails) t() falls back to chrome.i18n.
 */
(function (root) {
  'use strict';

  let dict = null;
  let current = null;

  /** Fill a messages.json entry: $NAME$ -> its placeholder content -> $1.. */
  function format(entry, substitutions) {
    const subs = substitutions == null ? [] : [].concat(substitutions);
    const placeholders = entry.placeholders || {};
    const named = String(entry.message).replace(/\$([A-Za-z0-9_@]+)\$/g, (whole, name) => {
      const p = placeholders[name.toLowerCase()];
      return p ? String(p.content) : whole;
    });
    return named.replace(/\$([1-9])/g, (_, n) => (subs[n - 1] != null ? String(subs[n - 1]) : ''));
  }

  function t(key, substitutions) {
    if (dict && dict[key]) return format(dict[key], substitutions);
    try {
      const msg = chrome.i18n.getMessage(key, substitutions);
      return msg || key;
    } catch (_) {
      return key;
    }
  }

  /**
   * Switch to `language` (a folder under _locales). Extension pages read the
   * file directly; content scripts can't, so they ask the background worker.
   */
  async function load(language) {
    if (language === current && dict) return;
    try {
      let data;
      if (location.protocol === 'chrome-extension:') {
        const res = await fetch(chrome.runtime.getURL('_locales/' + language + '/messages.json'));
        data = await res.json();
      } else {
        data = await chrome.runtime.sendMessage({ type: 'memrec:messages', language });
      }
      if (data && typeof data === 'object') {
        dict = data;
        current = language;
      }
    } catch (err) {
      console.warn('[MEMREC] could not load language', language, err);
    }
  }

  /** A count: uses `<key>One` for exactly 1 when that message exists ("1 part" / "2 parts"). */
  function tn(key, n) {
    const one = key + 'One';
    const useOne = n === 1 && ((dict && dict[one]) || safeHas(one));
    return t(useOne ? one : key, [String(n)]);
  }

  function safeHas(key) {
    try {
      return !!chrome.i18n.getMessage(key);
    } catch (_) {
      return false;
    }
  }

  /** Fill every [data-i18n] / [data-i18n-title] / [data-i18n-placeholder] under root. */
  function apply(rootEl) {
    rootEl.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    rootEl.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.title = t(el.dataset.i18nTitle);
    });
    rootEl.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.placeholder = t(el.dataset.i18nPlaceholder);
    });
  }

  (root.MemRec = root.MemRec || {}).i18n = {
    t,
    tn,
    load,
    apply,
    format,
    get language() {
      return current;
    },
  };
})(globalThis);
