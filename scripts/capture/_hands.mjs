// Close-ups of the hands, several views on one sheet.
//
//   node scripts/capture/_hands.mjs out.png <set> [--cast a,b,c,d] [--tune json] [--seat n] [--at seconds]
//
// Sets: fan, fanfar, phone, take, carry, rest, fp, fp3, win, lose
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const [out, set = 'fan'] = args;
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const tune = option('tune', '');
const seat = Number(option('seat', '2'));
const at = option('at', '');

// camera offsets from the hand, in the seat's space: x the player's left, y up, z towards the table
const around = (side, d = 0.36) => [
  { name: 'opponent', view: { seat, side, from: [0.02, 0.06, d] } },
  { name: 'holder', view: { seat, side, from: [side === 'l' ? -0.1 : 0.1, 0.33, -0.13], fov: 34 } },
  { name: 'outer side', view: { seat, side, from: [side === 'l' ? d : -d, 0.06, 0.02] } },
  { name: 'inner side', view: { seat, side, from: [side === 'l' ? -d : d, 0.08, 0.06] } },
  { name: 'above', view: { seat, side, from: [0, d, 0.03] } },
  { name: 'below front', view: { seat, side, from: [side === 'l' ? 0.1 : -0.1, -0.12, d * 0.9] } },
];
const firstPerson = (yaw, pitch, fov = null) => ({ name: `own eyes ${yaw}/${pitch}${fov ? ' fov ' + fov : ''}`, look: [yaw, pitch], fov });
const sets = {
  fan: { steps: [['rest', 1.6]], views: around('l') },
  fanfar: {
    steps: [['rest', 1.6]],
    views: [firstPerson(0, 0.2), firstPerson(0.2, 0.5), firstPerson(0, 0.1, 22), firstPerson(0.9, 0.2, 30), firstPerson(-0.9, 0.2, 30), { name: 'seat 1 opponent', view: { seat: 1, side: 'l', from: [0.02, 0.06, 0.36] } }],
  },
  phone: { steps: [['rest', 1.2], ['phone', Number(at || 2.4)]], views: around('r') },
  take: { steps: [['rest', 1.2], ['play', Number(at || 0.5)]], views: around('r', 0.32) },
  carry: { steps: [['rest', 1.2], ['play', Number(at || 0.8)]], views: around('r', 0.32) },
  rest: {
    steps: [['rest', 1.0], ['lower', 2.2]],
    views: [
      { name: 'left above', view: { seat, side: 'l', from: [0, 0.34, 0.03] } },
      { name: 'left front', view: { seat, side: 'l', from: [0.05, 0.1, 0.34] } },
      { name: 'left side', view: { seat, side: 'l', from: [0.34, 0.05, 0.05] } },
      { name: 'right above', view: { seat, side: 'r', from: [0, 0.34, 0.03] } },
      { name: 'right front', view: { seat, side: 'r', from: [-0.05, 0.1, 0.34] } },
      firstPerson(0, 0.75),
    ],
  },
  // the whole pose of a win or a loss, from the front and from each side
  win: { steps: [['rest', 1.2], ['win', Number(at || 1.5)]], views: [{ name: 'front', view: { seat, side: 'r', from: [0.2, 0.15, 0.95], fov: 50 } }, { name: 'right hand', view: { seat, side: 'r', from: [-0.1, 0.05, 0.4] } }, { name: 'left hand', view: { seat, side: 'l', from: [0.1, 0.05, 0.4] } }] },
  lose: { steps: [['rest', 1.2], ['lose', Number(at || 3)]], views: [{ name: 'front', view: { seat, side: 'r', from: [0.2, 0.25, 0.95], fov: 50 } }, { name: 'right hand', view: { seat, side: 'r', from: [-0.35, 0.15, 0.2] } }, { name: 'left hand', view: { seat, side: 'l', from: [0.35, 0.15, 0.2] } }] },
  // your own cards at three pitches: level, half-way down, fully down
  fp3: { steps: [['rest', 1.6]], views: [firstPerson(0, 0), firstPerson(0, 0.2), firstPerson(0, 0.45), firstPerson(0, 0.9)] },
  fp: {
    steps: [['rest', 1.6]],
    views: [firstPerson(0, 0.2), firstPerson(0, 0.45), firstPerson(0.25, 0.6)],
    then: [['phone', 2.4]],
    after: [firstPerson(0, 0.2), firstPerson(0, 0.45), firstPerson(-0.25, 0.6)],
  },
};
const chosen = sets[set];
if (!chosen) throw new Error(`unknown set ${set}`);
// --views opponent,holder keeps only those tiles
const wanted = option('views', '');
if (wanted) chosen.views = chosen.views.filter((shot) => wanted.split(',').some((name) => shot.name.startsWith(name)));

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });

// the dev server is shared: a save by someone else reloads the page in the middle of a run, so a run is tried again
const attempt = async () => {
  const page = await browser.newPage({ viewport: { width: 620, height: 440 } });
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  await page.goto('http://localhost:5173/?stage' + (process.env.HUD ? '' : '&nohud') + '&cast=' + cast);
  await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
  if (tune) await page.evaluate((values) => window.__stage.tune(values), JSON.parse(tune));
  const tiles = [];
  const run = async (steps, views) => {
    await page.evaluate((steps) => {
      const stage = window.__stage;
      stage.pause(false);
      for (const [action, seconds] of steps) {
        for (let k = 0; k < 4; k += 1) stage.act(k, action);
        stage.advance(seconds);
      }
      stage.pause(true);
    }, steps);
    for (const shot of views) {
      await page.evaluate((shot) => {
        const stage = window.__stage;
        if (shot.view) stage.view(shot.view);
        else {
          stage.view(null);
          stage.look(shot.look[0], shot.look[1]);
          stage.zoom(shot.fov);
        }
      }, shot);
      await page.waitForTimeout(shot.view ? 250 : 900);
      tiles.push({ name: shot.name, data: (await page.screenshot()).toString('base64') });
    }
  };
  await run(chosen.steps, chosen.views);
  if (chosen.then) await run(chosen.then, chosen.after);
  const clip = await page.evaluate(() => window.__stage.clip().slice(0, 8).map((hit) => `${hit.depth} ${hit.mesh} ${hit.bone} -> ${hit.target}`));
  await page.close();
  return { tiles, clip };
};
let result = null;
for (let tries = 0; tries < 5 && !result; tries += 1) {
  try {
    result = await attempt();
  } catch (error) {
    console.log('retry:', String(error).split('\n')[0]);
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
}
if (!result) throw new Error('the page kept reloading');
if (result.clip.length) console.log(result.clip.join('\n'));

const sheet = await browser.newPage({ viewport: { width: 1860, height: 100 } });
await sheet.setContent(
  `<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(3,620px);font:13px system-ui;color:#fff">${result.tiles
    .map((tile) => `<div style="position:relative"><img src="data:image/png;base64,${tile.data}" style="display:block"><span style="position:absolute;left:6px;top:4px;text-shadow:0 1px 2px #000">${tile.name}</span></div>`)
    .join('')}</body>`,
);
await sheet.screenshot({ path: out, fullPage: true });
await browser.close();
