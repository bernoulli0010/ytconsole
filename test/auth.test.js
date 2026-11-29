'use strict';
// Giriş testleri: npm test
// Gerçek sunucu + geçici gömülü veritabanı + sahte Google. data/pg ve DATABASE_URL'e dokunulmaz.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

for (const k of ['DATABASE_URL', 'VERCEL', 'RENDER', 'TRUST_PROXY', 'NODE_ENV']) delete process.env[k];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ytconsole-test-'));
process.env.DATA_DIR = path.join(tmp, 'pg');
const CLIENT = { clientId: 'test-client.apps.googleusercontent.com', clientSecret: 'test-secret' };

const db = require('../db');
const google = require('../google');
const app = require('../server');
const mail = require('../mail');
const { startFakeGoogle } = require('./fake-google');
const { startFakeMail } = require('./fake-mail');

const PW = 'dogru-sifre';
let server, base, fake, fakeMail;
let ipN = 0;

// Çerez tutan küçük tarayıcı. Her istemci ayrı IP'den gelir; deneme sınırı testleri karışmaz.
class Client {
  constructor(ip) { this.jar = {}; this.ip = ip || `10.0.${ipN >> 8}.${ipN++ & 255}`; }
  async req(url, { method = 'GET', form, headers = {} } = {}) {
    const res = await fetch(new URL(url, base), {
      method, redirect: 'manual', body: form && new URLSearchParams(form),
      headers: { 'X-Forwarded-For': this.ip, Cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
    });
    const out = { status: res.status, location: res.headers.get('location'), cookies: res.headers.getSetCookie(), headers: res.headers, body: await res.text() };
    if (new URL(url, base).origin === base) {
      for (const c of out.cookies) {
        const [, k, v] = /^([^=]+)=([^;]*)/.exec(c);
        if (/Max-Age=0\b/.test(c)) delete this.jar[k]; else this.jar[k] = v;
      }
    }
    return out;
  }
  get(url) { return this.req(url); }
  post(url, form = {}, headers) { return this.req(url, { method: 'POST', form, headers }); }
  register(username, pw = PW, pw2 = pw) { return this.post('/kayit', { username, password: pw, password2: pw2 }); }
  login(username, password = PW, r) { return this.post('/giris', { username, password, ...(r ? { r } : {}) }); }
  async whoami() {
    const m = /class="um-name">([^<]+)</.exec((await this.get('/')).body);
    return m ? m[1] : null;
  }
  // Google'a gidip döner; forumun dönüş adresini (henüz açmadan) verir
  async toGoogle(startUrl = '/giris/google', method = 'GET') {
    const s = await this.req(startUrl, { method });
    assert.equal(s.status, 302);
    assert.ok(s.location.startsWith(fake.endpoints.auth), s.location);
    return (await this.get(s.location)).location;
  }
  async google(sub, { name = '', startUrl, method } = {}) {
    fake.user = { sub, given_name: name };
    return this.get(await this.toGoogle(startUrl, method));
  }
  async googleSignup(sub, username) {
    assert.equal((await this.google(sub)).location, '/kayit/google');
    return this.post('/kayit/google', { username });
  }
}
const userRow = (name) => db.one('SELECT * FROM forum.users WHERE lower(username) = lower($1)', [name]);

before(async () => {
  fake = await startFakeGoogle(CLIENT);
  Object.assign(google.endpoints, fake.endpoints);
  fakeMail = await startFakeMail(MAIL_KEY);
  Object.assign(mail.config, { endpoint: fakeMail.endpoint, minMs: 0 });
  await new Promise((ok) => { server = app.listen(0, '127.0.0.1', ok); });
  base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
  process.env.GOOGLE_CLIENT_ID = CLIENT.clientId;
  process.env.GOOGLE_CLIENT_SECRET = CLIENT.clientSecret;
  for (const k of ['RESEND_API_KEY', 'MAIL_FROM', 'SITE_URL']) delete process.env[k];
  Object.assign(fakeMail, { sent: [], status: 200 });
  Object.assign(fake, { deny: false, claims: {}, tokenResponse: null, tokenCalls: 0 });
});
after(() => {
  server.closeAllConnections();
  server.close();
  fake.close();
  fakeMail.close();
  // Gömülü Postgres dosyaları açık tutar; klasör süreç kapanırken silinir
  process.on('exit', () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* yoksay */ } });
});

// ---------- İlk kullanıcı = yönetici (boş veritabanı gerektirir, ilk sırada kalmalı) ----------
test('ilk üye Google ile kaydolursa yönetici olur, sonraki şifreli ve Google kayıtları üye olur', async () => {
  const r = await new Client().googleSignup('kurucu', 'kurucu');
  assert.equal(r.location, '/');
  assert.equal((await userRow('kurucu')).role, 'admin');

  await new Client().register('ikinci');
  assert.equal((await userRow('ikinci')).role, 'uye');
  await new Client().googleSignup('ucuncu-sub', 'ucuncu');
  assert.equal((await userRow('ucuncu')).role, 'uye');
});

// ---------- Kayıt ----------
test('kayıt: başarılı kayıt oturum açar, şifre düz metin saklanmaz', async () => {
  const c = new Client();
  const r = await c.register('ayse_1');
  assert.equal(r.status, 302);
  assert.equal(await c.whoami(), 'ayse_1');
  const u = await userRow('ayse_1');
  assert.match(u.pass, /^scrypt\$/);
  assert.ok(!u.pass.includes(PW));
});

