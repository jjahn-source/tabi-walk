// OpenStreetMap from Geofabrik extracts, read with osmium, returned in the same shape the Overpass
// API gives ("out geom" ways, "out center" places), so the world builder doesn't care which it got.
// Much faster and more reliable than the public Overpass servers for a whole trip's worth of areas.
import fs from 'node:fs/promises';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import readline from 'node:readline';
import path from 'node:path';

const run = promisify(execFile);
const BATCH = 8;
function memNote() {
  try {
    const m = Object.fromEntries(readFileSync('/proc/meminfo', 'utf8').split('\n').filter(Boolean).map((l) => { const [k, v] = l.split(':'); return [k, parseInt(v)]; }));
    return `${(m.MemAvailable / 1048576).toFixed(1)} GB free`;
  } catch { return 'mem ?'; }
}
const DIR = '.cache/osm';
const PBF = {
  kanto: 'https://download.geofabrik.de/asia/japan/kanto-latest.osm.pbf',
  kansai: 'https://download.geofabrik.de/asia/japan/kansai-latest.osm.pbf',
  chubu: 'https://download.geofabrik.de/asia/japan/chubu-latest.osm.pbf',
};
// which extracts cover each game region (Gotemba is in Shizuoka, part of Chubu)
export const REGION_PBFS = { tokyo: ['kanto'], hakone: ['kanto', 'chubu'], osaka: ['kansai'], kyoto: ['kansai'], nara: ['kansai'] };

export async function haveOsmium() {
  try { await run('osmium', ['--version']); return true; } catch { return false; }
}
async function ensurePbf(name) {
  await fs.mkdir(DIR, { recursive: true });
  const file = path.join(DIR, `${name}.osm.pbf`);
  if (existsSync(file)) return file;
  const res = await fetch(PBF[name], { headers: { 'User-Agent': 'tabi-walk world builder' } });
  if (!res.ok) throw new Error(`geofabrik ${name}: ${res.status}`);
  const tmp = file + '.part';
  await fs.writeFile(tmp, Buffer.from(await res.arrayBuffer()));
  await fs.rename(tmp, file);
  return file;
}

