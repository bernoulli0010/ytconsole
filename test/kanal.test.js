'use strict';
// Kanallarım testleri: kanal ekleme, pano kartları, taşıma, kapak, komut ve cevap ayrıştırma.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const k of ['DATABASE_URL', 'VERCEL', 'RENDER', 'TRUST_PROXY', 'NODE_ENV', 'RESEND_API_KEY', 'YOUTUBE_API_KEY', 'FISH_API_KEY', 'ANTHROPIC_API_KEY']) delete process.env[k];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ytconsole-test-'));
process.env.DATA_DIR = path.join(tmp, 'pg');
const app = require('../server');
const kanal = require('../kanal');
const ofis = require('../ofis');

let server, base, admin, member;
const req = (url, cookie, opts = {}) => fetch(base + url, { redirect: 'manual', ...opts, headers: { Cookie: cookie || '', ...(opts.headers || {}) } });
const postJson = (url, cookie, body) => req(url, cookie, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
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

let chId, t1, t2;

test('kanal: ziyaretçi ve üye sayfaları, API\'yi ve menü bağlantısını görmez', async () => {
  for (const cookie of ['', member]) {
    assert.equal((await req('/kanallar', cookie)).status, 404);
    assert.equal((await req('/kanallar/1', cookie)).status, 404);
    assert.equal((await postJson('/api/kanal/ekle', cookie, { title: 'X' })).status, 404);
    assert.equal((await req('/api/kanal/1/kartlar', cookie)).status, 404);
    assert.doesNotMatch(await (await req('/', cookie)).text(), /href="\/kanallar"/);
  }
});

test('kanal: yönetici kanal ekler, düğüm olarak görür', async () => {
  let res = await req('/kanallar', admin);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control') || '', /no-store/);
  assert.match(await res.text(), /Henüz kanal yok/);
  assert.equal((await postJson('/api/kanal/ekle', admin, { title: '   ' })).status, 400);
  res = await postJson('/api/kanal/ekle', admin, { title: 'Kahve <Kanalı>' });
  assert.equal(res.status, 200);
  chId = (await res.json()).id;
  const html = await (await req('/kanallar', admin)).text();
  assert.match(html, /href="\/kanallar"/);
  assert.match(html, new RegExp(`href="/kanallar/${chId}"`));
  assert.match(html, /Kahve &lt;Kanalı&gt;/);
  assert.match(html, /Bağlı değil/);
  // Arama anahtarı yoksa açık bir hata verir
  assert.equal((await req('/api/kanal/ara?q=kahve', admin)).status, 503);
  for (const f of ['/static/kanal.css', '/static/kanal.js', '/static/trendler.css', '/static/trendler.js']) assert.equal((await req(f)).status, 200);
  // Trend formatlar: yalnızca yönetici; kanaldan gelindiyse panoya dönüş bağlantısı olur
  for (const cookie of ['', member]) assert.equal((await req('/kanallar/trendler', cookie)).status, 404);
  const tr = await (await req(`/kanallar/trendler?kanal=${chId}`, admin)).text();
  assert.match(tr, /Trend formatlarını keşfet/);
  assert.match(tr, new RegExp(`href="/kanallar/${chId}#basliklar"`));
  assert.match(tr, /"slug":"stop-ing"/);
  assert.match(html, /href="\/kanallar\/trendler"/);
});

test('kanal: merkezler sekme olur, düğümler sürüklenen yerde kalır', async () => {
  // İlk merkez kendiliğinden vardır; yenisi açılır ve kendi sekmesinde boş görünür
  let html = await (await req('/kanallar', admin)).text();
  const first = +html.match(/data-hub="(\d+)"/)[1];
  assert.equal((await postJson('/api/kanal/merkez', admin, { name: '  ' })).status, 400);
  assert.equal((await postJson('/api/kanal/merkez', member, { name: 'X' })).status, 404);
  const second = (await (await postJson('/api/kanal/merkez', admin, { name: 'Oyun <Ağı>' })).json()).id;
  html = await (await req(`/kanallar?merkez=${second}`, admin)).text();
  assert.match(html, /Oyun &lt;Ağı&gt;/);
  assert.match(html, /Henüz kanal yok/);
  assert.ok(html.includes(`href="/kanallar?merkez=${first}"`));
  // Bu merkeze kanal eklenir; ilk merkezin sekmesinde görünmez
  const cid = (await (await postJson('/api/kanal/ekle', admin, { title: 'Oyun Kanalı', hubId: second })).json()).id;
  assert.doesNotMatch(await (await req(`/kanallar?merkez=${first}`, admin)).text(), /Oyun Kanalı/);
  // Ad ve konumlar kaydedilir
  assert.equal((await postJson(`/api/kanal/merkez/${second}`, admin, { name: 'Oyun', x: 40, y: 99999 })).status, 200);
  assert.equal((await postJson(`/api/kanal/${cid}/konum`, admin, { x: -30, y: 80 })).status, 200);
  html = await (await req(`/kanallar?merkez=${second}`, admin)).text();
  assert.match(html, /data-kn-hub-name[^>]*>Oyun</);
  assert.match(html, /translate: 40px 5000px/);
  assert.match(html, /translate: -30px 80px/);
  // Merkez silinince kanalı ilk merkeze geçer; son merkez silinemez
  const del = await (await postJson(`/api/kanal/merkez/${second}/sil`, admin)).json();
  assert.equal(del.to, first);
  assert.match(await (await req(`/kanallar?merkez=${first}`, admin)).text(), /Oyun Kanalı/);
  assert.equal((await postJson(`/api/kanal/merkez/${first}/sil`, admin)).status, 400);
  await postJson(`/api/kanal/${cid}/sil`, admin);
});

test('Video Hattı panel adresini ve pano sırasını kanala özel kaydeder', async () => {
  const other = (await (await postJson('/api/kanal/ekle', admin, { title: 'İkinci pano' })).json()).id;
  const endpoint = `/api/kanal/${other}/video-hatti`;
  const automatic = (await (await req('/kanallar/' + other, admin)).text()).match(/href="(https:\/\/[^"]+\/kanal\/\d+\/)"/)[1];
  const target = new URL(automatic);
  assert.equal(target.pathname, '/kanal/' + other + '/');
  const profile = { lang: 'de', speed: 1.2, voiceId: 'testvoice', editing: 'Kısa geçişler' };
  const update = { panelUrl: '', order: kanal.STAGE_IDS, profile };
  assert.equal((await postJson(endpoint, admin, update)).status, 200);
  const card = (await (await postJson('/api/kanal/' + other + '/kart', admin, { title: 'Deneme' })).json()).task;
  assert.equal(card.voice.speed, 1.2);
  assert.equal(card.scriptLang, 'de');
  const entry = await req('/kanallar/' + other + '/panel-giris?hedef=' + encodeURIComponent(target.origin), admin);
  const callback = new URL(entry.headers.get('location'));
  assert.equal(callback.searchParams.get('kanal'), String(other));
  const token = { ticket: callback.hash.slice(1), origin: target.origin };
  const grant = await (await postJson('/api/kanal/' + other + '/panel-giris', '', token)).json();
  assert.equal(grant.channel.binding, 'yt-' + other);
  assert.deepEqual(grant.channel.cards.map(item => item.id), [card.id]);
  assert.equal(grant.channel.profile.editing, profile.editing);
  const settings = { panelUrl: 'http://127.0.0.1:49400/#', order: [...kanal.STAGE_IDS].reverse() };
  assert.equal((await postJson(endpoint, member, settings)).status, 404);
  assert.equal((await postJson(endpoint, admin, settings)).status, 200);
  const origin = 'https://panel.example';
  await postJson(endpoint, admin, { ...settings, panelUrl: origin });
  const login = `/kanallar/${other}/panel-giris?hedef=${encodeURIComponent(origin)}`;
  assert.equal((await req(login, member)).status, 404);
  assert.equal((await req(login + 'x', admin)).status, 404);
  const redirect = await req(login, admin);
  assert.equal(redirect.status, 302);
  const ticket = new URL(redirect.headers.get('location')).hash.slice(1);
  const redeem = (id, target) => postJson(`/api/kanal/${id}/panel-giris`, '', { ticket, origin: target });
  assert.equal((await redeem(chId, origin)).status, 403);
  assert.equal((await redeem(other, origin + 'x')).status, 403);
  assert.equal((await redeem(other, origin)).status, 200);
  assert.equal((await redeem(other, origin)).status, 403);
  await postJson(endpoint, admin, settings);
  assert.equal((await postJson(endpoint, admin, { ...settings, order: [] })).status, 400);
  assert.equal((await postJson(endpoint, admin, { ...settings, panelUrl: 'javascript:void(0)' })).status, 400);
  for (const id of [other, chId]) {
    const html = await (await req(`/kanallar/${id}`, admin)).text();
    assert.equal(html.includes(`href="${settings.panelUrl}"`), id === other);
    const board = JSON.parse(html.split('id="kn-boot">')[1].split('</script>')[0]);
    assert.deepEqual(board.stages.map(s => s.id), id === other ? settings.order : kanal.STAGE_IDS);
  }
  await postJson(`/api/kanal/${other}/sil`, admin);
});

