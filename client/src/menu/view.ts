import * as THREE from 'three';
import { Character } from '../stage/Character.ts';
import { onStage, type MenuStage } from '../stage/game/index.ts';
import type { Stage } from '../stage/Stage.ts';
import { DeskPlate, type PlateWords } from './plate.ts';
import { Story, type StoryFrame, type StoryHooks } from './prologue.ts';
import { Sitter } from './sitter.ts';

/** Where the menu's camera stands. Angles in radians, `pitch` downwards; `shift` moves the picture (shares of its size). */
interface Shot {
  eye: THREE.Vector3;
  yaw: number;
  pitch: number;
  fov: number;
  shift: { x: number; y: number };
}

/**
 * The table; the same with a form on it; one person close; the screen on the wall, to the right behind the neighbour's
 * back; the glass before the player, seen from above.
 */
export type Place = 'table' | 'form' | 'person' | 'wall' | 'desk';

/** The picture on the wall's screen: its middle, its height (metres), and from where it is looked at. */
const SCREEN = { x: -5.89, y: 1.66, z: -1.4, height: 0.9, from: -1.25 };

type Base = { light: THREE.Light; full: number }[];
/** kept per stage: after a match the lamp may still be in the middle of a dip */
const lamps = new WeakMap<Stage, Base>();

/** how long the way to a view takes (seconds) */
const TURN: Record<Place, number> = { table: 0.5, form: 0.45, person: 0, wall: 0.6, desk: 0.45 };

const still = matchMedia('(prefers-reduced-motion: reduce)');
const shot = (x: number, y: number, z: number, yaw: number, pitch: number, fov: number, sx = 0, sy = 0): Shot => ({ eye: new THREE.Vector3(x, y, z), yaw, pitch, fov, shift: { x: sx, y: sy } });
const ease = (t: number): number => t * t * (3 - 2 * t);

/** how many people are kept ready in the locker room (a phone has less memory for them) */
const KEEP = matchMedia('(pointer: coarse)').matches ? 3 : 5;
/** the person at the table across: what the camera goes round, and from how far */
const PERSON = { x: 0, z: 0.8, far: 1.36 };

/**
 * The menus' own camera and light on the running stage (`onStage` in client/src/stage/game/index.ts). The match goes on
 * drawing it; while the menus are up every picture is seen from here. `release` gives it back as it was.
 */
export class MenuView {
  /** the room is there to be seen (still dark, if its people are not) */
  onRoom: (() => void) | null = null;

  private run: MenuStage | null = null;
  /** the stage is there (it loads after the menu) */
  private came: () => void = () => undefined;
  private readonly there = new Promise<void>((done) => {
    this.came = done;
  });
  private readonly stopWaiting: () => void;
  private place: Place = 'table';
  private readonly plate = new DeskPlate();
  /** the plate's shaders are made: it can be drawn without a wait */
  private plateDrawable = false;
  private words: PlateWords | null = null;
  private at: Shot = shot(0, 1.17, -0.72, 0, 0.16, 62);
  private from: Shot | null = null;
  private moved = 1;
  /** the view changes in the dark, not on the way */
  private cut = false;
  /** where on the page the wall's screen has to be (px): what is on it is laid there */
  private screen = { x: 0, y: 0, height: 0 };
  private clock = 0;
  private ready = false;
  private gone = false;

  // ---- light
  private lamp = 0;
  private lampGoal = 0;
  private lampRate = 6;
  private flicker = -1;
  /** the lamp's lights as the room set them */
  private base: Base | null = null;

  // ---- dragging
  private aimed = { yaw: 0, pitch: 0.16 };
  /** the picture is held by a finger or the mouse; only then what moves the stage's own goal is the player */
  private held = false;
  private readonly drag = { yaw: 0, pitch: 0, idle: 9 };

  // ---- the locker room
  private readonly sitters = new Map<string, Sitter>();
  private sitter: Sitter | null = null;
  private wanted = '';
  private readonly watcher = new THREE.Vector3(0, 1.17, -0.72);

