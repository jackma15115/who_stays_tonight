// Skin that comes out through a collar: for the chosen seats, at moments of the acts, points spread over every shown skin triangle of the neck
// (between the base of the neck and the jaw) is cast at from the neck's own line; where cloth of the outfit lies nearer that
// line than the skin, the skin is outside it (or a chin hangs over it). Prints per seat and moment how many, how far out (mm) and where round
// the neck; and first (CUT) how often an edge of skin goes through cloth or of cloth through skin: the jagged seams a viewer sees.
//   [--cut-only] print only the CUT lines
//   node pipeline/outfits/neck_poke.mjs <cast a,b:outfit,c,d> [--seats 1,2,3] [--moments rest,nod,look_seat,act:play]
//   [--old <folder> --ids a,b] those characters' files from a backup of client/public/models/v2 (numbers before a change)
//   [--list] print the meshes of the chosen seats and stop
//   [--cloth <name>] only cloth whose material name holds it counts
//   [--uv x,y,w,h] only cloth triangles painted from that rectangle of the atlas (pixels of 1024)
//   [--detail <cloth>] every skin point outside that cloth (material name holds it), with its bones
import fs from 'node:fs'; import path from 'node:path'; import { chromium } from 'playwright-core'; import { spawnSync } from 'node:child_process';
import { launchChrome } from '../../scripts/capture/chrome.mjs';
import { confirmDressed, parseCast, seatDressed } from '../../scripts/capture/_worn.mjs';
const args = process.argv.slice(2); const opt = (n, f) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : f; };
const { ids: cast, outfits } = parseCast(args[0]); const seats = opt('seats', '1,2,3').split(',').map(Number);
const ACTS = { look_cards: 1.6, sort_cards: 2.3, look_seat: 1.5, stare: 2.4, avert_gaze: 1.6, look_phone: 1.6, nod: 1.1, shake_head: 1.4, shrug: 1.4,
  wipe_brow: 2, gulp: 1.2, sip_drink: 2.3, lean_in: 2, lean_back: 2.2, sigh: 2.1, laugh: 1.4, slump: 2.6, celebrate: 1.5 };
