// v3
// Builds the walkable world for Tabi Walk from open data.
//   Buildings: Project PLATEAU 3D Tiles (MLIT Japan, CC BY 4.0), real LOD2 shapes where published,
//              OpenStreetMap footprints elsewhere (Nara).
//   Streets, rail, water, parks, station exits, shop names: OpenStreetMap via Overpass (ODbL).
//   Ground height: GSI elevation tiles (国土地理院 標高タイル).
// Output: public/world/index.json + public/world/<region>/<i>_<j>.json (+ .bin for building meshes).
// Runs in GitHub Actions (needs open internet). Usage: node tools/build-world.mjs [--only=tokyo] [--skip-plateau]

import fs from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import earcut from 'earcut';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder } from 'meshoptimizer';
import { DAYS, ST, dayStartOf } from '../src/data/trip.js';
import { osmBlock, haveOsmium, prepareBlocks } from './osm-local.mjs';
import { REGIONS, TILE, regionOf, toLocal, toLatLng, haversine, tileOf, tileKey, ecefToGeodetic } from '../src/lib/geo.js';

const OUT = 'public/world';
const QV = 'q2'; // bump when the Overpass query changes so cached answers are not reused
const CACHE = '.cache';
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const report = { started: new Date().toISOString(), warnings: [], regions: {}, snaps: [], legs: 0 };
const GHA = !!process.env.GITHUB_ACTIONS;
const warn = (m) => { console.warn('WARN', m); report.warnings.push(m); };
const notice = (m) => { console.log(GHA ? `::notice::${m}` : m); };
const UA = 'tabi-walk/0.1 (github.com/jjahn-source/tabi-walk; trip game world builder)';

// ------------------------------------------------------------------ fetch with cache + retries
async function cached(key, fn) {
  const file = path.join(CACHE, key.replace(/[^a-z0-9._-]/gi, '_').slice(0, 180));
  try { return await fs.readFile(file); } catch {}
  const buf = await fn();
  await fs.mkdir(CACHE, { recursive: true });
  await fs.writeFile(file, buf);
  return buf;
}
async function get(url, opts = {}, tries = 4) {
  if (args.offline) throw new Error('offline');
  let last;
  for (let t = 0; t < tries; t++) {
    try {
      const res = await fetch(url, { ...opts, headers: { 'User-Agent': UA, Accept: '*/*', ...(opts.headers || {}) }, signal: AbortSignal.timeout(opts.timeout ?? 240000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} ${url.slice(0, 120)}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) { last = e; await sleep(2000 * (t + 1) ** 2); }
  }
  throw last;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

// ------------------------------------------------------------------ 1. plan: which tiles, which walks
const points = []; // {lat,lng,kind,id,name}
const walks = [];  // {id, from:{lat,lng}, to:{lat,lng}, fromHint, toHint}
for (const d of DAYS) {
  // each team walks from its own previous stop; the first stop of the day starts at the stay
  const start = { ...dayStartOf(d.date), id: null };
  const prevBy = { crew: start, john: start };
  for (const s of d.stops) {
    const teams = s.who ? [s.who] : ['crew', 'john'];
    const prev = prevBy[teams[0]];
    points.push({ id: s.id, lat: s.lat, lng: s.lng, kind: 'stop', name: s.name, ja: s.ja, osm: s.osm });
    const rides = s.go?.rides ?? [];
    for (const r of rides) for (const p of [r.from, r.to]) if (p?.lat) points.push({ id: `${s.id}:${p.name}`, lat: p.lat, lng: p.lng, kind: 'station', name: p.name, ja: p.ja });
    const mode = s.go?.mode;
    if (prev) {
      if (mode === 'walk') walks.push({ id: `${s.id}:walk`, from: prev, to: s, kind: 'walk' });
      else if (rides.length && !['flight', 'taxi'].includes(rides[0].line)) {
        const first = rides[0], last = rides[rides.length - 1];
        if (haversine(prev.lat, prev.lng, first.from.lat, first.from.lng) > 30) walks.push({ id: `${s.id}:access`, from: prev, to: first.from, kind: 'access', station: first.from, line: first.line });
        if (!['taxi'].includes(last.line) && haversine(last.to.lat, last.to.lng, s.lat, s.lng) > 30) walks.push({ id: `${s.id}:egress`, from: last.to, to: s, kind: 'egress', station: last.to, line: last.line });
      }
    }
    for (const t of teams) prevBy[t] = s;
  }
}
const need = {}; // region -> Set(tileKey)
function addTilesAround(lat, lng, radius) {
  const reg = regionOf(lat, lng); if (!reg) return;
  const [x, n] = toLocal(reg, lat, lng);
  need[reg] ??= new Set();
  const r = Math.ceil(radius / TILE);
  const [ci, cj] = tileOf(x, n);
  for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
    const cx = Math.max(i * TILE, Math.min(x, (i + 1) * TILE)), cn = Math.max(j * TILE, Math.min(n, (j + 1) * TILE));
    if (Math.hypot(cx - x, cn - n) <= radius) need[reg].add(tileKey(i, j));
  }
}
for (const p of points) addTilesAround(p.lat, p.lng, p.kind === 'stop' ? 330 : 260);
for (const w of walks) {
  const dist = haversine(w.from.lat, w.from.lng, w.to.lat, w.to.lng);
  const steps = Math.max(1, Math.ceil(dist / 60));
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    addTilesAround(w.from.lat + (w.to.lat - w.from.lat) * t, w.from.lng + (w.to.lng - w.from.lng) * t, 220);
  }
}
if (args.only) for (const k of Object.keys(need)) if (k !== args.only) delete need[k];
for (const [reg, set] of Object.entries(need)) console.log(`plan ${reg}: ${set.size} tiles`);

// group a region's tiles into rectangles for Overpass (connected components, split when big)
function components(set) {
  const left = new Set(set), comps = [];
  while (left.size) {
    const start = left.values().next().value; left.delete(start);
    const q = [start], comp = [start];
    while (q.length) {
      const [i, j] = q.pop().split('_').map(Number);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const k = tileKey(i + di, j + dj); if (left.has(k)) { left.delete(k); q.push(k); comp.push(k); }
      }
    }
    comps.push(comp);
  }
  // split big comps into 8x8-tile blocks
  const out = [];
  for (const c of comps) {
    const blocks = {};
    for (const k of c) { const [i, j] = k.split('_').map(Number); const b = `${Math.floor(i / 8)}_${Math.floor(j / 8)}`; (blocks[b] ??= []).push(k); }
    out.push(...Object.values(blocks));
  }
  return out;
}
function tilesBBox(reg, keys, pad = 30) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  for (const k of keys) { const [i, j] = k.split('_').map(Number); minx = Math.min(minx, i * TILE); maxx = Math.max(maxx, (i + 1) * TILE); miny = Math.min(miny, j * TILE); maxy = Math.max(maxy, (j + 1) * TILE); }
  const [s, w] = toLatLng(reg, minx - pad, miny - pad), [nn, e] = toLatLng(reg, maxx + pad, maxy + pad);
  return { s, w, n: nn, e, minx, miny, maxx, maxy };
}

