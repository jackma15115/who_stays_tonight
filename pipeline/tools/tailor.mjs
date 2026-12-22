// Turns a flat-dyed garment into cut and sewn cloth: a colour texture (the dye by part, melange, twill, seams, stitching,
// folds) and a normal map (seams and folds), painted in the garment's own UV layout. That works because a MakeHuman
// garment's islands are its cut panels: an island's border is a seam, a hem or a lapel's edge.
//
// Overlay key: "tailor": {"<slot>": {"parts": ["jacket", ...]?, "weave": 1, "seams": 1, "folds": 1, "strain": 0..1,
//   "gaps": [{"at": [x, y], "size": [half width, half height], "color": "#f0f0ee"}]}}
//   strain   how much the cloth pulls: from the closed buttons, the armpits, the crotch
//   armpit   0..1: loose folds that hang slantwise from the armpit (a jacket worn all day) in the place of a star of creases
//   gaps     places on the front where the closing edge is pulled open and the shirt shows
//   cloth    what it is woven of: "jersey", "denim", "poplin", "flannel", "twill", "wool" (the default), knitted "rib" or "fisherman" (their ribs run
//            down the body and along the arm, whichever way the panel lies in the picture), or by dye: {"#dedee0": "poplin", "rest": "wool"}
//   relief   0..1: the garment's own shape (cloth that was draped: pipeline/outfits/props/drape.py) shades the picture, crests light, valleys dark; or by dye, as `cloth`
//   ribs     how strongly a knit's ribs are drawn (1): one number, or [their colour, their height]; under 1 they stay calm from the side
//   relief_soft  rounds in which that shade is evened out with its surroundings (0): against stair steps in a fold that runs across the mesh
//   hems     [{"from": the lowest height it holds for, "to": the highest, "deep": metres, "rib": true?}]: a turned hem with two rows of
//            stitches along the garment's open edges, or a knitted band there (a neck, a cuff)
//   quality  of both pictures in the file (88): less for a coarse knit, whose normal map is heavy
//   thread   the colour of the stitches ("#8a6a3c" on jeans); without it they are the cloth's own, darker
//            (only denim, twill and wool: the seams of a T-shirt beside them stay the shirt's)
//   plain    ["#dye", ...]: what is no cloth (buckles, buttons): no weave, seams or folds on it
//   bleed    texels past a panel's edge that still take its cloth (2): more where the library leaves a narrow opening in it (a pocket's)
//   fade     0..1: washed too often: paler on the crests, the seams and the thighs, greyer in the deep
//   marks    [{"at": [x, y], "size": [w, h], "svg": "...", "mode": "print" | "stain" | "line" | "relief", "worn": 0..1, "strength": 1,
//            "raise": metres, "on": "#dye"?, "back": true?}]: something printed, spilt or sewn on it, seen from the front (metres of the
//            rest pose; the svg's viewBox is 0 0 100 100). "raise" lifts the cloth there (a placket); "relief" does only that, white up and
//            black down by "raise" (a crease). "on" keeps it to the cloth of that dye.
// Folds are worked out in the rest pose (metres; y up, z forward) from the garment's own skeleton, so they fit any body.
import sharp from 'sharp';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const srgb = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const linear = (v) => (v <= 10.31475 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const hash = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise(x, y, z) {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [u, v, w] = [x - i, y - j, z - k].map((t) => t * t * (3 - 2 * t));
  let sum = 0;
  for (let a = 0; a < 2; a += 1) for (let b = 0; b < 2; b += 1) for (let c = 0; c < 2; c += 1) sum += hash(i + a, j + b, k + c) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
  return sum * 2 - 1;
}
/** Cloth bunches in sharp crests with wide valleys between them: phase in turns, 0..1 */
const crest = (turns) => (0.5 + 0.5 * Math.cos(turns * Math.PI * 2)) ** 2.2;

/** The height of the cloth over its cut, in metres, at a place of the rest pose. */
function foldHeight(p, joints, strain, buttons, armpit) {
  const [x, y, z] = p;
  const side = x < 0 ? 'r' : 'l';
  const wander = noise(x * 14, y * 14, z * 14);
  let h = 0;
  const [shoulder, elbow, wrist, hip, knee, ankle] = ['upperarm_', 'lowerarm_', 'hand_', 'thigh_', 'calf_', 'foot_'].map((n) => joints[n + side]);
  const chain = (a, b) => {
    const d = [0, 1, 2].map((c) => b[c] - a[c]);
    const long = Math.hypot(...d);
    const q = [x - a[0], y - a[1], z - a[2]];
    const along = (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / long;
    const out = [0, 1, 2].map((c) => q[c] - (d[c] / long) * along);
    return { along, long, off: Math.hypot(...out), out };
  };
  const upper = chain(shoulder, elbow);
  const fore = chain(elbow, wrist);
  const sleeve = Math.abs(x) > Math.abs(shoulder[0]) - 0.02 && y > wrist[1] - 0.08 && Math.min(upper.off, fore.off) < 0.13 ? smooth(Math.abs(shoulder[0]) - 0.02, Math.abs(shoulder[0]) + 0.04, Math.abs(x)) : 0;
  if (sleeve > 0) {
    // the elbow: rings that crowd on the inner side and run out to the back
    const from = upper.along < upper.long ? upper.along - upper.long : fore.along;
    const inner = 0.35 + 0.65 * smooth(-0.02, 0.05, z - elbow[2]);
    const turn = Math.atan2(upper.out[2], upper.out[1]);
    h += 0.0042 * sleeve * inner * crest(from / 0.027 + wander * 0.5 + turn * 0.22) * Math.exp(-((from / 0.062) ** 2));
    // along the arm: long, loose drags that wind round it
    h += 0.0022 * sleeve * crest(turn * 0.62 + from / 0.15 + wander * 0.6) * smooth(0.02, 0.09, Math.abs(from)) * smooth(0.27, 0.16, Math.abs(from));
    // stacked at the cuff
    const cuff = fore.along - fore.long;
    h += 0.0026 * sleeve * crest(cuff / 0.02 + wander * 0.7) * Math.exp(-(((cuff + 0.035) / 0.028) ** 2));
  }
  const trunk = 1 - sleeve;
  if (trunk > 0 && y > hip[1] - 0.05) {
    // the armpit: folds fan out from it over chest and back
    const px = Math.abs(x) - (Math.abs(shoulder[0]) - 0.03);
    const py = y - (shoulder[1] - 0.075);
    const r = Math.hypot(px, py);
    if (armpit) {
      // soft: three loose folds that hang from it slantwise towards the middle, the first the deepest
      const along = -px * 0.62 - py * 0.78;
      const beside = -px * 0.78 + py * 0.62 + 0.007 * wander;
      const from = smooth(-0.015, 0.03, along) * smooth(0.17, 0.07, along);
      for (const [n, at] of [0.004, 0.036, 0.066].entries()) h += armpit * 0.0036 * [1, 0.8, 0.45][n] * trunk * from * Math.exp(-(((beside - at - along * 0.12 * n) / (0.0085 + 0.03 * along)) ** 2));
    } else {
      h += (0.0026 + 0.0026 * strain) * trunk * crest(Math.atan2(py, -px) * 1.55 + wander * 0.35 + 0.2) * smooth(0.012, 0.04, r) * Math.exp(-((r / 0.095) ** 2));
    }
    // the closed buttons: the cloth is dragged towards them from both sides
    if (z > 0.03) {
      for (const [n, b] of buttons.entries()) {
        const bx = x - b[0];
        const by = y - b[1];
        const far = Math.hypot(bx, by);
        const tilt = Math.atan2(by, Math.abs(bx));
        const pull = n === 0 ? 1 : n === 1 ? 0.55 : 0.2;
        h += 0.0062 * strain * pull * trunk * crest(tilt * 1.75 + noise(x * 9, y * 9, 3) * 0.3) * smooth(0.01, 0.035, far) * Math.exp(-((far / 0.1) ** 2)) * smooth(1.45, 1.0, Math.abs(tilt));
      }
    }
    // the waist: slack above the hip
    h += 0.002 * trunk * crest((y + Math.abs(x) * 0.5) / 0.055 + wander * 0.7) * Math.exp(-(((y - hip[1] - 0.13) / 0.06) ** 2)) * smooth(0.05, 0.12, Math.abs(x));
  }
  if (y < hip[1] + 0.06 && y > ankle[1] - 0.06) {
    const down = hip[1] - y;
    h += (0.002 + 0.002 * strain) * crest(Math.atan2(down - 0.02, Math.abs(x)) * 1.9 + wander * 0.3) * smooth(0.02, 0.05, Math.hypot(x, down)) * Math.exp(-((Math.hypot(x, down) / 0.12) ** 2)); // from the crotch
    h += 0.0034 * crest((y - knee[1]) / 0.038 + wander * 0.55 + z * 2) * Math.exp(-(((y - knee[1]) / 0.075) ** 2)); // the knee
    h += 0.0036 * crest((y - ankle[1]) / 0.034 + wander * 0.6) * Math.exp(-(((y - ankle[1] - 0.05) / 0.045) ** 2)); // stacked on the shoe
  }
  return h;
}

const keyed = (at, i) => `${at[i * 3].toFixed(5)},${at[i * 3 + 1].toFixed(5)},${at[i * 3 + 2].toFixed(5)}`;

/** Edges with a face on one side only (points on a seam of the picture are one point): [vertex, vertex]. */
function openEdges(at, index) {
  const seen = new Map();
  for (let t = 0; t < index.length; t += 3) {
    for (let e = 0; e < 3; e += 1) {
      const [i, j] = [index[t + e], index[t + ((e + 1) % 3)]];
      const [a, b] = [keyed(at, i), keyed(at, j)];
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      seen.set(key, seen.has(key) ? null : [i, j]);
    }
  }
  return [...seen.values()].filter(Boolean);
}

/** Per vertex, how far it stands out from its surroundings (three rings wide), in parts of their distance: folds as the shape has them. */
function reliefOf(at, index, soft = 0) {
  const ids = new Map();
  const of = Int32Array.from({ length: at.length / 3 }, (_, i) => {
    const key = keyed(at, i);
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key);
  });
  const n = ids.size;
  const p = new Float64Array(n * 3);
  of.forEach((k, i) => { for (let c = 0; c < 3; c += 1) p[k * 3 + c] = at[i * 3 + c]; });
  const normal = new Float64Array(n * 3);
  const beside = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < index.length; t += 3) {
    const v = [0, 1, 2].map((e) => of[index[t + e]]);
    const [a, b] = [1, 2].map((e) => [0, 1, 2].map((c) => p[v[e] * 3 + c] - p[v[0] * 3 + c]));
    const cross = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    for (let e = 0; e < 3; e += 1) {
      for (let c = 0; c < 3; c += 1) normal[v[e] * 3 + c] += cross[c];
      beside[v[e]].add(v[(e + 1) % 3]).add(v[(e + 2) % 3]);
    }
  }
  // the surroundings: the mean of the neighbours, three times over
  let mean = p.slice();
  for (let round = 0; round < 3; round += 1) {
    const next = new Float64Array(n * 3);
    for (let i = 0; i < n; i += 1) {
      for (const j of beside[i]) for (let c = 0; c < 3; c += 1) next[i * 3 + c] += mean[j * 3 + c];
      for (let c = 0; c < 3; c += 1) next[i * 3 + c] = (next[i * 3 + c] / Math.max(1, beside[i].size) + mean[i * 3 + c]) / 2;
    }
    mean = next;
  }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const long = Math.hypot(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]) || 1;
    let wide = 0;
    for (const j of beside[i]) wide += Math.hypot(p[j * 3] - p[i * 3], p[j * 3 + 1] - p[i * 3 + 1], p[j * 3 + 2] - p[i * 3 + 2]);
    wide /= Math.max(1, beside[i].size);
    for (let c = 0; c < 3; c += 1) out[i] += ((p[i * 3 + c] - mean[i * 3 + c]) * normal[i * 3 + c]) / long;
    out[i] /= wide || 1;
  }
  let even = out; // a fold that runs across the mesh's rows is stepped like a stair: evened out with the neighbours
  for (let round = 0; round < soft; round += 1) even = even.map((v, i) => { let sum = 0; for (const j of beside[i]) sum += even[j]; return 0.4 * v + (0.6 * sum) / Math.max(1, beside[i].size); });
  return Float32Array.from(of, (k) => even[k]);
}

