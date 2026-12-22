// 小唐, the whale maid. Dark navy cloth, white cotton, gold thread, one light blue.
//   node pipeline/outfits/textures/atlas/whale.mjs
import { braid, chain, frill, plain, ribbon, sparkles, vine } from './common.mjs';
import { Atlas, mix, poly, smoothPath } from './paint.mjs';

const a = new Atlas('whale', { seed: 23 });
const NAVY = '#1f2142', LIGHT = '#34386a', WHITE = '#e3e4ec', SHADE = '#7f86ac', BLUE = '#35487f', SKY = '#4f93c4', GOLD = '#b98f48';
// white cloth: folds and recesses about a third shallower, their shade a lilac grey (black reads as soot under the lamp)
const PALE = { soft: 0.75, tint: '#74779c' };

// ---- the bodice, half of it: x 0 the front's middle, 220 the side seam, 305 the back's middle; y down from the neck.
// A square neck between two straps that run over the shoulders, a white blouse front, a navy corset under the bust.
a.shapes.bodice = [[-20, 150], [82, 148], [92, 108], [98, 60], [100, 12], [272, 12], [266, 60], [262, 112], [330, 124], [330, 397], [-20, 397]];
a.shapes.armhole = [[136, 40], [146, 34], [232, 34], [240, 44], [244, 110], [236, 168], [218, 200], [190, 200], [158, 176], [142, 130], [136, 80]];
a.region('bodice', [4, 4, 392, 404], { mm: [305, 395] }, (g) => {
  g.fill(NAVY);
  g.path('M 150 170 C 190 190 200 230 196 262', { stroke: LIGHT, w: 24, blur: 10, opacity: 0.6 });
  // the blouse: fine pleats running down into the corset, fuller over the bust
  const edge = [[90, 140], [94, 176], [98, 214], [92, 246], [84, 268]];
  const front = `${smoothPath(edge)} L -10 268 L -10 140 Z`;
  g.path(front, { fill: WHITE, h: 8, weave: 0.8 });
  for (let x = 15; x < 94; x += 9.5) {
    const lean = (x - 14) * 0.1;
    const d = `M ${x + lean * 0.4} 142 C ${x + lean * 1.6} 180 ${x + lean * 1.8} 216 ${x - lean * 0.6} 268`;
    g.path(d, { stroke: SHADE, w: 2.6, blur: 0.9, opacity: 0.75, h: -34 });
    g.path(d.replace(`M ${x + lean * 0.4}`, `M ${x + lean * 0.4 + 2.6}`), { stroke: '#ffffff', w: 2, blur: 0.8, opacity: 0.4, h: 12 });
  }
  g.path('M 46 196 C 46 176 92 176 92 200 C 92 226 46 226 46 196 Z', { fill: '#ffffff', blur: 12, opacity: 0.3 });
  g.shade('M -5 262 L 100 262', { w: 26, blur: 9, opacity: 0.5, colour: '#454a78' });
  g.shade(smoothPath(edge), { w: 9, blur: 3.5, opacity: 0.55, colour: '#30345e' });
  // the button band
  g.path('M -10 142 L 8 142 L 8 268 L -10 268 Z', { fill: WHITE, h: 20, weave: 0.7 });
  g.shade('M 9.5 142 L 9.5 268', { w: 3, blur: 1.2, opacity: 0.6, colour: '#454a78' });
  g.seam('M 6 142 L 6 268', { stitch: '#a5a9c4' });
  g.gold(smoothPath(edge.map(([x, y]) => [x + 4, y])), 2.2);
  // the corset: boned, a gold line at its top, stitched channels
  g.path('M -10 264 L 325 256 L 325 400 L -10 400 Z', { fill: '#23264c', h: 10 });
  g.path('M -10 290 L 325 284', { stroke: LIGHT, w: 22, blur: 9, opacity: 0.7 });
  for (const x of [20, 58, 98, 142, 190, 236, 276]) {
    g.seam(`M ${x} 262 L ${x + 2} 400`, { stitch: '#6b6fa2' });
    g.path(`M ${x + 7} 270 L ${x + 9} 396`, { stroke: LIGHT, w: 6, blur: 2.4, opacity: 0.6, h: 16 });
  }
  g.gold('M -10 266 L 325 258', 3.2);
  g.gold('M 20 268 L 22 400', 1.8);
  g.shade('M -10 392 L 325 392', { w: 26, blur: 9, opacity: 0.45 });
  g.fold([[110, 300], [160, 292], [214, 300]], { w: 6, depth: 0.5 });
  g.fold([[104, 340], [150, 334], [206, 344]], { w: 6, depth: 0.5 });
  // the straps: stitched, a gold line on the inner edge
  g.gold('M 104 12 L 102 60 L 96 108 L 86 146', 2.2);
  g.seam('M 130 34 L 132 84 L 138 132 L 156 180', { stitch: '#6b6fa2' });
});

