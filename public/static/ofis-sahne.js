// Ajan ofisi: canlı 3B sahne (three.js). Cam bölmeli odalar, masalarda çalışan ajanlar,
// üstlerinde etiketler ve ajandan ajana gezen kamera turu.
import * as THREE from '/static/vendor/three.min.js';

const scene3d = document.querySelector('.of-scene');
const canvas = scene3d && scene3d.querySelector('canvas');
const dataEl = document.querySelector('[data-of-data]');
if (scene3d && canvas && dataEl) start();

function start() {
  const find = (key) => scene3d.querySelector('[data-' + key + ']');
  const agents = JSON.parse(dataEl.textContent);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    scene3d.classList.add('no-webgl');
    return;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#ece7e1');
  scene.fog = new THREE.Fog('#ece7e1', 40, 90);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);

  // ---------- Malzemeler ----------
  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
  const M = {
    black: mat('#1d1c1f', { roughness: 0.4, metalness: 0.3 }),
    glass: new THREE.MeshStandardMaterial({ color: '#d8e9f0', transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide }),
    wall: mat('#f5f3ef', { roughness: 0.95 }),
    wood: mat('#c8925c', { roughness: 0.55 }),
    woodDark: mat('#8d5a36'),
    white: mat('#f4f2ee'),
    chair: mat('#2b2a2e', { roughness: 0.5 }),
    laptop: mat('#c9cbd0', { roughness: 0.35, metalness: 0.6 }),
    screen: new THREE.MeshStandardMaterial({ color: '#1a2231', emissive: '#7fa8d8', emissiveIntensity: 0.55, roughness: 0.3 }),
    screenOff: mat('#22252b', { roughness: 0.3 }),
    eye: mat('#1d1718', { roughness: 0.3 }),
    pot: mat('#c9c4bc'),
    leaf: mat('#5d8a55'),
    leaf2: mat('#7ea461'),
    lamp: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff6e5', emissiveIntensity: 1.4 }),
    window: new THREE.MeshStandardMaterial({ color: '#cfe3ef', emissive: '#e6f2fa', emissiveIntensity: 0.7, roughness: 0.1 }),
  };
  const box = (w, h, d, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.castShadow = o.receiveShadow = true; return o; };
  const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };

  // Ahşap parke dokusu
  function floorTexture() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 512;
    const g = c.getContext('2d');
    const tones = ['#d9b588', '#d2ab7c', '#dcb98d', '#cfa676', '#d6b083'];
    for (let row = 0; row < 16; row++) {
      let x = -((row * 97) % 256);
      while (x < 512) {
        const w = 160 + ((row * 31 + x) % 7) * 18;
        g.fillStyle = tones[Math.abs(row * 3 + Math.floor(x / 50)) % tones.length];
        g.fillRect(x, row * 32, w, 32);
        g.fillStyle = 'rgba(110,70,40,.25)'; g.fillRect(x, row * 32, 2, 32);
        g.fillStyle = 'rgba(255,240,210,.12)'; g.fillRect(x + 6, row * 32 + 9, w - 20, 1);
        x += w;
      }
      g.fillStyle = 'rgba(110,70,40,.22)'; g.fillRect(0, row * 32, 512, 1.5);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }

  // ---------- Odaların yerleşimi ----------
  const roomEls = [...document.querySelectorAll('[data-room-id]')];
  const rooms = roomEls.map((el) => ({
    id: el.dataset.roomId,
    title: el.querySelector('h2').textContent,
    color: getComputedStyle(el).getPropertyValue('--rc').trim() || '#888',
    people: agents.filter((a) => a.room === el.dataset.roomId),
  })).filter((r) => r.people.length);

  const SEAT = 1.25, DEPTH = 6, GAP = 2.6;
  for (const r of rooms) {
    r.perSide = Math.max(2, Math.ceil(r.people.length / 2));
    r.w = Math.max(7, r.perSide * SEAT + 3.2);
    r.d = DEPTH;
  }
  // Odaları iki sıraya diz: genişlikleri dengeli olsun
  const total = rooms.reduce((s, r) => s + r.w + GAP, 0);
  let x = 0, z = 0, row = 0;
  for (const r of rooms) {
    if (row === 0 && x > 0 && x + r.w / 2 > total / 2) { row = 1; x = 0; z = DEPTH + GAP + 1.5; }
    r.x = x; r.z = z; x += r.w + GAP;
  }
  const rowWidth = (n) => Math.max(...rooms.filter((r) => (r.z > 0) === !!n).map((r) => r.x + r.w), 0);
  const W = Math.max(rowWidth(0), rowWidth(1));
  for (const r of rooms) { // sıraları ortala
    const rw = rowWidth(r.z > 0 ? 1 : 0);
    r.x += (W - rw) / 2 - W / 2;
    r.z -= (DEPTH + GAP + 1.5) / 2;
  }
  const minZ = Math.min(...rooms.map((r) => r.z)) - 4.5;
  const maxZ = Math.max(...rooms.map((r) => r.z + r.d)) + 6;
  const minX = -W / 2 - 4, maxX = W / 2 + 6;

  // ---------- Bina ----------
  const floorTex = floorTexture();
  floorTex.repeat.set((maxX - minX + 40) / 6, (maxZ - minZ + 40) / 6);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX + 40, maxZ - minZ + 40), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.62 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2 + 10); floor.receiveShadow = true;
  scene.add(floor);

  // Arka duvar (pencereler, tabela, raf) ve sol duvar
  const WALL_H = 4.2;
  const back = at(box(maxX - minX + 30, WALL_H, 0.3, M.wall), (minX + maxX) / 2 + 8, WALL_H / 2, minZ);
  const side = at(box(0.3, WALL_H, maxZ - minZ + 30), minX, WALL_H / 2, (minZ + maxZ) / 2 + 12);
  scene.add(back, side);
  for (let wx = minX + 3; wx < maxX + 18; wx += 4.2) {
    scene.add(at(new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.3), M.window), wx, 2.1, minZ + 0.16));
    scene.add(at(box(2.7, 0.07, 0.08, M.black), wx, 0.95, minZ + 0.18), at(box(2.7, 0.07, 0.08, M.black), wx, 3.25, minZ + 0.18));
    scene.add(at(box(0.07, 2.3, 0.08, M.black), wx - 1.32, 2.1, minZ + 0.18), at(box(0.07, 2.3, 0.08, M.black), wx + 1.32, 2.1, minZ + 0.18), at(box(0.05, 2.3, 0.06, M.black), wx, 2.1, minZ + 0.18));
  }
  for (let wz = minZ + 4; wz < maxZ + 20; wz += 4.2) {
    const w = at(new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.3), M.window), minX + 0.16, 2.1, wz);
    w.rotation.y = Math.PI / 2; scene.add(w);
  }
  // ytconsole tabelası: ahşap çıtalı panel
  const signX = -1.5;
  for (let i = 0; i < 26; i++) scene.add(at(box(0.11, 3.2, 0.1, i % 2 ? M.wood : M.woodDark), signX - 2.6 + i * 0.2, 1.6, minZ + 0.22));
  {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#211d1f'; g.beginPath(); g.roundRect(0, 0, 512, 128, 18); g.fill();
    g.fillStyle = '#fff'; g.font = '700 74px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('ytconsole', 256, 68);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    scene.add(at(new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 })), signX, 2.9, minZ + 0.29));
  }
  // Raf
  for (let i = 0; i < 4; i++) scene.add(at(box(2.4, 0.06, 0.45, M.wood), signX + 5.5, 0.35 + i * 0.6, minZ + 0.45));
  scene.add(at(box(0.05, 2.2, 0.45, M.black), signX + 4.3, 1.1, minZ + 0.45), at(box(0.05, 2.2, 0.45, M.black), signX + 6.7, 1.1, minZ + 0.45));
  for (let i = 0; i < 6; i++) scene.add(at(box(0.25, 0.32, 0.25, i % 2 ? M.white : M.woodDark), signX + 4.7 + (i % 3) * 0.75, 0.55 + Math.floor(i / 3) * 1.2, minZ + 0.45));

  function plant(px, pz, s = 1) {
    const g = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.22, 0.55, 16), M.pot); pot.position.y = 0.27; pot.castShadow = true;
    g.add(pot);
    for (let i = 0; i < 9; i++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 6), i % 2 ? M.leaf : M.leaf2);
      const a = i * 2.4;
      leaf.scale.set(0.7, 1.6, 0.35);
      leaf.position.set(Math.cos(a) * 0.18, 0.75 + (i % 3) * 0.18, Math.sin(a) * 0.18);
      leaf.rotation.set(Math.sin(a) * 0.5, a, Math.cos(a) * 0.5);
      leaf.castShadow = true;
      g.add(leaf);
    }
    g.position.set(px, 0, pz); g.scale.setScalar(s);
    scene.add(g);
  }
  plant(signX - 3.6, minZ + 0.8, 1.2);
  plant(signX + 7.6, minZ + 0.8);
  plant(minX + 0.8, maxZ - 3, 1.3);

  // ---------- Karakter ----------
  const geo = {
    body: new THREE.CapsuleGeometry(0.21, 0.28, 6, 14),
    head: new THREE.SphereGeometry(0.22, 24, 18),
    hair: new THREE.SphereGeometry(0.235, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.55),
    bun: new THREE.SphereGeometry(0.1, 12, 10),
    eye: new THREE.SphereGeometry(0.022, 8, 6),
    arm: new THREE.CapsuleGeometry(0.06, 0.26, 4, 8),
    hand: new THREE.SphereGeometry(0.055, 10, 8),
    leg: new THREE.CapsuleGeometry(0.075, 0.32, 4, 8),
    ring: new THREE.TorusGeometry(0.16, 0.025, 8, 28),
  };
  const hashOf = (s) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

  function person(a, color) {
    const h = hashOf(a.id);
    const g = new THREE.Group();
    const shirt = mat(color, { roughness: 0.6 });
    const skin = mat(a.skin || '#f1c7a1', { roughness: 0.7 });
    const hairM = mat(a.hair || '#2b1d14', { roughness: 0.85 });
    const pants = mat('#34323a');
    const body = new THREE.Mesh(geo.body, shirt); body.position.y = 0.82; body.castShadow = true;
    const headGroup = new THREE.Group(); headGroup.position.y = 1.3;
    const head = new THREE.Mesh(geo.head, skin); head.castShadow = true;
    const hair = new THREE.Mesh(geo.hair, hairM); hair.rotation.x = -0.35; hair.position.set(0, 0.03, -0.02); hair.castShadow = true;
    headGroup.add(head, hair);
    if (h % 3 === 0) headGroup.add(at(new THREE.Mesh(geo.bun, hairM), 0, 0.2, -0.12));
    if (h % 3 === 1) { const back = new THREE.Mesh(geo.hair, hairM); back.rotation.x = -1.5; back.scale.set(1, 1, 1.2); back.position.set(0, -0.02, -0.03); headGroup.add(back); }
    for (const ex of [-0.075, 0.075]) headGroup.add(at(new THREE.Mesh(geo.eye, M.eye), ex, 0.02, 0.205));
    const arms = [];
    for (const sx of [-1, 1]) {
      const arm = new THREE.Group(); arm.position.set(sx * 0.25, 1.0, 0.02);
      const upper = new THREE.Mesh(geo.arm, shirt); upper.position.y = -0.16; upper.castShadow = true;
      const hand = new THREE.Mesh(geo.hand, skin); hand.position.y = -0.33;
      arm.add(upper, hand); arm.rotation.x = -1.05; arm.rotation.z = sx * -0.12;
      g.add(arm); arms.push(arm);
    }
    for (const sx of [-0.1, 0.1]) {
      const leg = new THREE.Mesh(geo.leg, pants); leg.rotation.x = Math.PI / 2; leg.position.set(sx, 0.55, 0.2); leg.castShadow = true;
      const shin = new THREE.Mesh(geo.leg, pants); shin.position.set(sx, 0.28, 0.4);
      g.add(leg, shin);
    }
    // Durum halkası (iş bekliyor / yeni)
    const ring = new THREE.Mesh(geo.ring, new THREE.MeshBasicMaterial({ color: '#f2a93b' }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 1.78; ring.visible = false;
    g.add(body, headGroup, ring);
    g.traverse((o) => { o.userData.agent = a.id; });
    return { group: g, head: headGroup, arms, ring, shirt, baseColor: new THREE.Color(color), phase: (h % 100) / 16, look: 0, lookAt: 0, nextLook: 2 + (h % 7) };
  }

  function chair() {
    const g = new THREE.Group();
    g.add(at(box(0.5, 0.07, 0.48, M.chair), 0, 0.46, 0));
    g.add(at(box(0.48, 0.55, 0.06, M.chair), 0, 0.78, -0.24));
    g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 8), M.black), 0, 0.24, 0));
    g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.03, 16), M.black), 0, 0.03, 0));
    return g;
  }
  function laptop() {
    const g = new THREE.Group();
    g.add(at(box(0.42, 0.02, 0.3, M.laptop), 0, 0, 0));
    const lid = new THREE.Group(); lid.position.set(0, 0.01, -0.15); lid.rotation.x = -0.3;
    const shell = at(box(0.42, 0.28, 0.015, M.laptop), 0, 0.14, 0);
    const screen = at(new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.24), M.screen), 0, 0.14, 0.009);
    lid.add(shell, screen); g.add(lid);
    g.userData.screen = screen;
    return g;
  }

  // ---------- Odalar ----------
  const people = new Map(); // id -> { ..., world, room }
  const pickables = [];
  const glassWall = (len, horizontal, door) => {
    const g = new THREE.Group();
    const panels = Math.max(2, Math.round(len / 1.5));
    const pw = len / panels;
    for (let i = 0; i < panels; i++) {
      if (door && i === 1) continue;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(pw, 2.4), M.glass);
      p.position.set(-len / 2 + pw * (i + 0.5), 1.2, 0); g.add(p);
    }
    for (let i = 0; i <= panels; i++) g.add(at(box(0.05, 2.4, 0.05, M.black), -len / 2 + pw * i, 1.2, 0));
    g.add(at(box(len + 0.06, 0.07, 0.07, M.black), 0, 2.42, 0));
    g.add(at(box(len, 0.04, 0.05, M.black), 0, 0.02, 0));
    if (!horizontal) g.rotation.y = Math.PI / 2;
    return g;
  };

  for (const r of rooms) {
    const g = new THREE.Group(); g.position.set(r.x, 0, r.z);
    const cx = r.w / 2, cz = r.d / 2;
    const accent = mat(r.color, { roughness: 0.6 });
    // Duvarlar: arka, ön (kapılı), sol ve sağ
    g.add(at(glassWall(r.w, true, false), cx, 0, 0));
    g.add(at(glassWall(r.w, true, true), cx, 0, r.d));
    g.add(at(glassWall(r.d, false, false), 0, 0, cz));
    g.add(at(glassWall(r.d, false, false), r.w, 0, cz));
    // Zeminde oda renginde şerit
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(r.w - 0.4, 0.06), new THREE.MeshBasicMaterial({ color: r.color }));
    strip.rotation.x = -Math.PI / 2; strip.position.set(cx, 0.005, r.d - 0.35); g.add(strip);
    // Masa
    const tl = r.perSide * SEAT + 0.6;
    g.add(at(box(tl, 0.06, 1.3, M.wood), cx, 0.76, cz));
    g.add(at(box(tl - 0.2, 0.012, 0.07, accent), cx, 0.795, cz));
    for (const lx of [-1, 1]) g.add(at(box(0.06, 0.73, 1.0, M.white), cx + lx * (tl / 2 - 0.25), 0.37, cz));
    // Lamba
    g.add(at(box(tl - 0.4, 0.05, 0.12, M.lamp), cx, 2.05, cz));
    for (const lx of [-1, 1]) g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.36, 4), M.black), cx + lx * (tl / 2 - 0.5), 2.25, cz));
    r.people.forEach((a, i) => {
      const sideZ = i % 2 === 0 ? -1 : 1;
      const k = Math.floor(i / 2);
      const n = sideZ < 0 ? Math.ceil(r.people.length / 2) : Math.floor(r.people.length / 2);
      const px = cx + (k - (n - 1) / 2) * SEAT;
      const pz = cz + sideZ * 1.05;
      const facing = sideZ < 0 ? 0 : Math.PI;
      const ch = chair(); ch.position.set(px, 0, pz + sideZ * 0.05); ch.rotation.y = facing; g.add(ch);
      const p = person(a, r.color); p.group.position.set(px, 0, pz); p.group.rotation.y = facing; g.add(p.group);
      const lap = laptop(); lap.position.set(px, 0.8, cz + sideZ * 0.32); lap.rotation.y = facing; g.add(lap);
      p.screen = lap.userData.screen; p.room = r; p.agent = a;
      people.set(a.id, p);
      pickables.push(p.group);
    });
    scene.add(g);
    r.group = g;
    r.center = new THREE.Vector3(r.x + cx, 0, r.z + cz);
  }
  // Bitkiler odaların köşelerine
  rooms.forEach((r, i) => { if (i % 2 === 0) plant(r.x + 0.55, r.z + 0.55, 0.9); else plant(r.x + r.w - 0.55, r.z + 0.55, 0.9); });
  scene.updateMatrixWorld(true);
  for (const p of people.values()) p.world = p.group.getWorldPosition(new THREE.Vector3());

  // ---------- Işık ----------
  scene.add(new THREE.HemisphereLight('#ffffff', '#c9a57c', 1.25));
  const sun = new THREE.DirectionalLight('#fff3e2', 2.1);
  sun.position.set(-14, 26, 18);
  sun.target.position.set(0, 0, (minZ + maxZ) / 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const span = Math.max(maxX - minX, maxZ - minZ) / 2 + 6;
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 80 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight('#dfe9ff', 0.45); fill.position.set(20, 12, -10); scene.add(fill);

  // ---------- Etiketler ----------
  const pinsEl = find('pins');
  const order = rooms.flatMap((r) => r.people);
  const deskInfo = (a) => {
    const desk = document.querySelector('.of-agent[data-agent="' + a.id + '"]');
    return {
      status: desk?.querySelector('[data-status]')?.textContent || '',
      key: (desk?.className.match(/\bst-(\w+)/) || [])[1] || 'ok',
      value: desk?.querySelector('.of-val')?.textContent.trim() || '',
    };
  };
  const pins = new Map();
  for (const a of order) {
    const p = people.get(a.id);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'of-pin';
    b.style.setProperty('--team', p.room.color);
    b.innerHTML = '<b></b><span></span><i></i>';
    b.querySelector('b').textContent = a.title;
    b.querySelector('span').textContent = a.name;
    b.title = a.name + ' · ' + a.title;
    b.onclick = () => { stopTour(); if (order[index] === a) openProfile(); else select(order.indexOf(a)); };
    pinsEl.append(b);
    pins.set(a.id, b);
  }

  // ---------- Durum (canlı) ----------
  const grey = new THREE.Color('#9c9aa0');
  function applyStatus() {
    for (const a of order) {
      const p = people.get(a.id), info = deskInfo(a);
      p.key = info.key;
      p.shirt.color.copy(info.key === 'setup' ? grey : p.baseColor);
      p.screen.material = info.key === 'setup' ? M.screenOff : M.screen;
      p.ring.visible = info.key === 'busy' || info.key === 'new';
      p.ring.material.color.set(info.key === 'new' ? '#2fb3c9' : '#f2a93b');
      const pin = pins.get(a.id);
      pin.querySelector('i').textContent = info.value || info.status;
      pin.dataset.state = info.key;
    }
    updatePanel();
  }

  // ---------- Kamera ve tur ----------
  let index = Math.max(0, order.findIndex((a) => a.id === 'eren'));
  let mode = 'agent'; // agent | overview
  let yaw = -0.55, dist = 14, pitch = 0.82;
  const target = new THREE.Vector3(), want = new THREE.Vector3();
  let wantDist = dist, wantYaw = yaw;
  const overviewDist = () => Math.max(W, maxZ - minZ) * 1.55;

  function aim(snap) {
    if (mode === 'agent') {
      const p = people.get(order[index].id);
      want.set(p.world.x, 0.9, p.world.z);
    } else {
      want.set(0, 0, (minZ + maxZ) / 2 - 1);
    }
    if (snap || reduce) { target.copy(want); dist = wantDist; yaw = wantYaw; }
  }
  function select(i, snap) {
    index = (i + order.length) % order.length;
    mode = 'agent'; wantDist = 14;
    scene3d.classList.remove('overview');
    aim(snap); updatePanel();
  }
  function overview() {
    stopTour(); mode = 'overview'; wantDist = overviewDist();
    scene3d.classList.add('overview');
    aim(); updatePanel();
  }
  function updatePanel() {
    const a = order[index], p = people.get(a.id), info = deskInfo(a);
    scene3d.style.setProperty('--team', p.room.color);
    find('team').textContent = p.room.title;
    find('index').textContent = (index + 1) + ' / ' + order.length;
    find('profile').textContent = a.title;
    find('profile').dataset.agent = a.id;
    find('person').textContent = [a.name, a.job].filter(Boolean).join(' · ');
    const badge = find('badge');
    badge.textContent = info.value || info.status;
    badge.dataset.state = info.key;
    for (const [id, pin] of pins) pin.setAttribute('aria-pressed', String(mode === 'agent' && id === a.id));
  }
  function openProfile() { find('profile').click(); }

  let timer = null;
  function stopTour() {
    clearInterval(timer); timer = null;
    find('play').textContent = '▶'; find('play').setAttribute('aria-label', 'Turu başlat');
  }
  find('prev').onclick = () => { stopTour(); select(index - 1); };
  find('next').onclick = () => { stopTour(); select(index + 1); };
  find('close').onclick = () => (mode === 'overview' ? select(index) : overview());
  find('play').onclick = () => {
    if (timer) return stopTour();
    if (mode === 'overview') select(index);
    find('play').textContent = 'Ⅱ'; find('play').setAttribute('aria-label', 'Turu durdur');
    timer = setInterval(() => select(index + 1), 4000);
  };
  find('profile').addEventListener('click', stopTour);
  scene3d.addEventListener('keydown', (e) => {
    if (e.target.closest('input,select,textarea')) return;
    if (e.key === 'ArrowRight') { stopTour(); select(index + 1); }
    if (e.key === 'ArrowLeft') { stopTour(); select(index - 1); }
  });

  // Sürükle: döndür; tekerlek: yakınlaş; tıkla: ajan seç
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw: wantYaw, moved: false }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return hover(e);
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) + Math.abs(e.clientY - drag.y) > 4) { drag.moved = true; stopTour(); }
    if (drag.moved) { wantYaw = drag.yaw - dx * 0.006; if (reduce) yaw = wantYaw; }
  });
  canvas.addEventListener('pointerup', (e) => {
    const d = drag; drag = null;
    if (d && !d.moved) {
      const id = pick(e);
      if (id) { stopTour(); const i = order.findIndex((a) => a.id === id); if (i === index && mode === 'agent') openProfile(); else select(i); }
    }
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    wantDist = THREE.MathUtils.clamp(wantDist * (1 + Math.sign(e.deltaY) * 0.12), 5, overviewDist() * 1.2);
    if (reduce) dist = wantDist;
  }, { passive: false });
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, true)[0];
    return hit && hit.object.userData.agent;
  }
  function hover(e) { canvas.style.cursor = pick(e) ? 'pointer' : 'grab'; }

  // ---------- Döngü ----------
  const clock = new THREE.Clock();
  const v = new THREE.Vector3();
  let visible = true;
  new IntersectionObserver(([en]) => { visible = en.isIntersecting; }).observe(scene3d);

  function resize() {
    const w = scene3d.clientWidth, h = scene3d.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < 640 ? 40 : 30;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(scene3d);
  resize();

  function frame() {
    requestAnimationFrame(frame);
    if (!visible || document.hidden) { clock.getDelta(); return; }
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
    const k = 1 - Math.pow(0.0025, dt);
    target.lerp(want, k); dist += (wantDist - dist) * k; yaw += (wantYaw - yaw) * k;
    const mobile = scene3d.clientWidth < 640;
    camera.position.set(
      target.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      target.y + Math.sin(pitch) * dist,
      target.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    camera.lookAt(target.x, target.y, target.z);
    // Seçili ajan panel arkasında kalmasın diye görüntüyü hafifçe kaydır
    camera.setViewOffset(scene3d.clientWidth, scene3d.clientHeight, mobile || mode !== 'agent' ? 0 : -scene3d.clientWidth * 0.12, mobile ? scene3d.clientHeight * 0.12 : 0, scene3d.clientWidth, scene3d.clientHeight);

    if (!reduce) for (const p of people.values()) {
      const sleeping = p.key === 'setup';
      const tp = t * 9 + p.phase;
      p.arms[0].rotation.x = -1.05 + (sleeping ? 0.3 : Math.sin(tp) * 0.07);
      p.arms[1].rotation.x = -1.05 + (sleeping ? 0.3 : Math.sin(tp + 2.1) * 0.07);
      p.nextLook -= dt;
      if (p.nextLook < 0) { p.lookAt = Math.random() < 0.5 ? 0 : (Math.random() - 0.5) * 1.4; p.nextLook = 2 + Math.random() * 5; }
      p.look += (p.lookAt - p.look) * Math.min(1, dt * 3);
      p.head.rotation.y = p.look;
      p.head.rotation.x = sleeping ? 0.45 : 0.12 + Math.sin(t * 1.3 + p.phase) * 0.04;
      p.head.position.y = 1.3 + Math.sin(t * 2 + p.phase) * 0.008;
      if (p.ring.visible) { const s = 1 + Math.sin(t * 4 + p.phase) * 0.12; p.ring.scale.set(s, s, s); p.ring.rotation.z = t; }
    }
    renderer.render(scene, camera);

    // Etiketler: başın üstüne yansıt, uzaktakileri ve ekran dışındakileri gizle
    const w = scene3d.clientWidth, h = scene3d.clientHeight;
    const near = mode === 'agent' ? people.get(order[index].id).room : null;
    for (const a of order) {
      const p = people.get(a.id), pin = pins.get(a.id);
      v.set(p.world.x, 1.95, p.world.z).project(camera);
      const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
      const camDist = camera.position.distanceTo(p.world);
      const show = v.z < 1 && sx > 30 && sx < w - 30 && sy > 20 && sy < h - 10 && (mode === 'overview' || p.room === near || camDist < 17);
      pin.hidden = !show;
      if (show) pin.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
      pin.classList.toggle('compact', mode === 'overview');
    }
  }

  document.addEventListener('ofis-refresh', applyStatus);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopTour(); });
  applyStatus();
  select(index, true);
  frame();
}
