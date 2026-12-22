// Interpenetration check for the stage demo: plays every gesture on every seat
// and reports where a character passes through cards, a phone or the table.
//
//   node scripts/capture/stage_clip.mjs [--cast a,b:outfit,c,d] [--url http://localhost:5173] [--limit 1.5] [--moving 2] [--moment 0.5] [--dice]
//
// A pose that stays may not reach deeper than --limit millimetres. A passing moment (deeper than --limit for no longer
// than --moment seconds on end) may reach --moving millimetres. Exits 1 when either is broken.
// With --dice the table is laid for the dice game (cups, no cards and phones) and its gestures are played instead.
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
const limit = Number(option('limit', '1.5'));
const moving = Number(option('moving', '2'));
const moment = Number(option('moment', '0.5'));
const only = option('only', '');
const tune = option('tune', '');

const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });

const dice = args.includes('--dice');
const scenarios = (dice ? [
  ["rest", 1.5],
  ["shake", 3],
  ["knock", 1.8],
  ["peek", 1.6],
  ["cover", 1.6],
  ["peek", 1.2],
  ["lift", 2],
  ["cover", 1.6],
  ["lift", 1.6],
  ["drink", 6.2],
  ["slam", 2.6],
  ["shake", 3],
  ["point", 3],
  ["win", 3.6],
  ["rest", 1.6],
  ["lose", 3.4],
  ["rest", 1.8],
] : [
  ["rest", 1.5],
  ["lower", 1.6],
  ["raise", 1.6],
  ["play", 3.2],
  ["play", 3.2],
  ["slam", 2.6],
  ["phone", 5.4],
  ["sip", 5],
  ["point", 3],
  ["win", 3.6],
  ["rest", 1.6],
  ["lose", 3.4],
  ["rest", 1.8],
]).filter(([name]) => !only || only.split(',').includes(name));

// the dev server is shared: a save by someone else reloads the page in the middle of a run, so a run is tried again
const run = async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const errors = [];
  const lines = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(String(error)));
  await seatDressed(page, outfits, cast);
  await page.goto(`${base}/?stage${process.env.HUD ? '' : '&nohud'}${dice ? '&dice' : ''}&cast=${cast}${option('legs', '') ? `&legs=${option('legs', '')}` : ''}${option('heels', '') ? `&heels=${option('heels', '')}` : ''}`);
  await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
  await confirmDressed(page, outfits);
  if (tune) await page.evaluate((values) => window.__stage.tune(values), JSON.parse(tune));
  let worst = 0;
  for (const [action, seconds] of scenarios) {
    const hits = await page.evaluate(
    ({ action, seconds, limit }) => {
      const stage = window.__stage;
      for (let seat = 0; seat < 4; seat += 1) stage.act(seat, action);
      const found = new Map();
      // how long each contact has been deeper than the limit without a break, and the longest such stretch (seconds)
      const run = new Map();
      for (let t = 0; t < seconds; t += 0.1) {
        stage.advance(0.1);
        const now = new Set();
        // (and the dice that show, in the walls of their cups)
        const bitten = stage.table.diceSets.map((set, seat) => ({ mesh: `dice${seat}`, bone: '-', target: 'its cup', count: 1, depth: set.cup.visible ? set.bite() : 0 })).filter((hit) => hit.depth > 0.3);
        for (const hit of [...stage.clip(), ...bitten]) {
          const key = `${hit.mesh} ${hit.bone} -> ${hit.target}`;
          const seen = found.get(key) ?? { depth: 0, count: 0, at: 0, lasts: 0 };
          if (hit.depth > seen.depth) Object.assign(seen, { depth: hit.depth, count: hit.count, at: Math.round((t + 0.1) * 10) / 10 });
          if (hit.depth > limit) {
            now.add(key);
            run.set(key, (run.get(key) ?? 0) + 0.1);
            seen.lasts = Math.max(seen.lasts, Math.round(run.get(key) * 10) / 10);
          }
          found.set(key, seen);
        }
        for (const key of run.keys()) if (!now.has(key)) run.set(key, 0);
      }
      return [...found.entries()].sort((a, b) => b[1].depth - a[1].depth);
    },
    { action, seconds, limit },
  );
    const bad = hits.filter(([, hit]) => hit.depth > limit);
    const failed = bad.filter(([, hit]) => hit.depth > moving || hit.lasts > moment);
    const deepest = Math.max(...hits.map(([, hit]) => hit.depth), 0);
    if (failed.length) worst = Math.max(worst, deepest);
    lines.push(`\n== ${action}: ${failed.length} failed, ${bad.length - failed.length} passing moments over ${limit} mm, deepest ${deepest} mm (${hits.length} contacts in all)`);
    for (const [key, hit] of bad.slice(0, 14)) lines.push(`  ${String(hit.depth).padStart(5)} mm  x${String(hit.count).padEnd(4)} t=${hit.at}s for ${hit.lasts}s  ${failed.some(([name]) => name === key) ? 'FAILED' : 'moment'}  ${key}`);
  }
  await page.close();
  return { lines, worst, errors };
};
let result = null;
for (let tries = 0; tries < 5 && !result; tries += 1) {
  try {
    result = await run();
  } catch (error) {
    console.log('retry:', String(error).split('\n')[0]);
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
}
await browser.close();
if (!result) throw new Error('the page kept reloading');
console.log(`cast ${asked}`);
console.log(result.lines.join('\n'));
if (result.errors.length) console.log('page errors:', result.errors.slice(0, 5));
process.exit(result.worst > 0 || result.errors.length ? 1 : 0);
