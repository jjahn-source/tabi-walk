// Playable rides: stairs down, IC gates, the platform, the train, the window, transfers, the exit.
// Also buses, the Romancecar, the Shinkansen (with Mt. Fuji on the E side), the ropeway, the cable car,
// the pirate ship, taxis and the flight in.
import * as THREE from 'three';
import { LINES } from '../data/trip.js';
import { toon, glowMaterial, shared } from '../engine/look.js';
import { makeChibi, CREW_LOOKS, animateChibi } from '../engine/characters.js';
import { sfx, rumbleStart, rumbleStop } from '../audio.js';

const RAIL = new Set(['subway', 'surface', 'monorail', 'tram', 'romancecar', 'shinkansen']);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function textTex(lines, { w = 512, h = 256, bg = '#fff', fg = '#15121a', font = 'Zen Maru Gothic', sizes = [], bar = null, align = 'center' } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  if (bar) { x.fillStyle = bar; x.fillRect(0, h - h * 0.16, w, h * 0.16); }
  x.fillStyle = fg; x.textAlign = align; x.textBaseline = 'middle';
  const total = lines.length;
  lines.forEach((ln, i) => {
    const sz = sizes[i] ?? Math.floor(h / (total + 1.2));
    x.font = `900 ${sz}px "${font}", "Hiragino Sans", sans-serif`;
    const y = (h * (i + 0.85)) / (total + 0.7);
    x.fillText(ln, align === 'center' ? w / 2 : 20, y, w - 30);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- moving window views (canvas, scrolls)
function windowView(kind, opts = {}) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const x = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
  let off = 0;
  const night = shared.night.value;
  const sky = night > 0.6 ? ['#0d1030', '#2a2d5c'] : night > 0.2 ? ['#5a5fb0', '#ff9a6c'] : ['#59b4ff', '#d8f1ff'];
  const rng = (s) => { const v = Math.sin(s * 127.1) * 43758.5453; return v - Math.floor(v); };
  function draw(t) {
    x.clearRect(0, 0, 1024, 256);
    if (kind === 'tunnel') {
      x.fillStyle = '#141018'; x.fillRect(0, 0, 1024, 256);
      for (let i = 0; i < 6; i++) { const px = ((i * 190 - off * 3) % 1140 + 1140) % 1140 - 60; x.fillStyle = '#ffd37a'; x.fillRect(px, 40, 60, 10); x.fillStyle = 'rgba(255,211,122,.15)'; x.fillRect(px - 30, 20, 120, 50); }
      x.fillStyle = '#2a2430'; x.fillRect(0, 150, 1024, 8);
      for (let i = 0; i < 14; i++) { const px = ((i * 80 - off * 3) % 1120 + 1120) % 1120 - 40; x.fillStyle = '#3a3340'; x.fillRect(px, 158, 6, 98); }
      return;
    }
    const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, sky[0]); g.addColorStop(1, sky[1]); x.fillStyle = g; x.fillRect(0, 0, 1024, 256);
    if (kind === 'fuji' || kind === 'country' || kind === 'mountain') {
      // far mountains
      x.fillStyle = night > 0.5 ? '#26294f' : '#9bb5d6';
      x.beginPath(); x.moveTo(0, 200);
      for (let i = 0; i <= 1024; i += 16) x.lineTo(i, 160 - 30 * Math.sin((i + off * 0.2) * 0.008) - 18 * Math.sin((i + off * 0.2) * 0.021));
      x.lineTo(1024, 256); x.lineTo(0, 256); x.fill();
      if (kind === 'fuji' && opts.fujiVisible?.()) {
        const fx = 620 - ((off * 0.25) % 2000) * 0 ; // Fuji drifts slowly across
        const p = opts.fujiPos?.() ?? 0.5; const cx = 1024 * p;
        x.fillStyle = night > 0.5 ? '#3a3f73' : '#5b7bb5';
        x.beginPath(); x.moveTo(cx - 260, 210); x.lineTo(cx - 40, 40); x.lineTo(cx + 40, 40); x.lineTo(cx + 260, 210); x.fill();
        x.fillStyle = '#ffffff';
        x.beginPath(); x.moveTo(cx - 92, 100); x.lineTo(cx - 40, 40); x.lineTo(cx + 40, 40); x.lineTo(cx + 92, 100);
        for (let k = 0; k < 7; k++) x.lineTo(cx + 92 - k * 26, k % 2 ? 112 : 96); x.fill();
        void fx;
      }
      // near hills / fields
      x.fillStyle = night > 0.5 ? '#1c2a2a' : kind === 'mountain' ? '#4f8f55' : '#7cbf63';
      x.beginPath(); x.moveTo(0, 256);
      for (let i = 0; i <= 1024; i += 8) x.lineTo(i, 205 - 16 * Math.sin((i + off * 1.2) * 0.013) - 10 * Math.sin((i + off * 1.2) * 0.041));
      x.lineTo(1024, 256); x.fill();
      // houses and poles
      for (let i = 0; i < 9; i++) { const px = ((i * 137 - off * 2.2) % 1240 + 1240) % 1240 - 100; const hh = 18 + rng(i) * 16; x.fillStyle = ['#f2e3c9', '#e9d8c4', '#dfe7ec'][i % 3]; x.fillRect(px, 230 - hh, 34, hh); x.fillStyle = ['#7a5a8a', '#4f6fa0', '#a04f4f'][i % 3]; x.fillRect(px - 4, 226 - hh, 42, 8); }
      for (let i = 0; i < 8; i++) { const px = ((i * 160 - off * 4) % 1280 + 1280) % 1280 - 40; x.fillStyle = '#3a3340'; x.fillRect(px, 60, 5, 196); x.fillRect(px - 14, 70, 33, 4); }
      return;
    }
    if (kind === 'lake') {
      x.fillStyle = night > 0.5 ? '#26294f' : '#6c9a7a';
      x.beginPath(); x.moveTo(0, 150); for (let i = 0; i <= 1024; i += 16) x.lineTo(i, 110 - 40 * Math.sin((i + off * 0.15) * 0.006) - 14 * Math.sin(i * 0.03)); x.lineTo(1024, 170); x.lineTo(0, 170); x.fill();
      x.fillStyle = night > 0.5 ? '#1f2a5a' : '#58a8d8'; x.fillRect(0, 165, 1024, 91);
      for (let i = 0; i < 30; i++) { const px = ((i * 73 - off * 1.5) % 1100 + 1100) % 1100 - 40; x.fillStyle = 'rgba(255,255,255,.5)'; x.fillRect(px, 180 + (i % 5) * 14, 26, 3); }
      if (opts.torii) { const px = 820 - (off * 0.4) % 1400; x.fillStyle = '#e8323c'; x.fillRect(px, 120, 8, 60); x.fillRect(px + 42, 120, 8, 60); x.fillRect(px - 10, 116, 70, 8); x.fillRect(px - 2, 130, 54, 5); }
      return;
    }
    if (kind === 'valley') { // Owakudani: steaming slopes
      x.fillStyle = '#c9b48a'; x.beginPath(); x.moveTo(0, 256); for (let i = 0; i <= 1024; i += 8) x.lineTo(i, 150 + 50 * Math.sin((i + off * 0.4) * 0.009)); x.lineTo(1024, 256); x.fill();
      for (let i = 0; i < 7; i++) { const px = ((i * 170 - off * 0.4) % 1200 + 1200) % 1200; const r = 30 + 10 * Math.sin(t * 2 + i); x.fillStyle = 'rgba(255,255,255,.55)'; x.beginPath(); x.arc(px, 150 - (t * 20 + i * 30) % 120, r, 0, 7); x.fill(); }
      if (opts.fuji) { x.fillStyle = '#7f9bd0'; x.beginPath(); x.moveTo(700, 140); x.lineTo(800, 50); x.lineTo(850, 50); x.lineTo(950, 140); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(770, 78); x.lineTo(800, 50); x.lineTo(850, 50); x.lineTo(880, 78); x.fill(); }
      return;
    }
    // city
    for (let layer = 0; layer < 2; layer++) {
      const sp = layer ? 3.2 : 1.1, base = layer ? 256 : 220;
      for (let i = 0; i < 16; i++) {
        const px = ((i * 90 - off * sp) % 1440 + 1440) % 1440 - 100; const hh = (layer ? 60 : 110) + rng(i + layer * 31) * (layer ? 90 : 120);
        x.fillStyle = layer ? ['#e9d8c4', '#dfe7ec', '#f3d9cf', '#cfd6e0'][i % 4] : (night > 0.5 ? '#2f3260' : '#a8b6d0');
        x.fillRect(px, base - hh, layer ? 80 : 70, hh);
        if (layer || night > 0.5) for (let wy = base - hh + 10; wy < base - 10; wy += 16) for (let wx = px + 8; wx < px + (layer ? 72 : 62); wx += 14) { x.fillStyle = night > 0.5 ? (rng(wx * wy) > 0.45 ? '#ffd37a' : '#3a3d6a') : '#8fa3c0'; x.fillRect(wx, wy, 7, 9); }
      }
    }
  }
  return { tex, update(dt, speed, t) { off += dt * speed * 60; draw(t); tex.needsUpdate = true; } };
}

// ---------------------------------------------------------------- scene kit
function kit() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1a1622);
  const hemi = new THREE.HemisphereLight(0xfff4e8, 0x6a5f99, 1.4); scene.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(4, 10, 6); scene.add(key);
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 400);
  return { scene, cam };
}
const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };

