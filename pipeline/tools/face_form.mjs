/**
 * The last strokes on a face's form, put on in the web step.
 *
 * Blender makes the head (stock targets, then the warps of build_character.py). What the stock
 * head never gets from there is the small form a face is read by from the front: a round tip on
 * the nose, wings with a groove behind them, nostrils one can see into, the two ridges of the
 * philtrum, a mouth with corners, a chin that stands apart from the lip. Here they are put on as
 * dabs: soft pushes of the skin, placed from landmarks every head has at the same places of the
 * skin layout, in millimetres of a nose 25 mm wide (scaled to the nose at hand).
 *
 * A dab:
 *   at     landmark it is measured from (see `landmarks`)
 *   off    [out, up, forward] from there, mm; `out` is away from the middle of the face, and a
 *          dab with an `out` is put on both sides
 *   r      reach, mm: a number or [out, up, forward]; nothing moves beyond it
 *   core   0..1: the share of the reach that gets all of it (without it the push falls off from the middle)
 *   move   [out, up, forward], mm at the dab's middle
 *   swell  mm along the skin's own normal (negative: in)
 *   ball   radius, mm: draws the skin onto a ball of this size round the dab's middle, `by` (0..1) of the way
 *   relax  rounds of smoothing under the dab, `by` (0..1) each
 *
 * Every dab works on places in space, so seams of the layout and the linings of nose and mouth go
 * along, and all shape keys keep their own movement on top. Nothing here may reach the neck's seam
 * or the lids' edges.
 */
import fs from 'node:fs';

const MID = 529.2;

const smooth = (a, b, v) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const edge = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a);

/** Welded view of the head: every place once, with its neighbours and triangles. */
function weld(primitive) {
  const p = primitive.getAttribute('POSITION').getArray();
  const uv = primitive.getAttribute('TEXCOORD_0').getArray();
  const index = primitive.getIndices().getArray();
  const count = p.length / 3;
  const of = new Int32Array(count);
  const seen = new Map();
  const place = [];
  const layout = []; // the place in the layout of its first copy on the face's own island
  for (let v = 0; v < count; v += 1) {
    const key = `${p[v * 3].toFixed(6)},${p[v * 3 + 1].toFixed(6)},${p[v * 3 + 2].toFixed(6)}`;
    let at = seen.get(key);
    if (at === undefined) {
      at = place.length;
      seen.set(key, at);
      place.push([p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]);
      layout.push([uv[v * 2] * 1024, uv[v * 2 + 1] * 1024 - MID]);
    } else if (Math.abs(uv[v * 2] * 1024 - 880) < Math.abs(layout[at][0] - 880)) {
      layout[at] = [uv[v * 2] * 1024, uv[v * 2 + 1] * 1024 - MID];
    }
    of[v] = at;
  }
  const faces = [];
  const near = place.map(() => new Set());
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [of[index[i]], of[index[i + 1]], of[index[i + 2]]];
    if (a === b || b === c || a === c) continue;
    faces.push([a, b, c]);
    near[a].add(b).add(c);
    near[b].add(a).add(c);
    near[c].add(a).add(b);
  }
  // the neck's seam: open edges low on the head. Nothing within a centimetre of it may move, or body and head part
  const uses = new Map();
  for (const f of faces) for (let k = 0; k < 3; k += 1) uses.set(edge(f[k], f[(k + 1) % 3]), (uses.get(edge(f[k], f[(k + 1) % 3])) ?? 0) + 1);
  const seam = [];
  let low = Infinity;
  for (const q of place) low = Math.min(low, q[1]);
  for (const [key, n] of uses) if (n === 1) for (const i of [Math.floor(key / 65536), key % 65536]) if (place[i][1] < low + 0.09) seam.push(place[i]);
  const free = place.map((q) => {
    let d = Infinity;
    for (const e of seam) d = Math.min(d, (q[0] - e[0]) ** 2 + (q[1] - e[1]) ** 2 + (q[2] - e[2]) ** 2);
    return smooth(0.004, 0.016, Math.sqrt(d));
  });
  return { of, place, layout, faces, near, free };
}

