import * as THREE from 'three';

/** always the same numbers between 0 and 1, one after the other */
const dice = (seed: number): (() => number) => () => {
  seed = (seed * 16807 + 11) % 2147483647;
  return seed / 2147483647;
};

/** How much of the glow is left where (white: all of it): rubbed off along the edges and in patches, scratched, with dirt in it. */
function worn(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const next = dice(4711);
  c.fillStyle = '#b4b4b4';
  c.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i += 1) {
    const [x, y, r] = [next() * size, next() * size, size * (0.01 + 0.07 * next() ** 2)];
    const patch = c.createRadialGradient(x, y, 0, x, y, r);
    const shade = next() < 0.72 ? `rgba(10,10,10,${0.1 + 0.4 * next()})` : `rgba(235,235,235,${0.08 + 0.2 * next()})`;
    patch.addColorStop(0, shade);
    patch.addColorStop(1, shade.replace(/[\d.]+\)$/, '0)'));
    c.fillStyle = patch;
    // (the same on the other side of an edge: the picture is laid side by side)
    for (const dx of [0, size, -size]) for (const dy of [0, size, -size]) c.fillRect(x - r + dx, y - r + dy, r * 2, r * 2);
  }
  for (let i = 0; i < 46; i += 1) {
    const [x, y, turn, long] = [next() * size, next() * size, next() * 6.3, size * (0.04 + 0.2 * next())];
    c.strokeStyle = `rgba(6,6,6,${0.25 + 0.5 * next()})`;
    c.lineWidth = size * (0.002 + 0.005 * next());
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(turn) * long, y + Math.sin(turn) * long);
    c.stroke();
  }
  return canvas;
}

