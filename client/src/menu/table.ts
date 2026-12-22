import type { PublicGameState, PublicSeat } from '../../../shared/protocol.ts';

/** Who sits round the table while the menus are up. The player's own seat is empty to look at: they look out of it. */
const REGULARS = ['char_f1', 'char_m2', 'char_m3', 'char_f3'];

/**
 * The table behind the menus: three of the regulars, never the one the player goes as. It is a table that has not
 * begun: no cards, no phones up. What the player wears changes nothing here, so nobody is loaded twice.
 */
export function menuTable(playerCharId: string | undefined): PublicGameState {
  const others = REGULARS.filter((charId) => charId !== playerCharId).slice(0, 3);
  // (the player's own seat only has to be somebody else: nobody sees them)
  const chars = ['char_m1', ...others];
  const seats: PublicSeat[] = chars.map((charId, seat) => ({
    seat,
    userId: null,
    name: '',
    bot: true,
    difficulty: 2,
    charId,
    outfitId: `outfit_${charId.slice(5)}_1`,
    alive: true,
    connected: true,
    handCount: 0,
    checkedApps: [],
    overtimeApp: null,
    energyDrinks: 0,
  }));
  return {
    roomId: 'menu',
    isPrivate: false,
    gameMode: 'classic',
    hostSeat: 0,
    phase: 'lobby',
    round: 1,
    targetCard: 'PRD',
    turnSeat: 2,
    deadlineMs: 0,
    pileCount: 0,
    lastPlay: null,
    reveal: null,
    chooserSeat: null,
    punishedSeat: null,
    punishQueue: [],
    phoneResult: null,
    currentBid: null,
    diceReveal: null,
    winnerSeat: null,
    rewardCoins: 0,
    rankDeltaWin: 0,
    rankDeltaLoss: 0,
    seats,
  };
}
