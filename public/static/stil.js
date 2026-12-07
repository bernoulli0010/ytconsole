'use strict';
// Video stil çıkarıcı sayfası (yalnızca yöneticiler)
// YouTube storyboard karelerini keser, sahne değişimi ve renk ölçümlerini tarayıcıda yapar,
// Claude için zaman damgalı kare tabloları hazırlar ve sonucu SKILL.md / zip olarak verir.
(function () {
  const root = document.querySelector('[data-st]');
  if (!root) return;
  const $ = (s) => document.querySelector(s);
  const el = {
    url: $('[data-st-url]'), fetch: $('[data-st-fetch]'), file: $('[data-st-file]'), fileDrop: $('[data-st-filedrop]'), vid: $('[data-st-vid]'), tr: $('[data-st-tr]'),
    go: $('[data-st-go]'), goLabel: $('[data-st-golabel]'), error: $('[data-st-error]'), ok: $('[data-st-ok]'),
    out: $('[data-st-out]'), copies: $('[data-st-copies]'), copyPrompt: $('[data-st-copyprompt]'), promptBox: $('[data-st-promptbox]'),
    answer: $('[data-st-answer]'), show: $('[data-st-show]'), newBtn: $('[data-st-new]'), histBtn: $('[data-st-history]'),
    imgDlg: $('[data-st-imgdlg]'), big: $('[data-st-big]'), histDlg: $('[data-st-histdlg]'), histList: $('[data-st-histlist]'),
  };
  const emptyHtml = el.out.innerHTML;
  const copiesEmpty = el.copies.innerHTML;
  const HIST_KEY = 'st-history';
  const HIST_MAX = 15;
  const MAX_FRAMES = 60; // Claude'a gönderilen en fazla kare
  const PER_SHEET = 30; // bir tablodaki kare

  // cur: { video, sb, frames: [{ t, change, canvas }], metrics, sheets: [dataUrl], picked: [index] }
  let cur = null;
  let last = null; // son sonuç: { result, skill, video }
  let busy = false;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const show = (node, on) => { if (node) node.hidden = !on; };
  function setError(msg) { el.error.textContent = msg || ''; show(el.error, !!msg); }
  function setOk(msg) { el.ok.textContent = msg || ''; show(el.ok, !!msg); }
  const fmt = (s) => {
    s = Math.max(0, Math.round(s));
    const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const ss = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(ss).padStart(2, '0');
  };
  const pct = (x) => Math.round(x * 1000) / 10;

  async function api(url, opts) {
    const res = await fetch(url, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opts });
    let data = {};
    try { data = await res.json(); } catch { /* yoksay */ }
    if (!res.ok) throw new Error(data.error || 'Bir sorun oluştu. Tekrar dene.');
    return data;
  }

  // ---------- Storyboard ----------
  function loadImg(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Kare görselleri yüklenemedi. Tekrar dene.'));
      img.src = src;
    });
  }

  // srcs: yer iminin YouTube sekmesinde indirdiği görseller (data: adresleri); yoksa sunucu vekili kullanılır
  async function cutFrames(sb, duration, srcs) {
    const imgs = [];
    // Aynı anda en fazla 4 görsel indir
    for (let i = 0; i < sb.sheets.length; i += 4) {
      const part = await Promise.all(sb.sheets.slice(i, i + 4).map((u, k) => loadImg(srcs ? srcs[i + k] : '/api/stil/kare?' + new URLSearchParams({ u }))));
      imgs.push(...part);
      el.out.querySelector('[data-st-prog]') && (el.out.querySelector('[data-st-prog]').textContent = `Kareler yükleniyor... ${imgs.length}/${sb.sheets.length}`);
    }
    const per = sb.cols * sb.rows;
    const frames = [];
    for (let i = 0; i < sb.count; i++) {
      const img = imgs[Math.floor(i / per)];
      const k = i % per;
      const x = (k % sb.cols) * sb.w;
      const y = Math.floor(k / sb.cols) * sb.h;
      if (!img || x + sb.w > img.naturalWidth || y + sb.h > img.naturalHeight) break;
      const c = document.createElement('canvas');
      c.width = sb.w; c.height = sb.h;
      c.getContext('2d').drawImage(img, x, y, sb.w, sb.h, 0, 0, sb.w, sb.h);
      const t = i * sb.interval;
      if (duration && t > duration) break;
      frames.push({ t, canvas: c, change: false });
    }
    return frames;
  }

  // ---------- Ölçümler ----------
  function rgbToHsv(r, g, b) {
    const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); const d = mx - mn;
    let h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return [h, mx ? d / mx : 0, mx / 255];
  }
  const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

  function measure(frames, sb, duration) {
    const W = 48; const H = Math.max(8, Math.round(48 * sb.h / sb.w));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const bins = new Map(); // palet: 3 bit/kanal
    let lumSum = 0; let satSum = 0; let pxCount = 0; let warm = 0; let colored = 0; let contrastSum = 0; let textHeavy = 0;
    let prevHist = null; let prevGray = null;
    frames.forEach((f) => {
      ctx.drawImage(f.canvas, 0, 0, W, H);
      const d = ctx.getImageData(0, 0, W, H).data;
      const hist = new Float32Array(64);
      const gray = new Float32Array(W * H);
      let fl = 0; let fl2 = 0;
      for (let i = 0, p = 0; i < d.length; i += 4, p++) {
        const r = d[i]; const g = d[i + 1]; const b = d[i + 2];
        const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        gray[p] = l; fl += l; fl2 += l * l;
        hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]++;
        const [h, s, v] = rgbToHsv(r, g, b);
        satSum += s; lumSum += l; pxCount++;
        if (s > 0.25 && v > 0.2) { colored++; if (h < 70 || h > 320) warm++; }
        const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
        const e = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 };
        e.n++; e.r += r; e.g += g; e.b += b;
        bins.set(key, e);
      }
      const n = W * H;
      for (let k = 0; k < 64; k++) hist[k] /= n;
      const mean = fl / n;
      contrastSum += Math.sqrt(Math.max(0, fl2 / n - mean * mean));
      // Kenar yoğunluğu: yazı ve grafik ağırlıklı karelerde yüksektir
      let edges = 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const p = y * W + x;
        if (Math.abs(gray[p + 1] - gray[p - 1]) + Math.abs(gray[p + W] - gray[p - W]) > 90) edges++;
      }
      if (edges / ((W - 2) * (H - 2)) > 0.14) textHeavy++;
      if (prevHist) {
        let hd = 0; for (let k = 0; k < 64; k++) hd += Math.abs(hist[k] - prevHist[k]);
        // Değişen piksel oranı: karanlık ya da sade karelerde de çalışır
        let moved = 0; for (let p = 0; p < n; p++) if (Math.abs(gray[p] - prevGray[p]) > 30) moved++;
        f.change = moved / n > 0.2 || hd / 2 > 0.3;
      }
      prevHist = hist; prevGray = gray;
    });

    const step = sb.interval || (duration / Math.max(1, frames.length));
    const dur = duration || frames.length * step;
    const gaps = Math.max(1, frames.length - 1);
    const changes = frames.filter((f) => f.change).length;
    const rate = (list) => (list.length ? pct(list.filter((f) => f.change).length / list.length) : 0);
    const moves = frames.slice(1);
    const q = [0, 1, 2, 3].map((i) => rate(moves.filter((f) => f.t > dur * i / 4 && f.t <= dur * (i + 1) / 4)));

    // Palet: en sık renk kutularını al, birbirine çok yakın olanları birleştir
    const sorted = [...bins.values()].sort((a, b) => b.n - a.n).map((e) => ({ n: e.n, r: e.r / e.n, g: e.g / e.n, b: e.b / e.n }));
    const pal = [];
    for (const e of sorted) {
      const near = pal.find((p) => Math.hypot(p.r - e.r, p.g - e.g, p.b - e.b) < 60);
      if (near) near.n += e.n; else if (pal.length < 12) pal.push({ ...e });
    }
    pal.sort((a, b) => b.n - a.n);

    return {
      frames: frames.length, step: Math.round(step * 100) / 100, duration: Math.round(dur),
      changes, changeRate: pct(changes / gaps), avgHold: Math.round((dur / (changes + 1)) * 10) / 10,
      perMin: Math.round((changes / Math.max(0.1, dur / 60)) * 10) / 10,
      openRate: rate(moves.filter((f) => f.t <= 30)), quarters: q,
      brightness: pct(lumSum / pxCount / 255), saturation: pct(satSum / pxCount), contrast: pct(Math.min(1, contrastSum / frames.length / 128)),
      warm: colored ? pct(warm / colored) : 0, textHeavy: pct(textHeavy / frames.length), vertical: sb.h > sb.w,
      palette: pal.slice(0, 8).map((p) => ({ hex: hex(p.r, p.g, p.b), pct: pct(p.n / pxCount) })),
    };
  }

  // ---------- Claude için kare tabloları ----------
  function pickFrames(frames) {
    if (frames.length <= MAX_FRAMES) return frames.map((_, i) => i);
    // İlk 6 kare (açılış) her zaman; kalanlar eşit aralıkla
    const head = Math.min(6, frames.length);
    const out = [];
    for (let i = 0; i < head; i++) out.push(i);
    const rest = MAX_FRAMES - head;
    for (let k = 0; k < rest; k++) out.push(head + Math.round(k * (frames.length - 1 - head) / Math.max(1, rest - 1)));
    return [...new Set(out)];
  }

  function buildSheets(frames, picked, vertical) {
    const tw = vertical ? 144 : 256; const th = vertical ? 256 : 144;
    const cols = vertical ? 10 : 6;
    const sheets = [];
    for (let s = 0; s < picked.length; s += PER_SHEET) {
      const part = picked.slice(s, s + PER_SHEET);
      const rows = Math.ceil(part.length / cols);
      const gap = 4;
      const c = document.createElement('canvas');
      c.width = cols * tw + (cols + 1) * gap; c.height = rows * th + (rows + 1) * gap;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.imageSmoothingQuality = 'high';
      part.forEach((fi, k) => {
        const x = gap + (k % cols) * (tw + gap); const y = gap + Math.floor(k / cols) * (th + gap);
        ctx.drawImage(frames[fi].canvas, x, y, tw, th);
        const label = fmt(frames[fi].t);
        ctx.font = 'bold 15px Arial, sans-serif';
        const lw = ctx.measureText(label).width + 10;
        ctx.fillStyle = 'rgba(0,0,0,.78)'; ctx.fillRect(x, y, lw, 21);
        ctx.fillStyle = '#fff'; ctx.fillText(label, x + 5, y + 16);
      });
      sheets.push(c.toDataURL('image/jpeg', 0.86));
    }
    return sheets;
  }

  // ---------- Görünüm ----------
  function renderVideo(v) {
    el.vid.innerHTML = `<img src="${esc(v.thumb)}" alt=""><span><b>${esc(v.title)}</b><small>${esc(v.channel)}${v.duration ? ' · ' + fmt(v.duration) : ''}</small></span>`;
    show(el.vid, true);
  }

  function metricCards(m) {
    const card = (k, v, note) => `<div class="st-m"><small>${k}</small><b>${v}</b>${note ? `<span>${note}</span>` : ''}</div>`;
    return `<div class="st-ms">
      ${card('Kare', m.frames, `${String(m.step).replace('.', ',')} sn arayla`)}
      ${card('Sahne değişimi', m.changes, `%${String(m.changeRate).replace('.', ',')} aralıkta`)}
      ${card('Ortalama çekim', `≈${String(m.avgHold).replace('.', ',')} sn`, `dakikada ${String(m.perMin).replace('.', ',')}`)}
      ${card('İlk 30 sn', `%${String(m.openRate).replace('.', ',')}`, 'değişim oranı')}
      ${card('Parlaklık', `%${Math.round(m.brightness)}`, `kontrast %${Math.round(m.contrast)}`)}
      ${card('Doygunluk', `%${Math.round(m.saturation)}`, `sıcak renk %${Math.round(m.warm)}`)}
    </div>
    <div class="st-pal">${m.palette.map((p) => `<span title="${p.hex} · %${p.pct}"><i style="background:${p.hex}"></i>${p.hex}</span>`).join('')}</div>
    <div class="st-q"><small>Çeyreklere göre tempo</small>${m.quarters.map((q, i) => `<span><i style="height:${Math.max(4, q)}%"></i><b>${i + 1}. çeyrek</b><em>%${Math.round(q)}</em></span>`).join('')}</div>`;
  }

  let view = localStorage.getItem('st-view') === 'grid' ? 'grid' : 'strip';
  function renderBoard() {
    const { frames, metrics, video, sb } = cur;
    const chip = (t) => `<span class="st-chip">${esc(t)}</span>`;
    const sheetsN = sb.sheets ? sb.sheets.length : 0;
    const mode = (k, icon, title, sub) => `<button type="button" class="st-mode${view === k ? ' on' : ''}" data-mode="${k}" aria-pressed="${view === k}">
        <span class="st-mode-i">${icon}</span><span><b>${title}</b><small>${sub}</small></span><i aria-hidden="true"></i></button>`;
    el.out.innerHTML = `
      <article class="card st-card">
        <header class="st-top">
          <div><b class="st-title">Video storyboard</b>
            <div class="st-sub">${video.id ? `<span class="st-chip acc">${esc(video.id)}</span><a href="https://www.youtube.com/watch?v=${esc(video.id)}" target="_blank" rel="noopener noreferrer">YouTube'da aç ↗</a>` : `<span class="st-chip acc">Yerel dosya</span>`}</div></div>
          <button class="btn sm" type="button" data-st-allzip>⤓ Tüm kareleri zip olarak indir</button>
        </header>
        <div class="st-chips">${[video.duration ? fmt(video.duration) + ' süre' : '', frames.length + ' kare', String(metrics.step).replace('.', ',') + ' sn kare aralığı', sheetsN ? sheetsN + ' parça' : '', cur.sheets.length + ' Claude tablosu'].filter(Boolean).map(chip).join('')}</div>
        <small class="st-lbl">Görünüm modu</small>
        <div class="st-modes">
          ${mode('strip', '▤', 'Film şeridi', 'Kareleri yatay şeritte kaydır')}
          ${mode('grid', '▦', 'Parça görünümü', 'Tüm kareler ızgarada, değişenler işaretli')}
        </div>
      </article>
      <article class="card st-card st-view">
        <header class="st-vh">
          <div><small class="st-lbl">${view === 'strip' ? 'Şerit' : 'Izgara'}</small><b>${view === 'strip' ? 'Film şeridi' : 'Parça görünümü'}</b>
            <span>${frames.length} kare · kırmızı çerçeve: görüntünün değiştiği kare</span></div>
          ${view === 'strip' ? '<div class="st-nav"><button type="button" class="st-arrow" data-st-prev aria-label="Geri">‹</button><button type="button" class="st-arrow" data-st-next aria-label="İleri">›</button></div>' : ''}
        </header>
        <div class="${view === 'strip' ? 'st-strip' : 'st-board'} ${metrics.vertical ? 'v' : ''}" data-st-board></div>
        <p class="st-note">${cur.source === 'file' ? 'Kareler video dosyasından tarayıcında çıkarıldı' : "Kareler YouTube'un düşük çözünürlüklü önizleme görselleridir"}: ${String(metrics.step).replace('.', ',')} saniyeden kısa çekimler arada kaybolabilir. Müzik ve ses karelerden anlaşılmaz.</p>
      </article>
      <article class="card st-card">
        <header class="st-h"><b>Ölçümler</b><small>Karelerden tarayıcında hesaplandı</small></header>
        ${metricCards(metrics)}
      </article>
      <div data-st-result></div>`;
    const board = el.out.querySelector('[data-st-board]');
    frames.forEach((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-f' + (f.change ? ' cut' : '');
      b.title = fmt(f.t) + (f.change ? ' · sahne değişti' : '');
      const c = f.canvas.cloneNode();
      c.getContext('2d').drawImage(f.canvas, 0, 0);
      b.append(c);
      const s = document.createElement('small'); s.textContent = fmt(f.t); b.append(s);
      b.addEventListener('click', () => { el.big.src = f.canvas.toDataURL('image/jpeg', 0.92); el.imgDlg.showModal(); });
      board.append(b);
    });
    el.out.querySelectorAll('[data-mode]').forEach((btn) => btn.addEventListener('click', () => {
      if (view === btn.dataset.mode) return;
      view = btn.dataset.mode;
      try { localStorage.setItem('st-view', view); } catch { /* yoksay */ }
      const keep = el.out.querySelector('[data-st-result]').innerHTML;
      renderBoard();
      el.out.querySelector('[data-st-result]').innerHTML = keep;
      if (last) renderResult(last.result, last.skill, true);
    }));
    const page = (dir) => board.scrollBy({ left: dir * board.clientWidth * 0.9, behavior: 'smooth' });
    const prev = el.out.querySelector('[data-st-prev]');
    if (prev) { prev.addEventListener('click', () => page(-1)); el.out.querySelector('[data-st-next]').addEventListener('click', () => page(1)); }
    el.out.querySelector('[data-st-allzip]').addEventListener('click', () => {
      const pad = (n) => String(n).padStart(4, '0');
      const files = frames.map((f, i) => ({ name: `kareler/${pad(i + 1)}_${fmt(f.t).replace(/:/g, '-')}.jpg`, data: dataUrlBytes(f.canvas.toDataURL('image/jpeg', 0.9)) }));
      const base = (video.id || 'video') + '-storyboard';
      save(zip(files.map((x) => ({ ...x, name: `${base}/${x.name}` }))), `${base}.zip`);
    });
  }

  function renderCopies() {
    el.copies.innerHTML = cur.sheets.map((_, i) => `<button class="btn sm ghost" type="button" data-i="${i}">${cur.sheets.length > 1 ? `${i + 1}. tabloyu kopyala` : 'Kare tablosunu kopyala'}</button>`).join('');
    el.copies.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => copySheet(b, Number(b.dataset.i))));
  }

  // Kareler hazır olunca ölçüm, tablo ve görünüm burada kurulur (YouTube ya da dosya)
  async function useFrames(video, sb, frames, source) {
    if (frames.length < 4) throw new Error('Bu videodan yeterli kare alınamadı.');
    progress('Kareler ölçülüyor...');
    await new Promise((r) => setTimeout(r, 30));
    const metrics = measure(frames, sb, video.duration);
    const picked = pickFrames(frames);
    cur = { video, sb, frames, metrics, picked, source, sheets: buildSheets(frames, picked, metrics.vertical) };
    last = null;
    renderVideo(video);
    renderBoard();
    renderCopies();
    if (el.go) el.go.disabled = false;
    setOk(`Storyboard hazır: ${frames.length} kare. Claude'a ${picked.length} kare, ${cur.sheets.length} tabloda gidecek.`);
  }
  const progress = (t) => { const n = el.out.querySelector('[data-st-prog]'); if (n) n.textContent = t; };
  const loading = (t) => { el.out.innerHTML = `<div class="card th-empty"><b data-st-prog>${esc(t)}</b><span>Storyboard kareleri hazırlanıyor.</span></div>`; };
  function fail(e) {
    cur = null;
    el.out.innerHTML = emptyHtml;
    el.copies.innerHTML = copiesEmpty;
    setError(e.message);
  }

  // YouTube kareleri vermezse (sunucu engeli) başlık ve kanal burada tutulur, dosyadan çıkarılan karelerle birleşir
  let ytMeta = null;

  async function fetchVideo() {
    const url = el.url.value.trim();
    if (!url) return setError('Bir YouTube video linki gir.');
    if (busy) return;
    setError(''); setOk('');
    busy = true; el.fetch.disabled = true; if (el.go) el.go.disabled = true;
    loading('Video bilgisi alınıyor...');
    try {
      const d = await api('/api/stil/video', { method: 'POST', body: JSON.stringify({ url }) });
      renderVideo(d.video);
      if (!d.sb) {
        ytMeta = d.video;
        cur = null;
        el.copies.innerHTML = copiesEmpty;
        el.out.innerHTML = `<div class="card th-empty st-blocked"><b>Kareler YouTube'dan alınamadı</b>
          <span>${esc(d.reason)} Soldaki "Storyboard al" yer imi düğmesini kullan: YouTube'da videoyu açıp yer imine tıkla. Ya da videoyu dosya olarak yükle; başlık ve kanal bilgisi bu videodan kullanılır.</span>
          <button class="btn sm" type="button" data-st-pick>Video dosyası seç</button></div>`;
        el.out.querySelector('[data-st-pick]').addEventListener('click', () => el.file.click());
        el.fileDrop.classList.add('over');
        return;
      }
      ytMeta = null;
      progress('Kareler yükleniyor...');
      await useFrames(d.video, d.sb, await cutFrames(d.sb, d.video.duration), 'yt');
    } catch (e) { fail(e); } finally { busy = false; el.fetch.disabled = false; }
  }
  el.fetch.addEventListener('click', fetchVideo);
  el.url.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fetchVideo(); } });

  // ---------- Yer imi düğmesi (YouTube sekmesinden storyboard) ----------
  // Yer imi kullanıcının açık YouTube sekmesinde çalışır: oynatıcıdaki storyboard bilgisini okur, kare görsellerini
  // orada (kullanıcının kendi bağlantısıyla) indirir, bu sayfayı açar ve görselleri postMessage ile iletir.
  // Sunucu YouTube'a ya da görsellere istek atmaz; yalnızca storyboard tanımını doğrular.
  const YT_ORIGINS = ['https://www.youtube.com', 'https://m.youtube.com', 'https://youtube.com'];
  const bm = $('[data-st-bm]');
  if (bm) {
    const O = JSON.stringify(location.origin);
    const code = `(async()=>{const O=${O};const q=(s)=>document.querySelector(s);const m=q('#movie_player')||q('#shorts-player');`
      + `let p=m&&m.getPlayerResponse&&m.getPlayerResponse();if(!p||!p.storyboards)p=window.ytInitialPlayerResponse;`
      + `const r=p&&p.storyboards&&p.storyboards.playerStoryboardSpecRenderer;`
      + `if(!r){alert('Storyboard bulunamadı. Bir YouTube video sayfasında çalıştır.');return;}const d=p.videoDetails||{};`
      + `const w=window.open(O+'/video-stil#bm','_blank');if(!w){alert('Açılır pencere engellendi. Bu site için açılır pencerelere izin ver.');return;}`
      + `const [b,...l]=r.spec.split('|');const L=l.length-1;const x=l[L].split('#');const n=Math.ceil(+x[2]/(+x[3]*+x[4]));const u=[];`
      + `for(let i=0;i<n&&i<60;i++)u.push(b.replace('$L',String(L)).replace('$N',x[6].replace('$M',String(i)))+(x[7]?'&sigh='+x[7]:''));`
      + `const rd=(z)=>new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=no;f.readAsDataURL(z);});`
      + `let sh=null;try{sh=await Promise.all(u.map((v)=>fetch(v).then((y)=>{if(!y.ok)throw 0;return y.blob();}).then(rd)));}catch(e){sh=null;}`
      + `const g={type:'st-data',spec:r.spec,id:d.videoId,title:d.title,author:d.author,length:d.lengthSeconds,sheets:sh};`
      + `const s=()=>{try{w.postMessage(g,O);}catch(e){}};addEventListener('message',(e)=>{if(e.origin===O&&e.data&&e.data.type==='st-ready')s();});s();})()`;
    bm.href = 'javascript:' + encodeURI(code);
    bm.addEventListener('click', (e) => { e.preventDefault(); setError('Bu düğmeye burada tıklama: yer imleri çubuğuna sürükle, sonra YouTube\'da videoyu açıp oradan tıkla.'); });
  }

  // Storyboard tanımını sunucuda doğrulatır, kareleri keser ve gösterir
  async function loadFromSpec(o, srcs) {
    if (busy) return;
    setError(''); setOk('');
    busy = true; el.fetch.disabled = true; if (el.go) el.go.disabled = true;
    loading('Storyboard okunuyor...');
    try {
      const d = await api('/api/stil/tanim', { method: 'POST', body: JSON.stringify({ spec: o.spec, id: o.id, title: o.title, author: o.author, length: o.length }) });
      const ok = Array.isArray(srcs) && srcs.length === d.sb.sheets.length && srcs.every((x) => typeof x === 'string' && /^data:image\/(jpeg|webp|png);base64,/.test(x));
      el.url.value = `https://www.youtube.com/watch?v=${d.video.id}`;
      renderVideo(d.video);
      progress('Kareler yükleniyor...');
      await useFrames(d.video, d.sb, await cutFrames(d.sb, d.video.duration, ok ? srcs : null), 'yt');
    } catch (e) { fail(e); } finally { busy = false; el.fetch.disabled = false; }
  }

  // Yeni yer imi: #bm ile açılır, YouTube sekmesinden gelen veriyi bekler
  let bmTimer = null;
  let bmDone = false;
  window.addEventListener('message', (e) => {
    if (bmDone || !YT_ORIGINS.includes(e.origin)) return;
    const g = e.data;
    if (!g || g.type !== 'st-data' || typeof g.spec !== 'string') return;
    bmDone = true;
    clearInterval(bmTimer);
    loadFromSpec(g, g.sheets);
  });
  function waitBookmark() {
    history.replaceState(null, '', location.pathname);
    loading('YouTube sekmesinden kareler bekleniyor...');
    const start = Date.now();
    const ping = () => {
      if (bmDone) return clearInterval(bmTimer);
      if (window.opener) { try { window.opener.postMessage({ type: 'st-ready' }, '*'); } catch { /* yoksay */ } }
      if (Date.now() - start > 30000) {
        clearInterval(bmTimer);
        fail(new Error('YouTube sekmesinden veri gelmedi. YouTube sekmesini kapatmadan yer imine yeniden tıkla.'));
      }
    };
    bmTimer = setInterval(ping, 500);
    ping();
  }

  // Eski yer imi: #sb=... (bilgi adreste gelir, kareler sunucu vekiliyle yüklenir)
  function fromHash() {
    if (location.hash === '#bm') return waitBookmark();
    const m = /^#sb=(.+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname);
    let o;
    try { o = JSON.parse(decodeURIComponent(m[1])); } catch { return setError('Yer iminden gelen bilgi okunamadı. Tekrar dene.'); }
    loadFromSpec(o, null);
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();

  // ---------- Video dosyasından kare çıkarma (tamamen tarayıcıda; dosya hiçbir yere yüklenmez) ----------
  const MAX_FILE_FRAMES = 150;
  function waitEvent(node, ok, ms) {
    return new Promise((resolve, reject) => {
      const done = (fn, v) => { clearTimeout(t); node.removeEventListener(ok, on); node.removeEventListener('error', er); fn(v); };
      const on = () => done(resolve);
      const er = () => done(reject, new Error('Video açılamadı. Tarayıcının oynatabildiği bir dosya seç (MP4 / H.264 önerilir).'));
      const t = setTimeout(() => done(reject, new Error('Video okunurken zaman aşımı oldu. Başka bir dosya dene.')), ms);
      node.addEventListener(ok, on);
      node.addEventListener('error', er);
    });
  }
  async function framesFromFile(file) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    const src = URL.createObjectURL(file);
    v.src = src;
    try {
      await waitEvent(v, 'loadeddata', 20000);
      const D = v.duration;
      if (!Number.isFinite(D) || D <= 0) throw new Error('Videonun süresi okunamadı. Başka bir dosya dene.');
      if (!v.videoWidth) throw new Error('Videoda görüntü bulunamadı.');
      const r = 320 / Math.max(v.videoWidth, v.videoHeight);
      const w = Math.round(v.videoWidth * r); const h = Math.round(v.videoHeight * r);
      const step = Math.max(0.5, D / MAX_FILE_FRAMES);
      const frames = [];
      for (let t = 0; t < D - 0.05; t += step) {
        v.currentTime = Math.max(0.05, t);
        await waitEvent(v, 'seeked', 8000);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(v, 0, 0, w, h);
        frames.push({ t, canvas: c, change: false });
        if (frames.length % 10 === 0) progress(`Kareler çıkarılıyor... ${Math.round((t / D) * 100)}%`);
      }
      return { frames, sb: { w, h, interval: Math.round(step * 100) / 100 }, duration: D };
    } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(src); }
  }
  async function useFile(file) {
    if (!file || busy) return;
    if (!/^video\//.test(file.type) && !/\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name)) return setError('Bir video dosyası seç (MP4, MOV, WEBM).');
    setError(''); setOk('');
    busy = true; el.fetch.disabled = true; if (el.go) el.go.disabled = true;
    el.fileDrop.classList.remove('over');
    loading('Video açılıyor...');
    try {
      const { frames, sb, duration } = await framesFromFile(file);
      const base = ytMeta || { id: '', title: file.name.replace(/\.[^.]+$/, ''), channel: 'Yerel dosya', description: '', keywords: [], thumb: '' };
      const video = { ...base, duration: Math.round(duration) };
      if (!video.thumb) video.thumb = frames[Math.min(frames.length - 1, 3)].canvas.toDataURL('image/jpeg', 0.7);
      await useFrames(video, sb, frames, 'file');
    } catch (e) { fail(e); } finally { busy = false; el.fetch.disabled = false; }
  }
  el.file.addEventListener('change', () => { useFile(el.file.files[0]); el.file.value = ''; });
  ['dragenter', 'dragover'].forEach((t) => el.fileDrop.addEventListener(t, (e) => { e.preventDefault(); el.fileDrop.classList.add('over'); }));
  el.fileDrop.addEventListener('dragleave', () => el.fileDrop.classList.remove('over'));
  el.fileDrop.addEventListener('drop', (e) => { e.preventDefault(); el.fileDrop.classList.remove('over'); useFile(e.dataTransfer.files[0]); });

  // ---------- Sonuç ----------
  function payload(extra) {
    const v = cur ? cur.video : (last && last.video) || {};
    return {
      video: { id: v.id, title: v.title, channel: v.channel, duration: v.duration, description: v.description, keywords: v.keywords },
      metrics: cur ? cur.metrics : (last && last.metrics), sheets: cur ? cur.sheets.length : 1, transcript: el.tr.value.trim(), ...extra,
    };
  }

  function renderResult(r, skill, noScroll) {
    const box = el.out.querySelector('[data-st-result]') || (() => { el.out.innerHTML = '<div data-st-result></div>'; return el.out.querySelector('[data-st-result]'); })();
    const p = (title, text) => (text ? `<div class="st-sec"><b>${title}</b><p>${esc(text)}</p></div>` : '');
    const list = (title, arr, cls) => (arr && arr.length ? `<div class="th-list ${cls}"><b>${title}</b><ul>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');
    box.innerHTML = `
      <p class="th-ai">Bu çözümleme yapay zekâ tarafından düşük çözünürlüklü önizleme karelerinden çıkarıldı; hatalı ya da eksik olabilir. Skill'i kullanmadan önce gözden geçir.</p>
      <article class="card th-hero">
        <div class="th-hero-t"><b>${esc(r.name)}</b><p>${esc(r.summary)}</p></div>
      </article>
      <article class="card st-card st-skill">
        <header class="st-h"><b>Claude Code skill'i</b><small>${esc(r.name)}/SKILL.md</small></header>
        <div class="st-acts">
          <button class="btn sm" type="button" data-st-zip>Skill klasörünü indir (.zip)</button>
          <button class="btn sm ghost" type="button" data-st-md>SKILL.md indir</button>
          <button class="btn sm ghost" type="button" data-st-copymd>SKILL.md kopyala</button>
        </div>
        <ol class="st-install">
          <li>Zip'i aç. İçinden <code>${esc(r.name)}</code> klasörü çıkar.</li>
          <li>Klasörü projendeki <code>.claude\\skills\\</code> içine koy (yalnızca o projede çalışır) ya da <code>%USERPROFILE%\\.claude\\skills\\</code> içine koy (tüm projelerde çalışır).</li>
          <li>Claude Code'u yeniden başlat. "Bu stilde bir senaryo yaz" dediğinde skill kendiliğinden devreye girer; elle çağırmak için <code>/${esc(r.name)}</code> yaz.</li>
        </ol>
        <details class="st-pre"><summary>SKILL.md önizleme</summary><pre>${esc(skill)}</pre></details>
      </article>
      <h2 class="th-gh">Görsel dil</h2>
      <article class="card st-card">
        ${r.visual.palette.length ? `<div class="st-pal big">${r.visual.palette.map((x) => `<span><i style="background:${esc(x.hex)}"></i><b>${esc(x.hex)}</b>${esc(x.role)}</span>`).join('')}</div>` : ''}
        ${p('Işık ve ton', r.visual.lighting)}${p('Çerçeveleme ve kompozisyon', r.visual.framing)}${p('Kamera', r.visual.camera)}
        ${p('Tipografi ve ekran yazıları', r.visual.typography)}${p('Grafik ve efektler', r.visual.graphics)}${p('Mekân ve özne', r.visual.setting)}
      </article>
      <h2 class="th-gh">Kurgu</h2>
      <article class="card st-card">
        ${p('Tempo', r.editing.pacing)}${p('Açılış', r.editing.opening)}${p('Geçişler', r.editing.transitions)}${p('Ara görüntü', r.editing.broll)}
        ${r.editing.structure.length ? `<div class="st-sec"><b>Bölüm yapısı</b><table class="st-tbl"><tbody>${r.editing.structure.map((x) => `<tr><td>${esc(x.time)}</td><td><b>${esc(x.part)}</b><br>${esc(x.note)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        ${p('Anlatım', r.narration)}
      </article>
      <div class="th-lists">${list('Yap', r.do, 'plus')}${list('Yapma', r.dont, 'minus')}</div>
      ${r.unknowns.length ? `<div class="th-list"><b>Belirlenemeyenler</b><ul>${r.unknowns.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}`;
    box.querySelector('[data-st-zip]').addEventListener('click', downloadZip);
    box.querySelector('[data-st-md]').addEventListener('click', () => save(new Blob([skillText()], { type: 'text/markdown' }), 'SKILL.md'));
    const cp = box.querySelector('[data-st-copymd]');
    cp.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(skillText()); mark(cp, 'Kopyalandı ✓'); } catch { setError('Kopyalanamadı. Önizlemeyi açıp elle kopyala.'); }
    });
    if (!noScroll) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Referans kareler yoksa (geçmişten açıldıysa) SKILL.md'deki referans satırı çıkarılır
  const hasRefs = () => !!(cur && cur.sheets && cur.sheets.length && last && cur.video.id === last.video.id);
  const skillText = () => (hasRefs() ? last.skill : last.skill.split('\n').filter((l) => !l.includes('`referans/`')).join('\n'));

  function finish(d) {
    last = { result: d.result, skill: d.skill, video: cur ? cur.video : (last && last.video), metrics: cur ? cur.metrics : null };
    renderResult(d.result, d.skill);
    setOk('Skill hazır. Aşağıdan indirebilirsin.');
    saveHistory({ at: Date.now(), video: last.video, metrics: last.metrics, result: d.result, skill: d.skill });
  }

  // ---------- Dosya indirme (zip: sıkıştırmasız, harici kütüphane yok) ----------
  function save(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder();
    const parts = []; const central = []; let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name); const data = f.data; const crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
      h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const size = central.reduce((n, p) => n + p.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, size, true); e.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
  }
  const dataUrlBytes = (u) => { const b = atob(u.split(',')[1]); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
  function downloadZip() {
    if (!last) return;
    const name = last.result.name;
    const files = [{ name: `${name}/SKILL.md`, data: new TextEncoder().encode(skillText()) }];
    if (hasRefs()) cur.sheets.forEach((s, i) => files.push({ name: `${name}/referans/kareler-${i + 1}.jpg`, data: dataUrlBytes(s) }));
    save(zip(files), `${name}.zip`);
  }

  // ---------- Geçmiş ----------
  function readHistory() {
    try { const a = JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
  }
  function saveHistory(entry) {
    let list = [entry, ...readHistory()].slice(0, HIST_MAX);
    while (list.length) {
      try { localStorage.setItem(HIST_KEY, JSON.stringify(list)); return; } catch { list = list.slice(0, -1); }
    }
  }
  el.histBtn.addEventListener('click', () => {
    const list = readHistory();
    el.histList.innerHTML = list.length
      ? list.map((h, i) => `<li><button type="button" data-i="${i}"><img src="${esc(h.video && h.video.thumb)}" alt="">
          <span><b>${esc(h.result.name)}</b><small>${esc(h.video && h.video.title)} · ${new Date(h.at).toLocaleString('tr-TR')}</small></span></button></li>`).join('')
      : '<li class="th-r-msg">Henüz kaydedilmiş skill yok.</li>';
    el.histList.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const h = list[Number(b.dataset.i)];
      cur = null;
      last = { result: h.result, skill: h.skill, video: h.video, metrics: h.metrics };
      if (h.video) renderVideo(h.video);
      el.copies.innerHTML = copiesEmpty;
      if (el.go) el.go.disabled = true;
      el.out.innerHTML = '';
      renderResult(h.result, h.skill);
      setOk(''); setError('');
      el.histDlg.close();
    }));
    el.histDlg.showModal();
  });

  document.querySelectorAll('[data-st-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));
  [el.imgDlg, el.histDlg].forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  el.newBtn.addEventListener('click', () => {
    if (busy) return;
    cur = null; last = null; ytMeta = null;
    el.url.value = ''; el.tr.value = ''; el.answer.value = '';
    show(el.vid, false); show(el.promptBox, false);
    el.copies.innerHTML = copiesEmpty;
    if (el.go) el.go.disabled = true;
    el.out.innerHTML = emptyHtml;
    setError(''); setOk('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // ---------- Anahtarsız yol ----------
  const mark = (btn, text) => {
    const old = btn.dataset.label || (btn.dataset.label = btn.textContent);
    btn.textContent = text;
    btn.classList.add('done');
    setTimeout(() => { btn.textContent = old; btn.classList.remove('done'); }, 2500);
  };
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
  async function copySheet(btn, i) {
    if (!cur) return;
    setError('');
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('yok');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob(cur.sheets[i]) })]);
      mark(btn, 'Kopyalandı ✓');
    } catch {
      // Pano izni yoksa tabloyu indir: sohbete sürükleyip bırakılabilir
      save(new Blob([dataUrlBytes(cur.sheets[i])], { type: 'image/jpeg' }), `kareler-${i + 1}.jpg`);
      setError('Görsel panoya kopyalanamadı, dosya olarak indirildi. İndirilen görseli Claude sohbetine sürükle.');
    }
  }

  el.copyPrompt.addEventListener('click', async () => {
    if (!cur) return setError('Önce bir video getir.');
    setError('');
    show(el.promptBox, false);
    const req = api('/api/stil/komut', { method: 'POST', body: JSON.stringify(payload()) }).then((d) => d.prompt);
    req.catch(() => {});
    try {
      if (!navigator.clipboard || !window.ClipboardItem) throw new Error('yok');
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': req.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      mark(el.copyPrompt, 'Komut kopyalandı ✓');
    } catch {
      try {
        el.promptBox.value = await req;
        show(el.promptBox, true);
        el.promptBox.focus();
        el.promptBox.select();
        setError('Komut otomatik kopyalanamadı. Aşağıda seçili duruyor: Ctrl+C ile kopyala.');
      } catch (e) { setError(e.message); }
    }
  });

  el.show.addEventListener('click', async () => {
    const text = el.answer.value.trim();
    if (!text) return setError('Önce Claude\'un cevabını yapıştır.');
    if (!cur && !last) return setError('Önce bir video getir.');
    setError(''); setOk('');
    el.show.disabled = true;
    try {
      finish(await api('/api/stil/cevap', { method: 'POST', body: JSON.stringify(payload({ text })) }));
      el.answer.value = '';
    } catch (e) { setError(e.message); } finally { el.show.disabled = false; }
  });

  // ---------- Doğrudan çözümleme (ANTHROPIC_API_KEY varsa) ----------
  if (el.go) {
    el.go.addEventListener('click', async () => {
      if (busy || !cur) return;
      setError(''); setOk('');
      busy = true; el.go.disabled = true;
      el.goLabel.textContent = 'Çözümleniyor...';
      try {
        finish(await api('/api/stil/analiz', { method: 'POST', body: JSON.stringify(payload({ images: cur.sheets })) }));
      } catch (e) { setError(e.message); } finally {
        busy = false; el.go.disabled = false; el.goLabel.textContent = 'Stili çıkar';
      }
    });
  }
}());
