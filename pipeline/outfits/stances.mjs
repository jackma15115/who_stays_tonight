// How a character keeps its legs at the table, read from the game (client/src/stage/Puppet.ts, STANCES): the game knows it by the
// character's id, so a trial folder sits with the plain stance unless it is told.
//   stanceOf('trial_p4_qiang_ge_cos', 'apart') → { width: 0.145, toe: 0.3, knees: 1, pose: 'apart' }
import fs from 'node:fs';

export function stanceOf(model, pose) {
  const table = fs.readFileSync(new URL('../../client/src/stage/Puppet.ts', import.meta.url), 'utf8').match(/export const STANCES[^=]*= \{([\s\S]*?)\n\};/)?.[1] ?? '';
  const known = [...table.matchAll(/^\s*(\w+): (\{[^}]*\})/gm)].map(([, who, measures]) => [who, Function(`return (${measures})`)()]);
  const who = known.find(([id]) => new RegExp(`(^|_)${id}(_|:|$)`).test(model));
  return { ...who?.[1], ...(pose && pose !== '-' ? { pose } : {}) };
}
