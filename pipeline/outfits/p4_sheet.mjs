// A pass-4 cosplay beside its mascot (the picture is only looked at, .tools/dl/ref_mascots), and in the game.
//   node pipeline/outfits/p4_sheet.mjs <name, e.g. p4_vivian_cos> [seated] [figure] [bust] [game] [own]
//     figure  captures/outfits/p4/<name>_sheet.jpg   the turn-around, then front, three-quarter, back at 760 x 1000 each
//     seated  captures/outfits/p4/<name>_seated.jpg  the turn-around, then the pose of the game from the front, three-quarter, the
//             back and from above, table, chair and room taken away and even light put in (skirts are shaped for this pose)
//     bust    captures/outfits/p4/<name>_bust.jpg    head to waist from the same three sides
//     game    captures/outfits/p4/<name>_game_{next,across}.png  the player's view, 1920 x 1080, the outfit beside / opposite the player
//     own     captures/outfits/p4/<name>_own.png     the wearer's own view at the far point of a play
// Pages come from STAGE_URL (http://localhost:5175); nothing is started or stopped here.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';

const [name, ...asked] = process.argv.slice(2);
const what = asked.length ? asked : ['seated', 'bust', 'game', 'own'];
const URL_ = process.env.STAGE_URL ?? 'http://localhost:5175';
const MASCOT = { xiao_tang: 'deepseek', wang_jie: 'gpt', vivian: 'gemini', keke: 'claude' };
const who = name.replace(/^p4_/, '').replace(/_(cos|soc|cave)$/, '');
const dir = 'captures/outfits/p4';
const model = `trial_${name}`;
const legs = JSON.parse(fs.readFileSync(`client/public/models/v2/${model}/legs.json`, 'utf8')).legs;

function shots(out, more) {
  execFileSync('node', ['pipeline/hair/tools/shots.mjs', out, '--cast', model, '--lights', 'soft', '--yaws', '0,35,180', ...more], { stdio: ['ignore', 'ignore', 'inherit'] });
}
for (const [kind, more, crop] of [
  ['figure', ['--distance', '3.75', '--size', '760x1000', '--lift', '-0.66'], 1024],
  ['bust', ['--distance', '1.75', '--size', '760x1000', '--lift', '-0.21'], 520],
]) {
  if (!what.includes(kind)) continue;
  const out = path.join(dir, `${name}_${kind === 'figure' ? 'sheet' : kind}.jpg`);
  const tmp = path.join(dir, 'look', `${name}_${kind}.jpg`);
  shots(tmp, more);
  const turn = await sharp(`.tools/dl/ref_mascots/${MASCOT[who]}_turn.webp`).flatten({ background: '#fff' }).toBuffer();
  const size = await sharp(turn).metadata();
  const cut = await sharp(turn).extract({ left: 0, top: 0, width: size.width, height: Math.min(size.height, crop) }).resize({ height: 1000 }).toBuffer();
  const width = Math.min(1520, (await sharp(cut).metadata()).width);
  const ref = await sharp(cut).extract({ left: 0, top: 0, width, height: 1000 }).toBuffer();
  await sharp({ create: { width: width + 2280, height: 1000, channels: 3, background: '#16181d' } })
    .composite([{ input: ref, left: 0, top: 0 }, { input: tmp, left: width, top: 0 }]).jpeg({ quality: 92 }).toFile(out);
  console.log(out);
}
if (what.includes('seated')) {
  const out = path.join(dir, `${name}_seated.jpg`);
  execFileSync('node', ['pipeline/outfits/seated.mjs', out, model, legs, MASCOT[who]], { stdio: 'inherit' });
}
if (what.includes('game') || what.includes('own')) {
  const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', (error) => console.log('pageerror', String(error)));
  const others = ['lao_zhou', 'a_jie', 'tony', 'qiang_ge'];
  const seats = { next: [others[0], model, others[1], others[2]], across: [others[0], others[1], model, others[2]] };
  async function open(cast, nohud) {
    await page.goto(`${URL_}/?stage${nohud ? '&nohud' : ''}&cast=${cast.join(',')}&legs=${legs}`);
    await page.waitForFunction(() => window.__stage && window.__stage.frames() > 60, null, { timeout: 90000 });
    await page.waitForTimeout(2500);
  }
  if (what.includes('game')) for (const [seat, cast] of Object.entries(seats)) {
    await open(cast, false);
    const out = path.join(dir, `${name}_game_${seat}.png`);
    await page.screenshot({ path: out });
    console.log(out);
  }
  if (what.includes('own')) {
    await open([model, 'lao_zhou', 'a_jie', 'tony'], true);
    await page.evaluate(() => { const s = window.__stage; s.pause(true); s.advance(3); s.act(0, 'play'); s.advance(0.73); s.shot(null); });
    await page.waitForTimeout(900);
    const out = path.join(dir, `${name}_own.png`);
    await page.screenshot({ path: out });
    console.log(out);
  }
  await browser.close();
}
