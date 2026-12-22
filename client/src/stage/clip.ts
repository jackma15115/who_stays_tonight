import * as THREE from 'three';
import { pushAside } from './hairPush.ts';

/**
 * Interpenetration check for the stage: skins every character mesh on the CPU
 * and reports where its surface passes through a card, a held prop or the table.
 * A development and regression tool, not part of the frame loop.
 */

/** A thin box (card, phone) centred on `object`, with half extents in its local space. */
export interface ClipBox {
  name: string;
  object: THREE.Object3D;
  half: THREE.Vector3;
  /** a thing of the room that stands where the room put it: characters are checked against it, its own footing is not */
  fixed?: boolean;
}

/**
 * A solid thing of the room that legs have to stay out of (a chair's parts, the table's base): a box centred on
 * `object`. Any leg surface inside it counts, by how far in it is.
 */
export interface ClipSolid {
  name: string;
  object: THREE.Object3D;
  half: THREE.Vector3;
  /** how far a surface may sink in before it counts (a cushion gives way), metres */
  soft?: number;
  /** the sitter's thighs rest on it (a seat): only what is below the knee is checked against it */
  seat?: boolean;
}

/**
 * A round thing (a can, a dice cup) standing on `object`'s origin along its y: skin inside it counts by the shortest way
 * out. `low` and `high` are its radii at the foot and at the top.
 */
export interface ClipRound {
  name: string;
  object: THREE.Object3D;
  low: number;
  high: number;
  height: number;
}

export interface ClipTable {
  height: number;
  thickness: number;
  radius: number;
}

export interface ClipHit {
  /** who: seat number and mesh name */
  mesh: string;
  /** the bone that moves the offending surface */
  bone: string;
  /** what it passes through */
  target: string;
  /** mesh edges crossing the target, or vertices inside the table */
  count: number;
  /** how far through it reaches, millimetres */
  depth: number;
}

const _matrix = new THREE.Matrix4();
const _inverse = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _centre = new THREE.Vector3();

/** World-space positions of a skinned mesh in its current pose (face shapes ignored). */
export function skinnedPositions(mesh: THREE.SkinnedMesh): Float32Array {
  const { geometry, skeleton } = mesh;
  const position = geometry.getAttribute('position');
  const skinIndex = geometry.getAttribute('skinIndex');
  const skinWeight = geometry.getAttribute('skinWeight');
  const matrices = skeleton.bones.map((bone, i) =>
    new THREE.Matrix4().copy(mesh.matrixWorld).multiply(mesh.bindMatrixInverse).multiply(bone.matrixWorld).multiply(skeleton.boneInverses[i]).multiply(mesh.bindMatrix),
  );
  const out = new Float32Array(position.count * 3);
  const gives = !Array.isArray(mesh.material) && mesh.material.userData.makesWay === true;
  for (let i = 0; i < position.count; i += 1) {
    _a.fromBufferAttribute(position, i);
    let x = 0;
    let y = 0;
    let z = 0;
    let total = 0;
    for (let k = 0; k < 4; k += 1) {
      const weight = skinWeight.getComponent(i, k);
      if (weight === 0) continue;
      _b.copy(_a).applyMatrix4(matrices[skinIndex.getComponent(i, k)]);
      x += _b.x * weight;
      y += _b.y * weight;
      z += _b.z * weight;
      total += weight;
    }
    const scale = total > 0 ? 1 / total : 0;
    _b.set(x * scale, y * scale, z * scale);
    if (gives) pushAside(_b);
    _b.toArray(out, i * 3);
  }
  return out;
}

function dominantBone(mesh: THREE.SkinnedMesh, vertex: number): string {
  const skinIndex = mesh.geometry.getAttribute('skinIndex');
  const skinWeight = mesh.geometry.getAttribute('skinWeight');
  let best = 0;
  for (let k = 1; k < 4; k += 1) {
    if (skinWeight.getComponent(vertex, k) > skinWeight.getComponent(vertex, best)) best = k;
  }
  return mesh.skeleton.bones[skinIndex.getComponent(vertex, best)].name;
}

