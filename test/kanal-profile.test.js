'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { membership, report } = require('../kanal-profile');
const google = require('../google');

test('Yalnızca doğru kanalın üyelik düğmesi olumlu sinyal verir', () => {
  const html = iconName => 'var ytInitialData = ' + JSON.stringify({
    metadata: { channelMetadataRenderer: { externalId: 'channel', description: 'Join' } },
    header: { pageHeaderRenderer: { content: { pageHeaderViewModel: { actions: [{ iconName }] } } } },
  }) + ';</script>';
  assert.equal(membership(html('SPONSORSHIP_STAR'), 'channel'), true);
  assert.equal(membership(html('SPONSORSHIP_STAR'), 'other'), null);
  assert.equal(membership(html('SUBSCRIBE'), 'channel'), null);
  assert.equal(membership('', 'channel'), null);
});

test('Gelir izni normal Google girişinden ayrıdır', () => {
  const scope = extra => new URL(google.start('https://example.org', extra).url).searchParams.get('scope');
  assert.equal(scope({}), 'openid profile');
  assert.match(scope({ analytics: {} }), /yt-analytics-monetary.readonly/);
});

test('Analytics raporu kanal sahibini kontrol eder ve 28 günlük RPM hesaplar', async t => {
  let rows = [[5000, 12.5]];
  t.mock.method(global, 'fetch', async (url, opts) => {
    assert.equal(opts.headers.Authorization, 'Bearer test');
    if (url.includes('mine=true')) return Response.json({ items: [{ id: 'mine' }] });
    const q = new URL(url).searchParams;
    assert.equal(q.get('ids'), 'channel==mine');
    if (q.get('dimensions') === 'country') return Response.json({ rows: [['TR', 2000]] });
    assert.equal(q.get('metrics'), 'views,estimatedRevenue');
    assert.equal(Date.parse(q.get('endDate')) - Date.parse(q.get('startDate')), 27 * 86400000);
    return Response.json({ rows });
  });
  await assert.rejects(report('other', 'test'), /mismatch/);
  const result = await report('mine', 'test');
  assert.equal(result.rpm, 2.5);
  assert.deepEqual(result.countries, [{ code: 'TR', percentage: 40 }]);
  rows = [[0, 0]];
  assert.equal((await report('mine', 'test')).rpm, null);
  rows = [];
  await assert.rejects(report('mine', 'test'), /Empty/);
});
