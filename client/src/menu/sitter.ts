import * as THREE from 'three';
import { CardFan } from '../stage/Cards.ts';
import { Character } from '../stage/Character.ts';
import { Performer, ROUNDS, type Aside } from '../stage/Performer.ts';
import { CAN, createCan, createPhone, PHONE_STYLES } from '../stage/props/tableProps.ts';
import { Puppet, stanceFor, TABLE_COVER, type SeatLayout, type TableThing } from '../stage/Puppet.ts';
import { HeldRound } from '../stage/Rounds.ts';
import { LAYOUT, type Stage } from '../stage/Stage.ts';
import { HOLD, outlineOf, PHONE } from '../stage/Table.ts';

/** What someone does when they are picked, and what they do while they sit there. The first of `greet` is theirs alone. */
interface Manner {
  greet: Aside;
  idle: readonly Aside[];
}

const MANNERS: Record<string, Manner> = {
  lao_zhou: { greet: 'smirk', idle: ['nod', 'lean_back', 'tap_table', 'sip_drink'] },
  vivian: { greet: 'smirk', idle: ['stare', 'smirk', 'nod', 'lean_back'] },
  a_jie: { greet: 'wipe_brow', idle: ['look_phone', 'fidget', 'sigh', 'sip_drink'] },
  wang_jie: { greet: 'tap_table', idle: ['stare', 'shake_head', 'tap_table', 'sigh'] },
  xiao_tang: { greet: 'gulp', idle: ['avert_gaze', 'fidget', 'nod', 'look_phone'] },
  tony: { greet: 'celebrate', idle: ['lean_in', 'smirk', 'nod', 'lean_back'] },
  qiang_ge: { greet: 'laugh', idle: ['shrug', 'nod', 'sip_drink', 'lean_back'] },
  keke: { greet: 'sigh', idle: ['lean_back', 'look_phone', 'smirk', 'sigh'] },
};
const ANYONE: Manner = { greet: 'nod', idle: ['smirk', 'lean_back', 'nod'] };

const between = (low: number, high: number): number => low + Math.random() * (high - low);

/**
 * One of the characters alone at the table, across from the player: seated, breathing and acting by the stage's own
 * puppet and performer, with their phone and can. Built on the stage's public parts; the match's table is not used.
 */
export class Sitter {
  readonly character: Character;
  readonly puppet: Puppet;
  private readonly performer: Performer;
  private readonly seat = new THREE.Group();
  private readonly things: THREE.Object3D[] = [];
  private readonly fan: CardFan;
  private readonly hand: HeldRound;
  private readonly can: THREE.Group;
  private readonly canHome = new THREE.Vector3();
  private readonly canTurn = new THREE.Quaternion();
  private canFrom: { position: THREE.Vector3; quaternion: THREE.Quaternion; time: number } | null = null;
  private nextAt = 0;
  private greetAt = -1;
  /** how high their eyes are when they sit at rest (metres): the camera is set by it */
  readonly eyeHeight: number;
  private clock = 0;
  private last: Aside | null = null;

  constructor(
    readonly id: string,
    stage: Stage,
    character: Character,
    viewer: THREE.Vector3,
  ) {
    this.character = character;
    const across = stage.seats[2];
    this.seat.position.copy(across.position);
    this.seat.quaternion.copy(across.quaternion);
    this.seat.name = `sitter ${id}`;
    stage.scene.add(this.seat);
    this.seat.add(character.root);
    this.seat.updateMatrixWorld(true);

    const layout: SeatLayout = {
      seatHeight: LAYOUT.seatHeight,
      tableHeight: LAYOUT.tableHeight,
      reach: LAYOUT.seatRadius,
      edge: LAYOUT.seatRadius - LAYOUT.tableRadius,
      sector: { l: Math.PI / 4, r: Math.PI / 4 },
    };
    this.puppet = new Puppet(character, layout, stanceFor(id, character.wornOutfit?.legs ?? undefined));
    // (no cards here: an empty fan is only what the performer asks how to hold)
    this.fan = new CardFan(this.puppet, 'l');
    this.fan.set([]);
    // what is worth a look besides the player: the clock behind them would be behind them; the two empty chairs, the door
    const places = [new THREE.Vector3(1.6, 1.1, 0.2), new THREE.Vector3(-1.9, 1.0, 0.5)];
    this.performer = new Performer(this.puppet, false, places, { fan: this.fan.hold, card: outlineOf(HOLD.card), phone: outlineOf(HOLD.phone) });
    this.performer.viewer = viewer;
    this.hand = new HeldRound(this.puppet, 'r');

    const top = LAYOUT.tableHeight + TABLE_COVER;
    const yaw = this.seat.rotation.y;
    const phone = createPhone(PHONE, PHONE_STYLES[id] ?? PHONE_STYLES.default);
    phone.position.copy(this.performer.phoneSpot).setY(top + PHONE.depth / 2 + 0.0008).applyMatrix4(this.seat.matrixWorld);
    phone.quaternion.setFromEuler(new THREE.Euler(Math.PI / 2, yaw + 0.12, 0, 'YXZ'));
    this.can = createCan(id);
    this.canHome.copy(this.performer.canSpot).setY(top + 0.0004).applyMatrix4(this.seat.matrixWorld);
    this.canTurn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + 0.5);
    this.can.position.copy(this.canHome);
    this.can.quaternion.copy(this.canTurn);
    this.things.push(phone, this.can);
    this.things.forEach((thing) => stage.scene.add(thing));
    const under: TableThing = { object: phone, centre: new THREE.Vector3(), half: new THREE.Vector3(PHONE.width / 2, PHONE.height / 2, PHONE.depth / 2) };
    this.puppet.things.push(under);

