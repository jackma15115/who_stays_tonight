#!/usr/bin/env node
/**
 * Overtime Liars (凌晨甩锅局) — Multi-Topology 3-Mode Distributed Cluster E2E Suite
 *
 * Pure Node 18+ ESM (zero external npm dependencies). Builds the Go server binary
 * (`go-server/cmd/overtime-server`) and validates 100% wire, token, failover, role-isolation,
 * and settlement parity across ALL 4 deployment topologies:
 *
 *   - Topology 1: Golang ALL_IN_ONE (`--mode ALL_IN_ONE`)
 *       Health (`runtime: 'golang'`, `serverMode: 'ALL_IN_ONE'`), Auth, Shop buy/equip,
 *       Solo AI difficulty 0..3 propagation, 4P Matchmaking -> Gameplay -> SQLite Settlement -> Leaderboard.
 *
 *   - Topology 2: Golang Distributed Cluster (`1 x Go GAME_MASTER` + `1 x DEAD unit` + `2 x Go GAME_UNITs`)
 *       `/internal/health` liveness probing & dead-unit failover, role isolation (`404` / `401|403` / `421`),
 *       Private Room Create (`/api/room`) + Join-Token Pulling (`/api/room/join`) -> Ticket-Only WS directly
 *       to `GAME_UNIT` (zero UserToken / zero DB on unit!) -> Gameplay -> `POST /internal/matches/settle`
 *       callback to `GAME_MASTER`, plus 4P `/ws/match` -> `GAME_UNIT` dispatch & settlement!
 *
 *   - Topology 3: Cloudflare Workers Distributed Cluster (`1 x Worker GAME_MASTER` + `1 x DEAD unit` + `2 x Worker GAME_UNITs`)
 *       Identical liveness failover, role isolation, join-token pulling, DB-free `GAME_UNIT` ticket-only WS
 *       gameplay, and `/internal/matches/settle` D1 callback verification on the Worker runtime!
 *
 *   - Topology 4: Hybrid Cross-Language Interop
 *       - 4A: `Cloudflare Worker GAME_MASTER` -> `Golang GAME_UNIT`
 *       - 4B: `Golang GAME_MASTER` -> `Cloudflare Worker GAME_UNIT`
 *       Proves 100% wire, WebSocket, internal REST, and HMAC join-token compatibility across both backends!
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const GO_SERVER_DIR = path.join(PROJECT_ROOT, 'go-server');
const GO_BINARY_PATH = '/tmp/overtime-go-server';
const WORKER_SERVER_SCRIPT = path.join(PROJECT_ROOT, 'scripts', 'e2e_local_server.mjs');

const SHARED_GAME_SECRET = 'cluster-e2e-shared-hmac-game-secret-2026';
const SHARED_CLUSTER_SECRET = 'cluster-e2e-internal-rpc-secret-2026';
const WORK_APPS = ['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'];

const results = [];
function recordPass(topology, name, detail = '') {
  results.push({ topology, name, detail });
  console.log(`  [PASS] [${topology}] ${name}${detail ? ` — ${detail}` : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForCondition(fn, { timeoutMs = 6000, intervalMs = 120, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(`Timeout (${timeoutMs}ms) waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

// ---------------- Allocate Ephemeral Free TCP Ports ----------------
async function allocateFreePorts(count) {
  const servers = [];
  const ports = [];
  try {
    for (let i = 0; i < count; i++) {
      const srv = net.createServer();
      await new Promise((resolve, reject) => {
        srv.once('error', reject);
        srv.listen(0, '127.0.0.1', resolve);
      });
      const addr = srv.address();
      ports.push(typeof addr === 'object' && addr ? addr.port : 0);
      servers.push(srv);
    }
  } finally {
    await Promise.all(
      servers.map((s) => new Promise((resolve) => s.close(() => resolve()))),
    );
  }
  return ports;
}

// ---------------- Resolve & Build Go Server Binary ----------------
function resolveGoCompiler() {
  const homeGo = path.join(os.homedir(), 'go-sdk', 'go', 'bin', 'go');
  const candidates = [
    process.env.GO_BIN,
    homeGo,
    '/home/spark/go-sdk/go/bin/go',
    '/usr/local/go/bin/go',
  ].filter(Boolean);

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return execFileSync('which', ['go'], { encoding: 'utf8' }).trim();
}

function buildGoServerBinary() {
  const goBin = resolveGoCompiler();
  console.log(`[BUILD] Compiling Go backend with ${goBin} -> ${GO_BINARY_PATH} ...`);
  const t0 = Date.now();
  execFileSync(
    goBin,
    ['build', '-o', GO_BINARY_PATH, './cmd/overtime-server'],
    {
      cwd: GO_SERVER_DIR,
      stdio: 'inherit',
      env: {
        ...process.env,
        PATH: `${path.dirname(goBin)}:${process.env.PATH || ''}`,
      },
    },
  );
  console.log(`[BUILD] Go binary ready (${Date.now() - t0} ms)\n`);
}

// ---------------- Pure Node 18 RFC-6455 WebSocket Client ----------------
class RawWsClient {
  constructor(urlStr, headers = {}) {
    this.url = new URL(urlStr);
    this.headers = headers;
    this.messages = [];
    this.waiters = [];
    this.closed = false;
    this.closeCode = null;
    this.closeReason = '';
    this._socket = null;
    this._rxBuf = Buffer.alloc(0);
    this._fragChunks = [];
  }

  connect(timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
      const port = Number(this.url.port) || 80;
      const host = this.url.hostname;
      const key = crypto.randomBytes(16).toString('base64');
      const expectedAccept = crypto
        .createHash('sha1')
        .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
        .digest('base64');

      const sock = net.createConnection({ host, port });
      this._socket = sock;
      sock.setNoDelay(true);

      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error(`WS connect timeout: ${this.url}`));
      }, timeoutMs);

      let upgraded = false;
      let headerBuf = Buffer.alloc(0);

      sock.on('connect', () => {
        const pathWithQuery = this.url.pathname + this.url.search;
        const lines = [
          `GET ${pathWithQuery} HTTP/1.1`,
          `Host: ${host}:${port}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
        ];
        for (const [k, v] of Object.entries(this.headers)) {
          lines.push(`${k}: ${v}`);
        }
        lines.push('', '');
        sock.write(lines.join('\r\n'));
      });

      sock.on('data', (chunk) => {
        if (!upgraded) {
          headerBuf = Buffer.concat([headerBuf, chunk]);
          const idx = headerBuf.indexOf('\r\n\r\n');
          if (idx < 0) return;

          const rawHead = headerBuf.subarray(0, idx).toString('utf8');
          const rest = headerBuf.subarray(idx + 4);
          const statusLine = rawHead.split('\r\n')[0] || '';
          const statusMatch = statusLine.match(/^HTTP\/1\.[01]\s+(\d{3})/);
          const statusCode = statusMatch ? Number(statusMatch[1]) : 0;
          if (statusCode !== 101) {
            clearTimeout(timer);
            const bodyText = rest.toString('utf8');
            sock.destroy();
            const err = new Error(`WS upgrade failed (${statusLine}): ${bodyText}`);
            err.statusCode = statusCode;
            reject(err);
            return;
          }
          const acceptMatch = rawHead.match(/sec-websocket-accept:\s*([^\r\n]+)/i);
          if (!acceptMatch || acceptMatch[1].trim() !== expectedAccept) {
            clearTimeout(timer);
            sock.destroy();
            reject(new Error('Invalid Sec-WebSocket-Accept header'));
            return;
          }
          upgraded = true;
          clearTimeout(timer);
          if (rest.length > 0) {
            this._rxBuf = rest;
            this._parseFrames();
          }
          resolve(this);
          return;
        }

        this._rxBuf = this._rxBuf.length === 0 ? chunk : Buffer.concat([this._rxBuf, chunk]);
        this._parseFrames();
      });

      sock.on('close', () => {
        this.closed = true;
        this._notifyWaiters();
      });

      sock.on('error', (err) => {
        if (!upgraded) {
          clearTimeout(timer);
          reject(err);
        }
        this.closed = true;
        this._notifyWaiters();
      });
    });
  }

  _parseFrames() {
    while (this._rxBuf.length >= 2) {
      const b0 = this._rxBuf[0];
      const b1 = this._rxBuf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (this._rxBuf.length < 4) return;
        len = this._rxBuf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this._rxBuf.length < 10) return;
        len = Number(this._rxBuf.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this._rxBuf.length < offset + maskLen + len) return;

      const payload = Buffer.from(this._rxBuf.subarray(offset + maskLen, offset + maskLen + len));
      if (masked) {
        const mask = this._rxBuf.subarray(offset, offset + 4);
        for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      }
      this._rxBuf = this._rxBuf.subarray(offset + maskLen + len);

      if (opcode === 0x8) {
        if (payload.length >= 2) {
          this.closeCode = payload.readUInt16BE(0);
          this.closeReason = payload.subarray(2).toString('utf8');
        }
        this.closed = true;
        try {
          this._socket?.end();
        } catch {
          /* ignore */
        }
        this._notifyWaiters();
        return;
      } else if (opcode === 0x9) {
        this._sendFrame(0x0a, payload);
      } else if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
        this._fragChunks.push(payload);
        if (fin) {
          const text = Buffer.concat(this._fragChunks).toString('utf8');
          this._fragChunks = [];
          try {
            const parsed = JSON.parse(text);
            this.messages.push(parsed);
            this._notifyWaiters();
          } catch {
            /* ignore non-json */
          }
        }
      }
    }
  }

  _sendFrame(opcode, payloadBuf) {
    if (this.closed || !this._socket) return;
    const mask = crypto.randomBytes(4);
    const len = payloadBuf.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 0x80 | len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 0x80 | 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | (opcode & 0x0f);
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    const maskedPayload = Buffer.from(payloadBuf);
    for (let i = 0; i < len; i++) maskedPayload[i] ^= mask[i & 3];
    this._socket.write(Buffer.concat([header, mask, maskedPayload]));
  }

  sendJson(obj) {
    this._sendFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8'));
  }

  _notifyWaiters() {
    for (let i = this.waiters.length - 1; i >= 0; i--) {
      const w = this.waiters[i];
      const idx = this.messages.findIndex((m, mIdx) => mIdx >= w.fromIndex && w.predicate(m));
      if (idx >= 0) {
        this.waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve({ msg: this.messages[idx], index: idx });
      } else if (this.closed) {
        this.waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.reject(
          new Error(
            `WS closed (${this.closeCode} ${this.closeReason}) while waiting: ${w.label}. Last msgs: ${JSON.stringify(
              this.messages.slice(-5),
            )}`,
          ),
        );
      }
    }
  }

  waitFor(predicate, { fromIndex = 0, timeoutMs = 10000, label = 'ws message' } = {}) {
    const existingIdx = this.messages.findIndex((m, idx) => idx >= fromIndex && predicate(m));
    if (existingIdx >= 0) {
      return Promise.resolve({ msg: this.messages[existingIdx], index: existingIdx });
    }
    if (this.closed) {
      return Promise.reject(new Error(`WS already closed while waiting for ${label}`));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.findIndex((w) => w.timer === timer);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(
          new Error(
            `Timeout (${timeoutMs}ms) waiting for ${label}. Last msgs: ${JSON.stringify(this.messages.slice(-4))}`,
          ),
        );
      }, timeoutMs);
      this.waiters.push({ predicate, fromIndex, timer, resolve, reject, label });
    });
  }

  close() {
    if (this.closed) return;
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(1000, 0);
    try {
      this._sendFrame(0x8, payload);
      this._socket?.end();
    } catch {
      /* ignore */
    }
    this.closed = true;
  }
}

