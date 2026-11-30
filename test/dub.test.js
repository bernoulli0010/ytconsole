'use strict';
// Canlı dublaj sayfası testleri: geçici veritabanı kullanır. Modeller tarayıcıda çalıştığı için burada denenmez.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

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
  for (const f of ['dub.js', 'dub-worker.js', 'pcm-worklet.js']) {
    const file = await get('/static/' + f);
    assert.equal(file.status, 200, f);
    assert.match(file.headers.get('content-type'), /javascript/, f); // yanlış türde gelirse worker açılmaz
  }
});