function lineInfo(id) { return LINES[id] ?? { name: id, color: '#888', kind: 'surface' }; }

// A station platform with a train arriving. Returns {group, train, doors, update}
function platformScene(ride, finalArrival = false) {
  const L = lineInfo(ride.line);
  const k = kit();
  const isSub = L.kind === 'subway';
  const col = new THREE.Color(L.color);
  const floor = box(60, 0.4, 8, toon(0xd8d2c4), 0, -0.2, 0); k.scene.add(floor);
  const tactile = box(60, 0.05, 0.4, toon(0xffd400), 0, 0.02, -2.6); k.scene.add(tactile);
  const edge = box(60, 0.06, 0.25, toon(0xffffff), 0, 0.03, -3.4); k.scene.add(edge);
  const wallMat = toon(isSub ? 0xe9e4da : 0xdfe6ee);
  k.scene.add(box(60, 6, 0.4, wallMat, 0, 3, 4));
  k.scene.add(box(60, 0.5, 0.42, toon(col), 0, 2.2, 3.78));
  if (isSub) { k.scene.add(box(60, 0.4, 14, toon(0xcfc8bb), 0, 6, -3)); k.scene.add(box(60, 8, 0.4, toon(0x2a2430), 0, 3, -10)); }
  else { k.scene.background = new THREE.Color(shared.night.value > 0.5 ? 0x1d1b3a : 0x9fd6ff); k.scene.add(box(60, 0.3, 6, toon(0xc9c3d6), 0, 5.6, 1)); }
  // platform screen doors (Tokyo subway, many stations)
  if (isSub || L.kind === 'shinkansen') for (let i = -24; i <= 24; i += 4.2) { k.scene.add(box(0.25, 1.4, 0.25, toon(0xbfc3cc), i, 0.7, -3.2)); k.scene.add(box(3.6, 1.2, 0.08, new THREE.MeshBasicMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.35 }), i + 2.1, 0.7, -3.2)); }
  // station sign
  const st = finalArrival ? ride.to : ride.from;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.6), glowMaterial(textTex([st.ja ?? st.name, st.name, `${L.letter ? L.letter + ' · ' : ''}${L.ja ?? L.name}`], { w: 768, h: 300, sizes: [92, 46, 36], bar: L.color })));
  sign.position.set(-2, 3.6, 3.75); sign.rotation.y = Math.PI; k.scene.add(sign);
  const sign2 = sign.clone(); sign2.position.x = 12; k.scene.add(sign2);
  // line roundel (generic, line colour + letter)
  if (L.letter) { const rc = new THREE.Mesh(new THREE.CircleGeometry(0.7, 28), glowMaterial(textTex([L.letter], { w: 128, h: 128, bg: L.color, fg: '#fff', sizes: [70] }))); rc.position.set(4.6, 3.6, 3.74); rc.rotation.y = Math.PI; k.scene.add(rc); }
  // benches, pillars, crowd
  for (let i = -20; i <= 20; i += 10) { k.scene.add(box(0.6, 5.6, 0.6, toon(0xbfb7a6), i, 2.8, 1.5)); k.scene.add(box(2.2, 0.5, 0.6, toon(col), i + 3, 0.45, 2.8)); }
  const crowd = [];
  for (let i = 0; i < 10; i++) { const c = makeChibi(CREW_LOOKS[(i + 3) % 8], { scale: 0.95 }); const x = i < 6 ? -26 + i * 4 + Math.random() * 1.5 : 12 + (i - 6) * 4; c.position.set(x, 0, -1.6 + Math.random() * 1.2); c.rotation.y = Math.PI; k.scene.add(c); crowd.push(c); }
  // train
  const train = trainModel(L, ride);
  train.position.set(-120, 0, -5.2);
  k.scene.add(train);
  if (!isSub) { // rails and city behind
    const bg = windowView(L.kind === 'shinkansen' || L.kind === 'romancecar' ? 'country' : 'city');
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(200, 50), new THREE.MeshBasicMaterial({ map: bg.tex, fog: false }));
    plane.position.set(0, 14, -40); k.scene.add(plane); bg.update(0, 0, 0);
  }
  k.cam.position.set(6, 1.6, 2.8); k.cam.lookAt(0, 1.6, -5);
  return { ...k, train, crowd, L };
}