// ---------------- HTTP & Process Helpers ----------------
async function httpJson(baseUrl, pathname, { method = 'GET', token = null, body = undefined, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h['authorization'] = `Bearer ${token}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}${pathname}`, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { rawText: text };
  }
  return { status: res.status, ok: res.ok, data, headers: res.headers };
}

/**
 * Spawns either a Golang (`runtime = 'golang'`) or Cloudflare Worker (`runtime = 'worker'`)
 * server instance in `ALL_IN_ONE`, `GAME_MASTER`, or `GAME_UNIT` mode and awaits readiness.
 */
async function spawnClusterNode({
  runtime, // 'golang' | 'worker'
  mode, // 'ALL_IN_ONE' | 'GAME_MASTER' | 'GAME_UNIT'
  port,
  dbPath = ':memory:',
  unitUrls = [],
  secret = SHARED_GAME_SECRET,
  clusterSecret = SHARED_CLUSTER_SECRET,
}) {
  const publicUrl = `http://127.0.0.1:${port}`;
  const args = [];
  let cmd;

  if (runtime === 'golang') {
    cmd = GO_BINARY_PATH;
    args.push(
      '--port',
      String(port),
      '--mode',
      mode,
      '--public-url',
      publicUrl,
      '--secret',
      secret,
      '--cluster-secret',
      clusterSecret,
    );
    if (mode !== 'GAME_UNIT' && dbPath) {
      args.push('--db', dbPath);
    }
    if (unitUrls.length > 0) {
      args.push('--unit-urls', unitUrls.join(','));
    }
  } else {
    cmd = 'node';
    args.push(
      WORKER_SERVER_SCRIPT,
      '--port',
      String(port),
      '--mode',
      mode,
      '--public-url',
      publicUrl,
      '--secret',
      secret,
      '--cluster-secret',
      clusterSecret,
    );
    if (mode !== 'GAME_UNIT' && dbPath) {
      args.push('--db', dbPath);
    }
    if (unitUrls.length > 0) {
      args.push('--unit-urls', unitUrls.join(','));
    }
  }

  const env = {
    ...process.env,
    PORT: String(port),
    SERVER_MODE: mode,
    PUBLIC_URL: publicUrl,
    GAME_SECRET: secret,
    CLUSTER_SECRET: clusterSecret,
    GAME_UNIT_URLS: unitUrls.join(','),
    ENVIRONMENT: 'dev',
    ALLOWED_ORIGINS: '*',
  };
  if (mode !== 'GAME_UNIT' && dbPath) {
    env.DB_PATH = dbPath;
  }

  const proc = spawn(cmd, args, {
    cwd: PROJECT_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs = [];
  const pushLog = (prefix, line) => {
    logs.push(`${prefix}${line}`);
    if (logs.length > 80) logs.shift();
  };

  let readyLineSeen = false;
  const rlOut = readline.createInterface({ input: proc.stdout });
  rlOut.on('line', (line) => {
    pushLog('[OUT] ', line);
    if (line.includes('READY')) readyLineSeen = true;
  });
  const rlErr = readline.createInterface({ input: proc.stderr });
  rlErr.on('line', (line) => pushLog('[ERR] ', line));

  let earlyExitCode = null;
  proc.once('exit', (code) => {
    earlyExitCode = code;
  });

  // Wait for HTTP probe readiness
  const deadline = Date.now() + 18_000;
  let ready = false;
  while (Date.now() < deadline) {
    if (earlyExitCode !== null) {
      throw new Error(
        `${runtime} (${mode} :${port}) exited prematurely (code=${earlyExitCode}):\n${logs.join('\n')}`,
      );
    }
    try {
      const probePath = mode === 'GAME_UNIT' ? '/internal/health' : '/api/health';
      const probeHeaders = mode === 'GAME_UNIT' ? { 'x-cluster-secret': clusterSecret } : {};
      const probe = await httpJson(publicUrl, probePath, { headers: probeHeaders });
      if (probe.status === 200) {
        ready = true;
        break;
      }
      if (readyLineSeen) {
        // Fallback probe to /api/region if /api/health returns 404
        const regProbe = await httpJson(publicUrl, '/api/region');
        if (regProbe.status === 200) {
          ready = true;
          break;
        }
      }
    } catch {
      /* retry */
    }
    await sleep(120);
  }

  if (!ready) {
    try {
      proc.kill('SIGKILL');
    } catch {
      /* ignore */
    }
    throw new Error(`Startup timeout for ${runtime} (${mode} :${port}). Logs:\n${logs.join('\n')}`);
  }

  return {
    runtime,
    mode,
    port,
    baseUrl: publicUrl,
    wsBaseUrl: `ws://127.0.0.1:${port}`,
    proc,
    logs,
    async stop() {
      if (proc.exitCode !== null) return;
      await new Promise((resolve) => {
        const killTimer = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            /* ignore */
          }
          resolve();
        }, 2500);
        proc.once('exit', () => {
          clearTimeout(killTimer);
          resolve();
        });
        try {
          proc.kill('SIGTERM');
        } catch {
          clearTimeout(killTimer);
          resolve();
        }
      });
    },
  };
}

