import * as THREE from 'three';
import type { Character } from './Character.ts';
import { LongNeck } from './neck.ts';
import { findClipping, forgetLegs, skinnedPositions, type ClipSolid } from './clip.ts';
import { FaceLife } from './faces.ts';

/**
 * Seated full-body performance, solved every frame from a handful of goals
 * (hand placements, torso lean, gaze, face) instead of baked clips, so a
 * character can react to whatever happens at the table.
 *
 * Goals are given in seat space: origin on the floor under the hips,
 * +Z towards the table centre, +Y up, +X the character's left.
 */

export type Side = 'l' | 'r';

export interface HandGoal {
  position: THREE.Vector3;
  /** direction the fingers point */
  fingers: THREE.Vector3;
  /** direction the palm faces */
  palm: THREE.Vector3;
  /** 0 relaxed hand, 1 fist; negative flattens the fingers */
  curl: number;
  /** elbow hint, relative to the shoulder */
  elbow: THREE.Vector3;
}

export interface SeatLayout {
  seatHeight: number;
  tableHeight: number;
  /** hips to the table centre */
  reach: number;
  /** hips to the near table edge */
  edge: number;
  /**
   * The wedge of floor under the table that belongs to this seat: its half angle on the sitter's left and right,
   * measured at the table's centre (radians; half way to the neighbour on that side). Feet stay inside it.
   */
  sector?: { l: number; r: number };
  /** how far inside the wedge's edges the feet stay (metres): room for whatever stands on the line between two seats */
  keep?: number;
  /** how far in front of the seat's middle its front edge is (metres) */
  seatFront?: number;
  /**
   * The nearest the back of a heel may come to the seat's middle (metres): the chair's own base is there, and its
   * star reaches further forward on the sitter's right than on the left.
   */
  heel?: { l: number; r: number };
  /** the nearest any part of a shoe may come to the middle of the table (metres): the table's base is there */
  toe?: number;
}

/**
 * How a character keeps its legs when seated. Feet are flat on the floor; what differs is how far apart they stand,
 * whether one is ahead of the other, how far the toes turn out and how far apart the knees fall. The seat's wedge of
 * floor has the last word: a stance too wide for it is narrowed.
 */
/**
 * The ways of keeping the legs when seated. 'apart': both feet flat, knees apart, as wide as the character likes
 * (trousers). 'together': knees and ankles together, both feet flat and a little to one side (skirts). 'crossed': one
 * knee over the other, the upper leg's foot hanging.
 */
export type LegPose = 'apart' | 'together' | 'crossed';

export interface Stance {
  /** which way the legs are kept; the measures below shape 'apart', and `aside` says which side the other two go to */
  pose: LegPose;
  /** half the distance between the ankles (metres) */
  width: number;
  /** where the ankles stand from straight under the knees (metres, towards the table; less than 0 is tucked back) */
  ahead: number;
  /** how far the left foot stands ahead of the right (metres) */
  stagger: number;
  /** both feet set to one side, knees staying where they are (metres to the sitter's left) */
  aside: number;
  /** how far the toes turn out (radians; less than 0 turns them in) */
  toe: number;
  /** how far the knees fall apart: 0 together, 0.5 straight over the feet, 1 wide */
  knees: number;
}

export const STANCE: Stance = { pose: 'apart', width: 0.11, ahead: 0, stagger: 0, aside: 0, toe: 0.1, knees: 0.5 };

/**
 * The stance for a character in an outfit: the character's own habits (`STANCES`), and the leg pose the outfit asks
 * for. Without one the puppet looks at what is worn: a skirt or a dress sits 'together', anything else 'apart'.
 */
export function stanceFor(character: string, legs?: LegPose): Partial<Stance> {
  return legs ? { ...STANCES[character], pose: legs } : { ...STANCES[character] };
}

/** How each of the cast keeps their legs under the table (by character id; anyone else gets `STANCE`). */
export const STANCES: Record<string, Partial<Stance>> = {
  lao_zhou: { width: 0.125, stagger: 0.03, toe: 0.22, knees: 0.9 },
  vivian: { width: 0.065, aside: 0.045, stagger: -0.05, toe: 0.04, knees: 0.2, ahead: -0.01 },
  a_jie: { width: 0.135, stagger: -0.06, toe: 0.18, knees: 0.95 },
  wang_jie: { width: 0.085, toe: 0.08, knees: 0.45, ahead: 0.02 },
  xiao_tang: { width: 0.09, stagger: 0.04, toe: -0.1, knees: 0.35, ahead: -0.03 },
  tony: { width: 0.13, stagger: 0.05, toe: 0.26, knees: 0.9, ahead: -0.03 },
  qiang_ge: { width: 0.145, toe: 0.3, knees: 1 },
  keke: { width: 0.095, stagger: -0.09, toe: 0.1, knees: 0.45, ahead: -0.02 },
};

interface Limb {
  upper: THREE.Bone;
  lower: THREE.Bone;
  end: THREE.Bone;
  upperLength: number;
  lowerLength: number;
}

interface Oriented {
  bone: THREE.Bone;
  /** inverse of the bone-local basis built from its rest forward / up */
  inverseRestBasis: THREE.Quaternion;
}

interface FingerJoint {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  axis: THREE.Vector3;
  weight: number;
  thumb: boolean;
  /** the palm normal in the bone's space, and how far this finger is splayed from the middle one in the bind pose */
  normal: THREE.Vector3;
  splay: number;
}

interface Thumb {
  /** the three thumb bones, each with the axes that swing it across the palm and press it towards the palm plane */
  joints: { bone: THREE.Bone; rest: THREE.Quaternion; across: THREE.Vector3; press: THREE.Vector3 }[];
  /** middle of the thumb pad, in the last joint's space */
  pad: THREE.Vector3;
}

/** The index fingertip, which a pinch closes on: the middle of its pad and the end of the finger, in the last joint's space. */
interface Fingertip {
  bone: THREE.Bone;
  pad: THREE.Vector3;
  end: THREE.Vector3;
}

/** A flat thing lying on the table: hands come to rest on top of it instead of passing through. */
export interface TableThing {
  object: THREE.Object3D;
  /** middle of the thing in its own space; it lies with its own z pointing up or down */
  centre: THREE.Vector3;
  half: THREE.Vector3;
}

/** One rectangle of a held thing's outline, in the thing's own flat space: middle, turn, half width and half height. */
export interface Outline {
  x: number;
  y: number;
  turn: number;
  hw: number;
  hh: number;
}

/**
 * How a hand shapes itself around a flat thing. The thing settles as low as it
 * can on the palm and on the fingers that carry it, the other fingers behind it
 * close until their skin touches its back, and the thumb closes on its front.
 * Lengths are for a hand that measures 0.1 m from wrist to middle knuckle and
 * scale with the hand.
 */
export interface GripShape {
  name: string;
  /**
   * the least and the most the thing may stand off the palm (radians); where it ends up between them follows from the skin that carries it.
   * With `tip` both are counted from the direction of the index fingertip instead: 0 lays the thing along that fingertip, less leans it back
   * towards the rest of the finger.
   */
  tilt: [number, number];
  /** the most it may stand off the palm while the hand lays it down flat (see `Puppet.flatten`) */
  flat: number;
  /** how many fingers carry the thing, counted from the index finger: they keep `curl` and the thing lies on them */
  carry: number;
  /** how many fingers lie behind the thing in all: those past `carry` close until they touch it, the rest curl out of the way */
  fingers: number;
  /** curl of the carrying fingers, holding up and laying down flat. With `tip` only where the index finger starts: it then curls until the thumb can meet it. */
  curl: number;
  flatCurl: number;
  /** curl of each finger that takes no part, index to little finger (1 is a fist) */
  tuck: [number, number, number, number];
  /** how a finger behind the thing divides its bend over knuckle, middle and end joint */
  bend: [number, number, number];
  /** how much of the bind pose's finger splay is taken out (0..1) */
  gather: number;
  /**
   * where the thing's grip point sits, and the thumb pad presses: over the spot of the palm this far from the wrist along the fingers
   * and towards the thumb side, then this far up the thing (metres)
   */
  reach: number;
  side: number;
  up: number;
  /** true: the grip point sits on the pad of the index fingertip instead, and the thing lies on that finger alone */
  tip: boolean;
  /** thumb base lifted off the palm at least this far, so the thumb arches down onto the thing (radians), and the share of the thumb's turn towards the grip point taken at its base */
  lift: number;
  swing: number;
  /**
   * how far the thing's back is turned from the palm towards the thumb's side, about the line of the fingers (radians):
   * a thing held in the fork of the thumb, where the holder sees the hand from its thumb's side and not into the palm
   */
  roll: number;
  /** the most the thumb's base opens to let the thing in (radians, on top of `lift`) */
  open: number;
  /** the most the thumb turns about itself to lay its pad, not its side, on the thing (radians) */
  twist: number;
  /**
   * how far a finger behind the thing may curl on at its middle and end joints round the thing's far edge (radians at the
   * middle joint; the end joint takes `HOOK.end` of it). A finger that reaches past the edge hooks over it until its tip is
   * part way down the thing's side, one that does not lies on the back. 0: the fingers stop at the back.
   */
  hook: number;
}

export const GRIPS: Record<'fan' | 'phone' | 'pinch', GripShape> = {
  /** a hand of cards: lying in the hand over the upper palm and up the fingers, which curl slightly behind it; the thumb across the front, a third of the way up */
  fan: { name: 'fan', tilt: [0.05, 0.95], flat: 0.2, carry: 1, fingers: 4, curl: 0.25, flatCurl: 0.05, tuck: [0, 0, 0, 0], bend: [1, 0.35, 0.2], gather: 1, reach: 0.092, side: 0.013, up: 0.029, tip: false, lift: 0.3, swing: 0.6, roll: 0, open: 1.2, twist: 1.4, hook: 0 },
  /**
   * a phone: its near edge on the palm, standing off it at a slant; the four fingers lie across its back, bent at the knuckles,
   * and those that reach past its far edge hook round it; the thumb on the screen. (The fingers used to carry it on their
   * curl and stop at its back, standing on their tips behind it as if they held it up to be shown.)
   */
  phone: { name: 'phone', tilt: [0.6, 0.65], flat: 0.15, carry: 0, fingers: 4, curl: 0.45, flatCurl: 0.05, tuck: [0, 0, 0, 0], bend: [1, 0.25, 0.1], gather: 0.95, reach: 0.09, side: 0.012, up: 0.038, tip: false, lift: 0.3, swing: 0.6, roll: 0, open: 0.6, twist: 1.4, hook: 1 },
  /** one card between the thumb and the index fingertip, the other fingers curled away */
  pinch: { name: 'pinch', tilt: [-0.9, 0], flat: 0, carry: 1, fingers: 1, curl: 0.5, flatCurl: 0.5, tuck: [0, 0.6, 0.8, 0.9], bend: [1, 0.9, 0.15], gather: 0.8, reach: 0, side: 0, up: 0, tip: true, lift: 0.3, swing: 0.7, roll: 0, open: 0.6, twist: 0, hook: 0 },
};

export interface Hold {
  shape: GripShape;
  /** metres */
  thickness: number;
  /** the spot of the thing under the thumb pad, in the thing's own space */
  anchor: [number, number];
  /** turn of the thing about the grip normal, against the grip's own up (radians) */
  turn: number;
  /** what the thing covers, in its own space: skin under it stays behind it, and the hand keeps its corners out of the table */
  outline: Outline[];
}

/**
 * A round thing in a hand (a can, a dice cup): it stands across the palm, its own up on the thumb's side, the fingers
 * go round it one way and the thumb the other until their skin touches it. Its measures where the hand is on it.
 */
export interface RoundHold {
  /** metres, at the height of the hand's middle */
  radius: number;
  /** how much wider it gets for every metre up (a cup that is narrower at the top: less than 0) */
  slope: number;
  /** how far off it fingers and thumb stay (metres): some while the hand comes round it, 0 to hold it */
  clear: number;
  /** not round but a bar with a round end, which the hand goes round: how much longer it is, out of the palm (metres) */
  bar?: number;
  /**
   * The thing itself, `height` from its foot to the hand's middle, while it does not go with the hand: fingers and thumb keep to
   * where it stands. A hand that is some millimetres short of it (an arm at its longest) would close on where it ought to be.
   */
  stands?: { thing: THREE.Object3D; height: number; share: number };
}

/** How a hand goes round a round thing. */
export const ROUND = {
  /** the thing's middle: this far from the wrist along the fingers (metres, for a hand of 0.1 m), and more for a thicker thing (per metre of radius) */
  along: 0.08,
  thicker: 0.35,
  /** how far round it the thumb goes at most, from the side the wrist is on over the front (radians), and how far towards the thing's top (metres) */
  thumb: 1.5,
  up: 0.024,
  /** how far the palm stays off it (metres) */
  web: 0.006,
  /** how far off it the measured skin of the fingers stays (metres): between the measured points the skin bulges out a little */
  skin: 0.0012,
  /** how far the thumb's base stands off the palm (radians) */
  open: 0.75,
  /** the most a finger's joints bend round it (radians) */
  most: [1.35, 1.5, 1.1],
};

/** Where a flat thing sits when it is held between the thumb and the fingers. */
export interface Grip {
  /** the point of the finger-side surface under the thumb pad */
  position: THREE.Vector3;
  /** x to the holder's right, y up the thing (along the fingers behind it), z towards the thumb */
  quaternion: THREE.Quaternion;
  /** hand size against a 0.1 m wrist-to-knuckle hand */
  scale: number;
  /** the grip point in palm space (along the fingers, to the thumb side, out of the palm) */
  local: THREE.Vector3;
  /** angle between the thing and the palm as solved (radians) */
  tilt: number;
}

/** extra curl of each finger of a relaxed hand, index to little finger */
const FREE_CURL = [0, 0.02, 0.05, 0.08];
/**
 * A finger that hooks round the far edge of a held thing (`GripShape.hook`): the end joint's share of the middle joint's curl,
 * how far down the side its tip goes (a share of the thing's thickness from the back), how far past the edge the tip has to
 * reach before it hooks at all (metres), how fast the curl follows (radians per metre that the tip is off, per pass), how far
 * past the outline the back still counts as under the finger (metres), and how far off the back the finger stays, and further
 * for every radian it hooks (metres: the skin of a finger that lies along the back, and more at a bent joint, bulges past the
 * measured points).
 */
const HOOK = { end: 0.5, depth: 0.45, past: 0.004, rate: 30, edge: 0.002, clear: 0.001, bulge: 0.003 };
/** fold of the thumb's end joint when it meets a fingertip (radians) */
const THUMB_FOLD = 0.3;
/** How far the thumb comes up beside the index finger when the hand is a fist (radians at its root). */
const FIST_THUMB = 0.9;
/** how far the table can open a finger out of its relaxed curl before the hand is lifted instead */
const OPEN_MIN = -0.5;

/** A hand at rest on the table: how far the knuckles are tipped up and the thumb side rolled up, and how far the fingers curl (the table opens them again). */
export const REST = {
  rise: 0.2,
  roll: 0.16,
  curl: 0.12,
  thumb: 0.2,
  /** how far to its side a resting hand lies (metres): the right one leaves room for the can beside it */
  aside: { l: 0.235, r: 0.205 },
  /** a resting arm is bent: its wrist lies no further from the shoulder than this share of the arm's length */
  reach: 0.9,
};

export const GRIP = {
  /** the most a resting hand hangs down from a wrist that is held up off the table (radians) */
  droop: 0.5,
  /** whether a sleeve point that is in the table counts for more the nearer the elbow it is (the hand is what is lifted) */
  leverage: 1,
  /** how much of the bind pose's finger splay a relaxed hand takes out */
  gather: 0.95,
  /** air left between skin and whatever it rests on (metres) */
  margin: 0.0006,
  /** fingers behind a thing treat its back as reaching this far past its outline (metres) */
  skirt: 0.008,
  /** how fast a finger closes on what it holds: curl per metre of gap, per pass */
  close: 5,
  /** a finger this close to what it holds is there (metres) */
  near: 0.0008,
  /** skin this far outside a thing's outline still counts towards what it lies on (metres), lowered by `bevel` for every metre it is out */
  fringe: 0.008,
  /** the share of the hand's turn about the forearm's line that the forearm takes */
  forearm: 0.5,
  /** hands and sleeves stay this far above things lying on the table (metres) */
  over: 0.0025,
  /** how much further than the shape's own curl a finger closes when it has not met the thing */
  clench: 0.5,
  /** the most the end joint of the thumb folds to shorten its reach on a held thing (radians) */
  fold: 0.25,
  bevel: 2,
};

/** One bone's share of a skin point: where the point sits in that bone's space, and how much the bone moves it. */
interface Influence {
  bone: THREE.Bone;
  local: THREE.Vector3;
  weight: number;
}

/** The skin (and sleeve) one bone carries, sampled where it sticks out furthest. */
interface Surface {
  bone: THREE.Bone;
  /** 0-3 a finger, 4 the thumb, 5 palm and forearm, 6 the torso */
  group: number;
  /** extremes in every direction, in the bone's space: what can touch the table */
  points: THREE.Vector3[];
  /** for a point that a neighbouring bone moves as well (near a joint): every bone's share, so it follows the skin and not just the one bone */
  mix: (Influence[] | null)[];
  /** which of the points are the palm-side relief: what a held thing rests on */
  palm: number[];
  /**
   * how far the real surface can stick out past the samples in any direction (metres): a sleeve hangs wider than the
   * arm in it, and the table is cleared by this much more so that no fold of it is missed
   */
  slack: number;
}

const _mixed = new THREE.Vector3();

/** Where one sample of a surface is now (world). */
function skinPoint(surface: Surface, index: number, out: THREE.Vector3): THREE.Vector3 {
  const mix = surface.mix[index];
  if (!mix) return out.copy(surface.points[index]).applyMatrix4(surface.bone.matrixWorld);
  out.set(0, 0, 0);
  for (const part of mix) out.addScaledVector(_mixed.copy(part.local).applyMatrix4(part.bone.matrixWorld), part.weight);
  return out;
}

const DIRECTIONS: THREE.Vector3[] = [];
for (let x = -1; x <= 1; x += 1) {
  for (let y = -1; y <= 1; y += 1) {
    for (let z = -1; z <= 1; z += 1) {
      if (x || y || z) DIRECTIONS.push(new THREE.Vector3(x, y, z).normalize());
    }
  }
}

