import * as THREE from 'three';
import { expressionFor, FACES, type Face } from './faces.ts';
import { CARD_HEIGHT } from './Cards.ts';
import { FRUIT, ITEM_HOLDS, ITEM_SPOTS, PEN, SEAL, URGE, WOK, type TableItem } from './Items.ts';
import { JAMMER, SHREDDER } from './gadgets.ts';
import { SHEET, SLIP } from './papers.ts';
import { CAN, CUP } from './props/tableProps.ts';
import { TABLE_COVER, type HandGoal, type Hold, type Puppet, type RoundHold, type Side } from './Puppet.ts';

interface Cue {
  /** nothing the next gesture has to wait for (a face going back to neutral) */
  tail?: boolean;
  at: number;
  run: () => void;
}

/** Where things are held up to be looked at, from the holder's own eyes. */
export const OWN = {
  /** the cards: this far below level and to the left of straight ahead (radians), at most this far from the eyes (metres) */
  fan: { below: 0.53, aside: 0.29, far: 0.44 },
  /**
   * the phone of anyone else, read: before the top of the chest, under the chin and a hand's length out, the head bowed to it;
   * the forearm comes up to it slantwise from an elbow that hangs by the ribs, and the wrist goes on from it nearly straight.
   * It stands a little more upright than square to the eyes (`tip`): the hand lies on its back at a slant, and square it
   * would bend the wrist back. (It was up by the chin and out to the right, the elbow raised out to the side: stiff. Then low
   * before the chest, the forearm flat and the hand bent back and sideways under it: a tray, not a hand that reads.)
   */
  phone: { below: 0.72, aside: -0.1, far: 0.32, tip: 0.4 },
  /** and the elbow of that arm: down by the ribs, only a little out and forward (seat space, from the shoulder) */
  phoneElbow: [-0.4, -1, -0.5] as [number, number, number],
  /**
   * and the phone's own up as it is held (seat space): its top to the holder's right, so the hand, which lies across its back
   * at the grip's turn (`HOLD.phone`), goes on from the forearm and is not wrung sideways at the wrist
   */
  phoneUp: [-0.62, 0.8, 0.42] as [number, number, number],
  /** the player's own phone, glanced at and put back: low in the view, to the right */
  glance: { below: 0.57, aside: -0.35, far: 0.38 },
  /** the phone held to be read and tapped: nearly straight ahead, square to the eyes, near */
  read: { below: 0.5, aside: -0.1, far: 0.36 },
  /** the phone of a player who is out, held low with tonight's notice on it: the table stays in view over it */
  notice: { below: 0.55, aside: -0.13, far: 0.37 },
  /** the arm that holds them stays bent: the wrist no further from its shoulder than this share of the arm's length */
  stretch: 0.92,
  /** how much of the arm's length the hand may be from the shoulder when it lays a card down */
  lay: 0.95,
  /** and when it takes a card from your own cards; the cards come at most this much nearer for it (metres) */
  reach: 0.93,
  closer: 0.12,
  /** and never nearer the eyes than this (metres) */
  least: 0.24,
  /** the cards come in to the other hand for a card to be drawn: an arm 0.88 of this long (metres) reaches them where they are */
  take: 0.52,
};

/** The can and the dice cup in the hand: how wide they are where the hand goes round them. `clear` while it comes round. */
export const ROUNDS = {
  can: { radius: CAN.radius, slope: 0, clear: 0 } as RoundHold,
  cup: { radius: CUP.mouth + ((CUP.crown - CUP.mouth) * CUP.grip) / CUP.height, slope: (CUP.crown - CUP.mouth) / CUP.height, clear: 0 } as RoundHold,
};

/** How a cup is moved over its dice (seat space, metres and radians). */
interface CupPose {
  /** where the middle of its mouth is from where it stands */
  x: number;
  y: number;
  z: number;
  /** tipped back, its near edge up (about the line across the seat), and to the player's right */
  back: number;
  side: number;
}
const CUP_DOWN: CupPose = { x: 0, y: 0, z: 0, back: 0, side: 0 };

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const _ahead = new THREE.Vector3();
const _away = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _euler = new THREE.Euler();
/** 0 to 1, with a soft start and end */
const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** The player's view on its way (world space). */
export interface Flight {
  eye: THREE.Vector3;
  at: THREE.Vector3;
  /** 0 the head's own view, 1 this one */
  share: number;
  /** how narrow the lens gets there (degrees) */
  fov: number;
}

/** Whoever's cards are looked at. */
export interface Watched {
  /** the middle of their cards as they are now (world) */
  cards: (out?: THREE.Vector3) => THREE.Vector3;
  /** their eyes (world, live) */
  eyes: THREE.Vector3;
  /** it is the player, who sees the face come */
  own: boolean;
}

/** How this character's props sit in the hand: the hand goes where the prop has to be. */
export interface Holds {
  fan: Hold;
  card: Hold;
  phone: Hold;
  /** a change request and a red slip, by their near edge */
  paper?: Hold;
  slip?: Hold;
}

/** An out seat between things: lids low, the brows a little up, the mouth shut and pulled down. */
const TIRED: Face = { eyeBlinkLeft: 0.38, eyeBlinkRight: 0.38, browInnerUp: 0.32, mouthFrownLeft: 0.24, mouthFrownRight: 0.24, mouthPressLeft: 0.1, mouthPressRight: 0.1, mouthSmileLeft: 0, mouthSmileRight: 0 };

/** What an out seat does (game/stuck.ts picks): its phone, the head in its hands, the eyes rubbed, the ceiling, a sip, a sigh, the chin on a hand. */
export type StuckKind = 'phone' | 'hands' | 'eyes' | 'ceiling' | 'sip' | 'sigh' | 'chin';

function goal(position: [number, number, number], fingers: [number, number, number], palm: [number, number, number], curl: number, elbow: [number, number, number]): HandGoal {
  return {
    position: new THREE.Vector3(...position),
    fingers: new THREE.Vector3(...fingers).normalize(),
    palm: new THREE.Vector3(...palm).normalize(),
    curl,
    elbow: new THREE.Vector3(...elbow),
  };
}

/** Where the player holds the odd fruit to bite it, from their lips (metres): in the lower part of the picture. */
const OWN_FRUIT = new THREE.Vector3(-0.03, -0.035, 0.15);

/** Where the player holds their can to read it, from their lips (metres). */
const OWN_CAN = new THREE.Vector3(-0.035, 0.03, 0.28);

/**
 * The small acts between the main gestures (what a bot's `act` frame names): eyes, head, face, a little of the upper
 * body and at most the free right hand. Tense, tired, wary people: nothing large.
 */
export const ASIDES = [
  'look_cards', 'sort_cards', 'hover_card', 'look_seat', 'stare', 'avert_gaze', 'look_pile', 'peek_neighbor', 'look_phone', 'phone_hover',
  'nod', 'shake_head', 'shrug', 'smirk', 'fidget', 'wipe_brow', 'gulp', 'sip_drink', 'lean_in', 'lean_back', 'tap_table', 'sigh', 'laugh',
  'slump', 'celebrate',
] as const;
export type Aside = (typeof ASIDES)[number];

/** Where somebody's eyes go between gestures, decided outside: the same on every page of a match (game/glances.ts). */
export interface Guide {
  /** a person's eyes, their own cards, or the table before them */
  on(): THREE.Vector3 | 'cards' | null;
  /** whom they look at when they look at somebody */
  company(): THREE.Vector3 | null;
  /** they look at whoever speaks or acts just now */
  heeds(): boolean;
  /** 0 to 1, for this look: `what` tells the questions apart */
  chance(what: number): number;
  /** how long this look has lasted (seconds) */
  since(): number;
}

export interface AsideOptions {
  /** how long it lasts in all (0.6 to 6 s; each act has its own default) */
  seconds?: number;
  /** 0 barely there, 1 as much as a small act gets (default 0.5) */
  intensity?: number;
  /** whom it is about (world space, their eyes); without it whoever has the table's attention */
  target?: THREE.Vector3 | null;
}

const ASIDE_SECONDS: Record<Aside, number> = {
  look_cards: 1.6, sort_cards: 2.3, hover_card: 1.7, look_seat: 1.5, stare: 2.4, avert_gaze: 1.6, look_pile: 1.4, peek_neighbor: 1.9, look_phone: 1.6,
  phone_hover: 1.9, nod: 1.1, shake_head: 1.4, shrug: 1.4, smirk: 1.6, fidget: 2, wipe_brow: 2, gulp: 1.2, sip_drink: 2.3, lean_in: 2, lean_back: 2.2,
  tap_table: 1.4, sigh: 2.1, laugh: 1.4, slump: 2.6, celebrate: 1.5,
};

function scaled(face: Face, amount: number): Face {
  const out: Face = {};
  for (const key in face) out[key] = face[key] * amount;
  return out;
}

/** how far the wrist is off the table when the knuckles of a fist touch it (metres) */
const KNOCK = 0.069;

/**
 * Table-game acting on top of a Puppet: named gestures built from timed cues.
 *
 * Beats tell the owner of the props when to move them:
 * `reset` (a gesture was cut short: put down whatever the right hand holds),
 * `holdCards` (the hand of cards goes into the left hand), `putCards` (laid face down in
 * front of the player), `layCards` (tossed towards the middle of the table),
 * `offer` (push the top card out of the fan), `take` (the right hand has it),
 * `release` (it is on the table),
 * `phone` / `phoneAway` (picked up / put back), `impact` (a hand hit the table),
 * `knock` / `tap` (a knuckle, a fingertip on it),
 * `canReady` / `can` / `canAway` (the hand comes round the can / has it / it stands again), `gulp`, `cupReady` / `cup` /
 * `cupAway` the same for the dice cup, `cupShut` (the tray goes with the cup from here: it is shaken),
 * `thrown` (the cup is down again on new dice),
 * `itemReady` / `item` / `itemLoose` / `itemAway` (the hand opens for a thing of the item mode, `thing` / has it / opens a little / lets go), and what
 * happens with it: `bite`, `crack` (the neck comes out a bit), `stretch` (it goes over the table), `over` (the face is over the cards), `snap` (it goes back), `sealDown`, `wokDown` (it is on the glass and goes), `feed` (the card is let go of over the slot).
 * The jammer is the left hand's: `leftReady` / `left` / `leftAway`, and `jam` (its switch). A call: `ear` (the phone goes there), `dots` (it
 * comes down again), `gone`: one of the red dots goes out.
 */
export class Performer {
  onBeat: (beat: string) => void = () => {};
  /** Point the character returns its attention to between gestures. */
  readonly attention = new THREE.Vector3();
  /**
   * Where the right thumb lands on the card the fan hand is offering, with that
   * card's orientation (world space). Set by whoever owns the cards.
   */
  grab: ((position: THREE.Vector3, quaternion: THREE.Quaternion) => boolean) | null = null;
  /** Where this character's phone lies on the table (seat space, centre of the phone). */
  readonly phoneSpot = new THREE.Vector3();
  /** Where a hand of cards is tossed (seat space, on the table top). */
  readonly tossSpot = new THREE.Vector3();
  /** Where the cards lie when the player puts them down (seat space, on the table top). */
  readonly laySpot = new THREE.Vector3();
  /** Where the can stands, and in the dice game the cup (seat space, on the table top). */
  readonly canSpot = new THREE.Vector3();
  readonly cupSpot = new THREE.Vector3();
  busy = false;
  /** the dice game: no cards and no phone on the table, a cup in front instead */
  dice = false;

  private cues: Cue[] = [];
  private clock = 0;
  /** The eyes of whoever watches from a seat at this table (world space, kept up to date by the owner): met now and then. */
  viewer: THREE.Vector3 | null = null;
  /** In a match: where the eyes go between gestures, the same on every page. Without one they go round by chance, and to `viewer`. */
  guide: Guide | null = null;
  /** whom they look at when they look at somebody */
  private get company(): THREE.Vector3 | null {
    return this.guide ? this.guide.company() : this.viewer;
  }
  /** a wait between the two: by chance, or always the same where every page has to agree */
  private pause(least: number, more: number): number {
    return least + more * (this.guide ? 0.5 : Math.random());
  }

  private glanceAt = 1 + Math.random() * 2;
  /** what the eyes are on: a point, or with `onCards` the character's own cards; neither is the middle of the table */
  private glance: THREE.Vector3 | null = null;
  private onCards = false;
  /** the eyes are on the phone in the right hand */
  private onPhone = false;
  /** whoever is speaking or acting, and for how much longer they hold the table's attention */
  private speaker: THREE.Vector3 | null = null;
  private speakerFor = 0;
  /** for how long they have had it, and after how long the eyes come up to them */
  private heard = 0;
  private late = 0;
  private readonly cardsAt = new THREE.Vector3();
  private holding = false;
  /** A pose that must not be broken by idle glances (slumped on the table, say). */
  private frozen = false;
  /** the cards are to be in the left hand, which is still on its way up from under the table */
  private pending = false;

  constructor(
    readonly puppet: Puppet,
    private readonly firstPerson: boolean,
    /** Places worth a glance now and then (world space). */
    private readonly interests: THREE.Vector3[],
    readonly holds: Holds,
  ) {
    const { seat, character } = puppet;
    this.attention.set(0, seat.tableHeight + 0.3, seat.reach).applyMatrix4(character.root.matrixWorld);
    this.phoneSpot.set(-0.035, seat.tableHeight + 0.008, seat.edge + 0.17);
    this.tossSpot.set(0.06, seat.tableHeight + TABLE_COVER + 0.0005, seat.edge + 0.42);
    this.laySpot.set(0.085, seat.tableHeight + TABLE_COVER + 0.0005, seat.edge + 0.2);
    // (beside the right hand, a little nearer than half way to the neighbour there)
    this.canSpot.set(-Math.sin(0.61) * 0.49, seat.tableHeight + TABLE_COVER + 0.0005, seat.reach - Math.cos(0.61) * 0.49);
    this.cupSpot.set(0.015, seat.tableHeight + TABLE_COVER + 0.0005, seat.edge + 0.2);
  }

  private get T(): number {
    return this.puppet.seat.tableHeight;
  }

  private get E(): number {
    return this.puppet.seat.edge;
  }

  private set(side: Side, value: HandGoal, rate = 9): void {
    const target = this.puppet.handGoal[side];
    target.position.copy(value.position);
    target.fingers.copy(value.fingers);
    target.palm.copy(value.palm);
    target.elbow.copy(value.elbow);
    target.curl = value.curl;
    this.puppet.handRate[side] = rate;
  }

  /** Turn the eyes to a point (world space), to the character's own cards, or with `null` back to the table. */
  private look(target: THREE.Vector3 | 'cards' | 'phone' | null): void {
    this.onCards = target === 'cards';
    this.onPhone = target === 'phone';
    this.glance = target === 'cards' || target === 'phone' ? null : target;
  }

  /** Someone at `point` (world space, their eyes) speaks or acts: they have this character's attention for a while. */
  notice(point: THREE.Vector3, seconds = 3): void {
    if (this.guide && (this.speaker !== point || this.speakerFor <= 0)) {
      this.heard = 0;
      this.late = 0.12 + 0.45 * this.guide.chance(0);
    }
    this.speaker = point;
    this.speakerFor = seconds;
    if (this.guide) return;
    // look up at them soon, but not as one with everybody else
    if (!this.busy && !this.frozen && !this.asideOn) this.glanceAt = Math.min(this.glanceAt, 0.12 + Math.random() * 0.45);
  }

  /** What somebody at another screen looks at: their eyes stay with it. Null: they go round by themselves. */
  attend(target: THREE.Vector3 | 'cards' | null): void {
    if (target === this.led) return;
    this.led = target;
    if (!this.busy && !this.frozen && !this.asideOn && !this.phoneUp) this.glanceAt = Math.min(this.glanceAt, 0.08);
  }
  private led: THREE.Vector3 | 'cards' | null = null;

  /**
   * Between gestures the eyes go round the table: mostly to people's eyes (whoever is speaking, then the viewer, then
   * the others), in between to the character's own cards and to the middle of the table. People get a small turn of
   * the head and the eyes do the rest; cards and table take the head down with them.
   */
  private lookAround(): void {
    if (this.guide) {
      this.follow(this.guide);
      return;
    }
    const { puppet } = this;
    const speaker = this.speakerFor > 0 ? this.speaker : null;
    if (this.phoneUp) {
      // the phone has them: a short look up at whoever is watching, now and then
      const up = Math.random() < 0.2 ? (speaker ?? this.company) : null;
      this.look(up ?? 'phone');
      this.glanceAt = up ? 0.4 + Math.random() * 0.5 : 1.4 + Math.random() * 1.8;
      puppet.headFollow = up ? 0.35 : 0.85;
      puppet.headRate = 6;
      return;
    }
    const before = this.onCards ? 'cards' : this.glance;
    if (this.led) {
      // (a short look down at the cards now and then: nobody stares without a break)
      const off = before === this.led && this.led !== 'cards' && Math.random() < 0.3;
      this.look(off ? 'cards' : this.led);
      this.glanceAt = off ? 0.5 + Math.random() * 0.4 : 1.8 + Math.random() * 2;
      puppet.headFollow = 0.85;
      puppet.headRate = 5;
      return;
    }
    const roll = Math.random();
    let target: THREE.Vector3 | 'cards' | null;
    if (speaker && roll < 0.58) target = speaker;
    else if (this.company && roll < (speaker ? 0.74 : 0.4)) target = this.company;
    else if (this.interests.length && roll < (speaker ? 0.8 : 0.6)) target = this.interests[Math.floor(Math.random() * this.interests.length)];
    else if (roll < 0.86) target = 'cards';
    else target = null;
    // not the same thing twice running: back to the cards in between
    if (target === before) target = before === 'cards' ? (speaker ?? this.company ?? null) : 'cards';
    this.look(target);
    const person = target !== null && target !== 'cards';
    this.glanceAt = person ? 1.3 + Math.random() * 1.9 : 0.8 + Math.random() * 1.1;
    puppet.headFollow = person ? 0.62 : 0.8;
    puppet.headRate = person ? 5 : 6;
  }

  /** The same with a guide, asked for every picture: what it says now is where they look. */
  private follow(guide: Guide): void {
    const { puppet } = this;
    const speaker = this.speakerFor > 0 && this.heard >= this.late && guide.heeds() ? this.speaker : null;
    // (a short look up from the phone, or from whoever they have turned to down at the cards)
    const short = guide.since() < 0.8 ? guide.chance(1) : 1;
    let want: THREE.Vector3 | 'cards' | 'phone' | null;
    if (this.phoneUp) want = short < 0.2 ? (speaker ?? this.company ?? 'phone') : 'phone';
    else if (this.led) want = short < 0.16 ? 'cards' : this.led;
    else want = speaker ?? guide.on();
    if (want === (this.onCards ? 'cards' : this.onPhone ? 'phone' : this.glance)) return;
    this.look(want);
    const person = want !== null && typeof want !== 'string';
    puppet.headFollow = want === 'phone' || this.led ? 0.85 : this.phoneUp ? 0.35 : person ? 0.62 : 0.8;
    puppet.headRate = person && !this.phoneUp ? 5 : 6;
  }

  private face(name: keyof typeof FACES): void {
    this.puppet.faceGoal = expressionFor(name, this.puppet.character.manifest.id);
  }

  /**
   * Start a gesture. What the right hand is busy with, the can or the cup, is put back first (`keep` for a gesture that
   * goes on with the cup it has), and the gesture's own moves come after that.
   */
  private play(cues: Cue[], keep = false): void {
    // a gesture wins over a small act
    this.endAside();
    this.takeUp();
    this.steer = null;
    this.phoneHeld = null;
    this.neckRate = 26;
    this.neckGoal.set(0, 0, 0);
    this.puppet.facing = null;
    // (a lean in over the cards turned up goes on to its end)
    if (this.flight !== this.closer?.flight) this.flight = null;
    this.puppet.pointing.r = 0;
    let first: Cue[] = [];
    if (this.hasCan) first = this.canBack(0, true);
    else if (this.hasCup && !keep) first = this.cupBack(0);
    else if (!keep) this.onBeat('reset');
    this.lead = first.length ? first.reduce((last, cue) => Math.max(last, cue.at), 0) + 0.02 : 0;
    this.cues = [...first, ...cues.map((cue) => ({ ...cue, at: cue.at + this.lead }))].sort((a, b) => a.at - b.at);
    this.clock = 0;
    this.busy = true;
    this.sipping = false;
    if (!this.turning) this.lifting = false;
  }

  /** Where the right hand is going, worked out every frame while something else moves (the head, a shaken cup). */
  private steer: ((time: number, dt: number) => void) | null = null;
  /** how long into its cues the gesture itself begins (after what had to be put back first) */
  private lead = 0;

  private seatPoint(x: number, y: number, z: number): THREE.Vector3 {
    return new THREE.Vector3(x, y, z).applyMatrix4(this.puppet.character.root.matrixWorld);
  }

