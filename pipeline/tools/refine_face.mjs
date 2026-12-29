/**
 * Last pass on an optimized MakeHuman character, after optimize_glb.mjs:
 *   BLENDER=/path/to/blender node pipeline/tools/refine_face.mjs client/public/models/v2/vivian
 * With --blend-dir <folder>, assemble editable .blend files instead, without modifying the game files.
 *
 * Blender edits the mesh and its shape keys. Keep the shipping GLB's exact
 * vertex order, UV islands, weights, joint palette, compression grid and _VIDs.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { Color } from 'three';
import { paintEyes } from './face_paint.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (filename) => JSON.parse(fs.readFileSync(filename, 'utf8'));
const node = (doc, name) => doc.getRoot().listNodes().find((n) => n.getName() === name);
const part = (doc, name) => node(doc, name).getMesh().listPrimitives()[0];
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

function blender(script, ...args) {
  execFileSync(process.env.BLENDER || 'blender', [
    '-b', '--factory-startup', '--python-exit-code', '1', '-P', path.resolve(here, '../blender', script), '--', ...args,
  ], { stdio: 'inherit' });
}

async function unpack(doc, file) {
  // Blender reads WebP and normalized attribute grids, but not the meshopt stream.
  doc.createExtension(EXTMeshoptCompression).dispose();
  await io.write(file, doc);
}

function floats(file) {
  const b = fs.readFileSync(file);
  const data = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
  assert(data.every(Number.isFinite), `invalid values: ${file}`);
  return data;
}

/** Soft transitions at the nose and lip edges on the everyday face. The
 * cosmetics for alternate outfits stay in their own atlases. Anchor in the
 * original skin island; the high-resolution lid and lash strips lie outside it. */
