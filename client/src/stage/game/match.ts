import * as THREE from 'three';
import { CHOOSE_TARGET_TIMEOUT_MS, ITEM_HOLD_MAX, ITEM_ROUNDS, MAX_PLAY_CARDS, PHONE_CHECK_TIMEOUT_MS, QUICK_SPEED, TURN_TIMEOUT_MS, type ItemId, type TargetCardType, type WorkAppId } from '../../../../shared/constants.ts';
import { I18N } from '../../../../shared/i18n.ts';
import type { CardType, ItemEvent, PublicGameState, PublicSeat, RevealInfo, SeatActFrame, SeatPoseFrame } from '../../../../shared/protocol.ts';
import { Character } from '../Character.ts';
import { CARD_HEIGHT, CARD_WIDTH, type CardFace } from '../Cards.ts';
import { mountActionBar, mountStageHud, onKeys, useLayer, type ActionBar, type ActionPrompt, type PlayerAction, type SeatAction, type StageHud, type StageTable, type TableState } from '../hud/index.ts';
import { letGo } from '../letGo.ts';
import { quality } from '../quality.ts';
import { Stage } from '../Stage.ts';
import { advance } from '../night.ts';
import { ASIDES, type Aside } from '../Performer.ts';
import { ITEM_SPOTS, type ItemSound } from '../Items.ts';
import { createTable, mountAsidePanel, PHONE, type ItemMore, type Table } from '../Table.ts';
import { APP_NAMES, APPS } from './apps.ts';
import { DiceGame, dieSvg } from './dice.ts';
import { AIMED, allowed, eventLine, isMoment, ITEM_TEXT, ItemTray, otherCards, targetsOf, whenOf } from './items.ts';
import { Glances } from './glances.ts';
import { Thinking } from './thinking.ts';
import { dye, tonesOf } from './twins.ts';
import { CAST, seatName } from './names.ts';
import { Others } from './others.ts';
import { outfitsOf, wornBy } from './outfits.ts';
import { PhoneActs } from './phoneActs.ts';
import { PhoneScreen } from './phoneScreen.ts';
import { soundEngine } from '../../audio/SoundEngine.ts';
import { voices } from '../../audio/voices.ts';
import { mutterAloud, mutterEnd } from '../../talk/mutters.ts';
import { tableTalk } from '../../talk/tableTalk.ts';
import { chatter, CHATTER, MUTTER, MUTTER_MS, PERSON } from './chatter.ts';
import { Hearing } from './hearing.ts';
import { iconSvg } from '../hud/icons.ts';
import { make, still } from '../hud/layer.ts';
import { stageNews } from './news.ts';
import { Plates, type PersonFacts } from './plates.ts';
import { plainLine, reactionOf } from './reactions.ts';
import { TargetPicker } from './target.ts';
import { Help, type Box } from './help.ts';
import { firstMatch } from './firstMatch.ts';
import { FlatFan } from './fan.ts';
import { flatHand } from './flatHand.ts';
import { Stuck } from './stuck.ts';
import { TrueCard } from './trueCard.ts';
import type { MenuStage, PlayerSide, SeatScreenPosition } from './index.ts';
import './game.css';

/** For trying out: `&wear=cos` puts everyone in that outfit, `&wear=cos,,cave,socialite` seat by seat (the player first, then to their left). */
const WEAR = new URLSearchParams(location.search).get('wear')?.split(',') ?? null;
const tryOn = async (id: string, outfit: string): Promise<string | null> => (outfit && (await outfitsOf(id)).includes(outfit) ? outfit : null);

export { CAST };
/** How far down the view goes (radians): at rest, and while the player decides, over their cards or over the dice. */
const REST = 0.16;
/**
 * The player's own loss: the view down to the hands (from, for seconds) and back up; the dark in and out (from, for seconds),
 * how much darker (exposure), and how far down the view goes (radians).
 */
const SLUMP = { down: [0.25, 1.3], up: [3.0, 1.1], dark: [0.15, 0.9], light: [3.1, 1.3], dim: 0.2, pitch: 0.62 } as const;
/** seconds after the loss that the phone of a player who is out comes up with the notice, and how far down the view goes for it */
const NOTICE_AFTER = 5.5;
const NOTICE_PITCH = 0.3;
/** seconds the notice stays up by itself before it goes back on the table (Space or a tap puts it away at once) */
const NOTICE_HOLD = 9;
/**
 * Somebody else opens a message: how long after the press (when the answer has come) it shows, with all seven still unread and with
 * two (never by what is in it); when a safe one's phone goes down after the answer came (inside the server's PHONE_SAFE_DELAY_MS, 3 s,
 * on the table again before the next thing); by how much the lens closes in on them meanwhile; how dark the edges of the picture go
 * then (0 to 1); and how bright the opening app's white light is in their face (the screen's light is 0.45 otherwise).
 */
const OPENING = { hold: [1.0, 1.25], safeDown: 2.1, closer: 0.07, edges: 1, glow: 1.2 } as const;
/** Where an app's tile is on the list, for the thumb of anyone else's hand: 0 the top row, 1 the bottom. */
const rowOf = (app: WorkAppId): number => {
  const index = APPS.indexOf(app);
  return (index < 3 ? 0 : 1 + Math.floor((index - 3) / 2)) / 2;
};
const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const REST_DICE = 0.18;
const OVER_CARDS = 0.3;
const OVER_DICE = 0.32;
/**
 * A phone held sideways: the thumbs' tiles are a fifth of the picture's height. A little lower and wider, so that the cards
 * at the table's edge lie above them and the wall clock is still in the picture.
 */
const LOW = { height: 480, fov: 69, rest: 0.24, over: 0.35 };
/** what the light on the marked person has beside the lamp's own colour */
const MARK = new THREE.Color(0xdfe6f2);
const FALLBACK = ['lao_zhou', 'vivian', 'a_jie', 'wang_jie'];

const faceOf = (card: CardType): CardFace => card.toLowerCase() as CardFace;
const hidden = (count: number): CardFace[] => Array.from({ length: Math.max(0, count) }, () => 'hidden' as const);

/** What of the match has been shown at the table already: each thing is performed once. */
interface Shown {
  room: string;
  round: number;
  play: string;
  reveal: string;
  phone: string;
  result: string;
  ended: boolean;
  turn: number;
  /** the round has its cards (item mode: some time after it has begun) */
  dealt: boolean;
  /** the last use of an item */
  item: number;
}

/**
 * A match at the new table. It is told the state of the match the way the old scene is (`syncState`), and makes the
 * performers show what changed: the deal, plays, a challenge with its reveal, the phone check, who is out, who won.
 * The player sits in the first seat; the others follow in table order. The player's own moves go out through
 * `PlayerSide.send`, and are shown like everyone's once the match says they happened.
 */
export class Match {
  private readonly stage: Stage;
  private table: Table | null = null;
  private tableCast = '';
  private wantedCast = '';
  private state: PublicGameState | null = null;
  private mySeat = 0;
  private player: PlayerSide | null = null;
  private shown: Shown | null = null;
  private dirty = false;
  private disposed = false;
  private clock = 0;
  /** no hand is put right before this time: the deal is still on its way */
  private dealtAt = 0;

  /** the cards the player has chosen (their own fan's cards), and the ones sent off to be played */
  private picks: THREE.Mesh[] = [];
  private sent: { picks: THREE.Mesh[]; at: number } | null = null;
  /** what the choice was made for: the round's card and the hand. Chosen ahead in others' turns, it goes when either changes */
  private pickedFor = '';
  /** the card the arrow keys are on (-1: none yet) */
  private cursor = -1;
  private challenged = 0;
  /** when the player's phone is up before their eyes: from then its apps can be chosen */
  private phoneAt = 0;
  private looked = false;

  // ---- the phone check
  /** every phone's screen, by table seat */
  private screens: PhoneScreen[] = [];
  /** what is done to the phones in the item mode; and the player's own phone is where they cannot read it (at their ear) */
  private phoneActs = new PhoneActs([]);
  private aside = false;
  /** the light of the one screen that is being looked at, on the face over it */
  /** The menus' way in (see `MenuStage`): `GameStage.menu` and `onStage` hand it out. */
  readonly menu: MenuStage = this.forMenus();
  private menuFrame: MenuStage['frame'] = null;
  private readonly glow = new THREE.PointLight(0xb9cdfd, 0, 0.9, 2);
  private glowSeat = -1;
  /** how far the light of somebody else's screen has gone up from their phone towards their face (0 to 1): an app opening */
  private glowLift = 0;
  private glowFrom = 0;
  /** the app under the pointer, and the one the player has asked to open */
  private appHover: WorkAppId | null = null;
  private appSent: { app: WorkAppId; at: number } | null = null;
  private appBar: ActionBar | null = null;
  private appBarKey = '';
  /** the player's view before it went to the phone, and the lens it is narrowed to while the phone is read */
  private lookBefore: { yaw: number; pitch: number } | null = null;
  private wideFov = 0;
  private readFov = 0;
  /** others keep their eyes on the seat whose phone is up */
  private watchAt = 0;
  /** the lamp over the table dips for a moment when someone is hit */
  private dip: { at: number; base: [number, number, number] } | null = null;
  /**
   * Somebody else's message pressed open and not shown yet (`press` to `endOpening`): their seat, until when (`clock`), and how long
   * it is held. What would tell what is in it waits for it: the AI players' acts and reactions, that seat's cards, the lines.
   */
  private opening: { k: number; until: number; hold: number; lens: boolean } | null = null;
  /** the edges of the picture darker while it is held (from `at` until `until`, then light again), and the layer that does it */
  private hush: { at: number; until: number } | null = null;
  private hushShown = -1;
  private readonly edges = make('div', 'v2-opening-edges');
  /** AI reactions that came while it was held: they come when it shows */
  private readonly withheld = new Set<string>();
  /** a line said once over the action bar, and until when */
  private said: { text: string; until: number } | null = null;
  /** when this match went live (the look hint is a first-seconds hint) and when it ended */
  private liveAt = -1;
  private endAt = -1;
  private wokeAt = 0;
  /** The view turned to a seat whose moment it is: where it was turned to, and where it was before. */
  private turned: { seat: number; yaw: number; pitch: number; before: { yaw: number; pitch: number } } | null = null;

  /** The view close to one place at the table (the dice under the cup, the count), and where it was before. */
  private near: { yaw: number; pitch: number; fov: number; before: { yaw: number; pitch: number } } | null = null;

  // ---- choosing who is punished (chaos mode), and the dice
  private picker: TargetPicker | null = null;
  private asked: { seat: number; at: number } | null = null;
  /** the seat that chooses, while it does; it points at its choice when the match has it */
  private chooser: number | null = null;
  private eyed = -1;
  private dice: DiceGame | null = null;

  /** the player's own cards flat along the bottom (the phone's way; `flatHand` switches it), and where they may lie */
  private flat: FlatFan | null = null;
  private flatRoom = { x: 0, width: 0, height: 0, at: -1, key: '', match: '', seen: [] as { left: number; right: number }[] };

  // ---- the item mode
  private tray: ItemTray | null = null;
  /** the item the player is about to use, and when one was sent off */
  private arm: ItemId | null = null;
  private itemSent = -9;
  /** the time there is for a choice before the deal, as it was when it came up (seconds) */
  private choiceTime = { key: '', total: 1 };
  /** the card the player has given to be shredded */
  private shredding: THREE.Mesh | null = null;
  /** in which round the player had to drop one */
  private dropped = 0;

  private dock: HTMLElement | null = null;
  /** from when the phones of those who are due buzz on the table (after a card that hits several) */
  private buzzFrom = 0;

  private readonly hudRoot: HTMLElement;
  private readonly help: Help;
  /** the card of the round that was dealt last, for the help */
  private dealtCard: string | null = null;
  private readonly hud: StageHud;
  private readonly note: HTMLElement;
  private readonly noteText = make('span', 'v2-note__text');
  private readonly noteTime = make('span', 'v2-note__time');
  private readonly noteLeft = make('i', 'v2-note__left');
  private readonly status = make('div', 'v2-status xb-glass');
  /** the round's true card over the middle of the table (computers; on a touch screen it is in the status line) */
  private readonly trueCard: TrueCard;
  private statusKey = '';
  /** how far the status line reaches (pixels), read when it changes */
  private statusSize = { w: 0, h: 0 };
  private corner = { w: 0, h: 0 };
  /** how far down the talk bar reaches (0: not there) */
  private bar = 0;
  private cornerAt = -9;

  // ---- the people's plates: what has been shown of them, and when a plate is up
  private plates: Plates | null = null;
  /** cans, unread messages and who is out, as far as the scene has shown them; held still until then */
  private readonly unread: Record<number, number> = {};
  private readonly gone: Record<number, boolean> = {};
  private factsFrom = 0;
  private pile = 0;
  /** all plates are asked for (Tab held, or the button on a touch screen), the person under the pointer, and when the player last turned the view */
  private all = false;
  private hovered: number | null = null;
  private turnedAt = -9;
  private talking: { id: string; seatIndex: number; text: string; isEmoji: boolean }[] = [];
  private readonly listeners = new Set<(state: TableState) => void>();
  private told = '';
  private readonly release: (() => void)[] = [];
  private readonly idleEye = new THREE.Vector3(0, 1.17, -0.72);
  private frames = 0;
  private frameMs = 0;
  /** what was shown and when (seconds on the match's own clock), for checks */
  readonly events: { at: number; kind: string; seat: number; info?: string }[] = [];
  private log(kind: string, seat: number, info?: string): void {
    this.events.push({ at: Math.round(this.clock * 100) / 100, kind, seat, info });
    if (this.events.length > 400) this.events.shift();
  }

  constructor(private readonly container: HTMLElement) {
    document.documentElement.classList.add('v2-stage');
    this.stage = new Stage(container);

    // the player's interface: the action bar on what the rules allow now
    this.hudRoot = document.createElement('div');
    this.hudRoot.className = 'v2-hud';
    document.body.appendChild(this.hudRoot);
    // (the edges of the picture while somebody else's message is being opened: under everything else of the interface)
    Object.assign(this.edges.style, { position: 'absolute', inset: '0', pointerEvents: 'none', opacity: '0', background: 'radial-gradient(ellipse 72% 68% at 50% 46%, rgba(2, 3, 6, 0) 38%, rgba(2, 3, 6, 0.6) 100%)' });
    this.hudRoot.prepend(this.edges);
    const table: StageTable = {
      state: () => this.tableState(),
      perform: (action) => this.perform(action),
      onChange: (listener) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
      },
      look: () => ({ yaw: this.stage.look.yaw, pitch: this.stage.look.pitch }),
      english: () => this.lang === 'en',
      dev: new URLSearchParams(location.search).has('dev')
        ? {
            seats: 4,
            seat: () => this.devSeat,
            select: (seat) => {
              this.devSeat = seat;
            },
            perform: (seat, action: SeatAction) => this.table?.act(seat, action),
            onSelect: () => () => undefined,
          }
        : undefined,
    };
    this.hud = mountStageHud(this.hudRoot, table);
    this.hud.show(false);
    // the apps on the phone, by key: a row in the action bar's place while there is a choice to make
    this.appBar = mountActionBar(this.hudRoot, { prompts: [], onAction: (id) => this.chooseApp(id as WorkAppId), idleAfter: 0, name: this.t('手机上的应用', 'Apps on the phone') });
    this.appBar.el.classList.add('v2-apps');
    this.appBar.el.style.display = 'none';
    this.release.push(
      onKeys(5, {
        down: (event, code) => {
          const digit = /^Digit([1-7])$/.exec(code);
          if (!digit || !this.choosing) return false;
          if (!event.repeat) this.chooseApp(APPS[Number(digit[1]) - 1]);
          return true;
        },
      }),
    );
    this.glow.name = 'phone glow';
    this.stage.scene.add(this.glow);
    this.stuck = new Stuck({ table: () => this.table, now: () => this.serverNow() / 1000, speed: () => this.speedNow, scene: this.stage.scene });
    // (with the table's things: made ready with them, and out of sight with them)
    this.trueCard = new TrueCard(this.stage.tableSet);
    this.release.push(() => this.trueCard.dispose());
    // what to do with the cards, said above the bar while it is the player's move
    const layer = useLayer(this.hudRoot);
    this.note = document.createElement('div');
    this.note.className = 'xb-hint xb-glass v2-note';
    this.note.hidden = true;
    this.note.append(this.noteText, this.noteTime, this.noteLeft);
    layer.dock.prepend(this.note);
    this.dock = layer.dock;
    this.status.hidden = true;
    layer.el.appendChild(this.status);
    this.help = new Help({
      root: layer.el,
      now: () => this.clock,
      t: (zh, en) => this.t(zh, en),
      lang: () => this.lang,
      // (not while the phone is before the player's eyes, a choice is theirs, or in the dice game)
      state: () => (this.live && !this.dice && this.lookBefore === null && !this.pointing && this.arm === null && !this.dropping && !this.breaking ? this.state : null),
      mySeat: () => this.mySeat,
      nameOf: (seat) => (seat === this.mySeat ? this.t('你', 'you') : this.nameOf(seat)),
      ready: () => this.shown?.dealt === true && !this.undealt && this.clock >= this.dealtAt,
      holding: () => this.table?.performers[0].holdingCards === true,
      mayCall: () => this.state?.lastPlay !== null && this.state?.lastPlay?.seat !== this.mySeat && !this.state?.items?.stamped,
      touch: () => this.hudRoot.querySelector('[data-input="touch"]') !== null,
      taken: () => this.taken(),
    });
    this.help.hand = () => this.player?.hand ?? [];
    this.release.push(() => this.help.dispose());
    this.plates = new Plates(
      layer.el,
      this.stage.camera,
      this.stage.renderer.domElement,
      (k) => this.table?.eyesAt[k],
      (k) => {
        const fan = this.table?.fans[k];
        return fan?.group.visible && this.table?.performers[k].holdingCards ? fan.cards.map((card) => card.getWorldPosition(new THREE.Vector3())) : [];
      },
    );
    this.release.push(() => this.plates?.dispose());
    // (the furthest clock of the match's people, as the server has it, run on from when it was read: the same on every page)
    this.stage.began = () => {
      const mark = this.live ? this.state?.night : undefined;
      return mark ? advance(mark.wall, (this.serverNow() - mark.at) / 1000) : null;
    };
    const letGo = (): void => {
      this.all = false;
    };
    window.addEventListener('blur', letGo);
    this.release.push(() => window.removeEventListener('blur', letGo));
    this.release.push(
      onKeys(7, {
        // (in a match Tab shows everyone's plate; with a panel or a dialog open it goes from field to field as ever)
        down: (_event, code) => {
          if (code !== 'Tab' || !this.live || this.state?.phase === 'lobby' || this.state?.phase === 'ended' || document.querySelector('.modal-backdrop, .v2-ui .xb-panel')) return false;
          this.all = true;
          return true;
        },
        up: (_event, code) => {
          if (code !== 'Tab' || !this.all) return false;
          this.all = false;
          return true;
        },
      }),
    );
    // whom to punish: the person looked at, pointed at, or by their number
    this.picker = new TargetPicker(layer.el, this.stage.camera, this.stage.renderer.domElement, (k) => this.table?.eyesAt[k]);
    this.release.push(() => this.picker?.dispose());
    this.release.push(
      onKeys(6, {
        down: (event, code) => {
          if (code !== 'Space' && code !== 'Enter') return false;
          this.settle();
          if (!this.pointing) return false;
          if (!event.repeat && this.picker?.current) this.chooseTarget(this.picker.current.seat);
          return true;
        },
      }),
    );
    // the player's items: a click or Q and E, then the use itself with the bar or on a person
    this.tray = new ItemTray(layer.el, (zh, en) => this.t(zh, en), (card) => I18N[this.lang].cards[card], (index) => this.pickItem(index));
    this.release.push(() => this.tray?.dispose());
    this.flat = new FlatFan(layer.el, {
      pick: (index) => {
        const card = this.table?.fans[0].cards[index];
        if (!card || !this.flatPickable()) return;
        this.settle();
        this.cursor = index;
        this.togglePick(card);
        this.tell();
      },
      raise: () => {
        this.settle();
        this.perform('raise');
      },
      t: (zh, en) => this.t(zh, en),
      name: (face) => I18N[this.lang].cards[face.toUpperCase() as CardType],
    });
    this.release.push(() => this.flat?.dispose());
    // (switched in the middle of a turn: what is chosen stays chosen)
    this.release.push(flatHand.subscribe(() => this.tell()));
    this.release.push(
      onKeys(6, {
        down: (event, code) => {
          if (!this.live || !this.state?.items) return false;
          if (code === 'Escape' && this.arm) {
            this.disarm();
            return true;
          }
          const place = ItemTray.place(code, this.dropping);
          if (place < 0 || !this.items[place]) return false;
          if (!event.repeat) this.pickItem(place);
          return true;
        },
      }),
    );
    // the cards by key, in anyone's turn while they are up: the arrows go along the hand, up takes one in or out of the choice
    this.release.push(
      onKeys(6, {
        down: (event, code) => {
          if (code !== 'ArrowLeft' && code !== 'ArrowRight' && code !== 'ArrowUp') return false;
          this.settle();
          const fan = this.table?.fans[0];
          if (!fan || !this.live || this.dice || this.choosing || this.pointing || this.sent || !this.table?.performers[0].holdingCards || !fan.inHand || fan.moving || !fan.cards.length) return false;
          if (this.cursor < 0 || this.cursor >= fan.cards.length) this.cursor = Math.floor((fan.cards.length - 1) / 2);
          else if (code === 'ArrowLeft') this.cursor = Math.max(0, this.cursor - 1);
          else if (code === 'ArrowRight') this.cursor = Math.min(fan.cards.length - 1, this.cursor + 1);
          if (code === 'ArrowUp' && !event.repeat) this.togglePick(fan.cards[this.cursor]);
          fan.point(this.cursor);
          this.tell();
          return true;
        },
      }),
    );
    this.release.push(() => layer.release());