/**
 * Builds a ticket-ONLY WebSocket URL targeting `GAME_UNIT` directly (explicitly
 * stripping any `token` UserToken parameter so we prove `GAME_UNIT` authenticates
 * purely via its HMAC `ticket` join-token with zero DB dependency!).
 */
function buildTicketOnlyUnitWsUrl({ wsUrl, unitUrl, roomId, ticket }) {
  assert.ok(ticket, 'Missing join ticket from GAME_MASTER');
  assert.ok(wsUrl || unitUrl, `Expected wsUrl or unitUrl from GAME_MASTER (roomId=${roomId})`);

  let target;
  if (wsUrl) {
    target = new URL(wsUrl);
  } else {
    const baseWs = unitUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    target = new URL(`/ws/room/${encodeURIComponent(roomId)}`, baseWs);
  }

  if (!target.pathname.includes('/ws/room/')) {
    target.pathname = `/ws/room/${encodeURIComponent(roomId)}`;
  }
  target.searchParams.set('v', '2');
  target.searchParams.set('ticket', ticket);
  target.searchParams.delete('token'); // CRITICAL: Prove DB-free GAME_UNIT requires ONLY ticket!
  return target.toString();
}

/**
 * Drives any 1..4 human-connected match (with 0..3 AI bots) to `phase === 'ended'`.
 * `socketsBySeat` maps `seatIndex -> RawWsClient` for human seats.
 */