test('kanal: pano açılır, kart eklenir ve kaydedilir', async () => {
  const page = await req(`/kanallar/${chId}`, admin);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /id="kn-boot"/);
  assert.match(html, /data-kn-autotag/);
  assert.match(html, /data-cue="laughing"/);
  assert.doesNotMatch(html.split('id="kn-boot">')[1].split('</script>')[0], /<\//);
  assert.equal((await req('/kanallar/99999', admin)).status, 404);

  let r = await postJson(`/api/kanal/${chId}/kart`, admin, { title: 'İlk video', stage: 'script' });
  t1 = (await r.json()).task;
  assert.equal(t1.stage, 'script');
  assert.deepEqual(t1.done, { script: false, voice: false, thumbnail: false, seo: false, publish: false });
  r = await postJson(`/api/kanal/${chId}/kart`, admin, { title: 'İkinci video', stage: 'bilinmeyen' });
  t2 = (await r.json()).task;
  assert.equal(t2.stage, 'script');

  r = await postJson(`/api/kanal/kart/${t1.id}`, admin, {
    script: 'Merhaba dünya. Bu bir senaryo.',
    seo: { description: 'Açıklama', hashtags: ['kahve', '#Kahve', '#çay!'], tags: ['a', 'b', 'a'] },
    voice: { speed: 9, voiceId: 'kötü id', ready: true, audioUrl: 'javascript:alert(1)' },
    publish: { at: 1893456000000, videoUrl: 'https://youtu.be/x' },
  });
  const t = (await r.json()).task;
  assert.equal(t.script, 'Merhaba dünya. Bu bir senaryo.');
  assert.deepEqual(t.seo.hashtags, ['#kahve', '#çay']);
  assert.deepEqual(t.seo.tags, ['a', 'b']);
  assert.equal(t.voice.speed, 2);
  assert.equal(t.voice.voiceId, '');
  assert.equal(t.voice.audioUrl, '');
  assert.equal(t.publish.at, 1893456000000);
  assert.deepEqual(t.done, { script: true, voice: true, thumbnail: false, seo: true, publish: true });
  assert.equal((await postJson(`/api/kanal/kart/${t1.id}`, admin, { title: '' })).status, 400);
  assert.equal((await postJson(`/api/kanal/kart/${t1.id}`, admin, { thumbUrl: 'ftp://x' })).status, 400);
});