function trainModel(L, ride) {
  const g = new THREE.Group();
  const col = new THREE.Color(L.color);
  const shinkansen = L.kind === 'shinkansen', roman = L.kind === 'romancecar', mono = L.kind === 'monorail', tram = L.kind === 'tram';
  const body = toon(shinkansen ? 0xf7f7f7 : roman ? 0xffffff : 0xdedfe4);
  const stripe = toon(col);
  const winMat = new THREE.MeshBasicMaterial({ color: 0x324057 });
  const cars = tram ? 2 : shinkansen ? 5 : 5;
  const len = tram ? 13 : 20;
  for (let c = 0; c < cars; c++) {
    const z = c * (len + 0.6);
    const car = new THREE.Group(); car.position.x = z;
    car.add(box(len, 3.3, 2.9, body, 0, 2.05, 0));
    car.add(box(len + 0.02, shinkansen ? 0.35 : 0.55, 2.94, stripe, 0, shinkansen ? 1.55 : 1.3, 0));
    if (shinkansen) car.add(box(len + 0.02, 0.12, 2.94, stripe, 0, 1.85, 0));
    car.add(box(len - 1, 0.9, 2.96, winMat, 0, 2.55, 0));
    // doors
    for (const dx of shinkansen ? [-len / 2 + 1.2] : [-6, 0, 6].filter((v) => Math.abs(v) < len / 2 - 1)) car.add(box(1.4, 2.3, 2.98, toon(0xc9ccd4), dx, 1.55, 0));
    if (c === 0 && (shinkansen || roman)) { // nose
      const nose = new THREE.Mesh(new THREE.SphereGeometry(1.6, 18, 12, 0, Math.PI), body); nose.scale.set(shinkansen ? 4 : 2.2, 1, 0.92); nose.rotation.y = Math.PI / 2; nose.position.set(len / 2, 1.9, 0); car.add(nose);
      const glass = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8, 0, Math.PI, 0, Math.PI / 2), winMat); glass.scale.set(2, 0.7, 1.1); glass.rotation.y = Math.PI / 2; glass.position.set(len / 2 + (shinkansen ? 2.2 : 1.2), 2.6, 0); car.add(glass);
    }
    if (mono) car.add(box(len, 0.6, 1.2, toon(0x8a8f99), 0, 0.2, 0));
    // headsign on first car
    if (c === 0) {
      const hs = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.6), glowMaterial(textTex([`${ride.to.ja ?? ''} ${ride.to.name}`], { w: 512, h: 96, bg: '#111', fg: '#ffb000', sizes: [44] })));
      hs.position.set(-2, 3.35, 1.5); car.add(hs);
    }
    g.add(car);
  }
  g.rotation.y = Math.PI; // runs along -x .. +x, facing +x after flip handled by caller
  g.rotation.y = 0;
  return g;
}

