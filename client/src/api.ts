import { CHARACTERS, OUTFITS } from '@shared/catalog.ts';
import { MATCH_HEARTBEAT_MS, PROTOCOL_VERSION, type AiDifficulty, type GameMode, type Lang } from '@shared/constants.ts';
import type {
  AuthResponse,
  FriendItem,
  LeaderboardEntry,
  MatchServerMsg,
  RoomInviteItem,
  RoomServerMsg,
  UserProfile,
} from '@shared/protocol.ts';

export type AIDifficulty = AiDifficulty;

export interface HealthResponse {
  ok: boolean;
  runtime?: 'worker' | 'golang';
  serverMode?: 'ALL_IN_ONE' | 'GAME_MASTER' | 'GAME_UNIT';
  region?: string;
}

export interface CreateRoomResponse {
  code: string;
  roomCode?: string;
  roomId: string;
  gameMode?: GameMode;
  ticket?: string;
  unitUrl?: string;
  wsUrl?: string;
}

export interface JoinRoomResponse {
  roomId: string;
  code: string;
  roomCode: string;
  gameMode: GameMode;
  ticket?: string;
  unitUrl?: string;
  wsUrl?: string;
}

export interface StartSoloResponse {
  roomId: string;
  ticket: string;
  gameMode?: GameMode;
  aiDifficulty?: AiDifficulty;
  unitUrl?: string;
  wsUrl?: string;
}

export type MatchServerMsgWithRouting =
  | Exclude<MatchServerMsg, { t: 'matched' }>
  | (Extract<MatchServerMsg, { t: 'matched' }> & {
      unitUrl?: string;
      wsUrl?: string;
    });

export interface LeaderboardEntryRow extends LeaderboardEntry {
  gamesPlayed?: number;
}

export interface MyRankSummary {
  rank: number | null;
  userId: string;
  username: string;
  rankPoints: number;
  wins: number;
  gamesPlayed?: number;
  region: string;
  equippedCharId?: string;
}

export interface LeaderboardResponse {
  scope: 'global' | 'region';
  region?: string;
  entries: LeaderboardEntryRow[];
  myRank?: MyRankSummary | null;
}

export interface FriendsResponse {
  friends: FriendItem[];
  invites: RoomInviteItem[];
  incomingRequests: FriendItem[];
  outgoingRequests: FriendItem[];
  roomInvites: RoomInviteItem[];
}

export interface RecentMatchItem {
  id: string;
  roomId: string;
  gameMode: GameMode;
  won: boolean;
  rankDelta: number;
  coinsEarned: number;
  playedAt: number;
  mode?: string;
  humanCount?: number;
  winnerUserId?: string | null;
  rewardCoins?: number;
  endedAt?: number;
}

export interface RecentMatchesResponse {
  matches: RecentMatchItem[];
}

export interface RegionDetectResponse {
  region: string;
  colo?: string;
  lat?: number;
  lon?: number;
  country?: string;
  regions?: string[];
}

interface RawLeaderboardPayload {
  scope?: 'global' | 'region';
  region?: string;
  entries?: LeaderboardEntryRow[];
  myRank?: number | MyRankSummary | null;
  myEntry?: LeaderboardEntryRow | null;
}

interface RawFriendsPayload {
  friends?: FriendItem[];
  incomingRequests?: FriendItem[];
  outgoingRequests?: FriendItem[];
  invites?: RoomInviteItem[];
  roomInvites?: RoomInviteItem[];
}

interface RawRecentMatchPayload {
  id?: string;
  roomId: string;
  winnerUserId?: string | null;
  mode?: string;
  gameMode?: GameMode;
  humanCount?: number;
  rewardCoins?: number;
  coinsEarned?: number;
  rankDelta?: number;
  endedAt?: number;
  playedAt?: number;
  won?: boolean;
}

