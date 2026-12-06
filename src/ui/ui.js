// All HTML on top of the 3D view: HUD, Pon's dialog, Persona day cards, sheets, transit boards.
import { ponSVG } from '../engine/characters.js';
import { blip, sfx } from '../audio.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtTime = (min) => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const yen = (n) => `¥${Math.round(n).toLocaleString('en-US')}`;
const ICON = {
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"><path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  auto: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l12 8-12 8z"/></svg>',
  arrow: '<svg viewBox="0 0 24 24"><path d="M12 2l7 18-7-4-7 4z"/></svg>',
  sound: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 8a5 5 0 010 8"/></svg>',
  mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
};
export { ICON };

export class UI {
  constructor(root) { this.root = root; this.transitEls = []; }
  el(html, parent = this.root) { const t = document.createElement('template'); t.innerHTML = html.trim(); const e = t.content.firstElementChild; parent.appendChild(e); return e; }

  // ------------------------------------------------ toasts and flashes
  toast(text, ms = 2600) {
    this.root.querySelector('.toast')?.remove();
    const e = this.el(`<div class="toast" role="status">${esc(text)}</div>`);
    setTimeout(() => e.remove(), ms);
  }
  flash() { const e = this.el('<div class="fader on" style="background:#fff;transition:opacity .35s"></div>'); requestAnimationFrame(() => { e.style.opacity = 0; }); setTimeout(() => e.remove(), 500); }
  async fade(on) {
    let f = this.root.querySelector('.fader:not([style])');
    if (!f) f = this.el('<div class="fader"></div>');
    if (on) { f.classList.add('on'); await new Promise((r) => setTimeout(r, 470)); }
    else { f.classList.remove('on'); await new Promise((r) => setTimeout(r, 470)); }
  }

  // ------------------------------------------------ Pon's dialog: lines typed out with blips
  say(lines, { choices = null, mood = 'happy', who = 'Pon' } = {}) {
    return new Promise((resolve) => {
      this.root.querySelector('.dialog')?.remove();
      const d = this.el(`<div class="dialog" role="dialog" aria-live="polite"><div class="face">${ponSVG(mood)}</div><div class="bubble"><span class="who">${esc(who)}</span><div class="txt"></div><div class="choices" hidden></div><i class="more" hidden></i></div></div>`);
      const txt = d.querySelector('.txt'), more = d.querySelector('.more'), ch = d.querySelector('.choices');
      let li = 0, typing = null, full = '';
      const showLine = () => {
        full = lines[li]; txt.innerHTML = ''; more.hidden = true; let i = 0;
        const plain = full.replace(/<[^>]+>/g, '');
        clearInterval(typing);
        typing = setInterval(() => {
          i++; blip(plain[i - 1] ?? ' ', i);
          txt.innerHTML = rich(plain.slice(0, i), full);
          if (i >= plain.length) { clearInterval(typing); typing = null; done(); }
        }, 22);
      };
      const done = () => {
        txt.innerHTML = full;
        if (li === lines.length - 1 && choices) {
          ch.hidden = false; ch.innerHTML = choices.map((c, k) => `<button class="choice ${c.primary ? 'primary' : ''}" data-k="${k}">${esc(c.label)}</button>`).join('');
          ch.querySelectorAll('button').forEach((b) => b.addEventListener('click', (ev) => { ev.stopPropagation(); sfx.tap(); d.remove(); resolve(choices[+b.dataset.k].value ?? +b.dataset.k); }));
        } else more.hidden = false;
      };
      d.addEventListener('click', () => {
        if (typing) { clearInterval(typing); typing = null; done(); return; }
        if (li === lines.length - 1 && choices) return;
        sfx.tap();
        if (++li < lines.length) showLine(); else { d.remove(); resolve(null); }
      });
      showLine();
    });
  }

  // ------------------------------------------------ Persona-style day card
  dayCard(day, idx, stops) {
    return new Promise((resolve) => {
      const dt = new Date(day.date + 'T12:00:00+09:00');
      const e = this.el(`<div class="daycard" role="dialog" aria-label="Day ${idx + 1}">
        <div class="dc-inner">
          <div class="dc-month">${dt.toLocaleString('en-US', { month: 'long', timeZone: 'Asia/Tokyo' }).toUpperCase()} · DAY ${idx + 1}/15</div>
          <div class="dc-date"><div class="dc-num">${dt.getUTCDate()}</div><div class="dc-dow"><span class="k">${esc(day.kanji)}</span><span class="e">${esc(day.dow.toUpperCase())}</span></div></div>
          <div class="dc-title">${esc(day.title)}</div>
          <span class="dc-city">${esc(day.city)}${day.split ? ' · 2 TEAMS' : ''}</span>
          <div class="dc-mission"><small>TODAY'S MISSION</small>${esc(day.mission)}</div>
          <div class="dc-stops">${stops.slice(0, 7).map((s) => `<span><b>${esc(s.t)}</b>${esc(s.name)}</span>`).join('')}${stops.length > 7 ? `<span><b>+${stops.length - 7}</b>more</span>` : ''}</div>
          <div class="dc-go"><button class="big-btn alt">Let's go →</button></div>
        </div></div>`);
      sfx.whoosh();
      e.querySelector('button').addEventListener('click', () => { sfx.ok(); e.style.transition = 'opacity .3s'; e.style.opacity = 0; setTimeout(() => { e.remove(); resolve(); }, 300); });
    });
  }

