import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadGltf } from './assets.ts';
import { hairMakesWay } from './hairPush.ts';
import { thinHairShadow } from './hairShadow.ts';
import { longNeck, neckUniforms } from './neck.ts';

export interface CharacterPart {
  slot: string;
  asset: string;
  file: string;
  /** base64 bitset over base-mesh vertex ids covered by this garment */
  hide?: string;
}

/** A part of an outfit: a file of its own, or (`base`) the character's own part of that slot, kept on. */
export interface OutfitPart {
  slot: string;
  asset: string;
  file?: string;
  base?: boolean;
  /** hidden skin under this part in this outfit (a kept part without it hides what it hides on the character) */
  hide?: string;
  bytes?: number;
}

/**
 * An outfit (`<character>/outfits/<name>/outfit.json`, written by the web build): other clothes, hair, paint and
 * resting face on the character's own body and skeleton. Only what it changes is in its folder.
 */
export interface OutfitManifest {
  id: string;
  character: string;
  /** how the wearer sits; null leaves it to what is worn */
  legs: 'apart' | 'together' | 'crossed' | null;
  parts: OutfitPart[];
  tints?: Record<string, string>;
  restFace?: Record<string, number>;
  /** the head's texture painted for this outfit (make-up, the scalp of its hair) */
  face?: string;
  /** the eyes' texture, when their colour changes */
  eyes?: string;
  /** one byte per base vertex: how open the skin is under these clothes */
  occlusion?: string;
  /** where the outfit moves the skin: ids, offsets and normals (see Character.dressSkin) */
  shape?: string;
  lash?: number;
  hairFinish?: string;
  bytes: number;
}

export interface CharacterManifest {
  id: string;
  height: number;
  baseVertexCount: number;
  faceKeys: string[];
  body: { file: string };
  /** colour multipliers per slot, e.g. { hair: '#2a2522' } */
  tints?: Record<string, string>;
  /** the character's own resting expression (ARKit key to weight), under whatever is acted on top */
  restFace?: Record<string, number>;
  /** 1: the head is painted by face_paint.mjs (its skin takes a less red light of its own in the shade) */
  painted?: number;
  /**
   * Other ways the same face is made up (an outfit's glamour or its war paint): a face texture
   * and a resting expression each. The face's shape, eyes and skin tone are the character's.
   */
  looks?: Record<string, { face: string; restFace?: Record<string, number>; lash?: number }>;
  /** how much of the lashes the default look shows (1 when absent): a made-up look may show more */
  lash?: number;
  /** 'fringe': the lashes are part of the head's mesh and face texture (cut out by alpha); there is no lash mesh */
  lashes?: string;
  /** the eyeball's radius in metres, and where the upper lid's edge lies over its middle, open and shut, in radii */
  eyes?: { radius: number; lid: [number, number] };
  /** 'glossy': a tighter, stronger highlight on the hair */
  hairFinish?: string;
  /** the outfits built beside this character: what `wear` can put on */
  outfits?: Record<string, { file: string; bytes: number }>;
  parts: CharacterPart[];
}

/** How a surface takes light: written into each material by the web build (`userData.surface`). */
interface Surface {
  class: 'cloth' | 'leather' | 'satin' | 'velvet' | 'metal' | 'fur' | 'sheer' | 'sequin';
  roughness?: number;
  env?: number;
  /** a light of its own in its own colours, 0..1: pearls and cut stones keep the lamp in them, also in the shade of a chin */
  lit?: number;
  /** sheer: how much of the tint shows facing the viewer (0..1), the tint, and the wearer's skin colour */
  base?: number;
  tint?: string;
  skin?: string;
}

/**
 * One number set and one cheap highlight per class of cloth; no textures.
 *   lobe [power, strength]: a broad second highlight, stretched over the folds (satin)
 *   rim [power, strength]: light caught at grazing angles, none facing the viewer (velvet, wider for fur)
 *   tone: how far that second highlight goes from the cloth's own colour to white (a silk's highlight is its own colour; a white one reads as plastic)
 *   grain: the surface is broken up, so a highlight comes apart over it as it does on worn leather, or runs along folds as
 *     it does on silk, instead of lying there as one wet patch
 *   sequin [cell, tilt]: small flat mirrors sewn on, `cell` texels of the 1024 picture apart, each leaning its own way by up to `tilt`
 * Metal needs nothing extra: it mirrors the room.
 */
interface Grain {
  /** creases or folds: how far apart and how deep, in millimetres; `lines` makes them narrow creases */
  size: number;
  depth: number;
  lines: boolean;
  /** folds that hang: how much slower they change down the body than across it (1 when left out) */
  hang?: number;
  /** pores, in millimetres */
  pore?: number;
  poreDepth?: number;
  /** the roughness where the grain is too fine to be seen */
  far: number;
}

interface SurfaceStyle {
  roughness: number;
  metalness: number;
  env: number;
  lobe?: [number, number];
  tone?: number;
  rim?: [number, number];
  grain?: Grain;
  sequin?: [number, number];
}

const SURFACES: Record<Surface['class'], SurfaceStyle> = {
  cloth: { roughness: 0.86, metalness: 0, env: 0.4 },
  leather: { roughness: 0.4, metalness: 0, env: 0.3, grain: { size: 10, depth: 0.4, lines: true, pore: 4.3, poreDepth: 0.17, far: 0.54 } },
  satin: { roughness: 0.62, metalness: 0, env: 0.2, lobe: [8, 0.2], tone: 0.06, grain: { size: 48, depth: 1.5, lines: false, hang: 0.28, far: 0.62 } },
  velvet: { roughness: 0.9, metalness: 0, env: 0.2, rim: [2.5, 0.55] },
  metal: { roughness: 0.25, metalness: 1, env: 1 },
  fur: { roughness: 1, metalness: 0, env: 0.15, rim: [1.5, 0.7] },
  sheer: { roughness: 0.5, metalness: 0, env: 0.3 },
  sequin: { roughness: 0.24, metalness: 0.55, env: 0.9, sequin: [5, 0.36] },
};

/** No cloth is lighter than about sRGB #f0f0f0 (linear here): under the one hard lamp a whiter shirt burns out to a blank shape. */
const WHITE_CAP = 0.8714;

/** A part as it is bound to this character: on or off. */
interface BoundPart {
  slot: string;
  meshes: THREE.SkinnedMesh[];
  hide?: Uint8Array;
  /** hidden with the head in first person */
  head: boolean;
}

/** A part as an outfit wears it: its own, or the character's with this outfit's tint and hidden skin. */
interface WornPart {
  part: BoundPart;
  hide?: Uint8Array;
  tint?: string;
}

interface LoadedOutfit {
  name: string;
  manifest: OutfitManifest;
  parts: WornPart[];
  face: THREE.Texture | null;
  eyes: THREE.Texture | null;
  occlusion: Uint8Array | null;
  shape: { ids: Uint16Array; offsets: Int16Array; normals: Int8Array } | null;
}

