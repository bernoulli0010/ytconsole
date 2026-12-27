import { MARKALAR, TATLAR, yeni, VARSAYILAN, oku } from './ayarlar.mjs';
// İçecek simülasyonu sayfası: ayarlar, önizleme ve video indirme
import { AN, plan } from './zaman.mjs';
import { sesUret } from './ses.mjs';
import { sahneKur } from './sahne.mjs';
import { videoYap, destek } from './video.mjs';

const kok = document.querySelector('[data-icecek]'), $ = (k) => kok.querySelector(`[data-${k}]`), HZ = 48000, ANAHTAR = 'icecek-ayar-1';
function kayitOku() {
  try { return oku(localStorage.getItem(ANAHTAR)); }
  catch { return oku(null); }
}
const ambalajlar = new Image();
ambalajlar.src = '/icecek-simulasyonu/dosya/etiketler.webp';
let ayar = kayitOku(), sahne = null, canvas = null, sesB = null, sesSira = 0, t = 0, ctx = null, calan = null, mesgul = false, iptal = false, kare = 0;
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
for (const el of kok.querySelectorAll('[data-ayar]')) el.addEventListener('input', () => {
  const alan = el.dataset.ayar;
  ayar[alan] = el.value;
  if (alan === 'acacak') {
    kaydet();
    if (sahne) {
      sahne.acacakRengi(el.value);
      if (!calan) goster();
    }
  } else if (alan === 'fps') kaydet();
  else degisti();
});
$('acacak-goster').onclick = () => {
  if (!sahne || mesgul) return;
  dur();
  const p = plan(ayar);
  t = p.baslar[p.sira[0]] + (AN.ac - 0.1) * p.k;
  goster();
  $('ekran').scrollIntoView({ block: 'nearest' });
};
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
