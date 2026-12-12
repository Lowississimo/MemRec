/*
 * MEMREC — keyboard shortcuts the user can change.
 *
 * A shortcut is one key, or one modifier plus one key: "KeyR", "Shift+KeyE",
 * "Ctrl+KeyM". Never two modifiers. Keys are physical positions
 * (KeyboardEvent.code), so a shortcut stays in the same place on every
 * keyboard layout. Pure functions, no DOM.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.MemRec = root.MemRec || {}).keys = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /** The actions that can be bound, in the order the settings page lists them. */
  const ACTIONS = Object.freeze(['mark', 'loop', 'chain', 'cycle', 'flag']);

  /** None of these is a YouTube shortcut, and every Latin keyboard has them. */
  const DEFAULT_KEYS = Object.freeze({
    mark: 'KeyR',
    loop: 'KeyE',
    chain: 'Shift+KeyE',
    cycle: 'KeyG',
    flag: 'KeyB',
  });

  const MODIFIERS = Object.freeze(['Ctrl', 'Alt', 'Shift']);

  /** Keys a shortcut may use: letters, digits and the punctuation keys. */
  const KEY_RE = /^(Key[A-Z]|Digit[0-9]|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash)$/;

  /** Taken by MEMREC itself or by the browser: never offered. */
  const RESERVED = new Set([
    'Ctrl+KeyZ', // undo
    'Ctrl+KeyY', // redo
    ...['A', 'C', 'D', 'F', 'H', 'J', 'L', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X'].map((c) => 'Ctrl+Key' + c),
    'Alt+KeyD', // address bar
    'Alt+KeyE', // browser menu
    'Alt+KeyF', // browser menu
  ]);

  /** YouTube's own keys: allowed, but the settings page warns about them. */
  const YOUTUBE = new Set([
    ...['J', 'K', 'L', 'F', 'M', 'C', 'T', 'I', 'O', 'W', 'A', 'S', 'D'].map((c) => 'Key' + c),
    ...'0123456789'.split('').map((d) => 'Digit' + d),
    'Comma',
    'Period',
    'Slash',
    'Minus',
    'Equal',
    'BracketLeft',
    'BracketRight',
    'Shift+KeyN',
    'Shift+KeyP',
    'Shift+Comma',
    'Shift+Period',
    'Shift+Slash',
  ]);

  /** "Shift+KeyE" -> { mod: 'Shift', code: 'KeyE' }; null when not a valid shortcut. */
  function parse(combo) {
    if (typeof combo !== 'string') return null;
    const parts = combo.split('+');
    if (parts.length > 2) return null; // at most one modifier
    const code = parts[parts.length - 1];
    const mod = parts.length === 2 ? parts[0] : '';
    if (mod && !MODIFIERS.includes(mod)) return null;
    if (!KEY_RE.test(code)) return null;
    return { mod, code };
  }

  function join(mod, code) {
    return mod ? mod + '+' + code : code;
  }

  /**
   * The shortcut a keydown event stands for, or null: a lone modifier, two
   * modifiers together, or a key that cannot be bound.
   */
  function fromEvent(e) {
    const mods = [];
    if (e.ctrlKey || e.metaKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (mods.length > 1) return null;
    if (!KEY_RE.test(e.code)) return null;
    return join(mods[0] || '', e.code);
  }

  /** Why a shortcut cannot be used: 'invalid' | 'reserved', or null when it can. */
  function problem(combo) {
    if (!parse(combo)) return 'invalid';
    if (RESERVED.has(combo)) return 'reserved';
    return null;
  }

  function isYoutubeKey(combo) {
    return YOUTUBE.has(combo);
  }

  /**
   * Valid shortcuts for every action. A missing, broken, reserved or repeated
   * shortcut falls back to the default (and if that is taken, the action has none).
   */
  function sanitizeKeys(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    const used = new Set();
    for (const action of ACTIONS) {
      const wanted = src[action];
      if (!problem(wanted) && !used.has(wanted)) {
        out[action] = wanted;
        used.add(wanted);
      }
    }
    for (const action of ACTIONS) {
      if (out[action]) continue;
      const fallback = DEFAULT_KEYS[action];
      out[action] = used.has(fallback) ? '' : fallback;
      if (out[action]) used.add(fallback);
    }
    return out;
  }

  /** Which action a keydown event triggers with these shortcuts, or null. */
  function actionFor(keys, e) {
    const combo = fromEvent(e);
    if (!combo) return null;
    for (const action of ACTIONS) if (keys[action] === combo) return action;
    return null;
  }

  /** The other action already using this shortcut, or null. */
  function takenBy(keys, combo, except) {
    for (const action of ACTIONS) if (action !== except && keys[action] === combo) return action;
    return null;
  }

  const NAMES = {
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
  };

  /**
   * The key caps to show: ['Shift', 'E']. `layout` is an optional function
   * code -> character for the user's keyboard (navigator.keyboard layout map).
   */
  function caps(combo, layout) {
    const p = parse(combo);
    if (!p) return [];
    let key = (layout && layout(p.code)) || NAMES[p.code] || p.code.replace(/^Key|^Digit/, '');
    key = key.toLocaleUpperCase();
    return p.mod ? [p.mod, key] : [key];
  }

  function label(combo, layout) {
    return caps(combo, layout).join(' + ');
  }

  return {
    ACTIONS,
    DEFAULT_KEYS,
    MODIFIERS,
    parse,
    fromEvent,
    problem,
    isYoutubeKey,
    sanitizeKeys,
    actionFor,
    takenBy,
    caps,
    label,
  };
});
