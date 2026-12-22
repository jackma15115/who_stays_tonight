// The front view at three levels of the lamp and the fill together, side by side in one picture.
//   node pipeline/room/light_levels.mjs <out dir> <tag> <cast> [width height] [name:key:fill ...]
// key and fill are gains on the level the room was baked at (ROOM_LOOK.key 1, ROOM_LOOK.fill as shipped).
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import sharp from 'sharp';
import fs from 'node:fs';
const [out, tag, cast, width = '1440', height = '900', ...given] = process.argv.slice(2);
const levels = (given.length ? given : ['A  -30%:1.273:1.273', 'B  -45%:1:1', 'C  -60%:0.727:0.727']).map((text) => {
  const [name, key, fill] = text.split(':');
  return { name, key: Number(key), fill: Number(fill) };
});
fs.mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto('http://localhost:5173/?stage&cast=' + cast);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(() => { window.__stage.advance(2); window.__stage.look(0, 0.12); });
await page.waitForTimeout(900);
await page.evaluate(() => window.__stage.pause(true));
const [base, candela] = await page.evaluate(() => [window.__room.look.fill, window.__room.keyCandela]);
const tiles = [];
for (const [i, level] of levels.entries()) {
  await page.evaluate(([key, fill]) => { const r = window.__room; r.look.key = key; r.look.fill = fill; r.applyLook(); }, [level.key, base * level.fill]);
  await page.waitForTimeout(400);
  const file = `${out}/${tag}_level_${'abc'[i] ?? i}.png`;
  await page.screenshot({ path: file });
  tiles.push({ file, level });
}
await browser.close();
const w = Number(width), h = Number(height), gap = 6;
const label = (text) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="64"><rect width="${w}" height="64" fill="#000" fill-opacity="0.55"/><text x="24" y="43" font-family="Consolas, monospace" font-size="34" fill="#fff">${text}</text></svg>`);
await sharp({ create: { width: w * tiles.length + gap * (tiles.length - 1), height: h, channels: 3, background: '#000' } })
  .composite(tiles.flatMap((tile, i) => [
    { input: tile.file, left: i * (w + gap), top: 0 },
    { input: label(`${tile.level.name}   lamp ${(candela * tile.level.key).toFixed(1)} cd   fill ${(base * tile.level.fill).toFixed(2)} cd`), left: i * (w + gap), top: 0 },
  ]))
  .jpeg({ quality: 90 })
  .toFile(`${out}/${tag}_levels.jpg`);
console.log(`${out}/${tag}_levels.jpg`);
