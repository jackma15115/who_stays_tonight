import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// ============================================================================
// 0. Hardware vs Software WebGL Rasterizer Detection (Adaptive Quality Tier)
// ============================================================================

let cachedSoftwareWebGL = false;

export function isSoftwareWebGLRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    if (!gl) return false;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const unmasked = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const base = String(gl.getParameter(gl.RENDERER) || '');
    const combined = `${unmasked} ${base}`;
    const isSoft = /swiftshader|llvmpipe|software|softpipe|d3d11 warp/i.test(combined);
    if (isSoft) {
      cachedSoftwareWebGL = true;
    }
    return isSoft;
  } catch {
    return false;
  }
}

/**
 * Optimizes texture filtering on CPU software rasterizers while preserving
 * normal maps on hero assets (tabletop walnut/leather & character skin/fabric)
 * unless `preserveNormalMaps` is explicitly set to false for distant repeated props.
 */
export function optimizeTreeForSoftwareWebGL(
  root: THREE.Object3D,
  isSoft: boolean,
  preserveNormalMaps = false,
): void {
  if (!isSoft) return;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const stripNormals = !preserveNormalMaps || Boolean(obj.userData?.stripNormalOnSoft);
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std) continue;
      if (stripNormals && std.normalMap) {
        std.normalMap = null;
        std.needsUpdate = true;
      }
      for (const tex of [
        std.map,
        std.aoMap,
        std.roughnessMap,
        std.metalnessMap,
        std.emissiveMap,
        std.normalMap,
      ]) {
        if (tex) {
          tex.generateMipmaps = false;
          tex.minFilter = THREE.LinearFilter;
        }
      }
    }
  });
}

// ============================================================================
// 1. 2:47 AM Dark Office HDR PMREM Image-Based Lighting (IBL)
//    Pillar B ("No black shadows, ever"): Midnight-slate sky bounce + 2700K amber
// ============================================================================

type SceneWithEnvIntensity = THREE.Scene & {
  environmentIntensity?: number;
};

function disposeTempScene(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && !geos.has(mesh.geometry)) {
      geos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of matList) {
      if (m && !mats.has(m)) {
        mats.add(m);
        m.dispose();
      }
    }
  });
}

/**
 * Generates and applies an authentic 2:47 AM Dark Office HDR PMREM environment map.
 * Balances cool midnight-slate ambient sky bounce (#182438..#2a4468) against the warm
 * 2700K tungsten pendant pool (#ffb86c) and satin walnut upward bounce so shadowed
 * faces, brass stands, calfskin leather, and eyeballs never crush to black.
 */
export function applyNoirOfficeIBL(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  environmentIntensity = 0.52,
): THREE.Texture {
  const isSoft = isSoftwareWebGLRenderer(renderer);
  if (isSoft) {
    renderer.setPixelRatio(1);
    return new THREE.Texture();
  }

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();

  const studioEnv = new RoomEnvironment();

  studioEnv.traverse((obj) => {
    if ((obj as THREE.PointLight).isPointLight) {
      const pt = obj as THREE.PointLight;
      pt.color.set('#ffc98c');
      pt.intensity = 245;
      return;
    }

    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;

    if ((mesh.material as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
      const std = mesh.material as THREE.MeshStandardMaterial;
      if (std.side === THREE.BackSide) {
        std.color.set('#182438');
        std.roughness = 0.88;
      } else {
        std.color.set('#20304a');
        std.roughness = 0.68;
        std.metalness = 0.18;
      }
    } else if ((mesh.material as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
      const basic = mesh.material as THREE.MeshBasicMaterial;
      const p = mesh.position;
      if (p.y >= 19.0) {
        basic.color.set('#ffd296').multiplyScalar(68);
      } else if (p.z > 10.0) {
        basic.color.set('#ffe9c8').multiplyScalar(26);
      } else if (p.x < -10.0 && p.z >= 0.0) {
        basic.color.set('#4a86b8').multiplyScalar(26);
      } else if (p.x < -10.0) {
        basic.color.set('#5a92c4').multiplyScalar(22);
      } else if (p.z < -10.0) {
        basic.color.set('#355e94').multiplyScalar(22);
      } else {
        basic.color.set('#f5b056').multiplyScalar(18);
      }
    }
  });

  const slateWindowBounce = new THREE.Mesh(
    new THREE.BoxGeometry(9.5, 4.2, 0.2),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#3b6496').multiplyScalar(12),
    }),
  );
  slateWindowBounce.position.set(0, 6.5, -13.5);
  studioEnv.add(slateWindowBounce);

  const walnutBounce = new THREE.Mesh(
    new THREE.BoxGeometry(9.0, 0.2, 9.0),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#6b4226').multiplyScalar(4.4),
    }),
  );
  walnutBounce.position.set(0, -0.85, 0);
  studioEnv.add(walnutBounce);

  const envRT = pmremGenerator.fromScene(studioEnv, 0.035);
  const envTex = envRT.texture;

  disposeTempScene(studioEnv);
  if (typeof (studioEnv as RoomEnvironment & { dispose?: () => void }).dispose === 'function') {
    studioEnv.dispose();
  }
  pmremGenerator.dispose();

  scene.environment = envTex;
  const typedScene = scene as SceneWithEnvIntensity;
  typedScene.environmentIntensity = environmentIntensity;

  const origDispose = envTex.dispose.bind(envTex);
  let disposed = false;
  envTex.dispose = () => {
    if (disposed) return;
    disposed = true;
    origDispose();
    envRT.dispose();
  };

  return envTex;
}

