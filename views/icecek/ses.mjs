// ASMR sesleri: hazır kayıt kullanılmaz, hepsi burada hesaplanır (telif sorunu olmaz).
import { AN, rastgele, sikistir } from './zaman.mjs';

function ekle(b, sr, t, sure, pan, uret) {
  const [L, R] = b, i0 = Math.max(0, Math.floor(t * sr)), n = Math.min(L.length - i0, Math.floor(sure * sr));
  const l = Math.cos((pan + 1) * Math.PI / 4), r = Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < n; i++) { const v = uret(i / sr, i); L[i0 + i] += v * l; R[i0 + i] += v * r; }
}
// Durum değişkenli süzgeç: alçak / bant / yüksek geçiren
function suzgec(sr) {
  let a = 0, b = 0;
  return (x, f, q) => {
    const g = Math.tan(Math.PI * Math.min(f, sr * 0.45) / sr), k = 1 / q, d = 1 / (1 + g * (g + k));
    const v1 = d * (a + g * (x - b)), v2 = b + g * v1;
    a = 2 * v1 - a; b = 2 * v2 - b;
    return [v2, v1 * k, x - k * v1 - v2];
  };
}
function cinlama(b, sr, t, pan, frekans, siddet, sonum, r) {
  const f = frekans.map((x) => [x * (0.985 + r() * 0.03), 0.4 + r() * 0.6, sonum * (0.7 + r() * 0.6)]);
  ekle(b, sr, t, 0.7, pan, (s) => {
    let v = (r() - 0.5) * Math.exp(-s * 900) * 1.6;
    f.forEach(([w, g, d], i) => { v += Math.sin(2 * Math.PI * w * s) * g * Math.exp(-s * d * (1 + i * 0.5)) / f.length; });
    return v * siddet * Math.min(1, s * 4000);
  });
}
function kabarcik(b, sr, t, pan, f, siddet, sure) {
  ekle(b, sr, t, sure, pan, (s) => Math.sin(2 * Math.PI * f * (s + 9 * s * s)) * Math.sin(Math.PI * s / sure) * Math.exp(-s * 40) * siddet);
}
// Köpük çıtırtısı: yoğunluğu zamanla değişen binlerce küçük tık
function citirti(b, sr, t0, sure, yogunluk, siddet, r) {
  let t = 0;
  while (t < sure) {
    const y = Math.max(8, yogunluk(t / sure)); t += -Math.log(1 - r()) / y;
    const f = 3500 + r() * 8500, g = siddet * (0.15 + r() ** 4);
    ekle(b, sr, t0 + t, 0.0035, r() * 1.6 - 0.8, (s) => Math.sin(2 * Math.PI * f * s) * Math.exp(-s * 1500) * g);
  }
}

export async function sesUret(sr, ayar, p, bekle = () => null) {
  const n = Math.ceil(p.toplam * sr), b = [new Float32Array(n), new Float32Array(n)];
  for (const yer of p.sira) {
    const c = ayar.icecekler[yer], t0 = p.baslar[yer], k = p.k, r = rastgele(ayar.tohum * 101 + yer * 17 + 5), an = (x) => t0 + x * k;
    const gaz = c.kopuk;
    cinlama(b, sr, an(AN.gel[1]) - 0.06, -0.1, [210, 1450, 2900], 0.16, 26, r);
    AN.vur.forEach((v) => cinlama(b, sr, an(v), -0.1, [1950, 3370, 5210, 7800], 0.26, 17, r));
    // Açacak kapağa değer, kapak açılır
    cinlama(b, sr, an(AN.acacak[1]) - 0.32 * k, 0.05, [2600, 4300, 6900], 0.13, 45, r);
    ekle(b, sr, an(AN.ac), 0.09, 0, (s) => (Math.sin(2 * Math.PI * (150 + 500 * Math.exp(-s * 60)) * s) * 0.8 + (r() - 0.5) * 1.3) * Math.exp(-s * 55) * 0.5);
    const h = suzgec(sr), hs = 2.6;
    ekle(b, sr, an(AN.ac) + 0.01, hs, 0.05, (s) => h(r() * 2 - 1, 4200 + 2600 * Math.exp(-s * 5), 0.8)[2] * (0.24 * Math.exp(-s * 5) + 0.07 * gaz * Math.exp(-s * 1.4)) * Math.min(1, s * 300) * sikistir((hs - s) * 4));
    // Kapak masada seker
    [0.62, 0.86, 1.0, 1.08].forEach((d, i) => cinlama(b, sr, an(AN.ac) + d, 0.45, [3100, 4700, 7300, 9100], 0.17 * 0.6 ** i, 24, r));
    citirti(b, sr, an(AN.kopuk[0]) + 0.1, (AN.kopuk[1] - AN.kopuk[0]) * k, (x) => (700 + 1100 * gaz) * (1 - x) ** 1.2, 0.12, r);
    cinlama(b, sr, an(AN.bardak[1]) - 0.05, 0.3, [880, 2350, 4100], 0.13, 20, r);
    // Dökülme: bardak doldukça tınısı incelir
    const s1 = suzgec(sr), s2 = suzgec(sr), sure = (AN.dok[1] - AN.dok[0]) * k; let dalga = 0;
    ekle(b, sr, an(AN.dok[0]) + 0.12, sure, 0.12, (s) => {
      const x = s / sure, g = r() * 2 - 1; dalga += (r() - 0.5 - dalga) * 0.0006;
      const f = 420 + 1500 * x ** 1.6;
      return (s1(g, f, 5)[1] * 0.75 + s2(g, 2600 + 900 * x, 0.9)[1] * 0.2) * sikistir(s * 9) * sikistir((sure - s) * 5) * (0.8 + dalga * 14);
    });
    for (let s = 0; s < sure - 0.1; s += 0.012 + r() * 0.04) kabarcik(b, sr, an(AN.dok[0]) + 0.15 + s, r() * 0.8 - 0.3, 380 + r() * 900 + 900 * (s / sure), 0.05 + r() * 0.13, 0.02 + r() * 0.05);
    // Şişeden gelen "guluk" sesleri
    for (let s = 0.1; s < sure * 0.8; s += 0.17 + r() * 0.06) kabarcik(b, sr, an(AN.dok[0]) + s, -0.15, 190 + r() * 60 + 90 * (s / sure), 0.3, 0.085);
    citirti(b, sr, an(AN.dok[0]) + 0.3, (AN.don[1] - AN.dok[0]) * k, (x) => (500 + 2300 * gaz) * Math.min(1, x * 5) * (1 - x) ** 1.1, 0.15, r);
    cinlama(b, sr, an(AN.don[1]) - 0.08, 0.2, [240, 1600, 3100], 0.13, 28, r);
    await bekle();
  }
  // Tepe değerini sınırla
  let tepe = 0; for (const x of b) for (let i = 0; i < n; i++) { const v = Math.abs(x[i]); if (v > tepe) tepe = v; }
  const kaz = tepe > 0 ? 0.85 / tepe : 1;
  for (const x of b) for (let i = 0; i < n; i++) x[i] *= kaz;
  return b;
}