  /**
   * A hand goal that holds a thing where it has to be: its grip point (the spot
   * under the thumb pad) at `point`, its own up along `up` and the side the
   * thumb is on facing `normal`. `flat` 1 is the laid-flat form of the grip,
   * `back` draws the hand back along its fingers. All in seat space.
   */
  private holdAt(side: Side, hold: Hold, point: THREE.Vector3, up: THREE.Vector3, normal: THREE.Vector3, elbow: [number, number, number], flat = 0, back = 0): HandGoal {
    const { local, tilt } = this.puppet.gripOffset(side, hold, flat);
    const n = normal.clone().normalize();
    // the fingers run behind the thing at the hold's turn from its own up; the palm stands off it by the grip's tilt
    const along = up.clone().addScaledVector(n, -up.dot(n)).normalize().applyAxisAngle(n, -hold.turn);
    const x = along.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(n, -Math.sin(tilt));
    const z = along.clone().multiplyScalar(Math.sin(tilt)).addScaledVector(n, Math.cos(tilt));
    const y = new THREE.Vector3().crossVectors(z, x);
    const wrist = point.clone().addScaledVector(along, -back).addScaledVector(x, -local.x).addScaledVector(y, -local.y).addScaledVector(z, -local.z);
    // a thing held in the fork of the thumb: the palm itself is turned back from the thing's plane, about the fingers' line
    const roll = hold.shape.roll * (1 - flat);
    const palm = z.clone().multiplyScalar(Math.cos(roll)).addScaledVector(y, -(side === 'l' ? 1 : -1) * Math.sin(roll));
    return { position: wrist, fingers: x, palm, curl: 0, elbow: new THREE.Vector3(...elbow) };
  }

  /**
   * A hand goal that holds a thing up to be looked at: on a line from the holder's own eyes (`below` level and
   * `aside` to the left of straight ahead), its face square to them, as far out as `far` or as the arm holds it with
   * the elbow still bent. With `tip` its face is turned down off square by that much (radians): it stands more upright, its
   * top towards the eyes.
   */
  private heldUp(side: Side, hold: Hold, where: { below: number; aside: number; far: number; tip?: number }, up: THREE.Vector3, elbow: [number, number, number]): HandGoal {
    const { eye, shoulder } = this.puppet.seated;
    const line = V(Math.sin(where.aside) * Math.cos(where.below), -Math.sin(where.below), Math.cos(where.aside) * Math.cos(where.below));
    const normal = line.clone().negate();
    if (where.tip) {
      const lift = V(0, 1, 0).addScaledVector(normal, -normal.y).normalize();
      normal.multiplyScalar(Math.cos(where.tip)).addScaledVector(lift, -Math.sin(where.tip));
    }
    const reach = this.puppet.armLength * OWN.stretch;
    for (let far = where.far; ; far -= 0.01) {
      const hand = this.holdAt(side, hold, eye.clone().addScaledVector(line, far), up, normal, elbow);
      if (far <= OWN.least || hand.position.distanceTo(shoulder[side]) <= reach) return hand;
    }
  }

  /**
   * The hand that holds the fan. Seen from across the table: low over the table edge, cards tilted back towards the
   * holder's eyes. Your own: up in the lower part of the view, faces square to your eyes (the cards then cover the
   * fingers behind them and the palm they lie on); with `taking`, down and in to where the other hand comes over the
   * top of them with its arm still bent, which for a short arm is lower than where they are read.
   */
  private fanHand(low = !this.firstPerson, taking = false, closer = 0): HandGoal {
    const { fan } = this.holds;
    if (low) return this.holdAt('l', fan, V(0.13, this.T + 0.1, this.E + 0.1), V(-0.06, 0.93, 0.36), V(0.12, 0.36, -0.93), [0.85, -1, -0.2]);
    // (shown flat over the picture instead: the hand rests at the table's edge, and gives a card from there too: up in the view it
    // would be the hand seen twice)
    if (this.flatOn) return this.downLeft();
    const read = this.heldUp('l', fan, OWN.fan, V(-0.05, 0.9, 0.42), [0.9, -1, -0.1]);
    if (!taking) return read;
    // (the cards more upright than they are read: their top edge is then nearer. The other hand has to come over it
    // and draw a card up out of them, and the cards stay within 0.88 of that arm's length for it.)
    const near = THREE.MathUtils.clamp(OWN.take - this.puppet.armLength * 0.88, 0, 0.18) + closer;
    const take = this.holdAt('l', fan, V(0.1 - near * 0.3, this.T + 0.2 - near * 0.35, this.E + 0.25 - near), V(-0.05, 0.9, 0.42), V(-0.2, 0.45, -0.87), [0.9, -1, -0.1]);
    // (never further out or higher than where they are read)
    take.position.z = Math.min(take.position.z, read.position.z);
    take.position.y = Math.min(take.position.y, read.position.y);
    return take;
  }

  get holdingCards(): boolean {
    return this.holding;
  }

  private flatOn = false;
  /** Your own cards are shown flat over the picture (the phone's way, game/fan.ts): the hand that holds them stays down. */
  set flat(on: boolean) {
    if (on === this.flatOn || !this.firstPerson) return;
    this.flatOn = on;
    if (this.holding && !this.engaged) this.set('l', this.fanHand(), 7);
  }

  /** The same for something somebody else does on the table behind the player's cards, for so many seconds (0: up again now). The player's own acts go first. */
  makeRoom(seconds: number): void {
    if (!seconds) {
      if (this.roomFor && !this.engaged) this.clearView(false);
      return;
    }
    if (!this.firstPerson || !this.holding || this.engaged) return;
    this.clearView(true);
    this.roomFor = seconds;
  }
  private roomFor = 0;

  /**
   * The player looks down at the table for a moment: the hand with their cards goes down to its edge on the left, out of the way
   * of what is to be seen, and comes up again. (The others hold theirs low as it is.)
   */
  private clearView(on: boolean): void {
    this.roomFor = 0;
    if (!this.firstPerson || !this.holding) return;
    this.set('l', on ? this.downLeft() : this.fanHand(), on ? 9 : 7);
  }

  /** Your own cards down at the table's edge on the left, out of the view. */
  private downLeft(): HandGoal {
    return this.holdAt('l', this.holds.fan, V(0.27, this.T + 0.05, this.E + 0.0), V(-0.1, 0.5, 0.86), V(-0.15, 0.82, -0.55), [0.9, -0.8, -0.3]);
  }

  /**
   * In the middle of something a new gesture should wait for: a gesture's own moves still to come, cards on their
   * way up into the hand, or slumped after a loss (until `rest`).
   */
  get engaged(): boolean {
    return this.pending || this.frozen || (this.busy && this.cues.some((cue) => !cue.tail));
  }

  /** Default seated posture: cards in the left hand or face down on the table, right hand on the table. */
  rest(holdingCards = this.holding && !this.dice): void {
    // (over a cup of dice nobody holds cards: a left hand up in front of the chest is where the cup is shaken)
    if (this.dice) holdingCards = false;
    this.onBeat('reset');
    if (!this.turning) this.lifting = false;
    this.phoneUp = false;
    this.phoneHeld = null;
    this.hasCan = this.hasCup = false;
    this.steer = null;
    this.neckGoal.set(0, 0, 0);
    this.puppet.facing = null;
    // (a lean in over the cards turned up goes on to its end)
    if (this.flight !== this.closer?.flight) this.flight = null;
    this.puppet.pointing.r = 0;
    this.asideOn = false;
    this.asideHand = false;
    this.asides = [];
    // a hand that is down in the lap without cards comes up over the edge first: the cards are in it once it is over
    // the table, not while it passes the chest
    this.pending = holdingCards && !this.holding && !this.puppet.overTable('l');
    this.holding = holdingCards;
    this.frozen = false;
    this.out = false;
    this.stuckGlanceLeft = 0;
    this.look(null);
    this.glanceAt = Math.min(this.glanceAt, this.pause(0.4, 0.8));
    this.cues = [];
    this.busy = false;
    this.puppet.flatten.l = 0;
    this.puppet.flatten.r = 0;
    this.set('l', holdingCards ? this.fanHand() : this.puppet.restHand('l'));
    if (!this.pending) this.onBeat(holdingCards ? 'holdCards' : 'putCards');
    this.set('r', this.puppet.restHand('r'));
    Object.assign(this.puppet.torsoGoal, { lean: 0.06, twist: 0, tilt: 0, sink: 0 });
    this.puppet.torsoRate = 5;
    this.puppet.headFollow = 0.75;
    this.puppet.headRate = 6;
    this.face('neutral');
  }

  // ---- small acts ----

  private asides: Cue[] = [];
  private asideClock = 0;
  private asideOn = false;
  /** the act has the right hand off its place on the table */
  private asideHand = false;
  /** how things were when the act began: it ends by putting them back */
  private asideKeep = { torso: { lean: 0.06, twist: 0, tilt: 0, sink: 0 }, torsoRate: 5, face: {} as Face, follow: 0.75, rate: 6, glance: null as THREE.Vector3 | null, onCards: false, onPhone: false };

  /** A small act is in progress. */
  get acting(): boolean {
    return this.asideOn;
  }

  /** Whatever a small act changed goes back to how it was. A gesture that starts ends the act this way. */
  private endAside(): void {
    if (!this.asideOn) return;
    const keep = this.asideKeep;
    this.asideOn = false;
    this.asides = [];
    Object.assign(this.puppet.torsoGoal, keep.torso);
    this.puppet.torsoRate = keep.torsoRate;
    this.puppet.faceGoal = keep.face;
    this.puppet.headFollow = keep.follow;
    this.puppet.headRate = keep.rate;
    this.glance = keep.glance;
    this.onCards = keep.onCards;
    this.onPhone = keep.onPhone;
    if (this.asideHand) {
      this.asideHand = false;
      this.puppet.flatten.r = 0;
      this.set('r', this.puppet.restHand('r'), 7);
    }
    this.glanceAt = Math.min(this.glanceAt, this.pause(0.3, 0.6));
  }

  /**
   * A small act between the main gestures. It never takes over: in the middle of a gesture, or in a pose that is held
   * (slumped after a loss), it is not done at all and this returns false; a gesture that starts while it runs ends it.
   * The player's own seat has none (they are the bots' doing).
   */
  aside(name: Aside, options: AsideOptions = {}): boolean {
    if (this.firstPerson || this.busy || this.frozen || this.pending) return false;
    if (this.out && name !== 'sigh') return false;
    if (name === 'sip_drink' && !this.phoneUp && !this.hasCup) {
      this.drink(1, 0.55);
      return true;
    }
    if (this.dice) {
      // (over a cup there are no cards to sort and no phone to glance at)
      if (name === 'look_cards' || name === 'sort_cards') {
        if (this.hasCup) return false;
        this.glanceCup(Math.min(2.4, Math.max(0.7, (options.seconds ?? 1.6) - 0.6)));
        return true;
      }
      if (name === 'hover_card' || name === 'look_phone' || name === 'phone_hover') name = 'look_pile';
    }
    this.endAside();
    const { puppet } = this;
    const k = 0.45 + 0.55 * Math.min(1, Math.max(0, options.intensity ?? 0.5));
    const T = Math.min(6, Math.max(0.6, options.seconds ?? ASIDE_SECONDS[name]));
    const keep = (this.asideKeep = {
      torso: { ...puppet.torsoGoal },
      torsoRate: puppet.torsoRate,
      face: { ...puppet.faceGoal },
      follow: puppet.headFollow,
      rate: puppet.headRate,
      glance: this.glance,
      onCards: this.onCards,
      onPhone: this.onPhone,
    });
    this.asideOn = true;
    this.asideClock = 0;
    // (the eyes are the act's until it is over)
    this.glanceAt = T + this.pause(0.4, 0.6);

    const root = puppet.character.root;
    // (world space to this seat's; its own copy: the moves that use it come later)
    const inverse = root.matrixWorld.clone().invert();
    const eye = puppet.seated.eye;
    const eyeWorld = this.seatPoint(eye.x, eye.y, eye.z);
    const person = options.target ?? (this.speakerFor > 0 ? this.speaker : null) ?? this.company ?? this.attention;
    // the side of this seat they are on (+1: the character's left)
    const side = Math.sign(person.clone().applyMatrix4(inverse).x) || 1;
    const sight = new THREE.Vector3().subVectors(person, eyeWorld).setY(0).normalize();
    const across = new THREE.Vector3(sight.z, 0, -sight.x);
    /** a point beside or above the one looked at: the head is moved by what the eyes are on */
    const off = (point: THREE.Vector3, dx: number, dy: number): THREE.Vector3 => point.clone().addScaledVector(across, dx).setY(point.y + dy);
    const down = (z: number): THREE.Vector3 => this.seatPoint(0, this.T + 0.01, this.E + z);
    const head = (follow: number, rate = 6): void => {
      puppet.headFollow = follow;
      puppet.headRate = rate;
    };
    const torso = (by: { lean?: number; twist?: number; tilt?: number; sink?: number }, rate = 4): void => {
      puppet.torsoGoal.lean = keep.torso.lean + (by.lean ?? 0) * k;
      puppet.torsoGoal.twist = keep.torso.twist + (by.twist ?? 0) * k;
      puppet.torsoGoal.tilt = keep.torso.tilt + (by.tilt ?? 0) * k;
      puppet.torsoGoal.sink = keep.torso.sink + (by.sink ?? 0) * k;
      puppet.torsoRate = rate;
    };
    const face = (value: Face, amount = 1): void => {
      puppet.faceGoal = scaled(value, amount * k);
    };
    // the right hand, when it is free (not holding the phone up)
    const free = !this.phoneUp && !this.hasCup;
    const rest = puppet.restHand('r');
    const hand = (value: HandGoal, rate = 7, flat = 0): void => {
      if (!free) return;
      this.asideHand = true;
      puppet.flatten.r = flat;
      this.set('r', value, rate);
    };
    const lifted = (dy: number, dz = 0, curl = rest.curl): HandGoal => ({ ...rest, position: rest.position.clone().add(V(0, dy, dz)), curl });
    /** near the cards without touching them: short of their top edge in the left hand, or over where they lie */
    const cards = (dx: number, dy: number): HandGoal => {
      if (this.holding) {
        const grip = puppet.grip.l.position.clone().applyMatrix4(inverse);
        // (a longer hand stops as much earlier)
        return goal([grip.x - 0.17 - (puppet.handSize.r - 1) * 0.1 + dx, grip.y + 0.06 + dy, grip.z - 0.09], [0.93, 0.36, 0.1], [-0.1, 0, 1], 0.35, [-0.9, -0.6, -0.2]);
      }
      const spot = this.laySpot;
      return goal([spot.x - 0.16 + dx, spot.y + 0.06 + dy, spot.z - 0.03], [0.95, -0.1, 0.25], [0.05, -1, 0.1], 0.25, [-0.9, -0.6, -0.4]);
    };
    /** before the face, a hand's breadth off it: the wrist `drop` below the eyes, the fingers rising by `slope` across it */
    const toFace = (dx: number, drop: number, slope = 0.54): HandGoal => goal([eye.x - 0.085 + dx, eye.y - drop, eye.z + 0.09], [0.84, slope, -0.06], [0.05, -0.1, -1], 0.15, [-0.7, -0.8, 0.2]);

    const cues: Cue[] = [];
    const on = (at: number, run: () => void): void => {
      cues.push({ at, run });
    };
    const back = Math.max(0.3, T - 0.5);
    switch (name) {
      case 'look_cards':
        on(0, () => {
          this.look('cards');
          head(0.85);
          torso({ lean: 0.025 });
          face(FACES.focus, 0.8);
        });
        break;
      case 'sort_cards': {
        on(0, () => {
          this.look('cards');
          head(0.85);
          face(FACES.focus, 0.7);
          hand(cards(0, 0), 6);
        });
        const moves = Math.max(1, Math.floor((back - 0.55) / 0.42));
        for (let i = 0; i < moves; i++) on(0.55 + i * 0.42, () => hand(cards(i % 2 ? -0.03 : 0.035, i % 2 ? 0 : 0.02), 9));
        on(back, () => hand(rest, 6));
        break;
      }
      case 'hover_card':
        on(0, () => {
          this.look('cards');
          head(0.85);
          face(FACES.nervous, 0.35);
          hand(cards(0.012, 0), 6);
        });
        on(T * 0.5, () => hand(cards(-0.025, 0.012), 4));
        on(back, () => hand(rest, 6));
        break;
      case 'look_seat':
        on(0, () => {
          this.look(person);
          head(0.62, 5);
        });
        break;
      case 'stare':
        on(0, () => {
          this.look(person);
          head(0.92, 4);
          torso({ lean: 0.05 }, 3);
          face(FACES.focus, 1.2);
        });
        break;
      case 'avert_gaze':
        on(0, () => {
          this.look(this.seatPoint(-side * 0.45, this.T + 0.02, this.E + 0.3));
          head(0.8, 7);
          face(FACES.nervous, 0.45);
        });
        // the eyes go back for a moment, the head does not
        on(T * 0.7, () => {
          this.look(person);
          head(0.3, 5);
        });
        break;
      case 'look_pile':
        on(0, () => {
          this.look(this.seatPoint(0, this.T + 0.01, puppet.seat.reach));
          head(0.85);
        });
        break;
      case 'peek_neighbor': {
        // their cards: under their eyes, at the height of a held hand
        const theirs = person.clone().setY(this.seatPoint(0, this.T + 0.2, 0).y);
        on(0, () => {
          this.look(theirs);
          head(0.5, 4);
          torso({ tilt: -side * 0.16, lean: 0.05 }, 3);
          face(FACES.focus, 0.5);
        });
        on(T * 0.72, () => {
          torso({}, 4);
          this.look('cards');
          head(0.8, 6);
        });
        break;
      }
      case 'look_phone':
        on(0, () => {
          this.look(this.seatPoint(this.phoneSpot.x, this.phoneSpot.y, this.phoneSpot.z));
          head(0.85);
        });
        break;
      case 'phone_hover': {
        const over = this.overPhone();
        over.position.y += 0.035;
        on(0, () => {
          this.look(this.seatPoint(this.phoneSpot.x, this.phoneSpot.y, this.phoneSpot.z));
          head(0.85);
          face(FACES.nervous, 0.4);
          hand(over, 5, 1);
        });
        on(T * 0.6, () => hand(rest, 5));
        break;
      }
      case 'nod': {
        on(0, () => {
          this.look(person);
          head(1, 12);
        });
        const nods = T < 1.4 ? 2 : 3;
        for (let i = 0; i < nods; i++) {
          on(0.14 + i * 0.36, () => this.look(off(person, 0, -0.16 * k * (i ? 0.7 : 1))));
          on(0.32 + i * 0.36, () => this.look(person));
        }
        break;
      }
      case 'shake_head': {
        on(0, () => {
          this.look(person);
          head(1, 12);
          face({ mouthFrownLeft: 0.3, mouthFrownRight: 0.3, browDownLeft: 0.25, browDownRight: 0.25, mouthPressLeft: 0.2, mouthPressRight: 0.2 });
        });
        for (let i = 0; i < 4; i++) on(0.1 + i * 0.28, () => this.look(off(person, (i % 2 ? -1 : 1) * 0.17 * k * (1 - i * 0.18), 0)));
        on(0.1 + 4 * 0.28, () => this.look(person));
        break;
      }
      case 'shrug':
        on(0, () => {
          this.look(person);
          head(0.7);
          face({ browInnerUp: 0.5, browOuterUpLeft: 0.5, browOuterUpRight: 0.5, mouthShrugLower: 0.6, mouthShrugUpper: 0.3, mouthFrownLeft: 0.25, mouthFrownRight: 0.25 });
          torso({ tilt: 0.05, lean: -0.02 });
          // (turned palm up over its own place and a little inwards: the can stands on its other side)
          hand(goal([rest.position.x + 0.045, this.T + 0.055, rest.position.z - 0.005], [0.12, 0.15, 0.95], [0.25, 0.95, -0.1], 0.15, [-0.9, -0.6, -0.3]), 9);
        });
        on(T * 0.6, () => {
          hand(rest, 6);
          face({});
        });
        break;
      case 'smirk':
        on(0, () => {
          this.look(person);
          head(0.6, 4);
          face(FACES.smirk, 1.2);
          torso({ tilt: 0.03 });
        });
        break;
      case 'fidget': {
        on(0, () => {
          this.look('cards');
          head(0.8);
          face(FACES.nervous, 0.3);
        });
        const shifts = Math.max(2, Math.floor(back / 0.34));
        for (let i = 0; i < shifts; i++) {
          on(i * 0.34, () => {
            hand(i % 2 ? lifted(0.02, -0.012, 0.2) : lifted(0.024, 0.02, 0.5), 7);
            torso({ twist: i % 2 ? -0.04 : 0.04 }, 5);
          });
        }
        on(back, () => hand(rest, 7));
        break;
      }
      case 'wipe_brow':
        on(0, () => {
          this.look(person);
          head(0.45, 4);
          face(FACES.nervous, 0.6);
          // across the forehead, over the brows
          hand(toFace(-0.045, -0.025, 0.28), 7);
        });
        on(0.75, () => hand(toFace(0.025, -0.025, 0.28), 5));
        on(back, () => hand(rest, 6));
        break;
      case 'gulp':
        on(0, () => {
          this.look(off(person, 0, -0.1));
          head(0.9, 5);
          face({ mouthPressLeft: 0.55, mouthPressRight: 0.55, mouthRollLower: 0.35, browInnerUp: 0.35, eyeWideLeft: 0.2, eyeWideRight: 0.2 });
        });
        // the chin dips with the swallow
        on(0.35, () => {
          this.look(off(person, 0, -0.22));
          face({ mouthPressLeft: 0.6, mouthPressRight: 0.6, mouthRollLower: 0.4, jawForward: 0.2, browInnerUp: 0.4 });
        });
        on(0.72, () => this.look(person));
        break;
      case 'sip_drink':
        // (a gesture of its own: see drink)
        break;
      case 'lean_in':
        on(0, () => {
          this.look(person);
          head(0.8, 4);
          torso({ lean: 0.11 }, 3);
          face(FACES.focus, 0.6);
        });
        break;
      case 'lean_back':
        on(0, () => {
          this.look(person);
          head(0.7, 4);
          torso({ lean: -0.12 }, 2.5);
          face({ eyeSquintLeft: 0.3, eyeSquintRight: 0.3, mouthPressLeft: 0.2, mouthPressRight: 0.2 });
        });
        break;
      case 'tap_table': {
        on(0, () => {
          this.look(person);
          head(0.5, 4);
        });
        const taps = Math.min(4, Math.max(2, Math.round(T / 0.45)));
        for (let i = 0; i < taps; i++) {
          on(0.1 + i * 0.26, () => hand(lifted(0.024, 0, 0.3), 14));
          on(0.22 + i * 0.26, () => hand(rest, 16));
          // (they are down again)
          on(0.33 + i * 0.26, () => this.onBeat('tap'));
        }
        break;
      }
      case 'sigh':
        on(0, () => {
          this.look(down(0.28));
          head(0.85, 3.5);
          torso({ sink: 0.02, lean: 0.035 }, 2.5);
          face({ jawOpen: 0.14, mouthFunnel: 0.22, eyeBlinkLeft: 0.35, eyeBlinkRight: 0.35, browInnerUp: 0.4, cheekPuff: 0.25 });
        });
        on(T * 0.55, () => {
          torso({ sink: 0.03, lean: 0.02 }, 2);
          face({ browInnerUp: 0.3, mouthFrownLeft: 0.2, mouthFrownRight: 0.2 });
        });
        break;
      case 'laugh':
        // a dry scoff, not a laugh among friends
        on(0, () => {
          this.look(person);
          head(0.7, 6);
          face({ ...FACES.smirk, jawOpen: 0.12, mouthSmileRight: 0.3, eyeSquintRight: 0.25 }, 0.9);
          torso({ lean: -0.03 }, 5);
        });
        on(0.2, () => torso({ lean: -0.03, sink: 0.012 }, 10));
        on(0.38, () => torso({ lean: -0.035 }, 10));
        on(0.56, () => torso({ lean: -0.03, sink: 0.01 }, 10));
        on(0.74, () => torso({ lean: -0.02 }, 8));
        on(T * 0.75, () => face(FACES.smirk, 0.6));
        break;
      case 'slump':
        on(0, () => {
          this.look(down(0.2));
          head(0.9, 3);
          torso({ sink: 0.03, lean: 0.07 }, 2.2);
          face(FACES.despair, 0.55);
        });
        break;
      case 'celebrate': {
        // kept to themselves: a closed fist over the table and half a smile
        const fist = (dy: number): HandGoal => goal([rest.position.x, this.T + 0.075 + dy, rest.position.z - 0.02], [-0.15, 0.2, 0.95], [1, 0, 0.15], 1, [-0.9, -0.6, -0.3]);
        on(0, () => {
          this.look(person);
          head(0.6, 5);
          face({ ...FACES.smirk, mouthSmileRight: 0.35, cheekSquintRight: 0.3 }, 1);
          torso({ lean: -0.04 }, 4);
          hand(fist(0.02), 10);
        });
        on(0.3, () => hand(fist(-0.01), 14));
        // (the fist opens over the table before the hand is laid down again)
        on(T * 0.6, () => hand(lifted(0.04), 7));
        on(T * 0.6 + 0.3, () => hand(rest, 6));
        break;
      }
    }
    on(T, () => this.endAside());
    this.asides = cues.sort((a, b) => a.at - b.at);
    return true;
  }

