import * as THREE from 'three';

/**
 * The lamp's shadows, soft as a lamp with a mouth throws them: an edge is as wide as the thing that throws it is far
 * from what it falls on. A finger on a card keeps its line; a head over a shirt front has an edge some centimetres wide.
 *
 * It replaces three's PCFSoft branch, which the stage uses for its one shadow (a spot light): a few reads find how far
 * away the thrower is, a score more, turned from pixel to pixel, take the average over the width that gives. The plane
 * of the receiving surface is followed, so a chest lit at a grazing angle does not shade itself.
 * The light's `shadow.radius` is the stride: 1 takes every read, 2 every second one (a slow machine, quality.ts).
 */

/** Half the width of the light, metres: more than the lamp's real mouth (its shade glows too). */
const LAMP = 0.085;
/** How far around a point throwers are looked for, metres. */
const REACH = 0.03;

const HEAD = 'float getShadow( sampler2D shadowMap';
const FROM = '#elif defined( SHADOWMAP_TYPE_PCF_SOFT )';
const TO = '#elif defined( SHADOWMAP_TYPE_VSM )';

/** Metres from the light, from what its shadow camera wrote. */
function helpers(near: number, far: number): string {
  return `
	const vec2 LAMP_DISC[ 20 ] = vec2[ 20 ](
		vec2( 0.1581, 0.0000 ), vec2( -0.2019, 0.1850 ), vec2( 0.0309, -0.3522 ), vec2( 0.2545, 0.3320 ),
		vec2( -0.4671, -0.0826 ), vec2( 0.4425, -0.2815 ), vec2( -0.1480, 0.5505 ), vec2( -0.2822, -0.5434 ),
		vec2( 0.6124, 0.2236 ), vec2( -0.6371, 0.2630 ), vec2( 0.3071, -0.6563 ), vec2( 0.2269, 0.7235 ),
		vec2( -0.6840, -0.3964 ), vec2( 0.8024, -0.1764 ), vec2( -0.4897, 0.6966 ), vec2( -0.1131, -0.8730 ),
		vec2( 0.6945, 0.5853 ), vec2( -0.9346, 0.0386 ), vec2( 0.6817, -0.6784 ), vec2( -0.0456, 0.9864 )
	);
	float lampMetres( float depth ) {
		return ${(near * far).toFixed(5)} / ( ${far.toFixed(4)} - depth * ${(far - near).toFixed(5)} );
	}
	float softShadow( sampler2D map, vec3 at, float perMetre, int stride ) {
		float here = lampMetres( at.z );
		// how the receiving surface's depth changes across the map
		vec3 dx = dFdx( at );
		vec3 dy = dFdy( at );
		float det = dx.x * dy.y - dx.y * dy.x;
		vec2 slope = abs( det ) > 1e-14 ? vec2( dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z ) / det : vec2( 0.0 );
		// a sixth of a turn at most: enough to break the steps between the taps, a whole turn shows as grain on pale cloth
		float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
		mat2 spin = mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) );
		float wide = ${REACH.toFixed(4)} * perMetre / here;
		// no more than what a surface at eighty degrees would need: at an outline the slope is not to be trusted
		slope = clamp( slope, - 1.6, 1.6 );
		float thrower = 0.0;
		float found = 0.0;
		for ( int i = 1; i < 20; i += 2 + stride ) {
			vec2 step_ = spin * LAMP_DISC[ i ] * wide;
			float depth = unpackRGBAToDepth( texture2D( map, at.xy + step_ ) );
			if ( depth < at.z + dot( slope, step_ ) - 0.0002 ) {
				thrower += lampMetres( depth );
				found += 1.0;
			}
		}
		if ( found < 0.5 ) return 1.0;
		thrower /= found;
		wide = clamp( ${LAMP.toFixed(4)} * ( here - thrower ) / thrower, 0.0012, ${REACH.toFixed(4)} ) * perMetre / here;
		float open = 0.0;
		float looks = 0.0;
		for ( int i = stride - 1; i < 20; i += stride ) {
			vec2 step_ = spin * LAMP_DISC[ i ] * wide;
			looks += 1.0;
			open += step( at.z + dot( slope, step_ ), unpackRGBAToDepth( texture2D( map, at.xy + step_ ) ) );
		}
		return open / looks;
	}

`;
}

/** Call once, before any material is built. `light` is the one that casts; its cone may still change a little. */
export function softenShadows(light: THREE.SpotLight): void {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes('softShadow(')) return;
  const head = chunk.indexOf(HEAD);
  const from = chunk.indexOf(FROM, head);
  const to = chunk.indexOf(TO, from);
  if (head < 0 || from < 0 || to < 0) {
    console.warn('soft shadows: three has changed its shader; its own are kept');
    return;
  }
  const near = light.shadow.camera.near;
  const far = light.distance || light.shadow.camera.far;
  const perMetre = 0.5 / Math.tan(light.angle * light.shadow.focus);
  THREE.ShaderChunk.shadowmap_pars_fragment =
    chunk.slice(0, head) +
    helpers(near, far) +
    '\t' +
    chunk.slice(head, from) +
    `${FROM}\n\n\t\t\tshadow = softShadow( shadowMap, shadowCoord.xyz, ${perMetre.toFixed(5)}, int( shadowRadius + 0.5 ) );\n\n\t\t` +
    chunk.slice(to);
}