    this.bindPicking();
    const timer = new THREE.Clock();
    const frame = (): void => {
      if (this.disposed) return;
      const started = performance.now();
      const passed = timer.getDelta();
      if (this.stage.peopled && this.tableCast === this.wantedCast) quality.frame(passed);
      const dt = Math.min(passed, 0.05);
      this.update(dt);
      this.frameMs += (performance.now() - started - this.frameMs) * 0.05;
      this.frames += 1;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    // for checks and pictures
    Object.assign(window, { __match: this });
  }

  private devSeat = 2;

  private forMenus(): MenuStage {
    const match = this;
    return {
      get stage() {
        return match.stage;
      },
      get table() {
        return match.table;
      },
      get settled() {
        return match.table !== null && match.tableCast === match.wantedCast;
      },
      get frame() {
        return match.menuFrame;
      },
      set frame(frame) {
        const had = match.menuFrame !== null;
        match.menuFrame = frame;
        if (frame || !had || match.disposed) return;
        // back to the player's own eyes, and everything there to be seen
        const { stage, table } = match;
        Object.assign(stage.lookGoal, { yaw: 0, pitch: 0.2 });
        Object.assign(stage.look, { yaw: 0, pitch: 0.2 });
        stage.camera.clearViewOffset();
        stage.zoom(null);
        stage.tableSet.visible = true;
        if (table) table.characters[0].root.visible = true;
      },
    };
  }

  // ------------------------------------------------------------------ what the game tells

  /** The server's time, as well as this page knows it (milliseconds). */
  private serverNow(): number {
    return Date.now() + (this.player?.offsetMs ?? 0);
  }
  private readonly glances = new Glances(() => this.serverNow());
  /** whoever is out sits on, stuck with tonight's overtime (stuck.ts) */
  private readonly stuck: Stuck;
  /** what an AI player does by itself while it thinks long, and its thumb on the phone (thinking.ts) */
  private readonly thinking = new Thinking({
    now: () => this.serverNow(),
    state: () => (this.live ? this.state : null),
    at: (seat) => this.at(seat),
    aside: (k, act, seconds, target) => {
      const done = this.table?.aside(k, act, { seconds, intensity: 0.5, target }) ?? false;
      this.acts[done ? 'done' : 'yielded'] += 1;
      return done;
    },
    thumb: (k, app, drag) => {
      const seat = this.seatsInOrder()[k];
      if (!seat || !this.table?.performers[k].holdingPhone || this.phoneActs.busy(k)) return false;
      this.screens[k]?.show({ kind: 'choose', checked: seat.checkedApps, hover: app, left: null, total: 1, keys: false, drag });
      // (the screen faces its holder: from across the table the hand tells it)
      this.table.performers[k].thumb(app === null ? null : rowOf(app), drag / 44);
      return true;
    },
    mutter: (k, seat, text, clip) => {
      // (only where no other bubble is up or due, and never while the player decides: chatter.ts)
      const id = `mutter-${this.clock}`;
      if (!chatter.claim(id, seat, MUTTER, performance.now(), MUTTER_MS)) return false;
      this.muttering = { k, seat, id, text, until: this.clock + MUTTER_MS / 1000, think: this.thinking.current };
      this.sayAll();
      // (heard quietly from the seat if it can begin into a silence; else the plate alone)
      if (clip) mutterAloud(seat, clip);
      return true;
    },
    who: (seat) => this.table?.cast[this.at(seat)] ?? null,
    lang: () => this.lang,
    talking: () => chatter.when(MUTTER, performance.now()) > performance.now(),
    said: (seat, since) => (this.saidAt[seat] ?? -1) >= since,
    t: (zh, en) => this.t(zh, en),
  });
  /** a few words under the breath of an AI player that thinks long: on its plate, never in the talk */
  private muttering: { k: number; seat: number; id: string; text: string; until: number; think: string | null } | null = null;
  /** when each seat last said something (server time), and the lines already counted */
  private readonly saidAt: Record<number, number> = {};
  private readonly heardLines = new Set<string>();

  syncState(state: PublicGameState | null, mySeat: number): void {
    if (!state) return;
    if (state.roomId !== this.state?.roomId) this.others.reset();
    this.state = state;
    this.mySeat = mySeat;
    this.dirty = true;
    this.thinking.match(`${state.roomId} ${state.startedAt ?? 0}`);
    this.stuck.match(`${state.roomId} ${state.startedAt ?? 0}`, state.startedAt ?? 0);
    this.glances.match(
      `${state.roomId} ${state.startedAt ?? 0}`,
      state.seats.map((seat) => ({
        k: this.at(seat.seat),
        seat: seat.seat,
        person: !seat.bot,
        here: seat.alive && state.items?.away[seat.seat] !== true,
      })),
    );
    this.seat(
      this.seatsInOrder().map((seat, k) => {
        const id = CAST[seat?.charId ?? ''];
        return id && seat ? { id, charId: seat.charId, outfitId: seat.outfitId, seat: seat.seat } : { id: FALLBACK[k], charId: '', outfitId: '', seat: null };
      }),
    );
  }

  setPlayer(player: PlayerSide): void {
    this.player = player;
    this.dirty = true;
  }

  /** What is being said now (lines and reactions, for as long as they are in the list). */
  talk(list: { id: string; seatIndex: number; text: string; isEmoji: boolean }[]): void {
    this.talking = list;
    for (const talk of list) {
      if (this.heardLines.has(talk.id)) continue;
      const bot = this.state?.seats.find((other) => other.seat === talk.seatIndex)?.bot !== false;
      // (an AI reaction while somebody else's message is being opened waits until what is in it shows: endOpening)
      const other = this.at(talk.seatIndex) !== 0;
      if (other && talk.isEmoji && bot && this.opening && this.clock < this.opening.until) {
        this.withheld.add(talk.id);
        continue;
      }
      this.withheld.delete(talk.id);
      this.heardLines.add(talk.id);
      // (one bubble of the others at a time, chatter.ts: an AI line was let through already, with its voice (talk/tableTalk.ts); an
      // AI reaction comes up only where nothing else is up or due, else never; what a person types or shows always does. The
      // player's own is beside the button and not counted)
      if (other) {
        const now = performance.now();
        if (talk.isEmoji && bot) {
          if (!chatter.claim(talk.id, talk.seatIndex, CHATTER, now)) {
            this.unsaid.add(talk.id);
            continue;
          }
        } else if (talk.isEmoji || !chatter.saying(talk.seatIndex, talk.text, now)) chatter.claim(talk.id, talk.seatIndex, PERSON, now);
      }
      this.saidAt[talk.seatIndex] = this.serverNow();
    }
    this.sayAll();
  }

  /** AI reactions that came while another bubble was up: never shown */
  private readonly unsaid = new Set<string>();

  private sayAll(): void {
    const list = this.talking;
    const mutter = this.muttering;
    for (const k of [0, 1, 2, 3]) {
      this.plates?.say(k, [
        ...list
          // (the player's own is said beside the button it comes from: MatchHud)
          .filter((talk) => k !== 0 && this.at(talk.seatIndex) === k && !this.unsaid.has(talk.id) && !this.withheld.has(talk.id))
          .map((talk) => {
            const reaction = reactionOf(talk.text);
            return { id: talk.id, icon: reaction?.icon ?? null, text: reaction ? this.t(reaction.zh, reaction.en) : plainLine(talk.text) };
          })
          .filter((talk) => talk.text !== ''),
        ...(mutter && mutter.k === k ? [{ id: mutter.id, icon: null, text: mutter.text }] : []),
      ]);
    }
  }

  /** Everyone's plate, for as long as it is asked for (the button on a touch screen). */
  showAll(on: boolean): void {
    this.all = on;
  }

  seatScreenPositions(): SeatScreenPosition[] {
    const { state, table } = this;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    if (!state || !table) return [];
    const point = new THREE.Vector3();
    return state.seats.map((seat) => {
      const k = this.at(seat.seat);
      if (k === 0) return { seatIndex: seat.seat, x: Math.round(width * 0.5), y: Math.round(height * 0.84), visible: true };
      point.copy(table.eyesAt[k]).setY(table.eyesAt[k].y + 0.19).project(this.stage.camera);
      const visible = point.z < 1 && Math.abs(point.x) < 1.05 && Math.abs(point.y) < 1.05;
      return { seatIndex: seat.seat, x: Math.round((point.x * 0.5 + 0.5) * width), y: Math.round((-point.y * 0.5 + 0.5) * height), visible };
    });
  }

  impact(type: string): void {
    this.stage.shake(type === 'p0' ? 0.03 : type === 'liar' ? 0.012 : 0.004);
  }

  /** A bot's small act. A seat in the middle of a play, a challenge or its phone does not do it. */
  /** The server's moment for a line under the breath (`Thinking.cue`). */
  mutterCue(seat: number): void {
    // (nobody to mutter for in the fast-forward)
    if (this.speedNow > 1) return;
    this.thinking.cue(seat);
  }

  seatAct(frame: SeatActFrame): void {
    this.thinking.heard(frame.seat, frame.ts, frame.durMs);
    // (while somebody else's message is being opened nobody reacts to it yet: what comes then is done once it shows, as long after it
    // as it came after the press)
    const { opening } = this;
    if (opening && this.clock < opening.until && this.table) {
      this.table.after(Math.max(opening.hold, opening.until - this.clock + 0.02), () => this.seatAct(frame));
      return;
    }
    const { table, state } = this;
    if (!table || !state || !this.live || !(ASIDES as readonly string[]).includes(frame.act)) return;
    const k = this.at(frame.seat);
    if (k === 0 || !state.seats[frame.seat]?.alive) return;
    const done = table.aside(k, frame.act as Aside, {
      // (in the fast-forward the table runs faster: the act lasts what the server meant)
      seconds: (frame.durMs / 1000) * this.speedNow,
      intensity: frame.intensity,
      target: frame.targetSeat === null ? null : this.at(frame.targetSeat),
    });
    this.acts[done ? 'done' : 'yielded'] += 1;
    this.lastAct = { seat: k, act: frame.act, done, at: this.clock };
  }

  /** what the other people at the table do between their moves, and whose page is not there */
  private readonly others = new Others();
  private readonly absent = new Set<number>();
  /** when each person last made a gesture (one that is held for a while comes many times) */
  private readonly posed: Record<number, number> = {};

  pose(frame: SeatPoseFrame): void {
    const seat = this.state?.seats[frame.seat];
    if (!seat || seat.bot || frame.seat === this.mySeat) return;
    this.others.hear(frame);
    // (whoever comes back is sent everybody's last one again: a nod from long ago is not made now)
    if (frame.gesture === 'none' || Date.now() + (this.player?.offsetMs ?? 0) - frame.ts > 4000 || this.clock - (this.posed[frame.seat] ?? -9) < 1.2) return;
    this.posed[frame.seat] = this.clock;
    const act = ({ nod: 'nod', shake: 'shake_head', stare: 'stare', shrug: 'shrug' } as Record<string, Aside>)[frame.gesture];
    if (act) this.seatAct({ seat: frame.seat, act, targetSeat: frame.lookAtSeat, durMs: act === 'stare' ? 2400 : 1300, intensity: 0.8, ts: frame.ts } as SeatActFrame);
  }

  /** Every frame: the player's head and cards go out to the others, and theirs are shown; whoever's page is not there stares ahead. */
  private othersFrame(): void {
    const { table, state, player, stage } = this;
    if (!table || !state || !this.live || !this.shown || state.phase === 'ended') return;
    // (while a phone is checked everybody else still has their cards, and may lay them down or take them up)
    const checking = state.phase === 'phone_check' || state.phase === 'phone_result' ? state.punishedSeat : null;
    const cards = (state.phase === 'playing' || checking !== null) && state.gameMode !== 'dice' && this.clock >= this.dealtAt;
    const mine = table.performers[0];
    const me = state.seats.find((seat) => seat.seat === this.mySeat);
    // (their hands are the match's own while they do something: what counts is how they hold them in between)
    if (player?.look && me?.alive) {
      if (cards && checking !== this.mySeat && !mine.engaged && (checking === null || table.fans[0].cards.length)) this.holdsUp = mine.holdingCards;
      const view = { yaw: stage.look.yaw + stage.spin, pitch: stage.look.pitch };
      const chosen = !this.turned && !this.near && !this.lookBefore;
      this.others.tell(this.clock, table, view, this.holdsUp || state.gameMode === 'dice', chosen, (k) => (this.mySeat + k) % 4, (pose) => player.look?.(pose));
    }
    this.seatsInOrder().forEach((seat, k) => {
      if (!seat || seat.bot || k === 0) return;
      const gone = !seat.connected;
      if (gone !== this.absent.has(seat.seat)) {
        if (gone) this.absent.add(seat.seat);
        else this.absent.delete(seat.seat);
        const name = this.nameOf(seat.seat);
        if (seat.alive) this.said = { text: gone ? this.t(`${name} 掉线了，AI 代打`, `${name} lost connection. AI plays for them`) : this.t(`${name} 回来了`, `${name} is back`), until: this.clock + 2.4 };
      }
      // (one whose message is still being opened is in until it shows)
      if ((seat.alive || this.opening?.k === k) && !this.away(k)) this.others.show(this.clock, table, k, seat.seat, gone, cards && checking !== seat.seat);
      else table.performers[k].attend(null);
    });
  }
  private holdsUp = false;
  /** when the player last played cards themselves */
  private playedAt = -99;

  /** for checks: how many of the bots' acts were performed, and how many gave way to a gesture */
  private readonly acts = { done: 0, yielded: 0 };
  private lastAct: { seat: number; act: string; done: boolean; at: number } | null = null;
  private asidePanel: { dispose(): void } | null = null;

  // ---- what is heard
  private hearing: Hearing | null = null;
  /** the seconds the player has left, while it is theirs to decide */
  private timeLeft: number | null = null;
  /** whose voices are there (the table and the language) */
  private voicesFor = '';
  /** the player's turn, and whether they can decide something: nobody talks into its first second */
  private mine = '';
  private hearFrame(dt: number): void {
    this.hearing?.frame(dt, (seat) => this.at(seat), this.live ? this.timeLeft : null);
    const { table, state } = this;
    const mine = `${state?.phase === 'playing' && state.turnSeat === this.mySeat} ${this.timeLeft !== null}`;
    if (mine !== this.mine && mine.includes('true')) tableTalk.hold('turn', 1000);
    this.mine = mine;
    // (while the player decides: one line of the others at most, and nothing under the breath: chatter.ts)
    chatter.deciding(this.live && state && mine.includes('true') ? `${state.roomId} ${state.round} ${state.phase} ${state.deadlineMs}` : null);
    if (!this.live || !table || !state) {
      if (this.voicesFor) voices.stop();
      this.voicesFor = '';
      return;
    }
    // (once the cards or the dice are out: what the match needs to begin has the line for itself)
    if (this.liveAt < 0 || this.clock - this.liveAt < 2.5 || this.clock < this.dealtAt) return;
    const key = `${this.tableCast}|${this.lang}`;
    if (key === this.voicesFor) return;
    this.voicesFor = key;
    const speaks = (seat: number): string | null => (this.state?.seats.find((other) => other.seat === seat)?.bot ? (this.table?.cast[this.at(seat)] ?? null) : null);
    voices.who = speaks;
    voices.from = (seat) => this.hearing?.voice(this.at(seat)) ?? { pan: 0, gain: 1, wet: 0.08 };
    voices.expect(this.lang, state.seats.map((seat) => speaks(seat.seat)).filter((who) => who !== null));
  }

  dispose(): void {
    this.disposed = true;
    document.documentElement.classList.remove('v2-stage', 'v2-live');
    this.screens.forEach((screen) => screen.dispose());
    this.appBar?.dispose();
    this.glow.removeFromParent();
    this.stuck.dispose();
    this.release.forEach((off) => off());
    this.dice?.dispose();
    this.hud.dispose();
    this.asidePanel?.dispose();
    this.hudRoot.remove();
    this.table?.dispose();
    this.stage.renderer.dispose();
    this.stage.renderer.domElement.remove();
  }

  // ------------------------------------------------------------------ seats and characters

  /** The table's seat (0 the player, then in table order) of a seat of the match. */
  private at(seat: number): number {
    return (seat - this.mySeat + 4) % 4;
  }

  /** The match's seats in the table's order. */
  private seatsInOrder(): (PublicSeat | undefined)[] {
    const seats = this.state?.seats ?? [];
    return [0, 1, 2, 3].map((k) => seats.find((seat) => this.at(seat.seat) === k));
  }

  /**
   * Have these four characters at the table, in what they have on (loaded once; the table before them stays until they
   * are there). Everyone is loaded dressed: a seat measures the sleeves when it is taken, so nobody changes at the table,
   * and other clothes are another table.
   */
  private seat(people: { id: string; charId: string; outfitId: string; seat: number | null }[]): void {
    const key = people.map(({ id, outfitId }) => `${id}:${outfitId}`).join(',');
    if (key === this.wantedCast) return;
    this.wantedCast = key;
    const cast = people.map(({ id }) => id);
    void Promise.all(people.map(({ id, charId, outfitId }, k) => (WEAR ? tryOn(id, WEAR.length === 1 ? WEAR[0] : (WEAR[k] ?? '')) : wornBy(id, charId, outfitId))))
      .then((outfits) => {
        const tones = tonesOf(people.map(({ id, seat }, k) => ({ id, seat, outfit: outfits[k] })));
        return Promise.all(
          people.map(async ({ id }, k) => {
            const outfit = outfits[k];
            // (an outfit that does not load must not keep the match away: their usual clothes instead)
            const character = await Character.load(`/models/v2/${id}`, { outfit }).catch((error: unknown) => {
              if (!outfit) throw error;
              console.warn('[v2] outfit did not load', id, outfit, error);
              return Character.load(`/models/v2/${id}`);
            });
            dye(character, id, tones[k]);
            return character;
          }),
        );
      })
      .then((characters) => {
        if (this.disposed || this.wantedCast !== key) {
          // (somebody else has come in the meantime)
          characters.forEach((character) => letGo(character.root));
          return;
        }
        this.table?.dispose();
        this.dice?.dispose();
        this.dice = null;
        this.table = createTable(this.stage, cast, characters, { hands: [[], [], [], []], legs: characters.map((character) => character.wornOutfit?.legs ?? undefined) });
        const { performers, eyesAt } = this.table;
        performers.forEach((performer, k) => {
          if (k) performer.guide = this.glances.guide(k, eyesAt);
        });
        this.screens.forEach((screen) => screen.dispose());
        this.screens = this.table.phones.map((phone) => new PhoneScreen(phone, this.lang, () => this.stage.clock));
        this.phoneActs = new PhoneActs(this.screens);
        this.aside = false;
        this.glowSeat = -1;
        // for developers (&dev): every small act by hand, at the B key
        this.asidePanel?.dispose();
        this.asidePanel = new URLSearchParams(location.search).has('dev') ? mountAsidePanel(this.hudRoot, this.table) : null;
        this.tableCast = key;
        this.table.heard = (what, k) => this.hearItem(what, k);
        this.table.called = (step, k) => this.hearCall(step, k);
        this.hearing = new Hearing(this.stage, this.table, () => this.live);
        this.shown = null;
        this.picks = [];
        this.sent = null;
        this.dirty = true;
      })
      .catch((error) => {
        console.error('[v2] characters failed to load', key, error);
        // (a dropped connection: asked for again, as long as it is still these four)
        window.setTimeout(() => {
          if (this.disposed || this.wantedCast !== key) return;
          this.wantedCast = '';
          this.seat(people);
        }, 2500);
      });
  }

  // ------------------------------------------------------------------ the match, shown

  private get live(): boolean {
    return this.state !== null && this.state.phase !== 'lobby' && this.player?.inGame === true;
  }

  /** Before the deal: whoever holds three items drops one, then the secret choice whether to sit the round out. */
  private get undealt(): boolean {
    return this.state?.phase === 'item_discard' || this.state?.phase === 'item_break';
  }

  /** This seat sits the round out. */
  private away(k: number): boolean {
    const seat = this.seatsInOrder()[k];
    return seat !== undefined && this.state?.items?.away[seat.seat] === true;
  }

  /** The cards a seat of the table should hold now, as the match has them. */
  private handOf(k: number): CardFace[] {
    const seat = this.seatsInOrder()[k];
    if (!this.live) return hidden(5);
    if (this.state?.gameMode === 'dice') return [];
    if (!seat || !seat.alive) return [];
    if (k === 0 && this.player) return this.player.hand.map(faceOf);
    return hidden(seat.handCount);
  }