async function playMatchToCompletion(socketsBySeat, gameMode) {
  const sockets = [...socketsBySeat.values()];
  assert.ok(sockets.length >= 1, 'Need at least 1 connected human socket');
  const observer = sockets[0];

  let lastActedSignature = '';
  let safetySteps = 0;

  while (safetySteps++ < 450) {
    let latestStateMsg = null;
    for (let i = observer.messages.length - 1; i >= 0; i--) {
      if (observer.messages[i].t === 'state') {
        latestStateMsg = observer.messages[i];
        break;
      }
    }
    assert.ok(latestStateMsg, 'Observer missing state message');
    const st = latestStateMsg.state;
    if (st.phase === 'ended') {
      return st;
    }

    const prevLen = observer.messages.length;
    const bidSig = st.currentBid ? `${st.currentBid.seat}:${st.currentBid.quantity}:${st.currentBid.face}` : 'none';
    const playSig = st.lastPlay ? `${st.lastPlay.seat}:${st.lastPlay.count}` : 'none';
    const checkedSig =
      st.punishedSeat !== null && st.seats[st.punishedSeat]
        ? st.seats[st.punishedSeat].checkedApps.length
        : 0;
    const sig = `${st.round}|${st.phase}|${st.turnSeat}|${st.pileCount}|${playSig}|${bidSig}|${st.chooserSeat}|${st.punishedSeat}|${checkedSig}`;

    if (sig !== lastActedSignature) {
      if (st.phase === 'playing' && socketsBySeat.has(st.turnSeat)) {
        lastActedSignature = sig;
        const actor = socketsBySeat.get(st.turnSeat);
        if (gameMode === 'dice') {
          if (!st.currentBid) {
            actor.sendJson({ t: 'dice_bid', quantity: Math.max(1, st.seats.filter((s) => s.alive).length * 5), face: 6 });
          } else {
            actor.sendJson({ t: 'dice_call', callType: 'liar' });
          }
        } else {
          if (!st.lastPlay) {
            actor.sendJson({ t: 'play_cards', cardIndices: [0] });
          } else {
            actor.sendJson({ t: 'call_liar' });
          }
        }
      } else if (st.phase === 'choose_target' && st.chooserSeat !== null && socketsBySeat.has(st.chooserSeat)) {
        lastActedSignature = sig;
        const actor = socketsBySeat.get(st.chooserSeat);
        const target = st.seats.find((s) => s.alive && s.seat !== st.chooserSeat);
        if (target) {
          actor.sendJson({ t: 'pick_target', targetSeat: target.seat });
        }
      } else if (st.phase === 'phone_check' && st.punishedSeat !== null && socketsBySeat.has(st.punishedSeat)) {
        lastActedSignature = sig;
        const actor = socketsBySeat.get(st.punishedSeat);
        const pSeat = st.seats[st.punishedSeat];
        const unchecked = WORK_APPS.find((a) => !pSeat.checkedApps.includes(a)) || WORK_APPS[0];
        actor.sendJson({ t: 'check_phone', app: unchecked });
      }
    }

    const nextEv = await observer.waitFor((m) => m.t === 'state', {
      fromIndex: prevLen,
      timeoutMs: 10_000,
      label: `match progression (${gameMode}, phase=${st.phase}, round=${st.round})`,
    });
    if (nextEv.msg.state.phase === 'ended') {
      return nextEv.msg.state;
    }
  }

  throw new Error(`Match (${gameMode}) exceeded 450 steps without ending`);
}