  // ---- the prologue
  private story: Story | null = null;
  /** the table shows itself again after it: how long it stays dark first */
  private after = -1;
  /** whom to tell that it is over, once the dark room has been drawn: nothing of the last shot looks through */
  private told: { frames: number; run(): void } | null = null;

  constructor() {
    this.stopWaiting = onStage((run) => {
      this.detach(false);
      if (run) this.attach(run);
    });
  }

  private attach(run: MenuStage): void {
    this.run = run;
    const { stage } = run;
    this.plate.object.position.set(0, 0.7411, 0.06);
    stage.scene.add(this.plate.object);
    // (it comes with the menus, which may be after the stage had the shaders of all that was there made)
    this.plateDrawable = false;
    void stage.room.ready
      // (not once the menus are gone: what has been given back would come onto the card again)
      .then(() => (this.gone ? undefined : stage.prepare(this.plate.object)))
      .then(() => {
        this.plateDrawable = true;
      });
    if (this.words) this.plate.say(this.words, true);
    stage.renderer.domElement.addEventListener('pointerdown', this.hold);
    window.addEventListener('pointerup', this.letGo);
    window.addEventListener('pointercancel', this.letGo);
    run.frame = (dt) => this.frame(run, dt);
    this.came();
  }

  /** Off the stage; `back`: it goes on without the menus and gets its light and its own view again. */
  private detach(back: boolean): void {
    const { run } = this;
    this.run = null;
    if (!run) return;
    this.story?.dispose();
    this.story = null;
    this.tellEnd();
    this.sitters.forEach((sitter) => sitter.dispose());
    this.sitters.clear();
    this.sitter = null;
    this.next = null;
    this.plate.object.removeFromParent();
    run.stage.renderer.domElement.removeEventListener('pointerdown', this.hold);
    window.removeEventListener('pointerup', this.letGo);
    window.removeEventListener('pointercancel', this.letGo);
    if (back) this.light(run.stage, 1);
    this.base = null;
    this.ready = false;
    run.frame = null;
  }

  private readonly hold = (): void => {
    this.held = true;
  };
  private readonly letGo = (): void => {
    this.held = false;
  };

  /** Give the stage back exactly as the match expects it. */
  release(): void {
    this.gone = true;
    this.stopWaiting();
    this.detach(true);
    this.plate.dispose();
  }

  say(words: PlateWords): void {
    this.words = words;
    if (this.run) this.plate.say(words, !this.ready);
  }

