import { ITEMS, TARGET_CARDS, WORK_APPS, type ItemId, type ItemMoment, type TargetCardType } from '../../../../shared/constants.ts';
import type { CardType, ItemEvent, PublicGameState } from '../../../../shared/protocol.ts';
import { iconSvg, type IconName } from '../hud/icons.ts';
import { make } from '../hud/layer.ts';

/**
 * The item mode at the table (道具赛; rules: docs/redesign/item-mode-rules.md): what each item is called and says it does,
 * who it can be used on, what is said when one is used, and the player's own on the picture.
 */

type Words = { zh: string; en: string };

export const ITEM_TEXT: Record<ItemId, Words & { line: Words; icon: IconName }> = {
  fruit: { zh: '怪果', en: 'Odd Fruit', line: { zh: '偷看一个人的手牌。但如果本轮你受罚，至少要点开 2 条未读消息', en: 'See one hand. If you pay this round, you open 2 or more' }, icon: 'fruit' },
  tissue: { zh: '厕纸', en: 'Toilet Roll', line: { zh: '躲进洗手间。这一轮不给你发牌，你也不会受罚', en: 'Hide in the restroom and sit this round out. You cannot pay' }, icon: 'tissue' },
  pot: { zh: '黑锅', en: 'The Buck', line: { zh: '让另一个人替你查这次手机', en: 'Somebody else checks the phone instead of you' }, icon: 'pot' },
  jammer: { zh: '信号屏蔽器', en: 'Signal Jammer', line: { zh: '你这次查手机可以少点开一条未读消息', en: 'You open one message fewer on this phone check' }, icon: 'jammer' },
  stamp: { zh: '公章', en: 'Company Seal', line: { zh: '出牌时盖上公章，你的下家就不能质疑这次出的牌', en: 'Seal your play. The next player cannot call it' }, icon: 'stamp' },
  change: { zh: '需求变更单', en: 'Change Request', line: { zh: '把本轮真牌换成另一种。上一个人出的牌还按原来的真牌算', en: 'Pick another true card. The last play keeps the old one' }, icon: 'change' },
  shredder: { zh: '碎纸机', en: 'Shredder', line: { zh: '把 1 张手牌碎掉。这不算出牌，别人也看不到碎的是什么', en: 'Shred one card unseen. It does not count as a play' }, icon: 'shredder' },
  boss_call: { zh: '老板来电', en: 'Boss Calling', line: { zh: '选一个人，把他最多 2 条未读消息变成已读，但不会是加班通知', en: 'Up to 2 safe messages on somebody\'s phone become read' }, icon: 'bossCall' },
  chair: { zh: '转椅', en: 'Swivel Chair', line: { zh: '这一轮接下来的出牌顺序反过来，下一轮恢复原样', en: 'Play goes the other way until this round ends' }, icon: 'chair' },
  urge: { zh: '催办单', en: 'Urgent Notice', line: { zh: '这一轮受罚的人要多点开一条未读消息', en: 'Whoever pays this round opens one more message' }, icon: 'urge' },
};

const WHEN: Record<ItemMoment, Words> = {
  before_deal: { zh: '发牌之前用', en: 'Before the deal' },
  before_play: { zh: '轮到你出牌时用', en: 'On your turn' },
  with_play: { zh: '出牌时一起用', en: 'With your play' },
  before_phone: { zh: '轮到你查手机时用', en: 'When you check your phone' },
};

export const momentOf = (item: ItemId): ItemMoment => ITEMS.find(({ id }) => id === item)!.moment;
export const whenOf = (item: ItemId): Words => WHEN[momentOf(item)];

/** Items that are used on somebody. */
export const AIMED: readonly ItemId[] = ['fruit', 'boss_call', 'pot'];

