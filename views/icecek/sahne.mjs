// İçecek simülasyonunun 3B sahnesi. Ölçü birimi santimetredir.
// ciz(t) yalnızca t anına bakar: ileri sarma, önizleme ve kayıt aynı kareyi verir.
import * as THREE from '/static/vendor/three.min.js';
import { AN, GIRIS, plan, rastgele, sikistir, yumusak } from './zaman.mjs';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const kar = (a, b, t) => a + (b - a) * t;
const BOY = 20, AGIZ = 1.22;
const SEKIL = {
  klasik: [[2.6, 0], [2.95, 0.35], [3.02, 2], [2.72, 4.6], [2.72, 6], [3.02, 8.2], [3.02, 11.4], [2.75, 13], [1.95, 15.4], [1.38, 17.4], [1.25, 18.9]],
  ince: [[2.4, 0], [2.7, 0.35], [2.75, 3], [2.7, 6], [2.78, 8.2], [2.74, 11.4], [2.45, 13.2], [1.7, 15.6], [1.32, 17.4], [1.25, 18.9]],
  bombeli: [[2.5, 0], [2.85, 0.35], [2.7, 2.2], [2.6, 4], [3.0, 7], [3.12, 9], [3.12, 11.4], [3.0, 13], [2.2, 15.2], [1.45, 17.3], [1.25, 18.9]],
};
function profil(sekil) {
  const e = new THREE.CatmullRomCurve3((SEKIL[sekil] || SEKIL.klasik).map(([r, y]) => V(r, y, 0)), false, 'centripetal');
  return [new THREE.Vector2(0.01, 0.25), new THREE.Vector2(1.9, 0.2), ...e.getPoints(70).map((p) => new THREE.Vector2(p.x, p.y)),
    ...[[1.42, 19.05], [1.46, 19.3], [1.42, 19.55], [1.24, 19.62], [1.24, 19.9], [1.16, BOY]].map((p) => new THREE.Vector2(...p))];
}
const yaricap = (pr, y) => {
  for (let i = 3; i < pr.length; i++) if (pr[i].y >= y) { const a = pr[i - 1], b = pr[i]; return kar(a.x, b.x, sikistir((y - a.y) / (b.y - a.y || 1))); }
  return pr.at(-1).x;
};
const ara = (pr, y0, y1, ek, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const y = kar(y0, y1, i / n); return new THREE.Vector2(Math.max(0.02, yaricap(pr, y) + ek), y); });
const kapat = (ps) => [new THREE.Vector2(0.001, ps[0].y), ...ps, new THREE.Vector2(0.001, ps.at(-1).y)];

function tuval(w, h, ciz) { const c = document.createElement('canvas'); c.width = w; c.height = h; ciz(c.getContext('2d'), w, h); return c; }
const parlak = (renk) => { const c = new THREE.Color(renk); return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; };

