import * as THREE from 'three';
import { KEPT } from './canvas.ts';
import { CARD_HEIGHT } from './Cards.ts';
import { SIT, lettering } from './font.ts';

/** The parts of the item mode's things that move or are written on: what Items.ts puts together with the models. */

/** The shredder's measures (metres, from pipeline/props/build_items.py): a bar with round ends; its head stands on a clear drawer. */
export const SHREDDER = { half: 0.0235, radius: 0.03, low: 0.082, high: 0.121, grip: 0.088 };
export const JAMMER = { half: 0.0105, radius: 0.019, height: 0.07, grip: 0.05 };
export const ROLL = { radius: 0.0535, height: 0.098 };

/** Points round a bar with round ends, `sides` to each end. */
function outline(half: number, radius: number, sides = 10): [number, number][] {
  const points: [number, number][] = [];
  for (const side of [1, -1]) {
    for (let i = 0; i <= sides; i += 1) {
      const a = -Math.PI / 2 + (Math.PI * i) / sides + (side === 1 ? 0 : Math.PI);
      points.push([side * half + radius * Math.cos(a), radius * Math.sin(a)]);
    }
  }
  return points;
}

/** The clear drawer under the shredder's head: thin walls that show at their edges, a floor. */
export function makeDrawer(): THREE.Mesh {
  const place: number[] = [];
  const shade: number[] = [];
  const index: number[] = [];
  const ring = (y: number, inset: number, light: number): number => {
    const from = place.length / 3;
    for (const [x, z] of outline(SHREDDER.half, SHREDDER.radius - inset)) {
      place.push(x, y, z);
      shade.push(1, 1, 1, light);
    }
    return from;
  };
  const wall = (a: number, b: number): void => {
    const n = outline(1, 1).length;
    for (let i = 0; i < n; i += 1) {
      const j = (i + 1) % n;
      index.push(a + i, b + i, a + j, a + j, b + i, b + j);
    }
  };
  // (the plastic is seen where it is seen edge on: a brighter band at its foot and under the head)
  const levels = [ring(0.0002, 0.0045, 0.5), ring(0.002, 0.0034, 0.95), ring(0.006, 0.003, 0.24), ring(SHREDDER.low - 0.008, 0.0026, 0.2), ring(SHREDDER.low, 0.0026, 0.6)];
  for (let i = 1; i < levels.length; i += 1) wall(levels[i - 1], levels[i]);
  const middle = place.length / 3;
  place.push(0, 0.0006, 0);
  shade.push(1, 1, 1, 0.3);
  const n = outline(1, 1).length;
  for (let i = 0; i < n; i += 1) index.push(middle, levels[0] + i, levels[0] + ((i + 1) % n));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shade, 4));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const drawer = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x9fb2bd, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.12, metalness: 0, envMapIntensity: 1.4, side: THREE.DoubleSide }));
  drawer.renderOrder = 2;
  return drawer;
}

const STRIPS = 11;
const BITS = 12;
/** the way a strip falls before it lies (metres) */
const FALL = SHREDDER.low - 0.012;

/**
 * What is left of a card: strips that come out under the slot, hang, and curl up on the drawer's floor. Paper and the blue of the
 * back in pieces: nothing on them says which card it was.
 */
export class Strips {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly place: THREE.BufferAttribute;
  /** where each point of each strip lies in the end, and which way the strip is wide there */
  private readonly heap: { at: THREE.Vector3; wide: THREE.Vector3 }[] = [];

