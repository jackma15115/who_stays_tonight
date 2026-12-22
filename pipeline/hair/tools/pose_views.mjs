// A sitter in the game at the far point of each gesture, from the player's seat (across, as a neighbour on both sides) and from
// close by:  node pipeline/hair/tools/pose_views.mjs <out.jpg> <model folder id[:outfit]> [legs]
import { chromium } from 'playwright-core';
import { launchChrome } from '../../../scripts/capture/chrome.mjs';
import sharp from 'sharp';
const [out, who, legs = 'together'] = process.argv.slice(2);
const [model, dress] = who.split(':'); // <folder>:<outfit> for an outfit built beside its character
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 760, height: 620 } });
const VIEWS = [
  (s) => { s.shot(null); s.look(0, 0.12); s.zoom(26); },
  (s) => { s.shot(null); s.look(0.98, 0.16); s.zoom(46); },
  (s) => { s.shot(null); s.look(-0.98, 0.16); s.zoom(46); },
];
const STATES = [['rest', 0], ['play', 0.75], ['slam', 0.25], ['phone', 2.6]];
for (let attempt = 0; ; attempt += 1) {
  try {
    await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&nohud&cast=${model},${model},${model},${model}&legs=${legs}`);
    await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 60000 });
    if (dress) await page.evaluate((name) => Promise.all(window.__stage.puppets.map((puppet) => puppet.character.wear(name))), dress);
    await page.evaluate(() => { window.__stage.pause(true); window.__stage.advance(3); });
    const tiles = [];
    for (const [r, [state, time]] of STATES.entries()) {
      await page.evaluate(({ state, time }) => { const s = window.__stage; if (state !== 'rest') for (let k = 0; k < 4; k += 1) s.act(k, state); s.advance(time); }, { state, time });
      for (const [c, view] of VIEWS.entries()) {
        await page.evaluate(`(${view.toString()})(window.__stage)`);
        await page.waitForTimeout(900);
        tiles.push({ input: await page.screenshot(), left: r * 760, top: c * 620 });
      }
      await page.evaluate(() => { const s = window.__stage; for (let k = 0; k < 4; k += 1) s.act(k, 'rest'); s.advance(3); });
    }
    await sharp({ create: { width: 760 * STATES.length, height: 620 * VIEWS.length, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 88 }).toFile(out);
    break;
  } catch (error) {
    if (attempt >= 5) throw error;
    await page.waitForTimeout(8000);
  }
}
await browser.close();
console.log(out);
