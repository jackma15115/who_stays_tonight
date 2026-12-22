// 阿杰's 「期权兑现」: black satin for the lapels, a black silk bow tie left undone, the staff card on its lanyard still round his
// neck, the red corsage every guest at the bell gets, gold, shirt linen.
//   node pipeline/outfits/textures/atlas/ipo.mjs
import { Atlas } from './paint.mjs';
import { SATIN, goldParts, linen, satinLapel, trainers } from './rich.mjs';

const a = new Atlas('ipo', { seed: 97 });
satinLapel(a, 'lapel', [4, 4, 440, 440]);
// ---- the tie: x across it, y from the neck to its end
a.region('tie', [452, 4, 110, 440], { mm: [44, 190] }, (g) => {
  g.fill(SATIN.base, { weave: 0.1 });
  for (let y = 0; y < 190; y += 1.7) g.path(`M -2 ${y} L 46 ${y + 0.8}`, { stroke: '#000000', w: 0.6, opacity: 0.35 });
  for (const [x, w, o] of [[10, 7, 0.75], [31, 5, 0.5]]) g.path(`M ${x} -5 C ${x + 4} 60 ${x - 4} 120 ${x + 2} 195`, { stroke: '#66718c', w, blur: w * 0.5, opacity: o });
  g.fold([[22, -4], [19, 60], [23, 110]], { w: 4, depth: 1.1 });
  for (const x of [1.2, 42.8]) g.path(`M ${x} -5 L ${x} 195`, { stroke: '#2b3346', w: 1.8, h: 16 });
});
// ---- the corsage: folded satin petals (one strip), the ribbon with its two words
const RED = { base: '#6d1019', deep: '#2a0409', light: '#b8434b' };
a.region('petal', [570, 4, 200, 150], { mm: [60, 45] }, (g) => {
  g.fill(RED.base, { weave: 0.1 });
  g.path('M -5 40 C 20 34 40 34 65 40', { stroke: RED.light, w: 12, blur: 5, opacity: 0.7 });
  g.shade('M -5 0 L 65 0', { w: 26, blur: 9, opacity: 0.95, colour: RED.deep });
  for (const x of [15, 30, 45]) g.path(`M ${x} -3 C ${x + 2} 14 ${x - 2} 30 ${x} 48`, { stroke: RED.deep, w: 2.4, blur: 0.9, opacity: 0.8, h: -20 });
});
a.region('ribbon', [778, 4, 130, 440], { mm: [30, 100] }, (g) => {
  g.fill(RED.base, { weave: 0.12 });
  g.path('M 7 -5 C 9 40 5 70 8 105', { stroke: RED.light, w: 6, blur: 3, opacity: 0.55 });
  g.path('M 23 -5 C 21 40 25 70 22 105', { stroke: RED.light, w: 4, blur: 2, opacity: 0.35 });
  g.shade('M -5 0 L 35 0', { w: 22, blur: 7, opacity: 0.8, colour: RED.deep });
  ['敲', '钟', '嘉', '宾'].forEach((word, i) => g.text(word, 15, 30 + i * 21.5, 19.5, { colour: '#e3bf72', weight: 800 }));
  for (const x of [1, 29]) g.path(`M ${x} -5 L ${x} 105`, { stroke: '#c79a4a', w: 0.9, opacity: 0.8, h: 10 });
});
// ---- the staff card: the company's, worn at the corners; he was number seven
a.region('card', [570, 162, 200, 282], { mm: [54, 76] }, (g) => {
  g.fill('#d7d9dc', { weave: 0 });
  g.path('M -2 -2 h 58 v 17 h -58 Z', { fill: '#22395f' });
  g.path('M -2 14.6 h 58', { stroke: '#5b7fb4', w: 0.9 });
  g.text('研发部', 27, 11.8, 10.4, { colour: '#dfe6f0', weight: 700, spacing: 1.5 });
  g.path('M 14 19.5 h 26 v 28 h -26 Z', { fill: '#8f9aa8' });
  g.path('M 16 47.5 C 17 39.5 22 37.8 27 37.8 C 32 37.8 37 39.5 38 47.5 Z', { fill: '#3b4149' });
  g.path('M 21 30 C 21 23.6 33 23.6 33 30 C 33 38.6 21 38.6 21 30 Z', { fill: '#cfa88c' });
  g.path('M 19.8 31 C 17.8 20.4 25 20.2 27.5 20.6 C 35.6 20.4 35.8 26.6 34.2 31.6 L 32.6 27.6 L 29 28.6 L 25.6 26.8 L 22 29 Z', { fill: '#1d1815' });
  g.path('M 21.4 30.6 h 4.6 v 3 h -4.6 Z M 28 30.6 h 4.6 v 3 h -4.6 Z M 26 31.6 h 2', { stroke: '#111418', w: 0.9 });
  g.text('工号 0007', 27, 57.5, 8.4, { colour: '#1d2733', weight: 800 });
  g.path('M 9 62.4 h 36 M 9 66 h 28', { stroke: '#7f8792', w: 1.3 });
  g.path('M 0.6 0.6 h 52.8 v 74.8 h -52.8 Z', { stroke: '#f2f4f6', w: 1.6, h: 18 });
});
a.region('lanyard', [4, 452, 760, 34], { mm: [380, 14] }, (g) => {
  g.fill('#22395f', { weave: 0.9 });
  for (const y of [1.2, 12.8]) g.path(`M -5 ${y} L 385 ${y}`, { stroke: '#142340', w: 1.8, h: -12 });
  for (let x = 22; x < 380; x += 54) g.path(`M ${x} 7 h 11 M ${x + 15} 7 h 4`, { stroke: '#9fb6d8', w: 2.6, opacity: 0.8 });
});
a.region('steel', [772, 452, 60, 60], { mm: [14, 14] }, (g) => {
  g.fill('#7d838c', { weave: 0 });
  g.path('M 0 3 L 14 2', { stroke: '#e6ebf2', w: 4, blur: 1.4, opacity: 0.8 });
  g.path('M 0 12 L 14 12.6', { stroke: '#23272d', w: 4, blur: 1.6, opacity: 0.8 });
});
linen(a, 'linen', [4, 494, 250, 90], { base: '#cdccd0', light: '#e8e8ec', dark: '#55565e' });
goldParts(a, [270, 520], { stone: '#0b0d14', glint: '#7f8bb0' });
trainers(a, 'trainer', [4, 700, 300, 314]);
await a.write({ cavity: 0.9, relief: 1.0 });
