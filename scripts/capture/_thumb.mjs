// Where the thumb runs over a held fan, in the fan's own space (mm): x across, y up from the bottom edge, z off the faces.
import { execFileSync } from 'node:child_process';
const code = `const s = window.__stage; if (ARG) s.tune(ARG); s.advance(1.5); const out = [];
for (let k = 0; k < 4; k++) { const p = s.puppets[k]; const V = p.grip.l.position.constructor; const g = s.fans[k].group; g.updateWorldMatrix(true, true);
  const front = s.fans[k].hold.thickness;
  const names = ["thumb_01_l","thumb_02_l","thumb_03_l"]; const row = [];
  for (const n of names) { const b = p.character.root.getObjectByName(n); const v = g.worldToLocal(new V().setFromMatrixPosition(b.matrixWorld)); row.push(n.slice(6,8) + " " + v.toArray().map((q) => Math.round(q*1000)).join(",")); }
  const th = p.thumbs.l; const pad = g.worldToLocal(th.pad.clone().applyMatrix4(th.joints[2].bone.matrixWorld)); row.push("pad " + pad.toArray().map((q) => Math.round(q*1000)).join(","));
  const st = p.contactState("l"); row.push("fold " + st.thumbFlex.toFixed(2) + " raise " + st.thumbRaise.toFixed(2) + " press " + Math.round(st.press*1000) + " tilt " + st.tilt.toFixed(2) + " base " + Math.round(st.base*1000) + " wrap " + st.wrap.map((w) => w.toFixed(2)).join("/"));
  out.push(k + ": " + row.join(" | ")); }
const hits = s.clip().slice(0, 8).map((h) => "  " + h.depth + " x" + h.count + " " + h.mesh + " " + h.bone + " -> " + h.target);
return out.concat(hits).join("\\n");`;
console.log(execFileSync('node', ['scripts/capture/_eval.mjs', code.replace(/ARG/g, process.argv[2] || 'null')], { encoding: 'utf8' }));
