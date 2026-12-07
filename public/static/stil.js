'use strict';
// Video stil çıkarıcı sayfası (yalnızca yöneticiler)
// YouTube storyboard karelerini keser, sahne değişimi ve renk ölçümlerini tarayıcıda yapar,
// Claude için zaman damgalı kare tabloları hazırlar ve sonucu SKILL.md / zip olarak verir.
(function () {
  const root = document.querySelector('[data-st]');
  if (!root) return;
  const $ = (s) => document.querySelector(s);
  const el = {
    url: $('[data-st-url]'), fetch: $('[data-st-fetch]'), vid: $('[data-st-vid]'), tr: $('[data-st-tr]'),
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

  async function cutFrames(sb, duration) {
    const imgs = [];
    // Aynı anda en fazla 4 görsel indir
    for (let i = 0; i < sb.sheets.length; i += 4) {
      const part = await Promise.all(sb.sheets.slice(i, i + 4).map((u) => loadImg('/api/stil/kare?' + new URLSearchParams({ u }))));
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
      perMin: Math.round((changes / Math.max(1, dur / 60)) * 10) / 10,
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
    el.vid.innerHTML = `<img src="${esc(v.thumb)}" alt=""><span><b>${esc(v.title)}</b><small>${esc(v.channel)} · ${fmt(v.duration)}</small></span>`;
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

  function renderBoard() {
    const { frames, metrics } = cur;
    el.out.innerHTML = `
      <article class="card st-card">
        <header class="st-h"><b>Storyboard</b><small>${frames.length} kare · kırmızı çerçeve: görüntünün değiştiği kare</small></header>
        ${metricCards(metrics)}
        <div class="st-board ${metrics.vertical ? 'v' : ''}" data-st-board></div>
        <p class="st-note">Kareler YouTube'un önizleme görselleridir: düşük çözünürlüklüdür ve ${String(metrics.step).replace('.', ',')} saniyeden kısa çekimler arada kaybolabilir. Müzik ve ses karelerden anlaşılmaz.</p>
      </article>
      <div data-st-result></div>`;
    const board = el.out.querySelector('[data-st-board]');
    frames.forEach((f, i) => {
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
      if (i === 0) b.classList.add('first');
    });
  }

  function renderCopies() {
    el.copies.innerHTML = cur.sheets.map((_, i) => `<button class="btn sm ghost" type="button" data-i="${i}">${cur.sheets.length > 1 ? `${i + 1}. tabloyu kopyala` : 'Kare tablosunu kopyala'}</button>`).join('');
    el.copies.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => copySheet(b, Number(b.dataset.i))));
  }

  async function fetchVideo() {
    const url = el.url.value.trim();
    if (!url) return setError('Bir YouTube video linki gir.');
    if (busy) return;
    setError(''); setOk('');
    busy = true; el.fetch.disabled = true; if (el.go) el.go.disabled = true;
    el.out.innerHTML = '<div class="card th-empty"><b data-st-prog>Video bilgisi alınıyor...</b><span>Storyboard kareleri hazırlanıyor.</span></div>';
    try {
      const d = await api('/api/stil/video', { method: 'POST', body: JSON.stringify({ url }) });
      renderVideo(d.video);
      el.out.querySelector('[data-st-prog]').textContent = 'Kareler yükleniyor...';
      const frames = await cutFrames(d.sb, d.video.duration);
      if (frames.length < 4) throw new Error('Bu videodan yeterli kare alınamadı.');
      el.out.querySelector('[data-st-prog]').textContent = 'Kareler ölçülüyor...';
      await new Promise((r) => setTimeout(r, 30));
      const metrics = measure(frames, d.sb, d.video.duration);
      const picked = pickFrames(frames);
      cur = { video: d.video, sb: d.sb, frames, metrics, picked, sheets: buildSheets(frames, picked, metrics.vertical) };
      last = null;
      renderBoard();
      renderCopies();
      if (el.go) el.go.disabled = false;
      setOk(`Storyboard hazır: ${frames.length} kare. Claude'a ${picked.length} kare, ${cur.sheets.length} tabloda gidecek.`);
    } catch (e) {
      cur = null;
      el.out.innerHTML = emptyHtml;
      el.copies.innerHTML = copiesEmpty;
      setError(e.message);
    } finally { busy = false; el.fetch.disabled = false; }
  }
  el.fetch.addEventListener('click', fetchVideo);
  el.url.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fetchVideo(); } });

  // ---------- Sonuç ----------
  function payload(extra) {
    const v = cur ? cur.video : (last && last.video) || {};
    return {
      video: { id: v.id, title: v.title, channel: v.channel, duration: v.duration, description: v.description, keywords: v.keywords },
      metrics: cur ? cur.metrics : (last && last.metrics), sheets: cur ? cur.sheets.length : 1, transcript: el.tr.value.trim(), ...extra,
    };
  }

  function renderResult(r, skill) {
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
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
    cur = null; last = null;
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