  private deal(): void {
    const { table } = this;
    if (!table) return;
    const order = this.seatsInOrder();
    // (a new round is looked at from the player's own place, whatever the view was on)
    const { turned } = this;
    if (turned) table.after(1, () => this.turned === turned && this.turnBack(turned.seat));
    let last = 0;
    order.forEach((seat, k) => {
      if (this.live && (!seat || !seat.alive || this.away(k))) return;
      const at = 0.2 + k * 0.24;
      last = at;
      // (everyone's cards come down in front of them; the others pick theirs up, the player when they choose to)
      table.after(at, () => table.deal(k, this.handOf(k)));
      // (a person at another screen does as they do)
      if (k !== 0 && this.live) table.after(at + 0.9 + (((seat?.seat ?? k) * 0.37 + this.state!.round * 0.21) % 1) * 0.8, () => (!seat || seat.bot || !seat.connected || this.others.holds(seat.seat)) && table.act(k, 'raise'));
    });
    this.dealtAt = this.clock + last + 0.6;
    if (this.state && this.live) {
      this.help.dealt(this.state, this.dealtCard, this.dealtCard === null ? 0.4 : last + 1.2);
      this.dealtCard = this.state.targetCard;
    }
    this.holdsUp = false;
    this.log('deal', -1, `round ${this.state?.round ?? 0}`);
    this.picks = [];
    this.sent = null;
  }

  /** What has just come in is put on the table before the player's move is looked at: a key pressed in between is not lost. */
  private settle(): void {
    if (!this.dirty || !this.table || this.tableCast !== this.wantedCast) return;
    this.dirty = false;
    this.apply();
  }

  private apply(): void {
    const { table, state } = this;
    if (!table || !state || this.tableCast !== this.wantedCast) return;
    const live = this.live;
    // (cards chosen ahead, in somebody else's turn, are let go when the round's card or the hand changes)
    const pickedFor = `${state.roomId} ${state.round} ${state.targetCard} ${(this.player?.hand ?? []).join(',')}`;
    if (pickedFor !== this.pickedFor) {
      this.pickedFor = pickedFor;
      this.cursor = -1;
      if (this.picks.length && !this.sent) this.choose([]);
    }
    document.documentElement.classList.toggle('v2-live', live);
    this.hud.show(live);
    // (a page that comes when the player is out already has no loss and no notice to show first)
    if (live && this.firstSeen !== this.matchKey) {
      this.firstSeen = this.matchKey;
      this.outAtFirst = state.seats.find((seat) => seat.seat === this.mySeat)?.alive === false;
    }
    this.outFrame();
    if (live && !this.looked) {
      // (the wall clock and the banners over the room can be read, and the middle of the table is in view)
      this.looked = true;
      this.leaning = this.rest;
      this.stage.lookGoal.pitch = this.rest;
      this.turned = null;
    }
    const dice = live && state.gameMode === 'dice';
    // (at rest the plate with the bid has to clear the action bar and the wall clock the edge: see REST_DICE)
    if (this.wideFov === 0) this.stage.widen(this.low ? LOW.fov : dice && this.stage.camera.aspect < 2 ? 66 : 62);
    // before a match an empty chair is an empty chair
    // (whoever sits a round out is not on theirs either: the lamp stutters, and they are gone, or back)
    const there = (k: number): boolean => this.state?.phase !== 'lobby' || this.seatsInOrder()[k] !== undefined;
    const gone = (k: number): boolean => this.live && this.away(k) && this.state?.phase !== 'ended';
    [0, 1, 2, 3].forEach((k) => {
      if (table.left[k] !== gone(k)) {
        if (!live || this.shown?.room !== state.roomId) table.leave(k, gone(k));
        else {
          this.dipLamp();
          table.after(0.22, () => table.leave(k, gone(k)));
        }
      } else if (k !== 0 && !gone(k)) table.show(k, there(k));
    });
    if (state?.gameMode === 'items') table.items.load();
    if (dice !== (this.dice !== null)) {
      // the dice game has its own things on the table
      this.dice?.dispose();
      this.dice = dice ? this.diceGame() : null;
      this.shown = null;
      table.setDice(dice);
    }
    if (!live) {
      // the menus: a table waiting, cards face down in front of everyone
      if (this.shown || !table.fans[1].cards.length) {
        this.shown = null;
        this.stuck.clear();
        table.clearPlayed();
        table.clearItems();
        table.performers.forEach((performer, k) => {
          table.setHand(k, hidden(5));
          performer.rest(false);
        });
      }
      return;
    }

    if (this.dice) {
      const fresh = !this.shown || this.shown.room !== state.roomId;
      if (fresh) {
        this.stuck.clear();
        table.performers.forEach((performer) => performer.rest(false));
        this.shown = { room: state.roomId, round: state.round, play: '', reveal: '', phone: '', result: '', ended: false, turn: -1, dealt: true, item: 0 };
        this.endAt = -1;
      }
      if (fresh) this.factsFrom = 0;
      this.dice.sync(state, this.mySeat, this.player?.dice ?? [], fresh);
      if (state.phase !== 'ended') this.nextMatch();
      return;
    }

    const playKey = state.lastPlay ? `${state.round}:${state.pileCount}:${state.lastPlay.seat}` : '';
    const reveal = state.reveal;
    const revealKey = reveal ? `${state.round}:${state.pileCount}:${reveal.accuserSeat}>${reveal.targetSeat}` : '';
    const punished = state.phase === 'phone_check' ? state.punishedSeat : null;
    // (in the item mode the same seat can owe several, one after the other)
    const phoneKey = punished !== null ? `${state.round}:${punished}:${state.seats[punished]?.checkedApps.length ?? 0}:${state.punishQueue.length}` : '';
    const event = state.items?.event ?? null;
    const result = state.phase === 'phone_result' ? state.phoneResult : null;
    const resultKey = result ? `${state.round}:${result.seat}:${result.app}` : '';

    if (!this.shown || this.shown.room !== state.roomId) {
      // the first sight of this match: nothing that happened before is played again
      table.clearPlayed();
      table.clearItems();
      // (but whoever has to open a message now is seen to take their phone, and a match that is over still ends)
      this.shown = { room: state.roomId, round: state.round, play: playKey, reveal: revealKey, phone: '', result: resultKey, ended: false, turn: -1, dealt: !this.undealt, item: event?.n ?? 0 };
      this.absent.clear();
      state.seats.forEach((seat) => !seat.bot && !seat.connected && this.absent.add(seat.seat));
      if (state.phase === 'playing' && state.pileCount === 0) {
        table.performers.forEach((performer, k) => {
          table.setHand(k, []);
          performer.rest(false);
        });
        this.deal();
      } else {
        table.performers.forEach((performer, k) => {
          // (in the item mode the match begins before anybody has cards)
          table.setHand(k, this.undealt ? [] : this.handOf(k));
          performer.rest(!this.undealt);
        });
        this.stuck.clear();
        this.seatsInOrder().forEach((seat, k) => {
          if (!seat || seat.alive) return;
          // (out already: they sit there stuck, no loss is played again; the player's own seat has its loss)
          if (k === 0) table.act(k, 'lose');
          else {
            table.performers[k].outNow();
            this.stuck.out(k, seat.seat, table.cast[k] ?? '', false);
          }
        });
        this.lieBy(state);
      }
    }
    const shown = this.shown;

    if (state.round !== shown.round) {
      shown.round = state.round;
      table.clearPlayed();
      if (!table.items.empty) {
        // (what was used is gone when the lamp is back)
        this.dipLamp();
        table.after(0.22, () => table.clearItems());
      }
      // (whoever is still in sits up for the new round)
      this.seatsInOrder().forEach((seat, k) => seat?.alive && table.performers[k].rest(false));
      shown.dealt = false;
      this.untold = 0;
      this.arm = null;
      this.itemSent = -9;
    }
    if (!shown.dealt && !this.undealt) {
      shown.dealt = true;
      this.deal();
    }

    if (playKey && playKey !== shown.play && state.lastPlay) {
      shown.play = playKey;
      const k = this.at(state.lastPlay.seat);
      const picks = k === 0 && this.sent ? this.sent.picks.filter((card) => table.fans[0].cards.includes(card)) : undefined;
      if (k === 0) {
        this.sent = null;
        this.picks = [];
        table.fans[0].choose([]);
      }
      table.playCards(k, state.lastPlay.count, picks?.length === state.lastPlay.count ? picks : undefined);
      const count = state.lastPlay.count;
      // (somebody else's play is not said over the bar: the mark over their head has it, see peopleFrame)
      if (k === 0 && !picks && this.clock - this.playedAt > 8) this.said = { text: this.t(`超时，自动出了 ${count} 张`, `Time's up: ${count} played for you`), until: this.clock + 2.4 };
      this.log('play', k, String(state.lastPlay.count));
    }

    // somebody has used something
    let pointed: ReturnType<Match['showItem']> = null;
    if (!event) shown.item = 0;
    else if (event.n !== shown.item) {
      shown.item = event.n;
      pointed = this.showItem(event);
    }

    if (revealKey && revealKey !== shown.reveal && reveal) {
      shown.reveal = revealKey;
      this.showReveal(reveal);
      this.help.turned(reveal, state, 1.9);
      this.log('reveal', this.at(reveal.accuserSeat), `${reveal.cards.join(' ')} ${reveal.wasLie ? 'lie' : 'true'} on ${this.at(reveal.targetSeat)}`);
    }

    // whoever has the choice makes it: the finger goes to the one they chose
    const chooser = state.phase === 'choose_target' ? state.chooserSeat : null;
    if (chooser !== null && this.chooser !== chooser) {
      this.chooser = chooser;
      this.eyed = -1;
      const k = this.at(chooser);
      this.log('choose', k);
      if (k !== 0) this.turnTo(k, 0.5);
      else this.stage.lookGoal.pitch = Math.min(this.stage.lookGoal.pitch, this.rest);
    }
    if (chooser === null && this.chooser !== null) {
      const chose = this.chooser;
      const by = this.at(chose);
      this.chooser = null;
      const chosenByMe = this.asked !== null;
      this.asked = null;
      if (punished !== null && this.at(punished) !== by) {
        const k = this.at(punished);
        pointed = 'pointed';
        table.act(by, 'point', k);
        this.turnBack(by);
        this.log('pick', by, String(k));
        const [from, to] = [this.nameOf(chose), this.nameOf(punished)];
        this.said = { text: by === 0 ? (chosenByMe ? this.t(`你选了${to}受罚`, `You picked ${to}`) : this.t(`超时，自动选了${to}受罚`, `Time's up: ${to} picked for you`)) : k === 0 ? this.t(`${from} 选了你受罚`, `${from} picked you`) : this.t(`${from} 选了${to}受罚`, `${from} picked ${to}`), until: this.clock + 2 };
      }
    }

    if (!phoneKey) shown.phone = '';
    if (phoneKey && phoneKey !== shown.phone && punished !== null) {
      shown.phone = phoneKey;
      const k = this.at(punished);
      this.appSent = null;
      this.appHover = null;
      // (the others take their phone at once; the player takes theirs with the action bar)
      const take = (): void => {
        if (this.state?.phase !== 'phone_check' || this.state.punishedSeat !== punished) return;
        // (from the message before this one it may still be on its way down)
        if (table.performers[k].holdingPhone) {
          table.after(0.3, take);
          return;
        }
        table.takePhone(k);
        this.phoneActs.end(k);
        this.screens[k]?.show({ kind: 'choose', checked: state.seats[punished]?.checkedApps ?? [], hover: null, left: null, total: 1, keys: false });
        this.lightPhone(k, 0.7);
      };
      if (k !== 0) {
        // (the one who was pointed at takes it in first)
        if (typeof pointed === 'function') {
          // (the wok has to come to them first)
          pointed(() => {
            if (this.state?.phase !== 'phone_check' || this.state.punishedSeat !== punished) return;
            take();
            this.turnTo(k, 0.6);
          });
        } else {
          if (pointed) table.after(0.7, take);
          else take();
          this.turnTo(k, 0.6);
        }
      }
      this.watchAt = 0;
      this.help.phone(punished, APPS.length - (state.seats[punished]?.checkedApps.length ?? 0));
      if (k === 0) table.after(0.3, () => this.hearing?.play('pulse'));
      this.log('phone', k);
    }

    if (resultKey && resultKey !== shown.result && result) {
      shown.result = resultKey;
      const left = APPS.length - (state.seats[result.seat]?.checkedApps.length ?? 0);
      const shows = this.showResult(this.at(result.seat), result.app, result.hitBomb, this.nameOf(result.seat), left + 1);
      // (somebody else's: a while after it shows)
      this.help.opened(result.seat, result.hitBomb, left, state.seats.filter((seat) => seat.alive).length, this.at(result.seat) === 0 ? 2.6 : shows + 1.25);
      this.log('result', this.at(result.seat), result.hitBomb ? 'out' : 'safe');
    }

    if (state.phase === 'ended' && !shown.ended) {
      shown.ended = true;
      this.over();
      this.log('end', state.winnerSeat === null ? -1 : this.at(state.winnerSeat));
      const losers: number[] = [];
      this.seatsInOrder().forEach((seat, k) => {
        if (!seat) return;
        if (seat.seat === state.winnerSeat) {
          table.after(0.4, () => {
            table.act(k, 'win');
            this.turnTo(k, 0.5);
          });
          return;
        }
        losers.push(k);
        if (seat.alive) {
          this.stuck.out(k, seat.seat, table.cast[k] ?? '', true);
          table.after(0.4, () => {
            table.act(k, 'lose');
            if (k === 0) this.slumpOwn();
          });
        }
      });
      // (the losers end up one pose each, no two the same)
      this.stuck.end(losers);
    }
    if (state.phase !== 'ended') {
      shown.ended = false;
      this.nextMatch();
    }

    if (state.phase === 'playing' && state.turnSeat !== shown.turn) {
      shown.turn = state.turnSeat;
      const k = this.at(state.turnSeat);
      table.performers.forEach((other, i) => i !== k && other.notice(table.eyesAt[k], 2.6));
    }
  }

  /** The cards of this round that were laid before the player came (back) to the table: the last play, and the ones before it in front of the others. */
  private lieBy({ pileCount, lastPlay, seats, phase }: PublicGameState): void {
    const { table } = this;
    if (!table || !lastPlay || phase === 'ended') return;
    const before = Math.max(0, pileCount - lastPlay.count);
    const from = seats.filter((seat) => seat.alive && seat.seat !== lastPlay.seat);
    for (let i = 0; i < before && from.length; i += 1) table.lieBy(this.at(from[i % from.length].seat), 1);
    table.lieBy(this.at(lastPlay.seat), Math.min(pileCount, lastPlay.count));
    this.pile = pileCount;
  }

  // ------------------------------------------------------------------ the phone check

  private get lang(): 'zh' | 'en' {
    try {
      return localStorage.getItem('ol_lang') === 'en' ? 'en' : 'zh';
    } catch {
      return 'zh';
    }
  }

  /** The light of a seat's screen goes on (after `wait` seconds: the phone is on its way up). */
  private lightPhone(k: number, wait: number): void {
    if (!this.table?.phones[k]) return;
    this.glowSeat = k;
    this.glowFrom = this.clock + wait;
  }

  /**
   * What was in the app, on the phone and in the body: the screen shows it, the seat reads it, the phone goes back
   * on the table; a hit dips the lamp, is said in one line, and ends in the loss. Somebody else's is pressed open first and the
   * room holds its breath until it shows (`press`); `unread`: how many there were before this one. Returns how long from now
   * until it shows (seconds).
   */
  private showResult(k: number, app: WorkAppId, hit: boolean, name: string, unread: number): number {
    const { table } = this;
    if (!table) return 0;
    const mine = k === 0;
    const performer = table.performers[k];
    const words = (hit ? I18N[this.lang].bombMsgs : I18N[this.lang].safeMsgs)[app];
    let showAt = mine ? Math.max(0, (this.appSent ? this.appSent.at + 0.7 : 0) - this.clock) : 0.15;
    let read = hit ? (mine ? 2 : 1) : mine ? 1.6 : 1.5;
    let held = false;
    this.factsFrom = Infinity;
    if (!performer.holdingPhone) {
      // (the time ran out before the phone was taken: it comes up with the answer already on it)
      table.takePhone(k);
      this.lightPhone(k, 0.7);
      if (mine) this.phoneAt = this.clock + 0.9;
      showAt = 0.95;
      read = hit ? 1.5 : 0.9;
    } else if (!mine && this.speedNow === 1 && !this.phoneActs.busy(k)) {
      // (not in the fast-forward: there it shows at once, as before)
      const [few, many] = OPENING.hold;
      showAt = few + (many - few) * Math.min(1, Math.max(0, (APPS.length - unread) / (APPS.length - 2)));
      this.press(k, app, showAt);
      // (a safe one goes down when it did before the wait, and is on the table again before the server goes on)
      if (!hit) read = Math.max(0.9, OPENING.safeDown - showAt);
      held = true;
    }
    table.after(showAt, () => {
      this.endOpening();
      this.appSent = null;
      this.factsFrom = this.clock;
      this.hearing?.play(hit ? 'hit' : 'safe', k);
      if (hit) this.impact('p0');
      this.screens[k]?.show({ kind: hit ? 'hit' : 'safe', app, text: words });
      // (pressed open: everyone else has been looking since the press)
      if (!held) table.performers.forEach((other, i) => i !== k && other.notice(table.eyesAt[k], 3.5));
      if (hit) {
        this.dipLamp();
        if (!mine) this.said = { text: this.t(`${name} 中招了，今晚加班`, `${name} got it: overtime tonight`), until: this.clock + 3.2 };
        this.stage.shake(0.012);
      }
      // the body: the breath let out, or the swallow before it sinks in
      if (!mine) table.aside(k, hit ? 'gulp' : 'sigh', { intensity: 1, seconds: hit ? 0.9 : Math.min(1.3, read) });
      this.log('shown', k, hit ? 'out' : 'safe');
    });
    table.after(showAt + read, () => {
      table.putPhone(k);
      // (the player's own: the phone has said it; the line comes as it goes down and the body takes over)
      if (hit && mine) this.said = { text: this.t('你中招了，今晚加班', 'You got it: overtime tonight'), until: this.clock + 4 };
      table.after(0.75, () => {
        this.screens[k]?.show({ kind: 'idle' });
        if (this.glowSeat === k) this.glowSeat = -1;
      });
      // (the view stays for the loss, and goes back after it)
      table.after(hit ? 3.6 : 0.9, () => this.turnBack(k));
      if (hit) {
        table.after(0.85, () => {
          table.act(k, 'lose');
          this.stuck.out(k, this.seatsInOrder()[k]?.seat ?? -1, table.cast[k] ?? '', true);
          if (mine) this.slumpOwn();
        });
        // (out: a while later the player's own phone comes up with what it said, until they put it away or it has been read)
        if (mine) table.after(0.85, () => this.later(NOTICE_AFTER, () => this.noticeUp(app, words)));
        // (whoever is out already looks up at it)
        this.stuck.glance(table.eyesAt[k], 1000 + (this.state?.round ?? 0) * 8 + k);
      }
    });
    return showAt;
  }

  /**
   * Somebody else's thumb comes down on the message they open, `hold` seconds before it shows: the tile lights under it and the app
   * begins to open, the phone dips and they go still; everyone else looks at them and nobody speaks; the lamp goes a shade lower and
   * the room's blood beats low, twice.
   */
  private press(k: number, app: WorkAppId, hold: number): void {
    const { table } = this;
    if (!table) return;
    // (the lens closes in only on somebody the player is looking at, near the middle of the picture, and only from the lens as it is
    // at rest: not while it is narrowed for something else, by the page or by the player's own lean over the cards, Stage.flight)
    const seen = table.eyesAt[k].clone().project(this.stage.camera);
    const free = this.wideFov === 0 && !this.stage.flight && !this.lookBefore && !this.near;
    this.opening = { k, until: this.clock + hold, hold, lens: free && seen.z < 1 && Math.abs(seen.x) < 0.6 && Math.abs(seen.y) < 0.7 };
    const checked = (this.seatsInOrder()[k]?.checkedApps ?? []).filter((one) => one !== app);
    this.screens[k]?.show({ kind: 'choose', checked, hover: app, left: null, total: 1, keys: false });
    table.performers[k].press(rowOf(app), hold);
    this.hearing?.play('open', k);
    table.after(0.16, () => this.opening?.k === k && this.screens[k]?.show({ kind: 'opening', app }));
    table.performers.forEach((other, i) => i !== k && other.notice(table.eyesAt[k], hold + 3.5));
    // (the AI players who are still in turn their heads to them and lean in a little, until just after it shows)
    this.seatsInOrder().forEach((seat, i) => i !== k && i !== 0 && seat?.bot && seat.alive && !this.away(i) && table.aside(i, 'stare', { target: k, seconds: hold + 0.5, intensity: 0.7 }));
    tableTalk.hold('opening', (hold + 0.4) * 1000);
    this.hush = { at: this.clock, until: this.clock + hold };
    table.after(0.15, () => this.opening?.k === k && this.hearing?.play('held', 0, { seconds: hold - 0.15 }));
    this.log('press', k, app);
  }

