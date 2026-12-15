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

// Kanalın anahtar kelimeleri: 'a b "c d"' → ['a', 'b', 'c d']
function keywordList(s) {
  const out = [];
  for (const m of String(s).matchAll(/"([^"]+)"|(\S+)/g)) {
    const w = text(m[1] || m[2], 40);
    if (w && !out.includes(w)) out.push(w);
    if (out.length >= 15) break;
  }
  return out;
}

const channelParts = 'snippet,statistics,contentDetails,brandingSettings';
function profile(c) {
  const id = c.id;
  const sn = c.snippet || {}; const st = c.statistics || {}; const th = sn.thumbnails || {};
  const o = {
    source: 'api', id, title: text(sn.title, 100), handle: text(sn.customUrl, 60),
    avatar: img((th.medium || th.high || th.default || {}).url), country: /^[A-Z]{2}$/.test(sn.country || '') ? sn.country : '',
    createdAt: time(sn.publishedAt), subscribers: st.hiddenSubscriberCount ? null : int(st.subscriberCount),
    views: int(st.viewCount), videoCount: int(st.videoCount), videos: [],
    description: String(sn.description || '').replace(/\r/g, '').trim().slice(0, 1500),
    keywords: keywordList((c.brandingSettings && c.brandingSettings.channel && c.brandingSettings.channel.keywords) || ''),
  };
  return o;
}

async function uploadsFor(c) {
  const playlistId = c.contentDetails?.relatedPlaylists?.uploads;
  if (!playlistId) return [];
  const p = await yt('playlistItems', { part: 'contentDetails', playlistId, maxResults: String(RECENT) });
  return (p.items || []).map(it => it.contentDetails?.videoId).filter(id => /^[\w-]{11}$/.test(id || ''));
}

async function videoBatch(ids, translations = false) {
  const params = { part: 'snippet,statistics,contentDetails,topicDetails', id: ids.join(','), hl: 'en' };
  if (translations) {
    params.part += ',localizations';
  }
  const v = await yt('videos', params);
  return (v.items || []).map(it => {
    const sn = it.snippet;
    const language = (sn.defaultAudioLanguage || sn.defaultLanguage || '').split('-')[0].toLowerCase();
    const translated = {};
    for (const lang of ['en', 'es', 'pt', 'tr', 'de', 'fr', 'pl']) {
      const title = text(it.localizations?.[lang]?.title, 150);
      if (title && title !== sn.title) translated[lang] = title;
    }
    return {
      id: it.id, title: text(sn.title, 150), publishedAt: time(sn.publishedAt),
      language: /^[a-z]{2,3}$/.test(language) ? language : '',
      english: text(sn.localized?.title, 150), translated,
      topics: (it.topicDetails?.topicCategories || []).map(t => t.split('/').pop()),
      views: int(it.statistics?.viewCount), duration: seconds(it.contentDetails?.duration),
      thumb: `https://i.ytimg.com/vi/${it.id}/mqdefault.jpg`,
    };
  });
}

