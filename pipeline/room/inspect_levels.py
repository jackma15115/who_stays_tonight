# Lists the heights of the large upward-facing surfaces of downloaded models (shelf levels, table tops).
# blender --background --factory-startup --python pipeline/room/inspect_levels.py -- <download dir> <id>[:scale] ...
import bpy, sys, os
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
root = args[0]
for item in args[1:]:
    name, _, scale = item.partition(':')
    scale = float(scale or 1)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(root, name, name + '.gltf'))
    bpy.context.view_layer.update()
    levels = {}
    lo = Vector((1e9, 1e9, 1e9)); hi = -lo
    for ob in bpy.context.scene.objects:
        if ob.type != 'MESH':
            continue
        m = ob.matrix_world
        for p in ob.data.polygons:
            n = (m.to_3x3() @ p.normal).normalized()
            c = m @ p.center
            lo = Vector(map(min, lo, c)); hi = Vector(map(max, hi, c))
            if n.z > 0.95:
                key = round(c.z * scale, 2)
                levels[key] = levels.get(key, 0) + p.area * scale * scale
    big = sorted((z, a) for z, a in levels.items() if a > 0.02)
    print('LEVELS %-26s x[%.2f %.2f] y[%.2f %.2f] %s' % (name, lo.x * scale, hi.x * scale, lo.y * scale, hi.y * scale, ' '.join('%.2f(%.2f)' % (z, a) for z, a in big)))
