// All sound is synthesised (original): footsteps, Pon's chatter, the IC gate beep, station chimes,
// train rumble, a little ambient pad. Starts on the first tap (browsers require a gesture).
let ctx = null, master = null, on = true;
const store = (() => { try { return window.localStorage; } catch { return null; } })();
try { on = store?.getItem('tw.sound') !== '0'; } catch {}

export function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = on ? 0.55 : 0; master.connect(ctx.destination);
  } catch { ctx = null; }
}
export const soundOn = () => on;
export function setSound(v) { on = v; try { store?.setItem('tw.sound', v ? '1' : '0'); } catch {} if (master) master.gain.value = v ? 0.55 : 0; }

function tone(freq, dur, { type = 'sine', vol = 0.2, at = 0, attack = 0.005, release = null, slide = 0, dest = master } = {}) {
  if (!ctx || !dest) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (release ?? dur));
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + (release ?? dur) + 0.05);
}
function noise(dur, { vol = 0.15, at = 0, freq = 800, q = 1, type = 'bandpass' } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const b = ctx.createBuffer(1, len, ctx.sampleRate); const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = ctx.createBufferSource(); s.buffer = b;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(master); s.start(t);
}

export const sfx = {
  step() { noise(0.06, { vol: 0.08, freq: 500 + Math.random() * 300, q: 2 }); },
  tap() { tone(880, 0.06, { type: 'triangle', vol: 0.12 }); },
  ok() { tone(660, 0.08, { type: 'triangle', vol: 0.14 }); tone(990, 0.12, { type: 'triangle', vol: 0.14, at: 0.07 }); },
  // the IC gate "pi!"
  gate() { tone(2300, 0.09, { type: 'square', vol: 0.07 }); },
  gateNo() { tone(400, 0.12, { type: 'square', vol: 0.08 }); tone(400, 0.12, { type: 'square', vol: 0.08, at: 0.18 }); },
  stamp() { noise(0.12, { vol: 0.35, freq: 180, q: 0.7, type: 'lowpass' }); tone(140, 0.15, { type: 'sine', vol: 0.25, slide: 0.5 }); },
  coin() { tone(1318, 0.06, { type: 'square', vol: 0.06 }); tone(1760, 0.18, { type: 'square', vol: 0.06, at: 0.06 }); },
  door() { tone(1046, 0.5, { vol: 0.12, release: 0.7 }); tone(784, 0.6, { vol: 0.12, at: 0.35, release: 0.9 }); },
  // an original departure melody: short, bright, looping feel
  melody() {
    const n = [784, 988, 1175, 988, 1319, 1175, 988, 1175, 1568];
    n.forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.11, at: i * 0.17, release: 0.32 }));
  },
  // arrival chime: two-tone bell
  chime() { tone(1175, 0.8, { vol: 0.14, release: 1.2 }); tone(880, 1.0, { vol: 0.14, at: 0.45, release: 1.4 }); },
  ship() { tone(110, 1.2, { type: 'sawtooth', vol: 0.06, release: 1.4 }); tone(147, 1.2, { type: 'sawtooth', vol: 0.05, release: 1.4 }); },
  whoosh() { noise(0.5, { vol: 0.18, freq: 1200, q: 0.5 }); },
  shutter() { noise(0.05, { vol: 0.3, freq: 3000, q: 1 }); noise(0.07, { vol: 0.25, freq: 2000, q: 1, at: 0.08 }); },
  sizzle() { noise(0.7, { vol: 0.12, freq: 5000, q: 0.4, type: 'highpass' }); },
  boing() { tone(300, 0.25, { type: 'sine', vol: 0.18, slide: 2.4 }); },
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.12, at: i * 0.1, release: 0.3 })); tone(1047, 0.6, { type: 'triangle', vol: 0.12, at: 0.45, release: 0.8 }); },
};

// Pon's chatter: one soft blip per character, pitch follows a little melody (like a game NPC voice)
let lastBlip = 0;
export function blip(ch, i) {
  if (!ctx || !on) return;
  const now = performance.now(); if (now - lastBlip < 45) return; lastBlip = now;
  if (/[\s.,!?、。！？…]/.test(ch)) return;
  const base = 520 + ((ch.charCodeAt(0) * 37) % 9) * 38 + Math.sin(i * 0.7) * 40;
  tone(base, 0.06, { type: 'triangle', vol: 0.07, slide: 1.12 });
}

// looping rumble for rides
let rumble = null;
export function rumbleStart(kind = 'train') {
  if (!ctx) return; rumbleStop();
  const len = ctx.sampleRate * 2; const b = ctx.createBuffer(1, len, ctx.sampleRate); const d = b.getChannelData(0);
  let last = 0; for (let i = 0; i < len; i++) { last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = last * 6; }
  const s = ctx.createBufferSource(); s.buffer = b; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = kind === 'shinkansen' ? 380 : kind === 'boat' ? 160 : 240;
  const g = ctx.createGain(); g.gain.value = kind === 'ropeway' ? 0.08 : 0.22;
  s.connect(f); f.connect(g); g.connect(master); s.start();
  // clack-clack for trains
  let iv = null;
  if (kind === 'train') iv = setInterval(() => { noise(0.05, { vol: 0.1, freq: 900, q: 3 }); noise(0.05, { vol: 0.1, freq: 900, q: 3, at: 0.12 }); }, 1100);
  rumble = { s, g, iv };
}
export function rumbleStop() {
  if (!rumble) return;
  try { rumble.g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4); rumble.s.stop(ctx.currentTime + 0.5); } catch {}
  clearInterval(rumble.iv); rumble = null;
}

// ambient city pad: two soft detuned tones + distant noise; louder at night with crickets in Hakone
let amb = null;
export function ambience(kind = 'city') {
  if (!ctx) return;
  if (amb?.kind === kind) return;
  if (amb) { amb.nodes.forEach((n) => { try { n.stop(); } catch {} }); amb = null; }
  const g = ctx.createGain(); g.gain.value = 0.05; g.connect(master);
  const nodes = [];
  const chords = { city: [196, 247, 294], mountain: [174.6, 220, 261.6], kyoto: [146.8, 220, 293.7], night: [164.8, 196, 246.9] }[kind] ?? [196, 247, 294];
  for (const f of chords) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; const og = ctx.createGain(); og.gain.value = 0.25; o.connect(og); og.connect(g); o.start(); nodes.push(o); const l = ctx.createOscillator(); l.frequency.value = 0.05 + Math.random() * 0.1; const lg = ctx.createGain(); lg.gain.value = 0.15; l.connect(lg); lg.connect(og.gain); l.start(); nodes.push(l); }
  amb = { kind, nodes };
}
