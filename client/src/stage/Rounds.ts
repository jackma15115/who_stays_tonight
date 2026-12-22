import * as THREE from 'three';
import { createDiceCup, createDie, CUP, DICE_SPOTS, DIE, markDie, turnDie } from './props/tableProps.ts';
import type { Puppet, RoundHold, Side } from './Puppet.ts';

const _position = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _up = new THREE.Vector3();

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/** How far off a round thing the fingers and the thumb of a hand on its way to it are kept (metres). */
const WIDE = 0.042;

/** A round thing held in a hand (a can, a dice cup): it follows the hand that goes round it, `height` up its own axis. */
export class HeldRound {
  item: THREE.Object3D | null = null;

  private height = 0;
  private readonly turn = new THREE.Quaternion();
  private readonly fromPosition = new THREE.Vector3();
  private readonly fromQuaternion = new THREE.Quaternion();
  private blend = 1;
  private blendRate = 0;

  constructor(
    private readonly puppet: Puppet,
    private readonly side: Side,
  ) {}

  /** the empty hand open round where the thing is: coming to it (it closes `after` a time) or leaving it (it opens at once, from `after`) */
  private open: { hold: RoundHold; time: number; leaving: boolean; after: number } | null = null;
  /** how the hand holds the thing it has */
  private held: RoundHold | null = null;

  /** Open the empty hand for the thing it is coming round: `thing`, which it will hold `height` up. It closes `after` seconds. */
  ready(hold: RoundHold, thing?: THREE.Object3D, height = 0, after = 0.3): void {
    if (this.item) return;
    this.open = { hold: { ...hold, clear: WIDE, stands: thing && { thing, height, share: 1 } }, time: 0, leaving: false, after };
    this.puppet.round[this.side] = this.open.hold;
  }

  /** The fingers open a little round the thing while the hand still has it: it is about to run on. */
  loosen(): void {
    this.loose = this.item !== null;
  }
  private loose = false;

  /** Let go: the hand opens round the thing and relaxes when it has had time to leave it. */
  release(): THREE.Object3D | null {
    const { item } = this;
    const hold = this.puppet.round[this.side];
    this.item = null;
    this.loose = false;
    if (hold) {
      this.open = { hold: { ...hold, stands: item ? { thing: item, height: this.height, share: 1 } : hold.stands }, time: 0, leaving: true, after: hold.clear };
      this.puppet.round[this.side] = this.open.hold;
    }
    return item;
  }

  give(item: THREE.Object3D, hold: RoundHold, height: number, blendTime = 0.12): void {
    this.item = item;
    this.open = null;
    this.loose = false;
    this.height = height;
    // (until it has come into the hand the fingers keep to where it is)
    this.held = { ...hold, stands: { thing: item, height, share: 1 } };
    this.puppet.round[this.side] = this.held;
    this.fromPosition.copy(item.position);
    this.fromQuaternion.copy(item.quaternion);
    // it keeps the way it is turned about its own axis
    _quaternion.copy(this.puppet.grip[this.side].quaternion).invert().multiply(item.quaternion);
    this.turn.set(0, _quaternion.y, 0, _quaternion.w).normalize();
    this.blend = 0;
    this.blendRate = 1 / blendTime;
  }

  drop(): THREE.Object3D | null {
    const { item } = this;
    this.item = null;
    this.open = null;
    this.puppet.round[this.side] = null;
    return item;
  }

  /** Still easing into the hand. */
  get blending(): boolean {
    return this.item !== null && this.blend < 1;
  }

  update(dt: number): void {
    const { item, open } = this;
    if (open) {
      open.time += dt;
      if (open.leaving) {
        open.hold.clear = Math.min(WIDE, open.after + open.time * 0.6);
        if (open.time > 0.22) {
          this.open = null;
          this.puppet.round[this.side] = null;
        }
      } else open.hold.clear = Math.max(0.003, WIDE - Math.max(0, open.time - open.after) * 0.36);
    }
    if (!item) return;
    if (this.loose && this.held) this.held.clear = Math.min(0.02, this.held.clear + dt * 0.45);
    const grip = this.puppet.grip[this.side];
    _quaternion.copy(grip.quaternion).multiply(this.turn);
    _up.set(0, 1, 0).applyQuaternion(grip.quaternion);
    _position.copy(grip.position).addScaledVector(_up, -this.height);
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt * this.blendRate);
      if (this.held) this.held.stands = this.blend < 1 ? { thing: item, height: this.height, share: 1 - this.blend } : undefined;
      const t = ease(this.blend);
      item.position.lerpVectors(this.fromPosition, _position, t);
      item.quaternion.slerpQuaternions(this.fromQuaternion, _quaternion, t);
    } else {
      item.position.copy(_position);
      item.quaternion.copy(_quaternion);
    }
  }
}