  /** The cards a hand on its way up is about to hold are in it from here on. */
  private takeUp(): void {
    if (!this.pending) return;
    this.pending = false;
    this.onBeat('holdCards');
  }

  /** The left hand over the spot where the cards lie: palm down, the thumb under their near edge. */
  private overCards(): HandGoal {
    const spot = this.laySpot;
    return this.holdAt('l', this.holds.fan, V(spot.x + 0.012, spot.y + 0.03, spot.z - 0.02), V(0, 0, 1), V(0, -1, 0), [0.9, -0.8, -0.4], 1);
  }

  /** Put the cards face down on the table in front of you. */
  lowerCards(): void {
    if (!this.holding) return;
    this.play([
      {
        at: 0,
        run: () => {
          this.puppet.flatten.l = 1;
          // (shown flat over the picture, they are not at the table either: the hand stays down)
          this.set('l', this.flatOn ? this.downLeft() : this.overCards(), 9);
          this.look(this.seatPoint(this.laySpot.x, this.laySpot.y, this.laySpot.z));
        },
      },
      {
        at: 0.42,
        run: () => {
          this.holding = false;
          this.onBeat('putCards');
        },
      },
      {
        at: 0.6,
        run: () => {
          this.set('l', this.puppet.restHand('l'), 7);
          this.look(null);
        },
      },
    ]);
  }

  /** Pick the cards up off the table and look at them. */
  raiseCards(): void {
    if (this.holding) return;
    this.play([
      {
        at: 0,
        run: () => {
          this.puppet.flatten.l = 1;
          // (shown flat over the picture, they are not at the table either: the hand stays down)
          this.set('l', this.flatOn ? this.downLeft() : this.overCards(), 9);
          this.look(this.seatPoint(this.laySpot.x, this.laySpot.y, this.laySpot.z));
        },
      },
      {
        at: 0.4,
        run: () => {
          this.holding = true;
          this.onBeat('holdCards');
        },
      },
      {
        at: 0.5,
        run: () => {
          this.puppet.flatten.l = 0;
          this.set('l', this.fanHand(), 8);
          this.look(null);
        },
      },
    ]);
  }

  /**
   * The right hand comes over the offered card and draws it up out of the fan, from `from` on: it has it .52 s later, and it is clear
   * of the others at .78.
   */
  private drawCard(from: number): Cue[] {
    const root = this.puppet.character.root;
    const { card } = this.holds;
    const point = new THREE.Vector3();
    const up = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    const toSeat = new THREE.Matrix4();
    const toSeatTurn = new THREE.Quaternion();
    // thumb on the face and index finger behind the top corner of the offered card, coming down over its top edge
    // (until the fingers close, the index finger stays `clear` behind the card's back: the hand is still moving and
    // turning, and a fingertip that rides on the back would cut into the card with every small lag of the arm. The
    // thumb is held open by as much more in front, from the 'reach' beat on, when the hand is off the table.)
    const reach = (back: number, clear: number): HandGoal | null => {
      if (!this.grab?.(point, turn)) return null;
      toSeat.copy(root.matrixWorld).invert();
      toSeatTurn.copy(root.getWorldQuaternion(new THREE.Quaternion())).invert();
      up.set(0, 1, 0).applyQuaternion(turn).applyQuaternion(toSeatTurn);
      normal.set(0, 0, 1).applyQuaternion(turn).applyQuaternion(toSeatTurn);
      point.applyMatrix4(toSeat).addScaledVector(normal, -clear);
      // (the fan may still be on its way: the card will be where the hand that holds it is going)
      point.add(this.puppet.handGoal.l.position).sub(this.puppet.handAt('l'));
      return this.holdAt('r', card, point, up, normal, [-0.8, -0.7, -0.3], 0, back);
    };
    return [
      {
        at: from,
        run: () => {
          this.onBeat('offer');
          // your own cards come down and in to the other hand: as near as that arm needs to come over their top edge
          // and to draw a card up out of them with the elbow still bent (arm length alone does not tell: it is the
          // shoulder's place too, how broad the player is and how far forward they sit)
          let hand: HandGoal | null = null;
          for (let closer = 0; ; closer += 0.015) {
            if (this.firstPerson) this.set('l', this.fanHand(false, true, closer), 12);
            hand = reach(0.07, 0.016);
            if (!hand || !this.firstPerson || closer >= OWN.closer) break;
            const drawn = this.holdAt('r', card, point.clone().addScaledVector(up, 0.085).addScaledVector(normal, 0.012 - 0.01), up, normal, [-0.8, -0.7, -0.3]);
            const shoulder = this.puppet.seated.shoulder.r;
            if (Math.max(hand.position.distanceTo(shoulder), drawn.position.distanceTo(shoulder)) <= this.puppet.armLength * OWN.reach) break;
          }
          if (hand) this.set('r', hand, 10);
          this.look('cards');
          this.puppet.headFollow = 0.8;
        },
      },
      { at: from + 0.14, run: () => this.onBeat('reach') },
      {
        at: from + 0.3,
        run: () => {
          const hand = reach(0, 0.016);
          if (hand) this.set('r', hand, 16);
        },
      },
      {
        at: from + 0.42,
        run: () => {
          // close on the card, not quite onto it: it comes into the fingers when they take it
          const hand = reach(0, 0.006);
          if (hand) this.set('r', hand, 16);
        },
      },
      { at: from + 0.52, run: () => this.onBeat('take') },
      {
        at: from + 0.58,
        run: () => {
          // straight out of the fan along the card, and a little towards the holder
          point.addScaledVector(up, 0.085).addScaledVector(normal, 0.012);
          this.set('r', this.holdAt('r', card, point, up, normal, [-0.8, -0.7, -0.3]), 15);
        },
      },
    ];
  }

  /** Pull the top card from the fan and lay it face down near the middle of the table. */
  playCard(): void {
    const { card } = this.holds;
    if (!this.holding) {
      this.raiseCards();
      return;
    }
    this.face('focus');
    this.play([
      ...this.drawCard(0),
      {
        at: 0.78,
        run: () => {
          // out over the table, face down, the far edge of the card lowest
          const fingers = V(0.12, -0.3, 0.95).normalize();
          const down = V(0, -0.953, -0.301);
          // (as far out as this arm reaches with the body leaning in and the elbow still a little bent: short arms lay
          // the card nearer)
          const turned = fingers.applyAxisAngle(down, card.turn);
          const { shoulder } = this.puppet.seated;
          const leaning = V(shoulder.r.x, shoulder.r.y - 0.01, shoulder.r.z + (0.24 - 0.06) * (shoulder.r.y - this.puppet.seat.seatHeight - 0.095));
          let far = this.puppet.seat.reach - 0.25;
          let hand = this.holdAt('r', card, V(-0.03, this.T + 0.045, far), turned, down, [-0.7, -0.8, -0.5]);
          while (far > this.E + 0.16 && hand.position.distanceTo(leaning) > this.puppet.armLength * OWN.lay) {
            far -= 0.01;
            hand = this.holdAt('r', card, V(-0.03, this.T + 0.045, far), turned, down, [-0.7, -0.8, -0.5]);
          }
          this.set('r', hand, 8);
          // and back up to be read
          if (this.firstPerson) this.set('l', this.fanHand(), 6);
          this.puppet.torsoGoal.lean = 0.24;
          this.look(this.seatPoint(-0.03, this.T, far));
        },
      },
      { at: 1.34, run: () => this.onBeat('release') },
      {
        at: 1.46,
        run: () => {
          this.home(7);
          this.puppet.torsoGoal.lean = 0.06;
          this.face('smirk');
          // and up at the table, to see how it lands with them
          this.look(this.speakerFor > 0 && this.speaker ? this.speaker : (this.company ?? null));
          this.puppet.headFollow = 0.65;
        },
      },
      ...(this.tall() ? [{ at: 1.76, run: () => this.set('r', this.puppet.restHand('r'), 7) }] : []),
      { at: 2.6, tail: true, run: () => this.face('neutral') },
    ]);
  }

  /** The right hand goes back to where it rests; over a bell and a spike it stays up until it is past them. */
  private home(rate: number): void {
    const rest = this.puppet.restHand('r');
    if (this.tall()) rest.position.set(rest.position.x + 0.02, this.T + 0.15, rest.position.z - 0.03);
    this.set('r', rest, rate);
  }

  /** Call the bluff: wind up and slam the table, glaring at the accused. */
  slam(accused?: THREE.Vector3): void {
    this.play([
      {
        at: 0,
        run: () => {
          this.set('r', goal([-0.24, this.T + 0.42, this.E + 0.04], [0.1, 0.5, 1], [0, -0.3, 1], 0.05, [-1, -0.6, -0.5]), 11);
          this.puppet.torsoGoal.lean = -0.04;
          this.face('accuse');
          if (accused) this.look(accused);
        },
      },
      {
        at: 0.3,
        run: () => {
          // aimed below the surface: the table stops the hand
          // (short of what it has used, if something lies there)
          const near = this.taken();
          this.set('r', goal([near ? -0.195 : -0.13, this.T - 0.02, this.E + (near ? 0.115 : 0.3)], [near ? 0.02 : 0.2, 0, 1], [0, -1, 0], 0, [-0.8, -1, -0.5]), 34);
          this.puppet.torsoGoal.lean = 0.28;
          this.puppet.torsoRate = 14;
        },
      },
      { at: 0.38, run: () => this.onBeat('impact') },
      {
        at: 1.5,
        run: () => {
          this.set('r', this.puppet.restHand('r'), 6);
          this.puppet.torsoGoal.lean = 0.06;
          this.puppet.torsoRate = 5;
          this.face('neutral');
          this.look(null);
        },
      },
    ]);
  }

  /**
   * Pick the phone up off the table, dread what is on it, put it back. With `hold` it stays in the hand, looked at,
   * until `putPhone`.
   */
  checkPhone(hold = false, low = false): void {
    const spot = this.phoneSpot;
    const { phone } = this.holds;
    // the phone lies face down, its top away from the player and a little to their left
    const lyingUp = V(Math.sin(0.12), 0, Math.cos(0.12));
    const lyingAcross = V(Math.cos(0.12), 0, -Math.sin(0.12));
    const over = (): HandGoal =>
      this.holdAt('r', phone, V(spot.x, spot.y + 0.03, spot.z).addScaledVector(lyingAcross, phone.anchor[0]).addScaledVector(lyingUp, phone.anchor[1] - 0.02), lyingUp, V(0, -1, 0), [-0.9, -0.8, -0.5], 1);
    // (anyone else's: the hand goes to it and brings it up gathering speed and slowing down, as a hand does; the player's own
    // keeps the goals it had, its screen is what they look at)
    const others = !this.firstPerson;
    const read = (): HandGoal => this.heldUp('r', phone, OWN.phone, V(...OWN.phoneUp), OWN.phoneElbow);
    this.play([
      {
        at: 0,
        run: () => {
          this.puppet.flatten.r = 1;
          if (!others) this.set('r', over(), 10);
          this.look(this.seatPoint(spot.x, spot.y, spot.z));
        },
      },
      // (up off the glass a little on the way, and down onto the phone)
      ...(others ? this.glide('r', over, 0, 0.4, 10, { arc: 0.035 }) : []),
      { at: 0.45, run: () => this.onBeat('phone') },
      {
        at: 0.62,
        run: () => {
          this.puppet.flatten.r = 0;
          // (your own phone, to choose on: before the eyes; anyone else's before their chest)
          if (!others) this.set('r', hold ? this.heldUp('r', phone, low ? OWN.notice : OWN.read, V(0, 1, 0), [-0.9, -1, -0.2]) : this.heldUp('r', phone, OWN.glance, V(0.04, 0.9, 0.42), [-0.9, -1, -0.2]), low ? 4 : 6);
          if (this.holding) this.set('l', this.fanHand(true), 6);
          this.puppet.torsoGoal.lean = low ? 0.05 : 0.1;
          if (low) this.puppet.faceGoal = { ...TIRED };
          else this.face('nervous');
          this.look(hold ? 'phone' : this.seatPoint(-0.03, this.T + 0.21, this.E + 0.15));
        },
      },
      ...(others ? this.glide('r', read, 0.62, 0.7, 6, { then: (goal) => hold && (this.phoneHeld = goal) }) : []),
      ...(hold ? [] : this.phoneBack(3.6, over)),
    ]);
    this.phoneUp = hold;
  }

  /**
   * The hand on its way from where it is to `to`, from `start` (the gesture's own time) for `seconds`: it gathers speed and
   * slows down again, as a hand does (a goal set at once sets off at full speed and creeps in), lifted by `arc` (metres) half
   * way. Steered; with another steer already going it is a plain goal at `rate`. `then` gets the goal it is left at; with `tail`
   * nothing waits for its end.
   */
  private glide(side: Side, to: () => HandGoal, start: number, seconds: number, rate: number, { arc = 0, then, tail = false }: { arc?: number; then?: (goal: HandGoal) => void; tail?: boolean } = {}): Cue[] {
    let mine: ((time: number) => void) | null = null;
    let end: HandGoal | null = null;
    return [
      {
        at: start,
        run: () => {
          const there = (end = to());
          if (this.steer) {
            this.set(side, there, rate);
            return;
          }
          const goal = this.puppet.handGoal[side];
          const from = { position: this.puppet.handAt(side).clone(), fingers: goal.fingers.clone(), palm: goal.palm.clone(), curl: goal.curl, elbow: goal.elbow.clone() };
          mine = (time) => {
            const k = smooth((time - start) / seconds);
            const position = from.position.clone().lerp(there.position, k);
            position.y += arc * Math.sin(Math.PI * k);
            const fingers = from.fingers.clone().lerp(there.fingers, k).normalize();
            const palm = from.palm.clone().lerp(there.palm, k).normalize();
            this.set(side, { position, fingers, palm, curl: from.curl + (there.curl - from.curl) * k, elbow: from.elbow.clone().lerp(there.elbow, k) }, 22);
          };
          this.steer = mine;
        },
      },
      {
        at: start + seconds,
        tail,
        run: () => {
          if (!end) return;
          if (mine && this.steer === mine) {
            this.steer = null;
            this.set(side, end, 12);
          }
          then?.(end);
        },
      },
    ];
  }

  /** the phone is in the hand, held up and looked at, until it is put back */
  private phoneUp = false;
  get holdingPhone(): boolean {
    return this.phoneUp;
  }

  /**
   * The thumb on the phone that is held up and looked at: over a message `at` (0 the top row of the list, 1 the bottom; null: lifted),
   * the list pulled down by `pull` (0 to 1). From across the table only the hand shows it: the phone dips and tips a little as the
   * thumb goes down the list, comes up and back as it is lifted, and the pull is a short stroke.
   */
  thumb(at: number | null, pull: number): void {
    if (!this.phoneUp || this.firstPerson || this.busy || this.frozen || this.asideOn) return;
    const where = { ...OWN.phone, below: OWN.phone.below + (at === null ? -0.025 : 0.025 * at) + 0.035 * pull, far: OWN.phone.far + (at === null ? 0.012 : 0) };
    const [ux, uy, uz] = OWN.phoneUp;
    const goal = this.heldUp('r', this.holds.phone, where, V(ux + (at === null ? 0 : 0.06 * (at - 0.5)), uy, uz), OWN.phoneElbow);
    // (a thumb that comes down on another message presses the phone down a little: `phoneLife`)
    if (at !== null && at !== this.thumbAt) this.tappedAt = this.lifeClock;
    this.thumbAt = at;
    this.phoneHeld = goal;
    this.set('r', goal, 5);
  }

  /**
   * The thumb goes to the message at `at` (as `thumb`) and comes down on it to open it: the phone dips under it, and for `seconds`
   * the one who holds it keeps nearly still, the breath held, the phone a little lower where the thumb pressed it (anyone else's).
   */
  press(at: number, seconds: number): void {
    if (!this.phoneUp || this.firstPerson) return;
    this.thumb(at, 0);
    this.tappedAt = this.lifeClock;
    this.stillUntil = this.lifeClock + seconds;
  }
  /** until when (`lifeClock`) the phone is held still, and how still it is now (0 to 1) */
  private stillUntil = -1;
  private stillness = 0;

  /** The pose of the phone held up between gestures (anyone else's), that `phoneLife` keeps alive; null when the hand is on something else. */
  private phoneHeld: HandGoal | null = null;
  private lifeClock = 0;
  /** where this one's sway starts (from where they sit, so no two sway together) */
  private lifePhase: number | null = null;
  /** where the thumb is on the list, and when it last came down on a message (`lifeClock`) */
  private thumbAt: number | null = null;
  private tappedAt = -1;

