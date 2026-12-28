import type { RevealInfo, PublicGameState } from '../../../../shared/protocol.ts';
import { I18N } from '../../../../shared/i18n.ts';
import { make } from '../hud/layer.ts';
import { chatter } from './chatter.ts';
import { firstMatch } from './firstMatch.ts';

/** A piece of the picture that has to stay free (CSS pixels). */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What the help needs of the match. */
export interface HelpHost {
  readonly root: HTMLElement;
  /** the match's clock (seconds) */
  now(): number;
  t(zh: string, en: string): string;
  lang(): 'zh' | 'en';
  /** the state that the table shows; null while there is none, or while something else has the player's eyes */
  state(): PublicGameState | null;
  mySeat(): number;
  nameOf(seat: number): string;
  /** the cards lie there and the hands are free */
  ready(): boolean;
  holding(): boolean;
  /** they may call the last play now */
  mayCall(): boolean;
  touch(): boolean;
  /** faces, cards and cans, where they are in the picture now */
  taken(): Box[];
}

type Line = 'claim' | 'raise' | 'others' | 'doubt' | 'choose' | 'wild' | 'lie' | 'truth' | 'forced' | 'phone' | 'closer' | 'again' | 'empty' | 'last' | 'out';

interface Offer {
  line: Line;
  text: string;
  /** a key cap before it (an icon's name for a thumb) */
  cap?: string;
}

/** between two lines (seconds) */
const PAUSE = 0.7;
/** Lines about what is happening at the table right now: each comes up within this many seconds of it or not this time, and is not
 * told then, so the next time it happens it is offered again (seconds). The bubble that keeps it waiting counts too. */
const EVENT_WAIT = 2;
const EVENTS: readonly Line[] = ['lie', 'truth', 'forced', 'phone', 'closer', 'out', 'last'];
/** Lines about the player's own move */
const MOVE: readonly Line[] = ['doubt', 'choose', 'wild'];
/** A line that is up gives way to a newer one (an event, or the player's move after a word about the past) once it has been up for
 * half its reading time, within these (seconds) */
const FLOOR = { least: 2.5, most: 3.5 };
/** between a line and the newer one that takes its place (seconds) */
const SWAP = 0.2;

/**
 * A word of help in the first match: one line at a time, when it matters, and each only once. It says what the picture does not: what
 * a claim is worth, who may doubt it, who pays and why, what lies in the phone. It keeps off faces and cards: it takes the first of its
 * places that is free, and where none is, it waits.
 */
export class Help {
  private readonly el = make('div', 'xb-glass v2-help');
  private readonly cap = make('kbd', 'xb-key');
  private readonly text = make('span', 'v2-help__text');
  /** (`bound`: it is about what the player may do now, and goes when that is over) */
  private up: { line: Line; from: number; until: number; floor: number; at: { x: number; y: number }; bound: boolean } | null = null;
  private free = 0;
  private lookedAt = -1;
  /** a line is due but somebody's bubble is up: it waits for that to go (and none comes meanwhile: chatter.ts); since when it was seen waiting */
  private waits = false;
  private heldAt = 0;
  /** what has just happened at the table, for as long as a word about it makes sense */
  private readonly happened: (Offer & { from: number; until: number })[] = [];

  constructor(private readonly host: HelpHost) {
    this.el.hidden = true;
    this.el.setAttribute('role', 'status');
    this.el.append(this.cap, this.text);
    host.root.append(this.el);
  }

  dispose(): void {
    this.el.remove();
  }

  /** For checks. */
  get said(): string {
    return this.up ? this.text.textContent ?? '' : '';
  }

  private card(state: PublicGameState): string {
    return I18N[this.host.lang()].cards[state.targetCard];
  }

  private offer(line: Line, text: string, after: number, last: number): void {
    if (firstMatch.had(line) || this.happened.some((other) => other.line === line)) return;
    const from = this.host.now() + after;
    this.happened.push({ line, text, from, until: from + last });
  }

  // ------------------------------------------------------------------ what has happened