// Inside a car: seats facing the window; window shows a moving view.
function interiorScene(ride, view, opts = {}) {
  const L = lineInfo(ride.line);
  const k = kit();
  const col = new THREE.Color(L.color);
  const kind = L.kind;
  const shinkansen = kind === 'shinkansen', bus = kind === 'bus', taxi = kind === 'taxi', ropeway = kind === 'ropeway', boat = kind === 'boat', flight = kind === 'flight', cable = kind === 'cable', roman = kind === 'romancecar';
  k.scene.background = new THREE.Color(0x1a1622);
  const inner = toon(taxi ? 0x2b2733 : bus ? 0xe6e0d0 : ropeway ? 0xe2a400 : boat ? 0x8a5a33 : 0xeeeae2);
  const win = windowView(view, opts);
  const winMesh = new THREE.Mesh(new THREE.PlaneGeometry(taxi ? 2.6 : 9, taxi ? 1.2 : 2.25), new THREE.MeshBasicMaterial({ map: win.tex, fog: false }));
  if (boat) {
    // open deck: big view, rails, mast
    const view2 = new THREE.Mesh(new THREE.PlaneGeometry(60, 15), new THREE.MeshBasicMaterial({ map: win.tex, fog: false })); view2.position.set(0, 4, -18); k.scene.add(view2);
    k.scene.add(box(14, 0.3, 8, inner, 0, -0.15, 0));
    for (let i = -6; i <= 6; i += 1) k.scene.add(box(0.1, 1, 0.1, toon(0xffc83d), i, 0.5, -3.8));
    k.scene.add(box(13, 0.12, 0.12, toon(0xffc83d), 0, 1.0, -3.8));
    k.scene.add(box(0.3, 9, 0.3, toon(0x5a3a22), -3, 4.5, 2));
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(4, 5), toon(0xf6efe1)); sail.position.set(-3, 5.5, 2.3); k.scene.add(sail);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.8), toon(0x15121a)); flag.position.set(-2.2, 8.8, 2); k.scene.add(flag);
    k.scene.background = new THREE.Color(0x8fd3ff);
    k.cam.position.set(2, 1.7, 2.5); k.cam.lookAt(0, 1.6, -10);
  } else if (taxi) {
    k.scene.add(box(4, 0.6, 2.2, inner, 0, 0.3, 0));
    k.scene.add(box(4, 1.0, 0.3, toon(0x2a2530), 0, 1.0, 1.1));
    k.scene.add(box(0.12, 1.2, 1.3, toon(0xf6efe1), -0.6, 1.0, -0.4)); // lace seat cover
    winMesh.position.set(0, 1.6, -1.6); k.scene.add(winMesh);
    k.scene.add(box(4, 0.15, 2.4, toon(0x2a2530), 0, 2.3, 0));
    const meter = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.25), glowMaterial(textTex(['¥ 500'], { w: 256, h: 96, bg: '#111', fg: '#3fe06a', sizes: [60] }))); meter.position.set(0.8, 1.35, -1.4); k.scene.add(meter);
    k.cam.position.set(0.4, 1.35, 0.9); k.cam.lookAt(0, 1.4, -2);
  } else if (flight) {
    k.scene.add(box(6, 3, 0.3, toon(0xeeeeee), 0, 1.5, -1));
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ map: win.tex, fog: false })); hole.scale.y = 1.4; hole.position.set(0, 1.6, -0.84); k.scene.add(hole);
    k.cam.position.set(0, 1.6, 0.4); k.cam.lookAt(0, 1.6, -1);
  } else {
    // generic car body
    k.scene.add(box(12, 0.2, 3.2, toon(bus ? 0x5a5866 : 0x7d7a8c), 0, 0, 0));
    k.scene.add(box(12, 0.2, 3.2, inner, 0, 2.6, 0));
    k.scene.add(box(12, 2.6, 0.2, inner, 0, 1.3, -1.6));
    k.scene.add(box(12, 2.6, 0.2, inner, 0, 1.3, 1.6));
    winMesh.position.set(0, 1.55, -1.48); k.scene.add(winMesh);
    if (shinkansen || roman || bus) {
      // forward-facing seats: only the backs of the row ahead and behind frame the window
      const seatCol = toon(shinkansen ? 0x2f4a8a : roman ? 0xe9531e : 0x3a5fa0);
      for (const x of [-3.4, 3.4]) { k.scene.add(box(0.25, 1.25, 1.1, seatCol, x, 0.85, -0.85)); k.scene.add(box(0.28, 0.18, 1.0, toon(0xf6efe1), x, 1.5, -0.85)); }
      k.scene.add(box(9, 0.35, 0.9, seatCol, 0, 0.4, -0.95));
      if (shinkansen || roman) { const tray = box(0.9, 0.05, 0.5, toon(0x9aa0aa), 0, 0.95, -0.6); k.scene.add(tray); }
    } else if (!ropeway && !cable) {
      k.scene.add(box(10, 0.45, 0.7, toon(col), 0, 0.55, -1.1)); // long bench in line colour
      for (let i = -4.5; i <= 4.5; i += 0.9) { const s = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 12), toon(0xffffff)); s.position.set(i, 2.0, 0.2); k.scene.add(s); }
      k.scene.add(box(10, 0.05, 0.05, toon(0xbfc3cc), 0, 2.25, 0.2));
    }
    if (ropeway) { k.scene.add(box(2.6, 2.4, 0.2, new THREE.MeshBasicMaterial({ color: 0xbfe3ff, transparent: true, opacity: 0.25 }), 0, 1.4, -1.4)); }
    // LCD panel above the door
    if (!bus && !ropeway) { const lcd = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.4), new THREE.MeshBasicMaterial({ color: 0x111111 })); lcd.position.set(3, 2.25, 1.48); lcd.rotation.y = Math.PI; k.scene.add(lcd); }
    k.cam.position.set(0, 1.5, 1.25); k.cam.lookAt(0, 1.5, -2);
    if (cable) k.scene.rotation.z = 0.18;
  }
  const crew = [];
  if (!taxi && !flight) for (let i = 0; i < 4; i++) {
    const c = makeChibi(CREW_LOOKS[i + 1], { scale: 0.85 });
    const xs = [-3.6, -2.7, 2.7, 3.6];
    if (boat) { c.position.set(xs[i] * 1.2, 0, -2.6); c.rotation.y = Math.PI; }
    else { c.position.set(xs[i], 0.38, -0.95); c.rotation.y = 0; }
    k.scene.add(c); crew.push(c);
  }
  return { ...k, win, crew, L };
}

