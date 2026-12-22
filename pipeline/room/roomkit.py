# Helpers for build_room.py: materials, a small mesh builder, and the loader for downloaded CC0 models.
# Everything here works in Blender coordinates: x is the game's x, y is the game's -z, z is up.
import bpy, bmesh, os, math, re
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
DOWNLOADS = os.path.join(ROOT, '.tools', 'dl', 'room')
TEXTURES = os.path.join(ROOT, '.tools', 'dl', 'polyhaven')

MATS = {}
TINTS = {}  # material name -> linear colour the game multiplies the texture with
ROUGH = {}  # material name -> (roughness, metalness)
MAPS = {}   # material name -> {'normal': file, 'arm': file, 'rough': file}: relief pictures the packer adds to the export


def srgb(value):
    def lin(c):
        c /= 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin((value >> 16) & 255), lin((value >> 8) & 255), lin(value & 255))


def principled(material):
    return next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')


def flat(name, color, rough=0.6, metal=0.0, emit=0.0, emit_color=None):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = principled(m)
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit > 0:
        b.inputs['Emission Color'].default_value = (*(emit_color or color), 1)
        b.inputs['Emission Strength'].default_value = emit
    MATS[name] = m
    ROUGH[name] = (rough, metal)
    return m


def textured(name, source, rough=0.8, metal=0.0, tint=None, alpha=False, emit=0.0):
    """A material whose colour comes from a picture: `source` is a file path or a loaded image."""
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = principled(m)
    t = nt.nodes.new('ShaderNodeTexImage')
    t.name = 'BASE'
    t.image = bpy.data.images.load(source, check_existing=True) if isinstance(source, str) else source
    if tint:
        mix = nt.nodes.new('ShaderNodeMix')
        mix.name = 'TINT'
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 1.0
        nt.links.new(t.outputs['Color'], mix.inputs[6])
        mix.inputs[7].default_value = (*tint, 1)
        nt.links.new(mix.outputs[2], b.inputs['Base Color'])
        TINTS[name] = tint
    else:
        nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if alpha:
        nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
        m.blend_method = 'CLIP'
    if emit > 0:
        nt.links.new(t.outputs['Color'], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = emit
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    MATS[name] = m
    ROUGH[name] = (rough, metal)
    return m


def untint_for_export():
    """The exporter writes a plain texture; the game applies the tints listed in room.json."""
    for name in TINTS:
        m = MATS[name]
        nt = m.node_tree
        mix = nt.nodes.get('TINT')
        if mix:
            nt.links.new(nt.nodes['BASE'].outputs['Color'], principled(m).inputs['Base Color'])
            nt.nodes.remove(mix)


def rot_z(angle):
    return Matrix.Rotation(angle, 4, 'Z')


def rot_x(angle):
    return Matrix.Rotation(angle, 4, 'X')


def rot_y(angle):
    return Matrix.Rotation(angle, 4, 'Y')


def move(x, y, z):
    return Matrix.Translation((x, y, z))


class Builder:
    """Collects bevelled boxes, cylinders and quads into one mesh with a slot for each material."""

    def __init__(self):
        self.bm = bmesh.new()
        self.bm.loops.layers.uv.new('UVMap')
        self.bm.faces.layers.int.new('mapped')
        self.mats = []

    def _slot(self, material):
        if material not in self.mats:
            self.mats.append(material)
        return self.mats.index(material)

    def _take(self, tmp, material, matrix=None):
        slot = self._slot(material)
        for f in tmp.faces:
            f.material_index = slot
        if matrix is not None:
            bmesh.ops.transform(tmp, matrix=matrix, verts=tmp.verts[:])
        me = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me)
        tmp.free()
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)

    @staticmethod
    def _tmp():
        tmp = bmesh.new()
        tmp.loops.layers.uv.new('UVMap')
        tmp.faces.layers.int.new('mapped')
        return tmp

    @staticmethod
    def _matrix(at, rot, m):
        out = Matrix.Translation(Vector(at))
        if rot is not None:
            out = out @ rot
        return m @ out if m is not None else out

    def box(self, material, size, at=(0, 0, 0), bevel=0.0, segs=1, rot=None, m=None):
        tmp = self._tmp()
        bmesh.ops.create_cube(tmp, size=1.0)
        bmesh.ops.scale(tmp, vec=Vector(size), verts=tmp.verts[:])
        if bevel > 0:
            bmesh.ops.bevel(tmp, geom=tmp.edges[:], offset=bevel, offset_type='OFFSET', segments=segs, profile=0.5, affect='EDGES')
        self._take(tmp, material, self._matrix(at, rot, m))

    def cyl(self, material, r1, r2, height, at=(0, 0, 0), segs=16, rot=None, cap=True, bevel=0.0, m=None):
        """A cylinder or cone along z, centred on `at`; r1 is the bottom radius."""
        tmp = self._tmp()
        bmesh.ops.create_cone(tmp, cap_ends=cap, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=height)
        if bevel > 0 and cap:
            rim = [e for e in tmp.edges if len(e.link_faces) == 2 and any(len(f.verts) > 4 for f in e.link_faces)]
            bmesh.ops.bevel(tmp, geom=rim, offset=bevel, offset_type='OFFSET', segments=1, profile=0.5, affect='EDGES')
        self._take(tmp, material, self._matrix(at, rot, m))

    def ball(self, material, radius, at=(0, 0, 0), scale=(1, 1, 1), u=12, v=8, rot=None, m=None):
        tmp = self._tmp()
        bmesh.ops.create_uvsphere(tmp, u_segments=u, v_segments=v, radius=radius)
        self._take(tmp, material, self._matrix(at, rot, m) @ Matrix.Diagonal((*scale, 1)))

    def quad(self, material, corners, uvs=None, matrix=None, facing=None):
        """One face from four corners given anticlockwise as seen from its front; `uvs` pins its picture.

        With `facing` the winding is turned over if the face would look away from that direction.
        """
        tmp = self._tmp()
        corners = [Vector(c) for c in corners]
        if facing is not None and (corners[1] - corners[0]).cross(corners[3] - corners[0]).dot(Vector(facing)) < 0:
            corners.reverse()
            uvs = list(reversed(uvs)) if uvs is not None else None
        verts = [tmp.verts.new(c) for c in corners]
        face = tmp.faces.new(verts)
        if uvs is not None:
            layer = tmp.loops.layers.uv['UVMap']
            for loop, uv in zip(face.loops, uvs):
                loop[layer].uv = uv
            face[tmp.faces.layers.int['mapped']] = 1
        self._take(tmp, material, matrix)

    def lathe(self, material, profile, segs=48, uv=None, span=1.0, repeat=1.0, vscale=1.0, into=None, m=None):
        """Turns a profile of (radius, z) points about the z axis, with shared corners so it shades smooth.

        List the profile anticlockwise around the solid's section (out along the bottom, up the outside, in
        along the top): faces then look away from the solid. `uv` is None for the usual box mapping,
        'planar' for one picture seen from above across `span` metres, or 'ring' for a picture that runs
        round `repeat` times with v growing along the profile by `vscale` per metre. `into` (u0, v0, u1, v1)
        puts those coordinates inside one rectangle of a sheet of pictures.
        """
        tmp = self._tmp()
        layer = tmp.loops.layers.uv['UVMap']
        mapped = tmp.faces.layers.int['mapped']
        rings = []
        for r, z in profile:
            if r <= 1e-6:
                rings.append([tmp.verts.new((0, 0, z))] * segs)
            else:
                rings.append([tmp.verts.new((r * math.cos(2 * math.pi * i / segs), r * math.sin(2 * math.pi * i / segs), z)) for i in range(segs)])
        length = [0.0]
        for (r0, z0), (r1, z1) in zip(profile, profile[1:]):
            length.append(length[-1] + math.hypot(r1 - r0, z1 - z0))
        for k in range(len(profile) - 1):
            low, high = rings[k], rings[k + 1]
            for i in range(segs):
                j = (i + 1) % segs
                corners = [(low[i], k, i), (low[j], k, i + 1), (high[j], k + 1, i + 1), (high[i], k + 1, i)]
                unique = []
                for corner in corners:
                    if all(corner[0] is not other[0] for other in unique):
                        unique.append(corner)
                if len(unique) < 3:
                    continue
                try:
                    face = tmp.faces.new([c[0] for c in unique])
                except ValueError:
                    continue
                if uv:
                    face[mapped] = 1
                    for loop, (vert, ring, seg) in zip(face.loops, unique):
                        if uv == 'planar':
                            u, v = vert.co.x / span + 0.5, vert.co.y / span + 0.5
                        else:
                            u, v = seg / segs * repeat, length[ring] * vscale
                        if into:
                            u, v = into[0] + u * (into[2] - into[0]), into[1] + v * (into[3] - into[1])
                        loop[layer].uv = (u, v)
        self._take(tmp, material, m)

    def tube(self, material, points, radius, segs=5, m=None):
        """A cable through `points`: one thin cylinder for each stretch."""
        up = Vector((0, 0, 1))
        for a, b in zip(points, points[1:]):
            a, b = Vector(a), Vector(b)
            d = b - a
            if d.length < 1e-5:
                continue
            turn = up.rotation_difference(d.normalized()).to_matrix().to_4x4()
            tmp = self._tmp()
            bmesh.ops.create_cone(tmp, cap_ends=False, segments=segs, radius1=radius, radius2=radius, depth=d.length * 1.04)
            matrix = Matrix.Translation((a + b) / 2) @ turn
            self._take(tmp, material, m @ matrix if m is not None else matrix)

    def finish(self, name, uv_scale=1.0, sharp=42.0, weighted=True, lightmap=True, weld=False):
        """Makes the object: box-maps every face without its own picture coordinates and adds the lightmap layer.

        `weld` joins corners that lie on each other, so a surface built from separate faces shades as one.
        """
        bm = self.bm
        if weld:
            bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.00002)
        layer = bm.loops.layers.uv['UVMap']
        mapped = bm.faces.layers.int['mapped']
        for f in bm.faces:
            f.smooth = True
            if f[mapped]:
                continue
            n = f.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in f.loops:
                p = loop.vert.co
                if az >= ax and az >= ay:
                    uv = (p.x, p.y)
                elif ax >= ay:
                    uv = (p.y, p.z)
                else:
                    uv = (p.x, p.z)
                loop[layer].uv = (uv[0] * uv_scale, uv[1] * uv_scale)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for material in self.mats:
            me.materials.append(material)
        me.set_sharp_from_angle(angle=math.radians(sharp))
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        if weighted:
            activate(ob)
            mod = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
            mod.keep_sharp = True
            mod.weight = 100
            bpy.ops.object.modifier_apply(modifier='wn')
        me.uv_layers.new(name='lm')
        me.uv_layers['UVMap'].active_render = True
        if lightmap:
            unwrap_lightmap(ob)
        return ob


