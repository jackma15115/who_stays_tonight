// What the men's evening sets share: black satin, shirt linen, gold, a watch's dial.
import { plain } from './common.mjs';

export const SATIN = { base: '#0c0f17', sheen: '#4c566e', deep: '#030408' };

/** Satin: long soft bands of light that follow the way it is pulled, and the ribs of the silk. */
export function satinLapel(a, name, box, { mm = [300, 300], tone = SATIN } = {}) {
  a.region(name, box, { mm }, (g) => {
    g.fill(tone.base, { weave: 0.08 });
    for (const [d, w, o] of [['M -5 40 C 80 60 200 20 305 46', 34, 0.5], ['M -5 120 C 90 100 210 140 305 112', 30, 0.42], ['M -5 206 C 100 226 190 190 305 214', 34, 0.48], ['M -5 280 C 100 262 200 290 305 270', 24, 0.35]]) g.path(d, { stroke: tone.sheen, w, blur: w * 0.42, opacity: o });
    for (let y = 0; y < g.H; y += 2.4) g.path(`M -5 ${y} L ${g.W + 5} ${y + 1}`, { stroke: '#000000', w: 0.8, opacity: 0.22 });
  });
}

export function linen(a, name, box, { base = '#c9c2b6', light = '#e6e0d4', dark = '#5d574e' } = {}) {
  a.region(name, box, { mm: [120, 43] }, (g) => {
    g.fill(base, { weave: 0.5 });
    g.shade('M -5 0 L 125 0', { w: 16, blur: 5, opacity: 0.5, colour: dark });
    g.path('M -5 40 L 125 40', { stroke: light, w: 5, h: 14 });
    g.path('M -5 35 L 125 35', { stroke: '#6d675d', w: 0.8, dash: '2.2 1.6', cap: 'butt', opacity: 0.8 });
  });
}

/** `gold`, `stone`, `dial`, `strap`, `cord` in one row of 80 to 110 pixels from `at` on. */
export function goldParts(a, [x, y], { stone = '#4a0a12', glint = '#d8606a', dial = '#d8cfb8', strap = '#1b1310', gold = '#a57e3b' } = {}) {
  a.region('gold', [x, y, 110, 110], { mm: [26, 26] }, (g) => {
    g.fill(gold, { weave: 0 });
    g.path('M 0 6 L 26 4', { stroke: '#f0dba2', w: 8, blur: 2.6, opacity: 0.8 });
    g.path('M 0 22 L 26 23', { stroke: '#4f3814', w: 9, blur: 3, opacity: 0.75 });
  });
  a.region('stone', [x + 118, y, 70, 70], { mm: [14, 14] }, (g) => {
    g.fill(stone, { weave: 0 });
    g.path('M 1 3 L 13 2', { stroke: glint, w: 3.6, blur: 1.2, opacity: 0.8 });
  });
  a.region('dial', [x + 196, y, 80, 80], { mm: [32, 32] }, (g) => {
    g.fill(dial, { weave: 0 });
    for (let i = 0; i < 12; i += 1) {
      const t = (i * Math.PI) / 6;
      g.path(`M ${16 + Math.sin(t) * 10.5} ${16 - Math.cos(t) * 10.5} L ${16 + Math.sin(t) * 13.5} ${16 - Math.cos(t) * 13.5}`, { stroke: '#3a2c14', w: i % 3 ? 0.8 : 1.6 });
    }
    g.path('M 16 16 L 21.5 9.5', { stroke: '#1d160a', w: 1.5 });
    g.path('M 16 16 L 9 21', { stroke: '#1d160a', w: 1.0 });
  });
  plain(a, 'strap', [x + 284, y, 110, 60], strap, { weave: 0.2, light: 0.12 });
  a.region('cord', [x + 118, y + 88, 250, 34], { mm: [60, 8] }, (g) => {
    g.fill('#17151b', { weave: 0 });
    for (let k = -6; k < 66; k += 3) g.path(`M ${k} 9 L ${k + 5} -1`, { stroke: '#6b6675', w: 0.9, opacity: 0.8, h: 18 });
  });
}

/** Plain white trainers of nobody's make, on the layout of the library's `shoes05` (seen from above, the outsole beside it at
 *  the top; x 0 to 390, y 0 to 409 are the bounds of that layout without the sock). Used by `white_trainers` in props/rich.py. */