  /** The cards of a call have been turned (`after`: seconds until they lie there). */
  turned(reveal: RevealInfo, state: PublicGameState, after: number): void {
    if (reveal.specialTrigger) return;
    const { t } = this.host;
    const me = this.host.mySeat();
    const [liar, caller] = [this.host.nameOf(reveal.targetSeat), this.host.nameOf(reveal.accuserSeat)];
    const wild = reveal.cards.includes('JOKER');
    const chosen = state.gameMode === 'chaos';
    // (nobody but the one who laid them has a card left: the last play is turned without a word from anybody)
    const forced = state.seats.every((seat) => !seat.alive || seat.seat === reveal.targetSeat || seat.handCount === 0);
    const lie =
      chosen
        ? reveal.accuserSeat === me
          ? t('有假牌。这个玩法由质疑的人选谁受罚，你来选。', 'There is a false card. In this mode the caller chooses who pays: you choose.')
          : t(`有假牌。这个玩法由质疑的人选谁受罚，${caller}来选。`, `There is a false card. In this mode the caller chooses who pays: ${caller} chooses.`)
      : reveal.targetSeat === me ? t('你出的牌里有假牌，你受罚。', 'One of your cards is false. You pay.')
      : reveal.accuserSeat === me && !forced ? t(`有假牌，你质疑成功了，${liar}受罚。`, `There is a false card. Your call was right and ${liar} pays.`)
      : t(`有假牌，${liar}受罚。`, `There is a false card. ${liar} pays.`);
    const truth =
      (reveal.accuserSeat === me
        ? forced
          ? t('全是真牌。你是下家，所以你受罚。', 'All true. You are the next player, so you pay.')
          : t('全是真牌，你质疑失败，要受罚。', 'All true. Your call was wrong and you pay.')
        : forced ? t(`全是真牌，下家${caller}受罚。`, `All true. The next player, ${caller}, pays.`)
        : t(`全是真牌，质疑的${caller}受罚。`, `All true. ${caller} called it and pays.`)) +
      (wild ? t('百搭可以作为任何牌。', ' A wild counts as any card.') : '');
    const what = reveal.wasLie ? lie : truth;
    if (forced && !firstMatch.had('forced')) this.offer('forced', t('其他人手里都没牌了，所以刚出的牌会直接翻开，就当是下家质疑了。', 'Nobody else has any cards left, so the last play is turned over at once, as if the next player had called it. ') + what, after, EVENT_WAIT);
    else this.offer(reveal.wasLie ? 'lie' : 'truth', what, after, EVENT_WAIT);
    if (!reveal.wasLie && wild) firstMatch.told('wild');
  }

  /** Somebody has a message to open. */
  phone(seat: number, unread: number): void {
    // (the player's own phone says it itself)
    if (seat === this.host.mySeat()) firstMatch.told('phone');
    else {
      const who = this.host.nameOf(seat);
      this.offer(
        'phone',
        this.host.t(
          `${who}要查手机，从 ${unread} 条未读消息里点开一条。其中有一条是加班通知，点到它就中招出局。`,
          `${who} has to check the phone and open one of ${unread} unread messages. One of them is the overtime notice, and opening it means ${who} is out.`,
        ),
        0.6,
        EVENT_WAIT,
      );
    }
  }

  /** It was opened, and seen (`left`: unread ones after it; `people`: who is still in). */
  opened(seat: number, hit: boolean, left: number, people: number, after: number): void {
    const { t } = this.host;
    const mine = seat === this.host.mySeat();
    const name = this.host.nameOf(seat);
    if (!hit)
      this.offer(
        'closer',
        mine
          ? t(`你没中招。还剩 ${left} 条未读消息，下次更容易点到加班通知。`, `Safe. ${left} unread messages left, so next time the notice is more likely.`)
          : t(`${name}没中招。还剩 ${left} 条未读消息，下次更容易点到加班通知。`, `${name} is safe. ${left} unread messages left, so next time the notice is more likely.`),
        after,
        EVENT_WAIT,
      );
    else if (mine) this.offer('out', t('你点到了加班通知，出局了。加班费在这一局结束后结算。', 'You opened the overtime notice and are out. Your pay is settled when the match ends.'), after + 1, EVENT_WAIT);
    else if (people > 1) this.offer('last', t(`${name}中招出局了。最后一个没中招的人获胜。`, `${name} is out. The last one who has not opened the notice wins.`), after + 2, EVENT_WAIT);
  }

  dealt(state: PublicGameState, before: string | null, after: number): void {
    const card = this.card(state);
    const { t } = this.host;
    // (the card itself is in sight: over the middle of the table on a computer, top left on a touch screen; the line points at it)
    if (before === null)
      this.offer(
        'claim',
        this.host.touch()
          ? t(`左上角的「${card}」是本轮真牌。这一轮每个人出牌，都等于在说自己出的是「${card}」。`, `The ${card} at the top left is this round's true card. Whenever anyone plays cards this round, they are saying the cards are ${card}.`)
          : t(`桌子中间浮着的「${card}」是本轮真牌。这一轮每个人出牌，都等于在说自己出的是「${card}」。`, `The ${card} floating over the middle of the table is this round's true card. Whenever anyone plays cards this round, they are saying the cards are ${card}.`),
        after,
        9,
      );
    else
      this.offer(
        'again',
        before === state.targetCard
          ? t(`重新发牌，本轮真牌还是「${card}」。`, `New deal. The true card is still ${card}.`)
          : t(`重新发牌，本轮真牌换成了「${card}」。`, `New deal. The true card is now ${card}.`),
        after,
        8,
      );
  }

