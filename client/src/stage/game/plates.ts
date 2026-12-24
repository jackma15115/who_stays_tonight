import * as THREE from 'three';
import { iconSvg, type IconName } from '../hud/icons.ts';
import { make } from '../hud/layer.ts';

/** What the scene has shown of a person so far. A null is not part of the mode that is played. */
export interface PersonFacts {
  name: string;
  /** what is in the hand, in the words of the interface: before the number, the number, after it */
  cards: Counted | null;
  unread: number | null;
  cans: number | null;
  items: number | null;
  /** staying tonight, or out of this round, in the words of the interface, or empty */
  out: string;
  /** (a person) their page is not there, in the words of the interface, or empty */
  off: string;
  /** (a person, near the end of their time) the seconds they have left */
  left: number | null;
}

/** A number with what it counts, as the interface says it: the words before it, the number, the words after it. */
export type Counted = readonly [string, number, string];

/**
 * The two small marks right over a head (ui-principles.md): no name, no card, the place says whose they are. Up within
 * `IN_MS`, gone over `OUT_MS`.
 */
export interface Marks {
  /** they made the last play of the round: how many cards, and how many are left in the hand; `lit` while it is the player's to answer */
  play: { played: Counted; left: Counted; lit: boolean } | null;
  /** it is theirs to act; with the seconds a person (never an AI) has left near the end of their time */
  turn: { left: number | null } | null;
}

/** a mark comes up this fast, and goes this slowly (milliseconds; the same as in game.css) */
const OUT_MS = 500;

/** One of the marks over a head, and when it is gone if it is going (0: it stays). */
interface Mark {
  el: HTMLElement;
  key: string;
  gone: number;
}

/** Something said or shown by a person: a line, or one of the reactions. */
export interface Talk {
  id: string;
  text: string;
  icon: IconName | null;
}

interface Person {
  el: HTMLElement;
  plate: HTMLElement;
  said: HTMLElement;
  /** the row of marks right over the head, under the plate, and the two of them */
  tags: HTMLElement;
  play: Mark | null;
  turn: Mark | null;
  key: string;
  shown: boolean;
  x: number;
  y: number;
  /** it is beside the head just now, not over it */
  aside: boolean;
  /** (a neighbour, beside their head) it is up over the one across, where there is room for a wide line */
  above: boolean;
  /** how wide a line beside the head may be before it comes to the next face (0: as wide as any) */
  room: number;
  /** size of what is drawn, read when it changes */
  size: { w: number; h: number };
  /** the same as it would be over the head, with room on both sides: that decides whether it can go back there */
  open: { w: number; h: number };
  /** (the one across, on a low screen) how their words are fitted in (`none`: no place is free just now), and how high all of them and a single row are */
  tight: '' | 'row' | 'chin' | 'none';
  high: { all: number; row: number };
  /** out of sight just now: there was no place off their own cards in the hand */
  offCards: boolean;
  /** where it went to keep off those cards, the last time it had to: so that it stays there while that holds */
  spot: '' | 'up' | 'other' | 'beside' | 'over';
  /** (a plate or marks alone) where they are on the person: over the hair, beside the head towards the middle or the other way, under the chin */
  perched: '' | 'top' | 'side' | 'far' | 'chin';
}

/** where a head is on the screen (pixels), pixels for a metre there, and half the head with its hair (pixels) */
type Head = { x: number; y: number; scale: number; side: number };

/** from the eyes up to the crown, and down to under the chin (metres) */
const CROWN = 0.16;
/** from the eyes up to the top of most hair (metres): a plate or a mark alone sits this close */
const HAIR = 0.14;
const CHIN = 0.17;
/** half a head with its hair (metres) */
const HEAD = 0.13;
/** from the eyes up to over the brows, and down to just under the chin (metres): words may come as near as this */
const BROW = 0.035;
const JAW = 0.13;
/** a line beside a head is never narrower than this (pixels) */
const LEAST = 92;
/** half a card in the hand, and a little (metres): words keep this far from the middle of each */
const CARD = 0.05;

