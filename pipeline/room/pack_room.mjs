// Shrinks the baked room for the web: textures to WebP at sizes that suit how near each thing is seen,
// geometry to meshopt, the lightmaps to WebP. Adds the relief pictures (normal and roughness) the build lists
// in room_maps.json: on the tiled surfaces as they are, on the packed props as sheets laid out like their colours.
//   node pipeline/room/pack_room.mjs [raw dir = captures/wip/room] [--no-atlas] [--no-relief]
// Writes client/public/models/room/room.glb, room.json and client/public/textures/room/{lightmap,flicker}.webp.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import { dedup, joinPrimitives, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const RAW = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'captures/wip/room';
const RELIEF = !process.argv.includes('--no-relief');
const MODELS = 'client/public/models/room';
const TEXTURES = 'client/public/textures/room';
fs.mkdirSync(MODELS, { recursive: true });
fs.mkdirSync(TEXTURES, { recursive: true });
const MAPS = fs.existsSync(path.join(RAW, 'room_maps.json')) ? JSON.parse(fs.readFileSync(path.join(RAW, 'room_maps.json'), 'utf8')) : {};

// Materials that share one picture: the picture is named once, after what it shows.
const SHARED = { plaster: 'wall', plaster_dado: 'wall', plaster_dark: 'wall', plaster_slab: 'wall', plaster_accent: 'wall', decals_glow: 'decals', decals2_glow: 'decals2', troffer_glow: 'decals2', troffer_flicker: 'decals2', lamp_inner: 'decals2', fabric_dark: 'fabric', fabric_rust: 'fabric' };
const pictureName = (material) => SHARED[material] ?? material;
// How large each picture may be. Colour: the things the lamp lights and the drawn sheets get the most.
const LARGE = /^(carpet|walnut|felt|decals|decals2|ph_metal_office_desk)$/;
const TINY = /(notepads|stationery|thermos|duck|long_life|fire_alarm|clipboard|binder|kettle|potted_plant_04|WetFloor|crate|stool|_paper$|_bark$|_pot$|_drawers$)/;
const sizeFor = (label) => {
  const kind = label.slice(0, 2);
  const name = label.slice(2);
  if (kind === 'm:') return name.startsWith('atlas_') ? 2048 : LARGE.test(name) ? 1024 : TINY.test(name) ? 256 : 512;
  if (kind === 'n:') return name.startsWith('atlas_') ? 2048 : /^(carpet|felt)$/.test(name) ? 1024 : 512;
  return name.startsWith('atlas_') ? 1024 : 512; // roughness
};
// Colours taken down before packing: the cardboard photo is a strong yellow that the lamp makes louder still.
const TONE = [[/cardboard_box/, { brightness: 0.8, saturation: 0.68 }]];
const toned = async (name, image) => {
  const tone = TONE.find(([pattern]) => pattern.test(name));
  return tone ? sharp(image).modulate(tone[1]).toBuffer() : image;
};
const qualityFor = (label) => (label.startsWith('n:') ? 88 : label.startsWith('r:') ? 80 : label.startsWith('m:decals') ? 92 : label.startsWith('m:atlas_') ? 86 : 82);

