// Phone-size screenshots of the live site, taken on GitHub's runners (which can reach Google's tiles).
// node tools/shots.mjs [url] -> shots/*.png + shots/report.json
import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';

const URL = process.argv[2] ?? 'https://jjahn-source.github.io/tabi-walk/';
const SHOTS = [
  // label, day, stop, options
  ['title', null],
  ['ikebukuro-horumon', 0, 2, { clock: '15:30', dist: 17, pitch: 0.5 }],
  ['shibuya-sky', 2, 2, { clock: '14:00', dist: 17, pitch: 0.5 }],
  ['sensoji', 2, 0, { dist: 17, pitch: 0.5 }],
  ['akihabara', 2, 1, { dist: 17, pitch: 0.5 }],
  ['shibuya-street-low', 2, 2, { clock: '14:00', dist: 7, pitch: 0.22 }],
  ['hakone-owakudani', 5, 0, { dist: 30, pitch: 0.6 }],
  ['dotonbori-glico', 6, 3, { clock: '15:00', dist: 17, pitch: 0.5 }],
  ['dotonbori-night', 6, 3, { clock: '19:30', dist: 17, pitch: 0.5 }],
  ['kiyomizu', 8, 2, { dist: 17, pitch: 0.5 }],
  ['nara-todaiji', 9, 1, { dist: 20, pitch: 0.5 }],
  ['osaka-castle', 10, 0, { dist: 40, pitch: 0.55 }],
  ['kabukicho', 11, 4, { clock: '16:00', dist: 17, pitch: 0.5 }],
];
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;

await fs.mkdir('shots', { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`${m.type()}: ${m.text()}`.slice(0, 300)); });
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
const report = { url: URL, at: new Date().toISOString(), shots: [] };
await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => document.querySelector('.title'), null, { timeout: 90000 });
for (const [label, d, i, o] of SHOTS) {
  if (only && !only.has(label)) continue;
  const t0 = Date.now();
  let info = null;
  try {
    if (d != null) info = await page.evaluate(([d, i, o]) => window.__tw.view(d, i, o), [d, i, o ?? {}]);
    // let the real city stream in and refine
    await page.waitForFunction(() => window.__tw.real?.active || window.__tw.real?.failed, null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(d == null ? 15000 : 22000);
    await page.screenshot({ path: `shots/${label}.png` });
    report.shots.push({ label, info, real: await page.evaluate(() => window.__tw.real), secs: Math.round((Date.now() - t0) / 1000) });
  } catch (e) { report.shots.push({ label, error: String(e).slice(0, 300) }); }
  console.log(label, JSON.stringify(report.shots.at(-1)));
}
report.logs = [...new Set(logs)].slice(0, 80);
await fs.writeFile('shots/report.json', JSON.stringify(report, null, 1));
await browser.close();
