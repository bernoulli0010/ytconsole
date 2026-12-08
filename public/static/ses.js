'use strict';
// Ses stüdyosu: seslendirme, klonlama, tasarım. Sunucu Fish Audio'ya aracılık eder.
(() => {
  const root = document.querySelector('[data-ses]');
  if (!root) return;
  const $ = (s) => root.querySelector(s);
  const on = root.dataset.on === '1';
  const MAX_BYTES = Number(root.dataset.max) || 2000;
  const PART_BYTES = Math.min(1500, MAX_BYTES - 100);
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
    if (!res.ok) throw new Error(await errorOf(res));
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

  // ---------- Ses listesi ----------
  const voiceSel = $('[data-ses-voice]');
  const list = $('[data-ses-list]');
  const listStatus = $('[data-ses-list-status]');
  const listErr = $('[data-ses-list-error]');
  let listLoaded = false;
  let voices = [];

  function fillSelect(keep) {
    const cur = keep || voiceSel.value;
    voiceSel.replaceChildren(new Option('Varsayılan ses', ''));
    for (const v of voices) voiceSel.add(new Option(v.title, v.id));
    voiceSel.value = voices.some((v) => v.id === cur) ? cur : '';
  }
  function renderList() {
    list.replaceChildren();
    if (!voices.length) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.textContent = 'Henüz kayıtlı sesin yok. Klonla ya da tasarla sekmesinden bir ses oluştur.';
      list.append(li);
      return;
    }
    for (const v of voices) {
      const li = document.createElement('li');
      const name = document.createElement('b');
      name.textContent = v.title;
      const meta = document.createElement('span');
      meta.className = 'muted small';
      const st = { trained: 'hazır', training: 'hazırlanıyor', created: 'oluşturuldu', failed: 'başarısız' }[v.state] || v.state;
      meta.textContent = [st, v.created ? new Date(v.created).toLocaleDateString('tr-TR') : ''].filter(Boolean).join(' · ');
      const use = document.createElement('button');
      use.type = 'button'; use.className = 'btn ghost sm'; use.textContent = 'Kullan';
      use.addEventListener('click', () => { voiceSel.value = v.id; openTab('tts', true); });
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'btn danger sm'; del.textContent = 'Sil';
      del.addEventListener('click', () => removeVoice(v, del));
      const info = document.createElement('div');
      info.append(name, meta);
      li.append(info, use, del);
      list.append(li);
    }
  }
  async function loadVoices(keep) {
    if (!on) return;
    show(listErr, '');
    listStatus.textContent = 'Sesler yükleniyor…';
    try {
      const j = await (await api('/api/ses/sesler')).json();
      voices = j.voices || [];
      listLoaded = true;
      fillSelect(keep);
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

  // Uzun metni cümle sınırlarından, her biri PART_BYTES'ı aşmayan parçalara böler.
  function split(t) {
    const sentences = t.replace(/\r/g, '').match(/[^.!?…\n]+[.!?…]*["'”’)]*\s*|\n+/g) || [t];
    const parts = [];
    let cur = '';
    const push = () => { if (cur.trim()) parts.push(cur.trim()); cur = ''; };
    for (const s of sentences) {
      if (bytes(cur + s) <= PART_BYTES) { cur += s; continue; }
      push();
      if (bytes(s) <= PART_BYTES) { cur = s; continue; }
      for (const w of s.split(/(\s+)/)) {          // tek cümle çok uzunsa kelimelerden böl
        if (bytes(cur + w) > PART_BYTES) push();
        cur += w;
      }
    }
    push();
    return parts;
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
        const res = await api('/api/ses/seslendir', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: parts[i], voiceId: voiceSel.value, model: model.value, speed: Number(speed.value) }),
        });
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
      cStatus.textContent = `"${v.title}" oluşturuldu. Seslendir sekmesinde seçebilirsin.`;
      await loadVoices(v.id);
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
            await loadVoices(v.id);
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
  } else {
    loadVoices();
  }
  updateCount();
})();