test('kayıt: geçersiz bilgiler reddedilir', async () => {
  const cases = [
    ['ab', PW, PW, /3-20 karakter/],
    ['a'.repeat(21), PW, PW, /3-20 karakter/],
    ['kötü ad', PW, PW, /3-20 karakter/],
    ['<script>', PW, PW, /3-20 karakter/],
    ['kisasifre', '12345', '12345', /en az 6 karakter/],
    ['farkli', PW, PW + 'x', /eşleşmiyor/],
    ['AYSE_1', PW, PW, /adı alınmış/],
    ['YTConsole', PW, PW, /adı alınmış/],
  ];
  for (const [name, a, b, err] of cases) {
    const c = new Client();
    const r = await c.register(name, a, b);
    assert.equal(r.status, 400, name);
    assert.match(r.body, err, name);
    assert.equal(c.jar.sid, undefined);
  }
  assert.equal(await userRow('farkli'), undefined);
});

test('kayıt: aynı anda aynı adla iki kayıttan yalnızca biri başarılı olur', async () => {
  const rs = await Promise.all([new Client().register('yaris'), new Client().register('Yaris')]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [302, 400]);
});

test('kayıt: aynı IP saatte en fazla 5 kayıt yapabilir (Google kayıtları dahil)', async () => {
  const ip = '10.9.0.1';
  for (let i = 0; i < 5; i++) assert.equal((await new Client(ip).register('sinir' + i)).status, 302);
  assert.match((await new Client(ip).register('sinir5')).body, /çok fazla kayıt/);
  const g = await new Client(ip).googleSignup('sinir-sub', 'sinir6');
  assert.equal(g.status, 400);
  assert.match(g.body, /çok fazla kayıt/);
});

// ---------- Şifreyle giriş ----------
test('giriş: sayfa formu gösterir, giriş yapmış kullanıcıyı ana sayfaya yollar', async () => {
  const c = new Client();
  const r = await c.get('/giris');
  assert.equal(r.status, 200);
  assert.match(r.body, /name="username"/);
  assert.match(r.body, /name="password" type="password"/);
  await c.login('ayse_1');
  for (const p of ['/giris', '/kayit', '/giris/google', '/kayit/google']) assert.equal((await c.get(p)).location, '/', p);
});

test('giriş: doğru bilgiler (büyük/küçük harf ve boşluk toleransıyla) oturum açar', async () => {
  for (const name of ['ayse_1', 'AYSE_1', '  ayse_1  ']) {
    const c = new Client();
    assert.equal((await c.login(name)).status, 302);
    assert.equal(await c.whoami(), 'ayse_1');
  }
});

test('giriş: yanlış şifre ile olmayan kullanıcı aynı hatayı alır, ad formda kaçışlı kalır', async () => {
  for (const [name, pw] of [['ayse_1', 'yanlis'], ['ayse_1', ''], ['ayse_1', PW + ' '], ['yok_boyle', PW], ['', ''], ["' OR 1=1 --", PW]]) {
    const c = new Client();
    const r = await c.login(name, pw);
    assert.equal(r.status, 400, name);
    assert.match(r.body, /Kullanıcı adı ya da şifre hatalı/);
    assert.equal(c.jar.sid, undefined);
  }
  const x = await new Client().login('"><script>alert(1)</script>');
  assert.ok(!x.body.includes('<script>alert(1)'));
});

test('giriş: eksik, tekrarlı ya da NUL karakterli alanlar sunucu hatası vermez', async () => {
  assert.equal((await new Client().post('/giris')).status, 400);
  assert.equal((await new Client().post('/giris', [['username', 'a'], ['username', 'b'], ['password', 'x']])).status, 400);
  assert.equal((await new Client().login('ayse\0')).status, 400);
  assert.equal((await new Client().register('ayse\0')).status, 400);
});

test('giriş: şifresi olmayan hesaplara (sistem, Google) şifreyle girilemez', async () => {
  for (const name of ['ytconsole', 'kurucu']) {
    for (const pw of ['', 'null', PW]) assert.equal((await new Client().login(name, pw)).status, 400);
  }
});

test('giriş: aynı IP 10 denemeden sonra engellenir, doğru şifre de geçmez, başka IP etkilenmez', async () => {
  const ip = '10.9.0.2';
  for (let i = 0; i < 10; i++) assert.equal((await new Client(ip).login('ayse_1', 'yanlis')).status, 400);
  const r = await new Client(ip).login('ayse_1');
  assert.equal(r.status, 429);
  assert.match(r.body, /Çok fazla deneme/);
  assert.equal((await new Client().login('ayse_1')).status, 302);
});

test('giriş: yönlendirme yalnızca site içine yapılır', async () => {
  assert.equal((await new Client().login('ayse_1', PW, '/uyeler?x=1')).location, '/uyeler?x=1');
  for (const evil of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', '/\t/evil.com', '/\n/evil.com']) {
    const { location } = await new Client().login('ayse_1', PW, evil);
    assert.equal(new URL(location, base).origin, base, `${JSON.stringify(evil)} -> ${location}`);
  }
});

test('giriş: korumalı sayfa girişe yollar, girişten sonra o sayfaya döner', async () => {
  const c = new Client();
  const r = await c.get('/yeni-konu?kategori=seo');
  assert.equal(r.location, '/giris?r=' + encodeURIComponent('/yeni-konu?kategori=seo'));
  const p = await c.get(r.location);
  assert.match(p.body, /name="r" value="\/yeni-konu\?kategori=seo"/);
  assert.ok(p.body.includes('href="/giris/google?r=%2Fyeni-konu%3Fkategori%3Dseo"'));
  assert.equal((await c.login('ayse_1', PW, '/yeni-konu?kategori=seo')).location, '/yeni-konu?kategori=seo');
});

