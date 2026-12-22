// 薇薇安's 「年会红毯」: a wine gown sewn all over with sequins, black satin for belt and long gloves, crystals; and the staff
// card, still on its lanyard. The sequins themselves are the client's (surface class `sequin`): here only the dye, the
// darker sides, seams and beading.
//   node pipeline/outfits/textures/atlas/redcarpet.mjs
import { Atlas, smoothPath } from './paint.mjs';

const a = new Atlas('redcarpet', { seed: 41 });
const W = { base: '#74152a', dark: '#22040b', light: '#a92a43' };
const BLACK = '#131217';

// the front, unrolled: x 305 its middle. A halter: from the point of the V up over each breast, round the back of the neck;
// the back is bare to below the shoulder blades
const half = [[305, 250], [321, 206], [339, 160], [360, 108], [382, 62], [402, 34], [436, 17], [520, 8], [625, 6], [625, 22], [520, 25], [470, 37], [446, 66], [434, 104], [433, 140], [444, 168], [468, 188], [508, 206], [548, 236], [588, 280], [625, 306]];
a.shapes.right = half;

function sequins(g, tone = W) {
  g.fill(tone.base, { weave: 0 });
}
a.region('bodice', [4, 4, 640, 452], { mm: [610, 430] }, (g) => {
  sequins(g);
  const m = (d) => [d, d.map(([x, y]) => [610 - x, y])];
  // her sides go dark, the breasts and the middle of the ribs stay light
  for (const x of [120, 490]) g.path(`M ${x} 150 C ${x + 6} 260 ${x - 4} 340 ${x} 440`, { stroke: W.dark, w: 90, blur: 26, opacity: 0.62 });
  for (const x of [222, 388]) g.path(`M ${x} 176 L ${x} 214`, { stroke: W.light, w: 54, blur: 20, opacity: 0.5 });
  g.path('M 305 280 L 305 420', { stroke: W.light, w: 60, blur: 24, opacity: 0.32 });
  for (const f of m([[330, 262], [368, 268], [410, 258], [446, 232]])) g.path(smoothPath(f), { stroke: W.dark, w: 15, blur: 6, opacity: 0.6 });
  // princess seams from the straps over the breast to the waist, a bone in each
  for (const f of [...m([[402, 60], [396, 130], [384, 205], [368, 262], [352, 330], [350, 430]]), ...m([[470, 196], [452, 260], [430, 330], [432, 430]])]) {
    g.path(smoothPath(f), { stroke: W.dark, w: 5, blur: 1.6, opacity: 0.6 });
    g.path(smoothPath(f.map(([x, y]) => [x + 2.4, y])), { stroke: W.light, w: 1.8, blur: 0.6, opacity: 0.4, h: 16 });
  }
  g.shade('M -5 402 L 615 402', { w: 40, blur: 14, opacity: 0.55 });
});
a.region('skirt', [4, 466, 760, 300], { mm: [900, 340] }, (g) => {
  sequins(g);
  for (const x of [200, 660]) g.path(`M ${x} -5 L ${x + 6} 345`, { stroke: W.dark, w: 120, blur: 34, opacity: 0.5 });
  for (const x of [330, 450, 570]) g.path(`M ${x} 40 L ${x} 300`, { stroke: W.light, w: 50, blur: 20, opacity: 0.3 });
  for (const f of [[[372, -5], [366, 120], [376, 345]], [[528, -5], [534, 120], [524, 345]]]) g.path(smoothPath(f), { stroke: W.dark, w: 5, blur: 1.6, opacity: 0.6 });
  for (const f of [[[300, 44], [450, 74], [600, 44]], [[320, 84], [450, 108], [580, 84]]]) g.fold(f, { w: 14, depth: 0.7, colour: W.dark });
  g.shade('M -5 0 L 905 0', { w: 44, blur: 16, opacity: 0.6 });
  g.path('M -5 330 L 905 330', { stroke: W.dark, w: 44, blur: 14, opacity: 0.6 });
});
// ---- black satin
function satin(g, colour = BLACK) {
  g.fill(colour, { weave: 0.12 });
}
a.region('glove', [652, 4, 368, 452], { mm: [160, 520] }, (g) => {
  // u from the inner side of the arm (0) to its outer side, v from the upper edge down to the fingertips
  satin(g);
  g.path('M 122 -5 L 128 525', { stroke: '#3a3743', w: 40, blur: 14, opacity: 0.55 });
  const rand = g.rand;
  // the satin gathers where the arm bends and at the wrist
  const ruck = (y0, y1, n, depth) => { for (let i = 0; i < n; i += 1) { const y = y0 + ((y1 - y0) * (i + rand() * 0.7)) / n; const s = rand() < 0.5 ? -1 : 1; g.fold([[-6, y], [40 + 20 * rand(), y + s * 5], [100, y - s * 4], [166, y + s * 2]], { w: 7 + 5 * rand(), depth: depth * (0.6 + 0.6 * rand()), colour: '#000000', light: '#8d8798' }); } };
  ruck(20, 90, 5, 0.6);
  ruck(130, 230, 9, 1.0);
  ruck(312, 372, 7, 1.0);
  g.shade('M -5 4 L 165 4', { w: 9, blur: 3, opacity: 0.6 });
  // the three lines sewn on the back of the hand
  for (const x of [112, 126, 140]) g.path(`M ${x} 398 L ${x} 446`, { stroke: '#57525f', w: 1.6, opacity: 0.8, h: 22 });
});
a.region('belt', [4, 776, 700, 56], { mm: [760, 52] }, (g) => {
  satin(g);
  for (const [y0, dy] of [[9, 2], [18, -3], [27, 3], [36, -2], [44, 2]]) g.fold([[-10, y0], [160, y0 + dy], [330, y0 - dy], [520, y0 + dy * 1.4], [770, y0]], { w: 7, depth: 1, colour: '#000000', light: '#a59fb0' });
  g.path('M -5 3 L 765 3', { stroke: '#4a4552', w: 2.4, opacity: 0.7, h: 20 });
  g.path('M -5 49 L 765 49', { stroke: '#4a4552', w: 2.4, opacity: 0.7, h: 20 });
});
a.region('frill', [0, 840, 1024, 60], { mm: [240, 46], pad: 2 }, (g) => {
  g.fill('#5c1022', { weave: 0.1 });
  for (let i = -1; i <= 8; i += 1) {
    g.path(`M ${i * 30 + 22} -4 L ${i * 30 + 22} 50`, { stroke: '#1d0309', w: 9, blur: 3.4, opacity: 0.6 });
    g.path(`M ${i * 30 + 7} 4 L ${i * 30 + 7} 50`, { stroke: '#c4566c', w: 8, blur: 3, opacity: 0.35 });
  }
  g.shade('M -5 0 L 245 0', { w: 14, blur: 5, opacity: 0.6 });
  g.path('M -5 44.6 L 245 44.6', { stroke: '#a33a50', w: 1.6, opacity: 0.7, h: 16 });
});
// ---- the staff card and its lanyard: a company's plain blue, the one thing on her that is not evening wear
a.region('strap', [0, 906, 1024, 28], { mm: [320, 9], pad: 1 }, (g) => {
  g.fill('#25406f', { weave: 0.8 });
  for (let x = 4; x < 320; x += 64) {
    g.text('下班别走', x + 22, 6.5, 5.2, { colour: '#d9e0ec', weight: 700, spacing: 0.6 });
    g.path(`M ${x + 46} 4.5 L ${x + 52} 4.5`, { stroke: '#8fa6cf', w: 0.9 });
  }
  for (const y of [0.7, 8.3]) g.path(`M -4 ${y} L 324 ${y}`, { stroke: '#142646', w: 0.9 });
});
a.region('badge', [772, 466, 160, 240], { mm: [58, 87] }, (g) => {
  g.fill('#e4e2dc', { weave: 0 });
  g.path('M -2 -2 H 60 V 17 H -2 Z', { fill: '#25406f' });
  g.text('员工证', 29, 12.6, 10.5, { colour: '#eef1f6', spacing: 1.5 });
  // a photograph of somebody with a bob
  g.path('M 8 23 H 30 V 51 H 8 Z', { fill: '#b9c6d8' });
  g.path('M 10 51 C 10 43 15 42 19 42 S 28 43 28 51 Z', { fill: '#2b2c33' });
  g.path('M 19 27 C 25 27 26 32 25.4 40 L 12.6 40 C 12 32 13 27 19 27 Z', { fill: '#1b1a1f' });
  g.path('M 19 30 C 23 30 23.4 34 22.6 37 C 21.6 40 16.4 40 15.4 37 C 14.6 34 15 30 19 30 Z', { fill: '#d9b096' });
  g.text('林薇', 43.5, 33, 9.6, { colour: '#1d2733' });
  g.text('人事经理', 43.5, 42, 5.8, { colour: '#4a5361', weight: 500 });
  g.text('No. 0007', 43.5, 49.5, 4.6, { colour: '#7a828d', weight: 500 });
  for (let x = 9; x < 49; x += 1.9) g.path(`M ${x} 59 V 71`, { stroke: '#22262d', w: 0.5 + 0.9 * g.rand(), cap: 'butt' });
  g.text('请全程佩戴', 29, 81, 6, { colour: '#a33434' });
  g.path('M 0.6 0.6 H 57.4 V 86.4 H 0.6 Z', { stroke: '#8f959e', w: 1 });
});
// ---- small parts
a.region('lining', [772, 716, 120, 56], { mm: [60, 28] }, (g) => g.fill('#2a070f', { weave: 0.4 }));
a.region('black', [900, 716, 56, 56], { mm: [20, 20] }, (g) => g.fill('#0f0e12', { weave: 0 }));
a.region('crystal', [712, 776, 90, 56], { mm: [30, 18] }, (g) => {
  // facets by turns: white, sky, a warm one, a dark one
  const tones = ['#ffffff', '#c9d5ee', '#fff6ea', '#9fadcb', '#eef3ff', '#b5c2de', '#ffffff', '#ddd4ea'];
  for (let i = 0; i < 6; i += 1) for (let j = 0; j < 4; j += 1) g.path(`M ${i * 5} ${j * 4.5} h 5 v 4.5 h -5 Z`, { fill: tones[(i * 3 + j * 5) % 8] });
});
a.region('beads', [0, 940, 1024, 18], { mm: [256, 6], pad: 1 }, (g) => {
  g.fill('#3a3442', { weave: 0 });
  for (let i = 0; i < 64; i += 1) {
    const x = i * 4 + 2;
    g.path(`M ${x - 1.6} 3 a 1.6 2.6 0 1 0 3.2 0 a 1.6 2.6 0 1 0 -3.2 0`, { fill: ['#e9eefb', '#c5cfe6', '#ffffff', '#b3a9c8'][i % 4], h: 26 });
    g.path(`M ${x - 0.7} 1.6 a 0.6 0.8 0 1 0 1.2 0 a 0.6 0.8 0 1 0 -1.2 0`, { fill: '#ffffff' });
  }
});
a.region('silver', [810, 776, 60, 56], { mm: [16, 16] }, (g) => {
  g.fill('#9aa0ad', { weave: 0 });
  g.path('M -1 4 L 17 4', { stroke: '#eef2fa', w: 5, blur: 1.6, opacity: 0.9 });
  g.path('M -1 13 L 17 13', { stroke: '#4b505d', w: 5, blur: 1.6, opacity: 0.9 });
});
await a.write({ cavity: 0.9, relief: 1.1 });
