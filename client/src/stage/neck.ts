import * as THREE from 'three';
import type { Character } from './Character.ts';

/**
 * A neck that is drawn out as far as another seat: the head goes along its own way and the skin between the collar and
 * the jaw follows on a curve. That skin is taken out of the body and the head, cut finer along its length, and laid round the
 * curve anew every frame; what is above it goes with the head alone, what is below it no longer knows of the head. What the
 * pull does to skin (windpipe, cords, the knobs of the spine) is drawn on it, so that it does not look like rubber.
 */

/** What the skin's shader is told. */
export interface NeckUniforms {
  /** x, y: not used; z: how far it is drawn (0 to 1); w: its length now (centimetres) */
  neckShape: THREE.IUniform<THREE.Vector4>;
}

export const neckUniforms = (): NeckUniforms => ({ neckShape: { value: new THREE.Vector4(0, 0, 0, 1) } });

const VERTEX_HEAD = /* glsl */ `#include <common>
// x: how far up the neck (0 the collar, 1 the jaw), yz: which way round it. Only the drawn skin has it.
attribute vec3 aNeck;
varying vec3 vNeck;`;

const FRAGMENT_HEAD = /* glsl */ `#include <common>
uniform vec4 neckShape;
varying vec3 vNeck;
/** what stands out under the skin of a neck that is pulled long (x: metres it stands out; y: how hollow it is beside it) */
vec2 neckRelief( float up, float turn ) {
	float side = abs( turn );
	float along = up * neckShape.w;
	// the windpipe with its rings, in front: plain near the jaw and the collar, lost in between
	float pipe = exp( - turn * turn / 0.13 );
	float rings = 0.5 + 0.5 * cos( along * 5.2 + 0.6 * cos( turn * 4.0 ) + 0.8 * sin( along * 0.37 ) );
	float high = pipe * ( 0.0019 + 0.0003 * rings );
	// the two cords from behind the ears to the pit of the throat; on a long neck they wind a little
	float at = mix( 0.5, 1.7, up ) + 0.16 * sin( along * 0.19 );
	float cord = exp( - pow( ( side - at ) / 0.2, 2.0 ) );
	high += cord * 0.0030;
	// the knobs of the spine, behind
	float back = exp( - pow( ( 3.14159 - side ) / 0.34, 2.0 ) );
	high += back * ( 0.0012 + 0.0024 * pow( 0.5 + 0.5 * cos( along * 1.9 ), 1.5 ) );
	// a vein on one side
	float vein = turn - 1.15 - 0.22 * sin( along * 0.31 ) - 0.09 * sin( along * 0.93 );
	high += 0.0006 * exp( - pow( vein / 0.055, 2.0 ) );
	float hollow = exp( - pow( ( side - at + 0.36 ) / 0.17, 2.0 ) ) * ( 1.0 - pipe ) + 0.5 * exp( - pow( ( side - at - 0.4 ) / 0.22, 2.0 ) );
	// (the ends keep their own shape for as much of the length as a hand is wide)
	float ends = min( 0.16, 5.0 / neckShape.w );
	return vec2( high, hollow ) * neckShape.z * smoothstep( 0.0, ends, up ) * smoothstep( 1.0, 1.0 - ends, up );
}
vec2 neckAt( vec3 place ) {
	return neckRelief( place.x, atan( place.y, place.z ) );
}`;

const FRAGMENT_NORMAL = /* glsl */ `#include <normal_fragment_maps>
	if ( neckShape.z > 0.0 ) {
		// (for the whole piece alike: a slope taken where the neighbour does not take part is no number)
		vec2 relief = neckAt( vNeck );
		// (worked out beside each pixel, not between pixels: that would show as blocks)
		vec2 slope = vec2( neckAt( vNeck + dFdx( vNeck ) ).x, neckAt( vNeck + dFdy( vNeck ) ).x ) - relief.x;
		vec3 neckDx = dFdx( - vViewPosition );
		vec3 neckDy = dFdy( - vViewPosition );
		vec3 neckR1 = cross( neckDy, normal );
		vec3 neckR2 = cross( normal, neckDx );
		float neckDet = dot( neckDx, neckR1 );
		if ( vNeck.x > 0.0005 ) normal = normalize( abs( neckDet ) * normal - sign( neckDet ) * ( slope.x * neckR1 + slope.y * neckR2 ) );
		// (blood goes out of skin that is pulled, and stays in the hollows)
		float tight = smoothstep( 0.0012, 0.0034, relief.x );
		diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.05, 1.06, 1.04 ), tight * 0.7 );
		diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.74, 0.52, 0.5 ), relief.y * 0.75 );
	}`;