  // ------------------------------------------------ HUD
  hud(handlers) {
    this.root.querySelector('.hud')?.remove();
    const h = this.el(`<div class="hud" style="position:absolute;inset:0;pointer-events:none">
      <div class="hud-top">
        <div class="clock"><div><div class="d"></div><div class="t">--:--</div></div></div>
        <div class="next" aria-live="polite"><span class="lbl">NEXT</span><div class="nm"></div><div class="sub"></div></div>
        <button class="menu-btn" aria-label="Menu">${ICON.menu}</button>
      </div>
      <div class="yen" style="pointer-events:auto"><small>Spent</small><span class="v">¥0</span></div>
      <div class="suica" style="pointer-events:auto"><small>Suica</small><span class="v">¥0</span></div>
      <div class="hud-right" style="pointer-events:auto">
        <button class="round-btn auto" aria-label="Auto-walk to the next stop" title="Auto-walk">${ICON.auto}</button>
        <button class="round-btn view" aria-label="Switch first-person view" title="First person">${ICON.eye}</button>
        <button class="round-btn photo" aria-label="Photo mode" title="Photo">${ICON.cam}</button>
      </div>
      <div class="compass" hidden><span class="arrow">${ICON.arrow}</span><span class="dist"></span></div>
      <div class="stick" style="pointer-events:auto" aria-hidden="true"><i></i></div>
      <button class="run-btn" style="pointer-events:auto" aria-label="Run">RUN</button>
      <div class="act" style="pointer-events:auto"></div>
      <div class="names"></div>
    </div>`);
    h.querySelector('.menu-btn').addEventListener('click', () => { sfx.tap(); handlers.menu(); });
    h.querySelector('.auto').addEventListener('click', (e) => { sfx.tap(); e.currentTarget.classList.toggle('on', handlers.auto()); });
    h.querySelector('.view').addEventListener('click', (e) => { sfx.tap(); e.currentTarget.classList.toggle('on', handlers.view()); });
    h.querySelector('.photo').addEventListener('click', () => { handlers.photo(); });
    h.querySelector('.next').addEventListener('click', () => { sfx.tap(); handlers.next(); });
    h.querySelector('.yen').addEventListener('click', () => { sfx.tap(); handlers.money(); });
    h.querySelector('.suica').addEventListener('click', () => { sfx.tap(); handlers.money(); });
    const run = h.querySelector('.run-btn');
    run.addEventListener('click', () => { run.classList.toggle('on', handlers.run()); });
    this.h = h;
    return h;
  }
  setClock(dayLabel, min) { if (!this.h) return; this.h.querySelector('.clock .d').textContent = dayLabel; this.h.querySelector('.clock .t').textContent = fmtTime(min); }
  setNext(name, sub) { if (!this.h) return; this.h.querySelector('.next .nm').textContent = name; this.h.querySelector('.next .sub').innerHTML = sub; }
  setMoney(spent, suica) { if (!this.h) return; this.h.querySelector('.yen .v').textContent = yen(spent); this.h.querySelector('.suica .v').textContent = yen(suica); }
  suicaFlash(bal) { if (!this.h) return; const s = this.h.querySelector('.suica .v'); s.textContent = yen(bal); s.parentElement.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 300 }); }
  setCompass(deg, text) { if (!this.h) return; const c = this.h.querySelector('.compass'); if (deg == null) { c.hidden = true; return; } c.hidden = false; c.querySelector('.arrow').style.transform = `rotate(${deg}deg)`; c.querySelector('.dist').textContent = text; }
  setActions(btns) {
    if (!this.h) return; const a = this.h.querySelector('.act'); a.innerHTML = '';
    for (const b of btns) { const e = this.el(`<button class="big-btn ${b.cls ?? ''}">${esc(b.label)}</button>`, a); e.addEventListener('click', () => { sfx.ok(); b.onClick(); }); }
  }
  hudVisible(v) { if (this.h) this.h.style.display = v ? '' : 'none'; }

  // ------------------------------------------------ sheets
  sheet(html, { onClose } = {}) {
    this.closeSheet();
    const back = this.el('<div class="sheet-back"></div>');
    const s = this.el(`<section class="sheet" role="dialog"><button class="close" aria-label="Close">✕</button>${html}</section>`);
    const close = () => { back.remove(); s.remove(); onClose?.(); };
    back.addEventListener('click', close); s.querySelector('.close').addEventListener('click', () => { sfx.tap(); close(); });
    s.addEventListener('pointerdown', (e) => e.stopPropagation());
    this._sheet = { back, s, close };
    return s;
  }
  closeSheet() { if (this._sheet) { this._sheet.back.remove(); this._sheet.s.remove(); this._sheet = null; } }

  // ------------------------------------------------ transit overlays
  track(e) { this.transitEls.push(e); return e; }
  clearTransit() { this.transitEls.forEach((e) => e.remove()); this.transitEls = []; }
  skipButton(cb) { const b = this.el('<button class="big-btn alt skip">Skip ride ⏭</button>'); b.addEventListener('click', () => { sfx.tap(); cb(); b.remove(); }); return b; }
  gateHint(text, onTap) {
    const e = this.track(this.el(`<button class="gate-hint">${esc(text)}<br><span class="tag green">📱 TAP</span></button>`));
    const go = () => { onTap(); };
    e.addEventListener('click', go);
    return e;
  }
  departureBoard(ride, L, clock) {
    const t = ride.depart ?? fmtTime(clock + 2);
    const nextT = fmtTime(toMinS(t) + (L.kind === 'subway' ? 4 : 9));
    this.track(this.el(`<div class="board" aria-label="Departure board">
      <div class="row"><span class="ln" style="background:${esc(L.color)}">${esc(L.letter ?? L.ja.slice(0, 3))}</span><span class="dst">${esc(ride.to.ja ?? '')} <small>${esc(ride.train ?? 'for')} ${esc(ride.to.name)}</small></span><span>${esc(t)}</span></div>
      <div class="row" style="opacity:.6"><span class="ln" style="background:${esc(L.color)}">${esc(L.letter ?? L.ja.slice(0, 3))}</span><span class="dst">${esc(ride.to.ja ?? '')} <small>${esc(ride.to.name)}</small></span><span>${esc(nextT)}</span></div>
    </div>`));
  }
  rideLCD(ride, L, startClock) {
    this.track(this.el(`<div class="lcd" aria-label="Train display"><div class="lc" style="background:${esc(L.color)}">${esc(L.letter ?? '')}<br>${esc(L.ja)}</div>
      <div class="inf"><small class="nx">${L.kind === 'flight' ? 'まもなく着陸 · LANDING' : `つぎは NEXT · ${esc(ride.minutes ?? '')} min`}</small><div class="st">${esc(ride.to.ja ?? ride.to.name)}</div><div class="en">${esc(ride.to.name)}${ride.car ? ` · ${esc(ride.train ?? '')} ${esc(ride.car)}` : ''}</div></div>
      <div class="bar"><i style="width:0"></i></div></div>`));
    this._lcdStart = startClock;
  }
  rideProgress(p, clockMin) { const i = this.root.querySelector('.lcd .bar i'); if (i) i.style.width = `${Math.round(p * 100)}%`; if (clockMin != null && this.h) this.h.querySelector('.clock .t').textContent = fmtTime(clockMin); }
  fujiButton(cb) {
    const b = this.track(this.el(`<button class="big-btn" style="position:absolute;left:50%;bottom:calc(var(--safe-b) + 90px);transform:translateX(-50%)">📷 Snap Mt. Fuji (seat E)</button>`));
    b.addEventListener('click', cb); return b;
  }

  // ------------------------------------------------ minigame shell
  minigame(title, intro) {
    const e = this.el(`<div class="mg" role="dialog" aria-label="${esc(title)}"><div class="mg-card"><h2>${esc(title)}</h2><p>${intro}</p><canvas width="600" height="600"></canvas><div class="mg-stats"><span class="a"></span><span class="b"></span></div><button class="big-btn">Done</button></div></div>`);
    return { root: e, canvas: e.querySelector('canvas'), a: e.querySelector('.a'), b: e.querySelector('.b'), done: e.querySelector('.big-btn'), p: e.querySelector('p') };
  }
}

function rich(plainPrefix, full) {
  // keep <b> highlights while typing: walk the full markup and cut after N visible characters
  let n = plainPrefix.length, out = '', i = 0;
  while (i < full.length && n > 0) {
    if (full[i] === '<') { const j = full.indexOf('>', i); out += full.slice(i, j + 1); i = j + 1; continue; }
    out += full[i]; i++; n--;
  }
  const open = (out.match(/<b>/g) || []).length - (out.match(/<\/b>/g) || []).length;
  return out + (open > 0 ? '</b>' : '');
}
const toMinS = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
