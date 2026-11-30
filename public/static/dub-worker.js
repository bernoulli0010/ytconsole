// Canlı dublajın model işleri: konuşmayı bul (Silero) -> yazıya dök (Whisper) -> Türkçeye çevir (OPUS-MT).
// Hepsi kullanıcının bilgisayarında çalışır; ses hiçbir yere gönderilmez.
// Kitaplık ve modeller ilk kullanımda indirilir, sonra tarayıcı önbelleğinden açılır. Sürümler sabittir.
import { AutoModel, AutoModelForSeq2SeqLM, MarianTokenizer, Tensor, pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

const VAD = ['onnx-community/silero-vad', 'e71cae966052b992a7eca6b17738916ce0eca4ec'];
const ASR = ['onnx-community/whisper-base.en', '51eefc0af78b103839eda9e7e4f4186acc6517fe'];
const MT = ['onnx-community/opus-mt-tc-big-en-tr', 'ce128ea834a090aca240e4e113e7756e06cc78e0'];
const DTYPE = {
  webgpu: { asr: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, mt: { encoder_model: 'q4', decoder_model_merged: 'q4' } },
  wasm: { asr: { encoder_model: 'q8', decoder_model_merged: 'q8' }, mt: { encoder_model: 'q8', decoder_model_merged: 'q8' } },
};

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
let vad, asr, mt, mtTokenizer;
let loading = false;
let running = false; // aynı anda tek model çalışabilir
let s = null;        // etkin dublajın durumu

const post = (type, data) => self.postMessage({ type, ...data });

async function pickDevice() {
  try {
    return (await navigator.gpu.requestAdapter()) ? 'webgpu' : 'wasm';
  } catch {
    return 'wasm';
  }
}

// Bu paketin tokenizer.json dosyasında kelime listesi alfabetik sıralanmış ve unk_id yanlış: numaralar modelinkiyle
// uyuşmadığı için çeviri anlamsız çıkıyor. Doğru numaralar aynı paketteki vocab.json dosyasında.
async function loadTokenizer([name, revision]) {
  const [json, config, ids] = await Promise.all(['tokenizer.json', 'tokenizer_config.json', 'vocab.json'].map(async (file) => {
    const res = await fetch(`https://huggingface.co/${name}/resolve/${revision}/${file}`, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`${file} indirilemedi (${res.status})`);
    return res.json();
  }));
  json.model.vocab.sort((a, b) => ids[a[0]] - ids[b[0]]);
  json.model.unk_id = ids['<unk>'];
  return new MarianTokenizer(json, config);
}

async function toTurkish(en) {
  const output = await mt.generate({ ...mtTokenizer(en), max_new_tokens: 200, num_beams: 1 });
  return mtTokenizer.batch_decode(output, { skip_special_tokens: true })[0].trim();
}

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
    const device = await pickDevice();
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
    const options = ([name, revision], dtype) => ({ revision, device, dtype, progress_callback: progress(name) });
    vad = await AutoModel.from_pretrained(VAD[0], { revision: VAD[1], device: 'wasm', dtype: 'fp32', config: { model_type: 'custom' } });
    asr = await pipeline('automatic-speech-recognition', ASR[0], options(ASR, DTYPE[device].asr));
    mtTokenizer = await loadTokenizer(MT);
    mt = await AutoModelForSeq2SeqLM.from_pretrained(MT[0], options(MT, DTYPE[device].mt));
    // İlk çalıştırma yavaştır; canlı sesten önce yapılır
    post('warmup');
    await asr(new Float32Array(16000));
    await toTurkish('Hello.');
    post('ready', { device, saved: await isSaved(weights) });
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
    const out = await asr(audio);
    // Whisper müzik ve efektleri "[Music]" ya da "(laughs)" diye yazar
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
  if (data.type === 'load') load();
  else if (data.type === 'start') reset(data.id);
  else if (data.type === 'stop') s = null;
  else if (data.type === 'audio' && s && s.id === data.id) {
    s.frames.push(data.frame);
    work();
  }
};
