// Finish a built character folder for the web: paint the cast's shared look into the
// textures, then compress (WebP textures + meshopt geometry).
//   node pipeline/tools/optimize_glb.mjs <built dir> <public dir> [--standalone] [--base <built dir of the character>]
// A build made with --outfit (its manifest carries `outfit`) is written beside the character instead, as
// <public dir>/outfits/<name>/: only what the outfit changes (see buildOutfit). --standalone writes such a build as a
// whole character folder all the same (the outfit line reads the game's poses from one).
// Keeps the `_VID` attribute exact (it is an index, not a measurement).
//
// The look (see docs/redesign: clean realism, the detail level of a 2015 life-sim):
//   skin    even tone, no pores; soft blush, clear lips, a dark lash line, hair-coloured scalp
//   eyes    a slightly larger iris with a dark rim and a painted catchlight
//   brows   one soft filled shape instead of single hairs; lashes one soft fringe
//   hair    grey streak map, so the tint in the spec is the hair colour; dyed streaks and tips as vertex colours
//   face    the head has a texture of its own, 2.75 times as dense as the body's, so lips, lids and lash lines stay sharp
//   hands   a strip of the skin texture to themselves: nails, knuckles, finger shade and palm folds painted in
//   form    the build's baked occlusion (_AO) becomes vertex colours; a dye replaces a garment's colour
// Every value has a default; a spec overrides them under "look" (see DEFAULT_LOOK).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, meshopt, prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { tailor } from './tailor.mjs';
import { dabsOf, evenCorners, sculptFace, shutLids } from './face_form.mjs';
import { layTeeth, noteLips } from './face_teeth.mjs';
import { eyeColour, facePainter, glossOf, lashes } from './face_paint.mjs';

const BODY_TEXTURE = 1024;
const FACE_WIDTH = 1024; // the head has a texture of its own: its UV island fills it, about 2.7 times as dense as on the body
const FACE_PAD = 5; // empty texels (of the 1024 layout) around every island in the head texture
const PART_TEXTURE = 512;
const TAILORED_TEXTURE = 1024; // a garment with its seams and folds painted in (tailor.mjs)
const HAIR_TEXTURE = 1024; // generated hair (pipeline/hair): its strand atlas
const MASKS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'face_masks.png');

const DEFAULT_LOOK = {
  skin: null, // '#rrggbb': the average skin colour; null keeps the source skin's own
  variation: 0.5, // how much of the source's broad colour variation stays (0 flat .. 1 as photographed)
  lips: '#b4605a',
  lip_strength: 0.62,
  blush: '#d96f5e',
  blush_strength: 0.2,
  shadow: '#6e4034', // the lid and socket around the eye
  shadow_strength: 0.22,
  liner: 0.8, // darkness of the lash line at the lid rim
  stubble: 0, // beard shadow on jaw and upper lip
  age_lines: 0, // smile folds, under-eye creases, forehead lines and crow's feet, drawn softly
  dark_circles: 0, // tired shadows under the eyes
  iris: '#4a2d1b',
  iris_scale: 1.2,
  catchlight: 1,
  brow: '#2a211e',
  brow_strength: 1,
  lash: '#0d0a09', // under the lamp the fringe catches light and looks a third lighter than the painted lid line
  lash_strength: 0.85,
  scalp: null, // defaults to the hair tint
  scalp_strength: 0.85,
  contact_shade: 0.5, // the baked shadow under hair and under the jaw (the stage throws none onto faces)
  contour: 0.3, // light and shade on the planes of the face: nose bridge, cheekbones, temples, chin
  cheek_shade: 1, // how much of the contour's shade under the cheekbone stays (a full young cheek wants little)
  crease: 0.5, // the fold of the upper lid
  crease_height: 3, // how far above the lashes it sits, in texels of the 1024 layout (about millimetres)
  lash_line: 1, // thickness of the upper lash line
  wing: 0, // a flick of liner past the outer corner
  lower_liner: 0.3, // how much of the liner the lower lid carries
  lip_line: 0.7, // the dark line where the lips meet
  lip_upper: 0, // texels (about 1.3 mm each): how much higher the upper lip's outline sits than the source's; the build shapes the lip to it (lip_form there)
  lip_gloss: 0.15, // a small highlight on the lower lip
  hands: 1, // nails, knuckles, finger shade and palm folds painted on the hands
  nails: null, // '#rrggbb' for varnish; null is the bare nail, a pinker shade of the skin
  occlusion: 0.8, // how dark the baked occlusion makes shut-in places (collars, cuffs, armpits, under hair)
  brow_paint: 0, // 0..1: brows drawn into the skin, hairs over a soft shape (brow_strength 0 then drops the brow mesh)
  brow_shape: null, // {gap, thick, start, end, arch, tilt, drop, taper, hairs}: see browPaint
  highlight: 0, // lights painted on: tip of the nose, cupid's bow, inner eye corners, brow bone, under the eyes
  blush_nose: 0, // 0..1: how much of the blush runs on across the bridge of the nose
  lip_gradient: 0, // 0..1: lips deepest where they meet, softer towards their outline
  iris_inner: null, // '#rrggbb': the colour round the pupil; null: a lighter, warmer shade of the iris
  iris_ring: 0.6, // darkness of the rim round the iris
  pupil: 0.36, // radius of the pupil, in iris radii
  form: 0, // 0..1: volume painted into the skin from the head's own shape: shade where it turns away from a light from the front and above (under the nose and the lower lip, in the sockets, beside the nose, down the sides of the face), a little light where it faces it, and faint colour zones. Not make-up: a look cannot change it
  lip_form: 0, // 0..1: the lips painted as forms: the upper lip in shade, a soft matte light on the lower one and on the bow, deepest where they meet. Not make-up either
  brow_steady: 0, // above 0: the blink keys are eased off above the lids, so that painted brows can sit close over the eyes without dipping in a blink (see steadyBrow)
  lid_crease: 0, // 0..1: the fold of the upper lid drawn as the face is seen from the front (use in place of crease)
  lid_crease_height: 0.11, // how far above the lid's edge the fold sits at its highest, in eye widths
  lash_strip: 0, // 0..1: lashes as a fringe of the head's own mesh and texture along each upper lid; the lash mesh is dropped
  lash_length: 0.007, // metres: the longest lashes of the fringe
  lash_flick: 0, // 0..1: the fringe's last quarter, at the outer corner, longer and swept outwards and up
  under_eye: 0, // 0..1: one small cool tint under the eye: a short night, not a tired face (use in place of dark_circles)
  nose: 0, // 0..1: the nose read from the front: more of the form's own shade under the tip and the wings and down the sides, a small light down the bridge and on the tip. Not contour make-up: it follows each nose's shape
  relief: 0, // 0..1: the hollow between brow, inner eye and bridge as a soft warm half-tone, the bridge's top lighter (the form itself is the build's: face.relief)
  warmth: 0, // 0..1: life in the skin without darkness: a faint warm tint on cheeks, nose and ears, a soft light on the cheekbone
  lining: 0.3, // how light the linings of mouth and nose are painted (1: as the skin). They are inside the head, but the lamp lights them like a cheek
  cheek_paint: null, // '#rrggbb': two strokes of paint on each cheek, drawn with two fingers (an outfit's joke, never make-up)
  hairline: 0, // 0..1: roots painted on the skin along the hair's edge, a few millimetres deep and a little ragged (no hard cut-out line)
  paint: null, // {..}: the face painted by face_paint.mjs, in place of contour, highlight, nose, relief, warmth and lip_form (leave those 0)
  sculpt: null, // strokes on the face's form (a list, or a file of them): see face_form.mjs
  hair_fill: 0, // texels (of 512): notches in the hair's cut-out narrower than twice this are closed (a ragged fringe made whole)
};

// Age lines as polylines in the face layout: [x, distance from the face's middle], with weight and width in texels.
const AGE_LINES = [
  { w: 0.75, r: 2.7, p: [[897, 15], [906, 21], [916, 27], [927, 32], [938, 35]] }, // smile fold
  { w: 0.6, r: 1.5, p: [[868, 21], [871, 30], [872, 39], [870, 48]] }, // under the eye
  { w: 0.3, r: 1.4, p: [[826, 0], [827, 20], [829, 38]] }, // forehead
  { w: 0.3, r: 1.4, p: [[834, 0], [835, 22], [837, 40]] },
  { w: 0.45, r: 1.2, p: [[856, 55], [852, 66]] }, // crow's feet
  { w: 0.45, r: 1.2, p: [[860, 56], [861, 68]] },
  { w: 0.45, r: 1.2, p: [[864, 55], [869, 65]] },
];

function ageLine(x, y) {
  let total = 0;
  for (const line of AGE_LINES) {
    let best = Infinity;
    for (let i = 0; i + 1 < line.p.length; i += 1) {
      const [ax, ay] = line.p[i];
      const [bx, by] = line.p[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      const d = (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2;
      if (d < best) best = d;
    }
    total = Math.max(total, line.w * Math.exp(-best / (2 * line.r * line.r)));
  }
  return total;
}

const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function nodeMesh(document, name) {
  return document.getRoot().listNodes().find((node) => node.getName() === name)?.getMesh() ?? null;
}

/** One 8-bit channel of an image as floats 0..1: the image scaled to `size`, cut to `win` (in those pixels), blurred. */
async function softChannel(input, channel, size, sigma, win = null) {
  let image = sharp(input).resize(size, size);
  if (win) image = image.extract(win);
  image = image.extractChannel(channel);
  if (sigma >= 0.3) image = image.blur(sigma);
  const raw = await image.raw().toBuffer();
  const out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw[i] / 255;
  return out;
}

/** The connected pieces of a primitive in UV space, with their bounds in texels of the 1024 layout. */
function uvIslands(primitive) {
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const index = primitive.getIndices().getArray();
  const count = uv.length / 2;
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const find = (a) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  for (let i = 0; i < index.length; i += 3) {
    const a = find(index[i]);
    parent[find(index[i + 1])] = a;
    parent[find(index[i + 2])] = a;
  }
  const islands = new Map();
  for (let i = 0; i < count; i += 1) {
    const root = find(i);
    let island = islands.get(root);
    if (!island) islands.set(root, (island = { verts: [], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }));
    island.verts.push(i);
    const x = uv[i * 2] * 1024;
    const y = uv[i * 2 + 1] * 1024;
    island.x0 = Math.min(island.x0, x);
    island.x1 = Math.max(island.x1, x);
    island.y0 = Math.min(island.y0, y);
    island.y1 = Math.max(island.y1, y);
  }
  const area = (i) => (i.x1 - i.x0) * (i.y1 - i.y0);
  return { islands: [...islands.values()].sort((a, b) => area(b) - area(a)), find };
}

/**
 * The slits in the face (the mouth and one eye) as their two rims, read from the head's open
 * edges so that paint follows the mesh exactly. Points are [x, side] in texels of the 1024 layout,
 * side being the distance from the face's middle line; both rims run from the low side to the high.
 */
function faceSlits(primitive) {
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const index = primitive.getIndices().getArray();
  const uses = new Map();
  for (let i = 0; i < index.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      const a = index[i + k];
      const b = index[i + ((k + 1) % 3)];
      const key = a < b ? a * 65536 + b : b * 65536 + a;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const next = new Map();
  const link = (a, b) => (next.get(a) ?? next.set(a, []).get(a)).push(b);
  for (const [key, n] of uses) {
    if (n !== 1) continue;
    const a = Math.floor(key / 65536);
    const b = key % 65536;
    const x = uv[a * 2] * 1024;
    if (x < 830 || x > 960 || Math.abs(uv[a * 2 + 1] * 1024 - MID) > 70) continue;
    link(a, b);
    link(b, a);
  }
  const seen = new Set();
  const slits = {};
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let at = start;
    let from = -1;
    while (at !== undefined && !seen.has(at)) {
      seen.add(at);
      loop.push([uv[at * 2] * 1024, uv[at * 2 + 1] * 1024 - MID, at]); // down the face, across it, and which vertex
      const to = next.get(at).find((n) => n !== from && !seen.has(n));
      from = at;
      at = to;
    }
    const meanX = loop.reduce((sum, p) => sum + p[0], 0) / loop.length;
    const meanSide = loop.reduce((sum, p) => sum + p[1], 0) / loop.length;
    if (meanX > 900) slits.mouth = splitSlit(loop);
    else if (meanSide > 0) slits.eye = splitSlit(loop);
    else slits.eyeOther = splitSlit(loop);
  }
  return slits.mouth && slits.eye ? slits : null;
}

function splitSlit(points) {
  let lo = 0;
  let hi = 0;
  points.forEach((p, i) => {
    if (p[1] < points[lo][1]) lo = i;
    if (p[1] > points[hi][1]) hi = i;
  });
  const walk = (from, to) => {
    const out = [];
    for (let i = from; ; i = (i + 1) % points.length) {
      out.push(points[i]);
      if (i === to) break;
    }
    return out;
  };
  const a = walk(lo, hi);
  const b = walk(hi, lo).reverse();
  const mean = (chain) => chain.reduce((sum, p) => sum + p[0], 0) / chain.length;
  const [upper, lower] = mean(a) < mean(b) ? [a, b] : [b, a];
  return { upper, lower, lo: points[lo], hi: points[hi] };
}

/** Distance from a point to a chain of points, and the nearest point's x. */
function toChain(chain, x, y, out) {
  let best = Infinity;
  let bx = 0;
  for (let i = 0; i + 1 < chain.length; i += 1) {
    const ax = chain[i][0];
    const ay = chain[i][1];
    const dx = chain[i + 1][0] - ax;
    const dy = chain[i + 1][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    const px = ax + dx * t;
    const d = (x - px) ** 2 + (y - ay - dy * t) ** 2;
    if (d < best) {
      best = d;
      bx = px;
    }
  }
  out.d = Math.sqrt(best);
  out.x = bx;
  return out;
}

const MID = 529.5; // the face's line of symmetry, in texels of the 1024 layout

/**
 * Roots along the hair's edge, as a paint mask over one window of the skin layout (see
 * paintSkinWindow for `k` and `win`). The build casts the hair's outline onto the forehead and
 * temples (`hairEdge` in the manifest: a mask and its window, in texels of the 1024 layout).
 * Here the outline becomes a band: full at the edge, gone a few millimetres below it, and
 * deeper in some strokes than in others, since hair does not begin along a ruled line. Well
 * inside the outline the band ends too: under a fringe that hangs free the forehead is skin.
 */
async function hairRoots(edge, k, win) {
  const [x0, y0, w, h] = edge.window;
  const { left, top, width, height } = win;
  const mw = Math.max(1, Math.round(w * k));
  const mh = Math.max(1, Math.round(h * k));
  const mask = await sharp(edge.file).resize(mw, mh, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  // red: behind hair; green: what the outline is worth there (see hair_cover in build_character.py)
  const cover = Buffer.alloc(width * height);
  const worth = Buffer.alloc(width * height);
  const ox = Math.round(x0 * k) - left;
  const oy = Math.round(y0 * k) - top;
  let any = false;
  for (let y = 0; y < height; y += 1) {
    // past the mask's own borders its last row and column go on: the borders are no outline
    const my = Math.max(0, Math.min(mh - 1, y - oy));
    for (let x = 0; x < width; x += 1) {
      const at = (my * mw + Math.max(0, Math.min(mw - 1, x - ox))) * mask.info.channels;
      cover[y * width + x] = mask.data[at];
      worth[y * width + x] = mask.data[at + 1];
      if (mask.data[at + 1] > 0) any = true;
    }
  }
  if (!any) return null;
  const blur = async (values, sigma) => {
    const out = await sharp(values, { raw: { width, height, channels: 1 } }).blur(Math.max(0.3, sigma)).raw().toBuffer({ resolveWithObject: true });
    return { data: out.data, step: out.info.channels }; // sharp may hand one channel back as three
  };
  const near = await blur(cover, 1.0 * k);
  const far = await blur(cover, 3.4 * k);
  const deep = await blur(cover, 5 * k);
  const worthNear = await blur(worth, 3.4 * k);
  const hash = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const ease = (t) => t * t * (3 - 2 * t);
  // strokes run down the forehead: fine across it, long along it
  const stroke = (across, along) => {
    const a = across / 1.4;
    const b = along / 9;
    const i = Math.floor(a);
    const j = Math.floor(b);
    const fa = ease(a - i);
    const lo = hash(i * 17 + j * 59) * (1 - fa) + hash((i + 1) * 17 + j * 59) * fa;
    const hi = hash(i * 17 + (j + 1) * 59) * (1 - fa) + hash((i + 1) * 17 + (j + 1) * 59) * fa;
    return lo + (hi - lo) * ease(b - j);
  };
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const v = (top + y + 0.5) / k;
    if (v < y0 || v > y0 + h) continue;
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const reach = far.data[i * far.step] / 255;
      if (reach < 0.01) continue;
      const u = (left + x + 0.5) / k;
      if (u < x0 || u > x0 + w) continue;
      const tight = near.data[i * near.step] / 255;
      const g = tight + (reach - tight) * stroke(v, u);
      // what the nearest hair is worth: the weights behind the outline, carried out past it
      const value = clamp01(worthNear.data[i * worthNear.step] / 255 / reach);
      // the outline goes on past the window (down the cheeks): the band fades out before the window ends
      const inside = smooth(x0 + w, x0 + w - 18, u) * smooth(y0, y0 + 8, v) * smooth(y0 + h, y0 + h - 8, v);
      out[i] = clamp01(g / 0.5) ** 1.15 * smooth(0.99, 0.66, deep.data[i * deep.step] / 255) * value * inside;
    }
  }
  return out;
}

/**
 * The scalp mask holds all skin with hair within a few centimetres of it, down to the natural hairline. Hair that stands up
 * from a raised hairline then has a smooth brown band in front of its roots. Here the mask ends at the hair's own line
 * (in place); from the temples on it stays as it is.
 */
function endScalpAtLine(scalp, line, k, { left, top, width, height }) {
  for (let y = 0; y < height; y += 1) {
    const side = Math.abs((top + y + 0.5) / k - MID);
    if (side > 80) continue;
    let n = 1;
    while (n < line.length - 1 && side > line[n][1]) n += 1;
    const at = line[n - 1][0] + ((line[n][0] - line[n - 1][0]) * (side - line[n - 1][1])) / Math.max(1e-6, line[n][1] - line[n - 1][1]);
    const all = smooth(62, 80, side);
    for (let x = 0; x < width; x += 1) scalp[y * width + x] *= Math.max(all, smooth(4, -6, (left + x + 0.5) / k - at));
  }
}

/**
 * The soft hairline of generated hair (pipeline/hair/hairgen.py), as a paint mask over one
 * window of the skin layout. The hair itself ends in a clean curve a few millimetres behind
 * the hairline; the build passes the hairline on (`hairEdge.line`: [down the face, out from
 * the middle] in texels of the 1024 layout, out growing along the list). Behind the line the
 * skin takes the hair's colour outright; in front of it fine hairs of unequal length fade
 * out over about a centimetre, longer and denser at the temples and round the sideburn. It is
 * drawn at the window's own density, so on the head's texture single hairs stay single hairs.
 */
function hairLineRoots(edge, k, win, thin = 0, reach = 13) {
  const [x0, y0, w, h] = edge.window;
  const { left, top, width, height } = win;
  if ((left + width) / k < x0 || left / k > x0 + w || (top + height) / k < y0 || top / k > y0 + h) return null;
  const line = edge.line;
  const lengths = [0];
  for (let n = 1; n < line.length; n += 1) lengths.push(lengths[n - 1] + Math.hypot(line[n][0] - line[n - 1][0], line[n][1] - line[n - 1][1]));
  const hash = (n) => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const noise = (t) => {
    const i = Math.floor(t);
    const g = t - i;
    return hash(i) + (hash(i + 1) - hash(i)) * g * g * (3 - 2 * g);
  };
  const out = new Float32Array(width * height);
  const lineAt = (side) => {
    for (let n = 1; n < line.length; n += 1) if (side <= line[n][1]) return line[n - 1][0] + ((line[n][0] - line[n - 1][0]) * (side - line[n - 1][1])) / Math.max(1e-6, line[n][1] - line[n - 1][1]);
    return line[line.length - 1][0];
  };
  const strokes = [];
  for (let i = 0; thin > 0 && i < 520; i += 1) {
    const v0 = y0 + h * hash(i + 1000);
    const u0 = lineAt(Math.abs(v0 - MID)) + 7 - 20 * hash(i + 2000) ** 0.8 - 3 * noise(v0 / 6.5 + 91);
    const out01 = Math.min(1, Math.abs(v0 - MID) / 60);
    const lean = 1.5 * (noise(v0 / 7 + 11) - 0.5) + 1.1 * (hash(i + 3000) - 0.5) - Math.sign(v0 - MID) * 0.35 * out01;
    const long = 4 + 8 * hash(i + 4000);
    const [du, dv] = [-long * Math.cos(lean), long * Math.sin(lean)];
    strokes.push({ u0, v0, du, dv, u1: u0 + du, l2: du * du + dv * dv, bow: 1.6 * (hash(i + 5000) - 0.5), k: 0.45 + 0.5 * hash(i + 6000) });
  }
  for (let y = 0; y < height; y += 1) {
    const v = (top + y + 0.5) / k;
    if (v < y0 || v > y0 + h) continue;
    const side = Math.abs(v - MID);
    // the hair's side of the line: further up the head than the hairline is at this distance from the middle
    let at = line[line.length - 1][0];
    for (let n = 1; n < line.length; n += 1) {
      if (side <= line[n][1]) {
        at = line[n - 1][0] + ((line[n][0] - line[n - 1][0]) * (side - line[n - 1][1])) / Math.max(1e-6, line[n][1] - line[n - 1][1]);
        break;
      }
    }
    const temple = smooth(45, 80, side); // 0 on the forehead, 1 from the temple on
    const fade = 8 + 3 * temple;
    const across = smooth(y0, y0 + 8, v) * smooth(y0 + h, y0 + h - 8, v);
    for (let x = 0; x < width; x += 1) {
      const u = (left + x + 0.5) / k;
      if (u < x0 || u > x0 + w) continue;
      let paint = 1;
      if (thin > 0 && u > at - 16) {
        // hair is thinner at its edge: a soft shade on the skin that runs out over the line, and single hairs in it, in tufts
        // that lean this way and that. No line of roots: a row of strokes side by side reads as a comb
        const deep = at - u + 5 * (noise(v / 6.5 + 91) - 0.5) + 2.4 * (noise(v / 2.6 + 33) - 0.5);
        const shadow = 0.62 * smooth(-9, 9, deep) ** 1.4 + 0.38 * smooth(4, 16, deep);
        let hair = 0;
        for (const s of strokes) {
          if (u < s.u1 - 1 || u > s.u0 + 1 || Math.abs(v - s.v0) > 9) continue;
          const t = clamp01(((u - s.u0) * s.du + (v - s.v0) * s.dv) / s.l2);
          const bow = s.bow * t * (1 - t);
          const d = Math.abs((u - s.u0) * s.dv - (v - s.v0) * s.du) / Math.sqrt(s.l2);
          const far = Math.hypot(u - s.u0 - s.du * t, v - s.v0 - s.dv * t - bow);
          hair = Math.max(hair, (1 - smooth(0.16, 0.55, Math.min(far, d + 9 * (t <= 0 || t >= 1)))) * s.k * (1 - 0.55 * (1 - t)));
        }
        out[y * width + x] = Math.max(1 - thin + thin * shadow, hair * smooth(-reach, -0.4 * reach, deep)) * (u > at + 13 ? 0 : 1) * smooth(at + 13, at + 5, u) * across * smooth(x0 + w, x0 + w - 18, u);
        continue;
      }
      if (thin > 0 && u > at) continue;
      if (u > at) {
        let best = Infinity;
        let along = 0;
        for (let n = 1; n < line.length; n += 1) {
          const ax = line[n - 1][0];
          const ay = line[n - 1][1];
          const bx = line[n][0] - ax;
          const by = line[n][1] - ay;
          const t = clamp01(((u - ax) * bx + (side - ay) * by) / (bx * bx + by * by));
          const d = Math.hypot(u - ax - bx * t, side - ay - by * t);
          if (d < best) {
            best = d;
            along = lengths[n - 1] + (lengths[n] - lengths[n - 1]) * t;
          }
        }
        if (best > fade * 1.5) continue;
        // fine hairs: each about a texel and a half wide, most short, a few long
        const hair = 0.6 * noise(along / 0.75) + 0.4 * noise(along / 2.3 + 40);
        const reach = fade * (0.3 + 0.15 * temple + (1 - 0.15 * temple) * hair ** 1.6);
        paint = Math.max(0, 1 - best / reach) ** 1.3 * (0.86 + 0.14 * temple);
      }
      // the line goes on past the window (down the cheeks): the paint fades out before the window ends
      out[y * width + x] = paint * across * smooth(x0 + w, x0 + w - 18, u);
    }
  }
  return out;
}

/**
 * Skin: the photographed texture gives only the broad colour (pores, creases, veins and
 * blotches go), and the features a face is read by are painted back in cleanly.
 * The layout is the MakeHuman one, shared by every skin: the face island has the
 * forehead towards -x and the chin towards +x, mirrored about y = MID.
 *
 * Paints one window of the layout: `S` is the whole layout's size in pixels and `win` the
 * window in those pixels, so the same paint serves the body's texture and the denser face.
 * `crisp` scales the softness of the lip and lash edges (1 for the body's texture).
 */
/** A small repeatable random source: the same face is painted the same way every time. */
function randomSource(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The face as seen from the front, for every place in a box of the skin layout: how far from
 * the middle of the face it is and how high, in metres. The layout is not to scale (the lids
 * are folded small, the forehead is stretched), so whatever must have a true shape on the
 * face (a brow) is drawn through this map.
 */
function frontMap(primitive, box, res, travel = null) {
  const position = primitive.getAttribute('POSITION').getArray();
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const index = primitive.getIndices().getArray();
  const W = Math.ceil((box.u1 - box.u0) * res);
  const H = Math.ceil((box.s1 - box.s0) * res);
  const across = new Float32Array(W * H).fill(NaN);
  const up = new Float32Array(W * H).fill(NaN);
  const moves = new Float32Array(W * H); // metres travelled when the eyes shut
  const depth = new Float32Array(W * H).fill(NaN); // metres towards the viewer
  const normals = primitive.getAttribute('NORMAL')?.getArray() ?? null;
  const normal = normals ? new Float32Array(W * H * 3) : null;
  for (let i = 0; i < index.length; i += 3) {
    const v = [index[i], index[i + 1], index[i + 2]];
    const gx = v.map((n) => (uv[n * 2] * 1024 - box.u0) * res - 0.5);
    const gy = v.map((n) => (uv[n * 2 + 1] * 1024 - MID - box.s0) * res - 0.5);
    const x0 = Math.max(0, Math.floor(Math.min(...gx)));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(...gx)));
    const y0 = Math.max(0, Math.floor(Math.min(...gy)));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(...gy)));
    if (x0 > x1 || y0 > y1) continue;
    const area = (gx[1] - gx[0]) * (gy[2] - gy[0]) - (gx[2] - gx[0]) * (gy[1] - gy[0]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const w1 = ((x - gx[0]) * (gy[2] - gy[0]) - (gx[2] - gx[0]) * (y - gy[0])) / area;
        const w2 = ((gx[1] - gx[0]) * (y - gy[0]) - (x - gx[0]) * (gy[1] - gy[0])) / area;
        const w0 = 1 - w1 - w2;
        if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
        across[y * W + x] = Math.abs(position[v[0] * 3] * w0 + position[v[1] * 3] * w1 + position[v[2] * 3] * w2);
        up[y * W + x] = position[v[0] * 3 + 1] * w0 + position[v[1] * 3 + 1] * w1 + position[v[2] * 3 + 1] * w2;
        if (travel) moves[y * W + x] = travel[v[0]] * w0 + travel[v[1]] * w1 + travel[v[2]] * w2;
        depth[y * W + x] = position[v[0] * 3 + 2] * w0 + position[v[1] * 3 + 2] * w1 + position[v[2] * 3 + 2] * w2;
        if (normal) for (let c = 0; c < 3; c += 1) normal[(y * W + x) * 3 + c] = normals[v[0] * 3 + c] * w0 + normals[v[1] * 3 + c] * w1 + normals[v[2] * 3 + c] * w2;
      }
    }
  }
  // Skin folds over itself (the upper lid tucks under the brow): of everything that lies at one
  // place of the front view, only the frontmost millimetre shows.
  const CELL = 0.0005;
  const cell = (i) => Math.round(across[i] / CELL) * 8192 + Math.round(up[i] / CELL);
  const frontmost = new Map();
  for (let i = 0; i < W * H; i += 1) {
    if (Number.isNaN(across[i])) continue;
    const key = cell(i);
    if (!(frontmost.get(key) >= depth[i])) frontmost.set(key, depth[i]);
  }
  const shows = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i += 1) if (!Number.isNaN(across[i]) && depth[i] > frontmost.get(cell(i)) - 0.0012) shows[i] = 1;
  return { across, up, moves, depth, normal, shows, W, H, res, box };
}