// ---------- Oturum ----------
test('oturum: çerez HttpOnly ve SameSite=Lax, her girişte yeni anahtar üretilir', async () => {
  const a = await new Client().login('ayse_1');
  const b = await new Client().login('ayse_1');
  const sid = (r) => r.cookies.find((c) => c.startsWith('sid='));
  assert.match(sid(a), /^sid=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000$/);
  assert.notEqual(sid(a), sid(b));
});

test('oturum: saldırganın önceden verdiği anahtar girişten sonra geçersiz kalır', async () => {
  const c = new Client();
  const fixed = 'a'.repeat(64);
  c.jar.sid = fixed;
  await c.login('ayse_1');
  assert.notEqual(c.jar.sid, fixed);
  const attacker = new Client();
  attacker.jar.sid = fixed;
  assert.equal(await attacker.whoami(), null);
});

test('oturum: çıkış anahtarı sunucuda da siler', async () => {
  const c = new Client();
  await c.login('ayse_1');
  const old = c.jar.sid;
  assert.equal((await c.post('/cikis')).location, '/');
  assert.equal(c.jar.sid, undefined);
  c.jar.sid = old;
  assert.equal(await c.whoami(), null);
});

test('oturum: süresi dolmuş, uydurma ve bozuk anahtarlar ziyaretçi sayılır', async () => {
  const c = new Client();
  await c.login('ayse_1');
  await db.query('UPDATE forum.sessions SET expires = $1 WHERE token = $2', [Date.now() - 1, c.jar.sid]);
  assert.equal(await c.whoami(), null);
  for (const bad of ['b'.repeat(64), '%00', '%E0%A4%A', "'--"]) {
    const x = new Client();
    x.jar.sid = bad;
    const r = await x.get('/');
    assert.equal(r.status, 200, bad);
    assert.match(r.body, /href="\/giris"/);
    assert.equal((await x.post('/cikis')).status, 302, bad);
  }
});

test('oturum: başka siteden gelen POST istekleri reddedilir', async () => {
  const c = new Client();
  await c.login('ayse_1');
  for (const p of ['/giris', '/kayit', '/cikis', '/profil/google', '/kayit/google']) {
    for (const Origin of ['https://evil.com', 'null']) assert.equal((await c.post(p, {}, { Origin })).status, 403, p);
  }
  assert.equal(await c.whoami(), 'ayse_1');
  assert.equal((await new Client().post('/giris', { username: 'ayse_1', password: PW }, { Origin: base })).status, 302);
});

// ---------- Google ile giriş ----------
test('google: ayarlı değilse düğme görünmez ve adresler 404 döner', async () => {
  const member = new Client();
  await member.login('ayse_1');
  for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) {
    const old = process.env[k];
    delete process.env[k];
    const c = new Client();
    for (const p of ['/giris', '/kayit']) assert.ok(!(await c.get(p)).body.includes('btn-google'), p);
    assert.ok(!(await member.get('/profil/duzenle')).body.includes('btn-google'));
    for (const p of ['/giris/google', '/giris/google/donus?code=x&state=y', '/kayit/google']) assert.equal((await c.get(p)).status, 404, p);
    assert.equal((await member.post('/profil/google')).status, 404);
    process.env[k] = old;
  }
});

test('google: giriş ve kayıt sayfasında düğme var, istek doğru bilgilerle Google\'a gider', async () => {
  const c = new Client();
  for (const p of ['/giris', '/kayit']) assert.match((await c.get(p)).body, /href="\/giris\/google"[^]*Google ile devam et/);
  const r = await c.get('/giris/google');
  const p = new URL(r.location).searchParams;
  assert.equal(p.get('client_id'), CLIENT.clientId);
  assert.equal(p.get('redirect_uri'), base + '/giris/google/donus');
  assert.equal(p.get('response_type'), 'code');
  assert.equal(p.get('scope'), 'openid profile');
  assert.equal(p.get('code_challenge_method'), 'S256');
  for (const k of ['state', 'nonce', 'code_challenge']) assert.ok(p.get(k).length >= 43, k);
  assert.ok(!r.location.includes(CLIENT.clientSecret));
  assert.match(r.cookies.find((x) => x.startsWith('g_flow=')), /; HttpOnly; SameSite=Lax; Max-Age=600$/);
  const again = new URL((await c.get('/giris/google')).location).searchParams;
  assert.notEqual(p.get('state'), again.get('state'));
});

test('google: yeni kişi kullanıcı adı seçip kaydolur, sonra doğrudan girer', async () => {
  const c = new Client();
  const back = await c.google('yeni-1', { name: 'Şükrü Öz', startUrl: '/giris/google?r=%2Fuyeler' });
  assert.equal(back.location, '/kayit/google');
  assert.equal(c.jar.sid, undefined);
  assert.match((await c.get('/kayit/google')).body, /value="sukru_oz"/);
  const done = await c.post('/kayit/google', { username: 'sukru' });
  assert.equal(done.location, '/uyeler');
  assert.equal(await c.whoami(), 'sukru');
  assert.equal(c.jar.g_signup, undefined);
  const u = await userRow('sukru');
  assert.equal(u.pass, null);
  assert.equal(u.google_sub, 'yeni-1');

  const c2 = new Client();
  assert.equal((await c2.google('yeni-1', { startUrl: '/giris/google?r=%2Fcevrimici' })).location, '/cevrimici');
  assert.equal(await c2.whoami(), 'sukru');
  assert.ok((await c2.get('/uyeler')).body.includes('/uye/sukru'));
});

test('google: adı olmayan ya da uygunsuz adlı hesapta öneri boş gelir', async () => {
  for (const name of ['', '   ', 'A', '李']) {
    const c = new Client();
    await c.google('adsiz', { name });
    const html = (await c.get('/kayit/google')).body;
    const v = /name="username"[^>]*value="([^"]*)"/.exec(html)[1];
    assert.ok(v === '' || /^[a-zA-Z0-9_.]{3,20}$/.test(v), `${name} -> ${v}`);
  }
});