interface RestTransform {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

const HEAD_MESHES = new Set(['Head', 'Eyes', 'Eyebrows', 'Eyelashes', 'Teeth', 'Tongue']);

const LAMBERT = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
const IRRADIANCE = 'vec3 irradiance = dotNL * directLight.color;';
const LIGHTS_END = '#include <lights_fragment_end>';
const LIGHTS_BEGIN = '#include <lights_fragment_begin>';
const SHADOWED = /\( directLight\.visible && receiveShadow \) \? (get(?:Point)?Shadow\([^;]*\)) : 1\.0;/g;

/**
 * How a character takes the lamp. A hand on the table is a third of the way from the lamp to
 * a face; lit as physics has it, hands, cuffs and light skin burn out to white while the baked
 * room around them stays dim.
 *   level, above: past this much light from one lamp, more of it counts for a fraction. This is
 *     applied to the lamp, before the surface's angle to it, so the form the lamp models stays.
 *   knee, slope: a last soft shoulder on all the lit colour together (lamp and fill). Every
 *     channel is scaled alike, so what is over the knee keeps its colour instead of bleaching.
 *   wrap, floor: the head only. Under a lamp from above, eye sockets and the underside of the
 *     nose face away from it and would go black: the lamp reaches `wrap` past the edge of the
 *     lit side, and every part of a face keeps `floor` of it, as light bounced back from the
 *     table would give. The face still reads as lit from above.
 */
export const LAMP_RESPONSE = { level: 2.4, above: 0.06, knee: 0.68, slope: 0.2, wrap: 0.5, floor: 0.12 };

function evenLamp(chunk: string): string {
  const level = LAMP_RESPONSE.level.toFixed(3);
  return chunk.replace(
    IRRADIANCE,
    `vec3 lampColor = directLight.color;
	float lampLevel = max( lampColor.r, max( lampColor.g, lampColor.b ) );
	lampColor *= min( 1.0, ( ${level} + ( lampLevel - ${level} ) * ${LAMP_RESPONSE.above.toFixed(3)} ) / max( lampLevel, 0.0001 ) );
	vec3 irradiance = dotNL * lampColor;`,
  );
}

function shoulder(shader: { fragmentShader: string }): void {
  const knee = LAMP_RESPONSE.knee.toFixed(3);
  shader.fragmentShader = shader.fragmentShader.replace(
    LIGHTS_END,
    `${LIGHTS_END}
	{
		float litPeak = max( reflectedLight.directDiffuse.r, max( reflectedLight.directDiffuse.g, reflectedLight.directDiffuse.b ) );
		reflectedLight.directDiffuse *= min( 1.0, ( ${knee} + ( litPeak - ${knee} ) * ${LAMP_RESPONSE.slope.toFixed(3)} ) / max( litPeak, 0.0001 ) );
	}`,
  );
}

function evenLit(shader: { fragmentShader: string }): void {
  shoulder(shader);
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  if (!chunk.includes(IRRADIANCE)) return;
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', evenLamp(chunk));
}

/**
 * Creases and pores (leather) or soft folds (satin) as a height worked out from where a point lies in the rest pose
 * (metres), so they stay on the garment as it moves and need no texture. The noise gives its own slope, which is smooth
 * from pixel to pixel; each size fades out where it would be finer than a few pixels, and the surface gets rougher by as
 * much, or a garment across the table would turn wet again.
 */
function grained(shader: { vertexShader: string; fragmentShader: string }, grain: Grain): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
    .replace(
      '#include <skinning_vertex>',
      `#include <skinning_vertex>
#ifdef USE_SKINNING
	vRest = ( bindMatrix * vec4( position, 1.0 ) ).xyz * 1000.0;
#else
	vRest = position * 1000.0;
#endif`,
    );
  // one size of it: millimetres across, millimetres high, as lines or as swells
  const layer = (size: number, depth: number, lines: boolean, share: number) => `
		{
			float grainShow = 1.0 - smoothstep( ${(size * 0.12).toFixed(3)}, ${(size * 0.4).toFixed(3)}, grainStep );
			vec4 grainN = grainNoise( grainTurn * ( vRest * grainHang ) / ${size.toFixed(2)} + 57.0 );
			grainN.yzw = grainN.yzw * grainTurn * grainHang;
			${lines ? 'float grainW = grainN.x * 2.0 - 1.0; grainSlope -= grainN.yzw * 2.0 * grainW / ( 0.45 + abs( grainW ) )' : 'grainSlope += grainN.yzw'} * ( ${(depth / size).toFixed(5)} * grainShow );
			grainLost = max( grainLost, ${share.toFixed(2)} * ( 1.0 - grainShow ) );
		}`;
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vRest;
// the noise's own grid is turned out of the body's axes, or its rows show
const mat3 grainTurn = mat3( 0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6 );
float grainHash( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
// value noise: x its height, yzw its slope
vec4 grainNoise( vec3 p ) {
	vec3 i = floor( p ), f = fract( p );
	vec3 u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 ), du = 30.0 * f * f * ( f * ( f - 2.0 ) + 1.0 );
	float a = grainHash( i ), b = grainHash( i + vec3( 1, 0, 0 ) ), c = grainHash( i + vec3( 0, 1, 0 ) ), d = grainHash( i + vec3( 1, 1, 0 ) );
	float e = grainHash( i + vec3( 0, 0, 1 ) ), g = grainHash( i + vec3( 1, 0, 1 ) ), h = grainHash( i + vec3( 0, 1, 1 ) ), k = grainHash( i + vec3( 1, 1, 1 ) );
	float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + h, k6 = a - b - e + g, k7 = - a + b + c - d + e - g - h + k;
	return vec4( a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z,
		du * vec3( k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y ) );
}`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
	{
		vec3 grainDx = dFdx( vRest ), grainDy = dFdy( vRest );
		float grainStep = max( length( grainDx ), length( grainDy ) ), grainLost = 0.0;
		vec3 grainSlope = vec3( 0.0 ), grainHang = vec3( 1.0, ${(grain.hang ?? 1).toFixed(2)}, 1.0 );${layer(grain.size, grain.depth, grain.lines, 1)}${grain.pore ? layer(grain.pore, grain.poreDepth ?? 0, false, 0.35) : ''}
		vec3 grainX = dFdx( - vViewPosition ) * 1000.0, grainY = dFdy( - vViewPosition ) * 1000.0;
		vec3 grainR1 = cross( grainY, normal ), grainR2 = cross( normal, grainX );
		float grainDet = dot( grainX, grainR1 );
		normal = normalize( abs( grainDet ) * normal - sign( grainDet ) * ( dot( grainSlope, grainDx ) * grainR1 + dot( grainSlope, grainDy ) * grainR2 ) );
		roughnessFactor = mix( roughnessFactor, ${grain.far.toFixed(2)}, grainLost );
	}`,
    );
}

/**
 * Sequins: every one a flat mirror that leans its own way, so the lamp comes back from a few of them at a time and from
 * others as she moves. Close to, each shows its round rim. Where they would be finer than two pixels, four of them become
 * one, and so on: points of light at any distance, never noise.
 */
function sequined(shader: { fragmentShader: string }, [cell, tilt]: [number, number]): void {
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
vec2 sequinAt( vec2 p ) { p.x += 0.5 * mod( floor( p.y ), 2.0 ); return p; }
vec2 sequinHash( vec2 p ) { vec3 q = fract( p.xyx * vec3( 0.1031, 0.1030, 0.0973 ) ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.xx + q.yz ) * q.zy ); }`,
    )
    .replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>
	#ifdef USE_MAP
	{
		vec2 sequinP = vMapUv * ${(1024 / cell).toFixed(2)}, sequinS = dFdx( vMapUv ), sequinT = dFdy( vMapUv );
		float sequinStep = max( length( dFdx( sequinP ) ), length( dFdy( sequinP ) ) );
		float sequinLod = max( 0.0, log2( sequinStep * 1.9 ) ), sequinLow = floor( sequinLod );
		vec2 sequinC = sequinAt( sequinP * exp2( - sequinLow ) ), sequinD = sequinAt( sequinP * exp2( - sequinLow - 1.0 ) );
		vec2 sequinA = sequinHash( floor( sequinC ) + sequinLow * 19.7 ), sequinB = sequinHash( floor( sequinD ) + ( sequinLow + 1.0 ) * 19.7 );
		float sequinOn = smoothstep( 0.3, 0.7, sequinLod - sequinLow );
		vec2 sequinLean = mix( ( sequinA - 0.5 ) * smoothstep( 0.56, 0.42, length( fract( sequinC ) - 0.5 ) ), ( sequinB - 0.5 ) * smoothstep( 0.56, 0.42, length( fract( sequinD ) - 0.5 ) ), sequinOn ) * ${(2 * tilt).toFixed(3)};
		vec3 sequinX = dFdx( - vViewPosition ), sequinY = dFdy( - vViewPosition );
		vec3 sequinU = normalize( sequinX * sequinT.y - sequinY * sequinS.y + 1e-9 );
		normal = normalize( normal + sequinU * sequinLean.x + cross( normal, sequinU ) * sequinLean.y );
		vec3 sequinE = normalize( vViewPosition );
		normal = normalize( normal + sequinE * max( 0.0, 0.3 - dot( normal, sequinE ) ) ); // none turned past its edge, where it would mirror white
		float sequinRim = smoothstep( 0.34, 0.5, length( fract( sequinAt( sequinP ) ) - 0.5 ) ) * ( 1.0 - smoothstep( 0.15, 0.4, sequinStep ) );
		diffuseColor.rgb *= ( 0.7 + 0.6 * sequinA.x ) * ( 1.0 - 0.6 * sequinRim );
	}
	#endif`,
    );
}

