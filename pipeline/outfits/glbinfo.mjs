import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
  const m = p.getMaterial();
  console.log(mesh.getName(), m?.getName(), m?.getBaseColorFactor().map((x) => x.toFixed(3)).join(','), 'rough', m?.getRoughnessFactor(), 'metal', m?.getMetallicFactor(), 'emis', m?.getEmissiveFactor().join(','), 'attrs', p.listSemantics().join(' '), 'verts', p.getAttribute('POSITION').getCount());
}
console.log('skins', doc.getRoot().listSkins().map((s) => s.listJoints().length));
