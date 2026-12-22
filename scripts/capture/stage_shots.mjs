// Screenshots of the new stage (`?stage`) on the real GPU, for judging the look.
//   node scripts/capture/stage_shots.mjs [--url http://localhost:5173] [--out captures/stage] [--only name,name] [--cast a,b,c,d] [--size 1440x900]
// Each shot: look direction, an optional action on a seat, and how long to wait before the picture.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const url = arg('--url', 'http://localhost:5173');
const outDir = arg('--out', 'captures/stage');
const only = arg('--only', '').split(',').filter(Boolean);
const cast = arg('--cast', '');
const [width, height] = arg('--size', '1440x900').split('x').map(Number);

const SHOTS = [
  { name: '01_table', yaw: 0, pitch: 0.16, wait: 1200 },
  { name: '02_left', yaw: 0.95, pitch: 0.1, wait: 900 },
  { name: '03_right', yaw: -0.95, pitch: 0.1, wait: 900 },
  { name: '04_cards', yaw: 0.05, pitch: 0.62, wait: 900 },
  { name: '05_legs', yaw: 0, pitch: 1.15, wait: 900 },
  { name: '06_face', yaw: 0, pitch: 0.0, wait: 900, fov: 16 },
  { name: '06b_face_left', yaw: 0.75, pitch: 0.05, wait: 900, fov: 30 },
  { name: '07_play', yaw: 0, pitch: 0.2, act: [2, 'play'], wait: 800 },
  { name: '08_slam', yaw: 0, pitch: 0.12, act: [2, 'slam'], wait: 520 },
  { name: '09_phone', yaw: 0, pitch: 0.12, act: [2, 'phone'], wait: 1500 },
  { name: '10_win', yaw: 0, pitch: 0.05, act: [2, 'win'], wait: 900 },
  { name: '11_lose', yaw: 0, pitch: 0.2, act: [2, 'lose'], wait: 2600 },
  { name: '12_self_play', yaw: 0, pitch: 0.45, act: [0, 'play'], wait: 800 },
  { name: '13_self_lower', yaw: 0, pitch: 0.5, act: [0, 'lower'], wait: 1300 },
  { name: '14_self_phone', yaw: 0, pitch: 0.25, act: [0, 'phone'], wait: 1700 },
  { name: '15_across_hands', yaw: 0, pitch: 0.22, wait: 900, fov: 16 },
  { name: '16_left_hands', yaw: 0.8, pitch: 0.42, wait: 900, fov: 30 },
];

fs.mkdirSync(outDir, { recursive: true });
const browser = await launchChrome({
  channel: 'chrome',
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--disable-blink-features=AutomationControlled'],
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const problems = [];
page.on('console', (message) => {
  if (message.type() === 'error') problems.push(message.text());
});
page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));

await page.goto(`${url}/?stage${process.env.HUD ? '' : '&nohud'}${cast ? `&cast=${cast}` : ''}`);
try {
  await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 60000 });
} catch {
  await page.screenshot({ path: path.join(outDir, 'zz_failed_to_start.png') });
  console.log('did not start:', problems.join(' | ').slice(0, 1500));
  await browser.close();
  process.exit(1);
}

for (const shot of SHOTS) {
  if (only.length && !only.includes(shot.name)) continue;
  await page.evaluate(([yaw, pitch, fov]) => {
    window.__stage.look(yaw, pitch);
    window.__stage.zoom(fov);
  }, [shot.yaw, shot.pitch, shot.fov ?? null]);
  if (shot.act) {
    await page.waitForTimeout(500);
    await page.evaluate(([seat, action]) => window.__stage.act(seat, action), shot.act);
  }
  await page.waitForTimeout(shot.wait);
  const file = path.join(outDir, `${shot.name}.png`);
  await page.screenshot({ path: file });
  if (shot.act) {
    // back to the usual posture, cards in hand
    await page.evaluate(([seat]) => window.__stage.act(seat, 'rest'), shot.act);
    await page.waitForTimeout(700);
    await page.evaluate(([seat]) => window.__stage.act(seat, 'raise'), shot.act);
    await page.waitForTimeout(1100);
  }
}

const info = await page.evaluate(() => {
  const before = window.__stage.frames();
  return new Promise((resolve) => setTimeout(() => resolve({ fps: window.__stage.frames() - before, render: window.__stage.info(), msPerFrame: Math.round(window.__stage.bench(120) * 100) / 100 }), 1000));
});
console.log(JSON.stringify(info));
if (problems.length) console.log('console errors:', [...new Set(problems)].join(' | ').slice(0, 1500));
await browser.close();
