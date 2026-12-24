// Videoyu kare kare kodlayıp MP4 dosyası yapar (WebCodecs). Bilgisayar yavaş olsa da kare atlanmaz.
const metin = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const u8 = (...a) => Uint8Array.from(a), u16 = (...a) => Uint8Array.from(a.flatMap((x) => [x >> 8 & 255, x & 255]));
const u32 = (...a) => { const b = new DataView(new ArrayBuffer(a.length * 4)); a.forEach((x, i) => b.setUint32(i * 4, x)); return new Uint8Array(b.buffer); };
function birles(ps) { const o = new Uint8Array(ps.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of ps) { o.set(p, i); i += p.length; } return o; }
const kutu = (ad, ...ic) => { const g = birles(ic); return birles([u32(g.length + 8), metin(ad), g]); };
const MATRIS = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

// iz: { tur, olcek, ornekler:[{boy, sure, anahtar}], parcalar:[{yer, adet}], kayit, w, h }
function izKutusu(iz, no, filmOlcek) {
  const sure = iz.ornekler.reduce((n, o) => n + o.sure, 0), filmSure = Math.round(sure / iz.olcek * filmOlcek), v = iz.tur === 'v';
  const stts = []; for (const o of iz.ornekler) { const s = stts.at(-1); if (s && s[1] === o.sure) s[0]++; else stts.push([1, o.sure]); }
  const stsc = []; iz.parcalar.forEach((p, i) => { if (stsc.at(-1)?.[1] !== p.adet) stsc.push([i + 1, p.adet, 1]); });
  const anahtar = iz.ornekler.flatMap((o, i) => (o.anahtar ? [i + 1] : []));
  return kutu('trak',
    kutu('tkhd', u32(3, 0, 0, no, 0, filmSure, 0, 0), u16(0, 0, v ? 0 : 0x100, 0), MATRIS, u32((iz.w || 0) * 65536, (iz.h || 0) * 65536)),
    kutu('mdia', kutu('mdhd', u32(0, 0, 0, iz.olcek, sure), u16(0x55c4, 0)),
      kutu('hdlr', u32(0, 0), metin(v ? 'vide' : 'soun'), u32(0, 0, 0), metin(v ? 'Video\0' : 'Ses\0')),
      kutu('minf', v ? kutu('vmhd', u32(1), u16(0, 0, 0, 0)) : kutu('smhd', u32(0, 0)),
        kutu('dinf', kutu('dref', u32(0, 1), kutu('url ', u32(1)))),
        kutu('stbl', kutu('stsd', u32(0, 1), iz.kayit),
          kutu('stts', u32(0, stts.length, ...stts.flat())), ...(v ? [kutu('stss', u32(0, anahtar.length, ...anahtar))] : []),
          kutu('stsc', u32(0, stsc.length, ...stsc.flat())), kutu('stsz', u32(0, 0, iz.ornekler.length), u32(...iz.ornekler.map((o) => o.boy))),
          kutu('stco', u32(0, iz.parcalar.length, ...iz.parcalar.map((p) => p.yer)))))));
}
const videoKaydi = (w, h, avcC) => kutu('avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(w, h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), kutu('avcC', avcC),
  kutu('colr', metin('nclx'), u16(1, 1, 1), u8(0)));
function sesKaydi(hz, asc, hiz) {
  const tanim = (t, ...ic) => { const g = birles(ic); return birles([u8(t, 0x80, 0x80, 0x80, g.length), g]); };
  return kutu('mp4a', u32(0), u16(0, 1), u32(0, 0), u16(2, 16), u32(0), u32(hz * 65536),
    kutu('esds', u32(0), tanim(3, u16(2), u8(0), tanim(4, u8(0x40, 0x15, 0, 0, 0), u32(hiz, hiz), tanim(5, asc)), tanim(6, u8(2)))));
}
// Video ve ses parçalarını yaklaşık birer saniyelik dilimlerle art arda dizer
export function mp4Yap({ w, h, fps, avcC, video, hz, asc, ses, sesHizi }) {
  const ftyp = kutu('ftyp', metin('isom'), u32(512), metin('isomiso2avc1mp41')), veri = [];
  const V = { tur: 'v', olcek: fps, w, h, ornekler: video.map((c) => ({ boy: c.veri.length, sure: 1, anahtar: c.anahtar })), parcalar: [], kayit: videoKaydi(w, h, avcC) };
  const S = { tur: 's', olcek: hz, ornekler: ses.map((c) => ({ boy: c.veri.length, sure: 1024 })), parcalar: [], kayit: sesKaydi(hz, asc, sesHizi) };
  let yer = ftyp.length + 8, a = 0, b = 0;
  const yaz = (iz, l) => { if (!l.length) return; iz.parcalar.push({ yer, adet: l.length }); for (const c of l) { veri.push(c.veri); yer += c.veri.length; } };
  for (let s = 1; a < video.length || b < ses.length; s++) {
    const a1 = Math.min(video.length, s * fps), son = a1 >= video.length; yaz(V, video.slice(a, a1)); a = a1;
    const b1 = son ? ses.length : Math.min(ses.length, Math.ceil(s * hz / 1024)); yaz(S, ses.slice(b, b1)); b = b1;
  }
  const sure = Math.round(Math.max(video.length / fps, ses.length * 1024 / hz) * 1000);
  const moov = kutu('moov', kutu('mvhd', u32(0, 0, 0, 1000, sure, 0x10000), u16(0x100, 0), u32(0, 0), MATRIS, u32(0, 0, 0, 0, 0, 0, 3)), izKutusu(V, 1, 1000), izKutusu(S, 2, 1000));
  return new Blob([ftyp, u32(yer - ftyp.length), metin('mdat'), ...veri, moov], { type: 'video/mp4' });
}

