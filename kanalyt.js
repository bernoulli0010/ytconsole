'use strict';
// Kanallarım: bir YouTube kanalının bilgi kartı (abone, izlenme, video sayısı, ülke,
// açılış tarihi, son videolar ve "çıkış oranı").
// YOUTUBE_API_KEY varsa YouTube Data API kullanılır (3 birim kota). Yoksa kanalın herkese açık
// RSS akışı okunur: o zaman abone, toplam izlenme, ülke ve süre bilgisi gelmez.

const key = () => (process.env.YOUTUBE_API_KEY || '').trim();
const RECENT = 12; // çıkış oranı ve video listesi için bakılan son video sayısı

const IMG = /^https:\/\/([a-z0-9-]+\.)*(ggpht|googleusercontent|ytimg)\.com\//;
const img = (u) => (typeof u === 'string' && IMG.test(u) ? u.slice(0, 500) : '');
const int = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null; };
const time = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
const text = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);

async function get(url, type) {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) { const e = new Error('YouTube isteği başarısız: ' + res.status); e.status = res.status; throw e; }
  return type === 'text' ? res.text() : res.json();
}
const yt = (path, params) => get(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key: key() })}`);

// "PT1H2M3S" → saniye
function seconds(iso) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso || ''));
  if (!m) return null;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

// Son videolarda en çok izlenenin, ortanca izlenmeye oranı (ör. 2.6x)
function outlier(videos) {
  const v = videos.map((x) => x.views).filter((n) => n !== null).sort((a, b) => a - b);
  if (v.length < 3) return null;
  const mid = v.length >> 1;
  const median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  if (!median) return null;
  return Math.round((v[v.length - 1] / median) * 10) / 10;
}

function finish(o) {
  o.videos = o.videos.slice(0, RECENT);
  o.outlier = outlier(o.videos);
  o.at = Date.now();
  return o;
}

async function fromApi(id) {
  const d = await yt('channels', { part: 'snippet,statistics,contentDetails', id });
  const c = d.items && d.items[0];
  if (!c) return null;
  const sn = c.snippet || {}; const st = c.statistics || {}; const th = sn.thumbnails || {};
  const o = {
    source: 'api', id, title: text(sn.title, 100), handle: text(sn.customUrl, 60),
    avatar: img((th.medium || th.high || th.default || {}).url), country: /^[A-Z]{2}$/.test(sn.country || '') ? sn.country : '',
    createdAt: time(sn.publishedAt), subscribers: st.hiddenSubscriberCount ? null : int(st.subscriberCount),
    views: int(st.viewCount), videoCount: int(st.videoCount), videos: [],
  };
  const uploads = c.contentDetails && c.contentDetails.relatedPlaylists && c.contentDetails.relatedPlaylists.uploads;
  if (uploads) {
    try {
      const p = await yt('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: String(RECENT) });
      const ids = (p.items || []).map((it) => it.contentDetails && it.contentDetails.videoId).filter((x) => /^[\w-]{11}$/.test(x || ''));
      if (ids.length) {
        const v = await yt('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(',') });
        o.videos = (v.items || []).map((it) => ({
          id: it.id, title: text(it.snippet.title, 150), publishedAt: time(it.snippet.publishedAt),
          views: int(it.statistics && it.statistics.viewCount), duration: seconds(it.contentDetails && it.contentDetails.duration),
          thumb: `https://i.ytimg.com/vi/${it.id}/mqdefault.jpg`,
        })).sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
      }
    } catch { /* videolar olmadan da kart gösterilir */ }
  }
  return finish(o);
}

const unxml = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const tag = (xml, name) => { const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(xml); return m ? unxml(m[1]) : ''; };

async function fromRss(id) {
  let xml;
  try { xml = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, 'text'); } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
  const head = xml.split('<entry>')[0];
  const entries = xml.split('<entry>').slice(1);
  const o = {
    source: 'rss', id, title: text(tag(head, 'title'), 100), handle: '', avatar: '', country: '',
    createdAt: time(tag(head, 'published')), subscribers: null, views: null, videoCount: null,
    videos: entries.map((e) => {
      const vid = tag(e, 'yt:videoId');
      const views = /<media:statistics[^>]*views="(\d+)"/.exec(e);
      return { id: vid, title: text(tag(e, 'title'), 150), publishedAt: time(tag(e, 'published')), views: views ? int(views[1]) : null, duration: null, thumb: `https://i.ytimg.com/vi/${vid}/mqdefault.jpg` };
    }).filter((v) => /^[\w-]{11}$/.test(v.id)),
  };
  return finish(o);
}

// Kanalın bilgi kartı; kanal yoksa null
async function fetchStats(id) {
  if (!/^UC[\w-]{22}$/.test(String(id || ''))) return null;
  return key() ? fromApi(id) : fromRss(id);
}

// "@ad", "youtube.com/@ad", "youtube.com/channel/UC…" ya da "UC…" girdisini çözümler
function parseRef(input) {
  let s = String(input || '').trim().slice(0, 300);
  if (!s) return null;
  if (/^UC[\w-]{22}$/.test(s)) return { id: s };
  if (/^(https?:\/\/)?((www|m)\.)?youtube\.com\//i.test(s)) {
    let u;
    try { u = new URL(/^https?:/i.test(s) ? s : 'https://' + s); } catch { return null; }
    const ch = /^\/channel\/(UC[\w-]{22})/.exec(u.pathname);
    if (ch) return { id: ch[1] };
    const hd = /^\/@([\w.\-·]{3,100})/.exec(decodeURIComponent(u.pathname));
    return hd ? { handle: '@' + hd[1] } : null;
  }
  s = s.replace(/^@/, '');
  return /^[\w.\-·]{3,100}$/.test(s) ? { handle: '@' + s } : null;
}

// Girdiden YouTube kanal kimliğini (UC…) bulur; bulunamazsa null
async function resolveChannel(input) {
  const ref = parseRef(input);
  if (!ref) return null;
  if (ref.id) return ref.id;
  if (key()) {
    const d = await yt('channels', { part: 'id', forHandle: ref.handle });
    const id = d.items && d.items[0] && d.items[0].id;
    return /^UC[\w-]{22}$/.test(id || '') ? id : null;
  }
  // Anahtar yoksa kanalın sayfasındaki kimlik okunur
  let html;
  try { html = await get(`https://www.youtube.com/${encodeURIComponent(ref.handle).replace('%40', '@')}`, 'text'); } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
  const m = /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/.exec(html) || /"externalId":"(UC[\w-]{22})"/.exec(html);
  return m ? m[1] : null;
}

// Veritabanındaki JSON'u güvenli biçimde geri okur
function parse(s) {
  let o;
  try { o = JSON.parse(s || 'null'); } catch { return null; }
  if (!o || typeof o !== 'object' || !Array.isArray(o.videos)) return null;
  return o;
}

module.exports = { fetchStats, resolveChannel, parseRef, parse, outlier, seconds, RECENT, STALE: 6 * 3600 * 1000 };
