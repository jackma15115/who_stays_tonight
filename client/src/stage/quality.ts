/**
 * How finely the picture is drawn. Three steps: the light, the mood and everything that is in the room stay as they are; a lower step
 * has fewer pixels, and the lamp's shadows are drawn on a coarser sheet and read with fewer looks, which softens their edges a little.
 * By itself the game goes down a step when the picture has been slow for some seconds; the player can set one in the settings.
 * If going down did not help, the full picture comes back and the processor is spared instead (`cpuBound`).
 */
export interface Grain {
  /** pixels of the picture for each of the page's, at most */
  ratio: number;
  /** the lamp's shadow map (pixels each way) */
  shadow: number;
  /** every so-manieth look into it is taken */
  stride: number;
}

export const GRAINS: readonly Grain[] = [
  { ratio: 1.5, shadow: 4096, stride: 1 },
  { ratio: 1, shadow: 2048, stride: 2 },
  { ratio: 0.72, shadow: 1536, stride: 3 },
];

/** `null`: the game finds it out by itself. */
export type Choice = 0 | 1 | 2 | null;

const KEPT = 'ol_picture';
const FOUND = 'ol_picture_found';
/** what the game found out is believed for so long: a laptop is not on its battery for ever */
const BELIEVED = 3 * 24 * 3600_000;
/** pictures a second that are enough, and how long they are counted (seconds) */
const ENOUGH = 40;
const COUNT = 4;
/** a longer wait than this between two pictures is no slow picture: the tab was away, or something was being loaded */
const AWAY = 0.3;

/** (a page that is driven by a script stays at the full picture, or two runs of a check would not look the same; `?pace` lets it find out) */
const DRIVEN = typeof navigator !== 'undefined' && navigator.webdriver && !new URLSearchParams(location.search).has('pace');
/** (checks only, and only in the dev build: `window.__cpuBound`, set to true or false before the page starts, forces `cpuBound` for an
 * A/B of what it changes; `v2_match --cpubound on|off` sets it. A built game has no such thing.) */
const FORCED: boolean | null =
  import.meta.env.DEV && typeof window !== 'undefined' && typeof (window as { __cpuBound?: unknown }).__cpuBound === 'boolean'
    ? (window as unknown as { __cpuBound: boolean }).__cpuBound
    : null;

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null): void => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* for this visit only */
  }
};
const asStep = (text: string | null | undefined): Choice => (text === '0' || text === '1' || text === '2' ? (Number(text) as 0 | 1 | 2) : null);

class Quality {
  private chosen: Choice = asStep(read(KEPT));
  private found: 0 | 1 | 2 = Quality.remembered();
  private readonly listeners = new Set<() => void>();

  // ---- counting
  private pictures = 0;
  private seconds = 0;
  /** nothing is counted before the time has gone down to this: it has just begun, or the step has just changed */
  private settle = 3;
  /** what a picture took before the first step down (seconds) */
  private slow = 0;
  /** going down has not helped: it is not the drawing that is slow, and the full picture stays */
  private inVain = false;

  private static remembered(): 0 | 1 | 2 {
    const [step, at] = (read(FOUND) ?? '').split('@');
    return DRIVEN || Date.now() - Number(at) > BELIEVED ? 0 : (asStep(step) ?? 0);
  }

  /** What the player has set. */
  get choice(): Choice {
    return this.chosen;
  }

  set choice(choice: Choice) {
    this.chosen = choice;
    write(KEPT, choice === null ? null : String(choice));
    this.found = 0;
    write(FOUND, null);
    this.inVain = false;
    this.again();
    this.tell();
  }

  get step(): 0 | 1 | 2 {
    return this.chosen ?? this.found;
  }

  /** The picture has been slow and fewer pixels did not help: it is the processor (Stage draws the lamp's shadows less often). */
  get cpuBound(): boolean {
    return FORCED ?? this.inVain;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Every picture of the finished stage: how long after the one before it. */
  frame(seconds: number): void {
    if (DRIVEN || FORCED !== null || this.chosen !== null || this.inVain) return;
    if (seconds > AWAY || document.hidden) {
      this.again(1.5);
      return;
    }
    if (this.settle > 0) {
      this.settle -= seconds;
      return;
    }
    this.pictures += 1;
    this.seconds += seconds;
    if (this.seconds < COUNT) return;
    const each = this.seconds / this.pictures;
    this.again(0);
    if (each <= 1 / ENOUGH) return;
    if (this.found === 0) this.slow = each;
    if (this.found < GRAINS.length - 1) this.found = (this.found + 1) as 1 | 2;
    else if (this.slow > 0 && each > this.slow * 0.88) {
      this.inVain = true;
      this.found = 0;
    } else return;
    this.again(1.5);
    write(FOUND, this.found === 0 ? null : `${this.found}@${Date.now()}`);
    this.tell();
  }

  private again(settle = 1.5): void {
    this.pictures = this.seconds = 0;
    this.settle = settle;
  }

  private tell(): void {
    this.listeners.forEach((listener) => listener());
  }
}

export const quality = new Quality();
if (typeof window !== 'undefined') Object.assign(window, { __quality: quality }); // for checks
