// Draws the room's own surface pictures, each with a matching normal map (OpenGL convention, green up):
// office carpet tiles, painted wall, mineral-fibre ceiling tile, the table's felt (one picture for the
// whole disc, with wear where hands and cards go) and the rail's dark leather.
//   node pipeline/room/make_surfaces.mjs [velour jpg] [leather jpg] [desk lamp colour jpg]
// Output: pipeline/room/tex/{carpet,wall,ceiling,felt,leather,lamp_black,lamp_cream}.jpg and *_nor.png
import sharp from 'sharp';

const OUT = 'pipeline/room/tex';
const [VELOUR = '.tools/dl/polyhaven/velour_velvet_diff.jpg', LEATHER = '.tools/dl/room/tex_fabric_leather_02/fabric_leather_02_diff.jpg'] = process.argv.slice(2);

const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

/** Value noise that repeats at the picture's edges, 0..1. */
function noise(size, cells, seed) {
  const r = random(seed);
  const grid = Float32Array.from({ length: cells * cells }, () => r());
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const fy = (y / size) * cells;
    const iy = Math.floor(fy);
    const ty = smooth(fy - iy);
    for (let x = 0; x < size; x += 1) {
      const fx = (x / size) * cells;
      const ix = Math.floor(fx);
      const tx = smooth(fx - ix);
      const a = grid[(iy % cells) * cells + (ix % cells)];
      const b = grid[(iy % cells) * cells + ((ix + 1) % cells)];
      const c = grid[((iy + 1) % cells) * cells + (ix % cells)];
      const d = grid[((iy + 1) % cells) * cells + ((ix + 1) % cells)];
      out[y * size + x] = mix(mix(a, b, tx), mix(c, d, tx), ty);
    }
  }
  return out;
}

function fbm(size, cells, octaves, seed, gain = 0.5) {
  const out = new Float32Array(size * size);
  let weight = 1;
  let total = 0;
  for (let o = 0; o < octaves; o += 1) {
    const layer = noise(size, Math.min(size / 2, cells * 2 ** o), seed + o * 17);
    for (let i = 0; i < out.length; i += 1) out[i] += layer[i] * weight;
    total += weight;
    weight *= gain;
  }
  for (let i = 0; i < out.length; i += 1) out[i] /= total;
  return out;
}

/** A height field as a tangent-space normal map; the picture repeats, so the slopes wrap. */
function normalMap(height, size, strength, wrap = true) {
  const out = Buffer.alloc(size * size * 3);
  const at = (x, y) => {
    if (wrap) return height[((y + size) % size) * size + ((x + size) % size)];
    return height[clamp(y, 0, size - 1) * size + clamp(x, 0, size - 1)];
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = -(at(x + 1, y) - at(x - 1, y)) * strength;
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 3;
      out[i] = Math.round((nx / l) * 127.5 + 127.5);
      out[i + 1] = Math.round((ny / l) * 127.5 + 127.5);
      out[i + 2] = Math.round((1 / l) * 127.5 + 127.5);
    }
  }
  return out;
}

const raw = (size) => ({ raw: { width: size, height: size, channels: 3 } });
async function save(name, colour, height, size, strength, wrap = true) {
  await sharp(colour, raw(size)).jpeg({ quality: 92 }).toFile(`${OUT}/${name}.jpg`);
  await sharp(normalMap(height, size, strength, wrap), raw(size)).png().toFile(`${OUT}/${name}_nor.png`);
  const stats = await sharp(`${OUT}/${name}.jpg`).stats();
  console.log(name, stats.channels.map((c) => Math.round(c.mean)).join(','));
}

