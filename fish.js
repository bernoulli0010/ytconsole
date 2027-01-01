'use strict';
// Ses stüdyosu: Fish Audio API'si ile seslendirme, ses klonlama ve ses tasarımı.
// Anahtar (FISH_API_KEY) yalnızca sunucuda kalır; tarayıcı forumun kendi adreslerini çağırır.

const API = 'https://api.fish.audio';
const TIMEOUT_MS = 55 * 1000;
// Ücretsiz modelin sırada beklediği süre de dahil. Vercel'in 300 sn sınırında
// oturum kontrolü, MP3 aktarımı ve hata yanıtı için 30 sn bırak.
const TTS_TIMEOUT_MS = 270 * 1000;

// Ücretsiz model varsayılan; ücretli model API kredisinden düşer.
const MODELS = {
  's3-pro-free': 'Ücretsiz (s3-pro-free)',
  's3-pro': 'Ücretli (s3-pro, 1 milyon bayt 15 $)',
};
const DEFAULT_MODEL = Object.prototype.hasOwnProperty.call(MODELS, process.env.FISH_MODEL) ? process.env.FISH_MODEL : 's3-pro-free';
const MAX_TTS_BYTES = 2000;   // bir istekte seslendirilecek en fazla metin (tarayıcı uzun metni böler)
const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
const VOICE_ID = /^[A-Za-z0-9_-]{8,64}$/;

