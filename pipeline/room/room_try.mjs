// One screenshot of the room after running a snippet in the page (to try look settings without rebuilding).
//   node pipeline/room/room_try.mjs <out.png> '<js using window.__room / window.__stage>' [yaw pitch] [width height]
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
const [out, body = '', yaw = '0', pitch = '0.12', width = '1440', height = '900'] = process.argv.slice(2);
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
await page.goto('http://localhost:5173/?stage&cast=lao_zhou,vivian,a_jie,wang_jie');
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(([y, p]) => { window.__stage.advance(2); window.__stage.look(y, p); }, [Number(yaw), Number(pitch)]);
const result = await page.evaluate(new Function('return (async () => {' + body + '})()'));
if (result !== undefined) console.log(JSON.stringify(result));
await page.waitForTimeout(900);
await page.screenshot({ path: out });
await browser.close();
