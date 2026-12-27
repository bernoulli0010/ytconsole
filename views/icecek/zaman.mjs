// İçecek simülasyonunun zaman çizelgesi. Sahne ve ses aynı süreleri buradan okur;
// verilen her an için sonuç hep aynıdır, bu yüzden önizleme ile kayıt birebir tutar.
export const VIDEO_SURESI = { hizli: 205, normal: 210, yavas: 240 };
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
  const adet = ayar.icecekler.length;
  const toplam = Object.hasOwn(VIDEO_SURESI, ayar.tempo) ? VIDEO_SURESI[ayar.tempo] : VIDEO_SURESI.normal;
  // Giriş ve kapanış sabit kalır. Kalan süreyi içecekler eşit paylaşır.
  const k = (toplam - GIRIS - CIKIS) / (Math.max(1, adet) * SURE);
  const sira = acilisSirasi(adet, ayar.sira, ayar.tohum);
  const baslar = new Array(adet);
  sira.forEach((yer, n) => { baslar[yer] = GIRIS + n * SURE * k; });
  return { k, sira, baslar, toplam };
}

// Konumlar santimetre cinsinden. Önizlemede ileri/geri sararken de aynı rotayı izle.
export const BOY = 20, AGIZ = 1.22;
export const rafX = (i, adet) => (i - (adet - 1) / 2) * 9.2;

export function kapakKonumu(kd, raf) {
  // Kapağı bardakların önündeki boş şeride at. Her kapağın ayrı iniş noktası var.
  const f = sikistir(kd / 0.62), yol = 1 - (1 - sikistir(kd / 1.08)) ** 2;
  const spin = 2 * Math.PI * yumusak(f, 0.11, 0.94);
  const egim = spin - 0.28 * (1 - f);
  let h = 0.05 + (BOY - 0.3) * (1 - f * f) + 15 * f * (1 - f);
  for (const [bas, bit, boy] of [[0.62, 0.86, 1.6], [0.86, 1, 0.55], [1, 1.08, 0.16]]) {
    const t = sikistir((kd - bas) / (bit - bas));
    h += 4 * boy * t * (1 - t);
  }
  return { konum: [raf * 0.46 * yol, h, 12 + 8 * yol], spin, egim, f };
}

export function konum(x, raf, egim) {
  const y = yumusak;
  const donus = y(x, ...AN.don);
  const u = y(x, ...AN.gel) * (1 - donus);
  // Şişe, arka sıradaki komşularını geçtikten sonra yana kayar.
  // Dolu bardaklar üzerinden geçerken taban en az 10.5 cm yüksektedir.
  const kaldir = y(x, 5.05, 5.92);
  const yukseklik = 10.5 * y(u, 0, 0.29) * (1 - y(u, 0.75, 1) * (1 - kaldir));
  const merkez = y(u, 0.44, 0.95);
  const sx = raf * (1 - merkez) - 4.6 * merkez * kaldir;
  const sz = -7 + 19 * y(u, 0.06, 0.94);
  // Önce kendi kanalından çık, sonra komşu bardakların önünde ilerle.
  const v = y(x, ...AN.bardak) * (1 - donus);
  const yan = y(v, 0.43, 1);
  const bardak = [raf * 0.86 * (1 - yan) + 3.1 * yan, 1.2 * Math.sin(Math.PI * v), 2.5 + 10.5 * y(v, 0, 0.51)];
  const dokK = y(x, ...AN.egil) * (1 - y(x, ...AN.dogrul));
  const aci = egim * dokK, s = Math.sin(aci), k = Math.cos(aci);
  // Eğilirken gövdenin alt kenarı ve ters döndüğünde ağız, bardağın üstünde kalır.
  const px = dokK === 0 ? sx : Math.min(sx, 1.6 - AGIZ * k - BOY * s);
  const py = Math.max(yukseklik + 3.3 * s, 13.5 + AGIZ * s - BOY * k);
  const sise = [px, py, sz + dokK];
  return { sise, bardak, aci, dokK };
}
