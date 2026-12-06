import './style.css';
import * as THREE from 'three';
import { DAYS, STAYS, LINES, BOOKINGS, ASSUMED, DOC_FLAGS, FUJI, dayStartOf } from './data/trip.js';
import { regionOf, toLocal, bearing, haversine, REGIONS } from './lib/geo.js';
import { Sky, Ink, shared } from './engine/look.js';
import { World } from './engine/world.js';
import { makeChibi, animateChibi, CREW_LOOKS, setKimono } from './engine/characters.js';
import { Landmarks } from './engine/landmarks.js';
import { UI, esc, fmtTime, yen, ICON } from './ui/ui.js';
import { Transit, toMin } from './game/transit.js';
import { load, save, reset } from './game/state.js';
import { MINIGAMES } from './game/minigames.js';
import { stampSVG } from './ui/stamps.js';
import { unlock, sfx, setSound, soundOn, ambience } from './audio.js';
import { Online } from './game/online.js';
import { GMAPS_EMBED_KEY } from './config.js';
import { Photoreal, CUT } from './engine/photoreal.js';
const gkey = () => S.gkey || GMAPS_EMBED_KEY;
import { DOC, docRowsFor } from './data/doc.js';
const md = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

// ------------------------------------------------------------------ boot UI
const bootBar = document.querySelector('.boot-bar i'), bootMsg = document.querySelector('.boot-msg');
const bootStep = (p, m) => { bootBar.style.width = `${p}%`; if (m) bootMsg.textContent = m; };
bootStep(10, 'Folding 8 winter coats…');

// ------------------------------------------------------------------ renderer
const canvas = document.getElementById('gl');
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false }); }
catch (e) { bootStep(100, '3D graphics are turned off in this browser. Open the link in Safari or Chrome on your phone.'); throw e; }
renderer.outputColorSpace = THREE.SRGBColorSpace;
const lowEnd = (navigator.hardwareConcurrency ?? 4) <= 4 || /Android [5-8]/.test(navigator.userAgent);
let pixelRatio = Math.min(window.devicePixelRatio || 1, lowEnd ? 1.25 : 1.75);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 3000);
const sky = new Sky(scene);
const ink = new Ink(renderer);
const world = new World(scene);
const ui = new UI(document.getElementById('ui'));
let S = load();
const transit = new Transit(renderer, ui, S);
const landmarks = new Landmarks(scene);
const online = new Online(scene);
// the real city (Google Photorealistic 3D Tiles); ?boxes or the menu switch falls back to the drawn city
const mobile = /iPhone|iPad|Android/.test(navigator.userAgent) || Math.min(innerWidth, innerHeight) < 600;
const wantReal = () => !/[?&]boxes\b/.test(location.search) && S.real !== false;
let real = null;
try { if (wantReal()) real = new Photoreal(scene, renderer, camera, GMAPS_EMBED_KEY, { mobile }); } catch (e) { console.warn('photoreal', e); }
const attrib = document.createElement('div'); attrib.className = 'g-attrib'; document.getElementById('ui').append(attrib);
let realOn = false, attribAt = 0, realDelta = null, realGroundAt = 0, streetCheckAt = 0;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(pixelRatio); renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  ink.setSize(w, h, pixelRatio); transit.resize(w, h);
}
window.addEventListener('resize', resize); resize();

// ------------------------------------------------------------------ the crew
let player = makeChibi(CREW_LOOKS[S.look ?? 0], { bag: true }); scene.add(player);
function setLook(i) { S.look = i; const p = makeChibi(CREW_LOOKS[i], { bag: true }); p.position.copy(player.position); scene.remove(player); player = p; scene.add(p); if (S.kimono) setKimono(player, S.kimono); buildCrew(); save(S); }
let crew = [];
function buildCrew() {
  crew.forEach((c) => scene.remove(c));
  crew = CREW_LOOKS.filter((_, i) => i !== (S.look ?? 0)).map((l, k) => { const c = makeChibi(l, { bag: k % 2 === 0 }); c.position.copy(pos); scene.add(c); return c; });
}
const trail = []; // breadcrumbs for followers
let crewVisible = 7;

// ambient pedestrians
// Tokyo in December dresses in black, navy, grey and camel, so the crew's bright coats stand out
const LOCAL_COATS = [0x1d1d22, 0x23283a, 0x3a3a40, 0x5b5f66, 0x8a7458, 0xb8a58a, 0x2e3b2e, 0x6b2a2a, 0xd9d4c8];
const npcs = Array.from({ length: 28 }, (_, k) => {
  const r = (n) => (Math.sin(k * 91.7 + n * 13.1) * 0.5 + 0.5);
  const look = { coat: LOCAL_COATS[k % LOCAL_COATS.length], pants: [0x1d1d22, 0x2b2f3a, 0x4a4a50][k % 3], hair: [0x15100e, 0x2a1e1a, 0x4a3226, 0x8a8a8a][Math.floor(r(1) * 4)],
    hat: r(2) < 0.25 ? 'beanie' : null, hatCol: 0x2a2a30, scarf: [0x8a1f2a, 0xd9d4c8, 0x3a4a6a, 0x9a7a4a][Math.floor(r(3) * 4)] };
  const c = makeChibi(look, { scale: 0.88 + r(4) * 0.12, bag: r(5) < 0.3 }); c.visible = false; c.userData.dir = Math.random() * 6.28; c.userData.base = c.scale.x; c.userData.speed = 1.1 + r(6) * 0.6; scene.add(c); return c;
});

// ------------------------------------------------------------------ camera rig + input
const rig = { yaw: Math.PI * 0.85, pitch: 0.62, dist: 14, fp: false, target: new THREE.Vector3() };
const input = { x: 0, y: 0, run: false, keys: new Set(), auto: false };
const pos = new THREE.Vector3(); // player position (world)
let heading = 0;
buildCrew();

window.addEventListener('keydown', (e) => { if (e.target.closest?.('input,textarea')) return; input.keys.add(e.key.toLowerCase()); if (e.key === 'Shift') input.run = true; });
window.addEventListener('keyup', (e) => { input.keys.delete(e.key.toLowerCase()); if (e.key === 'Shift') input.run = false; });
const pointers = new Map(); let pinch0 = 0;
canvas.addEventListener('pointerdown', (e) => { unlock(); canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); } });
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId); if (!p) return;
  if (pointers.size === 1) {
    rig.yaw -= (e.clientX - p.x) * 0.006;
    rig.pitch = THREE.MathUtils.clamp(rig.pitch + (e.clientY - p.y) * 0.004, rig.fp ? -0.9 : 0.12, rig.fp ? 1.1 : 1.35);
  } else if (pointers.size === 2) {
    p.x = e.clientX; p.y = e.clientY;
    const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch0) rig.dist = THREE.MathUtils.clamp(rig.dist * (pinch0 / d), 5, 320); pinch0 = d; return;
  }
  p.x = e.clientX; p.y = e.clientY;
});
const endPtr = (e) => { pointers.delete(e.pointerId); pinch0 = 0; };
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => { rig.dist = THREE.MathUtils.clamp(rig.dist * (1 + Math.sign(e.deltaY) * 0.1), 5, 320); }, { passive: true });

function bindStick(h) {
  const stick = h.querySelector('.stick'), knob = stick.querySelector('i'); let id = null, cx = 0, cy = 0;
  stick.addEventListener('pointerdown', (e) => { unlock(); id = e.pointerId; stick.setPointerCapture(id); const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; move(e); e.stopPropagation(); });
  const move = (e) => { if (e.pointerId !== id) return; let dx = e.clientX - cx, dy = e.clientY - cy; const L = Math.hypot(dx, dy), M = 46; if (L > M) { dx *= M / L; dy *= M / L; } knob.style.transform = `translate(${dx}px,${dy}px)`; input.x = dx / M; input.y = dy / M; if (L > 8) input.auto = false; };
  stick.addEventListener('pointermove', move);
  const up = (e) => { if (e.pointerId !== id) return; id = null; knob.style.transform = ''; input.x = input.y = 0; };
  stick.addEventListener('pointerup', up); stick.addEventListener('pointercancel', up);
}

