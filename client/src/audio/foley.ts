import { soundEngine } from './SoundEngine.ts';

/**
 * What is heard at the table and in the menus: things that touch, dry, dark and close, made on the spot (no files). Nobody hears
 * a melody here. Each is played at the moment of contact in the picture (`Table.touched`), from where it happens.
 * (`SoundEngine.ts` has the old look's sounds, and those of the item mode's things.)
 */

/** What a sound is made with: where it goes, when it begins, and noise to cut it from. */
interface Kit {
  ctx: BaseAudioContext;
  to: AudioNode;
  at: number;
  noise: AudioBuffer;
}
/** How it is this time: how hard (1: as usual), how long where that is not its own affair (seconds). */
interface Way {
  hard?: number;
  seconds?: number;
}

const any = (from: number, to: number): number => from + Math.random() * (to - from);

interface Hiss {
  type?: BiquadFilterType;
  from: number;
  to?: number;
  q?: number;
  gain: number;
  rise?: number;
}

/** Noise through a filter, and it dies away: a click, a rub, air. */
function hiss({ ctx, to: out, noise }: Kit, at: number, seconds: number, { type = 'bandpass', from, to = from, q = 1, gain, rise = 0.0008 }: Hiss): void {
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, at);
  if (to !== from) filter.frequency.exponentialRampToValueAtTime(to, at + seconds);
  const level = ctx.createGain();
  level.gain.setValueAtTime(0, at);
  level.gain.linearRampToValueAtTime(gain, at + rise);
  level.gain.exponentialRampToValueAtTime(gain * 0.002, at + Math.max(seconds, rise + 0.002));
  source.connect(filter).connect(level).connect(out);
  source.start(at, Math.random() * 1.4);
  source.stop(at + seconds + 0.02);
}

/** One tone of a body that was struck; `to`: where its pitch goes while it dies away. */
function ring({ ctx, to: out }: Kit, at: number, from: number, gain: number, seconds: number, to = from, rise = 0.001): void {
  const tone = ctx.createOscillator();
  tone.frequency.setValueAtTime(from, at);
  if (to !== from) tone.frequency.exponentialRampToValueAtTime(to, at + seconds);
  const level = ctx.createGain();
  level.gain.setValueAtTime(0, at);
  level.gain.linearRampToValueAtTime(gain, at + rise);
  level.gain.exponentialRampToValueAtTime(gain * 0.002, at + Math.max(seconds, rise + 0.002));
  tone.connect(level).connect(out);
  tone.start(at);
  tone.stop(at + seconds + 0.02);
}

/** Something that hums as long as it is on: a phone's motor, a door's magnet, the lamp's ballast. */
function drone({ ctx, to: out }: Kit, at: number, seconds: number, hz: number, through: number, gain: number, q = 1.6): void {
  const motor = ctx.createOscillator();
  motor.type = 'sawtooth';
  motor.frequency.setValueAtTime(hz * 0.86, at);
  motor.frequency.linearRampToValueAtTime(hz, at + 0.03);
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = through;
  filter.Q.value = q;
  const level = ctx.createGain();
  level.gain.setValueAtTime(0, at);
  level.gain.linearRampToValueAtTime(gain, at + 0.012);
  level.gain.setValueAtTime(gain, at + Math.max(0.013, seconds - 0.02));
  level.gain.linearRampToValueAtTime(0, at + seconds + 0.02);
  motor.connect(filter).connect(level).connect(out);
  motor.start(at);
  motor.stop(at + seconds + 0.04);
}

/** A phone that shakes on something hard: the motor, and what it chatters against. */
function shiver(kit: Kit, at: number, seconds: number, gain: number): void {
  drone(kit, at, seconds, 158, 320, gain, 1.2);
  drone(kit, at, seconds, 158, 1150, gain * 0.55, 2.2);
  hiss(kit, at, seconds + 0.02, { from: 2100, q: 1.4, gain: gain * 0.16, rise: 0.012 });
}

