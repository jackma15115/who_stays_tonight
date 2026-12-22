#!/usr/bin/env node
/**
 * Overtime Liars (凌晨甩锅局) — Full Backend, D1, Durable Objects & WebSocket E2E Test Suite
 *
 * Spawns `node scripts/e2e_local_server.mjs --port 8799` and executes end-to-end assertions:
 *   1. Auth & Profile: Register A & B, duplicate check, Login, bad password guard, /api/me, /api/lang
 *   2. Catalog & Shop Guards: /api/catalog (8 chars, 40 outfits), unowned char guard, insufficient coins guard, equip
 *   3. Friends & Room Invites: request A->B, /api/friends lists, non-friend invite guard, accept B->A,
 *      private room creation, /api/friends/invite, /api/room/join (6-char code), /api/friends/invite/dismiss
 *   4. AI Difficulty (0, 1, 2, 3) End-to-End Audit:
 *      - Solo rooms across all 4 modes (classic, devil, chaos, dice) x all 4 difficulties (0, 1, 2, 3) = 16 rooms
 *        verifying `seats.filter(s => s.bot).every(s => s.difficulty === d)` + live DO alarm() bot turn execution
 *      - Private room `start_now` & `start_private` difficulty propagation + `rematch` bot difficulty preservation
 *      - Matchmaker WS `{ t: 'pick_ai', difficulty }` propagation for difficulties 0, 2, and 3
 *   5. 4-Player Online Matchmaking WS (`/ws/match?gameMode=devil`) -> proposal `found` -> 4x `accept` -> `matched`
 *      -> `/ws/room/:roomId` -> `chat` sanitization & 1.2s rate-limit -> `emoji` validation & broadcast
 *      -> full gameplay to `ended` & `match_result` -> D1 coins & RP settlement -> post-match shop buy & equip
 *      -> `/api/leaderboard` (global & region) -> `/api/matches`
 *   6. Static Asset & MIME Serving (`model/gltf-binary` for `.glb`)
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { findGo, tmpPath } from './platform_support.mjs';

// The AI seats think like people (ten seconds and more before they lay cards). Tests do not wait
// for that: the servers started here run the bots five times faster, unless AI_PACE says otherwise.
process.env.AI_PACE ??= '0.2';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const PORT = 8799;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const WORK_APPS = ['slack', 'teams', 'gchat', 'lark', 'gmail', 'whatsapp', 'wechat'];

const results = [];
function recordPass(name, detail = '') {
  results.push({ name, ok: true, detail });
  console.log(`  [PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

  connect(timeoutMs = 5000) {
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
            `WS closed (${this.closeCode} ${this.closeReason}) while waiting: ${w.label}. Received: ${JSON.stringify(
              this.messages.slice(-5),
            )}`,
          ),
        );
      }
    }
  }

  waitFor(predicate, { fromIndex = 0, timeoutMs = 8000, label = 'ws message' } = {}) {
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

// ---------------- HTTP Helper ----------------
async function apiCall(pathname, { method = 'GET', token = null, body = undefined, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h['authorization'] = `Bearer ${token}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers: h,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data, headers: res.headers };
}

// ---------------- Spawn Local Server ----------------
function startServer() {
  const proc = spawn(process.execPath, [path.join(PROJECT_ROOT, 'scripts', 'e2e_local_server.mjs'), '--port', String(PORT)], {
    cwd: PROJECT_ROOT,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const rl = readline.createInterface({ input: proc.stdout });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timeout (10s)')), 10_000);
    rl.on('line', (line) => {
      if (line.includes(`READY http://127.0.0.1:${PORT}`)) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}`));
    });
  });
  return { proc, ready };
}

// ---------------- A lone person who leaves (both backends) ----------------
const GO_PORT = 8798;

/** The Go twin on its own port and an in-memory database, for the suites that both backends must pass. */
function startGoServer() {
  const bin = tmpPath(process.platform === 'win32' ? 'overtime-backend-e2e.exe' : 'overtime-backend-e2e');
  execFileSync(findGo(), ['build', '-o', bin, './cmd/overtime-server'], { cwd: path.join(PROJECT_ROOT, 'go-server'), stdio: 'inherit' });
  const proc = spawn(bin, ['-port', String(GO_PORT), '-db', ':memory:', '-mode', 'ALL_IN_ONE', '-secret', 'backend-e2e'], { cwd: PROJECT_ROOT, env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Go server startup timeout')), 60_000);
    readline.createInterface({ input: proc.stdout }).on('line', (line) => {
      if (line.includes('READY')) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${GO_PORT}`);
      }
    });
    proc.once('exit', (code) => reject(new Error(`Go server exited early with code ${code}`)));
  });
  return { proc, ready };
}

/**
 * One person against three AI closes the tab at once: the match must not stand still. It plays on (the AI faster, the
 * person's seat by itself), comes back to its seat when the person does, ends, and writes the result and the pay.
 */
async function loneLeaver(base, label) {
  const call = async (where, body, token) => {
    const res = await fetch(base + where, { method: body ? 'POST' : 'GET', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await res.json().catch(() => ({}));
    assert.ok(res.ok, `${label} ${where}: ${res.status} ${JSON.stringify(data)}`);
    return data;
  };
  const name = `leaver_${label.toLowerCase()}_${crypto.randomBytes(3).toString('hex')}`;
  const { token } = await call('/api/register', { username: name, password: `pw_${name}_A1`, lang: 'zh' });
  const before = (await call('/api/me', undefined, token)).user;
  const solo = await call('/api/solo', { gameMode: 'classic', aiDifficulty: 1 }, token);
  const address = `${base.replace('http', 'ws')}/ws/room/${solo.roomId}?v=2&token=${encodeURIComponent(token)}${solo.ticket ? `&ticket=${encodeURIComponent(solo.ticket)}` : ''}`;
  const first = await new RawWsClient(address).connect();
  await first.waitFor((m) => m.t === 'state' && m.state.phase !== 'lobby', { timeoutMs: 10_000, label: `${label}: the match begins` });
  first.close();
  // (back after a while: the same seat, the match not over)
  await sleep(4_000);
  const back = await new RawWsClient(address).connect();
  const again = await back.waitFor((m) => m.t === 'state', { timeoutMs: 10_000, label: `${label}: back at the table` });
  const mine = again.msg.state.seats.find((s) => !s.bot);
  assert.ok(mine && mine.connected, `${label}: the seat is not the person's again`);
  assert.notEqual(again.msg.state.phase, 'ended', `${label}: the match ended within seconds`);
  back.close();
  // gone for good: it must end and be written
  const began = Date.now();
  let record = null;
  while (!record && Date.now() - began < 240_000) {
    await sleep(2_000);
    record = (await call('/api/matches', undefined, token)).matches?.find((m) => m.roomId === solo.roomId || m.roomId?.startsWith(`${solo.roomId}#`));
  }
  assert.ok(record, `${label}: nobody connected and the match never ended (4 minutes)`);
  const after = (await call('/api/me', undefined, token)).user;
  assert.ok(after.coins > before.coins, `${label}: no pay written (${before.coins} -> ${after.coins})`);
  return `${label}: ended ${Math.round((Date.now() - began) / 1000)} s after the person left for good, ${record.won ? 'won' : 'lost'}, coins ${before.coins} -> ${after.coins}`;
}

/**
 * One person against three AI plays until they are out, then leaves the table (closes the tab) while the AI play on: the match
 * must end by itself and pay them as one who lost, with the points and the place on the list that go with it, exactly as if they
 * had stayed to watch. Played badly on purpose (every play a first card, every chance a call), a new match if they win anyway.
 */
async function outLeaver(base, label) {
  const C = await import(new URL('../shared/constants.ts', import.meta.url).href);
  const call = async (where, body, token) => {
    const res = await fetch(base + where, { method: body ? 'POST' : 'GET', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await res.json().catch(() => ({}));
    assert.ok(res.ok, `${label} ${where}: ${res.status} ${JSON.stringify(data)}`);
    return data;
  };
  const name = `outleft_${label.toLowerCase()}_${crypto.randomBytes(2).toString('hex')}`;
  const { token } = await call('/api/register', { username: name, password: `pw_${name}_A1`, lang: 'zh' });
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const before = (await call('/api/me', undefined, token)).user;
    const solo = await call('/api/solo', { gameMode: 'classic', aiDifficulty: 1 }, token);
    const ws = await new RawWsClient(`${base.replace('http', 'ws')}/ws/room/${solo.roomId}?v=2&token=${encodeURIComponent(token)}${solo.ticket ? `&ticket=${encodeURIComponent(solo.ticket)}` : ''}`).connect();
    let out = null;
    let ended = false;
    const began = Date.now();
    let from = 0;
    while (!out && !ended && Date.now() - began < 180_000) {
      const got = await ws.waitFor((m) => m.t === 'state', { fromIndex: from, timeoutMs: 60_000, label: `${label}: the match goes on` });
      from = got.index + 1;
      const { state, mySeat } = got.msg;
      const me = state.seats[mySeat];
      if (state.phase === 'ended') ended = true;
      else if (!me.alive) out = { at: Date.now(), round: state.round };
      else if (state.phase === 'playing' && state.turnSeat === mySeat) ws.sendJson(state.lastPlay ? { t: 'call_liar' } : { t: 'play_cards', cardIndices: [0] });
      else if (state.phase === 'choose_target' && state.chooserSeat === mySeat) ws.sendJson({ t: 'pick_target', targetSeat: state.seats.find((seat) => seat.alive && seat.seat !== mySeat).seat });
      else if (state.phase === 'phone_check' && state.punishedSeat === mySeat) ws.sendJson({ t: 'check_phone', app: WORK_APPS.find((app) => !me.checkedApps.includes(app)) });
    }
    ws.close();
    if (!out) continue;
    // (gone, out: the AI finish it by themselves)
    let record = null;
    while (!record && Date.now() - out.at < 240_000) {
      await sleep(1_000);
      record = (await call('/api/matches', undefined, token)).matches?.find((m) => m.roomId === solo.roomId || m.roomId?.startsWith(`${solo.roomId}#`));
    }
    assert.ok(record, `${label}: out and gone, and the match never ended (4 minutes)`);
    assert.equal(record.won, false, `${label}: written as won by one who was out`);
    const after = (await call('/api/me', undefined, token)).user;
    assert.equal(after.coins - before.coins, C.REWARD_COINS.aiPlay, `${label}: pay ${before.coins} -> ${after.coins}`);
    assert.equal(after.gamesPlayed - before.gamesPlayed, 1, `${label}: games played ${before.gamesPlayed} -> ${after.gamesPlayed}`);
    assert.equal(after.rankPoints - before.rankPoints, C.RANK_DELTA.soloLoss, `${label}: points ${before.rankPoints} -> ${after.rankPoints}`);
    const list = await call('/api/leaderboard?scope=global', undefined, token);
    assert.equal(list.myEntry?.userId, after.id, `${label}: not on the list`);
    assert.equal(list.myEntry.rankPoints, after.rankPoints, `${label}: the list has ${list.myEntry.rankPoints} points, the account ${after.rankPoints}`);
    return `${label}: out in round ${out.round}, left; the match ended ${Math.round((Date.now() - out.at) / 1000)} s later and paid ${after.coins - before.coins} coins, ${after.rankPoints - before.rankPoints} points, place ${list.myRank} (try ${attempt})`;
  }
  throw new Error(`${label}: the person was never out in four matches`);
}

/** A queue page that is gone without closing its socket (no pings, no pongs) must be dropped, not matched. */
async function silentQueue(base, label) {
  const name = `silent_${label.toLowerCase()}_${crypto.randomBytes(3).toString('hex')}`;
  const res = await fetch(`${base}/api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: `pw_${name}_A1`, lang: 'zh' }) });
  const { token } = await res.json();
  // (a mode nobody else queues for here)
  const ws = await new RawWsClient(`${base.replace('http', 'ws')}/ws/match?v=2&token=${encodeURIComponent(token)}&gameMode=dice`).connect();
  await ws.waitFor((m) => m.t === 'queued', { timeoutMs: 10_000, label: `${label}: queued` });
  const began = Date.now();
  while (!ws.closed && Date.now() - began < 45_000) await sleep(500);
  const seconds = Math.round((Date.now() - began) / 1000);
  assert.ok(ws.closed, `${label}: a silent page was still queued after 45 s`);
  assert.ok(seconds >= 15, `${label}: dropped after ${seconds} s, before the 20 s of silence`);
  return `${label}: a silent queue page dropped after ${seconds} s`;
}

// ---------------- Main E2E Suite ----------------
async function runTests() {
  console.log('========================================================================');
  console.log('Overtime Liars v2 — Backend + D1 + Durable Objects + WS E2E Test Suite');
  console.log('========================================================================');

  const { proc, ready } = startServer();
  const go = startGoServer();
  try {
    await ready;
    recordPass('Local Worker/D1/DO Runtime Server Startup', `listening on ${BASE_URL}`);
    // (runs beside the other suites: a match without anybody takes a minute or two)
    const leavers = Promise.all([
      loneLeaver(BASE_URL, 'Worker'),
      go.ready.then((base) => loneLeaver(base, 'Go')),
      outLeaver(BASE_URL, 'Worker'),
      go.ready.then((base) => outLeaver(base, 'Go')),
      silentQueue(BASE_URL, 'Worker'),
      go.ready.then((base) => silentQueue(base, 'Go')),
    ]);
    leavers.catch(() => {});

    // -------------------------------------------------------------------------
    // 1. Auth & Profile
    // -------------------------------------------------------------------------
    console.log('\n--- [1] Auth, Session & Profile ---');
    const regA = await apiCall('/api/register', {
      method: 'POST',
      body: { username: 'alice_dev', password: 'password123', region: 'AS-SE', lang: 'zh' },
      headers: { origin: 'http://127.0.0.1:5173' },
    });
    assert.equal(regA.status, 200, `Register A failed: ${JSON.stringify(regA.data)}`);
    assert.equal(regA.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');
    assert.ok(regA.data.token);
    assert.equal(regA.data.user.username, 'alice_dev');
    assert.equal(regA.data.user.coins, 300);
    assert.equal(regA.data.user.rankPoints, 1000);
    assert.equal(regA.data.user.region, 'AS-SE');
    assert.deepEqual(regA.data.user.unlockedChars.sort(), ['char_f1', 'char_m1']);
    const tokenA = regA.data.token;
    const userA = regA.data.user;

    const dupA = await apiCall('/api/register', {
      method: 'POST',
      body: { username: 'ALICE_DEV', password: 'password123' },
    });
    assert.equal(dupA.status, 409, 'Case-insensitive duplicate username must return 409');

    const regB = await apiCall('/api/register', {
      method: 'POST',
      body: { username: 'bob_pm', password: 'password123', region: 'AS-SE', lang: 'zh' },
    });
    assert.equal(regB.status, 200);
    const userB = regB.data.user;

    const badLogin = await apiCall('/api/login', {
      method: 'POST',
      body: { username: 'bob_pm', password: 'wrongpassword' },
    });
    assert.equal(badLogin.status, 401);

    const loginB = await apiCall('/api/login', {
      method: 'POST',
      body: { username: 'bob_pm', password: 'password123', region: 'AS-SE' },
    });
    assert.equal(loginB.status, 200);
    const tokenB = loginB.data.token;

    const unauthMe = await apiCall('/api/me');
    assert.equal(unauthMe.status, 401);

    const setLangRes = await apiCall('/api/lang', {
      method: 'POST',
      token: tokenA,
      body: { lang: 'en' },
    });
    assert.equal(setLangRes.status, 200);

    const meA = await apiCall('/api/me', { token: tokenA });
    assert.equal(meA.status, 200);
    assert.equal(meA.data.user.preferredLang, 'en');
    recordPass('Register, Login, CORS, /api/me & /api/lang', 'Users A & B authenticated with 1000 RP & 300 coins');

    // -------------------------------------------------------------------------
    // 2. Catalog & Shop Guards (Pre-Match Coin & Ownership Guards)
    // -------------------------------------------------------------------------
    console.log('\n--- [2] Shop Catalog & Guards ---');
    const catalog = await apiCall('/api/catalog');
    assert.equal(catalog.status, 200);
    assert.equal(catalog.data.characters.length, 8);
    assert.equal(catalog.data.outfits.length, 40);

    const buyLockedCharOutfit = await apiCall('/api/shop/buy', {
      method: 'POST',
      token: tokenA,
      body: { itemId: 'outfit_m2_2' },
    });
    assert.equal(buyLockedCharOutfit.status, 400, 'Should block buying outfit for unowned character');

    const buyTooExpensive = await apiCall('/api/shop/buy', {
      method: 'POST',
      token: tokenA,
      body: { itemId: 'outfit_m1_2' }, // costs 350, user has 300
    });
    assert.equal(buyTooExpensive.status, 400, 'Should block purchase when coins (300) < price (350)');

    const equipUnowned = await apiCall('/api/shop/equip', {
      method: 'POST',
      token: tokenA,
      body: { charId: 'char_m1', outfitId: 'outfit_m1_2' },
    });
    assert.equal(equipUnowned.status, 403, 'Should block equipping unowned outfit');

    const equipMismatched = await apiCall('/api/shop/equip', {
      method: 'POST',
      token: tokenA,
      body: { charId: 'char_m1', outfitId: 'outfit_f1_1' },
    });
    assert.equal(equipMismatched.status, 400, 'Should block mismatched character/outfit');

    const equipOwnedF1 = await apiCall('/api/shop/equip', {
      method: 'POST',
      token: tokenA,
      body: { charId: 'char_f1', outfitId: 'outfit_f1_1' },
    });
    assert.equal(equipOwnedF1.status, 200);
    assert.equal(equipOwnedF1.data.user.equippedCharId, 'char_f1');
    assert.equal(equipOwnedF1.data.user.equippedOutfitId, 'outfit_f1_1');
    recordPass('Catalog & Shop Guards', '8 chars + 40 outfits, unowned/insufficient-coin/mismatch guards verified');

    // -------------------------------------------------------------------------
    // 3. Friends, Room Invites & Private Room Join + AI Difficulty + Rematch
    // -------------------------------------------------------------------------
    console.log('\n--- [3] Friends, Invites & Private Room Flow ---');
    const privRoomB = await apiCall('/api/room', {
      method: 'POST',
      token: tokenB,
      body: { gameMode: 'classic', aiDifficulty: 3 },
    });
    assert.equal(privRoomB.status, 200);
    assert.equal(privRoomB.data.code.length, 6);
    assert.equal(privRoomB.data.aiDifficulty, 3);

    const inviteBeforeFriend = await apiCall('/api/friends/invite', {
      method: 'POST',
      token: tokenB,
      body: {
        friendId: userA.id,
        roomId: privRoomB.data.roomId,
        roomCode: privRoomB.data.code,
        gameMode: 'classic',
      },
    });
    assert.equal(inviteBeforeFriend.status, 403, 'Non-friends cannot send room invites');

    const reqAB = await apiCall('/api/friends/request', {
      method: 'POST',
      token: tokenA,
      body: { username: 'bob_pm' },
    });
    assert.equal(reqAB.status, 200);
    assert.equal(reqAB.data.status, 'pending');

    const friendsA1 = await apiCall('/api/friends', { token: tokenA });
    const friendsB1 = await apiCall('/api/friends', { token: tokenB });
    assert.equal(friendsA1.data.outgoingRequests.length, 1);
    assert.equal(friendsA1.data.outgoingRequests[0].userId, userB.id);
    assert.equal(friendsB1.data.incomingRequests.length, 1);
    assert.equal(friendsB1.data.incomingRequests[0].userId, userA.id);

    const acceptBA = await apiCall('/api/friends/respond', {
      method: 'POST',
      token: tokenB,
      body: { requesterId: userA.id, accept: true },
    });
    assert.equal(acceptBA.status, 200);

    const inviteBA = await apiCall('/api/friends/invite', {
      method: 'POST',
      token: tokenB,
      body: {
        friendId: userA.id,
        roomId: privRoomB.data.roomId,
        roomCode: privRoomB.data.code,
        gameMode: 'classic',
      },
    });
    assert.equal(inviteBA.status, 200);
    assert.ok(inviteBA.data.inviteId);

    const friendsA2 = await apiCall('/api/friends', { token: tokenA });
    assert.equal(friendsA2.data.friends.length, 1);
    assert.equal(friendsA2.data.roomInvites.length, 1);
    assert.equal(friendsA2.data.roomInvites[0].roomCode, privRoomB.data.code);
    assert.equal(friendsA2.data.roomInvites[0].fromUsername, 'bob_pm');

    const joinA = await apiCall('/api/room/join', {
      method: 'POST',
      token: tokenA,
      body: { roomCode: privRoomB.data.code },
    });
    assert.equal(joinA.status, 200);
    assert.equal(joinA.data.roomId, privRoomB.data.roomId);
    assert.equal(joinA.data.gameMode, 'classic');

    const dismissA = await apiCall('/api/friends/invite/dismiss', {
      method: 'POST',
      token: tokenA,
      body: { inviteId: inviteBA.data.inviteId },
    });
    assert.equal(dismissA.status, 200);
    const friendsA3 = await apiCall('/api/friends', { token: tokenA });
    assert.equal(friendsA3.data.roomInvites.length, 0);
    recordPass('Friends & Room Invites CRUD', 'Request, accept, invite, 6-char room join, and dismiss verified');

    // Verify Private Room WS + start_now AI difficulty propagation
    const wsPrivHost = await new RawWsClient(
      `ws://127.0.0.1:${PORT}/ws/room/${privRoomB.data.roomId}?v=2&token=${encodeURIComponent(tokenB)}`,
    ).connect();
    const wsPrivGuest = await new RawWsClient(
      `ws://127.0.0.1:${PORT}/ws/room/${privRoomB.data.roomId}?v=2&token=${encodeURIComponent(tokenA)}`,
    ).connect();

    await wsPrivHost.waitFor((m) => m.t === 'state' && m.state.seats.length === 2, { label: 'private lobby 2 seats' });
    // Host starts without overriding aiDifficulty -> must inherit room's aiDifficulty === 3!
    wsPrivHost.sendJson({ t: 'start_now' });
    const startedPriv = await wsPrivHost.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', {
      label: 'private room started',
    });
    const privBots = startedPriv.msg.state.seats.filter((s) => s.bot);
    assert.equal(privBots.length, 2, '2 remaining seats should be filled by bots');
    assert.ok(
      privBots.every((s) => s.difficulty === 3),
      `Expected private room bots to have difficulty 3, got ${JSON.stringify(privBots.map((b) => b.difficulty))}`,
    );
    wsPrivHost.close();
    wsPrivGuest.close();
    recordPass('Private Room AI Difficulty Propagation', '2 spawned bots inherited chosen difficulty === 3');

    // Verify Private Room `start_private` (aiDifficulty: 2, dice mode) -> play to ended -> `rematch` preserves bot difficulty === 2
    const privDice = await apiCall('/api/room', {
      method: 'POST',
      token: tokenB,
      body: { gameMode: 'dice', aiDifficulty: 1 },
    });
    assert.equal(privDice.status, 200);
    const wsDicePriv = await new RawWsClient(
      `ws://127.0.0.1:${PORT}/ws/room/${privDice.data.roomId}?v=2&token=${encodeURIComponent(tokenB)}`,
    ).connect();
    await wsDicePriv.waitFor((m) => m.t === 'state' && m.state.phase === 'lobby', { label: 'dice priv lobby' });
    wsDicePriv.sendJson({ t: 'start_private', aiDifficulty: 2 });
    const diceStarted = await wsDicePriv.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', {
      label: 'dice priv started',
    });
    assert.ok(diceStarted.msg.state.seats.filter((s) => s.bot).every((b) => b.difficulty === 2));

    // Fast-forward human seat 0 in dice mode whenever it is seat 0's turn so the match finishes quickly, then test rematch!
    let diceSafety = 0;
    while (diceSafety++ < 300) {
      const latest = [...wsDicePriv.messages].reverse().find((m) => m.t === 'state');
      if (latest.state.phase === 'ended') break;
      const prevCount = wsDicePriv.messages.length;
      if (latest.state.phase === 'playing' && latest.state.turnSeat === 0) {
        if (!latest.state.currentBid) {
          wsDicePriv.sendJson({ t: 'dice_bid', quantity: 20, face: 6 }); // aggressive high bid so bots immediately call liar!
        } else {
          wsDicePriv.sendJson({ t: 'dice_call', callType: 'liar' });
        }
      }
      const next = await wsDicePriv.waitFor((m) => m.t === 'state', {
        fromIndex: prevCount,
        timeoutMs: 8000,
        label: 'dice match progression',
      });
      if (next.msg.state.phase === 'ended') break;
    }
    const preRematchIdx = wsDicePriv.messages.length;
    wsDicePriv.sendJson({ t: 'rematch' });
    const postRematch = await wsDicePriv.waitFor(
      (m) => m.t === 'state' && m.state.phase === 'playing' && m.state.round === 1,
      { fromIndex: preRematchIdx, timeoutMs: 5000, label: 'dice priv rematch' },
    );
    const rematchBots = postRematch.msg.state.seats.filter((s) => s.bot);
    assert.equal(rematchBots.length, 3);
    assert.ok(
      rematchBots.every((b) => b.difficulty === 2),
      `Rematch must preserve bot difficulty === 2, got ${rematchBots.map((b) => b.difficulty)}`,
    );
    wsDicePriv.close();
    recordPass('Private Room start_private + Dice Match + Rematch Difficulty Preservation', 'Bots kept difficulty === 2 across rematch');

    // -------------------------------------------------------------------------
    // 4. AI Difficulty (0, 1, 2, 3) Audit Across All 4 Modes + Alarm Turns + pick_ai
    // -------------------------------------------------------------------------
    console.log('\n--- [4] AI Difficulty (0..3) x All 4 Modes + DO Alarm Execution ---');
    const modes = ['classic', 'devil', 'chaos', 'dice'];
    const difficulties = [0, 1, 2, 3];

    for (const mode of modes) {
      await Promise.all(
        difficulties.map(async (diff) => {
          const solo = await apiCall('/api/solo', {
            method: 'POST',
            token: tokenA,
            body: { gameMode: mode, aiDifficulty: diff },
          });
          assert.equal(solo.status, 200, `Solo create failed (${mode}, diff=${diff})`);
          assert.equal(solo.data.aiDifficulty, diff);

          const ws = await new RawWsClient(
            `ws://127.0.0.1:${PORT}/ws/room/${solo.data.roomId}?v=2&token=${encodeURIComponent(
              tokenA,
            )}&ticket=${encodeURIComponent(solo.data.ticket)}`,
          ).connect();

          try {
            const initEv = await ws.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', {
              label: `solo init ${mode} diff=${diff}`,
            });
            const st = initEv.msg.state;
            assert.equal(st.gameMode, mode);
            const bots = st.seats.filter((s) => s.bot);
            assert.equal(bots.length, 3);
            assert.ok(
              bots.every((b) => b.difficulty === diff),
              `Mode ${mode} diff ${diff}: expected all 3 bots difficulty=${diff}, got ${bots.map((b) => b.difficulty)}`,
            );

            if (mode === 'dice') {
              assert.equal(initEv.msg.myDice.length, 5, 'Dice mode must project 5 myDice to human seat');
              assert.equal(initEv.msg.myHand.length, 0);
            } else {
              const expectedHand = mode === 'chaos' ? 3 : 5;
              assert.equal(initEv.msg.myHand.length, expectedHand, `${mode} must project ${expectedHand} cards`);
              assert.equal(initEv.msg.myDice.length, 0);
            }

            // If human (seat 0) starts first, take 1 immediate action so turn passes to a bot seat;
            // then assert that DO alarm() automatically executes the bot's turn!
            let fromIdx = initEv.index + 1;
            let watchedTurn = st.turnSeat;
            if (st.turnSeat === 0) {
              if (mode === 'dice') {
                ws.sendJson({ t: 'dice_bid', quantity: 1, face: 2 });
              } else {
                ws.sendJson({ t: 'play_cards', cardIndices: [0] });
              }
              const afterHuman = await ws.waitFor(
                (m) => m.t === 'state' && m.state.turnSeat !== 0,
                { fromIndex: fromIdx, timeoutMs: 5000, label: `after human turn ${mode} diff=${diff}` },
              );
              watchedTurn = afterHuman.msg.state.turnSeat;
              fromIdx = afterHuman.index + 1;
            }

            // Now `watchedTurn` is a bot seat (1, 2, or 3). Wait for DO alarm() to fire and advance state!
            const afterBot = await ws.waitFor(
              (m) =>
                m.t === 'state' &&
                (m.state.turnSeat !== watchedTurn ||
                  m.state.phase !== 'playing' ||
                  m.state.pileCount > 0 ||
                  m.state.currentBid !== null),
              { fromIndex: fromIdx, timeoutMs: 14000, label: `bot alarm turn ${mode} diff=${diff}` },
            );
            assert.ok(afterBot.msg, 'Bot turn executed via DO alarm');
          } finally {
            ws.close();
          }
        }),
      );
      recordPass(`Solo AI Difficulty [0, 1, 2, 3] in '${mode}' mode`, 'All 3 bots matched exact difficulty & executed DO alarm turns');
    }

    // Verify Matchmaker WS `pick_ai` difficulty propagation (difficulties 0, 2, and 3)
    for (const pickDiff of [0, 2, 3]) {
      const mmWs = await new RawWsClient(
        `ws://127.0.0.1:${PORT}/ws/match?v=2&token=${encodeURIComponent(tokenB)}&gameMode=chaos`,
      ).connect();
      const qEv = await mmWs.waitFor((m) => m.t === 'queued', { label: 'mm queued for pick_ai' });
      assert.equal(qEv.msg.gameMode, 'chaos');
      mmWs.sendJson({ t: 'pick_ai', difficulty: pickDiff });
      const matchedEv = await mmWs.waitFor((m) => m.t === 'matched', { label: `mm pick_ai matched diff=${pickDiff}` });
      mmWs.close();

      const roomWs = await new RawWsClient(
        `ws://127.0.0.1:${PORT}/ws/room/${matchedEv.msg.roomId}?v=2&token=${encodeURIComponent(
          tokenB,
        )}&ticket=${encodeURIComponent(matchedEv.msg.ticket)}`,
      ).connect();
      const stEv = await roomWs.waitFor((m) => m.t === 'state', { label: 'pick_ai room state' });
      assert.equal(stEv.msg.state.gameMode, 'chaos');
      const bots = stEv.msg.state.seats.filter((s) => s.bot);
      assert.equal(bots.length, 3);
      assert.ok(
        bots.every((b) => b.difficulty === pickDiff),
        `pick_ai diff=${pickDiff} failed: got ${bots.map((b) => b.difficulty)}`,
      );
      roomWs.close();
    }
    recordPass('Matchmaker WS pick_ai Difficulty Propagation', 'pick_ai difficulties 0, 2 & 3 spawned exact bot levels');

    // -------------------------------------------------------------------------
    // 5. 4-Player Online Matchmaking WS + Chat/Emoji + Full Match + Settlement
    // -------------------------------------------------------------------------
    console.log('\n--- [5] 4-Player Online Matchmaking, Chat/Emoji, Full Match & D1 Settlement ---');
    const pvpRegs = await Promise.all(
      ['pvp_pm', 'pvp_fe', 'carol_qa', 'dave_sre'].map((u) =>
        apiCall('/api/register', {
          method: 'POST',
          body: { username: u, password: 'password123', region: 'AS-SE' },
        }),
      ),
    );
    for (const r of pvpRegs) assert.equal(r.status, 200);

    const players = pvpRegs.map((r) => ({ user: r.data.user, token: r.data.token }));

    // Record pre-match coins & RP for all 4 players (note: userB played the dice private solo match above!)
    const preProfiles = new Map();
    for (const p of players) {
      const me = await apiCall('/api/me', { token: p.token });
      preProfiles.set(p.user.id, me.data.user);
    }

    // Connect all 4 to /ws/match?gameMode=devil
    const mmSockets = await Promise.all(
      players.map((p) =>
        new RawWsClient(
          `ws://127.0.0.1:${PORT}/ws/match?v=2&token=${encodeURIComponent(p.token)}&gameMode=devil`,
        ).connect(),
      ),
    );

    const foundEvents = await Promise.all(
      mmSockets.map((ws) => ws.waitFor((m) => m.t === 'found', { timeoutMs: 8000, label: '4p match found' })),
    );
    const proposalId = foundEvents[0].msg.proposalId;
    assert.ok(proposalId);
    assert.equal(foundEvents[0].msg.players.length, 4);
    for (const ev of foundEvents) {
      assert.equal(ev.msg.proposalId, proposalId, 'All 4 players must share the same proposalId');
    }

    // All 4 send accept
    for (const ws of mmSockets) {
      ws.sendJson({ t: 'accept', proposalId });
    }

    const matchedEvents = await Promise.all(
      mmSockets.map((ws) => ws.waitFor((m) => m.t === 'matched', { timeoutMs: 8000, label: '4p matched' })),
    );
    const onlineRoomId = matchedEvents[0].msg.roomId;
    assert.ok(onlineRoomId.startsWith('m-'));
    for (const ev of matchedEvents) {
      assert.equal(ev.msg.roomId, onlineRoomId);
      assert.ok(ev.msg.ticket);
    }
    for (const ws of mmSockets) ws.close();
    recordPass('4-Player MatchmakerDO Proposal & Ready Check', `4 players matched into ${onlineRoomId} (mode=devil)`);

    // Connect all 4 to /ws/room/:roomId
    const roomSockets = await Promise.all(
      players.map((p, idx) =>
        new RawWsClient(
          `ws://127.0.0.1:${PORT}/ws/room/${onlineRoomId}?v=2&token=${encodeURIComponent(
            p.token,
          )}&ticket=${encodeURIComponent(matchedEvents[idx].msg.ticket)}`,
        ).connect(),
      ),
    );

    const initStates = await Promise.all(
      roomSockets.map((ws) => ws.waitFor((m) => m.t === 'state' && m.state.phase === 'playing', { label: 'room init' })),
    );

    const bySeat = new Map();
    for (let i = 0; i < roomSockets.length; i++) {
      const seat = initStates[i].msg.mySeat;
      bySeat.set(seat, roomSockets[i]);
      assert.equal(initStates[i].msg.myHand.length, 5);
      assert.equal(initStates[i].msg.state.gameMode, 'devil');
      for (const pubSeat of initStates[i].msg.state.seats) {
        assert.equal('hand' in pubSeat, false, 'PublicSeat must never leak private hand array');
        assert.equal('dice' in pubSeat, false, 'PublicSeat must never leak private dice array');
      }
    }
    assert.equal(bySeat.size, 4, 'All 4 distinct seats 0..3 occupied');

    // Test Ping/Pong
    bySeat.get(0).sendJson({ t: 'ping', ts: 123456 });
    const pongEv = await bySeat.get(0).waitFor((m) => m.t === 'pong' && m.ts === 123456, { label: 'pong' });
    assert.equal(pongEv.msg.ts, 123456);

    // Test Chat broadcast, control-char stripping & 1.2s rate limit
    bySeat.get(0).sendJson({ t: 'chat', text: '  加班是不可能加班的\u0007\u0000  ' });
    bySeat.get(0).sendJson({ t: 'chat', text: 'SPAM_WITHIN_1200MS' });

    await Promise.all(
      [...bySeat.values()].map((ws) =>
        ws.waitFor((m) => m.t === 'chat' && m.msg.text === '加班是不可能加班的', { label: 'chat broadcast' }),
      ),
    );
    await sleep(150);
    for (const ws of bySeat.values()) {
      const leakedSpam = ws.messages.some((m) => m.t === 'chat' && m.msg.text === 'SPAM_WITHIN_1200MS');
      assert.equal(leakedSpam, false, 'Second chat within 1.2s must be dropped by rate limiter');
    }

    // Test Emoji validation & broadcast
    bySeat.get(1).sendJson({ t: 'emoji', emoji: 'INVALID_EMOJI' });
    bySeat.get(1).sendJson({ t: 'emoji', emoji: '🔥' });
    const emojiEvs = await Promise.all(
      [...bySeat.values()].map((ws) =>
        ws.waitFor((m) => m.t === 'emoji' && m.emoji === '🔥', { label: 'emoji broadcast' }),
      ),
    );
    assert.equal(emojiEvs[0].msg.seatIndex, 1);
    assert.equal(
      bySeat.get(0).messages.some((m) => m.t === 'emoji' && m.emoji === 'INVALID_EMOJI'),
      false,
      'Non-QUICK_EMOJIS emoji must be rejected',
    );
    recordPass('RoomDO Personalized State, Chat Rate-Limit & Emoji Broadcast', 'Verified across all 4 sockets');

    // Play the 4-player match to completion!
    const observer = bySeat.get(0);
    let safetySteps = 0;
    let usedPhoneTapAlias = false;

    while (safetySteps++ < 400) {
      let latestStateMsg = null;
      for (let i = observer.messages.length - 1; i >= 0; i--) {
        if (observer.messages[i].t === 'state') {
          latestStateMsg = observer.messages[i];
          break;
        }
      }
      assert.ok(latestStateMsg, 'Missing state message');
      const st = latestStateMsg.state;
      if (st.phase === 'ended') break;

      const prevLen = observer.messages.length;

      if (st.phase === 'playing') {
        const actor = bySeat.get(st.turnSeat);
        if (!st.lastPlay) {
          actor.sendJson({ t: 'play_cards', cardIndices: [0] });
        } else {
          actor.sendJson({ t: 'call_liar' });
        }
      } else if (st.phase === 'choose_target' && st.chooserSeat !== null) {
        const actor = bySeat.get(st.chooserSeat);
        const target = st.seats.find((s) => s.alive && s.seat !== st.chooserSeat);
        actor.sendJson({ t: 'pick_target', targetSeat: target.seat });
      } else if (st.phase === 'phone_check' && st.punishedSeat !== null) {
        const actor = bySeat.get(st.punishedSeat);
        const pSeat = st.seats[st.punishedSeat];
        const unchecked = WORK_APPS.find((a) => !pSeat.checkedApps.includes(a));
        if (!usedPhoneTapAlias) {
          usedPhoneTapAlias = true;
          actor.sendJson({ t: 'phone_tap', app: unchecked });
        } else {
          actor.sendJson({ t: 'check_phone', app: unchecked });
        }
      }

      const nextEv = await observer.waitFor((m) => m.t === 'state', {
        fromIndex: prevLen,
        timeoutMs: 8000,
        label: `game progression from phase=${st.phase} round=${st.round}`,
      });
      if (nextEv.msg.state.phase === 'ended') break;
    }

    const matchResultEv = await observer.waitFor((m) => m.t === 'match_result', {
      timeoutMs: 5000,
      label: 'match_result broadcast',
    });
    const finalStateMsg = [...observer.messages].reverse().find((m) => m.t === 'state');
    assert.equal(finalStateMsg.state.phase, 'ended');
    assert.notEqual(finalStateMsg.state.winnerSeat, null);
    const winnerSeat = finalStateMsg.state.winnerSeat;
    const winnerUserId = finalStateMsg.state.seats[winnerSeat].userId;
    assert.ok(winnerUserId);
    assert.equal(matchResultEv.msg.rewardCoins, 200);
    assert.equal(matchResultEv.msg.rankDeltaWin, 32);
    assert.equal(matchResultEv.msg.rankDeltaLoss, -20);
    for (const ws of roomSockets) ws.close();
    recordPass('Full 4-Player Devil Mode Gameplay & DO Alarms', `Match ended cleanly; winner=${winnerUserId}`);

    // Verify D1 settlement for all 4 human players
    for (const p of players) {
      const before = preProfiles.get(p.user.id);
      const afterRes = await apiCall('/api/me', { token: p.token });
      const after = afterRes.data.user;
      const isWinner = p.user.id === winnerUserId;
      const expectedCoins = before.coins + (isWinner ? 200 : 40);
      const expectedRp = Math.max(0, before.rankPoints + (isWinner ? 32 : -20));
      assert.equal(after.coins, expectedCoins, `Coins mismatch for ${p.user.username}`);
      assert.equal(after.rankPoints, expectedRp, `RP mismatch for ${p.user.username}`);
      assert.equal(after.gamesPlayed, before.gamesPlayed + 1);
      assert.equal(after.wins, before.wins + (isWinner ? 1 : 0));
    }
    recordPass('D1 Match Settlement (Coins + Rank Points)', 'Winner +200 coins/+32 RP; others +40 coins/-20 RP');

    // Now test Shop Buy & Equip using the winner's newly earned coins (>= 500 coins >= 350)!
    const winnerPlayer = players.find((p) => p.user.id === winnerUserId);
    const winnerBeforeBuy = (await apiCall('/api/me', { token: winnerPlayer.token })).data.user;
    const buySuccess = await apiCall('/api/shop/buy', {
      method: 'POST',
      token: winnerPlayer.token,
      body: { itemId: 'outfit_m1_2' },
    });
    assert.equal(buySuccess.status, 200, `Winner shop buy failed: ${JSON.stringify(buySuccess.data)}`);
    assert.equal(buySuccess.data.user.coins, winnerBeforeBuy.coins - 350);
    assert.ok(buySuccess.data.user.unlockedOutfits.includes('outfit_m1_2'));

    const equipSuccess = await apiCall('/api/shop/equip', {
      method: 'POST',
      token: winnerPlayer.token,
      body: { charId: 'char_m1', outfitId: 'outfit_m1_2' },
    });
    assert.equal(equipSuccess.status, 200);
    assert.equal(equipSuccess.data.user.equippedCharId, 'char_m1');
    assert.equal(equipSuccess.data.user.equippedOutfitId, 'outfit_m1_2');
    recordPass('Post-Match Shop Purchase & Equip', 'Winner spent 350 earned coins on outfit_m1_2 and equipped it');

    // Verify Leaderboard (global & region) and Match History (/api/matches)
    // (other suites of this run go on beside this one: the lone leaver's and the silent queue's accounts, and alice's sixteen and
    // bob's three AI rooms, which play on without them and pay them as they end. Any of those can stand anywhere in the lists, above
    // this match's winner too. What is checked is what this match decided: the winner's place among its four, and that every list
    // gives each account the place it has in it.)
    const lbGlobal = await apiCall('/api/leaderboard?scope=global', { token: winnerPlayer.token });
    assert.equal(lbGlobal.status, 200);
    assert.ok(lbGlobal.data.entries.length >= 4);
    for (let i = 1; i < lbGlobal.data.entries.length; i++) {
      assert.ok(
        lbGlobal.data.entries[i - 1].rankPoints >= lbGlobal.data.entries[i].rankPoints,
        'Leaderboard must be sorted by rankPoints DESC',
      );
    }
    const placeIn = (list, id) => list.findIndex((entry) => entry.userId === id);
    const winnerAt = placeIn(lbGlobal.data.entries, winnerUserId);
    assert.ok(winnerAt >= 0, 'the winner is on the global list');
    for (const p of players) {
      if (p.user.id !== winnerUserId) assert.ok(placeIn(lbGlobal.data.entries, p.user.id) > winnerAt, `the winner stands above ${p.user.username}`);
    }
    assert.equal(lbGlobal.data.myEntry.userId, winnerUserId);
    assert.equal(lbGlobal.data.myEntry.rankPoints, preProfiles.get(winnerUserId).rankPoints + 32);
    assert.equal(lbGlobal.data.myRank, winnerAt + 1);

    const lbRegion = await apiCall('/api/leaderboard?scope=region&region=AS-SE', { token: tokenA });
    assert.equal(lbRegion.status, 200);
    assert.ok(lbRegion.data.entries.length >= 6, 'the six AS-SE accounts of this run are on the region list');
    assert.ok(lbRegion.data.entries.every((entry) => entry.region === 'AS-SE'));
    assert.equal(lbRegion.data.myRank, placeIn(lbRegion.data.entries, userA.id) + 1);

    const loserPlayer = players.find((p) => p.user.id !== winnerUserId);
    const winnerMatches = await apiCall('/api/matches', { token: winnerPlayer.token });
    const loserMatches = await apiCall('/api/matches', { token: loserPlayer.token });
    assert.equal(winnerMatches.status, 200);
    assert.ok(winnerMatches.data.matches.some((m) => m.roomId === onlineRoomId && m.won === true && m.gameMode === 'devil'));
    assert.ok(loserMatches.data.matches.some((m) => m.roomId === onlineRoomId && m.won === false && m.gameMode === 'devil'));
    recordPass('Leaderboard (Global & Region) + /api/matches History', 'Rankings and participant match history verified');

    // Verify Friend Removal
    const rmFriend = await apiCall('/api/friends/remove', {
      method: 'POST',
      token: tokenA,
      body: { friendId: userB.id },
    });
    assert.equal(rmFriend.status, 200);
    const friendsAfterRm = await apiCall('/api/friends', { token: tokenA });
    assert.equal(friendsAfterRm.data.friends.length, 0);
    recordPass('Friend Removal (/api/friends/remove)', 'Bidirectional friendship row deleted cleanly');

    // -------------------------------------------------------------------------
    // 6. Static Asset Serving (.glb MIME check)
    // -------------------------------------------------------------------------
    console.log('\n--- [6] Static Asset & GLB MIME Serving ---');
    const glbRes = await fetch(`${BASE_URL}/models/chars/m1_base.glb`);
    assert.equal(glbRes.status, 200);
    assert.equal(glbRes.headers.get('content-type'), 'model/gltf-binary');
    const glbBytes = new Uint8Array(await glbRes.arrayBuffer());
    assert.equal(
      String.fromCharCode(glbBytes[0], glbBytes[1], glbBytes[2], glbBytes[3]),
      'glTF',
      'Served .glb must start with glTF magic header',
    );
    recordPass('Static Asset Serving (.glb)', `Served m1_base.glb (${glbBytes.length} bytes) as model/gltf-binary`);

    console.log('\n--- [7] A lone person who leaves (alive, or out): the match goes on, ends and is paid; a silent queue page is dropped (Worker and Go) ---');
    for (const line of await leavers) recordPass(line.includes('queue') ? 'Silent queue page' : line.includes(' out in round ') ? 'Out, then left' : 'Lone leaver', line);

    console.log('\n========================================================================');
    console.log(`ALL ${results.length} E2E TEST SUITES PASSED (100%)`);
    console.log('========================================================================');
  } finally {
    for (const one of [proc, go.proc]) {
      try {
        one.kill('SIGTERM');
      } catch {
        /* ignore */
      }
    }
  }
}

runTests().catch((err) => {
  console.error('\n[E2E TEST FAILURE]', err);
  process.exit(1);
});