async function complexion(head, spec) {
  const map = head.getMaterial().getBaseColorTexture();
  const { data, info } = await sharp(map.getImage()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const raw = { width, height, channels };
  const vid = head.getAttribute('_VID').getArray();
  const uv = head.getAttribute('TEXCOORD_0');
  const at = (id) => uv.getElement(vid.indexOf(id), []).map((v, i) => v * (i ? height : width));
  const [tip, mid] = at(294);
  const [lip] = at(474);
  const unit = (lip - tip) / 92;
  const haze = await sharp(data, { raw }).blur(5.6 * unit).raw().toBuffer();
  const flush = spec.macro.gender ? 0.54 : 1;
  const spot = (x, y) => Math.exp(-0.5 * (x * x + y * y));
  for (let j = Math.floor(mid - 270 * unit); j < mid + 270 * unit; j++) {
    const side = Math.abs(j - mid) / unit;
    for (let i = Math.floor(tip - 135 * unit); i < lip + 143 * unit; i++) {
      const down = (i - tip) / unit;
      const cheek = spot((down + 2) / 36, (side - 122) / 53);
      const nose = spot((down - 14) / 24, side / 35);
      const lips = spot((down - 109) / 34, side / 55);
      const line = spot((down - 110) / 7, side / 40);
      const edge = Math.min(1, 1.55 * lips) * (1 - line);
      const soft = 0.23 * nose + 0.30 * edge;
      const colour = (0.175 * cheek + 0.145 * nose) * flush;
      const ridge = spot((down + 45) / 34, side / 7);
      const flank = spot((down + 33) / 40, (side - 29) / 12);
      const point = spot((down + 3) / 5, side / 8);
      const sheen = spot((down - 137) / 3.1, side / 19);
      const accents = 0.11 * ridge + 0.21 * point + 0.23 * sheen * flush;
      const peak = 4 * Math.exp(-0.5 * ((side - 12) / 7) ** 2);
      const outer = Math.min(1, Math.max(0, (Math.abs(down - 109) - 22 - peak + 0.3 * side) / 14));
      const skin = (j * width + Math.round(tip + (down < 109 ? 52 : 168) * unit)) * 4;
      const q = (j * width + i) * 4;
      for (let k = 0; k < 3; k++) {
        let v = data[q + k] + (haze[q + k] - data[q + k]) * soft;
        v += ([221, 112, 111][k] - v) * colour;
        // A little reflected skin at the outside; deeper colour between the lips.
        v += (haze[skin + k] - v) * edge * (0.025 + 0.205 * outer);
        v -= [18, 24, 20][k] * line;
        v -= [3, 24, 17][k] * flush * lips * (1 - outer * .65);
        v -= [11, 18, 15][k] * flank;
        v += (255 - v) * accents;
        data[q + k] = Math.max(0, Math.min(255, Math.round(v)));
      }
    }
  }
  // The two high-density eye islands run in opposite directions. In each,
  // a local coordinate along the upper rim, and one down from it, in texels.
  for (const [id, sign] of [[4847, 1], [11465, -1]]) {
    const [lid, across] = at(id);
    for (let j = Math.max(0, Math.floor(across - 170 * unit)); j < Math.min(height, across + 170 * unit); j++) {
      const s = (sign * (j - across)) / unit;
      const arch = (s - 29) ** 2;
      for (let i = Math.max(0, Math.floor(lid - 127 * unit)); i < lid + 111 * unit; i++) {
        const down = (i - lid) / unit;
        const p = (j * width + i) * 4;
        // Deepen the existing hairs, without redrawing a generic eyebrow.
        const brow = Math.max(0, Math.min(1, (169 - haze[p + 1]) / 73)) * spot((down + 89) / 31, (s - 13) / 115);
        const under = spot((down - 62 + arch * 0.002) / 12, (s - 30) / 58);
        const over = spot((down + 14 - arch * 0.003) / 21, (s - 39) / 70);
        const root = spot((down + 7 - arch * 0.0043) / 5.5, (s - 42) / 53);
        const corner = spot((down - 21) / 20, (s - 104) / 26);
        for (let k = 0; k < 3; k++) {
          let v = data[p + k] * (1 - (0.055 + 0.14 * flush) * brow);
          v -= [22, 34, 29][k] * (over + 0.78 * under + 0.56 * corner) * flush;
          v *= 1 - 0.37 * flush * root;
          data[p + k] = Math.min(255, Math.round(Math.max(0, v)));
        }
      }
    }
  }
  map.setImage(await sharp(data, { raw }).webp({ quality: 94 }).toBuffer());
}

function applySculpt(doc, work) {
  const info = read(path.join(work, 'sculpt.json'));
  const head = part(doc, 'Head');
  const names = node(doc, 'Head').getMesh().getExtras().targetNames;
  assert.deepEqual(names, info.keys);
  const values = (name) => floats(path.join(work, name + '.bin'));
  assert.deepEqual(head.getAttribute('_VID').getArray(), values('ids'), 'Blender changed the head vertex order');

  // The web build quantizes the whole character on one 16-bit grid. Its uniform
  // scale is in the inverse bind matrices, not on the mesh nodes.
  const bind = node(doc, 'Head').getSkin().getInverseBindMatrices().getElement(0, []);
  const grid = 32767 / Math.hypot(bind[0], bind[1], bind[2]);
  const move = (primitive, delta) => {
    const position = primitive.getAttribute('POSITION');
    const a = position.getArray();
    assert(a instanceof Int16Array && position.getNormalized() && a.length === delta.length);
    for (let i = 0; i < a.length; i++) {
      const next = a[i] + Math.round(delta[i] * grid);
      assert(Math.abs(next) <= 32767, 'sculpt leaves the body grid');
      a[i] = next;
    }
    position.setArray(a);
  };
  move(head, values('head'));
  move(part(doc, 'Eyes'), values('eyes'));
  const teeth = part(doc, 'Teeth');
  move(teeth, Float32Array.from(teeth.getAttribute('POSITION').getArray(), (_, i) => info.teeth[i % 3]));
  const normals = head.getAttribute('NORMAL');
  const dn = values('normal');
  const v = [];
  for (let i = 0; i < normals.getCount(); i++) {
    if (!dn[i * 3] && !dn[i * 3 + 1] && !dn[i * 3 + 2]) continue;
    normals.getElement(i, v);
    for (let c = 0; c < 3; c++) v[c] += dn[i * 3 + c];
    const length = Math.hypot(...v);
    normals.setElement(i, v.map((x) => x / length));
  }

  const keys = values('keys');
  const stride = normals.getCount() * 3;
  assert.equal(keys.length, names.length * 2 * stride);
  head.listTargets().forEach((target, i) => {
    const start = i * stride * 2;
    const pos = keys.subarray(start, start + stride);
    const dir = keys.subarray(start + stride, start + 2 * stride);
    // Several unused targets may point at the same zero accessor. Never edit a shared array.
    target.getAttribute('POSITION').setArray(Int16Array.from(pos, (x) => Math.round(grid * x)));
    const change = Int8Array.from(dir, (x) => Math.max(-127, Math.min(127, Math.round(127 * x))));
    target.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setNormalized(true).setArray(change));
  });
  head.setExtras({ ...head.getExtras(), sculpted: true });
  return info.eyes;
}