// ---- legs
// The parts of a leg, and the surface each bone carries, measured once from the skin as it is worn (trousers and shoes
// included): thigh and shin as a round limb whose radius changes along the bone, the foot as a box in the foot's space.
const LEG_PARTS = ['thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
const SLICES = 7;

function legPart(bone: string): number {
  if (bone === 'ball_l') return 2;
  if (bone === 'ball_r') return 5;
  return LEG_PARTS.indexOf(bone);
}

interface LegShape {
  name: string;
  bone: THREE.Object3D;
  /** limb: along the bone (unit, bone space) and its length; radii at SLICES places along it */
  axis: THREE.Vector3;
  length: number;
  radii: number[];
  /** foot: a box in the bone's space */
  min: THREE.Vector3;
  max: THREE.Vector3;
  foot: boolean;
  /** this frame: the world as the bone sees it, and a sphere round the part */
  inverse: THREE.Matrix4;
  centre: THREE.Vector3;
  reach: number;
}

const legVertices = new WeakMap<THREE.SkinnedMesh, number[][]>();
const legShapes = new WeakMap<THREE.Object3D, LegShape[]>();

/** For each leg part, the vertices of this mesh that it moves. */
function legVerticesOf(mesh: THREE.SkinnedMesh): number[][] {
  let lists = legVertices.get(mesh);
  if (!lists) {
    lists = LEG_PARTS.map(() => [] as number[]);
    const count = mesh.geometry.getAttribute('position').count;
    for (let i = 0; i < count; i += 1) {
      const part = legPart(dominantBone(mesh, i));
      if (part >= 0) lists[part].push(i);
    }
    legVertices.set(mesh, lists);
  }
  return lists;
}

interface Skin {
  mesh: THREE.SkinnedMesh;
  label: string;
  points: Float32Array;
}

function legShapesOf(root: THREE.Object3D, skins: Skin[]): LegShape[] {
  let shapes = legShapes.get(root);
  if (!shapes) {
    shapes = [];
    LEG_PARTS.forEach((name, part) => {
      let bone: THREE.Object3D | undefined;
      for (const { mesh } of skins) bone = bone ?? mesh.skeleton.bones.find((candidate) => candidate.name === name);
      if (!bone) return;
      const foot = part % 3 === 2;
      const child = bone.children.find((node) => (node as THREE.Bone).isBone);
      const axis = child ? child.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
      const length = child ? child.position.length() : 0.1;
      const inverse = new THREE.Matrix4().copy(bone.matrixWorld).invert();
      const radii = new Array<number>(SLICES).fill(0);
      const min = new THREE.Vector3(Infinity, Infinity, Infinity);
      const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
      for (const { mesh, points } of skins) {
        for (const i of legVerticesOf(mesh)[part]) {
          _a.set(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]).applyMatrix4(inverse);
          if (foot) {
            min.min(_a);
            max.max(_a);
            continue;
          }
          const along = _a.dot(axis);
          const slice = Math.round(THREE.MathUtils.clamp(along / length, 0, 1) * (SLICES - 1));
          radii[slice] = Math.max(radii[slice], _b.copy(_a).addScaledVector(axis, -along).length());
        }
      }
      shapes!.push({ name, bone, axis, length, radii, min, max, foot, inverse: new THREE.Matrix4(), centre: new THREE.Vector3(), reach: 0 });
    });
    legShapes.set(root, shapes);
  }
  for (const shape of shapes) {
    shape.inverse.copy(shape.bone.matrixWorld).invert();
    if (shape.foot) {
      shape.centre.copy(shape.min).add(shape.max).multiplyScalar(0.5).applyMatrix4(shape.bone.matrixWorld);
      shape.reach = shape.min.distanceTo(shape.max) / 2;
    } else {
      shape.centre.copy(shape.axis).multiplyScalar(shape.length / 2).applyMatrix4(shape.bone.matrixWorld);
      shape.reach = shape.length * 0.6 + Math.max(...shape.radii);
    }
  }
  return shapes;
}