  /** What is in it shows (or its moment is past): what waited for it comes. */
  private endOpening(): void {
    if (!this.opening) return;
    this.opening = null;
    if (!this.withheld.size) return;
    this.withheld.clear();
    this.talk(this.talking);
  }

  /** The player's view goes part of the way to a seat whose moment it is (a check, a win): the player can still look where they like. (`low`: something on the table that has to be in the picture too) */
  private turnTo(k: number, share: number, low: THREE.Vector3 | null = null): void {
    const { table } = this;
    if (!table || k === 0 || this.lookBefore) return;
    // (from the player's own act: as it was before that, or it would come back to the middle of the table and stay there)
    this.lookFar();
    const goal = this.stage.lookGoal;
    const held = this.turned && Math.abs(goal.yaw - this.turned.yaw) < 0.01 ? this.turned : null;
    if (held && held.seat === k) return;
    // (from a head that is back: as it was before that, or a win seen by the last loser would stay up at the lamp)
    const pitchNow = this.slump && !this.slump.free ? this.slump.from.pitch : goal.pitch;
    const before = held ? held.before : { yaw: goal.yaw, pitch: pitchNow };
    // (the chest, so that the face and the hands are both in the picture)
    const to = table.eyesAt[k].clone().sub(table.eye);
    to.y -= 0.18;
    const yaw = before.yaw + (Math.atan2(to.x, to.z) - before.yaw) * share;
    // (on a low screen it stays down: everyone's face is in it anyway, and what lies in its lower part needs the room)
    let pitch = this.low ? before.pitch : before.pitch + (Math.asin(-to.y / to.length()) - before.pitch) * share;
    if (low && !this.low) pitch = Math.max(pitch, Math.asin((table.eye.y - low.y) / table.eye.distanceTo(low)) - 0.3);
    Object.assign(goal, { yaw, pitch });
    this.turned = { seat: k, yaw, pitch, before };
  }

  /** The next match at the same table: the view leaves whoever won the last one. */
  private nextMatch(): void {
    if (this.endAt < 0) return;
    this.endAt = -1;
    if (this.turned) this.turnBack(this.turned.seat);
  }

  /** Back to where the view was, unless the player has looked elsewhere since or the view has gone on to another seat. */
  private turnBack(k: number): void {
    const { turned } = this;
    if (!turned || turned.seat !== k) return;
    this.turned = null;
    const same = (look: { yaw: number; pitch: number }) => Math.abs(look.yaw - turned.yaw) < 0.01 && Math.abs(look.pitch - turned.pitch) < 0.01;
    if (this.lookBefore) {
      // (the player's own phone came up meanwhile: it goes back to where the view was before the turn)
      if (Math.abs(this.lookBefore.yaw - turned.yaw) < 0.01) this.lookBefore = { ...turned.before };
    } else if (Math.abs(this.stage.lookGoal.yaw - turned.yaw) < 0.01) {
      // (up or down it may have gone on by itself since, to the player's own hands)
      const { lookGoal } = this.stage;
      Object.assign(lookGoal, { yaw: turned.before.yaw, pitch: same(lookGoal) ? turned.before.pitch : lookGoal.pitch });
    }
  }

  /**
   * The player's own loss, from their eyes: as the shoulders go the view sinks to the hands on the glass and the room goes a shade
   * darker; after three seconds it comes back up to where it was, and is the player's again. A look of their own ends it at once
   * (the dark still goes as it would).
   */
  private slump: { at: number; from: { yaw: number; pitch: number }; set: { yaw: number; pitch: number } | null; free: boolean } | null = null;
  private slumpOwn(): void {
    const goal = this.stage.lookGoal;
    this.slump = { at: this.clock, from: { yaw: goal.yaw, pitch: Math.max(goal.pitch, this.rest) }, set: null, free: false };
  }

  /** Every frame: the view and the dark of the player's own loss. */
  private slumpFrame(): void {
    const { slump } = this;
    const { renderer } = this.stage;
    // (the line at the top left and the corner's buttons go while the view is down: the faces are up there then)
    this.hudRoot.toggleAttribute('data-slump', slump !== null && !slump.free && this.clock - slump.at < SLUMP.up[0] + SLUMP.up[1] * 0.6);
    if (!slump) {
      if (renderer.toneMappingExposure !== 1) renderer.toneMappingExposure = 1;
      return;
    }
    const t = this.clock - slump.at;
    const goal = this.stage.lookGoal;
    if (slump.set && (Math.abs(goal.yaw - slump.set.yaw) > 0.004 || Math.abs(goal.pitch - slump.set.pitch) > 0.004)) slump.free = true;
    if (!slump.free) {
      const down = smooth((t - SLUMP.down[0]) / SLUMP.down[1]) * (1 - smooth((t - SLUMP.up[0]) / SLUMP.up[1]));
      const yaw = slump.from.yaw * (1 - 0.85 * down);
      const pitch = THREE.MathUtils.lerp(slump.from.pitch, Math.max(slump.from.pitch, SLUMP.pitch), down);
      Object.assign(goal, { yaw, pitch });
      slump.set = { yaw, pitch };
    }
    const dark = smooth((t - SLUMP.dark[0]) / SLUMP.dark[1]) * (1 - smooth((t - SLUMP.light[0]) / SLUMP.light[1]));
    renderer.toneMappingExposure = 1 - SLUMP.dim * dark;
    if (t >= SLUMP.light[0] + SLUMP.light[1]) {
      this.slump = null;
      renderer.toneMappingExposure = 1;
    }
  }

  /** things of the player's own that go by the page's clock, not the table's (which runs faster in the fast-forward) */
  private readonly soon: { at: number; run: () => void }[] = [];
  private later(seconds: number, run: () => void): void {
    this.soon.push({ at: this.clock + seconds, run });
  }

  /** this match (room and start): what the player chose to do once out holds for it */
  private get matchKey(): string {
    return `${this.state?.roomId ?? ''} ${this.state?.startedAt ?? 0}`;
  }
  /** the match in which the player chose to stay and watch once out */
  private watching = '';
  /** when this page saw the player out (the page's clock), for the match `outOf` */
  private outSince = -1;
  private outOf = '';
  /** the first state of this match that this page had (`firstSeen`), and whether the player was out in it */
  private firstSeen = '';
  private outAtFirst = false;

  /**
   * The player out of the match: `wait` while the loss and the notice play, `ask` once the notice is put away (stay and watch,
   * or go and do the overtime: the pay comes when the match is settled either way), `watch` once they stay. `none` while they
   * are in, or there is no match.
   */
  private outStage(): 'none' | 'wait' | 'ask' | 'watch' {
    const { state } = this;
    if (!this.live || !state || state.phase === 'lobby' || state.phase === 'ended' || state.seats.find((seat) => seat.seat === this.mySeat)?.alive !== false) return 'none';
    const key = this.matchKey;
    if (this.outOf !== key) {
      this.outOf = key;
      this.outSince = this.clock;
    }
    if (this.notice?.up) return 'wait';
    if (this.watching === key) return 'watch';
    // (the page came when the player was out already: at once. Else once the loss and the notice have been: the notice came and went,
    // or it did not come at all within a while)
    if (this.outAtFirst && this.firstSeen === key) return this.clock - this.outSince > 1.5 ? 'ask' : 'wait';
    return (this.notice && !this.notice.up) || this.clock - this.outSince > 25 ? 'ask' : 'wait';
  }

  /** Whoever is out has no bar: only the notice's prompt while it is up, then the choice, then the way out. */
  private outFrame(): void {
    const stage = this.outStage();
    this.hudRoot.toggleAttribute('data-out', stage === 'wait' && !this.notice?.up);
  }

  /**
   * The fast-forward: once every person at the table is out (and their loss has been seen) the table runs `QUICK_SPEED` times as
   * fast from the next deal on, as the server does; the player's own body and view stay at their pace. 1 otherwise.
   */
  private quickSince: { key: string; round: number } | null = null;
  private speedNow = 1;
  /** the table's own time (seconds): it runs faster in the fast-forward */
  private tableClock = 0;
  private quickFrame(): number {
    const { state, dice } = this;
    const live = this.live && state !== null && this.shown !== null && state.phase !== 'lobby' && state.phase !== 'ended';
    const people = live ? state.seats.filter((seat) => !seat.bot) : [];
    if (!live || !people.length || !people.every((seat) => (dice ? dice.gone[seat.seat] : this.gone[seat.seat]))) {
      this.quickSince = null;
      return 1;
    }
    const round = dice ? dice.round : state.round;
    const key = this.matchKey;
    if (this.quickSince?.key !== key) this.quickSince = { key, round };
    return round > this.quickSince.round ? QUICK_SPEED : 1;
  }

  /** the phone of a player who is out, up with tonight's notice on it: what it says, and where the view was before it came */
  private notice: { app: WorkAppId; text: string; up: boolean; pitch: number | null; at: number } | null = null;

  /** Out, and the loss played: the player's own phone comes up low in the hands, the notice on it (nothing that others do not know). */
  private noticeUp(app: WorkAppId, text: string): void {
    const { table, state } = this;
    if (!table || !state || !this.live || state.phase === 'ended' || this.notice?.up) return;
    const performer = table.performers[0];
    if (!performer.isOut || performer.holdingPhone || state.seats.find((seat) => seat.seat === this.mySeat)?.alive !== false) return;
    // (the dice game has no phones on the table: the player's own comes out for it, from where it lies, which is out of the view)
    table.phones[0].visible = true;
    performer.checkPhone(true, true);
    this.screens[0]?.show({ kind: 'hit', app, text });
    this.lightPhone(0, 0.7);
    // (the view goes down a little so that the screen is in it, unless the player looks elsewhere)
    const goal = this.stage.lookGoal;
    const pitch = Math.abs(goal.yaw) < 0.5 && goal.pitch < NOTICE_PITCH ? NOTICE_PITCH : null;
    this.notice = { app, text, up: true, pitch: pitch === null ? null : goal.pitch, at: this.clock };
    // (the bar, hidden from whoever is out, has the one prompt meanwhile)
    this.outFrame();
    this.hud.bar.wake();
    if (pitch !== null) {
      for (const look of this.looks()) if (Math.abs(look.pitch - goal.pitch) < 0.02 && look !== goal) look.pitch = pitch;
      goal.pitch = pitch;
    }
    this.hearing?.play('pulse');
  }

  /** The notice goes back on the table (Space, a tap, or the match is over). */
  private noticeDown(): void {
    const { table, notice } = this;
    if (!notice?.up) return;
    notice.up = false;
    this.outFrame();
    const goal = this.stage.lookGoal;
    if (notice.pitch !== null && Math.abs(goal.pitch - NOTICE_PITCH) < 0.02) goal.pitch = notice.pitch;
    if (!table) return;
    table.performers[0].putPhone();
    table.after(0.75, () => {
      if (this.notice?.up) return;
      this.screens[0]?.show({ kind: 'idle' });
      if (this.glowSeat === 0) this.glowSeat = -1;
    });
    // (and goes again once it lies there)
    if (this.dice) this.later(1.8, () => !this.notice?.up && this.dice && (table.phones[0].visible = false));
  }

  /** The player may choose an app now: their check, the phone up before their eyes, nothing asked for yet. */
  private get choosing(): boolean {
    const { state, table } = this;
    return (
      this.live && state !== null && table !== null && state.phase === 'phone_check' && state.punishedSeat === this.mySeat &&
      table.performers[0].holdingPhone && this.clock >= this.phoneAt && this.appSent === null
    );
  }

  private chooseApp(app: WorkAppId): void {
    const { state, player } = this;
    if (!this.choosing || !state || !player) return;
    if (state.seats.find((seat) => seat.seat === this.mySeat)?.checkedApps.includes(app)) return;
    this.appSent = { app, at: this.clock };
    this.appHover = null;
    this.hearing?.play('open');
    player.send({ t: 'check_phone', app });
  }

  /** Every frame: the player's own screen, the view on it, the keys' row, the glow, the others' eyes, the lamp. */
  private phoneFrame(dt: number): void {
    const { table, state } = this;
    if (!table || !state) return;
    const camera = this.stage.camera;
    const mine = this.live && state.phase === 'phone_check' && state.punishedSeat === this.mySeat;
    const up = table.performers[0].holdingPhone;
    const choosing = this.choosing;
    const me = state.seats.find((seat) => seat.seat === this.mySeat);

    // the player's screen while the choice is theirs
    if (mine && up) {
      // (a move the match did not take is given back)
      if (this.appSent && this.clock - this.appSent.at > 3) this.appSent = null;
      if (this.appSent) {
        this.screens[0]?.show({ kind: 'opening', app: this.appSent.app });
      } else {
        const left = Math.max(0, (state.deadlineMs - (Date.now() + (this.player?.offsetMs ?? 0))) / 1000);
        if (state.deadlineMs > 0) this.timeLeft = left;
        const keys = (this.hudRoot.querySelector('[data-input]') ?? this.hudRoot).getAttribute('data-input') !== 'touch';
        this.screens[0]?.show({ kind: 'choose', checked: me?.checkedApps ?? [], hover: choosing ? this.appHover : null, left: state.deadlineMs > 0 ? left : null, total: PHONE_CHECK_TIMEOUT_MS / 1000, keys });
      }
      if (this.glowSeat !== 0) this.lightPhone(0, 0);
    }

    // the view goes to the phone while it is up, and back when it is down
    const reading = up && this.live && this.clock >= this.phoneAt - 0.35 && !this.aside;
    if (reading && !this.lookBefore) {
      this.lookFar();
      this.lookBefore = { ...this.stage.lookGoal };
      this.wideFov = this.wideFov || camera.fov;
      this.readFov = camera.fov;
    } else if (!reading && this.lookBefore) {
      Object.assign(this.stage.lookGoal, this.lookBefore);
      this.lookBefore = null;
    }
    if (reading && this.clock < this.phoneAt + 0.9 && this.screens[0]) {
      // while the hand brings it up the view follows it; after that the view is the player's again.
      // The lens narrows until the phone fills most of the picture, whichever way the screen is held.
      const to = this.screens[0].mesh.getWorldPosition(new THREE.Vector3()).sub(table.eye);
      const far = to.length();
      Object.assign(this.stage.lookGoal, { yaw: Math.atan2(to.x, to.z), pitch: Math.asin(-to.y / far) });
      this.readFov = Math.min(this.wideFov, 2 * THREE.MathUtils.radToDeg(Math.atan(Math.max(PHONE.height / 0.8, PHONE.width / (0.86 * camera.aspect)) / 2 / far)));
    }
    // (somebody else's message being opened: the lens closes in on them slowly while the room holds its breath, and lets go as it shows;
    // not while the player turns the view, nor once they have turned it in the meantime, nor if they were not looking that way)
    const { opening } = this;
    if (opening?.lens && (this.clock - this.turnedAt < 0.3 || this.stage.flight)) opening.lens = false;
    const closing = opening !== null && opening.lens && this.clock < opening.until && !this.lookBefore && !this.near;
    if (closing && !this.wideFov) this.wideFov = camera.fov;
    if (this.wideFov) {
      const want = this.lookBefore ? this.readFov : (this.near?.fov ?? (closing ? this.wideFov * (1 - OPENING.closer) : this.wideFov));
      if (Math.abs(camera.fov - want) > 0.02) {
        camera.fov += (want - camera.fov) * (1 - Math.exp(-(closing ? 2.2 : 7) * dt));
        camera.updateProjectionMatrix();
      } else if (!this.lookBefore && !this.near && !closing) {
        camera.fov = this.wideFov;
        camera.updateProjectionMatrix();
        this.wideFov = 0;
      }
    }

    // the keys' row in the action bar's place
    // (an item that is being used has the bar)
    const byKeys = choosing && this.arm === null;
    const barKey = byKeys ? `${(me?.checkedApps ?? []).join(',')}|${this.appHover ?? ''}` : '';
    if (barKey !== this.appBarKey && this.appBar) {
      this.appBarKey = barKey;
      this.appBar.el.style.display = byKeys ? '' : 'none';
      this.hud.bar.el.style.display = byKeys ? 'none' : '';
      this.appBar.update(
        byKeys
          ? APPS.map((app, i) => ({
              id: app,
              label: APP_NAMES[app][this.lang],
              key: { code: `Digit${i + 1}`, cap: String(i + 1) },
              state: me?.checkedApps.includes(app) ? ('hidden' as const) : this.appHover === app ? ('primary' as const) : ('ready' as const),
            }))
          : [],
      );
    }

    // the glow of the screen that is up
    const lit = this.glowSeat >= 0 && table.performers[this.glowSeat].holdingPhone && this.clock >= this.glowFrom ? this.screens[this.glowSeat] : null;
    if (lit) this.glow.color.lerp(lit.glow, 1 - Math.exp(-9 * dt));
    // (on a face across the table it has to carry; before the player's own eyes it only touches the hand)
    const marked = this.pointing ? this.picker?.current : null;
    // (it stays in the scene and goes where the phone goes: a light that is hidden with the phone of someone who leaves changes the
    // number of lights, and every shader in the room is built again, which takes seconds)
    // (an app that opens across the table is a white screen in the face: the light goes up from the phone towards it while the room
    // waits, and back down onto the phone after)
    const opens = lit !== null && lit.kind === 'opening' && this.glowSeat !== 0;
    this.glowLift += ((opens ? 1 : 0) - this.glowLift) * (1 - Math.exp(-(opens ? 7 : 4) * dt));
    if (this.glowSeat >= 0 && (lit || !marked)) {
      const phone = table.phones[this.glowSeat];
      phone.updateWorldMatrix(true, false);
      phone.localToWorld(this.glow.position.set(0, 0.01, 0.07));
      if (this.glowSeat !== 0 && this.glowLift > 0.001) this.glow.position.lerp(table.eyesAt[this.glowSeat], 0.3 * this.glowLift);
    }
    if (marked && !lit) {
      // the one who is marked gets a little more of the lamp on the face
      this.glow.position.lerp(table.eyesAt[marked.k].clone().lerp(table.eye, 0.32), 1 - Math.exp(-14 * dt));
      this.glow.color.copy(this.stage.room.key.color).lerp(MARK, 0.25);
    }
    // (the player's eye over somebody's cards: they lie in the shadow of their own hand, and are to be read)
    const { flight } = this.stage;
    const peering = !lit && !marked && flight !== null && flight.share > 0.3;
    if (peering) {
      this.glow.position.copy(flight.eye).lerp(flight.at, 0.1);
      this.glow.position.y += 0.06;
      this.glow.color.copy(this.stage.room.key.color);
    }
    const level = peering ? 0.13 : marked && !lit ? 0.15 : !lit ? 0 : this.glowSeat === 0 ? (lit.kind === 'hit' ? 0.1 : 0.05) : lit.kind === 'hit' ? 0.55 : lit.kind === 'opening' ? OPENING.glow : 0.45;
    this.glow.intensity += (level - this.glow.intensity) * (1 - Math.exp(-6 * dt));

    // the others watch the seat whose phone is up
    if (this.live && state.phase === 'phone_check' && state.punishedSeat !== null && this.clock >= this.watchAt) {
      this.watchAt = this.clock + 2.5;
      const k = this.at(state.punishedSeat);
      table.performers.forEach((other, i) => i !== k && other.notice(table.eyesAt[k], 3.5));
    }

    // (it is past its moment without having shown: the table went before it)
    if (this.opening && this.clock >= this.opening.until + 0.5) this.endOpening();
    // the edges of the picture close in while somebody else's message is being opened, and open again as it shows
    const hush = this.hush;
    const edges = hush ? OPENING.edges * smooth(this.clock < hush.until ? (this.clock - hush.at) / 0.6 : 1 - (this.clock - hush.until) / 0.4) : 0;
    if (hush && this.clock >= hush.until + 0.4) this.hush = null;
    const shownEdges = Math.round(edges * 100) / 100;
    if (shownEdges !== this.hushShown) {
      this.hushShown = shownEdges;
      this.edges.style.opacity = String(shownEdges);
    }
    // the lamp: down hard, a stutter, back up
    if (this.dip) {
      const t = this.clock - this.dip.at;
      const part = t < 0.08 ? 0.35 : t < 0.2 ? 0.6 : t < 0.27 ? 0.3 : t < 0.95 ? 0.3 + 0.7 * ((t - 0.27) / 0.68) : 1;
      const { key, through, bounce } = this.stage.room;
      key.intensity = this.dip.base[0] * part;
      through.intensity = this.dip.base[1] * part;
      bounce.intensity = this.dip.base[2] * part;
      if (t >= 0.95) this.dip = null;
    }
  }

  /** A seat's name as a line says it. */
  private nameOf(seat: number): string {
    return seatName(this.state?.seats.find((other) => other.seat === seat), this.lang);
  }

  private t(zh: string, en: string): string {
    return this.lang === 'en' ? en : zh;
  }

  // ------------------------------------------------------------------ whom to punish

  /** The player chooses someone now: who is punished, or whom an item is for. */
  private get pointing(): boolean {
    const { state, table } = this;
    return this.live && state !== null && table !== null && ((state.phase === 'choose_target' && state.chooserSeat === this.mySeat && this.asked === null) || this.aiming !== null);
  }

