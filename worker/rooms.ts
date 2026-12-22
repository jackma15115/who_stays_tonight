import { CHARACTERS, getOutfitsForCharacter } from '../shared/catalog.ts';
import { TABLE_SIZE, type AiDifficulty, type GameMode } from '../shared/constants.ts';
import { randomHex, TICKET_TTL_MS } from './auth.ts';
import {
  allocateRoomOnCluster,
  buildRoomWsUrl,
  ClusterUnavailableError,
  getMasterCallbackUrl,
  getPublicBaseUrl,
  httpToWsOrigin,
  mintRoomTicket,
  parseServerMode,
} from './cluster.ts';
import type { Env } from './env.ts';
import { hintForPlayers } from './regions.ts';

export interface RoomSlotInit {
  userId: string | null;
  name: string;
  bot: boolean;
  difficulty: AiDifficulty;
  charId: string;
  outfitId: string;
}

export interface RoomInit {
  roomId: string;
  isPrivate: boolean;
  gameMode: GameMode;
  aiDifficulty?: AiDifficulty;
  code?: string;
  masterCallbackUrl?: string;
  slots: RoomSlotInit[];
}

export interface MatchMember {
  userId: string;
  name: string;
  charId: string;
  outfitId: string;
  lat: number;
  lon: number;
  region?: string;
}

export interface CreateMatchRoomOptions {
  originUrl?: string;
  preferredRegion?: string;
}

export function parseGameMode(raw: unknown): GameMode {
  if (raw === 'devil' || raw === 'chaos' || raw === 'dice' || raw === 'items') return raw;
  return 'classic';
}

export function parseAiDifficulty(raw: unknown, fallback: AiDifficulty = 1): AiDifficulty {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(3, Math.trunc(n))) as AiDifficulty;
}

const BOT_POOL = [
  { zh: '[AI] 通宵王', en: '[AI] Midnight-K' },
  { zh: '[AI] 甩锅侠', en: '[AI] BlameBot' },
  { zh: '[AI] 冰美式', en: '[AI] IcedLatte' },
  { zh: '[AI] 画饼哥', en: '[AI] SynergyAI' },
  { zh: '[AI] 摸鱼王', en: '[AI] QuietQuit' },
  { zh: '[AI] 复盘姐', en: '[AI] RetroBot' },
];

/**
 * What AI players may dress up in: the catalogue's slots that stand for caveman, socialite and cosplay (see
 * client/src/stage/game/outfits.ts). Slot 1 is what they wear anyway. The same in go-server/internal/catalog.
 */
const DRESSED_SLOTS = [2, 4, 5];
/** At most this many of them at one table: the office stays an office. */
const MAX_DRESSED_BOTS = 2;

/** How many of these seats are AI players in something other than their usual clothes. */
export function countDressedBots(seats: readonly { bot: boolean; outfitId: string }[]): number {
  return seats.filter((seat) => seat.bot && !seat.outfitId.endsWith('_1')).length;
}

/** `dressedBots`: how many AI players at the table are dressed up already. */
export function makeBotSlot(difficulty: AiDifficulty, usedCharIds: Set<string>, dressedBots: number): RoomSlotInit {
  const validDiff = parseAiDifficulty(difficulty, 1);
  const pool = CHARACTERS.filter((c) => !usedCharIds.has(c.id));
  const ch = (pool.length ? pool : CHARACTERS)[Math.floor(Math.random() * (pool.length || CHARACTERS.length))];
  usedCharIds.add(ch.id);
  const outfits = getOutfitsForCharacter(ch.id);
  // half of the time their usual clothes, otherwise one of the three with equal chance
  const slot = dressedBots < MAX_DRESSED_BOTS && Math.random() < 0.5 ? DRESSED_SLOTS[Math.floor(Math.random() * DRESSED_SLOTS.length)] : 1;
  const outfit = outfits.find((o) => o.id.endsWith(`_${slot}`)) ?? outfits[0];
  return {
    userId: null,
    name: `[AI] ${ch.name.zh} (Lv.${validDiff + 1})`,
    bot: true,
    difficulty: validDiff,
    charId: ch.id,
    outfitId: outfit.id,
  };
}