  /**
   * A phone held up is never quite still: the hand rises and falls a few millimetres with the breath, drifts, the wrist tips it
   * a degree or two now and then, and it dips under the thumb as the thumb presses.
   */
  private phoneLife(dt: number): void {
    const held = this.phoneHeld;
    if (!held || !this.phoneUp || this.firstPerson) {
      this.phoneHeld = null;
      this.stillness = 0;
      return;
    }
    if (this.busy || this.frozen || (this.asideOn && this.asideHand)) return;
    const t = (this.lifeClock += dt);
    if (this.lifePhase === null) {
      const at = this.puppet.character.root.getWorldPosition(_away);
      this.lifePhase = at.x * 2.3 + at.z * 1.7;
    }
    const p = this.lifePhase;
    const press = (t - this.tappedAt) / 0.32;
    const dip = press >= 0 && press < 1 ? Math.sin(Math.PI * press) : 0;
    // (a message being opened: the breath held, the sway nearly gone, the phone a shade lower and tipped where it was pressed: `press`)
    const want = t < this.stillUntil ? 1 : 0;
    const still = (this.stillness += (want - this.stillness) * (1 - Math.exp(-(want ? 9 : 2.5) * dt)));
    const calm = 1 - 0.85 * still;
    const x = calm * (0.004 * Math.sin(0.37 * t + p) + 0.0015 * Math.sin(1.13 * t + 2 * p));
    const y = calm * (0.0035 * Math.sin(1.5 * t + p) + 0.002 * Math.sin(0.53 * t + 1.3 * p)) - 0.006 * dip - 0.004 * still;
    const z = calm * 0.003 * Math.sin(0.61 * t + 2.1 + p) + 0.003 * dip;
    // (its top away from them and back, about the line across the seat; and round a little about the upright)
    const tip = calm * 0.03 * Math.sin(0.47 * t + 0.8 + p) + 0.06 * dip + 0.025 * still;
    const turn = calm * 0.025 * Math.sin(0.29 * t + 1.7 * p);
    const q = _turn.setFromEuler(_euler.set(tip, turn, 0, 'YXZ'));
    const goal = this.puppet.handGoal.r;
    goal.position.copy(held.position).add(_ahead.set(x, y, z));
    goal.fingers.copy(held.fingers).applyQuaternion(q);
    goal.palm.copy(held.palm).applyQuaternion(q);
    goal.elbow.copy(held.elbow);
    goal.curl = held.curl;
  }

  /** The last part of looking at the phone: back onto the table where it lay. */
  private phoneBack(at: number, over: () => HandGoal, quick = false): Cue[] {
    const spot = this.phoneSpot;
    return [
      {
        at,
        run: () => {
          this.phoneUp = false;
          this.phoneHeld = null;
          this.puppet.flatten.r = 1;
          if (this.firstPerson) this.set('r', over(), quick ? 10 : 7);
          if (this.holding) this.set('l', this.fanHand(), 6);
          this.puppet.torsoGoal.lean = 0.06;
          this.face('neutral');
          this.look(this.seatPoint(spot.x, spot.y, spot.z));
        },
      },
      // (anyone else's goes down softly at both ends, as it came up)
      ...(this.firstPerson ? [] : this.glide('r', over, at, quick ? 0.4 : 0.52, quick ? 10 : 7)),
      {
        at: at + (quick ? 0.45 : 0.6),
        run: () => {
          this.onBeat('phoneAway');
          // (the hand comes up off the phone's back as it lets go, and goes to its rest over it, not across it: the thumb, on its
          // way, would lie in the phone. Down onto the table after, as a tail that nothing waits for)
          const off = over();
          this.set('r', { ...off, position: off.position.clone().setY(off.position.y + 0.012) }, 20);
        },
      },
      {
        at: at + (quick ? 0.55 : 0.7),
        run: () => {
          this.puppet.flatten.r = 0;
          const rest = this.puppet.restHand('r');
          if (this.firstPerson) this.set('r', { ...rest, position: rest.position.clone().setY(rest.position.y + 0.04) }, 6);
          this.look(null);
        },
      },
      ...(this.firstPerson
        ? [{ at: at + (quick ? 0.75 : 0.9), tail: true, run: () => this.set('r', this.puppet.restHand('r'), 6) }]
        : this.glide('r', () => this.puppet.restHand('r'), at + (quick ? 0.55 : 0.7), 0.5, 6, { arc: 0.03, tail: true })),
    ];
  }

  /** how far a phone that rings has crept from its place (seat space, metres, and turned, radians): kept up to date by the owner */
  readonly creep = { x: 0, z: 0, turn: 0 };

  /** The right hand over the phone where it lies (`now`: where it has crept to): palm down, coming down onto it. */
  private overPhone(now = false): HandGoal {
    const { creep } = this;
    const spot = this.phoneSpot.clone();
    if (now) spot.add(V(creep.x, 0, creep.z));
    const { phone } = this.holds;
    const yaw = 0.12 + (now ? creep.turn : 0);
    const lyingUp = V(Math.sin(yaw), 0, Math.cos(yaw));
    const lyingAcross = V(Math.cos(yaw), 0, -Math.sin(yaw));
    return this.holdAt('r', phone, V(spot.x, spot.y + 0.03, spot.z).addScaledVector(lyingAcross, phone.anchor[0]).addScaledVector(lyingUp, phone.anchor[1] - 0.02), lyingUp, V(0, -1, 0), [-0.9, -0.8, -0.5], 1);
  }

  /** Put the phone that is held up back on the table. */
  putPhone(): void {
    if (!this.phoneUp) return;
    this.phoneUp = false;
    const over = (): HandGoal => this.overPhone();
    // (it stays in the hand until it is over its place)
    this.play(this.phoneBack(0, over), true);
  }

  // ---- the can

  /** the can, or the cup, is in the right hand */
  private hasCan = false;
  /** a drink of their own choice: it can be cut short */
  private sipping = false;
  private hasCup = false;
  get holdingCup(): boolean {
    return this.hasCup;
  }

  /** Lean far enough for the right hand to get there (short arms have to), and at least this much. */
  private leanTo(goal: HandGoal, least: number, most = 0.32, side: Side = 'r'): void {
    const { puppet } = this;
    const short = goal.position.distanceTo(puppet.seated.shoulder[side]) - puppet.armLength * 0.95;
    puppet.torsoGoal.lean = Math.max(least, Math.min(most, 0.06 + Math.max(0, short) / 0.3));
  }

  /** The right hand round the can where it stands, `up` metres over the table and `away` metres back from it towards the body. */
  private atCan(up = 0, away = 0): HandGoal {
    const fingers = V(0.2, 0, 0.98);
    const hand = this.puppet.roundGoal('r', ROUNDS.can.radius, V(this.canSpot.x, this.T + CAN.grip + up, this.canSpot.z), V(0, 1, 0), fingers, V(-0.9, -0.9, -0.5));
    hand.position.addScaledVector(hand.fingers, -away * 0.8).addScaledVector(hand.palm, -away * 0.8);
    return hand;
  }

  /** On the way round behind the can: 0 on its near side, 1 on the far side of it from the body's middle. The fingers are in, so they pass behind it. */
  private roundCan(far: number): HandGoal {
    const { x, z } = this.canSpot;
    return {
      position: V(x + 0.055 - far * 0.18, this.T + 0.086 - far * 0.02, z - 0.18 + far * 0.028),
      fingers: V(0.05 - far * 0.05, 0, 1),
      palm: V(0.35 + far * 0.65, -0.95 + far * 0.9, 0).normalize(),
      curl: 1.15 - far,
      elbow: V(-0.95, -0.75, -0.6),
    };
  }

  /**
   * The can at the mouth, tipped by `tip` from upright (radians): its rim on the lower lip. `shown` (0 to 1) is for the
   * player's own: out before their eyes instead, its label to them.
   */
  private atMouth(tip: number, shown = 0): HandGoal {
    const { puppet } = this;
    const toSeat = new THREE.Matrix4().copy(puppet.character.root.matrixWorld).invert();
    const lips = puppet.mouthPosition(new THREE.Vector3()).applyMatrix4(toSeat);
    // (the player's own comes up in front of the lens, not into it: the hand low on the right, the can's foot rising)
    if (this.firstPerson) {
      lips.add(V(-0.012, -0.045, 0.13).lerp(OWN_CAN, shown));
      tip = Math.min(tip, 0.35 + (tip - 0.35) * 0.75) * (1 - shown * 0.8);
    }
    // up the can runs back to the face; `rise` is square to it, towards the upper side of the rim
    const up = V(0, Math.cos(tip), -Math.sin(tip));
    const rise = V(0, Math.sin(tip), Math.cos(tip));
    const top = lips.addScaledVector(rise, CAN.radius * 0.72).addScaledVector(up, -0.0145);
    const middle = top.addScaledVector(up, CAN.grip - CAN.height);
    return puppet.roundGoal('r', ROUNDS.can.radius, middle, up, this.firstPerson ? V(0.3, 0.2, 0.95) : V(0.5, 0.35, 0.8), V(-0.8, -1, 0.15));
  }

  /** A sip of their own is cut short: the can goes back at once, for something that has to come first. */
  hurry(): void {
    if (!this.sipping || !this.hasCan || this.frozen) return;
    // (`play` has the can put back first; after that the hand only has to be off it)
    this.play([], true);
    this.cues.slice(-2).forEach((cue) => (cue.tail = true));
  }

  /** The last part of a drink: the can back where it stood, the hand off it. */
  private canBack(at: number, quick = false): Cue[] {
    const { puppet } = this;
    const way = quick ? 0.36 : 0.5;
    return [
      {
        at,
        run: () => {
          this.steer = null;
          this.set('r', this.atCan(0.035), quick ? 12 : 8);
          this.leanTo(this.atCan(0), 0.08);
          puppet.headFollow = 0.75;
        },
      },
      { at: at + way, run: () => this.set('r', this.atCan(0.001), 14) },
      {
        at: at + way + 0.2,
        run: () => {
          this.hasCan = false;
          this.onBeat('canAway');
          this.set('r', this.atCan(0.004, 0.07), 11);
        },
      },
      { at: at + way + 0.38, run: () => this.set('r', { ...this.roundCan(1), curl: 0.9 }, 15) },
      { at: at + way + 0.6, run: () => this.set('r', this.roundCan(0), 13) },
      { at: at + way + 0.8, run: () => this.set('r', { ...puppet.restHand('r'), curl: 0.5, position: puppet.restHand('r').position.setY(this.T + 0.07) }, 10) },
      { at: at + way + 1, run: () => this.set('r', puppet.restHand('r'), 7) },
    ];
  }

  /**
   * Drink from the can: `gulps` swallows. How far it is tipped: 0.55 a sip, 1 to the last drop, the head back with it.
   * `bitter`: it was not their choice.
   */
  drink(gulps = 1, tip = 0.55, bitter = false): void {
    if (this.frozen) return;
    const { puppet } = this;
    const eye = puppet.seated.eye;
    const most = 0.75 + tip * 0.75;
    const at = 1.2;
    const end = at + 0.32 + gulps * 0.5;
    this.play([
      {
        at: 0,
        run: () => {
          this.look(this.seatPoint(this.canSpot.x, this.T + 0.08, this.canSpot.z));
          puppet.headFollow = 0.7;
          // back and round behind it with the fingers in, then forward along its far side: never through it. (Off the glass
          // with the fingers as they are, and they close once the hand is up: closed at once, a big hand's tips dug into the
          // table; and they open only on the near side, behind it: opened on the way across, they went into the can.)
          this.set('r', { ...this.roundCan(0), curl: 0.45 }, 20);
          this.leanTo(this.atCan(0), 0.1);
          if (bitter) this.face('nervous');
        },
      },
      { at: 0.07, run: () => this.set('r', this.roundCan(0), 20) },
      { at: 0.19, run: () => this.set('r', { ...this.roundCan(1), curl: 0.8 }, 18) },
      { at: 0.3, run: () => this.set('r', this.roundCan(1), 22) },
      {
        at: 0.36,
        // (the fingers straight along its far side; they close when the palm is there)
        run: () => {
          this.onBeat('canReady');
          this.set('r', this.atCan(0, 0.052), 16);
        },
      },
      { at: 0.58, run: () => this.set('r', this.atCan(0, 0.002), 18) },
      {
        at: 0.8,
        run: () => {
          this.hasCan = true;
          this.onBeat('can');
        },
      },
      {
        at: 0.88,
        run: () => {
          this.look(this.firstPerson ? null : this.seatPoint(0, eye.y + 0.02, 0.9));
          let tipped = 0.35;
          let shown = this.firstPerson ? 1 : 0;
          // (the player reads what it is first)
          const from = at + (this.firstPerson ? 0.4 : 0);
          this.steer = (time, dt) => {
            // it is raised first and tipped once it is there
            const want = time < from ? 0.35 : most;
            tipped += (want - tipped) * (1 - Math.exp(-(this.firstPerson ? 7 : 5) * dt));
            if (time >= from) shown *= Math.exp(-9 * dt);
            this.set('r', this.atMouth(tipped, shown), time < at - 0.1 ? 8 : 14);
          };
        },
      },
      {
        at,
        run: () => {
          this.look(this.seatPoint(0, eye.y + 0.1 + tip * 0.42, 0.75));
          puppet.headFollow = 0.8;
          puppet.headRate = 5;
          puppet.torsoGoal.lean = 0.04 - tip * 0.07;
          puppet.faceGoal = { mouthPucker: 0.35, mouthFunnel: 0.2, jawOpen: 0.06, ...(bitter ? { browInnerUp: 0.7, eyeSquintLeft: 0.5, eyeSquintRight: 0.5 } : {}) };
        },
      },
      // the swallows
      ...Array.from({ length: gulps }, (_, i) => ({
        at: at + 0.3 + i * 0.5,
        run: () => {
          this.onBeat('gulp');
          puppet.faceGoal = { mouthPucker: 0.4, mouthFunnel: 0.15, jawOpen: i % 2 ? 0.03 : 0.1, eyeBlinkLeft: bitter ? 0.75 : 0.4, eyeBlinkRight: bitter ? 0.75 : 0.4, ...(bitter ? { browInnerUp: 0.8, browDownLeft: 0.3, browDownRight: 0.3 } : {}) };
        },
      })),
      ...this.canBack(end),
      {
        at: end + 0.05,
        run: () => {
          this.look(this.seatPoint(this.canSpot.x, this.T + 0.08, this.canSpot.z));
          // (it was past its date)
          puppet.faceGoal = bitter ? { mouthFrownLeft: 0.6, mouthFrownRight: 0.6, noseSneerLeft: 0.5, noseSneerRight: 0.5, eyeSquintLeft: 0.6, eyeSquintRight: 0.6, mouthPressLeft: 0.4, mouthPressRight: 0.4 } : { mouthPressLeft: 0.3, mouthPressRight: 0.3 };
        },
      },
      {
        at: end + 1,
        run: () => {
          this.look(null);
          puppet.torsoGoal.lean = 0.06;
        },
      },
      { at: end + (bitter ? 1.9 : 1.2), tail: true, run: () => this.face('neutral') },
    ]);
    this.sipping = !bitter;
  }

  // ---- the dice cup

