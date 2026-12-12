'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compare, references } = require('../scripts/benzer-olc');
const yt = require('../kanalyt');
const [seed, ...cards] = require('../scripts/bajo-sample');

test('ortak adayların sırası ve bulunan toplam ayrı ölçülür', () => {
  assert.deepEqual(compare(['a','b','c'], ['x','c','a']), { found: 2, total: 3, top5: 2, spearman: -1 });
  assert.equal(compare(['a'], []).spearman, null);
  assert.deepEqual(references().map(r => compare(r.expected, r.saved).spearman), [0.447, 0.366]);
});

test('iki farklı konu tek türün tekrarından önce gelir', () => {
  const ranked = yt.rankCandidates(seed, cards.slice().reverse()).channels.map(c => c.id);
  assert.deepEqual(new Set(ranked.slice(0,3)), new Set(cards.slice(0,3).map(c => c.id)));
});

test('ayrı konu sorgusunun ilk kanalı 24 aday sınırında korunur', async t => {
  const key = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = 'test';
  t.after(() => {
    if (key === undefined) delete process.env.YOUTUBE_API_KEY;
    else process.env.YOUTUBE_API_KEY = key;
  });
  const ids = Array.from({length: 40}, (_,i) => 'UC' + String(i).padStart(22, '0'));
  const queries = [];
  let selected;
  t.mock.method(global, 'fetch', async raw => {
    const url = new URL(raw);
    const q = url.searchParams.get('q');
    if (q) {
      queries.push(q);
      const hits = q === 'sperm whale colossal squid' ? [...ids.slice(30), ids[39]] : ids.slice(0,30);
      return {ok:true, json:async () => ({items:hits.map(channelId => ({snippet:{channelId}}))})};
    }
    selected = url.searchParams.get('id').split(',');
    return {ok:true, json:async () => ({items:[]})};
  });
  await yt.similarChannels(seed);
  assert.equal(queries.length, 4);
  assert.equal(selected.length, 24);
  assert.ok(selected.includes(ids[30]));
});
