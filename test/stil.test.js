'use strict';
// Video stil çıkarıcı: YouTube'a ve Claude'a bağlanmadan dener.
const test = require('node:test');
const assert = require('node:assert');

process.env.ANTHROPIC_API_KEY = 'sahte-test-anahtari';
const Anthropic = require('@anthropic-ai/sdk');
const stil = require('../stil');

const SPEC = 'https://i.ytimg.com/sb/aircAruvnKk/storyboard3_L$L/$N.jpg?sqp=-oaymwENSDfyq4qpAwVwAcABBqLzl_8DBgivyL_HBg==|48#27#100#10#10#0#default#rs$AAA|80#45#113#10#10#10000#M$M#rs$BBB|160#90#113#5#5#10000#M$M#rs$B2|320#180#113#3#3#10000#M$M#rs$CCC';

const SAMPLE = {
  skill_name: 'Karanlık Matematik Animasyonu!', description: '3B1B tarzında video hazırlarken kullan.', summary: 'Siyah zemin, mavi tonlar.',
  visual: { palette: [{ hex: '#000000', role: 'arka plan' }, { hex: '3B9BB4', role: 'karakter' }, { hex: 'kırmızı', role: 'x' }], lighting: 'düz', framing: 'ortalı', camera: 'sabit', typography: 'serif | ince', graphics: 'vektör', setting: 'yok' },
  editing: { pacing: 'yavaş', transitions: 'morph', opening: 'soru', broll: 'yok', structure: [{ time: '0:00-1:00', part: 'Giriş', note: 'soru sorulur' }] },
  narration: 'sakin', do: ['siyah zemin kullan'], dont: ['canlı çekim'], shot_template: '[nesne] siyah zeminde', unknowns: ['müzik'],
};

test('storyboard tanımından en büyük seviyenin karelerini çıkarır', () => {
  const sb = stil.parseSpec(SPEC, 1120);
  assert.deepStrictEqual([sb.w, sb.h, sb.count, sb.cols, sb.rows, sb.interval], [320, 180, 113, 3, 3, 10]);
  assert.strictEqual(sb.sheets.length, 13);
  assert.strictEqual(sb.sheets[12], 'https://i.ytimg.com/sb/aircAruvnKk/storyboard3_L3/M12.jpg?sqp=-oaymwENSDfyq4qpAwVwAcABBqLzl_8DBgivyL_HBg==&sigh=rs$CCC');
  assert.ok(sb.sheets.every(stil.sheetOk));
  assert.strictEqual(stil.parseSpec('https://evil.com/x|1#1#1#1#1#0#a#b', 10), null);
});

test('kare vekili yalnızca YouTube storyboard adreslerini kabul eder', () => {
  assert.ok(!stil.sheetOk('https://i.ytimg.com/vi/aircAruvnKk/hqdefault.jpg'));
  assert.ok(!stil.sheetOk('https://evil.com/sb/aircAruvnKk/storyboard3_L3/M0.jpg?sqp=a'));
  assert.ok(!stil.sheetOk('https://i.ytimg.com.evil.com/sb/aircAruvnKk/storyboard3_L3/M0.jpg?sqp=a'));
  assert.ok(!stil.sheetOk('http://i.ytimg.com/sb/aircAruvnKk/storyboard3_L3/M0.jpg?sqp=a'));
});

test('oynatıcı verisini izleme sayfasından okur', () => {
  const html = '<script>var ytInitialPlayerResponse = {"videoDetails":{"title":"a;b"}};var meta = 1;</script>';
  assert.strictEqual(stil.playerResponse(html).videoDetails.title, 'a;b');
  assert.strictEqual(stil.playerResponse('<html></html>'), null);
});

