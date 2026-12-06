// Streams the real city around the player: PLATEAU buildings, OSM streets, parks, water, rail,
// station exits, shop signs, trees, lamps and vending machines, all in the toon look.
import * as THREE from 'three';
import { TILE, tileOf, tileKey } from '../lib/geo.js';
import { toon, buildingMaterial, glowMaterial, PALETTE, hashStr, rand, shared } from './look.js';

const BASE = import.meta.env.BASE_URL;
const G = 21; // elevation samples per tile side
const CELL = 2; // collision grid metres
const CN = TILE / CELL;

const mats = {
  ground: toon(PALETTE.ground), road: toon(PALETTE.road), roadMajor: toon(PALETTE.roadMajor), walk: toon(PALETTE.walkway),
  grass: toon(PALETTE.grass), forest: toon(PALETTE.forest), temple: toon(PALETTE.temple), platform: toon(PALETTE.platform), parking: toon(PALETTE.parking),
  water: null, rail: toon(PALETTE.rail), steel: toon(0x9aa0aa), bld: buildingMaterial(), trunk: toon(0x8a5a3a), leaf: toon(0x6cc05a), leaf2: toon(0x4fa85a), sakura: toon(0xffb7c9),
  pole: toon(0x5a5866), lampHead: null, vend: toon(0xf2f2f2), vendRed: toon(0xe8323c), vendBlue: toon(0x2f6fd0), stripe: toon(0xf4f1ea), pillar: toon(0xb9b4c4),
  entrance: toon(0x3a3550), entranceRoof: toon(0xdfdbe8),
};
for (const k of ['road', 'roadMajor', 'walk', 'grass', 'forest', 'temple', 'platform', 'parking', 'stripe', 'rail']) { mats[k].side = THREE.DoubleSide; mats[k].polygonOffset = true; mats[k].polygonOffsetFactor = -1; mats[k].polygonOffsetUnits = -2; }
mats.stripe.polygonOffsetUnits = -6;
mats.walk.polygonOffsetUnits = -3; mats.road.polygonOffsetUnits = -4; mats.roadMajor.polygonOffsetUnits = -4;
mats.water = new THREE.MeshToonMaterial({ color: PALETTE.water, gradientMap: mats.ground.gradientMap, transparent: true, opacity: 0.92, side: THREE.DoubleSide });
mats.water.onBeforeCompile = (sh) => {
  sh.uniforms.uTime = shared.time; sh.uniforms.uNight = shared.night;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix*vec4(transformed,1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime, uNight; varying vec3 vW;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat w = sin(vW.x*0.35+uTime*1.3)*sin(vW.z*0.29-uTime*1.1)+sin((vW.x+vW.z)*0.9+uTime*2.0)*0.3;\ndiffuseColor.rgb += vec3(0.9,0.97,1.0)*smoothstep(0.82,0.95,w)*0.6;\ntotalEmissiveRadiance += vec3(0.05,0.08,0.2)*uNight;');
};
mats.lampHead = new THREE.MeshBasicMaterial({ color: 0xfff1c2 });
mats.vendGlow = new THREE.MeshBasicMaterial({ color: 0xeaf6ff });

// instanced prop geometries
const PG = {
  trunk: new THREE.CylinderGeometry(0.16, 0.22, 2.2, 6).translate(0, 1.1, 0),
  crown: new THREE.IcosahedronGeometry(1.6, 0).translate(0, 3.3, 0),
  crown2: new THREE.IcosahedronGeometry(1.1, 0).translate(0.5, 4.3, 0.2),
  pole: new THREE.CylinderGeometry(0.07, 0.09, 5.2, 6).translate(0, 2.6, 0),
  lamp: new THREE.SphereGeometry(0.28, 8, 6).translate(0, 5.25, 0),
  vend: new THREE.BoxGeometry(1.0, 1.85, 0.75).translate(0, 0.93, 0),
  vendFace: new THREE.PlaneGeometry(0.82, 1.1).translate(0, 1.15, 0.38),
  sigBox: new THREE.BoxGeometry(1.5, 0.45, 0.35).translate(0.7, 5.0, 0),
  sigLight: new THREE.SphereGeometry(0.14, 8, 6).translate(0.2, 5.0, 0.2),
};
mats.sigBox = toon(0x3a3a44);
mats.sigGreen = new THREE.MeshBasicMaterial({ color: 0x29e0b0 });
mats.sigYellow = new THREE.MeshBasicMaterial({ color: 0xffc400 });
mats.sigRed = new THREE.MeshBasicMaterial({ color: 0xff3030 });

export class World {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group(); scene.add(this.root);
    this.region = null; this.index = null; this.tiles = new Map(); this.loading = new Map();
    this.radius = 620; this.fallback = false;
    this.listeners = [];
  }
  async init() {
    try {
      const r = await fetch(`${BASE}world/index.json`, { cache: 'no-cache' });
      if (!r.ok) throw new Error(r.status);
      this.index = await r.json();
    } catch { this.index = null; this.fallback = true; }
    return this.index;
  }
  setRegion(reg) {
    if (this.region === reg) return;
    this.clear();
    this.region = reg;
    this.regionInfo = this.index?.regions?.[reg] ?? null;
    this.base = this.regionInfo?.base ?? 0;
  }
  clear() {
    for (const t of this.tiles.values()) this.disposeTile(t);
    this.tiles.clear(); this.loading.clear();
  }
  // world <-> local: local (x east, n north) => world (x, y, -n)
  hasTile(i, j) { return !!this.regionInfo?.tiles?.[tileKey(i, j)] !== undefined && this.regionInfo?.tiles && tileKey(i, j) in this.regionInfo.tiles; }

  update(px, pz, budget = 2) {
    if (!this.region) return;
    const n = -pz;
    const [ci, cj] = tileOf(px, n);
    const r = Math.ceil(this.radius / TILE);
    const want = [];
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      const cx = (i + 0.5) * TILE, cn = (j + 0.5) * TILE;
      const d = Math.hypot(cx - px, cn - n);
      if (d < this.radius + TILE * 0.71) want.push([d, i, j]);
    }
    want.sort((a, b) => a[0] - b[0]);
    const keep = new Set(want.map(([, i, j]) => tileKey(i, j)));
    for (const [k, t] of this.tiles) if (!keep.has(k) && Math.hypot((t.i + 0.5) * TILE - px, (t.j + 0.5) * TILE - n) > this.radius + TILE * 1.6) { this.disposeTile(t); this.tiles.delete(k); }
    let started = 0;
    for (const [, i, j] of want) {
      const k = tileKey(i, j);
      if (this.tiles.has(k) || this.loading.has(k)) continue;
      if (started >= budget) break;
      started++;
      const p = this.loadTile(i, j).then((t) => { this.loading.delete(k); if (t && this.region) { this.tiles.set(k, t); this.root.add(t.group); this.listeners.forEach((f) => f(t)); } }).catch((e) => { console.warn('tile', k, e); this.loading.delete(k); });
      this.loading.set(k, p);
    }
  }
  pending() { return this.loading.size; }
  async ready(px, pz, timeoutMs = 15000) {
    const t0 = performance.now();
    for (;;) {
      this.update(px, pz, 6);
      const near = [...this.tiles.values()].some((t) => t.i === tileOf(px, -pz)[0] && t.j === tileOf(px, -pz)[1]);
      if ((near && this.loading.size === 0) || performance.now() - t0 > timeoutMs) return;
      await new Promise((r) => setTimeout(r, 60));
    }
  }

  async loadTile(i, j) {
    const k = tileKey(i, j);
    const reg = this.region;
    let data = null, bin = null;
    const inIndex = this.regionInfo && k in this.regionInfo.tiles;
    if (inIndex) {
      const r = await fetch(`${BASE}world/${reg}/${k}.json`);
      if (r.ok) data = await r.json();
      if (data?.bld) { const rb = await fetch(`${BASE}world/${reg}/${k}.bin`); if (rb.ok) bin = await rb.arrayBuffer(); }
    }
    if (reg !== this.region) return null;
    if (!data) {
      // no real data here: soft green outskirts (or a sample town when the whole map is missing)
      data = this.fallback ? fakeTile(i, j) : emptyTile(i, j);
    }
    return buildTile(data, bin, i, j, this.base, reg);
  }
  disposeTile(t) {
    t.group.traverse((o) => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); if (o.material?.map && o.userData.ownMap) o.material.map.dispose(); if (o.userData.ownMat) o.material.dispose(); });
    this.root.remove(t.group);
  }
  tileAt(x, z) { return this.tiles.get(tileKey(...tileOf(x, -z))); }
  groundAt(x, z) {
    const t = this.tileAt(x, z); if (!t) return this._lastGround ?? 0;
    return (this._lastGround = t.ground(x, -z));
  }
  blocked(x, z) { const t = this.tileAt(x, z); return t ? t.blocked(x, -z) : false; }
  nearbyPois(x, z, r = 60) {
    const out = [];
    for (const t of this.tiles.values()) for (const p of t.data.pois ?? []) { const d = Math.hypot(p.x - x, -p.n - z); if (d < r) out.push({ ...p, d }); }
    return out.sort((a, b) => a.d - b.d);
  }
  entrancesNear(x, z, r = 400) {
    const out = [];
    for (const t of this.tiles.values()) for (const e of t.data.ent ?? []) { const d = Math.hypot(e.x - x, -e.n - z); if (d < r) out.push({ ...e, d }); }
    return out.sort((a, b) => a.d - b.d);
  }
  animate(dt, camPos) {
    for (const t of this.tiles.values()) for (const a of t.anim) a(dt, camPos);
  }
}