// ------------------------------------------------------------------ 2. OpenStreetMap
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
async function overpass(q, key) {
  return JSON.parse(await cached(`osm_${key}.json`, async () => {
    let last;
    for (let round = 0; round < 3; round++) for (const ep of OVERPASS) {
      try {
        const buf = await get(ep, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, timeout: 300000 }, 1);
        if (!buf) throw new Error('404');
        const txt = buf.toString('utf8');
        if (!txt.trimStart().startsWith('{')) throw new Error('not json: ' + txt.slice(0, 200));
        const j = JSON.parse(txt);
        if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark)) throw new Error(j.remark);
        return buf;
      } catch (e) { last = e; if (args.offline) throw e; console.warn('overpass fail', ep, e.message.slice(0, 160)); await sleep(5000); }
    }
    throw last;
  }).then((b) => b.toString('utf8')));
}
function osmQuery(b, withBuildings) {
  const bb = `(${b.s.toFixed(6)},${b.w.toFixed(6)},${b.n.toFixed(6)},${b.e.toFixed(6)})`;
  return `[out:json][timeout:240];
(
  way["highway"]${bb};
  way["railway"~"^(rail|subway|light_rail|monorail|tram|narrow_gauge|funicular|platform)$"]${bb};
  way["aerialway"]${bb};
  way["natural"="water"]${bb};
  relation["natural"="water"]${bb};
  way["waterway"~"^(river|canal|stream)$"]${bb};
  way["leisure"~"^(park|garden|playground|pitch)$"]${bb};
  way["landuse"~"^(grass|forest|cemetery|meadow|recreation_ground|religious)$"]${bb};
  way["natural"~"^(wood|scrub|grassland)$"]${bb};
  way["amenity"~"^(place_of_worship|parking)$"]${bb};
  ${withBuildings ? `way["building"]${bb};` : ''}
);
out geom qt;
(
  node["railway"~"^(subway_entrance|train_station_entrance)$"]${bb};
  node["entrance"]["railway"]${bb};
  nwr["railway"="station"]${bb};
  nwr["public_transport"="station"]${bb};
  node["highway"="bus_stop"]${bb};
  node["natural"="tree"]${bb};
  node["highway"="street_lamp"]${bb};
  node["amenity"="vending_machine"]${bb};
  nwr["amenity"~"^(restaurant|cafe|bar|pub|fast_food|karaoke_box|ice_cream|food_court|cinema|theatre|nightclub|place_of_worship|public_bath|bank|pharmacy)$"]["name"]${bb};
  nwr["shop"]["name"]${bb};
  nwr["tourism"]["name"]${bb};
  nwr["leisure"~"^(amusement_arcade|adult_gaming_centre|park|garden|sauna|water_park|bowling_alley)$"]["name"]${bb};
  nwr["historic"]["name"]${bb};
  nwr["building"]["name"]${bb};
);
out center tags qt;`;
}

const HW_WIDTH = { motorway: 14, trunk: 14, primary: 12, secondary: 10, tertiary: 8, unclassified: 6, residential: 5, living_street: 4.5, service: 4, pedestrian: 6, footway: 2.2, path: 1.8, steps: 2.2, cycleway: 2, track: 3, corridor: 2.5, motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6, tertiary_link: 5 };
const WALKABLE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service', 'pedestrian', 'footway', 'path', 'steps', 'cycleway', 'track', 'corridor', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'road']);

// ------------------------------------------------------------------ 3. GSI elevation
const demCache = new Map();
async function demTile(z, x, y) {
  const k = `${z}/${x}/${y}`;
  if (demCache.has(k)) return demCache.get(k);
  const p = (async () => {
    for (const layer of ['dem5a_png', 'dem_png']) {
      const zz = layer === 'dem5a_png' ? z : Math.min(z, 14);
      if (zz !== z) continue;
      try {
        const buf = await cached(`dem_${layer}_${z}_${x}_${y}.png`, async () => (await get(`https://cyberjapandata.gsi.go.jp/xyz/${layer}/${z}/${x}/${y}.png`)) ?? Buffer.from('NONE'));
        if (buf.toString('utf8', 0, 4) === 'NONE') continue;
        const png = PNG.sync.read(buf);
        const h = new Float32Array(256 * 256);
        let valid = 0;
        for (let i = 0; i < 65536; i++) {
          const R = png.data[i * 4], G = png.data[i * 4 + 1], B = png.data[i * 4 + 2];
          const v = R * 65536 + G * 256 + B;
          if (v === 8388608) { h[i] = NaN; continue; }
          h[i] = (v < 8388608 ? v : v - 16777216) * 0.01; valid++;
        }
        if (valid > 1000) return h;
      } catch (e) { /* try next */ }
    }
    return null;
  })();
  demCache.set(k, p);
  return p;
}
async function demAt(lat, lng) {
  for (const z of [15, 14]) {
    const n = 2 ** z;
    const fx = ((lng + 180) / 360) * n;
    const fy = ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
    const tx = Math.floor(fx), ty = Math.floor(fy);
    const t = await demTile(z, tx, ty);
    if (!t) continue;
    const px = Math.min(255, Math.floor((fx - tx) * 256)), py = Math.min(255, Math.floor((fy - ty) * 256));
    const v = t[py * 256 + px];
    if (!Number.isNaN(v)) return v;
  }
  return null;
}

