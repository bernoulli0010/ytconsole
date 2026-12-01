'use strict';
// Canlı dublaj sayfası testleri: geçici veritabanı kullanır. Modeller tarayıcıda çalıştığı için burada denenmez.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

for (const k of ['DATABASE_URL', 'VERCEL', 'RENDER', 'TRUST_PROXY', 'NODE_ENV', 'RESEND_API_KEY']) delete process.env[k];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ytconsole-test-'));
process.env.DATA_DIR = path.join(tmp, 'pg');
const app = require('../server');
let server, base, admin, member;

const get = (url, cookie = '') => fetch(base + url, { redirect: 'manual', headers: { Cookie: cookie } });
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
  server.closeAllConnections();
  server.close();
  process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* yoksay */ } });
});

test('dublaj: ziyaretçi ve üye sayfayı da menüdeki bağlantıyı da görmez', async () => {
  for (const cookie of ['', member]) {
    assert.equal((await get('/dublaj', cookie)).status, 404);
    assert.doesNotMatch(await (await get('/', cookie)).text(), /href="\/dublaj"/);
  }
});

test('dublaj: yönetici sayfayı açar, sayfanın dosyaları sunulur', async () => {
  const res = await get('/dublaj', admin);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /no-store/);
  const html = await res.text();
  assert.match(html, /href="\/dublaj"/);
  assert.match(html, /src="\/static\/dub\.js/);
  // Ağır model kendiliğinden seçili gelmemeli: ilk seçenek Hızlı, hiçbir seçenek önceden işaretli değil
  assert.match(html, /data-dub-quality[^>]*>\s*<option value="fast">[^<]+<\/option>\s*<option value="best">/);
  for (const f of ['dub.js', 'dub-worker.js', 'dub-translate-worker.js', 'dub-text.mjs', 'dub-opus.mjs', 'dub-store.mjs', 'pcm-worklet.js']) {
    const file = await get('/static/' + f);
    assert.equal(file.status, 200, f);
    assert.match(file.headers.get('content-type'), /javascript/, f); // yanlış türde gelirse worker açılmaz
  }
});

test('dublaj: sunulan çeviri modeli, çevirmenin beklediği özetlerle aynı', async () => {
  const code = await (await get('/static/dub-translate-worker.js')).text();
  const files = [...code.matchAll(/path: '([^']+)', align: \d+, hash: '([0-9a-f]{64})'/g)];
  assert.equal(files.length, 3);
  for (const [, name, hash] of files) {
    const res = await get('/static/models/entr/' + name);
    assert.equal(res.status, 200, name);
    const data = zlib.gunzipSync(Buffer.from(await res.arrayBuffer()));
    assert.equal(crypto.createHash('sha256').update(data).digest('hex'), hash, name);
  }
});

