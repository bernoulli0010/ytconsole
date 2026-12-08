'use strict';
// Claude.ai bağlayıcısı: forumu ve Kanallarım panolarını MCP (Model Context Protocol) aracı olarak sunar.
// Üye Ayarlar sayfasında kişisel bir anahtar oluşturur; anahtar adresin içinde gelir (?token=ytc_...)
// ya da "Authorization: Bearer ytc_..." başlığıyla. Sunucu durumsuzdur: her istek kendi başına yanıtlanır.
const crypto = require('crypto');
const db = require('./db');
const kanal = require('./kanal');
const h = require('./helpers');

const PREFIX = 'ytc_';
const MAX_KEYS = 5;                         // üye başına etkin anahtar
const FLOOD_MS = 15 * 1000;                 // server.js ile aynı: iki mesaj arası en az süre
const THREADS_PER_PAGE = 25;
const POSTS_PER_PAGE = 20;
const CALLS_PER_WINDOW = 300;               // anahtar başına, 10 dakikada
const WINDOW_MS = 10 * 60 * 1000;
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'ytconsole', title: 'ytconsole', version: '1.0.0' };

const str = (v) => (typeof v === 'string' ? v : '');
const toInt = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2147483647 ? n : 0; };
const isMod = (u) => !!u && (u.role === 'admin' || u.role === 'mod');
const isAdmin = (u) => !!u && u.role === 'admin';
const iso = (ms) => (ms ? new Date(Number(ms)).toISOString() : null);
const hashKey = (k) => crypto.createHash('sha256').update(k).digest('hex');

class ToolError extends Error {}

// ---------- Anahtarlar ----------
const kq = {
  list: 'SELECT id, hint, name, created_at, last_used FROM forum.mcp_keys WHERE user_id = $1 ORDER BY id DESC',
  count: 'SELECT COUNT(*)::int AS c FROM forum.mcp_keys WHERE user_id = $1',
  ins: 'INSERT INTO forum.mcp_keys(user_id, hash, hint, name, created_at) VALUES($1,$2,$3,$4,$5) RETURNING id',
  del: 'DELETE FROM forum.mcp_keys WHERE id = $1 AND user_id = $2 RETURNING id',
  delAll: 'DELETE FROM forum.mcp_keys WHERE user_id = $1',
  byHash: `SELECT k.id AS key_id, k.last_used, u.id, u.username, u.role FROM forum.mcp_keys k JOIN forum.users u ON u.id = k.user_id
    WHERE k.hash = $1 AND (u.pass IS NOT NULL OR u.google_sub IS NOT NULL OR u.role = 'admin')`,
  used: 'UPDATE forum.mcp_keys SET last_used = $1 WHERE id = $2',
};

const listKeys = (userId) => db.query(kq.list, [userId]);
const cleanName = (v) => str(v).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Claude MCP Anahtarı';

// Yeni anahtar üretir; düz hâli yalnızca burada döner, veritabanına özeti yazılır.
// Sınır doluysa null döner.
function createKey(userId, name) {
  const key = PREFIX + crypto.randomBytes(24).toString('hex');
  return db.tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(712004)');
    const [{ c: n }] = await c.query(kq.count, [userId]);
    if (n >= MAX_KEYS) return null;
    await c.query(kq.ins, [userId, hashKey(key), key.slice(PREFIX.length, PREFIX.length + 6), cleanName(name), Date.now()]);
    return key;
  });
}
const revokeKey = async (userId, id) => !!(await db.one(kq.del, [toInt(id), userId]));
const revokeAll = (userId) => db.query(kq.delAll, [userId]);

async function userForKey(key) {
  if (!/^ytc_[a-f0-9]{48}$/.test(key)) return null;
  const row = await db.one(kq.byHash, [hashKey(key)]);
  if (!row) return null;
  // Son kullanım en fazla dakikada bir yazılır
  if (!row.last_used || Date.now() - row.last_used > 60 * 1000) await db.query(kq.used, [Date.now(), row.key_id]);
  return { id: row.id, username: row.username, role: row.role, keyId: row.key_id };
}

// ---------- Forum sorguları ----------
const T_COLS = `t.id, t.title, t.created_at, t.last_post_at, t.reply_count, t.views, t.pinned, t.locked, t.approved, t.user_id,
  u.username AS author, lu.username AS last_user, c.slug AS cat_slug, c.name AS cat_name
  FROM forum.threads t JOIN forum.users u ON u.id = t.user_id LEFT JOIN forum.users lu ON lu.id = t.last_post_user
  JOIN forum.categories c ON c.id = t.category_id`;
