// How the thumb lies on a held thing: the angle between the way its pad faces and the way into the thing's front
// (0 = flat on its pad, 90 = on its side), for the fan hand and the phone hand of every seat.
//   node scripts/capture/_pad.mjs [tune json] [cast]
import { execFileSync } from 'node:child_process';
const [tune = 'null', cast = ''] = process.argv.slice(2);
const code = `const s = window.__stage; if (${tune}) s.tune(${tune}); s.advance(1.5); const out = [];
const measure = (k, side) => { const p = s.puppets[k]; const V = p.grip.l.position.constructor; const tip = p.thumbs[side].joints[2].bone; const e = tip.matrixWorld.elements; const pad = new V(e[8], e[9], e[10]).normalize(); const along = new V(e[4], e[5], e[6]).normalize(); const n = new V(0, 0, 1).applyQuaternion(p.grip[side].quaternion); const flat = pad.clone().addScaledVector(along, -pad.dot(along)).normalize(); const into = n.clone().negate().addScaledVector(along, n.dot(along)).normalize(); const st = p.contactState(side); return Math.round(Math.acos(Math.max(-1, Math.min(1, flat.dot(into)))) * 57.3) + " (lies " + Math.round(Math.asin(Math.max(-1, Math.min(1, along.dot(n)))) * 57.3) + " off the front, raise " + st.thumbRaise.toFixed(2) + " fold " + st.thumbFlex.toFixed(2) + (st.thumbTwist === undefined ? "" : " twist " + st.thumbTwist.toFixed(2)) + ")"; };
out.push("fan:   " + [0, 1, 2, 3].map((k) => measure(k, "l")).join(" | "));
for (let k = 0; k < 4; k++) s.act(k, "phone"); s.advance(2.4);
out.push("phone: " + [0, 1, 2, 3].map((k) => measure(k, "r")).join(" | "));
out.push("hits:  " + (s.clip().filter((h) => h.depth > 0.5).map((h) => h.depth + " " + h.mesh[0] + ":" + h.bone + ">" + h.target).join("; ") || "none over 0.5 mm"));
return out.join("\\n");`;
const args = ['scripts/capture/_eval.mjs', code];
if (cast) args.push('--cast', cast);
console.log(execFileSync('node', args, { encoding: 'utf8' }));
