/**
 * Whether somebody still gets a word of help at the table: in the first match of a new account, each line once, kept in the browser.
 * It can be switched in the settings; switched on again it starts from the beginning. No import of the stage here: the menus use it too.
 */
const KEY = 'ol_first_match';

interface Kept {
  /** switched off by hand */
  off?: boolean;
  /** asked for again by hand, by whoever has played before */
  again?: boolean;
  /** whose lines are kept, and which they have had */
  who?: string;
  had?: string[];
  /** their first match is over */
  over?: boolean;
  /** they had played nothing when they were first seen here (a dice match before the first card match leaves it so) */
  fresh?: boolean;
}

const read = (): Kept => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return kept && typeof kept === 'object' ? (kept as Kept) : {};
  } catch {
    return {};
  }
};

class FirstMatch {
  private kept = read();
  private who = '';
  private fresh = false;
  private readonly listeners = new Set<() => void>();

  /** The account that plays here, and how many matches it has behind it. */
  player(id: string | undefined, played: number): void {
    if (!id) return;
    const fresh = played === 0 || (this.kept.who === id && this.kept.fresh === true);
    if (id === this.who && this.fresh === fresh) return;
    this.who = id;
    this.fresh = fresh;
    if (this.kept.who !== id) this.keep({ off: this.kept.off, again: this.kept.again, who: id, fresh: played === 0 });
    else if (played === 0 && !this.kept.fresh) this.keep({ ...this.kept, fresh: true });
    else this.listeners.forEach((listener) => listener());
  }

  readonly on = (): boolean => !this.kept.off && this.who !== '' && (this.kept.again === true || (this.fresh && !this.kept.over));

  had(line: string): boolean {
    return this.kept.had?.includes(line) === true;
  }

  told(line: string): void {
    if (!this.had(line)) this.keep({ ...this.kept, had: [...(this.kept.had ?? []), line] });
  }

  /** The match has been played to its end. */
  over(): void {
    if (this.on()) this.keep({ ...this.kept, over: true, again: false });
  }

  readonly toggle = (): void => {
    this.keep(this.on() ? { ...this.kept, off: true, again: false } : { who: this.who, again: true });
  };

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private keep(kept: Kept): void {
    this.kept = kept;
    try {
      localStorage.setItem(KEY, JSON.stringify(kept));
    } catch {
      /* for this visit only */
    }
    this.listeners.forEach((listener) => listener());
  }
}

export const firstMatch = new FirstMatch();
