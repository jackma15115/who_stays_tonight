// 老周's leather, 「显卡管够」: black hide with the grey bloom that wear gives it, steel zips and snaps, a charcoal tee under it.
//   node pipeline/outfits/textures/atlas/biker.mjs
import { plain } from './common.mjs';
import { Atlas } from './paint.mjs';

const a = new Atlas('biker', { seed: 91 });
export const SKIN = { base: '#27272c', dark: '#0e0e11', light: '#5c5c66' };

/** Black leather: cloudy bloom, fine cracks, soft creases that catch the light on one side. */
export function leather(g, { tone = SKIN, creases = 40, bloom = 8, fine = 60 } = {}) {
  g.fill(tone.base, { weave: 0.12 });
  for (let i = 0; i < bloom; i += 1) {
    const [x, y, r] = [g.rand() * g.W, g.rand() * g.H, 12 + 30 * g.rand()];
    g.path(`M ${x - r} ${y} q ${r * 0.5} ${-r * 0.6} ${r} ${-r * 0.15} t ${r} ${r * 0.3} q ${-r * 0.6} ${r * 0.6} ${-r * 1.1} ${r * 0.35} Z`, { fill: i % 3 ? tone.light : tone.dark, blur: r * 0.4, opacity: 0.38 });
  }
  for (let i = 0; i < creases; i += 1) {
    const [x, y, t, l] = [g.rand() * g.W, g.rand() * g.H, (g.rand() - 0.5) * 1.6, 10 + 26 * g.rand()];
    const [dx, dy] = [Math.cos(t) * l, Math.sin(t) * l];
    const bow = (g.rand() - 0.5) * 9;
    g.path(`M ${x} ${y} q ${dx * 0.5 - bow} ${dy * 0.5 + bow} ${dx} ${dy}`, { stroke: tone.dark, w: 1.7, blur: 0.5, opacity: 0.7, h: -20 });
    g.path(`M ${x + 0.8} ${y + 1.7} q ${dx * 0.5 - bow} ${dy * 0.5 + bow} ${dx} ${dy}`, { stroke: tone.light, w: 1.1, blur: 0.4, opacity: 0.6, h: 12 });
  }
  for (let i = 0; i < fine; i += 1) {
    const [x, y, t] = [g.rand() * g.W, g.rand() * g.H, g.rand() * Math.PI];
    g.path(`M ${x} ${y} l ${Math.cos(t) * 5} ${Math.sin(t) * 5}`, { stroke: i % 2 ? tone.dark : tone.light, w: 0.6, opacity: 0.4, h: -6 });
  }
}
/** a sewn edge: the leather turned over, worn grey on its ridge, a row of stitches inside it */
function hem(g, d, inner, { w = 5 } = {}) {
  g.path(d, { stroke: SKIN.dark, w: w * 1.9, blur: 1.4, opacity: 0.7 });
  g.path(d, { stroke: '#34343a', w, h: 30 });
  g.path(d, { stroke: '#83838d', w: w * 0.28, blur: 0.4, opacity: 0.75, h: 36 });
  if (inner) {
    g.path(inner, { stroke: '#000000', w: 2.2, blur: 0.7, opacity: 0.7, h: -26 });
    g.path(inner, { stroke: '#77777f', w: 0.9, dash: '3.4 2.6', cap: 'butt', opacity: 0.85, h: 10 });
  }
}

