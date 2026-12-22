import * as THREE from 'three';
import { loadGltf } from '../assets.ts';
import { KEPT } from '../canvas.ts';
import { createRoomContent, type RoomContent, type ScreenKind } from './content.ts';
import { softenShadows } from './softShadow.ts';

/**
 * The office at night: modelled and lit in Blender (pipeline/room), drawn here.
 *
 * Almost all of the light is baked: the glow of every monitor on its desk, the
 * city through the windows, the strips over the lettering, the two ceiling
 * panels left on, and what the lamp over the card table bounces back into the
 * room. That lamp is a real light, with the one shadow in the scene: a hard,
 * narrow cone that takes in the table and the faces and little else. A weak,
 * cold, shadowless fill from behind the player keeps their own cards and the
 * faces across readable. The people at the table get the room's light from a
 * probe taken once at the middle of the table, with most of its colour taken
 * out so that skin stays skin.
 *
 * The card table is a pane of clear glass, drawn here with a shader of its own
 * (no second pass over the scene): it mirrors the probe's picture of the room
 * and the lamp's mouth, shows the lamp on its film of dust and finger marks,
 * and darkens where the lamp's shadow of a card, a cup or a hand lies on it.
 *
 * The surfaces the lamp reaches (the chairs, the carpet, the desks and what
 * stands about) carry a normal and a roughness picture: the lamp draws their
 * grain, and polished ones mirror the room as the same probe saw it. One ceiling
 * panel before the beam has a failing tube: its light is baked into a map of its
 * own and faded in and out.
 */

/** Numbers to tune the picture by, without baking again. */
export const ROOM_LOOK = {
  /** Gain on the baked light. */
  baked: 1.0,
  /** Gain on the lamp over the table. */
  key: 1.0,
  /** How strongly the room's own light falls on the people at the table. */
  ambient: 0.7,
  /**
   * How much of the room's colour that light keeps (0 grey, 1 as photographed). The red and blue screens would
   * otherwise paint the faces: skin wants a near-neutral fill, here a cold one against the lamp.
   */
  ambientSaturation: 0.25,
  /** The tint of that light, as linear red, green, blue. */
  ambientTint: [0.86, 0.93, 1.0] as [number, number, number],
  /** A soft, cold light from behind the player's shoulder (candela), so their own cards and the faces across are readable. */
  fill: 1.2,
  /** The faint cone of lit dust under the lamp. */
  cone: 0.12,
  /** The glare of the lit desk lamps. */
  glare: 0.5,
  /** The soft glow around every lit screen. */
  halo: 0.2,
  /** How much of the room mirrors in polished things (desk tops, plastic, glass). */
  sheen: 0.6,
  /** Brightness of the city behind the windows. */
  skyline: 0.9,
  /** The light of the ceiling panel whose tube is failing. */
  flicker: 1.5,
  /** The glow in the mouth of the lamp over the table. */
  flare: 0.6,
  /** The glass table: how strongly it mirrors the room. */
  glassMirror: 1.6,
  /** How brightly the lamp's mouth shows in it. */
  glassLamp: 1.0,
  /** The film of dust and finger marks the lamp lights on it. */
  glassFilm: 2.0,
  /** How dark the lamp's shadows of what stands on it lie on the pane. */
  glassShade: 0.7,
  /**
   * How much of the lamp's light the glass lets down onto laps, legs and floor (as a share of the lamp): a soft pool
   * without shadows. The lamp itself stops at the pane, so no hard disc of light and no shadow of a hand lies on a lap.
   */
  through: 0.3,
  /**
   * How much darker the lamp is towards the player's own seat (0 not at all, 1 black at the middle of the patch):
   * the cards and hands held right under the eye would otherwise be the brightest thing in every picture.
   */
  ownShade: 0.7,
  /**
   * A cold light from the window side (candela): from high on the beam ahead of the player, down onto the table.
   * It draws the tops and far edges of heads and shoulders out of the dark; faces turned to the table get none.
   */
  rim: 3.5,
  /** What the table throws back up into the faces (candela): weak, cold-neutral, from just under the glass. */
  bounce: 0.28,
  /** How much of the office's glass shows: its smoke and its frosted band (0 leaves the frames empty). */
  officeGlass: 1.0,
  /** Rain running down the windows: how far it bends and blurs the city's lights (0 for a dry night). */
  rain: 1.0,
  /** The soft glow under the ceiling panels that are on. */
  troffer: 0.45,
};

interface RoomInfo {
  lightmapPeak: number;
  tints: Record<string, [number, number, number]>;
  surfaces: Record<string, [number, number]>;
  screenGlow: Record<string, [number, number, number]>;
  key: { candela: number; color: [number, number, number]; angle: number; penumbra: number; height: number };
  /** The rim of the shade of the lamp over the table. */
  lampLow: number;
  /** The middle of its bulb. */
  lampBulb?: number;
  /** Half the width of its shade. */
  lampRadius?: number;
  /** The glass top of the table: the height of its upper face, its thickness, its radius. */
  glass?: { top: number; thick: number; radius: number };
  /** Where the lit desk lamps' bulbs are. */
  glare?: [number, number, number][];
  /** The light on the camera under the beam. */
  camera?: [number, number, number];
  /** The ceiling panels that are on. */
  troffers?: [number, number, number][];
  /** The panel with the failing tube: where it is, and the scale of its own lightmap. */
  flicker?: { peak: number; position: [number, number, number] };
}

const MODEL = '/models/room/room.glb';
const INFO = '/models/room/room.json';
const LIGHTMAP = '/textures/room/lightmap.webp';
const FLICKER = '/textures/room/flicker.webp';
/** A ceiling panel's own colour: its tubes burn out to white, the sheet between them stays a cold blue-white. */
const TUBE = new THREE.Color(1.5, 1.6, 1.75);

/**
 * three's `lights_fragment_maps` for the room's baked surfaces: the failing tube's own lightmap is added to the
 * baked light, the probe's diffuse light is left out (the lightmap already holds it), and what a surface mirrors
 * of the room fades where the baked light says it is tucked away under or behind something. Matt surfaces
 * (ROOM_MATT: carpet, felt, cloth) mirror nothing and skip the probe altogether.
 */
const ROOM_LIGHT_MAPS = /* glsl */ `
#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity + texture2D( flickerMap, vLightMapUv ).rgb * flickerLevel;
		irradiance += lightMapIrradiance;
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular ) && ! defined( ROOM_MATT )
	#if defined( USE_LIGHTMAP ) && defined( RE_IndirectDiffuse )
		radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * clamp( dot( lightMapTexel.rgb, vec3( 2.0 ) ), 0.0, 1.0 );
	#else
		radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
#endif
`;

