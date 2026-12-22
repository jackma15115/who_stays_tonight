// 王姐's 「母系社会」: a short dress with long sleeves cut from a rust-red jaguar, a dark heavy pelt over the shoulders, a broad hide
// belt with notched tally sticks in it, and the tribe's ledger: a cord with knotted strings, a hide tag on it says so.
//   node pipeline/outfits/textures/atlas/matriarch.mjs
import { Atlas } from './paint.mjs';
import { plain } from './common.mjs';
import { bone, hide, mane, pelt, rosettes, sinew, thong } from './stone.mjs';

const a = new Atlas('matriarch', { seed: 107 });
const CAT = { base: '#985830', dark: '#66341a', light: '#c68e56' };
const DARK = { base: '#3b3b41', dark: '#131318', light: '#8e8e97' };
const marks = (g, cell) => rosettes(g, { cell, size: 0.40, dark: '#140a06', inner: '#64290f' });
const both = (d) => [d, d.map(([x, y]) => [610 - x, y])];

a.shapes.neck = [[-40, 46], [10, 44], [50, 22], [96, 6], [150, 10], [196, 30], [234, 66], [270, 104], [305, 122]];
a.shapes.armhole = [[86, 40], [122, 50], [148, 80], [160, 120], [154, 158], [130, 188], [96, 200], [70, 188], [58, 154], [55, 114], [60, 74], [70, 48]];
a.region('bodice', [4, 4, 640, 452], { mm: [610, 430] }, (g) => {
  pelt(g, { tone: CAT, length: 4.8, step: 2.4, spread: 0.24, patches: 12, pattern: marks(g, 54) });
  for (const x of [116, 494]) g.path(`M ${x} 180 C ${x + 6} 260 ${x - 4} 340 ${x} 440`, { stroke: '#170a05', w: 90, blur: 27, opacity: 0.62 });
  for (const f of both([[392, 262], [384, 310], [380, 372], [384, 440]])) sinew(g, f, { step: 10, long: 9 });
  for (const f of [...both([[352, 440], [346, 396], [330, 356]]), ...both([[420, 440], [430, 398], [452, 366]])]) g.fold(f, { w: 11, depth: 0.7 });
  g.shade('M -5 412 L 615 412', { w: 60, blur: 18, opacity: 0.6 });
});
a.region('sleeve', [652, 4, 368, 452], { mm: [330, 440] }, (g) => {
  pelt(g, { tone: CAT, length: 4.8, step: 2.6, spread: 0.24, patches: 9, pattern: marks(g, 50) });
  for (const x of [10, 320]) g.path(`M ${x} -5 L ${x} 445`, { stroke: '#170a05', w: 70, blur: 24, opacity: 0.55 });
  for (const [x0, y0, x1, y1] of [[80, 196, 200, 214], [120, 226, 260, 236], [70, 250, 190, 262], [110, 150, 230, 166], [90, 330, 230, 344]]) g.fold([[x0, y0], [(x0 + x1) / 2, (y0 + y1) / 2 + 8], [x1, y1]], { w: 9, depth: 0.9 });
});
a.region('skirt', [4, 466, 640, 256], { mm: [900, 340] }, (g) => {
  pelt(g, { tone: CAT, length: 5.2, step: 2.9, spread: 0.24, patches: 12, pattern: marks(g, 56) });
  for (const x of [200, 700]) g.path(`M ${x} -5 L ${x + 6} 345`, { stroke: '#170a05', w: 120, blur: 34, opacity: 0.42 });
  for (const f of [[[372, -5], [366, 120], [376, 345]], [[528, -5], [534, 120], [524, 345]]]) sinew(g, f, { step: 11, long: 9 });
  for (const f of [[[310, 40], [450, 72], [590, 40]], [[330, 84], [450, 108], [570, 84]]]) g.fold(f, { w: 14, depth: 0.7 });
  g.shade('M -5 0 L 905 0', { w: 44, blur: 16, opacity: 0.6 });
});
// ---- the belt: thick hide, its edges sewn over, last season's sums burnt in along it (x half way round, front in the middle)
a.region('belt', [652, 466, 368, 96], { mm: [306, 72] }, (g) => {
  hide(g, { tone: { base: '#54341d', dark: '#24140a', light: '#80553a' }, creases: 18, wear: 5 });
  for (const y of [5, 67]) { g.path(`M -5 ${y} L 311 ${y}`, { stroke: '#2a180c', w: 9, h: 16 }); sinew(g, [[-5, y], [311, y]], { step: 7, long: 9, w: 1.8 }); }
  // counted in 正, five strokes each, the last one not finished
  const strokes = [[0, 0, 22, 0], [11, 0, 11, 24], [11, 11, 20, 11], [3, 11, 3, 24], [-1, 24, 23, 24]];
  [14, 47, 80, 113, 172, 205, 238, 271].forEach((x, k) => strokes.slice(0, k === 7 ? 3 : 5).forEach(([x0, y0, x1, y1]) => g.path(`M ${x + x0} ${24 + y0 + g.rand()} L ${x + x1} ${24 + y1 + g.rand()}`, { stroke: '#120803', w: 3.0, h: -36 })));
});
// ---- small things
a.region('tag', [652, 570, 130, 130], { mm: [52, 52] }, (g) => {
  hide(g, { tone: { base: '#a98a62', dark: '#5a4022', light: '#cdb188' }, creases: 8, wear: 3 });
  g.path('M 3 3 h 46 v 46 h -46 Z', { stroke: '#6d4f2c', w: 3, blur: 1, opacity: 0.8 });
  for (const [t, y] of [['账', 24], ['本', 46]]) g.text(t, 26, y, 22, { colour: '#24120a', weight: 900 });
});
a.region('tally', [790, 570, 110, 130], { mm: [30, 36] }, (g) => {
  bone(g, { base: '#cdbd9a', dark: '#7f6a45', light: '#ece0c2' });
  for (let y = 4; y < 36; y += 4.4) g.path(`M 1 ${y} L ${y % 3 > 1.2 ? 21 : 15} ${y + 0.6}`, { stroke: '#2a180c', w: 1.5, h: -30 });
});
a.region('bone', [908, 570, 112, 70], { mm: [80, 48] }, (g) => bone(g));
a.region('tooth', [908, 646, 112, 70], { mm: [40, 60] }, (g) => { bone(g, { base: '#e8dcc0', dark: '#a08a62', light: '#f4ecd8' }); g.shade('M -5 0 L 45 0', { w: 20, blur: 7, opacity: 0.6, colour: '#7d6040' }); });
a.region('mane', [0, 776, 1024, 74], { mm: [640, 46] }, (g) => mane(g, DARK));
a.region('ruff', [0, 856, 1024, 50], { mm: [640, 32] }, (g) => mane(g, CAT));
thong(a, 'thong', 914, 26);
plain(a, 'red', [4, 950, 110, 60], '#7c2a18', { weave: 0.8, light: 0.2 });
plain(a, 'pale', [122, 950, 110, 60], '#b8a582', { weave: 0.8, light: 0.2 });
plain(a, 'soot', [240, 950, 110, 60], '#3a2a1c', { weave: 0.8, light: 0.2 });
plain(a, 'hide', [358, 950, 110, 60], '#2f1d10', { weave: 0.4 });
await a.write({ cavity: 1.0, relief: 1.1 });
