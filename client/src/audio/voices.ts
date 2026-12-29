import { soundEngine } from './SoundEngine.ts';
import { foley, wayIn, type Place } from './foley.ts';
import { VOICE_FILES } from './voiceFiles.ts';

/**
 * What the AI players say, spoken. Everybody's lines in one language are one file (`pipeline/voices/record.py`), found by the
 * line's key; a line without a recording stays silent, and what people type is never read out. One speaks at a time, from
 * their seat. The mouth goes by what is spoken, whether it can be heard or not: without sound the picture is the same.
 */

const KEPT = 'ol_voice';
/** off, low, middle, high; how loud against the rest */
const LEVELS = [0, 0.45, 0.8, 1.25];
export const VOICE_STEPS = LEVELS.length;
const USUAL = 2;

/** A line stays over the head for 3.5 s: later than this after it came up it is not begun any more (milliseconds). */
const LATEST = 2200;
/** What the mouth goes by: a look every so many milliseconds. */
const STEP = 20;
/** Lines under the breath (`talk/mutters.ts`): recorded quieter, the rest of the room does not step back for them, the mouth moves less. */
const MUTTER = 'mutter_';
const MUTTER_MOUTH = 0.45;

/** [from, bytes, where the speech begins (ms), how long it is (ms), its gain] */
type Entry = [number, number, number, number, number];
interface File {
  lines: Record<string, Entry>;
  data: ArrayBuffer;
  from: number;
}
interface Line {
  file: Promise<File | null>;
  key: string;
  seat: number;
  at: number;
}
interface Spoken {
  line: Line;
  began: number;
  length: number;
  loud: Float32Array;
  source: AudioBufferSourceNode | null;
  level: GainNode | null;
  move: ((place: Place) => void) | null;
}

async function fetched(lang: string, who: string, mark: string): Promise<File | null> {
  const url = `/voices/${lang}/${who}.bin?v=${mark}`;
  const response = await fetch(url, { priority: 'low' });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const data = await response.arrayBuffer();
  const head = new DataView(data).getUint32(0, true);
  return { lines: JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, head))) as File['lines'], data, from: 4 + head };
}

/** How open the mouth is, look by look: how loud it is there, against the loud parts of this line. */
function loudness(buffer: AudioBuffer, from: number, length: number): Float32Array {
  const samples = buffer.getChannelData(0);
  const size = Math.floor((buffer.sampleRate * STEP) / 1000);
  const first = Math.floor((buffer.sampleRate * from) / 1000);
  const out = new Float32Array(Math.ceil(length / STEP));
  for (let i = 0; i < out.length; i += 1) {
    let sum = 0;
    for (let n = 0; n < size; n += 1) sum += (samples[first + i * size + n] ?? 0) ** 2;
    out[i] = Math.sqrt(sum / size);
  }
  const top = Math.max(1e-4, [...out].sort((a, b) => a - b)[Math.floor(out.length * 0.92)] ?? 0);
  return out.map((v) => {
    const t = Math.min(1, v / top);
    return t < 0.06 ? 0 : t ** 0.7;
  });
}

const FRONT: Place = { pan: 0, gain: 1, wet: 0.08 };
/**
 * How much of the room's echo a voice gets, against what its seat gives a sound from there: a voice is listened to, and with
 * the whole echo it sounds hollow (across the table it was only 4 dB above its own echo). Under the breath a little less again:
 * the rest does not step back for it, so the echo would be 3 dB louder. With these a voice is 14 to 15 dB above it.
 */
const ROOM = 0.3;
const MUTTER_ROOM = 0.2;

class Voices {
  private readonly files = new Map<string, Promise<File | null>>();
  private lang: 'zh' | 'en' = 'zh';
  private spoken: Spoken | null = null;
  private waiting: Line | null = null;
  /** its recording is being made ready */
  private beginning: Line | null = null;
  /** begun before the browser let sound through */
  private mute: Line | null = null;
  private turn = 0;
  private ends = 0;
  private step: number;
  /** who sits there (null: nobody whose lines are spoken) */
  who: (seat: number) => string | null = () => null;
  /** where they are heard from */
  from: (seat: number) => Place = () => FRONT;
  /** for checks: each line spoken, when it began and was meant to end, and when it did and why (page clock, ms); the last 300 */
  readonly log: { seat: number; key: string; began: number; meant: number; ended: number; why: string }[] = [];

