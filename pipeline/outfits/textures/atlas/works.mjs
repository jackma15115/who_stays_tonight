// 强哥 in the stone age, 「山洞物业」: overalls and apron of tanned hide sewn with sinew, a chalk note on the pocket (a leak, and
// the man who mends it), half a coconut for a helmet, a glowing stone for a lamp, vine for cable, flint, bone and wood for tools.
//   node pipeline/outfits/textures/atlas/works.mjs
import { fur, plain } from './common.mjs';
import { Atlas, mix } from './paint.mjs';
import { PELT, bone, flint, hide, mane, sinew, thong } from './stone.mjs';

const a = new Atlas('works', { seed: 73 });
const TAN = { base: '#6c4a2d', dark: '#36210f', light: '#957049' };
const PATCH = { base: '#553621', dark: '#2a180d', light: '#7a5534' };
const CHALK = '#d8cdb8';

/** a piece of another hide sewn on: its shadow, itself, big uneven stitches round it */
function patch(g, points, tone, { step = 9 } = {}) {
  const d = `M ${points.map((p) => p.join(' ')).join(' L ')} Z`;
  g.path(d, { stroke: '#000000', w: 9, blur: 3, opacity: 0.55 });
  g.path(d, { fill: tone.base, stroke: tone.dark, w: 1.6, h: 22, weave: 0.3 });
  const [cx, cy] = [0, 1].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
  g.path(`M ${cx - 14} ${cy - 8} q 12 -9 26 2 q -6 14 -20 12 Z`, { fill: tone.light, blur: 6, opacity: 0.45 });
  sinew(g, [...points, points[0]].map(([x, y]) => [cx + (x - cx) * 0.93, cy + (y - cy) * 0.93]), { step, long: 9 });
}
const chalk = (g, d, w = 2.6) => {
  g.path(d, { stroke: CHALK, w, opacity: 0.8, h: 8 });
  g.path(d, { stroke: CHALK, w: w * 1.7, opacity: 0.2, blur: 0.8 });
};

