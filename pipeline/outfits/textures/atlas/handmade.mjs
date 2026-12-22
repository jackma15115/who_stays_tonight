// 阿杰's 「刀耕火种」: the company's fur as a waistcoat, with its label; a keyboard cut out of slate that he wears on a thong, a
// key of bone among the teeth round his neck, a hand axe of flint in his belt.
//   node pipeline/outfits/textures/atlas/handmade.mjs
import { Atlas } from './paint.mjs';
import { plain } from './common.mjs';
import { CORP, PALE, label, pieced } from './corp.mjs';
import { bone, flint, hide, mane, sinew, thong } from './stone.mjs';

const a = new Atlas('handmade', { seed: 113 });
// the waistcoat all round (x 305 the front's middle, where it stands open)
a.shapes.edge = [[262, -10], [246, 40], [236, 100], [232, 180], [236, 270], [246, 350], [262, 424]]; // his right front edge; the left one mirrored
a.shapes.armhole = [[86, 30], [126, 42], [156, 78], [170, 124], [162, 172], [132, 208], [96, 222], [68, 208], [54, 166], [51, 116], [58, 68], [70, 40]];
a.region('vest', [4, 4, 640, 452], { mm: [610, 430] }, (g) => {
  pieced(g, [[[-5, 200], [120, 214], [240, 204]], [[370, 214], [500, 206], [615, 200]], [[120, 214], [126, 330], [118, 435]], [[486, 208], [492, 330], [486, 435]]], { length: 22, step: 4.4 });
  for (const x of [116, 494]) g.path(`M ${x} 200 L ${x} 440`, { stroke: '#120a06', w: 80, blur: 26, opacity: 0.55 });
});
// ---- the keyboard: slate, four rows of keys cut in, worn pale where he presses them; three have a sign on them
a.region('slate', [4, 466, 520, 220], { mm: [156, 66] }, (g) => {
  g.fill('#3c4043', { weave: 0.2 });
  for (let i = 0; i < 26; i += 1) g.path(`M ${g.rand() * 156} ${g.rand() * 66} l ${14 + 30 * g.rand()} ${(g.rand() - 0.5) * 7}`, { stroke: i % 2 ? '#24282b' : '#565c60', w: 0.8 + 2.4 * g.rand(), blur: 0.7, opacity: 0.6, h: i % 2 ? -8 : 6 });
  const key = (x, y, w, sign, worn) => {
    g.path(`M ${x} ${y} h ${w} v 10.4 h ${-w} Z`, { fill: '#15181a', h: -60 });
    g.path(`M ${x + 1.1} ${y + 0.9} h ${w - 2.2} v 7.9 h ${-(w - 2.2)} Z`, { fill: worn ? '#878b8a' : '#5f6568', h: 26 });
    g.path(`M ${x + 1.6} ${y + 1.5} h ${w - 3.2}`, { stroke: '#b9bfc0', w: 0.8, opacity: 0.7 });
    if (sign) g.path(sign(x + w / 2, y + 4.9), { stroke: '#1a1d1f', w: 1.15, h: -34 });
  };
  const signs = {
    man: (x, y) => `M ${x} ${y - 3} v 3.4 M ${x - 2.6} ${y - 1.4} h 5.2 M ${x} ${y + 0.4} l -2.2 3 M ${x} ${y + 0.4} l 2.2 3`,
    sun: (x, y) => `M ${x - 1.8} ${y} a 1.8 1.8 0 1 0 3.6 0 a 1.8 1.8 0 1 0 -3.6 0 M ${x} ${y - 3.4} v 0.6 M ${x} ${y + 3.4} v -0.6 M ${x - 3.6} ${y} h 0.6 M ${x + 3.6} ${y} h -0.6`,
    hill: (x, y) => `M ${x - 3.6} ${y + 2.6} l 2.4 -5 l 1.6 3 l 1.4 -2.2 l 2 4.2`,
    wave: (x, y) => `M ${x - 3.4} ${y - 1} q 1.7 -2 3.4 0 t 3.4 0 M ${x - 3.4} ${y + 2} q 1.7 -2 3.4 0 t 3.4 0`,
    deer: (x, y) => `M ${x - 3} ${y + 3} v -3 h 4.6 v 3 M ${x + 1.6} ${y} l 1.2 -2 M ${x + 2.8} ${y - 2} l -1.4 -1.4 M ${x + 2.8} ${y - 2} l 1.2 -1.6`,
  };
  const order = ['man', 'hill', null, 'sun', 'wave', null, 'deer', null, 'man', 'wave', null, 'hill'];
  let n = 0;
  for (let r = 0; r < 3; r += 1) for (let i = 0; i < 11; i += 1) { key(7 + i * 12.9 + (r % 2) * 1.6, 6 + r * 13.2, 11.4, signs[order[(n * 5) % 12]] ?? null, [3, 4, 14, 24, 25].includes(n)); n += 1; }
  key(7, 45.6, 24, null, false);
  key(34, 45.6, 74, null, true);
  g.path('M 111 45.6 h 37 v 10.4 h -37 Z', { fill: '#15181a', h: -60 });
  g.path('M 112.1 46.5 h 34.8 v 7.9 h -34.8 Z', { fill: '#7c2f1c', h: 26 });
  g.path('M 112.8 47.2 h 33', { stroke: '#c4694c', w: 0.8, opacity: 0.8 });
  g.path('M 136 48.6 v 3 h -10 M 129 49.4 l -3 2.2 l 3 2.2', { stroke: '#e8d2ae', w: 1.2 });
});
a.region('stone', [532, 466, 110, 110], { mm: [40, 40] }, (g) => { g.fill('#3a3e41', { weave: 0.2 }); for (let i = 0; i < 10; i += 1) g.path(`M ${g.rand() * 40} ${g.rand() * 40} l 12 ${(g.rand() - 0.5) * 6}`, { stroke: i % 2 ? '#202427' : '#5b6165', w: 1.6, blur: 0.5, opacity: 0.7 }); });
a.region('flint', [532, 584, 110, 100], { mm: [46, 42] }, (g) => flint(g));
label(a, 'label', [652, 4, 200, 223], [['公发', 27, 32], ['均 码', 21, 60]]);
a.region('key', [860, 4, 160, 160], { mm: [30, 30] }, (g) => {
  bone(g, { base: '#d9ccae', dark: '#8d7751', light: '#f2e9d2' });
  g.path('M 3.4 2.6 h 23.2 v 21 h -23.2 Z', { stroke: '#8a744c', w: 1.4, h: -16 });
  g.text('Esc', 15, 18.4, 12.6, { colour: '#24140a', weight: 900 });
});
a.region('bone', [860, 172, 160, 90], { mm: [80, 48] }, (g) => bone(g));
a.region('tooth', [652, 236, 130, 100], { mm: [40, 60] }, (g) => { bone(g, { base: '#e8dcc0', dark: '#a08a62', light: '#f4ecd8' }); g.shade('M -5 0 L 45 0', { w: 20, blur: 7, opacity: 0.6, colour: '#7d6040' }); });
a.region('belt', [652, 346, 368, 80], { mm: [306, 58] }, (g) => {
  hide(g, { tone: { base: '#4a2f1b', dark: '#1f1209', light: '#74502f' }, creases: 18, wear: 5 });
  for (const y of [5, 53]) sinew(g, [[-5, y], [311, y]], { step: 8, long: 9, w: 1.8 });
});
// ---- the hide shirt under it (x 305 the front's middle); its sleeves are cut from the same piece
a.shapes.neck = [[-40, 30], [10, 28], [60, 10], [100, 0], [150, 2], [200, 16], [236, 40], [268, 62], [305, 72]];
a.region('shirt', [652, 516, 368, 254], { mm: [610, 421] }, (g) => {
  hide(g, { tone: { base: '#8c6c48', dark: '#45301c', light: '#b7976c' }, creases: 70, wear: 14 });
  for (const x of [116, 494]) g.path(`M ${x} 120 L ${x + 2} 440`, { stroke: '#1d1008', w: 110, blur: 30, opacity: 0.6 });
  for (const [x, k] of [[238, 1], [372, -1]]) g.path(`M ${x} -10 C ${x - 14 * k} 130 ${x - 14 * k} 300 ${x + 8 * k} 440`, { stroke: '#1d1008', w: 34, blur: 12, opacity: 0.62 });
  for (const f of [[[262, 300], [300, 316], [350, 306]], [[256, 340], [306, 362], [360, 344]], [[270, 110], [300, 150], [306, 190]], [[340, 108], [318, 146], [312, 186]], [[250, 382], [310, 372], [366, 388]]]) g.fold(f, { w: 13, depth: 1.1 });
  sinew(g, [[305, 72], [304, 112], [306, 150]], { step: 8, long: 13, w: 2.2 });
});
plain(a, 'hide', [652, 436, 110, 70], '#2f1d10', { weave: 0.4 });
a.region('mane', [0, 776, 1024, 74], { mm: [640, 46] }, (g) => mane(g, PALE));
a.region('ruff', [0, 856, 1024, 50], { mm: [640, 32] }, (g) => mane(g, CORP));
thong(a, 'thong', 914, 26);
await a.write({ cavity: 1.0, relief: 1.1 });