// ---------------------------------------------------------------- tile building
function emptyTile(i, j) { return { i, j, base: null, roads: [], rails: [], water: [], green: [], pois: [], ent: [], stations: [], trees: [], lamps: [], vend: [], bus: [], aerial: [], elev: null, bld: null, empty: 1 }; }

function buildTile(data, bin, i, j, regionBase, reg) {
  const group = new THREE.Group();
  group.name = `tile ${i}_${j}`;
  const ox = i * TILE, on = j * TILE;
  const tb = data.base ?? regionBase;
  const yoff = tb - regionBase;
  const elev = data.elev; // dm relative to tile base
  const ground = (x, n) => {
    if (!elev) return yoff;
    const fx = THREE.MathUtils.clamp(((x - ox) / TILE) * (G - 1), 0, G - 1.001), fy = THREE.MathUtils.clamp(((n - on) / TILE) * (G - 1), 0, G - 1.001);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    const v = (a, b) => elev[b * G + a] / 10;
    return yoff + (v(x0, y0) * (1 - tx) + v(x0 + 1, y0) * tx) * (1 - ty) + (v(x0, y0 + 1) * (1 - tx) + v(x0 + 1, y0 + 1) * tx) * ty;
  };
  const anim = [];
  const seedR = rand(hashStr(`${reg}${i}_${j}`));

  // ---- terrain
  {
    const geo = new THREE.PlaneGeometry(TILE, TILE, G - 1, G - 1);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let q = 0; q < p.count; q++) {
      const x = p.getX(q) + ox + TILE / 2, z = p.getZ(q) - on - TILE / 2;
      p.setXYZ(q, x, ground(x, -z) - 0.05, z);
    }
    upNormals(geo);
    const groundMat = data.empty ? mats.grass : mats.ground;
    const m = new THREE.Mesh(geo, groundMat); m.receiveShadow = false;
    group.add(m);
  }

  // ---- polygons (parks, water, plazas)
  const polyMesh = (items, mat, lift) => {
    const pos = [], idx = []; let V = 0;
    for (const it of items) {
      const p = it.p, t = it.t; if (!t?.length) continue;
      for (let q = 0; q < p.length; q += 2) pos.push(p[q], ground(p[q], p[q + 1]) + lift, -p[q + 1]);
      for (let q = 0; q < t.length; q += 3) idx.push(V + t[q], V + t[q + 2], V + t[q + 1]);
      V += p.length / 2;
    }
    if (!V) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); upNormals(g);
    const m = new THREE.Mesh(g, mat); group.add(m); return m;
  };
  const byKind = (k) => (data.green ?? []).filter((g) => g.k === k);
  polyMesh([...byKind('park'), ...byKind('pitch'), ...byKind('cemetery')], mats.grass, 0.04);
  polyMesh(byKind('forest'), mats.forest, 0.05);
  polyMesh([...byKind('temple'), ...byKind('plaza')], mats.temple, 0.03);
  polyMesh(byKind('platform'), mats.platform, 0.9);
  polyMesh(byKind('parking'), mats.parking, 0.03);
  const water = polyMesh(data.water ?? [], mats.water, -0.25);
  if (water) water.userData.water = true;

  // ---- roads as ribbons
  const ribbons = { road: [], roadMajor: [], walk: [], water: [] };
  const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link']);
  const FOOT = new Set(['footway', 'path', 'steps', 'pedestrian', 'cycleway', 'corridor', 'track']);
  for (const r of data.roads ?? []) {
    const kind = r.c === 'water' ? 'water' : FOOT.has(r.c) ? 'walk' : MAJOR.has(r.c) ? 'roadMajor' : 'road';
    ribbons[kind].push(r);
    if (kind === 'roadMajor' || r.c === 'secondary' || r.c === 'tertiary') ribbons.walk.push({ ...r, w: r.w + 4.5, under: 1 }); // sidewalks
  }
  const ribbonMesh = (list, mat, lift) => {
    const pos = [], idx = []; let V = 0;
    for (const r of list) {
      const p = r.p; const w = (r.w || 4) / 2;
      const bridge = r.b ? 6 : 0;
      for (let q = 0; q + 3 < p.length; q += 2) {
        const x1 = p[q], n1 = p[q + 1], x2 = p[q + 2], n2 = p[q + 3];
        const dx = x2 - x1, dn = n2 - n1, L = Math.hypot(dx, dn); if (L < 0.01) continue;
        const nx = (-dn / L) * w, nn = (dx / L) * w;
        const y1 = ground(x1, n1) + lift + bridge, y2 = ground(x2, n2) + lift + bridge;
        pos.push(x1 + nx, y1, -(n1 + nn), x1 - nx, y1, -(n1 - nn), x2 + nx, y2, -(n2 + nn), x2 - nx, y2, -(n2 - nn));
        idx.push(V, V + 2, V + 1, V + 1, V + 2, V + 3);
        V += 4;
        // round joint
        if (q + 5 < p.length) {
          const seg = 6;
          const c = V; pos.push(x2, y2, -n2); V++;
          for (let s = 0; s <= seg; s++) { const a = (s / seg) * Math.PI * 2; pos.push(x2 + Math.cos(a) * w, y2, -(n2 + Math.sin(a) * w)); }
          for (let s = 0; s < seg; s++) idx.push(c, c + 1 + s + 1, c + 1 + s);
          V += seg + 1;
        }
      }
    }
    if (!V) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); upNormals(g);
    group.add(new THREE.Mesh(g, mat));
  };
  ribbonMesh(ribbons.walk, mats.walk, 0.06);
  ribbonMesh(ribbons.road, mats.road, 0.09);
  ribbonMesh(ribbons.roadMajor, mats.roadMajor, 0.1);
  ribbonMesh(ribbons.water, mats.water, -0.2);
  // centre dashes on major roads
  {
    const pos = [], idx = []; let V = 0;
    for (const r of ribbons.roadMajor) {
      const p = r.p; let acc = 0;
      for (let q = 0; q + 3 < p.length; q += 2) {
        const x1 = p[q], n1 = p[q + 1], x2 = p[q + 2], n2 = p[q + 3]; const L = Math.hypot(x2 - x1, n2 - n1); if (L < 0.1) continue;
        const ux = (x2 - x1) / L, un = (n2 - n1) / L;
        for (let s = (6 - (acc % 6)) % 6; s + 3 < L; s += 6) {
          const ax = x1 + ux * s, an = n1 + un * s, bx = ax + ux * 3, bn = an + un * 3;
          const y = ground(ax, an) + 0.12 + (r.b ? 6 : 0), wx = -un * 0.12, wn = ux * 0.12;
          pos.push(ax + wx, y, -(an + wn), ax - wx, y, -(an - wn), bx + wx, y, -(bn + wn), bx - wx, y, -(bn - wn));
          idx.push(V, V + 2, V + 1, V + 1, V + 2, V + 3); V += 4;
        }
        acc += L;
      }
    }
    if (V) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); group.add(new THREE.Mesh(g, mats.stripe)); }
  }

  // ---- zebra crossings (OSM crossing nodes, striped across the nearest road)
  if (data.cross?.length) {
    const pos = [], idx = []; let V = 0;
    const segs = [];
    for (const r of [...ribbons.road, ...ribbons.roadMajor]) { const p = r.p; for (let q = 0; q + 3 < p.length; q += 2) segs.push([p[q], p[q + 1], p[q + 2], p[q + 3], r.w || 5, r.b]); }
    for (const [cx, cn] of data.cross) {
      let best = null, bd = 14;
      for (const sg of segs) {
        const [x1, n1, x2, n2] = sg; const dx = x2 - x1, dn = n2 - n1, L2 = dx * dx + dn * dn; if (L2 < 0.01) continue;
        const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cn - n1) * dn) / L2)); const d = Math.hypot(x1 + dx * t - cx, n1 + dn * t - cn);
        if (d < bd) { bd = d; best = { sg, px: x1 + dx * t, pn: n1 + dn * t }; }
      }
      if (!best || best.sg[5]) continue;
      const [x1, n1, x2, n2, w] = best.sg; const L = Math.hypot(x2 - x1, n2 - n1); const ux = (x2 - x1) / L, un = (n2 - n1) / L; const vx = -un, vn = ux;
      const half = w / 2 - 0.3;
      for (let k = -3; k <= 3; k++) {
        const ox2 = best.px + ux * k * 0.95, on2 = best.pn + un * k * 0.95; const y = ground(ox2, on2) + 0.14;
        const a = [ox2 - vx * half - ux * 0.25, on2 - vn * half - un * 0.25], b = [ox2 + vx * half - ux * 0.25, on2 + vn * half - un * 0.25], c = [ox2 + vx * half + ux * 0.25, on2 + vn * half + un * 0.25], d = [ox2 - vx * half + ux * 0.25, on2 - vn * half + un * 0.25];
        pos.push(a[0], y, -a[1], b[0], y, -b[1], c[0], y, -c[1], d[0], y, -d[1]); idx.push(V, V + 1, V + 2, V, V + 2, V + 3); V += 4;
      }
    }
    if (V) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); group.add(new THREE.Mesh(g, mats.stripe)); }
  }

  // ---- rail
  {
    const pos = [], idx = []; let V = 0; const pil = [];
    for (const r of data.rails ?? []) {
      if (['platform'].includes(r.c)) continue;
      const p = r.p; const lift = r.b ? 7 : 0.15; const w = 1.6;
      for (let q = 0; q + 3 < p.length; q += 2) {
        const x1 = p[q], n1 = p[q + 1], x2 = p[q + 2], n2 = p[q + 3], L = Math.hypot(x2 - x1, n2 - n1); if (L < 0.05) continue;
        const nx = (-(n2 - n1) / L) * w, nn = ((x2 - x1) / L) * w;
        const y1 = ground(x1, n1) + lift, y2 = ground(x2, n2) + lift;
        pos.push(x1 + nx, y1, -(n1 + nn), x1 - nx, y1, -(n1 - nn), x2 + nx, y2, -(n2 + nn), x2 - nx, y2, -(n2 - nn));
        idx.push(V, V + 2, V + 1, V + 1, V + 2, V + 3); V += 4;
        if (r.b && L > 1) for (let s = 0; s < L; s += 22) pil.push([x1 + ((x2 - x1) * s) / L, n1 + ((n2 - n1) * s) / L, y1]);
      }
    }
    if (V) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new THREE.Mesh(g, mats.rail); group.add(m);
      if (pil.length) {
        const pg = new THREE.BoxGeometry(1.2, 1, 1.2).translate(0, 0.5, 0);
        const im = new THREE.InstancedMesh(pg, mats.pillar, pil.length);
        const M = new THREE.Matrix4();
        pil.forEach(([x, n, y], q) => { const gy = ground(x, n); M.makeScale(1, Math.max(0.5, y - gy), 1).setPosition(x, gy, -n); im.setMatrixAt(q, M); });
        group.add(im);
      }
      // a train now and then
      const longest = (data.rails ?? []).filter((r) => r.c !== 'platform').sort((a, b) => b.p.length - a.p.length)[0];
      if (longest && longest.p.length >= 4) addTrain(group, anim, longest, ground, seedR);
    }
  }

  // ---- buildings
  let blockedGrid = null;
  if (data.bld && bin) {
    const { V, I, meta } = data.bld;
    const posI = new Int16Array(bin, 0, V * 3);
    const off = Math.ceil((V * 3 * 2) / 4) * 4;
    const idxA = data.bld.i32 ? new Uint32Array(bin, off, I) : new Uint16Array(bin, off, I);
    // indexed geometry; faceted look comes from flatShading (screen-space normals), so vertices stay shared
    const pos = new Float32Array(V * 3), col = new Float32Array(V * 3), seed = new Float32Array(V);
    for (let v = 0; v < V; v++) { pos[v * 3] = posI[v * 3] / 50 + ox; pos[v * 3 + 1] = posI[v * 3 + 1] / 50 + yoff; pos[v * 3 + 2] = -(posI[v * 3 + 2] / 50 + on); }
    const pal = reg === 'kyoto' ? PALETTE.kyoto : reg === 'hakone' ? PALETTE.hakone : PALETTE.walls;
    blockedGrid = new Uint8Array(CN * CN);
    const c = new THREE.Color();
    const tri = new Float32Array(9);
    for (const [vs, vc, is, ic, hdm] of meta) {
      const h = hdm / 10;
      const s = hashStr(`${i}_${j}_${is}`);
      const tall = h > 45;
      c.set((tall ? PALETTE.tall : pal)[Math.floor(s * (tall ? PALETTE.tall.length : pal.length))]);
      if (s > 0.93 && h < 30) c.set([0xe8323c, 0x3a7bd5, 0xffc83d, 0x3fb34f][Math.floor(s * 997) % 4]).lerp(new THREE.Color(0xffffff), 0.35);
      for (let v = vs; v < vs + vc; v++) { col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b; seed[v] = s; }
      if (h > 2.2) for (let q = is; q < is + ic; q += 3) {
        for (let k = 0; k < 3; k++) { const v = idxA[q + k]; tri[k * 3] = pos[v * 3]; tri[k * 3 + 1] = pos[v * 3 + 1]; tri[k * 3 + 2] = pos[v * 3 + 2]; }
        rasterTri(blockedGrid, tri, 0, ox, on);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    g.setIndex(new THREE.BufferAttribute(idxA, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mats.bld);
    group.add(m);
  }

  // ---- sample-town boxes (only when the real map is missing)
  if (data.fakeBlds) {
    const pos = [], col = [], seed = [];
    blockedGrid = new Uint8Array(CN * CN);
    const c = new THREE.Color();
    for (const b of data.fakeBlds) {
      const g0 = ground(b.x, b.n), s = b.s;
      c.set(PALETTE.walls[Math.floor(s * PALETTE.walls.length)]);
      const X = [b.x - b.w / 2, b.x + b.w / 2], N = [b.n - b.d / 2, b.n + b.d / 2], Y = [g0, g0 + b.h];
      const v = (i, j, k) => [X[i], Y[j], -N[k]];
      const quads = [[v(0,0,0), v(1,0,0), v(1,1,0), v(0,1,0)], [v(1,0,1), v(0,0,1), v(0,1,1), v(1,1,1)], [v(0,0,1), v(0,0,0), v(0,1,0), v(0,1,1)], [v(1,0,0), v(1,0,1), v(1,1,1), v(1,1,0)], [v(0,1,0), v(1,1,0), v(1,1,1), v(0,1,1)]];
      for (const q of quads) for (const t of [[0, 1, 2], [0, 2, 3]]) for (const k of t) { pos.push(...q[k]); col.push(c.r, c.g, c.b); seed.push(s); }
      for (let gx = Math.floor((X[0] - ox) / CELL); gx <= Math.floor((X[1] - ox) / CELL); gx++) for (let gn = Math.floor((N[0] - on) / CELL); gn <= Math.floor((N[1] - on) / CELL); gn++) if (gx >= 0 && gn >= 0 && gx < CN && gn < CN) blockedGrid[gn * CN + gx] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
    g.computeVertexNormals(); group.add(new THREE.Mesh(g, mats.bld));
  }

  // ---- props
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
  const free = (x, n) => !blockedGrid || !isBlocked(blockedGrid, x, n, ox, on);
  // trees: mapped + parks
  const trees = (data.trees ?? []).filter(([x, n]) => free(x, n)).slice(0, 400);
  for (const gp of data.green ?? []) {
    if (!['park', 'forest', 'temple', 'cemetery'].includes(gp.k)) continue;
    const p = gp.p; let minx = Infinity, maxx = -Infinity, minn = Infinity, maxn = -Infinity;
    for (let q = 0; q < p.length; q += 2) { minx = Math.min(minx, p[q]); maxx = Math.max(maxx, p[q]); minn = Math.min(minn, p[q + 1]); maxn = Math.max(maxn, p[q + 1]); }
    minx = Math.max(minx, ox); maxx = Math.min(maxx, ox + TILE); minn = Math.max(minn, on); maxn = Math.min(maxn, on + TILE);
    const area = Math.max(0, maxx - minx) * Math.max(0, maxn - minn);
    const dens = gp.k === 'forest' ? 1 / 70 : gp.k === 'temple' ? 1 / 400 : 1 / 160;
    const cnt = Math.min(160, Math.floor(area * dens));
    const ring = []; for (let q = 0; q < p.length; q += 2) ring.push([p[q], p[q + 1]]);
    for (let s = 0; s < cnt; s++) { const x = minx + seedR() * (maxx - minx), n = minn + seedR() * (maxn - minn); if (pointIn(ring, x, n) && free(x, n)) trees.push([x, n]); }
  }
  if (trees.length) {
    const tr = new THREE.InstancedMesh(PG.trunk, mats.trunk, trees.length);
    const cr = new THREE.InstancedMesh(PG.crown, mats.leaf, trees.length);
    const cr2 = new THREE.InstancedMesh(PG.crown2, mats.leaf2, trees.length);
    trees.forEach(([x, n], q) => {
      const s = 0.75 + seedR() * 0.6; S.set(s, s, s); Q.setFromAxisAngle(P.set(0, 1, 0), seedR() * 6.28);
      M.compose(P.set(x, ground(x, n), -n), Q, S);
      tr.setMatrixAt(q, M); cr.setMatrixAt(q, M); cr2.setMatrixAt(q, M);
    });
    group.add(tr, cr, cr2);
    // December: fairy lights in some street trees, on after dark
    const pts = [], cols = [];
    const palettes = [[1, 0.85, 0.45], [0.55, 0.75, 1], [1, 1, 1]];
    trees.forEach(([x, n], q) => {
      if (seedR() > 0.35) return;
      const pal = palettes[q % 3]; const y0 = ground(x, n);
      for (let k = 0; k < 40; k++) { const a = seedR() * 6.28, r = 1.2 + seedR() * 0.7, h = 2.4 + seedR() * 2.6; pts.push(x + Math.cos(a) * r, y0 + h, -n + Math.sin(a) * r); cols.push(...pal); }
    });
    if (pts.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      const fl = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.28, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      fl.userData.ownMat = true; fl.userData.overlay = true; group.add(fl);
      anim.push(() => { fl.visible = shared.night.value > 0.35; });
    }
  }
  // street lamps: mapped, plus along roads every ~35 m
  const lamps = [...(data.lamps ?? [])];
  for (const r of [...ribbons.road, ...ribbons.roadMajor]) {
    const p = r.p; let acc = 0; const w = (r.w || 5) / 2 + 1.2;
    for (let q = 0; q + 3 < p.length; q += 2) {
      const L = Math.hypot(p[q + 2] - p[q], p[q + 3] - p[q + 1]); if (L < 0.1) continue;
      for (let s = 35 - (acc % 35); s < L; s += 35) {
        const ux = (p[q + 2] - p[q]) / L, un = (p[q + 3] - p[q + 1]) / L, side = (Math.floor((acc + s) / 35) % 2) ? 1 : -1;
        const x = p[q] + ux * s - un * w * side, n = p[q + 1] + un * s + ux * w * side;
        if (x >= ox && x < ox + TILE && n >= on && n < on + TILE && free(x, n)) lamps.push([x, n]);
      }
      acc += L;
    }
  }
  if (lamps.length) {
    const L = lamps.slice(0, 260);
    const po = new THREE.InstancedMesh(PG.pole, mats.pole, L.length), he = new THREE.InstancedMesh(PG.lamp, mats.lampHead, L.length);
    L.forEach(([x, n], q) => { M.makeTranslation(x, ground(x, n), -n); po.setMatrixAt(q, M); he.setMatrixAt(q, M); });
    group.add(po, he);
    anim.push(() => { he.material.color.setScalar(0.75 + shared.night.value * 0.6); });
  }
  // vending machines: mapped, plus a few on side streets (it's Japan)
  const vend = [...(data.vend ?? [])];
  for (const r of ribbons.road) {
    if (vend.length > 26) break;
    const p = r.p; if (p.length < 4 || seedR() > 0.35) continue;
    const q = Math.floor(seedR() * (p.length / 2 - 1)) * 2; const L = Math.hypot(p[q + 2] - p[q], p[q + 3] - p[q + 1]); if (L < 4) continue;
    const ux = (p[q + 2] - p[q]) / L, un = (p[q + 3] - p[q + 1]) / L, w = (r.w || 5) / 2 + 0.9;
    const x = p[q] + ux * L * 0.5 - un * w, n = p[q + 1] + un * L * 0.5 + ux * w;
    if (x >= ox && x < ox + TILE && n >= on && n < on + TILE && free(x, n)) vend.push([x, n, Math.atan2(-un, ux)]);
  }
  if (vend.length) {
    const bodyIm = new THREE.InstancedMesh(PG.vend, mats.vend, vend.length);
    const faceIm = new THREE.InstancedMesh(PG.vendFace, mats.vendGlow, vend.length);
    vend.forEach(([x, n, rot = 0], q) => { Q.setFromAxisAngle(P.set(0, 1, 0), rot); M.compose(P.set(x, ground(x, n), -n), Q, S.set(1, 1, 1)); bodyIm.setMatrixAt(q, M); faceIm.setMatrixAt(q, M); bodyIm.setColorAt(q, new THREE.Color([0xf2f2f2, 0xe8323c, 0x2f6fd0, 0x3fb34f][q % 4])); });
    bodyIm.userData.overlay = faceIm.userData.overlay = true;
    group.add(bodyIm, faceIm);
  }
  // traffic signals
  if (data.sig?.length) {
    const L = data.sig.slice(0, 80);
    const po = new THREE.InstancedMesh(PG.pole, mats.pole, L.length), bx = new THREE.InstancedMesh(PG.sigBox, mats.sigBox, L.length), li = new THREE.InstancedMesh(PG.sigLight, mats.sigGreen, L.length);
    L.forEach(([x, n], q) => { M.makeTranslation(x + 3, ground(x + 3, n), -n); po.setMatrixAt(q, M); bx.setMatrixAt(q, M); li.setMatrixAt(q, M); });
    group.add(po, bx, li);
    let tt = Math.random() * 20;
    anim.push((dt) => { tt += dt; const green = tt % 24 < 14; li.material = green ? mats.sigGreen : (tt % 24 < 17 ? mats.sigYellow : mats.sigRed); });
  }
  // station exits
  for (const e of data.ent ?? []) { const ex = stationExit(e, ground); ex.userData.overlay = true; group.add(ex); }
  // shop and place signs
  const signs = signBoard(data.pois ?? [], ground, seedR, free);
  if (signs) { signs.userData.overlay = true; group.add(signs); }

  return {
    i, j, data, group, anim, ground,
    blocked: (x, n) => (blockedGrid ? isBlocked(blockedGrid, x, n, ox, on) : false),
  };
}

function upNormals(g) { const n = new Float32Array(g.attributes.position.count * 3); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); }
function rasterTri(grid, pos, q, ox, on) {
  const ax = (pos[q * 3] - ox) / CELL, an = (-pos[q * 3 + 2] - on) / CELL;
  const bx = (pos[q * 3 + 3] - ox) / CELL, bn = (-pos[q * 3 + 5] - on) / CELL;
  const cx = (pos[q * 3 + 6] - ox) / CELL, cn = (-pos[q * 3 + 8] - on) / CELL;
  const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxx = Math.min(CN - 1, Math.floor(Math.max(ax, bx, cx)));
  const minn = Math.max(0, Math.floor(Math.min(an, bn, cn))), maxn = Math.min(CN - 1, Math.floor(Math.max(an, bn, cn)));
  if (maxx < minx || maxn < minn || maxx - minx > 150 || maxn - minn > 150) return;
  const area = (bx - ax) * (cn - an) - (cx - ax) * (bn - an);
  if (Math.abs(area) < 0.05) { // a wall seen from above: mark its longest edge
    const e = [[ax, an, bx, bn], [bx, bn, cx, cn], [cx, cn, ax, an]].sort((p, r) => Math.hypot(r[2] - r[0], r[3] - r[1]) - Math.hypot(p[2] - p[0], p[3] - p[1]))[0];
    const L = Math.hypot(e[2] - e[0], e[3] - e[1]); if (L < 0.3) return;
    for (let t = 0; t <= 1; t += 0.5 / L) { const x = Math.floor(e[0] + (e[2] - e[0]) * t), n = Math.floor(e[1] + (e[3] - e[1]) * t); if (x >= 0 && x < CN && n >= 0 && n < CN) grid[n * CN + x] = 1; }
    return;
  }
  const sg = Math.sign(area);
  const l0 = Math.hypot(bx - ax, bn - an), l1 = Math.hypot(cx - bx, cn - bn), l2 = Math.hypot(ax - cx, an - cn);
  for (let n = minn; n <= maxn; n++) for (let x = minx; x <= maxx; x++) {
    const px = x + 0.5, pn = n + 0.5;
    const d0 = (sg * ((bx - ax) * (pn - an) - (bn - an) * (px - ax))) / l0;
    const d1 = (sg * ((cx - bx) * (pn - bn) - (cn - bn) * (px - bx))) / l1;
    const d2 = (sg * ((ax - cx) * (pn - cn) - (an - cn) * (px - cx))) / l2;
    if (d0 >= -0.35 && d1 >= -0.35 && d2 >= -0.35) grid[n * CN + x] = 1;
  }
}
function isBlocked(grid, x, n, ox, on) {
  const gx = Math.floor((x - ox) / CELL), gn = Math.floor((n - on) / CELL);
  if (gx < 0 || gn < 0 || gx >= CN || gn >= CN) return false;
  return grid[gn * CN + gx] === 1;
}
function pointIn(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------- station exit prop
const exitTexCache = new Map();
function exitTexture(ref, name) {
  const key = ref + '|' + name;
  if (exitTexCache.has(key)) return exitTexCache.get(key);
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#ffd400'; x.fillRect(0, 0, 256, 128);
  x.fillStyle = '#15121a'; x.fillRect(0, 0, 70, 128);
  x.fillStyle = '#fff'; x.font = '900 44px "Zen Maru Gothic", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(ref ? String(ref).slice(0, 3) : '出', 35, 64);
  x.fillStyle = '#15121a'; x.font = '900 34px "Zen Maru Gothic", sans-serif';
  x.fillText('出口 EXIT', 163, 42);
  x.font = '700 22px "Zen Maru Gothic", sans-serif';
  x.fillText((name || '駅').slice(0, 10), 163, 90);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  exitTexCache.set(key, t);
  return t;
}
function stationExit(e, ground) {
  const g = new THREE.Group();
  const y = ground(e.x, e.n);
  g.position.set(e.x, y, -e.n);
  const box = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, 4), mats.entrance); box.position.y = 1.3; g.add(box);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.25, 4.4), mats.entranceRoof); roof.position.y = 2.7; g.add(roof);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), glowMaterial(exitTexture(e.ref, e.ja || e.name)));
  sign.position.set(0, 3.5, 0); sign.userData.billboard = true; sign.userData.ownMat = true; g.add(sign);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.8), mats.pole); pole.position.y = 3; g.add(pole);
  g.userData.exit = e;
  return g;
}