  private chooseTarget(seat: number): void {
    if (!this.pointing || !this.player || !this.state?.seats.find((other) => other.seat === seat)?.alive || seat === this.mySeat) return;
    const { aiming } = this;
    if (aiming) {
      if (targetsOf(this.state, this.mySeat, aiming).includes(seat)) this.useItem(aiming, { targetSeat: seat });
      return;
    }
    this.asked = { seat, at: this.clock };
    this.player.send({ t: 'pick_target', targetSeat: seat });
    this.tell();
  }

  /** Every frame: who can be chosen and who is marked, the chooser's eyes going round, and whose phones buzz. */
  private targetFrame(): void {
    const { table, state, picker } = this;
    if (!table || !state || !picker) return;
    if (this.asked && this.clock - this.asked.at > 3) this.asked = null;
    picker.offer(
      this.pointing
        ? [1, 2, 3].flatMap((k) => {
            const seat = this.seatsInOrder()[k];
            return seat?.alive && (!this.aiming || targetsOf(state, this.mySeat, this.aiming).includes(seat.seat)) ? [{ k, seat: seat.seat, name: this.nameOf(seat.seat), unread: APPS.length - seat.checkedApps.length }] : [];
          })
        : [],
    );
    picker.update();
    // somebody else has the choice: their eyes go from one to the next, longest on the player
    const chooser = this.live && state.phase === 'choose_target' && state.chooserSeat !== null ? state.seats.find((seat) => seat.seat === state.chooserSeat) : undefined;
    if (chooser?.bot) {
      const by = this.at(chooser.seat);
      // (whom at which moment goes by the server's time: every page has to see the same)
      const others = state.seats.filter((seat) => seat !== chooser && seat.alive).map((seat) => ({ k: this.at(seat.seat), seconds: seat.bot ? 0.8 : 1.3 }));
      const round = others.reduce((sum, { seconds }) => sum + seconds, 0);
      let left = round && (this.serverNow() / 1000) % round;
      const on = others.findIndex(({ seconds }) => (left -= seconds) < 0);
      if (on >= 0 && on !== this.eyed) {
        this.eyed = on;
        table.aside(by, 'stare', { target: others[on].k, intensity: 0.9, seconds: Math.max(0.3, -left) });
        others.forEach(({ k }) => k !== 0 && table.performers[k].notice(table.eyesAt[by], 2));
      }
    }
    // the phones of those whose turn is still to come lie there buzzing, the player's own until it is picked up
    const checks = this.live && !this.dice && (state.phase === 'phone_check' || state.phase === 'phone_result' || (state.phase === 'reveal' && this.buzzFrom > 0 && this.clock >= this.buzzFrom));
    const due = checks ? [...state.punishQueue, ...(state.phase === 'phone_check' && state.punishedSeat !== null ? [state.punishedSeat] : [])].map((seat) => this.at(seat)) : [];
    if (state.phase === 'playing') this.buzzFrom = 0;
    [0, 1, 2, 3].forEach((k) => table.buzz(k, due.includes(k) && !table.performers[k].holdingPhone && this.seatsInOrder()[k]?.alive === true));
  }

  // ------------------------------------------------------------------ the items

  private get items(): readonly ItemId[] {
    return this.state?.items ? (this.player?.items?.mine ?? []) : [];
  }

  /** The player holds one too many. */
  private get dropping(): boolean {
    return this.state?.phase === 'item_discard' && this.items.length > ITEM_HOLD_MAX && this.clock - this.itemSent > 3;
  }

  /** The player can choose to sit this round out. */
  private get breaking(): boolean {
    return this.live && this.state?.phase === 'item_break' && this.items.includes('tissue');
  }

  /** It can be used at this moment: the rules allow it, and the table is ready for it. */
  private usable(item: ItemId): boolean {
    const { state, table } = this;
    if (!this.live || !state || !table || this.dirty || !this.items.includes(item) || !allowed(state, this.mySeat, item) || this.clock - this.itemSent < 3) return false;
    if (state.phase === 'playing') return this.sent === null && this.clock >= this.dealtAt && !table.playing(0) && this.clock - this.challenged > 2.5;
    return this.appSent === null;
  }

  /** The item that waits for a person to be chosen. */
  private get aiming(): ItemId | null {
    return this.arm && AIMED.includes(this.arm) && this.usable(this.arm) ? this.arm : null;
  }

  /** One of the player's items was clicked: it goes, is made ready, or says what it is for. */
  private pickItem(index: number): void {
    this.settle();
    const { table, player } = this;
    const item = this.items[index];
    if (!item || !table || !player) return;
    if (this.dropping) {
      this.dropped = this.state?.round ?? 0;
      this.itemSent = this.clock;
      player.send({ t: 'drop_item', index });
    } else if (item === 'tissue' && this.breaking) this.takeBreak(!player.items?.onBreak);
    else if (this.arm === item) this.disarm();
    else if (!this.usable(item)) {
      const { zh, en, line } = ITEM_TEXT[item];
      const { state } = this;
      const why = state?.items?.used[this.mySeat] ? { zh: '每轮只能用 1 个道具', en: 'One item a round' } : state && isMoment(state, this.mySeat, item) ? { zh: '现在用不了', en: 'Not possible now' } : whenOf(item);
      this.said = { text: this.t(`${zh}：${line.zh}。${why.zh}`, `${en}: ${line.en}. ${why.en}`), until: this.clock + 4 };
    } else {
      this.arm = item;
      this.said = null;
      table.performers[0].makeRoom(0);
      if (item === 'shredder') this.choose(this.picks.slice(-1));
      // (people are looked at, not the phone or the cards)
      if (AIMED.includes(item)) {
        if (table.performers[0].holdingPhone) this.layPhone(0);
        this.stage.lookGoal.pitch = Math.min(this.stage.lookGoal.pitch, this.rest);
      }
    }
    this.hearing?.play('pick');
    this.tell();
  }

  private disarm(): void {
    this.arm = null;
    this.tell();
  }

  private takeBreak(on: boolean): void {
    if (!this.breaking || (this.player?.items?.onBreak ?? false) === on) return;
    this.player?.send({ t: 'take_break', on });
  }

  private useItem(item: ItemId, more: { targetSeat?: number; card?: 'PRD' | 'DDL' | 'REPORT'; cardIndex?: number } = {}): void {
    if (!this.player || !this.usable(item)) return;
    this.player.send({ t: 'use_item', item, ...more });
    this.itemSent = this.clock;
    this.arm = null;
    if (item === 'shredder') this.choose([]);
    this.tell();
  }

  /** A phone goes back on the table without an answer. */
  private layPhone(k: number): void {
    const { table } = this;
    if (!table?.performers[k].holdingPhone) return;
    table.putPhone(k);
    this.appHover = null;
    table.after(0.75, () => {
      if (table.performers[k].holdingPhone) return;
      this.screens[k]?.show({ kind: 'idle' });
      if (this.glowSeat === k) this.glowSeat = -1;
    });
  }

  /**
   * What is heard of the things on the table; and the player's own view goes with their own act: down to the card under the seal.
   * (With the neck it flies by itself: `flight` in Performer.ts. What it sees are the real cards, for as long as it is there.)
   */
  private hearItem(what: ItemSound, k: number): void {
    const { table } = this;
    if (what === 'stretch' || what === 'switch' || what === 'static' || what === 'shred' || what === 'chair') soundEngine.playTableGadget(what, k === 0);
    else if (what === 'paper' || what === 'slap' || what === 'strike' || what === 'print' || what === 'pierce' || what === 'bell' || what === 'spin' || what === 'arrow') soundEngine.playTablePaper(what, k === 0);
    else soundEngine.playTableItem(what, k === 0);
    if (what === 'bell' && table) this.stuck.glance(table.eyesAt[k], 3000 + Math.floor(this.serverNow() / 2000));
    // (the face that comes to the player comes from straight ahead)
    if (table && k !== 0 && what === 'stretch' && this.faced === k) this.turnBack(k);
    if (what === 'switch') this.jamPhone(k);
    // (what the one on the left does on the table is behind the player's own raised cards: they go down meanwhile)
    // (and what the one across lays down flat)
    if (table && (k === 1 || k === 2) && (what === 'fetch' || what === 'paper') && !this.picks.length) {
      const { thing } = table.performers[k];
      const long = k === 1 && thing === 'shredder' ? 3.4 : k === 1 && thing === 'jammer' ? 2.6 : k === 1 && thing === 'stamp' ? 2.2 : thing === 'pen' && what === 'paper' ? 3 : thing === 'urge' && what === 'fetch' ? 2.8 : 0;
      if (long) table.performers[0].makeRoom(long);
    }
    if (!table || k !== 0) return;
    const { thing } = table.performers[0];
    if (what === 'stretch') {
      const seen = this.player?.items?.peek?.cards;
      if (seen?.length) table.setHand(this.peeking, seen.map(faceOf));
    } else if (what === 'snap') table.after(0.42, () => table.setHand(this.peeking, hidden(table.fans[this.peeking].cards.length)));
    else if (what === 'fetch' && thing === 'stamp') this.lookNear(table.pileAt(0).lerp(new THREE.Vector3(0, table.pileAt(0).y, 0), 0.4), 52);
    else if (what === 'put' && thing === 'stamp') this.lookFar();
    else if ((what === 'fetch' || what === 'put') && thing === 'shredder') {
      // (down while it is set there; up again while the card is drawn; then the player leans over to it by themselves: Performer.shredCard)
      const slot = new THREE.Vector3(ITEM_SPOTS.shredder.x, table.feltTop + 0.09, ITEM_SPOTS.shredder.z).applyMatrix4(this.stage.seats[0].matrixWorld);
      if (what === 'fetch') this.lookNear(slot.clone().lerp(new THREE.Vector3(0, table.feltTop + 0.2, 0), 0.5), 62);
      else this.lookFar();
    }
    else if (what === 'paper' && thing === 'pen') this.lookNear(new THREE.Vector3(ITEM_SPOTS.sheet.x + 0.02, table.feltTop, ITEM_SPOTS.sheet.z + 0.03).applyMatrix4(this.stage.seats[0].matrixWorld), 50);
    else if (what === 'print') table.after(0.85, () => this.lookFar());
    else if (what === 'fetch' && thing === 'urge') this.lookNear(new THREE.Vector3(ITEM_SPOTS.urge.x + 0.05, table.feltTop + 0.07, ITEM_SPOTS.urge.z + 0.03).applyMatrix4(this.stage.seats[0].matrixWorld), 50);
    else if (what === 'bell') table.after(0.5, () => this.lookFar());
  }

  /** The switch of a seat's jammer: their phone's picture goes. (The player's own: the view comes up from the box to the phone first.) */
  private jamPhone(k: number): void {
    const { table, state } = this;
    if (!table || !state) return;
    const seat = this.seatsInOrder()[k];
    const wait = k === 0 ? 0.26 : 0;
    this.phoneActs.jam(k, seat?.checkedApps ?? [], this.clock + wait);
    if (k === 0) {
      this.lookFar();
      this.aside = false;
      this.phoneAt = this.clock + 0.35;
    }
    if (this.glowSeat !== k) this.lightPhone(k, 0);
    table.after(0.05 + wait, () => this.hearItem('static', k));
    table.performers.forEach((other, i) => i !== k && other.notice(table.eyesAt[k], 2.4));
    table.after(k === 0 ? 2.95 : 2.7, () => this.phoneDown(k));
  }

  /** A phone lies on the table again after something was done to it. */
  private phoneDown(k: number): void {
    this.phoneActs.end(k);
    if (k === 0) {
      this.aside = false;
      this.lookFar();
    }
    if (this.table?.performers[k].holdingPhone) return;
    this.screens[k]?.show({ kind: 'idle' });
    if (this.glowSeat === k) this.glowSeat = -1;
  }

  /** The boss's call: what the phone shows, the light it throws, and the player's own view, which goes to the phone but not to the ear. */
  private hearCall(step: 'ring' | 'up' | 'ear' | 'dots' | 'gone' | 'back', k: number): void {
    const { table, phoneActs } = this;
    if (!table) return;
    if (step === 'ring') {
      phoneActs.ring(this.clock);
      if (k !== 0) this.turnTo(k, 0.5);
    } else if (step === 'up') {
      this.lightPhone(k, 0);
      if (k === 0) this.phoneAt = this.clock + 0.35;
    } else if (step === 'ear') {
      soundEngine.playTableGadget('ear', k === 0);
      if (k === 0) {
        this.aside = true;
        // (the player nods too)
        if (!still()) for (const [at, way] of [[0.36, 0.13], [0.52, -0.13], [0.68, 0.1], [0.84, -0.1]]) table.after(at, () => this.looks().forEach((look) => (look.pitch += way)));
      }
    } else if (step === 'dots') {
      phoneActs.dots();
      if (k === 0) {
        // (once it is nearly there: from the ear it comes in from the side)
        this.aside = false;
        this.phoneAt = this.clock + 0.62;
      }
    } else if (step === 'gone') {
      phoneActs.strike(this.clock);
      soundEngine.playTableGadget('gone', k === 0);
    } else {
      this.phoneDown(k);
      table.after(0.4, () => this.turnBack(k));
    }
  }
  /** what the line at the top and the arrows say of this round, and how many acts are on their way that will change it */
  private ruled: { card: TargetCardType | null; way: 1 | -1; urges: number } = { card: null, way: 1, urges: 0 };
  private untold = 0;
  /** whose cards the player's neck goes to, and from when what it saw is shown */
  private peeking = 2;
  private peekFrom = 0;
  /** whose neck comes to the player's cards */
  private faced = -1;

  /**
   * The thing itself, in the hands of whoever uses it and on the table. `done` when it has done its work (at the latest when
   * nothing more can come of it). False: there is nothing to show it with.
   */
  private actItem(event: ItemEvent, by: number, target: number | null, done?: () => void): boolean {
    const { table, state } = this;
    const { item } = event;
    if (!table || !state || !table.items.ready) return false;
    if (item === 'tissue' || item === 'boss_call') return false;
    if ((item === 'fruit' || item === 'pot') && target === null) return false;
    if (item === 'pot') this.layPhone(by);
    let over = false;
    const finish = (): void => {
      if (over) return;
      over = true;
      if (item === 'fruit') this.peekFrom = 0;
      if (item === 'change' || item === 'chair' || item === 'urge') {
        this.untold = Math.max(0, this.untold - 1);
        if (event.card) this.ruled.card = event.card;
      }
      done?.();
      table.after(item === 'fruit' ? 1.1 : 0.4, () => this.turnBack(by));
    };
    if (by === 0) table.performers[0].still = still();
    if (by === 0 && item === 'fruit') {
      this.peeking = target!;
      this.peekFrom = Infinity;
    }
    if (by === 0 && item === 'jammer') {
      // (down to the box that comes beside their cards; at its switch up to the phone: `jamPhone`)
      this.aside = true;
      table.after(0.08, () => this.lookNear(new THREE.Vector3(0.06, table.feltTop + 0.1, 0.52).applyMatrix4(this.stage.seats[0].matrixWorld), 54));
    }
    this.faced = item === 'fruit' && target === 0 ? by : -1;
    const names = I18N[this.lang].cards;
    const more: ItemMore = {
      card: by === 0 ? this.shredding : null,
      change: { was: names[this.ruled.card ?? state!.targetCard], now: names[event.card ?? state!.targetCard], en: this.lang === 'en' },
      count: state!.items!.urges,
      en: this.lang === 'en',
      way: state!.items!.turnDir,
    };
    if (!table.useItem(by, item, target ?? undefined, finish, more)) return false;
    // (the line at the top and the arrows change when the thing itself has happened)
    if (item === 'change' || item === 'chair' || item === 'urge') this.untold += 1;
    table.after(6, finish);
    // (what a neighbour does on the glass before them is low in the picture: the view goes down with it, clear of the bar)
    const lies = item === 'urge' ? ITEM_SPOTS.urge : item === 'change' ? ITEM_SPOTS.sheet : null;
    if (by !== 0) this.turnTo(by, 0.45, lies && new THREE.Vector3(lies.x, table.feltTop, lies.z).applyMatrix4(this.stage.seats[by].matrixWorld));
    return true;
  }

  /**
   * What was used, said in one line and shown as far as there is something to show. `done` is called when the one it was used on
   * has taken it in (if they have to do something now).
   */
  private showItem(event: ItemEvent): 'pointed' | ((done: () => void) => void) | null {
    const { table, state } = this;
    if (!table || !state) return null;
    this.itemSent = -9;
    const [by] = event.seats.map((seat) => this.at(seat));
    const target = event.target === null ? null : this.at(event.target);
    const line = eventLine(event, {
      t: (zh, en) => this.t(zh, en),
      name: (seat) => this.nameOf(seat),
      me: this.mySeat,
      card: (card) => I18N[this.lang].cards[card],
      app: (app) => APP_NAMES[app as WorkAppId][this.lang],
    });
    // (a seal comes with a play, which is not said over the bar: the line says whose it is)
    const before = event.item === 'stamp' && by !== 0 ? this.t(`${this.nameOf(event.seats[0])} `, `${this.nameOf(event.seats[0])}'s play is `) : event.item === 'stamp' ? this.t('你这一手', 'Your play is ') : '';
    this.said = { text: before + line, until: this.clock + (event.item === 'stamp' || target === 0 ? 3.6 : 3) };
    this.log('item', by, `${event.item}${target === null ? '' : ` on ${target}`}${event.void ? ' void' : ''}`);
    if (event.item === 'boss_call' && target !== null) {
      const apps = (event.apps ?? []) as WorkAppId[];
      const seat = state.seats.find((one) => one.seat === event.target);
      this.phoneActs.expect(target, (seat?.checkedApps ?? []).filter((app) => !apps.includes(app)), apps);
      table.after(0.35, () => table.call(target));
      // (it never came to it: nothing is held back any longer)
      table.after(14, () => this.phoneActs.end(target));
    } else this.hearing?.play('notice');
    if (event.item !== 'tissue') table.performers.forEach((other, i) => i !== by && other.notice(table.eyesAt[by], 2.4));
    let come = false;
    let waits: (() => void) | null = null;
    // (which card it is now is not said before it stands on the sheet)
    const { said } = this;
    const acted = this.actItem(event, by, target, () => {
      come = true;
      waits?.();
      if (event.item === 'change') this.said = { text: said!.text, until: this.clock + 3 };
    });
    if (acted && event.item === 'change') this.said = { text: by === 0 ? this.t('你用了需求变更单', 'You filed a change request') : this.t(`${this.nameOf(event.seats[0])} 用了需求变更单`, `${this.nameOf(event.seats[0])} filed a change request`), until: this.clock + 4 };
    if (event.item === 'fruit' && target !== null && !acted) table.aside(by, 'stare', { target, intensity: 1, seconds: 2.2 });
    if (event.item === 'jammer' && !acted) {
      this.layPhone(by);
      table.after(0.9, () => this.turnBack(by));
    }
    if (event.item !== 'pot' && event.item !== 'boss_call') return null;
    if (target === null) return null;
    if (acted) {
      return (done) => {
        waits = done;
        if (come) done();
      };
    }
    this.layPhone(by);
    table.act(by, 'point', target);
    if (event.item === 'pot') this.turnBack(by);
    return 'pointed';
  }

  /** Every frame: the player's own items as they stand. */
  /** The flat hand is in use: switched on, and a card match (the dice have no hand). */
  private get flatOn(): boolean {
    return flatHand.on() && !this.dice && this.state?.gameMode !== 'dice';
  }

  /** A card of the flat hand may be taken into the choice or out of it now: as a click on the table's cards may. */
  private flatPickable(): boolean {
    const { table } = this;
    if (!table || !this.live || !this.flatOn || this.sent || this.choosing || this.pointing) return false;
    const fan = table.fans[0];
    return table.performers[0].holdingCards && fan.inHand && !fan.moving && fan.cards.length > 0;
  }

  /** Every frame: the flat hand as the match has it, and the hand at the table out of the way while it is shown. */
  private flatFrame(): void {
    const { table, state, flat } = this;
    if (!table || !flat) return;
    const fan = table.fans[0];
    const performer = table.performers[0];
    const on = this.live && this.flatOn;
    performer.flat = on;
    // (the cards are not shown twice, up or down: at the table only while a card is drawn out of them to be played)
    fan.group.visible = !on || table.playing(0);
    const me = state?.seats.find((seat) => seat.seat === this.mySeat);
    // (not before the deal of the item mode: what is still in the hand is the last round's, and on a phone the items lie down there
    // then; measured with them, the room would be kept free of them for the rest of the match: flatRoomFor)
    const shown = on && state !== null && state.phase !== 'ended' && !this.undealt && me?.alive === true && !this.away(0) && !performer.holdingPhone && fan.cards.length > 0;
    if (!shown) {
      flat.show(null);
      return;
    }
    const up = fan.inHand;
    const keys = this.hudRoot.querySelector('[data-input="keys"]') !== null;
    flat.show({
      up,
      faces: fan.cards.map((card) => card.userData.face as CardFace),
      chosen: fan.cards.map((card) => this.picks.includes(card)),
      at: keys && up ? this.cursor : -1,
      busy: up ? !this.flatPickable() : !this.tableState().can.raise,
      room: this.flatRoomFor(fan.cards.length),
    });
  }

