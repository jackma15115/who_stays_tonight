import * as THREE from 'three';
import type { SoundName } from '../audio/foley.ts';
import type { Character } from './Character.ts';
import { CARD_HEIGHT, CARD_STACK, CARD_THICKNESS, CARD_WIDTH, CardFan, FAN, Held, createCard, setCardFace, type CardFace } from './Cards.ts';
import { mountDevPanel, type DevPanel } from './hud/index.ts';
import type { ClipRound } from './clip.ts';
import { JAMMER, SHREDDER } from './gadgets.ts';
import { hairMeets, hairMeetsNothing, type Standing } from './hairPush.ts';
import { FRUIT, ITEM_HOLDS, PEN, SEAL, TableItems, URGE, type ItemAct, type ItemSound } from './Items.ts';
import { letGo } from './letGo.ts';
import { Order } from './order.ts';
import { SHEET, SLIP, makeSlip, type Change } from './papers.ts';
import { ASIDES, Performer, ROUNDS, type Aside } from './Performer.ts';
import { CAN, createBidPlate, createCan, createPhone, CUP, PHONE_STYLES, type PlateText } from './props/tableProps.ts';
import { GRIPS, Puppet, stanceFor, TABLE_COVER, type GripShape, type LegPose, type SeatLayout, type TableThing } from './Puppet.ts';
import { DiceSet, HeldRound } from './Rounds.ts';
import { LAYOUT, type Stage } from './Stage.ts';
import { KEPT } from './canvas.ts';

/** What a seat can be made to do. */
export type TableAction = 'rest' | 'play' | 'slam' | 'phone' | 'win' | 'lose' | 'raise' | 'lower' | 'point' | 'knock' | 'sip' | 'drink' | 'shake' | 'peek' | 'cover' | 'lift';
export const TABLE_ACTIONS: readonly TableAction[] = ['rest', 'play', 'slam', 'phone', 'win', 'lose', 'raise', 'lower', 'point', 'knock', 'sip', 'drink', 'shake', 'peek', 'cover', 'lift'];

export interface Pose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  /** how high the thing rises on its way there (metres) */
  lift?: number;
}

export const PHONE = { width: 0.072, height: 0.148, depth: 0.008 };
/** How a phone and a single card sit in the right hand. */
export const HOLD = {
  // the fingers run across its back, nearly square to its length, far enough to reach round its far edge; the thumb lies a
  // thumb's width in from the near edge of the screen
  phone: { shape: GRIPS.phone as GripShape, thickness: PHONE.depth + 0.001, anchor: [PHONE.width / 2 - 0.03, -PHONE.height / 2 + 0.054] as [number, number], turn: -1.45, half: [PHONE.width / 2, PHONE.height / 2] as [number, number] },
  // by its top corner, the fingers coming down over the top edge
  // a sheet and a slip by the middle of their near edge, printed on the side the fingers are on
  paper: { shape: GRIPS.pinch as GripShape, thickness: 0.0014, anchor: SHEET.pinch, turn: 0, half: [SHEET.width / 2, SHEET.height / 2] as [number, number] },
  slip: { shape: GRIPS.pinch as GripShape, thickness: 0.0014, anchor: SLIP.pinch, turn: 0, half: [SLIP.width / 2, SLIP.height / 2] as [number, number] },
  card: { shape: GRIPS.pinch as GripShape, thickness: CARD_THICKNESS + 0.0006, anchor: FAN.pinch, turn: -Math.PI + FAN.approach, half: [CARD_WIDTH / 2, CARD_HEIGHT / 2] as [number, number] },
};
export const outlineOf = (placement: typeof HOLD.phone) => ({ shape: placement.shape, thickness: placement.thickness, anchor: placement.anchor, turn: placement.turn, outline: [{ x: 0, y: 0, turn: 0, hw: placement.half[0], hh: placement.half[1] }] });

/** how thick the table's glass top is (metres; the room builds it so) */
export const GLASS_THICK = 0.012;
/**
 * Cards turned up in a challenge: from the turn (s) they stand up towards the player's eyes this long after it, are held up this
 * long, and come this much nearer to the player (m) meanwhile; the player leans in to read them.
 */
const REVEAL = { up: 0.55, held: 2.5, forward: 0.1 };

/**
 * A stand-in for a heeled shoe, until the outfits bring their own: the back of each shoe's sole is drawn down into a
 * block heel of that height (metres). The puppet then measures the shoe as it does any other.
 */
export function raiseHeels(root: THREE.Object3D, height: number): void {
  // Done on the shoe as it stands now, flat on the floor, in the character's own space (upright, metres): the shoe's
  // own numbers are packed, so each point is carried there by its foot's bone, moved, and carried back.
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !/^shoes/i.test(mesh.name)) return;
    const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const skinIndex = mesh.geometry.getAttribute('skinIndex');
    const skinWeight = mesh.geometry.getAttribute('skinWeight');
    const bones = mesh.skeleton.bones;
    const carried = (index: number): THREE.Matrix4 =>
      new THREE.Matrix4().copy(toRoot).multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse).multiply(bones[index].matrixWorld).multiply(mesh.skeleton.boneInverses[index]).multiply(mesh.bindMatrix);
    for (const side of ['l', 'r']) {
      const foot = bones.findIndex((bone) => bone.name === `foot_${side}`);
      const ball = bones.findIndex((bone) => bone.name === `ball_${side}`);
      if (foot < 0 || ball < 0) continue;
      const ankle = new THREE.Vector3().setFromMatrixPosition(bones[foot].matrixWorld).applyMatrix4(toRoot);
      const ahead = new THREE.Vector3().setFromMatrixPosition(bones[ball].matrixWorld).applyMatrix4(toRoot).sub(ankle).setY(0).normalize();
      const byFoot = carried(foot);
      const byBall = carried(ball);
      const back = byFoot.clone().invert();
      const mine: number[] = [];
      let floor = Infinity;
      const point = new THREE.Vector3();
      const from = new THREE.Vector3();
      for (let i = 0; i < position.count; i += 1) {
        let best = 0;
        for (let k = 1; k < 4; k += 1) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
        const index = skinIndex.getComponent(i, best);
        if (index !== foot && index !== ball) continue;
        floor = Math.min(floor, point.fromBufferAttribute(position, i).applyMatrix4(index === foot ? byFoot : byBall).y);
        if (index === foot) mine.push(i);
      }
      for (const i of mine) {
        point.fromBufferAttribute(position, i).applyMatrix4(byFoot);
        if (point.y > floor + 0.028) continue;
        // (the heel proper: none of it at the ankle, all of it from three centimetres behind)
        const share = THREE.MathUtils.clamp((-0.012 - from.copy(point).sub(ankle).dot(ahead)) / 0.02, 0, 1);
        if (!(share > 0)) continue;
        point.y -= height * share;
        point.applyMatrix4(back);
        position.setXYZ(i, point.x, point.y, point.z);
      }
    }
    position.needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
  });
}

/** What some of the things have to know: the card that is shredded, what the change request says, how many reminders there are by now. */
export interface ItemMore {
  card?: THREE.Mesh | null;
  change?: Change;
  count?: number;
  /** the slip's words are English */
  en?: boolean;
  /** which way play goes once the chair has turned */
  way?: 1 | -1;
}

export interface TableOptions {
  /** the cards each seat starts with */
  hands: CardFace[][];
  /** how the legs are kept, per seat (left out: by what is worn) */
  legs?: (LegPose | undefined)[];
}

const _shiver = new THREE.Quaternion();
const _creep = new THREE.Vector3();
const _vertical = new THREE.Vector3(0, 1, 0);
let halos: THREE.CanvasTexture | null = null;
/** Light that comes out from under a phone lying on its face: strongest along its edge, gone a few centimetres out. */
function haloTexture(): THREE.CanvasTexture {
  if (halos) return halos;
  const canvas = document.createElement('canvas');
  canvas.width = 147;
  canvas.height = 223;
  const c = canvas.getContext('2d', KEPT)!;
  c.filter = 'blur(13px)';
  c.fillStyle = '#ffffff';
  c.fillRect(33, 33, 81, 157);
  halos = new THREE.CanvasTexture(canvas);
  return halos;
}