// Etiket: çepeçevre sarar, yazı ortada (şişenin önünde) durur
function etiketTuvali(c) {
  return tuval(2048, 384, (g, w, h) => {
    const zemin = c.etiket, yazi = c.yazi;
    g.fillStyle = zemin; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(255,255,255,.16)'); gr.addColorStop(0.5, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(0,0,0,.2)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = yazi; g.fillRect(0, 14, w, 7); g.fillRect(0, h - 21, w, 7);
    for (const mx of [w / 2, 0, w]) { // önde ve arkada birer logo
      g.save(); g.translate(mx, h / 2);
      g.globalAlpha = 0.2; g.fillStyle = yazi;
      for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 120 + i * 11; g.beginPath(); g.arc(Math.cos(a) * r * 1.15, Math.sin(a) * 120, 5 + (i * 7) % 13, 0, 7); g.fill(); }
      g.globalAlpha = 1; g.rotate(-0.07); g.textAlign = 'center'; g.textBaseline = 'middle';
      let b = 190; const ad = (c.ad || '').toLocaleUpperCase('tr');
      do { b -= 6; g.font = `800 ${b}px "TASA Orbiter", system-ui, sans-serif`; } while (b > 50 && g.measureText(ad).width > 590);
      g.lineJoin = 'round'; g.lineWidth = b * 0.16; g.strokeStyle = parlak(yazi) > 0.5 ? 'rgba(0,0,0,.38)' : 'rgba(255,255,255,.75)';
      g.strokeText(ad, 0, -6); g.fillStyle = yazi; g.fillText(ad, 0, -6);
      g.font = '700 32px "TASA Orbiter", system-ui, sans-serif'; g.fillText(c.alt || 'GAZLI İÇECEK · 250 ml', 0, b * 0.5 + 30);
      g.restore();
    }
  });
}
function doku(c, renkli = true) { const t = new THREE.CanvasTexture(c); if (renkli) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
function kopukDokusu(r) {
  const t = doku(tuval(512, 512, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const x = r() * w, y = r() * h, s = 2 + r() ** 3 * 17, k = g.createRadialGradient(x - s * 0.3, y - s * 0.3, 0, x, y, s);
      k.addColorStop(0, '#fff'); k.addColorStop(0.75, '#999'); k.addColorStop(1, '#333'); g.fillStyle = k;
      for (const dx of [0, w, -w]) for (const dy of [0, h, -h]) { if (Math.abs(x + dx - w / 2) < w / 2 + s && Math.abs(y + dy - h / 2) < h / 2 + s) { g.setTransform(1, 0, 0, 1, dx, dy); g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); } }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
  }), false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 1.2); return t;
}
function pulDokusu() { // kesme cam deseni
  const t = doku(tuval(256, 256, (g) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
    for (let s = 5; s >= -1; s--) for (let k = -1; k < 3; k++) {
      const x = k * 128 + (s % 2 ? 64 : 0) + 64, y = s * 64 + 10, gr = g.createRadialGradient(x, y, 4, x, y, 78);
      gr.addColorStop(0, '#666'); gr.addColorStop(0.8, '#fff'); gr.addColorStop(0.97, '#222'); gr.addColorStop(1, '#000');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, 76, 0, Math.PI); g.fill();
    }
  }), false);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(11, 3.2); return t;
}
function haliDokusu(r) {
  return tuval(1024, 1024, (g, w, h) => {
    g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, w, h); g.lineCap = 'round';
    for (let i = 0; i < 42000; i++) {
      const x = r() * w, y = r() * h, a = r() * 6.3, u = 5 + r() * 11, l = 70 + r() * 170;
      g.strokeStyle = `rgba(${l},${l},${l},.55)`; g.lineWidth = 0.8 + r() * 1.3; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * u, y + Math.sin(a) * u, x + Math.cos(a + 0.7) * u * 1.6, y + Math.sin(a + 0.7) * u * 1.6); g.stroke();
    }
  });
}

// Cam malzemesi arkasında yalnızca 'opak' nesneleri gösterir. Yarı saydam sıvı ve kabarcıklar bu yüzden
// opak sırada, ama karıştırılarak çizilir.
const KARIS = { transparent: false, blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, depthWrite: false };
const BARDAK = { boy: 8.6, taban: 0.9, ic: (y) => 2.35 + 0.62 * (y / 8.6), dis: (y) => 2.72 + 0.66 * (y / 8.6) };
const DOLU = 7.0;

