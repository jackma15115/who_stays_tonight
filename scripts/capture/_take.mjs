// The card pull, frame by frame: deepest contact of every seat's hands with cards while two cards are played.
//   node scripts/capture/_take.mjs [--cast a,b,c,d] [--floor 0.8]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const floor = Number(option('floor', '0.8'));
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader'] }).catch(() => launchChrome({ headless: true }));
let out = null;
for (let tries = 0; tries < 5 && !out; tries += 1) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  try {
    await page.goto(`http://localhost:5173/?stage${process.env.HUD ? '' : '&nohud'}&cast=${cast}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
    out = await page.evaluate((floor) => {
      const s = window.__stage;
      s.advance(1.5);
      const found = new Map();
      for (let round = 0; round < 2; round += 1) {
        for (let seat = 0; seat < 4; seat += 1) s.act(seat, 'play');
        for (let i = 0; i < 132; i += 1) {
          s.advance(1 / 60);
          for (const hit of s.clip()) {
            const key = `${hit.mesh} ${hit.bone} -> ${hit.target}`;
            const seen = found.get(key);
            if (!seen || hit.depth > seen.depth) found.set(key, { depth: hit.depth, at: `${round + 1}@${(i / 60).toFixed(2)}` });
          }
        }
        for (let seat = 0; seat < 4; seat += 1) s.act(seat, 'rest');
        s.advance(0.8);
      }
      return [...found.entries()].filter(([, hit]) => hit.depth >= floor).sort((a, b) => b[1].depth - a[1].depth).map(([key, hit]) => `${hit.depth} mm play ${hit.at}s ${key}`);
    }, floor);
  } catch (error) {
    console.log('retry:', String(error).split('\n')[0]);
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
  await page.close();
}
await browser.close();
console.log(`cast ${cast}: ${out?.length ? '\n  ' + out.slice(0, 12).join('\n  ') : `nothing at or over ${floor} mm`}`);
