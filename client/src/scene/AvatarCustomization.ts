import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { OutfitDef, SignaturePropType } from '@shared/catalog.ts';

export interface ResolvedAvatarBones {
  headNode: THREE.Object3D | null;
  leftArmNode: THREE.Object3D | null;
  rightArmNode: THREE.Object3D | null;
  rightHandNode: THREE.Object3D | null;
  isLegacySplitRig: boolean;
  hasBuiltInHead: boolean;
}

const HEAD_NAMES = [
  'HeadMount',
  'mixamorig:Head',
  'mixamorigHead',
  'Head',
  'head',
  'DEF-head',
  'Bip001_Head',
  'Bip01_Head',
];

const LEFT_ARM_NAMES = [
  'LeftArm',
  'mixamorig:LeftArm',
  'mixamorigLeftArm',
  'UpperArm.L',
  'upper_arm.L',
  'DEF-upper_arm.L',
  'Bip001_L_UpperArm',
  'LeftUpperArm',
];

const RIGHT_ARM_NAMES = [
  'RightArm',
  'mixamorig:RightArm',
  'mixamorigRightArm',
  'UpperArm.R',
  'upper_arm.R',
  'DEF-upper_arm.R',
  'Bip001_R_UpperArm',
  'RightUpperArm',
];

const RIGHT_HAND_NAMES = [
  'RightHand',
  'mixamorig:RightHand',
  'mixamorigRightHand',
  'Hand.R',
  'hand.R',
  'DEF-hand.R',
  'Bip001_R_Hand',
];

function findFirstByName(root: THREE.Object3D, candidates: readonly string[]): THREE.Object3D | null {
  for (const name of candidates) {
    const exact = root.getObjectByName(name);
    if (exact) return exact;
  }
  const lowerMap = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    if (obj.name && !lowerMap.has(obj.name.toLowerCase())) {
      lowerMap.set(obj.name.toLowerCase(), obj);
    }
  });
  for (const name of candidates) {
    const hit = lowerMap.get(name.toLowerCase());
    if (hit) return hit;
  }
  return null;
}

/**
 * Safely clones both static GLTF hierarchies AND SkinnedMesh skeletal rigs from agy.
 */
export function cloneGltfSceneSafe(source: THREE.Object3D): THREE.Object3D {
  let hasSkinned = false;
  source.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      hasSkinned = true;
    }
  });
  return hasSkinned ? SkeletonUtils.clone(source) : source.clone(true);
}

/**
 * Resolves either legacy HeadMount/LeftArm/RightArm nodes OR standard skeletal bones (Mixamo/Blender/VRM).
 * If `body` is a unified full-body model that already contains its own Head bone/mesh (without `HeadMount`),
 * `hasBuiltInHead` is true so the loader skips attaching the separate `chars/*_base.glb` head.
 */
export function resolveAvatarBones(body: THREE.Object3D): ResolvedAvatarBones {
  const legacyMount = body.getObjectByName('HeadMount') ?? null;
  const headNode = legacyMount ?? findFirstByName(body, HEAD_NAMES);
  const leftArmNode = findFirstByName(body, LEFT_ARM_NAMES);
  const rightArmNode = findFirstByName(body, RIGHT_ARM_NAMES);
  const rightHandNode = findFirstByName(body, RIGHT_HAND_NAMES);

  const isLegacySplitRig = legacyMount !== null;
  const hasBuiltInHead = !isLegacySplitRig && headNode !== null;

  return {
    headNode,
    leftArmNode,
    rightArmNode,
    rightHandNode,
    isLegacySplitRig,
    hasBuiltInHead,
  };
}

/**
 * Applies unmistakable series material finishes (Neon Rain cyan glow, 90s Velvet amber sheen,
 * Obsidian Gala black-gold satin, Crimson House scarlet dealer mantle) onto legacy procedural
 * outfit meshes while preserving agy's custom baked textures untouched on new rigs.
 */
