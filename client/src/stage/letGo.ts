import * as THREE from 'three';

/**
 * Give back what a thing takes of the graphics memory: its shapes, its bones, its materials and their pictures. three keeps them
 * until it is told, whether the thing is still in the scene or not. Only for what nobody else uses (a character's files are loaded
 * for that one character); `pictures: false` where they are shared.
 */
export function letGo(thing: THREE.Object3D, pictures = true): void {
  thing.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    mesh.skeleton?.dispose();
    for (const material of [mesh.material, mesh.customDepthMaterial].flat()) {
      if (!material) continue;
      if (pictures) for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    }
  });
}
