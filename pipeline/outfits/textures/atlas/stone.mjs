// What the stone-age sets share: pelts, tanned hide, sinew stitches, bone, stone, thongs. Drawn, nothing downloaded.
import { fur } from './common.mjs';
import { mix } from './paint.mjs';

export const PELT = { base: '#50351f', dark: '#1e120a', light: '#8a6440' }; // a dark brown pelt
export const MANE = { base: '#8e7355', dark: '#4b3827', light: '#c9b18c' }; // the long pale fur of a collar
export const HIDE = { base: '#6b4a2c', dark: '#3a2513', light: '#94693f' }; // tanned hide
export const SINEW = '#c4ab80';

/** Short fur that lies down the piece, in soft patches of light and dark, with a deeper stripe where the back ran. */
export function pelt(g, { tone = PELT, length = 15, step = 4.6, dir = [0.06, 1], spread = 0.3, patches = 9, stripe = null, spots = null, pattern = null } = {}) {
  g.fill(mix(tone.base, tone.dark, 0.45), { weave: 0 });
  const spot = [];
  for (let i = 0; i < patches; i += 1) spot.push([g.rand() * g.W, g.rand() * g.H, (0.12 + 0.16 * g.rand()) * Math.max(g.W, g.H), g.rand() < 0.5 ? -1 : 1]);
  const colourAt = (x, y) => {
    let k = 0;
    for (const [cx, cy, r, sign] of spot) k += sign * 0.4 * Math.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / (r * r)));
    if (pattern) {
      const own = pattern(x, y);
      if (own) return { mark: own };
    }
    if (stripe !== null) k -= 0.75 * Math.exp(-(((x - stripe) / 34) ** 2));
    if (spots) for (const [cx, cy, r] of spots) {
      const d = Math.hypot(x - cx, y - cy) / r;
      if (d < 1.15) return mix(tone.dark, tone.base, d > 0.95 ? 0.35 : d < 0.45 ? 0.45 : 0.05);
    }
    return k < 0 ? mix(tone.base, tone.dark, Math.min(0.8, -k)) : mix(tone.base, tone.light, Math.min(0.7, k));
  };
  fur(g, { ...tone, step, length, dir, spread, colourAt, batch: true, thick: pattern ? 0.55 : null });
  pattern?.draw?.(tone);
}

/** For `pelt`'s `pattern`, the marks of a big cat: broken rings round a darker middle, small full spots between them.
 *  `cell`: how far apart (mm), `squash`: how much longer than wide they are along the pelt (the picture's y). */