export function applyOutfitSeriesFinish(body: THREE.Object3D, outfit: OutfitDef): void {
  if (!body.getObjectByName('HeadMount')) {
    // Custom replaced rig from agy — keep artist's original authored materials untouched!
    return;
  }

  const topCol = new THREE.Color(outfit.topColor);
  const accCol = new THREE.Color(outfit.accentColor);

  body.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    // Do not tint arm/hand skin meshes or head meshes
    if (/Head|Hair|Arm/i.test(mesh.name)) return;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const cloned = mats.map((m) => {
      const std = (m as THREE.MeshStandardMaterial).clone();
      if (!std.isMeshStandardMaterial) return m;

      if (outfit.seriesKey === 'neon') {
        std.color.lerp(topCol, 0.42);
        std.emissive.copy(accCol);
        std.emissiveIntensity = 0.24;
        std.roughness = 0.42;
        std.metalness = 0.28;
      } else if (outfit.seriesKey === 'velvet') {
        std.color.lerp(topCol, 0.48);
        std.emissive.copy(topCol).lerp(accCol, 0.35);
        std.emissiveIntensity = 0.16;
        std.roughness = 0.78;
        std.metalness = 0.08;
      } else if (outfit.seriesKey === 'gala') {
        std.color.lerp(new THREE.Color('#18181f'), 0.55);
        std.emissive.copy(accCol);
        std.emissiveIntensity = 0.14;
        std.roughness = 0.32;
        std.metalness = 0.46;
      } else if (outfit.seriesKey === 'crimson') {
        std.color.lerp(new THREE.Color('#991b1b'), 0.58);
        std.emissive.set('#ef4444');
        std.emissiveIntensity = 0.26;
        std.roughness = 0.38;
        std.metalness = 0.36;
      } else {
        std.color.lerp(topCol, 0.25);
      }
      return std;
    });

    mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
  });
}

/**
 * Builds each character's unmistakable 3D signature personal table prop so all 8 characters
 * have immediate visual personality on both the Wardrobe rail and the 4-player walnut table!
 */