/** `count` directions spread evenly over the sphere */
function sphere(count: number): THREE.Vector3[] {
  const directions: THREE.Vector3[] = [];
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const radius = Math.sqrt(1 - y * y);
    directions.push(new THREE.Vector3(Math.cos(i * 2.399963) * radius, y, Math.sin(i * 2.399963) * radius));
  }
  return directions;
}
/** directions in which the samples of the hand, the forearm and whatever they wear are checked against the real surface */
const CHECK = sphere(300);
/** how far that surface may stick out past its samples (metres) */
const SLACK = 0.001;
const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const;
const UP = new THREE.Vector3(0, 1, 0);
/** The part of a rotation that is a turn about Y (radians, -pi to pi), whichever way round it is split into a turn and a swing. */
function aboutY(q: THREE.Quaternion): number {
  if (Math.hypot(q.y, q.w) < 1e-6) return 0;
  const turn = 2 * Math.atan2(q.y, q.w);
  return turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn;
}

/**
 * Legs crossed at the knee: how far past the lower knee the upper one lies (in the two knees' thickness), how much of the two
 * legs' thickness keeps them apart where one rests on the other (flesh gives), how the shin hangs (to the side and
 * forward, against 0.82 down), how far the hanging foot's toes drop (radians), and the deepest contact (millimetres) with
 * which the pose still counts as clean: past that the character sits with the knees together instead.
 */
export const CROSS = { past: 0.92, rest: 0.85, slant: 0.22, forward: 0.5, droop: 0.45, clean: 1.5 };

/** the least a shoe's heel reaches below its sole for the foot to be pitched to it (metres) */
const HEEL_LEAST = 0.012;

/** how far above the table a forearm's sleeve is kept (metres) */
const SLEEVE_CLEAR = 0.003;

/** how thick whatever covers the table top is (metres): nothing lies on the glass */
export const TABLE_COVER = 0;

/** how far a seat's cushion gives way under a thigh at its front edge (metres) */
const SEAT_GIVE = 0.025;
/** the furthest forward of the seat's middle anyone sits (metres) */
const SEAT_FORWARD = 0.05;
/** how far into the cushion what is sat on is pressed, and over what distance past the front edge it is let down again (metres) */
const SEAT_PRESS = 0.012;
const SEAT_DRAPE = 0.06;
/** how far behind the knee a foot may be drawn to make room (metres) */
const FOOT_TUCK = 0.06;
/** of a slump's sinking, how much is the hips going down; the rest is the hips sliding forward on the seat */
const SLUMP_DOWN = 0.4;

/** how a turn of the thumb about itself is shared by its three joints */
const TWIST = [0.4, 0.35, 0.25];
const _roll = new THREE.Vector3();

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _f = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _s = new THREE.Quaternion();
const _t = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _toeAhead = new THREE.Vector3();
const _toeUp = new THREE.Vector3();
const _gx = new THREE.Vector3();
const _gy = new THREE.Vector3();
const _gz = new THREE.Vector3();
const _gw = new THREE.Vector3();
const _pad = new THREE.Vector3();
const _p = new THREE.Vector3();
const _local = new THREE.Vector3();
const _n = new THREE.Vector3();
const _ref = new THREE.Vector3();
const _out = new THREE.Vector3();
const _reach = [0, 0, 0, 0];
const _cos: number[] = [];
const _sin: number[] = [];
/** skin under a held thing: along the fingers, out of the palm, and whose it is */
const _skin = new Float32Array(3 * 1024);
const _sight = new THREE.Vector3();
const _sight2 = new THREE.Vector3();
const _headRight = new THREE.Vector3();
const _headUp = new THREE.Vector3();
const _facing = new THREE.Vector3();
const _toTable = new THREE.Vector3();

/** How far eyes turn in their sockets, in radians. A little way is theirs alone, near the limit they hardly go on: the head has to. */
const EYE_TURN = { down: 0.21, up: 0.26, side: 0.45 };
const eased = (angle: number, limit: number) => limit * Math.tanh(angle / limit);

const clamp = THREE.MathUtils.clamp;