const LID_TRAVEL = 0.002; // metres: skin that moves more than this in a blink belongs to the lid
const BROW_TRAVEL = 0.0045; // a brow may sit on skin that a blink drags this far: its lower hairs dip for a moment, as a real brow's do

/** How far each vertex of the head travels when both eyes shut: the larger of the two blink shape keys. */
function blinkTravel(mesh) {
  const names = mesh.getExtras()?.targetNames ?? [];
  const primitive = mesh.listPrimitives()[0];
  const count = primitive.getAttribute('POSITION').getCount();
  const travel = new Float32Array(count);
  for (const name of ['eyeBlinkLeft', 'eyeBlinkRight']) {
    const delta = primitive.listTargets()[names.indexOf(name)]?.getAttribute('POSITION')?.getArray();
    if (!delta) continue;
    for (let i = 0; i < count; i += 1) travel[i] = Math.max(travel[i], Math.hypot(delta[i * 3], delta[i * 3 + 1], delta[i * 3 + 2]));
  }
  return travel;
}

/**
 * A blink that leaves the brow alone. The stock blink drags the skin under the brow down with
 * the lid: on a face with large eyes, skin 8 mm above the lid still travels 4 to 5 mm, so a
 * brow painted there would dip with every blink, and the brows had to sit far above the eyes.
 * Here the blink keys are eased off with height above the open lid's edge (as the face is
 * seen from the front): all of the travel up to `full` metres above it, `rest` of it from
 * `eased` metres up. The lid still shuts; the skin between stretches for the length of a blink.
 */
function steadyBrow(mesh, head, slits, full = 0.003, eased = 0.0065, rest = 0.25) {
  const names = mesh.getExtras()?.targetNames ?? [];
  const position = head.getAttribute('POSITION').getArray();
  const count = position.length / 3;
  const factor = new Float32Array(count).fill(1);
  for (const eye of [slits.eye, slits.eyeOther]) {
    if (!eye) continue;
    const sign = Math.sign(position[eye.hi[2] * 3]);
    const rim = eye.upper.map((p) => [Math.abs(position[p[2] * 3]), position[p[2] * 3 + 1]]).sort((a, b) => a[0] - b[0]);
    const lidY = (x) => {
      if (x <= rim[0][0]) return rim[0][1];
      for (let i = 1; i < rim.length; i += 1) {
        if (x <= rim[i][0]) return rim[i - 1][1] + ((rim[i][1] - rim[i - 1][1]) * (x - rim[i - 1][0])) / (rim[i][0] - rim[i - 1][0] || 1);
      }
      return rim[rim.length - 1][1];
    };
    const width = rim[rim.length - 1][0] - rim[0][0];
    for (let v = 0; v < count; v += 1) {
      if (position[v * 3] * sign <= 0) continue;
      const x = Math.abs(position[v * 3]);
      if (x < rim[0][0] - 0.6 * width || x > rim[rim.length - 1][0] + 0.6 * width) continue;
      const above = position[v * 3 + 1] - lidY(x);
      if (above > full) factor[v] = 1 - (1 - rest) * smooth(full, eased, above);
    }
  }
  let eased_n = 0;
  for (const name of ['eyeBlinkLeft', 'eyeBlinkRight']) {
    const delta = head.listTargets()[names.indexOf(name)]?.getAttribute('POSITION');
    if (!delta) continue;
    const d = delta.getArray();
    for (let v = 0; v < count; v += 1) {
      if (factor[v] === 1 || (d[v * 3] === 0 && d[v * 3 + 1] === 0 && d[v * 3 + 2] === 0)) continue;
      for (let c = 0; c < 3; c += 1) d[v * 3 + c] *= factor[v];
      eased_n += 1;
    }
    delta.setArray(d);
  }
  console.log(`blink: eased off above the lids on ${eased_n} vertex moves (all of it up to ${(full * 1000).toFixed(1)} mm above the lid's edge, ${rest} of it from ${(eased * 1000).toFixed(1)} mm)`);
}

/**
 * Brows drawn into the skin: hairs over a soft shape, set out from the eye's own corners and
 * lid, as the face is seen from the front. Sizes are in eye widths, so a brow keeps its
 * proportion on any face.
 *
 *   gap    from the top of the open upper lid to the brow's lower edge
 *   thick  thickness of the brow's body
 *   start  where it begins, from the inner corner (negative: nearer the nose)
 *   end    where it ends, past the outer corner
 *   tilt   how much higher the peak is than the head (a straight rise)
 *   arch   0 a straight brow .. 1 a bowed one
 *   drop   how far the tail falls from the peak
 *   taper  thickness of the tail's end, as a share of the body
 *   fade   how much lighter the brow is towards both ends (0 one even tone)
 *   soft   0 the hairs show one by one .. 1 a powdered brow: finer hairs that stay inside a fuller soft shape, a head that thins out
 */
function browPaint(head, eye, shape, made = null, travel = null) {
  const o = { gap: 0.2, thick: 0.15, start: -0.14, end: 0.24, arch: 0.3, tilt: 0.05, drop: 0.1, taper: 0.3, fade: 0, soft: 0, hairs: 200, ...(shape ?? {}) };
  const position = head.getAttribute('POSITION').getArray();
  const where = (p) => [Math.abs(position[p[2] * 3]), position[p[2] * 3 + 1]];
  const inner = where(eye.lo);
  const outer = where(eye.hi);
  const lidTop = Math.max(...eye.upper.map((p) => where(p)[1]));
  const E = outer[0] - inner[0]; // the eye's width, metres
  const PEAK = 0.64;
  const x0 = inner[0] + o.start * E;
  const x1 = outer[0] + o.end * E;
  const RES = 8;
  const box = { u0: 812, u1: 868, s0: 0, s1: 84 };
  const map = made ?? frontMap(head, box, RES, travel);
  const { W, H } = map;
  // The skin of the upper lid lies folded under the brow ridge while the eye is open, and comes
  // down with the lid. A brow belongs on the ridge: no lower than the highest skin that travels.
  let fold = -Infinity;
  for (let i = 0; i < W * H; i += 1) {
    if (map.shows[i] && map.moves[i] > BROW_TRAVEL && map.across[i] > inner[0] && map.across[i] < outer[0] && map.up[i] > fold) fold = map.up[i];
  }
  const lowest = Math.max(lidTop + o.gap * E, fold);
  const base = lowest + (o.thick / 2) * E;
  const spine = (t) => {
    const rise = Math.min(Math.max(t, 0) / PEAK, 1);
    const fall = Math.max(0, t - PEAK) / (1 - PEAK);
    return base + E * (o.tilt * rise + o.arch * 0.12 * Math.sin((Math.PI / 2) * rise) - o.drop * fall ** 1.6);
  };
  const thick = (t) => o.thick * E * (0.8 - 0.3 * o.soft + (0.2 + 0.3 * o.soft) * smooth(0, 0.2 + 0.14 * o.soft, t)) * (1 - (1 - o.taper) * smooth(PEAK - 0.18, 1, t));
  const random = randomSource(7);
  const hairs = [];
  for (let n = 0; n < o.hairs; n += 1) {
    const t = random();
    const across = random() - 0.5; // positive: the brow's upper edge
    const lean = Math.atan2(spine(t + 0.02) - spine(t), 0.02 * (x1 - x0)); // the spine's own slope
    // at the head hairs stand up; along the body the lower ones sweep up and out, the upper ones down and out
    const stand = smooth(0.3, 0, t);
    const angle = (lean - across * 0.8) * (1 - stand) + 1.2 * stand + (random() - 0.5) * 0.3;
    const length = (0.11 + 0.08 * random()) * E * (1 - 0.35 * smooth(0.6, 1, t)) * (1 - 0.35 * o.soft);
    const ax = x0 + t * (x1 - x0);
    const ay = spine(t) + across * thick(t) * 0.85;
    const bx = ax + length * Math.cos(angle);
    const by = ay + length * Math.sin(angle);
    hairs.push({ ax, ay, dx: bx - ax, dy: by - ay, l2: length * length, strength: 0.55 + 0.45 * random(), lo: [Math.min(ax, bx), Math.min(ay, by)], hi: [Math.max(ax, bx), Math.max(ay, by)] });
  }
  const out = new Float32Array(W * H);
  const root = 0.013 * E * (1 - 0.4 * o.soft);
  for (let i = 0; i < W * H; i += 1) {
    const x = map.across[i];
    const z = map.up[i];
    if (Number.isNaN(x)) continue;
    const t = (x - x0) / (x1 - x0);
    if (t < -0.2 || t > 1.2) continue;
    const half = thick(clamp01(t)) / 2;
    const d = Math.abs(z - spine(t));
    if (d > half * 2 + 0.3 * E) continue;
    const body = (1 - smooth(half * 0.5, half * 1.15, d)) * smooth(-0.04, 0.05, t) * smooth(1.03, 0.93, t) * (0.55 + 0.45 * smooth(0, 0.24, t)); // the head of a brow is thinner sown
    const wide = (1 - smooth(half * 0.9, half * (1.7 - (z < spine(t) ? 0.72 : 0.35) * o.soft) + 0.015 * E * (1 - o.soft), d)) * smooth(-0.1, 0.02, t) * smooth(1.08, 0.97, t);
    let hair = 0;
    for (const h of hairs) {
      if (x < h.lo[0] - root || x > h.hi[0] + root || z < h.lo[1] - root || z > h.hi[1] + root) continue;
      const q = clamp01(((x - h.ax) * h.dx + (z - h.ay) * h.dy) / h.l2);
      const w = root * (1 - 0.6 * q); // a hair thins to its tip
      const v = h.strength * (1 - smooth(w * 0.6, w * 1.4, Math.hypot(x - h.ax - h.dx * q, z - h.ay - h.dy * q))) * (1 - 0.5 * q);
      if (v > hair) hair = v;
    }
    const fill = o.soft > 0 ? (1 - smooth(half * (0.5 - 0.35 * o.soft), half * (1.15 + 0.1 * o.soft), d)) * smooth(-0.1, 0.42, t) * smooth(1.05, 0.9, t) * (0.62 + 0.2 * o.soft) : body * 0.62;
    // nothing on skin that comes down with the lid: it would smear over a shut eye
    // and nothing on a layer that is folded away behind the one that shows
    out[i] = clamp01(fill + hair * (0.25 * (1 - o.soft) + (0.75 + 0.25 * o.soft) * wide) * (1 - 0.6 * o.soft * smooth(0.34, -0.05, t)) * (1 - fill * 0.55)) * smooth(BROW_TRAVEL * 1.5, BROW_TRAVEL, map.moves[i]) * map.shows[i] * (1 - o.fade * Math.max(smooth(0.34, 0, t), 0.85 * smooth(0.58, 1, t)));
  }
  const at = (u, side) => {
    const fx = (u - box.u0) * RES - 0.5;
    const fy = (side - box.s0) * RES - 0.5;
    const x = Math.floor(fx);
    const y = Math.floor(fy);
    if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return 0;
    const tx = fx - x;
    const ty = fy - y;
    const i = y * W + x;
    return (out[i] * (1 - tx) + out[i + 1] * tx) * (1 - ty) + (out[i + W] * (1 - tx) + out[i + W + 1] * tx) * ty;
  };
  // where the brow's lower edge meets the layout, for the light under it
  let under = null;
  for (let i = 0; i < W * H; i += 1) {
    if (Number.isNaN(map.across[i])) continue;
    const t = (map.across[i] - x0) / (x1 - x0);
    const want = spine(0.7) - thick(0.7) / 2 - 0.045 * E;
    const miss = Math.abs(t - 0.7) * E + Math.abs(map.up[i] - want);
    if (!under || miss < under.miss) under = { miss, u: box.u0 + ((i % W) + 0.5) / RES, side: box.s0 + (Math.floor(i / W) + 0.5) / RES };
  }
  console.log(`brows: eye ${(E * 1000).toFixed(1)} mm wide; brow ${((x1 - x0) * 1000).toFixed(0)} mm long, ${(o.thick * E * 1000).toFixed(1)} mm thick, lower edge ${((lowest - lidTop) * 1000).toFixed(1)} mm above the open lid (asked ${(o.gap * E * 1000).toFixed(1)}; the lid's fold ends ${((fold - lidTop) * 1000).toFixed(1)} mm above it)`);
  // where the brow lies in the layout: the eye's island must hold all of it
  const extent = { u0: Infinity, u1: -Infinity, s0: Infinity, s1: -Infinity };
  for (let i = 0; i < W * H; i += 1) {
    if (out[i] < 0.02) continue;
    const u = box.u0 + ((i % W) + 0.5) / RES;
    const side = box.s0 + (Math.floor(i / W) + 0.5) / RES;
    extent.u0 = Math.min(extent.u0, u);
    extent.u1 = Math.max(extent.u1, u);
    extent.s0 = Math.min(extent.s0, side);
    extent.s1 = Math.max(extent.s1, side);
  }
  return { at, u0: box.u0, u1: box.u1, s0: box.s0, s1: box.s1, under, map, extent };
}

/** A value kept per sample of a front map, read at any place of the layout. */
function sampler(map, values, edges = false) {
  const { W, H, res, box } = map;
  return (u, side) => {
    let fx = (u - box.u0) * res - 0.5;
    let fy = (side - box.s0) * res - 0.5;
    if (edges) {
      // past the map's border its last value goes on (the face's middle line is such a border)
      fx = Math.max(0, Math.min(W - 1.001, fx));
      fy = Math.max(0, Math.min(H - 1.001, fy));
    }
    const x = Math.floor(fx);
    const y = Math.floor(fy);
    if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return 0;
    const tx = fx - x;
    const ty = fy - y;
    const i = y * W + x;
    return (values[i] * (1 - tx) + values[i + 1] * tx) * (1 - ty) + (values[i + W] * (1 - tx) + values[i + W + 1] * tx) * ty;
  };
}

/**
 * The fold of the upper lid, drawn as the face is seen from the front: a fine dark line that
 * follows the lid's edge at a distance, highest over the middle of the eye, a soft shade above
 * it and a little light on the lid below. Drawn by place in the front view, so it lands on
 * whichever layer of the folded lid shows there.
 */
function lidPaint(head, eye, map, height) {
  const position = head.getAttribute('POSITION').getArray();
  const where = (p) => [Math.abs(position[p[2] * 3]), position[p[2] * 3 + 1]];
  const rim = eye.upper.map(where).sort((a, b) => a[0] - b[0]);
  const inner = where(eye.lo);
  const outer = where(eye.hi);
  const E = outer[0] - inner[0];
  const lidY = (x) => {
    if (x <= rim[0][0]) return rim[0][1];
    for (let i = 1; i < rim.length; i += 1) {
      if (x <= rim[i][0]) return rim[i - 1][1] + ((rim[i][1] - rim[i - 1][1]) * (x - rim[i - 1][0])) / (rim[i][0] - rim[i - 1][0] || 1);
    }
    return rim[rim.length - 1][1];
  };
  const { W, H } = map;
  const dark = new Float32Array(W * H);
  const lit = new Float32Array(W * H);
  const fine = 0.011 * E;
  for (let i = 0; i < W * H; i += 1) {
    const x = map.across[i];
    if (Number.isNaN(x)) continue;
    const t = (x - inner[0]) / E;
    if (t < -0.2 || t > 1.3) continue;
    const edge = lidY(x);
    const d = map.up[i] - edge;
    if (d < -0.02 * E) continue; // the eye itself and the lower lid
    const arch = Math.sin(Math.PI * clamp01(0.1 + 0.8 * t)) ** 0.7;
    const fold = height * E * (0.2 + 0.8 * arch);
    const ends = smooth(-0.12, 0.1, t) * smooth(1.25, 1.0, t);
    const off = d - fold;
    const line = Math.exp(-(off * off) / (2 * fine * fine));
    const above = off > 0 ? Math.exp(-off / (0.1 * E)) : 0;
    dark[i] = clamp01(line + 0.3 * above) * ends * (0.75 + 0.25 * smooth(0.2, 0.9, t));
    lit[i] = smooth(0.0, fine, d) * smooth(-fine, -3 * fine, off) * ends;
  }
  return { dark: sampler(map, dark), lit: sampler(map, lit) };
}

/**
 * Volume for the skin paint, read off the head itself: per place of the layout, how much the
 * surface turns away from a soft light from the front and above (`shade`, 0..1) and how
 * squarely it faces it (`light`, 0..1). A game lamp and a wrapped skin shader leave a face
 * flat in a dim room; painted in, the nose, the lips, the sockets and the turn of the cheeks
 * keep their form in any light.
 */
function formPaint(head) {
  const map = frontMap(head, { u0: 730, u1: 1012, s0: 0, s1: 200 }, 1.5);
  if (!map.normal) return null;
  const { W, H } = map;
  let shade = new Float32Array(W * H);
  let light = new Float32Array(W * H);
  let ear = new Float32Array(W * H); // the ears, found as what stands furthest out to the side at eye to nose height
  let widest = 0;
  for (let i = 0; i < W * H; i += 1) if (!Number.isNaN(map.across[i])) widest = Math.max(widest, Math.abs(map.across[i]));
  for (let i = 0; i < W * H; i += 1) {
    if (Number.isNaN(map.across[i])) continue;
    const nx = map.normal[i * 3];
    const ny = map.normal[i * 3 + 1];
    const nz = map.normal[i * 3 + 2];
    const n = Math.hypot(nx, ny, nz) || 1;
    const key = (0.5 * ny + 0.866 * nz) / n;
    // what faces down is in shade (under the nose, the lower lip, the brow, the chin); what only turns
    // sideways takes a little, and more beside the nose than on the cheek, where a hard edge would read as gaunt
    const u = map.box.u0 + ((i % W) + 0.5) / map.res;
    const side = map.box.s0 + (Math.floor(i / W) + 0.5) / map.res;
    const nose = smooth(848, 858, u) * smooth(908, 900, u) * smooth(16, 7, side);
    const down = smooth(0.1, -0.65, ny / n);
    const turned = smooth(0.6, 0.0, nz / n) * (0.1 + 0.6 * nose);
    shade[i] = Math.max(down, turned);
    light[i] = smooth(0.9, 0.995, key);
    if (u > 835 && u < 902 && side > 95) ear[i] = smooth(0.8 * widest, 0.93 * widest, Math.abs(map.across[i]));
  }
  const soften = (values) => {
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        let sum = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
            sum += values[yy * W + xx];
            n += 1;
          }
        }
        out[y * W + x] = sum / n;
      }
    }
    return out;
  };
  for (let pass = 0; pass < 4; pass += 1) {
    shade = soften(shade);
    light = soften(light);
    ear = soften(ear);
  }
  return { shade: sampler(map, shade, true), light: sampler(map, light, true), ear: sampler(map, ear, true) };
}

