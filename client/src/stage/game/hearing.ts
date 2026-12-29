import * as THREE from 'three';
import { foley, type Place, type SoundName } from '../../audio/foley.ts';
import { voices } from '../../audio/voices.ts';
import { tableTalk } from '../../talk/tableTalk.ts';
import type { Stage } from '../Stage.ts';
import type { Table } from '../Table.ts';

const TO = new THREE.Vector3();
/** The wall clock starts at 23:52 (room/content.ts). */
const MIDNIGHT = 8 * 60;

/**
 * The player's ears at the table: what touches what is heard from where it lies, a voice from its owner's mouth, both as the
 * view is turned now; and the mouth goes with the voice.
 */
export class Hearing {
  private late = -1;
  private second = 0;

  constructor(
    private readonly stage: Stage,
    private readonly table: Table,
    /** a match is on (behind the menus the same people sit there and are not heard) */
    private readonly on: () => boolean,
  ) {
    table.touched = (what, at, seat, way) => {
      if (!this.on()) return;
      foley.play(what, this.place(at, seat === 0), way);
      // (nobody talks over the hand on the table and the cards that turn over after it)
      if (what === 'slam') tableTalk.hold('reveal', 1500);
      else if (what === 'turned') tableTalk.hold('reveal', 300);
    };
  }

  /** From where a sound at `at` comes. The player's own hands are near and in the middle. */
  place(at: THREE.Vector3, own = false): Place {
    if (own) return { pan: 0, gain: 1, wet: 0.04 };
    const far = TO.copy(at).sub(this.table.eye).length();
    return { pan: this.side(TO) * 0.85, gain: Math.min(1, (0.62 / Math.max(far, 0.3)) ** 0.8), wet: 0.03 + far * 0.07 };
  }

  /** Everything the interface or the room does rather than somebody at the table (`way`: how hard, how long). */
  play(what: SoundName, seat = 0, way?: { hard?: number; seconds?: number }): void {
    if (this.on()) foley.play(what, seat > 0 ? this.place(this.table.eyesAt[seat]) : undefined, way);
  }

  /** A voice: people across are a little softer and have more of the room round them. */
  voice(k: number): Place {
    const far = TO.copy(this.table.eyesAt[k]).sub(this.table.eye).length();
    return { pan: this.side(TO), gain: Math.min(1, (1.25 / Math.max(far, 0.6)) ** 1.5), wet: 0.03 + Math.max(0, far - 1) * 0.08 };
  }

  /** How far to the right of the view something is (-1 to 1), as it is turned now. */
  private side(to: THREE.Vector3): number {
    const { yaw } = this.stage.look;
    const flat = Math.hypot(to.x, to.z);
    return flat < 0.05 ? 0 : (-to.x * Math.cos(yaw) + to.z * Math.sin(yaw)) / flat;
  }

  /** Every frame. `seatOf`: who sits where at this table; `left`: the seconds the player has left where they decide, or null. */
  frame(dt: number, seatOf: (seat: number) => number, left: number | null): void {
    const spoken = voices.frame();
    this.table.puppets.forEach((puppet, k) => {
      if (!spoken || seatOf(spoken.seat) !== k) {
        puppet.speech *= Math.exp(-18 * dt);
        if (puppet.speech < 0.01) puppet.speech = 0;
        return;
      }
      puppet.speech += (spoken.loud - puppet.speech) * (1 - Math.exp(-(spoken.loud > puppet.speech ? 45 : 22) * dt));
    });
    // the player's last seconds, one by one
    const whole = left === null ? 0 : Math.ceil(left);
    if (whole !== this.second && whole > 0 && whole <= 5 && this.second === whole + 1) foley.play('second', undefined, { hard: whole <= 2 ? 1.5 : 1 });
    this.second = whole;
    // the clock on the wall goes to 00:00: somewhere a time switch goes over
    const late = this.stage.clock - MIDNIGHT;
    if (late >= 0 && this.late < 0 && late < 1) foley.play('midnight', { pan: 0.35, gain: 0.8, wet: 0.45 });
    this.late = late;
  }
}
