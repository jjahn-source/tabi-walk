// Play together: peers find each other through public relays (Trystero) and talk over WebRTC.
// No server, no accounts. Everyone who joins the same trip code sees each other walking.
import * as THREE from 'three';
import { makeChibi, animateChibi, CREW_LOOKS } from '../engine/characters.js';

export class Online {
  constructor(scene) {
    this.scene = scene; this.peers = new Map(); this.room = null; this.state = null; this.status = 'off'; this.code = null; this.listeners = new Set();
  }
  get count() { return this.peers.size; }
  async join(code, getMe) {
    if (this.room) this.leave();
    this.status = 'connecting'; this.code = code; this.emit();
    try {
      const { joinRoom } = await import('trystero');
      this.room = joinRoom({ appId: 'jjahn-source/tabi-walk' }, `trip-${code}`);
      this.state = this.room.makeUserState('p', getMe());
      this.state.onChange((v, info) => {
        if (info.self) return;
        if (info.removed) { this.drop(info.userId); return; }
        this.upsert(info.userId, v);
      });
      this.timer = setInterval(() => { try { this.state.set(getMe()); } catch {} }, 250);
      this.status = 'online'; this.emit();
    } catch (e) {
      console.warn('online', e); this.status = 'failed'; this.emit();
    }
  }
  leave() {
    clearInterval(this.timer);
    try { this.room?.leave(); } catch {}
    this.room = null; this.state = null; this.status = 'off';
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.emit();
  }
  upsert(id, v) {
    let p = this.peers.get(id);
    if (!p) {
      const ch = makeChibi(CREW_LOOKS[(v.look ?? 0) % CREW_LOOKS.length], { bag: true });
      this.scene.add(ch);
      p = { ch, target: new THREE.Vector3(), v };
      this.peers.set(id, p); this.emit();
    }
    p.v = v; p.target.set(v.x, v.y, v.z);
    if (p.ch.position.distanceTo(p.target) > 80) p.ch.position.copy(p.target);
  }
  drop(id) { const p = this.peers.get(id); if (!p) return; this.scene.remove(p.ch); this.peers.delete(id); this.emit(); }
  update(dt, region, day) {
    for (const p of this.peers.values()) {
      const same = p.v.reg === region && p.v.day === day;
      p.ch.visible = same;
      if (!same) continue;
      const d = p.ch.position.distanceTo(p.target);
      p.ch.position.lerp(p.target, Math.min(1, dt * 6));
      p.ch.rotation.y = p.v.h ?? 0;
      animateChibi(p.ch, dt, Math.min(3, d * 3));
    }
  }
  labels() {
    const out = [];
    for (const p of this.peers.values()) if (p.ch.visible) out.push({ pos: p.ch.position, name: p.v.name, emote: p.v.emote && Date.now() - p.v.et < 4000 ? p.v.emote : null });
    return out;
  }
  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); }
  emit() { for (const f of this.listeners) f(this); }
}