const EYE_DENSITY = 3; // the eyes and brows are painted this many times denser than the rest of the face
const EYE_PAD = 8; // pixels of painted skin round each of their islands

/** Appends copies of the given vertices to every attribute of a primitive, shape keys included; returns the first copy's index. */
function copyVertices(primitive, sources) {
  const first = primitive.getAttribute('POSITION').getCount();
  const done = new Set();
  const grow = (accessor) => {
    if (!accessor || done.has(accessor)) return;
    done.add(accessor);
    const size = accessor.getElementSize();
    const old = accessor.getArray();
    const next = new old.constructor((first + sources.length) * size);
    next.set(old);
    sources.forEach((v, j) => {
      for (let c = 0; c < size; c += 1) next[(first + j) * size + c] = old[v * size + c];
    });
    accessor.setArray(next);
  };
  for (const semantic of primitive.listSemantics()) grow(primitive.getAttribute(semantic));
  for (const target of primitive.listTargets()) for (const semantic of target.listSemantics()) grow(target.getAttribute(semantic));
  return first;
}

/**
 * The eyes and brows get islands of their own in the head texture, EYE_DENSITY times as dense:
 * a lash line or a brow hair is a third of a millimetre wide, and the lids are folded small in
 * the layout, so at the face's own density they come out as soft smears. The triangles round
 * each eye are cut out of the face's island (their border vertices are doubled) and laid in a
 * strip under the face. `layout` holds the head's UVs as they were in the 1024 layout; `width`
 * and `height` are the face texture's size before the strip. Returns the strip's height and,
 * per island, where it sits and which window of the layout it shows.
 */
function eyeIslands(head, layout, eye, extent, width, height, density) {
  const lidTop = Math.min(...eye.upper.map((p) => p[0]));
  const lidBottom = Math.max(...eye.lower.map((p) => p[0]));
  const box = {
    u0: Math.min(lidTop - 8, Number.isFinite(extent.u0) ? extent.u0 - 2.5 : Infinity),
    u1: lidBottom + 9,
    s0: Math.min(eye.lo[1] - 7, Number.isFinite(extent.s0) ? extent.s0 - 2.5 : Infinity),
    s1: Math.max(eye.hi[1] + 9, Number.isFinite(extent.s1) ? extent.s1 + 2.5 : -Infinity),
  };
  // pixels per texel of the layout; a whole number of pixels for the whole layout, as the painter counts
  const size = Math.floor(1024 * Math.min(EYE_DENSITY * density, (width / 2 - 2 * EYE_PAD - 2) / (box.u1 - box.u0)));
  const k = size / 1024;
  // the window starts on a whole pixel of a canvas that shows the whole layout at this density
  const left = Math.floor(box.u0 * k);
  const w = Math.ceil(box.u1 * k) - left + 2 * EYE_PAD;
  const index = head.getIndices().getArray();
  const islands = [];
  for (const sign of [1, -1]) {
    const lo = sign > 0 ? box.s0 : -box.s1; // signed, across the face
    const hi = sign > 0 ? box.s1 : -box.s0;
    const top = Math.floor((MID + lo) * k);
    islands.push({ sign, lo, hi, left: left - EYE_PAD, top: top - EYE_PAD, w, h: Math.ceil((MID + hi) * k) - top + 2 * EYE_PAD, x: islands.length * w, k, size, triangles: [] });
  }
  const strip = Math.max(...islands.map((island) => island.h));
  for (let i = 0; i < index.length; i += 3) {
    for (const island of islands) {
      let inside = true;
      for (let n = 0; n < 3 && inside; n += 1) {
        const u = layout[index[i + n] * 2] * 1024;
        const side = layout[index[i + n] * 2 + 1] * 1024 - MID;
        inside = u > box.u0 && u < box.u1 && side > island.lo && side < island.hi;
      }
      if (inside) island.triangles.push(i);
    }
  }
  // a vertex on an island's border is also used outside it: there it keeps its place, and the island gets a copy
  const owner = new Int8Array(layout.length / 2).fill(-1);
  const outside = new Uint8Array(layout.length / 2);
  const taken = new Uint8Array(index.length / 3);
  islands.forEach((island, n) => {
    for (const i of island.triangles) {
      taken[i / 3] = 1;
      for (let c = 0; c < 3; c += 1) owner[index[i + c]] = n;
    }
  });
  for (let i = 0; i < index.length; i += 3) if (!taken[i / 3]) for (let c = 0; c < 3; c += 1) outside[index[i + c]] = 1;
  const doubled = [];
  for (let v = 0; v < owner.length; v += 1) if (owner[v] >= 0 && outside[v]) doubled.push(v);
  const first = copyVertices(head, doubled);
  const copyOf = new Map(doubled.map((v, j) => [v, first + j]));
  for (const island of islands) for (const i of island.triangles) for (let c = 0; c < 3; c += 1) if (copyOf.has(index[i + c])) index[i + c] = copyOf.get(index[i + c]);
  head.getIndices().setArray(index);
  const uvAttr = head.getAttribute('TEXCOORD_0');
  const uv = uvAttr.getArray();
  const total = height + strip;
  for (let v = 0; v < uv.length / 2; v += 1) uv[v * 2 + 1] *= height / total;
  const place = (v, from, island) => {
    uv[v * 2] = (island.x + layout[from * 2] * 1024 * island.k - island.left) / width;
    uv[v * 2 + 1] = (height + (layout[from * 2 + 1] * 1024) * island.k - island.top) / total;
  };
  for (let v = 0; v < owner.length; v += 1) if (owner[v] >= 0 && !outside[v]) place(v, v, islands[owner[v]]);
  doubled.forEach((v, j) => place(first + j, v, islands[owner[v]]));
  uvAttr.setArray(uv);
  console.log(`eye islands: ${islands.map((island) => `${island.w}x${island.h}`).join(' and ')} px at ${(k / density).toFixed(2)}x the face's density; ${islands.reduce((n, island) => n + island.triangles.length, 0)} triangles moved, ${doubled.length} border vertices doubled; strip ${strip} px`);
  return { islands, strip };
}

const LASH_TILE = { w: 320, h: 112, pad: 6 }; // pixels of the head texture; the fringe of both lids shares it
// the lid's front edge, from the slit: weights of "forward" and "down", and how many edges away to look
const LASH_EDGE = (process.env.LASH_EDGE ?? '0.87,0.5,4').split(',').map(Number);
const LASH_FROM = 0; // where along the lashed part of the lid the fringe begins

/**
 * Lashes as part of the head: a narrow fringe of triangles along the edge of each upper lid,
 * mapped to one tile of the head's own texture, where the lashes are painted with alpha. No
 * mesh and no draw call of its own. The fringe's vertices are copies of the lid's edge, so
 * they carry its bone weights and shape keys and come down with the lid in a blink. Both sides
 * of the fringe show (under a single-sided material it gets two faces back to back).
 * `tile` is where the tile lies in the texture: {x, y, width, height} in pixels of a texture
 * `width` x `total`.
 */
// How steeply the fringe leaves the lid: up, against 0.9 forward. Nearly flat: the skin of the lid folds out over its
// own edge, and of a steeper fringe (0.42, 0.7 tried) only the tips come out above the fold, a row of loose ticks.
// Flat, it is seen edge-on from the front (a dark lash line with a broken upper edge) and as lashes from the side.
const LASH_RISE = Number(process.env.LASH_RISE ?? 0.2);
function lashFringe(head, slits, length, tile, width, total, blinkY, flick = 0, single = null) {
  const rise = single?.rise ?? LASH_RISE;
  const position = head.getAttribute('POSITION');
  let added = 0;
  const triangles = [];
  // The slit's own edge lies inside the eye, at the back of the lid's rim. The lashes grow
  // from the rim's front edge: of the skin a few edges away from each vertex of the slit, at
  // the same place across the face and coming down with the upper lid in a blink, the
  // point furthest forward and down.
  const old = head.getIndices().getArray();
  const next = new Map();
  const link = (a, b) => (next.get(a) ?? next.set(a, new Set()).get(a)).add(b);
  for (let i = 0; i < old.length; i += 3) {
    for (let c = 0; c < 3; c += 1) {
      link(old[i + c], old[i + ((c + 1) % 3)]);
      link(old[i + ((c + 1) % 3)], old[i + c]);
    }
  }
  const frontEdge = (v, p) => {
    let best = v;
    let score = -Infinity;
    const seen = new Set([v]);
    let ring = [v];
    for (let k = 0; k <= LASH_EDGE[2] && ring.length; k += 1) {
      const beyond = [];
      for (const c of ring) {
        const d = Math.hypot(p[c * 3] - p[v * 3], p[c * 3 + 1] - p[v * 3 + 1], p[c * 3 + 2] - p[v * 3 + 2]);
        if (d > 0.008) continue;
        // with the upper lid in a blink, and at the slit's own height: not up on the fold over the lid, not down on the lower lid
        const rise = p[c * 3 + 1] - p[v * 3 + 1];
        const withLid = c === v || ((!blinkY || blinkY[c] <= 0.5 * Math.min(blinkY[v], 0)) && rise < 0.0003 && rise > -0.0015);
        const here = LASH_EDGE[0] * p[c * 3 + 2] - LASH_EDGE[1] * p[c * 3 + 1] - 0.6 * Math.abs(p[c * 3] - p[v * 3]);
        if (withLid && here > score) {
          score = here;
          best = c;
        }
        for (const n of next.get(c) ?? []) {
          if (seen.has(n)) continue;
          seen.add(n);
          beyond.push(n);
        }
      }
      ring = beyond;
    }
    return best;
  };
  for (const eye of [slits.eye, slits.eyeOther]) {
    if (!eye) continue;
    const p = position.getArray();
    // only where the lid is a lid: at the corners, where a blink moves nothing, upper and lower lid cannot be told apart and no lashes grow
    const all = eye.upper.map((q) => q[2]);
    const most = blinkY ? Math.min(...all.map((v) => blinkY[v])) : 0;
    const slit = all.filter((v) => !blinkY || blinkY[v] <= 0.25 * most).sort((a, b) => Math.abs(p[a * 3]) - Math.abs(p[b * 3])); // inner to outer
    if (slit.length < 3) continue;
    const roots = slit.map((v) => frontEdge(v, p));
    // a point that found no front edge stays at the back of the rim, 6 mm behind its neighbours, and folds the fringe into a dark lump: left out
    const stuck = roots.filter((v, i) => v === slit[i]).length;
    const rim = roots.filter((v, i) => stuck > slit.length / 2 || v !== slit[i]).filter((v, i, all) => i === 0 || v !== all[i - 1]);
    if (rim.length < 3) continue;
    const forward = rim.reduce((sum, v, i) => sum + (p[v * 3 + 2] - p[slit[Math.min(i, slit.length - 1)] * 3 + 2]), 0) / rim.length;
    console.log(`lashes: rooted on the lid's front edge, ${rim.filter((v) => !slit.includes(v)).length} of ${rim.length} points moved off the slit (the slit's upper edge is ${slit.length} long)`);
    if (process.env.LASH_DEBUG) console.log('lashes: root against slit, mm (up, forward): ' + rim.map((v, i) => `${((p[v * 3 + 1] - p[slit[i] * 3 + 1]) * 1000).toFixed(1)},${((p[v * 3 + 2] - p[slit[i] * 3 + 2]) * 1000).toFixed(1)}`).join('  '));
    const outward = Math.sign(p[rim[rim.length - 1] * 3]);
    const at = rim.map((v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]);
    const run = [0];
    for (let i = 1; i < at.length; i += 1) run.push(run[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1], at[i][2] - at[i - 1][2]));
    const t = run.map((v) => v / run[run.length - 1]);
    const keep = rim.map((_, i) => i).filter((i) => t[i] >= LASH_FROM - 0.03);
    if (keep.length < 3) continue;
    const ROWS = [0, 0.5, 1];
    const sources = ROWS.flatMap(() => keep.map((i) => rim[i]));
    const first = copyVertices(head, sources);
    const xyz = head.getAttribute('POSITION').getArray();
    const nrm = head.getAttribute('NORMAL').getArray();
    const uv = head.getAttribute('TEXCOORD_0').getArray();
    ROWS.forEach((row, r) => {
      keep.forEach((i, k) => {
        const v = first + r * keep.length + k;
        // lashes leave the lid forwards and upwards (seen from the front they stand over the lid's edge), curl up at the tip and fan outwards along the lid
        // the flick: towards the outer corner the lashes lengthen and sweep outwards and up, past the corner
        const swept = flick * smooth(0.62, 1, t[i]);
        const dir = [outward * (-0.1 + 0.8 * t[i] + 0.5 * swept), rise + (Math.max(0.77, rise) - rise) * swept, 0.9 - 0.25 * swept];
        const norm = Math.hypot(...dir);
        const reach = length * (0.5 + 0.5 * smooth(0.05, 0.55, t[i])) * (1 - 0.12 * smooth(0.85, 1, t[i]) * (1 - flick) + 0.3 * swept);
        // out from under the lid's fold first, then up in front of it: the lower half forward and level, the upper half curled
        // (rising from the root, the middle of the fringe ran through the fold and only loose tips came out above it)
        const along = row > 0 && row < 1 ? 0.64 : row;
        const lift = row > 0 && row < 1 ? 0.03 + 0.3 * swept : row === 0 ? 0 : dir[1] / norm + 0.12;
        xyz[v * 3] = at[i][0] + (dir[0] / norm) * reach * along;
        xyz[v * 3 + 1] = at[i][1] + lift * reach;
        xyz[v * 3 + 2] = at[i][2] + 0.0006 + (dir[2] / norm) * reach * along;
        // single lashes face the floor: lit from the lamp above, their black turned grey
        nrm[v * 3] = 0;
        nrm[v * 3 + 1] = single ? -0.95 : 0.5;
        nrm[v * 3 + 2] = single ? 0.312 : 0.866;
        uv[v * 2] = (tile.x + tile.pad + ((t[i] - LASH_FROM) / (1 - LASH_FROM)) * (tile.w - 2 * tile.pad)) / width;
        uv[v * 2 + 1] = (tile.y + tile.pad + (1 - row) * (tile.h - 2 * tile.pad)) / total;
      });
    });
    if (single) {
      // on a shut eye lashes lie forward and down: carried along as they stood, they stuck up from the shut lid
      for (const name of ['eyeBlinkLeft', 'eyeBlinkRight']) {
        const delta = head.listTargets()[single.names.indexOf(name)]?.getAttribute('POSITION');
        if (!delta) continue;
        const d = delta.getArray();
        const deepest = Math.min(...keep.map((i) => d[rim[i] * 3 + 1]));
        if (deepest > -0.001) continue;
        ROWS.forEach((row, r) => {
          keep.forEach((i, k) => {
            const v = first + r * keep.length + k;
            const stands = xyz[v * 3 + 1] - at[i][1];
            const fall = clamp01(d[rim[i] * 3 + 1] / deepest);
            d[v * 3 + 1] -= (stands + 0.3 * row * length) * smooth(0.15, 0.7, fall);
          });
        });
        delta.setArray(d);
      }
    }
    head.getAttribute('POSITION').setArray(xyz);
    head.getAttribute('NORMAL').setArray(nrm);
    head.getAttribute('TEXCOORD_0').setArray(uv);
    for (let r = 0; r + 1 < ROWS.length; r += 1) {
      for (let k = 0; k + 1 < keep.length; k += 1) {
        const a = first + r * keep.length + k;
        const b = a + 1;
        const c = a + keep.length;
        const d = c + 1;
        triangles.push(a, b, c, b, d, c);
        if (!head.getMaterial()?.getDoubleSided()) triangles.push(a, c, b, b, c, d);
      }
    }
    added += sources.length;
  }
  if (!triangles.length) return 0;
  const Index = old.constructor === Uint16Array && head.getAttribute('POSITION').getCount() > 65535 ? Uint32Array : old.constructor;
  const index = new Index(old.length + triangles.length);
  index.set(old);
  index.set(triangles, old.length);
  head.getIndices().setArray(index);
  console.log(`lashes: a fringe of ${triangles.length / 3} triangles (${added} vertices) along the upper lids, up to ${(length * 1000).toFixed(1)} mm long`);
  return triangles.length / 3;
}

/**
 * The lash tile's alpha, 0..1 per pixel, roots along the bottom. Single hairs are thinner than
 * a pixel on screen and an alpha test drops them, so the lashes are drawn as a game draws
 * them: a dark band at the lid that breaks up into tapered points leaning outwards. `strength`
 * sets how deep the band is, how long and how many the points.
 */
function lashTile(strength) {
  const { w, h, pad } = LASH_TILE;
  const alpha = new Float32Array(w * h);
  if (process.env.LASH_DEBUG === 'solid') return alpha.fill(1);
  const random = randomSource(41);
  const span = w - 2 * pad;
  // few and broad: on screen a whole lash is a few pixels long, and points narrower than a pixel are lost to the alpha test
  // a comb, not single hairs: a deep band and short broad teeth that touch at their bases. The lid's own
  // fold hides the lower part of the fringe from the front; what shows over it must still be one dark
  // shape with a broken upper edge, not a row of separate tips
  const count = Math.round(12 + 8 * strength);
  const tall = (h - 2 * pad) * (0.5 + 0.5 * strength);
  const band = tall * (0.76 + 0.1 * strength); // deep: on a wide-open lid only the last third shows over the fold
  const base = h - pad;
  const points = [];
  for (let n = 0; n < count; n += 1) {
    points.push({
      root: pad + ((n + 0.5 + (random() - 0.5) * 0.5) / count) * span,
      lean: 5 + 14 * random(),
      length: tall * (0.8 + 0.2 * random()) * (n % 2 ? 0.9 : 1),
      half: (span / count) * (0.62 + 0.14 * random()),
    });
  }
  for (let y = 0; y < h; y += 1) {
    const rise = base - y; // pixels above the roots
    if (rise < -1) continue;
    for (let x = 0; x < w; x += 1) {
      let a = 1 - smooth(band * 0.7, band * 1.1, rise);
      for (const point of points) {
        const q = rise / point.length;
        if (q > 1 || a >= 1) continue;
        const cx = point.root + point.lean * q * q;
        const half = point.half * (1 - q) ** 0.9 + 1.6;
        a = Math.max(a, 1 - smooth(half * 0.75, half * 1.05, Math.abs(x - cx)));
      }
      alpha[y * w + x] = a * smooth(0, pad, Math.min(x, w - 1 - x)) * smooth(-1, 0.5, rise);
    }
  }
  return alpha;
}

