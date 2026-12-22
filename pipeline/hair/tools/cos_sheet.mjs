// A cosplay hair beside its mascot (only looked at, .tools/dl/ref_mascots):
//   node pipeline/hair/tools/cos_sheet.mjs <out.jpg> <id> [--lights soft,table]
// The mascot's turn-around, then the head and shoulders and the whole length from the front, three-quarter and the back.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
const [out, id] = process.argv.slice(2);
const lights = process.argv.includes('--lights') ? process.argv[process.argv.indexOf('--lights') + 1] : 'soft';
const rows = lights.split(',').length;
const NAME = { xiao_tang: 'deepseek', wang_jie: 'gpt', vivian: 'gemini', keke: 'claude' };
const shot = path.join(os.tmpdir(), `cos_${id}_${process.pid}.jpg`);
execFileSync('node', ['pipeline/hair/tools/shots.mjs', shot, '--cast', `trial_hair_cos_${id}`, '--distance', '1.75', '--size', '700x900', '--lift', '-0.17', '--yaws', '0,35,180', '--lights', lights]);
const ref = await sharp(`.tools/dl/ref_mascots/${NAME[id]}_turn.webp`).flatten({ background: '#fff' }).resize({ height: 900 }).toBuffer();
const width = (await sharp(ref).metadata()).width;
const cut = await sharp(ref).extract({ left: 0, top: 0, width, height: 560 }).resize({ height: 900 }).toBuffer();
const w = Math.min(1500, (await sharp(cut).metadata()).width);
const layers = [{ input: await sharp(cut).extract({ left: 0, top: 0, width: w, height: 900 }).toBuffer(), left: 0, top: 0 }, { input: shot, left: w, top: 0 }];
await sharp({ create: { width: w + 2100, height: 900 * rows, channels: 3, background: '#16181d' } }).composite(layers).jpeg({ quality: 90 }).toFile(out);
console.log(out);