const fq = {
  categories: `SELECT c.slug, c.name, c.icon, c.description, s.name AS section,
      (SELECT COUNT(*)::int FROM forum.threads t WHERE t.category_id = c.id AND t.approved = 1) AS threads
    FROM forum.categories c JOIN forum.sections s ON s.id = c.section_id ORDER BY s.sort, c.sort`,
  category: 'SELECT id, slug, name FROM forum.categories WHERE slug = $1',
  latest: `SELECT ${T_COLS} WHERE t.approved = 1 AND ($1::int IS NULL OR t.category_id = $1)
    ORDER BY CASE WHEN $1::int IS NULL THEN 0 ELSE t.pinned END DESC, t.last_post_at DESC LIMIT $2 OFFSET $3`,
  countLatest: 'SELECT COUNT(*)::int AS c FROM forum.threads t WHERE t.approved = 1 AND ($1::int IS NULL OR t.category_id = $1)',
  search: `SELECT ${T_COLS} WHERE t.approved = 1 AND (t.title ILIKE $1 OR EXISTS(SELECT 1 FROM forum.posts p WHERE p.thread_id = t.id AND p.body ILIKE $1))
    ORDER BY t.last_post_at DESC LIMIT 30`,
  thread: `SELECT ${T_COLS} WHERE t.id = $1`,
  countPosts: 'SELECT COUNT(*)::int AS c FROM forum.posts WHERE thread_id = $1',
  posts: `SELECT p.id, p.body, p.created_at, p.edited_at, u.username, u.role,
      (SELECT COUNT(*)::int FROM forum.likes l WHERE l.post_id = p.id) AS likes
    FROM forum.posts p JOIN forum.users u ON u.id = p.user_id WHERE p.thread_id = $1 ORDER BY p.id LIMIT $2 OFFSET $3`,
  lastPost: 'SELECT MAX(created_at) AS t FROM forum.posts WHERE user_id = $1',
  insThread: 'INSERT INTO forum.threads(category_id, user_id, title, created_at, last_post_at, last_post_user, approved) VALUES($1,$2,$3,$4,$4,$2,$5) RETURNING id',
  insPost: 'INSERT INTO forum.posts(thread_id, user_id, body, created_at) VALUES($1,$2,$3,$4) RETURNING id',
  recompute: `UPDATE forum.threads t SET
      reply_count = (SELECT COUNT(*) - 1 FROM forum.posts WHERE thread_id = t.id),
      last_post_at = COALESCE((SELECT MAX(created_at) FROM forum.posts WHERE thread_id = t.id), t.created_at),
      last_post_user = (SELECT user_id FROM forum.posts WHERE thread_id = t.id ORDER BY id DESC LIMIT 1)
    WHERE t.id = $1`,
};
const canSee = (t, u) => !!t.approved || isAdmin(u) || u.id === t.user_id;
const threadOut = (t, base) => ({
  id: t.id, baslik: t.title, kategori: t.cat_slug, yazar: t.author, cevap: t.reply_count, goruntulenme: t.views,
  son_mesaj: iso(t.last_post_at), son_yazan: t.last_user, sabit: !!t.pinned, kilitli: !!t.locked,
  ...(t.approved ? {} : { onay_bekliyor: true }), adres: base + h.threadUrl(t),
});

async function floodCheck(u) {
  if (isMod(u)) return;
  const last = (await db.one(fq.lastPost, [u.id])).t;
  if (last && Date.now() - last < FLOOD_MS) throw new ToolError(`Çok hızlı yazıyorsun. ${Math.ceil((FLOOD_MS - (Date.now() - last)) / 1000)} sn sonra tekrar dene.`);
}
function cleanBody(v) {
  const b = str(v).replace(/\r/g, '').trim();
  if (b.length < 2) throw new ToolError('Mesaj çok kısa.');
  if (b.length > 10000) throw new ToolError('Mesaj en fazla 10.000 karakter olabilir.');
  return b;
}

