// Canlı dublajın isteğe bağlı "Kaliteli" çevirmeni: Helsinki-NLP OPUS-MT (CC BY 4.0), ekran kartında çalışır.
// Yaklaşık 590 MB'dir; dub-worker.js bu dosyayı yalnızca Kaliteli seçilince yükler.
import { AutoModelForSeq2SeqLM, MarianTokenizer, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
import { createStore } from './dub-store.mjs?v=1';

export const NAME = 'onnx-community/opus-mt-tc-big-en-tr';
const REVISION = 'ce128ea834a090aca240e4e113e7756e06cc78e0';

// Bu paketin tokenizer.json dosyasında kelime listesi alfabetik sıralanmış ve unk_id yanlış: numaralar modelinkiyle
// uyuşmadığı için çeviri anlamsız çıkıyor. Doğru numaralar aynı paketteki vocab.json dosyasında.
async function loadTokenizer() {
  const [json, config, ids] = await Promise.all(['tokenizer.json', 'tokenizer_config.json', 'vocab.json'].map(async (file) => {
    const res = await fetch(`https://huggingface.co/${NAME}/resolve/${REVISION}/${file}`, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`${file} indirilemedi (${res.status})`);
    return res.json();
  }));
  json.model.vocab.sort((a, b) => ids[a[0]] - ids[b[0]]);
  json.model.unk_id = ids['<unk>'];
  return new MarianTokenizer(json, config);
}

export async function loadOpus(progress) {
  // İşlemcide canlı dublaja yetişemez
  const adapter = navigator.gpu && await navigator.gpu.requestAdapter();
  if (!adapter) throw new Error('Tarayıcı ekran kartını kullanamıyor');
  const tokenizer = await loadTokenizer();
  // Ayar bütün kitaplık için geçerlidir: yalnızca bu model yüklenirken değiştirilir
  const store = createStore();
  const before = { useCustomCache: env.useCustomCache, customCache: env.customCache };
  let model;
  try {
    Object.assign(env, { useCustomCache: true, customCache: store });
    model = await AutoModelForSeq2SeqLM.from_pretrained(NAME, {
      revision: REVISION, device: 'webgpu', progress_callback: progress,
      dtype: { encoder_model: 'q4', decoder_model_merged: 'q4' },
    });
  } finally {
    Object.assign(env, before);
  }
  return {
    saved: !store.failed,
    async translate(text) {
      const output = await model.generate({ ...tokenizer(text), max_new_tokens: 200, num_beams: 1 });
      return tokenizer.batch_decode(output, { skip_special_tokens: true })[0].trim();
    },
    dispose: () => model.dispose(),
  };
}