/** One table with its four players, their cards and phones, and what lies on it. */
export interface Table {
  readonly cast: string[];
  readonly characters: Character[];
  readonly puppets: Puppet[];
  readonly fans: CardFan[];
  readonly performers: Performer[];
  readonly held: Held[];
  readonly phones: THREE.Object3D[];
  /** Have a seat taken, with its things on the table, or (false) an empty chair before a match. */
  show(k: number, on: boolean): void;
  /** everyone's eyes (world), kept up to date: what the others look at when they look at someone */
  readonly eyesAt: THREE.Vector3[];
  /** cards that were played, in the order they were laid */
  readonly played: THREE.Object3D[];
  /** things on their way down onto the table */
  readonly settling: { object: THREE.Object3D; from: Pose; to: Pose; time: number; duration: number; landed?: () => void }[];
  /** the surface things lie on, and the part of it the cards are kept to */
  readonly feltTop: number;
  readonly feltRadius: number;
  /** where the player's eye is (world), a little ahead of the head */
  readonly eye: THREE.Vector3;
  /** One seat does something. A slam glares at `target`'s seat (left out: the seat across). */
  act(seat: number, action: TableAction, target?: number): void;
  /** Give a seat these cards, in this order. */
  setHand(seat: number, faces: CardFace[]): void;
  /** Deal a seat these cards: they come from the middle of the table and lie face down in front of the seat. */
  deal(seat: number, faces: CardFace[]): void;
  /**
   * A seat plays cards, one after the other, face down: `count` of them, or with `picks` exactly those cards of its
   * fan. They are remembered as the last play until the next one.
   */
  playCards(seat: number, count: number, picks?: THREE.Mesh[]): void;
  /** Cards that were laid before anybody here was looking lie there. */
  lieBy(seat: number, count: number): void;
  /**
   * A small act at a seat (what a bot's `act` frame names), about the seat `target` if there is one. False when the
   * seat is in the middle of a gesture: the gesture wins.
   */
  aside(seat: number, name: Aside, options?: { seconds?: number; intensity?: number; target?: number | null }): boolean;
  /** A seat takes its phone off the table and holds it up, looking at it, until `putPhone`. */
  takePhone(seat: number): void;
  putPhone(seat: number): void;
  /** Cards a seat still has to lay (its play is not over), or one that it is about to shred. */
  playing(seat: number): boolean;
  /** Turn the cards of the last play face up in the middle of the table, as what they are. */
  reveal(faces: CardFace[]): void;
  /** Take everything that was played off the table. */
  clearPlayed(): void;
  /** Do this after so many seconds of the table's own time. */
  after(seconds: number, run: () => void): void;
  /** A phone on the table buzzes in short bursts, its light on the glass round it, until it is picked up or told to stop. */
  buzz(seat: number, on: boolean): void;
  /** The dice game's things in place of cards and phones: a cup of dice in front of everyone, the bid plate in the middle. */
  setDice(on: boolean): void;
  /** each seat's cup, tray and dice */
  readonly diceSets: DiceSet[];
  /** A seat shakes its cup; when it is down again these are under it (nothing known: five that nobody sees). */
  throwDice(seat: number, values: readonly number[]): void;
  /** What the plate in the middle says. */
  plate(text: PlateText): void;
  /**
   * A seat uses a thing of the item mode, on the seat `target`: at once, or as soon as its hands are free. `done` is called when it
   * has done its work (the neck is out, the wok has come, the mark is on the card, the new card is stamped). False when there is nothing to show it with.
   */
  useItem(seat: number, item: ItemAct, target?: number, done?: () => void, more?: ItemMore): boolean;
  /** The arrows that show which way round it goes, and from whom it goes on. */
  readonly order: Order;
  /** Take everything that was used off the table. */
  clearItems(): void;
  /** A seat's phone rings and creeps over the glass until it is taken; its owner answers, nods, and puts it back. */
  call(seat: number): void;
  /** What happens with that phone: it rings, is up for all to see, goes to the ear, comes down, one of its red dots goes out, it lies there again. */
  called: ((step: 'ring' | 'up' | 'ear' | 'dots' | 'gone' | 'back', seat: number) => void) | null;
  /** Somebody is gone for a round (or back): an empty chair that still turns a little, and a roll of paper that keeps the place. */
  leave(seat: number, away: boolean): void;
  readonly left: readonly boolean[];
  readonly items: TableItems;
  /** Where a seat's cards are now (in the hand, or before it), and where it lays what it plays (world). */
  cardsAt(seat: number): THREE.Vector3;
  pileAt(seat: number): THREE.Vector3;
  /** What is to be heard of the things that are used. */
  heard: ((what: ItemSound, seat: number) => void) | null;
  /** Told whenever something touches something, at that moment, where, and by whom: for whoever makes it heard. */
  touched: ((what: SoundName, at: THREE.Vector3, seat: number, way?: { hard?: number; seconds?: number }) => void) | null;
  /** For checks: the cans, cups and used things as they stand or are held. */
  rounds(): ClipRound[];
  /** Give a seat stand-in heels of that height (millimetres), once. */
  giveHeels(seat: number, millimetres: number): void;
  step(dt: number): void;
  /**
   * How fast the table runs (1 as usual): the fast-forward once every person is out. The others, what lies and moves on the table
   * and its timers go `times` as fast; the player's own body and view stay at their own pace.
   */
  quicken(times: number): void;
  /** Take the players and their things out of the scene. */
  dispose(): void;
}

/**
 * Seat the four characters at the stage's table (the player in the first seat, seen from their own eyes), give them
 * cards and phones and wire the performers to them.
 */
