'use strict';

const DAY = 86400000;
const regions = { US: 'ABD', TR: 'Türkiye', GB: 'Birleşik Krallık', DE: 'Almanya', FR: 'Fransa', ES: 'İspanya', BR: 'Brezilya', CA: 'Kanada', IN: 'Hindistan', MX: 'Meksika', IT: 'İtalya' };
const languages = { en: 'İngilizce', tr: 'Türkçe', de: 'Almanca', fr: 'Fransızca', es: 'İspanyolca', pt: 'Portekizce', hi: 'Hintçe', it: 'İtalyanca', ar: 'Arapça' };

function progress(started, now = Date.now()) {
  if (!started) return null;
  const end = Number(started) + 5 * DAY;
  const left = Math.max(0, end - now);
  return { end, finished: !left, day: Math.min(5, 6 - Math.ceil(left / DAY)), percent: Math.floor(100 * (1 - left / (5 * DAY))) };
}

const yt = require('./kanalyt');
const normalize = s => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function rankTerms(terms, videos) {
  const sample = videos.map(v => ({
    fields: [v.title, ...(v.tags || [])].map(s => ' ' + normalize(s) + ' '),
    views: v.views,
  }));
  return terms.map(term => {
    const phrase = ' ' + normalize(term) + ' ';
    const hits = sample.filter(v => v.views != null && v.fields.some(f => f.includes(phrase)));
    return { term, count: hits.length, views: hits.reduce((sum, v) => sum + v.views, 0) };
  }).sort((a,b) => b.views - a.views || b.count - a.count);
}