function normalsOf(place, faces) {
  const out = place.map(() => [0, 0, 0]);
  for (const [a, b, c] of faces) {
    const [A, B, C] = [place[a], place[b], place[c]];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const k of [a, b, c]) for (let i = 0; i < 3; i += 1) out[k][i] += n[i];
  }
  for (const n of out) {
    const l = Math.hypot(...n) || 1;
    for (let i = 0; i < 3; i += 1) n[i] /= l;
  }
  return out;
}

/** The places dabs are measured from, metres: `out` is the distance from the middle of the face. */
function landmarks({ place, layout }) {
  const pick = (u0, u1, s0, s1, score) => {
    let best = -1;
    let top = -Infinity;
    layout.forEach(([u, s], i) => {
      if (u < u0 || u > u1 || Math.abs(s) < s0 || Math.abs(s) > s1) return;
      const v = score(place[i], u, Math.abs(s));
      if (v > top) {
        top = v;
        best = i;
      }
    });
    if (best < 0) throw new Error('face form: a landmark was not found in the layout');
    const q = place[best];
    return [Math.abs(q[0]), q[1], q[2]];
  };
  const at = (u, s) => pick(u - 6, u + 6, Math.max(0, s - 6), s + 6, (_, uu, ss) => -Math.hypot(uu - u, ss - s));
  return {
    tip: pick(882, 897, 0, 1, (q) => q[2]),
    root: at(851.9, 0), // of the nose, between the eyes
    ridge: at(872, 0), // the middle of its back
    base: at(904, 0), // where the nose meets the lip
    wing: pick(888, 898, 9, 15, (_, u, s) => -Math.hypot(u - 893, s - 13)),
    nostril: at(899, 7),
    bow: at(918.5, 0),
    lip: at(940, 0), // the fullest of the lower lip
    line: at(931, 0), // where the lips meet
    corner: at(931.6, 16.6),
    fold: at(953, 0), // between lip and chin
    chin: at(964.5, 0),
    smile: at(911, 26.5), // on the fold from the nose past the mouth
    cheek: at(886, 55),
    hollow: at(906, 56), // under the cheekbone
    jaw: at(958, 60),
  };
}

export function sculptFace(primitive, dabs, log = console.log) {
  const mesh = weld(primitive);
  const { of, place, faces, near, free } = mesh;
  const marks = landmarks(mesh);
  const unit = marks.wing[0] / 12.2; // a millimetre of a nose 25 mm wide
  const before = place.map((q) => [...q]);
  const was = normalsOf(place, faces);
  let normals = was;
  let most = 0;
  for (const dab of dabs) {
    const mark = marks[dab.at];
    if (!mark) throw new Error(`face form: no landmark "${dab.at}"`);
    const [out, up, forward] = dab.off ?? [0, 0, 0];
    const r = (Array.isArray(dab.r) ? dab.r : [dab.r, dab.r, dab.r]).map((v) => v * unit);
    const both = Math.abs(mark[0] / unit + out) > 0.3;
    for (const sign of both ? [1, -1] : [1]) {
      const c = [sign * (mark[0] + out * unit), mark[1] + up * unit, mark[2] + forward * unit];
      const touched = [];
      place.forEach((q, i) => {
        const d = ((q[0] - c[0]) / r[0]) ** 2 + ((q[1] - c[1]) / r[1]) ** 2 + ((q[2] - c[2]) / r[2]) ** 2;
        if (d < 1 && free[i] > 0) touched.push([i, free[i] * (dab.core ? smooth(1, dab.core, Math.sqrt(d)) : (1 - d) ** 2)]);
      });
      if (!touched.length) {
        log(`face form: a dab at ${dab.at} ${JSON.stringify(dab.off ?? [])} meets no skin`);
        continue;
      }
      if (dab.relax) {
        for (let n = 0; n < dab.relax; n += 1) {
          const next = touched.map(([i, w]) => {
            const mean = [0, 0, 0];
            for (const j of near[i]) for (let k = 0; k < 3; k += 1) mean[k] += place[j][k] / near[i].size;
            return mean.map((v, k) => place[i][k] + (v - place[i][k]) * w * (dab.by ?? 0.5));
          });
          touched.forEach(([i], j) => {
            place[i] = next[j];
          });
        }
      }
      for (const [i, w] of touched) {
        const q = place[i];
        if (dab.move) {
          q[0] += sign * dab.move[0] * unit * w;
          q[1] += dab.move[1] * unit * w;
          q[2] += dab.move[2] * unit * w;
        }
        if (dab.swell) for (let k = 0; k < 3; k += 1) q[k] += normals[i][k] * dab.swell * unit * w;
        if (dab.ball) {
          const d = [q[0] - c[0], q[1] - c[1], q[2] - c[2]];
          const l = Math.hypot(...d) || 1;
          for (let k = 0; k < 3; k += 1) q[k] += (d[k] / l) * (dab.ball * unit - l) * w * (dab.by ?? 0.5);
        }
      }
      normals = normalsOf(place, faces);
    }
  }
  const position = primitive.getAttribute('POSITION');
  const normal = primitive.getAttribute('NORMAL');
  const P = position.getArray();
  const N = normal.getArray();
  let moved = 0;
  for (let v = 0; v < of.length; v += 1) {
    const i = of[v];
    const d = Math.hypot(place[i][0] - before[i][0], place[i][1] - before[i][1], place[i][2] - before[i][2]);
    if (d > 1e-7) {
      moved += 1;
      most = Math.max(most, d);
      for (let k = 0; k < 3; k += 1) P[v * 3 + k] = place[i][k];
    }
    // the normals as exported, turned by what the strokes turned them
    const turn = [0, 1, 2].map((k) => normals[i][k] - was[i][k]);
    if (Math.hypot(...turn) < 1e-6) continue;
    const n = [0, 1, 2].map((k) => N[v * 3 + k] + turn[k]);
    const l = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k += 1) N[v * 3 + k] = n[k] / l;
  }
  position.setArray(P);
  normal.setArray(N);
  log(`face form: ${dabs.length} strokes, ${moved} vertices moved, most ${(most * 1000).toFixed(2)} mm (nose ${(marks.wing[0] * 2000).toFixed(1)} mm wide)`);
}

