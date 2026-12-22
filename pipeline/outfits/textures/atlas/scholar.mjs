// 可可, the scholar: ivory cloth, burnt orange, black, gold thread. The flowers are plain round-petalled ones of our own.
//   node pipeline/outfits/textures/atlas/scholar.mjs
import { braid, chain, frill, plain, ribbon, vine } from './common.mjs';
import { Atlas, mix, smoothPath } from './paint.mjs';

const a = new Atlas('scholar', { seed: 47 });
const IVORY = '#e6dccd', LIGHT = '#f6efe4', SHADE = '#a08b7c', DEEP = '#6e584c', ORANGE = '#b4512a', RUST = '#7c3118', BLACK = '#1b1a20', GREY = '#45424c', GOLD = '#b98f48';
// white cloth: folds and recesses about a third shallower, their shade a warm grey (black reads as soot under the lamp)
const PALE = { soft: 0.84, tint: '#7d6f64' };

/** a plain flower as embroidery: seven round petals, a heart, two leaves on a stem */
function flower(g, x, y, r, colour, heart = GOLD, leaves = true) {
  if (leaves) for (const s of [-1, 1]) {
    g.path(`M ${x} ${y + r * 0.9} Q ${x + s * r * 0.5} ${y + r * 1.5} ${x + s * r * 1.25} ${y + r * 1.45}`, { stroke: colour, w: r * 0.09, h: 14 });
    g.path(`M ${x + s * r * 0.45} ${y + r * 1.32} Q ${x + s * r * 1.0} ${y + r * 0.95} ${x + s * r * 1.45} ${y + r * 1.4} Q ${x + s * r * 0.9} ${y + r * 1.75} ${x + s * r * 0.45} ${y + r * 1.32} Z`, { fill: colour, h: 18, weave: 0.2 });
  }
  for (let i = 0; i < 7; i += 1) {
    const t = -Math.PI / 2 + (i * Math.PI * 2) / 7;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    const p = (l, o) => `${(x + (c * l - s * o) * r).toFixed(2)} ${(y + (s * l + c * o) * r).toFixed(2)}`;
    g.path(`M ${p(0.24, 0)} C ${p(0.45, 0.36)} ${p(1.0, 0.44)} ${p(1.0, 0)} C ${p(1.0, -0.44)} ${p(0.45, -0.36)} ${p(0.24, 0)} Z`, { fill: colour, h: 22, weave: 0.2 });
    g.path(`M ${p(0.4, 0)} L ${p(0.78, 0)}`, { stroke: mix(colour, '#000000', 0.35), w: r * 0.06, h: 6, opacity: 0.8 });
  }
  g.path(`M ${x - r * 0.2} ${y} A ${r * 0.2} ${r * 0.2} 0 1 0 ${x - r * 0.2} ${y - 0.01} Z`, { fill: heart, h: 32, weave: 0 });
}
const button = (g, x, y) => { g.path(`M ${x - 4.4} ${y} A 4.4 4.4 0 1 0 ${x - 4.4} ${y - 0.01} Z`, { fill: '#8c6a30', h: 30, weave: 0 }); g.path(`M ${x - 2.2} ${y - 1.4} A 1.8 1.8 0 1 0 ${x - 2.2} ${y - 1.41} Z`, { fill: '#f0dca4', blur: 0.5 }); };

