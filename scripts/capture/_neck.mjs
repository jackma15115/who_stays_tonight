// The drawn-out neck by itself: node scripts/capture/_neck.mjs [--cast a,b,c,d] [--seat 2] [--out dir]
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from './_worn.mjs';
const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const { ids: cast, outfits } = parseCast(option('cast', 'lao_zhou,vivian,a_jie,wang_jie'));
const out = option('out', 'captures/wip/game/items/neck');
fs.mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
page.on('console', (message) => /error|warn/.test(message.type()) && console.log(message.type(), message.text().slice(0, 1500)));
page.on('pageerror', (error) => console.log(String(error)));
await seatDressed(page, outfits, cast);
await page.goto(`${option('url', 'http://localhost:5175')}/?stage&nohud&cast=${cast}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await confirmDressed(page, outfits);
for (const seat of option('seat', '1,2,3').split(',').map(Number)) {
  for (const [name, far] of [['rest', 0], ['mid', 0.5], ['out', 1]]) {
    await page.evaluate(([seat, far]) => {
      const { puppets } = window.__stage;
      puppets.forEach((p) => p.neckOut.set(0, 0, 0));
      puppets[seat].neckOut.set(0, 0.13 * far, 0.13 * far);
      window.__stage.pause(false);
      window.__stage.advance(0.3);
      window.__stage.pause(true);
    }, [seat, far]);
    const at = await page.evaluate((seat) => { const p = window.__stage.puppets[seat].character.root; p.updateMatrixWorld(true); return [0, 1.12, 0.12].length && [0, 0.4, 1.5, -0.4].length ? p.matrixWorld.toArray() : null; }, seat);
    const put = ([x, y, z]) => [at[0] * x + at[4] * y + at[8] * z + at[12], at[1] * x + at[5] * y + at[9] * z + at[13], at[2] * x + at[6] * y + at[10] * z + at[14]];
    for (const [view, from] of [['front', [0.1, 1.2, 1.1]], ['side', [1.0, 1.25, 0.35]], ['back', [-0.5, 1.4, -0.75]]]) {
      if (name === 'mid' && view !== 'side') continue;
      await page.evaluate((shot) => window.__stage.shot(shot), { from: put(from), at: put([0, Number(option('high', '1.14')), Number(option('ahead', '0.12'))]), fov: Number(option('fov', '30')), light: option('light', '0') * 1 });
      await page.waitForTimeout(120);
      await page.screenshot({ path: `${out}/${seat}_${name}_${view}.png` });
    }
  }
}
await browser.close();