/** A switch that goes over somewhere in the wall. */
function relay(kit: Kit, at: number, gain: number): void {
  hiss(kit, at, 0.007, { from: 3000, q: 2.5, gain });
  ring(kit, at, 840, gain * 0.3, 0.012);
  ring(kit, at + 0.002, 210, gain * 0.4, 0.03, 150);
}

/** The floor goes. */
function sinking(kit: Kit): number {
  const { at } = kit;
  ring(kit, at, 74, 0.36, 1.25, 33, 0.012);
  ring(kit, at, 222, 0.27, 0.8, 104, 0.012);
  ring(kit, at, 341, 0.12, 0.5, 160, 0.012);
  hiss(kit, at, 0.05, { type: 'lowpass', from: 700, gain: 0.4 });
  hiss(kit, at + 0.02, 1.2, { type: 'lowpass', from: 700, to: 110, gain: 0.34, rise: 0.09 });
  return 1.3;
}

/** Every sound there is, by name; each says how long it is (seconds). */
const SOUNDS = {
  // ---- cards on glass
  /** a card, or a hand of them, slides over the glass */
  slide(kit: Kit, { hard = 1, seconds = 0.26 }: Way) {
    hiss(kit, kit.at, seconds, { from: 2300, to: 1500, q: 0.8, gain: 0.1 * hard, rise: seconds * 0.35 });
    hiss(kit, kit.at, seconds * 0.9, { from: 5200, q: 0.7, gain: 0.03 * hard, rise: seconds * 0.3 });
    return seconds;
  },
  /** and lies there */
  card(kit: Kit, { hard = 1 }: Way) {
    hiss(kit, kit.at, 0.014, { type: 'highpass', from: 3200, gain: 0.12 * hard });
    hiss(kit, kit.at, 0.03, { from: any(850, 1050), q: 1.2, gain: 0.2 * hard });
    ring(kit, kit.at, any(270, 310), 0.09 * hard, 0.035, 190);
    return 0.05;
  },
  /** taken up off the glass, and spread in the hand */
  raise(kit: Kit, { hard = 1 }: Way) {
    hiss(kit, kit.at, 0.1, { from: 1500, to: 3000, q: 1, gain: 0.2 * hard, rise: 0.03 });
    for (let i = 0; i < 4; i += 1) hiss(kit, kit.at + 0.1 + i * any(0.022, 0.032), 0.009, { from: any(2600, 3600), q: 2, gain: 0.17 * hard });
    return 0.24;
  },
  /** a hand of cards put down in one */
  lower(kit: Kit, { hard = 1 }: Way) {
    hiss(kit, kit.at, 0.04, { from: 800, q: 0.9, gain: 0.26 * hard });
    hiss(kit, kit.at, 0.014, { type: 'highpass', from: 3000, gain: 0.1 * hard });
    ring(kit, kit.at, 230, 0.14 * hard, 0.05, 160);
    hiss(kit, kit.at + 0.035, 0.012, { from: 2400, q: 1.5, gain: 0.05 * hard });
    return 0.09;
  },
  /** taken in or out of the choice */
  pick(kit: Kit) {
    hiss(kit, kit.at, 0.028, { from: 2700, to: 3600, q: 1.6, gain: 0.19, rise: 0.008 });
    ring(kit, kit.at + 0.012, 390, 0.025, 0.02);
    return 0.04;
  },
  /** turned over in the air */
  turn(kit: Kit, { hard = 1 }: Way) {
    hiss(kit, kit.at, 0.14, { from: 900, to: 2600, q: 0.9, gain: 0.13 * hard, rise: 0.06 });
    return 0.15;
  },
  /** and slapped down, face up */
  turned(kit: Kit, { hard = 1 }: Way) {
    hiss(kit, kit.at, 0.02, { type: 'highpass', from: 2600, gain: 0.2 * hard });
    hiss(kit, kit.at, 0.05, { from: 760, q: 1, gain: 0.42 * hard });
    ring(kit, kit.at, 245, 0.2 * hard, 0.06, 150);
    return 0.09;
  },

  // ---- hands on glass
  /** a flat hand on the table, and what stands there jumps */
  slam(kit: Kit, { hard = 1 }: Way) {
    const { at } = kit;
    ring(kit, at, 104, 0.62 * hard, 0.22, 52);
    ring(kit, at, 187, 0.3 * hard, 0.13, 160);
    ring(kit, at, 402, 0.1 * hard, 0.07);
    hiss(kit, at, 0.035, { type: 'lowpass', from: 1100, gain: 0.55 * hard });
    hiss(kit, at, 0.016, { from: 2400, q: 0.7, gain: 0.3 * hard });
    for (let i = 0; i < 7; i += 1) {
      const later = at + 0.03 + i * any(0.014, 0.03);
      hiss(kit, later, 0.01, { from: any(2100, 4300), q: 6, gain: (0.12 * hard) / (1 + i * 0.5) });
      if (i % 3 === 0) ring(kit, later, any(1100, 2300), 0.018 * hard, 0.04);
    }
    return 0.32;
  },
  /** a knuckle */
  knock(kit: Kit, { hard = 1 }: Way) {
    const { at } = kit;
    ring(kit, at, any(228, 246), 0.3 * hard, 0.06, 176);
    ring(kit, at, any(690, 730), 0.08 * hard, 0.035);
    ring(kit, at, 1490, 0.03 * hard, 0.022);
    hiss(kit, at, 0.009, { from: 1900, q: 0.9, gain: 0.24 * hard });
    return 0.08;
  },
  /** a fingertip */
  tap(kit: Kit, { hard = 1 }: Way) {
    ring(kit, kit.at, any(300, 350), 0.07 * hard, 0.03, 230);
    hiss(kit, kit.at, 0.007, { from: 1500, q: 1, gain: 0.09 * hard });
    return 0.04;
  },

  // ---- phones
  /** one burst of a phone that lies on the glass and wants something */
  buzz(kit: Kit, { hard = 1, seconds = 0.2 }: Way) {
    shiver(kit, kit.at, seconds, 0.17 * hard);
    return seconds + 0.02;
  },
  phoneUp(kit: Kit, { hard = 1 }: Way) {
    hiss(kit, kit.at, 0.07, { from: 1300, to: 2300, q: 1.1, gain: 0.2 * hard, rise: 0.02 });
    ring(kit, kit.at, 520, 0.06 * hard, 0.025);
    return 0.08;
  },
  phoneDown(kit: Kit, { hard = 1 }: Way) {
    ring(kit, kit.at, 415, 0.17 * hard, 0.045, 370);
    ring(kit, kit.at, 1310, 0.05 * hard, 0.028);
    hiss(kit, kit.at, 0.009, { from: 2500, q: 0.9, gain: 0.2 * hard });
    ring(kit, kit.at + 0.03, 430, 0.06 * hard, 0.03);
    return 0.09;
  },
  /** the thumb on an app */
  open(kit: Kit) {
    ring(kit, kit.at, 290, 0.12, 0.03, 200);
    hiss(kit, kit.at, 0.01, { type: 'lowpass', from: 1500, gain: 0.14 });
    return 0.04;
  },
  /** nothing in it: the phone locks */
  safe(kit: Kit) {
    hiss(kit, kit.at, 0.012, { from: 1700, q: 2.5, gain: 0.34 });
    ring(kit, kit.at, 330, 0.07, 0.025);
    hiss(kit, kit.at + 0.075, 0.016, { from: 1150, q: 2.5, gain: 0.3 });
    ring(kit, kit.at + 0.075, 180, 0.12, 0.05, 140);
    return 0.14;
  },
  /** it is in there: the phone shakes once in the hand, and the floor goes */
  hit(kit: Kit) {
    shiver(kit, kit.at, 0.42, 0.3);
    return sinking(kit);
  },
  /** somebody is out of it */
  sink: sinking,
  /** what the interface says of the match (a rule, a round) */
  notice(kit: Kit) {
    drone(kit, kit.at, 0.045, 158, 420, 0.2);
    drone(kit, kit.at + 0.11, 0.045, 158, 420, 0.2);
    return 0.2;
  },
  /** a player has typed something */
  message(kit: Kit) {
    drone(kit, kit.at, 0.05, 172, 520, 0.15);
    ring(kit, kit.at, 205, 0.05, 0.05);
    return 0.09;
  },
  /** or shown something */
  reaction(kit: Kit) {
    drone(kit, kit.at, 0.026, 186, 620, 0.12);
    return 0.05;
  },

  // ---- cans
  canUp(kit: Kit, { hard = 1 }: Way) {
    ring(kit, kit.at, any(940, 1010), 0.08 * hard, 0.035);
    ring(kit, kit.at, 2230, 0.022 * hard, 0.022);
    hiss(kit, kit.at, 0.045, { from: 1700, q: 1.2, gain: 0.14 * hard, rise: 0.008 });
    return 0.06;
  },
  /** the tab */
  can(kit: Kit, { hard = 1 }: Way) {
    const { at } = kit;
    hiss(kit, at, 0.009, { type: 'highpass', from: 2400, gain: 0.4 * hard });
    ring(kit, at, 1640, 0.09 * hard, 0.02);
    ring(kit, at, 610, 0.1 * hard, 0.03);
    hiss(kit, at + 0.018, 0.36, { type: 'highpass', from: 3600, to: 5600, q: 0.5, gain: 0.13 * hard, rise: 0.012 });
    hiss(kit, at + 0.05, 0.02, { from: 2100, q: 3, gain: 0.14 * hard });
    return 0.4;
  },
  gulp(kit: Kit, { hard = 1 }: Way) {
    ring(kit, kit.at, 205, 0.2 * hard, 0.085, 92, 0.012);
    ring(kit, kit.at + 0.06, 120, 0.09 * hard, 0.06, 170, 0.012);
    hiss(kit, kit.at, 0.05, { type: 'lowpass', from: 620, gain: 0.09 * hard, rise: 0.01 });
    return 0.13;
  },
  canDown(kit: Kit, { hard = 1 }: Way) {
    ring(kit, kit.at, any(600, 650), 0.13 * hard, 0.06, 560);
    ring(kit, kit.at, 1430, 0.05 * hard, 0.04);
    ring(kit, kit.at, 220, 0.12 * hard, 0.04);
    hiss(kit, kit.at, 0.009, { from: 2200, q: 0.9, gain: 0.2 * hard });
    return 0.08;
  },

  // ---- dice
  /** five of them in a cup, as long as it is shaken (4.6 times a second, twice against the wall each time) */
  shake(kit: Kit, { hard = 1, seconds = 0.85 }: Way) {
    for (let t = 0; t < seconds; t += 1 / 9.2) {
      const much = Math.min(1, 0.4 + t / 0.2) * hard;
      ring(kit, kit.at + t, any(400, 460), 0.13 * much, 0.03);
      for (let i = 0; i < 4; i += 1) hiss(kit, kit.at + t + any(0, 0.055), any(0.007, 0.013), { from: any(1400, 3100), q: 4, gain: any(0.25, 0.75) * much });
    }
    return seconds + 0.05;
  },
  /** the cup comes down over them */
  cupDown(kit: Kit, { hard = 1 }: Way) {
    const { at } = kit;
    ring(kit, at, 158, 0.42 * hard, 0.12, 92);
    ring(kit, at, 392, 0.15 * hard, 0.06);
    hiss(kit, at, 0.018, { from: 1300, q: 0.8, gain: 0.42 * hard });
    if (hard > 0.6) for (let i = 0; i < 4; i += 1) hiss(kit, at + 0.03 + i * any(0.02, 0.04), 0.012, { from: any(900, 1700), q: 3, gain: (0.17 * hard) / (i + 1) });
    return 0.2;
  },
  cupUp(kit: Kit, { hard = 1 }: Way) {
    hiss(kit, kit.at, 0.06, { from: 900, to: 1700, q: 1, gain: 0.2 * hard, rise: 0.015 });
    ring(kit, kit.at, 380, 0.05 * hard, 0.04);
    return 0.08;
  },
  /** one that is counted hops */
  die(kit: Kit, { hard = 1 }: Way) {
    ring(kit, kit.at, any(1750, 2050), 0.04 * hard, 0.016);
    ring(kit, kit.at, 310, 0.1 * hard, 0.03);
    hiss(kit, kit.at, 0.009, { from: 2600, q: 2, gain: 0.26 * hard });
    return 0.04;
  },

  // ---- the room
  /** the tube over the table loses its hold (match.ts `dip`: 0.08, 0.2, 0.27 s, back by 0.95) */
  lamp(kit: Kit) {
    const { at } = kit;
    relay(kit, at, 0.3);
    drone(kit, at + 0.08, 0.1, 100, 1300, 0.1);
    relay(kit, at + 0.2, 0.2);
    relay(kit, at + 0.27, 0.24);
    drone(kit, at + 0.28, 0.34, 100, 900, 0.09);
    drone(kit, at + 0.62, 0.3, 100, 700, 0.04);
    return 0.95;
  },
  /** it comes on, at the second try (prologue.ts `catches`) */
  lampOn(kit: Kit) {
    const { at } = kit;
    relay(kit, at, 0.3);
    drone(kit, at, 0.07, 100, 1300, 0.12);
    relay(kit, at + 0.18, 0.26);
    drone(kit, at + 0.18, 0.1, 100, 1200, 0.11);
    drone(kit, at + 0.31, 0.9, 100, 760, 0.045);
    return 1.25;
  },
  /** may go home: the door's magnet lets go, and there is air from outside */
  home(kit: Kit) {
    const { at } = kit;
    drone(kit, at, 0.3, 100, 620, 0.15);
    ring(kit, at + 0.33, 128, 0.5, 0.14, 74);
    ring(kit, at + 0.33, 345, 0.16, 0.07);
    hiss(kit, at + 0.33, 0.016, { from: 1700, q: 1.4, gain: 0.45 });
    hiss(kit, at + 0.4, 1.7, { type: 'lowpass', from: 420, to: 900, gain: 0.09, rise: 0.6 });
    return 2.1;
  },
  /** stays: the light goes out over one row of desks after the other, and with it the hum */
  stay(kit: Kit) {
    const { at } = kit;
    [0, 0.44, 0.96].forEach((wait, i) => {
      relay(kit, at + wait, 0.34 - i * 0.07);
      ring(kit, at + wait, 112 - i * 12, 0.36 - i * 0.07, 0.17, 58);
      ring(kit, at + wait, 284 - i * 30, 0.17 - i * 0.03, 0.09, 190);
    });
    ring(kit, at + 0.96, 100, 0.14, 1.7, 36, 0.03);
    ring(kit, at + 0.96, 300, 0.07, 1.4, 108, 0.03);
    hiss(kit, at + 0.96, 1.5, { type: 'lowpass', from: 900, to: 110, gain: 0.2, rise: 0.05 });
    return 2.7;
  },
  /** the player's own blood */
  pulse(kit: Kit) {
    ring(kit, kit.at, 68, 0.42, 0.14, 42, 0.008);
    ring(kit, kit.at, 190, 0.16, 0.08, 120, 0.008);
    ring(kit, kit.at + 0.19, 58, 0.36, 0.16, 38, 0.008);
    ring(kit, kit.at + 0.19, 165, 0.1, 0.08, 105, 0.008);
    return 0.4;
  },
  /**
   * Somebody else has pressed a message open: the room holds its breath until it shows (`seconds`). Two slow beats low down, softer
   * than the player's own, and the air drawn in under them, cut off just before.
   */
  held(kit: Kit, { seconds = 1.1 }: Way) {
    const { at } = kit;
    for (const wait of [0.08, Math.max(0.5, seconds - 0.42)]) {
      ring(kit, at + wait, 62, 0.24, 0.16, 40, 0.01);
      ring(kit, at + wait, 170, 0.06, 0.07, 110, 0.01);
      ring(kit, at + wait + 0.2, 54, 0.18, 0.18, 36, 0.01);
    }
    hiss(kit, at, seconds, { type: 'lowpass', from: 160, to: 260, gain: 0.05, rise: seconds * 0.9 });
    return seconds;
  },
  /** the last seconds of the player's time, one by one */
  second(kit: Kit, { hard = 1 }: Way) {
    hiss(kit, kit.at, 0.006, { from: 3300, q: 3, gain: 0.3 * hard });
    ring(kit, kit.at, 1180, 0.035 * hard, 0.014);
    return 0.03;
  },
  /** 00:00: a time switch in the wall goes over, and something down the corridor goes off with it */
  midnight(kit: Kit) {
    relay(kit, kit.at, 0.4);
    ring(kit, kit.at + 0.004, 172, 0.3, 0.12, 104);
    relay(kit, kit.at + 0.62, 0.18);
    ring(kit, kit.at + 0.624, 120, 0.2, 0.16, 76);
    return 0.8;
  },
  /** the machine by the door prints a slip */
  print(kit: Kit) {
    const { at } = kit;
    for (let i = 0; i < 9; i += 1) {
      hiss(kit, at + i * 0.056, 0.036, { from: any(1900, 2300), q: 1.6, gain: 0.15, rise: 0.004 });
      drone(kit, at + i * 0.056, 0.024, 118, 480, 0.07);
    }
    hiss(kit, at + 0.62, 0.09, { type: 'highpass', from: 2400, to: 4200, gain: 0.13, rise: 0.03 });
    return 0.72;
  },

  // ---- the menus
  /** a key of the interface */
  button(kit: Kit) {
    hiss(kit, kit.at, 0.011, { from: 1900, q: 1.1, gain: 0.2 });
    ring(kit, kit.at, 215, 0.1, 0.03, 140);
    hiss(kit, kit.at + 0.05, 0.007, { from: 2700, q: 1.4, gain: 0.06 });
    return 0.06;
  },
  /** there are four: the phone on the desk */
  found(kit: Kit) {
    for (const wait of [0, 0.46]) shiver(kit, kit.at + wait, 0.3, 0.19);
    return 0.8;
  },
  /** all of them come: the door falls shut */
  seated(kit: Kit) {
    ring(kit, kit.at, 118, 0.34, 0.17, 66);
    ring(kit, kit.at, 272, 0.24, 0.09, 190);
    hiss(kit, kit.at, 0.02, { from: 1500, q: 1, gain: 0.3 });
    hiss(kit, kit.at + 0.05, 0.012, { from: 2600, q: 2.5, gain: 0.18 });
    return 0.22;
  },
  /** clothes from the locker */
  wear(kit: Kit) {
    hiss(kit, kit.at, 0.2, { type: 'lowpass', from: 1500, to: 900, gain: 0.12, rise: 0.06 });
    hiss(kit, kit.at + 0.17, 0.18, { type: 'lowpass', from: 1900, to: 800, gain: 0.1, rise: 0.05 });
    ring(kit, kit.at + 0.02, 1870, 0.02, 0.05);
    return 0.36;
  },
} satisfies Record<string, (kit: Kit, way: Way) => number>;

