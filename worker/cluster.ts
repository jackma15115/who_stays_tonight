// Distributed 3-Mode Cluster Coordination (ALL_IN_ONE | GAME_MASTER | GAME_UNIT)
// 100% JSON wire-compatible with go-server/internal/types/types.go for Worker <-> Go clusters.
import { PROTOCOL_VERSION, type AiDifficulty, type GameMode } from '../shared/constants.ts';
import type { ServerMode } from '../shared/protocol.ts';
import { randomHex, signToken, TICKET_TTL_MS } from './auth.ts';
import type { UserMatchSettlement } from './db.ts';
import { H_CLUSTER_SECRET, type Env } from './env.ts';
import { REGIONS } from './regions.ts';

export interface ClusterSlotInit {
  userId: string | null;
  name: string;
  bot: boolean;
  difficulty: AiDifficulty;
  charId: string;
  outfitId: string;
}

export interface UnitHealthResponse {
  ok: boolean;
  runtime: 'worker' | 'golang';
  mode: ServerMode;
  region: string;
  publicUrl: string;
  wsBaseUrl: string;
  activeRooms: number;
  activePlayers: number;
  ts: number;
}

export interface UnitAllocateRequest {
  roomId: string;
  region?: string;
  isPrivate: boolean;
  code?: string;
  gameMode: GameMode;
  aiDifficulty: AiDifficulty;
  masterCallbackUrl?: string;
  slots: ClusterSlotInit[];
}

export interface UnitAllocateResponse {
  ok: boolean;
  roomId: string;
  code?: string;
  gameMode: string;
  unitUrl: string;
  wsBaseUrl: string;
  tickets: Record<string, string>;
}

export interface JoinUserPayload {
  userId: string;
  name: string;
  charId: string;
  outfitId: string;
}

export interface UnitJoinTokenRequest {
  roomId: string;
  code: string;
  user: JoinUserPayload;
}

export interface UnitJoinTokenResponse {
  ok: boolean;
  roomId: string;
  code: string;
  gameMode: string;
  ticket: string;
  unitUrl: string;
  wsBaseUrl: string;
}

export interface ClusterSettleRequest {
  roomId: string;
  gameMode: string;
  winnerUserId: string | null;
  participants: string[];
  mode: string;
  maxBotDifficulty: number;
}

export interface ClusterSettleResponse {
  ok: boolean;
  settlements: Record<string, UserMatchSettlement>;
}

export interface ConfiguredUnitEndpoint {
  configuredRegion: string | null;
  baseUrl: string;
}

export interface HealthyUnitCandidate {
  baseUrl: string;
  region: string;
  health: UnitHealthResponse;
}

export class ClusterUnavailableError extends Error {
  readonly status = 503;
  constructor(msg = 'No healthy GAME_UNIT available') {
    super(msg);
    this.name = 'ClusterUnavailableError';
  }
}

const PROBE_TIMEOUT_MS = 2_500;
const ALLOCATE_TIMEOUT_MS = 4_000;
const STALE_ROOM_TTL_MS = 30 * 60 * 1000;

interface LiveRoomMetric {
  active: boolean;
  connectedPlayers: number;
  updatedAt: number;
}

const unitRoomMetrics = new Map<string, LiveRoomMetric>();

export function reportRoomMetrics(roomId: string, phase: string, connectedPlayers: number): void {
  const now = Date.now();
  if (phase === 'ended' && connectedPlayers <= 0) {
    unitRoomMetrics.delete(roomId);
    return;
  }
  unitRoomMetrics.set(roomId, {
    active: phase !== 'ended' || connectedPlayers > 0,
    connectedPlayers: Math.max(0, connectedPlayers),
    updatedAt: now,
  });
}

export function getUnitMetrics(): { activeRooms: number; activePlayers: number } {
  const now = Date.now();
  let activeRooms = 0;
  let activePlayers = 0;
  for (const [roomId, m] of unitRoomMetrics.entries()) {
    if (m.connectedPlayers === 0 && now - m.updatedAt > STALE_ROOM_TTL_MS) {
      unitRoomMetrics.delete(roomId);
      continue;
    }
    if (m.active) {
      activeRooms += 1;
      activePlayers += m.connectedPlayers;
    }
  }
  return { activeRooms, activePlayers };
}

export function parseServerMode(raw?: string | null): ServerMode {
  const cleaned = (raw ?? '').trim().toUpperCase();
  if (cleaned === 'GAME_MASTER') return 'GAME_MASTER';
  if (cleaned === 'GAME_UNIT') return 'GAME_UNIT';
  return 'ALL_IN_ONE';
}

