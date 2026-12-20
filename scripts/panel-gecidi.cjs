'use strict';

// Loopback backend for an HTTPS Funnel. Channel data stays on the desktop.
const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const { pipeline } = require('node:stream');
const { spawn } = require('node:child_process');
const fs = require('node:fs');

const archive = require('./panel-arsiv.cjs');
const [hostname, channel] = process.argv.slice(2);
if (!/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(hostname) || !/^[1-9]\d*$/.test(channel)) {
  throw new Error('Kullanım: node scripts/panel-gecidi.cjs <makine.ağ.ts.net> <kanal>');
}
const origin = 'https://' + hostname;
const site = 'https://www.ytconsole.com';
const login = id => site + '/kanallar/' + id + '/panel-giris?hedef=' + encodeURIComponent(origin);
const sessions = new Map();
const cookieName = '__Host-ytpanel';
const callback = `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Video Hattı</title>
<p id="status">Panel açılıyor…</p><script>
const ticket = location.hash.slice(1);
history.replaceState(null, '', location.pathname + location.search);
fetch(location.pathname + location.search, {method:'POST',headers:{'Content-Type':'text/plain'},body:ticket})
.then(async r => {
  if (!r.ok) throw Error();
  const data = await r.json();
  location.replace(data.path);
})
.catch(()=>document.getElementById('status').textContent='Giriş süresi doldu. Kanal sayfasından paneli yeniden aç.');
</script></html>`;

const server = require('express')();
server.disable('x-powered-by');
server.use(async (req, res) => {
  const stop = (status, msg) => { res.writeHead(status); res.end(msg); };
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (req.headers.host !== hostname) return stop(403);
  if (req.method !== 'GET' && req.method !== 'POST') return stop(405);
  if (req.method === 'POST' && req.headers.origin !== origin) return stop(403);
  const signin = /^\/_panel\/giris(?:\?kanal=([1-9]\d{0,9}))?$/.exec(req.url);
  if (signin) {
    const id = signin[1] || channel;
    if (req.method === 'GET') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(callback);
    }
    if (req.headers['content-length'] !== '64') return stop(400);
    try {
      let ticket = '';
      for await (const chunk of req) ticket += chunk.toString('ascii');
      if (!/^[a-f0-9]{64}$/.test(ticket)) return stop(403);
      const grant = await fetch(site + '/api/kanal/' + id + '/panel-giris', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket, origin }),
      });
      if (!grant.ok) return stop(403);
      const { expires, channel: info } = await grant.json();
      if (String(info?.id) !== id) return stop(403);
      if (!Number.isSafeInteger(expires) || expires <= Date.now()) return stop(403);
      const key = crypto.randomBytes(32).toString('hex');
      sessions.set(key, { expires, info });
      const path = '/kanal/' + id + '/';
      res.setHeader('Set-Cookie', cookieName + id + '=' + key + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + Math.floor((expires - Date.now()) / 1000));
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ path: signin[1] ? path : '/' }));
    } catch { return stop(503); }
  }
  const route = /^\/kanal\/([1-9]\d{0,9})\/(.*)$/.exec(req.url);
  const id = route ? route[1] : channel;
  const prefix = cookieName + id + '=';
  const cookie = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(prefix));
  const session = sessions.get(cookie?.slice(prefix.length));
  if (!(session?.expires > Date.now()) || String(session.info.id) !== id) {
    if (req.method === 'GET' && (req.url === '/' || route)) { res.setHeader('Location', login(id)); return stop(302); }
    return stop(401);
  }
  if (route) {
    if (id === channel && !route[2]) return res.redirect('/');
    const own = id === channel ? null : archive.studio(session.info);
    if (own && route[2] !== 'arsiv' && !/^(video|proje)\//.test(route[2])) {
      return forward(req, res, { port: own.port, path: '/' + route[2], channel: id, studio: own });
    }
    if (req.method === 'POST' && req.headers['x-video-panel'] !== '1') return stop(403);
    try {
      const page = route[2] === 'arsiv' ? '' : route[2];
      return await archive.serve(req, res, session.info, page, site, login(id));
    } catch (err) {
      if (res.headersSent) return res.destroy();
      if (err.status === 413) return stop(413, 'Dosya en fazla 512 MB olabilir.');
      if (err.status === 400 || err instanceof URIError) return stop(400, 'Geçersiz istek.');
      return stop(500, 'Kanal klasörü açılamadı.');
    }
  }
  // Fixed upstreams only. No proxying of client cookies, forwarded headers or arbitrary URLs.
  let port = 49318;
  let path = req.url;
  for (const candidate of [49317, 49319]) {
    const prefix = '/_panel/' + candidate + '/';
    if (path.startsWith(prefix)) { port = candidate; path = path.slice(prefix.length - 1); break; }
  }
  return forward(req, res, { port, path, channel });
});