  // ------------------------------------------------------------------ what is so now

  private now(state: PublicGameState): Offer[] {
    const { t } = this.host;
    if (state.phase !== 'playing' || !this.host.ready()) return [];
    const me = state.seats.find((seat) => seat.seat === this.host.mySeat());
    if (!me?.alive) return [];
    // (whoever has raised the cards on their own needs no word about it, then or later)
    if (this.host.holding() && !firstMatch.had('raise')) firstMatch.told('raise');
    const list: Offer[] = [];
    const mine = state.turnSeat === me.seat;
    const last = state.lastPlay;
    if (mine) {
      if (last && this.host.mayCall()) {
        const who = this.host.nameOf(last.seat);
        list.push({
          line: 'doubt',
          text:
            state.gameMode === 'chaos'
              ? t('觉得刚出的牌里有假牌，就质疑。只要有一张是假牌，你就可以选一个人受罚。如果全是真牌，受罚的是你。', 'If you think the last play has a false card, call it. If even one is false, you choose who pays. If they are all true, you pay.')
              : t(`觉得${who}出了假牌，就质疑。只要有一张是假牌，${who}受罚。如果全是真牌，受罚的是你。`, `If you think ${who} played a false card, call it. If even one is false, ${who} pays. If they are all true, you pay.`),
        });
      }
      if (this.host.holding()) {
        const card = this.card(state);
        list.push({ line: 'choose', text: t('可以出假牌，别人是否质疑就看你表演。', 'You may play false cards. Whether anyone calls it is down to your acting.') });
        if (firstMatch.had('choose') && this.hand().includes('JOKER')) list.push({ line: 'wild', text: t('百搭可以作为任何牌。', 'A wild counts as any card.') });
      }
    } else {
      if (me.handCount === 0) list.push({ line: 'empty', text: t('你的牌出完了，等下一轮重新发牌。', 'You are out of cards. Wait for the next deal.') });
      else if (!this.host.holding() && firstMatch.had('claim')) list.push({ line: 'raise', cap: this.host.touch() ? '' : t('空格', 'Space'), text: this.host.touch() ? t('点左下角的「举牌」，看看手牌。', 'Tap "Pick up" at the lower left to see your cards.') : t('举起手牌看看。', 'Pick up your cards to look at them.') });
      if (last && last.seat !== me.seat) list.push({ line: 'others', text: t('轮到你出牌时，才能质疑上一个人出的牌。', 'You can only call the last play when it is your turn.') });
    }
    return list;
  }

  /** the player's own hand, as they see it */
  hand: () => readonly string[] = () => [];

  // ------------------------------------------------------------------ every frame

  frame(): void {
    const now = this.host.now();
    const state = firstMatch.on() ? this.host.state() : null;
    if (!state || state.phase === 'lobby' || state.phase === 'ended') {
      if (state?.phase === 'ended') this.happened.length = 0;
      this.hide();
      return;
    }
    // (what has happened keeps while it waits for somebody's bubble to go: it is said only once. Not a word about what is happening
    // now: that comes in time or waits for the next time)
    if (this.waits) {
      for (const offer of this.happened) if (!EVENTS.includes(offer.line)) offer.until += now - this.heldAt;
      this.heldAt = now;
    }
    for (let i = this.happened.length - 1; i >= 0; i -= 1) if (now > this.happened[i].until || firstMatch.had(this.happened[i].line)) this.happened.splice(i, 1);

    const present = this.now(state);
    if (this.up) {
      // (it stays until it has been read, wherever the match goes meanwhile, and no longer; about a move, as long as the move is there)
      const { line, from, bound } = this.up;
      const gone = bound && now - from > 1.6 && !present.some((offer) => offer.line === line);
      // (something newer is there once it has been up for a while: what has happened since, or, after a word about the past, the
      // player's own move. That takes its place)
      const newer =
        now - from >= this.up.floor &&
        (this.happened.some((offer) => offer.from <= now && offer.from > from && offer.line !== line && !firstMatch.had(offer.line)) ||
          (!bound && present.some((offer) => MOVE.includes(offer.line) && !firstMatch.had(offer.line))));
      const at = now < this.up.until && !gone && !newer ? this.place(this.up.at) : null;
      if (!at) {
        this.hide(newer ? SWAP : PAUSE);
        return;
      }
      chatter.tip('up');
      if (now - this.up.from > 1.2) firstMatch.told(this.up.line);
      if (at !== this.up.at) this.put(at);
      this.up.at = at;
      return;
    }
    // (a place is looked for a few times a second; one that is taken is seen in the next picture)
    if (now < this.free || now - this.lookedAt < 0.15) return;
    this.lookedAt = now;
    const next = [...this.happened.filter(({ from }) => now >= from), ...present.map((offer) => ({ ...offer, bound: true }))].find(({ line }) => !firstMatch.had(line));
    // (never beside somebody's bubble: it waits for that to go, and nothing new is said meanwhile)
    const waits = next !== undefined && chatter.busy(performance.now());
    if (waits && !this.waits) this.heldAt = now;
    this.waits = waits;
    // (a word about what is happening is due in a moment: no new bubble comes up before it, or that would keep it from its time)
    const coming = this.happened.some((offer) => offer.from > now && EVENTS.includes(offer.line));
    chatter.tip(waits || coming ? 'waiting' : 'none');
    if (!next || waits) return;
    this.cap.hidden = !next.cap;
    this.cap.textContent = next.cap ?? '';
    this.text.textContent = next.text;
    this.el.hidden = false;
    this.el.style.visibility = 'hidden';
    // (where it finds no room it tries again in a narrower box of more lines, then in one long line)
    let at: { x: number; y: number } | null = null;
    for (const size of ['', 'narrow', 'wide']) {
      if (size) this.el.setAttribute('data-size', size);
      else this.el.removeAttribute('data-size');
      at = this.place(null);
      if (at) break;
    }
    if (!at) {
      this.el.hidden = true;
      this.free = now + 0.3;
      return;
    }
    this.put(at);
    this.el.style.visibility = '';
    const read = this.host.lang() === 'en' ? 1.8 + 0.055 * next.text.length : 1.8 + 0.17 * next.text.length;
    this.up = { line: next.line, from: now, until: now + read, floor: Math.min(FLOOR.most, Math.max(FLOOR.least, read / 2)), at, bound: 'bound' in next };
    chatter.tip('up');
  }