def activate(ob):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob


def unwrap_lightmap(ob):
    """Gives the 'lm' layer its own non-overlapping islands."""
    activate(ob)
    me = ob.data
    me.uv_layers.active = me.uv_layers['lm']
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.002, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    me.uv_layers.active = me.uv_layers['UVMap']
    me.uv_layers['UVMap'].active_render = True


def base_image(material):
    """The picture feeding a downloaded material's colour, and whether it carries transparency."""
    b = principled(material)
    seen = set()
    stack = [l.from_node for l in b.inputs['Base Color'].links]
    image = None
    while stack:
        node = stack.pop()
        if node in seen:
            continue
        seen.add(node)
        if node.type == 'TEX_IMAGE' and node.image:
            image = node.image
            break
        for socket in node.inputs:
            stack.extend(l.from_node for l in socket.links)
    alpha = bool(b.inputs['Alpha'].links)
    return image, alpha


def relief_images(material):
    """The normal map and the occlusion-roughness-metal picture of a downloaded material, as file paths."""
    out = {}

    def picture(socket):
        seen = set()
        stack = [l.from_node for l in socket.links]
        while stack:
            node = stack.pop()
            if node in seen:
                continue
            seen.add(node)
            if node.type == 'TEX_IMAGE' and node.image:
                return bpy.path.abspath(node.image.filepath or node.image.filepath_raw)
            for inner in node.inputs:
                stack.extend(l.from_node for l in inner.links)
        return None

    b = principled(material)
    normal = picture(b.inputs['Normal'])
    if normal:
        out['normal'] = normal
    arm = picture(b.inputs['Roughness'])
    if arm:
        out['arm'] = arm
    return out


