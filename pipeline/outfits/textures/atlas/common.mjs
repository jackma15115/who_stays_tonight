// Regions that several outfits share, drawn the same way: frills, pleats, braids, chains, plain cloth.
import { mix, poly, smoothPath, starPoints } from './paint.mjs';

/** A frill's cloth: `waves` waves over the full width (kit.py lays one wave of the ruffle on each). Valleys at the
 *  wave's back, a fine hem with a coloured line at the lower edge. */
export function frill(a, name, y, h, { cloth = '#e7e2ea', shade = '#8f86a8', line = null, waves = 8, drop = 30, edge = null, soft = 1, tint = null } = {}) {
  a.region(name, [0, y, 1024, h], { mm: [waves * 30, drop], pad: 2, soft, tint }, (g) => {
    g.fill(cloth, { weave: 0.7 });
    for (let i = -1; i <= waves; i += 1) {
      const x = i * 30;
      // the ruffle's own swing is in the mesh: here only the gathers at the top and the valley's shade
      g.path(`M ${x + 22.5} -2 L ${x + 22.5} ${drop + 2}`, { stroke: shade, w: 9, blur: 3.2, opacity: 0.55 * soft });
      g.path(`M ${x + 7.5} 2 L ${x + 7.5} ${drop + 2}`, { stroke: '#ffffff', w: 8, blur: 3, opacity: 0.35 });
      for (const [dx, reach, k] of [[1, 0.55, 0.6], [5, 0.8, 0.8], [11, 0.6, 0.7], [16, 0.9, 1], [20, 0.5, 0.6], [26, 0.75, 0.9]]) {
        g.path(`M ${x + dx} -1 Q ${x + dx + 1} ${drop * reach * 0.5} ${x + dx + (dx < 15 ? -1.5 : 1.5)} ${drop * reach}`, { stroke: shade, w: 1.7, blur: 0.7, opacity: 0.5 * k * soft, h: -30 * k * soft });
      }
    }
    g.shade(`M -5 0 L ${waves * 30 + 5} 0`, { w: 7, blur: 2.4, opacity: 0.4, colour: mix(shade, '#000000', 0.35) });
    if (line) g.path(`M -5 ${drop - 5.2} L ${waves * 30 + 5} ${drop - 5.2}`, { stroke: line, w: 1.5, h: 12, weave: 0.2 });
    g.path(`M -5 ${drop - 2.4} L ${waves * 30 + 5} ${drop - 2.4}`, { stroke: mix(cloth, '#000000', 0.3), w: 0.5, opacity: 0.6, dash: '1.6 1.1', cap: 'butt', h: -14 });
    g.path(`M -5 ${drop - 0.6} L ${waves * 30 + 5} ${drop - 0.6}`, { stroke: edge ?? '#ffffff', w: 1.4, opacity: 0.8, h: 16 });
  });
}

/** Knife pleats over the full width: `count` of them, each with a lit face, a sharp fold and a deep shadow under it. */
export function pleats(a, name, y, h, { cloth = '#e7e2ea', shade = '#857b9f', count = 16, width = 20, drop = 120, draw = null } = {}) {
  a.region(name, [0, y, 1024, h], { mm: [count * width, drop], pad: 2 }, (g) => {
    g.fill(cloth, { weave: 0.8 });
    for (let i = -1; i <= count; i += 1) {
      const x = i * width;
      g.path(poly([[x + width * 0.62, -4], [x + width, -4], [x + width, drop + 4], [x + width * 0.5, drop + 4]]), { fill: shade, opacity: 0.32, blur: 1.6 });
      g.path(`M ${x} -4 L ${x} ${drop + 4}`, { stroke: mix(shade, '#000000', 0.4), w: 2.2, blur: 0.7, opacity: 0.75, h: -40 });
      g.path(`M ${x + 1.8} -4 L ${x + 1.8} ${drop + 4}`, { stroke: '#ffffff', w: 1.4, blur: 0.4, opacity: 0.6, h: 18 });
    }
    g.shade(`M -5 0 L ${count * width + 5} 0`, { w: drop * 0.16, blur: drop * 0.05, opacity: 0.35, colour: mix(shade, '#000000', 0.4) });
    draw?.(g, count * width, drop);
  });
}

