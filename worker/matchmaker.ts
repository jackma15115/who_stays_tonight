// Adapted from atom-horde MatchmakerDO + GlobalMatchDO for 4-player Overtime Liars tables.
// Sharded by mm:${region}:${gameMode}:
//   0-5s  : same region + gameMode shard only
//   5-10s : spill to GlobalMatchDO (neighbor regions first, same gameMode only)
//   10s+  : GlobalMatchDO pairs anywhere in same gameMode; client is offered "pick_ai" (4 difficulties) to fill remaining seats
import { DurableObject } from 'cloudflare:workers';
import { MATCH_SILENT_DROP_MS, TABLE_SIZE, type AiDifficulty, type GameMode } from '../shared/constants.ts';
import type { MatchClientMsg, MatchServerMsg } from '../shared/protocol.ts';
import { randomHex, verifyToken, type UserToken } from './auth.ts';
import { getUserProfile } from './db.ts';
import { resolveMasterDb } from './masterStore.ts';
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
  H_USER,
  json,
  type Env,
} from './env.ts';
import { haversineKm, regionFromCf, REGIONS } from './regions.ts';
import { createMatchRoom, parseAiDifficulty, parseGameMode, type MatchMember } from './rooms.ts';

export const LOCAL_ONLY_MS = 5_000;
export const NEARBY_MS = 10_000;
export const AI_OFFER_MS = 10_000;
export const READY_MS = 10_000;
const PARTIAL_START_MS = 9_000; // 2-3 humans can start with AI fill if queue is quiet
const SWEEP_MS = 500;

type TicketState = 'queued' | 'locked' | 'proposed' | 'done';

interface Ticket {
  id: string;
  userId: string;
  name: string;
  charId: string;
  outfitId: string;
  ws: WebSocket;
  region: string;
  colo: string;
  lat: number;
  lon: number;
  originUrl: string;
  at: number;
  /** when the page last said anything (a ping at the least): silent for MATCH_SILENT_DROP_MS and it is gone */
  heard: number;
  state: TicketState;
  spilled: boolean;
  aiOffered: boolean;
  lastStatus: number;
  proposal: { id: string; global: boolean } | null;
}

interface LocalProposal {
  id: string;
  members: string[];
  accepted: Set<string>;
  deadline: number;
}

function send(ws: WebSocket | null | undefined, msg: MatchServerMsg): void {
  try {
    ws?.send(JSON.stringify(msg));
  } catch {
    /* socket closed */
  }
}

function post(stub: DurableObjectStub, path: string, body: unknown): Promise<Response> {
  return stub.fetch('https://do' + path, { method: 'POST', body: JSON.stringify(body) });
}

export function stageOf(waitMs: number): 'local' | 'nearby' | 'any' {
  return waitMs < LOCAL_ONLY_MS ? 'local' : waitMs < NEARBY_MS ? 'nearby' : 'any';
}

function extractGameModeFromMmName(mmName: string, queryMode?: string | null): GameMode {
  if (queryMode) return parseGameMode(queryMode);
  const parts = mmName.split(':');
  if (parts.length >= 3) return parseGameMode(parts[2]);
  return 'classic';
}

export class MatchmakerDO extends DurableObject<Env> {
  private tickets = new Map<string, Ticket>();
  private proposals = new Map<string, LocalProposal>();
  private mmName = '';
  private gameMode: GameMode = 'classic';
  private originUrl = '';

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/ws' || url.pathname === '/ws/match') return this.accept(req, url);
    if (!this.mmName) {
      this.mmName = req.headers.get(H_MM) ?? 'mm:AS-SE:classic';
      this.gameMode = extractGameModeFromMmName(this.mmName, url.searchParams.get('gameMode'));
    }
    const hdrOrigin = req.headers.get(H_ORIGIN_URL);
    if (hdrOrigin) this.originUrl = hdrOrigin;