// ------------------------------------------------------------------ route + markers
const route = { pts: null, group: new THREE.Group(), end: null, resolve: null, metres: 0, label: '' };
scene.add(route.group);
const dotGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.12, 10);
const dotMat = new THREE.MeshBasicMaterial({ color: 0xffc83d });
const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending });
const beacon = new THREE.Group();
{
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 120, 16, 1, true), beamMat); beam.position.y = 60; beacon.add(beam);
  const lantern = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.4, 16, 12), new THREE.MeshBasicMaterial({ color: 0xe8323c })); body.scale.y = 1.25; lantern.add(body);
  for (const y of [-1.85, 1.85]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.35, 12), new THREE.MeshBasicMaterial({ color: 0x15121a })); cap.position.y = y; lantern.add(cap); }
  lantern.position.y = 9; beacon.add(lantern); beacon.userData.lantern = lantern;
  const sc = document.createElement('canvas'); sc.width = 512; sc.height = 160;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.8), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, side: THREE.DoubleSide, depthTest: false }));
  sign.position.y = 14; sign.renderOrder = 10; beacon.add(sign); beacon.userData.sign = { mesh: sign, canvas: sc };
  scene.add(beacon); beacon.visible = false;
}
function setRoute(pts, end, label) {
  route.group.clear();
  route.pts = pts; route.end = end; route.label = label;
  route.metres = 0;
  for (let i = 1; i < pts.length; i++) route.metres += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  // dots every 3 m
  const spots = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]; const L = Math.hypot(b.x - a.x, b.z - a.z);
    for (let s = 0; s < L; s += 3) spots.push([a.x + ((b.x - a.x) * s) / L, a.z + ((b.z - a.z) * s) / L]);
  }
  const im = new THREE.InstancedMesh(dotGeo, dotMat, Math.max(1, spots.length));
  im.count = spots.length; im.userData.spots = spots; im.frustumCulled = false;
  route.group.add(im); route.dots = im;
  beacon.visible = !!end; if (end) beacon.position.set(end.x, world.groundAt(end.x, end.z), end.z);
  const { canvas: c, mesh } = beacon.userData.sign; const x = c.getContext('2d');
  x.clearRect(0, 0, 512, 160); x.fillStyle = '#e8323c'; x.strokeStyle = '#15121a'; x.lineWidth = 10;
  x.beginPath(); x.roundRect(8, 8, 496, 144, 28); x.fill(); x.stroke();
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 58px "Zen Maru Gothic", "Hiragino Sans", sans-serif';
  x.fillText((route.signText ?? label ?? '').slice(0, 12), 256, 82, 470);
  mesh.material.map.needsUpdate = true;
}
function clearRoute() { route.group.clear(); route.pts = null; route.end = null; beacon.visible = false; route.dots = null; ui.setCompass(null); }
const Mtmp = new THREE.Matrix4();
function updateRoute(t) {
  if (!route.dots) return;
  const sp = route.dots.userData.spots;
  // only dots ahead of the player, near the camera
  let best = 0, bd = Infinity;
  for (let i = 0; i < sp.length; i++) { const d = (sp[i][0] - pos.x) ** 2 + (sp[i][1] - pos.z) ** 2; if (d < bd) { bd = d; best = i; } }
  let n = 0;
  for (let i = best; i < sp.length && n < 220; i++, n++) {
    const s = 0.6 + 0.4 * Math.max(0, Math.sin(t * 5 - i * 0.6));
    Mtmp.makeScale(s, 1, s).setPosition(sp[i][0], world.groundAt(sp[i][0], sp[i][1]) + 0.25, sp[i][1]);
    route.dots.setMatrixAt(n, Mtmp);
  }
  route.dots.count = n; route.dots.instanceMatrix.needsUpdate = true;
  route.nextIdx = best;
}

// ------------------------------------------------------------------ positions
const dayOf = () => DAYS[S.dayIdx];
const stopsOf = (d = dayOf()) => d.stops.filter((s) => !s.who || s.who === S.team);
function localOf(pt, id) {
  const reg = regionOf(pt.lat, pt.lng);
  const snap = id && world.index?.snaps?.[id];
  const [x, n] = snap ? [snap.x, snap.n] : toLocal(reg, pt.lat, pt.lng);
  return { reg, x, z: -n };
}
function legPts(key, fallbackA, fallbackB) {
  const L = world.index?.legs?.[key];
  if (L) { const out = []; for (let i = 0; i < L.p.length; i += 2) out.push({ x: L.p[i], z: -L.p[i + 1] }); return { pts: out, leg: L }; }
  return { pts: [fallbackA, fallbackB], leg: null };
}

let current = { reg: null };
async function teleport(reg, x, z, face) {
  world.setRegion(reg); landmarks.setRegion(reg, world);
  current.reg = reg;
  pos.set(x, 0, z);
  bootStep(95);
  await world.ready(x, z, 12000);
  if (world.blocked(x, z)) { // landed inside a building footprint: step out to the nearest open ground
    outer: for (let r = 2; r < 60; r += 2) for (let a = 0; a < 16; a++) { const nx = x + Math.cos(a * 0.3927) * r, nz = z + Math.sin(a * 0.3927) * r; if (!world.blocked(nx, nz)) { x = nx; z = nz; pos.set(x, 0, z); break outer; } }
  }
  pos.y = world.groundAt(x, z);
  if (face != null) heading = face;
  trail.length = 0;
  crew.forEach((c, k) => { c.position.set(x - Math.sin(heading) * (k + 1) * 1.2, pos.y, z - Math.cos(heading) * (k + 1) * 1.2); });
  player.position.copy(pos);
  rig.target.copy(pos);
  streetCheckAt = performance.now() / 1000 + 2.5; // on the real city, step out of any building the pin sits in
  ambience(reg === 'hakone' ? 'mountain' : reg === 'kyoto' || reg === 'nara' ? 'kyoto' : 'city');
}

