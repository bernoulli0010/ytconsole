'use strict';
// Thumbnail analizi sayfası (yalnızca yöneticiler)
(function () {
  const root = document.querySelector('[data-th]');
  if (!root) return;
  const $ = (s) => document.querySelector(s);
  const el = {
    drop: $('[data-th-drop]'), file: $('[data-th-file]'), preview: $('[data-th-preview]'), dropEmpty: $('[data-th-dropempty]'),
    url: $('[data-th-url]'), fetch: $('[data-th-fetch]'), title: $('[data-th-title]'), desc: $('[data-th-desc]'),
    go: $('[data-th-go]'), goLabel: $('[data-th-golabel]'), error: $('[data-th-error]'), ok: $('[data-th-ok]'),
    out: $('[data-th-out]'), view: $('[data-th-view]'), newBtn: $('[data-th-new]'), histBtn: $('[data-th-history]'),
    imgDlg: $('[data-th-imgdlg]'), big: $('[data-th-big]'), histDlg: $('[data-th-histdlg]'), histList: $('[data-th-histlist]'),
    search: $('[data-th-search]'), q: $('[data-th-q]'), results: $('[data-th-results]'),
  };
  const emptyHtml = el.out.innerHTML;
  const HIST_KEY = 'th-history';
  const HIST_MAX = 12;
  // image: { kind: 'file', data, small } ya da { kind: 'video', id, thumb, small }
  let image = null;
  let busy = false;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const show = (node, on) => { if (node) node.hidden = !on; };
  function setError(msg) { el.error.textContent = msg || ''; show(el.error, !!msg); }
  function setOk(msg) { el.ok.textContent = msg || ''; show(el.ok, !!msg); }

  async function api(url, opts) {
    const res = await fetch(url, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opts });
    let data = {};
    try { data = await res.json(); } catch { /* yoksay */ }
    if (!res.ok) throw new Error(data.error || 'Bir sorun oluştu. Tekrar dene.');
    return data;
  }

  // ---------- Görsel seçimi ----------
  function setImage(img) {
    image = img;
    const src = img ? (img.kind === 'file' ? img.data : img.thumb) : '';
    if (src) el.preview.src = src; else el.preview.removeAttribute('src');
    show(el.preview, !!src);
    show(el.dropEmpty, !src);
    el.view.disabled = !src;
  }

  function loadBitmap(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Görsel açılamadı. JPG, PNG ya da WEBP bir dosya seç.')); };
      img.src = url;
    });
  }
  function toJpeg(img, maxW, maxH, q) {
    const r = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * r));
    c.height = Math.max(1, Math.round(img.naturalHeight * r));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  }
  async function useFile(file) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return setError('Yalnızca JPG, PNG ya da WEBP görsel yükleyebilirsin.');
    if (file.size > 20 * 1024 * 1024) return setError('Görsel çok büyük (en fazla 20 MB).');
    setError('');
    try {
      const img = await loadBitmap(file);
      setImage({ kind: 'file', data: toJpeg(img, 1280, 1280, 0.9), small: toJpeg(img, 320, 320, 0.75) });
    } catch (e) { setError(e.message); }
  }

  el.file.addEventListener('change', () => { useFile(el.file.files[0]); el.file.value = ''; });
  el.drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.file.click(); } });
  ['dragenter', 'dragover'].forEach((t) => el.drop.addEventListener(t, (e) => { e.preventDefault(); el.drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => el.drop.addEventListener(t, () => el.drop.classList.remove('over')));
  el.drop.addEventListener('drop', (e) => { e.preventDefault(); useFile(e.dataTransfer.files[0]); });
  document.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData ? e.clipboardData.items : [])].find((i) => i.type.startsWith('image/'));
    if (item) { e.preventDefault(); useFile(item.getAsFile()); }
  });

  function useVideo(v) {
    setImage({ kind: 'video', id: v.id, thumb: v.thumb, small: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg` });
    if (v.title) el.title.value = v.title;
  }
  async function fetchVideo() {
    const url = el.url.value.trim();
    if (!url) return setError('Bir YouTube video linki gir.');
    setError('');
    el.fetch.disabled = true;
    try {
      const d = await api('/api/thumbnail/video', { method: 'POST', body: JSON.stringify({ url }) });
      useVideo(d.video);
    } catch (e) { setError(e.message); } finally { el.fetch.disabled = false; }
  }
  el.fetch.addEventListener('click', fetchVideo);
  el.url.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fetchVideo(); } });

  // ---------- Thumbnail arama ----------
  if (el.search) {
    el.search.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = el.q.value.trim();
      if (q.length < 2) return;
      el.results.innerHTML = '<li class="th-r-msg">Aranıyor...</li>';
      try {
        const d = await api('/api/thumbnail/ara?' + new URLSearchParams({ q }), { method: 'GET' });
        if (!d.videos.length) { el.results.innerHTML = '<li class="th-r-msg">Sonuç bulunamadı.</li>'; return; }
        el.results.innerHTML = d.videos.map((v, i) => `<li><button type="button" data-i="${i}" title="Bu thumbnail'ı analiz için seç">
          <img src="${esc(v.thumb)}" alt="" loading="lazy"><b>${esc(v.title)}</b><small>${esc(v.channel)}</small></button></li>`).join('');
        el.results.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
          const v = d.videos[Number(b.dataset.i)];
          useVideo({ id: v.id, title: v.title, thumb: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` });
          el.drop.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }));
      } catch (err) { el.results.innerHTML = `<li class="th-r-msg">${esc(err.message)}</li>`; }
    });
  }

  // ---------- Sonuç ----------
  const ICONS = {
    viralite: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    netlik: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    fikir: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7"/>',
    merak: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    duygu: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    elicit: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    enigmatic: '<path d="M12 3a7 7 0 0 0-7 7v10l2.5-2 2.5 2 2-2 2 2 2.5-2 2.5 2V10a7 7 0 0 0-7-7z"/><path d="M9.5 10h.01M14.5 10h.01"/>',
    provocative: '<path d="M4 5h16v11H8l-4 4z"/><path d="M12 8v4M12 14h.01"/>',
    intriguing: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    ominous: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  };
  const icon = (k) => `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[k] || ICONS.netlik}</svg>`;
  const tone = (s) => (s >= 4 ? 'good' : s >= 3 ? 'mid' : 'bad');
  const badge = (s) => `<span class="th-score ${tone(s)}" aria-label="${s} / 5 puan"><b>${s}</b><small>/5</small></span>`;

  function card(it) {
    return `<article class="card th-item">
      <header class="th-item-h"><span class="th-ico">${icon(it.key)}</span>
        <span class="th-item-t"><b>${esc(it.name)}${it.tr ? ` <span class="muted">(${esc(it.tr)})</span>` : ''}</b><small>Skor</small></span>${badge(it.score)}</header>
      <div class="th-why"><small>Neden</small><p>${esc(it.reason)}</p></div>
    </article>`;
  }

  function render(r) {
    const list = (title, arr, cls) => (arr && arr.length ? `<div class="th-list ${cls}"><b>${title}</b><ul>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');
    el.out.innerHTML = `
      <p class="th-ai">Bu analiz yapay zekâ tarafından oluşturuldu; hatalı ya da eksik olabilir. Kararlarını yalnızca buna dayandırma.</p>
      <article class="card th-hero">
        <span class="th-ico big">${icon('merak')}</span>
        <div class="th-hero-t"><b>Ana Öneri</b><p>${esc(r.advice)}</p></div>
        <span class="th-overall ${tone(r.overall)}"><b>${String(r.overall).replace('.', ',')}</b><small>/5</small></span>
      </article>
      ${(r.strengths && r.strengths.length) || (r.improvements && r.improvements.length) ? `<div class="th-lists">${list('Güçlü yanlar', r.strengths, 'plus')}${list('Geliştirilebilir', r.improvements, 'minus')}</div>` : ''}
      ${r.groups.map((g) => `<h2 class="th-gh">${esc(g.name)} <span class="muted">(${esc(g.sub)})</span></h2>
        <div class="th-cards">${g.items.map(card).join('')}</div>`).join('')}`;
  }

  // ---------- Geçmiş ----------
  function readHistory() {
    try { const a = JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
  }
  function saveHistory(entry) {
    let list = [entry, ...readHistory()].slice(0, HIST_MAX);
    // Depolama dolarsa en eski kayıtları atarak yeniden dene
    while (list.length) {
      try { localStorage.setItem(HIST_KEY, JSON.stringify(list)); return; } catch { list = list.slice(0, -1); }
    }
  }
  function openHistory() {
    const list = readHistory();
    el.histList.innerHTML = list.length
      ? list.map((h, i) => `<li><button type="button" data-i="${i}"><img src="${esc(h.small)}" alt="">
          <span><b>${esc(h.title || 'Başlıksız thumbnail')}</b><small>${new Date(h.at).toLocaleString('tr-TR')} · ${String(h.result.overall).replace('.', ',')}/5</small></span></button></li>`).join('')
      : '<li class="th-r-msg">Henüz kaydedilmiş analiz yok.</li>';
    el.histList.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const h = list[Number(b.dataset.i)];
      el.title.value = h.title || '';
      el.desc.value = h.desc || '';
      setImage(h.video ? { kind: 'video', id: h.video, thumb: h.thumb || h.small, small: h.small } : { kind: 'file', data: h.small, small: h.small });
      render(h.result);
      setOk('');
      el.histDlg.close();
    }));
    el.histDlg.showModal();
  }
  el.histBtn.addEventListener('click', openHistory);

  // ---------- Diyaloglar ----------
  el.view.addEventListener('click', () => {
    if (!image) return;
    el.big.src = image.kind === 'file' ? image.data : image.thumb;
    el.imgDlg.showModal();
  });
  document.querySelectorAll('[data-th-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  [el.imgDlg, el.histDlg].forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  el.newBtn.addEventListener('click', () => {
    if (busy) return;
    setImage(null);
    el.url.value = ''; el.title.value = ''; el.desc.value = ''; $('[data-th-answer]').value = '';
    el.out.innerHTML = emptyHtml;
    setError(''); setOk('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  function finish(result) {
    render(result);
    setOk('Analiz başarıyla tamamlandı.');
    saveHistory({
      at: Date.now(), title: el.title.value.trim(), desc: el.desc.value.trim(), small: image ? image.small : '',
      video: image && image.kind === 'video' ? image.id : '', thumb: image && image.kind === 'video' ? image.thumb : '', result,
    });
    if (window.innerWidth < 900) el.out.scrollIntoView({ behavior: 'smooth' });
  }

  // ---------- Anahtarsız yol: claude.ai sohbetine kopyala-yapıştır ----------
  const mark = (btn, text) => {
    const old = btn.dataset.label || (btn.dataset.label = btn.textContent);
    btn.textContent = text;
    btn.classList.add('done');
    setTimeout(() => { btn.textContent = old; btn.classList.remove('done'); }, 2500);
  };
  // Panoya yalnızca PNG yazılabildiği için görsel tuvalde PNG'ye çevrilir
  function pngBlob(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png');
      };
      img.onerror = () => reject(new Error('img'));
      img.src = src;
    });
  }
  const copyImg = $('[data-th-copyimg]');
  copyImg.addEventListener('click', async () => {
    if (!image) return setError('Önce bir thumbnail yükle ya da YouTube linki gir.');
    setError('');
    const src = image.kind === 'file' ? image.data
      : `/api/thumbnail/gorsel?${new URLSearchParams({ id: image.id, s: /maxresdefault/.test(image.thumb) ? 'maxresdefault' : 'hqdefault' })}`;
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('yok');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob(src) })]);
      mark(copyImg, 'Görsel kopyalandı ✓');
    } catch {
      setError('Görsel panoya kopyalanamadı. "Küçük resmi gör" ile aç, görsele sağ tıklayıp "Resmi kopyala" de.');
    }
  });

  const copyPrompt = $('[data-th-copyprompt]');
  copyPrompt.addEventListener('click', async () => {
    setError('');
    show(promptBox, false);
    const req = api('/api/thumbnail/komut', { method: 'POST', body: JSON.stringify({ title: el.title.value.trim(), description: el.desc.value.trim() }) })
      .then((d) => d.prompt);
    req.catch(() => {});
    try {
      // Komut sunucudan gelirken tıklama izni kaybolmasın diye panoya söz (promise) olarak yazılır
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('yok');
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': req.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      mark(copyPrompt, 'Komut kopyalandı ✓');
    } catch {
      // Tarayıcı izin vermezse komutu seçili hâlde göster, kullanıcı Ctrl+C ile kopyalasın
      try {
        promptBox.value = await req;
        show(promptBox, true);
        promptBox.focus();
        promptBox.select();
        setError('Komut otomatik kopyalanamadı. Aşağıda seçili duruyor: Ctrl+C ile kopyala.');
      } catch (e) { setError(e.message); }
    }
  });
  const promptBox = $('[data-th-promptbox]');

  const answer = $('[data-th-answer]');
  const showBtn = $('[data-th-show]');
  showBtn.addEventListener('click', async () => {
    const text = answer.value.trim();
    if (!text) return setError('Önce Claude\'un cevabını yapıştır.');
    setError(''); setOk('');
    showBtn.disabled = true;
    try {
      const d = await api('/api/thumbnail/cevap', { method: 'POST', body: JSON.stringify({ text }) });
      finish(d.result);
      answer.value = '';
    } catch (e) { setError(e.message); } finally { showBtn.disabled = false; }
  });

  // ---------- Analiz ----------
  el.go.addEventListener('click', async () => {
    if (busy) return;
    if (!image) return setError('Önce bir thumbnail yükle ya da YouTube linki gir.');
    setError(''); setOk('');
    busy = true;
    el.go.disabled = true;
    el.goLabel.textContent = 'Analiz ediliyor...';
    el.out.classList.add('busy');
    const body = { title: el.title.value.trim(), description: el.desc.value.trim() };
    if (image.kind === 'video') { body.videoId = image.id; body.thumb = image.thumb; } else body.image = image.data;
    try {
      const d = await api('/api/thumbnail/analiz', { method: 'POST', body: JSON.stringify(body) });
      finish(d.result);
    } catch (e) {
      setError(e.message);
    } finally {
      busy = false;
      el.go.disabled = false;
      el.goLabel.textContent = 'Thumbnail analiz et';
      el.out.classList.remove('busy');
    }
  });
}());