// ---------------------------------------------------------------- shop signs (one atlas per tile)
const KIND_COL = { restaurant: '#e8323c', fast_food: '#ff8a3d', cafe: '#8a5a33', bar: '#7a3ad5', pub: '#7a3ad5', karaoke_box: '#d63aa0', nightclub: '#5a2ad5', place_of_worship: '#c8102e', shrine: '#c8102e' };
function signBoard(pois, ground, rnd, free) {
  const list = pois.filter((p) => p.ja && p.ja.length <= 14 && free(p.x, p.n)).slice(0, 28);
  if (!list.length) return null;
  const W = 96, H = 384, cols = 7;
  const c = document.createElement('canvas'); c.width = W * cols; c.height = H * Math.ceil(list.length / cols);
  const x = c.getContext('2d');
  list.forEach((p, q) => {
    const cx = (q % cols) * W, cy = Math.floor(q / cols) * H;
    const bg = KIND_COL[p.kind] || ['#2f6fd0', '#3fb34f', '#15121a', '#e8323c', '#ff8a3d'][Math.floor(rnd() * 5)];
    x.fillStyle = bg; roundRect(x, cx + 6, cy + 6, W - 12, H - 12, 14); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 5; roundRect(x, cx + 14, cy + 14, W - 28, H - 28, 10); x.stroke();
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const chars = [...p.ja].slice(0, 9);
    const fs = Math.min(52, Math.floor((H - 60) / Math.max(chars.length, 4)));
    x.font = `900 ${fs}px "Zen Maru Gothic", "Hiragino Sans", sans-serif`;
    chars.forEach((ch, k) => x.fillText(ch, cx + W / 2, cy + 36 + fs / 2 + k * fs));
  });
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const g = new THREE.Group();
  const mat = glowMaterial(tex);
  list.forEach((p, q) => {
    const geo = new THREE.PlaneGeometry(1.1, 4.4);
    const uv = geo.attributes.uv;
    const u0 = (q % cols) / cols, u1 = u0 + 1 / cols, rows = Math.ceil(list.length / cols);
    const v1 = 1 - Math.floor(q / cols) / rows, v0 = v1 - 1 / rows;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) ? u1 : u0, uv.getY(k) ? v1 : v0);
    const m = new THREE.Mesh(geo, mat);
    const y = ground(p.x, p.n);
    m.position.set(p.x, y + 4.4 + (q % 3) * 0.4, -p.n);
    m.userData.billboard = true;
    g.add(m);
    const pole = new THREE.Mesh(PG.pole, mats.pole); pole.userData.shared = true; pole.position.set(p.x, y, -p.n); pole.scale.y = 0.45; g.add(pole);
  });
  g.children[0].userData.ownMap = true; g.children[0].userData.ownMat = true;
  return g;
}
function roundRect(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }

