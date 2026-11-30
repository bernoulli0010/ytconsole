// Canlı dublajın çevirmeni: Firefox'un İngilizce-Türkçe modelini Bergamot motoruyla işlemcide çalıştırır.
// Motorun betiği importScripts istediği için bu dosya klasik (module olmayan) bir worker'dır.
// Motor ve model MPL 2.0 lisanslıdır: https://github.com/browsermt/bergamot-translator, https://github.com/mozilla/translations
'use strict';

const ENGINE = 'https://cdn.jsdelivr.net/npm/@browsermt/bergamot-translator@0.4.9/worker/bergamot-translator-worker';
const MODELS = '/static/models/entr/'; // kaynak ve lisans: models/entr/README.md
// hash: açılmış dosyanın SHA-256 özeti. align: motorun istediği bellek hizası.
const FILES = {
  model: { path: 'model.entr.intgemm.alphas.bin.gz', align: 256, hash: 'ea3cd4ee09de190df265c78d84260e277a9a8a3ddff05eb55d72afe7fc0fdbf4' },
  lex: { path: 'lex.50.50.entr.s2t.bin.gz', align: 64, hash: '3aba0be842bd4c192659c781e6fdce8eb9b2b1fff29a40d22f75da369d59f46f' },
  vocab: { path: 'vocab.entr.spm.gz', align: 64, hash: 'a220363d60391f7ce3df8ec9785424dbc00c24d5786d1a4308cf8ca3ed3385c2' },
};
const CONFIG = `beam-size: 1
normalize: 1.0
word-penalty: 0
cpu-threads: 0
gemm-precision: int8shiftAlphaAll
skip-cost: true
alignment: soft
quiet: true
quiet-translation: true
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
`;
// Motorun beklediği matris işlemleri -> wasm dosyasındaki karşılıkları
const GEMM = {
  int8_prepare_a: 'int8PrepareAFallback',
  int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback',
  int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};

let service, model;
let saved = true;

async function sha256(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Sunucu dosyayı "Content-Encoding: gzip" ile yollarsa tarayıcı onu zaten açmış olur
async function unzip(buffer) {
  const [a, b] = new Uint8Array(buffer, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return buffer;
  return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

async function getFile({ path, hash }) {
  const url = MODELS + path;
  const cache = await caches.open('dub-models').catch(() => null);
  const hit = cache && await cache.match(url);
  if (hit) {
    const buffer = await hit.arrayBuffer();
    if (await sha256(buffer) === hash) return buffer;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Çeviri modeli indirilemedi (${res.status})`);
  const buffer = await unzip(await res.arrayBuffer());
  if (await sha256(buffer) !== hash) throw new Error('Çeviri modeli doğrulanamadı');
  try {
    await cache.put(url, new Response(buffer));
  } catch {
    saved = false; // diskte yer yok ya da önbellek kapalı: model bir dahaki sefere yeniden iner
  }
  return buffer;
}

function loadEngine() {
  return new Promise((resolve, reject) => {
    self.Module = {
      instantiateWasm(info, accept) {
        const wasm_gemm = Object.fromEntries(Object.entries(GEMM).map(([key, name]) => [key, (...args) => self.Module.asm[name](...args)]));
        WebAssembly.instantiateStreaming(fetch(ENGINE + '.wasm'), { ...info, wasm_gemm })
          .then(({ instance }) => accept(instance)).catch(reject);
        return {};
      },
      onRuntimeInitialized: () => resolve(),
      onAbort: (reason) => reject(new Error('Çeviri motoru durdu: ' + reason)),
    };
    importScripts(ENGINE + '.js');
  });
}

async function load() {
  const [files] = await Promise.all([
    Promise.all(Object.values(FILES).map(async (f) => ({ buffer: await getFile(f), align: f.align }))),
    loadEngine(),
  ]);
  const M = self.Module;
  const [weights, lex, vocab] = files.map(({ buffer, align }) => {
    const memory = new M.AlignedMemory(buffer.byteLength, align);
    memory.getByteArrayView().set(new Int8Array(buffer));
    return memory;
  });
  const vocabs = new M.AlignedMemoryList();
  vocabs.push_back(vocab);
  service = new M.BlockingService({ cacheSize: 0 });
  model = new M.TranslationModel(CONFIG, weights, lex, vocabs, null);
  return { saved };
}

function translate(text) {
  const M = self.Module;
  const input = new M.VectorString();
  const options = new M.VectorResponseOptions();
  let responses;
  try {
    input.push_back(text);
    options.push_back({ alignment: false, html: false, qualityScores: false });
    responses = service.translate(model, input, options);
    return responses.get(0).getTranslatedText();
  } finally {
    // wasm nesneleri kendiliğinden silinmez
    input.delete();
    options.delete();
    if (responses) responses.delete();
  }
}

self.onmessage = async ({ data: { id, type, text } }) => {
  try {
    self.postMessage({ id, result: type === 'load' ? await load() : translate(text) });
  } catch (e) {
    self.postMessage({ id, error: (e && e.message) || String(e) });
  }
};
