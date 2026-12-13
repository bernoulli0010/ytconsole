'use strict';
// Ajan ofisi testleri: geçici veritabanı kullanır.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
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


test('ofis: ziyaretçi ve üye sayfayı da menüdeki bağlantıyı da görmez', async () => {
  for (const cookie of ['', member]) {
    assert.equal((await get('/ofis', cookie)).status, 404);
    assert.doesNotMatch(await (await get('/', cookie)).text(), /href="\/ofis"/);
  }
});

test('ofis: yönetici tüm çalışanları ve canlı sayıları görür', async () => {
  const res = await get('/ofis', admin);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control') || '', /no-store/);
  const html = await res.text();
  assert.match(html, /href="\/ofis"/);
  for (const a of require('../ofis').AGENTS) assert.match(html, new RegExp(`data-agent="${a.id}"`));
  assert.match(html, /<b data-val>2<\/b> üye/);
  for (const f of ['/static/ofis.css', '/static/ofis.js']) assert.equal((await get(f)).status, 200);
});

test('ofis: her çalışanın odası ve birlikte çalıştığı kişiler gerçek', () => {
  const ofis = require('../ofis');
  const ids = new Set(ofis.AGENTS.map((a) => a.id));
  assert.equal(ids.size, ofis.AGENTS.length);
  for (const a of ofis.AGENTS) {
    assert.ok(ofis.ROOMS.some((r) => r.id === a.room), a.id);
    for (const t of a.talks) assert.ok(ids.has(t), `${a.id} -> ${t}`);
  }
  for (const f of ofis.FLOW) assert.ok(ids.has(f.agent));
  const kur = ofis.status(ofis.AGENTS.find((a) => a.id === 'gokhan'), { google: false }, {});
  assert.equal(kur.key, 'setup');
  assert.equal(ofis.status(ofis.AGENTS.find((a) => a.id === 'orhan'), {}, { pending: 3 }).key, 'busy');
});

test('ofis: canlı pano yalnızca yöneticiye veri verir', async () => {
  for (const cookie of ['', member]) assert.equal((await get('/api/ofis', cookie)).status, 404);
  const res = await get('/api/ofis', admin);
  assert.equal(res.status, 200);
  const snap = await res.json();
  assert.equal(snap.stats.users, 2);
  assert.ok(snap.agents.some((a) => a.id === 'orhan'));
  assert.ok(snap.rev);
});

test('ofis: her adresin ve video aşamasının kalıcı sorumlusu var', () => {
  const o = require('../ofis');
  for (const r of o.routesOf(app)) assert.ok(o.ownerOf(r.path, o.AGENTS), r.path);
  for (const stage of require('../kanal').STAGE_IDS) assert.ok(o.AGENTS.some(a => a.stat === stage), stage);
});

test('ofis: yerel raporlar, yönlendirme, hat uyarısı ve geçmiş', async () => {
  const url = '/api/ofis/rapor';
  const send = (request, agent, cookie = admin) => fetch(base + url, {
    method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ request, agent }),
  });
  for (const cookie of ['', member]) {
    assert.equal((await get(url, cookie)).status, 404);
    assert.equal((await send('özet', '', cookie)).status, 404);
  }
  assert.equal((await send('  ')).status, 400);
  assert.equal((await send('özet', 'yok')).status, 400);
  const db = require('../db');
  const channel = await db.one("INSERT INTO forum.yt_channels(title,created_at) VALUES ('Deneme',1) RETURNING id");
  await db.query(`INSERT INTO forum.yt_tasks(channel_id,title,stage,created_at,updated_at,hatti)
    VALUES ($1,'Deneme videosu','editing',1,1,$2)`, [channel.id, JSON.stringify({durum:'soru', istek:{adim:'final'}, soru:{metin:'Nasıl?'}})]);
  const snap = await (await get('/api/ofis', admin)).json();
  assert.equal(snap.agents.find(a => a.id === 'baris').status.label, '1 soru');
  assert.equal(snap.stats.pipeline, 1);
  assert.equal((await (await send('Genel durum')).json()).agent, 'Oya');
  assert.equal((await (await send('Onay bekleyenler')).json()).agent, 'Orhan');
  assert.equal((await (await send('Genel durum', 'kaya')).json()).agent, 'Kaya');
  const result = await (await send('Kurgudaki kartlar')).json();
  assert.equal(result.agent, 'Eren');
  assert.match(result.report, /1 kurgu kartı/);
  assert.match(result.report, /Deneme videosu/);
  assert.deepEqual((await (await get(url, admin)).json())[0], result);
});

test('ofis: sunucuya eklenen yeni özellik kendiliğinden yeni çalışan olur', async () => {
  const before = await (await get('/api/ofis', admin)).json();
  app.get('/canli-yayin', (req, res) => res.end());
  app.post('/api/canli-yayin/baslat', (req, res) => res.end());
  const after = await (await get('/api/ofis', admin)).json();
  assert.notEqual(after.rev, before.rev);
  assert.equal(after.agents.length, before.agents.length + 1);
  const html = await (await get('/ofis', admin)).text();
  assert.match(html, /data-agent="yeni-canli-yayin"/);
  assert.match(html, /Canli Yayin Sorumlusu/);
  assert.match(html, /POST \/api\/canli-yayin\/baslat/);
});

test('Eğitim yalnızca yöneticinin stüdyo menüsünde açılır', async () => {
  for (const cookie of ['', member]) {
    assert.equal((await get('/egitim', cookie)).status, 404);
    assert.doesNotMatch(await (await get('/', cookie)).text(), /href="\/egitim"/);
  }
  const html = await (await get('/egitim', admin)).text();
  assert.match(html, /href="\/egitim" aria-current="page"/);
  assert.match(html, /Burak Turanlı/);
  assert.equal((await get('/egitim?ders=bad', admin)).status, 404);
  assert.equal((await get('/egitim?kanal=bad', admin)).status, 404);
  const catalog = require('../egitim.json');
  const ids = new Set();
  for (const teacher of catalog) {
    assert.ok(teacher.lessons.length);
    for (const lesson of teacher.lessons) {
      assert.match(lesson.id, /^[\w-]{11}$/);
      assert.ok(!ids.has(lesson.id));
      ids.add(lesson.id);
      for (const key of ['title','topic','summary','task','question','answer','duration','source']) assert.ok(lesson[key]?.trim());
    }
    const last = teacher.lessons.at(-1);
    const page = await (await get('/egitim?kanal=' + teacher.handle + '&ders=' + last.id, admin)).text();
    assert.ok(page.includes('youtube-nocookie.com/embed/' + last.id));
  }
});
