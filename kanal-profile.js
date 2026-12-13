'use strict';

const cache = new Map();
function membership(html, id) {
  // Only inspect YouTube's own channel header, never descriptions or recommendations.
  const json = html.match(/(?:var\s+)?ytInitialData\s*=\s*(\{.*?\})\s*;\s*<\/script>/s);
  if (!json) return null;
  const page = JSON.parse(json[1]);
  if (page.metadata?.channelMetadataRenderer?.externalId !== id) return null;
  const header = page.header?.pageHeaderRenderer?.content?.pageHeaderViewModel
    || page.header?.c4TabbedHeaderRenderer?.sponsorButton;
  return header && /"sponsorButtonRenderer"|"joinButtonRenderer"|"sponsorships?[^"]*Endpoint"|"BUTTON_STYLE_SPONSOR"|"SPONSORSHIP_STAR"|"id\.sponsor_button"/i.test(JSON.stringify(header)) ? true : null;
}

function publicStatus(id) {
  const entry = cache.get(id);
  if (entry?.expires > Date.now()) return entry.result;
  if (cache.size >= 500) cache.delete(cache.keys().next().value);
  const result = fetch('https://www.youtube.com/channel/' + id + '?hl=en', {
    signal: AbortSignal.timeout(5000), redirect: 'error',
  }).then(async res => res.ok ? membership(await res.text(), id) : null).catch(() => null);
  cache.set(id, { result, expires: Date.now() + 3600000 });
  return result;
}

async function report(id, token) {
  if (!token) throw new Error('Missing access token');
  const get = async url => {
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token },
      redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('YouTube HTTP ' + res.status);
    return res.json();
  };
  const mine = await get('https://www.googleapis.com/youtube/v3/channels?part=id&mine=true');
  if (!mine.items?.some(c => c.id === id)) throw new Error('Channel mismatch');
  // Leave the most recent three days out for revenue reporting lag.
  const date = days => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const startDate = date(30), endDate = date(3);
  const query = new URLSearchParams({ ids: 'channel==' + id, startDate, endDate,
    metrics: 'views,estimatedRevenue', currency: 'USD' });
  const url = 'https://youtubeanalytics.googleapis.com/v2/reports?';
  const geo = new URLSearchParams({ ids: 'channel==' + id, startDate, endDate,
    dimensions: 'country', metrics: 'views', sort: '-views', maxResults: '10' });
  const [data, regions] = await Promise.all([get(url + query), get(url + geo).catch(() => null)]);
  const [views, revenue] = data.rows?.[0] || [];
  if (!Number.isFinite(views) || !Number.isFinite(revenue)) throw new Error('Empty report');
  const countries = views > 0 ? (regions?.rows || [])
    .filter(([code, count]) => /^[A-Z]{2}$/.test(code) && Number.isFinite(count))
    .map(([code, count]) => ({ code, percentage: Math.round(count * 1000 / views) / 10 })) : [];
  return { views, revenue, rpm: views > 0 ? revenue * 1000 / views : null, startDate, endDate, countries };
}

module.exports = { membership, publicStatus, report };
