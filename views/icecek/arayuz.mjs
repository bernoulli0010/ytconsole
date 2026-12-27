// İçecek simülasyonu sayfası: ayarlar, önizleme ve video indirme
import { plan } from './zaman.mjs';
import { sesUret } from './ses.mjs';
import { sahneKur } from './sahne.mjs';
import { videoYap, destek } from './video.mjs';

const kok = document.querySelector('[data-icecek]'), $ = (k) => kok.querySelector(`[data-${k}]`), HZ = 48000, ANAHTAR = 'icecek-ayar-1';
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
const VARSAYILAN = { icecekler: MARKALAR.map(yeni), zemin: '#3f8f5a', duvar: '#94d4e5', bardak: 'kesme', kamera: 'normal', sira: 'soldan', tempo: 'normal', boyut: '1920x1080', fps: '30', kalite: 'yuksek', tohum: 1 };
const SECENEK = { bardak: ['kesme', 'duz'], kamera: ['normal', 'alcak', 'ust'], sira: ['soldan', 'sagdan', 'karisik'], tempo: ['yavas', 'normal', 'hizli'], boyut: ['1920x1080', '1080x1920', '1080x1080', '1280x720'], fps: ['30', '60'], kalite: ['yuksek', 'hizli'] };
const RENK = /^#[0-9a-f]{6}$/i;
function oku() {
  const a = structuredClone(VARSAYILAN);
  try {
    const s = JSON.parse(localStorage.getItem(ANAHTAR)) || {};
    for (const [k, l] of Object.entries(SECENEK)) if (l.includes(s[k])) a[k] = s[k];
    for (const k of ['zemin', 'duvar']) if (RENK.test(s[k])) a[k] = s[k];
    if (Number.isInteger(s.tohum)) a.tohum = s.tohum;
    const l = (Array.isArray(s.icecekler) ? s.icecekler : []).filter((c) => TATLAR[c?.tur]).slice(0, 5).map((c) => {
      const y = yeni(c.tur); if (typeof c.ad === 'string') y.ad = c.ad.slice(0, 16);
      for (const k of ['sivi', 'etiket', 'yazi']) if (RENK.test(c[k])) y[k] = c[k];
      if (c.kopuk >= 0.1 && c.kopuk <= 1) y.kopuk = +c.kopuk; return y;
    });
    if (l.length) a.icecekler = l;
  } catch { /* bozuk kayıt: varsayılanla devam */ }
  return a;
}
const ambalajlar = new Image();
ambalajlar.src = '/icecek-simulasyonu/dosya/etiketler.webp';
let ayar = oku(), sahne = null, canvas = null, sesB = null, sesSira = 0, t = 0, ctx = null, calan = null, mesgul = false, iptal = false, kare = 0;
const bicim = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const durum = (m) => { $('durum').textContent = m; };
function hata(m) { $('hata').textContent = m || ''; $('hata').hidden = !m; }
const boyutlar = () => ayar.boyut.split('x').map(Number);

function kur() {
  dur(); sahne?.birak(); sahne = null; sesB = null; sesSira++;
  // Her kurulumda yeni canvas: eski WebGL bağlamı tamamen bırakılır
  canvas = document.createElement('canvas'); $('ekran').replaceChildren(canvas);
  try { sahne = sahneKur(canvas, ayar, ambalajlar); } catch (e) { console.error(e); hata('3B sahne açılamadı. Tarayıcıda donanım hızlandırmanın açık olduğunu kontrol et.'); return; }
  const [w, h] = boyutlar(); $('ekran').style.aspectRatio = `${w} / ${h}`; $('ekran').classList.toggle('dikey', h > w);
  onizlemeBoyu(); $('zaman').max = sahne.plan.toplam; t = Math.min(t, sahne.plan.toplam); goster();
}
function onizlemeBoyu() { const [w, h] = boyutlar(), k = Math.min(1, 960 / Math.max(w, h)); sahne.boyut(Math.round(w * k / 2) * 2, Math.round(h * k / 2) * 2); }
function goster() { if (!sahne) return; sahne.ciz(t); $('zaman').value = t; $('saat').textContent = `${bicim(t)} / ${bicim(sahne.plan.toplam)}`; }
const kaydet = () => { try { localStorage.setItem(ANAHTAR, JSON.stringify(ayar)); } catch { /* kayıt kapalı olabilir */ } };
let bekleyen = 0;
function degisti() { kaydet(); clearTimeout(bekleyen); bekleyen = setTimeout(kur, 250); }