  private hide(pause = PAUSE): void {
    this.waits = false;
    chatter.tip('none');
    if (!this.up && this.el.hidden) return;
    this.up = null;
    this.el.hidden = true;
    this.free = this.host.now() + pause;
  }

  // ------------------------------------------------------------------ where it goes

  /**
   * A free place for it (relative to its layer): where it is, as long as nothing has come under it; else the free one nearest to
   * where the eyes are anyway, over the line above the bar. Null: no room anywhere.
   */
  private place(now: { x: number; y: number } | null): { x: number; y: number } | null {
    const layer = this.el.parentElement?.getBoundingClientRect();
    if (!layer) return null;
    // (its size to the fraction of a pixel, and a little room where it stays: what crept up to a rounded edge lay under it for seconds)
    const own = this.el.getBoundingClientRect();
    const [w, h] = [Math.max(own.width, this.el.offsetWidth), Math.max(own.height, this.el.offsetHeight)];
    const doc = this.host.root.ownerDocument;
    const find = (selector: string): DOMRect | null => {
      const box = doc.querySelector(selector)?.getBoundingClientRect();
      return box && box.width > 0 ? box : null;
    };
    const boxes: Box[] = [
      ...this.host.taken(),
      ...[...doc.querySelectorAll('.v2-note:not([hidden]), .xb-hint:not([hidden]), .xb-chip, .v2-item, .v2-status, .v2-tool, .v2-who, .v2-menu, .v2-talk__panel, .v2-notice, .v2-corner__row')].map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0),
    ];
    const free = (x: number, y: number, room: number): boolean => {
      const [left, top] = [layer.left + x, layer.top + y];
      return !boxes.some((other) => other.left < left + w + room && other.right > left - room && other.top < top + h + room && other.bottom > top - room);
    };
    const status = find('.v2-status');
    const [least, most] = [Math.max(6, (status ? status.bottom - layer.top : 30) + 4), layer.height - h - 8];
    if (now && now.x + w <= layer.width - 6 && now.y >= least && now.y <= most && free(now.x, now.y, 2)) return now;
    // (where the eyes are anyway: just over the line above the bar, or over the bar)
    const note = find('.v2-hud .v2-note:not([hidden])') ?? find('.v2-hud .xb-bar');
    const goal = { x: (note ? (note.left + note.right) / 2 - layer.left : layer.width / 2) - w / 2, y: (note ? note.top - layer.top : layer.height - 70) - 10 - h };
    let best: { x: number; y: number } | null = null;
    let score = Infinity;
    const [across, down] = [Math.max(10, w / 20), Math.max(8, h / 4)];
    for (let y = least; y <= most; y += down) {
      for (let x = 6; x <= layer.width - w - 6; x += across) {
        const far = Math.abs(x - goal.x) * 0.6 + Math.abs(y - goal.y);
        if (far < score && free(x, y, 6)) [best, score] = [{ x: Math.round(x), y: Math.round(y) }, far];
      }
    }
    return best;
  }

  private put(at: { x: number; y: number }): void {
    this.el.style.left = `${at.x}px`;
    this.el.style.top = `${at.y}px`;
  }
}