/** The small plates over the heads (and over the action bar for the player), with what people say above them. */
export class Plates {
  private readonly people: Person[];
  private readonly point = new THREE.Vector3();

  constructor(
    root: HTMLElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly element: HTMLElement,
    /** the eyes of a seat of the table (world) */
    private readonly eyes: (k: number) => THREE.Vector3 | undefined,
    /** the middle of each card a seat holds up in the hand just now (world); none when they lie on the table */
    private readonly held: (k: number) => THREE.Vector3[] = () => [],
  ) {
    this.people = [0, 1, 2, 3].map((k) => {
      const el = make('div', k === 0 ? 'v2-who v2-who--me' : k === 2 ? 'v2-who v2-who--across' : 'v2-who');
      el.hidden = true;
      const said = make('div', 'v2-who__said');
      const plate = make('div', 'v2-who__plate xb-glass');
      plate.hidden = true;
      const tags = make('div', 'v2-who__tags');
      el.append(said, plate, tags);
      root.appendChild(el);
      return { el, plate, said, tags, play: null, turn: null, aside: false, above: false, room: 0, key: '', shown: false, x: -1, y: -1, size: { w: 0, h: 0 }, open: { w: 0, h: 0 }, tight: '', high: { all: 0, row: 0 }, offCards: false, spot: '', perched: '' };
    });
  }

  dispose(): void {
    this.people.forEach(({ el }) => el.remove());
  }

  /** For checks: what stands over each head now (the plate and what is said; the marks are in `marks`). */
  read(): string[] {
    return this.people.map(({ el, plate, said }) => (el.hidden ? '' : [plate.hidden ? '' : plate.innerText, said.innerText].join(' ').replace(/\s+/g, ' ').trim()));
  }

  /** For checks: the marks over each head that are up and staying: the last play as it reads, lit or not, and whose turn it is. */
  marks(): { play: string; lit: boolean; turn: boolean }[] {
    return this.people.map(({ el, play, turn }) => {
      const on = (mark: Mark | null): mark is Mark => !el.hidden && mark !== null && !mark.gone;
      return { play: on(play) ? play.el.innerText.replace(/\s+/g, ' ').trim() : '', lit: on(play) && play.el.hasAttribute('data-lit'), turn: on(turn) };
    });
  }

  /** Have the marks over a head as they are now: one that is no longer wanted fades away, one that is new comes up. */
  mark(k: number, marks: Marks): void {
    const person = this.people[k];
    const set = (slot: 'play' | 'turn', key: string, draw: ((el: HTMLElement) => void) | null, className: string): void => {
      let mark = person[slot];
      if (!draw) {
        if (mark && !mark.gone) {
          mark.gone = performance.now() + OUT_MS;
          mark.el.toggleAttribute('data-gone', true);
        }
        return;
      }
      if (!mark) {
        mark = { el: make('div', className), key: '', gone: 0 };
        person[slot] = mark;
        // (whose turn it is before the last play, when one person has both)
        if (slot === 'turn') person.tags.prepend(mark.el);
        else person.tags.append(mark.el);
        Object.assign(person, { size: { w: 0, h: 0 }, x: -1 });
      } else if (mark.gone) {
        // (wanted again while it was going: it stays)
        mark.gone = 0;
        mark.el.toggleAttribute('data-gone', false);
      }
      if (mark.key === key) return;
      mark.key = key;
      draw(mark.el);
      Object.assign(person, { size: { w: 0, h: 0 }, x: -1 });
    };
    const { play, turn } = marks;
    const counted = ([before, count, after]: Counted): HTMLElement => {
      const el = make('span', 'v2-last__count');
      el.append(before, make('b', '', String(count)), after);
      return el;
    };
    set(
      'play',
      play ? JSON.stringify(play) : '',
      play
        ? (el) => {
            el.toggleAttribute('data-lit', play.lit);
            el.replaceChildren(counted(play.played), make('i', 'v2-last__dot'), counted(play.left));
          }
        : null,
      'v2-last xb-glass',
    );
    set(
      'turn',
      turn ? String(turn.left) : '',
      turn
        ? (el) => {
            el.replaceChildren(...(turn.left !== null ? [make('b', 'v2-turn__left', String(turn.left))] : []), make('i', 'v2-turn__point'));
          }
        : null,
      'v2-turn',
    );
  }

