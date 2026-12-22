# Prints size, triangle count and materials of every downloaded glTF.
# blender --background --factory-startup --python pipeline/room/inspect_assets.py -- <download dir>
import bpy, sys, os
from mathutils import Vector

root = sys.argv[sys.argv.index('--') + 1]
for name in sorted(os.listdir(root)):
    path = os.path.join(root, name, name + '.gltf')
    if not os.path.isfile(path):
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9)); tris = 0; mats = set(); parts = 0
    for ob in bpy.context.scene.objects:
        if ob.type != 'MESH':
            continue
        parts += 1
        ob.data.calc_loop_triangles()
        tris += len(ob.data.loop_triangles)
        for slot in ob.material_slots:
            if slot.material: mats.add(slot.material.name)
        for corner in ob.bound_box:
            p = ob.matrix_world @ Vector(corner)
            lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
    size = hi - lo
    print('ASSET %-30s x %.2f y %.2f z %.2f  lo(%.2f %.2f %.2f) tris %6d parts %2d mats %s' % (name, size.x, size.y, size.z, lo.x, lo.y, lo.z, tris, parts, sorted(mats)))
