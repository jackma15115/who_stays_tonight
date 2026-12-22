// The taking hand in first person (seat 0): per frame of a play, how far short of where it is asked the wrist is (mm)
// and how stretched the arm is, card after card.   node scripts/capture/_takeshort.mjs [cast] [tune json]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const cast = process.argv[2] || 'lao_zhou,vivian,a_jie,wang_jie';
const tune = process.argv[3] || '';
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
await page.goto(`http://localhost:5173/?stage&nohud&cast=${cast}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
const out = await page.evaluate((tuneText) => {
  const s = window.__stage; const p = s.puppets[0]; const V = p.grip.l.position.constructor;
  if (tuneText) s.tune(JSON.parse(tuneText));
  const wait = (n) => { for (let i = 0; i < n; i++) s.advance(1 / 60); };
  wait(200);
  const lines = ['arm ' + (p.armLength * 1000).toFixed(0)];
  for (let round = 0; round < 4; round++) {
    s.act(0, 'play');
    const short = [], stretch = [];
    for (let i = 0; i < 60; i++) {
      s.advance(1 / 60);
      const sh = new V().setFromMatrixPosition(p.arms.r.upper.matrixWorld); const w = new V().setFromMatrixPosition(p.hands.r.bone.matrixWorld);
      const want = p.hand.r.position.clone().applyMatrix4(p.character.root.matrixWorld); want.y += p.contactState('r').lift;
      if (i % 3 === 0) { short.push((want.distanceTo(w) * 1000).toFixed(0)); stretch.push((sh.distanceTo(w) / p.armLength * 100).toFixed(0)); }
    }
    lines.push(`cards ${s.controls.state().cards + 1}: short ${short.join(' ')} | stretch % ${stretch.join(' ')}`);
    wait(300);
  }
  return lines.join('\n');
}, tune);
console.log(out);
await browser.close();
