import * as THREE from 'three';
import { I18N } from '../../../shared/i18n.ts';
import type { WorkAppId } from '../../../shared/constants.ts';
import { foley, type SoundName } from '../audio/foley.ts';
import type { CardFace } from '../stage/Cards.ts';
import { FACES, type Face } from '../stage/faces.ts';
import type { MenuStage } from '../stage/game/index.ts';
import { PhoneScreen, type PhoneView } from '../stage/game/phoneScreen.ts';
import type { Table } from '../stage/Table.ts';

type Point = readonly [number, number, number];

/** One staged shot: who does what, and the camera's slow straight way past it. Seconds from the cut. */
interface Take {
  seconds: number;
  eye: readonly [Point, Point];
  look: readonly [Point, Point];
  fov: number | readonly [number, number];
  /** how far along that way it is after so many seconds (0 to 1); without it at the same slow pace all the time */
  way?(t: number): number;
  /** the moment that is the still picture (reduced motion) */
  key: number;
  /** A Jie's own head: only where the camera is behind him */
  head: boolean;
  /** how the table is set before it: done in the dark, `settle` seconds of the table's own time pass before the cut */
  set?(story: Story): void;
  settle: number;
  cues: readonly (readonly [number, (story: Story) => void])[];
  /** the lamp over the table, 0 to 1 */
  lamp?(t: number): number;
}

/** the seat across lies, the one after him calls it (only the next player may), and it is he who has to open an app */
const LIAR = 2;
const CALLER = 3;
/** what he opens: his boss, on 飞鼠: 「其他人先撤，你留下来……」 */
const OPENS: WorkAppId = 'lark';
/** where the cards of the two before him lie: x, z, and how they are turned */
const LIES: readonly Point[] = [[-0.045, 0.2, 2.9], [0.03, 0.175, 0.25], [0.075, 0.225, 2.6]];
const HAND: CardFace[] = ['hidden', 'hidden', 'hidden', 'hidden', 'hidden'];

/** The tube's way of coming on: it catches on the second try. */
const catches = (t: number): number => (t < 0 ? 0 : t < 0.07 ? 0.55 : t < 0.18 ? 0.02 : t < 0.25 ? 0.75 : t < 0.31 ? 0.2 : Math.min(1, 0.75 + (t - 0.31) * 0.8));
const dips = (t: number): number => (t < 0 ? 1 : t < 0.06 ? 0.25 : t < 0.14 ? 0.8 : t < 0.2 ? 0.12 : Math.min(0.72, 0.12 + (t - 0.2) * 1.1));

const HIT = 2.4;
const smooth = (t: number): number => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
const TAKES: readonly Take[] = [
  {
    // four people under one lamp; the clock and the slogans over them
    seconds: 3.5,
    eye: [[0.54, 1.78, -2.62], [0.46, 1.7, -2.3]],
    look: [[0.02, 1.2, 0.9], [0.02, 1.17, 0.9]],
    fov: 49,
    key: 2.6,
    head: true,
    settle: 1.2,
    cues: [
      [0.55, (s) => s.sound('lampOn')],
      [1.5, (s) => s.table.aside(1, 'sigh', { intensity: 0.9, seconds: 1.6 })],
      [2.0, (s) => s.table.aside(CALLER, 'tap_table', { intensity: 0.7, seconds: 1.4 })],
    ],
    lamp: (t) => catches(t - 0.55),
  },
  {
    // from the glass: a card leaves his hand and lies there, face down
    seconds: 3.3,
    eye: [[0.28, 1.05, -0.4], [0.24, 1.03, -0.32]],
    look: [[0.05, 0.955, 0.7], [0.05, 0.955, 0.7]],
    fov: 62,
    key: 1.72,
    head: false,
    set: (s) => s.pile(),
    settle: 0.4,
    cues: [[0.3, (s) => s.table.playCards(LIAR, 1)]],
  },
  {
    // the next one does not believe it; the card turns over, and it is what he thought
    seconds: 3.5,
    eye: [[0.5, 1.2, -0.31], [0.46, 1.18, -0.25]],
    look: [[-0.2, 0.93, 0.3], [-0.2, 0.93, 0.3]],
    fov: 59,
    key: 1.62,
    head: false,
    set: (s) => {
      s.pile();
      s.table.playCards(LIAR, 1);
    },
    settle: 2.7,
    cues: [
      [0.2, (s) => s.table.act(CALLER, 'slam', LIAR)],
      [0.58, (s) => s.slam()],
      [0.62, (s) => s.table.reveal(['ddl'])],
      [1.05, (s) => s.caught()],
      [1.2, (s) => s.face(CALLER, FACES.smirk, 1.3)],
      [1.75, (s) => s.table.aside(CALLER, 'laugh', { intensity: 1, seconds: 1.9, target: LIAR })],
    ],
  },
  {
    // past his cheek to the phone: seven apps, one of them opens
    seconds: 4.2,
    eye: [[0.24, 1.27, 0.785], [0.21, 1.24, 0.73]],
    look: [[0.06, 1.03, 0.4], [0.078, 1.018, 0.4]],
    fov: [33, 28],
    way: (t) => 0.94 * smooth((t - 0.25) / 0.95) + 0.06 * Math.min(1, t / 4.2),
    key: 3.2,
    head: true,
    set: (s) => {
      s.table.takePhone(LIAR);
      s.phone({ kind: 'choose', checked: [], hover: null, left: null, total: 1, keys: false });
    },
    settle: 1.7,
    cues: [
      [0.05, (s) => s.watch()],
      [1.5, (s) => s.phone({ kind: 'choose', checked: [], hover: OPENS, left: null, total: 1, keys: false })],
      [1.9, (s) => s.open()],
      [HIT, (s) => s.hit()],
    ],
    lamp: (t) => dips(t - HIT),
  },
];