// ============================================================================
// 2. Custom GLSL Volumetric Lamp Cone + Drifting Midnight Dust Motes
//    Strict view-angle Fresnel^2.8 + radial/vertical feathering (NO hard cone edge!)
// ============================================================================

export interface VolumetricLampConeOptions {
  topRadius?: number;
  bottomRadius?: number;
  height?: number;
  radialSegments?: number;
  heightSegments?: number;
  initialColor?: THREE.ColorRepresentation;
  baseOpacity?: number;
}

export interface VolumetricLampConeHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  update: (timeSec: number, color?: THREE.Color, opacityScale?: number) => void;
  dispose: () => void;
}

const VOLUMETRIC_CONE_VERTEX_GLSL = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPosition.xyz;
    vec4 mvPosition = viewMatrix * worldPosition;
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const VOLUMETRIC_CONE_FRAGMENT_GLSL = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacityScale;
  uniform float uBaseOpacity;
  uniform float uHighQuality;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  float hash31(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  vec3 hash33(vec3 p) {
    p = vec3(
      dot(p, vec3(127.1, 311.7, 74.7)),
      dot(p, vec3(269.5, 183.3, 246.1)),
      dot(p, vec3(113.5, 271.9, 124.6))
    );
    return fract(sin(p) * 43758.5453123);
  }

  float noise3D(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);

    float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, f.x);
    float nx10 = mix(n010, n110, f.x);
    float nx01 = mix(n001, n101, f.x);
    float nx11 = mix(n011, n111, f.x);

    float nxy0 = mix(nx00, nx10, f.y);
    float nxy1 = mix(nx01, nx11, f.y);

    return mix(nxy0, nxy1, f.z);
  }

  float fbm3D(vec3 p) {
    float sum = 0.0;
    float amp = 0.52;
    mat3 rot = mat3(
       0.80,  0.60,  0.00,
      -0.60,  0.80,  0.00,
       0.00,  0.00,  1.00
    );
    for (int i = 0; i < 3; i++) {
      sum += amp * noise3D(p);
      p = rot * p * 2.04 + vec3(1.7, 9.2, 4.3);
      amp *= 0.5;
    }
    return sum;
  }

  float dustMotesLayer(vec3 worldPos, float scale, float t, float seedOffset) {
    vec3 drift = vec3(
      sin(t * 0.19 + seedOffset) * 0.24 + t * 0.035,
      t * 0.055 + cos(t * 0.14) * 0.08,
      cos(t * 0.17 - seedOffset) * 0.22 - t * 0.025
    );
    vec3 p = (worldPos + drift) * scale;
    vec3 cell = floor(p);
    vec3 local = fract(p);

    float sparkle = 0.0;
    for (int dz = -1; dz <= 0; dz++) {
      for (int dy = -1; dy <= 0; dy++) {
        for (int dx = -1; dx <= 0; dx++) {
          vec3 c = cell + vec3(float(dx), float(dy), float(dz));
          vec3 rnd = hash33(c + seedOffset);
          if (rnd.z > 0.72) {
            vec3 wobble = 0.16 * sin(t * (0.65 + rnd.x * 0.8) + rnd * 6.28318);
            vec3 moteCenter = vec3(float(dx), float(dy), float(dz)) + 0.2 + 0.6 * rnd + wobble;
            float dist = length(local - moteCenter);
            float radius = 0.038 + 0.028 * rnd.y;
            float twinkle = 0.55 + 0.45 * sin(t * (1.6 + rnd.z * 2.1) + rnd.x * 12.0);
            sparkle += smoothstep(radius, radius * 0.12, dist) * twinkle;
          }
        }
      }
    }
    return clamp(sparkle, 0.0, 1.2);
  }

  void main() {
    vec3 nView = normalize(vNormalView);
    vec3 vDir = normalize(vViewDir);

    // Mandatory view-normal Fresnel falloff so silhouette edges dissolve to 0.0 (zero hard triangle!)
    float viewFresnel = pow(max(0.0, abs(dot(nView, vDir))), 2.8);

    // Smooth radial + vertical attenuation from lamp bulb aperture down toward tabletop
    float distFromLamp = clamp(1.0 - vUv.y, 0.0, 1.0);
    float radialAxisDist = length(vWorldPos.xz);
    float coneMaxRadius = mix(0.28, 1.48, distFromLamp);
    float radialCore = 1.0 - smoothstep(0.0, coneMaxRadius, radialAxisDist * 0.92);

    float expAtten = exp(-2.45 * distFromLamp);
    float topApertureFade = smoothstep(1.0, 0.80, vUv.y);
    float bottomTableFade = smoothstep(0.0, 0.38, vUv.y);
    float envelope = viewFresnel * expAtten * topApertureFade * bottomTableFade * mix(0.65, 1.0, radialCore);

    vec3 warmCore = mix(uColor, uColor * vec3(1.14, 1.02, 0.86) + vec3(0.08, 0.04, 0.01), vUv.y * 0.7);

    if (uHighQuality < 0.5) {
      float fastWisp = 0.90 + 0.12 * sin(vWorldPos.x * 2.8 + uTime * 0.45) * cos(vWorldPos.y * 2.2 - uTime * 0.3);
      float fastAlpha = clamp(uBaseOpacity * uOpacityScale * envelope * fastWisp, 0.0, 0.08);
      gl_FragColor = vec4(warmCore, fastAlpha);
      return;
    }

    vec3 fbmCoord = vWorldPos * vec3(1.75, 1.2, 1.75) + vec3(uTime * 0.04, -uTime * 0.065, uTime * 0.03);
    float hazeFbm = fbm3D(fbmCoord);
    float smokyMod = mix(0.78, 1.22, smoothstep(0.24, 0.78, hazeFbm));

    float motesNear = dustMotesLayer(vWorldPos, 4.6, uTime, 0.0);
    float motesMicro = dustMotesLayer(vWorldPos, 8.6, uTime * 0.85, 17.3) * 0.5;
    float motes = (motesNear + motesMicro) * smoothstep(0.14, 0.86, vUv.y) * viewFresnel;

    vec3 dustTint = warmCore * 1.55 + vec3(0.18, 0.13, 0.07);

    float beamAlpha = uBaseOpacity * uOpacityScale * envelope * smokyMod;
    float dustAlpha = motes * 0.075 * uOpacityScale * bottomTableFade;
    float finalAlpha = clamp(beamAlpha + dustAlpha, 0.0, 0.18);

    vec3 finalRgb = warmCore * beamAlpha + dustTint * dustAlpha;
    gl_FragColor = vec4(finalRgb / max(finalAlpha, 1e-5), finalAlpha);
  }
