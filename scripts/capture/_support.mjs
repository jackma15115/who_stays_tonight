// What a held fan lies on: the skin samples nearest its back, in the fan's own space (mm): x across, y up from the bottom edge, z off the back.
//   node scripts/capture/_support.mjs [seat] [tune json]
import { execFileSync } from 'node:child_process';
const [seat = '1', tune = 'null'] = process.argv.slice(2);
const code = `const s = window.__stage; if (${tune}) s.tune(${tune}); s.advance(1.5); const k = ${seat}; const p = s.puppets[k]; const V = p.grip.l.position.constructor; const g = s.fans[k].group; g.updateWorldMatrix(true, true);
const hold = s.fans[k].hold; const tmp = new V(); const rows = [];
const inside = (x, y) => { let best = 1; for (const r of hold.outline) { const dx = x - r.x, dy = y - r.y, c = Math.cos(r.turn), sn = Math.sin(r.turn); const a = Math.abs(dx * c + dy * sn) - r.hw, b = Math.abs(dy * c - dx * sn) - r.hh; const off = a <= 0 && b <= 0 ? 0 : a <= 0 ? b : b <= 0 ? a : Math.hypot(a, b); best = Math.min(best, off); } return best; };
for (const sf of p.surfaces.l) { if (sf.bone.name.startsWith("lowerarm")) continue; for (let i = 0; i < sf.points.length; i++) { const mix = sf.mix[i]; if (mix) { tmp.set(0,0,0); for (const part of mix) tmp.addScaledVector(part.local.clone().applyMatrix4(part.bone.matrixWorld), part.weight); } else tmp.copy(sf.points[i]).applyMatrix4(sf.bone.matrixWorld); const q = g.worldToLocal(tmp.clone()); const off = inside(q.x, q.y); if (off > 0.012) continue; rows.push({ bone: sf.bone.name.replace("_l", ""), x: q.x, y: q.y, z: q.z, off, palm: sf.palm.includes(i) }); } }
rows.sort((a, b) => b.z - a.z); const st = p.contactState("l");
return "tilt " + st.tilt.toFixed(2) + " base " + (st.base*1000).toFixed(0) + " raise " + st.thumbRaise.toFixed(2) + " wrap " + st.wrap.map((w) => w.toFixed(2)).join("/") + "\\n" + rows.filter((r) => r.z < 0.004).slice(0, 16).map((r) => r.bone.padEnd(10) + " x " + (r.x*1000).toFixed(0).padStart(4) + " y " + (r.y*1000).toFixed(0).padStart(4) + " z " + (r.z*1000).toFixed(1).padStart(6) + " outside " + (r.off*1000).toFixed(1) + (r.palm ? " palm" : "")).join("\\n");`;
console.log(execFileSync('node', ['scripts/capture/_eval.mjs', code], { encoding: 'utf8' }));
