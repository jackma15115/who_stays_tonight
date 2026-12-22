// Prints, for seat 2 of a model in the stage, every mesh with its part, material and colour.  node pipeline/outfits/probe_page.mjs <model> [legs]
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
const [model, legs = '-'] = process.argv.slice(2);
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&nohud&cast=${model},${model},${model},${model}${legs !== '-' ? `&legs=${legs}` : ''}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
const rows = await page.evaluate(() => {
  const p = window.__stage.puppets[2];
  const slotOf = new Map();
  for (const [slot, meshes] of p.character.partMeshes ?? []) for (const mesh of meshes) slotOf.set(mesh, slot);
  return p.character.meshes.map((m) => `${slotOf.get(m) ?? '-'} | ${m.name} | ${m.material?.name} | #${m.material?.color?.getHexString()} | visible ${m.visible} | tris ${(m.geometry.index?.count ?? 0) / 3} | transparent ${m.material?.transparent} | side ${m.material?.side}`);
});
console.log(rows.join('\n'));
await browser.close();
