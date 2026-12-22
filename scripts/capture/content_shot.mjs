// Screenshot of the drawn room content page.
// usage: node scripts/capture/content_shot.mjs out.png [group: screens|signs|skyline] [width height] [seconds to let it run]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const [out, group = '', width = '1600', height = '1000', seconds = '0'] = process.argv.slice(2);
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
await page.goto('http://localhost:5173/?content' + (group ? '=' + group : ''));
await page.waitForFunction(() => window.__content && window.__content.frames() > 10, null, { timeout: 60000 });
await page.waitForTimeout(400 + Number(seconds) * 1000);
await page.screenshot({ path: out });
await browser.close();
console.log('saved', out);