/**
 * A blink that shuts. On the largest eyes the blink keys leave a thin gap at the inner end of the lids, and
 * the white shows through it. Wherever the shut upper lid's edge stands above the lower one it is brought
 * down onto it, and the skin round that place with it.
 */
export function shutLids(primitive, names, slits, log = console.log) {
  const p = primitive.getAttribute('POSITION').getArray();
  const over = 0.0004;
  const reach = 0.004;
  let most = 0;
  for (const eye of [slits.eye, slits.eyeOther]) {
    if (!eye) continue;
    for (const name of ['eyeBlinkLeft', 'eyeBlinkRight']) {
      const accessor = primitive.listTargets()[names.indexOf(name)]?.getAttribute('POSITION');
      if (!accessor) continue;
      const d = accessor.getArray();
      if (Math.min(...eye.upper.map((q) => d[q[2] * 3 + 1])) > -0.001) continue; // the other eye's
      const shut = (v) => [p[v * 3] + d[v * 3], p[v * 3 + 1] + d[v * 3 + 1], p[v * 3 + 2] + d[v * 3 + 2]];
      const low = eye.lower.map((q) => shut(q[2])).sort((a, b) => a[0] - b[0]);
      const lowAt = (x) => {
        for (let i = 1; i < low.length; i += 1) if (x <= low[i][0] && x >= low[i - 1][0]) return low[i - 1][1] + ((low[i][1] - low[i - 1][1]) * (x - low[i - 1][0])) / (low[i][0] - low[i - 1][0] || 1);
        return null;
      };
      const pulls = [];
      for (const q of eye.upper) {
        const at = shut(q[2]);
        const to = lowAt(at[0]);
        if (to === null) continue;
        const gap = at[1] - (to - over);
        if (gap > 0) pulls.push([at, Math.min(gap, 0.003)]);
      }
      if (!pulls.length) continue;
      const lower = new Set(eye.lower.map((q) => q[2]));
      for (let v = 0; v < p.length / 3; v += 1) {
        if (lower.has(v) || d[v * 3 + 1] > -0.0004) continue; // only what comes down with the lid
        const at = shut(v);
        let down = 0;
        for (const [from, gap] of pulls) {
          const far = Math.hypot(at[0] - from[0], (at[1] - from[1]) * 0.8, (at[2] - from[2]) * 0.6);
          if (far < reach) down = Math.max(down, gap * (1 - smooth(0, reach, far)));
        }
        if (down > 0) d[v * 3 + 1] -= down;
        most = Math.max(most, down);
      }
      accessor.setArray(d);
    }
  }
  log(`blink: lids brought together, most ${(most * 1000).toFixed(2)} mm`);
}