/** The seats an item can be used on, as the rules have it (`canBeTarget` in shared/gameEngine.ts), from what everybody sees. */
export function targetsOf(state: PublicGameState, mySeat: number, item: ItemId): number[] {
  const { items } = state;
  if (!items) return [];
  return state.seats
    .filter((seat) => seat.alive && seat.seat !== mySeat && !items.away[seat.seat])
    .filter((seat) => (item === 'fruit' ? seat.handCount > 0 : item === 'boss_call' ? seat.checkedApps.length < WORK_APPS.length - 2 : !items.passed.includes(seat.seat)))
    .map((seat) => seat.seat);
}

/** It is the moment this item is for. */
export function isMoment(state: PublicGameState, mySeat: number, item: ItemId): boolean {
  const moment = momentOf(item);
  if (moment === 'before_deal') return state.phase === 'item_break';
  if (moment === 'before_phone') return state.phase === 'phone_check' && state.punishedSeat === mySeat;
  return state.phase === 'playing' && state.turnSeat === mySeat;
}

/** The rules let the player use this item now (`itemRefusal` in shared/gameEngine.ts). */
export function allowed(state: PublicGameState, mySeat: number, item: ItemId): boolean {
  const { items } = state;
  const me = state.seats.find((seat) => seat.seat === mySeat);
  if (!items || !me?.alive || items.away[mySeat] || items.used[mySeat]) return false;
  if (!isMoment(state, mySeat, item)) return false;
  if (AIMED.includes(item)) return targetsOf(state, mySeat, item).length > 0;
  if (item === 'stamp') return state.seats.some((seat) => seat.alive && seat.seat !== mySeat && seat.handCount > 0);
  return item !== 'shredder' || me.handCount >= 2;
}

/** The two cards a change request can make the true one. */
export const otherCards = (card: TargetCardType): TargetCardType[] => TARGET_CARDS.filter((one) => one !== card);

