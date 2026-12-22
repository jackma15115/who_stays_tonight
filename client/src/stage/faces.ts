/** A facial expression: ARKit shape key name to weight (0..1). */
export type Face = Record<string, number>;

/**
 * The expressions the table acting uses. Keys are referenced by name from Performer.ts: keep them.
 *
 * `neutral` is empty on purpose: every character brings a resting face of its own
 * (`rest_face` in its spec), and the shared style already rests the mouth level.
 * A smile lifts the upper lip so the upper teeth show: a smile over the lower teeth reads as a grimace.
 * The resting face holds the lips shut (`mouthClose`); faces that open the mouth take that back out
 * with a negative weight, or the teeth show as a thin white line.
 */
export const FACES: Record<string, Face> = {
  neutral: {},
  smirk: { mouthSmileLeft: 0.55, mouthSmileRight: 0.12, mouthDimpleLeft: 0.4, cheekSquintLeft: 0.35, eyeSquintLeft: 0.3, eyeSquintRight: 0.12, browOuterUpRight: 0.45, browDownLeft: 0.1 },
  focus: { browDownLeft: 0.18, browDownRight: 0.18, eyeSquintLeft: 0.26, eyeSquintRight: 0.26, mouthPressLeft: 0.16, mouthPressRight: 0.16, mouthPucker: 0.08 },
  accuse: {
    browDownLeft: 0.8,
    browDownRight: 0.8,
    eyeWideLeft: 0.35,
    eyeWideRight: 0.35,
    noseSneerLeft: 0.45,
    noseSneerRight: 0.45,
    jawOpen: 0.32,
    mouthClose: -0.2,
    mouthFunnel: 0.25,
    mouthUpperUpLeft: 0.3,
    mouthUpperUpRight: 0.3,
    mouthStretchLeft: 0.2,
    mouthStretchRight: 0.2,
  },
  nervous: {
    browInnerUp: 0.85,
    browOuterUpLeft: 0.2,
    browOuterUpRight: 0.2,
    eyeWideLeft: 0.4,
    eyeWideRight: 0.4,
    mouthStretchLeft: 0.45,
    mouthStretchRight: 0.45,
    mouthPressLeft: 0.3,
    mouthPressRight: 0.3,
    mouthFrownLeft: 0.25,
    mouthFrownRight: 0.25,
  },
  joy: {
    // wide before high: the corners go out and up, which stretches the upper lip thin over the teeth. (The upper-lip
    // shrug, or more of the upper-lip lift, turns that lip out into a thick dark trumpet.)
    mouthSmileLeft: 1,
    mouthSmileRight: 1,
    mouthStretchLeft: 0.32,
    mouthStretchRight: 0.32,
    mouthDimpleLeft: 0.2,
    mouthDimpleRight: 0.2,
    mouthUpperUpLeft: 0.45,
    mouthUpperUpRight: 0.45,
    mouthRollUpper: 0.2,
    jawOpen: 0.27,
    mouthClose: -0.2,
    // the eyes laugh with it: cheeks up, lower lids up, the upper ones a little down (more shuts the small eyes)
    cheekSquintLeft: 1,
    cheekSquintRight: 1,
    eyeSquintLeft: 0.85,
    eyeSquintRight: 0.85,
    eyeBlinkLeft: 0.02,
    eyeBlinkRight: 0.02,
    browInnerUp: 0.1,
    browOuterUpLeft: 0.25,
    browOuterUpRight: 0.25,
  },
  despair: {
    browInnerUp: 1,
    browDownLeft: 0.2,
    browDownRight: 0.2,
    mouthFrownLeft: 0.8,
    mouthFrownRight: 0.8,
    eyeBlinkLeft: 0.25,
    eyeBlinkRight: 0.25,
    eyeLookDownLeft: 0.5,
    eyeLookDownRight: 0.5,
    jawOpen: 0.08,
    mouthShrugLower: 0.4,
  },
};

