import type { RevealInfo, PublicGameState } from '../../../../shared/protocol.ts';
import { I18N } from '../../../../shared/i18n.ts';
import { make } from '../hud/layer.ts';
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
  private up: { line: Line; from: number; until: number; at: { x: number; y: number }; bound: boolean } | null = null;
  private free = 0;
  private lookedAt = -1;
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
      chosen ? (reveal.accuserSeat === me ? t('有假的，你说对了：挑个人受罚', 'You were right. Now choose who pays') : t(`有假的，${caller}说对了：谁受罚由他挑`, `${caller} was right, and chooses who pays`))
      : reveal.targetSeat === me ? t('掀出假的了，你受罚', 'One of yours was false. You pay')
      : reveal.accuserSeat === me && !forced ? t(`掀出假的了，你说对了，${liar}受罚`, `You were right: a false one. ${liar} pays`)
      : t(`掀出假的了，${liar}受罚`, `A false one: ${liar} pays`);
    const truth =
      (wild ? t('百搭也算真的，', 'Wilds count as true. ') : '') +
      (reveal.accuserSeat === me ? t('全是真的，你受罚', 'All true, so you pay') : forced ? t(`全是真的，下家${caller}受罚`, `All true, so the next one, ${caller}, pays`) : t(`全是真的，质疑的${caller}受罚`, `All true, so ${caller}, who called it, pays`));
    const what = reveal.wasLie ? lie : truth;
    if (forced && !firstMatch.had('forced')) this.offer('forced', t('别人都没牌了，最后一手自动掀开。', 'Nobody else has cards left, so the last play is turned. ') + what, after, 7);
    else this.offer(reveal.wasLie ? 'lie' : 'truth', what, after, 5);
    if (!reveal.wasLie && wild) firstMatch.told('wild');
  }

  /** Somebody has a message to open. */
  phone(seat: number, unread: number): void {
    // (the player's own phone says it itself)
    if (seat === this.host.mySeat()) firstMatch.told('phone');
    else {
      const who = this.host.nameOf(seat);
      this.offer('phone', this.host.t(`${who}得点开一条未读。${unread} 条里有 1 条是加班通知，点到就留下`, `${who} has to open one of ${unread} unread. One of them is the overtime notice: open it and you stay`), 0.6, 9);
    }
  }

  /** It was opened, and seen (`left`: unread ones after it; `people`: who is still in). */
  opened(seat: number, hit: boolean, left: number, people: number, after: number): void {
    const { t } = this.host;
    const mine = seat === this.host.mySeat();
    if (!hit) this.offer('closer', mine ? t(`躲过一次。看过的不再算，你下次就是 ${left} 条里挑，越查越悬`, `Not that one. It stays read: next time you pick from ${left}, and it only gets worse`) : t(`躲过一次。看过的不再算，下次就是 ${left} 条里挑，越查越悬`, `Not that one. It stays read: next time it is one of ${left}, and it only gets worse`), after, 6);
    else if (mine) this.offer('out', t('你今晚留下了。加班费照样有，这局结完到账', "You're staying tonight. You still get paid when the match ends"), after + 1, 5);
    else if (people > 1) this.offer('last', t('剩到最后没中招的那个，才能下班', 'The last one without the notice goes home'), after + 2, 9);
  }

  dealt(state: PublicGameState, before: string | null, after: number): void {
    const card = this.card(state);
    const { t } = this.host;
    if (before === null) this.offer('claim', t(`这轮谁出牌都得说是${card}，真假只有自己知道`, `This round every card is played as "${card}". True or not, only the player knows`), after, 9);
    else this.offer('again', before === state.targetCard ? t(`罚完就重新发牌，这轮还是说${card}`, `After a check everybody gets new cards. The claim is "${card}" again`) : t(`罚完就重新发牌，这轮改说${card}`, `After a check everybody gets new cards. Now the claim is "${card}"`), after, 8);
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
    const card = this.card(state);
    const last = state.lastPlay;
    if (mine) {
      if (last && this.host.mayCall()) {
        const who = this.host.nameOf(last.seat);
        list.push({ line: 'doubt', text: state.gameMode === 'chaos' ? t('不信就质疑：是假的，你挑人受罚；是真的，你受罚', 'Not convinced? Call it. False, and you choose who pays. True, and you do') : t(`不信就质疑：有假的，${who}受罚；全是真的，你受罚`, `Not convinced? Call it. A false one, and ${who} pays. All true, and you do`) });
      }
      if (this.host.holding()) {
        list.push({ line: 'choose', text: t(`出真出假都行，扣下去都算你说的是${card}`, `True or false, as you like: face down it is your word that it is "${card}"`) });
        if (firstMatch.had('choose') && this.hand().includes('JOKER')) list.push({ line: 'wild', text: t('百搭说是什么都算真的', 'A wild is true, whatever you call it') });
      }
    } else {
      if (me.handCount === 0) list.push({ line: 'empty', text: t('你的牌出完了，轮不到你了，等重新发牌', 'You are out of cards: no turn for you until the next deal') });
      else if (!this.host.holding() && firstMatch.had('claim')) list.push({ line: 'raise', cap: this.host.touch() ? '' : t('空格', 'Space'), text: this.host.touch() ? t('点左下角「举牌」，看看自己手里有什么', 'Tap "Pick up", lower left, to see what you hold') : t('举牌，看看自己手里有什么', 'Raise your cards and see what you hold') });
      if (last && last.seat !== me.seat) list.push({ line: 'others', text: t('真假得掀开才知道。轮到谁，谁才能质疑', 'Only turning them tells. Only the one whose turn it is may call it') });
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
    for (let i = this.happened.length - 1; i >= 0; i -= 1) if (now > this.happened[i].until || firstMatch.had(this.happened[i].line)) this.happened.splice(i, 1);

    const present = this.now(state);
    if (this.up) {
      // (it stays until it has been read, wherever the match goes meanwhile, and no longer; about a move, as long as the move is there)
      const { line } = this.up;
      const gone = this.up.bound && now - this.up.from > 1.6 && !present.some((offer) => offer.line === line);
      const at = now < this.up.until && !gone ? this.place(this.up.at) : null;
      if (!at) {
        this.hide();
        return;
      }
      if (now - this.up.from > 1.2) firstMatch.told(this.up.line);
      if (at !== this.up.at) this.put(at);
      this.up.at = at;
      return;
    }
    // (a place is looked for a few times a second; one that is taken is seen in the next picture)
    if (now < this.free || now - this.lookedAt < 0.15) return;
    this.lookedAt = now;
    const next = [...this.happened.filter(({ from }) => now >= from), ...present.map((offer) => ({ ...offer, bound: true }))].find(({ line }) => !firstMatch.had(line));
    if (!next) return;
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
    this.up = { line: next.line, from: now, until: now + read, at, bound: 'bound' in next };
  }

  private hide(): void {
    if (!this.up && this.el.hidden) return;
    this.up = null;
    this.el.hidden = true;
    this.free = this.host.now() + PAUSE;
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
