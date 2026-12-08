'use strict';
// Ses stüdyosu: seslendirme, klonlama, tasarım. Sunucu Fish Audio'ya aracılık eder.
(() => {
  const root = document.querySelector('[data-ses]');
  if (!root) return;
  const $ = (s) => root.querySelector(s);
  const on = root.dataset.on === '1';
  const MAX_BYTES = Number(root.dataset.max) || 2000;
  // Küçük parçalar: Fish her isteği sunucunun 55 sn sınırından çok önce bitirsin.
  const PART_BYTES = Math.min(600, MAX_BYTES - 100);
  const MIN_PART_BYTES = 150;
  const CLIP_SEC = 60;
  const enc = new TextEncoder();
  const bytes = (s) => enc.encode(s).length;
  const fmt = (n) => n.toLocaleString('tr-TR');

  // ---------- Ortak yardımcılar ----------
  function show(el, msg) { el.textContent = msg || ''; el.hidden = !msg; }
  async function errorOf(res) {
    try { const j = await res.json(); if (j && j.error) return j.error; } catch { /* JSON değil */ }
    if (res.status === 413) return 'Dosya çok büyük.';
    if (res.status === 404) return 'Oturumun kapanmış olabilir. Sayfayı yenile.';
    return `Sunucu hatası (${res.status}).`;
  }
  async function api(url, opts) {
    let res;
    try { res = await fetch(url, opts); } catch { throw new Error('Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.'); }
    if (!res.ok) { const e = new Error(await errorOf(res)); e.status = res.status; throw e; }
    return res;
  }
  const busy = (btn, yes) => { btn.disabled = yes; };

  // ---------- Sekmeler ----------
  const tabs = [...root.querySelectorAll('[data-ses-tab]')];
  function openTab(name, focus) {
    for (const t of tabs) {
      const sel = t.dataset.sesTab === name;
      t.setAttribute('aria-selected', sel ? 'true' : 'false');
      t.tabIndex = sel ? 0 : -1;
      if (sel && focus) t.focus();
    }
    for (const p of root.querySelectorAll('[data-ses-panel]')) p.hidden = p.dataset.sesPanel !== name;
    if (name === 'list' && !listLoaded) loadVoices();
    if (name === 'lib' && !libLoaded) search();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => openTab(t.dataset.sesTab));
    t.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      openTab(tabs[(i + d + tabs.length) % tabs.length].dataset.sesTab, true);
    });
  });

  // ---------- Seçili ses, favoriler, ortak oynatıcı ----------
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* gizli sekme */ } },
  };
  const slim = (v) => ({ id: v.id, title: v.title, author: v.author || '', cover: v.cover || '', sample: v.sample || '', tags: v.tags || [], uses: v.uses || 0, likes: v.likes || 0, licensed: !!v.licensed, description: v.description || '' });
  let current = store.get('ses.secili', null);
  let favs = store.get('ses.favoriler', []);
  if (!Array.isArray(favs)) favs = [];
  const TAGS = {};
  for (const b of root.querySelectorAll('[data-tag]')) TAGS[b.dataset.tag] = b.textContent;

  // Tek bir oynatıcı: yeni örnek başlayınca öncekini durdurur.
  const player = new Audio();
  player.preload = 'none';
  let playingBtn = null;
  const resetBtn = (b) => { if (b) { b.classList.remove('on'); b.setAttribute('aria-label', b.dataset.label); b.textContent = '▶'; } };
  player.addEventListener('ended', () => { resetBtn(playingBtn); playingBtn = null; });
  player.addEventListener('error', () => { resetBtn(playingBtn); playingBtn = null; });
  function togglePlay(btn, url) {
    if (playingBtn === btn) { player.pause(); resetBtn(btn); playingBtn = null; return; }
    resetBtn(playingBtn);
    player.src = url;
    player.play().catch(() => {});
    playingBtn = btn;
    btn.classList.add('on'); btn.textContent = '❚❚'; btn.setAttribute('aria-label', 'Durdur');
  }

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function avatar(v) {
    const a = el('span', 'ses-av');
    if (v.cover) { const img = el('img'); img.src = v.cover; img.alt = ''; img.loading = 'lazy'; img.onerror = () => img.remove(); a.append(img); }
    else a.textContent = (v.title || '?').trim().charAt(0).toLocaleUpperCase('tr-TR');
    return a;
  }
  const isFav = (id) => favs.some((f) => f.id === id);
  function toggleFav(v) {
    favs = isFav(v.id) ? favs.filter((f) => f.id !== v.id) : [slim(v), ...favs].slice(0, 60);
    store.set('ses.favoriler', favs);
    for (const b of root.querySelectorAll(`[data-fav="${v.id}"]`)) setFavBtn(b, v.id);
    renderFavs();
  }
  function setFavBtn(b, id) {
    const on = isFav(id);
    b.textContent = on ? '★' : '☆';
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function setCurrent(v) {
    current = v ? slim(v) : null;
    store.set('ses.secili', current);
    renderCurrent();
    for (const c of root.querySelectorAll('[data-card]')) c.classList.toggle('sel', !!current && c.dataset.card === current.id);
  }
  const curBox = $('[data-ses-current]');
  const resetVoice = $('[data-ses-reset]');
  function renderCurrent() {
    curBox.replaceChildren();
    const v = current || { title: 'Varsayılan ses', author: 'Fish Audio seçer' };
    const info = el('div', 'ses-card-info');
    info.append(el('b', '', v.title), el('span', 'muted small', v.author ? (current ? `${v.author}` : v.author) : ''));
    curBox.append(avatar(v), info);
    if (current && current.sample) {
      const pb = el('button', 'ses-play', '▶');
      pb.type = 'button'; pb.dataset.label = `${v.title} örneğini dinle`; pb.setAttribute('aria-label', pb.dataset.label);
      pb.addEventListener('click', () => togglePlay(pb, current.sample));
      curBox.append(pb);
    }
    resetVoice.hidden = !current;
  }
  resetVoice.addEventListener('click', () => setCurrent(null));
  $('[data-ses-open-lib]').addEventListener('click', () => openTab('lib', true));

  // Kütüphane ve favoriler için ses kartı
  function voiceCard(v) {
    const card = el('article', 'ses-card');
    card.dataset.card = v.id;
    if (current && current.id === v.id) card.classList.add('sel');
    const head = el('div', 'ses-card-head');
    const info = el('div', 'ses-card-info');
    const title = el('b', '', v.title);
    info.append(title, el('span', 'muted small', v.author ? `· ${v.author}` : ''));
    head.append(avatar(v), info);
    if (v.sample) {
      const pb = el('button', 'ses-play', '▶');
      pb.type = 'button'; pb.dataset.label = `${v.title} örneğini dinle`; pb.setAttribute('aria-label', pb.dataset.label);
      pb.addEventListener('click', () => togglePlay(pb, v.sample));
      head.append(pb);
    }
    card.append(head);
    if (v.description) card.append(el('p', 'ses-card-desc', v.description));
    const tags = el('div', 'ses-tags');
    if (v.licensed) tags.append(el('span', 'ses-tag lic', 'Lisanslı'));
    for (const t of v.tags || []) tags.append(el('span', 'ses-tag', TAGS[t] || t));
    if (tags.childNodes.length) card.append(tags);
    const foot = el('div', 'ses-card-foot');
    foot.append(el('span', 'muted small', `${fmt(v.uses || 0)} kullanım · ♥ ${fmt(v.likes || 0)}`));
    const fav = el('button', 'ses-fav');
    fav.type = 'button'; fav.dataset.fav = v.id; fav.setAttribute('aria-label', `${v.title} favorilere ekle`);
    setFavBtn(fav, v.id);
    fav.addEventListener('click', () => toggleFav(v));
    const use = el('button', 'btn sm', 'Kullan');
    use.type = 'button';
    use.addEventListener('click', () => { setCurrent(v); openTab('tts', true); });
    foot.append(fav, use);
    card.append(foot);
    return card;
  }

  const favBox = $('[data-ses-favs]');
  function renderFavs() {
    favBox.replaceChildren(...(favs.length ? favs.map(voiceCard) : [el('p', 'muted small', 'Henüz favorin yok. Kütüphanede bir sesin yıldızına bas.')]));
  }

  // ---------- Ses kütüphanesi ----------
  const q = $('[data-ses-q]');
  const lang = $('[data-ses-lang]');
  const sort = $('[data-ses-sort]');
  const lic = $('[data-ses-licensed]');
  const cardsBox = $('[data-ses-cards]');
  const libStatus = $('[data-ses-lib-status]');
  const libErr = $('[data-ses-lib-error]');
  const more = $('[data-ses-more]');
  const clear = $('[data-ses-clear]');
  const chips = [...root.querySelectorAll('[data-ses-filters] [data-tag]')];
  let libLoaded = false;
  let libPage = 1;
  let libSeq = 0;
  let qTimer = 0;
  const activeTags = () => chips.filter((c) => c.getAttribute('aria-pressed') === 'true').map((c) => c.dataset.tag);

  for (const c of chips) {
    c.addEventListener('click', () => {
      const on = c.getAttribute('aria-pressed') !== 'true';
      if (on && c.closest('[data-mode="one"]')) for (const o of c.parentElement.querySelectorAll('[data-tag]')) o.setAttribute('aria-pressed', 'false');
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
      search();
    });
  }
  for (const x of [lang, sort, lic]) x.addEventListener('change', () => search());
  q.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(search, 400); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(qTimer); search(); } });
  clear.addEventListener('click', () => {
    for (const c of chips) c.setAttribute('aria-pressed', 'false');
    q.value = ''; lic.checked = false;
    search();
  });
  more.addEventListener('click', () => search(libPage + 1));

  async function search(page = 1) {
    if (!on) return;
    const seq = ++libSeq;
    libLoaded = true;
    show(libErr, '');
    clear.hidden = !(activeTags().length || q.value.trim() || lic.checked);
    libStatus.textContent = 'Sesler aranıyor…';
    more.disabled = true;
    const qs = new URLSearchParams({ q: q.value.trim(), dil: lang.value, sirala: sort.value, sayfa: String(page) });
    const tags = activeTags();
    if (tags.length) qs.set('etiket', tags.join(','));
    if (lic.checked) qs.set('lisansli', '1');
    try {
      const j = await (await api(`/api/ses/kesfet?${qs}`)).json();
      if (seq !== libSeq) return;   // daha yeni bir arama başladı
      libPage = page;
      if (page === 1) cardsBox.replaceChildren();
      cardsBox.append(...(j.voices || []).map(voiceCard));
      if (!cardsBox.childNodes.length) cardsBox.append(el('p', 'muted', 'Bu filtrelere uyan ses bulunamadı. Filtreleri azaltmayı dene.'));
      libStatus.textContent = j.total ? `${fmt(j.total)} ses bulundu` : '';
      more.hidden = !j.more;
    } catch (e) {
      if (seq !== libSeq) return;
      libStatus.textContent = '';
      show(libErr, e.message);
    } finally { if (seq === libSeq) more.disabled = false; }
  }

  // ---------- Kendi seslerin ----------
  const list = $('[data-ses-list]');
  const listStatus = $('[data-ses-list-status]');
  const listErr = $('[data-ses-list-error]');
  let listLoaded = false;
  let voices = [];

  function renderList() {
    list.replaceChildren();
    if (!voices.length) {
      list.append(el('li', 'muted', 'Henüz kendi sesin yok. Klonla ya da tasarla sekmesinden bir ses oluştur.'));
      return;
    }
    for (const v of voices) {
      const li = el('li');
      const st = { trained: 'hazır', training: 'hazırlanıyor', created: 'oluşturuldu', failed: 'başarısız' }[v.state] || v.state;
      const info = el('div');
      info.append(el('b', '', v.title), el('span', 'muted small', [st, v.created ? new Date(v.created).toLocaleDateString('tr-TR') : ''].filter(Boolean).join(' · ')));
      const use = el('button', 'btn ghost sm', 'Kullan');
      use.type = 'button';
      use.addEventListener('click', () => { setCurrent({ id: v.id, title: v.title, author: 'Senin sesin' }); openTab('tts', true); });
      const del = el('button', 'btn danger sm', 'Sil');
      del.type = 'button';
      del.addEventListener('click', () => removeVoice(v, del));
      li.append(info, use, del);
      list.append(li);
    }
  }
  async function loadVoices() {
    if (!on) return;
    show(listErr, '');
    listStatus.textContent = 'Sesler yükleniyor…';
    try {
      const j = await (await api('/api/ses/sesler')).json();
      voices = j.voices || [];
      listLoaded = true;
      renderList();
      listStatus.textContent = `${voices.length} ses`;
    } catch (e) {
      listStatus.textContent = '';
      show(listErr, e.message);
    }
  }
  async function removeVoice(v, btn) {
    if (!confirm(`"${v.title}" sesi Fish Audio hesabından kalıcı olarak silinsin mi? Bu geri alınamaz.`)) return;
    busy(btn, true);
    try {
      await api(`/api/ses/sil/${encodeURIComponent(v.id)}`, { method: 'POST' });
      if (current && current.id === v.id) setCurrent(null);
      await loadVoices();
    } catch (e) { show(listErr, e.message); busy(btn, false); }
  }
  $('[data-ses-refresh]').addEventListener('click', () => loadVoices());

  // ---------- Seslendir ----------
  const text = $('[data-ses-text]');
  const count = $('[data-ses-count]');
  const model = $('[data-ses-model]');
  const speed = $('[data-ses-speed]');
  const speedVal = $('[data-ses-speed-val]');
  const speakBtn = $('[data-ses-speak]');
  const ttsStatus = $('[data-ses-tts-status]');
  const ttsErr = $('[data-ses-tts-error]');
  const ttsOut = $('[data-ses-tts-out]');
  const ttsAudio = $('[data-ses-tts-audio]');
  const ttsDl = $('[data-ses-tts-dl]');
  let ttsUrl = '';

  function updateCount() {
    const t = text.value.trim();
    const b = bytes(t);
    let msg = `${fmt(t.length)} karakter`;
    if (b && model.value === 's3-pro') msg += ` · tahmini maliyet ${(b * 15 / 1e6).toLocaleString('tr-TR', { style: 'currency', currency: 'USD', maximumFractionDigits: 3 })}`;
    count.textContent = msg;
  }
  text.addEventListener('input', updateCount);
  model.addEventListener('change', updateCount);
  speed.addEventListener('input', () => { speedVal.textContent = `${Number(speed.value).toLocaleString('tr-TR', { minimumFractionDigits: 1 })}×`; });

  // ---------- Duygu ve efekt etiketleri ----------
  // [yönerge] imlecin olduğu yere eklenir; <etiket>…</etiket> seçili kelimeleri sarar.
  function insertAt(str, caretOffset) {
    const a = text.selectionStart, b = text.selectionEnd;
    text.focus();
    text.setRangeText(str, a, b, 'end');
    if (caretOffset != null) text.setSelectionRange(a + caretOffset, a + caretOffset);
    text.dispatchEvent(new Event('input'));
  }
  function addCue(cue) {
    const c = cue.replace(/[\[\]<>]/g, '').trim();
    if (!c) return;
    const a = text.selectionStart, v = text.value;
    const before = a > 0 && !/\s$/.test(v.slice(0, a)) ? ' ' : '';
    const after = /^\s/.test(v.slice(text.selectionEnd)) ? '' : ' ';
    insertAt(`${before}[${c}]${after}`);
  }
  function wrap(tag) {
    const a = text.selectionStart, b = text.selectionEnd, sel = text.value.slice(a, b);
    if (sel) insertAt(`<${tag}>${sel}</${tag}>`);
    else insertAt(`<${tag}></${tag}>`, tag.length + 2);   // imleç etiketin içine
  }
  for (const btn of root.querySelectorAll('[data-cue]')) btn.addEventListener('click', () => addCue(btn.dataset.cue));
  for (const btn of root.querySelectorAll('[data-wrap]')) btn.addEventListener('click', () => wrap(btn.dataset.wrap));
  const cueText = $('[data-ses-cue-text]');
  const addCustom = () => { addCue(cueText.value); cueText.value = ''; };
  $('[data-ses-cue-add]').addEventListener('click', addCustom);
  cueText.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } });

  // Parçalara bölünürken açık kalan <etiket> parçanın sonunda kapatılır, sonrakinde yeniden açılır.
  const SCOPED = /<(\/?)(whisper|emphasis|soft|fast|slow|stress|forceful)>/g;
  function balance(parts) {
    let carry = [];
    return parts.map((part) => {
      const open = [...carry];
      const fixed = open.map((t) => `<${t}>`).join('') + part;
      for (const m of part.matchAll(SCOPED)) {
        if (m[1]) { const i = open.lastIndexOf(m[2]); if (i !== -1) open.splice(i, 1); } else open.push(m[2]);
      }
      carry = open;
      return fixed + [...open].reverse().map((t) => `</${t}>`).join('');
    });
  }

  // Uzun metni cümle sınırlarından, her biri PART_BYTES'ı aşmayan parçalara böler.
  function split(t, limit = PART_BYTES) {
    const sentences = t.replace(/\r/g, '').match(/[^.!?…\n]+[.!?…]*["'”’)]*\s*|\n+/g) || [t];
    const parts = [];
    let cur = '';
    const push = () => { if (cur.trim()) parts.push(cur.trim()); cur = ''; };
    for (const s of sentences) {
      if (bytes(cur + s) <= limit) { cur += s; continue; }
      push();
      if (bytes(s) <= limit) { cur = s; continue; }
      for (const w of s.split(/(\s+)/)) {          // tek cümle çok uzunsa kelimelerden böl
        if (bytes(cur + w) > limit) push();
        cur += w;
      }
    }
    push();
    return balance(parts);
  }

  speakBtn.addEventListener('click', async () => {
    show(ttsErr, '');
    const t = text.value.trim();
    if (!t) { show(ttsErr, 'Seslendirilecek metni yaz.'); text.focus(); return; }
    const parts = split(t);
    busy(speakBtn, true);
    const blobs = [];
    try {
      for (let i = 0; i < parts.length; i++) {
        ttsStatus.textContent = parts.length > 1 ? `Seslendiriliyor… ${i + 1}/${parts.length}` : 'Seslendiriliyor…';
        let res;
        try {
          res = await api('/api/ses/seslendir', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: parts[i], voiceId: current ? current.id : '', model: model.value, speed: Number(speed.value) }),
          });
        } catch (e) {
          // Zaman aşımında parçayı yarıya bölüp yeniden dene.
          const half = Math.floor(bytes(parts[i]) / 2);
          const late = e.status === 502 || e.status === 504;
          if (!late || half < MIN_PART_BYTES) throw e;
          const smaller = split(parts[i], half);
          if (smaller.length < 2) throw e;
          parts.splice(i, 1, ...smaller);
          i--;
          continue;
        }
        blobs.push(await res.blob());
      }
      if (ttsUrl) URL.revokeObjectURL(ttsUrl);
      ttsUrl = URL.createObjectURL(new Blob(blobs, { type: 'audio/mpeg' }));
      ttsAudio.src = ttsUrl;
      ttsDl.href = ttsUrl;
      ttsOut.hidden = false;
      ttsStatus.textContent = 'Hazır.';
    } catch (e) {
      ttsStatus.textContent = blobs.length ? `${blobs.length}/${parts.length} parça bitti, kalanı yapılamadı.` : '';
      show(ttsErr, e.message);
    } finally { busy(speakBtn, false); }
  });

  // ---------- Ses kaydını WAV'a çevirme ----------
  // Fish Audio WAV/MP3/FLAC kabul eder; tarayıcı kaydı WEBM olduğu için tek kanallı 22 kHz WAV'a çevrilir.
  async function toWav(blob) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    let buf;
    try { buf = await ctx.decodeAudioData(await blob.arrayBuffer()); } finally { ctx.close(); }
    const rate = 22050;
    const len = Math.min(Math.ceil(buf.duration * rate), CLIP_SEC * rate);
    const off = new OfflineAudioContext(1, len, rate);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const w = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE');
    w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
    out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
    w(36, 'data'); out.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) {
      const v = Math.max(-1, Math.min(1, pcm[i]));
      out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    }
    return { wav: new Blob([out], { type: 'audio/wav' }), seconds: buf.duration };
  }

  async function saveVoice({ name, audio, transcript, kind, consent }) {
    const qs = new URLSearchParams({ ad: name, tur: kind });
    if (consent) qs.set('izin', '1');
    if (transcript) qs.set('metin', transcript);
    const res = await api(`/api/ses/klonla?${qs}`, { method: 'POST', headers: { 'Content-Type': audio.type || 'application/octet-stream' }, body: audio });
    return (await res.json()).voice;
  }

  // ---------- Ses klonla ----------
  const cName = $('[data-ses-clone-name]');
  const cFile = $('[data-ses-clone-file]');
  const cPrev = $('[data-ses-clone-preview]');
  const cText = $('[data-ses-clone-text]');
  const cConsent = $('[data-ses-clone-consent]');
  const cGo = $('[data-ses-clone-go]');
  const cStatus = $('[data-ses-clone-status]');
  const cErr = $('[data-ses-clone-error]');
  const recBtn = $('[data-ses-rec]');
  const recTime = $('[data-ses-rec-time]');
  let sample = null;   // seçilen ya da kaydedilen ses
  let prevUrl = '';
  let rec = null;
  let recTimer = 0;

  function setSample(blob) {
    sample = blob;
    if (prevUrl) URL.revokeObjectURL(prevUrl);
    prevUrl = blob ? URL.createObjectURL(blob) : '';
    cPrev.src = prevUrl;
    cPrev.hidden = !blob;
  }
  cFile.addEventListener('change', () => {
    show(cErr, '');
    const f = cFile.files && cFile.files[0];
    if (f && f.size > 50 * 1024 * 1024) { show(cErr, 'Dosya 50 MB\'tan büyük olamaz.'); cFile.value = ''; return; }
    setSample(f || null);
    recTime.textContent = '';
  });

  function stopRec() { if (rec && rec.state !== 'inactive') rec.stop(); }
  recBtn.addEventListener('click', async () => {
    show(cErr, '');
    if (rec && rec.state === 'recording') { stopRec(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { show(cErr, 'Tarayıcın mikrofon kaydını desteklemiyor. Dosya yükle.'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } }); } catch {
      show(cErr, 'Mikrofona erişilemedi. Tarayıcıda bu siteye mikrofon izni ver.'); return;
    }
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      clearInterval(recTimer);
      stream.getTracks().forEach((t) => t.stop());
      recBtn.textContent = '● Yeniden kaydet';
      recBtn.classList.remove('rec-on');
      cFile.value = '';
      setSample(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
    };
    const start = Date.now();
    rec.start();
    recBtn.textContent = '■ Kaydı bitir';
    recBtn.classList.add('rec-on');
    recTime.textContent = '0 sn';
    recTimer = setInterval(() => {
      const s = Math.floor((Date.now() - start) / 1000);
      recTime.textContent = `${s} sn${s < 10 ? ' (en az 10 sn konuş)' : ''}`;
      if (s >= CLIP_SEC) stopRec();
    }, 500);
  });

  cGo.addEventListener('click', async () => {
    show(cErr, '');
    const name = cName.value.trim();
    if (!name) { show(cErr, 'Sese bir ad ver.'); cName.focus(); return; }
    if (!sample) { show(cErr, 'Bir ses dosyası yükle ya da mikrofonla kaydet.'); return; }
    if (!cConsent.checked) { show(cErr, 'Bu sesi kullanma iznin olduğunu onayla.'); cConsent.focus(); return; }
    busy(cGo, true);
    try {
      cStatus.textContent = 'Ses hazırlanıyor…';
      let wav;
      try { wav = await toWav(sample); } catch { throw new Error('Ses dosyası okunamadı. Başka bir dosya dene.'); }
      if (wav.seconds < 5) throw new Error('Kayıt çok kısa; en az 10 saniye olmalı.');
      cStatus.textContent = 'Fish Audio\'ya gönderiliyor…';
      const v = await saveVoice({ name, audio: wav.wav, transcript: cText.value.trim(), kind: 'klon', consent: true });
      cStatus.textContent = `"${v.title}" oluşturuldu ve seslendirme için seçildi.`;
      setCurrent({ id: v.id, title: v.title, author: 'Senin sesin' });
      await loadVoices();
    } catch (e) {
      cStatus.textContent = '';
      show(cErr, e.message);
    } finally { busy(cGo, false); }
  });

  // ---------- Ses tasarla ----------
  const dPrompt = $('[data-ses-design-prompt]');
  const dSample = $('[data-ses-design-sample]');
  const dGo = $('[data-ses-design-go]');
  const dStatus = $('[data-ses-design-status]');
  const dErr = $('[data-ses-design-error]');
  const cands = $('[data-ses-cands]');
  for (const chip of root.querySelectorAll('.ses-chip')) chip.addEventListener('click', () => { dPrompt.value = chip.textContent; dPrompt.focus(); });

  function b64Blob(data, mime) {
    const bin = atob(data);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }
  dGo.addEventListener('click', async () => {
    show(dErr, '');
    const ins = dPrompt.value.trim();
    if (ins.length < 3) { show(dErr, 'Sesi birkaç kelimeyle tarif et.'); dPrompt.focus(); return; }
    busy(dGo, true);
    dStatus.textContent = 'Sesler üretiliyor… (yarım dakika sürebilir)';
    try {
      const res = await api('/api/ses/tasarla', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instruction: ins, previewText: dSample.value.trim() }) });
      const list2 = (await res.json()).candidates || [];
      cands.replaceChildren();
      if (!list2.length) throw new Error('Fish Audio ses üretmedi. Tarifi değiştirip tekrar dene.');
      list2.forEach((c, i) => {
        const blob = b64Blob(c.data, c.mime);
        const box = document.createElement('div');
        box.className = 'ses-cand';
        const h = document.createElement('b');
        h.textContent = `Aday ${i + 1}`;
        const au = document.createElement('audio');
        au.controls = true; au.src = URL.createObjectURL(blob);
        const name = document.createElement('input');
        name.type = 'text'; name.maxLength = 60; name.placeholder = 'Sesin adı'; name.setAttribute('aria-label', `Aday ${i + 1} için ad`);
        name.value = ins.slice(0, 40);
        const save = document.createElement('button');
        save.type = 'button'; save.className = 'btn sm'; save.textContent = 'Bu sesi kaydet';
        const st = document.createElement('span');
        st.className = 'muted small'; st.setAttribute('role', 'status');
        save.addEventListener('click', async () => {
          if (!name.value.trim()) { name.focus(); return; }
          busy(save, true); show(dErr, '');
          st.textContent = 'Kaydediliyor…';
          try {
            const v = await saveVoice({ name: name.value.trim(), audio: blob, transcript: c.text, kind: 'tasarim' });
            st.textContent = `"${v.title}" kaydedildi.`;
            save.textContent = 'Kaydedildi';
            setCurrent({ id: v.id, title: v.title, author: 'Senin sesin' });
            await loadVoices();
          } catch (e) { st.textContent = ''; show(dErr, e.message); busy(save, false); }
        });
        const row = document.createElement('div');
        row.className = 'ses-cand-row';
        row.append(name, save);
        box.append(h, au, row, st);
        cands.append(box);
      });
      dStatus.textContent = 'Dinle ve beğendiğini kaydet.';
    } catch (e) {
      dStatus.textContent = '';
      show(dErr, e.message);
    } finally { busy(dGo, false); }
  });

  // ---------- Başlangıç ----------
  if (!on) {
    for (const b of root.querySelectorAll('.ses-panel button, .ses-panel input, .ses-panel select, .ses-panel textarea')) b.disabled = true;
  }
  renderCurrent();
  renderFavs();
  updateCount();
})();