  /** Marks that have faded are taken away. */
  private faded(person: Person): void {
    const now = performance.now();
    for (const slot of ['play', 'turn'] as const) {
      const mark = person[slot];
      if (!mark?.gone || now < mark.gone) continue;
      mark.el.remove();
      person[slot] = null;
      Object.assign(person, { size: { w: 0, h: 0 }, x: -1 });
    }
  }

  /** Have a person's plate up, or down (null). `mark`: they are the one the player is about to choose. */
  show(k: number, facts: PersonFacts | null, mark = false): void {
    const person = this.people[k];
    if (person.shown !== (facts !== null)) Object.assign(person, { size: { w: 0, h: 0 }, x: -1 });
    person.shown = facts !== null;
    person.plate.hidden = facts === null;
    if (!facts) return;
    const key = JSON.stringify(facts);
    person.plate.toggleAttribute('data-mark', mark);
    if (key === person.key) return;
    person.key = key;
    const number = (icon: IconName, count: number): HTMLElement => {
      const el = make('span', 'v2-who__fact');
      el.innerHTML = iconSvg(icon);
      el.append(make('b', '', String(count)));
      return el;
    };
    // (counted in words: the number stands out of them)
    const counted = ([before, count, after]: Counted): HTMLElement => {
      const el = make('span', 'v2-who__fact v2-who__fact--words');
      el.append(before, make('b', '', String(count)), after);
      return el;
    };
    person.plate.replaceChildren(make('span', 'v2-who__name', facts.name));
    if (facts.off) person.plate.append(make('span', 'v2-who__out', facts.off));
    if (facts.out) person.plate.append(make('span', 'v2-who__out', facts.out));
    else {
      if (facts.cards) person.plate.append(counted(facts.cards));
      if (facts.unread !== null) person.plate.append(number('phone', facts.unread));
      if (facts.cans !== null) person.plate.append(number('can', facts.cans));
      if (facts.items !== null) person.plate.append(number('item', facts.items));
      if (facts.left !== null) person.plate.append(make('span', 'v2-who__left', String(facts.left)));
    }
    Object.assign(person, { size: { w: 0, h: 0 }, x: -1 });
  }

  /** How big somebody's plate and words are now. */
  private measured(person: Person): Person['size'] {
    if (person.room && !person.tight) {
      person.said.style.removeProperty('--v2-room');
      person.open = this.laid(person);
      person.said.style.setProperty('--v2-room', `${person.room}px`);
    }
    return this.laid(person);
  }

  /** The rows of what somebody says, each line of two rows no wider than its longer row, and how big it all is. */
  private laid(person: Person): Person['size'] {
    for (const line of person.said.children) {
      if (!(line instanceof HTMLElement) || line.classList.contains('v2-who__line--icon')) continue;
      line.style.width = '';
      const text = document.createRange();
      text.selectNodeContents(line);
      const rows = [...text.getClientRects()].map((row) => row.width);
      if (rows.length < 2) continue;
      const { paddingLeft, paddingRight } = getComputedStyle(line);
      line.style.width = `${Math.ceil(Math.max(...rows)) + 1 + parseFloat(paddingLeft) + parseFloat(paddingRight) + line.offsetWidth - line.clientWidth}px`;
    }
    return { w: person.el.offsetWidth, h: person.el.offsetHeight };
  }

  /** Have the words of the one across fitted in another way, `room` pixels wide at most (0: as they are). */
  private fit(person: Person, tight: Person['tight'], room = 0): void {
    // (what is hidden has no size)
    person.el.hidden = false;
    person.tight = tight;
    person.room = room;
    if (tight) person.el.dataset.tight = tight;
    else delete person.el.dataset.tight;
    if (room) person.said.style.setProperty('--v2-room', `${room}px`);
    else person.said.style.removeProperty('--v2-room');
    person.size = this.measured(person);
    person.x = -1;
  }