test('google: kayıt adımında geçersiz ya da alınmış ad reddedilir, düzeltilince devam eder', async () => {
  const c = new Client();
  await c.google('yeni-2');
  for (const [name, err] of [['ab', /3-20 karakter/], ['', /3-20 karakter/], ['AYSE_1', /adı alınmış/], ['ytconsole', /adı alınmış/]]) {
    const r = await c.post('/kayit/google', { username: name });
    assert.equal(r.status, 400, name);
    assert.match(r.body, err, name);
  }
  assert.equal((await c.post('/kayit/google', { username: 'yeni_iki' })).status, 302);
});

test('google: kayıt adımına doğrulamasız, sahte ya da süresi dolmuş bilgiyle girilemez', async (t) => {
  const c = new Client();
  assert.equal((await c.get('/kayit/google')).status, 400);
  assert.equal((await c.post('/kayit/google', { username: 'sahte' })).status, 400);

  await c.google('yeni-3');
  const real = c.jar.g_signup;
  const [body, mac] = real.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 'kurucu', name: '', r: '/', exp: Date.now() + 1e6 })).toString('base64url');
  await c.get('/giris/google');
  for (const bad of [`${forged}.${mac}`, `${forged}.`, forged, `${body}.${mac}.x`, `${body}.AAAA`, c.jar.g_flow]) {
    c.jar.g_signup = bad;
    assert.equal((await c.post('/kayit/google', { username: 'sahte' })).status, 400, bad);
  }
  assert.equal(await userRow('sahte'), undefined);

  assert.ok(google.unseal('signup', real));
  t.mock.method(Date, 'now', () => new Date().getTime() + google.TTL_MS + 1000);
  assert.equal(google.unseal('signup', real), null);
});

test('google: kayıt bilgisi tekrar kullanılarak mevcut hesaba girilemez', async () => {
  const c = new Client();
  await c.google('yeni-4');
  const replay = new Client();
  replay.jar.g_signup = c.jar.g_signup;
  assert.equal((await c.post('/kayit/google', { username: 'yeni_dort' })).status, 302);
  const r = await replay.post('/kayit/google', { username: 'baska_ad' });
  assert.equal(r.status, 409);
  assert.equal(replay.jar.sid, undefined);
  assert.equal(await userRow('baska_ad'), undefined);
});

test('google: aynı hesapla eşzamanlı iki kayıttan yalnızca biri oluşur', async () => {
  const [a, b] = [new Client(), new Client()];
  await a.google('es-zamanli');
  await b.google('es-zamanli');
  const rs = await Promise.all([a.post('/kayit/google', { username: 'es_bir' }), b.post('/kayit/google', { username: 'es_iki' })]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [302, 409]);
  assert.equal((await db.one("SELECT COUNT(*)::int AS n FROM forum.users WHERE google_sub = 'es-zamanli'")).n, 1);
});

test('google: state eksik, yanlış ya da başka tarayıcıdansa Google\'a sorulmadan reddedilir', async () => {
  const c = new Client();
  fake.user = { sub: 'kurucu' };
  const cb = await c.toGoogle();
  assert.equal((await new Client().get(cb)).status, 400);

  for (const change of [(u) => u.searchParams.set('state', 'yanlis'), (u) => u.searchParams.delete('state'), (u) => u.searchParams.append('state', 'x')]) {
    const x = new Client();
    const u = new URL(await x.toGoogle());
    change(u);
    const r = await x.get(u.toString());
    assert.equal(r.status, 400);
    assert.match(r.body, /süresi doldu ya da geçersiz/);
    assert.equal(x.jar.sid, undefined);
  }
  assert.equal(fake.tokenCalls, 0);
});

test('google: dönüş adresi ikinci kez kullanılamaz', async () => {
  const c = new Client();
  fake.user = { sub: 'kurucu' };
  const cb = await c.toGoogle();
  const flow = c.jar.g_flow;
  assert.equal((await c.get(cb)).status, 302);
  assert.equal(c.jar.g_flow, undefined);
  assert.equal((await c.get(cb)).status, 400);
  const x = new Client();
  x.jar.g_flow = flow; // çerez çalınsa bile Google kodu ikinci kez kabul etmez
  assert.equal((await x.get(cb)).status, 502);
  assert.equal(x.jar.sid, undefined);
});

test('google: başkasının kodu kendi akışına yerleştirilemez (PKCE)', async () => {
  fake.user = { sub: 'kurucu' };
  const victim = new URL(await new Client().toGoogle());
  const c = new Client();
  const mine = new URL(await c.toGoogle());
  mine.searchParams.set('code', victim.searchParams.get('code'));
  assert.equal((await c.get(mine.toString())).status, 502);
  assert.equal(c.jar.sid, undefined);
});

test('google: vazgeçme ve hata dönüşlerinde giriş sayfası açıklama gösterir', async () => {
  const c = new Client();
  fake.deny = true;
  const r = await c.get(await c.toGoogle('/giris/google?r=%2Fuyeler'));
  assert.equal(r.status, 400);
  assert.match(r.body, /iptal edildi/);
  assert.match(r.body, /name="r" value="\/uyeler"/);
  assert.equal(r.headers.get('cache-control'), 'no-store');

  fake.deny = false;
  for (const change of [(u) => u.searchParams.delete('code'), (u) => u.searchParams.append('code', 'x'), (u) => u.searchParams.set('error', '<b>server_error')]) {
    const x = new Client();
    const u = new URL(await x.toGoogle());
    change(u);
    const e = await x.get(u.toString());
    assert.equal(e.status, 400);
    assert.match(e.body, /tamamlanamadı/);
    assert.ok(!e.body.includes('<b>server_error'));
  }
});

