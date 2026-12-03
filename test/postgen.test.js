'use strict';
// Gönderi oluşturucu: Claude'a gerçekten bağlanmadan, sahte yanıtla dener.
const test = require('node:test');
const assert = require('node:assert');

process.env.ANTHROPIC_API_KEY = 'sahte-test-anahtari';
const Anthropic = require('@anthropic-ai/sdk');
const postgen = require('../postgen');

function fakeReply(json, stop = 'end_turn') {
  const proto = (Anthropic.default || Anthropic).Beta.Messages.prototype;
  const orig = proto.create;
  let sent = null;
  proto.create = async function (body) { sent = body; return { stop_reason: stop, content: [{ type: 'text', text: JSON.stringify(json) }] }; };
  return { restore: () => { proto.create = orig; }, sent: () => sent };
}

test('video adresinden kimlik çıkarır', () => {
  assert.strictEqual(postgen.videoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3'), 'dQw4w9WgXcQ');
  assert.strictEqual(postgen.videoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.strictEqual(postgen.videoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.strictEqual(postgen.videoId('https://evil.com/watch?v=dQw4w9WgXcQ'), null);
  assert.strictEqual(postgen.videoId('merhaba'), null);
});

test('test gönderisini temizler, fazla alanları atar', async () => {
  const f = fakeReply({ posts: [
    { text: 'Soru?', options: ['a', 'b', 'c'], correct_index: 2, explanation: 'çünkü', image_prompt: 'x', option_images: ['y'] },
    { text: '', options: [], correct_index: -1, explanation: '', image_prompt: '', option_images: [] },
    { text: 'Soru 2', options: ['a', 'b'], correct_index: 9, explanation: '', image_prompt: '', option_images: [] },
  ] });
  try {
    const posts = await postgen.generate({ source: 'serbest', text: 'kahve', type: 'test', mood: 'samimi', goal: 'etkilesim', lang: 'tr' });
    assert.strictEqual(posts.length, 2);
    assert.deepStrictEqual(posts[0], { text: 'Soru?', options: ['a', 'b', 'c'], correct: 2, explanation: 'çünkü', image: '', optionImages: [] });
    assert.strictEqual(posts[1].correct, -1);
    const body = f.sent();
    assert.strictEqual(body.model, 'claude-opus-5-5');
    assert.strictEqual(body.output_config.format.type, 'json_schema');
    assert.match(body.messages[0].content, /Gönderi tipi: Test/);
  } finally { f.restore(); }
});

test('ret yanıtında anlaşılır hata verir', async () => {
  const f = fakeReply({}, 'refusal');
  try {
    await assert.rejects(postgen.generate({ source: 'serbest', text: 'x', type: 'metin', mood: 'samimi', goal: 'etkilesim', lang: 'auto' }), postgen.GenError);
  } finally { f.restore(); }
});

test('anahtarsız yol: komut hazırlar ve yapıştırılan cevabı okur', () => {
  const prompt = postgen.chatPrompt({ source: 'serbest', text: 'kahve', type: 'anket', mood: 'samimi', goal: 'etkilesim', lang: 'tr' });
  assert.match(prompt, /Gönderi tipi: Anket/);
  assert.match(prompt, /```json/);
  const reply = 'Tabii, işte gönderiler:\n```json\n{"posts":[{"text":"Hangisi?","options":["Türk kahvesi","Filtre"],"correct_index":-1,"explanation":"","image_prompt":"","option_images":[]}]}\n```\nBaşka bir şey?';
  const posts = postgen.parseReply(reply, 'anket');
  assert.deepStrictEqual(posts, [{ text: 'Hangisi?', options: ['Türk kahvesi', 'Filtre'], correct: -1, explanation: '', image: '', optionImages: [] }]);
  assert.throws(() => postgen.parseReply('merhaba', 'metin'), postgen.GenError);
  assert.throws(() => postgen.parseReply('{bozuk', 'metin'), postgen.GenError);
});