export type SoundName = Extract<keyof typeof SOUNDS, string>;
export const SOUND_NAMES = Object.keys(SOUNDS) as SoundName[];

/** Where something is heard from, as seen from the player: to the side (-1 left, 1 right), how loud, and how much of the room is in it. */
export interface Place {
  pan: number;
  gain: number;
  wet: number;
}
const HERE: Place = { pan: 0, gain: 1, wet: 0.05 };

function noiseOf(ctx: BaseAudioContext, seconds: number, brown = false): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    last = brown ? (last + 0.02 * white) / 1.02 : white;
    data[i] = brown ? last * 3.2 : last;
  }
  // (the end goes over into the beginning: it is played round and round)
  const fade = Math.floor(ctx.sampleRate * 0.05);
  for (let i = 0; i < fade; i += 1) {
    const t = i / fade;
    data[length - fade + i] = data[length - fade + i] * Math.cos((t * Math.PI) / 2) + data[i] * Math.sin((t * Math.PI) / 2);
  }
  buffer.copyToChannel(data.slice(fade), 0);
  return buffer;
}

/** What the room gives back: glass and carpet, dark, gone in a third of a second. */
function echoOf(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.42);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let side = 0; side < 2; side += 1) {
    const data = buffer.getChannelData(side);
    let low = 0;
    for (let i = Math.floor(ctx.sampleRate * 0.009); i < length; i += 1) {
      const t = i / ctx.sampleRate;
      low += ((Math.random() * 2 - 1) * Math.exp(-t * 13) - low) * (0.42 - 0.5 * t);
      data[i] = low;
    }
  }
  return buffer;
}

