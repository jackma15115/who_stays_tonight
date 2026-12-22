// 薇薇安's 「原始人事部」: a short dress cut from a leopard's pelt, cream fur along the neckline and the hem, a plaited thong
// round the waist, and the staff card of the cave: a slab of bone with her likeness scratched into it.
//   node pipeline/outfits/textures/atlas/hr.mjs
import { Atlas } from './paint.mjs';
import { plain } from './common.mjs';
import { bone, mane, pelt, rosettes, sinew, thong } from './stone.mjs';

const a = new Atlas('hr', { seed: 83 });
const CAT = { base: '#8c6838', dark: '#674722', light: '#bb9660' };
const CREAM = { base: '#b3a084', dark: '#66553d', light: '#e2d5ba' };
const both = (d) => [d, d.map(([x, y]) => [610 - x, y])];

// whole front and back, x 305 the middle: two broad straps, a deep V between them
a.shapes.neck = [[-40, 92], [6, 90], [34, 58], [58, 26], [86, 10], [138, 14], [184, 36], [226, 82], [264, 134], [305, 172]];
a.shapes.armhole = [[86, 44], [122, 54], [148, 82], [162, 120], [156, 160], [130, 192], [96, 206], [70, 194], [58, 158], [55, 116], [60, 76], [70, 52]];
a.region('bodice', [4, 4, 640, 452], { mm: [610, 430] }, (g) => {
  pelt(g, { tone: CAT, length: 4.6, step: 2.3, spread: 0.24, patches: 12, pattern: rosettes(g, { cell: 41, size: 0.37, inner: '#6b4419' }) });
  for (const x of [116, 494]) g.path(`M ${x} 180 C ${x + 6} 260 ${x - 4} 340 ${x} 440`, { stroke: '#1b0e05', w: 90, blur: 27, opacity: 0.62 });
  for (const x of [224, 386]) g.path(`M ${x} 178 L ${x} 220`, { stroke: '#e0b878', w: 52, blur: 21, opacity: 0.20 });
  g.path('M 305 210 L 305 300', { stroke: '#1b0e05', w: 30, blur: 13, opacity: 0.30 });
  // darts under the breasts, sewn with sinew
  for (const f of both([[388, 262], [380, 310], [378, 372], [382, 440]])) sinew(g, f, { step: 10, long: 9 });
  for (const f of [...both([[352, 440], [346, 396], [330, 356]]), ...both([[420, 440], [430, 398], [452, 366]])]) g.fold(f, { w: 11, depth: 0.7 });
  g.shade('M -5 402 L 615 402', { w: 42, blur: 14, opacity: 0.55 });
});
a.region('skirt', [4, 466, 760, 300], { mm: [900, 340] }, (g) => {
  pelt(g, { tone: CAT, length: 4.8, step: 2.5, spread: 0.24, patches: 12, pattern: rosettes(g, { cell: 42, size: 0.37, inner: '#6b4419' }) });
  for (const x of [200, 700]) g.path(`M ${x} -5 L ${x + 6} 345`, { stroke: '#1b0e05', w: 120, blur: 34, opacity: 0.42 });
  for (const f of [[[372, -5], [366, 120], [376, 345]], [[528, -5], [534, 120], [524, 345]]]) sinew(g, f, { step: 11, long: 9 });
  for (const f of [[[310, 40], [450, 72], [590, 40]], [[330, 84], [450, 108], [570, 84]]]) g.fold(f, { w: 14, depth: 0.7 });
  g.shade('M -5 0 L 905 0', { w: 44, blur: 16, opacity: 0.6 });
});
a.region('mane', [0, 776, 1024, 74], { mm: [640, 46] }, (g) => mane(g, CREAM));
a.region('ruff', [0, 856, 1024, 50], { mm: [640, 32] }, (g) => mane(g, CAT));
thong(a, 'thong', 914, 26);
// ---- the card: bone, everything on it scratched in and rubbed with soot; the clan's red hand for a stamp
a.region('card', [652, 4, 220, 330], { mm: [64, 96] }, (g) => {
  bone(g, { base: '#d9ccb0', dark: '#8d7751', light: '#f0e7d0' });
  const soot = (d, w = 1.5) => { g.path(d, { stroke: '#2a1a0d', w, h: -34 }); g.path(d, { stroke: '#120a05', w: w * 0.5, opacity: 0.8 }); };
  g.text('人事部', 32, 25, 14.5, { colour: '#24150a', weight: 900, spacing: 1.2 });
  soot('M 8 31 q 24 -1.6 48 0.6', 1.1);
  // her likeness: a round face, a bob that has been combed
  soot('M 24 49 C 23 38 41 38 40.5 49 C 40.5 59 25 59 24 49 Z', 1.3);
  g.path('M 21 58 C 18 38 28 34.5 33 35.5 C 45 34 47 46 43.5 58 L 40.5 57 C 42 49 41 45 38 42.6 C 33 44 28 43 25.6 46 C 24 50 24 54 24.6 57 Z', { fill: '#24150a', h: -26 });
  soot('M 28.6 49 l 2 0 M 34.6 49 l 2 0 M 30 54 q 2.6 1.4 5 -0.2', 1.2);
  // "years of service", in notches; the fifth across
  for (const [x0, k] of [[9, 5], [27, 5], [45, 3]]) { for (let i = 0; i < Math.min(4, k); i += 1) soot(`M ${x0 + i * 3} 71 l 0.6 9`, 1.3); if (k > 4) soot(`M ${x0 - 2} 79.5 l 13.5 -7.5`, 1.3); }
  g.path('M 11 88.5 h 42', { stroke: '#7c2415', w: 3.6, opacity: 0.85 });
  g.path('M 14 86 h 30', { stroke: '#a4442a', w: 1, opacity: 0.6 });
});
a.region('bone', [652, 342, 180, 110], { mm: [80, 48] }, (g) => bone(g));
a.region('tooth', [880, 4, 140, 110], { mm: [40, 60] }, (g) => { bone(g, { base: '#e8dcc0', dark: '#a08a62', light: '#f4ecd8' }); g.shade('M -5 0 L 45 0', { w: 20, blur: 7, opacity: 0.6, colour: '#7d6040' }); });
plain(a, 'hide', [840, 342, 90, 90], '#2f1d10', { weave: 0.4 });
await a.write({ cavity: 1.0, relief: 1.1 });
