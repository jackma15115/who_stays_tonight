// One experiment on the fan grip: numbers, a third-person sheet and the first-person view looking down.
//   node scripts/capture/_try.mjs <name> '<tune json>' [seat]
import { execFileSync } from 'node:child_process';
const [name, tune = '{}', seat = '1'] = process.argv.slice(2);
const run = (script, args) => { try { return execFileSync('node', [`scripts/capture/${script}`, ...args], { encoding: 'utf8' }); } catch (error) { return String(error.stdout ?? error); } };
console.log(run('_thumb.mjs', [tune]).split('\n').slice(0, 9).join('\n'));
run('_hands.mjs', [`captures/wip/hands/${name}_3p.png`, 'fan', '--seat', seat, '--tune', tune, '--views', 'opponent,holder,outer']);
run('_shot.mjs', [`captures/wip/hands/${name}_fp.png`, `const s = window.__stage; s.tune(${tune}); s.advance(1.6); s.look(0.15, 0.55); s.advance(0.5);`]);