const linearHex = (colour) => [1, 3, 5].map((c) => linear(Number.parseInt(colour.slice(c, c + 2), 16)));

/** How each cloth looks close by: a factor on its colour (1 is the dye), from the place across and down the panel in metres. */
const CLOTH = {
  // a T-shirt: fine ribs that run down it, soft, a little uneven, with the bobbles of many washes
  jersey: (a, d, x, y, p) => 1 + 0.035 * Math.sin((a / 0.0024) * Math.PI * 2) + 0.075 * (hash(x, y >> 2, 5) - 0.5) + 0.05 * (hash(x, y, 6) - 0.5) + 0.05 * noise(p[0] * 24, p[1] * 24, p[2] * 24) - 0.10 * Math.max(0, noise(a * 420, d * 420, 3) - 0.55),
  // blue warp over pale weft: a steep twill, slubs that run down the cloth
  denim: (a, d, x, y, p) => 1 + 0.16 * Math.sin(((a * 1.6 + d) / 0.0042) * Math.PI * 2) + 0.42 * (hash(x, y >> 1, 1) - 0.5) + 0.22 * noise(a * 900, d * 60, 2) + 0.10 * noise(p[0] * 30, p[1] * 30, p[2] * 30),
  // work trousers: a fine twill, no slubs
  twill: (a, d, x, y, p) => 1 + 0.09 * Math.sin(((a + d) / 0.0044) * Math.PI * 2) + 0.12 * (hash(x, y >> 1, 1) - 0.5) + 0.09 * noise(p[0] * 34, p[1] * 34, p[2] * 34),
  // brushed cotton: the threads are gone under a nap that lies in small clouds, with fluff on it
  flannel: (a, d, x, y, p) => 1 + 0.07 * noise(p[0] * 210, p[1] * 210, p[2] * 210) + 0.06 * noise(p[0] * 60, p[1] * 60, p[2] * 60) + 0.05 * (hash(x, y, 5) - 0.5) + (hash(x, y, 7) > 0.9965 ? 0.22 : 0),
  // a shirt: close and even
  poplin: (a, d, x, y, p) => 1 + 0.03 * Math.sin((a / 0.0021) * Math.PI * 2) + 0.045 * (hash(x, y, 1) - 0.5) + 0.03 * noise(p[0] * 40, p[1] * 40, p[2] * 40),
};

