import * as THREE from 'three';

/** Locks narrower than this throw no shadow at all; locks narrower than LOOSE throw none where they hang on the chest (metres). */
const WISP = 0.01;
const LOOSE = 0.022;
/** how far below the head's joint a loose lock stops throwing (metres) */
const CHEST = 0.2;

/**
 * Which hair throws a shadow. Long styles have loose strands in front of the chest; under the one lamp each of them drew a
 * dark stripe on the skin and the cloth behind it. The mass of the hair keeps its shadow, loose strands lose theirs.
 * The strands are told apart by their mesh: every lock is an island of its own, as wide as its area over its length.
 */
export function thinHairShadow(mesh: THREE.SkinnedMesh, head: THREE.Object3D | undefined): void {
  const { geometry } = mesh;
  if (geometry.hasAttribute('throwsShadow') || !geometry.index || !head) return;
  mesh.updateWorldMatrix(true, false);
  mesh.skeleton.bones.forEach((bone) => bone.updateWorldMatrix(true, false));
  const top = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld).y;
  const index = geometry.index.array;
  const count = geometry.getAttribute('position').count;
  const place = Array.from({ length: count }, (_, i) => mesh.localToWorld(mesh.getVertexPosition(i, new THREE.Vector3())));
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let t = 0; t < index.length; t += 3) {
    const a = root(index[t]);
    parent[root(index[t + 1])] = a;
    parent[root(index[t + 2])] = a;
  }
  const locks = new Map<number, { area: number; box: THREE.Box3 }>();
  for (let i = 0; i < count; i += 1) {
    const lock = locks.get(root(i)) ?? { area: 0, box: new THREE.Box3() };
    lock.box.expandByPoint(place[i]);
    locks.set(root(i), lock);
  }
  const triangle = new THREE.Triangle();
  for (let t = 0; t < index.length; t += 3) locks.get(root(index[t]))!.area += triangle.set(place[index[t]], place[index[t + 1]], place[index[t + 2]]).getArea();
  const size = new THREE.Vector3();
  const throws = Float32Array.from({ length: count }, (_, i) => {
    const { area, box } = locks.get(root(i))!;
    const width = area / Math.max(0.01, box.getSize(size).length());
    return width < WISP || (width < LOOSE && top - place[i].y > CHEST) ? 0 : 1;
  });
  geometry.setAttribute('throwsShadow', new THREE.BufferAttribute(throws, 1));
  // (a material of its own: the shadow pass writes each mesh's picture into it)
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float throwsShadow;\nvarying float vThrows;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvThrows = throwsShadow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vThrows;')
      .replace('void main() {', 'void main() {\n\tif ( vThrows < 0.5 ) discard;');
  };
  depth.customProgramCacheKey = () => 'hair-shadow';
  mesh.customDepthMaterial = depth;
}
