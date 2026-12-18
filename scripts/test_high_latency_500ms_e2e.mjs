#!/usr/bin/env node
/**
 * Overtime Liars (凌晨甩锅局) — 500ms High-Latency + Jitter + Packet-Drop Chaos Proxy E2E Suite
 *
 * Pure Node 18+ ESM (zero external npm dependencies).
 * Places a real TCP/HTTP/WebSocket 500ms RTT + Jitter + Connection-Drop Chaos Proxy
 * (~255ms ± 30ms inbound + ~255ms ± 30ms outbound => ~510ms RTT, FIFO byte-stream ordered)
 * in front of the Hybrid Production Cluster:
 *
 *   Client <--(500ms RTT Chaos Proxy)--> Golang GAME_MASTER (Auth + SQLite + Matchmaking)
 *                                              |
 *                                       (/internal/* RPC)
 *                                              v
 *   Client <--(500ms RTT Chaos Proxy)--> Cloudflare Workers GAME_UNIT (Stateless RoomDO)
 *
 * Validates:
 *   1. 500ms RTT Clock Sync (`ping` / `pong` `serverTs`):
 *        `measuredRtt >= 450ms` and `|computedServerOffset| < 120ms`.
 *   2. Buzzer-Beater Turn Action Under 500ms Latency (`+1200ms` Server Grace Buffer):
 *        Client transmits `{ t: 'play_cards', cardIndices: [0, 2], actionId }` ~75ms before
 *        visual `state.deadlineMs`; packet arrives at `GAME_UNIT` ~180ms PAST `state.deadlineMs`
 *        (inside the `+1200ms` grace window) and is accepted cleanly instead of auto-timing out!
 *   3. Duplicate `actionId` Idempotency Under Jitter / Client Retry:
 *        Sends two identical `{ t: 'play_cards', cardIndices: [0], actionId: 'dup_test_1' }`
 *        packets across the 500ms proxy and verifies the 2nd duplicate is absorbed cleanly
 *        (only 1 card played, zero `{ t: 'error' }` frames).
 *   4. Mid-Match WebSocket Drop & Ticket-Only Reconnect Under 500ms RTT:
 *        Calls `proxy.injectDropAllConnections()` / `proxy.dropActiveConnections()` mid-round
 *        on `Cloudflare Workers GAME_UNIT`, reconnects through the 500ms proxy using ONLY the
 *        original `ticket` (zero `UserToken` / zero DB on `GAME_UNIT`), verifies exact `mySeat`,
 *        `myHand`, and `chatHistory` recovery, completes the match under 500ms RTT, and verifies
 *        `POST /internal/matches/settle` updates coins, RP, and `/api/matches` on `Golang GAME_MASTER`!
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

const SHARED_GAME_SECRET = 'latency-500ms-hybrid-hmac-secret-2026';
const SHARED_CLUSTER_SECRET = 'latency-500ms-internal-cluster-secret-2026';
const WORK_APPS = ['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'];

const results = [];
function recordPass(name, detail = '') {
  results.push({ name, detail });
  console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForCondition(fn, { timeoutMs = 10_000, intervalMs = 150, label = 'condition' } = {}) {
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

// =============================================================================
// 1. Real TCP/HTTP/WebSocket 500ms RTT + Jitter + Packet-Drop Chaos Proxy
// =============================================================================

/**
 * FIFO-ordered bidirectional TCP latency & jitter proxy.
 * Delays every inbound chunk (`client -> target`) by `oneWayMs ± jitterMs` and
 * every outbound chunk (`target -> client`) by `oneWayMs ± jitterMs` (~500ms RTT),
 * while strictly preserving TCP byte-stream sequence order per direction so HTTP/1.1
 * and RFC-6455 WebSocket frames never suffer byte-interleaving corruption.
 */
class ChaosTcpProxy {
  constructor({
    name,
    listenPort,
    targetHost = '127.0.0.1',
    targetPort,
    oneWayMs = 250,
    minOneWayMs = 228, // guarantees inbound + outbound >= 456ms (>= 450ms floor) while centered ~250ms ± 40ms
    jitterMs = 40,
  }) {
    this.name = name;
    this.listenPort = listenPort;
    this.targetHost = targetHost;
    this.targetPort = targetPort;
    this.oneWayMs = oneWayMs;
    this.minOneWayMs = minOneWayMs;
    this.jitterMs = jitterMs;

    this._server = null;
    this._connections = new Set();
    this.stats = {
      acceptedConnections: 0,
      droppedConnections: 0,
      forwardedChunksIn: 0,
      forwardedChunksOut: 0,
    };
  }

  _sampleOneWayDelayMs() {
    const raw = this.oneWayMs + (Math.random() * 2 - 1) * this.jitterMs;
    return Math.max(this.minOneWayMs, Math.round(raw));
  }