// ---------------------------------------------------------------- passing trains
function addTrain(group, anim, rail, ground, rnd) {
  const p = rail.p; const pts = [];
  for (let q = 0; q < p.length; q += 2) pts.push(new THREE.Vector3(p[q], ground(p[q], p[q + 1]) + (rail.b ? 7 : 0.15), -p[q + 1]));
  let total = 0; const segL = []; for (let q = 1; q < pts.length; q++) { const L = pts[q].distanceTo(pts[q - 1]); segL.push(L); total += L; }
  if (total < 120) return;
  const col = rail.col || ['#9ACD32', '#2288CC', '#E5171F', '#F15A22', '#3A7BD5'][Math.floor(rnd() * 5)];
  const train = new THREE.Group();
  const carMat = toon(0xeeeeee), stripeMat = toon(new THREE.Color(col)), winMat = new THREE.MeshBasicMaterial({ color: 0x3b4a66 });
  for (let k = 0; k < 4; k++) {
    const car = new THREE.Group();
    const b = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.2, 19.5), carMat); b.position.y = 2.0; car.add(b);
    const s = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.5, 19.6), stripeMat); s.position.y = 1.4; car.add(s);
    const w = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.9, 17), winMat); w.position.y = 2.6; car.add(w);
    car.userData.k = k; train.add(car);
  }
  train.traverse((o) => { o.userData.ownMat = false; });
  group.add(train);
  let t = rnd() * 200, speed = 16;
  const at = (d, out) => { d = ((d % total) + total) % total; for (let q = 0; q < segL.length; q++) { if (d <= segL[q]) return out.lerpVectors(pts[q], pts[q + 1], d / segL[q]); d -= segL[q]; } return out.copy(pts[pts.length - 1]); };
  const A = new THREE.Vector3(), B = new THREE.Vector3();
  const cycle = total + 600;
  anim.push((dt) => {
    t = (t + dt * speed) % cycle;
    const vis = t < total && !group.userData.real;
    train.visible = vis; if (!vis) return;
    train.children.forEach((car, k) => { const d = t - k * 20.5; if (d < 0) { car.visible = false; return; } car.visible = true; at(d, A); at(d + 1, B); car.position.copy(A); car.lookAt(B); });
  });
}

