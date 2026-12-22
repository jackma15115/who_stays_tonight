// The table as a player sees it (?stage, with the HUD), at 1920 x 1080, and enlarged cuts of the three heads opposite.
//   node pipeline/hair/tools/table.mjs <out.png> --cast a,b,c,d [--legs together] [--crops out.jpg]
//   ... --from x,y,z --at x,y,z [--fov 40]: from anywhere in the room instead, without the HUD, the player's own body drawn too
// The page reloads when somebody else edits the client: it is asked again until a picture is taken in peace.
import { chromium } from 'playwright-core';
import { launchChrome } from '../../../scripts/capture/chrome.mjs';
import sharp from 'sharp';

const argv = process.argv.slice(2);
const flag = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const out = argv[0];
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (error) => console.log('pageerror', String(error)));
for (let attempt = 0; attempt < 6; attempt += 1) {
  try {
    await page.goto((process.env.STAGE_URL ?? 'http://localhost:5175') + '/?stage' + (argv.includes('--from') ? '&nohud' : '') + '&cast=' + flag('--cast', 'lao_zhou,vivian,a_jie,wang_jie') + '&legs=' + flag('--legs', 'apart'));
    await page.waitForFunction(() => window.__stage && window.__stage.frames() > 60, null, { timeout: 90000 });
    await page.waitForTimeout(3000);
    if (argv.includes('--from')) {
      const at = (name) => flag(name).split(',').map(Number);
      await page.evaluate((shot) => { window.__stage.pause(true); window.__stage.advance(2); window.__stage.shot(shot); }, { from: at('--from'), at: at('--at'), fov: Number(flag('--fov', '40')) });
      await page.waitForTimeout(1500);
    }
    await page.screenshot({ path: out });
    break;
  } catch (error) {
    if (attempt === 5) throw error;
  }
}
await browser.close();
if (argv.includes('--crops')) {
  const cuts = [[0, 330, 420, 420], [750, 330, 420, 420], [1500, 270, 420, 420]];
  const tiles = await Promise.all(cuts.map(async ([left, top, width, height], n) => ({ input: await sharp(out).extract({ left, top, width, height }).resize(840, 840, { kernel: 'nearest' }).toBuffer(), left: n * 840, top: 0 })));
  await sharp({ create: { width: 2520, height: 840, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 90 }).toFile(flag('--crops'));
}
console.log(out);
