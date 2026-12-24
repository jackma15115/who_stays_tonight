import * as THREE from 'three';
import { DICE_COUNT, DICE_MAX_DRINKS } from '../../../../shared/constants.ts';
import type { DiceBid, DiceRevealInfo, PublicGameState, RoomClientMsg } from '../../../../shared/protocol.ts';
import { tableTalk } from '../../talk/tableTalk.ts';
import { onKeys, type ActionPrompt } from '../hud/index.ts';
import { make } from '../hud/layer.ts';
import type { Table } from '../Table.ts';

/** What the dice game needs of the match it is played in. */
export interface DiceHost {
  readonly table: Table;
  /** the match's clock (seconds) */
  now(): number;
  /** the table's seat (0 the player) of a seat of the match, and what they are called ("you" for the player) */
  at(seat: number): number;
  nameOf(seat: number): string;
  english(): boolean;
  /** one line over the action bar */
  say(text: string, seconds: number): void;
  log(kind: string, k: number, info?: string): void;
  send(msg: RoomClientMsg): void;
  /** the view: part of the way to a seat and back, close to a point of the table and back, the head tipped back for a drink */
  turnTo(k: number, share: number): void;
  turnBack(k: number): void;
  lookNear(point: THREE.Vector3, fov: number): void;
  lookFar(): void;
  tipHead(seconds: number): void;
  sinkBack(): void;
  /** the lamp dips */
  dip(): void;
  /** a swallow; somebody stays tonight */
  /** somebody has had their last can: heard */
  out(k: number): void;
  /** the match is over and has been shown */
  ended(): void;
}

const PIPS: Record<number, [number, number][]> = {
  1: [[12, 12]],
  2: [[7, 7], [17, 17]],
  3: [[7, 7], [12, 12], [17, 17]],
  4: [[7, 7], [17, 7], [7, 17], [17, 17]],
  5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]],
  6: [[7, 6.4], [17, 6.4], [7, 12], [17, 12], [7, 17.6], [17, 17.6]],
};
export const dieSvg = (face: number): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true">${PIPS[face].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${face === 1 ? 3 : 2}"/>`).join('')}</svg>`;

/** The least number of a face that beats the bid on the table. */
const leastOf = (face: number, bid: DiceBid | null): number => (!bid ? 1 : face > bid.face ? bid.quantity : bid.quantity + 1);

/** The bid the player is putting together: a number and a face, above the action bar while it is their turn. */
class BidPicker {
  quantity = 1;
  face = 2;
  private bid: DiceBid | null = null;
  private most = 20;
  private readonly el: HTMLElement;
  private readonly count: HTMLElement;
  private readonly less: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly faces: HTMLButtonElement[] = [];
  private readonly wild: HTMLElement;
  private readonly release: () => void;

  constructor(
    dock: HTMLElement,
    private readonly host: DiceHost,
    private readonly changed: () => void,
  ) {
    const en = host.english();
    this.el = make('div', 'v2-bid xb-glass');
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', en ? 'Your bid' : '叫点');
    this.el.hidden = true;
    const button = (text: string, name: string, run: () => void): HTMLButtonElement => {
      const made = make('button', 'v2-bid__step', text);
      made.type = 'button';
      made.setAttribute('aria-label', name);
      made.addEventListener('mousedown', (event) => event.preventDefault());
      made.addEventListener('click', run);
      return made;
    };
    this.less = button('−', en ? 'fewer' : '少一个', () => this.step(-1));
    this.more = button('+', en ? 'more' : '多一个', () => this.step(1));
    this.count = make('span', 'v2-bid__count');
    this.count.setAttribute('aria-live', 'polite');
    const number = make('div', 'v2-bid__number');
    number.append(this.less, this.count, make('span', 'v2-bid__unit', en ? '×' : '个'), this.more);
    const row = make('div', 'v2-bid__faces');
    for (let face = 1; face <= 6; face += 1) {
      const made = make('button', 'v2-bid__face');
      made.type = 'button';
      made.innerHTML = dieSvg(face);
      made.setAttribute('aria-label', String(face));
      made.addEventListener('mousedown', (event) => event.preventDefault());
      made.addEventListener('click', () => this.set(this.quantity, face));
      this.faces.push(made);
      row.appendChild(made);
    }
    this.wild = make('span', 'v2-bid__wild');
    const keys = make('span', 'v2-bid__keys');
    for (const cap of ['↑', '↓', '←', '→']) keys.appendChild(make('span', 'xb-key', cap));
    const foot = make('div', 'v2-bid__foot');
    foot.append(keys, this.wild);
    this.el.append(number, row, foot);
    dock.prepend(this.el);
    this.release = onKeys(5, {
      down: (_event, code) => {
        if (this.el.hidden) return false;
        if (code === 'ArrowUp') this.step(1);
        else if (code === 'ArrowDown') this.step(-1);
        else if (code === 'ArrowRight') this.set(this.quantity, (this.face % 6) + 1);
        else if (code === 'ArrowLeft') this.set(this.quantity, ((this.face + 4) % 6) + 1);
        else return false;
        return true;
      },
    });
  }