const GLASS_VERTEX = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
varying vec3 vWorld;
varying vec2 vPane;
void main() {
	#include <beginnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <project_vertex>
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	vWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
	vPane = uv;
}`;

/**
 * The pane, drawn over what is under it: its colour is added whole and what is behind keeps one minus alpha
 * (ONE, ONE_MINUS_SRC_ALPHA), so the reflections do not fade with the glass's own faint opacity.
 */
const GLASS_FRAGMENT = /* glsl */ `
uniform samplerCube roomCube;
uniform sampler2D smudgeMap;
uniform vec3 keyAt;
uniform vec3 keyLight;
uniform vec2 keyCone;
uniform vec3 mouth;
uniform vec3 mouthTint;
uniform vec4 pane;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
varying vec3 vWorld;
varying vec2 vPane;

const vec2 RING[ 8 ] = vec2[ 8 ]( vec2( 1.0, 0.0 ), vec2( 0.35, 0.35 ), vec2( 0.0, 1.0 ), vec2( -0.35, 0.35 ), vec2( -1.0, 0.0 ), vec2( -0.35, -0.35 ), vec2( 0.0, -1.0 ), vec2( 0.35, -0.35 ) );

// How much of the lamp reaches this point of the pane (1 all, 0 none): its shadow map read over a finger's width,
// so that a card lying on the glass has a soft dark line round it and a cup a soft shadow beside it.
float lampReaches() {
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
		vec3 at = vSpotLightCoord[ 0 ].xyz / vSpotLightCoord[ 0 ].w;
		at.z += spotLightShadows[ 0 ].shadowBias;
		if ( at.x <= 0.0 || at.x >= 1.0 || at.y <= 0.0 || at.y >= 1.0 || at.z >= 1.0 ) return 1.0;
		float turn = 6.2832 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
		mat2 spin = mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) );
		float open = 2.0 * texture2DCompare( spotShadowMap[ 0 ], at.xy, at.z );
		float looks = 2.0;
		int stride = int( spotLightShadows[ 0 ].shadowRadius + 0.5 );
		for ( int i = 0; i < 8; i += stride ) {
			open += texture2DCompare( spotShadowMap[ 0 ], at.xy + spin * RING[ i ] * 0.008, at.z );
			looks += 1.0;
		}
		return open / looks;
	#else
		return 1.0;
	#endif
}

