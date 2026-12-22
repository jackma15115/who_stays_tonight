// 强哥's 「Out-RAM-an」: memory modules (green board, black chips, gold contacts, the notch), webbing, elastic, rib knit.
//   node pipeline/outfits/textures/atlas/ram.mjs      -> ram.png, ram_n.png, and halo.png (the light the bar throws on the wool)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { plain } from './common.mjs';
import { Atlas } from './paint.mjs';

const a = new Atlas('ram', { seed: 67 });

/** a module: x along it, y from its upper edge to the contacts. `chips`: how many; `flat`: they are painted (small ones) */
function module(g, chips, { flat = false, sticker = false } = {}) {
  const { W, H } = g;
  const k = H / 44;
  g.fill('#17553a', { weave: 0 });
  g.path(`M -5 ${H * 0.2} L ${W + 5} ${H * 0.2}`, { stroke: '#2a7a55', w: H * 0.4, blur: H * 0.14, opacity: 0.55 });
  for (let i = 0; i < W / (3.4 * k); i += 1) { // copper under the lacquer
    const x = i * 3.4 * k;
    g.path(`M ${x} ${H * 0.98} L ${x} ${H * (0.72 + 0.1 * g.rand())} l ${(g.rand() - 0.5) * 7 * k} ${-6 * k} L ${x + (g.rand() - 0.5) * 3 * k} ${H * 0.1}`, { stroke: '#3a8f66', w: 0.55 * k, opacity: 0.6 });
  }
  for (const y of [0.09, 0.71]) for (let i = 0; i < chips * 3; i += 1) { // resistors
    const x = ((i + 0.5) / (chips * 3)) * W;
    g.path(`M ${x - 1.1 * k} ${H * y} L ${x + 1.1 * k} ${H * y}`, { stroke: i % 3 ? '#1b1a18' : '#a8895a', w: 1.5 * k, cap: 'butt', h: 14 });
  }
  const step = (W - 6 * k) / chips;
  for (let i = 0; i < chips; i += 1) {
    const x = 3 * k + step * i + step * 0.1;
    g.path(`M ${x} ${H * 0.18} h ${step * 0.8} v ${H * 0.44} h ${-step * 0.8} Z`, { fill: '#0d0d10', stroke: '#06281a', w: 1.2 * k, h: 30 });
    if (flat) g.path(`M ${x + step * 0.05} ${H * 0.205} h ${step * 0.7}`, { stroke: '#7e8590', w: 1.3 * k, opacity: 0.85 });
    for (const y of [0.3, 0.37]) g.path(`M ${x + step * 0.14} ${H * y} h ${step * (0.34 + 0.2 * g.rand())}`, { stroke: '#80858e', w: 0.9 * k, opacity: 0.7 });
  }
  // the contacts: gold fingers with dark gaps, broken by the notch
  g.path(`M -5 ${H * 0.9} L ${W + 5} ${H * 0.9}`, { stroke: '#8e6420', w: H * 0.2, cap: 'butt' });
  const pitch = flat ? 3.1 * k : 2.1 * k;
  for (let x = pitch / 2; x < W; x += pitch) {
    g.path(`M ${x} ${H * 0.815} L ${x} ${H * 1.02}`, { stroke: '#e0b45c', w: pitch * 0.62, cap: 'butt', h: 10 });
    g.path(`M ${x - pitch * 0.12} ${H * 0.82} L ${x - pitch * 0.12} ${H}`, { stroke: '#fbe6ad', w: pitch * 0.16, cap: 'butt', opacity: 0.8 });
  }
  if (sticker) {
    g.path(`M ${W * 0.70} ${H * 0.2} h ${W * 0.2} v ${H * 0.34} h ${-W * 0.2} Z`, { fill: '#cfcabb', h: 34 });
    for (let i = 0; i < 16; i += 1) g.path(`M ${W * 0.715 + i * W * 0.0085} ${H * 0.24} v ${H * 0.13}`, { stroke: '#1c1c1e', w: (0.4 + g.rand()) * k, cap: 'butt' });
    for (const y of [0.42, 0.48]) g.path(`M ${W * 0.715} ${H * y} h ${W * (0.1 + 0.05 * g.rand())}`, { stroke: '#4a4a4c', w: 1.1 * k });
  }
}
a.region('big', [4, 4, 760, 240], { mm: [138, 44] }, (g) => module(g, 8));
a.region('small', [4, 252, 420, 190], { mm: [62, 28] }, (g) => module(g, 4, { flat: true }));
a.region('back', [432, 252, 332, 190], { mm: [62, 28] }, (g) => module(g, 5, { flat: true, sticker: true }));
a.region('chip', [772, 4, 120, 110], { mm: [14, 13] }, (g) => {
  g.fill('#131316', { weave: 0 });
  g.path('M -1 1 L 15 1', { stroke: '#8c939e', w: 1.6, blur: 0.4, opacity: 0.9 });
  g.path('M 1 -1 L 1 14', { stroke: '#4c5058', w: 1.4, blur: 0.4, opacity: 0.8 });
  for (const [y, l] of [[4.4, 8], [6.4, 6], [8.4, 7]]) g.path(`M 3 ${y} h ${l}`, { stroke: '#7b8089', w: 0.7, opacity: 0.75 });
  g.path('M 2.6 11 a 0.7 0.7 0 1 0 1.4 0 a 0.7 0.7 0 1 0 -1.4 0', { fill: '#5a5e66' });
});
// the light bar: white, for the game gives it its colour. Diodes behind frosted plastic: a hot middle, darker ends of every step
a.region('led', [772, 122, 248, 60], { mm: [36, 9] }, (g) => {
  g.fill('#4a4a4a', { weave: 0 });
  g.path('M -4 4.5 L 40 4.5', { stroke: '#bdbdbd', w: 5.6, blur: 1.2 });
  for (let x = 4.5; x < 36; x += 9) g.path(`M ${x - 1.6} 4.5 L ${x + 1.6} 4.5`, { stroke: '#ffffff', w: 5, blur: 1.4 });
});
plain(a, 'steel', [900, 4, 120, 50], '#9a9ca1', { weave: 0, light: 0.6 });
plain(a, 'black', [900, 62, 120, 50], '#17181b', { weave: 0, light: 0.2 });
// ---- webbing: ribbed nylon, stitched along both edges
a.region('web', [0, 450, 1024, 100], { mm: [420, 41] }, (g) => {
  g.fill('#33342c', { weave: 0.4 });
  for (let x = -2; x < 424; x += 2.2) g.path(`M ${x} -5 L ${x + 1.6} 46`, { stroke: '#15150f', w: 0.8, opacity: 0.75, h: -16 });
  for (const y of [9, 20.5, 32]) g.path(`M -5 ${y} L 425 ${y}`, { stroke: '#5b5c4e', w: 2.4, opacity: 0.35, blur: 0.8 });
  for (const y of [1.6, 39.4]) g.path(`M -5 ${y} L 425 ${y}`, { stroke: '#4c4d42', w: 3, h: 20 });
  for (const y of [4.6, 36.4]) g.path(`M -5 ${y} L 425 ${y}`, { stroke: '#a59a72', w: 0.9, dash: '3 1.8', cap: 'butt', h: 14 });
});
a.region('elastic', [0, 558, 1024, 40], { mm: [240, 11] }, (g) => {
  g.fill('#1b1b1a', { weave: 0.3 });
  for (let y = 1; y < 11; y += 1.8) g.path(`M -5 ${y} L 245 ${y}`, { stroke: '#4b4b48', w: 0.6, opacity: 0.8, h: 12 });
});
// ---- the jumper's rib knit
a.region('rib', [0, 606, 1024, 110], { mm: [330, 36] }, (g) => {
  const [base, dark, light] = ['#5f655c', '#30352e', '#8d9488'];
  g.fill(base, { weave: 0.5 });
  for (let x = 0; x < 336; x += 6.6) {
    g.path(`M ${x} -5 L ${x} 41`, { stroke: dark, w: 3, blur: 0.7, opacity: 0.85, h: -34 });
    for (let y = -1; y < 38; y += 3) g.path(`M ${x + 1.7} ${y} l 1.6 1.9 l 1.6 -1.9`, { stroke: light, w: 0.9, opacity: 0.55, h: 16 });
  }
  g.shade('M -5 36 L 335 36', { w: 8, blur: 3, opacity: 0.5 });
  g.shade('M -5 0 L 335 0', { w: 5, blur: 2, opacity: 0.4 });
});
await a.write({ cavity: 0.9, relief: 1.1 });

// the glow on the wool round the bar: black, with an alpha that fades to nothing (the lamp's colour comes from the game)
const [W, H] = [256, 128];
const out = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y += 1) {
  for (let x = 0; x < W; x += 1) {
    const u = Math.max(0, Math.abs((x + 0.5) / W - 0.5) * 2 - 0.42) / 0.58;
    const v = Math.abs((y + 0.5) / H - 0.5) * 2;
    const r = Math.min(1, Math.hypot(u, v));
    out.set([5, 5, 5, Math.round(255 * 0.62 * (1 - r) ** 2.2)], (y * W + x) * 4);
  }
}
await sharp(out, { raw: { width: W, height: H, channels: 4 } }).png().toFile(path.join(path.dirname(fileURLToPath(import.meta.url)), 'halo.png'));
