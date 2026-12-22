import * as THREE from 'three';
import type { RoomClientMsg, SeatPoseFrame } from '../../../../shared/protocol.ts';
import type { Table } from '../Table.ts';

type Pose = Extract<RoomClientMsg, { t: 'pose' }>;

/** A person who has laid their cards down sits back a little: that is how the others' pages know it (a pose has no word for cards). */
const CARDS_DOWN = -0.12;
/** the limits of a pose on its way (radians) */
const YAW = 1.35;
const PITCH: [number, number] = [-0.65, 0.55];
/** how far the view has to go round before it is somebody who is looked at, and how near to them it has to come */
const TURNED = 0.3;
const NEAR = 0.32;
/** (a pose counts pitch upwards: below this they look at what is in front of them) */
const DOWN = -0.46;

interface Seen {
  yaw: number;
  pitch: number;
  up: boolean;
}

/**
 * What people at other screens do between their moves: where they look, and whether they hold their cards. The player's own goes
 * out as a pose whenever it has changed, a few times a second at most; the others' turns the heads and moves the cards here.
 * (What the AI players do between theirs comes from the server, act by act.)
 */
export class Others {
  private sent: Pose | null = null;
  private sentAt = -9;
  private readonly seen: Record<number, Seen> = {};
  private readonly movedAt: Record<number, number> = {};
  private readonly at = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  /** for each seat of the table: the point in front of them that somebody who is not there stares at, and a point in the room they look at */
  private readonly spots = [0, 1, 2, 3].map(() => ({ blank: new THREE.Vector3(), far: new THREE.Vector3() }));

  /** Another match: nobody has done anything yet. */
  reset(): void {
    this.sent = null;
    for (const seat of Object.keys(this.seen)) delete this.seen[Number(seat)];
  }

  /**
   * The player's own head and cards, every frame. `chosen`: the view is where the player has turned it, not where the match has;
   * only then is somebody told that they are being looked at (an AI player looks back). `seatOf`: the match's seat of one of the table's.
   */
  tell(now: number, table: Table, view: { yaw: number; pitch: number }, up: boolean, chosen: boolean, seatOf: (k: number) => number, send: (pose: Pose) => void): void {
    const on = chosen && Math.abs(view.yaw) > TURNED ? this.person(table, 0, view.yaw, -view.pitch) : null;
    const pose: Pose = {
      t: 'pose',
      yaw: round(THREE.MathUtils.clamp(view.yaw, -YAW, YAW)),
      pitch: round(THREE.MathUtils.clamp(-view.pitch, ...PITCH)),
      lean: up ? 0 : CARDS_DOWN,
      gesture: 'none',
      lookAtSeat: on === null ? null : seatOf(on),
    };
    const { sent } = this;
    if (sent) {
      if (now - this.sentAt < 0.3) return;
      if (sent.lean === pose.lean && sent.lookAtSeat === pose.lookAtSeat && Math.abs(sent.yaw - pose.yaw) < 0.1 && Math.abs(sent.pitch - pose.pitch) < 0.1) return;
    }
    this.sent = pose;
    this.sentAt = now;
    send(pose);
  }

  /** What has come from somebody's page (a seat of the match). A gesture has a head of its own, and nothing about the cards. */
  hear(frame: SeatPoseFrame): void {
    if (frame.gesture !== 'none') return;
    this.seen[frame.seat] = { yaw: frame.yaw, pitch: frame.pitch, up: frame.lean > CARDS_DOWN / 2 };
  }

  /** Whether they hold their cards, as far as is known (somebody at an old page never says). */
  holds(seat: number): boolean {
    return this.seen[seat]?.up !== false;
  }

  /** Every frame, for a person at seat `k` of the table: `gone` if their page is not there, `cards` while they can have some in the hand. */
  show(now: number, table: Table, k: number, seat: number, gone: boolean, cards: boolean): void {
    const performer = table.performers[k];
    const seen = this.seen[seat];
    if (gone) {
      const { blank } = this.spots[k];
      performer.attend(table.characters[k].root.localToWorld(blank.set(0.02, 0.76, 0.52)));
      return;
    }
    performer.attend(seen ? this.aim(table, k, seen) : null);
    if (!seen || !cards || performer.holdingCards === seen.up || performer.engaged || performer.acting || table.playing(k)) return;
    const fan = table.fans[k];
    if (fan.moving || !fan.cards.length || now - (this.movedAt[k] ?? -9) < 0.9) return;
    this.movedAt[k] = now;
    table.act(k, seen.up ? 'raise' : 'lower');
  }

  /** What somebody looks at: a person's eyes, their own cards, a place in the room; null while they face the table as anybody does. */
  private aim(table: Table, k: number, { yaw, pitch, up }: Seen): THREE.Vector3 | 'cards' | null {
    if (pitch < DOWN) return up ? 'cards' : null;
    if (Math.abs(yaw) < TURNED) return null;
    // (at their own screen everybody sits in the first seat, and the others stand round them as they do round the player)
    const on = this.person(table, 0, yaw, pitch);
    if (on !== null) return table.eyesAt[(k + on) % 4];
    const { far } = this.spots[k];
    return far.copy(this.way(table, k, yaw, pitch)).multiplyScalar(1.6).add(table.eyesAt[k]);
  }

  /** Who is in the direction that somebody looks in (null: nobody). */
  private person(table: Table, k: number, yaw: number, pitch: number): number | null {
    const way = this.way(table, k, yaw, pitch);
    let best: { j: number; far: number } | null = null;
    table.eyesAt.forEach((eyes, j) => {
      if (j === k) return;
      const far = this.to.copy(eyes).sub(table.eyesAt[k]).angleTo(way);
      if (far < NEAR && (!best || far < best.far)) best = { j, far };
    });
    return (best as { j: number } | null)?.j ?? null;
  }

  private way(table: Table, k: number, yaw: number, pitch: number): THREE.Vector3 {
    const cos = Math.cos(pitch);
    return this.at.set(Math.sin(yaw) * cos, Math.sin(pitch), Math.cos(yaw) * cos).transformDirection(table.characters[k].root.matrixWorld);
  }
}

const round = (value: number): number => Math.round(value * 1000) / 1000;
