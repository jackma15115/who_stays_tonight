// Is a held grip steady? Prints the spread of the solver state over 60 frames for every seat.
//   node scripts/capture/_series.mjs [side] [action] [seconds]
import { execFileSync } from 'node:child_process';
const [side = 'l', action = '', seconds = '2.4'] = process.argv.slice(2);
const code = `const s = window.__stage; s.advance(1.2); if ("${action}") { for (let k = 0; k < 4; k++) s.act(k, "${action}"); s.advance(${seconds}); }
const keys = ["thumbFlex","thumbRaise","press","tilt","base"]; const seats = [0,1,2,3].map(() => ({ lo: {}, hi: {}, wlo: [9,9,9,9], whi: [-9,-9,-9,-9], worst: 0, what: "" }));
for (let i = 0; i < 60; i++) { s.advance(1/60);
  seats.forEach((seat, k) => { const st = s.puppets[k].contactState("${side}"); for (const key of keys) { seat.lo[key] = Math.min(seat.lo[key] ?? 9, st[key]); seat.hi[key] = Math.max(seat.hi[key] ?? -9, st[key]); } st.wrap.forEach((w, f) => { seat.wlo[f] = Math.min(seat.wlo[f], w); seat.whi[f] = Math.max(seat.whi[f], w); }); });
  for (const h of s.clip()) { const seat = seats[Number(h.mesh[0])]; if (h.depth > seat.worst) { seat.worst = h.depth; seat.what = h.bone + " -> " + h.target; } } }
return seats.map((seat, k) => k + ": " + keys.map((key) => key + " " + seat.lo[key].toFixed(3) + ".." + seat.hi[key].toFixed(3)).join("  ") + "  wrap " + seat.wlo.map((w, f) => w.toFixed(2) + ".." + seat.whi[f].toFixed(2)).join(" ") + "  worst hit " + seat.worst + " " + seat.what).join("\\n");`;
console.log(execFileSync('node', ['scripts/capture/_eval.mjs', code], { encoding: 'utf8' }));