a.region('collar', [820, 334, 200, 60], { mm: [120, 44], ...PALE }, (g) => {
  g.fill(WHITE, { weave: 0.9 });
  g.shade('M -5 44 L 125 44', { w: 16, blur: 5, opacity: 0.45, colour: '#565c8a' });
  g.seam('M -5 5 L 125 5', { stitch: '#a5a9c4' });
  g.path('M -5 9 L 125 9', { stroke: NAVY, w: 1.6, h: 10 });
  for (let x = 6; x < 120; x += 12) g.path(`M ${x} 16 L ${x + 1} 42`, { stroke: SHADE, w: 1.8, blur: 0.8, opacity: 0.5, h: -20 });
});

// ---- the skirt, half of it: x from the front's middle to the back's, y down. A striped blue panel in front, navy over
// it, open at the sides of the panel, gold tendrils along the hem.
a.region('skirt', [404, 4, 340, 250], { mm: [300, 220] }, (g) => {
  g.fill(NAVY);
  for (const [x, w] of [[92, 20], [140, 26], [190, 20], [238, 26], [282, 18]]) g.path(`M ${x} 20 L ${x + 5} 225`, { stroke: LIGHT, w, blur: 10, opacity: 0.6 });
  for (const f of [[[74, -5], [78, 90], [72, 200]], [[116, -5], [112, 100], [120, 225]], [[164, -5], [168, 90], [160, 225]], [[212, -5], [208, 110], [216, 225]], [[260, -5], [264, 100], [256, 225]]]) g.fold(f, { w: 10, depth: 1 });
  g.path('M -10 -5 L 44 -5 L 56 225 L -10 225 Z', { fill: BLUE, h: -16, weave: 0.8 });
  for (let x = 4; x < 52; x += 6) g.path(`M ${x} -5 L ${x * 1.16} 225`, { stroke: '#7186c0', w: 0.8, opacity: 0.65, h: 4 });
  g.fold([[18, -5], [22, 80], [18, 200]], { w: 8, depth: 0.7 });
  g.shade('M 42 -5 L 54 225', { w: 10, blur: 4, opacity: 0.6 });
  g.gold('M 47 -5 L 59 225', 2.8);
  g.gold('M 60 206 L 305 206', 3.2);
  g.path('M 60 211 L 305 211', { stroke: GOLD, w: 1.2, h: 10 });
  g.gold('M -5 206 L 56 206', 2.6);
  vine(g, 64, 304, 196, { colour: GOLD, step: 36, size: 1.35, squeeze: 0.5 });
  vine(g, -9, 53, 197, { colour: '#c7a35c', step: 36, size: 1.2, squeeze: 0.5 });
  g.shade('M -5 0 L 305 0', { w: 34, blur: 12, opacity: 0.55 });
});

