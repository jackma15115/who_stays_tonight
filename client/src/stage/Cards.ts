import * as THREE from 'three';
import { cardTexture, type CardName } from './props/tableProps.ts';
import { GRIPS, type GripShape, type Hold, type Puppet, type Side } from './Puppet.ts';

export const CARD_WIDTH = 0.064;
export const CARD_HEIGHT = 0.092;
export const CARD_THICKNESS = 0.0007;
/** distance between neighbouring cards in a stack or fan */
export const CARD_STACK = 0.0011;

/** What a card shows on its face. 'hidden' is a card nobody at this screen may read: it shows its back on both sides. */
export type CardFace = Exclude<CardName, 'back'> | 'hidden';

const edge = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.7 });
/** corner radius of a card (metres): the frame in the card art is drawn to match */
const CARD_CORNER = 0.003;

/**
 * The shape of a card: CARD_WIDTH by CARD_HEIGHT by CARD_THICKNESS with rounded corners.
 * Material groups: 0 the face (+Z), 1 the back (-Z), 2 the edge.
 */
function cardGeometry(): THREE.BufferGeometry {
  const w = CARD_WIDTH / 2;
  const h = CARD_HEIGHT / 2;
  const t = CARD_THICKNESS / 2;
  const steps = 4;
  // the outline, counter-clockwise seen from the face, with its outward direction
  const outline: { x: number; y: number; nx: number; ny: number }[] = [];
  const corners: [number, number][] = [
    [w - CARD_CORNER, h - CARD_CORNER],
    [-(w - CARD_CORNER), h - CARD_CORNER],
    [-(w - CARD_CORNER), -(h - CARD_CORNER)],
    [w - CARD_CORNER, -(h - CARD_CORNER)],
  ];
  corners.forEach(([cx, cy], corner) => {
    for (let i = 0; i <= steps; i += 1) {
      const angle = (corner + i / steps) * (Math.PI / 2);
      outline.push({ x: cx + Math.cos(angle) * CARD_CORNER, y: cy + Math.sin(angle) * CARD_CORNER, nx: Math.cos(angle), ny: Math.sin(angle) });
    }
  });
  const count = outline.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  // face and back: a fan round the middle; the back's picture is mirrored so that it reads the right way round from behind
  for (const side of [1, -1]) {
    const first = positions.length / 3;
    positions.push(0, 0, t * side);
    normals.push(0, 0, side);
    uvs.push(0.5, 0.5);
    for (const point of outline) {
      positions.push(point.x, point.y, t * side);
      normals.push(0, 0, side);
      uvs.push(0.5 + (point.x / CARD_WIDTH) * side, 0.5 + point.y / CARD_HEIGHT);
    }
    for (let i = 0; i < count; i += 1) {
      const a = first + 1 + i;
      const b = first + 1 + ((i + 1) % count);
      if (side > 0) indices.push(first, a, b);
      else indices.push(first, b, a);
    }
  }
  // the edge
  const rim = positions.length / 3;
  for (const point of outline) {
    positions.push(point.x, point.y, t, point.x, point.y, -t);
    normals.push(point.nx, point.ny, 0, point.nx, point.ny, 0);
    uvs.push(0.5, 0.5, 0.5, 0.5);
  }
  for (let i = 0; i < count; i += 1) {
    const a = rim + i * 2;
    const c = rim + ((i + 1) % count) * 2;
    indices.push(a, a + 1, c + 1, a, c + 1, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.addGroup(0, count * 3, 0);
  geometry.addGroup(count * 3, count * 3, 1);
  geometry.addGroup(count * 6, count * 6, 2);
  geometry.computeBoundingSphere();
  return geometry;
}

const geometry = cardGeometry();
const materials = new Map<string, THREE.MeshStandardMaterial>();

function cardMaterial(face: CardFace | 'back'): THREE.MeshStandardMaterial {
  const name: CardName = face === 'hidden' ? 'back' : face;
  let material = materials.get(name);
  if (!material) {
    material = new THREE.MeshStandardMaterial({ map: cardTexture(name), roughness: 0.42, metalness: 0 });
    materials.set(name, material);
  }
  return material;
}

/**
 * A playing card: face on +Z, back on -Z. The faces carry the card's name in the top-left and bottom-right corners;
 * a fan overlaps its cards from left to right, so every card's top-left corner stays in the holder's sight.
 */
export function createCard(face: CardFace): THREE.Mesh {
  const card = new THREE.Mesh(geometry, [cardMaterial(face), cardMaterial('back'), edge]);
  card.castShadow = true;
  card.receiveShadow = true;
  card.userData.face = face;
  return card;
}

/** Give a card another face: a card that was hidden is turned over and shown. */
export function setCardFace(card: THREE.Mesh, face: CardFace): void {
  card.material = [cardMaterial(face), cardMaterial('back'), edge];
  card.userData.face = face;
}

/** How a fan sits in the hand. */
export const FAN = {
  /** turn of the fan against the fingers, towards the thumb, so the cards stand up while the fingers run diagonally behind them (radians) */
  turn: 0.3,
  /**
   * the spot of the fan under the thumb pad: across and up from the middle of the bottom edge (metres).
   * Only the end of the thumb lies on the cards; the rest of it runs along under the bottom edge of the outermost card.
   */
  anchor: [0.012, 0.04],
  /** angle between neighbouring cards (radians) */
  spread: 0.21,
  /** how far the top card is pushed up before it is taken (metres): its top corner stands clear of the rest and its foot clear of the holding thumb */
  offer: 0.052,
  /** how far a chosen card stands out of the fan, and the card under the pointer (metres) */
  chosen: 0.02,
  pointed: 0.006,
  /** where the taking thumb lands on the offered card: across and up from its middle (metres) */
  pinch: [0.014, CARD_HEIGHT * 0.5 - 0.014] as [number, number],
  /** the taking fingers come down over the top edge of the card, turned this far off its long axis (radians) */
  approach: 0.58,
};

const Z = new THREE.Vector3(0, 0, 1);
const _position = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _offset = new THREE.Vector3();

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

interface Move {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  time: number;
  duration: number;
  arc: number;
}

/** The cards a character holds: fanned in one hand and facing the holder, or laid face down on the table. */
export class CardFan {
  readonly group = new THREE.Group();
  readonly cards: THREE.Mesh[] = [];

  private spread = FAN.spread;
  private offered = 0;
  private offering = false;
  private laid: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null = null;
  private move: Move | null = null;
  /** the card the fan offers and gives next (null: the top one) */
  private picked: THREE.Mesh | null = null;
  /** cards the holder has chosen, and the one the pointer is over: they stand a little out of the fan */
  private readonly chosen = new Set<THREE.Mesh>();
  private pointed: THREE.Mesh | null = null;
  private readonly lift = new Map<THREE.Mesh, number>();
  /** How the hand holds the fan: the outline follows the cards as they spread and slide. */
  readonly hold: Hold = { shape: GRIPS.fan, thickness: 0, anchor: [0, 0], turn: 0, outline: [] };

  constructor(
    private readonly puppet: Puppet,
    private readonly side: Side,
  ) {
    this.refreshHold();
  }

  private refreshHold(): void {
    const sign = this.side === 'l' ? 1 : -1;
    const { hold, cards } = this;
    hold.thickness = Math.max(0, cards.length - 1) * CARD_STACK + CARD_THICKNESS + 0.0006;
    hold.anchor[0] = FAN.anchor[0] * sign;
    hold.anchor[1] = FAN.anchor[1];
    hold.turn = FAN.turn * sign;
    hold.outline.length = cards.length;
    cards.forEach((card, i) => {
      const rect = (hold.outline[i] ??= { x: 0, y: 0, turn: 0, hw: CARD_WIDTH / 2, hh: CARD_HEIGHT / 2 });
      rect.x = card.position.x;
      rect.y = card.position.y;
      rect.turn = card.rotation.z;
    });
  }

  /** The card that is offered and taken next. */
  private get top(): THREE.Mesh | undefined {
    return this.picked && this.cards.includes(this.picked) ? this.picked : this.cards[this.cards.length - 1];
  }

  /** Offer and give this card next, not the top one (null: the top one again). */
  pick(card: THREE.Mesh | null): void {
    this.picked = card;
    this.layout();
  }

  /** The cards the holder has chosen (they stand a little out of the fan), by their place in the fan. */
  choose(indices: Iterable<number>): void {
    this.chosen.clear();
    for (const index of indices) if (this.cards[index]) this.chosen.add(this.cards[index]);
  }

  get chosenCards(): THREE.Mesh[] {
    return this.cards.filter((card) => this.chosen.has(card));
  }

  /** The card the pointer is over (it stirs), or -1 for none. */
  point(index: number): void {
    this.pointed = this.cards[index] ?? null;
  }

  set(faces: CardFace[]): void {
    for (const card of this.cards) this.group.remove(card);
    this.cards.length = 0;
    this.chosen.clear();
    this.lift.clear();
    this.picked = null;
    this.pointed = null;
    for (const face of faces) {
      const card = createCard(face);
      this.cards.push(card);
      this.group.add(card);
    }
    this.layout();
  }

  get inHand(): boolean {
    return !this.laid;
  }

  /** The pile as it lies on the table, in the fan's own space. */
  footprint(centre: THREE.Vector3, half: THREE.Vector3): void {
    const depth = this.cards.length * CARD_STACK + CARD_THICKNESS;
    centre.set(0, CARD_HEIGHT / 2, depth / 2);
    half.set(CARD_WIDTH / 2 + 0.008, CARD_HEIGHT / 2 + 0.004, depth / 2);
  }

  /** In the air between the hand and the table. */
  get moving(): boolean {
    return this.move !== null;
  }

  /** Push the top card up out of the fan, ready for the other hand; `false` lets it slide back. */
  offer(on = true): void {
    this.offering = on;
  }

  /**
   * Where the other hand's thumb lands on the offered card once it is fully out:
   * a point on its face, and the card's orientation. World space.
   */
  grab(position: THREE.Vector3, quaternion: THREE.Quaternion): boolean {
    const card = this.top;
    if (!card || this.laid) return false;
    this.group.updateWorldMatrix(true, true);
    position.set(FAN.pinch[0], FAN.pinch[1] + (FAN.offer - this.offered), CARD_THICKNESS).applyMatrix4(card.matrixWorld);
    card.getWorldQuaternion(quaternion);
    return true;
  }

  /** Take the top card out of the fan; the caller owns it from here. It keeps its place in the world. */
  take(): THREE.Mesh | undefined {
    const card = this.top;
    if (card) this.cards.splice(this.cards.indexOf(card), 1);
    this.offering = false;
    this.offered = 0;
    this.picked = null;
    if (card) {
      this.chosen.delete(card);
      this.lift.delete(card);
      if (this.pointed === card) this.pointed = null;
      this.group.updateWorldMatrix(true, true);
      card.matrixWorld.decompose(card.position, card.quaternion, card.scale);
      this.group.remove(card);
      this.layout();
    }
    return card;
  }

  /** Put the hand face down on the table, with `arc` metres of toss. `position` is on the table top, world space. */
  layDown(position: THREE.Vector3, yaw: number, arc = 0.035): void {
    this.startMove(arc > 0.01 ? 0.32 : 0.24, arc);
    this.laid = {
      position: position.clone().setY(position.y + this.cards.length * CARD_STACK + 0.0006),
      quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, yaw, 0, 'YXZ')),
    };
    this.offering = false;
  }

  /** Back into the hand. */
  pickUp(): void {
    if (!this.laid) return;
    this.startMove(0.26, 0.012);
    this.laid = null;
  }

  private startMove(duration: number, arc: number): void {
    this.move = { position: this.group.position.clone(), quaternion: this.group.quaternion.clone(), time: 0, duration, arc };
  }

  private layout(): void {
    const count = this.cards.length;
    const pivot = CARD_HEIGHT * 0.85;
    const top = this.top;
    this.cards.forEach((card, i) => {
      const angle = (i - (count - 1) / 2) * -this.spread;
      const reach = pivot + (card === top ? this.offered : 0) + (this.lift.get(card) ?? 0);
      card.rotation.set(0, 0, angle);
      card.position.set(-Math.sin(angle) * reach, Math.cos(angle) * reach - pivot + CARD_HEIGHT * 0.5, i * CARD_STACK);
    });
    this.refreshHold();
  }

  /** Follow the holding hand, or settle on the table. Call after the puppet has been posed. */
  update(dt: number): void {
    const k = 1 - Math.exp(-12 * dt);
    const spread = this.laid ? 0.035 : FAN.spread;
    const offered = this.offering ? FAN.offer : 0;
    // (chosen cards stand out of the fan, the one under the pointer stirs; none of it while the cards lie on the table)
    let lifting = false;
    if (this.chosen.size || this.pointed || this.lift.size) {
      for (const card of this.cards) {
        const want = this.laid ? 0 : this.chosen.has(card) ? FAN.chosen : card === this.pointed ? FAN.pointed : 0;
        const now = this.lift.get(card) ?? 0;
        if (Math.abs(want - now) < 1e-5) continue;
        const next = now + (want - now) * (1 - Math.exp(-18 * dt));
        if (Math.abs(next) < 1e-5 && want === 0) this.lift.delete(card);
        else this.lift.set(card, next);
        lifting = true;
      }
    }
    if (lifting || Math.abs(spread - this.spread) > 1e-4 || Math.abs(offered - this.offered) > 1e-5) {
      this.spread += (spread - this.spread) * k;
      this.offered += (offered - this.offered) * k;
      this.layout();
    }

    if (this.laid) {
      _position.copy(this.laid.position);
      _quaternion.copy(this.laid.quaternion);
      this.puppet.hold[this.side] = null;
    } else {
      const grip = this.puppet.grip[this.side];
      const sign = this.side === 'l' ? 1 : -1;
      this.hold.anchor[0] = FAN.anchor[0] * sign;
      this.hold.anchor[1] = FAN.anchor[1];
      this.hold.turn = FAN.turn * sign;
      _quaternion.copy(grip.quaternion).multiply(_turn.setFromAxisAngle(Z, FAN.turn * sign));
      _offset.set(FAN.anchor[0] * sign, FAN.anchor[1], -(CARD_THICKNESS / 2 + 0.0003)).applyQuaternion(_quaternion);
      _position.copy(grip.position).sub(_offset);
      this.puppet.hold[this.side] = this.cards.length ? this.hold : null;
    }

    if (this.move) {
      this.move.time += dt / this.move.duration;
      const t = ease(Math.min(1, this.move.time));
      this.group.position.lerpVectors(this.move.position, _position, t);
      this.group.position.y += Math.sin(t * Math.PI) * this.move.arc;
      this.group.quaternion.slerpQuaternions(this.move.quaternion, _quaternion, t);
      if (this.move.time >= 1) this.move = null;
    } else {
      this.group.position.copy(_position);
      this.group.quaternion.copy(_quaternion);
    }
  }
}