async function paintSkinWindow(env, S, win, crisp) {
  const { look, mean, tone, slits } = env;
  const painter = look.paint ? facePainter(look, slits) : null;
  const k = S / 1024;
  const { left, top, width, height } = win;
  const px = await sharp(env.image).resize(S, S).extract(win).removeAlpha().blur(3.2 * k).raw().toBuffer();
  // the masks are flat shapes cut from a painted skin: blurred and thresholded again, their outlines run smooth
  const lips = await softChannel(MASKS, 0, S, 1.5 * k, win);
  const socket = await softChannel(MASKS, 1, S, 3.2 * k, win);
  const opening = await softChannel(MASKS, 2, S, 1.3 * k, win);
  const edge = 0.5 * crisp;
  for (let i = 0; i < lips.length; i += 1) {
    lips[i] = smooth(0.5 - edge, 0.5 + edge, lips[i]);
    opening[i] = smooth(0.5 - edge, 0.5 + edge, opening[i]);
  }
  if (look.lip_upper > 0) {
    // the upper lip's outline set higher, most in the middle: the lower lip covers a good part of the stock one
    const own = Float32Array.from(lips);
    for (let y = 0; y < height; y += 1) {
      const side = Math.abs((top + y + 0.5) / k - MID);
      const up = look.lip_upper * k * clamp01(1 - (side / 17.5) ** 2);
      if (up <= 0) continue;
      for (let x = Math.max(0, Math.floor(908 * k) - left); x < Math.min(width - 1, 929 * k - left); x += 1) {
        const from = Math.min(width - 1.001, x + up);
        const at = Math.floor(from);
        const value = own[y * width + at] * (1 - from + at) + own[y * width + at + 1] * (from - at);
        if (value > lips[y * width + x]) lips[y * width + x] = value;
      }
    }
  }
  const scalp = env.scalp ? await softChannel(env.scalp, 0, S, 4.5 * k, win) : null;
  const shade = env.shade ? await softChannel(env.shade, 0, S, 5 * k, win) : null;
  if (scalp && look.paint?.thin_edge > 0 && look.hairline > 0 && env.hairEdge?.line) endScalpAtLine(scalp, env.hairEdge.line, k, win);
  const roots = env.hairEdge && look.hairline > 0 ? (env.hairEdge.line ? hairLineRoots(env.hairEdge, k, win, look.paint?.thin_edge ?? 0, look.paint?.edge_reach) : await hairRoots(env.hairEdge, k, win)) : null;

  const lipColor = hex(look.lips);
  const blushColor = hex(look.blush);
  const shadowColor = hex(look.shadow);
  const linerColor = [28, 19, 17];
  const browColor = hex(look.brow);
  const cheekPaint = look.cheek_paint ? hex(look.cheek_paint) : null;
  const brow = env.brow;
  const out = Buffer.alloc(width * height * 3);
  const mix = (rgb, color, w) => {
    for (let c = 0; c < 3; c += 1) rgb[c] += (color[c] - rgb[c]) * w;
  };
  const scale = (rgb, r, g, b, w) => {
    rgb[0] += rgb[0] * (r - 1) * w;
    rgb[1] += rgb[1] * (g - 1) * w;
    rgb[2] += rgb[2] * (b - 1) * w;
  };
  // all face coordinates below are in texels of the 1024 layout
  const blob = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2) / 2);
  const band = (v, c, s) => Math.exp(-(((v - c) / s) ** 2) / 2);
  const eye = slits?.eye;
  const mouth = slits?.mouth;
  const near = { d: 0, x: 0 };
  const rgb = [0, 0, 0];
  for (let y = 0; y < height; y += 1) {
    const signed = (top + y + 0.5) / k - MID;
    const side = Math.abs(signed); // distance from the middle of the face
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      for (let c = 0; c < 3; c += 1) rgb[c] = tone[c] + (px[i * 3 + c] - mean[c]) * look.variation;
      const u = (left + x + 0.5) / k;
      if (u < 910 || u > 952 || side > 28) lips[i] = 0; // the source marks a few stray texels elsewhere
      if (painter) lips[i] = painter(rgb, u, signed);
      if (u > 740 && side < 190) {
        // cheeks, and a touch on the nose tip
        const blush = blob(u, side, 897, 71, 17, 25) + 0.4 * blob(u, side, 899, 0, 7, 9) + look.blush_nose * blob(u, side, 886, 0, 6.5, 46);
        if (!painter) mix(rgb, blushColor, clamp01(blush) * look.blush_strength);
        if (look.contour > 0) {
          // the planes of the face, as light and shade: a face lit flat from the front keeps its shape
          const c = look.contour * (painter ? 0.4 : 1); // the face paint has its own shade there; an outfit's contour comes on top
          const ridge = smooth(852, 862, u) * smooth(897, 889, u);
          scale(rgb, 1.1, 1.09, 1.08, band(side, 0, 1.7) * ridge * c); // the bridge of the nose
          scale(rgb, 0.86, 0.8, 0.78, band(side, 5.6, 1.9) * ridge * c * 0.8); // and its sides
          scale(rgb, 0.84, 0.76, 0.73, blob(u, side, 917, 63, 11, 13) * c * look.cheek_shade); // under the cheekbone
          scale(rgb, 1.08, 1.07, 1.05, blob(u, side, 884, 60, 4.5, 11) * c); // on top of it
          scale(rgb, 1.07, 1.06, 1.05, (blob(u, side, 964, 0, 5, 8) + blob(u, side, 822, 0, 11, 20)) * c); // chin, forehead
          scale(rgb, 0.88, 0.82, 0.8, blob(u, side, 835, 78, 16, 14) * c * 0.7); // temples
          scale(rgb, 0.8, 0.7, 0.67, blob(u, side, 906.5, 0, 2.2, 9) * c * 0.9); // under the nose
          scale(rgb, 0.84, 0.75, 0.72, blob(u, side, 950.5, 0, 3, 9) * c * 0.8); // under the lower lip
          scale(rgb, 0.85, 0.77, 0.74, smooth(968, 990, u) * smooth(120, 60, side) * c * 0.9); // under the jaw
        }
        if (look.highlight > 0) {
          // small lights, as make-up puts them on: they say "round and smooth" where the lamp alone says nothing
          const h = look.highlight * (painter ? 0.5 : 1);
          scale(rgb, 1.2, 1.19, 1.17, blob(u, side, 896.6, 0, 2.3, 2.7) * h); // the tip of the nose
          scale(rgb, 1.16, 1.15, 1.13, blob(u, side, 919.4, 0, 1.2, 3) * (1 - lips[i]) * h); // the cupid's bow
          scale(rgb, 1.1, 1.09, 1.08, blob(u, side, 879, 31, 5, 11) * (1 - look.dark_circles) * h); // under the eyes
          if (eye) {
            scale(rgb, 1.16, 1.15, 1.14, blob(u, side, eye.lo[0] + 0.6, eye.lo[1] - 2.4, 2.2, 1.9) * h); // the inner corners
            if (brow?.under) scale(rgb, 1.1, 1.09, 1.07, blob(u, side, brow.under.u, brow.under.side, 1.3, 4.5) * h * 0.8); // the brow bone
          }
        }
        if (look.stubble > 0) {
          // jaw, chin and upper lip
          // a shade over the skin, not a grey laid on it: the cheek's own form and warmth stay, and single hairs break it up
          const beard = clamp01(1.15 * blob(u, side, 966, 0, 26, 74) * smooth(906, 946, u) + 0.75 * blob(u, side, 914, 0, 6, 24) + 0.55 * blob(u, side, 940, 72, 34, 34));
          const hair = 0.72 + 0.56 * ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) * 0.5;
          scale(rgb, 0.52, 0.58, 0.66, clamp01(beard * hair) * look.stubble * (1 - lips[i]));
        }
        if (look.age_lines > 0 && u > 815 && u < 945 && side < 72) {
          mix(rgb, [rgb[0] * 0.68, rgb[1] * 0.54, rgb[2] * 0.5], ageLine(u, side) * look.age_lines * 0.6);
        }
        if (!painter) mix(rgb, shadowColor, clamp01(socket[i] * 1.5) * look.shadow_strength);
        let rim = 1; // how much of the dark eye opening shows: all of it above, little on the lower lid
        if (eye && u > 838 && u < 878 && side > eye.lo[1] - 8 && side < eye.hi[1] + 10) {
          // the eye is drawn from its slit: a crease above the lid, a lash line that thickens outwards
          const t = (side - eye.lo[1]) / (eye.hi[1] - eye.lo[1]); // 0 at the inner corner, 1 at the outer
          const tt = clamp01(t);
          toChain(eye.upper, u, side, near);
          const above = u < near.x + 0.2;
          if (look.crease > 0 && above) {
            const lift = look.crease_height * (0.3 + 0.7 * Math.sin(Math.PI * clamp01(0.06 + 0.86 * t)) ** 0.8);
            const ends = smooth(-0.08, 0.14, t) * smooth(1.22, 0.96, t);
            scale(rgb, 0.6, 0.47, 0.44, band(near.d, lift, 0.42) * ends * look.crease);
            scale(rgb, 1.06, 1.05, 1.04, band(near.d, lift * 0.5, lift * 0.22) * ends * look.crease * 0.6); // the lid below it catches light
          }
          const thick = (0.45 + 0.6 * tt) * look.lash_line * (painter ? 1 - 0.85 * smooth(0.9, 1.08, t) : 1);
          let line = (1 - smooth(thick * 0.5, thick * 1.2, near.d)) * smooth(-0.12, 0.05, t) * smooth(1.12, 1.0, t);
          if (look.wing > 0) {
            // a flick past the outer corner, upwards
            const cx = eye.hi[0];
            const cy = eye.hi[1];
            const len = 3.6 * look.wing;
            const wx = -0.48 * len;
            const along = clamp01(((u - cx) * wx + (side - cy) * len) / (wx * wx + len * len));
            const dist = Math.hypot(u - cx - wx * along, side - cy - len * along);
            const w = 0.15 + 0.85 * (1 - along);
            line = Math.max(line, 1 - smooth(w * 0.45, w * 1.0, dist));
          }
          toChain(eye.lower, u, side, near);
          line = Math.max(line, look.lower_liner * (1 - smooth(0.2, 0.75, near.d)) * smooth(0.3, 0.7, t) * smooth(1.08, 0.98, t));
          if (u > near.x && look.dark_circles > 0) {
            // tired eyes: a cool shade in the hollow under the lower lid, deepest towards the nose
            const hollow = band(near.d, 2.1, 1.3) * smooth(-0.3, 0.1, t) * smooth(1.1, 0.5, t);
            scale(rgb, 0.74, 0.68, 0.78, clamp01(hollow * look.dark_circles * 1.5));
          }
          if (u > near.x) {
            // the rim of the lower lid is wet flesh with a thin line of lashes at its edge, not a band of liner
            rim = look.lower_liner * (1 - smooth(0.15, 0.7, near.d));
            mix(rgb, [240, 206, 194], clamp01(opening[i] * 1.6) * 0.45); // hardly pinker than the skin: a red rim under the warm lamp is an eye that has cried
          }
          // the inner corner is wet flesh, with no lashes: liner that ran down its edge drew a hook beside the nose
          const flesh = smooth(0.2, 0.03, t) * smooth(-0.2, -0.06, t);
          if (flesh > 0) mix(rgb, [232, 194, 180], clamp01(opening[i] * 1.6) * flesh * 0.65); // pale: the warm lamp reddens it by itself
          rim *= 1 - 0.95 * smooth(0.24, 0.05, t);
          if (look.lash_strip > 0 && look.lash_flick > 0 && !painter) {
            // the lashes sweep up and off the lid at the outer end: a line painted on below them there is a second line
            const swept = 1 - 0.9 * smooth(0.62, 0.9, t);
            line *= swept;
            rim *= swept;
          }
          line *= 1 - 0.85 * smooth(0.2, 0.02, t);
          if (painter) {
            // past the outer corner only the flick goes on, up and out: a line that turned down round the corner sat there as a dark lump
            const past = smooth(eye.hi[0] - 0.9, eye.hi[0] + 0.1, u) * smooth(0.86, 0.96, t);
            line *= 1 - past;
            rim *= 1 - past;
          }
          mix(rgb, linerColor, clamp01(line) * look.liner);
        }
        if (env.lid && look.lid_crease > 0 && u > 820 && u < 880 && side < 90) {
          scale(rgb, 0.56, 0.43, 0.41, clamp01(env.lid.dark(u, side)) * look.lid_crease);
          scale(rgb, 1.08, 1.07, 1.06, clamp01(env.lid.lit(u, side)) * look.lid_crease * 0.7);
        }
        mix(rgb, linerColor, clamp01(opening[i] * 1.6) * look.liner * rim);
        if (brow && u > brow.u0 && u < brow.u1 && side > brow.s0 && side < brow.s1) mix(rgb, browColor, brow.at(u, side) * look.brow_paint);
        if (lips[i] > 0.003 && !painter) {
          // the upper lip a little deeper, a soft light on the middle of the lower one
          const upper = 1 - smooth(928, 934, u);
          const light = blob(u, side, 940, 0, 5, 9);
          const formed = look.lip_form;
          let tint = 1 - (0.05 + 0.03 * formed) * upper + 0.1 * light;
          let cover = clamp01(lips[i] * 1.25) * look.lip_strength;
          const gradient = Math.max(look.lip_gradient, 0.55 * formed);
          if (gradient > 0 && mouth) {
            // deepest where the lips meet, thinning out towards their outline
            toChain(mouth.upper, u, signed, near);
            let d = near.d;
            toChain(mouth.lower, u, signed, near);
            d = Math.min(d, near.d);
            tint *= 1 - 0.3 * gradient * Math.exp(-d / 3.2);
            cover *= 1 - 0.42 * gradient * (1 - Math.exp(-d / 6));
          }
          mix(rgb, [lipColor[0] * tint, lipColor[1] * tint, lipColor[2] * tint], cover);
          // a broad matte light on the fullest of the lower lip, either side of its middle: it says "round", not "wet"
          if (formed > 0) scale(rgb, 1.16, 1.13, 1.13, clamp01(blob(u, side, 940.2, 4.5, 2.6, 6)) * lips[i] * formed);
          if (look.lip_gloss > 0) {
            const gloss = blob(u, signed, 939.5, -1.2, 1.4, 6.2) + 0.55 * blob(u, signed, 938.8, 8.6, 0.9, 1.7) + 0.4 * blob(u, side, 925.4, 4, 0.8, 2);
            mix(rgb, [255, 244, 238], clamp01(gloss) * lips[i] * look.lip_gloss);
          }
        }
        if (look.lip_form > 0 && u > 905 && u < 962 && side < 30) {
          const off = 1 - lips[i];
          scale(rgb, 1.13, 1.12, 1.11, blob(u, side, 917.6, 4, 1.5, 2.6) * off * look.lip_form); // the ridges of the bow catch light
          scale(rgb, 0.9, 0.85, 0.84, blob(u, side, 913, 0, 4.5, 1.7) * off * look.lip_form * 0.7); // the groove between them
          scale(rgb, 0.84, 0.76, 0.74, blob(u, side, 950.5, 0, 2.8, 9) * off * look.lip_form * 0.7); // the hollow under the lower lip
        }
        if (mouth && u > 918 && u < 944 && side < 24) {
          // the line where the lips meet, deepest at the middle, and a dot of shade at each corner
          toChain(mouth.upper, u, signed, near);
          let d = near.d;
          toChain(mouth.lower, u, signed, near);
          d = Math.min(d, near.d);
          // (thinner and lighter towards the corners: at full strength there it drew a dark point that pulled the mouth down)
          const half = Math.max(1, (mouth.hi[1] - mouth.lo[1]) / 2);
          const ends = smooth(0.7, 1.02, side / half);
          scale(rgb, 0.58, 0.44, 0.46, Math.exp(-d / (1.25 - 0.35 * ends)) * look.lip_line * clamp01(0.35 + lips[i]) * (1 - 0.55 * ends));
          const corner = Math.max(blob(u, signed, mouth.lo[0], mouth.lo[1] - 0.7, 0.9, 1.2), blob(u, signed, mouth.hi[0], mouth.hi[1] + 0.7, 0.9, 1.2));
          scale(rgb, 0.76, 0.64, 0.62, corner * look.lip_line * 0.35);
        }
      }
      if (env.form && look.form > 0 && u > 732 && u < 1010 && side < 198) {
        const a = clamp01(env.form.shade(u, side)) * look.form * (1 - 0.6 * lips[i]); // lips keep their colour: the upper one faces down and went dark
        scale(rgb, 0.74, 0.65, 0.63, a);
        scale(rgb, 1.09, 1.08, 1.07, clamp01(env.form.light(u, side)) * look.form);
        // colour zones: a little warmer on cheeks and nose, cooler under the eyes
        mix(rgb, [224, 138, 126], clamp01(blob(u, side, 897, 71, 17, 25) * 0.07 + blob(u, side, 899, 0, 7, 9) * 0.09) * look.form);
        if (!(look.under_eye > 0)) scale(rgb, 0.965, 0.955, 1.0, blob(u, side, 879, 31, 5, 11) * look.form * 0.6);
      }
      if (env.form && u > 732 && u < 1010 && side < 198) {
        if (look.nose > 0 && u > 846 && u < 912 && side < 19) {
          // the nose from the front: its own form, said more clearly. Shade under the tip and the wings and down
          // the sides, light where it faces the lamp, a small light down the bridge and on the tip
          const zone = smooth(846, 856, u) * smooth(912, 903, u) * smooth(19, 10, side) * look.nose;
          scale(rgb, 0.76, 0.66, 0.63, smooth(0.3, 0.9, clamp01(env.form.shade(u, side))) * zone);
          scale(rgb, 1.1, 1.09, 1.07, clamp01(env.form.light(u, side)) * zone);
          scale(rgb, 1.08, 1.07, 1.06, band(side, 0, 1.6) * smooth(854, 864, u) * smooth(895, 887, u) * look.nose);
          scale(rgb, 1.24, 1.22, 1.19, blob(u, side, 890.5, 0, 2.8, 3.3) * look.nose);
          scale(rgb, 0.5, 0.33, 0.3, clamp01(1.5 * blob(u, side, 899.6, 8.2, 1.5, 2.1)) * look.nose); // the nostrils
        }
        if (look.relief > 0 && u > 832 && u < 885 && side < 40) {
          // the turn from the brow into the side of the nose, and the hollow beside the bridge: a warm half-tone, never grey
          const hollow = Math.max(blob(u, side, 852, 15, 7.5, 4.2), 0.75 * blob(u, side, 847.5, 21, 3.4, 6)) * smooth(26.5, 21, side + 0.25 * Math.max(0, 852 - u));
          scale(rgb, 0.86, 0.75, 0.71, clamp01(hollow) * look.relief);
          scale(rgb, 1.07, 1.06, 1.045, band(side, 0, 4.2) * smooth(838, 850, u) * smooth(882, 868, u) * look.relief); // the top of the bridge
        }
        if (look.warmth > 0) {
          // blood under the skin: cheeks, the end of the nose, the ears; and a soft light on top of the cheekbone
          const warm = blob(u, side, 897, 68, 16, 24) * 0.2 + blob(u, side, 897, 0, 6, 8) * 0.02 + clamp01(env.form.ear(u, side)) * 0.3;
          mix(rgb, [226, 132, 120], clamp01(warm) * look.warmth);
          scale(rgb, 1.07, 1.065, 1.05, blob(u, side, 884, 58, 4.5, 12) * look.warmth);
        }
      }
      if (look.under_eye > 0 && u > 860 && u < 895 && side < 70) scale(rgb, 0.93, 0.925, 1.0, blob(u, side, 876.5, 31, 3.2, 8.5) * look.under_eye);
      // a shadow on skin is warm and red, not grey
      if (shade && shade[i] > 0.004) mix(rgb, [rgb[0] * 0.6, rgb[1] * 0.46, rgb[2] * 0.42], clamp01(shade[i] * 1.2) * look.contact_shade);
      if (scalp && scalp[i] > 0.004) mix(rgb, env.scalpColor, clamp01(scalp[i] * 1.15) * look.scalp_strength);
      if (roots && roots[i] > 0.004) mix(rgb, env.scalpColor, roots[i] * look.hairline);
      if (env.debug) {
        const wide = Math.max(0.16, 1.05 / k); // at least a pixel, or lines go missing
        const fu = u - Math.floor(u / 2) * 2;
        const fs = side - Math.floor(side / 2) * 2;
        if (fu < wide) mix(rgb, Math.floor(u / 2) % 5 === 0 ? [255, 255, 0] : [0, 255, 0], 0.8);
        if (fs < wide) mix(rgb, Math.floor(side / 2) % 5 === 0 ? [255, 0, 255] : [0, 120, 255], 0.8);
      }
      if (cheekPaint && u > 884 && u < 932 && side > 32 && side < 100) {
        let paint = 0;
        for (let k = 0; k < 2; k += 1) {
          const hand = signed < 0 ? 0 : 1.7;
          const from = 43 + 4 * k + hand;
          const to = 86 - 6 * k - 2 * hand;
          const mid = 902 + 10.5 * k - (side - 55) * 0.15 + 0.7 * Math.sin(side * 0.23 + 2 * k + hand);
          const half = 4.1 * (0.86 + 0.14 * Math.sin(side * 0.17 + k + hand));
          const dry = 0.86 + 0.14 * Math.sin((u - mid) * 3.7 + Math.sin(side * 0.5) * 1.3) - 0.35 * smooth(from + 22, to, side) * (0.5 + 0.5 * Math.sin((u - mid) * 2.6 + side * 0.09)); // it runs out towards the ear
          paint = Math.max(paint, smooth(half, half * 0.62, Math.abs(u - mid)) * smooth(from - 3, from + 1.5, side) * smooth(to + 4, to - 5, side) * dry);
        }
        const lit = Math.min(1.25, (rgb[0] + rgb[1] + rgb[2]) / (tone[0] + tone[1] + tone[2])); // the face's own light and shade stay on it
        mix(rgb, [cheekPaint[0] * lit, cheekPaint[1] * lit, cheekPaint[2] * lit], clamp01(paint) * 0.92);
      }
      for (let c = 0; c < 3; c += 1) out[i * 3 + c] = rgb[c] < 0 ? 0 : rgb[c] > 255 ? 255 : Math.round(rgb[c]);
    }
  }
  return out;
}

/**
 * How deep each pixel of a window lies inside a UV island, in pixels from the island's own edge (0 outside).
 * The triangles are in texels of the 1024 layout; `k` is the window's pixels per texel.
 */
function islandDepth(tris, k, win) {
  const { width: W, height: H } = win;
  const depth = new Float32Array(W * H);
  for (const t of tris) {
    const xs = [t[0] * k - win.left, t[2] * k - win.left, t[4] * k - win.left];
    const ys = [t[1] * k - win.top, t[3] * k - win.top, t[5] * k - win.top];
    const area = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(H - 1, Math.ceil(Math.max(...ys))); y += 1) {
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(W - 1, Math.ceil(Math.max(...xs))); x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const a = ((xs[1] - px) * (ys[2] - py) - (xs[2] - px) * (ys[1] - py)) / area;
        const b = ((xs[2] - px) * (ys[0] - py) - (xs[0] - px) * (ys[2] - py)) / area;
        if (a >= -0.02 && b >= -0.02 && a + b <= 1.02) depth[y * W + x] = 1e6;
      }
    }
  }
  const relax = (x, y) => {
    const i = y * W + x;
    if (depth[i] === 0) return;
    let best = depth[i];
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (!dx && !dy) continue;
        const xx = x + dx;
        const yy = y + dy;
        const near = xx < 0 || yy < 0 || xx >= W || yy >= H ? 0 : depth[yy * W + xx];
        best = Math.min(best, near + (dx && dy ? 1.414 : 1));
      }
    }
    depth[i] = best;
  };
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) relax(x, y);
  for (let y = H - 1; y >= 0; y -= 1) for (let x = W - 1; x >= 0; x -= 1) relax(x, y);
  return depth;
}

/**
 * Gives the head a texture of its own. Its main UV island (face and scalp) fills the
 * texture; the small islands (the linings of mouth and nose) move, shrunk, into the
 * empty corners. Returns the window of the skin layout the texture shows and where the
 * small islands went, and rewrites the head's UVs to match.
 */
function headLayout(head) {
  const { islands } = uvIslands(head);
  const [main, ...small] = islands;
  const rect = { x: Math.max(0, Math.floor(main.x0 - FACE_PAD)), y: Math.max(0, Math.floor(main.y0 - FACE_PAD)) };
  rect.w = Math.min(1024, Math.ceil(main.x1 + FACE_PAD)) - rect.x;
  rect.h = Math.min(1024, Math.ceil(main.y1 + FACE_PAD)) - rect.y;
  // which texels of the window the main island covers, with a margin
  const uvAttr = head.getAttribute('TEXCOORD_0');
  const uv = uvAttr.getArray();
  const index = head.getIndices().getArray();
  const inMain = new Uint8Array(uv.length / 2);
  for (const v of main.verts) inMain[v] = 1;
  const used = new Uint8Array(rect.w * rect.h);
  const mark = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, y0); y <= Math.min(rect.h - 1, y1); y += 1) used.fill(1, y * rect.w + Math.max(0, x0), y * rect.w + Math.min(rect.w - 1, x1) + 1);
  };
  for (let i = 0; i < index.length; i += 3) {
    if (!inMain[index[i]]) continue;
    const xs = [0, 1, 2].map((n) => uv[index[i + n] * 2] * 1024 - rect.x);
    const ys = [0, 1, 2].map((n) => uv[index[i + n] * 2 + 1] * 1024 - rect.y);
    // triangles here are a few texels across: their bounds, grown by the margin, are close enough
    mark(Math.floor(Math.min(...xs)) - FACE_PAD, Math.floor(Math.min(...ys)) - FACE_PAD, Math.ceil(Math.max(...xs)) + FACE_PAD, Math.ceil(Math.max(...ys)) + FACE_PAD);
  }
  const free = (x0, y0, w, h) => {
    for (let y = y0; y < y0 + h; y += 2) for (let x = x0; x < x0 + w; x += 2) if (used[y * rect.w + x]) return false;
    return !used[(y0 + h - 1) * rect.w + x0 + w - 1];
  };
  const moved = [];
  for (const island of small) {
    let placed = null;
    for (let shrink = 0.5; shrink > 0.2 && !placed; shrink *= 0.8) {
      const w = Math.ceil((island.x1 - island.x0) * shrink) + 2 * FACE_PAD;
      const h = Math.ceil((island.y1 - island.y0) * shrink) + 2 * FACE_PAD;
      for (let y = 0; y + h <= rect.h && !placed; y += 2) {
        for (let x = rect.w - w; x >= 0 && !placed; x -= 2) if (free(x, y, w, h)) placed = { x, y, w, h, shrink };
      }
    }
    if (!placed) throw new Error('head texture: no room for a small UV island');
    mark(placed.x, placed.y, placed.x + placed.w - 1, placed.y + placed.h - 1);
    moved.push({ island, ...placed });
  }
  for (const entry of moved) {
    const own = new Set(entry.island.verts);
    entry.tris = [];
    for (let i = 0; i < index.length; i += 3) {
      if (own.has(index[i])) entry.tris.push([0, 1, 2].flatMap((n) => [uv[index[i + n] * 2] * 1024, uv[index[i + n] * 2 + 1] * 1024]));
    }
  }
  for (const v of main.verts) {
    uv[v * 2] = (uv[v * 2] * 1024 - rect.x) / rect.w;
    uv[v * 2 + 1] = (uv[v * 2 + 1] * 1024 - rect.y) / rect.h;
  }
  for (const { island, x, y, shrink } of moved) {
    for (const v of island.verts) {
      uv[v * 2] = (x + FACE_PAD + (uv[v * 2] * 1024 - island.x0) * shrink) / rect.w;
      uv[v * 2 + 1] = (y + FACE_PAD + (uv[v * 2 + 1] * 1024 - island.y0) * shrink) / rect.h;
    }
  }
  uvAttr.setArray(uv);
  return { rect, moved };
}

// ------------------------------------------------------------------ hands
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const across = (a, axis) => {
  const d = dot(a, axis);
  return [a[0] - axis[0] * d, a[1] - axis[1] * d, a[2] - axis[2] * d];
};

/** Where each joint sits in the mesh's own space at rest: the translation of the inverse of its bind matrix. */
function jointPositions(skin) {
  const m = skin.getInverseBindMatrices().getArray();
  const at = new Map();
  skin.listJoints().forEach((joint, j) => {
    const o = j * 16;
    // a bind matrix is a rotation, a uniform scale and a move: its inverse's translation is -R^T t / s^2
    const s2 = m[o] * m[o] + m[o + 1] * m[o + 1] + m[o + 2] * m[o + 2];
    const t = [m[o + 12], m[o + 13], m[o + 14]];
    at.set(joint.getName(), [0, 1, 2].map((r) => -(m[o + r * 4] * t[0] + m[o + r * 4 + 1] * t[1] + m[o + r * 4 + 2] * t[2]) / s2));
  });
  return at;
}

/**
 * The hands, found by their bones: each one's UV island, and the shape of every finger
 * (joints, tip, thickness and which way its nail faces) in the mesh's own space.
 */