/** Forget what was measured of a character's legs, after what it wears on them has changed. */
export function forgetLegs(root: THREE.Object3D): void {
  legShapes.delete(root);
}

/** How far inside a leg part a point is (metres, 0 or less when outside). `_a` is used. */
function insideLeg(shape: LegShape, x: number, y: number, z: number): number {
  _a.set(x, y, z);
  if (_a.distanceToSquared(shape.centre) > shape.reach * shape.reach) return 0;
  _a.applyMatrix4(shape.inverse);
  if (shape.foot) {
    return Math.min(_a.x - shape.min.x, shape.max.x - _a.x, _a.y - shape.min.y, shape.max.y - _a.y, _a.z - shape.min.z, shape.max.z - _a.z);
  }
  const along = _a.dot(shape.axis) / shape.length;
  // (past the joints the neighbouring part answers)
  if (along < -0.05 || along > 1.05) return 0;
  const at = THREE.MathUtils.clamp(along, 0, 1) * (SLICES - 1);
  const low = Math.floor(at);
  const radius = shape.radii[low] + (shape.radii[Math.min(low + 1, SLICES - 1)] - shape.radii[low]) * (at - low);
  return radius - _b.copy(_a).addScaledVector(shape.axis, -_a.dot(shape.axis)).length();
}

/** Every visible skinned mesh under `root`. */
export function skinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.visible) meshes.push(mesh);
  });
  return meshes;
}

/**
 * Where characters pass through things. `boxes` are the thin things hands deal with (cards, phones, what stands on the
 * table), `tables` the table top. With `solids` given, legs are checked as well: every leg against those solids,
 * against the legs of the other characters, and shin and foot against the character's own other leg.
 */