`;

export function createVolumetricLampConeMesh(
  options: VolumetricLampConeOptions = {},
): VolumetricLampConeHandle {
  const {
    topRadius = 0.28,
    bottomRadius = 1.48,
    height = 1.75,
    radialSegments = cachedSoftwareWebGL ? 28 : 56,
    heightSegments = cachedSoftwareWebGL ? 8 : 20,
    initialColor = '#ffb86c',
    baseOpacity = cachedSoftwareWebGL ? 0.007 : 0.016,
  } = options;

  const geometry = new THREE.CylinderGeometry(
    topRadius,
    bottomRadius,
    height,
    radialSegments,
    heightSegments,
    true,
  );

  const colorUniform = new THREE.Color(initialColor);

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: colorUniform },
      uOpacityScale: { value: 1.0 },
      uBaseOpacity: { value: baseOpacity },
      uHighQuality: { value: cachedSoftwareWebGL ? 0.0 : 1.0 },
    },
    vertexShader: VOLUMETRIC_CONE_VERTEX_GLSL,
    fragmentShader: VOLUMETRIC_CONE_FRAGMENT_GLSL,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = -2.28;
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;

  return {
    mesh,
    material,
    update(timeSec: number, color?: THREE.Color, opacityScale = 1.0): void {
      material.uniforms.uTime.value = timeSec;
      if (color) {
        (material.uniforms.uColor.value as THREE.Color).copy(color);
      }
      material.uniforms.uOpacityScale.value = opacityScale;
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
    },
  };
}

// ============================================================================
// 3. Custom GLSL Rainy Midnight CBD Window Glass Shader
//    Desaturated cool cyan-slate & warm amber nocturnal bokeh (no Atari rainbow)
// ============================================================================

export interface RainyWindowShaderOptions {
  aspect?: number;
  opacity?: number;
}

export interface RainyWindowShaderHandle {
  material: THREE.ShaderMaterial;
  update: (timeSec: number, dangerPulse?: number) => void;
  dispose: () => void;
}

const RAINY_WINDOW_VERTEX_GLSL = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalView = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const RAINY_WINDOW_FRAGMENT_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uAspect;
  uniform float uOpacity;
  uniform float uDangerPulse;

  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vViewDir;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec3 hash23(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yzz) * p3.zyx);
  }

  vec3 cbdBokehField(vec2 uvAspect, float t, float danger) {
    vec3 col = vec3(0.0);

    for (int layer = 0; layer < 2; layer++) {
      float fl = float(layer);
      float gridScale = mix(3.0, 5.2, fl);
      vec2 gv = uvAspect * gridScale + vec2(fl * 7.13, fl * 2.91);
      vec2 baseCell = floor(gv);
      vec2 f = fract(gv);

      for (int oy = -1; oy <= 1; oy++) {
        for (int ox = -1; ox <= 1; ox++) {
          vec2 cellOff = vec2(float(ox), float(oy));
          vec2 id = baseCell + cellOff;
          vec3 rnd = hash23(id + fl * 19.7);

          float bandMask = smoothstep(0.96, 0.44, vUv.y) * smoothstep(0.02, 0.24, vUv.y);
          if (rnd.z > 0.40 && bandMask > 0.01) {
            vec2 center = cellOff + 0.20 + 0.60 * rnd.xy;
            center.x += 0.04 * sin(t * (0.18 + rnd.x * 0.25) + rnd.z * 6.283);
            float d = length(f - center);
            float rad = mix(0.28, 0.52, rnd.x);

            float disc = smoothstep(rad, rad * 0.18, d);
            float rim = smoothstep(rad * 0.52, rad * 0.90, d) * smoothstep(rad, rad * 0.84, d);
            float shape = disc * 0.68 + rim * 0.34;

            // Desaturated moody nocturnal cyan-slate & warm tungsten-amber bokeh
            vec3 coolSlateCyan = vec3(0.28, 0.52, 0.72);
            vec3 paleIceSlate = vec3(0.42, 0.60, 0.76);
            vec3 warmAmber = vec3(0.86, 0.58, 0.28);
            vec3 distantBeacon = vec3(0.76, 0.26, 0.30);

            vec3 bokehHue = rnd.y < 0.42
              ? coolSlateCyan
              : (rnd.y < 0.64 ? paleIceSlate : (rnd.y < 0.93 ? warmAmber : distantBeacon));

            float pulse = 0.84 + 0.16 * sin(t * (0.8 + rnd.z * 1.6) + rnd.x * 9.0);
            if (rnd.y >= 0.93) {
              pulse *= (0.72 + 0.42 * sin(t * 2.4 + rnd.x * 6.28) + danger * 0.55);
            }

            col += bokehHue * shape * pulse * bandMask * mix(0.20, 0.12, fl);
          }
        }
      }
    }
    return col;
  }

  vec4 rainLayer(vec2 uvAspect, float t, float scale, float speed, float seed) {
    vec2 cellAspect = vec2(2.6, 1.0);
    vec2 st = uvAspect * scale * cellAspect;
    st.x += seed * 3.71;

    vec2 id = floor(st);
    float colRand = hash21(vec2(id.x, seed));
    st.y += t * speed * (0.72 + 0.55 * colRand) + colRand * 6.283;

    id = floor(st);
    vec2 f = fract(st) - 0.5;
    vec3 n = hash23(id + seed * 11.3);

    if (n.z < 0.36) {
      return vec4(0.0);
    }

    float localPhase = t * (0.85 + n.y * 0.7) + n.x * 6.28318;
    float yOsc = -0.34 * cos(fract(localPhase) * 3.14159);
    float wiggle = sin(vUv.y * 18.0 + n.x * 12.0) * 0.15 * (0.5 - abs(f.y));
    float dropX = (n.x - 0.5) * 0.52 + wiggle;

    vec2 dropPos = vec2(dropX, yOsc);
    vec2 delta = (f - dropPos) / cellAspect;
    float dDrop = length(delta);

    float dropRadius = 0.064 + 0.026 * n.y;
    float dropMask = smoothstep(dropRadius, dropRadius * 0.22, dDrop);

    float above = smoothstep(-0.02, 0.06, f.y - dropPos.y) * smoothstep(0.48, 0.04, f.y - dropPos.y);
    float trailWidth = smoothstep(dropRadius * 0.72, 0.0, abs(delta.x));
    float beadWave = sqrt(max(0.0, sin((f.y - dropPos.y) * 26.0)));
    float trailDrops = above * trailWidth * beadWave * 0.68;

    float wipedTrack = above * smoothstep(dropRadius * 1.15, dropRadius * 0.15, abs(delta.x));

    vec2 normal2D = normalize(delta + vec2(1e-5)) * (dropMask * 0.92 + trailDrops * 0.40);
    float spec = pow(dropMask, 2.2) * 0.85 + pow(trailDrops, 2.0) * 0.40;

    return vec4(normal2D, spec, clamp(dropMask + wipedTrack, 0.0, 1.0));
  }

  float microCondensation(vec2 uvAspect) {
    vec2 gv = uvAspect * 36.0;
    vec2 id = floor(gv);
    vec2 f = fract(gv) - 0.5;
    vec3 rnd = hash23(id + 41.9);
    vec2 p = (rnd.xy - 0.5) * 0.56;
    float r = 0.10 + 0.13 * rnd.z;
    return smoothstep(r, r * 0.25, length(f - p)) * step(0.34, rnd.z);
  }

  void main() {
    vec2 uvAspect = vec2(vUv.x * uAspect, vUv.y);

    vec4 rainA = rainLayer(uvAspect, uTime, 3.2, 0.58, 1.3);
    vec4 rainB = rainLayer(uvAspect, uTime, 5.4, 0.40, 8.7);

    vec2 refractOffset = (rainA.xy * 0.05 + rainB.xy * 0.032);
    float dropHighlight = rainA.z + rainB.z * 0.75;
    float wipedCondensation = clamp(rainA.w + rainB.w * 0.8, 0.0, 1.0);

    vec2 edgeDist = abs(vUv - 0.5) * 2.0;
    float cornerMist = smoothstep(0.22, 1.08, max(edgeDist.x * 0.85, edgeDist.y));
    float microDrops = microCondensation(uvAspect) * (1.0 - wipedCondensation * 0.85);
    float fogAmount = (0.16 + 0.26 * cornerMist + 0.11 * microDrops) * (1.0 - wipedCondensation * 0.68);

    vec3 bokeh = cbdBokehField(uvAspect + refractOffset * 1.6, uTime, uDangerPulse);

    vec3 glassTint = mix(vec3(0.08, 0.13, 0.22), vec3(0.16, 0.25, 0.38), fogAmount);
    vec3 dangerWash = vec3(0.28, 0.04, 0.07) * uDangerPulse * 0.22;
    vec3 dropSpecCol = mix(vec3(0.58, 0.78, 0.96), vec3(0.98, 0.84, 0.66), 0.35) * dropHighlight;

    float fresnel = pow(1.0 - abs(dot(normalize(vNormalView), normalize(vViewDir))), 2.4);
    vec3 rgb = glassTint + bokeh + dropSpecCol * 0.52 + dangerWash + vec3(0.09, 0.15, 0.24) * fresnel;

    float bokehLum = dot(bokeh, vec3(0.333));
    float alpha = clamp(
      uOpacity * (0.38 + fogAmount * 0.72 + dropHighlight * 0.48 + bokehLum * 0.82 + fresnel * 0.22),
      0.16,
      0.88
    );

    gl_FragColor = vec4(rgb, alpha);
  }
`;

