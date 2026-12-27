'use strict';
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');
const h = require('./helpers');
const strategy = require('./strategy');
const google = require('./google');
const mail = require('./mail');
const thumb = require('./thumb');
const postgen = require('./postgen');
const stil = require('./stil');
const ofis = require('./ofis');
const reports = require('./ofis-rapor');
const fish = require('./fish');
const kanal = require('./kanal');
const kanalyt = require('./kanalyt');
const kanalProfile = require('./kanal-profile');
const trendler = require('./trendler');
const mcp = require('./mcp');

const PORT = Number(process.env.PORT) || 3000;
const ONLINE_WINDOW = 5 * 60 * 1000;          // son 5 dk içinde aktif olan = çevrimiçi
const SESSION_MS = 30 * 24 * 3600 * 1000;
const THREADS_PER_PAGE = 25;
const POSTS_PER_PAGE = 20;
const PENDING_LIMIT = 50;                      // onay sayfasında bir seferde gösterilen konu
const FLOOD_MS = 15 * 1000;
const HOUR = 3600 * 1000;
const RESET_MS = HOUR / 2;                     // şifre sıfırlama bağlantısının süresi
const VERIFY_MS = 24 * HOUR;                   // e-posta doğrulama bağlantısının süresi
const MAILS_PER_HOUR = 3;                      // üye ve adres başına, bağlantı türüne göre
// Vercel / Render gibi HTTPS proxy arkasında: gerçek IP'yi al, çerezleri Secure yap
const BEHIND_PROXY = !!(process.env.VERCEL || process.env.RENDER) || process.env.TRUST_PROXY === '1';
const SECURE_COOKIES = BEHIND_PROXY || process.env.NODE_ENV === 'production';

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', BEHIND_PROXY ? 1 : 'loopback');
app.disable('x-powered-by');
app.get('/healthz', (req, res) => {
  // Sadece bölge bilgisi (örn. eu-central-1); adres/şifre gösterilmez
  const m = /@aws-\d+-([a-z]+-[a-z]+-\d)\.pooler\.supabase\.com/.exec(process.env.DATABASE_URL || '');
  res.type('text').send(`ok fn=${process.env.VERCEL_REGION || '-'} db=${m ? m[1] : '-'}`);
});
// Claude.ai bağlayıcısı (MCP): ortak ara katmandan önce durur; çerez yerine kişisel anahtarla çalışır.
// 4 MB: kart_kapak_yukle aracı 2 MB'lık kapağı base64 olarak (~2,7 MB) gönderir; Vercel'in sınırı 4,5 MB.
app.post('/mcp', express.text({ type: () => true, limit: '4mb' }), mcp.handler);
// videoHatti: hatta gönderilen seslendirmenin bir parçası; imzalı ve 30 dakika geçerli bağlantıyla (kart_ses_baglantisi)
app.get('/hat/ses/:tid/:idx', async (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  try {
    await db.init();
    if (!await mcp.audioLinkOk(req.params.tid, req.params.idx, req.query.bitis, req.query.imza)) return res.status(403).json({ error: 'Bağlantının süresi dolmuş ya da geçersiz.' });
    const r = await db.one(`SELECT p.data FROM forum.yt_audio a JOIN forum.yt_audio_parts p ON p.task_id = a.task_id
      WHERE a.task_id = $1 AND a.complete AND p.idx = $2`, [Number(req.params.tid), Number(req.params.idx)]);
    if (!r) return res.status(404).json({ error: 'Ses bulunamadı.' });
    res.type('application/octet-stream').send(Buffer.from(r.data));
  } catch (err) {
    console.error('hat ses:', err && err.message);
    res.status(500).json({ error: 'Sunucu hatası.' });
  }
});
app.all('/mcp', (req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Yalnızca POST desteklenir.' } }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h', index: false }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

const { query: all, one } = db;
const T_COLS = `t.*, u.username AS author, lu.username AS last_user, c.name AS cat_name, c.slug AS cat_slug
  FROM forum.threads t JOIN forum.users u ON u.id = t.user_id LEFT JOIN forum.users lu ON lu.id = t.last_post_user
  JOIN forum.categories c ON c.id = t.category_id`;
// Üye sayaçları: onay bekleyen konular ve mesajları sayılmaz
const POST_COUNT = `(SELECT COUNT(*)::int FROM forum.posts x JOIN forum.threads xt ON xt.id = x.thread_id WHERE x.user_id = u.id AND xt.approved = 1)`;
const THREAD_COUNT = `(SELECT COUNT(*)::int FROM forum.threads x WHERE x.user_id = u.id AND x.approved = 1)`;

// Giriş yapabilen gerçek üye (sistem hesabının ne şifresi ne Google bağlantısı vardır)
const REAL_USER = '(pass IS NOT NULL OR google_sub IS NOT NULL)';

// ---------- Sorgular ----------
const q = {
  sessionUser: 'SELECT u.id, u.username, u.role FROM forum.sessions s JOIN forum.users u ON u.id = s.user_id WHERE s.token = $1 AND s.expires > $2',
  insSession: 'INSERT INTO forum.sessions(token, user_id, expires) VALUES($1,$2,$3)',
  delSession: 'DELETE FROM forum.sessions WHERE token = $1',
  userByName: 'SELECT * FROM forum.users WHERE lower(username) = lower($1)',
  userByGoogle: 'SELECT id FROM forum.users WHERE google_sub = $1',
  linkGoogle: 'UPDATE forum.users SET google_sub = $1 WHERE id = $2 AND google_sub IS NULL RETURNING id',
  realUserCount: `SELECT COUNT(*)::int AS c FROM forum.users WHERE ${REAL_USER}`,
  insUser: 'INSERT INTO forum.users(username, pass, google_sub, role, created_at, last_seen) VALUES($1,$2,$3,$4,$5,$5) RETURNING id',
  userSeen: 'UPDATE forum.users SET last_seen = $1 WHERE id = $2',
  updProfile: 'UPDATE forum.users SET bio = $1, channel = $2 WHERE id = $3',

  setEmail: 'UPDATE forum.users SET email = $1 WHERE id = $2',
  setPass: 'UPDATE forum.users SET pass = $1 WHERE id = $2',
  userByEmail: 'SELECT id, username FROM forum.users WHERE email = $1 AND pass IS NOT NULL',
  delUserSessions: 'DELETE FROM forum.sessions WHERE user_id = $1',
  recentTokens: 'SELECT COUNT(*)::int AS c FROM forum.email_tokens WHERE kind = $1 AND created_at > $2 AND (user_id = $3 OR email = $4)',
  insToken: 'INSERT INTO forum.email_tokens(hash, user_id, kind, email, created_at, expires) VALUES($1,$2,$3,$4,$5,$6)',
  tokenByHash: `SELECT k.user_id, u.username FROM forum.email_tokens k JOIN forum.users u ON u.id = k.user_id
    WHERE k.hash = $1 AND k.kind = $2 AND k.used = 0 AND k.expires > $3`,
  useToken: 'UPDATE forum.email_tokens SET used = 1 WHERE hash = $1 AND kind = $2 AND used = 0 AND expires > $3 RETURNING user_id, email',
  // Kullanılan satırlar silinmez: saatlik gönderim sınırı bunlara göre sayılır
  voidTokens: 'UPDATE forum.email_tokens SET used = 1 WHERE user_id = $1',

  upsertPresence: `INSERT INTO forum.presence(vkey, user_id, last_seen, location, url) VALUES($1,$2,$3,$4,$5)
    ON CONFLICT (vkey) DO UPDATE SET user_id = EXCLUDED.user_id, last_seen = EXCLUDED.last_seen, location = EXCLUDED.location, url = EXCLUDED.url`,
  touchPresence: 'UPDATE forum.presence SET last_seen = $1 WHERE vkey = $2 RETURNING vkey',
  delPresence: 'DELETE FROM forum.presence WHERE vkey = $1',
  onlineMembers: `SELECT u.id, u.username, u.role, p.location, p.url, p.last_seen FROM forum.presence p JOIN forum.users u ON u.id = p.user_id
    WHERE p.last_seen > $1 ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'mod' THEN 1 ELSE 2 END, lower(u.username)`,
  onlineGuests: 'SELECT COUNT(*)::int AS c FROM forum.presence WHERE user_id IS NULL AND last_seen > $1',
  onlineGuestList: 'SELECT location, url, last_seen FROM forum.presence WHERE user_id IS NULL AND last_seen > $1 ORDER BY last_seen DESC LIMIT 100',

  sections: 'SELECT * FROM forum.sections ORDER BY sort',
  allCategories: 'SELECT id, slug, name, icon FROM forum.categories ORDER BY section_id, sort',
  categoriesWithStats: `SELECT c.*,
      (SELECT COUNT(*)::int FROM forum.threads t WHERE t.category_id = c.id AND t.approved = 1) AS thread_count,
      (SELECT COUNT(*)::int FROM forum.posts p JOIN forum.threads t ON t.id = p.thread_id WHERE t.category_id = c.id AND t.approved = 1) AS post_count,
      lt.id AS last_id, lt.title AS last_title, lt.last_post_at AS last_at, lu.username AS last_user
    FROM forum.categories c
    LEFT JOIN forum.threads lt ON lt.id = (SELECT id FROM forum.threads WHERE category_id = c.id AND approved = 1 ORDER BY last_post_at DESC LIMIT 1)
    LEFT JOIN forum.users lu ON lu.id = lt.last_post_user
    ORDER BY c.section_id, c.sort`,
  categoryBySlug: 'SELECT * FROM forum.categories WHERE slug = $1',

  countThreadsInCat: 'SELECT COUNT(*)::int AS c FROM forum.threads WHERE category_id = $1 AND approved = 1',
  threadsInCat: `SELECT ${T_COLS} WHERE t.category_id = $1 AND t.approved = 1 ORDER BY t.pinned DESC, t.last_post_at DESC LIMIT $2 OFFSET $3`,
  latestThreads: `SELECT ${T_COLS} WHERE t.approved = 1 ORDER BY t.last_post_at DESC LIMIT $1 OFFSET $2`,
  countAllThreads: 'SELECT COUNT(*)::int AS c FROM forum.threads WHERE approved = 1',
  threadById: 'SELECT t.*, c.name AS cat_name, c.slug AS cat_slug, c.icon AS cat_icon FROM forum.threads t JOIN forum.categories c ON c.id = t.category_id WHERE t.id = $1',
  incViews: 'UPDATE forum.threads SET views = views + 1 WHERE id = $1',
  insThread: 'INSERT INTO forum.threads(category_id, user_id, title, created_at, last_post_at, last_post_user, approved) VALUES($1,$2,$3,$4,$4,$2,$5) RETURNING id',
  setPinned: 'UPDATE forum.threads SET pinned = $1 WHERE id = $2',
  setLocked: 'UPDATE forum.threads SET locked = $1 WHERE id = $2',
  setTitle: 'UPDATE forum.threads SET title = $1 WHERE id = $2',
  delThread: 'DELETE FROM forum.threads WHERE id = $1',
  countPending: 'SELECT COUNT(*)::int AS c FROM forum.threads WHERE approved = 0',
  countSessions: 'SELECT COUNT(*)::int AS c FROM forum.sessions WHERE expires > $1',
  pendingThreads: `SELECT (SELECT body FROM forum.posts WHERE thread_id = t.id ORDER BY id LIMIT 1) AS body, ${T_COLS}
    WHERE t.approved = 0 ORDER BY t.created_at, t.id LIMIT $1`,
  // "approved = 0" koşulu: eski kalmış bir sayfadan yayındaki konu etkilenmesin
  approveThread: 'UPDATE forum.threads SET approved = 1, created_at = $1, last_post_at = $1 WHERE id = $2 AND approved = 0 RETURNING id',
  publishPosts: 'UPDATE forum.posts SET created_at = $1, edited_at = NULL WHERE thread_id = $2',
  rejectThread: 'DELETE FROM forum.threads WHERE id = $1 AND approved = 0',
  recompute: `UPDATE forum.threads t SET
      reply_count = (SELECT COUNT(*) - 1 FROM forum.posts WHERE thread_id = t.id),
      last_post_at = COALESCE((SELECT MAX(created_at) FROM forum.posts WHERE thread_id = t.id), t.created_at),
      last_post_user = (SELECT user_id FROM forum.posts WHERE thread_id = t.id ORDER BY id DESC LIMIT 1)
    WHERE t.id = $1`,

  countPosts: 'SELECT COUNT(*)::int AS c FROM forum.posts WHERE thread_id = $1',
  postsInThread: `SELECT p.*, u.username, u.role, u.created_at AS joined, u.last_seen AS user_seen, u.channel,
      ${POST_COUNT} AS post_count,
      ${THREAD_COUNT} AS thread_count,
      (SELECT COUNT(*)::int FROM forum.likes l JOIN forum.posts x ON x.id = l.post_id WHERE x.user_id = u.id AND l.user_id <> u.id) AS likes_received,
      (SELECT COUNT(*)::int FROM forum.likes l WHERE l.post_id = p.id) AS like_count,
      (SELECT array_agg(z.username) FROM (SELECT lu.username FROM forum.likes l JOIN forum.users lu ON lu.id = l.user_id
         WHERE l.post_id = p.id ORDER BY lu.username LIMIT 3) z) AS likers,
      EXISTS(SELECT 1 FROM forum.likes l WHERE l.post_id = p.id AND l.user_id = $1) AS liked
    FROM forum.posts p JOIN forum.users u ON u.id = p.user_id WHERE p.thread_id = $2 ORDER BY p.id LIMIT $3 OFFSET $4`,
  postById: 'SELECT * FROM forum.posts WHERE id = $1',
  firstPostId: 'SELECT MIN(id) AS id FROM forum.posts WHERE thread_id = $1',
  postIndex: 'SELECT COUNT(*)::int AS c FROM forum.posts WHERE thread_id = $1 AND id <= $2',
  insPost: 'INSERT INTO forum.posts(thread_id, user_id, body, created_at) VALUES($1,$2,$3,$4) RETURNING id',
  updPost: 'UPDATE forum.posts SET body = $1, edited_at = $2 WHERE id = $3',
  delPost: 'DELETE FROM forum.posts WHERE id = $1',
  lastPostByUser: 'SELECT MAX(created_at) AS t FROM forum.posts WHERE user_id = $1',

  hasLike: 'SELECT 1 AS x FROM forum.likes WHERE post_id = $1 AND user_id = $2',
  insLike: 'INSERT INTO forum.likes(post_id, user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
  delLike: 'DELETE FROM forum.likes WHERE post_id = $1 AND user_id = $2',
  likeCount: 'SELECT COUNT(*)::int AS c FROM forum.likes WHERE post_id = $1',
  likers: 'SELECT u.username FROM forum.likes l JOIN forum.users u ON u.id = l.user_id WHERE l.post_id = $1 ORDER BY u.username LIMIT 3',
  topHelpers: `SELECT u.username, COUNT(*)::int AS likes FROM forum.likes l JOIN forum.posts p ON p.id = l.post_id JOIN forum.users u ON u.id = p.user_id
    WHERE l.user_id <> p.user_id GROUP BY u.id, u.username ORDER BY likes DESC LIMIT 5`,

  stats: `SELECT (SELECT COUNT(*)::int FROM forum.threads WHERE approved = 1) AS threads,
      (SELECT COUNT(*)::int FROM forum.posts p JOIN forum.threads t ON t.id = p.thread_id WHERE t.approved = 1) AS posts,
      (SELECT COUNT(*)::int FROM forum.users WHERE ${REAL_USER}) AS users,
      (SELECT username FROM forum.users WHERE ${REAL_USER} ORDER BY id DESC LIMIT 1) AS newest`,

  profile: `SELECT u.*, ${POST_COUNT} AS post_count,
      ${THREAD_COUNT} AS thread_count,
      (SELECT COUNT(*)::int FROM forum.likes l JOIN forum.posts p ON p.id = l.post_id WHERE p.user_id = u.id AND l.user_id <> u.id) AS like_count
    FROM forum.users u WHERE lower(u.username) = lower($1)`,
  userThreads: `SELECT ${T_COLS} WHERE t.user_id = $1 AND (t.approved = 1 OR $2::boolean) ORDER BY t.created_at DESC LIMIT 15`,
  userPosts: `SELECT p.id, p.body, p.created_at, t.id AS tid, t.title FROM forum.posts p JOIN forum.threads t ON t.id = p.thread_id
    WHERE p.user_id = $1 AND (t.approved = 1 OR $2::boolean) ORDER BY p.id DESC LIMIT 10`,
  members: `SELECT u.username, u.role, u.created_at, u.last_seen, ${POST_COUNT} AS post_count
    FROM forum.users u WHERE ${REAL_USER} OR u.role = 'admin' ORDER BY post_count DESC, u.id LIMIT 200`,

  // $2 = üye mi: ziyaretçinin araması mesaj metinlerine bakmaz, yalnızca başlıklara bakar
  search: `SELECT ${T_COLS}
    WHERE t.approved = 1 AND (t.title ILIKE $1 OR $2::boolean AND EXISTS(SELECT 1 FROM forum.posts p WHERE p.thread_id = t.id AND p.body ILIKE $1))
    ORDER BY t.last_post_at DESC LIMIT 50`,
  searchUsers: 'SELECT username, role FROM forum.users WHERE username ILIKE $1 LIMIT 10',

  cleanPresence: 'DELETE FROM forum.presence WHERE last_seen < $1',
  cleanSessions: 'DELETE FROM forum.sessions WHERE expires < $1',
  cleanTokens: 'DELETE FROM forum.email_tokens WHERE created_at < $1',
};

// ---------- Yardımcılar ----------
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* yoksay */ } }
  }
  return out;
}
function setCookie(res, name, val, maxAgeSec) {
  res.append('Set-Cookie', `${name}=${encodeURIComponent(val)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${SECURE_COOKIES ? '; Secure' : ''}`);
}
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt$${salt}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  if (!stored) return false;
  const [, salt, hex] = stored.split('$');
  const a = crypto.scryptSync(pw, salt, 64);
  const b = Buffer.from(hex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const isAdmin = (u) => !!u && u.role === 'admin';
const isMod = (u) => !!u && (u.role === 'admin' || u.role === 'mod');
// Onay bekleyen konuyu yalnızca konu sahibi ve yöneticiler görebilir
const canSeeThread = (t, u) => !!t.approved || isAdmin(u) || (!!u && u.id === t.user_id);
const toInt = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 && n < 2147483647 ? n : 0; };
const clampPage = (v, pages) => Math.min(Math.max(1, toInt(v) || 1), pages);
const safeRedirect = (r) => (typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') && !r.startsWith('/\\') ? r : '/');
const str = (v) => (typeof v === 'string' ? v : '');

// ---------- Çevrimiçi takibi ----------
async function track(req, label, url) {
  const now = Date.now();
  if (req.user) {
    await Promise.all([
      all(q.upsertPresence, ['u' + req.user.id, req.user.id, now, label, url]),
      all(q.delPresence, ['g' + req.vid]),
      all(q.userSeen, [now, req.user.id]),
    ]);
  } else {
    await all(q.upsertPresence, ['g' + req.vid, null, now, label, url]);
  }
}

let lastCleanup = 0;
async function onlineStats() {
  const now = Date.now();
  if (now - lastCleanup > 60 * 1000) {
    lastCleanup = now;
    await Promise.all([all(q.cleanPresence, [now - ONLINE_WINDOW * 2]), all(q.cleanSessions, [now]), all(q.cleanTokens, [now - 2 * VERIFY_MS])]);
  }
  const since = now - ONLINE_WINDOW;
  const [members, guestRow, recRaw] = await Promise.all([all(q.onlineMembers, [since]), one(q.onlineGuests, [since]), db.getMeta('record_online')]);
  const guests = guestRow.c;
  const total = members.length + guests;
  let record = null;
  try { record = JSON.parse(recRaw); } catch { /* yoksay */ }
  if (!record || total > record.count) {
    record = { count: total, at: now };
    await db.setMeta('record_online', JSON.stringify(record));
  }
  return { members, guests, total, record };
}
const isOnline = (lastSeen) => !!lastSeen && lastSeen > Date.now() - ONLINE_WINDOW;

async function page(req, res, view, data, label) {
  if (label) await track(req, label, req.originalUrl.slice(0, 300));
  const [online, pending] = await Promise.all([onlineStats(), isAdmin(req.user) ? one(q.countPending) : { c: 0 }]);
  res.render(view, { title: null, ...data, online, pendingCount: pending.c });
}
async function sidebarData() {
  const [stats, helpers, latest] = await Promise.all([one(q.stats), all(q.topHelpers), all(q.latestThreads, [6, 0])]);
  return { stats, helpers, latest };
}
function fail(req, res, status, message) {
  res.status(status);
  return page(req, res, 'message', { title: 'Hata', heading: status === 404 ? 'Sayfa bulunamadı' : 'Bir sorun oluştu', message }, null);
}
const notFound = (req, res) => fail(req, res, 404, 'Aradığın sayfa taşınmış ya da silinmiş olabilir.');

function requireUser(req, res, next) {
  if (req.user) return next();
  if (req.method === 'GET') return res.redirect('/giris?r=' + encodeURIComponent(req.originalUrl));
  return res.redirect('/giris');
}
function requireMod(req, res, next) {
  if (isMod(req.user)) return next();
  return fail(req, res, 403, 'Bu işlem için yetkin yok.');
}
// Yönetici olmayanlara sayfanın varlığını belli etmemek için 404 döner.
function requireAdmin(req, res, next) {
  if (isAdmin(req.user)) return next();
  return notFound(req, res);
}

// Basit deneme sınırlayıcı (giriş / kayıt) - sunucu örneği başına
const attempts = new Map();
function tooMany(key, max, windowMs) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => t > now - windowMs);
  list.push(now);
  attempts.set(key, list);
  if (attempts.size > 5000) attempts.clear();
  return list.length > max;
}