function findHands(primitive, skin) {
  const joints = skin.listJoints().map((joint) => joint.getName());
  const at = jointPositions(skin);
  const position = primitive.getAttribute('POSITION').getArray();
  const normal = primitive.getAttribute('NORMAL').getArray();
  const index = primitive.getIndices().getArray();
  const j0 = primitive.getAttribute('JOINTS_0').getArray();
  const w0 = primitive.getAttribute('WEIGHTS_0').getArray();
  const count = position.length / 3;
  const { islands } = uvIslands(primitive);
  const hands = [];
  for (const side of ['l', 'r']) {
    if (!at.has('hand_' + side)) continue;
    const weight = (v, test) => {
      let w = 0;
      for (let k = 0; k < 4; k += 1) if (test(joints[j0[v * 4 + k]])) w += w0[v * 4 + k];
      return w;
    };
    const ofHand = (name) => name.endsWith('_' + side) && /^(hand|thumb|index|middle|ring|pinky)_/.test(name);
    const island = islands.find((i) => i.verts.length > 200 && i.verts.filter((v) => weight(v, ofHand) > 0.5).length > 0.6 * i.verts.length);
    if (!island) continue;
    const fingers = [];
    for (const name of FINGERS) {
      const [j1, j2, j3] = [1, 2, 3].map((n) => at.get(name + '_0' + n + '_' + side));
      const last = name + '_03_' + side;
      const mine = [];
      for (let v = 0; v < count; v += 1) if (weight(v, (n) => n === last) > 0.5) mine.push(v);
      const along = unit(sub(j3, j2));
      let reach = 0;
      for (const v of mine) reach = Math.max(reach, dot(sub([position[v * 3], position[v * 3 + 1], position[v * 3 + 2]], j3), along));
      const tip = [0, 1, 2].map((c) => j3[c] + along[c] * reach);
      let radius = 0;
      // the nail is modelled with rings of extra vertices, so the vertex normals of the last phalanx, summed, lean to the nail's side
      const sum = [0, 0, 0];
      for (const v of mine) {
        const p = sub([position[v * 3], position[v * 3 + 1], position[v * 3 + 2]], j3);
        const d = dot(p, along);
        if (d > 0.15 * reach && d < 0.8 * reach) radius = Math.max(radius, Math.hypot(...across(p, along)));
        for (let c = 0; c < 3; c += 1) sum[c] += normal[v * 3 + c];
      }
      const back = unit(across(sum, along));
      const right = cross(along, back);
      // the nail itself is modelled: a patch of much smaller triangles on the back of the last phalanx
      const isMine = new Uint8Array(count);
      for (const v of mine) isMine[v] = 1;
      const tris = [];
      for (let i = 0; i < index.length; i += 3) {
        const t = [index[i], index[i + 1], index[i + 2]];
        if (!isMine[t[0]] || !isMine[t[1]] || !isMine[t[2]]) continue;
        const p = t.map((v) => sub([position[v * 3], position[v * 3 + 1], position[v * 3 + 2]], j3));
        const n = cross(sub(p[1], p[0]), sub(p[2], p[0]));
        tris.push({ p, area: Math.hypot(...n) / 2, facing: dot(unit(n), back) });
      }
      const typical = tris.map((t) => t.area).sort((a, b) => a - b)[tris.length >> 1] ?? 0;
      const patch = tris.filter((t) => t.area < 0.45 * typical && t.facing > 0.35 && t.p.every((p) => dot(p, along) > 0.35 * reach));
      let nail = null;
      if (patch.length >= 6) {
        const lo = [Infinity, Infinity];
        const hi = [-Infinity, -Infinity];
        let lift = 0;
        for (const t of patch) {
          for (const p of t.p) {
            const at2 = [dot(p, along) / reach, dot(p, right)];
            for (let k = 0; k < 2; k += 1) {
              lo[k] = Math.min(lo[k], at2[k]);
              hi[k] = Math.max(hi[k], at2[k]);
            }
            lift += dot(p, back) / (patch.length * 3);
          }
        }
        nail = { a: (lo[0] + hi[0]) / 2, halfA: (hi[0] - lo[0]) / 2, side: (lo[1] + hi[1]) / 2, halfSide: (hi[1] - lo[1]) / 2, lift };
      }
      fingers.push({ name, j1, j2, j3, tip, along, back, right, radius, length: reach, nail });
    }
    const back = unit(fingers.slice(1).reduce((a, f) => [a[0] + f.back[0], a[1] + f.back[1], a[2] + f.back[2]], [0, 0, 0]));
    const wrist = at.get('hand_' + side);
    const m = fingers[2];
    // wrist to the tip of the middle finger, along the bones
    const length = Math.hypot(...sub(m.j1, wrist)) + Math.hypot(...sub(m.j2, m.j1)) + Math.hypot(...sub(m.j3, m.j2)) + m.length;
    hands.push({ side, island, fingers, back, wrist, length });
  }
  return hands;
}

/**
 * Gives the hands room of their own: the skin texture grows a strip at the bottom and the hands'
 * UV islands move into it side by side, enlarged to fill its width. Every other UV of the body is
 * squeezed to match. Returns the texture's new height in pixels (its width stays 1024).
 */
function handLayout(primitive, hands) {
  const uvAttr = primitive.getAttribute('TEXCOORD_0');
  const uv = uvAttr.getArray();
  const widths = hands.map((hand) => hand.island.x1 - hand.island.x0);
  const scale = Math.min(3, (BODY_TEXTURE - 2 * FACE_PAD * hands.length) / widths.reduce((sum, w) => sum + w, 0));
  const strip = Math.ceil(Math.max(...hands.map((hand) => hand.island.y1 - hand.island.y0)) * scale) + 2 * FACE_PAD;
  const total = BODY_TEXTURE + strip;
  const moved = new Uint8Array(uv.length / 2);
  let x = 0;
  for (const hand of hands) {
    const w = Math.ceil((hand.island.x1 - hand.island.x0) * scale) + 2 * FACE_PAD;
    hand.spot = { x, y: BODY_TEXTURE, w: Math.min(w, BODY_TEXTURE - x), h: strip, scale };
    for (const v of hand.island.verts) {
      uv[v * 2] = (x + FACE_PAD + (uv[v * 2] * 1024 - hand.island.x0) * scale) / BODY_TEXTURE;
      uv[v * 2 + 1] = (BODY_TEXTURE + FACE_PAD + (uv[v * 2 + 1] * 1024 - hand.island.y0) * scale) / total;
      moved[v] = 1;
    }
    x += w;
  }
  for (let v = 0; v < moved.length; v += 1) if (!moved[v]) uv[v * 2 + 1] *= BODY_TEXTURE / total;
  uvAttr.setArray(uv);
  return total;
}

// creases of the palm as polylines: [towards the fingers 0..1, towards the index finger -1..1]
const PALM_LINES = [
  [[0.8, -1.3], [0.83, -0.6], [0.87, 0.1], [0.94, 0.5]],
  [[0.76, 1.3], [0.7, 0.5], [0.62, -0.2], [0.54, -0.85]],
  [[0.76, 1.3], [0.62, 0.62], [0.42, 0.3], [0.16, 0.22]],
];

/**
 * What a hand needs to read as a hand at arm's length: nails, a little red on knuckles and
 * fingertips, shade down the sides of the fingers and in the folds of the palm. Painted per
 * pixel from where that pixel lies on the hand itself, so it is the same on any body.
 * `raw` is the hand's patch of the skin texture (RGB), `width` by `height`.
 */
function paintHand(raw, width, height, primitive, hand, look, total) {
  const position = primitive.getAttribute('POSITION').getArray();
  const normal = primitive.getAttribute('NORMAL').getArray();
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const index = primitive.getIndices().getArray();
  const inHand = new Uint8Array(position.length / 3);
  for (const v of hand.island.verts) inHand[v] = 1;
  const { fingers, back, wrist } = hand;
  const strength = look.hands;
  // the palm's own frame: from the wrist to the middle knuckle, and across to the index side
  const middle = fingers[2];
  const reachP = Math.hypot(...sub(middle.j1, wrist));
  const toFingers = unit(sub(middle.j1, wrist));
  let toIndex = unit(cross(back, toFingers));
  if (dot(sub(fingers[1].j1, fingers[4].j1), toIndex) < 0) toIndex = toIndex.map((v) => -v);
  const centre = [0, 1, 2].map((c) => (fingers[1].j1[c] + fingers[4].j1[c]) / 2);
  const half = Math.abs(dot(sub(fingers[1].j1, fingers[4].j1), toIndex)) / 2;
  const mm = 0.001;
  const segment = (p, a, b) => {
    const ab = sub(b, a);
    const t = clamp01(dot(sub(p, a), ab) / dot(ab, ab));
    return Math.hypot(p[0] - a[0] - ab[0] * t, p[1] - a[1] - ab[1] * t, p[2] - a[2] - ab[2] * t);
  };
  const covered = new Uint8Array(width * height);
  const clean = Buffer.from(raw);
  const rgb = [0, 0, 0];
  const scale = (r, g, b, w) => {
    rgb[0] += rgb[0] * (r - 1) * w;
    rgb[1] += rgb[1] * (g - 1) * w;
    rgb[2] += rgb[2] * (b - 1) * w;
  };
  const mix = (color, w) => {
    for (let c = 0; c < 3; c += 1) rgb[c] += (color[c] - rgb[c]) * w;
  };
  const shadeAt = (p, n) => {
    const dorsal = dot(n, back);
    // which finger this is, if any
    let finger = null;
    let nearest = Infinity;
    for (const f of fingers) {
      const d = Math.min(segment(p, f.j1, f.j2), segment(p, f.j2, f.j3), segment(p, f.j3, f.tip)) / f.radius;
      if (d < nearest) {
        nearest = d;
        finger = f;
      }
    }
    const onFinger = smooth(1.9, 1.3, nearest);
    const f = finger;
    const up = dot(n, f.back);
    // rounder fingers: their sides fall into shade, most where two fingers meet
    const sideways = Math.abs(dot(n, f.right));
    const web = 1 - smooth(0, 2.2 * f.length, Math.hypot(...sub(p, f.j1)));
    scale(0.74, 0.6, 0.57, onFinger * smooth(0.5, 1.0, sideways) * (0.2 + 0.45 * web) * strength);
    // knuckles: redder on the back, a soft fold across each joint on both sides
    for (const [joint, size] of [[f.j1, 1.25], [f.j2, 1.0], [f.j3, 0.85]]) {
      if (f.name === 'thumb' && joint === f.j1) continue;
      const d = Math.hypot(...sub(p, joint)) / (f.radius * size);
      if (d > 2.6) continue;
      const blob = Math.exp(-(d * d) / 1.3);
      scale(1.0, 0.8, 0.78, blob * smooth(0.05, 0.6, up) * 0.65 * strength);
      if (joint !== f.j1) {
        // the fold on the palm side, as a soft shade where the finger bends, never a drawn line (the player sees their own hand
        // close all the time: thin red creases read as cuts or veins); no wrinkle lines on the back
        const off = dot(sub(p, joint), f.along) / mm; // millimetres along the finger from the joint
        scale(0.88, 0.8, 0.78, Math.exp(-(off * off) / 14) * smooth(0.1, 0.7, -up) * onFinger * 0.22 * strength);
      }
    }
    // the last phalanx: a nail on its back, a pink pad underneath
    const q = sub(p, f.j3);
    const a = dot(q, f.along) / f.length;
    if (a > -0.1 && a < 1.2 && nearest < 1.9) {
      scale(1.03, 0.9, 0.88, smooth(0.2, 0.75, a) * smooth(0.1, 0.7, -up) * 0.5 * strength);
      // the plate sits where the mesh models it; without one, where a nail would be
      const nail = f.nail ?? { a: 0.72, halfA: 0.24, side: 0, halfSide: 0.6 * f.radius, lift: dot(q, f.back) };
      const e = ((a - nail.a) / (nail.halfA * 0.94)) ** 4 + ((dot(q, f.right) - nail.side) / (nail.halfSide * 0.9)) ** 4;
      // only what faces the back of the finger and lies at the nail's own height: never the pad or the sides
      const onBack = smooth(0.35, 0.65, up) * smooth(4.5 * mm, 2.5 * mm, Math.abs(dot(q, f.back) - nail.lift));
      scale(0.84, 0.72, 0.7, smooth(2.2, 1.2, e) * smooth(0.8, 1.15, e) * smooth(nail.a + nail.halfA * 0.5, nail.a - nail.halfA * 0.3, a) * onBack * 0.35 * strength); // the fold round its base
      const plate = smooth(1.1, 0.82, e) * onBack * strength;
      if (plate > 0.002) {
        const tipward = smooth(nail.a + nail.halfA * 0.62, nail.a + nail.halfA * 0.86, a);
        if (look.nails) {
          mix(hex(look.nails), plate * 0.94); // varnish
        } else {
          mix([255, 232, 222], plate * 0.3); // a bare nail: a little lighter than the skin round it
          mix([255, 248, 242], plate * tipward * 0.55); // and its free edge
        }
        const shine = Math.exp(-(((a - nail.a) / (nail.halfA * 0.55)) ** 2 + ((dot(q, f.right) - nail.side + nail.halfSide * 0.3) / (nail.halfSide * 0.22)) ** 2));
        mix([255, 255, 255], plate * shine * 0.38); // glossier than skin
      }
    }
    // the palm: pinker than the back, with its three folds and the mounds a little redder
    const palm = smooth(0.15, 0.7, -dorsal) * smooth(1.2, 2.0, nearest);
    if (palm > 0.002) {
      const u = dot(sub(p, wrist), toFingers) / reachP;
      const v = dot(sub(p, centre), toIndex) / half;
      scale(1.03, 0.93, 0.92, palm * 0.6 * strength);
      const mound = Math.exp(-(((u - 0.34) / 0.2) ** 2 + ((v - 0.85) / 0.45) ** 2)) + Math.exp(-(((u - 0.36) / 0.22) ** 2 + ((v + 0.95) / 0.35) ** 2)) + 0.7 * Math.exp(-(((u - 0.93) / 0.07) ** 2));
      scale(1.03, 0.88, 0.87, clamp01(mound) * palm * 0.45 * strength);
      let fold = 0;
      for (const line of PALM_LINES) {
        for (let k = 0; k + 1 < line.length; k += 1) {
          const ax = (line[k + 1][0] - line[k][0]) * reachP;
          const ay = (line[k + 1][1] - line[k][1]) * half;
          const px = (u - line[k][0]) * reachP;
          const py = (v - line[k][1]) * half;
          const t = clamp01((px * ax + py * ay) / (ax * ax + ay * ay));
          const d = Math.hypot(px - ax * t, py - ay * t) / mm;
          fold = Math.max(fold, Math.exp(-(d * d) / 22));
        }
      }
      scale(0.9, 0.83, 0.81, fold * palm * 0.16 * strength); // the folds as broad soft hollows, not lines
    }
  };
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    if (!inHand[a] || !inHand[b] || !inHand[c]) continue;
    const xs = [a, b, c].map((v) => uv[v * 2] * BODY_TEXTURE - hand.spot.x);
    const ys = [a, b, c].map((v) => uv[v * 2 + 1] * total - hand.spot.y);
    const area = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(height - 1, Math.ceil(Math.max(...ys))); y += 1) {
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(width - 1, Math.ceil(Math.max(...xs))); x += 1) {
        const b1 = ((x + 0.5 - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (y + 0.5 - ys[0])) / area;
        const b2 = ((xs[1] - xs[0]) * (y + 0.5 - ys[0]) - (x + 0.5 - xs[0]) * (ys[1] - ys[0])) / area;
        const b0 = 1 - b1 - b2;
        if (b0 < -0.3 || b1 < -0.3 || b2 < -0.3 || covered[y * width + x] === 2) continue;
        const inside = b0 >= -0.001 && b1 >= -0.001 && b2 >= -0.001;
        if (!inside && covered[y * width + x]) continue; // a pixel just outside takes the nearest triangle's paint once
        const p = [0, 1, 2].map((k) => position[a * 3 + k] * b0 + position[b * 3 + k] * b1 + position[c * 3 + k] * b2);
        const n = unit([0, 1, 2].map((k) => normal[a * 3 + k] * b0 + normal[b * 3 + k] * b1 + normal[c * 3 + k] * b2));
        const o = (y * width + x) * 3;
        rgb[0] = clean[o];
        rgb[1] = clean[o + 1];
        rgb[2] = clean[o + 2];
        shadeAt(p, n);
        for (let k = 0; k < 3; k += 1) raw[o + k] = rgb[k] < 0 ? 0 : rgb[k] > 255 ? 255 : Math.round(rgb[k]);
        covered[y * width + x] = inside ? 2 : 1;
      }
    }
  }
}

/**
 * What a named look may not change: the skin's own colour (the neck and hands are painted once,
 * with the default look), and what lives outside the face texture (eyes, lashes, the brow mesh).
 * Everything else, the make-up, is the look's.
 */
const LOOK_PINNED = ['skin', 'variation', 'hands', 'nails', 'occlusion', 'iris', 'iris_inner', 'iris_ring', 'iris_scale', 'pupil', 'catchlight', 'brow_strength', 'lash', 'scalp', 'scalp_strength', 'hair_fill', 'lash_strip', 'lash_length', 'lash_flick', 'lid_crease_height', 'form', 'lip_form', 'brow_steady', 'sculpt'];

/**
 * Paints the skin. The body and the hands once; the face once for the default look and once
 * more for every named look in `alts` ({name, look}), returned as [{name, png}] for the caller
 * to write beside the model: the face's shape is one thing, what is painted on it another.
 */
/** What the hair asks of the face paint: its scalp and shade masks, its edge, the colour of its roots (from the folder of the build that has the hair). */
function hairEnv(manifest, buildDir, look) {
  const file = (name) => (name && fs.existsSync(path.join(buildDir, name)) ? path.join(buildDir, name) : null);
  return {
    scalp: file(manifest.scalpMask),
    shade: file(manifest.shadeMask),
    hairEdge: manifest.hairEdge && file(manifest.hairEdge.file) ? { file: file(manifest.hairEdge.file), window: manifest.hairEdge.window, line: manifest.hairEdge.line } : null,
    // generated hair's tint is a multiplier for its own colours, not a colour: the scalp never takes it
    scalpColor: hex(look.scalp ?? (manifest.parts.some((part) => part.generated) ? null : manifest.tints?.hair) ?? '#2a2522').map((v) => v * 0.8),
  };
}