function stairsScene(down = true, label = '') {
  const k = kit();
  const mat = toon(0xd8d2c4), nose = toon(0xffd400);
  for (let i = 0; i < 26; i++) { k.scene.add(box(4, 0.18, 0.32, mat, 0, -i * 0.18, -i * 0.32)); k.scene.add(box(4, 0.04, 0.06, nose, 0, -i * 0.18 + 0.1, -i * 0.32 + 0.14)); }
  k.scene.add(box(0.3, 8, 10, toon(0xe9e4da), -2.2, -2, -4)); k.scene.add(box(0.3, 8, 10, toon(0xe9e4da), 2.2, -2, -4));
  k.scene.add(box(4.6, 0.3, 12, toon(0xcfc8bb), 0, 2.6, -4));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.7), glowMaterial(textTex([label || '改札 Gates'], { w: 512, h: 128, bg: '#15121a', fg: '#ffd400', sizes: [56] })));
  sign.position.set(0, 2.1, -6); k.scene.add(sign);
  k.cam.position.set(0, 1.7, 1.5); k.cam.lookAt(0, down ? -1.5 : 3, -6);
  return k;
}

function gatesScene(L, label) {
  const k = kit();
  k.scene.add(box(30, 0.2, 20, toon(0xd8d2c4), 0, -0.1, -4));
  k.scene.add(box(30, 0.3, 20, toon(0xcfc8bb), 0, 3.6, -4));
  const gates = [];
  for (let i = -3; i <= 3; i++) {
    const g = new THREE.Group(); g.position.set(i * 1.3, 0, -3);
    g.add(box(0.35, 1.05, 2.2, toon(0x9aa0aa), 0, 0.52, 0));
    g.add(box(0.36, 0.08, 0.5, toon(0x3fb34f), 0, 1.06, 0.6)); // IC reader glow
    const flap = box(0.5, 0.35, 0.04, toon(0xe8323c), 0.42, 0.75, -0.3); g.add(flap);
    g.userData.flap = flap; gates.push(g); k.scene.add(g);
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1), glowMaterial(textTex([label], { w: 1024, h: 170, bg: L?.color ?? '#15121a', fg: '#fff', sizes: [70] })));
  sign.position.set(0, 2.8, -6.5); k.scene.add(sign);
  for (let i = 0; i < 8; i++) { const c = makeChibi(CREW_LOOKS[(i + 2) % 8], { scale: 0.95 }); c.position.set(-6 + i * 1.7, 0, -8 - Math.random() * 3); k.scene.add(c); }
  k.cam.position.set(0.1, 1.65, 1.8); k.cam.lookAt(0, 1.0, -3);
  return { ...k, gates };
}

