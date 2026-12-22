import * as THREE from 'three';

/**
 * Long hair goes round what stands on the table. The strands follow the head and nothing else, so when a head comes over the
 * table they would hang through cans, a cup and the glass itself; here each point of the hair that would be inside one of
 * them is laid on its outside, and the points around it make room, so that a lock bends and does not break. The same is
 * worked out by the graphics card (for the picture) and by `pushAside` (for the checks).
 */

/** (four cans, the coffee, and what the items put on the table: a bitten fruit at each seat) */
const MOST = 10;
/** how far from a thing the hair already makes way, and what stays between them (metres) */
const SOFT = 0.034;
const APART = 0.003;
/** hair this far under the glass is laid on it, up to this far above it makes way */
const UNDER = 0.13;
const OVER = 0.045;
/** (as high as the phones that lie there) */
const BED = 0.011;
/** a phone held to the ear lies on the hair: what is this far behind its screen comes before it */
const BEHIND = 0.075;

export interface Standing {
  object: THREE.Object3D;
  radius: number;
  height: number;
}

const uniforms = {
  /** foot (world) and radius; axis (unit, world) and height */
  pushFoot: { value: Array.from({ length: MOST }, () => new THREE.Vector4()) },
  pushAxis: { value: Array.from({ length: MOST }, () => new THREE.Vector4(0, 1, 0, 1)) },
  pushCount: { value: 0 },
  /** the table: height, radius (0: none) */
  pushTable: { value: new THREE.Vector2() },
  /** a phone at an ear: from the world to its screen (z towards the head) and back; half its width and height, and how far it is there (0 to 1) */
  pushInto: { value: new THREE.Matrix4() },
  pushBack: { value: new THREE.Matrix4() },
  pushHalf: { value: new THREE.Vector3() },
};

const f = (value: number): string => value.toFixed(4);

const HEAD = /* glsl */ `#include <common>
uniform vec4 pushFoot[ ${MOST} ];
uniform vec4 pushAxis[ ${MOST} ];
uniform int pushCount;
uniform vec2 pushTable;
uniform mat4 pushInto;
uniform mat4 pushBack;
uniform vec3 pushHalf;
vec3 pushAside( vec3 p ) {
	if ( pushHalf.z > 0.0 ) {
		vec3 q = ( pushInto * vec4( p, 1.0 ) ).xyz;
		if ( q.z > ${f(-BEHIND)} && q.z < ${f(APART)} ) {
			vec2 near = 1.0 - smoothstep( pushHalf.xy + 0.03, pushHalf.xy + 0.08, abs( q.xy ) );
			q.z = mix( q.z, ${f(APART)}, near.x * near.y * pushHalf.z );
			p = ( pushBack * vec4( q, 1.0 ) ).xyz;
		}
	}
	float high = p.y - pushTable.x;
	if ( high > ${f(-UNDER)} && high < ${f(OVER)} && length( p.xz ) < pushTable.y ) p.y = pushTable.x + mix( ${f(BED)}, ${f(OVER)}, ( high + ${f(UNDER)} ) / ${f(UNDER + OVER)} );
	for ( int i = 0; i < pushCount; i ++ ) {
		vec3 o = p - pushFoot[ i ].xyz;
		float up = dot( o, pushAxis[ i ].xyz );
		o -= up * pushAxis[ i ].xyz;
		float d = length( o );
		float r = pushFoot[ i ].w + ${f(APART)};
		if ( d >= r + ${f(SOFT)} ) continue;
		float share = smoothstep( ${f(-SOFT)}, 0.0, up ) * ( 1.0 - smoothstep( pushAxis[ i ].w, pushAxis[ i ].w + ${f(SOFT)}, up ) );
		p += o / max( d, 0.0001 ) * share * ( r + ${f(SOFT)} - d ) * r / ( r + ${f(SOFT)} );
	}
	float low = p.y - pushTable.x;
	if ( low > ${f(-UNDER)} && low < ${f(BED)} && length( p.xz ) < pushTable.y ) p.y = pushTable.x + ${f(BED)};
	return p;
}`;

const PLACE = /* glsl */ `if ( pushCount > 0 ) {
		vec3 pushedAt = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
		vec3 pushedTo = pushAside( pushedAt );
		if ( pushedTo != pushedAt ) transformed = ( inverse( modelMatrix ) * vec4( pushedTo, 1.0 ) ).xyz;
	}
	#include <project_vertex>`;