test('kanal: Türkçe alan kaydedilir, çeviri komutu iki yönde hazırlanır', async () => {
  let r = await postJson(`/api/kanal/kart/${t2.id}`, admin, { script: 'Hello world.', scriptTr: 'Merhaba dünya.', scriptLang: 'de' });
  let t = (await r.json()).task;
  assert.equal(t.scriptTr, 'Merhaba dünya.');
  assert.equal(t.scriptLang, 'de');
  t = (await (await postJson(`/api/kanal/kart/${t2.id}`, admin, { scriptLang: 'xx' })).json()).task;
  assert.equal(t.scriptLang, 'en');
  assert.equal(t.scriptTr, 'Merhaba dünya.');

  // Anahtar yokken komut döner: Türkçe -> senaryonun dili
  r = await postJson('/api/kanal/ceviri', admin, { tid: t2.id, yon: 'hedef', lang: 'en', text: 'Merhaba dünya.' });
  let j = await r.json();
  assert.equal(r.status, 200);
  assert.match(j.prompt, /Türkçe YouTube seslendirme metnini İngilizce diline/);
  assert.match(j.prompt, /Merhaba dünya\./);
  // Senaryo -> Türkçe
  j = await (await postJson('/api/kanal/ceviri', admin, { tid: t2.id, yon: 'tr', lang: 'en', text: 'Hello world.' })).json();
  assert.match(j.prompt, /İngilizce YouTube seslendirme metnini Türkçe diline/);
  assert.equal((await postJson('/api/kanal/ceviri', admin, { tid: t2.id, yon: 'hedef', lang: 'en', text: '  ' })).status, 422);
  assert.equal((await postJson('/api/kanal/ceviri', admin, { tid: t2.id, yon: 'hedef', lang: 'tr', text: 'Selam' })).status, 422);
  assert.equal((await postJson('/api/kanal/ceviri', member, { tid: t2.id, yon: 'hedef', lang: 'en', text: 'Selam' })).status === 200, false);

  assert.equal(kanal.cleanTranslation('```\nHello there.\n```'), 'Hello there.');
  assert.equal(kanal.cleanTranslation('"Hello there."'), 'Hello there.');
});

test('kanal: kartlar sütunlar arasında taşınır ve sıralanır', async () => {
  let r = await postJson(`/api/kanal/kart/${t1.id}/tasi`, admin, { stage: 'voice' });
  assert.equal((await r.json()).task.stage, 'voice');
  await postJson(`/api/kanal/kart/${t2.id}/tasi`, admin, { stage: 'voice', index: 0 });
  let list = (await (await req(`/api/kanal/${chId}/kartlar`, admin)).json()).tasks.filter((x) => x.stage === 'voice').sort((a, b) => a.sort - b.sort);
  assert.deepEqual(list.map((x) => x.id), [t2.id, t1.id]);
  assert.equal((await postJson(`/api/kanal/kart/${t1.id}/tasi`, admin, { stage: 'yok' })).status, 400);
  r = await postJson(`/api/kanal/kart/${t1.id}/kopyala`, admin);
  const copy = (await r.json()).task;
  assert.match(copy.title, /kopya/);
  assert.equal(copy.publish.at, null);
  assert.equal((await postJson(`/api/kanal/kart/${copy.id}/sil`, admin)).status, 200);
  list = (await (await req(`/api/kanal/${chId}/kartlar`, admin)).json()).tasks;
  assert.equal(list.length, 2);
});

test('kanal: kapak yalnızca gerçek görsel olarak kabul edilir', async () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
  let r = await req(`/api/kanal/kart/${t1.id}/kapak`, admin, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: Buffer.from('<svg onload=alert(1)>') });
  assert.equal(r.status, 400);
  r = await req(`/api/kanal/kart/${t1.id}/kapak`, admin, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: png });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).task.done.thumbnail, true);
  r = await req(`/api/kanal/kart/${t1.id}/kapak`, admin);
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.equal((await req(`/api/kanal/kart/${t1.id}/kapak`, member)).status, 404);
  r = await postJson(`/api/kanal/kart/${t1.id}/kapak-sil`, admin);
  assert.equal((await r.json()).task.done.thumbnail, false);
});

