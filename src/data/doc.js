// The trip doc itself, parsed at runtime so the game can always show the original wording.
import raw from './itinerary-source.md?raw';

const clean = (s) => s.replace(/\\~/g, '~').replace(/\\_/g, '_').replace(/\\/g, '').trim();

export const DOC = (() => {
  const days = {};
  let cur = null;
  for (const line of raw.split('\n')) {
    const h = line.match(/^## (\w{3}) Dec (\d+)(?: \(([^)]+)\))?: (.*)$/);
    if (h) { const date = `2026-12-${h[2].padStart(2, '0')}`; cur = days[date] ??= { date, sections: [] }; cur.sections.push({ title: clean(`${h[1]} Dec ${h[2]}${h[3] ? ` (${h[3]})` : ''}: ${h[4]}`), rows: [], paras: [] }); continue; }
    if (/^## /.test(line)) { cur = null; continue; }
    if (!cur) continue;
    const sec = cur.sections[cur.sections.length - 1];
    if (line.startsWith('|')) {
      if (/^\|\s*(Time|---)/.test(line)) continue;
      const cells = line.split('|').slice(1, -1).map(clean);
      if (cells.length >= 2) sec.rows.push({ t: cells[0], plan: cells[1], notes: cells[2] ?? '' });
    } else if (line.trim()) sec.paras.push(clean(line));
  }
  return days;
})();

const tnorm = (t) => t.replace(/\*\*/g, '').replace(/^Mon ~/, '').replace(/^~/, '').replace(/^(\d):/, '0$1:');
const tmin = (t) => { const m = tnorm(t).match(/^(\d{2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
const TRAVEL = /→|^(Train|Bus|Leave|Ropeway|Replacement|Shinkansen|Romancecar|T bus|Yurakucho|Kintetsu|Keihan|Midosuji|Airport limousine|JR |To |Fukutoshin|Ginza Line|Last trains|2 taxis|Arrive Shin)/;
const cache = new Map();
const GENERIC = new Set(['dinner', 'lunch', 'breakfast', 'check', 'night', 'shinjuku', 'osaka', 'tokyo', 'station', 'event', 'opening', 'arrive', 'tickets', 'bought', 'shopping', 'challenge', 'about']);
// Every row of the day's doc is attached to exactly one stop: the stop it happens at, or, for a
// ride or a walk, the stop it takes you to. Rows without a clock time follow their neighbours.
function assign(date, stops) {
  const key = date + stops.map((s) => s.id).join();
  if (cache.has(key)) return cache.get(key);
  const d = DOC[date]; const out = new Map(stops.map((s) => [s.id, []]));
  if (!d) return out;
  const rows = d.sections.flatMap((s) => s.rows);
  const sm = stops.map((s) => ({ s, m: tmin(s.t) + (s.nextDay ? 1440 : 0) }));
  let lastIdx = 0;
  rows.forEach((r) => {
    let m = tmin(r.t); if (m != null && /^Mon/.test(r.t)) m += 1440;
    let idx;
    if (m == null) {
      const words = (r.plan.match(/[A-Za-z][A-Za-z-]{4,}/g) ?? []).map((w) => w.toLowerCase()).filter((w) => !GENERIC.has(w));
      const match = (x) => words.some((w) => x.s.name.toLowerCase().includes(w));
      let hit = sm.findIndex((x, i) => i >= lastIdx && match(x)); if (hit < 0) hit = sm.findIndex(match);
      idx = hit >= 0 ? hit : lastIdx;
    }
    else if (TRAVEL.test(r.plan)) { idx = sm.findIndex((x) => x.m >= m); if (idx < 0) idx = sm.length - 1; }
    else { idx = 0; sm.forEach((x, i) => { if (x.m <= m) idx = i; }); }
    lastIdx = idx;
    out.get(sm[idx].s.id).push(r);
  });
  cache.set(key, out);
  return out;
}
export function docRowsFor(stop, date, stops) {
  const d = DOC[date]; if (!d) return [];
  if (stops) { const a = assign(date, stops).get(stop.id); if (a?.length) return a; }
  const rows = d.sections.flatMap((s) => s.rows);
  return rows.filter((r) => tnorm(r.t).startsWith(stop.t)).slice(0, 4);
}
