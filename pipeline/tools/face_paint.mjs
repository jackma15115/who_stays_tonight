/**
 * The face paint: what a face's life comes from when its skin is clean and smooth. No pores, no
 * wrinkles, no grain: soft strokes of light, shade and colour where a good painter puts them
 * (blush high on the cheek, contour under the cheekbone and beside the nose, lights on bridge,
 * tip, cheekbone and upper lip, a warm nose, the openings of the nose, lips with a gradient, a
 * gloss and fine lines, lids with a fold, lashes below).
 *
 * Switched on by `look.paint` (an object, see PAINT; {} takes all of it as it stands). It replaces the older
 * terms of the same places (contour, highlight, nose, lip_form, blush, warmth, relief); a look that
 * has it leaves those at 0. What a make-up changes stays where it was: colour and strength of lips, gloss,
 * blush and lids come from the look itself (lips, lip_strength, lip_gloss, blush, blush_strength,
 * shadow, shadow_strength), so every outfit's own face keeps working. All places are in texels of the 1024 skin layout, which has the
 * features of every head at the same spots: `u` runs down the face (brow 838, eyes 860, tip of the
 * nose 891, lips 931.6, chin 963), `s` is the distance from its middle.
 */
import sharp from 'sharp';
import { smooth } from './face_form.mjs';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
const blob = (u, s, cu, cs, ru, rs) => Math.exp(-(((u - cu) / ru) ** 2 + ((s - cs) / rs) ** 2) / 2);
const band = (v, c, r) => Math.exp(-(((v - c) / r) ** 2) / 2);

export const PAINT = {
  blush_at: [885, 47, 8.5, 16], // middle (u, s) and reach
  blush_nose: 0.45, // share of it on the end of the nose and across its back
  cheekbone: 0.22, // shade under the cheekbone
  cheek_light: 0.6, // light on top of it
  jaw: 0.35, // shade along the jaw
  temple: 0.3,
  nose_sides: 0.55,
  nose_back: 0.55, // light down the back
  nose_tip: 0.7,
  wings: 0.6, // the groove behind the wings and the shade under them
  nostrils: 0.85,
  philtrum: 0.55,
  mouth_shade: 0.6, // under the lower lip and at the corners
  chin: 0.5, // light on the chin, shade in the fold over it
  lip_inner: 0.45, // how much deeper the lips are where they meet
  lip_lines: 0.5,
  lip_shape: { peak: 913, dip: 915.2, at: 5.6, bottom: 946.4, half: 22.2 },
  socket: 0.4, // shade in the inner corner, between brow and nose
  under_eye: 0.25, // the soft hollow under the lower lid
  fold: 0, // from the wing of the nose past the mouth (an older face)
  lower_lashes: 0, // 0..1
  lower_count: 13,
  lower_from: 0.36, // where they begin, 0 the inner corner .. 1 the outer
  lower_long: 1, // times their length
  // thin_edge, edge_reach (optimize_glb.mjs): 1 a soft shadow and single hairs along the hairline; how far (texels) hairs stand out in front of it (13)
  marks: [], // {at: [u, s signed], r, colour, by}
  freckles: 0,
  gloss: 1, // how much smoother than the rest the skin is where it catches light (see glossOf)
};

/** Distance from a place to a line of points, and how far along it (0..1). */
function stroke(points) {
  const seg = [];
  let total = 0;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const [a, b] = [points[i], points[i + 1]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    seg.push({ a, d: [b[0] - a[0], b[1] - a[1]], l, from: total });
    total += l;
  }
  const lo = [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1]))];
  const hi = [Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
  return (u, s, r, taper = 0) => {
    const far = 3.2 * r;
    if (u < lo[0] - far || u > hi[0] + far || s < lo[1] - far || s > hi[1] + far) return 0;
    let best = Infinity;
    let along = 0;
    for (const { a, d, l, from } of seg) {
      const t = clamp01(((u - a[0]) * d[0] + (s - a[1]) * d[1]) / (l * l));
      const q = (u - a[0] - d[0] * t) ** 2 + (s - a[1] - d[1] * t) ** 2;
      if (q < best) {
        best = q;
        along = (from + l * t) / total;
      }
    }
    const ends = taper ? smooth(0, taper, along) * smooth(1, 1 - taper, along) : 1;
    return Math.exp(-best / (2 * r * r)) * (taper ? 0.15 + 0.85 * ends : 1);
  };
}

