'use strict';
// Salt okunur. YouTube'un Videolar sekmesindeki son yayınları derslerle karşılaştırır.
const teachers = require('../egitim.json');

async function check(teacher) {
  const response = await fetch('https://www.youtube.com/channel/' + encodeURIComponent(teacher.channelId) + '/videos?hl=tr', {
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error('YouTube HTTP ' + response.status);
  const html = await response.text();
  const json = html.match(/var ytInitialData = (.*?);<\/script>/s);
  if (!json) throw new Error('YouTube kanal verisi bulunamadı');
  const data = JSON.parse(json[1]);
  if (data.metadata?.channelMetadataRenderer?.externalId !== teacher.channelId) throw new Error('Kanal doğrulanamadı');
  const tab = data.contents.twoColumnBrowseResultsRenderer.tabs.find(t => t.tabRenderer?.selected);
  const entries = tab.tabRenderer.content.richGridRenderer.contents;
  const known = new Set(teacher.lessons.map(l => l.id));
  const videos = new Map();
  let membersOnly = 0;
  for (const entry of entries) {
    if (!entry.richItemRenderer) continue;
    const item = entry.richItemRenderer.content.lockupViewModel;
    const id = item?.contentId;
    if (!/^[\w-]{11}$/.test(id || '')) throw new Error('Beklenmeyen video biçimi');
    const rows = item.metadata.lockupMetadataViewModel.metadata?.contentMetadataViewModel?.metadataRows;
    if (rows?.some(row => row.badges?.some(b => b.badgeViewModel?.badgeStyle === 'BADGE_MEMBERS_ONLY'))) {
      membersOnly++;
      continue;
    }
    videos.set(id, {
      id, source: item.metadata.lockupMetadataViewModel.title.content.normalize(),
      duration: item.contentImage?.thumbnailViewModel?.overlays?.[0]?.thumbnailBottomOverlayViewModel?.badges?.[0]?.thumbnailBadgeViewModel?.text,
      url: 'https://www.youtube.com/watch?v=' + id
    });
  }
  if (!videos.size && !membersOnly) throw new Error('Video listesi alınamadı');
  console.log(JSON.stringify({ handle: teacher.handle, checked: videos.size, membersOnly,
    missing: [...videos.values()].filter(v => !known.has(v.id)) }, null, 2));
}

(async () => {
  for (const teacher of teachers) {
    try { await check(teacher); }
    catch (error) {
      console.error(teacher.handle, error.message);
      process.exitCode = 1;
    }
  }
})();