// ---------- Ortak ara katman ----------
app.use(async (req, res, next) => {
  await db.init();
  req.cookies = parseCookies(req);
  let vid = req.cookies.vid;
  if (!vid || !/^[a-f0-9]{32}$/.test(vid)) {
    vid = crypto.randomBytes(16).toString('hex');
    setCookie(res, 'vid', vid, 365 * 86400);
  }
  req.vid = vid;
  req.user = null;
  if (!/^[a-f0-9]{64}$/.test(req.cookies.sid || '')) delete req.cookies.sid;
  if (req.cookies.sid) req.user = (await one(q.sessionUser, [req.cookies.sid, Date.now()])) || null;

  if (req.method === 'POST' && req.headers.origin) {
    let ok = false;
    try { ok = new URL(req.headers.origin).host === req.headers.host; } catch { /* yoksay */ }
    if (!ok) return res.status(403).send('Geçersiz istek kaynağı');
  }

  res.locals.user = req.user;
  res.locals.isMod = isMod(req.user);
  res.locals.h = h;
  res.locals.isOnline = isOnline;
  res.locals.path = req.path;
  res.locals.searchQ = '';
  res.locals.googleOn = google.enabled();
  res.locals.mailOn = mail.enabled();
  res.locals.siteUrl = `${req.protocol}://${req.get('host')}`;
  next();
});

// ---------- Sayfalar ----------
app.get('/', async (req, res) => {
  const [cats, secs, side] = await Promise.all([all(q.categoriesWithStats), all(q.sections), sidebarData()]);
  const sections = secs.map((s) => ({ ...s, categories: cats.filter((c) => c.section_id === s.id) }));
  await page(req, res, 'index', { sections, ...side }, 'Ana sayfa');
});

app.get('/kategori/:slug', async (req, res) => {
  const cat = await one(q.categoryBySlug, [req.params.slug]);
  if (!cat) return notFound(req, res);
  const total = (await one(q.countThreadsInCat, [cat.id])).c;
  const pages = Math.max(1, Math.ceil(total / THREADS_PER_PAGE));
  const p = clampPage(req.query.sayfa, pages);
  const [threads, side] = await Promise.all([all(q.threadsInCat, [cat.id, THREADS_PER_PAGE, (p - 1) * THREADS_PER_PAGE]), sidebarData()]);
  await page(req, res, 'category', { title: cat.name, cat, threads, total, page: p, pages, base: `/kategori/${cat.slug}`, ...side }, `Kategori: ${cat.name}`);
});

app.get('/yeni-mesajlar', async (req, res) => {
  const total = (await one(q.countAllThreads)).c;
  const pages = Math.max(1, Math.ceil(total / THREADS_PER_PAGE));
  const p = clampPage(req.query.sayfa, pages);
  const [threads, side] = await Promise.all([all(q.latestThreads, [THREADS_PER_PAGE, (p - 1) * THREADS_PER_PAGE]), sidebarData()]);
  await page(req, res, 'latest', { title: 'Yeni Mesajlar', threads, page: p, pages, base: '/yeni-mesajlar', ...side }, 'Yeni mesajlara bakıyor');
});

// Konu içerikleri yalnızca üyelere açık: ziyaretçi, konu aranmadan önce giriş sayfasına yönlendirilir
app.get('/konu/:id', requireUser, async (req, res) => {
  const id = toInt(req.params.id);
  const t = id && await one(q.threadById, [id]);
  if (!t || !canSeeThread(t, req.user)) return notFound(req, res);
  const total = (await one(q.countPosts, [t.id])).c;
  const pages = Math.max(1, Math.ceil(total / POSTS_PER_PAGE));
  const p = clampPage(req.query.sayfa, pages);
  const [posts, first] = await Promise.all([
    all(q.postsInThread, [req.user.id, t.id, POSTS_PER_PAGE, (p - 1) * POSTS_PER_PAGE]),
    one(q.firstPostId, [t.id]),
    t.approved ? all(q.incViews, [t.id]) : null,
  ]);
  if (t.approved) t.views += 1;
  res.set('Cache-Control', 'private, no-store');
  // Onaysız konunun başlığı herkese açık çevrimiçi listesinde görünmemeli: konum etiketi verilmez
  await page(req, res, 'thread', { title: t.title, t, posts, firstPostId: first.id, page: p, pages, base: h.threadUrl(t), offset: (p - 1) * POSTS_PER_PAGE }, t.approved ? `Konu: ${t.title}` : null);
});

app.get('/mesaj/:id', requireUser, async (req, res) => {
  const id = toInt(req.params.id);
  const post = id && await one(q.postById, [id]);
  if (!post) return notFound(req, res);
  const [t, idx] = await Promise.all([one(q.threadById, [post.thread_id]), one(q.postIndex, [post.thread_id, post.id])]);
  if (!t || !canSeeThread(t, req.user)) return notFound(req, res);
  const p = Math.ceil(idx.c / POSTS_PER_PAGE);
  res.redirect(`${h.threadUrl(t)}${p > 1 ? '?sayfa=' + p : ''}#m${post.id}`);
});

// ---------- Konu / mesaj yazma ----------
function validatePost(body) {
  const b = str(body).trim();
  if (b.length < 2) return 'Mesaj çok kısa.';
  if (b.length > 10000) return 'Mesaj en fazla 10.000 karakter olabilir.';
  return null;
}
async function floodCheck(user) {
  if (isMod(user)) return null;
  const last = (await one(q.lastPostByUser, [user.id])).t;
  if (last && Date.now() - last < FLOOD_MS) return `Çok hızlı yazıyorsun. ${Math.ceil((FLOOD_MS - (Date.now() - last)) / 1000)} sn sonra tekrar dene.`;
  return null;
}
async function loadPostForEdit(req, res) {
  const id = toInt(req.params.id);
  const post = id && await one(q.postById, [id]);
  if (!post) { await notFound(req, res); return null; }
  const [t, first] = await Promise.all([one(q.threadById, [post.thread_id]), one(q.firstPostId, [post.thread_id])]);
  if (!t || !canSeeThread(t, req.user)) { await notFound(req, res); return null; }
  if (post.user_id !== req.user.id && !isMod(req.user)) { await fail(req, res, 403, 'Bu mesaj üzerinde işlem yapamazsın.'); return null; }
  return { post, t, isFirst: first.id === post.id };
}

app.get('/yeni-konu', requireUser, async (req, res) => {
  await page(req, res, 'new-thread', { title: 'Yeni konu', categories: await all(q.allCategories), form: { kategori: str(req.query.kategori) }, error: null }, 'Yeni konu açıyor');
});

app.post('/yeni-konu', requireUser, async (req, res) => {
  const form = { kategori: str(req.body.kategori), baslik: str(req.body.baslik).trim().replace(/\s+/g, ' '), mesaj: str(req.body.mesaj) };
  const cat = await one(q.categoryBySlug, [form.kategori]);
  let error = null;
  if (!cat) error = 'Bir kategori seç.';
  else if (cat.slug === 'duyurular' && !isMod(req.user)) error = 'Duyurular kategorisine sadece yöneticiler konu açabilir.';
  else if (form.baslik.length < 5 || form.baslik.length > 120) error = 'Başlık 5 ile 120 karakter arasında olmalı.';
  else error = validatePost(form.mesaj) || await floodCheck(req.user);
  if (error) {
    res.status(400);
    return page(req, res, 'new-thread', { title: 'Yeni konu', categories: await all(q.allCategories), form, error }, 'Yeni konu açıyor');
  }
  const now = Date.now();
  // Üyelerin konuları yönetici onayına düşer; yönetici ve moderatörlerinki doğrudan yayınlanır
  const approved = isMod(req.user) ? 1 : 0;
  const tid = await db.tx(async (c) => {
    const [{ id }] = await c.query(q.insThread, [cat.id, req.user.id, form.baslik, now, approved]);
    await c.query(q.insPost, [id, req.user.id, form.mesaj.trim(), now]);
    return id;
  });
  res.redirect(h.threadUrl({ id: tid, title: form.baslik }));
});

app.post('/konu/:id/cevap', requireUser, async (req, res) => {
  const id = toInt(req.params.id);
  const t = id && await one(q.threadById, [id]);
  if (!t || !canSeeThread(t, req.user)) return notFound(req, res);
  if (!t.approved) return fail(req, res, 403, 'Bu konu onay bekliyor. Yayınlanmadan cevap yazılamaz.');
  if (t.locked && !isMod(req.user)) return fail(req, res, 403, 'Bu konu kilitli, cevap yazılamaz.');
  const error = validatePost(req.body.mesaj) || await floodCheck(req.user);
  if (error) return fail(req, res, 400, error);
  const pid = await db.tx(async (c) => {
    const [{ id: newId }] = await c.query(q.insPost, [t.id, req.user.id, str(req.body.mesaj).trim(), Date.now()]);
    await c.query(q.recompute, [t.id]);
    return newId;
  });
  res.redirect('/mesaj/' + pid);
});

app.get('/mesaj/:id/duzenle', requireUser, async (req, res) => {
  const x = await loadPostForEdit(req, res);
  if (!x) return;
  await page(req, res, 'edit-post', { title: 'Mesajı düzenle', ...x, form: { baslik: x.t.title, mesaj: x.post.body }, error: null }, 'Mesaj düzenliyor');
});

app.post('/mesaj/:id/duzenle', requireUser, async (req, res) => {
  const x = await loadPostForEdit(req, res);
  if (!x) return;
  const form = { baslik: str(req.body.baslik).trim().replace(/\s+/g, ' '), mesaj: str(req.body.mesaj) };
  let error = validatePost(form.mesaj);
  if (!error && x.isFirst && (form.baslik.length < 5 || form.baslik.length > 120)) error = 'Başlık 5 ile 120 karakter arasında olmalı.';
  if (error) {
    res.status(400);
    return page(req, res, 'edit-post', { title: 'Mesajı düzenle', ...x, form, error }, 'Mesaj düzenliyor');
  }
  await db.tx(async (c) => {
    await c.query(q.updPost, [form.mesaj.trim(), Date.now(), x.post.id]);
    if (x.isFirst) await c.query(q.setTitle, [form.baslik, x.t.id]);
  });
  res.redirect('/mesaj/' + x.post.id);
});

app.post('/mesaj/:id/sil', requireUser, async (req, res) => {
  const x = await loadPostForEdit(req, res);
  if (!x) return;
  if (x.isFirst) {
    if (x.t.reply_count > 0 && !isMod(req.user)) return fail(req, res, 400, 'Cevap almış bir konunun ilk mesajını silemezsin. Bir yöneticiye bildir.');
    await all(q.delThread, [x.t.id]);
    return res.redirect('/kategori/' + x.t.cat_slug);
  }
  await db.tx(async (c) => { await c.query(q.delPost, [x.post.id]); await c.query(q.recompute, [x.t.id]); });
  res.redirect(h.threadUrl(x.t));
});

// Moderasyon
async function modThread(req, res, fn) {
  const id = toInt(req.params.id);
  const t = id && await one(q.threadById, [id]);
  if (!t || !canSeeThread(t, req.user)) return notFound(req, res);
  return fn(t);
}
app.post('/konu/:id/sabitle', requireUser, requireMod, (req, res) => modThread(req, res, async (t) => {
  await all(q.setPinned, [t.pinned ? 0 : 1, t.id]);
  res.redirect(h.threadUrl(t));
}));
app.post('/konu/:id/kilitle', requireUser, requireMod, (req, res) => modThread(req, res, async (t) => {
  await all(q.setLocked, [t.locked ? 0 : 1, t.id]);
  res.redirect(h.threadUrl(t));
}));
app.post('/konu/:id/sil', requireUser, requireMod, (req, res) => modThread(req, res, async (t) => {
  await all(q.delThread, [t.id]);
  res.redirect('/kategori/' + t.cat_slug);
}));

// Konu onayı (yalnızca yönetici)
app.get('/onay', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  await page(req, res, 'approvals', { title: 'Onay bekleyen konular', threads: await all(q.pendingThreads, [PENDING_LIMIT]) }, null);
});
app.post('/konu/:id/onayla', requireAdmin, (req, res) => modThread(req, res, async (t) => {
  const now = Date.now();
  // Konu onaylandığı anda yayınlanmış sayılır, böylece listelerde yeni konu olarak üstte çıkar
  await db.tx(async (c) => {
    const done = await c.query(q.approveThread, [now, t.id]);
    if (done.length) await c.query(q.publishPosts, [now, t.id]);
  });
  res.redirect(str(req.body && req.body.r) === 'onay' ? '/onay' : h.threadUrl(t));
}));
app.post('/konu/:id/reddet', requireAdmin, async (req, res) => {
  await all(q.rejectThread, [toInt(req.params.id)]);
  res.redirect('/onay');
});

// ---------- API ----------
app.post('/api/mesaj/:id/begen', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Faydalı vermek için giriş yapmalısın.' });
  const id = toInt(req.params.id);
  const post = id && await one(q.postById, [id]);
  const t = post && await one(q.threadById, [post.thread_id]);
  if (!t || !t.approved) return res.status(404).json({ error: 'Mesaj bulunamadı.' });
  if (post.user_id === req.user.id) return res.status(400).json({ error: 'Kendi mesajını faydalı olarak işaretleyemezsin.' });
  const had = !!(await one(q.hasLike, [post.id, req.user.id]));
  await all(had ? q.delLike : q.insLike, [post.id, req.user.id]);
  const [cnt, likers] = await Promise.all([one(q.likeCount, [post.id]), all(q.likers, [post.id])]);
  res.json({ liked: !had, count: cnt.c, text: h.likersText(likers.map((x) => x.username), cnt.c) });
});