/** The skin's shader learns what a drawn neck looks like. Costs nothing to speak of while there is none. */
export function longNeck(shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, uniforms: NeckUniforms): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX_HEAD).replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\n\tvNeck = aNeck;');
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', FRAGMENT_HEAD).replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL);
}

/** Where the neck begins and ends on the skin, at its front and at its back, from the neck's and the head's bone (metres). */
const FOOT = { front: -0.068, back: -0.04 };
const TOP = { front: -0.1, back: -0.034 };
/** the front and the back of a neck, from its bone */
const DEEP = { front: 0.06, back: -0.055 };
/** past this far from its middle it is the shoulder's skin, which stays */
const WIDE = { all: 0.057, none: 0.08 };
/** no piece of the drawn skin is longer than this part of the neck (its lowest part finer: there it comes out of a collar) */
const FINE = { all: 0.045, low: 0.02 };
/** skin that clothes hide is cut off below this part of the neck, and lies this far under where it was (metres) */
const HID = { from: 0.05, deep: 0.012 };
/** the neck's shape at rest is kept in this many rings and directions */
const RINGS = 20;
const WAYS = 24;
/** the curve is laid in this many steps */
const STEPS = 48;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();

const smooth = (from: number, to: number, value: number): number => THREE.MathUtils.smoothstep(value, from, to);

/** The skin of one mesh (the body's part of the neck, the head's part) that is laid round the curve. */
interface Piece {
  from: THREE.SkinnedMesh;
  mesh: THREE.SkinnedMesh;
  /** the points that the mesh itself has: these come first, each later one is the middle of two earlier ones */
  own: number;
  /** which point of the mesh each of the first is; the two that each of the others lies between */
  source: Uint32Array;
  between: Uint32Array;
  /** share of the way up, offset from the neck's middle line, normal (rest, metres, upright), how far it lies under where it was */
  share: Float32Array;
  offset: Float32Array;
  normal: Float32Array;
  deep: Float32Array;
  /** the triangles that stay in the mesh while the neck is out */
  left: THREE.BufferAttribute;
}

/** How a mesh is bound while the neck is out: above the neck all of it to the head, below it nothing. */
interface Bound {
  mesh: THREE.SkinnedMesh;
  own: { skeleton: THREE.Skeleton; index: THREE.BufferAttribute; weight: THREE.BufferAttribute; triangles: THREE.BufferAttribute | null };
  out: { skeleton: THREE.Skeleton; index: THREE.BufferAttribute; weight: THREE.BufferAttribute; triangles: THREE.BufferAttribute | null };
}

export class LongNeck {
  /** the head's place without the shift: what hangs on it by a small share (a collar) keeps to this one */
  private readonly still = new THREE.Bone();
  /** the pieces are laid in the world: their one bone stays where it is */
  private readonly ground = new THREE.Skeleton([new THREE.Bone()], [new THREE.Matrix4()]);
  private pieces: Piece[] = [];
  private bound: Bound[] = [];
  /** what brought the numbers to the card (`carry`): it holds them there until all this is given back */
  private carried: THREE.BufferGeometry[] = [];
  private made: string = '';
  private drawn = false;
  /** the neck's middle line at rest: its foot and top from the neck's bone (metres, upright), its length, how thick it is half way up */
  private readonly foot = new THREE.Vector3();
  private readonly top = new THREE.Vector3();
  private rest = 0.1;
  private thick = 0.055;
  /** how far its skin is from the middle line at rest, by height and direction (metres) */
  private readonly shape = new Float32Array((RINGS + 1) * WAYS);
  private readonly waist = new Float32Array(WAYS);
  /** the curve: places, turns, and how long it is */
  private readonly places = Array.from({ length: STEPS + 1 }, () => new THREE.Vector3());
  private readonly turns = Array.from({ length: STEPS + 1 }, () => new THREE.Quaternion());
  private long = 0.1;
  /** a place on the drawn neck (world), nearer the head than the collar: what the others look at */
  readonly middle = new THREE.Vector3();

  constructor(private readonly character: Character) {
    this.still.matrixAutoUpdate = false;
  }

  get out(): boolean {
    return this.drawn;
  }