  /** It is the player's turn on this bid (null: nothing is bid yet), with so many dice on the table. */
  open(bid: DiceBid | null, most: number): void {
    const key = (b: DiceBid | null): string => (b ? `${b.quantity}x${b.face}` : '');
    if (this.el.hidden || key(bid) !== key(this.bid) || most !== this.most) {
      this.bid = bid;
      this.most = most;
      if (!bid) this.set(Math.max(1, Math.round(most / DICE_COUNT) - 1), 2);
      else if (bid.face < 6) this.set(bid.quantity, bid.face + 1);
      else this.set(bid.quantity + 1, 2);
    }
    this.el.hidden = false;
  }
  close(): void {
    this.el.hidden = true;
  }
  get shown(): boolean {
    return !this.el.hidden;
  }
  /** There is no higher bid left to make. */
  get stuck(): boolean {
    return leastOf(this.face, this.bid) > this.most;
  }

  private step(by: number): void {
    this.set(this.quantity + by, this.face);
  }

  private set(quantity: number, face: number): void {
    const least = leastOf(face, this.bid);
    if (least > this.most) return;
    this.face = face;
    this.quantity = Math.min(this.most, Math.max(least, quantity));
    this.count.textContent = String(this.quantity);
    this.less.disabled = this.quantity <= least;
    this.more.disabled = this.quantity >= this.most;
    this.faces.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i + 1 === face));
      button.disabled = leastOf(i + 1, this.bid) > this.most;
    });
    const en = this.host.english();
    // (that ones are wild is said in the handbook; here only when a bid of ones makes them not)
    this.wild.textContent = face === 1 ? (en ? 'ones bid: not wild' : '叫 1 点：1 不算百搭') : '';
    this.changed();
  }

  dispose(): void {
    this.release();
    this.el.remove();
  }
}

/** Something to be shown, one after another: `run` starts it and says how long the next has to wait. */
interface Item {
  name: string;
  run(): number;
}

/**
 * The dice game at the table: everyone shakes, looks under their own cup, bids on the plate in the middle; a call takes
 * every cup off, the dice are counted, and whoever it falls on drinks their can. What the match says is queued here and
 * shown in its own time; the player can act once the table has caught up.
 */
export class DiceGame {
  private readonly queue: Item[] = [];
  private busyUntil = 0;
  private roundKey = '';
  private bidKey = '';
  private revealKey = '';
  private endKey = '';
  private state: PublicGameState | null = null;
  private mine: readonly number[] = [];
  private mySeat = 0;
  /** the player has looked under their cup in this round */
  private looked = false;
  private asked = 0;
  private readonly picker: BidPicker;
  private promptKey = '';
  private wanted = false;
  /** the table's seat that everybody has looked at because something is wanted of it */
  private whose = -1;
  /** a table seat that is still drinking shakes later than the rest */
  private readonly drinkingUntil = [0, 0, 0, 0];
  /** when the last of those who are out has gone down (the end waits for it) */
  private lostAt = 0;

