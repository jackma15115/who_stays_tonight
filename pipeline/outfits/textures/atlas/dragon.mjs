// 王姐, the white dragon. White on white: the form is in the lilac grey of the recesses and the silver of the trims.
//   node pipeline/outfits/textures/atlas/dragon.mjs
import { braid, chain, frill, plain, vine } from './common.mjs';
import { Atlas, mix, poly, smoothPath } from './paint.mjs';

const a = new Atlas('dragon', { seed: 31 });
const WHITE = '#eeecf3', LIGHT = '#fbfafd', SHADE = '#aca7c8', DEEP = '#837da6', SILVER = '#aeabc0';
// white cloth: folds and recesses about a third shallower, their shade a lilac grey (black reads as soot under the lamp)
const PALE = { soft: 0.72, tint: '#746e98' };

/** a silver line that stays light on white */
const silver = (g, d, w) => {
  g.path(d, { stroke: '#6f6a8e', w: w * 1.5, opacity: 0.28, blur: w * 0.3 });
  g.path(d, { stroke: '#8a86a2', w: w * 1.05, h: 14, weave: 0 });
  g.path(d, { stroke: '#c4c1d1', w: w * 0.72, h: 30 });
  g.path(d, { stroke: '#f8f7fc', w: w * 0.28, opacity: 0.95, h: 38 });
};
const diamond = (x, y, w, h) => poly([[x, y - h], [x + w, y], [x, y + h], [x - w, y]]);
/** a cut diamond of silver: a dark rim, two lit and two shaded faces */
function link(g, x, y, w, h) {
  g.path(diamond(x, y, w * 1.25, h * 1.25), { fill: '#6b668c', opacity: 0.4, blur: 1 });
  g.path(diamond(x, y, w, h), { fill: SILVER, h: 34, weave: 0 });
  g.path(poly([[x, y - h], [x + w, y], [x, y]]), { fill: '#efeef6', h: 40, weave: 0 });
  g.path(poly([[x, y + h], [x - w, y], [x, y]]), { fill: '#918daa', h: 28, weave: 0 });
  g.path(diamond(x, y, w * 0.36, h * 0.36), { fill: '#77729a', weave: 0 });
}

// ---- the bodice, half of it (x 0 front middle, 220 side, 305 back middle; y down from the neck)
const armhole = [[134, 12], [118, 54], [124, 100], [156, 146], [206, 178], [250, 194], [330, 208]];
a.shapes.bodice = [[-20, 12], ...armhole, [330, 397], [-20, 397]];
a.region('bodice', [4, 4, 392, 404], { mm: [305, 395], ...PALE }, (g) => {
  g.fill(WHITE, { weave: 0.55 });
  // round forms: lit cups, shade under the bust, at the side and where the waist goes in
  g.path('M 42 212 C 42 158 146 158 146 212 C 146 262 42 262 42 212 Z', { fill: LIGHT, blur: 15, opacity: 0.85, h: 10 });
  g.shade(smoothPath([[-5, 262], [40, 252], [92, 266], [150, 256], [230, 262]]), { w: 20, blur: 8, opacity: 0.34, colour: DEEP });
  g.shade(smoothPath([[196, 176], [200, 260], [188, 330], [204, 400]]), { w: 24, blur: 11, opacity: 0.2, colour: DEEP });
  g.shade('M 0 130 L 0 250', { w: 12, blur: 6, opacity: 0.25, colour: DEEP });
  // two straps that cross under the collar, with a pointed edge
  const strap = [[-6, 84], [26, 68], [62, 48], [104, 20]];
  g.path(`${smoothPath(strap)} L 134 14 L 120 60 L 84 84 L 40 108 L -6 122 Z`, { fill: mix(WHITE, LIGHT, 0.5), h: 16, weave: 0.5 });
  g.shade(smoothPath([[-6, 124], [40, 110], [84, 87], [121, 62]]), { w: 8, blur: 3, opacity: 0.6, colour: DEEP });
  silver(g, smoothPath(strap), 2.4);
  silver(g, smoothPath([[-6, 121], [40, 107], [84, 83], [120, 58]]), 2.4);
  // drapery: long pulls from the side to the waist, short ones at the bust
  for (const f of [[[204, 214], [168, 238], [112, 262]], [[206, 238], [170, 266], [120, 288]], [[210, 268], [170, 296], [104, 318]], [[212, 306], [170, 326], [110, 340]], [[216, 346], [164, 356], [96, 362]], [[150, 172], [118, 194], [100, 222]], [[176, 184], [146, 206], [128, 238]], [[66, 252], [74, 232], [90, 216]]]) g.fold(f, { w: 7, depth: 0.59, colour: DEEP });
  // lace edging down the side of the front, from the armhole to the hip
  const side = smoothPath([[150, 156], [138, 220], [112, 276], [100, 322], [116, 400]]);
  silver(g, side, 2.2);
  for (let i = 0; i < 22; i += 1) {
    const t = i / 21;
    const y = 160 + t * 232;
    const x = t < 0.5 ? 150 - 38 * (t / 0.5) ** 1.5 : 112 - 12 * Math.sin((t - 0.5) * Math.PI);
    g.path(`M ${x + 3} ${y} q 6 ${2} 9 6 q -5 3 -9 2`, { stroke: SILVER, w: 1.2, h: 16, opacity: 0.9 });
  }
  // the lacing: silver diamonds down the middle, cords crossing between them
  g.path('M -10 134 L 9 134 L 11 390 L -10 390 Z', { fill: mix(WHITE, SHADE, 0.22), h: -10, weave: 0.5 });
  g.shade('M 12 134 L 14 392', { w: 5, blur: 2, opacity: 0.6, colour: DEEP });
  silver(g, 'M 13 134 L 15 392', 1.8);
  for (let y = 146; y < 384; y += 24) {
    silver(g, `M -2 ${y} L 13 ${y + 12}`, 1.5);
    silver(g, `M 13 ${y + 12} L -2 ${y + 24}`, 1.5);
    link(g, 0, y, 5.4, 8);
  }
  // a tendril of silver thread over the ribs, tone in tone
  vine(g, 24, 98, 300, { colour: '#bcb8d0', step: 37, size: 1.3, w: 1.2 });
  vine(g, 24, 98, 388, { colour: '#bcb8d0', step: 37, size: 1.2, w: 1.2 });
  silver(g, smoothPath(armhole.map(([x, y]) => [x - 5, y + 5])), 2.6);
  g.shade('M -10 392 L 330 392', { w: 14, blur: 6, opacity: 0.25, colour: DEEP });
});