// ------------------------------------------------------------------ main loop
let last = performance.now(), elapsed = 0, stepAcc = 0;
// keep it smooth on phones: nudge the render resolution down when frames get slow, back up when there's room
const perf = { acc: 0, n: 0, maxPR: Math.min(window.devicePixelRatio || 1, 2), minPR: 0.75 };
function adaptResolution(dt) {
  perf.acc += dt; perf.n++;
  if (perf.acc < 2) return;
  const fps = perf.n / perf.acc; perf.acc = 0; perf.n = 0;
  if (fps < 38 && pixelRatio > perf.minPR) { pixelRatio = Math.max(perf.minPR, pixelRatio - 0.25); resize(); }
  else if (fps > 57 && pixelRatio < perf.maxPR && !lowEnd) { pixelRatio = Math.min(perf.maxPR, pixelRatio + 0.125); resize(); }
}
const tmpV = new THREE.Vector3();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now; elapsed += dt;
  shared.time.value = elapsed;
  if (!document.hidden) adaptResolution(dt);
  if (transit.frame(dt, elapsed)) return;
  // movement
  let mx = input.x, mz = input.y;
  const k = input.keys;
  if (k.has('w') || k.has('arrowup')) mz -= 1; if (k.has('s') || k.has('arrowdown')) mz += 1;
  if (k.has('a') || k.has('arrowleft')) mx -= 1; if (k.has('d') || k.has('arrowright')) mx += 1;
  if (mx || mz) input.auto = false;
  let vx = 0, vz = 0;
  const running = input.run || Math.hypot(mx, mz) > 0.95;
  const speed = (running ? 13 : 6.5) * (rig.fp ? 0.7 : 1);
  if (input.auto && route.pts && route.dots) {
    const sp = route.dots.userData.spots; const i = Math.min(sp.length - 1, (route.nextIdx ?? 0) + 3);
    const tx = (sp[i]?.[0] ?? route.end.x) - pos.x, tz = (sp[i]?.[1] ?? route.end.z) - pos.z; const L = Math.hypot(tx, tz) || 1;
    vx = (tx / L) * 11; vz = (tz / L) * 11;
  } else if (mx || mz) {
    const L = Math.min(1, Math.hypot(mx, mz));
    const ang = Math.atan2(-mx, -mz) + rig.yaw + Math.PI; // screen-right is -sin side of the view direction
    vx = Math.sin(ang) * speed * L; vz = Math.cos(ang) * speed * L;
  }
  const moving = Math.hypot(vx, vz) > 0.1 && !ui._sheet;
  if (moving) {
    const nx = pos.x + vx * dt, nz = pos.z + vz * dt;
    const auto = input.auto;
    if (auto || deck || !world.blocked(nx, nz)) { pos.x = nx; pos.z = nz; }
    else if (!world.blocked(nx, pos.z)) pos.x = nx;
    else if (!world.blocked(pos.x, nz)) pos.z = nz;
    const want = Math.atan2(vx, vz);
    let dh = want - heading; while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
    heading += dh * Math.min(1, dt * 12);
    const step = Math.hypot(vx, vz) * dt;
    S.metres += step; stepAcc += step; if (stepAcc > (running ? 2.6 : 1.8)) { stepAcc = 0; sfx.step(); S.steps += 2; }
    // real walking pace: 80 m per minute
    S.clock += step / 80;
  }
  if (deck) {
    const dx = pos.x - deck.cx, dz = pos.z - deck.cz, d = Math.hypot(dx, dz);
    if (d > 20.5) { pos.x = deck.cx + (dx / d) * 20.5; pos.z = deck.cz + (dz / d) * 20.5; }
    pos.y = deck.y;
  } else {
    // on the real city, stand on its actual ground (stairs, slopes, bridges); else on the drawn one
    let gy = world.groundAt(pos.x, pos.z);
    if (realOn && (moving || realDelta == null || elapsed - realGroundAt > 0.5)) {
      realGroundAt = elapsed;
      const ry = real.groundAt(pos.x, pos.z, pos.y);
      if (ry != null && Math.abs(ry - gy) < 40) realDelta = ry - gy;
    }
    if (realOn && realDelta != null) gy += realDelta;
    pos.y = THREE.MathUtils.lerp(pos.y, gy, Math.min(1, dt * 12));
  }
  player.position.copy(pos); player.rotation.y = heading; player.visible = !rig.fp;
  animateChibi(player, dt, moving ? Math.hypot(vx, vz) / 4 : 0);
  // followers
  if (!trail.length || Math.hypot(trail[0].x - pos.x, trail[0].z - pos.z) > 0.4) { trail.unshift(pos.clone()); if (trail.length > 120) trail.pop(); }
  crew.forEach((c, i) => {
    c.visible = i < crewVisible;
    const tgt = trail[Math.min(trail.length - 1, (i + 1) * 3 + (i > 3 ? 2 : 0))] ?? pos;
    const side = ((i % 2) * 2 - 1) * 0.6;
    tmpV.set(tgt.x + Math.cos(heading) * side, tgt.y, tgt.z - Math.sin(heading) * side);
    const d = c.position.distanceTo(tmpV);
    if (d > 60) c.position.copy(tmpV);
    c.position.lerp(tmpV, Math.min(1, dt * 4));
    c.position.y = deck ? deck.y : world.groundAt(c.position.x, c.position.z) + (realOn && realDelta != null ? realDelta : 0);
    if (d > 0.05) c.rotation.y = Math.atan2(tmpV.x - c.position.x, tmpV.z - c.position.z);
    animateChibi(c, dt, Math.min(3, d * 2));
  });
  // ambient pedestrians around the player
  const crowd = realOn ? npcs.length : 14, lift = realOn && realDelta != null ? realDelta : 0;
  npcs.forEach((n, i) => {
    const u = n.userData;
    if (i >= crowd) { n.visible = false; return; }
    if (realOn) n.scale.setScalar(u.base * 2); else n.scale.setScalar(u.base);
    if (!n.visible || n.position.distanceTo(pos) > 120) {
      const a = Math.random() * 6.28, r = 40 + Math.random() * 60;
      const x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r;
      if (!world.blocked(x, z) && world.tileAt(x, z)) { n.position.set(x, world.groundAt(x, z) + lift, z); n.visible = !transit.active; u.dir = Math.random() * 6.28; }
      return;
    }
    const nx = n.position.x + Math.sin(u.dir) * u.speed * dt, nz = n.position.z + Math.cos(u.dir) * u.speed * dt;
    if (world.blocked(nx, nz) || Math.random() < dt * 0.08) u.dir += Math.PI * (0.5 + Math.random());
    else { n.position.x = nx; n.position.z = nz; }
    n.position.y = world.groundAt(n.position.x, n.position.z) + lift; n.rotation.y = u.dir; animateChibi(n, dt, 0.5);
    void i;
  });
  // camera
  rig.target.lerp(tmpV.set(pos.x, pos.y + 1.4, pos.z), Math.min(1, dt * 8));
  if (rig.fp) {
    camera.position.set(pos.x, pos.y + 1.55, pos.z);
    camera.lookAt(pos.x + Math.sin(rig.yaw + Math.PI) * Math.cos(rig.pitch - 0.62), pos.y + 1.55 + Math.sin(-(rig.pitch - 0.62)), pos.z + Math.cos(rig.yaw + Math.PI) * Math.cos(rig.pitch - 0.62));
  } else {
    // keep the camera out of buildings: pull it in toward the player when a wall is in the way
    let d = rig.dist;
    if (realOn && !deck) {
      // the real city is one big mesh: cast from the player to where the camera wants to be
      // blocked (a slope, a wall)? swing the camera up before pulling it in
      let dd = rig.realDD ?? d, lift = rig.realLift ?? 0;
      if (elapsed - (rig.realAt ?? 0) > 0.1) for (const up of [0, 0.2, 0.4, 0.6, 0.9]) { // ~10 checks a second is plenty
        rig.realAt = elapsed;
        const pt = Math.min(1.4, rig.pitch + up);
        const want = tmpV.set(rig.target.x + Math.sin(rig.yaw) * Math.cos(pt) * d, rig.target.y + Math.sin(pt) * d, rig.target.z + Math.cos(rig.yaw) * Math.cos(pt) * d);
        const h = real.hitDistance(rig.target, want);
        if (h == null) { lift = up; dd = d; break; }
        if (up === 0.9) { lift = 0.45; dd = d; } // boxed in: keep the view and cut a tunnel through
      }
      rig.realDD = dd; rig.realLift = lift; rig.realBoxed = lift === 0.45 && dd === d;
      rig.lift = rig.lift == null ? lift : rig.lift + (lift - rig.lift) * Math.min(1, dt * 4);
      rig.camD = rig.camD == null ? dd : rig.camD + (dd - rig.camD) * Math.min(1, dt * (dd < rig.camD ? 14 : 3));
      d = rig.camD;
    } else if (!deck && d < 60) {
      const sx = Math.sin(rig.yaw), sz = Math.cos(rig.yaw), hor = Math.cos(rig.pitch);
      let free = false; // ignore walls we're already standing in (pins inside shops)
      for (let s = 0.8; s < d * hor; s += 0.8) { const b = world.blocked(rig.target.x + sx * s, rig.target.z + sz * s); if (!b) free = true; else if (free) { d = Math.max(1.6, (s - 0.9) / hor); break; } }
      rig.camD = rig.camD == null ? d : rig.camD + (d - rig.camD) * Math.min(1, dt * (d < rig.camD ? 14 : 3));
      d = rig.camD;
    }
    // when squeezed by a wall, swing the camera up so we look down into the street instead
    const squeeze = deck || realOn ? 0 : THREE.MathUtils.clamp(1 - d / rig.dist, 0, 1);
    const pitch = realOn ? Math.min(1.4, rig.pitch + (rig.lift ?? 0)) : Math.min(1.3, rig.pitch + squeeze * 0.75);
    if (squeeze > 0.2) d = Math.max(d, 4 * squeeze);
    camera.position.set(rig.target.x + Math.sin(rig.yaw) * Math.cos(pitch) * d, rig.target.y + Math.sin(pitch) * d, rig.target.z + Math.cos(rig.yaw) * Math.cos(pitch) * d);
    const gy = deck ? deck.y + 1 : world.groundAt(camera.position.x, camera.position.z) + 1 + (realOn && realDelta != null ? realDelta : 0);
    if (camera.position.y < gy) camera.position.y = gy;
    camera.lookAt(rig.target);
  }
  // world
  world.radius = deck ? 1100 : rig.dist > 120 ? 900 : 620;
  world.update(pos.x, pos.z);
  world.animate(dt, camera.position);
  landmarks.animate(dt, elapsed);
  landmarks.placeFuji(camera.position, current.reg, world.groundAt(camera.position.x, camera.position.z));
  online.update(dt, current.reg, S.dayIdx);
  sky.set(S.clock / 60, dayOf());
  sky.follow(camera.position);
  // billboards face the camera (y axis only)
  for (const t of world.tiles.values()) {
    if (!t.bb) { t.bb = []; t.group.traverse((o) => { if (o.userData.billboard) t.bb.push(o); }); }
    for (const o of t.bb) { const wp = o.getWorldPosition(tmpV); if (Math.abs(wp.x - camera.position.x) + Math.abs(wp.z - camera.position.z) < 300) o.rotation.y = Math.atan2(camera.position.x - wp.x, camera.position.z - wp.z); }
  }
  // route + beacon + compass
  if (route.pts) {
    updateRoute(elapsed);
    beacon.userData.lantern.rotation.y += dt; beacon.userData.sign.mesh.lookAt(camera.position.x, beacon.position.y + 14, camera.position.z); beacon.userData.lantern.position.y = 9 + Math.sin(elapsed * 2) * 0.6;
    const dEnd = Math.hypot(route.end.x - pos.x, route.end.z - pos.z);
    const sp = route.dots?.userData.spots; const ahead = sp?.[Math.min(sp.length - 1, (route.nextIdx ?? 0) + 6)];
    const tx = (ahead?.[0] ?? route.end.x) - pos.x, tz = (ahead?.[1] ?? route.end.z) - pos.z;
    const camYaw = Math.atan2(camera.position.x - pos.x, camera.position.z - pos.z);
    const deg = ((Math.atan2(tx, tz) - camYaw + Math.PI) * 180) / Math.PI;
    const remain = dEnd < 1 ? 0 : remainingRoute();
    ui.setCompass(-deg, `${remain < 1000 ? `${Math.round(remain)} m` : `${(remain / 1000).toFixed(1)} km`} · ${Math.max(1, Math.round(remain / 80))} min · ${route.label}`);
    if (dEnd < 16 && route.resolve) { const r = route.resolve; route.resolve = null; input.auto = false; r(); }
  }
  // labels
  updateLabels();
  // HUD
  ui.setClock(`${dayOf().dow.toUpperCase()} 12/${dayOf().date.slice(8)}`, S.clock);
  // real city: stream, line up, and swap out the drawn city once it's there
  if (real) {
    const sunset = dayOf().sunset ? toMin(dayOf().sunset) / 60 : 16.5;
    const dusk = THREE.MathUtils.clamp(1 - Math.abs(S.clock / 60 - sunset) / 1.3, 0, 1);
    const v0 = real.version;
    real.update(dt, current.reg, pos.x, pos.z, deck ? pos.y : world.groundAt(pos.x, pos.z), shared.night.value, dusk, performance.now(), world.base);
    if (real.version !== v0) { realDelta = null; realGroundAt = 0; }
  }
  const pr = !!real?.active;
  if (pr !== realOn) {
    realOn = pr;
    landmarks.group.visible = !pr;
    camera.far = pr ? 40000 : 3000; camera.near = pr ? 0.5 : 0.3; camera.updateProjectionMatrix();
    sky.dome.material.depthTest = !pr;
    attrib.style.display = pr ? '' : 'none';
    if (!pr) { scene.fog.near = 250; scene.fog.far = 1500; }
    else if (!rig.fp && rig.dist < 40) { rig.dist = 32; rig.pitch = 0.8; } // the real city reads best from a little above the street
    realDelta = null;
  }
  if (pr && streetCheckAt && performance.now() / 1000 > streetCheckAt && !deck && real.tiles.visibleTiles.size > 6) {
    streetCheckAt = 0;
    const st = real.findStreet(pos.x, pos.z);
    if (st) { pos.x = st.x; pos.z = st.z; realDelta = null; realGroundAt = 0; trail.length = 0; crew.forEach((c) => c.position.set(st.x, c.position.y, st.z)); rig.target.set(st.x, pos.y + 1.4, st.z); }
  }
  // on the real city keep only the game's own touches: shop signs, station exits, vending machines,
  // fairy lights; lifted by the local height difference so they sit on the real street
  world.root.position.y = route.group.position.y = pr && realDelta != null ? realDelta : 0;
  for (const t of world.tiles.values()) if (t.realMode !== pr) { t.realMode = pr; t.group.userData.real = pr; for (const o of t.group.children) o.visible = !pr || !!o.userData.overlay; }
  { const sc = pr ? 2 : 1; if (player.scale.x !== sc) for (const c of [player, ...crew]) c.scale.setScalar(sc); }
  if (pr) {
    CUT.player.value.set(pos.x, pos.y + 1.5, pos.z); CUT.cam.value.copy(camera.position);
    CUT.on.value += ((rig.realBoxed && !rig.fp ? 1 : 0) - CUT.on.value) * Math.min(1, dt * 6);
    landmarks.fuji.visible = false;
    scene.fog.near = 1800; scene.fog.far = 16000;
    if (elapsed - attribAt > 1.5) { attribAt = elapsed; attrib.innerHTML = `<b>Google</b> ${esc(real.attributions())}`; }
    shared.player.value.copy(pos); shared.cut.value = 0;
    renderer.setRenderTarget(null); renderer.render(scene, camera);
  } else {
    shared.player.value.copy(pos); shared.cut.value = deck || rig.dist > 60 ? 0 : 1;
    ink.mat.uniforms.tilt.value = THREE.MathUtils.clamp((rig.dist - 60) / 120, 0, 1) * (rig.fp ? 0 : 1);
    ink.render(scene, camera);
  }
}
function remainingRoute() {
  const sp = route.dots?.userData.spots; if (!sp?.length) return Math.hypot(route.end.x - pos.x, route.end.z - pos.z);
  return Math.max(0, (sp.length - (route.nextIdx ?? 0)) * 3);
}

