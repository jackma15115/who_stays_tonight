// Reads the poses the game really puts a character in, so that Blender can shape and check outfit pieces in them.
//   node pipeline/outfits/pose_dump.mjs <out.json> <model folder id> [leg pose: apart|together|crossed|-] [stance json]
// Opens the stage on the shared dev server (port 5173, never started or stopped here) with the same model in every seat,
// and writes for seat 0 (the player's own) and seat 2 (across the table):
//   rest            sitting, cards in hand
//   play / slam / phone   the moments of each gesture where a hand is furthest from where it rests (two per gesture at most)
// Each pose is, per bone, the matrix that carries a vertex bound to that bone from the model's rest pose to where the
// game draws it, in the seat's own space (x to the sitter's right as seen from the front, y up, z the way they face;
// column-major, metres). The file also holds what the seat sees: the table top, the chair's solids, the floor, and
// where the eyes of all four sitters are.
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { stanceOf } from './stances.mjs';

const [out, model, legs = '-', stanceJson = '{}'] = process.argv.slice(2);
// knees apart as wide as this character likes them (the women's sets were made with the plain stance and fit it)
const stance = { ...(legs === 'apart' ? stanceOf(model) : {}), ...JSON.parse(stanceJson), ...(legs !== '-' ? { pose: legs } : {}) };
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
await page.goto(`${process.env.STAGE_URL ?? 'http://localhost:5175'}/?stage&cast=${model},${model},${model},${model}`);
await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
const result = await page.evaluate((stance) => {
  const s = window.__stage;
  s.pause(true);
  if (Object.keys(stance).length) s.puppets.forEach((puppet) => puppet.setStance(stance));
  s.advance(3);
  const M = s.puppets[0].character.root.matrixWorld.constructor;
  const round = (m) => m.toArray().map((v) => Math.round(v * 1e6) / 1e6);
  // A bone's rest place in the seat's space, from the rest transforms the character keeps (the web build stores vertices
  // squeezed into a unit box and folds the way back into the inverse bind matrices, so those cannot be used as they are).
  const restOf = s.puppets.map(() => new Map());
  const rest = (k, bone, inv) => {
    const known = restOf[k].get(bone);
    if (known) return known;
    const ch = s.puppets[k].character;
    const kept = ch.rest.get(bone.name);
    const local = new M().compose(kept.position, kept.quaternion, bone.scale);
    const above = bone.parent.isBone ? rest(k, bone.parent, inv) : new M().multiplyMatrices(inv, bone.parent.matrixWorld);
    const world = new M().multiplyMatrices(above, local);
    restOf[k].set(bone, world);
    return world;
  };
  const grab = (k) => {
    const ch = s.puppets[k].character;
    ch.root.updateMatrixWorld(true);
    const inv = ch.root.matrixWorld.clone().invert();
    const body = ch.meshes.find((m) => m.name === 'Body');
    const pose = {};
    for (const bone of body.skeleton.bones) {
      pose[bone.name] = round(new M().multiplyMatrices(inv, bone.matrixWorld).multiply(rest(k, bone, inv).clone().invert()));
    }
    return pose;
  };
  const hand = (k, side) => {
    const ch = s.puppets[k].character;
    return ch.bones.get(`hand_${side}`).getWorldPosition(new ch.root.position.constructor()).applyMatrix4(ch.root.matrixWorld.clone().invert()).toArray();
  };
  const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const seats = {};
  for (const k of [0, 2]) {
    const poses = { rest: grab(k) };
    const home = { l: hand(k, 'l'), r: hand(k, 'r') };
    const moves = {};
    for (const [action, seconds] of [['play', 4], ['slam', 3.5], ['phone', 7]]) {
      s.act(k, action);
      const best = { l: { d: 0 }, r: { d: 0 } };
      const high = { l: { h: 0 }, r: { h: 0 } };
      const fore = { l: { f: 0 }, r: { f: 0 } };
      for (let t = 0; t < seconds; t += 1 / 30) {
        s.advance(1 / 30);
        let pose = null;
        for (const side of ['l', 'r']) {
          const at = hand(k, side);
          const d = far(at, home[side]);
          if (d > best[side].d) best[side] = { d, t, pose: (pose ??= grab(k)) };
          if (at[1] - home[side][1] > high[side].h) high[side] = { h: at[1] - home[side][1], t, pose: (pose ??= grab(k)) };
          if (at[2] - home[side][2] > fore[side].f) fore[side] = { f: at[2] - home[side][2], t, pose: (pose ??= grab(k)) };
        }
      }
      // the hand that travels furthest gives the gesture's far point; also kept: the moment a hand is highest, and the
      // other hand's own far point, when they are other moments and the hand really moves
      const [first, second] = best.r.d >= best.l.d ? ['r', 'l'] : ['l', 'r'];
      if (best[first].pose) poses[action] = best[first].pose;
      if (high[first].pose && high[first].h > 0.08 && Math.abs(high[first].t - best[first].t) > 0.25) poses[`${action}_up`] = high[first].pose;
      if (fore[first].pose && fore[first].f > 0.08 && Math.abs(fore[first].t - best[first].t) > 0.25 && Math.abs(fore[first].t - (high[first].t ?? -9)) > 0.25) poses[`${action}_reach`] = fore[first].pose;
      if (best[second].pose && best[second].d > 0.08 && Math.abs(best[second].t - best[first].t) > 0.25) poses[`${action}_2`] = best[second].pose;
      moves[action] = { hand: first, metres: +best[first].d.toFixed(3), at: +(best[first].t ?? 0).toFixed(2), up: +high[first].h.toFixed(3), upAt: +(high[first].t ?? 0).toFixed(2), reach: +fore[first].f.toFixed(3), reachAt: +(fore[first].t ?? 0).toFixed(2), other: +best[second].d.toFixed(3) };
      s.act(k, 'rest');
      s.advance(2.5);
    }
    const ch = s.puppets[k].character;
    const inv = ch.root.matrixWorld.clone().invert();
    const V = ch.root.position.constructor;
    const local = (p) => new V(...p).applyMatrix4(inv).toArray().map((v) => Math.round(v * 1e4) / 1e4);
    const eyes = s.puppets.map((puppet) => local(puppet.eyePosition(new V()).toArray()));
    const solids = s.solids().filter((solid) => solid.name.startsWith(`chair${k} `) || solid.name.startsWith(`chair${k}:`) || !/^chair\d/.test(solid.name)).map((solid) => ({ name: solid.name, centre: local(solid.centre), half: solid.half, turn: solid.turn ?? 0, pitch: solid.pitch ?? 0 }));
    seats[k] = { poses, moves, eyes, solids, table: { centre: local([0, 0.74, 0]), radius: 0.56, top: 0.74 }, legs: ch && s.puppets[k].legState() };
  }
  return { seats, height: s.puppets[0].character.height };
}, stance);
await browser.close();
fs.writeFileSync(out, JSON.stringify({ model, stance, ...result }));
const count = Object.fromEntries(Object.entries(result.seats).map(([k, seat]) => [k, Object.keys(seat.poses)]));
console.log('wrote', out, JSON.stringify(count), JSON.stringify(result.seats[2].moves));
