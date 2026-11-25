/*
 * MEMREC — translation helper. Strings live in _locales/<lang>/messages.json;
 * Chrome picks the language from the browser's UI language.
 */
(function (root) {
  'use strict';

  function t(key, substitutions) {
    try {
      const msg = chrome.i18n.getMessage(key, substitutions);
      return msg || key;
    } catch (_) {
      return key;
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

  (root.MemRec = root.MemRec || {}).i18n = { t, apply };
})(globalThis);