// ---------- Kanallarım sorguları ----------
const yq = {
  channels: `SELECT c.id, c.title, c.yt_id, c.subscribers, (SELECT COALESCE(json_object_agg(stage, n), '{}')::text FROM
      (SELECT stage, COUNT(*)::int AS n FROM forum.yt_tasks WHERE channel_id = c.id GROUP BY stage) z) AS counts
    FROM forum.yt_channels c ORDER BY c.sort, c.id`,
  channel: 'SELECT id, title FROM forum.yt_channels WHERE id = $1',
  tasks: `SELECT id, channel_id, title, stage, sort, script, voice, seo, publish, thumb_url, thumb_data IS NOT NULL AS has_thumb, updated_at
    FROM forum.yt_tasks WHERE channel_id = $1 ORDER BY sort, id`,
  task: `SELECT id, channel_id, title, stage, sort, script, voice, seo, publish, thumb_url, thumb_data IS NOT NULL AS has_thumb, updated_at
    FROM forum.yt_tasks WHERE id = $1`,
  insTask: `INSERT INTO forum.yt_tasks(channel_id, title, stage, sort, created_at, updated_at)
    VALUES($1,$2,$3,(SELECT COALESCE(MAX(sort), 0) + 1 FROM forum.yt_tasks WHERE channel_id = $1 AND stage = $3),$4,$4) RETURNING id`,
  updTask: 'UPDATE forum.yt_tasks SET title = $1, script = $2, seo = $3, updated_at = $4 WHERE id = $5',
  move: `UPDATE forum.yt_tasks SET stage = $1, updated_at = $2,
    sort = (SELECT COALESCE(MAX(sort), 0) + 1 FROM forum.yt_tasks WHERE channel_id = $3 AND stage = $1 AND id <> $4) WHERE id = $4`,
};
const STAGE_HELP = kanal.STAGES.map((s) => `${s.id} (${s.name})`).join(', ');
const stageName = (id) => (kanal.STAGES.find((s) => s.id === id) || {}).name || id;
const cardSummary = (t) => ({ id: t.id, baslik: t.title, asama: t.stage, asama_adi: stageName(t.stage), biten: t.done, guncellendi: iso(t.updatedAt) });
const cardFull = (t, base) => ({
  ...cardSummary(t), kanal_id: t.channelId, senaryo: t.script,
  seo: { aciklama: t.seo.description, etiketler: t.seo.tags, hashtagler: t.seo.hashtags },
  ses: { hazir: t.voice.ready || !!t.voice.audioUrl, ses_adi: t.voice.voiceName || null },
  kapak: t.hasThumb || t.thumbUrl ? (t.thumbUrl || 'yüklü görsel') : null,
  yayin: { video: t.publish.videoUrl || null, tarih: iso(t.publish.at) },
  pano: `${base}/kanallar/${t.channelId}`,
});
async function loadCard(raw) {
  const row = toInt(raw) && await db.one(yq.task, [toInt(raw)]);
  if (!row) throw new ToolError('Kart bulunamadı. Kart numarasını kanal_panosu aracıyla kontrol et.');
  return kanal.card(row);
}

// ---------- Araçlar ----------
const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

