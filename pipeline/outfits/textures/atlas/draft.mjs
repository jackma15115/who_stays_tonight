// 可可's 「壁画第八稿」: a short dress cut from a zebra, one shoulder with the mane standing on it, prints of her own ochre hand on
// it; round her waist the eight drafts of the wall painting, seven crossed out, the first one ringed; a brush of bone.
//   node pipeline/outfits/textures/atlas/draft.mjs
import { Atlas } from './paint.mjs';
import { plain } from './common.mjs';
import { bone, hide, mane, pelt, sinew, stripes, thong } from './stone.mjs';

const a = new Atlas('draft', { seed: 127 });
const COAT = { base: '#a89a83', dark: '#7a6c58', light: '#d3c7af' };
const SOOT = { base: '#2a231d', dark: '#0d0a08', light: '#5a4e42' };
const OCHRE = '#84391f';
a.shapes.outline = [[-20, 112], [20, 152], [70, 184], [140, 190], [200, 178], [276, 146], [344, 92], [392, 38], [412, 12], [566, 12], [574, 40], [588, 86], [630, 118]];
a.shapes.armhole = [[446, 40], [458, 34], [534, 34], [546, 46], [552, 108], [544, 164], [524, 194], [494, 200], [464, 178], [448, 134], [442, 84]];