/**
 * Garments: lit like everything else, and by the class of their surface (SURFACES). The base colour is capped
 * before the baked occlusion darkens it (metal keeps its own: it is a mirror's colour, not a lit one).
 */
function garmentLit(shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, kind: Surface['class'], uniforms: Record<string, THREE.IUniform> | null): void {
  shoulder(shader);
  const style = SURFACES[kind];
  let chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  if (chunk.includes(IRRADIANCE)) {
    chunk = evenLamp(chunk);
    if (style.lobe && chunk.includes(LAMBERT)) {
      chunk = chunk.replace(
        LAMBERT,
        `${LAMBERT}
	{
		float satinNH = saturate( dot( geometryNormal, normalize( directLight.direction + geometryViewDir ) ) );
		reflectedLight.directSpecular += irradiance * mix( material.diffuseColor, vec3( 1.0 ), ${(style.tone ?? 0.3).toFixed(2)} ) * ( ${style.lobe[1].toFixed(3)} * pow( satinNH, ${style.lobe[0].toFixed(1)} ) );
	}`,
      );
    }
    if (style.rim && chunk.includes(LAMBERT)) {
      chunk = chunk.replace(
        LAMBERT,
        `${LAMBERT}
	{
		float rimNV = 1.0 - saturate( dot( geometryNormal, geometryViewDir ) );
		float rimNL = saturate( dot( geometryNormal, directLight.direction ) * 0.5 + 0.5 );
		reflectedLight.directDiffuse += lampColor * rimNL * ( ${style.rim[1].toFixed(3)} * pow( rimNV, ${style.rim[0].toFixed(1)} ) ) * BRDF_Lambert( mix( material.diffuseColor, vec3( 1.0 ), 0.2 ) );
	}`,
      );
    }
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', chunk);
  }
  if (kind !== 'metal') {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n\tdiffuseColor.rgb = min( diffuseColor.rgb, vec3( ${WHITE_CAP} ) );`);
  }
  if (style.grain) grained(shader, style.grain);
  if (style.sequin) sequined(shader, style.sequin);
  if (kind === 'sheer' && uniforms) {
    // stockings: an opaque surface whose colour goes from the wearer's skin, facing the viewer, to the full tint at the leg's edges
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 surfaceSkin;\nuniform vec4 surfaceSheer;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
	{
		float sheerNV = saturate( dot( normal, normalize( vViewPosition ) ) );
		diffuseColor.rgb *= mix( surfaceSkin, surfaceSheer.rgb, surfaceSheer.a + ( 1.0 - surfaceSheer.a ) * pow( 1.0 - sheerNV, 2.0 ) );
	}`,
      );
  }
}

/**
 * The head takes no shadows and the body does, so the lamp's shadow would stop in a line round
 * the neck. The build gives the body's skin `_shadow`: 0 where it meets the head, 1 a hand's
 * width away; shadows count for that much. (A mesh without the attribute reads 0: the head.)
 */
function fadeShadows(shader: { vertexShader: string; fragmentShader: string }): void {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (!SHADOWED.test(chunk)) return;
  SHADOWED.lastIndex = 0;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float _shadow;\nvarying float vShadowTake;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvShadowTake = _shadow;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vShadowTake;')
    .replace(LIGHTS_BEGIN, chunk.replace(SHADOWED, '( directLight.visible && receiveShadow ) ? mix( 1.0, $1, vShadowTake ) : 1.0;'));
}

/** How rough skin is where it is smoothest (lips, the end of the nose); the rest is 0.6. */
const SKIN_GLOSS = 0.4;

/** Shade on skin keeps its warmth: the power each channel of the baked occlusion is taken to (as in optimize_glb.mjs). */
const SKIN_SHADE = [0.72, 1.04, 1.12];
/** The same under a painted face (`painted` in the manifest): less red, a neck shut in by a collar glowed orange. */
const SKIN_SHADE_PAINTED = [0.96, 1, 1.03];

/**
 * Skin without a scattering pass: the half-lit band turns a little red, which is most
 * of what reads as skin rather than painted clay. On the body the light is not wrapped past
 * the edge of the lit side: that would show the shadow map's grain. The head takes no shadows,
 * so there it is wrapped and floored (LAMP_RESPONSE); the two join over the neck, where the
 * body's shadows fade out.
 * Under a painted face the red has its peak in the middle of the turn and goes out with the light: as a share
 * of the light it was strongest in the deepest shade, and a neck shut in by a collar glowed orange.
 */
function softSkin(shader: { vertexShader: string; fragmentShader: string }, painted = false): void {
  shoulder(shader);
  fadeShadows(shader);
  let chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  if (!chunk.includes(LAMBERT) || !chunk.includes(IRRADIANCE)) return;
  chunk = evenLamp(chunk);
  const wrap = LAMP_RESPONSE.wrap.toFixed(3);
  const floor = LAMP_RESPONSE.floor.toFixed(3);
  const take = shader.fragmentShader.includes('varying float vShadowTake;') ? 'vShadowTake' : '1.0';
  const soft = chunk.replace(
    LAMBERT,
    `// a strongly coloured lamp turns skin to paint: skin takes a third less of the light's colour
	vec3 skinLamp = mix( lampColor, vec3( dot( lampColor, vec3( 0.3, 0.59, 0.11 ) ) ), 0.33 );
	float wrapNL = saturate( ( dot( geometryNormal, directLight.direction ) + ${wrap} ) / ( 1.0 + ${wrap} ) );
	float skinNL = mix( ${floor} + ( 1.0 - ${floor} ) * pow( wrapNL, 1.3 ), dotNL, ${take} );
	vec3 skinLight = skinLamp * ( skinNL + vec3( 0.5, 0.11, 0.04 ) * skinNL * ( 1.0 - skinNL ) * ${painted ? '2.4 * skinNL' : '1.5'} );
	reflectedLight.directDiffuse += skinLight * BRDF_Lambert( material.diffuseColor );`,
  );
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', soft);
  // where the build says the skin is smoother (`_gloss`, on heads painted by face_paint.mjs: end of the nose, lids,
  // cheekbones, lips) the lamp finds a tighter light. A mesh without the attribute reads 0 and stays as it is.
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float _gloss;\nvarying float vSkinGloss;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvSkinGloss = _gloss;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vSkinGloss;')
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n\troughnessFactor = mix( roughnessFactor, ${SKIN_GLOSS.toFixed(2)}, vSkinGloss );`);
}

/** What the eyes' shader is told each frame: where the eyeballs and the lids are. */
interface EyeUniforms {
  eyeCentre: { value: THREE.Vector3[] };
  eyeUp: { value: THREE.Vector3 };
  /** the upper lid's edge over the left and the right eye (in eye radii above the middle), the radius, and 1 when the catch-lights glow */
  eyeLid: { value: THREE.Vector4 };
}

/**
 * Eyes under a lamp from above. The eyeball is lit round its curve (it sits in a socket that
 * the lamp does not reach squarely); the upper lid throws a soft shadow across its top, placed
 * by the head and not by the eyeball, so it stays under the lid when the gaze moves; and the
 * painted catch-light (the only pure white in the texture) glows with the lamp, so the eyes
 * stay alive when little else on them is lit.
 */
function softEyes(shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, uniforms: EyeUniforms): void {
  shoulder(shader);
  const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
  if (!chunk.includes(IRRADIANCE)) return;
  Object.assign(shader.uniforms, uniforms);
  const lamp = evenLamp(chunk).replace(
    'vec3 irradiance = dotNL * lampColor;',
    `eyeLamp += max( lampColor.r, max( lampColor.g, lampColor.b ) );
	vec3 irradiance = saturate( ( dot( geometryNormal, directLight.direction ) + 0.6 ) / 1.6 ) * lampColor;`,
  );
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vEyeWorld;')
    .replace('#include <project_vertex>', '#include <project_vertex>\n\tvEyeWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 eyeCentre[ 2 ];\nuniform vec3 eyeUp;\nuniform vec4 eyeLid;\nvarying vec3 vEyeWorld;\nfloat eyeLamp = 0.0;')
    .replace('#include <lights_physical_pars_fragment>', lamp)
    .replace(
      '#include <map_fragment>',
      '#include <map_fragment>\n\tfloat eyeCatch = eyeLid.w * smoothstep( 0.73, 0.90, min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) ) );',
    )
    .replace(
      '#include <opaque_fragment>',
      `{
		vec3 fromLeft = vEyeWorld - eyeCentre[ 0 ];
		vec3 fromRight = vEyeWorld - eyeCentre[ 1 ];
		bool leftEye = dot( fromLeft, fromLeft ) < dot( fromRight, fromRight );
		float eyeHeight = dot( leftEye ? fromLeft : fromRight, eyeUp ) / eyeLid.z;
		float lidEdge = leftEye ? eyeLid.x : eyeLid.y;
		// Keep a soft reflection, not a second lamp burning in the bottom of the iris.
		outgoingLight -= 0.7 * totalSpecular;
		// A cool bounce from the windows keeps the whites neutral under the warm key.
		outgoingLight *= vec3( 0.97, 1.04, 1.12 );
		outgoingLight *= 1.0 - 0.56 * smoothstep( lidEdge - 0.6, lidEdge - 0.05, eyeHeight );
		outgoingLight += vec3( eyeCatch * min( 0.85, 0.06 + 0.45 * eyeLamp ) );
	}
	#include <opaque_fragment>`,
    );
}

