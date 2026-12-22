/**
 * Teeth, made in the web step: one clean upper row and a low, shaded lower one, in place of the stock
 * arches (photographed teeth, molars and gums, 7,000 triangles, 14 mm behind the lips).
 *
 * Real teeth do not follow a lip, but a mouth across a table is read by one thing: a light, even row
 * under the upper lip. The stock row bared the gum in a laugh and stayed hidden in a shout, where the
 * lower row and the molars showed instead. So the upper row here goes a share of the way with the upper
 * lip (`follow`) and comes down as the jaw opens (`drop`), and the lower row goes with the lower lip, a
 * little under its edge.
 *
 * All of `look.teeth` is optional: {follow, drop, rest, behind, crown, light, low}.
 */
import sharp from 'sharp';

const MID = 529.2;
const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const TEETH = {
  follow: 0.38, // share of the upper lip's own rise the upper row goes along with
  drop: 11, // mm it comes down at a full jawOpen
  rest: -1.6, // mm of its edge above the line the lips meet on (negative: behind the lower lip)
  behind: 5, // mm behind the upper lip's edge
  crown: 10.5, // mm, edge to gum
  light: 1, // how light the row is
  low: 1.6, // mm the lower row's top lies under the lower lip's edge
};
const WIDTHS = [8.4, 6.6, 7.4, 6.8, 6.6, 9]; // mm from the middle outwards, for an arch 27 mm to the side
const KEYS = /^(jaw|mouth)/;

const noted = new WeakMap();

/** Before the head's layout is packed: where the lips' edges are and how each expression moves them. */
export function noteLips(primitive, names) {
  const p = primitive.getAttribute('POSITION').getArray();
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const pick = (u0, u1, reach) => {
    const out = [];
    for (let v = 0; v < p.length / 3; v += 1) {
      const u = uv[v * 2] * 1024;
      if (u > u0 && u < u1 && Math.abs(uv[v * 2 + 1] * 1024 - MID) < reach) out.push(v);
    }
    return out;
  };
  const upper = pick(915, 922.5, 5);
  const lower = pick(933, 940, 5);
  const upY = Math.min(...upper.map((v) => p[v * 3 + 1]));
  const lowY = Math.max(...lower.map((v) => p[v * 3 + 1]));
  const up = upper.filter((v) => p[v * 3 + 1] < upY + 0.0012);
  const low = lower.filter((v) => p[v * 3 + 1] > lowY - 0.0012);
  const mean = (group, d, c) => group.reduce((sum, v) => sum + d[v * 3 + c], 0) / group.length;
  const moves = {};
  names.forEach((name, k) => {
    if (!KEYS.test(name)) return;
    const d = primitive.listTargets()[k].getAttribute('POSITION').getArray();
    moves[name] = { up: mean(up, d, 1), low: [0, 1, 2].map((c) => mean(low, d, c)) };
  });
  // the line of the upper lip's edge from the middle to the corner, as depth by distance from the middle
  const line = pick(917.5, 931, 24).map((v) => [Math.abs(p[v * 3]), p[v * 3 + 2]]).sort((a, b) => a[0] - b[0]);
  const corner = Math.max(...pick(924, 936, 26).map((v) => Math.abs(p[v * 3])));
  noted.set(primitive, { corner, upY, lowY, front: Math.min(...up.map((v) => p[v * 3 + 2])), moves, line });
}

/** The stock upper arch: how wide it is and how fast it falls back, as an ellipse. */
function archOf(teeth, jaw) {
  const p = teeth.getAttribute('POSITION').getArray();
  const still = [];
  let edge = Infinity;
  for (let v = 0; v < p.length / 3; v += 1) {
    if (Math.hypot(jaw[v * 3], jaw[v * 3 + 1], jaw[v * 3 + 2]) > 0.0005) continue;
    still.push(v);
    if (Math.abs(p[v * 3]) < 0.006) edge = Math.min(edge, p[v * 3 + 1]);
  }
  const bins = [];
  let wide = 0;
  for (const v of still) {
    if (p[v * 3 + 1] > edge + 0.006) continue;
    const x = Math.abs(p[v * 3]);
    wide = Math.max(wide, x);
    const b = Math.floor(x / 0.002);
    bins[b] = Math.max(bins[b] ?? -Infinity, p[v * 3 + 2]);
  }
  const front = Math.max(...bins.filter(Number.isFinite));
  let num = 0;
  let den = 0;
  bins.forEach((z, b) => {
    const x = (b + 0.5) * 0.002;
    if (!Number.isFinite(z) || x < 0.006 || x > wide * 0.92) return;
    const k = 1 - Math.sqrt(1 - (x / wide) ** 2);
    num += k * (front - z);
    den += k * k;
  });
  return { wide, deep: num / den };
}