export function createTable(stage: Stage, cast: string[], characters: Character[], options: TableOptions): Table {
  const seatLayout: SeatLayout = {
    seatHeight: LAYOUT.seatHeight,
    tableHeight: LAYOUT.tableHeight,
    reach: LAYOUT.seatRadius,
    edge: LAYOUT.seatRadius - LAYOUT.tableRadius,
  };
  // (the surface things lie on: the glass itself, and the part of it the cards are kept to)
  const feltTop = LAYOUT.tableHeight + TABLE_COVER;
  const feltRadius = LAYOUT.tableRadius - 0.085;
  characters.forEach((character, k) => stage.seats[k].add(character.root));
  stage.scene.updateMatrixWorld(true);

  // everyone's eyes, kept up to date: what the others look at when they look at someone
  const eyesAt = stage.seats.map((seat) => new THREE.Vector3(0, 1.18, 0.05).applyMatrix4(seat.matrixWorld));
  // each seat's wedge of the floor under the table: half way to the neighbour on either side, as seen from the table's centre
  const seatAngles = stage.seats.map((seat) => Math.atan2(seat.position.x, -seat.position.z));
  const sectors = seatAngles.map((angle) => {
    let left = Math.PI;
    let right = Math.PI;
    for (const other of seatAngles) {
      const delta = Math.atan2(Math.sin(other - angle), Math.cos(other - angle));
      // (a neighbour at a larger angle sits on this seat's left)
      if (delta > 1e-6) left = Math.min(left, delta);
      else if (delta < -1e-6) right = Math.min(right, -delta);
    }
    return { l: left / 2, r: right / 2 };
  });
  const legs = options.legs ?? [];
  const puppets = characters.map((character, k) => new Puppet(character, { ...seatLayout, sector: sectors[k] }, stanceFor(cast[k], legs[k] ?? legs[0])));
  const giveHeels = (seat: number, millimetres: number): void => {
    if (!puppets[seat] || !(millimetres > 0)) return;
    raiseHeels(characters[seat].root, millimetres / 1000);
    puppets[seat].remeasure();
  };
  const fans = puppets.map((puppet, k) => {
    const fan = new CardFan(puppet, 'l');
    fan.set(options.hands[k] ?? []);
    stage.tableSet.add(fan.group);
    return fan;
  });
  const performers = puppets.map(
    (puppet, k) =>
      new Performer(
        puppet,
        k === 0,
        eyesAt.filter((_, other) => other !== k && other !== 0),
        { fan: fans[k].hold, card: outlineOf(HOLD.card), phone: outlineOf(HOLD.phone), paper: outlineOf(HOLD.paper), slip: outlineOf(HOLD.slip) },
      ),
  );
  const held = puppets.map((puppet) => new Held(puppet, 'r'));
  characters[0].setHeadVisible(false);
  /** the view is somewhere else than in the player's head */
  let outside = false;

  let clock = 0;

  // everyone's phone lies face down by their right hand
  const faceDown = (yaw: number): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, yaw, 0, 'YXZ'));
  const phoneHome: Pose[] = [];
  const phones = performers.map((performer, k) => {
    // each character's own phone: long side along Y, screen on +Z, the outer size exactly PHONE
    const phone = createPhone(PHONE, PHONE_STYLES[cast[k]] ?? PHONE_STYLES.default);
    const seat = stage.seats[k];
    const home = {
      position: performer.phoneSpot.clone().setY(feltTop + PHONE.depth / 2 + 0.0008).applyMatrix4(seat.matrixWorld),
      quaternion: faceDown(seat.rotation.y + 0.12),
    };
    phoneHome.push(home);
    phone.position.copy(home.position);
    phone.quaternion.copy(home.quaternion);
    stage.tableSet.add(phone);
    return phone;
  });

  const phoneThing: TableThing[] = phones.map((object) => ({ object, centre: new THREE.Vector3(), half: new THREE.Vector3(PHONE.width / 2, PHONE.height / 2, PHONE.depth / 2) }));
  const pileThing: TableThing[] = fans.map((fan) => ({ object: fan.group, centre: new THREE.Vector3(), half: new THREE.Vector3() }));

  // everyone's can stands beside their right hand; in the dice game a cup of dice stands in front of them
  const uprightAt = (spot: THREE.Vector3, k: number): THREE.Vector3 => spot.clone().setY(feltTop + 0.0004).applyMatrix4(stage.seats[k].matrixWorld);
  // (the player's own is turned so that they read its label when they hold it up)
  const canHome: Pose[] = [];
  const cans = performers.map((performer, k) => {
    const can = createCan(cast[k]);
    const home = { position: uprightAt(performer.canSpot, k), quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), stage.seats[k].rotation.y + 0.5 + k + (k === 0 ? 0.45 : 0)) };
    canHome.push(home);
    can.position.copy(home.position);
    can.quaternion.copy(home.quaternion);
    stage.tableSet.add(can);
    return can;
  });
  const diceSets = performers.map((performer, k) => {
    const set = new DiceSet(stage.tableSet, uprightAt(performer.cupSpot, k), stage.seats[k].rotation.y);
    set.show(false);
    return set;
  });
  const bidPlate = createBidPlate();
  bidPlate.object.position.set(0, feltTop + 0.0004, 0);
  bidPlate.object.visible = false;
  stage.tableSet.add(bidPlate.object);
  const inHand = puppets.map((puppet) => new HeldRound(puppet, 'r'));
  /** (only a jammer is ever in the left hand) */
  const inLeft = puppets.map((puppet) => new HeldRound(puppet, 'l'));
  /** whose phone rings until it is taken, and who is in the middle of a call */
  const ringing = performers.map(() => false);
  const calls = performers.map(() => false);
  /** who is gone for the round, and since when their chair turns */
  const left = performers.map(() => false);
  const turning = performers.map(() => -1);
  /** who goes round with their chair */
  const spinning = performers.map(() => false);
  let diceOn = false;
  /** whose can has still to be opened */
  const fresh = performers.map(() => false);
  /** whose cards were on their way at the last look */
  const sliding = performers.map(() => false);
  /** what each cup is thrown to when it comes down */
  const thrown: (readonly number[])[] = performers.map(() => []);

  // a phone that wants something: it shivers on the glass, and its screen shines out from under it
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: haloTexture(), color: 0x9fc2ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
  const buzzing: ({ light: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; since: number; on: boolean } | null)[] = phones.map(() => null);
  const buzz = (seat: number, on: boolean): void => {
    const was = buzzing[seat];
    if (!phones[seat] || (was !== null) === on || (!on && ringing[seat])) return;
    if (was) {
      was.light.removeFromParent();
      was.light.material.dispose();
      buzzing[seat] = null;
      if (held[seat].item !== phones[seat] && !calls[seat]) {
        phones[seat].position.copy(phoneHome[seat].position);
        phones[seat].quaternion.copy(phoneHome[seat].quaternion);
      }
      return;
    }
    const light = new THREE.Mesh(halo.geometry, halo.material.clone()) as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    light.scale.set(PHONE.width + 0.075, 1, PHONE.height + 0.075);
    light.position.copy(phoneHome[seat].position).setY(feltTop + 0.0007);
    light.rotation.y = stage.seats[seat].rotation.y + 0.12;
    light.renderOrder = 3;
    stage.tableSet.add(light);
    buzzing[seat] = { light, since: clock, on: false };
  };

  // things dropped onto the table glide the last few centimetres
  const settling: Table['settling'] = [];
  /** A turned-up card stood up towards the player's eyes, on its near edge, a little nearer to them than where it lies. */
  const presented = (at: THREE.Vector3): Pose => {
    const toward = eye.clone().sub(at).setY(0).normalize();
    const foot = at.clone().addScaledVector(toward, REVEAL.forward + CARD_HEIGHT / 2);
    foot.y = feltTop + 0.0015;
    const z = eye.clone().sub(foot.clone().setY(foot.y + CARD_HEIGHT / 2)).normalize();
    const y = new THREE.Vector3(0, 1, 0).addScaledVector(z, -z.y).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    return { position: foot.addScaledVector(y, CARD_HEIGHT / 2), quaternion: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)), lift: 0.015 };
  };
  const settle = (object: THREE.Object3D, to: Pose, duration = 0.16, landed?: () => void): void => {
    for (let i = settling.length - 1; i >= 0; i -= 1) if (settling[i].object === object) settling.splice(i, 1);
    settling.push({ object, from: { position: object.position.clone(), quaternion: object.quaternion.clone() }, to, time: 0, duration, landed });
  };
  const touch = (what: SoundName, at: THREE.Vector3, seat: number, way?: { hard?: number; seconds?: number }): void => made.touched?.(what, at, seat, way);
  const played: THREE.Object3D[] = [];
  // cards that were played lie on the table for good: a hand that comes down there rests on them
  const playedThing: TableThing[] = [];
  const cardHalf = new THREE.Vector3(CARD_WIDTH / 2, CARD_HEIGHT / 2, CARD_THICKNESS / 2);
  const inFront = stage.seats.map((seat) => new THREE.Vector3(0, LAYOUT.tableHeight, seatLayout.edge + 0.3).applyMatrix4(seat.matrixWorld));
  /** Where a seat's cards are now: in its hand, or laid before it. */
  const cardsAt = (seat: number, out = new THREE.Vector3()): THREE.Vector3 => (fans[seat].inHand ? out.copy(puppets[seat].grip.l.position) : out.copy(performers[seat].laySpot).applyMatrix4(stage.seats[seat].matrixWorld));
  /** Where a seat's played cards lie, in a loose pile: past the far end of its phone, clear of every can, short of the middle. */
  const pileAt = (seat: number): THREE.Vector3 =>
    new THREE.Vector3(-0.03 + (Math.random() - 0.5) * 0.03, feltTop, seatLayout.reach - 0.235 + (Math.random() - 0.5) * 0.02).applyMatrix4(stage.seats[seat].matrixWorld);
  /** A card comes to lie face down on its seat's pile: it slides there from where it is let go, turned as the hand had it, or by `yaw`. */
  const layCard = (seat: number, card: THREE.Object3D, yaw?: number): void => {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(card.quaternion);
    const position = pileAt(seat).setY(0);
    const under = played.filter((other) => other.position.distanceTo(position.clone().setY(other.position.y)) < 0.11).length;
    position.y = feltTop + CARD_THICKNESS / 2 + 0.0004 + under * CARD_STACK;
    settle(card, { position, quaternion: faceDown(yaw ?? Math.atan2(up.x, up.z) + (Math.random() - 0.5) * 0.12) }, 0.22, () => touch('card', position, seat));
    touch('slide', card.position, seat, { seconds: 0.2, hard: 0.6 });
    played.push(card);
    playedThing.push({ object: card, centre: new THREE.Vector3(), half: cardHalf });
  };

  // ---- what is used in the item mode
  const hear = (what: ItemSound, seat: number): void => made.heard?.(what, seat);
  const items = new TableItems({
    parent: stage.tableSet,
    top: feltTop,
    seats: stage.seats,
    standing: () => [
      ...cans.map((can) => ({ at: can.position, radius: CAN.radius, tall: true })),
      ...phones.map((phone) => ({ at: phone.position, radius: 0.07, tall: false })),
      ...played.map((card) => ({ at: card.position, radius: 0.045, tall: false })),
    ],
    sound: hear,
    warm: (things) => stage.prepare(things),
    settle: (object, to, seconds) => settle(object, to, seconds),
  });
  /** what a seat will use when its hands are free, and until when it is worth it */
  /** (`play`: the last play before it was asked for. A play of theirs that came after it waits for it) */
  const waiting: { seat: number; run: () => void; until: number; phone?: boolean; card?: boolean; play?: number }[] = [];
  const first = (seat: number): boolean => waiting.some((one) => one.seat === seat && one.play !== undefined && one.play < inPlay[seat]);

  // ---- plays: which cards a seat still has to lay, and which cards were the last play
  const queues: (THREE.Mesh | null)[][] = performers.map(() => []);
  /** the card a seat's seal comes down on, and whom its wok goes to */
  const pressed: (THREE.Object3D | null)[] = performers.map(() => null);
  const wokTo = performers.map((_, k) => (k + 1) % 4);
  /** whose cards a seat's neck goes to */
  const watched = performers.map((_, k) => (k + 2) % 4);
  /** told when the thing a seat uses has done its work */
  const worked: ((() => void) | null)[] = performers.map(() => null);
  /** what the thing a seat uses has to know */
  const told: ItemMore[] = performers.map(() => ({}));
  const order = new Order(stage.seats, feltTop, (at) => {
    hear('arrow', at.z < 0 ? 0 : 2);
  });
  stage.tableSet.add(order.object);
  /** where a seat's jammer goes */
  const jamSpot = performers.map(() => new THREE.Vector3());
  /** The call is over, or was cut short. */
  const endCall = (k: number): void => {
    ringing[k] = calls[k] = false;
    Object.assign(performers[k].creep, { x: 0, z: 0, turn: 0 });
    buzz(k, false);
    made.called?.('back', k);
  };
  const work = (k: number): void => {
    const done = worked[k];
    worked[k] = null;
    done?.();
  };
  /** the play each seat is in the middle of (0: none), and the newest play at the table */
  const inPlay = performers.map(() => 0);
  let plays = 0;

  performers.forEach((performer, k) => {
    const hand = held[k];
    const fan = fans[k];
    const seat = stage.seats[k];
    performer.grab = (position, quaternion) => fan.grab(position, quaternion);
    performer.taken = () => items.lying(k) !== null || items.carrier === k;
    performer.tall = () => items.lying(k) === 'urge';
    performer.onBeat = (beat) => {
      switch (beat) {
        case 'reset': {
          fan.offer(false);
          const item = hand.drop();
          if (item === phones[k]) settle(item, phoneHome[k]);
          else if (item && !(item instanceof THREE.Mesh)) items.dropped(k, item);
          else if (item) layCard(k, item);
          const round = inHand[k].drop();
          if (round === cans[k]) settle(round, canHome[k], 0.3);
          else if (round && performer.thing) {
            if (performer.thing === 'pot') items.shove(wokTo[k], k);
            else if (performer.thing === 'pen') items.putPen(k);
            else items.put(k);
          }
          else if (round) {
            diceSets[k].close(false);
            settle(round, diceSets[k].cupHome, 0.26);
            settle(diceSets[k].tray, diceSets[k].trayHome, 0.2);
          }
          if (inLeft[k].drop()) items.put(k, 0.2, false, jamSpot[k]);
          if (calls[k]) endCall(k);
          // (something else came before the slip was fetched: it is on the spike all the same)
          if (worked[k] && items.wants(k)) {
            const slip = makeSlip(told[k].count ?? 1, told[k].en === true);
            slip.position.copy(puppets[k].handAt('r').clone().applyMatrix4(seat.matrixWorld));
            stage.tableSet.add(slip);
            items.spike(k, slip);
          }
          work(k);
          break;
        }
        case 'paperReady':
          hand.ready(HOLD.paper, 0.02);
          break;
        case 'paper': {
          const { change = { was: '合同', now: '账单', en: false } } = told[k];
          const { grip } = puppets[k];
          hand.give(items.file(k, change, grip.r.position, grip.r.quaternion), HOLD.paper, 0.02);
          hear('paper', k);
          break;
        }
        case 'slapped':
          if (hand.item && hand.item !== phones[k]) hand.drop();
          items.slap(k);
          stage.shake(k === 0 ? 0.012 : 0.007);
          hear('slap', k);
          break;
        case 'strike':
          items.strike(k);
          hear('strike', k);
          break;
        case 'flip':
          inHand[k].loosen();
          items.flip(k);
          break;
        case 'printed':
          items.print(k);
          stage.shake(k === 0 ? 0.01 : 0.006);
          hear('print', k);
          work(k);
          break;
        case 'publish':
          items.publish(k);
          break;
        case 'penAway':
          inHand[k].drop();
          items.putPen(k);
          break;
        case 'slipReady':
          hand.ready(HOLD.slip, 0.02);
          break;
        case 'slip': {
          const { grip } = puppets[k];
          const slip = makeSlip(told[k].count ?? 1, told[k].en === true);
          slip.position.copy(grip.r.position);
          slip.quaternion.copy(grip.r.quaternion);
          stage.tableSet.add(slip);
          hand.give(slip, HOLD.slip, 0.02);
          hear('paper', k);
          break;
        }
        case 'spiked': {
          const slip = hand.item !== phones[k] ? hand.drop() : null;
          if (slip) items.spike(k, slip);
          stage.shake(k === 0 ? 0.008 : 0.005);
          hear('pierce', k);
          break;
        }
        case 'bell':
          hear('bell', k);
          work(k);
          break;
        case 'spin':
          hear('spin', k);
          if (k === 0 && performer.still) stage.shake(0.004);
          break;
        case 'turned':
          order.turn(told[k].way ?? (order.way === 1 ? -1 : 1), k);
          work(k);
          break;
        case 'leftReady':
          inLeft[k].ready(ITEM_HOLDS.jammer, undefined, 0, 0.03);
          break;
        case 'left': {
          const { grip } = puppets[k];
          const object = items.bring(k, 'jammer', grip.l.position, grip.l.quaternion, performer.thingTurn);
          if (object) inLeft[k].give(object, ITEM_HOLDS.jammer, JAMMER.grip, 0.02);
          hear('fetch', k);
          break;
        }
        case 'jam':
          items.jam(k);
          hear('switch', k);
          work(k);
          break;
        case 'leftAway':
          inLeft[k].release();
          items.put(k, 0.06, true, jamSpot[k]);
          break;
        case 'ear':
        case 'dots':
        case 'gone':
          made.called?.(beat, k);
          break;
        case 'feed': {
          const card = hand.drop();
          items.feed(k, card && card !== phones[k] ? (card as THREE.Mesh) : null);
          work(k);
          break;
        }
        case 'offer':
          fan.offer();
          hand.ready(HOLD.card, 0.018);
          break;
        case 'reach':
          // open wide: the hand comes in with its index finger well clear behind the card (Performer.playCard)
          hand.ready(HOLD.card, 0.05);
          break;
        case 'take': {
          const card = fan.take();
          if (!card) {
            hand.ready(null);
            break;
          }
          card.userData.play = inPlay[k];
          card.userData.seat = k;
          stage.tableSet.add(card);
          hand.give(card, HOLD.card);
          break;
        }
        case 'release': {
          const item = hand.drop();
          if (item) layCard(k, item);
          break;
        }
        case 'phone':
          if (ringing[k]) {
            ringing[k] = false;
            buzz(k, false);
            made.called?.('up', k);
          }
          hand.give(phones[k], HOLD.phone, 0.2);
          touch('phoneUp', phones[k].position, k);
          break;
        case 'phoneAway': {
          const item = hand.drop();
          if (item) settle(item, phoneHome[k], undefined, () => touch('phoneDown', phoneHome[k].position, k));
          if (calls[k]) endCall(k);
          break;
        }
        case 'layCards':
          fan.layDown(performer.tossSpot.clone().applyMatrix4(seat.matrixWorld), seat.rotation.y + 0.35);
          break;
        case 'putCards':
          fan.layDown(performer.laySpot.clone().applyMatrix4(seat.matrixWorld), seat.rotation.y, 0.006);
          break;
        case 'holdCards':
          if (!fan.inHand && fan.cards.length) touch('raise', fan.group.position, k);
          fan.pickUp();
          break;
        case 'canReady':
          inHand[k].ready(ROUNDS.can, cans[k], CAN.grip);
          break;
        case 'can':
          inHand[k].give(cans[k], ROUNDS.can, CAN.grip);
          touch('canUp', cans[k].position, k);
          // (a round that was lost is a new can: the tab goes on its way up)
          if (fresh[k]) timers.push({ at: clock + 0.3, run: () => touch('can', cans[k].position, k) });
          fresh[k] = false;
          break;
        case 'gulp':
          touch('gulp', eyesAt[k], k);
          break;
        case 'canAway': {
          const item = inHand[k].release();
          if (item) settle(item, canHome[k], 0.12, () => touch('canDown', canHome[k].position, k));
          break;
        }
        case 'cupReady':
          inHand[k].ready(ROUNDS.cup, diceSets[k].cup, CUP.grip);
          break;
        case 'cup':
          inHand[k].give(diceSets[k].cup, ROUNDS.cup, CUP.grip);
          touch('cupUp', diceSets[k].cupHome.position, k);
          break;
        case 'cupShut':
          diceSets[k].close(true);
          // (Performer.shakeDice)
          timers.push({ at: clock + 0.16, run: () => touch('shake', diceSets[k].cupHome.position, k, { seconds: 0.85 }) });
          break;
        case 'cupAway':
        case 'thrown': {
          const item = inHand[k].release();
          diceSets[k].close(false);
          if (item) settle(item, diceSets[k].cupHome, 0.1, () => touch('cupDown', diceSets[k].cupHome.position, k, { hard: beat === 'thrown' ? 1 : 0.45 }));
          if (beat === 'thrown') {
            settle(diceSets[k].tray, diceSets[k].trayHome, 0.1);
            diceSets[k].set(thrown[k]);
            stage.shake(k === 0 ? 0.006 : 0.002);
          }
          break;
        }
        case 'itemReady':
          inHand[k].ready(ITEM_HOLDS[performer.thing!], performer.thing === 'pot' && items.carrier === k ? items.ear : undefined, 0, performer.thing === 'pot' && items.carrier === k ? 0.12 : 0.03);
          break;
        case 'item': {
          const thing = performer.thing!;
          const { grip } = puppets[k];
          const object = items.bring(k, thing, grip.r.position, grip.r.quaternion, performer.thingTurn);
          if (object) inHand[k].give(object, ITEM_HOLDS[thing], thing === 'fruit' ? FRUIT.grip : thing === 'stamp' ? SEAL.grip : thing === 'shredder' ? SHREDDER.grip : thing === 'pen' ? PEN.grip : thing === 'urge' ? URGE.grip : 0, 0.02);
          hear('fetch', k);
          break;
        }
        case 'bite':
          items.bite(k);
          hear('bite', k);
          break;
        case 'crack':
        case 'snap':
          hear(beat, k);
          // (the player has seen them when they are back)
          if (beat === 'snap' && k === 0) work(k);
          break;
        case 'stretch': {
          hear(beat, k);
          const them = watched[k];
          const face = k === 0 ? eyesAt[0] : puppets[k].longNeck.middle;
          performers.forEach((other, n) => n !== k && n !== them && other.notice(face, 2.4));
          timers.push({ at: clock + 0.28, run: () => performers[them].shrink(eyesAt[k], 1.65, k === 0 ? 1.62 : undefined) });
          break;
        }
        case 'over':
          if (k !== 0) work(k);
          break;
        case 'sealDown': {
          const card = pressed[k];
          if (card) items.mark(card, puppets[k].grip.r.position, seat.rotation.y + 0.18);
          stage.shake(k === 0 ? 0.016 : 0.009);
          hear('stamp', k);
          work(k);
          break;
        }
        case 'wokDown':
          performer.pushWay.copy(items.setDown(wokTo[k], k));
          if (!inHand[k].item) inHand[k].give(items.ear, ITEM_HOLDS.pot, 0, 0.05);
          performers[wokTo[k]]?.notice(items.ear.position, 2);
          stage.shake(k === 0 ? 0.01 : 0.006);
          hear('clank', k);
          break;
        case 'itemLoose':
          inHand[k].loosen();
          break;
        case 'itemAway':
          inHand[k].release();
          if (performer.thing === 'pot') {
            const seconds = items.shove(wokTo[k], k);
            timers.push({ at: clock + seconds, run: () => work(k) });
          } else {
            items.put(k, performer.thing === 'fruit' ? 0.34 : 0.08, true);
            hear('put', k);
          }
          break;
        case 'knock':
          touch('knock', puppets[k].grip.r.position, k);
          stage.shake(k === 0 ? 0.004 : 0.0015);
          break;
        case 'tap':
          touch('tap', puppets[k].grip.r.position, k);
          break;
        case 'impact':
          touch('slam', puppets[k].grip.r.position, k);
          stage.shake(k === 0 ? 0.03 : 0.014);
          break;
        default:
      }
    };
  });
  performers.forEach((performer) => performer.rest(true));

  const act = (seat: number, action: TableAction, target = (seat + 2) % 4): void => {
    const performer = performers[seat];
    if (!performer) return;
    // whoever does something has the table's eyes for a moment
    // (nobody looks up because somebody takes up or lays down their cards)
    if (action !== 'rest' && action !== 'raise' && action !== 'lower') performers.forEach((other, k) => k !== seat && other.notice(eyesAt[seat], action === 'play' ? 2 : 3.2));
    // (a cup in the hand goes down over its dice first)
    if (action === 'rest' && performer.holdingCup) performer.coverDice();
    else if (action === 'rest') performer.rest(true);
    else if (action === 'play') performer.playCard();
    else if (action === 'slam') performer.slam(eyesAt[target]);
    else if (action === 'phone') performer.checkPhone();
    else if (action === 'win') performer.win();
    else if (action === 'lose') performer.lose();
    else if (action === 'raise') performer.raiseCards();
    else if (action === 'point') performer.point(eyesAt[target]);
    else if (action === 'knock') performer.knock();
    else if (action === 'sip') performer.drink(1, 0.55);
    else if (action === 'drink') {
      fresh[seat] = true;
      performer.drink(2, 1, true);
    }
    else if (action === 'shake') performer.shakeDice();
    else if (action === 'peek') performer.peekDice();
    else if (action === 'cover') performer.coverDice();
    else if (action === 'lift') performer.liftCup();
    else performer.lowerCards();
  };

  /** Put a card straight onto the table in front of a seat, face down: a card there was no time to lay by hand. */
  const dropCard = (seat: number, card: THREE.Object3D): void => {
    if (!card.parent) {
      // (a card made up on the spot: it comes from just above where it lands)
      stage.tableSet.add(card);
      card.position.copy(pileAt(seat)).setY(feltTop + 0.04);
      card.quaternion.copy(faceDown(stage.seats[seat].rotation.y));
    }
    layCard(seat, card, stage.seats[seat].rotation.y + (Math.random() - 0.5) * 0.5);
  };
  /** Finish a seat's play at once: what is in the hand and what is still to come lands on the table. */
  const finishPlay = (seat: number): void => {
    const queue = queues[seat];
    if (!inPlay[seat]) return;
    const serial = inPlay[seat];
    if (performers[seat].busy && held[seat].item !== phones[seat]) performers[seat].rest(true);
    while (queue.length) {
      const wanted = queue.shift() ?? null;
      fans[seat].pick(wanted);
      const card = fans[seat].take() ?? createCard('hidden');
      card.userData.play = serial;
      card.userData.seat = seat;
      dropCard(seat, card);
    }
    inPlay[seat] = 0;
  };

  const timers: { at: number; run: () => void }[] = [];
  /** the next seat whose neck is made ready, and when (the player's own is never seen) */
  let necks = 0;
  /** the chairs have been found in the room */
  let seated = false;
  let neckAt = 0;

  const eye = new THREE.Vector3();
  const forward = new THREE.Vector3();
  // what long hair makes way for: the cans, the player's coffee (part of the room, which lists it), the cups of dice
  const standing: Standing[] = cans.map((object) => ({ object, radius: CAN.radius, height: CAN.height }));
  const cups: Standing[] = diceSets.map(({ cup }) => ({ object: cup, radius: CUP.mouth, height: CUP.height }));
  /** (and what the items put there, made again each frame) */
  const meets: Standing[] = [];
  let atEar = 0;
  const phoneHalf = new THREE.Vector3(PHONE.width / 2, PHONE.height / 2, PHONE.depth / 2);
  void fetch('/models/room/room.json')
    .then((response) => (response.ok ? (response.json() as Promise<{ props?: { name: string; centre: number[]; half: number[] }[] }>) : null))
    .then((room) => {
      const coffee = room?.props?.find(({ name }) => name === 'coffee');
      if (!coffee) return;
      const object = new THREE.Object3D();
      object.position.set(coffee.centre[0], coffee.centre[1] - coffee.half[1], coffee.centre[2]);
      standing.push({ object, radius: coffee.half[0], height: coffee.half[1] * 2 });
    })
    .catch(() => undefined);

  let speed = 1;
  const step = (own: number): void => {
    // (the player's own seat at its own pace, all else at the table's)
    const dt = own * speed;
    clock += dt;
    for (let i = 0; i < timers.length; ) {
      if (timers[i].at <= clock) timers.splice(i, 1)[0].run();
      else i += 1;
    }
    // the next card of a play, once the hand is free for it
    queues.forEach((queue, k) => {
      const performer = performers[k];
      if (!queue.length) {
        if (inPlay[k] && !performer.engaged && held[k].item === null) inPlay[k] = 0;
        return;
      }
      if (performer.engaged || first(k)) return;
      if (!fans[k].cards.length || !performer.holdingCards) {
        finishPlay(k);
        return;
      }
      fans[k].pick(queue.shift() ?? null);
      act(k, 'play');
    });

    for (let i = 0; i < waiting.length; ) {
      const { seat, run, until, phone, play = Infinity } = waiting[i];
      if (clock > until) waiting.splice(i, 1);
      else if (!performers[seat].engaged && (!inPlay[seat] || play < inPlay[seat]) && (phone || !performers[seat].holdingPhone)) {
        waiting.splice(i, 1);
        run();
      } else i += 1;
    }

    // the player's own head follows where they look, and goes round with their chair
    const yaw = stage.look.yaw + performers[0].turned;
    const cos = Math.cos(stage.look.pitch);
    forward.set(Math.sin(yaw) * cos, -Math.sin(stage.look.pitch), Math.cos(yaw) * cos);
    puppets[0].eyePosition(eye);
    puppets[0].gazeGoal.copy(eye).addScaledVector(forward, 3);
    if (!performers[0].busy) puppets[0].torsoGoal.twist = stage.look.yaw * 0.3;

    // what lies on the table in front of each player
    puppets.forEach((puppet, k) => {
      puppet.things.length = 0;
      const phone = phones[k];
      if (!diceOn && held[k].item !== phone && !settling.some((item) => item.object === phone)) puppet.things.push(phoneThing[k]);
      if (!fans[k].inHand && !fans[k].moving && fans[k].cards.length) {
        fans[k].footprint(pileThing[k].centre, pileThing[k].half);
        puppet.things.push(pileThing[k]);
      }
      // the last few played cards within this player's reach
      for (let i = playedThing.length - 1, added = 0; i >= 0 && added < 8; i -= 1) {
        const card = playedThing[i].object;
        if (card.position.distanceToSquared(inFront[k]) > 0.16 || settling.some((item) => item.object === card)) continue;
        puppet.things.push(playedThing[i]);
        added += 1;
      }
    });
    performers.forEach((performer, k) => performer.update(k ? dt : own));
    puppets.forEach((puppet, k) => puppet.update(k ? dt : own));
    puppets.forEach((puppet, k) => k && puppet.eyePosition(eyesAt[k]));
    fans.forEach((fan, k) => {
      fan.update(k ? dt : own);
      if (sliding[k] && !fan.moving && !fan.inHand && fan.cards.length) touch('lower', fan.group.position, k);
      sliding[k] = fan.moving;
    });
    held.forEach((hand, k) => hand.update(k ? dt : own));
    inHand.forEach((hand, k) => hand.update(k ? dt : own));
    inLeft.forEach((hand, k) => hand.update(k ? dt : own));
    turning.forEach((since, k) => {
      if (since < 0) return;
      // (nobody holds it any more: it runs out)
      const t = clock - since;
      stage.chairs.turn(k, (k === 1 ? -1 : 1) * (1.02 - 0.92 * Math.exp(-1.15 * t)));
      if (t > 6) turning[k] = -1;
    });
    buzzing.forEach((buzzed, k) => {
      if (!buzzed) return;
      const t = ringing[k] ? (clock - buzzed.since) % 0.62 : (clock - buzzed.since) % 1.15;
      const on = ringing[k] ? t < 0.48 : t < 0.52 && (t % 0.27) < 0.2;
      const still = settling.some((item) => item.object === phones[k]) || held[k].item === phones[k];
      if (!still) {
        phones[k].position.copy(phoneHome[k].position);
        phones[k].quaternion.copy(phoneHome[k].quaternion);
        if (on && !buzzed.on) touch('buzz', phoneHome[k].position, k, { seconds: ringing[k] ? 0.44 : 0.18 });
        buzzed.on = on;
        if (ringing[k]) {
          // (a call: it walks over the glass towards its owner, and turns)
          const { creep } = performers[k];
          if (on) {
            creep.x += 0.007 * dt;
            creep.z -= 0.042 * dt;
            creep.turn += 0.36 * dt;
          }
          phones[k].position.add(_creep.set(creep.x, 0, creep.z).applyQuaternion(stage.seats[k].quaternion));
          phones[k].quaternion.premultiply(_shiver.setFromAxisAngle(_vertical, creep.turn));
          buzzed.light.position.copy(phones[k].position).setY(feltTop + 0.0007);
          buzzed.light.rotation.y = stage.seats[k].rotation.y + 0.12 + creep.turn;
        }
        if (on) {
          phones[k].position.x += Math.sin(clock * 190) * 0.0005;
          phones[k].position.z += Math.cos(clock * 170) * 0.0005;
          phones[k].quaternion.premultiply(_shiver.setFromAxisAngle(_vertical, Math.sin(clock * 150) * 0.007));
        }
      }
      const { material } = buzzed.light;
      material.opacity += ((still ? 0 : t < 0.7 ? 0.85 : 0.3) - material.opacity) * (1 - Math.exp(-14 * dt));
    });
    for (let i = settling.length - 1; i >= 0; i -= 1) {
      const item = settling[i];
      item.time = Math.min(1, item.time + dt / item.duration);
      const t = item.time * item.time * (3 - 2 * item.time);
      item.object.position.lerpVectors(item.from.position, item.to.position, t);
      if (item.to.lift) item.object.position.y += Math.sin(t * Math.PI) * item.to.lift;
      item.object.quaternion.slerpQuaternions(item.from.quaternion, item.to.quaternion, t);
      if (item.time >= 1) {
        settling.splice(i, 1);
        item.landed?.();
      }
    }
    diceSets.forEach((set) => set.cup.visible && set.update(dt));
    // (long hair goes round what stands there, and lies under a phone at the ear)
    const caller = held.findIndex((hand, k) => k > 0 && hand.item === phones[k] && phones[k].getWorldPosition(_creep).distanceTo(eyesAt[k]) < 0.3);
    atEar = caller > 0 ? Math.min(1, atEar + dt / 0.1) : 0;
    puppets.forEach((puppet, k) => (puppet.drawnBack = items.lying(k) === 'urge' ? 0.024 : 0));
    meets.length = 0;
    meets.push(...(diceOn ? cups : standing));
    items.hairWay(meets);
    hairMeets(meets, { height: LAYOUT.tableHeight, radius: LAYOUT.tableRadius }, caller > 0 ? { object: phones[caller], half: phoneHalf, ear: eyesAt[caller], there: atEar } : null);
    items.update(dt);
    order.update(dt);
    stage.spin = performers[0].turned;
    performers.forEach(({ turned, rolled }, k) => {
      if (turned === 0 && rolled === 0 && !spinning[k]) return;
      spinning[k] = turned !== 0 || rolled !== 0;
      stage.chairs.turn(k, turned, rolled);
    });
    // (where there are odd fruits the necks are cut beforehand, one after the other, and their shaders made)
    if (items.ready && !seated) {
      seated = true;
      stage.chairs.prepare();
      // (the chairs drawn as pieces for a moment, where they stand; and the things under the floor, one after the other)
      timers.push({ at: clock + 0.3, run: () => stage.chairs.show(true) }, { at: clock + 0.4, run: () => stage.chairs.show(false) });
      items.samples().forEach((sample, i) => {
        sample.traverse((node) => (node.frustumCulled = false));
        const under = new THREE.Group().add(sample);
        under.position.y = -4;
        timers.push(
          { at: clock + 0.5 + i * 0.1, run: () => void stage.scene.add(under) },
          { at: clock + 0.56 + i * 0.1, run: () => under.removeFromParent() },
        );
      });
    }
    if (items.ready && necks < puppets.length && clock > neckAt) {
      const { longNeck } = puppets[necks];
      neckAt = clock + 0.4;
      if (necks === 0) {
        // (their head is seen when the view goes over to another's cards)
        for (const mesh of characters[0].meshes) {
          const { map } = mesh.material as THREE.MeshStandardMaterial;
          if (!mesh.visible && map) stage.renderer.initTexture(map);
        }
      } else {
        longNeck.prepare();
        void Promise.all(longNeck.drawnSkin.map((skin) => stage.prepare(skin))).then(() => {
          const away = longNeck.carry();
          timers.push({ at: clock + 0.3, run: away });
        });
      }
      necks += 1;
    }
    puppets[0].eyePosition(eye);
    eye.addScaledVector(forward, 0.05);
    eyesAt[0].copy(eye);
    // (a view that is on its way is where the others see the player's face)
    stage.flight = performers[0].flight;
    if (stage.flight) eyesAt[0].lerp(stage.flight.eye, stage.flight.share);
    // (and from there the player's own body has a head)
    const away = stage.flight !== null && stage.flight.share > 0 && stage.flight.eye.distanceTo(eye) > 0.3;
    if (away !== outside) characters[0].setHeadVisible((outside = away));
  };
  // the others meet the eyes of whoever sits in the first seat: the camera
  performers.forEach((performer, k) => {
    if (k) performer.viewer = eyesAt[0];
  });

  const made: Table = {
    cast,
    characters,
    puppets,
    fans,
    performers,
    held,
    phones,
    show(k, on) {
      const { root } = characters[k];
      if (root.visible === on) return;
      for (const object of [root, fans[k].group, cans[k], phones[k]]) object.visible = on;
    },
    eyesAt,
    played,
    settling,
    feltTop,
    feltRadius,
    eye,
    act,
    setHand: (seat, faces) => fans[seat]?.set(faces),
    deal: (seat, faces) => {
      const fan = fans[seat];
      const performer = performers[seat];
      if (!fan || !performer) return;
      fan.set(faces);
      if (!faces.length) return;
      // (hands off the cards; then the cards slide over from the middle)
      performer.rest(false);
      const place = stage.seats[seat];
      fan.group.position.set(0, feltTop + 0.02, 0);
      fan.group.quaternion.copy(faceDown(place.rotation.y));
      touch('slide', fan.group.position, seat, { seconds: 0.3 });
      fan.layDown(performer.laySpot.clone().applyMatrix4(place.matrixWorld), place.rotation.y, 0.02);
    },
    playCards: (seat, count, picks) => {
      if (!performers[seat] || count <= 0) return;
      finishPlay(seat);
      plays += 1;
      inPlay[seat] = plays;
      for (let i = 0; i < count; i += 1) queues[seat].push(picks?.[i] ?? null);
      performers.forEach((other, k) => k !== seat && other.notice(eyesAt[seat], 2 + count));
    },
    lieBy: (seat, count) => {
      plays += 1;
      for (let i = 0; i < count; i += 1) {
        const card = createCard('hidden');
        card.userData.play = plays;
        card.userData.seat = seat;
        dropCard(seat, card);
      }
    },
    aside: (seat, name, options = {}) => {
      const about = options.target ?? null;
      if (waiting.some((one) => one.seat === seat)) return false;
      return performers[seat]?.aside(name, { seconds: options.seconds, intensity: options.intensity, target: about !== null && about !== seat ? (eyesAt[about] ?? null) : null }) ?? false;
    },
    takePhone: (seat) => {
      const performer = performers[seat];
      if (!performer || performer.holdingPhone) return;
      buzz(seat, false);
      performers.forEach((other, k) => k !== seat && other.notice(eyesAt[seat], 4));
      performer.checkPhone(true);
    },
    putPhone: (seat) => performers[seat]?.putPhone(),
    playing: (seat) => inPlay[seat] > 0 || waiting.some((one) => one.seat === seat && one.card),
    reveal: (faces) => {
      inPlay.forEach((_, k) => finishPlay(k));
      const cards = played.filter((card) => card.userData.play === plays && plays > 0) as THREE.Mesh[];
      // (cards that never reached the table are made up where the others lie)
      while (cards.length < faces.length) {
        const card = createCard('hidden');
        card.position.copy(cards[0]?.position ?? new THREE.Vector3(0, feltTop + 0.01, 0));
        card.quaternion.copy(cards[0]?.quaternion ?? faceDown(0));
        card.userData.play = plays;
        stage.tableSet.add(card);
        played.push(card);
        playedThing.push({ object: card, centre: new THREE.Vector3(), half: cardHalf });
        cards.push(card);
      }
      // a row across the middle, face up, upright for the player in the first seat
      const faceUp = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, Math.PI, 0, 'YXZ'));
      const shown = cards.slice(-faces.length);
      shown.forEach((card, i) => {
        setCardFace(card, faces[i]);
        const position = new THREE.Vector3(-(i - (shown.length - 1) / 2) * (CARD_WIDTH + 0.014), feltTop + CARD_THICKNESS / 2 + 0.0012, 0.03);
        settle(card, { position, quaternion: faceUp, lift: 0.07 }, 0.42 + i * 0.08, () => touch('turned', position, -1));
        timers.push({ at: clock + i * 0.08, run: () => touch('turn', position, -1) });
        // (then they stand up on their near edge towards whoever looks at this screen, and lie down again: the same moments on every page)
        timers.push({ at: clock + REVEAL.up + i * 0.08, run: () => card.parent && settle(card, presented(position), 0.35) });
        timers.push({ at: clock + REVEAL.up + REVEAL.held + i * 0.08, run: () => card.parent && settle(card, { position, quaternion: faceUp, lift: 0.01 }, 0.4) });
      });
      // (and the player leans in over the glass to read them; not in the fast-forward, where the cards are down again before the view
      // could get there)
      timers.push({
        at: clock + REVEAL.up,
        run: () => {
          if (speed > 1) return;
          const middle = presented(new THREE.Vector3(0, feltTop, 0.03)).position;
          const small = (stage.renderer.domElement.clientHeight || innerHeight) < 520;
          performers[0]?.leanIn(middle, REVEAL.held + 0.35, small ? 22 : 40, 0.4);
        },
      });
    },
    clearPlayed: () => {
      queues.forEach((queue) => (queue.length = 0));
      inPlay.fill(0);
      for (const card of played) {
        card.parent?.remove(card);
        for (let i = settling.length - 1; i >= 0; i -= 1) if (settling[i].object === card) settling.splice(i, 1);
      }
      played.length = 0;
      playedThing.length = 0;
    },
    after: (seconds, run) => {
      timers.push({ at: clock + seconds, run });
    },
    buzz,
    diceSets,
    setDice: (on) => {
      if (on === diceOn) return;
      diceOn = on;
      performers.forEach((performer, k) => {
        performer.dice = on;
        buzz(k, false);
        phones[k].visible = !on;
        diceSets[k].home();
        diceSets[k].set([]);
        diceSets[k].show(on);
        if (on) fans[k].set([]);
        performer.rest(false);
      });
      bidPlate.object.visible = on;
    },
    throwDice: (seat, values) => {
      if (!performers[seat]) return;
      thrown[seat] = values;
      performers[seat].shakeDice();
    },
    plate: (text) => bidPlate.write(text),
    items,
    order,
    cardsAt,
    pileAt: (seat) => pileAt(seat).setY(feltTop),
    heard: null,
    touched: null,
    useItem: (seat, item, target = (seat + 2) % 4, done, more = {}) => {
      const performer = performers[seat];
      if (!performer || !items.ready) return false;
      if (item === 'fruit' && seat !== 0) performer.puppet.longNeck.prepare();
      const run = (): void => {
        told[seat] = more;
        performers.forEach((other, k) => k !== seat && other.notice(eyesAt[seat], 3));
        if (item === 'fruit') {
          watched[seat] = target;
          // (cards that lie on the table are taken up: nobody could look into them there)
          if (!diceOn && fans[target].cards.length && !performers[target].holdingCards && !performers[target].engaged) act(target, 'raise');
          performer.eatFruit({ cards: (out) => cardsAt(target, out), eyes: eyesAt[target], own: target === 0 });
        } else if (item === 'pot') {
          wokTo[seat] = target;
          const ear = items.reach(seat);
          performer.shoveWok(eyesAt[target], ear ?? items.ear, ear !== null);
        } else if (item === 'shredder') {
          fans[seat].pick(more.card ?? null);
          performer.shredCard();
        } else if (item === 'change') performer.fileChange();
        else if (item === 'urge') performer.chase();
        else if (item === 'chair') {
          // (round the way that play goes from now on)
          const way = (more.way ??= order.way === 1 ? -1 : 1);
          performer.spinChair(way);
        } else if (item === 'jammer') {
          jamSpot[seat].copy(items.spot(seat, 'jammer'));
          performer.jamSignal(jamSpot[seat]);
        } else {
          const last = played.filter((card) => card.userData.play > 0 && card.userData.seat === seat).at(-1) ?? null;
          pressed[seat] = last;
          // (it may still be sliding there)
          const at = last ? (settling.find(({ object }) => object === last)?.to.position ?? last.position).clone() : pileAt(seat);
          performer.pressSeal(at.setY(at.y + (last ? CARD_THICKNESS / 2 : 0)));
        }
        // (not before the gesture has begun: what it interrupts is over with)
        worked[seat] = done ?? null;
      };
      waiting.push({ seat, run, until: clock + 8, phone: item === 'jammer', card: item === 'shredder', play: item === 'stamp' ? undefined : plays });
      performer.hurry();
      return true;
    },
    called: null,
    call: (seat) => {
      const performer = performers[seat];
      if (!performer || calls[seat]) return;
      waiting.push({
        seat,
        until: clock + 8,
        run: () => {
          // (first: a gesture that begins ends whatever was going on)
          performer.takeCall();
          calls[seat] = ringing[seat] = true;
          buzz(seat, true);
          made.called?.('ring', seat);
          performers.forEach((other, k) => k !== seat && other.notice(eyesAt[seat], 3.4));
        },
      });
    },
    left,
    leave: (seat, away) => {
      if (left[seat] === away) return;
      left[seat] = away;
      made.show(seat, !away);
      items.keepPlace(seat, away);
      // (the player's own chair is under their view)
      turning[seat] = away && seat !== 0 ? clock : -1;
      if (seat !== 0) stage.chairs.wear(seat, away ? items.jacket(seat) : null);
      if (!away) stage.chairs.turn(seat, 0);
      else if (seat !== 0) hear('chair', seat);
    },
    clearItems: () => {
      waiting.length = 0;
      inHand.forEach((hand, k) => performers[k].thing && hand.item && hand.item !== cans[k] && hand.drop());
      inLeft.forEach((hand) => hand.item && hand.drop());
      items.clear();
      for (let i = settling.length - 1; i >= 0; i -= 1) if (!settling[i].object.parent) settling.splice(i, 1);
    },
    rounds: () => {
      const moving = new Set(settling.map((item) => item.object));
      const list: ClipRound[] = [];
      cans.forEach((object, k) => !moving.has(object) && !(inHand[k].item === object && inHand[k].blending) && list.push({ name: `can${k}`, object, low: CAN.radius, high: CAN.radius, height: CAN.height }));
      if (diceOn) diceSets.forEach(({ cup }, k) => !moving.has(cup) && !(inHand[k].item === cup && inHand[k].blending) && list.push({ name: `cup${k}`, object: cup, low: CUP.mouth, high: CUP.crown, height: CUP.height }));
      return [...list, ...items.rounds((object) => moving.has(object) || inHand.some((hand) => hand.item === object && hand.blending))];
    },
    giveHeels,
    step,
    quicken: (times) => {
      speed = Math.max(1, times);
    },
    dispose: () => {
      hairMeetsNothing();
      items.clear();
      order.dispose();
      left.forEach((_, k) => {
        items.keepPlace(k, false);
        stage.chairs.wear(k, null);
        stage.chairs.turn(k, 0);
      });
      cans.forEach((can) => can.removeFromParent());
      diceSets.forEach((set) => set.dispose());
      bidPlate.object.removeFromParent();
      letGo(bidPlate.object);
      buzzing.forEach((buzzed) => buzzed?.light.removeFromParent());
      // (the next match has other people: these are given back, or every match would keep four more in the graphics memory)
      puppets.forEach((puppet) => puppet.longNeck.dispose());
      characters.forEach((character) => {
        character.root.parent?.remove(character.root);
        letGo(character.root);
      });
      fans.forEach((fan) => fan.group.parent?.remove(fan.group));
      phones.forEach((phone) => {
        phone.parent?.remove(phone);
        letGo(phone, false);
      });
      cans.forEach((can) => letGo(can, false));
      played.forEach((card) => card.parent?.remove(card));
      held.forEach((hand) => hand.item?.parent?.remove(hand.item));
    },
  };
  return made;
}