a.region('collar', [752, 4, 268, 70], { mm: [120, 44], ...PALE }, (g) => {
  g.fill(WHITE, { weave: 0.5 });
  g.shade('M -5 42 L 125 42', { w: 10, blur: 4, opacity: 0.35, colour: DEEP });
  silver(g, 'M -5 4 L 125 4', 2.4);
  silver(g, 'M -5 40 L 125 40', 2.6);
  for (let x = 0; x <= 120; x += 15) { link(g, x, 21, 3.6, 7.5); g.path(`M ${x + 5} 21 L ${x + 10} 21`, { stroke: SILVER, w: 1.6, h: 22 }); }
});

// ---- an ornamental band: upper arm, wrist, garter, belt
a.region('band', [752, 82, 268, 44], { mm: [200, 34] }, (g) => {
  g.fill('#d3d0df', { weave: 0.2 });
  g.path('M -5 17 L 205 17', { stroke: '#e8e6f0', w: 14, blur: 5, opacity: 0.8 });
  silver(g, 'M -5 4 L 205 4', 3);
  silver(g, 'M -5 30 L 205 30', 3);
  for (let x = 10; x < 205; x += 20) { link(g, x, 17, 5, 8.5); link(g, x + 10, 17, 2.2, 3.6); }
});

// ---- the skirt, half of it: draped from the waist, a woven silver border over the hem
a.region('skirt', [404, 4, 340, 250], { mm: [300, 220], ...PALE }, (g) => {
  g.fill(WHITE, { weave: 0.55 });
  for (const [x, w] of [[24, 18], [70, 22], [122, 26], [176, 22], [228, 26], [278, 20]]) g.path(`M ${x - 8} -5 C ${x - 4} 70 ${x + 8} 130 ${x + 4} 225`, { stroke: LIGHT, w, blur: 9, opacity: 0.8 });
  for (const f of [[[-4, 26], [40, 40], [92, 34]], [[-4, 54], [46, 72], [110, 62]], [[8, -5], [6, 90], [14, 225]], [[48, -5], [46, 100], [52, 225]], [[98, -5], [94, 90], [100, 225]], [[150, -5], [152, 110], [146, 225]], [[202, -5], [198, 100], [206, 225]], [[254, -5], [258, 90], [250, 225]], [[292, -5], [290, 100], [294, 225]]]) g.fold(f, { w: 8, depth: 0.68, colour: DEEP });
  g.path('M -5 200 L 305 200', { stroke: '#dcd9e6', w: 24, h: 5, weave: 0.3 });
  silver(g, 'M -5 186 L 305 186', 2.8);
  silver(g, 'M -5 213 L 305 213', 3);
  for (let x = 8; x < 305; x += 17) { link(g, x, 200, 3.4, 8.5); g.path(`M ${x + 5.5} 200 L ${x + 11.5} 200 M ${x + 8.5} 194 L ${x + 8.5} 206`, { stroke: SILVER, w: 1.3, h: 20 }); }
  vine(g, 4, 304, 180, { colour: '#b9b5cc', step: 40, size: 1.4, squeeze: 0.5, w: 1.2 });
  g.shade('M -5 0 L 305 0', { w: 24, blur: 10, opacity: 0.3, colour: DEEP });
});

