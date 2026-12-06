// The real city: Google Photorealistic 3D Tiles, placed into the game's local frame.
//
// Game frame: metres from the region origin, x east, y up, z south.
// ReorientationPlugin puts a lat/lng at the origin with x west, z north, so a half turn about y
// gives the game frame. The anchor follows the player (re-set every ~600 m) so the flat game grid
// and the round earth never drift more than a few centimetres apart where you're standing.
// Heights: Google is ellipsoidal, the game uses its own DEM, so a ray cast down at the player's feet
// measures the difference and the whole city is slid up or down to match.
import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer/three';
import { GoogleCloudAuthPlugin } from '3d-tiles-renderer/core/plugins';
import { GLTFExtensionsPlugin, TileCompressionPlugin, ReorientationPlugin } from '3d-tiles-renderer/three/plugins';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { toLatLng } from '../lib/geo.js';

const D2R = Math.PI / 180;
// Geoid height (EGM2008, metres): Google's heights are ellipsoidal, the game's DEM is above sea level
const GEOID = { tokyo: 36.7, hakone: 40.6, osaka: 37.6, kyoto: 37.9, nara: 38.3 };
const NIGHT = new THREE.Color(0.36, 0.38, 0.56); // dark enough to read as night, light enough to still see the street
const DUSK = new THREE.Color(1.0, 0.78, 0.62);
// Aerial photos of dense streets sit in deep shade: open up the shadows a little and warm them
// and when the crew is boxed in (an arcade roof, a narrow lane), cut a thin see-through tunnel
// from the camera to them instead of jamming the camera into their hats
export const CUT = { player: { value: new THREE.Vector3() }, cam: { value: new THREE.Vector3() }, on: { value: 0 } };
const LIFT = (sh) => {
  sh.uniforms.twP = CUT.player; sh.uniforms.twC = CUT.cam; sh.uniforms.twOn = CUT.on;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTwW;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTwW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTwW; uniform vec3 twP, twC; uniform float twOn;')
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
    if (twOn > 0.01) {
      vec3 ab = twC - twP; float t = clamp(dot(vTwW - twP, ab) / dot(ab, ab), 0.0, 1.0);
      float r = mix(1.6, 4.5, t) * twOn;
      if (t > 0.02 && vTwW.y > twP.y - 0.5 && distance(vTwW, twP + ab * t) < r) discard;
    }`)
    .replace('#include <map_fragment>', `#include <map_fragment>
    diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(0.82)) * vec3(1.0, 0.99, 0.95);`);
};

export class Photoreal {
  constructor(scene, renderer, camera, key, { mobile = false } = {}) {
    this.renderer = renderer; this.camera = camera;
    this.holder = new THREE.Group(); this.holder.name = 'photoreal'; this.holder.visible = false;
    const flip = new THREE.Group(); flip.rotation.y = Math.PI;
    this.holder.add(flip); scene.add(this.holder);
    this.anchor = null; this.offset = null; this.calibrated = false; this.failed = false; this.errors = 0;
    this.mats = [];
    this.tint = new THREE.Color(1, 1, 1);

    const tiles = new TilesRenderer();
    tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }));
    const draco = new DRACOLoader().setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
    tiles.registerPlugin(new TileCompressionPlugin());
    this.reorient = new ReorientationPlugin({ lat: 35.69 * D2R, lon: 139.7 * D2R, height: 0, recenter: true });
    tiles.registerPlugin(this.reorient);
    tiles.errorTarget = mobile ? 10 : 7;
    tiles.lruCache.minBytesSize = (mobile ? 220 : 400) * 1e6;
    tiles.lruCache.maxBytesSize = (mobile ? 330 : 650) * 1e6;
    tiles.setCamera(camera);
    tiles.setResolutionFromRenderer(camera, renderer);
    // Google ships lit-looking photo textures: draw them unlit and tint them for dusk and night
    tiles.addEventListener('load-model', ({ scene: model }) => {
      model.traverse((o) => {
        if (!o.isMesh) return;
        const old = o.material;
        const m = new THREE.MeshBasicMaterial({ map: old.map ?? null, color: this.tint, fog: true });
        m.onBeforeCompile = LIFT; m.customProgramCacheKey = () => 'tw-lift';
        if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
        o.material = m; old.dispose?.();
        this.mats.push(m);
      });
    });
    tiles.addEventListener('dispose-model', ({ scene: model }) => {
      model.traverse((o) => { if (o.isMesh) { const i = this.mats.indexOf(o.material); if (i >= 0) this.mats.splice(i, 1); o.material.dispose(); } });
    });
    tiles.addEventListener('load-error', ({ error, url }) => {
      // tiles dropped mid-download (you moved on) abort their fetch: that's not a failure
      if (error?.name === 'AbortError' || /abort/i.test(String(error?.message))) return;
      this.errors++; this.lastError = `${String(error?.message ?? error).slice(0, 120)} ${String(url ?? '').slice(0, 80)}`;
      if (this.errors > 25 && !this.calibrated && !this.everCalibrated) this.failed = true;
    });
    flip.add(tiles.group);
    this.tiles = tiles;
    this.ray = new THREE.Raycaster(); this.ray.firstHitOnly = true;
    this.lastProbe = 0; this.version = 0; this._o = new THREE.Vector3(); this._d = new THREE.Vector3();
  }

  get active() { return this.calibrated && !this.failed; }

  // where the city should sit: minus (the region's DEM base + geoid). Measuring alone can deadlock:
  // a wrong first guess hides the ground from the camera, so nothing near loads to measure against.
  expectedOffset(reg, base) { return -((base ?? 0) + (GEOID[reg] ?? 37.5)); }

  setAnchor(reg, x, z) {
    const [lat, lng] = toLatLng(reg, x, -z);
    this.reorient.transformLatLonHeightToOrigin(lat * D2R, lng * D2R, 0);
    const moved = this.anchor && (this.anchor.reg !== reg);
    this.anchor = { reg, x, z };
    this.holder.position.set(x, this.offset ?? 0, z);
    this.holder.updateMatrixWorld(true);
    if (moved || this.offset == null) { this.calibrated = false; this.holder.visible = false; this.offset = this.expectedOffset(reg, this.base); this.holder.position.y = this.offset; this.holder.updateMatrixWorld(true); this.version++; this.tiles.resetFailedTiles?.(); }
  }

  // ground height of the real city under (x, z), in game metres (null if no tile there yet)
  probe(x, z, y0) {
    const hits = [];
    for (const [dx, dz] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) {
      // from far above: before calibration the city can sit hundreds of metres off (Hakone is ~1 km up)
      this.ray.set(new THREE.Vector3(x + dx, 6000, z + dz), new THREE.Vector3(0, -1, 0));
      this.ray.far = 12000;
      const h = this.ray.intersectObject(this.tiles.group, true)[0];
      if (h) hits.push(h.point.y);
    }
    if (hits.length < 3) return null;
    hits.sort((a, b) => a - b);
    return hits[Math.floor((hits.length - 1) / 2) - 1] ?? hits[0]; // just under the median: street, not roof or hole
  }

  // the real ground under (x, z): cast down from just above the current height so awnings,
  // bridges and roofs overhead don't count; fall back to a cast from high up
  groundAt(x, z, hint) {
    if (!this.active) return null;
    for (const [up, far] of [[2.2, 30], [90, 260]]) {
      this.ray.set(this._o.set(x, hint + up, z), this._d.set(0, -1, 0)); this.ray.far = far;
      const h = this.ray.intersectObject(this.tiles.group, true)[0];
      if (h) return h.point.y;
    }
    return null;
  }

  // distance from `from` toward `to` before hitting the city (null if clear)
  hitDistance(from, to) {
    if (!this.active) return null;
    const d = this._d.subVectors(to, from); const L = d.length(); if (L < 0.1) return null;
    this.ray.set(this._o.copy(from), d.divideScalar(L)); this.ray.far = L;
    const h = this.ray.intersectObject(this.tiles.group, true)[0];
    return h ? h.distance : null;
  }

  // Pins often sit inside a building (a shop, a station). Find the nearest open street-level spot:
  // sample heights from high up around (x, z); street level is the low ground nearby.
  findStreet(x, z) {
    if (!this.active) return null;
    const pts = [];
    for (let r = 0; r <= 48; r += 4) {
      const n = r === 0 ? 1 : Math.round((2 * Math.PI * r) / 4);
      for (let a = 0; a < n; a++) {
        const px = x + Math.cos((a / n) * 6.283) * r, pz = z + Math.sin((a / n) * 6.283) * r;
        this.ray.set(this._o.set(px, 6000, pz), this._d.set(0, -1, 0)); this.ray.far = 12000;
        const h = this.ray.intersectObject(this.tiles.group, true)[0];
        if (h) pts.push({ x: px, z: pz, y: h.point.y, r });
      }
    }
    if (pts.length < 8) return null;
    const ys = pts.map((p) => p.y).sort((a, b) => a - b);
    const street = ys[Math.floor(ys.length * 0.1)];
    const here = pts.find((p) => p.r === 0);
    if (here && here.y < street + 2) return null; // already on the street
    // nearest spot at street level whose neighbours are too (not a narrow gap between roofs)
    const ok = (p) => p.y < street + 1.8;
    const good = pts.filter((p) => ok(p) && pts.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 6.5 && q !== p).every(ok));
    good.sort((a, b) => a.r - b.r);
    const best = good[0] ?? pts.filter(ok).sort((a, b) => a.r - b.r)[0];
    return best ? { x: best.x, z: best.z, y: best.y } : null;
  }

  update(dt, reg, px, pz, groundY, night, dusk, now, base) {
    this.base = base;
    if (this.failed) return;
    if (!this.anchor || this.anchor.reg !== reg || Math.hypot(px - this.anchor.x, pz - this.anchor.z) > 600) this.setAnchor(reg, px, pz);
    this.camera.updateMatrixWorld();
    this.tiles.setResolutionFromRenderer(this.camera, this.renderer);
    this.tiles.update();
    // if the tileset stops seeing anything at all (seen after long jumps between cities),
    // re-register the camera and resolution, which rebuilds its view state
    if (this.anchor && (this.tiles.stats?.used ?? 1) === 0) {
      this.blind = (this.blind ?? 0) + dt;
      if (this.blind > 1.5) { this.blind = 0; this.recoveries = (this.recoveries ?? 0) + 1; this.tiles.deleteCamera(this.camera); this.tiles.setCamera(this.camera); this.tiles.setResolutionFromRenderer(this.camera, this.renderer); }
    } else this.blind = 0;
    if (now - this.lastProbe > 400) {
      this.lastProbe = now;
      const hitY = this.probe(px, pz, groundY);
      if (hitY != null) {
        const raw = hitY - this.holder.position.y; // the city's own height for this spot
        const want = groundY - raw;
        // snap (no easing): a slow slide would leave the crew floating or sunk while it moves.
        // Coarse tiles come first and can be tens of metres off, so keep measuring and re-snap.
        const exp = this.expectedOffset(reg, this.base);
        // coarse tiles arrive first and can be far off: only trust a measurement near the expected value
        if (Math.abs(want - exp) < 18 && (this.offset == null || Math.abs(want - this.offset) > 1.5)) { this.offset = want; this.version++; }
        if (Math.abs(want - exp) >= 18) {
          // standing on a roof, or coarse tiles: the expected height is good to a couple of metres
          if (this.offset == null) { this.offset = exp; this.version++; }
          if (this.tiles.visibleTiles.size > 6 && !this.calibrated) { this.calibrated = true; this.everCalibrated = true; this.holder.visible = true; }
          this.holder.position.y = this.offset;
          this.lastProbe = now - 200; return this.tintOnly(night, dusk);
        }
        this.holder.position.y = this.offset;
        if (!this.calibrated) { this.calibrated = true; this.everCalibrated = true; this.holder.visible = true; }
      }
    }
    this.tintOnly(night, dusk);
  }

  tintOnly(night, dusk) {
    // a little lift: aerial photos are shot from above and streets come out dark
    this.tint.setRGB(1.06, 1.04, 1.0).lerp(DUSK, dusk * 0.45).lerp(NIGHT, night);
    for (const m of this.mats) m.color.copy(this.tint);
  }

  stats() {
    const st = this.tiles.stats ?? {};
    const e = new THREE.Vector3().setFromMatrixPosition(this.tiles.group.matrixWorld);
    return { down: st.downloading, parse: st.parsing, vis: st.visible, act: st.active, used: st.used, inF: st.inFrustum, refused: st.refused, tfail: st.failed, broke: this.failed, y: Math.round(this.holder.position.y), cal: this.calibrated, gx: Math.round(e.x / 1000), gy: Math.round(e.y / 1000), gz: Math.round(e.z / 1000), cache: Math.round((this.tiles.lruCache.cachedBytes ?? 0) / 1e6), last: this.lastError };
  }

  debug() {
    const t = this.tiles, r = t.root, ci = t.cameraInfo?.[0];
    const fin = (m) => m.elements.every(Number.isFinite);
    return { frame: t.frameCount, rootInF: r?.traversal?.inFrustum, rootUsed: r?.traversal?.used, rootErr: r?.traversal?.error, kids: r?.children?.length,
      camInGroup: ci && [ci.position.x, ci.position.y, ci.position.z].map((v) => Math.round(v)), sse: ci?.sseDenominator,
      gFin: fin(t.group.matrixWorld), gInvFin: fin(t.group.matrixWorldInverse ?? t.group.matrixWorld), camFin: fin(this.camera.matrixWorld) && fin(this.camera.projectionMatrix),
      near: this.camera.near, far: this.camera.far, cams: t.cameras.length, res: [...t.cameraMap.values()].map((v) => `${v.width}x${v.height}`).join(),
      plugins: t.plugins.map((p) => p.name ?? p.constructor.name).join(), err: t.errorTarget,
      bvHit: r && ci ? r.engineData.boundingVolume.intersectsFrustum(ci.frustum) : null,
      planes: ci?.frustum?.planes?.map((p) => [p.normal.x, p.normal.y, p.normal.z, p.constant].map((v) => +v.toFixed(3)).join(',')),
      pts: ci?.frustum?.points?.slice(0, 2).map((p) => [p.x, p.y, p.z].map(Math.round).join(',')),
      obb: r?.engineData?.boundingVolume?.obb && { pts: r.engineData.boundingVolume.obb.points?.slice(0, 2).map((p) => [p.x, p.y, p.z].map(Math.round).join(',')) },
      sphere: r?.engineData?.boundingVolume?.sphere && [r.engineData.boundingVolume.sphere.radius].map(Math.round), recov: this.recoveries };
  }

  attributions() {
    const out = []; this.tiles.getAttributions(out);
    return out.filter((a) => a.type === 'string').map((a) => a.value).join(' ');
  }
}