/** The ways out: near things, the room's answer, the room itself, voices. */
export interface Desk {
  ctx: BaseAudioContext;
  noise: AudioBuffer;
  near: GainNode;
  echo: AudioNode;
  room: GainNode;
  voice: GainNode;
}

/** (`effects` and `master` are the engine's; a check can give it a context that only computes) */
export function deskFor(ctx: BaseAudioContext, effects: AudioNode, master: AudioNode): Desk {
  const near = ctx.createGain();
  near.connect(effects);
  const echo = ctx.createConvolver();
  echo.normalize = false;
  echo.buffer = echoOf(ctx);
  const back = ctx.createGain();
  back.gain.value = 0.5;
  echo.connect(back).connect(near);
  const room = ctx.createGain();
  room.connect(master);
  const voice = ctx.createGain();
  voice.connect(master);
  return { ctx, noise: noiseOf(ctx, 1.5), near, echo, room, voice };
}

/** A way into the desk from a place; what goes in there is heard from there. */
export function wayIn({ ctx, near, echo }: Desk, place: Place, to: AudioNode = near): { into: GainNode; move(place: Place): void } {
  const into = ctx.createGain();
  into.gain.value = place.gain;
  const side = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
  if (side) {
    side.pan.value = place.pan;
    into.connect(side).connect(to);
  } else into.connect(to);
  const wet = ctx.createGain();
  wet.gain.value = place.wet;
  into.connect(wet).connect(echo);
  return {
    into,
    move: (next) => {
      into.gain.setTargetAtTime(next.gain, ctx.currentTime, 0.04);
      side?.pan.setTargetAtTime(next.pan, ctx.currentTime, 0.04);
      wet.gain.setTargetAtTime(next.wet, ctx.currentTime, 0.04);
    },
  };
}

