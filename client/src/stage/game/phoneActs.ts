import type { WorkAppId } from '../../../../shared/constants.ts';
import type { PhoneScreen } from './phoneScreen.ts';

/** From the switch on: the picture tears, then there is no service, then the screen is dark (seconds). */
const TORN = 0.5;
const GONE = 1.32;
/** how often the torn picture changes, and the ring round the caller (per second) */
const TEARS = 14;
const RINGS = 3.4;

/**
 * What the phones show while something of the item mode is done to them: a jammer (the picture tears into noise, no service,
 * dark), and the boss's call (his name while it rings, then the red dots, of which some go out).
 */
export class PhoneActs {
  private jammed: { k: number; at: number; checked: readonly WorkAppId[] } | null = null;
  private call: { k: number; at: number; on: boolean; before: WorkAppId[]; gone: WorkAppId[]; next: number; going: { app: WorkAppId; until: number } | null; dots: boolean } | null = null;

  constructor(private readonly screens: readonly (PhoneScreen | undefined)[]) {}

  jam(k: number, checked: readonly WorkAppId[], clock: number): void {
    this.jammed = { k, at: clock, checked };
  }

  /** A call is about to come: `before` is what was read already, `gone` what the boss deals with. */
  expect(k: number, before: readonly WorkAppId[], gone: readonly WorkAppId[]): void {
    this.call = { k, at: 0, on: false, before: [...before], gone: [...gone], next: 0, going: null, dots: false };
  }

  ring(clock: number): void {
    if (this.call) Object.assign(this.call, { at: clock, on: true });
  }

  /** The phone comes down from the ear: the dots are shown, all of them still. */
  dots(): void {
    if (this.call) this.call.dots = true;
  }

  /** One more of them goes out. */
  strike(clock: number): void {
    const { call } = this;
    const app = call?.gone[call.next];
    if (!call || !app) return;
    if (call.going) call.before.push(call.going.app);
    call.next += 1;
    call.going = { app, until: clock + 0.16 };
  }

  /** How many red dots a seat still shows that are gone by now (0: nothing is held back). */
  held(k: number): number {
    return this.call?.k === k ? this.call.gone.length - this.call.next : 0;
  }

  /** Whether the screen of seat `k` is taken by a jammer or a call. */
  busy(k: number): boolean {
    return this.jammed?.k === k || this.call?.k === k;
  }

  /** The phone lies on the table again, or somebody else has a use for it. */
  end(k: number): void {
    if (this.jammed?.k === k) this.jammed = null;
    if (this.call?.k === k) this.call = null;
  }

  update(clock: number): void {
    const { jammed, call } = this;
    if (jammed) {
      const t = clock - jammed.at;
      if (t >= 0) this.screens[jammed.k]?.show(t < TORN ? { kind: 'noise', checked: jammed.checked, step: Math.floor(t * TEARS) } : { kind: t < GONE ? 'none' : 'dark' });
    }
    if (call?.on) {
      if (call.going && clock >= call.going.until) {
        call.before.push(call.going.app);
        call.going = null;
      }
      this.screens[call.k]?.show(call.dots ? { kind: 'dots', checked: [...call.before], going: call.going?.app ?? null } : { kind: 'call', step: Math.floor((clock - call.at) * RINGS) });
    }
  }
}
