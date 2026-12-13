'use strict';

const ofis = require('./ofis');
const { STAGES } = require('./kanal');

const topics = {
  baris: /videohatti|uretim hatt|hatta|hat is|hata|yanit bekleyen/,
  orhan: /onay|moderasyon/, yasin: /cevrimici|aktif uye/, kerem: /oturum/,
  ada: /baslik|trend|fikir/, can: /senaryo/, sevda: /seslend|ses\b/,
  tuna: /kapak|thumbnail/, nil: /seo/, eren: /kurgu/, elif: /yayinda|yayinlan/,
  ece: /benzer kanal/, kaya: /kanal|kart|video/, ilknur: /uye|kayit/,
  hakan: /mesaj/, kubra: /konu/, oya: /kurulum|genel|ofis/
};
const normalize = (text) => text.toLocaleLowerCase('tr-TR').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replaceAll('ı', 'i');

function choose(staff, request) {
  const text = normalize(request);
  const id = Object.keys(topics).find((key) => topics[key].test(text));
  return staff.find((a) => a.id === id) ||
    staff.find((a) => text.includes(normalize(a.title))) || staff.find((a) => a.id === 'oya');
}

async function build(agent, staff, flags, stats, query) {
  const rows = [agent.name + ' · ' + agent.title];
  const stage = STAGES.find((s) => s.id === agent.stat);
  const status = ofis.status(agent, flags, stats);
  if (status.key === 'setup') rows.push(status.label);
  if (agent.id === 'oya') {
    const missing = staff.filter((a) => a.needs && !flags[a.needs]);
    rows.push(staff.length + ' ajan · ' + stats.online + ' çevrimiçi · ' + stats.users + ' üye',
      stats.threads + ' onaylı konu · ' + stats.posts + ' mesaj · ' + stats.pending + ' onay bekleyen konu',
      stats.channels + ' kanal · ' + stats.ytTasks + ' açık kart',
      stats.errors + ' üretim hatası · ' + stats.questions + ' yanıtsız soru',
      missing.length ? 'Kurulum bekleyenler — ' + missing.map((a) => a.name).join(', ') : 'Bekleyen kurulum yok.');
  } else if (agent.id === 'baris') {
    rows.push(stats.pipeline + ' açık istek · ' + stats.errors + ' hata · ' + stats.questions + ' yanıtsız soru');
  } else if (agent.id === 'kaya') {
    rows.push(stats.channels + ' kanal · ' + stats.ytTasks + ' açık kart');
    for (const s of STAGES) rows.push(s.name + ' — ' + stats[s.id]);
  } else if (agent.stat) {
    rows.push(stats[agent.stat] + ' ' + agent.statLabel);
  } else {
    rows.push(status.label, 'Bu görev için ayrı işlem sayacı yok.', agent.job);
  }
  let items;
  if (stage) {
    items = await query(`SELECT c.title AS channel, t.title FROM forum.yt_tasks t JOIN forum.yt_channels c ON c.id = t.channel_id
      WHERE t.stage = $1 ORDER BY t.updated_at DESC, t.id DESC LIMIT 5`, [stage.id]);
  } else if (['orhan', 'kubra', 'hakan'].includes(agent.id)) {
    items = await query('SELECT title FROM forum.threads WHERE approved = $1 ORDER BY last_post_at DESC, id DESC LIMIT 5', [agent.id === 'orhan' ? 0 : 1]);
  }
  if (items?.length) {
    rows.push(stage ? 'Son güncellenen kartlar' : 'Son konular');
    for (const item of items) rows.push('• ' + [item.channel, item.title].filter(Boolean).join(' / '));
  }
  return rows.join('\n');
}

module.exports = { choose, build };
