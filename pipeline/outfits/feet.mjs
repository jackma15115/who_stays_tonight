// Close looks at seat 2 that the 24 table views do not give: the feet from the side at floor height, the whole seated
// figure in profile, and the lap and legs from low in front on the other side.
//   node pipeline/outfits/feet.mjs <out dir> <model> [legs]
// Writes feet.png, profile.png, front.png and _close.png (the three side by side). Uses the shared dev server on 5173.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';

const [outDir, model, legs = '-'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&nohud&cast=${model},${model},${model},${model}${legs !== '-' ? `&legs=${legs}` : ''}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
const SHOTS = {
  feet: { from: [0.95, 0.16, 0.5], at: [0, 0.1, 0.42], fov: 20 },
  profile: { from: [1.9, 0.75, 0.25], at: [0, 0.62, 0.22], fov: 30 },
  front: { from: [-0.75, 0.42, 1.25], at: [0, 0.4, 0.2], fov: 34 },
};
const files = [];
for (const [name, shot] of Object.entries(SHOTS)) {
  await page.evaluate((shot) => {
    const s = window.__stage;
    s.pause(true);
    const at = (k) => { const e = s.puppets[k].character.root.matrixWorld.elements; return [e[12], e[13], e[14]]; };
    const p = at(2), q = at(0);
    const d = [q[0] - p[0], q[2] - p[2]];
    const length = Math.hypot(d[0], d[1]);
    const fwd = [d[0] / length, d[1] / length];   // towards the table
    const left = [fwd[1], -fwd[0]];               // the wearer's left
    const world = ([x, y, z]) => [p[0] + left[0] * x + fwd[0] * z, y, p[2] + left[1] * x + fwd[1] * z];
    s.shot({ from: world(shot.from), at: world(shot.at), fov: shot.fov, light: 0.8 });
  }, shot);
  await page.waitForTimeout(800);
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  files.push(`${name}=${file}`);
}
await browser.close();
execFileSync('node', ['pipeline/outfits/sheet.mjs', path.join(outDir, '_close.png'), '640', '3', ...files], { env: { ...process.env, RATIO: '0.5625' }, stdio: 'inherit' });
