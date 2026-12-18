import type { AiDifficulty } from './constants.ts';
import type { TableEngineState } from './gameEngine.ts';
import type { PoseGesture, SeatPoseFrame } from './protocol.ts';

export const POSE_YAW_MIN = -1.35;
export const POSE_YAW_MAX = 1.35;
export const POSE_PITCH_MIN = -0.65;
export const POSE_PITCH_MAX = 0.55;
export const POSE_LEAN_MIN = -0.25;
export const POSE_LEAN_MAX = 0.45;

export const POSE_GESTURES: readonly PoseGesture[] = [
  'none',
  'nod',
  'shake',
  'stare',
  'shrug',
  'taunt',
] as const;

export type BotPoseEvent =
  | 'after_play'
  | 'under_scrutiny'
  | 'deciding_turn'
  | 'pre_call_liar'
  | 'stared_at'
  | 'idle_scan';

export interface BotPoseContext {
  botSeat: number;
  difficulty: AiDifficulty;
  event: BotPoseEvent;
  isBluff: boolean;
  hasTrapCard: boolean;
  targetSeat: number | null;
  starerSeat?: number | null;
  dangerRatio: number; // 0..1
}

export interface BotPsychInspection {
  isBluff: boolean;
  hasTrapCard: boolean;
  dangerRatio: number;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(min, Math.min(max, val));
}

function round3(val: number): number {
  return Math.round(val * 1000) / 1000;
}

function jitter(amplitude: number): number {
  return (Math.random() * 2 - 1) * amplitude;
}

export function isValidPoseGesture(raw: unknown): raw is PoseGesture {
  return typeof raw === 'string' && (POSE_GESTURES as readonly string[]).includes(raw);
}

export function clampPoseYaw(yaw: number): number {
  return round3(clamp(yaw, POSE_YAW_MIN, POSE_YAW_MAX));
}

export function clampPosePitch(pitch: number): number {
  return round3(clamp(pitch, POSE_PITCH_MIN, POSE_PITCH_MAX));
}

export function clampPoseLean(lean: number): number {
  return round3(clamp(lean, POSE_LEAN_MIN, POSE_LEAN_MAX));
}

export function sanitizeIncomingPose(
  seat: number,
  raw: {
    yaw?: unknown;
    pitch?: unknown;
    lean?: unknown;
    gesture?: unknown;
    lookAtSeat?: unknown;
  },
  seatCount = 4,
  ts = Date.now(),
): SeatPoseFrame {
  const yawNum = typeof raw.yaw === 'number' ? raw.yaw : Number(raw.yaw ?? 0);
  const pitchNum = typeof raw.pitch === 'number' ? raw.pitch : Number(raw.pitch ?? 0);
  const leanNum = typeof raw.lean === 'number' ? raw.lean : Number(raw.lean ?? 0);

  const yaw = clampPoseYaw(Number.isFinite(yawNum) ? yawNum : 0);
  const pitch = clampPosePitch(Number.isFinite(pitchNum) ? pitchNum : 0);
  const lean = clampPoseLean(Number.isFinite(leanNum) ? leanNum : 0);
  const gesture: PoseGesture = isValidPoseGesture(raw.gesture) ? raw.gesture : 'none';

  let lookAtSeat: number | null = null;
  if (raw.lookAtSeat !== null && raw.lookAtSeat !== undefined) {
    const n = Number(raw.lookAtSeat);
    const maxSeats = Math.max(4, seatCount);
    if (Number.isInteger(n) && n >= 0 && n < maxSeats && n !== seat) {
      lookAtSeat = n;
    }
  }

  return {
    seat,
    yaw,
    pitch,
    lean,
    gesture,
    lookAtSeat,
    ts,
  };
}

/**
 * Computes horizontal head yaw (in radians) for `fromSeat` to look toward `toSeat`
 * around the 4-seat clockwise table:
 *   rel === 1 (clockwise neighbor, local left): +0.82 rad
 *   rel === 2 (directly across the table):       0.00 rad
 *   rel === 3 (counter-clockwise, local right): -0.82 rad
 */
export function seatRelativeLookYaw(fromSeat: number, toSeat: number | null | undefined): number {
  if (toSeat === null || toSeat === undefined || toSeat === fromSeat) return 0;
  const rel = ((toSeat - fromSeat) % 4 + 4) % 4;
  if (rel === 1) return 0.82;
  if (rel === 3) return -0.82;
  return 0;
}