const LINES = {
  cheekbone: stroke([[884, 96], [894, 82], [904, 66], [911, 52]]),
  cheekLight: stroke([[877, 74], [882, 60], [887, 47]]),
  jaw: stroke([[925, 104], [950, 88], [972, 62], [984, 34], [987, 0]]),
  side: stroke([[846, 14], [856, 12.4], [868, 11.4], [879, 11.4], [886, 12.6]]),
  wing: stroke([[884.5, 13], [889, 15.8], [894, 17], [899, 16.8], [902.5, 14.4]]),
  groove: stroke([[886, 7.6], [891, 8.4], [895.5, 8.8]]),
  ridge: stroke([[904, 3.8], [909, 4.3], [914, 5.2]]),
  under: stroke([[950.2, 0], [949.4, 6], [946, 12.5]]),
  fold: stroke([[894, 18.5], [902, 23], [912, 27], [923, 29.5], [934, 30]]),
};

/** A steady value for a place: 0..1. */
const noise = (i, j = 0) => {
  const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The lips at a distance from the middle, as places down the face: [upper outline, where the upper lip turns in,
 * where the lower one comes out, lower outline]; null past the corners. What lies between the two turns is
 * hidden while the mouth is shut.
 */
function lipEdges(shape, s) {
  const x = Math.abs(s) / shape.half;
  if (x >= 1) return null;
  const line = 929.5;
  const at = shape.at / shape.half;
  // the bow: a dip in the middle, a rounded peak, then a long soft fall to the corner
  const top = x <= at ? shape.peak + (shape.dip - shape.peak) * (0.5 + 0.5 * Math.cos((Math.PI * x) / at)) : shape.peak + (line - shape.peak) * ((x - at) / (1 - at)) ** 1.7;
  const bottom = line + (shape.bottom - line) * (1 - x ** 2.4) ** 0.8;
  const inner = Math.sqrt(1 - x * x);
  return [top, Math.max(top, line - 9 * inner), Math.min(bottom, line + 5 * inner), bottom];
}

/**
 * The painter for one look: `apply(rgb, u, signed)` lays all strokes on a colour. `slits.eye` gives the
 * chains of the lids' edges (for the lashes below and the colour on the lid).
 */
export function facePainter(look, slits) {
  const o = { ...PAINT, ...look.paint, lip_shape: { ...PAINT.lip_shape, ...(look.paint.lip_shape ?? {}) } };
  const blush = hex(look.blush);
  const lips = hex(look.lips);
  const lids = hex(look.shadow);
  const eye = slits?.eye;
  const mix = (rgb, c, w) => {
    for (let k = 0; k < 3; k += 1) rgb[k] += (c[k] - rgb[k]) * w;
  };
  // shade is warm: red goes last. `w` 1 is the full stroke
  const shade = (rgb, w, deep = 1) => {
    rgb[0] *= 1 - 0.24 * deep * w;
    rgb[1] *= 1 - 0.36 * deep * w;
    rgb[2] *= 1 - 0.38 * deep * w;
  };
  const light = (rgb, w) => {
    for (let k = 0; k < 3; k += 1) rgb[k] += ([255, 246, 236][k] - rgb[k]) * w;
  };
  const freckles = [];
  if (o.freckles > 0) {
    for (let n = 0; n < 90; n += 1) {
      const s = (noise(n, 1) - 0.5) * 2 * 62;
      const u = 884 + 10 * (noise(n, 2) + noise(n, 3) - 1) + Math.abs(s) * 0.04;
      freckles.push([u, s, 0.35 + 0.4 * noise(n, 4), 0.35 + 0.65 * noise(n, 5)]);
    }
  }
  const lashes = [];
  if (eye && o.lower_lashes > 0) {
    // single short lashes under the outer two thirds of the lower lid, in loose groups, fanning outwards
    const chain = eye.lower.map((p) => [p[0], p[1]]).sort((a, b) => a[1] - b[1]);
    const width = eye.hi[1] - eye.lo[1];
    const n = o.lower_count;
    for (let i = 0; i < n; i += 1) {
      const t = o.lower_from + ((0.96 - o.lower_from) * (i + 0.35 * (noise(i, 7) - 0.5))) / (n - 1);
      const s = eye.lo[1] + t * width;
      let u = chain[chain.length - 1][0];
      for (let k = 1; k < chain.length; k += 1) {
        if (s <= chain[k][1]) {
          u = chain[k - 1][0] + ((chain[k][0] - chain[k - 1][0]) * (s - chain[k - 1][1])) / (chain[k][1] - chain[k - 1][1] || 1);
          break;
        }
      }
      const long = (1.1 + 0.9 * smooth(0.35, 0.85, t)) * (0.8 + 0.4 * noise(i, 8)) * o.lower_long;
      const lean = -0.1 + 0.75 * t;
      lashes.push({ u: u + 1.7, s, du: long, ds: long * lean, l2: long * long * (1 + lean * lean) });
    }
  }
  return function apply(rgb, u, signed) {
    const s = Math.abs(signed);
    if (u < 740 || u > 1000 || s > 130) return 0;
    // ---- broad: colour first, then shade, then light
    const [bu, bs, ru, rs] = o.blush_at;
    const cheek = blob(u, s, bu + 0.06 * (bs - s), bs, ru, rs);
    const end = blob(u, s, 892, 0, 6.5, 9.5) + 0.55 * blob(u, s, 878, 0, 7, 22);
    mix(rgb, blush, clamp01(cheek + o.blush_nose * end) * look.blush_strength);
    let dark = 0.62 * o.cheekbone * LINES.cheekbone(u, s, 8.5, 0.3) + 0.6 * o.jaw * LINES.jaw(u, s, 9) + 0.5 * o.temple * blob(u, s, 838, 84, 16, 12);
    dark += 0.55 * o.nose_sides * LINES.side(u, s, 3.3, 0.25) + 0.62 * o.socket * blob(u, s, 850, 17, 6.5, 5);
    dark += 0.26 * o.under_eye * blob(u, s, 875.5, 30, 2.6, 10);
    dark += 0.5 * o.chin * blob(u, s, 953.5, 0, 2.8, 10);
    shade(rgb, clamp01(dark));
    let lit = 0.12 * o.cheek_light * LINES.cheekLight(u, s, 4.6, 0.3) + 0.1 * o.chin * blob(u, s, 964, 0, 4.5, 7) + 0.05 * blob(u, s, 812, 0, 12, 22);
    lit += 0.13 * o.nose_back * band(s, 0, 3.1) * smooth(848, 858, u) * smooth(888, 879, u);
    light(rgb, clamp01(lit));
    // ---- the nose from the front
    if (u > 878 && u < 922 && s < 26) {
      shade(rgb, clamp01(o.wings * (0.95 * LINES.wing(u, s, 1.25, 0.2) + 0.4 * LINES.groove(u, s, 1.5, 0.3) + 0.55 * blob(u, s, 903, 13, 1.8, 4.2) + 0.5 * blob(u, s, 903.8, 0, 2.2, 6))));
      light(rgb, clamp01(0.34 * o.nose_tip * blob(u, s, 889.3, 0, 2.3, 2.9) + 0.12 * o.nose_tip * blob(u, s, 891.5, 11.6, 1.6, 1.4)));
      const hole = clamp01(2 * blob(u, s, 897.8, 8.2, 1.35, 2.1));
      mix(rgb, [52, 22, 20], hole * o.nostrils);
      const ridge = LINES.ridge(u, s, 1.35, 0.2);
      light(rgb, 0.13 * o.philtrum * ridge);
      shade(rgb, clamp01(0.5 * o.philtrum * band(s, 0, 1.7) * smooth(902, 906, u) * smooth(917, 912, u)));
    }
    // ---- the eye's surroundings: colour on the lid, a warm rim, the lashes below
    if (eye && u > 836 && u < 884 && s > eye.lo[1] - 14 && s < eye.hi[1] + 24) {
      const t = (s - eye.lo[1]) / (eye.hi[1] - eye.lo[1]);
      const lid = smooth(-0.15, 0.25, t) * smooth(1.55, 0.95, t);
      const over = blob(u, s, 852.5, eye.lo[1] + 0.62 * (eye.hi[1] - eye.lo[1]), 5, 15) * lid;
      const corner = blob(u, s, eye.hi[0] + 0.8, eye.hi[1] + 1.5, 3.6, 5);
      mix(rgb, [lids[0], lids[1], lids[2]], clamp01(over + 0.8 * corner) * look.shadow_strength);
      let hair = 0;
      for (const h of lashes) {
        const q = ((u - h.u) * h.du + (s - h.s) * h.ds) / h.l2;
        if (q < 0 || q > 1) continue;
        const w = 0.22 * (1 - 0.7 * q);
        hair = Math.max(hair, (1 - smooth(w * 0.5, w * 1.6, Math.hypot(u - h.u - h.du * q, s - h.s - h.ds * q))) * (1 - 0.35 * q));
      }
      if (hair > 0) mix(rgb, [26, 15, 14], Math.min(1, hair * o.lower_lashes * 1.6));
    }
    // ---- marks of their own
    for (const [fu, fs, r, w] of freckles) if (Math.abs(u - fu) < 2.5 && Math.abs(signed - fs) < 2.5) mix(rgb, [168, 104, 78], blob(u, signed, fu, fs, r, r) * w * o.freckles);
    for (const m of o.marks) if (Math.abs(u - m.at[0]) < 5 * m.r && Math.abs(signed - m.at[1]) < 5 * m.r) mix(rgb, hex(m.colour ?? '#5a3428'), (1 - smooth(m.r * 0.6, m.r * 1.3, Math.hypot(u - m.at[0], signed - m.at[1]))) * (m.by ?? 0.8));
    if (o.fold > 0) shade(rgb, clamp01(0.6 * o.fold * LINES.fold(u, s, 2.3, 0.35)));
    // ---- the mouth
    let onLips = 0;
    if (u > 908 && u < 958 && s < 28) {
      shade(rgb, clamp01(o.mouth_shade * (0.72 * LINES.under(u, s, 2.1, 0.0) + 0.45 * blob(u, s, 929.8, 23.6, 2.2, 1.8))));
      const edges = lipEdges(o.lip_shape, signed);
      if (edges) {
        const [top, turnUp, turnDown, bottom] = edges;
        light(rgb, 0.2 * o.philtrum * band(u, top - 1.3, 0.8) * smooth(16, 7, s)); // the light along the upper lip's edge
        const upper = u < 929.5;
        const inside = upper ? smooth(top - 0.5, top + 0.8, u) : smooth(bottom + 0.6, bottom - 0.9, u);
        onLips = inside * smooth(1, 0.93, s / o.lip_shape.half);
        if (onLips > 0) {
          const d = clamp01(upper ? (turnUp - u) / Math.max(1, turnUp - top) : (u - turnDown) / Math.max(1, bottom - turnDown)); // 0 where they meet, 1 at the outline
          let k = 1 - o.lip_inner * (upper ? 0.3 : 0.5) * (1 - d) ** (upper ? 1.6 : 2.2);
          k *= 1 - 0.14 * smooth(0.55, 1, s / o.lip_shape.half);
          // the fine lines of the lips run across them, fanning a little; soft, and gone at the edges
          const fan = signed * (1 + 0.25 * d);
          const line = 0.5 * Math.sin(fan * 3.1 + 1.3 * Math.sin(fan * 1.3)) + 0.5 * Math.sin(fan * 5.6 + 2);
          k *= 1 + 0.035 * o.lip_lines * line * smooth(0, 0.25, d) * smooth(1, 0.75, d);
          const cover = onLips * look.lip_strength * (1 - 0.3 * smooth(0.55, 1, d));
          mix(rgb, [lips[0] * k, lips[1] * k * (0.96 + 0.04 * d), lips[2] * k * (0.96 + 0.04 * d)], cover);
          // gloss: a broken soft light on the fullest of the lower lip, a thin one on the bow's peaks
          const broken = 0.75 + 0.25 * line;
          const wet = upper ? 0.4 * blob(u, s, top + 1.6, 5.2, 0.7, 3) : blob(u, s, 938.6, 5.6, 1.5, 4) + 0.35 * blob(u, s, 941, 0, 2, 7);
          light(rgb, clamp01(wet * broken) * look.lip_gloss * onLips);
        }
      }
    }
    return onLips;
  };
}

/** Colour in iris radii. In a dim room the pupil fills more of the iris.
 * Keep a dark limbal edge but avoid a black ring around a luminous lower half. */
export function eyeColour(ex, ey, iris, inner, look) {
  const r = Math.hypot(ex, ey);
  const P = Math.min(0.64, look.pupil * 1.38);
  const fall = smooth(1.02, 2.35, r);
  const lid = 1 - 0.14 * smooth(0.15, 1.15, ey);
  const rgb = [(222 - 37 * fall) * lid, (215 - 48 * fall) * lid, (212 - 46 * fall) * lid];
  if (r < 1.12) {
    const angle = Math.atan2(ey, ex);
    const ring = 0.58 + 0.045 * Math.sin(angle * 9) + 0.022 * Math.sin(angle * 23);
    const near = 1 - smooth(ring - 0.1, ring + 0.14, r);
    const fibre = Math.sin(angle * 41 + 2.6 * Math.sin(angle * 7) + r * 4);
    const rim = 1 - 0.78 * look.iris_ring * smooth(0.73, 0.98, r);
    const sheen = 1 + 0.31 * smooth(0.1, -0.8, ey) - 0.31 * smooth(-0.2, 0.85, ey);
    const k = (0.92 + 0.045 * fibre) * sheen * rim;
    const pupil = 1 - smooth(P - 0.04, P + 0.065, r);
    const edge = 1 - smooth(0.94, 1.12, r);
    for (let c = 0; c < 3; c += 1) {
      const colour = (iris[c] + (inner[c] - iris[c]) * near * 0.45) * k;
      rgb[c] += (colour + (12 - colour) * pupil - rgb[c]) * edge;
    }
    // A small, soft reflection of the overhead strip, plus bounce off the table.
    const strip = Math.hypot((ex + 0.26) / 0.215, (ey - 0.14 + 0.19 * (ex + 0.26)) / 0.16);
    const catchLight = 0.94 * (1 - smooth(0.7, 1.22, strip)) + 0.11 * (1 - smooth(0, 2.3, strip));
    const bounce = 0.28 * (1 - smooth(0.18, 1.25, Math.hypot((ex - 0.34) / 0.22, (ey + 0.53) / 0.125)));
    const glint = clamp01(Math.max(catchLight, bounce) * look.catchlight);
    for (let c = 0; c < 3; c += 1) rgb[c] += (255 - rgb[c]) * glint;
  }
  return rgb;
}

/**
 * Where each eye's iris sits in the eye texture and which way is up there, read from
 * the mesh so that it holds for any eye asset.
 */
function eyeFrames(mesh, alphaAt, turned = 0) {
  // `turned`: how far (radians) the build turned the balls down in their sockets (settle_gaze); the front is there then
  const [cos, sin] = [Math.cos(turned), Math.sin(turned)];
  const frames = [];
  for (const primitive of mesh.listPrimitives()) {
    const position = primitive.getAttribute('POSITION');
    const uv = primitive.getAttribute('TEXCOORD_0');
    if (!position || !uv) continue;
    const p = [0, 0, 0];
    const t = [0, 0];
    for (const sign of [1, -1]) {
      const points = [];
      for (let i = 0; i < position.getCount(); i += 1) {
        position.getElement(i, p);
        uv.getElement(i, t);
        if (p[0] * sign <= 0 || alphaAt(t[0], t[1]) < 0.5) continue; // the clear cornea shell maps to a transparent patch
        points.push([p[0], p[1] * cos + p[2] * sin, p[2] * cos - p[1] * sin, t[0], t[1]]);
      }
      if (points.length < 12) continue;
      const front = Math.max(...points.map((q) => q[2]));
      const cap = points.filter((q) => q[2] > front - 0.006);
      const tip = points.filter((q) => q[2] > front - 0.0012);
      const centre = [0, 1, 3, 4].map((c) => tip.reduce((sum, q) => sum + q[c], 0) / tip.length);
      // least squares: uv offset = A * (x, y) offset
      let sxx = 0;
      let sxy = 0;
      let syy = 0;
      const b = [0, 0, 0, 0];
      for (const q of cap) {
        const dx = q[0] - centre[0];
        const dy = q[1] - centre[1];
        sxx += dx * dx;
        sxy += dx * dy;
        syy += dy * dy;
        b[0] += dx * (q[3] - centre[2]);
        b[1] += dy * (q[3] - centre[2]);
        b[2] += dx * (q[4] - centre[3]);
        b[3] += dy * (q[4] - centre[3]);
      }
      const det = sxx * syy - sxy * sxy;
      const a = [(b[0] * syy - b[1] * sxy) / det, (b[1] * sxx - b[0] * sxy) / det, (b[2] * syy - b[3] * sxy) / det, (b[3] * sxx - b[2] * sxy) / det];
      const scale = Math.sqrt(Math.abs(a[0] * a[3] - a[1] * a[2])); // uv per metre
      // the character faces +z: the eye at +x is its own left
      frames.push({ u: centre[2], v: centre[3], right: [a[0] / scale, a[2] / scale], up: [a[1] / scale, a[3] / scale], side: sign > 0 ? 'left' : 'right' });
    }
  }
  return frames;
}

/**
 * Eyes: painted, not photographed. A larger iris with a dark rim, a lid shadow across
 * the top, a lighter lower half and a catchlight, which is what makes an eye look alive
 * when the lamp is overhead and the real highlight is hidden by the brow.
 */
export async function paintEyes(document, look, turned = 0) {
  const mesh = document.getRoot().listNodes().find((n) => n.getName() === 'Eyes')?.getMesh();
  const material = mesh?.listPrimitives()[0]?.getMaterial();
  const base = material?.getBaseColorTexture();
  if (!base) return;
  const S = 512;
  const source = await sharp(base.getImage()).resize(S, S).ensureAlpha().raw().toBuffer();
  const alphaAt = (u, v) => source[(Math.min(S - 1, Math.max(0, Math.round(v * S))) * S + Math.min(S - 1, Math.max(0, Math.round(u * S)))) * 4 + 3] / 255;
  const frames = eyeFrames(mesh, alphaAt, turned);
  if (!frames.length) return;
  const R = 0.115 * look.iris_scale * (look.paint ? 0.956 : 1); // allow a little white at either side
  // one colour for both eyes, or the wearer's left and right apart (iris_left, iris_right; colour only)
  const coloursOf = (value) => {
    const iris = hex(value);
    const inner = look.iris_inner && value === look.iris ? hex(look.iris_inner) : [Math.min(255, iris[0] * 1.5 + 24), Math.min(255, iris[1] * 1.34 + 14), iris[2] * 1.05];
    return { iris, inner };
  };
  const eyeColours = { left: coloursOf(look.iris_left ?? look.iris), right: coloursOf(look.iris_right ?? look.iris) };
  const P = look.pupil;
  const out = Buffer.from(source);
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const i = (y * S + x) * 4;
      if (source[i + 3] < 128) continue;
      const u = (x + 0.5) / S;
      const v = (y + 0.5) / S;
      let frame = frames[0];
      let best = Infinity;
      for (const f of frames) {
        const d = (u - f.u) ** 2 + (v - f.v) ** 2;
        if (d < best) {
          best = d;
          frame = f;
        }
      }
      const { iris, inner: irisInner } = eyeColours[frame.side];
      // eye space, in iris radii: ex towards the viewer's right, ey up
      const du = u - frame.u;
      const dv = v - frame.v;
      const focus = look.paint ? (frame.side === 'left' ? 0.055 : -0.055) : 0;
      const ex = (du * frame.right[0] + dv * frame.right[1]) / R + focus;
      const ey = (du * frame.up[0] + dv * frame.up[1]) / R;
      const r = Math.hypot(ex, ey);
      // the white: clean, a little warm, darker towards the corners and under the upper lid
      const fall = smooth(1.1, 2.5, r);
      // never pure white: a white eyeball in a dim room is a doll's
      const white = [224 - 30 * fall, 218 - 38 * fall, 214 - 40 * fall];
      const rgb = look.paint ? eyeColour(ex, ey, iris, irisInner, look) : white;
      if (r < 1.08 && !look.paint) {
        const angle = Math.atan2(ey, ex);
        // fibres: streaks from the pupil outwards, fine ones over broad ones
        const fine = Math.sin(angle * 61 + 3.1 * Math.sin(angle * 7) + r * 5);
        const broad = Math.sin(angle * 23 + 2.2 * Math.sin(angle * 5 + 1.3));
        const fibre = (0.6 * fine + 0.4 * broad) * smooth(P, P + 0.22, r) * smooth(1.0, 0.82, r);
        // the inner colour sits round the pupil in a ragged ring
        const ring = 0.58 + 0.06 * Math.sin(angle * 9) + 0.04 * Math.sin(angle * 17 + 1);
        const inner = (1 - smooth(ring - 0.14, ring + 0.1, r)) * 0.85;
        let shade = 0.9 + 0.36 * smooth(1.0, 0.45, r); // lighter towards the pupil
        shade *= 1 - look.iris_ring * smooth(0.74, 1.0, r); // dark rim
        shade *= 1 + 0.17 * fibre;
        shade *= 1 + 0.5 * smooth(0.15, -0.85, ey) * smooth(0.3, 0.72, r) * smooth(1.0, 0.86, r); // light pooling in the lower half
        const pupil = 1 - smooth(P - 0.04, P + 0.04, r);
        const edge = 1 - smooth(0.98, 1.08, r);
        for (let c = 0; c < 3; c += 1) {
          const colour = Math.min(255, (iris[c] + (irisInner[c] - iris[c]) * inner) * shade) * (1 - pupil) + 8 * pupil;
          rgb[c] = white[c] + (colour - white[c]) * edge;
        }
        if (look.catchlight > 0) {
          // pure white, and only these are: the client lets pure white glow, so they outlast a lamp from straight above
          const main = 1 - smooth(0.21, 0.29, Math.hypot(ex + 0.36, (ey - 0.3) * 1.1));
          const small = 0.75 * (1 - smooth(0.08, 0.14, Math.hypot(ex - 0.38, ey + 0.4)));
          const glint = clamp01(Math.max(main, small) * look.catchlight);
          for (let c = 0; c < 3; c += 1) rgb[c] += (255 - rgb[c]) * glint;
        }
      }
      for (let c = 0; c < 3; c += 1) out[i + c] = Math.max(0, Math.min(255, Math.round(rgb[c])));
    }
  }
  const png = await sharp(out, { raw: { width: S, height: S, channels: 4 } }).png().toBuffer();
  base.setImage(png).setMimeType('image/png');
}

