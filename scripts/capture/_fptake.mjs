// The card pull from your own eyes (seat 0): a strip of frames through one play.
//   node scripts/capture/_fptake.mjs out.png [--cast a,b,c,d] [--times 0.25,0.45,0.62,0.95] [--pitch 0.45] [--tune json]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const out = args[0];
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const times = option('times', '0.25,0.45,0.62,0.95').split(',').map(Number);
const pitch = Number(option('pitch', '0.45'));
const tune = option('tune', '');
const W = 560, H = 400;
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.goto(`http://localhost:5173/?stage&nohud&cast=${cast}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await page.evaluate(([p, t]) => { const s = window.__stage; if (t) s.tune(JSON.parse(t)); s.pause(true); s.look(0, p); for (let i = 0; i < 150; i++) s.advance(1 / 60); s.act(0, 'play'); }, [pitch, tune]);
const shots = [];
let at = 0;
for (const time of times) {
  await page.evaluate((n) => { for (let i = 0; i < n; i++) window.__stage.advance(1 / 60); }, Math.round((time - at) * 60));
  at = time;
  await page.waitForTimeout(250);
  shots.push((await page.screenshot()).toString('base64'));
}
const sheet = await browser.newPage({ viewport: { width: W * times.length, height: H } });
await sheet.setContent(`<body style="margin:0;display:flex;background:#000">${shots.map((b, i) => `<div style="position:relative"><img src="data:image/png;base64,${b}" width="${W}" height="${H}"><span style="position:absolute;left:6px;top:4px;color:#fff;font:13px sans-serif">${cast.split(',')[0]} ${times[i]} s</span></div>`).join('')}</body>`);
writeFileSync(out, await sheet.screenshot());
await browser.close();
