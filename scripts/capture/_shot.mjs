// usage: node scripts/capture/_shot.mjs out.png '<js body run in page before the shot>' [width height] [cast]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const [out, body = '', width = '1280', height = '720', cast = 'lao_zhou,vivian,a_jie,wang_jie'] = process.argv.slice(2);
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto('http://localhost:5173/?stage' + (process.env.HUD ? '' : '&nohud') + '&cast=' + cast);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
const result = await page.evaluate(new Function('return (async () => {' + body + '})()'));
if (result !== undefined) console.log(JSON.stringify(result));
await page.waitForTimeout(600);
await page.screenshot({ path: out });
await browser.close();
