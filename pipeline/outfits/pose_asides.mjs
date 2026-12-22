// Adds the head's asides to a poses file of pose_dump.mjs, for seat 2: at the moment of each aside where the head is turned
// furthest from how it sits at rest (against the chest), the pose is written as "aside_<name>". The poses already in the file
// are left as they are.
//   node pipeline/outfits/pose_asides.mjs <poses.json> [look_cards,slump,nod,...] [--intensity 0.9]
// The model and the stance come from the file. Uses the check page (port 5175), one browser.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2), opt = (n, f) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : f; };
const file = args[0], data = JSON.parse(fs.readFileSync(file, 'utf8'));
const asides = (args[1] && !args[1].startsWith('--') ? args[1] : 'look_cards,slump,nod,look_pile,look_phone,sigh,look_seat,shake_head,peek_neighbor').split(',');
const LENGTH = { look_cards: 1.6, slump: 2.6, nod: 1.1, look_pile: 1.4, look_phone: 1.6, sigh: 2.1, look_seat: 1.5, shake_head: 1.4, peek_neighbor: 1.9,
  avert_gaze: 1.6, gulp: 1.2, wipe_brow: 2, laugh: 1.4, lean_in: 2, lean_back: 2.2, stare: 2.4, smirk: 1.6, shrug: 1.4, sip_drink: 2.3, celebrate: 1.5 };
const intensity = Number(opt('intensity', 0.9)), model = data.model, stance = data.stance ?? {};
if (spawnSync('powershell', ['-NoProfile', '-File', 'captures/wip/faces/dec22/slot.ps1']).status) throw new Error('no browser place');
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => console.log('pageerror', String(e)));
  await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&cast=${model},${model},${model},${model}`);
  await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
  const found = await page.evaluate(([stance, asides, LENGTH, intensity]) => {
    const s = window.__stage;
    s.pause(true);
    if (Object.keys(stance).length) s.puppets.forEach((puppet) => puppet.setStance(stance));
    s.advance(3);
    const M = s.puppets[0].character.root.matrixWorld.constructor;
    const round = (m) => m.toArray().map((v) => Math.round(v * 1e6) / 1e6);
    const restOf = new Map(), k = 2, ch = s.puppets[k].character;
    const rest = (bone, inv) => {  // as pose_dump.mjs: a bone's rest place in the seat's space
      const known = restOf.get(bone);
      if (known) return known;
      const kept = ch.rest.get(bone.name);
      const local = new M().compose(kept.position, kept.quaternion, bone.scale);
      const above = bone.parent.isBone ? rest(bone.parent, inv) : new M().multiplyMatrices(inv, bone.parent.matrixWorld);
      const world = new M().multiplyMatrices(above, local);
      restOf.set(bone, world);
      return world;
    };
    const grab = () => {
      ch.root.updateMatrixWorld(true);
      const inv = ch.root.matrixWorld.clone().invert();
      const body = ch.meshes.find((m) => m.name === 'Body');
      const pose = {};
      for (const bone of body.skeleton.bones) pose[bone.name] = round(new M().multiplyMatrices(inv, bone.matrixWorld).multiply(rest(bone, inv).clone().invert()));
      return pose;
    };
    const Q = ch.root.quaternion.constructor;
    const rel = () => { ch.root.updateMatrixWorld(true); return ch.bone('spine_03').getWorldQuaternion(new Q()).invert().multiply(ch.bone('head').getWorldQuaternion(new Q())); };
    const home = rel(), out = {}, report = {};
    for (const name of asides) {
      s.aside(k, name, { intensity, target: name === 'peek_neighbor' ? 3 : 0 });
      let best = { a: -1 };
      for (let t = 0; t < LENGTH[name]; t += 1 / 30) {
        s.advance(1 / 30);
        const now = rel(), turn = home.clone().invert().multiply(now), a = 2 * Math.acos(Math.min(1, Math.abs(turn.w))) * 180 / Math.PI;
        if (a > best.a) best = { a, t, pose: grab() };
      }
      out[`aside_${name}`] = best.pose;
      report[name] = { degrees: +best.a.toFixed(1), at: +best.t.toFixed(2) };
      s.advance(2.5);
    }
    return { out, report };
  }, [stance, asides, LENGTH, intensity]);
  Object.assign(data.seats['2'].poses, found.out);
  fs.writeFileSync(file, JSON.stringify(data));
  console.log(file, 'seat 2 asides added:', JSON.stringify(found.report));
} finally { await browser.close(); }
