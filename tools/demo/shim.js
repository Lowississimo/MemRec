/*
 * A small stand-in for the chrome.* APIs MEMREC's content scripts use, so they
 * run on this local page. Storage lives in memory; the scene to record can
 * seed it with ?scene=<name> (see SCENES below).
 */
(function () {
  'use strict';

  const ID = 'demoLLL0001';
  const part = (id, start, end, status, label) => ({
    id,
    start,
    end,
    status,
    label: label || '',
    plays: 0,
    createdAt: 1,
    updatedAt: 1,
  });

  // What is already marked when each scene starts.
  const SCENES = {
    open: [],
    mark: [],
    drag: [part('p1', 95, 120, 'new'), part('p2', 150, 175, 'shaky')],
    loop: [part('p1', 60, 90, 'new')],
    status: [part('p1', 95, 150, 'new')],
    flag: [part('p1', 60, 100, 'learned'), part('p2', 130, 170, 'shaky')],
    chain: [part('p1', 60, 64, 'new'), part('p2', 90, 94, 'new'), part('p3', 120, 124, 'new')],
  };
  const scene = new URLSearchParams(location.search).get('scene') || 'open';
  window.DEMO_SCENE = scene;

  const data = {
    settings: { language: 'en', pauseMode: 'fixed', pauseSeconds: 2, chainRepeats: 1, brush: 'new' },
  };
  const segs = SCENES[scene] || [];
  if (segs.length) {
    data['video:' + ID] = { id: ID, title: 'Demo Song (Lyrics)', duration: 600, segments: segs, flags: [], updatedAt: 1 };
  }

  const listeners = [];
  const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

  const local = {
    async get(keys) {
      if (keys === null || keys === undefined) return clone(data);
      const out = {};
      for (const k of [].concat(keys)) if (k in data) out[k] = clone(data[k]);
      return out;
    },
    async set(items) {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: clone(data[k]), newValue: clone(v) };
        data[k] = clone(v);
      }
      setTimeout(() => listeners.forEach((fn) => fn(changes, 'local')), 0);
    },
    async remove(keys) {
      const changes = {};
      for (const k of [].concat(keys)) {
        if (k in data) changes[k] = { oldValue: clone(data[k]) };
        delete data[k];
      }
      setTimeout(() => listeners.forEach((fn) => fn(changes, 'local')), 0);
    },
  };

  const api = {
    storage: { local, onChanged: { addListener: (fn) => listeners.push(fn) } },
    runtime: {
      id: 'memrec-demo',
      getURL: (path) => new URL('../../' + path, location.href).href,
      async sendMessage(message) {
        if (message && message.type === 'memrec:messages') {
          const res = await fetch('../../_locales/' + message.language + '/messages.json');
          return res.json();
        }
        return null;
      },
      onMessage: { addListener() {} },
    },
    i18n: { getMessage: () => '' },
  };
  Object.defineProperty(window, 'chrome', { value: api, configurable: true, writable: true });
})();
