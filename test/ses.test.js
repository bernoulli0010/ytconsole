'use strict';
// Ses stüdyosu testleri: Fish Audio'ya gerçekten bağlanmaz, fetch sahte yanıt verir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const k of ['DATABASE_URL', 'VERCEL', 'RENDER', 'TRUST_PROXY', 'NODE_ENV', 'RESEND_API_KEY', 'FISH_MODEL']) delete process.env[k];
process.env.FISH_API_KEY = 'sahte-fish-anahtari';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ytconsole-test-'));
process.env.DATA_DIR = path.join(tmp, 'pg');
const app = require('../server');
const fish = require('../fish');

// Fish Audio'ya giden istekleri yakalar; forumun kendi adreslerine giden istekler gerçek fetch'e gider.
const realFetch = global.fetch;
const calls = [];
let reply = () => new Response('{}', { status: 200 });
global.fetch = async (url, opts = {}) => {
  if (String(url).startsWith('https://api.fish.audio')) {
    calls.push({ url: String(url), opts });
    return reply(String(url), opts);
  }
  return realFetch(url, opts);
};
const MP3 = Buffer.from([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 1, 2, 3]);
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt '), Buffer.alloc(40)]);

let server, base, admin, member;
const req = (url, cookie, opts = {}) => fetch(base + url, { redirect: 'manual', ...opts, headers: { Cookie: cookie || '', ...(opts.headers || {}) } });
const postJson = (url, cookie, body) => req(url, cookie, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
async function register(username) {
  const res = await fetch(base + '/kayit', {
    method: 'POST', redirect: 'manual', body: new URLSearchParams({ username, password: 'dogru-sifre', password2: 'dogru-sifre' }),
  });
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

before(async () => {
  await new Promise((ok) => { server = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await register('yonetici'); // ilk üye yönetici olur
  member = await register('siradan');
});
after(() => {
  global.fetch = realFetch;
  server.closeAllConnections();
  server.close();
  process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* yoksay */ } });
});

test('ses: ziyaretçi ve üye sayfayı, API\'yi ve menü bağlantısını görmez', async () => {
  for (const cookie of ['', member]) {
    assert.equal((await req('/ses-studyo', cookie)).status, 404);
    assert.equal((await req('/api/ses/sesler', cookie)).status, 404);
    assert.equal((await postJson('/api/ses/seslendir', cookie, { text: 'merhaba' })).status, 404);
    assert.doesNotMatch(await (await req('/', cookie)).text(), /href="\/ses-studyo"/);
  }
  assert.equal(calls.length, 0);
});

test('ses: yönetici sayfayı, menüyü ve dosyaları görür', async () => {
  const res = await req('/ses-studyo', admin);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control') || '', /no-store/);
  const html = await res.text();
  assert.match(html, /href="\/ses-studyo"/);
  assert.match(html, /data-on="1"/);
  assert.match(html, /<option value="s3-pro-free" selected>/);
  assert.match(html, /data-cue="laughing"/);
  assert.match(html, /data-wrap="whisper"/);
  assert.match(html, /data-cue="long pause"/);
  assert.match(html, /data-ses-pause/);
  for (const f of ['/static/ses.css', '/static/ses.js', '/static/ses-tts.mjs']) assert.equal((await req(f)).status, 200);
});

test('ses: yanıt beklerken ve MP3 okurken oluşan zaman aşımı tekrar denenebilir', async (t) => {
  const timeout = t.mock.method(AbortSignal, 'timeout');
  const fail = () => { throw new DOMException('deadline', 'TimeoutError'); };
  for (const response of [fail, () => ({ ok: true, arrayBuffer: fail })]) {
    reply = response;
    const res = await postJson('/api/ses/seslendir', admin, { text: 'Deneme' });
    assert.equal(res.status, 504);
    assert.equal((await res.json()).retryable, true);
  }
  const limit = require('../vercel.json').functions['api/index.js'].maxDuration * 1000;
  assert.ok(timeout.mock.calls.some(c => c.arguments[0] > 60000 && c.arguments[0] < limit));
});

test('ses: uzun metinde tekrar ve devam sadece eksik parçayı gönderir', async () => {
  const { SpeechJob } = await import('../public/static/ses-tts.mjs');
  const options = { model: 's3-pro-free', voiceId: 'voice123', speed: 1 };
  const text = ('A'.repeat(490) + '. ').repeat(25).slice(0, 12203);
  const job = new SpeechJob(text, options, 2000);
  assert.equal(job.parts.length, 25);
  const seen = [];
  const request = async (_, { body }) => {
    seen.push(body);
    if (seen.length === 2 || seen.length === 3) return Response.json({ retryable: true, error: 'Gecikti' }, { status: 504 });
    return new Response(MP3, { headers: { 'Content-Type': 'audio/mpeg' } });
  };
  const run = () => job.run(() => {}, request, async () => {});
  await assert.rejects(run(), /Gecikti/);
  assert.equal(job.audio().size, MP3.length);
  assert.ok(job.matches(text, options));
  for (const changed of [{ model: 's3-pro' }, { speed: 2 }, { voiceId: 'other' }]) {
    assert.ok(!job.matches(text, { ...options, ...changed }));
  }
  assert.ok(!job.matches(text + '!', options));
  await run();
  assert.ok(job.done);
  assert.equal(seen.length, 27);
  assert.equal(seen[1], seen[2]);
  assert.equal(seen[2], seen[3]);
  assert.equal(job.audio().size, MP3.length * 25);
});

test('ses: ücretli veya kalıcı hatada otomatik tekrar yok', async () => {
  const { SpeechJob } = await import('../public/static/ses-tts.mjs');
  for (const [model, retryable] of [['s3-pro', true], ['s3-pro-free', false]]) {
    const job = new SpeechJob('Merhaba', { model }, 2000);
    let count = 0;
    await assert.rejects(job.run(() => {}, async () => {
      count++;
      return Response.json({ retryable, error: 'Hata' }, { status: 502 });
    }, async () => {}), /Hata/);
    assert.equal(count, 1);
  }
});

test('ses: seslendirme anahtarı, modeli ve sesi doğru gönderir', async () => {
  calls.length = 0;
  reply = () => new Response(MP3, { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
  const res = await postJson('/api/ses/seslendir', admin, { text: 'Merhaba dünya.', voiceId: 'abcdef0123456789abcdef0123456789', model: 's3-pro', speed: 5 });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), MP3);
  const c = calls[0];
  assert.equal(c.url, 'https://api.fish.audio/v1/tts');
  assert.equal(c.opts.headers.Authorization, 'Bearer sahte-fish-anahtari');
  assert.equal(c.opts.headers.model, 's3-pro');
  const body = JSON.parse(c.opts.body);
  assert.equal(body.text, 'Merhaba dünya.');
  assert.equal(body.reference_id, 'abcdef0123456789abcdef0123456789');
  assert.equal(body.prosody.speed, 2);   // en fazla 2
  assert.equal(body.format, 'mp3');

  // Bilinmeyen model ücretsiz modele düşer, ses seçilmezse reference_id gönderilmez
  await postJson('/api/ses/seslendir', admin, { text: 'Selam', model: 'pahali-model' });
  assert.equal(calls[1].opts.headers.model, 's3-pro-free');
  assert.equal(JSON.parse(calls[1].opts.body).reference_id, undefined);
});

test('ses: hatalı girişler Fish Audio\'ya gitmeden reddedilir', async () => {
  calls.length = 0;
  assert.equal((await postJson('/api/ses/seslendir', admin, { text: '   ' })).status, 400);
  assert.equal((await postJson('/api/ses/seslendir', admin, { text: 'ş'.repeat(1001) })).status, 400);   // 2002 bayt
  assert.equal((await postJson('/api/ses/seslendir', admin, { text: 'a', voiceId: '../model' })).status, 400);
  assert.equal((await req('/api/ses/klonla?ad=Ben', admin, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: WAV })).status, 400); // izin yok
  assert.equal((await req('/api/ses/klonla?ad=Ben&izin=1', admin, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: Buffer.from('bozuk-veri') })).status, 400);
  assert.equal((await postJson('/api/ses/tasarla', admin, { instruction: 'a' })).status, 400);
  assert.equal((await req('/api/ses/sil/..%2Fx', admin, { method: 'POST' })).status, 400);
  assert.equal(calls.length, 0);
});

