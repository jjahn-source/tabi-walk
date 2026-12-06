// Small games at certain stops. Each is a canvas toy; tap Done to leave.

function run(ui, title, intro, setup) {
  return new Promise((resolve) => {
    const g = ui.minigame(title, intro);
    const c = g.canvas, x = c.getContext('2d');
    const st = { t: 0, over: false };
    const api = setup({ c, x, st, g });
    let last = performance.now(), raf;
    const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; st.t += dt; x.clearRect(0, 0, 600, 600); api.draw(dt); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    const pt = (e) => { const r = c.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * 600, ((e.clientY - r.top) / r.height) * 600]; };
    c.addEventListener('pointerdown', (e) => { e.preventDefault(); api.down?.(...pt(e)); });
    c.addEventListener('pointermove', (e) => api.move?.(...pt(e)));
    c.addEventListener('pointerup', (e) => api.up?.(...pt(e)));
    g.done.addEventListener('click', () => { cancelAnimationFrame(raf); g.root.remove(); api.end?.(); resolve(); });
  });
}
const font = (s, w = 900) => `${w} ${s}px "Zen Maru Gothic", "Hiragino Sans", sans-serif`;

// ---------------------------------------------------------------- yakiniku: flip each piece when it browns, pull it before it burns
function yakiniku(name) {
  return {
    label: '🥩 Grill game',
    play: (ui, S, { sfx }) => run(ui, `${name}: the grill`, 'Tap a piece to flip it once it browns. Tap again to eat it before it burns.', ({ x, g }) => {
      const meat = []; let eaten = 0, burnt = 0;
      const spawn = () => { if (meat.length < 7) meat.push({ px: 130 + Math.random() * 340, py: 140 + Math.random() * 320, side: 0, cook: [0, 0], r: 34 + Math.random() * 10, kind: Math.random() > 0.5 ? 'horumon' : 'wagyu' }); };
      for (let i = 0; i < 4; i++) spawn();
      let sp = 0;
      return {
        draw(dt) {
          sp += dt; if (sp > 1.6) { sp = 0; spawn(); }
          x.fillStyle = '#2b2230'; x.fillRect(0, 0, 600, 600);
          // grill
          x.fillStyle = '#3a3340'; x.beginPath(); x.arc(300, 300, 260, 0, 7); x.fill();
          x.strokeStyle = '#6a6070'; x.lineWidth = 6; for (let i = -240; i <= 240; i += 30) { x.beginPath(); x.moveTo(300 + i, 300 - Math.sqrt(260 * 260 - i * i)); x.lineTo(300 + i, 300 + Math.sqrt(260 * 260 - i * i)); x.stroke(); }
          const glow = x.createRadialGradient(300, 300, 20, 300, 300, 260); glow.addColorStop(0, 'rgba(255,120,40,.35)'); glow.addColorStop(1, 'rgba(255,60,20,0)'); x.fillStyle = glow; x.fillRect(0, 0, 600, 600);
          for (const m of meat) {
            m.cook[m.side] += dt * (0.22 + (m.kind === 'horumon' ? 0.05 : 0));
            const c = m.cook[m.side];
            const raw = m.kind === 'wagyu' ? [214, 70, 90] : [235, 170, 160], done = [140, 80, 40], burn = [40, 30, 30];
            const lerp = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, t))));
            const col = c < 1 ? lerp(raw, done, c) : lerp(done, burn, (c - 1) * 1.4);
            x.fillStyle = `rgb(${col})`; x.beginPath(); x.ellipse(m.px, m.py, m.r, m.r * 0.7, 0.3, 0, 7); x.fill();
            if (m.kind === 'wagyu') { x.strokeStyle = 'rgba(255,255,255,.4)'; x.lineWidth = 3; x.beginPath(); x.moveTo(m.px - 20, m.py - 5); x.quadraticCurveTo(m.px, m.py + 10, m.px + 20, m.py - 3); x.stroke(); }
            if (c > 1.7) { m.dead = true; burnt++; sfx.gateNo(); }
            if (c > 0.85 && c < 1.3) { x.fillStyle = '#ffc83d'; x.font = font(22); x.textAlign = 'center'; x.fillText(m.side ? 'EAT!' : 'FLIP!', m.px, m.py - m.r - 6); }
          }
          for (let i = meat.length - 1; i >= 0; i--) if (meat[i].dead) meat.splice(i, 1);
          g.a.textContent = `Eaten: ${eaten}`; g.b.textContent = `Burnt: ${burnt}`;
          if (Math.random() < dt * 4) sfx.sizzle?.();
        },
        down(px, py) {
          for (const m of meat) if (Math.hypot(px - m.px, py - m.py) < m.r + 12) {
            const c = m.cook[m.side];
            if (m.side === 0) { if (c > 0.8) { m.side = 1; sfx.tap(); } }
            else if (c > 0.8) { m.dead = true; eaten++; sfx.ok(); }
            return;
          }
        },
        end() { S.flags.grillBest = Math.max(S.flags.grillBest ?? 0, eaten); },
      };
    }),
    after: (S) => `Grill record: <b>${S.flags.grillBest ?? 0}</b> pieces.`,
  };
}

