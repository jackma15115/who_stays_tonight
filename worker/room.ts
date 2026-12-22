import { DurableObject } from 'cloudflare:workers';
import {
  AI_THINK_MAX_MS,
  AI_THINK_MIN_MS,
  QUICK_EMOJIS,
  RANK_DELTA,
  REWARD_COINS,
  TABLE_SIZE,
  WORK_APPS,
  isRankedMode,
  type AiDifficulty,
  type WorkAppId,
} from '../shared/constants.ts';
import {
  advanceAfterDiceReveal,
  advanceAfterPhoneResult,
  advanceAfterReveal,
  advanceItemPhase,
  applyCallLiar,
  applyDiceBid,
  applyDiceCall,
  applyDropItem,
  applyPhoneCheck,
  applyPickTarget,
  applyPlayCards,
  applyTakeBreak,
  applyUseItem,
  createTableState,
  decideAiTurn,
  effectiveActionDeadlineMs,
  fixItemDraws,
  isActorTimedOut,
  itemPhaseDueMs,
  privateItems,
  reportNight,
  startNewRound,
  toPublicState,
  type SeatSeed,
  type TableEngineState,
} from '../shared/gameEngine.ts';
import {
  evaluateBotPoseBT,
  inspectBotSeatPsychState,
  sanitizeIncomingPose,
  type BotPoseEvent,
} from '../shared/poseBehaviorTree.ts';
import {
  actToPose,
  createBotDirector,
  directorNextCueAt,
  directorOnStare,
  directorPhoneApp,
  directorPopDue,
  directorResetMatch,
  directorSave,
  directorSync,
  directorTarget,
  directorTurnMove,
  poseToAct,
  type BotCue,
} from '../shared/botBehavior.ts';
import { setBotPace } from '../shared/botPersona.ts';
import { I18N } from '../shared/i18n.ts';
import type { ChatMessage, PrivateItems, RoomClientMsg, RoomServerMsg, SeatActName, SeatPoseFrame } from '../shared/protocol.ts';
import { randomHex, verifyToken, type RoomTicket, type UserToken } from './auth.ts';
import { getClusterSecret, parseServerMode, reportRoomMetrics, stripTrailingSlash } from './cluster.ts';
import { getUserProfile, settleMatch, type UserMatchSettlement } from './db.ts';
import {
  H_CHAR,
  H_CLUSTER_SECRET,
  H_NAME,
  H_OUTFIT,
  H_TICKET_NONCE,
  H_TICKET_SLOT,
  H_USER,
  json,
  type Env,
} from './env.ts';
import { resolveMasterDb } from './masterStore.ts';
import { countDressedBots, makeBotSlot, parseAiDifficulty, parseGameMode, type RoomInit } from './rooms.ts';

interface SocketMeta {
  ws: WebSocket;
  userId: string;
  seat: number;
}

type IncomingRoomMsg =
  | RoomClientMsg
  | { t: 'phone_tap'; app: WorkAppId; actionId?: string }
  | { t: 'ready'; actionId?: string }
  | { t: 'start_now'; aiDifficulty?: AiDifficulty; difficulty?: AiDifficulty; actionId?: string }
  | { t: 'start_private'; aiDifficulty?: AiDifficulty; difficulty?: AiDifficulty; actionId?: string }
  | { t: 'rematch'; actionId?: string };

type OutgoingRoomMsg =
  | RoomServerMsg
  | { t: 'emoji'; seatIndex: number; emoji: string; username: string; ts: number }
  | {
      t: 'match_result';
      winnerSeat: number | null;
      rewardCoins: number;
      rankDeltaWin: number;
      rankDeltaLoss: number;
      settlements: Record<string, UserMatchSettlement>;
    };

const CHAT_RATE_LIMIT_MS = 1_200;
const EMOJI_RATE_LIMIT_MS = 800;
const POSE_RATE_LIMIT_MS = 55;
const BOT_REACT_COOLDOWN_MS = 1_400;
const CHAT_MAX_LEN = 120;
const CHAT_HISTORY_LIMIT = 50;
const ACTION_ID_RING_LIMIT = 20;
const STALE_AUTO_TURN_WINDOW_MS = 2_500;

function send(ws: WebSocket, msg: OutgoingRoomMsg): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    /* ignore */
  }
}

function randomBombApp(): WorkAppId {
  return WORK_APPS[Math.floor(Math.random() * WORK_APPS.length)];
}

function extractActionId(msg: unknown): string | undefined {
  const raw = (msg as { actionId?: unknown })?.actionId;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 64);
  return trimmed.length > 0 ? trimmed : undefined;
}

function isStaleTurnError(errMsg?: string): boolean {
  if (!errMsg) return false;
  return (
    errMsg === 'not your turn' ||
    errMsg === 'not choosing target' ||
    errMsg === 'not your phone check' ||
    errMsg === 'nothing to drop' ||
    errMsg === 'invalid phase'
  );
}