// ------------------------------------------------------------------ labels over the world
let labelEls = [];
let myEmote = null;
const getMe = () => ({ x: +pos.x.toFixed(2), y: +pos.y.toFixed(2), z: +pos.z.toFixed(2), h: +heading.toFixed(2), reg: current.reg, day: S.dayIdx, name: S.names[0], look: S.look ?? 0, emote: myEmote?.e ?? null, et: myEmote?.t ?? 0 });
function updateLabels() {
  const box = ui.h?.querySelector('.names'); if (!box) return;
  const items = [];
  if (route.end && route.endLabel) items.push({ p: new THREE.Vector3(route.end.x, world.groundAt(route.end.x, route.end.z) + 14, route.end.z), html: route.endLabel, cls: 'stopflag' });
  for (const l of online.labels()) items.push({ p: l.pos.clone().setY(l.pos.y + 2.4), html: `${l.emote ? `<b style="font-size:16px">${esc(l.emote)}</b> ` : ''}${esc(l.name || 'Friend')}`, cls: 'nametag' });
  if (myEmote && Date.now() - myEmote.t < 4000) items.push({ p: pos.clone().setY(pos.y + 2.4), html: `<b style="font-size:16px">${esc(myEmote.e)}</b>`, cls: 'nametag' });
  while (labelEls.length < items.length) labelEls.push(ui.el('<div></div>', box));
  labelEls.forEach((e, i) => {
    const it = items[i]; if (!it) { e.style.display = 'none'; return; }
    const v = it.p.clone().project(camera);
    if (v.z > 1 || v.z < -1) { e.style.display = 'none'; return; }
    e.style.display = ''; e.className = it.cls;
    if (e._html !== it.html) { e.innerHTML = it.html; e._html = it.html; }
    const hw = (e.offsetWidth || 120) / 2 + 8;
    const x = THREE.MathUtils.clamp((v.x * 0.5 + 0.5) * innerWidth, hw, innerWidth - hw), y = THREE.MathUtils.clamp((-v.y * 0.5 + 0.5) * innerHeight, 190, innerHeight - 160);
    e.style.left = `${x}px`; e.style.top = `${y}px`;
  });
}

// ------------------------------------------------------------------ game flow
const minutesOf = (s) => toMin(s.t) + (s.nextDay ? 1440 : 0);
// Observation decks you can ride up to: height in metres above the street.
const DECKS = { 'd17-sky': { h: 229, name: 'Shibuya Sky roof' }, 'd16-sky-family': { h: 229, name: 'Shibuya Sky roof' }, 'd25-umedasky': { h: 173, name: 'Umeda Sky Kuchu Teien' }, 'd25-shinsekai': { h: 91, name: 'Tsutenkaku deck' } };
let deck = null;
function makeDeck(h) {
  const g = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 0.6, 40), new THREE.MeshToonMaterial({ color: 0x3a3550 }));
  floor.position.y = -0.3; g.add(floor);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(22, 22, 1.6, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
  glass.position.y = 0.8; g.add(glass);
  const rail = new THREE.Mesh(new THREE.TorusGeometry(22, 0.08, 6, 64), new THREE.MeshBasicMaterial({ color: 0xffffff })); rail.rotation.x = Math.PI / 2; rail.position.y = 1.6; g.add(rail);
  for (let i = 0; i < 24; i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 1.2), new THREE.MeshBasicMaterial({ color: 0xffe08a })); const a = (i / 24) * Math.PI * 2; l.position.set(Math.cos(a) * 21.3, 0.04, Math.sin(a) * 21.3); l.rotation.y = -a; g.add(l); }
  g.userData.h = h; return g;
}
async function goUp(stop) {
  const D = DECKS[stop.id]; if (!D) return;
  const base = world.groundAt(pos.x, pos.z);
  deck = { group: makeDeck(D.h), cx: pos.x, cz: pos.z, y: base + D.h, prev: { dist: rig.dist, pitch: rig.pitch } };
  deck.group.position.set(pos.x, deck.y, pos.z); scene.add(deck.group);
  await ui.fade(true);
  pos.y = deck.y; trail.length = 0; crew.forEach((c, i) => c.position.set(pos.x + Math.cos(i) * 3, deck.y, pos.z + Math.sin(i) * 3));
  rig.dist = 18; rig.pitch = 0.25; world.radius = 1100;
  await ui.fade(false);
  const fujiDir = landmarks.fujiBearing?.(current.reg, pos);
  ui.toast(`${D.name} · ${D.h} m up${fujiDir ? ' · Fuji is ' + fujiDir : ''}`, 4000);
}
async function goDown() {
  if (!deck) return;
  await ui.fade(true);
  scene.remove(deck.group); rig.dist = deck.prev.dist; rig.pitch = deck.prev.pitch; world.radius = 620;
  pos.y = world.groundAt(pos.x, pos.z); deck = null; trail.length = 0;
  await ui.fade(false);
}
function saveSoon() { save(S); }
function nextLabel() {
  const st = stopsOf()[S.stopIdx];
  if (!st) return;
  ui.setNext(st.name, `<b>${esc(st.t)}</b> · ${esc(st.ja ?? '')}`);
}

function dayStart(day) { return dayStartOf(day.date); }

let busy = false;
async function playDay(idx, fromStop = 0) {
  if (busy) return; busy = true;
  try {
    S.dayIdx = idx; S.stopIdx = fromStop; S.started = true; saveSoon();
    const day = dayOf();
    ui.closeSheet(); ui.hudVisible(false); clearRoute();
    if (fromStop === 0) {
      await ui.dayCard(day, idx, day.split ? day.stops : stopsOf(day));
      if (day.split) {
        S.team = await ui.say([`Today the group splits. <b>John</b> goes up Shibuya Sky with Sunhye's family; <b>the other 7</b> hit the flea market, Harajuku and Shibuya.`, 'Who do you want to play?'],
          { choices: [{ label: 'The other 7', value: 'crew', primary: true }, { label: 'John + family', value: 'john' }] });
        crewVisible = S.team === 'john' ? 3 : 6;
      } else crewVisible = 7;
    }
    const stops = stopsOf(day);
    const start = fromStop === 0 ? dayStart(day) : stops[fromStop - 1];
    const L = localOf(start, fromStop === 0 ? null : start.id);
    S.clock = fromStop === 0 ? Math.min(toMin(stops[0].t) - 30, (toMin(day.sunrise) + 120)) : minutesOf(stops[fromStop - 1]);
    if (idx === 0 && fromStop === 0) S.clock = toMin('14:40');
    if (day.date === '2026-12-28' && fromStop === 0) S.clock = toMin('06:45');
    if (day.date === '2026-12-18' && fromStop === 0) S.clock = toMin('09:00');
    await ui.fade(true);
    await teleport(L.reg, L.x, L.z);
    landmarks.setDay(day, S);
    ui.hudVisible(true); ui.setMoney(S.spent, S.suica.balance);
    document.getElementById('boot')?.classList.add('gone');
    await ui.fade(false);
    if (fromStop === 0) await intro(day);
    for (let i = fromStop; i < stops.length; i++) {
      S.stopIdx = i; saveSoon(); nextLabel();
      const ok = await goTo(stops[i], stops[i - 1] ?? null);
      if (ok === 'abort') return;
      await arrive(stops[i]);
    }
    await endOfDay(day, idx);
  } finally { busy = false; }
}