// ------------------------------------------------------------------ 4. PLATEAU
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'meshopt.decoder': (await MeshoptDecoder.ready, MeshoptDecoder),
});
const REGION_CITIES = { tokyo: /^131/, hakone: /^(14382|22215)$/, osaka: /^27100$/, kyoto: /^26100$/, nara: /^$/ };
let catalog = null;
async function plateauCatalog() {
  if (catalog) return catalog;
  const buf = await cached('plateau-datasets.json', () => get('https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets'));
  catalog = JSON.parse(buf.toString('utf8')).datasets;
  return catalog;
}
function pickBuildingSets(reg) {
  const re = REGION_CITIES[reg];
  const bl = catalog.filter((d) => d.type_en === 'bldg' && re.test(d.city_code) && d.format === '3D Tiles');
  // one dataset per ward/city tileset family: prefer LOD2 no texture, then LOD2, then LOD1
  const groups = {};
  for (const d of bl) {
    const fam = d.url.replace(/_lod\d.*$/, '');
    const lod = Number(d.lod), tex = d.texture === true || d.texture === 'true';
    const score = (lod === 2 && !tex ? 30 : lod === 2 ? 20 : lod === 3 && !tex ? 25 : lod === 1 ? 10 : 0) + (Number(d.year) || 0) / 10000;
    if (!groups[fam] || score > groups[fam].score) groups[fam] = { d, score };
  }
  // newest year per ward wins when several families cover the same ward
  const byWard = {};
  for (const { d, score } of Object.values(groups)) {
    const w = d.ward_code || d.url.match(/_(\d{5})_/)?.[1] || d.city_code;
    if (!byWard[w] || Number(d.year) > Number(byWard[w].d.year) || (Number(d.year) === Number(byWard[w].d.year) && score > byWard[w].score)) byWard[w] = { d, score };
  }
  return Object.values(byWard).map((g) => g.d);
}
const regionIntersects = (rv, bb) => {
  const D = 180 / Math.PI;
  const [w, s, e, n] = rv.map((v, i) => (i < 4 ? v * D : v));
  return !(e < bb.w || w > bb.e || n < bb.s || s > bb.n);
};
async function loadJSON(url) {
  const buf = await cached('pl_' + url.replace(/^https:\/\/[^/]+\//, ''), () => get(url));
  return buf ? JSON.parse(buf.toString('utf8')) : null;
}
async function collectContents(url, bb, out, depth = 0) {
  const ts = await loadJSON(url);
  if (!ts) return;
  const base = url.slice(0, url.lastIndexOf('/') + 1);
  const walk = (tile, parentT, parentRefine) => {
    const T = tile.transform ? mul4(parentT, tile.transform) : parentT;
    const refine = (tile.refine || parentRefine || 'REPLACE').toUpperCase();
    const bv = tile.boundingVolume;
    if (bv?.region && !regionIntersects(bv.region, bb)) return;
    const kids = tile.children ?? [];
    const uri = tile.content?.uri ?? tile.content?.url;
    // REPLACE: only the finest level is used (leaves). ADD: every level adds geometry.
    if (uri && (!kids.length || refine === 'ADD' || uri.endsWith('.json'))) out.push({ url: new URL(uri, base).href, T, region: bv?.region });
    for (const c of kids) walk(c, T, refine);
  };
  walk(ts.root, null, ts.root.refine);
  // external tilesets referenced as content
  const ext = out.filter((c) => c.url.endsWith('.json'));
  for (const c of ext) { out.splice(out.indexOf(c), 1); if (depth < 3) await collectContents(c.url, bb, out, depth + 1); }
}
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul4(a, b) { // column-major 4x4
  if (!a) return b.slice();
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
const apply4 = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

async function parseTileContent(buf) {
  const magic = buf.toString('utf8', 0, 4);
  let glb = buf, rtc = null;
  if (magic === 'b3dm') {
    const ftJ = buf.readUInt32LE(12), ftB = buf.readUInt32LE(16), btJ = buf.readUInt32LE(20), btB = buf.readUInt32LE(24);
    if (ftJ) { try { const ft = JSON.parse(buf.toString('utf8', 28, 28 + ftJ).replace(/\0+$/, '').trim()); if (ft.RTC_CENTER) rtc = ft.RTC_CENTER; } catch {} }
    glb = buf.subarray(28 + ftJ + ftB + btJ + btB);
  } else if (magic !== 'glTF') return null;
  ({ glb, rtc } = stripCesiumRtc(glb, rtc));
  const doc = await io.readBinary(new Uint8Array(glb.buffer, glb.byteOffset, glb.byteLength));
  const root = doc.getRoot();
  const cesiumRtc = root.listExtensionsUsed().find((e) => e.extensionName === 'CESIUM_RTC');
  if (!rtc && cesiumRtc) { /* rare; positions would be relative to an unknown centre */ }
  const prims = [];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      if (p.getMode() !== 4) continue;
      const pos = p.getAttribute('POSITION'); if (!pos) continue;
      const bid = p.getAttribute('_BATCHID') || p.getAttribute('_FEATURE_ID_0') || p.getAttribute('BATCHID');
      const idx = p.getIndices();
      prims.push({ M, pos: pos.getArray(), n: pos.getCount(), bid: bid ? bid.getArray() : null, idx: idx ? idx.getArray() : null });
    }
  }
  return { prims, rtc };
}

// Many PLATEAU tiles mark the glTF CESIUM_RTC extension as required. Read its centre, drop the
// extension from the JSON chunk and rebuild the GLB so the glTF reader accepts it.
function stripCesiumRtc(glb, rtc) {
  if (glb.toString('utf8', 0, 4) !== 'glTF') return { glb, rtc };
  const jsonLen = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString('utf8', 20, 20 + jsonLen));
  const used = json.extensionsUsed ?? [], req = json.extensionsRequired ?? [];
  if (!used.includes('CESIUM_RTC') && !req.includes('CESIUM_RTC')) return { glb, rtc };
  const c = json.extensions?.CESIUM_RTC?.center;
  if (c && !rtc) rtc = c;
  json.extensionsUsed = used.filter((e) => e !== 'CESIUM_RTC'); if (!json.extensionsUsed.length) delete json.extensionsUsed;
  json.extensionsRequired = req.filter((e) => e !== 'CESIUM_RTC'); if (!json.extensionsRequired.length) delete json.extensionsRequired;
  if (json.extensions) { delete json.extensions.CESIUM_RTC; if (!Object.keys(json.extensions).length) delete json.extensions; }
  let jb = Buffer.from(JSON.stringify(json), 'utf8');
  const pad = (4 - (jb.length % 4)) % 4; if (pad) jb = Buffer.concat([jb, Buffer.alloc(pad, 0x20)]);
  const rest = glb.subarray(20 + jsonLen);
  const header = Buffer.alloc(12); header.write('glTF', 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jb.length + rest.length, 8);
  const ch = Buffer.alloc(8); ch.writeUInt32LE(jb.length, 0); ch.writeUInt32LE(0x4e4f534a, 4);
  return { glb: Buffer.concat([header, ch, jb, rest]), rtc };
}

