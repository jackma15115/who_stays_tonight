// Outfit textures, made by script: nothing here is photographed or downloaded.
//   node pipeline/outfits/textures/make_textures.mjs [out dir] [built body.glb]
// Every surface is a 512 px tile that repeats without a seam:
//   <name>_diff.png  colour (fur and hide also as grey <name>_grey.png, for the web build's dye to colour)
//   <name>_nor.png   normal map, green up (glTF)
//   <name>_arm.png   R occlusion (white), G roughness, B metalness, as the room's textures are packed
// and materials.json says how each is meant to be lit (roughness, sheen, how often it repeats).
// The strongman face overlay is painted in the skin layout that pipeline/tools/optimize_glb.mjs
// documents (forehead towards -x, chin towards +x, mirrored about y = 529.5 of 1024):
//   strong_face_overlay_layout.png  the whole skin layout, 2048 px, transparent outside the face
//   strong_face_overlay_head.png    the head texture's own window of that layout, 1024 px wide
// The window is the head's main UV island plus 5 texels; pass a built body.glb to measure it again.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.resolve('package.json'));
const sharp = require('sharp');

const [outDir = 'pipeline/outfits/textures', bodyGlb] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const N = 512;

// ------------------------------------------------------------------ noise that tiles
function hash(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = (t) => t * t * (3 - 2 * t);
/** Value noise with `px` by `py` cells across the tile; x and y run 0..1 and wrap. */
function noise(x, y, px, py, seed) {
  const fx = x * px;
  const fy = y * py;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fade(fx - ix);
  const ty = fade(fy - iy);
  const at = (dx, dy) => hash((((ix + dx) % px) + px) % px, (((iy + dy) % py) + py) % py, seed);
  return (at(0, 0) * (1 - tx) + at(1, 0) * tx) * (1 - ty) + (at(0, 1) * (1 - tx) + at(1, 1) * tx) * ty;
}
function fbm(x, y, px, py, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * noise(x, y, px << o, py << o, seed + o * 17);
    total += amp;
    amp *= 0.5;
  }
  return sum / total;
}
/** Distance to the nearest and second nearest of `cells` by `cells` scattered points (wraps). */
function cellular(x, y, cells, seed) {
  const fx = x * cells;
  const fy = y * cells;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  let d1 = 9;
  let d2 = 9;
  let id = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const cx = (((ix + dx) % cells) + cells) % cells;
      const cy = (((iy + dy) % cells) + cells) % cells;
      const px = ix + dx + 0.15 + 0.7 * hash(cx, cy, seed);
      const py = iy + dy + 0.15 + 0.7 * hash(cx, cy, seed + 1);
      const d = Math.hypot(fx - px, fy - py);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        id = hash(cx, cy, seed + 2);
      } else if (d < d2) d2 = d;
    }
  }
  return { d1, d2, id };
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => fade(clamp01((v - a) / (b - a)));
const mix = (a, b, t) => a + (b - a) * t;
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));

function field(fn) {
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x += 1) out[y * N + x] = fn((x + 0.5) / N, (y + 0.5) / N);
  return out;
}
async function savePng(name, channels, pixel) {
  const data = Buffer.alloc(N * N * channels);
  for (let i = 0; i < N * N; i += 1) {
    const value = pixel(i);
    for (let c = 0; c < channels; c += 1) data[i * channels + c] = Math.max(0, Math.min(255, Math.round(value[c])));
  }
  await sharp(data, { raw: { width: N, height: N, channels } }).png({ compressionLevel: 9 }).toFile(path.join(outDir, name));
}
/** Normal map of a height field (wraps). `strength` is the height of a full step, in texels. */
async function saveNormal(name, height, strength) {
  await savePng(name, 3, (i) => {
    const x = i % N;
    const y = (i - x) / N;
    const at = (dx, dy) => height[((y + dy + N) % N) * N + ((x + dx + N) % N)];
    const nx = -(at(1, 0) - at(-1, 0)) * strength;
    const ny = (at(0, 1) - at(0, -1)) * strength; // the image's y runs down, the map's green points up
    const len = Math.hypot(nx, ny, 1);
    return [(nx / len) * 127.5 + 127.5, (ny / len) * 127.5 + 127.5, (1 / len) * 127.5 + 127.5];
  });
}
const saveArm = (name, roughness) => savePng(name, 3, (i) => [255, roughness[i] * 255, 0]);
const saveColour = (name, colour) => savePng(name, 3, colour);
const saveGrey = (name, value) => savePng(name, 3, (i) => [value[i] * 255, value[i] * 255, value[i] * 255]);

