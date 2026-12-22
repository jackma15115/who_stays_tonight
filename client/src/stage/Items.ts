import * as THREE from 'three';
import { loadGltf } from './assets.ts';
import { KEPT } from './canvas.ts';
import { SIT, fontReady, lettering } from './font.ts';
import { CARD_HEIGHT, CARD_THICKNESS } from './Cards.ts';
import type { ClipRound } from './clip.ts';
import type { Standing } from './hairPush.ts';
import { JAMMER, ROLL, SHREDDER, Strips, makeDrawer, makeLamp, makeSign, trimCard } from './gadgets.ts';
import { ChangeSheet, SHEET, SLIP, dropPaper, dryInk, makeSlip, type Change } from './papers.ts';
import type { RoundHold } from './Puppet.ts';

/**
 * The item mode's things as they lie on the table and in the hands: an odd fruit, an iron wok, the company's seal, a jammer, a
 * small shredder, a change request with the pen that fills it in, a desk bell with a spike, and the roll of paper that keeps the
 * place of whoever is not there.
 * The model is built by pipeline/props/build_items.py. The acts are in Performer.ts, the wiring in Table.ts.
 */
export const TABLE_ITEMS = ['fruit', 'pot', 'stamp', 'jammer', 'shredder', 'pen', 'urge'] as const;
export type TableItem = (typeof TABLE_ITEMS)[number];
/** What a seat can be told to use (the pen comes with the change request). */
export type ItemAct = Exclude<TableItem, 'pen'> | 'change' | 'chair';
/** What is put before the seat that used it and stays there. */
type Own = Exclude<TableItem, 'pot'>;
/** What is heard of them. */
export type ItemSound = 'fetch' | 'bite' | 'crack' | 'stretch' | 'snap' | 'put' | 'clank' | 'slide' | 'rock' | 'stamp' | 'switch' | 'static' | 'shred' | 'chair' | 'paper' | 'slap' | 'strike' | 'print' | 'pierce' | 'bell' | 'spin' | 'arrow';

/** Their measures (metres), from the model: `grip` is how high the hand's middle is on it. */
export const FRUIT = {
  grip: 0.008,
  /** where the bite is: up its side, and out from its middle */
  bite: 0.0525,
  out: 0.031,
  /** lying: its belly on the table, the end of its neck too */
  belly: 0.0315,
  droop: 0.3,
};
export const SEAL = { grip: 0.069, height: 0.0944, foot: 0.0231, neck: 0.012, face: 0.0215 };
/** The bell and the spike on one plate: how far each is from its middle, how thick the plate is, how high the bell's button and the spike are. */
/** (`yaw`: how the plate lies before its seat: the spike is further on and nearer the cards) */
export const URGE = { yaw: -0.96, half: 0.035, radius: 0.036, plate: 0.007, bell: 0.0348, button: 0.072, spike: 0.158, grip: 0.05 };
/** how much higher each further change request lies (more than the ink on it, or the old stamp comes through) */
const SHEET_ON_SHEET = 0.0009;
/** A marker with a stamp at its other end: the hand is in its middle, so either end is as far from it. */
export const PEN = { radius: 0.0107, grip: 0.068, wide: 0.066, deep: 0.035, block: 0.0304 };
export const WOK = {
  /** the rim, and the ball its round bottom is cut from */
  rim: 0.1327,
  high: 0.07,
  ball: 0.161,
  /** the ears are rods: the middle of one is this far out and this high */
  ear: 0.172,
  earHigh: 0.073,
};
/** How a hand goes round each of them (the wok by an ear). */
export const ITEM_HOLDS: Record<TableItem, RoundHold> = {
  fruit: { radius: 0.0335, slope: 0, clear: 0 },
  pot: { radius: 0.0054, slope: 0, clear: 0 },
  stamp: { radius: 0.0143, slope: 0, clear: 0 },
  // (these two are bars with round ends: the hand goes round one end)
  jammer: { radius: JAMMER.radius, slope: 0, clear: 0, bar: 2 * JAMMER.half },
  shredder: { radius: SHREDDER.radius, slope: 0, clear: 0, bar: 2 * SHREDDER.half },
  pen: { radius: PEN.radius, slope: 0, clear: 0 },
  urge: { radius: URGE.bell, slope: 0, clear: 0 },
};
/** Where they lie, from the seat they belong to (seat space): what a seat used, and the wok before whoever has to carry it. */
export const ITEM_SPOTS = {
  own: new THREE.Vector3(-0.15, 0, 0.6),
  /** (the fruit is long: it lies a little further on, clear of the fingers) */
  fruit: new THREE.Vector3(-0.157, 0, 0.632),
  wok: new THREE.Vector3(0.01, 0, 0.702),
  /** (the middle of its slot) */
  shredder: new THREE.Vector3(-0.135, 0, 0.6),
  /** the jammer is put down by the left hand, where there is room for it */
  jammer: [new THREE.Vector3(0.1, 0, 0.58), new THREE.Vector3(0.11, 0, 0.55), new THREE.Vector3(0.2, 0, 0.66), new THREE.Vector3(0.05, 0, 0.64)],
  /** the bell (its spike stands beyond it) */
  urge: new THREE.Vector3(-0.158, 0, 0.585),
  /** where a change request is filled in, before it goes to the middle of the table */
  sheet: new THREE.Vector3(-0.06, 0, 0.6),
  /** the roll, at the place of whoever is not there; the player's own is out of the middle of their view */
  roll: new THREE.Vector3(0.0, 0, 0.46),
  rollOwn: new THREE.Vector3(-0.2, 0, 0.72),
  /** the change request, from the table's middle (world) */
  middle: new THREE.Vector3(0, 0, -0.07),
};