export interface HeldPlacement {
  shape: GripShape;
  /** thickness the thumb closes on (metres) */
  thickness: number;
  /** the spot of the item under the thumb pad, in the item's own space */
  anchor: [number, number];
  /** turn of the item in the hand, about the grip normal (radians) */
  turn: number;
  /** half the item's width and height */
  half: [number, number];
}

/** One flat prop held in a hand (a card, a phone): follows the grip and eases in from wherever it was picked up. */
export class Held {
  item: THREE.Object3D | null = null;

  private placement: HeldPlacement | null = null;
  private readonly hold: Hold = { shape: GRIPS.pinch, thickness: 0, anchor: [0, 0], turn: 0, outline: [{ x: 0, y: 0, turn: 0, hw: 0, hh: 0 }] };
  private readonly fromPosition = new THREE.Vector3();
  private readonly fromQuaternion = new THREE.Quaternion();
  private blend = 1;
  private blendRate = 0;

  constructor(
    private readonly puppet: Puppet,
    private readonly side: Side,
  ) {}

  private shape(placement: HeldPlacement, thickness: number): Hold {
    const { hold } = this;
    hold.shape = placement.shape;
    hold.thickness = thickness;
    hold.anchor[0] = placement.anchor[0];
    hold.anchor[1] = placement.anchor[1];
    hold.turn = placement.turn;
    hold.outline[0].hw = placement.half[0];
    hold.outline[0].hh = placement.half[1];
    return hold;
  }

