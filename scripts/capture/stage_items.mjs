// The things of the item mode at the stage's table: strips of an act at given moments, and the contacts all the way through.
//   node scripts/capture/stage_items.mjs --item fruit|pot|stamp|jammer|shredder|change|urge|chair|boss_call|tissue --by 2 --target 0 [--cast a,b:outfit,c,d] [--times 0.4,0.9,1.4]
//     [--url http://localhost:5175] [--size 1366x768] [--look yaw,pitch] [--fov 62] [--shot x,y,z,x,y,z,fov] [--light 0.4] [--out dir] [--name file] [--clip]
//     [--after [--sets 2,4]] (instead: everything lies there and everybody goes on playing; what they touch of it)
//     [--before pot:3:2] (used just before it, and finished) [--near] (the view goes to the target's cards, as in a match)
//     [--round [--item a,b]] (the contacts of every act by every seat, one after the other in one page: about 40 s an item)
// Without --times: every 0.3 s for 3.3 s. --clip steps through at 60 a second and tells the deepest contact of each pair.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from './_worn.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const { ids: cast, outfits } = parseCast(option('cast', 'lao_zhou,vivian,a_jie,wang_jie'));
const item = option('item', 'fruit');
const by = Number(option('by', '2'));
const target = Number(option('target', '0'));
const times = option('times', '0.3,0.6,0.9,1.2,1.5,1.8,2.1,2.4,2.7,3.0,3.3,3.6,3.9').split(',').map(Number);
const [width, height] = option('size', '1366x768').split('x').map(Number);
const out = option('out', 'captures/wip/game/items/strips');
const name = option('name', `${item}_${by}to${target}`);
fs.mkdirSync(out, { recursive: true });

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width, height } });
const errors = [];
page.on('console', (message) => message.type() === 'error' && errors.push(message.text().slice(0, 800)));
page.on('pageerror', (error) => errors.push(String(error)));
await seatDressed(page, outfits, cast);
await page.goto(`${option('url', 'http://localhost:5175')}/?stage&nohud&cast=${cast}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30 && window.__stage.table.items.ready, null, { timeout: 90000 });
await confirmDressed(page, outfits);
const [yaw, pitch] = option('look', '0,0.24').split(',').map(Number);
await page.evaluate(([y, p, fov]) => {
  const s = window.__stage;
  s.look(y, p);
  if (fov) s.zoom(fov);
  s.pause(true);
  s.advance(1.5);
}, [yaw, pitch, Number(option('fov', '0'))]);
const use = (what, seat, to) => page.evaluate(([what, seat, to]) => {
  const s = window.__stage;
  if (what === 'stamp') {
    s.table.playCards(seat, 1);
    for (let i = 0; i < 400 && (i < 5 || s.table.playing(seat) || s.table.performers[seat].engaged); i += 1) s.advance(1 / 60);
  }
  if (what === 'jammer') {
    // (whoever has to open a message has their phone up)
    s.table.takePhone(seat);
    s.advance(2);
  }
  s.use(what, seat, to);
}, [what, seat, to]);
for (const one of option('before', '').split(';').filter(Boolean)) {
  const [what, seat, to] = one.split(':');
  await use(what, Number(seat), Number(to));
  await page.evaluate(() => window.__stage.advance(4));
}
if (args.includes('--after')) {
  // everything lies on the table (the wok before each in turn), and everybody goes on playing: what do they touch of it?
  const lines = await page.evaluate(async (only) => {
    const s = window.__stage;
    const found = new Map();
    const go = (seconds, what) => {
      for (let i = 1; i <= seconds * 60; i += 1) {
        s.advance(1 / 60);
        if (i % 2) continue;
        for (const hit of s.clip()) {
          if (!/^(fruit|seal|wok|jammer|shredder|roll|plate|bell|spike|pen)/.test(hit.target) || hit.depth < 0.5 || hit.mesh === hit.target) continue;
          const key = `${what}: ${hit.mesh} ${hit.bone} -> ${hit.target}`;
          if ((found.get(key)?.depth ?? 0) < hit.depth) found.set(key, { depth: hit.depth, at: +(i / 60).toFixed(2) });
        }
      }
    };
    // (`tissue`: that seat is empty and its roll stands there)
    for (const [n, kinds] of [['fruit', 'stamp', 'fruit', 'stamp'], ['stamp', 'fruit', 'stamp', 'fruit'], ['shredder', 'jammer', 'shredder', 'jammer'], ['jammer', 'shredder', 'jammer', 'shredder'], ['tissue', 'fruit', 'jammer', 'shredder'], ['urge', 'change', 'urge', 'fruit'], ['shredder', 'urge', 'change', 'urge']].slice(...only).entries()) {
      const busy = [0, 1, 2, 3].filter((k) => kinds[k] !== 'tissue');
      kinds.forEach((kind, k) => (kind === 'tissue' ? s.table.leave(k, true) : s.table.useItem(k, kind, (k + 2) % 4)));
      s.advance(4.5);
      if (busy.length === 4) s.table.useItem(3, 'pot', n % 2);
      s.advance(4);
      for (const [act, seconds] of [['play', 3.2], ['play', 3.2], ['slam', 2.6], ['phone', 5.4], ['sip', 5], ['point', 3], ['lower', 1.6], ['raise', 1.6], ['lose', 3.4], ['rest', 1.8]]) {
        for (const k of busy) s.act(k, act);
        go(seconds, act);
      }
      if (busy.length === 4) s.table.useItem(n % 2, 'pot', (n % 2) + 2);
      s.advance(4);
      for (const [act, seconds] of [['phone', 5.4], ['slam', 2.6]]) {
        for (const k of busy) s.act(k, act);
        go(seconds, act);
      }
      kinds.forEach((kind, k) => kind === 'tissue' && s.table.leave(k, false));
      s.table.clearItems();
    }
    return [...found].sort((a, b) => b[1].depth - a[1].depth).map(([key, { depth, at }]) => `  ${depth} mm at ${at} s  ${key}`);
  }, option('sets', '0,7').split(',').map(Number));
  console.log(`after: ${lines.length ? '' : 'nothing over 0.5 mm'}`);
  lines.slice(0, 20).forEach((line) => console.log(line));
  errors.forEach((error) => console.log('error', error));
  await browser.close();
  process.exit(0);
}
const contacts = (what) => page.evaluate(([seconds, turned]) => {
  const s = window.__stage;
  const found = new Map();
  for (let i = 1; i <= seconds * 60; i += 1) {
    s.advance(1 / 60);
    if (i % 2) continue;
    for (const hit of s.clip().filter((one) => one.mesh !== one.target)) {
      // (what turns with whoever sits on it stays where it was in this list)
      if (turned && /^chair\d:(spine|backrest|seat|plate)/.test(hit.target)) continue;
      const key = `${hit.mesh} ${hit.bone} -> ${hit.target}`;
      const was = found.get(key);
      if (!was || hit.depth > was.depth) found.set(key, { depth: hit.depth, at: +(i / 60).toFixed(2) });
    }
  }
  return [...found].map(([key, value]) => ({ key, ...value })).filter((hit) => hit.depth >= 0.5).sort((a, b) => b.depth - a.depth).slice(0, 14);
}, [4, what === 'chair']);
if (args.includes('--round')) {
  // each act by each seat, with a clear table before the next
  const least = Number(option('least', '3'));
  for (const what of option('item', 'fruit,pot,stamp,jammer,shredder,change,urge,chair,boss_call,tissue').split(',')) {
    for (const seat of [0, 1, 2, 3]) {
      const to = (seat + 2) % 4;
      await use(what, seat, to);
      const worst = await contacts(what);
      console.log(`${what} ${seat}: deepest ${worst[0]?.depth ?? 0} mm`);
      for (const hit of worst.filter((one) => one.depth >= least).slice(0, 6)) console.log(`  ${hit.depth} mm at ${hit.at} s  ${hit.key}`);
      await page.evaluate(([what, seat]) => {
        const s = window.__stage;
        if (what === 'tissue') s.table.leave(seat, false);
        s.advance(1.5);
        s.table.clearItems();
        s.table.clearPlayed();
        s.advance(1);
      }, [what, seat]);
    }
  }
  errors.forEach((error) => console.log('error', error));
  await browser.close();
  process.exit(0);
}
await use(item, by, target);
const shot = option('shot', '');
const aside = async () => {
  if (!shot) return;
  const [a, b, c, d, e, f, fov] = shot.split(',').map(Number);
  await page.evaluate((s) => window.__stage.shot(s), { from: [a, b, c], at: [d, e, f], fov: fov || 40, light: Number(option('light', '0')) });
};
await aside();
if (args.includes('--clip')) {
  const worst = await contacts(item);
  console.log(`${name}: ${worst.length ? '' : 'nothing over 0.5 mm'}`);
  for (const hit of worst) console.log(`  ${hit.depth} mm at ${hit.at} s  ${hit.key}`);
} else {
  let now = 0;
  for (const [i, time] of times.entries()) {
    await page.evaluate((seconds) => window.__stage.advance(seconds), time - now);
    now = time;
    if (args.includes('--near')) {
      // (the match narrows the view on the cards while the neck is out)
      await page.evaluate(([on, to]) => {
        const s = window.__stage;
        if (!on) return;
        const at = s.puppets[to].grip.l.position;
        const eye = s.table.eye;
        const [x, y, z] = [at.x - eye.x, at.y - eye.y, at.z - eye.z];
        s.look(Math.atan2(x, z), Math.asin(-y / Math.hypot(x, y, z)));
      }, [time > 1.2, target]);
    }
    await aside();
    await page.waitForTimeout(i ? 260 : 500);
    await page.screenshot({ path: `${out}/${name}_${time.toFixed(2)}.png` });
  }
  console.log(`${out}/${name}_*.png`);
}
errors.forEach((error) => console.log('error', error));
await browser.close();