function basis(forward: THREE.Vector3, up: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _x.copy(forward).normalize();
  _z.crossVectors(_x, up).normalize();
  _y.crossVectors(_z, _x);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

function worldPosition(bone: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  return out.setFromMatrixPosition(bone.matrixWorld);
}

/** Frame-rate independent approach factor. */
function approach(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function cloneGoal(goal: HandGoal): HandGoal {
  return {
    position: goal.position.clone(),
    fingers: goal.fingers.clone(),
    palm: goal.palm.clone(),
    curl: goal.curl,
    elbow: goal.elbow.clone(),
  };
}

export class Puppet {
  /** Where the hands are heading; the solved pose follows with easing. */
  readonly handGoal: Record<Side, HandGoal>;
  /** How quickly each hand follows its goal (1/s). */
  readonly handRate: Record<Side, number> = { l: 9, r: 9 };
  /** Torso goals in radians: lean forward, twist to the left, tilt. */
  readonly torsoGoal = { lean: 0.06, twist: 0, tilt: 0, sink: 0 };
  torsoRate = 5;
  /** World-space point the character looks at. */
  readonly gazeGoal = new THREE.Vector3();
  /** 0 keeps the head still and only moves the eyes, 1 turns the head fully. */
  headFollow = 0.75;
  headRate = 6;
  /**
   * A flat thing held between thumb and fingers, or null for an empty hand.
   * Fingers and thumb close on exactly its thickness.
   */
  readonly hold: Record<Side, Hold | null> = { l: null, r: null };
  /** 1 lays the held thing flat along the fingers instead of standing it in the fold of the hand: for putting things down and picking them up. */
  readonly flatten: Record<Side, number> = { l: 0, r: 0 };
  /** Where a held thing sits, solved every frame from the posed fingers. */
  readonly grip: Record<Side, Grip>;
  /**
   * What round thing each hand goes round, if any (instead of `hold`). `grip` then says where the thing's axis is at the
   * height of the hand, with y up the thing.
   */
  readonly round: Record<Side, RoundHold | null> = { l: null, r: null };
  /** 1: that hand points, the index finger out and the others in */
  readonly pointing: Record<Side, number> = { l: 0, r: 0 };
  private readonly pointed: Record<Side, number> = { l: 0, r: 0 };
  /** the round thing the hand has or had last (its shape stays while the hand opens again), and the bend of every finger joint round it */
  private readonly rounding: Record<Side, RoundHold | null> = { l: null, r: null };
  private readonly rolled: Record<Side, number[]> = { l: Array(12).fill(0.3) as number[], r: Array(12).fill(0.3) as number[] };
  private readonly palmRise = new Map<string, number>();
  /** how far off a round thing each thumb joint (and the pad) runs: its flesh, found by touch */
  private readonly thumbSkin: Record<Side, number[]> = { l: [0.013, 0.01, 0.004], r: [0.013, 0.01, 0.004] };
  /** Face shape goals, ARKit names. Anything not listed relaxes to 0. */
  faceGoal: Record<string, number> = {};
  faceRate = 9;
  /** how loud they are speaking at this moment (0 to 1): the mouth goes with it, over whatever the face does */
  speech = 0;

  private readonly hand: Record<Side, HandGoal>;
  /** Where the eyes and the shoulders are in the seat's space, with the character sitting at rest. */
  readonly seated = { eye: new THREE.Vector3(), shoulder: { l: new THREE.Vector3(), r: new THREE.Vector3() } };
  private measured = false;
  /** Where a hand has been eased to by now (the wrist, in the seat's space): its goal is where it is going. */
  handAt(side: Side): THREE.Vector3 {
    return this.hand[side].position;
  }
  /** Whether a hand is over the table by now, or still below it or coming up in front of its edge (where it is eased to, not where it is going). */
  overTable(side: Side): boolean {
    const at = this.hand[side].position;
    return at.z > this.seat.edge - 0.19 && at.y > this.seat.tableHeight - 0.05;
  }
  private readonly torso = { lean: 0.06, twist: 0, tilt: 0, sink: 0 };
  private readonly gaze = new THREE.Vector3();
  private readonly headDirection = new THREE.Vector3(0, 0, 1);
  private readonly arms: Record<Side, Limb>;
  private readonly legs: Record<Side, Limb>;
  private readonly hands: Record<Side, Oriented>;
  private readonly feet: Record<Side, Oriented>;
  private readonly head: Oriented;
  private readonly neck: Oriented;
  private readonly eyes: Oriented[] = [];
  private readonly fingers: Record<Side, FingerJoint[]> = { l: [], r: [] };
  private readonly thumbs = {} as Record<Side, Thumb>;
  private readonly surfaces: Record<Side, Surface[]> = { l: [], r: [] };
  private readonly torsoSurfaces: Surface[] = [];
  /** how far the table has pushed the torso back from the lean it was asked for (radians) */
  private leanBack = 0;
  readonly handSize: Record<Side, number> = { l: 1, r: 1 };
  private readonly holdBlend: Record<Side, number> = { l: 0, r: 0 };
  /** height of the thumb pad's bone line over what it holds (metres), found by closing until the skin touches */
  private readonly press: Record<Side, number> = { l: 0.012, r: 0.012 };
  /** per finger: how far the table has pushed it open (0 or negative curl) */
  private readonly open: Record<Side, number[]> = { l: [0, 0, 0, 0], r: [0, 0, 0, 0] };
  private readonly thumbLift: Record<Side, number> = { l: 0, r: 0 };
  /** a hand that came up from under the table and is on its way in over the edge */
  private readonly entering: Record<Side, boolean> = { l: false, r: false };
  /** how far a resting hand hangs down from its wrist to reach the table (radians) */
  private readonly droop: Record<Side, number> = { l: 0, r: 0 };
  /** how far the table has pushed each hand up (metres) */
  private readonly lift: Record<Side, number> = { l: 0, r: 0 };
  /** clearance over the table of each finger, the thumb and the palm with the forearm, as last measured (for checks) */
  private readonly lowestSeen: Record<Side, number[]> = { l: [], r: [] };
  /** What lies on the table within this player's reach; the owner of the things keeps the list current. */
  readonly things: TableThing[] = [];
  private readonly lying: { inverse: THREE.Matrix4; centre: THREE.Vector3; half: THREE.Vector3; top: number; at: THREE.Vector3 }[] = [];
  private readonly near: typeof this.lying = [];
  private readonly tableCentre = new THREE.Vector3();
  private readonly bindPalm = {} as Record<Side, { fingers: THREE.Vector3; palm: THREE.Vector3 }>;
  /** the grip shape each hand last took: it lets go in the same shape */
  private readonly shape: Record<Side, GripShape> = { l: GRIPS.fan, r: GRIPS.fan };
  private readonly flat: Record<Side, number> = { l: 0, r: 0 };
  private readonly tilt: Record<Side, number> = { l: 0, r: 0 };
  /** how far the thumb's base is lifted off the palm beyond the grip shape's own, so the thumb passes over the edge of the thing (radians) */
  private readonly thumbRaise: Record<Side, number> = { l: 0, r: 0 };
  /** how far the thumb's end joint is folded so that the thumb is as long as the way to the grip point (radians) */
  private readonly thumbFlex: Record<Side, number> = { l: 0.2, r: 0.2 };
  private readonly thumbTwist: Record<Side, number> = { l: 0, r: 0 };
  private readonly lowerRest: Record<Side, THREE.Quaternion> = { l: new THREE.Quaternion(), r: new THREE.Quaternion() };
  /** the hand's rest pose on the forearm: a turn of the hand about the forearm's line is measured from it */
  private readonly handRest: Record<Side, THREE.Quaternion> = { l: new THREE.Quaternion(), r: new THREE.Quaternion() };
  /** per finger: its curl behind the held thing, closed until the skin touches */
  private readonly wrap: Record<Side, number[]> = { l: [0.4, 0.4, 0.4, 0.4], r: [0.4, 0.4, 0.4, 0.4] };
  /** per finger: how far its end joints curl on round the far edge of the held thing (`GripShape.hook`) */
  private readonly hook: Record<Side, number[]> = { l: [0, 0, 0, 0], r: [0, 0, 0, 0] };
  /** height of the held thing's back over the palm, as last solved (metres) */
  private readonly base: Record<Side, number> = { l: 0.025, r: 0.025 };
  private readonly tips = {} as Record<Side, Fingertip>;
  /** what the held thing stands on: 5 the palm, 0-3 a finger (for checks) */
  private readonly carrier: Record<Side, number> = { l: 5, r: 5 };
  /** where the grip point sits against the wrist for each grip shape, measured once */
  private readonly offsets = new Map<string, { local: THREE.Vector3; tilt: number }>();
  private readonly tableTop: number;
  private readonly spine: THREE.Bone[];
  private readonly pelvis: THREE.Bone;
  /** Chest bone with its bind-pose forward / up in bone space, to read the torso's facing. */
  private readonly chest: { bone: THREE.Bone; forward: THREE.Vector3; up: THREE.Vector3 };
  private readonly rootQuaternion = new THREE.Quaternion();
  private readonly footGoal: Record<Side, THREE.Vector3>;
  /** how far each foot's toes turn out, after the seat's wedge had its say (radians) */
  private readonly toeOut: Record<Side, number> = { l: 0.1, r: 0.1 };
  private readonly stance: Stance = { ...STANCE };
  /** how far forward of the seat's middle the hips sit (metres): far enough for the thighs to clear the seat's front edge */
  private forward = 0;
  /**
   * Each shoe as it stands on the floor, measured from the worn skin round the ankle (metres): how far it reaches
   * behind and ahead of the ankle, to the inside and the outside, and where along it it is widest.
   */
  private readonly shoe: Record<Side, { heel: number; tip: number; inner: number; outer: number; wide: number }> = {
    l: { heel: 0.07, tip: 0.19, inner: 0.05, outer: 0.05, wide: 0.12 },
    r: { heel: 0.07, tip: 0.19, inner: 0.05, outer: 0.05, wide: 0.12 },
  };
  /** the skin the thighs and the feet carry, for measuring how the character sits */
  private legSkin: { mesh: THREE.SkinnedMesh; vertex: number; part: 'thigh' | 'calf_l' | 'calf_r' | 'foot_l' | 'foot_r'; body: boolean; toes?: boolean }[] | null = null;
  /** how thick each leg is at the knee, as worn (metres from the joint to the skin), and at its thickest below it */
  private readonly kneeRadius: Record<Side, number> = { l: 0.06, r: 0.06 };
  private readonly shinRadius: Record<Side, number> = { l: 0.06, r: 0.06 };
  /** how far each knee is held out so that the two do not pass into each other (added to the pole, fed back) */
  private readonly kneeOut: Record<Side, number> = { l: 0, r: 0 };
  /**
   * The heel each shoe stands on: how far the foot is pitched toes-down for the heel tip and the ball to be on the
   * floor together (radians), and how far that lifts the ankle (metres). Measured from the shoe; 0 for a flat shoe.
   */
  private readonly heel: Record<Side, { pitch: number; lift: number }> = { l: { pitch: 0, lift: 0 }, r: { pitch: 0, lift: 0 } };
  /** the front of each foot (the toes' bone), kept flat on the floor whatever the heel does */
  private readonly toeBones: Record<Side, Oriented>;
  /** the leg pose in use: the one asked for, or 'together' where crossed legs do not fit */
  private posed: LegPose = 'apart';
  private warned = false;
  /** the seat's cushion, for checking that crossed legs clear it */
  private cushion: ClipSolid | null = null;
  /** how far apart each knee falls (as `Stance.knees`), and the nearest it comes to the middle (metres), for the pose in use */
  private readonly kneeSpread: Record<Side, number> = { l: 0.5, r: 0.5 };
  private readonly kneeLeast: Record<Side, number> = { l: 0.064, r: 0.064 };
  /** legs crossed: which leg is over the other, and where its knee and its hanging ankle are (seat space) */
  private cross: { top: Side; knee: THREE.Vector3; ankle: THREE.Vector3; ready: boolean } | null = null;
  /** how high the ankles are with the feet flat on the floor (metres) */
  private ankleHeight = 0.07;
  /** how far each shoe is still out of the room it has, after everything was tried (metres; 0 when it fits) */
  private readonly footShort: Record<Side, number> = { l: 0, r: 0 };
  private time = Math.random() * 20;
  private readonly faceLife: FaceLife;
  /** How far the head is from where it would be (seat space, metres): the neck is drawn out by it (neck.ts). */
  readonly neckOut = new THREE.Vector3();
  /** which way the crown points while it is drawn out (world) */
  readonly crown = new THREE.Vector3(0, 1, 0);
  /** what the face is turned to then, if the eyes look at something else (world) */
  facing: THREE.Vector3 | null = null;
  readonly longNeck: LongNeck;

  constructor(
    readonly character: Character,
    readonly seat: SeatLayout,
    stance?: Partial<Stance>,
  ) {
    Object.assign(this.stance, stance);
    if (!stance?.pose) {
      // (what is worn says how the legs are kept)
      let skirt = false;
      character.root.traverse((node) => {
        if ((node as THREE.SkinnedMesh).isSkinnedMesh && node.visible && /skirt|dress|qipao|cheongsam/i.test(node.name)) skirt = true;
      });
      this.stance.pose = skirt ? 'together' : 'apart';
    }
    this.faceLife = new FaceLife(character);
    this.longNeck = new LongNeck(character);
    const { root } = character;
    character.resetPose();
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(this.rootQuaternion);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(this.rootQuaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.rootQuaternion);

    const limb = (upper: string, lower: string, end: string): Limb => {
      const bones = [character.bone(upper), character.bone(lower), character.bone(end)];
      const [p0, p1, p2] = bones.map((bone) => worldPosition(bone, new THREE.Vector3()));
      return { upper: bones[0], lower: bones[1], end: bones[2], upperLength: p0.distanceTo(p1), lowerLength: p1.distanceTo(p2) };
    };
    const oriented = (bone: THREE.Bone, restForward: THREE.Vector3, restUp: THREE.Vector3): Oriented => {
      const inverse = bone.getWorldQuaternion(new THREE.Quaternion()).invert();
      const localForward = restForward.clone().applyQuaternion(inverse);
      const localUp = restUp.clone().applyQuaternion(inverse);
      return { bone, inverseRestBasis: basis(localForward, localUp, new THREE.Quaternion()).invert() };
    };

    this.arms = { l: limb('upperarm_l', 'lowerarm_l', 'hand_l'), r: limb('upperarm_r', 'lowerarm_r', 'hand_r') };
    this.legs = { l: limb('thigh_l', 'calf_l', 'foot_l'), r: limb('thigh_r', 'calf_r', 'foot_r') };
    this.pelvis = character.bone('pelvis');
    this.spine = ['spine_01', 'spine_02', 'spine_03'].map((name) => character.bone(name));
    const chestInverse = this.spine[2].getWorldQuaternion(new THREE.Quaternion()).invert();
    this.chest = { bone: this.spine[2], forward: forward.clone().applyQuaternion(chestInverse), up: up.clone().applyQuaternion(chestInverse) };
    this.head = oriented(character.bone('head'), forward, up);
    this.neck = oriented(character.bone('neck_01'), forward, up);
    for (const name of ['eye_l', 'eye_r']) {
      if (character.bones.has(name)) this.eyes.push(oriented(character.bone(name), forward, up));
    }

    const hands = {} as Record<Side, Oriented>;
    const feet = {} as Record<Side, Oriented>;
    const toeBones = {} as Record<Side, Oriented>;
    for (const side of ['l', 'r'] as const) {
      const hand = character.bone(`hand_${side}`);
      const wrist = worldPosition(hand, new THREE.Vector3());
      const fingersDir = worldPosition(character.bone(`middle_01_${side}`), new THREE.Vector3()).sub(wrist).normalize();
      const toIndex = worldPosition(character.bone(`index_01_${side}`), new THREE.Vector3()).sub(wrist);
      const toPinky = worldPosition(character.bone(`pinky_01_${side}`), new THREE.Vector3()).sub(wrist);
      // in the bind pose the palms face the floor
      const palm = new THREE.Vector3().crossVectors(toIndex, toPinky).normalize();
      if (palm.dot(up) > 0) palm.negate();
      palm.addScaledVector(fingersDir, -palm.dot(fingersDir)).normalize();
      hands[side] = oriented(hand, fingersDir, palm);
      this.handRest[side].copy(character.restQuaternion(hand.name));
      this.lowerRest[side].copy(character.restQuaternion(`lowerarm_${side}`));
      this.bindPalm[side] = { fingers: fingersDir.clone(), palm: palm.clone() };

      for (const finger of [...FINGERS, 'thumb'] as const) {
        const chain = [1, 2, 3].map((n) => character.bone(`${finger}_0${n}_${side}`));
        chain.forEach((bone, i) => {
          const here = worldPosition(bone, new THREE.Vector3());
          const next = i < 2 ? worldPosition(chain[i + 1], new THREE.Vector3()) : here.clone().add(here.clone().sub(worldPosition(chain[i - 1], new THREE.Vector3())));
          const direction = next.sub(here).normalize();
          // fingers fold towards the palm; the thumb folds across it, towards the little finger
          const towards = finger === 'thumb' ? toPinky.clone().sub(toIndex).normalize() : palm;
          const inverse = bone.getWorldQuaternion(new THREE.Quaternion()).invert();
          const axis = new THREE.Vector3().crossVectors(direction, towards).normalize().applyQuaternion(inverse);
          const weight = finger === 'thumb' ? [0.25, 0.3, 0.45][i] : [0.9, 1.1, 0.8][i];
          const rest = character.restQuaternion(bone.name).clone();
          const flatDirection = direction.clone().addScaledVector(palm, -direction.dot(palm)).normalize();
          const splay = i === 0 && finger !== 'thumb' ? Math.atan2(palm.dot(new THREE.Vector3().crossVectors(fingersDir, flatDirection)), fingersDir.dot(flatDirection)) : 0;
          this.fingers[side].push({ bone, rest, axis, weight, thumb: finger === 'thumb', normal: palm.clone().applyQuaternion(inverse), splay });
          if (finger === 'thumb') {
            if (i === 0) this.thumbs[side] = { joints: [], pad: new THREE.Vector3() };
            const press = new THREE.Vector3().crossVectors(palm, direction).normalize().applyQuaternion(inverse);
            this.thumbs[side].joints.push({ bone, rest, across: axis, press });
            if (i === 2) this.thumbs[side].pad.copy(bone.worldToLocal(here.clone().addScaledVector(direction, here.distanceTo(worldPosition(chain[1], new THREE.Vector3())) * 0.55)));
          }
        });
      }
      this.handSize[side] = worldPosition(character.bone(`middle_01_${side}`), new THREE.Vector3()).distanceTo(wrist) / 0.1;

      const foot = character.bone(`foot_${side}`);
      const toes = worldPosition(character.bone(`ball_${side}`), new THREE.Vector3()).sub(worldPosition(foot, new THREE.Vector3()));
      toes.addScaledVector(up, -toes.dot(up)).normalize();
      feet[side] = oriented(foot, toes, up);
      toeBones[side] = oriented(character.bone(`ball_${side}`), toes, up);
    }
    this.hands = hands;
    this.feet = feet;
    this.toeBones = toeBones;
    this.measureSurfaces(up);

    const ankle = worldPosition(this.legs.l.end, new THREE.Vector3()).y - worldPosition(root, new THREE.Vector3()).y;
    const thigh = this.legs.l.upperLength;
    this.ankleHeight = ankle;
    // (a first guess: the feet are placed properly once the skeleton has been posed and the hips are where they sit)
    this.footGoal = {
      l: new THREE.Vector3(0.11, ankle, thigh),
      r: new THREE.Vector3(-0.11, ankle, thigh),
    };

    this.handGoal = { l: this.restHand('l'), r: this.restHand('r') };
    this.hand = { l: cloneGoal(this.handGoal.l), r: cloneGoal(this.handGoal.r) };
    const emptyGrip = (side: Side): Grip => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: this.handSize[side], local: new THREE.Vector3(0.09, side === 'l' ? 0.02 : -0.02, 0.03).multiplyScalar(this.handSize[side]), tilt: 0 });
    this.grip = { l: emptyGrip('l'), r: emptyGrip('r') };
    this.tableCentre.set(0, seat.tableHeight, seat.reach).applyMatrix4(root.matrixWorld);
    this.tableTop = this.tableCentre.y + TABLE_COVER + 0.0005;
    this.gazeGoal.set(0, seat.tableHeight + 0.3, seat.reach).applyMatrix4(root.matrixWorld);
    this.gaze.copy(this.gazeGoal);
    this.headDirection.copy(forward);

    // The skeleton posed once as it sits at rest. First the legs: the hips come forward on the seat until the thighs
    // clear its front edge (short legs slope down to the knees), and the feet are put where this character keeps them.
    this.update(0);
    this.measureFeet();
    this.placeFeet();
    this.update(0);
    this.sitForward();
    // (the knees find their distance)
    for (let pass = 0; pass < 6; pass += 1) this.update(0);
    this.pressSeat();
    // Where the eyes and the shoulders then are says what is within reach and what is in view. The hands' first goals
    // are set again with that known.
    const toSeat = new THREE.Matrix4().copy(root.matrixWorld).invert();
    this.eyePosition(this.seated.eye).applyMatrix4(toSeat);
    for (const side of ['l', 'r'] as const) worldPosition(this.arms[side].upper, this.seated.shoulder[side]).applyMatrix4(toSeat);
    this.measured = true;
    for (const side of ['l', 'r'] as const) {
      this.handGoal[side] = this.restHand(side);
      this.hand[side] = cloneGoal(this.handGoal[side]);
    }
  }

  /**
   * A relaxed hand lying on the table: on the heel of the hand and the fingertips, the knuckles a little off the table
   * and the thumb side a little higher than the other, the fingers loosely curled.
   */
  restHand(side: Side): HandGoal {
    const sign = side === 'l' ? 1 : -1;
    // aimed a little into the table: the table contact brings it to rest on top
    const position = new THREE.Vector3(sign * REST.aside[side], this.seat.tableHeight + 0.012, this.seat.edge + 0.12);
    if (this.measured) {
      // a short arm rests nearer the edge, with the elbow still bent
      const shoulder = this.seated.shoulder[side];
      const reach = this.armLength * REST.reach;
      const forward = Math.sqrt(Math.max(0, reach * reach - (position.x - shoulder.x) ** 2 - (position.y - shoulder.y) ** 2));
      position.z = Math.max(this.seat.edge, Math.min(position.z, shoulder.z + forward));
    }
    if (side === 'r') position.z = Math.max(this.seat.edge, position.z - this.drawnBack);
    return {
      position,
      fingers: new THREE.Vector3(-sign * 0.3, REST.rise, 1).normalize(),
      palm: new THREE.Vector3(-sign * REST.roll, -1, REST.rise).normalize(),
      curl: REST.curl,
      elbow: new THREE.Vector3(sign * 0.75, -1, -0.45),
    };
  }

  /** how much nearer to the edge the right hand rests than it would, for what lies before its fingers (metres) */
  drawnBack = 0;

  /** The chair goes round by so much more (radians): where the head points and what the eyes are on go with it. */
  carry(angle: number): void {
    this.headDirection.applyAxisAngle(UP, angle);
    const at = worldPosition(this.character.root, _a);
    this.gaze.sub(at).applyAxisAngle(UP, angle).add(at);
  }

  /** how far the feet are held off the floor (metres) */
  feetUp = 0;

  /** How this character keeps its legs (any part of it; the rest stays). */
  setStance(stance: Partial<Stance>): void {
    Object.assign(this.stance, stance);
    this.placeFeet();
    // (the knees find their distance)
    for (let pass = 0; pass < 6; pass += 1) this.update(0);
    this.pressSeat();
  }

  /** Where the legs ended up: the stance asked for, and what the seat's room made of it (seat space, metres and radians). */
  legState(): { stance: Stance; pose: LegPose; heel: Puppet['heel']; forward: number; feet: Record<Side, { x: number; z: number; toe: number; short: number; kneeOut: number }>; shoe: Puppet['shoe'] } {
    const foot = (side: Side) => ({ x: this.footGoal[side].x, z: this.footGoal[side].z, toe: this.toeOut[side], short: this.footShort[side], kneeOut: this.kneeOut[side] });
    return { stance: { ...this.stance }, pose: this.posed, heel: this.heel, forward: this.forward, feet: { l: foot('l'), r: foot('r') }, shoe: this.shoe };
  }

  /** The thigh and foot skin, each vertex with the part that moves it. */
  private legSkinOf(): NonNullable<Puppet['legSkin']> {
    if (this.legSkin) return this.legSkin;
    const list: NonNullable<Puppet['legSkin']> = [];
    this.character.root.traverse((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh || !mesh.visible) return;
      const skinIndex = mesh.geometry.getAttribute('skinIndex');
      const skinWeight = mesh.geometry.getAttribute('skinWeight');
      const body = /^body/i.test(mesh.name);
      for (let i = 0; i < skinIndex.count; i += 1) {
        let best = 0;
        for (let k = 1; k < 4; k += 1) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
        const name = mesh.skeleton.bones[skinIndex.getComponent(i, best)].name;
        if (name.startsWith('thigh_')) list.push({ mesh, vertex: i, part: 'thigh', body });
        else if (name === 'calf_l' || name === 'calf_r') list.push({ mesh, vertex: i, part: name, body });
        else if (name === 'foot_l' || name === 'ball_l') list.push({ mesh, vertex: i, part: 'foot_l', body, toes: name === 'ball_l' });
        else if (name === 'foot_r' || name === 'ball_r') list.push({ mesh, vertex: i, part: 'foot_r', body, toes: name === 'ball_r' });
      }
    });
    this.legSkin = list;
    return list;
  }

  /** Measure the shoes as they stand (the skeleton has to be posed). */
  /**
   * Measure the shoes again and put the feet down for them, after what is worn on the feet has changed.
   */
  remeasure(): void {
    this.legSkin = null;
    forgetLegs(this.character.root);
    this.measureFeet();
    this.placeFeet();
    for (let pass = 0; pass < 6; pass += 1) this.update(0);
    this.pressSeat();
  }

  /** The heels the shoes stand on, then the shoes' outline as they stand on them. */
  private measureFeet(): void {
    const root = this.character.root;
    const point = new THREE.Vector3();
    for (const side of ['l', 'r'] as const) Object.assign(this.heel[side], { pitch: 0, lift: 0 });
    this.update(0);
    const toSeat = new THREE.Matrix4().copy(root.matrixWorld).invert();
    for (const side of ['l', 'r'] as const) {
      const sign = side === 'l' ? 1 : -1;
      const ankle = worldPosition(this.legs[side].end, new THREE.Vector3()).applyMatrix4(toSeat);
      const ball = worldPosition(this.character.bone(`ball_${side}`), new THREE.Vector3()).applyMatrix4(toSeat);
      const sin = Math.sin(this.toeOut[side]) * sign;
      const cos = Math.cos(this.toeOut[side]);
      const reach = (ball.x - ankle.x) * sin + (ball.z - ankle.z) * cos;
      // With the foot flat: what the foot's own bone carries (how far along the foot, how high above the ankle), the
      // lowest of what the toes' bone carries, the floor the front of the shoe stands on and the lowest of its back.
      const rigid: number[] = [];
      let toesLow = Infinity;
      let floor = Infinity;
      let low = Infinity;
      for (const { mesh, vertex, part, toes } of this.legSkinOf()) {
        if (part !== `foot_${side}`) continue;
        point.fromBufferAttribute(mesh.geometry.getAttribute('position') as THREE.BufferAttribute, vertex);
        mesh.applyBoneTransform(vertex, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(toSeat);
        const along = (point.x - ankle.x) * sin + (point.z - ankle.z) * cos;
        if (toes) {
          toesLow = Math.min(toesLow, point.y);
          floor = Math.min(floor, point.y);
        } else {
          rigid.push(along, point.y - ankle.y);
          if (along >= reach * 0.6) floor = Math.min(floor, point.y);
          else low = Math.min(low, point.y);
        }
      }
      // A heel reaches below the sole of a flat foot. The foot is pitched about the ankle, toes down, the front of the
      // foot staying flat; the ankle is lifted so that the front of the shoe stays on the floor; the pitch is the one
      // that brings the lowest of the heel to the floor as well.
      // (a sole has its thickness: the shoe stands on the floor, not in it)
      const sunk = Number.isFinite(floor) ? Math.max(0, -Math.min(floor, low)) : 0;
      this.heel[side].lift = Math.min(sunk, 0.04);
      if (!(floor - low > HEEL_LEAST)) continue;
      const settle = (pitch: number): { lift: number; heel: number } => {
        const sinP = Math.sin(pitch);
        const cosP = Math.cos(pitch);
        // (the toes go where the ball of the foot goes)
        let front = toesLow - ankle.y - reach * sinP + (ball.y - ankle.y) * (cosP - 1);
        let rear = Infinity;
        for (let i = 0; i < rigid.length; i += 2) {
          const height = -rigid[i] * sinP + rigid[i + 1] * cosP;
          if (rigid[i] >= reach * 0.6) front = Math.min(front, height);
          else rear = Math.min(rear, height);
        }
        const lift = floor - ankle.y - front;
        return { lift, heel: ankle.y + lift + rear - floor };
      };
      let from = 0;
      let to = 1.1;
      for (let pass = 0; pass < 24; pass += 1) {
        const middle = (from + to) / 2;
        if (settle(middle).heel < 0) from = middle;
        else to = middle;
      }
      Object.assign(this.heel[side], { pitch: to, lift: settle(to).lift + Math.min(Math.max(0, -floor), 0.04) });
    }
    this.update(0);
    this.measureShoes();
  }

  private measureShoes(): void {
    const root = this.character.root;
    const toSeat = _m.copy(root.matrixWorld).invert();
    const point = new THREE.Vector3();
    for (const side of ['l', 'r'] as const) {
      const sign = side === 'l' ? 1 : -1;
      const ankle = worldPosition(this.legs[side].end, new THREE.Vector3()).applyMatrix4(toSeat);
      const sin = Math.sin(this.toeOut[side]) * sign;
      const cos = Math.cos(this.toeOut[side]);
      const shoe = { heel: 0, tip: 0, inner: 0, outer: 0, wide: 0 };
      for (const { mesh, vertex, part } of this.legSkinOf()) {
        if (part !== `foot_${side}`) continue;
        point.fromBufferAttribute(mesh.geometry.getAttribute('position') as THREE.BufferAttribute, vertex);
        mesh.applyBoneTransform(vertex, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(toSeat).sub(ankle);
        // along the foot, and across it towards the outside
        const along = point.x * sin + point.z * cos;
        const across = (point.x * cos - point.z * sin) * sign;
        shoe.heel = Math.max(shoe.heel, -along);
        shoe.tip = Math.max(shoe.tip, along);
        shoe.inner = Math.max(shoe.inner, -across);
        if (across > shoe.outer) {
          shoe.outer = across;
          shoe.wide = along;
        }
      }
      if (shoe.tip > 0.05) this.shoe[side] = shoe;

      // the knee: the widest the leg is round the top of the shin
      const lower = this.legs[side].lower;
      const inverse = _m2.copy(lower.matrixWorld).invert();
      const length = this.legs[side].lowerLength;
      let radius = 0;
      let widest = 0;
      for (const { mesh, vertex, part } of this.legSkinOf()) {
        if (part !== `calf_${side}`) continue;
        point.fromBufferAttribute(mesh.geometry.getAttribute('position') as THREE.BufferAttribute, vertex);
        mesh.applyBoneTransform(vertex, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse);
        // (bones run along their own y)
        if (point.y < length * 0.2) radius = Math.max(radius, Math.hypot(point.x, point.z));
        else if (point.y < length) widest = Math.max(widest, Math.hypot(point.x, point.z));
      }
      if (radius > 0.03) this.kneeRadius[side] = Math.min(radius, 0.09);
      if (widest > 0.03) this.shinRadius[side] = Math.min(widest, 0.1);
    }
  }

  /**
   * Put the feet down for the stance: ankles under the knees or as far from there as the stance says, the shoes
   * clear of the chair's base behind, of the middle of the table ahead, of each other, and inside the seat's wedge of
   * floor. A shoe that does not fit is first drawn back towards the chair (a foot tucked under), then turned
   * straight, then brought in towards the other foot.
   */
  private placeFeet(): void {
    const { seat, stance } = this;
    const root = this.character.root;
    const toSeat = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const hip = worldPosition(this.legs.l.upper, _a).applyMatrix4(toSeat);
    const ankle = this.ankleHeight;
    const { upperLength: thigh, lowerLength: shin } = this.legs.l;
    // straight under the knee, with the shin upright
    const rise = hip.y - ankle - shin;
    const upright = hip.z + Math.sqrt(Math.max(0.01, thigh * thigh - rise * rise));
    const keep = seat.keep ?? 0.045;
    const middle = seat.toe ?? 0.14;
    const signOf = (side: Side): number => (side === 'l' ? 1 : -1);
    const back = (side: Side): number => (seat.heel?.[side] ?? (side === 'l' ? 0.2 : 0.3)) + this.shoe[side].heel;
    // how far a point of the floor is out of the seat's room: past the wedge's edges, or too near the middle of the table
    const outside = (px: number, pz: number): number => {
      const depth = seat.reach - pz;
      let worst = middle - Math.hypot(px, depth);
      for (const edge of ['l', 'r'] as const) {
        const half = seat.sector?.[edge] ?? 0.66;
        worst = Math.max(worst, keep - (depth * Math.tan(half) - (edge === 'l' ? px : -px)) * Math.cos(half));
      }
      return worst;
    };
    // how far a shoe is out of bounds, standing at (x, z) with its toes turned out by `toe`
    const out = (side: Side, x: number, z: number, toe: number): number => {
      const sign = signOf(side);
      const shoe = this.shoe[side];
      const sin = Math.sin(toe) * sign;
      const cos = Math.cos(toe);
      let worst = 0;
      // its outline: heel, widest place and toe cap, on the outside and the inside
      for (const [along, across] of [
        [-shoe.heel, shoe.outer * 0.7],
        [shoe.wide, shoe.outer],
        [shoe.tip, shoe.outer * 0.45],
        [-shoe.heel, -shoe.inner * 0.7],
        [shoe.wide, -shoe.inner],
        [shoe.tip, -shoe.inner * 0.45],
      ]) {
        worst = Math.max(worst, outside(x + along * sin + across * cos * sign, z + along * cos - across * sin * sign));
      }
      return worst;
    };
    this.cross = null;
    // which side the feet are set to, or the upper leg hangs on: as asked, or where the seat has more room
    const to = stance.aside !== 0 ? Math.sign(stance.aside) : (seat.sector?.l ?? 0) >= (seat.sector?.r ?? 0) ? 1 : -1;

    const together = (): void => {
      // knees and ankles together, the feet side by side and a little to one side; what does not fit is drawn back
      // towards the chair, then brought back under the knees
      // (as near each other as the shoes and what is worn on the shins allow)
      const width = Math.max(this.shoe.l.inner, this.shoe.r.inner, this.shinRadius.l, this.shinRadius.r) + 0.005;
      const stagger = clamp(stance.stagger, -0.03, 0.03);
      const least = Math.max(back('l'), back('r')) + Math.abs(stagger) / 2;
      const tucked = Math.max(least, upright - FOOT_TUCK);
      let aside = to * Math.max(Math.abs(stance.aside), 0.045);
      let z = Math.max(least, upright + stance.ahead - 0.02);
      let toe = clamp(stance.toe, 0, 0.06);
      const worst = (): number => Math.max(out('l', width + aside, z + stagger / 2, toe), out('r', -width + aside, z - stagger / 2, toe));
      const steps = [
        () => (z > tucked ? ((z = Math.max(tucked, z - 0.006)), true) : false),
        () => (toe > 0 ? ((toe = Math.max(0, toe - 0.03)), true) : false),
        () => (aside !== 0 ? ((aside = Math.sign(aside) * Math.max(0, Math.abs(aside) - 0.005)), true) : false),
      ];
      for (let pass = 0; pass < 120 && worst() > 0; pass += 1) {
        if (steps[pass % 3]() || steps[(pass + 1) % 3]() || steps[(pass + 2) % 3]()) continue;
        if (z <= least) break;
        z = Math.max(least, z - 0.006);
      }
      this.footGoal.l.set(width + aside, ankle, z + stagger / 2);
      this.footGoal.r.set(-width + aside, ankle, z - stagger / 2);
      for (const side of ['l', 'r'] as const) {
        this.toeOut[side] = toe;
        this.footShort[side] = Math.max(0, worst());
        this.kneeSpread[side] = 0.1;
        this.kneeLeast[side] = this.kneeRadius[side] + 0.004;
      }
    };

    const crossed = (to: number): boolean => {
      // the lower leg: its foot flat, just its own side of the middle, the knee drawn in under the other thigh
      const low: Side = to > 0 ? 'l' : 'r';
      const top: Side = low === 'l' ? 'r' : 'l';
      const z = Math.max(back(low), upright + stance.ahead - 0.02);
      this.footGoal[low].set(to * 0.005, ankle, z);
      this.toeOut[low] = 0.04;
      this.kneeSpread[low] = 0;
      this.kneeLeast[low] = -0.03;
      this.footShort[low] = Math.max(0, out(low, this.footGoal[low].x, z, 0.04));
      // (posed once with the upper leg still down, to see where the lower knee comes to)
      this.footGoal[top].set(-to * 0.12, ankle, Math.max(back(top), upright));
      this.kneeSpread[top] = 0.5;
      this.kneeLeast[top] = this.kneeRadius[top] + 0.004;
      for (let pass = 0; pass < 6; pass += 1) this.update(0);
      toSeat.copy(root.matrixWorld).invert();
      const hipLow = worldPosition(this.legs[low].upper, new THREE.Vector3()).applyMatrix4(toSeat);
      const kneeLow = worldPosition(this.legs[low].lower, new THREE.Vector3()).applyMatrix4(toSeat);
      const hipTop = worldPosition(this.legs[top].upper, new THREE.Vector3()).applyMatrix4(toSeat);
      // the upper knee: past the lower knee on its far side, lying on the lower thigh a little behind its knee
      // (far enough past for the hanging shin to clear the lower knee, by the thicker of knee and shin as they are worn)
      const thick = (side: Side): number => Math.max(this.kneeRadius[side], this.shinRadius[side] * 0.95);
      const knee = new THREE.Vector3(kneeLow.x + to * (thick(low) + thick(top)) * CROSS.past, 0, kneeLow.z - 0.05);
      const length = this.legs[top].upperLength;
      for (let pass = 0; pass < 4; pass += 1) {
        const along = clamp((knee.z - hipLow.z) / Math.max(0.05, kneeLow.z - hipLow.z), 0, 1);
        knee.y = hipLow.y + (kneeLow.y - hipLow.y) * along + (this.kneeRadius[low] * 1.1 + this.kneeRadius[top]) * CROSS.rest;
        // (long legs: the upper knee stays under the table top, pressed further into the thigh it lies on)
        knee.y = Math.min(knee.y, seat.tableHeight - 0.03 - this.kneeRadius[top] * 1.2);
        const dx = knee.x - hipTop.x;
        const dy = knee.y - hipTop.y;
        knee.z = hipTop.z + Math.sqrt(Math.max(0.01, length * length - dx * dx - dy * dy));
      }
      // its shin hangs past the lower knee, forward and a little to the far side: less to the side where the seat has no room
      const reach = this.legs[top].lowerLength;
      const hang = new THREE.Vector3();
      const foot = new THREE.Vector3();
      let slant = CROSS.slant;
      let forward = CROSS.forward;
      for (let pass = 0; pass < 30; pass += 1) {
        hang.set(to * slant, -0.82, forward).normalize();
        foot.copy(knee).addScaledVector(hang, reach);
        // (the toes hang on from the ankle, forward and down)
        const tipX = foot.x + to * 0.03 + to * slant * this.shoe[top].tip * 0.5;
        const tipZ = foot.z + this.shoe[top].tip * 0.8;
        this.footShort[top] = Math.max(0, outside(tipX + to * this.shoe[top].outer, tipZ), outside(foot.x + to * this.shoe[top].outer, foot.z));
        if (this.footShort[top] <= 0) break;
        // (out of the seat's room: the shin hangs straighter, first less to the side, then less forward)
        if (slant > 0.04) slant = Math.max(0.04, slant - 0.03);
        else if (forward > 0.08) forward = Math.max(0.08, forward - 0.04);
        else break;
      }
      this.toeOut[top] = 0;
      this.cross = { top, knee, ankle: foot, ready: true };
      // the rule: it is kept only where it is clean: the hanging foot inside the seat's room, and no part of either leg
      // in the other, in the chair or in the table
      if (this.footShort[top] > 0.005 || this.footShort[low] > 0.005) return false;
      for (let pass = 0; pass < 6; pass += 1) this.update(0);
      root.updateMatrixWorld(true);
      if (!this.cushion) {
        const object = new THREE.Object3D();
        object.position.set(0, seat.seatHeight - 0.035, -0.02);
        root.add(object);
        this.cushion = { name: 'cushion', object, half: new THREE.Vector3(0.232, 0.035, (seat.seatFront ?? 0.2) + 0.022), seat: true };
      }
      this.cushion.object.updateWorldMatrix(true, false);
      const table = { height: seat.tableHeight, thickness: 0.012, radius: seat.reach - seat.edge };
      return !findClipping([root], [], [table], [this.cushion]).some((hit) => /thigh|calf|foot/.test(hit.bone) && hit.depth > CROSS.clean);
    };

    if (stance.pose === 'together') {
      together();
      this.posed = 'together';
      return;
    }
    if (stance.pose === 'crossed') {
      // (towards the side with more room first, then the other)
      if (crossed(to) || crossed(-to)) {
        this.posed = 'crossed';
        return;
      }
      this.cross = null;
      if (!this.warned) {
        this.warned = true;
        console.info(`[stage] ${this.character.root.name || 'a character'}: crossed legs do not fit at this seat, sitting with the knees together`);
      }
      together();
      this.posed = 'together';
      return;
    }
    this.posed = 'apart';

    for (const side of ['l', 'r'] as const) {
      const sign = signOf(side);
      const shoe = this.shoe[side];
      let x = sign * stance.width + stance.aside;
      let z = Math.max(back(side), upright + stance.ahead + sign * stance.stagger * 0.5);
      let toe = stance.toe;
      // the other foot's side of the middle is not this foot's: the inside of the shoe stays on its own side
      const least = shoe.inner + 0.012;
      const tucked = Math.max(back(side), Math.min(z, upright - FOOT_TUCK));
      // (a little of each in turn, so no one of them is used up while the others are untouched)
      const steps = [
        () => (z > tucked ? ((z = Math.max(tucked, z - 0.006)), true) : false),
        () => (toe > 0 ? ((toe = Math.max(0, toe - 0.03)), true) : false),
        () => (sign * x > least ? ((x = sign * Math.max(least, sign * x - 0.004)), true) : false),
      ];
      for (let pass = 0; pass < 120 && out(side, x, z, toe) > 0; pass += 1) {
        if (steps[pass % 3]() || steps[(pass + 1) % 3]() || steps[(pass + 2) % 3]()) continue;
        if (z <= back(side)) break;
        z = Math.max(back(side), z - 0.006);
      }
      this.footGoal[side].set(x, ankle, z);
      this.toeOut[side] = toe;
      this.footShort[side] = Math.max(0, out(side, x, z, toe));
      this.kneeSpread[side] = stance.knees;
      this.kneeLeast[side] = this.kneeRadius[side] + 0.004;
    }
    // the two shoes side by side: each on its own side of the line between them
    const gap = this.footGoal.l.x - this.shoe.l.inner - (this.footGoal.r.x + this.shoe.r.inner);
    if (gap < 0.012 && Math.abs(this.footGoal.l.z - this.footGoal.r.z) < this.shoe.l.heel + this.shoe.l.tip) {
      this.footGoal.l.x += (0.012 - gap) / 2;
      this.footGoal.r.x -= (0.012 - gap) / 2;
    }
  }

  /** how long the last pressing of the seat took (milliseconds), for the bench */
  pressTime = 0;

  /**
   * What is under the thighs is pressed flat on the seat. Clothes are cut for standing: with the thighs level, the
   * seat of a pair of trousers or the back of a skirt hangs centimetres below the leg, through the cushion and out
   * under its front edge. Inside the seat's outline nothing stays below the level the cushion gives way to; past the
   * front edge it is let down again over a few centimetres, like cloth over an edge. Done once, on the points of the
   * body and of what is worn, with the character sitting as it will.
   */
  private pressSeat(): void {
    const started = performance.now();
    const { seat } = this;
    const root = this.character.root;
    root.updateMatrixWorld(true);
    const toSeat = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const level = seat.seatHeight - SEAT_PRESS;
    const front = seat.seatFront ?? 0.2;
    const point = new THREE.Vector3();
    const rest = new THREE.Vector3();
    const blend = new THREE.Matrix4();
    const scratch = new THREE.Matrix4();
    root.traverse((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh || !mesh.visible) return;
      const position = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const skinIndex = mesh.geometry.getAttribute('skinIndex');
      const skinWeight = mesh.geometry.getAttribute('skinWeight');
      const bones = mesh.skeleton.bones;
      // (where a point is and how it moves is the blend of what its bones do to it, as the skinning does it)
      const before = new THREE.Matrix4().copy(toSeat).multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse);
      const carried: (THREE.Matrix4 | undefined)[] = [];
      const carry = (index: number): THREE.Matrix4 =>
        (carried[index] ??= new THREE.Matrix4().copy(before).multiply(bones[index].matrixWorld).multiply(mesh.skeleton.boneInverses[index]).multiply(mesh.bindMatrix));
      let changed = false;
      for (let i = 0; i < position.count; i += 1) {
        const out = blend.elements;
        out.fill(0);
        let total = 0;
        for (let k = 0; k < 4; k += 1) {
          const weight = skinWeight.getComponent(i, k);
          if (!(weight > 0)) continue;
          const from = carry(skinIndex.getComponent(i, k)).elements;
          for (let e = 0; e < 16; e += 1) out[e] += from[e] * weight;
          total += weight;
        }
        if (!(total > 0)) continue;
        if (Math.abs(total - 1) > 1e-4) blend.multiplyScalar(1 / total);
        rest.fromBufferAttribute(position, i);
        point.copy(rest).applyMatrix4(blend);
        if (point.y >= level || point.y < level - 0.14 || Math.abs(point.x) > 0.24 || point.z < -0.24 || point.z > front + SEAT_DRAPE) continue;
        const share = (point.z <= front ? 1 : 1 - (point.z - front) / SEAT_DRAPE) * clamp((0.24 - Math.abs(point.x)) / 0.03, 0, 1);
        if (!(share > 0)) continue;
        point.y += (level - point.y) * share;
        point.applyMatrix4(scratch.copy(blend).invert());
        position.setXYZ(i, point.x, point.y, point.z);
        changed = true;
      }
      if (changed) position.needsUpdate = true;
    });
    forgetLegs(root);
    this.pressTime = performance.now() - started;
  }

  /**
   * Sit far enough forward that the thighs clear the seat's front edge. A thigh that slopes down to a low knee would
   * otherwise pass through the cushion there; a short person sits nearer the edge of a chair for the same reason.
   * Measured on the thighs themselves (not on what is worn over them), with the cushion allowed to give a little.
   */
  private sitForward(): void {
    const { seat } = this;
    const root = this.character.root;
    const front = seat.seatFront ?? 0.2;
    const skin = this.legSkinOf().filter((item) => item.part === 'thigh');
    const thighs = skin.some((item) => item.body) ? skin.filter((item) => item.body) : skin;
    const point = new THREE.Vector3();
    for (let pass = 0; pass < 5; pass += 1) {
      const toSeat = _m.copy(root.matrixWorld).invert();
      // the lowest the thighs come over the last few centimetres of the seat
      let low = Infinity;
      for (const { mesh, vertex } of thighs) {
        point.fromBufferAttribute(mesh.geometry.getAttribute('position') as THREE.BufferAttribute, vertex);
        mesh.applyBoneTransform(vertex, point).applyMatrix4(mesh.matrixWorld).applyMatrix4(toSeat);
        if (point.z > front - 0.05 && point.z < front && point.y < low) low = point.y;
      }
      const sink = seat.seatHeight - SEAT_GIVE - low;
      if (!(sink > 0.001)) break;
      const hip = worldPosition(this.legs.l.upper, _a).applyMatrix4(toSeat);
      const knee = worldPosition(this.legs.l.lower, _b).applyMatrix4(toSeat);
      const slope = (hip.y - knee.y) / Math.max(0.05, knee.z - hip.z);
      if (slope < 0.05) break;
      const before = this.forward;
      this.forward = Math.min(SEAT_FORWARD, before + sink / slope);
      if (this.forward - before < 0.001) break;
      this.update(0);
      this.placeFeet();
      this.update(0);
    }
  }

  /** How far their hair hangs down below the eyes as they sit now (metres; measured once). */
  hairHangs(): number {
    if (this.hangs >= 0) return this.hangs;
    const point = new THREE.Vector3();
    const eyes = this.eyePosition(new THREE.Vector3());
    let lowest = eyes.y;
    this.character.root.traverse((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh || !mesh.name.startsWith('Hair')) return;
      const at = mesh.geometry.getAttribute('position');
      for (let i = 0; i < at.count; i += Math.max(1, Math.floor(at.count / 600))) {
        mesh.localToWorld(mesh.applyBoneTransform(i, point.fromBufferAttribute(at, i)));
        lowest = Math.min(lowest, point.y);
      }
    });
    return (this.hangs = eyes.y - lowest);
  }
  private hangs = -1;

  /** Seated eye height above the floor, for placing a first-person camera. */
  eyePosition(out: THREE.Vector3): THREE.Vector3 {
    if (this.eyes.length === 2) {
      return out.setFromMatrixPosition(this.eyes[0].bone.matrixWorld).add(_a.setFromMatrixPosition(this.eyes[1].bone.matrixWorld)).multiplyScalar(0.5);
    }
    return out.setFromMatrixPosition(this.head.bone.matrixWorld);
  }

  /** where the lips are, in the head bone's space (measured once: the skin that a pucker moves most) */
  private lips: THREE.Vector3 | null = null;
  /** The front of the lips (world), wherever the head is. */
  mouthPosition(out: THREE.Vector3): THREE.Vector3 {
    const head = this.head.bone;
    if (!this.lips) {
      const found = new THREE.Vector3();
      let weight = 0;
      for (const mesh of this.character.meshes) {
        const key = mesh.morphTargetDictionary?.mouthPucker ?? mesh.morphTargetDictionary?.mouthFunnel;
        const moves = key === undefined ? undefined : mesh.geometry.morphAttributes.position?.[key];
        if (!moves || weight) continue;
        const points = skinnedPositions(mesh);
        const length = (i: number): number => Math.hypot(moves.getX(i), moves.getY(i), moves.getZ(i));
        let most = 0;
        for (let i = 0; i < moves.count; i += 1) most = Math.max(most, length(i));
        for (let i = 0; i < moves.count; i += 1) {
          if (length(i) < most * 0.55) continue;
          found.x += points[i * 3];
          found.y += points[i * 3 + 1];
          found.z += points[i * 3 + 2];
          weight += 1;
        }
      }
      if (weight) found.multiplyScalar(1 / weight);
      // (no such shape: a hand's breadth under the eyes)
      else this.eyePosition(found).add(_a.set(0, -0.066, 0.012).applyQuaternion(this.rootQuaternion));
      this.lips = head.worldToLocal(found);
    }
    return out.copy(this.lips).applyMatrix4(head.matrixWorld);
  }

  /** Contact solver state for one hand, for checks and tuning. */
  contactState(side: Side): Record<string, number | number[] | string> {
    return { carrier: this.carrier[side], thumbFlex: this.thumbFlex[side], thumbRaise: this.thumbRaise[side], thumbTwist: this.thumbTwist[side], lift: this.lift[side], open: [...this.open[side]], thumbLift: this.thumbLift[side], droop: this.droop[side], press: this.press[side], holding: this.holdBlend[side], tilt: this.grip[side].tilt, wrap: [...this.wrap[side]], hook: [...this.hook[side]], base: this.base[side], lowest: [...this.lowestSeen[side]] };
  }

  /**
   * Where the grip point of a held thing sits against the wrist, in palm space
   * (along the fingers, to the thumb side, out of the palm), and the angle of
   * the thing against the palm. Measured once per grip shape by closing the
   * hand on the thing, so a hand can be sent to where the thing has to be.
   */
  gripOffset(side: Side, hold: Hold, flat = 0): { local: THREE.Vector3; tilt: number } {
    const key = `${side}:${hold.shape.name}:${flat}`;
    let found = this.offsets.get(key);
    if (!found) {
      const grip = this.grip[side];
      const keep = { hold: this.hold[side], blend: this.holdBlend[side], press: this.press[side], fold: this.thumbFlex[side], raise: this.thumbRaise[side], twist: this.thumbTwist[side], wrap: [...this.wrap[side]], hook: [...this.hook[side]], tilt: this.tilt[side], shape: this.shape[side], base: this.base[side], local: grip.local.clone(), solved: grip.tilt, flat: this.flat[side], round: this.rounding[side], pointed: this.pointed[side] };
      // (this is kept for good: a hand that has just let go of a can, or points, has to be measured like any other)
      this.rounding[side] = null;
      this.pointed[side] = 0;
      this.hold[side] = hold;
      this.holdBlend[side] = 1;
      this.shape[side] = hold.shape;
      this.flat[side] = flat;
      this.wrap[side].fill(hold.shape.curl + (hold.shape.flatCurl - hold.shape.curl) * flat);
      this.hook[side] = [0, 0, 0, 0];
      for (let pass = 0; pass < 30; pass += 1) {
        this.poseArm(side, 0);
        this.solveGrip(side, 0);
      }
      found = { local: grip.local.clone(), tilt: grip.tilt };
      this.offsets.set(key, found);
      this.hold[side] = keep.hold;
      this.holdBlend[side] = keep.blend;
      this.press[side] = keep.press;
      this.thumbFlex[side] = keep.fold;
      this.thumbRaise[side] = keep.raise;
      this.thumbTwist[side] = keep.twist;
      this.wrap[side] = keep.wrap;
      this.hook[side] = keep.hook;
      this.tilt[side] = keep.tilt;
      this.flat[side] = keep.flat;
      this.shape[side] = keep.shape;
      this.rounding[side] = keep.round;
      this.pointed[side] = keep.pointed;
      this.base[side] = keep.base;
      grip.local.copy(keep.local);
      grip.tilt = keep.solved;
    }
    return found;
  }

  /**
   * Where the middle of a round thing of this radius is against the wrist when this hand is round it: along the fingers
   * and out of the palm (metres). The thing lies on the skin of the palm, measured.
   */
  roundOffset(side: Side, radius: number): { along: number; out: number } {
    const size = this.handSize[side];
    const along = (ROUND.along + ROUND.thicker * Math.max(0, radius - 0.026)) * size;
    const key = `${side}:${Math.round(radius * 2000)}`;
    let rise = this.palmRise.get(key);
    if (rise === undefined) {
      rise = 0;
      const point = new THREE.Vector3();
      const { bone, inverseRestBasis } = this.hands[side];
      for (const surface of this.surfaces[side]) {
        if (surface.bone !== bone) continue;
        // (the hand's own space to the palm's: along the fingers, out of the palm, and across)
        for (const index of surface.palm) {
          point.copy(surface.points[index]).applyQuaternion(inverseRestBasis);
          const off = point.x - along;
          if (Math.abs(off) >= radius * 0.9) continue;
          rise = Math.max(rise, point.y + Math.sqrt(radius * radius - off * off) - radius);
        }
      }
      this.palmRise.set(key, rise);
    }
    // (the web of the thumb swells between the measured points)
    return { along, out: rise + ROUND.web + radius };
  }

  /**
   * The hand goal that has this hand round a thing: `middle` the point of its axis the hand is at, `up` the way its own
   * up goes, `fingers` the way the fingers go past it (made square to `up`). Seat space.
   */
  roundGoal(side: Side, radius: number, middle: THREE.Vector3, up: THREE.Vector3, fingers: THREE.Vector3, elbow: THREE.Vector3): HandGoal {
    const u = up.clone().normalize();
    const f = fingers.clone().addScaledVector(u, -fingers.dot(u)).normalize();
    const palm = new THREE.Vector3().crossVectors(u, f).multiplyScalar(side === 'r' ? 1 : -1);
    const { along, out } = this.roundOffset(side, radius);
    return { position: middle.clone().addScaledVector(f, -along).addScaledVector(palm, -out), fingers: f, palm, curl: 0.1, elbow };
  }

  /** Forget the measured grips, after the grip shapes were changed. */
  forgetGrips(): void {
    this.offsets.clear();
    this.palmRise.clear();
  }

  /** World positions of the wrist, every finger joint and an estimated fingertip, for clearance checks. */
  handPoints(side: Side): { name: string; position: THREE.Vector3 }[] {
    const points = [{ name: 'wrist', position: worldPosition(this.hands[side].bone, new THREE.Vector3()) }];
    const joints = this.fingers[side];
    for (let i = 0; i < joints.length; i += 3) {
      const chain = joints.slice(i, i + 3).map((joint) => worldPosition(joint.bone, new THREE.Vector3()));
      const name = joints[i].bone.name.replace(/_01_[lr]$/, '');
      chain.forEach((position, n) => points.push({ name: `${name}${n + 1}`, position }));
      points.push({ name: `${name}_tip`, position: chain[2].clone().add(chain[2].clone().sub(chain[1]).multiplyScalar(0.85)) });
    }
    return points;
  }

  /** World transform of a held object: origin in the palm, x along the fingers, z out of the palm. */
  palmFrame(side: Side, position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    const goal = this.hand[side];
    _a.copy(goal.fingers).applyQuaternion(this.rootQuaternion);
    _b.copy(goal.palm).applyQuaternion(this.rootQuaternion);
    _x.copy(_a).normalize();
    _y.crossVectors(_b, _x).normalize();
    _z.crossVectors(_x, _y);
    quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    worldPosition(this.hands[side].bone, position);
  }

  update(dt: number): void {
    const { character } = this;
    const { root } = character;
    this.time += dt;
    const t = this.time;

    // ---- ease the goals
    for (const side of ['l', 'r'] as const) {
      const k = approach(this.handRate[side], dt);
      const now = this.hand[side];
      const goal = this.handGoal[side];
      const fromY = now.position.y;
      const fromZ = now.position.z;
      now.position.lerp(goal.position, k);
      // between "below the table" and "over it" the edge is in the way: come up in front of it, then go in
      const clear = this.seat.tableHeight + 0.035;
      const lip = this.seat.edge - 0.2;
      // (a goal over the table can itself be lower than that: a hand whose wrist would be in the table is held up by
      // the table once it is over it, so the way in is over the edge whatever height the goal asks for)
      const over = goal.position.z > lip + 0.004;
      if (!over) this.entering[side] = false;
      if (fromY < clear && fromZ <= lip + 0.004) {
        if (over) {
          now.position.y = fromY + (Math.max(goal.position.y, clear + 0.01) - fromY) * k;
          this.entering[side] = true;
        }
        if (now.position.y < clear) now.position.z = Math.min(now.position.z, lip);
      } else if (this.entering[side]) {
        // High enough: in over the edge at that height, and down only when nearly there. The fingers hang lower than
        // the wrist, and swept in low they would scrape the table faster than they can open out of its way.
        if (goal.position.z - now.position.z > 0.03) now.position.y = Math.max(now.position.y, clear);
        else this.entering[side] = false;
      } else if (fromY >= clear - 1e-4 && goal.position.y < this.seat.tableHeight - 0.03 && now.position.z > lip + 0.004) {
        now.position.y = Math.max(now.position.y, clear);
      }
      now.fingers.lerp(goal.fingers, k).normalize();
      now.palm.lerp(goal.palm, k).normalize();
      now.elbow.lerp(goal.elbow, k);
      now.curl += (goal.curl - now.curl) * k;
      const hold = this.hold[side];
      if (hold) {
        // a hand that starts to hold takes the shape at once; one that is holding changes it smoothly
        const starting = this.holdBlend[side] < 0.02;
        if (hold.shape !== this.shape[side]) {
          this.shape[side] = hold.shape;
          this.wrap[side].fill(hold.shape.curl);
          this.hook[side].fill(0);
          this.thumbRaise[side] = 0;
        }
        if (starting) {
          this.thumbRaise[side] = this.thumbTwist[side] = 0;
          this.hook[side].fill(0);
        }
        this.flat[side] = starting ? this.flatten[side] : this.flat[side] + (this.flatten[side] - this.flat[side]) * approach(10, dt);
        // the carrying fingers take the curl the shape asks for; a fingertip that carries finds its own (see solveGrip)
        const curl = hold.shape.curl + (hold.shape.flatCurl - hold.shape.curl) * this.flat[side];
        for (let finger = 0; finger < (hold.shape.tip ? 0 : hold.shape.carry); finger += 1) {
          this.wrap[side][finger] = starting ? curl : this.wrap[side][finger] + (curl - this.wrap[side][finger]) * approach(12, dt);
        }
      }
      const around = this.round[side];
      if (around) {
        if (!this.rounding[side] || this.holdBlend[side] < 0.02) this.rolled[side].fill(0.25);
        this.rounding[side] = around;
      } else if (hold || this.holdBlend[side] < 0.02) this.rounding[side] = null;
      this.holdBlend[side] += ((hold === null && !around ? 0 : 1) - this.holdBlend[side]) * approach(14, dt);
      this.pointed[side] += (this.pointing[side] - this.pointed[side]) * approach(12, dt);
    }
    const kt = approach(this.torsoRate, dt);
    this.torso.lean += (this.torsoGoal.lean - this.torso.lean) * kt;
    this.torso.twist += (this.torsoGoal.twist - this.torso.twist) * kt;
    this.torso.tilt += (this.torsoGoal.tilt - this.torso.tilt) * kt;
    this.torso.sink += (this.torsoGoal.sink - this.torso.sink) * kt;
    this.gaze.lerp(this.gazeGoal, approach(16, dt));

    // ---- what lies on the table this frame
    this.lying.length = 0;
    for (const thing of this.things) {
      thing.object.updateWorldMatrix(true, false);
      const at = new THREE.Vector3().copy(thing.centre).applyMatrix4(thing.object.matrixWorld);
      this.lying.push({ inverse: new THREE.Matrix4().copy(thing.object.matrixWorld).invert(), centre: thing.centre, half: thing.half, top: at.y + thing.half.z, at });
    }

    // ---- rebuild the pose from the bind pose
    character.resetPose();
    root.updateWorldMatrix(true, false);
    root.getWorldQuaternion(this.rootQuaternion);
    // (while the character is being measured it sits still, so that what is measured is the same every time)
    const breath = this.measured ? Math.sin(t * 1.5) : 0;
    const sway = this.measured ? Math.sin(t * 0.31) * 0.012 + Math.sin(t * 0.83) * 0.006 : 0;

    // hips on the seat, spine above them; the chest stops at the table instead of sinking into it
    // (only while it faces the table: turned away with the chair, leaning back takes nothing out of the glass, and a wide
    // costume whose side came in under the glass laid the whole body flat)
    _facing.set(0, 0, 1).applyQuaternion(this.rootQuaternion).setY(0);
    _toTable.setFromMatrixPosition(root.matrixWorld).sub(this.tableCentre).negate().setY(0);
    const facing = _facing.dot(_toTable) > 0.7 * _facing.length() * _toTable.length();
    for (let pass = 0; pass < 3; pass += 1) {
      this.poseTorso(sway, breath);
      let lowest = 1;
      if (facing) for (const surface of this.torsoSurfaces) {
        for (let i = 0; i < surface.points.length; i += 1) lowest = Math.min(lowest, this.aboveTable(skinPoint(surface, i, _p)));
      }
      const before = this.leanBack;
      this.leanBack = clamp(before - clamp(lowest, -0.06, 0.02) * 2.5, 0, 1.4);
      if (Math.abs(this.leanBack - before) < 0.002) break;
    }

    // legs, feet flat on the floor
    for (const side of ['l', 'r'] as const) {
      const sign = side === 'l' ? 1 : -1;
      const cross = this.cross;
      if (cross?.ready && cross.top === side) {
        // the leg that lies over the other: its knee on the other thigh, its shin and foot hanging
        const target = _a.copy(cross.ankle).applyMatrix4(root.matrixWorld);
        const hipAt = worldPosition(this.legs[side].upper, _e);
        const pole = _b.copy(cross.knee).applyMatrix4(root.matrixWorld).sub(hipAt.add(target).multiplyScalar(0.5));
        this.solve(this.legs[side], target, pole);
        this.kneeOut[side] = 0;
        // a foot that hangs lets its toes drop: forward of the shin, turned down towards the line of the shin
        const down = worldPosition(this.legs[side].end, _e).sub(worldPosition(this.legs[side].lower, _f)).normalize();
        // (in a heeled shoe the foot is pitched that far already, and hangs a little further)
        const pitch = this.heel[side].pitch;
        const droop = Math.max(CROSS.droop, pitch + 0.1);
        _c.set(-sign * 0.2, 0, 1).applyQuaternion(this.rootQuaternion);
        _c.addScaledVector(down, -_c.dot(down)).normalize();
        _d.copy(_c).multiplyScalar(Math.sin(droop)).addScaledVector(down, -Math.cos(droop));
        _c.multiplyScalar(Math.cos(droop)).addScaledVector(down, Math.sin(droop));
        // the front of the foot keeps the angle the shoe gives it
        _toeAhead.copy(_c).multiplyScalar(Math.cos(pitch)).addScaledVector(_d, Math.sin(pitch));
        _toeUp.copy(_d).multiplyScalar(Math.cos(pitch)).addScaledVector(_c, -Math.sin(pitch));
        this.orient(this.feet[side], _c, _d);
        this.orient(this.toeBones[side], _toeAhead, _toeUp);
        continue;
      }
      const heel = this.heel[side];
      const target = _a.copy(this.footGoal[side]);
      // (off the floor when the chair goes round: over its star)
      target.y += heel.lift + this.feetUp;
      target.z += this.feetUp * 0.45;
      target.applyMatrix4(root.matrixWorld);
      const pole = _b.set(sign * ((this.kneeSpread[side] - 0.5) * 0.7 + this.kneeOut[side]), 1, 0.6).applyQuaternion(this.rootQuaternion);
      this.solve(this.legs[side], target, pole);
      // the knees stay on their own sides of the middle, a hand's breadth of skin apart at the least: what is missing is
      // fed back into how far this knee is held out
      const knee = worldPosition(this.legs[side].lower, _e).applyMatrix4(_m.copy(root.matrixWorld).invert());
      const gap = sign * knee.x - this.kneeLeast[side];
      this.kneeOut[side] = clamp(this.kneeOut[side] - gap * 4, 0, 0.8);
      // the foot pitched to its heel, the front of it flat on the floor
      _toeAhead.set(sign * Math.sin(this.toeOut[side]), 0, Math.cos(this.toeOut[side])).applyQuaternion(this.rootQuaternion);
      _toeUp.copy(UP).applyQuaternion(this.rootQuaternion);
      _c.copy(_toeAhead).multiplyScalar(Math.cos(heel.pitch)).addScaledVector(_toeUp, -Math.sin(heel.pitch));
      _d.copy(_toeUp).multiplyScalar(Math.cos(heel.pitch)).addScaledVector(_toeAhead, Math.sin(heel.pitch));
      this.orient(this.feet[side], _c, _d);
      this.orient(this.toeBones[side], _toeAhead, _toeUp);
    }

    // arms and hands
    for (const side of ['l', 'r'] as const) {
      const free = this.hand[side].curl * 1.25 + Math.sin(t * 0.7 + (side === 'l' ? 0 : 2)) * 0.008;
      // the table pushes back on whatever would sink into it; a few passes let that settle (one is enough for a hand in the air)
      for (let pass = 0; pass < 6; pass += 1) {
        this.poseArm(side, free);
        if (this.rounding[side]) this.solveRound(side, free);
        else this.solveGrip(side, free);
        if (!this.touchTable(side)) break;
      }
    }

    // head and eyes
    const neckBone = this.neck.bone;
    neckBone.parent!.updateWorldMatrix(true, false);
    neckBone.updateMatrixWorld(true);
    const out = _out.copy(this.neckOut).applyQuaternion(this.rootQuaternion);
    const headAt = worldPosition(this.head.bone, _a).add(out);
    const chestQuaternion = this.chest.bone.getWorldQuaternion(_q);
    const chestUp = _f.copy(this.chest.up).applyQuaternion(chestQuaternion);
    const chestForward = _b.copy(this.chest.forward).applyQuaternion(chestQuaternion).addScaledVector(chestUp, -0.1).normalize();
    const wanted = _c.copy(this.facing ?? this.gaze).sub(headAt).normalize();
    // keep the head within what a neck can do
    const angle = chestForward.angleTo(wanted);
    // (and a neck that is drawn out can do more)
    const drawn = Math.min(1, out.length() / 0.3);
    const limit = 1.15 + drawn * 2;
    if (angle > limit) wanted.lerp(chestForward, 1 - limit / angle).normalize();
    // (seen from the eyes, which are a hand's breadth above the head's joint: over the cards that is eight degrees)
    const sight = _sight.copy(this.gaze).sub(this.eyes.length ? worldPosition(this.eyes[0].bone, _sight2) : headAt).normalize();
    wanted.lerp(chestForward, 1 - this.headFollow).normalize();
    // eyes turn only so far (see EYE_TURN); what they leave of the way down, the head goes
    const below = Math.asin(THREE.MathUtils.clamp(wanted.y, -1, 1)) - Math.asin(THREE.MathUtils.clamp(sight.y, -1, 1));
    if (below > 0) wanted.y -= 0.75 * (below - eased(below, EYE_TURN.down)) * Math.max(0.2, Math.hypot(wanted.x, wanted.z));
    wanted.normalize();
    wanted.x += Math.sin(t * 0.47) * 0.012;
    wanted.y += Math.sin(t * 0.61) * 0.008;
    this.headDirection.lerp(wanted, approach(this.headRate, dt)).normalize();
    // the head stays upright relative to the torso, so a slumped body takes the head down with it
    const worldUp = _d.copy(UP).applyQuaternion(this.rootQuaternion).lerp(chestUp, 0.6).normalize();
    if (drawn) worldUp.lerp(this.crown, drawn).normalize();
    this.orient(this.neck, _e.copy(chestForward).lerp(this.headDirection, 0.4 * (1 - drawn)).normalize(), drawn ? chestUp : worldUp);
    this.orient(this.head, this.headDirection, worldUp);
    if (this.longNeck.before(out)) {
      const { bone } = this.head;
      bone.position.copy(bone.parent!.worldToLocal(worldPosition(bone, _e).add(out)));
      bone.updateMatrixWorld(true);
      this.longNeck.after();
    }
    const headRight = _headRight.crossVectors(worldUp, this.headDirection).normalize();
    const headUp = _headUp.crossVectors(this.headDirection, headRight).normalize();
    let lookDown = 0;
    for (const eye of this.eyes) {
      const eyeAt = worldPosition(eye.bone, _a);
      const look = _b.copy(this.gaze).sub(eyeAt).normalize();
      const rise = Math.asin(THREE.MathUtils.clamp(look.dot(headUp), -1, 1));
      const pitch = rise < 0 ? -eased(-rise, EYE_TURN.down) : eased(rise, EYE_TURN.up);
      const yaw = Math.atan2(look.dot(headRight), look.dot(this.headDirection));
      const aside = Math.sign(yaw) * eased(Math.abs(yaw), EYE_TURN.side);
      look.copy(this.headDirection).multiplyScalar(Math.cos(aside)).addScaledVector(headRight, Math.sin(aside)).multiplyScalar(Math.cos(pitch)).addScaledVector(headUp, Math.sin(pitch));
      this.orient(eye, look, worldUp);
      lookDown -= Math.sin(pitch) / this.eyes.length;
    }

    // ---- face
    this.faceLife.speech = this.speech;
    this.faceLife.update(dt, this.faceGoal, this.faceRate, lookDown);
  }

  /** Hips on the seat and the spine above them, leaning as asked less whatever the table pushed back. */
  private poseTorso(sway: number, breath: number): void {
    const { character } = this;
    const lean = this.torso.lean - this.leanBack;
    this.pelvis.quaternion.copy(character.restQuaternion(this.pelvis.name));
    for (const bone of this.spine) bone.quaternion.copy(character.restQuaternion(bone.name));
    // (a slump slides the hips forward on the seat more than it lowers them: the seat is in the way)
    const hips = _a.set(sway * 0.6, this.seat.seatHeight + 0.095 - this.torso.sink * SLUMP_DOWN, this.forward + this.torso.sink).applyMatrix4(character.root.matrixWorld);
    this.pelvis.parent!.updateWorldMatrix(true, false);
    this.pelvis.position.copy(this.pelvis.parent!.worldToLocal(hips));
    this.turn(this.pelvis, -0.1 + lean * 0.25, this.torso.twist * 0.15, this.torso.tilt * 0.3);
    for (const bone of this.spine) {
      this.turn(bone, lean * 0.25 + breath * 0.004, this.torso.twist * 0.28 + sway * 0.4, this.torso.tilt * 0.23);
    }
    this.pelvis.updateMatrixWorld(true);
  }

  /** Arm IK to the hand goal, hand orientation and finger curl for one side. */
  private poseArm(side: Side, free: number): void {
    const goal = this.hand[side];
    const root = this.character.root;
    const target = _a.copy(goal.position);
    target.y += this.lift[side];
    target.applyMatrix4(root.matrixWorld);
    const pole = _b.copy(goal.elbow).applyQuaternion(this.rootQuaternion);
    this.solve(this.arms[side], target, pole);
    _c.copy(goal.fingers);
    _d.copy(goal.palm);
    const droop = this.droop[side];
    if (droop) {
      // the hand hangs from the wrist: its fingers turned towards what the palm faces
      const cos = Math.cos(droop);
      const sin = Math.sin(droop);
      _f.copy(_c);
      _c.multiplyScalar(cos).addScaledVector(_d, sin);
      _d.multiplyScalar(cos).addScaledVector(_f, -sin);
    }
    _c.applyQuaternion(this.rootQuaternion);
    _d.applyQuaternion(this.rootQuaternion);
    this.orient(this.hands[side], _c, _d);
    this.shareTwist(side);
    const holding = this.holdBlend[side];
    const shape = this.shape[side];
    const joints = this.fingers[side];
    const round = this.rounding[side] !== null;
    const point = this.pointed[side];
    // a relaxed hand keeps its fingers loosely together; a holding hand closes them up behind what it holds
    const gather = GRIP.gather + ((round ? 0.8 : shape.gather) - GRIP.gather) * holding;
    for (let i = 0; i < 12; i += 1) {
      const joint = joints[i];
      const finger = Math.floor(i / 3);
      let relaxed = (free + FREE_CURL[finger] + this.open[side][finger]) * joint.weight;
      if (point > 0.001) relaxed += ((finger === 0 ? 0.04 : 1.35 + finger * 0.04) * joint.weight - relaxed) * point;
      // behind the thing a finger bends mostly at the knuckle; one that takes no part curls up like a relaxed fist
      // (and one that reaches past the thing's far edge curls on round it at its middle and end joints)
      const hooked = i % 3 === 0 ? 0 : this.hook[side][finger] * (i % 3 === 1 ? 1 : HOOK.end);
      const held = round ? this.rolled[side][i] : finger < shape.fingers ? this.wrap[side][finger] * shape.bend[i % 3] + hooked : shape.tuck[finger] * joint.weight;
      joint.bone.quaternion.copy(joint.rest);
      if (joint.splay !== 0) joint.bone.quaternion.multiply(_q.setFromAxisAngle(joint.normal, -joint.splay * gather));
      joint.bone.quaternion.multiply(_q.setFromAxisAngle(joint.axis, relaxed + (held - relaxed) * holding));
    }
    this.poseThumb(side, free);
    this.arms[side].end.updateMatrixWorld(true);
  }

  /** The thumb before it is aimed at a held thing: relaxed, lifted clear of the table, and when holding set at its base and folded at its tip. */
  /**
   * The rig has no twist joint in the forearm, so a hand turned about the line of the forearm would wring the wrist.
   * A share of that turn is taken by the forearm itself: it turns about its own length (elbow and wrist stay where
   * they are) and the hand turns back by as much, so it keeps its orientation.
   */
  private shareTwist(side: Side): void {
    const lower = this.arms[side].lower;
    const hand = this.hands[side].bone;
    // The arm is solved from where it was, so the forearm still carries whatever turn about its own length (the
    // bone's Y) it was given before: that is taken out first, and the hand is described on the forearm as it then is.
    const carried = aboutY(_q.copy(this.lowerRest[side]).invert().multiply(lower.quaternion));
    _s.setFromAxisAngle(UP, carried);
    hand.quaternion.premultiply(_s);
    lower.quaternion.multiply(_s.invert());
    // the hand's turn from rest about the forearm's line, and the forearm's share of it
    const share = aboutY(_q.copy(hand.quaternion).multiply(_r.copy(this.handRest[side]).invert())) * GRIP.forearm;
    if (share) {
      _s.setFromAxisAngle(UP, share);
      lower.quaternion.multiply(_s);
      hand.quaternion.premultiply(_s.invert());
    }
    // (what follows reads where the forearm and the hand are)
    lower.updateMatrixWorld(true);
  }

  private poseThumb(side: Side, free: number): void {
    const holding = this.holdBlend[side];
    const shape = this.shape[side];
    const joints = this.fingers[side];
    // The base of the thumb opens away from the front of the held thing. On a thing that lies on the palm that is out of
    // the palm; on one turned into the fork of the thumb it is, by as much, away from the index finger.
    const round = this.rounding[side] !== null;
    const roll = round ? 0 : shape.roll * (1 - this.flat[side]);
    const open = (round ? ROUND.open : shape.lift + this.thumbRaise[side]) * holding;
    // (a hand that points has its thumb folded over the fingers that are in)
    const loose = free + (0.95 - free) * this.pointed[side];
    // (in a fist it lies along the index finger, not under the hand)
    const lift = Math.max(this.thumbLift[side], clamp((this.hand[side].curl - 0.5) / 0.5, 0, 1) * FIST_THUMB * (1 - holding));
    this.thumbs[side].joints.forEach((joint, i) => {
      // a relaxed thumb lies in beside the index finger
      const across = (loose * joints[12 + i].weight + (i === 0 ? REST.thumb : 0)) * (1 - holding) + (i === 2 ? this.thumbFlex[side] * holding : 0) - (i === 0 ? open * Math.sin(roll) : 0);
      // pressing brings the thumb in towards the palm plane, which is also what takes it off a table under the palm
      const press = (i === 0 ? -open * Math.cos(roll) : 0) + lift * [1, 0.35, 0][i];
      joint.bone.quaternion.copy(joint.rest).multiply(_q.setFromAxisAngle(joint.across, across)).multiply(_r.setFromAxisAngle(joint.press, press));
      // (the bones run along their own Y: turning about it rolls the thumb onto its pad, spread over the three joints)
      const twist = round ? 0 : this.thumbTwist[side] * TWIST[i] * holding;
      if (twist) joint.bone.quaternion.multiply(_s.setFromAxisAngle(UP, twist));
    });
  }

  /**
   * Sample the real surface of both hands and forearms, clothes included, from
   * the bind pose: contact with the table and with held things is solved against
   * these points rather than guessed radii.
   */
  private measureSurfaces(up: THREE.Vector3): void {
    const { character } = this;
    const wanted = new Map<THREE.Bone, { side: Side; group: number; world: THREE.Vector3[] }>();
    const source = new Map<THREE.Vector3, { mesh: THREE.SkinnedMesh; vertex: number }>();
    const bindInverse = new Map<THREE.Bone, THREE.Matrix4>();
    // chest and belly, clothes included: group 6
    for (const bone of this.spine) wanted.set(bone, { side: 'l', group: 6, world: [] });
    for (const side of ['l', 'r'] as const) {
      const add = (bone: THREE.Bone, group: number) => wanted.set(bone, { side, group, world: [] });
      add(this.arms[side].lower, 5);
      add(this.arms[side].end, 5);
      this.fingers[side].forEach((joint, i) => add(joint.bone, i < 12 ? Math.floor(i / 3) : i === 12 ? 5 : 4));
    }
    for (const mesh of character.meshes) {
      const skinIndex = mesh.geometry.getAttribute('skinIndex');
      const skinWeight = mesh.geometry.getAttribute('skinWeight');
      let points: Float32Array | null = null;
      for (let i = 0; i < skinIndex.count; i += 1) {
        let best = 0;
        for (let k = 1; k < 4; k += 1) {
          if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
        }
        const entry = wanted.get(mesh.skeleton.bones[skinIndex.getComponent(i, best)]);
        if (!entry) continue;
        points ??= skinnedPositions(mesh);
        const point = new THREE.Vector3(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
        entry.world.push(point);
        source.set(point, { mesh, vertex: i });
      }
    }
    for (const [bone, { side, group, world }] of wanted) {
      if (!world.length) continue;
      const { fingers, palm } = this.bindPalm[side];
      const across = new THREE.Vector3().crossVectors(palm, fingers);
      const chosen = new Set<THREE.Vector3>();
      for (const direction of DIRECTIONS) {
        let best = world[0];
        for (const point of world) {
          if (point.dot(direction) > best.dot(direction)) best = point;
        }
        chosen.add(best);
      }
      // palm side: the highest point of each cell of a grid laid over the bone
      const along = world.map((point) => point.dot(fingers));
      const sideways = world.map((point) => point.dot(across));
      const cells = bone === this.arms[side].end ? 7 : bone === this.fingers[side][12].bone ? 5 : 3;
      const u0 = Math.min(...along);
      const u1 = Math.max(...along) + 1e-6;
      const v0 = Math.min(...sideways);
      const v1 = Math.max(...sideways) + 1e-6;
      const top = new Map<number, THREE.Vector3>();
      world.forEach((point, i) => {
        const cell = Math.floor(((along[i] - u0) / (u1 - u0)) * cells) * cells + Math.floor(((sideways[i] - v0) / (v1 - v0)) * cells);
        const held = top.get(cell);
        if (!held || point.dot(palm) > held.dot(palm)) top.set(cell, point);
      });
      const toBone = new THREE.Matrix4().copy(bone.matrixWorld).invert();
      const localOf = new Map<THREE.Vector3, THREE.Vector3>();
      const local = (point: THREE.Vector3): THREE.Vector3 => {
        let made = localOf.get(point);
        if (!made) {
          made = point.clone().applyMatrix4(toBone);
          localOf.set(point, made);
        }
        return made;
      };
      for (const point of top.values()) chosen.add(point);
      if (bone === this.arms[side].lower || group === 6 || group === 4) {
        // long round shapes: rings of extremes along the bone, so no stretch of sleeve or shirt is missed
        const axis =
          group === 6
            ? up.clone()
            : group === 4
              ? worldPosition(bone, new THREE.Vector3()).sub(worldPosition(bone.parent!, new THREE.Vector3())).normalize()
              : worldPosition(this.arms[side].end, new THREE.Vector3()).sub(worldPosition(bone, new THREE.Vector3())).normalize();
        const side1 = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
        const side2 = new THREE.Vector3().crossVectors(axis, side1);
        const heights = world.map((point) => point.dot(axis));
        const h0 = Math.min(...heights);
        const h1 = Math.max(...heights) + 1e-6;
        const rings = group === 4 ? 5 : 6;
        const best = new Map<number, { point: THREE.Vector3; reach: number }>();
        world.forEach((point, i) => {
          const ring = Math.floor(((heights[i] - h0) / (h1 - h0)) * rings);
          for (let k = 0; k < 8; k += 1) {
            const angle = (k / 8) * Math.PI * 2;
            const reach = point.dot(side1) * Math.cos(angle) + point.dot(side2) * Math.sin(angle);
            const key = ring * 8 + k;
            const held = best.get(key);
            if (!held || reach > held.reach) best.set(key, { point, reach });
          }
        });
        for (const { point } of best.values()) chosen.add(point);
      }
      // Hand and forearm carry cuffs and sleeves, which hang wider and lower than the arm, and which flare and twist as
      // the wrist turns. The samples are checked against the real surface in every direction, with the wrist straight and
      // turned each way: whatever sticks out furthest past them is added, until nothing does by more than a millimetre.
      // What is left is kept as slack.
      const clothed = bone === this.arms[side].lower || bone === this.arms[side].end;
      let slack = 0;
      if (clothed) {
        const wrist = worldPosition(this.arms[side].end, new THREE.Vector3());
        const ofHand = new Set<THREE.Object3D>();
        this.arms[side].end.traverse((node) => ofHand.add(node));
        // how much of each point is moved by the other side of the wrist
        const share = world.map((point) => {
          const { mesh, vertex } = source.get(point)!;
          const skinIndex = mesh.geometry.getAttribute('skinIndex');
          const skinWeight = mesh.geometry.getAttribute('skinWeight');
          let hand = 0;
          let total = 0;
          for (let k = 0; k < 4; k += 1) {
            const weight = skinWeight.getComponent(vertex, k);
            total += weight;
            if (ofHand.has(mesh.skeleton.bones[skinIndex.getComponent(vertex, k)])) hand += weight;
          }
          hand /= total || 1;
          return bone === this.arms[side].end ? 1 - hand : hand;
        });
        // the other side of the wrist turned against this one: bent, tilted, twisted, and bent while twisted
        const turns = [
          [0, 0, 0],
          [0.7, 0, 0],
          [-0.7, 0, 0],
          [0, 0.35, 0],
          [0, -0.35, 0],
          [0, 0, 0.9],
          [0, 0, -0.9],
          [0.6, 0, 0.7],
          [0.6, 0, -0.7],
          [-0.6, 0, 0.7],
          [-0.6, 0, -0.7],
        ].map(([bend, sideways, twist]) =>
          new THREE.Quaternion()
            .setFromAxisAngle(across, bend)
            .multiply(new THREE.Quaternion().setFromAxisAngle(palm, sideways))
            .multiply(new THREE.Quaternion().setFromAxisAngle(fingers, twist)),
        );
        const posed = (index: number, turn: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 => {
          const point = world[index];
          if (share[index] < 0.02) return out.copy(point);
          return out.copy(point).sub(wrist).applyQuaternion(turn).add(wrist).multiplyScalar(share[index]).addScaledVector(point, 1 - share[index]);
        };
        const still: number[] = [];
        const moving: number[] = [];
        share.forEach((value, i) => (value < 0.02 ? still : moving).push(i));
        const indexOf = new Map(world.map((point, i) => [point, i]));
        const directions = CHECK.length;
        const scratch = new THREE.Vector3();
        // the real surface's reach in every direction and pose, and which point has it
        const real = new Float32Array(turns.length * directions).fill(-Infinity);
        const realAt = new Int32Array(turns.length * directions);
        CHECK.forEach((direction, d) => {
          let reach = -Infinity;
          let at = 0;
          for (const i of still) {
            const along = world[i].dot(direction);
            if (along > reach) {
              reach = along;
              at = i;
            }
          }
          for (let k = 0; k < turns.length; k += 1) {
            real[k * directions + d] = reach;
            realAt[k * directions + d] = at;
          }
        });
        turns.forEach((turn, k) => {
          for (const i of moving) {
            posed(i, turn, scratch);
            for (let d = 0; d < directions; d += 1) {
              const along = scratch.dot(CHECK[d]);
              if (along > real[k * directions + d]) {
                real[k * directions + d] = along;
                realAt[k * directions + d] = i;
              }
            }
          }
        });
        const sampled = new Float32Array(turns.length * directions).fill(-Infinity);
        const take = (index: number): void => {
          turns.forEach((turn, k) => {
            posed(index, turn, scratch);
            for (let d = 0; d < directions; d += 1) {
              const along = scratch.dot(CHECK[d]);
              if (along > sampled[k * directions + d]) sampled[k * directions + d] = along;
            }
          });
        };
        for (const point of chosen) take(indexOf.get(point)!);
        for (let added = 0; ; added += 1) {
          let worst = 0;
          slack = 0;
          for (let i = 0; i < real.length; i += 1) {
            if (real[i] - sampled[i] > slack) {
              slack = real[i] - sampled[i];
              worst = i;
            }
          }
          if (slack <= SLACK || added >= 160) break;
          chosen.add(world[realAt[worst]]);
          take(realAt[worst]);
        }
      }
      const kept = [...chosen];
      // near a joint the skin follows two or three bones: keep every share, so the sample moves as the skin does
      const mix = kept.map((point): Influence[] | null => {
        if (group === 6) return null;
        const { mesh, vertex } = source.get(point)!;
        const skinIndex = mesh.geometry.getAttribute('skinIndex');
        const skinWeight = mesh.geometry.getAttribute('skinWeight');
        const parts: Influence[] = [];
        let total = 0;
        for (let k = 0; k < 4; k += 1) {
          const weight = skinWeight.getComponent(vertex, k);
          if (weight < 0.04) continue;
          const other = mesh.skeleton.bones[skinIndex.getComponent(vertex, k)];
          let inverse = bindInverse.get(other);
          if (!inverse) {
            inverse = new THREE.Matrix4().copy(other.matrixWorld).invert();
            bindInverse.set(other, inverse);
          }
          parts.push({ bone: other, local: point.clone().applyMatrix4(inverse), weight });
          total += weight;
        }
        if (parts.length < 2) return null;
        for (const part of parts) part.weight /= total;
        return parts;
      });
      const surface: Surface = { bone, group, points: kept.map(local), mix, palm: [...top.values()].map((point) => kept.indexOf(point)), slack };
      if (bone === this.fingers[side][2].bone) {
        const pad = new THREE.Vector3();
        for (const index of surface.palm) pad.addScaledVector(surface.points[index], 1 / surface.palm.length);
        const end = surface.points.reduce((far, point) => (point.lengthSq() > far.lengthSq() ? point : far));
        this.tips[side] = { bone, pad, end: end.clone() };
      }
      if (group === 6) this.torsoSurfaces.push(surface);
      else this.surfaces[side].push(surface);
    }
  }

  /** Shoulder to wrist (metres): what this character can reach. */
  get armLength(): number {
    return this.arms.r.upperLength + this.arms.r.lowerLength;
  }

  /**
   * Height of a point above the table top, or a large number when it is not over the table. A thing lying on the table
   * counts for a point within `beside` of it: the samples of a sleeve lie centimetres apart, and what hangs between
   * two of them can be over a phone that neither of them is over.
   */
  private aboveTable(point: THREE.Vector3, beside = 0.003): number {
    const reach = this.seat.reach - this.seat.edge + 0.004;
    if (Math.hypot(point.x - this.tableCentre.x, point.z - this.tableCentre.z) > reach) return 1;
    let top = this.tableTop;
    for (const thing of this.near) {
      if (thing.top <= top) continue;
      _local.copy(point).applyMatrix4(thing.inverse).sub(thing.centre);
      // (a little clear of a thing that lies there: an arm coming down fast settles on it a frame late)
      if (Math.abs(_local.x) < thing.half.x + beside && Math.abs(_local.y) < thing.half.y + beside) top = thing.top + GRIP.over;
    }
    return point.y - top - GRIP.margin;
  }

  /**
   * Keep a hand on top of the table: fingers and thumb open until they rest on
   * it, and the whole hand rises when the palm, wrist or sleeve would sink in.
   * Returns true when something moved enough to be worth posing again.
   */
  private touchTable(side: Side): boolean {
    const palmDown = -_n.copy(this.hand[side].palm).applyQuaternion(this.rootQuaternion).y;
    worldPosition(this.hands[side].bone, _e);
    this.near.length = 0;
    for (const thing of this.lying) if (thing.at.distanceToSquared(_e) < 0.1) this.near.push(thing);
    const lowest = [1, 1, 1, 1, 1, 1];
    // (the hand is what gets lifted, and the forearm turns about the elbow: a sleeve half-way along it rises only half
    // as far, so what it is short of counts for as much more)
    const lower = this.arms[side].lower;
    const elbow = worldPosition(lower, _a);
    const along = _b.copy(_e).sub(elbow);
    const length = along.lengthSq();
    for (const surface of this.surfaces[side]) {
      const forearm = surface.bone === lower;
      for (let i = 0; i < surface.points.length; i += 1) {
        // (a sleeve is followed at a few places centimetres apart: it is kept that much further off the glass, for the
        // cloth between them)
        let height = this.aboveTable(skinPoint(surface, i, _p), forearm ? 0.03 : 0.003) - surface.slack - (forearm ? SLEEVE_CLEAR : 0);
        if (forearm && height < 0 && GRIP.leverage) height /= clamp(_p.sub(elbow).dot(along) / length, 0.35, 1);
        if (height < lowest[surface.group]) lowest[surface.group] = height;
      }
    }

    this.lowestSeen[side] = lowest;
    let moved = false;
    let clear = lowest[5];
    // whatever is in the hand has to stay out of the table as well
    const hold = this.hold[side];
    if (hold && this.holdBlend[side] > 0.5) {
      const grip = this.grip[side];
      _r.copy(grip.quaternion).multiply(_s.setFromAxisAngle(_gz.set(0, 0, 1), hold.turn));
      for (const rect of hold.outline) {
        const cos = Math.cos(rect.turn);
        const sin = Math.sin(rect.turn);
        for (let corner = 0; corner < 4; corner += 1) {
          const across = corner & 1 ? rect.hw : -rect.hw;
          const along = corner & 2 ? rect.hh : -rect.hh;
          _f.set(rect.x + across * cos - along * sin - hold.anchor[0], rect.y + across * sin + along * cos - hold.anchor[1], hold.thickness / 2).applyQuaternion(_r).add(grip.position);
          clear = Math.min(clear, this.aboveTable(_f) - hold.thickness);
        }
      }
    }
    // only an empty hand lying palm down can open out of the way; anything else is lifted. A fist is lifted too, and its thumb
    // makes way meanwhile, so that it comes down on its knuckles.
    const empty = palmDown > 0.35 && this.holdBlend[side] < 0.5;
    const flat = empty && this.hand[side].curl < 0.9;
    // A hand whose wrist is held up off the table, by the sleeve it lies on or by the table's edge under the forearm,
    // hangs from the wrist until its fingertips rest: further while all of them are in the air, less when they press in
    // (before the fingers open or the hand is lifted for it). It hangs further only once the hand has come to where it
    // is going, and slowly: a hand still on its way down would land on its thumb.
    const hung = this.droop[side];
    if (flat && lowest[5] < 0.004) {
      const span = 0.16 * this.handSize[side];
      const low = Math.min(lowest[0], lowest[1], lowest[2], lowest[3]);
      const arrived = this.hand[side].position.distanceToSquared(this.handGoal[side].position) < 0.01 * 0.01;
      const next = clamp(hung + clamp((clamp(low - 0.0005, -0.03, 0.03) / span) * 0.8, -1, arrived ? 0.012 : 0), 0, GRIP.droop);
      this.droop[side] = next;
      for (let finger = 0; finger < 4; finger += 1) lowest[finger] -= (next - hung) * span;
    } else {
      this.droop[side] = Math.max(0, hung - 0.04);
    }
    if (Math.abs(this.droop[side] - hung) > 0.003) moved = true;
    for (let finger = 0; finger < 4; finger += 1) {
      const before = this.open[side][finger];
      // a hand on edge cannot get out of the way by opening: it is lifted instead
      const next = flat ? clamp(before + clamp(lowest[finger], -0.05, 0.02) * 5, OPEN_MIN, 0) : Math.min(0, before + 0.05);
      this.open[side][finger] = next;
      // opening a finger deals with the last centimetre; anything deeper lifts the hand at once
      clear = Math.min(clear, !flat || next <= OPEN_MIN ? lowest[finger] : lowest[finger] + 0.006);
      if (Math.abs(next - before) > 0.003) moved = true;
    }
    const thumbBefore = this.thumbLift[side];
    const thumbNext = empty ? clamp(thumbBefore - clamp(lowest[4], -0.05, 0.02) * 8, 0, 1.2) : Math.max(0, thumbBefore - 0.05);
    this.thumbLift[side] = thumbNext;
    clear = Math.min(clear, !flat || thumbNext >= 1.2 ? lowest[4] : lowest[4] + 0.004);
    if (Math.abs(thumbNext - thumbBefore) > 0.003) moved = true;

    const lifted = Math.max(0, this.lift[side] - clear);
    if (Math.abs(lifted - this.lift[side]) > 0.0003) moved = true;
    this.lift[side] = lifted;
    return moved;
  }

  /**
   * Work out where a flat thing sits in this hand and close the hand on it.
   * Its grip point sits over a spot of the palm that the grip shape names, or on
   * the index fingertip, as low and as far back as the skin under its outline
   * lets it. The other fingers behind it close until their skin touches its
   * back; the thumb comes to it and closes on its front. The thing never follows
   * the thumb, so the two cannot chase each other; and whatever skin is highest
   * carries it, so nothing passes through it while the fingers are still closing.
   */
  private solveGrip(side: Side, free: number): void {
    const grip = this.grip[side];
    const hold = this.hold[side];
    const holding = this.holdBlend[side];
    const size = this.handSize[side];
    const goal = this.hand[side];
    // palm axes: along the fingers, across the palm, out of the palm
    const x = _gx.copy(goal.fingers).applyQuaternion(this.rootQuaternion).normalize();
    const y = _gy.crossVectors(_gz.copy(goal.palm).applyQuaternion(this.rootQuaternion), x).normalize();
    const z = _gz.crossVectors(x, y);
    const wrist = worldPosition(this.hands[side].bone, _gw);
    if (!hold || holding <= 0.001) {
      // an empty hand: only say where the middle of the palm is
      grip.position.copy(wrist).addScaledVector(x, 0.09 * size).addScaledVector(z, 0.02 * size);
      return;
    }
    const local = (point: THREE.Vector3): THREE.Vector3 => {
      point.sub(wrist);
      return point.set(point.dot(x), point.dot(y), point.dot(z));
    };
    const shape = this.shape[side];
    const thumb = this.thumbs[side];
    const sign = side === 'l' ? 1 : -1;
    const root = thumb.joints[0].bone;
    const knuckle = thumb.joints[1].bone;
    const tipBone = thumb.joints[2].bone;

    // A thing held in the fork of the thumb stands turned towards the thumb about the line of the fingers. From here on
    // "across" and "out of the palm" are those of that turned plane, which the thing then tilts off as before. (Laid
    // flat on the table it lies on the fingers again.)
    const roll = shape.roll * (1 - this.flat[side]);
    const forked = roll > 0.05;
    if (roll) {
      const c = Math.cos(roll);
      const s = sign * Math.sin(roll);
      _roll.copy(y);
      y.multiplyScalar(c).addScaledVector(z, -s);
      z.multiplyScalar(c).addScaledVector(_roll, s);
    }

    // the plane of the thing stands off the palm about the line across it. Heights are measured from `ref`.
    let tilt = this.tilt[side];
    // (a shape that never lies flatter than its `flat` while held up, the phone, comes down to that as it is laid flat)
    let low = shape.tilt[0] + (Math.min(shape.tilt[0], shape.flat) - shape.tilt[0]) * this.flat[side];
    let high = shape.tilt[1] + (shape.flat - shape.tilt[1]) * this.flat[side];
    const ref = _ref;
    if (shape.tip) {
      // on the pad of the index fingertip, and at most along that fingertip
      const tip = this.tips[side];
      local(ref.copy(tip.pad).applyMatrix4(tip.bone.matrixWorld));
      local(_p.copy(tip.end).applyMatrix4(tip.bone.matrixWorld));
      local(_e.setFromMatrixPosition(tip.bone.matrixWorld));
      const towards = Math.atan2(_p.z - _e.z, _p.x - _e.x);
      low += towards;
      high += towards;
      tilt = clamp(tilt, low, high);
    } else {
      ref.set(shape.reach * size, sign * shape.side * size, 0);
    }
    let cos = Math.cos(tilt);
    let sin = Math.sin(tilt);

    // the grip point: over the reference, on top of the skin, and from there up the thing
    const pinch = grip.local;
    const rise = shape.up * size;
    const place = (base: number): void => {
      pinch.set(ref.x - sin * base + cos * rise, ref.y, ref.z + cos * base + sin * rise);
    };
    place(this.base[side]);

    // how far outside the thing's outline is a point of the hand (palm space)? 0 when it is under the thing.
    const turnCos = Math.cos(hold.turn);
    const turnSin = Math.sin(hold.turn);
    const outline = hold.outline;
    for (let i = 0; i < outline.length; i += 1) {
      _cos[i] = Math.cos(outline[i].turn);
      _sin[i] = Math.sin(outline[i].turn);
    }
    const outside = (point: THREE.Vector3): number => {
      const right = pinch.y - point.y;
      const up = (point.x - pinch.x) * cos + (point.z - pinch.z) * sin;
      const ownX = right * turnCos + up * turnSin + hold.anchor[0];
      const ownY = -right * turnSin + up * turnCos + hold.anchor[1];
      let nearest = 1;
      for (let i = 0; i < outline.length; i += 1) {
        const rect = outline[i];
        const dx = ownX - rect.x;
        const dy = ownY - rect.y;
        const across = Math.abs(dx * _cos[i] + dy * _sin[i]) - rect.hw;
        const along = Math.abs(dy * _cos[i] - dx * _sin[i]) - rect.hh;
        if (across <= 0 && along <= 0) return 0;
        const off = across <= 0 ? along : along <= 0 ? across : Math.hypot(across, along);
        if (off < nearest) nearest = off;
      }
      return nearest;
    };

    // the skin under the thing: the palm, each finger behind it, and anything else
    const carried = (group: number): boolean => group === 5 || group < shape.carry;
    let count = 0;
    for (const surface of this.surfaces[side]) {
      const group = surface.group;
      // (in the fork of the thumb the thumb's base is in front of the thing, not under it)
      if (group === 4 || (forked && surface.bone === root) || surface.bone === this.arms[side].lower) continue;
      // on a fingertip the thing lies on that finger alone: the rest of the hand is on the thumb's side of it
      if (shape.tip && group >= shape.carry) continue;
      // fingers behind the thing treat its back as reaching a little past its outline (not those that hook round its edge:
      // what is past the edge is on the way round it)
      const margin = group < shape.fingers ? (shape.hook > 0 ? HOOK.edge : GRIP.skirt) : 0.002;
      // all of a finger and of the thumb's base counts (a held thing sits in the fork between thumb and palm);
      // of the palm only the side things lie on
      const whole = group < 4 || surface.bone === root || forked;
      const total = whole ? surface.points.length : surface.palm.length;
      for (let i = 0; i < total; i += 1) {
        local(skinPoint(surface, whole ? i : surface.palm[i], _p));
        const off = outside(_p) - margin;
        // a finger that closes on the thing does so with what is under it, nothing else
        if (off > (carried(group) ? GRIP.fringe : 0)) continue;
        // skin beside the thing counts for less the further out it is, as if the thing's edge were bevelled: what carries
        // the thing then changes smoothly as it settles, instead of jumping as points come under its edge
        _skin[count] = _p.x;
        _skin[count + 1] = _p.z - Math.max(0, off) * GRIP.bevel;
        _skin[count + 2] = group;
        count += 3;
      }
    }
    // it settles as low as it can on what carries it: the angle at which it stands least off the reference.
    // On the palm that is measured straight out of the palm, on a fingertip square to the thing (which may stand past upright there).
    const heightAt = (angle: number): number => {
      const c = Math.cos(angle);
      const t = Math.sin(angle) / c;
      let height = -1;
      for (let i = 0; i < count; i += 3) {
        if (!carried(_skin[i + 2])) continue;
        const above = shape.tip ? (_skin[i + 1] - ref.z) * c - (_skin[i] - ref.x) * c * t : _skin[i + 1] - t * (_skin[i] - ref.x);
        if (above > height) height = above;
      }
      return height;
    };
    if (heightAt(low) > -1) {
      for (let i = 0; i < 18; i += 1) {
        const a = low + (high - low) / 3;
        const b = high - (high - low) / 3;
        if (heightAt(a) < heightAt(b)) high = b;
        else low = a;
      }
      const settled = (low + high) / 2;
      // what is under the thing depends on how it stands, so it is turned there in steps
      tilt = holding < 0.25 ? settled : tilt + (settled - tilt) * 0.5;
      cos = Math.cos(tilt);
      sin = Math.sin(tilt);
    }
    this.tilt[side] = tilt;

    // how high the skin stands under it: what carries it, each finger that closes on it, and anything else
    let support = -Infinity;
    let other = -Infinity;
    _reach[0] = _reach[1] = _reach[2] = _reach[3] = -Infinity;
    for (let i = 0; i < count; i += 3) {
      const group = _skin[i + 2];
      const height = (_skin[i + 1] - ref.z) * cos - (_skin[i] - ref.x) * sin;
      if (carried(group)) {
        if (height > support) {
          support = height;
          this.carrier[side] = group;
        }
      } else if (group < shape.fingers) {
        if (height > _reach[group]) _reach[group] = height;
      } else if (height > other) other = height;
    }
    let base = Math.max(support, other);
    // nothing of the hand under it: it lies on the fingertip of a pinch, or stays where it was
    if (base === -Infinity) base = shape.tip ? 0 : this.base[side] - GRIP.margin;
    const wrap = this.wrap[side];
    if (support > -Infinity) {
      // the other fingers behind it come up until they touch. One that has come too far backs off at once, and one that
      // is as good as there stays put: the thing lies on what carries it and is not pushed about by the others.
      for (let finger = shape.carry; finger < shape.fingers; finger += 1) {
        if (_reach[finger] === -Infinity) {
          // nothing of the thing over this finger: it stays near its neighbour's curl, a little more closed
          if (finger > 0) {
            const beside = wrap[finger - 1] + 0.06 - wrap[finger];
            if (Math.abs(beside) > 0.12) wrap[finger] += (beside - Math.sign(beside) * 0.12) * 0.3;
          }
          continue;
        }
        const gap = base - _reach[finger] - (shape.hook > 0 ? HOOK.clear + this.hook[side][finger] * HOOK.bulge : 0);
        if (gap < 0) wrap[finger] = Math.max(-0.4, wrap[finger] + Math.max(gap, -0.02) * GRIP.close * 2.5);
        // (a finger that cannot reach the thing stops at a loose curl, it does not clench)
        else if (gap > GRIP.near) wrap[finger] = Math.min(shape.curl + GRIP.clench, wrap[finger] + Math.min(gap - GRIP.near * 0.5, 0.008) * GRIP.close);
      }
    }
    base += GRIP.margin;
    // where it lies changes what is under it, so it is moved there in steps as well
    if (holding >= 0.25) base = this.base[side] + (base - this.base[side]) * 0.5;
    this.base[side] = base;
    place(base);

    // A finger that reaches past the far edge hooks round it: its end joints curl on until its tip is part way down the
    // thing's side. It backs off at once if any of its last two bones comes into the thing, and one that does not reach
    // past the edge (or no longer does) lies straight on the back.
    if (shape.hook > 0) {
      const hook = this.hook[side];
      const joints = this.fingers[side];
      for (let finger = 0; finger < shape.fingers; finger += 1) {
        const middle = joints[finger * 3 + 1].bone;
        const end = joints[finger * 3 + 2].bone;
        let past = 0;
        let depth = 0;
        let into = 0;
        for (const surface of this.surfaces[side]) {
          if (surface.bone !== middle && surface.bone !== end) continue;
          for (let i = 0; i < surface.points.length; i += 1) {
            local(skinPoint(surface, i, _p));
            const off = outside(_p);
            // over the back towards the front: 0 on the back, the thickness on the front
            const above = (_p.z - pinch.z) * cos - (_p.x - pinch.x) * sin;
            if (off <= HOOK.edge) into = Math.max(into, Math.min(above, hold.thickness - above));
            else if (surface.bone === end && off > past) {
              past = off;
              depth = above;
            }
          }
        }
        let next = hook[finger];
        if (into > GRIP.margin) next -= clamp(into, 0, 0.004) * HOOK.rate * 2;
        else if (past > HOOK.past) next += clamp(hold.thickness * HOOK.depth - depth, -0.004, 0.004) * HOOK.rate;
        else next -= 0.03;
        // (not while it is laid down flat: the fingers would go down past the edge into the table. They let go of the edge
        // over a few frames, as the thing turns flat in the hand.)
        const most = shape.hook * (1 - this.flat[side]);
        hook[finger] = clamp(next, 0, Math.max(most, hook[finger] - 0.01));
      }
    }

    // the thumb. Its base stands off the palm, high enough for the thumb to pass over the edge of the thing, and turns
    // about the thing's normal towards the grip point; from the knuckle it comes down onto the thing, folded at its end
    // joint until it is as long as the way there, and lowered until its skin touches the front.
    const point = _c.copy(wrist).addScaledVector(x, pinch.x).addScaledVector(y, pinch.y).addScaledVector(z, pinch.z);
    const normal = _b.copy(z).multiplyScalar(cos).addScaledVector(x, -sin);
    let short = 0;
    for (let pass = 0; pass < 3; pass += 1) {
      const target = _e.copy(point).addScaledVector(normal, hold.thickness + this.press[side]);
      this.poseThumb(side, free);
      root.updateMatrixWorld(true);
      this.swing(thumb, 0, target, shape.swing * holding, normal);
      const from = worldPosition(knuckle, _p);
      short = point.distanceTo(from) - _f.copy(thumb.pad).applyMatrix4(tipBone.matrixWorld).distanceTo(from);
      // (its end joint folds only a little to come up short: turned onto its pad the thumb lies along the thing, and
      // where it is longer than the way to the grip point its pad simply comes down further across the thing)
      if (!shape.tip) this.thumbFlex[side] = clamp(this.thumbFlex[side] - clamp(short * 10, -0.15, 0.15), 0, GRIP.fold);
      this.swing(thumb, 1, target, holding, null);
      let gap = 1;
      let over = 1;
      for (const surface of this.surfaces[side]) {
        if (surface.group !== 4 && !(forked && surface.bone === root)) continue;
        const last = surface.bone === tipBone;
        for (let i = 0; i < surface.points.length; i += 1) {
          local(skinPoint(surface, i, _p));
          const above = (_p.z - pinch.z) * cos - (_p.x - pinch.x) * sin - hold.thickness;
          if (last) gap = Math.min(gap, above);
          else if (above < over && outside(_p) === 0) over = above;
        }
      }
      // the end of the thumb lies on the thing; where the rest of it crosses the edge it is the base that takes it clear.
      // The base only ever goes up while the thing is held: the thing lies on the ball of the thumb, and a base that
      // came back down again would have the two chasing each other.
      this.press[side] = clamp(this.press[side] - clamp(gap - GRIP.margin, -0.006, 0.006), -0.02, 0.08);
      if (holding > 0.9 && over < 0.0015) this.thumbRaise[side] = Math.min(shape.open, this.thumbRaise[side] + clamp(0.0015 - over, 0, 0.006) * 12);
      // and the thumb turns about itself until its pad (the bone's +Z, the side it folds to) faces into the thing
      if (holding > 0.9 && shape.twist > 0) {
        const m = tipBone.matrixWorld.elements;
        const along = _f.set(m[4], m[5], m[6]).normalize();
        const pad = _p.set(m[8], m[9], m[10]);
        pad.addScaledVector(along, -pad.dot(along)).normalize();
        const into = _a.copy(normal).negate();
        into.addScaledVector(along, -into.dot(along)).normalize();
        const off = Math.atan2(along.dot(_d.crossVectors(pad, into)), pad.dot(into));
        this.thumbTwist[side] = clamp(this.thumbTwist[side] + clamp(off, -0.25, 0.25) * 0.5, -shape.twist, shape.twist);
      }
    }
    if (shape.tip) {
      // a fingertip comes to where the thumb can meet it
      this.thumbFlex[side] += (THUMB_FOLD - this.thumbFlex[side]) * 0.3;
      wrap[0] = clamp(wrap[0] + clamp(short, -0.01, 0.01) * 8, 0, 1.4);
    }

    grip.tilt = tilt;
    const upward = _a.copy(x).multiplyScalar(cos).addScaledVector(z, sin);
    const right = _d.crossVectors(upward, normal);
    grip.quaternion.setFromRotationMatrix(_m.makeBasis(right, upward, normal));
    grip.position.copy(point);
  }

  /**
   * Close the hand round a round thing that stands in the palm where `roundOffset` says: each finger joint bends until
   * the skin past it touches the thing, the thumb comes round the other way.
   */
  private solveRound(side: Side, free: number): void {
    const round = this.rounding[side]!;
    const grip = this.grip[side];
    const goal = this.hand[side];
    const holding = this.holdBlend[side];
    const size = this.handSize[side];
    const x = _gx.copy(goal.fingers).applyQuaternion(this.rootQuaternion).normalize();
    const y = _gy.crossVectors(_gz.copy(goal.palm).applyQuaternion(this.rootQuaternion), x).normalize();
    const z = _gz.crossVectors(x, y);
    const wrist = worldPosition(this.hands[side].bone, _gw);
    // up the thing is towards the thumb's side
    const up = _roll.copy(y).multiplyScalar(side === 'r' ? -1 : 1);
    const { along, out } = this.roundOffset(side, round.radius);
    const middle = _ref.copy(wrist).addScaledVector(x, along).addScaledVector(z, out);
    grip.position.copy(middle);
    grip.quaternion.setFromRotationMatrix(_m.makeBasis(_a.crossVectors(up, z), up, z));
    grip.local.set(along, 0, out);
    if (round.stands) {
      const { thing, height, share } = round.stands;
      const upright = _local.set(0, 1, 0).applyQuaternion(thing.quaternion);
      const away = upright.multiplyScalar(height).add(thing.position).sub(middle);
      // (only sideways: a hand held higher or lower on it changes nothing)
      away.addScaledVector(up, -away.dot(up));
      if (away.lengthSq() < 0.03 * 0.03) middle.addScaledVector(away, share);
    }
    /** how far a point (world) stands off the thing */
    const off = (point: THREE.Vector3): number => {
      _local.copy(point).sub(middle);
      const height = _local.dot(up);
      if (round.bar) _local.addScaledVector(z, -clamp(_local.dot(z), 0, round.bar));
      return _local.addScaledVector(up, -height).length() - (round.radius + round.slope * height) - round.clear;
    };
    const joints = this.fingers[side];
    const rolled = this.rolled[side];
    const gaps = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    for (const surface of this.surfaces[side]) {
      if (surface.group > 3) continue;
      const link = joints.findIndex((joint) => joint.bone === surface.bone);
      if (link < 0 || link > 11) continue;
      for (let i = 0; i < surface.points.length; i += 1) gaps[link] = Math.min(gaps[link], off(skinPoint(surface, i, _p)));
    }
    for (let finger = 0; finger < 4; finger += 1) {
      // what a joint moves: its own link and those past it
      let gap = 1;
      for (let j = 2; j >= 0; j -= 1) {
        const at = finger * 3 + j;
        gap = Math.min(gap, gaps[at] - ROUND.skin);
        // (radians for a metre: together the three close about the whole gap, a joint near the tip by more)
        const step = gap < 0 ? Math.max(gap, -0.012) * [5, 7, 11][j] : gap > 0.0005 ? Math.min(gap, 0.02) * [4, 5, 7][j] : 0;
        // (open wide, on the way there or away: straight, whatever is between them)
        if (round.clear > 0.02) rolled[at] += clamp((gap + round.clear < 0.002 ? -0.25 : 0.05) - rolled[at], -0.16, 0.16);
        else rolled[at] = clamp(rolled[at] + step, -0.25, ROUND.most[j]);
      }
    }
    // the thumb the other way: each of its three links goes as far round the thing as it is long, lying on it
    const thumb = this.thumbs[side];
    const thick = this.thumbSkin[side];
    this.poseThumb(side, free);
    thumb.joints[0].bone.updateMatrixWorld(true);
    let from = -1.4;
    for (let j = 0; j < 3; j += 1) {
      const { bone } = thumb.joints[j];
      const at = worldPosition(bone, _p);
      const end = j < 2 ? worldPosition(thumb.joints[j + 1].bone, _f) : _f.copy(thumb.pad).applyMatrix4(bone.matrixWorld);
      const length = end.distanceTo(at);
      const height = ROUND.up * size;
      const reach = round.radius + round.slope * height + Math.min(round.clear, 0.014) + thick[j];
      const spot = _c;
      const within = (turned: number): boolean => {
        spot.copy(middle).addScaledVector(up, height);
        // (along the side of a bar, not round it)
        if (round.bar && turned > 0) spot.addScaledVector(x, -reach).addScaledVector(z, Math.min(turned * reach, round.bar));
        else spot.addScaledVector(x, -Math.cos(turned) * reach).addScaledVector(z, Math.sin(turned) * reach);
        return spot.distanceTo(at) <= length;
      };
      const most = Math.min(from + 1.7, ROUND.thumb);
      let angle = most;
      while (angle > from && !within(angle)) angle -= 0.06;
      // (exactly there: in whole steps the thumb would twitch by some millimetres from one to the next)
      if (angle > from && angle < most) {
        for (let step = 0.03; step > 0.001; step /= 2) if (within(angle + step)) angle += step;
        within(angle);
      }
      from = angle;
      const delta = _q.setFromUnitVectors(end.sub(at).normalize(), _n.copy(spot).sub(at).normalize());
      const parent = bone.parent!.getWorldQuaternion(_r);
      const aimed = _s.copy(parent).multiply(bone.quaternion).premultiply(delta);
      bone.quaternion.slerp(aimed.premultiply(parent.invert()), holding);
      bone.updateMatrixWorld(true);
    }
    // a link lies on the thing with what is between its two ends, so both are moved: off it when it is in it, else onto it
    // (while the hand is still coming only off it: how thick a thumb is has to be known before it closes for the first time)
    if (round.clear > 0.03) return;
    const coming = round.clear > 0.004;
    const spare = round.clear - Math.min(round.clear, 0.014);
    const gaps3 = [1, 1, 1];
    for (const surface of this.surfaces[side]) {
      const link = thumb.joints.findIndex((joint) => joint.bone === surface.bone);
      for (let i = 0; link > 0 && i < surface.points.length; i += 1) gaps3[link] = Math.min(gaps3[link], off(skinPoint(surface, i, _p)) + spare - ROUND.skin);
    }
    for (let j = 0; j < 3; j += 1) {
      const gap = Math.min(j > 0 ? gaps3[j] : 1, j < 2 ? gaps3[j + 1] : 1);
      thick[j] = clamp(thick[j] - clamp(gap, -0.005, coming ? 0 : 0.004) * 0.4, 0.003, 0.034);
    }
  }

  /** Turn one thumb joint so the pad moves towards `target` (world), by `amount` of the way; with `about` only as far as turning about that axis does it. */
  private swing(thumb: Thumb, joint: number, target: THREE.Vector3, amount: number, about: THREE.Vector3 | null): void {
    const bone = thumb.joints[joint].bone;
    const at = worldPosition(bone, _p);
    const pad = _f.copy(thumb.pad).applyMatrix4(thumb.joints[2].bone.matrixWorld).sub(at).normalize();
    const delta = _q.setFromUnitVectors(pad, _n.copy(target).sub(at).normalize());
    if (about) {
      // the part of the turn that is about the axis
      const along = delta.x * about.x + delta.y * about.y + delta.z * about.z;
      delta.set(about.x * along, about.y * along, about.z * along, delta.w).normalize();
    }
    const parent = bone.parent!.getWorldQuaternion(_r);
    const aimed = _s.copy(parent).multiply(bone.quaternion).premultiply(delta);
    aimed.premultiply(parent.invert());
    bone.quaternion.slerp(aimed, amount);
    bone.updateMatrixWorld(true);
  }

  /** Rotate a bone by pitch (forward), yaw (to the left) and roll in seat space. */
  private turn(bone: THREE.Bone, pitch: number, yaw: number, roll: number): void {
    bone.parent!.updateWorldMatrix(true, false);
    const parent = bone.parent!.getWorldQuaternion(_r);
    // seat-space rotation expressed in world space: root * local * root^-1
    const delta = _q.copy(this.rootQuaternion).multiply(_t.setFromEuler(_euler.set(pitch, yaw, roll, 'YXZ'))).multiply(_t.copy(this.rootQuaternion).invert());
    const world = _s.copy(parent).multiply(bone.quaternion).premultiply(delta);
    bone.quaternion.copy(parent.invert()).multiply(world);
    bone.updateWorldMatrix(false, false);
  }

  /** Point `bone` so that `tip` lies along `direction` (world). */
  private aim(bone: THREE.Bone, tip: THREE.Bone, direction: THREE.Vector3): void {
    bone.updateWorldMatrix(true, false);
    tip.updateWorldMatrix(false, false);
    const from = worldPosition(tip, _x).sub(worldPosition(bone, _y)).normalize();
    const delta = _q.setFromUnitVectors(from, _z.copy(direction).normalize());
    const parent = bone.parent!.getWorldQuaternion(_r);
    const world = _s.copy(parent).multiply(bone.quaternion).premultiply(delta);
    bone.quaternion.copy(parent.invert()).multiply(world);
    bone.updateMatrixWorld(true);
  }

  /** Two-bone IK: put the limb's end at `target`, bending towards `pole`. */
  private solve(limb: Limb, target: THREE.Vector3, pole: THREE.Vector3): void {
    limb.upper.updateWorldMatrix(true, false);
    const origin = worldPosition(limb.upper, new THREE.Vector3());
    const toTarget = new THREE.Vector3().subVectors(target, origin);
    const a = limb.upperLength;
    const b = limb.lowerLength;
    const distance = THREE.MathUtils.clamp(toTarget.length(), Math.abs(a - b) + 0.01, a + b - 0.004);
    const direction = toTarget.normalize();
    const cos = THREE.MathUtils.clamp((a * a + distance * distance - b * b) / (2 * a * distance), -1, 1);
    const bend = new THREE.Vector3().copy(pole).addScaledVector(direction, -pole.dot(direction)).normalize();
    const joint = new THREE.Vector3().copy(origin).addScaledVector(direction, a * cos).addScaledVector(bend, a * Math.sqrt(1 - cos * cos));
    const end = new THREE.Vector3().copy(origin).addScaledVector(direction, distance);
    this.aim(limb.upper, limb.lower, new THREE.Vector3().subVectors(joint, origin));
    this.aim(limb.lower, limb.end, end.sub(joint));
  }

  /** Give a bone a world orientation from two directions. */
  private orient(target: Oriented, forward: THREE.Vector3, up: THREE.Vector3): void {
    const { bone } = target;
    bone.parent!.updateWorldMatrix(true, false);
    const world = basis(forward, up, _q).multiply(target.inverseRestBasis);
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(_r).invert()).multiply(world);
    bone.updateMatrixWorld(true);
  }
}
