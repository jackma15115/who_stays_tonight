import type { CardType, PrivateItems, PublicGameState, RoomClientMsg, SeatActFrame, SeatPoseFrame } from '../../../../shared/protocol.ts';
import type { Vector3 } from 'three';
import type { Stage } from '../Stage.ts';
import type { Table } from '../Table.ts';
import type { Match } from './match.ts';
import { fontReady } from '../font.ts';

/**
 * The one switch between the two looks: the game plays on the new stage, and `?old` in the address brings the old look back
 * (client/src/old). `?v2`, which used to ask for the new one, is still allowed and means nothing.
 */
export const V2 = !new URLSearchParams(location.search).has('old');

/** The player's side of a match, which the old scene never needed: the cards in hand and the way to act. */
export interface PlayerSide {
  /** in a match (not the menus behind which the table is only a backdrop) */
  inGame: boolean;
  hand: CardType[];
  /** the dice under the player's own cup (dice mode) */
  dice?: number[];
  /** what only the player knows of the items (item mode) */
  items?: PrivateItems | null;
  /** Send one of the player's moves the way the interface sends them. */
  send(msg: RoomClientMsg): void;
  /** Send where the player looks: no move, so nothing waits for it. */
  look?(msg: RoomClientMsg): void;
  /** the server's clock minus this machine's (milliseconds), for the rule's timers */
  offsetMs?: number;
  /** Leave the table, as the menu's way out does (out of the match: the pay comes when it is settled). */
  leave?(): void;
}

/** One line or reaction, as the page keeps it for as long as it is up. */
export interface TableTalk {
  id: string;
  seatIndex: number;
  text: string;
  isEmoji: boolean;
}

export interface SeatScreenPosition {
  seatIndex: number;
  x: number;
  y: number;
  visible: boolean;
}

/** What the menus get of the running stage while no match is on: the way in for them, instead of the match's own fields. */
export interface MenuStage {
  /** `stage.tableSet` is everyone at the table and all that lies on it: `visible = false` leaves the room alone. */
  readonly stage: Stage;
  /** the table as it is set now; null until the first one is there, another one after a change of people */
  readonly table: Table | null;
  /** everyone who is wanted at the table is there */
  readonly settled: boolean;
  /**
   * The menus' own frame: called once for every picture, after the people have moved and just before it is drawn. It may
   * set the camera, the light and `stage.look`/`lookGoal`, and returns where the picture is seen from. Set to null, the
   * view is the player's own again: the look straight ahead, the lens, and `tableSet` in sight.
   */
  frame: ((dt: number) => Vector3) | null;
}

let running: MenuStage | null = null;
const listeners = new Set<(menu: MenuStage | null) => void>();
const tellMenus = (menu: MenuStage | null): void => {
  running = menu;
  listeners.forEach((listener) => listener(menu));
};

/**
 * Be told of the running stage: at once if it is there, otherwise as soon as it is, and null when it goes. It loads after
 * the page, so whoever wants it has to wait for it. Returns the way to stop listening.
 */
export function onStage(listener: (menu: MenuStage | null) => void): () => void {
  listeners.add(listener);
  if (running) listener(running);
  return () => {
    listeners.delete(listener);
  };
}

let missing = false;
const absent = new Set<() => void>();

/** Be told when the page has to go on without a stage: this browser gives it no 3D, or the stage's files did not come. */
export function onNoStage(listener: () => void): () => void {
  absent.add(listener);
  if (missing) listener();
  return () => {
    absent.delete(listener);
  };
}

/**
 * What the game mounts as its picture. It answers the calls the old scene had (`syncState`, `getSeatScreenPositions`,
 * `triggerImpact`, `applySeatAct`, `dispose`) and one more, `setPlayer`. The stage itself is loaded on first use, beside
 * the page; calls made before it is there are kept and handed over.
 */
export class GameStage {
  private match: Match | null = null;
  private disposed = false;
  private state: { state: PublicGameState | null; mySeat: number } | null = null;
  private player: PlayerSide | null = null;
  private said: TableTalk[] = [];
  private lang: 'zh' | 'en' | null = null;
  private cardLanguage: ((lang: 'zh' | 'en') => void) | null = null;

  constructor(container: HTMLElement) {
    missing = false;
    // (what is written in the room and on the cards is drawn once, so it waits for the letters)
    Promise.all([import('./match.ts'), import('../props/tableProps.ts'), fontReady()])
      .then(([{ Match: Loaded }, { setCardLanguage }]) => {
        if (this.disposed) return;
        this.cardLanguage = setCardLanguage;
        if (this.lang) setCardLanguage(this.lang);
        this.match = new Loaded(container);
        if (this.player) this.match.setPlayer(this.player);
        if (this.state) this.match.syncState(this.state.state, this.state.mySeat);
        this.match.talk(this.said);
        tellMenus(this.match.menu);
      })
      .catch((error: unknown) => {
        if (this.disposed) return;
        console.error('[stage] could not start', error);
        missing = true;
        absent.forEach((listener) => listener());
      });
  }

  /** The player's language: the card faces are printed in it, and change at once when it changes (the rest reads it as it goes). */
  setLang(lang: 'zh' | 'en'): void {
    this.lang = lang;
    this.cardLanguage?.(lang);
  }

  /** The menus' way in; null while the stage is still loading. `onStage` tells when it is there. */
  menu(): MenuStage | null {
    return this.match?.menu ?? null;
  }

  syncState(state: PublicGameState | null, mySeat: number): void {
    this.state = { state, mySeat };
    this.match?.syncState(state, mySeat);
  }

  setPlayer(player: PlayerSide): void {
    this.player = player;
    this.match?.setPlayer(player);
  }

  getSeatScreenPositions(): SeatScreenPosition[] {
    return this.match?.seatScreenPositions() ?? [];
  }

  /** What is being said and shown at the table now: over the heads of those who say it. */
  setTalk(list: TableTalk[]): void {
    this.said = list;
    this.match?.talk(list);
  }

  /** Everyone's plate over their heads, for as long as it is asked for. */
  showPlates(on: boolean): void {
    this.match?.showAll(on);
  }

  triggerImpact(type: string): void {
    this.match?.impact(type);
  }

  /** Another player's gesture (a person's: AI seats send acts). */
  applyRemotePose(frame: SeatPoseFrame): void {
    this.match?.pose(frame);
  }

  applySeatAct(frame: SeatActFrame): void {
    this.match?.seatAct(frame);
  }

  /** The server's moment for a line under the breath by an AI seat (its think goes on for at least 1.5 s more). */
  applyMutter(seat: number): void {
    this.match?.mutterCue(seat);
  }

  dispose(): void {
    this.disposed = true;
    if (this.match && running === this.match.menu) tellMenus(null);
    this.match?.dispose();
    this.match = null;
  }
}