app.post('/api/heartbeat', async (req, res) => {
  const now = Date.now();
  const key = req.user ? 'u' + req.user.id : 'g' + req.vid;
  const touched = await all(q.touchPresence, [now, key]);
  if (!touched.length) await track(req, 'Forumda geziniyor', '/');
  else if (req.user) await all(q.userSeen, [now, req.user.id]);
  const o = await onlineStats();
  res.set('Cache-Control', 'no-store').json({
    total: o.total, guests: o.guests,
    members: o.members.slice(0, 40).map((m) => ({ u: m.username, r: m.role })),
    memberCount: o.members.length,
  });
});

// ---------- İçerik stratejisi (yalnızca yönetici) ----------
// Konum etiketi verilmez: sayfa, herkese açık çevrimiçi listesinde görünmemeli.
app.get(['/strateji', '/strateji/:slug'], requireAdmin, async (req, res) => {
  const slug = req.params.slug;
  const node = slug ? strategy.nodes.find((n) => n.slug === slug) : null;
  if (slug && !node) return notFound(req, res);
  res.set('Cache-Control', 'private, no-store');
  await page(req, res, 'strategy', { title: node ? `${node.name} · İçerik Stratejisi` : 'İçerik Stratejisi', s: strategy, node }, null);
});

// ---------- Thumbnail analizi (yalnızca yönetici) ----------
// Konum etiketi verilmez: sayfa, herkese açık çevrimiçi listesinde görünmemeli.
app.get('/thumbnail-analiz', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  await page(req, res, 'thumb', { title: 'Thumbnail Analizi', aiOn: thumb.enabled(), ytOn: thumb.youtubeOn() }, null);
});

// Yönetici olmayanlar için API de 404 döner
function thumbApi(req, res, next) {
  if (isAdmin(req.user)) { res.set('Cache-Control', 'private, no-store'); return next(); }
  return res.status(404).json({ error: 'Bulunamadı' });
}
const thumbFail = (res, err) => {
  console.error('thumb:', err && err.message);
  if (err instanceof thumb.ThumbError) return res.status(422).json({ error: err.message });
  const status = err && err.status;
  if (status === 429) return res.status(429).json({ error: 'Servis şu an yoğun. Biraz bekleyip tekrar dene.' });
  if (status === 401 || status === 403) return res.status(502).json({ error: 'API anahtarı geçersiz ya da yetkisiz. Ortam değişkenlerini kontrol et.' });
  if (status === 400) return res.status(422).json({ error: 'Görsel okunamadı. JPG ya da PNG bir görselle tekrar dene.' });
  return res.status(502).json({ error: 'Servise ulaşılamadı. Biraz sonra tekrar dene.' });
};
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

