'use strict';
// Claude.ai bağlayıcısı (MCP) testleri: anahtar oluşturma/iptal, JSON-RPC el sıkışma ve araçlar.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const k of ['DATABASE_URL', 'VERCEL', 'RENDER', 'TRUST_PROXY', 'NODE_ENV', 'RESEND_API_KEY', 'YOUTUBE_API_KEY', 'FISH_API_KEY']) delete process.env[k];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ytconsole-test-'));
process.env.DATA_DIR = path.join(tmp, 'pg');
const app = require('../server');

let server, base, admin, member;
const req = (url, cookie, opts = {}) => fetch(base + url, { redirect: 'manual', ...opts, headers: { Cookie: cookie || '', ...(opts.headers || {}) } });
const form = (url, cookie, data) => req(url, cookie, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(data || {}) });
async function register(username) {
  const res = await fetch(base + '/kayit', {
    method: 'POST', redirect: 'manual', body: new URLSearchParams({ username, password: 'dogru-sifre', password2: 'dogru-sifre' }),
  });
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}
async function newUrl(cookie) {
  const res = await form('/ayarlar/mcp-anahtar', cookie, { name: 'Deneme' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control') || '', /no-store/);
  const m = /value="(http[^"]+\/mcp\?token=ytc_[a-f0-9]{48})"/.exec(await res.text());
  assert.ok(m, 'adres sayfada görünmeli');
  return m[1].replace(/^https?:\/\/[^/]+/, '');
}
let rpcId = 0;
async function rpc(url, method, params, extra = {}) {
  const res = await fetch(base + url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...extra },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
}
const call = async (url, name, args) => {
  const r = await rpc(url, 'tools/call', { name, arguments: args || {} });
  assert.equal(r.status, 200);
  const out = r.body.result;
  return { isError: !!out.isError, text: out.content[0].text, data: out.isError ? null : JSON.parse(out.content[0].text) };
};