async function paintSkin(document, look, manifest, buildDir, alts = []) {
  const material = document.getRoot().listMaterials().find((m) => m.getName().endsWith('.body'));
  const base = material?.getBaseColorTexture();
  if (!base) return;
  const image = base.getImage();
  const lips = await softChannel(MASKS, 0, 1024, 1.1);
  const socket = await softChannel(MASKS, 1, 1024, 3.2);
  const opening = await softChannel(MASKS, 2, 1024, 1.3);
  const px = await sharp(image).resize(1024, 1024).removeAlpha().blur(3.2).raw().toBuffer();
  // the tone of the open cheek, as photographed
  const mean = [0, 0, 0];
  let count = 0;
  for (let y = 440; y < 620; y += 2) {
    for (let x = 880; x < 915; x += 2) {
      const i = y * 1024 + x;
      if (lips[i] + socket[i] + opening[i] > 0.01) continue;
      for (let c = 0; c < 3; c += 1) mean[c] += px[i * 3 + c];
      count += 1;
    }
  }
  for (let c = 0; c < 3; c += 1) mean[c] /= count;
  const head = nodeMesh(document, 'Head')?.listPrimitives()[0];
  if (head && look.sculpt) sculptFace(head, dabsOf(look.sculpt)); // the small form of nose, lips and chin (face_form.mjs), before anything is read off the head
  const env = {
    image,
    look,
    mean,
    tone: look.skin ? hex(look.skin) : mean,
    ...hairEnv(manifest, buildDir, look),
    slits: head ? faceSlits(head) : null,
    debug: process.env.FACE_DEBUG === 'grid',
  };
  if (look.paint) noteLips(head, nodeMesh(document, 'Head').getExtras()?.targetNames ?? []);
  if (head && look.even_laugh) evenCorners(head, nodeMesh(document, 'Head').getExtras()?.targetNames ?? [], look.even_laugh); // the smile keys without a crease at the corners of the mouth
  if (env.slits?.eye && look.paint) shutLids(head, nodeMesh(document, 'Head').getExtras()?.targetNames ?? [], env.slits);
  if (env.slits?.eye) {
    // the map of the face must be read here, before the head's layout is repacked; every look's brows use it
    if (look.brow_steady > 0) steadyBrow(nodeMesh(document, 'Head'), head, env.slits);
    env.brow = browPaint(head, env.slits.eye, look.brow_shape, null, blinkTravel(nodeMesh(document, 'Head')));
    if (look.brow_paint > 0 && look.brow_rigid !== 0) rigidBrow(nodeMesh(document, 'Head'), head, env.brow);
    env.frontMap = env.brow.map;
    env.browExtent = env.brow.extent;
    env.lid = lidPaint(head, env.slits.eye, env.frontMap, look.lid_crease_height);
    if (!(look.brow_paint > 0)) env.brow = null;
  }
  if (head && (look.form > 0 || look.nose > 0 || look.warmth > 0)) env.form = formPaint(head); // read here too, before the head's layout is repacked
  if (env.slits) {
    const { eye, mouth } = env.slits;
    const at = (p) => p.map((v) => v.toFixed(1)).join(',');
    console.log(`face: eye corners ${at(eye.lo)} and ${at(eye.hi)}, lid top ${Math.min(...eye.upper.map((p) => p[0])).toFixed(1)}, lid bottom ${Math.max(...eye.lower.map((p) => p[0])).toFixed(1)}; mouth corners ${at(mouth.lo)} and ${at(mouth.hi)} (down the face, across it; texels of the 1024 layout)`);
  }
  const S = BODY_TEXTURE;
  const body = await paintSkinWindow(env, S, { left: 0, top: 0, width: S, height: S }, 1);
  const split = head && head.getMaterial() === material;
  const layoutUV = split ? Float32Array.from(head.getAttribute('TEXCOORD_0').getArray()) : null; // the head's UVs in the 1024 layout
  if (split && look.paint) head.setAttribute('_GLOSS', document.createAccessor().setType('SCALAR').setArray(glossOf(head, look)));
  const { rect, moved } = split ? headLayout(head) : {};
  const patches = [];
  const bodyNode = document.getRoot().listNodes().find((node) => node.getName() === 'Body');
  const bodyPrimitive = bodyNode?.getMesh()?.listPrimitives()[0];
  if (moved && bodyPrimitive) {
    // the front of the neck is a small island too, but it is skin on the outside: the one that meets the body
    const key = (p, i) => `${p[i * 3].toFixed(5)},${p[i * 3 + 1].toFixed(5)},${p[i * 3 + 2].toFixed(5)}`;
    const of = bodyPrimitive.getAttribute('POSITION').getArray();
    const edge = new Set();
    for (let i = 0; i < of.length / 3; i += 1) edge.add(key(of, i));
    const at = head.getAttribute('POSITION').getArray();
    for (const entry of moved) entry.outside = entry.island.verts.some((v) => edge.has(key(at, v)));
  }
  let total = S;
  if (look.hands > 0 && bodyPrimitive && bodyNode.getSkin()) {
    // the hands fill half of the first-person view: they get a strip of the texture to themselves, and their own paint
    const hands = findHands(bodyPrimitive, bodyNode.getSkin());
    if (hands.length) {
      total = handLayout(bodyPrimitive, hands);
      for (const hand of hands) {
        const { spot, island } = hand;
        const size = Math.round(1024 * spot.scale);
        const k = size / 1024;
        const win = { left: Math.max(0, Math.round((island.x0 - FACE_PAD / spot.scale) * k)), top: Math.max(0, Math.round((island.y0 - FACE_PAD / spot.scale) * k)), width: spot.w, height: spot.h };
        win.width = Math.min(win.width, size - win.left);
        win.height = Math.min(win.height, size - win.top);
        // hands are photographed paler and pinker than faces: they take the face's tone
        const raw = await paintSkinWindow({ ...env, look: { ...look, variation: look.variation * 0.4 } }, size, win, 1);
        paintHand(raw, win.width, win.height, bodyPrimitive, hand, look, total);
        patches.push({ input: raw, raw: { width: win.width, height: win.height, channels: 3 }, left: spot.x, top: spot.y });
      }
      console.log(`hands: ${hands.map((h) => h.side).join(' and ')} at ${hands[0].spot.scale.toFixed(2)}x the body's density; wrist to middle fingertip ${(hands[0].length * 1000).toFixed(0)} mm; nails found on ${hands.reduce((n, h) => n + h.fingers.filter((f) => f.nail).length, 0)} of ${hands.length * 5} fingers`);
    } else {
      console.log('hands: not found; left as they are');
    }
  }
  const skinTone = { r: Math.round(env.tone[0]), g: Math.round(env.tone[1]), b: Math.round(env.tone[2]) };
  const grown = await sharp(body, { raw: { width: S, height: S, channels: 3 } }).extend({ bottom: total - S, background: skinTone }).png().toBuffer();
  base.setImage(await sharp(grown).composite(patches).png().toBuffer()).setMimeType('image/png');
  material.setNormalTexture(null);
  if (!split) return [];

  // the face, denser: lips, lids and lash lines stay sharp in a close-up
  const density = FACE_WIDTH / rect.w; // pixels per texel of the 1024 layout
  const width = FACE_WIDTH;
  const height = Math.round(rect.h * density);
  const full = Math.round(1024 * density);
  const eyes = env.slits?.eye && env.browExtent ? eyeIslands(head, layoutUV, env.slits.eye, env.browExtent, width, height, density) : { islands: [], strip: 0 };
  let tile = null;
  if (eyes.strip && look.lash_strip > 0) {
    const right = Math.max(...eyes.islands.map((island) => island.x + island.w));
    const spare = width - right - LASH_TILE.w;
    if (spare >= 16 && eyes.strip >= LASH_TILE.h + 32) {
      // in the middle of the strip's free end, with clear texture all round it: the small mip levels must not bleed skin into the lashes
      tile = { ...LASH_TILE, x: right + Math.floor(spare / 2), y: height + Math.floor((eyes.strip - LASH_TILE.h) / 2), clear: right + 4 };
      const headMesh = nodeMesh(document, 'Head');
      const names = headMesh.getExtras()?.targetNames ?? [];
      const count = head.getAttribute('POSITION').getCount();
      const blinkY = new Float32Array(count); // how far a blink brings each vertex down (negative: down)
      for (const name of ['eyeBlinkLeft', 'eyeBlinkRight']) {
        const delta = head.listTargets()[names.indexOf(name)]?.getAttribute('POSITION')?.getArray();
        if (delta) for (let v = 0; v < count; v += 1) blinkY[v] = Math.min(blinkY[v], delta[v * 3 + 1]);
      }
      if (!lashFringe(head, env.slits, look.lash_length, tile, width, height + eyes.strip, blinkY, look.lash_flick, look.paint ? { rise: look.lash_rise ?? 0.45, names } : null)) tile = null;
    } else {
      console.log('lashes: no room for their tile beside the eye islands; the lash mesh stays');
    }
  }
  if (tile) manifest.lashes = 'fringe';
  else delete manifest.lashes;
  const eyeMesh = nodeMesh(document, 'Eyes')?.listPrimitives()[0];
  if (eyeMesh && env.slits?.eye) {
    // for the lid's shadow on the eyeball: where the upper lid's edge lies over the eye's middle, open and shut, in eye radii
    const at = eyeMesh.getAttribute('POSITION').getArray();
    let lo = Infinity;
    let hi = -Infinity;
    for (let v = 0; v < at.length / 3; v += 1) {
      if (at[v * 3] <= 0) continue;
      lo = Math.min(lo, at[v * 3 + 1]);
      hi = Math.max(hi, at[v * 3 + 1]);
    }
    const radius = (hi - lo) / 2;
    const middle = (hi + lo) / 2;
    const headMesh = nodeMesh(document, 'Head');
    const names = headMesh.getExtras()?.targetNames ?? [];
    const blink = head.listTargets()[names.indexOf('eyeBlinkLeft')]?.getAttribute('POSITION')?.getArray();
    const blinkOther = head.listTargets()[names.indexOf('eyeBlinkRight')]?.getAttribute('POSITION')?.getArray();
    const p = head.getAttribute('POSITION').getArray();
    let top = null;
    for (const q of env.slits.eye.upper) if (top === null || p[q[2] * 3 + 1] > p[top * 3 + 1]) top = q[2];
    const open = (p[top * 3 + 1] - middle) / radius;
    const fall = Math.min(blink?.[top * 3 + 1] ?? 0, blinkOther?.[top * 3 + 1] ?? 0);
    manifest.eyes = { radius: Number(radius.toFixed(5)), lid: [Number(open.toFixed(3)), Number((open + fall / radius).toFixed(3))] };
    console.log(`eyes: radius ${(radius * 1000).toFixed(1)} mm; the upper lid's edge ${open.toFixed(2)} radii above the middle when open, ${(open + fall / radius).toFixed(2)} when shut`);
  }
  const faceWith = async (env) => {
    const face = await paintSkinWindow(env, full, { left: Math.round(rect.x * density), top: Math.round(rect.y * density), width, height }, 0.45);
    const patches = [];
    for (const { island, x, y, w, h, shrink, tris, outside } of moved) {
      const size = Math.round(1024 * density * shrink);
      const k = size / 1024;
      const win = { left: Math.max(0, Math.round((island.x0 - FACE_PAD / shrink) * k)), top: Math.max(0, Math.round((island.y0 - FACE_PAD / shrink) * k)), width: Math.round(w * density), height: Math.round(h * density) };
      win.width = Math.min(win.width, size - win.left);
      win.height = Math.min(win.height, size - win.top);
      const raw = await paintSkinWindow(env, size, win, 1);
      // the linings of mouth and nose: dark and red, or the open mouth glows pink behind the teeth
      // They darken with depth from their own edge: where a lining joins the lips or the nostril's rim it
      // stays the skin's colour, or the corners of the mouth show as dark dots
      const socket = island.x1 < 200; // round the eyeball: seen past the inner corner of a large eye, where flesh belongs
      const lining = Math.max(env.look.lining ?? 1, socket ? 0.8 : 0);
      const cool = socket ? 0.95 : 0.74; // the mouth's lining is red; round the eyeball red reads as crying
      if (lining < 1 && !outside) {
        const depth = islandDepth(tris, k, win);
        const reach = Math.max(4, 0.16 * Math.min(win.width, win.height));
        for (let i = 0; i < depth.length; i += 1) {
          const t = smooth(1, reach, depth[i]);
          if (t <= 0) continue;
          raw[i * 3] = Math.round(raw[i * 3] * (1 + (lining - 1) * t));
          raw[i * 3 + 1] = Math.round(raw[i * 3 + 1] * (1 + (lining * cool - 1) * t));
          raw[i * 3 + 2] = Math.round(raw[i * 3 + 2] * (1 + (lining * cool - 1) * t));
        }
      }
      patches.push({ input: raw, raw: { width: win.width, height: win.height, channels: 3 }, left: Math.round(x * density), top: Math.round(y * density) });
    }
    const main = await sharp(face, { raw: { width, height, channels: 3 } }).composite(patches).png().toBuffer();
    if (!eyes.strip) return main;
    const dense = [];
    for (const island of eyes.islands) {
      // painted with a margin and cut back: the painter's blurs would otherwise smear the window's own edge inwards
      const margin = Math.ceil(16 * island.k);
      const win = { left: island.left - margin, top: island.top - margin, width: island.w + 2 * margin, height: island.h + 2 * margin };
      const raw = await paintSkinWindow(env, island.size, win, 0.45);
      const cut = await sharp(raw, { raw: { width: win.width, height: win.height, channels: 3 } }).extract({ left: margin, top: margin, width: island.w, height: island.h }).raw().toBuffer();
      dense.push({ input: cut, raw: { width: island.w, height: island.h, channels: 3 }, left: island.x, top: height });
    }
    const grown = await sharp(main).extend({ bottom: eyes.strip, background: skinTone }).png().toBuffer();
    const flat = await sharp(grown).composite(dense).png().toBuffer();
    if (!tile) return flat;
    // the lashes' tile: the free end of the strip turns clear, in the lashes' colour, and the tile's alpha draws the hairs
    const { data, info } = await sharp(flat).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const colour = process.env.LASH_DEBUG ? [255, 0, 0] : hex(env.look.lash); // LASH_DEBUG=solid: the fringe as a red card
    for (let y = height; y < info.height; y += 1) {
      for (let x = tile.clear; x < info.width; x += 1) {
        const i = (y * info.width + x) * 4;
        data[i] = colour[0];
        data[i + 1] = colour[1];
        data[i + 2] = colour[2];
        data[i + 3] = 0;
      }
    }
    const alpha = env.look.paint ? lashes(LASH_TILE, env.look.lash_strength) : lashTile(env.look.lash_strength);
    for (let y = 0; y < tile.h; y += 1) {
      for (let x = 0; x < tile.w; x += 1) data[((tile.y + y) * info.width + tile.x + x) * 4 + 3] = Math.round(255 * clamp01(alpha[y * tile.w + x]));
    }
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  };
  const png = await faceWith(env);
  console.log(`face texture ${width}x${height}, ${density.toFixed(2)}x the body's density; small islands at ${moved.map((m) => `${m.shrink.toFixed(2)} (${Math.round(m.w * density)}x${Math.round(m.h * density)} px, ${m.tris.length} triangles${m.outside ? ', the front of the neck' : ''})`).join(', ')}`);
  const texture = document.createTexture('face').setImage(png).setMimeType('image/png');
  head.setMaterial(material.clone().setName(material.getName().replace(/\.body$/, '.face')).setBaseColorTexture(texture));
  if (tile) head.getMaterial().setAlphaMode('MASK').setAlphaCutoff(0.25);
  const faces = [];
  for (const alt of alts) {
    const other = { ...env, ...(alt.env ?? {}), look: alt.look, brow: env.slits?.eye && alt.look.brow_paint > 0 ? browPaint(head, env.slits.eye, alt.look.brow_shape, env.frontMap) : null };
    faces.push({ name: alt.name, png: await faceWith(other) });
  }
  return faces;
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
async function paintEyes(document, look, turned = 0) {
  const mesh = nodeMesh(document, 'Eyes');
  const material = mesh?.listPrimitives()[0]?.getMaterial();
  const base = material?.getBaseColorTexture();
  if (!base) return;
  const S = PART_TEXTURE;
  const source = await sharp(base.getImage()).resize(S, S).ensureAlpha().raw().toBuffer();
  const alphaAt = (u, v) => source[(Math.min(S - 1, Math.max(0, Math.round(v * S))) * S + Math.min(S - 1, Math.max(0, Math.round(u * S)))) * 4 + 3] / 255;
  const frames = eyeFrames(mesh, alphaAt, turned);
  if (!frames.length) return;
  const R = 0.115 * look.iris_scale; // iris radius in uv; 0.115 is the stock texture's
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
      const ex = (du * frame.right[0] + dv * frame.right[1]) / R;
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

/** Brows and lashes: single hairs alias and read as scratches; one soft shape reads as a brow. */
async function paintStrands(document, nodeName, color, strength, sigma, gain, floor = 0) {
  const material = nodeMesh(document, nodeName)?.listPrimitives()[0]?.getMaterial();
  const base = material?.getBaseColorTexture();
  if (!base) return;
  const S = PART_TEXTURE;
  const alpha = await softChannel(await sharp(base.getImage()).resize(S, S).ensureAlpha().png().toBuffer(), 3, S, sigma);
  const rgb = hex(color);
  const out = Buffer.alloc(S * S * 4);
  for (let i = 0; i < S * S; i += 1) {
    out[i * 4] = rgb[0];
    out[i * 4 + 1] = rgb[1];
    out[i * 4 + 2] = rgb[2];
    out[i * 4 + 3] = Math.round(255 * clamp01((alpha[i] - floor) * gain) * strength);
  }
  const png = await sharp(out, { raw: { width: S, height: S, channels: 4 } }).png().toBuffer();
  base.setImage(png).setMimeType('image/png');
}

/** Teeth: one clean ivory row. Photographed teeth (stains, dark gaps) read as fangs in a small mouth. */
async function paintTeeth(document) {
  const material = nodeMesh(document, 'Teeth')?.listPrimitives()[0]?.getMaterial();
  const base = material?.getBaseColorTexture();
  if (!base) return;
  const S = PART_TEXTURE;
  const px = await sharp(base.getImage()).resize(S, S).removeAlpha().blur(2.5).raw().toBuffer();
  const shade = await sharp(base.getImage()).resize(S, S).removeAlpha().greyscale().blur(7).raw().toBuffer();
  const out = Buffer.alloc(S * S * 3);
  for (let i = 0; i < S * S; i += 1) {
    const r = px[i * 3];
    const g = px[i * 3 + 1];
    const b = px[i * 3 + 2];
    const high = Math.max(r, g, b);
    const saturation = high > 0 ? (high - Math.min(r, g, b)) / high : 0;
    const tooth = smooth(0.38, 0.16, saturation) * smooth(18, 60, high); // grey and not background
    const light = 0.86 + 0.14 * Math.min(1, shade[i] / 170);
    const ivory = [240 * light, 234 * light, 222 * light];
    out[i * 3] = Math.round(r + (ivory[0] - r) * tooth);
    out[i * 3 + 1] = Math.round(g + (ivory[1] - g) * tooth);
    out[i * 3 + 2] = Math.round(b + (ivory[2] - b) * tooth);
  }
  const png = await sharp(out, { raw: { width: S, height: S, channels: 3 } }).png().toBuffer();
  base.setImage(png).setMimeType('image/png');
}

/** Hair: keep the strands as light and dark, drop the photographed colour; the spec's tint is the colour. */
async function neutralHair(document, look, manifest) {
  const fill = Math.round(look.hair_fill ?? 0);
  const streaks = look.hair_streaks?.painted ? look.hair_streaks : null;
  const base = hex(manifest.tints?.hair ?? '#3a3030');
  const streak = streaks ? hex(streaks.color) : base;
  // the client multiplies by one tint: it becomes the lighter colour, and the texture carries the darker one's share
  const top = [0, 1, 2].map((c) => Math.max(base[c], streak[c], 1));
  for (const material of document.getRoot().listMaterials()) {
    const texture = material.getBaseColorTexture();
    if (!texture) continue;
    const { data, info } = await sharp(texture.getImage()).resize(PART_TEXTURE, PART_TEXTURE).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height } = info;
    const count = width * height;
    let sum = 0;
    let weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] / 255;
      sum += (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) * a;
      weight += a;
    }
    const mean = sum / Math.max(1, weight);
    const blurred = async (values, sigma) => {
      const bytes = Buffer.alloc(count);
      for (let i = 0; i < count; i += 1) bytes[i] = Math.max(0, Math.min(255, Math.round(values[i] * 255)));
      const out = await sharp(bytes, { raw: { width, height, channels: 1 } }).blur(sigma).raw().toBuffer({ resolveWithObject: true });
      const step = out.info.channels; // sharp may hand one channel back as three
      const values01 = new Float32Array(count);
      for (let i = 0; i < count; i += 1) values01[i] = out.data[i * step] / 255;
      return values01;
    };
    let alpha = new Float32Array(count);
    const lum = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      alpha[i] = data[i * 4 + 3] / 255;
      lum[i] = Math.min(1, (0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2]) / mean / 2);
    }
    // past the cut-out the source is black: the hair's own colour is carried outwards, so an edge
    // that is moved (or seen from afar, through the smaller mip levels) has no dark rim
    const spreadLum = await blurred(lum.map((v, i) => v * alpha[i]), 7);
    const spreadAlpha = await blurred(alpha, 7);
    for (let i = 0; i < count; i += 1) if (alpha[i] < 0.6) lum[i] = spreadAlpha[i] > 0.02 ? spreadLum[i] / spreadAlpha[i] : 0.5;
    if (fill > 0) {
      // a ragged edge made whole: the cut-out grows by `fill` texels and shrinks back by as many, which
      // closes every notch narrower than twice that and leaves the outline otherwise where it was
      for (const pick of [Math.max, Math.min]) {
        for (const [step, limit] of [[1, width], [width, height]]) {
          const next = new Float32Array(count);
          for (let i = 0; i < count; i += 1) {
            const at = step === 1 ? i % width : Math.floor(i / width);
            let best = alpha[i];
            for (let d = -Math.min(fill, at); d <= Math.min(fill, limit - 1 - at); d += 1) best = pick(best, alpha[i + d * step]);
            next[i] = best;
          }
          alpha = next;
        }
      }
    }
    // single strands at the edge alias into spikes: blur the cut-out so locks end in one clean shape
    const soft = await blurred(alpha, 3.4);
    let lockMask = null;
    if (streaks) {
      const primitive = document.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives()).find((p) => p.getMaterial() === material);
      if (primitive) lockMask = await blurred(streakMask(primitive, width, height, streaks), 1.3);
    }
    for (let i = 0; i < count; i += 1) {
      const value = Math.min(1, Math.max(0.3, 0.74 * (1 + (lum[i] * 2 - 1) * 0.9)));
      const w = lockMask ? lockMask[i] : 0;
      for (let c = 0; c < 3; c += 1) {
        const share = (base[c] + (streak[c] - base[c]) * w) / top[c];
        data[i * 4 + c] = Math.round(255 * value * (streaks ? share : 1));
      }
      data[i * 4 + 3] = Math.round(255 * smooth(0.22, 0.5, soft[i]));
    }
    const png = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
    texture.setImage(png).setMimeType('image/png');
  }
  if (streaks) {
    manifest.tints = { ...manifest.tints, hair: '#' + top.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('') };
    console.log('hair colours: streaks painted along the locks');
  }
  if (fill > 0) console.log(`hair edge: notches up to ${2 * fill} texels wide closed`);
}

/**
 * Dyed streaks for hair that is one solid piece, as a mask over its texture. Hair hangs from the
 * crown, so a streak is a narrow band of bearing round the head's upright axis: it runs with the
 * hair down any cut that falls from the crown. `share` of the way round is streaked, in bands
 * `width` degrees wide; they begin a little below the crown, where dyed hair has grown out.
 */
function streakMask(primitive, width, height, streaks) {
  const position = primitive.getAttribute('POSITION').getArray();
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const index = primitive.getIndices().getArray();
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) {
    for (let c = 0; c < 3; c += 1) {
      lo[c] = Math.min(lo[c], position[i + c]);
      hi[c] = Math.max(hi[c], position[i + c]);
    }
  }
  const centre = [(lo[0] + hi[0]) / 2, 0, (lo[2] + hi[2]) / 2];
  const wide = streaks.width ?? 8;
  const bands = Math.max(1, Math.round((Math.max(0.03, Math.min(0.9, streaks.share ?? 0.2)) * 360) / wide));
  // spread round the head by the golden angle: no two streaks side by side, none mirrored
  const at = Array.from({ length: bands }, (_, k) => ((k * 137.508 + (streaks.turn ?? 20)) % 360) - 180);
  const mask = new Float32Array(width * height);
  for (let i = 0; i < index.length; i += 3) {
    const v = [index[i], index[i + 1], index[i + 2]];
    const x = v.map((n) => uv[n * 2] * width - 0.5);
    const y = v.map((n) => uv[n * 2 + 1] * height - 0.5);
    const area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
    if (Math.abs(area) < 1e-9) continue;
    for (let py = Math.max(0, Math.floor(Math.min(...y))); py <= Math.min(height - 1, Math.ceil(Math.max(...y))); py += 1) {
      for (let px = Math.max(0, Math.floor(Math.min(...x))); px <= Math.min(width - 1, Math.ceil(Math.max(...x))); px += 1) {
        const b0 = ((x[1] - px) * (y[2] - py) - (x[2] - px) * (y[1] - py)) / area;
        const b1 = ((x[2] - px) * (y[0] - py) - (x[0] - px) * (y[2] - py)) / area;
        const b2 = 1 - b0 - b1;
        if (b0 < -0.02 || b1 < -0.02 || b2 < -0.02) continue;
        const p = [0, 1, 2].map((c) => b0 * position[v[0] * 3 + c] + b1 * position[v[1] * 3 + c] + b2 * position[v[2] * 3 + c]);
        const bearing = (Math.atan2(p[0] - centre[0], p[2] - centre[2]) * 180) / Math.PI;
        let w = 0;
        for (const a of at) {
          const d = Math.abs(((bearing - a + 540) % 360) - 180);
          w = Math.max(w, smooth(wide / 2, wide / 2 - 2, d));
        }
        // near the upright axis every bearing meets: the streaks begin where the bands have room
        const out = Math.hypot(p[0] - centre[0], p[2] - centre[2]);
        mask[py * width + px] = w * smooth(0.025, 0.06, out) * smooth(hi[1] - 0.012, hi[1] - 0.04, p[1]);
      }
    }
  }
  return mask;
}

const linear = (c) => (c / 255) ** 2.2;

/**
 * Dyed streaks and tips. A tint is one colour for the whole part, so the second colour goes
 * into vertex colours: whole locks for streaks (`look.hair_streaks: { color, share }`; with
 * `painted: true` they are painted into the texture instead, for hair that is one solid piece), the
 * lower part of the hair for tips (`look.hair_tips: { color, from }`, from = 0 top .. 1 bottom).
 * The public tint becomes the lightest of the colours and the vertex colours scale it down.
 */
function colourHair(document, look, manifest) {
  const streaks = look.hair_streaks?.painted ? null : look.hair_streaks;
  const tips = look.hair_tips;
  if (!streaks && !tips) return;
  const base = hex(manifest.tints?.hair ?? '#3a3030').map(linear);
  const streak = streaks ? hex(streaks.color).map(linear) : base;
  const tip = tips ? hex(tips.color).map(linear) : base;
  const top = [0, 1, 2].map((c) => Math.max(base[c], streak[c], tip[c], 1e-4));
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION').getArray();
      const index = primitive.getIndices().getArray();
      const count = position.length / 3;
      // locks: pieces of the mesh, with vertices at the same place counted as one
      const first = new Map();
      const parent = new Int32Array(count);
      for (let i = 0; i < count; i += 1) {
        const key = `${Math.round(position[i * 3] * 2e4)},${Math.round(position[i * 3 + 1] * 2e4)},${Math.round(position[i * 3 + 2] * 2e4)}`;
        if (!first.has(key)) first.set(key, i);
        parent[i] = first.get(key);
      }
      const find = (a) => {
        while (parent[a] !== a) {
          parent[a] = parent[parent[a]];
          a = parent[a];
        }
        return a;
      };
      for (let i = 0; i < index.length; i += 3) {
        const a = find(index[i]);
        parent[find(index[i + 1])] = a;
        parent[find(index[i + 2])] = a;
      }
      let low = Infinity;
      let high = -Infinity;
      for (let i = 0; i < count; i += 1) {
        low = Math.min(low, position[i * 3 + 1]);
        high = Math.max(high, position[i * 3 + 1]);
      }
      const roots = [...new Set(Array.from({ length: count }, (_, i) => find(i)))];
      // every n-th lock, so the streaks spread evenly whatever order the locks come in
      const picked = new Set();
      if (streaks && roots.length >= 6) {
        const step = 1 / Math.max(0.05, Math.min(1, streaks.share ?? 0.3));
        for (let n = step / 2; n < roots.length; n += step) picked.add(roots[Math.floor(n)]);
      }
      const colour = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        const from = picked.has(find(i)) ? streak : base;
        const down = (high - position[i * 3 + 1]) / Math.max(1e-6, high - low);
        const w = tips ? smooth(tips.from ?? 0.55, Math.min(1, (tips.from ?? 0.55) + 0.3), down) : 0;
        for (let c = 0; c < 3; c += 1) colour[i * 3 + c] = (from[c] + (tip[c] - from[c]) * w) / top[c];
      }
      primitive.setAttribute('COLOR_0', document.createAccessor().setType('VEC3').setArray(colour));
      console.log(`hair colours: ${picked.size} of ${roots.length} locks streaked${tips ? ', tips dyed' : ''}`);
    }
  }
  manifest.tints = { ...manifest.tints, hair: '#' + top.map((v) => Math.round(255 * v ** (1 / 2.2)).toString(16).padStart(2, '0')).join('') };
}

