// Laying a card down: how far out each seat lays it, how stretched the arm is then (wrist from the shoulder as a share
// of the arm's length) and how far short of where it is asked to be the wrist ends, with the contacts on the way.
//   node scripts/capture/_lay.mjs [--cast a,b,c,d] [--tune '{"own":{...}}']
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
      for (let i = 0; i < 180; i++) s.advance(1 / 60);
      const V = s.puppets[0].grip.l.position.constructor;
      const seats = s.puppets.map((p) => ({ arm: p.armLength, take: { stretch: 0, short: 0 }, lay: { stretch: 0, short: 0, far: 0, low: Infinity }, hits: {} }));
      for (let round = 0; round < 2; round++) {
        for (let k = 0; k < 4; k++) s.act(k, 'play');
        for (let i = 0; i < 190; i++) {
          s.advance(1 / 60);
          s.puppets.forEach((p, k) => {
            const sh = new V().setFromMatrixPosition(p.arms.r.upper.matrixWorld);
            const w = new V().setFromMatrixPosition(p.hands.r.bone.matrixWorld);
            const want = p.hand.r.position.clone().applyMatrix4(p.character.root.matrixWorld);
            want.y += p.contactState('r').lift;
            const part = i < 40 ? seats[k].take : seats[k].lay;
            part.stretch = Math.max(part.stretch, sh.distanceTo(w) / p.armLength);
            part.short = Math.max(part.short, want.distanceTo(w));
            // the lay spot: where the hand is asked to be when it is lowest over the table, past the first moments
            if (i >= 40 && p.hand.r.position.z > 0.3 && p.hand.r.position.y < seats[k].lay.low) { seats[k].lay.low = p.hand.r.position.y; seats[k].lay.far = p.hand.r.position.z; }
          });
          for (const h of s.clip()) { const seat = Number(h.mesh[0]); const key = h.bone + '>' + h.target; if (h.depth >= 0.8 && !(seats[seat]?.hits[key] >= h.depth)) seats[seat].hits[key] = h.depth; }
        }
        // (each round starts from rest: a gesture is never started over another one in the game)
        for (let i = 0; i < 180; i++) s.advance(1 / 60);
      }
      return seats.map((seat, k) => `seat ${k} arm ${(seat.arm * 1000).toFixed(0)} mm | take: stretch ${seat.take.stretch.toFixed(3)} short ${(seat.take.short * 1000).toFixed(0)} mm | lay: hand asked to z ${seat.lay.far.toFixed(3)} y ${seat.lay.low.toFixed(3)}, stretch ${seat.lay.stretch.toFixed(3)} short ${(seat.lay.short * 1000).toFixed(0)} mm | contacts ${Object.entries(seat.hits).map(([key, v]) => v + ' ' + key).join('; ') || 'none'}`).join('\n');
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
