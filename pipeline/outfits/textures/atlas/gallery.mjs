// 可可's 「开幕酒会」: a short slip of heavy satin, old champagne gold, hung from chain with a loose cowl of cloth at the
// breast; gold on her arm and round her neck, with the cork of tonight's champagne for a pendant; and on her waist the red
// dot that galleries put beside a picture when it is sold.
//   node pipeline/outfits/textures/atlas/gallery.mjs
import { Atlas, smoothPath } from './paint.mjs';

const a = new Atlas('gallery', { seed: 73 });
const G = { base: '#a98c76', dark: '#36231c', light: '#fff0e0' }; // champagne that has stood a while

// right half of the front, x 305 the middle: from under the cowl to the strap, under the arm, down to a back left bare
a.shapes.right = [[305, 186], [340, 174], [366, 148], [381, 112], [394, 104], [404, 122], [420, 152], [446, 180], [480, 204], [516, 236], [556, 274], [600, 298], [625, 302]];
const satin = (g) => g.fill(G.base, { weave: 0.12 });
const folds = (g, lines, w = 12, depth = 1) => { for (const f of lines) g.fold(f, { w, depth, colour: G.dark, light: G.light }); };

a.region('bodice', [4, 4, 640, 452], { mm: [610, 430] }, (g) => {
  satin(g);
  for (const x of [112, 498]) g.path(`M ${x} 150 C ${x + 6} 260 ${x - 4} 340 ${x} 440`, { stroke: G.dark, w: 86, blur: 26, opacity: 0.66 });
  for (const x of [224, 386]) g.path(`M ${x} 188 L ${x + (x - 305) * 0.08} 226`, { stroke: G.light, w: 48, blur: 20, opacity: 0.5 });
  // cut on the bias: it pulls from her right breast across to the left hip
  folds(g, [
    [[176, 236], [250, 296], [340, 340], [452, 366]], [[196, 266], [268, 324], [350, 360], [452, 380]], [[150, 262], [220, 330], [320, 380], [440, 396]],
    [[396, 262], [418, 306], [440, 344], [456, 366]], [[430, 240], [444, 296], [456, 340], [462, 362]], [[340, 280], [380, 316], [420, 346], [452, 362]],
  ], 13, 0.95);
  g.path(smoothPath([[232, 262], [312, 312], [420, 348]]), { stroke: G.light, w: 12, blur: 6, opacity: 0.4 });
});
a.region('cowl', [652, 4, 368, 216], { mm: [184, 108] }, (g) => {
  satin(g);
  // v down: the loose edge, then one swag under another
  for (const [y, k] of [[6, 0.9], [36, 1], [66, 1], [94, 0.8]]) {
    g.path(`M -4 ${y} L 188 ${y}`, { stroke: G.light, w: 11, blur: 4.5, opacity: 0.62 * k });
    g.path(`M -4 ${y + 14} L 188 ${y + 14}`, { stroke: G.dark, w: 13, blur: 4.5, opacity: 0.85 * k, h: -26 });
  }
  g.path('M -4 1.6 L 188 1.6', { stroke: '#fff8e8', w: 2, opacity: 0.6, h: 20 });
  for (const x of [0, 184]) g.path(`M ${x} -4 L ${x} 112`, { stroke: G.dark, w: 34, blur: 10, opacity: 0.6 });
});
a.region('skirt', [4, 466, 760, 300], { mm: [900, 340] }, (g) => {
  satin(g);
  for (const x of [190, 710]) g.path(`M ${x} -5 L ${x} 345`, { stroke: G.dark, w: 120, blur: 34, opacity: 0.5 });
  folds(g, [
    [[560, 6], [470, 60], [380, 130], [300, 220]], [[562, 14], [500, 90], [430, 180], [370, 300]], [[566, 10], [540, 110], [505, 220], [470, 330]],
    [[556, 4], [430, 30], [300, 76], [180, 130]], [[572, 10], [590, 120], [600, 230], [596, 330]], [[580, 6], [650, 90], [700, 190], [730, 320]],
  ], 16, 1);
  for (const f of [[[520, 60], [420, 150], [350, 260]], [[552, 60], [520, 170], [488, 300]]]) g.path(smoothPath(f), { stroke: G.light, w: 16, blur: 8, opacity: 0.42 });
  g.shade('M -5 0 L 905 0', { w: 36, blur: 14, opacity: 0.5 });
  g.path('M -5 331 L 905 331', { stroke: G.light, w: 2, opacity: 0.4, h: 16 });
});
// ---- the metal: old silver (gold drowns in the gold of the cloth). The regions keep their names
const gold = (g, w, h) => {
  g.fill('#70757f', { weave: 0 });
  g.path(`M -2 ${h * 0.26} L ${w + 2} ${h * 0.26}`, { stroke: '#f3f7ff', w: h * 0.3, blur: h * 0.1, opacity: 0.9 });
  g.path(`M -2 ${h * 0.82} L ${w + 2} ${h * 0.82}`, { stroke: '#1d2027', w: h * 0.3, blur: h * 0.1, opacity: 0.9 });
};
a.region('chain', [0, 984, 1024, 20], { mm: [256, 5], pad: 1 }, (g) => {
  g.fill('#15171c', { weave: 0 });
  for (let i = 0; i < 64; i += 1) {
    const x = i * 4 + 2;
    g.path(`M ${x - 1.7} 2.5 a 1.7 2 0 1 0 3.4 0 a 1.7 2 0 1 0 -3.4 0`, { fill: i % 2 ? '#8f96a3' : '#c3cad6', h: 24 });
    g.path(`M ${x - 0.9} 1.5 a 0.7 0.6 0 1 0 1.4 0 a 0.7 0.6 0 1 0 -1.4 0`, { fill: '#ffffff' });
  }
});
a.region('gold', [772, 560, 60, 56], { mm: [16, 16] }, (g) => gold(g, 16, 16));
a.region('cuff', [4, 776, 420, 90], { mm: [260, 56] }, (g) => {
  gold(g, 260, 56);
  for (const y of [7, 28, 49]) { g.path(`M -4 ${y} H 264`, { stroke: '#14161b', w: 2.4, opacity: 0.8, h: -20 }); g.path(`M -4 ${y + 2.4} H 264`, { stroke: '#ffffff', w: 1.4, opacity: 0.8, h: 18 }); }
  for (let x = 6; x < 260; x += 13) g.path(`M ${x} 12 L ${x + 6} 23 M ${x + 6} 33 L ${x} 44`, { stroke: '#1d2027', w: 1.8, opacity: 0.75, h: -16 });
});
// ---- the cork: granular, branded; its wire cap is gold
a.region('cork', [772, 466, 110, 84], { mm: [92, 40] }, (g) => {
  g.fill('#a86c3a', { weave: 0.6 });
  for (let i = 0; i < 150; i += 1) { const x = 92 * g.rand(); const y = 40 * g.rand(); g.path(`M ${x} ${y} l ${2 * g.rand()} ${1.6 * g.rand()}`, { stroke: g.rand() < 0.6 ? '#4a2a12' : '#c08a52', w: 0.6 + 1.1 * g.rand(), opacity: 0.8 }); }
  g.text('BRUT', 46, 32, 6.6, { colour: '#1e0d04', weight: 900, spacing: 1 });
  g.shade('M -2 40 L 94 40', { w: 8, blur: 3, opacity: 0.5 });
});
a.region('dot', [892, 466, 100, 100], { mm: [30, 30] }, (g) => {
  g.fill('#a81420', { weave: 0 });
  g.path('M 15 1 a 14 14 0 1 0 0.01 0 Z', { stroke: '#cf3a40', w: 0.8 });
  g.text('已售', 15, 19, 11, { colour: '#f3e9e0', weight: 800 });
});
// ---- plain
a.region('lining', [840, 580, 90, 60], { mm: [60, 40] }, (g) => g.fill('#3a2c20', { weave: 0.4 }));
a.region('black', [940, 580, 60, 60], { mm: [20, 20] }, (g) => g.fill('#0f0e12', { weave: 0 }));
await a.write({ cavity: 0.9, relief: 1.2 });
