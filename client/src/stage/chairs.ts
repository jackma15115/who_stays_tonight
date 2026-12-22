import * as THREE from 'three';

/**
 * The four chairs at the table are baked into the room's few big meshes. What turns on a chair (seat, back, arms; not the column
 * and the star) is found there and put at the end of each mesh's index, once; from then on the room leaves out the four and they
 * are drawn by themselves, with the same vertices, and materials that are the room's but for a faint cold edge: in the lamp's dark
 * the black mesh would read as holes, and an empty chair's turn would not be seen. The edge is a fresnel term (only where a
 * surface turns away from the eye), so the room as a whole gets no brighter.
 */

/** the edge's light (linear), and how little of it a level side gets (a seat seen along its top would go grey all over) */
const RIM = { colour: new THREE.Color(0.36, 0.4, 0.48), level: 0.25 };
const rimUniform = { value: RIM.colour };
const RIM_GLSL = /* glsl */ `{
	float chairEdge = 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) );
	float chairLevel = abs( dot( normal, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) ) );
	outgoingLight += chairRim * chairEdge * chairEdge * chairEdge * mix( 1.0, ${RIM.level.toFixed(3)}, chairLevel );
}
#include <opaque_fragment>`;

/** The room's material with the edge: its own program, sharing everything else (the lamp's uniforms, the baked light). */
function rimmed(source: THREE.Material, made: Map<THREE.Material, THREE.Material>): THREE.Material {
  const known = made.get(source);
  if (known) return known;
  // (what only stands in for them in the lamp's shadow draws no colour: it stays as it is)
  if (!(source instanceof THREE.MeshStandardMaterial || source instanceof THREE.MeshLambertMaterial)) return source;
  const material = source.clone();
  const before = source.onBeforeCompile.bind(source);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    shader.uniforms.chairRim = rimUniform;
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform vec3 chairRim;\nvoid main() {').replace('#include <opaque_fragment>', RIM_GLSL);
  };
  const key = source.customProgramCacheKey.bind(source);
  material.customProgramCacheKey = () => `${key()}|chair-rim`;
  // (the edge's light, so a check can turn it off for a frame and see what it gives)
  material.userData.chairRim = rimUniform;
  made.set(source, material);
  return material;
}
export class Chairs {
  private readonly pivots: THREE.Group[] = [];
  /** the meshes the chairs were found in, and how much of each index is the room without them */
  private readonly hosts: { geometry: THREE.BufferGeometry; rest: number }[] = [];
  private cut = false;

  constructor(
    private readonly room: THREE.Object3D,
    private readonly seats: THREE.Object3D[],
  ) {}

