// How far the taking arm is stretched while a card is pulled from the fan (wrist from the shoulder, as a share of the
// arm's length), per seat, and where the grip of seat 0's fan is seen from its own eyes.
//   node scripts/capture/_reach.mjs [--cast a,b,c,d] [--tune '{"own":{...}}']
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const cast = arg('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const tune = arg('tune', '');
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader'] }).catch(() => launchChrome({ headless: true }));
for (let attempt = 0; attempt < 4; attempt += 1) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  try {
    await page.goto(`http://localhost:5173/?stage${process.env.HUD ? '' : '&nohud'}&cast=${cast}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
    const out = await page.evaluate((tuneText) => {
      const s = window.__stage;
      if (tuneText) { s.tune(JSON.parse(tuneText)); for (let k = 0; k < 4; k++) s.act(k, 'rest'); }
      s.advance(1.6);
      const lines = [];
      const p0 = s.puppets[0];
      const V = p0.grip.l.position.constructor;
      const inv = p0.character.root.matrixWorld.clone().invert();
      const eye = new V().fromArray(s.eye()).applyMatrix4(inv);
      const g = p0.grip.l.position.clone().applyMatrix4(inv);
      const d = g.clone().sub(eye);
      lines.push('seat 0 fan grip ' + [g.x, g.y, g.z].map((x) => x.toFixed(3)).join(',') + ': ' + (Math.atan2(-d.y, Math.hypot(d.x, d.z)) * 57.3).toFixed(1) + ' deg below level, ' + (Math.atan2(d.x, d.z) * 57.3).toFixed(1) + ' deg left, ' + d.length().toFixed(3) + ' m from the eyes');
      const stretch = [0, 0, 0, 0];
      const short = [0, 0, 0, 0];
      const worst = {};
      for (let round = 0; round < 2; round++) {
        for (let k = 0; k < 4; k++) s.act(k, 'play');
        for (let i = 0; i < 190; i++) {
          s.advance(1 / 60);
          s.puppets.forEach((p, k) => {
            const sh = new V().setFromMatrixPosition(p.arms.r.upper.matrixWorld);
            const w = new V().setFromMatrixPosition(p.hands.r.bone.matrixWorld);
            if (i < 40) stretch[k] = Math.max(stretch[k], sh.distanceTo(w) / p.armLength);
            // where the wrist is asked to be (the eased goal, raised by whatever the table pushed it up)
            const want = p.hand.r.position.clone().applyMatrix4(p.character.root.matrixWorld);
            want.y += p.contactState('r').lift;
            if (i < 40) short[k] = Math.max(short[k], want.distanceTo(w));
          });
          for (const h of s.clip()) { const key = h.mesh[0] + ':' + h.bone + '>' + h.target; if (h.depth >= 0.8 && !(worst[key] >= h.depth)) worst[key] = h.depth; }
        }
      }
      lines.push('arm stretch while taking (1 = straight): ' + stretch.map((v) => v.toFixed(3)).join(' '));
      lines.push('wrist short of where it is asked to be (mm): ' + short.map((v) => (v * 1000).toFixed(0)).join(' '));
      lines.push('contacts at or over 0.8 mm: ' + (Object.entries(worst).map(([k, v]) => v + ' ' + k).join('; ') || 'none'));
      return lines.join('\n');
    }, tune);
    console.log(`cast ${cast} ${tune}\n${out}`);
    await page.close();
    break;
  } catch (error) {
    await page.close();
    if (attempt === 3) throw error;
    await new Promise((resolve) => setTimeout(resolve, 20000));
  }
}
await browser.close();
