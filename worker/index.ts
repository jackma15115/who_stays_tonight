// Overtime Liars API Worker v2 — 3 Deployment Modes (ALL_IN_ONE | GAME_MASTER | GAME_UNIT)
// Health & Internal Cluster Protocol (Worker <-> Go byte-compatible):
//   GET  /api/health
//   GET  /internal/health         (GAME_UNIT | ALL_IN_ONE, X-Cluster-Secret)
//   POST /internal/rooms/allocate (GAME_UNIT | ALL_IN_ONE, X-Cluster-Secret)
//   POST /internal/rooms/join-token (GAME_UNIT | ALL_IN_ONE, X-Cluster-Secret)
//   POST /internal/matches/settle (GAME_MASTER | ALL_IN_ONE, X-Cluster-Secret)
// Auth, Profile, Shop, Social & Matchmaking (GAME_MASTER | ALL_IN_ONE):
//   POST /api/register (alias: /api/auth/register)
//   POST /api/login    (alias: /api/auth/login)
//   GET  /api/me       (alias: /api/profile)
//   POST /api/lang
//   GET  /api/catalog  (alias: /api/shop)
//   POST /api/shop/buy
//   POST /api/shop/equip (alias: /api/equip)
//   GET  /api/matches
//   GET  /api/region
//   GET  /api/leaderboard
//   GET  /api/friends, POST /api/friends/{request,respond,remove,invite,invite/dismiss}
//   POST /api/room, POST /api/room/join, POST /api/solo
//   GET  /ws/match?token=...&gameMode=...
// Room Gameplay WebSocket (GAME_UNIT | ALL_IN_ONE; returns 421 on GAME_MASTER):
//   GET  /ws/room/:roomId?ticket=... (DB-free self-contained 30m reconnectable ticket auth)
import { CHARACTERS, OUTFITS } from '../shared/catalog.ts';
import { OUTDATED_MSG, PROTOCOL_VERSION, type Lang } from '../shared/constants.ts';
import { signToken, TICKET_TTL_MS, USER_TTL_MS, verifyToken, type RoomTicket, type UserToken } from './auth.ts';
import {
  allocateRoomOnCluster,
  buildRoomWsUrl,
  ClusterUnavailableError,
  getMasterCallbackUrl,
  getPublicBaseUrl,
  getUnitMetrics,
  httpToWsOrigin,
  mintRoomTicket,
  parseServerMode,
  pullJoinTokenFromCluster,
  verifyClusterSecret,
  type ClusterSettleRequest,
  type UnitAllocateRequest,
  type UnitAllocateResponse,
  type UnitHealthResponse,
  type UnitJoinTokenRequest,
  type UnitJoinTokenResponse,
} from './cluster.ts';
import {
  buyCatalogItem,
  createRoomInvite,
  dismissRoomInvite,
  equipLoadout,
  getFriendsAndInvites,
  getLeaderboard,
  getRecentMatches,
  getUserProfile,
  loginUser,
  registerUser,
  removeFriend,
  respondFriendRequest,
  sendFriendRequest,
  settleMatch,
  updateLang,
} from './db.ts';
import {
  H_CHAR,
  H_COLO,
  H_LAT,
  H_LON,
  H_MM,
  H_NAME,
  H_ORIGIN_URL,
  H_OUTFIT,
  H_REGION,
  H_TICKET_NONCE,
  H_TICKET_SLOT,
  H_USER,
  json,
  type Env,
} from './env.ts';
import { createDoBackedD1, MasterStoreDO, resolveMasterDb } from './masterStore.ts';
import { REGIONS, regionFromCf } from './regions.ts';
import { createMatchRoom, parseAiDifficulty, parseGameMode, type RoomInit, type RoomSlotInit } from './rooms.ts';

export { MatchmakerDO, GlobalMatchDO } from './matchmaker.ts';
export { MasterStoreDO };
export { RoomDO } from './room.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function getDb(env: Env): D1Database {
  if (env.DB) return env.DB;
  if (env.MASTER_STORE) return createDoBackedD1(env.MASTER_STORE);
  throw new Error('Missing database binding: configure D1 (DB) or Durable Object (MASTER_STORE)');
}

function normalizeRoomId(raw: string): string {
  const s = raw.trim();
  if (/^[cC]-/.test(s)) return 'c-' + s.slice(2).toUpperCase();
  return s;
}

