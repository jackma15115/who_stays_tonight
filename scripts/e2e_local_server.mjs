#!/usr/bin/env node
/**
 * Overtime Liars (凌晨甩锅局) — Real Local Cloudflare Worker + D1 + Durable Objects + Static SPA Server
 *
 * Supports all 3 deployment modes (`ALL_IN_ONE` | `GAME_MASTER` | `GAME_UNIT`) as independent processes:
 *   node scripts/e2e_local_server.mjs \
 *     [--port 8788] \
 *     [--mode ALL_IN_ONE|GAME_MASTER|GAME_UNIT] \
 *     [--unit-urls http://127.0.0.1:9101,http://127.0.0.1:9102] \
 *     [--public-url http://127.0.0.1:8788] \
 *     [--master-url http://127.0.0.1:9100] \
 *     [--secret <game-secret>] \
 *     [--cluster-secret <cluster-secret>] \
 *     [--region AS-SE] \
 *     [--db :memory:] \
 *     [--no-db]
 */

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { findPython, runEsbuild, tmpPath } from './platform_support.mjs';

if (!globalThis.crypto) {
  globalThis.crypto = crypto.webcrypto;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

// ---------------- CLI Args ----------------
let port = Number(process.env.PORT) || 8788;
let serverMode = (process.env.SERVER_MODE || 'ALL_IN_ONE').trim().toUpperCase();
let gameUnitUrls = process.env.GAME_UNIT_URLS || '';
let publicUrl = process.env.PUBLIC_URL || '';
let masterUrl = process.env.MASTER_PUBLIC_URL || '';
let gameSecret = process.env.GAME_SECRET || 'overtime-liars-local-e2e-secret-2026';
let clusterSecret = process.env.CLUSTER_SECRET || '';
let region = process.env.REGION || '';
let dbPath = ':memory:';
let explicitDbFlag = false;
let noDb = false;

function readFlagValue(args, idx) {
  const cur = args[idx];
  const eq = cur.indexOf('=');
  if (eq > 0) return { val: cur.slice(eq + 1), nextIdx: idx };
  if (idx + 1 < args.length) return { val: args[idx + 1], nextIdx: idx + 1 };
  return { val: '', nextIdx: idx };
}

for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg === '--no-db') {
    noDb = true;
  } else if (arg === '--port' || arg.startsWith('--port=')) {
    const r = readFlagValue(process.argv, i);
    port = Number(r.val) || 8788;
    i = r.nextIdx;
  } else if (arg === '--mode' || arg.startsWith('--mode=')) {
    const r = readFlagValue(process.argv, i);
    serverMode = (r.val || 'ALL_IN_ONE').trim().toUpperCase();
    i = r.nextIdx;
  } else if (arg === '--unit-urls' || arg.startsWith('--unit-urls=')) {
    const r = readFlagValue(process.argv, i);
    gameUnitUrls = r.val;
    i = r.nextIdx;
  } else if (arg === '--public-url' || arg.startsWith('--public-url=')) {
    const r = readFlagValue(process.argv, i);
    publicUrl = r.val;
    i = r.nextIdx;
  } else if (arg === '--master-url' || arg.startsWith('--master-url=')) {
    const r = readFlagValue(process.argv, i);
    masterUrl = r.val;
    i = r.nextIdx;
  } else if (arg === '--secret' || arg.startsWith('--secret=')) {
    const r = readFlagValue(process.argv, i);
    if (r.val) gameSecret = r.val;
    i = r.nextIdx;
  } else if (arg === '--cluster-secret' || arg.startsWith('--cluster-secret=')) {
    const r = readFlagValue(process.argv, i);
    clusterSecret = r.val;
    i = r.nextIdx;
  } else if (arg === '--region' || arg.startsWith('--region=')) {
    const r = readFlagValue(process.argv, i);
    region = r.val;
    i = r.nextIdx;
  } else if (arg === '--db' || arg.startsWith('--db=')) {
    const r = readFlagValue(process.argv, i);
    dbPath = r.val || ':memory:';
    explicitDbFlag = true;
    i = r.nextIdx;
  }
}