// ---- the overalls' upper part, unrolled: x 305 is the front's middle, his right to the left. Half the outline; the other is its mirror
a.shapes.half = [[0, 140], [58, 136], [88, 130], [98, 156], [114, 206], [150, 240], [196, 248], [232, 232], [254, 192], [268, 146], [290, 138], [330, 138]];
a.region('vest', [4, 4, 620, 440], { mm: [610, 433] }, (g) => {
  hide(g, { tone: TAN, creases: 110, wear: 34 });
  for (const [x, y, w] of [[150, 300, 60], [470, 210, 50], [305, 380, 90], [30, 280, 60], [585, 250, 50]]) g.path(`M ${x - w} ${y} q ${w * 0.6} ${-w * 0.7} ${w} ${-w * 0.1} t ${w} ${w * 0.2} q ${-w * 0.7} ${w * 0.6} ${-w} ${w * 0.35} Z`, { fill: x % 4 ? '#93612f' : '#4a2b12', blur: 16, opacity: 0.55 });
  g.shade('M 215 134 C 240 142 370 142 395 134', { w: 16, blur: 6, opacity: 0.4 });
  sinew(g, [[196, 262], [190, 330], [194, 440]], { step: 11, long: 10 });
  sinew(g, [[414, 262], [420, 330], [416, 440]], { step: 11, long: 10 });
  sinew(g, [[86, 262], [92, 440]], { step: 11, long: 10 });
  sinew(g, [[524, 262], [518, 440]], { step: 11, long: 10 });
  for (const f of [[[230, 440], [224, 392], [236, 352]], [[388, 440], [394, 398], [380, 356]], [[140, 440], [150, 384], [138, 340]], [[470, 440], [460, 384], [474, 340]], [[262, 178], [284, 190], [300, 186]]]) g.fold(f, { w: 13, depth: 0.85, colour: '#1c0f06' });
  g.shade('M -5 438 L 620 438', { w: 44, blur: 15, opacity: 0.55 });
  patch(g, [[418, 270], [470, 262], [478, 318], [430, 326]], PATCH);
  // the pocket on the bib, with the note in chalk: water coming down, a drop, a hand-shaped spanner
  const p = [[254, 214], [356, 214], [350, 300], [304, 312], [260, 300]];
  g.path(`M ${p.map((q) => q.join(' ')).join(' L ')} Z`, { stroke: '#000000', w: 12, blur: 4, opacity: 0.6 });
  g.path(`M ${p.map((q) => q.join(' ')).join(' L ')} Z`, { fill: '#6b4422', stroke: TAN.dark, w: 2, h: 26, weave: 0.3 });
  g.path('M 254 216 L 356 216', { stroke: '#160b04', w: 4, h: -40 });
  g.path('M 254 220.5 L 356 220.5', { stroke: TAN.light, w: 3, h: 34 });
  sinew(g, [[258, 224], [264, 297], [304, 308], [346, 297], [352, 224]], { step: 8, long: 7 });
  chalk(g, 'M 274 236 q 7 -5 14 0 t 14 0 t 14 0 t 14 0');
  chalk(g, 'M 280 246 L 278 254 M 294 245 L 293 256');
  chalk(g, 'M 312 246 C 304 260 303 268 312 269 C 321 268 320 260 312 246');
  chalk(g, 'M 276 292 L 294 272 M 294 272 q -2 -9 6 -11 M 294 272 q 9 1 10 -7');
});
// ---- the apron on the lap: x across it, y from the belt down; its hem is cut ragged by the recipe
a.region('apron', [4, 452, 420, 300], { mm: [420, 300] }, (g) => {
  hide(g, { tone: { base: '#694120', dark: '#331c0b', light: '#946435' }, creases: 70, wear: 14 });
  for (const f of [[[90, -5], [96, 90], [80, 220]], [[210, 20], [206, 130], [214, 300]], [[330, -5], [322, 90], [340, 220]]]) g.fold(f, { w: 18, depth: 0.8, colour: '#1c0f06' });
  patch(g, [[250, 128], [330, 120], [338, 196], [262, 204]], PATCH, { step: 11 });
  // what the job leaves on it: water stains, soot, clay
  for (const [x, y, r] of [[120, 190, 42], [170, 90, 26], [380, 250, 34]]) {
    g.path(`M ${x - r} ${y} q ${r * 0.3} ${-r} ${r} ${-r * 0.8} t ${r} ${r * 0.8} q ${-r * 0.2} ${r * 0.9} ${-r} ${r * 0.8} t ${-r} ${-r * 0.8} Z`, { fill: '#2a190c', opacity: 0.35, blur: 3 });
    g.path(`M ${x - r} ${y} q ${r * 0.3} ${-r} ${r} ${-r * 0.8} t ${r} ${r * 0.8} q ${-r * 0.2} ${r * 0.9} ${-r} ${r * 0.8} t ${-r} ${-r * 0.8} Z`, { stroke: '#22130a', w: 2, opacity: 0.4, blur: 1 });
  }
  sinew(g, [[8, -5], [8, 305]], { step: 13, long: 11 });
  sinew(g, [[412, -5], [412, 305]], { step: 13, long: 11 });
  g.shade('M -5 0 L 425 0', { w: 50, blur: 18, opacity: 0.55 });
  g.shade('M -5 300 L 425 300', { w: 30, blur: 12, opacity: 0.45 });
});
// ---- half a coconut: x round it, y from the crown (0) to the broken rim
a.region('coconut', [432, 452, 588, 180], { mm: [600, 170] }, (g) => {
  g.fill('#3a2414', { weave: 0 });
  fur(g, { base: '#4a2f1b', dark: '#1c1009', light: '#7d5733', step: 4.2, length: 34, dir: [0.04, 1], spread: 0.1, batch: true });
  for (let i = 0; i < 26; i += 1) g.path(`M ${g.rand() * 600} -5 q ${(g.rand() - 0.5) * 20} 90 ${(g.rand() - 0.5) * 14} 180`, { stroke: i % 2 ? '#8a623b' : '#150b05', w: 2.2, blur: 0.8, opacity: 0.4, h: i % 2 ? 16 : -20 });
  // a crack that was sewn up again
  sinew(g, [[372, 40], [382, 84], [368, 122], [384, 175]], { step: 12, long: 12 });
  g.path('M -5 163 L 605 163', { stroke: '#8f6b45', w: 10, blur: 2, opacity: 0.55 });
  g.shade('M -5 0 L 605 0', { w: 24, blur: 9, opacity: 0.35 });
});
a.region('ruff', [0, 760, 1024, 56], { mm: [640, 38] }, (g) => mane(g, { base: '#6a4a2c', dark: '#2a190c', light: '#a27c4e' }));
thong(a, 'thong', 824, 26, { base: '#5a3a20', dark: '#2a180c', light: '#8c6238' });
// vine as wide as the picture (it repeats): two stems laid round each other, bark, a joint here and there
a.region('vine', [0, 858, 1024, 30], { mm: [512, 15] }, (g) => {
  g.fill('#1d2010', { weave: 0 });
  for (let x = -32; x < 530; x += 16) {
    const d = `M ${x} 14 C ${x + 5} 13 ${x + 11} 2 ${x + 16} 1`;
    const e = `M ${x + 8} 15 C ${x + 13} 13 ${x + 19} 2 ${x + 24} 0`;
    for (const [line, tone] of [[d, '#5d6231'], [e, '#6f5a30']]) {
      g.path(line, { stroke: '#0e1007', w: 7.4, opacity: 0.6 });
      g.path(line, { stroke: tone, w: 5.6, h: 24 });
      g.path(line, { stroke: mix(tone, '#c9c78e', 0.45), w: 1.4, opacity: 0.55, h: 32 });
    }
  }
  for (let x = 20; x < 512; x += 61) g.path(`M ${x} 2 q 5 6 2 12`, { stroke: '#2a2814', w: 2.6, opacity: 0.8, h: -10 });
});
a.region('belt', [432, 640, 588, 72], { mm: [480, 60] }, (g) => {
  hide(g, { tone: { base: '#452a17', dark: '#211208', light: '#6d4829' }, creases: 46 });
  for (const y of [7, 53]) sinew(g, [[-5, y], [485, y]], { step: 12, long: 7, w: 1.6 });
  for (let x = 40; x < 480; x += 80) {
    g.path(`M ${x} 8 L ${x + 2} 52`, { stroke: '#000000', w: 20, blur: 3, opacity: 0.45 });
    g.path(`M ${x} 6 L ${x + 2} 54`, { stroke: '#6b4526', w: 15, h: 26, cap: 'butt' });
    g.path(`M ${x - 5} 6 L ${x - 3} 54 M ${x + 5} 6 L ${x + 7} 54`, { stroke: '#c4ab80', w: 1, dash: '3 3', cap: 'butt', opacity: 0.8 });
  }
  g.shade('M -5 0 L 485 0', { w: 11, blur: 4, opacity: 0.5 });
  g.shade('M -5 60 L 485 60', { w: 14, blur: 5, opacity: 0.6 });
});
// ---- small parts
a.region('strap', [432, 720, 588, 36], { mm: [480, 42] }, (g) => {
  hide(g, { tone: { base: '#5b3a1e', dark: '#2a180b', light: '#8a5f34' }, creases: 24 });
  for (const y of [6, 36]) g.path(`M -5 ${y} L 485 ${y}`, { stroke: '#c4ab80', w: 1.8, dash: '7 5', cap: 'butt', h: 20 });
});
a.region('hide', [632, 4, 388, 160], { mm: [320, 130] }, (g) => hide(g, { tone: { base: '#4d3319', dark: '#27170a', light: '#74522d' }, creases: 50, wear: 10 }));
a.region('wood', [632, 172, 188, 130], { mm: [90, 62] }, (g) => {
  g.fill('#5c3d22', { weave: 0 });
  for (let x = -4; x < 96; x += 3.4) g.path(`M ${x} -5 q ${(g.rand() - 0.5) * 5} 34 ${(g.rand() - 0.5) * 4} 74`, { stroke: g.rand() < 0.5 ? '#2f1c0d' : '#8b633a', w: 1.6 + 1.6 * g.rand(), opacity: 0.6, h: g.rand() < 0.5 ? -14 : 10 });
  g.path('M 40 30 m -5 0 a 5 7 0 1 0 10 0 a 5 7 0 1 0 -10 0', { fill: '#2b190c', stroke: '#7a5330', w: 1.6, h: -20 });
});
a.region('bone', [828, 172, 192, 130], { mm: [80, 54] }, (g) => bone(g));
a.region('flint', [632, 310, 188, 134], { mm: [70, 50] }, (g) => flint(g, { base: '#55565a', dark: '#26272a', light: '#95948f', chips: 34 }));
// the lamp stone: brightest in its middle, veins through it (also what it gives off, see the material `glow`)
a.region('glow', [828, 310, 120, 120], { mm: [40, 40] }, (g) => {
  g.fill('#8a4a10', { weave: 0 });
  g.path('M 2 20 a 18 18 0 1 0 36 0 a 18 18 0 1 0 -36 0', { fill: '#e8922a', blur: 5, opacity: 1 });
  g.path('M 9 19 a 11 11 0 1 0 22 0 a 11 11 0 1 0 -22 0', { fill: '#ffd98a', blur: 4, opacity: 1 });
  for (const d of ['M 4 12 q 9 6 14 4 t 18 8', 'M 14 38 q 3 -12 8 -16 t 4 -20', 'M 2 27 q 10 -3 16 2 t 20 4']) g.path(d, { stroke: '#7a3a0a', w: 1.1, opacity: 0.65, blur: 0.3 });
});
plain(a, 'dark', [956, 310, 64, 60], '#1b110a', { weave: 0 });
void PELT;
await a.write({ cavity: 1.05, relief: 1.1 });
