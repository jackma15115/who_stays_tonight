// Screenshots of the character studio (?studio). Needs the dev server on port 5173.
//
//   node scripts/capture/studio_shot.mjs <out.png> [--cast a,b] [--light soft|table] [--face name]
//        [--who all|index|id] [--yaw deg] [--pitch deg] [--distance m] [--fov deg] [--size WxH] [--spacing m] [--js '<body>']
//   node scripts/capture/studio_shot.mjs --sheet <out dir> [--cast a,b] [--tag name]
//
// --sheet writes the standard set: the line-up and one close-up per character, each
// under both lights, plus an expression strip.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';

const argv = process.argv.slice(2);
const flag = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const cast = flag('--cast', 'lao_zhou,vivian,a_jie,wang_jie');
const spacing = flag('--spacing', '');
const sheetDir = flag('--sheet', null);
const tag = flag('--tag', '');
const [width, height] = flag('--size', sheetDir ? '1600x700' : '1280x720').split('x').map(Number);

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width, height } });
page.on('pageerror', (error) => console.log('pageerror', String(error)));
await page.goto('http://localhost:5173/?studio&cast=' + cast + (spacing ? '&spacing=' + spacing : ''));
// the dev server reloads the page when anyone saves a file: wait for the studio again before every shot
async function ready() {
  await page.waitForFunction(() => window.__studio && window.__studio.ready() && window.__studio.frames() > 20, null, { timeout: 90000 });
  await page.evaluate(() => window.__studio.still(true));
}
await ready();

async function shot(out, setup) {
  await ready();
  await page.evaluate(setup.fn, setup.arg);
  await page.waitForTimeout(350);
  await page.screenshot({ path: out });
  console.log(out);
}

if (sheetDir) {
  fs.mkdirSync(sheetDir, { recursive: true });
  const name = (base) => path.join(sheetDir, (tag ? tag + '_' : '') + base + '.png');
  const ids = cast.split(',');
  for (const light of ['soft', 'table']) {
    await shot(name('row_' + light), { fn: (l) => { const s = window.__studio; s.light(l); s.face('neutral'); s.frame('all'); }, arg: light });
  }
  await shot(name('row_table_34'), { fn: () => { const s = window.__studio; s.light('table'); s.frame('all', { yaw: 28, pitch: 6 }); } });
  for (const face of ['smirk', 'focus', 'accuse', 'nervous', 'joy', 'despair']) {
    await shot(name('row_' + face), { fn: (f) => { const s = window.__studio; s.light('soft'); s.face(f); s.frame('all'); }, arg: face });
  }
  await page.setViewportSize({ width: 900, height: 1000 });
  for (let i = 0; i < ids.length; i += 1) {
    for (const [light, yaw] of [['soft', 0], ['soft', 32], ['table', 0], ['table', -32]]) {
      await shot(name(`${ids[i]}_${light}_${yaw}`), {
        fn: ([index, l, y]) => { const s = window.__studio; s.light(l); s.face('neutral'); s.frame(index, { yaw: y, distance: 1.0 }); },
        arg: [i, light, yaw],
      });
    }
  }
} else {
  const out = argv[0];
  const who = flag('--who', 'all');
  const setup = {
    light: flag('--light', 'soft'),
    face: flag('--face', 'neutral'),
    who: /^\d+$/.test(who) ? Number(who) : who,
    framing: Object.fromEntries(['yaw', 'pitch', 'distance', 'fov', 'lift'].filter((k) => argv.includes('--' + k)).map((k) => [k, Number(flag('--' + k))])),
  };
  await page.evaluate((s) => { const st = window.__studio; st.light(s.light); st.face(s.face); st.frame(s.who, s.framing); }, setup);
  const body = flag('--js', '');
  if (body) {
    const result = await page.evaluate(new Function('return (async () => {' + body + '})()'));
    if (result !== undefined) console.log(JSON.stringify(result));
  }
  await page.waitForTimeout(400);
  await page.screenshot({ path: out });
  console.log(out);
}
await browser.close();