test('google: geçersiz kimlik belirteci kabul edilmez', async () => {
  const bad = [
    { iss: 'https://evil.com' }, { aud: 'baska-uygulama' }, { aud: [CLIENT.clientId, 'x'] }, { exp: Math.floor(Date.now() / 1000) - 10 },
    { exp: undefined }, { nonce: 'yanlis' }, { nonce: undefined }, { sub: undefined }, { sub: '' }, { sub: 123 }, { sub: 'a\0b' },
  ];
  for (const claims of bad) {
    const c = new Client();
    fake.claims = claims;
    const r = await c.google('kurucu');
    assert.equal(r.status, 502, JSON.stringify(claims));
    assert.match(r.body, /tamamlanamadı/);
    assert.equal(c.jar.sid, undefined);
    assert.equal(c.jar.g_signup, undefined);
  }
});

test('google: Google hata, bozuk yanıt ya da bağlantı hatası verirse site çökmez', async () => {
  for (const tokenResponse of [{ status: 500, body: 'hata' }, { status: 200, body: 'json değil' }, { status: 200, body: 'null' }, { status: 200, body: {} }, { status: 200, body: { id_token: 'a.b.c' } }]) {
    fake.tokenResponse = tokenResponse;
    assert.equal((await new Client().google('kurucu')).status, 502, JSON.stringify(tokenResponse));
  }
  fake.tokenResponse = null;
  google.endpoints.token = 'http://127.0.0.1:1/token';
  try {
    assert.equal((await new Client().google('kurucu')).status, 502);
  } finally {
    google.endpoints.token = fake.endpoints.token;
  }
});

test('google: girişten sonra yalnızca site içine yönlendirir, uzun adres sorun çıkarmaz', async () => {
  for (const evil of ['https://evil.com', '//evil.com', '/\\evil.com', '/\t/evil.com']) {
    const { location } = await new Client().google('kurucu', { startUrl: '/giris/google?r=' + encodeURIComponent(evil) });
    assert.equal(new URL(location, base).origin, base, evil);
  }
  assert.equal((await new Client().google('kurucu', { startUrl: '/giris/google?r=/' + 'a'.repeat(4000) })).location, '/');
});

// ---------- Mevcut hesaba Google bağlama ----------
test('bağlama: mevcut üye Google hesabını bağlar; şifre ve Google aynı hesaba girer', async () => {
  const c = new Client();
  await c.register('mehmet');
  assert.match((await c.get('/profil/duzenle')).body, /Google hesabını bağla/);
  const r = await c.google('mehmet-sub', { startUrl: '/profil/google', method: 'POST' });
  assert.equal(r.location, '/profil/duzenle?google=1');
  const html = (await c.get(r.location)).body;
  assert.match(html, /Google hesabın bağlandı/);
  assert.ok(!html.includes('action="/profil/google"'));
  // Hatalı profil kaydında da sayfa açılır
  assert.equal((await c.post('/profil/duzenle', { channel: 'http://evil.com' })).status, 400);

  const viaGoogle = new Client();
  await viaGoogle.google('mehmet-sub');
  assert.equal(await viaGoogle.whoami(), 'mehmet');
  const viaPw = new Client();
  await viaPw.login('mehmet');
  assert.equal(await viaPw.whoami(), 'mehmet');
});

test('bağlama: giriş yapmadan başlatılamaz, GET ile başlatılamaz', async () => {
  const guest = await new Client().post('/profil/google');
  assert.equal(guest.location, '/giris');
  assert.ok(!guest.cookies.some((x) => x.startsWith('g_flow=')));
  const c = new Client();
  await c.login('ayse_1');
  assert.equal((await c.get('/profil/google')).status, 404);
});

test('bağlama: başkasına bağlı Google hesabı ya da ikinci Google hesabı bağlanamaz', async () => {
  const link = { startUrl: '/profil/google', method: 'POST' };
  const c = new Client();
  await c.login('ayse_1');
  const r = await c.google('mehmet-sub', link);
  assert.equal(r.status, 409);
  assert.match(r.body, /başka bir üyeye bağlı/);
  assert.equal((await userRow('ayse_1')).google_sub, null);

  const m = new Client();
  await m.login('mehmet');
  assert.equal((await m.google('baska-sub', link)).status, 409);
  assert.equal((await m.google('mehmet-sub', link)).location, '/profil/duzenle?google=1');
  assert.equal((await userRow('mehmet')).google_sub, 'mehmet-sub');
});

test('bağlama: akış sırasında çıkış yapılır ya da hesap değişirse bağlanmaz', async () => {
  fake.user = { sub: 'kayip-sub' };
  for (const switchTo of [null, 'mehmet']) {
    const c = new Client();
    await c.login('ayse_1');
    const cb = await c.toGoogle('/profil/google', 'POST');
    await c.post('/cikis');
    if (switchTo) await c.login(switchTo);
    assert.equal((await c.get(cb)).status, 403);
  }
  assert.equal(await db.one("SELECT id FROM forum.users WHERE google_sub = 'kayip-sub'"), undefined);
});

test('gizlilik: Google dönüş kodu ve kimliği herkese açık sayfalarda görünmez', async () => {
  const c = new Client();
  fake.user = { sub: 'gizli-kimlik-987' };
  const cb = new URL(await c.toGoogle());
  await c.get(cb.toString());
  await c.post('/kayit/google', { username: 'gizli' });
  for (const p of ['/cevrimici', '/uyeler', '/uye/gizli', '/ara?q=gizli']) {
    const html = (await c.get(p)).body;
    assert.ok(!html.includes('gizli-kimlik-987') && !html.includes(cb.searchParams.get('code')), p);
  }
});