before(async () => {
  await new Promise((ok) => { server = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}`;
  admin = await register('yonetici');
  member = await register('siradan');
});
after(() => {
  server.closeAllConnections();
  server.close();
  process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* yoksay */ } });
});

let memberUrl, adminUrl;

test('mcp: ayarlar sayfası üyeye açık, ziyaretçi girişe yönlenir', async () => {
  assert.equal((await req('/ayarlar')).status, 302);
  const res = await req('/ayarlar', member);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Claude MCP anahtarı oluştur/);
  assert.match(html, /Henüz anahtar yok/);
  assert.doesNotMatch(html, /kanal_listesi/); // üye yönetici araçlarını görmez
  assert.match(await (await req('/ayarlar', admin)).text(), /kanal_listesi/);
});

test('mcp: anahtarsız ya da sahte anahtarla istek reddedilir', async () => {
  assert.equal((await rpc('/mcp', 'initialize', {})).status, 401);
  assert.equal((await rpc('/mcp?token=ytc_' + 'a'.repeat(48), 'initialize', {})).status, 401);
  assert.equal((await req('/mcp')).status, 405);
});

test('mcp: anahtar oluşturulur, adres tek sefer gösterilir, el sıkışma çalışır', async () => {
  memberUrl = await newUrl(member);
  const list = await (await req('/ayarlar', member)).text();
  assert.doesNotMatch(list, /token=ytc_/);
  assert.match(list, /Deneme/);
  assert.match(list, /hiç kullanılmadı/);

  const init = await rpc(memberUrl, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.equal(init.body.result.serverInfo.name, 'ytconsole');
  assert.ok(init.body.result.capabilities.tools);

  const note = await fetch(base + memberUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
  assert.equal(note.status, 202);

  const tools = (await rpc(memberUrl, 'tools/list', {})).body.result.tools.map((t) => t.name);
  assert.ok(tools.includes('forum_ara') && tools.includes('baglanti_kontrol'));
  assert.ok(!tools.includes('kanal_listesi'));
  const ok = await call(memberUrl, 'baglanti_kontrol');
  assert.equal(ok.data.uye, 'siradan');
  assert.match(await (await req('/ayarlar', member)).text(), /son kullanım/);

  // Bearer başlığıyla da çalışır
  const key = memberUrl.split('token=')[1];
  assert.equal((await rpc('/mcp', 'ping', {}, { Authorization: 'Bearer ' + key })).status, 200);
  // Bozuk JSON → JSON-RPC hatası
  const bad = await fetch(base + memberUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, -32700);
});

test('mcp: forum araçları kurallara uyar', async () => {
  const cats = await call(memberUrl, 'forum_kategoriler');
  assert.ok(cats.data.kategoriler.some((c) => c.kisa_ad === 'seo'));
  assert.ok((await call(memberUrl, 'forum_konu_ac', { kategori: 'duyurular', baslik: 'Deneme başlığı', mesaj: 'Merhaba' })).isError);
  const open = await call(memberUrl, 'forum_konu_ac', { kategori: 'seo', baslik: 'Başlık nasıl yazılır?', mesaj: 'Merhaba arkadaşlar' });
  assert.equal(open.data.onay_bekliyor, true);
  // Üyenin konusu onay bekler: cevap yazılamaz, sel koruması da devrede
  assert.ok((await call(memberUrl, 'forum_cevap_yaz', { konu_id: open.data.konu_id, mesaj: 'Ek bilgi' })).isError);
  const read = await call(memberUrl, 'forum_konu_oku', { konu_id: open.data.konu_id });
  assert.equal(read.data.mesajlar[0].metin, 'Merhaba arkadaşlar');

  adminUrl = await newUrl(admin);
  assert.ok((await call(adminUrl, 'forum_konu_oku', { konu_id: open.data.konu_id })).data);
  const latest = await call(adminUrl, 'forum_son_konular', {});
  assert.ok(latest.data.konular.length >= 1);
  const found = await call(adminUrl, 'forum_ara', { sorgu: 'hoş geldiniz' });
  assert.ok(found.data.sonuc >= 1);
  const tid = latest.data.konular[0].id;
  const reply = await call(adminUrl, 'forum_cevap_yaz', { konu_id: tid, mesaj: 'Claude üzerinden cevap' });
  assert.equal(reply.data.yazildi, true);
  const unknown = await rpc(memberUrl, 'tools/call', { name: 'kanal_listesi', arguments: {} });
  assert.equal(unknown.body.error.code, -32602);
});

test('mcp: yönetici Kanallarım kartlarını okur ve günceller', async () => {
  const add = await fetch(base + '/api/kanal/ekle', { method: 'POST', headers: { Cookie: admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Deneme Kanalı' }) });
  const chId = (await add.json()).id;
  const list = await call(adminUrl, 'kanal_listesi');
  assert.ok(list.data.kanallar.some((c) => c.id === chId));
  const card = await call(adminUrl, 'kart_olustur', { kanal_id: chId, baslik: 'İlk video' });
  assert.equal(card.data.asama, 'script');
  const upd = await call(adminUrl, 'kart_guncelle', { kart_id: card.data.id, senaryo: 'Merhaba izleyiciler', aciklama: 'Açıklama', etiketler: ['kahve', 'Kahve', 'tarih'], hashtagler: ['#kahve'] });
  assert.equal(upd.data.senaryo, 'Merhaba izleyiciler');
  assert.deepEqual(upd.data.seo.etiketler, ['kahve', 'tarih']);
  assert.deepEqual(upd.data.seo.hashtagler, ['#kahve']);
  const moved = await call(adminUrl, 'kart_tasi', { kart_id: card.data.id, asama: 'voice' });
  assert.equal(moved.data.asama, 'voice');
  const board = await call(adminUrl, 'kanal_panosu', { kanal_id: chId });
  assert.equal(board.data.kartlar.length, 1);
  assert.ok((await call(adminUrl, 'kart_oku', { kart_id: 999999 })).isError);
});

test('mcp: videoHatti kuyruğu, soru-cevap, kapak ve kanal eşlemesi', async () => {
  const add = await fetch(base + '/api/kanal/ekle', { method: 'POST', headers: { Cookie: admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Hat Kanalı' }) });
  const chId = (await add.json()).id;
  // Kanal eşlemesi: anahtar biçimi ve tekillik
  assert.ok((await call(adminUrl, 'kanal_hat_bagla', { kanal_id: chId, anahtar: 'Desk Body!' })).isError);
  assert.equal((await call(adminUrl, 'kanal_hat_bagla', { kanal_id: chId, anahtar: 'desk' })).data.hat_anahtari, 'desk');
  const list = await call(adminUrl, 'kanal_listesi');
  assert.equal(list.data.kanallar.find((c) => c.id === chId).hat_anahtari, 'desk');
  assert.ok(list.data.asamalar.some((s) => s.id === 'ideas' && s.ad === 'Başlıklar'));
  const other = (await (await fetch(base + '/api/kanal/ekle', { method: 'POST', headers: { Cookie: admin, 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Öteki' }) })).json()).id;
  assert.match((await call(adminUrl, 'kanal_hat_bagla', { kanal_id: other, anahtar: 'desk' })).text, /zaten/);

  // Başlıklar sütununa fikir kartı
  const card = await call(adminUrl, 'kart_olustur', { kanal_id: chId, baslik: 'Tech Neck Explained', asama: 'ideas' });
  assert.equal(card.data.asama, 'ideas');
  assert.equal(card.data.hat, null);
  const id = card.data.id;
  assert.equal((await call(adminUrl, 'hat_kuyrugu')).data.isler.filter((x) => x.kart_id === id).length, 0);

  // İstek → kuyruk
  assert.ok((await call(adminUrl, 'hat_soru_sor', { kart_id: id, soru: 'Hangisi?' })).isError); // istek yokken soru yok
  let r = await call(adminUrl, 'hat_istek_ver', { kart_id: id, adim: 'senaryo', not: 'iskelet G' });
  assert.equal(r.data.hat.durum, 'bekliyor');
  assert.equal(r.data.hat.istek.adim, 'senaryo');
  assert.ok((await call(adminUrl, 'hat_istek_ver', { kart_id: id, adim: 'yok' })).isError);
  let q = await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId });
  assert.equal(q.data.isler.length, 1);
  assert.equal(q.data.isler[0].hat_anahtari, 'desk');

  // Oturum çalışmaya başlar, klasörü yazar, soru sorar → kuyruktan çıkar
  r = await call(adminUrl, 'hat_durum_yaz', { kart_id: id, durum: 'calisiyor', klasor: 'Tech Neck: Explained - 2026-12-10' });
  assert.equal(r.data.klasor, 'Tech Neck Explained - 2026-12-10');
  r = await call(adminUrl, 'hat_soru_sor', { kart_id: id, soru: 'Hangi yapı?', secenekler: ['A', 'B'] });
  assert.equal(r.data.hat.durum, 'soru');
  assert.deepEqual(r.data.hat.soru.secenekler, ['A', 'B']);
  assert.equal((await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId })).data.isler.length, 0);
  assert.equal((await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId, tumu: true })).data.isler.length, 1);

  // Cevap → yeniden kuyrukta; devam edince soru-cevap günlüğe geçer
  r = await call(adminUrl, 'hat_cevapla', { kart_id: id, cevap: 'B' });
  assert.equal(r.data.hat.cevap.metin, 'B');
  assert.equal((await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId })).data.isler[0].cevap.metin, 'B');
  r = await call(adminUrl, 'hat_durum_yaz', { kart_id: id, durum: 'bitti', mesaj: '1.689 kelime' });
  assert.equal(r.data.hat.durum, 'bitti');
  assert.equal(r.data.hat.istek, null);
  assert.equal(r.data.hat.soru, null);
  assert.equal(r.data.klasor, 'Tech Neck Explained - 2026-12-10'); // klasör verilmeyince korunur
  const log = r.data.hat.gunluk.map((g) => g.metin).join('\n');
  assert.match(log, /İstek: Senaryo yaz/);
  assert.match(log, /Soru: Hangi yapı\?/);
  assert.match(log, /Cevap: B/);
  assert.match(log, /bitti · 1\.689 kelime/);
  assert.ok((await call(adminUrl, 'hat_cevapla', { kart_id: id, cevap: 'geç' })).isError);
  assert.equal((await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId })).data.isler.length, 0);

  // Kapak: geçerli PNG yüklenir, görsel olmayan reddedilir
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b30000000049454e44ae426082', 'hex');
  r = await call(adminUrl, 'kart_kapak_yukle', { kart_id: id, gorsel_base64: png.toString('base64') });
  assert.equal(r.data.kapak, 'yüklü görsel');
  assert.equal(r.data.biten.thumbnail, true);
  assert.ok((await call(adminUrl, 'kart_kapak_yukle', { kart_id: id, gorsel_base64: Buffer.from('merhaba dünya, görsel değil').toString('base64') })).isError);

  // Panodaki kart hat durumunu taşır
  const board = await (await fetch(base + `/api/kanal/${chId}/kartlar`, { headers: { Cookie: admin } })).json();
  const t = board.tasks.find((x) => x.id === id);
  assert.equal(t.stage, 'ideas');
  assert.equal(t.hat.durum, 'bitti');
  assert.equal(t.folder, 'Tech Neck Explained - 2026-12-10');
  // Üye hat araçlarını göremez
  const tools = (await rpc(memberUrl, 'tools/list', {})).body.result.tools.map((x) => x.name);
  assert.ok(!tools.includes('hat_kuyrugu'));
});

test('hat: kart penceresinden istek, cevap, iptal ve sesin hatta gönderilmesi', async () => {
  const jpost = (url, body, cookie = admin) => fetch(base + url, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const chId = (await (await jpost('/api/kanal/ekle', { title: 'Pencere Kanalı' })).json()).id;
  const tid = (await (await jpost(`/api/kanal/${chId}/kart`, { title: 'Ses denemesi', stage: 'script' })).json()).task.id;
  // Üye kullanamaz
  assert.ok([403, 404].includes((await jpost(`/api/kanal/kart/${tid}/hat`, { adim: 'senaryo' }, member)).status));
  let r = await jpost(`/api/kanal/kart/${tid}/hat`, { adim: 'senaryo', not: 'iskelet G' });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).task.hat.durum, 'bekliyor');
  // Başlamış iş varken başka iş verilemez; sıradaki iş değiştirilebilir
  await call(adminUrl, 'hat_durum_yaz', { kart_id: tid, durum: 'calisiyor' });
  r = await jpost(`/api/kanal/kart/${tid}/hat`, { adim: 'kapak' });
  assert.equal(r.status, 422);
  assert.match((await r.json()).error, /çalışıyor/);
  await call(adminUrl, 'hat_soru_sor', { kart_id: tid, soru: 'Yapı?', secenekler: ['A', 'B'] });
  assert.equal((await jpost(`/api/kanal/kart/${tid}/hat-cevap`, { cevap: '' })).status, 422);
  r = await jpost(`/api/kanal/kart/${tid}/hat-cevap`, { cevap: 'A' });
  assert.equal((await r.json()).task.hat.cevap.metin, 'A');
  r = await jpost(`/api/kanal/kart/${tid}/hat-iptal`);
  assert.equal((await r.json()).task.hat.istek, null);
  assert.equal((await jpost(`/api/kanal/kart/${tid}/hat-iptal`)).status, 422);

  // Ses: ses yokken iş açılmaz
  assert.equal((await jpost(`/api/kanal/kart/${tid}/hat`, { adim: 'ses' })).status, 422);
  const raw = (url, buf) => fetch(base + url, { method: 'POST', headers: { Cookie: admin, 'Content-Type': 'application/octet-stream' }, body: buf });
  assert.equal((await raw(`/api/kanal/kart/${tid}/ses-parca?i=0&n=2`, Buffer.from('bu bir ses değil'))).status, 400);
  const p1 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(5000, 7)]); const p2 = Buffer.alloc(3000, 9);
  r = await raw(`/api/kanal/kart/${tid}/ses-parca?i=0&n=2&ad=ses.mp3`, p1);
  assert.deepEqual(await r.json(), { done: false });
  assert.equal((await jpost(`/api/kanal/kart/${tid}/hat`, { adim: 'ses' })).status, 422); // yarım ses sayılmaz
  r = await raw(`/api/kanal/kart/${tid}/ses-parca?i=1&n=2`, p2);
  const done = await r.json();
  assert.equal(done.done, true);
  assert.equal(done.task.audioSize, 8003);
  assert.equal((await jpost(`/api/kanal/kart/${tid}/hat`, { adim: 'ses' })).status, 200);
  // videoHatti imzalı parçaları indirir
  const link = await call(adminUrl, 'kart_ses_baglantisi', { kart_id: tid });
  assert.equal(link.data.parcalar.length, 2);
  const got = Buffer.concat(await Promise.all(link.data.parcalar.map(async (u) => Buffer.from(await (await fetch(u.replace(/^https?:\/\/[^/]+/, base))).arrayBuffer()))));
  assert.ok(got.equals(Buffer.concat([p1, p2])));
  const bad = link.data.parcalar[0].replace(/imza=[a-f0-9]{4}/, 'imza=0000').replace(/^https?:\/\/[^/]+/, base);
  assert.equal((await fetch(bad)).status, 403);
  assert.equal((await fetch(base + `/hat/ses/${tid}/0?bitis=1&imza=${'a'.repeat(64)}`)).status, 403);
});

test('hat: kademeli yayın gizli → 1 saat → liste dışı → 2 saat → herkese açık', async () => {
  const jpost = (url, body) => fetch(base + url, { method: 'POST', headers: { Cookie: admin, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const chId = (await (await jpost('/api/kanal/ekle', { title: 'Yayın Kanalı' })).json()).id;
  const tid = (await (await jpost(`/api/kanal/${chId}/kart`, { title: 'Yayın denemesi', stage: 'editing' })).json()).task.id;
  const H = 3600 * 1000;
  // Takvimde 10 saat sonra: yükleme 7 saat sonra başlar
  const at = Date.now() + 10 * H;
  await jpost(`/api/kanal/kart/${tid}`, { publish: { at } });
  let r = await (await jpost(`/api/kanal/kart/${tid}/hat`, { adim: 'yukle' })).json();
  const y = r.task.hat.yayin;
  assert.equal(y.plan.acik, at);
  assert.equal(y.plan.gizli, y.plan.acik - 3 * H);
  assert.equal(y.plan.liste_disi, y.plan.gizli + H);
  // Vakti gelmediği için kuyrukta yok, "tumu" ile görünür
  assert.equal((await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId })).data.isler.length, 0);
  const all = await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId, tumu: true });
  assert.equal(all.data.isler[0].yayin.sonraki.asama, 'gizli');
  assert.equal(all.data.isler[0].yayin.sonraki.vakti_geldi, false);
  // Sıra dışı adım ve video kimliksiz gizli reddedilir
  assert.ok((await call(adminUrl, 'hat_yayin_yaz', { kart_id: tid, asama: 'liste_disi' })).isError);
  assert.ok((await call(adminUrl, 'hat_yayin_yaz', { kart_id: tid, asama: 'gizli' })).isError);
  assert.ok((await call(adminUrl, 'hat_durum_yaz', { kart_id: tid, durum: 'bitti' })).isError);

  // Takvimsiz kart: yükleme hemen kuyrukta
  const t2 = (await (await jpost(`/api/kanal/${chId}/kart`, { title: 'Hemen', stage: 'editing' })).json()).task.id;
  await jpost(`/api/kanal/kart/${t2}/hat`, { adim: 'yukle' });
  let q = await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId });
  assert.deepEqual(q.data.isler.map((x) => x.kart_id), [t2]);
  r = await call(adminUrl, 'hat_yayin_yaz', { kart_id: t2, asama: 'gizli', video_id: 'abcDEF12345' });
  assert.equal(r.data.hat.yayin.asama, 'gizli');
  assert.equal(r.data.hat.durum, 'bekliyor');
  const gap = Date.parse(r.data.hat.yayin.plan.liste_disi) - Date.now();
  assert.ok(gap > 0.95 * H && gap <= H, 'liste dışı en az 1 saat sonra');
  // Gizli yüklendi: 1 saat dolmadan kuyrukta yok; iptal edilemez, yeni yükleme açılamaz
  assert.equal((await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId })).data.isler.length, 0);
  assert.equal((await jpost(`/api/kanal/kart/${t2}/hat`, { adim: 'yukle' })).status, 422);
  r = await call(adminUrl, 'hat_yayin_yaz', { kart_id: t2, asama: 'liste_disi' });
  assert.ok(Date.parse(r.data.hat.yayin.plan.acik) - Date.now() > 1.95 * H);
  r = await call(adminUrl, 'hat_yayin_yaz', { kart_id: t2, asama: 'acik' });
  assert.equal(r.data.hat.durum, 'bitti');
  assert.equal(r.data.hat.istek, null);
  assert.equal(r.data.asama, 'published');
  assert.equal(r.data.yayin.video, 'https://youtu.be/abcDEF12345');
  assert.ok((await call(adminUrl, 'hat_yayin_yaz', { kart_id: t2, asama: 'acik' })).isError);
});

test('mcp: iptal ve sıfırlama anahtarı hemen geçersiz kılar', async () => {
  const html = await (await req('/ayarlar', member)).text();
  const id = /\/ayarlar\/mcp-anahtar\/(\d+)\/iptal/.exec(html)[1];
  // Başkasının anahtarı iptal edilemez
  assert.equal((await form(`/ayarlar/mcp-anahtar/${id}/iptal`, admin)).status, 302);
  assert.equal((await rpc(memberUrl, 'ping', {})).status, 200);
  assert.equal((await form(`/ayarlar/mcp-anahtar/${id}/iptal`, member)).status, 302);
  assert.equal((await rpc(memberUrl, 'ping', {})).status, 401);

  assert.equal((await rpc(adminUrl, 'ping', {})).status, 200);
  assert.equal((await form('/ayarlar/mcp-sifirla', admin)).status, 302);
  assert.equal((await rpc(adminUrl, 'ping', {})).status, 401);
  assert.match(await (await req('/ayarlar?durum=sifirla', admin)).text(), /Tüm Claude anahtarların silindi/);
});

test('mcp: üye en fazla 5 anahtar tutabilir', async () => {
  for (let i = 0; i < 5; i++) await newUrl(member);
  const res = await form('/ayarlar/mcp-anahtar', member, { name: 'Fazla' });
  assert.equal(res.status, 400);
  assert.match(await res.text(), /En fazla 5/);
});

test('hat: iş alma kilidi — aynı iş iki oturuma gitmez, susan oturumun işi yeniden açılır', async () => {
  const db = require('../db');
  adminUrl = await newUrl(admin); // önceki test anahtarları sıfırladı
  const jpost = (url, body) => fetch(base + url, { method: 'POST', headers: { Cookie: admin, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const chId = (await (await jpost('/api/kanal/ekle', { title: 'Kilit Kanalı' })).json()).id;
  const ids = [];
  for (const n of ['Bir', 'İki', 'Üç']) {
    const id = (await (await jpost(`/api/kanal/${chId}/kart`, { title: n, stage: 'script' })).json()).task.id;
    await call(adminUrl, 'hat_istek_ver', { kart_id: id, adim: 'senaryo' });
    ids.push(id);
  }
  // 5 oturum aynı anda iş ister: 3 iş üç ayrı oturuma gider, ikisi boş döner
  const got = await Promise.all(['h1', 'h2', 'h3', 'h4', 'h5'].map((o) => call(adminUrl, 'hat_isi_al', { oturum: o, kanal_id: chId })));
  const taken = got.filter((g) => g.data.is).map((g) => g.data.is.kart_id);
  assert.deepEqual([...taken].sort((a, b) => a - b), [...ids].sort((a, b) => a - b));
  assert.equal(got.filter((g) => !g.data.is).length, 2);
  assert.equal((await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId })).data.isler.length, 0);
  const owner = Object.fromEntries(got.filter((g) => g.data.is).map((g) => [g.data.is.kart_id, g.data.is.oturum.ad]));
  const [a, b, c] = ids;
  assert.equal(got.find((g) => g.data.is && g.data.is.kart_id === a).data.is.durum, 'calisiyor');
  assert.ok((await call(adminUrl, 'hat_isi_al', { oturum: 'h9', kart_id: a })).isError);
  assert.ok((await call(adminUrl, 'hat_isi_al', { oturum: 'kötü ad!' })).isError);

  // Başka oturum yazamaz; sahibi yazar ve kilidi tazeler
  const other = owner[a] === 'h1' ? 'h2' : 'h1';
  assert.match((await call(adminUrl, 'hat_durum_yaz', { kart_id: a, durum: 'bitti', oturum: other })).text, /oturumunda/);
  let r = await call(adminUrl, 'hat_durum_yaz', { kart_id: a, durum: 'calisiyor', oturum: owner[a], mesaj: 'aşama 1' });
  assert.equal(r.data.hat.oturum.ad, owner[a]);
  // Soru sorulunca kilit kalkar; cevaptan sonra başka oturum alır
  await call(adminUrl, 'hat_soru_sor', { kart_id: a, oturum: owner[a], soru: 'Yapı?' });
  await call(adminUrl, 'hat_cevapla', { kart_id: a, cevap: 'B' });
  r = await call(adminUrl, 'hat_isi_al', { oturum: 'h9', kanal_id: chId });
  assert.equal(r.data.is.kart_id, a);
  assert.equal(r.data.is.soru.metin, 'Yapı?');
  assert.equal(r.data.is.cevap.metin, 'B');
  r = await call(adminUrl, 'hat_durum_yaz', { kart_id: a, durum: 'calisiyor', oturum: 'h9' });
  assert.equal(r.data.hat.soru, null);
  assert.match(r.data.hat.gunluk.map((g) => g.metin).join('\n'), /Cevap: B/);
  // Kullanıcı sitede iptal ederse oturum artık yazamaz
  await jpost(`/api/kanal/kart/${a}/hat-iptal`);
  assert.match((await call(adminUrl, 'hat_durum_yaz', { kart_id: a, durum: 'bitti', oturum: 'h9' })).text, /sende değil/);
  // Bırakılan iş sıraya döner
  await call(adminUrl, 'hat_isi_birak', { kart_id: b, oturum: owner[b], mesaj: 'disk dolu' });
  assert.deepEqual((await call(adminUrl, 'hat_kuyrugu', { kanal_id: chId })).data.isler.map((x) => x.kart_id), [b]);
  // Susan oturumun işi süre dolunca yeniden açılır
  const row = await db.one('SELECT hatti FROM forum.yt_tasks WHERE id = $1', [c]);
  const h = JSON.parse(row.hatti); h.alindi = Date.now() - 7 * 3600 * 1000;
  await db.query('UPDATE forum.yt_tasks SET hatti = $1 WHERE id = $2', [JSON.stringify(h), c]);
  r = await call(adminUrl, 'hat_isi_al', { oturum: 'h7', kart_id: c });
  assert.equal(r.data.is.oturum.ad, 'h7');
  assert.match(r.data.is.gunluk.map((g) => g.metin).join('\n'), /yanıt vermedi/);
  r = await call(adminUrl, 'hat_durum_yaz', { kart_id: c, durum: 'bitti', oturum: 'h7' });
  assert.equal(r.data.hat.oturum, null);

  // Kademeli yayın adımlar arasında kilitsiz bekler, başka iş araya yazılamaz
  const y = (await (await jpost(`/api/kanal/${chId}/kart`, { title: 'Yayın', stage: 'editing' })).json()).task.id;
  await jpost(`/api/kanal/kart/${y}/hat`, { adim: 'yukle' });
  r = await call(adminUrl, 'hat_isi_al', { oturum: 'h1', kart_id: y });
  await call(adminUrl, 'hat_soru_sor', { kart_id: y, oturum: 'h1', soru: 'Gizli yükle, kimliği yaz.' });
  await call(adminUrl, 'hat_cevapla', { kart_id: y, cevap: 'youtu.be/abcDEF12345' });
  r = await call(adminUrl, 'hat_isi_al', { oturum: 'h1', kart_id: y });
  assert.equal(r.data.is.cevap.metin, 'youtu.be/abcDEF12345');
  r = await call(adminUrl, 'hat_yayin_yaz', { kart_id: y, oturum: 'h1', asama: 'gizli', video_id: 'abcDEF12345' });
  assert.equal(r.data.hat.soru, null);
  assert.equal(r.data.hat.cevap, null);
  assert.equal((await jpost(`/api/kanal/kart/${y}/hat`, { adim: 'kapak' })).status, 422);
  const none = await call(adminUrl, 'hat_isi_al', { oturum: 'h2', kanal_id: chId });
  assert.equal(none.data.is.kart_id, b); // vakti gelen tek iş b
  const empty = await call(adminUrl, 'hat_isi_al', { oturum: 'h3', kanal_id: chId });
  assert.equal(empty.data.is, null);
  assert.ok(Date.parse(empty.data.sonraki_yayin) > Date.now() + 0.9 * 3600 * 1000);
});

test('başlıklar: toplu ekleme önizler, tekrarları atlar, istem panodaki başlıkları içerir', async () => {
  adminUrl = await newUrl(admin);
  const jpost = (url, body, cookie = admin) => fetch(base + url, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const chId = (await (await jpost('/api/kanal/ekle', { title: 'Başlık Kanalı' })).json()).id;
  await jpost(`/api/kanal/${chId}/kart`, { title: 'Why Your Knees Hurt on Stairs', stage: 'script' });
  const text = [
    '1. **What 10 Push-Ups a Day Do After 60** (57 characters)',
    '- "Tech Neck Explained"',
    '• tech neck explained!',
    'Alternatives:',
    '3) why your knees hurt on stairs',
    '12\tWhy Grip Strength Matters\t1.2M',
    'x'.repeat(120),
  ].join('\n');
  // Önizleme hiçbir şey eklemez
  let r = await (await jpost(`/api/kanal/${chId}/basliklar`, { text, dene: true })).json();
  assert.deepEqual(r.yeni, ['What 10 Push-Ups a Day Do After 60', 'Tech Neck Explained', 'Why Grip Strength Matters']);
  assert.equal(r.var.length, 2);
  assert.equal(r.uzun.length, 1);
  assert.equal(r.tasks, undefined);
  let board = (await (await fetch(`${base}/api/kanal/${chId}/kartlar`, { headers: { Cookie: admin } })).json()).tasks;
  assert.equal(board.length, 1);
  // Ekleme: kartlar Başlıklar sütununa sırayla girer
  r = await (await jpost(`/api/kanal/${chId}/basliklar`, { text })).json();
  assert.deepEqual(r.tasks.map((t) => [t.title, t.stage]), [
    ['What 10 Push-Ups a Day Do After 60', 'ideas'], ['Tech Neck Explained', 'ideas'], ['Why Grip Strength Matters', 'ideas']]);
  // İkinci kez: hepsi zaten var
  r = await (await jpost(`/api/kanal/${chId}/basliklar`, { text })).json();
  assert.equal(r.tasks.length, 0);
  assert.equal(r.var.length, 5);
  assert.equal((await jpost(`/api/kanal/${chId}/basliklar`, { text: '  ' })).status, 400);
  assert.equal((await jpost('/api/kanal/99999/basliklar', { text: 'A title' })).status, 404);
  assert.equal((await jpost(`/api/kanal/${chId}/basliklar`, { text: 'A title' }, member)).status === 200, false);

  // Bağlayıcı aracı aynı kuralla ekler
  const m = await call(adminUrl, 'baslik_ekle', { kanal_id: chId, basliklar: ['Tech neck explained', 'Balance After 70: The Counter Test'] });
  assert.deepEqual(m.data.eklenen.map((x) => x.baslik), ['Balance After 70: The Counter Test']);
  assert.deepEqual(m.data.zaten_var, ['Tech neck explained']);
  assert.ok((await call(adminUrl, 'baslik_ekle', { kanal_id: 99999, basliklar: ['X y'] })).isError);

  // Üretme komutu: panodaki başlıklar, adet, dil ve araç adı içinde
  const p = (await (await jpost(`/api/kanal/${chId}/baslik-istem`, { topic: 'grip', count: '30', lang: 'en' })).json()).prompt;
  assert.match(p, /- Why Grip Strength Matters/);
  assert.match(p, /İstenen: 30 yeni/);
  assert.match(p, /Başlık dili: İngilizce/);
  assert.match(p, new RegExp(`baslik_ekle aracıyla.*kanal_id: ${chId}`));
  assert.doesNotMatch(p, /trend başlık formatları/);

  // Trend formatlar sayfasında seçilenler komuta referans olarak eklenir; bilinmeyen kısaltmalar atılır
  const pt = (await (await jpost(`/api/kanal/${chId}/baslik-istem`, { formats: ['stop-ing', 'nis', 'zzq-yok'] })).json()).prompt;
  assert.match(pt, /Referans alınacak trend başlık formatları \(\d{4}-\d{2}-\d{2}\)/);
  assert.match(pt, /- Stop \[X\]ing — /);
  assert.match(pt, /Nişteki öne çıkanlar/);
  assert.doesNotMatch(pt, /zzq-yok/);
  assert.match(pt, /trend formatlara yay/);
});

test('trend formatlar: eşleştirme ve sayfa', async () => {
  const trendler = require('../trendler');
  assert.deepEqual(trendler.match('Over 60? 5 Moves for Stronger Knees'), ['mined-over-num']);
  assert.ok(trendler.match('Stop Stretching Like This — Do These 3 Holds Instead').includes('stop-ing'));
  assert.ok(trendler.match('Tech Neck Explained | Desk Body').includes('explained'));
  assert.deepEqual(trendler.match('How Tomatoes Grow'), ['how-opener']);
  assert.ok(trendler.match('1980 vs 2025').includes('year-vs-year'));
  assert.ok(!trendler.match('20 vs 21').includes('year-vs-year'));
  assert.ok(trendler.match('3 Levels of Resistance Training').includes('levels-of'));
  assert.deepEqual(trendler.match('My Dog Explained Everything Today'), []);
  for (const f of trendler.FORMATS) assert.ok(f.examples.length && f.examples.every((v) => /^[\w-]{11}$/.test(v.id)), f.slug);
  assert.equal(trendler.promptBlock([]), '');
  assert.equal(trendler.promptBlock(['yok']), '');

  const res = await req('/kanallar/trendler', admin);
  assert.equal(res.status, 200);
  const html = await res.text();
  const { formats } = JSON.parse(html.match(/<script type="application\/json" id="tr-data">(.*?)<\/script>/s)[1]);
  assert.equal(formats.length, 345);
  for (const format of formats) {
    const videos = new Set(format.examples.map((video) => video.id));
    assert.deepEqual(Object.keys(format.periodVideoIds), ['30', '90', '180', '365'], format.slug);
    for (const ids of Object.values(format.periodVideoIds)) {
      assert.ok(ids.length && ids.every((id) => videos.has(id)), format.slug);
    }
  }
  const comparison = formats.find((format) => format.slug === 'vs-comparison');
  assert.equal(new Set(Object.values(comparison.periodVideoIds).map((ids) => ids.join(','))).size, 4);
});
