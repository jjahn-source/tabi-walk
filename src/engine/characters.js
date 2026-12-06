// Chibi travellers: big heads, winter coats, scarves. Built from primitives, original designs.
import * as THREE from 'three';
import { toon } from './look.js';

const geo = {
  head: new THREE.SphereGeometry(0.36, 20, 16),
  body: new THREE.CapsuleGeometry(0.24, 0.32, 6, 14),
  arm: new THREE.CapsuleGeometry(0.075, 0.26, 4, 8),
  leg: new THREE.CapsuleGeometry(0.085, 0.22, 4, 8),
  eye: new THREE.SphereGeometry(0.045, 8, 6),
  hair: new THREE.SphereGeometry(0.375, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
  beanie: new THREE.SphereGeometry(0.39, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
  pom: new THREE.SphereGeometry(0.1, 10, 8),
  scarf: new THREE.TorusGeometry(0.21, 0.06, 6, 16),
  cap: new THREE.CylinderGeometry(0.38, 0.38, 0.12, 18),
  brim: new THREE.BoxGeometry(0.42, 0.03, 0.28),
  shadow: new THREE.CircleGeometry(0.42, 16),
  bag: new THREE.BoxGeometry(0.26, 0.3, 0.12),
  obi: new THREE.CylinderGeometry(0.255, 0.255, 0.12, 14),
};
const skinMat = toon(0xf5d2b3);
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1b1420 });
const shoeMat = toon(0x2b2733);
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x1b1430, transparent: true, opacity: 0.22, depthWrite: false });

export const CREW_LOOKS = [
  { coat: 0xe8323c, pants: 0x2b3a55, hair: 0x2a1e1a, hat: 'beanie', hatCol: 0xffc83d, scarf: 0xffffff },
  { coat: 0x3a7bd5, pants: 0x3b3b45, hair: 0x1d1512, hat: 'cap', hatCol: 0x15121a, scarf: 0xe8323c },
  { coat: 0x3fb34f, pants: 0x2d2d3a, hair: 0x4a3226, hat: null, scarf: 0xffc83d },
  { coat: 0xffc83d, pants: 0x44405a, hair: 0x1d1512, hat: 'beanie', hatCol: 0x3a7bd5, scarf: 0x15121a },
  { coat: 0x9b6bd6, pants: 0x2b2b35, hair: 0x2a1e1a, hat: null, scarf: 0xff8fa3 },
  { coat: 0x15121a, pants: 0x5a4a3a, hair: 0x3a2a22, hat: 'cap', hatCol: 0xe8323c, scarf: 0x3fb34f },
  { coat: 0xff8a3d, pants: 0x2b3a55, hair: 0x1d1512, hat: 'beanie', hatCol: 0x15121a, scarf: 0x8fd3ff },
  { coat: 0xf2efe6, pants: 0x3b3b45, hair: 0x2a1e1a, hat: null, scarf: 0xe8323c },
];

export function makeChibi(look, { scale = 1, bag = false } = {}) {
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  const coat = toon(look.coat), pants = toon(look.pants), hairM = toon(look.hair);
  const torso = new THREE.Mesh(geo.body, coat); torso.position.y = 0.72; body.add(torso);
  const head = new THREE.Mesh(geo.head, skinMat); head.position.y = 1.32; body.add(head);
  const hair = new THREE.Mesh(geo.hair, hairM); hair.position.y = 1.36; hair.rotation.x = -0.25; body.add(hair);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(geo.eye, eyeMat); e.position.set(0.12 * s, 1.31, 0.32); e.scale.set(1, 1.35, 0.6); head.parent.add(e); }
  const blush = new THREE.MeshBasicMaterial({ color: 0xff8f9a, transparent: true, opacity: 0.55 });
  for (const s of [-1, 1]) { const b = new THREE.Mesh(geo.eye, blush); b.position.set(0.2 * s, 1.24, 0.3); b.scale.set(1.3, 0.7, 0.4); body.add(b); }
  if (look.hat === 'beanie') {
    const hm = toon(look.hatCol); const b = new THREE.Mesh(geo.beanie, hm); b.position.y = 1.4; b.rotation.x = -0.12; body.add(b);
    const p = new THREE.Mesh(geo.pom, toon(0xffffff)); p.position.y = 1.8; body.add(p);
  } else if (look.hat === 'cap') {
    const hm = toon(look.hatCol); const c = new THREE.Mesh(geo.cap, hm); c.position.y = 1.6; body.add(c);
    const br = new THREE.Mesh(geo.brim, hm); br.position.set(0, 1.56, 0.3); body.add(br);
  }
  const scarf = new THREE.Mesh(geo.scarf, toon(look.scarf)); scarf.position.y = 1.02; scarf.rotation.x = Math.PI / 2; body.add(scarf);
  const obi = new THREE.Mesh(geo.obi, toon(0xffc83d)); obi.position.y = 0.7; obi.visible = false; body.add(obi);
  const arms = [], legs = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group(); pivot.position.set(0.3 * s, 0.95, 0); body.add(pivot);
    const a = new THREE.Mesh(geo.arm, coat); a.position.y = -0.2; pivot.add(a); arms.push(pivot);
    const lp = new THREE.Group(); lp.position.set(0.11 * s, 0.42, 0); g.add(lp);
    const l = new THREE.Mesh(geo.leg, pants); l.position.y = -0.18; lp.add(l);
    const shoe = new THREE.Mesh(geo.pom, shoeMat); shoe.scale.set(1, 0.6, 1.5); shoe.position.set(0, -0.36, 0.04); lp.add(shoe);
    legs.push(lp);
  }
  if (bag) { const b = new THREE.Mesh(geo.bag, toon(0x5a4a3a)); b.position.set(0, 0.78, -0.27); body.add(b); }
  const sh = new THREE.Mesh(geo.shadow, shadowMat); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.03; g.add(sh);
  g.scale.setScalar(scale);
  g.userData = { body, arms, legs, phase: Math.random() * 6, coat, obi, look };
  return g;
}