export function sahneKur(canvas, ayar) {
  const yuksek = ayar.kalite !== 'hizli';
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  gl.setPixelRatio(1); gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap;
  gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.08; gl.localClippingEnabled = true;
  const sahne = new THREE.Scene(), kamera = new THREE.PerspectiveCamera(30, 16 / 9, 1, 400);
  const r = rastgele(ayar.tohum * 31 + 7), P = plan(ayar), N = ayar.icecekler.length;

  // Yansımalar için stüdyo ışık kutuları
  const oda = new THREE.Scene(); oda.background = new THREE.Color('#55606b');
  const kutu = (x, y, z, w, h, d, g) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(g, g, g) })); m.position.set(x, y, z); oda.add(m); };
  kutu(-9, 5, 5, 0.4, 11, 4.2, 9); kutu(9, 5, 4, 0.4, 9, 2.6, 6); kutu(0, 11, 0, 11, 0.4, 7, 4.5); kutu(0, 3, 12, 5, 4, 0.4, 1.2); kutu(0, -6, 0, 30, 0.4, 30, 0.1);
  const pm = new THREE.PMREMGenerator(gl); sahne.environment = pm.fromScene(oda, 0.015).texture; sahne.environmentIntensity = 0.85; pm.dispose();

  // Işık, duvar, zemin
  const ana = new THREE.DirectionalLight('#fff4e6', 2.3); ana.position.set(-16, 38, 26); ana.castShadow = true;
  ana.shadow.mapSize.set(2048, 2048); Object.assign(ana.shadow.camera, { left: -36, right: 36, top: 30, bottom: -26, near: 5, far: 95 }); ana.shadow.radius = 5; ana.shadow.bias = -0.0006; ana.shadow.normalBias = 0.05;
  sahne.add(ana, new THREE.HemisphereLight('#ffffff', ayar.zemin, 0.75));
  const duvarT = doku(tuval(512, 512, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.035})`; g.fillRect(r() * w, r() * h, 1 + r() * 26, 1 + r() * 2); } })); duvarT.wrapS = duvarT.wrapT = THREE.RepeatWrapping; duvarT.repeat.set(4, 2);
  const duvar = new THREE.Mesh(new THREE.PlaneGeometry(320, 130), new THREE.MeshStandardMaterial({ color: ayar.duvar, map: duvarT, roughness: 0.95 })); duvar.position.set(0, 50, -21); duvar.receiveShadow = true;
  const haliC = haliDokusu(r), ht = doku(haliC), hb = doku(haliC, false); for (const t of [ht, hb]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 5); }
  const zemin = new THREE.Mesh(new THREE.PlaneGeometry(320, 180), new THREE.MeshStandardMaterial({ color: new THREE.Color(ayar.zemin).multiplyScalar(1.7), map: ht, bumpMap: hb, bumpScale: 5, roughness: 1, envMapIntensity: 0.3 })); zemin.rotation.x = -Math.PI / 2; zemin.position.z = 69; zemin.receiveShadow = true;
  sahne.add(duvar, zemin);

  // Ortak malzemeler
  const camM = (renk, ek = {}) => yuksek
    ? new THREE.MeshPhysicalMaterial({ color: renk, roughness: 0.03, transmission: 1, thickness: 0.35, ior: 1.42, specularIntensity: 1, envMapIntensity: 1.25, ...ek })
    : new THREE.MeshPhysicalMaterial({ color: renk, roughness: 0.05, transparent: true, opacity: 0.26, depthWrite: false, clearcoat: 1, envMapIntensity: 1.5, ...ek });
  // Boş camın kenarları belli olsun diye bakış açısına göre koyulaşan ince katman
  const kenarM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { renk: { value: new THREE.Color('#26393c') } },
    vertexShader: 'varying vec3 n; varying vec3 v; void main() { vec4 p = modelViewMatrix * vec4(position * vec3(1.004, 1.0, 1.004), 1.0); n = normalMatrix * normal; v = -p.xyz; gl_Position = projectionMatrix * p; }',
    fragmentShader: 'uniform vec3 renk; varying vec3 n; varying vec3 v; void main() { float f = 1.0 - abs(dot(normalize(n), normalize(v))); gl_FragColor = vec4(mix(renk, vec3(0.93, 0.97, 0.97), smoothstep(0.35, 0.72, f) * (1.0 - smoothstep(0.72, 0.9, f))), 0.05 + 0.62 * pow(f, 2.6)); }' });
  const pul = pulDokusu(), kopT = kopukDokusu(r), metal = new THREE.MeshStandardMaterial({ color: '#d9dce0', metalness: 1, roughness: 0.28 });
  const kopM = (renk, ek = {}) => new THREE.MeshStandardMaterial({ color: renk, roughness: 0.75, bumpMap: kopT, bumpScale: 2.2, map: null, ...ek });
  const kure = new THREE.SphereGeometry(1, 10, 8), sm = new THREE.Matrix4(), q0 = new THREE.Quaternion();
  const bardakGeo = new THREE.LatheGeometry([[0.01, 0], [2.4, 0], [2.68, 0.25], ...Array.from({ length: 14 }, (_, i) => { const y = kar(0.5, 8.4, i / 13); return [BARDAK.dis(y), y]; }), [3.3, 8.6], [3.05, 8.62], ...Array.from({ length: 12 }, (_, i) => { const y = kar(8.4, 1.2, i / 11); return [BARDAK.ic(y) + 0.06, y]; }), [2.1, 0.9], [0.01, 0.88]].map((p) => new THREE.Vector2(...p)), 72);
  const kapakGeo = (() => { const g = new THREE.LatheGeometry([[0.01, 0.62], [1.2, 0.6], [1.42, 0.5], [1.5, 0.3], [1.66, 0], [1.56, 0], [1.4, 0.3], [0.01, 0.46]].reverse().map((p) => new THREE.Vector2(...p)), 126), a = g.attributes.position;
    for (let i = 0; i < a.count; i++) { const x = a.getX(i), z = a.getZ(i), k = 1 + 0.05 * Math.sin(Math.atan2(z, x) * 21) * sikistir((0.45 - a.getY(i)) / 0.3); a.setX(i, x * k); a.setZ(i, z * k); } g.computeVertexNormals(); return g; })();

  // Açacak
  const acacak = new THREE.Group(); {
    const s = new THREE.Shape(); s.moveTo(-1.5, -0.6); s.bezierCurveTo(-2.3, 2, -2, 4.2, 0, 4.2); s.bezierCurveTo(2, 4.2, 2.3, 2, 1.5, -0.6); s.lineTo(1.25, -8); s.bezierCurveTo(1.2, -9.4, -1.2, -9.4, -1.25, -8); s.closePath();
    const d = new THREE.Path(); d.moveTo(-1.15, 0.7); d.bezierCurveTo(-1.6, 3.4, 1.6, 3.4, 1.15, 0.7); d.bezierCurveTo(0.6, 1.25, -0.6, 1.25, -1.15, 0.7); s.holes.push(d);
    const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.1, bevelSegments: 3, curveSegments: 24 }), new THREE.MeshPhysicalMaterial({ color: ayar.acacak || '#d0313e', roughness: 0.3, metalness: 0.15, clearcoat: 1 }));
    m.castShadow = true; m.rotation.x = Math.PI / 2; acacak.add(m); acacak.visible = false; sahne.add(acacak);
  }

  const aralik = N > 1 ? 9.2 : 0, yerX = (i) => (i - (N - 1) / 2) * aralik;
  const takim = ayar.icecekler.map((c, i) => kurTakim(c, i));

  function kurTakim(c, i) {
    const rr = rastgele(ayar.tohum * 53 + i * 97 + 3), pr = profil(c.sekil), renk = new THREE.Color(c.sivi), saydam = !!c.saydam;
    const sise = new THREE.Group(), cam = new THREE.Mesh(new THREE.LatheGeometry(pr, 80), camM(c.cam || '#ffffff')); cam.castShadow = true;
    const icP = ara(pr, 0.45, 19.9, -0.17, 70), kesS = new THREE.Plane(V(0, -1, 0), 0), kesA = new THREE.Plane(V(0, 1, 0), 0), kesU = new THREE.Plane(V(0, -1, 0), 0);
    const siviG = new THREE.LatheGeometry(kapat(icP), 56), svm = (ek) => ({ color: renk, ...(saydam ? { ...KARIS, opacity: 0.2 } : {}), ...ek });
    const sivi = new THREE.Group();
    // Kesilen sıvının iç yüzü tek renk çizilir: bakınca düz bir yüzey gibi görünür
    sivi.add(new THREE.Mesh(siviG, new THREE.MeshBasicMaterial(svm({ color: renk.clone().lerp(new THREE.Color('#fff'), saydam ? 0.5 : 0.12), side: THREE.BackSide, clippingPlanes: [kesS] }))),
      new THREE.Mesh(siviG, new THREE.MeshPhysicalMaterial(svm({ roughness: 0.16, emissive: renk, emissiveIntensity: c.isik ?? 0.12, clippingPlanes: [kesS] }))));
    const kpRenk = new THREE.Color(c.kopukRenk || '#fff'), sk = new THREE.Mesh(siviG, kopM(kpRenk, { side: THREE.DoubleSide, clippingPlanes: [kesA, kesU] }));
    const taski = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), kopM(kpRenk));
    const et = doku(etiketTuvali(c)), etiket = new THREE.Mesh(new THREE.LatheGeometry(ara(pr, 7.7, 12.1, 0.035, 24), 96, -Math.PI), new THREE.MeshStandardMaterial({ map: et, roughness: 0.42, side: THREE.DoubleSide })); etiket.castShadow = true;
    const kapak = new THREE.Mesh(kapakGeo, [new THREE.MeshStandardMaterial({ color: c.kapak || c.etiket, metalness: 0.55, roughness: 0.3 })][0]); kapak.castShadow = true;
    // Soğuk şişe damlaları
    const dn = 230, damla = new THREE.InstancedMesh(kure, new THREE.MeshPhysicalMaterial({ color: '#fff', transparent: true, opacity: 0.34, roughness: 0.02, envMapIntensity: 2, depthWrite: false }), dn);
    for (let k = 0; k < dn; k++) { let y = 1 + rr() * 16; if (y > 7.4 && y < 12.3 && rr() < 0.8) y = 12.4 + rr() * 4.5; const a = rr() * 6.283, s = 0.045 + rr() ** 3 * 0.12, R = yaricap(pr, y); sm.compose(V(Math.sin(a) * R, y, Math.cos(a) * R), q0, V(s, s * (1.1 + rr() * 0.6), s)); damla.setMatrixAt(k, sm); }
    sise.add(sivi, sk, taski, etiket, cam, new THREE.Mesh(cam.geometry, kenarM), damla); sahne.add(sise, kapak);

    // Hacim örnekleri: eğik şişede sıvı yüksekliğini bulmak için
    const nok = []; while (nok.length < 1400) { const x = (rr() * 2 - 1) * 3.2, z = (rr() * 2 - 1) * 3.2, y = 0.45 + rr() * 19.3; if (Math.hypot(x, z) < yaricap(pr, y) - 0.17) nok.push([x, y]); }
    const h = new Float32Array(nok.length);
    const duzey = (aci, f) => { const s = Math.sin(aci), k = Math.cos(aci); nok.forEach(([x, y], n) => { h[n] = y * k - x * s; }); h.sort(); return h[Math.min(h.length - 1, Math.max(0, Math.floor(f * (h.length - 1))))]; };
    const dudak = (aci) => BOY * Math.cos(aci) - AGIZ * Math.sin(aci);
    // Kalan sıvı oranına karşılık gelen eğim: sıvı tam dudağa ulaşır
    const egim = Array.from({ length: 41 }, (_, k) => { const f = k / 40 * 0.9 + 0.012; let a = 0.2, b = 2.3; for (let s = 0; s < 18; s++) { const m = (a + b) / 2; if (duzey(m, f) > dudak(m)) b = m; else a = m; } return b; });
    const egimBul = (f) => { const x = sikistir((f - 0.012) / 0.9) * 40, k = Math.min(39, Math.floor(x)); return kar(egim[k], egim[k + 1], x - k); };

    // Bardak
    const bardak = new THREE.Group(), bc = new THREE.Mesh(bardakGeo, camM('#ffffff', { bumpMap: ayar.bardak === 'duz' ? null : pul, bumpScale: 2.6, thickness: 0.6 })); bc.castShadow = true;
    const bsG = new THREE.LatheGeometry(kapat(Array.from({ length: 24 }, (_, k) => { const y = kar(BARDAK.taban, 8.5, k / 23); return new THREE.Vector2(BARDAK.ic(y) - 0.02, y); })), 56);
    const kb = new THREE.Plane(V(0, -1, 0), 0), kk = new THREE.Plane(V(0, 1, 0), 0), ku = new THREE.Plane(V(0, -1, 0), 0), bs = new THREE.Group();
    bs.add(new THREE.Mesh(bsG, new THREE.MeshBasicMaterial(svm({ color: renk.clone().lerp(new THREE.Color('#fff'), saydam ? 0.5 : 0.1), side: THREE.BackSide, clippingPlanes: [kb] }))),
      new THREE.Mesh(bsG, new THREE.MeshPhysicalMaterial(svm({ roughness: 0.12, emissive: renk, emissiveIntensity: c.isik ?? 0.12, clippingPlanes: [kb] }))));
    const bk = new THREE.Mesh(bsG, kopM(kpRenk, { clippingPlanes: [kk, ku], side: THREE.DoubleSide }));
    const ust = new THREE.Mesh(new THREE.CircleGeometry(1, 56), kopM(kpRenk)); ust.rotation.x = -Math.PI / 2; ust.receiveShadow = true;
    const bn = 260, baloncuk = new THREE.InstancedMesh(kure, new THREE.MeshPhysicalMaterial({ color: kpRenk.clone().lerp(new THREE.Color('#fff'), 0.4), ...KARIS, opacity: 0.6, roughness: 0.05 }), bn); baloncuk.frustumCulled = false;
    const un = 170, ustB = new THREE.InstancedMesh(kure, new THREE.MeshPhysicalMaterial({ color: kpRenk, ...KARIS, opacity: 0.55, roughness: 0.04, envMapIntensity: 1.6 }), un); ustB.frustumCulled = false;
    const bv = Array.from({ length: bn }, () => [rr() * 6.283, rr(), 0.6 + rr() * 1.3, 0.025 + rr() ** 2 * 0.05, rr()]), uv = Array.from({ length: un }, () => [rr() * 6.283, Math.sqrt(rr()), rr(), 0.05 + rr() ** 3 * 0.24, 0.5 + rr()]);
    bardak.add(bs, bk, ust, baloncuk, ustB, bc, new THREE.Mesh(bardakGeo, kenarM)); sahne.add(bardak);
    // Akan sıvı
    const ag = new THREE.BufferGeometry(), AS = 44, AR = 12; ag.setAttribute('position', new THREE.BufferAttribute(new Float32Array((AS + 1) * AR * 3), 3)); const ix = []; for (let a = 0; a < AS; a++) for (let b = 0; b < AR; b++) { const n = (b + 1) % AR; ix.push(a * AR + b, a * AR + n, (a + 1) * AR + b, a * AR + n, (a + 1) * AR + n, (a + 1) * AR + b); } ag.setIndex(ix);
    const akis = new THREE.Mesh(ag, new THREE.MeshPhysicalMaterial({ color: renk.clone().lerp(new THREE.Color(saydam ? '#fff' : c.kopukRenk || '#fff'), saydam ? 0.5 : 0.14), emissive: renk, emissiveIntensity: 0.25, roughness: 0.16, envMapIntensity: 0.55, ...KARIS, depthWrite: true, opacity: saydam ? 0.5 : 0.94, side: THREE.DoubleSide })); akis.frustumCulled = false; akis.castShadow = true; sahne.add(akis);
    for (const o of [...sivi.children, ...bs.children]) o.renderOrder = saydam ? 2 : 0; for (const o of [baloncuk, ustB, akis]) o.renderOrder = 3;
    return { c, i, sise, sivi, sk, taski, kapak, kesS, kesA, kesU, duzey, dudak, egimBul, bardak, bs, bk, ust, baloncuk, ustB, bv, uv, kb, kk, ku, akis, ag, AS, AR, yon: rr() * 6 };
  }

  const g0 = V(0, 0, 0);
  function takimCiz(T, t) {
    const { c, i } = T, x = (t - P.baslar[i]) / P.k, gaz = c.kopuk, y = yumusak;
    const gel = y(x, ...AN.gel) * (1 - y(x, ...AN.don)), bardakGel = y(x, ...AN.bardak) * (1 - y(x, ...AN.don));
    // Şişe: raf yeri -> öne -> dökme konumu -> raf
    const akan = sikistir((x - AN.dok[0]) / (AN.dok[1] - AN.dok[0])), oran = x < AN.dok[0] ? 0.93 : kar(0.93, 0.015, akan ** 0.92);
    let aci = 0; if (x > AN.egil[0] && x < AN.dogrul[1]) aci = T.egimBul(oran) * y(x, ...AN.egil) * (1 - y(x, ...AN.dogrul));
    const dokK = y(x, ...AN.egil) * (1 - y(x, ...AN.dogrul));
    const raf = V(yerX(i), 0, -7), on = V(kar(0, -4.6, y(x, 5.2, 6.8)), 0.6 * Math.sin(Math.PI * y(x, ...AN.gel)), 12);
    const p = raf.clone().lerp(on, gel); p.y += Math.sin(Math.PI * gel) * 2.4 + (x > AN.gel[1] && x < AN.egil[0] ? 0 : 0);
    if (dokK > 0) { // dudak bardağın üstünde kalsın
      const hedef = V(1.6 + 0.0, 12.6 - 1.4 * akan, 13), s = Math.sin(aci), k = Math.cos(aci);
      const dp = V(hedef.x - (AGIZ * k + BOY * s), hedef.y - (BOY * k - AGIZ * s), 13); p.lerp(dp, dokK); p.y = Math.max(p.y, 0.05);
    }
    const oynat = x > AN.gel[1] && x < AN.egil[0]; T.sise.position.copy(p);
    T.sise.rotation.set(0, 0, -aci); const don = oynat ? 0.32 * Math.sin((x - AN.gel[1]) * 1.5) * (1 - y(x, 4.8, 5.6)) : 0; T.sise.rotation.y = don;
    // Vuruşlarda küçük titreme
    AN.vur.forEach((v) => { const d = x - v; if (d > 0 && d < 0.18) T.sise.position.x += Math.sin(d * 120) * 0.05 * (1 - d / 0.18); });
    // Sıvı ve şişe köpüğü
    const acik = x > AN.ac, d = T.duzey(aci, oran) + T.sise.position.y;
    const yuk = acik ? y(x, AN.ac, AN.ac + 1.1) * (1 - 0.94 * y(x, AN.ac + 1.5, AN.dok[0] + 1)) : 0, kh = acik && x < AN.dogrul[1] ? 0.12 + 3.4 * gaz * yuk : 0;
    const ustD = Math.min(d, aci > 0.02 ? T.sise.position.y + T.dudak(aci) : 1e3); T.kesS.constant = ustD; T.kesA.constant = -ustD; T.kesU.constant = ustD + kh; T.sk.visible = kh > 0.05 && x < AN.dok[1]; T.sivi.visible = x < AN.dok[1];
    const tas = acik ? sikistir((gaz - 0.45) / 0.55) * y(x, AN.ac + 0.5, AN.ac + 1.4) * (1 - y(x, AN.ac + 2.1, AN.egil[0] + 0.5)) : 0; T.taski.visible = tas > 0.02; T.taski.scale.set(1.12 + 0.12 * tas, 1.55 * tas, 1.12 + 0.12 * tas); T.taski.position.set(0, BOY - 0.15, 0);
    // Kapak
    const kd = (x - AN.ac) * P.k, kY = V(yerX(i) + 3.1, 0.05, 6.6);
    if (kd <= 0) { T.kapak.position.copy(T.sise.position).add(g0.set(0, BOY - 0.5, 0)); const kan = sikistir((x - AN.acacak[1] + 0.22) / 0.22); T.kapak.rotation.set(0, don, -0.28 * kan); T.kapak.position.y += 0.25 * kan; }
    else {
      const son = V(6.2, 0.05, 14.5), u = sikistir(kd / 0.62), bas = V(0, BOY - 0.2, 12);
      T.kapak.position.lerpVectors(bas, son, Math.min(1, kd / 1.08)); let yy = 0.05;
      if (kd < 0.62) yy = bas.y * (1 - u * u) + 5.5 * u * (1 - u) * 2; else for (const [a, b, h] of [[0.62, 0.86, 1.6], [0.86, 1, 0.55], [1, 1.08, 0.16]]) if (kd >= a && kd < b) { const s = (kd - a) / (b - a); yy = 0.05 + 4 * h * s * (1 - s); }
      T.kapak.position.y = yy; const f = sikistir(1 - kd / 1.08); T.kapak.rotation.set(f * 15, T.yon * (1 - f), f * 11);
      const g = y(x, ...AN.don); if (g > 0) { T.kapak.position.lerp(kY, g); }
    }
    // Bardak
    const bR = V(yerX(i) * 0.86, 0, 2.5), bO = V(3.1, 0, 13); T.bardak.position.copy(bR.lerp(bO, bardakGel)); T.bardak.position.y = Math.sin(Math.PI * bardakGel) * 1.2 * (bardakGel < 1 ? 1 : 0);
    const by = T.bardak.position.y, dol = sikistir((x - AN.dok[0] - 0.22) / (AN.dok[1] - AN.dok[0])), sev = BARDAK.taban + (DOLU - BARDAK.taban) * dol ** 0.95;
    const kabar = dol > 0 ? (0.25 + 2.3 * gaz * Math.sin(Math.PI * Math.min(1, dol * 0.62)) ) * sikistir(dol * 6) : 0, son = x > AN.dok[1] ? Math.exp(-(x - AN.dok[1]) * (0.62 - 0.2 * gaz)) : 1;
    const kop = Math.min(8.35 - sev, kabar * (0.06 + 0.94 * son)); T.kb.constant = sev + by; T.kk.constant = -(sev + by); T.ku.constant = sev + kop + by;
    const dolu = dol > 0.002; T.bs.visible = dolu; T.bk.visible = T.ust.visible = dolu && kop > 0.03; T.ust.position.y = sev + kop; const R = BARDAK.ic(sev + kop) - 0.03; T.ust.scale.setScalar(R);
    // Kabarcıklar
    T.baloncuk.visible = T.ustB.visible = dolu; if (dolu) {
      const can = kar(1, 0.35, sikistir((x - AN.dok[1]) / 6));
      T.bv.forEach(([a, f0, hiz, s, e], n) => { const f = (f0 + t * hiz * 0.22) % 1, yy = BARDAK.taban + 0.1 + (sev - BARDAK.taban - 0.1) * f, RR = BARDAK.ic(yy) - 0.03, bz = e < can ? s * (0.5 + f * 0.9) : 0; sm.compose(V(Math.sin(a + 0.05 * Math.sin(t * 5 + n)) * RR, yy, Math.cos(a) * RR), q0, V(bz, bz, bz)); T.baloncuk.setMatrixAt(n, sm); }); T.baloncuk.instanceMatrix.needsUpdate = true;
      T.uv.forEach(([a, d0, f0, s, hiz], n) => { const f = (f0 + t * hiz * 0.35) % 1, k = s * Math.sin(Math.PI * Math.min(1, f * 1.15)) * (f < 0.87 ? 1 : 0) * kar(0.45, 1, can), rd = d0 * (R - 0.15); sm.compose(V(Math.sin(a) * rd, sev + kop, Math.cos(a) * rd), q0, V(k, k * 0.7, k)); T.ustB.setMatrixAt(n, sm); }); T.ustB.instanceMatrix.needsUpdate = true;
    }
    // Akış
    const akiyor = x > AN.dok[0] && x < AN.dok[1] + 0.12; T.akis.visible = akiyor; if (akiyor) {
      const s = Math.sin(aci), k = Math.cos(aci), L = V(T.sise.position.x + (AGIZ - 0.25) * k + (BOY - 0.1) * s, T.sise.position.y + (BOY - 0.1) * k - (AGIZ - 0.25) * s, 13), H = V(3.0, sev + kop + by - 0.15, 13), uc = sikistir((x - AN.dok[0]) / 0.2), kuy = sikistir((x - AN.dok[1] + 0.05) / 0.17), kal = 0.62 * Math.min(1, 0.45 + (x - AN.dok[0]) * 2) * (1 - 0.72 * sikistir((akan - 0.72) / 0.28)), a = T.ag.attributes.position;
      for (let n = 0; n <= T.AS; n++) {
        const u = kar(kuy, uc, n / T.AS), px = kar(L.x, H.x, 1 - (1 - u) ** 1.7), py = kar(L.y, H.y, 0.18 * u + 0.82 * u * u), rad = kal * (1 - 0.42 * u) * (1 + 0.13 * Math.sin(u * 17 - t * 31) + 0.08 * Math.sin(u * 41 - t * 53 + 1));
        for (let b = 0; b < T.AR; b++) { const w = b / T.AR * 6.283 + u * 2.4, eg = 1 - u; a.setXYZ(n * T.AR + b, px + Math.cos(w) * rad * (0.75 + 0.25 * u) * kar(1, 0.55, eg), py + Math.cos(w) * rad * 0.5 * eg, 13 + Math.sin(w) * rad * kar(1, 1.45, eg)); }
      }
      a.needsUpdate = true; T.ag.computeVertexNormals();
    }
  }

  function acacakCiz(t) {
    acacak.visible = false;
    for (const T of takim) { const x = (t - P.baslar[T.i]) / P.k; if (x < AN.acacak[0] - 0.1 || x > AN.ac + 1.2) continue;
      const g = yumusak(x, AN.acacak[0], AN.acacak[1] - 0.35) * (1 - yumusak(x, AN.ac + 0.2, AN.ac + 1.1)), kan = sikistir((x - AN.acacak[1] + 0.22) / 0.22) * (1 - yumusak(x, AN.ac + 0.1, AN.ac + 0.9));
      acacak.visible = true; acacak.position.set(kar(24, 0.15, g), kar(27, BOY + 0.35, g), kar(20, 12, g)); acacak.rotation.set(0, Math.PI / 2 + 0.15, 0.1 + 0.42 * kan, 'YXZ'); acacak.position.y += 0.3 * kan; }
  }

  function kameraCiz(t) {
    // Çerçeveye sığması gereken en ve boydan kamera uzaklığı (dikey videoda kendiliğinden geriye çekilir)
    const uzak = (en, boy) => Math.max(boy, en / kamera.aspect) / (2 * Math.tan(Math.PI / 12));
    const cek = (x, y, en, boy, egik) => { const b = V(x, y, 12), d = uzak(en, boy); return [b.clone().add(V(0, Math.sin(egik) * d, Math.cos(egik) * d)), b]; };
    const oranK = Math.max(1, uzak(N * 9.2 + 7, 10) / 62), gen = V(0, 21, 55), genB = V(0, 7.8, 0);
    const [yak, yakB] = cek(0.6, 11, 14, 25, 0.2), [dok, dokB] = cek(-2.2, 8.2, 20, 20.5, 0.26), [son, sonB] = cek(1.2, 6, 15, 15, 0.3);
    gen.sub(genB).multiplyScalar(oranK).add(genB); const p = gen.clone(), b = genB.clone(); p.x += Math.sin(t * 0.5) * 1.2;
    for (const T of takim) { const x = (t - P.baslar[T.i]) / P.k; if (x < 0 || x > 17) continue;
      const a = yumusak(x, 0.1, 1.7) * (1 - yumusak(x, 15, 16.8)), d = yumusak(x, 5.6, 7.4), s = yumusak(x, 12.6, 13.8);
      p.lerp(yak.clone().lerp(dok, d).lerp(son, s), a); b.lerp(yakB.clone().lerp(dokB, d).lerp(sonB, s), a); }
    const kay = { alcak: -0.62, ust: 0.75 }[ayar.kamera] || 0; p.y = b.y + (p.y - b.y) * (1 + kay); if (kay > 0) p.z -= 4;
    p.x += Math.sin(t * 0.71) * 0.22 + Math.sin(t * 1.9) * 0.05; p.y += Math.sin(t * 0.93 + 1) * 0.16; // elde çekim hissi
    kamera.position.copy(p); kamera.lookAt(b);
  }
  function ciz(t) {
    t = sikistir(t, 0, P.toplam); for (const T of takim) takimCiz(T, t);
    acacakCiz(t); kameraCiz(t); gl.render(sahne, kamera);
  }
  function boyut(w, h) { gl.setSize(w, h, false); kamera.aspect = w / h; kamera.updateProjectionMatrix(); }
  function birak() { sahne.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { for (const k in m) if (m[k]?.isTexture) m[k].dispose(); m.dispose(); } }); sahne.environment?.dispose(); gl.dispose(); }
  return { ciz, boyut, birak, plan: P, gl };
}
export { GIRIS };