function avertYawFrom(fromSeat: number, avoidSeat: number | null | undefined): number {
  const baseMag = 0.96 + Math.random() * 0.22;
  if (avoidSeat === null || avoidSeat === undefined || avoidSeat === fromSeat) {
    return (Math.random() < 0.5 ? -1 : 1) * baseMag;
  }
  const toward = seatRelativeLookYaw(fromSeat, avoidSeat);
  if (toward > 0.1) return -baseMag;
  if (toward < -0.1) return baseMag;
  return (Math.random() < 0.5 ? -1 : 1) * baseMag;
}

/**
 * Authoritatively inspects hidden server-side cards/dice for `botSeat` so the AI
 * Psychological Behavior Tree reflects true bluffs and DEVIL/MASTER traps without
 * ever leaking private card/dice arrays to any client.
 */
export function inspectBotSeatPsychState(
  state: TableEngineState,
  botSeat: number,
): BotPsychInspection {
  const seat = state.seats[botSeat];
  if (!seat) {
    return { isBluff: false, hasTrapCard: false, dangerRatio: 0 };
  }

  if (state.gameMode === 'dice') {
    const dangerRatio = clamp(seat.energyDrinks / 2, 0, 1);
    let isBluff = false;
    if (state.currentBid && state.currentBid.seat === botSeat) {
      const bid = state.currentBid;
      const ownMatches = seat.dice.filter((d) => d === bid.face || d === 1).length;
      const otherDiceCount = state.seats
        .filter((s) => s.alive && s.seat !== botSeat)
        .reduce((acc, s) => acc + s.dice.length, 0);
      const matchProb = bid.face === 1 ? 1 / 6 : 1 / 3;
      const expectedTotal = ownMatches + otherDiceCount * matchProb;
      isBluff = ownMatches === 0 || bid.quantity > expectedTotal + 0.35;
    } else if (state.currentBid) {
      const face = state.currentBid.face;
      const ownMatches = seat.dice.filter((d) => d === face || d === 1).length;
      isBluff = seat.dice.length > 0 && ownMatches === 0;
    }
    return { isBluff, hasTrapCard: false, dangerRatio };
  }

  const dangerRatio = clamp(seat.checkedApps.length / 6, 0, 1);
  if (state.lastPlay && state.lastPlay.seat === botSeat) {
    const cards = state.lastPlay.cards;
    const hasTrapCard = cards.includes('DEVIL') || cards.includes('MASTER');
    const hasChaos = cards.includes('CHAOS');
    const isBluff =
      !hasTrapCard &&
      !hasChaos &&
      cards.some((c) => c !== state.targetCard && c !== 'JOKER');
    return { isBluff, hasTrapCard, dangerRatio };
  }

  const hasTrapCard = seat.hand.includes('DEVIL') || seat.hand.includes('MASTER');
  const hasPlayableTruth = seat.hand.some(
    (c) => c === state.targetCard || c === 'JOKER' || c === 'CHAOS',
  );
  const isBluff = seat.hand.length > 0 && !hasPlayableTruth && !hasTrapCard;
  return { isBluff, hasTrapCard, dangerRatio };
}

/**
 * Evaluates the 4-Difficulty Semi-Random AI Psychological Behavior Tree:
 *  - Lv.1 (0, 呆萌实习生): ~82% leaky micro-expression tells (averts gaze & flinches when lying; nods eagerly when honest).
 *  - Lv.2 (1, 普通社畜): ~52% leaky gaze-drift when lying, ~15% composed bluffing, ~33% neutral table scan.
 *  - Lv.3 (2, 老油条组长): Reverse-tell baiting on DEVIL/MASTER traps (65% fake Lv.1 guilty tell) + aggressive forward stare intimidation.
 *  - Lv.4 (3, 职场老狐狸总监): Executive counter-intelligence (instant dominance counter-stare when stared at; 45% ice-cold poker scan, 35% reverse-psychology manipulation, 20% dominance pressure).
 */