export const SHOTS = TAKES.length;

export interface StoryHooks {
  /** black over the picture, or not: every shot is set up behind it */
  cover(on: boolean): void;
  /** this shot is to be seen from now on */
  shot(index: number): void;
  end(): void;
}

/** What a frame of it looks like; the menus' view sets the camera and the lamp by it. */
export interface StoryFrame {
  eye: THREE.Vector3;
  yaw: number;
  pitch: number;
  fov: number;
  lamp: number;
}

const FROM = new THREE.Vector3();
const AT = new THREE.Vector3();

/**
 * The prologue: four short staged shots at the table that stands behind the menus, with the people who sit there. It
 * uses nothing but what the table can do in a match. Afterwards the table is again as the menus have it.
 */
export class Story {
  table!: Table;
  /** a still for every shot instead of a moving picture; it is drawn onto this */
  still: HTMLCanvasElement | null = null;

  private index = 0;
  private time = 0;
  private cue = 0;
  private stage: 'waiting' | 'dark' | 'set' | 'on' | 'over' = 'waiting';
  private darkFor = 0;
  private waited = 0;
  private screen: PhoneScreen | null = null;
  private readonly glow: THREE.PointLight | null;
  private glowTo = 0;
  private quiet = false;
  private heard: Table['touched'] = null;
  private readonly ear = { eye: new THREE.Vector3(), yaw: 0 };
  /** where his phone lies when nobody has moved it */
  private readonly phoneAt = new THREE.Object3D();

  constructor(
    private readonly run: MenuStage,
    private readonly lang: 'zh' | 'en',
    private readonly hooks: StoryHooks,
  ) {
    this.glow = (run.stage.scene.getObjectByName('phone glow') as THREE.PointLight | undefined) ?? null;
    hooks.cover(true);
  }

  get over(): boolean {
    return this.stage === 'over';
  }

  /** On to the next shot at once; after the last one it is over. */
  next(): void {
    if (this.stage === 'over') return;
    if (this.index + 1 >= TAKES.length) this.finish();
    else this.cutTo(this.index + 1);
  }

  /** Enough of it. The table is put back in the dark, before anybody sees it again. */
  finish(): void {
    if (this.stage === 'over') return;
    this.stage = 'over';
    this.hooks.cover(true);
    if (this.table && this.run.table === this.table) this.reset(1.4);
    this.release();
    this.hooks.end();
  }