async function portrait(dir, work, doc, manifest, output) {
  const file = path.join(output, manifest.id + '.blend');
  if (fs.existsSync(file)) throw new Error('Not replacing an existing Blender file: ' + file);
  fs.mkdirSync(output, { recursive: true });
  part(doc, 'Eyes').getMaterial().setAlphaMode('MASK').setAlphaCutoff(0.5).setRoughnessFactor(0.23);
  await unpack(doc, path.join(work, manifest.body.file));
  for (const { slot, file } of manifest.parts) {
    const item = await io.read(path.join(dir, file));
    for (const m of item.getRoot().listMaterials()) {
      const tint = manifest.tints?.[slot];
      if (tint) m.setBaseColorFactor([...new Color(tint).toArray(), 1]);
      if (slot === 'eyewear') m.setAlphaMode('MASK').setAlphaCutoff(0.85);
      if (slot === 'hair') m.setRoughnessFactor(0.5);
    }
    await unpack(item, path.join(work, file));
  }
  blender('portrait_file.py', work, file);
}

async function refine(dir, output) {
  const manifestPath = path.join(dir, 'manifest.json');
  const manifest = read(manifestPath);
  const model = path.join(dir, manifest.body.file);
  const doc = await io.read(model);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'face-'));
  try {
    fs.copyFileSync(manifestPath, path.join(work, 'manifest.json'));
    if (output) return await portrait(dir, work, doc, manifest, output);
    if (part(doc, 'Head').getExtras().sculpted) throw new Error(`${manifest.id} already sculpted; start from the unrefined web build`);
    const spec = read(path.resolve(here, '../characters', manifest.id + '.json'));
    await complexion(part(doc, 'Head'), spec);
    await paintEyes(doc, { catchlight: 1, ...spec.look }, manifest.eyesTurned);
    const eyes = part(doc, 'Eyes').getMaterial().getBaseColorTexture();
    eyes.setImage(await sharp(eyes.getImage()).webp({ quality: 94 }).toBuffer()).setMimeType('image/webp');
    await unpack(doc, path.join(work, 'body.glb'));
    blender('refine_face.py', work);
    manifest.eyes = applySculpt(doc, work);
    doc.createExtension(EXTMeshoptCompression).setRequired(true);
    const glb = await io.writeBinary(doc);
    manifest.body.bytes = glb.length;
    fs.writeFileSync(model, glb);
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    console.log(`${manifest.id}: ${glb.length} bytes`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const output = process.argv[2] === '--blend-dir' ? path.resolve(process.argv[3]) : null;
const folders = process.argv.slice(output ? 4 : 2);
if (!folders.length) throw new Error('expected a character folder');
for (const dir of folders) await refine(path.resolve(dir), output);
