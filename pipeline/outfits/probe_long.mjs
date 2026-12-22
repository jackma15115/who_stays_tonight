// For one seat of a model in the stage, as it sits: the longest triangle edges of every drawn mesh, measured after
// skinning, in metres. A stray line or spike is a triangle far longer than its neighbours.
//   node pipeline/outfits/probe_long.mjs <model> [legs] [seat] [least metres]
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
const [model, legs = '-', seat = '2', least = '0.08'] = process.argv.slice(2);
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&nohud&cast=${model},${model},${model},${model}${legs !== '-' ? `&legs=${legs}` : ''}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
const rows = await page.evaluate(({ seat, least }) => {
  const p = window.__stage.puppets[seat];
  const out = [];
  for (const m of p.character.meshes) {
    if (!m.visible || !m.geometry.index || !m.getVertexPosition) continue;
    const index = m.geometry.index;
    const count = m.geometry.getAttribute('position').count;
    const world = new Array(count);
    const v = m.position.clone();
    for (let i = 0; i < count; i += 1) { m.getVertexPosition(i, v); world[i] = v.clone().applyMatrix4(m.matrixWorld); }
    let found = 0; let worst = 0; let where = null;
    for (let i = 0; i < index.count; i += 3) {
      const a = world[index.getX(i)]; const b = world[index.getX(i + 1)]; const c = world[index.getX(i + 2)];
      const e = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
      if (e > least) found += 1;
      if (e > worst) { worst = e; where = [a, b, c].map((q) => [q.x, q.y, q.z].map((x) => +x.toFixed(2))); }
    }
    if (found) out.push(`${String(m.material?.name).padEnd(30)} triangles over ${least} m: ${String(found).padStart(4)} | longest ${worst.toFixed(3)} at ${JSON.stringify(where)}`);
  }
  return out;
}, { seat: Number(seat), least: Number(least) });
console.log(rows.join('\n') || 'none');
await browser.close();
