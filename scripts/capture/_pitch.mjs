// The player's own view at three pitches (level, half-way down, fully down) on one sheet.
//   node scripts/capture/_pitch.mjs out.png [--cast a,b,c,d] [--pitches 0,0.6,1.2]     (HUD=1 keeps the interface on)
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const args = process.argv.slice(2);
const out = args[0];
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const pitches = option('pitches', '0,0.6,1.2').split(',').map(Number);
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto(`http://localhost:5173/?stage${process.env.HUD ? '' : '&nohud'}&cast=${cast}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await page.evaluate(() => window.__stage.advance(2));
const shots = [];
for (const pitch of pitches) {
  await page.evaluate((p) => window.__stage.look(0, p), pitch);
  await page.waitForTimeout(1500);
  shots.push({ label: `pitch ${pitch}`, data: (await page.screenshot()).toString('base64') });
}
const sheet = await browser.newPage({ viewport: { width: 1900, height: 100 } });
await sheet.setContent(
  `<body style="margin:0;background:#111;color:#ddd;font:13px system-ui;display:grid;grid-template-columns:repeat(${shots.length},1fr);gap:6px;padding:6px">${shots
    .map((shot) => `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/png;base64,${shot.data}"><figcaption>${cast.split(',')[0]} · ${shot.label}</figcaption></figure>`)
    .join('')}</body>`,
);
await sheet.screenshot({ path: out, fullPage: true });
await browser.close();
console.log('wrote', out);