/** A hand dipped in ochre and pressed on: palm, thumb and four fingers, dry in places. */
function print(g, x, y, r, turn, flip = 1) {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const p = (u, v) => `${(x + (u * flip * c - v * s) * r).toFixed(1)} ${(y + (u * flip * s + v * c) * r).toFixed(1)}`;
  const finger = (u0, v0, u1, v1, w) => { g.path(`M ${p(u0, v0)} L ${p(u1, v1)}`, { stroke: OCHRE, w: w * r, opacity: 0.88 }); g.path(`M ${p(u1, v1)} l 0.1 0.1`, { stroke: OCHRE, w: w * r * 1.25, opacity: 0.88 }); };
  g.path(`M ${p(-0.42, -0.05)} C ${p(-0.5, 0.5)} ${p(-0.3, 0.72)} ${p(0.05, 0.72)} C ${p(0.42, 0.7)} ${p(0.5, 0.4)} ${p(0.44, -0.08)} C ${p(0.2, -0.16)} ${p(-0.2, -0.16)} ${p(-0.42, -0.05)} Z`, { fill: OCHRE, opacity: 0.88 });
  finger(-0.34, -0.2, -0.46, -0.86, 0.17); finger(-0.12, -0.24, -0.15, -1.06, 0.18); finger(0.11, -0.24, 0.16, -1.02, 0.18); finger(0.34, -0.18, 0.47, -0.78, 0.16); finger(-0.44, 0.34, -0.92, -0.1, 0.2);
  g.path(`M ${p(0.0, 0.3)} l 0.1 0.1 M ${p(0.16, 0.42)} l 0.1 0.1`, { stroke: COAT.light, w: r * 0.16, blur: r * 0.05, opacity: 0.5 });
  for (let i = 0; i < 26; i += 1) g.path(`M ${p((g.rand() - 0.5) * 1.1, (g.rand() - 0.55) * 1.7)} l ${(g.rand() - 0.5) * 2} ${2 + 3 * g.rand()}`, { stroke: i % 2 ? COAT.light : '#2a1a10', w: 0.7, opacity: 0.5 });
}
a.region('bodice', [4, 4, 640, 452], { mm: [610, 430] }, (g) => {
  pelt(g, { tone: COAT, length: 4.4, step: 2.3, spread: 0.2, patches: 8, pattern: stripes(g, { every: 32, dark: '#15110e', share: 0.50, slope: 0.42 }) });
  for (const x of [116, 494]) g.path(`M ${x} 170 C ${x + 6} 260 ${x - 4} 340 ${x} 440`, { stroke: '#120c08', w: 90, blur: 27, opacity: 0.58 });
  for (const f of [[[220, 262], [230, 310], [232, 372], [228, 440]], [[390, 262], [380, 310], [378, 372], [382, 440]]]) sinew(g, f, { step: 10, long: 9 });
  for (const f of [[[352, 440], [346, 396], [330, 356]], [[258, 440], [264, 396], [280, 356]]]) g.fold(f, { w: 11, depth: 0.7 });
  print(g, 256, 270, 38, -0.35);
  g.shade('M -5 412 L 615 412', { w: 60, blur: 18, opacity: 0.55 });
});
a.region('skirt', [4, 466, 640, 256], { mm: [900, 340] }, (g) => {
  pelt(g, { tone: COAT, length: 4.8, step: 2.8, spread: 0.2, patches: 8, pattern: stripes(g, { every: 36, dark: '#15110e', share: 0.50, slope: 0.22, mid: 450 }) });
  for (const x of [200, 700]) g.path(`M ${x} -5 L ${x + 6} 345`, { stroke: '#120c08', w: 120, blur: 34, opacity: 0.42 });
  for (const f of [[[310, 40], [450, 72], [590, 40]], [[330, 84], [450, 108], [570, 84]]]) g.fold(f, { w: 14, depth: 0.7 });
  print(g, 372, 150, 44, 0.3, -1); print(g, 556, 196, 42, -0.25);
  g.shade('M -5 0 L 905 0', { w: 44, blur: 16, opacity: 0.6 });
});
// ---- the drafts: a strip of pale rawhide, one bison after the other (x along the front of the waist)
/** The beast on the wall, `r` half its length; `fat`: how high its back is this time. */
function bison(g, x, y, r, fat, colour) {
  const q = (u, v) => `${(x + u * r).toFixed(1)} ${(y + v * r).toFixed(1)}`;
  g.path(`M ${q(-0.86, 0.1)} C ${q(-1.0, -0.3)} ${q(-0.66, -0.66 - fat)} ${q(-0.3, -0.62 - fat)} C ${q(0.05, -0.56)} ${q(0.5, -0.4)} ${q(0.86, -0.3)} L ${q(1.0, 0.1)} L ${q(0.84, 0.02)} C ${q(0.86, 0.2)} ${q(0.78, 0.3)} ${q(0.76, 0.7)} L ${q(0.62, 0.7)} L ${q(0.52, 0.28)} C ${q(0.2, 0.42)} ${q(-0.1, 0.4)} ${q(-0.26, 0.32)} L ${q(-0.3, 0.7)} L ${q(-0.44, 0.7)} L ${q(-0.5, 0.3)} C ${q(-0.7, 0.36)} ${q(-0.82, 0.3)} ${q(-0.86, 0.1)} Z`, { fill: colour, opacity: 0.92, h: -8 });
  g.path(`M ${q(-0.72, -0.4)} q ${-0.24 * r} ${-0.14 * r} ${-0.14 * r} ${-0.38 * r} M ${q(-0.58, -0.52)} q ${-0.1 * r} ${-0.2 * r} ${0.05 * r} ${-0.33 * r}`, { stroke: '#2a140a', w: 0.085 * r });
}
const cross = (g, x, y, r) => g.path(`M ${x - 0.95 * r} ${y - 0.75 * r} L ${x + 0.95 * r} ${y + 0.75 * r} M ${x + 0.95 * r} ${y - 0.8 * r} L ${x - 0.9 * r} ${y + 0.78 * r}`, { stroke: '#9c2f18', w: 4.4, opacity: 0.92, h: 8 });
a.region('drafts', [4, 730, 720, 84], { mm: [480, 56] }, (g) => {
  hide(g, { tone: { base: '#b39a74', dark: '#6a4c2c', light: '#d6c29c' }, creases: 26, wear: 7 });
  for (const y of [3, 53]) sinew(g, [[-5, y], [485, y]], { step: 8, long: 6, w: 1.6 });
  [26, 84, 142, 312, 359, 406, 453].forEach((x, i) => { bison(g, x, 29, 20 + 0.4 * i, 0.1 * ((i * 5) % 4) - 0.1, '#4a2c18'); cross(g, x, 29, 21); });
});
// ---- the first one, that the chief likes: on a piece of its own, ringed
a.region('first', [780, 250, 240, 240], { mm: [92, 92] }, (g) => {
  hide(g, { tone: { base: '#c2aa84', dark: '#6a4c2c', light: '#e0cfac' }, creases: 14, wear: 4 });
  bison(g, 46, 38, 27, 0.0, '#2a140a');
  g.text('第一稿', 46, 78, 17, { colour: '#24120a', weight: 900, spacing: 1 });
  g.path('M 10 36 C 12 6 80 2 84 36 C 86 66 14 70 9 40', { stroke: '#a02c16', w: 5.2, opacity: 0.95, h: 8 });
});
a.region('ochre', [652, 4, 120, 120], { mm: [40, 40] }, (g) => {
  g.fill(OCHRE, { weave: 0.2 });
  for (let i = 0; i < 40; i += 1) g.path(`M ${g.rand() * 40} ${g.rand() * 40} l ${2 + 5 * g.rand()} ${(g.rand() - 0.5) * 3}`, { stroke: i % 2 ? '#5c2110' : '#b05a30', w: 0.8, opacity: 0.6, h: i % 2 ? -8 : 8 });
});
a.region('dip', [652, 330, 120, 160], { mm: [30, 40] }, (g) => {
  g.fill(OCHRE, { weave: 0.15 });
  for (let i = 0; i < 60; i += 1) g.path(`M ${g.rand() * 30} ${g.rand() * 36} l ${(g.rand() - 0.5) * 1.8} ${3 + 8 * g.rand()}`, { stroke: i % 2 ? '#5f2613' : '#a4573a', w: 0.6 + 0.9 * g.rand(), opacity: 0.45, blur: 0.25 });
  g.path('M -4 30 L 34 31 V 44 H -4 Z', { fill: '#a05c40', opacity: 0.55, blur: 3 }); // thin towards its end,
  g.path('M -4 39.3 L 34 39.1', { stroke: '#54200f', w: 1.5, opacity: 0.8, blur: 0.3 }); // with a dried rim
});
a.region('bristle', [780, 4, 120, 120], { mm: [30, 30] }, (g) => {
  g.fill('#4a3420', { weave: 0 });
  for (let i = 0; i < 70; i += 1) g.path(`M ${g.rand() * 30} ${g.rand() * 14} l ${(g.rand() - 0.5) * 2} 12`, { stroke: i % 2 ? '#7a5a38' : '#22150b', w: 0.8, h: i % 2 ? 14 : -10 });
  g.path('M -2 24 H 32 V 32 H -2 Z', { fill: OCHRE, blur: 2.2 });
});
a.region('bone', [652, 132, 180, 110], { mm: [80, 48] }, (g) => bone(g));
a.region('tooth', [840, 132, 120, 100], { mm: [40, 60] }, (g) => bone(g, { base: '#e8dcc0', dark: '#a08a62', light: '#f4ecd8' }));
plain(a, 'hide', [652, 250, 110, 70], '#221a14', { weave: 0.4 });
a.region('mane', [0, 822, 1024, 50], { mm: [640, 32] }, (g) => mane(g, SOOT));
a.region('ruff', [0, 876, 1024, 34], { mm: [640, 22] }, (g) => mane(g, COAT));
thong(a, 'thong', 914, 26);
await a.write({ cavity: 1.0, relief: 1.1 });