async function intro(day) {
  const flags = DOC_FLAGS.filter((f) => f.day === day.date);
  const lines = [];
  if (day.date === '2026-12-15') lines.push("Welcome to Japan! I'm <b>Pon</b>, your guide. I live in your itinerary, so everything I say comes straight from it.", "Drag to look around, use the stick (or WASD) to walk, and tap ▶ to auto-walk the real route.");
  else lines.push(`${day.dow}, Dec ${Number(day.date.slice(8))}: <b>${esc(day.title)}</b>.`);
  if (day.note) lines.push(esc(day.note));
  for (const f of flags) lines.push(`Heads-up from the doc: ${esc(f.text)}`);
  await ui.say(lines);
}

// Travel to a stop: walk, or walk to the station, ride, walk from the exit.
let walkSkip = null;
async function goTo(stop, prev) {
  const go = stop.go ?? { mode: 'walk' };
  const rides = go.rides ?? [];
  const dest = localOf(stop, stop.id);
  if (go.mode === 'here') { await walkTo([{ x: pos.x, z: pos.z }, { x: dest.x, z: dest.z }], dest, stop, 'Here', true); return; }
  if (!rides.length || go.mode === 'walk') {
    if (dest.reg !== current.reg) { await ui.fade(true); await teleport(dest.reg, dest.x + 30, dest.z + 30); await ui.fade(false); }
    const { pts } = legPts(`${stop.id}:walk`, { x: pos.x, z: pos.z }, { x: dest.x, z: dest.z });
    if (Math.hypot(pts[0].x - pos.x, pts[0].z - pos.z) > 40) pts.unshift({ x: pos.x, z: pos.z });
    await walkTo(pts, dest, stop, 'Walk');
    return;
  }
  const first = rides[0], lastR = rides[rides.length - 1];
  const special = ['flight', 'taxi'].includes(first.line);
  if (!special) {
    const fromSt = localOf(first.from);
    const acc = legPts(`${stop.id}:access`, { x: pos.x, z: pos.z }, { x: fromSt.x, z: fromSt.z });
    if (fromSt.reg !== current.reg) { await ui.fade(true); await teleport(fromSt.reg, fromSt.x + 20, fromSt.z + 20); await ui.fade(false); }
    const exit = acc.leg?.exit;
    const L = LINES[first.line];
    const label = first.line.match(/bus/) ? `Bus stop: ${first.from.name}` : exit?.ref ? `${first.from.name} exit ${exit.ref}` : `${first.from.name} station`;
    if (acc.pts.length && Math.hypot(acc.pts[0].x - pos.x, acc.pts[0].z - pos.z) > 40) acc.pts.unshift({ x: pos.x, z: pos.z });
    const end = acc.pts[acc.pts.length - 1];
    if (Math.hypot(end.x - pos.x, end.z - pos.z) > 12) await walkTo(acc.pts, end, stop, label, false, `<small>${esc(L?.ja ?? '')}</small>${esc(label)}`);
    if (go.depart) S.clock = Math.max(S.clock, toMin(go.depart));
  }
  // the ride
  ui.hudVisible(false); clearRoute();
  const fare = go.fare?.yen ?? 0;
  await ui.fade(true);
  npcs.forEach((n) => { n.visible = false; });
  const doneClock = await transit.play(rides, { fare, clock: S.clock, onClock: () => {} });
  S.clock = Math.max(S.clock, doneClock);
  if (lastR.arrive) S.clock = Math.max(S.clock, toMin(lastR.arrive));
  // arrive at the far side
  const egress = legPts(`${stop.id}:egress`, null, null);
  const toSt = special ? dest : localOf(lastR.to);
  let sx = toSt.x, sz = toSt.z;
  if (egress.leg) { sx = egress.pts[0].x; sz = egress.pts[0].z; }
  else if (special) { sx = dest.x + 12; sz = dest.z + 12; }
  const face = Math.atan2(dest.x - sx, dest.z - sz);
  await teleport(toSt.reg, sx, sz, face);
  ui.hudVisible(true);
  await ui.fade(false);
  if (!special && lastR.line !== 'taxi') {
    const ex = egress.leg?.exit;
    if (ex?.ref) ui.toast(`Out at exit ${ex.ref}${ex.name ? ` · ${ex.name}` : ''}`);
    const pts = egress.leg ? egress.pts : [{ x: sx, z: sz }, { x: dest.x, z: dest.z }];
    if (Math.hypot(dest.x - sx, dest.z - sz) > 18) await walkTo(pts, dest, stop, 'Walk');
  }
}

function walkTo(ptsLocal, dest, stop, how, instant = false, endLabel = null) {
  return new Promise((resolve) => {
    const pts = ptsLocal.map((p) => ({ x: p.x, z: p.z }));
    route.signText = endLabel ? (how.includes('exit') || how.includes('station') || how.includes('Bus') ? '🚉 ' + how.replace(/ station$/, '') : how) : (stop.ja ?? stop.name).split(' ')[0];
    setRoute(pts, { x: pts[pts.length - 1].x, z: pts[pts.length - 1].z }, how);
    route.endLabel = endLabel ?? `<small>${esc(stop.t)}</small>${esc(stop.name)}`;
    const meters = route.metres;
    nextLabel();
    ui.setNext(stop.name, `<b>${esc(stop.t)}</b> · ${how === 'Here' ? 'right here' : `${esc(how)} ${meters < 1000 ? Math.round(meters) + ' m' : (meters / 1000).toFixed(1) + ' km'} · ~${Math.max(1, Math.round(meters / 80))} min`}`);
    const finish = () => { ui.setActions([]); clearRoute(); resolve(); };
    if (instant || meters < 14) { finish(); return; }
    route.resolve = finish;
    const hop = async (mins, note) => {
      route.resolve = null; await ui.fade(true);
      S.clock += mins;
      const e = route.end; pos.set(e.x, 0, e.z); await world.ready(e.x, e.z, 8000); pos.y = world.groundAt(e.x, e.z); trail.length = 0;
      crew.forEach((c) => c.position.copy(pos));
      await ui.fade(false); finish();
      if (note) ui.toast(note);
    };
    const acts = [{ label: 'Skip walk ⏩', cls: 'alt', onClick: () => hop(remainingRoute() / 80) }];
    // a long road walk (Hakone villa, Pontocho, Okamoto): offer the cab the group would really take
    if (meters > 1500) {
      const drive = Math.max(4, Math.round(remainingRoute() / 350) + 3);
      acts.unshift({ label: `Taxi 🚕 ~${drive} min`, onClick: () => { sfx.coin?.(); hop(drive, `Two cabs for eight. About ${drive} min door to door, fare by meter.`); } });
    }
    ui.setActions(acts);
    walkSkip = finish;
  });
}