const TOOLS = [
  {
    name: 'baglanti_kontrol', title: 'Bağlantıyı kontrol et', annotations: READ,
    description: 'ytconsole bağlantısının çalıştığını doğrular; bağlı üyenin adını, rolünü ve kullanabileceği araçları döner. "Bağlı mıyız?" sorusunda bunu çağır.',
    inputSchema: S({}),
    run: async (u, a, ctx) => ({
      bagli: true, site: ctx.base, uye: u.username, rol: u.role,
      araclar: toolsFor(u).map((t) => t.name),
    }),
  },
  {
    name: 'forum_kategoriler', title: 'Forum kategorileri', annotations: READ,
    description: 'ytconsole forumundaki tüm kategorileri (kısa ad, başlık, açıklama, konu sayısı) listeler. Konu açarken "kategori" alanına buradaki kısa adı (slug) ver.',
    inputSchema: S({}),
    run: async () => ({ kategoriler: (await db.query(fq.categories)).map((c) => ({ kisa_ad: c.slug, ad: c.name, bolum: c.section, aciklama: c.description, konu: c.threads })) }),
  },
  {
    name: 'forum_son_konular', title: 'Son konular', annotations: READ,
    description: `Forumda en son hareket gören konuları listeler (sayfa başına ${THREADS_PER_PAGE}). İsteğe bağlı olarak tek bir kategoriyle sınırlanır.`,
    inputSchema: S({
      kategori: { type: 'string', description: 'Kategorinin kısa adı (ör. seo, thumbnail). Boş bırakılırsa tüm forum.' },
      sayfa: { type: 'integer', minimum: 1, description: 'Sayfa numarası, 1\'den başlar.' },
    }),
    run: async (u, a, ctx) => {
      let catId = null;
      if (str(a.kategori)) {
        const c = await db.one(fq.category, [str(a.kategori).trim()]);
        if (!c) throw new ToolError('Böyle bir kategori yok. forum_kategoriler aracıyla kısa adları gör.');
        catId = c.id;
      }
      const total = (await db.one(fq.countLatest, [catId])).c;
      const pages = Math.max(1, Math.ceil(total / THREADS_PER_PAGE));
      const p = Math.min(toInt(a.sayfa) || 1, pages);
      const rows = await db.query(fq.latest, [catId, THREADS_PER_PAGE, (p - 1) * THREADS_PER_PAGE]);
      return { sayfa: p, toplam_sayfa: pages, toplam_konu: total, konular: rows.map((t) => threadOut(t, ctx.base)) };
    },
  },
  {
    name: 'forum_ara', title: 'Forumda ara', annotations: READ,
    description: 'Konu başlıklarında ve mesaj metinlerinde arar; en yeni 30 eşleşen konuyu döner.',
    inputSchema: S({ sorgu: { type: 'string', minLength: 2, maxLength: 100, description: 'Aranacak kelime ya da ifade.' } }, ['sorgu']),
    run: async (u, a, ctx) => {
      const s = str(a.sorgu).trim().slice(0, 100);
      if (s.length < 2) throw new ToolError('En az 2 karakter yaz.');
      const rows = await db.query(fq.search, ['%' + s.replace(/[\\%_]/g, '\\$&') + '%']);
      return { sorgu: s, sonuc: rows.length, konular: rows.map((t) => threadOut(t, ctx.base)) };
    },
  },
  {
    name: 'forum_konu_oku', title: 'Konuyu oku', annotations: READ,
    description: `Bir konunun mesajlarını sırayla döner (sayfa başına ${POSTS_PER_PAGE} mesaj).`,
    inputSchema: S({
      konu_id: { type: 'integer', minimum: 1, description: 'Konu numarası (konu adresindeki /konu/123-... sayısı).' },
      sayfa: { type: 'integer', minimum: 1 },
    }, ['konu_id']),
    run: async (u, a, ctx) => {
      const t = toInt(a.konu_id) && await db.one(fq.thread, [toInt(a.konu_id)]);
      if (!t || !canSee(t, u)) throw new ToolError('Konu bulunamadı.');
      const total = (await db.one(fq.countPosts, [t.id])).c;
      const pages = Math.max(1, Math.ceil(total / POSTS_PER_PAGE));
      const p = Math.min(toInt(a.sayfa) || 1, pages);
      const posts = await db.query(fq.posts, [t.id, POSTS_PER_PAGE, (p - 1) * POSTS_PER_PAGE]);
      return {
        konu: threadOut(t, ctx.base), sayfa: p, toplam_sayfa: pages, toplam_mesaj: total,
        mesajlar: posts.map((m) => ({ id: m.id, yazar: m.username, rol: h.roleLabel ? h.roleLabel(m.role) : m.role, tarih: iso(m.created_at), duzenlendi: !!m.edited_at, faydali: m.likes, metin: m.body })),
      };
    },
  },
  {
    name: 'forum_konu_ac', title: 'Yeni konu aç', annotations: WRITE,
    description: 'Bağlı üyenin adına yeni bir konu açar. Üyelerin konuları yönetici onayına düşer; yönetici ve moderatörlerinki hemen yayınlanır. Göndermeden önce metni kullanıcıya göster ve onayını al.',
    inputSchema: S({
      kategori: { type: 'string', description: 'Kategorinin kısa adı (forum_kategoriler).' },
      baslik: { type: 'string', minLength: 5, maxLength: 120 },
      mesaj: { type: 'string', minLength: 2, maxLength: 10000, description: 'İlk mesaj. Satır başına > koyarak alıntı yapılır; YouTube bağlantıları gömülür.' },
    }, ['kategori', 'baslik', 'mesaj']),
    run: async (u, a, ctx) => {
      const cat = await db.one(fq.category, [str(a.kategori).trim()]);
      if (!cat) throw new ToolError('Böyle bir kategori yok. forum_kategoriler aracıyla kısa adları gör.');
      if (cat.slug === 'duyurular' && !isMod(u)) throw new ToolError('Duyurular kategorisine sadece yöneticiler konu açabilir.');
      const title = str(a.baslik).trim().replace(/\s+/g, ' ');
      if (title.length < 5 || title.length > 120) throw new ToolError('Başlık 5 ile 120 karakter arasında olmalı.');
      const body = cleanBody(a.mesaj);
      await floodCheck(u);
      const now = Date.now();
      const approved = isMod(u) ? 1 : 0;
      const id = await db.tx(async (c) => {
        const [{ id: tid }] = await c.query(fq.insThread, [cat.id, u.id, title, now, approved]);
        await c.query(fq.insPost, [tid, u.id, body, now]);
        return tid;
      });
      return { acildi: true, konu_id: id, onay_bekliyor: !approved, adres: ctx.base + h.threadUrl({ id, title }) };
    },
  },
  {
    name: 'forum_cevap_yaz', title: 'Konuya cevap yaz', annotations: WRITE,
    description: 'Bağlı üyenin adına bir konuya cevap yazar. Göndermeden önce metni kullanıcıya göster ve onayını al.',
    inputSchema: S({
      konu_id: { type: 'integer', minimum: 1 },
      mesaj: { type: 'string', minLength: 2, maxLength: 10000 },
    }, ['konu_id', 'mesaj']),
    run: async (u, a, ctx) => {
      const t = toInt(a.konu_id) && await db.one(fq.thread, [toInt(a.konu_id)]);
      if (!t || !canSee(t, u)) throw new ToolError('Konu bulunamadı.');
      if (!t.approved) throw new ToolError('Bu konu onay bekliyor. Yayınlanmadan cevap yazılamaz.');
      if (t.locked && !isMod(u)) throw new ToolError('Bu konu kilitli, cevap yazılamaz.');
      const body = cleanBody(a.mesaj);
      await floodCheck(u);
      const pid = await db.tx(async (c) => {
        const [{ id }] = await c.query(fq.insPost, [t.id, u.id, body, Date.now()]);
        await c.query(fq.recompute, [t.id]);
        return id;
      });
      return { yazildi: true, mesaj_id: pid, adres: `${ctx.base}/mesaj/${pid}` };
    },
  },

  // Yalnızca yönetici: Kanallarım
  {
    name: 'kanal_listesi', title: 'Kanallarım', admin: true, annotations: READ,
    description: 'Kanallarım bölümündeki YouTube kanallarını ve her kanalın panosunda hangi aşamada kaç kart olduğunu listeler.',
    inputSchema: S({}),
    run: async (u, a, ctx) => ({
      asamalar: kanal.STAGES.map((s) => ({ id: s.id, ad: s.name })),
      kanallar: (await db.query(yq.channels)).map((c) => {
        let counts = {};
        try { counts = JSON.parse(c.counts) || {}; } catch { /* yoksay */ }
        return { id: c.id, ad: c.title, youtube_id: c.yt_id, abone: c.subscribers, kartlar: counts, pano: `${ctx.base}/kanallar/${c.id}` };
      }),
    }),
  },
  {
    name: 'kanal_panosu', title: 'Kanal panosu', admin: true, annotations: READ,
    description: 'Bir kanalın iş panosundaki kartları (videoları) aşamalarıyla listeler. Senaryo ve SEO metni için kart_oku aracını kullan.',
    inputSchema: S({ kanal_id: { type: 'integer', minimum: 1 } }, ['kanal_id']),
    run: async (u, a) => {
      const c = toInt(a.kanal_id) && await db.one(yq.channel, [toInt(a.kanal_id)]);
      if (!c) throw new ToolError('Kanal bulunamadı. kanal_listesi aracıyla numaraları gör.');
      return { kanal: { id: c.id, ad: c.title }, kartlar: (await db.query(yq.tasks, [c.id])).map(kanal.card).map(cardSummary) };
    },
  },
  {
    name: 'kart_oku', title: 'Kartı oku', admin: true, annotations: READ,
    description: 'Bir video kartının tamamını döner: başlık, aşama, senaryo, SEO açıklaması, etiketler, hashtagler, ses, kapak ve yayın bilgisi.',
    inputSchema: S({ kart_id: { type: 'integer', minimum: 1 } }, ['kart_id']),
    run: async (u, a, ctx) => cardFull(await loadCard(a.kart_id), ctx.base),
  },
  {
    name: 'kart_olustur', title: 'Yeni kart (video) ekle', admin: true, annotations: WRITE,
    description: `Bir kanalın panosuna yeni bir video kartı ekler. Aşama: ${STAGE_HELP}. Varsayılan script.`,
    inputSchema: S({
      kanal_id: { type: 'integer', minimum: 1 },
      baslik: { type: 'string', minLength: 1, maxLength: kanal.MAX.title, description: 'Video adı.' },
      asama: { type: 'string', enum: kanal.STAGE_IDS },
    }, ['kanal_id', 'baslik']),
    run: async (u, a, ctx) => {
      const c = toInt(a.kanal_id) && await db.one(yq.channel, [toInt(a.kanal_id)]);
      if (!c) throw new ToolError('Kanal bulunamadı. kanal_listesi aracıyla numaraları gör.');
      const title = kanal.cleanTitle(a.baslik);
      if (!title) throw new ToolError('Kartın başlığını (video adını) yaz.');
      const stage = kanal.STAGE_IDS.includes(a.asama) ? a.asama : 'script';
      const r = await db.one(yq.insTask, [c.id, title, stage, Date.now()]);
      return cardFull(kanal.card(await db.one(yq.task, [r.id])), ctx.base);
    },
  },
  {
    name: 'kart_guncelle', title: 'Kartı güncelle', admin: true, annotations: WRITE,
    description: 'Bir video kartının başlığını, senaryosunu ya da SEO alanlarını yazar. Yalnızca verilen alanlar değişir; verilen alan eskisinin yerine geçer.',
    inputSchema: S({
      kart_id: { type: 'integer', minimum: 1 },
      baslik: { type: 'string', maxLength: kanal.MAX.title },
      senaryo: { type: 'string', maxLength: kanal.MAX.script, description: 'Seslendirilecek video metninin tamamı.' },
      aciklama: { type: 'string', maxLength: kanal.MAX.desc, description: 'YouTube açıklaması.' },
      etiketler: { type: 'array', items: { type: 'string' }, description: 'YouTube etiketleri (toplam en fazla 500 karakter).' },
      hashtagler: { type: 'array', items: { type: 'string' }, description: 'En fazla 15 hashtag.' },
    }, ['kart_id']),
    run: async (u, a, ctx) => {
      const t = await loadCard(a.kart_id);
      const title = a.baslik !== undefined ? kanal.cleanTitle(a.baslik) : t.title;
      if (!title) throw new ToolError('Başlık boş olamaz.');
      const script = a.senaryo !== undefined ? str(a.senaryo).replace(/\r/g, '').slice(0, kanal.MAX.script) : t.script;
      const seo = kanal.cleanSeo({
        description: a.aciklama !== undefined ? a.aciklama : t.seo.description,
        tags: a.etiketler !== undefined ? a.etiketler : t.seo.tags,
        hashtags: a.hashtagler !== undefined ? a.hashtagler : t.seo.hashtags,
      });
      await db.query(yq.updTask, [title, script, JSON.stringify(seo), Date.now(), t.id]);
      return cardFull(kanal.card(await db.one(yq.task, [t.id])), ctx.base);
    },
  },
  {
    name: 'kart_tasi', title: 'Kartı başka aşamaya taşı', admin: true, annotations: WRITE,
    description: `Kartı panoda başka bir sütuna (aşamaya) taşır; sütunun sonuna eklenir. Aşamalar: ${STAGE_HELP}.`,
    inputSchema: S({ kart_id: { type: 'integer', minimum: 1 }, asama: { type: 'string', enum: kanal.STAGE_IDS } }, ['kart_id', 'asama']),
    run: async (u, a, ctx) => {
      const t = await loadCard(a.kart_id);
      if (!kanal.STAGE_IDS.includes(a.asama)) throw new ToolError('Geçersiz aşama. Şunlardan biri olmalı: ' + kanal.STAGE_IDS.join(', '));
      await db.query(yq.move, [a.asama, Date.now(), t.channelId, t.id]);
      return cardFull(kanal.card(await db.one(yq.task, [t.id])), ctx.base);
    },
  },
];

