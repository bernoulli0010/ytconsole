// Trend formatlar: Ozillo anlık görüntüsü. Seçilen formatlar localStorage'da tutulur, Başlık üret komutuna eklenir.
(() => {
  const root = document.querySelector('[data-tr]');
  if (!root) return;
  const D = JSON.parse(document.getElementById('tr-data').textContent);
  const $ = (s) => root.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const LS = 'kn-trend-ref';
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

  let days = Number(localStorage.getItem('kn-trend-days')) || 365;
  let group = 'all';
  let hits = null; // arama sonucu: eşleşen slug listesi

  // Format adındaki [X] / [Number] yer tutucularını renklendirir
  function nameNode(name) {
    const h = el('h2', 'tr-name');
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
    a.append(th, el('span', 'tr-ctitle', v.title));
    if (niche) a.append(el('span', 'tr-cmeta', v.channel));
    a.append(el('span', 'tr-cmeta', `${fmtNum.format(v.views)} izlenme · ${fmtDate.format(day(v.date))}`));
    return a;
  }
  function inPeriod(v) { return (asOf - day(v.date)) / 864e5 <= days; }

  function row(f, niche) {
    const vids = (niche ? f.videos : f.examples).filter(inPeriod);
    const sec = el('section', 'tr-row'); sec.dataset.slug = f.slug;
    if (hits && hits.includes(f.slug)) sec.classList.add('hit');
    const head = el('div', 'tr-rhead');
    const left = el('div', 'tr-rleft');
    left.append(niche ? el('h2', 'tr-name', f.name) : nameNode(f.name));
    const meta = el('div', 'tr-meta');
    if (!niche) {
      meta.append(el('span', 'tr-pill', D.groups[f.group]));
      meta.append(el('span', '', `${fmtNum.format(f.videos)} video · ${fmtNum.format(f.channels)} kanal · medyan ${fmtNum.format(f.median)} izlenme`));
    }
    const sum = vids.reduce((s, v) => s + v.views, 0);
    meta.append(el('span', '', vids.length ? `Bu dönemde ${vids.length} örnek · ${fmtNum.format(sum)} izlenme` : 'Bu dönemde örnek yok'));
    left.append(meta, el('p', 'tr-note', f.note));
    const on = picked.has(f.slug);
    const btn = el('button', 'btn tr-pick' + (on ? '' : ' ghost'), on ? '✓ Referansta' : 'Referans al');
    btn.type = 'button'; btn.setAttribute('aria-pressed', String(on));
    btn.addEventListener('click', () => { if (picked.has(f.slug)) picked.delete(f.slug); else picked.add(f.slug); save(); render(); });
    head.append(left, btn);
    const strip = el('div', 'tr-strip');
    if (vids.length) strip.append(...vids.map((v) => card(v, niche)));
    else strip.append(el('p', 'muted small', 'Seçili dönemde yüklenmiş örnek video yok; dönemi genişlet.'));
    sec.append(head, strip);
    if (!vids.length) sec.classList.add('empty');
    return sec;
  }

  function render() {
    root.querySelectorAll('[data-tr-period] button').forEach((b) => { const on = Number(b.dataset.days) === days; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
    root.querySelectorAll('[data-tr-groups] button').forEach((b) => { const on = !hits && b.dataset.g === group; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const rows = [];
    const show = (slug, g) => (hits ? hits.includes(slug) : group === 'all' || group === g || (group === 'picked' && picked.has(slug)));
    if (show(D.niche.slug, 'nis')) rows.push(row(D.niche, true));
    let list = D.formats.filter((f) => show(f.slug, f.group));
    if (hits) list = hits.map((s) => D.formats.find((f) => f.slug === s)).filter(Boolean);
    rows.push(...list.map((f) => row(f, false)));
    const box = $('[data-tr-rows]');
    box.replaceChildren(...(rows.length ? rows : [el('p', 'muted tr-none', 'Bu filtrede format yok.')]));
    $('[data-tr-count]').textContent = picked.size ? `${picked.size} format referans olarak seçili` : 'Referans seçilmedi: başlık üretimi trend formatlar olmadan yapılır.';
  }

  // Grup düğmeleri
  const groups = $('[data-tr-groups]');
  for (const [g, name] of [['all', 'Tümü'], ...Object.entries(D.groups), ['picked', 'Seçtiklerim']]) {
    const b = el('button', 'tr-chip', name); b.type = 'button'; b.dataset.g = g;
    b.addEventListener('click', () => { group = g; hits = null; $('[data-tr-found]').hidden = true; render(); });
    groups.append(b);
  }
  root.querySelectorAll('[data-tr-period] button').forEach((b) => b.addEventListener('click', () => {
    days = Number(b.dataset.days); try { localStorage.setItem('kn-trend-days', String(days)); } catch { /* yoksay */ } render();
  }));

  // Arama: yapıştırılan başlığın uyduğu formatlar (sunucuda hazırlanan düzenli ifadelerle)
  const res = D.formats.map((f) => ({ slug: f.slug, len: f.name.length, re: new RegExp(f.re, 'iu') }));
  const found = $('[data-tr-found]');
  $('[data-tr-search]').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = $('[data-tr-q]').value.replace(/\s+/g, ' ').trim();
    if (!t) { hits = null; found.hidden = true; render(); return; }
    hits = res.filter((r) => r.re.test(t)).sort((a, b) => b.len - a.len).map((r) => r.slug);
    found.hidden = false;
    found.textContent = hits.length ? `Bu başlık ${hits.length} formata uyuyor. Aşağıda yalnızca onlar gösteriliyor.` : 'Bu başlık listedeki formatların hiçbirine uymuyor.';
    if (hits.length) {
      const all = el('button', 'tr-link', 'Tümünü göster'); all.type = 'button';
      all.addEventListener('click', () => { hits = null; found.hidden = true; $('[data-tr-q]').value = ''; render(); });
      found.append(' ', all);
    }
    render();
  });
  $('[data-tr-q]').addEventListener('input', (e) => { if (!e.target.value.trim() && hits) { hits = null; found.hidden = true; render(); } });

  render();
})();