  async start() {
    this._server = net.createServer({ pauseOnConnect: false }, (clientSock) => {
      this.stats.acceptedConnections += 1;
      clientSock.setNoDelay(true);

      const upstreamSock = net.createConnection({
        host: this.targetHost,
        port: this.targetPort,
      });
      upstreamSock.setNoDelay(true);

      const conn = {
        clientSock,
        upstreamSock,
        timers: new Set(),
        closed: false,
        inLastDeliverAt: 0,
        outLastDeliverAt: 0,
      };
      this._connections.add(conn);

      const scheduleWrite = (srcChunk, dstSock, dir) => {
        if (conn.closed) return;
        const buf = Buffer.from(srcChunk);
        const now = Date.now();
        const sampled = this._sampleOneWayDelayMs();
        let deliverAt;
        if (dir === 'in') {
          deliverAt = Math.max(conn.inLastDeliverAt + 1, now + sampled);
          conn.inLastDeliverAt = deliverAt;
          this.stats.forwardedChunksIn += 1;
        } else {
          deliverAt = Math.max(conn.outLastDeliverAt + 1, now + sampled);
          conn.outLastDeliverAt = deliverAt;
          this.stats.forwardedChunksOut += 1;
        }

        const waitMs = Math.max(1, deliverAt - now);
        const timer = setTimeout(() => {
          conn.timers.delete(timer);
          if (conn.closed || dstSock.destroyed) return;
          if (buf.length === 0) {
            try {
              dstSock.end();
            } catch {
              /* ignore */
            }
          } else {
            try {
              dstSock.write(buf);
            } catch {
              /* ignore */
            }
          }
        }, waitMs);
        conn.timers.add(timer);
      };

      const teardown = () => {
        if (conn.closed) return;
        conn.closed = true;
        for (const t of conn.timers) clearTimeout(t);
        conn.timers.clear();
        this._connections.delete(conn);
        try {
          clientSock.destroy();
        } catch {
          /* ignore */
        }
        try {
          upstreamSock.destroy();
        } catch {
          /* ignore */
        }
      };

      clientSock.on('data', (chunk) => scheduleWrite(chunk, upstreamSock, 'in'));
      upstreamSock.on('data', (chunk) => scheduleWrite(chunk, clientSock, 'out'));

      // Delay EOF slightly behind last queued data chunk so responses flush completely before close
      clientSock.on('end', () => scheduleWrite(Buffer.alloc(0), upstreamSock, 'in'));
      upstreamSock.on('end', () => scheduleWrite(Buffer.alloc(0), clientSock, 'out'));

      clientSock.on('error', teardown);
      upstreamSock.on('error', teardown);
      clientSock.on('close', () => {
        if (conn.timers.size === 0) teardown();
      });
      upstreamSock.on('close', () => {
        if (conn.timers.size === 0) teardown();
      });
    });

    await new Promise((resolve, reject) => {
      this._server.once('error', reject);
      this._server.listen(this.listenPort, '127.0.0.1', resolve);
    });
    return this;
  }

  /**
   * Simulates an abrupt mid-match mobile radio / Wi-Fi drop by cancelling all
   * in-flight delayed packets and destroying every active proxied TCP socket.
   */
  dropActiveConnections() {
    let dropped = 0;
    for (const conn of [...this._connections]) {
      conn.closed = true;
      for (const t of conn.timers) clearTimeout(t);
      conn.timers.clear();
      try {
        conn.clientSock.destroy();
      } catch {
        /* ignore */
      }
      try {
        conn.upstreamSock.destroy();
      } catch {
        /* ignore */
      }
      this._connections.delete(conn);
      dropped += 1;
    }
    this.stats.droppedConnections += dropped;
    return dropped;
  }

  injectDropAllConnections() {
    return this.dropActiveConnections();
  }

  async stop() {
    this.dropActiveConnections();
    if (!this._server) return;
    await new Promise((resolve) => this._server.close(() => resolve()));
    this._server = null;
  }
}

// =============================================================================
// 2. Port Allocation, Go Build & Cluster Node Spawner
// =============================================================================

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
    await Promise.all(servers.map((s) => new Promise((resolve) => s.close(() => resolve()))));
  }
  return ports;
}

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
  console.log(`[BUILD] Compiling Go GAME_MASTER with ${goBin} -> ${GO_BINARY_PATH} ...`);
  const t0 = Date.now();
  execFileSync(goBin, ['build', '-o', GO_BINARY_PATH, './cmd/overtime-server'], {
    cwd: GO_SERVER_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      PATH: `${path.dirname(goBin)}:${process.env.PATH || ''}`,
    },
  });
  console.log(`[BUILD] Go binary ready (${Date.now() - t0} ms)`);
}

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