test('ses: Fish Audio hataları anlaşılır Türkçe mesaja çevrilir', async () => {
  reply = () => new Response(JSON.stringify({ status: 402, message: 'No credit' }), { status: 402, headers: { 'Content-Type': 'application/json' } });
  let res = await postJson('/api/ses/seslendir', admin, { text: 'Merhaba', model: 's3-pro' });
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /kredisi yetersiz/);
  reply = () => new Response('{}', { status: 401 });
  res = await req('/api/ses/sesler', admin);
  assert.match((await res.json()).error, /anahtarı geçersiz/);
});

test('ses: klonlama sesi özel model olarak yükler', async () => {
  calls.length = 0;
  reply = () => new Response(JSON.stringify({ _id: 'abcdef0123456789abcdef0123456789', title: 'Benim sesim', state: 'trained' }), { status: 201 });
  const res = await req(`/api/ses/klonla?ad=${encodeURIComponent('Benim sesim')}&izin=1&metin=${encodeURIComponent('Merhaba ben')}`, admin, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: WAV });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).voice, { id: 'abcdef0123456789abcdef0123456789', title: 'Benim sesim', state: 'trained' });
  const c = calls[0];
  assert.equal(c.url, 'https://api.fish.audio/model');
  assert.ok(c.opts.body instanceof FormData);
  assert.equal(c.opts.body.get('visibility'), 'private');
  assert.equal(c.opts.body.get('train_mode'), 'fast');
  assert.equal(c.opts.body.get('title'), 'Benim sesim');
  assert.equal(c.opts.body.get('texts'), 'Merhaba ben');
  const file = c.opts.body.get('voices');
  assert.equal(file.type, 'audio/wav');
  assert.equal(file.size, WAV.length);
});

