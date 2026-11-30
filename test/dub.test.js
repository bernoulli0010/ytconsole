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
let server, base;

const get = (url, cookie = '') => fetch(base + url, { redirect: 'manual', headers: { Cookie: cookie } });

before(async () => {
  await new Promise((ok) => { server = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
  process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* yoksay */ } });
});

test('dublaj: ziyaretçi giriş sayfasına yönlendirilir, menüde bağlantıyı görmez', async () => {
  const res = await get('/dublaj');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/giris?r=%2Fdublaj');
  assert.doesNotMatch(await (await get('/')).text(), /href="\/dublaj"/);
});

test('dublaj: üye sayfayı açar, sayfanın dosyaları sunulur', async () => {
  let cookie;
  for (const username of ['yonetici', 'siradan']) { // ilk üye yönetici olur, ikincisi sıradan üyedir
    const res = await fetch(base + '/kayit', {
      method: 'POST', redirect: 'manual', body: new URLSearchParams({ username, password: 'dogru-sifre', password2: 'dogru-sifre' }),
    });
    cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  }
  const res = await get('/dublaj', cookie);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /href="\/dublaj"/);
  assert.match(html, /src="\/static\/dub\.js/);
  for (const f of ['dub.js', 'dub-worker.js', 'pcm-worklet.js']) {
    const file = await get('/static/' + f);
    assert.equal(file.status, 200, f);
    assert.match(file.headers.get('content-type'), /javascript/, f); // yanlış türde gelirse worker açılmaz
  }
});