/** A stitch of a knitted column: two slanting strands that meet in a V. */
const vee = (a, d, wide, tall) => {
  const side = Math.abs(((a / wide) % 1 + 1) % 1 - 0.5) * 2; // 0 in the middle of the column, 1 between two of them
  return Math.sin((d / tall - side * 0.55) * Math.PI * 2) * Math.sin(Math.min(1, (1 - side) * 1.6) * Math.PI * 0.5);
};
/** Small balls of wool where it rubs: 0..1 at a place, from cells of `cell` metres of which a share has one. */
const pills = (a, d, cell, share, r) => {
  const [i, j] = [Math.floor(a / cell), Math.floor(d / cell)];
  if (hash(i, j, 11) > share) return 0;
  const [x, y] = [(i + 0.25 + 0.5 * hash(i, j, 12)) * cell, (j + 0.25 + 0.5 * hash(i, j, 13)) * cell];
  return Math.max(0, 1 - Math.hypot(a - x, d - y) / (r * (0.6 + 0.6 * hash(i, j, 14))));
};
/** Knitted cloth, from metres across and along its ribs: [the factor on its colour, its height in metres]. */
const KNIT = {
  rib: (a, d, p) => {
    const c = Math.cos((a / 0.0074) * Math.PI * 2 + 0.15 * noise(p[0] * 9, p[1] * 9, p[2] * 9));
    const up = Math.max(-1, Math.min(1, c * 1.7));
    const ball = pills(a, d, 0.013, 0.16, 0.0016);
    return [1 + 0.17 * up - 0.13 * Math.max(0, -up) + 0.07 * vee(a, d, 0.0037, 0.0042) + 0.06 * noise(p[0] * 30, p[1] * 30, p[2] * 30) + 0.22 * ball, 0.0008 * up + 0.0009 * ball];
  },
  fisherman: (a, d, p) => {
    const c = Math.cos((a / 0.0125) * Math.PI * 2 + 0.3 * noise(p[0] * 7, p[1] * 7, p[2] * 7));
    const up = Math.max(-1, Math.min(1, c * 1.5 + 0.25));
    const v = vee(a - 0.0031, d, 0.00625, 0.0066);
    const ball = pills(a, d, 0.017, 0.2, 0.0021);
    return [1 + 0.08 * up - 0.11 * Math.max(0, -up) + 0.13 * v * (0.6 + 0.4 * up) + 0.07 * noise(p[0] * 26, p[1] * 26, p[2] * 26) + 0.2 * ball, 0.0014 * up + 0.0003 * v + 0.0012 * ball];
  },
};