test('kanal: kartta 3 kapak seçeneği olur, ek kapak ana kapak yapılır', async () => {
  const up = (n, body) => req(`/api/kanal/kart/${t1.id}/kapak?n=${n}`, admin, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body });
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]);
  assert.equal((await up(4, png)).status, 400);
  assert.equal((await up(2, Buffer.from('düz metin dosyası'))).status, 400);
  let t = (await (await up(2, png)).json()).task;
  assert.deepEqual(t.thumbs, [2]);
  assert.equal(t.done.thumbnail, false); // ek kapak ana kapak sayılmaz
  t = (await (await up(3, jpg)).json()).task;
  assert.deepEqual(t.thumbs, [2, 3]);
  let r = await req(`/api/kanal/kart/${t1.id}/kapak?n=3`, admin);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.equal((await req(`/api/kanal/kart/${t1.id}/kapak?n=3`, member)).status, 404);
  assert.equal((await req(`/api/kanal/kart/${t1.id}/kapak?n=1`, admin)).status, 404);

  // Ana kapak yokken 3. kapak ana olur, 3. yuva boşalır
  t = (await (await postJson(`/api/kanal/kart/${t1.id}/kapak-ana?n=3`, admin)).json()).task;
  assert.equal(t.hasThumb, true);
  assert.deepEqual(t.thumbs, [2]);
  assert.equal((await req(`/api/kanal/kart/${t1.id}/kapak`, admin)).headers.get('content-type'), 'image/jpeg');
  // Ana kapak varken yer değiştirirler
  t = (await (await postJson(`/api/kanal/kart/${t1.id}/kapak-ana?n=2`, admin)).json()).task;
  assert.deepEqual(t.thumbs, [2]);
  assert.equal((await req(`/api/kanal/kart/${t1.id}/kapak`, admin)).headers.get('content-type'), 'image/png');
  assert.equal((await req(`/api/kanal/kart/${t1.id}/kapak?n=2`, admin)).headers.get('content-type'), 'image/jpeg');
  assert.equal((await postJson(`/api/kanal/kart/${t1.id}/kapak-ana?n=3`, admin)).status, 404);
  assert.equal((await postJson(`/api/kanal/kart/${t1.id}/kapak-ana?n=1`, admin)).status, 400);

  // Kopyalanan kart ek kapakları da alır
  const copy = (await (await postJson(`/api/kanal/kart/${t1.id}/kopyala`, admin)).json()).task;
  assert.deepEqual(copy.thumbs, [2]);
  assert.equal((await postJson(`/api/kanal/kart/${copy.id}/sil`, admin)).status, 200);

  t = (await (await postJson(`/api/kanal/kart/${t1.id}/kapak-sil?n=2`, admin)).json()).task;
  assert.deepEqual(t.thumbs, []);
  assert.equal(t.hasThumb, true);
  await postJson(`/api/kanal/kart/${t1.id}/kapak-sil`, admin);
});

test('kanal: claude komutu ve cevabı', async () => {
  let r = await postJson('/api/kanal/komut', admin, { kind: 'script', tid: t1.id, options: { style: 'hikaye', length: 'kisa', lang: 'en' } });
  const { prompt } = await r.json();
  assert.match(prompt, /İlk video/);
  assert.match(prompt, /Hikâye anlatımı/);
  assert.match(prompt, /İngilizce/);
  assert.match(prompt, /=== SENARYO ===/);
  r = await postJson('/api/kanal/komut', admin, { kind: 'seo', tid: t1.id });
  assert.match((await r.json()).prompt, /Merhaba dünya/);
  assert.equal((await postJson('/api/kanal/komut', admin, { kind: 'x', tid: t1.id })).status, 400);
  assert.equal((await postJson('/api/kanal/komut', admin, { kind: 'seo', tid: 99999 })).status, 404);

  const reply = 'İşte:\n=== SENARYO ===\nBir zamanlar.\n\nSon.\n=== AÇIKLAMA ===\nGüzel bir video.\n=== HASHTAG ===\n#kahve #tarih\n=== ETİKET ===\nkahve, tarih, kahve';
  r = await postJson('/api/kanal/cevap', admin, { kind: 'script', text: reply });
  const j = await r.json();
  assert.equal(j.script, 'Bir zamanlar.\n\nSon.');
  assert.deepEqual(j.seo, { description: 'Güzel bir video.', hashtags: ['#kahve', '#tarih'], tags: ['kahve', 'tarih'] });
  r = await postJson('/api/kanal/cevap', admin, { kind: 'script', text: 'Düz bir senaryo metni.' });
  assert.deepEqual(await r.json(), { script: 'Düz bir senaryo metni.' });
  assert.equal((await postJson('/api/kanal/cevap', admin, { kind: 'seo', text: 'başlıksız' })).status, 422);
  assert.equal((await postJson('/api/kanal/cevap', admin, { kind: 'script', text: '' })).status, 422);
});

test('kanal: ofiste Kaya çalışanı ve sayacı', async () => {
  const kaya = ofis.AGENTS.find((a) => a.id === 'kaya');
  assert.ok(kaya);
  assert.deepEqual(kaya.routes, ['/kanallar', '/channels', '/api/kanal']);
  // Kanal adresleri sahipsiz kalmaz: oryantasyona düşmez
  assert.ok(!ofis.discover(app).some((a) => a.id === 'yeni-kanallar' || a.id === 'yeni-kanal'));
  for (const f of ofis.VIDEO_FLOW) assert.ok(ofis.AGENTS.some((a) => a.id === f.agent));
  const snap = await (await req('/api/ofis', admin)).json();
  assert.equal(snap.stats.channels, 1);
  assert.equal(snap.agents.find((a) => a.id === 'kaya').value, 2);
  assert.match(await (await req('/ofis', admin)).text(), /Bir videonun ofisteki yolculuğu/);
});

test('kanal: kanal silinince kartları da silinir', async () => {
  assert.equal((await postJson(`/api/kanal/${chId}/sil`, admin)).status, 200);
  assert.equal((await req(`/api/kanal/${chId}/kartlar`, admin)).status, 404);
  assert.equal((await postJson(`/api/kanal/kart/${t1.id}`, admin, { title: 'x' })).status, 404);
});