export function createSignaturePropMesh(propType: SignaturePropType): THREE.Group {
  const g = new THREE.Group();
  g.name = `SignatureProp_${propType}`;

  const brassMat = new THREE.MeshStandardMaterial({
    color: '#d4a347',
    metalness: 0.85,
    roughness: 0.24,
    emissive: '#3d2808',
    emissiveIntensity: 0.22,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#1e2430',
    metalness: 0.78,
    roughness: 0.28,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({
    color: '#991b1b',
    roughness: 0.46,
    metalness: 0.12,
    emissive: '#3b0707',
    emissiveIntensity: 0.25,
  });

  switch (propType) {
    case 'lighter': {
      // Flip-open brushed brass Zippo lighter
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.014, 0.056), brassMat);
      body.position.set(0, 0.007, 0);
      body.rotation.y = 0.35;
      g.add(body);
      const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.016, 10), darkMetalMat);
      chimney.position.set(0.004, 0.018, -0.01);
      g.add(chimney);
      break;
    }
    case 'dossier': {
      // Sealed crimson legal folder + gold fountain pen
      const folder = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.19), crimsonMat);
      folder.position.set(0, 0.006, 0);
      folder.rotation.y = -0.18;
      g.add(folder);
      const seal = new THREE.Mesh(new THREE.BoxGeometry(0.142, 0.013, 0.018), brassMat);
      seal.position.set(0, 0.0065, 0);
      seal.rotation.y = -0.18;
      g.add(seal);
      const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0035, 0.135, 10), brassMat);
      pen.rotation.z = Math.PI / 2;
      pen.rotation.y = 0.24;
      pen.position.set(0.01, 0.016, 0.03);
      g.add(pen);
      break;
    }
    case 'whiskey': {
      // Coaster + crystal rocks tumbler + amber whiskey + ice cube
      const coaster = new THREE.Mesh(
        new THREE.CylinderGeometry(0.046, 0.046, 0.004, 18),
        new THREE.MeshStandardMaterial({ color: '#291d14', roughness: 0.8 }),
      );
      coaster.position.y = 0.002;
      g.add(coaster);
      const liquid = new THREE.Mesh(
        new THREE.CylinderGeometry(0.033, 0.030, 0.036, 16),
        new THREE.MeshStandardMaterial({
          color: '#d97706',
          emissive: '#78350f',
          emissiveIntensity: 0.45,
          roughness: 0.16,
          transparent: true,
          opacity: 0.88,
        }),
      );
      liquid.position.y = 0.024;
      g.add(liquid);
      const glass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.038, 0.034, 0.068, 18),
        new THREE.MeshStandardMaterial({
          color: '#e2e8f0',
          roughness: 0.08,
          metalness: 0.1,
          transparent: true,
          opacity: 0.34,
        }),
      );
      glass.position.y = 0.038;
      g.add(glass);
      break;
    }
    case 'keypad': {
      // Custom anodized macro-keypad with glowing cyan mechanical keys
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.016, 0.115), darkMetalMat);
      base.position.y = 0.008;
      base.rotation.y = -0.22;
      g.add(base);
      const keyMat = new THREE.MeshStandardMaterial({
        color: '#0ea5e9',
        emissive: '#22d3ee',
        emissiveIntensity: 0.85,
        roughness: 0.3,
      });
      for (let r = -1; r <= 1; r++) {
        for (let c = -1; c <= 1; c++) {
          const k = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.008, 0.02), keyMat);
          k.position.set(c * 0.025, 0.018, r * 0.026);
          g.add(k);
        }
      }
      break;
    }
    case 'car_keys': {
      // Sleek sculpted metallic roadster keyfob + brass key ring
      const fob = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.072), darkMetalMat);
      fob.position.set(0, 0.007, 0);
      fob.rotation.y = 0.4;
      g.add(fob);
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.015, 0.024), brassMat);
      crest.position.set(0, 0.0075, 0);
      crest.rotation.y = 0.4;
      g.add(crest);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0025, 8, 18), brassMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0.018, 0.003, 0.042);
      g.add(ring);
      break;
    }
    case 'card_case': {
      // Brushed gold business-card case + crimson lipstick cylinder
      const holder = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.012, 0.062), brassMat);
      holder.position.set(-0.01, 0.006, 0);
      holder.rotation.y = 0.25;
      g.add(holder);
      const lipBase = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.042, 12), darkMetalMat);
      lipBase.position.set(0.052, 0.021, 0.012);
      g.add(lipBase);
      const lipTip = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0075, 0.02, 12), crimsonMat);
      lipTip.position.set(0.052, 0.05, 0.012);
      g.add(lipTip);
      break;
    }
    case 'loupe': {
      // Vintage brass magnifying glass resting over an audit slip
      const slip = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.003, 0.14),
        new THREE.MeshStandardMaterial({ color: '#e7dcc8', roughness: 0.85 }),
      );
      slip.position.y = 0.0015;
      slip.rotation.y = 0.15;
      g.add(slip);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0045, 10, 22), brassMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(0, 0.009, -0.01);
      g.add(rim);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.004, 0.068, 10), darkMetalMat);
      handle.rotation.x = Math.PI / 2;
      handle.rotation.z = -0.35;
      handle.position.set(0.022, 0.008, 0.048);
      g.add(handle);
      break;
    }
    case 'walkman': {
      // Retro cassette player with window + orange plug accent
      const chassis = new THREE.Mesh(
        new THREE.BoxGeometry(0.088, 0.024, 0.122),
        new THREE.MeshStandardMaterial({ color: '#1e3a8a', metalness: 0.45, roughness: 0.36 }),
      );
      chassis.position.y = 0.012;
      chassis.rotation.y = -0.28;
      g.add(chassis);
      const windowPane = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.025, 0.064), brassMat);
      windowPane.position.y = 0.0125;
      windowPane.rotation.y = -0.28;
      g.add(windowPane);
      break;
    }
  }

  return g;
}
