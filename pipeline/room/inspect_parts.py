# Prints every mesh part of the named downloaded glTFs (name, bounds, triangles, materials).
# blender --background --factory-startup --python pipeline/room/inspect_parts.py -- <download dir> <id> [<id> ...]
import bpy, sys, os
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
root = args[0]
for name in args[1:]:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(root, name, name + '.gltf'))
    for ob in bpy.context.scene.objects:
        if ob.type != 'MESH':
            continue
        ob.data.calc_loop_triangles()
        pts = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
        lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
        hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
        mats = [s.material.name for s in ob.material_slots if s.material]
        print('PART %-26s %-34s lo(%.2f %.2f %.2f) hi(%.2f %.2f %.2f) tris %6d uv %d %s' % (name, ob.name, lo.x, lo.y, lo.z, hi.x, hi.y, hi.z, len(ob.data.loop_triangles), len(ob.data.uv_layers), mats))
