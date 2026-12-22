// 托尼's 「甲方买单」: black satin for the shawl collar, bottle green velvet for the cummerbund and the pocket square, a gold-rimmed
// name plate, shirt linen, gold.
//   node pipeline/outfits/textures/atlas/client.mjs
import { goldParts, linen, satinLapel } from './rich.mjs';
import { Atlas } from './paint.mjs';

const a = new Atlas('client', { seed: 91 });
satinLapel(a, 'lapel', [4, 4, 480, 480]);
const GREEN = { base: '#0d2f25', deep: '#030d0a', light: '#34705a' };
a.region('sash', [492, 4, 380, 300], { mm: [124, 98] }, (g) => {
  g.fill(GREEN.base, { weave: 0.12 });
  for (let k = 0; k < 7; k += 1) { // pleats, each lit along its back and dark where the next one tucks under
    const y = 7 + k * 14;
    g.path(`M -5 ${y - 1.6} C 30 ${y - 3.4} 90 ${y - 0.4} 130 ${y - 2.2}`, { stroke: GREEN.light, w: 4.6, blur: 2.1, opacity: 0.55, h: 12 });
    g.path(`M -5 ${y + 6.4} C 40 ${y + 5} 84 ${y + 7.4} 130 ${y + 6}`, { stroke: GREEN.deep, w: 4.2, blur: 1.1, opacity: 0.95, h: -30 });
  }
  for (let i = 0; i < 500; i += 1) g.path(`M ${g.rand() * 124} ${g.rand() * 98} l ${g.rand() - 0.5} 1.6`, { stroke: i % 3 ? GREEN.deep : GREEN.light, w: 0.4, opacity: 0.35 });
});
a.region('square', [492, 312, 380, 160], { mm: [90, 40] }, (g) => {
  g.fill('#0f382d', { weave: 0.35 });
  for (const x of [15, 45, 75]) {
    g.path(`M ${x - 12} 42 L ${x} 2 L ${x + 12} 42`, { stroke: GREEN.light, w: 5, blur: 2.2, opacity: 0.5 });
    g.path(`M ${x} -2 L ${x + 1} 42`, { stroke: GREEN.deep, w: 2.4, blur: 0.9, opacity: 0.8, h: -20 });
  }
  g.shade('M -5 40 L 95 40', { w: 18, blur: 6, opacity: 0.7, colour: GREEN.deep });
});
// ---- the plate: ivory enamel, printed for the other side of the contract; the first character pasted over
a.region('plate', [4, 492, 470, 218], { mm: [80, 37] }, (g) => {
  g.fill('#8f6d31', { weave: 0 });
  g.path('M 0 2 L 80 1', { stroke: '#f1dca4', w: 3, blur: 0.8, opacity: 0.8 });
  g.path('M 3.6 3.4 h 72.8 v 30.2 h -72.8 Z', { fill: '#e4dcc8', h: -16 });
  g.path('M 3.6 3.4 h 72.8 v 30.2 h -72.8 Z', { stroke: '#5d4418', w: 0.7 });
  g.text('乙方', 41, 27.6, 25, { colour: '#1c1a18', weight: 800, spacing: 6 });
  // the sticker: a shade whiter, crooked, its lower corner coming off
  g.path('M 9.2 5.4 L 39.6 4.2 L 40.6 31.0 L 14.4 32.4 Q 10.4 32.2 10.2 28.4 Z', { fill: '#33291a', opacity: 0.55, blur: 0.9 });
  g.path('M 8.4 4.6 L 39.0 3.6 L 40.0 30.2 L 14.0 31.6 L 9.4 26.8 Z', { fill: '#f4efe2', h: 22 });
  g.path('M 14.0 31.6 L 9.4 26.8 L 14.6 26.2 Z', { fill: '#b9ae98', h: 30 });
  g.text('甲', 24.6, 27.0, 25, { colour: '#8d1a1c', weight: 700, turn: -3 });
});
linen(a, 'linen', [492, 480, 250, 90]);
goldParts(a, [492, 580], { stone: '#0f3a2c', glint: '#6fc0a0' });
await a.write({ cavity: 0.9, relief: 1.0 });
