// The painter behind the pass-4 outfit atlases: one 1024 px picture per outfit that holds every scripted piece's cloth,
// trims and ornaments, and a normal map made from the same drawing.
//
//   import { Atlas } from './paint.mjs';
//   const a = new Atlas('cat');
//   a.region('bodice', [0, 0, 384, 400], { mm: [305, 318] }, (g) => { g.fill('#241f48'); g.gold('M 0 40 L 90 60'); });
//   await a.write();      // -> pipeline/outfits/textures/atlas/cat.png, cat_n.png, cat.json
//
// A region is a rectangle of the atlas with its own drawing units (`mm`: width and height in millimetres on the
// wearer, so a trim 4 wide is a 4 mm trim). Everything is drawn twice as vectors, once as colour and once as height;
// after that the pixels get what makes cloth look like cloth: weave, a slight unevenness of the dye, darker recesses
// beside every seam and fold, and the normal map. All of it is our own drawing: no photograph, no downloaded picture.
//
// Regions that repeat along u (frills, braids, chains) span the full width of the atlas ([0, y, 1024, h]) and are
// drawn so that the left and right edges meet.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(process.cwd(), 'package.json'));
const sharp = require('sharp');

export function random(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const mix = (a, b, k) => {
  const [p, q] = [rgb(a), rgb(b)];
  return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * k).toString(16).padStart(2, '0')).join('');
};
const n = (v) => Number(v).toFixed(2);
const grey = (h) => {
  const v = Math.max(0, Math.min(255, Math.round(128 + h)));
  return `rgb(${v},${v},${v})`;
};