async function arrive(stop) {
  const due = minutesOf(stop);
  const late = S.clock - due;
  if (S.clock < due) S.clock = due;
  ui.setActions([]);
  if (stop.id === 'd23-return' && S.kimono) { S.kimono = null; setKimono(player, null); ui.toast('Kimonos returned. Back in your coat.'); }
  // stamp
  const firstTime = !S.stamps[stop.id];
  if (firstTime) {
    S.stamps[stop.id] = Date.now();
    sfx.stamp();
    const st = ui.el(`<div class="stamp-pop">${stampSVG(stop, dayOf())}</div>`);
    setTimeout(() => st.remove(), 1700);
  }
  if (firstTime && stop.cost && !S.paid[stop.id]) { S.paid[stop.id] = stop.cost.yen; S.spent += stop.cost.yen * (stop.cost.each === false ? 1 / 8 : 1); sfx.coin(); }
  ui.setMoney(S.spent, S.suica.balance);
  saveSoon();
  landmarks.arrived(stop, S, ui);
  const lines = [];
  lines.push(`<b>${esc(stop.t)}</b> · ${esc(stop.name)}${stop.ja ? ` <span style="color:#7a6f63">${esc(stop.ja)}</span>` : ''}`);
  if (late > 8 && stop.hard) lines.push(`You're about ${Math.round(late)} min behind the plan. This one is <b>strict</b>.`);
  for (const n of (stop.notes ?? []).slice(0, 3)) lines.push(esc(n));
  if (stop.confirm && !S.confirmed[stop.id]) lines.push(`<b>Confirm:</b> ${esc(stop.confirm)}`);
  if (stop.tDerived) lines.push('(The time here is my guess; the doc only gives a rough slot.)');
  const mg = MINIGAMES[stop.id];
  const choices = [{ label: 'Next stop →', value: 'next', primary: true }, { label: 'Details', value: 'details' }];
  if (mg) choices.splice(1, 0, { label: mg.label, value: 'game' });
  if (gkey() && stop.lat) choices.splice(1, 0, { label: '🔭 Look around 360°', value: 'pano' });
  if (DECKS[stop.id]) choices.splice(1, 0, { label: `🛗 Up to the ${DECKS[stop.id].h} m deck`, value: 'deck' });
  for (;;) {
    const c = await ui.say(lines, { choices, mood: stop.confirm && !S.confirmed[stop.id] ? 'worried' : 'happy' });
    if (c === 'next') { if (deck) await goDown(); break; }
    if (c === 'deck') {
      await goUp(stop);
      if (stop.id === 'd17-sky' || stop.id === 'd16-sky-family') { S.clock = Math.max(S.clock, toMin('16:20')); }
      ui.setActions([{ label: 'Back down ⬇', cls: 'alt', onClick: async () => { ui.setActions([]); await goDown(); } }]);
      lines.splice(0, lines.length, stop.id.startsWith('d17') || stop.id.startsWith('d16') ? 'Sunset is at <b>16:29</b>. Mt. Fuji sits to the west-southwest if the air is clear. Walk the deck, then tap Back down.' : 'Walk around the deck. Tap Back down when you are done.');
      continue;
    }
    if (c === 'pano') { await look360(stop); lines.splice(0, lines.length, 'That\'s the real street. Ready when you are.'); continue; }
    if (c === 'details') { await new Promise((r) => stopSheet(stop, r)); lines.splice(0, lines.length, 'Ready when you are.'); }
    if (c === 'game') { await mg.play(ui, S, { sfx }); if (stop.id === 'd23-kimono' && S.kimono) setKimono(player, S.kimono); saveSoon(); ui.setMoney(S.spent, S.suica.balance); lines.splice(0, lines.length, mg.after?.(S) ?? 'Nice!'); }
  }
}

// Full-screen real 360 (Street View) of where you're standing
function look360(stop) {
  return new Promise((resolve) => {
    const q = `${stop.lat},${stop.lng}`;
    const el = ui.el(`<div class="pano360"><iframe title="Street View 360" allowfullscreen referrerpolicy="no-referrer-when-downgrade"
      src="https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(gkey())}&location=${q}&fov=95&radius=120"></iframe>
      <div class="pano-bar"><span>${esc(stop.name)}${stop.ja ? ` · ${esc(stop.ja)}` : ''}</span><button class="pano-close">Back to the game ✕</button></div></div>`);
    sfx.tap?.();
    el.querySelector('.pano-close').addEventListener('click', () => { el.remove(); resolve(); });
  });
}

function docBlock(stop) {
  const rows = docRowsFor(stop, dayOf().date, dayOf().stops);
  const paras = stop.who === 'john' ? (DOC[dayOf().date]?.sections[0]?.paras ?? []).filter((p) => p.includes('John')) : [];
  if (!rows.length && !paras.length) return '';
  return `<h3>From the doc</h3><ul class="notes">${paras.map((p) => `<li>${md(p)}</li>`).join('')}${rows.map((r) => `<li><b>${md(r.t)}</b> · ${md(r.plan)}${r.notes ? `<br><span class="small">${md(r.notes)}</span>` : ''}</li>`).join('')}</ul>`;
}
function stopSheet(stop, onClose) {
  const rides = stop.go?.rides ?? [];
  const mapsQ = encodeURIComponent(`${stop.lat},${stop.lng}`);
  const html = `
    <span class="tag red">${esc(stop.t)}${stop.end ? `–${esc(stop.end)}` : ''}</span>${stop.booked ? '<span class="tag green">Booked</span>' : ''}${stop.optional ? '<span class="tag gold">Optional</span>' : ''}${stop.hard ? `<span class="tag">Strict ${esc(stop.hard)}</span>` : ''}
    <h2>${esc(stop.name)}</h2><div class="ja">${esc(stop.ja ?? '')}</div>
    ${stop.addr ? `<p class="small">${esc(stop.addr)}</p>` : ''}
    <ul class="notes">
      ${stop.confirm ? `<li class="confirm ${S.confirmed[stop.id] ? 'done' : ''}"><span><b>${S.confirmed[stop.id] ? 'Confirmed' : 'Confirm'}:</b> ${esc(stop.confirm)}</span><button data-c>${S.confirmed[stop.id] ? 'Undo' : 'Mark done'}</button></li>` : ''}
      ${(stop.notes ?? []).map((n) => `<li>${esc(n)}</li>`).join('')}
      ${stop.phone ? `<li>Phone: <a href="tel:${esc(stop.phone.replace(/-/g, ''))}">${esc(stop.phone)}</a></li>` : ''}
      ${stop.cost ? `<li>Cost: ${esc(yen(stop.cost.yen))}${stop.cost.each === false ? ' for the group' : ' each'} (${esc(stop.cost.label)})</li>` : ''}
    </ul>
    ${docBlock(stop)}
    ${rides.length ? `<h3>Getting there</h3><div class="ride-strip">${rides.map((r) => { const L = LINES[r.line] ?? {}; return `<div class="ride"><i style="background:${esc(L.color ?? '#888')}"></i><div><div class="ln">${esc(L.name ?? r.line)}${r.train ? ` · ${esc(r.train)}` : ''}</div><div class="st">${esc(r.from?.name ?? '')} → ${esc(r.to?.name ?? '')}${r.depart ? ` · dep ${esc(r.depart)}` : ''}${r.derived ? ' · route guessed' : ''}</div></div><span class="mn">${r.minutes ? esc(r.minutes) + ' min' : ''}</span></div>`; }).join('')}</div>${stop.go?.fare ? `<p class="small">Fare ≈ ${esc(yen(stop.go.fare.yen))} (estimate)</p>` : ''}` : ''}
    ${gkey() ? `<h3>Look around (Street View)</h3><iframe title="Street View" loading="lazy" allowfullscreen referrerpolicy="no-referrer-when-downgrade" style="width:100%;aspect-ratio:4/3;border:3px solid #15121a;border-radius:16px" src="https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(gkey())}&location=${mapsQ}&fov=90"></iframe>` : ''}
    <div class="links">
      <a class="link-btn red" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${mapsQ}" target="_blank" rel="noopener">Look around for real (Street View)</a>
      <a class="link-btn" href="https://www.google.com/maps/search/?api=1&query=${mapsQ}" target="_blank" rel="noopener">Open in Google Maps</a>
      <a class="link-btn" href="https://www.google.com/maps/dir/?api=1&destination=${mapsQ}&travelmode=transit" target="_blank" rel="noopener">Directions</a>
    </div>
    <p class="small" style="margin-top:14px">Pin is approximate${world.index?.snaps?.[stop.id] ? `, matched to “${esc(world.index.snaps[stop.id].name)}” on OpenStreetMap` : ''}.</p>`;
  const s = ui.sheet(html, { onClose });
  s.querySelector('[data-c]')?.addEventListener('click', () => { S.confirmed[stop.id] = !S.confirmed[stop.id]; saveSoon(); sfx.ok(); stopSheet(stop, onClose); });
}

async function endOfDay(day, idx) {
  const stops = stopsOf(day);
  const got = stops.filter((s) => S.stamps[s.id]).length;
  clearRoute(); ui.setActions([]);
  sfx.fanfare();
  const isLast = idx === DAYS.length - 1;
  const c = await ui.say([
    `That's <b>${esc(day.title)}</b> done! Stamps today: ${got}/${stops.length}.`,
    isLast ? `Wheels up at 17:20. You walked ${(S.metres / 1000).toFixed(1)} km and spent about ${yen(S.spent)} each on the big-ticket items. See you in Japan for real!` : `Tomorrow: <b>${esc(DAYS[idx + 1].title)}</b>.`,
  ], { choices: isLast ? [{ label: 'Back to the title', value: 'title', primary: true }, { label: 'Free walk', value: 'free' }] : [{ label: `Next day →`, value: 'next', primary: true }, { label: 'Keep walking here', value: 'free' }, { label: 'Menu', value: 'menu' }] });
  if (c === 'next') { setTimeout(() => playDay(idx + 1), 50); }
  else if (c === 'title') { setTimeout(title, 50); }
  else if (c === 'menu') { menu(); }
  else { ui.setActions([{ label: isLast ? 'Title' : 'Next day →', onClick: () => (isLast ? title() : playDay(idx + 1)) }]); }
  if (!isLast) { S.dayIdx = idx + 1; S.stopIdx = 0; saveSoon(); }
}