// ---------------------------------------------------------------- the player
export class Transit {
  constructor(renderer, ui, state) { this.r = renderer; this.ui = ui; this.state = state; this.active = null; this.skip = false; }
  resize(w, h) { if (this.active) { const c = this.active.cam; c.aspect = w / h; c.fov = w / h < 0.8 ? 78 : 60; c.updateProjectionMatrix(); } }
  show(k) { this.active = k; const s = this.r.getSize(new THREE.Vector2()); this.resize(s.x, s.y); if (this._fadeIn) { this._fadeIn = false; requestAnimationFrame(() => this.ui.fade(false)); } }
  frame(dt, t) { if (!this.active) return false; this.active.tick?.(dt, t); this.r.setRenderTarget(null); this.r.render(this.active.scene, this.active.cam); return true; }
  dispose() {
    if (!this.active) return;
    this.active.scene.traverse((o) => { o.geometry?.dispose?.(); if (o.material) { o.material.map?.dispose?.(); o.material.dispose?.(); } });
    this.active = null;
  }
  async run(stage) { this.dispose(); this.show(stage); }

  // rides: [{line, from, to, minutes, depart, arrive, train, car, fuji}], fare: {yen}
  async play(rides, { fare = 0, onClock, clock } = {}) {
    this.skip = false;
    this._fadeIn = true;
    const skipBtn = this.ui.skipButton(() => { this.skip = true; });
    let tclock = clock;
    try {
      for (let idx = 0; idx < rides.length; idx++) {
        const ride = rides[idx];
        const L = lineInfo(ride.line);
        const first = idx === 0, last = idx === rides.length - 1;
        if (ride.depart) tclock = Math.max(tclock, toMin(ride.depart));
        if (RAIL.has(L.kind)) {
          if (first || lineInfo(rides[idx - 1].line).kind === 'bus') {
            if (L.kind === 'subway') await this.stairs(true, `${L.ja} ${L.name}`);
            await this.gates(L, `${ride.from.ja ?? ''} ${ride.from.name} · ${L.name}`, first ? fare : 0);
          } else {
            await this.transfer(rides[idx - 1], ride);
          }
          await this.platform(ride, tclock);
          tclock += ride.minutes ?? 10; onClock?.(tclock);
          await this.ride(ride, tclock - (ride.minutes ?? 10));
          if (last || lineInfo(rides[idx + 1]?.line).kind === 'bus') {
            await this.arrivePlatform(ride);
            await this.gates(L, `${ride.to.ja ?? ''} ${ride.to.name} · 出口 Exit`, 0, true);
            if (L.kind === 'subway') await this.stairs(false, '出口 Exit ↑');
          }
        } else {
          tclock += ride.minutes ?? 10; onClock?.(tclock);
          await this.ride(ride, tclock - (ride.minutes ?? 10));
        }
      }
      await this.ui.fade(true);
    } finally {
      skipBtn.remove();
      rumbleStop();
      this.ui.clearTransit();
      this.dispose();
    }
    return tclock;
  }

