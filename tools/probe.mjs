// Quick reachability/timing probe for the data sources (runs in Actions).
const out = [];
const t = async (name, fn) => { const s = Date.now(); try { const r = await fn(); out.push(`${name}: ok ${Date.now() - s} ms ${r ?? ''}`); } catch (e) { out.push(`${name}: FAIL ${Date.now() - s} ms ${e.message}`); } };
const q = '[out:json][timeout:60];way["highway"](35.6895,139.6990,35.6915,139.7020);out geom qt;';
for (const ep of ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
  await t(ep, async () => { const r = await fetch(ep, { method: 'POST', body: new URLSearchParams({ data: q }), headers: { 'User-Agent': 'tabi-walk/0.1 (github.com/jjahn-source/tabi-walk)', Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' } }); const txt = await r.text(); return `${r.status} ${txt.length}B ${txt.slice(0, 80).replace(/\s+/g, ' ')}`; });
}
await t('gsi dem', async () => { const r = await fetch('https://cyberjapandata.gsi.go.jp/xyz/dem_png/14/14551/6451.png'); return `${r.status} ${(await r.arrayBuffer()).byteLength}B`; });
await t('plateau catalog', async () => { const r = await fetch('https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets'); return `${r.status} ${(await r.arrayBuffer()).byteLength}B`; });
console.log(out.join('\n'));
import('node:fs').then((fs) => fs.writeFileSync('probe.txt', out.join('\n')));