const dec = (s) => s.replace(/%([0-9a-fA-F]+)%/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
function tags(s) {
  const t = {};
  if (!s) return t;
  for (const kv of s.split(',')) { const i = kv.indexOf('='); if (i > 0) t[dec(kv.slice(0, i))] = dec(kv.slice(i + 1)); }
  return t;
}

// filters mirroring the Overpass query in build-world.mjs
const RAIL = /^(rail|subway|light_rail|monorail|tram|narrow_gauge|funicular|platform)$/;
function wayWanted(t, withBuildings) {
  return !!(t.highway || (t.railway && RAIL.test(t.railway)) || t.aerialway || t.natural === 'water' || /^(river|canal|stream)$/.test(t.waterway ?? '')
    || /^(park|garden|playground|pitch)$/.test(t.leisure ?? '') || /^(grass|forest|cemetery|meadow|recreation_ground|religious)$/.test(t.landuse ?? '')
    || /^(wood|scrub|grassland)$/.test(t.natural ?? '') || /^(place_of_worship|parking)$/.test(t.amenity ?? '') || (withBuildings && t.building));
}
const AMEN = /^(restaurant|cafe|bar|pub|fast_food|karaoke_box|ice_cream|food_court|cinema|theatre|nightclub|place_of_worship|public_bath|bank|pharmacy)$/;
const LEIS = /^(amusement_arcade|adult_gaming_centre|park|garden|sauna|water_park|bowling_alley)$/;
function placeWanted(t) {
  return /^(subway_entrance|train_station_entrance)$/.test(t.railway ?? '') || (t.entrance && t.railway) || t.railway === 'station' || t.public_transport === 'station'
    || t.highway === 'bus_stop' || t.natural === 'tree' || t.highway === 'street_lamp' || t.amenity === 'vending_machine'
    || /^(crossing|traffic_signals)$/.test(t.highway ?? '')
    || (t.name && (AMEN.test(t.amenity ?? '') || t.shop || t.tourism || LEIS.test(t.leisure ?? '') || t.historic || t.building));
}

// Cut every block of a region out of each extract in one pass (osmium reads the big file once).
export async function prepareBlocks(region, blocks) {
  const todo = [];
  for (const b of blocks) { try { await fs.access(path.join(DIR, `${b.key}.json`)); } catch { todo.push(b); } }
  if (!todo.length) return;
  for (const name of REGION_PBFS[region]) {
    const pbf = await ensurePbf(name);
    // Small batches: every output of one osmium pass keeps its own id sets and write buffers, and a
    // pass with dozens of outputs got the runner killed for memory. 8 at a time stays well under 2 GB.
    for (let i = 0; i < todo.length; i += BATCH) {
      const part = todo.slice(i, i + BATCH);
      const cfg = { directory: path.resolve(DIR), extracts: part.map((b) => ({ output: `${b.key}_${name}.pbf`, output_format: 'pbf', bbox: [b.bb.w, b.bb.s, b.bb.e, b.bb.n] })) };
      const cfgFile = path.join(DIR, `cfg_${region}_${name}_${i}.json`);
      await fs.writeFile(cfgFile, JSON.stringify(cfg));
      const t0 = Date.now();
      try {
        await run('osmium', ['extract', '-c', cfgFile, '--strategy', 'complete_ways', '--overwrite', pbf], { maxBuffer: 1 << 26 });
      } catch (e) {
        // leave the blocks to osmBlock, which cuts them one at a time
        console.log(`  osmium batch failed (${String(e.message).split('\n')[0]}); blocks will be cut one by one`);
        for (const b of part) await fs.rm(path.join(DIR, `${b.key}_${name}.pbf`), { force: true });
      }
      await fs.rm(cfgFile, { force: true });
      console.log(`  ${region}/${name}: cut ${Math.min(i + BATCH, todo.length)}/${todo.length} blocks (${((Date.now() - t0) / 1000).toFixed(0)} s, ${memNote()})`);
    }
  }
}

// Returns { elements } for a bbox {s,w,n,e}, like an Overpass JSON answer.
export async function osmBlock(region, bb, withBuildings, key) {
  const out = path.join(DIR, `${key}.json`);
  try { return JSON.parse(await fs.readFile(out, 'utf8')); } catch {}
  const nodes = new Map(); // id -> [lat, lon]
  const elements = [];
  const ways = [], rels = [];
  for (const name of REGION_PBFS[region]) {
    const pbf = await ensurePbf(name);
    const cut = path.join(DIR, `${key}_${name}.pbf`);
    if (!existsSync(cut)) await run('osmium', ['extract', '-b', `${bb.w},${bb.s},${bb.e},${bb.n}`, '--strategy', 'complete_ways', '--overwrite', '-o', cut, pbf], { maxBuffer: 1 << 26 });
    const opl = cut.replace(/\.pbf$/, '.opl');
    await run('osmium', ['cat', '--overwrite', '-f', 'opl,add_metadata=false', '-o', opl, cut], { maxBuffer: 1 << 26 });
    const rl = readline.createInterface({ input: createReadStream(opl), crlfDelay: Infinity });
    for await (const line of rl) {
      const type = line[0];
      const fields = line.split(' ');
      const id = Number(fields[0].slice(1));
      let T = '', x = null, y = null, N = '', M = '';
      for (const f of fields.slice(1)) {
        const c = f[0], v = f.slice(1);
        if (c === 'T') T = v; else if (c === 'x') x = v; else if (c === 'y') y = v; else if (c === 'N') N = v; else if (c === 'M') M = v;
      }
      if (type === 'n') {
        if (x === '' || x == null) continue;
        const lat = Number(y), lon = Number(x);
        nodes.set(id, [lat, lon]);
        if (T) { const t = tags(T); if (placeWanted(t)) elements.push({ type: 'node', id, lat, lon, tags: t }); }
      } else if (type === 'w') {
        ways.push({ id, t: T ? tags(T) : {}, nds: N ? N.split(',').map((s) => Number(s.slice(1))) : [] });
      } else if (type === 'r') {
        if (!T) continue; const t = tags(T);
        if (t.natural === 'water' || (t.type === 'multipolygon' && t.natural === 'water')) rels.push({ id, t, members: M ? M.split(',').map((m) => { const [ref, role] = m.split('@'); return { type: ref[0], ref: Number(ref.slice(1)), role: dec(role ?? '') }; }) : [] });
      }
    }
    await fs.rm(opl, { force: true }); await fs.rm(cut, { force: true });
  }
  const wayGeom = new Map();
  for (const w of ways) {
    const geometry = []; const ids = [];
    for (const n of w.nds) { const p = nodes.get(n); if (p) { geometry.push({ lat: p[0], lon: p[1] }); ids.push(n); } }
    if (geometry.length < 2) continue;
    wayGeom.set(w.id, geometry);
    if (wayWanted(w.t, withBuildings)) elements.push({ type: 'way', id: w.id, nodes: ids, geometry, tags: w.t });
    if (w.t.name && placeWanted(w.t)) {
      let la = 0, lo = 0; for (const g of geometry) { la += g.lat; lo += g.lon; }
      elements.push({ type: 'way', id: w.id, center: { lat: la / geometry.length, lon: lo / geometry.length }, tags: w.t });
    }
  }
  for (const r of rels) {
    const members = r.members.filter((m) => m.type === 'w' && wayGeom.has(m.ref)).map((m) => ({ type: 'way', ref: m.ref, role: m.role, geometry: wayGeom.get(m.ref) }));
    if (members.length) elements.push({ type: 'relation', id: r.id, tags: r.t, members });
  }
  const res = { elements };
  await fs.writeFile(out, JSON.stringify(res));
  return res;
}
