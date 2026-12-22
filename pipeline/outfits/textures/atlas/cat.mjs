// 薇薇安, the twin-star cat. Navy violet cloth with gold lines, white and lilac under it.
//   node pipeline/outfits/textures/atlas/cat.mjs
import { braid, chain, frill, fur, plain, pleats, sparkles } from './common.mjs';
import { Atlas, mix, poly, smoothPath, starPoints } from './paint.mjs';

const a = new Atlas('cat', { seed: 11 });
const NAVY = '#22234c', NAVY_LIGHT = '#363a6c', VIOLET = '#57418c', WHITE = '#e6e0ea', LILAC = '#8f84b4', BLUE = '#40509a';

// ---- the bodice, half of it (kit.py lays it on both sides). x: 0 the front's middle, 220 the side seam, 305 the back's
// middle; y: down from the neck. The outline is cut into the mesh from the same numbers.
const armhole = [[134, 14], [120, 58], [128, 104], [164, 156], [208, 186], [250, 214], [325, 252]];
const hem = [[325, 330], [220, 325], [150, 319], [70, 319], [26, 334], [0, 354], [-10, 358]];
a.shapes.bodice = [[-20, 10], [134, 10], ...armhole.slice(1), ...hem, [-20, 358]];
a.region('bodice', [4, 4, 392, 392], { mm: [305, 370] }, (g) => {
  g.fill(NAVY);
  // light and dark of the cups, princess seam over the bust
  g.path('M 44 214 C 44 160 148 160 148 214 C 148 266 44 266 44 214 Z', { fill: NAVY_LIGHT, blur: 16, opacity: 0.75, h: 10 });
  g.shade(smoothPath([[-5, 262], [40, 256], [96, 262], [150, 252], [230, 256]]), { w: 20, blur: 7, opacity: 0.55 });
  g.seam(smoothPath([[150, 142], [122, 176], [106, 214], [104, 262]]), { stitch: '#6d63a0' });
  g.seam(smoothPath([[208, 186], [206, 230], [204, 262]]), { stitch: '#6d63a0' });
  g.fold([[176, 176], [150, 200], [132, 226]], { w: 9, depth: 0.7 });
  g.fold([[196, 214], [168, 228], [140, 244]], { w: 8, depth: 0.7 });
  g.fold([[60, 250], [70, 232], [86, 220]], { w: 7, depth: 0.6 });
  g.fold([[86, 256], [96, 240], [100, 226]], { w: 6, depth: 0.6 });
  // the pale inset over the breastbone
  const inset = [[-8, 40], [12, 48], [40, 88], [60, 132], [62, 158], [36, 196], [0, 236], [-8, 240]];
  const line = `M ${inset.map((p) => p.join(' ')).join(' L ')}`;
  g.path(line + ' Z', { fill: WHITE, h: -14, weave: 0.7 });
  g.fold([[8, 66], [14, 110], [10, 170]], { w: 8, depth: 0.5, colour: LILAC });
  g.fold([[34, 104], [34, 140], [18, 190]], { w: 9, depth: 0.7, colour: LILAC, side: -1 });
  g.shade(line, { w: 9, blur: 4, opacity: 0.6, colour: '#4a3f70' });
  g.gold(line, 3.6);
  // the violet band under the bust: satin, drawn round, its folds running to the middle
  const top = [[-10, 262], [30, 262], [90, 268], [150, 262], [220, 264], [325, 272]];
  const bandShape = `${smoothPath(top)} L 325 372 L -10 372 Z`;
  g.path(bandShape, { fill: VIOLET, h: 6, weave: 0.35 });
  g.path(smoothPath([[-10, 288], [60, 284], [140, 282], [325, 290]]), { stroke: '#a88ae0', w: 9, blur: 4, opacity: 0.55, h: 24 });
  g.path(smoothPath([[-10, 318], [40, 306], [120, 302], [325, 310]]), { stroke: '#7f62bd', w: 6, blur: 3, opacity: 0.5, h: 16 });
  for (const f of [[[4, 300], [60, 293], [130, 293], [220, 298]], [[0, 332], [30, 316], [90, 311], [180, 314]], [[6, 276], [50, 275], [120, 275], [200, 274]]]) g.fold(f, { w: 6, depth: 0.8, colour: '#1c0f38', light: '#cdb8f4' });
  g.gold(smoothPath(top), 3.6);
  // the edges: a gold line a little inside the cut
  g.gold(smoothPath(armhole.map(([x, y]) => [x - 5, y + 4])), 3.2);
  g.gold(smoothPath(hem.map(([x, y]) => [x, y - 5])), 3.4);
  sparkles(g, [[84, 186, 7], [128, 198, 4.5], [176, 214, 5], [66, 208, 3.5]]);
});