export function trainers(a, name, box, { leather = '#c9c7c2', sole = '#dcd9d1', tab = '#22395f' } = {}) {
  a.region(name, box, { mm: [390, 409] }, (g) => {
    g.fill(leather, { weave: 0.15 });
    // inside: grey terry; the opening's edge is padded
    g.path('M 0 26 H 392 V 128 C 372 150 330 120 300 150 C 292 190 262 200 232 196 H 158 C 128 200 100 190 92 150 C 60 120 20 150 0 128 Z', { fill: '#6d6c6b', blur: 1.5 });
    g.path('M 92 150 C 100 190 128 202 158 197 H 232 C 262 202 292 190 300 150', { stroke: '#e2dfd8', w: 9, h: 24 });
    // the tread
    g.path('M 88 -2 H 400 V 112 H 88 Z', { fill: '#a9a59b' });
    for (let x = 96; x < 396; x += 15) g.path(`M ${x} 4 q 12 26 0 50 t 2 52`, { stroke: '#77736a', w: 3.4, h: -18 });
    // heel tabs, both halves
    for (const m of [(x) => x, (x) => 390 - x]) {
      g.path(`M ${m(2)} 128 L ${m(30)} 118 L ${m(48)} 176 L ${m(18)} 190 Z`, { fill: tab, h: 14 });
      // the quarter's edge, twice stitched
      g.path(`M ${m(84)} 172 C ${m(92)} 214 ${m(120)} 236 ${m(140)} 300`, { stroke: '#8f8c86', w: 2.6, blur: 0.7, h: -24 });
      for (const o of [5, 10]) g.path(`M ${m(84 - o)} 174 C ${m(92 - o)} 216 ${m(120 - o)} 240 ${m(138 - o)} 302`, { stroke: '#f0ede6', w: 1.1, dash: '3.4 2.4', cap: 'butt' });
      // air holes
      for (let i = 0; i < 5; i += 1) g.path(`M ${m(60 + i * 9)} ${212 + i * 17} l 0.1 0.1`, { stroke: '#4c4b4a', w: 4.2, h: -26 });
    }
    // the toe
    g.path('M 104 306 C 140 326 250 326 286 306', { stroke: '#8f8c86', w: 2.6, blur: 0.7, h: -24 });
    for (const o of [5, 10]) g.path(`M 104 ${306 + o} C 140 ${326 + o} 250 ${326 + o} 286 ${306 + o}`, { stroke: '#f0ede6', w: 1.1, dash: '3.4 2.4', cap: 'butt' });
    g.fold([[130, 300], [195, 288], [262, 300]], { w: 6, depth: 0.8 });
    // the tongue and the laces
    g.path('M 150 196 H 240 L 232 306 C 220 316 170 316 158 306 Z', { fill: '#b7b4ae', h: -8 });
    for (let i = 0; i < 6; i += 1) {
      const y = 210 + i * 17;
      const half = 48 - i * 2.4;
      g.path(`M ${195 - half} ${y + 4} L ${195 + half} ${y - 3}`, { stroke: '#4a4846', w: 9, blur: 2.4, opacity: 0.6 });
      g.path(`M ${195 - half} ${y} L ${195 + half} ${y - 6}`, { stroke: '#efece5', w: 6.6, h: 46 });
      g.path(`M ${195 - half + 4} ${y - 7} L ${195 + half} ${y + 3}`, { stroke: '#dedbd3', w: 5.6, h: 40 });
      for (const x of [195 - half, 195 + half]) g.path(`M ${x} ${y - 3} l 0.1 0.1`, { stroke: '#55534f', w: 6 });
    }
    // the rubber round the foot
    const edge = 'M -4 122 C 30 240 78 318 128 372 C 160 414 230 414 262 372 C 312 318 360 240 394 122';
    g.path(edge, { stroke: '#77736b', w: 62, opacity: 0.55, blur: 3 });
    g.path(edge, { stroke: sole, w: 52, h: 30 });
    g.path('M 24 134 C 52 236 96 306 142 354 C 168 386 222 386 248 354 C 294 306 338 236 366 134', { stroke: '#8c887e', w: 2.2, h: -30 });
  });
}
