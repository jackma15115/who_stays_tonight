// How the sitters meet their chairs: for each seat, how far below the cushion's top the pelvis and thigh surfaces
// come, in bands from the back of the seat to its front edge (seat space, mm).
//   node scripts/capture/_seat.mjs [--cast a,b,c,d] [--act lose]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const act = option('act', '');
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto(`http://localhost:5173/?stage${process.env.HUD ? '' : '&nohud'}&cast=${cast}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
const out = await page.evaluate((act) => {
  const s = window.__stage;
  if (act) for (let k = 0; k < 4; k += 1) s.act(k, act);
  s.advance(act ? 4 : 2);
  const top = 0.455;
  const lines = [];
  s.puppets.forEach((p, k) => {
    const V = p.grip.l.position.constructor;
    const inv = p.character.root.matrixWorld.clone().invert();
    const bands = [-0.25, -0.15, -0.05, 0.05, 0.13, 0.17, 0.21];
    const rows = new Map();
    p.character.root.traverse((n) => {
      if (!n.isSkinnedMesh || !n.visible) return;
      const pos = n.geometry.getAttribute('position'), si = n.geometry.getAttribute('skinIndex'), sw = n.geometry.getAttribute('skinWeight');
      const v = new V();
      const low = bands.map(() => 9);
      for (let i = 0; i < pos.count; i += 1) {
        let b = 0;
        for (let j = 1; j < 4; j += 1) if (sw.getComponent(i, j) > sw.getComponent(i, b)) b = j;
        const name = n.skeleton.bones[si.getComponent(i, b)].name;
        if (!/^(thigh_|pelvis|calf_)/.test(name)) continue;
        v.fromBufferAttribute(pos, i); n.applyBoneTransform(i, v); v.applyMatrix4(n.matrixWorld).applyMatrix4(inv);
        if (Math.abs(v.x) > 0.232) continue;
        for (let q = 0; q + 1 < bands.length; q += 1) if (v.z >= bands[q] && v.z < bands[q + 1]) low[q] = Math.min(low[q], v.y);
      }
      if (low.some((y) => y < top + 0.05)) rows.set(n.name, low.slice(0, -1).map((y) => (y > 8 ? '  .' : ((top - y) * 1000).toFixed(0).padStart(3))).join(' '));
    });
    const at = (bone) => new V().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inv);
    lines.push(`${k} hip ${(at(p.legs.l.upper).y * 1000).toFixed(0)} knee y ${(at(p.legs.l.lower).y * 1000).toFixed(0)}  sink below the cushion top in z bands -250 -150 -50 50 130 170 210:`);
    for (const [name, row] of rows) lines.push(`    ${row}  ${name}`);
  });
  return lines.join('\n');
}, act);
await browser.close();
console.log(`cast ${cast} ${act}\n${out}`);
