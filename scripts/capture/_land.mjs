// Hands coming back from the lap onto the table (rest after a loss), over the phases of the idle sway: deepest contact
// with the table per seat, sampled every 1/60 s.
//   node scripts/capture/_land.mjs [--cast a,b,c,d] [--phases 10] [--trace seat]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const phases = Number(option('phases', '10'));
const trace = option('trace', '');
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader'] }).catch(() => launchChrome({ headless: true }));
let out = null;
for (let tries = 0; tries < 5 && !out; tries += 1) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  try {
    await page.goto(`http://localhost:5173/?stage${process.env.HUD ? '' : '&nohud'}&cast=${cast}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
    out = await page.evaluate(({ phases, trace }) => {
      const s = window.__stage;
      s.advance(1.5);
      const lines = [];
      const all = (a) => { for (let k = 0; k < 4; k += 1) s.act(k, a); };
      for (let n = 0; n < phases; n += 1) {
        s.puppets.forEach((p) => { p.time = (n * 20) / phases + 0.37; });
        // what the clip check does before it: cards get played and lie on the table
        if (n === 0) for (const [action, seconds] of [['lower', 1.6], ['raise', 1.6], ['play', 3.2], ['play', 3.2], ['slam', 2.6], ['phone', 5.4], ['win', 3.6], ['rest', 1.6]]) { all(action); s.advance(seconds); }
        all('lose');
        s.advance(3.4);
        all('rest');
        const worst = {};
        for (let i = 0; i < 108; i += 1) {
          s.advance(1 / 60);
          for (const h of s.clip()) {
            if (h.depth < 1) continue;
            const key = `${h.mesh[0]}:${h.bone}>${h.target}`;
            if (!(worst[key]?.depth >= h.depth)) worst[key] = { depth: h.depth, at: i };
            if (trace !== '' && h.mesh[0] === trace) {
              const p = s.puppets[Number(trace)];
              const side = h.bone.endsWith('_l') ? 'l' : 'r';
              const st = p.contactState(side);
              const at = p.handAt(side);
              lines.push(`  phase ${n} frame ${i} ${h.depth} ${h.bone}>${h.target} at ${[at.x, at.y, at.z].map((v) => (v * 1000).toFixed(0)).join(',')} lift ${(st.lift * 1000).toFixed(1)} droop ${st.droop.toFixed(2)} open ${st.open.map((v) => v.toFixed(2)).join('/')} lowest ${st.lowest.map((v) => (v * 1000).toFixed(1)).join('/')}`);
            }
          }
        }
        lines.push(`phase ${n}: ` + (Object.entries(worst).map(([k, v]) => `${v.depth} ${k} @${(v.at / 60).toFixed(2)}s`).join('; ') || 'nothing at or over 1 mm'));
      }
      return lines.join('\n');
    }, { phases, trace });
  } catch (error) {
    if (tries === 4) throw error;
    await new Promise((resolve) => setTimeout(resolve, 20000));
  }
  await page.close();
}
await browser.close();
console.log(`cast ${cast}\n${out}`);