// ---- the bodice, half of it: an ivory blouse gathered into a black corset
a.shapes.armhole = [[136, 40], [146, 34], [232, 34], [240, 44], [244, 110], [236, 168], [218, 200], [190, 200], [158, 176], [142, 130], [136, 80]];
a.region('bodice', [4, 4, 392, 404], { mm: [305, 395], ...PALE }, (g) => {
  g.fill(IVORY, { weave: 0.7 });
  g.path('M 40 206 C 40 156 146 156 146 206 C 146 254 40 254 40 206 Z', { fill: LIGHT, blur: 14, opacity: 0.8 });
  for (let x = 6; x < 300; x += 13) g.path(`M ${x} 262 C ${x + (g.rand() - 0.5) * 8} 240 ${x + (g.rand() - 0.5) * 12} ${222 - g.rand() * 24} ${x + (g.rand() - 0.5) * 14} ${206 - g.rand() * 30}`, { stroke: SHADE, w: 4.4, blur: 1.8, opacity: 0.6, h: -24 });
  for (const f of [[[170, 130], [150, 170], [138, 210]], [[196, 190], [176, 216], [160, 246]], [[120, 60], [104, 110], [98, 160]]]) g.fold(f, { w: 8, depth: 0.6, colour: DEEP });
  g.shade('M -5 258 L 310 250', { w: 20, blur: 7, opacity: 0.5, colour: DEEP });
  // the corset: boned black cloth, orange piping, gold buttons in two rows
  g.path('M -10 264 L 325 256 L 325 400 L -10 400 Z', { fill: BLACK, h: 14 });
  g.path('M -10 300 L 325 292', { stroke: GREY, w: 34, blur: 12, opacity: 0.75 });
  for (const x of [22, 64, 104, 148, 194, 240, 280]) {
    g.seam(`M ${x} 264 L ${x + 2} 400`, { stitch: '#80706c' });
    g.path(`M ${x + 9} 272 L ${x + 11} 396`, { stroke: '#5c5154', w: 7, blur: 2.8, opacity: 0.6, h: 18 });
  }
  g.path('M -10 266 L 325 258', { stroke: ORANGE, w: 3, h: 22 });
  g.gold('M -10 270.5 L 325 262.5', 1.6);
  g.shade('M -10 394 L 325 394', { w: 22, blur: 8, opacity: 0.5, own: true });
  for (const y of [292, 330, 368]) button(g, 38, y);
});

a.region('collar', [404, 4, 268, 64], { mm: [120, 44], ...PALE }, (g) => {
  g.fill(IVORY, { weave: 0.7 });
  g.gathers(-2, 48, 26, { depth: 0.6, colour: DEEP });
  g.shade('M -5 44 L 125 44', { w: 12, blur: 4, opacity: 0.45, colour: DEEP });
  g.path('M -5 8 L 125 8', { stroke: ORANGE, w: 1.5, h: 14 });
  g.path('M -5 34 L 125 34', { stroke: ORANGE, w: 1.5, h: 14 });
});

// ---- the cape, half of it: x from its front edge (0) round to the back's middle, y from the neck to the hem
a.region('cape', [404, 76, 340, 204], { mm: [494, 215], ...PALE }, (g) => {
  g.fill(IVORY, { weave: 0.8 });
  for (const [x, w] of [[60, 34], [156, 40], [255, 36], [354, 40], [444, 32]]) g.path(`M ${x} 10 L ${x + 4} 220`, { stroke: LIGHT, w, blur: 14, opacity: 0.8 });
  for (const f of [[[34, 60], [38, 130], [32, 220]], [[128, 90], [122, 150], [130, 220]], [[208, 70], [214, 140], [206, 220]], [[310, 70], [304, 140], [314, 220]], [[402, 60], [408, 130], [398, 220]]]) g.fold(f, { w: 13, depth: 0.6, colour: DEEP });
  g.shade('M -5 0 L 500 0', { w: 30, blur: 12, opacity: 0.35, colour: DEEP });
  for (const [i, colour, w] of [[6, ORANGE, 4], [16, ORANGE, 2.6]]) g.path(`M ${i} -5 L ${i} ${215 - i - 10} Q ${i} ${215 - i} ${i + 10} ${215 - i} L 500 ${215 - i}`, { stroke: colour, w, h: 18, weave: 0.3 });
  g.gold('M 11 -5 L 11 192 Q 11 204 23 204 L 500 204', 1.6);
  flower(g, 78, 142, 25, ORANGE);
  flower(g, 300, 142, 25, ORANGE);
});