  // ---- what the table has shown so far (the interface says no more than that)
  round = 0;
  bid: DiceBid | null = null;
  dice = 0;
  /** cans down and who is out, by seat of the match */
  readonly cans: Record<number, number> = {};
  readonly gone: Record<number, boolean> = {};

  constructor(
    dock: HTMLElement,
    private readonly host: DiceHost,
    private readonly changed: () => void,
  ) {
    this.picker = new BidPicker(dock, host, changed);
  }

  dispose(): void {
    this.picker.dispose();
  }

  private t(zh: string, en: string): string {
    return this.host.english() ? en : zh;
  }

  /** The player is asked for a bid or a call now. */
  get asking(): boolean {
    return this.wanted;
  }

  /** The seat whose turn it is, once the table has caught up; else null. */
  get turn(): number | null {
    return this.ready && this.state?.phase === 'playing' ? this.state.turnSeat : null;
  }

  /** The table has caught up with the match. */
  get ready(): boolean {
    return this.queue.length === 0 && this.host.now() >= this.busyUntil;
  }

  /** What the match says now. `fresh`: the first sight of it, nothing before now is played again. */
  sync(state: PublicGameState, mySeat: number, mine: readonly number[], fresh: boolean): void {
    this.state = state;
    this.mySeat = mySeat;
    this.mine = mine;
    const { table } = this.host;
    const bid = state.currentBid;
    const bidKey = bid ? `${state.round}:${bid.seat}:${bid.quantity}:${bid.face}` : '';
    const reveal = state.diceReveal;
    const revealKey = state.phase === 'dice_reveal' && reveal ? `${state.round}:${reveal.callerSeat}:${reveal.bid.seat}:${reveal.bid.quantity}:${reveal.bid.face}` : '';
    if (fresh) {
      this.queue.length = 0;
      this.busyUntil = 0;
      this.roundKey = this.bidKey = this.revealKey = this.endKey = '';
      if (state.phase !== 'playing' || bid) {
        // (come into the middle of a round: the cups stand as they are)
        this.roundKey = String(state.round);
        this.bidKey = bidKey;
        this.revealKey = revealKey;
        table.diceSets.forEach((set, k) => set.set(k === 0 ? this.mine : [0, 0, 0, 0, 0]));
        this.plate(bid);
        this.bid = bid;
        this.round = state.round;
        this.dice = this.diceOnTable();
      }
      for (const seat of state.seats) {
        this.cans[seat.seat] = seat.energyDrinks;
        this.gone[seat.seat] = !seat.alive;
      }
      for (const seat of state.seats) if (!seat.alive) table.act(this.host.at(seat.seat), 'lose');
    }
    if (reveal && revealKey && revealKey !== this.revealKey) {
      this.revealKey = revealKey;
      tableTalk.hold('count', 3000);
      this.push('reveal', () => this.showReveal(reveal));
    }
    if (state.phase === 'playing' && String(state.round) !== this.roundKey) {
      this.roundKey = String(state.round);
      const alive = state.seats.filter((seat) => seat.alive).map((seat) => seat.seat);
      this.push('round', () => this.showRound(alive));
    }
    if (bid && bidKey !== this.bidKey && state.phase !== 'ended') {
      this.bidKey = bidKey;
      const last = { ...bid };
      // (a bid that was called at once is shown before the call)
      const item: Item = { name: 'bid', run: () => this.showBid(last) };
      const call = this.queue.findIndex((other) => other.name === 'reveal');
      if (call >= 0 && state.phase === 'dice_reveal') this.queue.splice(call, 0, item);
      else this.queue.push(item);
    }
    if (!bid) this.bidKey = '';
    if (state.phase === 'ended' && !this.endKey) {
      this.endKey = 'ended';
      const winner = state.winnerSeat;
      this.push('end', () => this.showEnd(winner));
    }
    if (state.phase !== 'ended') this.endKey = '';
  }

  private push(name: string, run: () => number): void {
    this.queue.push({ name, run });
  }