  /**
   * Where the flat hand may lie: the widest stretch along the bottom that the bar, the lines over it, the talk button and the items
   * leave, left of the middle if there is one (the hand that held them is the left). Read a few times a second.
   */
  private flatRoomFor(count: number): { x: number; width: number; height: number } {
    const room = this.flatRoom;
    const box = this.stage.renderer.domElement.getBoundingClientRect();
    const key = `${count}|${box.width}x${box.height}`;
    if (key === room.key && this.clock - room.at < 0.25) return room;
    room.key = key;
    room.at = this.clock;
    const height = Math.round(THREE.MathUtils.clamp(box.height * 0.3, 104, 200));
    // (the chosen stand a fifth higher)
    const top = box.height - height * 1.2 - 16;
    const band = (rect: DOMRect): boolean => rect.width > 0 && rect.bottom > top && rect.top < box.height;
    const found = (selector: string): DOMRect[] =>
      [...document.querySelectorAll<HTMLElement>(selector)]
        .filter((el) => el.checkVisibility())
        .map((el) => el.getBoundingClientRect())
        .filter(band);
    // (the bar's tiles, the items and the line over the bar come and go, and the line changes its length: for the whole match the
    // cards keep clear of the furthest each has reached, so that they do not grow and shrink with them)
    const match = `${this.matchKey}|${box.width}x${box.height}`;
    if (room.match !== match) {
      Object.assign(room, { match, seen: [] });
      // (on a touch screen the line's place is known before it first comes: from the right thumb's tiles leftwards, at most so wide)
      const note = this.note.closest(".xb-ui[data-input='touch']") ? getComputedStyle(this.note) : null;
      const [right, most] = [parseFloat(note?.right ?? ''), parseFloat(note?.maxWidth ?? '')];
      if (right > 0 && most > 0) room.seen.push({ left: Math.floor(box.width - right - most), right: Math.ceil(box.width - right) });
    }
    for (const rect of found('.v2-hud .xb-bar .xb-chip, .v2-items:not([hidden]) .v2-item, .v2-hud .v2-note')) {
      const left = Math.floor(rect.left);
      const right = Math.ceil(rect.right);
      const near = room.seen.find((span) => left <= span.right && right >= span.left);
      if (near) Object.assign(near, { left: Math.min(near.left, left), right: Math.max(near.right, right) });
      else room.seen.push({ left, right });
    }
    // (an open talk panel only while it is open: the hand goes beside it)
    const blocks: { left: number; right: number }[] = [...found('.v2-talk__row, .v2-talk__panel'), ...room.seen];
    blocks.sort((a, b) => a.left - b.left);
    const gaps: [number, number][] = [];
    let from = 8;
    for (const rect of blocks) {
      if (rect.left > from) gaps.push([from, rect.left]);
      from = Math.max(from, rect.right);
    }
    gaps.push([from, box.width - 8]);
    const left = gaps.filter(([a, b]) => (a + b) / 2 < box.width / 2);
    const widest = (list: [number, number][]): [number, number] => list.reduce((best, gap) => (gap[1] - gap[0] > best[1] - best[0] ? gap : best));
    let [a, b] = widest(left.length ? left : gaps);
    // (too little room on the left, an open panel there: wherever there is the most)
    if (b - a < ((height * 512) / 736) * 2.2) [a, b] = widest(gaps);
    // (clear of what is beside it, on both ends, by what the turn of the outer cards takes)
    const off = Math.round(height * 0.08);
    const width = Math.max(0, Math.min(b - a - 20 - off * 2, ((height * 512) / 736) * (1 + 0.78 * Math.max(0, count - 1))));
    // (from the left end of it: it stays where it is when the line over the bar comes and goes)
    Object.assign(room, { x: a + 10 + off, width, height });
    return room;
  }

  private trayFrame(): void {
    this.phoneActs.update(this.clock);
    const { state, player } = this;
    const me = state?.seats.find((seat) => seat.seat === this.mySeat);
    if (this.arm && !this.usable(this.arm)) this.arm = null;
    // (a card is chosen in the hand: they come up by themselves)
    const performer = this.table?.performers[0];
    if (this.arm === 'shredder' && performer && !performer.holdingCards && !performer.engaged) this.table?.act(0, 'raise');
    if (!this.live || !state?.items || !me?.alive || state.phase === 'ended') {
      this.tray?.show(null);
      return;
    }
    const mine = this.items;
    const peek = player?.items?.peek ?? null;
    this.tray?.show({
      mine,
      usable: mine.map((item) => (item === 'tissue' ? this.breaking : this.usable(item))),
      armed: this.breaking && player?.items?.onBreak ? mine.indexOf('tissue') : this.arm ? mine.indexOf(this.arm) : -1,
      fresh: this.undealt && (state.round - 1) % ITEM_ROUNDS === 0 && this.dropped !== state.round ? mine.length - 1 : -1,
      drop: this.dropping,
      open: this.undealt,
      peek: peek && this.clock >= this.peekFrom ? { name: this.nameOf(peek.seat), cards: peek.cards } : null,
    });
  }

  /** The bar's prompts for what the player is doing with an item; null when the usual ones hold. */
  private itemPrompts(): ActionPrompt[] | null {
    const { state } = this;
    if (!state?.items) return null;
    if (this.breaking) {
      const on = this.player?.items?.onBreak ?? false;
      return [
        { id: 'item:away', label: this.t('躲一轮', 'Hide'), key: { code: 'Digit1', cap: '1' }, icon: 'tissue', state: on ? 'primary' : 'ready' },
        { id: 'item:stay', label: this.t('留下打牌', 'Stay'), key: { code: 'Digit2', cap: '2' }, icon: 'cardsUp', state: on ? 'ready' : 'primary' },
      ];
    }
    if (this.undealt || state.phase === 'item_shown') return [];
    const { arm } = this;
    if (!arm || arm === 'stamp' || !this.usable(arm)) return null;
    const off: ActionPrompt = { id: 'item:off', label: this.t('取消', 'Cancel'), key: { code: 'Escape', cap: 'Esc' }, icon: 'close', thumb: 'left' };
    if (this.pointing && this.picker) return [...this.picker.prompts(), { ...off, thumb: undefined }];
    if (arm === 'change') {
      return [...otherCards(state.targetCard).map((card, i): ActionPrompt => ({ id: `item:card:${card}`, label: I18N[this.lang].cards[card], key: { code: `Digit${i + 1}`, cap: String(i + 1) }, icon: 'change' })), off];
    }
    const ready = arm !== 'shredder' || (this.picks.length === 1 && this.inSync());
    return [
      { id: 'item:use', label: arm === 'shredder' ? this.t('碎掉', 'Shred it') : this.t('使用', 'Use it'), key: { code: 'Space', cap: this.t('空格', 'Space') }, icon: ITEM_TEXT[arm].icon, state: ready ? 'primary' : 'dim' },
      off,
    ];
  }

  private performItem(action: string): boolean {
    const { arm, state, table } = this;
    const [, what, card] = action.split(':');
    if (what === 'away' || what === 'stay') this.takeBreak(what === 'away');
    else if (what === 'off') this.disarm();
    else if (!arm || !state || !table) return false;
    else if (what === 'card') this.useItem(arm, { card: otherCards(state.targetCard).find((one) => one === card) });
    else if (arm === 'shredder') {
      if (this.picks.length !== 1 || !this.inSync()) return false;
      this.shredding = this.picks[0];
      this.useItem(arm, { cardIndex: table.fans[0].cards.indexOf(this.picks[0]) });
    } else this.useItem(arm);
    return true;
  }

  /** What the line over the bar says in the item mode; null when it is the usual. */
  private itemNote(): string | null {
    const { state, arm } = this;
    if (!state?.items) return null;
    if (this.dropping) return this.t(`道具最多 ${ITEM_HOLD_MAX} 个：选 1 个丢掉`, `Keep ${ITEM_HOLD_MAX} at most: drop one`);
    if (state.phase === 'item_discard') return this.t(`有人道具超过 ${ITEM_HOLD_MAX} 个，正在丢掉 1 个`, 'Somebody holds too many and drops one');
    if (this.breaking) return this.player?.items?.onBreak ? this.t('已选躲一轮，等发牌', 'You sit this one out') : this.t('马上发牌：用厕纸躲一轮吗？', 'Cards are coming: sit this one out?');
    if (state.phase === 'item_break') return this.t('马上发牌', 'Cards are coming');
    if (this.aiming) return { fruit: this.t('怪果：选一个人偷看手牌', 'Odd Fruit: whose hand?'), pot: this.t('黑锅：选一个人替你查手机', 'Pass the buck: who checks instead?'), boss_call: this.t('老板来电：选一个人', 'Boss call: who gets it?') }[this.aiming as 'fruit' | 'pot' | 'boss_call'];
    if (!arm || !this.usable(arm)) return null;
    if (arm === 'change') return this.t('需求变更单：选新的真牌', 'Change Request: choose the true card');
    if (arm === 'shredder') return this.picks.length ? this.t('碎纸机：碎掉这 1 张？', 'Shredder: shred this one?') : this.t('碎纸机：选 1 张手牌', 'Shredder: choose a card');
    if (arm === 'stamp') return this.picks.length ? this.t(`已选 ${this.picks.length} 张，点「盖章出牌」`, `${this.picks.length} chosen`) : this.most === 1 ? this.t('盖章出牌：选 1 张', 'Sealed play: choose 1') : this.t(`盖章出牌：选 1～${this.most} 张`, `Sealed play: choose 1–${this.most}`);
    const { zh, en, line } = ITEM_TEXT[arm];
    return this.t(`${zh}：${line.zh}`, `${en}: ${line.en}`);
  }

  // ------------------------------------------------------------------ the dice

  private diceGame(): DiceGame | null {
    const { table, dock } = this;
    if (!table || !dock) return null;
    return new DiceGame(
      dock,
      {
        table,
        // (the table's own time: it runs faster in the fast-forward)
        now: () => this.tableClock,
        at: (seat) => this.at(seat),
        nameOf: (seat) => this.nameOf(seat),
        english: () => this.lang === 'en',
        say: (text, seconds) => {
          this.said = { text, until: this.clock + seconds };
        },
        log: (kind, k, info) => this.log(kind, k, info),
        send: (msg) => this.player?.send(msg),
        turnTo: (k, share) => this.turnTo(k, share),
        turnBack: (k) => this.turnBack(k),
        lookNear: (point, fov) => this.lookNear(point, fov),
        lookFar: () => this.lookFar(),
        tipHead: (seconds) => {
          // (level, or a little over it: the can comes up into the lower half of the picture)
          const before = { ...this.stage.lookGoal };
          this.dock?.setAttribute('data-low', '');
          table.after(seconds, () => this.dock?.removeAttribute('data-low'));
          table.after(0.9, () => Object.assign(this.stage.lookGoal, { yaw: before.yaw * 0.4, pitch: Math.min(before.pitch, 0.1) }));
          table.after(seconds, () => {
            if (Math.abs(this.stage.lookGoal.pitch - Math.min(before.pitch, 0.1)) < 0.02) Object.assign(this.stage.lookGoal, before);
          });
        },
        sinkBack: () => {
          this.slumpOwn();
          // (out: as at the cards, a while later the phone comes up with what tonight holds, until it is put away)
          this.later(NOTICE_AFTER, () =>
            this.noticeUp('lark', this.t('「领导：两罐都下去了，精神不错嘛。今晚你值班。」', '"Line manager: Two cans down and wide awake? Good. You\'re on the night shift."')),
          );
        },
        dip: () => this.dipLamp(),
        out: (k) => this.hearing?.play('sink', k),
        ended: () => this.over(),
      },
      () => this.tell(),
    );
  }

  /**
   * The paper at the end, on a phone held sideways, goes to the side where it covers the least: the winner's face most of all, then
   * faces, then cards in hands or laid down. It is laid out unseen on the side that the winner leaves free, measured, and turned
   * over to the other side if that is better.
   */
  private placePaper(): void {
    const news = stageNews.get();
    if (!news.ended) {
      if (news.side !== null || news.placed) stageNews.set({ side: null, placed: false });
      return;
    }
    if (news.placed) return;
    const end = this.hudRoot.ownerDocument.querySelector<HTMLElement>('.v2-end');
    if (!end) return;
    const box = end.getBoundingClientRect();
    if (!this.low || !box.width) {
      stageNews.set({ placed: true });
      return;
    }
    const winner = this.state?.winnerSeat === null || this.state?.winnerSeat === undefined ? -1 : this.at(this.state.winnerSeat);
    const spots = this.spots();
    const cost = (left: number, right: number): number =>
      spots
        .filter(({ x, y }) => x > left && x < right && y > box.top && y < box.bottom)
        .reduce((sum, { what }) => sum + (/^(eyes|mouth|chin|face) /.test(what) ? (Number(what.split(' ')[1]) === winner ? 6 : 3) : what === 'wall clock' ? 0 : 1), 0);
    const width = window.innerWidth;
    const here = cost(box.left, box.right);
    const there = cost(width - box.right, width - box.left);
    const side = end.dataset.side === 'left' ? 'left' : 'right';
    stageNews.set({ side: there < here ? (side === 'left' ? 'right' : 'left') : side, placed: true });
  }

  /** The match is over, and it has been shown: from here the paper is on its way. */
  private over(): void {
    this.endAt = this.clock;
    if (this.state?.gameMode !== 'dice') firstMatch.over();
    const seconds = 23 * 3600 + 52 * 60 + this.stage.clock;
    stageNews.set({ clock: `${String(Math.floor(seconds / 3600) % 24).padStart(2, '0')}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}` });
    const won = this.state?.winnerSeat === this.mySeat;
    this.table?.after(0.4, () => this.hearing?.play(won ? 'home' : 'stay'));
  }

  private dipLamp(): void {
    if (!this.dip) this.hearing?.play('lamp');
    this.dip = this.dip ?? { at: this.clock, base: [this.stage.room.key.intensity, this.stage.room.through.intensity, this.stage.room.bounce.intensity] };
  }

  private get low(): boolean {
    return window.innerHeight <= LOW.height;
  }
  /** How far down the view is when nothing is asked of the player, and when they decide. */
  private get rest(): number {
    return this.low ? LOW.rest : this.state?.gameMode === 'dice' ? REST_DICE : REST;
  }
  private get lean(): number {
    return this.low ? LOW.over : this.state?.gameMode === 'dice' ? OVER_DICE : OVER_CARDS;
  }

  private leaning = REST;
  /**
   * The view goes down to the player's own things for their turn and up again after it. Only from where the other of the
   * two left it: a player who has turned to look elsewhere keeps their view.
   */
  private leanOver(pitch: number): void {
    if (pitch === this.leaning) return;
    const from = this.leaning;
    this.leaning = pitch;
    for (const look of this.looks()) if (Math.abs(look.pitch - from) < 0.02) look.pitch = pitch;
  }

  /**
   * Where the view goes, where it was sent, and where it goes back to: what moves the head a little moves all of them, or the
   * place it was sent to is taken for one that the player looks at, and the view never comes back from it.
   */
  private looks(): { yaw: number; pitch: number }[] {
    const all = new Set([this.stage.lookGoal, this.turned, this.turned?.before, this.near, this.near?.before, this.lookBefore]);
    return [...all].filter((look) => !!look);
  }

  /** The view goes to a place on the table and the lens narrows, until `lookFar` (the player can still look elsewhere). */
  private lookNear(point: THREE.Vector3, fov: number): void {
    const { table } = this;
    if (!table || this.lookBefore) return;
    const { camera, lookGoal } = this.stage;
    const to = point.clone().sub(table.eye);
    const before = this.near?.before ?? this.turned?.before ?? { yaw: lookGoal.yaw, pitch: lookGoal.pitch };
    this.turned = null;
    if (!this.wideFov) this.wideFov = camera.fov;
    // (on a narrow picture the lens stays wide enough for the width)
    this.near = { yaw: Math.atan2(to.x, to.z), pitch: Math.asin(-to.y / to.length()), fov: Math.min(this.wideFov, camera.aspect < 1.5 ? fov * (1.5 / camera.aspect) : fov), before };
    Object.assign(lookGoal, { yaw: this.near.yaw, pitch: this.near.pitch });
  }

  private lookFar(): void {
    const { near } = this;
    if (!near) return;
    this.near = null;
    const goal = this.stage.lookGoal;
    if (Math.abs(goal.yaw - near.yaw) < 0.01 && Math.abs(goal.pitch - near.pitch) < 0.01) Object.assign(goal, near.before);
  }

  /**
   * A card with a rule of its own was turned over (devil mode: the urgent card; chaos mode: the two hard cards):
   * the lamp stutters cold, the one who played it enjoys it, the ones it falls on take it in, and one line says it.
   */
  private special(reveal: RevealInfo): void {
    const { table } = this;
    if (!table || !reveal.specialTrigger) return;
    const by = this.at(reveal.targetSeat);
    const mine = by === 0;
    const name = this.nameOf(reveal.targetSeat);
    const card = I18N[this.lang].cards[reveal.specialTrigger];
    const text =
      reveal.specialTrigger === 'DEVIL'
        ? this.t(`有「${card}」！除了${mine ? '你' : `出牌的${name}`}，全桌受罚`, `${card}! Everyone checks but ${mine ? 'you' : name}`)
        : reveal.specialTrigger === 'CHAOS'
          ? this.t(`有「${card}」！全桌受罚`, `${card}! Everyone checks`)
          : this.t(`有「${card}」！${mine ? '你' : `出牌的${name}`}选择谁受罚`, `${card}! ${mine ? 'You pick' : `${name} picks`} who checks`);
    this.said = { text, until: this.clock + 3.6 };
    this.log('special', by, reveal.specialTrigger);
    this.dipLamp();
    this.buzzFrom = this.clock + 1;
    this.stage.shake(0.008);
    table.performers.forEach((other, i) => i !== by && other.notice(table.eyesAt[by], 3));
    this.turnTo(by, 0.45);
    table.after(3, () => this.turnBack(by));
    table.aside(by, reveal.specialTrigger === 'CHAOS' ? 'shrug' : 'smirk', { intensity: 1, seconds: 1.8 });
    reveal.punishedSeats.forEach((seat, order) => {
      const k = this.at(seat);
      if (k !== by) table.after(0.25 + order * 0.18, () => table.aside(k, order % 2 ? 'slump' : 'gulp', { intensity: 0.9, seconds: 1.4 }));
    });
  }

  /** A challenge: the accuser slams the table at the accused, and the challenged cards are turned over. */
  private showReveal(reveal: RevealInfo): void {
    const { table } = this;
    if (!table) return;
    const accuser = this.at(reveal.accuserSeat);
    const target = this.at(reveal.targetSeat);
    const faces = reveal.cards.map(faceOf);
    let waited = 0;
    tableTalk.hold('reveal', 5000); // (until the hand is down and the cards lie there: Hearing)
    const start = (): void => {
      // (the accused lays the last of their cards first, if they are still at it)
      if (table.playing(target) && waited < 3) {
        waited += 0.2;
        table.after(0.2, start);
        return;
      }
      table.act(accuser, 'slam', target);
      table.after(0.85, () => table.reveal(faces));
      table.after(1.1, () => this.stuck.glance(new THREE.Vector3(0, table.feltTop, 0.03), 2000 + (this.state?.round ?? 0) * 64 + (this.state?.pileCount ?? 0)));
      if (reveal.specialTrigger) table.after(1.5, () => this.special(reveal));
    };
    start();
  }

  // ------------------------------------------------------------------ the player's moves

  private tableState(): TableState {
    const { table, state } = this;
    const none: TableState = { holdingCards: false, cards: 0, can: { raise: false, lower: false, play: false, slam: false, phone: false } };
    // (nothing can be done before the match as it stands has been put on the table)
    if (!table || !state || !this.live || !this.shown || this.dirty || this.shown.room !== state.roomId) return none;
    // (the match is over: the end window has what is left to choose)
    if (state.phase === 'ended') return { ...none, prompts: [] };
    if (this.notice?.up) return { ...none, prompts: [{ id: 'notice:away', label: this.t('收起手机', 'Put it away'), key: { code: 'Space', cap: this.t('空格', 'Space') }, icon: 'phone', state: 'primary' }] };
    // (out, the notice read: stay and watch the rest, or go; once watching, the way out stays there)
    const out = this.outStage();
    const go: ActionPrompt = { id: 'out:leave', label: this.t('先去加班', 'Off to work'), key: { code: 'KeyL', cap: 'L' }, icon: 'laptop' };
    if (out === 'ask') return { ...none, prompts: [{ id: 'out:watch', label: this.t('多看一会', 'Watch a bit'), key: { code: 'Space', cap: this.t('空格', 'Space') }, icon: 'stare', state: 'primary' }, go] };
    if (out === 'watch') return { ...none, prompts: [go] };
    if (this.dice) return { ...none, prompts: this.dice.prompts() };
    const prompts = this.itemPrompts();
    if (prompts) return { ...none, prompts };
    if (this.pointing && this.picker) return { ...none, prompts: this.picker.prompts() };
    const performer = table.performers[0];
    const me = state.seats.find((seat) => seat.seat === this.mySeat);
    const cards = table.fans[0].cards.length;
    const holding = performer.holdingCards;
    const free = !performer.engaged && !table.playing(0) && me?.alive === true && this.clock >= this.dealtAt;
    const mine = state.phase === 'playing' && state.turnSeat === this.mySeat && state.gameMode !== 'dice';
    const waiting = this.sent !== null || this.clock - this.challenged < 2.5;
    return {
      holdingCards: holding,
      cards,
      ...(this.arm === 'stamp' ? { play: this.t('盖章出牌', 'Seal it') } : {}),
      can: {
        raise: free && !holding && cards > 0,
        lower: free && holding && !waiting,
        play: free && mine && holding && !waiting && this.picks.length > 0 && this.inSync(),
        slam: free && mine && !waiting && state.lastPlay !== null && state.lastPlay.seat !== this.mySeat && !state.items?.stamped,
        phone: free && state.phase === 'phone_check' && state.punishedSeat === this.mySeat && !performer.holdingPhone,
      },
    };
  }