export const destek = () => typeof VideoEncoder === 'function' && typeof AudioEncoder === 'function';
const ara = () => new Promise((ok) => { const k = new MessageChannel(); k.port1.onmessage = () => { k.port1.close(); ok(); }; k.port2.postMessage(0); });
async function videoAyari(w, h, fps, hiz) {
  for (const codec of ['avc1.640033', 'avc1.64002a', 'avc1.4d002a', 'avc1.42002a']) for (const hardwareAcceleration of ['prefer-hardware', 'no-preference']) {
    const c = { codec, width: w, height: h, framerate: fps, bitrate: hiz, hardwareAcceleration, latencyMode: 'quality', avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(c)).supported) return c; } catch { /* sıradakini dene */ }
  }
  throw new Error('Tarayıcın bu boyutta H.264 video kodlayamıyor. Daha küçük bir boyut seç ya da Chrome veya Edge kullan.');
}

// ciz(t): kareyi canvas'a çizer. ses: [sol, sağ] Float32Array. iptal(): true dönerse durur.
export async function videoYap({ canvas, ciz, sure, fps, ses, hz, ilerle, iptal }) {
  const w = canvas.width, h = canvas.height, hiz = Math.round(w * h * fps * (fps > 30 ? 0.11 : 0.16)), sesHizi = 192000;
  const video = [], sesP = []; let avcC, asc, hata;
  const ayar = await videoAyari(w, h, fps, hiz), sa = { codec: 'mp4a.40.2', sampleRate: hz, numberOfChannels: 2, bitrate: sesHizi };
  if (!(await AudioEncoder.isConfigSupported(sa)).supported) throw new Error('Tarayıcın AAC ses kodlayamıyor. Chrome ya da Edge kullan.');
  const al = (l) => (c) => { const veri = new Uint8Array(c.byteLength); c.copyTo(veri); l.push({ veri, anahtar: c.type === 'key' }); };
  const oku = (d) => new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
  const vAl = al(video), sAl = al(sesP), bozul = (e) => { hata = hata || e; };
  const ve = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig?.description) avcC = avcC || oku(m.decoderConfig.description); vAl(c); }, error: bozul });
  const se = new AudioEncoder({ output: (c, m) => { if (m?.decoderConfig?.description) asc = asc || oku(m.decoderConfig.description); sAl(c); }, error: bozul });
  try {
    ve.configure(ayar); se.configure(sa);
    const n = ses[0].length, B = 4800;
    for (let i = 0; i < n; i += B) {
      const m = Math.min(B, n - i), d = new Float32Array(m * 2); d.set(ses[0].subarray(i, i + m)); d.set(ses[1].subarray(i, i + m), m);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: hz, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round(i / hz * 1e6), data: d }); se.encode(ad); ad.close();
      if (i % (B * 50) === 0) await ara();
    }
    const kare = Math.round(sure * fps);
    for (let i = 0; i < kare; i++) {
      if (hata) throw hata; if (iptal()) return null;
      ciz(i / fps); const f = new VideoFrame(canvas, { timestamp: Math.round(i / fps * 1e6), duration: Math.round(1e6 / fps) });
      ve.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close(); ilerle((i + 1) / kare);
      await ara(); while (ve.encodeQueueSize > 4 && !hata) await new Promise((ok) => setTimeout(ok, 4));
    }
    await Promise.all([ve.flush(), se.flush()]); if (hata) throw hata;
    if (video.length !== kare || !avcC || !asc) throw new Error('Video kodlanamadı. Sayfayı yenileyip yeniden dene.');
    return mp4Yap({ w, h, fps, avcC, video, hz, asc, ses: sesP, sesHizi });
  } finally { for (const e of [ve, se]) if (e.state !== 'closed') e.close(); }
}
