// The hand on a dice cup while it is shaken and set down, step by step: how deep each finger is in the cup, how far the cup in the
// hand stands from where it belongs, and how high the hand is lifted.
//   node scripts/capture/_cup.mjs [--cast a,b:outfit,c,d] [--url http://localhost:5175] [--act shake] [--times 4] [--every 1] (every step of that seat, not only the worst)
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from './_worn.mjs';
const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const { ids, outfits } = parseCast(option('cast', 'qiang_ge,wang_jie:socialite,lao_zhou,xiao_tang'));
const act = option('act', 'shake');
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
await seatDressed(page, outfits, ids);
await page.goto(`${option('url', 'http://localhost:5175')}/?stage&nohud&dice&cast=${ids}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
await confirmDressed(page, outfits);
const out = await page.evaluate(([gesture, times, every]) => {
  const s = window.__stage;
  s.pause(true);
  s.advance(2);
  const lines = [];
  for (let time = 0; time < times; time += 1) {
    for (let k = 0; k < 4; k += 1) s.act(k, gesture);
    const worst = [0, 1, 2, 3].map(() => ({ depth: 0 }));
    for (let i = 1; i <= 170; i += 1) {
      s.advance(1 / 60);
      const hits = s.clip().filter((hit) => /cup/.test(hit.target));
      for (let k = 0; k < 4; k += 1) {
        const p = s.puppets[k];
        const set = s.table.diceSets[k];
        const own = hits.filter((hit) => hit.mesh.startsWith(`${k}:`)).sort((a, b) => b.depth - a.depth)[0];
        const cup = set.cup.position;
        const home = set.cupHome.position;
        const line = `${(i / 60).toFixed(3)} lift ${(p.lift.r * 1000).toFixed(1)} cup off home ${((cup.x - home.x) * 1000).toFixed(1)} ${((cup.y - home.y) * 1000).toFixed(1)} ${((cup.z - home.z) * 1000).toFixed(1)} grip off cup ${(Math.hypot(p.grip.r.position.x - cup.x, p.grip.r.position.z - cup.z) * 1000).toFixed(1)} round ${p.round.r ? p.round.r.clear.toFixed(3) : '-'} ${own ? `${own.depth} mm ${own.bone}` : ''}`;
        if (every >= 0 && k === every && time === 0) lines.push(line);
        if (own && own.depth > worst[k].depth) worst[k] = { depth: own.depth, line };
      }
    }
    worst.forEach(({ depth, line }, k) => lines.push(`time ${time} seat ${k}: ${depth ? line : 'clear'}`));
  }
  return lines;
}, [act, Number(option('times', '4')), Number(option('every', '-1'))]);
console.log(out.join('\n'));
await browser.close();