test('ses: tasarım adaylarını ve ses listesini döndürür, silme çalışır', async () => {
  calls.length = 0;
  reply = (url) => {
    if (url.endsWith('/v1/voice-design')) return new Response(JSON.stringify({ candidates: [{ id: 'c1', index: 0, audio_base64: WAV.toString('base64'), sample_rate: 44100, duration_ms: 3000, text: 'Selam' }] }));
    if (url.includes('/model?')) return new Response(JSON.stringify({ total: 2, items: [{ _id: 'abcdef0123456789abcdef0123456789', type: 'tts', title: 'Anlatıcı', state: 'trained' }, { _id: 'x', type: 'tts', title: 'Bozuk' }] }));
    return new Response('{}');
  };
  let res = await postJson('/api/ses/tasarla', admin, { instruction: 'Derin erkek sesi', previewText: 'Selam' });
  const cand = (await res.json()).candidates[0];
  assert.equal(cand.mime, 'audio/wav');
  assert.equal(cand.data, WAV.toString('base64'));
  assert.equal(calls[0].opts.headers.model, 'voice-design-1');
  assert.deepEqual(JSON.parse(calls[0].opts.body), { instruction: 'Derin erkek sesi', language: 'tr', n: 2, reference_text: 'Selam' });

  res = await req('/api/ses/sesler', admin);
  const { voices } = await res.json();
  assert.deepEqual(voices.map((v) => v.title), ['Anlatıcı']);   // geçersiz kimlikli kayıt atlanır

  res = await req('/api/ses/sil/abcdef0123456789abcdef0123456789', admin, { method: 'POST' });
  assert.equal(res.status, 200);
  assert.equal(calls.at(-1).opts.method, 'DELETE');
  assert.equal(calls.at(-1).url, 'https://api.fish.audio/model/abcdef0123456789abcdef0123456789');
});

test('ses: anahtarın etrafındaki boşluk, tırnak ve satır sonu temizlenir', async () => {
  calls.length = 0;
  reply = () => new Response(MP3, { status: 200 });
  process.env.FISH_API_KEY = ' "Bearer sahte-fish-anahtari"\r\n';
  try {
    assert.equal((await postJson('/api/ses/seslendir', admin, { text: 'Merhaba' })).status, 200);
    assert.equal(calls[0].opts.headers.Authorization, 'Bearer sahte-fish-anahtari');
    // Bütün curl satırı yapıştırılmışsa içindeki anahtar alınır
    process.env.FISH_API_KEY = 'curl https://api.fish.audio/v1/tts -H "Authorization: Bearer sk-fish-Abc_123-x"';
    await postJson('/api/ses/seslendir', admin, { text: 'Merhaba' });
    assert.equal(calls[1].opts.headers.Authorization, 'Bearer sk-fish-Abc_123-x');
    // Geçersiz karakterli anahtar, anahtarı göstermeden anlaşılır hata verir
    process.env.FISH_API_KEY = 'gizli anahtarı';
    const res = await postJson('/api/ses/seslendir', admin, { text: 'Merhaba' });
    assert.equal(res.status, 503);
    const msg = (await res.json()).error;
    assert.match(msg, /FISH_API_KEY değeri hatalı: 14 karakter/);
    assert.match(msg, /boşluk/);
    assert.match(msg, /Türkçe ya da görünmez/);
    assert.doesNotMatch(msg, /gizli/);
    assert.equal(calls.length, 2);
  } finally { process.env.FISH_API_KEY = 'sahte-fish-anahtari'; }
});

test('ses: başka siteden gelen istek reddedilir', async () => {
  const res = await req('/api/ses/seslendir', admin, { method: 'POST', headers: { Origin: 'https://kotu.example', 'Content-Type': 'application/json' }, body: '{"text":"a"}' });
  assert.equal(res.status, 403);
});

