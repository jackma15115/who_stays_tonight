import { mountActionBar, type ActionBar, type ActionPrompt } from './actionBar.ts';
import { mountDevPanel, type DevPanel } from './devPanel.ts';
import { useLayer, type InputMode } from './layer.ts';
import { mountLookHint, type LookHint } from './lookHint.ts';

/** What the player does at the table. */
export type PlayerAction = 'raise' | 'lower' | 'play' | 'slam' | 'phone';
/** What any seat can be made to do, for developers. */
export type SeatAction = PlayerAction | 'rest' | 'win' | 'lose';

/** The player's side of the table at one moment. */
export interface TableState {
  /** the cards are up in the hand (not lying on the table) */
  holdingCards: boolean;
  /** how many cards the player has left */
  cards: number;
  /** what can be started right now */
  can: Record<PlayerAction, boolean>;
  /** what playing cards is called at this moment, where it is more than that */
  play?: string;
  /** The bar's prompts for a moment that is not about the hand of cards (a person to choose, the dice), in place of those above. */
  prompts?: ActionPrompt[];
}

/**
 * What the interface needs from the table. It is the part of the stage demo's `StageControls` that is used here, so
 * the demo's `controls` (also at `window.__stage.controls`) can be handed over as it is.
 */
export interface StageTable {
  state(): TableState;
  /** Do it, from the player's seat. False (and nothing happens) when it cannot be done now. */
  perform(action: string): boolean;
  /** Hear every change of the state. Returns what takes the listener off again. */
  onChange(listener: (state: TableState) => void): () => void;
  /** The interface speaks English (else Chinese); asked each time something is written. */
  english?(): boolean;
  /** Where the view points (radians). Without it the look hint stays until dismissed. */
  look?(): { yaw: number; pitch: number };
  /** For developers: any seat, any action. Without it there is no developer panel. */
  readonly dev?: {
    readonly seats: number;
    seat(): number;
    select(seat: number): void;
    perform(seat: number, action: SeatAction): void;
    onSelect(listener: (seat: number) => void): () => void;
  };
}

export interface StageHudOptions {
  /** Key caps or touch tiles; 'auto' follows the device and the last input used. Default: `&touch` in the address forces touch, else 'auto'. */
  input?: InputMode | 'auto';
  /** Open the developer panel from the start. Default: `&dev` in the address. */
  dev?: boolean;
  /** Start with nothing drawn (keys still work), for clean pictures. Default: `&nohud` in the address. */
  hidden?: boolean;
  /** See ActionBarOptions.idleAfter. */
  idleAfter?: number;
  /** See LookHintOptions.remember. */
  remember?: string | null;
}

export interface StageHud {
  readonly bar: ActionBar;
  readonly hint: LookHint;
  /** Null when the table has no developer side. */
  readonly panel: DevPanel | null;
  /** Put the interface on the picture, or (false) take it off. */
  show(on?: boolean): void;
  hide(): void;
  setInput(mode: InputMode | 'auto'): void;
  dispose(): void;
}

const digit = (n: number) => ({ code: `Digit${n}`, cap: String(n) });

/** The seats as the player sees them, by how many sit at the table. */
const SEATS = [
  { label: '我', key: { code: 'KeyA', cap: 'A' } },
  { label: '左', key: { code: 'KeyQ', cap: 'Q' } },
  { label: '对面', key: { code: 'KeyW', cap: 'W' } },
  { label: '右', key: { code: 'KeyE', cap: 'E' } },
];

const SEAT_ACTIONS: { id: SeatAction; label: string; key: { code: string; cap: string } }[] = [
  { id: 'play', label: '出牌', key: digit(1) },
  { id: 'slam', label: '质疑', key: digit(2) },
  { id: 'phone', label: '查手机', key: digit(3) },
  { id: 'rest', label: '复位', key: digit(0) },
  { id: 'raise', label: '举牌', key: digit(6) },
  { id: 'lower', label: '放牌', key: digit(7) },
  { id: 'win', label: '胜利', key: digit(4) },
  { id: 'lose', label: '失败', key: digit(5) },
];

/**
 * The player's prompts for a moment at the table. What cannot be done right now is dim; with no cards left the two
 * prompts about cards are gone. The accent is on the next thing to do: pick the cards up, or with them in the hand, play.
 * While the developer panel is open the digit keys are the panel's (`digitsTaken`): the prompts then show no digit and
 * answer to none, so nothing on the bar says a key does what it does not. They stay buttons.
 */