  /** The right hand round the cup as it stands at `pose`, `away` metres back from it. */
  private atCup(pose: CupPose, away = 0): HandGoal {
    const { cupSpot } = this;
    // tipped back it turns on the far edge of its mouth, tipped aside on the right one
    const turn = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), pose.side).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), pose.back));
    const pivot = V(pose.side > 0 ? -CUP.mouth * Math.min(1, pose.side * 3) : 0, 0, CUP.mouth * Math.min(1, pose.back * 3));
    const mouth = pivot.clone().sub(pivot.clone().applyQuaternion(turn));
    const up = V(0, 1, 0).applyQuaternion(turn);
    mouth.add(V(cupSpot.x + pose.x, this.T + CUP.floor + pose.y, cupSpot.z + pose.z));
    const fingers = V(0.42, 0, 0.91).applyQuaternion(turn);
    const hand = this.puppet.roundGoal('r', ROUNDS.cup.radius, mouth.addScaledVector(up, CUP.grip), up, fingers, V(-0.9, -0.75, -0.4));
    hand.position.addScaledVector(hand.palm, -away).addScaledVector(hand.fingers, -away * 0.5);
    return hand;
  }

  /** The hand to the cup and round it (nothing when it has it already). Returns when it has it. */
  private toCup(cues: Cue[]): number {
    if (this.hasCup) return 0;
    cues.push(
      {
        at: 0,
        run: () => {
          this.onBeat('cupReady');
          // (out of the way of the cup, whatever it was at)
          this.set('l', this.puppet.restHand('l'), 9);
          this.set('r', this.atCup({ ...CUP_DOWN, y: 0.012 }, 0.062), 13);
          this.leanTo(this.atCup(CUP_DOWN), 0.06);
          this.puppet.torsoRate = 9;
          this.look(this.seatPoint(this.cupSpot.x, this.T + 0.05, this.cupSpot.z));
          this.puppet.headFollow = 0.75;
        },
      },
      { at: 0.27, run: () => this.set('r', this.atCup(CUP_DOWN, 0.002), 16) },
      {
        at: 0.5,
        run: () => {
          this.hasCup = true;
          this.onBeat('cup');
        },
      },
    );
    return 0.56;
  }

  /** The cup back over its dice, the hand off it and at rest. */
  private cupBack(at: number): Cue[] {
    return [
      { at, run: () => this.set('r', this.atCup({ ...CUP_DOWN, y: this.cupHigh ? 0.05 : 0.004 }), this.cupHigh ? 11 : 9) },
      { at: at + (this.cupHigh ? 0.32 : 0.02), run: () => this.set('r', this.atCup({ ...CUP_DOWN, y: 0.0005 }), 13) },
      {
        at: at + (this.cupHigh ? 0.58 : 0.34),
        run: () => {
          this.hasCup = this.cupHigh = false;
          this.onBeat('cupAway');
        },
      },
      { at: at + (this.cupHigh ? 0.7 : 0.46), run: () => this.set('r', this.atCup({ ...CUP_DOWN, y: 0.012 }, 0.062), 11) },
      {
        at: at + (this.cupHigh ? 0.9 : 0.66),
        run: () => {
          this.set('r', this.puppet.restHand('r'), 7);
          this.puppet.torsoGoal.lean = 0.06;
          this.puppet.torsoRate = 5;
        },
      },
    ];
  }
  /** the cup is held clear of the dice (after a call), not just tipped */
  private cupHigh = false;

  /** Tip the cup back and look under it, until `coverDice`. */
  peekDice(): void {
    if (this.frozen || this.pending) return;
    const cues: Cue[] = [];
    const at = this.toCup(cues);
    cues.push({
      at,
      run: () => {
        // (your own you tip far enough to read; the others keep theirs low)
        this.set('r', this.atCup(this.firstPerson ? { x: 0, y: 0.012, z: 0.034, back: 0.92, side: 0 } : { x: 0, y: 0.004, z: 0.012, back: 0.55, side: 0 }), 8);
        this.leanTo(this.atCup(CUP_DOWN), this.firstPerson ? 0.1 : 0.17);
        this.puppet.torsoRate = 5;
        this.look(this.seatPoint(this.cupSpot.x, this.T + 0.01, this.cupSpot.z));
        this.puppet.headFollow = 0.9;
        if (!this.firstPerson) this.face('focus');
      },
    });
    this.play(cues, true);
  }

  /** The cup down over the dice again, the hand back at rest. */
  coverDice(): void {
    if (!this.hasCup) return;
    this.play(
      [
        ...this.cupBack(0),
        {
          at: 0.05,
          run: () => {
            this.look(null);
            this.face('neutral');
          },
        },
      ],
      true,
    );
  }

  /** A quick look under the cup. */
  glanceCup(seconds: number): void {
    this.peekDice();
    if (!this.busy) return;
    const at = this.lead + 0.6 + seconds;
    this.cues.push(...this.cupBack(at), {
      at: at + 0.05,
      run: () => {
        this.look(this.company ?? null);
        this.puppet.headFollow = 0.55;
        this.face('neutral');
      },
    });
    this.cues.sort((a, b) => a.at - b.at);
  }

  /** Cup and tray up in the hand, shaken, and down on the table: `thrown` says when there are new dice under it. */
  shakeDice(seconds = 0.85): void {
    if (this.frozen) return;
    const cues: Cue[] = [];
    const at = this.toCup(cues);
    const phase = Math.random() * 6;
    cues.push(
      {
        at,
        run: () => {
          this.cupHigh = false;
          this.onBeat('cupShut');
          this.leanTo(this.atCup(CUP_DOWN), 0.03);
          this.puppet.torsoRate = 5;
          if (!this.firstPerson) this.face('focus');
          this.look(this.speakerFor > 0 && this.speaker ? this.speaker : (this.company ?? null));
          this.puppet.headFollow = 0.5;
          this.steer = (time) => {
            const t = Math.max(0, time - at - 0.16);
            const much = Math.min(1, t / 0.12);
            const wave = t * Math.PI * 2 * 4.6 + phase;
            this.set('r', this.atCup({ x: Math.sin(wave) * 0.03 * much - 0.02, y: 0.105 + Math.sin(wave * 2) * 0.012 * much, z: Math.cos(wave) * 0.016 * much - 0.03, back: 0.06 * Math.sin(wave + 1) * much, side: 0.12 * Math.cos(wave) * much }), 26);
          };
        },
      },
      {
        at: at + 0.16 + seconds,
        run: () => {
          this.steer = null;
          this.set('r', this.atCup({ ...CUP_DOWN, y: 0.03 }), 18);
        },
      },
      { at: at + 0.3 + seconds, run: () => this.set('r', this.atCup({ ...CUP_DOWN, y: 0.0005 }), 24) },
      {
        at: at + 0.46 + seconds,
        run: () => {
          this.hasCup = false;
          this.onBeat('thrown');
        },
      },
      { at: at + 0.6 + seconds, run: () => this.set('r', this.atCup({ ...CUP_DOWN, y: 0.012 }, 0.062), 10) },
      {
        at: at + 0.82 + seconds,
        run: () => {
          this.set('r', this.puppet.restHand('r'), 7);
          this.puppet.torsoGoal.lean = 0.06;
          this.look(null);
          this.face('neutral');
        },
      },
    );
    this.play(cues, true);
  }

  /** The call: the cup comes off the dice and is held beside them, until `coverDice`. */
  liftCup(): void {
    if (this.frozen) return;
    const cues: Cue[] = [];
    const at = this.toCup(cues);
    cues.push(
      {
        at,
        run: () => {
          this.cupHigh = true;
          this.set('r', this.atCup({ x: 0, y: 0.075, z: 0, back: 0, side: 0 }), 11);
        },
      },
      {
        at: at + 0.22,
        run: () => {
          // (the player's own goes further out of the way: the dice of the whole table are to be seen past it)
          this.set('r', this.atCup(this.firstPerson ? { x: -0.185, y: 0.15, z: -0.06, back: 0.2, side: -0.15 } : { x: -0.115, y: 0.1, z: -0.03, back: 0.25, side: -0.2 }), 8);
          this.look(this.seatPoint(this.cupSpot.x, this.T, this.cupSpot.z));
          this.puppet.headFollow = 0.8;
          this.leanTo(this.atCup(CUP_DOWN), 0.1);
        },
      },
      { at: at + 0.6, run: () => this.look(null) },
    );
    this.play(cues, true);
  }

  /** Two raps of the knuckles on the table: said and done. */
  knock(): void {
    if (this.frozen) return;
    const { puppet } = this;
    const rest = puppet.restHand('r');
    // (the wrist this far off the table: a fist hangs lower from it than an open hand, and is made and opened in the air)
    const fist = (up: number, curl = 1.15): HandGoal => ({ ...rest, position: V(rest.position.x + 0.04, this.T + up, rest.position.z + 0.02), fingers: V(0.25, -0.22, 0.94).normalize(), palm: V(0.35, -0.94, 0), curl });
    this.play([
      {
        at: 0,
        run: () => {
          // (straight up first: tilted while it still lies there it would dig its little finger in)
          this.set('r', { ...rest, position: V(rest.position.x + 0.02, this.T + 0.14, rest.position.z) }, 16);
          puppet.torsoGoal.lean = 0.12;
          if (!this.firstPerson) this.face('focus');
          this.look(this.company ?? null);
        },
      },
      { at: 0.07, run: () => this.set('r', fist(0.125, 0.3), 18) },
      { at: 0.13, run: () => this.set('r', fist(0.125), 18) },
      { at: 0.3, run: () => this.set('r', fist(KNOCK), 30) },
      { at: 0.38, run: () => this.onBeat('knock') },
      { at: 0.43, run: () => this.set('r', fist(0.1), 20) },
      { at: 0.55, run: () => this.set('r', fist(KNOCK), 30) },
      { at: 0.63, run: () => this.onBeat('knock') },
      {
        at: 0.8,
        run: () => {
          this.set('r', fist(0.11, 0.5), 10);
          puppet.torsoGoal.lean = 0.06;
        },
      },
      { at: 0.92, run: () => this.set('r', { ...rest, position: rest.position.clone().setY(rest.position.y + 0.055) }, 12) },
      { at: 1.14, run: () => this.set('r', puppet.restHand('r'), 8) },
      {
        at: 1.5,
        tail: true,
        run: () => {
          this.look(null);
          this.face('neutral');
        },
      },
    ]);
  }

  /** Point at someone: you. */
  point(target: THREE.Vector3): void {
    const root = this.puppet.character.root;
    const to = target.clone().applyMatrix4(root.matrixWorld.clone().invert());
    const shoulder = this.puppet.seated.shoulder.r;
    // (at the face, a little under the eyes)
    const way = to.setY(to.y - 0.05).sub(shoulder).normalize();
    const far = this.puppet.armLength * 0.9;
    const hand = (reach: number): HandGoal => ({
      position: shoulder.clone().addScaledVector(way, reach),
      fingers: way.clone().setY(way.y + 0.14).normalize(),
      palm: V(0.55, -0.83, 0).addScaledVector(way, 0.83 * way.y - 0.55 * way.x).normalize(),
      curl: 0.1,
      elbow: V(-0.6, -1, -0.1),
    });
    this.play([
      {
        at: 0,
        run: () => {
          this.puppet.pointing.r = 1;
          const near = hand(far * 0.62);
          near.position.y = Math.max(near.position.y, this.T + 0.2);
          // (to whoever sits on the right the way is over the own can: up first)
          const rest = this.puppet.restHand('r').position;
          if (near.position.x < rest.x - 0.03 && !this.firstPerson) near.position.set(rest.x + 0.05, this.T + 0.32, rest.z);
          this.set('r', near, 14);
          this.look(target);
          this.puppet.headFollow = 0.8;
          this.face('accuse');
        },
      },
      {
        at: 0.22,
        run: () => {
          this.set('r', hand(far), 13);
          this.puppet.torsoGoal.lean = 0.13;
          this.puppet.torsoGoal.twist = THREE.MathUtils.clamp(Math.atan2(way.x, way.z) * 0.35, -0.4, 0.4);
          this.puppet.torsoRate = 7;
        },
      },
      {
        at: 1.5,
        run: () => {
          // the arm comes back over the table and the can, then down
          const back = this.puppet.restHand('r');
          this.set('r', { ...back, position: back.position.clone().setY(this.T + 0.2) }, 8);
          this.puppet.pointing.r = 0;
          this.puppet.torsoGoal.lean = 0.06;
          this.puppet.torsoGoal.twist = 0;
          this.puppet.torsoRate = 5;
          this.face('smirk');
        },
      },
      { at: 1.8, run: () => this.set('r', this.puppet.restHand('r'), 7) },
      { at: 2.8, tail: true, run: () => this.face('neutral') },
    ]);
  }

  // ---- the things of the item mode (Items.ts)

  /** Whether something of the item mode lies before this seat, where the right hand comes down. */
  taken: () => boolean = () => false;
  /** ... and whether it stands up (the bell and its spike). */
  tall: () => boolean = () => false;
  /** what the right hand goes for, or has */
  thing: TableItem | null = null;
  /** which way the thing is turned about its own up when it comes into the hand (radians) */
  thingTurn = 0;
  /** which way the wok is to be pushed (world), told when it is down */
  readonly pushWay = new THREE.Vector3(0, 0, 1);
  /** how far the head goes from where it would be (seat space): a neck drawn out */
  private readonly neckGoal = new THREE.Vector3();
  private neckRate = 26;
  /** the player's view leaves their head: where it is, what it looks at, and how far it has gone over to that (Stage.ts) */
  flight: Flight | null = null;
  /** the player wants no movement of the view (told by the system): it cuts instead of travelling */
  still = false;
  /** the player leaning in over the table to read what was turned up (`leanIn`) */
  private closer: { at: THREE.Vector3; time: number; seconds: number; fov: number; reach: number; flight: Flight } | null = null;

  /**
   * The player's view goes in over the table to the cards at `at` (world) for `seconds`, a `reach` of the way, the lens narrowing
   * to `fov`, and back: a turned-up card is read at the glass's middle. Not while the view is already elsewhere, nor with the phone
   * up in the hand (the view would go through it).
   */
  leanIn(at: THREE.Vector3, seconds: number, fov: number, reach = 0.5): void {
    if (!this.firstPerson || this.phoneUp || (this.flight && this.flight !== this.closer?.flight)) return;
    const flight: Flight = { eye: new THREE.Vector3(), at: at.clone(), share: 0, fov };
    this.closer = { at: at.clone(), time: 0, seconds, fov, reach, flight };
    this.flight = flight;
  }

  private leaning(dt: number): void {
    const closer = this.closer;
    if (!closer) return;
    if (this.flight !== closer.flight) {
      // (something else took the view)
      this.closer = null;
      return;
    }
    closer.time += dt;
    // (the phone comes up meanwhile: back at once, the hand would be in the lens)
    if (this.phoneUp && closer.time < closer.seconds - 0.55) closer.seconds = closer.time + 0.55;
    const { eye } = this.puppet.seated;
    // (a little over to the right: the cards in the left hand stay out of the way)
    const from = this.seatPoint(eye.x - 0.07, eye.y, eye.z);
    closer.flight.eye.copy(from).lerp(closer.at, closer.reach);
    closer.flight.eye.y = Math.max(closer.flight.eye.y, closer.at.y + 0.3);
    closer.flight.share = this.still ? (closer.time < closer.seconds ? 1 : 0) : smooth(closer.time / 0.5) * smooth((closer.seconds - closer.time) / 0.55);
    if (closer.time >= closer.seconds) {
      this.flight = null;
      this.closer = null;
    }
  }

  /** The right hand goes over the edge and down beside the chair, where nobody sees what it takes. Returns when it has it. */
  private fetch(thing: TableItem, cues: Cue[]): number {
    const { puppet } = this;
    const beside = goal([-0.36, puppet.seat.seatHeight + 0.045, -0.02], [-0.05, -0.96, 0.28], [0.98, -0.06, 0.05], 0.25, [-0.7, 0.1, -1]);
    cues.push(
      {
        at: 0,
        run: () => {
          this.thing = thing;
          // (off the table and back over its edge before the fingers turn down)
          this.set('r', goal([-0.235, this.T + 0.16, 0.12], [0.1, 0.12, 1], [0.35, -0.94, 0], 0.2, [-0.9, -0.5, -0.7]), 15);
          Object.assign(puppet.torsoGoal, { lean: 0.1, tilt: 0.07, twist: -0.1 });
          puppet.torsoRate = 8;
        },
      },
      {
        at: 0.17,
        run: () => {
          this.onBeat('itemReady');
          this.set('r', beside, 15);
        },
      },
      { at: 0.46, run: () => this.onBeat('item') },
      { at: 0.52, run: () => Object.assign(puppet.torsoGoal, { tilt: 0, twist: 0 }) },
    );
    return 0.5;
  }

  /** Where the hand sets the bell down: round it from the right, `up` over the glass. */
  private overBell(up: number, away = 0): HandGoal {
    const { x, z } = ITEM_SPOTS.urge;
    const hand = this.puppet.roundGoal('r', ITEM_HOLDS.urge.radius, V(x, this.T + TABLE_COVER + URGE.grip + up, z), V(0, 1, 0), V(-0.14, 0, 0.99), V(0.1, -1, -0.35));
    hand.position.addScaledVector(hand.fingers, -away * 0.95).addScaledVector(hand.palm, -away * 0.4);
    return hand;
  }

  /** The right hand goes back over the table's edge and down beside the chair for something else. */
  private fetchMore(at: number, ready: string, take: string): Cue[] {
    const beside = goal([ready === 'itemReady' ? -0.36 : ready === 'paperReady' ? -0.47 : -0.42, this.puppet.seat.seatHeight + 0.045, -0.02], [-0.05, -0.96, 0.28], [0.98, -0.06, 0.05], 0.25, [-0.7, 0.1, -1]);
    return [
      {
        at,
        run: () => {
          // (high enough over the can that a thick cuff clears it too)
          this.set('r', goal([-0.235, this.T + 0.2, 0.14], [0.1, 0.12, 1], [0.35, -0.94, 0], 0.2, [-0.9, -0.5, -0.7]), 15);
          Object.assign(this.puppet.torsoGoal, { lean: 0.1, tilt: 0.07, twist: -0.1 });
          this.puppet.torsoRate = 9;
        },
      },
      {
        at: at + 0.16,
        run: () => {
          this.onBeat(ready);
          this.set('r', beside, 17);
        },
      },
      { at: at + 0.38, run: () => this.onBeat(take) },
      { at: at + 0.42, run: () => Object.assign(this.puppet.torsoGoal, { tilt: 0, twist: 0 }) },
    ];
  }

  /** The hand is done on the table: up, on the near side of the can, and to rest; the face looks up at whoever is there. */
  private handBack(at: number, before: HandGoal['position'] = V(-0.13, this.T + 0.13, 0.37)): Cue[] {
    const { puppet } = this;
    return [
      { at, run: () => this.set('r', { ...puppet.restHand('r'), position: before, curl: 0.35, elbow: V(-0.2, -1, -0.4) }, 11) },
      {
        at: at + 0.18,
        run: () => {
          this.set('r', puppet.restHand('r'), 7);
          Object.assign(puppet.torsoGoal, { lean: 0.06, twist: 0 });
          puppet.torsoRate = 5;
          this.clearView(false);
          this.look(this.speakerFor > 0 && this.speaker ? this.speaker : (this.company ?? null));
          this.face('smirk');
        },
      },
      {
        at: at + 1,
        tail: true,
        run: () => {
          this.look(null);
          this.face('neutral');
        },
      },
    ];
  }

  /**
   * A reminder: a plate with a desk bell and a spike goes on the table, a red slip is slammed down onto the spike, and a fist
   * comes down on the bell, once.
   */
  chase(): void {
    if (this.frozen) return;
    const slip = this.holds.slip!;
    const spot = ITEM_SPOTS.urge;
    const cues: Cue[] = [];
    const at = this.fetch('urge', cues);
    this.thingTurn = -Math.PI / 2 + Math.atan2(0.14, 0.99) + URGE.yaw;
    const x = spot.x + 2 * URGE.half * Math.cos(URGE.yaw);
    const z = spot.z - 2 * URGE.half * Math.sin(URGE.yaw);
    /**
     * the slip flat in the fingers, its hole over the spike, `up` over the glass. It points out to the right: the hand that stands
     * under its near end is then on the spike's left, away from the bell (pointing straight ahead the wrist came down at the bell's
     * edge, and a jacket's cuff, tony's, 7 mm into it at every seat; the spike turns the slip to the reader anyway)
     */
    const way = V(-0.45, 0.02, 0.89).normalize();
    const over = (up: number, back = 0): HandGoal => {
      const off = SLIP.hole - slip.anchor[1] + back;
      return this.holdAt('r', slip, V(x - way.x * off, this.T + TABLE_COVER + up, z - way.z * off), way, V(0, -1, 0.02), [-0.3, -0.9, -0.5]);
    };
    /** the fist over the bell's button: the side of the hand comes down on it */
    const fist = (up: number, curl = 1.15): HandGoal => ({
      position: V(spot.x - 0.018, this.T + TABLE_COVER + URGE.button + KNOCK + up, spot.z - 0.066),
      fingers: V(0.2, -0.12, 0.97).normalize(),
      palm: V(0.5, -0.86, 0),
      curl,
      elbow: V(-0.3, -1, -0.4),
    });
    const slam = at + 1.64;
    cues.push(
      { at: 0.02, run: () => this.clearView(true) },
      {
        at: at + 0.03,
        run: () => {
          this.set('r', this.outside('shredder'), 14);
          this.leanTo(this.overBell(0), 0.12, 0.45);
          this.look(this.seatPoint(spot.x, this.T, spot.z));
          this.puppet.headFollow = 0.8;
          this.face('focus');
        },
      },
      { at: at + 0.17, run: () => this.set('r', this.overBell(0.12), 14) },
      { at: at + 0.38, run: () => this.set('r', this.overBell(0.0008), 20) },
      { at: at + 0.54, run: () => this.onBeat('itemAway') },
      { at: at + 0.57, run: () => this.set('r', this.overBell(0.012, 0.04), 14) },
      // (up before it comes back: the can stands right beside, and a thick cuff went through its top)
      { at: at + 0.65, run: () => this.set('r', this.overBell(0.2, 0.035), 17) },
      // (back on the near side of the can)
      { at: at + 0.76, run: () => this.set('r', goal([-0.1, this.T + 0.2, 0.34], [0.1, -0.1, 1], [0.2, -0.97, 0], 0.3, [-0.25, -1, -0.4]), 16) },
      ...this.fetchMore(at + 0.88, 'slipReady', 'slip'),
      // (up at the side of the chest, high over the can: in front of a thick jumper the slip went 10 mm into wang_jie's)
      { at: at + 1.3, run: () => this.set('r', goal([-0.25, this.T + 0.24, 0.21], [0.1, 0.12, 1], [0.35, -0.94, 0], 0.1, [-0.6, -0.9, -0.5]), 17) },
      {
        at: at + 1.42,
        run: () => {
          this.set('r', over(0.235, 0.03), 13);
          this.leanTo(over(0.1), 0.16, 0.45);
          this.look(this.seatPoint(x, this.T + 0.1, z));
        },
      },
      {
        at: slam,
        run: () => {
          // (a wide sleeve hangs over the bell meanwhile: no lower than that, the spike takes the slip from there and it slides down)
          this.set('r', over(0.139), 30);
          this.puppet.torsoGoal.lean = Math.max(0.22, this.puppet.torsoGoal.lean);
          this.puppet.torsoRate = 13;
        },
      },
      { at: slam + 0.13, run: () => this.onBeat('spiked') },
      { at: slam + 0.17, run: () => this.set('r', over(0.19, 0.06), 20) },
      { at: slam + 0.27, run: () => this.set('r', fist(0.12, 0.9), 14) },
      { at: slam + 0.52, run: () => this.set('r', fist(0), 34) },
      { at: slam + 0.61, run: () => this.onBeat('bell') },
      { at: slam + 0.7, run: () => this.set('r', fist(0.07, 0.6), 13) },
      ...this.handBack(slam + 0.92),
    );
    this.play(cues);
  }

  /**
   * A change request: slapped down before them, the old card struck out with a marker, the marker turned over in the fist and its
   * stamp brought down beside it; then the sheet goes to the middle for everybody.
   */
  fileChange(): void {
    if (this.frozen) return;
    const paper = this.holds.paper!;
    const spot = ITEM_SPOTS.sheet;
    const cues: Cue[] = [];
    this.thing = 'pen';
    this.thingTurn = -Math.PI / 2 - Math.atan2(0.3, 0.95);
    /** the sheet by its near edge, `up` over the glass, its far edge as much higher or lower as `tip` says */
    // (before the player's own eyes it goes lower: up there it would fill the picture)
    const sheet = (up: number, back: number, tip: number, aside = 0): HandGoal =>
      this.holdAt('r', paper, V(spot.x - aside, this.T + TABLE_COVER + up, spot.z + paper.anchor[1] - back), V(0, tip, 1), V(0, -1, tip), [-0.75, -0.55, -0.35]);
    /** the pen upright, its end `up` over the sheet, `across` it (the sheet's own x) */
    const pen = (across: number, up: number, down = 0.004): HandGoal =>
      this.puppet.roundGoal('r', ITEM_HOLDS.pen.radius, V(spot.x + across, this.T + TABLE_COVER + PEN.grip + 0.0012 + up, spot.z + down), V(0, 1, 0), V(0.3, 0, 0.95), V(-0.35, -1, -0.4));
    const pull = 1;
    const mark = pull + 0.74;
    cues.push(
      { at: 0.02, run: () => this.clearView(true) },
      ...this.fetchMore(0, 'paperReady', 'paper'),
      {
        at: 0.42,
        run: () => {
          // (up beside them first: it is wide)
          this.set('r', this.firstPerson ? sheet(0.27, 0.25, 0.05, 0.3) : sheet(0.31, 0.24, 0.05, 0.32), 18);
          this.puppet.torsoRate = 9;
          this.leanTo(sheet(0, 0, 0), 0.16, 0.42);
          this.look(this.seatPoint(spot.x, this.T, spot.z));
          this.puppet.headFollow = 0.85;
          this.face('focus');
        },
      },
      { at: 0.6, run: () => this.set('r', this.firstPerson ? sheet(0.22, 0.1, 0.2, 0.04) : sheet(0.25, 0.09, 0.25, 0.04), 17) },
      { at: 0.78, run: () => this.set('r', sheet(0.014, 0, -0.05), 32) },
      { at: 0.9, run: () => this.onBeat('slapped') },
      ...this.fetchMore(pull, 'itemReady', 'item'),
      {
        at: pull + 0.42,
        run: () => {
          this.set('r', this.outside('stamp'), 16);
          this.leanTo(pen(0, 0), 0.18, 0.5);
          this.puppet.torsoGoal.twist = 0.12;
          this.look(this.seatPoint(spot.x, this.T, spot.z));
        },
      },
      { at: pull + 0.53, run: () => this.set('r', pen(SHEET.old + 0.045, 0.035), 16) },
      { at: mark, run: () => this.set('r', pen(SHEET.old + 0.045, 0.0006), 30) },
      {
        at: mark + 0.1,
        run: () => {
          this.onBeat('strike');
          this.set('r', pen(SHEET.old - 0.052, 0.0006, 0.011), 17);
        },
      },
      {
        at: mark + 0.32,
        run: () => {
          this.set('r', pen(SHEET.now - 0.01, 0.075, 0.006), 18);
        },
      },
      // (tossed up out of the fist, over once, and caught)
      { at: mark + 0.42, run: () => this.onBeat('flip') },
      { at: mark + 0.78, run: () => this.set('r', pen(SHEET.now, 0.0006, 0.006), 34) },
      { at: mark + 0.89, run: () => this.onBeat('printed') },
      { at: mark + 1.02, run: () => this.set('r', pen(SHEET.now, 0.07, 0.002), 15) },
      {
        at: mark + 1.14,
        run: () => {
          this.onBeat('publish');
          this.set('r', goal([-0.27, this.T + 0.2, 0.16], [0.1, 0.12, 1], [0.35, -0.94, 0], 0.2, [-0.9, -0.5, -0.7]), 15);
          this.puppet.torsoGoal.twist = -0.06;
          this.look(this.seatPoint(0, this.T, this.puppet.seat.reach));
        },
      },
      { at: mark + 1.32, run: () => this.set('r', goal([-0.36, this.puppet.seat.seatHeight + 0.045, -0.02], [-0.05, -0.96, 0.28], [0.98, -0.06, 0.05], 0.25, [-0.7, 0.1, -1]), 16) },
      { at: mark + 1.5, run: () => this.onBeat('penAway') },
      ...this.handBack(mark + 1.56, V(-0.235, this.T + 0.15, 0.16)),
    );
    this.play(cues);
  }

  /** How far the character has turned with the chair (radians): once round and it is 0 again. */
  turned = 0;
  /** How far the chair has rolled back from the table meanwhile (metres). */
  rolled = 0;
  /** the feet are held up meanwhile */
  private lifting = false;
  private turning: { time: number; seconds: number; way: 1 | -1 } | null = null;

  /** Off with the hand from the table's edge, and once round with the chair, legs and all (`way` 1: to the left). With `still` nobody goes round. */
  spinChair(way: 1 | -1): void {
    if (this.frozen) return;
    const { puppet, T, E } = this;
    const go = 0.36;
    const seconds = this.firstPerson ? 1.12 : 1.5;
    const near = this.firstPerson ? this.fanHand() : this.holdAt('l', this.holds.fan, V(0.1, T + 0.14, E + 0.02), V(-0.06, 0.93, 0.36), V(0.12, 0.36, -0.93), [0.85, -1, -0.2]);
    const cues: Cue[] = [
      {
        at: 0,
        run: () => {
          this.set('r', goal([-0.2, T + 0.062, E - 0.05], [0.25, 0.05, 0.97], [0, -1, 0], 0.05, [-0.9, -0.3, -0.6]), 14);
          if (this.holding) this.set('l', near, 9);
          else this.set('l', goal([0.13, T + 0.11, E - 0.02], [-0.45, 0.1, 0.9], [-0.3, -0.95, 0], 0.4, [0.9, -0.8, -0.3]), 10);
          puppet.torsoGoal.lean = 0.1;
          puppet.torsoRate = 9;
          this.look(null);
          puppet.headFollow = 0.4;
          this.face('neutral');
        },
      },
      { at: go - 0.2, run: () => (this.lifting = !this.still) },
      {
        at: go,
        run: () => {
          if (!this.still) this.turning = { time: 0, seconds, way };
          this.onBeat('spin');
          // (the push: the hand stays behind, then the arm is drawn in)
          this.set('r', goal([-0.27, T + 0.1, E - 0.04], [0.5, 0.05, 0.86], [0, -1, 0], 0.1, [-0.9, -0.3, -0.6]), 16);
          puppet.torsoGoal.lean = -0.04;
          puppet.torsoGoal.twist = 0.14;
        },
      },
      {
        at: go + 0.24,
        run: () => {
          this.set('r', goal([-0.13, T + 0.12, E - 0.03], [0.4, 0.1, 0.9], [0.3, -0.95, 0], 0.4, [-0.9, -0.8, -0.3]), 8);
          puppet.torsoGoal.twist = 0.05;
          puppet.torsoRate = 5;
        },
      },
      { at: go + seconds * 0.5, run: () => this.onBeat('turned') },
      {
        at: go + seconds * 0.86,
        run: () => {
          this.set('r', { ...puppet.restHand('r'), position: V(-0.17, T + 0.12, 0.33), curl: 0.3 }, 9);
          Object.assign(puppet.torsoGoal, { lean: 0.06, twist: 0 });
        },
      },
      {
        at: go + seconds + 0.06,
        run: () => {
          this.set('r', puppet.restHand('r'), 8);
          this.set('l', this.holding ? this.fanHand() : puppet.restHand('l'), 7);
          this.look(this.company ?? null);
          this.face('smirk');
        },
      },
      {
        at: go + seconds + 1,
        tail: true,
        run: () => {
          this.look(null);
          this.face('neutral');
        },
      },
    ];
    this.play(cues);
  }

  /** With the thing in the hand up past the armrest, clear of the body, before it goes where it is wanted. */
  private outside(thing: 'fruit' | 'stamp' | 'shredder'): HandGoal {
    // (it has to come over the can)
    if (thing === 'shredder') return this.puppet.roundGoal('r', ITEM_HOLDS.shredder.radius, V(-0.29, this.T + 0.27, 0.25), V(0, 1, 0.1), V(-0.1, 0.1, 0.98), V(-0.8, -0.8, -0.2));
    return this.puppet.roundGoal('r', ITEM_HOLDS[thing].radius, V(-0.33, this.T + 0.17, 0.2), V(0.1, 1, 0.1), V(0.3, 0.1, 0.95), V(-0.9, -0.8, -0.2));
  }

  /** The odd fruit before the face: 0 held out to be seen, 1 its shoulder at the teeth. */
  private atBite(near: number): { hand: HandGoal; away: THREE.Vector3 } {
    const { puppet } = this;
    const toSeat = new THREE.Matrix4().copy(puppet.character.root.matrixWorld).invert();
    const bite = puppet.mouthPosition(new THREE.Vector3()).applyMatrix4(toSeat);
    // (the player's own stays in front of the lens)
    if (this.firstPerson) bite.add(OWN_FRUIT).add(V(-0.02, 0.0, 0.1).multiplyScalar(1 - near));
    else bite.add(V(0, -0.004, -0.005)).add(V(-0.05, -0.1, 0.13).multiplyScalar(1 - near));
    // its thin end leans off, past the nose
    const tilt = 0.22;
    const up = V(0.08, Math.cos(tilt), Math.sin(tilt)).normalize();
    const away = V(0, -Math.sin(tilt), Math.cos(tilt));
    const middle = bite.addScaledVector(up, FRUIT.grip - FRUIT.bite).addScaledVector(away, FRUIT.out);
    return { hand: puppet.roundGoal('r', ITEM_HOLDS.fruit.radius, middle, up, V(0.5, 0.25, 0.8), V(-0.8, -1, 0.15)), away };
  }

  /** The hand that holds the thing at its middle over (or on) the place on the table that is this seat's: `up` over the glass. */
  private overSpot(thing: 'fruit' | 'stamp' | 'shredder', up: number): HandGoal {
    const { x, z } = ITEM_SPOTS[thing === 'stamp' ? 'own' : thing];
    if (thing === 'shredder') return this.puppet.roundGoal('r', ITEM_HOLDS.shredder.radius, V(x - SHREDDER.half, this.T + TABLE_COVER + SHREDDER.grip + up, z), V(0, 1, 0), V(-0.14, 0, 0.99), V(-0.15, -1, -0.35));
    if (thing === 'stamp') return this.puppet.roundGoal('r', ITEM_HOLDS.stamp.radius, V(x, this.T + SEAL.grip + up, z), V(0, 1, 0), V(0.16, 0, 0.98), V(-0.1, -1, -0.3));
    // (laid down out of a hand that is turned over it)
    return this.puppet.roundGoal('r', ITEM_HOLDS.fruit.radius, V(x + 0.02, this.T + FRUIT.belly + up, z - 0.05), V(0.93, -0.1, 0.32), V(-0.28, -0.05, 0.96), V(-0.9, -0.8, -0.4));
  }

  /**
   * One bite of the odd fruit, and the neck grows: two jerks up out of the collar, then in a curve over the table until the face
   * hangs over `them`'s cards. The eyes go along the cards, then up to whoever holds them, and it all goes back in one go.
   * In the player's own seat the view makes the way instead (`flight`): round the other's shoulder, to where the cards are read.
   */
  eatFruit(them: Watched): void {
    if (this.frozen) return;
    const { puppet } = this;
    const root = puppet.character.root;
    const cues: Cue[] = [];
    const at = this.fetch('fruit', cues);
    const { hand, away } = this.atBite(1);
    const x = new THREE.Vector3().crossVectors(V(0, 1, 0), hand.palm).normalize();
    this.thingTurn = Math.atan2(away.dot(x), away.dot(hand.palm));
    let near = 0;
    // when it goes out, is there, looks up, goes back
    const [first, second, go, there, up, back] = [0.84, 0.98, 1.1, 1.72, 2.5, 3.02].map((time) => at + time);
    const eyes = new THREE.Vector3();
    const cards = new THREE.Vector3();
    const seen = new THREE.Vector3();
    const facing = new THREE.Vector3();
    const wanted = new THREE.Vector3();
    const jerk = new THREE.Vector3();
    const far = new THREE.Vector3();
    const side = new THREE.Vector3();
    const turn = root.getWorldQuaternion(new THREE.Quaternion());
    const still = turn.clone().invert();
    // from the cards to whoever holds them, and from this seat to the cards, both level
    const theirs = them.eyes.clone().sub(them.cards()).setY(0).normalize();
    const way = them.cards().sub(new THREE.Vector3().setFromMatrixPosition(root.matrixWorld)).setY(0).normalize();
    side.set(-theirs.z, 0, theirs.x);
    // (the cards are in the left hand: is that the side the neck goes out on?)
    const fanSide = !this.firstPerson && way.dot(_away.set(1, 0, 0).applyQuaternion(turn)) > 0.3;
    // (long hair goes over the cans, not through them)
    const long = this.firstPerson ? 0 : THREE.MathUtils.clamp(puppet.hairHangs() - 0.17, 0, 0.26);
    const grow = (time: number, dt: number): void => {
      them.cards(cards);
      // the eyes over the cards, on the side their faces are on; before the player's own eyes the whole face, and close
      // (clear of the cards in the player's hand, there and coming up: tony's head went 23 mm into them, a long neck 5 mm)
      if (them.own) wanted.copy(them.eyes).addScaledVector(theirs, time > up ? -0.31 : -0.39).addScaledVector(side, 0.04 * Math.sign(side.dot(way) || 1)).add(_away.set(0, time > up ? -0.03 : 0.03, 0));
      // (when the face comes up the neck hangs under it: high enough to stay out of the cards)
      else wanted.copy(cards).addScaledVector(theirs, 0.05).add(_away.set(0, time > up ? 0.28 + long * 0.8 : 0.2 + long * 0.45, 0));
      puppet.eyePosition(eyes);
      // (where the head is without the neck; it turns on the way, and its eyes with it)
      const out = wanted.sub(eyes).add(_away.copy(puppet.neckOut).applyQuaternion(turn)).applyQuaternion(still);
      const run = smooth((time - go) / (there - go));
      if (time < back) far.lerp(out, time < go ? 1 : 1 - Math.exp(-18 * dt));
      if (time < back) {
        this.neckGoal.copy(jerk).lerp(far, run);
        this.neckGoal.y += Math.sin(Math.PI * run) * (0.12 + long) + run * long * 0.1;
        this.neckRate = time < go ? 30 : 60;
      } else {
        // (past where it belongs and up again)
        const t = Math.min(1, (time - back) / 0.42) - 1;
        const rest = -(2.9 * t * t * t + 1.9 * t * t);
        this.neckGoal.copy(far).multiplyScalar(t >= 0 ? 0 : rest);
        this.neckGoal.y += Math.sin(Math.PI * Math.min(1, (time - back + 0.12) / 0.64)) * long;
        this.neckRate = 60;
      }
      // along the cards from one end to the other
      const along = smooth((time - there + 0.12) / (up - there)) * 2 - 1;
      seen.copy(cards).addScaledVector(side, along * 0.055 * Math.sign(side.dot(way) || 1));
      if (time >= up) seen.copy(them.eyes);
      // (the player is to see the face: the eyes go down to the cards, the head only half way)
      facing.copy(cards).lerp(them.eyes, time >= up ? 1 : 0.62);
    };
    // round the cards on the side they are held on, and in to where they are read; the head that holds them is out of the way
    const fly = (time: number): void => {
      if (time >= back + 0.5) {
        this.flight = null;
        return;
      }
      if (time < first) return;
      const flight = (this.flight ??= { eye: new THREE.Vector3(), at: new THREE.Vector3(), share: 0, fov: 44 });
      // (they are pulled away when the view leaves them)
      if (time < back) them.cards(cards);
      const from = puppet.eyePosition(eyes).sub(cards);
      const to = _away.copy(theirs).multiplyScalar(0.23).addScaledVector(side, 0.035).setY(0.25);
      const start = Math.atan2(from.x, from.z);
      let sweep = Math.atan2(to.x, to.z) - start;
      while (sweep < 0) sweep += Math.PI * 2;
      const run = this.still ? Number(time >= go && time < back) : time < back ? smooth((time - go) / (there + 0.25 - go)) : 1 - smooth((time - back) / 0.45);
      const angle = start + sweep * run;
      // (in at once and over the heads: whoever sits on that side is not in the way)
      const radius = THREE.MathUtils.lerp(Math.hypot(from.x, from.z), Math.hypot(to.x, to.z), smooth(run * 1.9));
      flight.eye.set(Math.sin(angle) * radius, THREE.MathUtils.lerp(from.y, to.y, run) + 0.17 * Math.sin(Math.PI * run), Math.cos(angle) * radius).add(cards);
      flight.at.copy(cards);
      flight.share = Math.max(this.still ? run : smooth((time - first) / 0.5) * smooth((back + 0.45 - time) / 0.45), 0);
      if (time < go && !this.still) flight.eye.y += 0.05 * smooth((time - first) / 0.1) + 0.06 * smooth((time - second) / 0.1);
    };
    const steer = (time: number, dt: number): void => {
      if (time >= first) (this.firstPerson ? fly : grow)(time, dt);
      if (time < at + 0.02 || time > at + 0.76) return;
      if (time < at + 0.12) this.set('r', this.outside('fruit'), 14);
      else this.set('r', this.atBite(near).hand, near ? 13 : 11);
    };
    cues.push(
      {
        at: at + 0.03,
        run: () => {
          this.steer = steer;
          this.look(them.eyes);
          puppet.headFollow = 0.6;
        },
      },
      {
        at: at + 0.34,
        run: () => {
          near = 1;
          puppet.faceGoal = { jawOpen: 0.62, mouthUpperUpLeft: 0.4, mouthUpperUpRight: 0.4 };
          puppet.torsoGoal.lean = 0.12;
        },
      },
      {
        at: at + 0.62,
        run: () => {
          this.onBeat('bite');
          puppet.faceGoal = { jawOpen: 0.04, mouthPressLeft: 0.6, mouthPressRight: 0.6, cheekPuff: 0.3 };
        },
      },
      {
        at: at + 0.76,
        run: () => {
          this.set('r', this.overSpot('fruit', 0.1), 8);
          this.leanTo(this.overSpot('fruit', 0.03), 0.16);
          puppet.faceGoal = { jawOpen: 0.16, mouthPressLeft: 0.3, mouthPressRight: 0.3 };
          puppet.headFollow = 0.95;
          puppet.headRate = 9;
        },
      },
      {
        at: first,
        run: () => {
          jerk.set(0, 0.07, 0);
          puppet.crown.copy(UP);
          this.onBeat('crack');
          puppet.faceGoal = { jawOpen: 0.03, eyeWideLeft: 0.8, eyeWideRight: 0.8, browInnerUp: 0.5 };
        },
      },
      {
        at: second,
        run: () => {
          jerk.set(0, 0.15, 0.03);
          this.onBeat('crack');
        },
      },
      { at: at + 1.16, run: () => this.set('r', this.overSpot('fruit', 0.028), 13) },
      {
        at: go + 0.02,
        run: () => {
          // (the crown goes first, the way it is drawn: the face comes to hang)
          puppet.crown.copy(way).multiplyScalar(them.own ? 0.25 : 1).add(_away.copy(UP).multiplyScalar(them.own ? 1 : 0.45)).normalize();
          this.look(seen);
          if (them.own) puppet.facing = facing;
          this.face('focus');
          puppet.headFollow = 1;
          puppet.headRate = 11;
          this.onBeat('stretch');
        },
      },
      { at: at + 1.38, run: () => this.onBeat('itemAway') },
      { at: at + 1.5, run: () => this.set('r', { ...this.overSpot('fruit', 0.1), curl: 0.3 }, 9) },
      { at: at + 1.68, run: () => this.set('r', { ...puppet.restHand('r'), position: V(-0.13, this.T + 0.12, 0.37), curl: 0.35, elbow: V(-0.2, -1, -0.4) }, 11) },
      {
        at: there - 0.1,
        run: () => {
          this.onBeat('over');
          this.set('r', puppet.restHand('r'), 7);
        },
      },
      {
        at: up,
        run: () => {
          this.face('smirk');
          puppet.headRate = 9;
        },
      },
      {
        // (a neck that went out on the side of the cards comes back over them, past where it belongs: they go in and down out of
        // its way for it, and back)
        at: back - 0.1,
        run: () => {
          if (this.holding && fanSide) this.set('l', this.holdAt('l', this.holds.fan, V(0.0, this.T + 0.05, this.E + 0.17), V(-0.06, 0.93, 0.36), V(0.12, 0.36, -0.93), [0.85, -1, -0.2]), 10);
        },
      },
      {
        at: back + 0.8,
        run: () => {
          if (this.holding && fanSide) this.set('l', this.fanHand(), 6);
        },
      },
      {
        at: back,
        run: () => {
          this.onBeat('snap');
          puppet.facing = null;
          puppet.crown.copy(UP);
          puppet.torsoGoal.lean = 0.02;
          puppet.torsoRate = 9;
          puppet.faceGoal = { eyeBlinkLeft: 1, eyeBlinkRight: 1, mouthPressLeft: 0.5, mouthPressRight: 0.5 };
          puppet.headFollow = 0.75;
          puppet.headRate = 16;
        },
      },
      {
        at: back + 0.36,
        run: () => {
          this.face('smirk');
          puppet.torsoGoal.lean = 0.06;
          puppet.torsoRate = 5;
          puppet.headFollow = 0.6;
        },
      },
      {
        at: back + 0.52,
        run: () => {
          this.neckGoal.set(0, 0, 0);
          this.steer = null;
        },
      },
      { at: back + 1.2, tail: true, run: () => this.face('neutral') },
    );
    this.play(cues);
  }

  /** A face comes over the table at this one's cards (`face`: its eyes, live): the head goes back from it, the cards to the chest. */
  shrink(face: THREE.Vector3, seconds: number, clutch = seconds * 0.62): void {
    if (this.frozen || this.engaged || this.dice) return;
    const { puppet } = this;
    this.play([
      {
        at: 0,
        run: () => {
          this.look(face);
          this.puppet.torsoGoal.lean = -0.15;
          this.puppet.torsoRate = 8;
          puppet.headFollow = 0.9;
          puppet.headRate = 11;
          puppet.faceGoal = { eyeWideLeft: 1, eyeWideRight: 1, browInnerUp: 0.7, jawOpen: 0.12, mouthStretchLeft: 0.5, mouthStretchRight: 0.5 };
        },
      },
      {
        at: clutch,
        run: () => {
          if (this.holding) this.set('l', this.clutched(), 12);
          puppet.faceGoal = { eyeWideLeft: 0.8, eyeWideRight: 0.8, browInnerUp: 0.8, mouthFrownLeft: 0.5, mouthFrownRight: 0.5, mouthPressLeft: 0.4, mouthPressRight: 0.4 };
        },
      },
      {
        at: seconds + 0.9,
        tail: true,
        run: () => {
          if (this.holding) this.set('l', this.fanHand(), 5);
          puppet.torsoGoal.lean = 0.06;
          puppet.torsoRate = 4;
          this.face('nervous');
        },
      },
      { at: seconds + 1.9, tail: true, run: () => this.face('neutral') },
    ]);
  }

  /** The cards against the chest, upright. */
  private clutched(): HandGoal {
    const { fan } = this.holds;
    if (this.firstPerson) return this.holdAt('l', fan, V(0.09, this.T + 0.12, this.E + 0.04), V(-0.05, 0.98, 0.2), V(0, 0.2, -0.98), [0.9, -1, -0.2]);
    return this.holdAt('l', fan, V(0.08, this.T + 0.12, this.E + 0.0), V(-0.05, 0.99, 0.12), V(0.05, 0.12, -0.99), [0.85, -1, -0.25]);
  }

  /** The seal out from beside the chair, down on the card at `point` (world, its top) with the whole arm, and stood beside. */
  pressSeal(point: THREE.Vector3): void {
    if (this.frozen) return;
    const { puppet } = this;
    const card = point.clone().applyMatrix4(puppet.character.root.matrixWorld.clone().invert());
    const over = (up: number, off = 0): HandGoal =>
      puppet.roundGoal('r', ITEM_HOLDS.stamp.radius, V(card.x - off, card.y + SEAL.grip + up, card.z - off * 0.6), V(0, 1, 0), V(0.36, 0, 0.93), V(-0.55, -0.85, -0.4));
    const cues: Cue[] = [];
    const at = this.fetch('stamp', cues);
    this.thingTurn = 0;
    cues.push(
      { at: 0.02, run: () => this.clearView(true) },
      { at: at + 1.7, run: () => this.clearView(false) },
      {
        at: at + 0.03,
        run: () => {
          this.set('r', this.outside('stamp'), 14);
          this.leanTo(over(0), 0.14, 0.5);
          puppet.torsoGoal.twist = 0.2;
          this.look(point);
          puppet.headFollow = 0.85;
          this.face('focus');
        },
      },
      { at: at + 0.13, run: () => this.set('r', over(0.17, 0.02), 13) },
      {
        at: at + 0.42,
        run: () => {
          this.set('r', over(0.0006), 32);
          puppet.torsoGoal.lean = Math.max(0.24, puppet.torsoGoal.lean);
          puppet.torsoRate = 13;
        },
      },
      { at: at + 0.55, run: () => this.onBeat('sealDown') },
      // (it is leaned on, and comes off the ink with a small jerk)
      { at: at + 0.82, run: () => this.set('r', over(0.045), 15) },
      {
        at: at + 0.94,
        run: () => {
          this.set('r', this.overSpot('stamp', 0.02), 10);
          this.leanTo(this.overSpot('stamp', 0), 0.12, 0.45);
          puppet.torsoGoal.twist = 0;
          puppet.torsoRate = 6;
          this.look(this.speakerFor > 0 && this.speaker ? this.speaker : (this.company ?? null));
          this.face('smirk');
        },
      },
      { at: at + 1.2, run: () => this.set('r', this.overSpot('stamp', 0.0008), 16) },
      { at: at + 1.36, run: () => this.onBeat('itemAway') },
      // (the fingers open, the hand goes up off it, and back on the near side of the can)
      { at: at + 1.44, run: () => this.set('r', this.overSpot('stamp', 0.1), 15) },
      {
        at: at + 1.62,
        run: () => {
          const rest = puppet.restHand('r');
          this.set('r', { ...rest, position: V(-0.13, this.T + 0.13, 0.37), curl: 0.35, elbow: V(-0.2, -1, -0.4) }, 12);
        },
      },
      {
        at: at + 1.8,
        run: () => {
          this.set('r', puppet.restHand('r'), 7);
          puppet.torsoGoal.lean = 0.06;
          puppet.torsoRate = 5;
        },
      },
      {
        at: at + 2.6,
        tail: true,
        run: () => {
          this.look(null);
          this.face('neutral');
        },
      },
    );
    this.play(cues);
  }

  /**
   * The small shredder out from beside the chair and down on the glass, a card out of the fan and into its slot, face to its owner.
   * The rollers take it (`feed`), the hand lets go.
   */
  shredCard(): void {
    if (this.frozen) return;
    const { puppet } = this;
    const { card } = this.holds;
    const spot = ITEM_SPOTS.shredder;
    const cues: Cue[] = [];
    const at = this.fetch('shredder', cues);
    // (turned so that it stands square to its owner when the hand sets it down: see `overSpot`)
    this.thingTurn = -Math.PI / 2 + Math.atan2(0.14, 0.99);
    // (`away`: back along its fingers and off to the side, out of the grip)
    const down = (up: number, away = 0): HandGoal => {
      const hand = this.overSpot('shredder', up);
      hand.position.addScaledVector(hand.fingers, -away * 0.95).addScaledVector(hand.palm, -away * 0.4);
      return hand;
    };
    /** the card upright over the slot, its foot `up` over it */
    const over = (up: number): HandGoal =>
      this.holdAt('r', card, V(spot.x - card.anchor[0], this.T + TABLE_COVER + SHREDDER.high + up + CARD_HEIGHT / 2 + card.anchor[1], spot.z), V(0, 1, 0), V(0, 0, -1), [-0.75, -0.55, -0.35]);
    const drawn = at + 0.88;
    cues.push(
      {
        at: at + 0.03,
        run: () => {
          this.set('r', this.outside('shredder'), 14);
          this.leanTo(down(0), 0.12, 0.45);
          this.look(this.seatPoint(spot.x, this.T, spot.z));
          puppet.headFollow = 0.85;
          this.face('focus');
        },
      },
      // (over the can, not through it)
      { at: at + 0.18, run: () => this.set('r', down(0.125), 14) },
      { at: at + 0.42, run: () => this.set('r', down(0.0008), 18) },
      { at: at + 0.6, run: () => this.onBeat('itemAway') },
      { at: at + 0.63, run: () => this.set('r', down(0.03, 0.045), 14) },
      {
        at: at + 0.69,
        run: () => {
          this.set('r', down(0.15, 0.07), 17);
          // (up again: with the body forward the face is where the card comes out, and the player has their own arm before their eyes)
          puppet.torsoGoal.lean = 0.04;
          puppet.torsoRate = 11;
        },
      },
      ...(this.holding
        ? [
            ...this.drawCard(drawn),
            // (not before the card is on its way: a face that comes forward would meet it)
            { at: drawn + 0.84, run: () => this.leanTo(over(0), 0.12, 0.45) },
            {
              at: drawn + 0.74,
              run: () => {
                this.set('r', over(0.025), 14);
                if (this.firstPerson) this.clearView(true);
                this.look(this.seatPoint(spot.x, this.T + SHREDDER.high, spot.z));
              },
            },
            { at: drawn + 1.08, run: () => this.set('r', over(-0.012), 18) },
            { at: drawn + 1.36, run: () => this.onBeat('feed') },
          ]
        : [{ at: drawn + 0.3, run: () => this.onBeat('feed') }]),
      // (the rollers have it: the fingers open and go up off it)
      { at: drawn + 1.46, run: () => this.set('r', over(0.1), 9) },
      {
        at: drawn + 1.64,
        run: () => {
          const rest = puppet.restHand('r');
          this.set('r', { ...rest, position: V(-0.2, this.T + 0.13, 0.37), curl: 0.35, elbow: V(-0.35, -1, -0.4) }, 9);
        },
      },
      {
        at: drawn + 1.88,
        run: () => {
          this.set('r', puppet.restHand('r'), 7);
          puppet.torsoGoal.lean = 0.06;
          puppet.torsoRate = 5;
        },
      },
      {
        at: drawn + 2.1,
        run: () => {
          this.clearView(false);
          this.look(this.speakerFor > 0 && this.speaker ? this.speaker : (this.company ?? null));
          this.face('smirk');
        },
      },
      {
        at: drawn + 3,
        tail: true,
        run: () => {
          this.look(null);
          this.face('neutral');
        },
      },
    );
    this.play(cues);
    if (!this.firstPerson || !this.holding) return;
    // (the player leans over to the left to see it: from straight behind there is mostly their own arm to be seen. While the card
    // is drawn both are in the picture, the cards and the slot; then it goes in from there to the slot)
    const [wide, slot] = [this.seatPoint(-0.04, this.T + 0.12, 0.46), this.seatPoint(spot.x + 0.02, this.T + SHREDDER.high + 0.005, spot.z)];
    const [aside, close] = [this.seatPoint(0.19, this.T + 0.54, 0.13), this.seatPoint(0.16, this.T + 0.53, 0.1)];
    const flight: Flight = { eye: aside.clone(), at: wide.clone(), share: 0, fov: 60 };
    this.flight = flight;
    this.steer = (time) => {
      const out = time - (drawn + 2.05);
      const going = (t: number, seconds: number): number => (this.still ? Number(t > seconds / 2) : THREE.MathUtils.smoothstep(t, 0, seconds));
      const near = going(time - (drawn + 0.66), 0.5);
      flight.eye.lerpVectors(aside, close, near);
      flight.at.lerpVectors(wide, slot, near);
      flight.fov = 60 - 22 * near;
      flight.share = going(time - (drawn - 0.12), 0.36) * (1 - going(out, 0.45));
      if (out > 0.5) this.flight = null;
    };
  }

  /** The phone held out for the table to see: its screen to the others, or (the player's own) before their eyes. */
  private phoneShown(): HandGoal {
    const { phone } = this.holds;
    if (this.firstPerson) return this.heldUp('r', phone, OWN.read, V(0, 1, 0), [-0.9, -1, -0.2]);
    return this.holdAt('r', phone, V(-0.17, this.T + 0.27, this.E + 0.13), V(0.03, 1, -0.1), V(0.1, 0.12, 1), [-0.9, -1, -0.1]);
  }

  /**
   * The jammer: the left hand lays the cards down and brings a black box from beside the chair to `spot` (seat space, where the
   * middle of the hand's grip goes), the thumb throws the switch, and the phone in the other hand, held out to the table, has no
   * signal any more (`jam`). The box stays.
   */
  jamSignal(spot: THREE.Vector3): void {
    if (this.frozen) return;
    const { puppet } = this;
    const { T, E } = this;
    const up = this.phoneUp;
    const cues: Cue[] = [];
    this.thing = 'jammer';
    this.thingTurn = Math.PI / 2 + Math.atan2(0.25, 0.97);
    // (the hand leaves the box straight back towards the body: out to the side the forearm went through the neighbour's can)
    const down = (high: number, away = 0): HandGoal => {
      const hand = puppet.roundGoal('l', ITEM_HOLDS.jammer.radius, V(spot.x, T + TABLE_COVER + JAMMER.grip + high, spot.z), V(0, 1, 0), V(-0.25, 0, 0.97), V(0.8, -0.8, -0.3));
      hand.position.addScaledVector(hand.palm, -away * 0.7);
      hand.position.z -= away * 1.1;
      return hand;
    };
    let left = 0;
    if (this.holding) {
      cues.push(
        {
          at: 0,
          run: () => {
            puppet.flatten.l = 1;
            this.set('l', this.overCards(), 13);
          },
        },
        {
          at: 0.27,
          run: () => {
            this.holding = false;
            this.onBeat('putCards');
          },
        },
      );
      left = 0.31;
    }
    if (up) cues.push({ at: 0.1, run: () => this.set('r', this.phoneShown(), 7) });
    else {
      cues.push(
        {
          at: 0,
          run: () => {
            puppet.flatten.r = 1;
            this.set('r', this.overPhone(), 11);
          },
        },
        { at: 0.4, run: () => this.onBeat('phone') },
        {
          at: 0.55,
          run: () => {
            puppet.flatten.r = 0;
            this.set('r', this.phoneShown(), 7);
          },
        },
      );
    }
    cues.push(
      {
        at: left,
        run: () => {
          puppet.flatten.l = 0;
          this.set('l', goal([0.25, T + 0.16, 0.12], [-0.1, 0.12, 1], [-0.35, -0.94, 0], 0.2, [0.9, -0.5, -0.7]), 16);
          Object.assign(puppet.torsoGoal, { lean: 0.1, tilt: -0.07, twist: 0.08 });
          puppet.torsoRate = 8;
          this.face('focus');
          this.look(this.seatPoint(0.3, T, 0.1));
          puppet.headFollow = 0.6;
        },
      },
      {
        at: left + 0.16,
        run: () => {
          this.onBeat('leftReady');
          this.set('l', goal([0.36, puppet.seat.seatHeight + 0.045, -0.02], [0.05, -0.96, 0.28], [-0.98, -0.06, 0.05], 0.25, [0.7, 0.1, -1]), 16);
        },
      },
      { at: left + 0.41, run: () => this.onBeat('left') },
      {
        at: left + 0.46,
        run: () => {
          Object.assign(puppet.torsoGoal, { tilt: 0, twist: 0 });
          this.leanTo(down(0), 0.12, 0.5, 'l');
          this.set('l', puppet.roundGoal('l', ITEM_HOLDS.jammer.radius, V(0.35, T + 0.18, 0.26), V(-0.1, 1, 0.1), V(-0.3, 0.1, 0.95), V(0.9, -0.8, -0.2)), 15);
          this.look(this.seatPoint(spot.x, T + 0.05, spot.z));
        },
      },
      { at: left + 0.58, run: () => this.set('l', down(0.06), 14) },
      { at: left + 0.74, run: () => this.set('l', down(0.0008), 18) },
      // (the thumb, with a small push of the whole hand)
      { at: left + 0.88, run: () => this.onBeat('jam') },
      { at: left + 0.96, run: () => this.look(this.seatPoint(-0.17, T + 0.3, E + 0.13)) },
      { at: left + 1.1, run: () => this.onBeat('leftAway') },
      { at: left + 1.18, run: () => this.set('l', down(0.004, 0.03), 9) },
      { at: left + 1.27, run: () => this.set('l', down(0.006, 0.085), 12) },
      {
        at: left + 1.42,
        run: () => {
          this.set('l', puppet.restHand('l'), 7);
          puppet.torsoGoal.lean = 0.06;
          puppet.torsoRate = 5;
          this.look(this.speakerFor > 0 && this.speaker ? this.speaker : (this.company ?? null));
          this.face('smirk');
        },
      },
    );
    // (the player's own view has to come up from the box to the phone)
    cues.push(...this.phoneBack(left + (this.firstPerson ? 2.4 : 2.05), () => this.overPhone(), true));
    this.play(cues, true);
    this.phoneUp = true;
  }

  /**
   * A call: the phone buzzes over the glass (its owner starts), comes up with its screen to the table, goes to the ear, and
   * whoever has it nods. Then it lies in the palm, for all to see what is gone from it (`gone`), and goes back to its place.
   */
  takeCall(): void {
    if (this.frozen) return;
    const { puppet } = this;
    const { phone } = this.holds;
    const { T, E } = this;
    const { eye } = puppet.seated;
    const own = this.firstPerson;
    const shown = this.phoneShown();
    // (beside the ear, clear of the hair, its foot towards the mouth)
    const ear = this.holdAt('r', phone, V(-0.118, eye.y - 0.075, eye.z - 0.045), V(-0.1, 0.9, -0.42), V(0.97, 0.05, 0.22), [-0.8, -0.8, 0.25]);
    const palm = own ? shown : this.holdAt('r', phone, V(-0.12, T + 0.17, E + 0.16), V(0.12, 0.35, 0.93), V(0.05, 0.9, 0.42), [-0.8, -1, -0.25]);
    const nod = (at: number, deep: number): Cue[] => [
      {
        at,
        run: () => {
          this.look(this.seatPoint(0.02, T + 0.02, E + 0.3 - deep * 0.1));
          puppet.torsoGoal.lean = 0.13 + deep * 0.05;
        },
      },
      {
        at: at + 0.15,
        run: () => {
          this.look(this.seatPoint(0.05, T + 0.42, E + 0.7));
          puppet.torsoGoal.lean = 0.09;
        },
      },
    ];
    this.play([
      {
        at: 0.32,
        run: () => {
          // the start: a jolt, and a look at what is buzzing there
          this.look(this.seatPoint(this.phoneSpot.x, T, this.phoneSpot.z));
          puppet.torsoGoal.lean = -0.07;
          puppet.torsoRate = 14;
          puppet.headFollow = 0.9;
          puppet.headRate = 12;
          puppet.faceGoal = { eyeWideLeft: 0.9, eyeWideRight: 0.9, browInnerUp: 0.6, jawOpen: 0.1, mouthStretchLeft: 0.3, mouthStretchRight: 0.3 };
        },
      },
      {
        at: 0.5,
        run: () => {
          puppet.flatten.r = 1;
          this.set('r', this.overPhone(true), 13);
          puppet.torsoGoal.lean = 0.1;
          puppet.torsoRate = 8;
        },
      },
      {
        at: 0.84,
        run: () => {
          this.phoneUp = true;
          this.onBeat('phone');
        },
      },
      {
        at: 0.92,
        run: () => {
          puppet.flatten.r = 0;
          this.set('r', shown, 11);
          this.look('phone');
        },
      },
      {
        at: 1.5,
        run: () => {
          this.onBeat('ear');
          this.set('r', ear, 11);
          Object.assign(puppet.torsoGoal, { lean: 0.09, tilt: 0.03 });
          this.look(this.seatPoint(0.05, T + 0.42, E + 0.7));
          puppet.headFollow = 1;
          puppet.headRate = 16;
          puppet.faceGoal = { browInnerUp: 0.75, mouthSmileLeft: 0.55, mouthSmileRight: 0.55, mouthPressLeft: 0.35, mouthPressRight: 0.35, eyeSquintLeft: 0.3, eyeSquintRight: 0.3 };
        },
      },
      ...nod(1.86, 1),
      ...nod(2.16, 0.8),
      {
        at: 2.44,
        run: () => {
          this.onBeat('dots');
          this.set('r', palm, 10);
          this.look('phone');
          puppet.headRate = 9;
          Object.assign(puppet.torsoGoal, { lean: 0.08, tilt: 0 });
          this.face('nervous');
        },
      },
      { at: 2.88, run: () => this.onBeat('gone') },
      { at: 3.12, run: () => this.onBeat('gone') },
      ...this.phoneBack(3.42, () => this.overPhone(), true),
    ]);
  }

  /** The right hand on an ear of the wok, `up` over where the ear is and `back` from it. */
  private atEar(ear: THREE.Object3D, up = 0, back = 0): HandGoal {
    const toSeat = new THREE.Matrix4().copy(this.puppet.character.root.matrixWorld).invert();
    ear.updateWorldMatrix(true, false);
    const local = toSeat.multiply(ear.matrixWorld);
    const rod = new THREE.Vector3().setFromMatrixColumn(local, 1);
    const fingers = new THREE.Vector3().setFromMatrixColumn(local, 0).negate();
    const hand = this.puppet.roundGoal('r', ITEM_HOLDS.pot.radius, new THREE.Vector3().setFromMatrixPosition(local), rod, fingers, V(-0.35, -1, -0.35));
    hand.position.addScaledVector(hand.palm, -up).addScaledVector(hand.fingers, -back);
    return hand;
  }

  /**
   * The black wok: out from beside the chair and down on the glass, or by the ear where it already lies (`ear`), and a shove.
   * `wokDown` sends it off; the hand goes with it for a moment.
   */
  shoveWok(whom: THREE.Vector3, ear: THREE.Object3D, lies: boolean): void {
    if (this.frozen) return;
    const { puppet } = this;
    const T = this.T;
    const cues: Cue[] = [];
    let gone = 0;
    this.thing = 'pot';
    this.thingTurn = 0;
    if (lies) {
      cues.push(
        {
          at: 0,
          run: () => {
            // (up first, and then open: its fingers lie close under the ear, its thumb on the glass)
            const rest = puppet.restHand('r');
            this.set('r', { ...rest, position: rest.position.clone().add(V(0, 0.07, -0.02)) }, 20);
            this.leanTo(this.atEar(ear), 0.1);
            this.look(ear.getWorldPosition(new THREE.Vector3()));
            puppet.headFollow = 0.85;
            this.face('focus');
          },
        },
        {
          at: 0.06,
          run: () => {
            this.onBeat('itemReady');
            this.set('r', this.atEar(ear, 0.07, 0.035), 12);
          },
        },
        { at: 0.32, run: () => this.set('r', this.atEar(ear, 0.001), 15) },
      );
      gone = 0.54;
    } else {
      const at = this.fetch('pot', cues);
      // it hangs from the fist, swings up outside the edge, and comes down flat in front of them
      const hung = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, -1, 0), V(0, 0, 1), V(-1, 0, 0)));
      const laid = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0.12, 0, 0.993), V(0.993, 0, -0.12), V(0, 1, 0)));
      /** the fist round the ear at a place, from hanging (0) to lying flat before it (1) */
      const rod = (x: number, y: number, z: number, turned: number): HandGoal => {
        const now = hung.clone().slerp(laid, turned);
        return puppet.roundGoal('r', ITEM_HOLDS.pot.radius, V(x, y, z), V(0, 1, 0).applyQuaternion(now), V(1, 0, 0).applyQuaternion(now), V(-0.9, -0.45, -0.5));
      };
      cues.push(
        {
          at: at + 0.02,
          run: () => {
            this.set('r', rod(-0.37, T + 0.38, 0.0, 0.92), 13);
            this.look(this.seatPoint(-0.1, T, this.E + 0.3));
            puppet.headFollow = 0.8;
            puppet.torsoGoal.lean = 0.08;
            this.face('focus');
          },
        },
        {
          at: at + 0.27,
          run: () => {
            this.set('r', rod(-0.14, T + WOK.earHigh + 0.21, 0.35, 1), 14);
            puppet.torsoGoal.lean = 0.14;
          },
        },
        { at: at + 0.52, run: () => this.set('r', rod(-0.13, T + WOK.earHigh, 0.38, 1), 22) },
      );
      gone = at + 0.68;
    }
    cues.push(
      {
        at: gone,
        run: () => {
          this.onBeat('wokDown');
          this.look(whom);
          this.face('accuse');
          puppet.torsoGoal.lean = 0.26;
          puppet.torsoRate = 10;
          // the arm pushes, ever faster, and the wok goes where the hand goes
          const start = this.atEar(ear);
          const way = this.pushWay.clone().transformDirection(puppet.character.root.matrixWorld.clone().invert());
          // (over to the left the arm goes past where they have their cards)
          if (this.holding && way.x > 0.25) {
            const fan = this.fanHand();
            this.set('l', { ...fan, position: fan.position.clone().add(V(0.075, 0.04, -0.075)) }, 16);
          }
          this.steer = (time) => {
            const pushed = Math.min(1, (time - gone) / 0.24);
            this.set('r', { ...start, position: start.position.clone().addScaledVector(way, 0.17 * pushed * pushed) }, 26);
          };
        },
      },
      { at: gone + (lies ? 0.14 : 0.18), run: () => this.onBeat('itemLoose') },
      {
        at: gone + 0.24,
        run: () => {
          this.onBeat('itemAway');
          this.steer = null;
          const hand = puppet.handGoal.r;
          // (the fingers let the rod go upwards)
          this.set('r', { ...hand, position: hand.position.clone().add(V(0, 0.075, 0)).addScaledVector(hand.fingers, -0.03) }, 13);
        },
      },
      {
        at: gone + 0.42,
        run: () => {
          this.set('r', { ...puppet.restHand('r'), position: V(-0.13, T + 0.14, 0.36), curl: 0.35, elbow: V(-0.2, -1, -0.4) }, 10);
          puppet.torsoGoal.lean = 0.06;
          puppet.torsoRate = 5;
        },
      },
      {
        at: gone + 0.66,
        run: () => {
          this.set('r', puppet.restHand('r'), 7);
          if (this.holding) this.set('l', this.fanHand(), 7);
        },
      },
      { at: gone + 0.9, run: () => this.face('smirk') },
      {
        at: gone + 2.2,
        tail: true,
        run: () => {
          this.look(null);
          this.face('neutral');
        },
      },
    );
    this.play(cues);
  }

  /** Won the table: cards down, both fists up, a big grin, then lean back. */
  win(): void {
    const fists = (lift: number, rate: number) => {
      this.set('l', goal([0.3, this.T + 0.62 + lift, 0.16], [0, 1, 0.15], [0, 0.1, 1], 1, [0.9, -0.7, 0.2]), rate);
      this.set('r', goal([-0.3, this.T + 0.62 + lift, 0.16], [0, 1, 0.15], [0, 0.1, 1], 1, [-0.9, -0.7, 0.2]), rate);
    };
    this.play([
      {
        at: 0,
        run: () => {
          if (this.holding) this.onBeat('layCards');
          this.holding = false;
          this.face('joy');
        },
      },
      {
        at: 0.12,
        run: () => {
          fists(0, 11);
          this.puppet.torsoGoal.lean = -0.16;
          this.look(this.seatPoint(0, this.T + 0.9, this.puppet.seat.reach));
        },
      },
      { at: 0.57, run: () => fists(-0.09, 16) },
      { at: 0.82, run: () => fists(0.03, 16) },
      { at: 1.07, run: () => fists(-0.09, 16) },
      { at: 1.32, run: () => fists(0.03, 16) },
      {
        at: 2.3,
        run: () => {
          this.set('l', this.puppet.restHand('l'), 5);
          this.set('r', this.puppet.restHand('r'), 5);
          this.puppet.torsoGoal.lean = -0.1;
          this.face('smirk');
          this.look(null);
        },
      },
    ]);
  }

  /**
   * Lost: cards thrown in, hands to the head, slumped back in the chair with the arms hanging; 2.6 s later they sit up, out of the
   * match and stuck with tonight's overtime (`stuck`: what they do from then on is game/stuck.ts's).
   */
  lose(): void {
    if (this.firstPerson) return this.loseOwn();
    const seat = this.puppet.seat;
    this.out = false;
    this.play([
      {
        at: 0,
        run: () => {
          this.onBeat('layCards');
          this.holding = false;
          this.face('despair');
        },
      },
      {
        at: 0.15,
        run: () => {
          this.set('l', goal([0.11, this.T + 0.4, 0.2], [-0.3, 1, -0.2], [-0.5, 0.1, -0.85], 0.35, [1, -0.5, 0.3]), 9);
          this.set('r', goal([-0.11, this.T + 0.4, 0.2], [0.3, 1, -0.2], [0.5, 0.1, -0.85], 0.35, [-1, -0.5, 0.3]), 9);
          this.puppet.torsoGoal.lean = 0.16;
          this.look(this.seatPoint(0, this.T, this.E + 0.25));
        },
      },
      {
        at: 1.25,
        run: () => {
          this.set('l', goal([0.3, seat.seatHeight + 0.05, 0.06], [0.05, -1, 0.15], [-1, 0, 0], 0.1, [0.6, -1, -0.5]), 4);
          this.set('r', goal([-0.3, seat.seatHeight + 0.05, 0.06], [-0.05, -1, 0.15], [1, 0, 0], 0.1, [-0.6, -1, -0.5]), 4);
          this.frozen = true;
          Object.assign(this.puppet.torsoGoal, { lean: -0.2, sink: 0.035, tilt: 0.05 });
          this.puppet.torsoRate = 3.5;
          this.puppet.headFollow = 1;
          this.look(this.seatPoint(0.15, this.T + 1.6, 0.5));
        },
      },
      { at: 2.6, run: () => this.outNow(2.2) },
    ]);
  }

  /**
   * The player's own loss, from their own eyes (the view itself is `Match`'s): the cards go in, the hands come down open onto the
   * glass in front of them, the shoulders go and they sit there over their hands; then out, as anybody.
   */
  private loseOwn(): void {
    const { puppet } = this;
    const lying = (side: Side, inward: number, forward: number, curl: number): HandGoal => {
      const rest = puppet.restHand(side);
      rest.position.x *= inward;
      rest.position.z += forward;
      rest.curl = curl;
      return rest;
    };
    this.out = false;
    this.play([
      {
        at: 0,
        run: () => {
          this.onBeat('layCards');
          this.holding = false;
          this.face('despair');
          this.look(null);
        },
      },
      {
        at: 0.2,
        run: () => {
          this.set('l', lying('l', 0.72, 0.05, 0.2), 5);
          this.set('r', lying('r', 0.72, 0.05, 0.2), 5);
          puppet.torsoGoal.lean = 0.04;
          puppet.torsoRate = 3;
        },
      },
      {
        at: 0.95,
        run: () => {
          // (the arms go slack: the hands slide a little apart, the fingers curl in)
          this.set('l', lying('l', 0.8, 0.03, 0.5), 2.5);
          this.set('r', lying('r', 0.8, 0.03, 0.5), 2.5);
          this.frozen = true;
          Object.assign(puppet.torsoGoal, { lean: 0.13, sink: 0.045, tilt: 0.03 });
          puppet.torsoRate = 1.8;
        },
      },
      { at: 2.6, run: () => this.outNow(1.5) },
    ]);
  }

  // ---- out of the match: stuck with tonight's overtime

  /** Out of the match: between the things game/stuck.ts has them do, a tired person sits there; nothing else moves them. */
  private out = false;
  get isOut(): boolean {
    return this.out;
  }
  /** where the eyes are while out (a glance goes back to it), and until when a glance holds them */
  private stuckEyes: THREE.Vector3 | 'phone' | null = null;
  private stuckGlanceLeft = 0;

  /** Out from now on, in the sitting between things (a page that comes in late: no loss played again). */
  outNow(rate = 20): void {
    this.endAside();
    this.frozen = false;
    this.out = true;
    this.holding = false;
    this.pending = false;
    this.cues = [];
    this.busy = false;
    this.steer = null;
    this.stuckBase(rate);
  }

  /** Back in the chair, the shoulders down, the hands on the table's edge, the eyes on the glass before them; the mouth shut. */
  private stuckBase(rate = 3): void {
    const { puppet } = this;
    this.phoneUp = false;
    puppet.flatten.l = 0;
    puppet.flatten.r = 0;
    puppet.pointing.r = 0;
    this.set('l', puppet.restHand('l'), rate);
    this.set('r', puppet.restHand('r'), rate);
    Object.assign(puppet.torsoGoal, { lean: -0.03, twist: 0, tilt: 0.025, sink: 0.03 });
    puppet.torsoRate = Math.min(rate, 3);
    this.stuckLook(this.seatPoint(0.04, this.T, this.E + 0.3), 0.8, 3);
    puppet.faceGoal = { ...TIRED };
  }

  private stuckLook(at: THREE.Vector3 | 'phone' | null, follow: number, rate: number): void {
    this.stuckEyes = at;
    this.puppet.headFollow = follow;
    this.puppet.headRate = rate;
    if (this.stuckGlanceLeft <= 0) this.look(at);
  }

  /**
   * One of the things an out seat does, for `seconds` (Infinity: held to the end of the match): its phone (the thumb is moved from
   * outside, `thumb`), the head in the hands, the eyes rubbed, a stare at the ceiling, a sip, a sigh, the chin on the hand.
   */
  stuck(kind: StuckKind, seconds: number): void {
    if (!this.out || this.firstPerson) return;
    const { puppet } = this;
    const eye = puppet.seated.eye;
    const back = Number.isFinite(seconds) ? seconds : Infinity;
    const cues: Cue[] = [];
    const end = (at: number, then?: () => void): void => {
      if (Number.isFinite(at)) cues.push({ at, run: () => (then ? then() : this.stuckBase(4)) });
    };
    if (this.phoneUp && kind !== 'phone') {
      this.putPhone();
      this.cues.push({ at: 0.8, run: () => this.stuck(kind, seconds) });
      return;
    }
    switch (kind) {
      case 'phone': {
        if (this.phoneUp) return;
        this.checkPhone(true);
        this.cues.push({
          at: 0.75,
          run: () => {
            Object.assign(puppet.torsoGoal, { lean: 0.09, tilt: 0.02, sink: 0.03 });
            puppet.torsoRate = 2.5;
            this.stuckLook('phone', 0.88, 4);
            puppet.faceGoal = { ...TIRED, eyeBlinkLeft: 0.22, eyeBlinkRight: 0.22, browDownLeft: 0.12, browDownRight: 0.12 };
          },
        });
        // (it goes down again when stuck.ts says: `stuckDown`; till then the thumb is moved from outside)
        this.cues.sort((a, b) => a.at - b.at);
        return;
      }
      case 'hands':
        // elbows on the glass, the forehead into both hands
        cues.push({
          at: 0,
          run: () => {
            this.set('l', goal([0.06, eye.y - 0.17, eye.z + 0.2], [-0.25, 0.95, -0.2], [-0.35, 0.1, -0.93], 0.3, [0.9, -0.6, 0.2]), 4);
            this.set('r', goal([-0.06, eye.y - 0.17, eye.z + 0.2], [0.25, 0.95, -0.2], [0.35, 0.1, -0.93], 0.3, [-0.9, -0.6, 0.2]), 4);
            Object.assign(puppet.torsoGoal, { lean: 0.2, tilt: 0, sink: 0.02 });
            puppet.torsoRate = 2.2;
            this.stuckLook(this.seatPoint(0, this.T, this.E + 0.12), 0.95, 2.5);
            puppet.faceGoal = { ...TIRED, eyeBlinkLeft: 0.85, eyeBlinkRight: 0.85, browInnerUp: 0.5, browDownLeft: 0.2, browDownRight: 0.2 };
          },
        });
        end(back);
        break;
      case 'eyes': {
        // the fingers of one hand over the shut eyes, rubbing; the head comes down to them
        const at = (dx: number): HandGoal => goal([eye.x - 0.075 + dx, eye.y - 0.115, eye.z + 0.085], [0.72, 0.66, -0.16], [0.08, -0.15, -0.99], 0.3, [-0.8, -0.7, 0.1]);
        cues.push({
          at: 0,
          run: () => {
            this.set('r', at(0), 6);
            Object.assign(puppet.torsoGoal, { lean: 0.07, sink: 0.035 });
            puppet.torsoRate = 2.5;
            this.stuckLook(this.seatPoint(0.02, this.T + 0.05, this.E + 0.2), 0.9, 3);
            puppet.faceGoal = { ...TIRED, eyeBlinkLeft: 1, eyeBlinkRight: 1, eyeSquintLeft: 0.4, eyeSquintRight: 0.4, browDownLeft: 0.3, browDownRight: 0.3 };
          },
        });
        const strokes = Number.isFinite(back) ? Math.max(2, Math.floor((back - 1) / 0.32)) : 6;
        for (let i = 0; i < strokes; i += 1) cues.push({ at: 0.55 + i * 0.32, run: () => this.set('r', at(i % 2 ? -0.012 : 0.012), 9) });
        end(back);
        break;
      }
      case 'ceiling':
        // back in the chair, a while up at the ceiling with the mouth shut, then down again
        cues.push({
          at: 0,
          run: () => {
            Object.assign(puppet.torsoGoal, { lean: -0.07, sink: 0.035, tilt: 0.02 });
            puppet.torsoRate = 2;
            this.stuckLook(this.seatPoint(0.08, this.T + 1.0, this.E + 1.1), 0.75, 2.2);
            puppet.faceGoal = { browInnerUp: 0.35, mouthPressLeft: 0.25, mouthPressRight: 0.25, mouthRollLower: 0.15, eyeBlinkLeft: 0.12, eyeBlinkRight: 0.12 };
          },
        });
        end(back);
        break;
      case 'sip': {
        // (sitting up for it as anybody does, the hand up off the glass and behind the can first, while the shoulders come up: from
        // the table, with the body still low, the fingers went into the glass and then the can), and the can goes back down
        // before they sit as they were)
        Object.assign(puppet.torsoGoal, { lean: 0, tilt: 0, sink: 0 });
        puppet.torsoRate = 6;
        this.play(
          [
            { at: 0, run: () => this.set('r', { ...this.roundCan(0), curl: 0.6 }, 9) },
            {
              at: 0.42,
              run: () => {
                this.drink(1, 0.5);
                const last = this.cues.reduce((most, cue) => Math.max(most, cue.at), 0);
                this.cues.push({ at: last + 0.2, run: () => this.stuckBase(3) });
              },
            },
          ],
          true,
        );
        return;
      }
      case 'sigh':
        this.aside('sigh', { seconds: Math.min(3, back), intensity: 0.85 });
        return;
      case 'chin':
        // the right elbow on the glass, the chin on the back of the fingers; eyes off past the table
        cues.push({
          at: 0,
          run: () => {
            this.set('r', goal([eye.x - 0.035, eye.y - 0.25, eye.z + 0.15], [0.15, 0.9, 0.4], [0.1, 0.45, -0.89], 0.9, [-0.55, -0.8, 0.25]), 4);
            Object.assign(puppet.torsoGoal, { lean: 0.12, tilt: -0.04, sink: 0.025 });
            puppet.torsoRate = 2.2;
            this.stuckLook(this.seatPoint(-0.35, this.T + 0.12, this.E + 0.9), 0.75, 2.5);
            puppet.faceGoal = { ...TIRED };
          },
        });
        end(back);
        break;
    }
    // (a can in the hand goes back first)
    this.play(cues, true);
  }

  /** The phone back down, and the sitting between things. */
  stuckDown(): void {
    if (!this.phoneUp) return this.stuckBase(4);
    this.putPhone();
    this.cues.push({ at: 0.78, run: () => this.stuckBase(4) });
    this.cues.sort((a, b) => a.at - b.at);
  }

  /** Something happens at the table (a reveal, a hit, the bell): an out seat's eyes go to it for a moment, and back. */
  stuckGlance(at: THREE.Vector3, seconds: number): void {
    if (!this.out || this.firstPerson) return;
    this.stuckGlanceLeft = seconds;
    this.look(at);
  }

  /** Once round: a push, and it runs out (the player's own view goes softly at both ends; the others go a little too far and come back). */
  private goRound(dt: number): void {
    const { turning, puppet } = this;
    if (this.lifting || puppet.feetUp > 0) {
      puppet.feetUp += ((this.lifting ? 0.105 : 0) - puppet.feetUp) * (1 - Math.exp(-(this.lifting ? 13 : 9) * dt));
      if (!this.lifting && puppet.feetUp < 5e-4) puppet.feetUp = 0;
    }
    if (!turning) return;
    turning.time += dt;
    const t = Math.min(1, turning.time / turning.seconds);
    const push = Math.min(1, t / 0.16);
    const s = this.firstPerson ? t * t * (3 - 2 * t) : (1 - (1 - t) ** 2.1 * (1 - 0.18 * (1 - push) * push)) * (push * push * (3 - 2 * push)) + 0.012 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.72) / 0.28)));
    const before = this.turned || (t >= 1 ? turning.way * Math.PI * 2 : 0);
    this.turned = t >= 1 ? 0 : turning.way * Math.PI * 2 * s;
    puppet.carry((t >= 1 ? turning.way * Math.PI * 2 : this.turned) - before);
    // (their feet come down when the knees are back under the table, and the star under them has nearly stopped)
    if (t > (this.firstPerson ? 0.92 : 0.84)) this.lifting = false;
    if (t >= 1) this.turning = null;
    // (the push off the edge rolls the chair back a hand's breadth, and it is drawn in again at the end: long legs went
    // round through the knees of the one beside)
    this.rolled = this.firstPerson || t >= 1 ? 0 : 0.15 * smooth(t / 0.12) * (1 - smooth((t - 0.66) / 0.32));
    this.puppet.character.root.rotation.y = this.turned;
    this.puppet.character.root.position.z = -this.rolled;
    this.puppet.character.root.updateMatrixWorld(true);
  }

  update(dt: number): void {
    this.goRound(dt);
    this.leaning(dt);
    if (this.pending && this.puppet.overTable('l')) this.takeUp();
    if (this.busy) {
      this.clock += dt;
      while (this.cues.length && this.cues[0].at <= this.clock) this.cues.shift()!.run();
      this.steer?.(this.clock - this.lead, dt);
      if (!this.cues.length) this.busy = false;
    }
    if (this.phoneHeld) this.phoneLife(dt);
    const { neckOut } = this.puppet;
    neckOut.lerp(this.neckGoal, 1 - Math.exp(-this.neckRate * dt));
    if (neckOut.lengthSq() < 1e-7 && this.neckGoal.lengthSq() === 0) neckOut.set(0, 0, 0);
    if (this.roomFor > 0 && (this.roomFor = Math.max(1e-3, this.roomFor - dt)) <= 1e-3 && !this.engaged) this.clearView(false);
    if (this.asideOn) {
      this.asideClock += dt;
      while (this.asides.length && this.asides[0].at <= this.asideClock) this.asides.shift()!.run();
    }
    // attention: a gesture's own target wins; between gestures the eyes go round the table
    this.speakerFor -= dt;
    this.heard += dt;
    if (this.firstPerson) return;
    if (this.out) {
      // (their eyes are their own business: a glance at the table, and back to what they were on)
      if (this.stuckGlanceLeft > 0 && (this.stuckGlanceLeft -= dt) <= 0) this.look(this.stuckEyes);
    } else if (!this.busy && !this.frozen) {
      this.glanceAt -= dt;
      if (this.glanceAt <= 0) this.lookAround();
    }
    if (this.onCards) {
      // the cards in the hand, or where they lie
      if (this.holding) this.cardsAt.copy(this.puppet.grip.l.position);
      else this.cardsAt.copy(this.laySpot).applyMatrix4(this.puppet.character.root.matrixWorld);
    }
    this.puppet.gazeGoal.copy(this.onCards ? this.cardsAt : this.onPhone ? this.puppet.grip.r.position : (this.glance ?? this.attention));
    // (with their back to the table they look where the chair looks)
    if (Math.cos(this.turned) < 0.55) this.puppet.gazeGoal.copy(_ahead.set(0, this.T + 0.38, 1.6).applyMatrix4(this.puppet.character.root.matrixWorld));
  }
}