interface Models {
  fruit: THREE.Object3D;
  fruit_piece: THREE.Object3D;
  wok: THREE.Object3D;
  seal: THREE.Object3D;
  mark: THREE.Mesh;
  jammer: THREE.Object3D;
  shredder: THREE.Object3D;
  roll: THREE.Object3D;
  urge: THREE.Object3D;
  pen: THREE.Object3D;
  jacket: THREE.Object3D;
  sign: THREE.Mesh;
  drawer: THREE.Mesh;
}
let loading: Promise<Models> | null = null;

/** The mark the seal leaves: a ring, its words, a star; the ink took unevenly. */
function markTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d', KEPT)!;
  const ink = '#e3221a';
  c.translate(size / 2, size / 2);
  c.strokeStyle = c.fillStyle = ink;
  c.lineWidth = 9;
  c.beginPath();
  c.arc(0, 0, 118, 0, Math.PI * 2);
  c.stroke();
  // the words run over the top from left to right
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = lettering(32, 'bold');
  const words = '不加班科技有限公司';
  [...words].forEach((word, i) => {
    c.save();
    c.rotate((i - (words.length - 1) / 2) * 0.475);
    c.translate(0, -92);
    c.scale(0.86, 1.12);
    c.fillText(word, 0, 32 * SIT.middle);
    c.restore();
  });
  c.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const far = i % 2 ? 14 : 36;
    c.lineTo(Math.cos(angle) * far, Math.sin(angle) * far - 6);
  }
  c.fill();
  c.font = lettering(29, 'bold');
  c.fillText('免责专用章', 0, 62 + 29 * SIT.middle);
  dryInk(c, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Fetch the things (once). */
export function loadItems(): Promise<Models> {
  // (the mark is written on a canvas: not before the letters are there)
  loading ??= Promise.all([loadGltf('/models/items/items.glb'), fontReady()]).then(([{ scene }]) => {
    const pick = (name: string): THREE.Object3D => {
      const found = scene.getObjectByName(name);
      if (!found) throw new Error(`items.glb has no ${name}`);
      found.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = true;
        (mesh.material as THREE.MeshStandardMaterial).envMapIntensity = 0.8;
        if (name === 'wok') {
          // (what a warm lamp lights all over looks like bronze. Black iron gives back next to nothing, and that cold: a dull spot
          // where the lamp hangs over it, and a thin line of light along the edge)
          const iron = (mesh.material as THREE.MeshStandardMaterial).clone();
          iron.metalnessMap = null;
          iron.metalness = 1;
          iron.color.setRGB(0.42, 0.53, 0.72);
          iron.roughness = 0.76;
          mesh.material = iron;
        }
      });
      return found;
    };
    const mark = new THREE.Mesh(
      new THREE.PlaneGeometry(SEAL.face * 2, SEAL.face * 2),
      // (ink on paper: it takes the lamp as the card does)
      new THREE.MeshStandardMaterial({ map: markTexture(), transparent: true, emissive: 0x2a0503, roughness: 0.75, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    mark.receiveShadow = true;
    return {
      fruit: pick('fruit'),
      fruit_piece: pick('fruit_piece'),
      wok: pick('wok'),
      seal: pick('seal'),
      mark,
      jammer: pick('jammer'),
      shredder: pick('shredder'),
      roll: pick('roll'),
      urge: pick('urge'),
      pen: pick('pen'),
      jacket: pick('jacket'),
      sign: makeSign(),
      drawer: makeDrawer(),
    };
  });
  return loading;
}

/** how a card stands in the slot: on its foot, its face to whoever feeds it (the shredder's own space) */
const INTO = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI, 0));
const ease = (t: number): number => t * t * (3 - 2 * t);
const UP = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

/** The wok on its way over the glass: a bent path, a turn, and the rocking when it comes to rest. */
interface Slide {
  from: THREE.Vector3;
  bend: THREE.Vector3;
  to: THREE.Vector3;
  yaw: [number, number];
  time: number;
  seconds: number;
  /** how the hand left it: not quite flat */
  left: { y: number; quaternion: THREE.Quaternion };
}

export interface ItemWorld {
  /** what everything is put into (its own space is the world's) */
  parent: THREE.Object3D;
  /** the height things lie at */
  top: number;
  seats: THREE.Object3D[];
  /** Things on the table that the wok has to go round: how far out they reach, and whether they stand. */
  standing(): { at: THREE.Vector3; radius: number; tall: boolean }[];
  sound(what: ItemSound, seat: number): void;
  /** Have the graphics of these things made; resolves when they can be drawn at once. */
  warm(things: THREE.Object3D): Promise<void>;
  settle(object: THREE.Object3D, to: { position: THREE.Vector3; quaternion: THREE.Quaternion; lift?: number }, seconds: number): void;
}

export class TableItems {
  private models: Models | null = null;
  private asked = false;
  /** what each seat used and put down (or still has in its hand) */
  private readonly own: ({ kind: Own; object: THREE.Group; strips?: Strips; lamp?: ReturnType<typeof makeLamp>; slip?: THREE.Object3D; flip?: number } | null)[] = [null, null, null, null];
  /** the change requests of this round, the newest last, and the one a seat is filling in */
  private readonly sheets: ChangeSheet[] = [];
  private readonly filing: (ChangeSheet | null)[] = [null, null, null, null];
  /** the roll at each place that is empty for a round */
  private readonly rolls: (THREE.Group | null)[] = [null, null, null, null];
  /** a card on its way through a shredder */
  private feeding: { seat: number; card: THREE.Mesh | null; from: THREE.Vector3; time: number; seconds: number }[] = [];
  private wok: THREE.Group | null = null;
  private sample: Strips | null = null;
  /** an ear of the wok as a hand has it: its middle, y along the rod towards the thumb, z the way the palm faces */
  readonly ear = new THREE.Object3D();
  private slide: Slide | null = null;
  /** the seat the wok lies before, or is on its way to */
  carrier: number | null = null;

