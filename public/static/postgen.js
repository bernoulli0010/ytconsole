'use strict';
// Topluluk gönderisi oluşturucu sayfası (/gonderi-olustur)
(function () {
  const form = document.querySelector('[data-pg]');
  if (!form) return;
  const $ = (s) => form.querySelector(s);
  const $$ = (s) => Array.from(form.querySelectorAll(s));
  const state = { source: 'serbest', video: null, url: '', channel: null };
  const errBox = $('[data-pg-error]');
  const out = $('[data-pg-out]');
  const goBtn = $('[data-pg-go]');

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function showError(msg) {
    errBox.textContent = msg || '';
    errBox.hidden = !msg;
  }
  // Panoya kopyalar: önce modern yol, olmazsa eski execCommand yolu
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* eski yolu dene */ }
    const ta = el('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    if (!ok) throw new Error('copy');
  }
  async function api(url, body) {
    const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    let data = {};
    try { data = await res.json(); } catch { /* yoksay */ }
    if (!res.ok) throw new Error(data.error || 'Bir sorun oluştu. Tekrar dene.');
    return data;
  }

  // ---- Bölüm 1'i aç / kapat ----
  const collapse = $('[data-pg-collapse]');
  collapse.addEventListener('click', () => {
    const open = collapse.getAttribute('aria-expanded') !== 'true';
    collapse.setAttribute('aria-expanded', String(open));
    $('[data-pg-body]').hidden = !open;
  });

  // ---- Kaynak sekmeleri ----
  function setSource(src) {
    state.source = src;
    $$('[data-pg-src]').forEach((b) => {
      const on = b.dataset.pgSrc === src;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    $$('[data-pg-pane]').forEach((p) => { p.hidden = p.dataset.pgPane !== src; });
    $('[data-pg-extra]').hidden = src === 'serbest';
    showError('');
  }
  $$('[data-pg-src]').forEach((b) => b.addEventListener('click', () => setSource(b.dataset.pgSrc)));

  function picked(box, thumb, title, sub, onClear) {
    box.replaceChildren();
    if (thumb) { const img = el('img'); img.src = thumb; img.alt = ''; img.loading = 'lazy'; box.append(img); }
    const t = el('div', 'pg-picked-t');
    t.append(el('b', null, title), el('span', 'muted', sub));
    const x = el('button', 'btn ghost sm', 'Değiştir');
    x.type = 'button';
    x.addEventListener('click', onClear);
    box.append(t, x);
    box.hidden = false;
  }

  // ---- Video ----
  const urlIn = $('#pg-url');
  const fetchBtn = $('[data-pg-fetch]');
  const videoBox = $('[data-pg-video]');
  urlIn.addEventListener('input', () => { fetchBtn.disabled = urlIn.value.trim().length < 8; });
  urlIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!fetchBtn.disabled) fetchBtn.click(); } });
  fetchBtn.addEventListener('click', async () => {
    showError('');
    fetchBtn.disabled = true;
    fetchBtn.textContent = 'Getiriliyor...';
    try {
      const { video } = await api('/api/gonderi/video', { url: urlIn.value.trim() });
      state.video = video;
      state.url = urlIn.value.trim();
      urlIn.hidden = true;
      fetchBtn.hidden = true;
      picked(videoBox, video.thumb, video.title, video.channel, () => {
        state.video = null;
        videoBox.hidden = true;
        urlIn.hidden = false;
        fetchBtn.hidden = false;
        urlIn.focus();
      });
    } catch (err) {
      showError(err.message);
    } finally {
      fetchBtn.textContent = 'Videoyu Getir';
      fetchBtn.disabled = urlIn.value.trim().length < 8;
    }
  });

  // ---- Kanal ----
  const cSearch = $('[data-pg-csearch]');
  if (cSearch) {
    const list = $('[data-pg-channels]');
    const chBox = $('[data-pg-channel]');
    const wrap = cSearch.parentElement;
    let timer = 0;
    let seq = 0;
    cSearch.addEventListener('input', () => {
      clearTimeout(timer);
      const q = cSearch.value.trim();
      if (q.length < 2) { list.hidden = true; return; }
      timer = setTimeout(async () => {
        const my = ++seq;
        try {
          const { channels } = await api('/api/gonderi/kanal?q=' + encodeURIComponent(q));
          if (my !== seq) return;
          list.replaceChildren();
          if (!channels.length) list.append(el('li', 'muted pg-none', 'Kanal bulunamadı.'));
          channels.forEach((c) => {
            const li = el('li');
            const b = el('button');
            b.type = 'button';
            if (c.thumb) { const img = el('img'); img.src = c.thumb; img.alt = ''; img.loading = 'lazy'; b.append(img); }
            const t = el('span');
            t.append(el('b', null, c.title), el('small', 'muted', c.description || ''));
            b.append(t);
            b.addEventListener('click', () => {
              state.channel = c;
              list.hidden = true;
              wrap.hidden = true;
              picked(chBox, c.thumb, c.title, c.description || 'YouTube kanalı', () => {
                state.channel = null;
                chBox.hidden = true;
                wrap.hidden = false;
                cSearch.focus();
              });
            });
            li.append(b);
            list.append(li);
          });
          list.hidden = false;
          showError('');
        } catch (err) {
          if (my === seq) showError(err.message);
        }
      }, 350);
    });
  }

  // ---- Sonuçlar ----
  function copyBtn(getText) {
    const b = el('button', 'btn ghost sm', 'Kopyala');
    b.type = 'button';
    b.addEventListener('click', async () => {
      try {
        await copyText(getText());
        b.textContent = 'Kopyalandı';
      } catch {
        b.textContent = 'Kopyalanamadı';
      }
      setTimeout(() => { b.textContent = 'Kopyala'; }, 1500);
    });
    return b;
  }
  function plain(p, type) {
    const lines = [p.text];
    if (p.options.length) {
      lines.push('');
      p.options.forEach((o, i) => lines.push(`${i + 1}. ${o}${type === 'test' && i === p.correct ? ' (doğru)' : ''}`));
    }
    if (p.explanation) lines.push('', 'Açıklama: ' + p.explanation);
    if (p.image) lines.push('', 'Görsel: ' + p.image);
    p.optionImages.forEach((g, i) => lines.push(`Görsel ${i + 1}: ${g}`));
    return lines.join('\n');
  }
  function render(posts, type) {
    out.replaceChildren();
    posts.forEach((p, n) => {
      const card = el('article', 'pg-post');
      const head = el('div', 'pg-post-h');
      head.append(el('b', null, `Gönderi ${n + 1}`), copyBtn(() => plain(p, type)));
      card.append(head, el('p', 'pg-post-t', p.text));
      if (p.options.length) {
        const ol = el('ol', 'pg-post-o');
        p.options.forEach((o, i) => {
          const li = el('li', type === 'test' && i === p.correct ? 'ok' : '', o);
          if (p.optionImages[i]) li.append(el('small', 'pg-img-p', 'Görsel: ' + p.optionImages[i]));
          ol.append(li);
        });
        card.append(ol);
      }
      if (p.explanation) card.append(el('p', 'pg-post-x', 'Açıklama: ' + p.explanation));
      if (p.image) {
        const g = el('div', 'pg-img');
        g.append(el('b', null, 'Görsel tarifi'), el('p', null, p.image), copyBtn(() => p.image));
        card.append(g);
      }
      out.append(card);
    });
  }

  // Formdaki seçimleri toplar; eksik varsa hata gösterip null döner
  function collect() {
    const fd = new FormData(form);
    const body = {
      source: state.source, type: fd.get('type'), mood: fd.get('mood'), goal: fd.get('goal'), lang: fd.get('lang'),
      text: String(fd.get('text') || ''), extra: String(fd.get('extra') || ''),
    };
    if (state.source === 'serbest' && body.text.trim().length < 3) { showError('Konuyu birkaç kelimeyle açıkla.'); $('#pg-text').focus(); return null; }
    if (state.source === 'video') {
      if (!state.video) { showError('Önce videoyu getir.'); urlIn.focus(); return null; }
      body.url = state.url;
    }
    if (state.source === 'kanal') {
      if (!state.channel) { showError(cSearch ? 'Önce listeden bir kanal seç.' : 'Kanal araması bu sunucuda kapalı.'); return null; }
      body.channelId = state.channel.id;
    }
    showError('');
    return body;
  }
  function shown(data) {
    render(data.posts, data.type);
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---- Claude ile oluştur: kopyala / yapıştır ----
  const steps = $$('.pg-steps li');
  const promptBtn = $('[data-pg-copy]');
  const copyLabel = $('[data-pg-copylabel]');
  const pasteBtn = $('[data-pg-paste]');
  const pasteLabel = $('[data-pg-pastelabel]');
  const manual = $('[data-pg-manual]');
  const replyIn = $('[data-pg-reply]');
  let promptType = null;

  promptBtn.addEventListener('click', async () => {
    const body = collect();
    if (!body) return;
    promptBtn.disabled = true;
    copyLabel.textContent = 'Hazırlanıyor...';
    try {
      const data = await api('/api/gonderi/komut', body);
      promptType = data.type;
      try {
        await copyText(data.prompt);
      } catch {
        // Pano izni yoksa: komutu elle kopyalamak için kutuya koy
        manual.open = true;
        replyIn.value = data.prompt;
        replyIn.select();
        throw new Error('Komut panoya kopyalanamadı. Aşağıdaki kutuda seçili; Ctrl+C ile kopyala, sonra kutuyu temizleyip cevabı yapıştır.');
      }
      steps.forEach((li, i) => li.classList.toggle('done', i === 0));
      copyLabel.textContent = 'Kopyalandı ✓';
      setTimeout(() => { copyLabel.textContent = 'Tekrar Kopyala'; }, 2000);
    } catch (err) {
      showError(err.message);
      copyLabel.textContent = 'Komutu Kopyala';
    } finally {
      promptBtn.disabled = false;
    }
  });
  $('.pg-steps a').addEventListener('click', () => { if (promptType) steps[1].classList.add('done'); });

  async function showReply(text) {
    if (!text.trim()) { showError('Pano boş. Önce Claude\'un cevabını kopyala.'); return; }
    const type = promptType || new FormData(form).get('type');
    const data = await api('/api/gonderi/cevap', { text, type });
    steps.forEach((li) => li.classList.add('done'));
    showError('');
    shown(data);
  }
  pasteBtn.addEventListener('click', async () => {
    let text;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      manual.open = true;
      replyIn.focus();
      showError('Tarayıcı panoyu okumaya izin vermedi. Cevabı aşağıdaki kutuya yapıştır (Ctrl+V).');
      return;
    }
    pasteBtn.disabled = true;
    pasteLabel.textContent = 'Okunuyor...';
    try { await showReply(text); } catch (err) { showError(err.message); } finally {
      pasteBtn.disabled = false;
      pasteLabel.textContent = 'Cevabı Yapıştır';
    }
  });
  // Kutuya Ctrl+V ile yapıştırınca gönderileri hemen göster
  replyIn.addEventListener('paste', (e) => {
    const text = e.clipboardData && e.clipboardData.getData('text');
    if (!text || !/"posts"|\{/.test(text)) return;
    setTimeout(() => { showReply(replyIn.value).catch((err) => showError(err.message)); }, 0);
  });
  $('[data-pg-show]').addEventListener('click', async () => {
    try { await showReply(replyIn.value); } catch (err) { showError(err.message); }
  });

  // ---- Doğrudan oluştur (yalnızca sunucuda ANTHROPIC_API_KEY varsa) ----
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!goBtn || goBtn.dataset.busy) return;
    const body = collect();
    if (!body) return;
    goBtn.dataset.busy = '1';
    goBtn.disabled = true;
    $('[data-pg-golabel]').textContent = 'Oluşturuluyor...';
    out.classList.add('busy');
    try {
      shown(await api('/api/gonderi/olustur', body));
    } catch (err) {
      showError(err.message);
    } finally {
      delete goBtn.dataset.busy;
      goBtn.disabled = false;
      $('[data-pg-golabel]').textContent = 'Doğrudan Oluştur';
      out.classList.remove('busy');
    }
  });
})();