/** The small acts by name, for the developer's panel. */
export const ASIDE_LABELS: Record<Aside, string> = {
  look_cards: '看牌', sort_cards: '理牌', hover_card: '手悬牌上', look_seat: '看人', stare: '盯人', avert_gaze: '躲眼神', look_pile: '看牌堆',
  peek_neighbor: '偷瞄邻座', look_phone: '瞥手机', phone_hover: '想摸手机', nod: '点头', shake_head: '摇头', shrug: '摊手', smirk: '冷笑',
  fidget: '坐不住', wipe_brow: '擦汗', gulp: '咽口水', sip_drink: '喝一口', lean_in: '凑近', lean_back: '后仰', tap_table: '敲桌', sigh: '叹气',
  laugh: '嗤笑', slump: '泄气', celebrate: '暗喜',
};

/**
 * A second developer panel: every small act, done at the seat picked in it (about the player; at the player's own
 * seat nothing shows). Closed until the B key.
 */
export function mountAsidePanel(container: HTMLElement, table: Table, open = false): DevPanel {
  return mountDevPanel(container, {
    title: '小动作',
    toggleKey: { code: 'KeyB', cap: 'B' },
    open,
    seats: table.performers.map((_, seat) => ({ label: ['我', '左', '对面', '右'][seat] ?? String(seat) })),
    seat: Math.min(2, table.performers.length - 1),
    actions: ASIDES.map((id) => ({ id, label: ASIDE_LABELS[id] })),
    onAction: (seat, id) => {
      table.aside(seat, id as Aside, { target: seat === 0 ? null : 0 });
    },
    note: '只在两个大动作之间做，出牌和质疑一来就让路。',
  });
}