/** One seat's dice: the cup, the tray it stands on, and five dice under it. */
export class DiceSet {
  readonly cup: THREE.Group;
  readonly tray: THREE.Group;
  readonly dice: THREE.Mesh[];
  /** where the tray and the cup stand (world) */
  readonly trayHome = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  readonly cupHome = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  values: number[] = [];
  /** the tray goes where the cup goes (it is being shaken with the dice in it) */
  private closed = false;
  private readonly hops: { die: THREE.Mesh; time: number }[] = [];
  private readonly away = new THREE.Matrix4();

  constructor(parent: THREE.Object3D, position: THREE.Vector3, yaw: number) {
    const made = createDiceCup();
    this.cup = made.cup;
    this.tray = made.tray;
    this.trayHome.position.copy(position);
    this.trayHome.quaternion.setFromAxisAngle(_up.set(0, 1, 0), yaw);
    this.cupHome.position.copy(position).setY(position.y + CUP.floor + 0.0002);
    this.cupHome.quaternion.copy(this.trayHome.quaternion);
    this.dice = DICE_SPOTS.map(() => createDie());
    this.dice.forEach((die) => {
      die.visible = false;
      this.tray.add(die);
    });
    this.home();
    parent.add(this.cup, this.tray);
  }

  /** Everything where it stands, the cup over the dice. */
  home(): void {
    this.closed = false;
    this.tray.position.copy(this.trayHome.position);
    this.tray.quaternion.copy(this.trayHome.quaternion);
    this.cup.position.copy(this.cupHome.position);
    this.cup.quaternion.copy(this.cupHome.quaternion);
  }

  show(on: boolean): void {
    this.cup.visible = this.tray.visible = on;
  }

  /** What was thrown (0: a die nobody has been told, its face blank; none: nothing lies under the cup). They lie a little differently each time. */
  set(values: readonly number[]): void {
    this.values = [...values];
    const turn = Math.random() * Math.PI * 2;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    this.dice.forEach((die, i) => {
      const [x, z, yaw] = DICE_SPOTS[i];
      const value = values[i];
      die.visible = false;
      markDie(die, value ? 'plain' : 'blank');
      die.position.set(x * cos - z * sin, CUP.floor + DIE / 2 + 0.0003, x * sin + z * cos);
      if (value) turnDie(die, value, yaw + turn + Math.random() * 0.5);
    });
    this.hops.length = 0;
  }

  mark(index: number, mark: 'plain' | 'lit' | 'dim'): void {
    if (this.dice[index]) markDie(this.dice[index], mark);
  }

  /** One die gives a small hop: it is being counted. */
  hop(index: number): void {
    const die = this.dice[index];
    if (die) this.hops.push({ die, time: 0 });
  }

  /** Hold the tray to the cup (from how they stand now), or let it stand by itself again. */
  close(on: boolean): void {
    if (on && !this.closed) {
      this.cup.updateMatrix();
      this.tray.updateMatrix();
      this.away.copy(this.cup.matrix).invert().multiply(this.tray.matrix);
    }
    this.closed = on;
  }

  update(dt: number): void {
    if (this.closed) {
      this.cup.updateMatrix();
      new THREE.Matrix4().multiplyMatrices(this.cup.matrix, this.away).decompose(this.tray.position, this.tray.quaternion, this.tray.scale);
    }
    // (dice nobody can see are not drawn: the cup is down on them)
    const down = this.closed || (this.cup.position.distanceToSquared(this.cupHome.position) < 1e-6 && Math.abs(this.cup.quaternion.dot(this.cupHome.quaternion)) > 0.99999);
    this.dice.forEach((die, i) => (die.visible = !down && i < this.values.length));
    for (let i = this.hops.length - 1; i >= 0; i -= 1) {
      const hop = this.hops[i];
      hop.time = Math.min(1, hop.time + dt / 0.24);
      hop.die.position.y = CUP.floor + DIE / 2 + 0.0003 + Math.sin(hop.time * Math.PI) * 0.014;
      if (hop.time >= 1) this.hops.splice(i, 1);
    }
  }

  /** For checks: how far a die that shows is into the wall of the cup (millimetres). */
  bite(): number {
    if (this.closed) return 0;
    this.cup.updateMatrixWorld(true);
    const inverse = new THREE.Matrix4().copy(this.cup.matrixWorld).invert();
    const corner = new THREE.Vector3();
    let deepest = 0;
    this.dice.forEach((die, i) => {
      if (i >= this.values.length) return;
      die.updateWorldMatrix(true, false);
      for (let k = 0; k < 8; k += 1) {
        corner.set(k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1).multiplyScalar(DIE * 0.43).applyMatrix4(die.matrixWorld).applyMatrix4(inverse);
        if (corner.y < 0 || corner.y > CUP.height) continue;
        const out = CUP.mouth + ((CUP.crown - CUP.mouth) * corner.y) / CUP.height;
        const far = Math.hypot(corner.x, corner.z);
        if (far < out) deepest = Math.max(deepest, Math.min(out - far, far - (out - CUP.wall)));
      }
    });
    return Math.round(deepest * 10000) / 10;
  }

  dispose(): void {
    this.cup.removeFromParent();
    this.tray.removeFromParent();
  }
}
