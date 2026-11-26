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
      --line:rgba(0,0,0,.1); --btn:#fff; --btn-hover:#e5e5e5; --accent:#065fd4;
      font: 400 13px/1.4 Roboto, Arial, sans-serif; color: var(--fg); }
    :host-context(html[dark]) { --bg:#272727; --fg:#f1f1f1; --muted:#aaa; --line:rgba(255,255,255,.12);
      --btn:#3a3a3a; --btn-hover:#4a4a4a; --accent:#3ea6ff; }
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
    .collapsed .body { display: none; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    .val { font-variant-numeric: tabular-nums; min-width: 44px; color: var(--muted); }
    .hint { color: var(--muted); }
    kbd { font: 600 11px/1 Roboto Mono, monospace; border: 1px solid var(--line); border-bottom-width: 2px;
      border-radius: 4px; padding: 2px 5px; background: var(--btn); }
    .dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; vertical-align: -1px; }
    .learned { background: #22c55e; } .shaky { background: #f59e0b; } .new { background: #ef4444; }
    .brush[aria-pressed="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
    .loop-state { font-weight: 500; }
    select, input[type=number] { background: var(--btn); border: 1px solid var(--line); border-radius: 8px; padding: 3px 6px; }
    input[type=number] { width: 64px; }
    ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: 260px; overflow: auto; }
    li { display: flex; align-items: center; gap: 6px; padding: 4px 6px; border-radius: 8px; border: 1px solid transparent; }
    li.active { border-color: var(--accent); }
    li .time { border: 0; background: none; padding: 2px 4px; font-variant-numeric: tabular-nums; }
    li .meta { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
    li .grow { flex: 1; }
    li .st { padding: 2px 5px; }
    li .st[aria-pressed="true"] { border-color: var(--accent); }
    .empty { color: var(--muted); margin: 0; }
    details summary { cursor: pointer; color: var(--muted); }
    details ul { margin: 6px 0 0; padding-left: 18px; color: var(--muted); }
    .toast { display: flex; align-items: center; gap: 8px; background: var(--fg); color: var(--bg);
      border-radius: 8px; padding: 6px 10px; }
    .toast[hidden] { display: none; }
    .toast button { background: none; border: 0; color: var(--bg); font-weight: 700; text-decoration: underline; }
    .notice { color: var(--muted); }
    .notice[hidden] { display: none; }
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

    let keys = { mark: 'R', cycle: '`', loop: ';' };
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
      h('button', { class: 'link', text: t('openLibrary'), onclick: () => actions.openLibrary() })
    );

    // ----- marking
    const aVal = h('span', { class: 'val', text: '—' });
    const markHint = h('span', { class: 'hint' });
    const brushButtons = S.STATUSES.map((status) =>
      h(
        'button',
        { class: 'brush', 'data-status': status, onclick: () => actions.setBrush(status) },
        h('span', { class: 'dot ' + status }),
        ' ' + t(STATUS_LABEL[status])
      )
    );
    const setA = h('button', { onclick: () => actions.setA() });
    const setB = h('button', { onclick: () => actions.setB() });
    const cancel = h('button', { class: 'link', text: t('cancelMark'), onclick: () => actions.cancelMark() });
    const markRow = h('div', { class: 'row' }, setA, aVal, setB, cancel, markHint);
    const brushRow = h('div', { class: 'row' }, h('span', { class: 'hint', text: t('brushLabel') }), ...brushButtons);

    // ----- loop + pause settings
    const loopState = h('span', { class: 'loop-state' });
    const stopBtn = h('button', { text: t('stopLoop'), onclick: () => actions.stopLoop() });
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
      h('span', { class: 'hint', text: '· ' + t('pauseLabel') }),
      pauseMode,
      pauseMult,
      pauseSec,
      pauseUnit
    );

    // ----- list
    const list = h('ol', { 'aria-label': t('segmentsList') });
    const empty = h('p', { class: 'empty', text: t('emptyList') });

    // ----- notices, toast, help
    const notice = h('p', { class: 'notice' });
    const toastText = h('span');
    const toastAction = h('button');
    const toast = h('div', { class: 'toast', role: 'status' }, toastText, toastAction);
    toast.hidden = true;
    const helpList = h('ul');
    const help = h('details', null, h('summary', { text: t('shortcutsTitle') }), helpList);

    const body = h('div', { class: 'body' }, notice, markRow, brushRow, loopRow, list, empty, toast, help);
    const panel = h('div', { class: 'panel' }, header, body);
    shadow.append(panel);

    // Stop key presses inside the panel from reaching YouTube's shortcuts.
    panel.addEventListener('keydown', (e) => e.stopPropagation());

    function kbd(text) {
      return h('kbd', { text });
    }

    function renderHelp() {
      helpList.replaceChildren(
        h('li', null, kbd(keys.mark), ' ' + t('shortcutMark')),
        h('li', null, kbd(keys.cycle), ' ' + t('shortcutCycle')),
        h('li', null, kbd(keys.loop), ' ' + t('shortcutLoop')),
        h('li', null, kbd('Esc'), ' ' + t('shortcutEsc')),
        h('li', { text: t('shortcutAltClick') }),
        h('li', { text: t('shortcutMiddleDrag') }),
        h('li', null, kbd('Shift'), ' ' + t('shortcutShift'))
      );
      setA.replaceChildren(t('setStart') + ' ', kbd(keys.mark));
      setB.replaceChildren(t('setEnd') + ' ', kbd(keys.mark));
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
        h('span', { class: 'grow' }),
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
      summary.textContent =
        st.count === 0 ? t('summaryEmpty') : t('summary', [String(st.count), String(Math.round(st.learnedShare * 100))]);
    }

    /** Full redraw; called when segments, settings or the loop target change. */
    function update(next) {
      state = next;
      const { settings } = next;
      panel.classList.toggle('collapsed', settings.panelCollapsed);
      collapseBtn.textContent = settings.panelCollapsed ? '▸' : '▾';
      collapseBtn.title = settings.panelCollapsed ? t('expand') : t('collapse');
      collapseBtn.setAttribute('aria-expanded', String(!settings.panelCollapsed));
      showLayer.checked = settings.showLayer;
      renderSummary(next);

      notice.hidden = !next.notice;
      notice.textContent = next.notice ? t(next.notice) : '';
      const disabled = !!next.notice;
      for (const b of [setA, setB, ...brushButtons]) b.disabled = disabled;

      for (const b of brushButtons) b.setAttribute('aria-pressed', String(b.dataset.status === settings.brush));

      pauseMode.value = settings.pauseMode;
      pauseMult.value = String(settings.pauseMultiplier);
      pauseSec.value = String(settings.pauseSeconds);
      pauseMult.hidden = settings.pauseMode !== 'auto';
      pauseSec.hidden = settings.pauseMode !== 'fixed';
      pauseUnit.hidden = settings.pauseMode !== 'fixed';

      const activeId = next.loop.segmentId;
      list.replaceChildren(...next.segments.map((seg) => row(seg, activeId)));
      empty.hidden = next.segments.length > 0;
      updateMark(next.armedA);
      updateLoop(next.loop);
    }

    function updateMark(armedA) {
      const armed = armedA != null;
      aVal.textContent = armed ? S.formatTime(armedA) : '—';
      cancel.hidden = !armed;
      markHint.textContent = armed
        ? t('markHintArmed', [keys.mark])
        : t('markHintIdle', [keys.mark]);
      setB.disabled = !armed || (state && !!state.notice);
    }

    /** Cheap update for the loop line, called on every loop state change. */
    function updateLoop(snap) {
      stopBtn.hidden = snap.state === 'idle';
      if (snap.state === 'idle') loopState.textContent = t('loopOff');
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

    function setKeys(next) {
      keys = { ...keys, ...next };
      renderHelp();
      updateMark(state ? state.armedA : null);
    }

    /** Place under the video if possible, otherwise float in the corner. */
    function mount(container) {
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

    renderHelp();

    return {
      mount,
      unmount,
      update,
      updateLoop,
      updateMark,
      toast: showToast,
      setKeys,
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