  /** Hand what is new for it to the graphics card now, in a frame of its own: `after` a moment call what this returns. */
  carry(): () => void {
    const unseen = new THREE.MeshBasicMaterial({ visible: false });
    const carriers = this.bound.map(({ out }) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
      geometry.setAttribute('skinIndex', out.index);
      geometry.setAttribute('skinWeight', out.weight);
      this.carried.push(geometry);
      const mesh = new THREE.Mesh(geometry, unseen);
      mesh.frustumCulled = false;
      this.character.root.add(mesh);
      return mesh;
    });
    // (and the pieces are drawn once, with nothing to be seen of them: that is when the card makes its own shader)
    const drawn = this.pieces.map(({ mesh }) => mesh);
    if (!this.drawn) drawn.forEach((mesh) => (mesh.visible = true));
    // (the numbers stay on the card: the skins are going to use them)
    return () => {
      carriers.forEach((mesh) => mesh.removeFromParent());
      if (!this.drawn) drawn.forEach((mesh) => (mesh.visible = false));
    };
  }

  /** The pieces that are drawn while it is out. */
  get drawnSkin(): THREE.Object3D[] {
    return this.pieces.map(({ mesh }) => mesh);
  }

  /** The skin of the body and of the head. */
  private get skins(): THREE.SkinnedMesh[] {
    return this.character.meshes.filter((mesh) => mesh.name === 'Body' || mesh.name === 'Head');
  }

  /** Have the pieces cut before the act begins (it takes some milliseconds). An outfit brings its own shape of the body. */
  prepare(): void {
    const key = this.character.meshes.map((mesh) => mesh.geometry.uuid).join();
    if (key === this.made) return;
    this.dispose();
    this.made = key;
    const skins = this.skins;
    if (skins.length < 2) return;
    let [wide, met] = [0, 0];
    const zones = skins.map((mesh) => this.measure(mesh));
    zones.forEach(({ share, offset }) =>
      share.forEach((s, i) => {
        if (s < 0.35 || s > 0.65) return;
        wide += Math.hypot(offset[i * 3], offset[i * 3 + 2]);
        met += 1;
      }),
    );
    if (met) this.thick = Math.min(0.062, wide / met);
    this.keepShape(zones);
    this.pieces = skins.map((mesh, i) => this.cut(mesh, zones[i], skins[0]));
    this.bound = this.character.meshes.map((mesh) => this.bind(mesh, zones[skins.indexOf(mesh)]?.share)).filter((one) => one !== null);
  }

  /** What the neck is like at rest: skin that comes up later is never wider than this at the height of a collar. */
  private keepShape(zones: { share: Float32Array; offset: Float32Array }[]): void {
    const { shape, rest, thick } = this;
    const axis = this.top.clone().sub(this.foot).normalize();
    const sum = new Float32Array(shape.length);
    const met = new Float32Array(shape.length);
    for (const { share, offset } of zones) {
      for (let i = 0; i < share.length; i += 1) {
        const along = _a.fromArray(offset, i * 3).dot(axis);
        const ring = Math.round(((share[i] * rest + along) / rest) * RINGS);
        const wide = _a.addScaledVector(axis, -along).length();
        if (ring < 0 || ring > RINGS || wide > WIDE.none + 0.01 || wide < 0.02) continue;
        const way = ((Math.round((Math.atan2(_a.x, _a.z) / (2 * Math.PI)) * WAYS) % WAYS) + WAYS) % WAYS;
        sum[ring * WAYS + way] += wide;
        met[ring * WAYS + way] += 1;
      }
    }
    // (a place nobody fell on has what its neighbours have)
    for (let i = 0; i < shape.length; i += 1) shape[i] = met[i] ? sum[i] / met[i] : 0;
    for (let pass = 0; pass < 6; pass += 1) {
      for (let i = 0; i < shape.length; i += 1) {
        if (shape[i]) continue;
        const [ring, way] = [Math.floor(i / WAYS), i % WAYS];
        const near = [ring * WAYS + ((way + 1) % WAYS), ring * WAYS + ((way + WAYS - 1) % WAYS), i - WAYS, i + WAYS].map((at) => shape[at] ?? 0).filter((wide) => wide > 0);
        if (near.length) shape[i] = near.reduce((all, wide) => all + wide, 0) / near.length;
      }
    }
    for (let i = 0; i < shape.length; i += 1) shape[i] ||= thick;
    // (a long neck is as thick as this one is at its narrowest)
    for (let way = 0; way < WAYS; way += 1) {
      let least = thick;
      for (let ring = Math.round(RINGS * 0.3); ring <= RINGS * 0.8; ring += 1) least = Math.min(least, (shape[ring * WAYS + way] + shape[ring * WAYS + ((way + 1) % WAYS)] + shape[ring * WAYS + ((way + WAYS - 1) % WAYS)]) / 3);
      this.waist[way] = least;
    }
  }

  /** How wide the neck may be at this height (metres from the foot) in this direction: as it was, and once it is long as at its narrowest. */
  private wideAt(up: number, turn: number, slimmer: number): number {
    const ring = THREE.MathUtils.clamp(up / this.rest, 0, 1) * RINGS;
    const way = ((turn / (2 * Math.PI) + 1) % 1) * WAYS;
    const [r, w] = [Math.min(RINGS - 1, Math.floor(ring)), Math.floor(way) % WAYS];
    const [part, next] = [way - Math.floor(way), (w + 1) % WAYS];
    const at = (n: number): number => THREE.MathUtils.lerp(this.shape[(r + n) * WAYS + w], this.shape[(r + n) * WAYS + next], part);
    const was = THREE.MathUtils.lerp(at(0), at(1), ring - r);
    return THREE.MathUtils.lerp(was, Math.min(was, THREE.MathUtils.lerp(this.waist[w], this.waist[next], part)), slimmer * smooth(this.rest * 0.3, this.rest * 0.8, up));
  }

  /** Each point's share of the way up, and where it is from the middle line. */
  private measure(mesh: THREE.SkinnedMesh): { share: Float32Array; offset: Float32Array; normal: Float32Array } {
    const { bones, boneInverses } = mesh.skeleton;
    const at = (name: string): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(boneInverses[bones.findIndex((bone) => bone.name === name)].clone().invert());
    const [neck, head] = [at('neck_01'), at('head')];
    // (points and bones are bound on a grid of their own size)
    const unit = head.distanceTo(neck) / this.character.restPosition('head').length();
    const line = head.clone().sub(neck).divideScalar(unit);
    this.foot.copy(line).multiplyScalar(-0.56);
    this.top.copy(line).multiplyScalar(0.35);
    this.rest = this.foot.distanceTo(this.top);
    const points = mesh.geometry.getAttribute('position');
    const normals = mesh.geometry.getAttribute('normal');
    const share = new Float32Array(points.count);
    const offset = new Float32Array(points.count * 3);
    const normal = new Float32Array(points.count * 3);
    for (let i = 0; i < points.count; i += 1) {
      _a.fromBufferAttribute(points, i).applyMatrix4(mesh.bindMatrix).sub(neck).divideScalar(unit);
      const front = THREE.MathUtils.clamp((_a.z - DEEP.back) / (DEEP.front - DEEP.back), 0, 1);
      const low = FOOT.back + (FOOT.front - FOOT.back) * front;
      const high = line.y + TOP.back + (TOP.front - TOP.back) * front;
      const up = THREE.MathUtils.clamp((_a.y - low) / (high - low), 0, 1);
      const inside = 1 - smooth(WIDE.all, WIDE.none, Math.hypot(_a.x, _a.z - line.z * 0.35 * up));
      share[i] = smooth(0, 1, up) * (inside + (1 - inside) * smooth(0.55, 1, up));
      _a.sub(_b.lerpVectors(this.foot, this.top, share[i])).toArray(offset, i * 3);
      _a.fromBufferAttribute(normals, i).transformDirection(mesh.bindMatrix).toArray(normal, i * 3);
    }
    return { share, offset, normal };
  }

  /** Take the neck's triangles out of a mesh and cut them finer along the neck. */
  private cut(from: THREE.SkinnedMesh, zone: { share: Float32Array; offset: Float32Array; normal: Float32Array }, body: THREE.SkinnedMesh): Piece {
    const { hiddenSkin } = this.character;
    const { geometry } = from;
    const ids = geometry.getAttribute('_vid');
    const covered = (i: number): boolean => hiddenSkin[Math.round(ids.getX(i))] === 1;
    const between = (i: number): boolean => zone.share[i] > 0.001 && zone.share[i] < 0.999;
    const whole = this.character.wholeSkin(from);
    const triangles: number[] = [];
    const hid: boolean[] = [];
    const left: number[] = [];
    for (let i = 0; i < whole.count; i += 3) {
      const three = [whole.getX(i), whole.getX(i + 1), whole.getX(i + 2)];
      const shares = three.map((at) => zone.share[at]);
      const under = three.some(covered);
      if (three.some(between) || Math.max(...shares) - Math.min(...shares) > 0.5) {
        // (skin that a collar hides comes up out of it: `round` keeps it inside)
        triangles.push(...three);
        hid.push(under);
      } else if (!under) left.push(...three);
    }
    // (the next row of what stays goes along under itself: no light comes through where the two meet)
    const border = new Set(triangles);
    const rim = new Set<number>();
    for (let i = 0; i < left.length; i += 3) {
      const three = left.slice(i, i + 3);
      if (!three.some((at) => border.has(at))) continue;
      triangles.push(...three);
      hid.push(false);
      three.forEach((at) => border.has(at) || rim.add(at));
    }
    // the points it needs, and the middles of the edges that are too long
    const source: number[] = [];
    const number = new Map<number, number>();
    let faces = triangles.map((at) => {
      if (!number.has(at)) {
        number.set(at, source.length);
        source.push(at);
      }
      return number.get(at)!;
    });
    const share = source.map((at) => zone.share[at]);
    const middles: number[] = [];
    const edges = new Map<string, number>();
    const middle = (a: number, b: number): number => {
      if (Math.abs(share[a] - share[b]) <= (Math.min(share[a], share[b]) < 0.12 ? FINE.low : FINE.all)) return -1;
      const key = a < b ? `${a} ${b}` : `${b} ${a}`;
      if (!edges.has(key)) {
        edges.set(key, share.length);
        share.push((share[a] + share[b]) / 2);
        middles.push(a, b);
      }
      return edges.get(key)!;
    };
    let covers = hid;
    for (let cuts = 0; cuts < 8; cuts += 1) {
      const next: number[] = [];
      const over: boolean[] = [];
      let more = false;
      for (let i = 0; i < faces.length; i += 3) {
        const [a, b, c] = [faces[i], faces[i + 1], faces[i + 2]];
        const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
        const count = Number(ab >= 0) + Number(bc >= 0) + Number(ca >= 0);
        more ||= count > 0;
        if (count === 0) next.push(a, b, c);
        else if (count === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
        else if (count === 2) {
          // (the corner between the two edges that are cut, and the rest in two)
          const [p, q, r, pq, rp] = ab >= 0 && ca >= 0 ? [a, b, c, ab, ca] : ab >= 0 ? [b, c, a, bc, ab] : [c, a, b, ca, bc];
          next.push(p, pq, rp, pq, q, r, pq, r, rp);
        } else {
          const [p, q, r, pq] = ab >= 0 ? [a, b, c, ab] : bc >= 0 ? [b, c, a, bc] : [c, a, b, ca];
          next.push(p, pq, r, pq, q, r);
        }
        while (over.length < next.length / 3) over.push(covers[i / 3]);
      }
      faces = next;
      covers = over;
      if (!more) break;
    }
    // (what clothes hide begins inside them)
    faces = faces.filter((_, i) => {
      const at = i - (i % 3);
      return !covers[at / 3] || Math.max(share[faces[at]], share[faces[at + 1]], share[faces[at + 2]]) > HID.from;
    });
    const own = source.length;
    const count = share.length;
    const spread = (size: number, read: (at: number, k: number) => number): Float32Array => {
      const out = new Float32Array(count * size);
      for (let i = 0; i < count; i += 1) {
        for (let k = 0; k < size; k += 1) {
          out[i * size + k] = i < own ? read(source[i], k) : (out[middles[(i - own) * 2] * size + k] + out[middles[(i - own) * 2 + 1] * size + k]) / 2;
        }
      }
      return out;
    };
    const drawn = new THREE.BufferGeometry();
    drawn.setIndex(faces);
    drawn.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    drawn.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage));
    for (const name of ['uv', 'color', '_shadow']) {
      const attribute = body.geometry.getAttribute(name) ? geometry.getAttribute(name) : undefined;
      if (attribute) drawn.setAttribute(name, new THREE.BufferAttribute(spread(attribute.itemSize, (at, k) => attribute.getComponent(at, k)), attribute.itemSize));
      else if (name === '_shadow') drawn.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count), 1));
    }
    // (the shade baked under the collar and the chin was for skin that lies there)
    const color = drawn.getAttribute('color');
    if (color) for (let i = 0; i < count; i += 1) for (let k = 0; k < 3; k += 1) color.setComponent(i, k, THREE.MathUtils.lerp(color.getComponent(i, k), 1, smooth(0.0, 0.12, share[i]) * (1 - smooth(0.88, 1, share[i]))));
    const offset = spread(3, (at, k) => zone.offset[at * 3 + k]);
    const round = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const far = Math.hypot(offset[i * 3], offset[i * 3 + 2]) || 1;
      round.set([share[i], offset[i * 3] / far, offset[i * 3 + 2] / far], i * 3);
    }
    drawn.setAttribute('aNeck', new THREE.BufferAttribute(round, 3));
    drawn.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(count * 4), 4));
    const weight = new Float32Array(count * 4);
    for (let i = 0; i < count; i += 1) weight[i * 4] = 1;
    drawn.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    const mesh = new THREE.SkinnedMesh(drawn, from.material);
    mesh.name = `LongNeck_${from.name}`;
    mesh.bind(this.ground, new THREE.Matrix4());
    mesh.frustumCulled = false;
    mesh.castShadow = from.castShadow;
    mesh.receiveShadow = from.receiveShadow;
    mesh.visible = false;
    this.character.root.add(mesh);
    return {
      from,
      mesh,
      own,
      source: Uint32Array.from(source),
      between: Uint32Array.from(middles),
      share: Float32Array.from(share),
      offset,
      normal: spread(3, (at, k) => zone.normal[at * 3 + k]),
      deep: spread(1, (at) => (covered(at) ? HID.deep : rim.has(at) ? 0.0005 : 0)),
      left: new THREE.BufferAttribute(Uint32Array.from(left), 1),
    };
  }

  /** What follows the head by a part only would be drawn out between two people: all or nothing while the neck is out. */
  private bind(mesh: THREE.SkinnedMesh, share?: Float32Array): Bound | null {
    const { bones, boneInverses } = mesh.skeleton;
    const head = bones.findIndex((bone) => bone.name === 'head');
    if (head < 0) return null;
    const under = bones.map((bone) => {
      for (let node: THREE.Object3D | null = bone; node; node = node.parent) if (node === bones[head]) return true;
      return false;
    });
    const index = mesh.geometry.getAttribute('skinIndex') as THREE.BufferAttribute;
    const weight = mesh.geometry.getAttribute('skinWeight') as THREE.BufferAttribute;
    const still = bones.length;
    // (kept in the same kind of numbers: another kind means another shader for the graphics card)
    const like = (from: THREE.BufferAttribute): THREE.BufferAttribute => new THREE.BufferAttribute(new (from.array.constructor as Uint16ArrayConstructor)(from.count * 4), 4, from.normalized);
    const [index2, weight2] = [like(index), like(weight)];
    let changed = share !== undefined;
    for (let i = 0; i < index.count; i += 1) {
      let on = 0;
      for (let k = 0; k < 4; k += 1) if (under[index.getComponent(i, k)]) on += weight.getComponent(i, k);
      // (hair goes with the head to its tips; a collar, a choker, a chain stay)
      const goes = share ? share[i] > 0.5 : mesh.name === 'Hair' || on > 0.9;
      for (let k = 0; k < 4; k += 1) {
        const bone = index.getComponent(i, k);
        const has = weight.getComponent(i, k);
        index2.setComponent(i, k, goes === under[bone] ? bone : goes ? head : still);
        weight2.setComponent(i, k, has);
        if (goes !== under[bone] && has > 0.001) changed = true;
      }
    }
    if (!changed) return null;
    const own = { skeleton: mesh.skeleton, index, weight, triangles: mesh.geometry.index };
    const skeleton = new THREE.Skeleton([...bones, this.still], [...boneInverses, boneInverses[head]]);
    const piece = this.pieces.find(({ from }) => from === mesh);
    return { mesh, own, out: { skeleton, index: index2, weight: weight2, triangles: piece?.left ?? own.triangles } };
  }

  /** The head bone is at its place and has not been moved yet. True if it is going to be (`out`: how far, world). */
  before(out: THREE.Vector3): boolean {
    if (out.length() < 0.0005) {
      if (this.drawn) this.end();
      return false;
    }
    if (!this.drawn) this.begin();
    this.still.matrixWorld.copy(this.character.bone('head').matrixWorld);
    return true;
  }

  /** The head is where it is going to be: the skin is laid from the collar to it. */
  after(): void {
    if (!this.drawn || !this.pieces.length) return;
    const [body, head] = [this.pieces[0].from, this.pieces[1].from];
    // the two ends, each as its bone has it
    const frame = (mesh: THREE.SkinnedMesh, name: string, at: THREE.Vector3): { place: THREE.Vector3; turn: THREE.Quaternion } => {
      const k = mesh.skeleton.bones.findIndex((bone) => bone.name === name);
      const inverse = mesh.skeleton.boneInverses[k];
      const matrix = mesh.skeleton.bones[k].matrixWorld.clone().multiply(inverse);
      const neck = new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[mesh.skeleton.bones.findIndex((bone) => bone.name === 'neck_01')].clone().invert());
      const unit = 1 / matrix.getMaxScaleOnAxis();
      return { place: at.clone().multiplyScalar(unit).add(neck).applyMatrix4(matrix), turn: new THREE.Quaternion().setFromRotationMatrix(matrix.clone().scale(_a.setScalar(unit))) };
    };
    const low = frame(body, 'neck_01', this.foot);
    const high = frame(head, 'head', this.top);
    this.lay(low, high);
    this.middle.copy(this.places[Math.round(STEPS * 0.62)]);
    const drawn = smooth(0.02, 0.14, this.long - this.rest);
    this.character.neck.neckShape.value.set(0, 0, Math.max(0.0001, drawn), this.long * 100);
    const lifted = this.top.clone().sub(this.foot);
    for (const piece of this.pieces) this.round(piece, high, lifted, drawn);
  }

  /** The curve from the collar to the skull: it leaves the one and comes to the other the way they stand. */
  private lay(low: { place: THREE.Vector3; turn: THREE.Quaternion }, high: { place: THREE.Vector3; turn: THREE.Quaternion }): void {
    const axis = this.top.clone().sub(this.foot).normalize();
    const [from, to] = [axis.clone().applyQuaternion(low.turn), axis.clone().applyQuaternion(high.turn)];
    const far = low.place.distanceTo(high.place);
    const first = low.place.clone().addScaledVector(from, Math.min(0.46 * far, 0.42));
    const second = high.place.clone().addScaledVector(to, -Math.min(0.36 * far, 0.2));
    const { places, turns } = this;
    // (evenly spaced: laid once with uneven steps, then by its length)
    const rough = Array.from({ length: STEPS * 2 + 1 }, (_, i) => {
      const t = i / (STEPS * 2);
      const u = 1 - t;
      return new THREE.Vector3().addScaledVector(low.place, u * u * u).addScaledVector(first, 3 * u * u * t).addScaledVector(second, 3 * u * t * t).addScaledVector(high.place, t * t * t);
    });
    const run = [0];
    for (let i = 1; i < rough.length; i += 1) run.push(run[i - 1] + rough[i].distanceTo(rough[i - 1]));
    this.long = run[run.length - 1];
    for (let i = 0, k = 0; i <= STEPS; i += 1) {
      const want = (this.long * i) / STEPS;
      while (k < run.length - 2 && run[k + 1] < want) k += 1;
      places[i].lerpVectors(rough[k], rough[k + 1], Math.min(1, (want - run[k]) / Math.max(1e-6, run[k + 1] - run[k])));
    }
    // the turn is handed on from step to step, and what is missing to the head's own goes in evenly
    const way = from.clone();
    turns[0].copy(low.turn);
    for (let i = 1; i <= STEPS; i += 1) {
      const next = i === STEPS ? to : _a.subVectors(places[i + 1], places[i - 1]).normalize();
      turns[i].copy(turns[i - 1]).premultiply(_q.setFromUnitVectors(way, next));
      way.copy(next);
    }
    const missing = high.turn.clone().multiply(turns[STEPS].clone().invert());
    let angle = 2 * Math.atan2(_a.set(missing.x, missing.y, missing.z).dot(to), missing.w);
    if (angle > Math.PI) angle -= 2 * Math.PI;
    if (angle < -Math.PI) angle += 2 * Math.PI;
    for (let i = 1; i <= STEPS; i += 1) {
      const about = i === STEPS ? to : _a.subVectors(places[i + 1], places[i - 1]).normalize();
      turns[i].premultiply(_q.setFromAxisAngle(about, (angle * i) / STEPS));
    }
  }

  /** Lay one piece round the curve. */
  private round(piece: Piece, high: { place: THREE.Vector3; turn: THREE.Quaternion }, axisWay: THREE.Vector3, drawn: number): void {
    const { places, turns, long, rest, thick } = this;
    const { share, offset, normal, deep, own, source, between, from } = piece;
    const position = piece.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normals = piece.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const [out, turned] = [position.array, normals.array];
    const axis = axisWay.clone().normalize();
    // how much of the length the two ends keep their own shape for
    const end = Math.min(0.28, 0.055 / long);
    const stretch = Math.max(1, long / rest);
    const grown = smooth(0, 0.012, long - rest);
    const slimmer = smooth(0.03, 0.3, long - rest);
    // (where the skin would be if the head had not gone)
    const { skeleton, index, weight } = this.bound.find(({ mesh }) => mesh === from)!.own;
    const points = from.geometry.getAttribute('position');
    const rests = from.geometry.getAttribute('normal');
    const body = skeleton.bones.map((bone, k) => new THREE.Matrix4().multiplyMatrices((bone.name === 'head' ? this.still : bone).matrixWorld, skeleton.boneInverses[k]).multiply(from.bindMatrix));
    const [low, lowNormal] = [new Float32Array(share.length * 3), new Float32Array(share.length * 3)];
    for (let i = 0; i < share.length; i += 1) {
      const s = share[i];
      // where the body below has this point
      if (i < own) {
        // (those far up too: what lies between them and a low one is reckoned from both)
        _c.set(0, 0, 0);
        const straight = _b.set(0, 0, 0);
        for (let k = 0; k < 4; k += 1) {
          const has = weight.getComponent(source[i], k);
          if (!has) continue;
          const matrix = body[index.getComponent(source[i], k)];
          _c.addScaledVector(_a.fromBufferAttribute(points, source[i]).applyMatrix4(matrix), has);
          straight.addScaledVector(_a.fromBufferAttribute(rests, source[i]).transformDirection(matrix), has);
        }
        straight.normalize().toArray(lowNormal, i * 3);
        _c.addScaledVector(straight, -deep[i]).toArray(low, i * 3);
      } else {
        const [a, b] = [between[(i - own) * 2] * 3, between[(i - own) * 2 + 1] * 3];
        for (let k = 0; k < 3; k += 1) {
          low[i * 3 + k] = (low[a + k] + low[b + k]) / 2;
          lowNormal[i * 3 + k] = (lowNormal[a + k] + lowNormal[b + k]) / 2;
        }
      }
      // a column that comes up out of the collar: the skin that ran out to the shoulders or the jaw is drawn in
      const [ox, oy, oz] = [offset[i * 3], offset[i * 3 + 1], offset[i * 3 + 2]];
      const along = ox * axis.x + oy * axis.y + oz * axis.z;
      const across = _a.set(ox - axis.x * along, oy - axis.y * along, oz - axis.z * along);
      const wide = Math.max(1e-4, across.length());
      // (as wide as the neck was at this height: it comes up through a collar without touching it)
      const up = s * long;
      const least = this.wideAt(up, Math.atan2(across.x, across.z), slimmer) - deep[i] * 0.8 * (1 - smooth(rest * 0.5, rest, up));
      const full = Math.min(wide, THREE.MathUtils.lerp(wide, thick, grown * smooth(0, 0.035, (1 - s) * long) * smooth(0, end, s)));
      const thin = Math.min(wide, least) * (1 - 0.14 * drawn * 4 * s * (1 - s));
      // (under the jaw it widens again, over the breadth of a hand)
      const drawnIn = grown * smooth(0, end, s) * smooth(0, 0.1, (1 - s) * long);
      across.multiplyScalar(THREE.MathUtils.lerp(full, thin, drawnIn) / wide);
      // (what a point is off along the neck counts where the ends keep their shape)
      across.addScaledVector(axis, along * (1 - drawnIn));
      const at = s * STEPS;
      const step = Math.min(STEPS - 1, Math.floor(at));
      const part = at - step;
      _q.copy(turns[step]).slerp(turns[step + 1], part);
      across.applyQuaternion(_q).add(_b.lerpVectors(places[step], places[step + 1], part));
      // the normal: skin that is pulled long stands steeper along the neck
      const nx = normal[i * 3];
      const ny = normal[i * 3 + 1];
      const nz = normal[i * 3 + 2];
      const na = nx * axis.x + ny * axis.y + nz * axis.z;
      const less = na * (1 / (1 + (stretch - 1) * drawnIn) - 1);
      _c.set(nx + axis.x * less, ny + axis.y * less, nz + axis.z * less).applyQuaternion(_q);
      // each end goes over into what it hangs on
      const below = s < 0.5 ? 1 - smooth(0, end * 0.8, s) : 0;
      if (below > 0) {
        across.lerp(_b.fromArray(low, i * 3), below);
        _c.lerp(_b.fromArray(lowNormal, i * 3), below);
      }
      const above = smooth(1 - end * 0.8, 1, s);
      if (above > 0) {
        // (as the head alone would have it: from the top of the middle line)
        _b.set(ox, oy, oz).addScaledVector(axisWay, s - 1).applyQuaternion(high.turn).add(high.place);
        across.lerp(_b, above);
        _c.lerp(_b.set(nx, ny, nz).applyQuaternion(high.turn), above);
      }
      across.toArray(out, i * 3);
      _c.normalize().toArray(turned, i * 3);
    }
    position.needsUpdate = normals.needsUpdate = true;
  }

  private wear(which: 'own' | 'out'): void {
    for (const one of this.bound) {
      const { mesh } = one;
      const { skeleton, index, weight, triangles } = one[which];
      mesh.skeleton = skeleton;
      mesh.geometry.setAttribute('skinIndex', index);
      mesh.geometry.setAttribute('skinWeight', weight);
      if (triangles && one.out.triangles !== one.own.triangles) mesh.geometry.setIndex(triangles);
    }
    // (whoever has no head to be seen, the player, has no neck)
    const seen = this.pieces.every(({ from }) => from.visible);
    this.pieces.forEach(({ mesh }) => (mesh.visible = which === 'out' && seen));
  }

  private begin(): void {
    this.prepare();
    this.drawn = true;
    for (const { mesh, own, out } of this.bound) {
      if (out.triangles === own.triangles) out.triangles = mesh.geometry.index;
      own.triangles = mesh.geometry.index;
    }
    this.wear('out');
  }

  private end(): void {
    this.drawn = false;
    this.character.neck.neckShape.value.set(0, 0, 0, 1);
    this.wear('own');
  }

  dispose(): void {
    if (this.drawn) this.end();
    for (const { mesh } of this.pieces) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    this.bound.forEach(({ out }) => out.skeleton.dispose());
    this.carried.forEach((geometry) => geometry.dispose());
    this.carried = [];
    this.ground.dispose();
    this.pieces = [];
    this.bound = [];
    this.made = '';
  }
}