  /** What a person is saying now, all of it (it is taken off by leaving it out). */
  say(k: number, talk: Talk[]): void {
    const { said } = this.people[k];
    // (the last two: more would grow over the picture)
    const now = talk.slice(-2);
    const ids = now.map(({ id }) => id);
    [...said.children].forEach((child) => !ids.includes((child as HTMLElement).dataset.id ?? '') && child.remove());
    for (const { id, text, icon } of now) {
      if ([...said.children].some((child) => (child as HTMLElement).dataset.id === id)) continue;
      const line = make('div', icon ? 'v2-who__line v2-who__line--icon xb-glass' : 'v2-who__line xb-glass');
      line.dataset.id = id;
      if (icon) {
        line.innerHTML = iconSvg(icon);
        line.setAttribute('aria-label', text);
      } else line.textContent = text;
      said.append(line);
    }
    Object.assign(this.people[k], { size: { w: 0, h: 0 }, x: -1 });
  }

  /**
   * Where a plate or the marks alone go on a person (the middle of the lower edge): right over the hair; with no room there beside
   * the head, on the side towards the middle, at the temples, then on the other side; else under the chin. The place they have is
   * kept with a little room more, so that a breathing head does not send them to and fro.
   */
  private perch(person: Person, k: number, heads: (Head | null)[], size: { w: number; h: number }, at: { x: number; y: number }, down: (up: number) => number, clear: { w: number; h: number }, corner: { w: number; h: number }): [number, number] {
    const { clientWidth: w, clientHeight: h } = this.element;
    const head = heads[k]!;
    // (how far from the top of the picture it may begin there: under the status line on the left, under the buttons on the right,
    // and not right beside them either: there it would read as one of them)
    const band = (cx: number): number => (cx - size.w / 2 < clear.w + 24 ? clear.h : cx + size.w / 2 > w - corner.w - 24 ? corner.h : 8);
    // (the top of most hair: higher hair takes it a little, which is still on the head)
    const hair = down(HAIR) - 4;
    const middle = Math.min(w - size.w / 2 - 6, Math.max(size.w / 2 + 6, at.x));
    const towards = at.x < w / 2 ? 1 : -1;
    const beside = (side: number): number => at.x + side * (head.side * 0.7 + 6 + size.w / 2);
    // (its middle at the temples, a little under the eyes)
    const temples = at.y + 0.015 * head.scale + size.h / 2;
    const ways: [Person['perched'], number, number][] = [
      ['top', middle, Math.max(hair, band(middle) + size.h)],
      ['side', beside(towards), temples],
      ['far', beside(-towards), temples],
      ['chin', middle, down(-CHIN) + size.h],
    ];
    const holds = ([way, cx, bottom]: [Person['perched'], number, number]): boolean => {
      const more = person.perched === way ? 4 : 0;
      const [left, right, top] = [cx - size.w / 2, cx + size.w / 2, bottom - size.h];
      if (left < 4 - more || right > w - 4 + more || top < band(cx) - more || bottom > h - 4 + more) return false;
      // (over the hair: over the middle of the head, and pushed down by the top of the picture only a little)
      if (way === 'top' && (Math.abs(cx - at.x) > head.side * 0.5 + more || bottom - hair > 0.025 * head.scale + more)) return false;
      // (off everybody else's face and words)
      const faces = heads.every((other, i) => !other || i === k || right < other.x - other.side * 0.7 || left > other.x + other.side * 0.7 || bottom < other.y - BROW * other.scale || top > other.y + JAW * other.scale);
      const words = this.people.every((other, i) => i === k || other.el.hidden || other.x < 0 || right < other.x - other.size.w / 2 || left > other.x + other.size.w / 2 || bottom < other.y - other.size.h || top > other.y);
      return faces && words;
    };
    const way = ways.slice(0, 3).find(holds) ?? ways[3];
    person.perched = way[0];
    return [way[1], way[2]];
  }