// ---- the skirt, half of it: pleated ivory, orange vines over the hem, a black yoke that runs out in a strap to the side
a.region('skirt', [4, 416, 392, 288], { mm: [640, 480], ...PALE }, (g) => {
  g.fill(IVORY, { weave: 0.7 });
  for (let x = 14; x < 650; x += 32) {
    g.path(`M ${x} -5 L ${x + 1} 485`, { stroke: SHADE, w: 10, blur: 4, opacity: 0.55, h: -30 });
    g.path(`M ${x + 12} -5 L ${x + 13} 485`, { stroke: LIGHT, w: 10, blur: 4, opacity: 0.8, h: 14 });
  }
  // the vines: one stem to every 40 mm, two rows of leaves, a bud
  for (let x = 20; x < 650; x += 40) {
    const y = 428;
    g.path(`M ${x - 20} ${y} C ${x - 12} ${y + 9} ${x - 6} ${y - 7} ${x} ${y} S ${x + 12} ${y + 8} ${x + 20} ${y}`, { stroke: ORANGE, w: 2.2, h: 14, weave: 0.2 });
    g.path(`M ${x} ${y} C ${x - 3} ${y - 22} ${x + 3} ${y - 40} ${x} ${y - 60}`, { stroke: ORANGE, w: 2, h: 14, weave: 0.2 });
    g.path(`M ${x} ${y - 58} q -5 -9 0 -17 q 5 8 0 17 Z`, { fill: ORANGE, h: 18, weave: 0.2 });
    for (const [dy, k] of [[12, 1], [27, 0.9], [42, 0.75]]) for (const d of [-1, 1]) g.path(`M ${x} ${y - dy} Q ${x + d * 5 * k} ${y - dy - 11 * k} ${x + d * 14 * k} ${y - dy - 10 * k} Q ${x + d * 11 * k} ${y - dy + 1} ${x} ${y - dy} Z`, { fill: ORANGE, h: 18, weave: 0.2 });
  }
  g.path('M -5 445 L 645 445', { stroke: ORANGE, w: 5, h: 18, weave: 0.3 });
  g.gold('M -5 455 L 645 455', 3);
  g.path('M -10 -10 L -10 22 L 84 98 L 158 200 L 184 200 L 166 86 L 650 56 L 650 -10 Z', { fill: BLACK, h: 18 });
  g.path('M -10 6 L 650 6', { stroke: GREY, w: 26, blur: 11, opacity: 0.5 });
  g.path('M -10 26 L 84 102 L 158 204 M 186 200 L 169 90 L 650 60', { stroke: '#000000', w: 9, blur: 4.5, opacity: 0.3 });
  g.gold('M -10 20 L 84 96 L 160 200 M 182 200 L 164 88 L 650 58', 3.4);
  g.shade('M -5 0 L 645 0', { w: 26, blur: 11, opacity: 0.35, own: true });
});

// ---- the panels hung over it: an orange one with a black one behind it, and a black one with a flower
a.region('panel', [752, 4, 268, 280], { mm: [130, 150] }, (g) => {
  g.fill(BLACK);
  g.path('M 112 -5 L 118 155', { stroke: GREY, w: 14, blur: 6, opacity: 0.7 });
  g.shade('M 98 -5 L 98 155', { w: 12, blur: 5, opacity: 0.6 });
  g.path('M -5 -5 L 92 -5 L 96 155 L -5 155 Z', { fill: ORANGE, h: 16, weave: 0.8 });
  for (const [x, w] of [[22, 16], [60, 18]]) g.path(`M ${x} -5 L ${x + 3} 155`, { stroke: '#d47a4c', w, blur: 7, opacity: 0.65 });
  for (const f of [[[38, -5], [42, 70], [36, 155]], [[76, -5], [74, 70], [80, 155]], [[8, 20], [12, 90], [6, 155]]]) g.fold(f, { w: 8, depth: 0.95, colour: '#3a1208' });
  g.shade('M -5 0 L 135 0', { w: 26, blur: 9, opacity: 0.5 });
  g.gold('M 88.5 -5 L 92 155', 2.6);
  g.gold('M 3.5 -5 L 3.5 155', 2.6);
  g.gold('M -5 143 L 135 143', 3);
  g.path('M -5 137.5 L 90 137.5', { stroke: '#e0b877', w: 1, h: 12 });
  g.gold('M 126.5 -5 L 126.5 155', 2.2);
  vine(g, 8, 88, 130, { colour: '#dcb06a', step: 26, size: 1.25 });
  flower(g, 47, 96, 12, '#dcb06a', '#8c3a1c');
});
a.region('panel_b', [752, 292, 200, 220], { mm: [100, 120] }, (g) => {
  g.fill(BLACK);
  for (const x of [24, 66]) g.path(`M ${x} -5 L ${x + 3} 125`, { stroke: GREY, w: 16, blur: 7, opacity: 0.75 });
  for (const f of [[[44, -5], [46, 60], [42, 125]], [[86, -5], [84, 60], [88, 125]]]) g.fold(f, { w: 8, depth: 0.9 });
  g.gold('M 3 -5 L 3 125', 2.4);
  g.gold('M 97 -5 L 97 125', 2.4);
  g.gold('M -5 114 L 105 114', 2.8);
  g.path('M -5 108 L 105 108', { stroke: ORANGE, w: 2, h: 16 });
  g.path('M -5 103 L 105 103', { stroke: GOLD, w: 1, h: 12 });
  flower(g, 50, 74, 15, '#c4683a');
});