if (serverMode !== 'GAME_MASTER' && serverMode !== 'GAME_UNIT') {
  serverMode = 'ALL_IN_ONE';
}
if (serverMode === 'GAME_UNIT' && !explicitDbFlag) {
  noDb = true; // GAME_UNIT runs 100% DB-free by default
}

// ---------------- Cloudflare Web Globals (Response 101 + WebSocketPair) ----------------
const NativeResponse = globalThis.Response;

class CfResponse extends NativeResponse {
  constructor(body = null, init = {}) {
    if (init && init.status === 101) {
      const { status, webSocket, ...rest } = init;
      super(null, { ...rest, status: 200 });
      this._cfStatus = 101;
      this.webSocket = webSocket ?? null;
    } else {
      super(body, init);
      this._cfStatus = super.status;
      this.webSocket = init?.webSocket ?? null;
    }
  }
  get status() {
    return this._cfStatus ?? super.status;
  }
  get ok() {
    const s = this.status;
    return s >= 200 && s < 300;
  }
}

class CfWebSocket {
  constructor() {
    this._peer = null;
    this._accepted = false;
    this._closed = false;
    this._listeners = { message: [], close: [], error: [], open: [] };
    this._queue = [];
  }

  accept() {
    if (this._accepted) return;
    this._accepted = true;
    this._flushQueue();
  }

  addEventListener(type, fn) {
    if (this._listeners[type]) this._listeners[type].push(fn);
  }

  removeEventListener(type, fn) {
    const list = this._listeners[type];
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }

  send(data) {
    if (this._closed) return;
    const peer = this._peer;
    if (!peer || peer._closed) return;
    const payload = typeof data === 'string' ? data : Buffer.from(data).toString('utf8');
    if (peer._accepted) {
      peer._emit('message', { data: payload });
    } else {
      peer._queue.push({ kind: 'message', data: payload });
    }
  }

  close(code = 1000, reason = '') {
    if (this._closed) return;
    this._closed = true;
    this._emit('close', { code, reason, wasClean: true });
    const peer = this._peer;
    if (peer && !peer._closed) {
      peer._closed = true;
      if (peer._accepted) {
        peer._emit('close', { code, reason, wasClean: true });
      } else {
        peer._queue.push({ kind: 'close', code, reason });
      }
    }
  }

  _flushQueue() {
    while (this._queue.length > 0) {
      const item = this._queue.shift();
      if (item.kind === 'message') {
        this._emit('message', { data: item.data });
      } else if (item.kind === 'close') {
        this._emit('close', { code: item.code, reason: item.reason, wasClean: true });
      }
    }
  }

  _emit(type, ev) {
    const handlers = [...(this._listeners[type] ?? [])];
    for (const fn of handlers) {
      try {
        fn(ev);
      } catch (err) {
        console.error('[CfWebSocket listener error]', err);
      }
    }
  }
}

class CfWebSocketPair {
  constructor() {
    const client = new CfWebSocket();
    const server = new CfWebSocket();
    client._peer = server;
    server._peer = client;
    this[0] = client;
    this[1] = server;
  }
  *[Symbol.iterator]() {
    yield this[0];
    yield this[1];
  }
}

globalThis.Response = CfResponse;
globalThis.WebSocketPair = CfWebSocketPair;

// ---------------- Raw RFC-6455 WebSocket Wire Framing ----------------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function normalizeCloseCode(code) {
  const c = Number(code) || 1000;
  if ((c >= 1000 && c <= 1014 && c !== 1004 && c !== 1005 && c !== 1006) || (c >= 3000 && c <= 4999)) {
    return c;
  }
  return 1000;
}

