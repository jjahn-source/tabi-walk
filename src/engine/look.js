// The look: toon materials with violet shadows, a time-of-day sky, and an ink outline pass.
import * as THREE from 'three';

// ---------------------------------------------------------------- toon ramp
export const ramp = (() => {
  const data = new Uint8Array([70, 150, 255, 255]); // 4 bands; the shadow band is lifted by violet ambient light
  const t = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
})();

export const shared = {
  night: { value: 0 },       // 0 day .. 1 night (windows, lamps, neon)
  time: { value: 0 },        // seconds, for shimmer
  sunDir: { value: new THREE.Vector3(0.3, 0.8, 0.4) },
  player: { value: new THREE.Vector3() },
  cut: { value: 1 },
};

export function toon(color = 0xffffff, opts = {}) {
  const m = new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...opts });
  return m;
}

// Buildings: toon + procedural windows that light up at night. Vertex colour carries the wall colour,
// vertex colour alpha is not used; a per-building seed rides in uv.x.
export function buildingMaterial() {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp });
  m.defines = { FLAT_SHADED: '' }; // faceted normals from screen derivatives; vertices stay shared
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = shared.night; sh.uniforms.uPlayer = shared.player; sh.uniforms.uCut = shared.cut;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float seed;\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\nflat varying float vSeed;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNorm = normalize(mat3(modelMatrix) * objectNormal);\nvSeed = seed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uNight, uCut;
uniform vec3 uPlayer;
varying vec3 vWPos;
varying vec3 vWNorm;
flat varying float vSeed;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
if (uCut > 0.5) {
  // cutaway: never let a building hide the player
  vec3 cp = cameraPosition, pp = uPlayer + vec3(0.0, 1.0, 0.0);
  vec3 seg = pp - cp; float t = clamp(dot(vWPos - cp, seg) / dot(seg, seg), 0.0, 1.0);
  float dl = length(vWPos - (cp + seg * t));
  if (dl < 2.2 && t > 0.02 && t < 0.97) discard;
  if (length(vWPos.xz - uPlayer.xz) < 6.0 && vWPos.y > uPlayer.y + 2.6) discard;
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 n = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
  if (n.y < 0.0 && abs(n.y) > 0.5) n = -n;
  float vert = 1.0 - smoothstep(0.25, 0.45, abs(n.y));
  if (n.y > 0.55) { diffuseColor.rgb *= 0.86; } // roofs a shade darker
  // window grid on walls: floors every 3.4 m, bays every 2.8 m along the wall
  float along = abs(n.x) > abs(n.z) ? vWPos.z : vWPos.x;
  float fl = vWPos.y / 3.4;
  float bay = along / 2.8 + floor(vSeed * 7.0 * 64.0) / 64.0;
  vec2 cell = vec2(floor(bay), floor(fl));
  vec2 f = vec2(fract(bay), fract(fl));
  float win = step(0.22, f.x) * step(f.x, 0.78) * step(0.3, f.y) * step(f.y, 0.82);
  float groundFloor = step(1.0, vWPos.y - 0.0) ; // keep the street level plain-ish
  float tall = step(0.5, fract(vSeed * 13.1));
  win *= vert * groundFloor;
  float sd = floor(vSeed * 997.0 + 0.5);
  float lit = step(0.42, h21(mod(cell, 512.0) + sd));
  vec3 day = mix(diffuseColor.rgb, vec3(0.42, 0.55, 0.72), 0.55);
  vec3 warm = mix(vec3(1.0, 0.78, 0.42), vec3(0.75, 0.9, 1.0), step(0.8, h21(cell.yx + 3.1)));
  diffuseColor.rgb = mix(diffuseColor.rgb, day, win * (1.0 - uNight) * 0.9);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45, win * uNight);
  totalEmissiveRadiance += warm * win * lit * uNight * 1.15;
  // gentle dusk glow on walls at night so blocks read against the sky
  totalEmissiveRadiance += diffuseColor.rgb * 0.06 * uNight;
}`);
  };
  m.customProgramCacheKey = () => 'bld-v2';
  return m;
}

// Emissive-capable basic material for signs and lights that should glow at night.
export function glowMaterial(map, opts = {}) {
  const m = new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = shared.night;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <opaque_fragment>', 'outgoingLight *= mix(0.92, 1.25, uNight);\n#include <opaque_fragment>');
  };
  return m;
}

// ---------------------------------------------------------------- sky + light rig
const KEYS = [ // hour relative to events: [t, zenith, horizon, sun color, sun intensity, hemi sky, hemi ground, night]
  // night
  { k: 'night', zen: 0x0b0d2a, hor: 0x2a2d5c, sun: 0x8fa0ff, si: 0.25, hs: 0x5462a8, hg: 0x2b1f45, n: 1 },
  { k: 'blue', zen: 0x1d2b6b, hor: 0x6f6fb8, sun: 0xa9b4ff, si: 0.35, hs: 0x7884c8, hg: 0x3c2c5c, n: 0.85 },
  { k: 'dawn', zen: 0x6a8fd8, hor: 0xffb38a, sun: 0xffb27a, si: 0.9, hs: 0xb8c4f0, hg: 0x7a5a8a, n: 0.25 },
  { k: 'day', zen: 0x55b2ff, hor: 0xcfefff, sun: 0xfff3dc, si: 1.55, hs: 0xd6ecff, hg: 0x9a87b8, n: 0 },
  { k: 'gold', zen: 0x6fa8e8, hor: 0xffd9a0, sun: 0xffc27a, si: 1.35, hs: 0xffe0c0, hg: 0x8f6f9a, n: 0 },
  { k: 'sunset', zen: 0x5a5fb0, hor: 0xff8a5c, sun: 0xff7a4a, si: 0.9, hs: 0xffb29a, hg: 0x6a4a7a, n: 0.35 },
];
const KK = Object.fromEntries(KEYS.map((x) => [x.k, x]));
const hm = (s) => { const [h, m] = s.split(':').map(Number); return h + m / 60; };

export class Sky {
  constructor(scene) {
    this.scene = scene;
    const geo = new THREE.SphereGeometry(4000, 32, 16);
    this.uni = { zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunDir: shared.sunDir, sunCol: { value: new THREE.Color() }, night: shared.night, time: shared.time };
    this.dome = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.uni, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform vec3 zen, hor, sunCol, sunDir; uniform float night, time; varying vec3 vD;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,45.164)))*43758.5453); }
        void main(){
          float y = clamp(vD.y, -0.2, 1.0);
          vec3 c = mix(hor, zen, pow(max(y,0.0), 0.55));
          c = mix(c, hor*0.82, smoothstep(0.0,-0.2,y));
          float sd = max(dot(normalize(vD), normalize(sunDir)), 0.0);
          c += sunCol * (pow(sd, 900.0)*1.6 + pow(sd, 12.0)*0.22) * (1.0 - night*0.7);
          // stars
          vec3 q = floor(normalize(vD)*260.0);
          float s = step(0.9975, h(q)) * night * smoothstep(0.05, 0.3, y);
          c += vec3(s) * (0.6 + 0.4*sin(time*2.0 + h(q)*20.0));
          // toon clouds
          float cl = sin(vD.x*9.0 + time*0.01)*sin(vD.z*7.0 - time*0.013) + sin(vD.x*23.0+vD.z*17.0)*0.35;
          float cm = smoothstep(0.55, 0.62, cl) * smoothstep(0.05, 0.25, y) * (1.0 - smoothstep(0.55, 0.9, y));
          c = mix(c, mix(vec3(1.0,0.98,0.95), hor*1.05, 0.25 + night*0.6) * (1.0 - night*0.65), cm*0.85);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    this.dome.renderOrder = -10; this.dome.frustumCulled = false;
    scene.add(this.dome);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8877aa, 1.2);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.5);
    this.sun.position.set(100, 200, 80);
    this.amb = new THREE.AmbientLight(0x6a5f99, 0.35);
    scene.add(this.hemi, this.sun, this.sun.target, this.amb);
    scene.fog = new THREE.Fog(0xcfefff, 250, 1500);
    this.hour = 12;
  }
  // hour: decimal hours; day: {sunrise:'06:42', sunset:'16:29'}
  set(hour, day) {
    this.hour = hour;
    const sr = hm(day?.sunrise ?? '06:45'), ss = hm(day?.sunset ?? '16:30');
    const t = ((hour % 24) + 24) % 24;
    // keyframe track (hours)
    const track = [
      [0, 'night'], [sr - 0.9, 'night'], [sr - 0.35, 'blue'], [sr + 0.25, 'dawn'], [sr + 1.4, 'day'], [ss - 1.6, 'day'], [ss - 0.7, 'gold'],
      [ss - 0.05, 'sunset'], [ss + 0.45, 'blue'], [ss + 1.2, 'night'], [24, 'night'],
    ];
    let a = track[0], b = track[track.length - 1];
    for (let i = 0; i < track.length - 1; i++) if (t >= track[i][0] && t <= track[i + 1][0]) { a = track[i]; b = track[i + 1]; break; }
    const f = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
    const A = KK[a[1]], B = KK[b[1]];
    const lc = (x, y) => new THREE.Color(x).lerp(new THREE.Color(y), f);
    this.uni.zen.value.copy(lc(A.zen, B.zen));
    this.uni.hor.value.copy(lc(A.hor, B.hor));
    this.uni.sunCol.value.copy(lc(A.sun, B.sun));
    shared.night.value = A.n + (B.n - A.n) * f;
    // sun path: winter Japan, ~32° max elevation, rises ESE, sets WSW
    const noon = (sr + ss) / 2, half = (ss - sr) / 2;
    const p = (t - noon) / half; // -1 sunrise .. 1 sunset
    const elev = Math.cos(Math.max(-1.6, Math.min(1.6, p)) * Math.PI / 2) * 32 - (Math.abs(p) > 1 ? (Math.abs(p) - 1) * 40 : 0);
    const az = 180 + p * 62; // degrees from north, clockwise
    const er = (Math.max(elev, -4) * Math.PI) / 180, ar = (az * Math.PI) / 180;
    const dir = new THREE.Vector3(Math.sin(ar) * Math.cos(er), Math.sin(er), -Math.cos(ar) * Math.cos(er));
    if (elev < 2) { // moonlight from high up so the city stays readable at night
      const mix = Math.min(1, (2 - elev) / 6);
      dir.lerp(new THREE.Vector3(-0.3, 0.9, 0.3).normalize(), mix).normalize();
    }
    shared.sunDir.value.copy(dir);
    this.sun.color.copy(this.uni.sunCol.value);
    this.sun.intensity = A.si + (B.si - A.si) * f;
    this.hemi.color.copy(lc(A.hs, B.hs));
    this.hemi.groundColor.copy(lc(A.hg, B.hg));
    this.hemi.intensity = 1.25 - shared.night.value * 0.35;
    this.amb.intensity = 0.3 + shared.night.value * 0.15;
    this.scene.fog.color.copy(this.uni.hor.value);
  }
  follow(pos) {
    this.dome.position.copy(pos);
    this.sun.position.copy(pos).addScaledVector(shared.sunDir.value, 300);
    this.sun.target.position.copy(pos);
  }
}

// ---------------------------------------------------------------- outline post pass
export class Ink {
  constructor(renderer) {
    this.r = renderer;
    this.rt = new THREE.WebGLRenderTarget(2, 2, { samples: 0, type: THREE.HalfFloatType });
    this.rt.depthTexture = new THREE.DepthTexture(2, 2);
    this.rt.depthTexture.type = THREE.UnsignedIntType;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tC: { value: null }, tD: { value: null }, res: { value: new THREE.Vector2(1, 1) }, near: { value: 0.3 }, far: { value: 5000 }, ink: { value: new THREE.Color(0x2a1f3d) }, strength: { value: 1 }, tilt: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tC, tD; uniform vec2 res; uniform float near, far, strength, tilt; uniform vec3 ink; varying vec2 vUv;
        float ld(float z){ float n = z * 2.0 - 1.0; return 2.0 * near * far / (far + near - n * (far - near)); }
        void main(){
          vec2 px = 1.0 / res;
          vec3 c = texture2D(tC, vUv).rgb;
          // diorama tilt-shift: blur away from the middle band when zoomed far out
          float bl = tilt * smoothstep(0.12, 0.45, abs(vUv.y - 0.5)) * 6.0;
          if (bl > 0.3) {
            vec3 acc = c; float w = 1.0;
            for (int i = 0; i < 8; i++) { float a = float(i) * 0.785; vec2 o = vec2(cos(a), sin(a)) * px * bl; acc += texture2D(tC, vUv + o).rgb + texture2D(tC, vUv + o * 2.0).rgb; w += 2.0; }
            c = acc / w;
          }
          float d = ld(texture2D(tD, vUv).r);
          float dl = ld(texture2D(tD, vUv - vec2(px.x, 0.0)).r), dr = ld(texture2D(tD, vUv + vec2(px.x, 0.0)).r);
          float du = ld(texture2D(tD, vUv + vec2(0.0, px.y)).r), dd = ld(texture2D(tD, vUv - vec2(0.0, px.y)).r);
          float lap = abs(dl + dr + du + dd - 4.0 * d) / max(d, 1.0);
          float e = smoothstep(0.035, 0.09, lap) * (1.0 - smoothstep(350.0, 900.0, d));
          // a touch of saturation and warmth
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          c = mix(vec3(l), c, 1.2 + tilt * 0.25);
          c = mix(c, ink, e * 0.85 * strength * (1.0 - smoothstep(0.3, 2.5, bl)));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.qs = new THREE.Scene(); this.qs.add(this.quad);
    this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.enabled = true;
  }
  setSize(w, h, pr) {
    this.rt.setSize(Math.floor(w * pr), Math.floor(h * pr));
    this.mat.uniforms.res.value.set(Math.floor(w * pr), Math.floor(h * pr));
  }
  render(scene, cam) {
    if (!this.enabled) { this.r.setRenderTarget(null); this.r.render(scene, cam); return; }
    this.mat.uniforms.near.value = cam.near; this.mat.uniforms.far.value = cam.far;
    this.r.setRenderTarget(this.rt); this.r.render(scene, cam);
    this.mat.uniforms.tC.value = this.rt.texture; this.mat.uniforms.tD.value = this.rt.depthTexture;
    this.r.setRenderTarget(null); this.r.render(this.qs, this.qc);
  }
}

// ---------------------------------------------------------------- palette helpers
export const PALETTE = {
  walls: [0xfbf1dc, 0xf6dfc0, 0xf0cfb4, 0xd6e8f2, 0xf7d3c8, 0xe3dcf4, 0xd2ecd8, 0xf4e8c6, 0xc9d7ea, 0xfaf6ee, 0xeec29a, 0xb9c8dc, 0xf2b8a8, 0xa8d8c8],
  tall: [0xd4dde8, 0xc9d3df, 0xe3e9ef, 0xb7c3d3, 0xdde2e6, 0xa9b8cc],
  kyoto: [0x8a6a4f, 0x6f5440, 0xe9dcc4, 0x9c7b5c, 0xf0e6d2, 0x5c4a3a],
  hakone: [0xd8c7a8, 0xbca58a, 0xe8dfcf, 0x9d8a70, 0xc9d1c4],
  road: 0x8a8ca6, roadMajor: 0x74768f, walkway: 0xe6dcc8, crossing: 0xf4f1ea, ground: 0xd3c8b2, grass: 0x8fd16a, forest: 0x5fae5a, water: 0x58b7e8, temple: 0xe3d3b0, rail: 0x7e6f66, platform: 0xd6d0c4, parking: 0xa9a6b5,
};
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
export function rand(seed) { let s = Math.floor(seed * 2 ** 31) || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