  /** Find the chairs in the room (once it is there). Turning them does nothing before that. */
  prepare(): void {
    if (this.cut) return;
    const meshes: THREE.Mesh[] = [];
    this.room.updateWorldMatrix(true, true);
    this.room.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry.index && !Array.isArray(mesh.material)) meshes.push(mesh);
    });
    if (!meshes.length) return;
    this.cut = true;
    const inverse = this.seats.map((seat) => seat.matrixWorld.clone().invert());
    const home = this.seats.map((seat) => new THREE.Matrix4().setPosition(AXIS.clone().applyMatrix4(seat.matrixWorld)).invert());
    this.seats.forEach(() => {
      const pivot = new THREE.Group();
      pivot.name = 'chair';
      pivot.visible = false;
      this.room.add(pivot);
      this.pivots.push(pivot);
    });
    const spot = new THREE.Vector3();
    const local = new THREE.Vector3();
    const made = new Map<THREE.Material, THREE.Material>();
    for (const mesh of meshes) {
      const { geometry } = mesh;
      const index = geometry.index!;
      const at = geometry.getAttribute('position');
      // which chair a vertex belongs to: none (-1), or the seat's number
      const owner = new Int8Array(at.count).fill(-1);
      let any = false;
      for (let i = 0; i < at.count; i += 1) {
        spot.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld);
        if (spot.y < LOW || spot.y > 1.2 || Math.abs(spot.x) > 1.4 || Math.abs(spot.z) > 1.4) continue;
        for (let k = 0; k < inverse.length; k += 1) {
          local.copy(spot).applyMatrix4(inverse[k]);
          if (Math.abs(local.x) < 0.275 && local.z > -0.42 && local.z < 0.235) {
            owner[i] = k;
            any = true;
          }
        }
      }
      if (!any) continue;
      const parts: number[][] = [[], ...this.seats.map((): number[] => [])];
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        const whose = owner[a] === owner[b] && owner[b] === owner[c] ? owner[a] : -1;
        parts[whose + 1].push(a, b, c);
      }
      if (parts.slice(1).every((part) => !part.length)) continue;
      const order = new (index.array.constructor as Uint32ArrayConstructor)(index.count);
      let from = 0;
      const ranges = parts.map((part) => {
        order.set(part, from);
        const range = { from, count: part.length };
        from += part.length;
        return range;
      });
      geometry.setIndex(new THREE.BufferAttribute(order, 1));
      this.hosts.push({ geometry, rest: ranges[0].count });
      ranges.slice(1).forEach((range, k) => {
        if (!range.count) return;
        const piece = new THREE.BufferGeometry();
        for (const name of Object.keys(geometry.attributes)) piece.setAttribute(name, geometry.getAttribute(name));
        piece.setIndex(geometry.index);
        piece.setDrawRange(range.from, range.count);
        const source = mesh.material as THREE.MeshStandardMaterial;
        const material = rimmed(source, made) as THREE.MeshStandardMaterial;
        const part = new THREE.Mesh(piece, material);
        // (what the room changes on its own material as it is tuned goes for these too)
        part.onBeforeRender = () => {
          material.lightMapIntensity = source.lightMapIntensity;
          material.envMapIntensity = source.envMapIntensity;
        };
        part.castShadow = mesh.castShadow;
        part.receiveShadow = mesh.receiveShadow;
        part.renderOrder = mesh.renderOrder;
        part.frustumCulled = false;
        part.matrixAutoUpdate = false;
        part.matrix.multiplyMatrices(home[k], mesh.matrixWorld);
        this.pivots[k].add(part);
      });
    }
    // (drawn by themselves from now on, where they stand)
    this.pivots.forEach((pivot, i) => {
      pivot.visible = true;
      pivot.position.copy(AXIS).applyMatrix4(this.seats[i].matrixWorld);
    });
    for (const { geometry, rest } of this.hosts) geometry.setDrawRange(0, rest);
  }

  /** A chair stands turned by so much (radians), `back` metres rolled away from the table. All at 0: the room as it was made. */
  turn(k: number, angle: number, back = 0): void {
    const pivot = this.pivots[k];
    if (!pivot) return;
    pivot.rotation.y = angle;
    pivot.position.copy(AXIS).setZ(AXIS.z - back).applyMatrix4(this.seats[k].matrixWorld);
  }

  /** (once they are found they are always drawn by themselves: nothing to do beforehand any more) */
  show(_on: boolean): void {}

  /** Something hangs over a chair's back and goes with it (in the seat's own directions, from the chair's column on the floor); null: nothing. */
  wear(k: number, thing: THREE.Object3D | null): void {
    this.worn[k]?.removeFromParent();
    this.worn[k] = thing;
    const pivot = this.pivots[k];
    if (!thing || !pivot) return;
    thing.rotation.y = this.seats[k].rotation.y;
    pivot.add(thing);
  }
  private readonly worn: (THREE.Object3D | null)[] = [null, null, null, null];

  /** For checks: how many triangles each chair has. */
  get sizes(): number[] {
    return this.pivots.map((pivot) => pivot.children.reduce((sum, part) => sum + ((part as THREE.Mesh).geometry?.drawRange.count ?? 0) / 3, 0));
  }
}

/** the column's middle, in the seat's space */
const AXIS = new THREE.Vector3(0, 0, -0.02);
/** what turns begins here: the plate under the seat (metres) */
const LOW = 0.35;