test('konular: içerik yalnızca üyelere açık, ziyaretçi giriş sayfasına yönlendirilir', async () => {
  const now = Date.now();
  const author = await userRow('kurucu');
  const cat = await db.one("SELECT id FROM forum.categories WHERE slug <> 'duyurular' LIMIT 1");
  const add = async (title, body, approved) => {
    const t = await db.one(`INSERT INTO forum.threads(category_id, user_id, title, created_at, last_post_at, last_post_user, approved)
      VALUES($1,$2,$3,$4,$4,$2,$5) RETURNING id`, [cat.id, author.id, title, now, approved]);
    const p = await db.one('INSERT INTO forum.posts(thread_id, user_id, body, created_at) VALUES($1,$2,$3,$4) RETURNING id', [t.id, author.id, body, now]);
    return { tid: t.id, pid: p.id };
  };
  const open = await add('Uyelere ozel baslik', 'cokgizliicerik burada', 1);
  const pending = await add('Bekleyen baslik', 'bekleyenicerik burada', 0);

  // Yayındaki, onay bekleyen ve olmayan konu ziyaretçiye aynı yanıtı verir
  const guest = new Client();
  for (const url of [`/konu/${open.tid}-uyelere-ozel-baslik?sayfa=1`, `/mesaj/${open.pid}`, `/konu/${pending.tid}`, `/mesaj/${pending.pid}`, '/konu/999999', '/mesaj/999999']) {
    const r = await guest.get(url);
    assert.equal(r.status, 302, url);
    assert.equal(r.location, '/giris?r=' + encodeURIComponent(url));
    assert.match((await guest.get(r.location)).body, /Konuları yalnızca üyeler görebilir/);
  }
  assert.doesNotMatch((await guest.get('/giris')).body, /Konuları yalnızca üyeler görebilir/);
  assert.equal((await db.one('SELECT views FROM forum.threads WHERE id = $1', [open.tid])).views, 0);

  // Başlıklar görünür; mesaj metni arama, profil ve listelerden sızmaz
  for (const url of ['/', '/yeni-mesajlar', '/ara?q=ozel+baslik', '/uye/kurucu']) {
    const { status, body } = await guest.get(url);
    assert.equal(status, 200, url);
    assert.ok(body.includes('Uyelere ozel baslik') && !body.includes('cokgizliicerik'), url);
  }
  assert.ok(!(await guest.get('/ara?q=cokgizliicerik')).body.includes('Uyelere ozel baslik'));
  assert.match((await guest.get('/uye/kurucu')).body, /Mesajları yalnızca üyeler görebilir/);

  // Üye, girişten sonra istediği konuya döner ve her şeyi görür
  const url = `/konu/${open.tid}-uyelere-ozel-baslik`;
  const member = new Client();
  assert.equal((await member.login('ayse_1', PW, url)).location, url);
  const page = await member.get(url);
  assert.equal(page.status, 200);
  assert.ok(page.body.includes('cokgizliicerik') && page.body.includes('name="mesaj"'));
  assert.equal(page.headers.get('cache-control'), 'private, no-store');
  assert.equal((await member.get(`/mesaj/${open.pid}`)).location, `${url}#m${open.pid}`);
  assert.ok((await member.get('/ara?q=cokgizliicerik')).body.includes('Uyelere ozel baslik'));
  assert.ok((await member.get('/uye/kurucu')).body.includes('cokgizliicerik'));
  assert.equal((await member.get(`/konu/${pending.tid}`)).status, 404);

  // Çıkış yapınca erişim kapanır
  await member.post('/cikis');
  assert.equal((await member.get(url)).status, 302);
});

// ---------- E-posta doğrulama ve şifre sıfırlama ----------
const MAIL_KEY = 'test-mail-key';
const mailOn = () => { process.env.RESEND_API_KEY = MAIL_KEY; };
const lastLink = () => {
  const u = new URL(/https?:\/\/\S+/.exec(fakeMail.sent.at(-1).text)[0]);
  return { origin: u.origin, path: u.pathname + u.search, token: u.searchParams.get('t') };
};
const registerMail = (c, username, email) => c.post('/kayit', { username, email, password: PW, password2: PW });
async function verified(username, email) {
  const c = new Client();
  assert.equal((await registerMail(c, username, email)).location, '/profil/eposta?durum=gonderildi');
  assert.equal((await c.get(lastLink().path)).location, '/profil/eposta?durum=dogrulandi');
  return c;
}
async function askReset(email) {
  const n = fakeMail.sent.length;
  const r = await new Client().post('/sifremi-unuttum', { email });
  assert.equal(r.status, 200);
  return { body: r.body, mails: fakeMail.sent.length - n };
}

test('sıfırlama: e-posta ayarlı değilse bağlantı açılır, kullanılamadığı yazar, e-posta istenmez', async () => {
  const c = new Client();
  assert.match((await c.get('/giris')).body, /href="\/sifremi-unuttum"/);
  const p = await c.get('/sifremi-unuttum');
  assert.equal(p.status, 200);
  assert.match(p.body, /şu an kullanılamıyor/);
  assert.doesNotMatch(p.body, /name="email"/);
  assert.equal((await c.post('/sifremi-unuttum', { email: 'a@ornek.com' })).status, 503);
  assert.doesNotMatch((await c.get('/kayit')).body, /name="email"/);
  await c.login('ayse_1');
  assert.equal((await c.get('/profil/eposta')).status, 404);
});

