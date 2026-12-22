// The handbook's pictures of the ten things of the item mode, from the real models, on transparent ground:
//   node scripts/capture/item_pictures.mjs [name...] [--url http://localhost:5175] [--sheet file.jpg]
// Writes client/public/models/items/pictures/<item>.webp (<item>_en.webp where a thing has words on it), 256 x 256. Make them
// again when a model of items.glb changes.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const args = process.argv.slice(2);
const option = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const url = option('url', 'http://localhost:5175');
const sheet = option('sheet', '');
const out = 'client/public/models/items/pictures';
fs.mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
page.on('pageerror', (error) => console.log(String(error).slice(0, 400)));
page.on('console', (message) => message.type() === 'error' && console.log(message.text().slice(0, 400)));
await page.goto(`${url}/?stage&nohud`);
await page.waitForFunction(() => window.__stage?.frames() > 30 && window.__stage.table.items.ready, null, { timeout: 90000 });
await page.waitForTimeout(1500);
const names = await page.evaluate(async (from) => { window.__pictures = await import(from); return window.__pictures.names; }, `/@fs/${path.resolve('scripts/capture/item_pictures.page.ts').replaceAll('\\', '/')}`);
const made = [];
for (const name of args.length ? args : names) {
  const data = await page.evaluate((one) => window.__pictures.take(one), name);
  const file = `${out}/${name}.webp`;
  await sharp(Buffer.from(data.split(',')[1], 'base64')).resize(256, 256).webp({ quality: 82, alphaQuality: 90 }).toFile(file);
  made.push(file);
}
await browser.close();
const all = fs.readdirSync(out).reduce((sum, file) => sum + fs.statSync(path.join(out, file)).size, 0);
console.log(`${made.map((file) => `${path.basename(file)} ${(fs.statSync(file).size / 1024).toFixed(1)}`).join(', ')}; all ${(all / 1024).toFixed(1)} KB`);
if (sheet) {
  const [across, cell] = [5, 280];
  const ground = { create: { width: cell * across, height: cell * Math.ceil(made.length / across), channels: 3, background: '#a8a7a1' } };
  await sharp(ground).composite(made.map((input, i) => ({ input, left: (i % across) * cell + 12, top: Math.floor(i / across) * cell + 12 }))).jpeg({ quality: 88 }).toFile(sheet);
}
