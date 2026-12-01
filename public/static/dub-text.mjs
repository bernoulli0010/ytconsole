// Canlı dublajın metin kuralları: yarım cümleyi bekletme ve İngilizceyi çeviri modelinin anlayacağı hâle getirme.
// Tarayıcıya bağlı değildir; test/dub.test.js doğrudan dener.

const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });
const MAX_TAIL = 300; // yarım cümle en fazla bu kadar bekletilir (karakter)

// Cümle bu kelimelerden biriyle bitiyorsa devamı gelecektir
const DANGLING = /(?:,|\b(?:a|an|the|and|or|but|because|if|than|of|to|from|with|for|at|by|into|just|very|really|my|your|our|their|is|are|was|were|it's|that's|i'm|you're|we're|they're))$/i;
// Konuşma tanıma sonuna nokta koysa bile bu kelimelerle cümle bitmez ("That's what it is." gibi bitebilenler burada yok)
const DANGLING_DOT = /\b(?:a|an|the|and|or|but|than|just|my|your|our|their|it's|i'm|you're|we're|they're)\.$/i;
const DONE = /[.!?]["”']?$/;
const ENDS_WITH_NUMBER = /\d\.$/;
// Konuşma tanıma "30 thousand" sözünü "30." ve "Thousand" diye ayırabiliyor
const SPLIT_NUMBER = /(\d)\.?\s+(hundred|thousand|million|billion|percent)\b/gi;

/**
 * Bekleyen metinle yeni metni birleştirip cümlelere ayırır.
 * mode: 'pause' = konuşmacı durakladı, 'cut' = konuşma sürerken bölündü, 'flush' = uzun sessizlik (her şeyi bırak)
 */
export function splitSentences(tail, text, mode) {
  const all = `${tail} ${text}`.trim().replace(SPLIT_NUMBER, (_, n, unit) => `${n} ${unit.toLowerCase()}`);
  const ready = [...sentences.segment(all)].map((g) => g.segment.trim()).filter((t) => /[\p{L}\p{N}]/u.test(t));
  const last = ready.at(-1);
  if (!last || mode === 'flush' || last.length >= MAX_TAIL) return { ready, tail: '' };
  const open = /(?:\.\.\.|…)$/.test(last) || ENDS_WITH_NUMBER.test(last) || DANGLING_DOT.test(last) || (mode === 'cut' ? !DONE.test(last) : DANGLING.test(last));
  if (!open) return { ready, tail: '' };
  ready.pop();
  return { ready, tail: DANGLING_DOT.test(last) ? last.slice(0, -1) : last.replace(/(?:\.\.\.|…)$/, '') };
}

// Çeviri modelinin yanlış anladığı sözler -> doğru çevirdiği karşılıkları.
// Yeni kural eklemeden önce iki hâlini de modelle çevirip karşılaştır.
const FIXES = [
  [/\bminecraft bedrock\b/gi, 'Minecraft Bedrock'],
  [/\bminecraft\b/gi, 'Minecraft'],
  [/\byoutube\b/gi, 'YouTube'],
  [/\bHundred Days\b/g, '100 days'], // yalnızca büyük harfli başlık hâli: "two hundred days" değişmemeli
  [/^never (?:fucking|freaking) mind\b/i, 'Never mind'],
  [/^(?:wait,? )?hold on[.!]?$/i, 'Wait a minute.'],
  [/\bremotely worth\b/gi, 'even slightly worth'],
  [/^it doesn['’]t take a genius to see that\b/i, 'It is easy to see that'],
  [/\bthumbnail(s?)\b/gi, 'video cover$1'],
  [/\bAVD\b/g, 'average view duration'],
];

// Yalnızca çeviriye giden metin değişir; ekranda konuşmacının sözü aynen görünür
export function prepareForTranslation(sentence) {
  let s = sentence;
  for (const [from, to] of FIXES) s = s.replace(from, to);
  return /[\p{L}\p{N}]$/u.test(s) ? s + '.' : s; // model, noktasız kısa sözleri daha kötü çeviriyor
}

// "İkizler" sözcüğünün ekleri -> "Gemini" için doğru biçimleri
const SUFFIX = { e: 'ye', i: 'yi', in: 'nin', de: 'de', den: 'den', le: 'yle' };

// İki çeviri modeli de Google Gemini'yi bazen burç sanıyor
export function fixTranslation(en, tr) {
  if (!/\bGemini\b/.test(en) || /zodiac|horoscope|astrolog|star sign/i.test(en)) return tr;
  return tr.replace(/(?<!\p{L})İkizler(?: burcu)?(?:['’]?(den|de|in|le|e|i))?(?!\p{L})/gu, (_, s) => 'Gemini' + (s ? "'" + SUFFIX[s] : ''));
}

/** Son `range` parçanın en sessiz yerini bulur: uzun konuşma kelimenin ortasından bölünmesin */
export function quietestSplit(probs, range) {
  let best = probs.length;
  let min = Infinity;
  for (let i = Math.max(1, probs.length - range); i < probs.length - 1; i++) {
    const p = probs[i - 1] + probs[i] + probs[i + 1];
    if (p <= min) { min = p; best = i; }
  }
  return best;
}