// Converts a PLATEAU tile to local buildings for `reg`. Tries the spec transform chain (y-up to z-up),
// then without the axis flip if the result lands somewhere absurd.
function primsToBuildings(content, T, reg, inBounds) {
  const { prims, rtc } = content;
  const tryChain = (flip) => {
    const blds = new Map();
    for (const pr of prims) {
      const { M, pos, n, bid, idx } = pr;
      const vlocal = new Float64Array(n * 3);
      const vb = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        let [x, y, z] = apply4(M, pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        if (flip) [x, y, z] = [x, -z, y];
        if (rtc) { x += rtc[0]; y += rtc[1]; z += rtc[2]; }
        if (T) [x, y, z] = apply4(T, x, y, z);
        const [lat, lng, h] = ecefToGeodetic(x, y, z);
        const [lx, ln] = toLocal(reg, lat, lng);
        vlocal[i * 3] = lx; vlocal[i * 3 + 1] = h; vlocal[i * 3 + 2] = ln;
        vb[i] = bid ? Math.round(bid[i]) : 0;
      }
      const triCount = idx ? idx.length / 3 : n / 3;
      for (let t = 0; t < triCount; t++) {
        const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const key = bid ? vb[a] : `c${Math.floor((vlocal[a * 3] + vlocal[b * 3] + vlocal[c * 3]) / 75)}_${Math.floor((vlocal[a * 3 + 2] + vlocal[b * 3 + 2] + vlocal[c * 3 + 2]) / 75)}`;
        let B = blds.get(key);
        if (!B) { B = { v: [], minH: Infinity, maxH: -Infinity, sx: 0, sn: 0, cnt: 0 }; blds.set(key, B); }
        for (const k of [a, b, c]) {
          const X = vlocal[k * 3], H = vlocal[k * 3 + 1], N = vlocal[k * 3 + 2];
          B.v.push(X, H, N);
          if (H < B.minH) B.minH = H; if (H > B.maxH) B.maxH = H;
          B.sx += X; B.sn += N; B.cnt++;
        }
      }
    }
    return [...blds.values()];
  };
  let out = tryChain(true);
  const ok = (bs) => bs.length > 0 && bs.filter((b) => inBounds(b.sx / b.cnt, b.sn / b.cnt) && b.maxH - b.minH < 700).length >= bs.length * 0.6;
  if (!ok(out)) { const alt = tryChain(false); if (ok(alt)) out = alt; else if (!out.length || !ok(out)) return { blds: [], bad: true }; }
  return { blds: out, bad: false };
}

// ------------------------------------------------------------------ geometry helpers
function ringLocal(reg, geom) { return geom.map((g) => toLocal(reg, g.lat, g.lon)); }
function area2(r) { let a = 0; for (let i = 0; i < r.length; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % r.length]; a += x1 * y2 - x2 * y1; } return a / 2; }
function centroid(r) { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }
const round1 = (v) => Math.round(v * 10) / 10;
function simplify(pts, eps = 0.6) { // Douglas-Peucker on [x,n]
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b]; const L = Math.hypot(bx - ax, by - ay) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// ------------------------------------------------------------------ main per region
await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });
const index = { generated: new Date().toISOString(), tile: TILE, regions: {}, snaps: {}, legs: {}, entrances: {}, attribution: [
  'Buildings: Project PLATEAU, MLIT Japan (CC BY 4.0)', 'Map data © OpenStreetMap contributors (ODbL)', 'Elevation: GSI Japan (国土地理院)'] };
try { await plateauCatalog(); } catch (e) { warn('PLATEAU catalog unavailable: ' + e.message); }
const useOsmium = !args.overpass && (await haveOsmium());
notice(`OpenStreetMap source: ${useOsmium ? 'Geofabrik extracts via osmium' : 'Overpass API'}`);