// ---- the lapel: x along the opening from the neck (0) to the zip (300), y from the roll (0) out to the edge
a.region('lapel', [4, 4, 620, 230], { mm: [300, 110] }, (g) => {
  leather(g, { creases: 26, bloom: 9 });
  g.path('M -5 9 L 305 9', { stroke: '#5a5a63', w: 11, blur: 5, opacity: 0.6, h: 24 }); // light on the roll
  g.shade('M -5 32 L 305 32', { w: 20, blur: 9, opacity: 0.5 });
  hem(g, 'M -5 107 L 305 107', 'M -5 99 L 305 99');
});
a.region('collar', [4, 242, 620, 130], { mm: [440, 56] }, (g) => {
  leather(g, { creases: 24, bloom: 7 });
  hem(g, 'M -5 3 L 445 3', 'M -5 11 L 445 11');
  for (const y of [22, 30, 38]) g.path(`M -5 ${y} L 445 ${y}`, { stroke: '#000000', w: 1.4, blur: 0.4, opacity: 0.45, h: -14 });
  g.shade('M -5 56 L 445 56', { w: 20, blur: 7, opacity: 0.7 });
});
// ---- plain leather for belt, epaulettes, pocket welts, the storm flap
a.region('hide', [4, 380, 620, 230], { mm: [320, 118] }, (g) => leather(g, { creases: 44, bloom: 12 }));
a.region('belt', [4, 618, 620, 74], { mm: [420, 46] }, (g) => {
  leather(g, { creases: 26, bloom: 6 });
  hem(g, 'M -5 3 L 425 3', 'M -5 9 L 425 9', { w: 4 });
  hem(g, 'M -5 43 L 425 43', 'M -5 37 L 425 37', { w: 4 });
  for (let x = 22; x < 420; x += 18) {
    g.path(`M ${x - 2.4} 23 a 2.4 2.4 0 1 0 4.8 0 a 2.4 2.4 0 1 0 -4.8 0`, { fill: '#050506', stroke: '#8d8d95', w: 1, h: -20 });
  }
});
a.region('strap', [4, 700, 300, 80], { mm: [130, 36] }, (g) => {
  leather(g, { creases: 14, bloom: 4 });
  hem(g, 'M -5 3 L 135 3', 'M -5 8.5 L 135 8.5', { w: 4 });
  hem(g, 'M -5 33 L 135 33', 'M -5 27.5 L 135 27.5', { w: 4 });
  hem(g, 'M 127 -5 L 127 41', 'M 121 6 L 121 30', { w: 4 });
});
// ---- a zip as wide as the picture (it repeats): tape, and two rows of steel teeth biting into each other
a.region('zip', [0, 790, 1024, 40], { mm: [256, 10] }, (g) => {
  g.fill('#0b0b0d', { weave: 0.6 });
  for (const y of [0.8, 9.2]) g.path(`M -5 ${y} L 261 ${y}`, { stroke: '#2b2b31', w: 1.4, h: 12 });
  g.path('M -5 5 L 261 5', { stroke: '#000000', w: 5.2, opacity: 0.8 });
  for (let x = 0; x < 256; x += 4) {
    g.path(`M ${x + 0.7} 2.6 L ${x + 0.7} 5.6`, { stroke: '#b4b8c0', w: 1.8, cap: 'butt', h: 40 });
    g.path(`M ${x + 2.7} 4.4 L ${x + 2.7} 7.4`, { stroke: '#cdd1d8', w: 1.8, cap: 'butt', h: 40 });
    g.path(`M ${x + 0.4} 2.9 L ${x + 0.4} 5.2 M ${x + 2.4} 4.7 L ${x + 2.4} 7`, { stroke: '#e2e5ea', w: 0.5, cap: 'butt', opacity: 0.8 });
  }
});
// ---- the tee in the opening: charcoal knit with a ribbed neck. x across the chest (0..220, 110 the middle), y down
a.shapes.opening = [[40, 0], [180, 0], [184, 44], [166, 134], [139, 221], [122, 166], [82, 116], [36, 50]];
a.region('tee', [632, 4, 388, 420], { mm: [220, 238] }, (g) => {
  g.fill('#54555c', { weave: 1.6 });
  for (let x = 0; x < 220; x += 3.2) g.path(`M ${x} -5 L ${x} 243`, { stroke: x % 2 ? '#43444a' : '#65666e', w: 0.9, opacity: 0.35 });
  g.fold([[70, 40], [96, 110], [126, 214]], { w: 14, depth: 0.9, colour: '#0f0f12' });
  g.fold([[158, 44], [140, 120], [136, 200]], { w: 12, depth: 0.8, colour: '#0f0f12' });
  g.path('M 20 8 C 60 52 160 52 200 8', { stroke: '#1d1d21', w: 24, blur: 2, opacity: 0.6 });
  g.path('M 20 2 C 60 46 160 46 200 2', { stroke: '#5e5f67', w: 17, h: 22, weave: 1 });
  for (let i = 0; i <= 60; i += 1) {
    const t = i / 60;
    const x = 20 + 180 * t;
    const y = 2 + 132 * t * (1 - t);
    g.path(`M ${x} ${y - 8} L ${x + (t - 0.5) * -3} ${y + 8}`, { stroke: '#232428', w: 1.1, opacity: 0.7, h: -10 });
  }
  g.path('M 20 11 C 60 55 160 55 200 11', { stroke: '#17171a', w: 1.4, opacity: 0.9, h: -20 });
  g.shade('M 36 40 L 82 116 L 122 166 L 139 221 L 166 134 L 184 40', { w: 26, blur: 9, opacity: 0.75 }); // in the shade of the lapels
});
// ---- steel, lit from above
a.region('steel', [632, 436, 120, 120], { mm: [30, 30] }, (g) => {
  g.fill('#a5a9b1', { weave: 0 });
  g.path('M 0 6 L 30 3', { stroke: '#d9dde3', w: 9, blur: 3, opacity: 0.8 });
  g.path('M 0 25 L 30 27', { stroke: '#2f3238', w: 10, blur: 3, opacity: 0.8 });
  for (let i = 0; i < 24; i += 1) g.path(`M ${g.rand() * 30} ${g.rand() * 30} l ${3 + 5 * g.rand()} ${(g.rand() - 0.5) * 0.8}`, { stroke: i % 2 ? '#aeb3bc' : '#565a62', w: 0.3, opacity: 0.6 });
});
plain(a, 'dark', [764, 436, 80, 80], '#0b0b0d', { weave: 0.3 });
await a.write({ cavity: 0.9, relief: 1.15 });
