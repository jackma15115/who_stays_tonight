// The same frozen frame under several look settings, for comparing pixels.
//   node pipeline/room/look_variants.mjs <out dir> <tag> <cast> <width> <height> <yaw> <pitch> name=js [name=js ...]
// Each js runs in the page with `r` = window.__room and `s` = window.__stage; r.applyLook() is called after it.
// A variant's settings stay for the next one: reset what you change. A js may return a value: it is printed.
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import fs from 'node:fs';
const [out, tag, cast, width, height, yaw, pitch, ...variants] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto('http://localhost:5173/?stage&cast=' + cast);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(([y, p]) => { window.__stage.advance(2); window.__stage.look(y, p); }, [Number(yaw), Number(pitch)]);
await page.waitForTimeout(900);
await page.evaluate(() => window.__stage.pause(true));
for (const variant of variants) {
  const at = variant.indexOf('=');
  const name = variant.slice(0, at);
  const result = await page.evaluate(new Function('return (async () => { const r = window.__room, s = window.__stage; const out = await (async () => {' + variant.slice(at + 1) + '})(); r.applyLook(); return out; })()'));
  if (result !== undefined && result !== null) console.log(name, JSON.stringify(result));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/${tag}_${name}.png` });
}
await browser.close();