  update(): void {
    const now = this.host.now();
    if (this.queue.length && now >= this.busyUntil) {
      const item = this.queue.shift()!;
      this.busyUntil = now + item.run();
    }
    const { table } = this.host;
    // the player's own dice are what the match says they are
    if (this.ready && this.state?.phase === 'playing' && !table.performers[0].engaged) {
      const set = table.diceSets[0];
      const me = this.state.seats.find((seat) => seat.seat === this.mySeat);
      if (me?.alive && this.mine.length === DICE_COUNT && set.values.join() !== this.mine.join()) set.set(this.mine);
    }
    const turn = this.myTurn && this.asked + 1.5 < now;
    if (turn) this.picker.open(this.state?.currentBid ?? null, this.diceOnTable());
    else this.picker.close();
    // (whoever has to say something now is looked at, on every page)
    const whose = this.ready && this.state?.phase === 'playing' && !this.queue.length && now >= this.busyUntil ? this.host.at(this.state.turnSeat) : null;
    this.wanted = turn;
    if (whose !== null && whose !== this.whose) table.performers.forEach((other, i) => i !== 0 && i !== whose && other.notice(table.eyesAt[whose], 2.6));
    this.whose = whose ?? this.whose;
    const key = JSON.stringify(this.prompts());
    if (key !== this.promptKey) {
      this.promptKey = key;
      this.changed();
    }
  }

  private diceOnTable(): number {
    return (this.state?.seats.filter((seat) => seat.alive).length ?? 4) * DICE_COUNT;
  }

  private get myTurn(): boolean {
    const { state } = this;
    return this.ready && state !== null && state.phase === 'playing' && state.turnSeat === this.mySeat && state.seats.find((seat) => seat.seat === this.mySeat)?.alive === true;
  }

  // ------------------------------------------------------------------ what the player does

  prompts(): ActionPrompt[] {
    const performer = this.host.table.performers[0];
    const me = this.state?.seats.find((seat) => seat.seat === this.mySeat);
    if (!me?.alive) return [];
    const mine = this.myTurn && this.asked + 1.5 < this.host.now();
    const peeking = performer.holdingCup;
    const free = this.ready && !performer.engaged && this.state?.phase === 'playing';
    const bid = this.state?.currentBid ?? null;
    const { quantity, face } = this.picker;
    return [
      {
        id: 'cup',
        label: peeking ? this.t('盖上', 'Cover') : this.t('看骰子', 'Look'),
        key: { code: 'Space', cap: this.t('空格', 'Space') },
        icon: peeking ? 'cupDown' : 'cupUp',
        state: !free ? 'dim' : mine && !this.looked ? 'primary' : 'ready',
        thumb: 'left',
      },
      {
        id: 'bid',
        label: mine && this.picker.shown ? this.t(`叫 ${quantity} 个 ${face}`, `Bid ${quantity} × ${face}`) : this.t('叫点', 'Bid'),
        key: { code: 'Digit1', cap: '1' },
        icon: 'bid',
        state: mine && !this.picker.stuck ? (this.looked ? 'primary' : 'ready') : 'dim',
      },
      { id: 'open', label: this.t('开盅', 'Call'), key: { code: 'Digit2', cap: '2' }, icon: 'open', state: mine && bid ? 'ready' : 'dim' },
      { id: 'exact', label: this.t('正好', 'Spot on'), key: { code: 'Digit3', cap: '3' }, icon: 'exact', state: mine && bid ? 'ready' : 'dim' },
    ];
  }

  perform(id: string): boolean {
    const prompt = this.prompts().find((other) => other.id === id);
    if (!prompt || prompt.state === 'dim') return false;
    const { table } = this.host;
    if (id === 'cup') {
      if (table.performers[0].holdingCup) this.cover();
      else {
        this.looked = true;
        table.act(0, 'peek');
        // (a little over the tray, so that the cup it is under stays in the picture)
        this.host.lookNear(table.diceSets[0].trayHome.position.clone().add(new THREE.Vector3(0, 0.03, 0.035)), 40);
      }
    } else {
      this.asked = this.host.now();
      if (id === 'bid') this.host.send({ t: 'dice_bid', quantity: this.picker.quantity, face: this.picker.face });
      else this.host.send({ t: 'dice_call', callType: id === 'open' ? 'liar' : 'spot_on' });
      this.cover();
    }
    this.changed();
    return true;
  }