/** Hair of this material makes way for what `hairMeets` was told. Costs next to nothing where nothing was told. */
export function hairMakesWay(material: THREE.Material): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', HEAD).replace('#include <project_vertex>', PLACE);
  };
  material.customProgramCacheKey = () => 'hair-makes-way';
  material.userData.makesWay = true;
}

const _foot = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _turned = new THREE.Matrix4();
const _q = new THREE.Vector3();

/** What stands on the table now, and a phone that is held to a head (`ear`: where that head is, world). */
export function hairMeets(things: readonly Standing[], table: { height: number; radius: number }, phone?: { object: THREE.Object3D; half: THREE.Vector3; ear: THREE.Vector3; there: number } | null): void {
  const count = Math.min(MOST, things.length);
  for (let i = 0; i < count; i += 1) {
    const { object, radius, height } = things[i];
    object.updateWorldMatrix(true, false);
    _foot.setFromMatrixPosition(object.matrixWorld);
    _axis.setFromMatrixColumn(object.matrixWorld, 1).normalize();
    uniforms.pushFoot.value[i].set(_foot.x, _foot.y, _foot.z, radius);
    uniforms.pushAxis.value[i].set(_axis.x, _axis.y, _axis.z, height);
  }
  uniforms.pushCount.value = count;
  uniforms.pushTable.value.set(table.height, table.radius);
  uniforms.pushHalf.value.z = 0;
  if (!phone) return;
  phone.object.updateWorldMatrix(true, false);
  const { matrixWorld } = phone.object;
  // (z from the side of it that the head is on, towards the head)
  const side = Math.sign(_axis.setFromMatrixColumn(matrixWorld, 2).dot(_foot.setFromMatrixPosition(matrixWorld).sub(phone.ear))) < 0 ? 1 : -1;
  uniforms.pushBack.value.copy(matrixWorld).multiply(_turned.makeRotationY(side > 0 ? 0 : Math.PI)).multiply(_turned.makeTranslation(0, 0, phone.half.z));
  uniforms.pushInto.value.copy(uniforms.pushBack.value).invert();
  uniforms.pushHalf.value.set(phone.half.x, phone.half.y, phone.there);
}

/** Nothing stands there any more. */
export const hairMeetsNothing = (): void => void (uniforms.pushCount.value = 0);

const step = (from: number, to: number, value: number): number => THREE.MathUtils.smoothstep(value, from, to);

/** The same as in the shader, for the checks: `point` (world) is moved. */
export function pushAside(point: THREE.Vector3): THREE.Vector3 {
  const { pushFoot, pushAxis, pushCount, pushTable, pushInto, pushBack, pushHalf } = uniforms;
  if (!pushCount.value) return point;
  const half = pushHalf.value;
  if (half.z > 0) {
    _q.copy(point).applyMatrix4(pushInto.value);
    if (_q.z > -BEHIND && _q.z < APART) {
      _q.z = THREE.MathUtils.lerp(_q.z, APART, (1 - step(half.x + 0.03, half.x + 0.08, Math.abs(_q.x))) * (1 - step(half.y + 0.03, half.y + 0.08, Math.abs(_q.y))) * half.z);
      point.copy(_q).applyMatrix4(pushBack.value);
    }
  }
  // (the glass before what stands on it: what is lifted onto it may come up inside a can)
  const high = point.y - pushTable.value.x;
  if (high > -UNDER && high < OVER && Math.hypot(point.x, point.z) < pushTable.value.y) point.y = pushTable.value.x + THREE.MathUtils.lerp(BED, OVER, (high + UNDER) / (UNDER + OVER));
  for (let i = 0; i < pushCount.value; i += 1) {
    const foot = pushFoot.value[i];
    const axis = pushAxis.value[i];
    _axis.set(axis.x, axis.y, axis.z);
    _q.set(point.x - foot.x, point.y - foot.y, point.z - foot.z);
    const up = _q.dot(_axis);
    _q.addScaledVector(_axis, -up);
    const d = _q.length();
    const r = foot.w + APART;
    if (d >= r + SOFT) continue;
    const share = step(-SOFT, 0, up) * (1 - step(axis.w, axis.w + SOFT, up));
    point.addScaledVector(_q, (share * (r + SOFT - d) * r) / (r + SOFT) / Math.max(d, 0.0001));
  }
  // (what something lying tilted pushed aside may have gone down into the glass: it lies on it)
  const low = point.y - pushTable.value.x;
  if (low > -UNDER && low < BED && Math.hypot(point.x, point.z) < pushTable.value.y) point.y = pushTable.value.x + BED;
  return point;
}
