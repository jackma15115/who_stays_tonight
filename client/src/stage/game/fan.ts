import type { CardFace } from '../Cards.ts';
import { make } from '../hud/layer.ts';
import { cardPicture } from '../props/tableProps.ts';

/** What the flat hand shows: null hides it. */
export interface FlatView {
  /** the cards are up (faces); otherwise they lie face down and it is a small pile to pick them up from */
  up: boolean;
  faces: CardFace[];
  chosen: boolean[];
  /** the card the arrow keys are on (-1: none, or a touch screen) */
  at: number;
  /** nothing to touch now: the cards are on their way, or the choice has been sent */
  busy: boolean;
  /** where it may lie: from the left, how wide, how high (CSS pixels, along the bottom) */
  room: { x: number; width: number; height: number };
}

export interface FlatHost {
  /** a card taken into the choice or out of it, by its place */
  pick(index: number): void;
  /** the pile was touched: the cards come up */
  raise(): void;
  t(zh: string, en: string): string;
  name(face: CardFace): string;
}

/** (CSS pixels) */
const PILE = 3;

/**
 * The player's own cards along the bottom of the picture, flat and big (the phone's way of holding them; `flatHand` switches it):
 * the same faces as at the table, a tap chooses as a click on the table's cards does, the chosen stand up out of the row. Down on
 * the table they are a small pile of backs; a tap on it picks them up. The match decides everything; this only shows and passes on.
 */
export class FlatFan {
  readonly el = make('div', 'v2-fan');
  private readonly row = make('div', 'v2-fan__row');
  private readonly pile = make('button', 'v2-fan__pile');
  private readonly count = make('span', 'v2-fan__count');
  private cards: { button: HTMLButtonElement; picture: HTMLImageElement; face: CardFace | ''; shown: string }[] = [];
  private key = '';

  constructor(
    root: HTMLElement,
    private readonly host: FlatHost,
  ) {
    this.el.hidden = true;
    this.el.setAttribute('role', 'group');
    this.pile.type = 'button';
    for (let i = 0; i < PILE; i += 1) {
      const back = make('img', 'v2-fan__back');
      back.src = cardPicture('back');
      back.alt = '';
      back.draggable = false;
      back.style.setProperty('--k', String(i));
      this.pile.append(back);
    }
    this.pile.append(this.count);
    // (a click must leave no focus behind: Space raises and lowers the cards, and would press the button again)
    this.pile.addEventListener('mousedown', (event) => event.preventDefault());
    this.pile.addEventListener('click', () => this.host.raise());
    this.el.append(this.row, this.pile);
    root.append(this.el);
  }

  dispose(): void {
    this.el.remove();
  }

  /** Where the cards are on the screen now (CSS pixels): what other things must leave free. Empty when hidden. */
  boxes(): DOMRect[] {
    if (this.el.hidden) return [];
    if (this.el.hasAttribute('data-down')) return [this.pile.getBoundingClientRect()];
    return this.cards.map(({ button }) => button.getBoundingClientRect());
  }

  show(view: FlatView | null): void {
    this.el.hidden = view === null || view.faces.length === 0;
    if (!view || this.el.hidden) {
      this.key = '';
      return;
    }
    const { t } = this.host;
    this.el.toggleAttribute('data-down', !view.up);
    this.el.toggleAttribute('data-busy', view.busy);
    this.el.setAttribute('aria-label', t('你的手牌', 'Your cards'));
    const label = t(`举牌（${view.faces.length} 张）`, `Pick up your cards (${view.faces.length})`);
    if (this.pile.getAttribute('aria-label') !== label) this.pile.setAttribute('aria-label', label);
    const many = String(view.faces.length);
    if (this.count.textContent !== many) this.count.textContent = many;
    this.pile.disabled = view.busy;
    // the cards as many as there are, each its face
    while (this.cards.length < view.faces.length) this.cards.push(this.card(this.cards.length));
    while (this.cards.length > view.faces.length) this.cards.pop()?.button.remove();
    view.faces.forEach((face, i) => {
      const card = this.cards[i];
      // (by the picture, not the face alone: the same card in another language is another picture)
      const picture = cardPicture(face === 'hidden' ? 'back' : face);
      if (card.face !== face || card.shown !== picture) {
        card.face = face;
        card.shown = picture;
        card.picture.src = picture;
        card.button.setAttribute('aria-label', face === 'hidden' ? t('牌', 'Card') : this.host.name(face));
      }
      card.button.toggleAttribute('data-chosen', view.chosen[i] === true);
      card.button.setAttribute('aria-pressed', String(view.chosen[i] === true));
      card.button.toggleAttribute('data-at', view.at === i);
      card.button.disabled = view.busy || !view.up;
    });
    this.place(view.faces.length, view.room);
  }

  private card(index: number): FlatFan['cards'][number] {
    const button = make('button', 'v2-fan__card');
    button.type = 'button';
    const picture = make('img');
    picture.alt = '';
    picture.draggable = false;
    button.append(picture);
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => this.host.pick(index));
    this.row.append(button);
    return { button, picture, face: '', shown: '' };
  }

  /**
   * The row: as wide as the room it has, the cards overlapping so that each shows at least its corner (the name is printed there),
   * turned a little out from the middle and lower towards the ends, as a hand holds them.
   */
  private place(count: number, room: FlatView['room']): void {
    const key = `${count}|${Math.round(room.x)}|${Math.round(room.width)}x${Math.round(room.height)}`;
    if (key === this.key) return;
    this.key = key;
    // (where the room is short, the cards are smaller rather than hiding their corners)
    const { width } = room;
    const height = Math.round(Math.min(room.height, ((width / (1 + 0.36 * Math.max(0, count - 1))) * 736) / 512));
    const cardWidth = Math.round((height * 512) / 736);
    const step = count > 1 ? Math.min(cardWidth * 0.78, (width - cardWidth) / (count - 1)) : 0;
    const start = (width - cardWidth - step * (count - 1)) / 2;
    const turn = count > 4 ? 2.6 : 3.4;
    this.cards.forEach(({ button }, i) => {
      const from = i - (count - 1) / 2;
      button.style.setProperty('--x', `${Math.round(start + i * step)}px`);
      button.style.setProperty('--y', `${(Math.abs(from) ** 1.5 * height * 0.022).toFixed(1)}px`);
      button.style.setProperty('--r', `${(from * turn).toFixed(2)}deg`);
      button.style.setProperty('--i', String(i));
      button.style.zIndex = String(i + 1);
    });
    // (on the page: what else lies along the bottom, the player's own plate, what was said, makes room over them)
    const { style } = document.documentElement;
    style.setProperty('--v2-card-w', `${cardWidth}px`);
    style.setProperty('--v2-fan-h', `${height}px`);
    style.setProperty('--v2-fan-x', `${Math.round(room.x)}px`);
    style.setProperty('--v2-fan-w', `${Math.round(width)}px`);
  }
}