// ---- one picture and one draw call for all the props of a kind ------------------------------
// Every prop arrives with its own material. Those whose picture is not tiled are packed into three
// sheets (matte, polished, cut-out leaves) and their parts joined; plain colours become small tiles.
const ATLAS = 2048;
const CELL = 256;
const SWATCH = 32;
// (metal_: bare steel and aluminium, which keep their own material so that they stay metal)
const KEEP = /^(carpet|plaster|ceiling|walnut|felt|leather|brass|metal_|fabric|laminate|decals|caster|skyline|screen_|troffer_)/;
const unmorton = (i) => {
  let x = 0;
  let y = 0;
  for (let b = 0; b < 8; b += 1) {
    x |= ((i >> (2 * b)) & 1) << b;
    y |= ((i >> (2 * b + 1)) & 1) << b;
  }
  return [x, y];
};
const toSrgb = (c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
const FLAT_NORMAL = { r: 128, g: 128, b: 255, alpha: 1 };
const exists = (file) => typeof file === 'string' && fs.existsSync(file);

/** The roughness picture of a material (occlusion in red, roughness in green, no metal), its mean brought to `rough`. */
async function roughnessPicture(file, size, rough) {
  const green = await sharp(file).resize(size, size, { fit: 'fill' }).extractChannel(1).raw().toBuffer();
  let mean = 0;
  for (const v of green) mean += v;
  mean /= green.length * 255;
  const gain = mean > 0.02 ? rough / mean : 1;
  const out = Buffer.alloc(size * size * 3);
  for (let i = 0; i < green.length; i += 1) {
    out[i * 3] = 255;
    out[i * 3 + 1] = Math.max(10, Math.min(255, Math.round(green[i] * gain)));
  }
  return sharp(out, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
}

async function buildAtlases(document, mesh) {
  const groups = { matte: new Map(), sheen: new Map(), cut: new Map() };
  for (const prim of mesh.listPrimitives()) {
    const material = prim.getMaterial();
    const name = material.getName();
    if (KEEP.test(name) || name.endsWith('_glow')) continue;
    const texture = material.getBaseColorTexture();
    const rough = material.getRoughnessFactor();
    if (texture) {
      const uv = prim.getAttribute('TEXCOORD_0');
      const lo = uv.getMin([]);
      const hi = uv.getMax([]);
      if (lo[0] < -0.002 || lo[1] < -0.002 || hi[0] > 1.002 || hi[1] > 1.002) continue; // tiled
    } else if (rough < 0.3) continue; // chrome and glass keep their own polish
    const group = material.getAlphaMode() !== 'OPAQUE' ? groups.cut : rough < 0.5 ? groups.sheen : groups.matte;
    if (!group.has(material)) group.set(material, []);
    group.get(material).push(prim);
  }
  for (const [kind, group] of Object.entries(groups)) {
    if (group.size < 2) continue;
    const relief = RELIEF && kind !== 'cut';
    const textured = [...group.keys()].filter((m) => m.getBaseColorTexture()).map((m) => ({ material: m, size: sizeFor('m:' + m.getName()) })).sort((a, b) => b.size - a.size);
    const plain = [...group.keys()].filter((m) => !m.getBaseColorTexture());
    const layers = [];
    const normals = [];
    const roughs = [];
    const place = new Map(); // material -> where its picture is: [x, y, size] or a single point
    let cursor = 0;
    let withRelief = 0;
    for (const { material, size } of textured) {
      const cells = (size / CELL) ** 2;
      cursor = Math.ceil(cursor / cells) * cells;
      const [cx, cy] = unmorton(cursor);
      cursor += cells;
      const gutter = size / 64;
      const inner = size - 2 * gutter;
      const framed = (input) => sharp(input).resize(inner, inner, { fit: 'fill' }).extend({ top: gutter, bottom: gutter, left: gutter, right: gutter, extendWith: 'copy' }).png().toBuffer();
      layers.push({ input: await framed(await toned(material.getName(), material.getBaseColorTexture().getImage())), left: cx * CELL, top: cy * CELL });
      place.set(material, [cx * CELL + gutter, cy * CELL + gutter, inner]);
      if (relief) {
        const maps = MAPS[material.getName()] ?? {};
        if (exists(maps.normal)) {
          normals.push({ input: await framed(await sharp(maps.normal).removeAlpha().toBuffer()), left: cx * CELL, top: cy * CELL });
          withRelief += 1;
        }
        const rough = material.getRoughnessFactor();
        const tile = exists(maps.arm)
          ? await framed(await roughnessPicture(maps.arm, inner, rough))
          : { create: { width: size, height: size, channels: 4, background: { r: 255, g: Math.round(rough * 255), b: 0, alpha: 1 } } };
        roughs.push({ input: tile, left: cx * CELL, top: cy * CELL });
      }
    }
    if (plain.length) {
      const [cx, cy] = unmorton(cursor);
      cursor += 1;
      if (plain.length > (CELL / SWATCH) ** 2) throw new Error('too many plain colours for one cell');
      plain.forEach((material, i) => {
        const x = cx * CELL + (i % (CELL / SWATCH)) * SWATCH;
        const y = cy * CELL + Math.floor(i / (CELL / SWATCH)) * SWATCH;
        const [r, g, b] = material.getBaseColorFactor();
        const tile = (background) => ({ input: { create: { width: SWATCH, height: SWATCH, channels: 4, background } }, left: x, top: y });
        layers.push(tile({ r: toSrgb(r), g: toSrgb(g), b: toSrgb(b), alpha: 1 }));
        if (relief) roughs.push(tile({ r: 255, g: Math.round(material.getRoughnessFactor() * 255), b: 0, alpha: 1 }));
        place.set(material, [x + SWATCH / 2, y + SWATCH / 2, 0]);
      });
    }
    if (cursor > (ATLAS / CELL) ** 2) throw new Error(`atlas ${kind} is full: ${cursor} cells`);
    const sheetOf = async (background, parts, alpha = false) => {
      const sheet = await sharp({ create: { width: ATLAS, height: ATLAS, channels: 4, background } }).composite(parts).png().toBuffer();
      return alpha ? sheet : sharp(sheet).removeAlpha().png().toBuffer();
    };
    const texture = document.createTexture('m:atlas_' + kind).setImage(await sheetOf({ r: 0, g: 0, b: 0, alpha: kind === 'cut' ? 0 : 1 }, layers, kind === 'cut')).setMimeType('image/png');
    const rough = kind === 'sheen' ? 0.42 : 0.8;
    const atlas = document.createMaterial('atlas_' + kind).setBaseColorTexture(texture).setRoughnessFactor(rough).setMetallicFactor(0);
    if (kind === 'cut') atlas.setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true);
    if (relief) {
      atlas.setNormalTexture(document.createTexture('n:atlas_' + kind).setImage(await sheetOf(FLAT_NORMAL, normals)).setMimeType('image/png'));
      atlas.setMetallicRoughnessTexture(document.createTexture('r:atlas_' + kind).setImage(await sheetOf({ r: 255, g: Math.round(rough * 255), b: 0, alpha: 1 }, roughs)).setMimeType('image/png'));
      atlas.setRoughnessFactor(1);
    }
    const parts = [];
    for (const [material, prims] of group) {
      const [x, y, inner] = place.get(material);
      for (const prim of prims) {
        const source = prim.getAttribute('TEXCOORD_0');
        const count = source.getCount();
        const values = new Float32Array(count * 2);
        const pair = [0, 0];
        for (let i = 0; i < count; i += 1) {
          source.getElement(i, pair);
          values[i * 2] = (x + Math.min(1, Math.max(0, pair[0])) * inner) / ATLAS;
          values[i * 2 + 1] = (y + Math.min(1, Math.max(0, pair[1])) * inner) / ATLAS;
        }
        prim.setAttribute('TEXCOORD_0', document.createAccessor().setType('VEC2').setArray(values).setBuffer(source.getBuffer()));
        prim.setMaterial(atlas);
        parts.push(prim);
      }
    }
    const joined = joinPrimitives(parts);
    for (const prim of parts) {
      mesh.removePrimitive(prim);
      prim.dispose();
    }
    mesh.addPrimitive(joined);
    console.log(` atlas ${kind}: ${textured.length} pictures (${withRelief} with relief), ${plain.length} colours, ${parts.length} parts joined, ${cursor} of ${(ATLAS / CELL) ** 2} cells`);
  }
}

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const document = await io.read(path.join(RAW, 'room_raw.glb'));
const root = document.getRoot();

await document.transform(dedup());
for (const material of root.listMaterials()) {
  for (const texture of [material.getBaseColorTexture(), material.getEmissiveTexture()]) {
    if (texture && !texture.getName().startsWith('m:')) texture.setName('m:' + pictureName(material.getName()));
  }
  material.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null);
}
const roomMesh = root.listNodes().find((node) => node.getName() === 'room')?.getMesh();
if (roomMesh && !process.argv.includes('--no-atlas')) {
  await buildAtlases(document, roomMesh);
  await document.transform(prune({ keepLeaves: true, keepAttributes: true }));
}
// the tiled surfaces the lamp reaches keep their own relief pictures, one per source file
if (RELIEF) {
  const made = new Map();
  const picture = async (label, file, make) => {
    if (!made.has(label)) made.set(label, document.createTexture(label).setImage(await make(file)).setMimeType('image/png'));
    return made.get(label);
  };
  for (const material of root.listMaterials()) {
    const name = material.getName();
    const maps = MAPS[name];
    if (!maps || name.startsWith('atlas_') || !material.getBaseColorTexture()) continue;
    const shared = pictureName(name);
    if (exists(maps.normal)) material.setNormalTexture(await picture('n:' + shared, maps.normal, (file) => sharp(file).removeAlpha().png().toBuffer()));
    if (exists(maps.arm)) {
      const rough = material.getRoughnessFactor();
      material.setMetallicRoughnessTexture(await picture('r:' + shared, maps.arm, (file) => roughnessPicture(file, sizeFor('r:' + shared), rough)));
      material.setRoughnessFactor(1);
    }
  }
}
document.createExtension(EXTTextureWebP).setRequired(true);
const bytes = { m: 0, n: 0, r: 0 };
for (const texture of root.listTextures()) {
  const image = texture.getImage();
  if (!image) continue;
  const label = /^[mnr]:/.test(texture.getName()) ? texture.getName() : 'm:' + texture.getName();
  const limit = sizeFor(label);
  const meta = await sharp(image).metadata();
  const packed = await sharp(image)
    .resize({ width: Math.min(limit, meta.width), height: Math.min(limit, meta.height), fit: 'fill' })
    .webp({ quality: qualityFor(label), alphaQuality: 90, effort: 5, smartSubsample: label.startsWith('n:') })
    .toBuffer();
  texture.setImage(packed).setMimeType('image/webp');
  bytes[label[0]] += packed.length;
}
await document.transform(prune({ keepLeaves: true, keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizeTexcoord: 16, quantizePosition: 16 }));
await io.write(path.join(MODELS, 'room.glb'), document);

