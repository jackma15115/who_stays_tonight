// 王姐's 「老钱」: emerald velvet woven with a quiet pattern of clouds, gold piping, cream fur made of strands, pearls, gold.
//   node pipeline/outfits/textures/atlas/qipao.mjs
import { fur, plain } from './common.mjs';
import { Atlas, smoothPath } from './paint.mjs';

const a = new Atlas('qipao', { seed: 29 });
const V = { base: '#0e4638', dark: '#052019', light: '#23705b', thread: '#1f6652' };
const GOLD = '#b98f48';

/** a cloud of the old kind: three curls on a tail, drawn as raised thread of nearly the ground's colour */
function cloud(g, x, y, r, flip = 1, colour = V.thread, w = 0.085) {
  const p = (u, v) => `${(x + u * r * flip).toFixed(2)} ${(y + v * r).toFixed(2)}`;
  const line = [
    `M ${p(-1.0, 0.35)} C ${p(-0.6, 0.55)} ${p(-0.2, 0.5)} ${p(0.0, 0.3)} C ${p(0.25, 0.05)} ${p(0.1, -0.25)} ${p(-0.12, -0.2)} C ${p(-0.3, -0.15)} ${p(-0.25, 0.1)} ${p(-0.08, 0.06)}`,
    `M ${p(0.0, 0.3)} C ${p(0.35, 0.5)} ${p(0.8, 0.35)} ${p(0.78, 0.0)} C ${p(0.75, -0.3)} ${p(0.35, -0.28)} ${p(0.4, -0.02)} C ${p(0.44, 0.14)} ${p(0.62, 0.1)} ${p(0.58, -0.02)}`,
    `M ${p(-0.12, -0.2)} C ${p(-0.1, -0.65)} ${p(0.45, -0.75)} ${p(0.5, -0.4)} C ${p(0.52, -0.2)} ${p(0.25, -0.25)} ${p(0.3, -0.42)}`,
  ];
  for (const d of line) g.path(d, { stroke: colour, w: r * w * 1.6, h: 20, weave: 0.3 });
}
/** velvet: the pile takes light in soft upright patches; folds go nearly black-green */
function velvet(g, { sheen = [], step = 44, size = 11, skipAt = null } = {}) {
  g.fill(V.base, { weave: 0.35 });
  for (const [d, w, o] of sheen) g.path(d, { stroke: V.light, w, blur: w * 0.42, opacity: o });
  let row = 0;
  for (let y = step * 0.4; y < g.H + step; y += step * 0.62, row += 1) for (let x = row % 2 ? 0 : step / 2; x < g.W + step; x += step) if (!skipAt || !skipAt(x, y)) cloud(g, x, y, size, row % 2 ? 1 : -1);
}
/** the piping: a gold cord with a thin line of gold thread beside it */
function piping(g, d, inner) {
  g.gold(d, 3.4);
  if (inner) g.path(inner, { stroke: GOLD, w: 0.9, opacity: 0.85, h: 12 });
}
/** a branch of plum blossom in gold thread */
function blossom(g, x, y, r, tone = '#c9a257') {
  for (let i = 0; i < 5; i += 1) {
    const t = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const [cx, cy] = [x + Math.cos(t) * r * 0.62, y + Math.sin(t) * r * 0.62];
    g.path(`M ${cx - r * 0.42} ${cy} A ${r * 0.42} ${r * 0.42} 0 1 0 ${cx - r * 0.42} ${cy - 0.01} Z`, { fill: tone, stroke: '#6b4f22', w: r * 0.07, h: 20, weave: 0.6 });
  }
  g.path(`M ${x - r * 0.24} ${y} A ${r * 0.24} ${r * 0.24} 0 1 0 ${x - r * 0.24} ${y - 0.01} Z`, { fill: '#7d2a26', h: 28 });
}

