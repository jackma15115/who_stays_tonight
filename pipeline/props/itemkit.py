# Small tools for build_items.py: meshes from profiles and rods, and paint written as code.
import bpy, bmesh, math
from mathutils import Vector

PI = math.pi


def link(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def from_bmesh(name, bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.shade_smooth()
    return link(name, mesh)


def lathe(name, profile, segments=48):
    """Turn a profile [(r, z), ...] about z. r = 0 closes it in a point."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (2 * PI * i / segments for i in range(segments))])
    for a, b in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new((a[0], b[j], b[i]))
            elif len(b) == 1:
                bm.faces.new((a[i], a[j], b[0]))
            else:
                bm.faces.new((a[i], a[j], b[j], b[i]))
    return from_bmesh(name, bm)


def tube(name, points, radius, sides=8):
    """A rod of one thickness (or one per point) along points, its ends closed."""
    pts = [Vector(p) for p in points]
    radii = radius if isinstance(radius, (list, tuple)) else [radius] * len(pts)
    bm = bmesh.new()
    rings = []
    side = None
    for i, p in enumerate(pts):
        ahead = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if side is None:
            side = ahead.orthogonal().normalized()
        side = (side - ahead * side.dot(ahead)).normalized()
        up = ahead.cross(side)
        rings.append([bm.verts.new(p + (side * math.cos(a) + up * math.sin(a)) * radii[i]) for a in (2 * PI * k / sides for k in range(sides))])
    for a, b in zip(rings, rings[1:]):
        for k in range(sides):
            bm.faces.new((a[k], a[(k + 1) % sides], b[(k + 1) % sides], b[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return from_bmesh(name, bm)


def only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def join(objects, name):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    objects[0].name = objects[0].data.name = name
    return objects[0]


def modifier(obj, kind, **values):
    only(obj)
    mod = obj.modifiers.new(kind, kind)
    for key, value in values.items():
        setattr(mod, key, value)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def unwrap(obj, rect, angle=66, margin=0.015):
    """Lay the surface out flat in the atlas's rectangle (u, v, size)."""
    only(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')
    u, v, size = rect
    layer = obj.data.uv_layers.active.data
    lo = [min(loop.uv[i] for loop in layer) for i in (0, 1)]
    hi = [max(loop.uv[i] for loop in layer) for i in (0, 1)]
    scale = size / max(hi[0] - lo[0], hi[1] - lo[1])
    for loop in layer:
        loop.uv = (u + (loop.uv[0] - lo[0]) * scale, v + (loop.uv[1] - lo[1]) * scale)


class Paint:
    """A material written as code: every method returns a socket."""

    def __init__(self, name):
        self.material = bpy.data.materials.new(name)
        self.material.use_nodes = True
        self.tree = self.material.node_tree
        self.tree.nodes.clear()
        self.out = self.tree.nodes.new('ShaderNodeOutputMaterial')
        self.bsdf = self.tree.nodes.new('ShaderNodeBsdfPrincipled')
        self.tree.links.new(self.bsdf.outputs[0], self.out.inputs[0])
        self.at = self.tree.nodes.new('ShaderNodeTexCoord').outputs['Object']

    def put(self, socket, value):
        if isinstance(value, bpy.types.NodeSocket):
            self.tree.links.new(value, socket)
        elif isinstance(value, (tuple, list)) and socket.type == 'RGBA':
            socket.default_value = (*value, 1.0) if len(value) == 3 else value
        else:
            socket.default_value = value

    def node(self, kind, inputs, output=0, **settings):
        node = self.tree.nodes.new(kind)
        for key, value in settings.items():
            setattr(node, key, value)
        for key, value in inputs.items():
            self.put(node.inputs[key], value)
        return node.outputs[output]

    def math(self, op, a, b=0.0, c=0.0, clamp=False):
        return self.node('ShaderNodeMath', {0: a, 1: b, 2: c}, operation=op, use_clamp=clamp)

    def add(self, *values):
        total = values[0]
        for value in values[1:]:
            total = self.math('ADD', total, value)
        return total

    def times(self, *values):
        total = values[0]
        for value in values[1:]:
            total = self.math('MULTIPLY', total, value)
        return total

    def less(self, value):
        """1 - value"""
        return self.math('SUBTRACT', 1.0, value)

    def noise(self, scale, detail=4.0, rough=0.55, warp=0.0, at=None):
        return self.node('ShaderNodeTexNoise', {'Vector': at or self.at, 'Scale': scale, 'Detail': detail, 'Roughness': rough, 'Distortion': warp})

    def cells(self, scale, feature='F1', at=None, random=1.0):
        return self.node('ShaderNodeTexVoronoi', {'Vector': at or self.at, 'Scale': scale, 'Randomness': random}, feature=feature)

    def step(self, value, low, high):
        """0 at low, 1 at high (which may be the smaller one), soft at both ends."""
        if low > high:
            return self.less(self.step(value, high, low))
        return self.node('ShaderNodeMapRange', {'Value': value, 'From Min': low, 'From Max': high}, interpolation_type='SMOOTHSTEP')

    def mix(self, share, a, b):
        node = self.tree.nodes.new('ShaderNodeMix')
        node.data_type = 'RGBA'
        self.put(node.inputs[0], share)
        self.put(node.inputs[6], a)
        self.put(node.inputs[7], b)
        return node.outputs[2]

    def blend(self, share, a, b):
        return self.add(self.times(a, self.less(share)), self.times(b, share))

    def axis(self, name, at=None):
        return self.node('ShaderNodeSeparateXYZ', {0: at or self.at}, output='XYZ'.index(name))

    def scaled(self, x, y, z):
        return self.node('ShaderNodeVectorMath', {0: self.at, 1: (x, y, z)}, operation='MULTIPLY')

    def off(self, spot, squash=(1, 1, 1)):
        """How far a point is from `spot`, in metres; `squash` stretches the measure along an axis."""
        apart = self.node('ShaderNodeVectorMath', {0: self.at, 1: spot}, operation='SUBTRACT')
        apart = self.node('ShaderNodeVectorMath', {0: apart, 1: squash}, operation='MULTIPLY')
        return self.node('ShaderNodeVectorMath', {0: apart}, output=1, operation='LENGTH')

    def picture(self, image, vector):
        node = self.tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        node.extension = 'CLIP'
        self.tree.links.new(vector, node.inputs[0])
        return node

    def finish(self, color, rough, metal=0.0, height=None, depth=0.001):
        self.put(self.bsdf.inputs['Base Color'], color)
        self.put(self.bsdf.inputs['Roughness'], rough)
        self.put(self.bsdf.inputs['Metallic'], metal)
        if height is not None:
            self.put(self.bsdf.inputs['Normal'], self.node('ShaderNodeBump', {'Height': height, 'Distance': depth, 'Strength': 1.0}))
        return self.material


def srgb(value):
    value = value.lstrip('#')
    out = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in out)