// ---------------------------------------------------------------- carpet tiles
// Two by two tiles in the picture (it covers about 1.1 m): loop pile laid quarter-turned, so neighbours
// catch the light differently, with three fine accent lines across each tile and a seam between tiles.
{
  const size = 1024;
  const tile = size / 2;
  const colour = Buffer.alloc(size * size * 3);
  const height = new Float32Array(size * size);
  const r = random(11);
  const fibre = Float32Array.from({ length: size * size }, () => r());
  const drift = fbm(size, 8, 3, 3);
  const base = [[88, 91, 98], [78, 81, 89], [83, 87, 96], [92, 94, 99]];
  const accent = [152, 158, 168];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const tx = Math.floor(x / tile);
      const ty = Math.floor(y / tile);
      const turned = (tx + ty) % 2 === 1;
      const u = (x % tile) / tile;
      const v = (y % tile) / tile;
      const across = turned ? u : v; // runs across the pile rows
      const i = y * size + x;
      const rows = 0.5 + 0.5 * Math.sin(across * tile * (Math.PI / 3) + drift[i] * 5);
      const speck = fibre[i];
      const edge = Math.min(u, v, 1 - u, 1 - v) * tile; // pixels from the seam
      const seam = clamp(1 - edge / 2.5);
      let line = 0;
      for (const at of [0.22, 0.5, 0.78]) line = Math.max(line, clamp(1 - Math.abs(across - at) * tile / 3.2));
      const tone = (0.86 + 0.2 * rows + 0.14 * (speck - 0.5)) * (1 - 0.45 * seam) * (0.94 + 0.12 * drift[i]);
      const c = base[ty * 2 + tx];
      for (let k = 0; k < 3; k += 1) colour[i * 3 + k] = clamp(mix(c[k], accent[k], line * 0.55) * tone, 0, 255);
      height[i] = rows * 0.5 + speck * 0.35 - seam * 1.6 + line * 0.3;
    }
  }
  await save('carpet', colour, height, size, 1.5);
}

// ---------------------------------------------------------------- painted wall
// Emulsion over plaster: nearly even, a roller's fine stipple, the faintest clouding. Tinted by the build.
{
  const size = 512;
  const colour = Buffer.alloc(size * size * 3);
  const cloud = fbm(size, 3, 3, 21);
  const stipple = fbm(size, 96, 2, 22, 0.6);
  const r = random(23);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i += 1) {
    const tone = 0.975 + 0.03 * cloud[i] + 0.016 * (stipple[i] - 0.5) + 0.008 * (r() - 0.5);
    colour[i * 3] = clamp(238 * tone, 0, 255);
    colour[i * 3 + 1] = clamp(235 * tone, 0, 255);
    colour[i * 3 + 2] = clamp(228 * tone, 0, 255);
    height[i] = stipple[i] * 0.9 + cloud[i] * 0.4;
  }
  await save('wall', colour, height, size, 2.2);
}