/** One row as a strip bent round the arch. Rows go from behind the edge, round it and up the front. */
function row({ wide, deep, front, edge, crown, up, scale, slim, v0, v1 }) {
  // the arch by arc length
  const at = (t) => [wide * Math.sin(t), front - deep * (1 - Math.cos(t))];
  const STEPS = 400;
  const arc = [0];
  for (let i = 1; i <= STEPS; i += 1) {
    const [a, b] = [at(((i - 1) / STEPS) * 1.5), at((i / STEPS) * 1.5)];
    arc.push(arc[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const place = (s) => {
    const far = Math.abs(s);
    let i = 1;
    while (i < STEPS && arc[i] < far) i += 1;
    const t = ((i - 1 + (far - arc[i - 1]) / (arc[i] - arc[i - 1] || 1)) / STEPS) * 1.5;
    const [x, z] = at(t);
    const n = [deep * Math.sin(t), wide * Math.cos(t)];
    const l = Math.hypot(...n);
    return { x: Math.sign(s) * x, z, nx: (Math.sign(s) * n[0]) / l, nz: n[1] / l };
  };
  const cuts = [0];
  for (const w of WIDTHS) cuts.push(cuts.at(-1) + w * 0.001 * scale);
  const end = cuts.at(-1);
  const columns = [];
  for (const side of [-1, 1]) {
    for (let k = 0; k < WIDTHS.length; k += 1) for (const f of [0, 0.14, 0.5, 0.86]) columns.push([side * (cuts[k] + f * (cuts[k + 1] - cuts[k])), f, k]);
    columns.push([side * end, 0, WIDTHS.length - 1]);
  }
  columns.sort((a, b) => a[0] - b[0]);
  const line = columns.filter((c, i) => !i || c[0] - columns[i - 1][0] > 1e-6);
  // [mm up from the edge, mm outwards]
  const rows = up > 0 ? [[2.5, -3], [0.15, -1.7], [0, -0.75], [0.7, -0.1], [3, 0.15], [6.5, 0], [crown, -0.7], [crown + 4, -1.6]] : [[2.5, -3], [0.15, -1.7], [0, -0.75], [0.7, -0.1], [crown, 0]]; // (the lower lip is thin: a taller row came out of the chin)
  const position = [];
  const uvs = [];
  for (const [rise, out] of rows) {
    for (const [s, f, k] of line) {
      const { x, z, nx, nz } = place(s);
      const between = f === 0 ? 1 : f === 0.5 ? 0 : 0.18; // a shallow groove where two teeth meet
      const short = rise < 1 ? (between * 0.34 + (k === 1 ? 0.2 : k > 2 ? 0.25 : 0)) * 0.001 : 0; // round corners at the edge
      const deepIn = (out * slim - between * (rise > 0.5 && rise < crown ? 0.25 : 0.1)) * 0.001;
      position.push([x + nx * deepIn, edge + up * (rise * 0.001 + short), z + nz * deepIn]);
      uvs.push([0.5 + (0.5 * s) / end, v0 + (v1 - v0) * Math.min(1, Math.max(0, (rise + 1) / (crown + 5)))]);
    }
  }
  const index = [];
  const n = line.length;
  for (let r = 0; r + 1 < rows.length; r += 1) {
    for (let c = 0; c + 1 < n; c += 1) {
      const [a, b, d, e] = [r * n + c, r * n + c + 1, (r + 1) * n + c, (r + 1) * n + c + 1];
      if (up > 0) index.push(a, b, e, a, e, d);
      else index.push(a, e, b, a, d, e);
    }
  }
  return { position, uvs, index, cuts: cuts.map((c) => c / end), across: (far) => place(far * end).x };
}

function normals(position, index) {
  const out = position.map(() => [0, 0, 0]);
  for (let i = 0; i < index.length; i += 3) {
    const [A, B, C] = [0, 1, 2].map((k) => position[index[i + k]]);
    const [u, v] = [B.map((x, k) => x - A[k]), C.map((x, k) => x - A[k])];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (let k = 0; k < 3; k += 1) for (let c = 0; c < 3; c += 1) out[index[i + k]][c] += n[c];
  }
  return out.map((n) => n.map((c) => c / (Math.hypot(...n) || 1)));
}

/** The picture both rows share: the upper one above, the lower one below. */
async function picture({ cuts, across }, corner, crown, light) {
  const [W, H] = [512, 128];
  const out = Buffer.alloc(W * H * 3);
  const shades = Array.from({ length: W }, (_, x) => smooth(0.42, 0.93, across(Math.abs(((x + 0.5) / W) * 2 - 1)) / corner));
  for (let y = 0; y < H; y += 1) {
    const upper = y < H / 2;
    const rise = (((y % (H / 2)) + 0.5) / (H / 2)) * (crown + 5) - 1; // mm from the edge
    for (let x = 0; x < W; x += 1) {
      const far = Math.abs(((x + 0.5) / W) * 2 - 1);
      const x01 = shades[x];
      let gap = Infinity;
      for (const c of cuts) gap = Math.min(gap, Math.abs(far - c));
      const part = 1 - smooth(0.002, 0.011, gap);
      // daylight ends at the corners of the mouth: the row goes into the shade there, without an edge
      let k = light * (1 - 0.86 * x01) * (upper ? 1 : 0.4);
      k *= 1 - 0.11 * part * smooth(-0.5, 2.5, rise);
      k *= 1 - 0.5 * smooth(0.3, -0.9, rise); // round the edge, towards the tongue
      const gum = smooth(crown - 0.4, crown + 0.5, rise + 0.9 * part);
      const rgb = [242, 228, 207].map((c, i) => c + ([132, 66, 60][i] - c) * gum);
      rgb.forEach((c, i) => (out[(y * W + x) * 3 + i] = Math.round(Math.min(255, c * k))));
    }
  }
  return sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}

export async function layTeeth(document, headMesh, teethMesh, look, log = console.log) {
  const lips = noted.get(headMesh.listPrimitives()[0]);
  const [old] = teethMesh.listPrimitives();
  const names = teethMesh.getExtras()?.targetNames ?? [];
  const jaw = old.listTargets()[names.indexOf('jawOpen')]?.getAttribute('POSITION').getArray();
  if (!lips || !jaw) return false;
  const o = { ...TEETH, ...(look.teeth ?? {}) };
  const { wide, deep } = archOf(old, jaw);
  const scale = wide / 0.027;
  const front = lips.front - o.behind * 0.001;
  const shared = { wide, deep, scale };
  const upper = row({ ...shared, front, edge: lips.upY + o.rest * 0.001, crown: o.crown, up: 1, slim: 1, v0: 0, v1: 0.5 });
  const lower = row({ ...shared, wide: wide * 0.94, front: front - 0.005, edge: lips.lowY - o.low * 0.001, crown: 3, up: -1, slim: 0.8, scale: scale * 0.9, v0: 0.5, v1: 1 });
  const first = upper.position.length;
  const position = [...upper.position, ...lower.position];
  const index = [...upper.index, ...lower.index.map((i) => i + first)];
  const primitive = document.createPrimitive().setMaterial(old.getMaterial());
  const attribute = (type, array) => document.createAccessor().setType(type).setArray(array);
  primitive.setIndices(attribute('SCALAR', new Uint16Array(index)));
  primitive.setAttribute('POSITION', attribute('VEC3', new Float32Array(position.flat())));
  primitive.setAttribute('NORMAL', attribute('VEC3', new Float32Array(normals(position, index).flat())));
  primitive.setAttribute('TEXCOORD_0', attribute('VEC2', new Float32Array([...upper.uvs, ...lower.uvs].flat())));
  for (const name of ['JOINTS_0', 'WEIGHTS_0']) {
    const source = old.getAttribute(name);
    const one = source.getElement(0, []);
    const array = new (source.getArray().constructor)(position.length * 4);
    for (let v = 0; v < position.length; v += 1) array.set(one, v * 4);
    primitive.setAttribute(name, attribute('VEC4', array).setNormalized(source.getNormalized()));
  }
  // how the rows go along with the lips
  const kept = [];
  for (const [name, { up, low }] of Object.entries(lips.moves)) {
    let rise = name === 'mouthClose' || /^jaw|Roll/.test(name) ? 0 : up * o.follow;
    if (name === 'jawOpen') rise = -o.drop * 0.001;
    const sink = /^jaw/.test(name) ? low : /Roll|Pucker|Funnel/.test(name) ? [0, 0, 0] : [0, low[1], 0];
    if (Math.abs(rise) < 0.0002 && Math.hypot(...sink) < 0.0002) continue;
    const delta = new Float32Array(position.length * 3);
    for (let v = 0; v < position.length; v += 1) delta.set(v < first ? [0, rise, 0] : sink, v * 3);
    primitive.addTarget(document.createPrimitiveTarget(name).setAttribute('POSITION', attribute('VEC3', delta)));
    kept.push(name);
  }
  teethMesh.removePrimitive(old).addPrimitive(primitive);
  teethMesh.setExtras({ ...teethMesh.getExtras(), targetNames: kept }).setWeights(kept.map(() => 0));
  old.dispose();
  const base = primitive.getMaterial().getBaseColorTexture();
  base.setImage(await picture(upper, lips.corner, o.crown, o.light)).setMimeType('image/png');
  log(`teeth: ${index.length / 3} triangles, ${kept.length} expressions; front ${(front * 1000).toFixed(1)} mm (${o.behind} behind the lip), arch ${(wide * 1000).toFixed(1)} mm to the side, ${(deep * 1000).toFixed(1)} deep`);
  return true;
}