/**
 * `colours`: per primitive, the linear dye of each vertex (three numbers), as the dye step made it. Paints both textures,
 * hangs them on every material of the document and takes the vertex dye away. Returns a line for the log.
 */
export async function tailor(document, spec, size = 1024) {
  const root = document.getRoot();
  const joints = {};
  for (const node of root.listNodes()) {
    const m = node.getWorldMatrix();
    joints[node.getName()] = [m[12], m[13], m[14]];
  }
  const S = size;
  const place = new Float32Array(S * S * 3); // rest position per texel
  const dye = new Float32Array(S * S * 3);
  const scaleU = new Float32Array(S * S); // metres per texel, across and down
  const scaleV = new Float32Array(S * S);
  const owner = new Int32Array(S * S).fill(-1); // the cut panel
  const near = new Float32Array(S * S).fill(-1e9); // how far inside its triangle (negative: bled past the edge)
  const relief = new Float32Array(S * S); // how the surface itself bends there: above 0 on a crest, below in a valley
  const edgeFar = new Float32Array(S * S).fill(9); // metres to the garment's nearest open edge that has a hem
  const edgeRun = new Float32Array(S * S); // and where along it (an angle round the garment)
  const edgeHem = new Int8Array(S * S).fill(-1);
  const drawEdge = (uv, at, i, j) => {
    const y = (at[i * 3 + 1] + at[j * 3 + 1]) / 2;
    const which = spec.hems.findIndex((h) => y >= h.from && y <= h.to);
    if (which < 0) return;
    const [a, b] = [i, j].map((k) => [uv[k * 2] * S, uv[k * 2 + 1] * S]);
    const steps = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) * 2) + 1;
    for (let s = 0; s <= steps; s += 1) {
      const f = s / steps;
      const [x, v] = [Math.floor(a[0] + (b[0] - a[0]) * f), Math.floor(a[1] + (b[1] - a[1]) * f)];
      if (x < 0 || v < 0 || x >= S || v >= S) continue;
      const k = v * S + x;
      edgeFar[k] = 0;
      edgeHem[k] = which;
    }
  };
  const buttons = [];
  const grain = new Map(); // per panel: how far its picture's two ways run along the grain, and their mean scales
  const knitted = JSON.stringify(spec.cloth ?? '').match(/"(rib|fisherman)"/);
  let base = 0;
  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const at = primitive.getAttribute('POSITION').getArray();
      const uv = primitive.getAttribute('TEXCOORD_0').getArray();
      const index = primitive.getIndices().getArray();
      const colour = primitive.getAttribute('COLOR_0')?.getArray();
      const count = at.length / 3;
      // panels: triangles that share vertices of the file (a UV seam doubles its vertices, so it parts them)
      const parent = Int32Array.from({ length: count }, (_, i) => i);
      const find = (a) => {
        while (parent[a] !== a) a = parent[a] = parent[parent[a]];
        return a;
      };
      const spot = new Map();
      for (let i = 0; i < count; i += 1) {
        const key = `${at[i * 3].toFixed(5)},${at[i * 3 + 1].toFixed(5)},${at[i * 3 + 2].toFixed(5)},${uv[i * 2].toFixed(4)},${uv[i * 2 + 1].toFixed(4)}`;
        if (spot.has(key)) parent[find(i)] = find(spot.get(key));
        else spot.set(key, i);
      }
      for (let t = 0; t < index.length; t += 3) {
        parent[find(index[t + 1])] = find(index[t]);
        parent[find(index[t + 2])] = find(index[t]);
      }
      const pieces = new Map();
      for (let i = 0; i < count; i += 1) {
        const e = pieces.get(find(i)) ?? { n: 0, sum: [0, 0, 0], lo: [9, 9, 9], hi: [-9, -9, -9] };
        e.n += 1;
        for (let c = 0; c < 3; c += 1) {
          e.sum[c] += at[i * 3 + c];
          e.lo[c] = Math.min(e.lo[c], at[i * 3 + c]);
          e.hi[c] = Math.max(e.hi[c], at[i * 3 + c]);
        }
        pieces.set(find(i), e);
      }
      // buttons down the front: small round pieces near the middle, in front of the trunk
      for (const e of pieces.values()) {
        const wide = Math.max(...e.hi.map((v, c) => v - e.lo[c]));
        const mid = e.sum.map((v) => v / e.n);
        if (wide < 0.032 && Math.abs(mid[0]) < 0.05 && mid[2] > 0.05 && !buttons.some((b) => Math.hypot(b[0] - mid[0], b[1] - mid[1]) < 0.02)) buttons.push(mid);
      }
      const shape = spec.relief ? reliefOf(at, index, spec.relief_soft) : null;
      if (spec.hems) for (const [i, j] of openEdges(at, index)) drawEdge(uv, at, i, j);
      for (let t = 0; t < index.length; t += 3) {
        const v = [index[t], index[t + 1], index[t + 2]];
        const p = v.map((i) => [uv[i * 2] * S, uv[i * 2 + 1] * S]);
        const q = v.map((i) => [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]);
        const [e1, e2] = [1, 2].map((n) => [p[n][0] - p[0][0], p[n][1] - p[0][1]]);
        const det = e1[0] * e2[1] - e2[0] * e1[1];
        if (Math.abs(det) < 1e-9) continue;
        const du = [0, 1, 2].map((c) => ((q[1][c] - q[0][c]) * e2[1] - (q[2][c] - q[0][c]) * e1[1]) / det);
        const dv = [0, 1, 2].map((c) => ((q[2][c] - q[0][c]) * e1[0] - (q[1][c] - q[0][c]) * e2[0]) / det);
        const [mu, mv] = [Math.hypot(...du), Math.hypot(...dv)];
        if (knitted) {
          const mid = [0, 1, 2].map((c) => (q[0][c] + q[1][c] + q[2][c]) / 3);
          const side = mid[0] < 0 ? 'r' : 'l';
          const [sh, wr] = [joints[`upperarm_${side}`], joints[`hand_${side}`]];
          const way = Math.abs(mid[0]) > Math.abs(sh[0]) ? [0, 1, 2].map((c) => wr[c] - sh[c]) : [0, 1, 0];
          const long = Math.hypot(...way);
          const g = grain.get(base + find(v[0])) ?? { u: 0, v: 0, su: 0, sv: 0, n: 0 };
          const area = Math.abs(det);
          g.u += (area * Math.abs(du[0] * way[0] + du[1] * way[1] + du[2] * way[2])) / (mu * long || 1);
          g.v += (area * Math.abs(dv[0] * way[0] + dv[1] * way[1] + dv[2] * way[2])) / (mv * long || 1);
          g.su += area * mu;
          g.sv += area * mv;
          g.n += area;
          grain.set(base + find(v[0]), g);
        }
        const pad = spec.bleed ?? 2; // texels past a triangle's edge that still take it: an opening in the cloth narrower than twice that shows no grey
        const [x0, x1] = [Math.max(0, Math.floor(Math.min(...p.map((a) => a[0])) - pad)), Math.min(S - 1, Math.ceil(Math.max(...p.map((a) => a[0])) + pad))];
        const [y0, y1] = [Math.max(0, Math.floor(Math.min(...p.map((a) => a[1])) - pad)), Math.min(S - 1, Math.ceil(Math.max(...p.map((a) => a[1])) + pad))];
        const edge = (i, j, x, y) => (((p[j][0] - p[i][0]) * (y - p[i][1]) - (p[j][1] - p[i][1]) * (x - p[i][0])) / Math.hypot(p[j][0] - p[i][0], p[j][1] - p[i][1])) * Math.sign(det);
        for (let y = y0; y <= y1; y += 1) {
          for (let x = x0; x <= x1; x += 1) {
            const inside = Math.min(0, edge(0, 1, x + 0.5, y + 0.5), edge(1, 2, x + 0.5, y + 0.5), edge(2, 0, x + 0.5, y + 0.5));
            const i = y * S + x;
            if (inside < -pad || inside <= near[i]) continue;
            near[i] = inside;
            const a = ((x + 0.5 - p[0][0]) * e2[1] - (y + 0.5 - p[0][1]) * e2[0]) / det;
            const b = ((y + 0.5 - p[0][1]) * e1[0] - (x + 0.5 - p[0][0]) * e1[1]) / det;
            for (let c = 0; c < 3; c += 1) {
              place[i * 3 + c] = q[0][c] + (q[1][c] - q[0][c]) * a + (q[2][c] - q[0][c]) * b;
              dye[i * 3 + c] = colour ? Math.max(0, colour[v[0] * 3 + c] + (colour[v[1] * 3 + c] - colour[v[0] * 3 + c]) * a + (colour[v[2] * 3 + c] - colour[v[0] * 3 + c]) * b) : 0.5;
            }
            if (shape) relief[i] = shape[v[0]] + (shape[v[1]] - shape[v[0]]) * a + (shape[v[2]] - shape[v[0]]) * b;
            scaleU[i] = mu;
            scaleV[i] = mv;
            owner[i] = base + find(v[0]);
          }
        }
      }
      base += count;
      primitive.setAttribute('COLOR_0', null);
    }
  }
  buttons.sort((a, b) => b[1] - a[1]);
  // how far each texel lies from its panel's edge, in texels (two sweeps; enough for the few texels that count)
  const rim = new Float32Array(S * S);
  for (let i = 0; i < S * S; i += 1) rim[i] = owner[i] >= 0 && near[i] >= -0.5 ? 1e3 : 0;
  const relax = (i, j, d) => {
    if (rim[j] + d < rim[i]) rim[i] = rim[j] + d;
  };
  for (let y = 1; y < S - 1; y += 1) for (let x = 1; x < S - 1; x += 1) { const i = y * S + x; relax(i, i - 1, 1); relax(i, i - S, 1); relax(i, i - S - 1, 1.414); relax(i, i - S + 1, 1.414); }
  for (let y = S - 2; y > 0; y -= 1) for (let x = S - 2; x > 0; x -= 1) { const i = y * S + x; relax(i, i + 1, 1); relax(i, i + S, 1); relax(i, i + S + 1, 1.414); relax(i, i + S - 1, 1.414); }

  if (spec.hems) {
    const step = (i, j, d) => {
      if (owner[j] !== owner[i] || owner[i] < 0) return;
      const far = edgeFar[j] + d * (Math.abs(i - j) === 1 ? scaleU[i] : Math.abs(i - j) === S ? scaleV[i] : (scaleU[i] + scaleV[i]) / 2);
      if (far < edgeFar[i]) [edgeFar[i], edgeHem[i]] = [far, edgeHem[j]];
    };
    for (let round = 0; round < 2; round += 1) {
      for (let y = 1; y < S - 1; y += 1) for (let x = 1; x < S - 1; x += 1) { const i = y * S + x; step(i, i - 1, 1); step(i, i - S, 1); step(i, i - S - 1, 1.414); step(i, i - S + 1, 1.414); }
      for (let y = S - 2; y > 0; y -= 1) for (let x = S - 2; x > 0; x -= 1) { const i = y * S + x; step(i, i + 1, 1); step(i, i + S, 1); step(i, i + S + 1, 1.414); step(i, i + S - 1, 1.414); }
    }
    // where along a neck or a cuff: the angle about the middle of that edge (ribbed cuffs are a pair: each has its own middle)
    const nearest = spec.hems.map(() => 9);
    for (let i = 0; i < S * S; i += 1) if (edgeFar[i] === 0 && edgeHem[i] >= 0) nearest[edgeHem[i]] = Math.min(nearest[edgeHem[i]], Math.abs(place[i * 3]));
    const ring = (i) => edgeHem[i] * 2 + (spec.hems[edgeHem[i]].rib && nearest[edgeHem[i]] > 0.04 && place[i * 3] > 0 ? 1 : 0);
    const middles = spec.hems.flatMap(() => [[0, 0, 0, 0], [0, 0, 0, 0]]);
    for (let i = 0; i < S * S; i += 1) if (edgeFar[i] === 0 && edgeHem[i] >= 0) { const m = middles[ring(i)]; for (let c = 0; c < 3; c += 1) m[c] += place[i * 3 + c]; m[3] += 1; }
    for (let i = 0; i < S * S; i += 1) {
      if (edgeHem[i] < 0) continue;
      const m = middles[ring(i)];
      edgeRun[i] = Math.atan2(place[i * 3] - m[0] / m[3], place[i * 3 + 2] - m[2] / m[3]);
    }
  }
  const cloths = typeof spec.cloth === 'string' ? { rest: spec.cloth } : spec.cloth;
  const kinds = Object.entries(cloths ?? {}).filter(([key]) => key !== 'rest').map(([key, kind]) => [linearHex(key), kind]);
  const clothAt = (i) => {
    for (const [rgb, kind] of kinds) if (Math.hypot(rgb[0] - dye[i * 3], rgb[1] - dye[i * 3 + 1], rgb[2] - dye[i * 3 + 2]) < 0.02) return kind;
    return cloths?.rest;
  };
  const ribs = [spec.ribs ?? 1].flat();
  ribs[1] ??= ribs[0];
  /** Knitted cloth at a texel: its colour's factor and height, or null for any other. */
  const knitAt = (i) => {
    const knit = KNIT[clothAt(i)];
    const g = grain.get(owner[i]);
    if (!knit || !g) return null;
    const [across, along] = g.u > g.v ? [Math.floor(i / S) * (g.sv / g.n), (i % S) * (g.su / g.n)] : [(i % S) * (g.su / g.n), Math.floor(i / S) * (g.sv / g.n)];
    const [colour, height] = knit(across, along, [place[i * 3], place[i * 3 + 1], place[i * 3 + 2]]);
    return [1 + ribs[0] * (colour - 1), ribs[1] * height];
  };
  const thread = spec.thread ? linearHex(spec.thread) : null;
  const sewnOn = (i) => ['denim', 'twill', 'wool', undefined].includes(clothAt(i));
  const reliefs = typeof spec.relief === 'object' ? Object.entries(spec.relief).filter(([key]) => key !== 'rest').map(([key, k]) => [linearHex(key), k]) : [];
  const bare = (spec.plain ?? []).map(linearHex);
  const isBare = (i) => bare.some((rgb) => Math.hypot(rgb[0] - dye[i * 3], rgb[1] - dye[i * 3 + 1], rgb[2] - dye[i * 3 + 2]) < 0.012);
  const { fade = 0 } = spec;
  const marks = [];
  for (const m of spec.marks ?? []) {
    const w = 700;
    const h = Math.round((w * m.size[1]) / m.size[0]);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${w}" height="${h}" preserveAspectRatio="none">${m.svg}</svg>`;
    marks.push({ worn: 0, strength: 1, mode: 'print', ...m, dye: m.on ? linearHex(m.on) : null, w, h, px: await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer() });
  }
  /** Where in a mark's picture a texel lies (the index of its pixel), or -1. */
  const inMark = (m, i) => {
    const [px, py, pz] = [place[i * 3], place[i * 3 + 1], place[i * 3 + 2]];
    if (m.back ? pz > 0 : pz < 0) return -1;
    if (m.dye && Math.hypot(m.dye[0] - dye[i * 3], m.dye[1] - dye[i * 3 + 1], m.dye[2] - dye[i * 3 + 2]) > 0.02) return -1;
    const u = ((m.back ? -1 : 1) * (px - m.at[0])) / m.size[0] + 0.5;
    const v = (m.at[1] - py) / m.size[1] + 0.5;
    return u < 0 || v < 0 || u >= 1 || v >= 1 ? -1 : (Math.floor(v * m.h) * m.w + Math.floor(u * m.w)) * 4;
  };
  const stitch = (at, run, wide = 0.0009, long = 0.0034) => Math.exp(-((at / wide) ** 2)) * (((run / long) % 1 + 1) % 1 < 0.68 ? 1 : 0);

  const { weave = 1, seams = 1, folds = 1, strain = 0, armpit = 0, gaps = [] } = spec;
  // an open edge is a fold, not a seam: no dark line and no stitches of a seam along it
  if (spec.hems) for (let i = 0; i < S * S; i += 1) if (edgeHem[i] >= 0 && edgeFar[i] < 0.012 && edgeFar[i] < (rim[i] + 2.5) * Math.max(scaleU[i], scaleV[i])) rim[i] = 40;
  const height = new Float32Array(S * S);
  const loops = knitted ? new Float32Array(S * S) : null; // the ribs of a knit, kept apart from the folds
  for (let i = 0; i < S * S; i += 1) {
    if (owner[i] < 0 || isBare(i)) continue;
    const light = 0.3 * dye[i * 3] + 0.59 * dye[i * 3 + 1] + 0.11 * dye[i * 3 + 2];
    const cloth = light < 0.6 ? 1 : 0.4; // a shirt is thinner and lies closer
    height[i] = folds * cloth * foldHeight([place[i * 3], place[i * 3 + 1], place[i * 3 + 2]], joints, strain, buttons, armpit);
    height[i] -= seams * 0.0011 * Math.exp(-((rim[i] / 1.6) ** 2));
    if (loops) loops[i] = weave * (knitAt(i)?.[1] ?? 0);
    for (const m of marks) {
      if (!m.raise) continue;
      const k = inMark(m, i);
      if (k >= 0) height[i] += m.raise * (m.px[k + 3] / 255) * (m.mode === 'relief' ? m.px[k] / 127.5 - 1 : 1);
    }
    if (edgeHem[i] >= 0) {
      const hem = spec.hems[edgeHem[i]];
      const inside = smooth(hem.deep + 0.0008, hem.deep - 0.0008, edgeFar[i]);
      height[i] += inside * 0.0009; // cloth on cloth
      if (hem.rib) height[i] += inside * 0.0007 * Math.sin(edgeRun[i] * (hem.ribs ?? 150));
      else {
        height[i] += 0.0006 * inside * noise(place[i * 3] * 130, place[i * 3 + 1] * 130, place[i * 3 + 2] * 130); // it never lies quite flat
        for (const row of [hem.deep - 0.002, hem.deep - 0.007]) height[i] -= 0.0007 * Math.exp(-(((edgeFar[i] - row) / 0.0011) ** 2));
      }
    }
  }
  const colourOut = Buffer.alloc(S * S * 3);
  const normalOut = Buffer.alloc(S * S * 3);
  const opened = gaps.map((g) => ({ ...g, rgb: [1, 3, 5].map((c) => linear(Number.parseInt(g.color.slice(c, c + 2), 16))) }));
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const i = y * S + x;
      if (owner[i] < 0) {
        colourOut.fill(128, i * 3, i * 3 + 3);
        normalOut.set([128, 128, 255], i * 3);
        continue;
      }
      const same = (j) => (owner[j] === owner[i] ? height[j] : height[i]);
      const [l, r] = [same(x ? i - 1 : i), same(x < S - 1 ? i + 1 : i)];
      const [u, d] = [same(y ? i - S : i), same(y < S - 1 ? i + S : i)];
      const rib = loops ? (j) => (owner[j] === owner[i] ? loops[j] : loops[i]) : () => 0;
      const nx = -(r - l + rib(x < S - 1 ? i + 1 : i) - rib(x ? i - 1 : i)) / 2 / Math.max(scaleU[i], 1e-5);
      const ny = (d - u + rib(y < S - 1 ? i + S : i) - rib(y ? i - S : i)) / 2 / Math.max(scaleV[i], 1e-5); // glTF: green points up the picture
      const long = Math.hypot(nx, ny, 1);
      normalOut.set([128 + (127 * nx) / long, 128 + (127 * ny) / long, 128 + 127 / long].map(Math.round), i * 3);

      const [px, py, pz] = [place[i * 3], place[i * 3 + 1], place[i * 3 + 2]];
      if (isBare(i)) {
        colourOut.set([0, 1, 2].map((c) => Math.round(srgb(Math.min(1, dye[i * 3 + c])))), i * 3);
        continue;
      }
      let shade = 1;
      // the wool: flecks of lighter and darker yarn, and a twill that runs up to the right
      const across = x * scaleU[i];
      const down = y * scaleV[i];
      const fleck = hash(x, y, 1) - 0.5;
      const twill = Math.sin(((across + down) / 0.0052) * Math.PI * 2);
      const plain = 0.3 * dye[i * 3] + 0.59 * dye[i * 3 + 1] + 0.11 * dye[i * 3 + 2] > 0.6; // a white shirt: smooth cotton
      const kind = clothAt(i);
      if (KNIT[kind]) shade *= 1 + weave * ((knitAt(i)?.[0] ?? 1) - 1);
      else if (CLOTH[kind]) shade *= 1 + weave * (CLOTH[kind](across, down, x, y, [px, py, pz]) - 1);
      else shade *= 1 + (plain ? 0.12 : 1) * weave * (0.2 * fleck + 0.09 * twill + 0.07 * noise(px * 60, py * 60, pz * 60));
      const lift = typeof spec.relief === 'object' ? (reliefs.find(([rgb]) => Math.hypot(rgb[0] - dye[i * 3], rgb[1] - dye[i * 3 + 1], rgb[2] - dye[i * 3 + 2]) < 0.02)?.[1] ?? spec.relief.rest ?? 0) : spec.relief;
      if (lift) shade *= 1 + lift * Math.max(-0.34, Math.min(0.12, relief[i] * (relief[i] < 0 ? 1.5 : 0.6)));
      // folds: light gathers on the crests, the valleys between lie in shade
      const open = height[i] - (l + r + u + d) / 4;
      shade *= 1 + Math.max(-0.3, Math.min(0.22, open * 900));
      shade *= 0.9 + 0.1 * smooth(0, 0.004, height[i]) + 0.04;
      // seams: a dark line, its lip catching light, and a row of stitches beside it
      shade *= 1 - seams * 0.5 * Math.exp(-((rim[i] / 1.1) ** 2));
      shade *= 1 + seams * 0.16 * Math.exp(-(((rim[i] - 2.6) / 0.9) ** 2));
      shade *= 1 - seams * 0.2 * Math.exp(-(((rim[i] - 5) / 0.7) ** 2)) * ((x + y) % 5 < 3 ? 1 : 0);
      const rgb = [0, 1, 2].map((c) => dye[i * 3 + c] * shade);
      if (fade) {
        // where it rubs: crests, the lips of seams, the tops of the thighs and the knees; paler and greyer there
        let rub = 0.55 * Math.max(0, Math.min(1, relief[i] * 6)) + 0.5 * Math.exp(-(((rim[i] - 3) / 2) ** 2)) * (0.5 + 0.5 * noise(px * 160, py * 160, pz * 160));
        const hip = joints.thigh_l;
        const knee = joints.calf_l;
        if (hip && py < hip[1] + 0.02) {
          const side = Math.abs(px) - (Math.abs(hip[0]) + (Math.abs(knee[0]) - Math.abs(hip[0])) * Math.max(0, Math.min(1, (hip[1] - py) / (hip[1] - knee[1]))));
          rub += 0.75 * Math.exp(-((side / 0.05) ** 2)) * smooth(0.0, 0.07, pz) * smooth(hip[1] + 0.02, hip[1] - 0.10, py) * smooth(knee[1] - 0.13, knee[1] - 0.02, py) * (0.75 + 0.25 * noise(px * 22, py * 22, 1));
        }
        rub = Math.min(1, rub) * fade;
        const grey = 0.3 * rgb[0] + 0.59 * rgb[1] + 0.11 * rgb[2];
        for (let c = 0; c < 3; c += 1) rgb[c] += ((grey * 0.45 + rgb[c] * 0.55) * 1.9 + 0.02 - rgb[c]) * rub * 0.6;
      }
      if (edgeHem[i] >= 0) {
        const hem = spec.hems[edgeHem[i]];
        const far = edgeFar[i];
        const inside = smooth(hem.deep + 0.0008, hem.deep - 0.0008, far);
        let k = 1 - 0.30 * Math.exp(-(((far - hem.deep) / 0.0014) ** 2)); // the step where it ends
        if (hem.rib) k *= 1 + inside * 0.16 * Math.sin(edgeRun[i] * (hem.ribs ?? 150));
        k *= 1 - 0.22 * Math.exp(-((far / 0.0016) ** 2)); // the fold of the edge
        for (let c = 0; c < 3; c += 1) rgb[c] *= k;
        if (!hem.rib) {
          const run = px * 1.0 + pz * 0.9 + py * 0.3;
          const sewn = Math.max(stitch(far - hem.deep + 0.002, run), stitch(far - hem.deep + 0.007, run));
          for (let c = 0; c < 3; c += 1) rgb[c] += ((thread && sewnOn(i) ? thread[c] * 0.9 : rgb[c] * 0.62) - rgb[c]) * sewn * 0.85;
        }
      }
      if (thread && sewnOn(i)) {
        const sewn = stitch((rim[i] - 5) * scaleU[i], (x + y) * scaleU[i]) * seams * 0.8;
        for (let c = 0; c < 3; c += 1) rgb[c] += (thread[c] * 0.9 - rgb[c]) * sewn;
      }
      for (const m of marks) {
        const k = m.mode === 'relief' ? -1 : inMark(m, i);
        if (k < 0) continue;
        let a = (m.px[k + 3] / 255) * m.strength;
        if (!a) continue;
        if (m.mode === 'print') {
          // a print cracks with the folds and goes thin in the wash
          const crack = Math.abs(noise(px * 95, py * 140, 7)) < 0.045 ? 0.55 : 1;
          a *= 1 - m.worn * Math.max(0, Math.min(1, 0.35 + 0.9 * noise(px * 34, py * 34, 4) + 0.5 * (hash(x, y, 9) - 0.5)));
          a *= crack ** m.worn;
        }
        const ink = [0, 1, 2].map((c) => linear(m.px[k + c]));
        for (let c = 0; c < 3; c += 1) rgb[c] = m.mode === 'stain' ? rgb[c] * (1 - a + a * ink[c]) : rgb[c] + (ink[c] * shade ** 0.8 - rgb[c]) * a;
      }
      for (const g of opened) {
        // the closing edge pulled open: a lens of shirt, dark where the cloth's edge stands over it
        if (pz < 0.04 || dye[i * 3 + 2] < dye[i * 3] * 1.2) continue;
        const v = (py - g.at[1]) / g.size[1];
        if (Math.abs(v) >= 1.1) continue;
        const half = g.size[0] * Math.max(0, 1 - v * v) ** 0.8;
        const off = Math.abs(px - g.at[0]);
        const inside = smooth(half + 0.0012, half - 0.0012, off);
        const lip = Math.exp(-(((off - half) / 0.0024) ** 2)) * smooth(1.1, 0.8, Math.abs(v));
        const shirt = 0.42 + 0.5 * smooth(half, half * 0.35, off);
        for (let c = 0; c < 3; c += 1) rgb[c] = (rgb[c] + (g.rgb[c] * shirt - rgb[c]) * inside) * (1 - 0.55 * lip * (1 - inside * 0.4));
      }
      for (let c = 0; c < 3; c += 1) colourOut[i * 3 + c] = Math.max(0, Math.min(255, Math.round(srgb(Math.max(0, rgb[c])))));
    }
  }
  if (spec.hems) {
    // the colour goes on past the cut edges, or a hem mixes with the blank beside its panel from a distance
    const full = Uint8Array.from(owner, (o) => (o > 0 ? 1 : 0));
    for (let round = 0; round < 8; round += 1) {
      const add = [];
      for (let y = 1; y < S - 1; y += 1) for (let x = 1; x < S - 1; x += 1) {
        const i = y * S + x;
        if (full[i]) continue;
        const from = [i - 1, i + 1, i - S, i + S].find((j) => full[j]);
        if (from !== undefined) add.push([i, from]);
      }
      for (const [i, from] of add) {
        for (let c = 0; c < 3; c += 1) { colourOut[i * 3 + c] = colourOut[from * 3 + c]; normalOut[i * 3 + c] = normalOut[from * 3 + c]; }
        full[i] = 1;
      }
    }
  }
  const raw = { raw: { width: S, height: S, channels: 3 } };
  const colourMap = document.createTexture('tailored').setMimeType('image/png').setImage(await sharp(colourOut, raw).png().toBuffer());
  const normalMap = document.createTexture('tailored_normal').setMimeType('image/png').setImage(await sharp(normalOut, raw).png().toBuffer());
  for (const material of root.listMaterials()) material.setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(colourMap).setNormalTexture(normalMap);
  return `${new Set(owner).size - 1} panels sewn at ${S} px, ${buttons.length} buttons down the front`;
}
