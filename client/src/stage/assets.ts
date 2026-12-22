import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
const textureLoader = new THREE.TextureLoader();

export function loadGltf(url: string): Promise<GLTF> {
  return gltfLoader.loadAsync(url);
}

export interface PbrSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** ambient occlusion (R), roughness (G), metalness (B) */
  arm: THREE.Texture;
}

function tiled(url: string, repeat: number, srgb: boolean): THREE.Texture {
  const texture = textureLoader.load(url);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 8;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A Poly Haven material set from /textures/v2. */
export function loadPbr(name: string, repeat = 1): PbrSet {
  const base = `/textures/v2/${name}`;
  return {
    map: tiled(`${base}_diff.webp`, repeat, true),
    normalMap: tiled(`${base}_nor.webp`, repeat, false),
    arm: tiled(`${base}_arm.webp`, repeat, false),
  };
}

export function pbrMaterial(name: string, repeat = 1, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const set = loadPbr(name, repeat);
  return new THREE.MeshStandardMaterial({
    map: set.map,
    normalMap: set.normalMap,
    roughnessMap: set.arm,
    metalnessMap: set.arm,
    metalness: 1,
    roughness: 1,
    ...extra,
  });
}