function promptsFor(state: TableState, digitsTaken: boolean, english = false): ActionPrompt[] {
  const t = (zh: string, en: string): string => (english ? en : zh);
  if (state.prompts) return digitsTaken ? state.prompts.map((prompt) => (prompt.key?.code.startsWith('Digit') ? { ...prompt, key: undefined } : prompt)) : state.prompts;
  const own = (n: number) => (digitsTaken ? undefined : digit(n));
  const none = state.cards <= 0;
  const holding = state.holdingCards;
  const when = (can: boolean, wanted = false): ActionPrompt['state'] => (!can ? 'dim' : wanted ? 'primary' : 'ready');
  return [
    {
      // (one chip for the cards: its label, and what it does, follow where the cards are)
      id: 'cards',
      label: holding ? t('放牌', 'Lay down') : t('举牌', 'Pick up'),
      key: { code: 'Space', cap: t('空格', 'Space') },
      icon: holding ? 'cardsDown' : 'cardsUp',
      state: none ? 'hidden' : when(holding ? state.can.lower : state.can.raise, !holding),
      thumb: 'left',
    },
    { id: 'play', label: state.play ?? t('出牌', 'Play'), key: own(1), icon: 'play', state: none ? 'hidden' : when(state.can.play, true) },
    { id: 'slam', label: t('质疑', 'Call it'), key: own(2), icon: 'challenge', state: when(state.can.slam) },
    { id: 'phone', label: t('查手机', 'Phone'), key: own(3), icon: 'phone', state: when(state.can.phone) },
  ];
}

/**
 * The stage demo's interface: the player's action bar and look hint, and the developer panel (closed until the
 * backquote key, or `&dev` in the address). Hand it the demo's `controls`; it listens for changes on its own.
 * Also reachable as `window.__hud`, for screenshots: `__hud.hide()` gives a clean picture.
 */
export function mountStageHud(container: HTMLElement, table: StageTable, options: StageHudOptions = {}): StageHud {
  const params = new URLSearchParams(location.search);
  const layer = useLayer(container);
  layer.setInput(options.input ?? (params.has('touch') ? 'touch' : 'auto'));
  layer.show(!(options.hidden ?? params.has('nohud')));

  let panelOpen = false;
  const bar = mountActionBar(container, {
    prompts: promptsFor(table.state(), panelOpen, table.english?.()),
    idleAfter: options.idleAfter,
    onAction: (id) => {
      table.perform(id === 'cards' ? (table.state().holdingCards ? 'lower' : 'raise') : id);
    },
  });
  const stopState = table.onChange((state) => bar.update(promptsFor(state, panelOpen, table.english?.())));

  const hint = mountLookHint(container, { remember: options.remember, label: table.english?.() ? 'Drag to look around' : undefined });
  let frame = 0;
  const watch = (): void => {
    if (hint.done || !table.look) return;
    const look = table.look();
    hint.report(look.yaw, look.pitch);
    frame = requestAnimationFrame(watch);
  };
  frame = requestAnimationFrame(watch);

  const dev = table.dev;
  const panel = dev
    ? mountDevPanel(container, {
        open: options.dev ?? params.has('dev'),
        onToggle: (open) => {
          panelOpen = open;
          bar.update(promptsFor(table.state(), panelOpen, table.english?.()));
        },
        seats: SEATS.slice(0, dev.seats),
        seat: dev.seat(),
        onSeat: (seat) => dev.select(seat),
        actions: SEAT_ACTIONS,
        onAction: (seat, id) => dev.perform(seat, id as SeatAction),
        note: '面板开着时，数字键和 A Q W E 归面板，作用于选中的座位。',
      })
    : null;
  const stopSeat = dev && panel ? dev.onSelect((seat) => (panel.seat = seat)) : null;
  if (panel?.isOpen) {
    panelOpen = true;
    bar.update(promptsFor(table.state(), panelOpen, table.english?.()));
  }

  const hud: StageHud = {
    bar,
    hint,
    panel,
    show: (on = true) => layer.show(on),
    hide: () => layer.show(false),
    setInput: (mode) => layer.setInput(mode),
    dispose() {
      cancelAnimationFrame(frame);
      stopState();
      stopSeat?.();
      bar.dispose();
      hint.dispose();
      panel?.dispose();
      layer.release();
    },
  };
  Object.assign(window, { __hud: hud });
  return hud;
}
