import type { Lang } from '@shared/constants.ts';
import { t } from '@shared/i18n.ts';
import type { ChatMessage, PublicGameState } from '@shared/protocol.ts';
import { foley } from '../audio/foley.ts';
import { RECORDED } from '../audio/voiceFiles.ts';
import { voices } from '../audio/voices.ts';
import { CAST } from '../stage/game/names.ts';
import { CHATTER, chatter, rankOf } from '../stage/game/chatter.ts';
import WORDS from './words.json';

/**
 * What the AI players say, in their own words and at the right moment. The server says who speaks and on which occasion (a key);
 * the words are chosen here by who sits there (`words.json`: person, key, one or more wordings), and nothing about the cards goes
 * into the choice. A line waits while the table has the floor, and is not said any more when its moment is over. The same with
 * and without sound.
 */

/** A line stays up for this long (App.tsx), and nobody else speaks (milliseconds). */
const UP = 3500;
/** A line that would have to wait longer than this is not said. */
const PATIENCE = 3500;
/** Of a hundred lines somebody at the table has an answer to, this many are answered. */
const ANSWERED = 45;
/** Said to somebody who has just turned to them: they may speak twice in a row. */
const SPOKEN_TO = /^(stare_back|caught|trapped)_/;

/** Words and voices belong together: everybody's own, unless the recordings hold the common lines (`words` in pipeline/voices/voices.json). */
const OWN = (RECORDED as string) === 'own';

type Wording = [zh: string, en: string];
const OWNS = WORDS.own as unknown as Record<string, Record<string, Wording[]>>;
const ANSWERS = WORDS.answers as unknown as { from: string; to: string; on: string[]; say: Wording[] }[];

interface Line {
  message: ChatMessage;
  words: Wording | null;
  /** what the recording is called */
  voice: string;
  heard: number;
  answer: boolean;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h ^ (h >>> 15)) >>> 0;
}

class TableTalk {
  private state: PublicGameState | null = null;
  /** when the table gives the floor back, by what it is busy with */
  private readonly holds = new Map<string, number>();
  private waiting: Line | null = null;
  private timer = 0;
  /** until when somebody is speaking */
  private until = 0;
  /** whose line was the last one */
  private last = -1;
  /** what has been said in this match (person and recording) */
  private readonly used = new Set<string>();
  private readonly heard = new Set<string>();
  private first = '';
  /** A line comes up (`fresh`), or only into the list of what was said. */
  show: (message: ChatMessage, fresh: boolean) => void = () => undefined;

  /** The match as the server tells it. */
  follow(state: PublicGameState): void {
    const before = this.state;
    if (!before || state.round < before.round || (before.phase === 'ended' && state.phase !== 'ended')) this.leave();
    this.state = state;
  }

  leave(): void {
    window.clearTimeout(this.timer);
    this.state = this.waiting = null;
    this.last = -1;
    this.until = 0;
    this.first = '';
    this.holds.clear();
    this.used.clear();
    chatter.reset();
  }

  /** The table is busy with something for that long: nobody speaks. (Again with the same name: from now.) */
  hold(what: string, ms: number): void {
    this.holds.set(what, performance.now() + ms);
  }

  /** The server has given an AI player a line. */
  hear(message: ChatMessage): void {
    const { key } = message;
    if (!key || this.heard.has(message.id)) return;
    this.heard.add(message.id);
    this.first ||= message.id;
    const who = this.who(message.seat);
    const own = OWN && who ? this.own(who, key) : null;
    if (own === 'nothing new') {
      foley.tell(`line dropped ${key} (has said it all)`);
      return;
    }
    const line: Line = { message, words: own?.words ?? null, voice: own?.voice ?? key, heard: performance.now(), answer: false };
    if (Date.now() - message.ts >= 6000) this.show(this.told(line), false);
    else this.wait(line);
  }

  /** This person's words for that: what they have not said in this match, else what they have for the same occasion; nobody says the same thing twice. */
  private own(who: string, key: string): { words: Wording; voice: string } | 'nothing new' | null {
    const mine = OWNS[who];
    if (!mine?.[key]) return null;
    const occasion = key.replace(/\d+$/, '');
    // (the two of `pressure` are said at different moments)
    const keys = [key, ...(occasion === 'pressure_' ? [] : Object.keys(mine).filter((other) => other !== key && other.startsWith(occasion)))];
    for (const name of keys) {
      const all = mine[name];
      const from = hash(`${this.first} ${who} ${name}`);
      for (let i = 0; i < all.length; i += 1) {
        const n = (from + i) % all.length;
        const said = `${who} ${name}#${n + 1}`;
        if (this.used.has(said)) continue;
        this.used.add(said);
        return { words: all[n], voice: `${name}#${n + 1}` };
      }
    }
    return 'nothing new';
  }