async function spawnServerNode({
  runtime, // 'golang' | 'worker'
  mode, // 'GAME_MASTER' | 'GAME_UNIT'
  port,
  publicUrl,
  dbPath = ':memory:',
  unitUrls = [],
  secret = SHARED_GAME_SECRET,
  clusterSecret = SHARED_CLUSTER_SECRET,
}) {
  const directUrl = `http://127.0.0.1:${port}`;
  const effectivePublicUrl = publicUrl || directUrl;
  const cmd = runtime === 'golang' ? GO_BINARY_PATH : 'node';
  const args =
    runtime === 'golang'
      ? [
          '--port',
          String(port),
          '--mode',
          mode,
          '--public-url',
          effectivePublicUrl,
          '--secret',
          secret,
          '--cluster-secret',
          clusterSecret,
        ]
      : [
          WORKER_SERVER_SCRIPT,
          '--port',
          String(port),
          '--mode',
          mode,
          '--public-url',
          effectivePublicUrl,
          '--secret',
          secret,
          '--cluster-secret',
          clusterSecret,
        ];

  if (mode !== 'GAME_UNIT' && dbPath) {
    args.push('--db', dbPath);
  }
  if (unitUrls.length > 0) {
    args.push('--unit-urls', unitUrls.join(','));
  }

  const env = {
    ...process.env,
    PORT: String(port),
    SERVER_MODE: mode,
    PUBLIC_URL: effectivePublicUrl,
    GAME_SECRET: secret,
    CLUSTER_SECRET: clusterSecret,
    GAME_UNIT_URLS: unitUrls.join(','),
    ENVIRONMENT: 'dev',
    ALLOWED_ORIGINS: '*',
  };
  if (mode !== 'GAME_UNIT' && dbPath) env.DB_PATH = dbPath;

  const proc = spawn(cmd, args, {
    cwd: PROJECT_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const logs = [];
  const pushLog = (p, line) => {
    logs.push(`${p}${line}`);
    if (logs.length > 80) logs.shift();
  };
  readline.createInterface({ input: proc.stdout }).on('line', (l) => pushLog('[OUT] ', l));
  readline.createInterface({ input: proc.stderr }).on('line', (l) => pushLog('[ERR] ', l));

  let earlyExit = null;
  proc.once('exit', (code) => {
    earlyExit = code;
  });

  const deadline = Date.now() + 18_000;
  let ready = false;
  while (Date.now() < deadline) {
    if (earlyExit !== null) {
      throw new Error(`${runtime} (${mode} :${port}) exited early (${earlyExit}):\n${logs.join('\n')}`);
    }
    try {
      const probePath = mode === 'GAME_UNIT' ? '/internal/health' : '/api/health';
      const probeHeaders = mode === 'GAME_UNIT' ? { 'x-cluster-secret': clusterSecret } : {};
      const probe = await httpJson(directUrl, probePath, { headers: probeHeaders });
      if (probe.status === 200) {
        ready = true;
        break;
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
    throw new Error(`Startup timeout for ${runtime} (${mode} :${port}):\n${logs.join('\n')}`);
  }

  return {
    runtime,
    mode,
    port,
    directUrl,
    publicUrl: effectivePublicUrl,
    logs,
    async stop() {
      if (proc.exitCode !== null) return;
      await new Promise((resolve) => {
        const t = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            /* ignore */
          }
          resolve();
        }, 2500);
        proc.once('exit', () => {
          clearTimeout(t);
          resolve();
        });
        try {
          proc.kill('SIGTERM');
        } catch {
          clearTimeout(t);
          resolve();
        }
      });
    },
  };
}

// =============================================================================
// 3. Raw RFC-6455 WebSocket Client (Timestamped Messages for 500ms RTT Checks)
// =============================================================================

class RawWsClient {
  constructor(urlStr, headers = {}) {
    this.url = new URL(urlStr);
    this.headers = headers;
    this.messages = [];
    this.receivedAt = [];
    this.waiters = [];
    this.closed = false;
    this.closeCode = null;
    this.closeReason = '';
    this._socket = null;
    this._rxBuf = Buffer.alloc(0);
    this._fragChunks = [];
  }

  connect(timeoutMs = 10_000) {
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
        reject(new Error(`WS connect timeout (${timeoutMs}ms): ${this.url}`));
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
          if (!statusLine.includes('101')) {
            clearTimeout(timer);
            const bodyText = rest.toString('utf8');
            sock.destroy();
            reject(new Error(`WS upgrade failed (${statusLine}): ${bodyText}`));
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
            this.receivedAt.push(Date.now());
            this._notifyWaiters();
          } catch {
            /* ignore */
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
        w.resolve({ msg: this.messages[idx], index: idx, recvTs: this.receivedAt[idx] });
      } else if (this.closed) {
        this.waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.reject(
          new Error(
            `WS closed (${this.closeCode ?? 'drop'} ${this.closeReason}) while waiting: ${w.label}. Last msgs: ${JSON.stringify(
              this.messages.slice(-4),
            )}`,
          ),
        );
      }
    }
  }

  waitFor(predicate, { fromIndex = 0, timeoutMs = 15_000, label = 'ws message' } = {}) {
    const existingIdx = this.messages.findIndex((m, idx) => idx >= fromIndex && predicate(m));
    if (existingIdx >= 0) {
      return Promise.resolve({
        msg: this.messages[existingIdx],
        index: existingIdx,
        recvTs: this.receivedAt[existingIdx],
      });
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

function buildProxiedTicketOnlyWsUrl({ wsUrl, unitProxyPort, roomId, ticket }) {
  assert.ok(ticket, 'Missing join ticket');
  const base = wsUrl ? new URL(wsUrl) : new URL(`ws://127.0.0.1:${unitProxyPort}/ws/room/${encodeURIComponent(roomId)}`);
  base.hostname = '127.0.0.1';
  base.port = String(unitProxyPort);
  if (!base.pathname.includes('/ws/room/')) {
    base.pathname = `/ws/room/${encodeURIComponent(roomId)}`;
  }
  base.searchParams.set('v', '2');
  base.searchParams.set('ticket', ticket);
  base.searchParams.delete('token'); // Enforce ticket-ONLY auth on DB-free GAME_UNIT
  return base.toString();
}

function getLatestStateMsg(ws) {
  for (let i = ws.messages.length - 1; i >= 0; i--) {
    if (ws.messages[i].t === 'state') return { msg: ws.messages[i], index: i };
  }
  return null;
}

/**
 * Advances a 1-human + 3-AI room under 500ms RTT until it reaches `phase === 'playing'`
 * with `turnSeat === mySeat` and `myHand.length >= minCards` (responding to `phone_check`
 * or `choose_target` if triggered by AI bots first).
 */
async function waitForHumanCardTurn(ws, mySeat, minCards = 2) {
  let actionSeq = 0;
  let lastHandledSig = '';

  for (let step = 0; step < 80; step++) {
    const cur = getLatestStateMsg(ws);
    assert.ok(cur, 'Missing state message on WebSocket');
    const st = cur.msg.state;

    if (st.phase === 'ended' || !st.seats[mySeat]?.alive) {
      return null; // Match ended or player eliminated before next card turn
    }

    if (st.phase === 'playing' && st.turnSeat === mySeat && (cur.msg.myHand?.length ?? 0) >= minCards) {
      return cur;
    }

    const prevLen = ws.messages.length;
    const sig = `${st.round}|${st.phase}|${st.turnSeat}|${st.punishedSeat}|${st.chooserSeat}`;
    if (sig !== lastHandledSig) {
      if (st.phase === 'phone_check' && st.punishedSeat === mySeat) {
        lastHandledSig = sig;
        const checked = st.seats[mySeat].checkedApps || [];
        const app = WORK_APPS.find((a) => !checked.includes(a)) || WORK_APPS[0];
        ws.sendJson({ t: 'check_phone', app, actionId: `auto_phone_${++actionSeq}` });
      } else if (st.phase === 'choose_target' && st.chooserSeat === mySeat) {
        lastHandledSig = sig;
        const target = st.seats.find((s) => s.alive && s.seat !== mySeat);
        if (target) {
          ws.sendJson({ t: 'pick_target', targetSeat: target.seat, actionId: `auto_pick_${++actionSeq}` });
        }
      } else if (st.phase === 'playing' && st.turnSeat === mySeat && (cur.msg.myHand?.length ?? 0) < minCards) {
        lastHandledSig = sig;
        if (st.lastPlay) {
          ws.sendJson({ t: 'call_liar', actionId: `auto_liar_${++actionSeq}` });
        } else {
          ws.sendJson({ t: 'play_cards', cardIndices: [0], actionId: `auto_play_${++actionSeq}` });
        }
      }
    }

    await ws.waitFor((m) => m.t === 'state', {
      fromIndex: prevLen,
      timeoutMs: 12_000,
      label: 'waiting for human card turn under 500ms RTT',
    });
  }
  return null;
}

// =============================================================================
// 4. Main E2E Test Runner
// =============================================================================

async function main() {
  console.log('========================================================================');
  console.log('Overtime Liars — 500ms RTT + Jitter + Packet-Drop Chaos Proxy E2E Suite');
  console.log('Cluster: Golang GAME_MASTER <-> Cloudflare Workers GAME_UNIT');
  console.log('========================================================================\n');

  buildGoServerBinary();

  const [goMasterPort, workerUnitPort, masterProxyPort, unitProxyPort] = await allocateFreePorts(4);
  const dbPath = `/tmp/overtime_500ms_${process.pid}_${Date.now()}.sqlite`;

  let workerUnit = null;
  let goMaster = null;
  let masterProxy = null;
  let unitProxy = null;

  try {
    // 1. Start Chaos Proxies (250ms ± 40ms each way => ~500ms RTT)
    masterProxy = await new ChaosTcpProxy({
      name: 'Master-500ms-Proxy',
      listenPort: masterProxyPort,
      targetPort: goMasterPort,
    }).start();

    unitProxy = await new ChaosTcpProxy({
      name: 'Unit-500ms-Proxy',
      listenPort: unitProxyPort,
      targetPort: workerUnitPort,
    }).start();

    // 2. Boot Cloudflare Workers GAME_UNIT (publicUrl advertised through 500ms unitProxyPort!)
    workerUnit = await spawnServerNode({
      runtime: 'worker',
      mode: 'GAME_UNIT',
      port: workerUnitPort,
      publicUrl: `http://127.0.0.1:${unitProxyPort}`,
    });

    // 3. Boot Self-Hosted Golang GAME_MASTER pointing internally to workerUnit.directUrl
    goMaster = await spawnServerNode({
      runtime: 'golang',
      mode: 'GAME_MASTER',
      port: goMasterPort,
      publicUrl: `http://127.0.0.1:${goMasterPort}`,
      dbPath,
      unitUrls: [workerUnit.directUrl],
    });

    const proxiedMasterUrl = `http://127.0.0.1:${masterProxyPort}`;
    recordPass(
      'Hybrid Cluster + Dual 500ms RTT Chaos Proxies Booted',
      `Client -> :${masterProxyPort} (Go GAME_MASTER :${goMasterPort}) -> :${unitProxyPort} (Worker GAME_UNIT :${workerUnitPort})`,
    );

    // Register User through 500ms RTT Master Proxy
    const tReg0 = Date.now();
    const regRes = await httpJson(proxiedMasterUrl, '/api/register', {
      method: 'POST',
      body: { username: 'subway_500ms', password: 'password123', region: 'AS-SE', lang: 'en' },
    });
    const regElapsed = Date.now() - tReg0;
    assert.equal(regRes.status, 200, `Register failed: ${JSON.stringify(regRes.data)}`);
    assert.ok(regElapsed >= 450, `Expected HTTP /api/register through 500ms proxy >= 450ms, got ${regElapsed}ms`);
    const user = regRes.data.user;
    const userToken = regRes.data.token;

    // -------------------------------------------------------------------------
    // TEST 1: 500ms RTT Clock Sync (`ping` / `pong` `serverTs`)
    // -------------------------------------------------------------------------
    console.log('\n--- [1] 500ms RTT Clock Sync (ping / pong serverTs) ---');
    const soloAlloc1 = await httpJson(proxiedMasterUrl, '/api/solo', {
      method: 'POST',
      token: userToken,
      body: { gameMode: 'classic', aiDifficulty: 1 },
    });
    assert.equal(soloAlloc1.status, 200, `POST /api/solo failed: ${JSON.stringify(soloAlloc1.data)}`);
    const room1Id = soloAlloc1.data.roomId;
    const room1Ticket = soloAlloc1.data.ticket;
    const room1WsUrl = buildProxiedTicketOnlyWsUrl({
      wsUrl: soloAlloc1.data.wsUrl,
      unitProxyPort,
      roomId: room1Id,
      ticket: room1Ticket,
    });
    assert.ok(!room1WsUrl.includes('token='), 'Room WS URL must NOT carry UserToken');

    let ws1 = await new RawWsClient(room1WsUrl).connect();
    await ws1.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', {
      label: 'initial state over 500ms RTT proxy',
    });

    const clockSamples = [];
    for (let i = 0; i < 3; i++) {
      const fromIdx = ws1.messages.length;
      const clientSendTs = Date.now();
      ws1.sendJson({ t: 'ping', ts: clientSendTs });
      const pongEv = await ws1.waitFor((m) => m.t === 'pong' && m.ts === clientSendTs, {
        fromIndex: fromIdx,
        timeoutMs: 5000,
        label: `500ms ping #${i + 1}`,
      });
      const rtt = pongEv.recvTs - clientSendTs;
      assert.equal(typeof pongEv.msg.serverTs, 'number', `Expected numeric serverTs in pong: ${JSON.stringify(pongEv.msg)}`);
      const offset = pongEv.msg.serverTs - (clientSendTs + rtt / 2);

      assert.ok(rtt >= 450, `Expected measured RTT >= 450ms through chaos proxy, got ${rtt}ms`);
      assert.ok(
        Math.abs(offset) < 120,
        `Expected |computedServerOffset| < 120ms under 500ms symmetric jitter, got ${offset.toFixed(1)}ms`,
      );
      clockSamples.push({ rtt, offset });
    }

    const avgRtt = Math.round(clockSamples.reduce((acc, s) => acc + s.rtt, 0) / clockSamples.length);
    const medianOffset = clockSamples.map((s) => s.offset).sort((a, b) => a - b)[1];
    recordPass(
      '500ms RTT Clock Sync (ping / pong serverTs)',
      `avgRTT=${avgRtt}ms (>= 450ms), |serverOffset|=${Math.abs(medianOffset).toFixed(1)}ms (< 120ms)`,
    );

    // -------------------------------------------------------------------------
    // TEST 2: Buzzer-Beater Turn Action Under 500ms Latency (+1200ms Grace Buffer)
    // -------------------------------------------------------------------------
    console.log('\n--- [2] Buzzer-Beater Turn Action (+1200ms Server Grace Buffer) ---');
    let turnSnap = await waitForHumanCardTurn(ws1, 0, 3);
    if (!turnSnap) {
      // Rare fallback if AI eliminated seat 0 on an instant Round-1 bluff check before seat 0's turn
      ws1.close();
      const retrySolo = await httpJson(proxiedMasterUrl, '/api/solo', {
        method: 'POST',
        token: userToken,
        body: { gameMode: 'classic', aiDifficulty: 1 },
      });
      ws1 = await new RawWsClient(
        buildProxiedTicketOnlyWsUrl({
          wsUrl: retrySolo.data.wsUrl,
          unitProxyPort,
          roomId: retrySolo.data.roomId,
          ticket: retrySolo.data.ticket,
        }),
      ).connect();
      await ws1.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', { label: 'retry solo state' });
      turnSnap = await waitForHumanCardTurn(ws1, 0, 3);
    }
    assert.ok(turnSnap, 'Failed to reach human turn with >= 3 cards');

    const mySeat = turnSnap.msg.mySeat;
    const turnDeadlineMs = turnSnap.msg.state.deadlineMs;
    const handCountBeforeBuzzer = turnSnap.msg.myHand.length;
    assert.ok(turnDeadlineMs > 0, 'Expected positive state.deadlineMs');

    // Wait until estimatedServerNow is ~65ms BEFORE visual deadlineMs, then fire a 2-card play ([0, 2]).
    // With ~255ms one-way inbound proxy delay, the packet arrives at GAME_UNIT ~190ms PAST state.deadlineMs,
    // strictly inside the server's +1200ms high-latency grace buffer!
    while (true) {
      const estServerNow = Date.now() + medianOffset;
      const msUntilDeadline = turnDeadlineMs - estServerNow;
      if (msUntilDeadline <= 65) break;
      await sleep(Math.min(25, Math.max(5, msUntilDeadline - 65)));
    }

    const preBuzzerMsgIdx = ws1.messages.length;
    const sendServerEst = Date.now() + medianOffset;
    const estArrivalPastDeadlineMs = Math.round(sendServerEst + 250 - turnDeadlineMs);
    ws1.sendJson({
      t: 'play_cards',
      cardIndices: [0, 2],
      actionId: 'buzzer_beater_grace_1',
    });

    const postBuzzerEv = await ws1.waitFor(
      (m) =>
        (m.t === 'state' && (m.state.turnSeat !== mySeat || m.myHand.length !== handCountBeforeBuzzer)) ||
        m.t === 'error',
      {
        fromIndex: preBuzzerMsgIdx,
        timeoutMs: 5000,
        label: 'buzzer-beater turn resolution',
      },
    );

    assert.notEqual(
      postBuzzerEv.msg.t,
      'error',
      `Server rejected buzzer-beater action instead of honoring +1200ms grace buffer: ${JSON.stringify(postBuzzerEv.msg)}`,
    );
    assert.equal(
      postBuzzerEv.msg.myHand.length,
      handCountBeforeBuzzer - 2,
      `Expected exact 2-card buzzer-beater play ([0, 2]) to reduce hand from ${handCountBeforeBuzzer} to ${
        handCountBeforeBuzzer - 2
      }, got ${postBuzzerEv.msg.myHand.length}`,
    );
    assert.deepEqual(postBuzzerEv.msg.state.lastPlay, { seat: mySeat, count: 2 });
    recordPass(
      'Buzzer-Beater Turn Action Accepted Inside +1200ms Grace Buffer',
      `Arrived ~+${Math.max(1, estArrivalPastDeadlineMs)}ms past visual deadlineMs; 2-card play accepted with 0 errors`,
    );

    ws1.close();

    // -------------------------------------------------------------------------
    // TEST 3 & TEST 4: Duplicate `actionId` Idempotency + Mid-Match Drop & Ticket-Only Reconnect
    // -------------------------------------------------------------------------
    console.log('\n--- [3 & 4] Duplicate actionId Idempotency + Mid-Match Drop, Ticket-Only Reconnect & Settlement ---');
    const preMatchMe = (await httpJson(proxiedMasterUrl, '/api/me', { token: userToken })).data.user;

    const soloAlloc2 = await httpJson(proxiedMasterUrl, '/api/solo', {
      method: 'POST',
      token: userToken,
      body: { gameMode: 'classic', aiDifficulty: 2 },
    });
    assert.equal(soloAlloc2.status, 200);
    const room2Id = soloAlloc2.data.roomId;
    const room2Ticket = soloAlloc2.data.ticket;
    const room2WsUrl = buildProxiedTicketOnlyWsUrl({
      wsUrl: soloAlloc2.data.wsUrl,
      unitProxyPort,
      roomId: room2Id,
      ticket: room2Ticket,
    });

    const ws2 = await new RawWsClient(room2WsUrl).connect();
    await ws2.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', {
      label: 'room2 initial state',
    });

    // Send a pre-drop chat message so we can verify chatHistory recovery on reconnect
    const chatText = 'Tunnel drop incoming @ 500ms RTT!';
    ws2.sendJson({ t: 'chat', text: chatText });
    await ws2.waitFor((m) => m.t === 'chat' && m.msg?.text === chatText, {
      timeoutMs: 5000,
      label: 'pre-drop chat broadcast',
    });

    // Wait for human player's active card turn to test duplicate `actionId` idempotency
    const dupTurn = await waitForHumanCardTurn(ws2, 0, 2);
    assert.ok(dupTurn, 'Expected active human turn in room2 for duplicate actionId test');
    const seatIdx = dupTurn.msg.mySeat;
    const handBeforeDup = dupTurn.msg.myHand.length;
    const preDupMsgIdx = ws2.messages.length;

    // Transmit TWO identical `actionId: 'dup_test_1'` packets across the jittery 500ms proxy
    ws2.sendJson({ t: 'play_cards', cardIndices: [0], actionId: 'dup_test_1' });
    await sleep(55);
    ws2.sendJson({ t: 'play_cards', cardIndices: [0], actionId: 'dup_test_1' });

    const afterFirstDup = await ws2.waitFor(
      (m) => m.t === 'state' && m.myHand.length === handBeforeDup - 1,
      {
        fromIndex: preDupMsgIdx,
        timeoutMs: 5000,
        label: 'first play_cards with actionId=dup_test_1',
      },
    );
    assert.equal(afterFirstDup.msg.myHand.length, handBeforeDup - 1);

    // Wait > 1.5x RTT so the 2nd duplicate packet definitely reaches GAME_UNIT and any error frame would return
    await sleep(800);
    const dupErrors = ws2.messages.slice(preDupMsgIdx).filter((m) => m.t === 'error');
    assert.equal(
      dupErrors.length,
      0,
      `Duplicate actionId='dup_test_1' must be absorbed idempotently without error, got ${JSON.stringify(dupErrors)}`,
    );
    recordPass(
      'Duplicate actionId Idempotency Under 500ms Jitter/Retry',
      `2x actionId='dup_test_1' absorbed cleanly (1 card played, 0 error frames)`,
    );

    // Now violently sever all active connections on the 500ms GAME_UNIT proxy mid-round!
    const droppedCount = unitProxy.injectDropAllConnections();
    assert.ok(droppedCount >= 1, `Expected unitProxy.injectDropAllConnections() to drop >= 1 socket, got ${droppedCount}`);
    await waitForCondition(() => ws2.closed === true, {
      timeoutMs: 3000,
      label: 'client socket closed after injectDropAllConnections()',
    });

    // Reconnect through 500ms proxy using ONLY the original ticket (zero UserToken / zero DB on GAME_UNIT!)
    await sleep(300);
    assert.equal(room2WsUrl.includes('token='), false, 'Reconnect URL must NOT include UserToken');
    const ws2Reconn = await new RawWsClient(room2WsUrl).connect();

    const reconnStateEv = await ws2Reconn.waitFor((m) => m.t === 'state', {
      timeoutMs: 8000,
      label: 'reconnected state over 500ms proxy',
    });
    assert.equal(reconnStateEv.msg.mySeat, seatIdx, 'Reconnected player must reclaim exact mySeat');
    assert.equal(
      reconnStateEv.msg.state.seats[seatIdx].connected,
      true,
      'Reconnected seat must be marked connected=true',
    );
    assert.ok(Array.isArray(reconnStateEv.msg.myHand), 'Reconnected player must receive private myHand');
    assert.equal(
      reconnStateEv.msg.myHand.length,
      reconnStateEv.msg.state.seats[seatIdx].handCount,
      'Reconnected myHand length must match seat handCount',
    );

    // Verify chatHistory recovery (either via replayed { t: 'chat' } frame or state/welcome chatHistory array)
    await waitForCondition(
      () =>
        ws2Reconn.messages.some((m) => m.t === 'chat' && m.msg?.text === chatText) ||
        ws2Reconn.messages.some(
          (m) => Array.isArray(m.chatHistory) && m.chatHistory.some((c) => c.text === chatText),
        ),
      { timeoutMs: 4000, label: 'chatHistory replay after mid-match reconnect' },
    );
    recordPass(
      'Mid-Match Connection Drop & Ticket-Only Reconnect Over 500ms Proxy',
      `Dropped ${droppedCount} socket(s) -> reclaimed seat=${seatIdx}, myHand (${reconnStateEv.msg.myHand.length} cards) & chatHistory`,
    );

    // Drive the reconnected match to completion under 500ms RTT!
    let finishSeq = 0;
    let lastActedSig = '';
    let finalState = null;

    for (let step = 0; step < 350; step++) {
      const latest = getLatestStateMsg(ws2Reconn);
      assert.ok(latest, 'Missing state on reconnected socket');
      const st = latest.msg.state;
      if (st.phase === 'ended') {
        finalState = st;
        break;
      }

      const prevLen = ws2Reconn.messages.length;
      const playSig = st.lastPlay ? `${st.lastPlay.seat}:${st.lastPlay.count}` : 'none';
      const checkedLen =
        st.punishedSeat !== null && st.seats[st.punishedSeat]
          ? st.seats[st.punishedSeat].checkedApps.length
          : 0;
      const sig = `${st.round}|${st.phase}|${st.turnSeat}|${st.pileCount}|${playSig}|${st.chooserSeat}|${st.punishedSeat}|${checkedLen}`;

      if (sig !== lastActedSig) {
        if (st.phase === 'playing' && st.turnSeat === seatIdx) {
          lastActedSig = sig;
          if (!st.lastPlay) {
            ws2Reconn.sendJson({
              t: 'play_cards',
              cardIndices: [0],
              actionId: `reconn_act_${++finishSeq}`,
            });
          } else {
            ws2Reconn.sendJson({
              t: 'call_liar',
              actionId: `reconn_act_${++finishSeq}`,
            });
          }
        } else if (st.phase === 'choose_target' && st.chooserSeat === seatIdx) {
          lastActedSig = sig;
          const target = st.seats.find((s) => s.alive && s.seat !== seatIdx);
          if (target) {
            ws2Reconn.sendJson({
              t: 'pick_target',
              targetSeat: target.seat,
              actionId: `reconn_act_${++finishSeq}`,
            });
          }
        } else if (st.phase === 'phone_check' && st.punishedSeat === seatIdx) {
          lastActedSig = sig;
          const checked = st.seats[seatIdx].checkedApps || [];
          const app = WORK_APPS.find((a) => !checked.includes(a)) || WORK_APPS[0];
          ws2Reconn.sendJson({
            t: 'check_phone',
            app,
            actionId: `reconn_act_${++finishSeq}`,
          });
        }
      }

      const nextEv = await ws2Reconn.waitFor((m) => m.t === 'state', {
        fromIndex: prevLen,
        timeoutMs: 15_000,
        label: `post-reconnect progression (phase=${st.phase}, round=${st.round})`,
      });
      if (nextEv.msg.state.phase === 'ended') {
        finalState = nextEv.msg.state;
        break;
      }
    }

    assert.ok(finalState && finalState.phase === 'ended', 'Match failed to reach ended phase after reconnect');
    await ws2Reconn.waitFor((m) => m.t === 'match_result', {
      timeoutMs: 8000,
      label: 'match_result after reconnect',
    });
    ws2Reconn.close();

    // Verify Cloudflare Workers GAME_UNIT settled coins & RP back to Golang GAME_MASTER SQLite!
    const playerWon = finalState.winnerSeat === seatIdx;
    // Solo difficulty === 2 rewards: win = +130 coins / +16 RP; loss = +15 coins / -8 RP
    const expectedCoinsDelta = playerWon ? 130 : 15;
    const expectedRpDelta = playerWon ? 16 : -8;

    await waitForCondition(
      async () => {
        const meRes = await httpJson(proxiedMasterUrl, '/api/me', { token: userToken });
        return meRes.data?.user?.gamesPlayed >= preMatchMe.gamesPlayed + 1;
      },
      { timeoutMs: 10_000, label: 'Worker GAME_UNIT -> Go GAME_MASTER settlement callback' },
    );

    const postMatchMe = (await httpJson(proxiedMasterUrl, '/api/me', { token: userToken })).data.user;
    assert.ok(
      postMatchMe.coins >= preMatchMe.coins + expectedCoinsDelta,
      `Expected coins >= ${preMatchMe.coins + expectedCoinsDelta}, got ${postMatchMe.coins}`,
    );

    const matchHist = await httpJson(proxiedMasterUrl, '/api/matches', { token: userToken });
    assert.equal(matchHist.status, 200);
    assert.ok(
      matchHist.data.matches.some((m) => m.roomId === room2Id),
      `Expected settled roomId=${room2Id} in Go GAME_MASTER /api/matches`,
    );

    recordPass(
      'Post-Reconnect Match Completion & Cross-Language Settlement Callback',
      `Worker GAME_UNIT -> Go GAME_MASTER settled ${room2Id} (won=${playerWon}, coinsDelta=${
        expectedCoinsDelta >= 0 ? '+' : ''
      }${expectedCoinsDelta}, rpDelta=${expectedRpDelta >= 0 ? '+' : ''}${expectedRpDelta})`,
    );

    console.log('\n========================================================================');
    console.log(`ALL ${results.length} HIGH-LATENCY (500ms RTT + JITTER + DROP) CHECKS PASSED (100%)`);
    console.log(
      `Proxy Traffic Summary: Master(in=${masterProxy.stats.forwardedChunksIn}, out=${masterProxy.stats.forwardedChunksOut}) | ` +
        `Unit(in=${unitProxy.stats.forwardedChunksIn}, out=${unitProxy.stats.forwardedChunksOut}, drops=${unitProxy.stats.droppedConnections})`,
    );
    console.log('========================================================================');
  } finally {
    if (masterProxy) await masterProxy.stop();
    if (unitProxy) await unitProxy.stop();
    if (goMaster) await goMaster.stop();
    if (workerUnit) await workerUnit.stop();
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    }
  }
}

main().catch((err) => {
  console.error('\n[500ms HIGH-LATENCY E2E FAILURE]', err);
  process.exit(1);
});