// ------------------------------------------------------------------ fur
// Short combed pelt: strands run down the tile, in locks that lean a little left and right.
{
  const lean = field((x, y) => fbm(x, y, 3, 3, 2, 11) - 0.5);
  const strands = field((x, y) => {
    const i = Math.min(N * N - 1, Math.floor(y * N) * N + Math.floor(x * N));
    const sx = x + lean[i] * 0.05 * Math.sin(y * Math.PI * 2);
    const fine = noise(sx, y, 96, 6, 21) * 0.6 + noise(sx, y, 192, 12, 22) * 0.4;
    const lock = fbm(sx, y, 12, 3, 2, 23);
    return clamp01(0.15 + 0.85 * (0.62 * fine + 0.38 * lock));
  });
  const depth = field((x, y) => fbm(x, y, 5, 5, 3, 31));
  const grey = strands.map((v, i) => clamp01(0.35 + 0.75 * v * (0.75 + 0.5 * depth[i])));
  await saveGrey('fur_grey.png', grey);
  for (const [name, dark, light] of [['fur_brown', '#3a2616', '#a87848'], ['fur_cream', '#8c7355', '#efe3cc'], ['fur_grey_wolf', '#2f2d2c', '#a8a39c']]) {
    const a = hex(dark);
    const b = hex(light);
    await saveColour(`${name}_diff.png`, (i) => a.map((c, k) => mix(c, b[k], smooth(0.3, 0.95, grey[i]))));
  }
  await saveNormal('fur_nor.png', strands, 3.2);
  await saveArm('fur_arm.png', strands.map((v) => 0.86 + 0.1 * (1 - v)));
}

// ------------------------------------------------------------------ hide (suede side) and a spotted hide
{
  const grain = field((x, y) => fbm(x, y, 64, 64, 3, 41));
  const blotch = field((x, y) => fbm(x, y, 3, 3, 3, 43));
  const scuff = field((x, y) => smooth(0.62, 0.8, fbm(x, y, 7, 4, 3, 47)));
  const tone = grain.map((g, i) => clamp01(0.5 + (g - 0.5) * 0.35 + (blotch[i] - 0.5) * 0.5 + scuff[i] * 0.12));
  await saveGrey('hide_grey.png', tone.map((t) => clamp01(0.3 + 0.7 * t)));
  const tan = [hex('#6e4a2a'), hex('#c69a62')];
  await saveColour('hide_diff.png', (i) => tan[0].map((c, k) => mix(c, tan[1][k], tone[i])));
  // Our own spot pattern: broken dark rings round a warmer middle, on a tawny ground. No photograph behind it.
  const spots = field((x, y) => {
    const c = cellular(x + 0.03 * Math.sin(y * Math.PI * 4), y + 0.03 * Math.sin(x * Math.PI * 6), 7, 53);
    const size = 0.2 + 0.14 * c.id;
    const ring = smooth(size + 0.1, size + 0.03, c.d1) * smooth(size - 0.13, size - 0.05, c.d1);
    const gap = smooth(0.4, 0.55, noise(x, y, 28, 28, 59 + Math.floor(c.id * 7)));
    return ring * (1 - 0.85 * gap);
  });
  const middle = field((x, y) => {
    const c = cellular(x + 0.03 * Math.sin(y * Math.PI * 4), y + 0.03 * Math.sin(x * Math.PI * 6), 7, 53);
    return smooth(0.2 + 0.14 * c.id, 0.05, c.d1);
  });
  const ground = [hex('#b9873f'), hex('#e2bd7a')];
  const warm = hex('#9c5f22');
  const dark = hex('#2a1a10');
  await saveColour('hide_spotted_diff.png', (i) => {
    const base = ground[0].map((c, k) => mix(c, ground[1][k], tone[i]));
    const mid = base.map((c, k) => mix(c, warm[k], middle[i] * 0.55));
    return mid.map((c, k) => mix(c, dark[k], clamp01(spots[i] * 1.2)));
  });
  await saveNormal('hide_nor.png', grain, 1.4);
  await saveArm('hide_arm.png', grain.map((g, i) => 0.82 + 0.12 * g - 0.08 * scuff[i]));
}