  constructor() {
    if (typeof window !== 'undefined') Object.assign(window, { __voices: this }); // for checks
    let kept: string | null = null;
    try {
      kept = localStorage.getItem(KEPT);
    } catch {
      /* the usual */
    }
    this.step = kept !== null && LEVELS[Number(kept)] !== undefined ? Number(kept) : USUAL;
    soundEngine.whenRunning(() => {
      // (the first touch comes while somebody is speaking already: from the beginning, if it is not long ago)
      const line = this.mute;
      this.mute = null;
      if (line && performance.now() - line.at < LATEST) void this.begin(line);
    });
  }

  get volume(): number {
    return this.step;
  }

  set volume(step: number) {
    this.step = Math.max(0, Math.min(LEVELS.length - 1, Math.round(step)));
    try {
      localStorage.setItem(KEPT, String(this.step));
    } catch {
      /* for this visit only */
    }
    const { desk } = foley;
    desk?.voice.gain.setTargetAtTime(LEVELS[this.step], desk.ctx.currentTime, 0.02);
    if (this.spoken) foley.hush(this.audible);
  }

  /** The people at the table, in the player's language: theirs is fetched now, in the background, and nobody else's kept. */
  expect(lang: 'zh' | 'en', people: readonly string[]): void {
    this.lang = lang;
    const wanted = new Set(people.map((who) => `${lang}/${who}`));
    for (const name of this.files.keys()) if (!wanted.has(name)) this.files.delete(name);
    for (const name of wanted) {
      const who = name.slice(3);
      const mark = VOICE_FILES[lang]?.[who];
      if (!mark || this.files.has(name)) continue;
      this.files.set(
        name,
        fetched(lang, who, mark).catch((error: unknown) => {
          console.warn('[voices] silent:', name, error);
          // (asked for again with the next table)
          window.setTimeout(() => this.files.delete(name), 20_000);
          return null;
        }),
      );
    }
  }

  /** A line of an AI player has just come up over their head. */
  say(seat: number, key: string): void {
    const who = this.who(seat);
    const file = who ? this.files.get(`${this.lang}/${who}`) : undefined;
    foley.tell(`line ${who ?? 'nobody'} ${key}${file ? '' : ' (no file)'}`);
    if (!file || document.hidden) return;
    const line: Line = { file, key, seat, at: performance.now() };
    if (this.spoken) this.waiting = line;
    else void this.begin(line);
  }

  /** A line under the breath (`talk/mutters.ts`): only into a silence, never in front of a line that waits. Whether it is begun. */
  mutter(seat: number, key: string): boolean {
    if (!key.startsWith(MUTTER) || this.spoken || this.waiting || this.beginning) return false;
    this.say(seat, key);
    return true;
  }

  /** Ends a line under the breath if that seat says it now (in a short fade) or is about to; a line that waits is left alone and comes next. Whether one was ended. */
  endMutter(seat: number): boolean {
    const mine = (line: Line | null) => line !== null && line.seat === seat && line.key.startsWith(MUTTER);
    if (mine(this.beginning)) {
      this.turn += 1;
      this.beginning = null;
      return true;
    }
    const { spoken } = this;
    if (!spoken || !mine(spoken.line)) return false;
    if (mine(this.mute)) this.mute = null;
    const { desk } = foley;
    if (desk && spoken.source && spoken.level) {
      const now = desk.ctx.currentTime;
      spoken.level.gain.cancelScheduledValues(now);
      spoken.level.gain.setTargetAtTime(0, now, 0.025);
      try {
        spoken.source.stop(now + 0.12);
      } catch {
        /* it has ended */
      }
      // (so that end() does not cut it off)
      spoken.source = null;
    }
    this.end('mutter ended');
    this.next();
    return true;
  }

  /** Who speaks at this moment, and how loud (0 to 1). Every frame, so that the voice stays where its owner is. */
  frame(): { seat: number; loud: number } | null {
    const { spoken } = this;
    if (!spoken) return null;
    if (spoken.line.seat < 0) return null;
    spoken.move?.(this.place(spoken.line));
    const t = (performance.now() - spoken.began) / STEP;
    const i = Math.floor(t);
    if (t < 0 || i >= spoken.loud.length) return { seat: spoken.line.seat, loud: 0 };
    const next = spoken.loud[i + 1] ?? 0;
    const loud = spoken.loud[i] + (next - spoken.loud[i]) * (t - i);
    return { seat: spoken.line.seat, loud: spoken.line.key.startsWith(MUTTER) ? loud * MUTTER_MOUTH : loud };
  }