// ---------------------------------------------------------------- fallback town (only when real map data is unavailable)
function fakeTile(i, j) {
  const rnd = rand(hashStr(`fake${i}_${j}`));
  const ox = i * TILE, on = j * TILE;
  const roads = [], green = [];
  for (let k = 0; k <= TILE; k += 80) {
    roads.push({ c: k % 160 === 0 ? 'secondary' : 'residential', w: k % 160 === 0 ? 10 : 5, p: [ox + k, on, ox + k, on + TILE] });
    roads.push({ c: k % 160 === 0 ? 'secondary' : 'residential', w: k % 160 === 0 ? 10 : 5, p: [ox, on + k, ox + TILE, on + k] });
  }
  const fakeBlds = [];
  for (let bx = 0; bx < TILE; bx += 80) for (let bn = 0; bn < TILE; bn += 80) {
    if (rnd() < 0.12) { green.push({ k: 'park', p: [ox + bx + 8, on + bn + 8, ox + bx + 72, on + bn + 8, ox + bx + 72, on + bn + 72, ox + bx + 8, on + bn + 72], t: [0, 1, 2, 0, 2, 3] }); continue; }
    for (let k = 0; k < 6; k++) {
      const w = 10 + rnd() * 14, d = 10 + rnd() * 14;
      fakeBlds.push({ x: ox + bx + 10 + w / 2 + (k % 3) * 20, n: on + bn + 10 + d / 2 + Math.floor(k / 3) * 30, w: Math.min(w, 18), d: Math.min(d, 26), h: 6 + rnd() * (rnd() > 0.85 ? 60 : 18), s: rnd() });
    }
  }
  return { i, j, base: null, roads, rails: [], water: [], green, pois: [], ent: [], stations: [], trees: [], lamps: [], vend: [], bus: [], aerial: [], elev: null, bld: null, fake: 1, fakeBlds };
}