function allowedOrigin(env: Env, origin: string | null): boolean {
  if (!origin) return env.ENVIRONMENT === 'dev';
  const list = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.includes('*') || list.includes(origin);
}

function cors(env: Env, req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  if (!origin || !allowedOrigin(env, origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization, x-cluster-secret',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function outdatedSocket(): Response {
  const pair = new WebSocketPair();
  const server = pair[1];
  server.accept();
  server.send(JSON.stringify({ t: 'error', msg: OUTDATED_MSG }));
  server.close(4009, 'outdated');
  return new Response(null, { status: 101, webSocket: pair[0] });
}

function geo(env: Env, req: Request, url: URL) {
  const dbg = env.ENVIRONMENT === 'dev' ? url.searchParams.get('debugRegion') : null;
  const g = regionFromCf(req.cf as Record<string, unknown> | undefined, dbg);
  const configuredRegion = env.REGION?.trim();
  if (!dbg && configuredRegion) {
    const known = REGIONS[configuredRegion];
    return {
      ...g,
      region: configuredRegion,
      lat: known ? known.lat : g.lat,
      lon: known ? known.lon : g.lon,
    };
  }
  return g;
}

function extractBearer(req: Request, url: URL): string | null {
  const auth = req.headers.get('authorization');
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return url.searchParams.get('token');
}

async function userFrom(env: Env, req: Request, url: URL): Promise<UserToken | null> {
  return verifyToken<UserToken>(env.GAME_SECRET, extractBearer(req, url), 'u');
}

function normalizeSettleMode(raw: string | undefined, participantCount: number): 'online' | 'private' | 'solo' {
  if (raw === 'online' || raw === 'private' || raw === 'solo') return raw;
  return participantCount >= 2 ? 'online' : 'solo';
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const ch = cors(env, req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: ch });

    const serverMode = parseServerMode(env.SERVER_MODE);

    try {
      // =======================================================================
      // 1. Public Health Endpoint (All 3 Modes)
      // =======================================================================
      if (url.pathname === '/api/health' && req.method === 'GET') {
        const g = geo(env, req, url);
        return json(
          {
            ok: true,
            runtime: 'worker',
            serverMode,
            region: g.region,
          },
          200,
          ch,
        );
      }

      if (url.pathname === '/' && req.method === 'GET') {
        const g = geo(env, req, url);
        return json(
          {
            service: 'overtime-liars-api',
            version: 2,
            ok: true,
            runtime: 'worker',
            serverMode,
            region: g.region,
          },
          200,
          ch,
        );
      }

      // =======================================================================
      // 2. Internal Distributed Cluster Endpoints (X-Cluster-Secret Required)
      // =======================================================================
      if (url.pathname.startsWith('/internal/')) {
        if (!verifyClusterSecret(env, req)) {
          return json({ ok: false, error: 'unauthorized cluster request' }, 401, ch);
        }

        if (url.pathname === '/internal/health' && req.method === 'GET') {
          if (serverMode === 'GAME_MASTER') {
            return json({ ok: false, error: 'Endpoint only available on GAME_UNIT or ALL_IN_ONE' }, 404, ch);
          }
          const g = geo(env, req, url);
          const publicUrl = getPublicBaseUrl(env, url.origin);
          const wsBaseUrl = httpToWsOrigin(publicUrl);
          const { activeRooms, activePlayers } = getUnitMetrics();
          const payload: UnitHealthResponse = {
            ok: true,
            runtime: 'worker',
            mode: serverMode,
            region: g.region,
            publicUrl,
            wsBaseUrl,
            activeRooms,
            activePlayers,
            ts: Date.now(),
          };
          return json(payload, 200, ch);
        }

        if (url.pathname === '/internal/rooms/allocate' && req.method === 'POST') {
          if (serverMode === 'GAME_MASTER') {
            return json({ ok: false, error: 'Endpoint only available on GAME_UNIT or ALL_IN_ONE' }, 404, ch);
          }
          const body = (await req.json().catch(() => ({}))) as Partial<UnitAllocateRequest>;
          const roomId = normalizeRoomId(String(body.roomId ?? ''));
          if (!roomId || !Array.isArray(body.slots)) {
            return json({ ok: false, error: 'roomId and slots are required' }, 400, ch);
          }

          const gameMode = parseGameMode(body.gameMode);
          const aiDifficulty = parseAiDifficulty(body.aiDifficulty, 1);
          const slots: RoomSlotInit[] = body.slots.map((s) => ({
            userId: s.userId ?? null,
            name: String(s.name ?? 'Player'),
            bot: Boolean(s.bot),
            difficulty: parseAiDifficulty(s.difficulty, aiDifficulty),
            charId: String(s.charId ?? 'char_m1'),
            outfitId: String(s.outfitId ?? 'outfit_m1_1'),
          }));

          const g = geo(env, req, url);
          const hint = REGIONS[g.region]?.hint;
          const stub = env.ROOM.get(env.ROOM.idFromName(roomId), hint ? { locationHint: hint } : undefined);
          const init: RoomInit = {
            roomId,
            isPrivate: Boolean(body.isPrivate),
            gameMode,
            aiDifficulty,
            code: body.code ? String(body.code) : undefined,
            masterCallbackUrl: body.masterCallbackUrl ? String(body.masterCallbackUrl) : undefined,
            slots,
          };
          const initRes = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify(init) });
          if (!initRes.ok) {
            const errData = (await initRes.json().catch(() => ({}))) as { error?: string };
            return json({ ok: false, error: errData.error || 'room init failed' }, initRes.status, ch);
          }

          const exp = Date.now() + TICKET_TTL_MS;
          const tickets: Record<string, string> = {};
          await Promise.all(
            slots.map(async (s, idx) => {
              if (!s.bot && s.userId) {
                tickets[s.userId] = await mintRoomTicket(env.GAME_SECRET, {
                  roomId,
                  userId: s.userId,
                  name: s.name,
                  charId: s.charId,
                  outfitId: s.outfitId,
                  slot: idx,
                  expMs: exp,
                });
              }
            }),
          );

          const unitUrl = getPublicBaseUrl(env, url.origin);
          const wsBaseUrl = httpToWsOrigin(unitUrl);
          const resp: UnitAllocateResponse = {
            ok: true,
            roomId,
            ...(body.code ? { code: String(body.code) } : {}),
            gameMode,
            unitUrl,
            wsBaseUrl,
            tickets,
          };
          return json(resp, 200, ch);
        }

        if (url.pathname === '/internal/rooms/join-token' && req.method === 'POST') {
          if (serverMode === 'GAME_MASTER') {
            return json({ ok: false, error: 'Endpoint only available on GAME_UNIT or ALL_IN_ONE' }, 404, ch);
          }
          const body = (await req.json().catch(() => ({}))) as Partial<UnitJoinTokenRequest>;
          const rawCode = String(body.code ?? '')
            .trim()
            .toUpperCase()
            .replace(/^C-/, '');
          const roomId = body.roomId ? normalizeRoomId(String(body.roomId)) : rawCode ? 'c-' + rawCode : '';
          const user = body.user;
          if (!roomId || !user || !user.userId) {
            return json({ ok: false, error: 'roomId/code and user.userId are required' }, 400, ch);
          }

          const stub = env.ROOM.get(env.ROOM.idFromName(roomId));
          const infoRes = await stub.fetch(`https://room/info?userId=${encodeURIComponent(user.userId)}`);
          if (!infoRes.ok) {
            return json({ ok: false, error: 'Room not found' }, 404, ch);
          }
          const info = (await infoRes.json()) as {
            roomId: string;
            code: string | null;
            gameMode: string;
            existingSeat?: number;
            canJoin: boolean;
          };
          if (!info.canJoin) {
            return json({ ok: false, error: 'Room is full or already started' }, 409, ch);
          }

          const ticket = await mintRoomTicket(env.GAME_SECRET, {
            roomId: info.roomId,
            userId: String(user.userId),
            name: String(user.name || 'Player'),
            charId: String(user.charId || 'char_m1'),
            outfitId: String(user.outfitId || 'outfit_m1_1'),
            slot: typeof info.existingSeat === 'number' && info.existingSeat >= 0 ? info.existingSeat : -1,
          });
          const unitUrl = getPublicBaseUrl(env, url.origin);
          const wsBaseUrl = httpToWsOrigin(unitUrl);
          const resp: UnitJoinTokenResponse = {
            ok: true,
            roomId: info.roomId,
            code: info.code || rawCode,
            gameMode: info.gameMode,
            ticket,
            unitUrl,
            wsBaseUrl,
          };
          return json(resp, 200, ch);
        }

        if (url.pathname === '/internal/matches/settle' && req.method === 'POST') {
          if (serverMode === 'GAME_UNIT') {
            return json({ ok: false, error: 'Endpoint only available on GAME_MASTER or ALL_IN_ONE' }, 404, ch);
          }
          const body = (await req.json().catch(() => ({}))) as Partial<ClusterSettleRequest>;
          const roomId = String(body.roomId ?? '').trim();
          const participants = Array.isArray(body.participants) ? body.participants.map(String) : [];
          if (!roomId) {
            return json({ ok: false, error: 'roomId is required' }, 400, ch);
          }
          const settlements = await settleMatch(
            getDb(env),
            roomId,
            parseGameMode(body.gameMode),
            body.winnerUserId ?? null,
            participants,
            {
              mode: normalizeSettleMode(body.mode, participants.length),
              maxBotDifficulty: parseAiDifficulty(body.maxBotDifficulty, 1),
            },
          );
          return json({ ok: true, settlements }, 200, ch);
        }

        return json({ ok: false, error: 'not found' }, 404, ch);
      }

      // =======================================================================
      // 3. Role Enforcement Gates Before /ws/* & /api/*
      // =======================================================================
      const roomMatch = url.pathname.match(/^\/ws\/room\/([a-zA-Z0-9-]{3,40})$/);

      if (roomMatch && serverMode === 'GAME_MASTER') {
        return new Response('GAME_MASTER does not host rooms; connect to unit wsUrl', {
          status: 421,
          headers: ch,
        });
      }

      if (serverMode === 'GAME_UNIT') {
        // GAME_UNIT only hosts /ws/room/:roomId (plus /api/health and /internal/* handled above)
        if (!roomMatch) {
          return json({ error: 'Endpoint only available on GAME_MASTER or ALL_IN_ONE' }, 404, ch);
        }
      }

      if (url.pathname.startsWith('/ws/')) {
        if (!allowedOrigin(env, req.headers.get('origin'))) return new Response('origin not allowed', { status: 403 });
        if (req.headers.get('upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
        const vParam = url.searchParams.get('v');
        if (vParam !== null && Number(vParam) !== PROTOCOL_VERSION) return outdatedSocket();
      }

      // =======================================================================
      // 4. Room WebSocket (GAME_UNIT | ALL_IN_ONE) — DB-Free 30m Reconnectable Ticket
      // =======================================================================
      if (roomMatch) {
        const roomId = normalizeRoomId(roomMatch[1]);
        const ticketStr = url.searchParams.get('ticket');
        const h = new Headers(req.headers);
        const masterDb = resolveMasterDb(env);

        if (ticketStr) {
          const t = await verifyToken<RoomTicket>(env.GAME_SECRET, ticketStr, 't');
          const ticketRoomId = t?.r ? normalizeRoomId(t.r) : '';
          if (!t || ticketRoomId !== roomId || !t.u) return new Response('bad ticket', { status: 403 });

          // In ALL_IN_ONE mode, if a session token was also supplied, ensure it belongs to the same user
          if (serverMode === 'ALL_IN_ONE' && extractBearer(req, url)) {
            const ut = await userFrom(env, req, url);
            if (ut && ut.u !== t.u) return new Response('ticket user mismatch', { status: 403 });
          }

          let name = t.n;
          let charId = t.c;
          let outfitId = t.o;
          if ((!name || !charId || !outfitId) && masterDb) {
            const profile = await getUserProfile(masterDb, t.u);
            if (profile) {
              name = name || profile.username;
              charId = charId || profile.equippedCharId;
              outfitId = outfitId || profile.equippedOutfitId;
            }
          }

          h.set(H_USER, t.u);
          h.set(H_NAME, name || 'Player');
          h.set(H_CHAR, charId || 'char_m1');
          h.set(H_OUTFIT, outfitId || 'outfit_m1_1');
          h.set(H_TICKET_SLOT, String(t.s));
          h.set(H_TICKET_NONCE, t.j);
        } else {
          if (serverMode === 'GAME_UNIT' || !masterDb) {
            return new Response('ticket required on GAME_UNIT', { status: 401 });
          }
          const ut = await userFrom(env, req, url);
          if (!ut) return new Response('bad token', { status: 401 });
          const profile = await getUserProfile(masterDb, ut.u);
          if (!profile) return new Response('user not found', { status: 404 });

          h.set(H_USER, profile.id);
          h.set(H_NAME, profile.username);
          h.set(H_CHAR, profile.equippedCharId);
          h.set(H_OUTFIT, profile.equippedOutfitId);
        }

        const stub = env.ROOM.get(env.ROOM.idFromName(roomId));
        return stub.fetch(req);
      }

      // =======================================================================
      // 5. Auth, Profile, Shop, Friends, Matchmaking & Room APIs (GAME_MASTER | ALL_IN_ONE)
      // =======================================================================
      if ((url.pathname === '/api/register' || url.pathname === '/api/auth/register') && req.method === 'POST') {
        const ip = req.headers.get('cf-connecting-ip') ?? 'local';
        if (env.AUTH_LIMITER) {
          const { success } = await env.AUTH_LIMITER.limit({ key: 'reg:' + ip });
          if (!success) return json({ error: 'Too many requests, try later' }, 429, ch);
        }
        const body = (await req.json().catch(() => ({}))) as {
          username?: string;
          password?: string;
          lang?: Lang;
          region?: string;
        };
        const detectedRegion = geo(env, req, url).region;
        const chosenRegion = body.region && REGIONS[body.region] ? body.region : detectedRegion || 'AS-SE';
        const res = await registerUser(
          getDb(env),
          body.username ?? '',
          body.password ?? '',
          chosenRegion,
          body.lang === 'en' ? 'en' : 'zh',
        );
        if (!res.ok) return json({ error: res.error }, res.status, ch);
        const tok: UserToken = { k: 'u', u: res.user.id, n: res.user.username, e: Date.now() + USER_TTL_MS };
        const token = await signToken(env.GAME_SECRET, { ...tok });
        return json({ token, user: res.user }, 200, ch);
      }

      if ((url.pathname === '/api/login' || url.pathname === '/api/auth/login') && req.method === 'POST') {
        const ip = req.headers.get('cf-connecting-ip') ?? 'local';
        if (env.AUTH_LIMITER) {
          const { success } = await env.AUTH_LIMITER.limit({ key: 'login:' + ip });
          if (!success) return json({ error: 'Too many requests, try later' }, 429, ch);
        }
        const body = (await req.json().catch(() => ({}))) as {
          username?: string;
          password?: string;
          region?: string;
        };
        const detectedRegion = geo(env, req, url).region;
        const chosenRegion = body.region && REGIONS[body.region] ? body.region : detectedRegion;
        const res = await loginUser(getDb(env), body.username ?? '', body.password ?? '', chosenRegion);
        if (!res.ok) return json({ error: res.error }, res.status, ch);
        const tok: UserToken = { k: 'u', u: res.user.id, n: res.user.username, e: Date.now() + USER_TTL_MS };
        const token = await signToken(env.GAME_SECRET, { ...tok });
        return json({ token, user: res.user }, 200, ch);
      }

      // --- Public Catalog & Region ---
      if ((url.pathname === '/api/catalog' || url.pathname === '/api/shop') && req.method === 'GET') {
        return json({ characters: CHARACTERS, outfits: OUTFITS }, 200, ch);
      }

      if (url.pathname === '/api/region' && req.method === 'GET') {
        const g = geo(env, req, url);
        return json({ ...g, regions: Object.keys(REGIONS) }, 200, ch);
      }

      // --- Leaderboard ---
      if (url.pathname === '/api/leaderboard' && req.method === 'GET') {
        const scope = url.searchParams.get('scope') === 'region' ? 'region' : 'global';
        const ut = await userFrom(env, req, url);
        const qRegion = url.searchParams.get('region');
        const region = qRegion && REGIONS[qRegion] ? qRegion : geo(env, req, url).region || 'AS-SE';
        const data = await getLeaderboard(getDb(env), scope, region, ut?.u);
        return json({ scope, region, ...data }, 200, ch);
      }

      // --- Authenticated Profile & Shop ---
      if ((url.pathname === '/api/me' || url.pathname === '/api/profile') && req.method === 'GET') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const user = await getUserProfile(getDb(env), ut.u);
        if (!user) return json({ error: 'not found' }, 404, ch);
        return json({ user }, 200, ch);
      }

      if (url.pathname === '/api/lang' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const body = (await req.json().catch(() => ({}))) as { lang?: Lang };
        await updateLang(getDb(env), ut.u, body.lang === 'en' ? 'en' : 'zh');
        return json({ ok: true }, 200, ch);
      }

      if (url.pathname === '/api/shop/buy' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const body = (await req.json().catch(() => ({}))) as { itemId?: string };
        const res = await buyCatalogItem(getDb(env), ut.u, String(body.itemId ?? ''));
        if (!res.ok) return json({ error: res.error }, res.status, ch);
        return json({ user: res.user }, 200, ch);
      }

      if ((url.pathname === '/api/shop/equip' || url.pathname === '/api/equip') && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const body = (await req.json().catch(() => ({}))) as { charId?: string; outfitId?: string };
        const res = await equipLoadout(getDb(env), ut.u, String(body.charId ?? ''), String(body.outfitId ?? ''));
        if (!res.ok) return json({ error: res.error }, res.status, ch);
        return json({ user: res.user }, 200, ch);
      }

      if (url.pathname === '/api/matches' && req.method === 'GET') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const limit = Number(url.searchParams.get('limit') ?? 15);
        const matches = await getRecentMatches(getDb(env), ut.u, limit);
        return json({ matches }, 200, ch);
      }

      // --- Friends & Room Invites ---
      if (url.pathname === '/api/friends' && req.method === 'GET') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const data = await getFriendsAndInvites(getDb(env), ut.u);
        return json(data, 200, ch);
      }

      if (url.pathname === '/api/friends/request' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const body = (await req.json().catch(() => ({}))) as { username?: string };
        const res = await sendFriendRequest(getDb(env), ut.u, String(body.username ?? ''));
        if (!res.ok) return json({ error: res.error }, res.status, ch);
        return json({ ok: true, status: res.status }, 200, ch);
      }

      if (url.pathname === '/api/friends/respond' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const body = (await req.json().catch(() => ({}))) as { requesterId?: string; accept?: boolean };
        const res = await respondFriendRequest(getDb(env), ut.u, String(body.requesterId ?? ''), Boolean(body.accept));
        if (!res.ok) return json({ error: res.error }, res.status, ch);
        return json({ ok: true }, 200, ch);
      }

      if (url.pathname === '/api/friends/remove' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const body = (await req.json().catch(() => ({}))) as { friendId?: string };
        if (!body.friendId) return json({ error: 'friendId is required' }, 400, ch);
        await removeFriend(getDb(env), ut.u, String(body.friendId));
        return json({ ok: true }, 200, ch);
      }

      if (url.pathname === '/api/friends/invite' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const body = (await req.json().catch(() => ({}))) as {
          friendId?: string;
          roomId?: string;
          roomCode?: string;
          gameMode?: string;
        };
        const res = await createRoomInvite(
          getDb(env),
          ut.u,
          String(body.friendId ?? ''),
          String(body.roomId ?? ''),
          String(body.roomCode ?? ''),
          parseGameMode(body.gameMode),
        );
        if (!res.ok) return json({ error: res.error }, res.status, ch);
        return json({ ok: true, inviteId: res.inviteId, expiresAt: res.expiresAt }, 200, ch);
      }

      if (url.pathname === '/api/friends/invite/dismiss' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const body = (await req.json().catch(() => ({}))) as { inviteId?: string };
        if (!body.inviteId) return json({ error: 'inviteId is required' }, 400, ch);
        await dismissRoomInvite(getDb(env), ut.u, String(body.inviteId));
        return json({ ok: true }, 200, ch);
      }

      // --- Rooms & Solo ---
      if (url.pathname === '/api/room' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const profile = await getUserProfile(getDb(env), ut.u);
        if (!profile) return json({ error: 'user not found' }, 404, ch);

        const body = (await req.json().catch(() => ({}))) as {
          gameMode?: string;
          aiDifficulty?: number;
          difficulty?: number;
        };
        const gameMode = parseGameMode(body.gameMode);
        const aiDifficulty = parseAiDifficulty(body.aiDifficulty ?? body.difficulty, 1);
        const g = geo(env, req, url);
        const hostSlot: RoomSlotInit = {
          userId: profile.id,
          name: profile.username,
          bot: false,
          difficulty: aiDifficulty,
          charId: profile.equippedCharId,
          outfitId: profile.equippedOutfitId,
        };

        if (serverMode === 'GAME_MASTER') {
          const masterCallbackUrl = getMasterCallbackUrl(env, url.origin);
          for (let attempt = 0; attempt < 5; attempt++) {
            const code = Array.from(
              crypto.getRandomValues(new Uint8Array(6)),
              (b) => CODE_ALPHABET[b % CODE_ALPHABET.length],
            ).join('');
            const roomId = 'c-' + code;
            const alloc = await allocateRoomOnCluster(
              env,
              {
                roomId,
                isPrivate: true,
                code,
                gameMode,
                aiDifficulty,
                masterCallbackUrl,
                slots: [hostSlot],
              },
              g.region,
            );
            if (!alloc.ok) {
              if (alloc.status === 503) {
                return json({ error: 'No healthy GAME_UNIT available' }, 503, ch);
              }
              continue; // retry new code on 409 collision
            }
            const ticket = alloc.data.tickets?.[profile.id];
            if (!ticket) return json({ error: 'unit did not return host ticket' }, 502, ch);
            const wsUrl = buildRoomWsUrl(alloc.data.wsBaseUrl, roomId, ticket);
            return json(
              {
                code,
                roomCode: code,
                roomId,
                gameMode,
                aiDifficulty,
                ticket,
                unitUrl: alloc.data.unitUrl,
                wsUrl,
              },
              200,
              ch,
            );
          }
          return json({ error: 'could not allocate room' }, 503, ch);
        }

        const hint = REGIONS[g.region]?.hint;
        for (let attempt = 0; attempt < 5; attempt++) {
          const code = Array.from(
            crypto.getRandomValues(new Uint8Array(6)),
            (b) => CODE_ALPHABET[b % CODE_ALPHABET.length],
          ).join('');
          const roomId = 'c-' + code;
          const stub = env.ROOM.get(env.ROOM.idFromName(roomId), hint ? { locationHint: hint } : undefined);
          const init: RoomInit = {
            roomId,
            isPrivate: true,
            gameMode,
            aiDifficulty,
            code,
            slots: [hostSlot],
          };
          const r = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify(init) });
          if (r.ok) {
            const ticket = await mintRoomTicket(env.GAME_SECRET, {
              roomId,
              userId: profile.id,
              name: profile.username,
              charId: profile.equippedCharId,
              outfitId: profile.equippedOutfitId,
              slot: 0,
            });
            const unitUrl = getPublicBaseUrl(env, url.origin);
            const wsUrl = buildRoomWsUrl(httpToWsOrigin(unitUrl), roomId, ticket);
            return json(
              {
                code,
                roomCode: code,
                roomId,
                gameMode,
                aiDifficulty,
                ticket,
                unitUrl,
                wsUrl,
              },
              200,
              ch,
            );
          }
        }
        return json({ error: 'could not allocate room' }, 503, ch);
      }

      if (url.pathname === '/api/room/join' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const profile = await getUserProfile(getDb(env), ut.u);
        if (!profile) return json({ error: 'user not found' }, 404, ch);

        const body = (await req.json().catch(() => ({}))) as { roomCode?: string; code?: string };
        const rawCode = String(body.roomCode ?? body.code ?? '')
          .trim()
          .toUpperCase()
          .replace(/^C-/, '');
        if (!/^[A-Z0-9]{6}$/.test(rawCode)) {
          return json({ error: 'Invalid room code' }, 400, ch);
        }

        const roomId = 'c-' + rawCode;

        if (serverMode === 'GAME_MASTER') {
          const g = geo(env, req, url);
          const pulled = await pullJoinTokenFromCluster(
            env,
            {
              roomId,
              code: rawCode,
              user: {
                userId: profile.id,
                name: profile.username,
                charId: profile.equippedCharId,
                outfitId: profile.equippedOutfitId,
              },
            },
            g.region,
          );
          if (!pulled.ok) {
            return json({ error: pulled.error }, pulled.status, ch);
          }
          const wsUrl = buildRoomWsUrl(pulled.data.wsBaseUrl, pulled.data.roomId, pulled.data.ticket);
          return json(
            {
              roomId: pulled.data.roomId,
              code: rawCode,
              roomCode: rawCode,
              gameMode: pulled.data.gameMode,
              ticket: pulled.data.ticket,
              unitUrl: pulled.data.unitUrl,
              wsUrl,
            },
            200,
            ch,
          );
        }

        const stub = env.ROOM.get(env.ROOM.idFromName(roomId));
        const infoRes = await stub.fetch(`https://room/info?userId=${encodeURIComponent(profile.id)}`);
        if (!infoRes.ok) return json({ error: 'Room not found' }, 404, ch);
        const info = (await infoRes.json()) as {
          roomId: string;
          code: string | null;
          gameMode: string;
          phase: string;
          existingSeat?: number;
          canJoin: boolean;
        };
        if (!info.canJoin) {
          return json({ error: 'Room is full or already started' }, 409, ch);
        }
        const ticket = await mintRoomTicket(env.GAME_SECRET, {
          roomId: info.roomId,
          userId: profile.id,
          name: profile.username,
          charId: profile.equippedCharId,
          outfitId: profile.equippedOutfitId,
          slot: typeof info.existingSeat === 'number' && info.existingSeat >= 0 ? info.existingSeat : -1,
        });
        const unitUrl = getPublicBaseUrl(env, url.origin);
        const wsUrl = buildRoomWsUrl(httpToWsOrigin(unitUrl), roomId, ticket);
        return json(
          {
            roomId: info.roomId,
            code: rawCode,
            roomCode: rawCode,
            gameMode: info.gameMode,
            ticket,
            unitUrl,
            wsUrl,
          },
          200,
          ch,
        );
      }

      if (url.pathname === '/api/solo' && req.method === 'POST') {
        const ut = await userFrom(env, req, url);
        if (!ut) return json({ error: 'unauthorized' }, 401, ch);
        const profile = await getUserProfile(getDb(env), ut.u);
        if (!profile) return json({ error: 'user not found' }, 404, ch);

        const body = (await req.json().catch(() => ({}))) as {
          gameMode?: string;
          aiDifficulty?: number;
          difficulty?: number;
        };
        const gameMode = parseGameMode(body.gameMode);
        const diff = parseAiDifficulty(body.aiDifficulty ?? body.difficulty, 1);
        const g = geo(env, req, url);
        try {
          const { roomId, tickets, unitUrl, wsUrls } = await createMatchRoom(
            env,
            [
              {
                userId: profile.id,
                name: profile.username,
                charId: profile.equippedCharId,
                outfitId: profile.equippedOutfitId,
                lat: g.lat,
                lon: g.lon,
                region: g.region,
              },
            ],
            diff,
            gameMode,
            { originUrl: url.origin, preferredRegion: g.region },
          );
          return json(
            {
              roomId,
              ticket: tickets[0],
              gameMode,
              aiDifficulty: diff,
              unitUrl,
              wsUrl: wsUrls[0],
            },
            200,
            ch,
          );
        } catch (err) {
          if (err instanceof ClusterUnavailableError) {
            return json({ error: err.message }, 503, ch);
          }
          throw err;
        }
      }

      // --- Matchmaker WebSocket (GAME_MASTER | ALL_IN_ONE) ---
      if (url.pathname === '/ws/match') {
        const ut = await userFrom(env, req, url);
        if (!ut) return new Response('bad token', { status: 401 });
        const profile = await getUserProfile(getDb(env), ut.u);
        if (!profile) return new Response('user not found', { status: 404 });

        const g = geo(env, req, url);
        const gameMode = parseGameMode(url.searchParams.get('gameMode') ?? url.searchParams.get('mode'));
        const mmName = `mm:${g.region}:${gameMode}`;
        const hint = REGIONS[g.region]?.hint;
        const stub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName(mmName), hint ? { locationHint: hint } : undefined);

        const h = new Headers(req.headers);
        h.set(H_USER, profile.id);
        h.set(H_NAME, profile.username);
        h.set(H_CHAR, profile.equippedCharId);
        h.set(H_OUTFIT, profile.equippedOutfitId);
        h.set(H_REGION, g.region);
        h.set(H_COLO, g.colo);
        h.set(H_LAT, String(g.lat));
        h.set(H_LON, String(g.lon));
        h.set(H_MM, mmName);
        h.set(H_ORIGIN_URL, url.origin);
        return stub.fetch(req);
      }

      return json({ error: 'not found' }, 404, ch);
    } catch (e) {
      console.error(e);
      return json({ error: 'internal' }, 500, ch);
    }
  },
};