// ---- the puff (x round the arm), and the lower sleeve: closed on its outer side by a lacing over a dark slit
a.region('puff', [404, 288, 300, 118], { mm: [300, 150], ...PALE }, (g) => {
  g.fill(IVORY, { weave: 0.8 });
  g.path('M -5 82 L 305 82', { stroke: LIGHT, w: 60, blur: 18, opacity: 0.8 });
  g.gathers(-2, 74, 20, { depth: 0.9, colour: DEEP });
  g.gathers(154, 78, 22, { depth: 1, colour: DEEP });
  for (const f of [[[60, 40], [66, 90], [58, 140]], [[150, 30], [144, 80], [152, 130]], [[236, 40], [242, 90], [232, 140]]]) g.fold(f, { w: 10, depth: 0.6, colour: DEEP });
});
a.region('sleeve', [404, 416, 220, 220], { mm: [200, 200], ...PALE }, (g) => {
  g.fill(IVORY, { weave: 0.8 });
  for (const x of [28, 172]) g.path(`M ${x} -5 L ${x} 205`, { stroke: LIGHT, w: 26, blur: 10, opacity: 0.8 });
  for (const f of [[[2, 50], [36, 58], [72, 52]], [[4, 100], [40, 108], [76, 102]], [[126, 72], [160, 80], [198, 72]], [[124, 134], [160, 142], [198, 134]]]) g.fold(f, { w: 7, depth: 0.55, colour: DEEP });
  g.path('M 90 -5 L 110 -5 L 110 205 L 90 205 Z', { fill: '#8d7667', h: -26 });
  for (const x of [87, 113]) { g.path(`M ${x} -5 L ${x} 205`, { stroke: LIGHT, w: 7, h: 18 }); g.seam(`M ${x + (x < 100 ? -5 : 5)} -5 L ${x + (x < 100 ? -5 : 5)} 205`, { stitch: '#b09a84' }); }
  for (let y = 6; y < 200; y += 17) {
    for (const [x0, x1] of [[85, 115], [115, 85]]) {
      g.path(`M ${x0} ${y} L ${x1} ${y + 17}`, { stroke: '#3b1c10', w: 4.4, opacity: 0.45, blur: 1 });
      g.path(`M ${x0} ${y} L ${x1} ${y + 17}`, { stroke: '#8a4322', w: 2.7, h: 34, weave: 0.2 });
      g.path(`M ${x0} ${y - 0.6} L ${x1} ${y + 16.4}`, { stroke: '#d58a5c', w: 0.8, h: 40, weave: 0.2 });
    }
    for (const x of [85, 115]) g.path(`M ${x - 2.4} ${y} A 2.4 2.4 0 1 0 ${x - 2.4} ${y - 0.01} Z`, { fill: GOLD, h: 30, weave: 0 });
  }
});
a.region('band', [404, 644, 268, 40], { mm: [200, 30], ...PALE }, (g) => {
  g.fill(IVORY, { weave: 0.6 });
  g.gathers(-2, 34, 30, { depth: 0.45, colour: DEEP });
  g.path('M -5 7 L 205 7', { stroke: ORANGE, w: 3, h: 18 });
  g.path('M -5 23 L 205 23', { stroke: ORANGE, w: 3, h: 18 });
  g.gold('M -5 15 L 205 15', 2);
});