a.region('collar', [832, 312, 188, 84], { mm: [120, 52] }, (g) => {
  g.fill(NAVY);
  g.path('M -5 12 L 130 12', { stroke: NAVY_LIGHT, w: 14, blur: 6, opacity: 0.8 });
  g.shade('M -5 50 L 130 50', { w: 16, blur: 5, opacity: 0.55 });
  g.gold('M -5 5 L 130 5', 3);
  g.gold('M -5 46 L 130 46', 3.2);
  g.path('M -5 26 L 130 26', { stroke: VIOLET, w: 7, h: 8, weave: 0.3 });
  for (let x = 12; x < 120; x += 24) g.path(poly(starPoints(x, 26, 6, 1.6, 4, -90, 0.9)), { fill: '#c9a869', h: 20 });
});

// ---- the skirt's front panel: x across, y down
a.region('panel', [404, 4, 232, 232], { mm: [190, 180] }, (g) => {
  g.fill('#282b5a');
  g.path('M 30 20 L 30 160', { stroke: NAVY_LIGHT, w: 26, blur: 11, opacity: 0.7 });
  g.path('M 118 0 L 126 170', { stroke: NAVY_LIGHT, w: 20, blur: 9, opacity: 0.6 });
  for (const f of [[[70, -5], [72, 60], [66, 130]], [[96, -5], [100, 50], [104, 110]], [[150, -5], [146, 70], [154, 150]], [[14, -5], [20, 50], [18, 100]]]) g.fold(f, { w: 9, depth: 0.9 });
  // a bright corner, as if the lining were turned out
  g.path('M 190 100 L 190 180 L 134 180 Z', { fill: BLUE, h: 8, weave: 0.4 });
  g.path('M 186 108 L 144 176', { stroke: '#8fa3e6', w: 6, blur: 3, opacity: 0.55 });
  g.gold('M 190 100 L 134 180', 3);
  g.gold('M 9 -5 L 9 169 L 181 169 L 181 -5', 5);
  g.path('M 18 -5 L 18 160 L 172 160 L 172 -5', { stroke: '#b98f48', w: 1.8, h: 12, opacity: 0.85 });
  sparkles(g, [[40, 132, 9], [58, 150, 4.5], [30, 104, 4], [92, 142, 5], [120, 128, 3.6], [70, 116, 3]]);
  g.shade('M -5 0 L 195 0', { w: 22, blur: 8, opacity: 0.5 });
});

a.region('puff', [404, 244, 232, 120], { mm: [300, 120] }, (g) => {
  g.fill(WHITE, { weave: 0.8 });
  g.gathers(-2, 74, 22, { depth: 0.9, colour: LILAC });
  g.gathers(122, 52, 20, { depth: 0.9, colour: LILAC });
  g.shade('M -5 0 L 305 0', { w: 16, blur: 6, opacity: 0.45, colour: '#5c5080' });
  g.shade('M -5 120 L 305 120', { w: 18, blur: 6, opacity: 0.5, colour: '#5c5080' });
});

a.region('belt', [404, 372, 232, 48], { mm: [240, 46] }, (g) => {
  g.fill(NAVY, { weave: 0.5 });
  g.path('M -5 16 L 245 16', { stroke: NAVY_LIGHT, w: 12, blur: 5, opacity: 0.9 });
  g.gold('M -5 5 L 245 5', 3.6);
  g.gold('M -5 41 L 245 41', 3.6);
  for (let x = 30; x < 240; x += 30) g.path(`M ${x} 12 L ${x} 34`, { stroke: '#000000', w: 1, opacity: 0.45, h: -20 });
});