  private cover(): void {
    if (this.host.table.performers[0].holdingCup) this.host.table.act(0, 'cover');
    this.host.lookFar();
  }

  /** The line over the bar. */
  note(): string {
    const { state } = this;
    if (!state || !this.myTurn) return '';
    if (this.asked + 1.5 >= this.host.now()) return '';
    if (!this.looked) return this.t('轮到你叫点：先看骰子', 'Your turn: look at your dice');
    return state.currentBid ? this.t('轮到你：叫点或开盅', 'Your turn: bid or call') : this.t('轮到你开叫', 'Your turn: open the bidding');
  }

  // ------------------------------------------------------------------ what is shown

  private plate(bid: DiceBid | null): void {
    this.host.table.plate(
      bid
        ? { number: String(bid.quantity), unit: this.t('个', '×'), face: bid.face, note: this.t(`${this.host.nameOf(bid.seat)}叫的`, `${this.host.nameOf(bid.seat)} bid`) }
        : { number: '', unit: this.t('还没人叫点', 'No bid yet'), face: 0, note: this.t(`全桌 ${this.diceOnTable()} 颗骰子`, `${this.diceOnTable()} dice in play`), tone: 'quiet' },
    );
  }

  private showRound(alive: number[]): number {
    const { table } = this.host;
    this.looked = false;
    this.plate(null);
    this.bid = null;
    this.round = this.state?.round ?? 0;
    this.dice = alive.length * DICE_COUNT;
    // (another match at the same table starts with full cans)
    for (const seat of this.state?.seats ?? []) {
      if (seat.energyDrinks < (this.cans[seat.seat] ?? 0)) this.cans[seat.seat] = seat.energyDrinks;
      if (seat.alive) this.gone[seat.seat] = false;
    }
    this.host.log('deal', -1, `round ${this.state?.round ?? 0}`);
    let last = 0;
    for (const seat of alive) {
      const k = this.host.at(seat);
      const wait = Math.max(k === 0 ? 0 : 0.1 + Math.random() * 0.25, this.drinkingUntil[k] - this.host.now());
      last = Math.max(last, wait);
      table.after(wait, () => {
        if (table.performers[k].holdingCup && k === 0) this.host.lookFar();
        table.throwDice(k, k === 0 ? this.mine : [0, 0, 0, 0, 0]);
      });
      // (the others look at once, each in their own time)
      if (k !== 0) table.after(wait + 2.1 + Math.random() * 1.1, () => !table.performers[k].engaged && !table.performers[k].holdingCup && table.performers[k].glanceCup(0.8 + Math.random() * 0.9));
    }
    return last + 2.1;
  }

  private showBid(bid: DiceBid): number {
    const { table } = this.host;
    const k = this.host.at(bid.seat);
    this.plate(bid);
    this.bid = bid;
    this.host.log('bid', k, `${bid.quantity}x${bid.face}`);
    if (!table.performers[k].engaged || !table.performers[k].holdingCup) table.act(k, 'knock');
    table.performers.forEach((other, i) => i !== k && other.notice(table.eyesAt[k], 1.8));
    // (when bids come faster than they can be shown, the plate is quicker)
    return this.queue.length > 1 ? 0.35 : 0.85;
  }