export function setKimono(ch, color) {
  const u = ch.userData;
  u.coat.color.set(color ?? u.look.coat);
  u.obi.visible = color != null;
}

export function animateChibi(ch, dt, speed) {
  const u = ch.userData;
  const moving = speed > 0.15;
  u.phase += dt * (moving ? 3.2 + speed * 1.4 : 1.6);
  const sw = moving ? Math.sin(u.phase) * Math.min(0.9, 0.35 + speed * 0.12) : 0;
  u.legs[0].rotation.x = sw; u.legs[1].rotation.x = -sw;
  u.arms[0].rotation.x = -sw * 0.8; u.arms[1].rotation.x = sw * 0.8;
  u.arms[0].rotation.z = 0.12; u.arms[1].rotation.z = -0.12;
  u.body.position.y = moving ? Math.abs(Math.sin(u.phase)) * 0.06 : Math.sin(u.phase) * 0.015;
  u.body.rotation.z = moving ? Math.sin(u.phase) * 0.04 : 0;
}

// Pon, the tanuki guide (original character): round, brown, leaf on head, Suica card on a lanyard.
export function ponSVG(mood = 'happy') {
  const mouth = mood === 'worried' ? '<path d="M41 63 q9 -6 18 0" stroke="#2b1a10" stroke-width="3" fill="none" stroke-linecap="round"/>'
    : mood === 'wow' ? '<ellipse cx="50" cy="63" rx="5" ry="6" fill="#2b1a10"/>'
    : '<path d="M41 60 q9 9 18 0" stroke="#2b1a10" stroke-width="3" fill="none" stroke-linecap="round"/>';
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-label="Pon the tanuki">
  <ellipse cx="50" cy="94" rx="26" ry="4" fill="rgba(0,0,0,.18)"/>
  <circle cx="24" cy="26" r="11" fill="#8a5a33" stroke="#2b1a10" stroke-width="3"/><circle cx="76" cy="26" r="11" fill="#8a5a33" stroke="#2b1a10" stroke-width="3"/>
  <circle cx="24" cy="27" r="5" fill="#3b2516"/><circle cx="76" cy="27" r="5" fill="#3b2516"/>
  <ellipse cx="50" cy="52" rx="36" ry="33" fill="#c47a3a" stroke="#2b1a10" stroke-width="3.5"/>
  <path d="M20 52 q8 -14 22 -6 q8 6 8 6 q0 0 8 -6 q14 -8 22 6 q-6 14 -22 10 q-8 -2 -8 -6 q0 4 -8 6 q-16 4 -22 -10z" fill="#3b2516"/>
  <ellipse cx="50" cy="62" rx="15" ry="12" fill="#f4dfc0"/>
  <circle cx="38" cy="50" r="5.5" fill="#fff"/><circle cx="62" cy="50" r="5.5" fill="#fff"/>
  <circle cx="39" cy="51" r="3.2" fill="#15121a"/><circle cx="61" cy="51" r="3.2" fill="#15121a"/>
  <circle cx="40" cy="49.5" r="1.2" fill="#fff"/><circle cx="62" cy="49.5" r="1.2" fill="#fff"/>
  <ellipse cx="50" cy="56" rx="4.5" ry="3.2" fill="#15121a"/>
  ${mouth}
  <ellipse cx="29" cy="62" rx="5" ry="3" fill="#ff8f9a" opacity=".6"/><ellipse cx="71" cy="62" rx="5" ry="3" fill="#ff8f9a" opacity=".6"/>
  <path d="M50 22 q-14 -16 -2 -20 q10 4 2 20z" fill="#3fb34f" stroke="#1f6b2a" stroke-width="2.5"/><path d="M50 21 l-3 -14" stroke="#1f6b2a" stroke-width="2"/>
  <path d="M40 80 l10 8 l10 -8" stroke="#e8323c" stroke-width="3" fill="none"/>
  <rect x="42" y="84" width="16" height="11" rx="2" fill="#3fb34f" stroke="#15121a" stroke-width="2"/>
</svg>`;
}