test('ses: anahtar yoksa sayfa kurulum uyarısı gösterir, ofiste kurulum bekler', async () => {
  delete process.env.FISH_API_KEY;
  try {
    const html = await (await req('/ses-studyo', admin)).text();
    assert.match(html, /FISH_API_KEY/);
    assert.match(html, /data-on=""/);
    const res = await postJson('/api/ses/seslendir', admin, { text: 'Merhaba' });
    assert.equal(res.status, 503);
    const snap = await (await req('/api/ofis', admin)).json();
    assert.ok(JSON.stringify(snap).includes('sevda'));
  } finally { process.env.FISH_API_KEY = 'sahte-fish-anahtari'; }
  assert.equal(fish.audioMime(MP3), 'audio/mpeg');
});

test('ses: kütüphane araması filtreleri Fish Audio\'ya doğru çevirir ve sonucu temizler', async () => {
  calls.length = 0;
  reply = () => new Response(JSON.stringify({ total: 30, has_more: false, items: [
    { _id: 'c006808fee7148e5b7f8586f0a341ddf', type: 'tts', state: 'trained', title: 'Aylin', description: 'Sakin öğretmen sesi',
      cover_image: 'coverimage/c006808fee7148e5b7f8586f0a341ddf/9972d22909', author: { nickname: 'Fish' },
      samples: [{ text: 'Merhaba', audio: 'https://platform.r2.fish.audio/tasks/2026-10-12/89a2.mp3' }],
      tags: ['female', 'bilinmeyen', 'narration'], languages: ['tr'], task_count: 1234, like_count: 5, licensed: true },
    { _id: 'abcdef0123456789abcdef0123456789', type: 'tts', state: 'trained', title: 'Kötü', cover_image: 'javascript:alert(1)',
      samples: [{ text: 'x', audio: 'https://kotu.example/a.mp3' }], tags: [] },
    { _id: 'abcdef0123456789abcdef0123456780', type: 'svc', title: 'Ses dönüştürücü' },
  ] }));
  const res = await req('/api/ses/kesfet?q=anlat%C4%B1c%C4%B1&dil=tr&etiket=male,narration,hack&lisansli=1&sirala=populer&sayfa=2', admin);
  assert.equal(res.status, 200);
  const j = await res.json();
  const u = new URL(calls[0].url);
  assert.equal(u.pathname, '/model');
  assert.equal(u.searchParams.get('title'), 'anlatıcı');
  assert.equal(u.searchParams.get('language'), 'tr');
  assert.deepEqual(u.searchParams.getAll('tag'), ['male', 'narration']);   // listede olmayan etiket gönderilmez
  assert.equal(u.searchParams.get('licensed'), 'true');
  assert.equal(u.searchParams.get('sort_by'), 'task_count');
  assert.equal(u.searchParams.get('page_number'), '2');
  assert.equal(u.searchParams.get('self'), null);
  assert.equal(j.voices.length, 2);   // ses dönüştürücü (svc) atlanır
  assert.deepEqual(j.voices[0], {
    id: 'c006808fee7148e5b7f8586f0a341ddf', title: 'Aylin', description: 'Sakin öğretmen sesi', author: 'Fish',
    cover: 'https://public-platform.r2.fish.audio/coverimage/c006808fee7148e5b7f8586f0a341ddf/9972d22909',
    sample: 'https://platform.r2.fish.audio/tasks/2026-10-12/89a2.mp3', sampleText: 'Merhaba',
    tags: ['female', 'narration'], languages: ['tr'], uses: 1234, likes: 5, licensed: true,
  });
  assert.equal(j.voices[1].cover, '');    // güvensiz kapak adresi atılır
  assert.equal(j.voices[1].sample, '');   // Fish dışı örnek ses atılır
  assert.equal(j.more, false);            // 2. sayfada 48 ses gösterildi, toplam 30: devamı yok
});

test('ses: kütüphane varsayılanları ve tek ses bilgisi', async () => {
  calls.length = 0;
  reply = (url) => url.includes('/model/')
    ? new Response(JSON.stringify({ _id: 'abcdef0123456789abcdef0123456789', type: 'tts', title: 'Tek ses', tags: ['deep'] }))
    : new Response(JSON.stringify({ total: 0, items: [] }));
  const j = await (await req('/api/ses/kesfet?dil=xx&sirala=pahali&sayfa=999', admin)).json();
  assert.deepEqual(j, { voices: [], total: 0, more: false });
  const u = new URL(calls[0].url);
  assert.equal(u.searchParams.get('language'), null);
  assert.equal(u.searchParams.get('sort_by'), 'score');
  assert.equal(u.searchParams.get('page_number'), '40');
  const v = await (await req('/api/ses/ses/abcdef0123456789abcdef0123456789', admin)).json();
  assert.equal(v.voice.title, 'Tek ses');
  assert.equal((await req('/api/ses/ses/kotu..id', admin)).status, 400);
  assert.equal((await req('/api/ses/kesfet', member)).status, 404);
});
