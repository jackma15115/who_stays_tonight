/**
 * What the stage has shown so far, for the parts of the interface that are React (`MatchHud`): they must not run ahead
 * of the scene. No import of the stage here, so the page can read it before the stage is loaded.
 */
export interface StageNews {
  /** the win and the losses have played: the paper can come */
  ended: boolean;
  /** the wall clock when the match ended, as HH:MM */
  clock: string;
  /** the player's phone is up before their eyes */
  reading: boolean;
  /** on a phone held sideways: the side the paper goes to (null: by who won), and whether that has been worked out */
  side: 'left' | 'right' | null;
  placed: boolean;
}

let news: StageNews = { ended: false, clock: '', reading: false, side: null, placed: false };
const listeners = new Set<() => void>();

export const stageNews = {
  get: (): StageNews => news,
  set(next: Partial<StageNews>): void {
    if (!Object.entries(next).some(([key, value]) => news[key as keyof StageNews] !== value)) return;
    news = { ...news, ...next };
    listeners.forEach((listener) => listener());
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
