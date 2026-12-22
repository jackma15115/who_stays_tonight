// Views of one character's head in the studio page (?studio), as one sheet. Needs a dev server (port 5175, or STAGE_URL).
//   node pipeline/hair/tools/shots.mjs <out.jpg> --cast <id> [--lights soft,table] [--yaws 0,35,90,180] [--distance 1.0]
//        [--size 420x480] [--lift 0.03] [--js '<body run in the page first>'] [--label text]
// One row per light, one column per yaw.
import { chromium } from 'playwright-core';
import { launchChrome } from '../../../scripts/capture/chrome.mjs';
import sharp from 'sharp';

const argv = process.argv.slice(2);
const flag = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const out = argv[0];
const cast = flag('--cast', 'vivian');
const lights = flag('--lights', 'soft,table').split(',');
const yaws = flag('--yaws', '0,35,90,180').split(',').map(Number);
const distance = Number(flag('--distance', '1.0'));
const lift = Number(flag('--lift', '0.03'));
const pitch = Number(flag('--pitch', '0'));
const [w, h] = flag('--size', '420x480').split('x').map(Number);
const js = flag('--js', '');
const who = Number(flag('--who', '0'));

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: w, height: h } });
let broken = '';
page.on('pageerror', (error) => (broken = String(error)));
async function ready() {
  await page.waitForFunction(() => window.__studio && window.__studio.ready() && window.__studio.frames() > 20, null, { timeout: 30000 });
  await page.evaluate(() => window.__studio.still(true));
}
async function shoot() {
  const tiles = [];
  await page.goto((process.env.STAGE_URL ?? 'http://localhost:5175') + '/?studio&cast=' + cast);
  for (let r = 0; r < lights.length; r += 1) {
    for (let c = 0; c < yaws.length; c += 1) {
      await ready();
      if (js) await page.evaluate(new Function('return (async () => {' + js + '})()'));
      await page.evaluate(([light, yaw, d, l, p, index]) => {
        const s = window.__studio;
        s.light(light);
        s.face('neutral');
        s.gaze({ yaw: 0, pitch: 0 });
        s.frame(index, { yaw, distance: d, lift: l, pitch: p });
      }, [lights[r], yaws[c], distance, lift, pitch, who]);
      await page.waitForTimeout(350);
      tiles.push({ input: await page.screenshot(), left: c * w, top: r * h });
      if (broken) throw new Error(broken);
    }
  }
  return tiles;
}
// somebody else may be editing the client: a page that breaks or reloads under us is tried again a little later
let tiles;
for (let attempt = 0; !tiles; attempt += 1) {
  try {
    broken = '';
    tiles = await shoot();
  } catch (error) {
    if (attempt >= 11) throw error;
    await page.waitForTimeout(10000);
  }
}
await browser.close();
await sharp({ create: { width: w * yaws.length, height: h * lights.length, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 90 }).toFile(out);
console.log(out);