/** Points to a closed or open smooth path (Catmull-Rom through the points). */
export function smoothPath(points, closed = false) {
  const p = points;
  const at = (i) => (closed ? p[(i + p.length) % p.length] : p[Math.max(0, Math.min(p.length - 1, i))]);
  let d = `M ${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 0; i < (closed ? p.length : p.length - 1); i += 1) {
    const [a, b, c, e] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += ` C ${n(b[0] + (c[0] - a[0]) / 6)} ${n(b[1] + (c[1] - a[1]) / 6)} ${n(c[0] - (e[0] - b[0]) / 6)} ${n(c[1] - (e[1] - b[1]) / 6)} ${n(c[0])} ${n(c[1])}`;
  }
  return closed ? d + ' Z' : d;
}

export const starPoints = (cx, cy, outer, inner, points = 4, start = -90, stretch = 1) =>
  Array.from({ length: points * 2 }, (_, i) => {
    const a = ((start + (180 * i) / points) * Math.PI) / 180;
    const r = i % 2 ? inner : outer;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a) * stretch];
  });
export const poly = (points) => 'M ' + points.map(([x, y]) => `${n(x)} ${n(y)}`).join(' L ') + ' Z';

/** What a region's drawing works with. `w` is a width in millimetres, `h` a height step (about -60 .. 60). */
class Pen {
  /** `soft`: how deep folds and shade are drawn (1 full; white cloth about 0.6, or its recesses read as soot under the
   *  lamp). `tint`: the colour shade goes to there, a lilac or warm grey instead of black. */
  constructor(atlas, name, rect, mm, seed, soft = 1, tint = null) {
    Object.assign(this, { atlas, name, rect, mm, W: mm[0], H: mm[1], rand: random(seed), soft, tint });
    this.colour = [];
    this.height = [];
    this.weave = [];
  }

  /** the cloth itself: its colour, and how strong its weave shows (0 none, 1 a plain cloth, 2 a coarse one) */
  fill(colour, { weave = 1, h = 0 } = {}) {
    this.colour.push(`<rect x="-20" y="-20" width="${this.W + 40}" height="${this.H + 40}" fill="${colour}"/>`);
    this.height.push(`<rect x="-20" y="-20" width="${this.W + 40}" height="${this.H + 40}" fill="${grey(h)}"/>`);
    this.weave.push(`<rect x="-20" y="-20" width="${this.W + 40}" height="${this.H + 40}" fill="${this._w(weave)}"/>`);
  }

  /** a blur for one drawn thing: its filter covers only that thing's own box (a filter as large as the picture takes minutes) */
  _blur(d, blur, w) {
    const v = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 1 < v.length; i += 2) [x0, y0, x1, y1] = [Math.min(x0, v[i]), Math.min(y0, v[i + 1]), Math.max(x1, v[i]), Math.max(y1, v[i + 1])];
    const m = w / 2 + blur * 3;
    [x0, y0] = [Math.max(-20, x0 - m), Math.max(-20, y0 - m)];
    [x1, y1] = [Math.min(this.W + 20, x1 + m), Math.min(this.H + 20, y1 + m)];
    const id = `f${this.atlas.filters.length}`;
    this.atlas.filters.push(`<filter id="${id}" filterUnits="userSpaceOnUse" x="${n(x0)}" y="${n(y0)}" width="${n(Math.max(0.1, x1 - x0))}" height="${n(Math.max(0.1, y1 - y0))}"><feGaussianBlur stdDeviation="${n(blur)}"/></filter>`);
    return id;
  }

  _w(weave) {
    const v = Math.round(Math.min(2.5, weave) * 100);
    return `rgb(${v},${v},${v})`;
  }

  /** A shape or a line. fill / stroke colours, `w` stroke width, `h` its height, `blur` in mm, `edge`: a dark line round it. */
  path(d, { fill = 'none', stroke = 'none', w = 0, h = null, weave = null, blur = 0, opacity = 1, dash = '', cap = 'round', edge = 0, edgeColour = '#000000', join = 'round' } = {}) {
    const filter = blur ? ` filter="url(#${this._blur(d, blur, w)})"` : '';
    const line = (f, s, width, o = 1) => `<path d="${d}" fill="${f}" stroke="${s}" stroke-width="${n(width)}" stroke-linecap="${cap}" stroke-linejoin="${join}"${dash ? ` stroke-dasharray="${dash}"` : ''} opacity="${o}"${filter}/>`;
    if (edge) this.colour.push(line('none', edgeColour, w + edge * 2, 0.5));
    this.colour.push(line(fill, stroke, w, opacity));
    const solid = fill !== 'none';
    if (h !== null) this.height.push(line(solid ? grey(h) : 'none', stroke !== 'none' || !solid ? grey(h) : 'none', w));
    if (weave !== null) this.weave.push(line(solid ? this._w(weave) : 'none', stroke !== 'none' || !solid ? this._w(weave) : 'none', w));
  }

  /** soft shade (dark) or light laid over the colour only (`own`: its own colour even in a tinted region, for dark cloth there) */
  shade(d, { w = 0, blur = 3, opacity = 0.35, colour = '#000000', fill = false, own = false } = {}) {
    if (this.tint && !own) [colour, opacity] = [this.tint, opacity * this.soft];
    this.path(d, { fill: fill ? colour : 'none', stroke: fill ? 'none' : colour, w, blur, opacity });
  }

  /** printed words, `size` mm high, their middle at x, baseline at y (Noto Sans SC, an open font; baked into the picture) */
  text(words, x, y, size, { colour = '#111111', weight = 700, opacity = 1, turn = 0, spacing = 0, anchor = 'middle' } = {}) {
    this.colour.push(`<text x="${n(x)}" y="${n(y)}" font-family="Noto Sans SC" font-weight="${weight}" font-size="${n(size)}" letter-spacing="${spacing}" text-anchor="${anchor}" fill="${colour}" opacity="${opacity}"${turn ? ` transform="rotate(${turn} ${n(x)} ${n(y)})"` : ''}>${words}</text>`);
  }

  /** a metal line lying on the cloth: dark below, a deep edge, the metal, a thin light along it */
  metal(d, w = 3, tone = 'gold') {
    const [deep, body, light] = { gold: ['#5d4420', '#b08a45', '#ecd59a'], silver: ['#77748a', '#b4b1c2', '#ececf4'], bronze: ['#6b3a1c', '#b4652f', '#eab27c'] }[tone];
    this.path(d, { stroke: '#000000', w: w * 1.9, opacity: 0.42, blur: w * 0.35 });
    this.path(d, { stroke: deep, w: w * 1.18, h: 14, weave: 0 });
    this.path(d, { stroke: body, w: w * 0.8, h: 30 });
    this.path(d, { stroke: light, w: w * 0.26, opacity: 0.9, h: 38 });
  }
  gold(d, w = 3) {
    this.metal(d, w, 'gold');
  }
  silver(d, w = 3) {
    this.metal(d, w, 'silver');
  }

  /** a seam: a groove with a row of stitches beside it */
  seam(d, { colour = '#000000', stitch = null } = {}) {
    this.path(d, { stroke: colour, w: 1.5, opacity: 0.5, blur: 0.5 });
    this.path(d, { stroke: colour, w: 0.6, opacity: 0.55, h: -26 });
    if (stitch) this.path(d, { stroke: stitch, w: 0.7, opacity: 0.55, dash: '2.4 1.7', cap: 'butt', h: 10 });
  }

  /** one fold of the cloth: a dark valley with a light flank beside it */
  fold(points, { w = 6, depth = 1, colour = '#000000', light = '#ffffff', side = 1 } = {}) {
    depth *= this.soft;
    if (this.tint) colour = this.tint;
    const d = smoothPath(points);
    const beside = smoothPath(points.map(([x, y]) => [x + side * w * 0.95, y + w * 0.1]));
    this.path(d, { stroke: colour, w, blur: w * 0.42, opacity: 0.3 * depth });
    this.path(d, { stroke: colour, w: w * 0.36, blur: w * 0.2, opacity: 0.3 * depth });
    this.path(beside, { stroke: light, w: w * 0.8, blur: w * 0.42, opacity: 0.13 * depth });
    this.height.push(`<path d="${d}" fill="none" stroke="${grey(-46 * depth)}" stroke-width="${n(w)}" stroke-linecap="round" opacity="0.75" filter="url(#${this._blur(d, w * 0.45, w)})"/>`);
    this.height.push(`<path d="${beside}" fill="none" stroke="${grey(26 * depth)}" stroke-width="${n(w * 0.9)}" stroke-linecap="round" opacity="0.6" filter="url(#${this._blur(beside, w * 0.45, w)})"/>`);
  }

  /** folds that start at a gathered edge and run out into the cloth: from y0 towards y1, `count` of them over the width */
  gathers(y0, y1, count, { depth = 1, x0 = 0, x1 = this.W, w = null, wander = 0.25, colour, light } = {}) {
    const step = (x1 - x0) / count;
    for (let i = 0; i < count; i += 1) {
      const x = x0 + step * (i + 0.5 + (this.rand() - 0.5) * 0.7);
      const reach = 0.45 + 0.55 * this.rand();
      const drift = (this.rand() - 0.5) * step * wander * 4;
      const points = [0, 0.35, 0.7, 1].map((t) => [x + drift * t * t, y0 + (y1 - y0) * reach * t]);
      this.fold(points, { w: (w ?? step * 0.42) * (0.75 + 0.5 * this.rand()), depth: depth * (0.6 + 0.5 * this.rand()), colour, light, side: this.rand() < 0.5 ? -1 : 1 });
    }
  }

  /** a faceted star jewel, seen from above, in a gold setting */
  star(cx, cy, r, { stretch = 1.25, inner = 0.4, rim = 'gold' } = {}) {
    const outer = starPoints(cx, cy, r, r * inner, 4, -90, stretch);
    this.path(poly(outer), { stroke: '#000000', w: r * 0.3, opacity: 0.45, blur: r * 0.1 });
    this.path(poly(outer), { fill: rim === 'gold' ? '#8b6a35' : '#8d8aa0', stroke: rim === 'gold' ? '#b98f49' : '#c4c1d2', w: r * 0.16, h: 26, weave: 0, join: 'miter' });
    const tones = ['#e9e4fa', '#9fa9e6', '#7d6cc4', '#b7a2ea', '#8db4e4', '#cfc6f4', '#6a5ab0', '#c3b8f0'];
    for (let i = 0; i < 8; i += 1) this.path(poly([[cx, cy], outer[i], outer[(i + 1) % 8]]), { fill: tones[i], h: 34 + (i % 2) * 8, weave: 0 });
    this.path(poly(starPoints(cx, cy, r * 0.96, r * inner * 0.92, 4, -90, stretch)), { stroke: '#f2deaa', w: r * 0.035, opacity: 0.8 });
  }
}

export class Atlas {
  constructor(name, { size = 1024, seed = 7, weavePx = 4 } = {}) {
    Object.assign(this, { name, size, ss: 2, seed, weavePx, regions: [], filters: [], shapes: {} });
  }

  region(name, rect, { mm, pad = 3, soft = 1, tint = null } = {}, draw = null) {
    const pen = new Pen(this, name, rect, mm ?? [rect[2], rect[3]], this.seed + this.regions.length * 101, soft, tint);
    draw?.(pen);
    this.regions.push({ name, rect, mm: [pen.W, pen.H], pad, pen });
    return pen;
  }

  svg(kind) {
    const S = this.size;
    let clips = '';
    let body = '';
    this.regions.forEach((r, i) => {
      const [x, y, w, h] = r.rect;
      const wide = w >= S;
      const p = r.pad;
      clips += `<clipPath id="c${i}"><rect x="${wide ? x : x - p}" y="${y - p}" width="${wide ? w : w + p * 2}" height="${h + p * 2}"/></clipPath>`;
      body += `<g clip-path="url(#c${i})"><g transform="translate(${x} ${y}) scale(${n(1)} ${n(1)}) scale(${w / r.mm[0]} ${h / r.mm[1]})">${r.pen[kind].join('')}</g></g>`;
    });
    const ground = kind === 'height' ? grey(0) : kind === 'weave' ? '#000' : '#808080';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${S * this.ss}" height="${S * this.ss}" viewBox="0 0 ${S} ${S}"><defs>${this.filters.join('')}${clips}</defs><rect width="100%" height="100%" fill="${ground}"/>${body}</svg>`;
  }

  async write({ cavity = 1, relief = 1, normal = 512 } = {}) {
    const N = this.size * this.ss;
    const raw = async (kind) => (await sharp(Buffer.from(this.svg(kind)), { limitInputPixels: false, unlimited: true }).resize(N, N).flatten({ background: '#808080' }).removeAlpha().raw().toBuffer({ resolveWithObject: true })).data;
    const [colour, heightRgb, weaveRgb] = await Promise.all(['colour', 'height', 'weave'].map(raw));
    const count = N * N;
    const H = new Float32Array(count);
    const rand = random(this.seed + 5);
    const mottle = this.noise(rand, 72, N); // the dye is never quite even
    const slub = this.noise(rand, 420, N, 4); // threads thicker here and there, stretched along the weave
    const p = this.weavePx * this.ss;
    for (let y = 0; y < N; y += 1) {
      for (let x = 0; x < N; x += 1) {
        const i = y * N + x;
        const w = weaveRgb[i * 3] / 100;
        const twill = Math.sin(((x + y * 1.0) * 2 * Math.PI) / p) * 0.6 + Math.sin(((x - y * 0.5) * 2 * Math.PI) / (p * 0.75)) * 0.4;
        H[i] = heightRgb[i * 3] - 128 + w * (twill * 3.2 + (slub[i] - 0.5) * 9 + (rand() - 0.5) * 3);
      }
    }
    const soft = this.blurred(H, N, 5 * this.ss);
    const wide = this.blurred(H, N, 16 * this.ss);
    const out = Buffer.alloc(count * 3);
    // soft regions: their recesses are shallower and go to their own tint, not to black
    const softness = new Uint8Array(count);
    const kinds = [{ soft: 1, dark: [1, 1, 1] }];
    for (const { rect, pad, pen } of this.regions) {
      if (!pen.tint) continue;
      kinds.push({ soft: pen.soft, dark: rgb(pen.tint).map((v) => 1 - v / 255) });
      const [x0, y0, x1, y1] = [rect[0] - pad, rect[1] - pad, rect[0] + rect[2] + pad, rect[1] + rect[3] + pad].map((v) => Math.max(0, Math.min(N, v * this.ss)));
      for (let y = y0; y < y1; y += 1) softness.fill(kinds.length - 1, y * N + x0, y * N + x1);
    }
    for (let y = 0; y < N; y += 1) {
      for (let x = 0; x < N; x += 1) {
        const i = y * N + x;
        const w = weaveRgb[i * 3] / 100;
        const deep = Math.max(0, soft[i] - H[i]) * 0.006 + Math.max(0, wide[i] - soft[i]) * 0.01; // below its surroundings: in shade
        const high = Math.max(0, H[i] - soft[i]) * 0.0028;
        const slope = (H[i] - H[Math.max(0, y - 2) * N + x]) * 0.0035; // faces up: a little lighter
        const dye = 1 + (mottle[i] - 0.5) * 0.16 * Math.min(1, w);
        const { soft: mild, dark } = kinds[softness[i]];
        const k = dye * (1 + Math.min(0.2, high)) * (1 + Math.max(-0.16, Math.min(0.16, slope)));
        const shut = Math.min(0.62, deep * cavity * mild);
        for (let c = 0; c < 3; c += 1) out[i * 3 + c] = Math.max(0, Math.min(240, colour[i * 3 + c] * k * (1 - shut * dark[c])));
      }
    }
    fs.mkdirSync(HERE, { recursive: true });
    await sharp(out, { raw: { width: N, height: N, channels: 3 } }).resize(this.size, this.size, { kernel: 'lanczos3' }).png().toFile(path.join(HERE, `${this.name}.png`));
    // the normal map, at `normal` px (the forms: folds, trims, seams; the weave is in the colour)
    const M = normal;
    const f = N / M;
    const small = new Float32Array(M * M);
    for (let y = 0; y < M; y += 1) for (let x = 0; x < M; x += 1) {
      let s = 0;
      for (let b = 0; b < f; b += 1) for (let a = 0; a < f; a += 1) s += H[(y * f + b) * N + x * f + a];
      small[y * M + x] = s / (f * f);
    }
    const nrm = Buffer.alloc(M * M * 3);
    const strength = 0.045 * relief;
    for (let y = 0; y < M; y += 1) for (let x = 0; x < M; x += 1) {
      const dx = (small[y * M + ((x + 1) % M)] - small[y * M + ((x + M - 1) % M)]) * strength;
      const dy = (small[Math.min(M - 1, y + 1) * M + x] - small[Math.max(0, y - 1) * M + x]) * strength;
      const l = Math.hypot(dx, dy, 1);
      nrm[(y * M + x) * 3] = Math.round(((-dx / l) * 0.5 + 0.5) * 255);
      nrm[(y * M + x) * 3 + 1] = Math.round(((dy / l) * 0.5 + 0.5) * 255); // green up: V runs up, the picture down
      nrm[(y * M + x) * 3 + 2] = Math.round(((1 / l) * 0.5 + 0.5) * 255);
    }
    await sharp(nrm, { raw: { width: M, height: M, channels: 3 } }).png().toFile(path.join(HERE, `${this.name}_n.png`));
    const layout = { size: this.size, regions: Object.fromEntries(this.regions.map((r) => [r.name, { rect: r.rect, mm: r.mm }])), shapes: this.shapes };
    fs.writeFileSync(path.join(HERE, `${this.name}.json`), JSON.stringify(layout, null, 1));
    console.log(`${this.name}: ${this.regions.length} regions`);
  }

  /** soft value noise 0..1 with about `cells` cells across (tiles in x) */
  noise(rand, cells, N, stretch = 1) {
    const cy = Math.max(2, Math.round(cells / stretch));
    const grid = Float32Array.from({ length: cells * (cy + 1) }, () => rand());
    const out = new Float32Array(N * N);
    for (let y = 0; y < N; y += 1) {
      const v = (y / N) * cy;
      const j = Math.floor(v);
      const fy = (v - j) ** 2 * (3 - 2 * (v - j));
      for (let x = 0; x < N; x += 1) {
        const u = (x / N) * cells;
        const i = Math.floor(u);
        const fx = (u - i) ** 2 * (3 - 2 * (u - i));
        const at = (a, b) => grid[b * cells + (a % cells)];
        out[y * N + x] = (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy;
      }
    }
    return out;
  }

  /** three box blurs: close to a Gaussian of `r` pixels */
  blurred(src, N, r) {
    let a = Float32Array.from(src);
    let b = new Float32Array(src.length);
    const k = Math.max(1, Math.round(r * 0.8));
    for (let pass = 0; pass < 2; pass += 1) {
      for (let y = 0; y < N; y += 1) {
        let s = 0;
        for (let x = -k; x <= k; x += 1) s += a[y * N + ((x + N) % N)];
        for (let x = 0; x < N; x += 1) {
          b[y * N + x] = s / (2 * k + 1);
          s += a[y * N + ((x + k + 1) % N)] - a[y * N + ((x - k + N) % N)];
        }
      }
      for (let x = 0; x < N; x += 1) {
        let s = 0;
        for (let y = -k; y <= k; y += 1) s += b[Math.max(0, Math.min(N - 1, y)) * N + x];
        for (let y = 0; y < N; y += 1) {
          a[y * N + x] = s / (2 * k + 1);
          s += b[Math.min(N - 1, y + k + 1) * N + x] - b[Math.max(0, y - k) * N + x];
        }
      }
    }
    return a;
  }
}
