// The whole set of pictures of one official outfit, as it is judged.
//   node pipeline/outfits/worn_set.mjs <who:kind> [reference: mascot name, picture or -] [seated,bust,next,across,own]
// -> captures/outfits/p4/<who>_<kind>_{seated,bust}.jpg   front, three-quarter, back (and from above), even light, nothing in the way
//    captures/outfits/p4/<who>_<kind>_{next,across}.png   the player's view, 1920 x 1080, beside and opposite the player, HUD on
//    captures/outfits/p4/<who>_<kind>_own.png             the wearer's own view at the far point of a play
// Pages come from STAGE_URL (http://localhost:5175); one page at a time.
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from '../../scripts/capture/_worn.mjs';

const [who, reference = '-', asked = 'seated,bust,next,across,own'] = process.argv.slice(2);
const what = asked.split(',');
const [id, kind] = who.split(':');
const base = process.env.STAGE_URL ?? 'http://localhost:5175';
const file = (part, ext) => `captures/outfits/p4/${id}_${kind}_${part}.${ext}`;
const seated = (part, ref, views) => execFileSync('node', ['pipeline/outfits/seated.mjs', file(part, 'jpg'), who, 'as_worn', ref, 'rest', views], { stdio: 'inherit' });
if (what.includes('seated')) seated('seated', reference, 'front,quarter,back,above');
if (what.includes('bust')) seated('bust', '-', 'bust,bust_q,bust_b');
const others = ['lao_zhou', 'a_jie', 'tony', 'qiang_ge'].filter((one) => one !== id);
const seats = { next: [others[0], who, others[1], others[2]], across: [others[0], others[1], who, others[2]], own: [who, others[0], others[1], others[2]] };
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
for (const [part, cast] of Object.entries(seats)) {
  if (!what.includes(part)) continue;
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', (error) => console.log('pageerror', String(error)));
  const { ids, outfits } = parseCast(cast.join(','));
  await seatDressed(page, outfits, ids);
  await page.goto(`${base}/?stage${part === 'own' ? '&nohud' : ''}&cast=${ids}`);
  await page.waitForFunction(() => window.__stage && window.__stage.frames() > 60, null, { timeout: 90000 });
  await confirmDressed(page, outfits);
  await page.waitForTimeout(2500);
  if (part === 'own') {
    await page.evaluate(() => { const s = window.__stage; s.pause(true); s.advance(3); s.act(0, 'play'); s.advance(0.73); s.shot(null); });
    await page.waitForTimeout(900);
  }
  await page.screenshot({ path: file(part, 'png') });
  console.log(file(part, 'png'));
  await page.close();
}
await browser.close();