// =============================================================================
// Topology 1: Golang ALL_IN_ONE
// =============================================================================
async function runTopology1GoAllInOne() {
  const TOPO = 'Topo-1 Go ALL_IN_ONE';
  console.log('\n========================================================================');
  console.log(`[${TOPO}] Starting single Golang server in ALL_IN_ONE mode...`);
  console.log('========================================================================');

  const [port] = await allocateFreePorts(1);
  const dbPath = `/tmp/overtime_topo1_${process.pid}_${Date.now()}.sqlite`;
  const node = await spawnClusterNode({
    runtime: 'golang',
    mode: 'ALL_IN_ONE',
    port,
    dbPath,
  });

  try {
    // 1. Health endpoint
    const health = await httpJson(node.baseUrl, '/api/health');
    assert.equal(health.status, 200, `GET /api/health failed: ${JSON.stringify(health.data)}`);
    assert.equal(health.data.runtime, 'golang');
    assert.equal(health.data.serverMode || health.data.mode, 'ALL_IN_ONE');
    recordPass(TOPO, 'GET /api/health', `runtime=${health.data.runtime}, serverMode=${health.data.serverMode || health.data.mode}`);

    // 2. Register, Login, Profile & Pre-match Shop Equip
    const regA = await httpJson(node.baseUrl, '/api/register', {
      method: 'POST',
      body: { username: 'go_alice', password: 'password123', region: 'AS-SE', lang: 'en' },
    });
    assert.equal(regA.status, 200);
    assert.equal(regA.data.user.coins, 300);
    assert.equal(regA.data.user.rankPoints, 1000);
    const tokenA = regA.data.token;

    const loginA = await httpJson(node.baseUrl, '/api/login', {
      method: 'POST',
      body: { username: 'go_alice', password: 'password123' },
    });
    assert.equal(loginA.status, 200);

    const equipStarter = await httpJson(node.baseUrl, '/api/shop/equip', {
      method: 'POST',
      token: tokenA,
      body: { charId: 'char_f1', outfitId: 'outfit_f1_1' },
    });
    assert.equal(equipStarter.status, 200);
    assert.equal(equipStarter.data.user.equippedCharId, 'char_f1');
    recordPass(TOPO, 'Register, Login & Starter Equip', 'go_alice registered (300 coins, 1000 RP) and equipped char_f1');

    // 3. Solo AI Difficulty (0..3) Propagation + Goroutine Bot Turn Execution
    for (const diff of [0, 1, 2, 3]) {
      const mode = ['classic', 'devil', 'chaos', 'dice'][diff];
      const solo = await httpJson(node.baseUrl, '/api/solo', {
        method: 'POST',
        token: tokenA,
        body: { gameMode: mode, aiDifficulty: diff },
      });
      assert.equal(solo.status, 200, `POST /api/solo failed: ${JSON.stringify(solo.data)}`);
      assert.ok(solo.data.roomId && solo.data.ticket);

      const wsUrl =
        solo.data.wsUrl ||
        `${node.wsBaseUrl}/ws/room/${encodeURIComponent(solo.data.roomId)}?v=2&ticket=${encodeURIComponent(solo.data.ticket)}`;
      const u = new URL(wsUrl);
      u.searchParams.set('v', '2');
      if (!u.searchParams.get('ticket')) u.searchParams.set('ticket', solo.data.ticket);

      const ws = await new RawWsClient(u.toString()).connect();
      try {
        const initEv = await ws.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', {
          label: `Go solo init (${mode}, diff=${diff})`,
        });
        const bots = initEv.msg.state.seats.filter((s) => s.bot);
        assert.equal(bots.length, 3);
        assert.ok(
          bots.every((b) => b.difficulty === diff),
          `Expected bots difficulty=${diff}, got ${bots.map((b) => b.difficulty)}`,
        );

        let fromIdx = initEv.index + 1;
        if (initEv.msg.state.turnSeat === initEv.msg.mySeat) {
          if (mode === 'dice') {
            ws.sendJson({ t: 'dice_bid', quantity: 1, face: 2 });
          } else {
            ws.sendJson({ t: 'play_cards', cardIndices: [0] });
          }
          const afterHuman = await ws.waitFor((m) => m.t === 'state' && m.state.turnSeat !== initEv.msg.mySeat, {
            fromIndex: fromIdx,
            label: 'turn advance to bot',
          });
          fromIdx = afterHuman.index + 1;
        }
        await ws.waitFor((m) => m.t === 'state', {
          fromIndex: fromIdx,
          timeoutMs: 6500,
          label: `Go bot autonomous turn (${mode}, diff=${diff})`,
        });
      } finally {
        ws.close();
      }
    }
    recordPass(TOPO, 'Solo AI Difficulty 0..3 & Bot Timers', 'Verified across classic/devil/chaos/dice');

    // 4. 4-Player Matchmaking + Full Match + SQLite Settlement + Post-Match Shop Buy + Leaderboard
    const pRegs = await Promise.all(
      ['go_p1', 'go_p2', 'go_p3', 'go_p4'].map((u) =>
        httpJson(node.baseUrl, '/api/register', {
          method: 'POST',
          body: { username: u, password: 'password123', region: 'AS-SE' },
        }),
      ),
    );
    const players = pRegs.map((r) => {
      assert.equal(r.status, 200);
      return { user: r.data.user, token: r.data.token };
    });

    const mmSockets = await Promise.all(
      players.map((p) =>
        new RawWsClient(
          `${node.wsBaseUrl}/ws/match?v=2&token=${encodeURIComponent(p.token)}&gameMode=devil`,
        ).connect(),
      ),
    );

    const foundEvs = await Promise.all(
      mmSockets.map((ws) => ws.waitFor((m) => m.t === 'found', { label: 'Go 4P found' })),
    );
    const proposalId = foundEvs[0].msg.proposalId;
    for (const ws of mmSockets) ws.sendJson({ t: 'accept', proposalId });

    const matchedEvs = await Promise.all(
      mmSockets.map((ws) => ws.waitFor((m) => m.t === 'matched', { label: 'Go 4P matched' })),
    );
    const roomId = matchedEvs[0].msg.roomId;
    for (const ws of mmSockets) ws.close();

    const roomSockets = await Promise.all(
      players.map((p, idx) => {
        const rawWsUrl =
          matchedEvs[idx].msg.wsUrl ||
          `${node.wsBaseUrl}/ws/room/${encodeURIComponent(roomId)}?v=2&ticket=${encodeURIComponent(
            matchedEvs[idx].msg.ticket,
          )}`;
        const u = new URL(rawWsUrl);
        u.searchParams.set('v', '2');
        if (!u.searchParams.get('ticket')) u.searchParams.set('ticket', matchedEvs[idx].msg.ticket);
        return new RawWsClient(u.toString()).connect();
      }),
    );

    const initStates = await Promise.all(
      roomSockets.map((ws) => ws.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', { label: 'Go 4P room init' })),
    );
    const bySeat = new Map();
    for (let i = 0; i < roomSockets.length; i++) {
      bySeat.set(initStates[i].msg.mySeat, roomSockets[i]);
    }

    const finalState = await playMatchToCompletion(bySeat, 'devil');
    assert.notEqual(finalState.winnerSeat, null);
    const winnerUserId = finalState.seats[finalState.winnerSeat].userId;
    assert.ok(winnerUserId);
    for (const ws of roomSockets) ws.close();

    // Poll SQLite settlement & verify coins + RP
    await waitForCondition(
      async () => {
        const check = await httpJson(node.baseUrl, '/api/me', { token: players[0].token });
        return check.data?.user?.gamesPlayed === 1;
      },
      { label: 'Go ALL_IN_ONE SQLite settlement' },
    );

    for (const p of players) {
      const me = (await httpJson(node.baseUrl, '/api/me', { token: p.token })).data.user;
      const isWin = p.user.id === winnerUserId;
      assert.equal(me.coins, 300 + (isWin ? 200 : 40));
      assert.equal(me.rankPoints, 1000 + (isWin ? 32 : -20));
      assert.equal(me.gamesPlayed, 1);
      assert.equal(me.wins, isWin ? 1 : 0);
    }
    recordPass(TOPO, '4P Matchmaking, Devil Gameplay & SQLite Settlement', `winner=${winnerUserId} (+200 coins/+32 RP)`);

    // Winner buys 350-coin outfit_m1_2 & equips it; verify leaderboard
    const winnerPlayer = players.find((p) => p.user.id === winnerUserId);
    const buyRes = await httpJson(node.baseUrl, '/api/shop/buy', {
      method: 'POST',
      token: winnerPlayer.token,
      body: { itemId: 'outfit_m1_2' },
    });
    assert.equal(buyRes.status, 200);
    assert.equal(buyRes.data.user.coins, 500 - 350);

    const lb = await httpJson(node.baseUrl, '/api/leaderboard?scope=global', { token: winnerPlayer.token });
    assert.equal(lb.status, 200);
    assert.equal(lb.data.entries[0].userId, winnerUserId);
    recordPass(TOPO, 'Post-Match Shop Buy & Global Leaderboard', 'Winner purchased outfit_m1_2 & ranked #1 (1032 RP)');
  } finally {
    await node.stop();
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    }
  }
}

