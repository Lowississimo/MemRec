/*
 * MEMREC — the control panel shown under the video.
 *
 * Lives in a Shadow DOM so YouTube's styles can't break it and ours can't
 * leak into YouTube. The panel only renders state and reports clicks; all
 * decisions are made in main.js through the `actions` callbacks.
 */
(function (root) {
  'use strict';

  const S = root.MemRec.segments;
  const { t } = root.MemRec.i18n;

  const STATUS_LABEL = { learned: 'statusLearned', shaky: 'statusShaky', new: 'statusNew' };

  const STYLE = `
    :host { all: initial; display: block; margin: 12px 0; --bg:#f2f2f2; --fg:#0f0f0f; --muted:#606060;
      --line:rgba(0,0,0,.1); --btn:#fff; --btn-hover:#e5e5e5; --accent:#065fd4; --track:#d9d9d9;
      font: 400 13px/1.4 Roboto, Arial, sans-serif; color: var(--fg); }
    :host(.dark) { --bg:#272727; --fg:#f1f1f1; --muted:#aaa; --line:rgba(255,255,255,.12);
      --btn:#3a3a3a; --btn-hover:#4a4a4a; --accent:#3ea6ff; --track:#3f3f3f; }
    :host(.floating) { position: fixed; right: 16px; bottom: 16px; width: 380px; max-height: 70vh;
      overflow: auto; z-index: 2200; margin: 0; box-shadow: 0 8px 28px rgba(0,0,0,.35); border-radius: 12px; }
    .panel { background: var(--bg); border-radius: 12px; padding: 10px 12px; }
    header { display: flex; align-items: center; gap: 8px; }
    .brand { font-weight: 700; letter-spacing: .04em; }
    .summary { color: var(--muted); flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    button, select, input { font: inherit; color: inherit; }
    button { background: var(--btn); border: 1px solid var(--line); border-radius: 16px; padding: 4px 10px;
      cursor: pointer; white-space: nowrap; }
    button:hover { background: var(--btn-hover); }
    button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    button.icon { padding: 2px 7px; border-radius: 12px; }
    button.link { border: 0; background: none; color: var(--accent); padding: 2px 4px; }
    .body { margin-top: 8px; display: grid; gap: 8px; }
    /* How much of the whole video is memorized: red at 0, yellow halfway, green at 100. */
    .meter-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 12px; color: var(--muted);
      font-variant-numeric: tabular-nums; }
    .meter { position: relative; flex: 1; height: 8px; border-radius: 4px; overflow: hidden;
      background: linear-gradient(90deg, #ef4444, #facc15 50%, #22c55e); }
    .meter .rest { position: absolute; top: 0; right: 0; bottom: 0; background: var(--track); }
    .meter-value { min-width: 38px; text-align: right; font-weight: 700; font-size: 13px; }
    .dead .meter-row { display: none; }
    .collapsed .body { display: none; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .val { font-variant-numeric: tabular-nums; min-width: 44px; color: var(--muted); }
    .hint { color: var(--muted); }
    .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; vertical-align: -1px; }
    .learned { background: #22c55e; } .shaky { background: #f59e0b; } .new { background: #ef4444; }
    .brush[aria-pressed="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
    .loop-state { font-weight: 500; }
    select, input[type=number] { background: var(--btn); border: 1px solid var(--line); border-radius: 8px; padding: 3px 6px; }
    input[type=number] { width: 64px; }
    input.rounds { width: 48px; }
    ol, ul.flag-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: 118px; overflow: auto;
      overscroll-behavior: contain; scrollbar-width: thin; } /* three rows, then it scrolls */
    ul.flag-list[hidden] { display: none; }
    .flag-icon { flex: none; width: 0; height: 0; margin: 0 2px 0 3px; border-style: solid; border-width: 5px 0 5px 9px;
      border-color: transparent transparent transparent #60a5fa; }
    li { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 8px; border: 1px solid transparent; }
    li.active { border-color: var(--accent); }
    li .time { border: 0; background: none; padding: 2px 4px; font-variant-numeric: tabular-nums; }
    li .meta { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
    li .grow { flex: 1; }
    li .label { flex: 1 1 120px; min-width: 60px; max-width: 320px; border: 1px solid transparent; border-radius: 6px;
      background: none; padding: 2px 6px; font-weight: 500; text-overflow: ellipsis; }
    li .label::placeholder { color: var(--muted); font-weight: 400; opacity: .8; }
    li .label:hover { border-color: var(--line); }
    li .label:focus { border-color: var(--accent); background: var(--btn); outline: none; }
    li .st { padding: 2px 5px; }
    li .st[aria-pressed="true"] { border-color: var(--accent); }
    .empty { color: var(--muted); margin: 0; }
    .toast { display: flex; align-items: center; gap: 8px; background: var(--fg); color: var(--bg);
      border-radius: 8px; padding: 6px 10px; }
    .toast[hidden] { display: none; }
    .toast button { background: none; border: 0; color: var(--bg); font-weight: 700; text-decoration: underline; }
    .row[hidden] { display: none; }
    .marking { font-weight: 500; }
    .rec { width: 8px; height: 8px; border-radius: 50%; background: #ef4444; animation: rec 1s ease-in-out infinite; }
    @keyframes rec { 50% { opacity: .3; } }
    .notice { color: var(--muted); }
    .notice[hidden] { display: none; }
    .dead .body > :not(.notice) { display: none; }
    .dead .notice { color: var(--fg); font-weight: 500; }
  `;

  function h(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children) if (c != null) node.append(c);
    return node;
  }

  function createPanel(actions) {
    const host = h('div', { id: 'memrec-panel-host' });
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.append(h('style', { text: STYLE }));

    // Always YouTube's own theme, never a setting: dark when YouTube is dark.
    // YouTube marks dark mode with <html dark>; if that ever changes, the
    // page's background colour decides.
    function pageIsDark() {
      const html = document.documentElement;
      if (html.hasAttribute('dark')) return true;
      for (const el of [document.querySelector('ytd-app'), document.body, html]) {
        if (!el) continue;
        const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
        if (!m || (m.length > 3 && Number(m[3]) === 0)) continue; // transparent: look further out
        const [r, g, b] = m.map(Number);
        return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
      }
      return false;
    }
    function syncTheme() {
      host.classList.toggle('dark', pageIsDark());
    }
    syncTheme();
    new MutationObserver(syncTheme).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['dark', 'class', 'style'],
    });
    // Seen from the page, a key typed in our text boxes comes from this host
    // element, so YouTube would take Space, K, J, L, F… as player shortcuts.
    // While typing, keys stay inside the panel.
    for (const type of ['keydown', 'keypress', 'keyup']) {
      shadow.addEventListener(type, (e) => {
        const el = e.target;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) e.stopPropagation();
      });
    }

    let state = null;
    let toastTimer = 0;

    // ----- header
    const summary = h('span', { class: 'summary' });
    const collapseBtn = h('button', {
      class: 'icon',
      'aria-expanded': 'true',
      onclick: () => actions.toggleCollapsed(),
    });
    const showLayer = h('input', {
      type: 'checkbox',
      onchange: (e) => actions.saveSettings({ showLayer: e.target.checked }),
    });
    const header = h(
      'header',
      null,
      collapseBtn,
      h('span', { class: 'brand', text: 'MEMREC' }),
      summary,
      h('label', { class: 'hint' }, showLayer, ' ' + t('showOnBar')),
      h('button', {
        class: 'icon',
        text: '?',
        title: t('openHelp'),
        'aria-label': t('openHelp'),
        onclick: () => actions.openHelp(),
      })
    );

    // ----- marking: only visible after the first R press
    const aVal = h('span', { class: 'val' });
    const brushButtons = S.STATUSES.map((status) =>
      h(
        'button',
        { class: 'brush', 'data-status': status, onclick: () => actions.setBrush(status) },
        h('span', { class: 'dot ' + status }),
        ' ' + t(STATUS_LABEL[status])
      )
    );
    const cancel = h('button', { class: 'link', text: t('cancelMark'), onclick: () => actions.cancelMark() });
    const markRow = h(
      'div',
      { class: 'row marking' },
      h('span', { class: 'rec' }),
      h('span', { text: t('setStart') }),
      aVal,
      cancel
    );
    const brushRow = h('div', { class: 'row' }, h('span', { class: 'hint', text: t('brushLabel') }), ...brushButtons);

    // ----- loop + pause settings
    const loopState = h('span', { class: 'loop-state' });
    const stopBtn = h('button', { text: t('stopLoop'), onclick: () => actions.stopLoop() });
    const chainBtn = h('button', { text: t('chainStart'), onclick: () => actions.toggleChain() });
    // Rounds of each chain step; can be changed while the chain plays.
    const chainRounds = h('input', {
      type: 'number',
      class: 'rounds',
      min: '1',
      max: '20',
      step: '1',
      title: t('optChainRepeats'),
      'aria-label': t('optChainRepeats'),
      onchange: (e) => actions.saveSettings({ chainRepeats: Number(e.target.value) }),
    });
    const chainRoundsUnit = h('span', { class: 'hint', text: t('chainRounds') });
    const pauseMode = h(
      'select',
      { onchange: (e) => actions.saveSettings({ pauseMode: e.target.value }) },
      h('option', { value: 'auto', text: t('pauseAuto') }),
      h('option', { value: 'fixed', text: t('pauseFixed') }),
      h('option', { value: 'off', text: t('pauseOff') })
    );
    const pauseMult = h('input', {
      type: 'number',
      min: '0.25',
      max: '5',
      step: '0.25',
      title: t('pauseAuto'),
      onchange: (e) => actions.saveSettings({ pauseMultiplier: Number(e.target.value) }),
    });
    const pauseSec = h('input', {
      type: 'number',
      min: '0',
      max: '120',
      step: '0.5',
      title: t('pauseFixed'),
      onchange: (e) => actions.saveSettings({ pauseSeconds: Number(e.target.value) }),
    });
    const pauseUnit = h('span', { class: 'hint', text: t('seconds') });
    const loopRow = h(
      'div',
      { class: 'row' },
      loopState,
      stopBtn,
      chainBtn,
      chainRounds,
      chainRoundsUnit,
      h('span', { class: 'hint', text: '· ' + t('pauseLabel') }),
      pauseMode,
      pauseMult,
      pauseSec,
      pauseUnit
    );

    // ----- list
    const flagList = h('ul', { class: 'flag-list', 'aria-label': t('flagsList') });
    const list = h('ol', { 'aria-label': t('segmentsList') });
    const empty = h('p', { class: 'empty', text: t('emptyList') });

    // ----- notices, toast
    const notice = h('p', { class: 'notice' });
    const toastText = h('span');
    const toastAction = h('button');
    const toast = h('div', { class: 'toast', role: 'status' }, toastText, toastAction);
    toast.hidden = true;

    // ----- memorized share of the whole video
    const meterRest = h('span', { class: 'rest' });
    const meter = h('span', { class: 'meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100' }, meterRest);
    const meterValue = h('span', { class: 'meter-value' });
    const meterRow = h('div', { class: 'meter-row', title: t('meterTitle') }, h('span', { text: '0' }), meter, h('span', { text: '100' }), meterValue);

    const body = h('div', { class: 'body' }, notice, markRow, brushRow, loopRow, flagList, list, empty, toast);
    const panel = h('div', { class: 'panel' }, header, meterRow, body);
    shadow.append(panel);

    // Stop key presses inside the panel from reaching YouTube's shortcuts.
    panel.addEventListener('keydown', (e) => e.stopPropagation());


    /** A label you can click into and type. Saved on Enter or when you click away; Esc undoes. */
    function labelInput(id, value, save) {
      const input = h('input', {
        class: 'label',
        type: 'text',
        maxlength: '60',
        spellcheck: 'false',
        placeholder: t('labelPlaceholder'),
        title: t('labelTitle'),
        'aria-label': t('labelTitle'),
        'data-id': id,
      });
      input.value = value || '';
      input.addEventListener('change', () => save(input.value));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') input.blur(); // fires change
        else if (e.key === 'Escape') {
          input.value = value || '';
          input.blur();
        }
      });
      return input;
    }

    function flagRow(flag) {
      return h(
        'li',
        { 'data-id': flag.id },
        h('span', { class: 'flag-icon', 'aria-hidden': 'true' }),
        h('button', {
          class: 'time',
          title: t('rowSeek'),
          text: S.formatTime(flag.time),
          onclick: () => actions.seekTo(flag.time),
        }),
        labelInput(flag.id, flag.label, (v) => actions.setFlagLabel(flag.id, v)),
        h('button', {
          class: 'icon',
          title: t('flagDelete'),
          'aria-label': t('flagDelete'),
          text: '✕',
          onclick: () => actions.removeFlag(flag.id),
        })
      );
    }

    /** Open the panel if needed and put the cursor in the label of `id` (a part or a flag). */
    function focusLabel(id) {
      if (state && state.settings.panelCollapsed) actions.toggleCollapsed();
      setTimeout(() => {
        const input = shadow.querySelector('.label[data-id="' + id + '"]');
        if (!input) return;
        input.scrollIntoView({ block: 'nearest' });
        input.focus();
      }, 60);
    }

    function row(seg, activeId) {
      const statusButtons = S.STATUSES.map((status) =>
        h(
          'button',
          {
            class: 'st',
            title: t(STATUS_LABEL[status]),
            'aria-label': t(STATUS_LABEL[status]),
            'aria-pressed': String(seg.status === status),
            onclick: () => actions.setStatus(seg.id, status),
          },
          h('span', { class: 'dot ' + status })
        )
      );
      const looping = seg.id === activeId;
      return h(
        'li',
        { class: looping ? 'active' : '', 'data-id': seg.id },
        h('span', { class: 'dot ' + seg.status, title: t(STATUS_LABEL[seg.status]) }),
        h('button', {
          class: 'time',
          title: t('rowSeek'),
          text: S.formatTime(seg.start) + ' – ' + S.formatTime(seg.end),
          onclick: () => actions.seek(seg.id),
        }),
        h('span', {
          class: 'meta',
          title: t('rowPlays', [String(seg.plays || 0)]),
          text: (seg.end - seg.start).toFixed(1) + ' ' + t('seconds') + ' · ×' + (seg.plays || 0),
        }),
        labelInput(seg.id, seg.label, (v) => actions.setLabel(seg.id, v)),
        h('button', { class: 'icon', title: t('rowSetStart'), text: '⇤', onclick: () => actions.setBound(seg.id, 'start') }),
        h('button', { class: 'icon', title: t('rowSetEnd'), text: '⇥', onclick: () => actions.setBound(seg.id, 'end') }),
        ...statusButtons,
        h('button', {
          text: looping ? t('rowStop') : t('rowLoop'),
          onclick: () => (looping ? actions.stopLoop() : actions.loopSegment(seg.id)),
        }),
        h('button', { class: 'icon', title: t('rowDelete'), 'aria-label': t('rowDelete'), text: '✕', onclick: () => actions.remove(seg.id) })
      );
    }

    function renderSummary(s) {
      const st = S.stats(s.segments, s.duration);
      const pct = Math.round((st.videoShare || 0) * 100);
      summary.textContent =
        st.count === 0 ? t('summaryEmpty') : t(st.count === 1 ? 'summaryOne' : 'summary', [String(st.count), String(pct)]);
      meterRest.style.width = 100 - pct + '%';
      meterValue.textContent = root.MemRec.i18n.language === 'tr' ? '%' + pct : pct + '%';
      meter.setAttribute('aria-valuenow', String(pct));
    }

    /** Full redraw; called when segments, settings or the loop target change. */
    function update(next) {
      state = next;
      const { settings } = next;
      panel.classList.toggle('collapsed', settings.panelCollapsed);
      collapseBtn.textContent = settings.panelCollapsed ? '▸' : '▾';
      collapseBtn.title = settings.panelCollapsed ? t('expand') : t('collapse');
      chainBtn.title = t('chainTitle', [root.MemRec.keys.label(settings.keys && settings.keys.chain) || '—']);
      collapseBtn.setAttribute('aria-expanded', String(!settings.panelCollapsed));
      showLayer.checked = settings.showLayer;
      renderSummary(next);

      notice.hidden = !next.notice;
      notice.textContent = next.notice ? t(next.notice) : '';
      const disabled = !!next.notice;
      for (const b of brushButtons) b.disabled = disabled;

      for (const b of brushButtons) b.setAttribute('aria-pressed', String(b.dataset.status === settings.brush));

      pauseMode.value = settings.pauseMode;
      pauseMult.value = String(settings.pauseMultiplier);
      pauseSec.value = String(settings.pauseSeconds);
      // Not while the user is typing a number into it.
      if (shadow.activeElement !== chainRounds) chainRounds.value = String(settings.chainRepeats);
      pauseMult.hidden = settings.pauseMode !== 'auto';
      pauseSec.hidden = settings.pauseMode !== 'fixed';
      pauseUnit.hidden = settings.pauseMode !== 'fixed';

      const activeId = next.loop.segmentId;
      // A redraw while a label is being typed (a loop pass, a save) must not
      // throw the text or the cursor away.
      const typing = shadow.activeElement && shadow.activeElement.classList.contains('label') ? shadow.activeElement : null;
      const scroll = list.scrollTop;
      const flagScroll = flagList.scrollTop;
      list.replaceChildren(...next.segments.map((seg) => row(seg, activeId)));
      flagList.replaceChildren(...(next.flags || []).map(flagRow));
      flagList.hidden = !(next.flags && next.flags.length);
      list.scrollTop = scroll;
      flagList.scrollTop = flagScroll;
      if (typing) {
        const again = shadow.querySelector('.label[data-id="' + typing.dataset.id + '"]');
        if (again) {
          again.value = typing.value;
          again.focus();
          again.setSelectionRange(typing.selectionStart, typing.selectionEnd);
        }
      }
      empty.hidden = next.segments.length > 0;
      updateMark(next.armedA);
      updateLoop(next.loop);
    }

    function updateMark(armedA) {
      const armed = armedA != null;
      markRow.hidden = !armed;
      aVal.textContent = armed ? S.formatTime(armedA) : '';
    }

    /** Cheap update for the loop line, called on every loop state change. */
    function updateLoop(snap) {
      const c = snap.chain;
      stopBtn.hidden = snap.state === 'idle' && !c;
      chainBtn.hidden = snap.state !== 'idle' || !!c;
      if (c && c.done) {
        loopState.textContent = t('chainFinished', [String(c.rounds)]);
      } else if (c && snap.state !== 'idle') {
        loopState.textContent =
          t('chainState', [String(c.total), String(c.round), String(c.rounds)]) +
          (snap.state === 'waiting' ? ' · ' + t('loopWaiting', [String(Math.max(1, Math.ceil(snap.remainingMs / 1000)))]) : '');
      } else if (snap.state === 'idle') loopState.textContent = t('loopOff');
      else if (snap.state === 'waiting')
        loopState.textContent = t('loopWaiting', [String(Math.max(1, Math.ceil(snap.remainingMs / 1000)))]);
      else loopState.textContent = t('loopPlaying', [String(snap.passes)]);
    }

    function showToast(message, action) {
      clearTimeout(toastTimer);
      toastText.textContent = message;
      toastAction.hidden = !action;
      if (action) {
        toastAction.textContent = action.label;
        toastAction.onclick = () => {
          toast.hidden = true;
          action.run();
        };
      }
      toast.hidden = false;
      toastTimer = setTimeout(() => (toast.hidden = true), action ? 6000 : 3000);
    }

    /** Place under the video if possible, otherwise float in the corner. */
    function mount(container) {
      syncTheme();
      if (container) {
        host.classList.remove('floating');
        if (host.parentNode !== container || container.firstChild !== host) container.prepend(host);
      } else {
        host.classList.add('floating');
        if (host.parentNode !== document.body) document.body.append(host);
      }
    }

    function unmount() {
      host.remove();
    }

    /** Replace the panel with a single message; nothing works after this. */
    function fatal(message) {
      clearTimeout(toastTimer);
      panel.classList.remove('collapsed');
      panel.classList.add('dead');
      collapseBtn.hidden = true;
      notice.hidden = false;
      notice.textContent = message;
      update = () => {}; // ignore any late redraw
    }

    updateMark(null);

    return {
      mount,
      unmount,
      fatal,
      update: (next) => update(next),
      updateLoop,
      updateMark,
      toast: showToast,
      focusLabel,
      get mounted() {
        return host.isConnected;
      },
      get mountedIn() {
        return host.parentNode;
      },
    };
  }

  root.MemRec.panel = { createPanel };
})(globalThis);