test('dublaj: yarım cümle devamıyla birleşir, tam cümle bekletilmez', async () => {
  const { splitSentences } = await import('../public/static/dub-text.mjs');
  // Metin parçalarını sırayla verir, çeviriye giden cümleleri toplar
  const run = (...parts) => {
    const out = [];
    let tail = '';
    for (const [text, mode] of [...parts, ['', 'flush']]) {
      const r = splitSentences(tail, text, mode);
      out.push(...r.ready);
      tail = r.tail;
    }
    assert.equal(tail, '');
    return out;
  };
  assert.deepEqual(run(["That's 30.", 'pause'], ['Thousand hours of content.', 'pause']), ["That's 30 thousand hours of content."]);
  assert.deepEqual(run(["That's 30.", 'pause'], ['Now look at this.', 'pause']), ["That's 30.", 'Now look at this.']);
  assert.deepEqual(run(["It's just", 'pause'], ['everything is boring.', 'pause']), ["It's just everything is boring."]);
  assert.deepEqual(run(['I want to', 'cut'], ['show you this.', 'pause']), ['I want to show you this.']);
  assert.deepEqual(run(['I think...', 'pause'], ['you are right.', 'pause']), ['I think you are right.']);
  assert.deepEqual(run(['This makes it the meta and just.', 'pause'], ['You know, ten times more powerful.', 'pause']), ['This makes it the meta and just You know, ten times more powerful.']);
  // Bu kelimelerle cümle bitebilir: bekletilmez, sonrakiyle birleşmez
  for (const done of ["That's what it is.", 'Where are you from.', 'Just because.', "That's it."]) {
    assert.deepEqual(splitSentences('', done, 'pause'), { ready: [done], tail: '' });
  }
  assert.deepEqual(run(["It's just", 'pause']), ["It's just"]); // devamı gelmezse kaybolmaz

  // Noktasız ama bitmiş cümle duraklamada hemen çevrilir, sonrakiyle birleşmez
  const r = splitSentences('', 'Welcome back to the channel', 'pause');
  assert.deepEqual(r, { ready: ['Welcome back to the channel'], tail: '' });
  // Devamı hiç gelmeyen uzun metin sonsuza dek beklemez
  assert.equal(splitSentences('', 'word '.repeat(80) + 'and', 'cut').tail, '');
  assert.deepEqual(splitSentences('', '  ', 'pause'), { ready: [], tail: '' });
});

test('dublaj: çeviriye giden metinde yalnızca bilinen sözler düzeltilir', async () => {
  const { prepareForTranslation: fix } = await import('../public/static/dub-text.mjs');
  const cases = [
    ['I survived Hundred Days in minecraft bedrock.', 'I survived 100 days in Minecraft Bedrock.'],
    ['Never fucking mind.', 'Never mind.'],
    ['Wait hold on', 'Wait a minute.'],
    ['The thumbnails matter', 'The video covers matter.'],
    ['You need a high AVD.', 'You need a high average view duration.'],
    // Benzeyen ama farklı anlamlı sözler değişmez
    ['It took two hundred days.', 'It took two hundred days.'],
    ['Hold on to the rope.', 'Hold on to the rope.'],
    ['I work remotely.', 'I work remotely.'],
    ['Really?', 'Really?'],
  ];
  for (const [from, to] of cases) assert.equal(fix(from), to);
});

test('dublaj: uzun konuşma son bölümdeki en sessiz yerden bölünür', async () => {
  const { quietestSplit } = await import('../public/static/dub-text.mjs');
  const probs = Array(312).fill(0.9);
  probs[20] = 0;                               // aralığın dışında kalan sessizlik seçilmez
  probs[280] = probs[281] = probs[282] = 0.1;
  assert.equal(quietestSplit(probs, 62), 281);
  const flat = quietestSplit(Array(312).fill(0.9), 62);
  assert.ok(flat > 250 && flat <= 312);
});

test('dublaj: Gemini burç adına çevrilirse ekleriyle birlikte düzeltilir', async () => {
  const { fixTranslation: fix } = await import('../public/static/dub-text.mjs');
  const cases = [
    ['Gemini reads it.', 'İkizler açıklamayı okur.', 'Gemini açıklamayı okur.'],
    ['It gave Gemini the ability.', "İkizler'e yetenek verdi.", "Gemini'ye yetenek verdi."],
    ['It is in Gemini.', 'İkizlerde var.', "Gemini'de var."],
    ["Gemini's update.", 'İkizler burcu burada.', 'Gemini burada.'],
    // İngilizcede Gemini yoksa ya da konu astrolojiyse dokunulmaz
    ['The twins are here.', 'İkizler burada.', 'İkizler burada.'],
    ['My zodiac sign is Gemini.', 'Burcum İkizler.', 'Burcum İkizler.'],
    ['Gemini likes twins.', 'Gemini ikizleri sever.', 'Gemini ikizleri sever.'],
  ];
  for (const [en, from, to] of cases) assert.equal(fix(en, from), to);
});