// =============================================================================
// Reusable Distributed Cluster Verifier (Topologies 2, 3, 4A, 4B)
// =============================================================================
async function verifyDistributedCluster({
  topoLabel,
  masterRuntime, // 'golang' | 'worker'
  unitRuntimes, // e.g. ['golang', 'golang'] or ['worker', 'worker'] or ['golang']
  tagPrefix,
}) {
  console.log('\n========================================================================');
  console.log(
    `[${topoLabel}] Booting 1 x ${masterRuntime} GAME_MASTER + 1 x DEAD unit + ${unitRuntimes.length} x GAME_UNIT (${unitRuntimes.join(', ')})...`,
  );
  console.log('========================================================================');

  const allocatedPorts = await allocateFreePorts(2 + unitRuntimes.length);
  const masterPort = allocatedPorts[0];
  const deadPort = allocatedPorts[1];
  const unitPorts = allocatedPorts.slice(2);

  const deadUnitUrl = `http://127.0.0.1:${deadPort}`;
  const liveUnitUrls = unitPorts.map((p) => `http://127.0.0.1:${p}`);
  // Put DEAD unit FIRST in --unit-urls to prove liveness probe failover!
  const configuredUnitUrls = [deadUnitUrl, ...liveUnitUrls];

  const dbPath = `/tmp/overtime_${tagPrefix}_${process.pid}_${Date.now()}.sqlite`;
  const spawnedUnits = [];
  let masterNode = null;

  try {
    // Spawn GAME_UNITs sequentially (prevents concurrent /tmp/worker_bundle.mjs writes on Worker runtime)
    for (let i = 0; i < unitRuntimes.length; i++) {
      const unitNode = await spawnClusterNode({
        runtime: unitRuntimes[i],
        mode: 'GAME_UNIT',
        port: unitPorts[i],
      });
      spawnedUnits.push(unitNode);
    }

    // Spawn GAME_MASTER configured with [deadUnitUrl, ...liveUnitUrls]
    masterNode = await spawnClusterNode({
      runtime: masterRuntime,
      mode: 'GAME_MASTER',
      port: masterPort,
      dbPath,
      unitUrls: configuredUnitUrls,
    });

    // -------------------------------------------------------------------------
    // A. Health & Role Isolation Assertions
    // -------------------------------------------------------------------------
    const masterHealth = await httpJson(masterNode.baseUrl, '/api/health');
    assert.equal(masterHealth.status, 200);
    assert.equal(masterHealth.data.runtime, masterRuntime);
    assert.equal(masterHealth.data.serverMode || masterHealth.data.mode, 'GAME_MASTER');

    for (let i = 0; i < spawnedUnits.length; i++) {
      const uNode = spawnedUnits[i];
      // Unauthenticated /internal/health must be rejected (401 or 403)
      const unauthInternal = await httpJson(uNode.baseUrl, '/internal/health');
      assert.ok(
        unauthInternal.status === 401 || unauthInternal.status === 403,
        `Expected 401/403 on unauthenticated GAME_UNIT /internal/health, got ${unauthInternal.status}`,
      );

      // Authenticated /internal/health must succeed
      const authInternal = await httpJson(uNode.baseUrl, '/internal/health', {
        headers: { 'x-cluster-secret': SHARED_CLUSTER_SECRET },
      });
      assert.equal(authInternal.status, 200);
      assert.equal(authInternal.data.ok, true);
      assert.equal(authInternal.data.runtime, unitRuntimes[i]);
      assert.equal(authInternal.data.mode || authInternal.data.serverMode, 'GAME_UNIT');

      // GAME_UNIT must reject /api/register (404) & /ws/match (404 / non-101)
      const regOnUnit = await httpJson(uNode.baseUrl, '/api/register', {
        method: 'POST',
        body: { username: 'illegal_on_unit', password: 'password123' },
      });
      assert.equal(regOnUnit.status, 404, `GAME_UNIT must reject /api/register with 404, got ${regOnUnit.status}`);

      let matchOnUnitRejected = false;
      try {
        const badWs = await new RawWsClient(`${uNode.wsBaseUrl}/ws/match?v=2&token=fake`).connect();
        badWs.close();
      } catch (err) {
        matchOnUnitRejected = err.statusCode === 404 || /404/.test(err.message);
      }
      assert.ok(matchOnUnitRejected, 'GAME_UNIT must reject /ws/match with 404');
    }

    // GAME_MASTER must reject /ws/room/:roomId with 421 Misdirected Request
    const roomHttpOnMaster = await httpJson(masterNode.baseUrl, '/ws/room/test-room?v=2');
    let roomWsStatusOnMaster = roomHttpOnMaster.status;
    if (roomWsStatusOnMaster !== 421) {
      try {
        const badMasterRoomWs = await new RawWsClient(`${masterNode.wsBaseUrl}/ws/room/test-room?v=2`).connect();
        badMasterRoomWs.close();
      } catch (err) {
        roomWsStatusOnMaster = err.statusCode || 0;
      }
    }
    assert.equal(
      roomWsStatusOnMaster,
      421,
      `GAME_MASTER must reject /ws/room/test-room with 421, got ${roomWsStatusOnMaster}`,
    );
    recordPass(
      topoLabel,
      'Role Isolation & /internal/health Auth',
      'GAME_UNIT blocks /api/register (404), /ws/match (404), unauthed /internal/* (401/403); GAME_MASTER blocks /ws/room/* (421)',
    );

    // -------------------------------------------------------------------------
    // B. Dead-Unit Failover + Private Room Create & Join-Token Pulling + Settlement Callback
    // -------------------------------------------------------------------------
    const regHost = await httpJson(masterNode.baseUrl, '/api/register', {
      method: 'POST',
      body: { username: `${tagPrefix}_host`, password: 'password123', region: 'AS-SE' },
    });
    const regGuest = await httpJson(masterNode.baseUrl, '/api/register', {
      method: 'POST',
      body: { username: `${tagPrefix}_guest`, password: 'password123', region: 'AS-SE' },
    });
    assert.equal(regHost.status, 200);
    assert.equal(regGuest.status, 200);
    const hostUser = regHost.data.user;
    const hostToken = regHost.data.token;
    const guestUser = regGuest.data.user;
    const guestToken = regGuest.data.token;

    // Host calls POST /api/room on GAME_MASTER -> skips deadPort -> allocates on live GAME_UNIT!
    const createdRoom = await httpJson(masterNode.baseUrl, '/api/room', {
      method: 'POST',
      token: hostToken,
      body: { gameMode: 'dice', aiDifficulty: 2 },
    });
    assert.equal(createdRoom.status, 200, `POST /api/room failed: ${JSON.stringify(createdRoom.data)}`);
    const privRoomId = createdRoom.data.roomId;
    const privCode = createdRoom.data.code || createdRoom.data.roomCode;
    assert.ok(privRoomId && privCode && privCode.length === 6);
    assert.ok(createdRoom.data.ticket, 'POST /api/room must return unit-minted join ticket for host');
    assert.ok(
      liveUnitUrls.includes(createdRoom.data.unitUrl),
      `Expected unitUrl in live units ${JSON.stringify(liveUnitUrls)} (skipping dead ${deadUnitUrl}), got ${createdRoom.data.unitUrl}`,
    );

    // Guest calls POST /api/room/join with 6-char code on GAME_MASTER -> pulls fresh join ticket from exact same GAME_UNIT!
    const joinedRoom = await httpJson(masterNode.baseUrl, '/api/room/join', {
      method: 'POST',
      token: guestToken,
      body: { roomCode: privCode, code: privCode },
    });
    assert.equal(joinedRoom.status, 200, `POST /api/room/join failed: ${JSON.stringify(joinedRoom.data)}`);
    assert.equal(joinedRoom.data.roomId, privRoomId);
    assert.equal(joinedRoom.data.unitUrl, createdRoom.data.unitUrl, 'Guest must be routed to the exact GAME_UNIT hosting the room');
    assert.ok(joinedRoom.data.ticket && joinedRoom.data.ticket !== createdRoom.data.ticket, 'Guest must receive distinct join ticket');

    // Both Host & Guest connect WebSockets DIRECTLY to GAME_UNIT with ONLY `ticket` (NO UserToken!)
    const hostWsUrl = buildTicketOnlyUnitWsUrl({
      wsUrl: createdRoom.data.wsUrl,
      unitUrl: createdRoom.data.unitUrl,
      roomId: privRoomId,
      ticket: createdRoom.data.ticket,
    });
    const guestWsUrl = buildTicketOnlyUnitWsUrl({
      wsUrl: joinedRoom.data.wsUrl,
      unitUrl: joinedRoom.data.unitUrl,
      roomId: privRoomId,
      ticket: joinedRoom.data.ticket,
    });
    assert.ok(!hostWsUrl.includes(`:${masterPort}`), 'Host WS must connect directly to GAME_UNIT, not GAME_MASTER');
    assert.ok(!hostWsUrl.includes(`:${deadPort}`), 'Host WS must never target dead unit');
    assert.ok(!hostWsUrl.includes('token='), 'Host WS must NOT pass UserToken');

    const wsHost = await new RawWsClient(hostWsUrl).connect();
    const wsGuest = await new RawWsClient(guestWsUrl).connect();

    await wsHost.waitFor((m) => m.t === 'state' && m.state.seats.length === 2, {
      label: `${topoLabel} private lobby 2 seats`,
    });
    const guestLobbyEv = await wsGuest.waitFor((m) => m.t === 'state' && m.state.seats.length === 2, {
      label: `${topoLabel} guest lobby 2 seats`,
    });

    wsHost.sendJson({ t: 'start_private', aiDifficulty: 2 });
    const hostPlayEv = await wsHost.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', {
      label: `${topoLabel} private dice started`,
    });
    const guestPlayEv = await wsGuest.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', {
      label: `${topoLabel} guest private dice started`,
    });

    const spawnedBots = hostPlayEv.msg.state.seats.filter((s) => s.bot);
    assert.equal(spawnedBots.length, 2);
    assert.ok(spawnedBots.every((b) => b.difficulty === 2), 'Bots on GAME_UNIT must inherit difficulty === 2');

    const privBySeat = new Map([
      [hostPlayEv.msg.mySeat, wsHost],
      [guestPlayEv.msg.mySeat ?? guestLobbyEv.msg.mySeat, wsGuest],
    ]);
    const privFinal = await playMatchToCompletion(privBySeat, 'dice');
    assert.equal(privFinal.phase, 'ended');
    const privWinnerUserId =
      privFinal.winnerSeat !== null ? privFinal.seats[privFinal.winnerSeat]?.userId ?? null : null;

    wsHost.close();
    wsGuest.close();

    // Verify GAME_UNIT -> POST /internal/matches/settle callback updated GAME_MASTER DB!
    await waitForCondition(
      async () => {
        const hMe = await httpJson(masterNode.baseUrl, '/api/me', { token: hostToken });
        const gMe = await httpJson(masterNode.baseUrl, '/api/me', { token: guestToken });
        return hMe.data?.user?.gamesPlayed === 1 && gMe.data?.user?.gamesPlayed === 1;
      },
      { timeoutMs: 8000, label: `${topoLabel} private room /internal/matches/settle callback` },
    );

    for (const [u, tok] of [
      [hostUser, hostToken],
      [guestUser, guestToken],
    ]) {
      const prof = (await httpJson(masterNode.baseUrl, '/api/me', { token: tok })).data.user;
      const won = u.id === privWinnerUserId;
      assert.equal(prof.coins, 300 + (won ? 200 : 40), `Private room settled coins mismatch for ${u.username}`);
      assert.equal(prof.rankPoints, 1000 + (won ? 32 : -20), `Private room settled RP mismatch for ${u.username}`);
      const mHist = await httpJson(masterNode.baseUrl, '/api/matches', { token: tok });
      assert.ok(
        mHist.data.matches.some((m) => m.roomId === privRoomId),
        `Expected ${privRoomId} in GAME_MASTER /api/matches for ${u.username}`,
      );
    }
    recordPass(
      topoLabel,
      'Dead-Unit Failover + Private Room Join-Token Pulling + Ticket-Only WS + Settlement Callback',
      `Skipped dead :${deadPort} -> played on ${createdRoom.data.unitUrl} -> settled ${privRoomId} on GAME_MASTER`,
    );

    // -------------------------------------------------------------------------
    // C. 4-Player Matchmaking on GAME_MASTER -> Direct GAME_UNIT Dispatch -> Settlement
    // -------------------------------------------------------------------------
    const fourRegs = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        httpJson(masterNode.baseUrl, '/api/register', {
          method: 'POST',
          body: { username: `${tagPrefix}_mm${n}`, password: 'password123', region: 'AS-SE' },
        }),
      ),
    );
    const mmPlayers = fourRegs.map((r) => {
      assert.equal(r.status, 200);
      return { user: r.data.user, token: r.data.token };
    });

    const mmSockets = await Promise.all(
      mmPlayers.map((p) =>
        new RawWsClient(
          `${masterNode.wsBaseUrl}/ws/match?v=2&token=${encodeURIComponent(p.token)}&gameMode=classic`,
        ).connect(),
      ),
    );

    const foundEvs = await Promise.all(
      mmSockets.map((ws) => ws.waitFor((m) => m.t === 'found', { label: `${topoLabel} 4P found` })),
    );
    const proposalId = foundEvs[0].msg.proposalId;
    for (const ws of mmSockets) ws.sendJson({ t: 'accept', proposalId });

    const matchedEvs = await Promise.all(
      mmSockets.map((ws) => ws.waitFor((m) => m.t === 'matched', { label: `${topoLabel} 4P matched` })),
    );
    for (const ws of mmSockets) ws.close();

    const onlineRoomId = matchedEvs[0].msg.roomId;
    assert.ok(onlineRoomId);

    const unitRoomSockets = await Promise.all(
      mmPlayers.map((_, idx) => {
        const m = matchedEvs[idx].msg;
        const ticketOnlyUrl = buildTicketOnlyUnitWsUrl({
          wsUrl: m.wsUrl,
          unitUrl: m.unitUrl,
          roomId: onlineRoomId,
          ticket: m.ticket,
        });
        assert.ok(!ticketOnlyUrl.includes(`:${masterPort}`), 'Matched wsUrl must target GAME_UNIT directly');
        assert.ok(!ticketOnlyUrl.includes(`:${deadPort}`), 'Matched wsUrl must skip dead unit');
        assert.ok(!ticketOnlyUrl.includes('token='), 'Matched wsUrl must be ticket-only');
        return new RawWsClient(ticketOnlyUrl).connect();
      }),
    );

    const initStates = await Promise.all(
      unitRoomSockets.map((ws) =>
        ws.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', {
          label: `${topoLabel} 4P GAME_UNIT init`,
        }),
      ),
    );
    const onlineBySeat = new Map();
    for (let i = 0; i < unitRoomSockets.length; i++) {
      onlineBySeat.set(initStates[i].msg.mySeat, unitRoomSockets[i]);
    }
    assert.equal(onlineBySeat.size, 4);

    const onlineFinal = await playMatchToCompletion(onlineBySeat, 'classic');
    assert.notEqual(onlineFinal.winnerSeat, null);
    const onlineWinnerId = onlineFinal.seats[onlineFinal.winnerSeat].userId;
    assert.ok(onlineWinnerId);
    for (const ws of unitRoomSockets) ws.close();

    await waitForCondition(
      async () => {
        const checks = await Promise.all(
          mmPlayers.map((p) => httpJson(masterNode.baseUrl, '/api/me', { token: p.token })),
        );
        return checks.every((c) => c.data?.user?.gamesPlayed === 1);
      },
      { timeoutMs: 8000, label: `${topoLabel} 4P /internal/matches/settle callback` },
    );

    for (const p of mmPlayers) {
      const after = (await httpJson(masterNode.baseUrl, '/api/me', { token: p.token })).data.user;
      const isWin = p.user.id === onlineWinnerId;
      assert.equal(after.coins, 300 + (isWin ? 200 : 40));
      assert.equal(after.rankPoints, 1000 + (isWin ? 32 : -20));
      assert.equal(after.wins, isWin ? 1 : 0);
    }

    const lb = await httpJson(masterNode.baseUrl, '/api/leaderboard?scope=global');
    assert.equal(lb.status, 200);
    assert.ok(lb.data.entries.some((e) => e.userId === onlineWinnerId && e.rankPoints === 1032));

    recordPass(
      topoLabel,
      '4P Matchmaking -> GAME_UNIT Ticket-Only Gameplay -> GAME_MASTER Settlement',
      `room=${onlineRoomId}, winner=${onlineWinnerId} (+200 coins/+32 RP on GAME_MASTER)`,
    );
  } finally {
    if (masterNode) await masterNode.stop();
    for (const u of spawnedUnits) await u.stop();
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    }
  }
}