// ------------------------------------------------------------------ leather
// Pebbled grain: small raised cells with creases between them, and a few long wrinkles.
{
  const pebble = field((x, y) => {
    const c = cellular(x, y, 44, 61);
    return smooth(0.02, 0.22, c.d2 - c.d1) * (0.8 + 0.2 * c.id);
  });
  const wrinkle = field((x, y) => 1 - smooth(0.0, 0.06, Math.abs(fbm(x, y, 4, 4, 3, 67) - 0.5)));
  const height = pebble.map((p, i) => clamp01(p * 0.85 - wrinkle[i] * 0.5 + 0.15));
  await saveNormal('leather_nor.png', height, 2.6);
  await saveArm('leather_arm.png', height.map((h, i) => 0.3 + 0.22 * (1 - pebble[i]) + 0.15 * wrinkle[i]));
  const black = hex('#17171a');
  const worn = hex('#2c2b2e');
  const wear = field((x, y) => smooth(0.55, 0.8, fbm(x, y, 5, 5, 3, 71)));
  await saveColour('leather_black_diff.png', (i) => black.map((c, k) => mix(c, worn[k], wear[i] * 0.6 + (1 - pebble[i]) * 0.15)));
}

// ------------------------------------------------------------------ satin
// A tight twill: the weave is too fine to see as lines, it only breaks the highlight up along the thread.
{
  const weave = field((x, y) => 0.5 + 0.5 * Math.sin((x * 3 + y) * Math.PI * 2 * 64));
  const slub = field((x, y) => noise(x, y, 4, 128, 73));
  const fold = field((x, y) => fbm(x, y, 2, 3, 2, 79));
  const height = weave.map((w, i) => clamp01(0.5 + (w - 0.5) * 0.22 + (slub[i] - 0.5) * 0.18 + (fold[i] - 0.5) * 0.9));
  await saveNormal('satin_nor.png', height, 1.1);
  await saveArm('satin_arm.png', weave.map((w, i) => 0.24 + 0.06 * w + 0.08 * slub[i]));
}

// ------------------------------------------------------------------ velvet
// A short dense pile: no shine of its own, a pale bloom at grazing angles (the preset's sheen), brushed in patches.
{
  const pile = field((x, y) => fbm(x, y, 128, 128, 2, 83));
  const brushed = field((x, y) => smooth(0.4, 0.62, fbm(x, y, 3, 4, 3, 89)));
  await saveNormal('velvet_nor.png', pile.map((p, i) => clamp01(p * 0.6 + brushed[i] * 0.4)), 0.9);
  await saveArm('velvet_arm.png', pile.map((p, i) => 0.88 + 0.08 * p - 0.1 * brushed[i]));
  await saveGrey('velvet_grey.png', pile.map((p, i) => clamp01(0.62 + 0.14 * (p - 0.5) + 0.2 * brushed[i])));
}

fs.writeFileSync(
  path.join(outDir, 'materials.json'),
  JSON.stringify(
    {
      note: 'How each surface is meant to be lit. repeat is tiles per metre of cloth. Colours not given come from the outfit (dye). sheen is three.js MeshPhysicalMaterial sheen; without it use the fallback roughness.',
      fur: { colour: 'fur_grey.png dyed, or fur_brown_diff.png / fur_cream_diff.png / fur_grey_wolf_diff.png', normal: 'fur_nor.png', normalScale: 1.0, arm: 'fur_arm.png', roughness: 0.92, metalness: 0, envMapIntensity: 0.25, repeat: 6 },
      hide: { colour: 'hide_grey.png dyed, or hide_diff.png / hide_spotted_diff.png', normal: 'hide_nor.png', normalScale: 0.6, arm: 'hide_arm.png', roughness: 0.86, metalness: 0, envMapIntensity: 0.3, repeat: 3 },
      leather: { colour: 'leather_black_diff.png', normal: 'leather_nor.png', normalScale: 0.7, arm: 'leather_arm.png', roughness: 0.4, metalness: 0, envMapIntensity: 1.0, repeat: 5 },
      satin: { colour: 'flat dye', normal: 'satin_nor.png', normalScale: 0.35, arm: 'satin_arm.png', roughness: 0.3, metalness: 0, envMapIntensity: 1.1, sheen: 0.25, sheenRoughness: 0.3, repeat: 4 },
      velvet: { colour: 'velvet_grey.png dyed', normal: 'velvet_nor.png', normalScale: 0.3, arm: 'velvet_arm.png', roughness: 0.92, metalness: 0, envMapIntensity: 0.15, sheen: 1.0, sheenRoughness: 0.45, sheenColour: 'the dye, lightened by half', repeat: 8 },
      gold: { colour: '#d9b24a', roughness: 0.28, metalness: 1.0, envMapIntensity: 1.3 },
      pearl: { colour: '#efe9df', roughness: 0.22, metalness: 0, envMapIntensity: 1.0, sheen: 0.4, sheenRoughness: 0.2 },
      bone: { colour: '#e6dcc4', roughness: 0.6, metalness: 0, envMapIntensity: 0.4 },
    },
    null,
    2,
  ) + '\n',
);