  /** The cards in the player's hand at the table are the ones the match says they hold, in that order. */
  private inSync(): boolean {
    const fan = this.table?.fans[0];
    const hand = this.player?.hand ?? [];
    return fan !== undefined && fan.cards.length === hand.length && fan.cards.every((card, i) => card.userData.face === faceOf(hand[i]));
  }

  private perform(action: string): boolean {
    this.settle();
    const { table, player } = this;
    if (!table || !player) return false;
    if (action === 'notice:away') {
      this.noticeDown();
      return true;
    }
    if (action === 'out:watch' && this.outStage() === 'ask') {
      this.watching = this.matchKey;
      this.outFrame();
      return true;
    }
    if (action === 'out:leave' && this.outStage() !== 'none') {
      this.player?.leave?.();
      return true;
    }
    if (this.dice) return this.dice.perform(action);
    if (action.startsWith('item:')) return this.performItem(action);
    if (action.startsWith('seat')) {
      this.chooseTarget(Number(action.slice(4)));
      return true;
    }
    if (this.tableState().can[action as PlayerAction] !== true) return false;
    if (action === 'raise' || action === 'lower') {
      // (what is chosen stays chosen while the cards are down: it shows again when they are up)
      table.act(0, action);
      if (action === 'lower') table.fans[0].point(-1);
    } else if (action === 'play') {
      const fan = table.fans[0];
      const indices = this.picks.map((card) => fan.cards.indexOf(card)).filter((index) => index >= 0);
      if (!indices.length) return false;
      const sealed = this.arm === 'stamp' && this.usable('stamp');
      this.arm = null;
      this.sent = { picks: this.picks.slice(), at: this.clock };
      this.playedAt = this.clock;
      player.send({ t: 'play_cards', cardIndices: indices, ...(sealed ? { stamp: true } : {}) });
    } else if (action === 'slam') {
      this.challenged = this.clock;
      player.send({ t: 'call_liar' });
    } else if (action === 'phone') {
      // the phone comes up before the eyes; its apps can be chosen once it is there
      table.takePhone(0);
      this.phoneAt = this.clock + 0.95;
      this.lightPhone(0, 0.7);
    }
    this.tell();
    return true;
  }

  private choose(picks: THREE.Mesh[]): void {
    const fan = this.table?.fans[0];
    if (!fan) return;
    const before = this.picks.length;
    this.picks = picks.filter((card) => fan.cards.includes(card));
    if (fan.inHand && this.picks.length !== before) this.hearing?.play('pick');
    fan.choose(this.picks.map((card) => fan.cards.indexOf(card)));
  }

  /** A card into the choice, or out of it again. In anyone's turn: nothing is sent before the player's own. */
  private togglePick(card: THREE.Mesh): void {
    if (this.picks.includes(card)) this.choose(this.picks.filter((other) => other !== card));
    // (the urgent card of the devil mode goes alone: choosing it drops the others, choosing another drops it)
    else if (card.userData.face === 'devil') this.choose([card]);
    // (one more than may be played: the oldest choice gives way)
    else this.choose([...this.picks.filter((other) => other.userData.face !== 'devil'), card].slice(-this.most));
  }

  /** How many cards may be played at once, as the mode has it. */
  private get most(): number {
    return this.state?.gameMode === 'chaos' || this.arm === 'shredder' ? 1 : MAX_PLAY_CARDS;
  }