// =============================================================================
// Main Runner
// =============================================================================
async function main() {
  console.log('========================================================================');
  console.log('Overtime Liars — 3-Mode Distributed Cluster & Cross-Language E2E Suite');
  console.log('Topologies: Go ALL_IN_ONE | Go Cluster | Worker Cluster | Hybrid Go<->Worker');
  console.log('========================================================================');

  buildGoServerBinary();

  // Topology 1: Golang ALL_IN_ONE
  await runTopology1GoAllInOne();

  // Topology 2: Golang Distributed Cluster (1 x Go GAME_MASTER + 1 x DEAD + 2 x Go GAME_UNITs)
  await verifyDistributedCluster({
    topoLabel: 'Topo-2 Go Distributed Cluster',
    masterRuntime: 'golang',
    unitRuntimes: ['golang', 'golang'],
    tagPrefix: 't2go',
  });

  // Topology 3: Cloudflare Workers Distributed Cluster (1 x Worker GAME_MASTER + 1 x DEAD + 2 x Worker GAME_UNITs)
  await verifyDistributedCluster({
    topoLabel: 'Topo-3 Worker Distributed Cluster',
    masterRuntime: 'worker',
    unitRuntimes: ['worker', 'worker'],
    tagPrefix: 't3wk',
  });

  // Topology 4A: Hybrid Interop (Cloudflare Worker GAME_MASTER -> Golang GAME_UNIT)
  await verifyDistributedCluster({
    topoLabel: 'Topo-4A Hybrid Worker-Master -> Go-Unit',
    masterRuntime: 'worker',
    unitRuntimes: ['golang'],
    tagPrefix: 't4wg',
  });

  // Topology 4B: Hybrid Interop (Golang GAME_MASTER -> Cloudflare Worker GAME_UNIT)
  await verifyDistributedCluster({
    topoLabel: 'Topo-4B Hybrid Go-Master -> Worker-Unit',
    masterRuntime: 'golang',
    unitRuntimes: ['worker'],
    tagPrefix: 't4gw',
  });

  console.log('\n========================================================================');
  console.log(`ALL ${results.length} DISTRIBUTED CLUSTER & CROSS-LANGUAGE CHECKS PASSED (100%)`);
  console.log('========================================================================');
}

main().catch((err) => {
  console.error('\n[CLUSTER E2E FAILURE]', err);
  process.exit(1);
});