  /** The call: every cup off, the count, and who drinks. */
  private showReveal(reveal: DiceRevealInfo): number {
    const { host } = this;
    const { table } = host;
    const caller = host.at(reveal.callerSeat);
    const bidder = host.at(reveal.bidderSeat);
    const { bid, actualCount } = reveal;
    const spot = reveal.callType === 'spot_on';
    const seats = Object.keys(reveal.allDice).map(Number);
    host.log('call', caller, `${reveal.callType} on ${bid.quantity}x${bid.face}`);
    this.plate(bid);
    host.lookFar();
    host.say(
      caller === 0
        ? spot ? this.t('你喊正好', 'You call spot on') : this.t(`你对${host.nameOf(bid.seat)}开盅`, `You call ${host.nameOf(bid.seat)}`)
        : spot ? this.t(`${host.nameOf(reveal.callerSeat)} 喊正好`, `${host.nameOf(reveal.callerSeat)} calls spot on`) : this.t(`${host.nameOf(reveal.callerSeat)} 对${bidder === 0 ? '你' : host.nameOf(bid.seat)}开盅`, `${host.nameOf(reveal.callerSeat)} calls ${bidder === 0 ? 'you' : host.nameOf(bid.seat)}`),
      2,
    );
    if (spot) table.act(caller, 'knock');
    else table.act(caller, 'slam', bidder);

    // every cup comes off
    const LIFT = 0.55;
    for (const seat of seats) {
      const k = host.at(seat);
      table.after(LIFT + (k === caller ? 0.25 : Math.random() * 0.2), () => {
        const set = table.diceSets[k];
        if (set.values.join() !== reveal.allDice[seat].join()) set.set(reveal.allDice[seat]);
        table.act(k, 'lift');
      });
    }
    // (the view takes in the dice of the whole table, from the player's own to those across)
    table.after(LIFT + 0.2, () => {
      const pitch = (k: number): number => {
        const to = table.diceSets[k].trayHome.position.clone().sub(table.eye);
        return Math.atan2(-to.y, Math.hypot(to.x, to.z));
      };
      const [low, high] = [pitch(0), pitch(2)];
      const middle = (low + high) / 2;
      host.lookNear(new THREE.Vector3(0, -Math.sin(middle), Math.cos(middle)).add(table.eye), THREE.MathUtils.radToDeg(low - high) + 21);
    });

    // counted one by one, round the table; the plate counts along
    const COUNT = LIFT + 0.95;
    const found: { k: number; i: number }[] = [];
    for (const k of [1, 2, 3, 0]) {
      const seat = seats.find((other) => host.at(other) === k);
      if (seat === undefined) continue;
      reveal.allDice[seat].forEach((value, i) => (value === bid.face || (value === 1 && bid.face !== 1)) && found.push({ k, i }));
    }
    const each = Math.min(0.17, 1.1 / Math.max(1, found.length));
    const plateOf = (count: number, note: string, tone: 'plain' | 'alert' = 'plain'): void => table.plate({ number: String(count), unit: this.t(`个`, '×'), face: bid.face, note, tone });
    const asked = this.t(`叫的是 ${bid.quantity} 个`, `the bid was ${bid.quantity}`);
    table.after(COUNT, () => {
      for (const seat of seats) for (let i = 0; i < DICE_COUNT; i += 1) table.diceSets[host.at(seat)].mark(i, 'dim');
      plateOf(0, asked);
    });
    found.forEach(({ k, i }, n) => {
      table.after(COUNT + 0.15 + n * each, () => {
        table.diceSets[k].mark(i, 'lit');
        table.diceSets[k].hop(i);
        // (it lands)
        table.after(0.22, () => table.touched?.('die', table.diceSets[k].trayHome.position, k));
        plateOf(n + 1, asked);
      });
    });

    // the verdict, on the plate and in one line
    const VERDICT = COUNT + 0.25 + found.length * each;
    const who = (seat: number): string => (host.at(seat) === 0 ? this.t('你', 'you') : host.nameOf(seat));
    const drinker = reveal.punishedSeats[0];
    const words = spot
      ? actualCount === bid.quantity
        ? this.t(`正好 ${actualCount} 个！除了${who(reveal.callerSeat)}，其他人各喝一罐`, `Exactly ${actualCount}: everyone drinks but ${who(reveal.callerSeat)}`)
        : this.t(`共 ${actualCount} 个，不是正好，${who(reveal.callerSeat)}喝一罐`, `${actualCount} in all, not spot on: ${who(reveal.callerSeat)} drink${caller === 0 ? '' : 's'}`)
      : actualCount >= bid.quantity
        ? this.t(`共 ${actualCount} 个，开盅失败，${who(drinker)}喝一罐`, `${actualCount} in all, a wrong call: ${who(drinker)} drink${host.at(drinker) === 0 ? '' : 's'}`)
        : this.t(`只有 ${actualCount} 个，开盅成功，${who(bid.seat)}喝一罐`, `Only ${actualCount}: ${who(bid.seat)} lied and drink${bidder === 0 ? '' : 's'}`);
    tableTalk.hold('count', VERDICT * 1000 + 300); // (nobody talks into the count)
    table.after(VERDICT, () => {
      plateOf(actualCount, asked, actualCount >= bid.quantity ? 'plain' : 'alert');
      host.say(words, 3.4);
      host.dip();
      host.log('count', drinker === undefined ? -1 : host.at(drinker), `${actualCount} of ${bid.quantity}x${bid.face}`);
      // (whoever drinks looks at whoever brought it on)
      for (const seat of reveal.punishedSeats) if (host.at(seat) !== 0) table.performers[host.at(seat)].notice(table.eyesAt[host.at(seat === reveal.callerSeat ? bid.seat : reveal.callerSeat)], 1);
    });

    // the cups go back, and whoever it falls on drinks
    const BACK = VERDICT + 0.55;
    for (const seat of seats) table.after(BACK + (reveal.punishedSeats.includes(seat) ? 0 : Math.random() * 0.15), () => table.act(host.at(seat), 'cover'));
    const punished = reveal.punishedSeats.map((seat) => ({ seat, k: host.at(seat), out: (this.state?.seats.find((other) => other.seat === seat)?.energyDrinks ?? 0) >= DICE_MAX_DRINKS }));
    const DRINK = BACK + 0.5;
    const other = punished.find(({ k }) => k !== 0);
    table.after(BACK + 0.1, () => {
      host.lookFar();
      if (other) host.turnTo(other.k, 0.5);
    });
    let ends = DRINK;
    punished.forEach(({ seat, k, out }, i) => {
      const at = DRINK + 0.2 + i * 0.12;
      table.after(at, () => {
        // (the hand is off the cup by now, or `drink` puts it back first)
        table.act(k, 'drink');
        host.log('drink', k, out ? 'out' : '');
        if (k === 0) host.tipHead(2.6);
      });
      table.after(at + 1.6, () => {
        this.cans[seat] = Math.min(DICE_MAX_DRINKS, (this.cans[seat] ?? 0) + 1);
        if (out) host.say(k === 0 ? this.t('你喝到第 2 罐，今晚加班', 'Your second can: you stay tonight') : this.t(`${host.nameOf(seat)} 喝到第 2 罐，今晚加班`, `${host.nameOf(seat)}: the second can, staying tonight`), 3.4);
        else if (punished.length === 1) host.say(k === 0 ? this.t('你喝了 1 罐，再喝 1 罐就加班', 'One can down. One more and you stay') : this.t(`${host.nameOf(seat)} 喝了 1 罐，再喝 1 罐就加班`, `${host.nameOf(seat)}: one can down, one more and they stay`), 2.4);
      });
      this.drinkingUntil[k] = host.now() + at + 4.6;
      if (out) {
        table.after(at + 4.3, () => {
          table.diceSets[k].set([]);
          table.act(k, 'lose');
          this.gone[seat] = true;
          host.out(k);
          if (k === 0) host.sinkBack();
        });
      }
      // (the can goes back while the next round begins; whoever is out has no part in it, their loss plays beside it)
      ends = Math.max(ends, at + 2.1);
      if (out) this.lostAt = Math.max(this.lostAt, host.now() + at + 5.2);
    });
    if (other) table.after(ends + (punished.some(({ out }) => out) ? 1.2 : 0.2), () => host.turnBack(other.k));
    return ends;
  }

  private showEnd(winner: number | null): number {
    const { host } = this;
    const k = winner === null ? -1 : host.at(winner);
    // (the last one to go down has the picture first)
    const wait = Math.max(0.5, this.lostAt + 0.8 - host.now());
    host.table.after(wait, () => {
      host.log('end', k);
      host.ended();
      if (k >= 0) {
        host.table.act(k, 'win');
        host.turnTo(k, 0.5);
      }
    });
    return wait + 1;
  }
}
