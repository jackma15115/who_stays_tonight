// 老周 in the stone age, 「原始股东」: the red tie that is all he kept, a string of teeth, brown fur along the hide.
//   node pipeline/outfits/textures/atlas/share.mjs
import { plain } from './common.mjs';
import { Atlas } from './paint.mjs';
import { bone, flint, hide, mane, thong } from './stone.mjs';

const a = new Atlas('share', { seed: 57 });
/** silk: a slanting rib, and the light running down its middle */
function silk(g, { base = '#7c1a19', dark = '#3d0a0b', light = '#a8332c' } = {}) {
  g.fill(base, { weave: 0.4 });
  for (let k = -g.H; k < g.W + g.H; k += 3.1) g.path(`M ${k} -4 L ${k - g.H * 0.8} ${g.H + 4}`, { stroke: Math.round(k / 3.1) % 2 ? dark : light, w: 0.8, opacity: 0.28 });
  // fine double stripes: a banker's tie
  for (let k = -20; k < g.W + g.H; k += 34) for (const [o, c, w] of [[0, '#c99a58', 1.5], [4.5, '#c99a58', 0.8]]) g.path(`M ${k + o} -4 L ${k + o - g.H * 0.8} ${g.H + 4}`, { stroke: c, w, opacity: 0.65, h: 8 });
}
// the blade: x across (0..76), y down (0 the knot, 330 the point); cut to its shape by the recipe
a.region('tie', [4, 4, 236, 760], { mm: [76, 330] }, (g) => {
  silk(g);
  g.path('M 38 -5 L 38 335', { stroke: '#b8443a', w: 16, blur: 7, opacity: 0.45 });
  g.fold([[34, 4], [30, 60], [38, 130]], { w: 10, depth: 1.0, colour: '#24050a' }); // the dimple under the knot
  g.fold([[52, 150], [44, 210], [50, 280]], { w: 9, depth: 0.7, colour: '#24050a' });
  for (const x of [1, 75]) g.shade(`M ${x} -5 L ${x} 335`, { w: 11, blur: 4, opacity: 0.55, colour: '#1d0407' });
  g.shade('M -5 0 L 81 0', { w: 22, blur: 7, opacity: 0.6, colour: '#1d0407' });
});
a.region('band', [250, 4, 770, 60], { mm: [420, 26] }, (g) => {
  silk(g);
  for (const y of [1, 25]) g.shade(`M -5 ${y} L 425 ${y}`, { w: 6, blur: 2.4, opacity: 0.6, colour: '#1d0407' });
});
a.region('knot', [250, 74, 120, 110], { mm: [44, 40] }, (g) => {
  silk(g);
  g.fold([[10, 6], [18, 20], [14, 36]], { w: 7, depth: 0.9, colour: '#24050a' });
  g.shade('M -5 39 L 49 39', { w: 9, blur: 3, opacity: 0.6, colour: '#1d0407' });
});
a.region('hide', [380, 74, 640, 300], { mm: [320, 150] }, (g) => hide(g, { tone: { base: '#4d351d', dark: '#271809', light: '#6f5030' }, creases: 60, wear: 14 }));
a.region('ruff', [0, 776, 1024, 64], { mm: [640, 40] }, (g) => mane(g, { base: '#7a5836', dark: '#2b1a0d', light: '#b8946a' }));
thong(a, 'thong', 848, 26, { base: '#4a301b', dark: '#231409', light: '#755233' });
a.region('tooth', [250, 194, 120, 130], { mm: [40, 44] }, (g) => bone(g));
a.region('flint', [250, 334, 120, 100], { mm: [48, 40] }, (g) => flint(g));
plain(a, 'dark', [380, 384, 60, 50], '#1c1109', { weave: 0.3 });
await a.write({ cavity: 1.0, relief: 1.1 });
