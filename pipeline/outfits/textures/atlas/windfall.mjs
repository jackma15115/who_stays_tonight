// 强哥's 「拆迁到账」: pyjamas of old gold silk with the word from the wall woven into them (the word in its ring, coins where four
// rings meet), black piping, black collar and cuffs; the chain, and a medallion with that word as it was painted on the old house.
//   node pipeline/outfits/textures/atlas/windfall.mjs
import { Atlas } from './paint.mjs';
import { goldParts, satinLapel } from './rich.mjs';

const a = new Atlas('windfall', { seed: 101 });
const SILK = { base: '#9f8159', deep: '#3b2a1a', figure: '#cdb184', light: '#f3e2bd' };
const BLACK = { base: '#0d1018', light: '#5a6580' };
const CELL = 76;
const ring = (x, y, r) => `M ${x - r} ${y} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0`;

/** The silk: a ground with a fine rib, the figure a shade lighter and smoother, as damask is; `x0`, `y0` where a ring has its middle. */
function silk(g, x0, y0) {
  g.fill(SILK.base, { weave: 0.16 });
  for (let y = 0; y < g.H; y += 2.1) g.path(`M -5 ${y} L ${g.W + 5} ${y + 0.6}`, { stroke: SILK.deep, w: 0.6, opacity: 0.20 });
  const fig = { stroke: SILK.figure, opacity: 0.85, h: 5 };
  for (let y = y0 - CELL * 9; y < g.H + CELL; y += CELL) for (let x = x0 - CELL * 9; x < g.W + CELL; x += CELL) {
    if (x > -CELL && y > -CELL) {
      g.path(ring(x, y, 25), { ...fig, w: 2.6 });
      g.path(ring(x, y, 20.6), { ...fig, w: 0.9 });
      g.text('拆', x, y + 10.6, 29, { colour: SILK.figure, weight: 800, opacity: 0.9 });
      const [cx, cy] = [x + CELL / 2, y + CELL / 2];
      g.path(ring(cx, cy, 8.6), { ...fig, w: 2.2 });
      g.path(`M ${cx - 2.8} ${cy - 2.8} h 5.6 v 5.6 h -5.6 Z`, { ...fig, w: 1.5 });
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) g.path(`M ${cx + dx * 14} ${cy + dy * 14} l 0.1 0.1`, { ...fig, w: 3.2 });
    }
  }
}
/** A fold in satin: a deep line, and beside it the long bright streak that only satin has. */
function drape(g, pts, w = 9, depth = 1) {
  const d = (o) => pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${x + o} ${y + o * 0.3}`).join(' ');
  g.fold(pts, { w, depth: depth * 1.05, colour: SILK.deep, light: SILK.light });
  g.path(d(w * 1.2), { stroke: SILK.light, w: w * 0.8, blur: w * 0.42, opacity: 0.42 * depth });
  g.path(d(-w * 0.9), { stroke: SILK.deep, w: w * 1.1, blur: w * 0.6, opacity: 0.45 * depth });
}
const piping = (g, d, w = 4.2) => {
  g.path(d, { stroke: SILK.deep, w: w * 2.2, blur: 1.6, opacity: 0.7 });
  g.path(d, { stroke: BLACK.base, w, h: 40 });
  g.path(d, { stroke: BLACK.light, w: w * 0.3, opacity: 0.9, h: 44 });
};
// ---- the jacket all round: x 20 to 630 (325 the front's middle), y down from the neck's base
a.region('trunk', [4, 4, 640, 570], { mm: [650, 579] }, (g) => {
  silk(g, 325 + CELL / 2 + 3, 96);
  for (const x of [105, 545]) g.path(`M ${x} 120 C ${x + 5} 260 ${x - 5} 420 ${x} 585`, { stroke: SILK.deep, w: 90, blur: 30, opacity: 0.6 });
  for (const m of [(x) => x, (x) => 650 - x]) {
    drape(g, [[m(150), 150], [m(196), 178], [m(246), 190]], 8, 1);
    drape(g, [[m(148), 178], [m(190), 232], [m(230), 300]], 9, 0.9);
    drape(g, [[m(172), 96], [m(196), 140], [m(204), 196]], 7, 0.7);
    drape(g, [[m(300), 262], [m(262), 276], [m(214), 262]], 8, 0.8);
    drape(g, [[m(304), 372], [m(262), 398], [m(200), 396]], 9, 1.0);
    drape(g, [[m(306), 452], [m(272), 486], [m(236), 540]], 9, 0.9);
    drape(g, [[m(180), 430], [m(172), 500], [m(178), 590]], 10, 0.8);
    drape(g, [[m(48), 150], [m(66), 260], [m(52), 380]], 10, 0.7);
  }
  // the front edge with its piping, four buttons
  g.path('M 338 40 C 339 200 339 400 337 590', { stroke: SILK.deep, w: 13, blur: 4, opacity: 0.7 });
  piping(g, 'M 336 40 C 337 200 337 400 335 590');
  for (const y of [176, 264, 352, 440]) {
    g.path(`M 324.4 ${y + 0.8} l 0.1 0.1`, { stroke: SILK.deep, w: 17, blur: 2.2, opacity: 0.8 });
    g.path(`M 324 ${y} l 0.1 0.1`, { stroke: BLACK.base, w: 13, h: 34 });
    g.path(ring(324, y, 5), { stroke: BLACK.light, w: 1.1, opacity: 0.9 });
    g.path(`M 322.4 ${y - 1.6} l 0.1 0.1 M 325.8 ${y - 1.6} l 0.1 0.1 M 322.4 ${y + 1.8} l 0.1 0.1 M 325.8 ${y + 1.8} l 0.1 0.1`, { stroke: '#c9a765', w: 1.3 });
  }
  // the breast pocket, piped along its top
  g.path('M 392 208 V 300 Q 392 306 398 306 H 462 Q 468 306 468 300 V 206', { stroke: SILK.deep, w: 3, blur: 0.9, opacity: 0.8 });
  g.path('M 396 210 V 298 Q 396 302 401 302 H 459 Q 464 302 464 298 V 208', { stroke: SILK.light, w: 0.9, dash: '3 2', cap: 'butt', opacity: 0.6 });
  piping(g, 'M 391 211 C 416 213 444 212 469 208', 6);
  // the hem
  piping(g, 'M -5 566 C 200 569 450 569 655 566', 5);
  g.shade('M -5 14 L 655 14', { w: 50, blur: 16, opacity: 0.45, colour: SILK.deep });
});
// ---- a sleeve: x round the arm (its inner side at both ends), y from the shoulder to the wrist
a.region('sleeve', [652, 4, 330, 470], { mm: [360, 512] }, (g) => {
  silk(g, 180, 60);
  for (const x of [8, 352]) g.path(`M ${x} -5 L ${x} 520`, { stroke: SILK.deep, w: 70, blur: 24, opacity: 0.6 });
  for (const [x0, y0, x1, y1, w] of [[90, 30, 230, 70, 9], [110, 80, 262, 120, 8], [70, 190, 200, 214, 9], [130, 226, 290, 236, 10], [80, 252, 214, 262, 9], [150, 282, 290, 270, 8], [90, 330, 240, 352, 8], [120, 384, 270, 398, 8]]) drape(g, [[x0, y0], [(x0 + x1) / 2, (y0 + y1) / 2 + 9], [x1, y1]], w, 0.95);
  g.shade('M -5 0 L 365 0', { w: 26, blur: 8, opacity: 0.8, colour: SILK.deep });
  g.path('M -5 446 H 365 V 520 H -5 Z', { fill: BLACK.base });
  g.path('M -5 470 C 80 462 260 478 365 468', { stroke: BLACK.light, w: 16, blur: 7, opacity: 0.6 });
  g.path('M -5 446 L 365 446.5', { stroke: '#d3b071', w: 3.6, h: 36 });
});
// ---- the trousers: two rings by two, to be laid anywhere
a.region('leg', [652, 482, 260, 260], { mm: [152, 152], pad: 0 }, (g) => silk(g, 38, 38));
satinLapel(a, 'black', [4, 582, 300, 130], { mm: [180, 78] });
// ---- the medallion: a cast gold rim, red enamel, the paint has run as it does on a wall
a.region('disc', [652, 748, 270, 270], { mm: [72, 72] }, (g) => {
  g.fill('#9a7434', { weave: 0 });
  g.path(ring(36, 36, 34), { stroke: '#e8c980', w: 3.2, h: 30 });
  g.path(ring(36, 36, 30.4), { stroke: '#4a3410', w: 1.8, h: -24 });
  for (let i = 0; i < 30; i += 1) { const t = (i / 30) * 6.2832; g.path(`M ${36 + Math.cos(t) * 32.2} ${36 + Math.sin(t) * 32.2} l 0.1 0.1`, { stroke: '#f6e2ac', w: 2.0, h: 22 }); }
  g.path(ring(36, 36, 28.6), { fill: '#d9b877', h: -6 });
  g.path('M 14 20 C 26 10 46 10 58 20', { stroke: '#fff0c4', w: 7, blur: 3.4, opacity: 0.5 });
  g.path(ring(36, 36, 24.4), { stroke: '#8e1512', w: 3.6, h: -10 });
  g.path('M 14.6 47 l 1.6 5 M 56 49 l -1 4.6', { stroke: '#8e1512', w: 1.1, opacity: 0.8 });
  g.text('拆', 36, 49.6, 36, { colour: '#8e1512', weight: 900 });
  g.path('M 30 50 l 0 6.4 M 43.6 50.6 l 0 4.4', { stroke: '#8e1512', w: 1.0, opacity: 0.75 });
});
goldParts(a, [4, 724], { stone: '#7c1412', glint: '#e6766c' });
a.region('link', [4, 850, 200, 60], { mm: [30, 9] }, (g) => {
  g.fill('#a37b38', { weave: 0 });
  g.path('M -2 2.6 L 32 2.3', { stroke: '#f4dfa8', w: 2.2, blur: 0.7, opacity: 0.9 });
  g.path('M -2 7.4 L 32 7.7', { stroke: '#4f3812', w: 2.6, blur: 0.9, opacity: 0.8 });
});
// ---- the cap in the collar's satin. The crown is seen from above: the button in the middle, the front at the bottom, five panels
const NAVY = { base: '#0f1528', deep: '#04060c', light: '#64719a', stitch: '#8d7a4e' };
a.region('crown', [412, 588, 232, 232], { mm: [360, 360] }, (g) => {
  g.fill(NAVY.base, { weave: 0.1 });
  const at = (deg, r) => [180 + Math.sin((deg * Math.PI) / 180) * r, 180 + Math.cos((deg * Math.PI) / 180) * r];
  const seams = [36, 108, 180, 252, 324];
  for (const s of seams) {
    // satin shines along the middle of a panel and falls dark into the seam
    const [mx, my] = at(s - 36, 96);
    g.path(`M ${at(s - 36, 40).join(' ')} L ${at(s - 36, 160).join(' ')}`, { stroke: NAVY.light, w: 40, blur: 17, opacity: 0.34 });
    g.path(`M ${mx} ${my} l 0.1 0.1`, { stroke: NAVY.light, w: 26, blur: 13, opacity: 0.18 });
    g.path(`M 180 180 L ${at(s, 190).join(' ')}`, { stroke: NAVY.deep, w: 13, blur: 4.5, opacity: 0.8 });
    g.path(`M 180 180 L ${at(s, 190).join(' ')}`, { stroke: '#000000', w: 1.8, h: -26 });
    for (const o of [-1, 1]) g.path(`M ${at(s + o * 9, 26).join(' ')} L ${at(s + o * 1.6, 184).join(' ')}`, { stroke: NAVY.stitch, w: 1.3, dash: '4 3', cap: 'butt', opacity: 0.65 });
    const [ex, ey] = at(s - 36 + (s === 36 ? 180 : 0), 74);
    if (s !== 36) g.path(ring(ex, ey, 3.6), { stroke: NAVY.stitch, w: 2.0, h: 16, opacity: 0.75 });
  }
  g.path(ring(180, 180, 8), { fill: NAVY.base, h: 30 });
  g.path(ring(180, 180, 9.5), { stroke: NAVY.deep, w: 3, blur: 1.2, opacity: 0.9 });
  g.path('M 175 176 l 6 2', { stroke: NAVY.light, w: 4, blur: 1.6, opacity: 0.8 });
  g.path(ring(180, 180, 158), { stroke: NAVY.deep, w: 14, blur: 5, opacity: 0.75 });
});
// the peak from above, its joint with the crown at the top: rows of stitches that follow its edge
a.region('peak', [412, 828, 232, 110], { mm: [170, 80] }, (g) => {
  g.fill(NAVY.base, { weave: 0.1 });
  g.path('M 20 34 C 60 48 110 48 150 34', { stroke: NAVY.light, w: 20, blur: 9, opacity: 0.42 });
  g.shade('M -5 0 L 175 0', { w: 22, blur: 7, opacity: 0.8, colour: NAVY.deep });
  for (let i = 0; i < 6; i += 1) g.path(`M ${4 + i * 5} -4 C ${8 + i * 6} ${74 - i * 11} ${162 - i * 6} ${74 - i * 11} ${166 - i * 5} -4`, { stroke: i ? '#55608a' : NAVY.stitch, w: i ? 0.9 : 1.2, dash: '3.4 2.4', cap: 'butt', opacity: i ? 0.6 : 0.8, h: -5 });
});
// the badge on its front: the word in gold thread
a.region('badge', [412, 946, 74, 74], { mm: [44, 44] }, (g) => {
  g.fill(NAVY.base, { weave: 0.1 });
  g.path(ring(22, 22, 19.6), { stroke: '#d9b566', w: 2.6, h: 30 });
  g.path(ring(22, 22, 17.6), { stroke: NAVY.deep, w: 1.4, opacity: 0.8 });
  g.text('拆', 22, 31.0, 25, { colour: '#dcb868', weight: 900 });
});
await a.write({ cavity: 0.9, relief: 1.1 });