const toolsFor = (u) => TOOLS.filter((t) => !t.admin || isAdmin(u));
const toolInfo = (t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: { title: t.title, ...t.annotations } });

// ---------- JSON-RPC ----------
const calls = new Map();
function tooMany(keyId) {
  const now = Date.now();
  const list = (calls.get(keyId) || []).filter((t) => t > now - WINDOW_MS);
  list.push(now);
  calls.set(keyId, list);
  if (calls.size > 5000) calls.clear();
  return list.length > CALLS_PER_WINDOW;
}

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const err = (id, code, message) => ({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } });
const text = (data, isError) => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }], ...(isError ? { isError: true } : {}) });

async function handleOne(msg, u, ctx) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return err(msg && msg.id, -32600, 'Geçersiz istek');
  const isNote = msg.id === undefined || msg.id === null;
  if (isNote) return null; // notifications/initialized vb.: yanıt verilmez
  const p = msg.params && typeof msg.params === 'object' ? msg.params : {};
  switch (msg.method) {
    case 'initialize': {
      const v = VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[1];
      return ok(msg.id, {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: `ytconsole, YouTube içerik üreticilerinin Türkçe forumu. Bağlı üye: ${u.username} (${u.role}). `
          + 'Forumu okumak ve aramak serbesttir; konu açmadan ya da cevap yazmadan önce metni kullanıcıya göster ve onayını al.'
          + (isAdmin(u) ? ' Yönetici olduğu için Kanallarım panolarındaki video kartlarını da okuyup güncelleyebilirsin.' : ''),
      });
    }
    case 'ping': return ok(msg.id, {});
    case 'tools/list': return ok(msg.id, { tools: toolsFor(u).map(toolInfo) });
    case 'tools/call': {
      const tool = toolsFor(u).find((t) => t.name === p.name);
      if (!tool) return err(msg.id, -32602, `Bilinmeyen araç: ${str(p.name)}`);
      if (tooMany(u.keyId)) return ok(msg.id, text('Çok fazla istek yapıldı. Birkaç dakika bekleyip tekrar dene.', true));
      const args = p.arguments && typeof p.arguments === 'object' ? p.arguments : {};
      try {
        return ok(msg.id, text(await tool.run(u, args, ctx)));
      } catch (e) {
        if (e instanceof ToolError) return ok(msg.id, text(e.message, true));
        console.error('mcp:', tool.name, e && e.message);
        return ok(msg.id, text('Beklenmeyen bir hata oldu. Biraz sonra tekrar dene.', true));
      }
    }
    case 'resources/list': return ok(msg.id, { resources: [] });
    case 'prompts/list': return ok(msg.id, { prompts: [] });
    default: return err(msg.id, -32601, `Desteklenmeyen yöntem: ${msg.method}`);
  }
}