// ---- the apron: soft folds from the waist, a turned hem, a small whale of our own as embroidery
a.region('apron', [752, 4, 268, 268], { mm: [200, 200], ...PALE }, (g) => {
  g.fill(WHITE, { weave: 0.9 });
  g.gathers(-2, 70, 17, { depth: 0.75, colour: SHADE });
  for (const f of [[[52, 10], [40, 90], [48, 170]], [[98, 20], [104, 90], [96, 150]], [[150, 10], [162, 80], [154, 128]], [[24, 40], [18, 100], [30, 150]], [[176, 30], [184, 90], [172, 150]]]) g.fold(f, { w: 11, depth: 0.7, colour: '#5d6492' });
  g.shade('M -5 0 L 205 0', { w: 24, blur: 9, opacity: 0.4, colour: '#454a78' });
  // the whale: a round back, a pale belly, a tail held up, two drops
  const ink = '#2c3a72';
  const body = 'M 118 146 C 118 130 134 122 148 125 C 158 127 164 133 168 137 C 172 135 174 130 172 124 C 166 124 162 121 161 116 C 167 115 172 117 175 121 C 178 116 184 114 189 116 C 188 122 184 125 179 126 C 181 138 174 152 156 155 C 138 158 120 156 118 146 Z';
  const big = (d) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${(152 + (x - 150) * 0.80).toFixed(1)} ${(164 + (y - 138) * 1.15).toFixed(1)}`);
  g.path(big(body), { fill: ink, h: 22, weave: 0.3 });
  g.path(big('M 119 148 C 130 150 146 150 158 145 C 154 154 140 157 130 156 C 123 155 119 152 119 148 Z'), { fill: '#aeb9dc', h: 26, weave: 0.3 });
  g.path(big('M 126 141 L 126.1 141'), { stroke: '#e8ecf6', w: 3 });
  g.path(big('M 138 143 C 142 149 148 149 150 146'), { stroke: '#8fa0d2', w: 1.6 });
  for (const d of ['M 136 119 C 134 113 129 112 127 115', 'M 138 119 C 140 113 145 112 147 115']) g.path(big(d), { stroke: SKY, w: 1.8, h: 16 });
});

a.region('wband', [820, 400, 200, 40], { mm: [240, 34], ...PALE }, (g) => {
  g.fill(WHITE, { weave: 0.8 });
  g.seam('M -5 4 L 245 4', { stitch: '#a5a9c4' });
  g.seam('M -5 30 L 245 30', { stitch: '#a5a9c4' });
  g.shade('M -5 33 L 245 33', { w: 8, blur: 3, opacity: 0.4, colour: '#454a78' });
  for (const f of [[[20, 12], [60, 14], [100, 11]], [[120, 22], [160, 20], [210, 23]]]) g.fold(f, { w: 5, depth: 0.5, colour: SHADE });
});

// ---- the sleeve: x round the arm (170 of 240 outside), y from the puff to the cuff
a.region('sleeve', [404, 262, 220, 200], { mm: [240, 230] }, (g) => {
  g.fill(NAVY);
  for (const x of [30, 92, 150, 210]) g.path(`M ${x} -5 L ${x + 6} 235`, { stroke: LIGHT, w: 22, blur: 10, opacity: 0.55 });
  for (const f of [[[-4, 60], [60, 74], [130, 66]], [[100, 86], [170, 94], [244, 82]], [[10, 108], [70, 116], [150, 104]], [[130, 128], [190, 124], [244, 132]], [[-4, 190], [80, 184], [150, 196]]]) g.fold(f, { w: 9, depth: 0.75 });
  g.seam('M 6 -5 L 6 235', { stitch: '#6b6fa2' });
  g.gathers(-4, 34, 14, { depth: 0.8 });
});
a.region('puff', [632, 280, 180, 96], { mm: [300, 120] }, (g) => {
  g.fill(NAVY);
  g.path('M -5 56 L 305 56', { stroke: LIGHT, w: 44, blur: 16, opacity: 0.75 });
  g.gathers(-2, 66, 22, { depth: 1 });
  g.gathers(122, 58, 22, { depth: 1 });
  g.gold('M -5 3 L 305 3', 3);
});
a.region('cuff', [820, 280, 200, 48], { mm: [200, 44] }, (g) => {
  g.fill('#23264c');
  g.path('M -5 22 L 205 22', { stroke: LIGHT, w: 18, blur: 7, opacity: 0.7 });
  g.gold('M -5 5 L 205 5', 3.4);
  g.gold('M -5 39 L 205 39', 3.4);
  for (let x = 12.5; x < 205; x += 25) sparkles(g, [[x, 22, 8.5], [x + 12.5, 22, 3.6]], '#cfac68');
});

// ---- the flipper for an ear, seen from the front: root at x 0, tip at 120; navy above, a pale scalloped underside
a.region('fin', [4, 416, 240, 120], { mm: [120, 60] }, (g) => {
  g.fill('#28305f', { weave: 0 });
  g.path('M -5 12 C 40 4 80 14 125 26', { stroke: '#4a5796', w: 14, blur: 6, opacity: 0.75 });
  g.path('M -5 30 C 40 26 84 30 125 34', { stroke: '#1b2148', w: 7, blur: 4, opacity: 0.6 });
  let d = 'M -5 65 L -5 37';
  for (let i = 0; i < 9; i += 1) { const x = -5 + i * 14.5; d += ` Q ${x + 7.2} ${30 + i * 0.4} ${x + 14.5} ${39 + i * 0.4}`; }
  g.path(d + ' L 125 65 Z', { fill: '#cdd0e4', h: 10, weave: 0, edge: 1.2, edgeColour: '#1b2148' });
  for (let i = 0; i < 9; i += 1) { const x = -5 + i * 14.5; g.path(`M ${x + 14.5} ${40 + i * 0.4} Q ${x + 12} 52 ${x + 9} 64`, { stroke: '#7f86b4', w: 1.5, blur: 0.5, opacity: 0.8, h: -16 }); }
  g.shade('M -5 62 L 125 62', { w: 10, blur: 4, opacity: 0.35, colour: '#454a78' });
});
a.region('fin_back', [252, 468, 140, 68], { mm: [120, 60] }, (g) => {
  g.fill('#262d5a', { weave: 0 });
  g.path('M -5 18 C 40 10 80 20 125 30', { stroke: '#46528f', w: 16, blur: 7, opacity: 0.7 });
});

// ---- the tail: x round it (0 and 150 on top, 75 below), y from root to flukes
a.region('whale', [4, 544, 160, 200], { mm: [150, 520] }, (g) => {
  g.fill('#272d5a', { weave: 0 });
  for (const x of [0, 150]) g.path(`M ${x} -5 L ${x} 525`, { stroke: '#46528f', w: 34, blur: 14, opacity: 0.75 });
  g.path('M 75 -5 L 75 525', { stroke: '#6d7fb8', w: 40, blur: 14, opacity: 0.6 });
  for (let x = 52; x < 100; x += 7) g.path(`M ${x} -5 L ${x} 420`, { stroke: '#1d2248', w: 1.6, blur: 0.8, opacity: 0.55, h: -20 });
});
a.region('fluke', [172, 544, 150, 150], { mm: [100, 100] }, (g) => {
  g.fill('#272d5a', { weave: 0 });
  g.path('M 50 -5 L 50 105', { stroke: '#46528f', w: 40, blur: 16, opacity: 0.7 });
  for (const s of [-1, 1]) for (const k of [0.25, 0.5, 0.75]) g.path(`M 50 -4 Q ${50 + s * 40 * k} 40 ${50 + s * 56 * k} 104`, { stroke: '#1b2148', w: 2, blur: 1, opacity: 0.55, h: -16 });
  g.path('M -5 97 L 105 97', { stroke: '#6d7fb8', w: 7, blur: 3, opacity: 0.6 });
});

ribbon(a, 'bow', [632, 384, 90, 60], '#24274f', { line: GOLD, light: '#8f94cc' });
ribbon(a, 'bow_blue', [730, 384, 84, 60], SKY, { line: '#a9d2ec', shade: '#173f66' });
ribbon(a, 'bow_gold', [632, 452, 90, 40], '#a07a3a', { shade: '#3f2c10' });
a.region('sole', [730, 452, 180, 44], { mm: [240, 46] }, (g) => {
  g.fill('#1b1c36', { weave: 0 });
  g.path('M -5 12 L 245 12', { stroke: '#4a4e82', w: 7, blur: 3, opacity: 0.7 });
});
plain(a, 'navy', [404, 470, 60, 60], NAVY, { light: 0.06 });
plain(a, 'white', [470, 470, 60, 60], WHITE, { weave: 0.8 });
plain(a, 'gold', [536, 470, 60, 60], '#a8823f', { weave: 0, light: 0.35 });
a.region('brooch', [920, 452, 60, 60], { mm: [30, 30] }, (g) => {
  g.fill('#7a5c2a', { weave: 0 });
  g.path('M 15 3 A 12 12 0 1 0 15.01 3 Z', { fill: '#a9823f' });
  g.path('M 15 6 A 9 9 0 1 0 15.01 6 Z', { fill: '#3f86ae', edge: 1, edgeColour: '#1d3f5c' });
  g.path('M 11 10 A 3.4 2.4 0 1 0 11.01 10 Z', { fill: '#d6eef8', blur: 0.6, opacity: 0.8 });
});
// white stockings: close-knit, so nothing but a soft change of tone
a.region('stocking', [600, 500, 120, 120], { mm: [60, 60] }, (g) => {
  g.fill('#dcdde8', { weave: 0.25 });
});

frill(a, 'frill', 760, 70, { ...PALE, cloth: WHITE, shade: '#7b82ac', line: '#8d94b8' });
frill(a, 'lace', 840, 60, { ...PALE, cloth: WHITE, shade: '#7b82ac', edge: '#f4f4fa' });
braid(a, 'braid', 910, 12);
chain(a, 'chain', 932, 14);
void [mix, poly];

await a.write({ normal: 512 });