test('kanal: yardımcılar', () => {
  assert.equal(kanal.imageType(Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/jpeg');
  assert.equal(kanal.imageType(Buffer.from('GIF89a......')), null);
  assert.equal(kanal.cleanUrl('javascript:alert(1)'), '');
  assert.equal(kanal.cleanTitle('  a\n b  '), 'a b');
  const many = Array.from({ length: 200 }, (_, i) => 'etiket' + i);
  assert.ok(kanal.cleanSeo({ tags: many }).tags.join(',').length <= 500);
});

test('kanal bilgi: çıkış oranı ve süre hesabı', () => {
  const kanalyt = require('../kanalyt');
  assert.equal(kanalyt.seconds('PT10M6S'), 606);
  assert.equal(kanalyt.seconds('PT1H2M3S'), 3723);
  assert.equal(kanalyt.seconds('bozuk'), null);
  assert.equal(kanalyt.outlier([{ views: 10 }, { views: 20 }]), null);
  assert.equal(kanalyt.outlier([{ views: 113 }, { views: 92 }, { views: 70 }, { views: 63 }, { views: 40 }]), 1.6);
  assert.equal(kanalyt.outlier([{ views: 0 }, { views: 0 }, { views: 5 }]), null);
  assert.equal(kanalyt.parse('{"videos":"x"}'), null);
  assert.deepEqual(kanalyt.parseRef('@PrimeYearsHealth60'), { handle: '@PrimeYearsHealth60' });
  assert.deepEqual(kanalyt.parseRef('https://www.youtube.com/@DeskBodyReset/videos'), { handle: '@DeskBodyReset' });
  assert.deepEqual(kanalyt.parseRef('youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw'), { id: 'UC_x5XG1OV2P6uZZ5FSM9Ttw' });
  assert.equal(kanalyt.parseRef('Kahve Kanalı'), null);
  assert.equal(kanalyt.parseRef('https://example.com/@x'), null);
  assert.deepEqual(kanalyt.parse('{"videos":[]}'), { videos: [] });
});

test('kanal bilgi: yalnızca yönetici yeniler; YouTube\'dan eklenmeyen kanal reddedilir', async () => {
  const add = await postJson('/api/kanal/ekle', admin, { title: 'Elle eklenen' });
  const { id } = await add.json();
  assert.equal((await postJson(`/api/kanal/${id}/bilgi`, member)).status, 404);
  const r = await postJson(`/api/kanal/${id}/bilgi`, admin);
  assert.equal(r.status, 400);
  assert.equal((await r.json()).link, true);
  assert.equal((await postJson(`/api/kanal/${id}/bilgi`, admin, { q: 'geçersiz kanal adı!' })).status, 404);
  assert.equal((await postJson('/api/kanal/999999/bilgi', admin)).status, 404);
  await postJson(`/api/kanal/${id}/sil`, admin);
});

test('Benzer Kanallar sekmesi ve kaydetmeden keşif', async () => {
  const url = '/kanallar?sekme=benzer';
  const api = '/api/kanal/benzer';
  for (const cookie of ['', member]) {
    assert.equal((await req(url, cookie)).status, 404);
    assert.equal((await postJson(api, cookie, {})).status, 404);
  }
  assert.match(await (await req('/kanallar', admin)).text(), /sekme=benzer/);
  const html = await (await req(url, admin)).text();
  assert.match(html, /data-discover/);
  assert.doesNotMatch(html, /data-kn-home/);
  assert.equal((await postJson(api, admin, { q: 'youtube.com/@%xx' })).status, 400);
  assert.equal((await postJson(api, admin, { q: '@örnek' })).status, 503);
  const yt = require('../kanalyt');
  const orig = { fetchStats: yt.fetchStats, similarChannels: yt.similarChannels };
  const q = 'UC' + 'z'.repeat(22);
  const hubId = Number(/data-hub="(\d+)"/.exec(html)[1]);
  process.env.YOUTUBE_API_KEY = 'test';
  try {
    yt.fetchStats = async id => ({ id, title: 'Örnek', videos: [] });
    yt.similarChannels = async st => ({ query: st.id, channels: [], at: Date.now() });
    const res = await postJson(api, admin, { q, hubId });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.hubId, hubId);
    assert.equal(data.query, q);
    assert.equal(data.sourceTitle, 'Örnek');
    assert.ok(!(await (await req(url, admin)).text()).includes(q));
  } finally { Object.assign(yt, orig); delete process.env.YOUTUBE_API_KEY; }
});

test('kanal profili YouTube kimliğiyle açılır ve yönetici erişimi gerektirir', async t => {
  const id = 'UCqI-evnRNQI8zDMr6xn8l8Q';
  const url = '/channels/' + id;
  const fetchStats = t.mock.method(require('../kanalyt'), 'fetchStats', async key =>
    key === id ? { id, title: 'Örnek </script>', videos: [], at: Date.now() } : null);
  for (const cookie of ['', member]) assert.equal((await req(url, cookie)).status, 404);
  assert.equal((await req('/channels/123', admin)).status, 404);
  assert.equal(fetchStats.mock.callCount(), 0);
  const res = await req(url, admin);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /no-store/);
  const html = await res.text();
  assert.match(html, /data-kn-profile/);
  const boot = JSON.parse(html.match(/id="kn-boot">([\s\S]*?)<\/script>/)[1]);
  assert.equal(boot.stats.id, id);
  assert.equal(boot.channel.id, null);
  assert.equal((await req('/channels/UC' + 'z'.repeat(22), admin)).status, 404);
});