for (const [reg, set] of Object.entries(need)) {
  console.log(`\n==== ${reg}`);
  const R = { tiles: {}, buildings: 0, plateauTiles: 0, osmBuildings: 0 };
  report.regions[reg] = R;
  const comps = components(set);
  const tileData = {}; // key -> {roads:[], rails:[], water:[], green:[], pois:[], ent:[], trees:[], lamps:[], vend:[], bus:[], blds:[], aerial:[] }
  for (const k of set) tileData[k] = { roads: [], rails: [], water: [], green: [], pois: [], ent: [], trees: [], lamps: [], vend: [], bus: [], blds: [], aerial: [], stations: [], cross: [], sig: [] };
  const graph = { nodes: new Map(), adj: new Map() }; // walking graph over the whole region
  const allPois = [], allEnt = [], allStations = [];
  const usePlateau = !!catalog && !args['skip-plateau'] && reg !== 'nara';
  const tileOfPoint = (x, n) => { const k = tileKey(...tileOf(x, n)); return tileData[k] ? k : null; };

  // ---- OSM
  if (useOsmium) {
    try {
      await prepareBlocks(reg, comps.map((comp, ci) => { const bb = tilesBBox(reg, comp); return { bb, key: `${QV}_${reg}_${ci}_${bb.s.toFixed(4)}_${bb.w.toFixed(4)}_${comp.length}${usePlateau ? '' : 'b'}` }; }));
    } catch (e) { warn(`osmium batch extract ${reg}: ${e.message}`); }
  }
  for (const [ci, comp] of comps.entries()) {
    const bb = tilesBBox(reg, comp);
    let j;
    const okey = `${reg}_${ci}_${bb.s.toFixed(4)}_${bb.w.toFixed(4)}_${comp.length}${usePlateau ? '' : 'b'}`;
    if (useOsmium) {
      try { j = await osmBlock(reg, bb, !usePlateau, `${QV}_${okey}`); }
      catch (e) { warn(`osmium failed for ${reg} block ${ci}, trying Overpass: ${e.message}`); }
    }
    if (!j) {
      try { j = await overpass(osmQuery(bb, !usePlateau), okey); }
      catch (e) { warn(`OSM failed for ${reg} block ${ci}: ${e.message}`); continue; }
    }
    console.log(`osm ${reg}#${ci}: ${j.elements.length} elements`);
    if (!useOsmium) try {
      const x = await overpass(`[out:json][timeout:120];(node["highway"~"^(crossing|traffic_signals)$"](${bb.s.toFixed(6)},${bb.w.toFixed(6)},${bb.n.toFixed(6)},${bb.e.toFixed(6)}););out qt;`, `${QV}x_${reg}_${ci}_${bb.s.toFixed(4)}_${bb.w.toFixed(4)}_${comp.length}`);
      j.elements.push(...x.elements);
    } catch (e) { warn(`crossings ${reg}#${ci}: ${e.message}`); }
    for (const el of j.elements) {
      const t = el.tags || {};
      if (el.type === 'way' && el.geometry) {
        const pts = ringLocal(reg, el.geometry);
        if (t.highway) {
          const cls = t.highway;
          const w = Number(t.width) || HW_WIDTH[cls] || 4;
          const tunnel = t.tunnel === 'yes' || t.layer < 0 || t.level < 0 || cls === 'corridor' && t.level !== '0';
          const bridge = t.bridge === 'yes' || Number(t.layer) > 0;
          // walking graph
          if (WALKABLE.has(cls) && t.access !== 'private' && t.foot !== 'no' && t.area !== 'yes') {
            for (let i = 0; i < el.nodes.length; i++) {
              const id = el.nodes[i]; graph.nodes.set(id, pts[i]);
              if (i) {
                const a = el.nodes[i - 1], d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
                const cost = d * (cls === 'steps' ? 1.3 : ['trunk', 'primary'].includes(cls) ? 1.08 : tunnel ? 1.15 : 1);
                (graph.adj.get(a) ?? graph.adj.set(a, []).get(a)).push([id, cost]);
                (graph.adj.get(id) ?? graph.adj.set(id, []).get(id)).push([a, cost]);
              }
            }
          }
          if (tunnel && cls !== 'footway') continue;
          if (t.area === 'yes' && cls === 'pedestrian') { addPoly(tileData, 'green', pts, { k: 'plaza' }); continue; }
          // clip to tiles: assign whole way to each tile its points touch
          const keys = new Set(pts.map(([x, n]) => tileOfPoint(x, n)).filter(Boolean));
          const s = simplify(pts, 0.5).flatMap(([x, n]) => [round1(x), round1(n)]);
          for (const k of keys) tileData[k].roads.push({ c: cls, w, p: s, ...(bridge ? { b: 1 } : {}), ...(t.name ? { n: t['name:en'] || t.name } : {}) });
        } else if (t.railway && t.railway !== 'platform') {
          if (t.tunnel === 'yes' || Number(t.layer) < 0) continue;
          const keys = new Set(pts.map(([x, n]) => tileOfPoint(x, n)).filter(Boolean));
          const s = simplify(pts, 0.8).flatMap(([x, n]) => [round1(x), round1(n)]);
          for (const k of keys) tileData[k].rails.push({ c: t.railway, p: s, ...(t.bridge === 'yes' || Number(t.layer) > 0 ? { b: 1 } : {}), ...(t.colour ? { col: t.colour } : {}) });
        } else if (t.railway === 'platform') {
          if (pts.length > 3 && el.nodes?.[0] === el.nodes?.at(-1)) addPoly(tileData, 'green', pts, { k: 'platform' });
        } else if (t.aerialway) {
          const keys = new Set(pts.map(([x, n]) => tileOfPoint(x, n)).filter(Boolean));
          for (const k of keys) tileData[k].aerial.push({ p: pts.flatMap(([x, n]) => [round1(x), round1(n)]) });
        } else if (t.building && !usePlateau) {
          if (pts.length < 4) continue;
          const ring = pts.slice(0, -1);
          const lv = Number(t['building:levels']) || 0;
          let h = Number(String(t.height || '').replace('m', '')) || (lv ? lv * 3.3 : 0);
          const a = Math.abs(area2(ring));
          if (!h) h = ['temple', 'shrine', 'house', 'detached', 'hut', 'shed', 'garage'].includes(t.building) ? 6 + Math.min(4, a / 200) : 7 + Math.min(14, a / 120);
          const c = centroid(ring); const k = tileOfPoint(c[0], c[1]); if (!k) continue;
          tileData[k].blds.push({ ring, h, kind: t.building, roof: t['roof:shape'] });
          R.osmBuildings++;
        } else if (t.waterway && !t.area) {
          const keys = new Set(pts.map(([x, n]) => tileOfPoint(x, n)).filter(Boolean));
          const w = t.waterway === 'river' ? 18 : t.waterway === 'canal' ? 12 : 3;
          for (const k of keys) tileData[k].roads.push({ c: 'water', w, p: simplify(pts, 0.8).flatMap(([x, n]) => [round1(x), round1(n)]) });
        } else if (el.nodes?.[0] === el.nodes?.at(-1) && pts.length > 3) {
          const kind = t.natural === 'water' ? 'water' : t.amenity === 'parking' ? 'parking' : t.amenity === 'place_of_worship' || t.landuse === 'religious' ? 'temple' : t.landuse === 'cemetery' ? 'cemetery' : t.landuse === 'forest' || t.natural === 'wood' ? 'forest' : t.leisure === 'pitch' ? 'pitch' : 'park';
          addPoly(tileData, kind === 'water' ? 'water' : 'green', pts, { k: kind });
        }
      } else if (el.type === 'relation' && t.natural === 'water' && el.members) {
        for (const m of el.members) if (m.role === 'outer' && m.geometry?.length > 3) addPoly(tileData, 'water', ringLocal(reg, m.geometry), { k: 'water' });
      } else {
        const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon; if (lat == null) continue;
        const [x, n] = toLocal(reg, lat, lon);
        const k = tileOfPoint(x, n);
        const P = { x: round1(x), n: round1(n) };
        if (t.railway === 'subway_entrance' || t.railway === 'train_station_entrance' || (t.entrance && t.railway)) {
          const e = { ...P, ref: t.ref || t['ref:exit'] || '', name: t['name:en'] || t.name || '', ja: t.name || '', sub: t.railway === 'subway_entrance' ? 1 : 0, wheelchair: t.wheelchair === 'yes' ? 1 : 0 };
          allEnt.push(e); if (k) tileData[k].ent.push(e);
        } else if (t.railway === 'station' || t.public_transport === 'station') {
          const s = { ...P, name: t['name:en'] || t.name || '', ja: t.name || '', op: t.operator || '', sub: t.station === 'subway' ? 1 : 0 };
          allStations.push(s); if (k) tileData[k].stations.push(s);
        } else if (t.natural === 'tree') { if (k) tileData[k].trees.push([P.x, P.n]); }
        else if (t.highway === 'street_lamp') { if (k) tileData[k].lamps.push([P.x, P.n]); }
        else if (t.highway === 'crossing') { if (k) tileData[k].cross.push([P.x, P.n]); }
        else if (t.highway === 'traffic_signals') { if (k) tileData[k].sig.push([P.x, P.n]); }
        else if (t.amenity === 'vending_machine') { if (k) tileData[k].vend.push([P.x, P.n]); }
        else if (t.highway === 'bus_stop') { if (k) tileData[k].bus.push({ ...P, name: t['name:en'] || t.name || '', ja: t.name || '' }); }
        else if (t.name) {
          const kind = t.amenity || t.shop || t.tourism || t.leisure || t.historic || (t.building ? 'building' : 'place');
          const p = { ...P, name: t['name:en'] || t['name:ja-Latn'] || '', ja: t.name, kind, cat: t.cuisine || '', lvl: t.level || '' };
          allPois.push(p); if (k) tileData[k].pois.push(p);
        }
      }
    }
    if (!useOsmium) await sleep(1500);
  }
  R.osmPois = allPois.length; R.entrances = allEnt.length; R.graphNodes = graph.nodes.size;

  // ---- elevation grid per tile (21x21 samples, 20 m apart)
  const G = 21;
  const elev = {};
  await pool([...set], 8, async (k) => {
    const [i, j] = k.split('_').map(Number);
    const grid = new Array(G * G);
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
      const [lat, lng] = toLatLng(reg, i * TILE + (gx * TILE) / (G - 1), j * TILE + (gy * TILE) / (G - 1));
      grid[gy * G + gx] = await demAt(lat, lng);
    }
    const valid = grid.filter((v) => v != null);
    if (valid.length < grid.length * 0.5) { elev[k] = null; return; }
    const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
    elev[k] = grid.map((v) => (v == null ? mean : v));
  });
  const noElev = [...set].filter((k) => !elev[k]).length;
  if (noElev) warn(`${reg}: ${noElev}/${set.size} tiles without elevation`);
  // ground height lookup in local coords
  const groundAt = (x, n) => {
    const [i, j] = tileOf(x, n); const g = elev[tileKey(i, j)];
    if (!g) return R.baseElev ?? 0;
    const fx = ((x - i * TILE) / TILE) * (G - 1), fy = ((n - j * TILE) / TILE) * (G - 1);
    const x0 = Math.min(G - 2, Math.floor(fx)), y0 = Math.min(G - 2, Math.floor(fy)), tx = fx - x0, ty = fy - y0;
    const v = (a, b) => g[b * G + a];
    return (v(x0, y0) * (1 - tx) + v(x0 + 1, y0) * tx) * (1 - ty) + (v(x0, y0 + 1) * (1 - tx) + v(x0 + 1, y0 + 1) * tx) * ty;
  };
  const allE = Object.values(elev).filter(Boolean).flat();
  R.baseElev = allE.length ? allE.sort((a, b) => a - b)[Math.floor(allE.length / 2)] : 0;

  // ---- PLATEAU buildings
  if (usePlateau) {
    const sets = pickBuildingSets(reg);
    const rbb = tilesBBox(reg, [...set], 60);
    const contents = [];
    for (const ds of sets) {
      try {
        const rootTs = await loadJSON(ds.url);
        if (!rootTs?.root?.boundingVolume?.region || regionIntersects(rootTs.root.boundingVolume.region, rbb)) {
          const mine = [];
          for (const comp of comps) await collectContents(ds.url, tilesBBox(reg, comp, 60), mine);
          const uniq = [...new Map(mine.map((c) => [c.url, c])).values()];
          if (uniq.length) console.log(`plateau ${ds.city}${ds.ward ?? ''} lod${ds.lod}${ds.texture ? '' : ' notex'}: ${uniq.length} tiles`);
          contents.push(...uniq.map((c) => ({ ...c, ds })));
        }
      } catch (e) { warn(`PLATEAU ${ds.city} ${ds.url.slice(-60)}: ${e.message}`); }
    }
    R.plateauTiles = contents.length;
    let bad = 0, seen = 0;
    await pool(contents, 6, async (c) => {
      let buf;
      try { buf = await cached('pl_' + c.url.replace(/^https:\/\/[^/]+\//, ''), () => get(c.url)); } catch (e) { warn('PLATEAU tile fetch ' + e.message); return; }
      if (!buf) return;
      let parsed;
      try { parsed = await parseTileContent(buf); } catch (e) { warn('PLATEAU parse ' + c.url.slice(-50) + ' ' + e.message); return; }
      if (!parsed) return;
      const inBounds = (x, n) => x > rbb.minx - 3000 && x < rbb.maxx + 3000 && n > rbb.miny - 3000 && n < rbb.maxy + 3000;
      const { blds, bad: isBad } = primsToBuildings(parsed, c.T, reg, inBounds);
      if (isBad) { bad++; return; }
      for (const b of blds) {
        const cx = b.sx / b.cnt, cn = b.sn / b.cnt;
        const k = tileOfPoint(cx, cn); if (!k) continue;
        seen++;
        const g = groundAt(cx, cn);
        const v = new Float32Array(b.v.length);
        for (let i = 0; i < b.v.length; i += 3) { v[i] = b.v[i]; v[i + 1] = b.v[i + 1] - b.minH + g; v[i + 2] = b.v[i + 2]; }
        tileData[k].blds.push({ mesh: v, h: b.maxH - b.minH, g });
      }
    });
    if (bad) warn(`${reg}: ${bad} PLATEAU tiles could not be placed`);
    R.buildings = seen;
    // tiles PLATEAU left empty (e.g. outside a ward's data) fall back to OSM building footprints
    const empty = [...set].filter((k) => !tileData[k].blds.length);
    if (empty.length) {
      R.osmFallbackTiles = empty.length;
      for (const comp of components(new Set(empty))) {
        const bb = tilesBBox(reg, comp);
        try {
          const bkey = `${reg}_bld_${bb.s.toFixed(4)}_${bb.w.toFixed(4)}_${comp.length}`;
          const jb = useOsmium ? await osmBlock(reg, bb, true, `${QV}_${bkey}`) : await overpass(`[out:json][timeout:180];way["building"](${bb.s},${bb.w},${bb.n},${bb.e});out geom qt;`, bkey);
          jb.elements = jb.elements.filter((el) => el.type === 'way' && el.geometry && el.tags?.building);
          for (const el of jb.elements) {
            if (!el.geometry || el.geometry.length < 4) continue; const t = el.tags || {};
            const ring = ringLocal(reg, el.geometry).slice(0, -1); const c = centroid(ring); const k = tileOfPoint(c[0], c[1]);
            if (!k || !empty.includes(k)) continue;
            const lv = Number(t['building:levels']) || 0, a = Math.abs(area2(ring));
            const h = Number(String(t.height || '').replace('m', '')) || (lv ? lv * 3.3 : 7 + Math.min(12, a / 150));
            tileData[k].blds.push({ ring, h, kind: t.building }); R.osmBuildings++;
          }
        } catch (e) { warn(`OSM building fallback ${reg}: ${e.message}`); }
        await sleep(1500);
      }
    }
  }

  // ---- write tiles
  await fs.mkdir(path.join(OUT, reg), { recursive: true });
  let bytes = 0;
  for (const k of set) {
    const T = tileData[k];
    const [i, j] = k.split('_').map(Number);
    const ox = i * TILE, on = j * TILE;
    const tb = elev[k] ? Math.floor(Math.min(...elev[k])) : Math.round(R.baseElev);
    // building mesh: Int16 positions in 2 cm units relative to tile origin and region base elevation
    const pos = [], idx = [], meta = [];
    let V = 0;
    for (const b of T.blds) {
      const vstart = V, istart = idx.length;
      if (b.mesh) {
        // de-duplicate vertices of this building
        const map = new Map();
        for (let q = 0; q < b.mesh.length; q += 3) {
          const X = Math.round((b.mesh[q] - ox) * 50), Y = Math.round((b.mesh[q + 1] - tb) * 50), Z = Math.round((b.mesh[q + 2] - on) * 50);
          if (Math.abs(X) > 32000 || Math.abs(Z) > 32000 || Math.abs(Y) > 32000) { idx.length = istart; pos.length = vstart * 3; V = vstart; break; }
          const key = X + ',' + Y + ',' + Z;
          let vi = map.get(key);
          if (vi == null) { vi = V++; map.set(key, vi); pos.push(X, Y, Z); }
          idx.push(vi);
        }
        // drop degenerate triangles
      } else if (b.ring) {
        let ring = b.ring; if (area2(ring) < 0) ring = ring.slice().reverse();
        const c = centroid(ring); const g = groundAt(c[0], c[1]) - tb;
        const n = ring.length;
        const flat = ring.flatMap(([x, y]) => [x, y]);
        const tris = earcut(flat);
        // walls
        for (let q = 0; q < n; q++) {
          const [x1, y1] = ring[q], [x2, y2] = ring[(q + 1) % n];
          const base = V;
          for (const [x, y, h] of [[x1, y1, 0], [x2, y2, 0], [x2, y2, b.h], [x1, y1, b.h]]) pos.push(Math.round((x - ox) * 50), Math.round((g + h) * 50), Math.round((y - on) * 50));
          V += 4; idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
        const top = V;
        for (const [x, y] of ring) pos.push(Math.round((x - ox) * 50), Math.round((g + b.h) * 50), Math.round((y - on) * 50));
        V += n;
        for (let q = 0; q < tris.length; q += 3) idx.push(top + tris[q], top + tris[q + 2], top + tris[q + 1]);
      }
      if (V > vstart) meta.push([vstart, V - vstart, istart, idx.length - istart, Math.round(b.h * 10), b.ring ? 1 : 0]);
    }
    const json = {
      i, j, base: tb,
      roads: T.roads, rails: T.rails, water: T.water, green: T.green, aerial: T.aerial,
      pois: dedupePois(T.pois), ent: T.ent, stations: T.stations, trees: T.trees, lamps: T.lamps, vend: T.vend, bus: T.bus, cross: T.cross, sig: T.sig,
      elev: elev[k] ? elev[k].map((v) => Math.round((v - tb) * 10)) : null,
      bld: meta.length ? { V, I: idx.length, meta } : null,
    };
    if (meta.length) {
      const pb = Buffer.from(new Int16Array(pos).buffer);
      const pad = (4 - (pb.length % 4)) % 4;
      const ib = V < 65536 ? Buffer.from(new Uint16Array(idx).buffer) : Buffer.from(new Uint32Array(idx).buffer);
      json.bld.i32 = V >= 65536 ? 1 : 0;
      const bin = Buffer.concat([pb, Buffer.alloc(pad), ib]);
      await fs.writeFile(path.join(OUT, reg, `${k}.bin`), bin); bytes += bin.length;
    }
    const s = JSON.stringify(json);
    await fs.writeFile(path.join(OUT, reg, `${k}.json`), s); bytes += s.length;
    R.tiles[k] = { b: meta.length, r: T.roads.length, p: T.pois.length };
  }
  R.bytes = bytes;
  index.regions[reg] = { ...REGIONS[reg], base: R.baseElev, tiles: Object.fromEntries([...set].map((k) => [k, R.tiles[k].b])) };
  notice(`${reg}: ${set.size} tiles, ${R.buildings} PLATEAU buildings, ${R.osmBuildings} OSM buildings, ${R.osmPois} named places, ${R.entrances} station exits, ${(bytes / 1e6).toFixed(1)} MB`);

  // ---- snap stops to named places, pick station exits, route walks
  for (const p of points.filter((q) => regionOf(q.lat, q.lng) === reg)) {
    if (p.kind !== 'stop' || index.snaps[p.id]) continue;
    const [x, n] = toLocal(reg, p.lat, p.lng);
    const m = bestNameMatch(p, x, n, allPois);
    if (m) { index.snaps[p.id] = { x: m.x, n: m.n, d: Math.round(m.d), name: m.ja || m.name }; report.snaps.push(`${p.id} → ${m.ja || m.name} (${Math.round(m.d)} m)`); }
  }
  const nodeIds = [...graph.nodes.keys()];
  const nearestNode = (x, n) => { let best = null, bd = Infinity; for (const id of nodeIds) { const [a, b] = graph.nodes.get(id); const d = (a - x) ** 2 + (b - n) ** 2; if (d < bd) { bd = d; best = id; } } return [best, Math.sqrt(bd)]; };
  const posOf = (pt, id) => { const s = index.snaps[id]; if (s) return [s.x, s.n]; return toLocal(reg, pt.lat, pt.lng); };
  for (const w of walks) {
    if (regionOf(w.from.lat, w.from.lng) !== reg || regionOf(w.to.lat, w.to.lng) !== reg) continue;
    let A = posOf(w.from, w.from.id), B = posOf(w.to, w.to.id);
    let exit = null;
    if (w.kind === 'access' || w.kind === 'egress') {
      const st = toLocal(reg, w.station.lat, w.station.lng);
      const other = w.kind === 'access' ? A : B;
      const cands = allEnt.filter((e) => Math.hypot(e.x - st[0], e.n - st[1]) < 450);
      if (cands.length) {
        cands.sort((a, b) => Math.hypot(a.x - other[0], a.n - other[1]) - Math.hypot(b.x - other[0], b.n - other[1]));
        exit = cands[0];
      } else {
        const s2 = allStations.filter((s) => Math.hypot(s.x - st[0], s.n - st[1]) < 400).sort((a, b) => Math.hypot(a.x - st[0], a.n - st[1]) - Math.hypot(b.x - st[0], b.n - st[1]))[0];
        exit = { x: (s2 ?? { x: st[0] }).x, n: (s2 ?? { n: st[1] }).n, ref: '', name: s2?.name || w.station.name, ja: s2?.ja || w.station.ja, guess: 1 };
      }
      if (w.kind === 'access') B = [exit.x, exit.n]; else A = [exit.x, exit.n];
    }
    const route = graph.nodes.size ? astar(graph, nearestNode, A, B) : null;
    const line = route ? [A, ...route, B] : [A, B];
    const sim = simplify(line, 1.2);
    let len = 0; for (let q = 1; q < sim.length; q++) len += Math.hypot(sim[q][0] - sim[q - 1][0], sim[q][1] - sim[q - 1][1]);
    index.legs[w.id] = { region: reg, kind: w.kind, p: sim.flatMap(([x, n]) => [round1(x), round1(n)]), m: Math.round(len), routed: route ? 1 : 0, ...(exit ? { exit: { x: exit.x, n: exit.n, ref: exit.ref, name: exit.name, ja: exit.ja, guess: exit.guess ? 1 : 0 } } : {}) };
    report.legs++;
    if (!route) warn(`no street route for ${w.id}`);
  }
}

function addPoly(tileData, layer, pts, props) {
  let ring = pts.slice(0, -1);
  if (ring.length < 3) return;
  ring = simplify([...ring, ring[0]], 0.6).slice(0, -1);
  if (ring.length < 3) return;
  const c = centroid(ring);
  const k = Object.keys(tileData).find((kk) => { const [i, j] = kk.split('_').map(Number); return c[0] >= i * TILE && c[0] < (i + 1) * TILE && c[1] >= j * TILE && c[1] < (j + 1) * TILE; });
  // big polygons (lakes, parks) can have their centroid outside every needed tile: attach to all touched tiles
  const touched = new Set(ring.map(([x, n]) => tileKey(...tileOf(x, n))).filter((kk) => tileData[kk]));
  if (k) touched.add(k);
  if (!touched.size) {
    // polygon fully contains tiles (e.g. Lake Ashi): attach to tiles whose centre is inside
    for (const kk of Object.keys(tileData)) { const [i, j] = kk.split('_').map(Number); if (pointInRing([(i + 0.5) * TILE, (j + 0.5) * TILE], ring)) touched.add(kk); }
  }
  if (!touched.size) return;
  const flat = ring.flatMap(([x, n]) => [x, n]);
  const tri = earcut(flat);
  const item = { ...props, p: flat.map(round1), t: tri };
  for (const kk of touched) tileData[kk][layer].push(item);
}
function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function dedupePois(pois) {
  const seen = new Set();
  return pois.filter((p) => { const k = `${p.ja}|${Math.round(p.x / 5)}|${Math.round(p.n / 5)}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
function norm(s) { return (s || '').toLowerCase().normalize('NFKC').replace(/[\s・·.,'’"()（）\-–—:：、。!！?？&＆/]/g, ''); }
function bestNameMatch(p, x, n, pois) {
  // Only stops that list their own name tokens are snapped, so a stop never jumps to a look-alike
  // (another ramen shop, a hospital with the temple's name). '=' means the whole name must match.
  const want = (p.osm ?? []).map((t) => (t.startsWith('=') ? { eq: true, t: norm(t.slice(1)) } : { eq: false, t: norm(t) }));
  if (!want.length) return null;
  let best = null;
  for (const q of pois) {
    const d = Math.hypot(q.x - x, q.n - n); if (d > 400) continue;
    const names = [norm(q.ja), norm(q.name)].filter(Boolean);
    const hit = want.some((w) => names.some((nm) => (w.eq ? nm === w.t : nm.includes(w.t))));
    if (!hit) continue;
    if (!best || d < best.d) best = { ...q, d };
  }
  return best;
}
function astar(graph, nearestNode, A, B) {
  const [s, ds] = nearestNode(A[0], A[1]), [t, dt] = nearestNode(B[0], B[1]);
  if (s == null || t == null || ds > 250 || dt > 250) return null;
  const pos = graph.nodes;
  const h = (id) => { const [x, y] = pos.get(id), [tx, ty] = pos.get(t); return Math.hypot(x - tx, y - ty); };
  const g = new Map([[s, 0]]), came = new Map();
  // binary heap
  const heap = [[h(s), s]];
  const push = (it) => { heap.push(it); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const closed = new Set();
  let iter = 0;
  while (heap.length && iter++ < 400000) {
    const [, u] = pop();
    if (u === t) { const path = [pos.get(t)]; let c = t; while (came.has(c)) { c = came.get(c); path.push(pos.get(c)); } return path.reverse(); }
    if (closed.has(u)) continue; closed.add(u);
    for (const [v, w] of graph.adj.get(u) ?? []) {
      const ng = g.get(u) + w;
      if (ng < (g.get(v) ?? Infinity)) { g.set(v, ng); came.set(v, u); push([ng + h(v), v]); }
    }
  }
  return null;
}

await fs.writeFile(path.join(OUT, 'index.json'), JSON.stringify(index));
report.finished = new Date().toISOString();
await fs.writeFile(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
notice(`done: ${report.legs} routed walks, ${report.snaps.length} stops matched to named places, ${report.warnings.length} warnings`);
if (GHA) for (const w of report.warnings.slice(0, 8)) console.log(`::warning::${w}`);
console.log('done');