// ------------------------------------------------------------------ menus
function menu() {
  const cur = S.dayIdx;
  const html = `<h2>Trip menu</h2><div class="ja">旅のしおり</div>
    <h3>Days · tap to jump in</h3>
    <div class="days">${DAYS.map((d, i) => { const st = d.stops; const got = st.filter((s) => S.stamps[s.id]).length; return `<button class="day-row ${i === cur ? 'cur' : ''}" data-day="${i}"><span class="dd">${Number(d.date.slice(8))}<small>${esc(d.dow.toUpperCase())}</small></span><span><span class="tt">${esc(d.title)}</span><br><span class="st">${esc(d.city)} · ${st.length} stops</span></span><span class="stamps-mini">${got}/${st.length}</span></button>`; }).join('')}</div>
    ${liveBlock()}
    <h3>Play together ${online.status === 'online' ? `<span class="tag green">${online.count + 1} here</span>` : online.status === 'connecting' ? '<span class="tag gold">connecting…</span>' : online.status === 'failed' ? '<span class="tag red">could not connect</span>' : ''}</h3>
    <p class="small">Everyone who joins the same trip code walks together in each other's game. Peer-to-peer, no account. Beta.</p>
    <div class="links" style="margin-top:6px;align-items:center">
      <input data-room value="${esc(S.room ?? 'dec2026')}" aria-label="Trip code" maxlength="24" style="font:inherit;font-size:16px;padding:9px 12px;border-radius:12px;border:3px solid #15121a;width:9.5em">
      ${online.status === 'online' ? '<button class="link-btn" data-online="leave">Leave</button>' : '<button class="link-btn red" data-online="join">Join</button>'}
    </div>
    ${online.status === 'online' ? `<div class="links">${['👋', '📍 Over here!', '🍜 Hungry', '🍻 Kanpai', '🏃 Wait up'].map((e) => `<button class="link-btn" data-emote="${esc(e)}">${esc(e)}</button>`).join('')}</div>` : ''}
    <h3>Today's stops</h3>
    <div class="stop-list">${stopsOf().map((s, i) => `<button class="stop-row ${S.stamps[s.id] ? 'done' : ''}" data-stop="${i}"><span class="tm">${esc(s.t)}</span><span class="nm">${esc(s.name)}</span></button>`).join('')}</div>
    <div class="links">
      <button class="link-btn" data-x="doc">Today in the doc</button>
      <button class="link-btn" data-x="stamps">Stamp book</button>
      <button class="link-btn" data-x="bookings">Bookings</button>
      <button class="link-btn" data-x="confirm">To confirm</button>
      <button class="link-btn" data-x="money">Money</button>
      <button class="link-btn" data-x="settings">Settings</button>
      <button class="link-btn" data-x="about">About</button>
      <button class="link-btn red" data-x="title">Title screen</button>
    </div>`;
  const s = ui.sheet(html);
  s.querySelectorAll('[data-day]').forEach((b) => b.addEventListener('click', () => { sfx.ok(); ui.closeSheet(); jump(+b.dataset.day, 0); }));
  s.querySelectorAll('[data-stop]').forEach((b) => b.addEventListener('click', () => { sfx.ok(); ui.closeSheet(); jump(S.dayIdx, +b.dataset.stop); }));
  s.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', () => { sfx.tap(); ({ doc: docDay, stamps: stampBook, bookings, confirm: confirmList, money, settings, about, title })[b.dataset.x](); }));
  s.querySelector('[data-online=join]')?.addEventListener('click', async () => { unlock(); const code = s.querySelector('[data-room]').value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'dec2026'; S.room = code; saveSoon(); const p = online.join(code, getMe); menu(); await p; menu(); });
  s.querySelector('[data-online=leave]')?.addEventListener('click', () => { online.leave(); menu(); });
  s.querySelectorAll('[data-emote]').forEach((b) => b.addEventListener('click', () => { myEmote = { e: b.dataset.emote, t: Date.now() }; sfx.ok(); ui.closeSheet(); }));
  s.querySelectorAll('[data-live]').forEach((b) => b.addEventListener('click', () => { const [d, i] = b.dataset.live.split(':').map(Number); ui.closeSheet(); jump(d, i); }));
}
let jumpToken = 0;
function jump(day, stop) {
  // restart the flow at a given day/stop
  jumpToken++;
  ui.root.querySelector('.dialog')?.remove(); ui.setActions([]);
  if (route.resolve) { route.resolve = null; }
  busy = false;
  playDay(day, stop);
}
// During the real trip: what's happening now (Japan time), with real directions.
function liveBlock() {
  const now = new Date();
  const jst = new Date(now.getTime() + (now.getTimezoneOffset() + 540) * 60000);
  const ymd = `${jst.getFullYear()}-${String(jst.getMonth() + 1).padStart(2, '0')}-${String(jst.getDate()).padStart(2, '0')}`;
  const di = DAYS.findIndex((d) => d.date === ymd);
  if (di < 0) {
    const first = new Date('2026-12-15T15:05:00+09:00');
    const days = Math.ceil((first - now) / 86400000);
    return days > 0 ? `<h3>Countdown</h3><p class="small">${days} day${days === 1 ? '' : 's'} until wheels down at Haneda.</p>` : '';
  }
  const mins = jst.getHours() * 60 + jst.getMinutes();
  const st = DAYS[di].stops;
  let ni = st.findIndex((x) => toMin(x.t) + (x.nextDay ? 1440 : 0) >= mins);
  if (ni < 0) ni = st.length - 1;
  const nx = st[ni];
  const q = encodeURIComponent(`${nx.lat},${nx.lng}`);
  return `<h3>Right now in Japan · ${String(jst.getHours()).padStart(2, '0')}:${String(jst.getMinutes()).padStart(2, '0')}</h3>
    <ul class="notes"><li><b>Next: ${esc(nx.t)} ${esc(nx.name)}</b><br><span class="small">${esc((nx.notes ?? [])[0] ?? '')}</span>
    <div class="links"><a class="link-btn red" href="https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=transit" target="_blank" rel="noopener">Directions now</a><button class="link-btn" data-live="${di}:${ni}">Preview in game</button></div></li></ul>`;
}
function docDay() {
  const d = DOC[dayOf().date];
  ui.sheet(`<h2>${esc(dayOf().title)}</h2><div class="ja">Straight from the trip doc</div>${(d?.sections ?? []).map((sec) => `<h3>${esc(sec.title)}</h3>${sec.paras.map((p) => `<p>${md(p)}</p>`).join('')}<ul class="notes">${sec.rows.map((r) => `<li><b>${md(r.t)}</b> · ${md(r.plan)}${r.notes ? `<br><span class="small">${md(r.notes)}</span>` : ''}</li>`).join('')}</ul>`).join('')}`);
}
function stampBook() {
  const all = DAYS.flatMap((d) => d.stops.map((s) => ({ s, d })));
  const got = all.filter(({ s }) => S.stamps[s.id]).length;
  ui.sheet(`<h2>Stamp book</h2><div class="ja">スタンプ帳 · ${got}/${all.length}</div><h3>Every stop you reach leaves an eki stamp</h3>
    <div class="stampbook">${all.map(({ s, d }) => S.stamps[s.id] ? `<div class="stamp" title="${esc(s.name)}">${stampSVG(s, d)}</div>` : `<div class="stamp empty">${esc(s.t)}<br>?</div>`).join('')}</div>`);
}
function bookings() {
  ui.sheet(`<h2>Bookings</h2><div class="ja">予約 · straight from the doc</div>
    <ul class="notes">${BOOKINGS.map((b) => `<li style="display:flex;gap:10px"><span>${b.done ? '✅' : '⬜️'}</span><span>${esc(b.text)}</span></li>`).join('')}</ul>
    <p class="small">Ticked items are ticked in the doc. Lines that start with “BOOKED” are booked but not ticked there.</p>`);
}
function confirmList() {
  const items = DAYS.flatMap((d) => d.stops.filter((s) => s.confirm).map((s) => ({ s, d })));
  const s = ui.sheet(`<h2>Still to confirm</h2><div class="ja">要確認 · ${items.filter(({ s }) => !S.confirmed[s.id]).length} open</div>
    <ul class="notes">${items.map(({ s, d }) => `<li class="confirm ${S.confirmed[s.id] ? 'done' : ''}"><span><b>Dec ${Number(d.date.slice(8))} · ${esc(s.name)}</b><br>${esc(s.confirm)}</span><button data-id="${esc(s.id)}">${S.confirmed[s.id] ? 'Undo' : 'Done'}</button></li>`).join('')}</ul>
    <h3>Spotted in the doc</h3><ul class="notes">${DOC_FLAGS.map((f) => `<li>Dec ${Number(f.day.slice(8))}: ${esc(f.text)}</li>`).join('')}</ul>`);
  s.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => { S.confirmed[b.dataset.id] = !S.confirmed[b.dataset.id]; saveSoon(); confirmList(); }));
}
function money() {
  const items = DAYS.flatMap((d) => d.stops.filter((s) => s.cost).map((s) => ({ s, d })));
  const total = items.reduce((a, { s }) => a + s.cost.yen * (s.cost.each === false ? 1 / 8 : 1), 0);
  ui.sheet(`<h2>Money</h2><div class="ja">お金 · per person</div>
    <ul class="notes">${items.map(({ s, d }) => `<li style="display:flex;justify-content:space-between;gap:10px"><span>Dec ${Number(d.date.slice(8))} · ${esc(s.cost.label)}</span><b>${esc(yen(s.cost.yen * (s.cost.each === false ? 1 / 8 : 1)))}</b></li>`).join('')}
    <li style="display:flex;justify-content:space-between;background:#15121a;color:#fff"><span>Priced items in the doc</span><b>${esc(yen(total))}</b></li></ul>
    <p class="small">Only items with a price in the doc. Meals without a price, Suica rides and shopping are extra. Game Suica balance: ${esc(yen(S.suica.balance))}.</p>`);
}
function settings() {
  const s = ui.sheet(`<h2>Settings</h2>
    <div class="links">
      <button class="link-btn" data-s="sound">${soundOn() ? 'Sound: on' : 'Sound: off'}</button>
      <button class="link-btn" data-s="ink">${ink.enabled ? 'Ink outlines: on' : 'Ink outlines: off'}</button>
      <button class="link-btn" data-s="sharp">${pixelRatio > 1.3 ? 'Sharpness: high' : 'Sharpness: battery saver'}</button>
      <button class="link-btn" data-s="far">${world.radius > 700 ? 'View distance: far' : 'View distance: normal'}</button>
      <button class="link-btn" data-s="real">${S.real === false ? 'City: drawn (light)' : 'City: real 3D (Google)'}</button>
      <button class="link-btn red" data-s="reset">Reset progress</button>
    </div>
    <h3>Street View inside the game</h3>
    <p class="small">Street View is on. To use a different Google Maps Embed API key on this phone, paste it here.</p>
    <input data-gkey value="${esc(S.gkey ?? '')}" placeholder="AIza…" aria-label="Google Maps Embed API key" style="font:inherit;font-size:16px;padding:10px;border-radius:12px;border:2px solid #15121a;width:100%">
    <h3>Your look</h3>
    <div class="links">${CREW_LOOKS.map((l, i) => `<button class="link-btn" data-look="${i}" aria-label="Look ${i + 1}" style="background:#${l.coat.toString(16).padStart(6, '0')};color:${[0, 1, 4, 5].includes(i) ? '#fff' : '#15121a'}">${(S.look ?? 0) === i ? '✓' : i + 1}</button>`).join('')}</div>
    <h3>Crew names</h3>
    <div style="display:grid;gap:8px">${S.names.map((n, i) => `<input data-n="${i}" value="${esc(n)}" aria-label="Name ${i + 1}" style="font:inherit;font-size:16px;padding:10px;border-radius:12px;border:2px solid #15121a" maxlength="14">`).join('')}</div>`);
  s.querySelector('[data-s=sound]').addEventListener('click', () => { setSound(!soundOn()); settings(); });
  s.querySelector('[data-s=ink]').addEventListener('click', () => { ink.enabled = !ink.enabled; settings(); });
  s.querySelector('[data-s=sharp]').addEventListener('click', () => { pixelRatio = pixelRatio > 1.3 ? 1 : Math.min(window.devicePixelRatio || 1, 2); resize(); settings(); });
  s.querySelector('[data-s=real]').addEventListener('click', () => { S.real = S.real === false; save(S); location.reload(); });
  s.querySelector('[data-s=far]').addEventListener('click', () => { world.radius = world.radius > 700 ? 620 : 950; settings(); });
  s.querySelector('[data-s=reset]').addEventListener('click', () => { if (s.querySelector('[data-s=reset]').dataset.sure) { S = reset(); transit.state = S; location.reload(); } else { s.querySelector('[data-s=reset]').dataset.sure = 1; s.querySelector('[data-s=reset]').textContent = 'Tap again to reset'; } });
  s.querySelector('[data-gkey]').addEventListener('change', (e) => { S.gkey = e.target.value.trim(); saveSoon(); ui.toast(S.gkey ? 'Street View on' : 'Street View off'); });
  s.querySelectorAll('[data-look]').forEach((b) => b.addEventListener('click', () => { setLook(+b.dataset.look); settings(); }));
  s.querySelectorAll('[data-n]').forEach((inp) => inp.addEventListener('change', () => { S.names[+inp.dataset.n] = inp.value.slice(0, 14); saveSoon(); }));
}
function about() {
  ui.sheet(`<h2>About Tabi Walk</h2><div class="ja">旅ウォーク</div>
    <p>A walk-through of the 8-person Japan trip, Dec 15–29, 2026. Every stop, time, price and note comes from the trip doc (“Verified Dec 2”).</p>
    <h3>What the game had to fill in</h3><ul class="notes">${ASSUMED.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
    <h3>The world is real</h3><ul class="notes">${(world.index?.attribution ?? ['Buildings: Project PLATEAU, MLIT Japan (CC BY 4.0)', 'Map data © OpenStreetMap contributors (ODbL)', 'Elevation: GSI Japan']).map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
    ${world.fallback ? '<p class="small">The real map data has not been built yet, so you are walking a sample town.</p>' : `<p class="small">World built ${esc(world.index?.generated?.slice(0, 10) ?? '')}.</p>`}
    <p class="small">Characters, sounds and Pon the tanuki are original. Brand logos and characters are left out on purpose.</p>`);
}
function photo() {
  ui.hudVisible(false);
  ink.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/jpeg', 0.92);
  sfx.shutter(); ui.flash();
  ui.hudVisible(true);
  ui.sheet(`<h2>Photo</h2><p class="small">Press and hold the picture to save it.</p><img src="${url}" alt="Photo from Tabi Walk" style="width:100%;border-radius:16px;border:3px solid #15121a">`);
}