test('kayıtlı kanalın benzerleri önbellekten gelir ve yeniden aranabilir', async (t) => {
  const yt = require('../kanalyt');
  t.mock.method(require('../postgen'), 'channelInfo', async () => null);
  t.mock.method(yt, 'fetchStats', async id => ({ id, at: Date.now(), title: 'Kahve', videos: [] }));
  const find = t.mock.method(yt, 'similarChannels', async () => ({
    at: Date.now(), query: 'kahve', channels: [{ id: 'UC' + 'q'.repeat(22), videos: [] }],
  }));
  const add = await postJson('/api/kanal/ekle', admin, { title: 'Kahve', ytId: 'UC' + 'x'.repeat(22) });
  const { id } = await add.json();
  const profile = await (await req('/channels/UC' + 'x'.repeat(22), admin)).text();
  assert.ok(profile.includes(`href="/kanallar/${id}"`));
  assert.equal(yt.fetchStats.mock.callCount(), 1);
  const url = `/api/kanal/${id}/benzer`;
  assert.equal((await (await postJson(url, admin, { cacheOnly: true })).json()).expired, true);
  assert.equal(find.mock.callCount(), 0);
  for (const body of [{}, { cacheOnly: true }, {}]) {
    const data = await (await postJson(url, admin, body)).json();
    assert.equal(data.channels.length, 1);
    assert.equal(find.mock.callCount(), 1);
  }
  assert.match(await (await req('/kanallar?sekme=benzer', admin)).text(), /data-cache="1"/);
  assert.equal((await postJson(url, admin, { yenile: true })).status, 200);
  assert.equal(find.mock.callCount(), 2);
  await postJson(`/api/kanal/${id}/sil`, admin, {});
});

test('Depth Theory adı kaynak kartına dönüşür, aynı adlı kanallar kullanıcıya sorulur', async t => {
  const id = 'UCskKty8VpO8S7eLX0xU_u3A', title = 'Depth Theory';
  const yt = require('../kanalyt');
  const choices = [{ id, title }];
  t.mock.method(require('../postgen'), 'searchChannels', async () => choices);
  t.mock.method(yt, 'fetchStats', async channelId => ({ id: channelId, title, videos: [] }));
  const run = t.mock.method(yt, 'similarChannels', async st => ({
    sourceId: st.id, sourceCard: st, channels: [], at: Date.now(),
  }));
  process.env.YOUTUBE_API_KEY = 'test';
  try {
    const find = async q => (await postJson('/api/kanal/benzer', admin, { q })).json();
    const data = await find(title);
    assert.equal(data.sourceCard.id, id);
    assert.equal(data.sourceTitle, title);
    assert.equal((await find(id)).sourceCard.title, title);
    assert.equal(run.mock.callCount(), 1);
    choices.push({ id: 'UC' + 'c'.repeat(22), title });
    assert.deepEqual((await find(title)).choices, choices);
    assert.equal(run.mock.callCount(), 1);
  } finally { delete process.env.YOUTUBE_API_KEY; }
});

test('seri eşleşmesi tekil kopyanın önündedir, alev toplam izlenmeyi aboneye böler', () => {
  const { rankCandidates } = require('../kanalyt');
  const make = (id, prefix, duration) => ({
    id, videos: ['A', 'B', 'C', 'D'].map((suffix, i) => ({ title: prefix + ' ' + suffix, duration, views: 100 - i })),
  });
  const seed = make('seed', "Why You’d Never Want To Meet", 900);
  seed.views = 20400000; seed.subscribers = 45100;
  const first = make('one', 'Por Que Você Nunca Iria Querer Encontrar', 760);
  const second = make('two', 'Por qué nunca querrías encontrarte con', 600);
  const single = make('three', 'A different topic every week', 900);
  single.videos[0].title = seed.videos[0].title;
  single.subscribers = 0; single.views = 300;
  const result = rankCandidates(seed, [single, second, first, seed]);
  assert.deepEqual(result.channels.map(c => [c.id, c.seriesMatch]), [['one', true], ['two', true], ['three', false]]);
  assert.equal(result.sourceCard.reach, 452.3);
  assert.equal(result.channels[2].reach, null);
  const original = make('original', 'Inside the workshop of', 480);
  original.videos.forEach((v, i) => { v.translated = { tr: 'Bu hafta atölyesine girdiğimiz ' + i }; });
  const tr = make('tr', 'Bu hafta atölyesine girdiğimiz', 500);
  assert.equal(rankCandidates(original, [tr]).channels[0].seriesMatch, true);
});

test('sayısal seri, ondalık ve binlik ayırıcıları ile ölçek değişse de eşleşir', async t => {
  const yt = require('../kanalyt');
  const channel = (id, titles) => ({
    id, videos: titles.map((title, i) => ({ title, duration: 1200, views: 4 - i })),
  });
  const source = channel('seed', ['Glacier story', 'Life 20,000 Years Ago | Snow', 'Life 20,000 Years Ago | Ice', 'Winter']);
  const related = channel('related', ['Another story', 'Life 2.6 Million Years Ago | Hunt', 'Life 4.8 Million Years Ago | Rain']);
  const unrelated = channel('other', ['Winter', 'Life 20,000 Years Ago | Ice', 'Life 20,000 Years Ago | Ice']);
  const { channels } = yt.rankCandidates(source, [unrelated, related]);
  assert.deepEqual(channels.map(c => [c.id, c.seriesMatch]), [['related', true], ['other', false]]);
  const queries = [];
  t.mock.method(global, 'fetch', async url => {
    queries.push(new URL(url).searchParams.get('q'));
    return { ok: true, json: async () => ({ items: [] }) };
  });
  process.env.YOUTUBE_API_KEY = 'test';
  try {
    await yt.similarChannels(source);
    assert.ok(queries.includes('life "years ago"'));
    assert.ok(queries.every(q => !q.includes('#')));
  } finally { delete process.env.YOUTUBE_API_KEY; }
});