// ---- the bell of the sleeve: x round the arm (0 and 340 under it, 170 on top), y from the elbow to the wrist
a.region('bell', [644, 4, 376, 300], { mm: [340, 230] }, (g) => {
  g.fill(NAVY);
  for (const x of [40, 120, 196, 268, 322]) g.path(`M ${x} 30 L ${x + 6} 220`, { stroke: NAVY_LIGHT, w: 22, blur: 10, opacity: 0.55 });
  g.gathers(-4, 150, 15, { depth: 0.95, wander: 0.4 });
  g.gathers(232, 120, 11, { depth: 0.6, wander: 0.3 });
  // the hem: a violet border between two gold lines, a star on the outer side, blue corners
  g.path('M -5 204 L 345 204', { stroke: VIOLET, w: 18, h: 6, weave: 0.35 });
  g.path('M -5 200 L 345 200', { stroke: '#9d80d8', w: 5, blur: 2.5, opacity: 0.6 });
  g.gold('M -5 193 L 345 193', 3.4);
  g.gold('M -5 219 L 345 219', 4);
  g.path('M -5 186 L 345 186', { stroke: '#a9823f', w: 1.1, h: 12, opacity: 0.85 });
  const v = 'M 122 193 L 170 118 L 218 193';
  g.path(v + ' Z', { fill: BLUE, h: 6, weave: 0.4 });
  g.path('M 146 184 L 170 142 L 194 184', { stroke: '#8fa3e6', w: 6, blur: 3, opacity: 0.5 });
  g.gold(v, 3);
  sparkles(g, [[96, 166, 6], [246, 160, 7], [262, 132, 3.6], [80, 140, 3.4], [300, 170, 4.5], [40, 168, 4.5], [170, 88, 5]]);
  g.shade('M -5 0 L 345 0', { w: 16, blur: 6, opacity: 0.5 });
});

a.region('lining', [644, 312, 180, 84], { mm: [180, 84] }, (g) => {
  g.fill(mix(VIOLET, '#8a70c8', 0.35), { weave: 0.3 });
  g.gathers(-2, 90, 9, { depth: 0.9 });
  g.shade('M -5 0 L 185 0', { w: 40, blur: 14, opacity: 0.6 });
});

// ---- the slouched knit leg warmer: x round the leg, y down
a.region('warmer', [4, 428, 220, 240], { mm: [300, 260] }, (g) => {
  g.fill(WHITE, { weave: 0.6 });
  for (let x = 0; x <= 300; x += 10) {
    g.path(`M ${x} -5 L ${x} 265`, { stroke: LILAC, w: 2.6, blur: 0.8, opacity: 0.5, h: -26 });
    g.path(`M ${x + 5} -5 L ${x + 5} 265`, { stroke: '#ffffff', w: 3, blur: 1, opacity: 0.35, h: 14 });
  }
  let up = 1;
  for (let y = 58; y < 250; y += 25) {
    for (const x0 of [-20, 130]) {
      const dx = x0 + (g.rand() - 0.5) * 60;
      g.fold([[dx, y], [dx + 50, y + 13 * up], [dx + 110, y + 4 * up], [dx + 160, y - 8 * up]], { w: 14, depth: 1.05, colour: '#6e6290' });
      up = -up;
    }
  }
  g.shade('M -5 36 L 305 36', { w: 8, blur: 3, opacity: 0.35, colour: '#5c5080' });
  g.path('M -5 40 L 305 40', { stroke: LILAC, w: 1.2, opacity: 0.8, h: -24 });
  g.shade('M -5 258 L 305 258', { w: 26, blur: 9, opacity: 0.5, colour: '#5c5080' });
});

// ---- the ears: outside fur, inside pink with pale fluff at the root
a.region('ear_out', [232, 428, 130, 160], { mm: [100, 120] }, (g) => {
  g.fill('#6a79cc', { weave: 0 });
  fur(g, { base: '#6675c8', dark: '#454fa0', light: '#a3b0ee', step: 4.2, length: 17, dir: [0, -1], spread: 0.22 });
  g.shade('M 0 122 L 100 122', { w: 30, blur: 12, opacity: 0.45, colour: '#1c1b48' });
});
a.region('ear_in', [370, 428, 130, 160], { mm: [100, 120] }, (g) => {
  g.fill('#d59cae', { weave: 0 });
  g.path('M 50 118 C 30 80 40 36 50 8 C 60 36 70 80 50 118', { stroke: '#a8607c', w: 24, fill: '#a8607c', blur: 11, opacity: 0.45 });
  g.path('M 24 100 C 26 60 40 30 50 14', { stroke: '#e6b6c2', w: 8, blur: 4, opacity: 0.55 });
  // the blue fur turns over the edge all round
  for (const s of [-1, 1]) for (let i = 0; i < 46; i += 1) {
    const t = i / 45;
    const x = 50 + s * 50 * (1 - t) ** 0.86;
    const y = 122 - 118 * t;
    g.path(`M ${x + s * 3} ${y + 6} L ${x - s * (7 + 5 * g.rand())} ${y - 6 - 5 * g.rand()}`, { stroke: mix('#6675c8', g.rand() < 0.5 ? '#454fa0' : '#a3b0ee', 0.5 * g.rand()), w: 3.4, h: 18 });
  }
  // fluff at the root
  for (let i = 0; i < 90; i += 1) {
    const x = 14 + 72 * g.rand();
    const l = 26 + 34 * g.rand() * (1 - Math.abs(x - 50) / 60);
    g.path(`M ${x} 124 Q ${x + (x - 50) * 0.02} ${124 - l * 0.6} ${50 + (x - 50) * 0.72 + (g.rand() - 0.5) * 8} ${124 - l}`, { stroke: g.rand() < 0.35 ? '#a99db8' : '#ece4ee', w: 2.6, opacity: 0.85, h: 18 });
  }
});