class FishError extends Error {
  constructor(message, status, retryable = false) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

// Panelden yapıştırırken anahtarın başına/sonuna boşluk, satır sonu ya da tırnak karışabilir.
// Değere yanlışlıkla bütün bir curl satırı yapıştırılmışsa içindeki sk-fish-… anahtarı alınır.
function apiKey() {
  const raw = String(process.env.FISH_API_KEY || '');
  const m = raw.match(/sk-fish-[A-Za-z0-9_-]+/);
  return m ? m[0] : raw.replace(/^[\s"']+|[\s"']+$/g, '').replace(/^Bearer\s+/i, '');
}
const enabled = () => !!apiKey();

// Fish Audio'nun hata yanıtını Türkçe ve anlaşılır bir mesaja çevirir.
function explain(status, detail) {
  if (status === 401 || status === 403) return 'Fish Audio anahtarı geçersiz ya da bu işleme yetkisi yok. FISH_API_KEY değerini ve planını kontrol et.';
  if (status === 402) return 'Fish Audio kredisi yetersiz. Ücretsiz modeli seç ya da fish.audio\'dan API kredisi yükle.';
  if (status === 429) return 'Fish Audio şu an istek sınırında. Biraz bekleyip tekrar dene.';
  if (status === 413) return 'Ses dosyası çok büyük.';
  if (status >= 500) return 'Fish Audio şu an yanıt vermiyor. Biraz sonra tekrar dene.';
  return detail ? `Fish Audio isteği kabul etmedi: ${detail}` : 'Fish Audio isteği kabul etmedi.';
}

function networkError(err, signal) {
  const code = err?.cause?.code || err?.cause?.name;
  if (signal.aborted || err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return new FishError('Fish Audio zamanında yanıt vermedi. Biraz bekleyip tekrar dene.', 504, true);
  }
  return new FishError(`Fish Audio'ya ulaşılamadı${code ? ` (${String(code).slice(0, 40)})` : ''}.`, 502, true);
}

async function call(path, { method = 'GET', headers = {}, body, signal = AbortSignal.timeout(TIMEOUT_MS) } = {}) {
  if (!enabled()) throw new FishError('Ses stüdyosu için FISH_API_KEY tanımlı değil.', 503);
  const key = apiKey();
  // Anahtarı göstermeden biçimini denetle: yalnızca harf, rakam, - ve _ olmalı.
  if (!/^[A-Za-z0-9_-]+$/.test(key)) {
    const bad = [...key].filter((ch) => !/[A-Za-z0-9_-]/.test(ch));
    const kinds = [...new Set(bad.map((ch) => (/\s/.test(ch) ? 'boşluk/satır sonu' : ch.charCodeAt(0) > 126 ? 'Türkçe ya da görünmez karakter' : `"${ch}"`)))];
    throw new FishError(`Vercel'deki FISH_API_KEY değeri hatalı: ${key.length} karakter, içinde ${kinds.join(', ')} var. Değere yalnızca fish.audio'dan kopyaladığın anahtarı (sk-fish-… ile başlayan) yapıştır, ardından Redeploy yap.`, 503);
  }
  let res;
  try {
    res = await fetch(API + path, {
      method, body,
      headers: { Authorization: `Bearer ${key}`, ...headers },
      signal,
    });
  } catch (err) {
    throw networkError(err, signal);
  }
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      detail = String((j && (j.message || j.detail || j.reason)) || '').slice(0, 300);
      if (typeof (j && j.detail) === 'object') detail = JSON.stringify(j.detail).slice(0, 300);
    } catch { /* gövde JSON değil */ }
    throw new FishError(explain(res.status, detail), res.status, res.status >= 500 || res.status === 408);
  }
  return res;
}

// Ses verisinin türünü ilk baytlarından bulur.
function audioMime(buf) {
  if (!buf || buf.length < 4) return '';
  const head = buf.subarray(0, 4).toString('latin1');
  if (head === 'RIFF') return 'audio/wav';
  if (head === 'OggS') return 'audio/ogg';
  if (head === 'fLaC') return 'audio/flac';
  if (head.startsWith('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio/webm';
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp') return 'audio/mp4';
  return '';
}
const EXT = { 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/mpeg': 'mp3', 'audio/webm': 'webm', 'audio/mp4': 'm4a' };

// Metni seslendirir, MP3 döner.
async function tts({ text, voiceId, model, speed, volume, temperature }) {
  const t = String(text || '').trim();
  if (!t) throw new FishError('Seslendirilecek metni yaz.', 400);
  if (Buffer.byteLength(t) > MAX_TTS_BYTES) throw new FishError('Metin parçası çok uzun.', 400);
  if (voiceId && !VOICE_ID.test(voiceId)) throw new FishError('Geçersiz ses.', 400);
  const sp = Math.min(2, Math.max(0.5, Number(speed) || 1));
  const body = { text: t, format: 'mp3', mp3_bitrate: 128, normalize: true, language: 'tr', latency: 'balanced', prosody: { speed: sp } };
  // İsteğe bağlı: ses yüksekliği (dB) ve ifade (sıcaklık); verilmezse Fish'in varsayılanı kullanılır
  if (volume !== undefined && Number.isFinite(Number(volume))) body.prosody.volume = Math.min(20, Math.max(-20, Number(volume)));
  if (temperature !== undefined && Number.isFinite(Number(temperature))) body.temperature = Math.min(1, Math.max(0.1, Number(temperature)));
  if (voiceId) body.reference_id = voiceId;
  const m = Object.prototype.hasOwnProperty.call(MODELS, model) ? model : DEFAULT_MODEL;
  const signal = AbortSignal.timeout(TTS_TIMEOUT_MS);
  const res = await call('/v1/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', model: m }, body: JSON.stringify(body), signal });
  // fetch başlıklar geldiğinde tamamlanır. MP3 okunurken de süre dolabilir.
  let audio;
  try { audio = Buffer.from(await res.arrayBuffer()); }
  catch (err) { throw networkError(err, signal); }
  if (!audio.length) throw new FishError('Fish Audio boş ses döndürdü.', 502, true);
  return audio;
}

// Hesaptaki (çalışma alanındaki) kayıtlı sesler.
async function voices() {
  const res = await call('/model?self=true&page_size=100&sort_by=created_at');
  const j = await res.json();
  return (Array.isArray(j && j.items) ? j.items : []).filter((v) => v && v.type === 'tts').map((v) => ({
    id: String(v._id || ''), title: String(v.title || 'Adsız ses'), state: String(v.state || ''),
    visibility: String(v.visibility || ''), created: String(v.created_at || ''),
  })).filter((v) => VOICE_ID.test(v.id));
}

// Ses kaydından kalıcı ses oluşturur (klon ya da tasarlanmış sesin kaydı).
async function createVoice({ title, audio, text, kind }) {
  const name = String(title || '').trim().slice(0, 60);
  if (!name) throw new FishError('Sese bir ad ver.', 400);
  const mime = audioMime(audio);
  if (!mime) throw new FishError('Ses dosyası okunamadı. WAV, MP3, OGG, WEBM ya da FLAC yükle.', 400);
  if (audio.length > MAX_AUDIO_BYTES) throw new FishError('Ses dosyası 4 MB\'tan büyük olamaz.', 413);
  const form = new FormData();
  form.append('type', 'tts');
  form.append('train_mode', 'fast');
  form.append('visibility', 'private');
  form.append('title', name);
  form.append('description', kind === 'tasarim' ? 'ytconsole ses stüdyosunda tasarlandı' : 'ytconsole ses stüdyosunda klonlandı');
  form.append('enhance_audio_quality', 'true');
  form.append('voices', new Blob([audio], { type: mime }), `ornek.${EXT[mime]}`);
  const t = String(text || '').trim().slice(0, 1000);
  if (t) form.append('texts', t);
  const res = await call('/model', { method: 'POST', body: form });
  const v = await res.json();
  return { id: String(v._id || ''), title: String(v.title || name), state: String(v.state || '') };
}

// Yazılı tariften iki aday ses üretir.
async function design({ instruction, previewText }) {
  const ins = String(instruction || '').trim().slice(0, 2000);
  if (ins.length < 3) throw new FishError('Sesi birkaç kelimeyle tarif et.', 400);
  const body = { instruction: ins, language: 'tr', n: 2 };
  const pt = String(previewText || '').trim().slice(0, 150);
  if (pt) body.reference_text = pt;
  const res = await call('/v1/voice-design', { method: 'POST', headers: { 'Content-Type': 'application/json', model: 'voice-design-1' }, body: JSON.stringify(body) });
  const j = await res.json();
  return (Array.isArray(j && j.candidates) ? j.candidates : []).slice(0, 4).map((c, i) => {
    const data = String(c.audio_base64 || '');
    return { id: String(c.id || i), data, mime: audioMime(Buffer.from(data.slice(0, 64), 'base64')) || 'audio/wav', durationMs: Number(c.duration_ms) || 0, text: String(c.text || pt) };
  }).filter((c) => c.data);
}

// ---------- Ses kütüphanesi (Fish Audio'daki herkese açık sesler) ----------
const LANGS = { tr: 'Türkçe', en: 'İngilizce', de: 'Almanca', es: 'İspanyolca', fr: 'Fransızca', ar: 'Arapça', ru: 'Rusça', ja: 'Japonca', '': 'Tüm diller' };
// Fish etiketleri → Türkçe ad. Yalnızca bu listedekiler filtre olarak gönderilir.
const TAGS = {
  male: 'Erkek', female: 'Kadın', young: 'Genç', 'middle-aged': 'Orta yaş', old: 'Yaşlı',
  narration: 'Anlatım', documentary: 'Belgesel', educational: 'Eğitici', 'social-media': 'Sosyal medya', 'character-voice': 'Karakter',
  deep: 'Derin', calm: 'Sakin', energetic: 'Enerjik', dramatic: 'Dramatik', mysterious: 'Gizemli', professional: 'Profesyonel',
  conversational: 'Sohbet', clear: 'Net', warm: 'Sıcak', authoritative: 'Otoriter', news: 'Haber', storytelling: 'Hikâye',
};
const SORTS = { score: 'score', populer: 'task_count', yeni: 'created_at' };
const COVER_BASE = 'https://public-platform.r2.fish.audio/';
const SAMPLE_URL = /^https:\/\/[a-z0-9.-]+\.fish\.audio\/[A-Za-z0-9/._-]+\.(mp3|wav|ogg|opus|m4a)$/;
const PAGE_SIZE = 24;

function cleanVoice(v) {
  const s = (Array.isArray(v.samples) ? v.samples : []).find((x) => x && SAMPLE_URL.test(String(x.audio || '')));
  const cover = String(v.cover_image || '');
  const author = v.author || {};
  return {
    id: String(v._id || ''), title: String(v.title || 'Adsız ses').trim().slice(0, 80),
    description: String(v.description || '').trim().slice(0, 240),
    author: String(author.nickname || '').trim().slice(0, 40),
    cover: /^[A-Za-z0-9/._-]+$/.test(cover) && cover ? COVER_BASE + cover : '',
    sample: s ? s.audio : '', sampleText: s ? String(s.text || '').slice(0, 300) : '',
    tags: (Array.isArray(v.tags) ? v.tags : []).map(String).filter((t) => TAGS[t]).slice(0, 6),
    languages: (Array.isArray(v.languages) ? v.languages : []).map(String).slice(0, 4),
    uses: Number(v.task_count) || 0, likes: Number(v.like_count) || 0, licensed: !!v.licensed,
  };
}

async function explore({ q, lang, tags, licensed, sort, page }) {
  const p = new URLSearchParams({ page_size: String(PAGE_SIZE), page_number: String(Math.min(40, Math.max(1, Number(page) || 1))), sort_by: SORTS[sort] || 'score' });
  const text = String(q || '').trim().slice(0, 60);
  if (text) p.set('title', text);
  if (Object.prototype.hasOwnProperty.call(LANGS, lang) && lang) p.set('language', lang);
  for (const t of (Array.isArray(tags) ? tags : []).filter((x) => Object.prototype.hasOwnProperty.call(TAGS, x)).slice(0, 6)) p.append('tag', t);
  if (licensed) p.set('licensed', 'true');
  const j = await (await call(`/model?${p}`)).json();
  const items = (Array.isArray(j && j.items) ? j.items : []).filter((v) => v && v.type === 'tts' && v.state !== 'failed').map(cleanVoice).filter((v) => VOICE_ID.test(v.id));
  const total = Number(j && j.total) || 0;
  return { voices: items, total, more: !!(j && j.has_more) || (Number(page) || 1) * PAGE_SIZE < total };
}

async function voiceInfo(id) {
  if (!VOICE_ID.test(String(id || ''))) throw new FishError('Geçersiz ses.', 400);
  return cleanVoice(await (await call(`/model/${id}`)).json());
}

async function deleteVoice(id) {
  if (!VOICE_ID.test(String(id || ''))) throw new FishError('Geçersiz ses.', 400);
  await call(`/model/${id}`, { method: 'DELETE' });
}

module.exports = { LANGS, TAGS, SORTS, explore, voiceInfo, cleanVoice, MODELS, DEFAULT_MODEL, MAX_TTS_BYTES, MAX_AUDIO_BYTES, VOICE_ID, FishError, enabled, audioMime, tts, voices, createVoice, design, deleteVoice };