  /** Choosing cards in the hand: the card under the pointer stirs, a click or tap takes it in or out of the choice. */
  private bindPicking(): void {
    const element = this.stage.renderer.domElement;
    const ray = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const cardAt = (event: PointerEvent): THREE.Mesh | null => {
      const { table } = this;
      // (shown flat over the picture, the hand at the table is not there to be touched)
      if (!table || !this.live || !table.performers[0].holdingCards || this.sent || this.flatOn) return null;
      const fan = table.fans[0];
      if (!fan.inHand || fan.moving || !fan.cards.length) return null;
      const box = element.getBoundingClientRect();
      pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1);
      ray.setFromCamera(pointer, this.stage.camera);
      const hit = ray.intersectObjects(fan.cards, false)[0];
      return (hit?.object as THREE.Mesh | undefined) ?? null;
    };
    const appAt = (event: PointerEvent): WorkAppId | null => {
      const screen = this.screens[0];
      if (!screen || !this.choosing) return null;
      const box = element.getBoundingClientRect();
      pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1);
      ray.setFromCamera(pointer, this.stage.camera);
      const hit = ray.intersectObject(screen.mesh, false)[0];
      return hit?.uv ? screen.appAt(hit.uv) : null;
    };
    let down: { x: number; y: number; at: number } | null = null;
    const onDown = (event: PointerEvent): void => {
      down = { x: event.clientX, y: event.clientY, at: performance.now() };
    };
    const onMove = (event: PointerEvent): void => {
      // (while the view is turned, by a drag or by a finger, the middle of the view chooses)
      this.picker?.point(event.buttons || event.pointerType !== 'mouse' ? null : { x: event.clientX, y: event.clientY });
      this.hovered = null;
      if (event.buttons) {
        this.turnedAt = this.clock;
        return;
      }
      if (this.pointing) {
        element.style.cursor = this.picker?.at(event.clientX, event.clientY) ? 'pointer' : 'grab';
        return;
      }
      if (this.choosing) {
        this.appHover = appAt(event);
        element.style.cursor = this.appHover ? 'pointer' : 'grab';
        return;
      }
      const card = cardAt(event);
      const fan = this.table?.fans[0];
      fan?.point(card ? fan.cards.indexOf(card) : -1);
      element.style.cursor = card ? 'pointer' : 'grab';
      if (!card && event.pointerType === 'mouse') this.hovered = this.picker?.personAt(event.clientX, event.clientY) ?? null;
    };
    const onUp = (event: PointerEvent): void => {
      const from = down;
      down = null;
      if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 6 || performance.now() - from.at > 600) return;
      this.settle();
      if (this.choosing) {
        const app = appAt(event);
        if (app) this.chooseApp(app);
        return;
      }
      if (this.pointing) {
        const chosen = this.picker?.at(event.clientX, event.clientY);
        if (chosen) this.chooseTarget(chosen.seat);
        return;
      }
      const card = cardAt(event);
      if (!card) return;
      this.cursor = this.table?.fans[0].cards.indexOf(card) ?? -1;
      this.togglePick(card);
      this.tell();
    };
    element.addEventListener('pointerdown', onDown);
    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerup', onUp);
    const onLeave = (): void => {
      this.picker?.point(null);
      this.hovered = null;
    };
    element.addEventListener('pointerleave', onLeave);
    this.release.push(() => element.removeEventListener('pointerleave', onLeave));
    this.release.push(() => {
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onUp);
    });
  }

  private tell(): void {
    const now = this.tableState();
    const key = JSON.stringify(now);
    if (key !== this.told) {
      this.told = key;
      this.listeners.forEach((listener) => listener(now));
    }
    // what the bar cannot say: choose cards first
    const { state, table } = this;
    const mine = this.live && state?.phase === 'playing' && state.turnSeat === this.mySeat && table !== null && table.fans[0].cards.length > 0;
    if (this.said && this.clock > this.said.until) this.said = null;
    // (with the phone before the player's eyes the phone itself says what to do)
    const phone = now.can.phone ? this.t('轮到你查手机', 'Your turn to check the phone') : '';
    const alone = this.picks.some((card) => card.userData.face === 'devil');
    const keys = this.hudRoot.querySelector('[data-input="keys"]') !== null;
    // (on a phone the line has two rows' room: it breaks where the sense does, not before the last word)
    const turn = keys ? this.t('轮到你出牌：', 'Your turn: ') : this.t('轮到你出牌：\n', 'Your turn:\n');
    const pick = turn + (this.most === 1 ? this.t('选 1 张', 'choose 1') : this.t(`选 1～${this.most} 张`, `choose 1–${this.most}`));
    // (chosen in somebody else's turn: kept for the player's own)
    const ahead = this.picks.length && state?.phase === 'playing' && table?.performers[0].holdingCards ? this.t(`已选 ${this.picks.length} 张，轮到你时出牌`, `${this.picks.length} chosen. Play them on your turn`) : '';
    const chosen = alone ? I18N[this.lang].devilSoloHint : this.t(`已选 ${this.picks.length} 张，点「出牌」`, `${this.picks.length} chosen`);
    const choose = this.pointing
      ? this.t('选一个人查手机', 'Choose who checks')
      : this.live && state?.phase === 'choose_target' && state.chooserSeat !== null && state.chooserSeat !== this.mySeat ? this.t(`${this.nameOf(state.chooserSeat)} 正在选谁受罚`, `${this.nameOf(state.chooserSeat)} is choosing`) : '';
    const itemNote = this.live ? this.itemNote() : null;
    // (a choice about an item that is the player's to make goes before what has just been said)
    const deciding = this.live && (this.dropping || this.breaking);
    const sealed = mine && state?.items?.stamped === true && state.lastPlay?.seat !== this.mySeat;
    const outAsk = this.outStage() === 'ask' ? this.t('多看一会，还是先去加班？加班费在本局结束后结算', 'Watch a bit, or off to work? Pay comes when the match ends') : '';
    const text = outAsk ? outAsk : itemNote && (deciding || this.arm) ? itemNote : this.pointing ? choose : this.said ? this.said.text : itemNote ? itemNote : this.dice ? this.dice.note() : choose ? choose : phone ? phone : this.live && state?.phase !== 'ended' && this.away(0) ? this.t('你在洗手间，本轮不出牌，也不受罚', 'You are in the restroom this round') : this.sent ? '' : !mine ? ahead : !now.holdingCards && !this.table?.performers[0].holdingCards ? this.t('轮到你出牌：先举牌', 'Your turn: pick up your cards') : this.picks.length ? chosen : sealed ? this.t('上家盖了公章：不能质疑，只能出牌', 'Sealed: no call, play on') : pick;
    if (this.noteText.textContent !== text) this.noteText.textContent = text;
    // (with the player's head back the faces are low in the picture: the line goes up to the dark over them)
    this.note.toggleAttribute('data-high', this.stage.lookGoal.pitch < -0.2);
    // the player's own time, where they decide (on the phone it is on the phone)
    const due = state?.phase === 'phone_check' && state.punishedSeat === this.mySeat && (now.can.phone || this.arm !== null);
    const own = !this.sent && !this.asked && state !== null && state.deadlineMs > 0 && (this.dice ? this.dice.asking : mine || this.pointing || due || deciding);
    this.leanOver(own && !this.pointing && !deciding ? this.lean : this.rest);
    this.noteText.hidden = text === '';
    this.noteTime.hidden = this.noteLeft.hidden = !own;
    if (own) {
      const exact = Math.max(0, (state.deadlineMs - (Date.now() + (this.player?.offsetMs ?? 0))) / 1000);
      this.timeLeft = exact;
      // (the break before the deal is longer when there is something new to read)
      const choice = `${state.phase}:${state.round}`;
      if (deciding && this.choiceTime.key !== choice) this.choiceTime = { key: choice, total: Math.max(1, exact) };
      const total = deciding ? this.choiceTime.total : (due ? PHONE_CHECK_TIMEOUT_MS : this.pointing && !this.aiming ? CHOOSE_TARGET_TIMEOUT_MS : TURN_TIMEOUT_MS) / 1000;
      const seconds = String(Math.ceil(exact));
      if (this.noteTime.textContent !== seconds) this.noteTime.textContent = seconds;
      this.noteLeft.style.transform = `scaleX(${Math.min(1, exact / total).toFixed(3)})`;
      this.note.toggleAttribute('data-late', exact <= (deciding ? 3 : 10));
    } else this.note.removeAttribute('data-late');
    this.note.hidden = (text === '' && !own) || (this.lookBefore !== null && this.arm === null);
  }

  // ------------------------------------------------------------------ every frame

  private update(dt: number): void {
    this.clock += dt;
    this.tableClock += dt * this.speedNow;
    for (let i = 0; i < this.soon.length; ) {
      if (this.soon[i].at <= this.clock) this.soon.splice(i, 1)[0].run();
      else i += 1;
    }
    this.timeLeft = null;
    const { table } = this;
    if (this.dirty) {
      this.dirty = false;
      this.apply();
    }
    if (table && this.tableCast === this.wantedCast) {
      // a move that the match did not take is given back after a while
      if (this.sent && this.clock - this.sent.at > 3) this.sent = null;
      // hands follow the match once nothing is on its way: a card gone or come without a play to show for it
      if (this.live && this.clock >= this.dealtAt && this.shown) {
        table.fans.forEach((fan, k) => {
          // (one whose message is being opened keeps their cards until it shows)
          if (table.playing(k) || table.performers[k].engaged || fan.moving || this.opening?.k === k) return;
          const want = this.handOf(k);
          const same = fan.cards.length === want.length && (k !== 0 || fan.cards.every((card, i) => card.userData.face === want[i]));
          if (!same) {
            table.setHand(k, want);
            if (k === 0) this.choose([]);
          }
        });
      }
      this.dice?.update();
      this.thinking.update();
      this.stuck.update(dt);
      // (the paper is coming, or this is another match: the notice goes down)
      if (this.notice && (!this.live || this.state?.phase === 'ended' || this.state?.roomId !== this.shown?.room)) {
        this.noticeDown();
        this.notice = null;
      } else if (this.notice?.up && this.clock - this.notice.at >= NOTICE_HOLD) this.noticeDown();
      // (it ends with the think it was said in, or gives way at once to anything else that is said: chatter.ts)
      const cut = this.muttering !== null && !chatter.isUp(this.muttering.id, performance.now()) && this.clock < this.muttering.until - 0.3;
      if (this.muttering && (this.clock >= this.muttering.until || !this.live || this.thinking.current !== this.muttering.think || cut)) {
        // (the think is over, or it was cut short: what is still heard of it fades out too)
        if (!this.live || this.thinking.current !== this.muttering.think || cut) mutterEnd(this.muttering.seat);
        chatter.end(this.muttering.id, performance.now());
        this.muttering = null;
        this.sayAll();
      }
      this.trayFrame();
      this.targetFrame();
      this.flatFrame();
      this.speedNow = this.quickFrame();
      table.quicken(this.speedNow);
      table.step(dt);
      this.trueCardFrame(dt, table);
      this.stage.render(dt, this.menuFrame?.(dt) ?? table.eye, 0);
    } else {
      this.stage.render(dt, this.menuFrame?.(dt) ?? this.idleEye, 0);
    }
    this.slumpFrame();
    this.phoneFrame(dt);
    this.othersFrame();
    this.tell();
    this.help.frame();
    this.peopleFrame();
    this.outFrame();
    this.noteFrame();
    this.hearFrame(dt);
    // the look hint is for the first seconds of a match; the end window waits for the win and the losses to play
    const live = this.live;
    if (live && this.liveAt < 0) this.liveAt = this.clock;
    if (!live) this.liveAt = -1;
    const hint = this.hud.hint.el;
    if (hint) hint.style.display = live && this.clock - this.liveAt < 7 ? '' : 'none';
    stageNews.set({ ended: this.endAt >= 0 && this.clock - this.endAt > 5, reading: this.lookBefore !== null });
    this.placePaper();
    // while the match waits for the player (their turn, their phone to take) the action bar does not fade out
    const { state } = this;
    const owed = live && state !== null && ((state.phase === 'playing' && state.turnSeat === this.mySeat) || this.pointing || (state.phase === 'phone_check' && state.punishedSeat === this.mySeat) || this.dropping || this.breaking || this.notice?.up === true || this.outStage() === 'ask');
    this.clearFrame(owed || this.arm !== null || this.aiming !== null || this.dice?.asking === true);
    if (owed && this.clock - this.wokeAt > 2) {
      this.wokeAt = this.clock;
      this.hud.bar.wake();
    }
  }

  /** where the line stands if nothing is in its way (CSS pixels), what it said when that was read, and when it was last looked at */
  private noteHome: DOMRect | null = null;
  private noteSide: DOMRect | null = null;
  private noteKey = '';
  private noteAt = -1;

  /** The line over the bar keeps off what lies on the table: with a card under it, it goes to its other place, if that is free. */
  private noteFrame(): void {
    const { note, table } = this;
    const { width, height } = this.stage.renderer.domElement.getBoundingClientRect();
    const key = note.hidden || !table || this.dropping || note.hasAttribute('data-high') ? '' : `${this.noteText.textContent}|${this.noteTime.hidden}|${width}x${height}`;
    if (key === '') {
      note.removeAttribute('data-side');
      this.noteKey = '';
      return;
    }
    const fresh = key !== this.noteKey;
    if (!fresh && this.clock - this.noteAt < 0.15) return;
    this.noteAt = this.clock;
    const was = note.hasAttribute('data-side');
    if (fresh) {
      this.noteKey = key;
      note.removeAttribute('data-side');
      this.noteHome = note.getBoundingClientRect();
      const bar = note.parentElement?.querySelector('.xb-bar')?.getBoundingClientRect();
      note.style.setProperty('--v2-side', `${Math.round((bar?.width ? bar.right : this.noteHome.right) + 12)}px`);
      note.setAttribute('data-side', '');
      this.noteSide = note.getBoundingClientRect();
      note.removeAttribute('data-side');
    }
    const at = new THREE.Vector3();
    const under = (card: THREE.Object3D, home: DOMRect, margin: number): boolean => {
      const point = card.getWorldPosition(at).project(this.stage.camera);
      const x = (point.x * 0.5 + 0.5) * width;
      const y = (-point.y * 0.5 + 0.5) * height;
      return point.z < 1 && x > home.left - margin && x < home.right + margin && y > home.top - margin && y < home.bottom + margin;
    };
    // (it goes back only when what lay there is well away: the view breathes)
    const cups = this.dice ? table!.diceSets.map(({ cup }) => cup) : [];
    const lies = (this.dice ? cups : table!.played).some((thing) => under(thing, this.noteHome!, was ? 20 : 0));
    const taken = lies && (cups.some((cup) => under(cup, this.noteSide!, was ? 0 : 8)) || [1, 2, 3].some((k) => table!.fans[k].cards.some((card) => under(card, this.noteSide!, was ? 0 : 8))));
    note.toggleAttribute('data-side', lies && !taken);
  }

  private thinAt = -1;
  /**
   * What stays where it is, the prompts, the item tiles, the corner's buttons, and the line when it has nowhere else to go, turns
   * nearly clear while a card, a cup or a face lies under it (it happens when the view is turned to somebody). Never while the
   * match waits for the player, and not under the pointer: then it is there to be pressed.
   */
  private clearFrame(owed: boolean): void {
    if (this.clock - this.thinAt < 0.12) return;
    this.thinAt = this.clock;
    const spots = owed || !this.table || !this.live ? [] : this.spots().filter(({ what }) => what !== 'wall clock' && what !== 'bid');
    for (const el of document.querySelectorAll<HTMLElement>('.v2-hud .xb-chip, .v2-hud .v2-note, .v2-hud .v2-item, .v2-corner .v2-tool, .v2-talk__row .v2-tool')) {
      const thin = el.hasAttribute('data-thin');
      if (!spots.length && !thin) continue;
      const box = el.getBoundingClientRect();
      // (it comes back only when what lay there is well away)
      const margin = thin ? 14 : 2;
      const lies = box.width > 0 && spots.some(({ x, y }) => x > box.left - margin && x < box.right + margin && y > box.top - margin && y < box.bottom + margin);
      if (lies !== thin) el.toggleAttribute('data-thin', lies);
    }
  }

  /**
   * The round's true card, over the middle of the table, on a computer (keys and pointer): said there and not in the status line.
   * On a touch screen it stays in the status line, where small letters can be read. It is there from the deal on, while the
   * round is played; it goes up out of the way when the cards are turned over, a phone is checked, the phone is before the
   * player's eyes, and when the match is over. In the dice game there is none.
   */
  private trueCardFrame(dt: number, table: Table): void {
    const { state } = this;
    const desk = this.live && state !== null && state.gameMode !== 'dice' && !this.dice && this.hudRoot.querySelector('[data-input="keys"]') !== null;
    if (desk !== this.status.hasAttribute('data-desk')) {
      this.status.toggleAttribute('data-desk', desk);
      // (the line is measured again without it, or with it)
      this.statusKey = '';
    }
    const card = desk && this.shown?.dealt && !this.undealt && state.round > 0 ? (this.ruled.card ?? state.targetCard) : null;
    const wanted = card !== null && state?.phase === 'playing' && this.lookBefore === null && !this.notice?.up;
    this.trueCard.update(dt, card, this.lang === 'en', wanted, table.feltTop, table.eye);
  }

  /** For checks: the true card over the table, and where it is on the screen (CSS pixels). */
  trueCardOnScreen(): { shown: number; card: string | null; box: { left: number; top: number; right: number; bottom: number } | null } {
    return { ...this.trueCard.state, box: this.trueCard.box(this.stage.camera, this.stage.renderer.domElement.getBoundingClientRect()) };
  }

  /**
   * The status line and the people's plates, every frame. They say what the scene has shown, never what the match
   * already knows: a check that is still being read, a count that is still running.
   */
  private peopleFrame(): void {
    const { table, state, dice, plates } = this;
    const live = this.live && table !== null && state !== null && this.shown !== null && state.phase !== 'lobby';
    if (!plates) return;
    if (live && !dice) {
      if (this.clock >= this.factsFrom) {
        for (const seat of state.seats) {
          // (the boss's two go out one by one, when they are seen to)
          this.unread[seat.seat] = APPS.length - seat.checkedApps.length + this.phoneActs.held(this.at(seat.seat));
          this.gone[seat.seat] = !seat.alive;
        }
      }
      if (![0, 1, 2, 3].some((k) => table.playing(k)) && this.shown!.play !== '') this.pile = state.pileCount;
      else if (state.pileCount === 0) this.pile = 0;
    }

    // top left
    if (state && this.untold === 0) this.ruled = { card: state.targetCard, way: state.items?.turnDir ?? 1, urges: state.items?.urges ?? 0 };
    const { ruled } = this;
    if (live && this.table) {
      // (where the order can change, it lies on the glass whose turn is next)
      const { order } = this.table;
      const shown = order.object.visible;
      order.show(state.items !== null && state.items !== undefined);
      if (!shown) order.turn(ruled.way, null);
      else if (this.untold === 0 && order.way !== ruled.way) order.turn(ruled.way, 0);
      order.next(state.phase === 'playing' && !this.undealt ? this.at(state.turnSeat) : null);
    } else this.table?.order.show(false);
    const card = live && !dice ? I18N[this.lang].cards[ruled.card ?? state.targetCard] : '';
    const bid = live && dice ? dice.bid : null;
    const round = dice ? dice.round : (this.shown?.round ?? 0);
    const on = live && this.lookBefore === null && round > 0 && state.phase !== 'ended';
    // (nobody is left to wait for: the match says that it hurries, once the last loss has been seen)
    const people = live ? state.seats.filter((seat) => !seat.bot) : [];
    const quick = people.length > 0 && people.every((seat) => (dice ? dice.gone[seat.seat] : this.gone[seat.seat]));
    const { items } = state ?? {};
    const undealt = this.undealt;
    // (the last play is not said here: it is the mark over the head of whoever made it, below. Nor what lies on the table: the
    // cards lie there, and how many does not decide anything)
    const truth = live ? (ruled.card ?? state.targetCard) : null;
    const key = on ? `${this.lang}|${quick}|${undealt}|${items ? `${ruled.way}${ruled.urges}` : ''}|${round}|${card}|${truth}|${bid ? `${bid.quantity}x${bid.face}x${bid.seat}` : ''}|${dice?.dice ?? ''}` : '';
    if (key !== this.statusKey) {
      this.statusKey = key;
      this.status.hidden = !on;
      this.status.toggleAttribute('data-dice', dice !== null);
      if (on) {
        const what = make('span', 'v2-status__what');
        if (undealt) what.append(make('em', '', this.t('还没发牌', 'not dealt yet')));
        else if (!dice) {
          // (the true card as a little card of its own colours, under the name it has on the cards)
          const face = make('b', 'v2-status__card', card);
          face.dataset.card = truth ?? '';
          what.append(make('em', '', this.t('本轮真牌', 'True card')), face);
        } else if (bid) {
          what.append(this.t(`${bid.quantity} 个`, `${bid.quantity} ×`));
          what.insertAdjacentHTML('beforeend', dieSvg(bid.face));
          what.append(make('em', '', this.at(bid.seat) === 0 ? this.t('你叫的', 'your bid') : this.t(`${this.nameOf(bid.seat)}叫的`, this.nameOf(bid.seat))));
        } else what.append(make('em', '', this.t('还没人叫点', 'no bid yet')));
        const row = make('div', 'v2-status__row');
        row.append(
          make('span', 'v2-status__round', this.t(`第 ${round} 轮`, `Round ${round}`)),
          what,
          ...(dice ? [make('span', 'v2-status__pile v2-status__count', this.t(`全桌 ${dice.dice} 颗骰子`, `${dice.dice} dice`))] : []),
          ...(items && ruled.way === -1 && !undealt ? [make('span', 'v2-status__pile', this.t('出牌顺序反转', 'reversed'))] : []),
          ...(items && ruled.urges ? [make('span', 'v2-status__pile', this.t(`受罚多点开 ${ruled.urges} 条`, `urgent +${ruled.urges}`))] : []),
          ...(quick ? [make('span', 'v2-status__quick', this.t('只剩 AI，快进中', 'Only AI left: fast forward'))] : []),
        );
        this.status.replaceChildren(row);
        document.documentElement.style.setProperty('--v2-status-end', `${this.status.offsetLeft + this.status.offsetWidth}px`);
        this.statusSize = { w: this.status.offsetLeft + this.status.offsetWidth, h: this.status.offsetTop + this.status.offsetHeight + 6 };
      } else this.statusSize = { w: 0, h: 0 };
    }

    // whose moment it is, who is looked at, or everyone while it is asked for
    const turn = !live ? null : dice ? dice.turn : state.phase === 'playing' ? state.turnSeat : state.phase === 'choose_target' ? state.chooserSeat : state.phase === 'phone_check' ? state.punishedSeat : null;
    const marked = this.pointing ? (this.picker?.current?.k ?? null) : null;
    const looked = this.hovered ?? (this.clock - this.turnedAt < 2.5 ? (this.picker?.inView() ?? null) : null);
    // (somebody else's time is only spoken of when there is little of it; an AI player has none)
    const rest = live && state.deadlineMs > 0 ? Math.ceil((state.deadlineMs - Date.now() - (this.player?.offsetMs ?? 0)) / 1000) : 99;
    // (cards: the last play of the round stays over whoever made it until the next one, or until it is called; lit while it is the
    // player's to answer. Seen once all of it lies on the table)
    const playing = live && !dice && !undealt && (state.phase === 'playing' || state.phase.startsWith('item_'));
    const last = playing && state.lastPlay && this.shown?.round === state.round ? state.lastPlay : null;
    const answer = playing && last !== null && last.seat !== this.mySeat && state.phase === 'playing' && state.turnSeat === this.mySeat && !state.items?.stamped;
    this.seatsInOrder().forEach((seat, k) => {
      const mine = k === 0;
      const off = seat !== undefined && !seat.bot && !mine && this.absent.has(seat.seat) && seat.alive;
      const theirs = turn !== null && this.at(turn) === k;
      // (the whole plate only when it is asked for: Tab or the button, the pointer on somebody, the view just turned to them, whom the
      // player chooses; and whoever is offline. In the dice game also whose turn it is)
      const up = live && seat !== undefined && state.phase !== 'ended' && (this.all || off || (!mine && (marked !== null ? marked === k : (dice !== null && theirs) || looked === k)));
      const hand = table?.fans[k].cards.length ?? 0;
      let facts: PersonFacts | null = null;
      if (up && seat) {
        const out = dice ? dice.gone[seat.seat] : this.gone[seat.seat];
        facts = {
          name: mine ? this.t('你', 'You') : this.nameOf(seat.seat),
          cards: dice ? null : this.lang === 'zh' ? ['手牌 ', hand, ' 张'] : ['', hand, ' in hand'],
          unread: dice ? null : (this.unread[seat.seat] ?? APPS.length),
          cans: dice ? (dice.cans[seat.seat] ?? 0) : null,
          items: items ? (items.counts[seat.seat] ?? 0) : null,
          off: off ? this.t('掉线', 'offline') : '',
          left: dice && !mine && !seat.bot && !off && theirs && rest <= 15 ? Math.max(0, rest) : null,
          out: out ? this.t('留下加班', 'staying') : this.away(k) ? this.t('在洗手间', 'in the restroom') : '',
        };
      }
      plates.show(k, facts, marked === k);
      // the two marks over a head, cards only: the last play (how many, how many are left), and whose turn it is
      const there = live && !dice && !mine && seat !== undefined && state.phase !== 'ended';
      plates.mark(k, {
        play:
          there && last !== null && this.at(last.seat) === k && !table!.playing(k)
            ? { played: this.lang === 'zh' ? ['出 ', last.count, ''] : ['', last.count, ' played'], left: this.lang === 'zh' ? ['剩 ', hand, ''] : ['', hand, ' left'], lit: answer }
            : null,
        turn: there && !undealt && theirs ? { left: !seat.bot && !off && rest <= 15 ? Math.max(0, rest) : null } : null,
      });
    });
    if (this.clock - this.cornerAt > 0.25) {
      // (the page's own buttons, top right)
      this.cornerAt = this.clock;
      const box = document.querySelector('.v2-corner__row')?.getBoundingClientRect();
      this.corner = box ? { w: window.innerWidth - box.left, h: box.bottom + 6 } : { w: 0, h: 0 };
      if (box) document.documentElement.style.setProperty('--v2-corner', `${Math.ceil(this.corner.w)}px`);
      // (on a low screen the talk bar lies along the whole upper edge)
      const bar = this.low ? document.querySelector('.v2-talk__panel')?.getBoundingClientRect() : undefined;
      this.bar = bar ? bar.bottom + 2 : 0;
    }
    plates.update(this.bar ? { w: window.innerWidth, h: this.bar } : this.statusSize, this.corner, this.lookBefore !== null || (this.near !== null && !this.all));
  }

  /** For checks: where an app's tile on the player's phone is on the screen (CSS pixels). */
  appOnScreen(app: WorkAppId): { x: number; y: number } | null {
    const screen = this.screens[0];
    if (!screen) return null;
    const point = screen.pointOf(app).project(this.stage.camera);
    const box = this.stage.renderer.domElement.getBoundingClientRect();
    return { x: Math.round(box.left + (point.x * 0.5 + 0.5) * box.width), y: Math.round(box.top + (-point.y * 0.5 + 0.5) * box.height) };
  }

  /** For checks: what is at the table and how long a frame takes. */
  probe(): Record<string, unknown> {
    const { table } = this;
    return {
      cast: this.tableCast,
      worn: this.table?.characters.map((character) => character.wornOutfit?.id ?? null) ?? [],
      live: this.live,
      /** the wall clock (seconds since 23:52) and the line under the breath on now */
      wall: Math.round(this.stage.clock * 10) / 10,
      mutter: this.muttering ? { k: this.muttering.k, text: this.muttering.text, think: this.muttering.think } : null,
      think: this.thinking.current,
      frames: this.frames,
      frameMs: Math.round(this.frameMs * 100) / 100,
      acts: { ...this.acts },
      phone: { choosing: this.choosing, sent: this.appSent?.app ?? null, views: this.screens.map((screen) => screen.kind), up: table ? table.performers.map((performer) => performer.holdingPhone) : [], glow: Math.round(this.glow.intensity * 1000) / 1000, fov: Math.round(this.stage.camera.fov * 10) / 10 },
      said: this.said?.text ?? null,
      note: this.note.hidden ? '' : this.noteText.textContent,
      help: this.help.said,
      at: this.clock,
      plates: this.plates?.read() ?? [],
      marks: this.plates?.marks() ?? [],
      status: this.status.hidden ? '' : this.status.innerText.replace(/\s+/g, ' '),
      time: this.note.hidden || this.noteTime.hidden ? '' : this.noteTime.textContent,
      pointing: this.pointing ? (this.picker?.current?.k ?? 0) : null,
      items: this.state?.items ? { mine: [...this.items], usable: this.items.filter((item) => (item === 'tissue' ? this.breaking : this.usable(item))), arm: this.arm, dropping: this.dropping, breaking: this.breaking, onBreak: this.player?.items?.onBreak ?? false, away: [0, 1, 2, 3].map((k) => this.away(k)), used: this.state.items.used[this.mySeat] ?? null, prompts: (this.tableState().prompts ?? []).filter((prompt) => prompt.state !== 'dim').map((prompt) => prompt.id) } : null,
      dice: this.dice ? { ready: this.dice.ready, prompts: this.dice.prompts().filter((prompt) => prompt.state !== 'dim').map((prompt) => prompt.id), mine: table?.diceSets[0].values ?? [], bid: this.state?.currentBid ?? null, cup: table?.performers[0].holdingCup ?? false } : null,
      checked: this.state?.seats.find((seat) => seat.seat === this.mySeat)?.checkedApps ?? [],
      endShown: stageNews.get().ended,
      lastAct: this.lastAct,
      acting: table ? table.performers.map((performer) => performer.acting) : [],
      thinking: { ...this.thinking.count },
      stuck: { doing: this.stuck.doing(), ...this.stuck.count },
      /** the player's own loss: how dark the picture is (1 as ever), and the notice on the phone of a player who is out */
      exposure: Math.round(this.stage.renderer.toneMappingExposure * 1000) / 1000,
      notice: this.notice?.up ?? false,
      out: this.outStage(),
      speed: this.speedNow,
      /** a small act, or a gesture of the hands (a drink, a play): anything that moves more than the eyes */
      moving: table ? table.performers.map((performer) => performer.acting || performer.busy) : [],
      hands: table?.fans.map((fan) => fan.cards.map((card) => String(card.userData.face))) ?? [],
      holding: table?.performers.map((performer) => performer.holdingCards) ?? [],
      played: table?.played.length ?? 0,
      faceUp: table?.played.filter((card) => card.userData.face !== 'hidden').map((card) => String(card.userData.face)) ?? [],
      picks: this.picks.length,
      picked: this.picks.map((card) => String(card.userData.face)),
      /** the flat hand: switched on, shown, as the pile of backs; and whether the hand at the table is drawn */
      flat: { on: this.flatOn, shown: this.flat?.el.hidden === false, down: this.flat?.el.hasAttribute('data-down') === true, table: table?.fans[0].group.visible ?? null },
      can: this.tableState().can,
      phase: this.state?.phase,
      round: this.state?.round,
      target: this.state?.targetCard.toLowerCase(),
      punished: this.state?.punishedSeat === null || !this.state ? -1 : this.at(this.state.punishedSeat ?? 0),
      alive: this.seatsInOrder().map((seat) => seat?.alive === true),
      events: this.events.length,
      turn: this.state ? this.at(this.state.turnSeat) : -1,
    };
  }

  /** For checks: who sits at a seat of the table. */
  nameAt(k: number): string {
    return seatName(this.seatsInOrder()[k], this.lang);
  }

  /** For checks: where a person's face is on the screen (CSS pixels), by their seat at the table. */
  faceOnScreen(k: number): { x: number; y: number } | null {
    const eyes = this.table?.eyesAt[k];
    if (!eyes) return null;
    const box = this.stage.renderer.domElement.getBoundingClientRect();
    const point = eyes.clone().project(this.stage.camera);
    return { x: box.left + (point.x * 0.5 + 0.5) * box.width, y: box.top + (-point.y * 0.5 + 0.5) * box.height };
  }

  /**
   * For checks: where on the screen the things are that the interface must leave free. The others' faces from the eyes to
   * the chin, the cards on the table and in the hands, the cups, the middle of the bid's plate.
   */
  spots(): { what: string; x: number; y: number }[] {
    const { table } = this;
    if (!table) return [];
    const { camera } = this.stage;
    const box = this.stage.renderer.domElement.getBoundingClientRect();
    const list: { what: string; x: number; y: number }[] = [];
    const add = (what: string, point: THREE.Vector3): void => {
      const at = point.clone().project(camera);
      const x = box.left + (at.x * 0.5 + 0.5) * box.width;
      const y = box.top + (-at.y * 0.5 + 0.5) * box.height;
      if (at.z < 1 && x > 0 && x < box.width && y > 0 && y < box.height) list.push({ what, x: Math.round(x), y: Math.round(y) });
    };
    const at = new THREE.Vector3();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const clock = this.stage.scene.getObjectByName('clock');
    if (clock) for (const side of [-0.3, 0, 0.3]) add('wall clock', at.copy(right).multiplyScalar(side).add(clock.getWorldPosition(new THREE.Vector3())));
    for (const k of [1, 2, 3]) {
      if (!table.characters[k].root.visible) continue;
      add(`eyes ${k}`, table.eyesAt[k]);
      add(`mouth ${k}`, at.copy(table.eyesAt[k]).setY(table.eyesAt[k].y - 0.07));
      add(`chin ${k}`, at.copy(table.eyesAt[k]).setY(table.eyesAt[k].y - 0.105));
      // (and its two sides, at the temples and at the jaw)
      for (const side of [-1, 1]) {
        add(`face ${k}`, at.copy(right).multiplyScalar(side * 0.07).add(table.eyesAt[k]));
        add(`face ${k}`, at.copy(right).multiplyScalar(side * 0.055).add(table.eyesAt[k]).setY(table.eyesAt[k].y - 0.075));
      }
    }
    table.played.forEach((card) => add('card on the table', card.getWorldPosition(at)));
    // (the player's own come up from behind the action bar; only while they choose among them the bar has to be clear of them)
    table.fans.forEach((fan, k) => fan.group.visible && (k !== 0 || !table.performers[0].holdingCards || this.leaning !== this.rest) && fan.cards.forEach((card, i) => add(`${table.performers[k].holdingCards ? 'card in the hand' : 'cards laid down'} ${k}.${i}`, card.getWorldPosition(at))));
    // (the flat hand: its corners, where the names are, and its middle)
    (this.flat?.boxes() ?? []).forEach(({ left, top, width, height }, i) => {
      for (const [x, y] of [[0.22, 0.16], [0.5, 0.5]]) list.push({ what: `card in the hand 0.${i}`, x: Math.round(left + width * x), y: Math.round(top + height * y) });
    });
    if (this.dice) {
      table.diceSets.forEach((set, k) => add(`cup ${k}`, set.cup.getWorldPosition(at)));
      add('bid', at.set(0, table.feltTop + 0.03, 0));
    }
    // (the true card over the table, while it is up: its words and its middle)
    const held = this.trueCard.box(camera, box);
    if (held) {
      const x = Math.round((held.left + held.right) / 2);
      for (const y of [held.top + 6, (held.top + held.bottom) / 2 + 6]) if (x > 0 && x < box.width && y > 0 && y < box.height) list.push({ what: 'true card', x, y: Math.round(y) });
    }
    return list;
  }

  /** Faces and cards where they are on the screen now, as boxes (CSS pixels): what the help must leave free. */
  private taken(): Box[] {
    const { table } = this;
    if (!table) return [];
    const { camera } = this.stage;
    const screen = this.stage.renderer.domElement.getBoundingClientRect();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0);
    const point = new THREE.Vector3();
    const box = (corners: THREE.Vector3[]): Box | null => {
      let [left, top, r, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const corner of corners) {
        const at = point.copy(corner).project(camera);
        if (at.z >= 1) return null;
        const x = screen.left + (at.x * 0.5 + 0.5) * screen.width;
        const y = screen.top + (-at.y * 0.5 + 0.5) * screen.height;
        [left, top, r, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(r, x), Math.max(bottom, y)];
      }
      return { left, top, right: r, bottom };
    };
    const list: Box[] = [];
    for (const k of [1, 2, 3]) {
      if (!table.characters[k].root.visible) continue;
      const eyes = table.eyesAt[k];
      const face = box([-1, 1].flatMap((side) => [0.075, -0.13].map((height) => eyes.clone().addScaledVector(right, side * 0.085).addScaledVector(up, height))));
      if (face) list.push(face);
    }
    const w = CARD_WIDTH / 2;
    const h = CARD_HEIGHT / 2;
    const corners = [new THREE.Vector3(-w, -h, 0), new THREE.Vector3(w, -h, 0), new THREE.Vector3(-w, h, 0), new THREE.Vector3(w, h, 0)];
    for (const card of [...table.played, ...table.fans.flatMap((fan) => (fan.group.visible ? fan.cards : []))]) {
      const one = box(corners.map((corner) => corner.clone().applyMatrix4(card.matrixWorld)));
      if (one) list.push(one);
    }
    for (const { left, top, right, bottom } of this.flat?.boxes() ?? []) list.push({ left, top, right, bottom });
    const held = this.trueCard.box(camera, screen);
    if (held) list.push(held);
    return list;
  }

  /** For checks: choose cards of the player's hand by their place in it. */
  pick(indices: number[]): void {
    const fan = this.table?.fans[0];
    if (fan) this.choose(indices.map((index) => fan.cards[index]).filter(Boolean));
    this.tell();
  }

  /** For checks: where a card of the player's hand is on the screen (CSS pixels), to click it. */
  cardOnScreen(index: number): { x: number; y: number } | null {
    const card = this.table?.fans[0].cards[index];
    if (!card) return null;
    const box = this.stage.renderer.domElement.getBoundingClientRect();
    // (its top corner: the part of a card that stands clear of its neighbours)
    const point = new THREE.Vector3(-0.02, 0.034, 0).applyMatrix4(card.matrixWorld).project(this.stage.camera);
    return { x: box.left + (point.x * 0.5 + 0.5) * box.width, y: box.top + (-point.y * 0.5 + 0.5) * box.height };
  }
}