/** What the table is told when something is used. The seal is said with the play it is on. */
export function eventLine(event: ItemEvent, say: { t(zh: string, en: string): string; name(seat: number): string; me: number; card(card: TargetCardType): string; app(app: string): string }): string {
  const { t, name, me } = say;
  const [by] = event.seats;
  const mine = by === me;
  const who = mine ? t('你', 'You') : name(by);
  // (a name that starts the line stands apart from what follows, as in the lines of the plays)
  const lead = mine ? '你' : `${name(by)} `;
  const { target } = event;
  const whom = target === null ? '' : target === me ? t('你', 'you') : name(target);
  switch (event.item) {
    case 'fruit':
      return t(`${lead}用怪果偷看了${whom}的手牌`, `${who} ate the Odd Fruit and saw ${target === me ? 'your' : `${whom}'s`} hand`);
    case 'tissue': {
      if (event.void) return t('用厕纸的人太多，本轮厕纸全部失效', 'Too many wanted out. Nobody got away');
      const all = event.seats.map((seat) => (seat === me ? t('你', 'You') : name(seat)));
      return t(`${all.length === 1 && mine ? '你' : `${all.join('、')} `}躲进洗手间，本轮不发牌，也不受罚`, `${all.join(' and ')} ${all.length > 1 || mine ? 'are' : 'is'} in the restroom this round`);
    }
    case 'pot':
      return t(`${lead}用了黑锅，改由${whom}查手机`, `${who} passed the buck to ${whom}`);
    case 'jammer':
      return t(`${lead}用了信号屏蔽器，少点开一条未读`, `${who} jammed it: this one stays unread`);
    case 'stamp':
      return t('盖了公章，下家不能质疑', 'sealed: it cannot be called');
    case 'change':
      return t(`${lead}用了需求变更单，真牌改成「${say.card(event.card!)}」`, `${who} filed a change: it is ${say.card(event.card!)} now`);
    case 'shredder':
      return t(`${lead}用碎纸机碎掉了 1 张手牌`, `${who} shredded a card`);
    case 'boss_call': {
      const apps = (event.apps ?? []).map(say.app).join(t('、', ', '));
      return t(`${lead}用了老板来电，${whom}的 ${apps} 变成已读`, `The boss called ${whom}: ${apps} read`);
    }
    case 'chair':
      return t(`${lead}用了转椅，出牌顺序反转`, `${who} spun round: play goes the other way`);
    case 'urge':
      return t(`${lead}用了催办单，本轮受罚的人多点开一条未读`, `${mine ? 'Your' : `${who}'s`} urgent notice: the loser opens one more`);
  }
}

const KEYS = ['Q', 'E'];

export interface TrayView {
  mine: readonly ItemId[];
  /** by place: it can be used now */
  usable: readonly boolean[];
  /** the place of the one that is being used, or of the choice that is made for the break */
  armed: number;
  /** the place of the one that was just handed out */
  fresh: number;
  /** one of three has to go */
  drop: boolean;
  /** nothing is on the table yet: there is room for the lines on a small screen too */
  open: boolean;
  /** the hand that was seen in this round */
  peek: { name: string; cards: readonly CardType[] } | null;
}

/** The player's own items, at the left edge of the picture over the talk button; as a list to choose from while one of three has to go. */
export class ItemTray {
  readonly el = make('div', 'v2-items');
  private key = '';

  constructor(
    root: HTMLElement,
    private readonly t: (zh: string, en: string) => string,
    private readonly card: (card: CardType) => string,
    /** one was clicked, or its key was pressed: by its place */
    private readonly onPick: (index: number) => void,
  ) {
    this.el.hidden = true;
    root.append(this.el);
  }

  dispose(): void {
    this.el.remove();
  }

  /** The key's place in the tray, or -1. */
  static place(code: string, drop: boolean): number {
    return drop ? ['Digit1', 'Digit2', 'Digit3'].indexOf(code) : KEYS.map((cap) => `Key${cap}`).indexOf(code);
  }

  show(view: TrayView | null): void {
    const key = view && (view.mine.length || view.peek) ? this.t('zh', 'en') + JSON.stringify(view) : '';
    if (key === this.key) return;
    this.key = key;
    this.el.hidden = key === '';
    if (!key || !view) return;
    const { t } = this;
    this.el.toggleAttribute('data-drop', view.drop);
    this.el.toggleAttribute('data-open', view.open);
    const rows: HTMLElement[] = [];
    if (view.peek) {
      const peek = make('div', 'v2-peek xb-glass');
      peek.append(make('b', '', t(`${view.peek.name}刚才的牌`, `${view.peek.name} held`)));
      const count = new Map<CardType, number>();
      for (const card of view.peek.cards) count.set(card, (count.get(card) ?? 0) + 1);
      for (const [card, many] of [...count].sort(([a], [b]) => a.localeCompare(b))) {
        const one = make('span', '', this.card(card));
        one.append(make('i', '', String(many)));
        peek.append(one);
      }
      rows.push(peek);
    }
    view.mine.forEach((item, i) => {
      const { line, icon, ...name } = ITEM_TEXT[item];
      const row = make('button', 'v2-item xb-glass');
      row.type = 'button';
      row.dataset.item = item;
      row.toggleAttribute('data-usable', view.usable[i] === true || view.drop);
      row.toggleAttribute('data-armed', view.armed === i);
      const sign = make('span', 'v2-item__icon');
      sign.innerHTML = iconSvg(icon);
      const words = make('span', 'v2-item__words');
      const head = make('b', '', t(name.zh, name.en));
      if (view.fresh === i) head.append(make('i', '', t('新', 'new')));
      const when = whenOf(item);
      words.append(head, make('em', '', t(line.zh, line.en)));
      if (!view.drop) words.append(make('small', '', t(when.zh, when.en)));
      const cap = make('kbd', 'xb-key', view.drop ? String(i + 1) : (KEYS[i] ?? ''));
      row.append(cap, sign, words);
      // (a click must not leave the keyboard focus on it: Space would press it again)
      row.addEventListener('mousedown', (event) => event.preventDefault());
      row.addEventListener('click', () => this.onPick(i));
      rows.push(row);
    });
    this.el.replaceChildren(...rows);
  }
}
