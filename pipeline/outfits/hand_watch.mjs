// What the stage does with a seated player's hand during a gesture: how far it is lifted off the table by the sleeve, how
// far it hangs from the wrist, the lowest place of each finger. For a finger that sinks in under a wide cuff.
//   node pipeline/outfits/hand_watch.mjs <cast> <seat> <act> [r|l] [seconds]
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from '../../scripts/capture/_worn.mjs';

const [cast, seat, act, side = 'r', seconds = '2.4'] = process.argv.slice(2);
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
const { ids, outfits } = parseCast(cast);
await seatDressed(page, outfits, ids);
await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&nohud&cast=${ids}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 40, null, { timeout: 90000 });
await confirmDressed(page, outfits);
const rows = await page.evaluate(([seat, act, side, seconds]) => {
  const s = window.__stage;
  s.pause(true);
  s.advance(3);
  const p = s.puppets[seat];
  const out = [];
  for (let one = 0; one < 4; one += 1) s.act(one, 'raise');
  s.advance(2.4);
  const read = (t) => out.push([t.toFixed(2), ...[p.lift[side], ...(p.lowestSeen[side] ?? [])].map((v) => (v * 1000).toFixed(1)), p.droop[side].toFixed(3), p.open[side].map((v) => v.toFixed(2)).join('/')].join('\t'));
  read(0);
  s.pause(false);
  if (!s.aside(seat, act, { intensity: 0.8, target: 0 })) s.act(seat, act);
  for (let t = 0; t < seconds; t += 0.1) {
    s.advance(0.1);
    read(t + 0.1);
    const hit = s.clip().filter((h) => h.mesh.startsWith(`${seat}:`)).sort((a, b) => b.depth - a.depth)[0];
    if (hit) out[out.length - 1] += `\t${hit.depth} mm ${hit.mesh} ${hit.bone} -> ${hit.target}`;
  }
  return out;
}, [Number(seat), act, side, Number(seconds)]);
console.log(['t', 'lift', 'index', 'middle', 'ring', 'pinky', 'thumb', 'rest', 'droop', 'open'].join('\t'));
console.log(rows.join('\n'));
await browser.close();
