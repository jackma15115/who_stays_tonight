// One trial outfit in the game's seated pose with nothing in the way: table, chair, room and the other players are not
// drawn, and an even light is put in. Beside its mascot, which is only looked at.
// The model is a folder (`trial_...`) or an official outfit (`wang_jie:cos`); the mascot a name in ref_mascots or a picture's path.
//   node pipeline/outfits/seated.mjs <out.jpg> <model> <legs> <mascot|-> [state: rest|play|slam|phone] [views: front,quarter,back,above,...] [WxH]
import { stanceOf } from './stances.mjs';
import sharp from 'sharp';
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from '../../scripts/capture/_worn.mjs';

const [out, model, legs = 'together', mascot = '-', state = 'rest', which = 'front,quarter,back,above', size = '760x1000'] = process.argv.slice(2);
const [W, H] = size.split('x').map(Number);
// offsets from the seat, in the seat's own space (x its left, z ahead of it), look-at height, field of view
const VIEWS = {
  front: { from: [0, 1.2, 2.6], at: [0, 0.78, 0.12], fov: 32 },
  quarter: { from: [1.6, 1.25, 2.05], at: [0, 0.76, 0.12], fov: 32 },
  quarter_r: { from: [-1.6, 1.25, 2.05], at: [0, 0.74, 0.1], fov: 36 },
  side: { from: [2.6, 1.1, 0.2], at: [0, 0.74, 0.1], fov: 36 },
  back: { from: [-0.5, 1.3, -2.6], at: [0, 0.78, 0.0], fov: 32 },
  above: { from: [0.35, 2.2, 1.6], at: [0, 0.72, 0.2], fov: 34 },
  neck: { from: [0.15, 1.42, 0.95], at: [0, 1.18, 0], fov: 26 },
  neck_l: { from: [0.95, 1.36, 0.25], at: [0, 1.18, 0], fov: 26 },
  neck_r: { from: [-0.95, 1.36, 0.25], at: [0, 1.18, 0], fov: 26 },
  chest: { from: [0.35, 1.3, 1.2], at: [0, 0.98, 0], fov: 30 },
  lap: { from: [0.25, 1.35, 1.35], at: [0, 0.62, 0.25], fov: 34 },
  head: { from: [0.25, 1.5, 1.15], at: [0, 1.33, 0], fov: 26 },
  head_l: { from: [0.95, 1.5, 0.75], at: [0, 1.33, 0], fov: 26 },
  lap_in: { from: [-0.12, 1.15, 0.85], at: [0, 0.64, 0.12], fov: 24 },
  lap_low: { from: [-0.05, 0.62, 1.0], at: [0, 0.60, 0.12], fov: 24 },
  lap_top: { from: [0.45, 1.25, 1.15], at: [0.05, 0.6, 0.3], fov: 24 },
  bust: { from: [0, 1.36, 1.55], at: [0, 1.12, 0], fov: 30 },
  lapel_l: { from: [0.32, 1.30, 0.80], at: [0.07, 1.10, 0.08], fov: 17 },
  lapel_q: { from: [0.75, 1.20, 0.55], at: [0.05, 1.10, 0.08], fov: 17 },
  bust_q: { from: [0.95, 1.36, 1.25], at: [0, 1.12, 0], fov: 30 },
  bust_b: { from: [-0.35, 1.4, -1.6], at: [0, 1.12, 0], fov: 30 },
  shoes: { from: [0.35, 0.42, 1.25], at: [0, 0.08, 0.52], fov: 24 },
  shoes_l: { from: [1.1, 0.25, 0.75], at: [0, 0.08, 0.5], fov: 24 },
  shoes_top: { from: [0.05, 0.95, 0.95], at: [0, 0.06, 0.52], fov: 24 },
  feet: { from: [0.55, 0.55, 1.7], at: [0, 0.18, 0.45], fov: 30 },
  shoe_side: { from: [1.5, 0.35, 0.75], at: [0, 0.1, 0.42], fov: 20 },
  calves: { from: [-0.5, 0.55, -1.5], at: [0, 0.28, 0.2], fov: 30 },
  sleeve: { from: [0.55, 1.0, 1.2], at: [0.22, 1.0, 0.03], fov: 15 },
  pit: { from: [0.75, 0.82, 0.9], at: [0.17, 1.0, 0.02], fov: 13 },
  pit_r: { from: [-0.75, 0.82, 0.9], at: [-0.17, 1.0, 0.02], fov: 13 },
  collar: { from: [0.55, 1.35, 0.75], at: [0, 1.17, 0.02], fov: 16 },
  collar_l: { from: [0.95, 1.3, 0.1], at: [0, 1.17, 0.0], fov: 14 },
  hem: { from: [0.3, 0.95, 1.2], at: [0, 0.66, 0.1], fov: 20 },
  bib: { from: [0.12, 1.15, 1.3], at: [0.02, 1.0, 0.1], fov: 14 },
  bib_r: { from: [-0.75, 1.1, 1.0], at: [-0.06, 0.92, 0.08], fov: 16 },
  strap_b: { from: [-0.3, 1.45, -0.9], at: [0, 1.18, 0.0], fov: 18 },
  sleeve_r: { from: [-0.9, 0.85, 1.0], at: [-0.22, 1.0, 0.03], fov: 15 },
  wrist: { from: [0.1, 1.35, 1.0], at: [0.12, 0.8, 0.3], fov: 34 },
};
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (error) => console.log('pageerror', String(error)));
const { ids, outfits } = parseCast(['lao_zhou', 'a_jie', 'tony', 'qiang_ge'].filter((id) => id !== model.split(':')[0]).slice(0, 3).toSpliced(2, 0, model).join(','));
await seatDressed(page, outfits, ids);
await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&nohud&cast=${ids}${model.includes(':') ? '' : `&legs=${legs}`}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 40, null, { timeout: 90000 });
await confirmDressed(page, outfits);
if (model.startsWith('trial_') && legs === 'apart') await page.evaluate((stance) => window.__stage.puppets[2].setStance(stance), stanceOf(model, legs));
const place = await page.evaluate((state) => {
  const s = window.__stage;
  s.pause(true);
  s.advance(3);
  if (state !== 'rest') {
    s.act(2, state);
    s.advance({ play: 0.73, slam: 0.23, phone: 3.6 }[state] ?? 0.5);
  }
  const me = s.puppets[2].character.root;
  let scene = me;
  while (scene.parent) scene = scene.parent;
  const mine = new Set();
  me.traverse((o) => mine.add(o));
  let sun = null;
  let sky = null;
  scene.traverse((o) => {
    if ((o.isMesh || o.isPoints || o.isLine || o.isSprite) && !mine.has(o)) o.visible = false;
    if (o.isLight) {
      if (o.isHemisphereLight || o.isAmbientLight) sky = o;
      if (o.isDirectionalLight || o.isSpotLight || o.isPointLight) sun ??= o;
      o.intensity *= 0.12;
    }
  });
  scene.fog = null;
  s.puppets.forEach((p, k) => { if (k !== 2) p.character.root.visible = false; });
  const V = me.position.constructor;
  const at = me.getWorldPosition(new V());
  const Colour = (sky ?? sun).color.constructor;
  scene.background = new Colour('#8b9096');
  if (sky) { sky.color.set('#ffffff'); sky.groundColor?.set('#8a8690'); sky.intensity = 1.5; }
  scene.environmentIntensity = 4.2;
  const q = me.getWorldQuaternion(new me.quaternion.constructor());
  return { at: at.toArray(), left: new V(1, 0, 0).applyQuaternion(q).toArray(), ahead: new V(0, 0, 1).applyQuaternion(q).toArray(), sky: Boolean(sky) };
}, state);
const names = which.split(',');
const tiles = [];
for (const [k, name] of names.entries()) {
  const v = VIEWS[name];
  const to = ([x, y, z]) => [0, 1, 2].map((i) => (i === 1 ? y : place.at[i] + place.left[i] * x + place.ahead[i] * z));
  await page.evaluate((shot) => window.__stage.shot(shot), { from: to(v.from), at: to(v.at), fov: v.fov, light: 8 });
  await page.waitForTimeout(500);
  tiles.push({ input: await page.screenshot(), left: k * W, top: 0 });
}
await browser.close();
let shift = 0;
if (mascot !== '-') {
  const ref = await sharp(mascot.includes('.') ? mascot : `.tools/dl/ref_mascots/${mascot}_turn.webp`).flatten({ background: '#fff' }).resize({ height: H }).toBuffer();
  shift = Math.min(Math.round(H * 1.5), (await sharp(ref).metadata()).width);
  tiles.forEach((tile) => (tile.left += shift));
  tiles.unshift({ input: await sharp(ref).extract({ left: 0, top: 0, width: shift, height: H }).toBuffer(), left: 0, top: 0 });
}
await sharp({ create: { width: shift + W * names.length, height: H, channels: 3, background: '#16181d' } }).composite(tiles).jpeg({ quality: 92 }).toFile(out);
console.log(out);