const LASH_BEGIN = 0.2; // where along the lid the first lash stands, 0 the inner corner

/**
 * The lash tile, 0..1 per pixel, roots along the bottom, the inner corner on the left: a thin dark
 * line at the lid and separate lashes over it, in tapered groups, longer and leaning further towards
 * the outer corner. Drawn broad enough at the root to outlive the alpha test at the table.
 */
export function lashes({ w, h, pad }, strength) {
  const alpha = new Float32Array(w * h);
  const span = w - 2 * pad;
  const base = h - pad;
  const tall = h - 2 * pad;
  const line = tall * (0.2 + 0.1 * strength);
  const hairs = [];
  const count = 13;
  for (let n = 0; n < count; n += 1) {
    // none in the inner corner: from the side they hung down there as a hook beside the nose
    const t = LASH_BEGIN + 0.03 + ((n + 0.5 + 0.35 * (noise(n, 11) - 0.5)) / count) * (0.97 - LASH_BEGIN);
    const long = tall * (0.3 + 0.68 * smooth(LASH_BEGIN, 0.8, t)) * (0.55 + 0.45 * strength) * (n % 3 === 1 ? 0.82 : 1);
    hairs.push({ root: pad + t * span, long, lean: (2 + 26 * t) * (0.8 + 0.4 * noise(n, 12)), half: 7.4 + 1.6 * noise(n, 13) });
  }
  for (let y = 0; y < h; y += 1) {
    const rise = base - y;
    if (rise < -1) continue;
    for (let x = 0; x < w; x += 1) {
      const t = (x - pad) / span;
      const thick = line * (0.55 + 0.6 * smooth(0, 0.7, t)) * (1 - 0.8 * smooth(0.88, 1, t));
      let a = (1 - smooth(thick * 0.75, thick * 1.15, rise)) * smooth(LASH_BEGIN - 0.03, LASH_BEGIN + 0.05, t);
      for (const o of hairs) {
        const q = rise / o.long;
        if (q > 1 || a >= 1) continue;
        const cx = o.root + o.lean * q ** 1.7;
        const half = o.half * (1 - q) ** 1.15 + 1.3;
        a = Math.max(a, 1 - smooth(half * 0.7, half * 1.05, Math.abs(x - cx)));
      }
      alpha[y * w + x] = a * smooth(0, pad, Math.min(x, w - 1 - x)) * smooth(-1, 0.5, rise);
    }
  }
  return alpha;
}

