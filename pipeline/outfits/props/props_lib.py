"""Scripted pieces for the outfit line: every mesh here is put together from boxes, tubes, sheets and beads.

Nothing is downloaded and no picture is traced. The watch and the ring are plain designs of our own.

Two kinds of piece:
  rigid    one small object that follows a single bone (a hairpin, horns, the chest light)
  fitted   a loop, a wrap or a sheet laid on one wearer's clothed body (a necklace, the bandolier, a capelet),
           skinned by taking each vertex's bone weights from the nearest point of the body or garment under it

`Build` puts meshes together, `Wearer` and `Shell` read a character built by pipeline/blender/build_character.py
(its character.blend). Units are metres; the character faces -Y, its left is +X, up is +Z.
"""
import json
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc

HERE = os.path.dirname(os.path.abspath(__file__))
TEXTURES = os.path.join(os.path.dirname(HERE), "textures")
X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))


# ------------------------------------------------------------------ materials
def srgb(colour):
    return tuple((int(colour[i : i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5))


def material(name, colour, roughness=0.6, metallic=0.0, emission=None, strength=0.0, two_sided=False, texture=None, normal=None, normal_strength=1.0):
    """A material by name, made once. `texture` and `normal` are file names in pipeline/outfits/textures."""
    found = bpy.data.materials.get(name)
    if found:
        return found
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = not two_sided
    tree = mat.node_tree
    shader = tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*srgb(colour), 1.0)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    if emission:
        shader.inputs["Emission Color"].default_value = (*srgb(emission), 1.0)
        shader.inputs["Emission Strength"].default_value = strength
    if texture:
        image = tree.nodes.new("ShaderNodeTexImage")
        image.image = bpy.data.images.load(os.path.join(TEXTURES, texture), check_existing=True)
        tree.links.new(image.outputs["Color"], shader.inputs["Base Color"])
    if normal:
        image = tree.nodes.new("ShaderNodeTexImage")
        image.image = bpy.data.images.load(os.path.join(TEXTURES, normal), check_existing=True)
        image.image.colorspace_settings.name = "Non-Color"
        bump = tree.nodes.new("ShaderNodeNormalMap")
        bump.inputs["Strength"].default_value = normal_strength
        tree.links.new(image.outputs["Color"], bump.inputs["Color"])
        tree.links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    return mat


def cloth(colour, roughness=0.8, name=None):
    """A plain two-sided cloth colour: sheets have no thickness, both sides show."""
    return material(name or f"outfit_cloth_{colour[1:]}", colour, roughness, two_sided=True)


def solid(colour, roughness=0.6, metallic=0.0, name=None):
    return material(name or f"outfit_solid_{colour[1:]}", colour, roughness, metallic)


# The names are what the game sees: `outfit_light` is the one it drives (colour and strength of the glow).
M = {
    "gold": lambda: material("outfit_gold", "#d9b24a", 0.28, 1.0),
    "steel": lambda: material("outfit_steel", "#b9bcc2", 0.3, 1.0),
    "bone": lambda: material("outfit_bone", "#e6dcc4", 0.6),
    "tooth": lambda: material("outfit_tooth", "#f1e8cf", 0.45),
    "cord": lambda: material("outfit_cord", "#4a2f1c", 0.85),
    "pearl": lambda: material("outfit_pearl", "#efe9df", 0.22),
    "gem": lambda: material("outfit_gem", "#7a1f3a", 0.08),
    "pcb": lambda: material("outfit_pcb", "#1f8a47", 0.5),
    "chip": lambda: material("outfit_chip", "#0c0c0e", 0.4),
    "light_off": lambda: material("outfit_light_bar_off", "#dfe6ee", 0.45),
    "spreader": lambda: material("outfit_heat_spreader", "#24262b", 0.35, 0.9),
    "light": lambda: material("outfit_light", "#5a100c", 0.4, 0.0, "#ff2a1e", 3.0),
    "strap": lambda: material("outfit_strap", "#3b2a1c", 0.75),
    "lanyard": lambda: material("outfit_lanyard", "#1e4fa3", 0.7, two_sided=True),
    "card": lambda: material("outfit_badge_card", "#f4f4f1", 0.5),
    "card_band": lambda: material("outfit_badge_band", "#1e4fa3", 0.5),
    "card_photo": lambda: material("outfit_badge_photo", "#8d9299", 0.6),
    "ink": lambda: material("outfit_ink", "#2a2a2e", 0.6),
    "dial": lambda: material("outfit_watch_dial", "#efe4c8", 0.35),
    "fur_brown": lambda: material("outfit_fur_brown", "#7a5a3a", 0.92, two_sided=True, texture="fur_brown_diff.png", normal="fur_nor.png"),
    "fur_cream": lambda: material("outfit_fur_cream", "#d8c8a8", 0.92, two_sided=True, texture="fur_cream_diff.png", normal="fur_nor.png"),
    "fur_grey": lambda: material("outfit_fur_grey", "#8a8680", 0.92, two_sided=True, texture="fur_grey_wolf_diff.png", normal="fur_nor.png"),
    "hide": lambda: material("outfit_hide", "#a07850", 0.9, two_sided=True, texture="hide_diff.png", normal="hide_nor.png"),
    "hide_spotted": lambda: material("outfit_hide_spotted", "#c9a25a", 0.9, two_sided=True, texture="hide_spotted_diff.png", normal="hide_nor.png"),
}


# ------------------------------------------------------------------ frames
def frame(origin, x_axis, y_axis, z_axis):
    """4x4 matrix with the given axes as columns."""
    m = Matrix.Identity(4)
    for i, axis in enumerate((x_axis, y_axis, z_axis)):
        for r in range(3):
            m[r][i] = axis[r]
    for r in range(3):
        m[r][3] = origin[r]
    return m


def facing(origin, normal, along=X):
    """A frame at `origin` whose -Y looks along `normal` (a piece modelled facing -Y then faces outwards) and whose X follows `along`."""
    out = Vector(normal).normalized()
    x = Vector(along) - out * Vector(along).dot(out)
    x = x.normalized() if x.length > 1e-6 else out.orthogonal().normalized()
    z = x.cross(-out).normalized()
    return frame(origin, x, -out, z)


def scale3(x, y, z):
    return Matrix.Diagonal((x, y, z, 1.0))


def move(x, y, z):
    return Matrix.Translation((x, y, z))


def turn(degrees, axis):
    return Matrix.Rotation(math.radians(degrees), 4, axis)


# ------------------------------------------------------------------ putting meshes together
class Build:
    """One mesh under construction. Every piece added is its own island with its own material."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.anchor = self.bm.verts.layers.float_vector.new("anchor")
        self.anchored = self.bm.verts.layers.int.new("anchored")
        self.materials = []
        self._element = None
        # Which vertices a call made is never read from their index: an operator that removes vertices (the sphere
        # welds its poles) leaves gaps that the next vertices fill, so index order is not the order of making. A first
        # version went by index and gave part of one flower the bones of the flower made before it.
        self.born = self.bm.verts.layers.int.new("born")  # the tick a vertex was first seen at
        self.wid = self.bm.verts.layers.int.new("wid")  # which entry of _sets it holds, plus one
        self._clock = 1
        self._sets = []  # bone weights given by the piece itself
        self.explicit = {}  # vertex index -> bone weights; filled by finish()

    def _stamp(self):
        """Everything not seen before takes the current tick; returns the tick of what is made from now on."""
        for v in self.bm.verts:
            if v[self.born] == 0:
                v[self.born] = self._clock
        self._clock += 1
        return self._clock

    def _since(self, tick):
        self._stamp()
        return [v for v in self.bm.verts if v[self.born] >= tick]

    def _give(self, v, weights):
        self._sets.append(weights)
        v[self.wid] = len(self._sets)

    # ---- bone weights the piece gives itself (instead of taking them from the surface under it)
    def mark(self):
        return self._stamp()

    def weigh(self, start, weights):
        """Every vertex made since `start` (from mark()) gets `weights`: a dict, or a function of the vertex position."""
        for v in self._since(start):
            self._give(v, weights(v.co) if callable(weights) else weights)

    def _own(self, verts, weights):
        if weights is not None:
            for v in verts:
                self._give(v, weights)

    # a rigid piece: all its vertices take the bone weights found at one point (a bead, a RAM stick)
    def begin(self, anchor=None, bones=None):
        """Start a rigid element: it follows the surface at `anchor`, or the given bones."""
        self._element = (self._stamp(), None if anchor is None else Vector(anchor), bones)

    def end(self):
        start, anchor, bones = self._element
        for v in self._since(start):
            if bones is not None:
                self._give(v, bones)
            else:
                v[self.anchor] = anchor
                v[self.anchored] = 1
        self._element = None

    def _paint(self, faces, mat, smooth):
        if mat not in self.materials:
            self.materials.append(mat)
        index = self.materials.index(mat)
        for face in faces:
            face.material_index = index
            face.smooth = smooth

    def _made(self, result, mat, smooth):
        self._paint({f for v in result["verts"] for f in v.link_faces}, mat, smooth)

    def box(self, matrix, size, mat):
        self._made(bmesh.ops.create_cube(self.bm, size=1.0, matrix=matrix @ scale3(*size), calc_uvs=True), mat, False)

    def cone(self, matrix, r1, r2, depth, segments, mat, smooth=True):
        """Along the matrix's Z, centred."""
        self._made(bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r1, radius2=max(r2, 1e-5), depth=depth, matrix=matrix, calc_uvs=True), mat, smooth)

    def ball(self, matrix, radius, mat, u=8, v=5, smooth=True):
        self._made(bmesh.ops.create_uvsphere(self.bm, u_segments=u, v_segments=v, radius=radius, matrix=matrix, calc_uvs=True), mat, smooth)

    def prism(self, matrix, outline, thickness, mat, back=None):
        """A flat shape cut from a plate: `outline` is (x, z) pairs in the matrix's XZ plane, the front faces -Y."""
        n = len(outline)
        front = [self.bm.verts.new(matrix @ Vector((x, -thickness / 2, z))) for x, z in outline]
        rear = [self.bm.verts.new(matrix @ Vector((x, thickness / 2, z))) for x, z in outline]
        faces = [self.bm.faces.new(front)]
        faces += [self.bm.faces.new((front[i], front[(i + 1) % n], rear[(i + 1) % n], rear[i])) for i in range(n)]
        self._paint(faces, mat, False)
        self._paint([self.bm.faces.new(rear[::-1])], back or mat, False)

    def sheet(self, rows, mat, closed=False, smooth=True, uv_scale=(1.0, 1.0), weights=None):
        """A grid of quads through rows of points (all rows the same length). `closed` joins the ends of each row.
        `weights` is a grid of bone weights like `rows`."""
        grid = [[self.bm.verts.new(Vector(p)) for p in row] for row in rows]
        n = len(rows[0])
        if weights is not None:
            for vrow, wrow in zip(grid, weights):
                for v, wt in zip(vrow, wrow):
                    self._give(v, wt)
        faces = []
        for r in range(len(rows) - 1):
            for c in range(n if closed else n - 1):
                c1 = (c + 1) % n
                face = self.bm.faces.new((grid[r][c], grid[r][c1], grid[r + 1][c1], grid[r + 1][c]))
                u0, u1 = c / n, (c + 1) / n
                v0, v1 = r / (len(rows) - 1), (r + 1) / (len(rows) - 1)
                for loop, (u, v) in zip(face.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                    loop[self.uv].uv = (u * uv_scale[0], v * uv_scale[1])
                faces.append(face)
        self._paint(faces, mat, smooth)

    def frill(self, points, downs, outs, width, amp, mat, closed=False, rows=2):
        """A ruffle hanging from a path: it falls `width` along `downs` and zigzags `amp` along `outs`."""
        n = len(points)
        grid = []
        for k in range(rows + 1):
            t = k / rows
            grid.append([Vector(points[i]) + Vector(downs[i]) * (width * t) + Vector(outs[i]) * (amp * t * (1 if i % 2 else -1)) for i in range(n)])
        self.sheet(grid, mat, closed=closed, smooth=False)

    def ruffle(self, points, downs, outs, width, amp, mat, closed=False, waves=None, wave=0.03, rows=3, flare=0.0, weights=None, hem=0.0, phase=0.0):
        """A soft ruffle hanging from a path: it falls `width` along `downs` and swings `amp` in and out along `outs` in
        round waves (about `wave` metres long each, or `waves` of them), smooth, with a rolled edge `hem` thick.
        `flare` leans the whole ruffle outwards."""
        pts = [Vector(p) for p in points]
        n = len(pts)
        total = path_length(pts, closed)
        waves = waves or max(3, round(total / wave))
        per = 6
        count = waves * per + (0 if closed else 1)
        ring = pts + [pts[0]] if closed else pts
        lengths = [0.0]
        for a, b in zip(ring, ring[1:]):
            lengths.append(lengths[-1] + (b - a).length)

        def at(d):
            j = 0
            while j < len(ring) - 2 and lengths[j + 1] < d:
                j += 1
            span = lengths[j + 1] - lengths[j]
            f = 0.0 if span < 1e-9 else min(1.0, (d - lengths[j]) / span)
            k = (j + 1) % n
            wt = None
            if weights is not None:
                wt = weights[j] if f < 0.5 else weights[k]
            return ring[j].lerp(ring[j + 1], f), Vector(downs[j]).lerp(Vector(downs[k]), f).normalized(), Vector(outs[j]).lerp(Vector(outs[k]), f).normalized(), wt

        samples = [at(total * i / (count if closed else count - 1)) for i in range(count)]
        grid, wgrid = [], []
        for r in range(rows + 1):
            t = r / rows
            row = []
            for i, (p, down, out, _) in enumerate(samples):
                swing = math.sin(2 * math.pi * i / per + phase) * amp * t ** 0.8
                row.append(p + down * (width * t) + out * (swing + flare * width * t))
            grid.append(row)
            wgrid.append([wt for _, _, _, wt in samples])
        self.sheet(grid, mat, closed=closed, smooth=True, weights=wgrid if weights is not None else None, uv_scale=(waves, 1.0))
        if hem:
            self.tube(grid[-1], hem, 4, mat, closed=closed, weights=wgrid[-1] if weights is not None else None)
        return grid

    def _frames(self, pts, closed, up):
        n = len(pts)
        tangents = []
        for i in range(n):
            a = pts[i - 1] if (i > 0 or closed) else pts[i]
            b = pts[(i + 1) % n] if (i < n - 1 or closed) else pts[i]
            t = b - a
            tangents.append(t.normalized() if t.length > 1e-9 else Z.copy())
        normal = Vector(up) if up is not None else tangents[0].orthogonal()
        frames = []
        for t in tangents:
            normal = normal - t * normal.dot(t)
            normal = normal.normalized() if normal.length > 1e-6 else t.orthogonal().normalized()
            frames.append((normal.copy(), t.cross(normal).normalized(), t))
        slip = 0.0
        if closed:
            # carried once round, the frame comes back turned: spread that turn over the loop so the seam closes
            n0, b0, t0 = frames[0]
            back = normal - t0 * normal.dot(t0)
            if back.length > 1e-6:
                back.normalize()
                slip = math.atan2(back.dot(b0), back.dot(n0))
        return frames, slip

    def tube(self, points, radii, sides, mat, closed=False, caps=True, smooth=True, twist=0.0, squash=1.0, up=None, uv_scale=(1.0, 1.0), weights=None):
        """A tube through `points`. `squash` flattens it across the frame's normal."""
        pts = [Vector(p) for p in points]
        n = len(pts)
        if not hasattr(radii, "__len__"):
            radii = [radii] * n
        frames, slip = self._frames(pts, closed, up)
        rings = []
        length = 0.0
        for i in range(n):
            if i:
                length += (pts[i] - pts[i - 1]).length
            normal, side, _ = frames[i]
            spin = twist * i - slip * i / n
            ring = []
            for s in range(sides):
                angle = 2 * math.pi * s / sides + spin
                ring.append(self.bm.verts.new(pts[i] + (normal * (math.cos(angle) * squash) + side * math.sin(angle)) * radii[i]))
            if weights is not None:
                self._own(ring, weights[i])
            rings.append((ring, length))
        faces = []
        for i in range(n if closed else n - 1):
            r0, l0 = rings[i]
            r1, l1 = rings[(i + 1) % n]
            if closed and i == n - 1:
                l1 = length + (pts[0] - pts[-1]).length
            for s in range(sides):
                face = self.bm.faces.new((r0[s], r0[(s + 1) % sides], r1[(s + 1) % sides], r1[s]))
                corners = ((s / sides, l0), ((s + 1) / sides, l0), ((s + 1) / sides, l1), (s / sides, l1))
                for loop, (u, v) in zip(face.loops, corners):
                    loop[self.uv].uv = (u * uv_scale[0], v * uv_scale[1])
                faces.append(face)
        if caps and not closed:
            faces.append(self.bm.faces.new(rings[0][0][::-1]))
            faces.append(self.bm.faces.new(rings[-1][0]))
        self._paint(faces, mat, smooth)

    def band(self, points, normals, width, thickness, mat, closed=False, uv_scale=(1.0, 4.0), weights=None, smooth=False):
        """A flat strap lying on a surface: `normals` point away from the surface."""
        pts = [Vector(p) for p in points]
        n = len(pts)
        rings = []
        length = 0.0
        for i in range(n):
            a = pts[i - 1] if (i > 0 or closed) else pts[i]
            b = pts[(i + 1) % n] if (i < n - 1 or closed) else pts[i]
            t = (b - a).normalized()
            out = Vector(normals[i])
            out = out - t * out.dot(t)
            out = out.normalized() if out.length > 1e-6 else t.orthogonal().normalized()
            side = t.cross(out).normalized()
            if i:
                length += (pts[i] - pts[i - 1]).length
            ring = [self.bm.verts.new(pts[i] + side * (sx * width / 2) + out * (sz * thickness)) for sx, sz in ((-1, 0), (1, 0), (1, 1), (-1, 1))]
            if weights is not None:
                self._own(ring, weights[i])
            rings.append((ring, length))
        faces = []
        for i in range(n if closed else n - 1):
            r0, l0 = rings[i]
            r1, l1 = rings[(i + 1) % n]
            if closed and i == n - 1:
                l1 = length + (pts[0] - pts[-1]).length
            for s in range(4):
                face = self.bm.faces.new((r0[s], r0[(s + 1) % 4], r1[(s + 1) % 4], r1[s]))
                us = (0.0, 1.0) if s == 2 else (0.0, 0.1)
                for loop, (u, v) in zip(face.loops, ((us[0], l0), (us[1], l0), (us[1], l1), (us[0], l1))):
                    loop[self.uv].uv = (u * uv_scale[0], v * uv_scale[1])
                faces.append(face)
        if not closed:
            faces.append(self.bm.faces.new(rings[0][0][::-1]))
            faces.append(self.bm.faces.new(rings[-1][0]))
        self._paint(faces, mat, smooth)

    def finish(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        held = mesh.attributes.get("wid")
        self.explicit = {i: self._sets[item.value - 1] for i, item in enumerate(held.data) if item.value} if held else {}
        for name in ("wid", "born"):
            if mesh.attributes.get(name):
                mesh.attributes.remove(mesh.attributes[name])
        for mat in self.materials:
            mesh.materials.append(mat)
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        EXPLICIT[obj.name] = self.explicit
        return obj


EXPLICIT = {}  # object name -> {vertex index: bone weights}, from Build.finish to bind_skinned


def triangles(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


# ------------------------------------------------------------------ small pieces, placed by a matrix
def ram_stick_into(b, m, length=0.1333, height=0.0312, chips=8, lit=True, notch=True, bar=0.0075):
    """A memory module as anyone knows one: a green board, a row of black chips, gold contacts along the bottom edge
    (with the key notch), and a light bar along the top edge. Long side along X, chips facing -Y.
    `lit`: the bar is the glowing material `outfit_light` (the game drives its colour); else a frosted bar that is off."""
    thick = 0.0014
    at = lambda x, y, z: m @ move(x, y, z)
    b.box(at(0, 0, 0), (length, thick, height), M["pcb"]())
    gold = height * 0.17
    spans = ((-length / 2 + 0.003, -length * 0.08), (-length * 0.05, length / 2 - 0.003)) if notch else ((-length / 2 + 0.003, length / 2 - 0.003),)
    for x0, x1 in spans:
        b.box(at((x0 + x1) / 2, 0, -height / 2 + gold / 2 + 0.0006), (x1 - x0, thick + 0.0008, gold), M["gold"]())
    step = (length - 0.012) / chips
    for i in range(chips):
        b.box(at(-length / 2 + 0.006 + step * (i + 0.5), -(thick / 2 + 0.0008), height * 0.06), (step * 0.76, 0.0016, height * 0.44), M["chip"]())
    if bar:
        b.box(at(0, 0, height / 2 + bar / 2 - 0.0008), (length * 0.97, max(0.0045, thick * 3.2), bar), M["light"]() if lit else M["light_off"]())


def bone_into(b, m, length, radius, mat=None):
    """A cartoon bone along X: a waisted shaft with two knobs at each end."""
    mat = mat or M["bone"]()
    xs = (-0.5, -0.32, 0.0, 0.32, 0.5)
    b.tube([m @ Vector((x * length, 0, 0)) for x in xs], [radius * k for k in (1.2, 0.92, 0.8, 0.92, 1.2)], 8, mat, up=m.to_3x3() @ Z)
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.ball(m @ move(sx * length * 0.5, 0, sz * radius * 1.05) @ scale3(1.15, 1.0, 1.0), radius * 1.75, mat, 8, 5)


def tooth_into(b, m, length, radius):
    """A curved fang hanging along -Z from the matrix's origin."""
    pts = [m @ Vector((0, -0.25 * length * (t * t), -length * t)) for t in (0.0, 0.35, 0.7, 1.0)]
    b.tube(pts, [radius * k for k in (0.75, 1.0, 0.6, 0.05)], 6, M["tooth"](), up=m.to_3x3() @ X)


def bow_into(b, m, width, height, mat, tails=0.0, thickness=0.006):
    """A ribbon bow facing -Y: two wings, a knot, and two tails hanging `tails` long (0 for none)."""
    w, h = width / 2, height / 2
    for s in (-1, 1):
        b.prism(m @ move(0, 0, 0), [(s * w * 0.12, h * 0.3), (s * w, h), (s * w * 0.92, 0), (s * w, -h), (s * w * 0.12, -h * 0.3)][:: -s], thickness, mat)
        if tails:
            b.prism(m @ turn(-s * 14, "Y"), [(s * w * 0.05, 0), (s * w * 0.42, -tails), (s * w * 0.24, -tails * 0.92), (s * w * 0.1, -tails * 1.02), (-s * w * 0.1, -h * 0.2)][:: -s], thickness * 0.6, mat)
    b.box(m, (width * 0.2, thickness * 1.8, height * 0.62), mat)


def star_points(outer, inner, points=4, start=90):
    out = []
    for i in range(points * 2):
        r = outer if i % 2 == 0 else inner
        a = math.radians(start + 180 * i / points)
        out.append((r * math.cos(a), r * math.sin(a)))
    return out


def work_badge_into(b, m):
    """A staff card in a holder, 60 x 92 mm, hanging along -Z from the matrix's origin, facing -Y. No logo, no real name."""
    at = lambda x, y, z: m @ move(x, y, z)
    b.box(at(0, 0, -0.006), (0.012, 0.003, 0.012), M["steel"]())  # clip
    b.box(at(0, 0, -0.058), (0.060, 0.0022, 0.092), M["card"]())
    b.box(at(0, -0.0013, -0.024), (0.060, 0.0006, 0.020), M["card_band"]())
    b.box(at(-0.011, -0.0013, -0.058), (0.026, 0.0006, 0.032), M["card_photo"]())
    for z, w in ((-0.048, 0.022), (-0.058, 0.017), (-0.068, 0.02), (-0.088, 0.046)):
        b.box(at(0.016 if w < 0.03 else 0.0, -0.0013, z), (w, 0.0006, 0.004), M["ink"]())


# ------------------------------------------------------------------ paths
def nominal_loop(rx, ry, drop, forward, count):
    """A necklace-shaped loop round the origin (the neck's middle at collar height): the back sits level, the front hangs `drop` lower and `forward` further out."""
    pts = []
    for i in range(count):
        a = 2 * math.pi * i / count
        s = (1 - math.cos(a)) / 2  # 0 at the back, 1 at the front
        pts.append(Vector((rx * math.sin(a), ry * math.cos(a) - forward * s**1.5, -drop * s**1.6)))
    return pts


def path_length(points, closed=True):
    pts = [Vector(p) for p in points]
    ring = pts + [pts[0]] if closed else pts
    return sum((b - a).length for a, b in zip(ring, ring[1:]))


def resample(points, count, closed=True):
    """`count` points spaced evenly along a polyline."""
    pts = [Vector(p) for p in points]
    ring = pts + [pts[0]] if closed else pts
    lengths = [0.0]
    for a, b in zip(ring, ring[1:]):
        lengths.append(lengths[-1] + (b - a).length)
    total = lengths[-1]
    out = []
    j = 0
    for i in range(count):
        d = total * i / (count if closed else count - 1)
        while j < len(ring) - 2 and lengths[j + 1] < d:
            j += 1
        span = lengths[j + 1] - lengths[j]
        out.append(ring[j].lerp(ring[j + 1], 0.0 if span < 1e-9 else min(1.0, (d - lengths[j]) / span)))
    return out


def smooth_path(points, rounds=1, closed=True):
    pts = [Vector(p) for p in points]
    n = len(pts)
    for _ in range(rounds):
        nxt = []
        for i in range(n):
            if not closed and i in (0, n - 1):
                nxt.append(pts[i])
            else:
                nxt.append((pts[i - 1] + pts[i] * 2 + pts[(i + 1) % n]) / 4)
        pts = nxt
    return pts


# ------------------------------------------------------------------ a built character
FOREARM = ("lowerarm", "hand", "thumb", "index", "middle", "ring", "pinky")
ARM = ("upperarm",) + FOREARM
LEG = ("thigh", "calf", "foot", "ball")


class Wearer:
    """A character from character.blend: its rig, its meshes, and rays and bone weights on its clothed surface."""

    def __init__(self):
        self.rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
        self.bones = {bone.name for bone in self.rig.data.bones}
        self.meshes = {o.name: o for o in bpy.data.objects if o.type == "MESH" and o.parent == self.rig}
        self.body = self.meshes["Body"]
        self.head = self.meshes["Head"]
        self._weights = {}
        self._places = {}
        self.skins = None  # with a pose: per bone, the rest-to-posed matrix; everything below then reads the posed figure

    def pose_as(self, skins):
        """Read the figure as it is in a pose (GamePoses.skins), or at rest again with None. Pieces are then built on
        the posed figure and carried back to rest when they are bound, so that the pose shows them as built."""
        self.skins = skins
        self._places = {}

    def places(self, obj, rest=False):
        """World positions of a mesh's vertices: at rest, or in the pose this wearer is read in."""
        key = (obj.name, rest or self.skins is None)
        if key not in self._places:
            world = obj.matrix_world
            if key[1]:
                self._places[key] = [world @ v.co for v in obj.data.vertices]
            else:
                table = self.weights(obj)
                cache = {}
                out = []
                for v, weights in zip(obj.data.vertices, table):
                    ident = tuple(sorted(weights.items()))
                    m = cache.get(ident)
                    if m is None:
                        m = cache[ident] = skin_matrix(weights, self.skins)
                    out.append(m @ (world @ v.co))
                self._places[key] = out
        return self._places[key]

    def forget(self, obj):
        """After a garment was edited: read it again."""
        self._weights.pop(obj.name, None)
        for key in [k for k in self._places if k[0] == obj.name]:
            del self._places[key]

    def part(self, slot):
        """The garment in a slot (its object is named `<Slot>_<asset>`), or None."""
        for name, obj in self.meshes.items():
            if name.lower().startswith(slot.lower() + "_") or name.lower() == slot.lower():
                return obj
        return None

    def worn(self, *slots):
        return [obj for obj in (self.part(slot) for slot in slots) if obj]

    def joint(self, bone, rest=False):
        place = self.rig.matrix_world @ self.rig.data.bones[bone].head_local
        return place if rest or self.skins is None else self.skins[bone] @ place

    def tail(self, bone, rest=False):
        place = self.rig.matrix_world @ self.rig.data.bones[bone].tail_local
        return place if rest or self.skins is None else self.skins[bone] @ place

    def axis(self, z):
        """The middle of the trunk at a height, from the joints of the spine."""
        chain = [self.joint(name) for name in ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head")] + [self.tail("head")]
        if z <= chain[0].z:
            return Vector((chain[0].x, chain[0].y, z))
        for a, b in zip(chain, chain[1:]):
            if a.z <= z <= b.z and b.z > a.z:
                return a.lerp(b, (z - a.z) / (b.z - a.z))
        return Vector((chain[-1].x, chain[-1].y, z))

    def weights(self, obj):
        """Per vertex, the bone weights of a mesh."""
        if obj.name not in self._weights:
            names = {group.index: group.name for group in obj.vertex_groups if group.name in self.bones}
            table = []
            for v in obj.data.vertices:
                w = {names[g.group]: g.weight for g in v.groups if g.group in names and g.weight > 1e-4}
                total = sum(w.values()) or 1.0
                table.append({k: x / total for k, x in w.items()})
            self._weights[obj.name] = table
        return self._weights[obj.name]

    def shell(self, objects, without=(), only=(), side=None, rest=False):
        """The outside of some meshes as one surface (in the pose this wearer is read in, or at `rest`).

        `without` drops faces that mostly follow bones with those name stems (the forearms, say); `only` keeps
        nothing but such faces; `side` ('l' or 'r') keeps one side's limb.
        """
        return Shell(self, objects, without, only, side, rest)


class Shell:
    def __init__(self, wearer, objects, without=(), only=(), side=None, rest=False):
        self.wearer = wearer
        self.rest = rest
        self.objects = list(objects)
        self.verts = []
        self.tris = []
        self.source = []  # per triangle: (object, the three vertex indices)
        self.tables = {}  # the weights as they were now: a garment cut afterwards has other indices, and a piece laid on it took wrong bones

        def share(table, ids, stems, suffix=None):
            total = 0.0
            for i in ids:
                for name, w in table[i].items():
                    if name.split("_")[0] in stems and (suffix is None or name.endswith("_" + suffix)):
                        total += w
            return total / 3

        for obj in self.objects:
            table = self.tables[obj.name] = wearer.weights(obj)
            base = len(self.verts)
            self.verts.extend(wearer.places(obj, rest))
            obj.data.calc_loop_triangles()
            for tri in obj.data.loop_triangles:
                ids = tuple(tri.vertices)
                if without and share(table, ids, without) > 0.5:
                    continue
                if only and share(table, ids, only, side) <= 0.5:
                    continue
                self.tris.append(tuple(base + i for i in ids))
                self.source.append((obj, ids))
        self.tree = BVHTree.FromPolygons(self.verts, self.tris)

    def cast(self, origin, towards, reach=2.0):
        """First hit going from `origin` towards a point: (place, normal turned back at the ray) or None."""
        direction = (Vector(towards) - Vector(origin)).normalized()
        place, normal, _, _ = self.tree.ray_cast(origin, direction, reach)
        if place is None:
            return None
        if normal.dot(direction) > 0:
            normal = -normal
        return place, normal

    def nearest(self, point):
        place, normal, index, _ = self.tree.find_nearest(point)
        return place, normal, index

    def lay(self, point, lift):
        """The surface under a point that is outside it, lifted off: (place, outward normal)."""
        place, normal, _ = self.nearest(point)
        away = Vector(point) - place
        if away.length > 1e-4 and away.dot(normal) > 0:
            normal = away.normalized()  # outside: the smooth direction; inside, the face's own normal leads out
        return place + normal * lift, normal

    def around(self, heights, lift, reach=0.6):
        """A loop round the trunk seen from outside: point i sits at angle 2*pi*i/n (0 behind, pi in front) at heights[i]."""
        n = len(heights)
        found = []
        for i, z in enumerate(heights):
            a = 2 * math.pi * i / n
            away = Vector((math.sin(a), math.cos(a), 0.0))
            centre = self.wearer.axis(z)
            centre.z = z
            found.append((centre, away, self.cast(centre + away * reach, centre, reach)))
        radii = [(hit[0] - centre).length for centre, _, hit in found if hit]
        mean = sum(radii) / len(radii) if radii else 0.1
        pts, normals = [], []
        for centre, away, hit in found:
            if hit is None:
                pts.append(centre + away * (mean + lift))
                normals.append(away)
            else:
                normal = hit[1] if hit[1].dot(away) > 0.2 else away
                pts.append(hit[0] + normal * lift)
                normals.append(normal)
        return pts, normals

    def outside(self, point, lift, rounds=2):
        """The point itself when it is at least `lift` clear of the surface, else pushed out to that distance."""
        p = Vector(point)
        for _ in range(rounds):
            place, normal, _ = self.nearest(p)
            depth = (p - place).dot(normal)
            if depth >= lift:
                break
            p = place + normal * lift
        return p

    def sample(self, point):
        """Bone weights at the surface point nearest to `point`."""
        place, _, index = self.nearest(point)
        obj, ids = self.source[index]
        table = self.tables[obj.name]
        mix = poly_3d_calc([self.verts[i] for i in self.tris[index]], place)
        out = {}
        for k, i in zip(mix, ids):
            for name, w in table[i].items():
                out[name] = out.get(name, 0.0) + k * w
        top = sorted(out.items(), key=lambda item: -item[1])[:4]
        total = sum(w for _, w in top) or 1.0
        return {name: w / total for name, w in top}

    def section(self, centre, u, v, count, lift, reach=0.6, start=0.0, sweep=2 * math.pi):
        """Where the plane through `centre` spanned by `u` and `v` cuts the surface, seen from outside: (points, outward normals).

        Angles run from `start` over `sweep` (a full turn by default), measured from `u` towards `v`.
        """
        side = u.cross(v).normalized()
        found = []
        closed = abs(sweep - 2 * math.pi) < 1e-6
        for i in range(count):
            a = start + sweep * i / (count if closed else count - 1)
            away = (u * math.cos(a) + v * math.sin(a)).normalized()
            hit = self.cast(centre + away * reach, centre, reach)
            found.append((away, hit))
        radii = [(hit[0] - centre).length for _, hit in found if hit]
        mean = sum(radii) / len(radii) if radii else 0.1
        pts, normals = [], []
        for away, hit in found:
            if hit is None:
                pts.append(centre + away * (mean + lift))
                normals.append(away)
                continue
            place, normal = hit
            flat = normal - side * normal.dot(side)  # keep the offset in the plane, so a strap stays one flat ring
            flat = flat.normalized() if flat.length > 1e-6 else away
            if flat.dot(away) < 0.2:
                flat = away
            pts.append(place + flat * lift)
            normals.append(flat)
        return pts, normals

    def drape(self, points, lift, rounds=3):
        """Lay a loop that floats near the surface onto it and smooth it: (points, outward normals)."""
        pts = [Vector(p) for p in points]
        for _ in range(rounds):
            pts = smooth_path([self.lay(p, lift)[0] for p in pts], 1)
        laid = [self.lay(p, lift) for p in pts]
        return [p for p, _ in laid], [n for _, n in laid]

    def front(self, x, z, lift, y=-1.0):
        """The front surface at a place across and up, seen from in front: (place lifted, outward normal) or None."""
        hit = self.cast(Vector((x, y, z)), Vector((x, 1.0, z)), 2.0)
        if hit is None:
            return None
        place, normal = hit
        return place + normal * lift, normal


# ------------------------------------------------------------------ binding a piece to the rig
def bind_rigid(obj, wearer, bone):
    """The whole piece follows one bone."""
    obj.vertex_groups.new(name=bone).add(range(len(obj.data.vertices)), 1.0, "REPLACE")
    _armature(obj, wearer)


def limited(found, limit):
    """Scale down the share of some bones (by name stem) and give what is taken to the others, or to `limit['to']`."""
    if not limit:
        return found
    out, taken = {}, 0.0
    for name, w in found.items():
        k = limit.get(name.split("_")[0])
        if k is None:
            k = limit.get(name, 1.0)
        out[name] = w * k
        taken += w * (1 - k)
    if taken > 1e-6:
        rest_total = sum(w for name, w in out.items() if limit.get(name.split("_")[0], limit.get(name, 1.0)) >= 1.0)
        if rest_total > 1e-3 and "to" not in limit:
            for name in out:
                if limit.get(name.split("_")[0], limit.get(name, 1.0)) >= 1.0:
                    out[name] += taken * out[name] / rest_total
        else:
            to = limit.get("to", "spine_03")
            out[to] = out.get(to, 0.0) + taken
    return {name: w for name, w in out.items() if w > 1e-4}


def bind_skinned(obj, wearer, shell, middle=0.0, smooth=0, limit=None):
    """Each vertex takes the bone weights of the surface under it; an anchored piece takes those of its anchor, and so stays rigid.
    Vertices the piece gave weights itself (Build.begin(bones=), weigh, weights=) keep those.
    `limit` scales the share of some bones, e.g. {"upperarm": 0.4}: a cape then follows a raised arm less than the sleeve under it.

    `middle` (metres) blends left and right across the body's middle, for skirts: between the legs a vertex
    follows both thighs instead of jumping from one to the other. `smooth` evens the weights out along the piece's own
    edges that many times: a cape that bridges the trunk and an arm then bends between them instead of tearing.
    """
    mesh = obj.data
    anchors = mesh.attributes.get("anchor")
    anchored = mesh.attributes.get("anchored")
    explicit = EXPLICIT.get(obj.name, {})
    cache = {}

    def mirrored(found):
        out = {}
        for name, w in found.items():
            other = name[:-2] + ("_r" if name.endswith("_l") else "_l") if name[-2:] in ("_l", "_r") else name
            out[other] = out.get(other, 0.0) + w
        return out

    def at(point):
        found = limited(shell.sample(point), limit)
        if middle and abs(point.x) < middle:
            k = 0.5 * (1 - abs(point.x) / middle)
            both = {}
            for source, share in ((found, 1 - k), (mirrored(found), k)):
                for name, w in source.items():
                    both[name] = both.get(name, 0.0) + w * share
            found = both
        return found

    per_vertex = []
    fixed = set()
    for v in mesh.vertices:
        if v.index in explicit:
            per_vertex.append({name: w for name, w in explicit[v.index].items() if name in wearer.bones})
            fixed.add(v.index)
        elif anchored is not None and anchored.data[v.index].value:
            point = Vector(anchors.data[v.index].vector)
            key = tuple(round(c, 5) for c in point)
            if key not in cache:
                cache[key] = at(point)
            per_vertex.append(cache[key])
            fixed.add(v.index)
        else:
            per_vertex.append(at(obj.matrix_world @ v.co))
    if smooth:
        near = [[] for _ in mesh.vertices]
        for a, b in (e.vertices for e in mesh.edges):
            near[a].append(b)
            near[b].append(a)
        for _ in range(smooth):
            nxt = []
            for i, own in enumerate(per_vertex):
                if i in fixed or not near[i]:
                    nxt.append(own)
                    continue
                mixed = {name: w * 0.5 for name, w in own.items()}
                for j in near[i]:
                    for name, w in per_vertex[j].items():
                        mixed[name] = mixed.get(name, 0.0) + w * 0.5 / len(near[i])
                top = sorted(mixed.items(), key=lambda item: -item[1])[:4]
                total = sum(w for _, w in top) or 1.0
                nxt.append({name: w / total for name, w in top})
            per_vertex = nxt
    groups = {}
    for index, found in enumerate(per_vertex):
        for name, w in found.items():
            groups.setdefault(name, []).append((index, w))
    for name, pairs in groups.items():
        group = obj.vertex_groups.new(name=name)
        for index, w in pairs:
            group.add([index], w, "REPLACE")
    _armature(obj, wearer)


def _armature(obj, wearer):
    for name in ("anchor", "anchored"):
        found = obj.data.attributes.get(name)
        if found is not None:
            obj.data.attributes.remove(found)
    if wearer.skins is not None:
        unpose(obj, wearer, wearer.skins)  # built on the posed figure: back to rest, so that the pose shows it as built
    obj.parent = wearer.rig
    modifier = obj.modifiers.new("Armature", "ARMATURE")
    modifier.object = wearer.rig


# ------------------------------------------------------------------ checking a fitted piece in a pose
def rotate_bone(rig, name, axis, degrees):
    """Turn a bone about a world axis through its own joint."""
    bone = rig.pose.bones[name]
    head = bone.matrix.to_translation()
    bone.matrix = Matrix.Translation(head) @ Matrix.Rotation(math.radians(degrees), 4, axis) @ Matrix.Translation(-head) @ bone.matrix
    bpy.context.view_layer.update()


SEATED = (("thigh_l", "X", -82), ("thigh_r", "X", -82), ("calf_l", "X", 80), ("calf_r", "X", 80), ("spine_01", "X", -6),
          ("upperarm_l", "X", -38), ("upperarm_r", "X", -38), ("lowerarm_l", "X", -55), ("lowerarm_r", "X", -55), ("head", "X", -12))


def pose(rig, turns):
    for name, axis, degrees in turns:
        rotate_bone(rig, name, axis, degrees)


def rest(rig):
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()


def _posed(obj):
    graph = bpy.context.evaluated_depsgraph_get()
    done = obj.evaluated_get(graph)
    mesh = done.to_mesh()
    mesh.calc_loop_triangles()
    verts = [obj.matrix_world @ v.co for v in mesh.vertices]
    tris = [tuple(t.vertices) for t in mesh.loop_triangles]
    edges = [tuple(e.vertices) for e in mesh.edges]
    done.to_mesh_clear()
    return verts, tris, edges


def fit_report(obj, under):
    """How a skinned piece sits on the meshes under it in the current pose: how deep it sinks in, how far it lifts off."""
    verts, _, edges = _posed(obj)
    all_verts, all_tris = [], []
    for other in under:
        v, t, _ = _posed(other)
        base = len(all_verts)
        all_verts.extend(v)
        all_tris.extend(tuple(base + i for i in tri) for tri in t)
    tree = BVHTree.FromPolygons(all_verts, all_tris)
    depths = []
    for p in verts:
        place, normal, _, _ = tree.find_nearest(p)
        depths.append((p - place).dot(normal))
    depths.sort()
    lengths = [(verts[a] - verts[b]).length for a, b in edges]
    return {
        "deepest_mm": round(depths[0] * 1000, 1),
        "sunk_over_3mm": sum(1 for d in depths if d < -0.003),
        "median_mm": round(depths[len(depths) // 2] * 1000, 1),
        "highest_mm": round(depths[-1] * 1000, 1),
        "verts": len(verts),
        "_lengths": lengths,
    }


def weight_copy_test(wearer, obj, under, turns=SEATED):
    """Rest against a seated pose: sinking into the cloth under the piece, and how much its edges stretch."""
    before = fit_report(obj, under)
    pose(wearer.rig, turns)
    after = fit_report(obj, under)
    rest(wearer.rig)
    ratios = sorted(b / a for a, b in zip(before.pop("_lengths"), after.pop("_lengths")) if a > 1e-6)
    stretch = {"mean": round(sum(ratios) / len(ratios), 3), "p95": round(ratios[int(len(ratios) * 0.95)], 3), "max": round(ratios[-1], 3), "min": round(ratios[0], 3)}
    return {"rest": before, "seated": after, "edge_stretch": stretch}


# ------------------------------------------------------------------ the game's own poses
# pipeline/outfits/pose_dump.mjs writes, per seat and per moment, the matrix that carries each bone's vertices from rest
# to where the game draws them (seat space, y up, facing +z). Here they become poses of the Blender rig, so pieces can be
# shaped and checked the way the character really sits and moves.
TO_GAME = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))  # Blender (x, y, z) is the game's (x, z, -y)
FROM_GAME = TO_GAME.inverted()


def from_game(point):
    return Vector((point[0], -point[2], point[1]))


class GamePoses:
    def __init__(self, path):
        self.data = json.load(open(path, encoding="utf-8"))

    def names(self, seat=2):
        return list(self.data["seats"][str(seat)]["poses"])

    def skins(self, name="rest", seat=2):
        """Per bone, the rest-to-posed matrix in Blender's space."""
        out = {}
        for bone, flat in self.data["seats"][str(seat)]["poses"][name].items():
            m = Matrix([flat[0:4], flat[4:8], flat[8:12], flat[12:16]])
            m.transpose()  # the file is column-major
            out[bone] = FROM_GAME @ m @ TO_GAME
        return out

    def seat(self, seat=2):
        """What that seat sees, in Blender's space: eyes of the four sitters, table, chair solids."""
        raw = self.data["seats"][str(seat)]
        solids = [{"name": s["name"], "centre": from_game(s["centre"]), "half": Vector((s["half"][0], s["half"][2], s["half"][1]))} for s in raw["solids"]]
        return {"eyes": [from_game(e) for e in raw["eyes"]], "table": {"centre": from_game(raw["table"]["centre"]), "radius": raw["table"]["radius"]}, "solids": solids}


def apply_skins(rig, skins):
    """Pose the rig so that every bone's vertices land where `skins` puts them. Bones the game does not know follow their parent."""
    posed, used = {}, {}
    for bone in sorted(rig.data.bones, key=lambda b: len(b.parent_recursive)):
        skin = skins.get(bone.name)
        if skin is None:
            skin = used[bone.parent.name] if bone.parent else Matrix.Identity(4)
        used[bone.name] = skin
        world = skin @ bone.matrix_local
        if bone.parent:
            basis = (bone.parent.matrix_local.inverted() @ bone.matrix_local).inverted() @ posed[bone.parent.name].inverted() @ world
        else:
            basis = bone.matrix_local.inverted() @ world
        rig.pose.bones[bone.name].matrix_basis = basis
        posed[bone.name] = world
    bpy.context.view_layer.update()
    return used


def skin_matrix(weights, skins):
    """The blended matrix of one vertex."""
    total = Matrix(((0.0,) * 4,) * 4)
    share = 0.0
    for name, w in weights.items():
        if name in skins:
            total += skins[name] * w
            share += w
    return total * (1.0 / share) if share > 1e-9 else Matrix.Identity(4)


def vertex_weights(obj, bones):
    names = {group.index: group.name for group in obj.vertex_groups if group.name in bones}
    table = []
    for v in obj.data.vertices:
        w = {names[g.group]: g.weight for g in v.groups if g.group in names and g.weight > 1e-5}
        total = sum(w.values()) or 1.0
        table.append({k: x / total for k, x in w.items()})
    return table


def unpose(obj, wearer, skins):
    """A bound piece whose vertices were placed where they should be in a pose: move them back, so that the pose puts them there."""
    table = vertex_weights(obj, wearer.bones)
    world = obj.matrix_world
    back = world.inverted()
    for v, weights in zip(obj.data.vertices, table):
        v.co = back @ (skin_matrix(weights, skins).inverted() @ (world @ v.co))
    obj.data.update()