export function evaluateBotPoseBT(ctx: BotPoseContext): Omit<SeatPoseFrame, 'ts'> {
  const { botSeat, difficulty, event, isBluff, hasTrapCard } = ctx;
  const danger = clamp(ctx.dangerRatio, 0, 1);
  const focusTarget =
    ctx.targetSeat !== null && ctx.targetSeat !== undefined && ctx.targetSeat !== botSeat
      ? ctx.targetSeat
      : null;
  const starer =
    ctx.starerSeat !== null && ctx.starerSeat !== undefined && ctx.starerSeat !== botSeat
      ? ctx.starerSeat
      : focusTarget;

  let yaw = 0;
  let pitch = 0;
  let lean = 0;
  let gesture: PoseGesture = 'none';
  let lookAtSeat: number | null = null;

  const r = Math.random();

  if (difficulty === 0) {
    // Lv.1 (呆萌实习生 / Intern): High leaky tells
    if (event === 'stared_at') {
      if (isBluff) {
        if (r < 0.85) {
          yaw = avertYawFrom(botSeat, starer);
          pitch = -0.36 - 0.08 * danger;
          lean = -0.18;
          gesture = 'shake';
          lookAtSeat = null;
        } else {
          yaw = jitter(0.12);
          pitch = -0.32;
          lean = -0.1;
          gesture = 'shrug';
          lookAtSeat = null;
        }
      } else {
        lookAtSeat = starer;
        yaw = seatRelativeLookYaw(botSeat, starer) + jitter(0.05);
        pitch = 0.05;
        lean = 0.24;
        gesture = 'nod';
      }
    } else if (event === 'after_play' || event === 'under_scrutiny') {
      if (isBluff) {
        if (r < 0.82) {
          yaw = avertYawFrom(botSeat, focusTarget);
          pitch = -0.34 - 0.08 * danger;
          lean = -0.15;
          gesture = Math.random() < 0.55 ? 'shake' : 'shrug';
          lookAtSeat = null;
        } else {
          yaw = jitter(0.14);
          pitch = -0.18;
          lean = -0.04;
          gesture = 'none';
          lookAtSeat = null;
        }
      } else {
        lookAtSeat = focusTarget;
        yaw = seatRelativeLookYaw(botSeat, focusTarget) + jitter(0.05);
        pitch = 0.04;
        lean = 0.22;
        gesture = 'nod';
      }
    } else if (event === 'pre_call_liar') {
      lookAtSeat = focusTarget;
      yaw = seatRelativeLookYaw(botSeat, focusTarget);
      pitch = 0.02;
      lean = 0.28;
      gesture = 'shake';
    } else {
      yaw = jitter(0.38);
      pitch = -0.24 - 0.1 * danger;
      lean = -0.06;
      gesture = isBluff && r < 0.45 ? 'shrug' : 'none';
      lookAtSeat = null;
    }
  } else if (difficulty === 1) {
    // Lv.2 (普通社畜 / Regular): 52% leaky tells, 15% bluff composure, 33% table center
    if (event === 'stared_at') {
      if (isBluff && r < 0.52) {
        yaw = avertYawFrom(botSeat, starer) * 0.55;
        pitch = -0.22 - 0.06 * danger;
        lean = -0.08;
        gesture = Math.random() < 0.45 ? 'shrug' : 'none';
        lookAtSeat = null;
      } else if (r < 0.78) {
        lookAtSeat = starer;
        yaw = seatRelativeLookYaw(botSeat, starer) + jitter(0.06);
        pitch = -0.03;
        lean = 0.06;
        gesture = Math.random() < 0.35 ? 'shrug' : 'none';
      } else {
        yaw = jitter(0.18);
        pitch = -0.18;
        lean = 0;
        gesture = 'none';
        lookAtSeat = null;
      }
    } else if (event === 'after_play' || event === 'under_scrutiny') {
      if (isBluff) {
        if (r < 0.52) {
          yaw = avertYawFrom(botSeat, focusTarget) * 0.52;
          pitch = -0.18 - 0.06 * danger;
          lean = -0.06;
          gesture = Math.random() < 0.4 ? 'shrug' : 'none';
          lookAtSeat = null;
        } else if (r < 0.67) {
          lookAtSeat = focusTarget;
          yaw = seatRelativeLookYaw(botSeat, focusTarget) + jitter(0.05);
          pitch = 0.01;
          lean = 0.1;
          gesture = 'nod';
        } else {
          yaw = jitter(0.14);
          pitch = -0.22;
          lean = 0;
          gesture = 'none';
          lookAtSeat = null;
        }
      } else if (r < 0.58) {
        lookAtSeat = focusTarget;
        yaw = seatRelativeLookYaw(botSeat, focusTarget) + jitter(0.05);
        pitch = -0.02;
        lean = 0.12;
        gesture = Math.random() < 0.45 ? 'nod' : 'none';
      } else {
        yaw = jitter(0.14);
        pitch = -0.2;
        lean = 0.02;
        gesture = 'none';
        lookAtSeat = null;
      }
    } else if (event === 'pre_call_liar') {
      lookAtSeat = focusTarget;
      yaw = seatRelativeLookYaw(botSeat, focusTarget);
      pitch = 0;
      lean = 0.24;
      gesture = 'shake';
    } else {
      lookAtSeat = r < 0.35 ? focusTarget : null;
      yaw = lookAtSeat !== null ? seatRelativeLookYaw(botSeat, lookAtSeat) + jitter(0.06) : jitter(0.25);
      pitch = -0.16 - 0.06 * danger;
      lean = 0.02;
      gesture = 'none';
    }
  } else if (difficulty === 2) {
    // Lv.3 (老油条组长 / Senior Lead): Reverse-tell DEVIL/MASTER baiting + aggressive stare intimidation
    const trapBaitEvent =
      event === 'after_play' || event === 'under_scrutiny' || event === 'stared_at';
    if (hasTrapCard && trapBaitEvent && r < 0.65) {
      // Deliberately fake a Lv.1 guilty tell to bait opponents into calling LIAR on DEVIL/MASTER!
      yaw = avertYawFrom(botSeat, starer ?? focusTarget) * 0.96;
      pitch = -0.3;
      lean = -0.12;
      gesture = Math.random() < 0.65 ? 'shake' : 'shrug';
      lookAtSeat = null;
    } else if (event === 'pre_call_liar') {
      lookAtSeat = focusTarget;
      yaw = seatRelativeLookYaw(botSeat, focusTarget);
      pitch = -0.03;
      lean = 0.36;
      gesture = r < 0.55 ? 'stare' : 'shake';
    } else if (trapBaitEvent) {
      const target = event === 'stared_at' ? starer : focusTarget;
      if (r < 0.6) {
        // Aggressive forward intimidation stare (masks both bluffs and truths)
        lookAtSeat = target;
        yaw = seatRelativeLookYaw(botSeat, target);
        pitch = -0.04;
        lean = 0.38;
        gesture = 'stare';
      } else {
        lookAtSeat = target;
        yaw = seatRelativeLookYaw(botSeat, target) + jitter(0.05);
        pitch = -0.08;
        lean = 0.12;
        gesture = Math.random() < 0.3 ? 'nod' : 'none';
      }
    } else {
      lookAtSeat = focusTarget;
      yaw = seatRelativeLookYaw(botSeat, focusTarget) + jitter(0.08);
      pitch = -0.08;
      lean = 0.14;
      gesture = 'none';
    }
  } else {
    // Lv.4 (职场老狐狸总监 / Ruthless Director): Anti-recon micro-expression master
    if (event === 'stared_at') {
      // Immediate Dominance Counter-Stare back at the human starer
      lookAtSeat = starer;
      yaw = seatRelativeLookYaw(botSeat, starer);
      pitch = 0.04;
      lean = 0.42;
      gesture = r < 0.58 ? 'taunt' : 'nod';
    } else if (event === 'pre_call_liar') {
      lookAtSeat = focusTarget;
      yaw = seatRelativeLookYaw(botSeat, focusTarget);
      pitch = 0.02;
      lean = 0.35;
      gesture = r < 0.5 ? 'shake' : 'taunt';
    } else if (r < 0.45) {
      // 45% Ice-Cold Poker Scan: zero readable tell
      lookAtSeat = Math.random() < 0.5 ? focusTarget : null;
      yaw = lookAtSeat !== null ? seatRelativeLookYaw(botSeat, lookAtSeat) : jitter(0.12);
      pitch = -0.05;
      lean = 0.08;
      gesture = 'none';
    } else if (r < 0.8) {
      // 35% Reverse-Psychology Manipulation:
      // Confident warm nod when bluffing; hesitant shrug + look-away when holding truth or trap!
      if (isBluff && !hasTrapCard) {
        lookAtSeat = focusTarget;
        yaw = seatRelativeLookYaw(botSeat, focusTarget);
        pitch = 0.03;
        lean = 0.21;
        gesture = 'nod';
      } else {
        yaw = avertYawFrom(botSeat, focusTarget) * 0.62;
        pitch = -0.22;
        lean = -0.08;
        gesture = 'shrug';
        lookAtSeat = null;
      }
    } else {
      // 20% Dominance Pressure: deep executive lean + stare/taunt
      lookAtSeat = focusTarget;
      yaw = seatRelativeLookYaw(botSeat, focusTarget);
      pitch = -0.02;
      lean = 0.4;
      gesture = Math.random() < 0.5 ? 'stare' : 'taunt';
    }
  }

  return {
    seat: botSeat,
    yaw: clampPoseYaw(yaw),
    pitch: clampPosePitch(pitch),
    lean: clampPoseLean(lean),
    gesture,
    lookAtSeat,
  };
}