  async stairs(down, label) {
    const k = stairsScene(down, label); this.show(k);
    let t = 0; const start = k.cam.position.clone();
    await new Promise((res) => {
      k.tick = (dt) => {
        t += dt; const p = Math.min(1, t / 2.2);
        k.cam.position.set(0, start.y + (down ? -p * 4.2 : p * 4.2) * (down ? 1 : 1), start.z - p * 7);
        if (down) k.cam.lookAt(0, k.cam.position.y - 1.2, k.cam.position.z - 5); else k.cam.lookAt(0, k.cam.position.y + 1.5, k.cam.position.z - 5);
        if (Math.floor(t * 4) !== Math.floor((t - dt) * 4)) sfx.step();
        if (p >= 1 || this.skip) res();
      };
    });
    this.dispose();
  }

  async gates(L, label, fare, exiting = false) {
    const k = gatesScene(L, label); this.show(k);
    const gate = k.gates[3];
    const suica = this.state.suica;
    let tapped = false;
    const hint = this.ui.gateHint(exiting ? 'Tap your phone on the green reader to exit' : `Tap your Suica on the green reader${fare ? ` (≈ ¥${fare})` : ''}`, () => { tapped = true; });
    let t = 0;
    await new Promise((res) => {
      let walk = 0;
      k.tick = (dt) => {
        t += dt;
        if (!tapped && (this.skip || t > 9)) tapped = true;
        if (tapped) {
          if (walk === 0) {
            if (!exiting && fare && suica.balance < fare) { suica.balance += 3000; this.ui.toast('Charged ¥3,000 at the machine first'); }
            if (!exiting && fare) suica.balance -= fare;
            sfx.gate(); this.ui.suicaFlash(suica.balance); hint.remove();
          }
          walk += dt;
          gate.userData.flap.position.x = 0.42 + Math.min(1, walk * 4) * 0.45;
          k.cam.position.z = 1.8 - Math.min(1, walk / 1.3) * 5.5;
          k.cam.lookAt(0, 1.0, k.cam.position.z - 5);
          if (walk > 1.4) res();
        }
      };
    });
    this.dispose();
  }

  async transfer(prev, next) {
    const L = lineInfo(next.line);
    const k = stairsScene(false, `乗換 Transfer → ${L.ja} ${L.name}`);
    k.scene.children.filter((o) => o.isMesh && o.geometry.type === 'BoxGeometry' && o.position.y < 0).forEach((o) => { o.position.y = -0.1; });
    this.show(k);
    this.ui.toast(`Transfer at ${prev.to.name}: ${L.name}`);
    let t = 0;
    await new Promise((res) => { k.tick = (dt) => { t += dt; k.cam.position.z = 1.5 - t * 3.2; k.cam.lookAt(0, 1.7, k.cam.position.z - 5); if (Math.floor(t * 4) !== Math.floor((t - dt) * 4)) sfx.step(); if (t > 1.8 || this.skip) res(); }; });
    this.dispose();
  }