export const MINIGAMES = {
  'd15-tokiwatei': yakiniku('Tokiwatei'),
  'd17-yazawa': yakiniku('Yazawa'),
  'd21-yakinikum': yakiniku('Yakiniku M'),

  'd20-owakudani': {
    label: '🥚 Eat black eggs',
    play: (ui, S, { sfx }) => run(ui, 'Black eggs', 'Eggs are ¥500 for 4. Each one adds 7 years to your life, says the legend. Tap to peel and eat.', ({ x, g }) => {
      let eggs = 4, eaten = 0, anim = 0;
      return {
        draw(dt) {
          anim = Math.max(0, anim - dt);
          x.fillStyle = '#c9b48a'; x.fillRect(0, 0, 600, 600);
          for (let i = 0; i < 8; i++) { x.fillStyle = `rgba(255,255,255,${0.25 + 0.1 * Math.sin(Date.now() / 300 + i)})`; x.beginPath(); x.arc(80 + i * 65, 120 - ((Date.now() / 20 + i * 40) % 120), 40, 0, 7); x.fill(); }
          for (let i = 0; i < eggs; i++) { x.fillStyle = '#1a1622'; x.beginPath(); x.ellipse(150 + i * 100, 360, 38, 50, 0, 0, 7); x.fill(); x.fillStyle = 'rgba(255,255,255,.2)'; x.beginPath(); x.ellipse(138 + i * 100, 340, 10, 16, -0.4, 0, 7); x.fill(); }
          x.fillStyle = '#15121a'; x.font = font(44); x.textAlign = 'center'; x.fillText(`+${(S.eggs) * 7} years`, 300, 520);
          if (anim > 0) { x.fillStyle = '#e8323c'; x.font = font(70); x.fillText('+7!', 300, 250 - (1 - anim) * 60); }
          g.a.textContent = `Eaten: ${eaten}`; g.b.textContent = eggs ? `${eggs} left` : 'Buy more? ¥500';
        },
        down() {
          if (!eggs) { eggs = 4; S.spent += 500 / 8; sfx.coin(); return; }
          eggs--; eaten++; S.eggs++; anim = 1; sfx.boing();
        },
      };
    }),
    after: (S) => `Total from black eggs: <b>+${S.eggs * 7} years</b>. Worth the smell.`,
  },

  'd24-deer': {
    label: '🦌 Bow to the deer',
    play: (ui, S, { sfx }) => run(ui, 'Nara deer', 'Bow (tap and hold), then let go. A deer that sees you bow will bow back. Feed it a senbei cracker.', ({ x, g }) => {
      let bowing = 0, hold = false, deerBow = 0, fed = 0, wait = 0;
      return {
        draw(dt) {
          bowing += (hold ? 1 : -1) * dt * 2.5; bowing = Math.max(0, Math.min(1, bowing));
          if (bowing > 0.8 && !hold) wait = 0.6;
          if (wait > 0) { wait -= dt; if (wait <= 0) { deerBow = 1; sfx.boing(); } }
          deerBow = Math.max(0, deerBow - dt * 0.8);
          x.fillStyle = '#9fd36b'; x.fillRect(0, 300, 600, 300); x.fillStyle = '#bfe7ff'; x.fillRect(0, 0, 600, 300);
          // deer
          x.save(); x.translate(400, 380); x.fillStyle = '#a0703f'; x.fillRect(-70, -40, 140, 60);
          for (const lx of [-55, -30, 35, 55]) x.fillRect(lx, 20, 10, 70);
          x.save(); x.translate(60, -40); x.rotate(-0.4 - deerBow * 0.9); x.fillRect(-12, -70, 24, 70); x.fillRect(-20, -95, 50, 30); x.restore(); x.restore();
          // you
          x.save(); x.translate(160, 420); x.fillStyle = '#e8323c'; x.rotate(bowing * 0.9); x.fillRect(-25, -110, 50, 110); x.fillStyle = '#f5d2b3'; x.beginPath(); x.arc(0, -135, 32, 0, 7); x.fill(); x.restore();
          x.fillStyle = '#15121a'; x.font = font(30); x.textAlign = 'center'; x.fillText(deerBow > 0.3 ? 'お辞儀！ It bowed back!' : hold ? 'Bowing…' : 'Hold to bow', 300, 80);
          g.a.textContent = `Crackers given: ${fed}`; g.b.textContent = '';
        },
        down() { hold = true; },
        up() { hold = false; if (deerBow > 0.3) { fed++; sfx.ok(); } },
        end() { S.flags.deerBows = (S.flags.deerBows ?? 0) + fed; },
      };
    }),
    after: () => 'Deer are polite, but they will also eat your map. Keep paper away.',
  },

  'd25-yaekatsu': {
    label: '🍢 No double dipping',
    play: (ui, S, { sfx }) => run(ui, 'Kushikatsu sauce', 'House rule: dip each skewer in the shared sauce ONCE. Tap the skewer to dip it, then tap EAT. Don\'t dip a bitten one!', ({ x, g }) => {
      let state = 'fresh', score = 0, fouls = 0, y = 0;
      return {
        draw(dt) {
          y += ((state === 'dipping' ? 1 : 0) - y) * dt * 8;
          x.fillStyle = '#5a3a22'; x.fillRect(0, 0, 600, 600);
          x.fillStyle = '#2b1a10'; x.fillRect(120, 380, 360, 140); x.fillStyle = '#4a2a12'; x.fillRect(130, 390, 340, 50);
          x.save(); x.translate(300, 160 + y * 210); x.fillStyle = '#d9a35a'; x.fillRect(-6, -140, 12, 150);
          x.fillStyle = state === 'bitten' ? '#c98a3a' : '#e0a040'; x.beginPath(); x.ellipse(0, 40, 44, 60, 0, 0, 7); x.fill();
          if (state === 'bitten') { x.fillStyle = '#5a3a22'; x.beginPath(); x.arc(30, 0, 26, 0, 7); x.fill(); }
          if (state === 'dipped' || state === 'bitten') { x.fillStyle = 'rgba(60,30,10,.8)'; x.fillRect(-44, 70, 88, 30); }
          x.restore();
          x.fillStyle = '#fff'; x.font = font(26); x.textAlign = 'center';
          x.fillText(state === 'fresh' ? 'Tap skewer to dip' : state === 'dipped' ? 'Tap top half to EAT' : state === 'bitten' ? 'Bitten! Tap to finish (no dipping)' : '', 300, 60);
          g.a.textContent = `Eaten: ${score}`; g.b.textContent = `Fouls: ${fouls}`;
        },
        down(px, py) {
          if (state === 'fresh') { state = 'dipping'; setTimeout(() => { state = 'dipped'; }, 350); sfx.tap(); }
          else if (state === 'dipped') { if (py < 300) { state = 'bitten'; sfx.ok(); } else { fouls++; sfx.gateNo(); ui.toast('Double dip! The chef is watching.'); } }
          else if (state === 'bitten') { if (py > 330) { fouls++; sfx.gateNo(); ui.toast('No double dipping!'); } else { score++; state = 'fresh'; sfx.coin(); } }
        },
        end() { S.flags.kushi = score; },
      };
    }),
    after: () => 'Remember: one dip. Use the cabbage to scoop more sauce.',
  },

  'd15-goldengai': {
    label: '🍶 Split into bars',
    play: (ui, S, { sfx }) => run(ui, 'Golden Gai seating', 'Most bars seat about 6. Drag the 8 of you into two bars, groups of 4.', ({ x, g }) => {
      const ppl = Array.from({ length: 8 }, (_, i) => ({ px: 90 + i * 60, py: 520, i }));
      const bars = [{ x: 60, y: 80, w: 220, h: 300, n: 'Bar A', cap: 6 }, { x: 320, y: 80, w: 220, h: 300, n: 'Bar B', cap: 6 }];
      let drag = null, won = false;
      const cols = ['#e8323c', '#3a7bd5', '#3fb34f', '#ffc83d', '#9b6bd6', '#15121a', '#ff8a3d', '#f2efe6'];
      const inBar = (p) => bars.findIndex((b) => p.px > b.x && p.px < b.x + b.w && p.py > b.y && p.py < b.y + b.h);
      return {
        draw() {
          x.fillStyle = '#1d1b3a'; x.fillRect(0, 0, 600, 600);
          for (const b of bars) { x.fillStyle = '#3a2a22'; x.fillRect(b.x, b.y, b.w, b.h); x.fillStyle = '#ffc83d'; x.font = font(24); x.textAlign = 'center'; x.fillText(`${b.n} · seats ~${b.cap}`, b.x + b.w / 2, b.y - 12); x.fillStyle = '#e8323c'; for (let k = 0; k < 4; k++) { x.beginPath(); x.ellipse(b.x + 30 + k * 54, b.y + 20, 14, 18, 0, 0, 7); x.fill(); } }
          for (const p of ppl) { x.fillStyle = cols[p.i]; x.beginPath(); x.arc(p.px, p.py, 24, 0, 7); x.fill(); x.fillStyle = '#f5d2b3'; x.beginPath(); x.arc(p.px, p.py - 30, 16, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = font(14); x.fillText(S.names?.[p.i]?.slice(0, 6) ?? '', p.px, p.py + 44); }
          const a = ppl.filter((p) => inBar(p) === 0).length, b = ppl.filter((p) => inBar(p) === 1).length;
          g.a.textContent = `Bar A: ${a}`; g.b.textContent = `Bar B: ${b}`;
          if (a === 4 && b === 4) { if (!won) { won = true; sfx.fanfare(); } x.fillStyle = '#ffc83d'; x.font = font(40); x.fillText('Kanpai! 乾杯', 300, 440); }
        },
        down(px, py) { drag = ppl.find((p) => Math.hypot(p.px - px, p.py - py) < 34); },
        move(px, py) { if (drag) { drag.px = px; drag.py = py; } },
        up() { drag = null; },
      };
    }),
    after: () => 'Two groups of 4. Swap bars after a round or two.',
  },

  'd26-sushiyuu': {
    label: '⏱ Arrive on time',
    play: (ui, S, { sfx }) => run(ui, 'Sushi Yuu at 17:30', 'Don\'t arrive early; 30+ min late counts as a cancellation (full charge within 72 h). Stop the clock between 17:25 and 17:35.', ({ x, g }) => {
      let ang = 0, stopped = false, result = '';
      return {
        draw(dt) {
          if (!stopped) ang += dt * 2.2;
          const min = 17 * 60 + 10 + ((ang * 10) % 30);
          x.fillStyle = '#fff8e7'; x.fillRect(0, 0, 600, 600);
          x.strokeStyle = '#15121a'; x.lineWidth = 10; x.beginPath(); x.arc(300, 300, 220, 0, 7); x.stroke();
          x.fillStyle = '#3fb34f'; x.beginPath(); x.moveTo(300, 300); x.arc(300, 300, 210, -Math.PI / 2 + (15 / 30) * 2 * Math.PI, -Math.PI / 2 + (25 / 30) * 2 * Math.PI); x.closePath(); x.fill();
          x.fillStyle = '#15121a'; x.font = font(18); x.textAlign = 'center'; for (const [lab, mm] of [['17:10', 0], ['17:20', 10], ['17:30', 20]]) { const aa = -Math.PI / 2 + (mm / 30) * 2 * Math.PI; x.fillText(lab, 300 + Math.cos(aa) * 245, 306 + Math.sin(aa) * 245); }
          const a = -Math.PI / 2 + ((min - 17 * 60 - 10) / 30) * Math.PI * 2;
          x.strokeStyle = '#e8323c'; x.lineWidth = 12; x.beginPath(); x.moveTo(300, 300); x.lineTo(300 + Math.cos(a) * 190, 300 + Math.sin(a) * 190); x.stroke();
          x.fillStyle = '#15121a'; x.font = font(60, 900); x.textAlign = 'center'; x.fillText(`${Math.floor(min / 60)}:${String(Math.floor(min % 60)).padStart(2, '0')}`, 300, 320);
          if (result) { x.font = font(30); x.fillText(result, 300, 560); }
          g.a.textContent = 'Tap to stop'; g.b.textContent = '';
          if (stopped && !result) { const m = Math.floor(min % 60); result = m < 25 ? 'Too early! Wait outside.' : m <= 35 ? 'Perfect. いらっしゃい!' : 'Cutting it close…'; (m >= 25 && m <= 35 ? sfx.fanfare : sfx.gateNo)(); }
        },
        down() { if (stopped) { stopped = false; result = ''; } else stopped = true; },
      };
    }),
    after: () => 'Exit 10 at Ginza-itchome, then up to 8F. Aim to arrive right at 17:30.',
  },

  'd23-kimono': {
    label: '👘 Pick a kimono',
    play: (ui, S, { sfx }) => run(ui, 'Kimono Okamoto', 'Men\'s plan ¥4,378. Tap a colour; you\'ll wear it in the game until the 16:30 return.', ({ x, g }) => {
      const cols = [['Indigo', 0x2c3e75], ['Charcoal', 0x3a3a44], ['Forest', 0x2f5f3f], ['Wine', 0x6b1f2f], ['Sand', 0x9c7b5c], ['Navy stripe', 0x1d2b5a]];
      let pick = S.kimono ?? null;
      return {
        draw() {
          x.fillStyle = '#efe4cc'; x.fillRect(0, 0, 600, 600);
          cols.forEach(([n, c], i) => { const px = 60 + (i % 3) * 180, py = 70 + Math.floor(i / 3) * 250; x.fillStyle = '#' + c.toString(16).padStart(6, '0'); x.beginPath(); x.moveTo(px + 30, py); x.lineTo(px + 130, py); x.lineTo(px + 150, py + 180); x.lineTo(px + 10, py + 180); x.fill(); x.fillStyle = '#ffc83d'; x.fillRect(px + 22, py + 80, 116, 24); x.fillStyle = '#15121a'; x.font = font(20); x.textAlign = 'center'; x.fillText(n, px + 80, py + 210); if (pick === c) { x.strokeStyle = '#e8323c'; x.lineWidth = 8; x.strokeRect(px - 6, py - 10, 172, 236); } });
          g.a.textContent = pick ? 'Looking sharp' : 'Pick one'; g.b.textContent = '¥4,378';
        },
        down(px, py) { const i = Math.floor((px - 40) / 180) + 3 * (py > 320 ? 1 : 0); if (cols[i]) { pick = cols[i][1]; S.kimono = pick; sfx.ok(); } },
      };
    }),
    after: () => 'Return by 16:30 (last return 17:50). Watch your sleeves on the stone slopes.',
  },

  'd27-thermae': {
    label: '😴 24-hour challenge',
    play: (ui, S, { sfx }) => run(ui, 'Stay awake', 'Thermae-yu is open 24 hours (¥2,300 extra past midnight). Your eyes keep closing: tap to stay awake until the 6:00 Tsukiji breakfast.', ({ x, g }) => {
      let eyes = 1, clock = 22 * 60, fails = 0, done = false;
      return {
        draw(dt) {
          if (!done) { clock += dt * 40; eyes -= dt * (0.25 + (clock - 1320) / 3000); }
          if (eyes < 0) { eyes = 0.6; fails++; clock += 40; sfx.gateNo(); }
          if (clock >= 30 * 60 && !done) { done = true; sfx.fanfare(); }
          x.fillStyle = '#1d1b3a'; x.fillRect(0, 0, 600, 600);
          x.fillStyle = '#f5d2b3'; x.beginPath(); x.arc(300, 300, 200, 0, 7); x.fill();
          for (const ex of [220, 380]) { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(ex, 270, 50, 40 * Math.max(0.05, eyes), 0, 0, 7); x.fill(); x.fillStyle = '#15121a'; x.beginPath(); x.arc(ex, 270, 18 * Math.min(1, eyes + 0.2), 0, 7); x.fill(); }
          x.fillStyle = '#15121a'; x.font = font(56); x.textAlign = 'center'; const m = Math.floor(clock) % 1440; x.fillText(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, 300, 440);
          if (done) { x.fillStyle = '#ffc83d'; x.font = font(36); x.fillText('6:00 · Sushizanmai time!', 300, 540); }
          g.a.textContent = `Dozed off: ${fails}×`; g.b.textContent = done ? 'Made it' : '';
        },
        down() { eyes = Math.min(1, eyes + 0.35); sfx.tap(); },
        end() { S.flags.allNighter = true; },
      };
    }),
    after: () => 'Then Sushizanmai Honten, 24 hours, 144 seats. No eating while walking at the outer market.',
  },

  'd18-teamlab': {
    label: '💧 Wade through',
    play: (ui, S, { sfx }) => run(ui, 'teamLab Planets', 'Knee-deep water, small bags only, free shorts. Tap the floating lights before they drift away.', ({ x, g }) => {
      const orbs = []; let caught = 0;
      return {
        draw(dt) {
          if (orbs.length < 9 && Math.random() < dt * 3) orbs.push({ px: Math.random() * 600, py: 620, v: 40 + Math.random() * 60, h: Math.random() * 360, r: 20 + Math.random() * 25 });
          x.fillStyle = '#05060f'; x.fillRect(0, 0, 600, 600);
          for (let i = 0; i < 60; i++) { x.fillStyle = `hsla(${(i * 23 + Date.now() / 40) % 360},80%,60%,.08)`; x.beginPath(); x.arc((i * 97) % 600, (i * 53) % 600, 60, 0, 7); x.fill(); }
          for (const o of orbs) { o.py -= o.v * dt; const gr = x.createRadialGradient(o.px, o.py, 2, o.px, o.py, o.r); gr.addColorStop(0, `hsla(${o.h},100%,85%,1)`); gr.addColorStop(1, `hsla(${o.h},100%,60%,0)`); x.fillStyle = gr; x.beginPath(); x.arc(o.px, o.py, o.r, 0, 7); x.fill(); }
          for (let i = orbs.length - 1; i >= 0; i--) if (orbs[i].py < -50 || orbs[i].dead) orbs.splice(i, 1);
          x.fillStyle = 'rgba(80,140,255,.25)'; x.fillRect(0, 480, 600, 120);
          g.a.textContent = `Lights: ${caught}`; g.b.textContent = '';
        },
        down(px, py) { for (const o of orbs) if (Math.hypot(px - o.px, py - o.py) < o.r + 14) { o.dead = true; caught++; sfx.coin(); return; } },
      };
    }),
    after: () => 'Entry window 12:00–12:30. Roll your pants up anyway.',
  },
};