// Studios that the gateway started itself, so a slow start is not spawned twice.
const starting = new Map();
function launch(own) {
  if (starting.get(own.port) > Date.now()) return;
  if (!fs.existsSync(own.code)) return;
  starting.set(own.port, Date.now() + 60000);
  fs.mkdirSync(path.join(own.dir, 'videolar'), { recursive: true });
  const child = spawn('python.exe', ['-B', own.code, own.dir, String(own.port)],
    { cwd: path.dirname(own.code), detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => starting.delete(own.port));
  child.unref();
}
const waiting = `<!doctype html><html lang="tr"><meta charset="utf-8"><meta http-equiv="refresh" content="4">
<title>Video Hattı</title><p style="font:16px system-ui;padding:24px">Kanalın üretim stüdyosu başlatılıyor… Sayfa birkaç saniye içinde kendiliğinden yenilenecek.</p></html>`;

function forward(req, res, { port, path: target, channel: id, studio: own }) {
  const stop = (status, msg) => { res.writeHead(status); res.end(msg); };
  if (!target.startsWith('/') || target.startsWith('//')) return stop(400);
  const headers = {};
  for (const name of ['range', 'content-length', 'content-type', 'x-hsy']) {
    if (req.headers[name] !== undefined) headers[name] = req.headers[name];
  }
  if (req.method === 'POST') headers.origin = 'http://127.0.0.1:' + (own ? port : 49318);
  if (own) headers['x-taban'] = '/kanal/' + id;
  const proxy = http.request({ hostname: '127.0.0.1', port, path: target, method: req.method, headers }, upstream => {
    res.statusCode = upstream.statusCode;
    const html = /^text\/html\b/i.test(upstream.headers['content-type'] || '');
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'content-disposition']) {
      if (upstream.headers[name] && !(html && name === 'content-length')) res.setHeader(name, upstream.headers[name]);
    }
    if (!html) { pipeline(upstream, res, () => {}); return; }
    upstream.setEncoding('utf8');
    let page = '';
    upstream.on('data', chunk => { page += chunk; });
    upstream.on('error', () => res.destroy());
    upstream.on('end', () => {
      if (target === '/') {
        page = page.replace('<button class="primary" id="create">',
          `<a href="/kanal/${id}/arsiv">Kanal arşivi</a><button class="primary" id="create">`);
      }
      if (!own) page = page.replace(/http:\/\/127\.0\.0\.1:(49317|49319)\b/g, '/_panel/$1');
      res.end(page);
    });
  });
  res.on('close', () => proxy.destroy());
  proxy.on('error', err => {
    if (res.headersSent || res.destroyed) return;
    if (own && err.code === 'ECONNREFUSED') {
      launch(own);
      if (req.method === 'GET') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return stop(503, waiting); }
      return stop(503, 'Stüdyo başlatılıyor. Birkaç saniye sonra tekrar dene.');
    }
    stop(502, 'Yerel panel çalışmıyor.');
  });
  req.pipe(proxy);
}
setInterval(() => { for (const [key, exp] of sessions) if (exp.expires <= Date.now()) sessions.delete(key); }, 60000).unref();
server.listen(49328, '127.0.0.1');
