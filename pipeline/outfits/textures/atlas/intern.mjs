// 小唐's 「史前实习生」: the company's fur, far too large, with a pale collar and a label that says why; a hide tunic, a short
// spotted skirt with a fur hem, a small bone.
//   node pipeline/outfits/textures/atlas/intern.mjs
import { Atlas } from './paint.mjs';
import { plain } from './common.mjs';
import { CORP, PALE, label, pieced } from './corp.mjs';
import { bone, hide, mane, pelt, rosettes, sinew, thong } from './stone.mjs';

const a = new Atlas('intern', { seed: 109 });
a.shapes.neck = [[-40, 40], [10, 38], [60, 16], [100, 4], [150, 6], [200, 22], [240, 48], [275, 66], [305, 72]];
a.shapes.armhole = [[86, 40], [122, 50], [148, 80], [162, 120], [156, 160], [130, 192], [96, 206], [70, 194], [58, 158], [55, 116], [60, 76], [70, 48]];
// the fur, x from its front edge round to the back's middle, y from the neck to the hem
a.region('cape', [4, 4, 600, 420], { mm: [620, 430] }, (g) => {
  pieced(g, [[[-5, 236], [160, 250], [320, 232], [470, 252], [625, 240]], [[204, -5], [212, 120], [204, 240]], [[430, 245], [424, 340], [436, 435]]], { length: 26, step: 4.6 });
  g.shade('M -5 0 L 625 0', { w: 60, blur: 22, opacity: 0.7 });
  for (const x of [250, 330]) g.path(`M ${x} 60 C ${x + 8} 180 ${x - 6} 320 ${x} 440`, { stroke: '#120a06', w: 34, blur: 14, opacity: 0.4 });
});
a.region('bodice', [612, 4, 408, 290], { mm: [610, 430] }, (g) => {
  hide(g, { tone: { base: '#7a5b3c', dark: '#3a2513', light: '#a98a60' }, creases: 40, wear: 9 });
  for (const x of [116, 494]) g.path(`M ${x} 160 L ${x} 440`, { stroke: '#1d1008', w: 90, blur: 27, opacity: 0.6 });
  sinew(g, [[305, 74], [304, 240], [306, 440]], { step: 12, long: 12 });
});
a.region('skirt', [4, 432, 640, 256], { mm: [900, 340] }, (g) => {
  pelt(g, { tone: { base: '#96713f', dark: '#6c4a24', light: '#bf9c66' }, length: 5, step: 2.8, spread: 0.24, patches: 12, pattern: rosettes(g, { cell: 40, size: 0.34, inner: '#6b4419' }) });
  for (const x of [200, 700]) g.path(`M ${x} -5 L ${x + 6} 345`, { stroke: '#1b0e05', w: 120, blur: 34, opacity: 0.42 });
  sinew(g, [[450, -5], [446, 120], [452, 345]], { step: 11, long: 10 });
  for (const f of [[[310, 40], [450, 72], [590, 40]], [[330, 84], [450, 108], [570, 84]]]) g.fold(f, { w: 14, depth: 0.7 });
  g.shade('M -5 0 L 905 0', { w: 44, blur: 16, opacity: 0.6 });
});
label(a, 'label', [652, 302, 230, 256], [['公发', 27, 32], ['特大号', 16.5, 59]]);
a.region('bone', [890, 302, 130, 90], { mm: [80, 48] }, (g) => bone(g));
a.region('tooth', [890, 400, 100, 70], { mm: [40, 60] }, (g) => bone(g, { base: '#e8dcc0', dark: '#a08a62', light: '#f4ecd8' }));
plain(a, 'hide', [890, 480, 100, 70], '#2f1d10', { weave: 0.4 });
a.region('mane', [0, 776, 1024, 74], { mm: [640, 46] }, (g) => mane(g, PALE));
a.region('ruff', [0, 856, 1024, 50], { mm: [640, 32] }, (g) => mane(g, CORP));
thong(a, 'thong', 914, 26);
await a.write({ cavity: 1.0, relief: 1.1 });