export class RoomDO extends DurableObject<Env> {
  private engine: TableEngineState | null = null;
  private defaultAiDifficulty: AiDifficulty = 1;
  private masterCallbackUrl: string | null = null;
  private sockets = new Map<number, SocketMeta>(); // seat -> socket
  private nonceOwners = new Map<string, string>(); // ticket.j -> bound userId (allows same-user 30m reconnects)
  private readySeats = new Set<number>();
  private chatHistory: ChatMessage[] = [];
  private lastChatAt = new Map<number, number>();
  private lastEmojiAt = new Map<number, number>();
  private seatPoses = new Map<number, SeatPoseFrame>(); // pure in-memory pose cache (zero storage writes)
  private lastPoseAt = new Map<number, number>();
  private lastBotReactAt = new Map<number, number>();
  private processedActions = new Map<number, string[]>(); // seat -> last 20 processed actionIds
  private lastAutoActAt = new Map<number, number>(); // seat -> timestamp of server timeout fallback
  private settled = false;
  private matchSeq = 0;
  private stateSeq = 0;
  /** Makes the AI seats act like people: think times, small acts, emotes. See shared/botBehavior.ts. */
  private director = createBotDirector();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // AI_PACE: 1 (default) is the human-like pace of real play; tests and local work turn it down.
    setBotPace(env.AI_PACE);
    // ITEM_DRAWS: local tests only. A server for people never has it, and it is not heard where it is not 'dev'.
    if (env.ITEM_DRAWS && env.ENVIRONMENT === 'dev') console.warn(`[room] ITEM_DRAWS is set: the items are not drawn by chance but in this order: ${fixItemDraws(env.ITEM_DRAWS)}`);
  }

  private syncUnitMetrics(): void {
    if (!this.engine) return;
    reportRoomMetrics(this.engine.roomId, this.engine.phase, this.sockets.size);
  }

  private broadcastPose(frame: SeatPoseFrame, fromAct = false): void {
    const payload: OutgoingRoomMsg = {
      t: 'pose',
      seat: frame.seat,
      yaw: frame.yaw,
      pitch: frame.pitch,
      lean: frame.lean,
      gesture: frame.gesture,
      lookAtSeat: frame.lookAtSeat,
      ts: frame.ts,
      ...(fromAct ? { fromAct: true } : {}),
    };
    for (const meta of this.sockets.values()) {
      send(meta.ws, payload);
    }
  }

  private broadcastAct(
    seat: number,
    act: SeatActName,
    targetSeat: number | null,
    durMs: number,
    intensity: number,
    now: number,
  ): void {
    const payload: OutgoingRoomMsg = { t: 'act', seat, act, targetSeat, durMs, intensity, ts: now };
    for (const meta of this.sockets.values()) {
      send(meta.ws, payload);
    }
  }

  /** Sends what the director has queued for this moment: acts, emoji and spoken lines of the AI seats. */
  private flushBotCues(now: number): void {
    if (!this.engine) return;
    for (const cue of directorPopDue(this.engine, this.director, now)) {
      this.sendBotCue(cue, now);
    }
  }

  private sendBotCue(cue: BotCue, now: number): void {
    if (!this.engine) return;
    const seat = this.engine.seats[cue.seat];
    if (!seat) return;
    if (cue.kind === 'act' && cue.act) {
      this.broadcastAct(cue.seat, cue.act, cue.targetSeat ?? null, cue.durMs ?? 1_000, cue.intensity ?? 0.5, now);
      // Clients that only know poses get the nearest pose instead.
      const frame = actToPose(cue, now);
      if (frame) {
        this.seatPoses.set(cue.seat, frame);
        this.broadcastPose(frame, true);
      }
      return;
    }
    if (cue.kind === 'mutter') {
      for (const s of this.sockets.values()) send(s.ws, { t: 'mutter', seat: cue.seat, ts: now });
      return;
    }
    if (cue.kind === 'emoji' && cue.emoji) {
      const emojiChat: ChatMessage = { id: 'e_' + randomHex(6), seat: cue.seat, name: seat.name, emoji: cue.emoji, ts: now };
      for (const s of this.sockets.values()) {
        send(s.ws, { t: 'chat', msg: emojiChat });
        send(s.ws, { t: 'emoji', seatIndex: cue.seat, emoji: cue.emoji, username: seat.name, ts: now });
      }
      return;
    }
    if (cue.kind === 'chat' && cue.lineKey) {
      const text = I18N.zh.botLines[cue.lineKey];
      if (!text) return;
      const chatMsg: ChatMessage = { id: 'c_' + randomHex(6), seat: cue.seat, name: seat.name, text, key: cue.lineKey, ts: now };
      this.chatHistory.push(chatMsg);
      if (this.chatHistory.length > CHAT_HISTORY_LIMIT) {
        this.chatHistory.splice(0, this.chatHistory.length - CHAT_HISTORY_LIMIT);
      }
      for (const s of this.sockets.values()) {
        send(s.ws, { t: 'chat', msg: chatMsg });
      }
    }
  }

  private emitBotPose(
    botSeat: number,
    event: BotPoseEvent,
    targetSeat: number | null,
    starerSeat: number | null,
    now: number,
  ): void {
    if (!this.engine) return;
    const seat = this.engine.seats[botSeat];
    if (!seat || !seat.bot || !seat.alive) return;

    const psych = inspectBotSeatPsychState(this.engine, botSeat);
    const diff = parseAiDifficulty(seat.difficulty, this.defaultAiDifficulty);
    const evaluated = evaluateBotPoseBT({
      botSeat,
      difficulty: diff,
      event,
      isBluff: psych.isBluff,
      hasTrapCard: psych.hasTrapCard,
      targetSeat,
      starerSeat,
      dangerRatio: psych.dangerRatio,
    });
    const frame: SeatPoseFrame = {
      ...evaluated,
      ts: now,
    };
    this.seatPoses.set(botSeat, frame);
    this.broadcastPose(frame);
    // The same reaction as a named act, for clients that render acts.
    const named = poseToAct(frame);
    this.broadcastAct(botSeat, named.act, named.targetSeat, 1_400, 0.7, now);
  }

  private hasProcessedAction(seatIdx: number, actionId?: string): boolean {
    if (!actionId) return false;
    const ring = this.processedActions.get(seatIdx);
    return ring ? ring.includes(actionId) : false;
  }

  private recordProcessedAction(seatIdx: number, actionId?: string): void {
    if (!actionId) return;
    let ring = this.processedActions.get(seatIdx);
    if (!ring) {
      ring = [];
      this.processedActions.set(seatIdx, ring);
    }
    if (!ring.includes(actionId)) {
      ring.push(actionId);
      if (ring.length > ACTION_ID_RING_LIMIT) {
        ring.splice(0, ring.length - ACTION_ID_RING_LIMIT);
      }
    }
  }

  private isRecentAutoTimeoutForSeat(seatIdx: number, now: number, errMsg?: string): boolean {
    if (!isStaleTurnError(errMsg)) return false;
    const autoTs = this.lastAutoActAt.get(seatIdx) ?? 0;
    return autoTs > 0 && now - autoTs <= STALE_AUTO_TURN_WINDOW_MS;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === '/init' && req.method === 'POST') {
      if (this.engine && this.engine.phase !== 'ended') {
        return json({ error: 'room already active' }, 409);
      }
      const init = (await req.json()) as RoomInit;
      const gameMode = parseGameMode(init.gameMode);
      this.defaultAiDifficulty = parseAiDifficulty(init.aiDifficulty, 1);
      this.masterCallbackUrl = init.masterCallbackUrl?.trim() ? stripTrailingSlash(init.masterCallbackUrl) : null;

      const seeds: SeatSeed[] = init.slots.map((s) => ({
        userId: s.userId,
        name: s.name,
        bot: s.bot,
        difficulty: s.bot ? parseAiDifficulty(s.difficulty, this.defaultAiDifficulty) : s.difficulty,
        charId: s.charId,
        outfitId: s.outfitId,
        connected: s.bot,
      }));
      this.engine = createTableState(init.roomId, seeds, {
        isPrivate: init.isPrivate,
        code: init.code,
        gameMode,
        startImmediately: !init.isPrivate && seeds.length === TABLE_SIZE,
      });
      this.settled = false;
      this.matchSeq = 0;
      this.stateSeq = 0;
      this.sockets.clear();
      this.nonceOwners.clear();
      this.readySeats.clear();
      this.chatHistory = [];
      this.lastChatAt.clear();
      this.lastEmojiAt.clear();
      this.seatPoses.clear();
      this.lastPoseAt.clear();
      this.lastBotReactAt.clear();
      this.processedActions.clear();
      this.lastAutoActAt.clear();
      this.director = createBotDirector();
      directorSync(this.engine, this.director, Date.now());
      this.syncUnitMetrics();
      await this.scheduleNextAlarm();
      return json({ ok: true });
    }

    if (url.pathname === '/info' && req.method === 'GET') {
      if (!this.engine) return json({ error: 'room not found' }, 404);
      const userId = url.searchParams.get('userId');
      const existingSeat = userId ? this.engine.seats.findIndex((s) => s.userId === userId) : -1;
      const alreadyIn = existingSeat >= 0;
      const canJoin =
        alreadyIn ||
        (this.engine.isPrivate && this.engine.phase === 'lobby' && this.engine.seats.length < TABLE_SIZE);
      return json({
        roomId: this.engine.roomId,
        code: this.engine.code ?? null,
        gameMode: this.engine.gameMode,
        aiDifficulty: this.defaultAiDifficulty,
        phase: this.engine.phase,
        seatCount: this.engine.seats.length,
        existingSeat,
        canJoin,
      });
    }

    if (url.pathname === '/ws' || url.pathname.startsWith('/ws/room/')) {
      return this.handleWs(req);
    }

    return new Response('not found', { status: 404 });
  }

  private async handleWs(req: Request): Promise<Response> {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected websocket', { status: 426 });
    if (!this.engine) return new Response('room not found', { status: 404 });

    let userId = req.headers.get(H_USER) ?? '';
    let name = req.headers.get(H_NAME) ?? '';
    let charId = req.headers.get(H_CHAR) ?? '';
    let outfitId = req.headers.get(H_OUTFIT) ?? '';
    let slotHdr = req.headers.get(H_TICKET_SLOT);
    let nonce = req.headers.get(H_TICKET_NONCE);

    if (!userId) {
      const url = new URL(req.url);
      const ticketStr = url.searchParams.get('ticket');
      if (ticketStr) {
        const t = await verifyToken<RoomTicket>(this.env.GAME_SECRET, ticketStr, 't');
        if (!t || !t.u) return new Response('bad ticket', { status: 403 });
        userId = t.u;
        name = t.n || '';
        charId = t.c || '';
        outfitId = t.o || '';
        slotHdr = String(t.s);
        nonce = t.j;
        if ((!name || !charId || !outfitId)) {
          const masterDb = resolveMasterDb(this.env);
          if (masterDb) {
            const prof = await getUserProfile(masterDb, userId);
            if (prof) {
              name = name || prof.username;
              charId = charId || prof.equippedCharId;
              outfitId = outfitId || prof.equippedOutfitId;
            }
          }
        }
      } else {
        const rawAuth = req.headers.get('authorization') ?? '';
        const tokenStr = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : (url.searchParams.get('token') ?? '');
        const ut = tokenStr ? await verifyToken<UserToken>(this.env.GAME_SECRET, tokenStr, 'u') : null;
        const masterDb = resolveMasterDb(this.env);
        if (!ut || !masterDb) return new Response('unauthorized', { status: 401 });
        const prof = await getUserProfile(masterDb, ut.u);
        if (!prof) return new Response('user not found', { status: 404 });
        userId = prof.id;
        name = prof.username;
        charId = prof.equippedCharId;
        outfitId = prof.equippedOutfitId;
      }
    }
    name = name || 'Player';
    charId = charId || 'char_m1';
    outfitId = outfitId || 'outfit_m1_1';

    // Nonce is strictly bound to its first userId owner: same userId can reconnect freely for 30m, others get 403
    if (nonce) {
      const boundOwner = this.nonceOwners.get(nonce);
      if (boundOwner && boundOwner !== userId) {
        return new Response('ticket bound to another user', { status: 403 });
      }
    }

    let seatIdx = this.engine.seats.findIndex((s) => s.userId === userId);

    if (seatIdx >= 0 && slotHdr !== null) {
      const s = Number(slotHdr);
      if (s >= 0 && s !== seatIdx) {
        return new Response('ticket slot mismatch', { status: 403 });
      }
    }

    // Dynamic private-room lobby join (supports s === -1 join-token on GAME_UNIT & ALL_IN_ONE)
    if (seatIdx < 0 && this.engine.isPrivate && this.engine.phase === 'lobby' && this.engine.seats.length < TABLE_SIZE) {
      seatIdx = this.engine.seats.length;
      this.engine.seats.push({
        seat: seatIdx,
        userId,
        name,
        bot: false,
        difficulty: this.defaultAiDifficulty,
        charId,
        outfitId,
        alive: true,
        connected: true,
        handCount: 0,
        checkedApps: [],
        overtimeApp: null,
        energyDrinks: 0,
        hand: [],
        dice: [],
        bombApp: randomBombApp(),
        caughtLies: 0,
        honestPlays: 0,
        disconnectedAtMs: 0,
      });
    }

    if (seatIdx < 0) return new Response('room full or unauthorized', { status: 403 });
    if (nonce) this.nonceOwners.set(nonce, userId);

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();

    const prev = this.sockets.get(seatIdx);
    if (prev) {
      try {
        prev.ws.close(1000, 'reconnected');
      } catch {
        /* ignore */
      }
    }

    const wasPaused = !this.hasConnectedHuman();
    const nowConnect = Date.now();
    this.sockets.set(seatIdx, { ws: server, userId, seat: seatIdx });
    this.engine.seats[seatIdx].connected = true;
    this.engine.seats[seatIdx].disconnectedAtMs = 0;
    if (
      wasPaused &&
      this.engine.phase !== 'lobby' &&
      this.engine.phase !== 'ended' &&
      this.engine.deadlineMs > 0 &&
      this.engine.deadlineMs < nowConnect + 5_000
    ) {
      this.engine.deadlineMs = nowConnect + 5_000;
    }
    if (this.engine.phase === 'lobby') {
      this.engine.seats[seatIdx].name = name;
      this.engine.seats[seatIdx].charId = charId;
      this.engine.seats[seatIdx].outfitId = outfitId;
    }
    this.syncUnitMetrics();

    server.addEventListener('message', (ev) => {
      if (typeof ev.data !== 'string' || ev.data.length > 1024) return;
      let msg: IncomingRoomMsg;
      try {
        msg = JSON.parse(ev.data) as IncomingRoomMsg;
      } catch {
        return;
      }
      void this.onMessage(seatIdx, msg);
    });

    server.addEventListener('close', () => {
      if (this.sockets.get(seatIdx)?.ws === server) {
        this.sockets.delete(seatIdx);
        if (this.engine?.seats[seatIdx]) {
          this.engine.seats[seatIdx].connected = false;
          this.engine.seats[seatIdx].disconnectedAtMs = Date.now();
          this.syncUnitMetrics();
          this.broadcastState();
          void this.scheduleNextAlarm();
        }
      }
    });

    this.broadcastState();
    // Replay recent chat messages and latest seat pose frames to newly connected/reconnected socket
    for (const cm of this.chatHistory) {
      send(server, { t: 'chat', msg: cm });
    }
    for (const pf of this.seatPoses.values()) {
      send(server, {
        t: 'pose',
        seat: pf.seat,
        yaw: pf.yaw,
        pitch: pf.pitch,
        lean: pf.lean,
        gesture: pf.gesture,
        lookAtSeat: pf.lookAtSeat,
        ts: pf.ts,
      });
    }
    void this.scheduleNextAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  private async onMessage(seatIdx: number, msg: IncomingRoomMsg): Promise<void> {
    if (!this.engine) return;
    const now = Date.now();
    const sock = this.sockets.get(seatIdx);

    if (msg.t === 'ping') {
      if (sock) send(sock.ws, { t: 'pong', ts: msg.ts, serverTs: now });
      // (its wall clock: the match's is never behind it; the others hear of it with the next state)
      if (this.engine.seats[seatIdx] && !this.engine.seats[seatIdx].bot) reportNight(this.engine, msg.night, now);
      return;
    }

    if (msg.t === 'pose') {
      const last = this.lastPoseAt.get(seatIdx) ?? 0;
      if (now - last < POSE_RATE_LIMIT_MS) return;
      this.lastPoseAt.set(seatIdx, now);

      const frame = sanitizeIncomingPose(seatIdx, msg, this.engine.seats.length, now);
      this.seatPoses.set(seatIdx, frame);
      this.broadcastPose(frame);

      // Interactive psychological reaction when a human stares at an alive AI coworker
      if (
        frame.lookAtSeat !== null &&
        (this.engine.phase === 'playing' ||
          this.engine.phase === 'reveal' ||
          this.engine.phase === 'choose_target' ||
          this.engine.phase === 'phone_check')
      ) {
        const target = this.engine.seats[frame.lookAtSeat];
        if (target && target.bot && target.alive) {
          const lastReact = this.lastBotReactAt.get(target.seat) ?? 0;
          if (now - lastReact >= BOT_REACT_COOLDOWN_MS) {
            this.lastBotReactAt.set(target.seat, now);
            this.emitBotPose(target.seat, 'stared_at', this.engine.turnSeat, seatIdx, now);
            directorOnStare(this.engine, this.director, target.seat, now);
            void this.scheduleNextAlarm();
          }
        }
      }
      return;
    }

    if (msg.t === 'chat') {
      const last = this.lastChatAt.get(seatIdx) ?? 0;
      if (now - last < CHAT_RATE_LIMIT_MS) return;
      const sanitized = String(msg.text ?? '')
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .trim()
        .slice(0, CHAT_MAX_LEN);
      if (!sanitized) return;

      this.lastChatAt.set(seatIdx, now);
      const seat = this.engine.seats[seatIdx];
      const chatMsg: ChatMessage = {
        id: 'c_' + randomHex(6),
        seat: seatIdx,
        name: seat?.name ?? 'Player',
        text: sanitized,
        ts: now,
      };
      this.chatHistory.push(chatMsg);
      if (this.chatHistory.length > CHAT_HISTORY_LIMIT) {
        this.chatHistory.splice(0, this.chatHistory.length - CHAT_HISTORY_LIMIT);
      }
      for (const s of this.sockets.values()) {
        send(s.ws, { t: 'chat', msg: chatMsg });
      }
      return;
    }

    if (msg.t === 'emoji') {
      const last = this.lastEmojiAt.get(seatIdx) ?? 0;
      if (now - last < EMOJI_RATE_LIMIT_MS) return;
      const emoji = String(msg.emoji ?? '');
      if (!(QUICK_EMOJIS as readonly string[]).includes(emoji)) return;

      this.lastEmojiAt.set(seatIdx, now);
      const seat = this.engine.seats[seatIdx];
      const username = seat?.name ?? 'Player';
      const emojiChat: ChatMessage = {
        id: 'e_' + randomHex(6),
        seat: seatIdx,
        name: username,
        emoji,
        ts: now,
      };
      for (const s of this.sockets.values()) {
        send(s.ws, { t: 'chat', msg: emojiChat });
        send(s.ws, { t: 'emoji', seatIndex: seatIdx, emoji, username, ts: now });
      }
      return;
    }

    // Idempotent duplicate-packet protection: if this seat already executed actionId, re-ACK silently without error
    const actionId = extractActionId(msg);
    if (actionId && this.hasProcessedAction(seatIdx, actionId)) {
      this.sendStateToSeat(seatIdx, now, actionId);
      return;
    }

    if (msg.t === 'ready') {
      if (this.engine.phase !== 'lobby') return;
      this.recordProcessedAction(seatIdx, actionId);
      this.readySeats.add(seatIdx);
      if (this.engine.seats.length === TABLE_SIZE && this.readySeats.size >= this.engine.seats.length) {
        startNewRound(this.engine, now);
        this.syncUnitMetrics();
        this.broadcastState(now, seatIdx, actionId);
        await this.scheduleNextAlarm();
      } else if (actionId) {
        this.sendStateToSeat(seatIdx, now, actionId);
      }
      return;
    }

    if (msg.t === 'start_private' || msg.t === 'start_now') {
      if (!this.engine.isPrivate || this.engine.phase !== 'lobby' || seatIdx !== this.engine.hostSeat) return;
      this.recordProcessedAction(seatIdx, actionId);
      const rawDiff = msg.aiDifficulty ?? (msg as { difficulty?: AiDifficulty }).difficulty;
      const diff = parseAiDifficulty(rawDiff, this.defaultAiDifficulty);
      this.defaultAiDifficulty = diff;
      const usedChars = new Set(this.engine.seats.map((s) => s.charId));
      while (this.engine.seats.length < TABLE_SIZE) {
        const bot = makeBotSlot(diff, usedChars, countDressedBots(this.engine.seats));
        this.engine.seats.push({
          seat: this.engine.seats.length,
          userId: null,
          name: bot.name,
          bot: true,
          difficulty: bot.difficulty,
          charId: bot.charId,
          outfitId: bot.outfitId,
          alive: true,
          connected: true,
          handCount: 0,
          checkedApps: [],
          overtimeApp: null,
          energyDrinks: 0,
          hand: [],
          dice: [],
          bombApp: randomBombApp(),
          caughtLies: 0,
          honestPlays: 0,
          disconnectedAtMs: 0,
        });
      }
      startNewRound(this.engine, now);
      this.syncUnitMetrics();
      this.broadcastState(now, seatIdx, actionId);
      await this.scheduleNextAlarm();
      return;
    }

    if (msg.t === 'rematch') {
      if (this.engine.phase !== 'ended') return;
      this.recordProcessedAction(seatIdx, actionId);
      this.matchSeq += 1;
      this.settled = false;
      this.lastAutoActAt.clear();
      this.seatPoses.clear();
      this.lastPoseAt.clear();
      this.lastBotReactAt.clear();
      directorResetMatch(this.director);
      this.engine.round = 0;
      this.engine.winnerSeat = null;
      this.engine.rewardCoins = 0;
      this.engine.rankDeltaWin = 0;
      this.engine.rankDeltaLoss = 0;
      for (const s of this.engine.seats) {
        s.alive = true;
        s.hand = [];
        s.handCount = 0;
        s.dice = [];
        s.checkedApps = [];
        s.overtimeApp = null;
        s.energyDrinks = 0;
        s.bombApp = randomBombApp();
        s.caughtLies = 0;
        s.honestPlays = 0;
        s.callOpps = 0;
        s.callsMade = 0;
        s.roundPlayed = [];
        if (s.bot) {
          s.difficulty = parseAiDifficulty(s.difficulty, this.defaultAiDifficulty);
        }
      }
      startNewRound(this.engine, now);
      this.syncUnitMetrics();
      this.broadcastState(now, seatIdx, actionId);
      await this.scheduleNextAlarm();
      return;
    }

    if (msg.t === 'play_cards') {
      const res = applyPlayCards(this.engine, seatIdx, msg.cardIndices, now, msg.stamp === true);
      if (!res.ok) {
        if (this.isRecentAutoTimeoutForSeat(seatIdx, now, res.error)) {
          this.recordProcessedAction(seatIdx, actionId);
          this.sendStateToSeat(seatIdx, now, actionId);
          return;
        }
        if (sock) send(sock.ws, { t: 'error', msg: res.error ?? 'invalid play' });
        return;
      }
      this.recordProcessedAction(seatIdx, actionId);
      if (this.engine.phase === 'ended') await this.trySettleRewards();
      this.broadcastState(now, seatIdx, actionId);
      await this.scheduleNextAlarm();
      return;
    }

    if (msg.t === 'use_item' || msg.t === 'drop_item') {
      const res =
        msg.t === 'use_item'
          ? applyUseItem(this.engine, seatIdx, { item: msg.item, targetSeat: msg.targetSeat, card: msg.card, cardIndex: msg.cardIndex }, now)
          : applyDropItem(this.engine, seatIdx, Number(msg.index), now);
      if (!res.ok) {
        if (this.isRecentAutoTimeoutForSeat(seatIdx, now, res.error)) {
          this.recordProcessedAction(seatIdx, actionId);
          this.sendStateToSeat(seatIdx, now, actionId);
          return;
        }
        if (sock) send(sock.ws, { t: 'error', msg: res.error ?? 'invalid item' });
        return;
      }
      this.recordProcessedAction(seatIdx, actionId);
      this.broadcastState(now, seatIdx, actionId);
      await this.scheduleNextAlarm();
      return;
    }

    if (msg.t === 'take_break') {
      const res = applyTakeBreak(this.engine, seatIdx, msg.on === true);
      if (!res.ok) {
        if (sock) send(sock.ws, { t: 'error', msg: res.error ?? 'invalid item' });
        return;
      }
      this.recordProcessedAction(seatIdx, actionId);
      // (a secret choice: a message to anybody else would tell that somebody has made it)
      this.sendStateToSeat(seatIdx, now, actionId);
      return;
    }

    if (msg.t === 'call_liar') {
      const res = applyCallLiar(this.engine, seatIdx, now);
      if (!res.ok) {
        if (this.isRecentAutoTimeoutForSeat(seatIdx, now, res.error)) {
          this.recordProcessedAction(seatIdx, actionId);
          this.sendStateToSeat(seatIdx, now, actionId);
          return;
        }
        if (sock) send(sock.ws, { t: 'error', msg: res.error ?? 'cannot challenge' });
        return;
      }
      this.recordProcessedAction(seatIdx, actionId);
      if (this.engine.phase === 'ended') await this.trySettleRewards();
      this.broadcastState(now, seatIdx, actionId);
      await this.scheduleNextAlarm();
      return;
    }

    if (msg.t === 'pick_target') {
      const res = applyPickTarget(this.engine, seatIdx, Number(msg.targetSeat), now);
      if (!res.ok) {
        if (this.isRecentAutoTimeoutForSeat(seatIdx, now, res.error)) {
          this.recordProcessedAction(seatIdx, actionId);
          this.sendStateToSeat(seatIdx, now, actionId);
          return;
        }
        if (sock) send(sock.ws, { t: 'error', msg: res.error ?? 'invalid target' });
        return;
      }
      this.recordProcessedAction(seatIdx, actionId);
      if (this.engine.phase === 'ended') await this.trySettleRewards();
      this.broadcastState(now, seatIdx, actionId);
      await this.scheduleNextAlarm();
      return;
    }

    if (msg.t === 'check_phone' || msg.t === 'phone_tap') {
      const res = applyPhoneCheck(this.engine, seatIdx, msg.app, now);
      if (!res.ok) {
        if (this.isRecentAutoTimeoutForSeat(seatIdx, now, res.error)) {
          this.recordProcessedAction(seatIdx, actionId);
          this.sendStateToSeat(seatIdx, now, actionId);
          return;
        }
        if (sock) send(sock.ws, { t: 'error', msg: res.error ?? 'invalid app' });
        return;
      }
      this.recordProcessedAction(seatIdx, actionId);
      if (this.engine.phase === 'ended') await this.trySettleRewards();
      this.broadcastState(now, seatIdx, actionId);
      await this.scheduleNextAlarm();
      return;
    }

    if (msg.t === 'dice_bid') {
      const res = applyDiceBid(this.engine, seatIdx, Number(msg.quantity), Number(msg.face), now);
      if (!res.ok) {
        if (this.isRecentAutoTimeoutForSeat(seatIdx, now, res.error)) {
          this.recordProcessedAction(seatIdx, actionId);
          this.sendStateToSeat(seatIdx, now, actionId);
          return;
        }
        if (sock) send(sock.ws, { t: 'error', msg: res.error ?? 'invalid bid' });
        return;
      }
      this.recordProcessedAction(seatIdx, actionId);
      if (this.engine.phase === 'ended') await this.trySettleRewards();
      this.broadcastState(now, seatIdx, actionId);
      await this.scheduleNextAlarm();
      return;
    }

    if (msg.t === 'dice_call') {
      const callType = msg.callType === 'spot_on' ? 'spot_on' : 'liar';
      const res = applyDiceCall(this.engine, seatIdx, callType, now);
      if (!res.ok) {
        if (this.isRecentAutoTimeoutForSeat(seatIdx, now, res.error)) {
          this.recordProcessedAction(seatIdx, actionId);
          this.sendStateToSeat(seatIdx, now, actionId);
          return;
        }
        if (sock) send(sock.ws, { t: 'error', msg: res.error ?? 'cannot call' });
        return;
      }
      this.recordProcessedAction(seatIdx, actionId);
      if (this.engine.phase === 'ended') await this.trySettleRewards();
      this.broadcastState(now, seatIdx, actionId);
      await this.scheduleNextAlarm();
      return;
    }
  }

  private hasConnectedHuman(): boolean {
    if (!this.engine) return false;
    const humans = this.engine.seats.filter((s) => !s.bot);
    return humans.length === 0 || humans.some((s) => s.connected);
  }

  async alarm(): Promise<void> {
    // (with nobody connected the match goes on, its AI seats faster, and the seats of whoever left play themselves to the
    // end: the pay and the result are written all the same, and a loss is not escaped by closing the tab)
    if (!this.engine || this.engine.phase === 'lobby' || (this.engine.phase === 'ended' && !this.hasConnectedHuman())) {
      return;
    }
    const now = Date.now();
    this.flushBotCues(now);
    if (this.engine.phase === 'ended') {
      // Only the last reactions are left to send.
      await this.scheduleNextAlarm();
      return;
    }

    if (this.engine.phase === 'playing') {
      const active = this.engine.seats[this.engine.turnSeat];
      if (!active || !active.alive) {
        startNewRound(this.engine, now);
        await this.settleIfEnded();
        this.broadcastState(now);
      } else if (isActorTimedOut(this.engine, active, now)) {
        if (!active.bot) this.lastAutoActAt.set(active.seat, now);
        this.executeAutoTurn(active.seat, now);
        await this.settleIfEnded();
        this.broadcastState(now);
      }
    } else if (this.engine.phase === 'reveal' && now >= this.engine.deadlineMs) {
      advanceAfterReveal(this.engine, now);
      await this.settleIfEnded();
      this.broadcastState(now);
    } else if (this.engine.phase === 'choose_target') {
      const cIdx = this.engine.chooserSeat;
      const cSeat = cIdx !== null ? this.engine.seats[cIdx] : null;
      if (!cSeat || !cSeat.alive) {
        startNewRound(this.engine, now);
        await this.settleIfEnded();
        this.broadcastState(now);
      } else if (isActorTimedOut(this.engine, cSeat, now)) {
        if (!cSeat.bot) this.lastAutoActAt.set(cSeat.seat, now);
        const target = directorTarget(this.engine, this.director, cSeat.seat);
        const res = applyPickTarget(this.engine, cSeat.seat, target, now);
        if (!res.ok) startNewRound(this.engine, now);
        await this.settleIfEnded();
        this.broadcastState(now);
      }
    } else if (this.engine.phase === 'phone_check') {
      const pIdx = this.engine.punishedSeat;
      const pSeat = pIdx !== null ? this.engine.seats[pIdx] : null;
      if (!pSeat || !pSeat.alive) {
        startNewRound(this.engine, now);
        await this.settleIfEnded();
        this.broadcastState(now);
      } else if (isActorTimedOut(this.engine, pSeat, now)) {
        if (!pSeat.bot) this.lastAutoActAt.set(pSeat.seat, now);
        const save = pSeat.bot ? directorSave(this.director, pSeat.seat) : null;
        if (save && applyUseItem(this.engine, pSeat.seat, save, now).ok) {
          this.broadcastState(now);
          await this.scheduleNextAlarm();
          return;
        }
        const app = directorPhoneApp(this.engine, this.director, pSeat.seat);
        const res = applyPhoneCheck(this.engine, pSeat.seat, app, now);
        if (!res.ok) startNewRound(this.engine, now);
        this.broadcastState(now);
      }
    } else if (this.engine.phase === 'phone_result' && now >= this.engine.deadlineMs) {
      advanceAfterPhoneResult(this.engine, now);
      await this.settleIfEnded();
      this.broadcastState(now);
    } else if (this.engine.phase === 'dice_reveal' && now >= this.engine.deadlineMs) {
      advanceAfterDiceReveal(this.engine, now);
      await this.settleIfEnded();
      this.broadcastState(now);
    } else if (itemPhaseDueMs(this.engine) > 0 && now >= itemPhaseDueMs(this.engine)) {
      // (a click that comes just too late is no mistake)
      if (this.engine.phase === 'item_discard') this.engine.seats.forEach((s) => this.lastAutoActAt.set(s.seat, now));
      advanceItemPhase(this.engine, now);
      await this.settleIfEnded();
      this.broadcastState(now);
    }

    await this.scheduleNextAlarm();
  }

  /** After a step of the rules. Asked through a call: the phase that was checked before the step is not the phase after it. */
  private async settleIfEnded(): Promise<void> {
    if (this.engine?.phase === 'ended') await this.trySettleRewards();
  }

  private executeAutoTurn(seatIdx: number, now: number): 'play_or_bid' | 'challenge' | 'other' {
    if (!this.engine) return 'other';
    // A bot plays the move it settled on while it was thinking; a person who ran out of time gets a fresh one.
    let move = directorTurnMove(this.engine, this.director, seatIdx);
    if (move.action === 'use_item') {
      if (applyUseItem(this.engine, seatIdx, move.use, now).ok) return 'other';
      move = decideAiTurn(this.engine, seatIdx);
    }
    let res: { ok: boolean; error?: string };
    let kind: 'play_or_bid' | 'challenge' | 'other' = 'other';

    if (move.action === 'call_liar') {
      res = applyCallLiar(this.engine, seatIdx, now);
      kind = 'challenge';
    } else if (move.action === 'play_cards') {
      res = applyPlayCards(this.engine, seatIdx, move.cardIndices, now, move.stamp);
      kind = 'play_or_bid';
    } else if (move.action === 'dice_bid') {
      res = applyDiceBid(this.engine, seatIdx, move.quantity, move.face, now);
      kind = 'play_or_bid';
    } else {
      res = applyDiceCall(this.engine, seatIdx, move.action === 'dice_call' ? move.callType : 'liar', now);
      kind = 'challenge';
    }

    // Deadlock-free fallback if an edge case occurs
    if (!res.ok) {
      if (this.engine.gameMode === 'dice') {
        if (this.engine.currentBid) {
          applyDiceCall(this.engine, seatIdx, 'liar', now);
          kind = 'challenge';
        } else {
          applyDiceBid(this.engine, seatIdx, 1, 2, now);
          kind = 'play_or_bid';
        }
      } else {
        const seat = this.engine.seats[seatIdx];
        if (seat && seat.hand.length > 0) {
          applyPlayCards(this.engine, seatIdx, [0], now);
          kind = 'play_or_bid';
        } else if (this.engine.lastPlay) {
          applyCallLiar(this.engine, seatIdx, now, true);
          kind = 'challenge';
        } else {
          startNewRound(this.engine, now);
          kind = 'other';
        }
      }
    }

    return kind;
  }

  private async trySettleRewards(): Promise<void> {
    if (!this.engine || this.settled || this.engine.phase !== 'ended') return;
    this.settled = true;
    this.syncUnitMetrics();

    const humans = this.engine.seats.filter((s) => !s.bot && s.userId);
    const humanIds = humans.map((s) => s.userId!);
    const winner = this.engine.winnerSeat !== null ? this.engine.seats[this.engine.winnerSeat] : null;
    const winnerUserId = winner && !winner.bot ? winner.userId : null;

    const botDiffs = this.engine.seats.filter((s) => s.bot).map((s) => s.difficulty);
    const maxBotDiff = (botDiffs.length > 0 ? Math.max(...botDiffs) : this.defaultAiDifficulty) as AiDifficulty;
    const isOnlinePvP = humans.length >= 2;
    const winReward = isOnlinePvP ? REWARD_COINS.onlineWin : REWARD_COINS.aiWinByDifficulty[maxBotDiff];
    const playReward = isOnlinePvP ? REWARD_COINS.onlinePlay : REWARD_COINS.aiPlay;
    // (the item mode has no ranking points: settleMatch goes by the same rule)
    const ranked = isRankedMode(this.engine.gameMode);
    const rpWin = !ranked ? 0 : isOnlinePvP ? RANK_DELTA.onlineWin : RANK_DELTA.soloWinByDifficulty[maxBotDiff];
    const rpLoss = !ranked ? 0 : isOnlinePvP ? RANK_DELTA.onlineLoss : RANK_DELTA.soloLoss;
    const settleMode: 'online' | 'private' | 'solo' = this.engine.isPrivate
      ? 'private'
      : isOnlinePvP
        ? 'online'
        : 'solo';

    this.engine.rewardCoins = winReward;
    this.engine.rankDeltaWin = rpWin;
    this.engine.rankDeltaLoss = rpLoss;

    const matchLogId = this.matchSeq === 0 ? this.engine.roomId : `${this.engine.roomId}#${this.matchSeq}`;
    let settlements: Record<string, UserMatchSettlement> = {};

    const serverMode = parseServerMode(this.env.SERVER_MODE);
    const localDb = resolveMasterDb(this.env);
    const callbackBase =
      this.masterCallbackUrl ||
      (this.env.MASTER_PUBLIC_URL?.trim() ? stripTrailingSlash(this.env.MASTER_PUBLIC_URL) : null);

    try {
      if (callbackBase && (serverMode === 'GAME_UNIT' || !localDb)) {
        const res = await fetch(`${callbackBase}/internal/matches/settle`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            [H_CLUSTER_SECRET]: getClusterSecret(this.env),
          },
          body: JSON.stringify({
            roomId: matchLogId,
            gameMode: this.engine.gameMode,
            winnerUserId,
            participants: humanIds,
            mode: settleMode,
            maxBotDifficulty: maxBotDiff,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { ok?: boolean; settlements?: Record<string, UserMatchSettlement> };
          if (data?.settlements) settlements = data.settlements;
        } else {
          console.error('cluster settle callback HTTP error', res.status);
        }
      } else if (localDb) {
        settlements = await settleMatch(
          localDb,
          matchLogId,
          this.engine.gameMode,
          winnerUserId,
          humanIds,
          {
            mode: settleMode,
            maxBotDifficulty: maxBotDiff,
            winReward,
            playReward,
          },
        );
      }
    } catch (err) {
      console.error('settleMatch error', err);
    }

    for (const meta of this.sockets.values()) {
      send(meta.ws, {
        t: 'match_result',
        winnerSeat: this.engine.winnerSeat,
        rewardCoins: winReward,
        rankDeltaWin: rpWin,
        rankDeltaLoss: rpLoss,
        settlements,
      });
    }
  }

  private async scheduleNextAlarm(): Promise<void> {
    if (!this.engine || this.engine.phase === 'lobby' || (this.engine.phase === 'ended' && !this.hasConnectedHuman())) {
      return;
    }
    const now = Date.now();
    const cueAt = directorNextCueAt(this.director);
    if (this.engine.phase === 'ended') {
      if (cueAt > 0) await this.ctx.storage.setAlarm(Math.max(now + 150, cueAt));
      return;
    }
    let target = this.engine.deadlineMs || now + 1_000;

    if (this.engine.phase === 'playing') {
      const active = this.engine.seats[this.engine.turnSeat];
      if (active) {
        target = effectiveActionDeadlineMs(this.engine, active);
      }
    } else if (this.engine.phase === 'choose_target' && this.engine.chooserSeat !== null) {
      const cSeat = this.engine.seats[this.engine.chooserSeat];
      if (cSeat) {
        target = effectiveActionDeadlineMs(this.engine, cSeat);
      }
    } else if (this.engine.phase === 'phone_check' && this.engine.punishedSeat !== null) {
      const pSeat = this.engine.seats[this.engine.punishedSeat];
      if (pSeat) {
        target = effectiveActionDeadlineMs(this.engine, pSeat);
      }
    }

    if (itemPhaseDueMs(this.engine) > 0) target = itemPhaseDueMs(this.engine);

    // Wake up earlier if an AI seat has an act or an emote due before that.
    if (cueAt > 0 && cueAt < target) target = cueAt;
    await this.ctx.storage.setAlarm(Math.max(now + 150, target));
  }

  /** Item mode: what only this seat is told. */
  private itemsFor(seatIdx: number): { myItems?: PrivateItems } {
    const mine = this.engine ? privateItems(this.engine, seatIdx) : undefined;
    return mine ? { myItems: mine } : {};
  }

  private sendStateToSeat(seatIdx: number, now = Date.now(), ackActionId?: string): void {
    if (!this.engine) return;
    const meta = this.sockets.get(seatIdx);
    if (!meta) return;
    const pub = toPublicState(this.engine);
    const seat = this.engine.seats[seatIdx];
    send(meta.ws, {
      t: 'state',
      state: pub,
      mySeat: seatIdx,
      myHand: seat?.hand ?? [],
      myDice: seat?.dice ?? [],
      ...this.itemsFor(seatIdx),
      serverTs: now,
      seq: this.stateSeq,
      ...(ackActionId ? { ackActionId } : {}),
    });
  }

  private broadcastState(now = Date.now(), ackSeatIdx?: number, ackActionId?: string): void {
    if (!this.engine) return;
    // Every change of the game passes through here: let the director plan the AI seats for the new moment.
    directorSync(this.engine, this.director, now);
    this.stateSeq += 1;
    const seq = this.stateSeq;
    const pub = toPublicState(this.engine);
    for (const [seatIdx, meta] of this.sockets.entries()) {
      const seat = this.engine.seats[seatIdx];
      const includeAck = ackActionId && (ackSeatIdx === undefined || ackSeatIdx === seatIdx);
      send(meta.ws, {
        t: 'state',
        state: pub,
        mySeat: seatIdx,
        myHand: seat?.hand ?? [],
        myDice: seat?.dice ?? [],
        ...this.itemsFor(seatIdx),
        serverTs: now,
        seq,
        ...(includeAck ? { ackActionId } : {}),
      });
    }
  }
}