  constructor(private readonly world: ItemWorld) {
    this.ear.name = 'wok:ear';
  }

  /** Fetch the models, once: only a match with items needs them. */
  load(): void {
    if (this.asked) return;
    this.asked = true;
    const { world } = this;
    void loadItems()
      .then(async (models) => {
        const one = new THREE.Group();
        // (one of each kind of surface; the strips are made each time, of the same)
        const strips = new Strips();
        // (the papers too: the form with its line and its stamp, a red slip)
        const sheet = new ChangeSheet({ was: '合同', now: '账单', en: false });
        sheet.print();
        one.add(models.fruit.clone(), models.mark.clone(), models.wok.clone(), models.roll.clone(), models.urge.clone(), models.sign.clone(), models.drawer.clone(), strips.mesh, makeLamp(), sheet.object);
        await world.warm(one);
        strips.dispose();
        sheet.dispose();
        this.models = models;
      })
      .catch((error: unknown) => console.warn('[stage] the items are missing', error));
  }

  get ready(): boolean {
    return this.models !== null;
  }

  /** The thing comes into the hand of a seat, out of sight beside its chair, turned as the hand has it. */
  bring(seat: number, kind: TableItem, position: THREE.Vector3, quaternion: THREE.Quaternion, turn: number): THREE.Object3D | null {
    const { models, world } = this;
    if (!models) return null;
    if (kind === 'pot') {
      if (!this.wok) {
        this.wok = new THREE.Group();
        this.wok.add(models.wok.clone());
      }
      const { wok, ear } = this;
      this.slide = null;
      this.side = 1;
      this.carrier = seat;
      world.parent.add(ear);
      ear.position.copy(position);
      ear.quaternion.copy(quaternion);
      // (its middle lies ahead of the fingers, its hollow away from the palm)
      ear.add(wok);
      wok.position.set(-WOK.ear, 0, WOK.earHigh);
      wok.quaternion.setFromAxisAngle(_v.set(1, 0, 0), -Math.PI / 2);
      return ear;
    }
    this.remove(seat);
    const object = new THREE.Group();
    const mine: NonNullable<TableItems['own'][number]> = { kind, object };
    if (kind === 'fruit') object.add(models.fruit.clone(), models.fruit_piece.clone());
    else if (kind === 'stamp') object.add(models.seal.clone());
    else if (kind === 'pen') object.add(new THREE.Group().add(models.pen.clone()));
    else if (kind === 'urge') {
      // (the hand is on the bell; the spike is on the side of their cards)
      const whole = new THREE.Group().add(models.urge.clone());
      whole.position.x = URGE.half;
      object.add(whole);
    }
    else {
      // (its own middle is where the hand goes round it)
      const whole = new THREE.Group();
      whole.position.x = kind === 'jammer' ? -JAMMER.half : SHREDDER.half;
      if (kind === 'jammer') whole.add(models.jammer.clone(), (mine.lamp = makeLamp()));
      else {
        mine.strips = new Strips(seat + 1);
        mine.strips.mesh.visible = false;
        whole.add(models.shredder.clone(), models.drawer.clone(), mine.strips.mesh);
      }
      object.add(whole);
    }
    object.position.copy(position);
    object.quaternion.copy(quaternion).multiply(_q.setFromAxisAngle(UP, turn));
    world.parent.add(object);
    this.own[seat] = mine;
    return object;
  }

  /** The fruit has been bitten. */
  bite(seat: number): void {
    const mine = this.own[seat];
    if (mine?.kind === 'fruit') mine.object.children[1].visible = false;
  }

  /** The thing a seat has in its hand is put down: the fruit lies on its side, the seal stands (`here`: where the hand has it). */
  put(seat: number, seconds = 0.3, here = false, spot?: THREE.Vector3): void {
    const mine = this.own[seat];
    if (!mine) return;
    const { world } = this;
    const place = world.seats[seat];
    const position = spot?.clone() ?? this.spot(seat, mine.kind);
    let quaternion: THREE.Quaternion;
    if (mine.kind === 'fruit') {
      // its neck away from the cards; the bite up, and a little towards whoever watches
      const along = _v.set(0.2, 0, 0.98).normalize().applyQuaternion(place.getWorldQuaternion(new THREE.Quaternion())).clone();
      const side = new THREE.Vector3().crossVectors(UP, along).normalize();
      const y = along.clone().multiplyScalar(Math.cos(FRUIT.droop)).addScaledVector(UP, -Math.sin(FRUIT.droop));
      const watch = Math.sign(side.dot(world.seats[0].getWorldPosition(new THREE.Vector3()).sub(place.getWorldPosition(new THREE.Vector3())))) || 1;
      const up = UP.clone().multiplyScalar(0.86).addScaledVector(side, 0.5 * watch);
      const z = up.addScaledVector(y, -up.dot(y)).normalize().negate();
      quaternion = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
      position.applyMatrix4(place.matrixWorld).setY(world.top + FRUIT.belly + 0.031 * Math.sin(FRUIT.droop)).addScaledVector(along, -0.031);
    } else if (mine.kind !== 'stamp' && !(here && mine.kind === 'jammer')) {
      position.applyMatrix4(place.matrixWorld).setY(world.top + 0.0003);
      quaternion = place.getWorldQuaternion(new THREE.Quaternion());
      if (mine.kind === 'urge') quaternion.multiply(_q.setFromAxisAngle(UP, URGE.yaw));
    } else {
      if (here) {
        position.copy(mine.object.position);
        // (an arm that was a little short of the place: pushed on to it, off the cards)
        if (spot) {
          const at = place.worldToLocal(_v.copy(position));
          position.copy(at.setZ(Math.max(at.z, spot.z - 0.012))).applyMatrix4(place.matrixWorld);
        }
      } else position.applyMatrix4(place.matrixWorld);
      position.setY(world.top + 0.0003);
      quaternion = new THREE.Quaternion().setFromAxisAngle(UP, 2 * Math.atan2(mine.object.quaternion.y, mine.object.quaternion.w));
    }
    world.settle(mine.object, { position, quaternion }, seconds);
  }

