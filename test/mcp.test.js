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
