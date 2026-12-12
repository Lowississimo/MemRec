/*
 * MEMREC — what gets drawn on the YouTube player:
 *   - the coloured layer on the progress bar (segments, a playhead line and a
 *     striped preview while a new part is being marked), the flags on
 *     important moments, and a time balloon while an edge is dragged
 *   - the countdown shown during the pause between passes
 */
(function (root) {
  'use strict';

  const S = root.MemRec.segments;

  function el(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function createLayer() {
    const layer = el('div', 'memrec-layer');
    layer.setAttribute('aria-hidden', 'true');
    const segmentsBox = el('div', 'memrec-segments');
    const preview = el('div', 'memrec-preview');
    const playhead = el('div', 'memrec-playhead');
    const snapLine = el('div', 'memrec-snap');
    const flagsBox = el('div', 'memrec-flags');
    const tip = el('div', 'memrec-tip');
    const hoverTip = el('div', 'memrec-tip memrec-tip-below');
    preview.hidden = true;
    playhead.hidden = true;
    snapLine.hidden = true;
    tip.hidden = true;
    hoverTip.hidden = true;
    layer.append(segmentsBox, flagsBox, preview, playhead, snapLine, tip, hoverTip);

    let host = null;
    let lastKey = '';
    let lastFlagsKey = '';

    function attach(bar) {
      if (host === bar && layer.isConnected) return;
      host = bar;
      bar.appendChild(layer);
    }

    function detach() {
      layer.remove();
      host = null;
      lastKey = '';
      lastFlagsKey = '';
    }

    /**
     * Redraw segments. Skips DOM work when nothing changed.
     * drag: { id, deleting } while an edge is being dragged, else null.
     */
    function render(segments, duration, activeId, drag) {
      const dragKey = drag ? drag.id + (drag.deleting ? '!' : '') : '';
      const active = new Set([].concat(activeId || [])); // one id, or several while a chain plays
      const key =
        duration + '|' + [...active].join('+') + '|' + dragKey + '|' + segments.map((s) => s.id + s.start + s.end + s.status).join(',');
      if (key === lastKey) return;
      lastKey = key;
      segmentsBox.replaceChildren(
        ...S.toPercent(segments, duration).map((p) => {
          let cls = 'memrec-seg memrec-' + p.status;
          if (active.has(p.id)) cls += ' memrec-active';
          if (drag && p.id === drag.id) cls += drag.deleting ? ' memrec-deleting' : ' memrec-dragging';
          const d = el('div', cls);
          d.style.left = p.left + '%';
          d.style.width = p.width + '%';
          return d;
        })
      );
    }

    /** The part being marked (R pressed once), striped in the colour it will be saved with. */
    function setPreview(a, b, duration, status) {
      if (a == null || !(duration > 0)) {
        preview.hidden = true;
        return;
      }
      preview.dataset.status = status || 'new';
      const start = Math.max(0, Math.min(a, b));
      const end = Math.min(duration, Math.max(a, b));
      preview.hidden = false;
      preview.style.left = (start / duration) * 100 + '%';
      preview.style.width = Math.max(0.2, ((end - start) / duration) * 100) + '%';
    }

    function setPlayhead(time, duration) {
      if (!(duration > 0) || !Number.isFinite(time)) {
        playhead.hidden = true;
        return;
      }
      playhead.hidden = false;
      playhead.style.left = Math.min(100, Math.max(0, (time / duration) * 100)) + '%';
    }

    /** The thin line showing where the magnet caught; null hides it. */
    function setSnap(time, duration) {
      if (time == null || !(duration > 0)) {
        snapLine.hidden = true;
        return;
      }
      snapLine.hidden = false;
      snapLine.style.left = Math.min(100, Math.max(0, (time / duration) * 100)) + '%';
    }

    /** Small flags standing on the bar, one per important moment. */
    function setFlags(flags, duration) {
      const key = duration + '|' + flags.map((f) => f.id + f.time).join(',');
      if (key === lastFlagsKey) return;
      lastFlagsKey = key;
      if (!(duration > 0)) {
        flagsBox.replaceChildren();
        return;
      }
      flagsBox.replaceChildren(
        ...flags.map((f) => {
          const d = el('div', 'memrec-flag');
          d.style.left = Math.min(100, Math.max(0, (f.time / duration) * 100)) + '%';
          return d;
        })
      );
    }

    /** A balloon over the bar showing `text` at `time`; null hides it. */
    function setTip(time, duration, text) {
      if (time == null || !(duration > 0)) {
        tip.hidden = true;
        return;
      }
      tip.hidden = false;
      tip.textContent = text;
      tip.style.left = Math.min(100, Math.max(0, (time / duration) * 100)) + '%';
    }

    /** The balloon under the bar while hovering a flag or a labelled part; null hides it. */
    function setHoverTip(time, duration, text, isFlag) {
      if (time == null || !(duration > 0) || !text) {
        hoverTip.hidden = true;
        return;
      }
      hoverTip.hidden = false;
      hoverTip.classList.toggle('memrec-tip-flag', !!isFlag);
      hoverTip.textContent = text;
      hoverTip.style.left = Math.min(100, Math.max(0, (time / duration) * 100)) + '%';
    }

    function setVisible(visible) {
      layer.classList.toggle('memrec-hidden', !visible);
    }

    return {
      attach,
      detach,
      render,
      setPreview,
      setPlayhead,
      setSnap,
      setFlags,
      setTip,
      setHoverTip,
      setVisible,
      get attachedTo() {
        return host && layer.isConnected ? host : null;
      },
    };
  }

  function createCountdown(options) {
    const t = root.MemRec.i18n.t;
    const box = el('div', 'memrec-countdown');
    const num = el('div', 'memrec-count-num');
    const hint = el('div', 'memrec-count-hint');
    hint.textContent = t('countdownHint');
    box.append(num, hint);
    box.hidden = true;
    box.setAttribute('role', 'button');
    box.addEventListener('click', (e) => {
      e.stopPropagation();
      options.onSkip();
    });
    // Keep YouTube from treating the click as play/pause.
    for (const type of ['mousedown', 'mouseup', 'dblclick']) {
      box.addEventListener(type, (e) => e.stopPropagation());
    }

    let host = null;

    return {
      attach(player) {
        if (host === player && box.isConnected) return;
        host = player;
        player.appendChild(box);
      },
      detach() {
        box.remove();
        host = null;
      },
      show(remainingMs) {
        box.hidden = false;
        num.textContent = String(Math.max(1, Math.ceil(remainingMs / 1000)));
      },
      hide() {
        box.hidden = true;
      },
    };
  }

  root.MemRec.layer = { createLayer, createCountdown };
})(globalThis);
