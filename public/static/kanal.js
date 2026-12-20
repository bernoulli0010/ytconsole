'use strict';
// Kanallarım: kanal düğümleri, iş panosu (sürükle-bırak) ve kart düzenleme penceresi.
(() => {
  // ---------- Ortak yardımcılar ----------
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const show = (box, msg) => { if (!box) return; box.textContent = msg || ''; box.hidden = !msg; };
  const fmt = (n) => Number(n || 0).toLocaleString('tr-TR');
  async function api(url, opts = {}) {
    let res;
    try { res = await fetch(url, opts); } catch { throw new Error('Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.'); }
    if (!res.ok) {
      let msg = `Sunucu hatası (${res.status}).`;
      let link = false;
      try { const j = await res.json(); if (j && j.error) msg = j.error; link = !!(j && j.link); } catch { /* JSON değil */ }
      if (res.status === 413) msg = 'Dosya çok büyük.';
      const e = new Error(msg); e.status = res.status; e.link = link; throw e;
    }
    return res;
  }
  const post = (url, body) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json());
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch {
      const ta = el('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.append(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { /* yoksay */ }
      ta.remove(); return ok;
    }
  }
  function flash(btn, text) {
    const old = btn.dataset.label || btn.textContent;
    btn.dataset.label = old; btn.textContent = text;
    clearTimeout(btn._t); btn._t = setTimeout(() => { btn.textContent = old; }, 1800);
  }

  // =====================================================================
  // Kanallarım (düğümler)
  // =====================================================================
  const home = document.querySelector('[data-kn-home]');
  if (home) {
    const dlg = document.querySelector('[data-kn-add]');
    const q = dlg.querySelector('[data-kn-q]');
    const results = dlg.querySelector('[data-kn-results]');
    const name = dlg.querySelector('[data-kn-name]');
    const err = dlg.querySelector('[data-kn-add-err]');
    document.querySelector('[data-kn-add-open]').addEventListener('click', () => { show(err, ''); dlg.showModal(); (q || name).focus(); });

    async function add(body) {
      show(err, '');
      try { const j = await post('/api/kanal/ekle', { ...body, hubId: +home.dataset.hub }); location.href = '/kanallar/' + j.id; } catch (e) { show(err, e.message); }
    }
    dlg.querySelector('[data-kn-add-go]').addEventListener('click', () => {
      if (!name.value.trim()) { show(err, 'Kanalın adını yaz ya da aramadan seç.'); name.focus(); return; }
      add({ title: name.value });
    });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); dlg.querySelector('[data-kn-add-go]').click(); } });

    if (q) {
      let timer, seq = 0;
      q.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const my = ++seq;
          if (q.value.trim().length < 2) { results.replaceChildren(); return; }
          try {
            const j = await (await api('/api/kanal/ara?q=' + encodeURIComponent(q.value.trim()))).json();
            if (my !== seq) return;
            results.replaceChildren(...(j.channels || []).map((c) => {
              const li = el('li'); const b = el('button'); b.type = 'button';
              if (c.thumb) { const img = el('img'); img.src = c.thumb; img.alt = ''; img.referrerPolicy = 'no-referrer'; b.append(img); }
              const t = el('span'); t.append(el('b', '', c.title), el('small', '', c.description || ''));
              b.append(t); b.addEventListener('click', () => add({ ytId: c.id, title: c.title, thumb: c.thumb })); li.append(b); return li;
            }));
            if (!results.childNodes.length) results.append(el('li', 'muted small', 'Kanal bulunamadı.'));
          } catch (e) { show(err, e.message); }
        }, 350);
      });
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
    }

    // Merkez düğümden kanal düğümlerine eğri bağlantılar
    const graph = home.querySelector('.kn-graph');
    const NS = 'http://www.w3.org/2000/svg';
    function wires() {
      graph.querySelector('.kn-wires')?.remove();
      const hub = graph.querySelector('.kn-hub'); const nodes = [...graph.querySelectorAll('.kn-node')];
      if (!nodes.length) return;
      // Sürüklenen düğümler aşağı inerse alan da uzasın
      const top0 = graph.getBoundingClientRect().top;
      const low = Math.max(...nodes.map((n) => n.getBoundingClientRect().bottom - top0)) + 24;
      graph.style.minHeight = ''; if (low > graph.offsetHeight) graph.style.minHeight = Math.ceil(low) + 'px';
      const g = graph.getBoundingClientRect(); const hb = hub.getBoundingClientRect();
      const sx = hb.left + hb.width / 2 - g.left; const sy = hb.bottom - g.top;
      const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'kn-wires'); svg.setAttribute('aria-hidden', 'true');
      for (const n of nodes) {
        const r = n.getBoundingClientRect(); const ex = r.left + r.width / 2 - g.left; const ey = r.top - g.top;
        const p = document.createElementNS(NS, 'path'); const my = (sy + ey) / 2;
        p.setAttribute('d', `M${sx},${sy} C${sx},${my} ${ex},${my} ${ex},${ey}`);
        n.addEventListener('mouseenter', () => p.classList.add('hot')); n.addEventListener('mouseleave', () => p.classList.remove('hot'));
        const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('cx', ex); dot.setAttribute('cy', ey); dot.setAttribute('r', 3.5);
        svg.append(p, dot);
      }
      graph.prepend(svg);
    }
    wires();
    new ResizeObserver(wires).observe(graph);

    // Düğümleri serbestçe sürükle: konum bırakınca kaydedilir, ip peşinden gelir
    let drag = null; let justDragged = false;
    graph.addEventListener('click', (e) => { if (justDragged) { e.preventDefault(); e.stopPropagation(); } }, true);
    graph.addEventListener('pointerdown', (e) => {
      const n = e.target.closest('.kn-node, .kn-hub');
      if (!n || e.button !== 0 || e.target.closest('button, [contenteditable="true"]')) return;
      const x = +n.dataset.x || 0; const y = +n.dataset.y || 0; const r = n.getBoundingClientRect();
      drag = { n, sx: e.clientX, sy: e.clientY, x, y, moved: false, id: e.pointerId, fl: r.left - x, fr: r.right - x, ft: r.top - y };
    });
    graph.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.sx; const dy = e.clientY - drag.sy;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 5) return;
        drag.moved = true; drag.n.classList.add('moving'); drag.n.setPointerCapture(e.pointerId);
      }
      e.preventDefault();
      // Düğüm kutunun dışına çıkamaz (aşağı çekilirse kutu uzar)
      const g = graph.getBoundingClientRect(); const pad = 10;
      const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
      drag.n.dataset.x = Math.round(clamp(drag.x + dx, g.left + pad - drag.fl, g.right - pad - drag.fr));
      drag.n.dataset.y = Math.round(Math.max(drag.y + dy, g.top + pad - drag.ft));
      drag.n.style.translate = `${drag.n.dataset.x}px ${drag.n.dataset.y}px`;
      wires();
    });
    const drop = async (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag; drag = null;
      if (!d.moved) return;
      d.n.classList.remove('moving');
      // Bırakıştan hemen sonra gelen tıklama bağlantıyı açmasın
      justDragged = true; setTimeout(() => { justDragged = false; }, 0);
      const url = d.n.classList.contains('kn-hub') ? HUB_URL : `/api/kanal/${d.n.dataset.knNode}/konum`;
      try { await post(url, { x: +d.n.dataset.x, y: +d.n.dataset.y }); } catch (er) { alert(er.message); }
    };
    graph.addEventListener('pointerup', drop);
    graph.addEventListener('pointercancel', drop);

    home.querySelector('[data-kn-reset]')?.addEventListener('click', async () => {
      const moved = [...graph.querySelectorAll('.kn-node[data-x], .kn-hub[data-x]')];
      if (!moved.length) return;
      for (const n of moved) { delete n.dataset.x; delete n.dataset.y; n.style.translate = ''; }
      graph.style.minHeight = ''; wires();
      try {
        await Promise.all(moved.map((n) => post(n.classList.contains('kn-hub') ? HUB_URL : `/api/kanal/${n.dataset.knNode}/konum`, { x: null, y: null })));
      } catch (er) { alert(er.message); }
    });

    const HUB_URL = `/api/kanal/merkez/${home.dataset.hub}`;
    const tabName = home.querySelector('.kn-mtab.on [data-kn-tab-name]');
    home.querySelector('[data-kn-hub-new]')?.addEventListener('click', async () => {
      const name = (prompt('Yeni merkezin adı:') || '').trim();
      if (!name) return;
      try { const j = await post('/api/kanal/merkez', { name }); location.href = '/kanallar?merkez=' + j.id; } catch (er) { alert(er.message); }
    });
    graph.querySelector('[data-kn-hub-del]')?.addEventListener('click', async () => {
      if (!confirm(`"${hubName.textContent}" merkezi silinsin mi? Kanalları silinmez, ilk merkeze geçer.`)) return;
      try { const j = await post(`${HUB_URL}/sil`); location.href = '/kanallar?merkez=' + j.to; } catch (er) { alert(er.message); }
    });

    // Merkez düğümün adı: kaleme basınca yerinde düzenlenir, Enter kaydeder, Esc vazgeçer
    const hubName = graph.querySelector('[data-kn-hub-name]');
    graph.querySelector('[data-kn-hub-edit]')?.addEventListener('click', () => {
      if (hubName.isContentEditable) return;
      const old = hubName.textContent;
      hubName.contentEditable = 'true'; hubName.focus();
      getSelection().selectAllChildren(hubName);
      const done = async (save) => {
        hubName.removeEventListener('keydown', key); hubName.removeEventListener('blur', blur);
        hubName.contentEditable = 'false';
        const name = hubName.textContent.replace(/\s+/g, ' ').trim().slice(0, 40);
        if (!save || !name || name === old) { hubName.textContent = old; return; }
        hubName.textContent = name; wires();
        try { await post(HUB_URL, { name }); tabName && (tabName.textContent = name); } catch (er) { hubName.textContent = old; wires(); alert(er.message); }
      };
      const key = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } };
      const blur = () => done(true);
      hubName.addEventListener('keydown', key); hubName.addEventListener('blur', blur);
    });

    home.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-kn-del]');
      if (!b) return;
      if (!confirm(`"${b.dataset.name}" kanalı ve panosundaki bütün kartlar silinsin mi? Bu geri alınamaz.`)) return;
      try { await post(`/api/kanal/${b.dataset.knDel}/sil`); b.closest('[data-kn-node]').remove(); wires(); } catch (er) { alert(er.message); }
    });
  }

  // =====================================================================
  // Pano
  // =====================================================================
  const board = document.querySelector('[data-kn-board]');
  const discovery = document.querySelector('[data-discover]');
  if (discovery) channelCards(null, {}, discovery);
  const profile = document.querySelector('[data-kn-profile]');
  if (!board && !profile) return;
  const boot = JSON.parse(document.getElementById('kn-boot').textContent);
  const CH = boot.channel.id;
  if (profile) return channelCards(null, boot, null, profile);
  const STAGES = boot.stages;
  const FISH = board.dataset.fish === '1';
  const MAX_BYTES = Number(board.dataset.max) || 2000;
  let tasks = boot.tasks;
  const cols = board.querySelector('[data-kn-cols]');
  const pipeline = board.querySelector('[data-kn-pipeline]');
  const order = pipeline.elements.order;
  const fields = [...pipeline.querySelectorAll('[data-production]')];
  const template = pipeline.querySelector('[data-kn-template]');
  template?.addEventListener('change', () => {
    const source = boot.templates.find(item => item.id === Number(template.value));
    if (!source) return;
    const defaults = { speed: 1, lang: 'en', ...source.production };
    for (const field of fields) field.value = defaults[field.name] ?? '';
    const options = new Map(Array.from(order.options, option => [option.value, option]));
    const ids = new Set([...(source.board_order || []), 'ideas', 'script', 'voice', 'thumbnail', 'seo', 'editing', 'published']);
    for (const id of ids) if (options.has(id)) order.append(options.get(id));
    order.selectedIndex = 0;
    pipeline.querySelector('[role="status"]').textContent = 'Şablon yüklendi. Uygulamak için kaydet.';
  });
  for (const button of pipeline.querySelectorAll('[data-shift]')) {
    button.onclick = () => {
      const index = order.selectedIndex;
      const next = index + Number(button.dataset.shift);
      if (index < 0 || next < 0 || next >= order.length) return;
      const option = order.options[index];
      order.insertBefore(option, next < index ? order.options[next] : order.options[next].nextSibling);
      order.selectedIndex = next;
      order.focus();
    };
  }
  pipeline.onsubmit = async (event) => {
    event.preventDefault();
    const save = pipeline.querySelector('[type="submit"]');
    save.disabled = true;
    try {
      await post(`/api/kanal/${CH}/video-hatti`, {
        panelUrl: pipeline.elements.panelUrl.value,
        profile: Object.fromEntries(fields.map(field => [field.name, field.value])),
        order: Array.from(order.options, option => option.value),
      });
      location.reload();
    } catch (err) {
      pipeline.querySelector('[role="status"]').textContent = err.message;
      save.disabled = false;
    }
  };

  // ---------- Kanal bilgi kartı (YouTube'dan) ----------
  const info = board.querySelector('[data-kn-info]');
  if (info) channelCards(info, boot, null);
  function channelCards(info, boot, discovery, profile) {
    const NS = 'http://www.w3.org/2000/svg';
    const icon = (d) => { const v = document.createElementNS(NS, 'svg'); v.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); v.append(p); return v; };
    const I = {
      cal: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4', users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 0 0 0-6M22 21c0-3-2-5-5-5',
      eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', vid: 'M3 6h13v12H3zM16 10l5-3v10l-5-3',
      flame: 'M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-5 5-5 8-1-1-2-2-2-4-2 2-2 5-2 8 0 4 3 7 7 7z', out: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
      sync: 'M20 11a8 8 0 0 0-14-5L4 8M4 4v4h4M4 13a8 8 0 0 0 14 5l2-2M20 20v-4h-4',
      doc: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7zM14 2v4a2 2 0 0 0 2 2h4M10 9H8M16 13H8M16 17H8',
      spark: 'M9.9 15.5A2 2 0 0 0 8.5 14.1l-6.1-1.6a.5.5 0 0 1 0-1l6.1-1.6A2 2 0 0 0 9.9 8.5l1.6-6.1a.5.5 0 0 1 1 0l1.6 6.1a2 2 0 0 0 1.4 1.4l6.1 1.6a.5.5 0 0 1 0 1l-6.1 1.6a2 2 0 0 0-1.4 1.4l-1.6 6.1a.5.5 0 0 1-1 0zM20 3v4M22 5h-4M4 17v2M5 18H3',
      shuffle: 'M18 14l4 4-4 4M18 2l4 4-4 4M2 18h2a4 4 0 0 0 3.3-1.7l5.4-8.6A4 4 0 0 1 16 6h6M2 6h2a4 4 0 0 1 3.6 2.2M22 18h-6a4 4 0 0 1-3.3-1.8l-.4-.4',
    };
    const short = (n) => (n === null || n === undefined ? '–' : Number(n).toLocaleString('tr-TR', n >= 10000 ? { notation: 'compact', maximumFractionDigits: 1 } : {}));
    const dur = (sec) => { if (sec === null || sec === undefined) return ''; const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = String(sec % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${String(m).padStart(2, '0')}:${x}`; };
    const day = (ms) => new Date(ms).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
    const ago = (ms) => { const d = Math.floor((Date.now() - ms) / 86400000); return d < 1 ? 'bugün' : d < 365 ? `${d} gün önce` : `${d} gün önce (${Math.floor(d / 365)} yıl)`; };
    const COUNTRY = (() => { try { return new Intl.DisplayNames(['tr'], { type: 'region' }); } catch { return null; } })();
    let stats = boot.stats; let at = boot.statsAt || 0; let mode = 'pop'; let busy = false;

    function stat(ic, cls, value, label) { const s = el('span', 'kn-i-stat ' + cls); s.append(icon(ic), el('b', '', value), document.createTextNode(' ' + label)); return s; }
    function video(v) {
      const a = el('a', 'kn-i-vid'); a.href = 'https://www.youtube.com/watch?v=' + v.id; a.target = '_blank'; a.rel = 'noopener noreferrer';
      const th = el('span', 'kn-i-th'); const im = el('img'); im.src = v.thumb; im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; th.append(im);
      if (v.duration !== null && v.duration !== undefined) th.append(el('em', '', dur(v.duration)));
      const meta = el('small');
      const vw = el('span'); vw.append(icon(I.eye), document.createTextNode(` ${short(v.views)} İzlenme`)); meta.append(vw);
      if (v.publishedAt) meta.append(el('span', '', '· ' + day(v.publishedAt)));
      a.append(th, el('b', '', v.title), meta);
      return a;
    }
    const tipBtn = (ic, tip, fn) => { const b = el('button', 'kn-i-btn'); b.type = 'button'; b.dataset.tip = tip; b.setAttribute('aria-label', tip); b.append(icon(ic)); b.addEventListener('click', fn); return b; };
    const goBtn = (id) => { const a = el('a', 'kn-i-btn'); a.href = 'https://www.youtube.com/channel/' + id; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.dataset.tip = 'Kanala Git'; a.setAttribute('aria-label', "Kanalı YouTube'da aç"); a.append(icon(I.out)); return a; };
    function profileButton(id) {
      const a = el('a', 'kn-i-btn');
      a.href = '/channels/' + id;
      a.dataset.tip = 'Kanal Detayı';
      a.setAttribute('aria-label', a.dataset.tip);
      a.append(icon(I.doc));
      return a;
    }
    // Bir kanal kartının parçaları: üst şerit (oran + düğmeler), profil, video başlığı, video ızgarası
    function cardParts(st, btns, vmode, onMode) {
      const top = el('div', 'kn-i-top');
      const x = el('span', 'kn-i-x');
      const similarCard = Object.hasOwn(st, 'reach');
      x.title = similarCard ? 'Abone başına toplam izlenme' : 'Çıkış oranı: son videolarda en çok izlenenin, ortanca izlenmeye oranı';
      const ring = el('span', 'kn-i-ring');
      const flame = icon(I.flame);
      const core = document.createElementNS(NS, 'path');
      core.setAttribute('d', 'M12 22a4 4 0 0 1-4-4c0-2 2-3 2-5l2 2c1-1 2-3 2-5 1 3 2 5 2 8a4 4 0 0 1-4 4Z');
      flame.append(core);
      ring.append(flame);
      const ratio = similarCard ? st.reach : st.outlier;
      const value = Number.isFinite(ratio) ? ratio.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '';
      x.setAttribute('role', 'img');
      x.setAttribute('aria-label', x.title + (value ? ' ' + value + ' kat' : ' hesaplanamadı'));
      x.append(ring, el('b', '', value || '–'));
      if (value) x.append(el('small', '', 'x'));
      top.append(x, btns);

      const prof = el('a', 'kn-i-prof');
      prof.href = '/channels/' + st.id;
      const av = el('span', 'kn-i-ava');
      if (st.avatar) { const im = el('img'); im.src = st.avatar; im.alt = ''; im.loading = 'lazy'; im.referrerPolicy = 'no-referrer'; av.append(im); } else av.textContent = (st.title || '?').slice(0, 1).toLocaleUpperCase('tr-TR');
      const txt = el('div', 'kn-i-txt');
      const nameRow = el('div', 'kn-i-name'); nameRow.append(el('b', '', st.title));
      if (st.country) { const c = el('span', 'kn-i-cc', st.country); c.title = COUNTRY ? COUNTRY.of(st.country) : st.country; nameRow.append(c); }
      const sub = el('div', 'kn-i-sub');
      if (st.handle) sub.append(el('span', '', st.handle));
      if (st.createdAt) { const s2 = el('span'); s2.title = 'Kanalın açıldığı tarih: ' + day(st.createdAt); s2.append(icon(I.cal), document.createTextNode(' ' + ago(st.createdAt))); sub.append(s2); }
      const row = el('div', 'kn-i-stats');
      const has = (n) => n !== null && n !== undefined;
      if (has(st.subscribers)) row.append(stat(I.users, 'c1', short(st.subscribers), 'Abone'));
      if (has(st.views)) row.append(stat(I.eye, 'c2', short(st.views), 'İzlenme'));
      if (has(st.videoCount)) row.append(stat(I.vid, 'c3', short(st.videoCount), 'Video'));
      txt.append(nameRow, sub);
      if (row.childNodes.length) txt.append(row);
      prof.append(av, txt);

      const vh = el('div', 'kn-i-vh');
      const lab = el('span', 'kn-i-lab'); lab.append(icon(I.vid), document.createTextNode(' Videolar'));
      const sw = el('div', 'kn-i-sw');
      [['pop', 'Popüler'], ['new', 'En yeni']].forEach(([k, t]) => { const b = el('button', k === vmode ? 'on' : '', t); b.type = 'button'; b.addEventListener('click', () => onMode(k)); sw.append(b); });
      vh.append(lab, sw);
      const list = [...st.videos].sort((a, b) => (vmode === 'pop' ? (b.views || 0) - (a.views || 0) : (b.publishedAt || 0) - (a.publishedAt || 0))).slice(0, 4);
      const grid = el('div', 'kn-i-grid'); grid.append(...list.map(video));
      if (!list.length) grid.append(el('p', 'muted small', 'Kanalda video bulunamadı.'));
      return [top, prof, vh, grid];
    }
    function render(msg) {
      info.removeAttribute('aria-busy');
      if (!stats && needLink) { linkForm(msg); return; }
      if (!stats) { info.replaceChildren(el('p', 'muted small kn-info-wait', busy ? "Kanal bilgileri YouTube'dan çekiliyor…" : msg || 'Kanal bilgileri henüz çekilmedi.')); return; }
      const btns = el('div', 'kn-i-btns');
      const re = tipBtn(I.sync, 'Yenile', () => refresh()); re.disabled = busy; re.classList.toggle('spin', busy);
      if (at) re.title = 'Son çekilme: ' + new Date(at).toLocaleString('tr-TR');
      btns.append(re, profileButton(stats.id), tipBtn(I.spark, 'Benzer Kanalları Gör', similar), tipBtn(I.shuffle, 'Bu kanalı karşılaştır', () => compare(stats)), goBtn(stats.id));
      const [top, prof, vh, grid] = cardParts(stats, btns, mode, (k) => { mode = k; render(); });
      const kids = [top, prof, vh, grid];
      if (stats.source === 'rss') kids.push(el('p', 'hint kn-i-note', "YOUTUBE_API_KEY tanımlı olmadığı için abone, toplam izlenme, ülke ve süre bilgisi gösterilemiyor."));
      if (msg) kids.push(el('p', 'kn-i-err', msg));
      info.replaceChildren(...kids);
    }
    // Kanal YouTube'a bağlı değilse: @kullanıcı adı ya da bağlantı ile bağlama kutusu
    let needLink = false;
    function linkForm(msg) {
      const f = el('form', 'kn-i-link');
      f.append(el('b', '', "Bu kanalı YouTube'a bağla"), el('p', 'muted small', 'Abone, izlenme ve videoları göstermek için kanalın @kullanıcı adını ya da YouTube bağlantısını yaz.'));
      const row = el('div', 'kn-i-link-row');
      const inp = el('input'); inp.type = 'text'; inp.maxLength = 300; inp.placeholder = '@kanaladi ya da https://www.youtube.com/@kanaladi'; inp.setAttribute('aria-label', 'YouTube kanalı');
      const go = el('button', 'btn', 'Bağla'); go.type = 'submit'; go.disabled = busy;
      row.append(inp, go); f.append(row);
      if (msg) f.append(el('p', 'kn-i-err', msg));
      f.addEventListener('submit', (e) => { e.preventDefault(); if (inp.value.trim()) refresh(inp.value.trim()); else inp.focus(); });
      info.replaceChildren(f);
    }
    // ---------- Kanal profili ve karşılaştırma pencereleri ----------
    let modal;
    function openModal(title) {
      if (!modal) {
        modal = el('dialog', 'kn-dialog kn-i-modal');
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.close(); });
        document.body.append(modal);
      }
      modal.classList.remove('wide');
      modal.setAttribute('aria-label', title);
      const head = el('div', 'kn-i-mh'); const h = el('h2', '', title);
      const close = el('button', 'icon-btn', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Kapat'); close.addEventListener('click', () => modal.close());
      head.append(h, close);
      const body = el('div', 'kn-i-mb');
      modal.replaceChildren(head, body);
      if (!modal.open) modal.showModal();
      return body;
    }
    const age = (ms) => { const d = Math.floor((Date.now() - ms) / 86400000); return d < 365 ? `${d} gün` : `${(d / 365).toFixed(1).replace('.', ',')} yıl`; };
    const avg = (st) => { const v = (st.videos || []).map((x) => x.views).filter((n) => n !== null && n !== undefined); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
    function facts(st) {
      return [
        ['Abone', short(st.subscribers)], ['Toplam izlenme', short(st.views)], ['Video', short(st.videoCount)],
        ['Video başına izlenme', st.views && st.videoCount ? short(Math.round(st.views / st.videoCount)) : '–'],
        ['Son videolarda ortalama', short(avg(st))], ['Çıkış oranı', st.outlier ? String(st.outlier).replace('.', ',') + 'x' : '–'],
        ['Kanal yaşı', st.createdAt ? age(st.createdAt) : '–'], ['Ülke', st.country ? (COUNTRY ? COUNTRY.of(st.country) : st.country) : '–'],
      ];
    }
    async function detail(st, body) {
      const videos = st.videos || [];
      const panel = el('section', 'kp-panel');
      const hero = el('div', 'kp-hero');
      const avatar = el(st.avatar ? 'img' : 'span', 'kp-avatar', st.avatar ? '' : st.title?.[0]);
      if (st.avatar) { avatar.src = st.avatar; avatar.alt = ''; avatar.referrerPolicy = 'no-referrer'; }
      const main = el('div', 'kp-main');
      const money = el('div', 'kp-money');
      money.setAttribute('aria-live', 'polite');
      const about = el('div', 'kp-pair');
      const actions = el('div', 'kp-actions');
      function button(label, action, ic) {
        const btn = el('button'); btn.type = 'button'; btn.onclick = action;
        if (ic) btn.append(icon(ic));
        btn.append(label);
        return btn;
      }
      const yt = goBtn(st.id); yt.className = 'kp-yt'; delete yt.dataset.tip;
      yt.prepend("YouTube’da Aç");
      actions.append(yt, button('Benzer Kanallar', () => {
        if (CH) return similar();
        location.assign('/kanallar?sekme=benzer&handle=' + encodeURIComponent(st.id));
      }, I.spark), button('Karşılaştır', () => compare(st), I.shuffle));
      main.append(el('h1', 'kp-name', st.title), el('small', '', st.handle || st.id), money, about, actions);
      hero.append(avatar, main);
      const cards = el('div', 'kp-cards');
      const nav = el('div', 'kp-nav');
      body.append(hero, cards, nav, panel);
      let data = {}, loading = true, failed = false, active = 0;
      const tags = () => [...new Set(videos.flatMap(v => v.topics || []).map(t => t.replaceAll('_', ' ')))];
      function box(title, text) {
        const section = el('section', 'kp-box');
        const head = el('h3', '', title);
        section.append(head);
        if (text) {
          const copy = button('Kopyala', async () => flash(copy, await copyText(text) ? 'Kopyalandı' : 'Hata'));
          head.append(copy);
        }
        return section;
      }
      function paragraph(title, text) {
        const section = box(title, text);
        const p = el('p', '', text || 'Bilgi yok');
        section.append(p);
        if (text?.length > 165) {
          const toggle = button('Devamını gör', () => {
            const open = p.classList.toggle('expanded');
            toggle.textContent = open ? 'Daralt' : 'Devamını gör';
          });
          section.append(toggle);
        }
        return section;
      }
      function revenue(views) {
        const key = 'kn-income-' + st.id;
        let local;
        try { local = JSON.parse(localStorage.getItem(key)); } catch {}
        const report = data.report;
        const below = st.subscribers != null && st.subscribers < 500;
        const enabled = report ? true : local?.enabled ?? data.monetized ?? (!loading && below ? false : null);
        const inferred = !report && local?.enabled == null && enabled != null;
        const status = enabled === true ? 'Açık' : enabled === false ? 'Kapalı' : loading ? 'Sorgulanıyor…' : 'Bilinmiyor';
        const badge = el('span', 'kp-badge ' + (enabled === true ? 'yes' : enabled === false ? 'no' : ''));
        badge.append(el('b', '', '$'), 'Para kazanma · ' + status + (inferred ? ' (tahmin)' : ''));
        money.replaceChildren(badge);
        const amount = (value, unit = '$') => value == null ? '—' : unit + value.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
        if (!loading && CH && data.analytics) {
          const connect = el('form', 'kp-connect');
          connect.method = 'post';
          connect.action = '/kanallar/' + CH + '/gelir';
          connect.append(el('button', '', report ? 'Raporu yenile' : 'Kanalım · Analytics ile doğrula'));
          money.append(connect);
        }
        if (report) {
          money.append(el('span', '', 'RPM ' + amount(report.rpm)),
            el('span', '', 'Tahmini kazanç ' + amount(report.revenue)),
            el('small', '', 'YouTube Analytics · ' + day(report.startDate) + ' – ' + day(report.endDate) +
              ' · ' + fmt(report.views) + ' izlenme · 1.000 görüntüleme başına gelir'));
          return;
        }
        const sample = videos.filter(v => v.duration > 0 && v.views > 0);
        const total = sample.reduce((n, v) => n + v.views, 0);
        const long = sample.reduce((n, v) => n + (v.duration > 180 ? v.views : 0), 0);
        const share = total ? long / total : null;
        const manual = local?.rate != null;
        const unit = manual ? local.currency : '$';
        // Format mix is a proxy based on recent views, not a channel revenue measurement.
        const rates = manual ? [local.rate] : share == null ? [] :
          [3 * share + 0.02 * (1 - share), 6 * share + 0.2 * (1 - share)];
        const range = factor => rates.map(n => amount(n * factor, unit)).join(' – ') || '—';
        money.append(el('span', '', (manual ? 'RPM ' : 'Örnek RPM ') + range(1)));
        const base = views ?? (videos.some(v => v.views != null) ? videos.reduce((n, v) => n + (v.views || 0), 0) : null);
        const gain = enabled === false || base == null ? '—' : range(base / 1000);
        money.append(el('span', '', 'Olası kazanç ' + gain));
        if (loading) return;
        const edit = el('details', 'kp-edit');
        edit.append(el('summary', '', 'Düzenle'));
        const form = el('form');
        const select = el('select'); select.setAttribute('aria-label', 'Para kazanma');
        select.append(new Option('Otomatik', ''), new Option('Açık', 'yes'), new Option('Kapalı', 'no'));
        select.value = local?.enabled == null ? '' : local.enabled ? 'yes' : 'no';
        const rpm = el('input'); rpm.type = 'number'; rpm.min = '0'; rpm.step = 'any'; rpm.placeholder = 'RPM'; rpm.value = local?.rate ?? '';
        rpm.setAttribute('aria-label', 'Bin izlenme başına gelir');
        const currency = el('select'); currency.setAttribute('aria-label', 'Para birimi');
        for (const unit of ['₺', '$', '€']) currency.append(new Option(unit, unit));
        currency.value = local?.currency || '₺';
        const note = el('small', '', 'Bu tarayıcıda kaydedilir. Otomatik ve boş RPM ile sıfırlayın.');
        form.append(select, rpm, currency, el('button', '', 'Kaydet'), note);
        form.onsubmit = e => {
          e.preventDefault();
          try {
            if (!select.value && !rpm.value) localStorage.removeItem(key);
            else localStorage.setItem(key, JSON.stringify({ enabled: select.value ? select.value === 'yes' : null,
              rate: rpm.value ? rpm.valueAsNumber : null, currency: currency.value }));
          } catch { note.textContent = 'Kaydedilemedi.'; return; }
          revenue(views);
        };
        edit.append(form);
        const reason = inferred ? enabled ? 'YouTube’da Katıl düğmesi görüldü.' : 'Abone sayısı 500’ün altında.' :
          local?.enabled != null ? 'Durum elle girildi.' : 'Para kazanma durumu doğrulanamadı.';
        const basis = manual ? 'RPM elle girildi.' : rates.length ?
          'Örnek RPM, son videolardaki izlenmelerin süreye göre dağılımından hesaplandı. Uzun video $3–6, kısa video $0,02–0,20.' :
          'Senaryo için RPM girin.';
        money.append(edit, el('small', '', [data.error, failed && 'YouTube bağlantısı kurulamadı.', reason, basis,
          gain !== '—' && (views == null ? 'Son videoların' : 'Kanalın tüm') + ' izlenmeleri üzerinden varsayımsal hesap.'].filter(Boolean).join(' ')));
      }
      function draw() {
        const views = st.views, count = st.videoCount;
        revenue(views);
        about.replaceChildren(paragraph('Kanal hakkında', st.description),
          paragraph('Niş özeti', tags().slice(0, 6).join(' · ') || st.keywords?.slice(0, 6).join(' · ')));
        cards.replaceChildren();
        for (const [ic, label, n] of [[I.users, 'Abone', st.subscribers], [I.eye, 'İzlenme', views],
          [I.vid, 'Video', count], [I.flame, 'Ort. izlenme', count && views != null ? Math.round(views / count) : null]]) {
          const card = el('div'); card.append(icon(ic), label, el('strong', '', short(n))); cards.append(card);
        }
        showPanel();
      }
      function showPanel() {
        [...nav.children].forEach((btn, i) => btn.setAttribute('aria-pressed', String(active === i)));
        panel.replaceChildren();
        if (active === 0) {
          const summary = box('Kanal özeti');
          const grid = el('div', 'kp-pair');
          const rows = [['Kanal açılış tarihi', st.createdAt && day(st.createdAt) + ' · ' + age(st.createdAt)],
            ['Kanal ülkesi', facts(st)[7][1]], ['Dil', st.language || videos.find(v => v.language)?.language],
            ['Kategori', tags()[0]],
            ...facts(st).slice(4, 6)];
          for (const [label, value] of rows) {
            if (!value) continue;
            const row = el('div'); row.append(el('small', '', label), el('b', '', value)); grid.append(row);
          }
          summary.append(grid); panel.append(summary);
        } else if (active === 1) {
          const pair = el('div', 'kp-pair');
          for (const [label, list] of [['Etiketler', tags()], ['Anahtar kelimeler', st.keywords || []]]) {
            const items = Array.isArray(list) ? list : [];
            const section = box(label, items.join(', '));
            for (const t of items) section.append(el('span', 'kp-tag', t));
            if (!items.length) section.append('Bilgi yok');
            pair.append(section);
          }
          const geo = box('Coğrafi dağılım · 28 günlük izlenme payı');
          if (!data.report?.countries?.length) geo.append('İzleyici dağılımı mevcut değil.');
          else for (const c of data.report.countries) {
            const row = el('div', 'kp-country');
            const bar = el('progress'); bar.max = 100; bar.value = parseFloat(c.percentage) || 0;
            row.append(COUNTRY?.of(c.code) || c.code, el('b', '', '%' + bar.value.toLocaleString('tr-TR')), bar); geo.append(row);
          }
          panel.append(pair, geo);
        } else {
          const grid = el('div', 'kp-videos');
          const sorted = [...videos].sort((a, b) => (b.views || 0) - (a.views || 0));
          grid.append(...sorted.map(video));
          panel.append(el('h3', '', videos.length ? 'Son ' + videos.length + ' video · En çok izlenenler' : 'Video bulunamadı'), grid);
        }
      }
      ['Genel Bakış', 'Etiket ve Coğrafyalar', 'Videolar · ' + videos.length].forEach((label, i) => {
        nav.append(button(label, () => { active = i; showPanel(); }, [I.doc, I.spark, I.vid][i]));
      });
      draw();
      try { data = await post('/api/kanal/profil', { id: st.id }); } catch { failed = true; }
      loading = false;
      if (body.isConnected) draw();
    }
    // Benzer kanallar: tam kartlar, hazır filtreler ve sıralama
    const FILTERS = [
      ['all', 'En benzer', () => true, 'similarity_desc'],
      ['new', 'Taze nişler', (c) => c.createdAt && Date.now() - c.createdAt < 365 * 86400000, 'young'],
      ['subs', 'Çok aboneliler', c => c.subscribers >= 100000, 'subs'],
      ['big', 'Yüksek izlenme', (c) => (c.views || 0) >= 1000000, 'views'],
      ['viral', 'Yükselenler', (c) => (c.outlier || 0) >= 3, 'outlier'],
      ['small', 'Küçük kanallar', (c) => c.subscribers !== null && c.subscribers < 10000],
    ];
    const SORTS = [
      ['similarity_desc', 'Benzerlik (azalan)', (a, b) => a.rank - b.rank],
      ['reach', 'Abone başına izlenme (azalan)', (a, b) => (b.reach ?? -1) - (a.reach ?? -1)],
      ['outlier', 'Çıkış oranı (azalan)', (a, b) => (b.outlier || 0) - (a.outlier || 0)],
      ['subs', 'Abone (azalan)', (a, b) => (b.subscribers || 0) - (a.subscribers || 0)],
      ['views', 'İzlenme (azalan)', (a, b) => (b.views || 0) - (a.views || 0)],
      ['young', 'En yeni kanal', (a, b) => (b.createdAt || 0) - (a.createdAt || 0)],
    ];
    const params = new URLSearchParams(discovery ? location.search : '');
    const simState = {
      filter: FILTERS.find(f => f[0] === params.get('preset'))?.[0] || 'all',
      sort: SORTS.find(f => f[0] === params.get('sort_by'))?.[0] || 'similarity_desc',
      type: ['1', '2'].includes(params.get('type')) ? params.get('type') : '',
      lang: params.get('lang') || '',
    };
    async function similar(e, again) {
      const b = openModal('Benzer Kanallar'); modal.classList.add('wide');
      b.append(el('p', 'muted small', 'Benzer kanallar aranıyor… (ilk aramada birkaç saniye sürebilir)'));
      let j;
      try { j = await post(`/api/kanal/${CH}/benzer`, again ? { yenile: 1 } : {}); } catch (err) { b.replaceChildren(el('p', 'kn-i-err', err.message)); return; }
      showMatches(b, j, () => similar(null, true));
    }
    function showMatches(b, j, retry) {
      const bar = el('div', 'kn-i-fbar');
      const chips = el('div', 'kn-i-chips'); chips.append(el('span', 'kn-i-lab', 'Hazır filtreler'));
      const sel = el('select', 'kn-i-sel'); sel.setAttribute('aria-label', 'Sıralama');
      SORTS.forEach(([k, t]) => { const o = el('option', '', t); o.value = k; o.selected = k === simState.sort; sel.append(o); });
      const again2 = el('button', 'btn ghost', 'Yeniden ara'); again2.type = 'button'; again2.addEventListener('click', retry);
      const right = el('div', 'kn-i-fright'); right.append(sel, again2);
      const choice = (label, items, key) => {
        const field = el('select', 'kn-i-sel');
        field.setAttribute('aria-label', label);
        field.append(new Option(label, ''));
        for (const [value, name] of items) field.append(new Option(name, value));
        field.value = simState[key];
        if (!field.value) field.selectedIndex = 0;
        simState[key] = field.value;
        field.onchange = () => { simState[key] = field.value; draw(); };
        return field;
      };
      const type = choice('İçerik tipi', [['1', 'Yatay'], ['2', 'Kısa video']], 'type');
      const languages = [...new Set(j.channels.map(c => c.language).filter(Boolean))].sort();
      const names = new Intl.DisplayNames(['tr'], { type: 'language' });
      const lang = choice('Dil', languages.map(k => [k, names.of(k) || k]), 'lang');
      const clear = el('button', 'btn ghost', 'Tümünü temizle');
      clear.type = 'button';
      clear.onclick = () => {
        simState.type = type.value = simState.lang = lang.value = '';
        simState.filter = 'all'; simState.sort = sel.value = 'similarity_desc'; draw();
      };
      const fields = el('div', 'kn-i-fright');
      fields.append(type, lang, clear);
      bar.append(fields, right);
      const note = el('p', 'muted small', j.query ? `"${j.query}" konusunda video yükleyen kanallar · ${new Date(j.at).toLocaleString('tr-TR')}` : 'Kanalın konusu çıkarılamadı.');
      const wall = el('div', 'kn-i-wall');
      const draw = () => {
        chips.querySelectorAll('button').forEach((x) => x.remove());
        const pool = j.channels.filter(c => (!simState.type || c.type === simState.type) && (!simState.lang || c.language === simState.lang));
        FILTERS.forEach(([k, t, fn, sort]) => {
          const n = pool.filter(fn).length;
          const c = el('button', k === simState.filter ? 'on' : '', `${t} ${n}`); c.type = 'button';
          c.setAttribute('aria-pressed', String(k === simState.filter));
          c.addEventListener('click', () => { simState.filter = k; simState.sort = sel.value = sort || 'similarity_desc'; draw(); }); chips.append(c);
        });
        const fn = FILTERS.find((f) => f[0] === simState.filter)[2];
        const list = pool.filter(fn).sort(SORTS.find((x) => x[0] === simState.sort)[2]);
        if (discovery && j.sourceId) {
          const url = new URL(location.href);
          const values = { sekme: 'benzer', handle: j.sourceId, sort_by: simState.sort, type: simState.type,
            lang: simState.lang, preset: simState.filter === 'all' ? '' : simState.filter };
          for (const [key, value] of Object.entries(values)) {
            if (value) url.searchParams.set(key, value); else url.searchParams.delete(key);
          }
          history.replaceState(null, '', url);
        }
        // Profil sayfasına geçerken aramadaki diğer kanalları karşılaştırma için koru.
        wall.onclick = e => {
          const link = e.target.closest('a[href^="/channels/"]');
          if (!link) return;
          const id = link.pathname.split('/').pop();
          const peers = [j.sourceCard || stats, ...j.channels].filter(c => c && c.id !== id);
          try { sessionStorage.setItem('kn-comparison', JSON.stringify({ id, peers })); } catch {}
        };
        wall.replaceChildren(...list.map((c) => simCard(c, j.hubId)));
        if (discovery && j.sourceCard) wall.prepend(simCard(j.sourceCard, j.hubId, true));
        if (!list.length) wall.append(el('p', 'muted small', j.channels.length ? 'Bu filtreye uyan kanal yok.' : 'Benzer kanal bulunamadı. Başka bir kanal dene.'));
      };
      sel.addEventListener('change', () => { simState.sort = sel.value; draw(); });
      const help = el('details', 'kn-match-help muted small');
      help.append(el('summary', '', 'Benzerlik ve filtreler nasıl hesaplanıyor?'),
        el('p', '', 'Son 12 videonun en çok izlenen dördünde üç başlık aynı şekilde başlıyorsa veya iki farklı başlık aynı sayısal kalıbı kullanıyorsa benzer seriler aranır. Ortak serilerde video süreleri yakın kanallar öne çıkar. Diğerleri başlık, etiket ve konu ortaklığına göre sıralanır. Alev simgesi abone başına toplam izlenmeyi gösterir.'),
        el('p', '', 'Ortanca süre 3 dakikayı geçiyorsa yatay, diğerleri kısa video olarak tahmin edilir. Dil, videolarda en sık bildirilen dildir. Bilgisi eksik kanallar ilgili filtre seçildiğinde gizlenir.'),
        el('p', '', 'Taze nişler son bir yılda açılan kanalları, yükselenler çıkış oranı en az 3 olanları gösterir. Abone eşiği 100 bin, izlenme eşiği 1 milyondur.'));
      b.replaceChildren(chips, bar, note, help, wall); draw();
    }
    function simCard(c, hubId, source = false) {
      const card = el('article', source ? 'kn-i-card kn-source' : 'kn-i-card');
      let vmode = 'pop';
      const paint = () => {
        const btns = el('div', 'kn-i-btns');
        if (c.added) { const g = el('a', 'kn-i-btn'); g.href = '/kanallar/' + c.added; g.dataset.tip = 'Panoya git'; g.setAttribute('aria-label', 'Panoya git'); g.append(icon(I.doc)); btns.append(g); } else {
          const add = tipBtn(I.spark, "Kanallarım'a ekle", async () => {
            add.disabled = true;
            try { const r = await post('/api/kanal/ekle', { ytId: c.id, title: c.title, thumb: c.avatar, hubId }); c.added = r.id; paint(); } catch (err) { add.disabled = false; add.dataset.tip = err.message.slice(0, 60); }
          });
          add.replaceChildren(el('span', 'kn-i-plus', '+'));
          btns.append(add);
        }
        if (discovery && !source) btns.append(tipBtn(I.shuffle, 'Bu kanalın benzerlerini bul', () => search(c.id)));
        btns.append(profileButton(c.id), goBtn(c.id));
        card.replaceChildren(...cardParts(c, btns, vmode, (k) => { vmode = k; paint(); }));
        const label = source ? 'Aranan kanal' : 'Benzerlik sırası #' + c.rank;
        const score = el('small', 'kn-score', label);
        if (c.seriesMatch) score.append(el('span', '', 'Ortak seri kalıbı'));
        card.querySelector('.kn-i-top').after(score);
      };
      paint();
      return card;
    }
    function compare(stats, others = boot.others || []) {
      const b = openModal('Karşılaştır');
      if (!others.length) { b.append(el('p', 'muted small', "Karşılaştırmak için Kanallarım'da bilgisi çekilmiş başka bir kanal olmalı. Başka bir kanalın sayfasını bir kez açman yeterli.")); return; }
      const sel = el('select', 'kn-i-sel'); sel.setAttribute('aria-label', 'Karşılaştırılacak kanal');
      others.forEach((o) => { const op = el('option', '', o.stats.title || o.title); op.value = o.id; sel.append(op); });
      const box = el('div');
      const draw = () => {
        const o = others.find((x) => String(x.id) === sel.value).stats;
        const tbl = el('table', 'kn-i-cmp'); const hr = el('tr'); hr.append(el('th'), el('th', '', stats.title), el('th', '', o.title)); tbl.append(hr);
        const A = facts(stats), B = facts(o);
        const raw = (st) => [st.subscribers, st.views, st.videoCount, st.views && st.videoCount ? st.views / st.videoCount : null, avg(st), st.outlier, st.createdAt ? -st.createdAt : null, null];
        const ra = raw(stats), rb = raw(o);
        A.forEach(([k, v], i) => {
          const tr = el('tr'); const ta = el('td', '', v), tb = el('td', '', B[i][1]);
          if (ra[i] !== null && rb[i] !== null && ra[i] !== rb[i]) (ra[i] > rb[i] ? ta : tb).className = 'win';
          tr.append(el('th', '', k), ta, tb); tbl.append(tr);
        });
        box.replaceChildren(tbl);
      };
      sel.addEventListener('change', draw); b.append(sel, box); draw();
    }

    async function refresh(q) {
      if (busy) return; busy = true; render();
      try {
        const j = await post(`/api/kanal/${CH}/bilgi`, q ? { q } : {});
        stats = j.stats; at = stats.at; needLink = false; busy = false; render();
      } catch (e) { busy = false; if (e.link) needLink = true; render(!q && e.status === 400 ? '' : e.message); }
    }
    async function search(q, cacheOnly = false, yenile = false) {
      if (busy) return;
      const box = discovery.querySelector('.kn-searchbox');
      const status = discovery.querySelector('[role=status]');
      const results = discovery.querySelector('[data-matches]');
      const saved = [...box.querySelectorAll('option[data-yt]')].find(o => o.dataset.yt === q);
      busy = true;
      box.querySelectorAll('button,input,select').forEach(x => { x.disabled = true; });
      results.replaceChildren();
      status.textContent = 'Benzer kanallar aranıyor…';
      if (!cacheOnly) {
        box.querySelector('input').value = q;
        if (box.querySelector('select')) box.querySelector('select').value = saved?.value || '';
        status.scrollIntoView({ block: 'nearest' });
      }
      try {
        const j = saved ? await post(`/api/kanal/${saved.value}/benzer`, { cacheOnly, yenile })
          : await post('/api/kanal/benzer', { q, hubId: discovery.dataset.hub, yenile });
        if (j.expired) { status.textContent = ''; return; }
        if (j.choices) {
          status.textContent = 'Hangi kanalın benzerlerini görmek istiyorsun?';
          const choices = el('div', 'kn-i-wall');
          for (const item of j.choices) {
            const button = el('button', 'kn-i-card kn-choice');
            button.type = 'button';
            if (item.thumb) {
              const img = el('img'); img.src = item.thumb; img.alt = ''; img.referrerPolicy = 'no-referrer';
              button.append(img);
            }
            button.append(el('b', '', item.title), el('small', 'muted', item.description || item.id));
            button.onclick = () => search(item.id);
            choices.append(button);
          }
          results.append(choices);
          return;
        }
        status.textContent = (cacheOnly ? 'Rastgele keşif · ' : '') + j.sourceTitle + ' · ' + j.channels.length + ' benzer kanal';
        showMatches(results, j, () => search(q, false, true));
      } catch (err) { status.textContent = err.message; }
      finally {
        busy = false;
        box.querySelectorAll('button,input,select').forEach(x => { x.disabled = false; });
      }
    }
    if (profile) {
      try {
        const saved = JSON.parse(sessionStorage.getItem('kn-comparison'));
        sessionStorage.removeItem('kn-comparison');
        if (saved?.id === stats.id && saved.peers.length) {
          boot.others = saved.peers.map(c => ({ id: c.id, stats: c }));
        }
      } catch {}
      return detail(stats, profile);
    }
    if (discovery) {
      const form = discovery.querySelector('form');
      const select = discovery.querySelector('select');
      const options = [...discovery.querySelectorAll('option[data-yt]')];
      const pick = list => list[Math.floor(Math.random() * list.length)];
      form.addEventListener('submit', e => { e.preventDefault(); search(form.elements.q.value.trim()); });
      select?.addEventListener('change', () => {
        if (select.value) search(select.selectedOptions[0].dataset.yt);
        else form.reset();
      });
      discovery.querySelector('[data-random]').addEventListener('click', () => {
        const seeds = options.map(o => o.dataset.yt);
        if (seeds.length < 2) seeds.push('@TEDEd', '@Kurzgesagt', '@veritasium', '@NatGeo', '@barisozcan');
        search(pick(seeds.filter(q => q !== form.elements.q.value)));
      });
      const cached = options.filter(o => o.dataset.cache === '1');
      if (params.get('handle')) search(params.get('handle'));
      else if (cached.length) search(pick(cached).dataset.yt, true);
      return;
    }
    render();
    if (stats && new URLSearchParams(location.search).get('profil') === 'gelir') {
      return location.replace('/channels/' + stats.id);
    }
    if (!stats || Date.now() - at > 6 * 3600 * 1000) refresh();
  }
  const STEP = [['script', 'Senaryo'], ['voice', 'Ses'], ['thumbnail', 'Kapak'], ['seo', 'SEO']];
  const whenText = (ms) => new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'long', weekday: 'short', hour: '2-digit', minute: '2-digit' });
  let slimOpen = false;

  function nextStep(t) { const n = STEP.find(([k]) => !t.done[k]); return n ? n[0] : null; }
  function cardSub(t) {
    if (t.stage === 'ideas') return t.done.script ? 'Başlık fikri · senaryo taslağı var' : 'Başlık fikri';
    if (!t.done.script) return 'Henüz senaryo yok';
    const words = t.script.trim().split(/\s+/).length;
    return `${fmt(words)} kelime · ~${Math.max(1, Math.round(words / 150))} dk`;
  }

  // videoHatti durumu: kartın üstünde küçük rozet (yerel oturum işi yaparken ya da soru sorduğunda)
  const HAT = boot.hat || { steps: {}, states: {} };
  function hatChip(t) {
    const h = t.hat; if (!h || !h.durum) return null;
    const step = HAT.steps[h.adim] || '';
    const label = h.durum === 'soru' && h.cevap ? 'Cevaplandı, sırada' : HAT.states[h.durum] || h.durum;
    const c = el('p', 'kn-hat ' + h.durum, `${h.durum === 'soru' ? '❓' : h.durum === 'hata' ? '⚠' : h.durum === 'bitti' ? '✓' : '⚙'} ${step ? step + ' · ' : ''}${label}`);
    c.title = [h.durum === 'calisiyor' && h.sahip ? 'Oturum: ' + h.sahip : '', h.mesaj, h.soru && !h.cevap ? 'Soru: ' + h.soru.metin : ''].filter(Boolean).join(' · ') || 'videoHatti';
    return c;
  }

  function renderCard(t, color) {
    const c = el('article', 'kn-card'); c.draggable = true; c.tabIndex = 0; c.dataset.id = t.id; c.style.setProperty('--c', color);
    c.append(el('h3', '', t.title), el('p', 'kn-card-sub', cardSub(t)));
    if (t.publish.at) c.append(el('p', 'kn-card-when', '🗓 ' + whenText(t.publish.at)));
    const hat = hatChip(t); if (hat) c.append(hat);
    const steps = el('div', 'kn-steps'); const nx = nextStep(t);
    for (const [k, n] of STEP) steps.append(el('span', t.done[k] ? 'ok' : k === nx ? 'next' : '', n));
    if (t.stage === 'ideas') steps.hidden = true;
    const bar = el('div', 'kn-card-bar');
    const edit = el('button', 'kn-mini', 'Düzenle'); edit.type = 'button'; edit.addEventListener('click', () => openEditor(t.id));
    const menu = el('div', 'kn-menu'); const more = el('button', 'kn-mini', '⋯'); more.type = 'button'; more.setAttribute('aria-label', 'Diğer işlemler');
    more.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(menu, t); });
    menu.append(more); bar.append(edit, menu);
    c.append(steps, bar);
    c.addEventListener('dblclick', () => openEditor(t.id));
    c.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === c) openEditor(t.id); });
    c.addEventListener('dragstart', (e) => { c.classList.add('dragging'); e.dataTransfer.setData('text/plain', String(t.id)); e.dataTransfer.effectAllowed = 'move'; });
    c.addEventListener('dragend', () => c.classList.remove('dragging'));
    return c;
  }

  function toggleMenu(menu, t) {
    const open = menu.querySelector('.kn-menu-list');
    document.querySelectorAll('.kn-menu-list').forEach((m) => m.remove());
    if (open) return;
    const list = el('div', 'kn-menu-list');
    const item = (label, fn, cls) => { const b = el('button', cls || '', label); b.type = 'button'; b.addEventListener('click', () => { list.remove(); fn(); }); list.append(b); };
    for (const s of STAGES) if (s.id !== t.stage) item(`→ ${s.name} sütununa taşı`, () => move(t.id, s.id, null));
    list.append(el('hr'));
    item('Kopyasını oluştur', async () => { try { const j = await post(`/api/kanal/kart/${t.id}/kopyala`); tasks.push(j.task); render(); } catch (e) { alert(e.message); } });
    item('Sil', async () => {
      if (!confirm(`"${t.title}" kartı silinsin mi? Bu geri alınamaz.`)) return;
      try { await post(`/api/kanal/kart/${t.id}/sil`); tasks = tasks.filter((x) => x.id !== t.id); audioDel(t.id); render(); } catch (e) { alert(e.message); }
    }, 'del');
    menu.append(list);
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('.kn-menu')) document.querySelectorAll('.kn-menu-list').forEach((m) => m.remove()); });

  function render() {
    cols.replaceChildren(...STAGES.map((s) => {
      const list = tasks.filter((t) => t.stage === s.id).sort((a, b) => a.sort - b.sort || a.id - b.id);
      const col = el('section', 'kn-col'); col.style.setProperty('--c', s.color); col.dataset.stage = s.id;
      if (s.id === 'published' && !slimOpen) {
        col.classList.add('slim');
        const sl = el('button', 'kn-slim'); sl.type = 'button'; sl.setAttribute('aria-label', `${s.name} sütununu aç (${list.length})`);
        sl.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>';
        sl.append(el('b', '', s.name), el('span', '', String(list.length)));
        sl.addEventListener('click', () => { slimOpen = true; render(); });
        col.append(sl);
      }
      const h = el('div', 'kn-col-h'); h.append(el('i'), el('b', '', s.name), el('span', '', String(list.length)));
      const plus = el('button', '', '+'); plus.type = 'button'; plus.setAttribute('aria-label', `${s.name} sütununa kart ekle`);
      plus.addEventListener('click', () => newCard(col, s.id));
      if (s.id === 'published') { const x = el('button', '', '‹'); x.type = 'button'; x.title = 'Daralt'; x.addEventListener('click', () => { slimOpen = false; render(); }); h.append(x); }
      h.append(plus);
      const body = el('div', 'kn-list');
      if (list.length) body.append(...list.map((t) => renderCard(t, s.color)));
      else body.append(el('p', 'kn-empty-col', 'Bir kartı buraya sürükle ya da "+ Kart ekle"ye bas'));
      const add = el('button', 'kn-addbtn', '+ Kart ekle'); add.type = 'button'; add.addEventListener('click', () => newCard(col, s.id));
      col.append(h);
      if (s.id === 'ideas') {
        const bulk = el('button', 'kn-addbtn kn-bulkbtn', '☰ Toplu ekle · Üret'); bulk.type = 'button';
        bulk.addEventListener('click', () => titles.open());
        col.append(bulk);
      }
      col.append(body, add);
      // Sürükle-bırak
      col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('drop'); });
      col.addEventListener('dragleave', (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove('drop'); });
      col.addEventListener('drop', (e) => {
        e.preventDefault(); col.classList.remove('drop');
        const id = Number(e.dataTransfer.getData('text/plain')); if (!id) return;
        const after = [...body.querySelectorAll('.kn-card:not(.dragging)')].filter((c) => { const r = c.getBoundingClientRect(); return e.clientY > r.top + r.height / 2; });
        move(id, s.id, after.length);
      });
      return col;
    }));
  }

  async function move(id, stage, index) {
    const t = tasks.find((x) => x.id === id); if (!t) return;
    // Önce ekranda taşı, sonra sunucuya yaz
    const same = tasks.filter((x) => x.stage === stage && x.id !== id).sort((a, b) => a.sort - b.sort || a.id - b.id);
    const at = index === null || index === undefined ? same.length : Math.min(index, same.length);
    same.splice(at, 0, t); t.stage = stage; same.forEach((x, i) => { x.sort = i + 1; });
    render();
    try { const j = await post(`/api/kanal/kart/${id}/tasi`, { stage, index: at }); Object.assign(t, j.task); render(); } catch (e) { alert(e.message); reload(); }
  }
  async function reload() { try { tasks = (await (await api(`/api/kanal/${CH}/kartlar`)).json()).tasks; render(); } catch { /* yoksay */ } }

  function newCard(col, stage) {
    if (col.querySelector('.kn-newcard')) { col.querySelector('.kn-newcard input').focus(); return; }
    const f = el('form', 'kn-newcard'); const inp = el('input'); inp.maxLength = 100; inp.placeholder = 'Video başlığı'; inp.required = true;
    const row = el('div'); const ok = el('button', 'btn sm', 'Ekle'); const no = el('button', 'btn ghost sm', 'Vazgeç'); no.type = 'button';
    row.append(ok, no); f.append(inp, row);
    no.addEventListener('click', () => f.remove());
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); ok.disabled = true;
      try { const j = await post(`/api/kanal/${CH}/kart`, { title: inp.value, stage }); tasks.push(j.task); render(); } catch (er) { alert(er.message); ok.disabled = false; }
    });
    col.querySelector('.kn-list').prepend(f); inp.focus();
  }

  // ---------- Başlıklar: toplu ekleme ve claude.ai ile üretme ----------
  const titles = (() => {
    const dlg = document.querySelector('[data-kn-titles]');
    const q = (x) => dlg.querySelector(x);
    const text = q('[data-kn-ti-text]'); const sum = q('[data-kn-ti-sum]'); const addBtn = q('[data-kn-ti-add]');
    const skip = q('[data-kn-ti-skip]'); const skipList = q('[data-kn-ti-skiplist]'); const err = q('[data-kn-ti-err]');
    const LS = 'kn-ti-opts-' + CH;
    let timer = 0; let seq = 0; let last = null;
    function tab(name) {
      dlg.querySelectorAll('[data-kn-ti-tab]').forEach((b) => { const on = b.dataset.knTiTab === name; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      dlg.querySelectorAll('[data-kn-ti-pane]').forEach((p) => { p.hidden = p.dataset.knTiPane !== name; });
    }
    function paint(r) {
      last = r;
      if (!r) { sum.textContent = ''; skip.hidden = true; addBtn.disabled = true; addBtn.textContent = 'Başlıklar sütununa ekle'; return; }
      const parts = [`${r.yeni.length} yeni başlık`];
      if (r.var.length) parts.push(`${r.var.length} zaten var`);
      if (r.uzun.length) parts.push(`${r.uzun.length} çok uzun (100 karakter sınırı)`);
      if (r.fazla) parts.push(`${r.fazla} sınır aşımı (tek seferde en fazla 200)`);
      sum.textContent = parts.join(' · ');
      const rows = [...r.var.map((t) => ['Zaten var', t]), ...r.uzun.map((t) => ['Çok uzun', t])];
      skipList.replaceChildren(...rows.slice(0, 100).map(([k, t]) => { const li = el('li'); li.append(el('b', '', k + ': '), document.createTextNode(t)); return li; }));
      skip.hidden = !rows.length;
      addBtn.disabled = !r.yeni.length;
      addBtn.textContent = r.yeni.length ? `${r.yeni.length} başlığı ekle` : 'Başlıklar sütununa ekle';
    }
    async function preview() {
      const my = ++seq; show(err, '');
      if (!text.value.trim()) { paint(null); return; }
      sum.textContent = 'Kontrol ediliyor…';
      try { const r = await post(`/api/kanal/${CH}/basliklar`, { text: text.value, dene: true }); if (my === seq) paint(r); } catch (e) { if (my === seq) { paint(null); show(err, e.message); } }
    }
    text.addEventListener('input', () => { clearTimeout(timer); addBtn.disabled = true; timer = setTimeout(preview, 350); });
    q('[data-kn-ti-paste]').addEventListener('click', async (e) => {
      let t = '';
      try { t = await navigator.clipboard.readText(); } catch { text.focus(); show(err, 'Panoya erişilemedi. Başlıkları kutuya elle yapıştır (Ctrl+V).'); return; }
      if (!t.trim()) { show(err, 'Pano boş.'); return; }
      text.value = text.value.trim() ? text.value.replace(/\s*$/, '\n') + t : t;
      flash(e.currentTarget, 'Yapıştırıldı ✓'); preview();
    });
    addBtn.addEventListener('click', async () => {
      if (!last || !last.yeni.length) return;
      addBtn.disabled = true; show(err, '');
      try {
        const r = await post(`/api/kanal/${CH}/basliklar`, { text: text.value });
        tasks.push(...r.tasks); render();
        text.value = ''; paint(null);
        sum.textContent = `${r.tasks.length} başlık Başlıklar sütununa eklendi.` + (r.var.length ? ` ${r.var.length} tanesi zaten vardı.` : '');
      } catch (e) { show(err, e.message); addBtn.disabled = false; }
    });
    // Üret: seçenekler bu tarayıcıda hatırlanır
    const opts = [...dlg.querySelectorAll('[data-kn-ti-o]')];
    try { const saved = JSON.parse(localStorage.getItem(LS) || '{}'); for (const i of opts) if (saved[i.dataset.knTiO] && i.tagName === 'SELECT') i.value = saved[i.dataset.knTiO]; } catch { /* yoksay */ }
    q('[data-kn-ti-o="lang"]').value = boot.production.lang;
    // Trend formatlar sayfasında seçilen formatlar (aynı tarayıcıda localStorage'da)
    const TREND_DEFAULT = ['nis', 'mined-over-num', 'stop-ing', 'mined-what-happens', 'i-tried'];
    const trendRefs = () => { try { const v = JSON.parse(localStorage.getItem('kn-trend-ref')); return Array.isArray(v) ? v : TREND_DEFAULT; } catch { return TREND_DEFAULT; } };
    const paintTrend = () => { const n = trendRefs().length; q('[data-kn-ti-trend]').textContent = n ? `${n} format seçili` : 'yok'; };
    q('[data-kn-ti-prompt]').addEventListener('click', async (e) => {
      const btn = e.currentTarget; const box = q('[data-kn-ti-perr]'); show(box, '');
      const o = Object.fromEntries(opts.map((i) => [i.dataset.knTiO, i.value]));
      o.formats = trendRefs();
      try { localStorage.setItem(LS, JSON.stringify({ count: o.count, lang: o.lang })); } catch { /* yoksay */ }
      try {
        const j = await post(`/api/kanal/${CH}/baslik-istem`, o);
        if (await copyText(j.prompt)) flash(btn, 'Kopyalandı ✓'); else show(box, 'Panoya kopyalanamadı. Tarayıcının pano iznini kontrol et.');
      } catch (er) { show(box, er.message); }
    });
    dlg.querySelectorAll('[data-kn-ti-tab]').forEach((b) => b.addEventListener('click', () => tab(b.dataset.knTiTab)));
    q('[data-kn-ti-close]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    return {
      open(which) {
        show(err, ''); paintTrend(); if (which) tab(which);
        if (!dlg.open) dlg.showModal(); (q('[data-kn-ti-pane="ekle"]').hidden ? q('[data-kn-ti-o="topic"]') : text).focus();
      },
    };
  })();
  // Trend formatlar sayfasından "Panoya dön, başlık üret" ile gelindiyse Başlık üret sekmesi açılır
  if (location.hash.startsWith('#yeni-video')) {
    const input = document.querySelector('[data-kn-ti-text]');
    input.value = new URLSearchParams(location.hash.split('?')[1] || '').get('title') || '';
    titles.open('ekle');
    input.dispatchEvent(new Event('input'));
    history.replaceState(null, '', location.pathname);
  }
  if (location.hash === '#basliklar') { history.replaceState(null, '', location.pathname + location.search); titles.open('uret'); }

  render();

  // =====================================================================
  // Ses dosyaları: yalnızca bu tarayıcıda (IndexedDB) saklanır
  // =====================================================================
  const idb = new Promise((ok, no) => {
    if (!window.indexedDB) return no(new Error('Tarayıcı yerel depolamayı desteklemiyor.'));
    const r = indexedDB.open('ytconsole-kanal', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('audio');
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const store = async (mode, fn) => { const d = await idb; return new Promise((ok, no) => { const tx = d.transaction('audio', mode); const r = fn(tx.objectStore('audio')); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => no(tx.error); }); };
  const audioGet = (id) => store('readonly', (s) => s.get(id)).catch(() => null);
  const audioPut = (id, blob) => store('readwrite', (s) => s.put(blob, id));
  const audioDel = (id) => store('readwrite', (s) => s.delete(id)).catch(() => null);

  // =====================================================================
  // Kart düzenleme penceresi
  // =====================================================================
  const ed = document.querySelector('[data-kn-editor]');
  const $ = (s) => ed.querySelector(s);
  const $$ = (s) => [...ed.querySelectorAll(s)];
  const f = (name) => $(`[data-kn-f="${name}"]`);
  let cur = null;      // düzenlenen kart
  let dirty = false;
  let saving = null;
  let saveTimer = null;
  let audioUrl = null;
  const saved = $('[data-kn-saved]');
  const errBox = (k) => $(`[data-kn-err="${k}"]`);

  function setState(kind, text) { saved.className = 'kn-saved' + (kind ? ' ' + kind : ''); saved.textContent = text; }
  function markDirty() { dirty = true; setState('dirty', 'Kaydedilmedi'); clearTimeout(saveTimer); saveTimer = setTimeout(save, 1200); refresh(); }

  function collect() {
    return {
      title: f('title').value,
      script: f('script').value,
      scriptTr: f('scriptTr').value,
      scriptLang: cur.scriptLang,
      seo: { description: f('description').value, hashtags: chips.hashtags, tags: chips.tags },
      voice: { ...cur.voice },
      publish: { ...cur.publish, videoUrl: f('videoUrl').value.trim() },
    };
  }
  async function save() {
    clearTimeout(saveTimer);
    if (!cur || !dirty) return saving;
    if (saving) await saving;
    if (!dirty) return null;
    dirty = false;
    setState('', 'Kaydediliyor…');
    const id = cur.id;
    saving = (async () => {
      try {
        const body = collect();
        if (!body.title.trim()) throw new Error('Başlık boş olamaz.');
        const j = await post(`/api/kanal/kart/${id}`, body);
        put(j.task);
        if (cur && cur.id === id && !dirty) { cur.voice = j.task.voice; cur.publish = j.task.publish; cur.done = j.task.done; refresh(); }
        if (!dirty) setState('', 'Kaydedildi');
      } catch (e) { dirty = true; setState('err', e.message); }
      finally { saving = null; }
    })();
    return saving;
  }
  function put(t) { const i = tasks.findIndex((x) => x.id === t.id); if (i >= 0) tasks[i] = t; else tasks.push(t); render(); }

  // ---------- Sekmeler ----------
  const tabs = $$('[data-kn-tab]');
  function openTab(name) {
    for (const b of tabs) b.setAttribute('aria-selected', String(b.dataset.knTab === name));
    for (const p of $$('[data-kn-pane]')) p.hidden = p.dataset.knPane !== name;
    if (name === 'seo') preview();
    if (name === 'publish') { readiness(); calendar(); }
    if (name === 'voice' && cur) syncVoiceText();
    if (name === 'final' && cur) finalUi();
  }
  tabs.forEach((b) => b.addEventListener('click', () => openTab(b.dataset.knTab)));

  // Kartın anlık "bitti" durumu (kaydetmeden önce de doğru görünsün)
  function liveDone() {
    const desc = f('description').value.trim();
    return {
      script: !!f('script').value.trim(),
      voice: !!(cur.voice.ready || cur.voice.audioUrl),
      thumbnail: !!(cur.hasThumb || cur.thumbUrl),
      seo: !!(f('title').value.trim() && desc),
      publish: cur.stage === 'published' || !!cur.publish.at,
    };
  }
  const NAMES = { script: 'Senaryo', voice: 'Ses', thumbnail: 'Thumbnail', seo: 'SEO', publish: 'Yayın' };
  function refresh() {
    if (!cur) return;
    const d = liveDone();
    d.final = !!(cur.hat && cur.hat.adim === 'final' && cur.hat.durum === 'bitti');
    tabs.forEach((b) => b.classList.toggle('ok', !!d[b.dataset.knTab]));
    delete d.final;
    const n = Object.values(d).filter(Boolean).length;
    const next = Object.keys(NAMES).find((k) => !d[k]);
    const p = $('[data-kn-progress]'); p.replaceChildren(el('b', '', `${n}/5 bitti`), document.createTextNode(next ? ` · Sıradaki: ${NAMES[next]}` : ' · Hepsi tamam'));
    $('[data-kn-ed-note]').textContent = cur.stage === 'published' ? '● Yayında' : next ? `● Sıradaki adım: ${NAMES[next]}` : '● Yayına hazır';
    const words = f('script').value.trim() ? f('script').value.trim().split(/\s+/).length : 0;
    $('[data-kn-script-count]').textContent = words ? `${fmt(words)} kelime · ~${Math.max(1, Math.round(words / 150))} dk` : '';
    const trWords = f('scriptTr').value.trim() ? f('scriptTr').value.trim().split(/\s+/).length : 0;
    $('[data-kn-tr-count]').textContent = trWords ? `${fmt(trWords)} kelime` : '';
  }

  async function openEditor(id) {
    if (cur) await save();
    const t = tasks.find((x) => x.id === id); if (!t) return;
    cur = JSON.parse(JSON.stringify(t));
    dirty = false;
    f('title').value = cur.title;
    f('script').value = cur.script;
    f('scriptTr').value = cur.scriptTr || '';
    cur.scriptLang = cur.scriptLang || 'en';
    trReset(); trLangUi();
    f('description').value = cur.seo.description;
    f('videoUrl').value = cur.publish.videoUrl || '';
    chips.hashtags = [...cur.seo.hashtags]; chips.tags = [...cur.seo.tags];
    renderChips();
    $$('[data-kn-err]').forEach((b) => show(b, ''));
    $$('.kn-manual').forEach((m) => { m.hidden = true; m.value = ''; });
    setState('', 'Kaydedildi');
    loadVoiceUi(); loadAudio(); thumbUi(); renderHat();
    calMonth = cur.publish.at ? new Date(cur.publish.at) : new Date(); calMonth.setDate(1);
    if (cur.publish.at) { const d = new Date(cur.publish.at); $('[data-kn-time]').value = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
    const first = { ideas: 'script', script: 'script', voice: 'voice', thumbnail: 'thumbnail', seo: 'seo' }[cur.stage] || (cur.stage === 'editing' || cur.stage === 'published' ? 'publish' : 'script');
    refresh();
    openTab(first);
    if (!ed.open) ed.showModal();
  }
  async function closeEditor() { await save(); if (dirty && !confirm('Son değişiklikler kaydedilemedi. Yine de kapatılsın mı?')) return; ed.close(); }
  $('[data-kn-close]').addEventListener('click', closeEditor);
  ed.addEventListener('cancel', (e) => { e.preventDefault(); closeEditor(); });
  ed.addEventListener('close', () => { if (location.hash) history.replaceState(null, '', location.pathname); cur = null; if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; } });
  $('[data-kn-save]').addEventListener('click', () => { dirty = true; save(); });
  window.addEventListener('beforeunload', (e) => { if (dirty) { save(); e.preventDefault(); } });

  for (const name of ['title', 'script', 'scriptTr', 'description', 'videoUrl']) f(name).addEventListener('input', () => { if (name === 'description') preview(); markDirty(); });
  f('title').addEventListener('input', () => { if (!$('[data-kn-pane="seo"]').hidden) preview(); });

  // ---------- Claude: komut kopyala, cevabı yapıştır ----------
  const opt = () => Object.fromEntries($$('[data-kn-o]').map((i) => [i.dataset.knO, i.value]));
  $$('[data-kn-prompt]').forEach((btn) => btn.addEventListener('click', async () => {
    const kind = btn.dataset.knPrompt; const box = errBox(kind === 'thumb' ? 'thumbnail' : kind);
    show(box, '');
    try {
      await save();
      const j = await post('/api/kanal/komut', { kind, tid: cur.id, options: opt() });
      if (await copyText(j.prompt)) flash(btn, 'Kopyalandı ✓');
      else show(box, 'Panoya kopyalanamadı. Tarayıcının pano iznini kontrol et.');
    } catch (e) { show(box, e.message); }
  }));
  $$('[data-kn-paste]').forEach((btn) => btn.addEventListener('click', async () => {
    const kind = btn.dataset.knPaste; const box = errBox(kind); const manual = $(`[data-kn-manual="${kind}"]`);
    show(box, '');
    let text = manual.hidden ? '' : manual.value;
    if (!text) {
      try { text = await navigator.clipboard.readText(); } catch { manual.hidden = false; manual.focus(); show(box, 'Panoya erişilemedi. Cevabı aşağıdaki kutuya yapıştırıp tekrar bas.'); return; }
    }
    if (!text.trim()) { show(box, "Pano boş. Önce Claude'un cevabını kopyala."); return; }
    try {
      const j = await post('/api/kanal/cevap', { kind, text });
      if (j.script !== undefined) {
        if (f('script').value.trim() && !confirm('Mevcut senaryonun yerine yapıştırılan senaryo yazılsın mı?')) return;
        f('script').value = j.script;
      }
      if (j.seo) {
        f('description').value = j.seo.description || f('description').value;
        if (j.seo.hashtags.length) chips.hashtags = j.seo.hashtags;
        if (j.seo.tags.length) chips.tags = j.seo.tags;
        renderChips(); preview();
      }
      manual.hidden = true; manual.value = '';
      flash(btn, j.seo && j.script !== undefined ? 'Senaryo + SEO doldu ✓' : 'Doldu ✓');
      markDirty(); await save();
    } catch (e) { show(box, e.message); }
  }));

  // ---------- Senaryo çevirisi: Türkçe alan <-> senaryonun dili ----------
  // API anahtarı varsa sunucu doğrudan çevirir; yoksa komut kopyalanır, claude.ai'deki çeviri geri yapıştırılır.
  const slang = $('[data-kn-slang]');
  const trGo = $('[data-kn-tr-go]'); const trGet = $('[data-kn-tr-get]'); const trPaste = $('[data-kn-tr-paste]');
  const trHint = $('[data-kn-tr-hint]'); const trManual = $('[data-kn-tr-manual]'); const trBox = errBox('tr');
  let trYon = null;   // yapıştırılmayı bekleyen çevirinin yönü: 'hedef' (senaryoya) ya da 'tr' (Türkçe alana)
  const langName = () => slang.selectedOptions[0] ? slang.selectedOptions[0].textContent : '';
  function trReset() {
    trYon = null; trPaste.hidden = true; trManual.hidden = true; trManual.value = ''; show(trBox, '');
    trHint.textContent = '';
  }
  function trLangUi() {
    slang.value = cur.scriptLang;
    const tr = cur.scriptLang === 'tr';
    trGo.textContent = `Türkçeden çevir → ${langName()}`; delete trGo.dataset.label; clearTimeout(trGo._t);
    trGo.disabled = tr; trGet.hidden = tr;
    if (tr) trHint.textContent = 'Senaryo Türkçe; çeviriye gerek yok. Başka dilde yazıyorsan senaryonun dilini değiştir.';
    else if (!trYon) trHint.textContent = '';
  }
  slang.addEventListener('change', () => { cur.scriptLang = slang.value; trReset(); trLangUi(); markDirty(); });

  function trApply(yon, text) {
    const field = f(yon === 'tr' ? 'scriptTr' : 'script');
    field.value = text;
    trReset(); trLangUi();
    markDirty(); save();
    return yon === 'tr' ? 'Türkçe alana yazıldı ✓' : 'Senaryoya yazıldı ✓';
  }
  async function trRun(yon, btn) {
    show(trBox, '');
    const text = f(yon === 'tr' ? 'script' : 'scriptTr').value.trim();
    if (!text) { show(trBox, yon === 'tr' ? 'Senaryo boş.' : 'Türkçe alan boş. Önce Türkçe metni yaz.'); return; }
    if (yon === 'tr' && f('scriptTr').value.trim() && !confirm('Türkçe alandaki metnin yerine senaryonun çevirisi yazılsın mı?')) return;
    const old = btn.textContent; btn.disabled = true; btn.textContent = 'Çevriliyor…';
    const body = { tid: cur.id, yon, lang: cur.scriptLang, text };
    let j;
    try {
      await save();
      try { j = await post('/api/kanal/ceviri', body); } catch (e) {
        // Doğrudan çeviri olmadıysa claude.ai yoluna düş
        if (e.status === 400 || e.status === 403 || e.status === 404) throw e;
        show(trBox, e.message + ' Komut panoya kopyalandı; claude.ai ile çevirebilirsin.');
        j = await post('/api/kanal/ceviri', { ...body, manual: true });
      }
    } catch (e) { show(trBox, e.message); return; } finally { btn.disabled = cur && cur.scriptLang === 'tr' && btn === trGo; btn.textContent = old; }
    if (j.text) { flash(btn, trApply(yon, j.text)); return; }
    trYon = yon;
    trPaste.hidden = false; clearTimeout(trPaste._t); delete trPaste.dataset.label;
    trPaste.textContent = yon === 'tr' ? 'Türkçeyi yapıştır' : 'Çeviriyi yapıştır';
    const ok = await copyText(j.prompt);
    trHint.replaceChildren(document.createTextNode(ok ? 'Çeviri komutu kopyalandı. ' : 'Panoya kopyalanamadı. '),
      Object.assign(el('a', 'kn-link', "claude.ai'yi aç ↗"), { href: 'https://claude.ai/new', target: '_blank', rel: 'noopener' }),
      document.createTextNode(", komutu yapıştır, çeviriyi kopyala ve yukarıdaki turuncu düğmeye bas."));
    if (ok) flash(btn, 'Komut kopyalandı ✓');
  }
  trGo.addEventListener('click', () => trRun('hedef', trGo));
  trGet.addEventListener('click', () => trRun('tr', trGet));
  trPaste.addEventListener('click', async () => {
    show(trBox, '');
    let text = trManual.hidden ? '' : trManual.value;
    if (!text) {
      try { text = await navigator.clipboard.readText(); } catch { trManual.hidden = false; trManual.focus(); show(trBox, 'Panoya erişilemedi. Çeviriyi aşağıdaki kutuya yapıştırıp tekrar bas.'); return; }
    }
    text = text.replace(/\r/g, '').trim().replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '').trim();
    if (!text) { show(trBox, "Pano boş. Önce Claude'un çevirisini kopyala."); return; }
    if (trYon === 'tr' ? text === f('script').value.trim() : text === f('scriptTr').value.trim()) { show(trBox, 'Panodaki metin çeviri değil, kaynak metnin kendisi. Claude\'un cevabını kopyala.'); return; }
    const yon = trYon || 'hedef';
    flash(trPaste, trApply(yon, text));
  });

  // ---------- SEO: etiket kutuları ve önizleme ----------
  const chips = { hashtags: [], tags: [] };
  const tagLen = () => chips.tags.join(',').length;
  function renderChips() {
    for (const k of ['hashtags', 'tags']) {
      $(`[data-kn-chips="${k}"]`).replaceChildren(...chips[k].map((v, i) => {
        const s = el('span', '', v); const x = el('button', '', '×'); x.type = 'button'; x.setAttribute('aria-label', `${v} kaldır`);
        x.addEventListener('click', () => { chips[k].splice(i, 1); renderChips(); markDirty(); }); s.append(x); return s;
      }));
    }
    $('[data-kn-hash-count]').textContent = String(chips.hashtags.length);
    $('[data-kn-tag-count]').textContent = `${fmt(tagLen())} / 500`;
    preview();
  }
  $$('[data-kn-chipin]').forEach((inp) => {
    const k = inp.dataset.knChipin;
    const addAll = () => {
      const parts = inp.value.split(k === 'hashtags' ? /[\s,]+/ : ',').map((s) => s.trim()).filter(Boolean);
      for (let p of parts) {
        if (k === 'hashtags') { p = '#' + p.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, ''); if (p === '#' || chips.hashtags.length >= 15) continue; }
        if (chips[k].some((x) => x.toLocaleLowerCase('tr-TR') === p.toLocaleLowerCase('tr-TR'))) continue;
        if (k === 'tags' && tagLen() + p.length + 1 > 500) break;
        chips[k].push(p.slice(0, 100));
      }
      inp.value = ''; renderChips(); markDirty();
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || (e.key === ',' && k === 'tags')) { e.preventDefault(); addAll(); }
      if (e.key === 'Backspace' && !inp.value && chips[k].length) { chips[k].pop(); renderChips(); markDirty(); }
    });
    inp.addEventListener('blur', () => { if (inp.value.trim()) addAll(); });
  });
  function thumbSrc() { return cur.hasThumb ? `/api/kanal/kart/${cur.id}/kapak?v=${cur.updatedAt}` : cur.thumbUrl; }
  function preview() {
    if (!cur) return;
    const desc = f('description').value;
    $('[data-kn-desc-count]').textContent = `${fmt(desc.length)} / 5.000`;
    $('[data-kn-prev-title]').textContent = f('title').value || 'Başlık';
    $('[data-kn-prev-desc]').textContent = desc.trim() ? desc.trim().split('\n').slice(0, 3).join('\n') : 'Açıklamanın ilk satırları burada görünür.';
    const box = $('[data-kn-prev-img]'); const src = thumbSrc();
    box.classList.toggle('has', !!src);
    if (src) { const img = el('img'); img.alt = ''; img.src = src; img.referrerPolicy = 'no-referrer'; box.replaceChildren(img); }
    else box.replaceChildren(el('span', '', 'Henüz kapak yok, Thumbnail sekmesinden ekle'));
    const t = f('title').value.trim();
    const checks = [[!!t, `Başlık ${t.length}/100`], [!!desc.trim(), `Açıklama ${fmt(desc.length)}/5.000`], [chips.hashtags.length > 0, chips.hashtags.length ? `${chips.hashtags.length} hashtag` : 'Hashtag yok'], [chips.tags.length > 0, chips.tags.length ? `${chips.tags.length} etiket` : 'Etiket yok']];
    $('[data-kn-seo-checks]').replaceChildren(...checks.map(([ok, txt]) => el('li', ok ? 'ok' : '', txt)));
  }
  $('[data-kn-copyall]').addEventListener('click', async (e) => {
    const desc = [f('description').value.trim(), chips.hashtags.join(' ')].filter(Boolean).join('\n\n');
    const text = `BAŞLIK:\n${f('title').value.trim()}\n\nAÇIKLAMA:\n${desc}\n\nETİKETLER:\n${chips.tags.join(', ')}`;
    if (await copyText(text)) flash(e.currentTarget, 'Kopyalandı ✓');
  });

  // ---------- Küçük soru penceresi (bağlantı girmek için) ----------
  const ask = document.querySelector('[data-kn-ask]');
  function askText(title, value) {
    return new Promise((done) => {
      ask.querySelector('[data-kn-ask-h]').textContent = title;
      const inp = ask.querySelector('[data-kn-ask-in]'); inp.value = value || ''; inp.placeholder = 'https://…';
      ask.returnValue = '';
      ask.addEventListener('close', () => done(ask.returnValue === 'ok' ? inp.value.trim() : null), { once: true });
      ask.showModal(); inp.focus();
    });
  }

  // ---------- Thumbnail: en fazla 3 kapak, 1. kapak ana kapaktır ----------
  const slots = $$('[data-kn-tslot]').map((box) => ({ n: Number(box.dataset.knTslot), box, q: (s) => box.querySelector(s) }));
  function slotSrc(n) {
    if (n === 1) return thumbSrc();
    return (cur.thumbs || []).includes(n) ? `/api/kanal/kart/${cur.id}/kapak?n=${n}&v=${cur.updatedAt}` : '';
  }
  function thumbUi() {
    for (const s of slots) {
      const src = slotSrc(s.n); const img = s.q('[data-kn-thumb-img]');
      img.hidden = !src; s.q('[data-kn-thumb-empty]').hidden = !!src; s.q('[data-kn-thumb-del]').hidden = !src;
      s.q('[data-kn-thumb-up]').hidden = !src; s.q('.kn-thumb').classList.toggle('has', !!src);
      const main = s.q('[data-kn-thumb-main]'); if (main) main.hidden = !src;
      if (src) { img.referrerPolicy = 'no-referrer'; img.src = src; } else img.removeAttribute('src');
    }
  }
  function thumbDone(t) {
    Object.assign(cur, { hasThumb: t.hasThumb, thumbUrl: t.thumbUrl, thumbs: t.thumbs, updatedAt: t.updatedAt });
    put(t); thumbUi(); refresh();
  }
  for (const s of slots) {
    const file = s.q('[data-kn-thumb-file]');
    // Görsel varken kutuya tıklamak dosya seçtirmez (yanlışlıkla değişmesin); "Değiştir" seçtirir
    s.q('.kn-thumb').addEventListener('click', (e) => { if (slotSrc(s.n) && e.target !== file) e.preventDefault(); });
    s.q('[data-kn-thumb-up]').addEventListener('click', () => file.click());
    file.addEventListener('change', async (e) => {
      const f0 = e.target.files[0]; e.target.value = ''; const box = errBox('thumbnail'); show(box, '');
      if (!f0) return;
      if (f0.size > 2 * 1024 * 1024) { show(box, 'Görsel 2 MB\'tan büyük. YouTube da kabul etmez; küçültüp tekrar dene.'); return; }
      try {
        await save();
        const j = await (await api(`/api/kanal/kart/${cur.id}/kapak?n=${s.n}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f0 })).json();
        thumbDone(j.task);
      } catch (er) { show(box, er.message); }
    });
    s.q('[data-kn-thumb-del]').addEventListener('click', async () => {
      if (!confirm(`Kapak ${s.n} kaldırılsın mı?`)) return;
      try { await save(); thumbDone((await post(`/api/kanal/kart/${cur.id}/kapak-sil?n=${s.n}`)).task); } catch (e) { show(errBox('thumbnail'), e.message); }
    });
    const main = s.q('[data-kn-thumb-main]');
    if (main) main.addEventListener('click', async () => {
      try { await save(); thumbDone((await post(`/api/kanal/kart/${cur.id}/kapak-ana?n=${s.n}`)).task); } catch (e) { show(errBox('thumbnail'), e.message); }
    });
    const link = s.q('[data-kn-thumb-link]');
    if (link) link.addEventListener('click', async () => {
      const url = await askText('Görsel bağlantısı', cur.thumbUrl); if (url === null) return;
      const box = errBox('thumbnail'); show(box, '');
      try { await save(); thumbDone((await post(`/api/kanal/kart/${cur.id}`, { thumbUrl: url })).task); } catch (e) { show(box, e.message); }
    });
  }

  // ---------- Ses (ana Ses Stüdyosu'ndaki Seslendir akışıyla aynı) ----------
  const enc = new TextEncoder(); const bytes = (s) => enc.encode(s).length;
  const DEF_V = { speed: 1, volume: 0, temp: 0.7 };
  const vIn = (k) => $(`[data-kn-v="${k}"]`);
  const outFmt = { speed: (v) => `${Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}×`, volume: (v) => `${v > 0 ? '+' : ''}${v} dB`, temp: (v) => Number(v).toFixed(2) };
  const vText = $('[data-kn-vtext]');
  const vCount = $('[data-kn-vcount]');

  // Ortak oynatıcı: yeni örnek başlayınca öncekini durdurur
  const player = new Audio(); player.preload = 'none';
  let playingBtn = null;
  const resetPlay = (b) => { if (b) { b.classList.remove('on'); b.textContent = '▶'; b.setAttribute('aria-label', b.dataset.label); } };
  player.addEventListener('ended', () => { resetPlay(playingBtn); playingBtn = null; });
  player.addEventListener('error', () => { resetPlay(playingBtn); playingBtn = null; });
  function togglePlay(btn, url) {
    if (playingBtn === btn) { player.pause(); resetPlay(btn); playingBtn = null; return; }
    resetPlay(playingBtn); player.src = url; player.play().catch(() => {});
    playingBtn = btn; btn.classList.add('on'); btn.textContent = '❚❚'; btn.setAttribute('aria-label', 'Durdur');
  }
  function playBtn(v) {
    const b = el('button', 'ses-play', '▶'); b.type = 'button';
    b.dataset.label = `${v.title} örneğini dinle`; b.setAttribute('aria-label', b.dataset.label);
    b.addEventListener('click', () => togglePlay(b, v.sample));
    return b;
  }
  function avatar(v) {
    const a = el('span', 'ses-av');
    if (v.cover) { const img = el('img'); img.src = v.cover; img.alt = ''; img.loading = 'lazy'; img.onerror = () => img.remove(); a.append(img); }
    else a.textContent = (v.title || '?').trim().charAt(0).toLocaleUpperCase('tr-TR');
    return a;
  }

  // Seçili ses kartı
  function renderVoiceCur() {
    const box = $('[data-kn-vcur]'); box.replaceChildren();
    const has = !!cur.voice.voiceId;
    const v = has ? { title: cur.voice.voiceName || cur.voice.voiceId, author: cur.voice.voiceAuthor, cover: cur.voice.voiceCover, sample: cur.voice.voiceSample } : { title: 'Varsayılan ses', author: 'Fish Audio seçer' };
    const info = el('div', 'ses-card-info'); info.append(el('b', '', v.title), el('span', 'muted small', v.author || ''));
    box.append(avatar(v), info);
    if (has && v.sample) box.append(playBtn(v));
    $('[data-kn-vdef]').hidden = !has;
    for (const c of $$('[data-card]')) c.classList.toggle('sel', has && c.dataset.card === cur.voice.voiceId);
  }
  // Metin: kendi metni yoksa senaryoyu izler
  function syncVoiceText() {
    if (!cur) return;
    const own = !!cur.voice.text;
    if (!own || document.activeElement !== vText) vText.value = own ? cur.voice.text : f('script').value;
    $('[data-kn-vsrc]').textContent = own ? 'Düzenlendi · senaryodan ayrı' : 'Senaryodan geliyor';
    $('[data-kn-vfrom]').hidden = !own;
    voiceCount();
  }
  function voiceCount() {
    const t = vText.value.trim(); const b = bytes(t);
    let msg = `${fmt(t.length)} karakter`;
    if (b && vIn('model').value === 's3-pro') msg += ` · tahmini maliyet ${(b * 15 / 1e6).toLocaleString('tr-TR', { style: 'currency', currency: 'USD', maximumFractionDigits: 3 })}`;
    vCount.textContent = msg;
  }
  function loadVoiceUi() {
    for (const k of ['speed', 'volume', 'temp']) { vIn(k).value = cur.voice[k]; $(`[data-kn-out="${k}"]`).textContent = outFmt[k](cur.voice[k]); }
    if (cur.voice.model) vIn('model').value = cur.voice.model;
    renderVoiceCur(); syncVoiceText(); voiceView('tts');
    atReset(); atPrev = null; atUndo.hidden = true; show(atBox, '');
  }
  for (const k of ['speed', 'volume', 'temp']) vIn(k).addEventListener('input', () => { cur.voice[k] = Number(vIn(k).value); $(`[data-kn-out="${k}"]`).textContent = outFmt[k](cur.voice[k]); markDirty(); });
  vIn('model').addEventListener('change', () => { cur.voice.model = vIn('model').value; voiceCount(); markDirty(); });
  $('[data-kn-vreset]').addEventListener('click', () => { Object.assign(cur.voice, DEF_V); loadVoiceUi(); markDirty(); });
  vText.addEventListener('input', () => {
    // Senaryoyla aynı kaldıkça ayrı metin tutulmaz
    cur.voice.text = vText.value === f('script').value ? '' : vText.value;
    $('[data-kn-vsrc]').textContent = cur.voice.text ? 'Düzenlendi · senaryodan ayrı' : 'Senaryodan geliyor';
    $('[data-kn-vfrom]').hidden = !cur.voice.text;
    voiceCount(); markDirty();
  });
  $('[data-kn-vfrom]').addEventListener('click', () => {
    if (!confirm('Bu metindeki etiketler ve düzenlemeler silinip senaryo yeniden alınsın mı?')) return;
    cur.voice.text = ''; vText.value = f('script').value; syncVoiceText(); markDirty();
  });
  f('script').addEventListener('input', () => { if (cur && !cur.voice.text) syncVoiceText(); });

  // Duygu ve efekt etiketleri: [yönerge] imlece eklenir; <etiket>…</etiket> seçili kelimeleri sarar
  function insertAt(str, caretOffset) {
    const a = vText.selectionStart, b = vText.selectionEnd;
    vText.focus(); vText.setRangeText(str, a, b, 'end');
    if (caretOffset != null) vText.setSelectionRange(a + caretOffset, a + caretOffset);
    vText.dispatchEvent(new Event('input'));
  }
  function addCue(cue) {
    const c = cue.replace(/[\[\]<>]/g, '').trim(); if (!c) return;
    const a = vText.selectionStart, v = vText.value;
    const before = a > 0 && !/\s$/.test(v.slice(0, a)) ? ' ' : '';
    const after = /^\s/.test(v.slice(vText.selectionEnd)) ? '' : ' ';
    insertAt(`${before}[${c}]${after}`);
  }
  function wrapTag(tag) {
    const a = vText.selectionStart, b = vText.selectionEnd, sel = vText.value.slice(a, b);
    if (sel) insertAt(`<${tag}>${sel}</${tag}>`); else insertAt(`<${tag}></${tag}>`, tag.length + 2);
  }
  for (const b of $$('[data-kn-pane="voice"] [data-cue]')) b.addEventListener('click', () => addCue(b.dataset.cue));
  for (const b of $$('[data-kn-pane="voice"] [data-wrap]')) b.addEventListener('click', () => wrapTag(b.dataset.wrap));
  const cueText = $('[data-kn-cue-text]');
  const addCustom = () => { addCue(cueText.value); cueText.value = ''; };
  $('[data-kn-cue-add]').addEventListener('click', addCustom);
  cueText.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } });

  // Otomatik etiketleme: Claude cümlelerin tarzına göre etiket ekler; kelimeler değişirse sunucu uygulamaz.
  // API anahtarı yoksa komut kopyalanır, claude.ai cevabı yapıştırılır.
  const atBtn = $('[data-kn-autotag]'); const atPaste = $('[data-kn-autotag-paste]'); const atUndo = $('[data-kn-autotag-undo]');
  const atHint = $('[data-kn-autotag-hint]'); const atManual = $('[data-kn-autotag-manual]'); const atBox = errBox('autotag');
  let atSrc = null; let atPrev = null;
  function atReset() { atSrc = null; atPaste.hidden = true; atManual.hidden = true; atManual.value = ''; atHint.textContent = ''; }
  function atApply(text) {
    atPrev = vText.value; vText.value = text; vText.dispatchEvent(new Event('input'));
    atReset(); atUndo.hidden = false;
    return 'Etiketler eklendi ✓';
  }
  atBtn.addEventListener('click', async () => {
    show(atBox, '');
    const text = vText.value.trim();
    if (!text) { show(atBox, 'Seslendirme metni boş. Önce senaryoyu yaz ya da metni yapıştır.'); return; }
    const old = atBtn.textContent; atBtn.disabled = true; atBtn.textContent = 'Etiketleniyor…';
    let j;
    try {
      try { j = await post('/api/kanal/etiketle', { text }); } catch (e) {
        if ([400, 403, 404, 422, 429].includes(e.status)) throw e;
        show(atBox, e.message);
        j = await post('/api/kanal/etiketle', { text, manual: true });
      }
    } catch (e) { show(atBox, e.message); return; } finally { atBtn.disabled = false; atBtn.textContent = old; }
    if (j.text) { flash(atBtn, atApply(j.text)); return; }
    atSrc = text; atPaste.hidden = false;
    const ok = await copyText(j.prompt);
    atHint.replaceChildren(document.createTextNode(ok ? 'Etiketleme komutu kopyalandı. ' : 'Panoya kopyalanamadı. '),
      Object.assign(el('a', 'kn-link', "claude.ai'yi aç ↗"), { href: 'https://claude.ai/new', target: '_blank', rel: 'noopener' }),
      document.createTextNode(', komutu yapıştır, cevabı kopyala ve turuncu düğmeye bas.'));
    if (ok) flash(atBtn, 'Komut kopyalandı ✓');
  });
  atPaste.addEventListener('click', async () => {
    show(atBox, '');
    let reply = atManual.hidden ? '' : atManual.value;
    if (!reply) {
      try { reply = await navigator.clipboard.readText(); } catch { atManual.hidden = false; atManual.focus(); show(atBox, 'Panoya erişilemedi. Cevabı aşağıdaki kutuya yapıştırıp tekrar bas.'); return; }
    }
    if (!reply.trim()) { show(atBox, "Pano boş. Önce Claude'un cevabını kopyala."); return; }
    if (vText.value.trim() !== atSrc && !confirm('Komutu kopyaladıktan sonra metin değişti. Etiketli metin şimdiki metnin yerine yazılsın mı?')) return;
    try {
      const j = await post('/api/kanal/etiketle', { text: atSrc, reply });
      flash(atPaste, atApply(j.text));
    } catch (e) { show(atBox, e.message); }
  });
  atUndo.addEventListener('click', () => {
    if (atPrev == null) return;
    vText.value = atPrev; atPrev = null; atUndo.hidden = true; vText.dispatchEvent(new Event('input'));
  });

  // ---------- Ses seçme: kütüphane, seslerim, favoriler ----------
  const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* gizli sekme */ } };
  const slimV = (v) => ({ id: v.id, title: v.title, author: v.author || '', cover: v.cover || '', sample: v.sample || '', tags: v.tags || [], uses: v.uses || 0, likes: v.likes || 0, licensed: !!v.licensed, description: v.description || '' });
  let favs = lsGet('ses.favoriler', []); if (!Array.isArray(favs)) favs = [];
  const TAGS = {}; for (const b of $$('[data-kn-vfilters] [data-tag]')) TAGS[b.dataset.tag] = b.textContent;
  const isFav = (id) => favs.some((x) => x.id === id);
  function setFavBtn(b, id) { const on = isFav(id); b.textContent = on ? '★' : '☆'; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
  function toggleFav(v) {
    favs = isFav(v.id) ? favs.filter((x) => x.id !== v.id) : [slimV(v), ...favs].slice(0, 60);
    lsSet('ses.favoriler', favs);
    for (const b of $$(`[data-fav="${v.id}"]`)) setFavBtn(b, v.id);
    renderFavs();
  }
  function useVoice(v) {
    cur.voice.voiceId = v.id; cur.voice.voiceName = (v.title || '').slice(0, 80); cur.voice.voiceAuthor = (v.author || '').slice(0, 80);
    cur.voice.voiceCover = v.cover || ''; cur.voice.voiceSample = v.sample || '';
    renderVoiceCur(); markDirty(); voiceView('tts');
  }
  function voiceCard(v) {
    const card = el('article', 'ses-card'); card.dataset.card = v.id;
    if (cur && cur.voice.voiceId === v.id) card.classList.add('sel');
    const head = el('div', 'ses-card-head'); const info = el('div', 'ses-card-info');
    info.append(el('b', '', v.title), el('span', 'muted small', v.author ? `· ${v.author}` : ''));
    head.append(avatar(v), info); if (v.sample) head.append(playBtn(v));
    card.append(head);
    if (v.description) card.append(el('p', 'ses-card-desc', v.description));
    const tags = el('div', 'ses-tags');
    if (v.licensed) tags.append(el('span', 'ses-tag lic', 'Lisanslı'));
    for (const t of v.tags || []) tags.append(el('span', 'ses-tag', TAGS[t] || t));
    if (tags.childNodes.length) card.append(tags);
    const foot = el('div', 'ses-card-foot');
    foot.append(el('span', 'muted small', `${fmt(v.uses)} kullanım · ♥ ${fmt(v.likes)}`));
    const fav = el('button', 'ses-fav'); fav.type = 'button'; fav.dataset.fav = v.id; fav.setAttribute('aria-label', `${v.title} favorilere ekle`);
    setFavBtn(fav, v.id); fav.addEventListener('click', () => toggleFav(v));
    const use = el('button', 'btn sm', 'Kullan'); use.type = 'button'; use.addEventListener('click', () => useVoice(v));
    foot.append(fav, use); card.append(foot);
    return card;
  }
  function renderFavs() {
    $('[data-kn-vfavs]').replaceChildren(...(favs.length ? favs.map(voiceCard) : [el('p', 'muted small', 'Henüz favorin yok. Kütüphanede bir sesin yıldızına bas.')]));
  }

  const vtabs = $$('[data-kn-vtab]');
  let libLoaded = false, mineLoaded = false;
  function voiceView(name) {
    for (const v of $$('[data-kn-vview]')) v.hidden = v.dataset.knVview !== name;
    if (name !== 'tts') return;
    player.pause(); resetPlay(playingBtn); playingBtn = null;
  }
  function voiceTab(name) {
    for (const t of vtabs) { const s = t.dataset.knVtab === name; t.setAttribute('aria-selected', String(s)); }
    for (const p of $$('[data-kn-vpanel]')) p.hidden = p.dataset.knVpanel !== name;
    show(errBox('vlib'), '');
    if (name === 'lib' && !libLoaded) vsearch();
    if (name === 'mine' && !mineLoaded) loadMine();
    if (name === 'favs') renderFavs();
  }
  vtabs.forEach((t) => t.addEventListener('click', () => voiceTab(t.dataset.knVtab)));
  $('[data-kn-vlib-open]').addEventListener('click', () => { voiceView('lib'); voiceTab(vtabs.find((t) => t.getAttribute('aria-selected') === 'true').dataset.knVtab); });
  $('[data-kn-vlib-back]').addEventListener('click', () => voiceView('tts'));
  $('[data-kn-vdef]').addEventListener('click', () => { Object.assign(cur.voice, { voiceId: '', voiceName: '', voiceAuthor: '', voiceCover: '', voiceSample: '' }); renderVoiceCur(); markDirty(); });

  const vq = $('[data-kn-vq]'), vlang = $('[data-kn-vlang]'), vsort = $('[data-kn-vsort]'), vlic = $('[data-kn-vlic]');
  const vcards = $('[data-kn-vcards]'), vlibSt = $('[data-kn-vlib-status]'), vmore = $('[data-kn-vmore]'), vclear = $('[data-kn-vclear]');
  const vchips = $$('[data-kn-vfilters] [data-tag]');
  let vpage = 1, vseq = 0, vtimer = 0;
  const vactive = () => vchips.filter((c) => c.getAttribute('aria-pressed') === 'true').map((c) => c.dataset.tag);
  for (const c of vchips) c.addEventListener('click', () => {
    const on = c.getAttribute('aria-pressed') !== 'true';
    if (on && c.closest('[data-mode="one"]')) for (const o of c.parentElement.querySelectorAll('[data-tag]')) o.setAttribute('aria-pressed', 'false');
    c.setAttribute('aria-pressed', String(on)); vsearch();
  });
  for (const x of [vlang, vsort, vlic]) x.addEventListener('change', () => vsearch());
  vq.addEventListener('input', () => { clearTimeout(vtimer); vtimer = setTimeout(vsearch, 400); });
  vq.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(vtimer); vsearch(); } });
  vclear.addEventListener('click', () => { for (const c of vchips) c.setAttribute('aria-pressed', 'false'); vq.value = ''; vlic.checked = false; vsearch(); });
  vmore.addEventListener('click', () => vsearch(vpage + 1));
  async function vsearch(page = 1) {
    const box = errBox('vlib');
    if (!FISH) { show(box, 'Ses kütüphanesi için FISH_API_KEY tanımlı olmalı.'); return; }
    const seq = ++vseq; libLoaded = true; show(box, '');
    vclear.hidden = !(vactive().length || vq.value.trim() || vlic.checked);
    vlibSt.textContent = 'Sesler aranıyor…'; vmore.disabled = true;
    const qs = new URLSearchParams({ q: vq.value.trim(), dil: vlang.value, sirala: vsort.value, sayfa: String(page) });
    if (vactive().length) qs.set('etiket', vactive().join(','));
    if (vlic.checked) qs.set('lisansli', '1');
    try {
      const j = await (await api(`/api/ses/kesfet?${qs}`)).json();
      if (seq !== vseq) return;
      vpage = page;
      if (page === 1) vcards.replaceChildren();
      vcards.append(...(j.voices || []).map(voiceCard));
      if (!vcards.childNodes.length) vcards.append(el('p', 'muted', 'Bu filtrelere uyan ses bulunamadı. Filtreleri azaltmayı dene.'));
      vlibSt.textContent = j.total ? `${fmt(j.total)} ses bulundu` : '';
      vmore.hidden = !j.more;
    } catch (e) { if (seq === vseq) { vlibSt.textContent = ''; show(box, e.message); } } finally { if (seq === vseq) vmore.disabled = false; }
  }
  async function loadMine() {
    const box = errBox('vlib'); const st = $('[data-kn-vmine-status]'); const list = $('[data-kn-vmine]');
    if (!FISH) { show(box, 'Seslerin için FISH_API_KEY tanımlı olmalı.'); return; }
    show(box, ''); st.textContent = 'Sesler yükleniyor…';
    try {
      const j = await (await api('/api/ses/sesler')).json(); mineLoaded = true;
      const voices = j.voices || [];
      list.replaceChildren(...(voices.length ? voices.map((v) => {
        const li = el('li'); const info = el('div');
        const stt = { trained: 'hazır', training: 'hazırlanıyor', created: 'oluşturuldu', failed: 'başarısız' }[v.state] || v.state || '';
        info.append(el('b', '', v.title), el('span', 'muted small', stt));
        const use = el('button', 'btn ghost sm', 'Kullan'); use.type = 'button';
        use.addEventListener('click', () => useVoice({ id: v.id, title: v.title, author: 'Senin sesin' }));
        li.append(info, use); return li;
      }) : [el('li', 'muted', 'Henüz kendi sesin yok. Ses Stüdyosu\'nda klonla ya da tasarla.')]));
      st.textContent = `${voices.length} ses`;
    } catch (e) { st.textContent = ''; show(box, e.message); }
  }
  $('[data-kn-vmine-refresh]').addEventListener('click', loadMine);
  $('[data-kn-vuse]').addEventListener('click', () => {
    const raw = $('[data-kn-vid]').value.trim(); const m = raw.match(/([A-Za-z0-9_-]{16,64})\/?(?:[?#].*)?$/);
    if (!m) { show(errBox('vlib'), 'Geçerli bir ses kimliği ya da fish.audio ses adresi yapıştır.'); return; }
    show(errBox('vlib'), ''); $('[data-kn-vid]').value = ''; useVoice({ id: m[1], title: m[1] });
  });

  async function loadAudio() {
    if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
    const blob = cur.voice.ready ? await audioGet(cur.id) : null;
    const src = blob ? (audioUrl = URL.createObjectURL(blob)) : cur.voice.audioUrl;
    const a = $('[data-kn-audio]'); $('[data-kn-audio-box]').hidden = !src;
    $('[data-kn-audio-del]').hidden = !(src || cur.voice.ready);
    $('[data-kn-audio-hint]').hidden = !blob;
    const dl = $('[data-kn-audio-dl]'); dl.hidden = !blob; if (blob) { dl.href = audioUrl; dl.download = (cur.voice.audioName || 'seslendirme.mp3'); }
    if (src) a.src = src; else a.removeAttribute('src');
    let label = 'Henüz seslendirme yok';
    if (blob) label = `Seslendirme hazır · ${cur.voice.audioName || 'seslendirme.mp3'}`;
    else if (cur.voice.audioUrl) label = 'Ses bağlantısı eklendi';
    else if (cur.voice.ready) label = 'Ses dosyası başka bir tarayıcıda kaydedilmiş; burada yok';
    $('[data-kn-audio-label]').textContent = label;
  }
  async function setAudio(blob, name) {
    await audioPut(cur.id, blob);
    cur.voice.ready = true; cur.voice.audioName = name; markDirty(); await save(); await loadAudio(); refresh();
  }
  $('[data-kn-audio-file]').addEventListener('change', async (e) => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try { await setAudio(file, file.name.slice(0, 120)); } catch (er) { show(errBox('voice'), er.message || 'Ses dosyası kaydedilemedi.'); }
  });
  $('[data-kn-audio-link]').addEventListener('click', async () => {
    const url = await askText('Ses bağlantısı', cur.voice.audioUrl); if (url === null) return;
    cur.voice.audioUrl = url; markDirty(); await save();
    if (url && !cur.voice.audioUrl) show(errBox('voice'), 'Bağlantı http:// ya da https:// ile başlamalı.');
    loadAudio(); refresh();
  });
  $('[data-kn-audio-del]').addEventListener('click', async () => {
    if (!confirm('Seslendirme kaldırılsın mı?')) return;
    await audioDel(cur.id); cur.voice.ready = false; cur.voice.audioUrl = ''; cur.voice.audioName = ''; markDirty(); await save(); loadAudio(); refresh();
  });

  // Uzun metin cümle sınırlarından küçük parçalara bölünür (ses stüdyosuyla aynı yol)
  const PART = Math.min(600, MAX_BYTES - 100);
  // Parçalara bölünürken açık kalan <etiket> parçanın sonunda kapatılır, sonrakinde yeniden açılır
  const SCOPED = /<(\/?)(whisper|emphasis|soft|fast|slow|stress|forceful)>/g;
  function balance(parts) {
    let carry = [];
    return parts.map((part) => {
      const open = [...carry];
      const fixed = open.map((t) => `<${t}>`).join('') + part;
      for (const m of part.matchAll(SCOPED)) { if (m[1]) { const i = open.lastIndexOf(m[2]); if (i !== -1) open.splice(i, 1); } else open.push(m[2]); }
      carry = open;
      return fixed + [...open].reverse().map((t) => `</${t}>`).join('');
    });
  }
  function split(t, limit = PART) {
    const sentences = t.replace(/\r/g, '').match(/[^.!?…\n]+[.!?…]*["'”’)]*\s*|\n+/g) || [t];
    const parts = []; let c = '';
    const push = () => { if (c.trim()) parts.push(c.trim()); c = ''; };
    for (const s of sentences) {
      if (bytes(c + s) <= limit) { c += s; continue; }
      push();
      if (bytes(s) <= limit) { c = s; continue; }
      for (const w of s.split(/(\s+)/)) { if (bytes(c + w) > limit) push(); c += w; }
    }
    push(); return balance(parts);
  }
  const speakBtn = $('[data-kn-speak]'); const speakSt = $('[data-kn-speak-status]');
  speakBtn.addEventListener('click', async () => {
    const box = errBox('voice'); show(box, '');
    if (!FISH) { show(box, 'Seslendirme için FISH_API_KEY tanımlı değil.'); return; }
    const text = vText.value.trim();
    if (!text) { show(box, 'Seslendirilecek metin yok. Önce Senaryo sekmesinde bir senaryo yaz ya da buraya metin yapıştır.'); vText.focus(); return; }
    const parts = split(text);
    const id = cur.id; const v = { ...cur.voice }; const blobs = [];
    speakBtn.disabled = true;
    try {
      for (let i = 0; i < parts.length; i++) {
        speakSt.textContent = parts.length > 1 ? `Seslendiriliyor… ${i + 1}/${parts.length}` : 'Seslendiriliyor…';
        let res;
        try {
          res = await api('/api/ses/seslendir', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: parts[i], voiceId: v.voiceId, model: v.model || vIn('model').value, speed: v.speed, volume: v.volume, temperature: v.temp }) });
        } catch (e) {
          const half = Math.floor(bytes(parts[i]) / 2);
          if (!(e.status === 502 || e.status === 504) || half < 150) throw e;
          const smaller = split(parts[i], half); if (smaller.length < 2) throw e;
          parts.splice(i, 1, ...smaller); i--; continue;
        }
        blobs.push(await res.blob());
      }
      if (!cur || cur.id !== id) { await audioPut(id, new Blob(blobs, { type: 'audio/mpeg' })); speakSt.textContent = 'Hazır.'; return; }
      await setAudio(new Blob(blobs, { type: 'audio/mpeg' }), 'seslendirme.mp3');
      speakSt.textContent = 'Hazır. Ses bu tarayıcıda kaydedildi.';
    } catch (e) {
      speakSt.textContent = blobs.length ? `${blobs.length}/${parts.length} parça bitti, kalanı yapılamadı.` : '';
      show(box, e.message);
    } finally { speakBtn.disabled = false; }
  });

  // =====================================================================
  // videoHatti: her sekmedeki "hatta gönder" kutusu. Site isteği yazar, yerel oturum işi yapıp durumu geri yazar.
  // =====================================================================
  const HATINFO = {
    senaryo: { motor: 'staged-narration-writer', desc: 'Üç aşamalı yazım: yönelim ve sorular → bilgi bankası ve yapı seçenekleri → metin ve denetim. Sorular burada çıkar, cevapladıkça devam eder. Bitince metin bu karta yazılır.', note: 'Yönerge (isteğe bağlı), örn. iskelet G, 5 hareket', btn: 'Hatta yazdır' },
    ses: { motor: 'ytconsole seslendirmesi', desc: 'Yukarıda ürettiğin ya da yüklediğin ses hatta gönderilir. videoHatti indirip videonun seslendirme klasörüne koyar ve metne hizalar.', btn: 'Sesi hatta gönder' },
    final: { motor: 'HyperFrames render', desc: 'Senaryo, hattaki ses, müzik ve altyazı birleştirilir; 1080p final.mp4 ve final.srt videonun klasörüne yazılır. Çekim sıradaysa iş bekler.', note: 'Yönerge (isteğe bağlı), örn. müziği değiştir', btn: 'Final al' },
    kapak: { motor: 'thumbnail-ozel', desc: 'Kanalın kapak skilleriyle seçenekler üretilir; seçilen kapak bu karta yüklenir.', note: 'Yönerge (isteğe bağlı), örn. kıyas + kırmızı ok', btn: 'Kapak ürettir' },
    paket: { motor: 'YouTube paketi', desc: 'Yayın başlığı, açıklama, etiketler, hashtagler ve müzik kredisi (youtube.md) yazılır; SEO alanlarına aktarılır.', note: 'Yönerge (isteğe bağlı)', btn: 'Paketi hazırlat' },
    yukle: { motor: 'Kademeli yayın', desc: 'Gizli yüklenir → 1 saat sonra liste dışı → 2 saat sonra herkese açık.', btn: 'Kademeli yayını başlat' },
  };
  const YAYIN_ROWS = [['gizli', 'Gizli yükle'], ['liste_disi', 'Liste dışı'], ['acik', 'Herkese açık']];
  const H1 = 3600 * 1000;
  const hatActive = (h) => !!(h && h.istek && ['bekliyor', 'calisiyor', 'soru'].includes(h.durum));
  const timeShort = (ms) => new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function planPreview() {
    const now = Date.now(); const at = cur.publish.at;
    const start = at && at - 3 * H1 > now ? at - 3 * H1 : now;
    return { plan: { gizli: start, liste_disi: start + H1, acik: start + 3 * H1 }, asama: '', oldu: {} };
  }
  function hatSetErr(box, msg) { const e = box.querySelector('.kn-hat-err'); if (e) { e.textContent = msg || ''; e.hidden = !msg; } }
  async function hatSend(step, box, extra) {
    hatSetErr(box, '');
    const btns = [...box.querySelectorAll('button')]; btns.forEach((b) => { b.disabled = true; });
    try {
      await save();
      const j = await post(`/api/kanal/kart/${cur.id}/hat`, { adim: step, not: extra || '' });
      hatUpdate(j.task);
    } catch (e) { hatSetErr(box, e.message); btns.forEach((b) => { b.disabled = false; }); }
  }
  function hatUpdate(t) { put(t); if (cur && cur.id === t.id) { cur.hat = t.hat; cur.folder = t.folder; cur.audioSize = t.audioSize; } renderHat(); poll.kick(); }

  // Sesi ~3 MB'lık parçalar hâlinde sunucuya yollar, sonra hatta iş açar
  async function sendAudio(box, status) {
    hatSetErr(box, '');
    const blob = cur.voice.ready ? await audioGet(cur.id) : null;
    if (!blob) { hatSetErr(box, cur.voice.audioUrl ? 'Bağlantı olarak eklenen ses hatta gönderilemez; dosyayı yükle ya da seslendir.' : 'Önce seslendir ya da bir ses dosyası yükle.'); return; }
    if (blob.size > 40 * 1048576) { hatSetErr(box, 'Ses 40 MB\'tan büyük; hatta gönderilemez.'); return; }
    const PARTB = 3 * 1048576 - 4096; const n = Math.max(1, Math.ceil(blob.size / PARTB)); const id = cur.id;
    const btns = [...box.querySelectorAll('button')]; btns.forEach((b) => { b.disabled = true; });
    try {
      await save();
      for (let i = 0; i < n; i++) {
        status.textContent = `Ses gönderiliyor… ${i + 1}/${n}`;
        const qs = new URLSearchParams({ i, n, ad: cur.voice.audioName || 'seslendirme.mp3' });
        await api(`/api/kanal/kart/${id}/ses-parca?${qs}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: blob.slice(i * PARTB, (i + 1) * PARTB) });
      }
      status.textContent = 'Ses sunucuda. İş açılıyor…';
      const j = await post(`/api/kanal/kart/${id}/hat`, { adim: 'ses' });
      hatUpdate(j.task);
    } catch (e) { status.textContent = ''; hatSetErr(box, e.message); btns.forEach((b) => { b.disabled = false; }); }
  }

  function renderHat() {
    if (!cur) return;
    const h = cur.hat || {};
    for (const box of $$('[data-kn-hat]')) {
      const step = box.dataset.knHat; const info = HATINFO[step];
      const mine = !!(h.adim === step && h.durum);
      const open = mine && hatActive(h);
      const busyOther = hatActive(h) && h.istek && h.istek.adim !== step && h.durum !== 'bekliyor';
      const kids = [];
      const head = el('div', 'kn-side-h'); head.append(el('h2', 'c-hat', '⚙ videoHatti'), el('small', '', info.motor)); kids.push(head);
      kids.push(el('p', 'hint', info.desc));

      if (step === 'yukle') {
        const y = h.yayin || planPreview(); const done = y.oldu || {};
        const tl = el('ol', 'kn-yayin');
        YAYIN_ROWS.forEach(([k, name], i) => {
          const li = el('li', done[k] ? 'ok' : y.asama && !done[k] && (i === 0 || done[YAYIN_ROWS[i - 1][0]]) ? 'next' : '');
          li.append(el('i', '', done[k] ? '✓' : String(i + 1)), el('b', '', name), el('small', '', done[k] ? timeShort(done[k]) : (h.yayin ? '' : '~') + timeShort(y.plan[k])));
          tl.append(li);
          if (i < 2) tl.append(el('li', 'kn-yayin-gap', i === 0 ? '1 saat bekle' : '2 saat bekle'));
        });
        kids.push(tl);
        if (h.yayin && h.yayin.videoId) { const a = el('a', 'kn-link', `youtu.be/${h.yayin.videoId} ↗`); a.href = `https://youtu.be/${h.yayin.videoId}`; a.target = '_blank'; a.rel = 'noopener'; kids.push(a); }
        const ready = liveDone(); const miss = [['script', 'senaryo'], ['voice', 'ses'], ['thumbnail', 'kapak'], ['seo', 'SEO']].filter(([k]) => !ready[k]).map(([, n]) => n);
        if (!open && miss.length) kids.push(el('p', 'kn-warn', `Eksik: ${miss.join(', ')}. Yine de başlatabilirsin; videoHatti eksik olanı tamamlamaya çalışır.`));
      }

      if (step === 'ses') kids.push(el('p', 'kn-hat-audio', cur.audioSize ? `Hattaki ses: ${(cur.audioSize / 1048576).toFixed(1)} MB` : 'Hatta henüz ses gönderilmedi.'));

      // Durum ve soru
      if (mine) {
        const label = h.durum === 'soru' && h.cevap ? 'Cevaplandı, sırada' : HAT.states[h.durum] || h.durum;
        kids.push(el('p', 'kn-hat ' + h.durum, `${label}${h.durum === 'calisiyor' && h.sahip ? ' · ' + h.sahip : ''}${h.mesaj ? ' · ' + h.mesaj : ''}`));
      } else if (busyOther) {
        kids.push(el('p', 'hint', `Hat bu kartta şu an "${HAT.steps[h.istek.adim]}" üzerinde.`));
      }
      if (mine && h.durum === 'soru' && h.soru) {
        const q = el('div', 'kn-hat-q'); q.append(el('b', '', 'Soru'), el('p', '', h.soru.metin));
        if (h.cevap) q.append(el('p', 'kn-hat-ans', 'Cevabın gönderildi: ' + h.cevap.metin));
        else {
          const opts = el('div', 'kn-hat-opts');
          const answer = async (text) => {
            hatSetErr(box, '');
            try { const j = await post(`/api/kanal/kart/${cur.id}/hat-cevap`, { cevap: text }); hatUpdate(j.task); } catch (e) { hatSetErr(box, e.message); }
          };
          for (const o of h.soru.secenekler || []) { const b = el('button', 'btn ghost sm', o); b.type = 'button'; b.addEventListener('click', () => answer(o)); opts.append(b); }
          const ta = el('textarea'); ta.rows = 3; ta.maxLength = 4000; ta.placeholder = 'Cevabını yaz…';
          const send = el('button', 'btn kn-grad', 'Cevapla'); send.type = 'button';
          send.addEventListener('click', () => { if (ta.value.trim()) answer(ta.value.trim()); });
          q.append(opts, ta, send);
        }
        kids.push(q);
      }

      // Gönder / iptal
      const status = el('p', 'hint'); status.setAttribute('role', 'status');
      if (open) {
        const c = el('button', 'btn ghost sm', step === 'yukle' && h.yayin && h.yayin.asama ? 'Yayın sürüyor' : 'İptal et'); c.type = 'button';
        c.disabled = step === 'yukle' && !!(h.yayin && h.yayin.asama);
        c.addEventListener('click', async () => {
          if (!confirm('Bu iş iptal edilsin mi?')) return;
          try { const j = await post(`/api/kanal/kart/${cur.id}/hat-iptal`); hatUpdate(j.task); } catch (e) { hatSetErr(box, e.message); }
        });
        kids.push(c);
      } else if (step === 'yukle' && h.yayin && h.yayin.asama === 'acik') {
        kids.push(el('p', 'kn-hat bitti', 'Video herkese açık.'));
      } else {
        let ta = null;
        if (info.note) { ta = el('textarea'); ta.rows = 2; ta.maxLength = 1000; ta.placeholder = info.note; kids.push(ta); }
        const b = el('button', 'btn kn-hatbtn', mine && h.durum === 'bitti' ? info.btn + ' (yeniden)' : info.btn); b.type = 'button';
        b.disabled = busyOther;
        b.addEventListener('click', () => {
          if (step === 'ses') return sendAudio(box, status);
          if (step === 'yukle' && !confirm('Video gizli yüklenecek, 1 saat sonra liste dışı, 2 saat sonra herkese açık olacak. Başlatılsın mı?')) return null;
          return hatSend(step, box, ta ? ta.value.trim() : '');
        });
        kids.push(b);
      }
      kids.push(status);
      const err = el('div', 'alert kn-hat-err'); err.setAttribute('role', 'alert'); err.hidden = true; kids.push(err);
      // Son günlük satırları (yalnızca bu adımın kutusunda)
      if (mine && h.gunluk && h.gunluk.length) {
        const log = el('ul', 'kn-hat-log');
        for (const g of h.gunluk.slice(-4)) log.append(el('li', '', `${g.at ? timeShort(g.at) + ' · ' : ''}${g.metin}`));
        kids.push(log);
      }
      box.replaceChildren(...kids);
    }
    if (!$('[data-kn-pane="final"]').hidden) finalUi();
    refresh();
  }

  // Hat çalışırken pano ve açık kart kendiliğinden yenilenir
  const poll = (() => {
    let timer = null;
    const need = () => tasks.some((t) => hatActive(t.hat));
    async function tick() {
      timer = null;
      if (!need()) return;
      if (!document.hidden) {
        try {
          const j = await (await api(`/api/kanal/${CH}/kartlar`)).json();
          tasks = j.tasks; render();
          const t = cur && tasks.find((x) => x.id === cur.id);
          if (t) merge(t);
        } catch { /* sonraki turda yeniden denenir */ }
      }
      timer = setTimeout(tick, 15000);
    }
    return { kick() { if (!timer) timer = setTimeout(tick, 15000); } };
  })();
  // Sunucudaki kart değiştiyse (hat yazdıysa) açık pencereye işlenir; kaydedilmemiş değişiklik varsa yalnızca hat durumu alınır
  function merge(t) {
    const changed = JSON.stringify(cur.hat) !== JSON.stringify(t.hat) || cur.audioSize !== t.audioSize;
    cur.hat = t.hat; cur.folder = t.folder; cur.audioSize = t.audioSize;
    if (!dirty && !saving && t.updatedAt !== cur.updatedAt) {
      if (t.script !== f('script').value) f('script').value = t.script;
      if (t.title !== f('title').value) f('title').value = t.title;
      if (t.seo.description !== f('description').value) f('description').value = t.seo.description;
      chips.hashtags = [...t.seo.hashtags]; chips.tags = [...t.seo.tags]; renderChips();
      Object.assign(cur, { title: t.title, script: t.script, seo: t.seo, stage: t.stage, publish: t.publish, hasThumb: t.hasThumb, thumbUrl: t.thumbUrl, thumbs: t.thumbs, updatedAt: t.updatedAt, done: t.done });
      f('videoUrl').value = t.publish.videoUrl || '';
      thumbUi(); preview(); refresh();
      if (!$('[data-kn-pane="publish"]').hidden) { readiness(); calendar(); }
    }
    // Yazılan cevap ya da not silinmesin: kutular yalnızca hat durumu değişince yeniden çizilir
    if (changed) renderHat();
  }
  poll.kick();

  // ---------- Final al: ön koşullar ----------
  function finalUi() {
    if (!cur) return;
    const h = cur.hat || {}; const script = !!f('script').value.trim();
    const done = h.adim === 'final' && h.durum === 'bitti';
    const items = [
      [script, '📄', 'Senaryo', script ? 'Kartta senaryo var' : 'Önce senaryo yaz', 'script'],
      [!!cur.audioSize, '🔊', 'Hattaki ses', cur.audioSize ? `${(cur.audioSize / 1048576).toFixed(1)} MB gönderildi` : 'Ses sekmesinden hatta gönder', 'voice'],
      [done, '🎬', 'Final video', done ? (h.mesaj || 'final.mp4 hazır') : 'Henüz alınmadı', ''],
    ];
    $('[data-kn-final-list]').replaceChildren(...items.map(([ok, ic, name, sub, tab]) => {
      const r = el('div', 'kn-ritem' + (ok ? ' ok' : '')); r.append(el('i', '', ok ? '✓' : ic));
      const t = el('div'); t.append(el('b', '', name), el('small', '', sub)); r.append(t);
      if (tab) { const b = el('button', '', `${NAMES[tab]} →`); b.type = 'button'; b.addEventListener('click', () => openTab(tab)); r.append(b); }
      return r;
    }));
    $('[data-kn-final-folder]').textContent = cur.folder ? `Klasör: ${cur.folder}` : 'Klasör, videoHatti işi ilk aldığında açılır.';
  }

  // ---------- Yayınla: hazırlık ve takvim ----------
  function readiness() {
    const d = liveDone();
    const items = [
      ['script', '📄', 'Senaryo yazıldı', d.script ? `${fmt(f('script').value.trim().split(/\s+/).length)} kelime` : 'Henüz senaryo yok'],
      ['voice', '🔊', 'Ses hazır', d.voice ? (cur.voice.audioName || 'Bağlantı eklendi') : 'Henüz ses yok'],
      ['thumbnail', '🖼', 'Kapak hazır', d.thumbnail ? 'Kapak eklendi' : 'Bu kartta kapak yok'],
      ['seo', '≡', 'SEO hazır', d.seo ? `${chips.tags.length} etiket, ${chips.hashtags.length} hashtag` : 'Açıklama boş'],
    ];
    const n = items.filter(([k]) => d[k]).length;
    $('[data-kn-ring]').style.setProperty('--p', String(n * 25));
    $('[data-kn-ring-n]').textContent = `${n}/4`;
    $('[data-kn-ready-h]').textContent = n === 4 ? 'Yayına hazır' : n ? 'Yolda' : 'Başlanmadı';
    $('[data-kn-ready-list]').replaceChildren(...items.map(([k, ic, name, sub]) => {
      const r = el('div', 'kn-ritem' + (d[k] ? ' ok' : '')); r.append(el('i', '', d[k] ? '✓' : ic));
      const t = el('div'); t.append(el('b', '', name), el('small', '', sub));
      const b = el('button', '', `${NAMES[k]} →`); b.type = 'button'; b.addEventListener('click', () => openTab(k));
      r.append(t, b); return r;
    }));
    const w = $('[data-kn-when]'); const un = $('[data-kn-unschedule]');
    w.textContent = cur.publish.at ? `Planlanan yayın: ${whenText(cur.publish.at)}` : 'Bir gün seç, sonra saati ayarla.';
    un.hidden = !cur.publish.at;
  }
  let calMonth = new Date();
  function calendar() {
    const box = $('[data-kn-cal]');
    const y = calMonth.getFullYear(); const m = calMonth.getMonth();
    const head = el('div', 'kn-cal-h'); const prev = el('button', '', '‹'); const next = el('button', '', '›'); prev.type = next.type = 'button';
    prev.setAttribute('aria-label', 'Önceki ay'); next.setAttribute('aria-label', 'Sonraki ay');
    prev.addEventListener('click', () => { calMonth = new Date(y, m - 1, 1); calendar(); });
    next.addEventListener('click', () => { calMonth = new Date(y, m + 1, 1); calendar(); });
    const label = calMonth.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
    const nav = el('span'); nav.append(prev, document.createTextNode(' '), next);
    head.append(el('span', '', label[0].toLocaleUpperCase('tr-TR') + label.slice(1)), nav);
    const g = el('div', 'kn-cal-g');
    for (const d of ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz']) g.append(el('span', '', d));
    const offset = (new Date(y, m, 1).getDay() + 6) % 7;
    for (let i = 0; i < offset; i++) g.append(el('span'));
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const sel = cur.publish.at ? new Date(cur.publish.at) : null;
    const days = new Date(y, m + 1, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const day = new Date(y, m, d); const b = el('button', '', String(d)); b.type = 'button';
      b.disabled = day < today;
      if (day.getTime() === today.getTime()) b.classList.add('today');
      if (sel && sel.getFullYear() === y && sel.getMonth() === m && sel.getDate() === d) { b.classList.add('sel'); b.setAttribute('aria-pressed', 'true'); }
      b.setAttribute('aria-label', day.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' }));
      b.addEventListener('click', () => schedule(day));
      g.append(b);
    }
    box.replaceChildren(head, g);
  }
  function schedule(day) {
    const [hh, mm] = ($('[data-kn-time]').value || '18:00').split(':').map(Number);
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh || 0, mm || 0);
    cur.publish.at = at.getTime(); markDirty(); calendar(); readiness(); renderHat();
  }
  $('[data-kn-time]').addEventListener('change', () => { if (cur && cur.publish.at) schedule(new Date(cur.publish.at)); });
  $('[data-kn-unschedule]').addEventListener('click', () => { cur.publish.at = null; markDirty(); calendar(); readiness(); renderHat(); });

  // Adres #kart-12 ise o kart açılır
  const m = /^#kart-(\d+)(?:-(script|voice|thumbnail|seo|final|publish))?$/.exec(location.hash);
  if (m && tasks.some((t) => t.id === Number(m[1]))) openEditor(Number(m[1])).then(() => { if (m[2]) openTab(m[2]); });
})();