test('benzerlik, sık görünen alakasız kanalın önüne çevrilmiş başlık ve konu eşleşmesini taşır', async t => {
  const source = 'UCskKty8VpO8S7eLX0xU_u3A';
  const url = '/kanallar?handle=' + source + '&sort_by=similarity_desc&type=1';
  assert.match(await (await req(url, admin)).text(), /data-discover/);
  const a = 'UC' + 'a'.repeat(22), b = 'UC' + 'b'.repeat(22);
  const title = 'Why whales dive so deep', translated = 'Por que as baleias mergulham tão fundo';
  const queries = [];
  t.mock.method(global, 'fetch', async raw => {
    const u = new URL(raw), ids = u.searchParams.get('id')?.split(',');
    let items;
    switch (u.pathname.split('/').pop()) {
      case 'search':
        queries.push(u.searchParams.get('q'));
        items = [b, b, b, a, source].map(channelId => ({ snippet: { channelId } }));
        break;
      case 'channels':
        items = ids.map(id => ({ id, snippet: { title: id }, contentDetails: { relatedPlaylists: { uploads: id } } }));
        break;
      case 'playlistItems':
        items = [{ contentDetails: { videoId: u.searchParams.get('playlistId').slice(-11) } }];
        break;
      case 'videos':
        items = ids.map(id => id.startsWith('a') ? {
          id, snippet: { title: translated, defaultAudioLanguage: 'pt-BR' },
          contentDetails: { duration: 'PT12M' }, topicDetails: { topicCategories: ['https://en.wikipedia.org/wiki/Wildlife'] },
        } : { id, snippet: { title: 'Recipe for dinner', defaultLanguage: 'en' }, contentDetails: { duration: 'PT20S' } });
        break;
      default: throw Error('Beklenmeyen istek');
    }
    return { ok: true, json: async () => ({ items }) };
  });
  process.env.YOUTUBE_API_KEY = 'test';
  try {
    const result = await require('../kanalyt').similarChannels({ id: source, videos: [
      { title, translated: { pt: translated }, topics: ['Wildlife'], duration: 720 },
    ] });
    assert.ok(queries.includes(translated));
    assert.deepEqual(result.channels.map(c => [c.id, c.type, c.language]), [[a, '1', 'pt'], [b, '2', 'en']]);
    assert.deepEqual(result.channels.map(c => c.rank), [1, 2]);
    assert.equal(result.sourceId, source);
  } finally { delete process.env.YOUTUBE_API_KEY; }
});

test('kanal bilgi: benzer kanallar YouTube aramasından derlenir', async () => {
  const kanalyt = require('../kanalyt');
  const real = global.fetch;
  const A = 'UC' + 'a'.repeat(22), B = 'UC' + 'b'.repeat(22), SELF = 'UC' + 's'.repeat(22);
  const calls = [];
  global.fetch = async (url) => {
    const u = new URL(url); calls.push(u.pathname.split('/').pop() + ':' + (u.searchParams.get('q') || u.searchParams.get('id') || u.searchParams.get('playlistId') || ''));
    const ok = (o) => ({ ok: true, status: 200, json: async () => o });
    if (u.pathname.endsWith('/search')) return ok({ items: [A, B, A, SELF].map((channelId) => ({ snippet: { channelId } })) });
    if (u.pathname.endsWith('/channels')) {
      const ids = u.searchParams.get('id').split(',');
      return ok({ items: ids.map(id => ({ id, snippet: { title: 'Kanal ' + id.slice(2, 3), customUrl: '@k' + id.slice(2, 3), publishedAt: '2025-01-01T00:00:00Z', thumbnails: {} }, statistics: { subscriberCount: id === A ? '500' : '90000', viewCount: '1000', videoCount: '3' }, contentDetails: {} })) });
    }
    return ok({ items: [] });
  };
  process.env.YOUTUBE_API_KEY = 'sahte';
  try {
    const r = await kanalyt.similarChannels({ id: SELF, keywords: ['fitness', 'over 60'], videos: [] });
    assert.equal(r.query, 'fitness over 60');
    assert.deepEqual(r.channels.map((c) => [c.id, c.hits]), [[A, 2], [B, 1]]);
    assert.equal(r.channels[0].handle, '@ka');
    assert.ok(!calls.some((c) => c.includes(SELF.slice(0, 10)) && c.startsWith('channels')));
  } finally { global.fetch = real; delete process.env.YOUTUBE_API_KEY; }
  await assert.rejects(kanalyt.similarChannels({ id: SELF, videos: [] }), /YOUTUBE_API_KEY/);
});

