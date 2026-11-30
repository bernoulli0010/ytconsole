// Canlı dublajın model işleri: konuşmayı bul (Silero) -> yazıya dök (Moonshine) -> Türkçeye çevir (dub-translate-worker.js).
// Hepsi kullanıcının işlemcisinde çalışır; ses hiçbir yere gönderilmez.
// Kitaplık ve modeller ilk kullanımda indirilir, sonra tarayıcı önbelleğinden açılır. Sürümler sabittir.
import { AutoModel, Tensor, pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

const VAD = ['onnx-community/silero-vad', 'e71cae966052b992a7eca6b17738916ce0eca4ec'];
const ASR = ['onnx-community/moonshine-base-ONNX', 'b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad'];

// Süreler 32 ms'lik parça sayısıdır
const SPEECH_ON = 0.5;
const SPEECH_OFF = 0.35;
const PRE_ROLL = 8;             // konuşmanın ilk hecesi kesilmesin
const PAUSE = 14;               // 0,45 sn: cümle arası
const SHORT_PAUSE = 4;          // uzun konuşmada kısa nefes de yeter
const LONG = 188;               // 6 sn
const MAX = 312;                // 10 sn: hiç durmayan konuşma burada bölünür
const MIN_VOICED = 6;           // daha kısa sesler gürültü sayılır
const MAX_WAITING = 30 * 16000; // 30 sn'den fazla ses birikirse en eskisi atlanır
const MAX_TAIL = 300;           // yarım cümle en fazla bu kadar bekletilir (karakter)

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
let vad, asr;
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

async function load() {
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
    const { saved } = await ask('load');
    vad = await AutoModel.from_pretrained(VAD[0], { ...options(VAD, 'fp32'), config: { model_type: 'custom' } });
    asr = await pipeline('automatic-speech-recognition', ASR[0], options(ASR, 'q8'));
    // İlk çalıştırma yavaştır; canlı sesten önce yapılır
    post('warmup');
    await transcribe(new Float32Array(16000));
    await ask('translate', 'Hello.');
    post('ready', { saved: saved && await isSaved(weights) });
  } catch (e) {
    post('error', { message: e.message || String(e) });
  }
}

function reset(id) {
  s = {
    id, frames: [], segments: [], state: new Tensor('float32', new Float32Array(256), [2, 1, 128]),
    pre: [], seg: null, voiced: 0, quiet: 0, tail: '', openTail: false,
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
    if (p <= SPEECH_ON) return;
    x.seg = x.pre;
    x.pre = [];
    x.voiced = 1;
    x.quiet = 0;
    return;
  }
  x.seg.push(frame);
  if (p < SPEECH_OFF) x.quiet++;
  else { x.quiet = 0; x.voiced++; }
  if (x.quiet >= PAUSE) cut(x, true);
  else if (x.seg.length >= MAX || (x.seg.length >= LONG && x.quiet >= SHORT_PAUSE)) cut(x, false);
}

// final: konuşmacı durdu. Değilse cümle sonraki parçada sürebilir; konuşma sürüyor sayılır.
function cut(x, final) {
  if (x.voiced >= MIN_VOICED) {
    const audio = new Float32Array(x.seg.length * 512);
    x.seg.forEach((f, i) => audio.set(f, i * 512));
    x.segments.push({ audio, final });
    x.openTail = !final;
  } else if (final && x.openTail) {
    x.segments.push({ audio: null, final });
    x.openTail = false;
  }
  x.seg = final ? null : [];
  x.voiced = 0;

  let waiting = x.segments.reduce((n, g) => n + (g.audio ? g.audio.length : 0), 0);
  while (waiting > MAX_WAITING && x.segments.length > 1) {
    const { audio } = x.segments.shift();
    waiting -= audio ? audio.length : 0;
    x.tail = ''; // arası koptuğu için yarım cümle tamamlanamaz
    post('behind', { id: x.id });
  }
}

// ---------- Yazıya dökme ve çeviri ----------
async function translate(x, { audio, final }) {
  let text = '';
  if (audio) {
    const out = await transcribe(audio);
    // Konuşma tanıma modelleri müzik ve efektleri "[Music]" ya da "(laughs)" diye yazabilir
    text = out.text.replace(/\[[^\]]*\]|\([^)]*\)|[♪♫]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const list = [...sentences.segment(`${x.tail} ${text}`.trim())].map((g) => g.segment.trim()).filter((t) => /[\p{L}\p{N}]/u.test(t));
  x.tail = '';
  // Yarım kalan cümle bekletilip devamıyla birlikte çevrilir: anlam bozulmasın
  const last = list.at(-1);
  if (!final && last && last.length < MAX_TAIL && (/(\.\.\.|…)$/.test(last) || !/[.!?]["”']?$/.test(last))) {
    x.tail = list.pop().replace(/(\.\.\.|…)$/, '');
  }
  for (const en of list) {
    if (x !== s) return;
    const tr = (await ask('translate', en)).trim();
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
  if (data.type === 'load') load();
  else if (data.type === 'start') reset(data.id);
  else if (data.type === 'stop') s = null;
  else if (data.type === 'audio' && s && s.id === data.id) {
    s.frames.push(data.frame);
    work();
  }
};
