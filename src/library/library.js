/*
 * MEMREC — library page: every video the user has memorized or studied,
 * as a grid of YouTube thumbnails with the memorization map, the share
 * learned, and the flags / part labels as clickable tags.
 */
(function () {
  'use strict';

  const M = globalThis.MemRec;
  const S = M.segments;
  const i18n = M.i18n;
  const { t } = i18n;
  const store = M.storage.createStore(chrome.storage.local);
  const fold = M.search.fold;

  const $ = (id) => document.getElementById(id);
  const TAGS_SHOWN = 6;
  let videos = [];

  function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text != null) e.textContent = text;
    return e;
  }

  function link(className, href, text) {
    const a = el('a', className, text);
    a.href = href;
    return a;
  }

  function durationOf(video) {
    return video.duration || (video.segments.length ? video.segments[video.segments.length - 1].end : 0);
  }

  function share(video) {
    const st = S.stats(video.segments, durationOf(video));
    return st.videoShare ?? st.learnedShare ?? 0;
  }

  /** Flags and labelled parts, in time order. */
  function tagsOf(video) {
    return [
      ...(video.flags || []).map((f) => ({ kind: 'flag', label: f.label, time: f.time })),
      ...video.segments.map((s) => ({ kind: 'part ' + s.status, label: s.label, time: s.start })),
    ]
      .filter((x) => x.label)
      .sort((a, b) => a.time - b.time);
  }

  function card(video) {
    const duration = durationOf(video);
    const st = S.stats(video.segments, duration);
    const pct = Math.round(share(video) * 100);
    const url = M.search.videoUrl(video.id, 0);

    const thumb = link('thumb', url);
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = 'https://i.ytimg.com/vi/' + encodeURIComponent(video.id) + '/mqdefault.jpg';
    img.addEventListener('error', () => img.remove());
    const badge = el('span', 'badge', t('popLearned', [String(pct)]));
    // red at 0, yellow at 50, green at 100 — same scale as the meter under the video
    badge.style.color = 'hsl(' + Math.round(pct * 1.2) + ' 85% 60%)';
    const map = el('div', 'map');
    for (const p of S.toPercent(video.segments, duration)) {
      const span = el('span', p.status);
      span.style.left = p.left + '%';
      span.style.width = p.width + '%';
      map.append(span);
    }
    thumb.append(img, badge);
    if (video.duration) thumb.append(el('span', 'duration', S.formatTime(video.duration, { tenths: false })));
    thumb.append(map);

    const body = el('div', 'body');
    const title = link('title', url, video.title || video.id);
    title.title = video.title || video.id;
    const meta = [t('optSegmentsCount', [String(st.count)])];
    if ((video.flags || []).length) meta.push(t('libFlagsCount', [String(video.flags.length)]));
    if (video.updatedAt) meta.push(new Date(video.updatedAt).toLocaleDateString(i18n.language || undefined));
    body.append(title, el('div', 'meta', meta.join(' · ')));

    const tags = tagsOf(video);
    if (tags.length) {
      const box = el('div', 'tags');
      for (const tag of tags.slice(0, TAGS_SHOWN)) {
        const a = link('tag ' + tag.kind, M.search.videoUrl(video.id, tag.time), tag.label);
        a.title = S.formatTime(tag.time, { tenths: false }) + ' — ' + tag.label;
        box.append(a);
      }
      if (tags.length > TAGS_SHOWN) box.append(el('span', 'tag muted', '+' + (tags.length - TAGS_SHOWN)));
      body.append(box);
    }

    const article = el('article', 'card');
    article.append(thumb, body);
    const li = el('li');
    li.append(article);
    return li;
  }

  function matches(video, terms) {
    const text = fold([video.title, ...tagsOf(video).map((x) => x.label)].join(' '));
    return terms.every((w) => text.includes(w));
  }

  function show() {
    const terms = fold($('filter').value).split(/\s+/).filter(Boolean);
    const list = videos.filter((v) => matches(v, terms));
    const sort = $('sort').value;
    if (sort === 'learned') list.sort((a, b) => share(b) - share(a));
    else if (sort === 'least') list.sort((a, b) => share(a) - share(b));
    else if (sort === 'title') list.sort((a, b) => (a.title || a.id).localeCompare(b.title || b.id, i18n.language || undefined));
    $('grid').replaceChildren(...list.map(card));
    $('empty').hidden = videos.length > 0;
    $('none').hidden = videos.length === 0 || list.length > 0;
  }

  async function render() {
    const [list, settings] = await Promise.all([store.listVideos(), store.getSettings()]);
    videos = list;
    await i18n.load(settings.language);
    document.documentElement.lang = settings.language;
    i18n.apply(document);
    document.title = 'MEMREC — ' + t('libTitle');
    $('total').textContent = videos.length ? t('optVideosCount', [String(videos.length)]) : '';
    $('filter').closest('.tools').hidden = videos.length === 0;
    show();
  }

  // Links open in this tab like normal links; middle click opens a new tab.
  $('filter').addEventListener('input', show);
  $('sort').addEventListener('change', show);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') render();
  });
  render();
})();
