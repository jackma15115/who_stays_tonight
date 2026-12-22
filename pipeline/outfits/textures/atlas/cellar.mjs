// 老周's 「酒窖主人」: black satin for the lapels and the turned cuffs, a crimson silk scarf with a small gold pattern,
// shirt linen, cords, gold.
//   node pipeline/outfits/textures/atlas/cellar.mjs
import { plain } from './common.mjs';
import { Atlas } from './paint.mjs';

const a = new Atlas('cellar', { seed: 53 });
const SATIN = { base: '#141318', sheen: '#5b5762', deep: '#050407' };

/** satin: long soft bands of light that follow the way it is pulled */
function satin(g, bands) {
  g.fill(SATIN.base, { weave: 0.08 });
  for (const [d, w, o] of bands) g.path(d, { stroke: SATIN.sheen, w, blur: w * 0.42, opacity: o });
}
a.region('lapel', [4, 4, 500, 500], { mm: [300, 300] }, (g) => {
  satin(g, [['M -5 40 C 80 60 200 20 305 46', 34, 0.5], ['M -5 120 C 90 100 210 140 305 112', 30, 0.42], ['M -5 206 C 100 226 190 190 305 214', 34, 0.48], ['M -5 280 C 100 262 200 290 305 270', 24, 0.35]]);
  for (let y = 0; y < 300; y += 2.4) g.path(`M -5 ${y} L 305 ${y + 1}`, { stroke: '#000000', w: 0.8, opacity: 0.22 }); // the ribs of the silk
});
a.region('cuff', [4, 512, 500, 110], { mm: [270, 58] }, (g) => {
  satin(g, [['M -5 20 C 60 14 200 26 275 18', 16, 0.55], ['M -5 40 C 90 46 190 36 275 42', 10, 0.3]]);
  g.path('M -5 3 L 275 3', { stroke: '#000000', w: 5, blur: 1.4, opacity: 0.8 });
  g.path('M -5 3 L 275 3', { stroke: '#2f2c35', w: 3.4, h: 26 });
  g.path('M -5 2.4 L 275 2.4', { stroke: '#8a8594', w: 0.9, opacity: 0.8, h: 30 });
  for (const f of [[[60, 60], [66, 40], [62, 14]], [[190, 60], [184, 38], [190, 12]]]) g.fold(f, { w: 7, depth: 0.7 });
});
// ---- the scarf, tied loose: x across the blade, y from the knot down. Pleats run out of the knot
const SILK = { base: '#7a1620', deep: '#37060c', light: '#b6414a', gold: '#c29a55' };
function paisley(g, x, y, r, t) {
  const [c, s] = [Math.cos(t), Math.sin(t)];
  const p = (u, v) => `${(x + (u * c - v * s) * r).toFixed(2)} ${(y + (u * s + v * c) * r).toFixed(2)}`;
  g.path(`M ${p(0, 1)} C ${p(0.95, 1)} ${p(1, -0.1)} ${p(0.35, -0.55)} C ${p(0.1, -0.75)} ${p(0.25, -1.15)} ${p(0.62, -1.2)} C ${p(-0.2, -1.5)} ${p(-0.95, -0.5)} ${p(-0.8, 0.3)} C ${p(-0.7, 0.8)} ${p(-0.35, 1)} ${p(0, 1)} Z`, { stroke: SILK.gold, w: r * 0.24, opacity: 0.9, h: 10 });
  g.path(`M ${p(-0.18, 0.4)} a ${r * 0.16} ${r * 0.16} 0 1 0 ${r * 0.32} 0 a ${r * 0.16} ${r * 0.16} 0 1 0 ${-r * 0.32} 0`, { fill: '#e2c88c', opacity: 0.9 });
}
function silk(g, { step = 17, r = 4.1, pleats = [] } = {}) {
  g.fill(SILK.base, { weave: 0.12 });
  let row = 0;
  for (let y = step * 0.4; y < g.H + step; y += step * 0.8, row += 1) {
    for (let x = row % 2 ? 0 : step / 2; x < g.W + step; x += step) {
      if (row % 2) g.path(`M ${x - 0.9} ${y} a 0.9 0.9 0 1 0 1.8 0 a 0.9 0.9 0 1 0 -1.8 0`, { fill: '#d9b877', opacity: 0.85 });
      else paisley(g, x, y, r, row % 4 ? 0.5 : Math.PI + 0.5);
    }
  }
  for (const [points, w, depth] of pleats) {
    g.fold(points, { w, depth, colour: SILK.deep, light: '#e98a90' });
    g.path(points.map(([x, y], i) => `${i ? 'L' : 'M'} ${x + w * 1.5} ${y}`).join(' '), { stroke: SILK.light, w: w * 1.2, blur: w * 0.6, opacity: 0.4 });
  }
}
a.region('silk', [770, 4, 250, 700], { mm: [84, 236] }, (g) => {
  silk(g, { pleats: [[[[22, -4], [16, 90], [24, 240]], 6, 1.7], [[[42, -4], [43, 100], [41, 240]], 5.5, 1.4], [[[62, -4], [68, 90], [60, 240]], 6, 1.7]] });
  g.shade('M -5 0 L 90 0', { w: 34, blur: 12, opacity: 0.7, colour: SILK.deep });
  g.shade('M -5 236 L 90 236', { w: 70, blur: 24, opacity: 0.6, colour: SILK.deep });
  for (const d of ['M 1.6 -5 L 1.6 240', 'M 82.4 -5 L 82.4 240']) g.path(d, { stroke: '#4d0b12', w: 2.6, h: 18 });
});
a.region('knot', [512, 4, 250, 180], { mm: [60, 43] }, (g) => {
  silk(g, { step: 15, r: 3.6, pleats: [[[[-3, 12], [28, 16], [63, 9]], 4.5, 1.3], [[[-3, 30], [30, 27], [63, 34]], 4.5, 1.3]] });
  g.shade('M -5 43 L 65 43', { w: 13, blur: 5, opacity: 0.6, colour: SILK.deep });
});
a.region('linen', [512, 192, 250, 90], { mm: [120, 43] }, (g) => {
  g.fill('#c9c2b6', { weave: 0.5 });
  g.shade('M -5 0 L 125 0', { w: 16, blur: 5, opacity: 0.5, colour: '#5d574e' });
  g.path('M -5 40 L 125 40', { stroke: '#e6e0d4', w: 5, h: 14 });
  g.path('M -5 35 L 125 35', { stroke: '#6d675d', w: 0.8, dash: '2.2 1.6', cap: 'butt', opacity: 0.8 });
});
// ---- small parts
a.region('cord', [4, 632, 300, 40], { mm: [60, 8] }, (g) => {
  g.fill('#17151b', { weave: 0 });
  for (let x = -6; x < 66; x += 3) g.path(`M ${x} 9 L ${x + 5} -1`, { stroke: '#6b6675', w: 0.9, opacity: 0.8, h: 18 });
});
a.region('gold', [512, 600, 110, 110], { mm: [26, 26] }, (g) => {
  g.fill('#a57e3b', { weave: 0 });
  g.path('M 0 6 L 26 4', { stroke: '#f0dba2', w: 8, blur: 2.6, opacity: 0.8 });
  g.path('M 0 22 L 26 23', { stroke: '#4f3814', w: 9, blur: 3, opacity: 0.75 });
});
a.region('stone', [630, 600, 70, 70], { mm: [14, 14] }, (g) => {
  g.fill('#4a0a12', { weave: 0 });
  g.path('M 1 3 L 13 2', { stroke: '#d8606a', w: 3.6, blur: 1.2, opacity: 0.8 });
});
a.region('dial', [708, 600, 80, 80], { mm: [32, 32] }, (g) => {
  g.fill('#d8cfb8', { weave: 0 });
  for (let i = 0; i < 12; i += 1) {
    const t = (i * Math.PI) / 6;
    g.path(`M ${16 + Math.sin(t) * 10.5} ${16 - Math.cos(t) * 10.5} L ${16 + Math.sin(t) * 13.5} ${16 - Math.cos(t) * 13.5}`, { stroke: '#3a2c14', w: i % 3 ? 0.8 : 1.6 });
  }
  g.path('M 16 16 L 21.5 9.5', { stroke: '#1d160a', w: 1.5 });
  g.path('M 16 16 L 9 21', { stroke: '#1d160a', w: 1.0 });
});
plain(a, 'strap', [796, 600, 120, 60], '#1b1310', { weave: 0.2, light: 0.12 });
await a.write({ cavity: 0.9, relief: 1.1 });
