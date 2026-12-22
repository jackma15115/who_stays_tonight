#!/usr/bin/env node
/**
 * End-to-End & Behavioral Verification for:
 *   1. 4-Difficulty Semi-Random AI Psychological Behavior Tree (Monte Carlo tell distribution)
 *   2. Cloudflare Workers RoomDO Real-Time Pose Frame-Sync (`t: 'pose'`) & AI Gaze Counter-Stare
 *   3. Golang `go-server` Room Real-Time Pose Frame-Sync (`t: 'pose'`) & AI Gaze Counter-Stare
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { GO_SERVER_BINARY, runEsbuild, tmpPath } from './platform_support.mjs';

// The AI seats think like people (ten seconds and more before they lay cards). Tests do not wait
// for that: the servers started here run the bots five times faster, unless AI_PACE says otherwise.
process.env.AI_PACE ??= '0.2';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const p = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
}

class MiniWs {
  constructor(url) {
    this.url = url;
    this.messages = [];
    this.waiters = [];
    this.socket = null;
    this.buf = Buffer.alloc(0);
  }
  connect() {
    const u = new URL(this.url);
    const port = Number(u.port || 80);
    const key = crypto.randomBytes(16).toString('base64');
    return new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: u.hostname, port }, () => {
        sock.write(
          `GET ${u.pathname}${u.search} HTTP/1.1\r\n` +
            `Host: ${u.host}\r\n` +
            `Upgrade: websocket\r\n` +
            `Connection: Upgrade\r\n` +
            `Sec-WebSocket-Key: ${key}\r\n` +
            `Sec-WebSocket-Version: 13\r\n\r\n`,
        );
      });
      this.socket = sock;
      let upgraded = false;
      sock.on('data', (chunk) => {
        this.buf = Buffer.concat([this.buf, chunk]);
        if (!upgraded) {
          const idx = this.buf.indexOf('\r\n\r\n');
          if (idx === -1) return;
          const hdr = this.buf.subarray(0, idx).toString('utf8');
          if (!hdr.startsWith('HTTP/1.1 101')) {
            reject(new Error(`WS upgrade failed: ${hdr.split('\r\n')[0]}`));
            return;
          }
          upgraded = true;
          this.buf = this.buf.subarray(idx + 4);
          resolve(this);
        }
        this._drainFrames();
      });
      sock.on('error', reject);
    });
  }
  _drainFrames() {
    while (this.buf.length >= 2) {
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        len = Number(this.buf.readBigUInt64BE(2));
        off = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (this.buf.length < off + maskLen + len) return;
      let payload = this.buf.subarray(off + maskLen, off + maskLen + len);
      if (masked) {
        const mask = this.buf.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = this.buf.subarray(off + maskLen + len);
      if (opcode === 0x1) {
        try {
          const msg = JSON.parse(payload.toString('utf8'));
          this.messages.push(msg);
          for (let i = this.waiters.length - 1; i >= 0; i--) {
            if (this.waiters[i].pred(msg)) {
              const w = this.waiters.splice(i, 1)[0];
              clearTimeout(w.timer);
              w.resolve(msg);
            }
          }
        } catch {
          /* ignore */
        }
      }
    }
  }
  sendJson(obj) {
    const data = Buffer.from(JSON.stringify(obj), 'utf8');
    const mask = crypto.randomBytes(4);
    let hdr;
    if (data.length < 126) {
      hdr = Buffer.from([0x81, 0x80 | data.length]);
    } else {
      hdr = Buffer.alloc(4);
      hdr[0] = 0x81;
      hdr[1] = 0x80 | 126;
      hdr.writeUInt16BE(data.length, 2);
    }
    const masked = Buffer.alloc(data.length);
    for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ mask[i & 3];
    this.socket.write(Buffer.concat([hdr, mask, masked]));
  }
  waitFor(pred, timeoutMs = 6000, label = 'ws msg') {
    for (const m of this.messages) {
      if (pred(m)) return Promise.resolve(m);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${label}`)), timeoutMs);
      this.waiters.push({ pred, resolve, timer });
    });
  }
  close() {
    try {
      this.socket?.destroy();
    } catch {
      /* ignore */
    }
  }
}

async function verifyBehaviorTreeMonteCarlo() {
  const tmpBundle = tmpPath(`pose_bt_test_${process.pid}.mjs`);
  runEsbuild(
    ['shared/poseBehaviorTree.ts', '--bundle', '--format=esm', '--platform=node', `--outfile=${tmpBundle}`],
    { cwd: ROOT },
    ROOT,
  );
  const btMod = await import(pathToFileURL(tmpBundle).href);
  fs.rmSync(tmpBundle, { force: true });

  const { evaluateBotPoseBT } = btMod;
  assert.equal(typeof evaluateBotPoseBT, 'function', 'evaluateBotPoseBT must be exported');

  const N = 400;
  // 1. Lv.1 Intern (difficulty=0): leaks guilty look-away on bluffs vs eager nod on truth
  let internBluffAvert = 0;
  let internTruthLockNod = 0;
  for (let i = 0; i < N; i++) {
    const pLie = evaluateBotPoseBT({
      botSeat: 1,
      difficulty: 0,
      event: 'after_play',
      isBluff: true,
      hasTrapCard: false,
      targetSeat: 2,
      dangerRatio: 0.3,
    });
    if (pLie.lookAtSeat === null && (pLie.gesture === 'shake' || pLie.gesture === 'shrug' || pLie.pitch < -0.15)) {
      internBluffAvert++;
    }
    const pTruth = evaluateBotPoseBT({
      botSeat: 1,
      difficulty: 0,
      event: 'after_play',
      isBluff: false,
      hasTrapCard: false,
      targetSeat: 2,
      dangerRatio: 0.1,
    });
    if (pTruth.lookAtSeat === 2 && pTruth.gesture === 'nod') {
      internTruthLockNod++;
    }
  }
  assert.ok(internBluffAvert / N >= 0.68, `Lv.1 Intern bluff tell rate too low: ${internBluffAvert}/${N}`);
  assert.ok(internTruthLockNod / N >= 0.65, `Lv.1 Intern truth nod rate too low: ${internTruthLockNod}/${N}`);

  // 2. Lv.3 Blame Shark (difficulty=2): fakes guilty tell on DEVIL trap, intimidates with forward stare otherwise
  let sharkTrapFakeGuilt = 0;
  let sharkStarePressure = 0;
  for (let i = 0; i < N; i++) {
    const pTrap = evaluateBotPoseBT({
      botSeat: 2,
      difficulty: 2,
      event: 'after_play',
      isBluff: false,
      hasTrapCard: true,
      targetSeat: 3,
      dangerRatio: 0.2,
    });
    if (pTrap.lookAtSeat === null || pTrap.gesture === 'shake' || pTrap.gesture === 'shrug') {
      sharkTrapFakeGuilt++;
    }
    const pNormal = evaluateBotPoseBT({
      botSeat: 2,
      difficulty: 2,
      event: 'after_play',
      isBluff: true,
      hasTrapCard: false,
      targetSeat: 3,
      dangerRatio: 0.2,
    });
    if (pNormal.gesture === 'stare' && pNormal.lean >= 0.25 && pNormal.lookAtSeat === 3) {
      sharkStarePressure++;
    }
  }
  assert.ok(sharkTrapFakeGuilt / N >= 0.5, `Lv.3 Shark trap reverse-tell rate too low: ${sharkTrapFakeGuilt}/${N}`);
  assert.ok(sharkStarePressure / N >= 0.45, `Lv.3 Shark stare intimidation rate too low: ${sharkStarePressure}/${N}`);

  // 3. Lv.4 VP (difficulty=3): counter-stares immediately when stared_at by human
  let vpCounterStares = 0;
  for (let i = 0; i < 100; i++) {
    const pCounter = evaluateBotPoseBT({
      botSeat: 3,
      difficulty: 3,
      event: 'stared_at',
      isBluff: true,
      hasTrapCard: false,
      targetSeat: 0,
      starerSeat: 0,
      dangerRatio: 0.5,
    });
    if (pCounter.lookAtSeat === 0 && pCounter.lean >= 0.3) {
      vpCounterStares++;
    }
  }
  assert.ok(vpCounterStares >= 85, `Lv.4 VP dominance counter-stare rate too low: ${vpCounterStares}/100`);

  console.log(
    `  [PASS] 4-Difficulty Semi-Random AI Behavior Tree Monte Carlo: ` +
      `Lv.1 bluffLeak=${((internBluffAvert / N) * 100).toFixed(1)}% / truthNod=${((internTruthLockNod / N) * 100).toFixed(1)}%, ` +
      `Lv.3 devilBait=${((sharkTrapFakeGuilt / N) * 100).toFixed(1)}% / starePressure=${((sharkStarePressure / N) * 100).toFixed(1)}%, ` +
      `Lv.4 counterStare=${vpCounterStares}%`,
  );
}

async function verifyLiveServerPoseSync(label, cmd, args) {
  const proc = spawn(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${label} boot timeout`)), 10000);
      const rl = readline.createInterface({ input: proc.stdout });
      rl.on('line', (line) => {
        if (line.includes('READY') || line.includes('listening on')) {
          clearTimeout(t);
          resolve();
        }
      });
      proc.on('exit', (c) => reject(new Error(`${label} exited early (${c})`)));
    });

    const portArg = args[args.indexOf('--port') + 1];
    const baseUrl = `http://127.0.0.1:${portArg}`;

    const reg = await fetch(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: `pose_${crypto.randomBytes(2).toString('hex')}`, password: 'Password123!' }),
    }).then((r) => r.json());
    assert.ok(reg.token, `${label} register failed`);

    const solo = await fetch(`${baseUrl}/api/solo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${reg.token}` },
      body: JSON.stringify({ gameMode: 'devil', aiDifficulty: 3 }),
    }).then((r) => r.json());
    assert.ok(solo.wsUrl, `${label} /api/solo failed`);

    const ws = await new MiniWs(solo.wsUrl).connect();
    const initState = await ws.waitFor((m) => m.t === 'state', 5000, `${label} initial state`);
    const mySeat = initState.mySeat;
    const targetBot = initState.state.seats.find((s) => s.bot && s.alive && s.seat !== mySeat);
    assert.ok(targetBot, `${label} expected alive bot seat`);

    // Human locks Death Stare (`gesture: 'stare'`) onto Lv.4 VP bot (`lookAtSeat: targetBot.seat`)
    ws.sendJson({
      t: 'pose',
      yaw: 0.82,
      pitch: -0.08,
      lean: 0.38,
      gesture: 'stare',
      lookAtSeat: targetBot.seat,
    });

    const humanEcho = await ws.waitFor(
      (m) => m.t === 'pose' && m.seat === mySeat && m.gesture === 'stare' && m.lookAtSeat === targetBot.seat,
      4000,
      `${label} human pose relay`,
    );
    assert.equal(humanEcho.lookAtSeat, targetBot.seat);

    const botCounterPose = await ws.waitFor(
      (m) => m.t === 'pose' && m.seat === targetBot.seat && m.lookAtSeat === mySeat,
      5000,
      `${label} Lv.4 AI counter-stare pose reaction`,
    );
    assert.equal(botCounterPose.lookAtSeat, mySeat);

    ws.close();
    console.log(
      `  [PASS] ${label} Live WS Pose Sync & Lv.4 AI Gaze Reaction: ` +
        `Human(seat=${mySeat}) stared at Bot(seat=${targetBot.seat}) -> Bot snapped lookAtSeat=${botCounterPose.lookAtSeat}, gesture='${botCounterPose.gesture}', lean=${botCounterPose.lean}`,
    );
  } finally {
    proc.kill('SIGTERM');
  }
}