function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function bridgeTcpSocketToCfWebSocket(socket, head, cfClientWs, secKey) {
  const acceptHash = crypto.createHash('sha1').update(secKey.trim() + WS_GUID).digest('base64');
  socket.setNoDelay(true);
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${acceptHash}\r\n\r\n`,
  );

  let tcpClosed = false;
  let closeFrameSent = false;

  const sendCloseAndDestroy = (code = 1000, reason = '') => {
    if (tcpClosed) return;
    if (!closeFrameSent) {
      closeFrameSent = true;
      const validCode = normalizeCloseCode(code);
      const reasonBuf = Buffer.from(String(reason ?? ''), 'utf8').subarray(0, 123);
      const payload = Buffer.alloc(2 + reasonBuf.length);
      payload.writeUInt16BE(validCode, 0);
      reasonBuf.copy(payload, 2);
      try {
        socket.write(encodeWsFrame(0x8, payload));
      } catch {
        /* ignore */
      }
    }
    tcpClosed = true;
    try {
      socket.end();
    } catch {
      /* ignore */
    }
  };

  cfClientWs.addEventListener('message', (ev) => {
    if (tcpClosed) return;
    const dataBuf = Buffer.isBuffer(ev.data) ? ev.data : Buffer.from(String(ev.data), 'utf8');
    try {
      socket.write(encodeWsFrame(0x1, dataBuf));
    } catch {
      /* ignore */
    }
  });

  cfClientWs.addEventListener('close', (ev) => {
    sendCloseAndDestroy(ev.code ?? 1000, ev.reason ?? '');
  });

  // Flush any messages queued on server side during worker.fetch()
  cfClientWs.accept();

  let rxBuf = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
  let fragChunks = [];

  const parseFrames = () => {
    while (rxBuf.length >= 2) {
      const b0 = rxBuf[0];
      const b1 = rxBuf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (rxBuf.length < 4) return;
        len = rxBuf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (rxBuf.length < 10) return;
        len = Number(rxBuf.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (rxBuf.length < offset + maskLen + len) return;

      const payload = Buffer.from(rxBuf.subarray(offset + maskLen, offset + maskLen + len));
      if (masked) {
        const mask = rxBuf.subarray(offset, offset + 4);
        for (let i = 0; i < len; i++) payload[i] ^= mask[i & 3];
      }
      rxBuf = rxBuf.subarray(offset + maskLen + len);

      if (opcode === 0x8) {
        let closeCode = 1000;
        let closeReason = '';
        if (payload.length >= 2) {
          closeCode = payload.readUInt16BE(0);
          closeReason = payload.subarray(2).toString('utf8');
        }
        sendCloseAndDestroy(closeCode, closeReason);
        cfClientWs.close(closeCode, closeReason);
        return;
      } else if (opcode === 0x9) {
        if (!tcpClosed) {
          try {
            socket.write(encodeWsFrame(0x0a, payload.subarray(0, 125)));
          } catch {
            /* ignore */
          }
        }
      } else if (opcode === 0x0a) {
        // Pong
      } else if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
        fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(fragChunks);
          fragChunks = [];
          cfClientWs.send(full.toString('utf8'));
        }
      }
    }
  };

  if (rxBuf.length > 0) parseFrames();

  socket.on('data', (chunk) => {
    rxBuf = rxBuf.length === 0 ? chunk : Buffer.concat([rxBuf, chunk]);
    parseFrames();
  });

  socket.on('close', () => {
    tcpClosed = true;
    cfClientWs.close(1000, 'closed');
  });

  socket.on('error', () => {
    tcpClosed = true;
    cfClientWs.close(1006, 'socket error');
  });
}

// ---------------- D1Database Shim (Python 3 sqlite3 persistent subprocess) ----------------
const PYTHON_SQLITE_WORKER = `
import json, sqlite3, sys

db_path = sys.argv[1]
init_sql_path = sys.argv[2]

conn = sqlite3.connect(db_path, isolation_level=None)
conn.execute("PRAGMA journal_mode = WAL;")
conn.execute("PRAGMA foreign_keys = ON;")

with open(init_sql_path, "r", encoding="utf-8") as f:
    conn.executescript(f.read())

def run_one(cur, sql, params):
    cur.execute(sql, params)
    if cur.description is not None:
        cols = [d[0] for d in cur.description]
        rows = [dict(zip(cols, r)) for r in cur.fetchall()]
    else:
        rows = []
    return {
        "results": rows,
        "meta": {
            "changes": cur.rowcount if cur.rowcount >= 0 else 0,
            "last_row_id": cur.lastrowid or 0,
            "duration": 0,
        },
    }

sys.stdout.write(json.dumps({"ready": True}) + "\\n")
sys.stdout.flush()

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    req = json.loads(line)
    req_id = req["id"]
    kind = req["kind"]
    try:
        cur = conn.cursor()
        if kind == "exec":
            conn.executescript(req["sql"])
            out = {"id": req_id, "ok": True, "data": {"ok": True}}
        elif kind == "single":
            res = run_one(cur, req["sql"], req.get("params", []))
            out = {"id": req_id, "ok": True, "data": res}
        elif kind == "batch":
            cur.execute("BEGIN IMMEDIATE;")
            try:
                batch_res = []
                for item in req["stmts"]:
                    batch_res.append({"success": True, **run_one(cur, item["sql"], item.get("params", []))})
                cur.execute("COMMIT;")
            except Exception:
                cur.execute("ROLLBACK;")
                raise
            out = {"id": req_id, "ok": True, "data": batch_res}
        else:
            raise ValueError(f"Unknown kind: {kind}")
    except Exception as e:
        out = {"id": req_id, "ok": False, "error": str(e)}
    sys.stdout.write(json.dumps(out) + "\\n")
    sys.stdout.flush()
`;

function sanitizeParam(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}

class D1PreparedStatementShim {
  constructor(db, sql, params = []) {
    this._db = db;
    this._sql = sql;
    this._params = params;
  }

  bind(...values) {
    return new D1PreparedStatementShim(this._db, this._sql, values.map(sanitizeParam));
  }

  async all() {
    const res = await this._db._rpc('single', { sql: this._sql, params: this._params });
    return { success: true, results: res.results, meta: res.meta };
  }

  async run() {
    const res = await this._db._rpc('single', { sql: this._sql, params: this._params });
    return { success: true, results: res.results, meta: res.meta };
  }

  async first(colName) {
    const res = await this._db._rpc('single', { sql: this._sql, params: this._params });
    const row = res.results[0];
    if (!row) return null;
    if (colName !== undefined) return row[colName] ?? null;
    return row;
  }
}

class D1DatabaseShim {
  constructor(sqliteFilePath, initSqlPath) {
    this._nextId = 1;
    this._pending = new Map();
    this._proc = spawn(findPython(), ['-u', '-c', PYTHON_SQLITE_WORKER, sqliteFilePath, initSqlPath], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });

    const rl = readline.createInterface({ input: this._proc.stdout });
    this._readyPromise = new Promise((resolve, reject) => {
      let initialized = false;
      rl.on('line', (line) => {
        if (!line.trim()) return;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch (err) {
          console.error('[D1Shim JSON parse error]', line, err);
          return;
        }
        if (!initialized && msg.ready) {
          initialized = true;
          resolve();
          return;
        }
        const waiter = this._pending.get(msg.id);
        if (!waiter) return;
        this._pending.delete(msg.id);
        if (msg.ok) waiter.resolve(msg.data);
        else waiter.reject(new Error(`D1 SQL Error: ${msg.error}`));
      });
      this._proc.once('exit', (code) => {
        if (!initialized) reject(new Error(`Python sqlite3 worker exited early (${code})`));
        for (const w of this._pending.values()) {
          w.reject(new Error(`Python sqlite3 worker exited (${code})`));
        }
        this._pending.clear();
      });
    });
  }

  async waitReady() {
    await this._readyPromise;
  }

  _rpc(kind, payload) {
    const id = this._nextId++;
    return new Promise((resolve, reject) => {
      this._pending.set(id, { resolve, reject });
      this._proc.stdin.write(JSON.stringify({ id, kind, ...payload }) + '\n');
    });
  }

  prepare(sql) {
    return new D1PreparedStatementShim(this, sql);
  }

  async batch(stmts) {
    if (!Array.isArray(stmts) || stmts.length === 0) return [];
    const serialized = stmts.map((s) => ({ sql: s._sql, params: s._params }));
    return this._rpc('batch', { stmts: serialized });
  }

  async exec(sql) {
    return this._rpc('exec', { sql });
  }

  close() {
    try {
      this._proc.stdin.end();
      this._proc.kill();
    } catch {
      /* ignore */
    }
  }
}

// ---------------- Durable Objects Shim ----------------
class DurableObjectStorageShim {
  constructor(onAlarmFire) {
    this._data = new Map();
    this._alarmMs = null;
    this._alarmTimer = null;
    this._onAlarmFire = onAlarmFire;
  }

  async get(keyOrKeys) {
    if (Array.isArray(keyOrKeys)) {
      const out = new Map();
      for (const k of keyOrKeys) {
        if (this._data.has(k)) out.set(k, structuredClone(this._data.get(k)));
      }
      return out;
    }
    return this._data.has(keyOrKeys) ? structuredClone(this._data.get(keyOrKeys)) : undefined;
  }

  async put(keyOrEntries, value) {
    if (typeof keyOrEntries === 'object' && keyOrEntries !== null) {
      for (const [k, v] of Object.entries(keyOrEntries)) {
        this._data.set(k, structuredClone(v));
      }
      return;
    }
    this._data.set(String(keyOrEntries), structuredClone(value));
  }

  async delete(keyOrKeys) {
    if (Array.isArray(keyOrKeys)) {
      let count = 0;
      for (const k of keyOrKeys) {
        if (this._data.delete(k)) count++;
      }
      return count;
    }
    return this._data.delete(keyOrKeys);
  }

  async deleteAll() {
    this._data.clear();
  }

  async list(opts = {}) {
    let keys = [...this._data.keys()].sort();
    if (opts.prefix) keys = keys.filter((k) => k.startsWith(opts.prefix));
    if (opts.start) keys = keys.filter((k) => k >= opts.start);
    if (opts.end) keys = keys.filter((k) => k < opts.end);
    if (opts.reverse) keys.reverse();
    if (typeof opts.limit === 'number') keys = keys.slice(0, opts.limit);
    const out = new Map();
    for (const k of keys) out.set(k, structuredClone(this._data.get(k)));
    return out;
  }

  async getAlarm() {
    return this._alarmMs;
  }

  async setAlarm(scheduledTime) {
    const ms = scheduledTime instanceof Date ? scheduledTime.getTime() : Number(scheduledTime);
    if (this._alarmTimer) {
      clearTimeout(this._alarmTimer);
      this._alarmTimer = null;
    }
    this._alarmMs = ms;
    const delay = Math.max(5, ms - Date.now());
    this._alarmTimer = setTimeout(async () => {
      this._alarmTimer = null;
      this._alarmMs = null;
      try {
        await this._onAlarmFire();
      } catch (err) {
        console.error('[DO alarm error]', err);
      }
    }, delay);
  }

  async deleteAlarm() {
    if (this._alarmTimer) {
      clearTimeout(this._alarmTimer);
      this._alarmTimer = null;
    }
    this._alarmMs = null;
  }
}

class DurableObjectStateShim {
  constructor(id) {
    this.id = id;
    this._instance = null;
    this._gate = Promise.resolve();
    this.storage = new DurableObjectStorageShim(async () => {
      if (this._instance && typeof this._instance.alarm === 'function') {
        await this._instance.alarm();
      }
    });
  }

  setAlarm(ms) {
    return this.storage.setAlarm(ms);
  }

  getAlarm() {
    return this.storage.getAlarm();
  }

  waitUntil(promise) {
    Promise.resolve(promise).catch((err) => console.error('[DO waitUntil error]', err));
  }

  async blockConcurrencyWhile(fn) {
    const next = this._gate.then(() => fn());
    this._gate = next.catch(() => {});
    return next;
  }
}

class DurableObjectNamespaceShim {
  constructor(DOClass, getEnv) {
    this._DOClass = DOClass;
    this._getEnv = getEnv;
    this._instances = new Map();
  }

  idFromName(name) {
    const hash = crypto.createHash('sha256').update(String(name)).digest('hex').slice(0, 32);
    return {
      name: String(name),
      toString: () => `name:${name}:${hash}`,
      equals: (other) => other?.toString() === `name:${name}:${hash}`,
    };
  }

  newUniqueId() {
    const hex = crypto.randomBytes(16).toString('hex');
    return {
      toString: () => `uid:${hex}`,
      equals: (other) => other?.toString() === `uid:${hex}`,
    };
  }

  idFromString(str) {
    const s = String(str);
    return {
      toString: () => s,
      equals: (other) => other?.toString() === s,
    };
  }

  _ensureInstance(id) {
    const key = id.toString();
    let entry = this._instances.get(key);
    if (!entry) {
      const state = new DurableObjectStateShim(id);
      const instance = new this._DOClass(state, this._getEnv());
      state._instance = instance;
      entry = { state, instance };
      this._instances.set(key, entry);
    }
    return entry.instance;
  }

  get(id, _opts) {
    const instance = this._ensureInstance(id);
    return {
      id,
      fetch: async (input, init) => {
        const req = input instanceof Request && !init ? input : new Request(input, init);
        return instance.fetch(req);
      },
    };
  }

  disposeAll() {
    for (const { state } of this._instances.values()) {
      void state.storage.deleteAlarm();
    }
    this._instances.clear();
  }
}

// ---------------- Static SPA File Serving ----------------
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

const DIST_CLIENT_DIR = path.join(PROJECT_ROOT, 'dist', 'client');
const PUBLIC_FALLBACK_DIR = path.join(PROJECT_ROOT, 'client', 'public');

function resolveSafeStaticFile(baseDir, urlPathname) {
  const decoded = decodeURIComponent(urlPathname);
  const rel = decoded.replace(/^\/+/, '');
  const candidate = path.resolve(baseDir, rel);
  if (!candidate.startsWith(path.resolve(baseDir))) return null;
  try {
    const st = fs.statSync(candidate);
    if (st.isFile()) return candidate;
  } catch {
    /* not found */
  }
  return null;
}

function tryServeStaticSpa(req, res, url) {
  if (serverMode === 'GAME_UNIT') return false;
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/internal' ||
    url.pathname.startsWith('/internal/') ||
    url.pathname.startsWith('/ws/')
  ) {
    return false;
  }

  const reqPath = url.pathname === '/' ? '/index.html' : url.pathname;
  let filePath = resolveSafeStaticFile(DIST_CLIENT_DIR, reqPath);
  if (!filePath && reqPath !== '/index.html') {
    filePath = resolveSafeStaticFile(PUBLIC_FALLBACK_DIR, reqPath);
  }

  const ext = path.extname(reqPath).toLowerCase();
  if (!filePath && (!ext || ext === '.html')) {
    const spaIndex = path.join(DIST_CLIENT_DIR, 'index.html');
    if (fs.existsSync(spaIndex)) filePath = spaIndex;
  }

  if (!filePath) return false;

  const finalExt = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[finalExt] ?? 'application/octet-stream';
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    'content-type': mime,
    'content-length': stat.size,
    'cache-control': finalExt === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  fs.createReadStream(filePath).pipe(res);
  return true;
}

// ---------------- Bundle Worker with esbuild (Multi-Process Safe) ----------------
function bundleWorker() {
  const cfShimPath = tmpPath(`cf_workers_shim_${process.pid}.mjs`);
  const pidBundlePath = tmpPath(`worker_bundle_${process.pid}.mjs`);
  const canonicalBundlePath = tmpPath('worker_bundle.mjs');
  const tmpCopyPath = tmpPath(`worker_bundle_${process.pid}.tmp.mjs`);

  fs.writeFileSync(
    cfShimPath,
    `export class DurableObject {\n  constructor(ctx, env) {\n    this.ctx = ctx;\n    this.env = env;\n  }\n}\n`,
    'utf8',
  );
  runEsbuild(
    [
      'worker/index.ts',
      '--bundle',
      '--format=esm',
      '--platform=neutral',
      '--main-fields=module,main',
      // esbuild takes the path with forward slashes on every OS
      `--alias:cloudflare:workers=${cfShimPath.split(path.sep).join('/')}`,
      `--outfile=${pidBundlePath}`,
    ],
    { cwd: PROJECT_ROOT, stdio: 'pipe' },
    PROJECT_ROOT,
  );

  try {
    fs.copyFileSync(pidBundlePath, tmpCopyPath);
    fs.renameSync(tmpCopyPath, canonicalBundlePath);
  } catch {
    /* ignore concurrent rename race on canonical path */
  }
  try {
    fs.unlinkSync(cfShimPath);
  } catch {
    /* ignore */
  }
  return pidBundlePath;
}

function nodeHeadersToFetchHeaders(rawHeaders) {
  const h = new Headers();
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) {
      for (const item of v) h.append(k, item);
    } else {
      h.set(k, v);
    }
  }
  return h;
}

function attachCfProps(fetchReq, nodeReq) {
  const countryHdr = nodeReq.headers['cf-ipcountry'];
  const country = typeof countryHdr === 'string' && countryHdr ? countryHdr : 'SG';
  Object.defineProperty(fetchReq, 'cf', {
    value: {
      country,
      continent: 'AS',
      colo: 'SIN',
      latitude: '1.290270',
      longitude: '103.851959',
    },
    enumerable: true,
    configurable: true,
  });
  return fetchReq;
}

async function readNodeBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

// ---------------- Bootstrap Server ----------------
async function main() {
  const pidBundlePath = bundleWorker();
  let workerMod;
  try {
    workerMod = await import(`${pathToFileURL(pidBundlePath).href}?t=${Date.now()}`);
  } finally {
    try {
      fs.unlinkSync(pidBundlePath);
    } catch {
      /* ignore */
    }
  }
  const workerDefault = workerMod.default;
  const { MatchmakerDO, GlobalMatchDO, RoomDO } = workerMod;

  let d1 = undefined;
  if (!noDb) {
    const initSqlPath = path.join(PROJECT_ROOT, 'migrations', '0001_init.sql');
    d1 = new D1DatabaseShim(dbPath, initSqlPath);
    await d1.waitReady();
  }

  const resolvedPublicUrl = publicUrl || `http://127.0.0.1:${port}`;

  /** @type {any} */
  const env = {
    DB: d1,
    GAME_SECRET: gameSecret,
    CLUSTER_SECRET: clusterSecret || undefined,
    SERVER_MODE: serverMode,
    PUBLIC_URL: resolvedPublicUrl,
    MASTER_PUBLIC_URL: masterUrl || undefined,
    GAME_UNIT_URLS: gameUnitUrls || undefined,
    REGION: region || undefined,
    ENVIRONMENT: 'dev',
    ALLOWED_ORIGINS: '*',
    // Speed factor of the AI seats (1 = human-like pace, 0.2 = five times faster). Tests set it.
    AI_PACE: process.env.AI_PACE || undefined,
    // What the item mode hands out, one after the other ('-' is chance), so that each item can be seen in a match. Tests set it.
    ITEM_DRAWS: process.env.ITEM_DRAWS || undefined,
    MATCHMAKER: null,
    GLOBAL_MATCH: null,
    ROOM: null,
  };
  env.MATCHMAKER = new DurableObjectNamespaceShim(MatchmakerDO, () => env);
  env.GLOBAL_MATCH = new DurableObjectNamespaceShim(GlobalMatchDO, () => env);
  env.ROOM = new DurableObjectNamespaceShim(RoomDO, () => env);

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host || `127.0.0.1:${port}`;
      const url = new URL(req.url || '/', `http://${host}`);

      if (tryServeStaticSpa(req, res, url)) {
        return;
      }

      const headers = nodeHeadersToFetchHeaders(req.headers);
      if (!headers.has('cf-connecting-ip')) {
        headers.set('cf-connecting-ip', req.socket.remoteAddress || '127.0.0.1');
      }

      const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
      const bodyBuf = hasBody ? await readNodeBody(req) : undefined;
      const fetchReq = attachCfProps(
        new Request(url.toString(), {
          method: req.method || 'GET',
          headers,
          body: bodyBuf && bodyBuf.length > 0 ? bodyBuf : undefined,
        }),
        req,
      );

      const cfRes = await workerDefault.fetch(fetchReq, env);
      const outHeaders = {};
      cfRes.headers.forEach((v, k) => {
        outHeaders[k] = v;
      });
      const arrBuf = await cfRes.arrayBuffer();
      const outBuf = Buffer.from(arrBuf);
      if (!outHeaders['content-length'] && req.method !== 'HEAD' && cfRes.status !== 204) {
        outHeaders['content-length'] = String(outBuf.length);
      }
      res.writeHead(cfRes.status, outHeaders);
      res.end(req.method === 'HEAD' ? undefined : outBuf);
    } catch (err) {
      console.error('[HTTP handler error]', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
      }
      res.end(JSON.stringify({ error: 'local_server_internal_error' }));
    }
  });

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    try {
      const host = req.headers.host || `127.0.0.1:${port}`;
      const url = new URL(req.url || '/', `http://${host}`);
      const secKey = req.headers['sec-websocket-key'];
      if (!secKey || typeof secKey !== 'string') {
        socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const headers = nodeHeadersToFetchHeaders(req.headers);
      headers.set('upgrade', 'websocket');
      if (!headers.has('cf-connecting-ip')) {
        headers.set('cf-connecting-ip', req.socket.remoteAddress || '127.0.0.1');
      }

      const fetchReq = attachCfProps(
        new Request(url.toString(), {
          method: 'GET',
          headers,
        }),
        req,
      );

      const cfRes = await workerDefault.fetch(fetchReq, env);
      if (cfRes.status === 101 && cfRes.webSocket) {
        bridgeTcpSocketToCfWebSocket(socket, head, cfRes.webSocket, secKey);
        return;
      }

      const text = await cfRes.text().catch(() => '');
      const bodyBuf = Buffer.from(text, 'utf8');
      socket.write(
        `HTTP/1.1 ${cfRes.status} Upgrade Rejected\r\n` +
          'Content-Type: text/plain; charset=utf-8\r\n' +
          `Content-Length: ${bodyBuf.length}\r\n` +
          'Connection: close\r\n\r\n',
      );
      socket.write(bodyBuf);
      socket.end();
    } catch (err) {
      console.error('[WS upgrade error]', err);
      try {
        socket.write('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n');
        socket.destroy();
      } catch {
        /* ignore */
      }
    }
  });

  const shutdown = () => {
    env.MATCHMAKER.disposeAll();
    env.GLOBAL_MATCH.disposeAll();
    env.ROOM.disposeAll();
    if (d1) d1.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 300).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(port, '127.0.0.1', () => {
    console.log(`READY http://127.0.0.1:${port} [mode=${serverMode}${noDb ? ', no-db' : ''}]`);
  });
}

main().catch((err) => {
  console.error('Fatal error starting e2e_local_server:', err);
  process.exit(1);
});