// ---- the neck cloth, one tail of it: black, folds from the knot, an orange and a gold line along its cut end
a.region('cravat', [632, 416, 112, 150], { mm: [70, 95] }, (g) => {
  g.fill(BLACK, { weave: 0.5 });
  for (const [x, d] of [[12, -8], [30, -2], [44, 3], [60, 8]]) g.fold([[35 + (x - 35) * 0.3, -4], [x - d * 0.2, 45], [x + d * 0.4, 98]], { w: 8, depth: 1.1, light: '#9a8a88' });
  g.path('M -5 86 L 75 86', { stroke: ORANGE, w: 2.6, h: 18 });
  g.gold('M -5 81 L 75 81', 1.8);
  flower(g, 35, 66, 6.5, '#c4683a', GOLD, false);
  g.gold('M 2 -5 L 2 100', 1.4);
  g.gold('M 68 -5 L 68 100', 1.4);
});

a.region('petal', [680, 574, 80, 80], { mm: [30, 30] }, (g) => {
  g.fill('#d0682f', { weave: 0.2 });
  g.path('M 15 -2 L 15 14', { stroke: '#ee9c62', w: 13, blur: 4.5, opacity: 0.8 });
  g.path('M 15 32 L 15 10', { stroke: '#a3441d', w: 4, blur: 1.8, opacity: 0.8, h: -14 });
  for (const x of [-1, 31]) g.path(`M ${x} -2 L ${x} 32`, { stroke: '#8c3818', w: 5, blur: 1.8, opacity: 0.75 });
  g.shade('M -2 32 L 32 32', { w: 12, blur: 5, opacity: 0.45, colour: '#5a200c' });
});
const threads = (name, rect, body, dark, light) => a.region(name, rect, { mm: [20, 50] }, (g) => {
  g.fill(body, { weave: 0 });
  for (let x = -1; x < 22; x += 1.7) g.path(`M ${x} 11 L ${x + (g.rand() - 0.5) * 1.6} 52`, { stroke: g.rand() < 0.5 ? dark : light, w: 0.8, opacity: 0.8, h: g.rand() < 0.5 ? -18 : 18 });
  g.path('M -2 -2 L 22 -2 L 22 11 L -2 11 Z', { fill: '#9c7636', h: 20, weave: 0 });
  g.gold('M -2 2 L 22 2', 1.6);
  g.gold('M -2 9.5 L 22 9.5', 1.8);
  g.shade('M -2 13 L 22 13', { w: 5, blur: 2, opacity: 0.5 });
});
threads('tassel', [960, 292, 60, 130], '#d9c7a4', '#a08760', '#f4e9cf');
threads('tassel_o', [960, 430, 60, 130], '#b4552c', '#74301a', '#dc8a58');
ribbon(a, 'bow', [768, 520, 90, 60], BLACK, { line: '#a5532c', light: '#a59a9c' });
ribbon(a, 'bow_ivory', [866, 520, 86, 60], IVORY, { line: ORANGE, shade: DEEP });
a.region('stocking', [768, 588, 90, 90], { mm: [60, 60] }, (g) => g.fill('#e0d6c9', { weave: 0.25 }));
plain(a, 'ivory', [866, 588, 60, 60], IVORY, { weave: 0.7, light: 0.15 });
plain(a, 'black', [932, 588, 60, 60], BLACK, { weave: 0.6, light: 0.08 });
plain(a, 'gold', [866, 654, 60, 60], '#a8823f', { weave: 0, light: 0.35 });
plain(a, 'orange', [932, 654, 60, 60], ORANGE, { weave: 0.4, light: 0.1 });
plain(a, 'lace_cord', [834, 720, 40, 34], '#7c3d20', { weave: 0, light: 0.2 });
plain(a, 'sole', [768, 684, 60, 60], '#6b4a34', { weave: 0, light: 0.15 });

frill(a, 'frill', 760, 70, { ...PALE, cloth: IVORY, shade: SHADE, line: '#b4714e' });
frill(a, 'lace', 840, 60, { ...PALE, cloth: mix(IVORY, LIGHT, 0.5), shade: SHADE, edge: '#b9a48c' });
braid(a, 'braid', 910, 12);
chain(a, 'chain', 932, 14);

await a.write({ normal: 512 });