  /** Called for every picture. Null: nothing to be seen yet, or no more. */
  frame(dt: number, settled: boolean): StoryFrame | null {
    if (this.stage === 'over') return null;
    const { table } = this.run;
    if (!settled || !table || table !== this.table) {
      // (the people at the table change with what the player goes as: whoever is there then plays it)
      if (this.stage !== 'waiting') this.cutTo(this.index);
      this.waited += dt;
      if (this.waited > 8) {
        this.finish();
        return null;
      }
      if (!settled || !table) return null;
      this.release();
      this.table = table;
      this.heard = table.touched;
      table.touched = (what, at, _, way) => {
        // (every shot is set up in the dark, and a still is not heard)
        if (this.stage !== 'on' || this.still || this.quiet) return;
        const to = at.clone().sub(this.ear.eye);
        const far = to.length();
        foley.play(what, { pan: ((-to.x * Math.cos(this.ear.yaw) + to.z * Math.sin(this.ear.yaw)) / Math.max(0.05, Math.hypot(to.x, to.z))) * 0.8, gain: Math.min(1, (0.75 / Math.max(0.3, far)) ** 0.8), wet: 0.03 + far * 0.07 }, way);
      };
      this.screen = new PhoneScreen(table.phones[LIAR], this.lang);
      this.phoneAt.position.copy(table.phones[LIAR].position);
      this.phoneAt.quaternion.copy(table.phones[LIAR].quaternion);
      this.stage = 'dark';
      this.darkFor = 0;
    }
    const take = TAKES[this.index];
    if (this.stage === 'dark') {
      // (one picture of black is on the screen before the work is done that a frame has no time for)
      this.darkFor += dt;
      if (this.darkFor < 0.06) return null;
      this.setUp(take);
      this.stage = 'set';
      if (this.still) {
        this.advance(take, take.key, true);
        this.copy(take);
      }
      return this.see(take, 0);
    }
    if (this.stage === 'set') {
      this.stage = 'on';
      this.hooks.shot(this.index);
      this.hooks.cover(false);
      if (this.still) this.time = 0;
    }
    if (this.still) this.time += dt;
    else this.advance(take, dt, false);
    if (this.time >= take.seconds) {
      this.next();
      return null;
    }
    return this.see(take, dt);
  }

  // ------------------------------------------------------------------ what happens in it

  /** The two before him have played already: their cards lie there, where the camera sees them, and his phone is out of the way. */
  pile(): void {
    const { table } = this;
    table.playCards(0, 1);
    table.playCards(1, 2);
    this.pass(4.4);
    table.played.forEach((card, i) => {
      const [x, z, turn] = LIES[i % LIES.length];
      card.position.set(x, card.position.y + i * 0.0006, z);
      card.rotation.z = turn;
    });
    table.phones[LIAR].position.set(-0.14, table.phones[LIAR].position.y, 0.42);
  }

  /** One of the faces the table has, on one of them; it goes when they do something else. */
  face(seat: number, face: Face, amount = 1): void {
    this.table.puppets[seat].faceGoal = Object.fromEntries(Object.entries(face).map(([key, value]) => [key, Math.min(1, value * amount)]));
  }

  /** His eyes are on the card, and it shows. */
  caught(): void {
    this.table.aside(LIAR, 'look_pile', { intensity: 1, seconds: 3 });
    this.face(LIAR, FACES.nervous, 1.15);
  }

  slam(): void {
    if (this.quiet) return;
    this.run.stage.shake(0.008);
  }

  open(): void {
    this.phone({ kind: 'opening', app: OPENS });
    this.sound('open');
  }

  /** (what they do is heard as at the table; only the way it is seen from here is another) */
  sound(what: SoundName): void {
    if (!this.quiet) foley.play(what);
  }

  phone(view: PhoneView): void {
    this.screen?.show(view);
    this.glowTo = 0.22;
  }

  watch(): void {
    this.table.performers.forEach((other, k) => k !== LIAR && other.notice(this.table.eyesAt[LIAR], 5));
  }

  hit(): void {
    this.phone({ kind: 'hit', app: OPENS, text: I18N[this.lang].bombMsgs[OPENS] });
    this.glowTo = 0.36;
    this.table.aside(LIAR, 'gulp', { intensity: 1, seconds: 1 });
    this.sound('hit');
    this.sound('lamp');
  }

  // ------------------------------------------------------------------ the work behind it

  private cutTo(index: number): void {
    this.index = index;
    this.stage = 'dark';
    this.darkFor = 0;
    this.hooks.cover(true);
  }