/**
 * A dye replaces a garment's colour outright (a tint can only darken it): light and shade stay,
 * the hue goes. `"#rrggbb"`, or `{ color, flat: true }` to drop the texture altogether, print and all.
 */
// No cloth is lighter than about #f0f0f0: under the one hard lamp a whiter shirt burns out to a blank shape.
// Dyes are capped here; what a garment's own texture brings is capped by the client's garment shader.
const WHITE_CAP = 240;
const capWhite = (rgb) => {
  const most = Math.max(...rgb);
  return most > WHITE_CAP ? rgb.map((v) => (v * WHITE_CAP) / most) : rgb;
};

/**
 * A painted brow is skin. Where an expression squeezes that skin from above and below (brows down, eyes wide: the
 * accusing face), the brow thinned to a line. So across its thickness the brow's band moves as one: every vertex
 * under the paint takes the move the band makes at its place along the brow (the band's own moves averaged in
 * slices from the nose outwards), and the squeeze is left to the bare skin above and below. Along its length the
 * band still bends, so the inner end can rise or sink alone. The blink keys are steadyBrow's.
 */
function rigidBrow(mesh, head, brow, slices = 7) {
  const names = mesh.getExtras()?.targetNames ?? [];
  const layout = head.getAttribute('TEXCOORD_0').getArray();
  const position = head.getAttribute('POSITION').getArray();
  const count = position.length / 3;
  const own = new Float32Array(count);
  let lo = Infinity;
  let hi = -Infinity;
  for (let v = 0; v < count; v += 1) {
    const u = layout[v * 2] * 1024;
    const side = Math.abs(layout[v * 2 + 1] * 1024 - MID);
    if (!(u > brow.u0 && u < brow.u1 && side > brow.s0 && side < brow.s1)) continue;
    own[v] = smooth(0.04, 0.3, brow.at(u, side));
    if (own[v] > 0.5) {
      lo = Math.min(lo, Math.abs(position[v * 3]));
      hi = Math.max(hi, Math.abs(position[v * 3]));
    }
  }
  if (!(hi > lo)) return;
  // the band's neighbours follow it part of the way, so that the squeeze does not start in a crease at its edge
  const weight = Float32Array.from(own);
  const index = head.getIndices().getArray();
  for (let t = 0; t < index.length; t += 3) {
    const most = Math.max(own[index[t]], own[index[t + 1]], own[index[t + 2]]);
    for (let n = 0; n < 3; n += 1) weight[index[t + n]] = Math.max(weight[index[t + n]], 0.5 * most);
  }
  let moved = 0;
  let keys = 0;
  for (const [k, target] of head.listTargets().entries()) {
    const name = names[k] ?? '';
    if (/^eyeBlink/.test(name)) continue;
    const delta = target.getAttribute('POSITION');
    if (!delta) continue;
    const d = delta.getArray();
    let touched = false;
    for (const sign of [1, -1]) {
      const sum = new Float64Array(slices * 4);
      for (let v = 0; v < count; v += 1) {
        if (own[v] <= 0 || position[v * 3] * sign <= 0) continue;
        const at = Math.min(slices - 1, Math.max(0, Math.floor(((Math.abs(position[v * 3]) - lo) / (hi - lo)) * slices)));
        for (let c = 0; c < 3; c += 1) sum[at * 4 + c] += own[v] * d[v * 3 + c];
        sum[at * 4 + 3] += own[v];
      }
      let most = 0;
      for (let i = 0; i < slices; i += 1) if (sum[i * 4 + 3] > 0) most = Math.max(most, Math.hypot(sum[i * 4], sum[i * 4 + 1], sum[i * 4 + 2]) / sum[i * 4 + 3]);
      if (most < 1e-5) continue; // this key does not move this brow
      const band = (x, c) => {
        // the band's move at a place along it: between the middles of the two nearest slices that hold vertices
        const f = ((x - lo) / (hi - lo)) * slices - 0.5;
        let a = Math.min(slices - 1, Math.max(0, Math.floor(f)));
        let b = Math.min(slices - 1, a + 1);
        while (a > 0 && sum[a * 4 + 3] === 0) a -= 1;
        while (b < slices - 1 && sum[b * 4 + 3] === 0) b += 1;
        const va = sum[a * 4 + 3] > 0 ? sum[a * 4 + c] / sum[a * 4 + 3] : null;
        const vb = sum[b * 4 + 3] > 0 ? sum[b * 4 + c] / sum[b * 4 + 3] : null;
        if (va === null) return vb ?? 0;
        if (vb === null || a === b) return va;
        return va + (vb - va) * Math.min(1, Math.max(0, (f - a) / (b - a)));
      };
      for (let v = 0; v < count; v += 1) {
        if (weight[v] <= 0 || position[v * 3] * sign <= 0) continue;
        const x = Math.abs(position[v * 3]);
        for (let c = 0; c < 3; c += 1) d[v * 3 + c] += (band(x, c) - d[v * 3 + c]) * weight[v];
        moved += 1;
        touched = true;
      }
    }
    if (touched) {
      delta.setArray(d);
      keys += 1;
    }
  }
  console.log(`brows: the painted band moves as one across its thickness in ${keys} shape keys (${moved} vertex moves)`);
}

/**
 * A garment dyed part by part: the build wrote one linear colour per vertex as `_DYE`. It becomes the vertex
 * colour (the occlusion is multiplied into it later) over a flat white material: one material, one draw call.
 */
function dyeParts(document) {
  const cap = ((WHITE_CAP / 255 + 0.055) / 1.055) ** 2.4;
  let found = false;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const dye = primitive.getAttribute('_DYE');
      if (!dye) continue;
      const colour = Float32Array.from(dye.getArray());
      for (let i = 0; i < colour.length; i += 3) {
        const most = Math.max(colour[i], colour[i + 1], colour[i + 2]);
        if (most > cap) for (let c = 0; c < 3; c += 1) colour[i + c] *= cap / most;
      }
      primitive.setAttribute('COLOR_0', document.createAccessor().setType('VEC3').setArray(colour));
      primitive.setAttribute('_DYE', null);
      found = true;
    }
  }
  if (found) for (const material of document.getRoot().listMaterials()) material.setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(null).setNormalTexture(null);
  return found;
}

/**
 * A garment dyed part by part with its texture kept: inside the texture area of each dyed part (the triangles whose
 * three vertices carry that part's `_DYE`) the texture takes the dye's colour and keeps its own light and dark, as
 * a whole-garment dye does. A part the spec does not name is marked -1 by the build and stays as it is.
 */
async function dyePartsTextured(document) {
  let found = false;
  const images = new Map(); // texture -> {data, info, groups: Map(colour key -> {dye, mask})}
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const dye = primitive.getAttribute('_DYE');
      const texture = primitive.getMaterial()?.getBaseColorTexture();
      const uv = primitive.getAttribute('TEXCOORD_0');
      if (!dye) continue;
      found = true;
      const colour = dye.getArray();
      const index = primitive.getIndices()?.getArray();
      primitive.setAttribute('_DYE', null);
      if (!texture || !uv || !index) continue;
      if (!images.has(texture)) {
        const { data, info } = await sharp(texture.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        images.set(texture, { data, info, groups: new Map() });
      }
      const image = images.get(texture);
      const { width, height } = image.info;
      const at = uv.getArray();
      const key = (i) => `${colour[i * 3].toFixed(4)},${colour[i * 3 + 1].toFixed(4)},${colour[i * 3 + 2].toFixed(4)}`;
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
        if (colour[a * 3] < 0 || key(a) !== key(b) || key(a) !== key(c)) continue;
        if (!image.groups.has(key(a))) image.groups.set(key(a), { dye: [colour[a * 3], colour[a * 3 + 1], colour[a * 3 + 2]], mask: new Uint8Array(width * height) });
        const mask = image.groups.get(key(a)).mask;
        const wrap = (v) => v - Math.floor(v);
        const p = [a, b, c].map((i) => [wrap(at[i * 2]) * width, wrap(at[i * 2 + 1]) * height]);
        const pad = 2.5; // texels round each triangle: the island's edge must not keep the old colour
        const x0 = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0]) - pad));
        const x1 = Math.min(width - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0]) + pad));
        const y0 = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1]) - pad));
        const y1 = Math.min(height - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1]) + pad));
        const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
        if (Math.abs(area) < 1e-9) continue;
        const edge = (i, j, x, y) => ((p[j][0] - p[i][0]) * (y - p[i][1]) - (p[j][1] - p[i][1]) * (x - p[i][0])) / Math.hypot(p[j][0] - p[i][0], p[j][1] - p[i][1]) * Math.sign(area);
        for (let y = y0; y <= y1; y += 1) {
          for (let x = x0; x <= x1; x += 1) {
            if (edge(0, 1, x + 0.5, y + 0.5) > -pad && edge(1, 2, x + 0.5, y + 0.5) > -pad && edge(2, 0, x + 0.5, y + 0.5) > -pad) mask[y * width + x] = 1;
          }
        }
      }
    }
  }
  const srgb = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  for (const [texture, { data, info, groups }] of images) {
    for (const { dye, mask } of groups.values()) {
      const colour = capWhite(dye.map((v) => Math.round(srgb(Math.max(0, v)))));
      let sum = 0;
      let count = 0;
      const light = (i) => 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2];
      for (let i = 0; i < mask.length; i += 1) if (mask[i]) { sum += light(i); count += 1; }
      const mean = Math.max(1, sum / Math.max(1, count));
      for (let i = 0; i < mask.length; i += 1) {
        if (!mask[i]) continue;
        const share = Math.min(1.3, light(i) / mean) ** 0.85;
        for (let c = 0; c < 3; c += 1) data[i * 4 + c] = Math.min(255, Math.round(colour[c] * share));
      }
    }
    texture.setImage(await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()).setMimeType('image/png');
  }
  return found;
}

const SURFACE_CLASSES = ['cloth', 'leather', 'satin', 'velvet', 'metal', 'fur', 'sheer', 'sequin'];

/**
 * How each material takes light, written into the material itself (`extras.surface`, which the client reads):
 * {class, roughness?, env?, lit?, base?, tint?, skin?}. `surfaces` names a class per slot ("dress", or "slot:dress"),
 * per material (by its name, as the scripted pieces do: "outfit_gold"), or per material of a slot
 * ({"props": {"gold": "metal"}}); a part the build gave a class of its own is a material named <material>@<class>.
 */
function applySurfaces(document, slot, surfaces, look) {
  const whole = surfaces?.[`slot:${slot}`] ?? surfaces?.[slot];
  const named = (value) => (typeof value === 'string' ? { class: value } : value);
  const set = [];
  for (const material of document.getRoot().listMaterials()) {
    const name = material.getName();
    let surface = whole && (typeof whole === 'string' || whole.class) ? named(whole) : null;
    const own = /@([a-z]+)(\.\d+)?$/.exec(name);
    if (own) surface = { class: own[1] };
    const short = name.replace(/@[a-z]+(\.\d+)?$/, '');
    const direct = surfaces?.[short] ?? (whole && typeof whole === 'object' && !whole.class ? (whole[short] ?? whole[short.replace(/^outfit_/, '')]) : undefined);
    if (direct) surface = named(direct);
    if (!surface) continue;
    if (!SURFACE_CLASSES.includes(surface.class)) {
      console.warn(`${slot}: material ${name} asks for the surface "${surface.class}", which is not one of ${SURFACE_CLASSES.join(', ')}`);
      continue;
    }
    // stockings show the wearer's skin through them: the client mixes the two by the viewing angle
    if (surface.class === 'sheer') surface = { ...surface, skin: look.skin ?? '#e8c4a8' };
    material.setExtras({ ...material.getExtras(), surface });
    set.push(`${short} ${surface.class}`);
  }
  if (set.length) console.log(`${slot}: surfaces: ${set.join(', ')}`);
}

/**
 * Clear lenses are not drawn at all (the client cuts them out by their alpha anyway). Left in, stray pixels where two
 * of their triangles meet pass the cut: specks all over a face seen through its glasses.
 */
async function dropLenses(document) {
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const map = primitive.getMaterial()?.getBaseColorTexture()?.getImage();
      const uv = primitive.getAttribute('TEXCOORD_0')?.getArray();
      const indices = primitive.getIndices();
      if (!map || !uv || !indices) continue;
      const { data, info } = await sharp(map).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const wrap = (v) => v - Math.floor(v);
      const alpha = (u, v) => data[(Math.min(info.height - 1, Math.floor(wrap(v) * info.height)) * info.width + Math.min(info.width - 1, Math.floor(wrap(u) * info.width))) * 4 + 3];
      const index = indices.getArray();
      const keep = [];
      for (let t = 0; t < index.length; t += 3) {
        const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
        const u = (uv[a * 2] + uv[b * 2] + uv[c * 2]) / 3;
        const v = (uv[a * 2 + 1] + uv[b * 2 + 1] + uv[c * 2 + 1]) / 3;
        // the middle and three points towards the corners: a lens whose edge is painted as a rim keeps its rim
        const most = Math.max(alpha(u, v), ...[a, b, c].map((i) => alpha(0.3 * u + 0.7 * uv[i * 2], 0.3 * v + 0.7 * uv[i * 2 + 1])));
        if (most >= 0.85 * 255) keep.push(a, b, c);
      }
      if (keep.length === index.length || !keep.length) continue;
      console.log(`eyewear: ${(index.length - keep.length) / 3} of ${index.length / 3} triangles are clear lens, dropped`);
      primitive.setIndices(document.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)).setBuffer(indices.getBuffer()));
      compactPrimitive(primitive);
    }
  }
}

/** A part that is not the body: its hair, dye and surfaces. */
async function preparePart(document, entry, manifest, look, surfaces) {
  if (entry.slot === 'hair' && entry.generated) {
    // grown by pipeline/hair/hairgen.py: its atlas is the texture as painted and its colours are in its vertices
    // (no grey remap, no blurred cut-out, no recolouring); only the baked occlusion is added below
    for (const material of document.getRoot().listMaterials()) material.setAlphaMode('MASK').setAlphaCutoff(0.3).setDoubleSided(true);
  } else if (entry.slot === 'hair') {
    await neutralHair(document, look, manifest);
    colourHair(document, look, manifest);
  } else if (entry.slot === 'beard' || entry.slot === 'moustache') {
    // cards like hair: cut out, seen from both sides; the tint is the colour
    for (const material of document.getRoot().listMaterials()) material.setAlphaMode('MASK').setAlphaCutoff(0.3).setDoubleSided(true);
  } else if (manifest.dyes?.[entry.slot]) {
    const dye = manifest.dyes[entry.slot];
    const byPart = typeof dye === 'object' && dye.parts && !dye.flat ? await dyePartsTextured(document) : dyeParts(document);
    if (!byPart && (typeof dye === 'string' || dye.color)) await dyeGarment(document, dye);
    if (manifest.tints) delete manifest.tints[entry.slot]; // the dye is the colour: no tint on top
    if (manifest.tailor?.[entry.slot]) {
      console.log(`${entry.slot}: ${await tailor(document, manifest.tailor[entry.slot])}`);
      entry.tailored = true;
      entry.quality = manifest.tailor[entry.slot].quality; // a coarse knit's normal map is all detail: at 88 it weighs more than the body
    }
  }
  if (entry.slot === 'eyewear') await dropLenses(document);
  if (entry.slot !== 'hair') applySurfaces(document, entry.slot, surfaces, look);
  ownViewPieces(document, entry.slot, manifest.ownView);
}

/**
 * Pieces that block the wearer's own view (a capelet's rim, a chest module, a stole). Their faces go into primitives
 * of their own, with a copy of the material that carries `extras.ownView = 'hide'`: the client hides those meshes in
 * the wearer's own view, together with the head. Everyone else sees them as before.
 * What is flagged: faces whose three vertices have the attribute `_OWN` set (a scripted piece's recipe writes it), and
 * the overlay's `own_view.hide` entries for this slot: "<slot>" (the whole part), {slot, material} (the faces of that
 * material), {slot, box: [[min], [max]]} (connected pieces that lie entirely inside the box; metres, the file's own
 * axes: y up, z forward; `material` narrows it).
 */
function ownViewPieces(document, slot, rules) {
  const mine = (rules?.hide ?? []).map((rule) => (typeof rule === 'string' ? { slot: rule.replace(/^slot:/, '') } : rule)).filter((rule) => rule.slot === slot);
  const said = [];
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      const indices = primitive.getIndices();
      const material = primitive.getMaterial();
      const own = primitive.getAttribute('_OWN');
      if (!position || !indices || !material || (!mine.length && !own)) continue;
      const index = indices.getArray();
      const triangles = index.length / 3;
      const flagged = new Uint8Array(triangles);
      const short = material.getName().replace(/@[a-z]+(\.\d+)?$/, '');
      const named = (rule) => !rule.material || short === rule.material || short === `outfit_${rule.material}`;
      if (own) {
        const value = own.getArray();
        const size = own.getElementSize();
        for (let t = 0; t < triangles; t += 1) if (value[index[t * 3] * size] > 0.5 && value[index[t * 3 + 1] * size] > 0.5 && value[index[t * 3 + 2] * size] > 0.5) flagged[t] = 1;
        primitive.setAttribute('_OWN', null); // it has said what it has to say: not part of the download
      }
      let pieces = null; // the connected pieces of this primitive, vertices welded by place: [triangle -> piece], bounds per piece
      for (const rule of mine) {
        if (!named(rule)) continue;
        if (!rule.box) {
          flagged.fill(1);
          continue;
        }
        if (!pieces) {
          const count = position.getCount();
          const parent = Int32Array.from({ length: count }, (_, i) => i);
          const find = (a) => {
            while (parent[a] !== a) {
              parent[a] = parent[parent[a]];
              a = parent[a];
            }
            return a;
          };
          const place = new Map();
          const at = (i) => position.getElement(i, []);
          for (let i = 0; i < count; i += 1) {
            const key = at(i).map((v) => v.toFixed(4)).join(',');
            if (place.has(key)) parent[find(i)] = find(place.get(key));
            else place.set(key, i);
          }
          for (let t = 0; t < triangles; t += 1) {
            const a = find(index[t * 3]);
            parent[find(index[t * 3 + 1])] = a;
            parent[find(index[t * 3 + 2])] = a;
          }
          pieces = { of: new Int32Array(triangles), bounds: new Map() };
          for (let t = 0; t < triangles; t += 1) {
            const root = find(index[t * 3]);
            pieces.of[t] = root;
            let b = pieces.bounds.get(root);
            if (!b) pieces.bounds.set(root, (b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }));
            for (let k = 0; k < 3; k += 1) {
              const p = at(index[t * 3 + k]);
              for (let c = 0; c < 3; c += 1) {
                b.min[c] = Math.min(b.min[c], p[c]);
                b.max[c] = Math.max(b.max[c], p[c]);
              }
            }
          }
        }
        const [lo, hi] = rule.box;
        const inside = new Set([...pieces.bounds].filter(([, b]) => [0, 1, 2].every((c) => b.min[c] >= lo[c] && b.max[c] <= hi[c])).map(([root]) => root));
        for (let t = 0; t < triangles; t += 1) if (inside.has(pieces.of[t])) flagged[t] = 1;
      }
      const count = flagged.reduce((n, v) => n + v, 0);
      if (!count) continue;
      const hidden = material.clone().setExtras({ ...material.getExtras(), ownView: 'hide' });
      if (count === triangles) {
        primitive.setMaterial(hidden);
      } else {
        const keep = [];
        const take = [];
        for (let t = 0; t < triangles; t += 1) (flagged[t] ? take : keep).push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2]);
        const other = primitive.clone(); // shares the vertex data until both are compacted
        const fresh = (list) => document.createAccessor().setType('SCALAR').setArray(new Uint32Array(list)).setBuffer(indices.getBuffer());
        primitive.setIndices(fresh(keep));
        other.setIndices(fresh(take)).setMaterial(hidden);
        mesh.addPrimitive(other);
        compactPrimitive(primitive);
        compactPrimitive(other);
      }
      said.push(`${short} ${count} of ${triangles}`);
    }
  }
  if (said.length) console.log(`${slot}: hidden in the wearer's own view (triangles): ${said.join(', ')}`);
  else if (mine.length) console.warn(`${slot}: own_view names this part, but nothing of it matches`);
}

/**
 * The pictures of the scripted pieces: an atlas and its normal map, both noisy with weave, and for fur a card with loose
 * hair in its alpha. At the quality of a face they weigh more than all the rest of an outfit, and nobody sees it.
 */
async function packPieces(document) {
  document.createExtension(EXTTextureWebP).setRequired(true);
  for (const texture of document.getRoot().listTextures()) {
    const { hasAlpha } = await sharp(texture.getImage()).metadata();
    const settings = hasAlpha ? { quality: 74, alphaQuality: 55 } : { quality: 78 };
    texture.setImage(await sharp(texture.getImage()).resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).webp({ ...settings, effort: 6 }).toBuffer()).setMimeType('image/webp');
  }
}

/** Occlusion into the vertex colours, textures and geometry compressed, written. */
async function finishPart(document, entry, look, target, isBody = false) {
  const maxSize = entry.generated ? HAIR_TEXTURE : entry.tailored ? TAILORED_TEXTURE : PART_TEXTURE;
  occlude(document, look.occlusion * (entry.slot === 'hair' ? 0.7 : 1), look.paint ? SKIN_SHADE_PAINTED : SKIN_SHADE);
  if (entry.slot === 'props') await packPieces(document);
  await document.transform(
    dedup(),
    prune({ keepAttributes: true, keepLeaves: true }),
    ...(entry.slot === 'props' ? [] : [isBody
      ? textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 90 })
      : textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [maxSize, maxSize], quality: entry.generated ? 90 : entry.quality ?? 88 })]),
    // 'high' leaves custom attributes such as _VID unquantized. Head and body are two meshes that meet
    // at the neck: on one grid for the whole file their shared vertices stay shared, on a grid each
    // they part by a tenth of a millimetre and the background shows through as a dotted line.
    meshopt({ encoder: MeshoptEncoder, level: 'high', ...(isBody ? { quantizationVolume: 'scene', quantizePosition: 16 } : {}) }),
  );
  await io.write(target, document);
}

async function dyeGarment(document, spec) {
  const flat = typeof spec === 'object' && spec.flat;
  const dye = capWhite(hex(typeof spec === 'object' ? spec.color : spec));
  for (const material of document.getRoot().listMaterials()) {
    const base = flat ? null : material.getBaseColorTexture();
    material.setBaseColorFactor(base ? [1, 1, 1, 1] : [...dye.map(linear), 1]);
    if (flat) material.setBaseColorTexture(null).setNormalTexture(null);
    if (!base) continue;
    const { data, info } = await sharp(base.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let sum = 0;
    let weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) * data[i + 3];
      weight += data[i + 3];
    }
    const mean = sum / Math.max(1, weight);
    for (let i = 0; i < data.length; i += 4) {
      const light = Math.min(1.3, (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) / mean) ** 0.85;
      for (let c = 0; c < 3; c += 1) data[i + c] = Math.min(255, Math.round(dye[c] * light));
    }
    base.setImage(await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()).setMimeType('image/png');
  }
}

/**
 * The head takes no shadows (a shadow map is too coarse for a face), the body does. So that the
 * lamp's shadow does not stop in a line round the neck, the body's skin takes it in gradually:
 * `_SHADOW` is 0 where the body meets the head and 1 a hand's width away.
 */
