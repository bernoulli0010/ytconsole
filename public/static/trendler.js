// Trend formatlar: Ozillo anlık görüntüsü. Seçilen formatlar localStorage'da tutulur, Başlık üret komutuna eklenir.
(() => {
  const root = document.querySelector('[data-tr]');
  if (!root) return;
  const D = JSON.parse(document.getElementById('tr-data').textContent);
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const LS = 'kn-trend-ref';
  const DAY_KEY = 'kn-trend-days';
  const PERIODS = [30, 90, 180, 365];
  const PAGE_SIZE = 12;
  const PREVIEW_SIZE = 4;
  const REFERENCE_LIMIT = 25;
  const DEFAULT = ['nis', 'mined-over-num', 'stop-ing', 'mined-what-happens', 'i-tried'];
  const valid = new Set([D.niche.slug, ...D.formats.map((f) => f.slug)]);
  let picked;
  try { const v = JSON.parse(localStorage.getItem(LS)); picked = new Set(Array.isArray(v) ? v.filter((s) => valid.has(s)) : DEFAULT); } catch { picked = new Set(DEFAULT); }
  const save = () => { try { localStorage.setItem(LS, JSON.stringify([...picked])); } catch { /* yoksay */ } };

  const asOf = new Date(D.asOf + 'T12:00:00');
  const fmtNum = new Intl.NumberFormat('tr-TR', { notation: 'compact', maximumFractionDigits: 1 });
  const fmtDate = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
  const day = (s) => new Date(s + 'T12:00:00');
  $('[data-tr-asof]').textContent = fmtDate.format(asOf);

  let days = 30;
  try {
    const savedDays = Number(localStorage.getItem(DAY_KEY));
    if (PERIODS.includes(savedDays)) days = savedDays;
  } catch { /* depolama kapalı olabilir */ }
  let group = 'all';
  let limit = PAGE_SIZE;
  let query = '';
  let hits = null;
  const normalize = (text) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ı/g, 'i');
  const catalog = D.formats.map((f) => ({
    ...f,
    searchText: normalize([f.name, f.note, ...f.examples.flatMap((v) => [v.title, v.channel])].join(' ')),
    matchTitle: new RegExp(f.re, 'iu'),
  }));
  const nicheText = normalize([D.niche.name, D.niche.note, ...D.niche.videos.map((v) => v.title)].join(' '));

  // Format adındaki [X] / [Number] yer tutucularını renklendirir
  function nameNode(name) {
    const h = el('span');
    for (const p of name.split(/(\[[^\]]+\])/)) if (p) h.append(p.startsWith('[') ? el('span', 'tr-ph', p) : document.createTextNode(p));
    return h;
  }
  function card(v, niche) {
    const a = el('a', 'tr-card');
    a.href = `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`; a.target = '_blank'; a.rel = 'noopener';
    const th = el('span', 'tr-thumb');
    const img = el('img'); img.loading = 'lazy'; img.alt = ''; img.referrerPolicy = 'no-referrer';
    img.src = `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/mqdefault.jpg`;
    th.append(img);
    if (niche) th.append(el('span', 'tr-ratio', `${v.ratio}× kanal normali`));
    if (v.duration) th.append(el('span', 'tr-ratio tr-duration', v.duration));
    a.append(th, el('span', 'tr-ctitle', v.title));
    if (v.channel) a.append(el('span', 'tr-cmeta', v.channel));
    a.append(el('span', 'tr-cmeta', `${fmtNum.format(v.views)} izlenme · ${fmtDate.format(day(v.date))}`));
    return a;
  }
  const asOfStamp = Date.parse(D.asOf);
  function inPeriod(v) {
    const age = (asOfStamp - Date.parse(v.date)) / 864e5;
    return age >= 0 && age < days;
  }

  const detail = $('[data-tr-detail]');
  const duration = (video) => (video.duration || '').split(':').reduce((total, part) => total * 60 + Number(part), 0);
  let activeDetail;
  function renderDetail() {
    const { vids, niche } = activeDetail;
    const sort = $('[data-tr-detail-sort]').value;
    const videoList = [...vids].sort((a, b) => {
      if (sort === 'recent') return b.date.localeCompare(a.date);
      if (sort === 'views') return b.views - a.views;
      return Number(!duration(a)) - Number(!duration(b)) || (duration(b) - duration(a)) * (sort === 'longest' ? 1 : -1);
    });
    $('[data-tr-detail-grid]').replaceChildren(...(videoList.length ? videoList.map((video) => card(video, niche)) : [
      el('p', 'muted', 'Bu dönemde kayıtlı örnek yok.'),
    ]));
  }
  function openDetail(item) {
    activeDetail = item;
    const { format, vids, periodViews } = item;
    $('[data-tr-detail-title]').replaceChildren(nameNode(format.name));
    $('[data-tr-detail-meta]').textContent = `${vids.length} örnek · ${$('[data-tr-period] .on').textContent}` +
      (periodViews == null ? '' : ` · Ozillo toplamı ${fmtNum.format(periodViews)} izlenme`);
    const source = $('[data-tr-source-link]');
    source.hidden = !format.periodViews;
    if (!source.hidden) source.href = `https://studio.ozillo.com/pattern-trends/${encodeURIComponent(format.slug)}`;
    $('[data-tr-detail-sort]').value = 'views';
    renderDetail();
    detail.showModal();
  }
  $('[data-tr-detail-sort]').addEventListener('change', renderDetail);

  function row(item) {
    const { format: f, vids, views, niche, periodViews } = item;
    const sec = el('section', 'tr-row'); sec.dataset.slug = f.slug;
    if (hits && hits.includes(f.slug)) sec.classList.add('hit');
    const head = el('div', 'tr-rhead');
    const left = el('div', 'tr-rleft');
    const name = el('h2', 'tr-name');
    name.append(nameNode(f.name));
    left.append(name);
    const meta = el('div', 'tr-meta');
    if (!niche) {
      meta.append(el('span', 'tr-pill', D.groups[f.group]));
      if (f.videos != null) meta.append(el('span', '', `${fmtNum.format(f.videos)} video · ${fmtNum.format(f.channels)} kanal · medyan ${fmtNum.format(f.median)} izlenme`));
    }
    if (periodViews != null) meta.append(el('span', 'tr-pill', `Ozillo toplamı ${fmtNum.format(periodViews)} izlenme`));
    meta.append(el('span', '', vids.length ? `${vids.length} örnek · toplam ${fmtNum.format(views)} izlenme` : 'Bu dönemde örnek yok'));
    left.append(meta);
    if (f.note) left.append(el('p', 'tr-note', f.note));
    const on = picked.has(f.slug);
    const btn = el('button', 'btn tr-pick' + (on ? '' : ' ghost'), on ? '✓ Referansta' : 'Referans al');
    btn.type = 'button'; btn.setAttribute('aria-pressed', String(on));
    btn.addEventListener('click', () => {
      if (picked.has(f.slug)) picked.delete(f.slug);
      else if (picked.size >= REFERENCE_LIMIT) {
        $('[data-tr-count]').textContent = `En fazla ${REFERENCE_LIMIT} referans seçilebilir. Önce bir seçimi kaldır.`;
        return;
      } else picked.add(f.slug);
      save();
      render();
      const replacement = [...root.querySelectorAll('.tr-row')].find((item) => item.dataset.slug === f.slug);
      (replacement?.querySelector('.tr-pick') || $('[data-tr-groups] .on'))?.focus({ preventScroll: true });
    });
    const actions = el('div', 'tr-actions');
    if (vids.length || f.periodViews) {
      const see = el('button', 'btn ghost', 'Devamını gör');
      see.type = 'button';
      see.setAttribute('aria-label', `${f.name} örneklerini gör`);
      see.addEventListener('click', () => openDetail(item));
      actions.append(see);
    }
    actions.append(btn);
    head.append(left, actions);
    const strip = el('div', 'tr-strip');
    if (vids.length) strip.append(...vids.slice(0, PREVIEW_SIZE).map((v) => card(v, niche)));
    else strip.append(el('p', 'muted small', 'Seçili dönemde yüklenmiş örnek video yok; dönemi genişlet.'));
    sec.append(head, strip);
    if (!vids.length) sec.classList.add('empty');
    return sec;
  }

  function render() {
    root.querySelectorAll('[data-tr-period] button').forEach((b) => { const on = Number(b.dataset.days) === days; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    root.querySelectorAll('[data-tr-groups] button').forEach((b) => { const on = !hits && b.dataset.g === group; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    const sort = $('[data-tr-sort]').value;
    const withExamples = $('[data-tr-with-examples]').checked;
    const list = [];
    for (const format of [D.niche, ...catalog]) {
      const niche = format === D.niche;
      const inGroup = group === 'all' || group === (niche ? 'nis' : format.group) || (group === 'picked' && picked.has(format.slug));
      if (hits ? !hits.includes(format.slug) : !inGroup || !terms.every((term) => (niche ? nicheText : format.searchText).includes(term))) continue;
      const vids = (niche ? format.videos : format.examples).filter(inPeriod);
      if (withExamples && !vids.length) continue;
      const views = vids.reduce((sum, video) => sum + video.views, 0);
      list.push({ format, vids, views, niche, periodViews: format.periodViews?.[days] });
    }
    if (sort === 'views') list.sort((a, b) => b.views - a.views);
    else if (sort === 'periodViews') list.sort((a, b) => (b.periodViews ?? -1) - (a.periodViews ?? -1));
    else if (sort !== 'catalog') list.sort((a, b) => (b.format[sort] ?? -1) - (a.format[sort] ?? -1));
    else if (hits) list.sort((a, b) => hits.indexOf(a.format.slug) - hits.indexOf(b.format.slug));
    const rows = list.slice(0, limit).map(row);
    const box = $('[data-tr-rows]');
    box.replaceChildren(...(rows.length ? rows : [el('p', 'muted tr-none', 'Bu filtrede format yok.')]));
    const formatCount = list.filter((item) => !item.niche).length;
    const more = $('[data-tr-more]');
    more.hidden = list.length <= limit;
    $('[data-tr-results]').textContent = `${formatCount} / ${catalog.length} format · ${rows.length} satır gösteriliyor`;
    $('[data-tr-count]').textContent = picked.size ? `${picked.size} format referans olarak seçili` : 'Referans seçilmedi: başlık üretimi trend formatlar olmadan yapılır.';
  }

  function renderFromStart() {
    limit = PAGE_SIZE;
    render();
  }

  $('[data-tr-more]').addEventListener('click', () => {
    const previousLimit = limit;
    limit += PAGE_SIZE;
    render();
    root.querySelectorAll('.tr-row')[previousLimit]?.querySelector('button')?.focus();
  });

  // Grup düğmeleri
  const groups = $('[data-tr-groups]');
  for (const [g, name] of [['all', 'Tümü'], ...Object.entries(D.groups), ['picked', 'Seçtiklerim']]) {
    const b = el('button', 'tr-chip', name); b.type = 'button'; b.dataset.g = g;
    b.addEventListener('click', () => {
      group = g;
      if (hits) resetSearch();
      renderFromStart();
    });
    groups.append(b);
  }
  root.querySelectorAll('[data-tr-period] button').forEach((b) => b.addEventListener('click', () => {
    days = Number(b.dataset.days); try { localStorage.setItem(DAY_KEY, String(days)); } catch { /* yoksay */ } renderFromStart();
  }));
  $('[data-tr-sort]').addEventListener('change', renderFromStart);
  $('[data-tr-with-examples]').addEventListener('change', renderFromStart);

  const searchMode = $('[data-tr-search-mode]');
  const searchInput = $('[data-tr-q]');
  const found = $('[data-tr-found]');
  function resetSearch() {
    query = '';
    hits = null;
    found.hidden = true;
    searchInput.value = '';
  }
  searchMode.addEventListener('change', () => {
    resetSearch();
    searchInput.placeholder = searchMode.value === 'title' ? 'Eşleştirmek için bir video başlığı yapıştır' : 'Format adı veya örnek video ara';
    renderFromStart();
  });
  $('[data-tr-search]').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = searchInput.value.normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!title || searchMode.value === 'format') {
      hits = null;
      query = title;
      found.hidden = true;
      renderFromStart();
      return;
    }
    hits = catalog.filter((f) => f.matchTitle.test(title)).sort((a, b) => b.name.length - a.name.length).map((f) => f.slug);
    found.hidden = false;
    found.textContent = hits.length ? `Bu başlık ${hits.length} formata uyuyor.` : 'Bu başlık listedeki formatların hiçbirine uymuyor.';
    const clear = el('button', 'tr-link', 'Aramayı temizle'); clear.type = 'button';
    clear.addEventListener('click', () => { resetSearch(); renderFromStart(); searchInput.focus(); });
    found.append(' ', clear);
    renderFromStart();
  });
  searchInput.addEventListener('input', () => {
    if (searchMode.value === 'format') {
      query = searchInput.value.trim();
      renderFromStart();
    } else if (!searchInput.value.trim()) {
      resetSearch();
      renderFromStart();
    }
  });

  render();
})();
