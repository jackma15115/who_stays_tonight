export interface Env {
  DB?: D1Database;
  MASTER_STORE?: DurableObjectNamespace;
  GAME_SECRET: string;
  ENVIRONMENT: string; // 'dev' enables ?debugRegion and Origin-less WS clients
  ALLOWED_ORIGINS: string; // comma separated, '*' allows all (dev only)
  MATCHMAKER: DurableObjectNamespace;
  GLOBAL_MATCH: DurableObjectNamespace;
  ROOM: DurableObjectNamespace;
  AUTH_LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  SERVER_MODE?: string; // 'ALL_IN_ONE' | 'GAME_MASTER' | 'GAME_UNIT' (default 'ALL_IN_ONE')
  AI_PACE?: string; // speed factor of the AI seats: 1 (default) = human-like pace, 0.2 = five times faster for tests
  ITEM_DRAWS?: string; // local tests only (ENVIRONMENT 'dev'): fixes what the item mode hands out, e.g. 'fruit,-,stamp'
  CLUSTER_SECRET?: string;
  PUBLIC_URL?: string;
  MASTER_PUBLIC_URL?: string;
  GAME_UNIT_URLS?: string;
  REGION?: string;
}

/** Identity headers set by the Worker after verifying tokens; DOs are only reachable via the Worker */
export const H_USER = 'x-user-id';
export const H_NAME = 'x-user-name';
export const H_CHAR = 'x-char-id';
export const H_OUTFIT = 'x-outfit-id';
export const H_REGION = 'x-region';
export const H_COLO = 'x-colo';
export const H_LAT = 'x-lat';
export const H_LON = 'x-lon';
export const H_MM = 'x-mm-name';
export const H_ORIGIN_URL = 'x-origin-url';
export const H_TICKET_SLOT = 'x-ticket-slot';
export const H_TICKET_NONCE = 'x-ticket-nonce';
export const H_CLUSTER_SECRET = 'x-cluster-secret';

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}
