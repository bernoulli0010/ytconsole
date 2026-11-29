'use strict';
// Testler için yerel, sahte Google OAuth sunucusu. PKCE, client_secret ve redirect_uri'yi gerçekten denetler.
const http = require('http');
const crypto = require('crypto');

async function startFakeGoogle({ clientId, clientSecret }) {
  const codes = new Map();
  const fake = {
    user: { sub: 'g-1', given_name: 'Test' }, // izin ekranında "seçilen" hesap
    claims: {},          // kimlik belirtecinde ezilecek alanlar
    deny: false,         // kullanıcı izin ekranında vazgeçti
    tokenResponse: null, // { status, body } verilirse belirteç adresi bunu döndürür
    tokenCalls: 0,
  };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/auth') {
      const p = Object.fromEntries(url.searchParams);
      const back = new URL(p.redirect_uri);
      back.searchParams.set('state', p.state);
      if (fake.deny) {
        back.searchParams.set('error', 'access_denied');
      } else {
        const code = crypto.randomBytes(8).toString('hex');
        codes.set(code, { ...p, user: fake.user });
        back.searchParams.set('code', code);
      }
      res.writeHead(302, { Location: back.toString() }).end();
      return;
    }
    let raw = '';
    for await (const chunk of req) raw += chunk;
    fake.tokenCalls++;
    const send = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(typeof body === 'string' ? body : JSON.stringify(body));
    if (fake.tokenResponse) return send(fake.tokenResponse.status, fake.tokenResponse.body);
    const b = Object.fromEntries(new URLSearchParams(raw));
    const g = codes.get(b.code);
    codes.delete(b.code); // kod tek kullanımlık
    const challenge = crypto.createHash('sha256').update(b.code_verifier || '').digest('base64url');
    if (!g || b.client_id !== clientId || b.client_secret !== clientSecret || b.grant_type !== 'authorization_code'
      || b.redirect_uri !== g.redirect_uri || g.code_challenge_method !== 'S256' || challenge !== g.code_challenge) {
      return send(400, { error: 'invalid_grant' });
    }
    const claims = { iss: 'https://accounts.google.com', aud: clientId, exp: Math.floor(Date.now() / 1000) + 3600, nonce: g.nonce, ...g.user, ...fake.claims };
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    return send(200, { access_token: 'x', id_token: `${enc({ alg: 'RS256' })}.${enc(claims)}.imza` });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  fake.endpoints = { auth: base + '/auth', token: base + '/token' };
  fake.close = () => { server.closeAllConnections(); server.close(); };
  return fake;
}

module.exports = { startFakeGoogle };