  /** The wall's screen is to stand exactly here on the page. */
  fit(rect: { left: number; top: number; width: number; height: number }): void {
    // (a hair smaller: nothing of the real one looks out at its edges)
    this.screen = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, height: rect.height - 2 };
  }

  /**
   * Tell the prologue on the table (as soon as everyone is there). `still`: a still picture for each shot, drawn onto
   * this. Null while there is no stage.
   */
  tell(lang: 'zh' | 'en', still: HTMLCanvasElement | null, hooks: StoryHooks): Story | null {
    const { run } = this;
    if (!run) return null;
    this.story?.dispose();
    this.leave();
    const story = new Story(run, lang, {
      ...hooks,
      end: () => {
        // the room without its lamp first, then the title
        this.story = null;
        this.after = 0;
        this.lamp = 0;
        this.lampGoal = 0;
        this.flicker = -1;
        this.from = null;
        this.moved = 1;
        this.told = { frames: 2, run: hooks.end };
      },
    });
    story.still = still;
    story.draw = (frame) => {
      this.play(run, frame);
      run.stage.render(0, frame.eye, 0);
    };
    this.story = story;
    return story;
  }

  private tellEnd(): void {
    const { told } = this;
    this.told = null;
    told?.run();
  }

  /** The prologue's picture: its camera, its lamp, and nothing of the menus on the table. */
  private play({ stage }: MenuStage, frame: StoryFrame): void {
    this.clear();
    stage.tableSet.visible = true;
    this.plate.object.visible = false;
    this.light(stage, frame.lamp);
    // (the bar below is higher than the one above: the middle of the picture is the middle between them)
    const unit = THREE.MathUtils.clamp(window.innerHeight / 783, 1.15, 1.955);
    this.aim(stage, { eye: frame.eye, yaw: frame.yaw, pitch: frame.pitch, fov: frame.fov, shift: { x: 0, y: (14.5 * unit) / window.innerHeight } });
  }

  private aim({ camera, look, lookGoal }: Stage, at: Shot): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.aspect = width / height;
    // (a narrow window keeps the width of the view)
    camera.fov = width / height < 1.5 && this.place !== 'wall' ? THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(at.fov) / 2) * (1.5 / (width / height)))) : at.fov;
    if (at.shift.x || at.shift.y) camera.setViewOffset(width, height, at.shift.x * width, at.shift.y * height, width, height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    this.aimed = { yaw: at.yaw, pitch: at.pitch };
    Object.assign(lookGoal, this.aimed);
    Object.assign(look, this.aimed);
  }

  /** Go to a view. */
  go(place: Place): void {
    if (place === this.place) return;
    const cut = place === 'person' || this.place === 'person';
    this.place = place;
    this.from = { ...this.at, eye: this.at.eye.clone(), shift: { ...this.at.shift } };
    this.moved = still.matches ? 1 : 0;
    Object.assign(this.drag, { yaw: 0, pitch: 0, idle: 9 });
    this.cut = cut;
    if (cut) this.blackout();
  }

  /** The lamp goes out at once, and comes back when who is to be seen is there. */
  private blackout(): void {
    this.lampGoal = 0;
    this.lampRate = 26;
    this.flicker = -1;
  }

  // ------------------------------------------------------------------ people

  /**
   * Put someone across the table, already dressed. Resolves true when they are there, false when somebody else was
   * asked for in the meantime. Throws when they cannot be loaded.
   */
  async person(id: string, outfit: string | null): Promise<boolean> {
    const key = `${id}:${outfit ?? ''}`;
    if (key === this.wanted && this.sitter && this.sitters.get(key) === this.sitter) return true;
    this.wanted = key;
    this.next = null;
    // (dark at once: whoever sat there before is not who was asked for)
    this.blackout();
    await this.there;
    if (this.wanted !== key) return false;
    let sitter = this.sitters.get(key);
    if (!sitter) {
      const character = await Character.load(`/models/v2/${id}`, { outfit });
      if (this.gone || !this.run) return false;
      const known = this.sitters.get(key);
      if (known) sitter = known;
      else {
        sitter = new Sitter(id, this.run.stage, character, this.watcher);
        sitter.show(false);
        this.sitters.set(key, sitter);
      }
    }
    // (the last used go to the end; the longest unused leave)
    this.sitters.delete(key);
    this.sitters.set(key, sitter);
    for (const [old, other] of this.sitters) {
      if (this.sitters.size <= KEEP) break;
      if (other === this.sitter || old === this.wanted) continue;
      other.dispose();
      this.sitters.delete(old);
    }
    if (this.wanted !== key) return false;
    this.next = sitter;
    return true;
  }

  /** who comes in as soon as it is dark */
  private next: Sitter | null = null;

  /** Nobody there, until somebody is asked for. */
  empty(): void {
    this.wanted = '';
    this.next = null;
    this.blackout();
  }

  approve(): void {
    this.sitter?.approve();
  }

  /** Forget who was asked for (the locker room is left). */
  leave(): void {
    this.wanted = '';
    this.next = null;
  }

  /** Who sits across in the locker room leaves. */
  private clear(): void {
    this.sitter?.show(false);
    this.sitter = null;
  }

  // ------------------------------------------------------------------ the frame

  /** The room can be seen: from here on its lamp is the menus'. (The light probe turns it up for itself.) */
  private lit(stage: Stage): boolean {
    if (this.base) return true;
    if (!stage.open) return false;
    const { key, through, bounce } = stage.room;
    const known = lamps.get(stage) ?? [key, through, bounce].map((light) => ({ light, full: light.intensity }));
    lamps.set(stage, known);
    this.base = known;
    this.onRoom?.();
    return true;
  }

  private light(stage: Stage, level: number): void {
    if (!this.base) return;
    this.base.forEach(({ light, full }) => {
      light.intensity = full * level;
    });
    // (what shines by itself to stand for the lamp: its lens, its glare, the lit dust)
    stage.room.lampGlow.forEach((object) => {
      object.visible = level > 0.35;
    });
  }

  /** Where this view's camera is meant to be now, for this shape of screen. */
  private goal(): Shot {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const wide = aspect > 2;
    if (this.place === 'person') {
      // round the person: a slow way to and fro, and as far as the player drags
      const drift = still.matches ? 0 : Math.sin(this.clock * 0.23) * 0.14;
      const angle = THREE.MathUtils.clamp(this.drag.yaw * 0.9 + drift, -0.66, 0.66);
      const { far } = PERSON;
      // (tall or short, the eyes stay near the same place in the picture, and so does the table)
      const eyes = 1.17 + ((this.sitter?.eyeHeight ?? 1.17) - 1.17) * 0.5;
      const height = eyes - 0.03 + this.drag.pitch * 0.3;
      return {
        eye: new THREE.Vector3(PERSON.x + Math.sin(angle) * far, height, PERSON.z - Math.cos(angle) * far),
        yaw: -angle,
        pitch: Math.atan2(height - (eyes - 0.225), far),
        fov: 42,
        // (beside the card, and high enough that both hands lie free above the row of photos)
        shift: { x: wide ? 0.18 : 0.09, y: wide ? 0.065 : 0.055 },
      };
    }
    if (this.place === 'wall') {
      // straight on, and as near as the page wants it: what is laid over it lies on it
      const { screen } = this;
      const share = screen.height > 0 ? screen.height / window.innerHeight : 0.86;
      return {
        eye: new THREE.Vector3(SCREEN.from, SCREEN.y, SCREEN.z),
        yaw: -Math.PI / 2,
        pitch: 0,
        fov: THREE.MathUtils.radToDeg(2 * Math.atan(SCREEN.height / 2 / (SCREEN.from - SCREEN.x) / share)),
        shift: screen.height > 0 ? { x: 0.5 - screen.x / window.innerWidth, y: 0.5 - screen.y / window.innerHeight } : { x: 0, y: 0 },
      };
    }
    if (this.place === 'desk') return shot(0, 1.3, -0.55, 0, wide ? 1.0 : 1.08, wide ? 46 : 52);
    const drift = still.matches ? 0 : 1;
    const { clock, drag } = this;
    const pitch = (wide ? 0.17 : 0.16) + drag.pitch;
    return shot(Math.sin(clock * 0.19) * 0.012 * drift, 1.17 + Math.sin(clock * 0.27) * 0.004 * drift, -0.72, drag.yaw + Math.sin(clock * 0.16) * 0.01 * drift, pitch, 62);
  }

  /** One picture: who is there, the lamp, the camera. Answers where it is seen from. */
  private frame(run: MenuStage, dt: number): THREE.Vector3 {
    const { stage, table } = run;
    // (it stands still until there is something to see: the first picture is taken from exactly here)
    if (this.base) this.clock += dt;
    if (this.told && (this.told.frames -= 1) < 0) this.tellEnd();
    const lit = this.lit(stage);
    const settled = lit && run.settled && stage.peopled && stage.probed;
    if (settled) this.ready = true;
    if (this.story) {
      const told = this.story.frame(dt, settled);
      if (told) {
        this.play(run, told);
        return told.eye;
      }
      // (black: whatever is drawn is not seen)
      if (this.story) return this.at.eye;
    }

    // what the player has dragged since the last frame: the stage keeps it in its own goal
    const { drag } = this;
    const dragged = { yaw: stage.lookGoal.yaw - this.aimed.yaw, pitch: stage.lookGoal.pitch - this.aimed.pitch };
    if (this.held && this.place !== 'wall' && this.place !== 'desk' && Math.abs(dragged.yaw) + Math.abs(dragged.pitch) > 1e-5) {
      const person = this.place === 'person';
      drag.yaw = THREE.MathUtils.clamp(drag.yaw + dragged.yaw, person ? -0.75 : -0.5, person ? 0.75 : 0.5);
      drag.pitch = THREE.MathUtils.clamp(drag.pitch + dragged.pitch, person ? -0.5 : -0.16, person ? 0.6 : 0.22);
      drag.idle = 0;
    }
    drag.idle += dt;
    // left alone it goes back by itself
    if (drag.idle > 2.5) {
      const back = Math.exp(-1.4 * dt);
      drag.yaw *= back;
      drag.pitch *= back;
    }

    // ---- the lamp, and who sits there: people change while it is out
    const person = this.place === 'person';
    const dark = this.lamp < 0.02;
    const waiting = person ? this.next !== null || !this.sitter : !settled || !stage.tableSet.visible || this.sitter !== null;
    if (dark) {
      stage.tableSet.visible = !person;
      if (person) {
        if (this.sitter && !this.next && this.sitters.get(this.wanted) !== this.sitter) {
          this.sitter.show(false);
          this.sitter = null;
        }
        if (this.next) {
          this.sitter?.show(false);
          this.sitter = this.next;
          this.next = null;
          this.sitter.show(true);
          this.sitter.greet();
          this.on();
        }
      } else {
        this.clear();
        if (this.after >= 0) this.after += dt;
        if (settled && this.lampGoal === 0 && (this.after < 0 || this.after > (still.matches ? 0 : 0.55))) {
          this.after = -1;
          this.on();
        }
      }
    } else if (waiting && this.lampGoal > 0 && !settled) this.blackout();
    this.lamp += (this.lampGoal - this.lamp) * (1 - Math.exp(-this.lampRate * dt));
    let level = this.lamp;
    if (this.flicker >= 0) {
      // it catches on the second try, like the tube over there
      this.flicker += dt;
      const t = this.flicker;
      level = still.matches ? this.lamp : t < 0.07 ? 0.55 : t < 0.16 ? 0.02 : t < 0.22 ? 0.75 : t < 0.27 ? 0.25 : THREE.MathUtils.lerp(0.75, 1, Math.min(1, (t - 0.27) / 0.3));
      if (!still.matches) this.lamp = Math.max(this.lamp, level);
      if (t > 0.6) this.flicker = -1;
    }
    this.light(stage, Math.min(1, level));
    if (table) table.characters[0].root.visible = false;

    // ---- the camera
    const goal = this.goal();
    const hold = person !== (this.sitter !== null) && this.lamp > 0.05;
    if (this.from && !hold) {
      // (between the table and a person it is dark: a cut; otherwise a short move)
      this.moved = Math.min(1, this.moved + dt / (this.cut ? 0.001 : TURN[this.place]));
      const t = ease(this.moved);
      this.at = {
        eye: this.from.eye.clone().lerp(goal.eye, t),
        yaw: THREE.MathUtils.lerp(this.from.yaw, goal.yaw, t),
        pitch: THREE.MathUtils.lerp(this.from.pitch, goal.pitch, t),
        fov: THREE.MathUtils.lerp(this.from.fov, goal.fov, t),
        shift: { x: THREE.MathUtils.lerp(this.from.shift.x, goal.shift.x, t), y: THREE.MathUtils.lerp(this.from.shift.y, goal.shift.y, t) },
      };
      if (this.moved >= 1) this.from = null;
    } else if (!hold) this.at = goal;

    this.aim(stage, this.at);

    // everyone who looks at the player looks into the camera
    this.watcher.copy(this.at.eye);
    if (table) table.eyesAt[0].copy(this.at.eye);
    this.sitter?.step(dt);
    // (under the form it would only shine through)
    this.plate.object.visible = this.plateDrawable && ((this.place !== 'form' && this.place !== 'desk') || this.moved < 0.4);
    this.placePlate(hold);
    this.plate.step(dt, still.matches);
    return this.at.eye;
  }

  /** The lamp comes on. */
  private on(): void {
    this.lampGoal = 1;
    this.lampRate = 9;
    this.flicker = 0;
  }

  private placePlate(hold: boolean): void {
    const { object } = this.plate;
    const near = this.place === 'person' && !hold;
    // (before a person a smaller one, between their hands)
    object.position.set(0, 0.7411, near ? 0.49 : window.innerWidth > window.innerHeight * 2 ? 0.165 : window.innerHeight < 900 ? 0.11 : 0.07);
    object.scale.setScalar(near ? 0.62 : 1);
  }
}