test('ısıtma: beş tam gün, yetki, arama yedeği ve günlük ilerleme', async () => {
  const { progress } = require('../isitma');
  const day = 86400000;
  assert.equal(progress(1, day).day, 1);
  assert.equal(progress(1, day + 1).day, 2);
  assert.equal(progress(1, 5 * day).finished, false);
  assert.equal(progress(1, 5 * day + 1).finished, true);
  const path = '/kanallar/isitma';
  const id = (await (await postJson('/api/kanal/ekle', admin, { title: 'Isıtma testi' })).json()).id;
  const post = (body, cookie = admin) => req(path, cookie, { method:'POST', body:new URLSearchParams({ id, ...body }) });
  const read = async () => (await req(path + '?kanal=' + id, admin)).text();
  assert.equal((await req(path, member)).status, 404);
  const start = { action:'start', niche:'coffee & tea', lang:'en', region:'US' };
  assert.equal((await post(start, member)).status, 404);
  assert.match(await read(), /5 günlük planı başlat/);
  assert.equal((await post(start)).status, 303);
  const html = await read();
  assert.match(html, /coffee%20%26%20tea/);
  const started = html.match(/name="started" value="(\d+)"/)[1];
  assert.equal((await post({ started, action:'done', day:2 })).status, 400);
  assert.equal((await post({ started, action:'done', day:1 })).status, 303);
  assert.match(await read(), /İşareti kaldır/);
  assert.equal((await post({ started, action:'undo', day:1 })).status, 303);
  assert.match(await read(), /Araştırmayı tamamladım/);
  assert.equal((await post({ started, action:'reset' })).status, 303);
  assert.match(await read(), /5 günlük planı başlat/);
});

test('ısıtma: tek arama ile beş ayrı liste kaydedilir', async () => {
  const id = (await (await postJson('/api/kanal/ekle', admin, {title:'Deneme 2'})).json()).id;
  const real = global.fetch;
  const calls = [];
  process.env.YOUTUBE_API_KEY = 'test';
  global.fetch = (url, opts) => {
    if (!String(url).startsWith('https://www.googleapis.com/')) return real(url, opts);
    calls.push(new URL(url).searchParams);
    return Response.json({items:Array.from({length:25}, (_,i)=>({
      id:{videoId:String(i).padStart(11,'0')},
      snippet:{title:'Video ' + i,channelTitle:'Kaynak',channelId:'UC123'}
    }))});
  };
  try {
    const path = '/kanallar/isitma';
    const body = new URLSearchParams({id,action:'start',niche:'kahve',region:'TR',lang:'tr'});
    assert.equal((await req(path,admin,{method:'POST',body})).status,303);
    for (let i=0;i<2;i++) {
      const html = await (await req(path+'?kanal='+id,admin)).text();
      const lists = html.split('Araştırma günlüğü ·')[1].split('<details').slice(1,6);
      assert.deepEqual(lists.map(s=>(s.match(/watch\?v=/g)||[]).length),[5,5,5,5,5]);
    }
    assert.equal(calls.length,1);
    assert.equal(calls[0].get('regionCode'),'TR');
    assert.equal(calls[0].get('relevanceLanguage'),'tr');
  } finally { global.fetch=real; delete process.env.YOUTUBE_API_KEY; }
});

test('ısıtma: kanal etiketlerini izlenmeye göre sıralar, aynı videoyu iki kez saymaz ve sonucu saklar', async () => {
  const ytId = 'UC' + 'Q'.repeat(22);
  const {id} = await (await postJson('/api/kanal/ekle', admin, {title:'Kahve test',ytId})).json();
  const url = '/api/kanal/' + id + '/nis?lang=tr&region=TR';
  assert.equal((await req(url, member)).status, 404);
  const real = global.fetch;
  let calls = 0;
  process.env.YOUTUBE_API_KEY = 'test';
  global.fetch = (u, opts) => {
    if (!String(u).startsWith('https://www.googleapis.com/')) return real(u, opts);
    const api = new URL(u);
    if (api.pathname.endsWith('/channels')) return Response.json({items:[{id:ytId,brandingSettings:{channel:{keywords:'latte "Türk kahvesi" LATTE çay'}}}]});
    if (api.pathname.endsWith('/search')) {
      calls++;
      return Response.json({items:['11111111111','22222222222'].map(videoId=>({id:{videoId}}))});
    }
    return Response.json({items:[
      {snippet:{title:'Latte tarifi',tags:['latte']},statistics:{viewCount:'30'}},
      {snippet:{title:'Tarif',tags:['TÜRK KAHVESİ']},statistics:{viewCount:'200'}}
    ]});
  };
  try {
    for (let i=0;i<2;i++) {
      const data = await (await req(url,admin)).json();
      assert.deepEqual(data.rows.map(r=>[r.term.toLowerCase(),r.views]),[['türk kahvesi',200],['latte',30],['çay',0]]);
    }
    assert.equal(calls,1);
    await req(url.replace('TR','US'),admin);
    assert.equal(calls,2);
  } finally { global.fetch=real; delete process.env.YOUTUBE_API_KEY; }
});

test('ses kartı: otomatik etiketleme komut verir, kelimesi değişen cevabı uygulamaz', async () => {
  const text = 'Now, have a seat. That was easy, right?';
  assert.equal((await postJson('/api/kanal/etiketle', member, { text })).status, 404);
  assert.equal((await postJson('/api/kanal/etiketle', admin, { text: '  ' })).status, 422);
  // Anahtar yokken claude.ai komutu döner
  const j = await (await postJson('/api/kanal/etiketle', admin, { text })).json();
  assert.match(j.prompt, /\[chuckling\]/);
  assert.match(j.prompt, /That was easy, right\?/);
  const tagged = '[soft] Now, have a seat. That was <emphasis>easy</emphasis>, right? [chuckling]';
  assert.equal((await (await postJson('/api/kanal/etiketle', admin, { text, reply: '```\n' + tagged + '\n```' })).json()).text, tagged);
  assert.equal((await postJson('/api/kanal/etiketle', admin, { text, reply: tagged.replace('easy', 'simple') })).status, 422);
});
