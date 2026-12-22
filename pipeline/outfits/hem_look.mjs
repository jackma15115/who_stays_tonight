// The laps of a dressed table, from where a player could look: across the table through the glass, and lower than any
// player can get (under the table top, straight at the hem). For the rule that something opaque lies under every hem.
//   node pipeline/outfits/hem_look.mjs <out.jpg> <a:cos,b:cos,c:cos,d:cos> [--act slam] [--wait 1.2] [--url http://localhost:5175]
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import sharp from 'sharp';
import { confirmDressed, parseCast, seatDressed } from '../../scripts/capture/_worn.mjs';

const [out, asked] = process.argv.slice(2);
const opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const { ids, outfits } = parseCast(asked);
const [W, H] = [800, 700];
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await seatDressed(page, outfits, ids);
await page.goto(`${opt('url', 'http://localhost:5175')}/?stage&nohud&cast=${ids}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await confirmDressed(page, outfits);
if (opt('act')) await page.evaluate((a) => { for (let s = 0; s < 4; s += 1) window.__stage.act(s, a); }, opt('act'));
await page.waitForTimeout(1000 * Number(opt('wait', '1.5')));
await page.evaluate(() => window.__stage.pause(true));
// in the character's own space: it sits at z 0 and faces +z, the table before it
const views = [{ from: [0, 1.25, 1.3], at: [0, 0.6, 0.32], fov: 40, light: 1 }, { from: [0.02, 0.47, 0.68], at: [0, 0.52, 0.1], fov: 62, light: 1.2 }];
const tiles = [];
for (let seat = 0; seat < 4; seat += 1) {
  for (const view of views) {
    await page.evaluate(({ seat, view }) => {
      const root = window.__stage.puppets[seat].character.root;
      root.updateMatrixWorld(true);
      const world = (p) => root.localToWorld(new root.position.constructor(...p)).toArray();
      window.__stage.shot({ ...view, from: world(view.from), at: world(view.at) });
    }, { seat, view });
    await page.waitForTimeout(300);
    tiles.push(await page.screenshot());
  }
}
await browser.close();
await sharp({ create: { width: W * 4, height: H * 2, channels: 3, background: '#000' } })
  .composite(tiles.map((input, i) => ({ input, left: (i >> 1) * W, top: (i % 2) * H }))).jpeg({ quality: 90 }).toFile(out);
console.log(out);