// ---- the open sleeve: x round the arm, y from the band to the hem
a.region('sleeve', [752, 134, 268, 200], { mm: [240, 230], ...PALE }, (g) => {
  g.fill(WHITE, { weave: 0.55 });
  for (const x of [26, 84, 140, 200]) g.path(`M ${x} -5 L ${x + 6} 235`, { stroke: LIGHT, w: 22, blur: 9, opacity: 0.8 });
  g.gathers(-4, 150, 13, { depth: 0.65, colour: DEEP });
  for (const f of [[[54, 40], [58, 130], [50, 235]], [[112, 30], [108, 130], [116, 235]], [[172, 40], [176, 140], [168, 235]]]) g.fold(f, { w: 8, depth: 0.56, colour: DEEP });
});

// ---- the wing's skin: x across from finger to finger (bones at 0, 1/3, 2/3, 1), y from the wrist out to the scalloped edge
a.region('wing', [404, 262, 240, 240], { mm: [200, 200] }, (g) => {
  g.fill('#e2deec', { weave: 0 });
  g.path('M 100 60 L 100 215', { stroke: '#f6f4fa', w: 180, blur: 26, opacity: 0.6 });
  for (let i = 0; i < 3; i += 1) {
    const x0 = i * 66.7;
    for (const [k, d] of [[0.25, 0.8], [0.5, 1], [0.76, 0.8]]) {
      g.path(`M ${x0 + 33} 10 Q ${x0 + 66.7 * k} 90 ${x0 + 66.7 * k} 205`, { stroke: SHADE, w: 2, blur: 1, opacity: 0.55 * d, h: -14 });
      g.path(`M ${x0 + 66.7 * k} 120 q 9 26 6 60 M ${x0 + 66.7 * k} 90 q -9 30 -8 70`, { stroke: '#a59fc0', w: 1.1, blur: 0.5, opacity: 0.6 });
    }
  }
  for (let i = 0; i <= 3; i += 1) g.shade(`M ${i * 66.7} -5 L ${i * 66.7} 205`, { w: 12, blur: 5, opacity: 0.36, colour: DEEP });
  g.shade('M -5 0 L 205 0', { w: 36, blur: 14, opacity: 0.35, colour: DEEP });
  g.path('M -5 197 L 205 197', { stroke: '#efedf5', w: 4, blur: 1, h: 14 });
});

// ---- the tail's scales: x round it, y along it. A net of diamonds, each with a lit upper edge
a.region('scales', [4, 416, 200, 320], { mm: [150, 520] }, (g) => {
  g.fill('#e2dfea', { weave: 0 });
  for (let r = -1; r < 27; r += 1) for (let c = -1; c < 9; c += 1) {
    const x = c * 18.75 + (r % 2 ? 9.4 : 0);
    const y = r * 20;
    const s = `M ${x} ${y - 20} Q ${x + 11} ${y - 6} ${x + 9.4} ${y} Q ${x + 6} ${y + 14} ${x} ${y + 21} Q ${x - 6} ${y + 14} ${x - 9.4} ${y} Q ${x - 11} ${y - 6} ${x} ${y - 20} Z`;
    g.path(s, { fill: mix('#e4e1ec', g.rand() < 0.5 ? '#f7f5fa' : '#cfcadd', 0.5 * g.rand()), edge: 1.4, edgeColour: '#a19bbb', h: 14 });
    g.path(`M ${x - 5} ${y - 6} Q ${x} ${y - 15} ${x + 5} ${y - 6}`, { stroke: '#f6f5fa', w: 2, blur: 0.8, opacity: 0.7, h: 22 });
    g.path(`M ${x - 5} ${y + 8} Q ${x} ${y + 18} ${x + 5} ${y + 8}`, { stroke: '#8f89ac', w: 2.2, blur: 1.2, opacity: 0.4 });
  }
});
// ---- the horn: rings from root to tip
a.region('horn', [212, 416, 90, 220], { mm: [60, 200] }, (g) => {
  g.fill('#e6e3ec', { weave: 0 });
  g.path('M 30 -5 L 30 205', { stroke: '#f3f1f6', w: 18, blur: 8, opacity: 0.7 });
  // a groove at each of the horn's narrow rings (kit.horn: 26 rings over 0.985 of the length, every second one narrow)
  for (let i = 0; i < 13; i += 1) {
    const y = 200 * 0.985 * ((i * 2) / 25);
    g.path(`M -5 ${y} L 65 ${y}`, { stroke: '#a9a4bd', w: 4.2, blur: 1.6, opacity: 0.62 * (1 - i * 0.03), h: -26 });
    g.path(`M -5 ${y + 6.4} L 65 ${y + 6.4}`, { stroke: '#ffffff', w: 3, blur: 1.2, opacity: 0.5, h: 14 });
  }
  g.shade('M -5 204 L 65 204', { w: 24, blur: 9, opacity: 0.35, colour: DEEP });
  for (const x of [8, 22, 41, 54]) g.path(`M ${x} -5 L ${x + 2} 205`, { stroke: '#928ca9', w: 0.8, blur: 0.3, opacity: 0.4 });
});