/** The arrow's outline as somebody cut it out of the roll with a knife: not quite straight, with a nick here and there. */
function cut(points: [number, number][], seed: number): THREE.Shape {
  const next = dice(seed);
  const shape = new THREE.Shape();
  points.forEach(([x, y], i) => {
    const [tx, ty] = points[(i + 1) % points.length];
    const far = Math.hypot(tx - x, ty - y);
    const steps = Math.max(1, Math.round(far / 0.0032));
    const slant = (next() - 0.5) * 0.0009;
    for (let k = 0; k < steps; k += 1) {
      const t = k / steps;
      const off = k === 0 ? 0 : slant * t + (next() - 0.5) * 0.00042 - (next() < 0.09 ? 0.0011 * next() : 0);
      const [px, py] = [x + (tx - x) * t - ((ty - y) / far) * off, y + (ty - y) * t + ((tx - x) / far) * off];
      if (i + k === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
  });
  shape.closePath();
  return shape;
}

/**
 * Which way round the table plays: four small arrows cut from the glow tape that marks the way out on an office floor, years old, in
 * a ring on the glass about the table's middle, one between each two seats.
 * The one that leads from whoever's turn it is glows a little more. When the order turns they swing round, one after the other.
 */
export class Order {
  private readonly wear = new THREE.CanvasTexture(worn(256));
  private readonly arrows: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; yaw: number; angle: number; from: number; time: number; ticked: boolean }[] = [];
  readonly object = new THREE.Group();
  private dir: 1 | -1 = 1;
  private lit = -1;

  constructor(
    seats: THREE.Object3D[],
    top: number,
    /** an arrow has come round */
    private readonly ticked: (at: THREE.Vector3) => void,
  ) {
    this.object.name = 'order';
    this.object.visible = false;
    const [long, half, head, neck] = [0.037, 0.0072, 0.0195, 0.004];
    const points: [number, number][] = [[-long, -half], [neck, -half], [neck, -head], [long, 0], [neck, head], [neck, half], [-long, half], [-long + 0.007, 0]];
    // (the tape's picture is a hand's width across: no two of the four have the same wear)
    this.wear.wrapS = this.wear.wrapT = THREE.RepeatWrapping;
    this.wear.repeat.set(1 / 0.09, 1 / 0.09);
    this.wear.anisotropy = 4;
    seats.forEach((seat, i) => {
      const next = seats[(i + 1) % seats.length];
      const geometry = new THREE.ExtrudeGeometry(cut(points, 77 + i * 131), { depth: 0.0006, bevelEnabled: false });
      const uv = geometry.getAttribute('uv');
      for (let n = 0; n < uv.count; n += 1) uv.setXY(n, uv.getX(n) + i * 0.037, uv.getY(n) + i * 0.021);
      geometry.rotateX(-Math.PI / 2);
      const material = new THREE.MeshStandardMaterial({ color: 0x5c6353, map: this.wear, roughness: 0.78, metalness: 0, emissive: 0x6f9a78, emissiveMap: this.wear, emissiveIntensity: REST });
      const mesh = new THREE.Mesh(geometry, material);
      const way = next.position.clone().sub(seat.position);
      mesh.position.copy(seat.position).add(next.position).setY(0).normalize().multiplyScalar(OUT).setY(top + 0.0003);
      const yaw = Math.atan2(-way.z, way.x);
      mesh.rotation.y = yaw;
      mesh.receiveShadow = true;
      this.object.add(mesh);
      this.arrows.push({ mesh, yaw, angle: 0, from: 0, time: Infinity, ticked: true });
    });
  }

  show(on: boolean): void {
    this.object.visible = on;
  }

  get way(): 1 | -1 {
    return this.dir;
  }

  /** The order is this one from now on: the arrows swing round, beginning beside seat `by`; `null`: they lie that way at once. */
  turn(dir: 1 | -1, by: number | null): void {
    if (dir === this.dir && by !== null) return;
    this.dir = dir;
    this.arrows.forEach((arrow, i) => {
      arrow.from = arrow.angle;
      // (the way play goes now, from the one who turned it)
      const after = by === null ? 0 : dir === 1 ? (i - by + 4) % 4 : (by - 1 - i + 8) % 4;
      arrow.time = by === null ? Infinity : -after * 0.11;
      arrow.ticked = by === null;
      if (by === null) this.pose(arrow, dir === 1 ? 0 : Math.PI);
    });
  }

  private pose(arrow: Order['arrows'][number], angle: number): void {
    arrow.angle = angle;
    arrow.mesh.rotation.y = arrow.yaw + angle;
  }

  /** Whose turn it is (null: nobody's). */
  next(from: number | null): void {
    this.lit = from === null ? -1 : this.dir === 1 ? from : (from + 3) % 4;
  }

  update(dt: number): void {
    if (!this.object.visible) return;
    this.arrows.forEach((arrow, i) => {
      const { material } = arrow.mesh;
      const goal = i === this.lit ? LIT : REST;
      material.emissiveIntensity += (goal - material.emissiveIntensity) * (1 - Math.exp(-6 * dt));
      if (arrow.time === Infinity) return;
      arrow.time += dt;
      const t = Math.min(1, Math.max(0, arrow.time / 0.46));
      // (it swings a little too far and comes back)
      const s = 1 - (1 - t) ** 3 * Math.cos(t * 4.2);
      const to = this.dir === 1 ? 0 : Math.PI;
      this.pose(arrow, arrow.from + (to - arrow.from) * s);
      if (t > 0.4 && !arrow.ticked) {
        arrow.ticked = true;
        this.ticked(arrow.mesh.position);
      }
      if (t >= 1) arrow.time = Infinity;
    });
  }

  dispose(): void {
    this.object.removeFromParent();
    this.wear.dispose();
    this.arrows.forEach(({ mesh }) => {
      mesh.geometry.dispose();
      mesh.material.dispose();
    });
  }
}

/** how far from the table's middle they lie (metres), and how much they glow */
const OUT = 0.207;
const REST = 0.1;
const LIT = 0.34;