/** A round braid of metal thread for a tube: threads running aslant, one turn every 8 mm. */
export function braid(a, name, y, h, { deep = '#5d4420', body = '#a9823f', light = '#e6cd90' } = {}) {
  a.region(name, [0, y, 1024, h], { mm: [128, 8], pad: 1 }, (g) => {
    g.fill(body, { weave: 0 });
    for (let x = -8; x < 136; x += 4) {
      g.path(`M ${x} 9 L ${x + 4} -1`, { stroke: deep, w: 1.1, opacity: 0.9, h: -30 });
      g.path(`M ${x + 1.7} 9 L ${x + 5.7} -1`, { stroke: light, w: 0.9, opacity: 0.8, h: 24 });
    }
  });
}

/** A fine chain for a tube: links in side view and end on by turns, dark between them. */
export function chain(a, name, y, h, { deep = '#33240f', body = '#b18b46', light = '#f0dca4', links = 32 } = {}) {
  a.region(name, [0, y, 1024, h], { mm: [links * 8, 8], pad: 1 }, (g) => {
    g.fill(deep, { weave: 0, h: -30 });
    for (let i = 0; i < links; i += 1) {
      const x = i * 8;
      g.path(`M ${x + 0.6} 4 L ${x + 7.4} 4`, { stroke: body, w: 5.6, h: 16 });
      g.path(`M ${x + 2.4} 4 L ${x + 5.6} 4`, { stroke: deep, w: 1.8, h: -18 });
      g.path(`M ${x + 1.4} 2.2 L ${x + 6.4} 2.2`, { stroke: light, w: 0.9, opacity: 0.9, h: 28 });
    }
  });
}

/** A small piece of plain cloth or metal for parts that need no drawing of their own. */
export function plain(a, name, rect, colour, { weave = 1, light = 0 } = {}) {
  a.region(name, rect, { mm: [30, 30] }, (g) => {
    g.fill(colour, { weave });
    if (light) g.path('M -2 8 L 32 8', { stroke: '#ffffff', w: 9, blur: 4, opacity: light });
  });
}

/** scattered four-point sparkles as embroidery: thread, not light */
export function sparkles(g, places, colour = '#c9a869') {
  for (const [x, y, r] of places) g.path(poly(starPoints(x, y, r, r * 0.2, 4, -90, 1.2)), { fill: colour, h: 16, weave: 0.2, opacity: 0.9 });
}