test('e-posta: kayıtta geçerli adres istenir, bağlantı açılmadan hesaba yazılmaz', async () => {
  mailOn();
  for (const bad of ['', 'yok', 'a@b', 'a@ornek.com, b@ornek.com', 'a@ornek.com\r\nBcc: x@y.com', 'a b@ornek.com']) {
    const r = await registerMail(new Client(), 'postali', bad);
    assert.equal(r.status, 400, bad);
    assert.match(r.body, /Geçerli bir e-posta/);
  }
  assert.equal(fakeMail.sent.length, 0);

  const c = new Client();
  assert.equal((await registerMail(c, 'postali', ' Postali@Ornek.COM ')).location, '/profil/eposta?durum=gonderildi');
  assert.deepEqual(fakeMail.sent[0].to, ['postali@ornek.com']);
  assert.equal(lastLink().origin, 'https://ytconsole.com'); // Host başlığından üretilmez
  assert.equal((await userRow('postali')).email, null);
  assert.equal((await askReset('postali@ornek.com')).mails, 0);

  const { path: link, token } = lastLink();
  const rows = await db.query('SELECT * FROM forum.email_tokens');
  assert.ok(rows.length && !JSON.stringify(rows).includes(token));

  // Başka üye doğrulayamaz; giriş yapmamış kişi girişten sonra devam eder
  const other = new Client();
  await other.login('ayse_1');
  assert.equal((await other.get(link)).status, 403);
  const guest = new Client();
  const asked = await guest.get(link);
  assert.equal(asked.status, 401);
  assert.match(asked.body, new RegExp(token));
  assert.equal((await guest.login('postali', PW, link)).location, link);
  assert.equal((await guest.get(link)).location, '/profil/eposta?durum=dogrulandi');
  assert.equal((await userRow('postali')).email, 'postali@ornek.com');
  assert.equal((await guest.get(link)).status, 400);
});

test('e-posta: gönderim başarısız olsa da kayıt tamamlanır', async (t) => {
  mailOn();
  t.mock.method(console, 'error', () => {});
  fakeMail.status = 500;
  const c = new Client();
  const r = await registerMail(c, 'postasiz', 'postasiz@ornek.com');
  assert.equal(r.location, '/profil/eposta?durum=hata');
  assert.match((await c.get(r.location)).body, /gönderilemedi/);
  assert.equal(await c.whoami(), 'postasiz');
});

test('e-posta: mevcut üye adresini yalnızca şifresiyle ekler, başkasının adresini alamaz', async () => {
  mailOn();
  await new Client().get('/profil/eposta').then((r) => assert.match(r.location, /^\/giris/));
  const c = new Client();
  await c.login('ayse_1');
  assert.match((await c.get('/profil/duzenle')).body, /href="\/profil\/eposta"/);
  const wrong = await c.post('/profil/eposta', { email: 'ayse@ornek.com', password: 'yanlis' });
  assert.equal(wrong.status, 400);
  assert.match(wrong.body, /Şifren hatalı/);
  assert.equal(fakeMail.sent.length, 0);

  await c.post('/profil/eposta', { email: 'postali@ornek.com', password: PW });
  assert.equal((await c.get(lastLink().path)).status, 409);
  assert.equal((await userRow('ayse_1')).email, null);

  await c.post('/profil/eposta', { email: 'ayse@ornek.com', password: PW });
  assert.equal((await c.get(lastLink().path)).location, '/profil/eposta?durum=dogrulandi');
  assert.equal((await userRow('ayse_1')).email, 'ayse@ornek.com');

  // Saatte en fazla 3 doğrulama e-postası
  await c.post('/profil/eposta', { email: 'ayse2@ornek.com', password: PW });
  assert.equal((await c.post('/profil/eposta', { email: 'ayse3@ornek.com', password: PW })).location, '/profil/eposta?durum=sinir');
  assert.equal(fakeMail.sent.length, 3);

  // Google hesabının şifresi yok: adres eklenemez
  const g = new Client();
  await g.google('kurucu');
  assert.match((await g.get('/profil/eposta')).body, /sıfırlanacak bir forum şifren yok/);
  assert.equal((await g.post('/profil/eposta', { email: 'g@ornek.com', password: '' })).status, 400);
});

test('sıfırlama: bağlantı şifreyi yeniler, eski şifre, oturumlar ve bağlantılar geçersiz olur', async () => {
  mailOn();
  const old = await verified('unutkan', 'unutkan@ornek.com');
  await askReset('unutkan@ornek.com');
  const first = lastLink();
  assert.equal((await askReset(' UNUTKAN@ornek.com ')).mails, 1);
  const { path: link, token } = lastLink();
  assert.ok(!JSON.stringify(await db.query('SELECT * FROM forum.email_tokens')).includes(token));

  const c = new Client();
  const p = await c.get(link);
  assert.equal(p.status, 200);
  assert.match(p.body, /unutkan/);
  assert.equal(p.headers.get('cache-control'), 'private, no-store');
  assert.equal(p.headers.get('referrer-policy'), 'same-origin');

  const save = (who, a, b = a, t = token) => who.post('/sifre-sifirla', { t, password: a, password2: b }, { Origin: base });
  assert.match((await save(c, '12345')).body, /en az 6 karakter/);
  assert.match((await save(c, 'yeni-sifre', 'baska-sifre')).body, /eşleşmiyor/);
  assert.equal((await c.post('/sifre-sifirla', { t: token, password: 'yeni-sifre', password2: 'yeni-sifre' }, { Origin: 'https://evil.com' })).status, 403);

  const done = await save(c, 'yeni-sifre');
  assert.equal(done.location, '/profil/duzenle?sifre=1');
  assert.match((await c.get(done.location)).body, /Şifren yenilendi/);
  assert.equal(await c.whoami(), 'unutkan');
  assert.equal(await old.whoami(), null);
  assert.equal((await new Client().login('unutkan')).status, 400);
  assert.equal((await new Client().login('unutkan', 'yeni-sifre')).status, 302);
  for (const t of [token, first.token]) assert.equal((await save(new Client(), 'saldirgan', 'saldirgan', t)).status, 400);
  assert.equal((await new Client().get(link)).status, 400);
});