    const body = (await req.json()) as {
      ticketId: string;
      proposalId?: string;
      names?: string[];
      roomId?: string;
      ticket?: string;
      unitUrl?: string;
      wsUrl?: string;
    };
    const t = this.tickets.get(body.ticketId);
    switch (url.pathname) {
      case '/lock':
        if (!t || t.state !== 'queued') return json({ ok: false });
        t.state = 'locked';
        return json({ ok: true });
      case '/unlock':
      case '/requeue':
        if (t && (t.state === 'locked' || t.state === 'proposed')) {
          if (t.state === 'proposed') send(t.ws, { t: 'requeued' });
          t.state = 'queued';
          t.proposal = null;
        }
        await this.ensureAlarm();
        return json({ ok: true });
      case '/propose':
        if (!t || t.state !== 'locked') return json({ ok: false });
        t.state = 'proposed';
        t.proposal = { id: body.proposalId!, global: true };
        send(t.ws, { t: 'found', proposalId: body.proposalId!, readyMs: READY_MS, players: body.names ?? [] });
        return json({ ok: true });
      case '/drop':
        if (t) this.drop(t, 'ready timeout', false);
        return json({ ok: true });
      case '/assign':
        if (!t) return json({ ok: false });
        this.finishTicket(t, body.roomId!, body.ticket!, body.unitUrl, body.wsUrl, 'cross');
        return json({ ok: true });
    }
    return new Response('not found', { status: 404 });
  }

  private async accept(req: Request, url: URL): Promise<Response> {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected websocket', { status: 426 });

    let userId = req.headers.get(H_USER) ?? '';
    let name = req.headers.get(H_NAME) ?? '';
    let charId = req.headers.get(H_CHAR) ?? '';
    let outfitId = req.headers.get(H_OUTFIT) ?? '';
    let region = req.headers.get(H_REGION) ?? '';
    let colo = req.headers.get(H_COLO) ?? '';
    let lat = Number(req.headers.get(H_LAT));
    let lon = Number(req.headers.get(H_LON));
    let originUrl = req.headers.get(H_ORIGIN_URL) ?? '';

    if (!userId) {
      const rawAuth = req.headers.get('authorization') ?? '';
      const tokenStr = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : (url.searchParams.get('token') ?? '');
      const ut = tokenStr ? await verifyToken<UserToken>(this.env.GAME_SECRET, tokenStr, 'u') : null;
      const masterDb = resolveMasterDb(this.env);
      if (!ut || !masterDb) return new Response('bad token', { status: 401 });
      const prof = await getUserProfile(masterDb, ut.u);
      if (!prof) return new Response('user not found', { status: 404 });
      const g = regionFromCf((req as unknown as { cf?: Record<string, unknown> }).cf, url.searchParams.get('region'));
      const gm = parseGameMode(url.searchParams.get('gameMode') ?? url.searchParams.get('mode'));
      userId = prof.id;
      name = prof.username;
      charId = prof.equippedCharId;
      outfitId = prof.equippedOutfitId;
      region = g.region;
      colo = g.colo;
      lat = g.lat;
      lon = g.lon;
      originUrl = url.origin;
      if (!this.mmName) {
        this.mmName = `mm:${region}:${gm}`;
        this.gameMode = gm;
      }
      if (!this.originUrl) this.originUrl = originUrl;
    } else {
      if (!this.mmName) {
        this.mmName = req.headers.get(H_MM) ?? 'mm:AS-SE:classic';
        this.gameMode = extractGameModeFromMmName(this.mmName, url.searchParams.get('gameMode'));
      }
      if (originUrl) this.originUrl = originUrl;
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();

    for (const t of this.tickets.values()) {
      if (t.userId === userId) this.drop(t, 'replaced');
    }

    const t: Ticket = {
      id: randomHex(8),
      userId,
      name: name || 'Player',
      charId: charId || 'char_m1',
      outfitId: outfitId || 'outfit_m1_1',
      ws: server,
      region: region || 'AS-SE',
      colo: colo || 'UNK',
      lat: Number.isFinite(lat) ? lat : 1.29,
      lon: Number.isFinite(lon) ? lon : 103.85,
      originUrl: originUrl || this.originUrl,
      at: Date.now(),
      heard: Date.now(),
      state: 'queued',
      spilled: false,
      aiOffered: false,
      lastStatus: 0,
      proposal: null,
    };
    this.tickets.set(t.id, t);

    let msgs = 0;
    server.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string' || ev.data.length > 200) return this.drop(t, 'flood');
      let m: MatchClientMsg;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      // (a ping only says the page is there; it does not count towards the flood, but more than one a second is ignored)
      if (m.t === 'ping') {
        if (Date.now() - t.heard >= 1_000) t.heard = Date.now();
        return;
      }
      if (++msgs > 50) return this.drop(t, 'flood');
      t.heard = Date.now();
      if (m.t === 'cancel') this.drop(t, 'cancel');
      else if (m.t === 'pick_ai') {
        const rawDiff = m.difficulty ?? (m as { aiDifficulty?: AiDifficulty }).aiDifficulty;
        void this.pickAi(t, parseAiDifficulty(rawDiff, 1));
      } else if (m.t === 'accept') void this.onAccept(t, String(m.proposalId));
      else if (m.t === 'decline') this.drop(t, 'declined');
    });
    server.addEventListener('close', () => this.drop(t, 'closed'));
    server.addEventListener('error', () => this.drop(t, 'error'));

    send(server, { t: 'queued', region: t.region, name: t.name, gameMode: this.gameMode });
    void this.ensureAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  private drop(t: Ticket, reason: string, notifyGlobal = true): void {
    if (!this.tickets.has(t.id)) return;
    this.tickets.delete(t.id);
    if (t.proposal && t.state === 'proposed') {
      if (t.proposal.global) {
        if (notifyGlobal) void post(this.globalStub(), '/decline', { proposalId: t.proposal.id, ticketId: t.id });
      } else {
        this.failLocalProposal(t.proposal.id);
      }
    } else if (t.spilled && t.state !== 'done') {
      void post(this.globalStub(), '/remove', { ticketIds: [t.id] });
    }
    if (reason !== 'closed') {
      send(t.ws, { t: 'error', msg: reason });
      try {
        t.ws.close(1000, reason);
      } catch {
        /* ignore */
      }
    }
  }

  private globalStub() {
    return this.env.GLOBAL_MATCH.get(this.env.GLOBAL_MATCH.idFromName('global'));
  }

  private async ensureAlarm(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
  }

  async alarm(): Promise<void> {
    await this.sweep();
    if (this.tickets.size > 0) await this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
  }

  private queued(): Ticket[] {
    return [...this.tickets.values()].filter((t) => t.state === 'queued').sort((a, b) => a.at - b.at);
  }

  private async sweep(): Promise<void> {
    const now = Date.now();
    for (const p of this.proposals.values()) {
      if (now >= p.deadline) {
        for (const id of p.members) {
          const t = this.tickets.get(id);
          if (t && !p.accepted.has(id)) this.drop(t, 'ready timeout');
        }
        this.failLocalProposal(p.id);
      }
    }

    // (a page that is gone may never close its socket: whoever has been silent too long is dropped before anything is made)
    for (const t of [...this.tickets.values()]) {
      if (t.state !== 'done' && now - t.heard > MATCH_SILENT_DROP_MS) this.drop(t, 'silent');
    }

    let rest = this.queued();
    const groups: Ticket[][] = [];
    while (rest.length >= TABLE_SIZE) {
      groups.push(rest.slice(0, TABLE_SIZE));
      rest = rest.slice(TABLE_SIZE);
    }
    if (rest.length >= 2 && now - rest[0].at >= PARTIAL_START_MS) {
      groups.push(rest);
    }
    for (const g of groups) this.proposeLocal(g);

    for (const t of this.queued()) {
      const wait = now - t.at;
      if (!t.spilled && wait >= LOCAL_ONLY_MS) {
        t.spilled = true;
        void post(this.globalStub(), '/enqueue', {
          ticketId: t.id,
          mm: this.mmName,
          gameMode: this.gameMode,
          userId: t.userId,
          name: t.name,
          charId: t.charId,
          outfitId: t.outfitId,
          lat: t.lat,
          lon: t.lon,
          colo: t.colo,
          region: t.region,
          originUrl: t.originUrl,
          at: t.at,
        });
      }
      if (!t.aiOffered && wait >= AI_OFFER_MS) {
        t.aiOffered = true;
        send(t.ws, { t: 'can_ai' });
      }
      if (now - t.lastStatus >= 1000) {
        t.lastStatus = now;
        send(t.ws, { t: 'status', waitMs: wait, stage: stageOf(wait) });
      }
    }
  }

  private proposeLocal(group: Ticket[]): void {
    const p: LocalProposal = {
      id: 'p-' + randomHex(6),
      members: group.map((t) => t.id),
      accepted: new Set(),
      deadline: Date.now() + READY_MS,
    };
    this.proposals.set(p.id, p);
    const spilled = group.filter((t) => t.spilled).map((t) => t.id);
    if (spilled.length) void post(this.globalStub(), '/remove', { ticketIds: spilled });
    for (const t of group) {
      t.state = 'proposed';
      t.spilled = false;
      t.proposal = { id: p.id, global: false };
      send(t.ws, { t: 'found', proposalId: p.id, readyMs: READY_MS, players: group.map((x) => x.name) });
    }
  }

  private failLocalProposal(id: string): void {
    const p = this.proposals.get(id);
    if (!p) return;
    this.proposals.delete(id);
    for (const tid of p.members) {
      const t = this.tickets.get(tid);
      if (t && t.state === 'proposed') {
        t.state = 'queued';
        t.proposal = null;
        send(t.ws, { t: 'requeued' });
      }
    }
  }

  private async onAccept(t: Ticket, proposalId: string): Promise<void> {
    if (t.state !== 'proposed' || !t.proposal || t.proposal.id !== proposalId) return;
    if (t.proposal.global) {
      void post(this.globalStub(), '/accept', { proposalId, ticketId: t.id });
      return;
    }
    const p = this.proposals.get(proposalId);
    if (!p) return;
    p.accepted.add(t.id);
    const members = p.members.map((id) => this.tickets.get(id)).filter((x): x is Ticket => !!x);
    for (const m of members) send(m.ws, { t: 'ready', accepted: p.accepted.size, total: p.members.length });
    if (p.accepted.size === p.members.length) {
      this.proposals.delete(p.id);
      for (const m of members) m.state = 'done';
      await this.makeRoom(members, 1);
    }
  }

  private async pickAi(t: Ticket, difficulty: AiDifficulty): Promise<void> {
    if (t.state !== 'queued') return;
    t.state = 'done';
    if (t.spilled) void post(this.globalStub(), '/remove', { ticketIds: [t.id] });
    await this.makeRoom([t], difficulty);
  }

  private async makeRoom(group: Ticket[], botDifficulty: AiDifficulty): Promise<void> {
    try {
      const members: MatchMember[] = group.map((t) => ({
        userId: t.userId,
        name: t.name,
        charId: t.charId,
        outfitId: t.outfitId,
        lat: t.lat,
        lon: t.lon,
        region: t.region,
      }));
      const originUrl = group[0]?.originUrl || this.originUrl;
      const preferredRegion = group[0]?.region;
      const { roomId, tickets, unitUrl, wsUrls } = await createMatchRoom(
        this.env,
        members,
        botDifficulty,
        this.gameMode,
        { originUrl, preferredRegion },
      );
      group.forEach((t, i) => this.finishTicket(t, roomId, tickets[i], unitUrl, wsUrls[i], 'local'));
    } catch (e) {
      console.error('makeRoom failed', e);
      const errMsg = e instanceof Error ? e.message : 'room allocation failed';
      for (const t of group) {
        if (this.tickets.has(t.id)) {
          t.state = 'queued';
          send(t.ws, { t: 'error', msg: errMsg });
          send(t.ws, { t: 'requeued' });
        }
      }
    }
  }

  private finishTicket(
    t: Ticket,
    roomId: string,
    ticket: string,
    unitUrl: string | undefined,
    wsUrl: string | undefined,
    how: string,
  ): void {
    t.state = 'done';
    send(t.ws, { t: 'matched', roomId, ticket, region: t.region, unitUrl, wsUrl });
    console.log(
      JSON.stringify({
        ev: 'matched',
        how,
        mm: this.mmName,
        gameMode: this.gameMode,
        roomId,
        unitUrl,
        user: t.userId,
        waitMs: Date.now() - t.at,
      }),
    );
    this.tickets.delete(t.id);
    setTimeout(() => {
      try {
        t.ws.close(1000, 'matched');
      } catch {
        /* ignore */
      }
    }, 1000);
  }
}