app.post('/api/thumbnail/video', thumbApi, express.json({ limit: '10kb' }), async (req, res) => {
  const url = str(req.body && req.body.url).slice(0, 300);
  if (!thumb.videoId(url)) return res.status(400).json({ error: 'Geçerli bir YouTube video adresi gir.' });
  if (tooMany('thv' + req.user.id, 40, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla deneme yaptın. Biraz bekle.' });
  try {
    const video = await thumb.videoInfo(url);
    if (!video) return res.status(404).json({ error: 'Video bulunamadı ya da gizli.' });
    res.json({ video });
  } catch (err) { thumbFail(res, err); }
});

app.get('/api/thumbnail/ara', thumbApi, async (req, res) => {
  const qs = str(req.query.q).trim().slice(0, 100);
  if (!thumb.youtubeOn()) return res.status(503).json({ error: 'Arama için YOUTUBE_API_KEY tanımlı değil.' });
  if (qs.length < 2) return res.json({ videos: [] });
  if (tooMany('ths' + req.user.id, 30, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla arama yaptın. Biraz bekle.' });
  try { res.json({ videos: await thumb.search(qs) }); } catch (err) { thumbFail(res, err); }
});

app.post('/api/thumbnail/analiz', thumbApi, express.json({ limit: '4mb' }), async (req, res) => {
  if (!thumb.enabled()) return res.status(503).json({ error: 'Analiz için ANTHROPIC_API_KEY tanımlı değil.' });
  const b = req.body || {};
  const o = { title: str(b.title).trim().slice(0, 200), description: str(b.description).trim().slice(0, 2000) };
  const vid = thumb.videoId(str(b.videoId));
  if (vid) {
    o.image = { url: str(b.thumb).startsWith(`https://i.ytimg.com/vi/${vid}/`) ? str(b.thumb) : `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` };
  } else {
    const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(str(b.image));
    if (!m || !IMAGE_TYPES.includes(m[1])) return res.status(400).json({ error: 'Önce bir thumbnail görseli yükle.' });
    if (m[2].length > 4 * 1024 * 1024) return res.status(413).json({ error: 'Görsel çok büyük. Daha küçük bir görsel dene.' });
    o.image = { mediaType: m[1], data: m[2] };
  }
  if (tooMany('tha' + req.user.id, 15, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla analiz yaptın. Biraz bekle.' });
  try { res.json({ result: await thumb.analyze(o) }); } catch (err) { thumbFail(res, err); }
});

// Anahtarsız yol: claude.ai'ye yapıştırılacak komutu hazırlar, gelen cevabı sonuca çevirir
app.post('/api/thumbnail/komut', thumbApi, express.json({ limit: '10kb' }), (req, res) => {
  const b = req.body || {};
  res.json({ prompt: thumb.chatPrompt({ title: str(b.title).trim().slice(0, 200), description: str(b.description).trim().slice(0, 2000) }) });
});
app.post('/api/thumbnail/cevap', thumbApi, express.json({ limit: '100kb' }), (req, res) => {
  try { res.json({ result: thumb.parseChat(str(req.body && req.body.text).slice(0, 60000)) }); } catch (err) { thumbFail(res, err); }
});
// YouTube görselini panoya kopyalayabilmek için aynı adresten verir (tarayıcı başka siteden kopyalamaya izin vermez)
app.get('/api/thumbnail/gorsel', thumbApi, async (req, res) => {
  const id = thumb.videoId(str(req.query.id));
  const size = req.query.s === 'maxresdefault' ? 'maxresdefault' : 'hqdefault';
  if (!id) return res.status(400).json({ error: 'Geçersiz video.' });
  try {
    const r = await fetch(`https://i.ytimg.com/vi/${id}/${size}.jpg`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return res.status(404).json({ error: 'Görsel bulunamadı.' });
    res.set('Content-Type', 'image/jpeg');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (err) { thumbFail(res, err); }
});

// ---------- Video stil çıkarıcı (yalnızca yönetici) ----------
// YouTube storyboard karelerinden görsel dil ve kurgu çözümlenir, sonuç SKILL.md olarak verilir.
// Konum etiketi verilmez: sayfa, herkese açık çevrimiçi listesinde görünmemeli.
app.get('/video-stil', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  await page(req, res, 'stil', { title: 'Video Stil Çıkarıcı', aiOn: stil.enabled() }, null);
});
const stilFail = (res, err) => {
  console.error('stil:', err && err.message);
  if (err instanceof stil.StilError) return res.status(422).json({ error: err.message });
  const status = err && err.status;
  if (status === 429) return res.status(429).json({ error: 'Servis şu an yoğun. Biraz bekleyip tekrar dene.' });
  if (status === 401 || status === 403) return res.status(502).json({ error: 'API anahtarı geçersiz ya da yetkisiz. Ortam değişkenlerini kontrol et.' });
  if (status === 400) return res.status(422).json({ error: 'Kare tabloları okunamadı. Tekrar dene.' });
  return res.status(502).json({ error: 'Servise ulaşılamadı. Biraz sonra tekrar dene.' });
};
// Ortak girdi: video bilgisi, ölçümler, tablo sayısı ve isteğe bağlı konuşma metni
function stilInput(b) {
  const v = (b && b.video) || {};
  return {
    video: {
      id: thumb.videoId(str(v.id)) || '', title: str(v.title).trim().slice(0, 200), channel: str(v.channel).trim().slice(0, 100),
      duration: Math.max(0, Math.min(86400, Number(v.duration) || 0)), description: str(v.description).trim().slice(0, 1500),
      keywords: (Array.isArray(v.keywords) ? v.keywords : []).slice(0, 15).map((k) => str(k).slice(0, 40)).filter(Boolean),
    },
    metrics: stil.cleanMetrics(b && b.metrics),
    sheets: Math.max(1, Math.min(4, Number(b && b.sheets) || 1)),
    transcript: str(b && b.transcript).trim().slice(0, 20000),
  };
}

app.post('/api/stil/video', thumbApi, express.json({ limit: '10kb' }), async (req, res) => {
  const url = str(req.body && req.body.url).slice(0, 300);
  if (!thumb.videoId(url)) return res.status(400).json({ error: 'Geçerli bir YouTube video adresi gir.' });
  if (tooMany('stv' + req.user.id, 30, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla deneme yaptın. Biraz bekle.' });
  try { res.json(await stil.storyboard(url)); } catch (err) { stilFail(res, err); }
});
// Yer imi düğmesiyle YouTube sekmesinden gelen storyboard tanımı (sunucu YouTube'a istek atmaz)
app.post('/api/stil/tanim', thumbApi, express.json({ limit: '10kb' }), (req, res) => {
  const b = req.body || {};
  try {
    res.json(stil.fromSpec({ spec: str(b.spec), id: str(b.id), title: str(b.title), author: str(b.author), length: b.length }));
  } catch (err) { stilFail(res, err); }
});
// Storyboard görsellerini aynı adresten verir: tarayıcı başka siteden gelen görselin piksellerini okuyamaz
app.get('/api/stil/kare', thumbApi, async (req, res) => {
  const u = str(req.query.u);
  if (!stil.sheetOk(u)) return res.status(400).json({ error: 'Geçersiz kare adresi.' });
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return res.status(404).json({ error: 'Kare bulunamadı.' });
    const type = r.headers.get('content-type') || '';
    res.set('Content-Type', /^image\/(jpeg|webp|png)$/.test(type) ? type : 'image/jpeg');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (err) { stilFail(res, err); }
});
app.post('/api/stil/analiz', thumbApi, express.json({ limit: '8mb' }), async (req, res) => {
  if (!stil.enabled()) return res.status(503).json({ error: 'Doğrudan çözümleme için ANTHROPIC_API_KEY tanımlı değil.' });
  const b = req.body || {};
  const images = [];
  for (const im of (Array.isArray(b.images) ? b.images : []).slice(0, 4)) {
    const m = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(str(im));
    if (!m || m[2].length > 3 * 1024 * 1024) return res.status(400).json({ error: 'Kare tabloları okunamadı. Videoyu yeniden getir.' });
    images.push({ mediaType: m[1], data: m[2] });
  }
  if (!images.length) return res.status(400).json({ error: 'Önce bir video getir.' });
  if (tooMany('sta' + req.user.id, 10, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla çözümleme yaptın. Biraz bekle.' });
  const o = { ...stilInput(b), images };
  try {
    const result = await stil.analyze(o);
    res.json({ result, skill: stil.skillMd(result, o.video, o.metrics, { refs: true }) });
  } catch (err) { stilFail(res, err); }
});
app.post('/api/stil/komut', thumbApi, express.json({ limit: '40kb' }), (req, res) => {
  res.json({ prompt: stil.chatPrompt(stilInput(req.body)) });
});
app.post('/api/stil/cevap', thumbApi, express.json({ limit: '200kb' }), (req, res) => {
  const b = req.body || {};
  const o = stilInput(b);
  try {
    const result = stil.parseChat(str(b.text).slice(0, 100000));
    res.json({ result, skill: stil.skillMd(result, o.video, o.metrics, { refs: true }) });
  } catch (err) { stilFail(res, err); }
});

// ---------- Ajan ofisi (yalnızca yönetici) ----------
// Forumun her parçası bir ofis çalışanı olarak gösterilir. Sunucuya eklenen yeni
// adresler kendiliğinden yeni çalışan olur; pano /api/ofis ile canlı tazelenir. Konum etiketi verilmez.
async function ofisData() {
  const [st, pending, sessions, online, kc, hats] = await Promise.all([one(q.stats), one(q.countPending), one(q.countSessions, [Date.now()]), onlineStats(), one(kq.counts), all(kq.officeHats)]);
  const stats = { users: st.users, threads: st.threads, posts: st.posts, pending: pending.c, sessions: sessions.c, online: online.total, ...kc, ytTasks: kc.tasks, pipeline: 0, questions: 0, errors: 0 };
  for (const row of hats) {
    let state;
    try { state = JSON.parse(row.hatti); } catch { stats.errors++; continue; }
    const h = kanal.cleanHat(state);
    if (h.durum === 'hata') stats.errors++;
    if (h.durum === 'soru' && h.soru && !h.cevap) stats.questions++;
    if (h.istek) stats.pipeline++;
  }
  const flags = { google: google.enabled(), mail: mail.enabled(), youtube: thumb.youtubeOn(), fish: fish.enabled() };
  return { stats, flags };
}
app.get('/api/ofis/rapor', adminApi, async (req, res) => {
  const rows = await all('SELECT agent, request, report, created_at FROM forum.office_reports WHERE user_id = $1 ORDER BY id DESC LIMIT 10', [req.user.id]);
  res.json(rows);
});
app.post('/api/ofis/rapor', adminApi, express.json({ limit: '4kb' }), async (req, res) => {
  const request = typeof req.body?.request === 'string' ? req.body.request.trim() : '';
  const staff = ofis.staff(app);
  const agent = req.body?.agent ? staff.find((a) => a.id === req.body.agent) : reports.choose(staff, request);
  if (!agent || !request || request.length > 300) return res.status(400).json({ error: 'Ajanı ve rapor isteğini kontrol et.' });
  const { flags, stats } = await ofisData();
  const report = await reports.build(agent, staff, flags, stats, all);
  const row = await one(`INSERT INTO forum.office_reports(user_id, created_at, agent, request, report)
    VALUES ($1, $2, $3, $4, $5) RETURNING agent, request, report, created_at`, [req.user.id, Date.now(), agent.name, request, report]);
  res.json(row);
});

app.get('/ofis', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const { stats, flags } = await ofisData();
  const snap = ofis.snapshot(app, flags, stats);
  await page(req, res, 'ofis', { title: 'Ajan Ofisi', rooms: ofis.roster(app, flags, stats), flow: ofis.FLOW, videoFlow: ofis.VIDEO_FLOW, agents: ofis.staff(app), stats: snap.stats, rev: snap.rev }, null);
});
app.get('/api/ofis', adminApi, async (req, res) => {
  const { stats, flags } = await ofisData();
  res.set('Cache-Control', 'private, no-store');
  res.json(ofis.snapshot(app, flags, stats));
});

// ---------- Canlı dublaj (deneme aşamasında: yalnızca yönetici) ----------
// Her şey kullanıcının tarayıcısında çalışır; sunucu yalnızca sayfayı verir.
// Konum etiketi verilmez: sayfa, herkese açık çevrimiçi listesinde görünmemeli.
app.get('/dublaj', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  await page(req, res, 'dub', { title: 'Canlı Dublaj' }, null);
});

// ---------- İçecek simülasyonu (yalnızca yönetici) ----------
// Sahne, ses ve video tarayıcıda üretilir. Dosyaları public yerine views/icecek içinde durur ki yöneticiden başkası indiremesin.
// Konum etiketi verilmez: sayfa, herkese açık çevrimiçi listesinde görünmemeli.
app.get('/icecek-simulasyonu', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  await page(req, res, 'icecek', { title: 'İçecek Simülasyonu' }, null);
});
const ICECEK_DOSYA = new Set(['etiketler.webp', 'ayarlar.mjs', 'arayuz.mjs', 'sahne.mjs', 'ses.mjs', 'video.mjs', 'zaman.mjs', 'stil.css']);
app.get('/icecek-simulasyonu/dosya/:ad', requireAdmin, (req, res) => {
  if (!ICECEK_DOSYA.has(req.params.ad)) return notFound(req, res);
  res.set('Cache-Control', 'private, no-cache');
  res.sendFile(req.params.ad, { root: path.join(__dirname, 'views', 'icecek'), cacheControl: false });
});

// ---------- Topluluk gönderisi oluşturucu (yalnızca yönetici) ----------
// Konum etiketi verilmez: sayfa, herkese açık çevrimiçi listesinde görünmemeli.
app.get('/gonderi-olustur', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  await page(req, res, 'postgen', { title: 'Gönderi Oluştur', pg: postgen, aiOn: postgen.enabled(), ytOn: postgen.youtubeOn() }, null);
});

// Yönetici olmayanlar için API'ler de 404 döner
function adminApi(req, res, next) {
  if (isAdmin(req.user)) { res.set('Cache-Control', 'private, no-store'); return next(); }
  return res.status(404).json({ error: 'Bulunamadı' });
}
const pgJson = express.json({ limit: '50kb' });
const pgFail = (res, err) => {
  console.error('postgen:', err && err.message);
  if (err instanceof postgen.GenError) return res.status(422).json({ error: err.message });
  const status = err && err.status;
  if (status === 429) return res.status(429).json({ error: 'Servis şu an yoğun. Biraz bekleyip tekrar dene.' });
  if (status === 401 || status === 403) return res.status(502).json({ error: 'API anahtarı geçersiz ya da yetkisiz. Ortam değişkenlerini kontrol et.' });
  return res.status(502).json({ error: 'Servise ulaşılamadı. Biraz sonra tekrar dene.' });
};

app.post('/api/gonderi/video', adminApi, pgJson, async (req, res) => {
  const url = str(req.body && req.body.url).slice(0, 300);
  if (!postgen.videoId(url)) return res.status(400).json({ error: 'Geçerli bir YouTube video adresi gir.' });
  if (tooMany('pgv' + req.user.id, 30, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla deneme yaptın. Biraz bekle.' });
  try {
    const video = await postgen.videoInfo(url);
    if (!video) return res.status(404).json({ error: 'Video bulunamadı ya da gizli.' });
    res.json({ video });
  } catch (err) { pgFail(res, err); }
});

app.get('/api/gonderi/kanal', adminApi, async (req, res) => {
  const qs = str(req.query.q).trim().slice(0, 100);
  if (!postgen.youtubeOn()) return res.status(503).json({ error: 'Kanal araması için YOUTUBE_API_KEY tanımlı değil.' });
  if (qs.length < 2) return res.json({ channels: [] });
  if (tooMany('pgc' + req.user.id, 40, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla arama yaptın. Biraz bekle.' });
  try { res.json({ channels: await postgen.searchChannels(qs) }); } catch (err) { pgFail(res, err); }
});

// Formdan gelen seçimleri doğrular, video/kanal bilgisini getirir. Hata varsa yanıtı yazıp null döner.
async function pgInput(req, res) {
  const b = req.body || {};
  const pick = (v, map, def) => (Object.prototype.hasOwnProperty.call(map, v) ? v : def);
  const o = {
    source: ['serbest', 'video', 'kanal'].includes(b.source) ? b.source : 'serbest',
    type: pick(b.type, postgen.TYPES, 'metin'), mood: pick(b.mood, postgen.MOODS, 'samimi'),
    goal: pick(b.goal, postgen.GOALS, 'etkilesim'), lang: pick(b.lang, postgen.LANGS, 'auto'),
    text: str(b.text).trim().slice(0, 4000), extra: str(b.extra).trim().slice(0, 500),
  };
  if (o.source === 'serbest' && o.text.length < 3) { res.status(400).json({ error: 'Konuyu birkaç kelimeyle açıkla.' }); return null; }
  if (o.source === 'video') {
    o.video = await postgen.videoInfo(str(b.url).slice(0, 300));
    if (!o.video) { res.status(400).json({ error: 'Önce geçerli bir video getir.' }); return null; }
  }
  if (o.source === 'kanal') {
    o.channel = await postgen.channelInfo(str(b.channelId));
    if (!o.channel) { res.status(400).json({ error: 'Önce listeden bir kanal seç.' }); return null; }
  }
  return o;
}

app.post('/api/gonderi/olustur', adminApi, pgJson, async (req, res) => {
  if (!postgen.enabled()) return res.status(503).json({ error: 'Gönderi oluşturmak için ANTHROPIC_API_KEY tanımlı değil.' });
  if (tooMany('pgg' + req.user.id, 20, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla gönderi oluşturdun. Biraz bekle.' });
  try {
    const o = await pgInput(req, res);
    if (o) res.json({ posts: await postgen.generate(o), type: o.type });
  } catch (err) { pgFail(res, err); }
});

// Anahtarsız yol: claude.ai'ye yapıştırılacak komutu hazırlar
app.post('/api/gonderi/komut', adminApi, pgJson, async (req, res) => {
  if (tooMany('pgk' + req.user.id, 60, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla deneme yaptın. Biraz bekle.' });
  try {
    const o = await pgInput(req, res);
    if (o) res.json({ prompt: postgen.chatPrompt(o), type: o.type });
  } catch (err) { pgFail(res, err); }
});

// claude.ai'den yapıştırılan cevabı gönderi kartlarına çevirir
app.post('/api/gonderi/cevap', adminApi, pgJson, (req, res) => {
  const b = req.body || {};
  const type = Object.prototype.hasOwnProperty.call(postgen.TYPES, b.type) ? b.type : 'metin';
  try { res.json({ posts: postgen.parseReply(str(b.text).slice(0, 40000), type), type }); } catch (err) { pgFail(res, err); }
});

// ---------- Ses stüdyosu: Fish Audio (yalnızca yönetici) ----------
// Konum etiketi verilmez: sayfa, herkese açık çevrimiçi listesinde görünmemeli.
app.get('/ses-studyo', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  await page(req, res, 'ses', { title: 'Ses Stüdyosu', fishOn: fish.enabled(), langs: fish.LANGS, tags: fish.TAGS, models: fish.MODELS, defModel: fish.DEFAULT_MODEL, maxBytes: fish.MAX_TTS_BYTES }, null);
});
const sesFail = (res, err) => {
  if (err instanceof fish.FishError) {
    console.error('fish:', err.status, err.message);
    const st = err.status === 400 || err.status === 413 ? err.status : err.status === 503 ? 503 : err.status === 429 ? 429 : 502;
    return res.status(st).json({ error: err.message });
  }
  console.error('fish:', err && err.message);
  return res.status(502).json({ error: 'Ses stüdyosunda beklenmeyen bir hata oldu.' });
};
const sesJson = express.json({ limit: '20kb' });

app.get('/api/ses/sesler', adminApi, async (req, res) => {
  if (tooMany('sesl' + req.user.id, 60, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla istek. Biraz bekle.' });
  try { res.json({ voices: await fish.voices() }); } catch (err) { sesFail(res, err); }
});

// Fish Audio'daki herkese açık sesler: arama, dil, etiket, lisans ve sıralama
app.get('/api/ses/kesfet', adminApi, async (req, res) => {
  if (tooMany('sese' + req.user.id, 120, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla arama yaptın. Biraz bekle.' });
  const tags = str(req.query.etiket).split(',').map((t) => t.trim()).filter(Boolean);
  try {
    res.json(await fish.explore({ q: str(req.query.q), lang: str(req.query.dil), tags, licensed: req.query.lisansli === '1', sort: str(req.query.sirala), page: req.query.sayfa }));
  } catch (err) { sesFail(res, err); }
});
app.get('/api/ses/ses/:id', adminApi, async (req, res) => {
  if (tooMany('sesi' + req.user.id, 120, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla istek. Biraz bekle.' });
  try { res.json({ voice: await fish.voiceInfo(req.params.id) }); } catch (err) { sesFail(res, err); }
});

app.post('/api/ses/seslendir', adminApi, sesJson, async (req, res) => {
  if (tooMany('sest' + req.user.id, 150, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla seslendirme yaptın. Biraz bekle.' });
  const b = req.body || {};
  try {
    const audio = await fish.tts({ text: str(b.text), voiceId: str(b.voiceId), model: str(b.model), speed: b.speed, volume: b.volume ?? undefined, temperature: b.temperature ?? undefined });
    res.type('audio/mpeg').send(audio);
  } catch (err) { sesFail(res, err); }
});

// Ses kaydı gövdede ham olarak gelir; ad, izin ve tür adres satırında.
app.post('/api/ses/klonla', adminApi, express.raw({ type: () => true, limit: fish.MAX_AUDIO_BYTES }), async (req, res) => {
  const kind = req.query.tur === 'tasarim' ? 'tasarim' : 'klon';
  if (kind === 'klon' && req.query.izin !== '1') return res.status(400).json({ error: 'Önce bu sesi kullanma iznin olduğunu onayla.' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Ses kaydı gelmedi.' });
  if (tooMany('sesk' + req.user.id, 15, HOUR)) return res.status(429).json({ error: 'Bir saatte çok fazla ses oluşturdun. Biraz bekle.' });
  try {
    const voice = await fish.createVoice({ title: str(req.query.ad), audio: req.body, text: str(req.query.metin), kind });
    res.json({ voice });
  } catch (err) { sesFail(res, err); }
});

app.post('/api/ses/tasarla', adminApi, sesJson, async (req, res) => {
  if (tooMany('sesd' + req.user.id, 20, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla tasarım denedin. Biraz bekle.' });
  const b = req.body || {};
  try { res.json({ candidates: await fish.design({ instruction: str(b.instruction), previewText: str(b.previewText) }) }); } catch (err) { sesFail(res, err); }
});

app.post('/api/ses/sil/:id', adminApi, async (req, res) => {
  if (tooMany('sess' + req.user.id, 30, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla istek. Biraz bekle.' });
  try { await fish.deleteVoice(req.params.id); res.json({ ok: true }); } catch (err) { sesFail(res, err); }
});

// ---------- Kanallarım: kanal düğümleri ve iş panosu (yalnızca yönetici) ----------
// Konum etiketi verilmez: sayfa, herkese açık çevrimiçi listesinde görünmemeli.
const kq = {
  channels: `SELECT c.*, (SELECT COALESCE(json_object_agg(stage, n), '{}')::text FROM
      (SELECT stage, COUNT(*)::int AS n FROM forum.yt_tasks WHERE channel_id = c.id GROUP BY stage) z) AS counts
    FROM forum.yt_channels c WHERE c.hub_id = $1 ORDER BY c.sort, c.id`,
  hubs: `SELECT h.*, (SELECT COUNT(*)::int FROM forum.yt_channels c WHERE c.hub_id = h.id) AS n FROM forum.yt_hubs h ORDER BY h.sort, h.id`,
  hub: 'SELECT * FROM forum.yt_hubs WHERE id = $1',
  insHub: `INSERT INTO forum.yt_hubs(name, sort, created_at) VALUES($1, (SELECT COALESCE(MAX(sort), 0) + 1 FROM forum.yt_hubs), $2) RETURNING id`,
  updHub: 'UPDATE forum.yt_hubs SET name = $1, pos_x = $2, pos_y = $3 WHERE id = $4',
  delHub: 'DELETE FROM forum.yt_hubs WHERE id = $1',
  moveHubChannels: 'UPDATE forum.yt_channels SET hub_id = $1, pos_x = NULL, pos_y = NULL WHERE hub_id = $2',
  firstHub: 'SELECT id FROM forum.yt_hubs ORDER BY sort, id LIMIT 1',
  channel: 'SELECT * FROM forum.yt_channels WHERE id = $1',
  channelByYt: 'SELECT id FROM forum.yt_channels WHERE yt_id = $1',
  insChannel: `INSERT INTO forum.yt_channels(yt_id, title, thumb, subscribers, sort, created_by, created_at, hub_id)
    VALUES($1,$2,$3,$4,(SELECT COALESCE(MAX(sort), 0) + 1 FROM forum.yt_channels),$5,$6,$7) RETURNING id`,
  delChannel: 'DELETE FROM forum.yt_channels WHERE id = $1 RETURNING id',
  renameChannel: 'UPDATE forum.yt_channels SET title = $1 WHERE id = $2 RETURNING id',
  moveChannel: 'UPDATE forum.yt_channels SET pos_x = $1, pos_y = $2 WHERE id = $3 RETURNING id',
  setYt: 'UPDATE forum.yt_channels SET yt_id = $1, similar_json = NULL WHERE id = $2',
  setSimilar: 'UPDATE forum.yt_channels SET similar_json = $1 WHERE id = $2',
  others: 'SELECT id, title, yt_id, stats FROM forum.yt_channels WHERE id <> $1 AND stats IS NOT NULL ORDER BY sort, id',
  ytIds: 'SELECT id, yt_id FROM forum.yt_channels WHERE yt_id = ANY($1)',
  setStats: `UPDATE forum.yt_channels SET stats = $1, stats_at = $2, subscribers = COALESCE($3, subscribers),
    thumb = CASE WHEN $4 <> '' THEN $4 ELSE thumb END WHERE id = $5`,
  tasks: `SELECT id, channel_id, title, stage, sort, script, script_tr, script_lang, voice, seo, publish, thumb_url, thumb_data IS NOT NULL AS has_thumb, updated_at, hatti_folder, hatti,
    (SELECT size FROM forum.yt_audio a WHERE a.task_id = forum.yt_tasks.id AND a.complete) AS audio_size,
    (SELECT string_agg(slot::text, ',' ORDER BY slot) FROM forum.yt_thumbs x WHERE x.task_id = forum.yt_tasks.id) AS extra_thumbs
    FROM forum.yt_tasks WHERE channel_id = $1 ORDER BY sort, id`,
  task: `SELECT id, channel_id, title, stage, sort, script, script_tr, script_lang, voice, seo, publish, thumb_url, thumb_data IS NOT NULL AS has_thumb, updated_at, hatti_folder, hatti,
    (SELECT size FROM forum.yt_audio a WHERE a.task_id = forum.yt_tasks.id AND a.complete) AS audio_size,
    (SELECT string_agg(slot::text, ',' ORDER BY slot) FROM forum.yt_thumbs x WHERE x.task_id = forum.yt_tasks.id) AS extra_thumbs
    FROM forum.yt_tasks WHERE id = $1`,
  insTask: `INSERT INTO forum.yt_tasks(channel_id, title, stage, sort, script, voice, seo, publish, thumb_url, thumb_type, thumb_data, created_at, updated_at, script_lang)
    VALUES($1,$2,$3,(SELECT COALESCE(MAX(sort), 0) + 1 FROM forum.yt_tasks WHERE channel_id = $1 AND stage = $3),$4,$5,$6,$7,$8,$9,$10,$11,$11,$12) RETURNING id`,
  updTask: `UPDATE forum.yt_tasks SET title = $1, script = $2, voice = $3, seo = $4, publish = $5, thumb_url = $6, updated_at = $7, script_tr = $9, script_lang = $10 WHERE id = $8`,
  delTask: 'DELETE FROM forum.yt_tasks WHERE id = $1 RETURNING id',
  stageIds: 'SELECT id FROM forum.yt_tasks WHERE channel_id = $1 AND stage = $2 AND id <> $3 ORDER BY sort, id',
  setPlace: 'UPDATE forum.yt_tasks SET stage = $1, sort = $2, updated_at = $3 WHERE id = $4',
  setSort: 'UPDATE forum.yt_tasks SET sort = $1 WHERE id = $2',
  thumb: 'SELECT thumb_type, thumb_data FROM forum.yt_tasks WHERE id = $1',
  thumbCopy: 'SELECT thumb_type, thumb_data FROM forum.yt_tasks WHERE id = $1',
  setThumb: 'UPDATE forum.yt_tasks SET thumb_type = $1, thumb_data = $2, updated_at = $3 WHERE id = $4',
  extraThumb: 'SELECT type, data FROM forum.yt_thumbs WHERE task_id = $1 AND slot = $2',
  setExtraThumb: `INSERT INTO forum.yt_thumbs(task_id, slot, type, data) VALUES($1,$2,$3,$4)
    ON CONFLICT (task_id, slot) DO UPDATE SET type = EXCLUDED.type, data = EXCLUDED.data`,
  delExtraThumb: 'DELETE FROM forum.yt_thumbs WHERE task_id = $1 AND slot = $2',
  touchTask: 'UPDATE forum.yt_tasks SET updated_at = $1 WHERE id = $2',
  copyExtraThumbs: 'INSERT INTO forum.yt_thumbs(task_id, slot, type, data) SELECT $1, slot, type, data FROM forum.yt_thumbs WHERE task_id = $2',
  counts: `SELECT (SELECT COUNT(*)::int FROM forum.yt_channels) AS channels,
    COUNT(*) FILTER (WHERE stage <> 'published')::int AS tasks,
    ${kanal.STAGE_IDS.map((id) => `COUNT(*) FILTER (WHERE stage = '${id}')::int AS "${id}"`).join(', ')}
    FROM forum.yt_tasks`,
  officeHats: "SELECT hatti FROM forum.yt_tasks WHERE hatti <> '{}'",
};
const kJson = express.json({ limit: '300kb' });
const kFail = (res, err) => {
  if (err instanceof kanal.KanalError) return res.status(422).json({ error: err.message });
  console.error('kanal:', err && err.message);
  return res.status(500).json({ error: 'Beklenmeyen bir hata oldu. Biraz sonra tekrar dene.' });
};
const channelView = (c) => {
  let counts = {};
  try { counts = JSON.parse(c.counts || '{}') || {}; } catch { /* yoksay */ }
  const st = kanalyt.parse(c.stats);
  const cached = freshSimilar(c.similar_json);
  return {
    cached: !!cached?.channels.length,
    id: c.id, ytId: c.yt_id, title: c.title, thumb: c.thumb, subscribers: c.subscribers, x: c.pos_x, y: c.pos_y, counts, total: Object.values(counts).reduce((a, b) => a + b, 0),
    handle: st ? st.handle : '', views: st ? st.views : null, videoCount: st ? st.videoCount : null, outlier: st ? st.outlier : null,
  };
};
// Kanalın YouTube bilgilerini çekip kaydeder; çekilemezse null
async function refreshStats(c) {
  const st = await kanalyt.fetchStats(c.yt_id);
  if (!st) return null;
  await all(kq.setStats, [JSON.stringify(st), st.at, st.subscribers, st.avatar || '', c.id]);
  return st;
}
async function loadTask(req, res, raw = req.params.tid) {
  const id = toInt(raw);
  const row = id && await one(kq.task, [id]);
  if (!row) { res.status(404).json({ error: 'Kart bulunamadı. Sayfayı yenile.' }); return null; }
  return row;
}

app.get('/kanallar', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const hubs = (await all(kq.hubs)).map((h) => ({ id: h.id, name: h.name, x: h.pos_x, y: h.pos_y, n: h.n }));
  const want = toInt(req.query.merkez);
  const hub = hubs.find((h) => h.id === want) || hubs[0];
  if (!hub) return notFound(req, res);
  const channels = (await all(kq.channels, [hub.id])).map(channelView);
  const discover = req.query.sekme === 'benzer' || !!req.query.handle;
  await page(req, res, 'kanallar', { title: discover ? 'Benzer Kanallar' : 'Kanallarım', discover, channels, hub, hubs, stages: kanal.STAGES, ytOn: postgen.youtubeOn() }, null);
});
const teachers = require('./egitim.json');
app.get('/egitim', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const teacher = teachers.find(t => t.handle === (req.query.kanal ?? teachers[0].handle));
  if (!teacher) return notFound(req, res);
  const lessons = teacher.lessons;
  const index = lessons.findIndex(l => l.id === (req.query.ders ?? lessons[0].id));
  if (index < 0) return notFound(req, res);
  await page(req, res, 'egitim', { title: 'Eğitim', teachers, teacher, lessons, index }, 'Eğitim');
});

// Trend başlık formatlarından seçilenler başlık üretme komutuna referans olur.
app.get('/kanallar/trendler', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const id = toInt(req.query.kanal);
  const c = id ? await one(kq.channel, [id]) : null;
  await page(req, res, 'trendler', {
    title: 'Trend formatlar', back: c ? { id: c.id, title: c.title, hub: c.hub_id } : null,
    data: { asOf: trendler.ASOF, groups: trendler.GROUPS, formats: trendler.FORMATS, niche: trendler.NICHE },
  }, null);
});
async function comparisonChannels(id) {
  const rows = await all(kq.others, [id]);
  return rows.map(o => ({ id: o.id, title: o.title, stats: kanalyt.parse(o.stats) })).filter(o => o.stats);
}

app.get('/channels/:ytId', requireAdmin, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const id = req.params.ytId;
  if (!/^UC[\w-]{22}$/.test(id)) return notFound(req, res);
  const saved = await one(kq.channelByYt, [id]);
  const channel = saved && await one(kq.channel, [saved.id]);
  let stats = kanalyt.parse(channel?.stats);
  if (stats?.id !== id) stats = null;
  if (!stats || !stats.at || Date.now() - stats.at > kanalyt.STALE) {
    if (tooMany('knb' + req.user.id, 60, HOUR)) {
      if (!stats) return fail(req, res, 429, 'Çok sık sorgu yaptın. Biraz bekle.');
    } else {
      try {
        stats = (channel ? await refreshStats(channel) : await kanalyt.fetchStats(id)) || stats;
      } catch {
        if (!stats) return fail(req, res, 502, "YouTube'dan kanal bilgisi alınamadı. Biraz sonra tekrar dene.");
      }
    }
  }
  if (!stats) return notFound(req, res);
  const boardId = channel?.id || null;
  await page(req, res, 'kanal-profil', {
    title: stats.title, boardId, stats, others: await comparisonChannels(boardId || 0),
  }, null);
});

require('./isitma')(app, { requireAdmin, adminApi, refreshStats, one, all, page, fail, thumb, tooMany, toInt, str });

const panelOrigin = 'https://desktop-5i9bh0m.tail80b02d.ts.net';
function channelPanelUrl(channel) {
  const saved = channel.video_panel_url;
  if (!saved || saved === panelOrigin + '/' || /^http:\/\/127\.0\.0\.1:49318\/#?$/.test(saved)) {
    return panelOrigin + '/kanal/' + channel.id + '/';
  }
  return saved || '';
}

app.get('/kanallar/:id', requireAdmin, async (req, res) => {
  const id = toInt(req.params.id);
  const c = id && await one(kq.channel, [id]);
  if (!c) return notFound(req, res);
  res.set('Cache-Control', 'private, no-store');
  const tasks = (await all(kq.tasks, [id])).map(kanal.card);
  const templates = await all('SELECT id, title, production, board_order FROM forum.yt_channels WHERE id <> $1 ORDER BY title', [id]);
  const order = [...new Set([...(c.board_order || []), ...kanal.STAGE_IDS])];
  const stages = order.map(key => kanal.STAGES.find(stage => stage.id === key)).filter(Boolean);
  const panelUrl = channelPanelUrl(c);
  // Karşılaştırma için bilgisi çekilmiş diğer kanallar
  const others = await comparisonChannels(id);
  await page(req, res, 'kanal', {
    stages, panelUrl, profile: kanal.production(c.production), templates, panelOrigin,
    title: c.title, channel: c, tasks, k: kanal, stats: kanalyt.parse(c.stats), others, ytStatsOn: postgen.youtubeOn(), fishOn: fish.enabled(), models: fish.MODELS, defModel: fish.DEFAULT_MODEL, maxBytes: fish.MAX_TTS_BYTES, langs: fish.LANGS, tags: fish.TAGS,
  }, null);
});

// The desktop gateway accepts only grants issued for its own configured channel and origin.
app.get('/kanallar/:id/panel-giris', requireAdmin, async (req, res) => {
  const id = toInt(req.params.id);
  const channel = await one(kq.channel, [id]);
  let origin;
  if (!channel) return notFound(req, res);
  try { origin = new URL(channelPanelUrl(channel)).origin; } catch { return notFound(req, res); }
  if (!origin.startsWith('https://') || origin !== req.query.hedef) return notFound(req, res);
  const ticket = crypto.randomBytes(32).toString('hex');
  const digest = crypto.createHash('sha256').update(ticket).digest('hex');
  await all('DELETE FROM forum.panel_tickets WHERE expires <= $1', [Date.now()]);
  await all('INSERT INTO forum.panel_tickets (digest, channel_id, session_token, origin, expires) VALUES ($1,$2,$3,$4,$5)',
    [digest, id, req.cookies.sid, origin, Date.now() + 60000]);
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  const callback = origin === panelOrigin ? '/_panel/giris?kanal=' + id : '/_panel/giris';
  res.redirect(origin + callback + '#' + ticket);
});

app.post('/api/kanal/:id/panel-giris', express.json({ limit: '1kb' }), async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { ticket, origin } = req.body || {};
  if (typeof ticket !== 'string' || !/^[a-f0-9]{64}$/.test(ticket) || typeof origin !== 'string') return res.sendStatus(403);
  const digest = crypto.createHash('sha256').update(ticket).digest('hex');
  const grant = await one(`DELETE FROM forum.panel_tickets t USING forum.sessions s, forum.users u
    WHERE t.digest=$1 AND t.channel_id=$2 AND t.origin=$3 AND t.expires>$4
    AND s.token=t.session_token AND s.expires>$4 AND u.id=s.user_id AND u.role='admin' RETURNING s.expires`,
    [digest, toInt(req.params.id), origin, Date.now()]);
  if (!grant) return res.sendStatus(403);
  const expires = Math.min(Number(grant.expires), Date.now() + 30 * 60000);
  if (origin !== panelOrigin) return res.json({ expires });
  const channel = await one(kq.channel, [toInt(req.params.id)]);
  if (!channel || new URL(channelPanelUrl(channel)).origin !== origin) return res.sendStatus(403);
  let binding = channel.panel_folder;
  if (!binding || binding === 'yt-' + channel.id) {
    const { mapping } = require('./scripts/panel-arsiv.cjs');
    const handle = kanalyt.parse(channel.stats)?.handle;
    const key = mapping({ id: channel.id, title: channel.title, handle, key: channel.hatti_key });
    if (key !== binding) {
      const assigned = await one(`UPDATE forum.yt_channels SET panel_folder=$1
        WHERE id=$2 AND panel_folder IS NOT DISTINCT FROM $3 AND NOT EXISTS
        (SELECT 1 FROM forum.yt_channels WHERE panel_folder=$1 AND id<>$2) RETURNING panel_folder`,
        [key, channel.id, binding]);
      binding = assigned?.panel_folder || (await one(kq.channel, [channel.id])).panel_folder || 'yt-' + channel.id;
    }
  }
  const cards = await all('SELECT id, title, stage FROM forum.yt_tasks WHERE channel_id=$1 ORDER BY updated_at DESC', [channel.id]);
  res.json({ expires, channel: { id: channel.id, title: channel.title, binding, profile: kanal.production(channel.production),
    order: channel.board_order || kanal.STAGE_IDS, cards } });

});

app.post('/api/kanal/:id/video-hatti', adminApi, kJson, async (req, res) => {
  const { order, panelUrl } = req.body || {};
  if (!Array.isArray(order) || order.length !== kanal.STAGE_IDS.length ||
      !kanal.STAGE_IDS.every(key => order.includes(key))) {
    return res.status(400).json({ error: 'Her sütun sıralamada bir kez yer almalı.' });
  }
  if (typeof panelUrl !== 'string' || panelUrl.length > 2048) {
    return res.status(400).json({ error: 'Panel adresi geçersiz.' });
  }
  let url = '';
  if (panelUrl.trim()) {
    try {
      const parsed = new URL(panelUrl.trim());
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
      url = parsed.href;
    } catch {
      return res.status(400).json({ error: 'Geçerli bir HTTP veya HTTPS panel adresi gir.' });
    }
  }
  const profile = req.body.profile;
  if (profile && (typeof profile !== 'object' || Array.isArray(profile) ||
      (profile.voiceId && !kanal.cleanVoice(profile).voiceId))) {
    return res.status(400).json({ error: 'Kanal ayarlarını ve Fish Audio ses kimliğini kontrol et.' });
  }
  if (url === panelOrigin + '/kanal/' + toInt(req.params.id) + '/') url = '';
  const saved = await one(`UPDATE forum.yt_channels SET video_panel_url=$1, board_order=$2,
    production=COALESCE($4::jsonb, production) WHERE id=$3 RETURNING id`,
    [url, order, toInt(req.params.id), profile ? JSON.stringify(kanal.production(profile)) : null]);
  if (!saved) return res.status(404).json({ error: 'Kanal bulunamadı.' });
  res.json({ ok: true });
});

app.get('/api/kanal/ara', adminApi, async (req, res) => {
  const qs = str(req.query.q).trim().slice(0, 100);
  if (!postgen.youtubeOn()) return res.status(503).json({ error: 'Kanal araması için YOUTUBE_API_KEY tanımlı değil. Kanalı yalnızca adıyla ekleyebilirsin.' });
  if (qs.length < 2) return res.json({ channels: [] });
  if (tooMany('kna' + req.user.id, 40, HOUR / 6)) return res.status(429).json({ error: 'Çok fazla arama yaptın. Biraz bekle.' });
  try { res.json({ channels: await postgen.searchChannels(qs) }); } catch (err) { pgFail(res, err); }
});

app.post('/api/kanal/ekle', adminApi, kJson, async (req, res) => {
  const b = req.body || {};
  if (tooMany('kne' + req.user.id, 30, HOUR)) return res.status(429).json({ error: 'Çok fazla kanal ekledin. Biraz bekle.' });
  let ytId = null; let title = kanal.cleanTitle(b.title); let thumbUrl = ''; let subs = null;
  if (b.ytId) {
    if (!/^UC[\w-]{22}$/.test(str(b.ytId))) return res.status(400).json({ error: 'Geçersiz kanal.' });
    ytId = b.ytId;
    if (await one(kq.channelByYt, [ytId])) return res.status(409).json({ error: 'Bu kanal zaten ekli.' });
    try {
      const info = await postgen.channelInfo(ytId);
      if (info) { title = kanal.cleanTitle(info.title) || title; subs = info.subscribers; }
    } catch { /* bilgi alınamazsa aramadaki adla devam edilir */ }
    thumbUrl = kanal.cleanUrl(b.thumb);
    if (thumbUrl && !/^https:\/\/[a-z0-9.-]*(ggpht|googleusercontent|ytimg)\.com\//.test(thumbUrl)) thumbUrl = '';
  }
  if (!title) return res.status(400).json({ error: 'Kanalın adını yaz.' });
  const hub = (toInt(b.hubId) && await one(kq.hub, [toInt(b.hubId)])) || await one(kq.firstHub);
  const r = await one(kq.insChannel, [ytId, title, thumbUrl, subs, req.user.id, Date.now(), hub ? hub.id : null]);
  if (!ytId && /^@/.test(title)) {
    // "@ad" ile eklenen kanal YouTube'daki kanalına kendiliğinden bağlanır
    try {
      const found = await kanalyt.resolveChannel(title);
      if (found && !await one(kq.channelByYt, [found])) { await all(kq.setYt, [found, r.id]); ytId = found; }
    } catch { /* kart sayfada yeniden denenir */ }
  }
  if (ytId) { try { await refreshStats({ id: r.id, yt_id: ytId }); } catch { /* kart sayfada yeniden denenir */ } }
  res.json({ id: r.id });
});
// Kanalı bir YouTube kanalına bağlar: q "@ad", kanal bağlantısı ya da UC… kimliği olabilir.
// Döner: kanal kimliği; hata varsa yanıtı yazıp null döner.
async function linkChannel(c, q, res) {
  let ytId;
  try { ytId = await kanalyt.resolveChannel(q); } catch (err) {
    console.error('kanal bağla:', err && err.message);
    res.status(502).json({ error: "YouTube'a ulaşılamadı. Biraz sonra tekrar dene." }); return null;
  }
  if (!ytId) { res.status(404).json({ error: 'Bu adla bir YouTube kanalı bulunamadı. @kullanıcı adını ya da kanal bağlantısını yapıştır.', link: true }); return null; }
  const other = await one(kq.channelByYt, [ytId]);
  if (other && other.id !== c.id) { res.status(409).json({ error: 'Bu YouTube kanalı başka bir düğüme bağlı.', link: true }); return null; }
  await all(kq.setYt, [ytId, c.id]);
  c.yt_id = ytId;
  return ytId;
}
app.post('/api/kanal/profil', adminApi, kJson, async (req, res) => {
  const id = str(req.body?.id);
  if (!/^UC[\w-]{22}$/.test(id)) return res.status(400).json({ error: 'Geçersiz kanal.' });
  if (tooMany('knp' + req.user.id, 100, HOUR)) return res.status(429).json({ error: 'Biraz bekle.' });
  const saved = google.unseal('income', req.cookies.kn_income);
  if (saved && saved.user === req.user.id && saved.id === id) {
    return res.json({ report: saved.report, error: saved.error, analytics: true });
  }
  res.json({ monetized: await kanalProfile.publicStatus(id), analytics: google.enabled() });
});
// Kanalın YouTube bilgi kartını yeniler (abone, izlenme, son videolar).
// Kanal henüz bağlı değilse: body.q ile ya da adı “@…” ise adıyla bağlanır.
app.post('/api/kanal/:id/bilgi', adminApi, kJson, async (req, res) => {
  const c = await one(kq.channel, [toInt(req.params.id)]);
  if (!c) return res.status(404).json({ error: 'Kanal bulunamadı.' });
  if (tooMany('knb' + req.user.id, 60, HOUR)) return res.status(429).json({ error: 'Çok sık yeniledin. Biraz bekle.' });
  const q = str(req.body && req.body.q).trim();
  if (q || !c.yt_id) {
    const guess = q || (/^@/.test(c.title) ? c.title : '');
    if (!guess) return res.status(400).json({ error: "Bu kanal YouTube'a bağlı değil. @kullanıcı adını ya da kanal bağlantısını yaz.", link: true });
    if (!await linkChannel(c, guess, res)) return;
  }
  try {
    const st = await refreshStats(c);
    if (!st) return res.status(404).json({ error: "Kanal YouTube'da bulunamadı.", link: true });
    res.json({ stats: st, ytId: c.yt_id });
  } catch (err) {
    console.error('kanal bilgi:', err && err.message);
    res.status(502).json({ error: "YouTube'dan bilgi alınamadı. Biraz sonra tekrar dene." });
  }
});
// Kayıtsız aramalar için işlem başına sınırlı önbellek. Eklenme bilgisi her yanıtta güncellenir.
const recentSimilar = new Map();
// Kayıt oluşturmadan bir YouTube kanalını örnek al.
app.post('/api/kanal/benzer', adminApi, kJson, async (req, res) => {
  const q = str(req.body?.q).trim();
  const ref = kanalyt.parseRef(q);
  const byName = q.length >= 2 && q.length <= 100 && !/^@|[/:]/.test(q) && !ref?.id;
  if (!ref && !byName) return res.status(400).json({ error: 'Kanal adı, bağlantısı, @kullanıcı adı veya kanal kimliği gir.' });
  if (!postgen.youtubeOn()) return res.status(503).json({ error: 'Benzer kanallar için YOUTUBE_API_KEY gerekli.' });
  if (tooMany('kbz' + req.user.id, 20, HOUR)) return res.status(429).json({ error: 'Çok sık aradın. Biraz bekle.' });
  let st, sim;
  try {
    let id;
    if (byName) {
      const options = await postgen.searchChannels(q);
      const exact = options.filter(c => c.title.trim().toLowerCase() === q.toLowerCase());
      if (options.length && exact.length !== 1) return res.json({ choices: options });
      id = exact[0]?.id;
    } else id = await kanalyt.resolveChannel(q);
    const cached = recentSimilar.get(id);
    if (!req.body.yenile && cached && Date.now() - cached.at < 24 * HOUR) {
      return sendSimilar(res, cached, toInt(req.body.hubId), cached.sourceTitle);
    }
    st = id && await kanalyt.fetchStats(id);
    if (!st) return res.status(404).json({ error: 'YouTube kanalı bulunamadı.' });
    sim = await kanalyt.similarChannels(st);
    sim.sourceTitle = st.title;
    if (recentSimilar.size >= 32) recentSimilar.delete(recentSimilar.keys().next().value);
    recentSimilar.set(id, sim);
  } catch {
    return res.status(502).json({ error: "YouTube'dan kanal bilgileri alınamadı. Biraz sonra tekrar dene." });
  }
  return sendSimilar(res, sim, toInt(req.body.hubId), st.title);
});

function freshSimilar(raw) {
  try {
    const sim = JSON.parse(raw || 'null');
    return sim?.version === 5 && Array.isArray(sim.channels) && Date.now() - sim.at < 24 * HOUR ? sim : null;
  } catch { return null; }
}
// Kayıtlı kanalların sonuçları 24 saat saklanır.
app.post('/api/kanal/:id/benzer', adminApi, kJson, async (req, res) => {
  const c = await one(kq.channel, [toInt(req.params.id)]);
  if (!c) return res.status(404).json({ error: 'Kanal bulunamadı.' });
  let st = kanalyt.parse(c.stats);
  if (!c.yt_id) return res.status(400).json({ error: "Önce kanalı YouTube'a bağla." });
  let sim = freshSimilar(c.similar_json);
  if (!sim && req.body?.cacheOnly) return res.json({ expired: true });
  if (!sim || req.body?.yenile) {
    if (tooMany('kbz' + req.user.id, 20, HOUR)) return res.status(429).json({ error: 'Çok sık aradın. Biraz bekle.' });
    try {
      if (!st || st.id !== c.yt_id || req.body?.yenile || Date.now() - st.at > kanalyt.STALE || st.videos.some(v => !v.topics)) st = await refreshStats(c);
      if (!st) return res.status(404).json({ error: 'YouTube kanalı bulunamadı.' });
      sim = await kanalyt.similarChannels(st);
    } catch (err) {
      if (err.noKey) return res.status(503).json({ error: err.message });
      console.error('kanal benzer:', err && err.message);
      return res.status(502).json({ error: "YouTube'dan benzer kanallar alınamadı. Biraz sonra tekrar dene." });
    }
    await all(kq.setSimilar, [JSON.stringify({ ...sim, version: 5 }), c.id]);
  }
  return sendSimilar(res, sim, c.hub_id, st?.title || c.title);
});
async function sendSimilar(res, sim, hubId, sourceTitle) {
  const ids = sim.channels.map((x) => x.id);
  if (sim.sourceCard) ids.push(sim.sourceCard.id);
  const added = new Map((ids.length ? await all(kq.ytIds, [ids]) : []).map((r) => [r.yt_id, r.id]));
  const mark = x => ({ ...x, added: added.get(x.id) || null });
  res.json({ ...sim, sourceCard: sim.sourceCard && mark(sim.sourceCard), channels: sim.channels.map(mark), hubId, sourceTitle });
}
app.post('/api/kanal/:id/ad', adminApi, kJson, async (req, res) => {
  const title = kanal.cleanTitle(req.body && req.body.title);
  if (!title) return res.status(400).json({ error: 'Kanalın adını yaz.' });
  const r = await one(kq.renameChannel, [title, toInt(req.params.id)]);
  if (!r) return res.status(404).json({ error: 'Kanal bulunamadı.' });
  res.json({ ok: true, title });
});
const hubName = (v) => str(v).replace(/\s+/g, ' ').trim().slice(0, 40);
const hubPos = (v) => (v === null || v === undefined ? null : Math.max(-5000, Math.min(5000, Math.round(Number(v)) || 0)));
app.post('/api/kanal/merkez', adminApi, kJson, async (req, res) => {
  const name = hubName(req.body && req.body.name);
  if (!name) return res.status(400).json({ error: 'Merkezin adını yaz.' });
  if (tooMany('knm' + req.user.id, 30, HOUR)) return res.status(429).json({ error: 'Çok fazla merkez açtın. Biraz bekle.' });
  const r = await one(kq.insHub, [name, Date.now()]);
  res.json({ id: r.id });
});
app.post('/api/kanal/merkez/:id', adminApi, kJson, async (req, res) => {
  const b = req.body || {};
  const h = await one(kq.hub, [toInt(req.params.id)]);
  if (!h) return res.status(404).json({ error: 'Merkez bulunamadı. Sayfayı yenile.' });
  let { name } = h; let x = h.pos_x; let y = h.pos_y;
  if ('name' in b) { name = hubName(b.name); if (!name) return res.status(400).json({ error: 'Merkezin adını yaz.' }); }
  if ('x' in b || 'y' in b) { x = hubPos(b.x); y = hubPos(b.y); }
  await all(kq.updHub, [name, x, y, h.id]);
  res.json({ ok: true, name });
});
app.post('/api/kanal/merkez/:id/sil', adminApi, async (req, res) => {
  const id = toInt(req.params.id);
  if (!id || !await one(kq.hub, [id])) return res.status(404).json({ error: 'Merkez bulunamadı. Sayfayı yenile.' });
  const hubs = await all(kq.hubs);
  const to = hubs.find((h) => h.id !== id);
  if (!to) return res.status(400).json({ error: 'Son merkez silinemez.' });
  await db.tx(async (c) => {
    await c.query(kq.moveHubChannels, [to.id, id]);
    await c.query(kq.delHub, [id]);
  });
  res.json({ ok: true, to: to.id });
});
app.post('/api/kanal/:id/konum', adminApi, kJson, async (req, res) => {
  const b = req.body || {};
  const pos = (v) => (v === null || v === undefined ? null : Math.max(-5000, Math.min(5000, Math.round(Number(v)) || 0)));
  const r = await one(kq.moveChannel, [pos(b.x), pos(b.y), toInt(req.params.id)]);
  if (!r) return res.status(404).json({ error: 'Kanal bulunamadı.' });
  res.json({ ok: true });
});
app.post('/api/kanal/:id/sil', adminApi, async (req, res) => {
  const r = await one(kq.delChannel, [toInt(req.params.id)]);
  if (!r) return res.status(404).json({ error: 'Kanal bulunamadı.' });
  res.json({ ok: true });
});

app.get('/api/kanal/:id/kartlar', adminApi, async (req, res) => {
  const id = toInt(req.params.id);
  if (!id || !await one(kq.channel, [id])) return res.status(404).json({ error: 'Kanal bulunamadı.' });
  res.json({ tasks: (await all(kq.tasks, [id])).map(kanal.card) });
});
app.post('/api/kanal/:id/kart', adminApi, kJson, async (req, res) => {
  const id = toInt(req.params.id);
  const channel = id && await one(kq.channel, [id]);
  if (!channel) return res.status(404).json({ error: 'Kanal bulunamadı.' });
  const b = req.body || {};
  const title = kanal.cleanTitle(b.title);
  if (!title) return res.status(400).json({ error: 'Kartın başlığını (video adını) yaz.' });
  const stage = kanal.STAGE_IDS.includes(b.stage) ? b.stage : 'script';
  if (tooMany('knk' + req.user.id, 200, HOUR)) return res.status(429).json({ error: 'Çok fazla kart açtın. Biraz bekle.' });
  const [voice, lang] = kanal.productionDefaults(channel);
  const r = await one(kq.insTask, [id, title, stage, '', voice, '{}', '{}', '', null, null, Date.now(), lang]);
  res.json({ task: kanal.card(await one(kq.task, [r.id])) });
});

// Başlıklar sütununa toplu ekleme: yapıştırılan metin satır satır başlığa çevrilir; dene=true yalnızca önizler
app.post('/api/kanal/:id/basliklar', adminApi, kJson, async (req, res) => {
  const b = req.body || {};
  const text = str(b.text).slice(0, 100000);
  if (!text.trim()) return res.status(400).json({ error: 'Başlıkları yapıştır: her satıra bir başlık.' });
  const dene = b.dene === true;
  if (!dene && tooMany('knb' + req.user.id, 30, HOUR)) return res.status(429).json({ error: 'Çok fazla toplu ekleme yaptın. Biraz bekle.' });
  let r;
  try { r = await mcp.addTitles(toInt(req.params.id), text, { dene }); } catch (e) {
    if (e instanceof mcp.ToolError) return res.status(404).json({ error: 'Kanal bulunamadı.' });
    throw e;
  }
  const out = { yeni: r.yeni, var: r.var, uzun: r.uzun, fazla: r.fazla };
  if (!dene) out.tasks = r.ids.length ? (await all(kq.tasks, [toInt(req.params.id)])).filter((t) => r.ids.includes(t.id)).map(kanal.card) : [];
  res.json(out);
});
// claude.ai'de başlık üretmek için komut (panodaki ve kanalın son videolarındaki başlıklar tekrar edilmesin diye eklenir)
app.post('/api/kanal/:id/baslik-istem', adminApi, kJson, async (req, res) => {
  const c = await one(kq.channel, [toInt(req.params.id)]);
  if (!c) return res.status(404).json({ error: 'Kanal bulunamadı.' });
  const b = req.body || {};
  const st = kanalyt.parse(c.stats);
  const existing = [...(await all(kq.tasks, [c.id])).map((t) => t.title), ...(st ? st.videos.map((v) => v.title) : [])];
  const reference = trendler.promptBlock(b.formats);
  res.json({ prompt: kanal.titlePrompt({ channel: c.title, channelId: c.id, topic: b.topic, count: b.count, lang: b.lang, notes: b.notes, existing, reference }) });
});

// Kartın içeriğini kaydeder: yalnızca gönderilen alanlar değişir
app.post('/api/kanal/kart/:tid', adminApi, kJson, async (req, res) => {
  const row = await loadTask(req, res);
  if (!row) return;
  const t = kanal.card(row);
  const b = req.body || {};
  const title = b.title !== undefined ? kanal.cleanTitle(b.title) : t.title;
  if (!title) return res.status(400).json({ error: 'Başlık boş olamaz.' });
  const script = b.script !== undefined ? str(b.script).replace(/\r/g, '').slice(0, kanal.MAX.script) : t.script;
  const scriptTr = b.scriptTr !== undefined ? str(b.scriptTr).replace(/\r/g, '').slice(0, kanal.MAX.script) : t.scriptTr;
  const scriptLang = b.scriptLang !== undefined ? kanal.cleanLang(b.scriptLang) : t.scriptLang;
  const voice = b.voice !== undefined ? kanal.cleanVoice({ ...t.voice, ...b.voice }) : t.voice;
  const seo = b.seo !== undefined ? kanal.cleanSeo({ ...t.seo, ...b.seo }) : t.seo;
  const publish = b.publish !== undefined ? kanal.cleanPublish({ ...t.publish, ...b.publish }) : t.publish;
  const thumbUrl = b.thumbUrl !== undefined ? kanal.cleanUrl(b.thumbUrl) : t.thumbUrl;
  if (b.thumbUrl && !thumbUrl) return res.status(400).json({ error: 'Görsel bağlantısı http:// ya da https:// ile başlamalı.' });
  await all(kq.updTask, [title, script, JSON.stringify(voice), JSON.stringify(seo), JSON.stringify(publish), thumbUrl, Date.now(), t.id, scriptTr, scriptLang]);
  res.json({ task: kanal.card(await one(kq.task, [t.id])) });
});

// Kartı bir sütuna ve sıraya taşır; sütundaki diğer kartların sırası yeniden yazılır
app.post('/api/kanal/kart/:tid/tasi', adminApi, kJson, async (req, res) => {
  const row = await loadTask(req, res);
  if (!row) return;
  const b = req.body || {};
  if (!kanal.STAGE_IDS.includes(b.stage)) return res.status(400).json({ error: 'Geçersiz sütun.' });
  await db.tx(async (c) => {
    const ids = (await c.query(kq.stageIds, [row.channel_id, b.stage, row.id])).map((r) => r.id);
    const at = Math.min(Math.max(0, Number.isInteger(b.index) ? b.index : ids.length), ids.length);
    ids.splice(at, 0, row.id);
    for (let i = 0; i < ids.length; i++) {
      if (ids[i] === row.id) await c.query(kq.setPlace, [b.stage, i + 1, Date.now(), row.id]);
      else await c.query(kq.setSort, [i + 1, ids[i]]);
    }
  });
  res.json({ task: kanal.card(await one(kq.task, [row.id])) });
});

app.post('/api/kanal/kart/:tid/kopyala', adminApi, async (req, res) => {
  const row = await loadTask(req, res);
  if (!row) return;
  const img = await one(kq.thumbCopy, [row.id]);
  const title = kanal.cleanTitle(row.title + ' (kopya)');
  const r = await one(kq.insTask, [row.channel_id, title, row.stage, row.script, row.voice, row.seo, '{}', row.thumb_url, img.thumb_type, img.thumb_data, Date.now(), row.script_lang]);
  await all(kq.copyExtraThumbs, [r.id, row.id]);
  res.json({ task: kanal.card(await one(kq.task, [r.id])) });
});
app.post('/api/kanal/kart/:tid/sil', adminApi, async (req, res) => {
  const r = await one(kq.delTask, [toInt(req.params.tid)]);
  if (!r) return res.status(404).json({ error: 'Kart bulunamadı.' });
  res.json({ ok: true });
});

// Kapak görseli: ham bayt olarak gelir, en fazla 2 MB JPG/PNG/WEBP.
// ?n=2 ya da ?n=3 ek kapak seçeneğidir; n yoksa 1. (ana) kapak.
const thumbSlot = (req) => { const n = toInt(req.query.n) || 1; return n >= 1 && n <= kanal.THUMB_SLOTS ? n : 0; };
app.post('/api/kanal/kart/:tid/kapak', adminApi, express.raw({ type: () => true, limit: kanal.THUMB_MAX }), async (req, res) => {
  const row = await loadTask(req, res);
  if (!row) return;
  const n = thumbSlot(req);
  if (!n) return res.status(400).json({ error: 'Geçersiz kapak numarası.' });
  const type = kanal.imageType(req.body);
  if (!type) return res.status(400).json({ error: 'Yalnızca JPG, PNG ya da WEBP görsel yükleyebilirsin.' });
  if (n === 1) await all(kq.setThumb, [type, req.body, Date.now(), row.id]);
  else { await all(kq.setExtraThumb, [row.id, n, type, req.body]); await all(kq.touchTask, [Date.now(), row.id]); }
  res.json({ task: kanal.card(await one(kq.task, [row.id])) });
});
app.post('/api/kanal/kart/:tid/kapak-sil', adminApi, async (req, res) => {
  const row = await loadTask(req, res);
  if (!row) return;
  const n = thumbSlot(req);
  if (!n) return res.status(400).json({ error: 'Geçersiz kapak numarası.' });
  if (n === 1) {
    await all(kq.setThumb, [null, null, Date.now(), row.id]);
    await all('UPDATE forum.yt_tasks SET thumb_url = \'\' WHERE id = $1', [row.id]);
  } else { await all(kq.delExtraThumb, [row.id, n]); await all(kq.touchTask, [Date.now(), row.id]); }
  res.json({ task: kanal.card(await one(kq.task, [row.id])) });
});
// Ek kapağı ana kapak yapar: iki görsel yer değiştirir (ana kapak yalnızca bağlantıysa bağlantı kalır, görsel ana olur)
app.post('/api/kanal/kart/:tid/kapak-ana', adminApi, async (req, res) => {
  const row = await loadTask(req, res);
  if (!row) return;
  const n = thumbSlot(req);
  if (n < 2) return res.status(400).json({ error: 'Geçersiz kapak numarası.' });
  const extra = await one(kq.extraThumb, [row.id, n]);
  if (!extra) return res.status(404).json({ error: 'Bu kapak yok.' });
  const main = await one(kq.thumb, [row.id]);
  await all(kq.setThumb, [extra.type, extra.data, Date.now(), row.id]);
  if (main && main.thumb_data) await all(kq.setExtraThumb, [row.id, n, main.thumb_type, main.thumb_data]);
  else await all(kq.delExtraThumb, [row.id, n]);
  res.json({ task: kanal.card(await one(kq.task, [row.id])) });
});
app.get('/api/kanal/kart/:tid/kapak', adminApi, async (req, res) => {
  const n = thumbSlot(req);
  const tid = toInt(req.params.tid);
  let type = null; let data = null;
  if (n === 1) { const r = await one(kq.thumb, [tid]); if (r) { type = r.thumb_type; data = r.thumb_data; } }
  else if (n) { const r = await one(kq.extraThumb, [tid, n]); if (r) { type = r.type; data = r.data; } }
  if (!data) return res.status(404).json({ error: 'Kapak yok.' });
  res.set('X-Content-Type-Options', 'nosniff');
  res.type(type).send(Buffer.from(data));
});

// Anahtarsız yazım: claude.ai'ye yapıştırılacak komut ve geri yapıştırılan cevap
app.post('/api/kanal/komut', adminApi, kJson, async (req, res) => {
  const b = req.body || {};
  const row = await loadTask(req, res, String(b.tid));
  if (!row) return;
  const t = kanal.card(row);
  const c = await one(kq.channel, [row.channel_id]);
  const o = b.options || {};
  if (b.kind === 'script') return res.json({ prompt: kanal.scriptPrompt({ ...o, title: t.title, channel: c && c.title }) });
  if (b.kind === 'seo') return res.json({ prompt: kanal.seoPrompt({ title: t.title, script: t.script, lang: o.lang }) + (c.production.seo ? '\n' + c.production.seo : '') });
  if (b.kind === 'thumb') return res.json({ prompt: kanal.thumbPrompt({ title: t.title, extra: o.extra }) });
  res.status(400).json({ error: 'Geçersiz komut türü.' });
});
// Senaryo çevirisi: yon 'hedef' Türkçe metni senaryonun diline, 'tr' senaryoyu Türkçeye çevirir.
// API anahtarı varsa doğrudan çevrilir; yoksa claude.ai'ye yapıştırılacak komut döner.
app.post('/api/kanal/ceviri', adminApi, kJson, async (req, res) => {
  const b = req.body || {};
  const row = await loadTask(req, res, String(b.tid));
  if (!row) return;
  const yon = b.yon === 'tr' ? 'tr' : 'hedef';
  const lang = kanal.cleanLang(b.lang);
  const text = str(b.text).replace(/\r/g, '').trim().slice(0, kanal.MAX.script);
  try {
    const o = kanal.translateJob({ text, from: yon === 'tr' ? lang : 'tr', to: yon === 'tr' ? 'tr' : lang });
    if (!postgen.enabled() || b.manual) return res.json({ prompt: o.prompt });
    if (tooMany('knc' + req.user.id, 40, HOUR)) return res.status(429).json({ error: 'Çok fazla çeviri istedin. Biraz bekle.' });
    res.json({ text: kanal.cleanTranslation(await postgen.translate(o)) });
  } catch (err) {
    if (err instanceof postgen.GenError) return res.status(422).json({ error: err.message, prompt: kanal.translateJob({ text, from: yon === 'tr' ? lang : 'tr', to: yon === 'tr' ? 'tr' : lang }).prompt });
    if (err instanceof kanal.KanalError) return kFail(res, err);
    console.error('ceviri:', err && err.message);
    res.status(502).json({ error: 'Çeviri şu an yapılamadı. Komutu kopyalayıp claude.ai ile çevir.' });
  }
});
// Seslendirme metnine cümlenin tarzına göre duygu ve efekt etiketleri ekler.
// API anahtarı varsa doğrudan; yoksa claude.ai komutu döner, cevap "yapistir" ile denetlenip uygulanır.
app.post('/api/kanal/etiketle', adminApi, kJson, async (req, res) => {
  const b = req.body || {};
  const text = str(b.text).replace(/\r/g, '').trim().slice(0, kanal.MAX.script);
  try {
    if (b.reply !== undefined) return res.json({ text: kanal.cleanTagged(str(b.reply).slice(0, 200000), text) });
    const o = kanal.tagJob({ text });
    if (!postgen.enabled() || b.manual) return res.json({ prompt: o.prompt });
    if (tooMany('kne' + req.user.id, 40, HOUR)) return res.status(429).json({ error: 'Çok fazla etiketleme istedin. Biraz bekle.' });
    res.json({ text: kanal.cleanTagged(await postgen.translate(o), text) });
  } catch (err) {
    if (err instanceof kanal.KanalError) return kFail(res, err);
    if (!(err instanceof postgen.GenError)) console.error('etiketle:', err && err.message);
    res.status(502).json({ error: (err instanceof postgen.GenError ? err.message : 'Etiketleme şu an yapılamadı.') + ' Komutu kopyalayıp claude.ai ile etiketleyebilirsin.' });
  }
});
app.post('/api/kanal/cevap', adminApi, kJson, (req, res) => {
  const b = req.body || {};
  try { res.json(kanal.parseReply(str(b.text).slice(0, 200000), b.kind === 'seo' ? 'seo' : 'script')); } catch (err) { kFail(res, err); }
});

// ---------- videoHatti: kart penceresinden iş isteği, soru-cevap, iptal ----------
async function hatChange(req, res, fn) {
  const id = toInt(req.params.tid);
  try {
    const t = await mcp.changeHat(id, fn);
    res.json({ task: t });
  } catch (err) {
    if (err instanceof mcp.ToolError) return res.status(/bulunamadı/.test(err.message) ? 404 : 422).json({ error: err.message });
    kFail(res, err);
  }
}
app.post('/api/kanal/kart/:tid/hat', adminApi, kJson, (req, res) => {
  const b = req.body || {};
  if (tooMany('knh' + req.user.id, 120, HOUR)) return res.status(429).json({ error: 'Çok fazla istek gönderdin. Biraz bekle.' });
  hatChange(req, res, async (h, now, row, c) => {
    if (b.adim === 'ses') {
      const [a] = await c.query('SELECT complete FROM forum.yt_audio WHERE task_id = $1', [row.id]);
      if (!a || !a.complete) throw new kanal.KanalError('Önce seslendirmeyi hatta gönder.');
    }
    const [channel] = await c.query('SELECT production FROM forum.yt_channels WHERE id=$1', [row.channel_id]);
    const profile = kanal.production(channel.production);
    const key = { senaryo: 'script', taslak: 'editing', final: 'editing', kapak: 'thumbnail', paket: 'seo' }[b.adim];
    const notes = [str(b.not), profile[key], channel.production.lang && key && 'Dil: ' + kanal.LANGS[profile.lang]];
    kanal.hatRequest(h, b.adim, notes.filter(Boolean).join(' · '), now, mcp.publishAt(row));
  });
});
app.post('/api/kanal/kart/:tid/hat-cevap', adminApi, kJson, (req, res) => hatChange(req, res, (h, now) => kanal.hatAnswer(h, str((req.body || {}).cevap), now)));
app.post('/api/kanal/kart/:tid/hat-iptal', adminApi, (req, res) => hatChange(req, res, (h, now) => kanal.hatCancel(h, now)));

// Seslendirme hatta gönderilir: tarayıcı sesi ~3 MB'lık parçalar hâlinde sırayla yollar (?i=0&n=4&ad=...)
const AUDIO_MAGIC = (b) => b.length >= 4 && (b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)
  || b.subarray(0, 4).toString('latin1') === 'RIFF' || b.subarray(0, 4).toString('latin1') === 'OggS' || b.subarray(4, 8).toString('latin1') === 'ftyp');
app.post('/api/kanal/kart/:tid/ses-parca', adminApi, express.raw({ type: () => true, limit: kanal.AUDIO_PART }), async (req, res) => {
  const row = await loadTask(req, res);
  if (!row) return;
  const n = Number(req.query.n); const i = Number(req.query.i);
  const maxParts = Math.ceil(kanal.AUDIO_MAX / kanal.AUDIO_PART);
  if (!Number.isInteger(n) || n < 1 || n > maxParts) return res.status(413).json({ error: `Ses en fazla ${kanal.AUDIO_MAX / 1048576} MB olabilir.` });
  if (!Number.isInteger(i) || i < 0 || i >= n) return res.status(400).json({ error: 'Geçersiz parça.' });
  const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!buf.length) return res.status(400).json({ error: 'Boş parça.' });
  if (i === 0 && !AUDIO_MAGIC(buf)) return res.status(400).json({ error: 'Yalnızca ses dosyası (MP3, WAV, OGG, M4A) gönderilebilir.' });
  if (i === 0 && tooMany('kns' + req.user.id, 40, HOUR)) return res.status(429).json({ error: 'Çok sık ses gönderdin. Biraz bekle.' });
  const name = str(req.query.ad).replace(/[^\w.\- ]/g, '').trim().slice(0, 80) || 'seslendirme.mp3';
  try {
    const out = await db.tx(async (c) => {
      if (i === 0) {
        await c.query('DELETE FROM forum.yt_audio_parts WHERE task_id = $1', [row.id]);
        await c.query(`INSERT INTO forum.yt_audio(task_id, name, parts, size, complete, updated_at) VALUES($1,$2,$3,0,FALSE,$4)
          ON CONFLICT (task_id) DO UPDATE SET name = EXCLUDED.name, parts = EXCLUDED.parts, size = 0, complete = FALSE, updated_at = EXCLUDED.updated_at`, [row.id, name, n, Date.now()]);
      } else {
        const [a] = await c.query('SELECT parts, complete FROM forum.yt_audio WHERE task_id = $1 FOR UPDATE', [row.id]);
        if (!a || a.parts !== n || a.complete) throw new kanal.KanalError('Ses gönderimi yarıda kalmış. Baştan gönder.');
      }
      await c.query('INSERT INTO forum.yt_audio_parts(task_id, idx, data) VALUES($1,$2,$3) ON CONFLICT (task_id, idx) DO UPDATE SET data = EXCLUDED.data', [row.id, i, buf]);
      if (i < n - 1) return { done: false };
      const [s] = await c.query('SELECT COUNT(*)::int AS k, COALESCE(SUM(length(data)), 0)::bigint AS size FROM forum.yt_audio_parts WHERE task_id = $1', [row.id]);
      if (s.k !== n) throw new kanal.KanalError('Bazı parçalar eksik. Baştan gönder.');
      await c.query('UPDATE forum.yt_audio SET complete = TRUE, size = $1, updated_at = $2 WHERE task_id = $3', [s.size, Date.now(), row.id]);
      return { done: true, size: Number(s.size) };
    });
    res.json(out.done ? { ...out, task: kanal.card(await one(kq.task, [row.id])) } : out);
  } catch (err) { kFail(res, err); }
});

// ---------- Ayarlar: Claude.ai bağlayıcısı ----------
async function settingsPage(req, res, extra = {}) {
  res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'same-origin' });
  const keys = await mcp.listKeys(req.user.id);
  await page(req, res, 'settings', {
    title: 'Ayarlar', keys, maxKeys: mcp.MAX_KEYS, tools: mcp.toolsFor(req.user), newUrl: null, error: null, notice: null, ...extra,
  }, null);
}
const SETTINGS_NOTICE = new Map([['iptal', 'Anahtar iptal edildi. O adresi kullanan bağlayıcı artık çalışmaz.'], ['sifirla', 'Tüm Claude anahtarların silindi. Yeni bir anahtar oluşturup bağlayıcıyı yeniden ekleyebilirsin.']]);
app.get('/ayarlar', requireUser, (req, res) => settingsPage(req, res, { notice: SETTINGS_NOTICE.get(req.query.durum) || null }));
app.post('/ayarlar/mcp-anahtar', requireUser, async (req, res) => {
  if (tooMany('mcpk' + req.user.id, 10, HOUR)) { res.status(429); return settingsPage(req, res, { error: 'Çok fazla anahtar oluşturdun. Biraz bekle.' }); }
  const key = await mcp.createKey(req.user.id, str(req.body.name));
  if (!key) { res.status(400); return settingsPage(req, res, { error: `En fazla ${mcp.MAX_KEYS} etkin anahtarın olabilir. Kullanmadığın birini iptal et.` }); }
  // Adres yalnızca bu yanıtta gösterilir; yönlendirme yapılmaz ki hiçbir yerde saklanmasın
  await settingsPage(req, res, { newUrl: `${res.locals.siteUrl}/mcp?token=${key}` });
});
app.post('/ayarlar/mcp-anahtar/:id/iptal', requireUser, async (req, res) => {
  await mcp.revokeKey(req.user.id, req.params.id);
  res.redirect('/ayarlar?durum=iptal');
});
app.post('/ayarlar/mcp-sifirla', requireUser, async (req, res) => {
  await mcp.revokeAll(req.user.id);
  res.redirect('/ayarlar?durum=sifirla');
});

// ---------- Çevrimiçi / üyeler / arama ----------
app.get('/cevrimici', async (req, res) => {
  await track(req, 'Çevrimiçi listesine bakıyor', '/cevrimici');
  const guestList = await all(q.onlineGuestList, [Date.now() - ONLINE_WINDOW]);
  await page(req, res, 'online', { title: 'Çevrimiçi', guestList }, null);
});

app.get('/uyeler', async (req, res) => {
  await page(req, res, 'members', { title: 'Üyeler', members: await all(q.members) }, 'Üye listesine bakıyor');
});

app.get('/uye/:name', async (req, res) => {
  const u = await one(q.profile, [req.params.name]);
  if (!u) return notFound(req, res);
  const seePending = isAdmin(req.user) || (!!req.user && req.user.id === u.id);
  const [threads, posts] = await Promise.all([all(q.userThreads, [u.id, seePending]), req.user ? all(q.userPosts, [u.id, seePending]) : []]);
  await page(req, res, 'profile', { title: u.username, u, threads, posts }, `Profil: ${u.username}`);
});

app.get('/profil/duzenle', requireUser, async (req, res) => {
  const u = await one(q.profile, [req.user.username]);
  await page(req, res, 'profile-edit', { title: 'Profili düzenle', form: { bio: u.bio, channel: u.channel }, error: null, saved: req.query.ok === '1', newPass: req.query.sifre === '1', linked: !!u.google_sub, justLinked: req.query.google === '1' }, 'Profilini düzenliyor');
});
app.post('/profil/duzenle', requireUser, async (req, res) => {
  const form = { bio: str(req.body.bio).trim().slice(0, 300), channel: str(req.body.channel).trim() };
  if (form.channel && !/^https:\/\/(www\.|m\.)?youtube\.com\/[\w@./?=&%-]+$/i.test(form.channel)) {
    const u = await one(q.profile, [req.user.username]);
    res.status(400);
    return page(req, res, 'profile-edit', { title: 'Profili düzenle', form, error: 'Kanal bağlantısı https://www.youtube.com/@kanaladi biçiminde olmalı.', saved: false, newPass: false, linked: !!u.google_sub, justLinked: false }, 'Profilini düzenliyor');
  }
  await all(q.updProfile, [form.bio, form.channel, req.user.id]);
  res.redirect('/profil/duzenle?ok=1');
});

app.get('/ara', async (req, res) => {
  const term = str(req.query.q).trim().slice(0, 80);
  let threads = [], users = [];
  if (term.length >= 2) {
    const like = '%' + term.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    [threads, users] = await Promise.all([all(q.search, [like, !!req.user]), all(q.searchUsers, [like])]);
  }
  res.locals.searchQ = term;
  await page(req, res, 'search', { title: term ? `"${term}" araması` : 'Arama', term, threads, users }, 'Arama yapıyor');
});

// ---------- Giriş / kayıt ----------
app.get('/giris', async (req, res) => {
  if (req.user) return res.redirect('/');
  const r = safeRedirect(req.query.r);
  await page(req, res, 'login', { title: 'Giriş yap', r, error: null, form: {}, membersOnly: /^\/(konu|mesaj)\/\d/.test(r) }, 'Giriş yapıyor');
});
app.post('/giris', async (req, res) => {
  const form = { username: str(req.body.username).trim() };
  const r = safeRedirect(req.body.r);
  if (tooMany('login:' + req.ip, 10, 10 * 60 * 1000)) {
    res.status(429);
    return page(req, res, 'login', { title: 'Giriş yap', r, form, error: 'Çok fazla deneme yaptın. 10 dakika sonra tekrar dene.' }, null);
  }
  const u = USERNAME_RE.test(form.username) ? await one(q.userByName, [form.username]) : null;
  if (!u || !checkPassword(str(req.body.password), u.pass)) {
    res.status(400);
    return page(req, res, 'login', { title: 'Giriş yap', r, form, error: 'Kullanıcı adı ya da şifre hatalı.' }, null);
  }
  await startSession(req, res, u.id);
  res.redirect(r);
});

const USERNAME_RE = /^[a-zA-Z0-9_.]{3,20}$/;
const USERNAME_ERR = 'Kullanıcı adı 3-20 karakter olmalı; harf, rakam, nokta ve alt çizgi kullanabilirsin.';
const NAME_TAKEN = 'Bu kullanıcı adı alınmış.';
const EMAIL_ERR = 'Geçerli bir e-posta adresi yaz.';
const passwordError = (pw, pw2) => (pw.length < 6 ? 'Şifre en az 6 karakter olmalı.' : pw !== pw2 ? 'Şifreler eşleşmiyor.' : null);
const REG_LIMIT = 'Bu bağlantıdan çok fazla kayıt yapıldı. Daha sonra tekrar dene.';

function createUser(username, { pass = null, googleSub = null }) {
  return db.tx(async (c) => {
    // İlk kayıt olan gerçek kullanıcı yönetici olur.
    await c.query('SELECT pg_advisory_xact_lock(712002)');
    const [{ c: n }] = await c.query(q.realUserCount);
    const [row] = await c.query(q.insUser, [username, pass, googleSub, n === 0 ? 'admin' : 'uye', Date.now()]);
    return row.id;
  });
}

app.get('/kayit', async (req, res) => {
  if (req.user) return res.redirect('/');
  await page(req, res, 'register', { title: 'Kayıt ol', error: null, form: {} }, 'Kayıt oluyor');
});
app.post('/kayit', async (req, res) => {
  const form = { username: str(req.body.username).trim(), email: str(req.body.email).trim() };
  const pw = str(req.body.password);
  // E-posta gönderimi kapalıyken adres istenmez
  const email = mail.enabled() ? mail.normalize(form.email) : '';
  const pwError = passwordError(pw, str(req.body.password2));
  let error = null;
  if (!USERNAME_RE.test(form.username)) error = USERNAME_ERR;
  else if (mail.enabled() && !email) error = EMAIL_ERR;
  else if (pwError) error = pwError;
  else if (await one(q.userByName, [form.username])) error = NAME_TAKEN;
  else if (tooMany('reg:' + req.ip, 5, 60 * 60 * 1000)) error = REG_LIMIT;
  if (error) {
    res.status(400);
    return page(req, res, 'register', { title: 'Kayıt ol', form, error }, null);
  }
  let id;
  try {
    id = await createUser(form.username, { pass: hashPassword(pw) });
  } catch (e) {
    if (e && e.code === '23505') {
      res.status(400);
      return page(req, res, 'register', { title: 'Kayıt ol', form, error: NAME_TAKEN }, null);
    }
    throw e;
  }
  await startSession(req, res, id);
  if (!email) return res.redirect('/');
  res.redirect('/profil/eposta?durum=' + (await sendVerify({ id, username: form.username }, email)));
});

// ---------- E-posta doğrulama ve şifre sıfırlama ----------
// Adres, gelen bağlantı açılana kadar hesaba yazılmaz; sıfırlama yalnızca doğrulanmış adrese gider.
const TOKEN_RE = /^[a-f0-9]{64}$/;
const tokenHash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const mailOnly = (req, res, next) => (mail.enabled() ? next() : notFound(req, res));
// Bağlantıdaki gizli anahtar önbelleğe ve başka sitelere sızmasın.
// "no-referrer" kullanılmaz: form gönderiminde Origin "null" olur ve kaynak denetiminden geçmez.
function privatePage(req, res, next) {
  res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'same-origin' });
  next();
}

// Saatlik sınır aşıldıysa null döner. Sınır veritabanında tutulur; sunucu örnekleri arasında ortaktır.
function createToken(kind, userId, email, ttl) {
  const token = crypto.randomBytes(32).toString('hex');
  return db.tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(712003)');
    const now = Date.now();
    const [{ c: n }] = await c.query(q.recentTokens, [kind, now - HOUR, userId, email]);
    if (n >= MAILS_PER_HOUR) return null;
    await c.query(q.insToken, [tokenHash(token), userId, kind, email, now, now + ttl]);
    return token;
  });
}

// Sonuç: gonderildi | sinir | hata
async function sendVerify(u, email) {
  try {
    const token = await createToken('verify', u.id, email, VERIFY_MS);
    if (!token) return 'sinir';
    await mail.send(email, 'ytconsole: e-posta adresini doğrula', `Merhaba ${u.username},

ytconsole hesabına bu e-posta adresini eklemek için bağlantıyı aç (24 saat geçerli):

${mail.siteUrl()}/eposta-dogrula?t=${token}

Bu isteği sen yapmadıysan bu e-postayı yok say.`);
    return 'gonderildi';
  } catch (e) {
    console.error('Doğrulama e-postası:', e.message);
    return 'hata';
  }
}
async function sendReset(email) {
  try {
    const u = await one(q.userByEmail, [email]);
    const token = u && await createToken('reset', u.id, email, RESET_MS);
    if (!token) return;
    await mail.send(email, 'ytconsole: şifreni sıfırla', `Merhaba ${u.username},

Yeni şifre belirlemek için bağlantıyı aç (30 dakika geçerli, tek kullanımlık):

${mail.siteUrl()}/sifre-sifirla?t=${token}

Bu isteği sen yapmadıysan bu e-postayı yok say; şifren değişmez.`);
  } catch (e) {
    console.error('Sıfırlama e-postası:', e.message);
  }
}

// Bu bölümdeki sayfalara konum etiketi verilmez: adresleri herkese açık çevrimiçi listesinde görünürdü
function forgotPage(req, res, status, data) {
  res.status(status);
  return page(req, res, 'forgot', { title: 'Şifremi unuttum', form: {}, error: null, sent: false, ...data }, null);
}
app.get('/sifremi-unuttum', (req, res) => forgotPage(req, res, 200));
app.post('/sifremi-unuttum', async (req, res) => {
  if (!mail.enabled()) return forgotPage(req, res, 503);
  const form = { email: str(req.body.email).trim() };
  const email = mail.normalize(form.email);
  if (!email) return forgotPage(req, res, 400, { form, error: EMAIL_ERR });
  if (tooMany('forgot:' + req.ip, 5, 15 * 60 * 1000)) {
    return forgotPage(req, res, 429, { form, error: 'Çok fazla istek gönderdin. 15 dakika sonra tekrar dene.' });
  }
  // Hesap olsa da olmasa da, gönderim başarısız olsa da aynı yanıt verilir
  await Promise.all([sendReset(email), new Promise((ok) => setTimeout(ok, mail.config.minMs))]);
  return forgotPage(req, res, 200, { sent: true });
});

const findToken = async (kind, t) => (TOKEN_RE.test(t) ? one(q.tokenByHash, [tokenHash(t), kind, Date.now()]) : null);
const badReset = (req, res) => forgotPage(req, res, 400, { error: 'Bu bağlantı geçersiz, kullanılmış ya da süresi dolmuş. Yeni bir bağlantı iste.' });
function resetPage(req, res, status, token, username, error) {
  res.status(status);
  return page(req, res, 'reset', { title: 'Yeni şifre belirle', token, username, error }, null);
}
app.get('/sifre-sifirla', privatePage, async (req, res) => {
  const t = str(req.query.t);
  const found = await findToken('reset', t);
  return found ? resetPage(req, res, 200, t, found.username, null) : badReset(req, res);
});
app.post('/sifre-sifirla', privatePage, async (req, res) => {
  const t = str(req.body.t);
  const pw = str(req.body.password);
  const found = await findToken('reset', t);
  if (!found) return badReset(req, res);
  const error = passwordError(pw, str(req.body.password2));
  if (error) return resetPage(req, res, 400, t, found.username, error);
  const pass = hashPassword(pw);
  const done = await db.tx(async (c) => {
    const [row] = await c.query(q.useToken, [tokenHash(t), 'reset', Date.now()]);
    if (!row) return false;
    await c.query(q.setPass, [pass, row.user_id]);
    await c.query(q.voidTokens, [row.user_id]);
    await c.query(q.delUserSessions, [row.user_id]); // şifreyi ele geçiren biri varsa oturumu kapanır
    return true;
  });
  if (!done) return badReset(req, res);
  await startSession(req, res, found.user_id);
  res.redirect('/profil/duzenle?sifre=1');
});

// Adresi yalnızca isteği yapan üye doğrulayabilir. Giriş yapmamışsa /giris?r=... adresine
// yönlendirilmez, form doğrudan gösterilir; yoksa anahtar çevrimiçi listesinde görünürdü.
app.get('/eposta-dogrula', mailOnly, privatePage, async (req, res) => {
  const t = str(req.query.t);
  if (!req.user) return loginError(req, res, 401, 'E-posta adresini doğrulamak için önce giriş yap.', TOKEN_RE.test(t) ? '/eposta-dogrula?t=' + t : '/');
  const found = await findToken('verify', t);
  if (!found) return fail(req, res, 400, 'Bu bağlantı geçersiz, kullanılmış ya da süresi dolmuş. "Profili düzenle" sayfasından yenisini isteyebilirsin.');
  if (found.user_id !== req.user.id) return fail(req, res, 403, 'Bu bağlantı başka bir hesap için. Doğru hesapla giriş yapıp tekrar dene.');
  let done;
  try {
    done = await db.tx(async (c) => {
      const [row] = await c.query(q.useToken, [tokenHash(t), 'verify', Date.now()]);
      if (!row) return false;
      await c.query(q.setEmail, [row.email, row.user_id]);
      await c.query(q.voidTokens, [row.user_id]); // önceki adrese gönderilen sıfırlama bağlantıları da geçersiz olur
      return true;
    });
  } catch (e) {
    if (e && e.code === '23505') return fail(req, res, 409, 'Bu e-posta adresi başka bir üyeye bağlı.');
    throw e;
  }
  if (!done) return fail(req, res, 400, 'Bu bağlantı daha önce kullanılmış.');
  res.redirect('/profil/eposta?durum=dogrulandi');
});

const EMAIL_STATUS = new Map([
  ['gonderildi', { ok: 'Doğrulama bağlantısı gönderildi. Gelen kutunu ve istenmeyen klasörünü kontrol et.' }],
  ['dogrulandi', { ok: 'E-posta adresin doğrulandı.' }],
  ['sinir', { error: 'Çok fazla doğrulama e-postası istendi. 1 saat sonra tekrar dene.' }],
  ['hata', { error: 'Doğrulama e-postası gönderilemedi. Daha sonra tekrar dene.' }],
]);
async function emailPage(req, res, status, form, msg) {
  const u = await one(q.userByName, [req.user.username]);
  res.status(status);
  return page(req, res, 'email', { title: 'E-posta adresi', form, email: u.email, hasPass: !!u.pass, ok: null, error: null, ...msg }, null);
}
app.get('/profil/eposta', mailOnly, requireUser, privatePage, (req, res) => emailPage(req, res, 200, {}, EMAIL_STATUS.get(req.query.durum)));
app.post('/profil/eposta', mailOnly, requireUser, privatePage, async (req, res) => {
  const form = { email: str(req.body.email).trim() };
  const email = mail.normalize(form.email);
  if (!email) return emailPage(req, res, 400, form, { error: EMAIL_ERR });
  if (tooMany('email:' + req.user.id, 10, 10 * 60 * 1000)) return emailPage(req, res, 429, form, { error: 'Çok fazla deneme yaptın. 10 dakika sonra tekrar dene.' });
  // Açık kalmış bir oturumla adres değiştirilip hesap ele geçirilemesin
  const u = await one(q.userByName, [req.user.username]);
  if (!checkPassword(str(req.body.password), u.pass)) return emailPage(req, res, 400, form, { error: 'Şifren hatalı.' });
  res.redirect('/profil/eposta?durum=' + (await sendVerify(u, email)));
});

// ---------- Google ile giriş ----------
// Akış: /giris/google -> Google -> /giris/google/donus
//   hesap bağlıysa oturum açılır; yeni kişiyse /kayit/google adımında kullanıcı adı seçer.
// Mevcut üye, giriş yaptıktan sonra profilinden (POST /profil/google) Google hesabını bağlar.
const FLOW_COOKIE = 'g_flow';
const SIGNUP_COOKIE = 'g_signup';
const googleOnly = (req, res, next) => (google.enabled() ? next() : notFound(req, res));

function startGoogle(req, res, extra) {
  const { url, cookie } = google.start(`${res.locals.siteUrl}/giris/google/donus`, extra);
  setCookie(res, FLOW_COOKIE, cookie, google.TTL_MS / 1000);
  res.set('Cache-Control', 'no-store').redirect(url);
}
function loginError(req, res, status, error, r = '/') {
  res.status(status);
  return page(req, res, 'login', { title: 'Giriş yap', r, form: {}, error }, null);
}

app.get('/giris/google', googleOnly, (req, res) => {
  const r = safeRedirect(req.query.r);
  if (req.user) return res.redirect(r);
  // Çerez boyutu sınırı (4 KB) aşılmasın
  return startGoogle(req, res, { r: r.length <= 500 ? r : '/' });
});

app.post('/profil/google', googleOnly, requireUser, (req, res) => startGoogle(req, res, { link: req.user.id }));

app.post('/kanallar/:id/gelir', googleOnly, requireAdmin, async (req, res) => {
  const c = await one(kq.channel, [toInt(req.params.id)]);
  if (!c?.yt_id) return notFound(req, res);
  startGoogle(req, res, { analytics: { board: c.id, id: c.yt_id, user: req.user.id } });
});

app.get('/giris/google/donus', googleOnly, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const flow = google.unseal('flow', req.cookies[FLOW_COOKIE]);
  setCookie(res, FLOW_COOKIE, '', 0); // tek kullanımlık
  if (!flow || !str(req.query.state) || req.query.state !== flow.state) {
    return loginError(req, res, 400, 'Google ile giriş isteğinin süresi doldu ya da geçersiz. Lütfen tekrar dene.');
  }
  if (flow.analytics) {
    const { id, user } = flow.analytics;
    if (!isAdmin(req.user) || req.user.id !== user) return notFound(req, res);
    const result = { id, user };
    try {
      if (req.query.error || !str(req.query.code)) throw new Error('Cancelled');
      const { token } = await google.finish(flow, req.query.code);
      result.report = await kanalProfile.report(id, token);
    } catch {
      result.error = 'Gelir raporu alınamadı. Kanal hesabını ve Analytics izinlerini kontrol edin.';
    }
    setCookie(res, 'kn_income', google.seal('income', result), google.TTL_MS / 1000);
    return res.redirect('/channels/' + id);
  }
  const r = safeRedirect(flow.r);
  const bad = (status, msg) => (flow.link ? fail(req, res, status, msg) : loginError(req, res, status, msg, r));
  if (req.query.error === 'access_denied') return bad(400, 'Google ile giriş iptal edildi.');
  if (req.query.error || !str(req.query.code)) return bad(400, 'Google ile giriş tamamlanamadı. Lütfen tekrar dene.');

  let who;
  try {
    who = await google.finish(flow, req.query.code);
  } catch (e) {
    console.error('Google ile giriş:', e.message);
    return bad(502, 'Google ile giriş tamamlanamadı. Lütfen tekrar dene.');
  }
  const owner = await one(q.userByGoogle, [who.sub]);

  if (flow.link) {
    // Akış sürerken oturum kapandıysa ya da başka hesaba geçildiyse bağlama
    if (!req.user || req.user.id !== flow.link) return bad(403, 'Oturumun değişti. Giriş yapıp tekrar dene.');
    const TAKEN = 'Bu Google hesabı başka bir üyeye bağlı.';
    if (owner && owner.id !== req.user.id) return bad(409, TAKEN);
    if (!owner) {
      try {
        if (!(await one(q.linkGoogle, [who.sub, req.user.id]))) return bad(409, 'Hesabına zaten başka bir Google hesabı bağlı.');
      } catch (e) {
        if (e && e.code === '23505') return bad(409, TAKEN);
        throw e;
      }
    }
    return res.redirect('/profil/duzenle?google=1');
  }

  if (owner) {
    await startSession(req, res, owner.id);
    return res.redirect(r);
  }
  setCookie(res, SIGNUP_COOKIE, google.seal('signup', { sub: who.sub, name: who.name.slice(0, 60), r }), google.TTL_MS / 1000);
  res.redirect('/kayit/google');
});

// Yeni Google kullanıcısı: herkese açık kullanıcı adını kendisi seçer
function suggestName(name) {
  const s = name.trim() ? h.slugify(name).replace(/-/g, '_').slice(0, 20) : '';
  return USERNAME_RE.test(s) ? s : '';
}
function pendingSignup(req, res, next) {
  if (req.user) return res.redirect('/');
  req.signup = google.unseal('signup', req.cookies[SIGNUP_COOKIE]);
  if (!req.signup) return loginError(req, res, 400, 'Google ile kayıt isteğinin süresi doldu. Lütfen tekrar dene.');
  res.set('Cache-Control', 'no-store');
  return next();
}

app.get('/kayit/google', googleOnly, pendingSignup, async (req, res) => {
  await page(req, res, 'register-google', { title: 'Kullanıcı adını seç', error: null, form: { username: suggestName(req.signup.name) } }, 'Kayıt oluyor');
});
app.post('/kayit/google', googleOnly, pendingSignup, async (req, res) => {
  const { sub, r } = req.signup;
  const form = { username: str(req.body.username).trim() };
  const alreadyLinked = () => {
    setCookie(res, SIGNUP_COOKIE, '', 0);
    return loginError(req, res, 409, 'Bu Google hesabıyla zaten kayıt olunmuş. "Google ile devam et" ile giriş yap.', r);
  };
  if (await one(q.userByGoogle, [sub])) return alreadyLinked();
  let error = null;
  if (!USERNAME_RE.test(form.username)) error = USERNAME_ERR;
  else if (await one(q.userByName, [form.username])) error = NAME_TAKEN;
  else if (tooMany('reg:' + req.ip, 5, 60 * 60 * 1000)) error = REG_LIMIT;
  let id;
  if (!error) {
    try {
      id = await createUser(form.username, { googleSub: sub });
    } catch (e) {
      if (!e || e.code !== '23505') throw e;
      if (await one(q.userByGoogle, [sub])) return alreadyLinked();
      error = NAME_TAKEN;
    }
  }
  if (error) {
    res.status(400);
    return page(req, res, 'register-google', { title: 'Kullanıcı adını seç', form, error }, null);
  }
  setCookie(res, SIGNUP_COOKIE, '', 0);
  await startSession(req, res, id);
  res.redirect(safeRedirect(r));
});

async function startSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await Promise.all([all(q.insSession, [token, userId, Date.now() + SESSION_MS]), all(q.delPresence, ['g' + req.vid])]);
  setCookie(res, 'sid', token, SESSION_MS / 1000);
}

app.post('/cikis', async (req, res) => {
  if (req.cookies.sid) await all(q.delSession, [req.cookies.sid]);
  if (req.user) await all(q.delPresence, ['u' + req.user.id]);
  setCookie(res, 'sid', '', 0);
  res.redirect('/');
});

// ---------- 404 / hata ----------
app.use((req, res) => notFound(req, res));
app.use(async (err, req, res, _next) => {
  console.error(err);
  if (res.headersSent) return;
  try {
    res.locals.user = res.locals.user || null;
    res.locals.h = h;
    res.locals.path = req.path;
    res.locals.searchQ = '';
    await fail(req, res, 500, 'Beklenmeyen bir hata oluştu. Lütfen tekrar dene.');
  } catch {
    res.status(500).type('text').send('Sunucu hatası: ' + dbHint(err));
  }
});

// Veritabanı bağlantı hatalarında şifre/adres göstermeden ipucu ver
function dbHint(err) {
  const code = (err && err.code) || '';
  const msg = (err && err.message) || '';
  if (/DATABASE_URL/.test(msg)) return msg;
  const hints = {
    ERR_INVALID_URL: 'DATABASE_URL geçerli bir veritabanı adresi değil. postgresql://postgres.xxxx:SIFRE@aws-...pooler.supabase.com:6543/postgres biçiminde olmalı (https://xxxx.supabase.co proje adresi ya da API anahtarı değil). Supabase > Connect > "Transaction pooler" adresini kopyala.',
    ENOTFOUND: 'Veritabanı sunucusu bulunamadı. Supabase > Connect > "Transaction pooler" adresini (pooler.supabase.com, port 6543) kullan.',
    ENETUNREACH: 'Veritabanına ulaşılamıyor (IPv6). Supabase > Connect > "Transaction pooler" adresini kullan.',
    ECONNREFUSED: 'Veritabanı bağlantıyı reddetti. Port 6543 olan "Transaction pooler" adresini kullan.',
    ETIMEDOUT: 'Veritabanı bağlantısı zaman aşımına uğradı. Supabase projesi duraklatılmış olabilir (Supabase panelinden "Restore").',
    '28P01': 'Veritabanı şifresi hatalı. [YOUR-PASSWORD] yerine doğru şifreyi yazdığından emin ol.',
    XX000: 'Supabase bağlantıyı kabul etmedi (kullanıcı adı postgres.<proje-id> biçiminde olmalı). Adresi Connect ekranından aynen kopyala.',
    '3D000': 'Veritabanı adı hatalı; adresin sonu /postgres olmalı.',
  };
  const hint = hints[code] || (/timeout/i.test(msg) ? hints.ETIMEDOUT : /password authentication/i.test(msg) ? hints['28P01'] : /Tenant or user not found/i.test(msg) ? hints.XX000 : null);
  return (hint || 'lütfen daha sonra tekrar dene.') + (code ? ` [kod: ${code}]` : '');
}

// Vercel bu dosyayı fonksiyon olarak kullanır; doğrudan çalıştırılınca sunucu başlar.
if (require.main === module) {
  app.listen(PORT, () => console.log(`ytconsole forum çalışıyor: http://localhost:${PORT}`));
}
module.exports = app;