  /** A seat has a change request in its hand: the form with the round's card as it was. */
  file(seat: number, change: Change, position: THREE.Vector3, quaternion: THREE.Quaternion): THREE.Object3D {
    this.filing[seat]?.dispose();
    const sheet = (this.filing[seat] = new ChangeSheet(change));
    sheet.object.position.copy(position);
    sheet.object.quaternion.copy(quaternion);
    this.world.parent.add(sheet.object);
    return sheet.object;
  }

  /** The sheet lies before the seat that filed it (what is under it lifts it a little), its lines to be read from there. */
  slap(seat: number): void {
    const { world } = this;
    const sheet = this.filing[seat]?.object;
    if (!sheet) return;
    const position = ITEM_SPOTS.sheet.clone().applyMatrix4(world.seats[seat].matrixWorld);
    const under = world.standing().filter(({ at, tall }) => !tall && at.y > world.top && Math.abs(at.x - position.x) < 0.1 && Math.abs(at.z - position.z) < 0.1);
    position.setY(under.reduce((top, { at }) => (at.y < world.top + 0.03 ? Math.max(top, at.y + 0.0012) : top), world.top + 0.0006));
    world.settle(sheet, { position, quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, world.seats[seat].rotation.y, 0, 'YXZ')) }, 0.07);
  }

  /** A paper that a hand had to let go of on its way: the form lies there done, the slip is on the spike. */
  dropped(seat: number, paper: THREE.Object3D): void {
    if (this.filing[seat]?.object === paper) this.publish(seat, 0.3);
    else this.spike(seat, paper);
  }

  /** A spike stands before that seat and nothing is on it yet. */
  wants(seat: number): boolean {
    const mine = this.own[seat];
    return mine?.kind === 'urge' && !mine.slip;
  }

  private striking = -1;
  /** The pen's tip is on the old name: the line follows it. */
  strike(seat: number): void {
    this.striking = seat;
  }

  /** The pen is turned over in the hand, its stamp down (`over` false: at once as it was). */
  flip(seat: number): void {
    const mine = this.own[seat];
    if (mine?.kind === 'pen') mine.flip = 0;
  }

  /** The stamp comes down: the new card is on the sheet. */
  print(seat: number): void {
    this.striking = -1;
    this.filing[seat]?.print();
  }

  /** The sheet goes to the middle of the table, to be read by the player: off the side a wok lies on. */
  publish(seat: number, seconds = 0.5): void {
    const { world } = this;
    const sheet = this.filing[seat];
    if (!sheet) return;
    this.filing[seat] = null;
    this.striking = -1;
    sheet.print();
    this.sheets.push(sheet);
    const n = this.sheets.length;
    const turn = [-0.05, 0.09, -0.12, 0.04][(n - 1) % 4];
    const position = this.middle().setY(world.top + SHEET_ON_SHEET * n);
    const reader = world.seats[0].getWorldQuaternion(new THREE.Quaternion());
    const yaw = 2 * Math.atan2(reader.y, reader.w);
    world.settle(sheet.object, { position, quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, yaw + turn, 0, 'YXZ')), lift: 0.004 }, seconds);
  }

  /** Where the sheet lies (world): nearer to the player, so that cards that are turned over do not cover it; or on the far side of the wok. */
  private middle(): THREE.Vector3 {
    const at = ITEM_SPOTS.middle.clone();
    if (this.carrier === 0) at.z = -at.z + 0.02;
    else if (this.carrier === 1 || this.carrier === 3) at.x = -Math.sign(this.world.seats[this.carrier].position.x) * 0.055;
    return at;
  }

  /** The slip is on the spike of a seat: it slides down it and turns to be read by the player. */
  spike(seat: number, slip: THREE.Object3D): void {
    const { world } = this;
    const mine = this.own[seat];
    if (mine?.kind !== 'urge') {
      dropPaper(slip);
      return;
    }
    mine.slip = slip;
    const at = mine.object.children[0].localToWorld(new THREE.Vector3(URGE.half, 0.034, 0));
    const reader = world.seats[0].getWorldPosition(new THREE.Vector3()).sub(at);
    // (leaning towards whoever reads it, and never quite straight)
    const yaw = Math.atan2(-reader.x, -reader.z) + [0.05, -0.3, 0.16, 0.34][seat];
    const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 - 0.2, yaw, 0, 'YXZ'));
    // (its hole is over its middle: that is what stays on the spike)
    const position = at.sub(new THREE.Vector3(0, SLIP.hole, 0).applyQuaternion(quaternion));
    world.settle(slip, { position, quaternion }, 0.24);
  }

  /** Where a thing goes that a seat puts down: the middle of what the hand is round (seat space, on the glass). */
  spot(seat: number, kind: Own): THREE.Vector3 {
    if (kind === 'fruit') return ITEM_SPOTS.fruit.clone();
    if (kind === 'stamp') return ITEM_SPOTS.own.clone();
    if (kind === 'shredder') return ITEM_SPOTS.shredder.clone().setX(ITEM_SPOTS.shredder.x - SHREDDER.half);
    if (kind === 'urge' || kind === 'pen') return ITEM_SPOTS.urge.clone();
    // the jammer: the first place that is free, or the freest
    const { world } = this;
    const things = world.standing().map(({ at, radius, tall }) => ({ at, radius: tall ? radius + 0.012 : radius * 0.75 }));
    this.own.forEach((mine, other) => mine && other !== seat && things.push({ at: mine.object.getWorldPosition(new THREE.Vector3()), radius: mine.kind === 'shredder' ? 0.06 : mine.kind === 'urge' ? 0.075 : 0.04 }));
    if (this.wok) things.push({ at: this.wok.getWorldPosition(new THREE.Vector3()), radius: 0.15 });
    let best = ITEM_SPOTS.jammer[0];
    let most = -Infinity;
    for (const place of ITEM_SPOTS.jammer) {
      const at = place.clone().applyMatrix4(world.seats[seat].matrixWorld);
      const room = Math.min(0.012, ...things.map((thing) => Math.hypot(at.x - thing.at.x, at.z - thing.at.z) - thing.radius - JAMMER.half - JAMMER.radius));
      if (room > most) [most, best] = [room, place];
    }
    return best.clone().setX(best.x + JAMMER.half);
  }

  /** The jammer's switch is over: its light is on for as long as it stands there. */
  jam(seat: number): void {
    const mine = this.own[seat];
    mine?.lamp?.material.color.setRGB(2.6, 0.16, 0.08);
    if (mine?.lamp) mine.lamp.children[0].visible = true;
  }

  /** The card a seat has let go of over the slot goes through its shredder (none: only the motor runs). */
  feed(seat: number, card: THREE.Mesh | null, seconds = 0.78): void {
    const mine = this.own[seat];
    if (!mine?.strips) {
      card?.removeFromParent();
      return;
    }
    const whole = mine.object.children[0];
    if (card) {
      whole.updateWorldMatrix(true, false);
      whole.attach(card);
    }
    mine.strips.mesh.visible = true;
    this.feeding.push({ seat, card, from: card ? card.position.clone() : new THREE.Vector3(), time: 0, seconds });
    this.world.sound('shred', seat);
  }

  private shred(dt: number): void {
    for (let i = this.feeding.length - 1; i >= 0; i -= 1) {
      const now = this.feeding[i];
      const mine = this.own[now.seat];
      now.time += dt;
      const pace = CARD_HEIGHT / now.seconds;
      if (!mine?.strips || now.time > now.seconds + 1) {
        now.card?.removeFromParent();
        if (mine) mine.object.children[0].position.y = 0;
        this.feeding.splice(i, 1);
        continue;
      }
      const fed = now.time * pace;
      mine.strips.lay(Math.max(0, fed - 0.012));
      // (the motor shakes it)
      mine.object.children[0].position.y = now.time < now.seconds + 0.12 ? 0.0004 * Math.abs(Math.sin(now.time * 170)) : 0;
      const { card } = now;
      if (!card) continue;
      if (fed > CARD_HEIGHT * 1.15) {
        card.removeFromParent();
        now.card = null;
        continue;
      }
      // it comes straight as the rollers take it, and what is past them is no card any more
      const straight = Math.min(1, now.time / 0.12);
      card.quaternion.slerp(INTO, 1 - Math.exp(-24 * dt));
      card.position.x = now.from.x * (1 - straight);
      card.position.z = now.from.z * (1 - straight);
      // (wherever it was let go of: when it is straight its foot is in the slot)
      card.position.y = THREE.MathUtils.lerp(now.from.y, SHREDDER.high - 0.012 + CARD_HEIGHT / 2, straight) - fed;
      trimCard(card, SHREDDER.high - 0.014 - card.position.y);
    }
  }

  /** One of each thing, as it is used, to be drawn once out of sight: what the graphics card has to be handed for it is there before its first use. */
  samples(): THREE.Object3D[] {
    const { models } = this;
    if (!models) return [];
    const strips = (this.sample = new Strips());
    return [
      ...[models.shredder, models.drawer, models.jammer, models.fruit, models.fruit_piece, models.wok, models.seal, models.urge, models.pen, models.roll, models.sign].map((model) => model.clone()),
      strips.mesh,
      ...[1, 2, 3].map((seat) => this.jacket(seat)!),
    ];
  }

  /** What somebody leaves over the back of their chair, so that it looks as if they had only gone for coffee (each seat its own wool). */
  jacket(seat: number): THREE.Object3D | null {
    const { models } = this;
    if (!models) return null;
    const jacket = new THREE.Group();
    const cloth = new THREE.Group().add(models.jacket.clone());
    // (its front is the side the table sees)
    cloth.rotation.y = Math.PI;
    cloth.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh) mesh.material = this.wool(seat, mesh.material as THREE.MeshStandardMaterial);
    });
    jacket.add(cloth);
    return jacket;
  }
  private readonly wools: (THREE.MeshStandardMaterial | null)[] = [null, null, null, null];
  private wool(seat: number, from: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    const wool = (this.wools[seat] ??= from.clone());
    wool.color.setHex([0xffffff, 0x8794a8, 0xa9a5a0, 0x96836f][seat] ?? 0xffffff);
    return wool;
  }

  /** Somebody has gone for a round (or is back): a roll of paper with its sign keeps their place, turned to be read by the player. */
  keepPlace(seat: number, on: boolean): void {
    const { models, world } = this;
    this.rolls[seat]?.removeFromParent();
    this.rolls[seat] = null;
    if (!on || !models) return;
    const roll = new THREE.Group();
    const place = world.seats[seat];
    roll.add(models.roll.clone(), models.sign.clone());
    roll.position.copy(seat === 0 ? ITEM_SPOTS.rollOwn : ITEM_SPOTS.roll).applyMatrix4(place.matrixWorld).setY(world.top + 0.0003);
    // (the sign looks at the middle of the table, and most of the way round to the player)
    const middle = Math.atan2(-roll.position.x, -roll.position.z);
    const eye = world.seats[0].getWorldPosition(new THREE.Vector3()).sub(roll.position);
    const turn = Math.atan2(Math.sin(Math.atan2(eye.x, eye.z) - middle), Math.cos(Math.atan2(eye.x, eye.z) - middle));
    roll.rotation.y = seat === 0 ? Math.atan2(eye.x, eye.z) : middle + turn * 0.7;
    world.parent.add(roll);
    this.rolls[seat] = roll;
  }

  /** The seal comes down on a card: its mark is on the card's back from now on. */
  mark(card: THREE.Object3D, at: THREE.Vector3, yaw: number): void {
    if (!this.models) return;
    const mark = this.models.mark.clone();
    card.updateWorldMatrix(true, false);
    // (the card lies on its face: its back is the side away from +z)
    mark.position.copy(card.worldToLocal(at.clone())).setZ(-CARD_THICKNESS / 2 - 0.00025);
    mark.quaternion.setFromEuler(new THREE.Euler(0, Math.PI, 0));
    const inCard = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).transformDirection(card.matrixWorld.clone().invert());
    mark.rotateZ(Math.atan2(inCard.x, inCard.y));
    card.add(mark);
  }

  /** The wok is down on the glass, in a hand (or taken by it where it lies). Returns which way it is to be pushed for a seat (world, flat). */
  setDown(to: number, by: number): THREE.Vector3 {
    const { wok, ear } = this;
    if (!wok) return new THREE.Vector3(0, 0, 1);
    this.slide = null;
    if (wok.parent !== ear) ear.attach(wok);
    const { from, bend } = this.route(wok.getWorldPosition(new THREE.Vector3()), to, by);
    return bend.sub(from).normalize();
  }

  /** The way over to a seat, round what stands there. */
  private route(at: THREE.Vector3, to: number, by: number): { from: THREE.Vector3; bend: THREE.Vector3; goal: THREE.Vector3; far: number } {
    const { world } = this;
    const from = at.clone().setY(world.top);
    const goal = ITEM_SPOTS.wok.clone().applyMatrix4(world.seats[to].matrixWorld).setY(world.top);
    const way = goal.clone().sub(from);
    const far = way.length();
    const aside = new THREE.Vector3(way.z, 0, -way.x).normalize();
    // what stands is given the ears' width, what lies the foot's
    const things = world.standing();
    this.own.forEach((mine, seat) => mine && seat !== by && things.push({ at: mine.object.getWorldPosition(new THREE.Vector3()), radius: mine.kind === 'urge' ? 0.06 : 0.035, tall: true }));
    let bend = from.clone().lerp(goal, 0.5);
    let best = -Infinity;
    const watcher = world.seats[0].matrixWorld.clone().invert();
    for (let k = 0; k <= 16; k += 1) {
      const out = Math.ceil(k / 2) * 0.05 * (k % 2 ? 1 : -1);
      const middle = from.clone().lerp(goal, 0.5).addScaledVector(aside, out);
      let room = 0.03;
      for (let i = 1; i < 14; i += 1) {
        const at = this.along(from, middle, goal, i / 14, _v);
        for (const thing of things) room = Math.min(room, Math.hypot(at.x - thing.at.x, at.z - thing.at.z) - thing.radius - (thing.tall ? 0.16 : 0.045));
      }
      // (the player's own cards stand on their left: it keeps to where they see it)
      const aside0 = _v.copy(middle).applyMatrix4(watcher).x;
      const score = room - Math.abs(out) * 0.05 - Math.max(0, aside0 + 0.04) * 0.2;
      if (score > best) [best, bend] = [score, middle];
    }
    return { from, bend, goal, far };
  }

  /** The hand lets the wok run: it slides over to a seat. Returns how long until it lies there (seconds). */
  shove(to: number, by: number): number {
    const { wok, ear, world } = this;
    if (!wok) return 0;
    if (wok.parent !== world.parent) world.parent.attach(wok);
    const { from, bend, goal, far } = this.route(wok.position, to, by);
    // an ear ends up towards whoever has to carry it
    const now = 2 * Math.atan2(wok.quaternion.y, wok.quaternion.w);
    const facing = world.seats[to].getWorldQuaternion(new THREE.Quaternion());
    const near = new THREE.Vector3(-0.15, 0, -1).applyQuaternion(facing);
    let end = Math.atan2(-near.z, near.x);
    // (either ear will do, and it always goes round some way)
    while (end < now + 0.9) end += Math.PI;
    this.slide = { from, bend, to: goal, yaw: [now, end], time: 0, seconds: 0.85 + far * 0.45, left: { y: wok.position.y, quaternion: wok.quaternion.clone() } };
    this.carrier = to;
    // (a sheet that lies in its way is pushed on)
    this.sheets.forEach(({ object }, i) => world.settle(object, { position: this.middle().setY(world.top + SHEET_ON_SHEET * (i + 1)), quaternion: object.quaternion.clone() }, this.slide!.seconds * 0.8));
    world.parent.add(ear);
    this.pose(0);
    world.sound('slide', by);
    return this.slide.seconds * 0.8;
  }

  private along(from: THREE.Vector3, bend: THREE.Vector3, to: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0, 0).addScaledVector(from, (1 - t) * (1 - t)).addScaledVector(bend, 2 * t * (1 - t)).addScaledVector(to, t * t);
  }

  /** The wok `time` seconds into its slide; the ear the hand is on goes with it. */
  private pose(time: number): void {
    const { slide, wok, ear, world } = this;
    if (!slide || !wok) return;
    const t = Math.min(1, time / slide.seconds);
    // (the hand has given it its speed: it runs out)
    const s = 1 - (1 - t) * (1 - t);
    const at = this.along(slide.from, slide.bend, slide.to, s, _v);
    const yaw = slide.yaw[0] + (slide.yaw[1] - slide.yaw[0]) * (1 - (1 - ease(Math.min(1, t * 1.02))) ** 1.4);
    // it rocks on its round bottom: the ball it is cut from rolls, its middle stays at one height
    const rest = time - slide.seconds * 0.72;
    const rock = rest > 0 ? 0.085 * Math.min(1, rest / 0.12) * Math.exp(-4.2 * rest) : 0.02 * Math.min(1, t / 0.18);
    const round = 17 * Math.max(0, rest);
    const tilt = _q.setFromAxisAngle(new THREE.Vector3(Math.cos(round), 0, Math.sin(round)), rock);
    wok.quaternion.setFromAxisAngle(UP, yaw).premultiply(tilt);
    wok.position.set(0, -WOK.ball, 0).applyQuaternion(tilt).add(at);
    wok.position.y += WOK.ball;
    const flat = Math.min(1, time / 0.1);
    if (flat < 1) {
      wok.position.y += (slide.left.y - wok.position.y) * (1 - flat);
      wok.quaternion.slerp(slide.left.quaternion, 1 - flat);
    }
    this.placeEar(wok, ear, world.parent);
  }

  /** Which ear a hand takes: the one towards `near` (world), or the one it had. */
  private side = 1;
  private placeEar(wok: THREE.Object3D, ear: THREE.Object3D, parent: THREE.Object3D): void {
    if (ear.parent !== parent) parent.add(ear);
    const out = new THREE.Vector3(this.side, 0, 0).applyQuaternion(wok.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(wok.quaternion);
    ear.position.copy(wok.position).addScaledVector(out, WOK.ear).addScaledVector(up, WOK.earHigh);
    const palm = up.negate();
    ear.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(out, new THREE.Vector3().crossVectors(palm, out), palm));
  }

  /** The ear of the wok that a seat reaches for, where it lies before them. */
  reach(seat: number): THREE.Object3D | null {
    const { wok, ear, world } = this;
    if (!wok || this.carrier !== seat || wok.parent !== world.parent) return null;
    const place = world.seats[seat].getWorldPosition(new THREE.Vector3()).sub(wok.position);
    this.side = new THREE.Vector3(1, 0, 0).applyQuaternion(wok.quaternion).dot(place) >= 0 ? 1 : -1;
    this.placeEar(wok, ear, world.parent);
    return ear;
  }

  private rocked = false;
  update(dt: number): void {
    this.shred(dt);
    this.own.forEach((mine, seat) => {
      if (mine?.kind !== 'pen') return;
      const [pen] = mine.object.children;
      if (mine.flip !== undefined && mine.flip < 1) {
        // (up out of the fist and back into it, as high as that takes it in the time: up there it turns over)
        mine.flip = Math.min(1, mine.flip + dt / 0.33);
        const angle = Math.PI * ease(THREE.MathUtils.clamp((mine.flip - 0.27) / 0.46, 0, 1));
        pen.rotation.x = angle;
        pen.position.set(0, PEN.grip - PEN.grip * Math.cos(angle) + 0.53 * mine.flip * (1 - mine.flip), -PEN.grip * Math.sin(angle));
      }
      const sheet = this.striking === seat ? this.filing[seat] : null;
      if (sheet) sheet.strike(sheet.object.worldToLocal(mine.object.getWorldPosition(_v)).x);
    });
    const { slide } = this;
    if (!slide) return;
    slide.time += dt;
    this.pose(slide.time);
    const resting = slide.time > slide.seconds * 0.74;
    if (resting && !this.rocked) this.world.sound('rock', this.carrier ?? 0);
    this.rocked = resting;
    if (slide.time > slide.seconds * 0.72 + 1.6) this.slide = null;
  }

  private remove(seat: number): void {
    this.own[seat]?.object.removeFromParent();
    this.own[seat]?.strips?.dispose();
    this.own[seat]?.lamp?.material.dispose();
    if (this.own[seat]?.slip) dropPaper(this.own[seat].slip);
    this.own[seat] = null;
  }

  /** The pen goes back where it came from; a form that was not finished is finished. */
  putPen(seat: number): void {
    if (this.own[seat]?.kind === 'pen') this.remove(seat);
    this.publish(seat, 0.3);
  }

  /** Everything that was used off the table (the marks go with their cards; whoever is away stays away). */
  clear(): void {
    this.own.forEach((_, seat) => this.remove(seat));
    [...this.sheets, ...this.filing].forEach((sheet) => sheet?.dispose());
    this.sheets.length = 0;
    this.filing.fill(null);
    this.sample?.dispose();
    this.striking = -1;
    this.wok?.removeFromParent();
    this.ear.removeFromParent();
    this.wok = null;
    this.slide = null;
    this.carrier = null;
  }

  /** Nothing of all this is on the table. */
  get empty(): boolean {
    return this.wok === null && this.own.every((mine) => mine === null) && !this.sheets.length && this.filing.every((sheet) => sheet === null);
  }

  /** What long hair goes round of all this (`hairPush`): a bitten fruit, in the hand or lying (a long neck came back through it). */
  hairWay(into: Standing[]): void {
    // (a little wider than it is: a lock between two points that are both outside could still cut through it)
    for (const mine of this.own) if (mine?.kind === 'fruit') into.push({ object: mine.object, radius: 0.042, height: 0.085 });
  }

  /** What lies at a seat, for the hands of whoever sits there and for checks. */
  lying(seat: number): Own | null {
    return this.own[seat]?.kind ?? null;
  }

  /** For checks: the things as rounds. */
  rounds(moving: (object: THREE.Object3D) => boolean): ClipRound[] {
    const list: ClipRound[] = [];
    const slice = (name: string, object: THREE.Object3D, from: number, to: number, low: number, high: number): void => {
      const at = new THREE.Object3D();
      at.position.set(0, from, 0).applyMatrix4(object.matrixWorld);
      object.getWorldQuaternion(at.quaternion);
      at.updateMatrixWorld(true);
      list.push({ name, object: at, low, high, height: to - from });
    };
    this.own.forEach((mine, seat) => {
      if (!mine || moving(mine.object)) return;
      mine.object.updateWorldMatrix(true, false);
      if (mine.kind === 'fruit') {
        slice(`fruit${seat}`, mine.object, 0.006, 0.031, 0.022, 0.0318);
        slice(`fruit${seat}`, mine.object, 0.031, 0.06, 0.0318, 0.02);
        slice(`fruit${seat}`, mine.object, 0.06, 0.08, 0.0145, 0.0115);
      } else if (mine.kind === 'pen') {
        // (upright either way: a barrel, and the stamp at one of its ends)
        const [pen] = mine.object.children;
        slice('pen', pen, 0.024, 0.104, PEN.radius, PEN.radius);
        slice('pen', pen, 0.108, 0.13, PEN.deep / 2, PEN.deep / 2);
      } else if (mine.kind === 'urge') {
        const [whole] = mine.object.children;
        const at = (x: number): THREE.Object3D => {
          const one = new THREE.Object3D();
          one.position.set(x, 0, 0).applyMatrix4(whole.matrixWorld);
          whole.getWorldQuaternion(one.quaternion);
          one.updateMatrixWorld(true);
          return one;
        };
        const [bell, spike] = [at(-URGE.half), at(URGE.half)];
        for (const x of [-URGE.half, 0, URGE.half]) slice(`plate${seat}`, at(x), 0.0005, URGE.plate, URGE.radius - 0.001, URGE.radius - 0.001);
        slice(`bell${seat}`, bell, URGE.plate + 0.017, URGE.plate + 0.028, URGE.bell, 0.0335);
        slice(`bell${seat}`, bell, URGE.plate + 0.028, URGE.plate + 0.043, 0.0333, 0.028);
        slice(`bell${seat}`, bell, URGE.plate + 0.043, URGE.plate + 0.053, 0.028, 0.0145);
        slice(`bell${seat}`, bell, URGE.plate + 0.056, URGE.button, 0.006, 0.006);
        slice(`spike${seat}`, spike, URGE.plate, URGE.spike - 0.01, 0.0019, 0.0012);
      } else if (mine.kind !== 'stamp') {
        // (a bar with round ends: a round at each end, and one between them)
        const { half, radius } = mine.kind === 'jammer' ? JAMMER : SHREDDER;
        const whole = mine.object.children[0];
        for (const x of [-half, 0, half]) {
          const end = new THREE.Object3D();
          end.position.set(x, 0, 0).applyMatrix4(whole.matrixWorld);
          whole.getWorldQuaternion(end.quaternion);
          end.updateMatrixWorld(true);
          const name = `${mine.kind}${seat}`;
          if (mine.kind === 'jammer') slice(name, end, 0.001, JAMMER.height - 0.002, radius, radius);
          else {
            slice(name, end, 0.001, SHREDDER.low, radius - 0.003, radius - 0.0026);
            slice(name, end, SHREDDER.low, SHREDDER.high - 0.003, radius, radius);
          }
        }
      } else {
        slice(`seal${seat}`, mine.object, 0, 0.014, SEAL.foot, SEAL.foot - 0.001);
        slice(`seal${seat}`, mine.object, 0.03, 0.073, 0.0088, 0.0138);
        slice(`seal${seat}`, mine.object, 0.073, 0.092, 0.0138, 0.0085);
      }
    });
    this.rolls.forEach((roll, seat) => roll && (roll.updateWorldMatrix(true, false), slice(`roll${seat}`, roll, 0.001, ROLL.height, ROLL.radius, ROLL.radius)));
    if (this.wok) {
      this.wok.updateWorldMatrix(true, false);
      const wide = (high: number): number => Math.sqrt(2 * WOK.ball * high - high * high);
      for (const [from, to] of [[0.002, 0.016], [0.016, 0.034], [0.034, 0.052], [0.052, 0.069]]) slice('wok', this.wok, from, to, wide(from), wide(to));
      if (this.ear.parent) {
        const rod = new THREE.Object3D();
        rod.position.set(0, -0.032, 0);
        this.ear.updateWorldMatrix(true, false);
        rod.position.applyMatrix4(this.ear.matrixWorld);
        this.ear.getWorldQuaternion(rod.quaternion);
        rod.updateMatrixWorld(true);
        list.push({ name: 'wok:ear', object: rod, low: 0.005, high: 0.005, height: 0.064 });
      }
    }
    return list;
  }
}