export function getClusterSecret(env: Env): string {
  const cs = env.CLUSTER_SECRET?.trim();
  return cs && cs.length > 0 ? cs : env.GAME_SECRET;
}

export function verifyClusterSecret(env: Env, req: Request): boolean {
  const provided = req.headers.get(H_CLUSTER_SECRET);
  const expected = getClusterSecret(env);
  if (!provided || !expected || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export function stripTrailingSlash(urlStr: string): string {
  return urlStr.trim().replace(/\/+$/, '');
}

export function getPublicBaseUrl(env: Env, fallbackOrigin: string): string {
  const pub = env.PUBLIC_URL?.trim();
  return stripTrailingSlash(pub && pub.length > 0 ? pub : fallbackOrigin);
}

export function getMasterCallbackUrl(env: Env, fallbackOrigin: string): string {
  const master = env.MASTER_PUBLIC_URL?.trim() || env.PUBLIC_URL?.trim();
  return stripTrailingSlash(master && master.length > 0 ? master : fallbackOrigin);
}

export function httpToWsOrigin(httpUrl: string): string {
  return stripTrailingSlash(httpUrl)
    .replace(/^https:\/\//i, 'wss://')
    .replace(/^http:\/\//i, 'ws://');
}

export function buildRoomWsUrl(wsBaseUrl: string, roomId: string, ticket: string): string {
  const base = httpToWsOrigin(wsBaseUrl);
  return `${base}/ws/room/${encodeURIComponent(roomId)}?v=${PROTOCOL_VERSION}&ticket=${encodeURIComponent(ticket)}`;
}

export async function mintRoomTicket(
  secret: string,
  opts: {
    roomId: string;
    userId: string;
    name: string;
    charId: string;
    outfitId: string;
    slot: number;
    expMs?: number;
  },
): Promise<string> {
  return signToken(secret, {
    k: 't',
    r: opts.roomId,
    u: opts.userId,
    n: opts.name,
    c: opts.charId,
    o: opts.outfitId,
    s: opts.slot,
    j: randomHex(8),
    e: opts.expMs ?? Date.now() + TICKET_TTL_MS,
  });
}

export function parseConfiguredUnits(raw?: string | null): ConfiguredUnitEndpoint[] {
  if (!raw) return [];
  const out: ConfiguredUnitEndpoint[] = [];
  const seen = new Set<string>();

  for (const part of raw.split(',')) {
    const item = part.trim();
    if (!item) continue;

    let configuredRegion: string | null = null;
    let urlPart = item;
    const eqIdx = item.indexOf('=');
    const protoIdx = item.indexOf('://');
    if (eqIdx > 0 && (protoIdx < 0 || eqIdx < protoIdx)) {
      configuredRegion = item.slice(0, eqIdx).trim() || null;
      urlPart = item.slice(eqIdx + 1).trim();
    }

    const baseUrl = stripTrailingSlash(urlPart);
    if (!baseUrl || seen.has(baseUrl)) continue;
    seen.add(baseUrl);
    out.push({ configuredRegion, baseUrl });
  }
  return out;
}

async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function probeHealthyUnits(env: Env, preferredRegion?: string): Promise<HealthyUnitCandidate[]> {
  const configured = parseConfiguredUnits(env.GAME_UNIT_URLS);
  if (configured.length === 0) return [];

  const secret = getClusterSecret(env);
  const probes = await Promise.all(
    configured.map(async (ep): Promise<HealthyUnitCandidate | null> => {
      try {
        const res = await fetchWithTimeout(
          `${ep.baseUrl}/internal/health`,
          {
            method: 'GET',
            headers: { [H_CLUSTER_SECRET]: secret },
          },
          PROBE_TIMEOUT_MS,
        );
        if (!res.ok) return null;
        const data = (await res.json()) as UnitHealthResponse;
        if (!data || data.ok !== true) return null;
        const effectiveRegion = (data.region || ep.configuredRegion || '').trim();
        return {
          baseUrl: ep.baseUrl,
          region: effectiveRegion,
          health: data,
        };
      } catch {
        return null;
      }
    }),
  );

  const healthy = probes.filter((x): x is HealthyUnitCandidate => x !== null);
  const pref = preferredRegion?.trim() || '';
  const neighbors = pref && REGIONS[pref] ? REGIONS[pref].neighbors : [];

  healthy.sort((a, b) => {
    if (pref) {
      const aExact = a.region === pref ? 0 : neighbors.includes(a.region) ? 1 : 2;
      const bExact = b.region === pref ? 0 : neighbors.includes(b.region) ? 1 : 2;
      if (aExact !== bExact) return aExact - bExact;
    }
    const roomDiff = (a.health.activeRooms ?? 0) - (b.health.activeRooms ?? 0);
    if (roomDiff !== 0) return roomDiff;
    return (a.health.activePlayers ?? 0) - (b.health.activePlayers ?? 0);
  });

  return healthy;
}

export async function probeHealthyUnit(env: Env, preferredRegion?: string): Promise<HealthyUnitCandidate | null> {
  const list = await probeHealthyUnits(env, preferredRegion);
  return list[0] ?? null;
}

export async function allocateRoomOnCluster(
  env: Env,
  payload: UnitAllocateRequest,
  preferredRegion?: string,
): Promise<{ ok: true; data: UnitAllocateResponse } | { ok: false; status: number; error: string }> {
  const healthy = await probeHealthyUnits(env, preferredRegion);
  if (healthy.length === 0) {
    return { ok: false, status: 503, error: 'No healthy GAME_UNIT available' };
  }

  const secret = getClusterSecret(env);
  for (const unit of healthy) {
    try {
      const res = await fetchWithTimeout(
        `${unit.baseUrl}/internal/rooms/allocate`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [H_CLUSTER_SECRET]: secret,
          },
          body: JSON.stringify(payload),
        },
        ALLOCATE_TIMEOUT_MS,
      );

      if (res.status === 409) {
        return { ok: false, status: 409, error: 'room already active' };
      }
      if (!res.ok) continue;

      const data = (await res.json()) as UnitAllocateResponse;
      if (!data || !data.ok) continue;

      const resolvedUnitUrl = stripTrailingSlash(data.unitUrl || unit.health.publicUrl || unit.baseUrl);
      const resolvedWsBase = stripTrailingSlash(
        data.wsBaseUrl || unit.health.wsBaseUrl || httpToWsOrigin(resolvedUnitUrl),
      );
      return {
        ok: true,
        data: {
          ...data,
          unitUrl: resolvedUnitUrl,
          wsBaseUrl: resolvedWsBase,
        },
      };
    } catch {
      // Fail over to next healthy unit
    }
  }

  return { ok: false, status: 503, error: 'No healthy GAME_UNIT available' };
}

export async function pullJoinTokenFromCluster(
  env: Env,
  payload: UnitJoinTokenRequest,
  preferredRegion?: string,
): Promise<{ ok: true; data: UnitJoinTokenResponse } | { ok: false; status: number; error: string }> {
  const healthy = await probeHealthyUnits(env, preferredRegion);
  if (healthy.length === 0) {
    return { ok: false, status: 503, error: 'No healthy GAME_UNIT available' };
  }

  const secret = getClusterSecret(env);
  let anyReachable = false;

  for (const unit of healthy) {
    try {
      const res = await fetchWithTimeout(
        `${unit.baseUrl}/internal/rooms/join-token`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [H_CLUSTER_SECRET]: secret,
          },
          body: JSON.stringify(payload),
        },
        ALLOCATE_TIMEOUT_MS,
      );
      anyReachable = true;

      if (res.status === 404) {
        continue; // Room is not hosted on this unit; check remaining units
      }
      if (res.status === 409) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        return { ok: false, status: 409, error: errBody.error || 'Room is full or already started' };
      }
      if (!res.ok) continue;

      const data = (await res.json()) as UnitJoinTokenResponse;
      if (!data || !data.ok || !data.ticket) continue;

      const resolvedUnitUrl = stripTrailingSlash(data.unitUrl || unit.health.publicUrl || unit.baseUrl);
      const resolvedWsBase = stripTrailingSlash(
        data.wsBaseUrl || unit.health.wsBaseUrl || httpToWsOrigin(resolvedUnitUrl),
      );
      return {
        ok: true,
        data: {
          ...data,
          unitUrl: resolvedUnitUrl,
          wsBaseUrl: resolvedWsBase,
        },
      };
    } catch {
      // Try next healthy unit
    }
  }

  if (!anyReachable) {
    return { ok: false, status: 503, error: 'No healthy GAME_UNIT available' };
  }
  return { ok: false, status: 404, error: 'Room not found' };
}