/**
 * A laugh without a cut. The smile keys lift the cheek over the corner of the mouth within one or two rows of
 * vertices; on a narrow face that stands as a sharp crease from the corner out across the cheek. Round each corner
 * the keys' own movement is evened out from vertex to vertex (the lips keep theirs), so that the cheek rises as one
 * round form. `reach` mm from the corner, `rounds`, `by` 0..1 each.
 */
const LAUGH = /^(mouthSmile|mouthDimple|mouthStretch|mouthUpperUp|cheekSquint|noseSneer)(Left|Right)$/;

export function evenCorners(primitive, names, { reach = 36, rounds = 30, by = 0.6 } = {}, log = console.log) {
  const mesh = weld(primitive);
  const { of, place, layout, faces, near, free } = mesh;
  const marks = landmarks(mesh);
  const unit = marks.wing[0] / 12.2;
  const [cx, cy, cz] = marks.corner;
  const weights = [];
  place.forEach((q, i) => {
    const [u, s] = layout[i];
    const lips = u > 908 && u < 950 && Math.abs(s) < 17.5; // both lips to their corners, and what is behind them
    if (lips || q[2] < cz - 0.05) return;
    const far = Math.hypot(Math.abs(q[0]) - cx, q[1] - cy, (q[2] - cz) * 0.7) / unit;
    const w = smooth(reach, reach * 0.4, far) * free[i];
    if (w > 0.001) weights.push([i, w * by]);
  });
  const rest = normalsOf(place, faces);
  let most = 0;
  let keys = 0;
  primitive.listTargets().forEach((target, t) => {
    if (!LAUGH.test(names[t] ?? '')) return;
    const accessor = target.getAttribute('POSITION');
    const d = accessor.getArray();
    const move = place.map(() => [0, 0, 0]);
    of.forEach((i, v) => {
      move[i] = [d[v * 3], d[v * 3 + 1], d[v * 3 + 2]];
    });
    const was = move.map((m) => [...m]);
    for (let n = 0; n < rounds; n += 1) {
      const next = weights.map(([i, w]) => {
        const mean = [0, 0, 0];
        for (const j of near[i]) for (let k = 0; k < 3; k += 1) mean[k] += move[j][k] / near[i].size;
        return mean.map((m, k) => move[i][k] + (m - move[i][k]) * w);
      });
      weights.forEach(([i], j) => {
        move[i] = next[j];
      });
    }
    of.forEach((i, v) => {
      for (let k = 0; k < 3; k += 1) d[v * 3 + k] = move[i][k];
      most = Math.max(most, Math.hypot(move[i][0] - was[i][0], move[i][1] - was[i][1], move[i][2] - was[i][2]));
    });
    accessor.setArray(d);
    const normal = target.getAttribute('NORMAL');
    if (normal) {
      const bent = normalsOf(place.map((q, i) => q.map((c, k) => c + move[i][k])), faces);
      const near2 = new Set(weights.flatMap(([i]) => [i, ...near[i]]));
      const N = normal.getArray();
      of.forEach((i, v) => {
        if (near2.has(i)) for (let k = 0; k < 3; k += 1) N[v * 3 + k] = bent[i][k] - rest[i][k];
      });
      normal.setArray(N);
    }
    keys += 1;
  });
  log(`laugh: ${keys} keys evened out round the corners of the mouth, most ${(most * 1000).toFixed(2)} mm`);
}

/** Strokes from a spec: an array, or the name of a file of them. */
export const dabsOf = (value) => (typeof value === 'string' ? JSON.parse(fs.readFileSync(value, 'utf8')) : value);

export { smooth };
