// The solved grips after an action, for tuning: where the thing sits in each hand and what carries it.
//   node scripts/capture/_probe.mjs [tune json] [action] [seconds] [side]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const [tune = '', action = 'rest', seconds = '1.6', side = 'l'] = process.argv.slice(2);
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const attempt = async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  await page.goto('http://localhost:5173/?stage' + (process.env.HUD ? '' : '&nohud') + '&cast=lao_zhou,vivian,a_jie,wang_jie');
  await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
  const out = await page.evaluate(({ tune, action, seconds, side }) => {
    const s = window.__stage;
    if (tune) s.tune(JSON.parse(tune));
    s.advance(1.2);
    for (let k = 0; k < 4; k += 1) s.act(k, action);
    s.advance(Number(seconds));
    const r = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : Array.isArray(v) ? v.map((n) => Math.round(n * 1000) / 1000) : v);
    return {
      grips: [0, 1, 2, 3].map((k) => {
        const g = s.grip(k, side);
        return `${k}: local ${g.local} tilt ${g.tilt} scale ${g.scale} ` + Object.entries(g.state).filter(([key]) => key !== 'lowest' && key !== 'open').map(([key, v]) => `${key} ${JSON.stringify(r(v))}`).join(' ');
      }),
      clip: s.clip().slice(0, 12),
    };
  }, { tune, action, seconds, side });
  await page.close();
  return out;
};
let out = null;
for (let tries = 0; tries < 5 && !out; tries += 1) {
  try {
    out = await attempt();
  } catch (error) {
    console.log('retry:', String(error).split('\n')[0]);
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
}
console.log(out.grips.join('\n'));
for (const h of out.clip) console.log(String(h.depth).padStart(6), 'x' + h.count, h.mesh, h.bone, '->', h.target);
await browser.close();
