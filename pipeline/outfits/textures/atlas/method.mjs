// 托尼 in the stone age, 「原始方法论」: a dark pelt cut like a jacket, a pale fur lapel, sinew-stitched darts, bone and flint.
//   node pipeline/outfits/textures/atlas/method.mjs
import { Atlas } from './paint.mjs';
import { HIDE, PELT, bone, flint, hide, mane, pelt, sinew, thong } from './stone.mjs';
import { plain } from './common.mjs';

const a = new Atlas('method', { seed: 61 });

// ---- the jacket as worn, unrolled: x 305 is the front's middle, his right arm at 85, his left at 525, the back at 0 and 610
a.shapes.outline = [[-20, 128], [22, 96], [36, 40], [40, 12], [196, 12], [214, 40], [262, 104], [334, 168], [410, 206], [470, 218], [540, 210], [590, 170], [630, 122]];
a.shapes.armhole = [[164, 40], [152, 34], [76, 34], [64, 46], [58, 110], [66, 170], [86, 206], [116, 208], [146, 184], [162, 136], [168, 84]];
a.region('jacket', [4, 4, 620, 440], { mm: [610, 433] }, (g) => {
  pelt(g, { stripe: 4, patches: 14 });
  // two darts and the side seams, as a tailor cuts them
  sinew(g, [[214, 262], [206, 320], [204, 380], [210, 440]]);
  sinew(g, [[398, 268], [404, 320], [406, 380], [400, 440]]);
  sinew(g, [[84, 214], [92, 300], [88, 440]]);
  sinew(g, [[526, 222], [518, 300], [524, 440]]);
  // where the front closes: the right side lies over the left, from the lapel's foot to the belt
  g.shade('M 352 232 C 342 290 326 340 318 440', { w: 26, blur: 9, opacity: 0.6 });
  g.path('M 344 226 C 334 290 318 340 310 440', { stroke: '#0f0805', w: 3, opacity: 0.85, h: -40 });
  g.path('M 339 226 C 329 290 313 340 305 440', { stroke: PELT.light, w: 3.4, blur: 1.2, opacity: 0.5, h: 18 });
  // the cloth pulls at the belt
  for (const f of [[[250, 440], [244, 390], [252, 350]], [[360, 440], [366, 396], [358, 356]], [[140, 440], [148, 392], [140, 360]], [[470, 440], [462, 390], [470, 352]]]) g.fold(f, { w: 11, depth: 0.7 });
  g.shade('M -5 436 L 620 436', { w: 40, blur: 14, opacity: 0.55 });
  g.shade('M 60 40 C 54 120 70 214 110 214 S 170 140 168 60', { w: 24, blur: 9, opacity: 0.45 });
  // the breast pocket: a welt of hide, sewn on
  g.shade('M 170 254 L 238 242', { w: 24, blur: 6, opacity: 0.6 });
  g.path('M 170 242 L 236 231 L 239 248 L 173 259 Z', { fill: HIDE.base, stroke: HIDE.dark, w: 1.4, h: 24, weave: 0.3 });
  g.path('M 174 254 L 236 243.5', { stroke: '#c4ab80', w: 1.4, dash: '4 3', cap: 'butt', h: 30 });
});
// ---- its skirts below the belt, half of them: x from the front's middle round to the back's
a.region('tails', [4, 452, 500, 196], { mm: [640, 250] }, (g) => {
  pelt(g, { stripe: 640, patches: 10 });
  sinew(g, [[214, -5], [222, 90], [232, 255]]);
  for (const f of [[[60, -5], [70, 80], [56, 200]], [[330, -5], [322, 90], [336, 220]], [[470, -5], [480, 100], [466, 230]]]) g.fold(f, { w: 16, depth: 0.7 });
  g.shade('M -5 0 L 645 0', { w: 60, blur: 20, opacity: 0.6 });
});
a.region('mane', [0, 660, 1024, 74], { mm: [640, 46] }, (g) => mane(g, { base: '#a89070', dark: '#5a4631', light: '#e0cca8' }));
a.region('ruff', [0, 742, 1024, 60], { mm: [640, 38] }, (g) => mane(g, PELT));
thong(a, 'thong', 810, 26);
// ---- the belt: thick hide with a stitched edge, a row of small marks burnt in, one for every hour billed
a.region('belt', [512, 452, 508, 72], { mm: [420, 60] }, (g) => {
  hide(g, { tone: { base: '#4a2f1b', dark: '#241409', light: '#75502f' }, creases: 40 });
  for (const y of [7, 53]) {
    g.path(`M -5 ${y} L 425 ${y}`, { stroke: '#000000', w: 3, blur: 1, opacity: 0.4 });
    g.path(`M -5 ${y} L 425 ${y}`, { stroke: '#c4ab80', w: 1.6, dash: '6 4', cap: 'butt', h: 18 });
  }
  for (let x = 30; x < 420; x += 11) {
    const fifth = Math.round((x - 30) / 11) % 6 === 5;
    if (fifth) g.path(`M ${x - 58} 42 L ${x - 6} 18`, { stroke: '#160b05', w: 2.4, h: -30 });
    else g.path(`M ${x} 18 L ${x + (g.rand() - 0.5) * 2} 42`, { stroke: '#160b05', w: 2.4, h: -30 });
  }
  g.shade('M -5 0 L 425 0', { w: 12, blur: 4, opacity: 0.5 });
  g.shade('M -5 60 L 425 60', { w: 14, blur: 4, opacity: 0.6 });
});
// ---- small parts
const SPOTTED = { base: '#a5793f', dark: '#2a180c', light: '#d3a766' };
a.region('square', [632, 4, 160, 150], { mm: [90, 84] }, (g) => pelt(g, { tone: SPOTTED, length: 7, step: 2.6, spots: Array.from({ length: 15 }, (_, i) => [8 + (i % 5) * 19 + (i % 2) * 5, 9 + Math.floor(i / 5) * 28 + (i % 3) * 5, 6.5 + (i % 3)]) }));
a.region('hide', [800, 4, 220, 180], { mm: [200, 160] }, (g) => hide(g, { tone: { base: '#4b3826', dark: '#281b10', light: '#6c5237' } }));
a.region('bone', [632, 192, 200, 120], { mm: [80, 48] }, (g) => bone(g));
a.region('tooth', [840, 192, 180, 120], { mm: [40, 60] }, (g) => {
  bone(g, { base: '#e8dcc0', dark: '#a08a62', light: '#f4ecd8' });
  g.shade('M -5 0 L 45 0', { w: 20, blur: 7, opacity: 0.6, colour: '#7d6040' });
});
a.region('flint', [632, 320, 180, 124], { mm: [60, 42] }, (g) => flint(g));
// the dial of his wrist stone: a flat grey disc, twelve scratches, a notch for "now"
a.region('dial', [820, 320, 124, 124], { mm: [44, 44] }, (g) => {
  flint(g, { base: '#8a857b', dark: '#5b5750', light: '#b5afa2', chips: 14 });
  for (let i = 0; i < 12; i += 1) {
    const t = (i * Math.PI) / 6;
    const r = i % 3 ? 16.5 : 14.5;
    g.path(`M ${22 + Math.cos(t) * r} ${22 + Math.sin(t) * r} L ${22 + Math.cos(t) * 19.5} ${22 + Math.sin(t) * 19.5}`, { stroke: '#1b1612', w: i % 3 ? 1.1 : 1.8, h: -30 });
  }
  g.path('M 22 22 L 22 9', { stroke: '#7a1f18', w: 2.2, h: -14 });
  g.path('M 22 22 L 30 27', { stroke: '#1b1612', w: 2, h: -20 });
});
plain(a, 'red', [952, 320, 68, 56], '#7d1a16', { weave: 0, light: 0.25 });
plain(a, 'dark', [952, 384, 68, 60], '#1b110a', { weave: 0 });
export default a;
if (process.argv[1]?.endsWith("method.mjs")) await a.write({ cavity: 1.05, relief: 1.1 });