  /** One of them says something short, from nowhere: how loud it is now. (Only if they are there: nothing is fetched for it.) */
  sample(): void {
    if (this.spoken || LEVELS[this.step] === 0) return;
    const [file] = this.files.values();
    void file?.then((has) => {
      const [key] = Object.entries(has?.lines ?? {}).sort(([, a], [, b]) => Math.abs(a[3] - 1200) - Math.abs(b[3] - 1200))[0] ?? [];
      if (key && !this.spoken) void this.begin({ file, key, seat: -1, at: performance.now() });
    });
  }

  /** Not another word. */
  stop(): void {
    this.waiting = this.mute = null;
    this.turn += 1;
    this.end('stopped');
  }

  /** where a line is heard from, with less of the room in it than a sound from there */
  private place(line: Line): Place {
    const at = line.seat < 0 ? FRONT : this.from(line.seat);
    return { ...at, wet: at.wet * (line.key.startsWith(MUTTER) ? MUTTER_ROOM : ROOM) };
  }

  /** whether the rest steps back for it: something is heard, and not under the breath */
  private get audible(): boolean {
    return this.spoken?.source !== null && LEVELS[this.step] > 0 && !soundEngine.isMuted() && !this.spoken?.line.key.startsWith(MUTTER);
  }

  private async begin(line: Line): Promise<void> {
    this.turn += 1;
    const { turn } = this;
    this.end('next began');
    this.beginning = line;
    try {
      const file = await line.file;
      const entry = file?.lines[line.key];
      if (!file || !entry || turn !== this.turn) return;
      const [from, bytes, start, length, gain] = entry;
      const { desk } = foley;
      const buffer = await (desk?.ctx ?? new OfflineAudioContext(1, 1, 24000)).decodeAudioData(file.data.slice(file.from + from, file.from + from + bytes));
      if (turn !== this.turn || performance.now() - line.at > LATEST) return;
      const spoken: Spoken = { line, began: performance.now(), length, loud: loudness(buffer, start, length), source: null, level: null, move: null };
      if (desk) {
        const { ctx } = desk;
        const at = ctx.currentTime + 0.02;
        const seconds = length / 1000;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const level = ctx.createGain();
        level.gain.setValueAtTime(0, at);
        level.gain.linearRampToValueAtTime(gain, at + 0.012);
        level.gain.setValueAtTime(gain, at + Math.max(0.013, seconds - 0.03));
        level.gain.linearRampToValueAtTime(0, at + seconds);
        desk.voice.gain.setValueAtTime(LEVELS[this.step], ctx.currentTime);
        const way = wayIn(desk, this.place(line), desk.voice);
        source.connect(level).connect(way.into);
        source.start(at, start / 1000, seconds);
        spoken.source = source;
        spoken.level = level;
        spoken.move = way.move;
        // (the mouth is seen when the voice leaves the speaker)
        spoken.began += 20 + ((ctx as AudioContext).outputLatency || 0) * 1000;
        foley.tell(`voice ${line.key}`);
      } else this.mute = line;
      this.spoken = spoken;
      this.log.push({ seat: line.seat, key: line.key, began: spoken.began, meant: spoken.began + length, ended: 0, why: '' });
      if (this.log.length > 300) this.log.splice(0, 100);
      foley.hush(this.audible);
      this.ends = window.setTimeout(() => {
        this.end('done');
        this.next();
      }, spoken.began - performance.now() + length + 90);
    } catch (error) {
      console.warn('[voices] silent:', line.key, error);
    } finally {
      if (this.beginning === line) this.beginning = null;
    }
  }

  /** the line that waits, if it is not too late for it */
  private next(): void {
    const next = this.waiting;
    this.waiting = null;
    if (next && performance.now() - next.at < LATEST) void this.begin(next);
  }

  private end(why: string): void {
    window.clearTimeout(this.ends);
    const last = this.log[this.log.length - 1];
    if (this.spoken && last && last.began === this.spoken.began && !last.ended) Object.assign(last, { ended: performance.now(), why });
    try {
      this.spoken?.source?.stop();
    } catch {
      /* it has ended */
    }
    this.spoken = null;
    foley.hush(false);
  }
}

export const voices = new Voices();
