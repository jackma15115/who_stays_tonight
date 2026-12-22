import * as THREE from 'three';
import { Character } from './Character.ts';
import type { ItemAct } from './Items.ts';
import { PhoneActs } from './game/phoneActs.ts';
import { PhoneScreen } from './game/phoneScreen.ts';
import { Stuck } from './game/stuck.ts';
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH, FAN, type CardFace } from './Cards.ts';
import { findClipping, type ClipBox, type ClipRound, type ClipSolid } from './clip.ts';
import { mountStageHud } from './hud/index.ts';
import { OWN } from './Performer.ts';
import { GRIP, GRIPS, REST, type GripShape, type LegPose, type Stance } from './Puppet.ts';
import { LAYOUT, Stage } from './Stage.ts';
import { createTable, GLASS_THICK, HOLD, mountAsidePanel, outlineOf, PHONE, TABLE_ACTIONS, type TableAction } from './Table.ts';

const HANDS: CardFace[][] = [
  ['prd', 'ddl', 'joker', 'report', 'prd'],
  ['ddl', 'ddl', 'report', 'prd', 'joker'],
  ['report', 'prd', 'ddl', 'report', 'ddl'],
  ['prd', 'report', 'joker', 'ddl', 'prd'],
];

type Action = TableAction;
const ACTIONS = TABLE_ACTIONS;

/** What the player does at the table. */
export type PlayerAction = 'raise' | 'lower' | 'play' | 'slam' | 'phone';
const PLAYER_ACTIONS: readonly PlayerAction[] = ['raise', 'lower', 'play', 'slam', 'phone'];

/** The player's side of the table at one moment. */
export interface StageState {
  /** the player's seat */
  seat: number;
  /** the cards are up in the hand (not lying on the table) */
  holdingCards: boolean;
  /** how many cards the player has left */
  cards: number;
  /** in the middle of a gesture, or out of the round after a loss: nothing can be started */
  busy: boolean;
  /** what can be started right now */
  can: Record<PlayerAction, boolean>;
}

/**
 * What an interface drives the table with, at `window.__stage.controls`. State changes are told to `onChange`
 * listeners and as a `stage:change` event on `window` (its `detail` is the state), at most once a frame and only
 * when something in the state is different.
 */
export interface StageControls {
  readonly seat: number;
  readonly actions: readonly PlayerAction[];
  /** Whether the player can do this now. */
  can(action: PlayerAction): boolean;
  /** Do it, from the player's seat. False (and nothing happens) when it cannot be done now. */
  perform(action: PlayerAction): boolean;
  holdingCards(): boolean;
  state(): StageState;
  /** where the view points (radians: yaw to the left, pitch downwards) */
  look(): { yaw: number; pitch: number };
  /** Hear every change of the state. Returns what takes the listener off again. */
  onChange(listener: (state: StageState) => void): () => void;
  /** For developers: any seat, any action, at any time. Not for the player's interface. */
  readonly dev: {
    readonly actions: readonly Action[];
    readonly seats: number;
    /** the seat the developer keys act on */
    seat(): number;
    /** Choose that seat (also told as a `stage:select` event on `window`, detail `{ seat }`). */
    select(seat: number): void;
    perform(seat: number, action: Action): void;
    onSelect(listener: (seat: number) => void): () => void;
  };
}

/**
 * Vertical slice of the new look: one table, full-body characters, first-person
 * camera that can look down at your own legs. Open with `?stage` (optionally
 * `&cast=id,id,id,id`).
 */
