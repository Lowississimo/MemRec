/*
 * MEMREC — the small window under the toolbar icon: on/off switch, language,
 * recent videos, the "show on bar" switch, and links to the tutorial page.
 */
(function () {
  'use strict';

  const M = globalThis.MemRec;
  const S = M.segments;
  const i18n = M.i18n;
  const { t } = i18n;
  const store = M.storage.createStore(chrome.storage.local);

  const $ = (id) => document.getElementById(id);
  let videos = []; // every saved video, most recent first

  function openUrl(url) {
    chrome.tabs.create({ url });
    window.close();
  }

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

    const pctValue = Math.round((st.videoShare ?? st.learnedShare) * 100);
    const pct = document.createElement('span');
    pct.className = 'pct';
    // Same scale as the meter under the video: red at 0, yellow at 50, green at 100.
    pct.style.color = 'hsl(' + Math.round(pctValue * 1.2) + ' 80% 45%)';
    pct.textContent = t('popLearned', [String(pctValue)]);
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.append(pct, ' · ' + t('optSegmentsCount', [String(st.count)]));

    a.append(title, map, meta);
    const li = document.createElement('li');
    li.append(a);
    return li;
  }

  /** One search hit: a flag, a labelled part or a video title; opens the video at that moment. */
  function hitItem(hit) {
    const a = document.createElement('a');
    a.href = M.search.videoUrl(hit.videoId, hit.time);
    a.className = 'hit';
    a.addEventListener('click', (e) => {
      e.preventDefault();
      openUrl(a.href);
    });
    const line = document.createElement('span');
    line.className = 'hit-line';
    const kind = document.createElement('i');
    kind.className = 'kind ' + (hit.kind === 'part' ? hit.status : hit.kind);
    const label = document.createElement('span');
    label.className = 'hit-label';
    label.textContent = hit.kind === 'video' ? hit.title : hit.label;
    line.append(kind, label);
    if (hit.kind !== 'video') {
      const time = document.createElement('span');
      time.className = 'hit-time';
      time.textContent = S.formatTime(hit.time, { tenths: false });
      line.append(time);
    }
    const video = document.createElement('span');
    video.className = 'hit-video';
    video.textContent = hit.kind === 'video' ? t('searchVideo') : hit.title;
    a.append(line, video);
    const li = document.createElement('li');
    li.append(a);
    return li;
  }

  /** Empty box: the video list. Anything typed: matching flags, labels and titles. */
  function showSearch() {
    const query = $('search').value;
    const searching = query.trim() !== '';
    const hits = searching ? M.search.search(videos, query) : [];
    $('results').replaceChildren(...hits.map(hitItem));
    $('results').hidden = !searching || hits.length === 0;
    $('no-results').hidden = !searching || hits.length > 0;
    $('videos').hidden = searching;
    $('empty').hidden = searching || videos.length > 0;
  }

  function showSettings(settings) {
    const on = settings.enabled;
    $('power').setAttribute('aria-checked', String(on));
    $('power').title = on ? t('popTurnOff') : t('popTurnOn');
    $('power').setAttribute('aria-label', $('power').title);
    $('off-note').hidden = on;
    document.body.classList.toggle('off', !on);
    $('show-layer').checked = settings.showLayer;
    $('language').value = settings.language;
  }

  async function render() {
    const [list, settings] = await Promise.all([store.listVideos(), store.getSettings()]);
    videos = list;
    await i18n.load(settings.language);
    document.documentElement.lang = settings.language;
    i18n.apply(document);
    $('videos').replaceChildren(...videos.map(item));
    $('empty').hidden = videos.length > 0;
    $('total').textContent = videos.length ? t('optVideosCount', [String(videos.length)]) : '';
    $('search').hidden = videos.length === 0;
    showSettings(settings);
    showSearch();
  }

  $('power').addEventListener('click', async () => {
    const settings = await store.getSettings();
    showSettings(await store.saveSettings({ enabled: !settings.enabled }));
  });
  $('language').addEventListener('change', async (e) => {
    await store.saveSettings({ language: e.target.value });
    render();
  });
  $('show-layer').addEventListener('change', (e) => store.saveSettings({ showLayer: e.target.checked }));
  $('search').addEventListener('input', showSearch);
  $('search').addEventListener('keydown', (e) => {
    // Enter opens the first hit.
    const first = $('results').querySelector('a');
    if (e.key === 'Enter' && first && !$('results').hidden) openUrl(first.href);
  });
  $('tutorial').addEventListener('click', () => openPage(''));
  $('library').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('src/library/library.html') });
    window.close();
  });
  $('more').addEventListener('click', () => openPage('#settings'));
  render();
})();
