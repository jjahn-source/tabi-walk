globalThis.window = globalThis; globalThis.self = globalThis; globalThis.location = { href: 'http://localhost:8765/' }; globalThis.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16); globalThis.cancelAnimationFrame = clearTimeout;
import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer/three';
import { ReorientationPlugin } from '3d-tiles-renderer/three/plugins';
import { toLatLng, toLocal, REGIONS } from '../src/lib/geo.js';
const D2R = Math.PI / 180;
const scene = new THREE.Scene();
const holder = new THREE.Group(); const flip = new THREE.Group(); flip.rotation.y = Math.PI; holder.add(flip); scene.add(holder);
const tiles = new TilesRenderer('http://localhost:8765/root.json');
const reo = new ReorientationPlugin({ lat: 35.69 * D2R, lon: 139.7 * D2R, height: 0, recenter: true });
tiles.registerPlugin(reo);
flip.add(tiles.group);
const cam = new THREE.PerspectiveCamera(55, 430 / 932, 0.5, 40000);
tiles.setCamera(cam); tiles.setResolution(cam, 430, 932);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function at(reg, lat, lng, offset) {
  const [x, n] = toLocal(reg, lat, lng); const z = -n;
  reo.transformLatLonHeightToOrigin(lat * D2R, lng * D2R, 0);
  holder.position.set(x, offset, z); holder.updateMatrixWorld(true);
  cam.position.set(x + 15, 18, z + 15); cam.lookAt(x, 0, z); cam.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  for (let k = 0; k < 5; k++) { tiles.update(); await wait(50); }
  const ci = tiles.cameraInfo[0];
  console.log(reg, 'rootInF', tiles.root?.traversal?.inFrustum, 'cam', [ci.position.x, ci.position.y, ci.position.z].map(Math.round), '|g|', Math.round(ci.position.length()));
}
tiles.addEventListener("load-error", (e) => console.log("err", e.error?.message)); for (let k = 0; k < 40 && !tiles.root; k++) { tiles.update(); await wait(100); } console.log("root", !!tiles.root);
await at('tokyo', 35.6595, 139.7005, -62);
await at('hakone', 35.2443, 139.0193, -700);
await at('osaka', 34.6687, 135.5013, -40);
await at('kyoto', 34.9949, 135.785, -45);
await at('tokyo', 35.6938, 139.7034, -63);