const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
// The server's address: `apiBase` in config.js (set after the build), else the build's VITE_API_BASE, else this page's own host.
const runtimeBase = (globalThis as { GAME_CONFIG?: { apiBase?: string } }).GAME_CONFIG?.apiBase?.trim();
const API_BASE = (runtimeBase || metaEnv?.VITE_API_BASE || '').replace(/\/$/, '');

function httpUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem('ol_token');
  } catch {
    return null;
  }
}

export function wsUrl(path: string): string {
  if (API_BASE) {
    return API_BASE.replace(/^http/i, 'ws') + path;
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}${path}`;
}

function normalizeGameMode(mode?: string): GameMode {
  if (mode === 'devil' || mode === 'chaos' || mode === 'dice' || mode === 'items') return mode;
  return 'classic';
}

async function reqJson<T>(
  path: string,
  opts: { method?: string; token?: string | null; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const resolvedToken = opts.token !== undefined ? opts.token : getStoredToken();
  if (resolvedToken) headers['authorization'] = `Bearer ${resolvedToken}`;
  const res = await fetch(httpUrl(path), {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export const api = {
  getHealth(): Promise<HealthResponse> {
    return reqJson('/api/health', { token: null });
  },

  register(username: string, password: string, lang: Lang, region?: string): Promise<AuthResponse> {
    const body: Record<string, unknown> = { username, password, lang };
    if (region) body.region = region;
    return reqJson('/api/auth/register', { method: 'POST', token: null, body });
  },

  login(username: string, password: string, region?: string): Promise<AuthResponse> {
    const body: Record<string, unknown> = { username, password };
    if (region) body.region = region;
    return reqJson('/api/auth/login', { method: 'POST', token: null, body });
  },

  getRegion(): Promise<RegionDetectResponse> {
    return reqJson('/api/region', { token: null });
  },

  profile(token?: string | null): Promise<{ user: UserProfile }> {
    return reqJson('/api/profile', { token });
  },

  setLang(token: string, lang: Lang): Promise<{ ok: boolean }> {
    return reqJson('/api/lang', { method: 'POST', token, body: { lang } });
  },

  getShop(): Promise<{ characters: typeof CHARACTERS; outfits: typeof OUTFITS }> {
    return reqJson('/api/shop', { token: null });
  },

  buyItem(token: string, itemId: string): Promise<{ user: UserProfile }> {
    return reqJson('/api/shop/buy', { method: 'POST', token, body: { itemId } });
  },

  equip(token: string, charId: string, outfitId: string): Promise<{ user: UserProfile }> {
    return reqJson('/api/equip', { method: 'POST', token, body: { charId, outfitId } });
  },

  createRoom(
    token: string,
    gameMode: GameMode = 'classic',
    aiDifficulty: AIDifficulty = 1,
  ): Promise<CreateRoomResponse> {
    return reqJson('/api/room', {
      method: 'POST',
      token,
      body: { gameMode, aiDifficulty, difficulty: aiDifficulty },
    });
  },

  createPrivateRoom(
    token: string,
    gameMode: GameMode = 'classic',
    aiDifficulty: AIDifficulty = 1,
  ): Promise<CreateRoomResponse> {
    return this.createRoom(token, gameMode, aiDifficulty);
  },

  joinRoom(token: string, roomCode: string): Promise<JoinRoomResponse> {
    const clean = roomCode.trim().toUpperCase().replace(/^C-/, '');
    return reqJson('/api/room/join', {
      method: 'POST',
      token,
      body: { roomCode: clean, code: clean },
    });
  },

  startSolo(
    token: string,
    gameMode: GameMode = 'classic',
    aiDifficulty: AIDifficulty = 1,
  ): Promise<StartSoloResponse> {
    return reqJson('/api/solo', {
      method: 'POST',
      token,
      body: { gameMode, aiDifficulty, difficulty: aiDifficulty },
    });
  },

  createSoloRoom(
    token: string,
    difficulty: AIDifficulty = 1,
    gameMode: GameMode = 'classic',
  ): Promise<StartSoloResponse> {
    return this.startSolo(token, gameMode, difficulty);
  },

  async getLeaderboard(
    scope: 'global' | 'region',
    region?: string,
    token?: string | null,
  ): Promise<LeaderboardResponse> {
    const q = new URLSearchParams({ scope });
    if (scope === 'region' && region) q.set('region', region);
    const raw = await reqJson<RawLeaderboardPayload>(`/api/leaderboard?${q.toString()}`, { token });
    const entries = Array.isArray(raw.entries) ? raw.entries : [];

    let myRank: MyRankSummary | null = null;
    if (raw.myEntry && typeof raw.myEntry === 'object') {
      myRank = {
        ...raw.myEntry,
        rank: typeof raw.myRank === 'number' ? raw.myRank : raw.myEntry.rank ?? null,
      };
    } else if (raw.myRank && typeof raw.myRank === 'object') {
      myRank = raw.myRank;
    }

    return {
      scope: raw.scope === 'region' ? 'region' : scope,
      region: raw.region ?? region,
      entries,
      myRank,
    };
  },

  async getFriends(token?: string | null): Promise<FriendsResponse> {
    const raw = await reqJson<RawFriendsPayload>('/api/friends', { token });
    const baseFriends = Array.isArray(raw.friends) ? raw.friends : [];
    const incomingRaw = Array.isArray(raw.incomingRequests)
      ? raw.incomingRequests.map((f) => ({ ...f, status: f.status ?? ('pending_in' as const) }))
      : [];
    const outgoingRaw = Array.isArray(raw.outgoingRequests)
      ? raw.outgoingRequests.map((f) => ({ ...f, status: f.status ?? ('pending_out' as const) }))
      : [];

    const uniqueMap = new Map<string, FriendItem>();
    for (const item of [...baseFriends, ...incomingRaw, ...outgoingRaw]) {
      if (item && item.userId && !uniqueMap.has(item.userId)) {
        uniqueMap.set(item.userId, item);
      }
    }
    const mergedFriends = Array.from(uniqueMap.values());
    const normalizedInvites = Array.isArray(raw.invites)
      ? raw.invites
      : Array.isArray(raw.roomInvites)
        ? raw.roomInvites
        : [];

    return {
      friends: mergedFriends,
      invites: normalizedInvites,
      incomingRequests: mergedFriends.filter((f) => f.status === 'pending_in'),
      outgoingRequests: mergedFriends.filter((f) => f.status === 'pending_out'),
      roomInvites: normalizedInvites,
    };
  },

  sendFriendRequest(username: string, token?: string | null): Promise<{ ok: boolean; status?: string }> {
    return reqJson('/api/friends/request', {
      method: 'POST',
      token,
      body: { username },
    });
  },

  respondFriendRequest(
    requesterId: string,
    accept: boolean,
    token?: string | null,
  ): Promise<{ ok: boolean }> {
    return reqJson('/api/friends/respond', {
      method: 'POST',
      token,
      body: { requesterId, accept },
    });
  },

  removeFriend(friendId: string, token?: string | null): Promise<{ ok: boolean }> {
    return reqJson('/api/friends/remove', {
      method: 'POST',
      token,
      body: { friendId },
    });
  },

  inviteFriend(
    friendId: string,
    roomId: string,
    roomCode: string,
    gameMode: GameMode,
    token?: string | null,
  ): Promise<{ ok: boolean; inviteId?: string }> {
    return reqJson('/api/friends/invite', {
      method: 'POST',
      token,
      body: { friendId, roomId, roomCode, gameMode },
    });
  },

  dismissInvite(inviteId: string, token?: string | null): Promise<{ ok: boolean }> {
    return reqJson('/api/friends/invite/dismiss', {
      method: 'POST',
      token,
      body: { inviteId },
    });
  },

  async getRecentMatches(token?: string | null): Promise<RecentMatchesResponse> {
    const raw = await reqJson<{ matches?: RawRecentMatchPayload[] }>('/api/matches', { token });
    const list = Array.isArray(raw.matches) ? raw.matches : [];
    const matches: RecentMatchItem[] = list.map((r) => {
      const won = Boolean(r.won);
      return {
        id: r.id ?? r.roomId,
        roomId: r.roomId,
        gameMode: normalizeGameMode(r.gameMode),
        won,
        rankDelta: r.rankDelta ?? (won ? 25 : -15),
        coinsEarned: r.coinsEarned ?? r.rewardCoins ?? 0,
        playedAt: r.playedAt ?? r.endedAt ?? Date.now(),
        mode: r.mode,
        humanCount: r.humanCount,
        winnerUserId: r.winnerUserId,
        rewardCoins: r.rewardCoins,
        endedAt: r.endedAt,
      };
    });
    return { matches };
  },

  getMatchWsUrl(token: string, gameMode: GameMode = 'classic'): string {
    const q = new URLSearchParams({
      v: String(PROTOCOL_VERSION),
      token,
      mode: gameMode,
      gameMode,
    });
    return wsUrl(`/ws/match?${q.toString()}`);
  },

  getRoomWsUrl(
    roomId: string,
    token: string,
    ticket?: string | null,
    directWsUrl?: string | null,
    unitUrl?: string | null,
  ): string {
    const trimmedDirect = directWsUrl?.trim();
    if (trimmedDirect) {
      const fallbackBase =
        API_BASE && /^https?:\/\//i.test(API_BASE)
          ? API_BASE
          : typeof location !== 'undefined' && location.href
            ? location.href
            : 'http://127.0.0.1';
      const preNormalized = trimmedDirect
        .replace(/^http:\/\//i, 'ws://')
        .replace(/^https:\/\//i, 'wss://');
      const parsed = new URL(preNormalized, fallbackBase);
      if (!parsed.searchParams.get('v')) {
        parsed.searchParams.set('v', String(PROTOCOL_VERSION));
      }
      if (ticket && !parsed.searchParams.get('ticket')) {
        parsed.searchParams.set('ticket', ticket);
      }
      if (token && !parsed.searchParams.get('token')) {
        parsed.searchParams.set('token', token);
      }
      return parsed
        .toString()
        .replace(/^http:\/\//i, 'ws://')
        .replace(/^https:\/\//i, 'wss://');
    }

    const q = new URLSearchParams({
      v: String(PROTOCOL_VERSION),
      token,
    });
    if (ticket) q.set('ticket', ticket);

    const trimmedUnit = unitUrl?.trim();
    if (trimmedUnit) {
      const wsBase = trimmedUnit.replace(/^http/i, 'ws').replace(/\/$/, '');
      return `${wsBase}/ws/room/${encodeURIComponent(roomId)}?${q.toString()}`;
    }

    return wsUrl(`/ws/room/${encodeURIComponent(roomId)}?${q.toString()}`);
  },

  openMatchWs(
    token: string,
    onMsg: (m: MatchServerMsgWithRouting) => void,
    onClose?: () => void,
    gameMode: GameMode = 'classic',
  ): WebSocket {
    const ws = new WebSocket(this.getMatchWsUrl(token, gameMode));
    // (still here: a page that is gone stops saying so, and the queue drops it instead of matching it)
    const beat = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'ping' }));
    }, MATCH_HEARTBEAT_MS);
    ws.onmessage = (e) => {
      try {
        onMsg(JSON.parse(e.data) as MatchServerMsgWithRouting);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = () => {
      window.clearInterval(beat);
      onClose?.();
    };
    return ws;
  },

  openRoomWs(
    roomId: string,
    token: string,
    ticket: string | null | undefined,
    onMsg: (m: RoomServerMsg) => void,
    onClose?: () => void,
    directWsUrl?: string | null,
    unitUrl?: string | null,
  ): WebSocket {
    const ws = new WebSocket(this.getRoomWsUrl(roomId, token, ticket, directWsUrl, unitUrl));
    ws.onmessage = (e) => {
      try {
        onMsg(JSON.parse(e.data) as RoomServerMsg);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = () => onClose?.();
    return ws;
  },
};