    this.performer.onBeat = (beat) => {
      if (beat === 'canReady') this.hand.ready(ROUNDS.can, this.can, CAN.grip);
      else if (beat === 'can') {
        this.canFrom = null;
        this.hand.give(this.can, ROUNDS.can, CAN.grip);
      } else if (beat === 'canAway' || beat === 'reset') {
        const item = beat === 'reset' ? this.hand.drop() : this.hand.release();
        if (item) this.canFrom = { position: item.position.clone(), quaternion: item.quaternion.clone(), time: 0 };
      }
    };
    this.performer.rest(false);
    // (settled before anyone sees them: the arms come down onto the table in the first second)
    for (let i = 0; i < 40; i += 1) this.step(1 / 30);
    this.nextAt = this.clock + between(3, 5);
    this.eyeHeight = this.eyes(new THREE.Vector3()).y;
    // (here it is all about the player: most looks are for them, the rest go round the room and the table)
    this.performer.notice(viewer, Infinity);
  }

  show(on: boolean): void {
    this.seat.visible = on;
    this.things.forEach((thing) => {
      thing.visible = on;
    });
  }

  /** What they do when they are picked: once the lamp is on them. */
  greet(): void {
    this.greetAt = this.clock + 0.45;
  }

  /** They have been given something to wear, or have been taken on. */
  approve(): void {
    this.act('nod', 0.9);
  }

  private act(name: Aside, intensity: number): void {
    this.last = name;
    this.performer.aside(name, { intensity, target: this.performer.viewer });
    this.nextAt = this.clock + between(5, 8);
  }

  step(dt: number): void {
    this.clock += dt;
    if (this.greetAt >= 0 && this.clock >= this.greetAt) {
      this.greetAt = -1;
      this.act((MANNERS[this.id] ?? ANYONE).greet, 0.85);
    }
    if (this.nextAt > 0 && this.clock >= this.nextAt) {
      const { idle } = MANNERS[this.id] ?? ANYONE;
      const others = idle.filter((name) => name !== this.last);
      this.act(others[Math.floor(Math.random() * others.length)], between(0.35, 0.7));
    }
    this.performer.update(dt);
    this.puppet.update(dt);
    this.fan.update(dt);
    this.hand.update(dt);
    if (this.canFrom) {
      const move = this.canFrom;
      move.time = Math.min(1, move.time + dt / 0.16);
      const t = move.time * move.time * (3 - 2 * move.time);
      this.can.position.lerpVectors(move.position, this.canHome, t);
      this.can.quaternion.slerpQuaternions(move.quaternion, this.canTurn, t);
      if (move.time >= 1) this.canFrom = null;
    }
  }

  /** Where the eyes are (world). */
  eyes(out: THREE.Vector3): THREE.Vector3 {
    this.puppet.eyePosition(out);
    return out;
  }

  /** Take them out of the scene, and what they are made of out of the graphics memory. */
  dispose(): void {
    this.seat.removeFromParent();
    this.things.forEach((thing) => thing.removeFromParent());
    this.fan.group.removeFromParent();
    [this.seat, ...this.things].forEach((part) =>
      part.traverse((node) => {
        const mesh = node as THREE.SkinnedMesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        mesh.skeleton?.dispose();
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
          material.dispose();
        }
      }),
    );
  }
}