export function sound(desk: Desk, name: SoundName, place: Place = HERE, way: Way = {}, at = desk.ctx.currentTime): number {
  return SOUNDS[name]({ ctx: desk.ctx, to: wayIn(desk, place).into, at, noise: desk.noise }, way);
}

/** Far off somebody still types: a few words, and then for a long time nothing. */
export function typing(desk: Desk, at = desk.ctx.currentTime): number {
  const { ctx, noise, room } = desk;
  const dull = ctx.createBiquadFilter();
  dull.type = 'lowpass';
  dull.frequency.value = 1500;
  const { into } = wayIn(desk, { pan: (Math.random() < 0.5 ? -1 : 1) * any(0.3, 0.8), gain: 1, wet: 0.5 }, room);
  dull.connect(into);
  const kit: Kit = { ctx, to: dull, at, noise };
  let t = 0;
  for (let word = Math.ceil(any(1, 5)); word > 0; word -= 1) {
    for (let key = Math.ceil(any(2, 8)); key > 0; key -= 1) {
      hiss(kit, at + t, 0.014, { from: any(1000, 1700), q: 1, gain: any(0.02, 0.04) });
      ring(kit, at + t, any(230, 300), any(0.004, 0.007), 0.024);
      t += any(0.075, 0.19);
    }
    // (the space bar)
    hiss(kit, at + t, 0.022, { from: 700, q: 1, gain: 0.042 });
    ring(kit, at + t, 170, 0.01, 0.035);
    t += any(0.15, 0.5);
  }
  return t;
}

