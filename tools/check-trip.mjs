// Checks the game data against the trip doc: every time, price, phone number and floor in the doc
// must appear in src/data/trip.js, and every stop must have coordinates and known lines.
import fs from 'node:fs';
import { DAYS, LINES } from '../src/data/trip.js';

const doc = fs.readFileSync('src/data/itinerary-source.md', 'utf8').replace(/\\/g, '');
const js = fs.readFileSync('src/data/trip.js', 'utf8');
let bad = 0;
for (const [re, kind] of [[/\b\d{1,2}:\d{2}\b/g, 'time'], [/¥[\d,]+/g, 'price'], [/\b0\d{1,3}-\d{2,4}-\d{4}\b/g, 'phone'], [/\b\d{1,2}F\b/g, 'floor'], [/Car \d+/g, 'car']]) {
  for (const m of new Set(doc.match(re) ?? [])) {
    const alt = kind === 'time' && m.length === 4 ? '0' + m : m;
    if (!js.includes(m) && !js.includes(alt)) { console.log(`missing ${kind}: ${m}`); bad++; }
  }
}
for (const d of DAYS) for (const s of d.stops) {
  if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) { console.log('no coordinates:', s.id); bad++; }
  for (const r of s.go?.rides ?? []) if (!LINES[r.line]) { console.log('unknown line:', s.id, r.line); bad++; }
}
console.log(bad ? `${bad} problem(s)` : `ok: ${DAYS.length} days, ${DAYS.reduce((a, d) => a + d.stops.length, 0)} stops`);
process.exit(bad ? 1 : 0);