test('ölçümleri sınırlar, geçersiz renkleri atar', () => {
  const m = stil.cleanMetrics({ frames: 99999, step: 2, changeRate: 'x', palette: [{ hex: '#ABCDEF', pct: 30 }, { hex: 'red', pct: 5 }], quarters: [1, 2, 3, 4, 5] });
  assert.strictEqual(m.frames, 5000);
  assert.strictEqual(m.changeRate, null);
  assert.deepStrictEqual(m.palette, [{ hex: '#abcdef', pct: 30 }]);
  assert.strictEqual(m.quarters.length, 4);
});

test('sohbet cevabını okur ve SKILL.md üretir', () => {
  const r = stil.parseChat('İşte:\n```json\n' + JSON.stringify(SAMPLE) + '\n```');
  assert.strictEqual(r.name, 'karanlik-matematik-animasyonu');
  assert.deepStrictEqual(r.visual.palette.map((p) => p.hex), ['#000000', '#3b9bb4']);
  const md = stil.skillMd(r, { id: 'aircAruvnKk', title: 'Sinir ağı nedir?', channel: '3B1B' }, stil.cleanMetrics({ frames: 113, step: 10, avgHold: 12, perMin: 5, brightness: 10, saturation: 20, contrast: 30, warm: 5 }), { refs: true });
  assert.match(md, /^---\nname: karanlik-matematik-animasyonu\ndescription: "3B1B tarzında video hazırlarken kullan."\n---\n/);
  assert.match(md, /\| `#3b9bb4` \| karakter \|/);
  assert.match(md, /serif \| ince/); // tablo dışındaki düz metin olduğu gibi kalır
  assert.match(md, /\| 0:00-1:00 \| Giriş \| soru sorulur \|/);
  assert.match(md, /`referans\/`/);
  assert.throws(() => stil.parseChat('merhaba'), stil.StilError);
  assert.throws(() => stil.parseChat('{"summary":"x"}'), /görsel dil/);
});

test('komut ölçümleri ve konuşma metnini içerir', () => {
  const p = stil.chatPrompt({ video: { title: 'Başlık', duration: 125 }, metrics: stil.cleanMetrics({ frames: 50, step: 2, changes: 10, palette: [{ hex: '#112233', pct: 40 }] }), sheets: 2, transcript: 'merhaba dünya' });
  assert.match(p, /Süre: 2:05/);
  assert.match(p, /#112233 \(%40\)/);
  assert.match(p, /2 görsel/);
  assert.match(p, /merhaba dünya/);
  assert.match(p, /```json/);
});

test('doğrudan çözümlemede görselleri ve şemayı gönderir', async () => {
  const proto = (Anthropic.default || Anthropic).Beta.Messages.prototype;
  const orig = proto.create;
  let sent = null;
  proto.create = async function (body) { sent = body; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(SAMPLE) }] }; };
  try {
    const r = await stil.analyze({ video: { title: 'x' }, metrics: null, transcript: '', images: [{ mediaType: 'image/jpeg', data: 'AAAA' }, { mediaType: 'image/jpeg', data: 'BBBB' }] });
    assert.strictEqual(r.name, 'karanlik-matematik-animasyonu');
    assert.strictEqual(sent.model, 'claude-opus-5-5');
    assert.strictEqual(sent.messages[0].content.filter((c) => c.type === 'image').length, 2);
    assert.strictEqual(sent.output_config.format.type, 'json_schema');
  } finally { proto.create = orig; }
});

test('yer iminden gelen storyboard tanımını çözer, başka videonun karelerini reddeder', () => {
  const d = stil.fromSpec({ spec: SPEC, id: 'aircAruvnKk', title: 'Başlık', author: 'Kanal', length: '1120' });
  assert.strictEqual(d.video.id, 'aircAruvnKk');
  assert.strictEqual(d.video.duration, 1120);
  assert.strictEqual(d.sb.sheets.length, 13);
  assert.throws(() => stil.fromSpec({ spec: SPEC, id: 'dQw4w9WgXcQ', length: 10 }), stil.StilError);
  assert.throws(() => stil.fromSpec({ spec: 'https://evil.com/sb/x|1#1#1#1#1#0#a#b', id: 'aircAruvnKk' }), stil.StilError);
});
