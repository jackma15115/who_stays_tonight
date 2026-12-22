// Every contact check of dressed characters, two pages at a time (PAGES=1..3; more than three crash each other, and the machine is short of memory).
//   node pipeline/outfits/check_worn.mjs <cast, e.g. vivian:cos,xiao_tang:cos,wang_jie:cos,keke:cos> [more casts ...] [--quick] [--no-dice] [--no-acts]
// For each cast: stage_clip over all card gestures (three groups), the dice gestures, and stage_acts. --quick: play, slam, phone, sip only.
// Prints one line per run and every contact that failed; exits 1 when one did.
import { spawn } from 'node:child_process';

const casts = process.argv.slice(2).filter((one) => !one.startsWith('--'));
const has = (flag) => process.argv.includes(flag);
const url = process.env.STAGE_URL ?? 'http://localhost:5175';
const jobs = [];
for (const [i, cast] of casts.entries()) {
  const clip = (name, more) => jobs.push({ name: `${cast}  ${name}`, args: ['scripts/capture/stage_clip.mjs', '--url', url, '--cast', cast, ...more] });
  if (has('--quick')) clip('play,slam,phone,sip', ['--only', 'play,slam,phone,sip']);
  else for (const group of ['rest,lower,raise,play,slam', 'phone,sip,point', 'win,lose,rest']) clip(group, ['--only', group]);
  if (!has('--no-dice')) clip('dice', ['--dice']);
  if (!has('--no-acts')) jobs.push({ name: `${cast}  acts`, args: ['scripts/capture/stage_acts.mjs', '--url', url, '--cast', cast, '--out', `captures/outfits/p4/acts/${i}`] });
}
let bad = 0;
const run = (job) => new Promise((done) => {
  let text = '';
  const child = spawn('node', job.args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const stop = setTimeout(() => child.kill(), 240000);
  for (const pipe of [child.stdout, child.stderr]) pipe.on('data', (part) => { text += part; });
  child.on('exit', (code) => {
    clearTimeout(stop);
    if (code !== 0) bad += 1;
    const said = text.split('\n').filter((line) => /FAIL|rror/.test(line)).map((line) => `      ${line.trim().slice(0, 170)}`);
    console.log([`${code === 0 ? 'ok  ' : 'FAIL'} ${job.name}`, ...new Set(said)].join('\n'));
    done();
  });
});
await Promise.all(Array.from({ length: Number(process.env.PAGES ?? 2) }).map(async () => { while (jobs.length) await run(jobs.shift()); }));
process.exit(bad ? 1 : 0);
