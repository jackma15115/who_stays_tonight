// The graphics process dies in the middle of a match, twice: the picture comes back once; after that the page is dark, says
// so, and a reload leads back to the seat.
//   node scripts/capture/v2_lost.mjs [--size 1366x768] [--lang en] [--out captures/wip/game/lost]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { enter } from './enter.mjs';
import { mkdirSync } from 'node:fs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const [width, height] = arg('size', '1366x768').split('x').map(Number);
const out = arg('out', 'captures/wip/game/lost');
mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width, height } });
const problems = [];
const lang = arg('lang', 'zh');
await enter(page, { url: arg('url', 'http://127.0.0.1:5183'), lang, mode: Number(arg('mode', '0')), level: 1 });
const live = () => page.waitForFunction(() => window.__match?.probe().live === true && window.__match.probe().status !== '', null, { timeout: 90000 });
await live();
await page.waitForTimeout(6000);
const seat = () => page.evaluate(() => ({ round: window.__match.probe().round, room: window.__match.state.roomId, me: window.__match.mySeat }));
const before = await seat();
const lost = () => page.evaluate(() => window.__match.stage.renderer.getContext().isContextLost());
const crash = async () => { await (await browser.newBrowserCDPSession()).send('Browser.crashGpuProcess').catch(() => undefined); await page.bringToFront(); };
await crash();
await page.waitForTimeout(400);
// (in this moment the browser cannot always take a picture either)
await page.screenshot({ path: `${out}/1_just_lost.png` }).catch(() => undefined);
await page.waitForTimeout(6500);
await page.screenshot({ path: `${out}/2_back_again.png` });
if (await lost()) problems.push('the picture did not come back after the first time');
if (await page.locator('.v2-dark').count()) problems.push('still dark after the picture came back');
let gone = false;
for (let i = 0; i < 3 && !gone; i += 1) {
  await crash();
  await page.waitForTimeout(7500);
  gone = await lost();
  console.log(`crash ${i + 2}: the picture ${gone ? 'stays away' : 'came back'}`);
}
await page.screenshot({ path: `${out}/3_gone.png` });
if (!gone) problems.push('the browser gave the picture back every time');
else {
  if (!(await page.locator('.mn-lost').isVisible())) problems.push('nothing says that the picture is gone');
  if (!(await page.locator('.v2-dark').isVisible())) problems.push('it is not dark');
  // (the browser's own reload, F5: Chrome keeps 3D from the site for two minutes after the second loss, and a reload that the
  // page asks for itself does not lift that)
  await page.reload({ waitUntil: 'domcontentloaded' });
  await live().catch(() => problems.push('no match after the reload'));
  await page.waitForTimeout(3000);
  console.log('after the reload', await page.evaluate(() => ({ stage: Boolean(window.__match), inMatch: document.querySelector('.v2-ui .v2-talk') !== null, menus: document.querySelector('.mn-home') !== null, webgl: Boolean(document.createElement('canvas').getContext('webgl2')) })));
  const after = await seat().catch(() => null);
  if (after?.room !== before.room || after?.me !== before.me) problems.push(`another seat after the reload: ${JSON.stringify([before, after])}`);
  await page.screenshot({ path: `${out}/4_after_the_reload.png` });
  console.log(JSON.stringify({ before, after }));
}
console.log(JSON.stringify({ gone, problems }));
await browser.close();
process.exit(problems.length ? 1 : 0);
