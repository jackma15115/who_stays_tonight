// The game's poses as meshes, for checking long hair against them (pose_check.py reads the file):
//   node pipeline/hair/tools/pose_export.mjs <out.bin> <model folder id[:outfit]> [legs: together|apart|crossed] [seat: 2]
// Opens the stage on the shared dev server with the model in all four seats and writes, for a run of moments through rest,
// play, slam and phone, every mesh of one sitter as skinned, and the bones the hair hangs on. A JSON header (its length
// first, uint32) names the parts; the rest is float32 positions per moment and uint32 triangles per mesh.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { launchChrome } from '../../../scripts/capture/chrome.mjs';

const [out, who, legs = 'together', seat = '2'] = process.argv.slice(2);
const [model, dress] = who.split(':'); // <folder>:<outfit> for an outfit built beside its character
const MOMENTS = { rest: [0], play: [0.3, 0.55, 0.75, 1.0, 1.4, 1.9], slam: [0.12, 0.25, 0.4, 0.7, 1.1], phone: [0.4, 0.9, 1.6, 2.6, 3.6] };
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
let result;
for (let attempt = 0; !result; attempt += 1) {
  try {
    await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&nohud&cast=${model},${model},${model},${model}&legs=${legs}`);
    await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 60000 });
    if (dress) await page.evaluate((name) => Promise.all(window.__stage.puppets.map((puppet) => puppet.character.wear(name))), dress);
    result = await page.evaluate(({ MOMENTS, seat }) => {
      const s = window.__stage;
      s.pause(true);
      s.advance(3);
      const c = s.puppets[seat].character;
      const slotOf = new Map();
      for (const [slot, meshes] of c.partMeshes ?? []) for (const mesh of meshes) slotOf.set(mesh, slot);
      const meshes = c.meshes.filter((m) => m.isSkinnedMesh && m.geometry.index);
      const encode = (array) => {
        const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
        let text = '';
        for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
        return btoa(text);
      };
      const head = { meshes: meshes.map((m) => ({ name: m.name, slot: slotOf.get(m) ?? 'body', material: m.material?.name ?? '', points: m.geometry.attributes.position.count, indices: m.geometry.index.count })), moments: [] };
      const blobs = [encode(Uint32Array.from(meshes.flatMap((m) => Array.from(m.geometry.index.array))))];
      const v = meshes[0].position.clone();
      const snap = (state, time) => {
        c.root.updateMatrixWorld(true);
        const bones = {};
        for (const name of ['head', 'neck_01', 'spine_03', 'upperarm_l', 'upperarm_r']) bones[name] = c.bones.get(name).matrixWorld.toArray();
        head.moments.push({ state, time, bones });
        const all = new Float32Array(3 * meshes.reduce((sum, m) => sum + m.geometry.attributes.position.count, 0));
        let k = 0;
        for (const m of meshes) {
          m.skeleton.update();
          for (let i = 0; i < m.geometry.attributes.position.count; i += 1) {
            m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld);
            all[k++] = v.x; all[k++] = v.y; all[k++] = v.z;
          }
        }
        blobs.push(encode(all));
      };
      for (const [state, times] of Object.entries(MOMENTS)) {
        let now = 0;
        if (state !== 'rest') for (let k = 0; k < 4; k += 1) s.act(k, state);
        for (const time of times) {
          s.advance(time - now);
          now = time;
          snap(state, time);
        }
        for (let k = 0; k < 4; k += 1) s.act(k, 'rest');
        s.advance(3);
      }
      return { head, blobs };
    }, { MOMENTS, seat: Number(seat) });
  } catch (error) {
    if (attempt >= 5) throw error;
    await page.waitForTimeout(8000);
  }
}
await browser.close();
const chairs = JSON.parse(fs.readFileSync('client/public/models/room/room.json', 'utf8')).chairs.filter((box) => box.name.startsWith(`chair${seat}:`));
const text = Buffer.from(JSON.stringify({ ...result.head, model, seat: Number(seat), chairs }));
const length = Buffer.alloc(4);
length.writeUInt32LE(text.length);
fs.writeFileSync(out, Buffer.concat([length, text, ...result.blobs.map((b) => Buffer.from(b, 'base64'))]));
console.log(out, result.head.moments.length, 'moments', result.head.meshes.map((m) => `${m.slot}:${m.material || m.name}:${m.points}`).join(' '));