/** The room at night: the air conditioning, and the fans of all the machines nobody has switched off. */
export function roomTone(desk: Desk): { stop(): void } {
  const { ctx, noise, room } = desk;
  const parts: AudioScheduledSourceNode[] = [];
  const steady = (buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number, gain: number, from: number): GainNode => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = q;
    const level = ctx.createGain();
    level.gain.value = gain;
    source.connect(filter).connect(level).connect(room);
    source.start(ctx.currentTime, from);
    parts.push(source);
    return level;
  };
  const tone = (hz: number, gain: number): void => {
    const source = ctx.createOscillator();
    source.frequency.value = hz;
    const level = ctx.createGain();
    level.gain.value = gain;
    source.connect(level).connect(room);
    source.start();
    parts.push(source);
  };
  const air = steady(noiseOf(ctx, 7, true), 'lowpass', 420, 0.4, 0.045, 0);
  steady(noise, 'bandpass', 540, 0.5, 0.0055, 0.3);
  // (two fans that do not quite agree)
  tone(117.4, 0.0032);
  tone(118.1, 0.0028);
  tone(236, 0.0014);
  // (the air breathes)
  const slow = ctx.createOscillator();
  slow.frequency.value = 0.06;
  const much = ctx.createGain();
  much.gain.value = 0.009;
  slow.connect(much).connect(air.gain);
  slow.start();
  parts.push(slow);
  return { stop: () => parts.forEach((part) => part.stop()) };
}

