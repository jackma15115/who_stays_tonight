// Try many settings of the fan grip in one page and print, for each, what matters:
//   hits (deepest clipping of any seat, mm), thumb state (most base opening, turn, fold over the seats),
//   pad (how far off its pad the thumb lies, degrees, worst seat), base/tilt (seat 1),
//   and for the first-person seat: how squarely the palm faces the player's eye (1 = open palm to the eye, 0 = edge on),
//   and the share of the palm and of the fingers hidden behind the cards from that eye.
//   node scripts/capture/_sweep.mjs --grid 'roll=0.5,0.8;reach=0.092,0.08' [--base json] [--cast a,b,c,d]
// Keys: fan shape fields; t0,t1 = tilt range; b1,b2 = bend; F.<key> = FAN constant; A0,A1 = FAN.anchor; G.<key> = GRIP constant.
import { chromium } from 'playwright-core';
import { launchChrome } from './chrome.mjs';
const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(`--${name}`); return at >= 0 ? args[at + 1] : fallback; };
const cast = option('cast', 'lao_zhou,vivian,a_jie,wang_jie');
const base = JSON.parse(option('base', '{}'));
const axes = option('grid', '').split(';').filter(Boolean).map((part) => { const [key, values] = part.split('='); return { key, values: values.split(',').map(Number) }; });
let combos = [{}];
for (const axis of axes) combos = combos.flatMap((combo) => axis.values.map((value) => ({ ...combo, [axis.key]: value })));
const browser = await launchChrome({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-unsafe-swiftshader'] }).catch(() => launchChrome({ headless: true }));
let out = null;
for (let tries = 0; tries < 5 && !out; tries += 1) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  try {
    await page.goto(`http://localhost:5173/?stage${process.env.HUD ? '' : '&nohud'}&cast=${cast}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__stage && window.__stage.frames() > 30, null, { timeout: 90000 });
    out = await page.evaluate(({ base, combos }) => {
      const s = window.__stage;
      const lines = [];
      s.advance(1.2);
      const start = s.tune({});
      const fan0 = JSON.parse(JSON.stringify(start.GRIPS.fan));
      const FAN0 = JSON.parse(JSON.stringify(start.FAN));
      const GRIP0 = JSON.parse(JSON.stringify(start.GRIP));
      const V = s.puppets[0].grip.l.position.constructor;
      for (const combo of combos) {
        const fan = { ...fan0, tilt: [...fan0.tilt], bend: [...fan0.bend], ...(base.shapes?.fan ?? {}) };
        const FAN = { ...FAN0, anchor: [...FAN0.anchor], ...(base.fan ?? {}) };
        const GRIP = { ...GRIP0, ...(base.grip ?? {}) };
        for (const [key, value] of Object.entries(combo)) {
          if (key === 't0') fan.tilt[0] = value; else if (key === 't1') fan.tilt[1] = value;
          else if (key === 'b1') fan.bend[1] = value; else if (key === 'b2') fan.bend[2] = value;
          else if (key === 'A0') FAN.anchor[0] = value; else if (key === 'A1') FAN.anchor[1] = value;
          else if (key.startsWith('F.')) FAN[key.slice(2)] = value; else if (key.startsWith('G.')) GRIP[key.slice(2)] = value;
          else fan[key] = value;
        }
        for (let k = 0; k < 4; k += 1) s.act(k, 'lower');
        s.advance(1.3);
        s.tune({ shapes: { fan }, fan: FAN, grip: GRIP });
        for (let k = 0; k < 4; k += 1) s.act(k, 'raise');
        s.advance(2.2);
        const hits = s.clip().filter((hit) => hit.target.startsWith('cards'));
        const states = s.puppets.map((p) => p.contactState('l'));
        const pads = s.puppets.map((p) => { const e = p.thumbs.l.joints[2].bone.matrixWorld.elements; const pad = new V(e[8], e[9], e[10]).normalize(); const along = new V(e[4], e[5], e[6]).normalize(); const n = new V(0, 0, 1).applyQuaternion(p.grip.l.quaternion); const flat = pad.clone().addScaledVector(along, -pad.dot(along)).normalize(); const into = n.clone().negate().addScaledVector(along, n.dot(along)).normalize(); return Math.acos(Math.max(-1, Math.min(1, flat.dot(into)))) * 57.3; });
        // the first-person hand from the player's eye
        const p = s.puppets[0];
        const eye = new V().fromArray(s.eye());
        const cards = s.fans[0].cards.map((card) => card.matrixWorld.clone().invert());
        const hidden = (point) => cards.some((inverse) => { const a = eye.clone().applyMatrix4(inverse); const b = point.clone().applyMatrix4(inverse); if (a.z > 0 === b.z > 0) return false; const t = a.z / (a.z - b.z); return Math.abs(a.x + (b.x - a.x) * t) <= 0.032 && Math.abs(a.y + (b.y - a.y) * t) <= 0.046; });
        const world = (surface, i) => { const mix = surface.mix[i]; const point = new V(); if (mix) for (const part of mix) point.addScaledVector(part.local.clone().applyMatrix4(part.bone.matrixWorld), part.weight); else point.copy(surface.points[i]).applyMatrix4(surface.bone.matrixWorld); return point; };
        let palm = 0, palmHidden = 0, fingers = 0, fingersHidden = 0;
        for (const surface of p.surfaces.l) {
          if (surface.bone === p.hands.l.bone) for (const i of surface.palm) { palm += 1; if (hidden(world(surface, i))) palmHidden += 1; }
          else if (surface.group < 4) for (let i = 0; i < surface.points.length; i += 1) { fingers += 1; if (hidden(world(surface, i))) fingersHidden += 1; }
        }
        const wrist = new V().setFromMatrixPosition(p.hands.l.bone.matrixWorld);
        const facing = p.hand.l.palm.clone().applyQuaternion(p.rootQuaternion).normalize().dot(eye.clone().sub(wrist).normalize());
        const most = (list) => Math.max(...list);
        lines.push(`${JSON.stringify(combo)}  hits ${hits.length ? hits[0].depth + ' ' + hits[0].mesh[0] + ':' + hits[0].bone.replace('_l', '') : 0}  raise ${most(states.map((st) => st.thumbRaise)).toFixed(2)} twist ${most(states.map((st) => Math.abs(st.thumbTwist))).toFixed(2)} fold ${most(states.map((st) => st.thumbFlex)).toFixed(2)}  pad ${most(pads).toFixed(0)}  base ${(states[1].base * 1000).toFixed(0)} tilt ${states[1].tilt.toFixed(2)} wrap ${states[1].wrap.map((w) => w.toFixed(1)).join('/')}  eye: palm faces ${facing.toFixed(2)}, hidden palm ${Math.round((palmHidden / palm) * 100)}% fingers ${Math.round((fingersHidden / fingers) * 100)}%`);
      }
      return lines;
    }, { base, combos });
  } catch (error) {
    console.log('retry:', String(error).split('\n')[0]);
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
  await page.close();
}
await browser.close();
console.log((out ?? ['failed']).join('\n'));