function keyFrom(req) {
  const auth = str(req.headers.authorization);
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  return m ? m[1] : str(req.query.token);
}

// POST /mcp — gövde ham metin olarak gelir (bozuk JSON'da HTML hata sayfası yerine JSON-RPC hatası dönsün)
async function handler(req, res) {
  try { await serve(req, res); } catch (e) {
    console.error('mcp:', e && e.message);
    if (!res.headersSent) res.status(500).json(err(null, -32603, 'Sunucu hatası. Biraz sonra tekrar dene.'));
  }
}
async function serve(req, res) {
  res.set('Cache-Control', 'no-store');
  await db.init();
  const u = await userForKey(keyFrom(req));
  if (!u) return res.status(401).json(err(null, -32001, 'Geçersiz ya da iptal edilmiş anahtar. ytconsole > Ayarlar sayfasından yeni bir anahtar oluştur ve bağlayıcıyı yeni adresle ekle.'));
  let body;
  try { body = JSON.parse(str(req.body) || 'null'); } catch { return res.status(400).json(err(null, -32700, 'JSON çözümlenemedi')); }
  const ctx = { base: `${req.protocol}://${req.get('host')}` };
  if (Array.isArray(body)) {
    if (!body.length || body.length > 20) return res.status(400).json(err(null, -32600, 'Geçersiz toplu istek'));
    const out = (await Promise.all(body.map((m) => handleOne(m, u, ctx)))).filter(Boolean);
    return out.length ? res.json(out) : res.status(202).end();
  }
  const out = await handleOne(body, u, ctx);
  return out ? res.json(out) : res.status(202).end();
}

module.exports = { handler, createKey, listKeys, revokeKey, revokeAll, TOOLS, toolsFor, MAX_KEYS, PREFIX };