/** What can show a face: the character it belongs to. */
interface FaceTarget {
  manifest: { faceKeys: string[] };
  setFace(name: string, value: number): void;
  /** how far the head is bent down (sine of the angle); without it the head counts as level */
  headBend?(): number;
  /** a lamp on the outfit that follows how its wearer is doing */
  glow?(dt: number, tense: number, glad: number): void;
  /** the character's resting amount of a key (added to whatever is set) */
  resting?(name: string): number;
}

/**
 * A resting smile (a smirk, a party grin, a dimple) is part of the person, but a frowning face does not keep it: tired, beaten,
 * angry or afraid, the corners come down. While the face frowns, these keys lose their resting amount.
 */
const REST_SMILE = new Set(['mouthSmileLeft', 'mouthSmileRight', 'mouthDimpleLeft', 'mouthDimpleRight', 'cheekSquintLeft', 'cheekSquintRight', 'mouthUpperUpLeft', 'mouthUpperUpRight', 'jawOpen']);

const BLINK = 0.2;
const BLINK_KEYS = new Set(['eyeBlinkLeft', 'eyeBlinkRight']);

/**
 * What the lids do when the eyes look up or down, as weights to add to a face. `lookDown` is how far the
 * eyeballs are turned below the head's own direction: the sine of that angle (negative looking up).
 *
 * An upper lid rides on the iris. When it stays where it was, white shows on one side of the iris and
 * the other side is cut off: a face half asleep, or smug. So the lid goes with the iris: an iris turned down by
 * `lookDown` sinks by as many eye radii, and so does the lid's edge, two thirds by the look-down key (0.26 radii at
 * full) and the rest by the blink key (0.8), which also lays the lashes down. Up by the look-up key, which also
 * lifts the lower lid, and some of the wide-eyed one.
 *
 * `bend` is how far the head itself is bent (the sine). Whoever sits opposite then looks onto the upper lids from
 * above, so a bent head gives up the droop of its resting face. It never opens the lids further than that: the
 * eyes look down there, and a lid that stays up shows a strip of white with the lashes across it.
 */
export function lidsForGaze(lookDown: number, bend = 0): { down: number; blink: number; up: number; wide: number } {
  const down = Math.max(0, lookDown);
  const up = Math.max(0, -lookDown * 1.6 - 0.03);
  const t = Math.max(0, Math.min(1, (bend - 0.12) / 0.3));
  const bent = t * t * (3 - 2 * t);
  return {
    down: Math.min(1, down * 2.4),
    blink: down * 0.38 - 0.22 * bent,
    up: Math.min(1, up * 2.2),
    wide: Math.min(0.5, up * 0.9),
  };
}

/** The keys `lidsForGaze` speaks of, by name. */
export const GAZE_LIDS: Record<string, keyof ReturnType<typeof lidsForGaze>> = {
  eyeLookDownLeft: 'down',
  eyeLookDownRight: 'down',
  eyeBlinkLeft: 'blink',
  eyeBlinkRight: 'blink',
  eyeLookUpLeft: 'up',
  eyeLookUpRight: 'up',
  eyeWideLeft: 'wide',
  eyeWideRight: 'wide',
};

/** What the mouth does at the loudest: open, and by turns wide and round (`wide` 0 to 1). */
const SPEECH: Record<string, (wide: number) => number> = {
  jawOpen: () => 0.37,
  mouthLowerDownLeft: (wide) => 0.12 + 0.16 * wide,
  mouthLowerDownRight: (wide) => 0.12 + 0.16 * wide,
  mouthUpperUpLeft: (wide) => 0.1 * wide,
  mouthUpperUpRight: (wide) => 0.1 * wide,
  mouthFunnel: (wide) => 0.34 * (1 - wide),
};
/** What keeps lips together gives way while they speak. */
const CLOSED = new Set(['mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthClose', 'mouthRollLower', 'mouthRollUpper']);

/**
 * Keeps a face alive between expressions: eases towards the wanted expression,
 * blinks (now and then twice), lets the lids follow the eyes when they look up or
 * down, and keeps the brows and lids from ever holding perfectly still.
 */