void main() {
	vec3 view = normalize( cameraPosition - vWorld );
	float steep = clamp( view.y, 0.0, 1.0 );
	float fresnel = 0.05 + 0.95 * pow( 1.0 - steep, 5.0 );
	vec4 smudge = texture2D( smudgeMap, vPane );
	// the room in the glass, softer where it is greasy
	vec3 bounce = vec3( - view.x, view.y, - view.z );
	vec3 room = textureCube( roomCube, bounce, smudge.r * 3.5 ).rgb;
	// the lamp's mouth in the glass
	vec2 met = vWorld.xz + bounce.xz * ( ( mouth.x - vWorld.y ) / max( bounce.y, 0.001 ) );
	float blur = mouth.y * ( 0.22 + 1.5 * smudge.r );
	float lamp = 1.0 - smoothstep( mouth.y * 0.8 - blur, mouth.y * 0.8 + blur, length( met ) );
	// the lamp on the film of dust and finger marks, and the shadow of what stands on the pane
	vec3 toLamp = keyAt - vWorld;
	float far = length( toLamp );
	float down = toLamp.y / far;
	float within = smoothstep( keyCone.x, keyCone.y, down );
	vec3 falls = keyLight * ( within * down / ( far * far ) );
	float open = lampReaches();
	float film = pane.y * ( 0.012 + 0.07 * smudge.g + 0.1 * smudge.r );
	// the polished edge seen through the top: a green line that takes the lamp's light
	float rim = smoothstep( 0.982, 0.99, length( vWorld.xz ) / pane.w );
	vec3 colour = room * fresnel * pane.x
		+ mouthTint * ( lamp * mouth.z * min( fresnel * 20.0, 3.0 ) )
		+ falls * open * film * RECIPROCAL_PI * vec3( 0.92, 0.97, 1.0 )
		+ falls * rim * vec3( 0.012, 0.04, 0.035 );
	float alpha = 0.05 + 2.0 * film + ( 1.0 - open ) * pane.z * within + 0.3 * rim;
	gl_FragColor = vec4( colour, clamp( alpha, 0.0, 0.9 ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`;

/** A stable pseudo-random number between 0 and 1 for a whole number. */
function hash(n: number): number {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

/** How brightly a failing tube burns at a moment: steady for seconds, then a stutter, now and then out altogether. */
function tubeLevel(time: number): number {
  const spell = hash(Math.floor(time / 0.8));
  if (spell > 0.955) return 0.05;
  if (spell < 0.13) {
    const blink = hash(Math.floor(time / 0.05) + 71.3);
    return blink < 0.45 ? 0.06 + 0.3 * blink : 0.7 + 0.3 * blink;
  }
  return 0.96 + 0.04 * Math.sin(time * 37);
}
/** A failing tube between two stutters (see `tubeLevel`). */
const STEADY = 0.96;

/**
 * three's `map_fragment` for the city behind the windows on a wet night: two layers of runs slide down the glass at
 * their own speeds and bend the lookup sideways; where water sits, the lights behind it blur and gain a little.
 */
const RAIN_MAP = /* glsl */ `
#ifdef USE_MAP
	vec2 rainA = texture2D( rainMap, vRain * vec2( 0.9, 0.45 ) + vec2( 0.0, rainTime * 0.045 ) ).rg;
	vec2 rainB = texture2D( rainMap, vRain * vec2( 1.7, 0.8 ) + vec2( 0.37, rainTime * 0.11 ) ).rg;
	float wet = max( rainA.g, rainB.g * 0.7 ) * rainLevel;
	vec2 bend = vec2( ( rainA.r - 0.5 ) + ( rainB.r - 0.5 ) * 0.6, wet * 0.5 ) * 0.007 * rainLevel;
	vec4 sampledDiffuseColor = texture2D( map, vMapUv + bend, 0.7 * rainLevel + wet * 2.2 );
	diffuseColor *= sampledDiffuseColor;
	diffuseColor.rgb *= 1.0 + wet * 0.3;
#endif
`;

/** Water on a window, a tile that repeats: red is which way it bends what is behind (half is not at all), green how wet. */
function rainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const c = canvas.getContext('2d', KEPT)!;
  c.fillStyle = 'rgb(128, 0, 0)';
  c.fillRect(0, 0, 256, 512);
  let state = 77;
  const random = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const bead = (x: number, y: number, r: number, wet: number): void => {
    for (const lift of [-512, 0, 512]) {
      for (const side of [-256, 0, 256]) {
        c.fillStyle = `rgb(60, ${wet}, 0)`;
        c.beginPath();
        c.arc(x + side, y + lift, r, Math.PI / 2, Math.PI * 1.5);
        c.fill();
        c.fillStyle = `rgb(196, ${wet}, 0)`;
        c.beginPath();
        c.arc(x + side, y + lift, r, -Math.PI / 2, Math.PI / 2);
        c.fill();
      }
    }
  };
  // runs: a wavering line of water with a drop at its foot
  c.lineCap = 'round';
  for (let i = 0; i < 26; i += 1) {
    let x = random() * 256;
    const top = random() * 512;
    const length = 50 + random() * 330;
    const wide = 1.5 + random() * 2;
    for (const [shift, red] of [[-wide / 2, 76], [wide / 2, 180]] as const) {
      for (const lift of [-512, 0, 512]) {
        let px = x;
        c.strokeStyle = `rgb(${red}, 170, 0)`;
        c.lineWidth = wide;
        c.beginPath();
        c.moveTo(px + shift, top + lift);
        let wander = state;
        for (let y = 12; y <= length; y += 12) {
          wander = (wander * 1103515245 + 12345) >>> 0;
          px += ((wander >>> 16) / 65536 - 0.5) * 3;
          c.lineTo(px + shift, top + y + lift);
        }
        c.stroke();
        if (lift === 0 && shift > 0) x = px;
      }
    }
    bead(((x % 256) + 256) % 256, (top + length) % 512, wide + 2.5, 255);
  }
  // beads that have not started to run
  for (let i = 0; i < 150; i += 1) bead(random() * 256, random() * 512, 1 + random() * 2.2, 150);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Width over height the skyline sheets were modelled for. */
const SKYLINE_ASPECT = 4;

function glowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d', KEPT)!;
  const gradient = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gradient.addColorStop(0.6, 'rgba(255,255,255,0.13)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = gradient;
  c.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** What a night's hands leave on a glass table: grease in red (finger marks, the heel of a hand, a sleeve's arc), dust in green. */
function smudgeTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d', KEPT)!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, size, size);
  c.globalCompositeOperation = 'lighter';
  let n = 0;
  const next = (): number => hash((n += 1) * 1.37 + 5.1);
  const blot = (x: number, y: number, rx: number, ry: number, turn: number, color: string, core = 0.5): void => {
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    c.scale(1, ry / rx);
    const soft = c.createRadialGradient(0, 0, 0, 0, 0, rx);
    soft.addColorStop(0, color);
    soft.addColorStop(core, color);
    soft.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = soft;
    c.beginPath();
    c.arc(0, 0, rx, 0, Math.PI * 2);
    c.fill();
    c.restore();
  };
  // dust: fine specks (a millimetre each), and patches where it lies thicker
  for (let i = 0; i < 5200; i += 1) {
    c.fillStyle = `rgba(0,255,0,${(0.08 + 0.5 * next() * next()).toFixed(2)})`;
    c.fillRect(next() * size, next() * size, 1, 1);
  }
  for (let i = 0; i < 60; i += 1) blot(next() * size, next() * size, 50 + 130 * next(), 36 + 100 * next(), next() * 3, `rgba(0,255,0,${(0.04 + 0.1 * next()).toFixed(2)})`, 0.2);
  // grease: where hands rest and reach, a few finger marks at a time, no two groups alike
  for (let i = 0; i < 30; i += 1) {
    const angle = next() * Math.PI * 2;
    const out = size * (0.16 + 0.3 * Math.sqrt(next()));
    const x = size / 2 + Math.cos(angle) * out;
    const y = size / 2 + Math.sin(angle) * out;
    const fingers = 1 + Math.floor(next() * 4);
    const lean = angle + Math.PI / 2 + (next() - 0.5) * 1.2;
    for (let k = 0; k < fingers; k += 1) {
      const across = (k - (fingers - 1) / 2) * (15 + 5 * next());
      const along = (next() - 0.5) * 16;
      blot(
        x - Math.sin(lean) * across + Math.cos(lean) * along,
        y + Math.cos(lean) * across + Math.sin(lean) * along,
        4.4 + 1.6 * next(),
        6.2 + 2.2 * next(),
        lean + (next() - 0.5) * 0.5,
        `rgba(255,0,0,${(0.1 + 0.3 * next()).toFixed(2)})`,
        0.45,
      );
    }
    if (next() < 0.35) blot(x + Math.cos(angle) * 40, y + Math.sin(angle) * 40, 22 + 12 * next(), 36 + 16 * next(), angle + Math.PI / 2, `rgba(255,0,0,${(0.04 + 0.05 * next()).toFixed(2)})`, 0.3);
  }
  // where somebody wiped it with a sleeve
  c.lineCap = 'round';
  for (let i = 0; i < 6; i += 1) {
    c.strokeStyle = `rgba(255,0,0,${(0.02 + 0.03 * next()).toFixed(3)})`;
    c.lineWidth = 40 + 60 * next();
    c.beginPath();
    c.arc(size * (0.2 + 0.6 * next()), size * (0.2 + 0.6 * next()), size * (0.14 + 0.22 * next()), next() * 6, next() * 6 + 0.9 + next());
    c.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** The room's files. (index.html asks for the same ones as soon as the page opens.) */
const fetchRoom = () =>
  Promise.all([
    loadGltf(MODEL),
    fetch(INFO).then((response) => response.json() as Promise<RoomInfo>),
    new THREE.TextureLoader().loadAsync(LIGHTMAP),
    new THREE.TextureLoader().loadAsync(FLICKER).catch(() => null),
  ]);

export class Room {
  readonly group = new THREE.Group();
  readonly content: RoomContent = createRoomContent();
  /** The lamp over the card table: the only light that casts shadows. */
  readonly key = new THREE.SpotLight(0xffe2c6, 7, 7, 0.75, 0.55, 2);
  /** Resolves when the room's files are here (or will not come). */
  readonly fetched: Promise<unknown>;
  /** Resolves when the room is loaded and built. */
  readonly ready: Promise<void>;

  private stale = false;
  private bakedPeak = 1;
  private keyCandela = 7;
  /**
   * What the light probe leaves: the people's light, and the room as polished things mirror it. Black, but in place and of
   * the size they will have, before it is taken: every shader is made for them from the start.
   */
  private environment = probeTarget(128);
  private mirror = probeTarget(256);
  private readonly sharp: THREE.PMREMGenerator;
  private readonly soft: THREE.PMREMGenerator;
  private readonly softener = makeSoftener();
  private halo: THREE.MeshBasicMaterial | null = null;
  private cone: THREE.ShaderMaterial | null = null;
  private flare: THREE.SpriteMaterial | null = null;
  /** The glass top of the table, and the probe's picture of the room that it mirrors. */
  private glass: THREE.ShaderMaterial | null = null;
  private readonly roomCube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  /** in its place while it is being taken */
  private readonly nothing = new THREE.WebGLCubeRenderTarget(1);
  private glassRadius = 0.56;
  /**
   * A cool rim from the window side, and the table's weak bounce up into the faces: both without shadows. This and the
   * fill are nearly grey: beside the lamp's orange that already reads as cold, and any bluer they turn whatever lies in
   * the lamp's shadow (a shirt front under a chin) into a patch of navy blue.
   */
  readonly rim = new THREE.SpotLight(0xd3def2, ROOM_LOOK.rim, 8, 0.5, 0.7, 2);
  readonly bounce = new THREE.SpotLight(0xdde6f2, ROOM_LOOK.bounce, 2.4, 1.25, 0.5, 2);
  private readonly cookie = document.createElement('canvas');
  private cookieShade = -1;
  /** The lamp's light below the glass: from the lamp's own place, narrow, soft-edged, shadowless. */
  readonly through = new THREE.SpotLight(0xffe2c6, 0, 7, 0.44, 0.9, 2);
  /**
   * Kept out of the probe: what shines by itself to stand for the lamp (lens, baffle, glow, haze), since the lamp's
   * light is already a light, and the glass table, which mirrors the probe.
   */
  private readonly lampShow: THREE.Object3D[] = [];
  /** Of those, only what goes dark with the lamp (lens, baffle, glow, haze): for whoever turns the lamp down. */
  readonly lampGlow: THREE.Object3D[] = [];
  private glare: THREE.PointsMaterial | null = null;
  private skylineMaterial: THREE.MeshBasicMaterial | null = null;
  private officeGlass: THREE.MeshBasicMaterial | null = null;
  private cameraLed: THREE.MeshBasicMaterial | null = null;
  private cameraGlow: THREE.SpriteMaterial | null = null;
  private readonly rainTime = { value: 0 };
  private readonly rainLevel = { value: ROOM_LOOK.rain };
  /** Soft and near neutral, from behind the player: reaches the cards in their hand and the faces across, not the far room. */
  readonly fill = new THREE.SpotLight(0xeceaf0, ROOM_LOOK.fill, 4.4, 0.8, 0.85, 2);
  /** The surfaces that mirror the room, each with how much of it (1 polished, 0 matt). */
  private readonly gloss = new Map<THREE.MeshStandardMaterial, number>();
  private readonly bakedMaterials: (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[] = [];
  /** The failing tube: its lightmap and its level now, shared by every baked surface's shader. */
  private readonly flickerMap: { value: THREE.Texture } = { value: new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1) };
  private readonly flickerLevel = { value: 0 };
  private flickerPeak = 0;
  private flickerPanel: THREE.MeshBasicMaterial | null = null;
  private flickerHalo: THREE.SpriteMaterial | null = null;
  private trofferHalo: THREE.SpriteMaterial | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    tableHeight: number,
    private readonly renderer: THREE.WebGLRenderer,
  ) {
    this.group.name = 'room';
    scene.add(this.group);
    this.sharp = new THREE.PMREMGenerator(renderer);
    this.soft = new THREE.PMREMGenerator(renderer);
    for (const target of [this.environment, this.mirror, this.roomCube, this.nothing]) renderer.initRenderTarget(target);
    scene.environment = this.environment.texture;
    scene.environmentIntensity = ROOM_LOOK.ambient;

    const key = this.key;
    key.position.set(0, 2.25, 0);
    key.target.position.set(0, tableHeight, 0);
    key.castShadow = true;
    // The shadow map covers a little less than the lamp's cone: the table and the people at it. Its texels are
    // about half a millimetre at the player's hands, a pixel or less in the first-person view, so the edge of a
    // shadow on the palm is a line and not a staircase.
    key.shadow.mapSize.set(4096, 4096);
    // The lamp is dimmer towards the player's own seat (see ROOM_LOOK.ownShade): a picture laid over its cone.
    this.cookie.width = 256;
    this.cookie.height = 256;
    key.map = new THREE.CanvasTexture(this.cookie);
    key.map.colorSpace = THREE.NoColorSpace;
    key.shadow.focus = 0.9;
    key.shadow.camera.near = 0.25;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.005;
    // a fifth gets through: what a lit chest and the table throw back. At full strength a collar beside a lit neck goes black
    key.shadow.intensity = 0.8;
    softenShadows(key);
    scene.add(key, key.target);
    this.through.position.copy(key.position);
    this.through.target = key.target;
    scene.add(this.through);
    this.fill.position.set(0, 1.9, -1.5);
    this.fill.target.position.set(0, 0.95, 0.15);
    scene.add(this.fill, this.fill.target);
    this.rim.position.set(0, 2.45, 3.3);
    this.rim.target.position.set(0, 1.1, 0);
    this.bounce.position.set(0, tableHeight - 0.02, 0);
    this.bounce.target.position.set(0, tableHeight + 1, 0);
    scene.add(this.rim, this.rim.target, this.bounce, this.bounce.target);

    const files = fetchRoom();
    this.fetched = files.catch(() => undefined);
    this.ready = this.build(files).catch((error) => {
      console.error('room: could not load', error);
    });
    // for tuning from the console and from the capture scripts
    (window as unknown as { __room: Room }).__room = this;
  }

  /** The tuning numbers, live: change them and call `applyLook()`. */
  readonly look = ROOM_LOOK;

  applyLook(): void {
    const look = this.look;
    const gain = Math.PI * this.bakedPeak * look.baked;
    for (const material of this.bakedMaterials) material.lightMapIntensity = gain;
    this.key.intensity = this.keyCandela * look.key;
    this.through.intensity = this.glass ? this.keyCandela * look.key * look.through : 0;
    this.fill.intensity = look.fill;
    this.rim.intensity = look.rim;
    this.bounce.intensity = look.bounce * look.key;
    if (look.ownShade !== this.cookieShade) this.drawCookie(look.ownShade);
    if (this.cone) this.cone.uniforms.strength.value = look.cone;
    if (this.flare) this.flare.opacity = look.flare;
    if (this.glare) this.glare.opacity = look.glare;
    if (this.halo) this.halo.opacity = look.halo;
    if (this.skylineMaterial) this.skylineMaterial.color.setScalar(look.skyline);
    if (this.officeGlass) this.officeGlass.opacity = look.officeGlass;
    this.rainLevel.value = look.rain;
    if (this.trofferHalo) this.trofferHalo.opacity = look.troffer;
    this.scene.environmentIntensity = look.ambient;
    for (const [material, gloss] of this.gloss) material.envMapIntensity = look.sheen * gloss;
  }

  /** Take the light probe again (after changing the look), with the next picture. */
  reprobe(): void {
    this.stale = true;
  }

  /** Call once a frame. */
  update(time: number, wall = time): void {
    this.content.update(time, wall);
    if (this.stale) {
      this.stale = false;
      this.takeProbe();
    }
    this.burn(tubeLevel(time));
    // the camera's light is on, with a short dip every few seconds: it is recording
    const lens = time % 2.4 < 0.16 ? 0.2 : 1;
    if (this.cameraLed) this.cameraLed.color.setRGB(1.8 * lens, 0.1 * lens, 0.06 * lens);
    if (this.cameraGlow) this.cameraGlow.opacity = 0.9 * lens;
    this.rainTime.value = time;
    if (this.glass) {
      const { key, look } = this;
      const uniforms = this.glass.uniforms;
      uniforms.keyAt.value.copy(key.position);
      uniforms.keyLight.value.set(key.color.r, key.color.g, key.color.b).multiplyScalar(key.intensity);
      uniforms.keyCone.value.set(Math.cos(key.angle), Math.cos(key.angle * (1 - key.penumbra)));
      uniforms.pane.value.set(look.glassMirror, look.glassFilm, look.glassShade, this.glassRadius);
      uniforms.mouth.value.z = look.glassLamp * look.key;
    }
  }

  /** How brightly the failing tube burns. */
  private burn(tube: number): void {
    this.flickerLevel.value = Math.PI * this.flickerPeak * this.look.flicker * tube;
    // a tube on its way out gives well under half of what a good one does
    if (this.flickerPanel) this.flickerPanel.color.copy(TUBE).multiplyScalar(0.04 + 0.38 * tube);
    if (this.flickerHalo) this.flickerHalo.opacity = this.look.troffer * 0.6 * tube;
  }

  private async build(files: ReturnType<typeof fetchRoom>): Promise<void> {
    const [gltf, info, lightmap, flicker] = await files;
    for (const map of [lightmap, flicker]) {
      if (!map) continue;
      map.flipY = false;
      map.channel = 1;
      map.colorSpace = THREE.SRGBColorSpace;
      map.generateMipmaps = false;
      map.minFilter = THREE.LinearFilter;
      map.needsUpdate = true;
    }
    if (flicker && info.flicker) {
      this.flickerMap.value = flicker;
      this.flickerPeak = info.flicker.peak;
    }
    this.bakedPeak = info.lightmapPeak;
    this.keyCandela = info.key.candela;
    const bakedGain = Math.PI * info.lightmapPeak * ROOM_LOOK.baked;

    const key = this.key;
    key.color.setRGB(info.key.color[0], info.key.color[1], info.key.color[2]);
    key.angle = info.key.angle;
    key.penumbra = info.key.penumbra;
    key.position.y = info.key.height;
    this.through.position.copy(key.position);
    this.through.color.copy(key.color);

    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const anchors = new Map<string, THREE.Object3D>();
    const meshes: THREE.Mesh[] = [];
    root.traverse((node) => {
      if (node.name.startsWith('anchor_')) anchors.set(node.name.slice(7), node);
      if ((node as THREE.Mesh).isMesh) meshes.push(node as THREE.Mesh);
    });

    const owner = (mesh: THREE.Mesh): string => {
      let node: THREE.Object3D | null = mesh;
      while (node && node.parent !== root) node = node.parent;
      return node?.name ?? '';
    };
    const lit = (color: THREE.ColorRepresentation, map: THREE.Texture | null = null): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, map });
    // every baked surface takes the lightmap, and the failing tube's map on top of it
    const lightRoom = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
      shader.uniforms.flickerMap = this.flickerMap;
      shader.uniforms.flickerLevel = this.flickerLevel;
      shader.fragmentShader = `uniform sampler2D flickerMap;\nuniform float flickerLevel;\n${shader.fragmentShader.replace('#include <lights_fragment_maps>', ROOM_LIGHT_MAPS)}`;
    };
    const relit = <T extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>(material: T): T => {
      material.lightMap = lightmap;
      material.lightMapIntensity = bakedGain;
      material.onBeforeCompile = lightRoom;
      this.bakedMaterials.push(material);
      return material;
    };
    const converted = new Map<THREE.Material, THREE.Material>();
    const baked = (source: THREE.MeshStandardMaterial): THREE.Material => {
      const known = converted.get(source);
      if (known) return known;
      let out: THREE.Material;
      const name = source.name;
      if (name === 'troffer_on' || name === 'troffer_glow') out = lit(TUBE, name === 'troffer_glow' ? source.map : null);
      else if (name === 'troffer_flicker') out = this.flickerPanel = lit(TUBE.clone(), source.map);
      else if (name === 'linear_glow') out = lit(TUBE.clone().multiplyScalar(0.7));
      else if (name === 'linear_flicker_glow') out = this.flickerPanel = lit(TUBE.clone());
      else if (name === 'fridge_glow') out = lit(new THREE.Color(0.42, 0.5, 0.66));
      else if (name === 'phone_glow') out = lit(new THREE.Color(0.8, 0.9, 1.05));
      else if (name === 'camera_led_glow') out = this.cameraLed = lit(new THREE.Color(1.8, 0.1, 0.06));
      else if (name === 'lamp_glow') out = lit(0xffdfae);
      else if (name === 'desk_glow') out = lit(0xffe3bd);
      else if (name === 'washer_glow') out = lit(new THREE.Color(0.6, 0.69, 0.85));
      else if (name === 'decals_glow' || name === 'decals2_glow') out = lit(new THREE.Color(0.85, 0.85, 0.85), source.map);
      else {
        const tint = info.tints[name];
        if (tint) source.color.setRGB(tint[0], tint[1], tint[2]);
        const cut = source.transparent || source.alphaTest > 0;
        const declared = info.surfaces[name];
        const rough = name === 'atlas_sheen' ? 0.42 : name === 'atlas_matte' ? 0.8 : (declared?.[0] ?? source.roughness);
        if (source.normalMap || source.roughnessMap || rough < 0.5) {
          // the lamp draws its grain; polished, it mirrors the room
          source.metalness = declared?.[1] ?? 0;
          source.metalnessMap = null;
          if (!source.roughnessMap) source.roughness = rough;
          source.envMapIntensity = 0;
          const gloss = Math.min(1, Math.max(0, (0.9 - rough) / 0.35));
          if (gloss > 0) this.gloss.set(source, gloss);
          else source.defines = { ...source.defines, ROOM_MATT: '' };
          out = relit(source);
        } else {
          out = relit(new THREE.MeshLambertMaterial({ name, color: source.color, map: source.map, side: source.side }));
        }
        if (cut) {
          out.transparent = false;
          out.alphaTest = 0.5;
          out.depthWrite = true;
          out.side = THREE.DoubleSide;
        } else {
          // everything solid is closed: its back faces are never seen
          out.side = THREE.FrontSide;
        }
      }
      converted.set(source, out);
      return out;
    };

    const glow = new THREE.Color();
    const halo: { kind: string; mesh: THREE.Mesh }[] = [];
    for (const mesh of meshes) {
      const part = owner(mesh);
      const source = mesh.material as THREE.MeshStandardMaterial;
      if (part.startsWith('screens_')) {
        const kind = part.slice(8) as ScreenKind;
        flipV(mesh.geometry, 1);
        mesh.material = this.content.screen(kind);
        halo.push({ kind, mesh });
      } else if (part.startsWith('skyline_')) {
        flipV(mesh.geometry, SKYLINE_ASPECT / this.content.skylineAspect);
        if (!this.skylineMaterial) {
          const material = new THREE.MeshBasicMaterial({ map: this.content.skyline, color: new THREE.Color().setScalar(ROOM_LOOK.skyline), toneMapped: false });
          const rainMap = rainTexture();
          material.onBeforeCompile = (shader) => {
            shader.uniforms.rainMap = { value: rainMap };
            shader.uniforms.rainTime = this.rainTime;
            shader.uniforms.rainLevel = this.rainLevel;
            // the sheets stand along x and along z: across the glass is whichever of the two changes
            shader.vertexShader = `varying vec2 vRain;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvRain = vec2( position.x + position.z, position.y );')}`;
            shader.fragmentShader = `uniform sampler2D rainMap;\nuniform float rainTime;\nuniform float rainLevel;\nvarying vec2 vRain;\n${shader.fragmentShader.replace('#include <map_fragment>', RAIN_MAP)}`;
          };
          this.skylineMaterial = material;
        }
        mesh.material = this.skylineMaterial;
      } else if (part === 'office_glass') {
        // the office's glass: smoke and a frosted band, drawn before everything else that is see-through
        flipV(mesh.geometry, 1);
        this.officeGlass = new THREE.MeshBasicMaterial({
          map: this.content.officeGlass,
          color: new THREE.Color().setScalar(0.6),
          // it mirrors the room faintly (the probe's picture, set when the probe is taken)
          combine: THREE.AddOperation,
          reflectivity: 0.3,
          envMap: this.roomCube.texture,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
          opacity: ROOM_LOOK.officeGlass,
        });
        mesh.material = this.officeGlass;
        mesh.renderOrder = -2;
      } else if (part === 'casters') {
        // stands in for the table and chairs in the lamp's shadow, so the whole room is not drawn into it
        mesh.material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
        mesh.castShadow = true;
      } else if (part === 'glass') {
        if (source.name === 'table_glass') {
          this.glassRadius = info.glass?.radius ?? this.glassRadius;
          this.glass = new THREE.ShaderMaterial({
            uniforms: {
              ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
              roomCube: { value: this.roomCube.texture },
              smudgeMap: { value: smudgeTexture() },
              keyAt: { value: new THREE.Vector3() },
              keyLight: { value: new THREE.Vector3() },
              keyCone: { value: new THREE.Vector2(0.8, 0.9) },
              // the lamp's mouth: its height, its radius, how brightly it shows
              mouth: { value: new THREE.Vector3(info.lampLow, info.lampRadius ?? 0.07, 1) },
              mouthTint: { value: new THREE.Color(1.0, 0.86, 0.7) },
              // mirror, film, shade, the pane's radius
              pane: { value: new THREE.Vector4(1, 0.5, 0.3, this.glassRadius) },
            },
            vertexShader: GLASS_VERTEX,
            fragmentShader: GLASS_FRAGMENT,
            lights: true,
            transparent: true,
            depthWrite: false,
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
          });
          mesh.material = this.glass;
          // it takes the lamp's shadows; it is drawn before everything else that is see-through (lenses, glows, the haze)
          mesh.receiveShadow = true;
          mesh.renderOrder = -1;
          // In the lamp's shadow the pane is a solid table, a hand's width wider than it is: below it there is only
          // the soft light of `through`. It lies inside the glass, under the face that takes the shadows.
          const shade = new THREE.Mesh(
            new THREE.CircleGeometry(this.glassRadius + 0.1, 48).rotateX(-Math.PI / 2).translate(0, (info.glass?.top ?? this.key.target.position.y) - 0.002, 0),
            new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }),
          );
          shade.name = 'glass-shade';
          shade.castShadow = true;
          this.group.add(shade);
        } else {
          // the polished edge: bottle green, a little of its own light where the lamp runs through the pane
          const edge = new THREE.MeshStandardMaterial({ color: 0x1f5f56, emissive: 0x08211e, roughness: 0.12, metalness: 0 });
          this.gloss.set(edge, 2.5);
          mesh.material = edge;
        }
        this.lampShow.push(mesh);
      } else if (part === 'lamp') {
        // the lens and the baffle below it shine by themselves; the black tube takes the room's light
        if (source.name === 'lamp_glow') {
          mesh.material = lit(new THREE.Color(2.0, 1.75, 1.4));
          this.lampShow.push(mesh);
          this.lampGlow.push(mesh);
        } else if (source.name === 'lamp_inner') {
          mesh.material = lit(new THREE.Color(0.25, 0.19, 0.13));
          this.lampShow.push(mesh);
          this.lampGlow.push(mesh);
        } else {
          source.metalness = info.surfaces[source.name]?.[1] ?? 0;
          source.roughness = info.surfaces[source.name]?.[0] ?? 0.5;
          // The tube is left out of the probe too: with the lens gone the probe would look up into it, at the lamp's
          // own glare on its inside, and the glass table would mirror that as a ring.
          this.lampShow.push(mesh);
        }
      } else {
        mesh.material = baked(source);
        mesh.receiveShadow = true;
      }
    }
    this.group.add(root);
    this.group.add(this.buildHalo(halo, info, glow));

    // the lamp's own glare, the dust it lights, and the glare of the desk lamps
    const soft = glowTexture();
    // The glow stays close round the bulb: from the player's seat the lamp is 0.7 m away, and anything wider than a
    // hand's breadth there lies over the clock and the banners behind it.
    this.flare = new THREE.SpriteMaterial({ map: soft, color: 0xffd4a8, blending: THREE.AdditiveBlending, depthWrite: false, opacity: ROOM_LOOK.flare });
    const flare = new THREE.Sprite(this.flare);
    flare.scale.setScalar(0.15);
    flare.position.set(0, info.lampBulb ?? info.lampLow + 0.05, 0);
    this.group.add(flare);
    this.lampShow.push(flare);
    this.lampGlow.push(flare);
    // the glow under the ceiling panels that are on, and under the one that comes and goes
    const under = (position: [number, number, number], material: THREE.SpriteMaterial, size = 1.7): void => {
      const sprite = new THREE.Sprite(material);
      sprite.scale.setScalar(size);
      sprite.position.set(position[0], position[1] - 0.04, position[2]);
      this.group.add(sprite);
    };
    const haze = (): THREE.SpriteMaterial => new THREE.SpriteMaterial({ map: soft, color: 0xbcd4ff, blending: THREE.AdditiveBlending, depthWrite: false, opacity: ROOM_LOOK.troffer });
    if (info.troffers?.length) {
      this.trofferHalo = haze();
      for (const position of info.troffers) under(position, this.trofferHalo);
    }
    if (info.flicker && this.flickerPanel) {
      this.flickerHalo = haze();
      under(info.flicker.position, this.flickerHalo, 0.9);
    }
    if (info.camera) {
      this.cameraGlow = new THREE.SpriteMaterial({ map: soft, color: 0xff2a1a, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 });
      const led = new THREE.Sprite(this.cameraGlow);
      led.scale.setScalar(0.1);
      led.position.set(info.camera[0], info.camera[1], info.camera[2] - 0.012);
      this.group.add(led);
    }
    const cone = this.buildCone(info.lampLow, key.target.position.y, info.lampRadius ?? 0.3);
    this.group.add(cone);
    this.lampShow.push(cone);
    this.lampGlow.push(cone);
    if (info.glare?.length) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(info.glare.flat(), 3));
      this.glare = new THREE.PointsMaterial({ map: soft, color: 0xffb870, size: 0.5, sizeAttenuation: true, transparent: true, opacity: ROOM_LOOK.glare, blending: THREE.AdditiveBlending, depthWrite: false });
      const points = new THREE.Points(geometry, this.glare);
      points.renderOrder = 2;
      this.group.add(points);
    }

    // the drawn content, hung where the model marks it
    const hang = (object: THREE.Object3D | undefined, slot: string): void => {
      const anchor = anchors.get(slot);
      if (!object) return;
      if (!anchor) {
        object.visible = false;
        return;
      }
      object.position.copy(anchor.position);
      object.quaternion.copy(anchor.quaternion);
      this.group.add(object);
    };
    const content = this.content;
    // the two widest banners go on the beam facing the player, the rest on the walls
    const width = (mesh: THREE.Mesh): number => {
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox!;
      return box.max.x - box.min.x;
    };
    const banners = [...content.banners].sort((a, b) => width(b) - width(a));
    banners.forEach((banner, i) => hang(banner, `banner_${i}`));
    content.posters.forEach((poster, i) => hang(poster, `poster_${i}`));
    hang(content.whiteboard, 'whiteboard');
    hang(content.clock, 'clock');
    hang(content.television, 'television');

    for (const material of this.gloss.keys()) material.envMap = this.mirror.texture;
    this.applyLook();
  }

  /** One mesh of soft additive quads, one in front of each lit screen: bloom without a post-processing pass. */
  private buildHalo(screens: { kind: string; mesh: THREE.Mesh }[], info: RoomInfo, scratch: THREE.Color): THREE.Mesh {
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const centre = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const point = new THREE.Vector3();
    for (const { kind, mesh } of screens) {
      const position = mesh.geometry.getAttribute('position');
      const uv = mesh.geometry.getAttribute('uv');
      const index = mesh.geometry.getIndex();
      const glow = info.screenGlow[kind] ?? [0.5, 0.5, 0.5];
      const peak = Math.max(glow[0], glow[1], glow[2], 0.001);
      scratch.setRGB(glow[0] / peak, glow[1] / peak, glow[2] / peak).multiplyScalar(0.35 + 0.65 * Math.min(1, peak));
      // every screen is two triangles on four vertices: gather the vertices that share triangles
      const parent = Array.from({ length: position.count }, (_, i) => i);
      const find = (i: number): number => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]];
        return i;
      };
      const count = index ? index.count : position.count;
      const at = (i: number): number => (index ? index.getX(i) : i);
      for (let i = 0; i + 2 < count; i += 3) {
        parent[find(at(i + 1))] = find(at(i));
        parent[find(at(i + 2))] = find(at(i));
      }
      const quads = new Map<number, number[]>();
      for (let i = 0; i < position.count; i += 1) {
        const group = find(i);
        const list = quads.get(group) ?? [];
        list.push(i);
        quads.set(group, list);
      }
      for (const vertices of quads.values()) {
        if (vertices.length !== 4) continue;
        for (const vertex of vertices) {
          const slot = (uv.getX(vertex) > 0.5 ? 1 : 0) + (uv.getY(vertex) > 0.5 ? 2 : 0); // 0 bottom-left, 1 bottom-right, 2 top-left, 3 top-right
          corner[slot].fromBufferAttribute(position, vertex).applyMatrix4(mesh.matrixWorld);
        }
        centre.copy(corner[0]).add(corner[1]).add(corner[2]).add(corner[3]).multiplyScalar(0.25);
        right.subVectors(corner[1], corner[0]).multiplyScalar(0.5);
        up.subVectors(corner[2], corner[0]).multiplyScalar(0.5);
        normal.crossVectors(right, up).normalize();
        const base = positions.length / 3;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          point.copy(centre).addScaledVector(right, sx * 2.1).addScaledVector(up, sy * 2.6).addScaledVector(normal, 0.02);
          positions.push(point.x, point.y, point.z);
          uvs.push((sx + 1) / 2, (sy + 1) / 2);
          colors.push(scratch.r, scratch.g, scratch.b);
        }
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    const material = new THREE.MeshBasicMaterial({
      map: glowTexture(),
      vertexColors: true,
      transparent: true,
      opacity: ROOM_LOOK.halo,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.halo = material;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'screen-halo';
    mesh.renderOrder = 2;
    return mesh;
  }

  /** A cone of faintly lit air from the shade to the table: brightest seen face-on, gone at its outline, so it has no edge. */
  private buildCone(top: number, bottom: number, radius: number): THREE.Mesh {
    const height = top - bottom - 0.02;
    const geometry = new THREE.CylinderGeometry(radius, 0.6, height, 40, 1, true);
    geometry.translate(0, bottom + 0.02 + height / 2, 0);
    this.cone = new THREE.ShaderMaterial({
      uniforms: { strength: { value: ROOM_LOOK.cone }, tint: { value: new THREE.Color(0xffdcb8) }, low: { value: bottom }, high: { value: top } },
      vertexShader: /* glsl */ `
        varying vec3 vNormal;
        varying vec3 vView;
        varying float vHeight;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vNormal = normalize(mat3(modelMatrix) * normal);
          vView = cameraPosition - world.xyz;
          vHeight = world.y;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform float strength;
        uniform vec3 tint;
        uniform float low;
        uniform float high;
        varying vec3 vNormal;
        varying vec3 vView;
        varying float vHeight;
        void main() {
          float facing = abs(dot(normalize(vNormal), normalize(vView)));
          float along = clamp((vHeight - low) / (high - low), 0.0, 1.0);
          float fade = smoothstep(0.0, 0.25, along) * (0.35 + 0.65 * along * along);
          gl_FragColor = vec4(tint * strength * fade * facing * facing, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, this.cone);
    mesh.name = 'lamp-cone';
    mesh.renderOrder = 3;
    return mesh;
  }

  /**
   * The picture laid over the lamp's cone: white, with a soft dark patch towards the player's seat. In the lamp's
   * view the player is upwards (the lamp looks straight down with the player's side at the top of its picture).
   */
  private drawCookie(shade: number): void {
    this.cookieShade = shade;
    const size = this.cookie.width;
    const c = this.cookie.getContext('2d', KEPT)!;
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#fff';
    c.fillRect(0, 0, size, size);
    // the cards in the player's hand are 18 degrees out from the lamp's axis, their hands on the table 16
    const x = size * 0.5;
    const y = size * (1 - 0.7);
    const reach = size * 0.27;
    const patch = c.createRadialGradient(x, y, 0, x, y, reach);
    patch.addColorStop(0, `rgba(0,0,0,${shade})`);
    patch.addColorStop(0.45, `rgba(0,0,0,${shade * 0.8})`);
    patch.addColorStop(0.75, `rgba(0,0,0,${shade * 0.3})`);
    patch.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = patch;
    c.fillRect(0, 0, size, size);
    if (this.key.map) this.key.map.needsUpdate = true;
  }

  /**
   * Photographs the room from the middle of the table, so the people there are lit by it and polished things mirror it. (A
   * pass over the whole room, six times: the stage has its shaders made first.)
   */
  takeProbe(): void {
    const { scene, renderer, roomCube } = this;
    const hidden: THREE.Object3D[] = [];
    for (const child of [...scene.children, ...this.lampShow]) {
      if (child === this.group || (child as THREE.Light).isLight || child === this.key.target || child === this.fill.target || !child.visible) continue;
      child.visible = false;
      hidden.push(child);
    }
    // the lamp is on for it, whatever it does on the picture just now
    const lamps = [this.key, this.through, this.bounce].map((light) => ({ light, now: light.intensity }));
    this.applyLook();
    this.burn(STEADY);
    if (this.officeGlass) this.officeGlass.envMap = this.nothing.texture;
    // (its shadows do not change from one side to the next)
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    // with its smaller copies, for the glass table: finger marks mirror the room blurred
    const camera = new THREE.CubeCamera(0.05, 40, roomCube);
    camera.position.set(0, 1.08, 0);
    scene.add(camera);
    camera.update(renderer, scene);
    scene.remove(camera);
    renderer.shadowMap.autoUpdate = true;
    if (this.officeGlass) this.officeGlass.envMap = roomCube.texture;
    lamps.forEach(({ light, now }) => {
      light.intensity = now;
    });
    for (const child of hidden) child.visible = true;

    const before = [this.mirror, this.environment];
    this.mirror = this.sharp.fromCubemap(roomCube.texture);
    // the people get the same light with most of its colour taken out
    this.softener.map.value = roomCube.texture;
    this.softener.camera.update(renderer, this.softener.scene);
    this.environment = this.soft.fromCubemap(this.softener.target.texture);
    before.forEach((target) => target.dispose());
    scene.environment = this.environment.texture;
    for (const material of this.gloss.keys()) material.envMap = this.mirror.texture;
  }
}

/** Room for a blurred copy of a cube of this size, as THREE.PMREMGenerator lays it out. */
function probeTarget(size: number): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(3 * Math.max(size, 112), 4 * size, { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace, generateMipmaps: false, depthBuffer: false });
  target.texture.mapping = THREE.CubeUVReflectionMapping;
  return target;
}

/** The probe once more, drawn through a filter that pulls its colours towards grey and tints them. */
function makeSoftener(): { map: { value: THREE.CubeTexture | null }; scene: THREE.Scene; camera: THREE.CubeCamera; target: THREE.WebGLCubeRenderTarget } {
  const map: { value: THREE.CubeTexture | null } = { value: null };
  const tint = ROOM_LOOK.ambientTint;
  const material = new THREE.ShaderMaterial({
    uniforms: { map, saturation: { value: ROOM_LOOK.ambientSaturation }, tint: { value: new THREE.Vector3(tint[0], tint[1], tint[2]) } },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform samplerCube map;
      uniform float saturation;
      uniform vec3 tint;
      varying vec3 vDirection;
      void main() {
        vec3 seen = textureCube(map, normalize(vDirection)).rgb;
        float grey = dot(seen, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor = vec4(mix(vec3(grey), seen, saturation) * tint, 1.0);
      }`,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), material));
  const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  return { map, scene, camera: new THREE.CubeCamera(0.1, 10, target), target };
}

/** glTF pictures start at the top, the drawn ones at the bottom: turn the quad's coordinates over (and stretch u if asked). */
function flipV(geometry: THREE.BufferGeometry, scaleU: number): void {
  const uv = geometry.getAttribute('uv');
  const flipped = new Float32Array(uv.count * 2);
  for (let i = 0; i < uv.count; i += 1) {
    flipped[i * 2] = uv.getX(i) * scaleU;
    flipped[i * 2 + 1] = 1 - uv.getY(i);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(flipped, 2));
}
