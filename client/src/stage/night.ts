/**
 * The night on the wall clock: seconds since 23:52. It starts at 23:52 when the page opens and only ever goes forward. Towards dawn it
 * slows: from 05:30 it creeps after 06:00 and never gets there. A match's clock is the furthest of its people's clocks, as the server
 * has it from their pages (`PublicGameState.night`), run on from there the same way: the same on every page of the match, and never
 * behind a clock that one of them saw before. After the match each page goes on from where the match was.
 */

/** 06:00, which the clock never reaches, and 05:30, where it starts to slow (seconds since 23:52) */
export const DAWN = 6 * 3600 + 8 * 60;
const SLOW = DAWN - 30 * 60;

/** Where the clock is `seconds` after it showed `wall`. */
export function advance(wall: number, seconds: number): number {
  if (seconds <= 0) return wall;
  if (wall + seconds <= SLOW) return wall + seconds;
  const before = Math.max(0, SLOW - wall);
  const from = Math.max(wall, SLOW);
  return DAWN - (DAWN - from) * Math.exp(-(seconds - before) / (DAWN - SLOW));
}

/**
 * The clock as this page shows it now (Stage writes it every frame; the menus and the room's ping read it). A check may have the page
 * open later in the night (`window.__nightStart`, seconds since 23:52).
 */
const start = Number((globalThis as { __nightStart?: unknown }).__nightStart);
export const night = { wall: Number.isFinite(start) && start > 0 && start < DAWN ? start : 0 };

/** The time as a phone shows it ("00:07"), from seconds since 23:52. */
export function phoneTime(wall: number): string {
  const whole = Math.floor(23 * 3600 + 52 * 60 + wall) % 86400;
  return `${String(Math.floor(whole / 3600)).padStart(2, '0')}:${String(Math.floor(whole / 60) % 60).padStart(2, '0')}`;
}
