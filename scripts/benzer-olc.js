'use strict';
const fs = require('node:fs');
const path = require('node:path');
const yt = require('../kanalyt');

function compare(expected, actual) {
  if (!expected.length || [expected, actual].some(a => new Set(a).size !== a.length || a.some(x => !x)))
    throw Error('Benzersiz kanal kimlikleri gerekli');
  const shared = expected.filter(id => actual.includes(id));
  const order = actual.filter(id => shared.includes(id));
  const n = shared.length;
  const d2 = order.reduce((sum, id, i) => sum + (i - shared.indexOf(id)) ** 2, 0);
  return {
    found: n, total: expected.length,
    top5: expected.slice(0, 5).filter(id => actual.slice(0, 5).includes(id)).length,
    spearman: n < 2 ? null : +(1 - 6 * d2 / (n * (n * n - 1))).toFixed(3),
  };
}

function references() {
  return ['depth-theory', 'through-the-ages'].map(name => {
    const md = fs.readFileSync(path.join(__dirname, '../docs/benzer-kanallar-' + name + '.md'), 'utf8');
    const rows = [...md.split(/^\| Kanal \|/m)[1].matchAll(/^\| ([^|]+) \| (\d+) \| (?:\d+ \| )?(\d+) \|\r?$/gm)];
    return { name, id: md.match(/handle=(UC[\w-]{22})/)[1], expected: rows.map(r => r[1]),
      saved: rows.slice().sort((a,b) => a[3] - b[3]).map(r => r[1]) };
  });
}

async function main() {
  const [seed, ...cards] = require('./bajo-sample');
  const ranked = yt.rankCandidates(seed, cards.slice().reverse()).channels.map(c => c.id);
  const { total, top5, spearman } = compare(cards.map(c => c.id), ranked);
  console.log(seed.title, 'Sabit adaylar', { total, top5, spearman }, ranked);
  const live = process.argv.includes('--live');
  const refs = references();
  if (live) refs.push({ name: seed.title, id: 'UCub4hr8atMl-hWPHmohgfJA', expected: cards.map(c => c.id) });
  for (const ref of refs) {
    let order = ref.saved;
    if (live) {
      if (!process.env.YOUTUBE_API_KEY?.trim()) throw Error('YOUTUBE_API_KEY gerekli');
      const source = await yt.fetchStats(ref.id);
      if (!source?.videos.length) throw Error('Kaynak videolar alınamadı');
      const result = await yt.similarChannels(source);
      order = result.channels.filter(c => c.type === '1').map(c => c.title);
    }
    const metrics = compare(ref.expected, order);
    if (!live) delete metrics.found;
    console.log(ref.name, live ? 'Canlı, kanal adına göre' : 'Kayıtlı sıra', metrics);
  }
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { compare, references };
