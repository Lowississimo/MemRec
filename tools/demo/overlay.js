/*
 * Recording overlays: a drawn mouse cursor (screen recordings of a headless
 * browser have none) and a key badge that shows every key pressed.
 * Loaded before MEMREC's early.js, so these listeners run first.
 */
(function () {
  'use strict';
  const cursor = document.getElementById('cursor');
  const keycap = document.getElementById('keycap');

  window.addEventListener(
    'mousemove',
    (e) => {
      cursor.style.left = e.clientX + 'px';
      cursor.style.top = e.clientY + 'px';
      cursor.classList.add('on');
    },
    true
  );
  window.addEventListener(
    'mousedown',
    (e) => {
      cursor.classList.remove('click');
      void cursor.offsetWidth; // restart the animation
      cursor.classList.add('click');
      if (e.button === 1 || e.altKey) cursor.classList.add('hold');
    },
    true
  );
  window.addEventListener('mouseup', () => cursor.classList.remove('hold'), true);

  const NAMES = { ' ': 'Space', Escape: 'Esc' };
  let hideTimer = 0;
  window.addEventListener(
    'keydown',
    (e) => {
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      if (e.composedPath()[0] && e.composedPath()[0].tagName === 'INPUT') return; // typing a label
      const key = NAMES[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : e.key);
      const parts = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      parts.push(key);
      keycap.textContent = parts.join(' + ');
      keycap.hidden = false;
      keycap.classList.remove('fade');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => keycap.classList.add('fade'), 1100);
    },
    true
  );
})();