/**
 * Create a 4-seat Room (locally in ALL_IN_ONE mode, or via healthy GAME_UNIT in GAME_MASTER mode)
 * and return one signed self-contained RoomTicket + unitUrl + wsUrls per human member.
 */
export async function createMatchRoom(
  env: Env,
  members: MatchMember[],
  botDifficulty: AiDifficulty = 1,
  gameMode: GameMode = 'classic',
  opts: CreateMatchRoomOptions = {},
): Promise<{ roomId: string; tickets: string[]; unitUrl: string; wsUrls: string[] }> {
  const validDiff = parseAiDifficulty(botDifficulty, 1);
  const validMode = parseGameMode(gameMode);
  const roomId = 'm-' + randomHex(8);

  const usedChars = new Set(members.map((m) => m.charId));
  const slots: RoomSlotInit[] = members.map((m) => ({
    userId: m.userId,
    name: m.name,
    bot: false,
    difficulty: validDiff,
    charId: m.charId,
    outfitId: m.outfitId,
  }));
  while (slots.length < TABLE_SIZE) {
    slots.push(makeBotSlot(validDiff, usedChars, countDressedBots(slots)));
  }

  const serverMode = parseServerMode(env.SERVER_MODE);
  const fallbackOrigin = opts.originUrl || env.PUBLIC_URL || 'http://127.0.0.1:8788';

  if (serverMode === 'GAME_MASTER') {
    const masterCallbackUrl = getMasterCallbackUrl(env, fallbackOrigin);
    const preferredRegion = opts.preferredRegion || members[0]?.region || env.REGION;
    const alloc = await allocateRoomOnCluster(
      env,
      {
        roomId,
        isPrivate: false,
        gameMode: validMode,
        aiDifficulty: validDiff,
        masterCallbackUrl,
        slots,
      },
      preferredRegion,
    );
    if (!alloc.ok) {
      if (alloc.status === 503) throw new ClusterUnavailableError(alloc.error);
      throw new Error(`cluster room allocate failed (${alloc.status}): ${alloc.error}`);
    }
    const tickets = members.map((m) => {
      const t = alloc.data.tickets?.[m.userId];
      if (!t) throw new Error(`missing join ticket from GAME_UNIT for user ${m.userId}`);
      return t;
    });
    const wsUrls = tickets.map((t) => buildRoomWsUrl(alloc.data.wsBaseUrl, roomId, t));
    return { roomId, tickets, unitUrl: alloc.data.unitUrl, wsUrls };
  }

  // ALL_IN_ONE local RoomDO creation
  const hint = hintForPlayers(members);
  const stub = env.ROOM.get(env.ROOM.idFromName(roomId), { locationHint: hint });
  const init: RoomInit = {
    roomId,
    isPrivate: false,
    gameMode: validMode,
    aiDifficulty: validDiff,
    slots,
  };
  const res = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify(init) });
  if (!res.ok) throw new Error('room init failed ' + res.status);

  const exp = Date.now() + TICKET_TTL_MS;
  const tickets = await Promise.all(
    members.map((m, i) =>
      mintRoomTicket(env.GAME_SECRET, {
        roomId,
        userId: m.userId,
        name: m.name,
        charId: m.charId,
        outfitId: m.outfitId,
        slot: i,
        expMs: exp,
      }),
    ),
  );
  const unitUrl = getPublicBaseUrl(env, fallbackOrigin);
  const wsBaseUrl = httpToWsOrigin(unitUrl);
  const wsUrls = tickets.map((t) => buildRoomWsUrl(wsBaseUrl, roomId, t));
  return { roomId, tickets, unitUrl, wsUrls };
}