// ---------------------------------------------------------------- ceiling tile
// Mineral fibre: off-white, with short fissures mostly one way and pin holes.
{
  const size = 512;
  const colour = Buffer.alloc(size * size * 3);
  const height = new Float32Array(size * size).fill(1);
  const mark = new Float32Array(size * size);
  const r = random(31);
  const dot = (x, y, depth) => {
    const i = ((Math.round(y) + size) % size) * size + ((Math.round(x) + size) % size);
    mark[i] = Math.max(mark[i], depth);
  };
  for (let n = 0; n < 1500; n += 1) {
    const x = r() * size;
    const y = r() * size;
    const length = 3 + r() * 11;
    const angle = (r() < 0.8 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.7;
    const depth = 0.35 + r() * 0.5;
    for (let s = 0; s < length; s += 0.7) dot(x + Math.cos(angle) * s, y + Math.sin(angle) * s + Math.sin(s * 0.9) * 0.6, depth);
  }
  for (let n = 0; n < 5000; n += 1) dot(r() * size, r() * size, 0.25 + r() * 0.35);
  const cloud = fbm(size, 4, 3, 32);
  const grain = fbm(size, 128, 2, 33);
  for (let i = 0; i < size * size; i += 1) {
    const tone = (0.95 + 0.05 * cloud[i] + 0.03 * (grain[i] - 0.5)) * (1 - 0.5 * mark[i]);
    colour[i * 3] = clamp(226 * tone, 0, 255);
    colour[i * 3 + 1] = clamp(224 * tone, 0, 255);
    colour[i * 3 + 2] = clamp(216 * tone, 0, 255);
    height[i] = grain[i] * 0.5 - mark[i] * 2.2;
  }
  await save('ceiling', colour, height, size, 1.6);
}

// ---------------------------------------------------------------- the table's felt
// One picture for the whole disc (it does not repeat): the nap of a velour photo, brushed unevenly,
// worn paler where the four players' hands and cards slide and in the middle where cards land.
{
  const size = 1024;
  const half = 0.485; // metres from the centre to the picture's edge; the felt's radius is 0.475
  const seats = [0, 1.83, Math.PI, -1.83];
  const source = await sharp(VELOUR).resize(512, 512, { fit: 'fill' }).greyscale().raw().toBuffer();
  let mean = 0;
  for (const v of source) mean += v;
  mean /= source.length;
  const brush = fbm(size, 5, 4, 41);
  const patchy = fbm(size, 20, 3, 42);
  const r = random(43);
  const colour = Buffer.alloc(size * size * 3);
  const height = new Float32Array(size * size);
  const fresh = [13, 66, 47];
  const worn = [52, 104, 74];
  const ring = { x: 0.33, y: 0.2, radius: 0.037 }; // where a cup stood (metres, picture axes)
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const i = py * size + px;
      // metres in Blender's axes: x to the player's left, y towards the player
      const x = (px / size - 0.5) * 2 * half;
      const y = (0.5 - py / size) * 2 * half;
      const nap = source[(py % 512) * 512 + (px % 512)] / mean;
      let wear = 0.5 * Math.exp(-(x * x + y * y) / (2 * 0.13 * 0.13));
      for (const a of seats) {
        const dx = Math.sin(a);
        const dy = Math.cos(a);
        const along = x * dx + y * dy - 0.31;
        const side = -x * dy + y * dx;
        wear += 0.85 * Math.exp(-(along * along) / (2 * 0.085 * 0.085) - (side * side) / (2 * 0.14 * 0.14));
      }
      wear = clamp(wear * (0.45 + 1.1 * patchy[i]));
      const stain = Math.abs(Math.hypot(x - ring.x, y - ring.y) - ring.radius) < 0.0022 ? 0.86 : 1;
      const tone = (0.74 + 0.5 * (nap - 0.5)) * (0.86 + 0.28 * brush[i]) * stain * (0.985 + 0.03 * r());
      for (let k = 0; k < 3; k += 1) colour[i * 3 + k] = clamp(mix(fresh[k], worn[k], wear * 0.75) * tone, 0, 255);
      height[i] = (nap - 1) * 7 + brush[i] * 0.6 - wear * 0.35;
    }
  }
  await save('felt', colour, height, size, 3.6, false);
}

// ---------------------------------------------------------------- the rail's leather
// The leather photo's grain, taken down to a dark oxblood brown.
{
  const size = 512;
  const grey = await sharp(LEATHER).resize(size, size, { fit: 'fill' }).greyscale().raw().toBuffer();
  let mean = 0;
  for (const v of grey) mean += v;
  mean /= grey.length;
  const colour = Buffer.alloc(size * size * 3);
  for (let i = 0; i < size * size; i += 1) {
    const tone = 0.55 + 0.45 * (grey[i] / mean);
    colour[i * 3] = clamp(60 * tone, 0, 255);
    colour[i * 3 + 1] = clamp(29 * tone, 0, 255);
    colour[i * 3 + 2] = clamp(24 * tone, 0, 255);
  }
  await sharp(colour, raw(size)).jpeg({ quality: 92 }).toFile(`${OUT}/leather.jpg`);
  console.log('leather');
}

// ---------------------------------------------------------------- the desk lamp in other paints
// The downloaded arm lamp is orange. Its paint (the strongly coloured pixels) is repainted black and cream,
// keeping the paint's own shading and chips; the bare metal is left as it is.
{
  const source = process.argv[4] ?? '.tools/dl/room/desk_lamp_arm_01/textures/desk_lamp_arm_01_diff_1k.jpg';
  const { data, info } = await sharp(source).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (const [name, paint] of [['lamp_black', [38, 40, 44]], ['lamp_cream', [216, 206, 182]]]) {
    const out = Buffer.from(data);
    for (let i = 0; i < out.length; i += 3) {
      const max = Math.max(data[i], data[i + 1], data[i + 2]);
      const min = Math.min(data[i], data[i + 1], data[i + 2]);
      const painted = data[i] > data[i + 2] ? clamp(((max ? (max - min) / max : 0) - 0.3) / 0.3) : 0;
      const shade = Math.min(1.05, max / 232);
      for (let k = 0; k < 3; k += 1) out[i + k] = clamp(mix(data[i + k], paint[k] * shade, painted), 0, 255);
    }
    await sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } }).jpeg({ quality: 90 }).toFile(`${OUT}/${name}.jpg`);
    console.log(name);
  }
}
