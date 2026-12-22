// 阿杰's 「二十件灰T」: the ribbed collar and hems of a heather-grey tee, a headset of nobody's make (dark glass, dull
// aluminium, a knitted band), a thin gold chain.
//   node pipeline/outfits/textures/atlas/tee.mjs
import { plain } from './common.mjs';
import { Atlas } from './paint.mjs';
import { trainers } from './rich.mjs';

const a = new Atlas('tee', { seed: 41 });
const GREY = { base: '#74777c', dark: '#44464b', light: '#9ea1a6' };

function heather(g, tone, flecks) {
  g.fill(tone.base, { weave: 1 });
  for (let i = 0; i < flecks; i += 1) {
    const [x, y] = [g.rand() * g.W, g.rand() * g.H];
    g.path(`M ${x} ${y} l ${1.5 + 3 * g.rand()} ${(g.rand() - 0.5) * 0.7}`, { stroke: i % 2 ? tone.dark : tone.light, w: 0.4, opacity: 0.5 });
  }
}
/** a rib knit: ridges side by side, the valleys between them in shade */
function rib(g, tone, step, { edge = true } = {}) {
  g.fill(tone.base, { weave: 0.4 });
  for (let x = 0; x < g.W + step; x += step) {
    g.path(`M ${x} -5 L ${x} ${g.H + 5}`, { stroke: tone.dark, w: step * 0.42, blur: step * 0.1, opacity: 0.85, h: -26 });
    g.path(`M ${x + step * 0.5} -5 L ${x + step * 0.5} ${g.H + 5}`, { stroke: tone.light, w: step * 0.28, blur: step * 0.08, opacity: 0.55, h: 18 });
  }
  if (edge) for (const y of [0, g.H]) g.shade(`M -5 ${y} L ${g.W + 5} ${y}`, { w: 5, blur: 1.6, opacity: 0.7 });
}
a.region('rib', [0, 4, 1024, 62], { mm: [380, 23] }, (g) => rib(g, GREY, 5.2));
// the hem of a sleeve: turned up once, two rows of stitches
a.region('hem', [0, 74, 1024, 62], { mm: [380, 23] }, (g) => {
  heather(g, GREY, 900);
  g.shade('M -5 0 L 385 0', { w: 5, blur: 2, opacity: 0.35 });
  for (const y of [3.4, 6.4]) g.path(`M -5 ${y} L 385 ${y}`, { stroke: '#a9acb1', w: 0.8, dash: '2.6 1.2', cap: 'butt', h: 14 });
  for (const y of [2.6, 7.2]) g.path(`M -5 ${y} L 385 ${y}`, { stroke: '#2b2d31', w: 0.7, opacity: 0.7, h: -14 });
  g.path('M -5 21.5 L 385 21.5', { stroke: '#8c8f94', w: 3, h: 22 });
});
// ---- the headset. The glass: nearly black, blue in the depth, the lamp's long reflection near its upper edge
a.region('glass', [4, 150, 700, 330], { mm: [180, 85] }, (g) => {
  g.fill('#0a0b0f', { weave: 0 });
  g.path('M 90 60 m -70 0 a 70 26 0 1 0 140 0 a 70 26 0 1 0 -140 0', { fill: '#1c2331', blur: 14, opacity: 0.7 });
  g.path('M 18 34 C 50 14 130 14 162 34', { stroke: '#8f9aab', w: 5.5, blur: 2.4, opacity: 0.75 });
  g.path('M 26 31 C 56 16 104 14 128 18', { stroke: '#eef4ff', w: 1.8, blur: 0.8, opacity: 0.8 });
  g.path('M 140 66 C 150 60 158 52 163 44', { stroke: '#5f7598', w: 3, blur: 1.5, opacity: 0.6 });
  for (const x of [34, 146]) { // two small cameras behind the glass
    g.path(`M ${x - 3.4} 66 a 3.4 3.4 0 1 0 6.8 0 a 3.4 3.4 0 1 0 -6.8 0`, { fill: '#04050a', stroke: '#33415c', w: 1 });
    g.path(`M ${x - 1.6} 64.6 a 0.9 0.9 0 1 0 1.8 0 a 0.9 0.9 0 1 0 -1.8 0`, { fill: '#a9bbdb' });
  }
});
a.region('shell', [712, 150, 308, 160], { mm: [90, 47] }, (g) => {
  g.fill('#a6a8ac', { weave: 0 });
  g.path('M -5 9 L 95 9', { stroke: '#dfe1e5', w: 12, blur: 4.5, opacity: 0.7 });
  g.path('M -5 40 L 95 40', { stroke: '#55585e', w: 15, blur: 5, opacity: 0.6 });
  g.path('M -5 24 L 95 24', { stroke: '#4a4c52', w: 0.9, opacity: 0.7, h: -20 });
});
a.region('band', [0, 490, 1024, 130], { mm: [300, 38] }, (g) => {
  const tone = { base: '#8f9196', dark: '#4c4e54', light: '#bcbec3' };
  g.fill(tone.base, { weave: 0.3 });
  for (let x = 0; x < 304; x += 4) {
    g.path(`M ${x} -5 L ${x} 43`, { stroke: tone.dark, w: 1.5, blur: 0.4, opacity: 0.85, h: -28 });
    for (let y = -2; y < 42; y += 3.4) g.path(`M ${x + 0.8} ${y} L ${x + 2} ${y + 1.8} L ${x + 3.2} ${y}`, { stroke: tone.light, w: 0.8, opacity: 0.6, h: 14 });
  }
  for (const y of [1.6, 36.4]) g.path(`M -5 ${y} L 305 ${y}`, { stroke: '#5f6167', w: 3, h: 20 });
  g.shade('M -5 38 L 305 38', { w: 9, blur: 3, opacity: 0.5 });
});
a.region('foam', [712, 320, 200, 100], { mm: [60, 30] }, (g) => heather(g, { base: '#4b4d53', dark: '#2a2b30', light: '#6c6f76' }, 220));
a.region('chain', [0, 630, 1024, 26], { mm: [240, 6], pad: 1 }, (g) => {
  g.fill('#6b4c1c', { weave: 0, h: -20 });
  for (let x = 0; x < 240; x += 4) {
    g.path(`M ${x + 0.4} 3 L ${x + 3.6} 3`, { stroke: '#cda552', w: 3.8, h: 18 });
    g.path(`M ${x + 0.9} 1.7 L ${x + 3} 1.7`, { stroke: '#fbe9b4', w: 1.1, opacity: 0.9 });
    g.path(`M ${x} -1 L ${x} 7`, { stroke: '#4a3310', w: 0.8 });
  }
});
plain(a, 'dark', [920, 320, 100, 60], '#17181b', { weave: 0.4 });
trainers(a, 'trainer', [4, 690, 300, 314]); // white trainers of nobody's make
await a.write({ cavity: 0.9, relief: 1.1 });
