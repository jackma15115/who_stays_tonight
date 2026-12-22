// The table as seen from the first seat at several moments, on one sheet: where is everybody looking?
//
//   node scripts/capture/_gaze.mjs out.png [--cast a,b,c,d] [--every seconds] [--count n] [--act seat:action@tile,...]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const out = args[0];
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const every = Number(option('every', '1.7'));
const count = Number(option('count', '9'));
const acts = option('act', '')
  .split(',')
  .filter(Boolean)
  .map((entry) => {
    const [who, rest] = entry.split(':');
    const [action, tile] = rest.split('@');
    return { seat: Number(who), action, tile: Number(tile) };
  });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const attempt = async () => {
  const page = await browser.newPage({ viewport: { width: 620, height: 400 } });
  await page.goto('http://localhost:5173/?stage' + (process.env.HUD ? '' : '&nohud') + '&cast=' + cast);
  await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
  await page.evaluate(() => {
    window.__stage.look(0, 0.1);
    window.__stage.zoom(48);
  });
  const tiles = [];
  for (let i = 0; i < count; i += 1) {
    const now = acts.filter((entry) => entry.tile === i);
    await page.evaluate(
      ({ every, now }) => {
        const stage = window.__stage;
        stage.pause(false);
        for (const entry of now) stage.act(entry.seat, entry.action);
        stage.advance(every);
        stage.pause(true);
      },
      { every, now },
    );
    await page.waitForTimeout(700);
    tiles.push({ name: `${((i + 1) * every).toFixed(1)} s${now.map((entry) => ` · seat ${entry.seat} ${entry.action}`).join('')}`, data: (await page.screenshot()).toString('base64') });
  }
  await page.close();
  return tiles;
};
let tiles = null;
for (let tries = 0; tries < 5 && !tiles; tries += 1) {
  try {
    tiles = await attempt();
  } catch (error) {
    console.log('retry:', String(error).split('\n')[0]);
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
}
if (!tiles) throw new Error('the page kept reloading');
const sheet = await browser.newPage({ viewport: { width: 1860, height: 100 } });
await sheet.setContent(
  `<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(3,620px);font:13px system-ui;color:#fff">${tiles
    .map((tile) => `<div style="position:relative"><img src="data:image/png;base64,${tile.data}" style="display:block"><span style="position:absolute;left:6px;top:4px;text-shadow:0 1px 2px #000">${tile.name}</span></div>`)
    .join('')}</body>`,
);
await sheet.screenshot({ path: out, fullPage: true });
await browser.close();
