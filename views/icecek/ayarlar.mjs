// Fotoğraftaki ambalajlar ve düzenlenebilir özel içecekler.
const MARKALAR = ['cocacola', 'sprite', 'fanta', 'pepsi', 'mirinda'];
function marka(ad, merkez, yari, ust, alt, etiket, kapak, sivi, kopukRenk, kopuk, cam) {
  return { tat: ad, ad, etiket, kapak, sivi, kopukRenk, kopuk, cam, sekil: 'mesrubat',
    yazi: '#ffffff', isik: 0.05, ambalaj: { ad, etiket, merkez, yari, ust, alt } };
}
const TATLAR = {
  cocacola: marka('Coca-Cola', 148, 86, 265, 365, '#d70913', '#ed1522', '#1d0503', '#d6ad83', 0.84),
  sprite: marka('Sprite', 385, 85, 264, 365, '#009b2b', '#0dbe42', '#49eb13', '#efffdc', 0.54, '#39c84e'),
  fanta: marka('Fanta', 632, 84, 269, 369, '#ff7611', '#0552e8', '#ff9200', '#ffd583', 0.58),
  pepsi: marka('Pepsi', 874, 83, 257, 360, '#0827ba', '#0036d8', '#160403', '#e1b991', 0.78),
  mirinda: marka('Mirinda', 1121, 86, 258, 359, '#ff6700', '#009540', '#ff8300', '#ffd78f', 0.65),
  kola: { tat: 'Kola', ad: 'Kara Kola', sivi: '#2a0d06', etiket: '#b5121b', yazi: '#ffffff', kapak: '#b5121b', kopukRenk: '#d9b48c', isik: 0.05, kopuk: 0.8, sekil: 'klasik' },
  portakal: { tat: 'Portakal', ad: 'Portika', sivi: '#ff7a00', etiket: '#1d4fb8', yazi: '#ffffff', kapak: '#ff8a1f', kopukRenk: '#ffe0b0', isik: 0.25, kopuk: 0.6, sekil: 'bombeli' },
  limon: { tat: 'Limon', ad: 'Limonata', sivi: '#dff0d8', saydam: true, etiket: '#0f8a46', yazi: '#fff27a', kapak: '#f4d21f', kopukRenk: '#ffffff', cam: '#8fd6a4', isik: 0.05, kopuk: 0.55, sekil: 'ince' },
  cilek: { tat: 'Çilek', ad: 'Çilekza', sivi: '#d90f3a', etiket: '#ffd9e2', yazi: '#b00d3a', kapak: '#e8456b', kopukRenk: '#ffc4d2', isik: 0.22, kopuk: 0.65, sekil: 'bombeli' },
  gazoz: { tat: 'Gazoz', ad: 'Buz Gazoz', sivi: '#eef6fa', saydam: true, etiket: '#0b5fa5', yazi: '#ffffff', kapak: '#e9edf0', kopukRenk: '#ffffff', isik: 0.05, kopuk: 0.7, sekil: 'klasik' },
  mavi: { tat: 'Mavi böğürtlen', ad: 'Mavera', sivi: '#1257e0', etiket: '#111a3a', yazi: '#7fe3ff', kapak: '#2f7df0', kopukRenk: '#cfe4ff', isik: 0.25, kopuk: 0.6, sekil: 'ince' },
  elma: { tat: 'Yeşil elma', ad: 'Elmacık', sivi: '#6fc21a', etiket: '#f6f3d8', yazi: '#2f7d12', kapak: '#5fae1c', kopukRenk: '#eaffc9', isik: 0.2, kopuk: 0.6, sekil: 'klasik' },
  uzum: { tat: 'Üzüm', ad: 'Morella', sivi: '#4d0f78', etiket: '#efe2ff', yazi: '#5a1690', kapak: '#7b35b5', kopukRenk: '#e2c8f5', isik: 0.15, kopuk: 0.7, sekil: 'bombeli' },
};
const yeni = (tur) => ({ tur, ...TATLAR[tur] });
const VARSAYILAN = { surum: 2, icecekler: MARKALAR.map(yeni), zemin: '#3f8f5a', duvar: '#94d4e5', acacak: '#d0313e', bardak: 'kesme', kamera: 'normal', sira: 'soldan', tempo: 'normal', boyut: '1920x1080', fps: '30', kalite: 'yuksek', tohum: 1 };
const SECENEK = { bardak: ['kesme', 'duz'], kamera: ['normal', 'alcak', 'ust'], sira: ['soldan', 'sagdan', 'karisik'], tempo: ['yavas', 'normal', 'hizli'], boyut: ['1920x1080', '1080x1920', '1080x1080', '1280x720'], fps: ['30', '60'], kalite: ['yuksek', 'hizli'] };
const RENK = /^#[0-9a-f]{6}$/i;
const ESKI = ['kola', 'mavi', 'limon', 'portakal', 'cilek'];
function eskiListe(l) {
  return l.length === ESKI.length && l.every((c, i) => c.tur === ESKI[i] &&
    ['ad', 'sivi', 'etiket', 'yazi'].every(k => c[k] === TATLAR[c.tur][k]));
}

function oku(kayit) {
  const a = structuredClone(VARSAYILAN);
  try {
    const s = JSON.parse(kayit) || {};
    for (const [k, l] of Object.entries(SECENEK)) if (l.includes(s[k])) a[k] = s[k];
    for (const k of ['zemin', 'duvar', 'acacak']) if (typeof s[k] === 'string' && RENK.test(s[k])) a[k] = s[k];
    if (Number.isInteger(s.tohum)) a.tohum = s.tohum;
    const l = (Array.isArray(s.icecekler) ? s.icecekler : []).filter((c) => Object.hasOwn(TATLAR, c?.tur)).slice(0, 5).map((c) => {
      const y = yeni(c.tur); if (typeof c.ad === 'string') y.ad = c.ad.slice(0, 16);
      for (const k of ['sivi', 'etiket', 'yazi']) if (RENK.test(c[k])) y[k] = c[k];
      if (c.kopuk >= 0.1 && c.kopuk <= 1) y.kopuk = +c.kopuk; return y;
    });
    if (s.surum === undefined && eskiListe(l)) {
      // Eski hazır listeyi bir kez dönüştür. Kişisel köpük ve video ayarlarını koru.
      if (a.duvar === '#d9d4cc') a.duvar = VARSAYILAN.duvar;
      l.forEach((c, i) => {
        if (c.kopuk !== TATLAR[c.tur].kopuk) a.icecekler[i].kopuk = c.kopuk;
      });
    } else if (l.length) a.icecekler = l;
  } catch { /* bozuk kayıt: varsayılanla devam */ }
  return a;
}
export { MARKALAR, TATLAR, yeni, VARSAYILAN, oku };