// ---- the star jewel from above; the mesh has the same outline and lifts the middle
a.region('gem', [508, 428, 160, 200], { mm: [40, 50] }, (g) => {
  g.fill('#8b6a35', { weave: 0 });
  const S = (r, i) => starPoints(20, 25, r, r * i, 4, -90, 1.25);
  g.path(poly(S(19.5, 0.42)), { fill: '#a5803f', h: 20 });
  g.path(poly(S(19.2, 0.42)), { stroke: '#e6cd90', w: 0.7, opacity: 0.9 });
  const o = S(16.6, 0.38);
  const tones = ['#ded8f2', '#98a4dc', '#7364b4', '#ac98dc', '#88aeda', '#c5bcec', '#5f519f', '#b7abe6'];
  for (let i = 0; i < 8; i += 1) g.path(poly([[20, 25], o[i], o[(i + 1) % 8]]), { fill: tones[i], h: 34 });
  for (let i = 0; i < 8; i += 1) g.path(`M 20 25 L ${o[i][0]} ${o[i][1]}`, { stroke: '#f4f0ff', w: i % 2 ? 0.3 : 0.55, opacity: 0.75 });
  g.path(poly(o), { stroke: '#4a3618', w: 0.6, opacity: 0.8 });
  g.path(poly(S(5, 0.3)), { fill: '#ffffff', opacity: 0.35, blur: 0.8 });
});

// ---- the tail: x round it, y from root to tip; blue running into violet
a.region('tail', [676, 428, 220, 300], { mm: [150, 520] }, (g) => {
  const at = (x, y) => (y < 260 ? mix('#5f6fc4', '#6b93d2', y / 260) : mix('#6b93d2', '#a272c4', Math.min(1, (y - 260) / 200)));
  for (let y = 0; y < 520; y += 20) g.path(`M -5 ${y + 10} L 155 ${y + 10}`, { stroke: at(0, y), w: 22, cap: 'butt' });
  g.weave.push(`<rect x="-20" y="-20" width="190" height="560" fill="#000"/>`);
  fur(g, { base: '', dark: '#41489a', light: '#c9d0f6', step: 6.5, length: 34, dir: [0.05, 1], spread: 0.2, colourAt: at });
});

a.region('sole', [904, 428, 116, 60], { mm: [240, 46] }, (g) => {
  g.fill('#5a5fae', { weave: 0 });
  for (const [x, c] of [[0, '#7ea6dc'], [50, '#8a6cc6'], [100, '#5c78c8'], [150, '#a686d8'], [200, '#6d9ad6'], [240, '#7ea6dc']]) g.path(`M ${x} -5 L ${x} 50`, { stroke: c, w: 34, blur: 12, opacity: 0.8 });
  g.path('M -5 14 L 245 14', { stroke: '#e8e8fa', w: 6, blur: 2.5, opacity: 0.6 });
  g.gold('M -5 4 L 245 4', 4);
  g.shade('M -5 46 L 245 46', { w: 12, blur: 4, opacity: 0.5 });
});

plain(a, 'navy', [904, 496, 56, 56], NAVY, { light: 0.06 });
plain(a, 'violet', [964, 496, 56, 56], VIOLET, { weave: 0.4, light: 0.2 });
plain(a, 'gold', [904, 560, 56, 56], '#a8823f', { weave: 0, light: 0.35 });
plain(a, 'black', [964, 560, 56, 56], '#1d1a2c', { weave: 0.3, light: 0.12 });
plain(a, 'white', [904, 624, 56, 56], WHITE, { weave: 0.8 });
plain(a, 'lilac', [964, 624, 56, 56], '#a898cc', { weave: 0.6, light: 0.15 });

pleats(a, 'pleat', 752, 130, { cloth: WHITE, count: 16, width: 20, drop: 120 });
frill(a, 'frill', 892, 64, { cloth: WHITE, line: '#9a86c6' });
braid(a, 'braid', 966, 12);
chain(a, 'chain', 988, 14);

await a.write({ normal: 512 });
