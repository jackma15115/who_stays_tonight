// Screenshots of the room from the player's seat, with the frame cost.
//   node pipeline/room/room_shots.mjs <out dir> [tag] [width height] [views: front,left,right,down,...] [cast] [js to run first]
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import fs from 'node:fs';
const [out = 'captures/wip/room', tag = 'room', width = '1440', height = '900', only = 'front,left,right,down', cast = 'lao_zhou,vivian,a_jie,wang_jie', body = ''] = process.argv.slice(2);
const VIEWS = { front: [0, 0.12], left: [1.2, 0.1], right: [-1.2, 0.1], down: [0, 0.75], level: [0, 0], up: [0, -0.45], farleft: [1.5, 0.1], farright: [-1.5, 0.1], halfleft: [0.6, 0.1], halfright: [-0.6, 0.1], back: [2.6, 0.1], backright: [-2.6, 0.1], behind: [3.14, 0.1] };
fs.mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
await page.goto('http://localhost:5173/?stage&cast=' + cast);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(() => window.__stage.advance(2));
if (body) await page.evaluate(new Function('return (async () => {' + body + '})()'));
for (const name of only.split(',')) {
  const [yaw, pitch] = VIEWS[name];
  await page.evaluate(([y, p]) => window.__stage.look(y, p), [yaw, pitch]);
  await page.waitForTimeout(700);
  const info = await page.evaluate(() => ({ ...window.__stage.info() }));
  await page.screenshot({ path: `${out}/${tag}_${name}.png` });
  console.log(name, 'calls', info.calls, 'triangles', info.triangles);
}
await page.evaluate(() => window.__stage.look(0, 0.12));
await page.waitForTimeout(500);
const ms = await page.evaluate(() => window.__stage.bench(120));
console.log('ms per frame', typeof ms === 'number' ? ms.toFixed(2) : JSON.stringify(ms));
await browser.close();
