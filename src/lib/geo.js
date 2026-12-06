// Shared geography for the world builder (Node) and the game (browser).
// Local coordinates are metres: x east, n north, relative to a region origin.
// In three.js the game uses (x, y=up, z=-n).

export const R_EARTH = 6378137;
export const TILE = 400; // metres per world tile

export const REGIONS = {
  tokyo: { name: 'Tokyo', lat: 35.6896, lng: 139.7006 },
  hakone: { name: 'Hakone', lat: 35.2550, lng: 139.0300 },
  osaka: { name: 'Osaka', lat: 34.6700, lng: 135.5000 },
  kyoto: { name: 'Kyoto', lat: 34.9950, lng: 135.7750 },
  nara: { name: 'Nara', lat: 34.6850, lng: 135.8350 },
};

const D2R = Math.PI / 180;

export function regionOf(lat, lng) {
  let best = null, bd = Infinity;
  for (const [id, r] of Object.entries(REGIONS)) {
    const d = haversine(lat, lng, r.lat, r.lng);
    if (d < bd) { bd = d; best = id; }
  }
  return bd < 80000 ? best : null;
}

export function toLocal(region, lat, lng) {
  const o = REGIONS[region];
  const x = (lng - o.lng) * D2R * R_EARTH * Math.cos(o.lat * D2R);
  const n = (lat - o.lat) * D2R * R_EARTH;
  return [x, n];
}

export function toLatLng(region, x, n) {
  const o = REGIONS[region];
  return [o.lat + n / (D2R * R_EARTH), o.lng + x / (D2R * R_EARTH * Math.cos(o.lat * D2R))];
}

export function haversine(lat1, lng1, lat2, lng2) {
  const a = Math.sin(((lat2 - lat1) * D2R) / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin(((lng2 - lng1) * D2R) / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(a));
}

export function bearing(lat1, lng1, lat2, lng2) {
  const y = Math.sin((lng2 - lng1) * D2R) * Math.cos(lat2 * D2R);
  const x = Math.cos(lat1 * D2R) * Math.sin(lat2 * D2R) - Math.sin(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.cos((lng2 - lng1) * D2R);
  return (Math.atan2(y, x) / D2R + 360) % 360;
}

export const tileKey = (i, j) => `${i}_${j}`;
export const tileOf = (x, n) => [Math.floor(x / TILE), Math.floor(n / TILE)];

// ECEF (WGS84) -> geodetic
export function ecefToGeodetic(X, Y, Z) {
  const a = 6378137, f = 1 / 298.257223563, b = a * (1 - f);
  const e2 = 1 - (b * b) / (a * a), ep2 = (a * a) / (b * b) - 1;
  const p = Math.hypot(X, Y);
  const th = Math.atan2(Z * a, p * b);
  const lng = Math.atan2(Y, X);
  const lat = Math.atan2(Z + ep2 * b * Math.sin(th) ** 3, p - e2 * a * Math.cos(th) ** 3);
  const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
  const h = p / Math.cos(lat) - N;
  return [lat / D2R, lng / D2R, h];
}
