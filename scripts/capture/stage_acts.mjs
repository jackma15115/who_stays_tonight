// The small acts (the bots' `act` frames) in the stage demo: each one done by the three other seats, a picture at
// its middle, contact sheets of the pictures, and the same interpenetration measure as stage_clip.mjs while it runs.
//
//   node scripts/capture/stage_acts.mjs [--cast a,b:outfit,c,d] [--url http://localhost:5173] [--out captures/wip/game/acts] [--only nod,sigh] [--down]
//
// --down: with the cards lying on the table instead of held. Exits 1 on a page error, a contact deeper than --limit
// millimetres (default 2), or when an act does not give way to a gesture.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from './_worn.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const asked = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const { ids: cast, outfits } = parseCast(asked);
const base = option('url', 'http://localhost:5173');
const out = option('out', 'captures/wip/game/acts');
const only = option('only', '');
const limit = Number(option('limit', '2'));
const down = args.includes('--down');
fs.mkdirSync(out, { recursive: true });

const ACTS = {
  look_cards: 1.6, sort_cards: 2.3, hover_card: 1.7, look_seat: 1.5, stare: 2.4, avert_gaze: 1.6, look_pile: 1.4, peek_neighbor: 1.9, look_phone: 1.6,
  phone_hover: 1.9, nod: 1.1, shake_head: 1.4, shrug: 1.4, smirk: 1.6, fidget: 2, wipe_brow: 2, gulp: 1.2, sip_drink: 2.3, lean_in: 2, lean_back: 2.2,
  tap_table: 1.4, sigh: 2.1, laugh: 1.4, slump: 2.6, celebrate: 1.5,
};
// when the picture is taken, as a part of the act's length (default 0.45)
const MOMENT = { nod: 0.2, shake_head: 0.14, tap_table: 0.16, celebrate: 0.3, gulp: 0.42, wipe_brow: 0.5, sip_drink: 0.5, shrug: 0.4 };
const names = Object.keys(ACTS).filter((name) => !only || only.split(',').includes(name));

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 640 } });
const errors = [];
page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
page.on('pageerror', (error) => errors.push(String(error)));
await seatDressed(page, outfits, cast);
await page.goto(`${base}/?stage&nohud&cast=${cast}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await confirmDressed(page, outfits);

// in the page: step the stage and keep the deepest contact
await page.evaluate(() => {
  window.__steps = (seconds) => {
    const stage = window.__stage;
    let deepest = 0;
    let where = '';
    for (let t = 0; t < seconds - 1e-6; t += 0.1) {
      stage.advance(0.1);
      for (const hit of stage.clip()) if (hit.depth > deepest) [deepest, where] = [hit.depth, `${hit.mesh} ${hit.bone} -> ${hit.target}`];
    }
    return { deepest, where };
  };
});
await page.evaluate((holding) => {
  const stage = window.__stage;
  stage.look(0, 0.1);
  for (let seat = 0; seat < 4; seat += 1) stage.act(seat, holding ? 'raise' : 'rest');
  window.__steps(2.4);
}, !down);

const lines = [];
let failed = 0;
for (const name of names) {
  const seconds = ACTS[name];
  const first = seconds * (MOMENT[name] ?? 0.45);
  const begun = await page.evaluate(
    ({ name, first }) => {
      const stage = window.__stage;
      stage.pause(false);
      // about the player, but a peek is at the seat beside
      const done = [1, 2, 3].map((seat) => stage.aside(seat, name, { intensity: 0.8, target: name === 'peek_neighbor' ? (seat === 2 ? 3 : 2) : 0 }));
      const hit = window.__steps(first);
      stage.pause(true);
      return { done, hit };
    },
    { name, first },
  );
  await page.waitForTimeout(120);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  const rest = await page.evaluate(
    ({ left }) => {
      const stage = window.__stage;
      stage.pause(false);
      const hit = window.__steps(left);
      return { hit, still: [1, 2, 3].map((seat) => stage.acting(seat)) };
    },
    { left: seconds - first + 0.8 },
  );
  const deepest = Math.max(begun.hit.deepest, rest.hit.deepest);
  const where = begun.hit.deepest >= rest.hit.deepest ? begun.hit.where : rest.hit.where;
  const bad = !begun.done.every(Boolean) || rest.still.some(Boolean) || deepest > limit;
  if (bad) failed += 1;
  lines.push(`${bad ? 'FAIL' : 'ok  '} ${name.padEnd(14)} done ${begun.done.map(Number).join('')} over ${rest.still.some(Boolean) ? 'no' : 'yes'} deepest ${deepest} mm ${deepest ? where : ''}`);
}

// a gesture wins: an act under way ends when a play starts, and none begins during the play
const yields = await page.evaluate(() => {
  const stage = window.__stage;
  stage.pause(false);
  for (let seat = 1; seat < 4; seat += 1) stage.act(seat, 'raise');
  window.__steps(2.4);
  const began = stage.aside(2, 'lean_in', { target: 0 });
  window.__steps(0.5);
  stage.act(2, 'play');
  window.__steps(0.2);
  const ended = !stage.acting(2);
  const refused = !stage.aside(2, 'nod', { target: 0 });
  window.__steps(3.4);
  const again = stage.aside(2, 'nod', { target: 0 });
  window.__steps(2);
  return { began, ended, refused, again };
});
const gaveWay = yields.began && yields.ended && yields.refused && yields.again;
if (!gaveWay) failed += 1;
lines.push(`${gaveWay ? 'ok  ' : 'FAIL'} gives way to a play: ${JSON.stringify(yields)}`);

// contact sheets, nine pictures each
const sheet = await browser.newPage({ viewport: { width: 1536, height: 960 } });
for (let at = 0, n = 1; at < names.length; at += 9, n += 1) {
  const cells = names
    .slice(at, at + 9)
    .map((name) => {
      const data = fs.readFileSync(path.join(out, `${name}.png`)).toString('base64');
      return `<figure><img src="data:image/png;base64,${data}"><figcaption>${name}</figcaption></figure>`;
    })
    .join('');
  await sheet.setContent(
    `<style>body{margin:0;background:#000;display:grid;grid-template-columns:repeat(3,512px);grid-auto-rows:320px}figure{margin:0;position:relative}img{width:512px;height:320px;display:block}figcaption{position:absolute;left:6px;top:4px;color:#fff;font:600 15px sans-serif;text-shadow:0 0 4px #000,0 0 4px #000}</style>${cells}`,
  );
  await sheet.screenshot({ path: path.join(out, `sheet_${down ? 'down_' : ''}${n}.png`) });
}
await browser.close();
console.log(`cast ${asked}${down ? ' (cards down)' : ''}`);
console.log(lines.join('\n'));
if (errors.length) console.log('page errors:', errors.slice(0, 5));
process.exit(failed || errors.length ? 1 : 0);