  private who(seat: number): string | null {
    const sits = this.state?.seats.find((other) => other.seat === seat);
    return sits?.bot ? (CAST[sits.charId] ?? null) : null;
  }

  /** Only one of them is still in: nobody else could speak in between. */
  private alone(): boolean {
    return (this.state?.seats.filter((seat) => seat.bot && seat.alive).length ?? 0) < 2;
  }

  private told(line: Line): ChatMessage {
    let lang: Lang = 'zh';
    try {
      lang = localStorage.getItem('ol_lang') === 'en' ? 'en' : 'zh';
    } catch {
      /* keep zh */
    }
    const { message } = line;
    const text = line.words?.[lang === 'zh' ? 0 : 1] ?? t(lang).botLines[message.key ?? ''] ?? message.text;
    // (the interface's font has the curly apostrophe only as wide as a Chinese character)
    return { ...message, text: lang === 'en' ? text?.replace(/’/g, "'") : text };
  }

  /** (what is newer goes before what still waits) */
  private wait(line: Line): void {
    this.waiting = line;
    this.next();
  }

  private next(): void {
    window.clearTimeout(this.timer);
    const line = this.waiting;
    if (!line) return;
    const now = performance.now();
    // (one bubble of the others at a time, with a quiet between: stage/game/chatter.ts. Small talk does not wait for its turn there,
    // a line that matters, or an answer, a little)
    const rank = rankOf(line.message.key ?? '');
    const turn = chatter.when(rank, now);
    const from = Math.max(this.until, turn, ...this.holds.values());
    if (from > now) {
      if (from - line.heard > PATIENCE || (turn > now && rank === CHATTER && !line.answer)) {
        this.waiting = null;
        foley.tell(`line dropped ${line.voice} (${turn > now ? 'another bubble is up' : `${Math.round(from - line.heard)} ms late`})`);
      } else this.timer = window.setTimeout(() => this.next(), from - now + 20);
      return;
    }
    this.waiting = null;
    // (the server sees to that too, but it knows neither of answers nor of what was left out here)
    if (this.last === line.message.seat && !SPOKEN_TO.test(line.message.key ?? '') && !this.alone()) {
      foley.tell(`line dropped ${line.voice} (has just spoken)`);
      return;
    }
    // (what is not up is not heard either: the voice only with the bubble)
    const message = this.told(line);
    if (!chatter.claim(message.id, message.seat, rank, now, UP, message.text)) {
      foley.tell(`line dropped ${line.voice} (another bubble is up)`);
      return;
    }
    this.until = now + UP + 200;
    this.last = line.message.seat;
    voices.say(message.seat, line.voice);
    this.show(message, true);
    if (!line.answer) this.answer(message);
  }

  /** Some of them cannot leave some of the others' lines alone. Everybody at the table sees the same: it goes by the line's number. */
  private answer(message: ChatMessage): void {
    const to = this.who(message.seat);
    const occasion = (message.key ?? '').replace(/_\d+$/, '');
    if (!OWN || !to || !this.state || hash(`${message.id}?`) % 100 >= ANSWERED) return;
    for (const { from, on, say, to: whom } of ANSWERS) {
      if (whom !== to || !on.includes(occasion)) continue;
      const seat = this.state.seats.find((other) => other.alive && other.seat !== message.seat && this.who(other.seat) === from);
      const n = [hash(this.first + from) % say.length, (hash(this.first + from) + 1) % say.length].find((i) => !this.used.has(`${from} to_${to}#${i + 1}`));
      if (!seat || n === undefined) continue;
      const voice = `to_${to}#${n + 1}`;
      this.used.add(`${from} ${voice}`);
      this.waiting = { message: { ...message, id: `${message.id}-answer`, seat: seat.seat, name: seat.name, text: say[n][0], key: `to_${to}` }, words: say[n], voice, heard: this.until, answer: true };
      this.next();
      return;
    }
  }
}

export const tableTalk = new TableTalk();
if (typeof window !== 'undefined') Object.assign(window, { __talk: tableTalk }); // for checks