  async platform(ride, clock) {
    const k = platformScene(ride); this.show(k);
    const L = k.L;
    this.ui.departureBoard(ride, L, clock);
    sfx.melody();
    let t = 0, arrived = false, doorsOpen = 0;
    const tr = k.train;
    await new Promise((res) => {
      k.tick = (dt) => {
        t += dt;
        // train glides in, slowing down
        const p = Math.min(1, t / 3.2); const ease = 1 - (1 - p) ** 3;
        tr.position.x = -120 + ease * 108;
        if (p >= 1 && !arrived) { arrived = true; sfx.door(); }
        if (arrived) { doorsOpen += dt; if (doorsOpen > 1.2) { k.cam.position.z = THREE.MathUtils.lerp(2.8, -4.5, Math.min(1, (doorsOpen - 1.2) / 1.1)); k.cam.lookAt(0, 1.6, -8); } }
        k.crowd.forEach((c) => animateChibi(c, dt, arrived ? 0.8 : 0));
        if ((arrived && doorsOpen > 2.4) || this.skip) res();
      };
    });
    this.ui.clearTransit();
    this.dispose();
  }

  async ride(ride, startClock) {
    const L = lineInfo(ride.line);
    const kind = L.kind;
    const view = L.view ?? (kind === 'subway' ? 'tunnel'
      : kind === 'shinkansen' ? 'fuji' : kind === 'romancecar' ? 'country' : kind === 'bus' || kind === 'cable' ? 'mountain'
      : kind === 'ropeway' ? 'valley' : kind === 'boat' ? 'lake' : 'city');
    const total = kind === 'flight' ? 9 : Math.min(20, Math.max(5, (ride.minutes ?? 10) * 0.45));
    let fujiState = { visible: false, pos: 0.5, shot: false };
    const opts = { fujiVisible: () => fujiState.visible, fujiPos: () => fujiState.pos, torii: kind === 'boat', fuji: true };
    if (view === 'fuji' && !ride.fuji) opts.fujiVisible = () => false;
    const k = interiorScene(ride, view, opts); this.show(k);
    rumbleStart(kind === 'shinkansen' ? 'shinkansen' : kind === 'boat' ? 'boat' : kind === 'ropeway' || kind === 'cable' ? 'ropeway' : RAIL.has(kind) ? 'train' : 'bus');
    if (kind === 'boat') sfx.ship();
    if (kind === 'taxi') { sfx.door(); this.ui.toast('The taxi door opens by itself. Don\'t touch it!'); }
    this.ui.rideLCD(ride, L, startClock);
    let t = 0;
    const isFujiRide = kind === 'shinkansen' && ride.fuji;
    const fujiBtn = isFujiRide ? this.ui.fujiButton(() => {
      if (fujiState.visible && Math.abs(fujiState.pos - 0.5) < 0.22) { fujiState.shot = true; sfx.shutter(); this.state.flags.fujiPhoto = true; this.ui.toast('Got it! Mt. Fuji from seat E 🗻'); this.ui.flash(); }
      else { sfx.shutter(); this.ui.toast(fujiState.visible ? 'Too early or too late, Fuji is off-centre' : 'Just a field. Keep watching the E side'); }
    }) : null;
    await new Promise((res) => {
      k.tick = (dt, time) => {
        t += dt;
        const p = Math.min(1, t / total);
        const speed = kind === 'shinkansen' ? 7 : kind === 'ropeway' ? 0.8 : kind === 'boat' ? 1.2 : kind === 'taxi' ? 3 : 4;
        const accel = Math.min(1, t / 1.2) * Math.min(1, (total - t) / 1.2 + 0.15);
        k.win.update(dt, speed * accel, time);
        if (isFujiRide) { // Fuji appears between 25% and 65% of the trip
          fujiState.visible = p > 0.25 && p < 0.65; fujiState.pos = 1 - (p - 0.25) / 0.4;
        }
        k.crew.forEach((c) => animateChibi(c, dt * 0.2, 0));
        k.cam.position.y += Math.sin(time * 18) * 0.0012 * (kind === 'bus' ? 3 : 1);
        this.ui.rideProgress(p, Math.round(startClock + (ride.minutes ?? 10) * p));
        if (p >= 1 || this.skip) res();
      };
    });
    fujiBtn?.remove();
    rumbleStop();
    sfx.chime();
    this.ui.clearTransit();
    this.dispose();
  }

  async arrivePlatform(ride) {
    const k = platformScene(ride, true); this.show(k);
    k.train.position.x = -12;
    let t = 0;
    await new Promise((res) => { k.tick = (dt) => { t += dt; k.cam.position.z = -4.5 + Math.min(1, t / 1.0) * 6.5; k.cam.lookAt(-2, 2.4, 4); if (t > 2.0 || this.skip) res(); }; });
    this.dispose();
  }
}

export const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
void wait;