// ------------------------------------------------------------------ the strongman face overlay
// Coordinates are texels of the 1024 skin layout, as in optimize_glb.mjs: u runs from the forehead (about 815)
// over the brow (846), the eye (860), the nose tip (899), the lips (910..952) and the chin (964) to under
// the jaw (990); `side` is the distance from the face's middle line (y = 529.5): eye 22..50, cheek 60..75.
const MID = 529.5;
const blob = (u, s, cu, cs, su, ss) => Math.exp(-(((u - cu) / su) ** 2 + ((s - cs) / ss) ** 2) / 2);
/** One texel of the overlay: straight (not premultiplied) colour and how much of it covers the skin. */
function strongFace(u, signed) {
  const side = Math.abs(signed);
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  const lay = (colour, w) => {
    const k = clamp01(w);
    if (k <= 0) return;
    const na = a + k * (1 - a);
    r = (r * a + colour[0] * k * (1 - a)) / na;
    g = (g * a + colour[1] * k * (1 - a)) / na;
    b = (b * a + colour[2] * k * (1 - a)) / na;
    a = na;
  };
  if (u < 800 || u > 1000 || side > 150) return [0, 0, 0, 0];
  const shade = [92, 52, 40]; // a warm shadow, as the skin paint uses
  const deep = [58, 32, 26];
  const light = [255, 236, 214];
  const stubble = [56, 58, 66];
  // stubble first, the shading lies over it. Jaw, chin, upper lip, and up the cheek towards the ear, flecked.
  const fleck = 0.72 + 0.28 * noise(u / 1024, (signed + MID) / 1024, 700, 700, 97);
  const beard = Math.max(
    blob(u, side, 962, 0, 24, 66) * smooth(906, 934, u),
    0.95 * blob(u, side, 915, 0, 5, 23),
    0.9 * blob(u, side, 944, 86, 32, 30),
    0.75 * blob(u, side, 930, 102, 26, 16),
  );
  const mouth = blob(u, side, 931, 0, 10, 17); // keep the lips clear
  lay(stubble, beard * 0.46 * fleck * (1 - clamp01(mouth * 1.6)));
  // cheek hollows: a long dark wedge from under the cheekbone down towards the mouth corner
  const hollow = Math.max(blob(u, side, 921, 64, 15, 13), 0.8 * blob(u, side, 936, 52, 12, 10));
  lay(shade, hollow * 0.5);
  lay(light, blob(u, side, 885, 62, 5, 14) * 0.28); // the cheekbone above it catches the light
  // jaw: a hard light edge along the jaw line and a deep shadow under it, so the jaw reads square
  lay(light, blob(u, side, 957, 62, 4.5, 26) * 0.22 + blob(u, side, 966, 0, 4.5, 16) * 0.2);
  lay(deep, smooth(968, 984, u) * smooth(128, 70, side) * 0.55);
  lay(shade, blob(u, side, 948, 96, 14, 9) * 0.4); // the corner of the jaw, under the ear
  // brow ridge: light on the ridge, shadow under it over the eye, two short furrows between the brows
  lay(light, blob(u, side, 840, 34, 4, 24) * 0.2);
  lay(deep, blob(u, side, 851.5, 36, 3.2, 24) * 0.42);
  lay(deep, blob(u, side, 849, 12, 7, 5) * 0.3);
  lay(deep, blob(u, side, 842, 5.5, 7.5, 1.3) * 0.55);
  // temples, and the sides of the nose a little harder
  lay(shade, blob(u, side, 838, 84, 16, 13) * 0.3);
  lay(shade, blob(u, side, 876, 7.5, 12, 2.2) * 0.25);
  return [r, g, b, a * 255];
}
async function paintOverlay(file, size, window) {
  // `size` is the whole layout's width in pixels; `window` the part of it to write, in those pixels
  const k = size / 1024;
  const data = Buffer.alloc(window.width * window.height * 4);
  for (let y = 0; y < window.height; y += 1) {
    const signed = (window.top + y + 0.5) / k - MID;
    for (let x = 0; x < window.width; x += 1) {
      const value = strongFace((window.left + x + 0.5) / k, signed);
      const i = (y * window.width + x) * 4;
      for (let c = 0; c < 4; c += 1) data[i + c] = Math.max(0, Math.min(255, Math.round(value[c])));
    }
  }
  await sharp(data, { raw: { width: window.width, height: window.height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(outDir, file));
}

// the head texture's window: measured from a built body's Head mesh when one is given
let rect = { x: 651, y: 186, w: 372, h: 686 }; // measured on a built body: face and scalp are one island
if (bodyGlb) {
  const { NodeIO } = require('@gltf-transform/core');
  const document = await new NodeIO().read(bodyGlb);
  const head = document.getRoot().listNodes().find((node) => node.getName() === 'Head')?.getMesh()?.listPrimitives()[0];
  if (!head) throw new Error('no Head mesh in ' + bodyGlb);
  const uv = head.getAttribute('TEXCOORD_0').getArray();
  const index = head.getIndices().getArray();
  const parent = Array.from({ length: uv.length / 2 }, (_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  // vertices that share a place in the layout belong together, whatever the mesh says
  const seen = new Map();
  for (let v = 0; v < uv.length / 2; v += 1) {
    const key = `${uv[v * 2].toFixed(5)},${uv[v * 2 + 1].toFixed(5)}`;
    if (seen.has(key)) parent[find(v)] = find(seen.get(key));
    else seen.set(key, v);
  }
  for (let i = 0; i < index.length; i += 3) {
    parent[find(index[i])] = find(index[i + 1]);
    parent[find(index[i + 1])] = find(index[i + 2]);
  }
  const boxes = new Map();
  for (let v = 0; v < uv.length / 2; v += 1) {
    const root = find(v);
    const box = boxes.get(root) ?? { x0: 9e9, y0: 9e9, x1: -9e9, y1: -9e9, n: 0 };
    box.x0 = Math.min(box.x0, uv[v * 2] * 1024);
    box.x1 = Math.max(box.x1, uv[v * 2] * 1024);
    box.y0 = Math.min(box.y0, uv[v * 2 + 1] * 1024);
    box.y1 = Math.max(box.y1, uv[v * 2 + 1] * 1024);
    box.n += 1;
    boxes.set(root, box);
  }
  const main = [...boxes.values()].sort((p, q) => q.n - p.n)[0];
  const PAD = 5;
  const x = Math.max(0, Math.floor(main.x0 - PAD));
  const y = Math.max(0, Math.floor(main.y0 - PAD));
  rect = { x, y, w: Math.min(1024, Math.ceil(main.x1 + PAD)) - x, h: Math.min(1024, Math.ceil(main.y1 + PAD)) - y };
  console.log('head window measured from', bodyGlb, JSON.stringify(rect));
}
await paintOverlay('strong_face_overlay_layout.png', 2048, { left: 0, top: 0, width: 2048, height: 2048 });
const density = 1024 / rect.w;
await paintOverlay('strong_face_overlay_head.png', Math.round(1024 * density), { left: Math.round(rect.x * density), top: Math.round(rect.y * density), width: 1024, height: Math.round(rect.h * density) });
fs.writeFileSync(path.join(outDir, 'strong_face_overlay.json'), JSON.stringify({ layout: 'MakeHuman skin layout, 1024 texels across; see pipeline/tools/optimize_glb.mjs', headWindow: rect, blend: 'alpha over the finished skin paint, before the texture is compressed', files: { layout: 'strong_face_overlay_layout.png', head: 'strong_face_overlay_head.png' } }, null, 2) + '\n');
console.log('textures written to', outDir);