export async function startStageDemo(container: HTMLElement): Promise<void> {
  container.style.cssText = 'position:fixed;inset:0;background:#05070b;overflow:hidden';
  const stage = new Stage(container);
  const params = new URLSearchParams(location.search);
  const cast = (params.get('cast') ?? 'lao_zhou,lao_zhou,lao_zhou,lao_zhou').split(',');
  const characters = await Promise.all(cast.slice(0, 4).map((id) => Character.load(`/models/v2/${id}`)));

  // stand-in heels, per seat or one for all, in millimetres: &heels=0,75,0,75
  const heels = (params.get('heels') ?? '').split(',').map(Number);
  // how the legs are kept, per seat or one for all: &legs=apart,together,crossed,apart (left out: by what is worn)
  const legs = (params.get('legs') ?? '').split(',').map((name) => (['apart', 'together', 'crossed'].includes(name) ? (name as LegPose) : undefined));
  const table = createTable(stage, cast, characters, { hands: HANDS, legs });
  table.items.load();
  const { puppets, fans, performers, held, phones, played, settling, feltTop, feltRadius, eye, act, giveHeels, step } = table;
  puppets.forEach((_puppet, k) => giveHeels(k, heels[k] ?? heels[0] ?? 0));

  // ---- the item mode's acts as a match does them, with what the phones show (for checks): one call for all of them
  let phoneActs: PhoneActs | null = null;
  let phoneClock = 0;
  // ---- out seats as a match has them (for checks): `__stage.stuck([1, 2, 3])`
  let stuck: Stuck | null = null;
  let stuckClock = 0;
  const tick = (dt: number): void => {
    step(dt);
    phoneActs?.update((phoneClock += dt));
    stuckClock += dt;
    stuck?.update(dt);
  };
  let changed = 0;
  let chased = 0;
  const useThing = (what: ItemAct | 'tissue' | 'boss_call', seat: number, target?: number): void => {
    if (!phoneActs) {
      const screens = phones.map((phone) => new PhoneScreen(phone));
      const acts = (phoneActs = new PhoneActs(screens));
      table.heard = (sound, k) => sound === 'switch' && acts.jam(k, ['teams'], phoneClock);
      table.called = (step, k) => {
        if (step === 'ring') acts.ring(phoneClock);
        else if (step === 'dots') acts.dots();
        else if (step === 'gone') acts.strike(phoneClock);
        else if (step === 'back') {
          acts.end(k);
          screens[k].show({ kind: 'idle' });
        }
      };
      screens.forEach((screen) => screen.show({ kind: 'choose', checked: ['teams'], hover: null, left: null, total: 1, keys: false }));
    }
    if (what === 'tissue') table.leave(seat, !table.left[seat]);
    else if (what === 'boss_call') {
      phoneActs.expect(target ?? seat, ['teams'], ['slack', 'gmail']);
      act(seat, 'point', target);
      table.call(target ?? seat);
    } else {
      if (what === 'chair') table.order.show(true);
      if (what === 'urge') chased += 1;
      const names = ['合同', '账单', '档案'];
      const was = names[changed % 3];
      if (what === 'change') changed += 1;
      table.useItem(seat, what, target, undefined, { change: { was, now: names[changed % 3], en: false }, count: chased });
    }
  };

  // ---- what an interface drives the table with
  // The player's side: what the player can do from seat 0, whether it can be done now, and word when that changes.
  // The developer's side (`dev`) is apart from it: any seat, any action, nothing refused.
  const state = (): StageState => {
    const performer = performers[0];
    const cards = fans[0].cards.length;
    const holding = performer.holdingCards;
    const free = !performer.engaged;
    return {
      seat: 0,
      holdingCards: holding,
      cards,
      busy: !free,
      can: { raise: free && !holding && cards > 0, lower: free && holding, play: free && holding && cards > 0, slam: free, phone: free },
    };
  };
  const listeners = new Set<(state: StageState) => void>();
  const selectListeners = new Set<(seat: number) => void>();
  let selected = 2;
  let told = '';
  /** Tell whoever listens, if the player's state is not what they were last told. */
  const tell = (): void => {
    const now = state();
    const key = JSON.stringify(now);
    if (key === told) return;
    told = key;
    listeners.forEach((listener) => listener(now));
    window.dispatchEvent(new CustomEvent('stage:change', { detail: now }));
  };
  const controls: StageControls = {
    seat: 0,
    actions: PLAYER_ACTIONS,
    can: (action) => state().can[action] === true,
    perform: (action) => {
      if (state().can[action] !== true) return false;
      act(0, action);
      tell();
      return true;
    },
    holdingCards: () => performers[0].holdingCards,
    state,
    look: () => ({ yaw: stage.look.yaw, pitch: stage.look.pitch }),
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dev: {
      actions: ACTIONS,
      seats: performers.length,
      seat: () => selected,
      select: (seat) => {
        if (!performers[seat] || seat === selected) return;
        selected = seat;
        selectListeners.forEach((listener) => listener(seat));
        window.dispatchEvent(new CustomEvent('stage:select', { detail: { seat } }));
      },
      perform: (seat, action) => {
        act(seat, action);
        tell();
      },
      onSelect: (listener) => {
        selectListeners.add(listener);
        return () => selectListeners.delete(listener);
      },
    },
  };

  // the player's action bar and look hint, and the developer panel (backquote, or &dev in the address)
  mountStageHud(container, controls);
  // every small act by hand (the B key, or &acts in the address)
  mountAsidePanel(container, table, params.has('acts'));

  // a second camera for close-ups of one hand (checks and screenshots only)
  const closeCamera = new THREE.PerspectiveCamera(30, 1, 0.02, 30);
  // the close-ups bring their own light, so a hand can be judged whatever the room looks like
  const closeLight = new THREE.PointLight(0xfff2e0, 0, 0, 1.2);
  stage.scene.add(closeLight);
  let close: { seat: number; side: 'l' | 'r'; from: THREE.Vector3; aim: THREE.Vector3 } | null = null;
  let free: { from: THREE.Vector3; at: THREE.Vector3 } | null = null;
  const draw = (dt: number): void => {
    stage.render(dt, eye, 0);
    if (free) {
      closeCamera.position.copy(free.from);
      closeCamera.aspect = stage.camera.aspect;
      closeCamera.updateProjectionMatrix();
      closeCamera.lookAt(free.at);
      closeLight.position.copy(closeCamera.position);
      stage.renderer.render(stage.scene, closeCamera);
      return;
    }
    if (!close) return;
    const seat = stage.seats[close.seat];
    const turn = seat.getWorldQuaternion(new THREE.Quaternion());
    const target = puppets[close.seat].grip[close.side].position.clone().add(close.aim.clone().applyQuaternion(turn));
    closeCamera.position.copy(target).add(close.from.clone().applyQuaternion(turn));
    closeCamera.aspect = stage.camera.aspect;
    closeCamera.updateProjectionMatrix();
    closeCamera.lookAt(target);
    closeLight.position.copy(closeCamera.position).add(new THREE.Vector3(0.08, 0.12, 0));
    stage.renderer.render(stage.scene, closeCamera);
  };

  const clock = new THREE.Clock();
  let frames = 0;
  let paused = false;
  const frame = (): void => {
    const dt = Math.min(clock.getDelta(), 0.05);
    if (!paused) tick(dt);
    tell();
    draw(dt);
    // (counted from when the room and everyone in it are drawn: the captures wait for the thirtieth)
    if (stage.peopled && stage.probed) frames += 1;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Small things that stand on the table (the room lists their boxes): no gesture may pass through them.
  // Read from the room's own description, in the room's space, as { name, centre | center | position, half | size, turn? };
  // nothing is added while the room lists none.
  const roomProps: ClipBox[] = [];
  const roomRounds: ClipRound[] = [];
  const roomInfo: Promise<Record<string, unknown> | null> = fetch('/models/room/room.json')
    .then((response) => (response.ok ? (response.json() as Promise<Record<string, unknown>>) : null))
    .catch(() => null);
  void roomInfo
    .then((info) => {
      const list = info?.props ?? info?.tableProps;
      if (!Array.isArray(list)) return;
      for (const [i, entry] of list.entries()) {
        const item = entry as Record<string, unknown>;
        const centre = (item.centre ?? item.center ?? item.position) as number[] | undefined;
        const half = (item.half ?? (Array.isArray(item.size) ? (item.size as number[]).map((v) => v / 2) : undefined)) as number[] | undefined;
        if (!centre || !half || centre.length < 3 || half.length < 3) continue;
        const object = new THREE.Object3D();
        object.position.fromArray(centre);
        object.rotation.y = Number(item.turn ?? item.yaw ?? 0) || 0;
        if (item.name === 'coffee') {
          // (a cup: its box has corners that it has not)
          object.position.y -= half[1];
          roomRounds.push({ name: 'prop:coffee', object, low: half[0], high: half[0], height: half[1] * 2 });
          continue;
        }
        object.updateMatrixWorld(true);
        roomProps.push({ name: `prop:${String(item.name ?? i)}`, object, half: new THREE.Vector3().fromArray(half), fixed: true });
      }
    })
    .catch(() => undefined);

  // What legs have to stay out of: the chairs and the table's base, both part of the baked room.
  const legSolids: ClipSolid[] = [];
  const solid = (parent: THREE.Object3D, name: string, centre: [number, number, number], half: [number, number, number], yaw = 0, pitch = 0, seat = false): void => {
    const object = new THREE.Object3D();
    object.position.fromArray(centre);
    object.rotation.set(pitch, yaw, 0, 'YXZ');
    parent.add(object);
    object.updateWorldMatrix(true, false);
    legSolids.push({ name, object, half: new THREE.Vector3().fromArray(half), seat });
  };
  // The chairs and the table's base, as the room lists them: boxes { name, centre, half, turn?, pitch?, seat? } in the
  // room's space, under `chairs` and `base`. A box marked `seat` is what the sitter's thighs rest on.
  const roomSolids = (list: unknown, prefix: string): void => {
    if (!Array.isArray(list)) return;
    for (const [i, entry] of list.entries()) {
      const item = entry as Record<string, unknown>;
      const centre = (item.centre ?? item.center ?? item.position) as number[] | undefined;
      const half = (item.half ?? (Array.isArray(item.size) ? (item.size as number[]).map((v) => v / 2) : undefined)) as number[] | undefined;
      if (!centre || !half || centre.length < 3 || half.length < 3) continue;
      const name = String(item.name ?? i);
      solid(stage.scene, name.startsWith(prefix) ? name : `${prefix}:${name}`, [centre[0], centre[1], centre[2]], [half[0], half[1], half[2]], Number(item.turn ?? item.yaw ?? 0) || 0, Number(item.pitch ?? 0) || 0, item.seat === true);
    }
  };
  void roomInfo.then((info) => {
    roomSolids(info?.chairs, 'chair');
    roomSolids(info?.base ?? info?.tableBase ?? info?.table_base, 'base');
  });

  // the dice game's things on the table: &dice in the address
  if (params.has('dice')) {
    table.setDice(true);
    table.diceSets.forEach((set) => set.set(Array.from({ length: 5 }, () => 1 + Math.floor(Math.random() * 6))));
  }

  // hooks for automated screenshots and checks
  const clipBoxes = (): ClipBox[] => {
    const card = new THREE.Vector3(CARD_WIDTH / 2, CARD_HEIGHT / 2, CARD_THICKNESS / 2);
    const boxes: ClipBox[] = [];
    // things in mid-air between a hand and the table are skipped: they are handed over, not held
    const inAir = new Set(settling.map((item) => item.object));
    held.forEach((hand) => hand.blending && hand.item && inAir.add(hand.item));
    fans.forEach((fan, k) => !fan.moving && fan.cards.forEach((object) => boxes.push({ name: `cards${k}`, object, half: card })));
    played.forEach((object) => !inAir.has(object) && boxes.push({ name: 'played', object, half: card }));
    held.forEach((hand, k) => hand.item && hand.item !== phones[k] && !inAir.has(hand.item) && boxes.push({ name: `held${k}`, object: hand.item, half: hand.item.userData.half ?? card }));
    phones.forEach((object, k) => object.visible && !inAir.has(object) && boxes.push({ name: `phone${k}`, object, half: new THREE.Vector3(PHONE.width / 2, PHONE.height / 2, PHONE.depth / 2) }));
    boxes.push(...roomProps);
    return boxes;
  };
  Object.assign(window, {
    __stage: {
      controls,
      aside: table.aside,
      acting: (seat: number) => performers[seat]?.acting ?? false,
      look: (yaw: number, pitch: number) => Object.assign(stage.lookGoal, { yaw, pitch }),
      act,
      table,
      dice: table.setDice,
      zoom: (fov: number | null) => stage.zoom(fov),
      frames: () => frames,
      /**
       * Look at one hand from close by: `from` is the camera's offset from the grip and `aim` shifts the point looked at,
       * both in that seat's space (x the player's left, z towards the table). `null` returns to the first-person view.
       */
      view: (shot: { seat: number; side: 'l' | 'r'; from: [number, number, number]; aim?: [number, number, number]; fov?: number; light?: number } | null) => {
        close = shot ? { seat: shot.seat, side: shot.side, from: new THREE.Vector3(...shot.from), aim: new THREE.Vector3(...(shot.aim ?? [0, 0, 0])) } : null;
        free = null;
        closeCamera.fov = shot?.fov ?? 30;
        closeLight.intensity = shot ? (shot.light ?? 0.5) : 0;
        characters[0].setHeadVisible(shot !== null);
      },
      info: () => stage.renderer.info.render,
      /** Freeze the action (the camera still moves), so one moment can be looked at from several sides. */
      pause: (on = true) => {
        paused = on;
      },
      /** Run the simulation ahead without drawing, for checks that need a settled pose. */
      /** A thing of the item mode, as a match has it used: `tissue` empties a seat (or brings it back), `boss_call` rings at `target`. */
      use: useThing,
      /** Seats out of the match (`beat`: they have just lost), doing what stuck.ts has them do; the seed is the match's name. */
      stuck: (seats: number[], seed = 'demo', beat = true) => {
        stuck ??= new Stuck({ table: () => table, now: () => stuckClock, scene: stage.scene });
        stuck.match(seed, 0);
        for (const k of seats) {
          if (beat) act(k, 'lose');
          else performers[k].outNow();
          stuck.out(k, k, cast[k], beat);
        }
      },
      stuckEnd: (losers: number[]) => stuck?.end(losers),
      stuckGlance: (at: [number, number, number], key = 0) => stuck?.glance(new THREE.Vector3(...at), key),
      stuckDoing: () => ({ doing: stuck?.doing() ?? {}, count: stuck?.count ?? null }),
      advance: (seconds: number) => {
        for (let t = 0; t < seconds; t += 1 / 60) tick(1 / 60);
      },
      /** Where characters pass through cards, phones or the table: a list of hits, worst first. */
      clip: () => {
        stage.scene.updateMatrixWorld(true);
        return findClipping(
          characters.map((character) => character.root),
          clipBoxes(),
          [
            { height: feltTop, thickness: GLASS_THICK, radius: feltRadius },
            { height: LAYOUT.tableHeight, thickness: GLASS_THICK, radius: LAYOUT.tableRadius },
          ],
          legSolids,
          [...table.rounds(), ...roomRounds],
        );
      },
      /** Change how a seat keeps its legs: a pose ('apart', 'together', 'crossed') or any part of a stance. */
      pressTimes: () => puppets.map((puppet) => Math.round(puppet.pressTime * 10) / 10),
      legs: (seat: number, stance: LegPose | Partial<Stance>) => puppets[seat]?.setStance(typeof stance === 'string' ? { pose: stance } : stance),
      /** Give a seat stand-in heels of that height (millimetres), once. */
      heels: giveHeels,
      /** What the legs are checked against: name, centre and half size of each solid (world, metres). */
      solids: () => legSolids.map(({ name, object, half }) => ({ name, centre: object.getWorldPosition(new THREE.Vector3()).toArray(), half: half.toArray() })),
      /**
       * Look from anywhere: `from` and `at` in the room's space. `null` returns to the first-person view. With `cut`,
       * nothing above that height is drawn (in any view), so the legs can be seen through where the table top is.
       */
      shot: (shot: { from: [number, number, number]; at: [number, number, number]; fov?: number; light?: number } | null) => {
        free = shot ? { from: new THREE.Vector3(...shot.from), at: new THREE.Vector3(...shot.at) } : null;
        close = null;
        closeCamera.fov = shot?.fov ?? 40;
        closeLight.intensity = shot ? (shot.light ?? 0) : 0;
        characters[0].setHeadVisible(shot !== null);
      },
      cut: (height: number | null) => {
        stage.renderer.clippingPlanes = height === null ? [] : [new THREE.Plane(new THREE.Vector3(0, -1, 0), height)];
      },
      /** Adjust the grip or fan constants live. */
      tune: (values: { rest?: Partial<typeof REST>; grip?: Partial<typeof GRIP>; shapes?: Record<string, Partial<GripShape>>; fan?: Partial<typeof FAN>; phone?: Partial<typeof HOLD.phone>; own?: { fan?: Partial<typeof OWN.fan>; phone?: Partial<typeof OWN.phone>; stretch?: number; take?: number }; card?: Partial<typeof HOLD.card> }) => {
        Object.assign(GRIP, values.grip);
        Object.assign(REST, values.rest);
        for (const [name, shape] of Object.entries(values.shapes ?? {})) Object.assign(GRIPS[name as keyof typeof GRIPS], shape);
        Object.assign(FAN, values.fan);
        Object.assign(HOLD.phone, values.phone);
        Object.assign(HOLD.card, values.card);
        Object.assign(OWN.fan, values.own?.fan);
        Object.assign(OWN.phone, values.own?.phone);
        if (values.own?.stretch) OWN.stretch = values.own.stretch;
        if (values.own?.take) OWN.take = values.own.take;
        HOLD.card.anchor = FAN.pinch;
        performers.forEach((performer) => {
          Object.assign(performer.holds.card, outlineOf(HOLD.card));
          Object.assign(performer.holds.phone, outlineOf(HOLD.phone));
        });
        puppets.forEach((puppet) => puppet.forgetGrips());
        return { GRIP, GRIPS, FAN, HOLD };
      },
      /** The solved grip of a hand, in millimetres. */
      grip: (seat: number, side: 'l' | 'r') => {
        const grip = puppets[seat].grip[side];
        return { local: grip.local.toArray().map((v) => Math.round(v * 1000)), tilt: Math.round(grip.tilt * 100) / 100, scale: Math.round(grip.scale * 100) / 100, state: puppets[seat].contactState(side) };
      },
      puppets,
      fans,
      held,
      /** where the player's eye is (world) */
      eye: () => stage.camera.getWorldPosition(new THREE.Vector3()).toArray(),
      /** Where world points come on the screen (CSS pixels), as drawn last. */
      screen: (points: [number, number, number][]) => {
        const canvas = stage.renderer.domElement;
        return points.map((p) => {
          const v = new THREE.Vector3(...p).project(stage.camera);
          return [((v.x + 1) / 2) * canvas.clientWidth, ((1 - v.y) / 2) * canvas.clientHeight, v.z];
        });
      },
      /** Render `count` frames back to back and return the mean milliseconds per frame, GPU included. */
      bench: (count = 60) => {
        const gl = stage.renderer.getContext();
        const pixel = new Uint8Array(4);
        const start = performance.now();
        for (let i = 0; i < count; i += 1) {
          step(1 / 60);
          draw(1 / 60);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        }
        return (performance.now() - start) / count;
      },
    },
  });
}
