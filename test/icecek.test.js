'use strict';
// İçecek simülasyonu testleri: geçici veritabanı kullanır. 3B sahne ve video kodlama tarayıcıda çalıştığı için burada denenmez.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const k of ['DATABASE_URL', 'VERCEL', 'RENDER', 'TRUST_PROXY', 'NODE_ENV', 'RESEND_API_KEY']) delete process.env[k];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ytconsole-test-'));
process.env.DATA_DIR = path.join(tmp, 'pg');
const app = require('../server');
const DOSYALAR = ['arayuz.mjs', 'sahne.mjs', 'ses.mjs', 'video.mjs', 'zaman.mjs', 'stil.css'];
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

test('içecek: ziyaretçi ve üye sayfayı, dosyalarını ve menü bağlantısını görmez', async () => {
  for (const cookie of ['', member]) {
    assert.equal((await get('/icecek-simulasyonu', cookie)).status, 404);
    for (const f of DOSYALAR) assert.equal((await get('/icecek-simulasyonu/dosya/' + f, cookie)).status, 404, f);
    assert.doesNotMatch(await (await get('/', cookie)).text(), /icecek-simulasyonu/);
  }
});

test('içecek: yönetici sayfayı ve dosyalarını açar, başka dosya okunamaz', async () => {
  const res = await get('/icecek-simulasyonu', admin);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.match(await res.text(), /aria-current="page"[^>]*>[\s\S]{0,300}İçecek Simülasyonu/);
  for (const f of DOSYALAR) {
    const file = await get('/icecek-simulasyonu/dosya/' + f, admin);
    assert.equal(file.status, 200, f);
    assert.match(file.headers.get('content-type'), f.endsWith('.css') ? /css/ : /javascript/, f);
    assert.match(file.headers.get('cache-control'), /private/, f); // ortak önbellekte kalmamalı
  }
  for (const f of ['yok.mjs', '..%2Ficecek.ejs', '..%2F..%2Fserver.js']) assert.equal((await get('/icecek-simulasyonu/dosya/' + f, admin)).status, 404, f);
});

test('içecek: açılış sırası ve süre ayara göre hesaplanır', async () => {
  const { plan, acilisSirasi, GIRIS, CIKIS, SURE } = await import('../views/icecek/zaman.mjs');
  assert.deepEqual(acilisSirasi(5, 'soldan'), [0, 1, 2, 3, 4]);
  assert.deepEqual(acilisSirasi(5, 'sagdan'), [4, 3, 2, 1, 0]);
  assert.deepEqual([...acilisSirasi(5, 'karisik', 4)].sort(), [0, 1, 2, 3, 4]);
  assert.deepEqual(acilisSirasi(5, 'karisik', 4), acilisSirasi(5, 'karisik', 4));
  const p = plan({ icecekler: [{}, {}], sira: 'sagdan', tempo: 'normal', tohum: 1 });
  assert.equal(p.baslar[1], GIRIS);
  assert.ok(Math.abs(p.toplam - (GIRIS + 2 * SURE + CIKIS)) < 1e-9);
});

test('içecek: sesler plan süresinde, sessiz ya da patlak değil', async () => {
  const [{ plan }, { sesUret }] = await Promise.all([import('../views/icecek/zaman.mjs'), import('../views/icecek/ses.mjs')]);
  const ayar = { icecekler: [{ kopuk: 0.7 }], sira: 'soldan', tempo: 'hizli', tohum: 1 }, p = plan(ayar), b = await sesUret(16000, ayar, p);
  for (const x of b) {
    assert.equal(x.length, Math.ceil(p.toplam * 16000));
    assert.ok(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.86));
    assert.ok(x.some((v) => Math.abs(v) > 0.3));
  }
});

test('içecek: MP4 dosyasındaki kutular ve parça adresleri doğru', async () => {
  const { mp4Yap } = await import('../views/icecek/video.mjs');
  const parca = (n, k, anahtar) => ({ veri: new Uint8Array(n).fill(k), anahtar });
  const video = Array.from({ length: 65 }, (_, i) => parca(10 + i, i + 1, i % 60 === 0)), ses = Array.from({ length: 110 }, (_, i) => parca(5, 200));
  const d = Buffer.from(await mp4Yap({ w: 64, h: 48, fps: 30, avcC: new Uint8Array(8), video, hz: 48000, asc: new Uint8Array([0x11, 0x90]), ses, sesHizi: 128000 }).arrayBuffer());
  const kutular = [];
  for (let i = 0; i < d.length; i += d.readUInt32BE(i)) kutular.push(d.toString('latin1', i + 4, i + 8));
  assert.deepEqual(kutular, ['ftyp', 'mdat', 'moov']);
  const s = d.indexOf('stco'); // ilk iz video: saniyede bir parça
  assert.equal(d.readUInt32BE(s + 8), 3);
  assert.deepEqual([0, 1, 2].map((k) => d[d.readUInt32BE(s + 12 + 4 * k)]), [1, 31, 61]);
});

test('içecek: döküşte seviye gecikmeli artar, akış durunca bardak tamamlanır', async () => {
  const { AN, dokum } = await import('../views/icecek/zaman.mjs');
  const [bas, bit] = AN.dok;
  let once = dokum(bas - 1);
  assert.deepEqual(once, { akan: 0, dol: 0, akim: 0, darbe: 0 });
  assert.equal(dokum(bas + 0.1).dol, 0);
  for (let i = 0; i <= 520; i++) {
    const an = dokum(bas + i / 100);
    assert.ok(an.dol >= once.dol && an.akan >= once.akan && an.dol <= an.akan + 1e-10);
    assert.ok(an.akim >= 0 && an.darbe >= 0);
    once = an;
  }
  assert.ok(dokum(bit).dol < 1);
  assert.ok(Math.abs(once.dol - 1) < 1e-10);
  assert.equal(once.akim + once.darbe, 0);
});