function shadowTake(document) {
  const head = nodeMesh(document, 'Head')?.listPrimitives()[0];
  const body = nodeMesh(document, 'Body')?.listPrimitives()[0];
  if (!head || !body) return;
  const key = (p, i) => `${p[i * 3].toFixed(5)},${p[i * 3 + 1].toFixed(5)},${p[i * 3 + 2].toFixed(5)}`;
  const of = head.getAttribute('POSITION').getArray();
  const position = body.getAttribute('POSITION').getArray();
  const heads = new Set();
  for (let i = 0; i < of.length / 3; i += 1) heads.add(key(of, i));
  const seam = [];
  for (let i = 0; i < position.length / 3; i += 1) if (heads.has(key(position, i))) seam.push(i);
  if (!seam.length) return;
  const take = new Float32Array(position.length / 3);
  for (let i = 0; i < take.length; i += 1) {
    let nearest = Infinity;
    for (const j of seam) nearest = Math.min(nearest, (position[i * 3] - position[j * 3]) ** 2 + (position[i * 3 + 1] - position[j * 3 + 1]) ** 2 + (position[i * 3 + 2] - position[j * 3 + 2]) ** 2);
    take[i] = smooth(0.004, 0.06, Math.sqrt(nearest));
  }
  body.setAttribute('_SHADOW', document.createAccessor().setType('SCALAR').setArray(take));
  console.log(`shadows fade in over the neck from ${seam.length} seam vertices`);
}

/** How much light is left at a place the bake calls `open` (1 open .. 0 shut in). Nothing is fully open (the ground, the body itself): the first few percent count for nothing. */
const lightLeft = (open, strength) => 1 - strength * smooth(0.05, 0.62, 1 - open);

/** How close a point of the head is to an eyeball: 1 against it, 0 from a third of its radius off. */
function eyeballs(document) {
  const at = nodeMesh(document, 'Eyes')?.listPrimitives()[0]?.getAttribute('POSITION')?.getArray();
  if (!at) return () => 0;
  const balls = [1, -1].map((sign) => {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < at.length; v += 3) {
      if (at[v] * sign <= 0) continue;
      for (let c = 0; c < 3; c += 1) {
        lo[c] = Math.min(lo[c], at[v + c]);
        hi[c] = Math.max(hi[c], at[v + c]);
      }
    }
    return { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2, r: (hi[1] - lo[1]) / 2 };
  });
  return (x, y, z) => {
    let near = 0;
    for (const b of balls) near = Math.max(near, smooth(1.35, 1.08, Math.hypot(x - b.x, y - b.y, z - b.z) / b.r));
    return near;
  };
}

/** Skin in shade: lighter than cloth in shade (light goes through it), and warmer, never grey or brown-black. The client does the same for an outfit's skin (SKIN_SHADE in Character.ts). */
const SKIN_OCCLUSION = 0.9;
const SKIN_SHADE = [0.72, 1.04, 1.12];
/** The same under a painted face (`look.paint`): less red, a neck shut in by a collar glowed orange. */
const SKIN_SHADE_PAINTED = [0.96, 1, 1.03];

/** The baked occlusion becomes vertex colours: light counts for less where a surface is shut in. */
function occlude(document, strength, shade = SKIN_SHADE) {
  const skins = ['Head', 'Body'].map((name) => nodeMesh(document, name));
  const nearEye = eyeballs(document);
  for (const mesh of document.getRoot().listMeshes()) {
    const skin = skins.includes(mesh);
    for (const primitive of mesh.listPrimitives()) {
      const baked = primitive.getAttribute('_AO');
      if (!baked) continue;
      const open = baked.getArray();
      const old = primitive.getAttribute('COLOR_0');
      const colour = new Float32Array(open.length * 3);
      const was = [1, 1, 1, 1];
      const at = primitive.getAttribute('POSITION').getArray();
      for (let i = 0; i < open.length; i += 1) {
        let k = lightLeft(open[i], skin ? strength * SKIN_OCCLUSION : strength);
        // round the eyeball the shade is lighter and has no colour of its own: warm shade there reads as a red, sore eye
        const eye = skin ? nearEye(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]) : 0;
        if (eye > 0) k += (Math.max(k, 0.66) - k) * eye;
        if (old) old.getElement(i, was);
        for (let c = 0; c < 3; c += 1) colour[i * 3 + c] = (skin ? k ** (shade[c] + (1 - shade[c]) * eye) : k) * was[c];
      }
      primitive.setAttribute('COLOR_0', document.createAccessor().setType('VEC3').setArray(colour));
      primitive.setAttribute('_AO', null);
    }
  }
}

const argv = process.argv.slice(2);
const standalone = argv.includes('--standalone');
const baseArg = argv.includes('--base') ? argv[argv.indexOf('--base') + 1] : null;
const [inDir, outDir] = argv.filter((value, i) => !value.startsWith('--') && argv[i - 1] !== '--base');
if (!inDir || !outDir) {
  console.error('usage: optimize_glb.mjs <built dir> <public dir> [--standalone] [--base <built dir of the character>]');
  process.exit(1);
}

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

fs.mkdirSync(outDir, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(inDir, 'manifest.json'), 'utf8'));
const look = { ...DEFAULT_LOOK, ...(manifest.look ?? {}) };
if (look.paint && look.paint_over) look.paint = { ...look.paint, ...look.paint_over }; // an outfit that changes the face's form changes a stroke or two of its paint
const entries = [manifest.body, ...manifest.parts];
let before = 0;
let after = 0;
let extra = 0; // the named looks' face textures: loaded only when worn
// what the scripted pieces of an outfit wrote down beside the build (pipeline/outfits/props/try_on.py): surfaces, legs, the files it rewrote
const made = fs.existsSync(path.join(inDir, 'outfit.json')) ? JSON.parse(fs.readFileSync(path.join(inDir, 'outfit.json'), 'utf8')) : {};
// one spelling for a slot, or a recipe's "slot:dress" would win over the overlay's "dress"
const plainSlots = (named) => Object.fromEntries(Object.entries(named ?? {}).map(([key, value]) => [key.replace(/^slot:/, ''), value]));
const surfaces = { ...plainSlots(made.surfaces), ...plainSlots(manifest.surfaces) };
const earlier = fs.existsSync(path.join(outDir, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8')) : null;

/**
 * An outfit, beside its character: <public dir>/outfits/<name>/. The body file stays the character's and is not
 * written again. What goes there is what the outfit changes:
 *   <slot>_<asset>.glb, props.glb  its garments, shoes, hair and scripted pieces (a part it leaves as the character has it is only named)
 *   face.webp       the character's own head painted for the outfit: make-up, the scalp and hairline of its hair
 *   eyes.webp       the eyes, when their colour changes
 *   occlusion.bin   one byte per base vertex: how open the skin is under these clothes (the body file has it for the character's own)
 *   shape.bin       where the outfit moves the skin (the masked shape of `shape_keys`): ids, offsets and normals
 *   outfit.json     the list of it all, hidden skin per part, the resting face, tints, the leg pose, bytes
 * The character's manifest gets `outfits.<name>`, so the client knows what there is to wear.
 */
async function buildOutfit() {
  const info = manifest.outfit;
  const baseDir = baseArg ?? path.join(path.dirname(path.resolve(inDir)), info.base);
  if (!earlier || !fs.existsSync(path.join(baseDir, 'manifest.json'))) {
    console.error(`outfit ${info.id}: build the character first (${baseDir} and ${outDir} must both hold it)`);
    process.exit(1);
  }
  const baseManifest = JSON.parse(fs.readFileSync(path.join(baseDir, 'manifest.json'), 'utf8'));
  if (baseManifest.baseVertexCount !== manifest.baseVertexCount) {
    console.error(`outfit ${info.id}: its body has ${manifest.baseVertexCount} base vertices, the character's ${baseManifest.baseVertexCount}`);
    process.exit(1);
  }
  const target = path.join(outDir, 'outfits', info.name);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  const baseLook = { ...DEFAULT_LOOK, ...(baseManifest.look ?? {}) };
  const hair = hairEnv(manifest, inDir, look); // read now: the hair's own pass rewrites its tint
  const edited = new Set(made.edited ?? []);
  const out = { id: info.id, character: info.base, legs: info.legs ?? made.legs ?? null, parts: [] };
  const wornTints = { ...(manifest.tints ?? {}) };
  let bytes = 0;

  // ---- the parts
  for (const entry of manifest.parts) {
    const same = info.same.includes(entry.slot) && !edited.has(entry.file) ? earlier.parts.find((part) => part.slot === entry.slot && part.asset === entry.asset) : null;
    if (same) {
      // as the character has it: named, not written again (its hidden skin only if these clothes change it)
      out.parts.push({ slot: entry.slot, asset: entry.asset, base: true, ...(entry.hide && entry.hide !== same.hide ? { hide: entry.hide } : {}) });
      if (entry.slot === 'hair') delete wornTints.hair; // the character's hair keeps the tint its own build worked out
      console.log(`${entry.file}: as the character's, not written`);
      continue;
    }
    const document = await io.read(path.join(inDir, entry.file));
    await preparePart(document, entry, manifest, look, surfaces);
    await finishPart(document, entry, look, path.join(target, entry.file));
    const size = fs.statSync(path.join(target, entry.file)).size;
    bytes += size;
    out.parts.push({ slot: entry.slot, asset: entry.asset, file: entry.file, bytes: size, ...(entry.hide ? { hide: entry.hide } : {}), ...(entry.generated ? { generated: true } : {}) });
    console.log(`${entry.file}: ${(fs.statSync(path.join(inDir, entry.file)).size / 1024).toFixed(0)} KB -> ${(size / 1024).toFixed(0)} KB`);
  }
  for (const slot of Object.keys(wornTints)) if (manifest.dyes?.[slot]) delete wornTints[slot];
  if (manifest.tints?.hair && !out.parts.find((part) => part.slot === 'hair')?.base) wornTints.hair = manifest.tints.hair;
  out.tints = wornTints;
  out.restFace = manifest.restFace ?? {};
  if (manifest.hairFinish) out.hairFinish = manifest.hairFinish;

  // ---- the skin under these clothes: occlusion per base vertex, and where the outfit moved it
  const count = manifest.baseVertexCount;
  const read = async (dir, name) => {
    const document = await io.read(path.join(dir, name));
    const place = new Float32Array(count * 3).fill(NaN);
    const normal = new Float32Array(count * 3);
    const open = new Float32Array(count).fill(1);
    for (const which of ['Body', 'Head']) {
      const primitive = nodeMesh(document, which)?.listPrimitives()[0];
      if (!primitive) continue;
      const ids = primitive.getAttribute('_VID').getArray();
      const position = primitive.getAttribute('POSITION').getArray();
      const normals = primitive.getAttribute('NORMAL').getArray();
      const ao = primitive.getAttribute('_AO')?.getArray();
      for (let i = 0; i < ids.length; i += 1) {
        const id = Math.round(ids[i]);
        for (let c = 0; c < 3; c += 1) {
          place[id * 3 + c] = position[i * 3 + c];
          normal[id * 3 + c] = normals[i * 3 + c];
        }
        if (ao) open[id] = ao[i];
      }
    }
    return { place, normal, open };
  };
  const worn = await read(inDir, manifest.body.file);
  const own = await read(baseDir, baseManifest.body.file);
  const light = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) light[i] = Math.max(1, Math.round(255 * lightLeft(worn.open[i], look.occlusion * SKIN_OCCLUSION)));
  // 0 says "as the character has it": round the eyeballs (see `occlude`)
  const nearEye = eyeballs(await io.read(path.join(baseDir, baseManifest.body.file)));
  for (let i = 0; i < count; i += 1) if (!Number.isNaN(own.place[i * 3]) && nearEye(own.place[i * 3], own.place[i * 3 + 1], own.place[i * 3 + 2]) > 0.05) light[i] = 0;
  fs.writeFileSync(path.join(target, 'occlusion.bin'), light);
  out.occlusion = 'occlusion.bin';
  bytes += count;

  const moved = [];
  let far = 0;
  for (let i = 0; i < count; i += 1) {
    if (Number.isNaN(worn.place[i * 3]) || Number.isNaN(own.place[i * 3])) continue;
    const d = Math.hypot(worn.place[i * 3] - own.place[i * 3], worn.place[i * 3 + 1] - own.place[i * 3 + 1], worn.place[i * 3 + 2] - own.place[i * 3 + 2]);
    if (d > 2e-5) moved.push(i);
    far = Math.max(far, d);
  }
  if (moved.length && !info.shaped?.length) {
    console.warn(`WARNING outfit ${info.id}: its skin is not the character's (${moved.length} vertices, up to ${(far * 1000).toFixed(2)} mm) and it names no shape. Was the character changed since ${baseDir} was built? Build both again.`);
  } else if (moved.length) {
    // ids (16 bit), offsets in hundredths of a millimetre (16 bit), normals (8 bit): each block starts on a multiple of 4 bytes
    const pad = (n) => (n + 3) & ~3;
    const idBytes = pad(moved.length * 2);
    const offsetBytes = pad(moved.length * 6);
    const buffer = new ArrayBuffer(8 + idBytes + offsetBytes + pad(moved.length * 3));
    new Uint32Array(buffer, 0, 2).set([moved.length, 1]);
    const ids = new Uint16Array(buffer, 8, moved.length);
    const offsets = new Int16Array(buffer, 8 + idBytes, moved.length * 3);
    const normals = new Int8Array(buffer, 8 + idBytes + offsetBytes, moved.length * 3);
    moved.forEach((id, n) => {
      ids[n] = id;
      for (let c = 0; c < 3; c += 1) {
        offsets[n * 3 + c] = Math.max(-32767, Math.min(32767, Math.round((worn.place[id * 3 + c] - own.place[id * 3 + c]) * 1e5)));
        normals[n * 3 + c] = Math.max(-127, Math.min(127, Math.round(worn.normal[id * 3 + c] * 127)));
      }
    });
    fs.writeFileSync(path.join(target, 'shape.bin'), Buffer.from(buffer));
    out.shape = 'shape.bin';
    bytes += buffer.byteLength;
    console.log(`shape "${info.shaped.join(', ')}": ${moved.length} skin vertices moved, most ${(far * 1000).toFixed(1)} mm; shape.bin ${(buffer.byteLength / 1024).toFixed(0)} KB`);
  }

  // ---- the face: the character's own head, painted for this outfit (the layout of its texture is the character's)
  const paint = { ...look };
  for (const key of LOOK_PINNED) if (!['scalp', 'scalp_strength', 'hair_fill'].includes(key)) paint[key] = baseLook[key];
  const hairKept = out.parts.some((part) => part.slot === 'hair' && part.base);
  const sorted = (value) => JSON.stringify(Object.keys(value).sort().map((key) => [key, value[key]]));
  if (!hairKept || sorted(paint) !== sorted(baseLook)) {
    const body = await io.read(path.join(baseDir, baseManifest.body.file));
    const [face] = await paintSkin(body, baseLook, baseManifest, baseDir, [{ name: 'outfit', look: paint, env: hair }]);
    // The face is painted in the layout this web build gives the head. The character's public body must have the
    // same one, or the paint lands beside the features: a character last built by an older web build is built again first.
    const layout = (document) => {
      const primitive = nodeMesh(document, 'Head').listPrimitives()[0];
      const ids = primitive.getAttribute('_VID').getArray();
      const uv = primitive.getAttribute('TEXCOORD_0');
      const at = [0, 0];
      const places = new Map(); // base vertex id -> every place it has in the texture (a vertex on a seam has several)
      for (let i = 0; i < ids.length; i += 1) {
        uv.getElement(i, at);
        const id = Math.round(ids[i]);
        if (!places.has(id)) places.set(id, []);
        places.get(id).push([at[0], at[1]]);
      }
      return places;
    };
    const mine = layout(body);
    const theirs = layout(await io.read(path.join(outDir, earlier.body.file)));
    let apart = mine.size === theirs.size ? 0 : Infinity;
    for (const [id, places] of mine) {
      const others = theirs.get(id);
      if (!others || others.length !== places.length) apart = Infinity;
      if (apart === Infinity) break;
      for (const [u, v] of places) apart = Math.max(apart, Math.min(...others.map(([ou, ov]) => Math.hypot(u - ou, v - ov))));
    }
    if (!(apart < 0.004)) {
      console.error(`outfit ${info.id}: the head's texture layout in ${outDir} is not the one this web build paints (${apart === Infinity ? 'another set of vertices' : `up to ${apart.toFixed(3)} of the texture apart`}). Run the web build on the character again (node pipeline/tools/optimize_glb.mjs ${baseDir} ${outDir}), then build this outfit.`);
      fs.rmSync(target, { recursive: true, force: true });
      process.exit(1);
    }
    await sharp(face.png).webp({ quality: 90 }).toFile(path.join(target, 'face.webp'));
    out.face = 'face.webp';
    bytes += fs.statSync(path.join(target, 'face.webp')).size;
    if (baseManifest.lashes !== 'fringe') {
      // the lash mesh is the character's: the outfit shows a share of what its texture holds
      const strongest = baseLook.lash_strength / (earlier.lash ?? 1);
      out.lash = Number(Math.min(1, look.lash_strength / strongest).toFixed(3));
    }
    console.log(`face.webp: ${(fs.statSync(path.join(target, 'face.webp')).size / 1024).toFixed(0)} KB`);
  } else {
    console.log('face: as the character\'s, not written');
  }
  const irisKeys = ['iris', 'iris_inner', 'iris_ring', 'iris_scale', 'pupil', 'catchlight', 'iris_left', 'iris_right'];
  if (irisKeys.some((key) => JSON.stringify(look[key]) !== JSON.stringify(baseLook[key]))) {
    const body = await io.read(path.join(baseDir, baseManifest.body.file));
    await paintEyes(body, { ...baseLook, ...Object.fromEntries(irisKeys.filter((key) => look[key] !== undefined).map((key) => [key, look[key]])) }, baseManifest.eyesTurned);
    const image = nodeMesh(body, 'Eyes')?.listPrimitives()[0]?.getMaterial()?.getBaseColorTexture()?.getImage();
    if (image) {
      await sharp(image).webp({ quality: 90 }).toFile(path.join(target, 'eyes.webp'));
      out.eyes = 'eyes.webp';
      bytes += fs.statSync(path.join(target, 'eyes.webp')).size;
      console.log(`eyes.webp: ${(fs.statSync(path.join(target, 'eyes.webp')).size / 1024).toFixed(0)} KB`);
    }
  }
  if (look.nails !== baseLook.nails) console.warn(`outfit ${info.id}: nail colour is part of the body's texture, which outfits share with the character: "nails" is not applied`);

  out.bytes = bytes;
  fs.writeFileSync(path.join(target, 'outfit.json'), JSON.stringify(out));
  out.bytes += fs.statSync(path.join(target, 'outfit.json')).size;
  fs.writeFileSync(path.join(target, 'outfit.json'), JSON.stringify(out));
  earlier.outfits = { ...(earlier.outfits ?? {}), [info.name]: { file: `outfits/${info.name}/outfit.json`, bytes: out.bytes } };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(earlier));
  const kept = out.parts.filter((part) => part.base).map((part) => part.slot);
  console.log(`outfit ${info.id}: ${(out.bytes / 1024).toFixed(0)} KB beside the character (${out.parts.filter((part) => part.file).length} parts written${kept.length ? `; kept from the character: ${kept.join(', ')}` : ''}); legs ${out.legs ?? 'by what is worn'}`);
}

if (manifest.outfit && !standalone) {
  await buildOutfit();
  process.exit(0);
}

for (const entry of entries) {
  const source = path.join(inDir, entry.file);
  const target = path.join(outDir, entry.file);
  const document = await io.read(source);
  if (entry === manifest.body) {
    const alts = Object.entries(manifest.looks ?? {}).map(([name, other]) => {
      const mixed = { ...look, ...(other.look ?? {}) };
      for (const key of LOOK_PINNED) mixed[key] = look[key];
      return { name, look: mixed };
    });
    for (const { name, png } of await paintSkin(document, look, manifest, inDir, alts)) {
      const file = `face_${name}.webp`;
      await sharp(png).webp({ quality: 90 }).toFile(path.join(outDir, file));
      const bytes = fs.statSync(path.join(outDir, file)).size;
      manifest.looks[name] = { face: file, bytes, restFace: manifest.looks[name].restFace ?? manifest.restFace };
      extra += bytes;
      console.log(`look "${name}": ${file}, ${(bytes / 1024).toFixed(0)} KB`);
    }
    shadowTake(document);
    await paintEyes(document, look, manifest.eyesTurned);
    if (!(look.paint && (await layTeeth(document, nodeMesh(document, 'Head'), nodeMesh(document, 'Teeth'), look)))) await paintTeeth(document);
    // a firm edge: at this size a feathered brow reads as a smudge
    if (look.brow_strength > 0) await paintStrands(document, 'Eyebrows', look.brow, look.brow_strength, 3, 3.8, 0.12);
    else document.getRoot().listNodes().find((node) => node.getName() === 'Eyebrows')?.dispose(); // the brows are in the skin
    // the floor trims the sparse tips: a short dense fringe, no wings past the eye corner
    // one lash texture, as strong as the strongest look wants it; every look then shows its share of it
    if (manifest.lashes === 'fringe') {
      // the lashes are part of the head now, each look's own in its face texture
      document.getRoot().listNodes().find((node) => node.getName() === 'Eyelashes')?.dispose();
      delete manifest.lash;
    } else {
      const lashes = Math.max(look.lash_strength, ...alts.map((alt) => alt.look.lash_strength));
      await paintStrands(document, 'Eyelashes', look.lash, lashes, 5, 4.5, 0.3);
      if (lashes > look.lash_strength) manifest.lash = Number((look.lash_strength / lashes).toFixed(3));
      for (const alt of alts) manifest.looks[alt.name].lash = Number((alt.look.lash_strength / lashes).toFixed(3));
    }
    // every texture of the body is painted at its final size, except the tongue's, which nobody sees closely
    for (const texture of document.getRoot().listTextures()) {
      if (/tongue/i.test(texture.getName())) texture.setImage(await sharp(texture.getImage()).resize(256, 256).png().toBuffer()).setMimeType('image/png');
    }
  } else {
    await preparePart(document, entry, manifest, look, surfaces);
  }
  await finishPart(document, entry, look, target, entry === manifest.body);
  before += fs.statSync(source).size;
  entry.bytes = fs.statSync(target).size;
  after += entry.bytes;
  console.log(`${entry.file}: ${(fs.statSync(source).size / 1024).toFixed(0)} KB -> ${(entry.bytes / 1024).toFixed(0)} KB`);
}

// files of an earlier build that this one no longer names (another hair, a look that is gone)
const named = new Set([...entries.map((entry) => entry.file), ...Object.values(manifest.looks ?? {}).map((other) => other.face), 'manifest.json']);
for (const name of fs.readdirSync(outDir)) {
  if (!named.has(name) && /\.(glb|webp)$/.test(name)) {
    fs.rmSync(path.join(outDir, name));
    console.log(`removed ${name}: not part of this build`);
  }
}

// build-only fields stay out of what the client loads
if (look.paint) manifest.painted = 1; // the client lights such skin a little less red in the shade
delete manifest.scalpMask;
delete manifest.shadeMask;
delete manifest.hairEdge;
delete manifest.dyes;
delete manifest.look;
delete manifest.surfaces; // each material carries its own
delete manifest.outfit;
// outfits built beside this character stay listed (they hold only what they change: build them again if the body, the face or the hair changed)
const outfitsKept = Object.fromEntries(Object.entries(earlier?.outfits ?? {}).filter(([name]) => fs.existsSync(path.join(outDir, 'outfits', name, 'outfit.json'))));
if (Object.keys(outfitsKept).length) {
  manifest.outfits = outfitsKept;
  console.log(`outfits kept as they were: ${Object.keys(outfitsKept).join(', ')} (build them again if the body, the face or the hair changed)`);
}
if (!Object.keys(manifest.looks ?? {}).length) delete manifest.looks;
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));
console.log(`total ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(2)} MB${extra ? `, and ${(extra / 1048576).toFixed(2)} MB of other looks` : ''}`);