async function fromApi(id) {
  const d = await yt('channels', { part: channelParts, id });
  const c = d.items?.[0];
  if (!c) return null;
  const o = profile(c);
  if (c.contentDetails?.relatedPlaylists?.uploads) {
    try {
      const ids = await uploadsFor(c);
      if (ids.length) {
        o.videos = (await videoBatch(ids, true)).sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));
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
    createdAt: time(tag(head, 'published')), subscribers: null, views: null, videoCount: null, description: '', keywords: [],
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

// Tek ortak örneklemde her video, eşleşen her ifade için bir kez sayılır.
async function nicheSample(terms, region, lang, ownId) {
  const search = await yt('search', {
    part: 'snippet', type: 'video', maxResults: '50', regionCode: region, relevanceLanguage: lang,
    q: terms.map(t => '"' + t.replace(/["|]/g, ' ') + '"').join('|'),
    publishedAfter: new Date(Date.now() - 90 * 86400000).toISOString(), order: 'viewCount',
  });
  const ids = [...new Set((search.items || []).filter(v => v.snippet?.channelId !== ownId)
    .map(v => v.id?.videoId).filter(id => /^[\w-]{11}$/.test(id || '')))];
  if (!ids.length) return [];
  const result = await yt('videos', { part: 'snippet,statistics', id: ids.join(',') });
  return (result.items || []).filter(v => v.snippet && v.snippet.channelId !== ownId && v.statistics?.viewCount != null)
    .map(v => ({ title: v.snippet.title, tags: v.snippet.tags || [], views: int(v.statistics.viewCount) }));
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
    let path;
    try { path = decodeURIComponent(u.pathname); } catch { return null; }
    const hd = /^\/@([\p{L}\p{M}\p{N}_.·-]{3,100})(?:\/|$)/u.exec(path);
    return hd ? { handle: '@' + hd[1] } : null;
  }
  s = s.replace(/^@/, '');
  return /^[\p{L}\p{M}\p{N}_.·-]{3,100}$/u.test(s) ? { handle: '@' + s } : null;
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

// ---------- Benzer kanallar ----------
const STOP = new Set(('the and for you your with from that this what how why when are was were not but all can will just have has into over after '
  + 'before about more most than then them they their there here out get gets got off still does doing without with even ever never every really its it\'s one two three four five six seven eight nine ten '
  + 'bir ve ile için bu şu çok daha nasıl neden ne gibi kadar sonra önce olan oldu var yok her ama veya de da mi mı mu mü').split(' '));

// Kanalın konusunu anlatan arama: önce kanal anahtar kelimeleri, yoksa video başlıklarındaki sık kelimeler
function topicQuery(st) {
  if (st.keywords && st.keywords.length) return st.keywords.slice(0, 4).join(' ');
  const count = new Map();
  for (const v of st.videos || []) {
    const seen = new Set();
    for (const raw of String(v.title || '').toLocaleLowerCase('en').split(/[^\p{L}\p{N}]+/u)) {
      if ((raw.length < 3 && !/^\d\d$/.test(raw)) || /^\d{3,}$/.test(raw) || STOP.has(raw) || seen.has(raw)) continue;
      seen.add(raw); count.set(raw, (count.get(raw) || 0) + 1);
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w).join(' ');
}

// Gözlenen çeviriler yalnızca arama ifadesi sağlar. Kimlik ya da sıra sabitlenmez.
const SERIES_VARIANTS = [
  ["Why You'd Never Want To Meet", 'Por Que Você Nunca Iria Querer Encontrar', 'Por qué nunca querrías encontrarte con'],
];
const normalizeTitle = s => String(s || '').toLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu)?.join(' ') || '';
// Değişen sayıları yalnızca kalıp karşılaştırmasında birleştir. Özgün başlığı da ara.
function numericOpening(top) {
  const groups = new Map();
  for (const v of top) {
    const clean = String(v.title || '').toLowerCase()
      .replace(/\b\d+(?:[.,]\d+)*(?:\s+(?:thousand|million|billion|bin|milyon|milyar))?\b/gu, ' # ');
    const words = clean.match(/[\p{L}#]+/gu) || [];
    const start = words.slice(0, 4);
    if (words.length < 5 || !start.includes('#') || new Set(start).size < 4) continue;
    const key = start.join(' ');
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key).add(normalizeTitle(v.title));
  }
  return [...groups].filter(([, titles]) => titles.size >= 2).sort((a, b) => b[1].size - a[1].size)[0]?.[0] || '';
}
function series(videos) {
  const top = [...videos].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 4);
  if (top.length < 3) return null;
  const numeric = numericOpening(top);
  const prefixes = new Map();
  for (const v of top) {
    const words = normalizeTitle(v.title).split(' ');
    for (let n = 4; n <= Math.min(words.length - 1, 10); n++) {
      const prefix = words.slice(0, n).join(' ');
      if (!prefixes.has(prefix)) prefixes.set(prefix, []);
      prefixes.get(prefix).push(v);
    }
  }
  const best = [...prefixes].filter(([, group]) => group.length >= 3)
    .sort(([a, x], [b, y]) => y.length - x.length || b.length - a.length)[0];
  if (!best) return numeric ? { prefix: numeric, aliases: new Set([numeric]), variants: [] } : null;
  const [prefix, group] = best;
  const variants = SERIES_VARIANTS.find(set => set.some(s => prefix.startsWith(normalizeTitle(s)))) || [];
  const aliases = new Set([prefix, ...variants.map(normalizeTitle)]);
  if (numeric) aliases.add(numeric);
  // Otomatik dil eşleştirmesi için aynı serinin çevrilmiş başlıklarını kullan.
  for (const lang of new Set(group.flatMap(v => Object.keys(v.translated || {})))) {
    const translated = group.map(v => v.translated?.[lang]).filter(Boolean);
    if (translated.length < 3) continue;
    const words = normalizeTitle(translated[0]).split(' ');
    while (words.length >= 4 && !translated.every(t => normalizeTitle(t).startsWith(words.join(' ') + ' '))) words.pop();
    if (words.length >= 4) aliases.add(words.join(' '));
  }
  return { prefix, aliases, variants };
}

function sameSeries(a, b) {
  if (!a || !b) return false;
  return [...a.aliases].some(p => [...b.aliases].some(q => p === q || p.startsWith(q + ' ') || q.startsWith(p + ' ')));
}

// Sınırlı sözlük. Aynı konunun tekrarları ve çevirileri tek oy alır.
const concepts = [
  ['sperm whale', 'sperm whales', 'cachalote', 'cachalotes', 'kaszalot', 'kaszaloty', 'ispermeçet balinası'],
  ['colossal squid', 'colossal squids', 'calamar colosal', 'lula colossal', 'kałamarnica kolosalna', 'kałamarnicy kolosalnej', 'devasa kalamar'],
  ['whale', 'whales', 'ballena', 'ballenas', 'baleia', 'baleias', 'balina', 'balinalar', 'wieloryb', 'wieloryby'],
  ['leopard seal', 'leopard seals', 'foca leopardo', 'leopar foku'],
  ['prehistoric', 'prehistory', 'prehistoria', 'prehistórico', 'prehistórica', 'pré história', 'tarih öncesi', 'préhistoire'],
  ['ice age', 'edad de hielo', 'era do gelo', 'buz devri', 'ère glaciaire'],
  ['early humans', 'primeros humanos', 'premiers humains', 'ilk insanlar', 'primeiros humanos'],
  ['years ago', 'años atrás', 'anos atrás', 'yıl önce', 'ans auparavant'],
];
function titleConcepts(videos) {
  const found = new Set();
  for (const v of videos) {
    let title = ' ' + normalizeTitle(v.title) + ' ';
    for (const group of concepts) {
      for (const term of group) {
        const phrase = ' ' + term + ' ';
        if (!title.includes(phrase)) continue;
        found.add(group[0]);
        // Özel tür adı aynı zamanda genel tür olarak sayılmasın.
        title = title.replaceAll(phrase, ' ');
      }
    }
  }
  return found;
}

// Konu, tekrarlanan başlık biçimi ve varsa yerelleştirilmiş başlıklarla aday topla.
function queriesFor(st) {
  const videos = [...(st.videos || [])].sort((a, b) => b.views - a.views);
  const queries = new Set();
  const add = q => { if (q) queries.add(text(q, 100)); };
  add(topicQuery(st));
  const lead = videos[0];
  if (lead) {
    add(lead.title);
    const pattern = series(videos);
    if (pattern) {
      const localized = pattern.variants.filter(s => !pattern.prefix.startsWith(normalizeTitle(s)));
      if (localized.length) localized.forEach(s => add('"' + s + '"'));
      else for (const alias of [...pattern.aliases].slice(0, 2)) {
        const parts = alias.split('#').map(s => s.trim()).filter(Boolean);
        add(parts.map(part => part.includes(' ') ? '"' + part + '"' : part).join(' '));
      }
      // Seri girişinin dışındaki konuları da ara. En fazla dört sorgu.
      const subjects = [...titleConcepts(videos.slice(0, 4))];
      if (subjects.length >= 2) {
        if (queries.size >= 4 && !st.keywords?.length) queries.delete(text(topicQuery(st), 100));
        if (queries.size < 4) add(subjects.slice(0, 2).join(' '));
      }
      return [...queries];
    }
    const alternatives = Object.values(lead.translated || {});
    if (alternatives.length) add(alternatives[0]);
    else {
      // Tek videonun özel adını çıkarmak için en az iki başlıktaki ortak girişi ara.
      const words = lead.title.toLowerCase().split(/\s+/);
      let prefix = '';
      for (let n = Math.min(8, words.length - 1); n >= 4; n--) {
        const phrase = words.slice(0, n).join(' ');
        if (videos.slice(1).some(v => v.title.toLowerCase().startsWith(phrase + ' '))) {
          prefix = phrase; break;
        }
      }
      add(prefix || topicQuery({ videos: videos.slice(0, 6) }));
    }
  }
  return [...queries];
}

function counts(items) {
  const map = new Map();
  for (const word of items) if (word) map.set(word, 1 + (map.get(word) || 0));
  return map;
}
function features(st) {
  const terms = [], phrases = [], topics = [], lengths = [], languages = [];
  for (const v of st.videos || []) {
    const tokens = new Set();
    for (const title of new Set([v.title, v.english, ...Object.values(v.translated || {})])) {
      if (!title) continue;
      const words = title.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
      for (const w of words) if (w.length > 2 && !STOP.has(w)) tokens.add(w);
      for (let i = 2; i < words.length; i++) phrases.push(words.slice(i - 2, i + 1).join(' '));
    }
    terms.push(...tokens);
    topics.push(...(v.topics || []));
    if (v.duration > 0) lengths.push(v.duration);
    if (v.language) languages.push(v.language);
  }
  for (const kw of st.keywords || []) terms.push(...(kw.toLowerCase().match(/[\p{L}]{3,}/gu) || []).filter(w => !STOP.has(w)));
  lengths.sort((a, b) => a - b);
  const mid = Math.floor(lengths.length / 2);
  const duration = lengths.length ? (lengths[mid] + lengths[Math.floor((lengths.length - 1) / 2)]) / 2 : 0;
  return {
    series: series(st.videos || []),
    subjects: titleConcepts(st.videos || []),
    terms: counts(terms), phrases: counts(phrases), topics: counts(topics), duration,
    language: [...counts(languages)].sort((a, b) => b[1] - a[1])[0]?.[0] || '',
    // YouTube herkese açık veride en-boy oranını vermediğinden süre bir tahmindir.
    type: !duration ? '' : duration > 180 ? '1' : '2',
  };
}
function cosine(a, b) {
  let dot = 0, x = 0, y = 0;
  for (const [k, n] of a) { x += n * n; dot += n * (b.get(k) || 0); }
  for (const n of b.values()) y += n * n;
  return x && y ? dot / Math.sqrt(x * y) : 0;
}
function relevance(a, b) {
  const duration = a.duration && b.duration ? Math.min(a.duration, b.duration) / Math.max(a.duration, b.duration) : 0;
  const seriesMatch = sameSeries(a.series, b.series);
  const common = [...a.subjects].filter(k => b.subjects.has(k)).length;
  const coverage = common >= 2 ? common / a.subjects.size : 0;
  const content = cosine(a.terms, b.terms) + cosine(a.phrases, b.phrases) + cosine(a.topics, b.topics) + coverage;
  return { seriesMatch, content, duration };
}
function compareMatches(a, b) {
  if (a.seriesMatch !== b.seriesMatch) return Number(b.seriesMatch) - Number(a.seriesMatch);
  if (a.seriesMatch && b.duration !== a.duration) return b.duration - a.duration;
  return b.content - a.content || b.duration - a.duration || b.weight - a.weight;
}
function reach(st) {
  return st.subscribers > 0 && Number.isFinite(st.views) ? Math.round(10 * st.views / st.subscribers) / 10 : null;
}

// 24 kanal için tek profil isteği, oynatma listeleri ve en fazla 6 video grubu.
async function candidates(ids) {
  if (!ids.length) return [];
  const data = await yt('channels', { part: channelParts, id: ids.join(','), maxResults: '50' });
  const rows = (data.items || []).filter(c => ids.includes(c.id));
  const lists = await Promise.all(rows.map(c => uploadsFor(c).catch(() => [])));
  const idsAll = [...new Set(lists.flat())], batches = [];
  for (let i = 0; i < idsAll.length; i += 50) batches.push(videoBatch(idsAll.slice(i, i + 50)));
  const videos = new Map((await Promise.all(batches)).flat().map(v => [v.id, v]));
  return rows.map((c, i) => finish({ ...profile(c), videos: lists[i].map(id => videos.get(id)).filter(Boolean) }));
}

async function similarChannels(st) {
  if (!key()) { const e = new Error('Benzer kanallar için YOUTUBE_API_KEY gerekli.'); e.noKey = true; throw e; }
  const queries = queriesFor(st);
  const results = await Promise.allSettled(queries.map(q => yt('search', { part: 'snippet', type: 'video', q, maxResults: '50' })));
  if (results.length && results.every(r => r.status === 'rejected')) throw results[0].reason;
  const hits = new Map();
  const leaders = new Set();
  for (const r of results) {
    const seen = new Set();
    for (const [i, it] of (r.value?.items || []).entries()) {
      const cid = it.snippet?.channelId;
      if (!/^UC[\w-]{22}$/.test(cid || '') || cid === st.id) continue;
      const h = hits.get(cid) || { count: 0, weight: 0 };
      h.count++;
      if (!seen.has(cid)) {
        if (seen.size < 3) leaders.add(cid);
        h.weight += 1 / (1 + i / 10);
      }
      seen.add(cid);
      hits.set(cid, h);
    }
  }
  // Tek bir dilin diğer sorguların en iyi adaylarını elemesini önle.
  const ids = [...hits.keys()].sort((a, b) => Number(leaders.has(b)) - Number(leaders.has(a))
    || hits.get(b).weight - hits.get(a).weight).slice(0, 24);
  return { query: queries[0] || '', ...rankCandidates(st, await candidates(ids), hits), at: Date.now() };
}

function rankCandidates(st, cards, hits = new Map()) {
  const source = features(st);
  const channels = cards.filter(c => c.id !== st.id).map(c => {
    const f = features(c), h = hits.get(c.id) || { count: 0, weight: 0 };
    const match = relevance(source, f);
    return { ...c, hits: h.count, ...match, weight: h.weight, reach: reach(c), language: f.language, type: f.type };
  }).sort(compareMatches).map(({ content, weight, duration, ...c }, i) => ({ ...c, rank: i + 1 }));
  const sourceCard = { ...st, reach: reach(st) };
  return { sourceId: st.id, sourceCard, channels };
}

// Veritabanındaki JSON'u güvenli biçimde geri okur
function parse(s) {
  let o;
  try { o = JSON.parse(s || 'null'); } catch { return null; }
  if (!o || typeof o !== 'object' || !Array.isArray(o.videos)) return null;
  return o;
}

module.exports = { nicheSample, fetchStats, resolveChannel, parseRef, similarChannels, rankCandidates, topicQuery, keywordList, parse, outlier, seconds, RECENT, STALE: 6 * 3600 * 1000 };