export class FaceLife {
  private readonly shown = new Map<string, number>();
  private blinkAt = 1 + Math.random() * 3;
  private blink = 0;
  /** where the lids are on their way after the eyes: the eyeball moves first */
  private lidDown = 0;
  private lidBend = 0;
  private again = false;
  private time = Math.random() * 100;
  /** each face drifts on its own rhythm */
  private readonly pace = 0.8 + Math.random() * 0.4;
  /** small, slow offsets, recomputed once a frame */
  private readonly drift: Record<string, number> = {};

  /** how loud its owner speaks now (0 to 1) */
  speech = 0;

  constructor(private readonly target: FaceTarget) {}

  /**
   * `goal` is the wanted expression, `rate` how fast to get there (1/s), `lookDown`
   * how far the eyeballs are turned below the head's own direction (the sine; negative looking up).
   */
  update(dt: number, goal: Face, rate: number, lookDown: number): void {
    this.time += dt * this.pace;
    this.blinkAt -= dt;
    if (this.blinkAt <= 0) {
      this.blink = BLINK;
      if (this.again) {
        this.again = false;
        this.blinkAt = 2 + Math.random() * 4.5;
      } else if (Math.random() < 0.18) {
        this.again = true;
        this.blinkAt = BLINK + 0.08;
      } else {
        this.blinkAt = 2 + Math.random() * 4.5;
      }
    }
    this.blink = Math.max(0, this.blink - dt);
    // lids drop fast and open a little slower
    const phase = 1 - this.blink / BLINK;
    const lid = this.blink > 0 ? (phase < 0.35 ? phase / 0.35 : 1 - (phase - 0.35) / 0.65) : 0;

    const t = this.time;
    const slow = Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.83 + 1.3) * 0.4;
    const other = Math.sin(t * 0.29 + 2.1) * 0.6 + Math.sin(t * 0.71 + 0.4) * 0.4;
    const drift = this.drift;
    drift.browInnerUp = 0.035 * Math.max(0, slow);
    drift.browOuterUpLeft = 0.03 * Math.max(0, other);
    drift.browOuterUpRight = 0.03 * Math.max(0, -other);
    drift.eyeSquintLeft = 0.04 * Math.max(0, -slow);
    drift.eyeSquintRight = drift.eyeSquintLeft;
    drift.mouthPressLeft = 0.03 * Math.max(0, other);
    drift.mouthPressRight = drift.mouthPressLeft;

    const k = 1 - Math.exp(-rate * dt);
    const trail = 1 - Math.exp(-9 * dt);
    this.lidDown += (lookDown - this.lidDown) * trail;
    this.lidBend += ((this.target.headBend?.() ?? 0) - this.lidBend) * trail;
    const lids = lidsForGaze(this.lidDown, this.lidBend);
    this.target.glow?.(dt, goal.browInnerUp ?? 0, Math.min(goal.mouthSmileLeft ?? 0, goal.mouthSmileRight ?? 0));
    const { speech } = this;
    // (syllables: about four a second, not quite even)
    const wide = 0.5 + 0.5 * Math.sin(this.time * 13 + 2 * Math.sin(this.time * 5.3));
    const frown = Math.max(this.shown.get('mouthFrownLeft') ?? 0, this.shown.get('mouthFrownRight') ?? 0);
    const glum = Math.min(1, Math.max(0, (frown - 0.05) / 0.15));
    for (const name of this.target.manifest.faceKeys) {
      const before = this.shown.get(name) ?? 0;
      const value = before + ((goal[name] ?? 0) - before) * k;
      this.shown.set(name, value);
      let shown = value + (drift[name] ?? 0);
      if (glum > 0 && REST_SMILE.has(name)) shown -= glum * (this.target.resting?.(name) ?? 0);
      if (speech > 0) shown = CLOSED.has(name) ? shown * (1 - speech) : Math.max(shown, shown * 0.6 + (SPEECH[name]?.(wide) ?? 0) * speech);
      const follow = GAZE_LIDS[name];
      // (it may go below 0: the resting face's own droop is added after it)
      if (BLINK_KEYS.has(name)) shown = lid > 0 ? Math.max(shown + lids.blink, lid) : shown + lids.blink;
      else if (follow) shown = Math.max(shown, lids[follow]);
      this.target.setFace(name, shown);
    }
  }
}