// ------------------------------------------------------------------ title
async function title() {
  busy = false;
  ui.closeSheet(); ui.root.querySelector('.dialog')?.remove(); ui.hudVisible(false); clearRoute();
  // a slow orbit over Shibuya behind the title
  const L = localOf({ lat: 35.6595, lng: 139.7005 });
  await teleport(L.reg, L.x, L.z);
  S.clock = toMin('16:20'); rig.dist = 60; rig.pitch = 0.5;
  document.getElementById('boot')?.classList.add('gone');
  const hasSave = S.started;
  const t = ui.el(`<div class="title">
    <div class="logo"><div class="ja">旅ウォーク</div><div class="en">TABI WALK</div><br><span class="tagline">Japan · Dec 15–29, 2026 · 8 guys</span></div>
    <div class="menu">
      ${hasSave ? `<button class="big-btn" data-a="cont">Continue · Dec ${Number(DAYS[S.dayIdx].date.slice(8))}</button>` : ''}
      <button class="big-btn ${hasSave ? 'alt' : ''}" data-a="new">${hasSave ? 'Start from Day 1' : 'Start the trip'}</button>
      <button class="big-btn alt" data-a="pick">Pick a day</button>
      <div class="credit">Real streets: PLATEAU (MLIT) · © OpenStreetMap contributors · GSI</div>
    </div></div>`);
  const spin = setInterval(() => { rig.yaw += 0.0025; }, 16);
  const go = (fn) => { unlock(); clearInterval(spin); t.remove(); rig.dist = 14; rig.pitch = 0.62; ui.hud(hudHandlers); bindStick(ui.h); fn(); };
  t.querySelector('[data-a=new]').addEventListener('click', () => go(() => { S.stamps = {}; S.paid = {}; S.spent = 0; S.metres = 0; S.steps = 0; S.suica.balance = 5000; playDay(0); }));
  t.querySelector('[data-a=cont]')?.addEventListener('click', () => go(() => playDay(S.dayIdx, S.stopIdx)));
  t.querySelector('[data-a=pick]').addEventListener('click', () => go(() => { ui.hudVisible(false); menu(); }));
}
const hudHandlers = {
  menu, money,
  auto: () => { input.auto = !input.auto && !!route.pts; return input.auto; },
  view: () => { rig.fp = !rig.fp; rig.pitch = rig.fp ? 0.62 : 0.62; return rig.fp; },
  photo,
  run: () => { input.run = !input.run; return input.run; },
  next: () => { const st = stopsOf()[S.stopIdx]; if (st) stopSheet(st); },
};

// ------------------------------------------------------------------ start
(async () => {
  bootStep(30, 'Downloading Tokyo…');
  await world.init();
  bootStep(60, world.fallback ? 'Real map not built yet: using a sample town' : 'Placing 8 travellers…');
  requestAnimationFrame(frame);
  await title();
  bootStep(100);
})();

// debug hooks for testing
// screenshot helper: stand at a stop at its planned time with a given camera
async function view(d, i, o = {}) {
  document.querySelector('.title')?.remove();
  const st = DAYS[d].stops[i];
  const L = localOf(st, st.id);
  S.dayIdx = d; S.clock = o.clock != null ? toMin(o.clock) : toMin(st.t);
  await teleport(L.reg, L.x, L.z);
  if (o.yaw != null) rig.yaw = o.yaw; rig.dist = o.dist ?? 32; rig.pitch = o.pitch ?? 0.8;
  return { name: st.name, reg: L.reg };
}
window.__tw = { S, world, pos, rig, playDay, jump, input, route, menu, view, get real() { return real && { active: real.active, failed: real.failed, errors: real.errors, tiles: real.tiles.visibleTiles.size, offset: real.offset && Math.round(real.offset), delta: realDelta && +realDelta.toFixed(1), py: +pos.y.toFixed(1), cy: +camera.position.y.toFixed(1), ...real.stats(), dbg: real.debug(), attrib: real.attributions() }; }, mg: (id) => MINIGAMES[id].play(ui, S, { sfx }), get state() { return S; } };
void haversine; void bearing; void FUJI; void REGIONS; void setKimono; void ICON; void walkSkip; void jumpToken; void fmtTime;
