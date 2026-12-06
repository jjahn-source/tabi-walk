// Progress and settings, kept in this browser only.
const KEY = 'tw.save.v1';
const store = (() => { try { const s = window.localStorage; s.setItem('tw.t', '1'); s.removeItem('tw.t'); return s; } catch { return null; } })();

export function freshState() {
  return {
    dayIdx: 0, stopIdx: 0, clock: 15 * 60, team: 'crew', started: false,
    stamps: {}, confirmed: {}, paid: {}, spent: 0, suica: { balance: 5000 }, steps: 0, metres: 0,
    eggs: 0, flags: {}, kimono: null, quality: 'auto', names: ['You', 'Crew 2', 'Crew 3', 'Crew 4', 'Crew 5', 'Crew 6', 'Crew 7', 'Crew 8'],
  };
}
export function load() {
  try { const s = JSON.parse(store?.getItem(KEY) ?? 'null'); if (s && typeof s === 'object') return { ...freshState(), ...s, suica: { ...freshState().suica, ...(s.suica ?? {}) } }; } catch {}
  return freshState();
}
export function save(s) { try { store?.setItem(KEY, JSON.stringify(s)); } catch {} }
export function reset() { try { store?.removeItem(KEY); } catch {} return freshState(); }
