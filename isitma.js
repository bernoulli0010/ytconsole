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

module.exports = function warmupRoutes(app, { requireAdmin, one, all, page, fail, thumb, tooMany, toInt, str }) {
  const path = '/kanallar/isitma';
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