test('sıfırlama: aynı bağlantıyla eşzamanlı iki istekten yalnızca biri başarılı olur', async () => {
  mailOn();
  await verified('cifte', 'cifte@ornek.com');
  await askReset('cifte@ornek.com');
  const { token } = lastLink();
  const rs = await Promise.all(['sifre-bir', 'sifre-iki'].map((p) => new Client().post('/sifre-sifirla', { t: token, password: p, password2: p })));
  assert.deepEqual(rs.map((r) => r.status).sort(), [302, 400]);
});

test('sıfırlama: süresi dolmuş, bozuk ya da başka türden bağlantı kabul edilmez', async () => {
  mailOn();
  const c = await verified('suresi', 'suresi@ornek.com');
  await askReset('suresi@ornek.com');
  const { token } = lastLink();
  assert.equal((await c.get('/eposta-dogrula?t=' + token)).status, 400);
  await db.query('UPDATE forum.email_tokens SET expires = $1', [Date.now() - 1]);
  for (const t of [token, '', 'x', '0'.repeat(64)]) {
    assert.equal((await new Client().get('/sifre-sifirla?t=' + t)).status, 400);
    assert.equal((await new Client().post('/sifre-sifirla', { t, password: 'yeni-sifre', password2: 'yeni-sifre' })).status, 400);
  }
  await c.post('/profil/eposta', { email: 'suresi2@ornek.com', password: PW });
  const verify = lastLink().token;
  assert.equal((await new Client().get('/sifre-sifirla?t=' + verify)).status, 400);
});

test('sıfırlama: adres değişince eski adrese gönderilen bağlantı geçersiz olur', async () => {
  mailOn();
  const c = await verified('tasinan', 'eski@ornek.com');
  await askReset('eski@ornek.com');
  const reset = lastLink().path;
  await c.post('/profil/eposta', { email: 'yeni@ornek.com', password: PW });
  await c.get(lastLink().path);
  assert.equal((await new Client().get(reset)).status, 400);
  assert.equal((await askReset('eski@ornek.com')).mails, 0);
});

test('sıfırlama: yanıt hesabın varlığını belli etmez, istekler sınırlıdır', async (t) => {
  mailOn();
  t.mock.method(console, 'error', () => {});
  await verified('sessiz', 'sessiz@ornek.com');
  const text = (html) => /<section class="card form-card auth">[\s\S]*?<\/section>/.exec(html)[0];
  const known = await askReset('sessiz@ornek.com');
  const unknown = await askReset('hicyok@ornek.com');
  assert.deepEqual([known.mails, unknown.mails], [1, 0]);
  assert.equal(text(known.body), text(unknown.body));
  fakeMail.status = 500;
  assert.equal(text((await askReset('sessiz@ornek.com')).body), text(unknown.body));
  fakeMail.status = 200;
  // Hesap başına saatte 3 (başarısız gönderim de sayılır)
  assert.equal((await askReset('sessiz@ornek.com')).mails, 1);
  const limited = await askReset('sessiz@ornek.com');
  assert.equal(limited.mails, 0);
  assert.equal(text(limited.body), text(unknown.body));

  const ip = '10.9.0.7';
  for (let i = 0; i < 5; i++) assert.equal((await new Client(ip).post('/sifremi-unuttum', { email: 'hicyok@ornek.com' })).status, 200);
  assert.equal((await new Client(ip).post('/sifremi-unuttum', { email: 'hicyok@ornek.com' })).status, 429);
  assert.equal((await new Client().post('/sifremi-unuttum')).status, 400);
});

test('gizlilik: e-posta adresi ve bağlantı anahtarları herkese açık sayfalarda görünmez', async () => {
  mailOn();
  const c = await verified('mahrem', 'mahrem-adres@ornek.com');
  const tokens = [lastLink().token];
  await new Client().get('/eposta-dogrula?t=' + tokens[0]);
  await askReset('mahrem-adres@ornek.com');
  tokens.push(lastLink().token);
  await new Client().get(lastLink().path);
  await c.get(lastLink().path);
  for (const p of ['/cevrimici', '/uyeler', '/uye/mahrem', '/ara?q=mahrem']) {
    const html = (await new Client().get(p)).body;
    assert.ok(!html.includes('mahrem-adres') && !tokens.some((t) => html.includes(t)), p);
  }
});

test('veritabanı: google_sub ve email sütunu olmayan eski tablo veri kaybetmeden yükseltilir', async () => {
  const { PGlite } = require('@electric-sql/pglite');
  const { execFileSync } = require('child_process');
  const dir = path.join(tmp, 'eski');
  const run = (code) => execFileSync(process.execPath, ['-e', code], { cwd: path.join(__dirname, '..'), env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
  run("require('./db').init().then(() => process.exit(0))");
  const old = new PGlite(dir);
  await old.exec("ALTER TABLE forum.users DROP COLUMN google_sub, DROP COLUMN email; DROP TABLE forum.email_tokens; INSERT INTO forum.users(username, pass, created_at) VALUES('eski_uye', 'x', 1);");
  await old.close();
  const out = run("const db = require('./db'); db.init().then(() => db.one(\"SELECT username, google_sub, email FROM forum.users WHERE username = 'eski_uye'\")).then((u) => { console.log(JSON.stringify(u)); process.exit(0); })");
  assert.deepEqual(JSON.parse(out), { username: 'eski_uye', google_sub: null, email: null });
});