const MOMENT = { nod: 0.2, shake_head: 0.14, celebrate: 0.3, gulp: 0.42, wipe_brow: 0.5, sip_drink: 0.5, shrug: 0.4 };
const moments = opt('moments', 'rest,look_cards,look_seat,nod,shake_head,lean_back,lean_in,sip_drink,laugh,slump,act:play,act:slam,act:phone').split(',');
if (spawnSync('powershell', ['-NoProfile', '-File', 'captures/wip/faces/dec22/slot.ps1']).status) throw new Error('no browser place');
const b = await launchChrome({ channel: 'chrome', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
try {
  const page = await (await b.newContext({ viewport: { width: 480, height: 270 } })).newPage(); page.on('pageerror', (e) => console.log('pageerror', String(e)));
  const old = opt('old', ''), oldIds = opt('ids', '').split(',').filter(Boolean);
  if (old) for (const who of oldIds) await page.route(new RegExp(`/models/v2/${who}/`), (route) => {
    const file = path.join(old, who, decodeURIComponent(new URL(route.request().url()).pathname.split(`/models/v2/${who}/`)[1]));
    return fs.existsSync(file) ? route.fulfill({ body: fs.readFileSync(file), contentType: file.endsWith('.json') ? 'application/json' : 'application/octet-stream' }) : route.continue();
  });
  await seatDressed(page, outfits, cast); await page.goto(`http://localhost:5175/?stage&nohud&cast=${cast}`);
  await page.waitForFunction(() => window.__stage?.frames() > 30, null, { timeout: 90000 }); await confirmDressed(page, outfits);
  if (args.includes('--list')) {
    console.log((await page.evaluate((seats) => seats.map((seat) => { const c = window.__stage.puppets[seat].character, skin = new Set(c.skinMeshes);
      const slot = new Map(); for (const [s, meshes] of c.partMeshes ?? []) for (const m of meshes) slot.set(m, s);
      const all = []; c.root.traverse((o) => { if (o.isMesh) all.push(`${seat} | ${o.name} | ${o.material?.name} | ${slot.get(o) ?? '-'} | skin ${skin.has(o)} | skinned ${!!o.isSkinnedMesh} | tris ${(o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3}`); });
      return all.join('\n'); }), seats)).join('\n'));
  } else {
    await page.evaluate(() => { const S = window.__stage; S.look(0, 0.1); for (let s = 0; s < 4; s++) S.act(s, 'raise'); S.advance(2.4); });
    for (const name of moments) {
      if (name !== 'rest') {
        const first = name.startsWith('act:') ? Number(name.split('@')[1] ?? 0.9) : ACTS[name] * (MOMENT[name] ?? 0.45);
        await page.evaluate(([name, first, seats]) => { const S = window.__stage; S.pause(false);
          if (name.startsWith('act:')) seats.forEach((seat) => S.act(seat, name.slice(4).split('@')[0])); else seats.forEach((seat) => S.aside(seat, name, { intensity: 0.8, target: 0 }));
          S.advance(first); S.pause(true); }, [name, first, seats]);
      }
      const rows = await page.evaluate(([seats, detail, cloth, rect]) => seats.map((seat) => {
        const S = window.__stage, c = S.puppets[seat].character, V = c.root.position.constructor; c.root.updateMatrixWorld(true);
        const skin = new Set(c.skinMeshes), slot = new Map(); for (const [s, meshes] of c.partMeshes ?? []) for (const m of meshes) slot.set(m, s);
        const neck = c.bone('neck_01').getWorldPosition(new V()), head = c.bone('head').getWorldPosition(new V()), up = head.clone().sub(neck), len = up.length(); up.normalize();
        const at = (p) => neck.clone().addScaledVector(up, p.clone().sub(neck).dot(up));
        // the cloth near the neck, as it is drawn now: triangles with a corner within 12 cm of the neck's line
        const tris = []; const p = new V(), only = cloth;
        c.root.traverse((o) => { if (!o.isMesh || skin.has(o) || !o.visible || /^(Eyes|Teeth|Tongue|Hair|Eyewear)/.test(o.name) || !(slot.has(o) || /outfit|Body\./.test(o.material?.name ?? ''))) return;
          const g = o.geometry, pos = g.attributes.position, idx = g.index, n = idx ? idx.count : pos.count, world = [];
          const get = (i) => { if (!world[i]) { if (o.isSkinnedMesh) o.getVertexPosition(i, p); else p.fromBufferAttribute(pos, i); world[i] = p.clone().applyMatrix4(o.matrixWorld); } return world[i]; };
          for (let k = 0; k < n; k += 3) { const a = idx ? idx.getX(k) : k, b2 = idx ? idx.getX(k + 1) : k + 1, c2 = idx ? idx.getX(k + 2) : k + 2;
            const A = get(a), B = get(b2), C = get(c2), near = (q) => { const h = q.clone().sub(neck).dot(up); return h > -0.09 && h < len * 1.2 && q.distanceTo(at(q)) < 0.12; };
            const uv = g.attributes.uv, inUv = (i) => !rect || (uv && uv.getX(i) >= rect[0] && uv.getX(i) <= rect[0] + rect[2] && uv.getY(i) >= rect[1] && uv.getY(i) <= rect[1] + rect[3]);
            if ((near(A) || near(B) || near(C)) && (!only || (o.material?.name ?? o.name).includes(only)) && inUv(a) && inUv(b2) && inUv(c2)) tris.push([A, B, C, o.material?.name ?? o.name]); } });
        const e1 = new V(), e2 = new V(), pv = new V(), tv = new V(), qv = new V();
        const cast = (from, dir, far) => { let best = null;  // Moller-Trumbore, both faces
          for (const [A, B, C, name] of tris) { e1.subVectors(B, A); e2.subVectors(C, A); pv.crossVectors(dir, e2); const det = e1.dot(pv); if (Math.abs(det) < 1e-12) continue;
            const inv = 1 / det; tv.subVectors(from, A); const u = tv.dot(pv) * inv; if (u < 0 || u > 1) continue; qv.crossVectors(tv, e1); const v = dir.dot(qv) * inv; if (v < 0 || u + v > 1) continue;
            const t = e2.dot(qv) * inv; if (t > 0 && t < far && (!best || t < best.t)) best = { t, name }; } return best; };
        // the body's forward, to tell front from back
        const fwd = new V(0, 0, 1).transformDirection(c.root.matrixWorld); fwd.sub(up.clone().multiplyScalar(fwd.dot(up))).normalize(); const left = new V().crossVectors(up, fwd);
        // how far the head is turned from where it was at the first moment, against the chest (degrees; + is down)
        const Q = c.root.quaternion.constructor, chest = c.bone('spine_03').getWorldQuaternion(new Q()), headQ = c.bone('head').getWorldQuaternion(new Q()), rel = chest.clone().invert().multiply(headQ);
        const first = ((window.__firstRel ??= {})[seat] ??= rel.clone()), turnBy = first.clone().invert().multiply(rel), bendAxis = new V(1, 0, 0).applyQuaternion(chest);
        const angle = 2 * Math.acos(Math.min(1, Math.abs(turnBy.w))) * 180 / Math.PI, axisNow = new V(turnBy.x, turnBy.y, turnBy.z).applyQuaternion(chest).normalize();
        const headTurn = `${Math.round(angle)} deg (about ${axisNow.dot(bendAxis) > 0.7 ? 'the side axis' : axisNow.dot(bendAxis) < -0.7 ? 'the side axis, up' : 'a mixed axis'})`;
        const out = { seat, headTurn, tris: tris.length, shown: 0, poke: 0, deepest: 0, area: 0, where: {}, by: {}, cross: 0, crossWhere: {}, crossBy: {} }, skinTris = [];
        const S4 = 4, bary = []; for (let a = 0; a <= S4; a++) for (let b3 = 0; b3 <= S4 - a; b3++) bary.push([a / S4, b3 / S4, 1 - (a + b3) / S4]);
        for (const m of c.skinMeshes) { const idx = m.geometry.index, place = new Map(), si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight;
          const get = (i) => { let w = place.get(i); if (!w) { m.getVertexPosition(i, p); w = p.clone().applyMatrix4(m.matrixWorld); place.set(i, w); } return w; };
          const zone = (w) => { const h = w.clone().sub(neck).dot(up); return h > -0.07 && h < len * 0.75 && w.distanceTo(at(w)) < 0.09; };
          for (let k = 0; k < idx.count; k += 3) { const ia = idx.getX(k), ib = idx.getX(k + 1), ic = idx.getX(k + 2), A = get(ia), B = get(ib), C = get(ic);
            if (!zone(A) && !zone(B) && !zone(C)) continue;
            skinTris.push([A, B, C, m.name]);
            const area = new V().crossVectors(B.clone().sub(A), C.clone().sub(A)).length() / 2, share = area / bary.length;
            for (const [x, y, z] of bary) { const w = A.clone().multiplyScalar(x).addScaledVector(B, y).addScaledVector(C, z), h = w.clone().sub(neck).dot(up);
              if (h < -0.07 || h > len * 0.75) continue; const axis = at(w), r = w.distanceTo(axis); if (r > 0.09 || r < 0.01) continue;
              out.shown++; const dir = w.clone().sub(axis).normalize(), hit = cast(axis, dir, r - 0.0005); if (!hit) continue;
              const depth = (r - hit.t) * 1000; out.poke++; out.area += share; out.deepest = Math.max(out.deepest, depth);
              const deg = Math.atan2(dir.dot(left), dir.dot(fwd)) * 180 / Math.PI, band = `${Math.round(deg / 30) * 30}`;
              const e = (out.where[band] ??= { n: 0, deep: 0, low: 1e9, high: -1e9 }); e.n++; e.deep = Math.max(e.deep, depth); e.low = Math.min(e.low, Math.round(h * 1000)); e.high = Math.max(e.high, Math.round(h * 1000));
              out.by[hit.name] = (out.by[hit.name] ?? 0) + share;
              if (detail && hit.name.includes(detail) && (x === 1 || y === 1 || z === 1)) { const i = x === 1 ? ia : y === 1 ? ib : ic, bones = [];
                for (let j = 0; j < 4; j++) if (sw.getComponent(i, j) > 0.02) bones.push(`${m.skeleton.bones[si.getComponent(i, j)].name}:${sw.getComponent(i, j).toFixed(2)}`);
                (out.list ??= []).push(`${m.name}#${i} h${Math.round(h * 1000)} b${Math.round(deg)} r${Math.round(r * 1000)} out ${depth.toFixed(1)}mm ${bones.join(' ')}`); } } } }
        // where skin and cloth cut through each other: edges of the one through triangles of the other (each is a point of the seam a
        // viewer sees as a jagged line)
        const CELL = 0.01, hash = (list) => { const grid = new Map(); list.forEach((tri, n) => { const lo = [0, 1, 2].map((k) => Math.floor(Math.min(tri[0].getComponent(k), tri[1].getComponent(k), tri[2].getComponent(k)) / CELL)), hi = [0, 1, 2].map((k) => Math.floor(Math.max(tri[0].getComponent(k), tri[1].getComponent(k), tri[2].getComponent(k)) / CELL));
          for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const key = `${x},${y},${z}`; let cell = grid.get(key); if (!cell) grid.set(key, (cell = [])); cell.push(n); } }); return grid; };
        const through = (P, Q, list, grid, note) => { const d = Q.clone().sub(P), lo = [0, 1, 2].map((k) => Math.floor(Math.min(P.getComponent(k), Q.getComponent(k)) / CELL)), hi = [0, 1, 2].map((k) => Math.floor(Math.max(P.getComponent(k), Q.getComponent(k)) / CELL)), seenTri = new Set();
          for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (const n of grid.get(`${x},${y},${z}`) ?? []) { if (seenTri.has(n)) continue; seenTri.add(n);
            const [A, B, C, name] = list[n]; e1.subVectors(B, A); e2.subVectors(C, A); pv.crossVectors(d, e2); const det = e1.dot(pv); if (Math.abs(det) < 1e-14) continue;
            const inv = 1 / det; tv.subVectors(P, A); const u = tv.dot(pv) * inv; if (u < 0 || u > 1) continue; qv.crossVectors(tv, e1); const v = d.dot(qv) * inv; if (v < 0 || u + v > 1) continue;
            const s = e2.dot(qv) * inv; if (s < 0 || s > 1) continue; note(P.clone().addScaledVector(d, s), name); } };
        const note = (cloth) => (X, name) => { const which = cloth ?? name; out.cross++; out.crossBy[which] = (out.crossBy[which] ?? 0) + 1; const axis = at(X), dir = X.clone().sub(axis).normalize(), h = Math.round(X.clone().sub(neck).dot(up) * 1000);
          const band = `${Math.round(Math.atan2(dir.dot(left), dir.dot(fwd)) * 180 / Math.PI / 30) * 30}`, e = (out.crossWhere[band] ??= { n: 0, low: 1e9, high: -1e9 }); e.n++; e.low = Math.min(e.low, h); e.high = Math.max(e.high, h); };
        const clothGrid = hash(tris), skinGrid = hash(skinTris);
        for (const [A, B, C] of skinTris) for (const [P, Q] of [[A, B], [B, C], [C, A]]) through(P, Q, tris, clothGrid, note(null));
        for (const [A, B, C, name] of tris) for (const [P, Q] of [[A, B], [B, C], [C, A]]) through(P, Q, skinTris, skinGrid, note(name));
        return out; }), [seats, opt('detail', ''), opt('cloth', ''), opt('uv', '') ? opt('uv', '').split(',').map((x) => Number(x) / 1024) : null]);
      for (const r of rows) for (const line of [...new Set(r.list ?? [])]) console.log('   ', line);
      for (const r of rows) console.log(`${name.padEnd(12)} seat ${r.seat}: head ${r.headTurn} | CUT ${r.cross} (${Object.entries(r.crossBy).map(([k, n]) => `${k} ${n}`).join(', ')}) at ${Object.entries(r.crossWhere).sort((a, b) => a[0] - b[0]).map(([k, e]) => `${k}:${e.n}/h${e.low}..${e.high}`).join(' ')}`);
      if (!args.includes('--cut-only')) for (const r of rows) console.log(`${name.padEnd(12)} seat ${r.seat}: ${(r.area * 1e4).toFixed(2)} cm2 of neck skin outside cloth (${r.poke} of ${r.shown} points), deepest ${r.deepest.toFixed(1)} mm | by bearing (0 front, 90 his left) ${Object.entries(r.where).sort((a, b) => a[0] - b[0]).map(([k, e]) => `${k}:${e.n}/${e.deep.toFixed(1)}mm/h${e.low}..${e.high}`).join(' ')} | ${Object.entries(r.by).map(([k, n]) => `${k} ${(n * 1e4).toFixed(2)} cm2`).join(', ')}`);
      if (name !== 'rest') await page.evaluate(([name]) => { const S = window.__stage; S.pause(false); S.advance(name.startsWith('act:') ? 2.6 : 2.4); }, [name]);
    }
  }
} finally { await b.close(); }
