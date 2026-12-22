import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
await MeshoptDecoder.ready;
const doc = await io.read(process.argv[2]);
const rows = [];
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const m = prim.getMaterial();
    const tex = m.getBaseColorTexture();
    const uv = prim.getAttribute('TEXCOORD_0');
    let range = '';
    if (uv) { const lo = uv.getMin([]), hi = uv.getMax([]); range = lo.map((v) => v.toFixed(2)).join(',') + ' .. ' + hi.map((v) => v.toFixed(2)).join(','); }
    const size = tex ? tex.getSize() : null;
    rows.push([mesh.getName(), m.getName(), prim.getIndices().getCount() / 3, tex ? size.join('x') : '-', m.getAlphaMode(), m.getRoughnessFactor().toFixed(2), m.getEmissiveFactor().join(','), range]);
  }
}
rows.sort((a, b) => b[2] - a[2]);
for (const r of rows) console.log(r.join(' | '));
console.log(rows.length, 'primitives');
