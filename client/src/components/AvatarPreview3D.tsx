import { useEffect, useRef, useState, type JSX } from 'react';
import * as THREE from 'three';
import {
  applyNoirOfficeIBL,
  isSoftwareWebGLRenderer,
  optimizeTreeForSoftwareWebGL,
} from '../scene/OfficeShaders.ts';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { getCharacter, getOutfit } from '@shared/catalog.ts';
import {
  applyOutfitSeriesFinish,
  cloneGltfSceneSafe,
  createSignaturePropMesh,
  resolveAvatarBones,
} from '../scene/AvatarCustomization.ts';

export interface AvatarPreview3DProps {
  charId: string;
  outfitId: string;
  width?: number;
  height?: number;
  className?: string;
}

interface MountedAvatarRefs {
  root: THREE.Group;
  body: THREE.Object3D;
  bodyBaseY: number;
  bodyBaseRotX: number;
  headMount: THREE.Object3D;
  headBaseY: number;
  headBaseRotX: number;
  headBaseRotY: number;
  headBaseRotZ: number;
  curHeadPitch: number;
  curHeadYaw: number;
  curHeadRoll: number;
  leftArm: THREE.Object3D | null;
  leftArmBaseRot: THREE.Euler | null;
  rightArm: THREE.Object3D | null;
  rightArmBaseRot: THREE.Euler | null;
}

interface SceneHandle {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  turntable: THREE.Group;
  avatarSlot: THREE.Group;
  pedestalAccentMat: THREE.MeshStandardMaterial;
  pedestalHaloMat: THREE.MeshBasicMaterial;
  seatPipingMat: THREE.MeshStandardMaterial;
  loader: GLTFLoader;
  avatar: MountedAvatarRefs | null;
  isSoftWebGL: boolean;
}

const LOOK_TARGET = new THREE.Vector3(0, 0.98, 0.04);

function computeCameraDistance(aspect: number): number {
  if (aspect < 0.92) {
    return 1.92 + (0.92 - aspect) * 0.54;
  }
  return 1.92;
}

function resolveModelUrl(assetKey: string): string {
  if (
    assetKey.startsWith('http://') ||
    assetKey.startsWith('https://') ||
    assetKey.startsWith('/')
  ) {
    return assetKey;
  }
  return assetKey.startsWith('models/') ? `/${assetKey}` : `/models/${assetKey}`;
}

function disposeMaterial(mat: THREE.Material, visited: Set<THREE.Material>): void {
  if (visited.has(mat)) return;
  visited.add(mat);

  const std = mat as THREE.MeshStandardMaterial;
  const texProps: Array<THREE.Texture | null | undefined> = [
    std.map,
    std.emissiveMap,
    std.roughnessMap,
    std.metalnessMap,
    std.normalMap,
    std.aoMap,
    std.alphaMap,
  ];
  for (const tex of texProps) {
    if (tex) {
      tex.dispose();
    }
  }
  mat.dispose();
}

function disposeObject3D(root: THREE.Object3D): void {
  const visitedGeos = new Set<THREE.BufferGeometry>();
  const visitedMats = new Set<THREE.Material>();

  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && !visitedGeos.has(mesh.geometry)) {
      visitedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) {
        if (m) disposeMaterial(m, visitedMats);
      }
    } else if (mesh.material) {
      disposeMaterial(mesh.material, visitedMats);
    }
  });
}

function prepareLoadedTree(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
}

function normalizeAngle(rad: number): number {
  return Math.atan2(Math.sin(rad), Math.cos(rad));
}

