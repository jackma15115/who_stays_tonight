// Legs under the table: where each seat's feet, knees and hips are, and what the leg check finds at rest.
//   node scripts/capture/_legs.mjs [--cast a,b,c,d] [--acts lose,win]   (acts: also report the worst leg contact during these)
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const acts = option('acts', '');
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader'] }).catch(() => launchChrome({ headless: true }));
let out = null;
for (let tries = 0; tries < 5 && !out; tries += 1) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  try {
    await page.goto(`http://localhost:5173/?stage${process.env.HUD ? '' : '&nohud'}&cast=${cast}${option('legs', '') ? `&legs=${option('legs', '')}` : ''}${option('heels', '') ? `&heels=${option('heels', '')}` : ''}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
    out = await page.evaluate((acts) => {
      const s = window.__stage;
      s.advance(2);
      const lines = [];
      const mm = (v) => (v * 1000).toFixed(0);
      s.puppets.forEach((p, k) => {
        const V = p.grip.l.position.constructor;
        const inv = p.character.root.matrixWorld.clone().invert();
        const at = (bone) => new V().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inv);
        const state = p.legState();
        const row = ['l', 'r'].map((side) => {
          const L = p.legs[side];
          const hip = at(L.upper), knee = at(L.lower), ankle = at(L.end);
          const bend = Math.acos(hip.clone().sub(knee).normalize().dot(ankle.clone().sub(knee).normalize())) * 57.3;
          return `${side}: ankle ${mm(ankle.x)},${mm(ankle.z)} toe ${(state.feet[side].toe * 57.3).toFixed(0)}deg knee ${mm(knee.x)},${mm(knee.y)},${mm(knee.z)} bend ${bend.toFixed(0)}`;
        });
        const shoe = state.shoe.l;
        lines.push(`${k} ${state.pose}${state.pose === state.stance.pose ? '' : ' (asked ' + state.stance.pose + ')'} heel ${(state.heel.l.pitch * 57.3).toFixed(0)}deg lift ${mm(state.heel.l.lift)} forward ${mm(state.forward)} short ${mm(state.feet.l.short)}/${mm(state.feet.r.short)} | ${row.join(' | ')} | shoe heel ${mm(shoe.heel)} tip ${mm(shoe.tip)} in ${mm(shoe.inner)} out ${mm(shoe.outer)}`);
      });
      const leg = (h) => /thigh|calf|foot/.test(h.bone);
      const show = (hits) => hits.filter(leg).map((h) => `  ${h.depth} mm x${h.count} ${h.mesh} ${h.bone} -> ${h.target}`).join('\n') || '  no leg contacts';
      lines.push('at rest:', show(s.clip()));
      for (const act of acts ? acts.split(',') : []) {
        for (let k = 0; k < 4; k += 1) s.act(k, act);
        const worst = new Map();
        for (let i = 0; i < 40; i += 1) {
          s.advance(0.1);
          for (const h of s.clip().filter(leg)) {
            const key = `${h.mesh} ${h.bone} -> ${h.target}`;
            if (!(worst.get(key) >= h.depth)) worst.set(key, h.depth);
          }
        }
        lines.push(`during ${act}:`, [...worst].map(([key, depth]) => `  ${depth} mm ${key}`).join('\n') || '  no leg contacts');
        for (let k = 0; k < 4; k += 1) s.act(k, 'rest');
        s.advance(2);
      }
      return lines.join('\n');
    }, acts);
  } catch (error) {
    if (tries === 4) throw error;
    await new Promise((resolve) => setTimeout(resolve, 20000));
  }
  await page.close();
}
await browser.close();
console.log(`cast ${cast}\n${out}`);