interface GlobalEntry {
  ticketId: string;
  mm: string;
  gameMode: GameMode;
  userId: string;
  name: string;
  charId: string;
  outfitId: string;
  lat: number;
  lon: number;
  colo: string;
  region: string;
  originUrl?: string;
  at: number;
}

interface GlobalProposal {
  id: string;
  gameMode: GameMode;
  members: GlobalEntry[];
  accepted: Set<string>;
  deadline: number;
}

export function crossAllowed(a: { region: string; at: number }, b: { region: string; at: number }, now: number): boolean {
  if (a.region === b.region) return true;
  const wait = Math.min(now - a.at, now - b.at);
  if (wait >= NEARBY_MS) return true;
  return (REGIONS[a.region]?.neighbors ?? []).includes(b.region) || (REGIONS[b.region]?.neighbors ?? []).includes(a.region);
}

export class GlobalMatchDO extends DurableObject<Env> {
  private entries = new Map<string, GlobalEntry>();
  private proposals = new Map<string, GlobalProposal>();
  private sweeping = false;

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const body = (await req.json()) as Record<string, unknown>;
    switch (url.pathname) {
      case '/enqueue': {
        const raw = body as unknown as GlobalEntry;
        const e: GlobalEntry = {
          ...raw,
          gameMode: parseGameMode(raw.gameMode),
        };
        this.entries.set(e.ticketId, e);
        await this.ensureAlarm();
        return json({ ok: true });
      }
      case '/remove':
        for (const id of body.ticketIds as string[]) this.entries.delete(id);
        return json({ ok: true });
      case '/accept': {
        const p = this.proposals.get(body.proposalId as string);
        if (!p || !p.members.some((m) => m.ticketId === body.ticketId)) return json({ ok: false });
        p.accepted.add(body.ticketId as string);
        if (p.accepted.size === p.members.length) await this.launch(p);
        return json({ ok: true });
      }
      case '/decline': {
        const p = this.proposals.get(body.proposalId as string);
        if (p) this.fail(p, new Set([body.ticketId as string]));
        return json({ ok: true });
      }
    }
    return new Response('not found', { status: 404 });
  }

  private async ensureAlarm(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
  }

  async alarm(): Promise<void> {
    if (!this.sweeping) {
      this.sweeping = true;
      try {
        await this.sweep();
      } finally {
        this.sweeping = false;
      }
    }
    if (this.entries.size > 0 || this.proposals.size > 0) await this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
  }

  private mmStub(name: string) {
    return this.env.MATCHMAKER.get(this.env.MATCHMAKER.idFromName(name));
  }

  private async sweep(): Promise<void> {
    const now = Date.now();
    for (const p of [...this.proposals.values()]) {
      if (now >= p.deadline) {
        this.fail(
          p,
          new Set(p.members.filter((m) => !p.accepted.has(m.ticketId)).map((m) => m.ticketId)),
          true,
        );
      }
    }
    const list = [...this.entries.values()].sort((a, b) => a.at - b.at);
    const used = new Set<string>();
    for (const a of list) {
      if (used.has(a.ticketId)) continue;
      const cands = list
        .filter(
          (b) =>
            b !== a &&
            !used.has(b.ticketId) &&
            b.userId !== a.userId &&
            b.gameMode === a.gameMode &&
            crossAllowed(a, b, now),
        )
        .map((b) => ({ b, score: haversineKm(a.lat, a.lon, b.lat, b.lon) - ((now - b.at) / 1000) * 200 }))
        .sort((x, y) => x.score - y.score);
      if (cands.length === 0) continue;
      const take = Math.min(TABLE_SIZE - 1, cands.length);
      const group = [a, ...cands.slice(0, take).map((c) => c.b)];
      group.forEach((g) => used.add(g.ticketId));
      await this.tryPropose(group);
    }
  }

  private async tryPropose(group: GlobalEntry[]): Promise<void> {
    const locks = await Promise.all(
      group.map(async (e) => {
        try {
          const r = await post(this.mmStub(e.mm), '/lock', { ticketId: e.ticketId });
          return ((await r.json()) as { ok: boolean }).ok;
        } catch {
          return false;
        }
      }),
    );
    if (locks.some((ok) => !ok)) {
      group.forEach((e, i) => {
        if (locks[i]) void post(this.mmStub(e.mm), '/unlock', { ticketId: e.ticketId });
        else this.entries.delete(e.ticketId);
      });
      return;
    }
    for (const e of group) this.entries.delete(e.ticketId);
    const p: GlobalProposal = {
      id: 'gp-' + randomHex(6),
      gameMode: group[0].gameMode,
      members: group,
      accepted: new Set(),
      deadline: Date.now() + READY_MS,
    };
    this.proposals.set(p.id, p);
    const names = group.map((g) => g.name);
    await Promise.all(
      group.map((e) => post(this.mmStub(e.mm), '/propose', { ticketId: e.ticketId, proposalId: p.id, names })),
    );
  }

  private async launch(p: GlobalProposal): Promise<void> {
    this.proposals.delete(p.id);
    try {
      const originUrl = p.members[0]?.originUrl;
      const preferredRegion = p.members[0]?.region;
      const { roomId, tickets, unitUrl, wsUrls } = await createMatchRoom(
        this.env,
        p.members,
        1,
        p.gameMode,
        { originUrl, preferredRegion },
      );
      await Promise.all(
        p.members.map((e, i) =>
          post(this.mmStub(e.mm), '/assign', {
            ticketId: e.ticketId,
            roomId,
            ticket: tickets[i],
            unitUrl,
            wsUrl: wsUrls[i],
          }),
        ),
      );
    } catch (err) {
      console.error('global launch failed', err);
      for (const e of p.members) void post(this.mmStub(e.mm), '/requeue', { ticketId: e.ticketId });
    }
  }

  private fail(p: GlobalProposal, losers: Set<string>, timeout = false): void {
    this.proposals.delete(p.id);
    for (const e of p.members) {
      if (losers.has(e.ticketId)) {
        if (timeout) void post(this.mmStub(e.mm), '/drop', { ticketId: e.ticketId });
      } else {
        this.entries.set(e.ticketId, e);
        void post(this.mmStub(e.mm), '/requeue', { ticketId: e.ticketId });
      }
    }
    void this.ensureAlarm();
  }
}
