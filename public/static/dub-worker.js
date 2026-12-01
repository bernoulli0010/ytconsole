// Canlı dublajın model işleri: konuşmayı bul (Silero) -> yazıya dök (Moonshine) -> Türkçeye çevir (dub-translate-worker.js).
// "Kaliteli" seçilirse çeviriyi ekran kartında dub-opus.mjs yapar; sorun çıkarsa Hızlı çevirmene dönülür.
// Hepsi kullanıcının bilgisayarında çalışır; ses hiçbir yere gönderilmez.
// Kitaplık ve modeller ilk kullanımda indirilir, sonra tarayıcı önbelleğinden açılır. Sürümler sabittir.
import { AutoModel, Tensor, pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
import { resetEmptySharedCache } from './dub-store.mjs?v=1';
import { fixTranslation, prepareForTranslation, quietestSplit, splitSentences } from './dub-text.mjs?v=2';

const VAD = ['onnx-community/silero-vad', 'e71cae966052b992a7eca6b17738916ce0eca4ec'];
const ASR = ['onnx-community/moonshine-base-ONNX', 'b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad'];

// Süreler 32 ms'lik parça sayısıdır
const SPEECH_ON = 0.5;
const SPEECH_OFF = 0.35;
const PRE_ROLL = 8;             // konuşmanın ilk hecesi kesilmesin
const PAUSE = 14;               // 0,45 sn: cümle arası
const SHORT_PAUSE = 6;          // 0,2 sn: uzun konuşmada kısa nefes de yeter
const LONG = 188;               // 6 sn
const MAX = 312;                // 10 sn: hiç durmayan konuşma en geç burada bölünür
const SPLIT_RANGE = 62;         // 2 sn: bölünecek en sessiz yer bu aralıkta aranır
const FLUSH = 25;               // 0,8 sn daha sessizlik: yarım cümlenin devamı beklenmez
const MIN_VOICED = 6;           // daha kısa sesler gürültü sayılır
const MAX_WAITING = 30 * 16000; // 30 sn'den fazla ses birikirse en eskisi atlanır

let vad, asr;
let opus = null;     // Kaliteli çevirmen; seçilmediyse ya da hata verdiyse null
let loading = false;
let running = false; // aynı anda tek model çalışabilir
let s = null;        // etkin dublajın durumu

const post = (type, data) => self.postMessage({ type, ...data });

// ---------- Çevirmen (ayrı worker) ----------
const translator = new Worker('/static/dub-translate-worker.js?v=1');
const calls = new Map();
let callNo = 0;
translator.onmessage = ({ data: { id, result, error } }) => {
  const call = calls.get(id);
  calls.delete(id);
  if (error) call.reject(new Error(error));
  else call.resolve(result);
};
// Worker çökerse yanıt gelmez; bekleyen işler sonsuza dek asılı kalmasın
translator.onerror = (e) => {
  e.preventDefault();
  for (const call of calls.values()) call.reject(new Error(e.message || 'Çevirmen başlatılamadı'));
  calls.clear();
};
function ask(type, text) {
  return new Promise((resolve, reject) => {
    calls.set(++callNo, { resolve, reject });
    translator.postMessage({ id: callNo, type, text });
  });
}

// ---------- Kaliteli çevirmen (isteğe bağlı) ----------
async function dropOpus() {
  const old = opus;
  opus = null;
  try { if (old) await old.dispose(); } catch { /* ekran kartı bağlantısı kopmuş olabilir */ }
}

async function toTurkish(en) {
  const text = prepareForTranslation(en);
  if (opus) {
    try {
      const tr = await opus.translate(text);
      if (tr) return fixTranslation(en, tr);
    } catch (e) {
      await dropOpus();
      post('fallback', { message: e.message || String(e) });
    }
  }
  return fixTranslation(en, (await ask('translate', text)).trim());
}

// Kitaplık süreyi aşağı yuvarlayıp saniyede 6 parçaya izin verir: 1 sn'den kısa söz boş kalır, kısa cümleler kesilir
const transcribe = (audio) => asr(audio, { max_new_tokens: Math.ceil((audio.length / 16000) * 6.5) + 4 });

// Diskte yer yoksa kitaplık modeli kaydedemez ama hata da vermez; model her seferinde yeniden iner
async function isSaved(files) {
  try {
    const urls = (await (await caches.open('transformers-cache')).keys()).map((r) => r.url);
    return files.every(({ name, file }) => urls.some((u) => u.includes(name) && u.endsWith(file)));
  } catch {
    return false;
  }
}

async function load(best) {
  if (loading) return;
  loading = true;
  try {
    const files = new Map();
    const weights = [];
    let lastPost = 0;
    const progress = (name) => (p) => {
      if (p.status === 'done' && p.file.endsWith('.onnx')) weights.push({ name, file: p.file });
      if (p.status !== 'progress' || !p.total) return;
      files.set(name + p.file, p.loaded);
      if (Date.now() - lastPost < 200) return;
      lastPost = Date.now();
      let loaded = 0;
      for (const n of files.values()) loaded += n;
      post('progress', { loaded });
    };
    const options = ([name, revision], dtype) => ({ revision, dtype, device: 'wasm', progress_callback: progress(name) });
    await resetEmptySharedCache();
    let { saved } = await ask('load');
    vad = await AutoModel.from_pretrained(VAD[0], { ...options(VAD, 'fp32'), config: { model_type: 'custom' } });
    asr = await pipeline('automatic-speech-recognition', ASR[0], options(ASR, 'q8'));
    // İlk çalıştırma yavaştır; canlı sesten önce yapılır
    post('warmup');
    await transcribe(new Float32Array(16000));
    await ask('translate', 'Hello.');
    saved = saved && await isSaved(weights);
    // Hızlı çevirmen hazır olduktan sonra yüklenir: Kaliteli yüklenemezse dublaj yine çalışır
    let fallback = '';
    if (best) {
      try {
        const { NAME, loadOpus } = await import('./dub-opus.mjs?v=2');
        opus = await loadOpus(progress(NAME));
        post('warmup');
        await opus.translate('Hello.');
        saved = saved && opus.saved; // OPUS-MT ortak önbellekte değil, ayrı alanda saklanır
      } catch (e) {
        await dropOpus();
        fallback = e.message || String(e);
      }
    }
    post('ready', { saved, fallback });
  } catch (e) {
    post('error', { message: e.message || String(e) });
  }
}

function reset(id) {
  s = {
    id, frames: [], segments: [], state: new Tensor('float32', new Float32Array(256), [2, 1, 128]),
    pre: [], seg: null, probs: [], quiet: 0, idle: 0, tail: '', openTail: false,
  };
}

// ---------- Konuşma algılama ----------
async function detect(x, frame) {
  const sr = new Tensor('int64', BigInt64Array.from([16000n]), []);
  const { output, stateN } = await vad({ input: new Tensor('float32', frame, [1, frame.length]), sr, state: x.state });
  x.state = stateN;
  const p = output.data[0];

  if (!x.seg) {
    x.pre.push(frame);
    if (x.pre.length > PRE_ROLL) x.pre.shift();
    if (p <= SPEECH_ON) {
      if (x.openTail && ++x.idle >= FLUSH) {
        x.segments.push({ audio: null, mode: 'flush' });
        x.openTail = false;
      }
      return;
    }
    x.seg = x.pre;
    x.probs = x.seg.map(() => 0);
    x.probs[x.probs.length - 1] = p;
    x.pre = [];
    x.quiet = 0;
    return;
  }
  x.seg.push(frame);
  x.probs.push(p);
  x.quiet = p < SPEECH_OFF ? x.quiet + 1 : 0;
  if (x.quiet >= PAUSE) cut(x, 'pause', x.seg.length);
  else if (x.seg.length >= LONG && x.quiet >= SHORT_PAUSE) cut(x, 'cut', x.seg.length);
  else if (x.seg.length >= MAX) cut(x, 'cut', quietestSplit(x.probs, SPLIT_RANGE));
}

// mode 'pause': konuşmacı durdu. 'cut': konuşma sürüyor, at'ten sonrası yeni parçanın başı olur.
function cut(x, mode, at) {
  const frames = x.seg.slice(0, at);
  if (x.probs.slice(0, at).filter((p) => p >= SPEECH_OFF).length >= MIN_VOICED) {
    const audio = new Float32Array(frames.length * 512);
    frames.forEach((f, i) => audio.set(f, i * 512));
    x.segments.push({ audio, mode });
    x.openTail = true;
  }
  x.seg = mode === 'pause' ? null : x.seg.slice(at);
  x.probs = x.probs.slice(at);
  x.idle = 0;

  let waiting = x.segments.reduce((n, g) => n + (g.audio ? g.audio.length : 0), 0);
  while (waiting > MAX_WAITING && x.segments.length > 1) {
    const { audio } = x.segments.shift();
    waiting -= audio ? audio.length : 0;
    x.tail = ''; // arası koptuğu için yarım cümle tamamlanamaz
    post('behind', { id: x.id });
  }
}

// ---------- Yazıya dökme ve çeviri ----------
async function translate(x, { audio, mode }) {
  let text = '';
  if (audio) {
    const out = await transcribe(audio);
    // Konuşma tanıma modelleri müzik ve efektleri "[Music]" ya da "(laughs)" diye yazabilir
    text = out.text.replace(/\[[^\]]*\]|\([^)]*\)|[♪♫]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  // Yarım kalan cümle bekletilip devamıyla birlikte çevrilir: anlam bozulmasın
  const { ready, tail } = splitSentences(x.tail, text, mode);
  x.tail = tail;
  for (const en of ready) {
    if (x !== s) return;
    const tr = await toTurkish(en);
    if (tr && x === s) post('text', { id: x.id, en, tr });
  }
}

// Önce biriken ses parçalarına bakılır, sonra sıradaki konuşma çevrilir
async function work() {
  if (running) return;
  running = true;
  try {
    while (s && (s.frames.length || s.segments.length)) {
      const x = s;
      if (x.frames.length) await detect(x, x.frames.shift());
      else await translate(x, x.segments.shift());
    }
  } catch (e) {
    s = null;
    post('error', { message: e.message || String(e) });
  }
  running = false;
}

self.onmessage = ({ data }) => {
  if (data.type === 'load') load(data.best);
  else if (data.type === 'start') reset(data.id);
  else if (data.type === 'stop') s = null;
  else if (data.type === 'audio' && s && s.id === data.id) {
    s.frames.push(data.frame);
    work();
  }
};