/** fur: short strokes in the direction (dx, dy), darker below, lighter tips */
export function fur(g, { base, dark, light, step = 5, length = 16, dir = [0, 1], spread = 0.35, colourAt = null, box = null, batch = false, thick = null }) {
  const [x0, y0, x1, y1] = box ?? [0, 0, g.W, g.H];
  const coarse = (colour) => '#' + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(colour.slice(i, i + 2), 16) / 12) * 12).toString(16).padStart(2, '0')).join('');
  for (let y = y0 - length; y < y1 + step; y += step) {
    const row = new Map(); // `batch`: the strands of a row that share a colour are one path (tens of thousands are too many to draw)
    for (let x = x0 - step; x < x1 + step; x += step * 0.7) {
      const px = x + (g.rand() - 0.5) * step;
      const py = y + (g.rand() - 0.5) * step;
      const a = Math.atan2(dir[1], dir[0]) + (g.rand() - 0.5) * spread * 2;
      const l = length * (0.6 + 0.6 * g.rand());
      const t = g.rand();
      const found = colourAt ? colourAt(px, py) : base;
      const mark = found.mark; // hair of a spot or a stripe keeps its own colour
      const own = mark ?? found;
      const colour = mark ? mix(own, t < 0.5 ? '#000000' : light, 0.12 * g.rand()) : t < 0.45 ? mix(own, dark, 0.5 * g.rand() + 0.15) : mix(own, light, 0.45 * g.rand());
      const ex = px + Math.cos(a) * l;
      const ey = py + Math.sin(a) * l;
      const d = `M ${px.toFixed(1)} ${py.toFixed(1)} Q ${((px + ex) / 2 + (g.rand() - 0.5) * 3).toFixed(1)} ${((py + ey) / 2).toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
      const h = t < 0.45 ? -16 : 20;
      if (batch) {
        const key = `${coarse(colour)}|${h}`;
        row.set(key, (row.get(key) ?? '') + d);
      } else g.path(d, { stroke: colour, w: step * 0.34, opacity: 0.75, h });
    }
    for (const [key, d] of row) g.path(d, { stroke: key.split('|')[0], w: step * (thick ?? 0.34), opacity: thick ? 0.95 : 0.8, h: Number(key.split('|')[1]) });
  }
}
export { smoothPath };

/** A running border of thin tendrils with leaves and a small pointed flower every `step` mm, as embroidery thread. */
export function vine(g, x0, x1, y, { colour = '#b98f48', step = 34, size = 1, up = -1, w = 1.1, squeeze = 1 } = {}) {
  // `squeeze`: how much narrower to draw it where the cloth is laid on wider than it is drawn
  const X = (x) => (x0 + (x - x0) * squeeze).toFixed(2);
  const thread = (points, k = 1) => g.path(points.map((v, i) => (Array.isArray(v) ? `${X(v[0])} ${v[1].toFixed(2)}` : v)).join(' '), { stroke: colour, w: w * k * size, h: 18, weave: 0.2, opacity: 0.92 });
  const leaf = (x, y0, a, l) => {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const p = (t, o) => `${X(x + (c * t - s * o) * l * size)} ${(y0 + (s * t + c * o) * l * size).toFixed(2)}`;
    g.path(`M ${p(0, 0)} Q ${p(0.45, 0.42)} ${p(1, 0)} Q ${p(0.45, -0.42)} ${p(0, 0)} Z`, { fill: colour, h: 20, weave: 0.2, opacity: 0.92 });
  };
  const end = x0 + (x1 - x0) / squeeze;
  for (let x = x0; x < end - step * 0.4; x += step) {
    const m = x + step / 2;
    thread(['M', [x, y], 'C', [x + step * 0.2, y + 6 * up * size], [m - step * 0.18, y - 4 * up * size], [m, y], 'S', [x + step * 0.8, y - 5 * up * size], [x + step, y]]);
    for (const s of [-1, 1]) {
      const bx = m + s * step * 0.1;
      const at = (dx, dy) => [bx + s * dx * size, y + up * dy * size];
      thread(['M', [bx, y], 'C', at(3, 7), at(11, 7), at(10, 2.5), 'C', at(9, -0.5), at(5, 0.5), at(6, 3.5)], 0.85);
      leaf(m + s * step * 0.3, y + up * size, (up * Math.PI) / 2 + s * 0.9, 5.5);
    }
    thread(['M', [m, y], 'L', [m, y + up * 9 * size]], 0.9);
    for (const a of [-0.75, 0, 0.75]) leaf(m, y + up * 8 * size, (up * Math.PI) / 2 + a, a ? 5 : 7.5);
  }
}

/** A ribbon's cloth for bows: pinched folds running to the knot (the middle of the width), a fine line along both edges. */
export function ribbon(a, name, rect, colour, { line = null, shade = '#000000', light = '#ffffff' } = {}) {
  a.region(name, rect, { mm: [60, 40] }, (g) => {
    g.fill(colour, { weave: 0.5 });
    for (const y of [8, 16, 25, 33]) g.fold([[-2, y], [20, y + (y - 20) * 0.12], [62, y - (y - 20) * 0.2]], { w: 5, depth: 0.7, colour: shade, light });
    g.shade('M -2 -2 L -2 42', { w: 14, blur: 5, opacity: 0.4 });
    if (line) for (const y of [2.6, 37.4]) g.path(`M -5 ${y} L 65 ${y}`, { stroke: line, w: 1.6, h: 14 });
  });
}
