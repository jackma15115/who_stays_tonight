// Trial only: draw a face overlay over the head texture of a web-built character, in a trial folder.
//   node pipeline/outfits/patch_face_overlay.mjs <public dir> <overlay cut to the head window, png>
// The real place for this is the skin paint of the web build (see build_needs.md, `skin_overlay`).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import path from 'node:path';

const [dir, overlay, opacity = "1"] = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const file = path.join(dir, 'body.glb');
const document = await io.read(file);
// the web build gives the head its own material and texture, both named after the face
const texture = document.getRoot().listMaterials().find((material) => /face$/.test(material.getName())).getBaseColorTexture();
const [width, height] = texture.getSize();
const raw = await sharp(overlay).resize(width, height, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
for (let i = 3; i < raw.length; i += 4) raw[i] = Math.round(raw[i] * Number(opacity));
const over = await sharp(raw, { raw: { width, height, channels: 4 } }).png().toBuffer();
const image = await sharp(texture.getImage()).composite([{ input: over }]).webp({ quality: 90 }).toBuffer();
texture.setImage(image).setMimeType('image/webp');
await io.write(file, document);
console.log(`overlay drawn on ${texture.getName() || 'head texture'} (${width} x ${height})`);