function decodeBits(base64: string, count: number): Uint8Array {
  const raw = atob(base64);
  const bits = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) {
    bits[i] = (raw.charCodeAt(i >> 3) >> (i & 7)) & 1;
  }
  return bits;
}

const _ahead = new THREE.Vector3();

/**
 * A full-body character: one skeleton, a body that carries the face shape keys,
 * and any number of garments bound to the same bones.
 */
export class Character {
  /** Place and turn this; the character faces +Z. */
  readonly root = new THREE.Group();
  readonly bones = new Map<string, THREE.Bone>();
  readonly height: number;
  /** every skinned mesh: body, head parts and garments */
  readonly meshes: THREE.SkinnedMesh[] = [];

  private readonly rest = new Map<string, RestTransform>();
  private readonly skinMeshes: THREE.SkinnedMesh[] = [];
  private readonly skinIndex = new Map<THREE.SkinnedMesh, THREE.BufferAttribute>();
  private readonly morphMeshes: THREE.SkinnedMesh[] = [];
  private readonly headObjects: THREE.Object3D[] = [];
  /** the character's own parts by slot, bound when first needed (a character loaded in an outfit never loads the clothes it does not wear) */
  private readonly ownParts = new Map<string, BoundPart>();
  /** what is on now */
  private worn: WornPart[] = [];
  private outfit: LoadedOutfit | null = null;
  private readonly outfitCache = new Map<string, LoadedOutfit>();
  /** the skin's own vertex colours, positions and normals, kept while an outfit replaces them */
  private readonly ownSkin = new Map<THREE.SkinnedMesh, Record<string, THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined>>();
  private eyeMap: THREE.Texture | null = null;
  private headVisible = true;
  /** straight ahead of the face, in the head bone's own space */
  private headAhead: THREE.Vector3 | null = null;
  /** the materials of a lamp the worn outfit carries, and its clock */
  private lamps: THREE.MeshStandardMaterial[] = [];
  private lampTime = 0;
  private readonly rigNode: THREE.Object3D;
  private restFace: Record<string, number>;
  private baseUrl = '';
  private look: string | null = null;
  private faceMap: THREE.Texture | null = null;
  private readonly lookMaps = new Map<string, THREE.Texture>();
  /** the shape keys that open the mouth, as last shown */
  private readonly mouth: Record<string, number> = {
    jawOpen: 0,
    mouthUpperUpLeft: 0,
    mouthUpperUpRight: 0,
    mouthLowerDownLeft: 0,
    mouthLowerDownRight: 0,
    mouthSmileLeft: 0,
    mouthSmileRight: 0,
    mouthFunnel: 0,
  };
  private readonly teeth: THREE.MeshStandardMaterial[] = [];
  /** a neck that is drawn out (neck.ts): what the skin's shader is told of it */
  readonly neck = neckUniforms();
  /** by base vertex: what is worn covers it */
  hiddenSkin = new Uint8Array(0);
  private readonly eyeUniforms: EyeUniforms = {
    eyeCentre: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    eyeUp: { value: new THREE.Vector3(0, 1, 0) },
    eyeLid: { value: new THREE.Vector4(1e3, 1e3, 1, 0) }, // no lid shadow and no glow until the eyes are found
  };

