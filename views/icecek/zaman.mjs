// İçecek simülasyonunun zaman çizelgesi. Sahne ve ses aynı süreleri buradan okur;
// verilen her an için sonuç hep aynıdır, bu yüzden önizleme ile kayıt birebir tutar.
export const TEMPO = { yavas: 1.35, normal: 1, hizli: 0.72 };
export const GIRIS = 2.6, CIKIS = 4;
// Bir içeceğin adımları (normal hızda saniye)
export const AN = {
  gel: [0, 1.3], vur: [1.75, 2.1, 2.45], acacak: [2.9, 4.0], ac: 4.0, kopuk: [4.0, 6.4],
  bardak: [5.6, 6.8], egil: [6.4, 7.5], dok: [7.5, 12.2], dogrul: [12.2, 13.1], izle: [12.6, 15.2], don: [15.2, 16.8],
};
export const SURE = 16.8;

// Aynı debi eğrisinin integralini uçuş süresi kadar geciktirerek bardaktaki payı bul.
export function dokum(x) {
  const [bas, bit] = AN.dok, sure = bit - bas;
  const u = sikistir((x - bas) / sure);
  const v = sikistir((x - bas - 0.16) / (sure - 0.06));
  const hacim = t => (1.2 * t - 0.2 * t ** 6 - 0.072 * (1 - (1 - t) ** 12)) / 0.928;
  const debi = t => 1 - t ** 5 - 0.72 * (1 - t) ** 11;
  return {
    akan: hacim(u), dol: hacim(v),
    akim: debi(u) * yumusak(x, bas, bas + 0.1),
    darbe: debi(v) * yumusak(x, bas + 0.16, bas + 0.34),
  };
}

export function rastgele(tohum) { // mulberry32
  let a = tohum >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const sikistir = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const yumusak = (x, a = 0, b = 1) => { const t = sikistir((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Açılış sırası: içeceklerin masadaki yerlerini (soldan sağa) hangi sırayla açacağımız
export function acilisSirasi(adet, tur, tohum = 1) {
  const s = Array.from({ length: adet }, (_, i) => i);
  if (tur === 'sagdan') return s.reverse();
  if (tur === 'karisik') {
    const r = rastgele(tohum * 7919 + 13);
    for (let i = s.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [s[i], s[j]] = [s[j], s[i]]; }
  }
  return s;
}
export function plan(ayar) {
  const k = TEMPO[ayar.tempo] || 1, adet = ayar.icecekler.length;
  const sira = acilisSirasi(adet, ayar.sira, ayar.tohum);
  const baslar = new Array(adet);
  sira.forEach((yer, n) => { baslar[yer] = GIRIS + n * SURE * k; });
  return { k, sira, baslar, toplam: GIRIS + adet * SURE * k + CIKIS };
}