  /** Everyone as they sit while the menus are up, whatever was going on; `seconds` for the hands to get there. */
  private reset(seconds: number): void {
    const { table } = this;
    const phone = table.phones[LIAR];
    if (table.performers[LIAR].holdingPhone) {
      table.putPhone(LIAR);
      this.pass(0.8);
    } else {
      phone.position.copy(this.phoneAt.position);
      phone.quaternion.copy(this.phoneAt.quaternion);
    }
    this.screen?.show({ kind: 'idle' });
    this.glowTo = 0;
    if (this.glow) this.glow.intensity = 0;
    table.performers.forEach((performer) => performer.rest(false));
    // (a play that was cut short still lets its card go: only then are they taken off the table)
    this.pass(0.3);
    table.clearPlayed();
    table.performers.forEach((_, k) => table.setHand(k, HAND));
    this.pass(seconds);
  }

  private pass(seconds: number): void {
    const { stage } = this.run;
    Object.assign(stage.look, { yaw: 0, pitch: 0.2 });
    for (let left = seconds; left > 0; left -= 0.05) this.table.step(Math.min(0.05, left));
  }

  private setUp(take: Take): void {
    this.reset(0.8);
    this.table.performers.forEach((performer) => performer.rest(true));
    take.set?.(this);
    this.pass(take.settle);
    this.time = 0;
    this.cue = 0;
  }

  /** The shot's own time goes on; `step`: the table's too (otherwise the match has done that for this picture). */
  private advance(take: Take, seconds: number, step: boolean): void {
    this.quiet = step;
    const until = this.time + seconds;
    while (this.time < until) {
      const dt = step ? Math.min(0.05, until - this.time) : seconds;
      this.time += dt;
      while (this.cue < take.cues.length && take.cues[this.cue][0] <= this.time) {
        take.cues[this.cue][1](this);
        this.cue += 1;
      }
      if (step) this.pass(dt);
    }
    this.quiet = false;
  }

  private see(take: Take, dt: number): StoryFrame {
    const { table, screen, glow } = this;
    const { stage } = this.run;
    table.characters[0].root.visible = true;
    table.characters[0].setHeadVisible(take.head);
    const now = this.still ? take.key : this.time;
    const share = take.way?.(now) ?? Math.min(1, now / take.seconds);
    const fov = typeof take.fov === 'number' ? take.fov : THREE.MathUtils.lerp(...take.fov, share);
    const mix = (out: THREE.Vector3, [a, b]: readonly [Point, Point]): THREE.Vector3 => out.set(...a).lerp(AT.set(...b), share);
    const eye = mix(new THREE.Vector3(), take.eye);
    const way = mix(FROM, take.look).sub(eye).normalize();
    // the phone lights whoever holds it
    if (glow && screen) {
      const phone = table.phones[LIAR];
      if (this.glowTo > 0 && glow.parent !== phone) {
        phone.add(glow);
        glow.position.set(0, 0.01, 0.07);
      }
      glow.intensity = this.glowTo;
      if (dt === 0) glow.color.copy(screen.glow);
      else glow.color.lerp(screen.glow, 1 - Math.exp(-12 * dt));
    }
    // (the match steps the table before the next picture: A Jie looks ahead then, wherever the camera looks)
    queueMicrotask(() => {
      if (this.stage === 'over') return;
      Object.assign(stage.look, { yaw: 0, pitch: 0.2 });
      Object.assign(stage.lookGoal, { yaw: 0, pitch: 0.2 });
    });
    this.ear.eye.copy(eye);
    this.ear.yaw = Math.atan2(way.x, way.z);
    return { eye, yaw: this.ear.yaw, pitch: -Math.asin(way.y), fov, lamp: take.lamp?.(now) ?? 1 };
  }

  /** set by the view: draws one picture as `frame` says, at once */
  draw: ((frame: StoryFrame) => void) | null = null;

  private copy(take: Take): void {
    const { still } = this;
    const picture = this.run.stage.renderer.domElement;
    if (!still || !this.draw) return;
    this.draw(this.see(take, 0));
    still.width = picture.width;
    still.height = picture.height;
    // (in the same breath: the card forgets the picture once the page has shown it)
    still.getContext('2d')?.drawImage(picture, 0, 0);
  }

  private release(): void {
    this.screen?.dispose();
    this.screen = null;
    if (this.glow) {
      this.glow.intensity = 0;
      this.run.stage.scene.add(this.glow);
    }
    if (!this.table) return;
    this.table.touched = this.heard;
    this.table.characters[0].setHeadVisible(false);
  }

  /** The stage goes, or somebody else needs it. */
  dispose(): void {
    if (this.stage === 'over') return;
    this.stage = 'over';
    this.release();
  }
}