export function rosettes(g, { cell = 27, size = 0.40, dark = '#160b05', inner = '#7d5024', squash = 1.12, wild = 0.34 } = {}) {
  const marks = [];
  const row = cell * 0.86;
  for (let j = -1; j * row < g.H + cell; j += 1) for (let i = -1; i * cell < g.W + cell; i += 1) {
    const [x, y] = [(i + (j % 2 ? 0.5 : 0) + (g.rand() - 0.5) * wild) * cell, (j + (g.rand() - 0.5) * wild) * row];
    marks.push({ x, y, r: cell * size * (0.82 + 0.34 * g.rand()), at: g.rand() * 6.28, gaps: 2 + Math.floor(g.rand() * 2.4), bump: g.rand() * 6.28, full: false });
    if (g.rand() < 0.62) marks.push({ x: x + cell * 0.5, y: y + row * (0.42 + 0.2 * g.rand()), r: cell * (0.07 + 0.06 * g.rand()), full: true });
  }
  const at = (x, y) => {
    for (const m of marks) {
      const [dx, dy] = [x - m.x, (y - m.y) / squash];
      if (Math.abs(dx) > m.r * 1.4 || Math.abs(dy) > m.r * 1.4) continue;
      const a = Math.atan2(dy, dx);
      const d = Math.hypot(dx, dy) / (m.r * (m.full ? 1 : 1 + 0.13 * Math.sin(a * 3 + m.bump)));
      if (m.full) { if (d < 1) return dark; continue; }
      if (d < 0.56) return inner;
      if (d < 1.04 && Math.cos(a * m.gaps + m.at) < 0.80) return dark;
    }
    return null;
  };
  // the same marks once more over the hair, with short hairs across their edges: from a table's width the rings must close
  at.draw = (tone) => {
    const pen = (points, w) => g.path(points.map((p, i) => `${i ? 'L' : 'M'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' '), { stroke: dark, w, opacity: 0.86, h: 6 });
    for (const m of marks) {
      if (m.full) { pen([[m.x, m.y - m.r * 0.4], [m.x + m.r * 0.2, m.y + m.r * 0.5]], m.r * 1.5); continue; }
      let run = [];
      for (let i = 0; i <= 40; i += 1) {
        const a = (i / 40) * 6.2832 + (m.at + Math.PI) / m.gaps * -1 + 0.2;
        const k = m.r * 0.8 * (1 + 0.13 * Math.sin(a * 3 + m.bump));
        if (Math.cos(a * m.gaps + m.at) < 0.72) run.push([m.x + Math.cos(a) * k, m.y + Math.sin(a) * k * squash]);
        else { if (run.length > 2) pen(run, m.r * 0.44); run = []; }
      }
      if (run.length > 2) pen(run, m.r * 0.44);
    }
    let [over, under] = ['', ''];
    const l = cell * 0.09;
    for (let i = 0; i < (g.W * g.H) / (cell * cell) * 34; i += 1) {
      const [x, y] = [g.rand() * g.W, g.rand() * g.H];
      const d = `M ${x.toFixed(1)} ${y.toFixed(1)} l ${((g.rand() - 0.5) * l * 0.5).toFixed(1)} ${(l * (0.7 + 0.6 * g.rand())).toFixed(1)}`;
      if (i % 2) over += d; else under += d;
    }
    g.path(over, { stroke: tone.base, w: cell * 0.022, opacity: 0.75, h: 14 });
    g.path(under, { stroke: tone.light, w: cell * 0.018, opacity: 0.45, h: 18 });
  };
  return at;
}

/** For `pelt`'s `pattern`, a zebra: dark bands that bend, fork and thin out towards the middle of the front (`mid`). */
export function stripes(g, { every = 27, dark = '#14100d', mid = 305, slope = 0.34, share = 0.52, flow = 0 } = {}) {
  const p = [0, 1, 2, 3].map(() => g.rand() * 6.28);
  return (x, y) => {
    const off = Math.abs(x - mid);
    const bend = 9 * Math.sin(x * 0.021 + p[0]) + 6 * Math.sin(y * 0.026 + x * 0.013 + p[1]) + 3 * Math.sin(x * 0.07 + y * 0.03 + p[2]);
    const phase = (y * (1 - flow) + x * flow - off * slope + bend) / every;
    const wide = share + 0.13 * Math.sin(x * 0.05 + p[3] + Math.floor(phase) * 1.7) - 0.20 * Math.exp(-((off / 20) ** 2));
    return phase - Math.floor(phase) < wide ? dark : null;
  };
}

/** A strip of long fur for collars, hems and tufts: roots (dark) on top, tips (light) below. */
export function mane(g, tone = MANE, { step = 5, tips = true } = {}) {
  g.fill(mix(tone.base, tone.dark, 0.55), { weave: 0 });
  for (let k = 0; k < 3; k += 1) fur(g, { ...tone, step, length: g.H * (0.55 + 0.15 * k), dir: [0, 1], spread: 0.16, batch: true, box: [-10, (g.H * k) / 4 - 4, g.W + 10, g.H * (0.35 + 0.25 * k)] });
  g.shade(`M -5 0 L ${g.W + 5} 0`, { w: g.H * 0.5, blur: g.H * 0.14, opacity: 0.6, colour: tone.dark });
  if (tips) g.path(`M -5 ${g.H} L ${g.W + 5} ${g.H}`, { stroke: tone.light, w: g.H * 0.4, blur: g.H * 0.13, opacity: 0.4 });
}

/** Tanned hide: uneven dye, fine creases, a few old scars. */
export function hide(g, { tone = HIDE, creases = 26, wear = 6, box = null } = {}) {
  g.fill(tone.base, { weave: 0.25 });
  const [x0, y0, x1, y1] = box ?? [0, 0, g.W, g.H];
  const at = () => [x0 + g.rand() * (x1 - x0), y0 + g.rand() * (y1 - y0)];
  for (let i = 0; i < wear * 2; i += 1) {
    const [x, y] = at();
    const r = 10 + 26 * g.rand();
    g.path(`M ${x - r} ${y} q ${r * 0.4} ${-r * (0.3 + 0.4 * g.rand())} ${r} ${-r * 0.2} t ${r} ${r * 0.3} q ${-r * 0.5} ${r * 0.6} ${-r * 1.1} ${r * 0.4} Z`, { fill: i % 2 ? tone.light : tone.dark, blur: r * 0.35, opacity: 0.4 });
  }
  for (let i = 0; i < creases; i += 1) {
    const [x, y] = at();
    const [a, l] = [g.rand() * Math.PI, 7 + 20 * g.rand()];
    const [dx, dy] = [Math.cos(a) * l, Math.sin(a) * l];
    g.path(`M ${x} ${y} q ${dx * 0.5 + (g.rand() - 0.5) * 6} ${dy * 0.5 + (g.rand() - 0.5) * 6} ${dx} ${dy}`, { stroke: tone.dark, w: 0.8, opacity: 0.5, h: -18 });
    g.path(`M ${x + 1.1} ${y + 1.1} q ${dx * 0.5} ${dy * 0.5} ${dx} ${dy}`, { stroke: tone.light, w: 0.7, opacity: 0.35, h: 8 });
  }
}

/** Two pieces sewn together with sinew: a groove, and thick slanted stitches across it. */
export function sinew(g, points, { step = 9, long = 8, colour = SINEW, w = 1.9 } = {}) {
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (const p of points.slice(1)) d += ` L ${p[0]} ${p[1]}`;
  g.path(d, { stroke: '#000000', w: 5, blur: 1.8, opacity: 0.45 });
  g.path(d, { stroke: '#120a05', w: 1.6, opacity: 0.8, h: -34 });
  let left = step / 2;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const [a, b] = [points[i], points[i + 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uy] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    for (; left < l; left += step) {
      const [x, y] = [a[0] + ux * left, a[1] + uy * left];
      const s = long * (0.85 + 0.3 * g.rand());
      const [px, py] = [(-uy * s) / 2 + ux * 1.8, (ux * s) / 2 + uy * 1.8];
      const line = `M ${(x - px).toFixed(1)} ${(y - py).toFixed(1)} L ${(x + px).toFixed(1)} ${(y + py).toFixed(1)}`;
      g.path(line, { stroke: '#000000', w: w * 1.9, blur: 0.7, opacity: 0.5 });
      g.path(line, { stroke: colour, w, h: 26, weave: 0 });
    }
    left -= l;
  }
}

/** Old ivory: warm, a little darker along its cracks. */
export function bone(g, { base = '#cfc0a0', dark = '#85704e', light = '#ece2c8' } = {}) {
  g.fill(base, { weave: 0 });
  for (let i = 0; i < 9; i += 1) g.path(`M ${g.rand() * g.W} -5 q ${(g.rand() - 0.5) * 12} ${g.H * 0.5} ${(g.rand() - 0.5) * 8} ${g.H + 10}`, { stroke: i % 3 ? light : dark, w: 3 + 5 * g.rand(), blur: 2.2, opacity: 0.4 });
  for (let i = 0; i < 7; i += 1) g.path(`M ${g.rand() * g.W} ${g.rand() * g.H} q ${(g.rand() - 0.5) * 6} 8 ${(g.rand() - 0.5) * 4} ${12 + 14 * g.rand()}`, { stroke: dark, w: 0.6, opacity: 0.7, h: -14 });
  g.shade(`M -5 0 L ${g.W + 5} 0`, { w: g.H * 0.22, blur: g.H * 0.07, opacity: 0.55, colour: dark });
  g.shade(`M -5 ${g.H} L ${g.W + 5} ${g.H}`, { w: g.H * 0.16, blur: g.H * 0.05, opacity: 0.4, colour: dark });
}

/** Knapped stone: flat chips of grey with light edges. */
export function flint(g, { base = '#5c5a58', dark = '#2c2b2c', light = '#97938c', chips = 26 } = {}) {
  g.fill(base, { weave: 0 });
  for (let i = 0; i < chips; i += 1) {
    const [x, y, r] = [g.rand() * g.W, g.rand() * g.H, g.W * (0.07 + 0.12 * g.rand())];
    const points = [];
    for (let k = 0; k < 6; k += 1) points.push([x + Math.cos((k / 6) * 6.283 + g.rand()) * r * (0.6 + 0.6 * g.rand()), y + Math.sin((k / 6) * 6.283 + g.rand()) * r * (0.6 + 0.6 * g.rand())]);
    const d = `M ${points.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join(' L ')} Z`;
    g.path(d, { fill: mix(g.rand() < 0.5 ? dark : light, base, 0.35 + 0.4 * g.rand()), stroke: light, w: 0.7, opacity: 0.75, h: Math.round((g.rand() - 0.5) * 44) });
  }
}

/** A plaited thong as wide as the picture (it repeats): three strands of hide. */
export function thong(a, name, y, h, tone = HIDE) {
  a.region(name, [0, y, 1024, h], { mm: [512, 14] }, (g) => {
    g.fill(tone.dark, { weave: 0 });
    for (let x = -16; x < 530; x += 8) for (const [y0, y1, light] of [[13, 1, 0.2], [1, 13, 0.5]]) {
      const d = `M ${x + (y0 > y1 ? 0 : 4)} ${y0} q 3 ${(y1 - y0) * 0.3} 9 ${y1 - y0}`;
      g.path(d, { stroke: '#0d0704', w: 5.4, opacity: 0.55 });
      g.path(d, { stroke: mix(tone.base, tone.light, light), w: 3.8, h: 24 });
      g.path(d, { stroke: tone.light, w: 1, opacity: 0.6, h: 32 });
    }
  });
}
