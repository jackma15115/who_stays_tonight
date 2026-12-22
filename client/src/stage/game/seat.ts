/**
 * The seat a player has in a running match, kept in the browser: a page that is loaded again (its picture gone, or by accident),
 * or a tab that was closed and opened again, leads back to it. The server holds the seat, and the ticket in the way in is good for
 * half an hour. The old look does not use it.
 */
export interface Seat<Way> {
  roomId: string;
  opts?: Way;
}
type Kept<Way> = Seat<Way> & { userId: string };
/** `tab`: who sits there now. `at`: when that was last so; 0: the tab has been closed. */
type Shared<Way> = Kept<Way> & { tab: string; at: number; since: number };

const KEY = 'ol_seat';
/** a tab says that it still sits there every so often; one that has not for a while (it crashed) has given the seat up */
const BEAT = 4000;
const LOST = 13_000;
const GOOD_FOR = 28 * 60_000;

const TAB = Math.random().toString(36).slice(2);
let timer: number | undefined;

const read = <Way>(): Shared<Way> | null => JSON.parse(localStorage.getItem(KEY) ?? 'null') as Shared<Way> | null;
const mark = (at: number): void => {
  try {
    const seat = read();
    if (seat?.tab === TAB) localStorage.setItem(KEY, JSON.stringify({ ...seat, at }));
  } catch {
    /* no storage */
  }
};
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => mark(0));
  window.addEventListener('pageshow', () => mark(Date.now()));
}

export function keepSeat<Way>(seat: Seat<Way>, userId: string): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...seat, userId }));
    const before = read<Way>();
    const since = before?.roomId === seat.roomId ? before.since : Date.now();
    localStorage.setItem(KEY, JSON.stringify({ ...seat, userId, tab: TAB, at: Date.now(), since }));
  } catch {
    /* no storage: a reload ends in the menus, as before */
  }
  window.clearInterval(timer);
  timer = window.setInterval(() => mark(Date.now()), BEAT);
}

export function dropSeat(): void {
  window.clearInterval(timer);
  try {
    sessionStorage.removeItem(KEY);
    // (another tab may sit somewhere else)
    if (read()?.tab === TAB) localStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}

/** Where this player still sits, once: it is asked for when the page has loaded. A seat that another tab has is that tab's. */
export function takeSeat<Way>(userId: string): Seat<Way> | null {
  try {
    const own = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Kept<Way> | null;
    const shared = read<Way>();
    const free = shared !== null && Date.now() - shared.at > LOST && Date.now() - shared.since < GOOD_FOR;
    sessionStorage.removeItem(KEY);
    if (free) localStorage.removeItem(KEY);
    const kept = own ?? (free ? shared : null);
    return kept && kept.userId === userId && kept.roomId ? { roomId: kept.roomId, opts: kept.opts } : null;
  } catch {
    return null;
  }
}