export function AvatarPreview3D(props: AvatarPreview3DProps): JSX.Element {
  const { charId, outfitId, width, height, className } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneHandleRef = useRef<SceneHandle | null>(null);
  const loadSeqRef = useRef(0);
  const disposedRef = useRef(false);

  const yawRef = useRef(0.22);
  const targetYawRef = useRef(0.22);
  const velocityYawRef = useRef(0);
  const draggingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const lastPointerXRef = useRef(0);
  const lastInteractTimeRef = useRef(0);

  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    disposedRef.current = false;

    const initW = Math.max(1, width ?? (container.clientWidth || 260));
    const initH = Math.max(1, height ?? (container.clientHeight || 280));
    const initAspect = initW / initH;

    const scene = new THREE.Scene();
    let iblTex: THREE.Texture | null = null;

    const camera = new THREE.PerspectiveCamera(36, initAspect, 0.1, 25);
    camera.position.set(0, 1.06, computeCameraDistance(initAspect));
    camera.lookAt(LOOK_TARGET);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setIsLoading(false);
      setHasError(true);
      return;
    }

    const isSoftWebGL = isSoftwareWebGLRenderer(renderer);
    renderer.setPixelRatio(isSoftWebGL ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftWebGL;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    iblTex = applyNoirOfficeIBL(renderer, scene, 0.56);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.16;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'pan-y';
    container.appendChild(canvas);

    // =========================================================================
    // AAA Character Select Chiaroscuro Studio Lighting (Warm 2700K + Cool Slate)
    // Pillar B ("No black shadows, ever"): cool midnight-slate ambient fill
    // =========================================================================

    const hemiLight = new THREE.HemisphereLight('#4a6ea0', '#241710', 0.72);
    scene.add(hemiLight);

    const keySpot = new THREE.SpotLight('#ffc47d', 28.0, 9.5, Math.PI / 2.9, 0.68, 1.55);
    keySpot.position.set(-1.32, 2.18, 2.08);
    keySpot.target.position.set(0, 1.02, 0.06);
    keySpot.castShadow = !isSoftWebGL;
    keySpot.shadow.mapSize.set(1024, 1024);
    keySpot.shadow.camera.near = 0.5;
    keySpot.shadow.camera.far = 6.2;
    keySpot.shadow.bias = -0.00035;
    keySpot.shadow.normalBias = 0.014;
    keySpot.shadow.radius = 2.4;
    scene.add(keySpot);
    scene.add(keySpot.target);

    // Cornea & facial catchlight aligned to realistic 1:7.5 seated eye height (~1.26m)
    const eyeCatchLight = new THREE.PointLight('#fff3de', 1.85, 3.4, 1.55);
    eyeCatchLight.position.set(-0.44, 1.28, 1.24);
    if (!isSoftWebGL) { scene.add(eyeCatchLight); }

    // Cool midnight-slate & cyan rim lights sculpting hair silhouette, jawline, and shoulders
    const slateFillDir = new THREE.DirectionalLight('#5288c4', 1.15);
    slateFillDir.position.set(1.65, 1.35, 1.25);
    scene.add(slateFillDir);

    const cyanRimDir = new THREE.DirectionalLight('#4aa8eb', 2.65);
    cyanRimDir.position.set(1.85, 1.92, -1.95);
    scene.add(cyanRimDir);

    const cyanRimPoint = new THREE.PointLight('#4aa8eb', 5.2, 4.8, 1.6);
    cyanRimPoint.position.set(1.12, 1.42, -1.12);
    if (!isSoftWebGL) { scene.add(cyanRimPoint); }

    const warmRimDir = new THREE.DirectionalLight('#f59e0b', 1.25);
    warmRimDir.position.set(-1.76, 1.58, -1.82);
    scene.add(warmRimDir);

    // Upward warm walnut tabletop bounce light onto hands, sleeves, and chin
    const warmBounceFill = new THREE.DirectionalLight('#ffae52', 0.78);
    warmBounceFill.position.set(0.18, -1.15, 1.55);
    scene.add(warmBounceFill);

    const handBouncePoint = new THREE.PointLight('#ffae52', 1.65, 2.9, 1.65);
    handBouncePoint.position.set(0.08, 0.64, 0.84);
    if (!isSoftWebGL) { scene.add(handBouncePoint); }

    // =========================================================================
    // Turntable Root + Brass-Rimmed Dark Floor Pedestal + 1:7.5 Executive Chair
    // =========================================================================
    const turntable = new THREE.Group();
    turntable.rotation.y = yawRef.current;
    scene.add(turntable);

    const stageGroup = new THREE.Group();

    const obsidianPlinthMat = new THREE.MeshStandardMaterial({
      color: '#0e1422',
      roughness: 0.34,
      metalness: 0.74,
    });
    const slateDeckMat = new THREE.MeshStandardMaterial({
      color: '#172133',
      roughness: 0.46,
      metalness: 0.36,
    });
    const antiqueBrassMat = new THREE.MeshStandardMaterial({
      color: '#d4a359',
      emissive: '#5c3409',
      emissiveIntensity: 0.22,
      roughness: 0.24,
      metalness: 0.9,
    });

    const basePlinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.57, 0.63, 0.052, 56),
      obsidianPlinthMat,
    );
    basePlinth.position.y = -0.038;
    basePlinth.receiveShadow = true;
    stageGroup.add(basePlinth);

    const topDeck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.535, 0.562, 0.024, 56),
      slateDeckMat,
    );
    topDeck.position.y = -0.012;
    topDeck.receiveShadow = true;
    stageGroup.add(topDeck);

    const outerBrassRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.562, 0.011, 16, 64),
      antiqueBrassMat,
    );
    outerBrassRing.rotation.x = Math.PI / 2;
    outerBrassRing.position.y = -0.006;
    stageGroup.add(outerBrassRing);

    const innerBrassFillet = new THREE.Mesh(
      new THREE.TorusGeometry(0.522, 0.0042, 12, 64),
      antiqueBrassMat,
    );
    innerBrassFillet.rotation.x = Math.PI / 2;
    innerBrassFillet.position.y = 0.001;
    stageGroup.add(innerBrassFillet);

    const pedestalAccentMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#38bdf8',
      emissiveIntensity: 0.92,
      roughness: 0.28,
      metalness: 0.5,
    });
    const innerAccentRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.405, 0.005, 12, 56),
      pedestalAccentMat,
    );
    innerAccentRing.rotation.x = Math.PI / 2;
    innerAccentRing.position.y = 0.0015;
    stageGroup.add(innerAccentRing);

    const pedestalHaloMat = new THREE.MeshBasicMaterial({
      color: '#ffd199',
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const floorHalo = new THREE.Mesh(new THREE.RingGeometry(0.60, 0.82, 56), pedestalHaloMat);
    floorHalo.rotation.x = -Math.PI / 2;
    floorHalo.position.y = -0.064;
    stageGroup.add(floorHalo);

    const chairGunmetalMat = new THREE.MeshStandardMaterial({
      color: '#2a3548',
      roughness: 0.28,
      metalness: 0.84,
    });
    const chairLeatherMat = new THREE.MeshStandardMaterial({
      color: '#141a28',
      roughness: 0.62,
      metalness: 0.14,
    });
    const seatPipingMat = new THREE.MeshStandardMaterial({
      color: '#d4a359',
      emissive: '#d4a359',
      emissiveIntensity: 0.26,
      roughness: 0.36,
      metalness: 0.65,
    });

    const chairHubZ = -0.08;
    const baseHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.082, 0.112, 0.032, 24),
      chairGunmetalMat,
    );
    baseHub.position.set(0, 0.016, chairHubZ);
    stageGroup.add(baseHub);

    for (let i = 0; i < 5; i++) {
      const legAngle = (i * Math.PI * 2) / 5 + Math.PI / 5;
      const legSpoke = new THREE.Mesh(
        new THREE.BoxGeometry(0.034, 0.022, 0.25),
        chairGunmetalMat,
      );
      legSpoke.position.set(
        Math.sin(legAngle) * 0.135,
        0.018,
        chairHubZ + Math.cos(legAngle) * 0.135,
      );
      legSpoke.rotation.y = legAngle;
      legSpoke.castShadow = true;
      stageGroup.add(legSpoke);
    }

    const pneumaticColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.031, 0.037, 0.38, 20),
      chairGunmetalMat,
    );
    pneumaticColumn.position.set(0, 0.215, chairHubZ);
    pneumaticColumn.castShadow = true;
    stageGroup.add(pneumaticColumn);

    const brassCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.039, 0.0058, 10, 24),
      antiqueBrassMat,
    );
    brassCollar.rotation.x = Math.PI / 2;
    brassCollar.position.set(0, 0.155, chairHubZ);
    stageGroup.add(brassCollar);

    const seatCushion = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.052, 0.40),
      chairLeatherMat,
    );
    seatCushion.position.set(0, 0.432, -0.025);
    seatCushion.castShadow = true;
    seatCushion.receiveShadow = true;
    stageGroup.add(seatCushion);

    const seatPiping = new THREE.Mesh(
      new THREE.BoxGeometry(0.462, 0.011, 0.412),
      seatPipingMat,
    );
    seatPiping.position.set(0, 0.452, -0.025);
    stageGroup.add(seatPiping);

    for (const side of [-1, 1]) {
      const spar = new THREE.Mesh(
        new THREE.BoxGeometry(0.034, 0.38, 0.026),
        chairGunmetalMat,
      );
      spar.position.set(side * 0.112, 0.62, -0.21);
      spar.rotation.x = -0.07;
      spar.castShadow = true;
      stageGroup.add(spar);

      const armRiser = new THREE.Mesh(
        new THREE.BoxGeometry(0.024, 0.19, 0.028),
        chairGunmetalMat,
      );
      armRiser.position.set(side * 0.258, 0.525, -0.06);
      stageGroup.add(armRiser);

      const armPad = new THREE.Mesh(
        new THREE.BoxGeometry(0.052, 0.024, 0.22),
        chairLeatherMat,
      );
      armPad.position.set(side * 0.258, 0.628, -0.01);
      armPad.castShadow = true;
      stageGroup.add(armPad);
    }

    // Backrest & headrest scaled to realistic 1:7.5 seated human shoulders (~1.04m) & neck (~1.14m)
    const backrest = new THREE.Mesh(
      new THREE.BoxGeometry(0.44, 0.44, 0.054),
      chairLeatherMat,
    );
    backrest.position.set(0, 0.81, -0.225);
    backrest.rotation.x = -0.06;
    backrest.castShadow = true;
    backrest.receiveShadow = true;
    stageGroup.add(backrest);

    const backrestBrassTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.452, 0.013, 0.06),
      antiqueBrassMat,
    );
    backrestBrassTrim.position.set(0, 1.036, -0.238);
    stageGroup.add(backrestBrassTrim);

    const headrest = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.13, 0.052),
      chairLeatherMat,
    );
    headrest.position.set(0, 1.125, -0.236);
    headrest.rotation.x = -0.02;
    headrest.castShadow = true;
    headrest.receiveShadow = true;
    stageGroup.add(headrest);

    // Diegetic Dark-Walnut & Brushed-Brass Table Ledge at y = 0.822m so tabletop-resting hands sit flush in Wardrobe 3D view!
    const deskWalnutMat = new THREE.MeshStandardMaterial({
      color: '#342015',
      roughness: 0.42,
      metalness: 0.08,
    });
    const deskRail = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.028, 0.22),
      deskWalnutMat,
    );
    deskRail.position.set(0, 0.808, 0.46);
    deskRail.castShadow = true;
    deskRail.receiveShadow = true;
    stageGroup.add(deskRail);

    const deskBrassTrim = new THREE.Mesh(
      new THREE.BoxGeometry(0.566, 0.008, 0.226),
      antiqueBrassMat,
    );
    deskBrassTrim.position.set(0, 0.820, 0.46);
    stageGroup.add(deskBrassTrim);

    for (const sx of [-0.24, 0.24]) {
      const stanchion = new THREE.Mesh(
        new THREE.CylinderGeometry(0.011, 0.014, 0.81, 12),
        chairGunmetalMat,
      );
      stanchion.position.set(sx, 0.402, 0.46);
      stanchion.castShadow = true;
      stageGroup.add(stanchion);
    }

    turntable.add(stageGroup);

    const avatarSlot = new THREE.Group();
    turntable.add(avatarSlot);

    const handle: SceneHandle = {
      renderer,
      scene,
      camera,
      turntable,
      avatarSlot,
      pedestalAccentMat,
      pedestalHaloMat,
      seatPipingMat,
      loader: new GLTFLoader(),
      avatar: null,
      isSoftWebGL,
    };
    sceneHandleRef.current = handle;

    const onPointerDown = (e: PointerEvent): void => {
      if (activePointerIdRef.current !== null) return;
      activePointerIdRef.current = e.pointerId;
      draggingRef.current = true;
      lastPointerXRef.current = e.clientX;
      velocityYawRef.current = 0;
      lastInteractTimeRef.current = performance.now();
      canvas.style.cursor = 'grabbing';
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on synthetic pointers
      }
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (!draggingRef.current || e.pointerId !== activePointerIdRef.current) return;
      const dx = e.clientX - lastPointerXRef.current;
      lastPointerXRef.current = e.clientX;
      const deltaYaw = dx * 0.0125;
      targetYawRef.current += deltaYaw;
      velocityYawRef.current = deltaYaw;
      lastInteractTimeRef.current = performance.now();
    };

    const finishPointer = (e: PointerEvent): void => {
      if (e.pointerId !== activePointerIdRef.current) return;
      draggingRef.current = false;
      activePointerIdRef.current = null;
      lastInteractTimeRef.current = performance.now();
      canvas.style.cursor = 'grab';
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', finishPointer);
    canvas.addEventListener('pointercancel', finishPointer);

    const syncSize = (): void => {
      if (disposedRef.current) return;
      const nextW = Math.max(1, width ?? (container.clientWidth || 260));
      const nextH = Math.max(1, height ?? (container.clientHeight || 280));
      const nextAspect = nextW / nextH;
      camera.aspect = nextAspect;
      camera.position.set(0, 1.06, computeCameraDistance(nextAspect));
      camera.lookAt(LOOK_TARGET);
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(isSoftWebGL ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(nextW, nextH);
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => syncSize());
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', syncSize);
    }

    const clock = new THREE.Clock();
    let rafId = 0;
    let softTimerId: number | null = null;

    const scheduleNextFrame = (): void => {
      if (disposedRef.current) return;
      if (isSoftWebGL) {
        softTimerId = window.setTimeout(() => {
          softTimerId = null;
          if (!disposedRef.current) {
            rafId = requestAnimationFrame(animate);
          }
        }, 110);
      } else {
        rafId = requestAnimationFrame(animate);
      }
    };

    const animate = (): void => {
      if (disposedRef.current) return;

      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();
      const idleMs = performance.now() - lastInteractTimeRef.current;

      const cyclePhase = (elapsed % 6.4) / 6.4;
      let glanceEnvelope = 0;
      if (cyclePhase > 0.16 && cyclePhase < 0.72) {
        const u = (cyclePhase - 0.16) / 0.56;
        glanceEnvelope = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      }

      if (!draggingRef.current) {
        if (Math.abs(velocityYawRef.current) > 0.0002) {
          targetYawRef.current += velocityYawRef.current;
          velocityYawRef.current *= Math.pow(0.91, dt * 60);
        } else if (idleMs > 1350) {
          const orbitSpeed = 0.32 * (1 - glanceEnvelope * 0.38);
          targetYawRef.current += dt * orbitSpeed;
        }
      }

      yawRef.current += (targetYawRef.current - yawRef.current) * Math.min(1, dt * 14);
      turntable.rotation.y = yawRef.current;

      pedestalHaloMat.opacity = 0.095 + Math.sin(elapsed * 2.1) * 0.025;

      const av = handle.avatar;
      if (av) {
        const breath = Math.sin(elapsed * 1.72) + Math.sin(elapsed * 3.44 + 0.6) * 0.16;

        av.body.position.y = av.bodyBaseY + breath * 0.0038;
        av.body.rotation.x = av.bodyBaseRotX + breath * 0.0075;
        av.headMount.position.y = av.headBaseY + breath * 0.0068;

        const normYaw = normalizeAngle(yawRef.current);
        const frontFacingWeight = THREE.MathUtils.clamp((Math.cos(normYaw) + 0.15) / 0.85, 0, 1);
        const activeGlance = glanceEnvelope * frontFacingWeight;

        const idleDriftYaw = Math.sin(elapsed * 0.56) * 0.046;
        const idleDriftPitch = Math.sin(elapsed * 0.89 + 0.4) * 0.02;
        const idleDriftRoll = Math.sin(elapsed * 0.47 + 1.1) * 0.016;

        const glanceTargetYaw = THREE.MathUtils.clamp(-normYaw * 0.56, -0.36, 0.36);
        const glanceTargetPitch = -0.028 + Math.sin(elapsed * 1.3) * 0.01;
        const glanceTargetRoll = (normYaw >= 0 ? 1 : -1) * 0.042;

        const desiredYaw = THREE.MathUtils.lerp(idleDriftYaw, glanceTargetYaw, activeGlance);
        const desiredPitch = THREE.MathUtils.lerp(idleDriftPitch, glanceTargetPitch, activeGlance);
        const desiredRoll = THREE.MathUtils.lerp(idleDriftRoll, glanceTargetRoll, activeGlance);

        const headSmooth = 1 - Math.exp(-dt * 4.6);
        av.curHeadYaw += (desiredYaw - av.curHeadYaw) * headSmooth;
        av.curHeadPitch += (desiredPitch - av.curHeadPitch) * headSmooth;
        av.curHeadRoll += (desiredRoll - av.curHeadRoll) * headSmooth;

        av.headMount.rotation.x = av.headBaseRotX + av.curHeadPitch;
        av.headMount.rotation.y = av.headBaseRotY + av.curHeadYaw;
        av.headMount.rotation.z = av.headBaseRotZ + av.curHeadRoll;

        if (av.leftArm && av.leftArmBaseRot) {
          av.leftArm.rotation.x =
            av.leftArmBaseRot.x + Math.sin(elapsed * 1.72 + 0.45) * 0.016 - activeGlance * 0.012;
          av.leftArm.rotation.z =
            av.leftArmBaseRot.z + breath * 0.008 + Math.sin(elapsed * 0.82) * 0.007;
        }
        if (av.rightArm && av.rightArmBaseRot) {
          av.rightArm.rotation.x =
            av.rightArmBaseRot.x + Math.sin(elapsed * 1.72 + 1.05) * 0.016 + activeGlance * 0.011;
          av.rightArm.rotation.z =
            av.rightArmBaseRot.z - breath * 0.008 - Math.sin(elapsed * 0.76 + 0.5) * 0.007;
        }
      }

      renderer.render(scene, camera);
      scheduleNextFrame();
    };

    animate();

    return () => {
      disposedRef.current = true;
      loadSeqRef.current += 1;
      cancelAnimationFrame(rafId);
      if (softTimerId !== null) {
        window.clearTimeout(softTimerId);
      }

      if (resizeObserver) {
        resizeObserver.disconnect();
      } else {
        window.removeEventListener('resize', syncSize);
      }

      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', finishPointer);
      canvas.removeEventListener('pointercancel', finishPointer);

      disposeObject3D(scene);
      scene.clear();
      iblTex?.dispose();
      renderer.dispose();
      canvas.remove();
      sceneHandleRef.current = null;
    };
  }, [width, height]);

  useEffect(() => {
    const handle = sceneHandleRef.current;
    if (!handle || disposedRef.current) return;

    const charDef = getCharacter(charId);
    const outfitDef = getOutfit(outfitId);

    handle.pedestalAccentMat.color.set(outfitDef.accentColor);
    handle.pedestalAccentMat.emissive.set(outfitDef.accentColor);
    handle.seatPipingMat.color.set(outfitDef.accentColor);
    handle.seatPipingMat.emissive.set(outfitDef.accentColor);

    const seq = ++loadSeqRef.current;
    setIsLoading(true);
    setHasError(false);

    const outfitUrl = resolveModelUrl(outfitDef.assetKey);
    const headUrl = resolveModelUrl(charDef.assetKey);

    Promise.all([handle.loader.loadAsync(outfitUrl), handle.loader.loadAsync(headUrl)])
      .then(([outfitGltf, headGltf]) => {
        if (disposedRef.current || seq !== loadSeqRef.current || !sceneHandleRef.current) {
          disposeObject3D(outfitGltf.scene);
          disposeObject3D(headGltf.scene);
          return;
        }

        const activeHandle = sceneHandleRef.current;

        if (activeHandle.avatar) {
          activeHandle.avatarSlot.remove(activeHandle.avatar.root);
          disposeObject3D(activeHandle.avatar.root);
          activeHandle.avatar = null;
        }

        const root = new THREE.Group();

        const body = cloneGltfSceneSafe(outfitGltf.scene);
        prepareLoadedTree(body);
        applyOutfitSeriesFinish(body, outfitDef);
        optimizeTreeForSoftwareWebGL(body, activeHandle.isSoftWebGL, true);
        root.add(body);

        const bones = resolveAvatarBones(body);
        let headMount = bones.headNode;
        if (!headMount) {
          headMount = new THREE.Group();
          headMount.name = 'HeadMount';
          headMount.position.set(0, 1.14, 0.01);
          root.add(headMount);
        }

        if (!bones.hasBuiltInHead) {
          const head = cloneGltfSceneSafe(headGltf.scene);
          prepareLoadedTree(head);
          optimizeTreeForSoftwareWebGL(head, activeHandle.isSoftWebGL, true);
          headMount.add(head);
        }

        const sigProp = createSignaturePropMesh(charDef.signatureProp);
        sigProp.position.set(0.20, 0.822, 0.44);
        root.add(sigProp);

        const leftArm = bones.leftArmNode;
        const rightArm = bones.rightArmNode;

        activeHandle.avatarSlot.add(root);
        activeHandle.avatar = {
          root,
          body,
          bodyBaseY: body.position.y,
          bodyBaseRotX: body.rotation.x,
          headMount,
          headBaseY: headMount.position.y,
          headBaseRotX: headMount.rotation.x,
          headBaseRotY: headMount.rotation.y,
          headBaseRotZ: headMount.rotation.z,
          curHeadPitch: 0,
          curHeadYaw: 0,
          curHeadRoll: 0,
          leftArm,
          leftArmBaseRot: leftArm ? leftArm.rotation.clone() : null,
          rightArm,
          rightArmBaseRot: rightArm ? rightArm.rotation.clone() : null,
        };

        setIsLoading(false);
      })
      .catch(() => {
        if (disposedRef.current || seq !== loadSeqRef.current) return;
        setHasError(true);
        setIsLoading(false);
      });
  }, [charId, outfitId]);

  const combinedClassName = ['avatar-preview-3d', className].filter(Boolean).join(' ');

  return (
    <div
      ref={containerRef}
      className={combinedClassName}
      style={{
        position: 'relative',
        width: width !== undefined ? `${width}px` : '100%',
        height: height !== undefined ? `${height}px` : '260px',
        borderRadius: 14,
        overflow: 'hidden',
        userSelect: 'none',
        background:
          'radial-gradient(ellipse at 34% 24%, rgba(255, 198, 130, 0.16) 0%, rgba(22, 34, 54, 0.88) 50%, rgba(11, 17, 29, 0.98) 100%)',
        border: '1px solid rgba(212, 163, 89, 0.30)',
        boxShadow:
          'inset 0 0 34px rgba(6, 10, 18, 0.62), inset -16px 0 28px rgba(74, 168, 235, 0.08), inset 14px 0 26px rgba(245, 158, 11, 0.06)',
      }}
    >
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          background:
            'radial-gradient(circle at 50% 44%, transparent 58%, rgba(8, 13, 23, 0.44) 100%)',
        }}
      />

      {isLoading && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            background: 'rgba(10, 15, 25, 0.42)',
            color: '#e2c799',
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: 0.9,
          }}
        >
          3D LOADING...
        </div>
      )}

      {hasError && !isLoading && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
            color: '#fca5a5',
            fontSize: 12,
            fontWeight: 600,
          }}
        >
          3D Asset Unavailable
        </div>
      )}

      <div
        style={{
          position: 'absolute',
          right: 9,
          bottom: 7,
          padding: '2px 8px',
          borderRadius: 999,
          background: 'rgba(11, 16, 26, 0.76)',
          border: '1px solid rgba(212, 163, 89, 0.36)',
          color: '#e2d1b3',
          fontSize: 10,
          fontWeight: 700,
          letterSpacing: 0.6,
          pointerEvents: 'none',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.45)',
        }}
      >
        ⇄ 360°
      </div>
    </div>
  );
}

export default AvatarPreview3D;