/** The room's level at the table; in the menus, where one stands further off, a little less. */
const LEVELS = { table: 1, menus: 0.75 };

class Foley {
  private made: Desk | null = null;
  private engine: BaseAudioContext | null = null;
  private tone: { stop(): void } | null = null;
  private where: keyof typeof LEVELS | null = null;
  private typist = 0;
  private hushed = false;
  private readonly last = new Map<SoundName, number>();
  /** what was played last, for checks (performance.now) */
  readonly recent: { name: string; at: number }[] = [];

  constructor() {
    soundEngine.whenRunning(() => this.settle());
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => this.level());
    if (typeof window !== 'undefined') Object.assign(window, { __foley: this }); // for checks
  }

  /** The way out, while there is one: before the first touch or key the browser lets nothing through, and nothing is kept for later. */
  get desk(): Desk | null {
    const port = soundEngine.port();
    if (!port) return null;
    if (this.engine !== port.ctx) {
      this.engine = port.ctx;
      this.made = deskFor(port.ctx, port.effects, port.master);
      this.made.room.gain.value = 0;
    }
    return this.made;
  }

  play(name: SoundName, place?: Place, way?: Way): void {
    if (soundEngine.isMuted()) return;
    const { desk } = this;
    if (!desk) return;
    // (the same thing twice in one picture is one sound)
    const now = performance.now();
    if (now - (this.last.get(name) ?? -100) < 24) return;
    this.last.set(name, now);
    this.tell(name);
    sound(desk, name, place, way);
  }

  tell(name: string): void {
    this.recent.push({ name, at: performance.now() });
    if (this.recent.length > 2000) this.recent.splice(0, 1000);
  }

  /** The room is heard from now on, as from the table or from the menus. */
  room(where: keyof typeof LEVELS): void {
    this.where = where;
    this.settle();
  }

  /** While somebody speaks the rest steps back. */
  hush(on: boolean): void {
    if (this.hushed === on) return;
    this.hushed = on;
    this.level();
  }

  private settle(): void {
    if (!this.where || !this.desk || soundEngine.isMuted()) return;
    if (!this.tone) {
      this.tone = roomTone(this.desk);
      this.typist = window.setTimeout(this.type, any(6000, 14000));
    }
    this.level();
  }

  private readonly type = (): void => {
    const { desk } = this;
    // (never into what somebody says, nor for nobody)
    const now = desk && !this.hushed && !document.hidden && !soundEngine.isMuted();
    if (now) {
      this.tell('typing');
      typing(desk);
    }
    this.typist = window.setTimeout(this.type, now ? any(16000, 48000) : 5000);
  };

  private level(): void {
    const { made } = this;
    if (!made || !this.where) return;
    const now = made.ctx.currentTime;
    const seen = typeof document === 'undefined' || !document.hidden;
    made.room.gain.setTargetAtTime(seen ? LEVELS[this.where] * (this.hushed ? 0.45 : 1) : 0, now, this.hushed ? 0.08 : 0.6);
    made.near.gain.setTargetAtTime(this.hushed ? 0.7 : 1, now, this.hushed ? 0.05 : 0.25);
  }
}

export const foley = new Foley();