a.region('petal', [310, 416, 84, 84], { mm: [30, 30] }, (g) => {
  g.fill('#f6f4f9', { weave: 0.2 });
  g.path('M 15 32 L 15 8', { stroke: '#a7a1c4', w: 7, blur: 4, opacity: 0.6 });
  for (const s of [-1, 1]) for (const k of [0.3, 0.65]) g.path(`M 15 31 Q ${15 + s * 9 * k} 18 ${15 + s * 13 * k} 3`, { stroke: '#8e88ae', w: 0.9, blur: 0.4, opacity: 0.6, h: -14 });
  g.shade('M -2 31 L 32 31', { w: 13, blur: 5, opacity: 0.45, colour: DEEP });
  g.path('M -2 1.4 L 32 1.4', { stroke: '#aeaac2', w: 1.6, opacity: 0.8, h: 12 });
});
a.region('tassel', [310, 508, 60, 130], { mm: [20, 50] }, (g) => {
  g.fill('#d9d6e3', { weave: 0 });
  for (let x = -1; x < 22; x += 1.7) g.path(`M ${x} 11 L ${x + (g.rand() - 0.5) * 1.6} 52`, { stroke: g.rand() < 0.5 ? '#9d98b4' : '#fbfafd', w: 0.8, opacity: 0.8, h: g.rand() < 0.5 ? -18 : 18 });
  g.path('M -2 -2 L 22 -2 L 22 11 L -2 11 Z', { fill: '#a5a2b8', h: 20, weave: 0 });
  silver(g, 'M -2 2 L 22 2', 1.6);
  silver(g, 'M -2 9.5 L 22 9.5', 1.8);
  g.shade('M -2 13 L 22 13', { w: 5, blur: 2, opacity: 0.5, colour: DEEP });
});
a.region('stone', [380, 508, 66, 66], { mm: [30, 30] }, (g) => {
  g.fill('#8d89a3', { weave: 0 });
  for (const [p, c] of [[[[15, 0], [30, 15], [15, 15]], '#efeef6'], [[[30, 15], [15, 30], [15, 15]], '#b5b2c8'], [[[15, 30], [0, 15], [15, 15]], '#8f8ba8'], [[[0, 15], [15, 0], [15, 15]], '#cfccdd']]) g.path(poly(p), { fill: c, h: 20 });
  g.path(diamond(15, 15, 6, 6), { fill: '#7d74a8', h: 30 });
  g.path(diamond(14, 13.6, 2.6, 2.6), { fill: '#e8e4f6' });
});
a.region('stocking', [650, 342, 96, 96], { mm: [60, 60] }, (g) => g.fill('#e2dfe9', { weave: 0.25 }));
plain(a, 'white', [752, 342, 60, 60], WHITE, { weave: 0.6, light: 0.2 });
plain(a, 'silver', [818, 342, 60, 60], '#c0bdce', { weave: 0, light: 0.5 });
plain(a, 'pearl', [884, 342, 60, 60], '#e8e5ef', { weave: 0, light: 0.5 });
plain(a, 'shade', [950, 342, 60, 60], '#4a465e', { weave: 0.8 });

a.region('sole', [452, 508, 96, 60], { mm: [90, 50] }, (g) => {
  g.fill('#d9d6e3', { weave: 0 });
  g.path('M 20 -5 L 20 55', { stroke: '#f6f5fa', w: 16, blur: 6, opacity: 0.8 });
  silver(g, 'M -5 4 L 95 4', 3);
  g.shade('M -5 50 L 95 50', { w: 12, blur: 5, opacity: 0.4, colour: DEEP });
});

frill(a, 'frill', 760, 70, { ...PALE, cloth: WHITE, shade: SHADE, line: '#b4b1c6' });
frill(a, 'lace', 840, 60, { ...PALE, cloth: mix(WHITE, LIGHT, 0.4), shade: SHADE, edge: '#b9b6ca' });
braid(a, 'braid', 910, 12, { deep: '#827e98', body: '#c0bdce', light: '#f8f7fc' });
chain(a, 'chain', 932, 14, { deep: '#6d6986', body: '#c4c1d1', light: '#ffffff' });

await a.write({ normal: 512 });
