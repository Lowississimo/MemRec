/*
 * MEMREC — the small window under the toolbar icon: recent videos, the
 * "show on bar" switch, and links to the tutorial / settings page.
 */
(function () {
  'use strict';

  const M = globalThis.MemRec;
  const S = M.segments;
  const { t, apply } = M.i18n;
  const store = M.storage.createStore(chrome.storage.local);

  const $ = (id) => document.getElementById(id);

  function openPage(hash) {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/options/options.html') + (hash || '') });
    window.close();
  }

  function item(video) {
    const st = S.stats(video.segments, video.duration);
    const a = document.createElement('a');
    a.href = 'https://www.youtube.com/watch?v=' + encodeURIComponent(video.id);
    a.addEventListener('click', (e) => {
      e.preventDefault();
      chrome.tabs.create({ url: a.href });
      window.close();
    });

    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = video.title || video.id;
    title.title = video.title || video.id;

    const map = document.createElement('div');
    map.className = 'map';
    const duration = video.duration || (video.segments.length ? video.segments[video.segments.length - 1].end : 0);
    for (const p of S.toPercent(video.segments, duration)) {
      const span = document.createElement('span');
      span.className = p.status;
      span.style.left = p.left + '%';
      span.style.width = p.width + '%';
      map.append(span);
    }

    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent =
      t('popLearned', [String(Math.round(st.learnedShare * 100))]) + ' · ' + t('optSegmentsCount', [String(st.count)]);

    a.append(title, map, meta);
    const li = document.createElement('li');
    li.append(a);
    return li;
  }

  async function render() {
    const videos = await store.listVideos();
    $('videos').replaceChildren(...videos.map(item));
    $('empty').hidden = videos.length > 0;
    $('total').textContent = videos.length ? t('optVideosCount', [String(videos.length)]) : '';
    $('show-layer').checked = (await store.getSettings()).showLayer;
  }

  apply(document);
  $('show-layer').addEventListener('change', (e) => store.saveSettings({ showLayer: e.target.checked }));
  $('tutorial').addEventListener('click', () => openPage(''));
  $('more').addEventListener('click', () => openPage('#settings'));
  render();
})();