  constructor(seed = 1) {
    let state = 97 + seed * 1013;
    const random = (): number => (state = (state * 16807) % 2147483647) / 2147483647;
    const geometry = new THREE.BufferGeometry();
    const count = STRIPS * (BITS + 1) * 2;
    const color = new Float32Array(count * 3);
    const paper = new THREE.Color(0xcfc9bb);
    const ink = new THREE.Color(0x2b3c60);
    const tint = new THREE.Color();
    const index: number[] = [];
    for (let k = 0; k < STRIPS; k += 1) {
      const middle = new THREE.Vector3((random() - 0.5) * 0.05, 0.006 + k * 0.0024 + random() * 0.004, (random() - 0.5) * 0.014);
      const radius = 0.012 + random() * 0.007;
      const start = random() * 6.3;
      const way = random() < 0.5 ? 1 : -1;
      const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler((random() - 0.5) * 1.1, random() * 6.3, (random() - 0.5) * 1.1));
      let dark = random() < 0.6;
      for (let i = 0; i <= BITS; i += 1) {
        const s = (i / BITS) * CARD_HEIGHT;
        const a = start + (way * s) / radius;
        const at = new THREE.Vector3(Math.cos(a) * radius, (i / BITS - 0.5) * 0.014, Math.sin(a) * radius).applyQuaternion(tilt).add(middle);
        // (inside the drawer, and on its floor)
        at.y = THREE.MathUtils.clamp(at.y, 0.0035, FALL);
        at.z = THREE.MathUtils.clamp(at.z, -0.022, 0.022);
        at.x = THREE.MathUtils.clamp(at.x, -0.044, 0.044);
        this.heap.push({ at, wide: new THREE.Vector3(0, 1, 0).applyQuaternion(tilt) });
        if (random() < 0.42) dark = !dark;
        tint.copy(paper).lerp(ink, dark ? 0.85 : 0.04 + random() * 0.1);
        for (const side of [0, 1]) tint.toArray(color, (k * (BITS + 1) + i) * 6 + side * 3);
        if (i < BITS) {
          const v = (k * (BITS + 1) + i) * 2;
          // (both sides, each with the light from above)
          index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3, v, v + 2, v + 1, v + 2, v + 3, v + 1);
        }
      }
    }
    this.place = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.place.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.place);
    // (paper in a clear drawer under the lamp: it is lit from above, whichever way a curl turns)
    const up = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) up.set([(random() - 0.5) * 0.9, 1, (random() - 0.5) * 0.9], i * 3);
    geometry.setAttribute('normal', new THREE.BufferAttribute(up, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setIndex(index);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.05, 0), 0.08);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }));
    // (the head over it is not in the lamp's way: the light comes in through the clear walls)
    this.mesh.castShadow = true;
    this.lay(0);
  }

  /** `fed`: how much of the card has gone through (metres); past the card's length the ends still fall. */
  lay(fed: number): void {
    const point = new THREE.Vector3();
    const wide = new THREE.Vector3();
    const hang = new THREE.Vector3();
    for (let k = 0; k < STRIPS; k += 1) {
      for (let i = 0; i <= BITS; i += 1) {
        const n = k * (BITS + 1) + i;
        // (the end that went in first is out furthest)
        const out = fed - (i / BITS) * CARD_HEIGHT - 0.001 * ((k * 7) % 5);
        const { at, wide: across } = this.heap[n];
        const lies = THREE.MathUtils.smoothstep(out, 0.012, FALL + 0.02);
        hang.set((k - (STRIPS - 1) / 2) * 0.0058, SHREDDER.low + 0.004 - Math.max(0, out), 0.0012 * Math.sin(out * 160 + k));
        hang.y = Math.max(0.004, hang.y);
        point.lerpVectors(hang, at, lies);
        wide.set(1, 0, 0).lerp(across, lies).normalize().multiplyScalar(out > 0 ? 0.0025 : 0);
        this.place.setXYZ(n * 2, point.x - wide.x, point.y - wide.y, point.z - wide.z);
        this.place.setXYZ(n * 2 + 1, point.x + wide.x, point.y + wide.y, point.z + wide.z);
      }
    }
    this.place.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/** The card on its way into the slot: what is past the line `cut` (in the card's own height) is gone. */
export function trimCard(card: THREE.Mesh, cut: number): void {
  const whole = (card.userData.whole ??= card.geometry) as THREE.BufferGeometry;
  if (card.geometry === whole) card.geometry = whole.clone();
  const from = whole.getAttribute('position');
  const uvFrom = whole.getAttribute('uv');
  const to = card.geometry.getAttribute('position') as THREE.BufferAttribute;
  const uv = card.geometry.getAttribute('uv') as THREE.BufferAttribute;
  // (the picture runs evenly over the card's height)
  let [low, high, below, above] = [Infinity, -Infinity, 0, 0];
  for (let i = 0; i < from.count; i += 1) {
    if (Math.abs(whole.getAttribute('normal').getZ(i)) < 0.9) continue;
    if (from.getY(i) < low) [low, below] = [from.getY(i), uvFrom.getY(i)];
    if (from.getY(i) > high) [high, above] = [from.getY(i), uvFrom.getY(i)];
  }
  const slope = (above - below) / (high - low);
  for (let i = 0; i < from.count; i += 1) {
    const y = from.getY(i);
    const kept = Math.max(y, cut);
    to.setY(i, kept);
    uv.setY(i, uvFrom.getY(i) + (kept - y) * slope);
  }
  to.needsUpdate = uv.needsUpdate = true;
}

/** The sign in the roll's core: a red plate on a steel rod, the same on both sides. It stands on y = 0. */
export function makeSign(): THREE.Mesh {
  const W = 512;
  const H = 216;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H + 40;
  const c = canvas.getContext('2d', KEPT)!;
  c.fillStyle = '#c9c6bd';
  c.fillRect(0, 0, W, H);
  c.fillStyle = '#a91d15';
  c.beginPath();
  c.roundRect(9, 9, W - 18, H - 18, 14);
  c.fill();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = '#f2ede2';
  c.font = lettering(136, '900');
  c.fillText('使用中', W / 2, H / 2 + 136 * SIT.middle);
  // (below the plate: the rod's steel)
  const steel = c.createLinearGradient(0, 0, W, 0);
  steel.addColorStop(0, '#2c2e31');
  steel.addColorStop(0.4, '#a5a8ab');
  steel.addColorStop(1, '#37393c');
  c.fillStyle = steel;
  c.fillRect(0, H, W, 40);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const share = 1 - H / (H + 40);
  const [wide, tall, low] = [0.116, 0.049, 0.146];
  const parts: THREE.BufferGeometry[] = [];
  for (const back of [false, true]) {
    const plate = new THREE.PlaneGeometry(wide, tall);
    const uv = plate.getAttribute('uv');
    for (let i = 0; i < uv.count; i += 1) uv.setY(i, share + uv.getY(i) * (1 - share));
    if (back) plate.rotateY(Math.PI);
    plate.translate(0, low + tall / 2, back ? -0.0014 : 0.0014);
    parts.push(plate);
  }
  const rod = new THREE.CylinderGeometry(0.0016, 0.0016, low + 0.004, 8, 1, true);
  const uv = rod.getAttribute('uv');
  for (let i = 0; i < uv.count; i += 1) uv.setY(i, 0.02 + uv.getY(i) * (share - 0.05));
  rod.translate(0, (low + 0.004) / 2, 0);
  parts.push(rod);
  const place: number[] = [];
  const normal: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (const part of parts) {
    const from = place.length / 3;
    place.push(...part.getAttribute('position').array);
    normal.push(...part.getAttribute('normal').array);
    uvs.push(...part.getAttribute('uv').array);
    index.push(...Array.from(part.index!.array, (i) => i + from));
    part.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  // (enamel: it keeps a little of its red in the dark)
  const sign = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: texture, roughness: 0.35, metalness: 0, emissiveMap: texture, emissive: 0x2a2a2a }));
  sign.castShadow = sign.receiveShadow = true;
  return sign;
}

let glow: THREE.SpriteMaterial | null = null;
const bulb = new THREE.SphereGeometry(0.0021, 10, 6);
/** The small light on the jammer: dark until the switch is over. */
export function makeLamp(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const lamp = new THREE.Mesh(bulb, new THREE.MeshBasicMaterial({ color: 0x220403 }));
  lamp.position.set(-0.0185, 0.0605, 0.0182);
  // (its glow, once it is on: seen from the other side of the table)
  if (!glow) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d', KEPT)!;
    const soft = c.createRadialGradient(32, 32, 1, 32, 32, 32);
    soft.addColorStop(0, 'rgba(255,120,90,1)');
    soft.addColorStop(0.16, 'rgba(255,40,22,0.62)');
    soft.addColorStop(0.5, 'rgba(255,24,12,0.14)');
    soft.addColorStop(1, 'rgba(255,20,10,0)');
    c.fillStyle = soft;
    c.fillRect(0, 0, 64, 64);
    glow = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  }
  const halo = new THREE.Sprite(glow);
  halo.scale.setScalar(0.042);
  halo.position.z = 0.003;
  halo.visible = false;
  lamp.add(halo);
  return lamp;
}