  /** Shape the empty hand for an item it is about to take, the thumb standing `opening` metres off the fingers; `null` relaxes it. */
  ready(placement: HeldPlacement | null, opening = 0.02): void {
    if (!this.item) this.puppet.hold[this.side] = placement ? this.shape(placement, opening) : null;
  }

  give(item: THREE.Object3D, placement: HeldPlacement, blendTime = 0.14): void {
    this.item = item;
    this.placement = placement;
    this.fromPosition.copy(item.position);
    this.fromQuaternion.copy(item.quaternion);
    this.blend = blendTime > 0 ? 0 : 1;
    this.blendRate = blendTime > 0 ? 1 / blendTime : 0;
    this.puppet.hold[this.side] = this.shape(placement, placement.thickness);
  }

  drop(): THREE.Object3D | null {
    const item = this.item;
    this.item = null;
    this.placement = null;
    this.puppet.hold[this.side] = null;
    return item;
  }

  /** Still easing into the hand. */
  get blending(): boolean {
    return this.item !== null && this.blend < 1;
  }

  update(dt: number): void {
    const { item, placement } = this;
    if (!item || !placement) return;
    const grip = this.puppet.grip[this.side];
    const { anchor, turn, thickness } = this.shape(placement, placement.thickness);
    _quaternion.copy(grip.quaternion).multiply(_turn.setFromAxisAngle(Z, turn));
    _offset.set(anchor[0], anchor[1], -thickness / 2).applyQuaternion(_quaternion);
    _position.copy(grip.position).sub(_offset);
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt * this.blendRate);
      const t = ease(this.blend);
      item.position.lerpVectors(this.fromPosition, _position, t);
      item.quaternion.slerpQuaternions(this.fromQuaternion, _quaternion, t);
    } else {
      item.position.copy(_position);
      item.quaternion.copy(_quaternion);
    }
  }
}
