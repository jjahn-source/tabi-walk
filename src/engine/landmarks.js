// Hero props at the trip's stops, illuminations that switch on after dark, and Mt. Fuji on the horizon
// in its true direction. Everything original and generic (no brand logos or characters).
import * as THREE from 'three';
import { toon, shared } from './look.js';
import { regionOf, toLocal, haversine } from '../lib/geo.js';
import { FUJI, DAYS } from '../data/trip.js';
import { sfx } from '../audio.js';

const red = toon(0xe8323c), redD = toon(0xb81e2a), black = toon(0x2a2530), wood = toon(0x8a5a33), white = toon(0xf6efe1), gold = toon(0xffc83d), stone = toon(0xbdb6a8), roofM = toon(0x4a4f63);
const box = (w, h, d, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; };
const cyl = (r1, r2, h, m, x = 0, y = 0, z = 0, s = 12) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, s), m); o.position.set(x, y, z); return o; };

function torii(scale = 1, mat = red) {
  const g = new THREE.Group();
  g.add(cyl(0.32, 0.36, 7, mat, -2.6, 3.5, 0), cyl(0.32, 0.36, 7, mat, 2.6, 3.5, 0));
  g.add(box(8.2, 0.55, 0.7, black, 0, 7.2, 0)); g.add(box(7.6, 0.4, 0.55, mat, 0, 6.8, 0));
  g.add(box(6.4, 0.38, 0.4, mat, 0, 5.8, 0)); g.add(box(0.4, 1, 0.3, mat, 0, 6.3, 0));
  g.scale.setScalar(scale); return g;
}
function lantern(color = 0xe8323c, s = 1) {
  const g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 10), new THREE.MeshBasicMaterial({ color })); b.scale.y = 1.3; g.add(b);
  g.add(box(0.36, 0.08, 0.36, black, 0, 0.48, 0), box(0.36, 0.08, 0.36, black, 0, -0.48, 0));
  g.scale.setScalar(s); g.userData.glow = b; return g;
}
function pagoda() {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) { const w = 9 - i * 1.2, y = i * 5.2; g.add(box(w * 0.6, 3.6, w * 0.6, i % 2 ? white : red, 0, y + 1.8, 0)); const r = box(w, 0.6, w, roofM, 0, y + 4.1, 0); g.add(r); }
  g.add(cyl(0.2, 0.2, 7, gold, 0, 29, 0, 8));
  return g;
}
function stall(color) {
  const g = new THREE.Group();
  g.add(box(3, 1, 1.6, wood, 0, 0.5, 0));
  g.add(box(3.4, 0.15, 2, new THREE.MeshToonMaterial({ color }), 0, 2.4, 0));
  g.add(cyl(0.06, 0.06, 2.4, wood, -1.4, 1.2, 0.8, 6), cyl(0.06, 0.06, 2.4, wood, 1.4, 1.2, 0.8, 6));
  for (let i = 0; i < 5; i++) g.add(box(0.35, 0.5, 0.05, new THREE.MeshToonMaterial({ color: [0xffc83d, 0xe8323c, 0x3a7bd5, 0x3fb34f, 0xff8fa3][i] }), -1 + i * 0.5, 1.6, 0.8));
  return g;
}
function deer() {
  const g = new THREE.Group(); const fur = toon(0xa0703f), spot = toon(0xf3e2c4);
  g.add(box(1.2, 0.6, 0.5, fur, 0, 1.0, 0));
  for (const [x, z] of [[-0.45, -0.18], [0.45, -0.18], [-0.45, 0.18], [0.45, 0.18]]) g.add(cyl(0.06, 0.05, 0.8, fur, x, 0.4, z, 6));
  const neck = box(0.25, 0.7, 0.25, fur, 0.55, 1.4, 0); neck.rotation.z = -0.4; g.add(neck);
  const head = box(0.45, 0.28, 0.3, fur, 0.85, 1.75, 0); g.add(head);
  g.add(box(0.3, 0.12, 0.4, spot, 0, 1.31, 0));
  const tail = box(0.1, 0.15, 0.12, spot, -0.62, 1.15, 0); g.add(tail);
  g.userData.head = head; g.userData.neck = neck; return g;
}
function ship() {
  const g = new THREE.Group(); const hull = toon(0x8b1e1e), trim = toon(0xffc83d);
  g.add(box(26, 4, 7, hull, 0, 1.5, 0)); g.add(box(26.2, 0.5, 7.2, trim, 0, 3.2, 0)); g.add(box(6, 4, 7, hull, -11, 5, 0));
  for (const x of [-4, 3, 9]) { g.add(cyl(0.3, 0.35, 16, wood, x, 10, 0, 8)); const s = new THREE.Mesh(new THREE.PlaneGeometry(6, 7), white); s.position.set(x, 11, 0.4); s.rotation.y = Math.PI / 2; g.add(s); }
  g.add(box(2, 1.2, 0.05, black, 9, 18.5, 0));
  return g;
}
function crystalTree() {
  const g = new THREE.Group();
  const pts = []; for (let i = 0; i < 900; i++) { const h = Math.random(); const r = (1 - h) * 4.5 * Math.sqrt(Math.random()); const a = Math.random() * 6.28; pts.push(Math.cos(a) * r, h * 11, Math.sin(a) * r); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.PointsMaterial({ color: 0xdff6ff, size: 0.35, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const p = new THREE.Points(geo, m); g.add(p); g.userData.sparkle = m;
  g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.8), new THREE.MeshBasicMaterial({ color: 0xfff6c2 }))).position.y = 11.6;
  return g;
}
function xmasTree() {
  const g = new THREE.Group(); const green = toon(0x2f8f4f);
  for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(4.2 - i * 0.9, 4, 10), green); c.position.y = 2.5 + i * 2.6; g.add(c); }
  g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.9), new THREE.MeshBasicMaterial({ color: 0xffd54a }))).position.y = 13.4;
  const pts = []; for (let i = 0; i < 260; i++) { const h = Math.random(); const r = (1 - h) * 4.1 + 0.2; const a = Math.random() * 6.28; pts.push(Math.cos(a) * r, 1 + h * 11, Math.sin(a) * r); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.PointsMaterial({ color: 0xffe08a, size: 0.5, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  g.add(new THREE.Points(geo, m)); g.userData.sparkle = m;
  return g;
}
function steam() {
  const g = new THREE.Group(); const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false });
  for (let i = 0; i < 18; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(1.5, 8, 6), m); s.userData.o = Math.random() * 10; s.userData.x = (Math.random() - 0.5) * 30; s.userData.z = (Math.random() - 0.5) * 30; g.add(s); }
  g.userData.steam = true; return g;
}
// a line of illumination lights along a direction (illuminated tree avenues)
function lightAvenue(color, length, dirDeg, rows = 2, gap = 9) {
  const g = new THREE.Group();
  const pts = [];
  const a = (dirDeg * Math.PI) / 180;
  for (let s = -length / 2; s < length / 2; s += gap) for (const side of rows === 2 ? [-7, 7] : [0]) {
    const cx = Math.sin(a) * s + Math.cos(a) * side, cz = -Math.cos(a) * s + Math.sin(a) * side;
    for (let k = 0; k < 70; k++) { const r = 2.3 * Math.sqrt(Math.random()), t = Math.random() * 6.28; pts.push(cx + Math.cos(t) * r, 2.4 + Math.random() * 4.2, cz + Math.sin(t) * r); }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.PointsMaterial({ color, size: 0.32, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  g.add(new THREE.Points(geo, m)); g.userData.sparkle = m; g.userData.nightOnly = true;
  return g;
}

// stop id -> builder
const PROPS = {
  'd17-sensoji': () => {
    const g = new THREE.Group();
    const gate = new THREE.Group();
    gate.add(box(14, 7, 5, red, 0, 3.5, 0)); gate.add(box(16, 1.2, 7, roofM, 0, 7.6, 0)); gate.add(box(5, 6, 5.2, black, 0, 3, 0));
    const big = lantern(0xc8102e, 4.6); big.position.set(0, 3.6, 0); gate.add(big);
    gate.position.set(0, 0, 70); g.add(gate);
    const pg = pagoda(); pg.position.set(-28, 0, -20); g.add(pg);
    for (let i = 0; i < 10; i++) { const s = stall([0xe8323c, 0xffc83d, 0x3a7bd5][i % 3]); s.position.set(i % 2 ? 8 : -8, 0, 50 - i * 5); s.rotation.y = i % 2 ? -Math.PI / 2 : Math.PI / 2; g.add(s); }
    return g;
  },
  'd23-inari': () => {
    const g = new THREE.Group();
    for (let i = 0; i < 70; i++) { const t = torii(0.42, i % 7 === 0 ? redD : red); t.position.set(Math.sin(i * 0.05) * 6, i * 0.35, -i * 1.25); g.add(t); }
    const fox = box(0.8, 1.6, 0.8, white, 4, 0.8, 4); g.add(fox);
    return g;
  },
  'd20-shrine': () => { const g = new THREE.Group(); const t = torii(1.3); t.position.set(0, -0.4, -26); g.add(t); return g; },
  'd20-pirate': () => { const g = new THREE.Group(); const s = ship(); s.position.set(0, -1.2, -34); s.userData.bob = true; g.add(s); return g; },
  'd20-owakudani': () => { const g = steam(); g.add(box(3, 2, 0.3, black, 6, 1.6, 2)); for (let i = 0; i < 6; i++) g.add(new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), toon(0x1a1622))).position.set(5 + i * 0.5, 0.4, 3); return g; },
  'd19-glass': () => { const g = new THREE.Group(); const t = crystalTree(); t.position.set(0, 0, -12); g.add(t); for (let i = 0; i < 12; i++) { const a = lantern(0xbfe9ff, 0.8); a.position.set(-10 + i * 1.8, 4 + Math.sin(i) * 0.4, 0); g.add(a); } return g; },
  'd24-deer': () => { const g = new THREE.Group(); for (let i = 0; i < 14; i++) { const d = deer(); d.position.set((Math.random() - 0.5) * 50, 0, (Math.random() - 0.5) * 50); d.rotation.y = Math.random() * 6.28; d.userData.deer = { phase: Math.random() * 10, dir: Math.random() * 6.28 }; g.add(d); } return g; },
  'd24-todaiji': () => { const g = new THREE.Group(); g.add(box(56, 16, 48, wood, 0, 8, -40)); g.add(box(64, 3, 54, roofM, 0, 17.5, -40)); g.add(box(48, 6, 40, roofM, 0, 21, -40)); g.add(box(8, 1, 1, gold, -20, 24.5, -40), box(8, 1, 1, gold, 20, 24.5, -40)); return g; },
  'd16-bluecave': () => lightAvenue(0x2f8bff, 420, 160, 2, 9),
  'd17-bluecave': () => lightAvenue(0x2f8bff, 420, 160, 2, 9),
  'd21-midosuji': () => lightAvenue(0xffd36a, 700, 0, 2, 10),
  'd27-marunouchi': () => lightAvenue(0xffe4a8, 600, 5, 2, 8),
  'd25-tenshiba': () => { const g = new THREE.Group(); const t = xmasTree(); g.add(t); for (let i = 0; i < 10; i++) { const s = stall([0xe8323c, 0x2f8f4f, 0xffc83d][i % 3]); const a = (i / 10) * Math.PI * 2; s.position.set(Math.cos(a) * 16, 0, Math.sin(a) * 16); s.lookAt(0, 0, 0); g.add(s); } return g; },
  'd24-hikari': () => { const g = new THREE.Group(); const m = new THREE.ShaderMaterial({ uniforms: { t: shared.time, n: shared.night }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}', fragmentShader: 'uniform float t,n; varying vec2 v; void main(){ vec3 c=0.5+0.5*cos(t*0.8+v.xyx*6.0+vec3(0,2,4)); float s=step(0.5,fract(v.x*8.0+t*0.3))*0.3+0.7; gl_FragColor=vec4(c*s, 0.75*n);}' }); const p = new THREE.Mesh(new THREE.PlaneGeometry(40, 18), m); p.position.set(0, 10, -22); g.add(p); return g; },
  'd15-goldengai': () => lanternStreet(0xe8323c, 60),
  'd26-kabukicho': () => lanternStreet(0xff3d7f, 80),
  'd16-yokocho': () => lanternStreet(0xffc83d, 40),
  'd21-glico': () => { const g = new THREE.Group(); const m = new THREE.MeshBasicMaterial({ color: 0xff3d7f }); for (let i = 0; i < 6; i++) { const b = box(10, 4, 0.3, new THREE.MeshBasicMaterial({ color: [0xff3d7f, 0x3ad5ff, 0xffd400, 0x7a3ad5, 0x3fe06a, 0xff8a3d][i] }), -25 + i * 10, 9 + (i % 2) * 5, -14); g.add(b); } void m; return g; },
  'd16-boroichi': () => { const g = new THREE.Group(); for (let i = 0; i < 16; i++) { const s = stall([0xe8323c, 0xffc83d, 0x3a7bd5, 0x3fb34f][i % 4]); s.position.set(i % 2 ? 5 : -5, 0, -40 + i * 5); s.rotation.y = i % 2 ? -Math.PI / 2 : Math.PI / 2; g.add(s); } return g; },
  'd25-castle': () => { const g = new THREE.Group(); const b = new THREE.Group(); b.add(box(6, 1.2, 2.6, toon(0x8b1e1e), 0, 0.3, 0), box(3, 1.6, 2, wood, 0, 1.4, 0), box(3.6, 0.3, 2.4, gold, 0, 2.3, 0)); b.position.set(30, -1.5, 20); b.userData.bob = true; g.add(b); return g; },
  'd19-villa': null,
};
function lanternStreet(color, length) {
  const g = new THREE.Group();
  for (let s = -length / 2; s < length / 2; s += 2.2) for (const side of [-3, 3]) { const l = lantern(color, 0.8); l.position.set(side, 3.4 + Math.sin(s) * 0.15, s); g.add(l); }
  return g;
}

export class Landmarks {
  constructor(scene) { this.scene = scene; this.group = new THREE.Group(); scene.add(this.group); this.items = []; this.fuji = makeFuji(); scene.add(this.fuji); }
  setRegion(reg, world) {
    this.reg = reg; this.world = world;
    this.group.clear(); this.items = [];
    for (const d of DAYS) for (const s of d.stops) {
      const f = PROPS[s.id]; if (!f) continue;
      if (regionOf(s.lat, s.lng) !== reg) continue;
      const snap = world.index?.snaps?.[s.id];
      const [x, n] = snap ? [snap.x, snap.n] : toLocal(reg, s.lat, s.lng);
      const o = f(); o.position.set(x, 0, -n); o.visible = false; o.userData.placed = false;
      this.group.add(o); this.items.push(o);
    }
  }
  setDay(day) { this.day = day; }
  arrived(stop, S, ui) {
    if (stop.id === 'd20-owakudani') ui.toast('Steam everywhere. Smells like eggs.');
    if (stop.id === 'd24-deer') { sfx.boing(); ui.toast('A deer bowed at you. Bow back!'); }
  }
  animate(dt, t) {
    const w = this.world; if (!w) return;
    const night = shared.night.value;
    for (const o of this.items) {
      if (!o.userData.placed) { const tl = w.tileAt(o.position.x, o.position.z); if (tl) { o.position.y = w.groundAt(o.position.x, o.position.z); o.userData.placed = true; o.visible = true; } else continue; }
      if (o.userData.nightOnly) o.visible = night > 0.3;
      if (o.userData.sparkle) o.userData.sparkle.opacity = 0.6 + 0.4 * Math.sin(t * 3);
      o.traverse((c) => {
        if (c.userData.bob) { c.position.y = (c.userData.baseY ??= c.position.y) + Math.sin(t * 0.8) * 0.3; c.rotation.z = Math.sin(t * 0.6) * 0.02; }
        if (c.userData.steam) c.children.forEach((s) => { if (!s.isMesh || s.geometry.type !== 'SphereGeometry' || s.userData.o == null) return; const k = (t * 0.6 + s.userData.o) % 6; s.position.set(s.userData.x, k * 3, s.userData.z); s.scale.setScalar(0.6 + k * 0.5); s.material.opacity = 0.5 * (1 - k / 6); });
        if (c.userData.deer) { const u = c.userData.deer; u.phase += dt; const bow = Math.max(0, Math.sin(u.phase * 0.7)) ** 8; c.userData.neck.rotation.z = -0.4 - bow * 0.9; c.userData.head.position.y = 1.75 - bow * 0.5; if (bow < 0.05) { c.position.x += Math.sin(u.dir) * dt * 0.6; c.position.z += Math.cos(u.dir) * dt * 0.6; c.rotation.y = u.dir - Math.PI / 2; if (Math.random() < dt * 0.2) u.dir += 1.5; } }
      });
    }
    // Fuji: always on the horizon in its true direction, on a clear day
    const reg = this.reg;
    if (reg === 'tokyo' || reg === 'hakone') {
      const cam = w.scene ? null : null; void cam;
      this.fuji.visible = night < 0.85;
    } else this.fuji.visible = false;
  }
  fujiBearing(reg, p) {
    if (reg !== 'tokyo' && reg !== 'hakone') return null;
    const [fx, fn] = toLocal(reg, FUJI.lat, FUJI.lng); const a = (Math.atan2(fx - p.x, fn + p.z) * 180) / Math.PI;
    const dirs = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
    return dirs[Math.round((((a % 360) + 360) % 360) / 45) % 8];
  }
  placeFuji(camPos, reg, groundY = camPos.y - 40) {
    if (!this.fuji.visible) return;
    const [fx, fn] = toLocal(reg, FUJI.lat, FUJI.lng);
    const dx = fx - camPos.x, dz = -fn - camPos.z; const D = Math.hypot(dx, dz);
    const R = 2600; const k = R / D;
    this.fuji.position.set(camPos.x + dx * k, groundY - 50, camPos.z + dz * k);
    const h = (3776 * k) * 1.35 + 40; // a little exaggerated so you can find it
    this.fuji.scale.set(h * 2.6, h, h * 2.6);
  }
}
function makeFuji() {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: 0x6f86c2, fog: false });
  const snow = new THREE.MeshBasicMaterial({ color: 0xf4f8ff, fog: false });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.5, 1, 32, 1, true), m); body.position.y = 0.5; g.add(body);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.2, 0.36, 32, 1, true), snow); cap.position.y = 0.82; g.add(cap);
  g.renderOrder = -5; g.traverse((o) => { o.renderOrder = -5; if (o.material) o.material.depthWrite = false; });
  return g;
}
void haversine;