export function findClipping(characters: THREE.Object3D[], boxes: ClipBox[], tables: ClipTable[], solids?: ClipSolid[], rounds: ClipRound[] = []): ClipHit[] {
  const hits = new Map<string, ClipHit>();
  const report = (mesh: string, bone: string, target: string, depth: number): void => {
    const key = `${mesh}|${bone}|${target}`;
    const hit = hits.get(key) ?? { mesh, bone, target, count: 0, depth: 0 };
    hit.count += 1;
    hit.depth = Math.max(hit.depth, Math.round(depth * 10000) / 10);
    hits.set(key, hit);
  };

  const prepared = boxes.map((box) => {
    box.object.updateWorldMatrix(true, false);
    return {
      box,
      inverse: new THREE.Matrix4().copy(box.object.matrixWorld).invert(),
      centre: new THREE.Vector3().setFromMatrixPosition(box.object.matrixWorld),
      reach: box.half.length() + 0.02,
      // a thin box is one sheet, a thick one is tested on both large faces
      planes: box.half.z < 0.0015 ? [0] : [-box.half.z, box.half.z],
    };
  });

  const standing = rounds.map((round) => {
    round.object.updateWorldMatrix(true, false);
    return {
      round,
      inverse: new THREE.Matrix4().copy(round.object.matrixWorld).invert(),
      centre: new THREE.Vector3(0, round.height / 2, 0).applyMatrix4(round.object.matrixWorld),
      reach: Math.hypot(round.height / 2, Math.max(round.low, round.high)),
    };
  });

  const skins: Skin[][] = characters.map((root, seat) =>
    skinnedMeshes(root).map((mesh) => ({ mesh, label: `${seat}:${mesh.name || 'mesh'}`, points: skinnedPositions(mesh) })),
  );

  characters.forEach((root, seat) => {
    // a seated character reaches about an arm's length around its chest
    const chest = new THREE.Vector3(0, 0.9, 0.2).applyMatrix4(root.matrixWorld);
    const within = prepared.filter((item) => item.centre.distanceTo(chest) < 1.15);
    for (const { mesh, label, points } of skins[seat]) {
      const count = points.length / 3;

      for (const table of tables) {
        for (let i = 0; i < count; i += 1) {
          const y = points[i * 3 + 1];
          if (y >= table.height - 0.0005 || y <= table.height - table.thickness) continue;
          const radial = table.radius - Math.hypot(points[i * 3], points[i * 3 + 2]);
          if (radial <= 0.0005) continue;
          report(label, dominantBone(mesh, i), 'table', Math.min(table.height - y, y - (table.height - table.thickness), radial));
        }
      }

      for (const { round, inverse, centre, reach } of standing) {
        for (let i = 0; i < count; i += 1) {
          _a.set(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
          if (_a.distanceToSquared(centre) > reach * reach) continue;
          _a.applyMatrix4(inverse);
          if (_a.y <= 0 || _a.y >= round.height) continue;
          const depth = Math.min(round.low + ((round.high - round.low) * _a.y) / round.height - Math.hypot(_a.x, _a.z), _a.y, round.height - _a.y);
          if (depth > 0.0003) report(label, dominantBone(mesh, i), round.name, depth);
        }
      }

      const index = mesh.geometry.index;
      if (!index) continue;
      for (const { box, inverse, centre, reach, planes } of within) {
        // only the part of the mesh near this box
        const near = new Uint8Array(count);
        let any = false;
        for (let i = 0; i < count; i += 1) {
          _centre.set(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
          if (_centre.distanceToSquared(centre) < reach * reach) {
            near[i] = 1;
            any = true;
          }
        }
        if (!any) continue;
        _inverse.copy(inverse);
        for (let t = 0; t < index.count; t += 3) {
          const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
          if (!near[corners[0]] && !near[corners[1]] && !near[corners[2]]) continue;
          for (let e = 0; e < 3; e += 1) {
            const i0 = corners[e];
            const i1 = corners[(e + 1) % 3];
            if (i0 > i1) continue; // each shared edge once
            _a.set(points[i0 * 3], points[i0 * 3 + 1], points[i0 * 3 + 2]).applyMatrix4(_inverse);
            _b.set(points[i1 * 3], points[i1 * 3 + 1], points[i1 * 3 + 2]).applyMatrix4(_inverse);
            for (const plane of planes) {
              const d0 = _a.z - plane;
              const d1 = _b.z - plane;
              if (d0 * d1 >= 0) continue;
              const k = d0 / (d0 - d1);
              const x = _a.x + (_b.x - _a.x) * k;
              const y = _a.y + (_b.y - _a.y) * k;
              if (Math.abs(x) > box.half.x || Math.abs(y) > box.half.y) continue;
              // the nearer end bounds how far the surface reaches through
              report(label, dominantBone(mesh, i0), box.name, Math.min(Math.abs(d0), Math.abs(d1)));
            }
          }
        }
      }
    }
  });

  if (solids) {
    const legs = characters.map((root, seat) => legShapesOf(root, skins[seat]));
    const fixed = solids.map((solid) => {
      solid.object.updateWorldMatrix(true, false);
      return {
        solid,
        inverse: new THREE.Matrix4().copy(solid.object.matrixWorld).invert(),
        centre: new THREE.Vector3().setFromMatrixPosition(solid.object.matrixWorld),
        reach: solid.half.length(),
      };
    });
    characters.forEach((_root, seat) => {
      for (const { mesh, label, points } of skins[seat]) {
        legVerticesOf(mesh).forEach((list, part) => {
          if (!list.length) return;
          const bone = LEG_PARTS[part];
          // what this part can meet: the legs of the others, and below the knee its own other leg
          const others: { shape: LegShape; name: string }[] = [];
          legs.forEach((shapes, other) => {
            for (const shape of shapes) {
              if (other !== seat) others.push({ shape, name: `seat${other} ${shape.name}` });
              else if (part % 3 !== 0 && shape.name.slice(-1) !== bone.slice(-1) && !shape.name.startsWith('thigh')) others.push({ shape, name: `own ${shape.name}` });
            }
          });
          for (const i of list) {
            const x = points[i * 3];
            const y = points[i * 3 + 1];
            const z = points[i * 3 + 2];
            for (const { shape, name } of others) {
              const depth = insideLeg(shape, x, y, z);
              if (depth > 0.0005) report(label, bone, name, depth);
            }
            for (const { solid, inverse, centre, reach } of fixed) {
              if (solid.seat && part % 3 === 0) continue;
              _b.set(x, y, z);
              if (_b.distanceToSquared(centre) > reach * reach) continue;
              _b.applyMatrix4(inverse);
              const depth = Math.min(solid.half.x - Math.abs(_b.x), solid.half.y - Math.abs(_b.y), solid.half.z - Math.abs(_b.z)) - (solid.soft ?? 0);
              if (depth > 0.0005) report(label, bone, solid.name, depth);
            }
          }
        });
      }
    });
  }

  // cards and phones through a round thing, round things through each other and into the table
  for (const { round, inverse, centre, reach } of standing) {
    for (const { box } of prepared) {
      let depth = 0;
      for (let k = 0; k < 9; k += 1) {
        _a.set(((k % 3) - 1) * box.half.x, (Math.floor(k / 3) - 1) * box.half.y, 0).applyMatrix4(box.object.matrixWorld);
        if (_a.distanceToSquared(centre) > reach * reach) continue;
        _a.applyMatrix4(inverse);
        if (_a.y > 0 && _a.y < round.height) depth = Math.max(depth, Math.min(round.low + ((round.high - round.low) * _a.y) / round.height - Math.hypot(_a.x, _a.z), _a.y, round.height - _a.y));
      }
      if (depth > 0.0005) report(box.name, '-', round.name, depth);
    }
    for (const other of standing) {
      if (other.round === round) continue;
      let depth = 0;
      for (let k = 0; k < 48; k += 1) {
        const y = (Math.floor(k / 12) / 3) * other.round.height;
        const r = other.round.low + ((other.round.high - other.round.low) * y) / other.round.height;
        _a.set(Math.cos((k / 12) * Math.PI * 2) * r, y, Math.sin((k / 12) * Math.PI * 2) * r).applyMatrix4(other.round.object.matrixWorld);
        if (_a.distanceToSquared(centre) > reach * reach) continue;
        _a.applyMatrix4(inverse);
        if (_a.y > 0 && _a.y < round.height) depth = Math.max(depth, Math.min(round.low + ((round.high - round.low) * _a.y) / round.height - Math.hypot(_a.x, _a.z), _a.y, round.height - _a.y));
      }
      if (depth > 0.0005) report(other.round.name, '-', round.name, depth);
    }
    for (const table of tables.slice(1)) {
      let depth = 0;
      for (let k = 0; k < 24; k += 1) {
        const top = k >= 12;
        const r = top ? round.high : round.low;
        _a.set(Math.cos((k / 12) * Math.PI * 2) * r, top ? round.height : 0, Math.sin((k / 12) * Math.PI * 2) * r).applyMatrix4(round.object.matrixWorld);
        if (Math.hypot(_a.x, _a.z) < table.radius) depth = Math.max(depth, table.height - _a.y);
      }
      if (depth > 0.0005) report(round.name, '-', 'table', depth);
    }
  }

  // cards and props sinking into the table
  for (const table of tables.slice(0, 1)) {
    for (const { box } of prepared) {
      if (box.fixed) continue;
      let depth = 0;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          _a.set(sx * box.half.x, sy * box.half.y, 0).applyMatrix4(_matrix.copy(box.object.matrixWorld));
          if (Math.hypot(_a.x, _a.z) < table.radius) depth = Math.max(depth, table.height - _a.y);
        }
      }
      if (depth > 0.0005) report(box.name, '-', 'table', depth);
    }
  }

  return [...hits.values()].sort((a, b) => b.depth - a.depth);
}
