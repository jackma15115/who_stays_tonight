// Close-ups of the three faces across the table and of the player's own cards, from the player's seat,
// to judge the light on skin and on card faces.
//   node pipeline/room/face_shots.mjs <out dir> <tag> [cast = lao_zhou,vivian,a_jie,wang_jie] [js to run first]
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import fs from 'node:fs';
const [out = 'captures/wip/room', tag = 'faces', cast = 'lao_zhou,vivian,a_jie,wang_jie', body = ''] = process.argv.slice(2);
const SHOTS = { opposite: [0, 0.03, 20], left: [0.715, 0.03, 20], right: [-0.715, 0.03, 20], hand: [0, 0.42, null] };
fs.mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto('http://localhost:5173/?stage&cast=' + cast);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await page.waitForTimeout(1500);
if (body) await page.evaluate(new Function('return (async () => {' + body + '})()'));
await page.evaluate(() => { window.__stage.advance(2); window.__stage.pause(true); });
for (const [name, [yaw, pitch, fov]] of Object.entries(SHOTS)) {
  await page.evaluate(([y, p, f]) => { window.__stage.look(y, p); window.__stage.zoom(f); }, [yaw, pitch, fov]);
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/${tag}_${name}.png` });
}
await browser.close();
const sharp = (await import('sharp')).default;
const names = Object.keys(SHOTS);
await sharp({ create: { width: 960 * 2, height: 720 * 2, channels: 3, background: '#000' } })
  .composite(names.map((name, i) => ({ input: `${out}/${tag}_${name}.png`, left: (i % 2) * 960, top: Math.floor(i / 2) * 720 })))
  .jpeg({ quality: 88 })
  .toFile(`${out}/${tag}_sheet.jpg`);
console.log(`${out}/${tag}_sheet.jpg`);