async function main() {
  console.log('=== Verifying Liar\'s Bar Pose Frame-Sync & 4-Difficulty AI Behavior Tree ===');
  await verifyBehaviorTreeMonteCarlo();

  const workerPort = await getFreePort();
  await verifyLiveServerPoseSync('Cloudflare Worker RoomDO', process.execPath, [
    path.join(ROOT, 'scripts', 'e2e_local_server.mjs'),
    '--port',
    String(workerPort),
    '--mode',
    'ALL_IN_ONE',
  ]);

  // The Go server is the one scripts/test_cluster_3modes_e2e.mjs builds; without it only the Worker is checked.
  const goBin = GO_SERVER_BINARY;
  if (!fs.existsSync(goBin)) {
    console.log(`  [SKIP] Golang Room Server: no Go server at ${goBin} (scripts/test_cluster_3modes_e2e.mjs builds it)`);
  } else {
    const goPort = await getFreePort();
    await verifyLiveServerPoseSync('Golang Room Server', goBin, [
      '--port',
      String(goPort),
      '--mode',
      'ALL_IN_ONE',
      '--db',
      ':memory:',
    ]);
  }

  console.log('=== ALL POSE FRAME-SYNC & AI PSYCHOLOGICAL BEHAVIOR TREE TESTS PASSED ===');
}

main().catch((err) => {
  console.error('[POSE SYNC E2E FAILED]', err);
  process.exit(1);
});