module.exports = function warmupRoutes(app, { requireAdmin, adminApi, refreshStats, one, all, page, fail, thumb, tooMany, toInt, str }) {
  const path = '/kanallar/isitma';
  app.get('/api/kanal/:id/nis', adminApi, async (req, res) => {
    const region = str(req.query.region), lang = str(req.query.lang);
    if (!Object.hasOwn(regions, region) || !Object.hasOwn(languages, lang)) return res.sendStatus(400);
    const ch = await one('SELECT id,yt_id,stats,niche_cache FROM forum.yt_channels WHERE id=$1', [toInt(req.params.id)]);
    if (!ch) return res.sendStatus(404);
    if (!ch.yt_id) return res.json({ rows: [], note: 'Etiket önerileri için kanal panosundan YouTube kanalını bağla.' });
    const api = thumb.youtubeOn();
    let st = yt.parse(ch.stats);
    if (api && (!st?.at || st.source !== 'api' || Date.now() - st.at > yt.STALE)) {
      try { st = await refreshStats(ch) || st; } catch { /* Kayıtlı etiketleri kullan. */ }
    }
    const terms = [...new Map((st?.keywords || []).map(t => [normalize(t), t])).entries()]
      .filter(([key]) => key).map(([, term]) => term);
    if (!terms.length) return res.json({ rows: [], note: !api ? 'Etiketleri almak için YOUTUBE_API_KEY gerekli.'
      : st?.source === 'api' ? 'Kanal etiketi bulunamadı. Arama ifadesini elle girebilirsin.' : 'Kanal bilgileri alınamadı. Daha sonra tekrar dene.' });
    const key = JSON.stringify([ch.yt_id, terms, region, lang]);
    const cached = ch.niche_cache;
    if (cached?.key === key && Date.now() - cached.at < yt.STALE) return res.json(cached.result);
    const fallback = { rows: rankTerms(terms, []), note: 'İzlenme verisi alınamadı. Etiketler kanal sırasıyla gösteriliyor.' };
    if (!api || tooMany('niche' + req.user.id, 40, 3600000)) return res.json(fallback);
    let sample;
    try { sample = await yt.nicheSample(terms, region, lang, ch.yt_id); }
    catch { return res.json(fallback); }
    const rows = rankTerms(terms, sample);
    const note = rows[0].count
      ? 'Son 90 günde yayımlanan ' + sample.length + ' videoluk örneklemde başlık veya etiket eşleşmelerinin toplam izlenmesi. Arama hacmini göstermez.'
      : 'Eşleşen video bulunamadı. Etiketler kanal sırasıyla gösteriliyor.';
    const result = { rows, note };
    await one('UPDATE forum.yt_channels SET niche_cache=$1 WHERE id=$2 RETURNING id',
      [JSON.stringify({ key, at: Date.now(), result }), ch.id]);
    res.json(result);
  });
  app.get(path, requireAdmin, async (req, res) => {
    const channels = await all(`SELECT c.id,c.title,w.started,w.niche,w.region,w.lang,w.reviewed
      FROM forum.yt_channels c LEFT JOIN forum.yt_warmups w ON w.channel_id=c.id
      ORDER BY w.started DESC NULLS LAST,c.title,c.id`);
    const now = Date.now();
    for (const ch of channels) ch.plan = progress(ch.started, now);
    const current = channels.find(c => c.id === toInt(req.query.kanal)) || channels[0];
    const row = current?.plan && await one('SELECT videos FROM forum.yt_warmups WHERE channel_id=$1 AND started=$2', [current.id, current.started]);
    const videos = row ? JSON.parse(row.videos) : [];
    await page(req, res, 'isitma', { title: 'Kanal Isıtma', channels, now, current, videos, regions, languages, api: thumb.youtubeOn() }, null);
  });

  app.post(path, requireAdmin, async (req, res) => {
    const b = req.body || {};
    const id = toInt(b.id);
    const ch = await one('SELECT yt_id FROM forum.yt_channels WHERE id=$1', [id]);
    if (!ch) return fail(req, res, 404, 'Kanal bulunamadı.');
    const previous = await one('SELECT started FROM forum.yt_warmups WHERE channel_id=$1', [id]);
    if (String(previous?.started ?? '') !== str(b.started)) return fail(req, res, 409, 'Plan değişti. Sayfayı yenile.');
    if (b.action === 'start' && !previous) {
      const niche = str(b.niche).trim();
      const region = str(b.region), lang = str(b.lang);
      if (!niche || niche.length > 100 || !Object.hasOwn(regions, region) || !Object.hasOwn(languages, lang))
        return fail(req, res, 400, 'Niş, ülke ve dil seçimini kontrol et.');
      if (tooMany('warm' + req.user.id, 40, 3600000)) return fail(req, res, 429, 'Biraz sonra yeniden dene.');
      let videos = [];
      try {
        const results = await thumb.search(niche, { region, lang });
        videos = (results || []).filter(v => (!ch.yt_id || v.channelId !== ch.yt_id) && /^[\w-]{11}$/.test(v.id));
      } catch { /* Arama bağlantısıyla devam edilir. */ }
      await one(`INSERT INTO forum.yt_warmups(channel_id,started,niche,region,lang,videos)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING channel_id`, [id, Date.now(), niche, region, lang, JSON.stringify(videos)]);
    } else if (previous && b.action === 'reset') {
      await one('DELETE FROM forum.yt_warmups WHERE channel_id=$1 AND started=$2 RETURNING channel_id', [id, previous.started]);
    } else if (previous && ['done', 'undo'].includes(b.action) && /^[1-5]$/.test(str(b.day)) && Number(b.day) <= progress(previous.started).day) {
      const bit = 1 << (Number(b.day) - 1);
      await one(`UPDATE forum.yt_warmups SET reviewed=CASE WHEN $1 THEN reviewed | $2::int ELSE reviewed & ~$2::int END
        WHERE channel_id=$3 AND started=$4 RETURNING channel_id`, [b.action === 'done', bit, id, previous.started]);
    } else return fail(req, res, 400, 'Geçersiz işlem.');
    res.redirect(303, path + '?kanal=' + id);
  });
};
module.exports.progress = progress;

