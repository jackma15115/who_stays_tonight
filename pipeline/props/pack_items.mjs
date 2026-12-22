// The things of the item mode for the web: the pictures of build_items.py put into the model, small.
//   node pipeline/props/pack_items.mjs [--color 1024] [--rest 1024]   -> client/public/models/items/items.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const from = path.join(root, 'captures/wip/props');
const to = path.join(root, 'client/public/models/items');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i > 0 ? Number(process.argv[i + 1]) : fallback; };
const [colorSize, restSize] = [arg('color', 1024), arg('rest', 1024)];
mkdirSync(to, { recursive: true });
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(path.join(from, 'items_raw.glb'));
doc.createExtension(EXTTextureWebP).setRequired(true);
for (const material of doc.getRoot().listMaterials()) {
// (each atlas has its own set of pictures: `items`, and `items_more` for the later things)
const group = material.getName().replace(/^items_?/, '').replace(/(.)$/, '$1_');
// (a jacket on a chair and small things: they are never seen from as near)
const small = group === 'desk_' ? 0.625 : 1;
const read = (name) => sharp(path.join(from, `items_${group}${name}.png`)).removeAlpha();

// the corners darken the colour a little too: at the table one lamp makes most of the light, and it knows no corners
const grey = async (name) => (await read(name).greyscale().raw().toBuffer({ resolveWithObject: true })).data;
const [occlusion, rough, metal] = await Promise.all(['occlusion', 'rough', 'metal'].map(grey));
const color = await read('color').raw().toBuffer({ resolveWithObject: true });
const { width, height, channels } = color.info;
for (let i = 0; i < width * height; i += 1) {
  const shade = 0.45 + 0.55 * (occlusion[i] / 255);
  for (let c = 0; c < 3; c += 1) color.data[i * channels + c] = Math.round(color.data[i * channels + c] * shade);
}
const arm = Buffer.alloc(width * height * 3);
for (let i = 0; i < width * height; i += 1) arm.set([occlusion[i], rough[i], metal[i]], i * 3);
const picture = async (name, source, size, options) => {
  const image = await source.resize(size, size).webp({ effort: 6, ...options }).toBuffer();
  console.log(group + name, (image.length / 1024).toFixed(0), 'KB');
  return doc.createTexture(group + name).setMimeType('image/webp').setImage(image);
};
const orm = await picture('arm', sharp(arm, { raw: { width, height, channels: 3 } }), restSize * small, { quality: 78 });
material
  .setBaseColorFactor([1, 1, 1, 1])
  .setRoughnessFactor(1)
  .setMetallicFactor(1)
  .setBaseColorTexture(await picture('color', sharp(color.data, { raw: { width, height, channels } }), colorSize * small, { quality: 82 }))
  .setNormalTexture(await picture('normal', read('normal'), restSize * small, { quality: 86 }))
  .setMetallicRoughnessTexture(orm)
  .setOcclusionTexture(orm);
}
await doc.transform(dedup(), weld(), prune({ keepAttributes: false }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
const file = path.join(to, 'items.glb');
await io.write(file, doc);
console.log(file, (statSync(file).size / 1024).toFixed(0), 'KB', doc.getRoot().listNodes().map((node) => node.getName()).join(' '));