/**
 * How smooth the skin is, per vertex (0 as the rest of the skin .. 1 wet): the lamp then finds the end of the
 * nose, the lids, the cheekbones and the lips each in its own way. The client reads it as `_gloss`
 * and takes roughness down by it: no texture and nothing to look up.
 */
export function glossOf(primitive, look) {
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const out = new Float32Array(uv.length / 2);
  const strength = look.paint.gloss ?? PAINT.gloss;
  const shape = { ...PAINT.lip_shape, ...(look.paint.lip_shape ?? {}) };
  for (let v = 0; v < out.length; v += 1) {
    const u = uv[v * 2] * 1024;
    const s = Math.abs(uv[v * 2 + 1] * 1024 - 529.2);
    if (u < 760 || u > 990 || s > 100) continue;
    let g = 0.34 * blob(u, s, 815, 0, 14, 30); // forehead
    g = Math.max(g, 0.42 * band(s, 0, 4) * smooth(846, 856, u) * smooth(892, 884, u)); // the back of the nose
    g = Math.max(g, 0.8 * blob(u, s, 890, 0, 4.5, 5), 0.4 * blob(u, s, 892, 12, 3.5, 3)); // its end and wings
    g = Math.max(g, 0.46 * blob(u, s, 883, 58, 7, 15)); // cheekbone
    g = Math.max(g, 0.55 * blob(u, s, 853, 44, 4.5, 14)); // upper lid
    g = Math.max(g, 0.4 * blob(u, s, 911, 4.5, 3.5, 3)); // over the bow
    g = Math.max(g, 0.32 * blob(u, s, 963, 0, 7, 11)); // chin
    const edges = lipEdges(shape, s);
    if (edges && u > edges[0] && u < edges[3]) g = Math.max(g, 0.88 * smooth(edges[0], edges[0] + 2.5, u) * smooth(edges[3], edges[3] - 3, u));
    out[v] = Math.round(Math.min(1, g * strength) * 32) / 32;
  }
  return out;
}