  /** Every frame: each over its head, inside the picture. `clear` and `corner`: how much of the top left and the top right is taken; `away` hides all of them. */
  update(clear: { w: number; h: number }, corner: { w: number; h: number }, away: boolean): void {
    const { clientWidth: w, clientHeight: h } = this.element;
    // (where everybody's head is: what one of them says must not lie over another's face)
    const heads = this.people.map((_, k) => {
      const eyes = k === 0 || away ? undefined : this.eyes(k);
      if (!eyes) return null;
      const face = this.point.copy(eyes).project(this.camera);
      if (face.z >= 1) return null;
      const at = { x: (face.x * 0.5 + 0.5) * w, y: (-face.y * 0.5 + 0.5) * h };
      // (pixels for a metre at that head)
      const scale = (at.y - (-this.point.copy(eyes).setY(eyes.y + 0.1).project(this.camera).y * 0.5 + 0.5) * h) / 0.1;
      return { ...at, scale, side: HEAD * scale } as Head;
    });
    for (let k = 0; k < this.people.length; k += 1) {
      const person = this.people[k];
      if (k === 0) {
        person.el.hidden = away || !person.shown;
        continue;
      }
      const eyes = this.eyes(k);
      this.faded(person);
      const used = person.shown || person.said.children.length > 0 || person.tags.childElementCount > 0;
      let seen = !away && used && eyes !== undefined;
      if (seen && eyes) {
        const face = this.point.copy(eyes).project(this.camera);
        const at = { x: (face.x * 0.5 + 0.5) * w, y: (-face.y * 0.5 + 0.5) * h };
        // (behind the eye, or with the face out of the picture, there is nobody to put it over)
        seen = face.z < 1 && at.x > -w * 0.06 && at.x < w * 1.06 && at.y > h * 0.02 && at.y < h;
        if (seen) {
          if (!person.size.w) {
            // (what is hidden has no size)
            person.el.hidden = false;
            if (k === 2) {
              this.fit(person, 'row');
              const row = person.size.h;
              this.fit(person, '');
              person.high = { all: person.size.h, row };
            } else person.size = this.measured(person);
          }
          let size = person.room && !person.tight ? person.open : person.size;
          const low = h <= 480;
          let x = Math.min(w - size.w / 2 - 10, Math.max(size.w / 2 + 10, at.x));
          // (on a phone a wide line of the one on the right moves off the menu button, towards the middle, rather than down over the face)
          const free = w - corner.w - 9 - size.w / 2;
          if (low && k === 3 && x > free && at.x < free + size.w * 0.4) x = free;
          const down = (up: number): number => (-this.point.copy(eyes).setY(eyes.y + up).project(this.camera).y * 0.5 + 0.5) * h;
          const least = x - size.w / 2 < clear.w + 8 ? clear.h : x + size.w / 2 > w - corner.w - 8 ? corner.h : 8;
          const over = down(CROWN) - 6;
          // a plate or the marks alone are on the person (ui-principles.md): right over the hair; with no room there (out of the
          // picture, or the corner's buttons) beside the head on the side towards the middle, at the temples; else under the chin.
          // Never held at an edge of the picture away from them
          const quiet = person.said.children.length === 0;
          let place = 0;
          if (quiet) {
            if (person.tight || person.room) this.fit(person, '');
            size = person.size;
            [x, place] = this.perch(person, k, heads, size, at, down, clear, corner);
            person.aside = person.above = false;
            person.el.toggleAttribute('data-aside', false);
          } else {
            // over the head, on the hair at most; with no room for that (the view is down, or the picture is low) under the
            // chin, never on the face
            const y = Math.max(over, least + size.h);
            // (on a phone held sideways the cards in their hand are right under the chin: there beside the head, towards the
            // middle, over nothing but the room)
            const fits = y - over <= (at.y - over) * (low ? 0.55 : 0.35);
            // (with words on both sides of the one across theirs stay in the middle: all of them on the hair, else one row there,
            // else under the chin, between the others'. Where their eyes are decides it, and whoever sits there may be tall. With no
            // room between the others either they wait out of sight: the talk panel has them, and they come when a place is free)
            const between = k === 2 && low && this.people[1].aside && this.people[3].aside;
            let chin = 0;
            if (between) {
              const { scale } = heads[2]!;
              // (a little more is allowed of the way it is, so that a breathing head does not change it)
              const clears = (tight: Person['tight'], high: number): boolean => least + high <= at.y - BROW * scale + (person.tight === tight ? 4 : 0);
              let tight: Person['tight'] = clears('', person.high.all) ? '' : clears('row', person.high.row) ? 'row' : 'chin';
              if (tight === 'chin') {
                const [left, right] = [this.people[1], this.people[3]];
                const from = left.x < 0 ? 0 : left.x + left.size.w / 2 + 6;
                const to = right.x < 0 ? w : right.x - right.size.w / 2 - 6;
                const room = Math.floor(to - from);
                if (room < LEAST) {
                  tight = 'none';
                  if (person.tight !== tight) this.fit(person, tight);
                  seen = false;
                } else {
                  if (person.tight !== tight || Math.abs(room - person.room) > 6) this.fit(person, tight, room);
                  x = (from + to) / 2;
                  chin = at.y + JAW * scale + person.size.h;
                }
              } else if (person.tight !== tight || person.room !== 0) this.fit(person, tight);
            } else if (person.tight) this.fit(person, '');
            person.aside = !fits && low && !between;
            person.el.toggleAttribute('data-aside', person.aside);
            if (!person.aside) person.above = false;
            const across = this.people[2];
            let top = 0;
            if (person.aside) {
              // (the one across to whichever side has nobody's words)
              const right = k === 2 ? !this.people[3].aside : at.x < w / 2;
              // (nearer to their own hair than to anybody else's: often that is what a second row needs)
              const near = at.x + ((heads[k]?.side ?? 0) * 0.72 + 4) * (right ? 1 : -1);
              // (narrower where the next face is close; in steps, so that a breathing head does not break the lines anew)
              const next = heads.filter((head, i) => head !== null && i !== k && (right ? head.x > at.x : head.x < at.x)).map((head) => (right ? head!.x - head!.side - near : near - head!.x - head!.side));
              const room = Math.max(LEAST, Math.min(...next, 999) - 4);
              // (a neighbour's words as wide as any, over the head of the one across or what stands there; if need be past the
              // line of the round, not under it)
              let from = right ? near : near - size.w;
              let edge = from < clear.w + 8 ? clear.h : from + size.w > w - corner.w - 8 ? corner.h : 8;
              if (k !== 2 && heads[2]) top = Math.min(heads[2].y - CROWN * heads[2].scale, across.el.hidden ? h : across.y - across.size.h) - 4;
              const slack = person.above ? 4 : 0;
              if (right && from < clear.w + 8 && from > clear.w - 60 && edge + size.h > top + slack) {
                from = clear.w + 8;
                edge = 8;
              }
              person.above = size.w > room && edge + size.h <= top + slack;
              if (person.above) {
                top = Math.max(top, edge + size.h);
                if (person.room !== 0) {
                  person.room = 0;
                  person.said.style.removeProperty('--v2-room');
                  person.size = this.measured(person);
                }
              } else if (Math.abs(room - person.room) > 6 || person.room === 0) {
                person.room = Math.floor(room);
                person.said.style.setProperty('--v2-room', `${person.room}px`);
                person.x = -1;
                person.size = this.measured(person);
              }
              x = person.above ? from + size.w / 2 : near + (person.size.w / 2) * (right ? 1 : -1);
            }
            if (!person.aside && person.room !== 0 && !chin) {
              person.room = 0;
              person.said.style.removeProperty('--v2-room');
              person.size = this.measured(person);
            }
            size = person.size;
            place = chin ? chin : person.aside && person.above ? top : between ? Math.max(over, least + size.h) : fits ? y : low ? Math.max(at.y + size.h / 2, least + size.h) : down(-CHIN) + size.h;
            // (under the wide line of the one across, not through it)
            if (person.aside && !person.above && k !== 2 && !across.el.hidden && Math.abs(x - across.x) < (size.w + across.size.w) / 2 && place - size.h < across.y + 4 && place > across.y - across.size.h) place = across.y + 4 + size.h;
          }
          // (never over their own cards in the hand, which a line pushed down comes to: under the talk bar along the top of a phone,
          // under the chin of the one across. Up off them, else on the other side of the head, else beside it, else over it, wherever
          // that leaves every face and everybody else's words free; else out of sight while it lasts: the talk panel has what was said)
          const cards = this.held(k);
          let off = false;
          if (cards.length && heads[k]) {
            const pad = CARD * heads[k]!.scale + (person.offCards ? 4 : 0);
            const spots = cards.map((card) => this.point.copy(card).project(this.camera)).map((card) => ({ x: (card.x * 0.5 + 0.5) * w, y: (-card.y * 0.5 + 0.5) * h }));
            const under = (cx: number, bottom: number) => spots.filter((card) => card.x > cx - size.w / 2 - pad && card.x < cx + size.w / 2 + pad && card.y > bottom - size.h - pad && card.y < bottom + pad);
            if (under(x, place).length) {
              const lifted = (cx: number, bottom: number): number => Math.min(bottom, ...under(cx, bottom).map((card) => card.y - pad));
              // (a place is free: inside the picture under what is over its top, off the cards, every face and the others' words)
              const free = (cx: number, bottom: number): boolean => {
                const [left, right, top] = [cx - size.w / 2, cx + size.w / 2, bottom - size.h];
                if (left < 4 || right > w - 4 || top < least || under(cx, bottom).length) return false;
                const faces = heads.every((head) => !head || right < head.x - head.side * 0.7 || left > head.x + head.side * 0.7 || bottom < head.y - BROW * head.scale || top > head.y + JAW * head.scale);
                const words = this.people.every((other, i) => i === k || other.el.hidden || other.x < 0 || right < other.x - other.size.w / 2 || left > other.x + other.size.w / 2 || bottom < other.y - other.size.h || top > other.y);
                return faces && words;
              };
              // (kept inside the picture: whether that is still off the face is for free() to say)
              const inside = (cx: number): number => Math.min(w - size.w / 2 - 6, Math.max(size.w / 2 + 6, cx));
              const other = inside(2 * at.x - x);
              // (beside the head, at the eyes, or as high as the top leaves room for: the side towards the middle first)
              const beside = (heads[k]!.side * 0.7 + 6 + size.w / 2) * (at.x < w / 2 ? 1 : -1);
              const ways: [Person['spot'], number, number][] = [
                ['up', x, lifted(x, place)],
                ['other', other, place],
                ['other', other, lifted(other, place)],
                ['beside', inside(at.x + beside), Math.max(at.y + size.h / 2, least + size.h)],
                ['beside', inside(at.x - beside), Math.max(at.y + size.h / 2, least + size.h)],
                ['over', Math.min(w - size.w / 2 - 10, Math.max(size.w / 2 + 10, at.x)), down(CROWN) - 6],
              ];
              // (the one it went to last time first, while it still holds: a breathing head does not send it to and fro)
              ways.sort((a, b) => Number(b[0] === person.spot) - Number(a[0] === person.spot));
              const way = ways.find(([, cx, bottom]) => free(cx, bottom));
              if (way) [person.spot, x, place] = way;
              else off = true;
            } else person.spot = '';
          }
          // (a plate or a mark alone, with nothing said over it, is rather out of sight than over a face: it is back as soon as it fits)
          const [from, to, high] = [x - size.w / 2, x + size.w / 2, place - size.h];
          const overFace = !off && person.said.children.length === 0 && !person.plate.hasAttribute('data-mark') && heads.some((head) => head && to > head.x - head.side * 0.7 && from < head.x + head.side * 0.7 && place > head.y - BROW * head.scale && high < head.y + JAW * head.scale);
          person.offCards = off;
          if (off || overFace) seen = false;
          // (whole pixels, and not for less than one: the text stays sharp and still over a breathing head)
          else if (Math.abs(x - person.x) > 0.9 || Math.abs(place - person.y) > 0.9) {
            person.x = x;
            person.y = place;
            person.el.style.transform = `translate(${Math.round(x - size.w / 2)}px, ${Math.round(place - size.h)}px)`;
          }
        }
      }
      person.el.hidden = !seen;
      if (!seen) person.aside = false;
    }
  }
}
