// The three steps of the picture (client/src/stage/quality.ts): what each costs the graphics card, how it looks, and whether the game
// goes down by itself on a machine that is too slow for the full one.
//   node scripts/capture/v2_pace.mjs [--url http://127.0.0.1:5183] [--size 1920x1080] [--dpr 1.5] [--out captures/wip/game/pace]
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
import { mkdirSync } from 'node:fs';
import { enter } from './enter.mjs';
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : fallback; };
const url = arg('url', 'http://127.0.0.1:5183');
const out = arg('out', 'captures/wip/game/pace');
const [width, height] = arg('size', '1920x1080').split('x').map(Number);
const dpr = Number(arg('dpr', '1.5'));
mkdirSync(out, { recursive: true });
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
const page = await context.newPage();
const problems = [];
page.on('pageerror', (error) => problems.push(String(error).slice(0, 300)));
page.on('console', (message) => message.type() === 'error' && problems.push(message.text().slice(0, 300)));
await enter(page, { url, mode: Number(arg('mode', '0')) });
await page.waitForFunction(() => window.__match?.probe().live === true && window.__match.probe().hands[0].length > 0, null, { timeout: 60000 });
await page.waitForTimeout(3000);
await page.keyboard.press('Space');
await page.waitForTimeout(1800);
// ---- what each step costs (the time that the graphics card itself reports)
const cost = () => page.evaluate(async () => {
  const { renderer } = window.__match.stage;
  const gl = renderer.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  const real = renderer.render;
  const queries = [];
  renderer.render = function render(...all) { const query = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, query); real.apply(this, all); gl.endQuery(ext.TIME_ELAPSED_EXT); queries.push(query); };
  await new Promise((done) => setTimeout(done, 1500));
  renderer.render = real;
  await new Promise((done) => setTimeout(done, 400));
  const times = queries.filter((query) => gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)).map((query) => gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6).sort((a, b) => a - b);
  return { ms: +times[times.length >> 1].toFixed(2), of: times.length, canvas: `${renderer.domElement.width}x${renderer.domElement.height}`, shadow: window.__match.stage.room.key.shadow.map?.width };
});
for (const step of [0, 1, 2, 0]) {
  await page.evaluate((choice) => { window.__quality.choice = choice; }, step);
  await page.waitForTimeout(900);
  console.log('step', step, JSON.stringify(await cost()));
  await page.screenshot({ path: `${out}/step_${step}.png` });
}
await context.close();

// ---- a machine that is too slow: a picture takes as long as it has pixels; and one where the pixels are not what is slow
for (const [what, perPixel, always] of [['slow at drawing', 26e-6, 0], ['slow at everything else', 0, 34]]) {
  const second = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 })).newPage();
  second.on('pageerror', (error) => problems.push(String(error).slice(0, 300)));
  await second.goto(`${url}/?pace`, { waitUntil: 'domcontentloaded' });
  await second.waitForFunction(() => window.__match?.stage.peopled === true, null, { timeout: 60000 });
  await second.evaluate(([each, all]) => {
    const { renderer } = window.__match.stage;
    const real = renderer.render;
    renderer.render = function render(...args) { real.apply(this, args); const { width: w, height: h } = renderer.domElement; const until = performance.now() + w * h * each + all; while (performance.now() < until) { /* slow */ } };
    window.__steps = [];
    const from = performance.now();
    window.__quality.subscribe(() => window.__steps.push([+((performance.now() - from) / 1000).toFixed(1), window.__quality.step]));
  }, [perPixel, always]);
  await second.waitForTimeout(30000);
  console.log(what, '(seconds, step):', JSON.stringify(await second.evaluate(() => [window.__steps, localStorage.getItem('ol_picture_found')])));
  await second.context().close();
}
console.log(JSON.stringify({ problems }));
await browser.close();
process.exit(problems.length ? 1 : 0);