// ---- the body, unrolled: x 305 the front's middle, her right to the left; the slanting front closes to her right
a.shapes.armhole = [[42, 24], [140, 22], [226, 24], [238, 34], [243, 70], [240, 110], [231, 150], [214, 180], [180, 194], [130, 198], [92, 190], [66, 160], [50, 110], [42, 60]]; // a halter's cut: bare over the shoulder to the blade
a.shapes.drop = [[305, 40], [313, 52], [324, 72], [334, 96], [338, 118], [333, 136], [321, 148], [305, 152], [289, 148], [277, 136], [272, 118], [276, 96], [286, 72], [297, 52]];
a.shapes.slant = [[276, 134], [262, 146], [246, 158], [230, 166]]; // from the drop's foot into her right armhole, and on under the arm
a.shapes.side = [[176, 196], [150, 216], [122, 230], [96, 236]];
a.region('bodice', [4, 4, 640, 420], { mm: [610, 400] }, (g) => {
  velvet(g, { sheen: [['M 262 90 C 236 150 236 220 262 300', 34, 0.5], ['M 352 90 C 380 150 380 220 352 300', 34, 0.5], ['M 262 320 L 256 410', 30, 0.35], ['M 352 320 L 358 410', 30, 0.35], ['M 60 60 L 50 400', 46, 0.32], ['M 550 60 L 560 400', 46, 0.32]] });
  // darts, the pull at the waist, the armpits
  for (const f of [[[244, 250], [250, 310], [246, 372]], [[366, 250], [360, 310], [364, 372]], [[96, 230], [108, 300], [102, 380]], [[514, 230], [502, 300], [508, 380]]]) g.fold(f, { w: 11, depth: 0.95, colour: '#010d09' });
  for (const f of [[[168, 206], [206, 226], [250, 232]], [[442, 206], [404, 226], [360, 232]], [[262, 352], [300, 360], [348, 352]], [[270, 376], [305, 382], [340, 376]]]) g.fold(f, { w: 9, depth: 0.6, colour: '#010d09' });
  g.shade('M -5 396 L 615 396', { w: 34, blur: 12, opacity: 0.55 });
  const line = (dx, dy) => `${smoothPath(a.shapes.side.map(([x, y]) => [x + dx, y + dy]))} L ${88 + dx} 405`;
  const front = (dx, dy) => smoothPath(a.shapes.slant.map(([x, y]) => [x + dx, y + dy]));
  for (const d of [line(1, 5), front(1, 5)]) g.shade(d, { w: 11, blur: 4, opacity: 0.6 });
  piping(g, line(0, 0), line(3.4, 6.5));
  piping(g, front(0, 0), front(3.4, 6.5));
  const drop = smoothPath(a.shapes.drop, true);
  g.shade(drop, { w: 15, blur: 4, opacity: 0.6 });
  g.gold(drop, 5.6);
  for (const side of [1, -1]) {
    const at = a.shapes.armhole.map(([x, y]) => [side > 0 ? x : 610 - x, y]);
    g.shade(smoothPath(at, true), { w: 13, blur: 3, opacity: 0.55 });
    g.gold(smoothPath(at, true), 6.4);
  }
});
// ---- the skirt round from the slit on her left and back to it: x along the hem, y from the waist to the hem
a.region('skirt', [4, 432, 760, 300], { mm: [900, 340] }, (g) => {
  velvet(g, { step: 52, size: 13, sheen: [['M 120 -5 L 112 345', 60, 0.42], ['M 300 -5 L 306 345', 60, 0.42], ['M 520 -5 L 512 345', 60, 0.36], ['M 740 -5 L 748 345', 60, 0.4]], skipAt: (x, y) => x > 20 && x < 330 && y > 120 && y < 330 && Math.abs(y - (330 - x * 0.62)) < 74 });
  for (const f of [[[205, -5], [212, 110], [200, 250]], [[408, -5], [400, 140], [414, 345]], [[620, -5], [628, 140], [618, 345]], [[830, -5], [822, 140], [834, 300]], [[60, 40], [50, 160], [58, 330]]]) g.fold(f, { w: 15, depth: 0.85, colour: '#010d09' });
  // in the lap the cloth pulls across
  for (const f of [[[70, 40], [140, 62], [230, 52]], [[80, 66], [150, 92], [214, 84]]]) g.fold(f, { w: 10, depth: 0.6, colour: '#010d09' });
  g.shade('M -5 0 L 905 0', { w: 36, blur: 13, opacity: 0.5 });
  // the branch climbs from the slit's corner across the lap
  const wood = '#8d6a34';
  g.path('M 20 318 C 60 296 70 262 110 250 S 170 214 206 206 S 262 170 292 158', { stroke: '#02120d', w: 6, blur: 2, opacity: 0.6 });
  g.path('M 20 318 C 60 296 70 262 110 250 S 170 214 206 206 S 262 170 292 158', { stroke: wood, w: 3.2, h: 22, weave: 0.6 });
  for (const d of ['M 74 272 C 72 250 88 236 92 214', 'M 150 226 C 156 206 150 190 164 176', 'M 128 242 C 150 246 164 258 186 254', 'M 224 196 C 240 202 254 202 268 212']) g.path(d, { stroke: wood, w: 1.9, h: 18, weave: 0.6 });
  for (const [x, y, r] of [[92, 210, 12], [110, 250, 14], [166, 172, 13], [190, 256, 11], [206, 206, 15], [270, 214, 11], [294, 156, 13], [52, 292, 10]]) blossom(g, x, y, r);
  for (const [x, y] of [[134, 232], [240, 186], [156, 200], [80, 232], [250, 206], [172, 262]]) g.path(`M ${x - 3.2} ${y} a 3.2 3.2 0 1 0 6.4 0 a 3.2 3.2 0 1 0 -6.4 0`, { fill: '#dcb977', h: 22 });
  piping(g, 'M 3 -5 L 3 336 L 897 336 L 897 -5', 'M 11 -5 L 11 327 L 889 327 L 889 -5');
});
a.region('collar', [652, 4, 368, 92], { mm: [150, 46] }, (g) => {
  velvet(g, { step: 30, size: 7, sheen: [['M -5 20 L 155 20', 16, 0.45]] });
  piping(g, 'M -5 2.4 L 155 2.4', 'M -5 8 L 155 8');
  g.shade('M -5 46 L 155 46', { w: 14, blur: 5, opacity: 0.6 });
});
// ---- pale mink: three pelts side by side round the stole (v), each with the darker line of the animal's back down its
// middle and a sheen on either flank; the hair lies along the stole and is combed, never tousled
const MINK = { base: '#c4b5a0', dark: '#8a7763', light: '#e9dfcf' };
a.region('fur', [652, 104, 368, 200], { mm: [240, 130] }, (g) => {
  g.fill(MINK.base, { weave: 0 });
  const pelts = [[5, 45], [45, 85], [85, 125]];
  const band = (y, w, o, colour) => g.path(`M -6 ${y} C 60 ${y - 1.5} 170 ${y + 1.5} 246 ${y}`, { stroke: colour, w, blur: w * 0.45, opacity: o });
  for (const [y0, y1] of pelts) {
    band((y0 + y1) / 2, 7, 0.55, '#857059');
    band(y0 + 7, 7, 0.5, '#efe7da');
    band(y1 - 7, 7, 0.5, '#efe7da');
  }
  fur(g, { ...MINK, step: 2.1, length: 11, dir: [1, 0.12], spread: 0.12, batch: true });
  for (const y of [3, 45, 85, 127]) band(y, 5, 0.8, '#5d4c3b'); // the joins
  for (const [y0, y1] of pelts) band((y0 + y1) / 2 - 4, 4, 0.35, '#fbf6ec');
});
a.region('locks', [0, 740, 1024, 70], { mm: [512, 35] }, (g) => g.fill(MINK.base, { weave: 0 }));
// ---- small parts
a.region('lining', [772, 432, 248, 120], { mm: [160, 78] }, (g) => { g.fill('#0a2f26', { weave: 0.6 }); });
a.region('gold', [772, 560, 100, 100], { mm: [26, 26] }, (g) => {
  g.fill('#a27c3a', { weave: 0 });
  g.path('M 0 6 L 26 4', { stroke: '#ecd59a', w: 8, blur: 2.6, opacity: 0.8 });
  g.path('M 0 22 L 26 23', { stroke: '#4f3814', w: 9, blur: 3, opacity: 0.75 });
});
a.region('pearl', [880, 560, 70, 70], { mm: [16, 16] }, (g) => {
  g.fill('#e6ddd0', { weave: 0 });
  g.path('M 0 4 L 16 4', { stroke: '#fffaf0', w: 6, blur: 1.8, opacity: 0.8 });
  g.path('M 0 13 L 16 13', { stroke: '#bfae9f', w: 6, blur: 2, opacity: 0.7 });
});
a.region('gem', [956, 560, 60, 60], { mm: [14, 14] }, (g) => {
  g.fill('#0d5a44', { weave: 0 });
  g.path('M 1 3 L 13 2', { stroke: '#63c7a2', w: 4, blur: 1.4, opacity: 0.8 });
  g.path('M 1 12 L 13 12', { stroke: '#022018', w: 4, blur: 1.4, opacity: 0.8 });
});
plain(a, 'black', [772, 668, 120, 60], '#141416', { weave: 0 });
a.region('petal', [900, 640, 120, 90], { mm: [40, 30] }, (g) => {
  g.fill('#ab8440', { weave: 0 });
  g.path('M 20 -2 L 20 32', { stroke: '#ecd59a', w: 14, blur: 5, opacity: 0.6 });
  for (const x of [8, 14, 20, 26, 32]) g.path(`M 20 30 Q ${x} 16 ${x + (x - 20) * 0.5} 0`, { stroke: '#6b4e1f', w: 1, opacity: 0.7, h: -14 });
});
await a.write({ cavity: 0.95, relief: 1.1 });