async function sesHazir() {
  if (sesB) return sesB;
  const no = ++sesSira, b = await sesUret(HZ, ayar, plan(ayar), () => new Promise((ok) => setTimeout(ok, 0)));
  if (no !== sesSira) return null;
  return (sesB = b);
}
function dur() { cancelAnimationFrame(kare); if (calan) { try { calan.stop(); } catch { /* zaten durdu */ } calan = null; } $('oynat').textContent = 'Oynat'; }
async function oynat() {
  if (calan) return dur();
  if (!sahne || mesgul) return;
  hata(''); ctx = ctx || new AudioContext({ sampleRate: HZ }); ctx.resume(); $('oynat').disabled = true; durum('Sesler hazırlanıyor…');
  let b; try { b = await sesHazir(); } finally { $('oynat').disabled = false; durum(''); }
  if (!b || mesgul) return;
  if (t >= sahne.plan.toplam - 0.05) t = 0;
  const buf = ctx.createBuffer(2, b[0].length, HZ); b.forEach((x, i) => buf.copyToChannel(x, i));
  calan = ctx.createBufferSource(); calan.buffer = buf; calan.connect(ctx.destination); const bas = ctx.currentTime + 0.05, t0 = t; calan.start(bas, t0); $('oynat').textContent = 'Durdur';
  const adim = () => { if (!calan) return; t = Math.min(sahne.plan.toplam, t0 + Math.max(0, ctx.currentTime - bas)); goster(); if (t >= sahne.plan.toplam) dur(); else kare = requestAnimationFrame(adim); };
  adim();
}
async function indir() {
  if (mesgul) { iptal = true; return; }
  if (!sahne) return;
  if (!destek()) return hata('Bu tarayıcı video oluşturamıyor. Sayfayı bilgisayarda Chrome ya da Edge ile aç.');
  clearTimeout(bekleyen); kur(); if (!sahne) return;
  hata(''); mesgul = true; iptal = false; $('ayarlar').disabled = true; $('oynat').disabled = $('zaman').disabled = true; $('indir').textContent = 'İptal et'; $('ilerleme').hidden = false; $('ilerleme').value = 0;
  let kilit; try { kilit = await navigator.wakeLock?.request('screen'); } catch { /* isteğe bağlı */ }
  try {
    durum('Sesler hazırlanıyor…'); const ses = await sesHazir(), [w, h] = boyutlar(), bas = performance.now(); sahne.boyut(w, h);
    const blob = await videoYap({ canvas, ciz: sahne.ciz, sure: sahne.plan.toplam, fps: +ayar.fps, ses, hz: HZ, iptal: () => iptal, ilerle: (x) => {
      $('ilerleme').value = x; const g = (performance.now() - bas) / 1000; durum(`Video oluşturuluyor: %${Math.floor(x * 100)}${g > 3 ? ` · yaklaşık ${bicim(g / x - g)} kaldı` : ''}`); } });
    if (!blob) durum('Video iptal edildi.');
    else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `icecek-simulasyonu-${ayar.boyut}.mp4`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      durum(`Video hazır, indirildi (${(blob.size / 1048576).toFixed(0)} MB).`);
    }
  } catch (e) { console.error(e); durum(''); hata(e.message || 'Video oluşturulamadı.'); } finally {
    mesgul = false; kilit?.release().catch(() => {}); $('ayarlar').disabled = false; $('oynat').disabled = $('zaman').disabled = false; $('indir').textContent = 'Videoyu indir'; $('ilerleme').hidden = true; onizlemeBoyu(); goster();
  }
}

// ---------- İçecek listesi ----------
function liste() {
  const ul = $('liste'); ul.replaceChildren(...ayar.icecekler.map((c, i) => {
    const li = $('kalip').content.firstElementChild.cloneNode(true), q = (k) => li.querySelector(`[data-k="${k}"]`);
    q('no').textContent = i + 1; const s = q('tur'); s.append(...Object.entries(TATLAR).map(([k, v]) => new Option(v.tat, k))); s.value = c.tur;
    s.onchange = () => { ayar.icecekler[i] = yeni(s.value); liste(); degisti(); };
    for (const k of ['ad', 'sivi', 'etiket', 'yazi']) { q(k).value = c[k]; q(k).oninput = () => { c[k] = q(k).value; degisti(); }; }
    q('kopuk').value = c.kopuk * 100; q('kopuk').oninput = () => { c.kopuk = q('kopuk').value / 100; degisti(); };
    const tasi = (y) => { const [x] = ayar.icecekler.splice(i, 1); ayar.icecekler.splice(y, 0, x); liste(); degisti(); $('liste').children[y].querySelector('[data-k="tur"]').focus(); };
    q('sol').disabled = i === 0; q('sag').disabled = i === ayar.icecekler.length - 1; q('sol').onclick = () => tasi(i - 1); q('sag').onclick = () => tasi(i + 1);
    q('sil').disabled = ayar.icecekler.length === 1; q('sil').onclick = () => { ayar.icecekler.splice(i, 1); liste(); degisti(); $('ekle').focus(); };
    return li;
  }));
  $('ekle').disabled = ayar.icecekler.length >= 5;
}
function formuDoldur() { for (const el of kok.querySelectorAll('[data-ayar]')) el.value = ayar[el.dataset.ayar]; liste(); }
for (const el of kok.querySelectorAll('[data-ayar]')) el.addEventListener('input', () => { ayar[el.dataset.ayar] = el.value; if (el.dataset.ayar === 'fps') kaydet(); else degisti(); });
$('ekle').onclick = () => { const var_ = new Set(ayar.icecekler.map((c) => c.tur)); ayar.icecekler.push(yeni(Object.keys(TATLAR).find((k) => !var_.has(k)) || 'kola')); liste(); degisti(); };
$('marka').onclick = () => { ayar.icecekler = MARKALAR.map(yeni); t = 0; formuDoldur(); degisti(); };
$('sifirla').onclick = () => { ayar = structuredClone(VARSAYILAN); t = 0; formuDoldur(); degisti(); };
$('karistir').onclick = () => { ayar.tohum = 1 + Math.floor(Math.random() * 1e6); degisti(); };
$('oynat').onclick = oynat; $('indir').onclick = indir;
$('zaman').oninput = () => { dur(); t = +$('zaman').value; goster(); };
addEventListener('beforeunload', (e) => { if (mesgul) e.preventDefault(); });

formuDoldur();
Promise.allSettled([document.fonts.load('800 100px "TASA Orbiter"'), ambalajlar.decode()]).then(() => {
  kur();
  if (!ambalajlar.naturalWidth) durum('Marka görselleri yüklenemedi. Yazılı etiketler kullanılıyor.');
});