await sharp(path.join(RAW, 'lightmap.png')).webp({ quality: 94, effort: 6 }).toFile(path.join(TEXTURES, 'lightmap.webp'));
if (fs.existsSync(path.join(RAW, 'flicker.png'))) await sharp(path.join(RAW, 'flicker.png')).webp({ quality: 88, effort: 6 }).toFile(path.join(TEXTURES, 'flicker.webp'));
fs.copyFileSync(path.join(RAW, 'room.json'), path.join(MODELS, 'room.json'));

const triangles = root.listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce((s, p) => s + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
const megabytes = (count) => (count / 1048576).toFixed(2) + ' MB';
const size = (file) => megabytes(fs.statSync(file).size);
console.log(`room.glb ${size(path.join(MODELS, 'room.glb'))} (colour ${megabytes(bytes.m)}, normal ${megabytes(bytes.n)}, roughness ${megabytes(bytes.r)}, ${root.listTextures().length} pictures, ${root.listMaterials().length} materials, ${Math.round(triangles)} triangles)`);
console.log(`lightmap.webp ${size(path.join(TEXTURES, 'lightmap.webp'))}${fs.existsSync(path.join(TEXTURES, 'flicker.webp')) ? `, flicker.webp ${size(path.join(TEXTURES, 'flicker.webp'))}` : ''}`);
for (const mesh of root.listMeshes()) console.log(' mesh', mesh.getName(), mesh.listPrimitives().length, 'parts', mesh.listPrimitives()[0].listSemantics().join(','));
