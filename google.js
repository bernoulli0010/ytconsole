'use strict';
// Google ile giriş: OAuth 2.0 / OpenID Connect (authorization code + PKCE).
// GOOGLE_CLIENT_ID ve GOOGLE_CLIENT_SECRET tanımlı değilse özellik kapalıdır.
// Yalnızca Google'ın değişmeyen hesap kimliği (sub) saklanır; Google'dan e-posta istenmez.
const crypto = require('crypto');

// Testler bu adresleri sahte bir sunucuya yönlendirir; ortam değişkeniyle değiştirilemez.
const endpoints = {
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
};
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const TTL_MS = 10 * 60 * 1000;

const clientId = () => (process.env.GOOGLE_CLIENT_ID || '').trim();
const clientSecret = () => (process.env.GOOGLE_CLIENT_SECRET || '').trim();
const enabled = () => !!(clientId() && clientSecret());
const random = () => crypto.randomBytes(32).toString('base64url');

// ---------- İmzalı, süreli çerez değeri ----------
// Sunucusuz ortamda (Vercel) bellek paylaşılmadığı için ara adımlar imzalı çerezde tutulur.
function sign(kind, body) {
  const key = crypto.createHash('sha256').update('ytconsole-google:' + clientSecret()).digest();
  return crypto.createHmac('sha256', key).update(kind + '.' + body).digest();
}
function seal(kind, data) {
  const body = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + TTL_MS })).toString('base64url');
  return body + '.' + sign(kind, body).toString('base64url');
}
function unseal(kind, value) {
  if (!enabled() || typeof value !== 'string') return null;
  const [body, mac, extra] = value.split('.');
  if (!body || !mac || extra !== undefined) return null;
  const got = Buffer.from(mac, 'base64url');
  const want = sign(kind, body);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

// ---------- OAuth akışı ----------
// extra: dönüşte lazım olacak bilgiler (yönlendirme adresi, bağlanacak kullanıcı)
function start(redirectUri, extra) {
  const flow = { ...extra, state: random(), nonce: random(), verifier: random(), redirectUri };
  const url = new URL(endpoints.auth);
  url.search = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: flow.analytics
      ? 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics-monetary.readonly'
      : 'openid profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return { url: url.toString(), cookie: seal('flow', flow) };
}

// Kodu kimlik belirtecine çevirir ve doğrular. Belirteç doğrudan Google'dan TLS ile
// alındığı için (OIDC Core 3.1.3.7) imza yerine TLS sunucu doğrulaması yeterlidir.
async function finish(flow, code) {
  const res = await fetch(endpoints.token, {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: clientId(),
      client_secret: clientSecret(),
      redirect_uri: flow.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: flow.verifier,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google belirteç hatası: ${res.status} ${json.error || ''}`.trim());

  if (flow.analytics) return { token: json.access_token };
  const part = String(json.id_token || '').split('.')[1] || '';
  const claims = JSON.parse(Buffer.from(part, 'base64url').toString('utf8') || 'null');
  if (!claims || !ISSUERS.includes(claims.iss)) throw new Error('Google kimliği: iss geçersiz');
  if (claims.aud !== clientId()) throw new Error('Google kimliği: aud geçersiz');
  if (!(claims.exp * 1000 > Date.now())) throw new Error('Google kimliği: süresi dolmuş');
  if (claims.nonce !== flow.nonce) throw new Error('Google kimliği: nonce geçersiz');
  if (typeof claims.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(claims.sub)) throw new Error('Google kimliği: sub geçersiz');
  return { sub: claims.sub, name: String(claims.given_name || claims.name || '') };
}

module.exports = { endpoints, enabled, seal, unseal, start, finish, TTL_MS };
