// Canlı dublaj: sekme sesi -> dub-worker.js (yazıya dök + çevir) -> tarayıcının Türkçe sesi
(() => {
  'use strict';
  const root = document.querySelector('[data-dub]');
  if (!root) return;
  const $ = (name) => root.querySelector(`[data-dub-${name}]`);
  const ui = {
    toggle: $('toggle'), status: $('status'), error: $('error'), progress: $('progress'), voice: $('voice'), noVoice: $('novoice'),
    volume: $('volume'), original: $('original'), noMute: $('nomute'), unsaved: $('unsaved'),
    quality: $('quality'), bestNote: $('bestnote'), fallback: $('fallback'), tr: $('tr'), en: $('en'),
  };

  const VOICE_KEY = 'dub-voice';
  const QUALITY_KEY = 'dub-quality';
  const LOAD_MB = { fast: 65, best: 655 }; // ilerleme çubuğunun sonu
  const CHARS_PER_SEC = 14; // Türkçe sesin yaklaşık okuma hızı
  const MAX_LAG = 25;       // sn; dublaj bundan fazla geride kalırsa en eski cümleler okunmaz
  const TEXT_LIMIT = 6000;
  const pageTitle = document.title;
  const synth = window.speechSynthesis;

  let worker = null;
  let state = 'empty'; // empty -> loading -> idle -> wait -> live
  let current = null;  // etkin dublaj; durdurulunca null olur, geç gelen olaylar yok sayılır
  let runNo = 0;

  const LABELS = { empty: 'Modelleri yükle', loading: 'Hazırlanıyor…', idle: 'Dublajı başlat', wait: 'Durdur', live: 'Durdur' };
  function setState(next, text) {
    state = next;
    root.dataset.state = next;
    ui.status.textContent = text;
    ui.toggle.textContent = LABELS[next];
    ui.toggle.disabled = next === 'loading';
    ui.quality.disabled = next !== 'empty' && next !== 'idle';
    ui.toggle.classList.toggle('danger', next === 'wait' || next === 'live');
    ui.progress.hidden = next !== 'loading';
    document.title = (next === 'live' ? '● ' : '') + pageTitle;
  }
  function showError(text) {
    ui.error.textContent = text;
    ui.error.hidden = !text;
  }
  function addText(el, text) {
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    el.textContent = [el.textContent, text].join('\n').trim().slice(-TEXT_LIMIT); // her cümle ayrı satırda
    if (atEnd) el.scrollTop = el.scrollHeight;
  }
  // Depolama kapalıysa hata verir
  function load(key) { try { return localStorage.getItem(key); } catch { return null; } }
  function save(key, value) { try { localStorage.setItem(key, value); } catch { /* yoksay */ } }

  // ---------- Modeller ----------
  function prepare() {
    showError('');
    showFallback('');
    setState('loading', 'Modeller yükleniyor…');
    ui.progress.max = LOAD_MB[ui.quality.value];
    ui.progress.removeAttribute('value');
    worker = new Worker('/static/dub-worker.js?v=4', { type: 'module' });
    worker.onmessage = (e) => onWorker(e.data);
    // Kitaplık hiç yüklenemezse (bağlantı yok, engellenmiş) worker mesaj atamaz
    worker.onerror = (e) => { e.preventDefault(); workerFailed(e.message || 'Kitaplık yüklenemedi. İnternet bağlantını kontrol et.'); };
    worker.postMessage({ type: 'load', best: ui.quality.value === 'best' });
  }

  function showFallback(reason) {
    ui.fallback.textContent = reason && `Kaliteli çeviri kullanılamadı, Hızlı çeviriyle devam ediliyor. Ayrıntı: ${reason}`;
    ui.fallback.hidden = !reason;
  }

  // Seçim değişince eski modellerin belleği boşaltılır; yenisi yalnızca düğmeye basınca yüklenir
  function changeQuality() {
    save(QUALITY_KEY, ui.quality.value);
    ui.bestNote.hidden = ui.quality.value !== 'best';
    if (!worker) return;
    worker.terminate();
    worker = null;
    showFallback('');
    setState('empty', 'Seçimi kullanmak için modelleri yeniden yükle');
  }

  function workerFailed(message) {
    if (current) stop(current);
    if (worker) worker.terminate();
    worker = null;
    setState('empty', 'Durdu');
    showError('Modeller çalıştırılamadı. Tekrar dene. Ayrıntı: ' + message);
  }

  function onWorker(msg) {
    if (msg.type === 'progress') {
      const mb = Math.round(msg.loaded / 1e6);
      ui.progress.value = mb;
      ui.status.textContent = `Modeller yükleniyor: ${mb} MB`;
    } else if (msg.type === 'warmup') {
      ui.progress.removeAttribute('value');
      ui.status.textContent = 'Modeller başlatılıyor…';
    } else if (msg.type === 'ready') {
      ui.unsaved.hidden = msg.saved;
      showFallback(msg.fallback);
      setState('idle', 'Hazır');
    } else if (msg.type === 'fallback') {
      showFallback(msg.message);
    } else if (msg.type === 'error') {
      workerFailed(msg.message);
    } else if (current && msg.id === current.id) {
      if (msg.type === 'behind') ui.status.textContent = 'Bilgisayarın yetişemiyor, bazı cümleler atlanıyor';
      if (msg.type === 'text') {
        ui.status.textContent = 'Dublaj yapılıyor';
        addText(ui.en, msg.en);
        addText(ui.tr, msg.tr);
        current.queue.push(msg.tr);
        speakNext(current);
      }
    }
  }

  // ---------- Sekme sesi ----------
  async function start() {
    // Ses bağlamı tıklama anında açılmalı; yoksa tarayıcı engelleyebilir
    const run = { id: ++runNo, input: new AudioContext({ sampleRate: 16000 }), queue: [], speaking: null, timer: 0 };
    current = run;
    synth.cancel();
    ui.tr.textContent = '';
    ui.en.textContent = '';
    showError('');
    setState('wait', 'Sekme seçmen bekleniyor…');

    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'browser', frameRate: { max: 1 } }, // görüntü zorunlu ama kullanılmaz
        audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        selfBrowserSurface: 'exclude', // kendi sekmemiz ya da bilgisayar sesi seçilirse dublaj kendini çevirir
        systemAudio: 'exclude',
        monitorTypeSurfaces: 'exclude',
        surfaceSwitching: 'exclude',
      });
    } catch (e) {
      return stop(run, e.name === 'NotAllowedError' ? 'Sekme paylaşılmadı. Başlatmak için videonun sekmesini seçip paylaş.' : 'Sekme paylaşılamadı: ' + e.message);
    }
    if (run !== current) return stream.getTracks().forEach((t) => t.stop());
    run.stream = stream;
    const [video] = stream.getVideoTracks();
    const [audio] = stream.getAudioTracks();
    const surface = video && video.getSettings().displaySurface;
    if (surface && surface !== 'browser') return stop(run, 'Pencere ya da ekran değil, videonun açık olduğu sekmeyi seç.');
    if (!audio) return stop(run, 'Sekmenin sesi gelmedi. Tekrar başlat ve "Sekme sesini de paylaş" seçeneğini aç.');
    stream.getTracks().forEach((t) => t.addEventListener('ended', () => stop(run)));

    // Sekmenin kendi sesi susturulduysa orijinali buradan, kısık çal. Susturulamadıysa ses iki kez duyulmasın.
    if (audio.getSettings().suppressLocalAudioPlayback) {
      run.monitor = new Audio();
      run.monitor.srcObject = new MediaStream([audio]);
      run.monitor.volume = ui.original.value / 100;
      run.monitor.play().catch(() => { /* orijinal ses çalmasa da dublaj sürer */ });
    } else {
      ui.original.disabled = true;
      ui.noMute.hidden = false;
    }

    try {
      await Promise.all([run.input.audioWorklet.addModule('/static/pcm-worklet.js?v=1'), run.input.resume()]);
      if (run !== current) return;
      worker.postMessage({ type: 'start', id: run.id });
      const node = new AudioWorkletNode(run.input, 'pcm', { channelCount: 1, channelCountMode: 'explicit' });
      node.port.onmessage = (e) => {
        if (run === current) worker.postMessage({ type: 'audio', id: run.id, frame: e.data }, [e.data.buffer]);
      };
      run.input.createMediaStreamSource(new MediaStream([audio])).connect(node);
      node.connect(run.input.destination); // çıkışı sessizdir; düğümün çalışması için bağlanır
    } catch (e) {
      return stop(run, 'Ses işlenemedi: ' + e.message);
    }
    setState('live', 'Dinleniyor, videoyu oynat');
  }

  function stop(run, error) {
    if (run !== current) return;
    current = null;
    clearTimeout(run.timer);
    synth.cancel();
    if (worker) worker.postMessage({ type: 'stop' });
    if (run.stream) run.stream.getTracks().forEach((t) => t.stop());
    if (run.monitor) run.monitor.srcObject = null;
    run.input.close();
    ui.original.disabled = false;
    ui.noMute.hidden = true;
    setState('idle', error ? 'Durdu' : 'Hazır');
    showError(error || '');
  }

  // ---------- Türkçe ses ----------
  let voices = [];
  // Edge'in "Natural" sesleri en doğal olanlardır; yoksa bilgisayardaki ses (ör. Tolga) kullanılır
  const score = (v) => (/natural/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
  function listVoices() {
    const chosen = ui.voice.value || load(VOICE_KEY);
    voices = synth.getVoices().filter((v) => /^tr\b/i.test(v.lang)).sort((a, b) => score(b) - score(a));
    ui.voice.replaceChildren(...voices.map((v) => {
      const name = v.name.replace(/^Microsoft /, '').replace(/ - Turkish.*$/i, '');
      return new Option(v.localService ? name : name + ' (internet gerekir)', v.voiceURI);
    }));
    if (voices.some((v) => v.voiceURI === chosen)) ui.voice.value = chosen;
    ui.voice.disabled = !voices.length;
    ui.noVoice.hidden = voices.length > 0;
  }

  function speakNext(run) {
    if (run !== current || run.speaking) return;
    const voice = voices.find((v) => v.voiceURI === ui.voice.value);
    if (!voice) { run.queue = []; return; } // ses yoksa yalnızca metin gösterilir
    const lag = () => run.queue.reduce((n, t) => n + t.length, 0) / CHARS_PER_SEC;
    while (run.queue.length > 1 && lag() > MAX_LAG) run.queue.shift();
    if (!run.queue.length) return;

    const waiting = lag();
    const text = run.queue.shift();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.volume = ui.volume.value / 100;
    // Türkçe çoğu zaman İngilizceden uzun sürer; dublaj geride kaldıkça konuşma hızlanır
    u.rate = waiting > 15 ? 1.7 : waiting > 10 ? 1.5 : waiting > 6 ? 1.35 : 1.2;
    run.speaking = u; // başvuru tutulmazsa Chrome nesneyi silebilir ve "end" hiç gelmez
    const next = () => {
      if (run.speaking !== u) return;
      clearTimeout(run.timer);
      run.speaking = null;
      speakNext(run);
    };
    u.onend = next;
    u.onerror = next;
    // Bazı sesler "end" olayını göndermez; sıradaki cümleler sonsuza dek beklemesin
    run.timer = setTimeout(() => { synth.cancel(); next(); }, 5000 + (text.length / CHARS_PER_SEC) * 2000);
    synth.speak(u);
  }

  // ---------- Denetimler ----------
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia || !window.AudioWorkletNode || !synth || !Intl.Segmenter) {
    ui.toggle.disabled = true;
    ui.status.textContent = 'Kullanılamıyor';
    showError('Bu tarayıcı sekme sesini paylaşamıyor. Bilgisayarda Edge ya da Chrome kullan.');
    return;
  }
  ui.toggle.addEventListener('click', () => {
    if (state === 'empty') return prepare();
    if (current) return stop(current);
    start().catch((e) => {
      const text = 'Dublaj başlatılamadı: ' + e.message;
      if (current) stop(current, text); else showError(text);
    });
  });
  ui.quality.addEventListener('change', changeQuality);
  ui.voice.addEventListener('change', () => save(VOICE_KEY, ui.voice.value));
  ui.original.addEventListener('input', () => { if (current && current.monitor) current.monitor.volume = ui.original.value / 100; });

  if (load(QUALITY_KEY) === 'best') ui.quality.value = 'best';
  ui.bestNote.hidden = ui.quality.value !== 'best';
  listVoices();
  synth.addEventListener('voiceschanged', listVoices); // sesler sayfadan sonra yüklenebilir
  // Modeller bellek kullanır; sayfa açılınca kendiliğinden değil, yalnızca istenince yüklenir
  setState('empty', 'Önce modelleri yükle');
})();