def load_asset(asset, parts=None, scale=1.0, tris=None, rough=0.6, metal=0.0, centre=True, name=None, special=None, unwrap=False):
    """Imports one downloaded glTF, keeps the named parts, joins, rescales, thins it out and simplifies its materials.

    `special` maps a part of a material's name to a ready material (glass, lamp glow).
    """
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(DOWNLOADS, asset, asset + '.gltf'))
    bpy.context.view_layer.update()
    new = [o for o in bpy.data.objects if o not in before]
    keep = [o for o in new if o.type == 'MESH' and (parts is None or o.name.split('.')[0] in parts)]
    if not keep:
        raise RuntimeError('no parts kept for ' + asset)
    for o in keep:
        world = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = Matrix.Identity(4)
        o.data.transform(world)
    for o in new:
        if o not in keep:
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in keep:
        o.select_set(True)
    bpy.context.view_layer.objects.active = keep[0]
    if len(keep) > 1:
        bpy.ops.object.join()
    ob = keep[0]
    ob.name = name or asset
    me = ob.data
    s = scale if isinstance(scale, (tuple, list)) else (scale, scale, scale)
    me.transform(Matrix.Diagonal((*s, 1)))
    if centre:
        xs = [v.co.x for v in me.vertices]
        ys = [v.co.y for v in me.vertices]
        zs = [v.co.z for v in me.vertices]
        me.transform(Matrix.Translation((-(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2, -min(zs))))
    me.calc_loop_triangles()
    count = len(me.loop_triangles)
    if tris and count > tris * 1.15:
        activate(ob)
        mod = ob.modifiers.new('thin', 'DECIMATE')
        mod.ratio = tris / count
        bpy.ops.object.modifier_apply(modifier='thin')
        if 'custom_normal' in me.attributes:
            me.attributes.remove(me.attributes['custom_normal'])
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(48))
    for slot in ob.material_slots:
        source = slot.material
        base = re.sub(r'\.\d+$', '', source.name)
        ready = None
        for key, material in (special or {}).items():
            if key in base:
                ready = material
        if ready is None:
            key = 'ph_' + base
            if key in MATS:
                ready = MATS[key]
            else:
                picture, alpha = base_image(source)
                ready = textured(key, picture, rough=rough, metal=metal, alpha=alpha) if picture else flat(key, (0.3, 0.3, 0.3), rough, metal)
                if picture:
                    MAPS[key] = relief_images(source)
        slot.material = ready
    while len(me.uv_layers) > 1:
        me.uv_layers.remove(me.uv_layers[-1])
    me.uv_layers[0].name = 'UVMap'
    me.uv_layers.new(name='lm')
    me.uv_layers['UVMap'].active_render = True
    if unwrap:
        unwrap_lightmap(ob)
    return ob