  private constructor(
    readonly manifest: CharacterManifest,
    body: GLTF,
  ) {
    this.height = manifest.height;
    this.restFace = manifest.restFace ?? {};
    this.root.name = `character:${manifest.id}`;
    this.root.add(body.scene);
    let rigNode: THREE.Object3D = body.scene;
    body.scene.traverse((node) => {
      if ((node as THREE.Bone).isBone) {
        const bone = node as THREE.Bone;
        this.bones.set(bone.name, bone);
        this.rest.set(bone.name, { position: bone.position.clone(), quaternion: bone.quaternion.clone() });
      }
      const mesh = node as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh) {
        rigNode = mesh.parent ?? rigNode;
        this.meshes.push(mesh);
        this.prepareMesh(mesh, HEAD_MESHES.has(mesh.name) ? mesh.name.toLowerCase() : 'skin');
        if (mesh.name === 'Body' && !mesh.geometry.getAttribute('_shadow')) {
          // a body built before shadows faded in at the neck: it takes them everywhere
          const count = mesh.geometry.getAttribute('position').count;
          mesh.geometry.setAttribute('_shadow', new THREE.BufferAttribute(new Float32Array(count).fill(1), 1));
        }
        if (mesh.name === 'Body' || mesh.name === 'Head') {
          this.skinMeshes.push(mesh);
          this.skinIndex.set(mesh, mesh.geometry.index!.clone());
        }
        if (mesh.morphTargetDictionary) this.morphMeshes.push(mesh);
        if (HEAD_MESHES.has(mesh.name)) this.headObjects.push(mesh);
      }
    });
    this.rigNode = rigNode;
  }

  /** What has to happen before a loaded character is drawn (the stage has its shaders made); `load` waits for it. */
  static warm: ((character: Character) => Promise<void>) | null = null;
  /** What is fetched before any character (the room). */
  static after: Promise<unknown> | null = null;

  /**
   * Load a character, in its own clothes or already in one of its outfits (`options.outfit`: a name from the
   * manifest's `outfits`; the character's own garments are then not loaded at all).
   */
  static async load(baseUrl: string, options: { outfit?: string | null } = {}): Promise<Character> {
    const manifest = (await (await fetch(`${baseUrl}/manifest.json`)).json()) as CharacterManifest;
    await Character.after;
    const own = options.outfit ? [] : manifest.parts;
    const [body, ...parts] = await Promise.all([loadGltf(`${baseUrl}/${manifest.body.file}`), ...own.map((part) => loadGltf(`${baseUrl}/${part.file}`))]);
    const character = new Character(manifest, body);
    character.baseUrl = baseUrl;
    own.forEach((part, i) => character.ownParts.set(part.slot, character.attachPart(part, parts[i], manifest.tints)));
    character.followEyes();
    character.showLashes(manifest.lash ?? 1);
    for (const name of Object.keys(character.restFace)) character.setFace(name, 0);
    character.setFace('jawOpen', 0); // also settles how lit the teeth are
    if (options.outfit) await character.wear(options.outfit);
    else character.putOn(manifest.parts.map((part) => ({ part: character.ownParts.get(part.slot)! })));
    await Character.warm?.(character);
    return character;
  }

  /**
   * Bind a part's meshes to this character's bones (it is not put on yet). A bone the body does not have (a tail's
   * chain) is taken over from the part, under the body's bone that carries it there.
   */
  private attachPart(part: { slot: string; file?: string; hide?: string }, gltf: GLTF, tints?: Record<string, string>): BoundPart {
    const meshes: THREE.SkinnedMesh[] = [];
    gltf.scene.traverse((node) => {
      if ((node as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(node as THREE.SkinnedMesh);
    });
    const graft = (bone: THREE.Bone): THREE.Bone => {
      const known = this.bones.get(bone.name);
      if (known) return known;
      const above = bone.parent as THREE.Bone | null;
      if (!above?.isBone) throw new Error(`${part.file}: bone ${bone.name} is not in the body skeleton, and nothing of the body carries it`);
      const copy = bone.clone(false);
      graft(above).add(copy);
      this.bones.set(copy.name, copy);
      this.rest.set(copy.name, { position: copy.position.clone(), quaternion: copy.quaternion.clone() });
      return copy;
    };
    let head = part.slot === 'hair' || part.slot === 'headwear' || part.slot === 'eyewear' || part.slot === 'beard' || part.slot === 'moustache';
    for (const mesh of meshes) {
      // a piece that blocks the wearer's own view (a chest module, a capelet's rim): the web build says so in the material
      if ((mesh.material as THREE.Material).userData.ownView === 'hide') mesh.userData.ownHidden = true;
      const bones = mesh.skeleton.bones.map(graft);
      mesh.bind(new THREE.Skeleton(bones, mesh.skeleton.boneInverses), mesh.bindMatrix);
      this.prepareMesh(mesh, part.slot);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.userData.ownColor = material.color.clone();
      const tint = tints?.[part.slot];
      if (tint) material.color.set(tint);
    }
    // earrings, a hair band: a part that follows nothing but the head goes with it in first person
    if (!head && meshes.length && part.slot !== 'props') head = meshes.every((mesh) => this.followsHead(mesh));
    return { slot: part.slot, meshes, hide: part.hide ? decodeBits(part.hide, this.manifest.baseVertexCount) : undefined, head };
  }

  private followsHead(mesh: THREE.SkinnedMesh): boolean {
    const top = this.bones.get('head');
    const skinIndex = mesh.geometry.getAttribute('skinIndex');
    const skinWeight = mesh.geometry.getAttribute('skinWeight');
    if (!top || !skinIndex || !skinWeight) return false;
    const under = mesh.skeleton.bones.map((bone) => {
      for (let node: THREE.Object3D | null = bone; node; node = node.parent) if (node === top) return true;
      return false;
    });
    let off = 0;
    for (let i = 0; i < skinIndex.count; i += 1) {
      let best = 0;
      for (let k = 1; k < 4; k += 1) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
      if (!under[skinIndex.getComponent(i, best)]) off += 1;
    }
    return off <= skinIndex.count * 0.02;
  }

  /** Take off what is worn and put these parts on; the skin under them is hidden. */
  private putOn(parts: WornPart[]): void {
    for (const { part } of this.worn) {
      for (const mesh of part.meshes) {
        mesh.removeFromParent();
        const at = this.meshes.indexOf(mesh);
        if (at >= 0) this.meshes.splice(at, 1);
        const head = this.headObjects.indexOf(mesh);
        if (head >= 0) this.headObjects.splice(head, 1);
      }
    }
    this.worn = parts;
    this.lamps = [];
    for (const { part, tint } of parts) {
      for (const mesh of part.meshes) {
        this.rigNode.add(mesh);
        this.meshes.push(mesh);
        const withHead = part.head || mesh.userData.ownHidden === true;
        mesh.visible = withHead ? this.headVisible : true;
        if (withHead) this.headObjects.push(mesh);
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (tint) material.color.set(tint);
        if (material.name.startsWith('outfit_light') && !material.name.includes('_off')) this.lamps.push(material);
        if (/light_halo|_nap$/.test(material.name)) mesh.castShadow = false; // (a nap: thin layers of hair over a pelt; they would shade each other, the pelt under them casts for all) // the glow a lamp throws on the cloth is no thing
      }
    }
    this.applyHiddenSkin();
  }

  /** What this character can wear besides its own clothes. */
  get outfits(): string[] {
    return Object.keys(this.manifest.outfits ?? {});
  }

  /** The outfit being worn; null is the character's own clothes. */
  get wornOutfit(): OutfitManifest | null {
    return this.outfit?.manifest ?? null;
  }

  /**
   * Put an outfit on (a name from `outfits`), or the character's own clothes with null. Body and skeleton stay:
   * garments, shoes, hair and scripted pieces change, the skin hidden under them, the face's paint, the eyes'
   * colour, the resting face and the skin's baked occlusion; a shaped outfit also moves the skin. Returns the
   * outfit's manifest (its `legs` say how the wearer sits). A puppet that is already seated must measure the
   * character again afterwards (Puppet.remeasure): shoes, heels and what the legs are made of have changed.
   */
  async wear(name: string | null): Promise<OutfitManifest | null> {
    if (name === (this.outfit?.name ?? null) && (name !== null || this.worn.length)) return this.outfit?.manifest ?? null;
    const next = name ? await this.loadOutfit(name) : null;
    if (!next) {
      // the character's own clothes: bound now if it was loaded in an outfit
      const missing = this.manifest.parts.filter((part) => !this.ownParts.has(part.slot));
      const loaded = await Promise.all(missing.map((part) => loadGltf(`${this.baseUrl}/${part.file}`)));
      missing.forEach((part, i) => this.ownParts.set(part.slot, this.attachPart(part, loaded[i], this.manifest.tints)));
    }
    const parts: WornPart[] = next ? next.parts : this.manifest.parts.map((part) => ({ part: this.ownParts.get(part.slot)!, tint: this.manifest.tints?.[part.slot] }));
    // a kept part goes back to its own colour before this outfit's tint, if any, is laid on
    for (const { part, tint } of parts) {
      for (const mesh of part.meshes) {
        const material = mesh.material as THREE.MeshStandardMaterial;
        if (!tint && material.userData.ownColor) material.color.copy(material.userData.ownColor as THREE.Color);
      }
    }
    this.outfit = next;
    this.putOn(parts);
    this.dressSkin(next);
    const eyes = this.meshes.find((mesh) => mesh.name === 'Eyes');
    if (eyes) {
      const material = eyes.material as THREE.MeshStandardMaterial;
      this.eyeMap ??= material.map;
      material.map = next?.eyes ?? this.eyeMap;
      material.emissiveMap = material.map;
    }
    const glossy = (next?.manifest.hairFinish ?? this.manifest.hairFinish) === 'glossy';
    for (const { part } of parts) {
      if (part.slot !== 'hair') continue;
      for (const mesh of part.meshes) {
        const material = mesh.material as THREE.MeshStandardMaterial;
        material.roughness = glossy ? 0.32 : 0.5;
        material.envMapIntensity = glossy ? 0.95 : 0.6;
        if (glossy) thinHairShadow(mesh, this.bones.get('head')); // the long cosplay hair: loose strands throw no stripes on the chest
      }
    }
    await this.setLook(null); // the outfit's own face: its paint, its lashes, its resting expression
    return next?.manifest ?? null;
  }

  private async loadOutfit(name: string): Promise<LoadedOutfit> {
    const cached = this.outfitCache.get(name);
    if (cached) return cached;
    const listed = this.manifest.outfits?.[name];
    if (!listed) throw new Error(`${this.manifest.id} has no outfit "${name}"`);
    const url = `${this.baseUrl}/${listed.file}`;
    const folder = url.slice(0, url.lastIndexOf('/'));
    const manifest = (await (await fetch(url)).json()) as OutfitManifest;
    const texture = async (file?: string): Promise<THREE.Texture | null> => {
      if (!file) return null;
      const map = await new THREE.TextureLoader().loadAsync(`${folder}/${file}`);
      // as a texture inside a glTF file is set up
      map.flipY = false;
      map.colorSpace = THREE.SRGBColorSpace;
      return map;
    };
    const bytes = async (file?: string): Promise<ArrayBuffer | null> => (file ? (await fetch(`${folder}/${file}`)).arrayBuffer() : null);
    const kept = manifest.parts.filter((part) => part.base && !this.ownParts.has(part.slot));
    const [gltfs, own, face, eyes, occlusion, shape] = await Promise.all([
      Promise.all(manifest.parts.map((part) => (part.file ? loadGltf(`${folder}/${part.file}`) : null))),
      Promise.all(
        kept.map((part) => {
          const mine = this.manifest.parts.find((other) => other.slot === part.slot);
          if (!mine) throw new Error(`${manifest.id} keeps the character's ${part.slot}, which it does not have`);
          return loadGltf(`${this.baseUrl}/${mine.file}`).then((gltf) => ({ mine, gltf }));
        }),
      ),
      texture(manifest.face),
      texture(manifest.eyes),
      bytes(manifest.occlusion),
      bytes(manifest.shape),
    ]);
    for (const { mine, gltf } of own) if (!this.ownParts.has(mine.slot)) this.ownParts.set(mine.slot, this.attachPart(mine, gltf, this.manifest.tints));
    const count = this.manifest.baseVertexCount;
    const parts = manifest.parts.map((part, i): WornPart => {
      const hide = part.hide ? decodeBits(part.hide, count) : undefined;
      if (part.base) {
        const mine = this.ownParts.get(part.slot)!;
        return { part: mine, hide: hide ?? mine.hide, tint: manifest.tints?.[part.slot] ?? this.manifest.tints?.[part.slot] };
      }
      const bound = this.attachPart(part, gltfs[i]!, manifest.tints);
      return { part: bound, hide: bound.hide, tint: manifest.tints?.[part.slot] };
    });
    let moved: LoadedOutfit['shape'] = null;
    if (shape) {
      // ids (16 bit), offsets in hundredths of a millimetre (16 bit), normals (8 bit); each block starts on a multiple of 4 bytes
      const total = new Uint32Array(shape, 0, 2)[0];
      const pad = (n: number): number => (n + 3) & ~3;
      moved = {
        ids: new Uint16Array(shape, 8, total),
        offsets: new Int16Array(shape, 8 + pad(total * 2), total * 3),
        normals: new Int8Array(shape, 8 + pad(total * 2) + pad(total * 6), total * 3),
      };
    }
    const loaded: LoadedOutfit = { name, manifest, parts, face, eyes, occlusion: occlusion ? new Uint8Array(occlusion) : null, shape: moved };
    this.outfitCache.set(name, loaded);
    return loaded;
  }

  /**
   * The skin under an outfit. Its baked occlusion is the outfit's (a bare arm is not as dark as one that was baked
   * inside a sleeve), and a shaped outfit moves it: offsets and normals per base vertex, laid on the body's own
   * positions. Those sit on the web build's grid; the skin's bind matrices carry the way from the grid to metres.
   */
  private dressSkin(outfit: LoadedOutfit | null): void {
    const total = this.manifest.baseVertexCount;
    let slot: Int32Array | null = null;
    if (outfit?.shape) {
      slot = new Int32Array(total).fill(-1);
      outfit.shape.ids.forEach((id, n) => (slot![id] = n));
    }
    const offset = new THREE.Vector3();
    for (const mesh of this.skinMeshes) {
      const geometry = mesh.geometry;
      const ids = geometry.getAttribute('_vid');
      let own = this.ownSkin.get(mesh);
      if (!own) {
        own = { color: geometry.getAttribute('color'), position: geometry.getAttribute('position'), normal: geometry.getAttribute('normal') };
        this.ownSkin.set(mesh, own);
      }
      const count = ids.count;
      if (own.color) {
        if (outfit?.occlusion) {
          const size = own.color.itemSize;
          const light = new Float32Array(count * size).fill(1);
          const shade = this.manifest.painted ? SKIN_SHADE_PAINTED : SKIN_SHADE;
          for (let i = 0; i < count; i += 1) {
            const open = outfit.occlusion[Math.round(ids.getX(i))] / 255;
            // 0: round the eyeballs, where no clothes reach and the character's own shade has no colour (a warm one there reads as a sore eye)
            for (let c = 0; c < 3; c += 1) light[i * size + c] = open > 0 ? open ** shade[c] : own.color.getComponent(i, c);
          }
          geometry.setAttribute('color', new THREE.BufferAttribute(light, size));
        } else {
          geometry.setAttribute('color', own.color);
        }
      }
      if (!own.position || !own.normal) continue;
      if (outfit?.shape && slot) {
        // from the grid the positions are stored on to the body's own space, by the first bone at rest
        const toBody = new THREE.Matrix4();
        const local = new THREE.Matrix4();
        for (let node: THREE.Object3D | null = mesh.skeleton.bones[0]; node && node !== this.rigNode; node = node.parent) {
          // bones by their rest pose (the puppet may be posing them now); whatever lies between them and the rig, as it is
          const rest = (node as THREE.Bone).isBone ? this.rest.get(node.name) : undefined;
          toBody.premultiply(local.compose(rest?.position ?? node.position, rest?.quaternion ?? node.quaternion, node.scale));
        }
        toBody.multiply(mesh.skeleton.boneInverses[0]).multiply(mesh.bindMatrix);
        const back = new THREE.Matrix3().setFromMatrix4(toBody).invert();
        const position = new Float32Array(count * 3);
        const normal = new Float32Array(count * 3);
        for (let i = 0; i < count; i += 1) {
          position[i * 3] = own.position.getX(i);
          position[i * 3 + 1] = own.position.getY(i);
          position[i * 3 + 2] = own.position.getZ(i);
          normal[i * 3] = own.normal.getX(i);
          normal[i * 3 + 1] = own.normal.getY(i);
          normal[i * 3 + 2] = own.normal.getZ(i);
          const n = slot[Math.round(ids.getX(i))];
          if (n < 0) continue;
          offset.set(outfit.shape.offsets[n * 3], outfit.shape.offsets[n * 3 + 1], outfit.shape.offsets[n * 3 + 2]).multiplyScalar(1e-5).applyMatrix3(back);
          position[i * 3] += offset.x;
          position[i * 3 + 1] += offset.y;
          position[i * 3 + 2] += offset.z;
          offset.set(outfit.shape.normals[n * 3], outfit.shape.normals[n * 3 + 1], outfit.shape.normals[n * 3 + 2]).normalize();
          normal[i * 3] = offset.x;
          normal[i * 3 + 1] = offset.y;
          normal[i * 3 + 2] = offset.z;
        }
        geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      } else {
        geometry.setAttribute('position', own.position);
        geometry.setAttribute('normal', own.normal);
      }
    }
  }

  private prepareMesh(mesh: THREE.SkinnedMesh, kind: string): void {
    // glasses and lashes would throw hard stripes across the cheeks under a single lamp
    mesh.castShadow = kind !== 'eyelashes' && kind !== 'eyebrows' && kind !== 'eyewear';
    // a shadow map is too coarse for a face: the chin and the fringe leave ragged patches on it.
    // The head takes no shadows; the two it needs are painted into the skin by the build.
    mesh.receiveShadow = kind !== 'head';
    mesh.frustumCulled = false; // bounds do not follow the pose
    const material = mesh.material as THREE.MeshStandardMaterial;
    material.metalness = 0;
    material.onBeforeCompile = evenLit;
    material.customProgramCacheKey = () => 'even-lit';
    switch (kind) {
      case 'skin':
      case 'head':
        // clean, even skin: colour only, a soft sheen and no surface detail
        material.roughness = 0.6;
        material.envMapIntensity = 0.5;
        // the shadow side keeps a little of its own warmth instead of going grey
        const painted = Boolean(this.manifest.painted);
        const fringe = kind === 'head' && this.manifest.lashes === 'fringe';
        if (painted) material.emissive.setRGB(0.4, 0.33, 0.31);
        else material.emissive.setRGB(0.62, 0.3, 0.2);
        material.emissiveMap = material.map;
        material.emissiveIntensity = 0.1;
        material.onBeforeCompile = (shader) => {
          softSkin(shader, painted);
          // Only the lashes need two-sided coverage. Flipping the head's smooth
          // normals on back-facing fragments makes a bright seam along the jaw and lids.
          if (fringe) {
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <normal_fragment_begin>',
              `#include <normal_fragment_begin>
#ifdef DOUBLE_SIDED
	normal *= faceDirection;
#endif`,
            );
          }
          longNeck(shader, this.neck);
        };
        material.customProgramCacheKey = () => `soft-skin${painted ? '-painted' : ''}${fringe ? '-fringe' : ''}`;
        // a head whose lashes are cut out of its own texture: with multisampling their edge is smoothed by coverage
        if (material.alphaTest > 0) material.alphaToCoverage = true;
        break;
      case 'eyes':
        // drop the clear cornea shell, let the wet eyeball pick up highlights
        material.transparent = false;
        material.depthWrite = true;
        material.alphaTest = 0.5;
        // A broad, dim reflection below the painted catch-light, never two pinpoints.
        material.roughness = 0.32;
        material.envMapIntensity = 0.45;
        // a little self-light keeps the eyes readable under a top lamp
        material.emissive.set(0xffffff);
        material.emissiveMap = material.map;
        material.emissiveIntensity = 0.14;
        material.onBeforeCompile = (shader) => softEyes(shader, this.eyeUniforms);
        material.customProgramCacheKey = () => 'soft-eyes';
        break;
      case 'eyebrows':
      case 'eyelashes':
        material.transparent = true;
        material.depthWrite = false;
        material.side = THREE.DoubleSide;
        material.roughness = 0.7;
        break;
      case 'hair':
      case 'beard':
      case 'moustache':
        // solid locks with cut-out edges: no blending, no sorting
        material.transparent = false;
        material.depthWrite = true;
        material.alphaTest = 0.3;
        // with multisampling the cut-out edge is smoothed by coverage, at no sorting cost
        material.alphaToCoverage = true;
        material.side = THREE.DoubleSide;
        material.roughness = 0.5;
        material.envMapIntensity = 0.6;
        // away from the lamp, hair is otherwise a flat black shape: a faint, near neutral floor (a bluer one turned hair navy at the table) keeps its strands
        // (measured in the stage: 0.03; above 0.045 the hair turns ashen)
        material.emissive.setRGB(0.95, 0.95, 1);
        material.emissiveMap = material.map;
        material.emissiveIntensity = 0.03;
        if (kind === 'hair') hairMakesWay(material);
        break;
      case 'teeth':
        this.teeth.push(material);
        material.roughness = 0.35;
        // inside the mouth nearly no light arrives: teeth keep some of their own, or they go grey
        material.emissive.set(0xffffff);
        material.emissiveMap = material.map;
        material.emissiveIntensity = 0.22;
        break;
      case 'tongue':
        material.roughness = 0.5;
        material.color.setRGB(0.4, 0.28, 0.28); // inside the mouth: the lamp must not light it like a cheek
        material.envMapIntensity = 0.15;
        break;
      case 'eyewear':
        // frames only: clear lenses are cut out, which costs no blending. The cut is high, or the
        // smears painted on some lenses stay behind as specks.
        material.transparent = false;
        material.depthWrite = true;
        material.alphaTest = 0.85;
        // a palette of a few flat cells must not be mipmapped: across the table the clear lens cell bled into the
        // frame's and the cut left a thin rim as a row of dots
        if (material.map && (material.map.image as { width: number }).width <= 64) {
          material.map.generateMipmaps = false;
          material.map.minFilter = THREE.LinearFilter;
          material.map.needsUpdate = true;
        }
        material.roughness = 0.25;
        material.envMapIntensity = 1;
        break;
      default: {
        // garments, shoes and scripted pieces: by the class of surface the build names; plain cloth when it names none
        const surface = (material.userData.surface as Surface | undefined) ?? (kind === 'shoes' ? { class: 'cloth' as const, roughness: 0.4, env: 0.8 } : { class: 'cloth' as const });
        const style = SURFACES[surface.class] ?? SURFACES.cloth;
        const named = SURFACES[surface.class] ? surface.class : 'cloth';
        material.roughness = surface.roughness ?? style.roughness;
        material.metalness = style.metalness;
        material.envMapIntensity = surface.env ?? style.env;
        if (surface.lit) {
          material.emissive.set(0xffffff);
          material.emissiveMap = material.map;
          material.emissiveIntensity = surface.lit;
        }
        let uniforms: Record<string, THREE.IUniform> | null = null;
        if (material.alphaTest > 0) material.alphaToCoverage = true; // cards of fur, cut out as hair is
        if (named === 'sheer') {
          const tint = new THREE.Color(surface.tint ?? '#0c0c10');
          material.color.set(0xffffff);
          material.map = null;
          uniforms = { surfaceSkin: { value: new THREE.Color(surface.skin ?? '#e8c4a8') }, surfaceSheer: { value: new THREE.Vector4(tint.r, tint.g, tint.b, surface.base ?? 0.6) } };
        }
        material.onBeforeCompile = (shader) => garmentLit(shader, named, uniforms);
        material.customProgramCacheKey = () => `garment-${named}`;
      }
    }
  }

  /**
   * Tell the eyes' shader, each frame, where the eyeballs are and how far the lids are down.
   * Needs the manifest's `eyes`; a character built without it keeps plain eyes.
   */
  private followEyes(): void {
    const info = this.manifest.eyes;
    const eyes = this.meshes.find((mesh) => mesh.name === 'Eyes');
    const head = this.bones.get('head');
    const bones = [this.bones.get('eye_l'), this.bones.get('eye_r')];
    if (!info || !eyes || !head || !bones[0] || !bones[1]) return;
    this.root.updateMatrixWorld(true);
    // the middle of each eyeball, kept in its own bone's space
    const boxes = [new THREE.Box3(), new THREE.Box3()];
    const origins = bones.map((bone) => bone!.getWorldPosition(new THREE.Vector3()));
    const point = new THREE.Vector3();
    const count = eyes.geometry.getAttribute('position').count;
    for (let i = 0; i < count; i += 1) {
      eyes.getVertexPosition(i, point).applyMatrix4(eyes.matrixWorld);
      boxes[point.distanceToSquared(origins[0]) < point.distanceToSquared(origins[1]) ? 0 : 1].expandByPoint(point);
    }
    const centres = boxes.map((box, i) => bones[i]!.worldToLocal(box.getCenter(new THREE.Vector3())));
    const up = new THREE.Vector3(0, 1, 0).transformDirection(this.root.matrixWorld).transformDirection(head.matrixWorld.clone().invert());
    this.headAhead = new THREE.Vector3(0, 0, 1).transformDirection(this.root.matrixWorld).transformDirection(head.matrixWorld.clone().invert());
    const face = this.meshes.find((mesh) => mesh.name === 'Head');
    const blink = ['eyeBlinkLeft', 'eyeBlinkRight'].map((name) => face?.morphTargetDictionary?.[name]);
    const [open, shut] = info.lid;
    const uniforms = this.eyeUniforms;
    eyes.onBeforeRender = () => {
      for (let i = 0; i < 2; i += 1) uniforms.eyeCentre.value[i].copy(centres[i]).applyMatrix4(bones[i]!.matrixWorld);
      uniforms.eyeUp.value.copy(up).transformDirection(head.matrixWorld);
      const down = blink.map((index) => (index === undefined ? 0 : (face!.morphTargetInfluences![index] ?? 0)));
      uniforms.eyeLid.value.set(open + (shut - open) * down[0], open + (shut - open) * down[1], info.radius * head.matrixWorld.getMaxScaleOnAxis(), 1);
    };
  }

  /** Drop skin triangles that any worn garment covers, so nothing pokes through. */
  private applyHiddenSkin(): void {
    const count = this.manifest.baseVertexCount;
    const hidden = (this.hiddenSkin = new Uint8Array(count));
    for (const { part, hide } of this.worn) {
      const bits = hide ?? part.hide;
      if (bits) for (let i = 0; i < count; i += 1) hidden[i] |= bits[i];
    }
    for (const mesh of this.skinMeshes) {
      const ids = mesh.geometry.getAttribute('_vid');
      const source = this.skinIndex.get(mesh)!;
      const kept: number[] = [];
      for (let i = 0; i < source.count; i += 3) {
        const a = source.getX(i);
        const b = source.getX(i + 1);
        const c = source.getX(i + 2);
        if (hidden[Math.round(ids.getX(a))] || hidden[Math.round(ids.getX(b))] || hidden[Math.round(ids.getX(c))]) continue;
        kept.push(a, b, c);
      }
      mesh.geometry.setIndex(kept);
    }
  }

  /** All triangles of a skin mesh, also those that clothes hide (neck.ts takes the neck out of them). */
  wholeSkin(mesh: THREE.SkinnedMesh): THREE.BufferAttribute {
    return this.skinIndex.get(mesh) as THREE.BufferAttribute;
  }

  /** First person: the owner must not see the inside of their own face, nor the pieces of an outfit that block their view. */
  setHeadVisible(visible: boolean): void {
    this.headVisible = visible;
    for (const object of this.headObjects) object.visible = visible;
  }

  /**
   * The lamp an outfit carries (material `outfit_light`: the memory stick on 强哥's chest, a low-memory warning). Told each
   * frame by the face: a dim steady red; it blinks when its wearer sweats, and runs through the colours when they have won.
   * A bar of several diodes (`outfit_light_0`, `_1`, …) rests in a dim gradient instead, as such bars do; `outfit_light_halo` is
   * its glow on the cloth and takes the middle's colour.
   */
  glow(dt: number, tense: number, glad: number): void {
    if (!this.lamps.length) return;
    this.lampTime += dt;
    const t = this.lampTime;
    const [hue, level] = glad > 0.5 ? [(t * 0.45) % 1, 1.3] : tense > 0.3 ? [0, (t * 2.4) % 1 < 0.5 ? 1.7 : 0.06] : [0, 0.5 + 0.08 * Math.sin(t * 1.7)];
    for (const lamp of this.lamps) {
      const diode = /outfit_light_(\d|halo)/.exec(lamp.name)?.[1];
      if (diode === undefined) {
        lamp.emissive.setHSL(hue, 1, 0.42);
        lamp.emissiveIntensity = level;
        continue;
      }
      const along = diode === 'halo' ? 1.5 : Number(diode);
      const calm = glad <= 0.5 && tense <= 0.3;
      const own = calm ? 0.47 + along * 0.13 + 0.03 * Math.sin(t * 0.7 + along) : glad > 0.5 ? (hue + along * 0.16) % 1 : 0;
      lamp.emissive.setHSL(own, 0.95, diode === 'halo' ? 0.45 : 0.56);
      lamp.emissiveIntensity = (calm ? 1.05 : level * 1.25) * (diode === 'halo' ? 0.55 : 1);
    }
  }

  /** How far the head is bent down: the sine of the angle (0 level, negative looking up). */
  headBend(): number {
    if (!this.headAhead) return 0;
    return -_ahead.copy(this.headAhead).transformDirection(this.bones.get('head')!.matrixWorld).y;
  }

  bone(name: string): THREE.Bone {
    const bone = this.bones.get(name);
    if (!bone) throw new Error(`missing bone ${name}`);
    return bone;
  }

  /** Put every bone back to its bind pose; the pose is rebuilt from here each frame. */
  resetPose(): void {
    for (const [name, rest] of this.rest) {
      const bone = this.bones.get(name)!;
      bone.position.copy(rest.position);
      bone.quaternion.copy(rest.quaternion);
    }
  }

  restQuaternion(name: string): THREE.Quaternion {
    return this.rest.get(name)!.quaternion;
  }

  restPosition(name: string): THREE.Vector3 {
    return this.rest.get(name)!.position;
  }

  /**
   * Behind closed lips no light reaches the teeth: without this a sliver of them glows
   * white at the corners of a shut mouth. They brighten as the mouth opens.
   */
  private lightTeeth(): void {
    const m = this.mouth;
    const open = Math.min(1, m.jawOpen * 4 + (m.mouthUpperUpLeft + m.mouthUpperUpRight + m.mouthLowerDownLeft + m.mouthLowerDownRight) * 0.8 + (m.mouthSmileLeft + m.mouthSmileRight) * 0.3 + m.mouthFunnel);
    for (const material of this.teeth) {
      // Teeth sit behind the upper lip, even at the height of a laugh.
      const white = 0.1 + 0.57 * open;
      material.color.setRGB(white * 0.88, white * 0.96, white * 1.05);
      material.emissiveIntensity = 0.11 * open;
    }
  }

  /** The names of the looks this character can wear besides its own. */
  get looks(): string[] {
    return Object.keys(this.manifest.looks ?? {});
  }

  /**
   * Wear a named look (see CharacterManifest.looks), or the character's own with null: the
   * face's paint and its resting expression change, nothing else. Whatever is being acted
   * stays on top of the new resting face.
   */
  async setLook(name: string | null): Promise<void> {
    const entry = name ? this.manifest.looks?.[name] : undefined;
    if (name && !entry) throw new Error(`${this.manifest.id} has no look "${name}"`);
    const head = this.meshes.find((mesh) => mesh.name === 'Head');
    if (!head) return;
    const material = head.material as THREE.MeshStandardMaterial;
    this.faceMap ??= material.map;
    if (this.outfit?.face && this.faceMap) this.outfit.face.anisotropy = this.faceMap.anisotropy;
    // without a named look: the worn outfit's own face, or the character's
    let map = this.outfit?.face ?? this.faceMap;
    if (name && entry) {
      map = this.lookMaps.get(name) ?? null;
      if (!map) {
        map = await new THREE.TextureLoader().loadAsync(`${this.baseUrl}/${entry.face}`);
        // as a texture inside a glTF file is set up
        map.flipY = false;
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = this.faceMap?.anisotropy ?? 1;
        this.lookMaps.set(name, map);
      }
    }
    material.map = map;
    material.emissiveMap = map;
    material.needsUpdate = true;
    this.showLashes(entry?.lash ?? this.outfit?.manifest.lash ?? this.manifest.lash ?? 1);
    const before = this.restFace;
    const after = (name && entry?.restFace) || this.outfit?.manifest.restFace || this.manifest.restFace || {};
    this.restFace = after;
    this.look = name;
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      const change = (after[key] ?? 0) - (before[key] ?? 0);
      if (!change) continue;
      for (const mesh of this.morphMeshes) {
        const index = mesh.morphTargetDictionary![key];
        if (index !== undefined) mesh.morphTargetInfluences![index] = Math.max(0, Math.min(1, mesh.morphTargetInfluences![index] + change));
      }
      if (key in this.mouth) this.mouth[key] = Math.max(0, Math.min(1, this.mouth[key] + change));
    }
    this.lightTeeth();
  }

  private showLashes(share: number): void {
    const lashes = this.meshes.find((mesh) => mesh.name === 'Eyelashes');
    if (lashes) (lashes.material as THREE.MeshStandardMaterial).opacity = share;
  }

  /** The look being worn; null is the character's own. */
  get wornLook(): string | null {
    return this.look;
  }

  /** The resting face's amount of one key (what `setFace` adds to any value). */
  resting(name: string): number {
    return this.restFace[name] ?? 0;
  }

  /**
   * Set one face shape key (ARKit name) on every mesh that carries it. The value is added to the
   * character's resting face; a negative value takes the resting amount back out.
   */
  setFace(name: string, value: number): void {
    const shown = Math.max(0, Math.min(1, value + (this.restFace[name] ?? 0)));
    if (name in this.mouth) {
      this.mouth[name] = shown;
      if (name === 'jawOpen') this.lightTeeth();
    }
    for (const mesh of this.morphMeshes) {
      const index = mesh.morphTargetDictionary![name];
      if (index !== undefined) mesh.morphTargetInfluences![index] = shown;
    }
  }
}