export function createRainyWindowShaderMaterial(
  options: RainyWindowShaderOptions = {},
): RainyWindowShaderHandle {
  const { aspect = 3.2 / 1.85, opacity = 0.72 } = options;

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uAspect: { value: aspect },
      uOpacity: { value: opacity },
      uDangerPulse: { value: 0 },
    },
    vertexShader: RAINY_WINDOW_VERTEX_GLSL,
    fragmentShader: RAINY_WINDOW_FRAGMENT_GLSL,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  return {
    material,
    update(timeSec: number, dangerPulse = 0): void {
      material.uniforms.uTime.value = timeSec;
      material.uniforms.uDangerPulse.value = THREE.MathUtils.clamp(dangerPulse, 0, 1.5);
    },
    dispose(): void {
      material.dispose();
    },
  };
}

// ============================================================================
// 4. Noir Post-Processing Pipeline (Bloom + Teal/Amber Noir Grade + Vignette)
// ============================================================================

export interface NoirPostPipelineOptions {
  bloomThreshold?: number;
  bloomStrength?: number;
  bloomRadius?: number;
  vignetteStrength?: number;
  grainStrength?: number;
}

const NOIR_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uDangerPulse: { value: 0 },
    uVignetteStrength: { value: 0.26 },
    uGrainStrength: { value: 0.012 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDangerPulse;
    uniform float uVignetteStrength;
    uniform float uGrainStrength;

    varying vec2 vUv;

    float filmHash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float radialDist = length(centered);

      float caAmount = (0.00042 + uDangerPulse * 0.0048) * smoothstep(0.10, 0.80, radialDist);
      vec2 caDir = centered * caAmount;

      vec4 centerSample = texture2D(tDiffuse, vUv);
      float rChan = texture2D(tDiffuse, clamp(vUv + caDir, 0.0005, 0.9995)).r;
      float gChan = centerSample.g;
      float bChan = texture2D(tDiffuse, clamp(vUv - caDir, 0.0005, 0.9995)).b;
      vec3 col = vec3(rChan, gChan, bChan);

      float lum = max(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0);

      // Pillar B ("No black shadows, ever"): lift deepest shadows gently into cool midnight-slate
      float shadowMask = 1.0 - smoothstep(0.0, 0.26, lum);
      float highlightMask = smoothstep(0.22, 0.95, lum);
      col += vec3(0.007, 0.014, 0.026) * shadowMask;
      col *= mix(vec3(1.0), vec3(1.032, 1.008, 0.972), highlightMask * 0.55);

      col = max(col, vec3(0.010, 0.016, 0.028));

      float perimeter = smoothstep(0.24, 0.84, radialDist);
      col += vec3(0.18, 0.012, 0.024) * (uDangerPulse * perimeter * 0.52);

      float vig = smoothstep(0.95, 0.28, length(centered * vec2(1.06, 1.14)));
      col *= mix(1.0 - uVignetteStrength - uDangerPulse * 0.10, 1.0, vig);
      col = max(col, vec3(0.008, 0.013, 0.024));

      float grainSeed = fract(uTime * 19.37);
      float grain = (filmHash(vUv * vec2(1280.0, 720.0) + grainSeed * 173.1) - 0.5) * 2.0;
      float grainWeight = uGrainStrength * (1.0 - smoothstep(0.35, 1.1, lum) * 0.65);
      col = max(col + grain * grainWeight, vec3(0.0));

      gl_FragColor = vec4(col, centerSample.a);
    }
  `,
};

export class NoirPostPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;

  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private noirGradePass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;
  private fallbackOnly = false;
  private disposed = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    options: NoirPostPipelineOptions = {},
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const {
      bloomThreshold = 0.86,
      bloomStrength = 0.28,
      bloomRadius = 0.52,
      vignetteStrength = 0.26,
      grainStrength = 0.012,
    } = options;

    try {
      const gl = renderer.getContext();
      if (!gl || gl.isContextLost() || isSoftwareWebGLRenderer(renderer)) {
        this.fallbackOnly = true;
        return;
      }

      const size = renderer.getSize(new THREE.Vector2());
      const pixelRatio = renderer.getPixelRatio();
      const width = Math.max(1, Math.floor(size.x));
      const height = Math.max(1, Math.floor(size.y));
      const rtWidth = Math.max(1, Math.floor(width * pixelRatio));
      const rtHeight = Math.max(1, Math.floor(height * pixelRatio));

      const isWebGL2 = renderer.capabilities.isWebGL2;
      const maxSamples = renderer.capabilities.maxSamples ?? 0;
      const samples = isWebGL2 && maxSamples >= 2 ? Math.min(4, maxSamples) : 0;

      const renderTarget = new THREE.WebGLRenderTarget(rtWidth, rtHeight, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        samples,
      });

      const composer = new EffectComposer(renderer, renderTarget);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);

      const renderPass = new RenderPass(scene, camera);
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        bloomStrength,
        bloomRadius,
        bloomThreshold,
      );

      const noirGradePass = new ShaderPass(NOIR_GRADE_SHADER);
      noirGradePass.uniforms.uVignetteStrength.value = vignetteStrength;
      noirGradePass.uniforms.uGrainStrength.value = grainStrength;

      const outputPass = new OutputPass();

      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(noirGradePass);
      composer.addPass(outputPass);

      this.composer = composer;
      this.renderPass = renderPass;
      this.bloomPass = bloomPass;
      this.noirGradePass = noirGradePass;
      this.outputPass = outputPass;
    } catch {
      this.teardownComposer();
      this.fallbackOnly = true;
    }
  }

  public isFallbackActive(): boolean {
    return this.fallbackOnly || this.composer === null;
  }

  public setBloomParams(params: {
    threshold?: number;
    strength?: number;
    radius?: number;
  }): void {
    if (!this.bloomPass) return;
    if (typeof params.threshold === 'number') {
      this.bloomPass.threshold = params.threshold;
    }
    if (typeof params.strength === 'number') {
      this.bloomPass.strength = params.strength;
    }
    if (typeof params.radius === 'number') {
      this.bloomPass.radius = params.radius;
    }
  }

  public setSize(width: number, height: number): void {
    if (this.disposed || this.fallbackOnly || !this.composer) return;
    const safeW = Math.max(1, Math.floor(width));
    const safeH = Math.max(1, Math.floor(height));
    try {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(safeW, safeH);
      this.bloomPass?.setSize(safeW, safeH);
    } catch {
      this.teardownComposer();
      this.fallbackOnly = true;
    }
  }

  public render(timeSec: number, dangerPulse = 0): void {
    if (this.disposed) return;

    if (this.fallbackOnly || !this.composer) {
      this.renderer.render(this.scene, this.camera);
      return;
    }

    try {
      const gl = this.renderer.getContext();
      if (!gl || gl.isContextLost()) {
        this.renderer.render(this.scene, this.camera);
        return;
      }

      if (this.noirGradePass) {
        this.noirGradePass.uniforms.uTime.value = timeSec;
        this.noirGradePass.uniforms.uDangerPulse.value = THREE.MathUtils.clamp(
          dangerPulse,
          0,
          1.5,
        );
      }

      this.composer.render();
    } catch {
      this.teardownComposer();
      this.fallbackOnly = true;
      this.renderer.render(this.scene, this.camera);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.teardownComposer();
  }

  private teardownComposer(): void {
    try {
      this.renderPass?.dispose?.();
    } catch {
      // Ignore cleanup errors on lost contexts
    }
    try {
      this.bloomPass?.dispose();
    } catch {
      // Ignore cleanup errors on lost contexts
    }
    try {
      if (this.noirGradePass) {
        if (typeof (this.noirGradePass as ShaderPass & { dispose?: () => void }).dispose === 'function') {
          (this.noirGradePass as ShaderPass & { dispose: () => void }).dispose();
        } else {
          this.noirGradePass.material.dispose();
        }
      }
    } catch {
      // Ignore cleanup errors on lost contexts
    }
    try {
      this.outputPass?.dispose();
    } catch {
      // Ignore cleanup errors on lost contexts
    }
    try {
      if (this.composer) {
        if (typeof (this.composer as EffectComposer & { dispose?: () => void }).dispose === 'function') {
          (this.composer as EffectComposer & { dispose: () => void }).dispose();
        } else {
          this.composer.renderTarget1.dispose();
          this.composer.renderTarget2.dispose();
        }
      }
    } catch {
      // Ignore cleanup errors on lost contexts
    }

    this.renderPass = null;
    this.bloomPass = null;
    this.noirGradePass = null;
    this.outputPass = null;
    this.composer = null;
  }
}

export function createNoirPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  options?: NoirPostPipelineOptions,
): NoirPostPipeline {
  return new NoirPostPipeline(renderer, scene, camera, options);
}
