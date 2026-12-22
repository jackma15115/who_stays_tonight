// 小唐's 「第一次年会」: the little black dress she rented. Black velvet with a high round neck, satin for sash and piping, a
// border of black lace, and the shop's tag that nobody took off. (Her set is a modest one: high neck, skirt to the knee.)
//   node pipeline/outfits/textures/atlas/littleblack.mjs
import { Atlas, smoothPath } from './paint.mjs';

const a = new Atlas('littleblack', { seed: 57 });
// one cloth for bodice and skirt: a very dark navy velvet with a low, matte pile (cold: the lamp is warm and turns a neutral black brown;
// the pale blue nap of before read as glossy navy beside a brown-black skirt)
const V = { base: '#121829', dark: '#04060c', light: '#2c3550', nap: '#36405c', sheen: '#46506c' };

// whole front and back, x 305 the middle: a round neck close to the throat, sleeveless, cut in at the shoulders
a.shapes.armhole = [[86, 58], [108, 68], [126, 92], [135, 124], [130, 158], [112, 186], [90, 198], [72, 188], [62, 158], [59, 118], [63, 82], [72, 63]];

const both = (d) => [d, d.map(([x, y]) => [610 - x, y])];
a.region('bodice', [4, 4, 640, 452], { mm: [610, 430] }, (g) => {
  g.fill(V.base, { weave: 0.5 });
  for (const x of [118, 492]) g.path(`M ${x} 180 C ${x + 6} 260 ${x - 4} 340 ${x} 440`, { stroke: V.dark, w: 84, blur: 26, opacity: 0.75 });
  for (const x of [226, 384]) g.path(`M ${x} 170 L ${x} 206`, { stroke: V.light, w: 58, blur: 24, opacity: 0.42 });
  g.path('M 305 80 L 305 400', { stroke: V.light, w: 46, blur: 24, opacity: 0.18 });
  // princess seams from the armhole over the breast to the waist
  for (const f of both([[486, 128], [440, 160], [402, 210], [380, 280], [366, 350], [364, 430]])) {
    g.path(smoothPath(f), { stroke: '#000000', w: 5, blur: 1.6, opacity: 0.85 });
    g.path(smoothPath(f.map(([x, y]) => [x + 3, y])), { stroke: V.light, w: 2, blur: 0.7, opacity: 0.55, h: 18 });
  }
  for (const f of both([[402, 226], [430, 218], [462, 222]])) g.fold(f, { w: 8, depth: 0.6, colour: '#000000' });
  for (const f of both([[372, 318], [410, 332], [450, 330]])) g.fold(f, { w: 9, depth: 0.7, colour: '#000000', light: V.light });
  // velvet that is sat in. Its nap is pale where the cloth turns away and black where it faces one, so a crease is a blade of light beside a blade
  // of dark, that swells and runs out: no line of one width, and nothing the same on both sides
  const blade = (f, w, shift) => {
    const pts = [];
    const round = (c, k, u) => { const [p, q, r, s] = [-1, 0, 1, 2].map((d) => f[Math.min(f.length - 1, Math.max(0, k + d))][c]); return q + 0.5 * u * (r - p + u * (2 * p - 5 * q + 4 * r - s + u * (3 * (q - r) + s - p))); };
    for (let k = 0; k < f.length - 1; k += 1) for (let u = 0; u < 6; u += 1) pts.push([round(0, k, u / 6), round(1, k, u / 6)]);
    pts.push(f.at(-1));
    const side = (sign) => pts.map(([x, y], k) => {
      const [p, q] = [pts[Math.max(0, k - 1)], pts[Math.min(pts.length - 1, k + 1)]];
      const long = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const half = (w / 2) * Math.sin(Math.PI * Math.min(1, 0.04 + k / pts.length)) ** 0.8;
      return [x - ((q[1] - p[1]) / long) * (shift + sign * half), y + ((q[0] - p[0]) / long) * (shift + sign * half)];
    });
    return `${smoothPath([...side(1), ...side(-1).reverse()])} Z`;
  };
  const crease = (f, w, k) => {
    g.path(blade(f, w * 1.5, w * 0.7), { fill: '#000000', blur: w * 0.45, opacity: 0.75 * k, h: -26 * k });
    g.path(blade(f, w * 1.1, -w * 0.45), { fill: V.nap, blur: w * 0.4, opacity: 0.55 * k, h: 30 * k });
    g.path(blade(f, w * 0.34, -w * 0.3), { fill: V.sheen, blur: w * 0.16, opacity: 0.5 * k });
  };
  for (const x of [96, 514]) g.path(`M ${x} 196 C ${x + 8} 270 ${x - 6} 350 ${x} 440`, { stroke: V.nap, w: 58, blur: 22, opacity: 0.34 }); // the sides, seen along the nap
  for (const [x, y, r] of [[232, 196, 34], [380, 190, 30]]) g.path(`M ${x - r} ${y} Q ${x} ${y - 24} ${x + r} ${y - 4}`, { stroke: V.nap, w: 26, blur: 15, opacity: 0.34 }); // over the breast
  // (the sash lies over 330 to 384: what is to be seen lies above it)
  crease([[424, 226], [404, 262], [366, 300], [318, 336]], 14, 0.9); // from under one breast down across the waist
  crease([[212, 232], [222, 268], [246, 306], [274, 338]], 12, 0.8);
  crease([[462, 236], [452, 276], [428, 314], [402, 340]], 13, 0.85);
  crease([[160, 246], [168, 288], [188, 322], [206, 342]], 12, 0.75);
  crease([[346, 262], [322, 292], [290, 316]], 9, 0.55);
  crease([[298, 306], [330, 318], [372, 322]], 9, 0.5);
  for (const [x, up, lean, k] of [[182, 300, -4, 0.6], [228, 306, 5, 0.5], [306, 304, -5, 0.55], [352, 310, 6, 0.5], [386, 298, 8, 0.6], [436, 304, -3, 0.55]]) crease([[x + lean, up], [x + lean * 0.4, up + 18], [x, 342]], 7, k); // taken in under the sash
  crease([[486, 176], [456, 194], [414, 200]], 11, 0.75); // from under the arms
  crease([[126, 184], [158, 200], [192, 198]], 10, 0.6);
  for (const f of both(a.shapes.armhole)) g.path(`${smoothPath([...f, f[0]])}`, { stroke: '#4d5872', w: 7, opacity: 0.9, h: 24 }); // satin binding round the armholes
  // a yoke of lace laid on the velvet, its scalloped edge a hand below the throat
  g.path('M -5 -5 H 615 V 78 C 570 70 540 66 520 74 C 470 84 440 96 415 100 C 380 116 340 124 305 124 C 270 124 230 116 195 100 C 170 96 140 84 90 74 C 70 66 40 70 -5 78 Z', { fill: '#050812', h: 10 });
  const rand = g.rand;
  for (let i = 0; i < 150; i += 1) {
    const x = 90 + 430 * rand();
    const y = 6 + 108 * rand();
    if (y > 114 - Math.abs(x - 305) * 0.17) continue;
    for (let k = 0; k < 5; k += 1) {
      const t = (k / 5) * Math.PI * 2 + rand();
      g.path(`M ${x} ${y} Q ${x + 5 * Math.cos(t - 0.5)} ${y + 5 * Math.sin(t - 0.5)} ${x + 6.4 * Math.cos(t)} ${y + 6.4 * Math.sin(t)}`, { stroke: '#7484a8', w: 1.5, opacity: 0.8, h: 24 });
    }
    if (i % 2) g.path(`M ${x - 1.7} ${y} a 1.7 1.7 0 1 0 3.4 0 a 1.7 1.7 0 1 0 -3.4 0`, { fill: '#d8d0c4', h: 40 }); // seed pearls sewn on
  }
  const rim = [];
  for (let i = 0; i <= 22; i += 1) { const x = 94 + (422 * i) / 22; rim.push([x, 124 - ((x - 305) / 215) ** 2 * 50]); }
  for (let i = 0; i < 22; i += 1) {
    const [p, q] = [rim[i], rim[i + 1]];
    g.path(`M ${p[0]} ${p[1]} Q ${(p[0] + q[0]) / 2} ${(p[1] + q[1]) / 2 + 15} ${q[0]} ${q[1]}`, { stroke: '#a59fb0', w: 2.2, opacity: 0.9, h: 26 });
    g.path(`M ${p[0]} ${p[1] - 5} Q ${(p[0] + q[0]) / 2} ${(p[1] + q[1]) / 2 + 6} ${q[0]} ${q[1] - 5}`, { stroke: '#7d7789', w: 1.4, opacity: 0.8, h: 18 });
    g.path(`M ${(p[0] + q[0]) / 2 - 1.7} ${(p[1] + q[1]) / 2 + 9} a 1.7 1.7 0 1 0 3.4 0 a 1.7 1.7 0 1 0 -3.4 0`, { fill: '#e2dace', h: 40 });
  }
});
a.region('skirt', [0, 466, 1024, 260], { mm: [1400, 380], pad: 2 }, (g) => {
  g.fill(V.base, { weave: 0.5 });
  const count = 20;
  for (let i = 0; i <= count; i += 1) {
    const x = (1400 * i) / count;
    g.path(`M ${x} -5 L ${x} 385`, { stroke: V.dark, w: 30, blur: 16, opacity: 0.5 });
    g.path(`M ${x + 34} 20 L ${x + 34} 385`, { stroke: V.nap, w: 26, blur: 16, opacity: 0.3 });
  }
  g.shade('M -5 0 L 1405 0', { w: 60, blur: 20, opacity: 0.8 });
  g.path('M -5 352 L 1405 352', { stroke: '#3c465e', w: 3, opacity: 0.6, h: 20 });
});
// ---- satin: the sash, its bow, the piping, the ribbon in her hair
const SATIN = '#0c1019';
a.region('sash', [652, 4, 368, 52], { mm: [700, 60] }, (g) => {
  g.fill(SATIN, { weave: 0.1 });
  for (const [y0, dy] of [[12, 3], [44, -3]]) g.fold([[-10, y0], [170, y0 + dy], [350, y0 - dy], [530, y0 + dy], [710, y0]], { w: 9, depth: 1, colour: '#000000', light: '#56627e' });
  for (const [w, o] of [[13, 0.35], [6, 0.7], [2.4, 1]]) g.path('M -10 27 C 160 24 260 30 350 27 S 560 24 710 28', { stroke: '#dfe6f4', w, blur: w * 0.45, opacity: o, h: 16 }); // the lamp runs along it once
});
a.region('ribbon', [652, 64, 200, 100], { mm: [120, 60] }, (g) => {
  g.fill('#0c1019', { weave: 0.1 });
  for (const y of [14, 28, 44]) g.fold([[-5, y], [40, y + 3], [80, y - 3], [125, y + 2]], { w: 8, depth: 0.8, colour: '#000000', light: '#b2acbd' });
  for (const y of [2.4, 57.6]) g.path(`M -4 ${y} L 124 ${y}`, { stroke: '#5b5565', w: 1.6, opacity: 0.8, h: 18 });
});
a.region('ivory', [960, 100, 60, 100], { mm: [120, 60] }, (g) => {
  g.fill('#c9c2b6', { weave: 0.15 });
  for (const y of [16, 32, 46]) g.fold([[-5, y], [40, y + 3], [80, y - 3], [125, y + 2]], { w: 8, depth: 0.9, colour: '#6b6358', light: '#ffffff' });
  for (const y of [2.4, 57.6]) g.path(`M -4 ${y} L 124 ${y}`, { stroke: '#8f8779', w: 1.6, opacity: 0.8, h: 14 });
});
a.region('piping', [860, 64, 160, 28], { mm: [120, 12] }, (g) => { g.fill('#1a2030', { weave: 0.1 }); g.path('M -4 4 L 124 4', { stroke: '#8a8496', w: 3, blur: 1.2, opacity: 0.7 }); });
// ---- white satin gloves to the wrist
a.region('glove', [652, 172, 180, 284], { mm: [110, 215] }, (g) => {
  g.fill('#cfcac3', { weave: 0.25 });
  g.path('M 84 -5 L 86 220', { stroke: '#f3efe8', w: 26, blur: 10, opacity: 0.5 });
  // the gathers stay on the forearm, above the bend of the wrist (about 45 mm down), where the cloth does not fold with the joint
  for (let i = 0; i < 6; i += 1) g.fold([[-4, 5 + i * 4.6], [40, 6.5 + i * 4.6 + (i % 2) * 1.5], [114, 4.5 + i * 4.6]], { w: 4, depth: 0.8, colour: '#6d6660', light: '#ffffff' });
  // no stitched points on the back of the hand: the u of this picture goes round the forearm's line, and on the flat of a
  // curled hand straight lines came out as zigzags that read as pulled cloth
  g.path('M -4 3 L 114 3', { stroke: '#8c847c', w: 1.6, opacity: 0.9 });
});
// ---- the shop's tag: white card, a red stamp
a.region('tag', [840, 100, 110, 176], { mm: [40, 64] }, (g) => {
  g.fill('#dedbd2', { weave: 0 });
  g.path('M 0.8 0.8 H 39.2 V 63.2 H 0.8 Z', { stroke: '#a7a294', w: 0.9 });
  g.path('M 20 5.6 m -2.4 0 a 2.4 2.4 0 1 0 4.8 0 a 2.4 2.4 0 1 0 -4.8 0', { fill: '#2b2a2c' });
  g.text('礼服租赁', 20, 17, 6.6, { colour: '#2a2830' });
  g.path('M 5 20.5 H 35', { stroke: '#8a8578', w: 0.6 });
  g.text('小黑裙 S 码', 20, 27, 4.6, { colour: '#4d4a52', weight: 500 });
  g.text('押金 ¥500', 20, 33.4, 4.6, { colour: '#4d4a52', weight: 500 });
  g.path('M 20 46 m -9.6 0 a 9.6 9.6 0 1 0 19.2 0 a 9.6 9.6 0 1 0 -19.2 0', { stroke: '#b3202a', w: 1.5 });
  g.text('租', 20, 50.4, 12.4, { colour: '#b3202a', weight: 900 });
  g.text('请勿剪掉', 20, 61, 4.8, { colour: '#b3202a' });
});
// ---- small parts
a.region('lining', [840, 284, 90, 60], { mm: [60, 40] }, (g) => g.fill('#070a11', { weave: 0.4 }));
a.region('black', [940, 284, 60, 60], { mm: [20, 20] }, (g) => g.fill('#0f0e12', { weave: 0 }));
a.region('string', [840, 352, 60, 20], { mm: [40, 6] }, (g) => g.fill('#d8d3c6', { weave: 1 }));
a.region('gold', [910, 352, 60, 40], { mm: [16, 16] }, (g) => { g.fill('#a98242', { weave: 0 }); g.path('M -1 4 L 17 4', { stroke: '#f0d694', w: 5, blur: 1.6, opacity: 0.9 }); g.path('M -1 13 L 17 13', { stroke: '#563c14', w: 5, blur: 1.6, opacity: 0.9 }); });
a.region('pearl', [840, 400, 60, 56], { mm: [16, 16] }, (g) => {
  g.fill('#d9d2c8', { weave: 0 });
  g.path('M -1 4 L 17 4', { stroke: '#fffaf2', w: 6, blur: 2, opacity: 0.8 });
  g.path('M -1 14 L 17 14', { stroke: '#8d8378', w: 6, blur: 2, opacity: 0.8 });
});
await a.write({ cavity: 1, relief: 1.1 });
