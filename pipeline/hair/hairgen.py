"""Hair grown by script on a MakeHuman-topology head: locks cut from flowing surfaces over a closed inner cap.

    import hairgen
    hair = hairgen.build_hair(head_obj, armature, style, colliders=[...], eyes=eyes_obj)

One mesh, one material, one texture (the strand atlas, strands.py), drawn alpha-tested. The hair's colour is carried by
vertex colours and one tint (`hair["hair_tint"]`), so the atlas is grey and serves every colour.

Nothing here is fitted by hand to one character. The head is measured first (class Head): the hairline is a curve in the
skin's UV layout, which every MakeHuman head shares, so it lands on the same anatomy whatever the head's shape; the eye
line, the top, the back and the ears are read the same way. The hair itself is drawn on that head by the style's flows
(flow.py) and kept clear of skin and clothes by distance queries.

A style is data (pipeline/hair/styles/<name>.json). Every key but "flows" may be left out:

    name, about, seed     seed: another arrangement of the same style
    flows                 the hair, innermost first: see flow.py
    colour                base "#rrggbb"; scalp: the skin's paint along the hairline
                          roots {color, length}          the first metres of every lock, and the cap
                          gradient [[0..1, colour], ...]  by height, 0 the top of the head, 1 the lowest tip
                          tips {color, from}             the last part of every lock (from: 0..1 along it)
                          streaks {color, share}         whole locks in a second colour (a tier's own `streak` goes first)
                          sheen {color, strength, at, wide, lengths}   the baked highlight: a ring round the head where
                                                         its round turns from up to out (at, wide: 0..1 of that turn),
                                                         and `lengths` for hair that hangs facing outwards
                          light 0..1                     that much of the atlas' contrast: white and bright hair
    parting               {x, from, crown, slant}: metres to the character's left, degrees over the top (0 forwards,
                          90 up) where it starts and ends, sideways drift; scalp (the colour of the thin line of scalp
                          between the two sides), width, line (false: none), line_span [from, to] (the share of the
                          parting that shows scalp; further back the hair closes over it). Left out: no line
    hairline              {raise, recede, nape, sideburn}: texels (about 1.25 mm) the natural hairline is moved back by
                          paint_up: texels the painted scalp stays above that line at the front (swept hair with pointed roots)
    ears                  "over": the hair covers the ears. Each ear is replaced by a smooth pad in what the hair
                          collides with, so locks pass over one even rise instead of the ear's folds
    cap                   {offset, shade, inset, rim}: the closed shape under the locks. inset: texels its edge stays
                          inside the hairline; rim: texels over which it is coloured as hair in the open (14), as it is
                          along the parting
    occlusion             0..1, how much hair under hair is darkened (0.7)
    bind                  {drape: [top, bottom]}: heights against the eye line (negative below it) between which the
                          hair's weight passes from the head to the chest bone, so long hair stays on the shoulders
                          when the head turns. Left out: the whole of the hair follows the head bone
    look, spec            passed on to the character's manifest look / asked of its spec by the caller:
                          look {"hairline": 1.0} turns on the painted hairline (the optimiser's)

The result also carries `hair_line`: the hairline used, as flat [down the face, out from the middle] pairs in texels of
the 1024 skin layout, for the painted hairline.

A hat: a collider that reaches within 3 cm of the top of the head is one. Nothing of the hair stands above its band and
the cap is cut along the band (Head.hat_rim, below_band); the log says "a hat: its band lies ...".

Every length is in metres on the reference head (REF_CROWN) and is scaled by the head's own size.
"""

import json
import math
import os
import sys
import zlib

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import flow  # noqa: E402
import strands  # noqa: E402

MID = 529.5  # the face's line of symmetry in the skin layout (1024 texels, y down); see optimize_glb.mjs
REF_CROWN = 0.115  # metres from the eye line to the top of the skull on the head the styles were drawn on
ALPHA_CUTOFF = 0.3  # what the game's character loader sets for hair
UP = np.array([0.0, 0.0, 1.0])
DOWN = np.array([0.0, 0.0, -1.0])

# The natural hairline as a curve in the skin layout: [x, distance from the middle line] in texels,
# from the middle of the forehead round the temple, the sideburn and the ear to the middle of the nape.
# Scalp is everything with a smaller x than the curve at its own distance from the middle.
HAIRLINE = [
    [804, 0], [804, 30], [806, 50], [812, 66], [824, 80], [840, 92], [856, 100], [864, 108],  # forehead, temple, sideburn
    [858, 116], [846, 122], [836, 130], [832, 146], [835, 162],  # up in front of the ear and over it
    [850, 170], [866, 177], [880, 192], [900, 208],  # down behind the ear
    [912, 226], [912, 250], [908, 290], [906, 345], [906, 400],  # the nape
]

def _smooth(a, b, v):
    t = min(1.0, max(0.0, (v - a) / (b - a))) if b != a else float(v >= b)
    return t * t * (3.0 - 2.0 * t)


def _unit(v):
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-12 else v


def _linear(hex_colour):
    """'#rrggbb' as linear RGB."""
    return np.array([(int(hex_colour[i : i + 2], 16) / 255.0) ** 2.2 for i in (1, 3, 5)])


def _hex(linear):
    return "#" + "".join(f"{int(round(255.0 * min(1.0, max(0.0, float(c))) ** (1.0 / 2.2))):02x}" for c in linear)


class Head:
    """What the generator needs to know about one head, measured from its mesh."""

    def __init__(self, head_obj, colliders=(), eyes=None, hairline=None, log=print):
        self.log = log
        me = head_obj.data
        world = np.array(head_obj.matrix_world)
        count = len(me.vertices)
        co = np.empty(count * 3, dtype=np.float64)
        # the rest shape: with shape keys the mesh data holds the basis
        me.vertices.foreach_get("co", co)
        co = co.reshape(count, 3) @ world[:3, :3].T + world[:3, 3]
        normal = np.empty(count * 3, dtype=np.float64)
        me.vertices.foreach_get("normal", normal)
        normal = normal.reshape(count, 3) @ np.linalg.inv(world[:3, :3])
        normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-12)

        def weights(name):
            out = np.zeros(count)
            group = head_obj.vertex_groups.get(name)
            if group is None:
                return out
            for v in me.vertices:
                for g in v.groups:
                    if g.group == group.index:
                        out[v.index] = g.weight
            return out

        helper = (weights("HelperGeometry") > 0) | (weights("JointCubes") > 0)  # MakeHuman's proxy shells: not skin
        on_head = weights("head") > 0.2
        ears = weights("ears") > 0
        uv_layer = me.uv_layers.active.data
        # triangles with their own corner UVs (the head's island is cut down the back: a vertex there has two)
        tri_v, tri_uv = [], []
        for poly in me.polygons:
            vs = poly.vertices
            if any(helper[i] for i in vs):
                continue
            loops = list(poly.loop_indices)
            for k in range(1, len(vs) - 1):
                tri_v.append((vs[0], vs[k], vs[k + 1]))
                tri_uv.append([(uv_layer[l].uv.x * 1024.0, (1.0 - uv_layer[l].uv.y) * 1024.0) for l in (loops[0], loops[k], loops[k + 1])])
        tri_v = np.array(tri_v, dtype=np.int64)
        tri_uv = np.array(tri_uv, dtype=np.float64)  # (T, 3, 2) in layout texels
        self.co, self.normal = co, normal

        # ---- the head's island of the layout, and which way round it lies
        island = on_head[tri_v].all(axis=1) & (tri_uv[:, :, 0].min(axis=1) > 640.0) & (np.abs(tri_uv[:, :, 1] - MID).max(axis=1) < 365.0)
        island &= ~ears[tri_v].any(axis=1)
        h_v, h_uv = tri_v[island], tri_uv[island]
        if len(h_v) < 100:
            raise RuntimeError("hairgen: the head mesh does not carry the MakeHuman skin layout (no head island found)")
        far = np.abs(h_uv[:, :, 1] - MID) > 60.0
        # +1: a larger layout y lies on the character's left (+x)
        self.uv_sign = 1.0 if float(((h_uv[:, :, 1] - MID) * co[h_v][:, :, 0])[far].sum()) > 0 else -1.0
        self.h_v, self.h_uv = h_v, h_uv

        # ---- landmarks, each read from its place in the layout
        def mark(x0, x1, s0, s1):
            pick = (h_uv[:, :, 0] > x0) & (h_uv[:, :, 0] < x1) & (np.abs(h_uv[:, :, 1] - MID) >= s0) & (np.abs(h_uv[:, :, 1] - MID) < s1)
            points = co[h_v][pick]
            return points.mean(axis=0) if len(points) else None

        if eyes is not None:
            e = np.array([eyes.matrix_world @ v.co for v in eyes.data.vertices])
            self.eye = np.array([0.0, e[:, 1].mean(), e[:, 2].mean()])
            self.eye_x = float(np.abs(e[:, 0]).mean())
        else:
            slit = mark(850.0, 868.0, 30.0, 58.0)
            self.eye = np.array([0.0, slit[1] + 0.008, slit[2]])
            self.eye_x = 0.032
        self.forehead = mark(800.0, 816.0, 0.0, 20.0)  # the middle of the natural hairline (as build_character.py marks it)
        if self.forehead is None:
            self.forehead = mark(790.0, 826.0, 0.0, 30.0)
        skull = np.unique(h_v[(h_uv[:, :, 0] < 800.0).all(axis=1)])
        self.top = float(co[skull, 2].max())
        self.back = float(co[skull, 1].max())
        self.front = float(self.forehead[1])
        self.half_width = float(np.abs(co[skull, 0]).max())
        self.scale = (self.top - self.eye[2]) / REF_CROWN
        # the middle of the skull: hair is laid out by direction from here
        self.centre = np.array([0.0, 0.5 * (self.front + self.back), self.eye[2] + 0.4 * (self.top - self.eye[2])])

        # ---- the hairline, in the layout and on the head
        line = np.array(hairline if hairline is not None else HAIRLINE, dtype=np.float64)
        self.line = line
        self.tri_depth = self.depth_uv(h_uv[:, :, 0], np.abs(h_uv[:, :, 1] - MID))  # (T, 3): texels inside the hairline
        scalp = (self.tri_depth > -3.0).any(axis=1)
        self.s_v, self.s_uv, self.s_depth = h_v[scalp], h_uv[scalp], self.tri_depth[scalp]
        self.scalp_bvh = BVHTree.FromPolygons([Vector(p) for p in co], [tuple(int(i) for i in t) for t in self.s_v])
        self.hairline3d = {side: self._trace_hairline(side) for side in (1.0, -1.0)}
        self.edge_points = np.concatenate([self.hairline3d[1.0], self.hairline3d[-1.0]])

        # ---- everything hair must stay outside of: the skin itself and what is worn
        points = [Vector(p) for p in co]
        polys = [tuple(int(i) for i in t) for t in tri_v]
        offset = len(points)
        hat_points, hat_polys = [], []
        for obj in colliders:
            if obj is None or obj.type != "MESH" or obj is head_obj:
                continue
            w = obj.matrix_world
            data = obj.data
            hide = set()
            for name in ("HelperGeometry", "JointCubes"):
                group = obj.vertex_groups.get(name)
                if group is not None:
                    hide.update(v.index for v in data.vertices if any(g.group == group.index and g.weight > 0 for g in v.groups))
            world = [w @ v.co for v in data.vertices]
            points.extend(world)
            # what reaches the top of the head is worn on it: a cap, a hat
            on_head = len(world) > 0 and max(p.z for p in world) > self.top - 0.03 and min(p.z for p in world) > self.eye[2] - 0.05
            for poly in data.polygons:
                if not any(i in hide for i in poly.vertices):
                    polys.append(tuple(i + offset for i in poly.vertices))
                    if on_head:
                        hat_polys.append(tuple(i + len(hat_points) for i in poly.vertices))
            if on_head:
                hat_points.extend(world)
            offset += len(data.vertices)
        self.collider_skin = BVHTree.FromPolygons([Vector(p) for p in co], [tuple(int(i) for i in t) for t in tri_v])  # the skin alone, without what is worn
        self.hat = BVHTree.FromPolygons(hat_points, hat_polys) if hat_polys else None
        self.hat_rim = None
        if self.hat is not None:
            rim = np.full(36, np.inf)
            for q in hat_points:
                hit = self.scalp_bvh.find_nearest(q)
                if hit[0] is None or hit[3] > 0.025:
                    continue  # a peak, a brim: not where the hat sits
                at = int(((self.angles(np.array(q))[0] + 180.0) % 360.0) / 10.0) % 36
                rim[at] = min(rim[at], q.z)
            known = np.isfinite(rim)
            if known.sum() >= 12:
                for k in np.flatnonzero(~known):  # a gap in the ring: the nearest known neighbours
                    near = sorted(np.flatnonzero(known), key=lambda j: min(abs(j - k), 36 - abs(j - k)))[:2]
                    rim[k] = float(np.mean(rim[near]))
                rim = np.minimum(rim, np.minimum(np.roll(rim, 1), np.roll(rim, -1)) + 0.006)  # one line, no steps
                self.hat_rim = rim
                log(f"[hairgen] a hat: its band lies {float(np.mean(rim) - self.eye[2]) * 100:.1f} cm above the eye line on average; no hair above it")
            else:
                self.hat = None
        self.collider = BVHTree.FromPolygons(points, polys)
        # the same with a smooth pad in each ear's place: hair that is to cover an ear passes over one even
        # rise that clears it, instead of being pushed about by the ear's own folds
        skin = len(tri_v)
        wide_points = list(points)
        wide_polys = [p for k, p in enumerate(polys) if k >= skin or not ears[tri_v[k]].any()]
        ear_at = np.nonzero(ears)[0]
        rings, around = 7, 12
        for sign in (1.0, -1.0):
            sel = ear_at[co[ear_at, 0] * sign > 0.0]
            if len(sel) < 8:
                continue
            lo, hi = co[sel].min(axis=0), co[sel].max(axis=0)
            inner, outer = (lo[0], hi[0]) if sign > 0 else (hi[0], lo[0])
            centre = np.array([inner, (lo[1] + hi[1]) / 2.0, (lo[2] + hi[2]) / 2.0])
            radii = np.array([abs(outer - inner) + 0.003, (hi[1] - lo[1]) * 0.62 + 0.005, (hi[2] - lo[2]) * 0.66 + 0.008])
            base = len(wide_points)
            for a in range(rings + 1):  # poles on the axis that runs up the head
                polar = math.pi * a / rings
                for b in range(around):
                    turn = 2.0 * math.pi * b / around
                    wide_points.append(Vector(centre + radii * np.array([math.sin(polar) * math.cos(turn), math.sin(polar) * math.sin(turn), math.cos(polar)])))
            for a in range(rings):
                for b in range(around):
                    c = (b + 1) % around
                    wide_polys.append((base + a * around + b, base + (a + 1) * around + b, base + (a + 1) * around + c, base + a * around + c))
        self.collider_wide = BVHTree.FromPolygons(wide_points, wide_polys)
        log(f"[hairgen] head: eye line z {self.eye[2]:.3f}, top {self.top:.3f}, half width {self.half_width:.3f}, depth {self.back - self.front:.3f}, "
            f"scale {self.scale:.3f}; scalp {len(self.s_v)} tris; colliders {len(polys)} faces")

    # -- layout
    def depth_uv(self, tx, side):
        """Texels inside the hairline (negative: on the face or the neck)."""
        return np.interp(side, self.line[:, 1], self.line[:, 0]) - tx

    def _trace_hairline(self, sign):
        """The hairline as points on the head: forehead middle to nape middle, down one side."""
        dense = []
        for (x0, s0), (x1, s1) in zip(self.line[:-1], self.line[1:]):
            steps = max(1, int(math.hypot(x1 - x0, s1 - s0) / 3.0))
            for k in range(steps):
                t = k / steps
                dense.append((x0 + (x1 - x0) * t, s0 + (s1 - s0) * t))
        dense = np.array(dense)
        want = np.stack([dense[:, 0], MID + sign * self.uv_sign * dense[:, 1]], axis=1)
        a, b, c = self.h_uv[:, 0], self.h_uv[:, 1], self.h_uv[:, 2]
        det = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
        ok = np.abs(det) > 1e-9
        out = []
        for p in want:
            w1 = ((p[0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (p[1] - a[:, 1])) / np.where(ok, det, 1.0)
            w2 = ((b[:, 0] - a[:, 0]) * (p[1] - a[:, 1]) - (p[0] - a[:, 0]) * (b[:, 1] - a[:, 1])) / np.where(ok, det, 1.0)
            w0 = 1.0 - w1 - w2
            inside = ok & (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
            hit = np.flatnonzero(inside)
            if len(hit):
                t = hit[0]
                tri = self.co[self.h_v[t]]
                out.append(tri[0] * w0[t] + tri[1] * w1[t] + tri[2] * w2[t])
        return np.array(out)

    # -- directions
    def angles(self, p):
        """Bearing round the head in degrees (0 front, +90 the character's left, 180 back) and elevation."""
        v = np.asarray(p) - self.centre
        return math.degrees(math.atan2(v[0], -v[1])), math.degrees(math.asin(max(-1.0, min(1.0, v[2] / max(1e-9, float(np.linalg.norm(v)))))))

    def outward(self, p):
        """Away from the head: from the skull's middle above it, from the neck's axis below it."""
        axis = np.array([0.0, self.centre[1], min(float(p[2]), self.centre[2])])
        return _unit(np.asarray(p) - axis)

    def below_band(self, p):
        """Metres a point lies below the band of what is worn on the head (negative: above it, under the hat)."""
        p = np.asarray(p, dtype=float)
        at = ((self.angles(p)[0] + 180.0) % 360.0) / 10.0 - 0.5
        k = int(math.floor(at))
        f = at - k
        return float(self.hat_rim[k % 36] * (1.0 - f) + self.hat_rim[(k + 1) % 36] * f - p[2])

    def scalp_samples(self, count, rng):
        """Random points on the scalp, even by area: position, normal, and how deep inside the hairline (texels)."""
        tri = self.co[self.s_v]
        area = 0.5 * np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
        pick = rng.choice(len(area), size=count, p=area / area.sum())
        r1 = np.sqrt(rng.uniform(0.0, 1.0, count))
        r2 = rng.uniform(0.0, 1.0, count)
        w = np.stack([1.0 - r1, r1 * (1.0 - r2), r1 * r2], axis=1)
        pos = (tri[pick] * w[:, :, None]).sum(axis=1)
        nrm = (self.normal[self.s_v[pick]] * w[:, :, None]).sum(axis=1)
        nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
        depth = (self.s_depth[pick] * w).sum(axis=1)
        keep = depth > 0.0
        return pos[keep], nrm[keep], depth[keep]


def _parting_line(head, spec):
    """The parting as a line of points on the scalp, forehead to crown. None: no parting."""
    x = float(spec.get("x", 0.0)) * head.scale  # metres to the character's left
    start, end = float(spec.get("from", 8.0)), float(spec.get("crown", 118.0))  # degrees over the top: 0 forwards, 90 up, 180 backwards
    slant = float(spec.get("slant", 0.0)) * head.scale  # how far the line drifts sideways on its way back
    points = []
    for k in range(25):
        t = k / 24.0
        a = math.radians(start + (end - start) * t)
        origin = Vector((x + slant * t, head.centre[1], head.centre[2]))
        d = Vector((0.0, -math.cos(a), math.sin(a)))
        hit, _, _, _ = head.scalp_bvh.ray_cast(origin + d * 0.5, -d, 0.5)
        if hit is not None:
            points.append(np.array(hit))
    return np.array(points) if len(points) >= 3 else None


def _load_style(style):
    if isinstance(style, str):
        path = style if os.path.exists(style) else os.path.join(HERE, "styles", style + ".json")
        with open(path, encoding="utf-8") as fh:
            style = json.load(fh)
    return style


def _atlas_image(light=None):
    path = strands.ensure(strands.DEFAULT_PATH, light)
    for image in bpy.data.images:
        if image.filepath and os.path.abspath(bpy.path.abspath(image.filepath)) == os.path.abspath(path):
            return image
    image = bpy.data.images.load(path)
    image.name = "hair_atlas"
    image.alpha_mode = "CHANNEL_PACKED"  # colour is not premultiplied by the cut-out
    return image


def _material(name, image):
    """One alpha-tested material: colour = atlas x vertex colour, cut out at ALPHA_CUTOFF, both faces drawn."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    bsdf = next(node for node in tree.nodes if node.type == "BSDF_PRINCIPLED")
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.image = image
    colour = tree.nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "Col"
    mix = tree.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    # the colour sockets of the Mix node (it has float, vector and colour sets under the same names)
    tree.links.new(tex.outputs["Color"], mix.inputs[6])
    tree.links.new(colour.outputs["Color"], mix.inputs[7])
    tree.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    # alpha >= cutoff, written the way the glTF exporter recognises as alphaMode MASK
    below = tree.nodes.new("ShaderNodeMath")
    below.operation = "LESS_THAN"
    below.inputs[1].default_value = ALPHA_CUTOFF
    keep = tree.nodes.new("ShaderNodeMath")
    keep.operation = "SUBTRACT"
    keep.inputs[0].default_value = 1.0
    tree.links.new(tex.outputs["Alpha"], below.inputs[0])
    tree.links.new(below.outputs[0], keep.inputs[1])
    tree.links.new(keep.outputs[0], bsdf.inputs["Alpha"])
    bsdf.inputs["Roughness"].default_value = 0.8
    bsdf.inputs["Metallic"].default_value = 0.0
    # No mirror-like reflection at all (exported as KHR_materials_specular, factor 0): the sheen is in the vertex
    # colours. Flat strips seen edge-on would otherwise mirror the sky as glassy patches on the crown.
    for socket in ("Specular IOR Level", "Specular"):
        if socket in bsdf.inputs:
            bsdf.inputs[socket].default_value = 0.0
            break
    material.use_backface_culling = False
    if hasattr(material, "surface_render_method"):
        material.surface_render_method = "DITHERED"
    return material


def build_hair(head_obj, armature, style, colliders=(), eyes=None, name="Hair", log=print):
    """Grow a hair style on a head and return it as one skinned mesh object.

    head_obj    the skin mesh that carries the head: the whole MakeHuman body, or the head split off
                (then pass the rest of the body in `colliders`). It needs the skin UV layout and the
                "head" vertex group; MakeHuman's helper geometry is ignored.
    armature    the rig; the hair is bound to its "head" bone alone and parented to it.
    style       a dict, a path to a style JSON, or a style's name in pipeline/hair/styles.
    colliders   meshes the hair must rest on and stay out of: the body, garments, glasses.
    eyes        the eyes mesh, for the eye line; without it the eye line is read from the skin.

    The object carries custom properties for the build: "hair_tint" (the colour to multiply by,
    '#rrggbb'), "hair_root" (the colour for the scalp), "hair_style", "hair_triangles".
    """
    style = _load_style(style)
    head = Head(head_obj, colliders=colliders, eyes=eyes, hairline=_hairline(style), log=log)
    if style.get("ears") == "over":
        head.collider = head.collider_wide
    S = head.scale
    rng = np.random.default_rng(zlib.crc32(str(style.get("name", "hair")).encode()) + int(style.get("seed", 0)))
    # drawn and thrown away: the styles were judged with the arrangement that follows from here in the row of numbers
    head.scalp_samples(9000, rng)
    parting = _parting_line(head, style["parting"]) if style.get("parting") else None
    cap_spec = {"offset": 0.003, "shade": 0.45, **style.get("cap", {})}

    # ---------------------------------------------------------------- geometry: the locks cut from the style's flows
    verts, normals, uvs, faces, colour_in = [], [], [], [], []  # colour_in: (flow, s, tangent, out, shift, shade, length); flow -1 the cap, -3 the parting
    streaked = {}
    for index, lock in flow.grow(style, head, rng, log):
        P, N = lock["P"], lock["N"]
        if lock["streak"] is not None:
            streaked[(index, round(lock["length"], 6), round(lock["shift"], 6))] = lock["streak"]
        rows, across = P.shape[0], P.shape[1]
        tangent = np.gradient(P[:, across // 2], axis=0)
        tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-12)
        base = len(verts)
        for i in range(rows):
            for j in range(across):
                o = head.outward(P[i, j])
                verts.append(P[i, j])
                normals.append(_unit(0.85 * N[i, j] + 0.15 * o))
                uvs.append((lock["U"][j], lock["V"][i]))
                colour_in.append((index, lock["s"][i], tangent[i], o, lock["shift"], lock["shade"][i, j], lock["length"]))
        # both faces are drawn, and the client turns the light round on a back face: the front has to look outwards
        facing = float((np.cross(P[1:, 1:] - P[:-1, :-1], P[1:, :-1] - P[:-1, 1:]) * N[:-1, :-1]).sum())
        for i in range(rows - 1):
            for j in range(across - 1):
                a, b, c, d = (base + i * across + j + k for k in (0, 1, across + 1, across))
                faces.extend(((a, b, c), (a, c, d)) if facing > 0.0 else ((a, c, b), (a, d, c)))
    lock_tris = len(faces)

    # ---- the cap: the scalp itself, lifted a few millimetres, so that no skin shows between the locks
    if cap_spec.get("on", True):
        x, y, w, h = strands.TILES["cap"]
        inset = float(cap_spec.get("inset", 2.0))  # texels inside the hairline: the cap's rim stays under the hair
        made = {}

        part_line = parting
        rim_wide = float(cap_spec.get("rim", 14.0))  # texels from the hairline over which the cap counts as hair in the open

        def cap_vertex(key, p, n, depth=0.0):
            if key not in made:
                made[key] = len(verts)
                rim = 1.0 - _smooth(1.0, rim_wide, float(depth))
                if part_line is not None:
                    away = float(np.linalg.norm(part_line - p, axis=1).min())
                    rim = max(rim, 1.0 - _smooth(0.004 * S, 0.013 * S, away))
                p = p + n * float(cap_spec["offset"]) * S
                az, el = head.angles(p)
                verts.append(p)
                normals.append(n)
                # strands run from the top of the head downwards; mirrored at the back, so no seam
                uvs.append(((x + 4 + (w - 8) * abs(az) / 180.0) / strands.SIZE, 1.0 - (y + 3 + (h - 6) * min(1.0, (90.0 - el) / 150.0)) / strands.SIZE))
                colour_in.append((-1, rim, DOWN, n, 0.0, float(cap_spec["shade"]), 0.0))
            return made[key]

        for tri, depth in zip(head.s_v, head.s_depth - inset):
            if head.hat is not None:
                # nothing of the hair under a hat: the cap is cut along the hat's band as it is along the hairline
                # (a few millimetres up under the band, so no skin shows between the two)
                depth = np.minimum(depth, np.array([(head.below_band(head.co[int(v)]) + 0.003) * 800.0 for v in tri]))
            inside = depth > 0.0
            if not inside.any():
                continue
            ring = []  # the part of the triangle inside the hairline, as a polygon
            for k in range(3):
                a, b = int(tri[k]), int(tri[(k + 1) % 3])
                da, db = depth[k], depth[(k + 1) % 3]
                if da > 0.0:
                    ring.append(cap_vertex(a, head.co[a], head.normal[a], da))
                if (da > 0.0) != (db > 0.0):
                    t = da / (da - db)
                    ring.append(cap_vertex((min(a, b), max(a, b)), head.co[a] + (head.co[b] - head.co[a]) * t, _unit(head.normal[a] + (head.normal[b] - head.normal[a]) * t)))
            for k in range(1, len(ring) - 1):
                faces.append((ring[0], ring[k], ring[k + 1]))
    cap_tris = len(faces) - lock_tris
    # ---- the parting itself: a thin line of scalp between the two sides
    part_spec = style.get("parting") or {}
    if parting is not None and part_spec.get("line", True):
        x, y, w, h = strands.TILES["cap"]
        half = 0.5 * float(part_spec.get("width", 0.003)) * S
        line = parting
        lo, hi = part_spec.get("line_span", [0.0, 1.0])  # the share of the parting that shows scalp: further back the hair closes over it
        line = line[int(round(lo * (len(line) - 1))) : max(int(round(hi * (len(line) - 1))) + 1, int(round(lo * (len(line) - 1))) + 2)]
        base = len(verts)
        for k, p in enumerate(line):
            loc, nrm, _, _ = head.scalp_bvh.find_nearest(Vector(p))
            nrm = np.array(nrm)
            aside = _unit(np.cross(nrm, line[min(k + 1, len(line) - 1)] - line[max(k - 1, 0)]))
            for sgn in (-1.0, 1.0):
                verts.append(np.array(loc) + nrm * (float(cap_spec["offset"]) + 0.0008) * S + aside * half * sgn)
                normals.append(nrm)
                uvs.append(((x + 40 + 6 * k) / strands.SIZE, 1.0 - (y + h * 0.5 + 8 * sgn) / strands.SIZE))
                colour_in.append((-3, 0.0, DOWN, nrm, 0.0, 1.0, 0.0))
        for k in range(len(line) - 1):
            a = base + 2 * k
            faces.append((a, a + 1, a + 3))
            faces.append((a, a + 3, a + 2))

    verts = np.array(verts)
    normals = np.array(normals)
    total_tris = len(faces)

    # ---------------------------------------------------------------- colour
    shut = _occlusion(verts, faces, colour_in, head) if style.get("occlusion", 0.7) > 0 else np.zeros(len(verts))
    colours = _colours(style, head, verts, colour_in, shut, streaked)
    top = np.maximum(colours.max(axis=0), 1e-4)
    vertex_colour = np.clip(colours / top, 0.0, 1.0)
    tint = _hex(top)

    # ---------------------------------------------------------------- mesh
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.update()
    uv_layer = mesh.uv_layers.new(name="UVMap")
    loop_vertex = np.empty(len(mesh.loops), dtype=np.int64)
    mesh.loops.foreach_get("vertex_index", loop_vertex)
    uv_layer.data.foreach_set("uv", np.array(uvs)[loop_vertex].ravel())
    attr = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
    rgba = np.ones((len(verts), 4), dtype=np.float32)
    rgba[:, :3] = vertex_colour
    attr.data.foreach_set("color", rgba.ravel())
    mesh.color_attributes.active_color = attr
    mesh.color_attributes.render_color_index = 0
    for poly in mesh.polygons:
        poly.use_smooth = True
    mesh.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
    mesh.materials.append(_material(name + ".generated", _atlas_image(style.get("colour", {}).get("light"))))

    obj = bpy.data.objects.new(name, mesh)
    (head_obj.users_collection[0] if head_obj.users_collection else bpy.context.scene.collection).objects.link(obj)
    # the hair goes where the head goes: one bone, full weight, no simulation
    bind = style.get("bind") or {}
    drape = bind.get("drape")  # [top, bottom]: heights against the eye line (negative: below it), metres on the reference head
    bones = set(armature.data.bones.keys()) if armature is not None else set()
    head_bone, neck_bone, chest_bone = bind.get("head", "head"), bind.get("neck", "neck_01"), bind.get("chest", "spine_03")
    if drape and chest_bone in bones:
        # Long hair lies on the shoulders and the back, so its lengths stay with the chest when the head turns:
        # the same rigid skinning, shared out between head, neck and chest by height. Still nothing simulated.
        depth = head.eye[2] - np.array(verts)[:, 2]
        share = np.array([_smooth(-float(drape[0]) * S, -float(drape[1]) * S, v) for v in depth])
        weights = {head_bone: 1.0 - share, chest_bone: share}
        if neck_bone in bones:
            weights[neck_bone] = 0.6 * (1.0 - np.abs(2.0 * share - 1.0)) * (share > 0.0) * (share < 1.0)
        total = sum(weights.values())
        for bone, w in weights.items():
            group = obj.vertex_groups.new(name=bone)
            for i in np.flatnonzero(w > 1e-4):
                group.add([int(i)], float(w[i] / total[i]), "REPLACE")
    else:
        obj.vertex_groups.new(name=head_bone).add(list(range(len(verts))), 1.0, "REPLACE")
    if armature is not None:
        obj.parent = armature
        modifier = obj.modifiers.new("Armature", "ARMATURE")
        modifier.object = armature
    # a check, not a fix: how many of the hair's own points ended up inside skin or clothes, in the pose it was grown in
    inside, deepest = 0, 0.0
    for v, tag in zip(verts, colour_in):
        if tag[0] < 0:
            continue
        loc, nrm, _, dist = head.collider.find_nearest(Vector(v))
        if loc is not None and float((np.asarray(v) - np.array(loc)) @ np.array(nrm)) < -0.0005:
            inside += 1
            deepest = max(deepest, float(dist))
    obj["hair_inside"] = inside
    log(f"[hairgen] {inside} of the hair's points lie inside skin or clothes (deepest {deepest * 1000:.1f} mm)")
    obj["hair_tint"] = tint
    obj["hair_root"] = _hex(_root_colour(style))
    obj["hair_style"] = str(style.get("name", "hair"))
    obj["hair_triangles"] = total_tris
    obj["hair_generated"] = True
    up = float((style.get("hairline") or {}).get("paint_up", 0.0))  # texels: where pointed roots only close above the line, its paint starts there too (none at the temples)
    obj["hair_line"] = [float(v) for p in (_hairline(style) or HAIRLINE) for v in (p[0] - up * min(1.0, max(0.0, (80.0 - p[1]) / 25.0)), p[1])]  # the hairline used, in the skin layout: [down the face, out from the middle] pairs
    log(f"[hairgen] {style.get('name', 'hair')}: {len(style['flows'])} flows, {lock_tris} lock tris + {cap_tris} cap tris + {total_tris - lock_tris - cap_tris} parting tris = {total_tris}; "
        f"{len(verts)} verts; tint {tint}")
    return obj


def _hairline(style):
    """The style's hairline: the natural one, raised at the forehead or drawn back at the temples."""
    spec = style.get("hairline")
    if not spec:
        return None
    line = [list(p) for p in HAIRLINE]
    for p in line:
        side = p[1]
        p[0] -= float(spec.get("raise", 0.0)) * (1.0 - _smooth(60.0, 100.0, side))  # texels: about 1.25 mm each
        p[0] -= float(spec.get("recede", 0.0)) * math.exp(-(((side - 52.0) / 20.0) ** 2))
        p[0] -= float(spec.get("nape", 0.0)) * _smooth(190.0, 230.0, side)
        p[0] -= float(spec.get("sideburn", 0.0)) * math.exp(-(((side - 108.0) / 13.0) ** 2))  # a shorter sideburn
    return line


def _root_colour(style):
    colour = style.get("colour", {})
    if colour.get("scalp"):  # the skin's paint along the hairline
        return _linear(colour["scalp"])
    roots = colour.get("roots")
    if roots:
        return _linear(roots["color"])
    if colour.get("gradient"):
        return _linear(colour["gradient"][0][1])
    return _linear(colour.get("base", "#2a2522"))


def _occlusion(verts, faces, colour_in, head):
    """How deep each vertex lies under the outside of the hair, 0..1: hair under hair is darker.

    Measured from outside inwards, to the outermost hair in a few directions: locks of one layer that lie
    over each other like roof tiles are all at the surface, a layer underneath is not.
    (The build's own occlusion bake leaves hair-on-hair out, as it must for a single solid hair shape.)
    """
    tree = BVHTree.FromPolygons([Vector(v) for v in verts], faces)
    S = head.scale
    reach = 0.09 * S
    shut = np.zeros(len(verts))
    for i, (_, _, tangent, outward, _, _, _) in enumerate(colour_in):
        side = np.cross(tangent, outward)
        norm = float(np.linalg.norm(side))
        side = side / norm if norm > 1e-6 else np.array([1.0, 0.0, 0.0])
        total = 0.0
        for d, weight in ((outward, 0.4), (outward + side * 0.5, 0.15), (outward - side * 0.5, 0.15), (outward + UP * 0.6, 0.2), (outward - UP * 0.4, 0.1)):
            d = Vector(d).normalized()
            hit = tree.ray_cast(Vector(verts[i]) + d * reach, -d, reach - 0.0005)
            if hit[0] is not None:
                total += weight * _smooth(0.007 * S, 0.04 * S, reach - hit[3])
        shut[i] = total
    return shut


def _colours(style, head, verts, colour_in, shut, streaked=None):
    """Linear RGB per vertex: the dye (root to tip, or by height), each layer's shade, and a baked sheen."""
    spec = style.get("colour", {})
    base = _linear(spec.get("base", "#2a2522"))
    roots = spec.get("roots")
    root_colour = _linear(roots["color"]) if roots else base
    root_len = float(roots.get("length", 0.03)) * head.scale if roots else 0.0
    gradient = spec.get("gradient")  # [[0..1 from the top of the head to the lowest tip, colour], ...]
    stops = [(float(a), _linear(c)) for a, c in gradient] if gradient else None
    tips = spec.get("tips")  # {"color", "from"}: the last part of every strand
    tip_colour = _linear(tips["color"]) if tips else None
    sheen = {"color": "#8c8794", "strength": 0.5, "at": 0.66, "wide": 0.22, "lengths": 0.0, **spec.get("sheen", {})}
    sheen_colour = _linear(sheen["color"])
    occlusion = float(style.get("occlusion", 0.7))
    streaks = spec.get("streaks")  # {"color", "share"}: whole locks in a second colour
    low = float(verts[:, 2].min())
    span = max(1e-4, head.top - low)
    rng = np.random.default_rng(zlib.crc32(str(style.get("name", "hair")).encode()) + 17)
    streak_of = dict(streaked or {})  # locks whose tier says itself how many of them are streaks
    out = np.empty((len(verts), 3))
    for i, (section, s, tangent, outward, shift, shade, length) in enumerate(colour_in):
        p = verts[i]
        if section == -3:  # the parting's line of scalp
            out[i] = _linear((style.get("parting") or {}).get("scalp", "#8d7468"))
            continue
        if stops:
            f = (head.top - p[2]) / span
            colour = stops[-1][1]
            for (a0, c0), (a1, c1) in zip(stops[:-1], stops[1:]):
                if f <= a1:
                    t = _smooth(a0, a1, f)
                    colour = c0 + (c1 - c0) * t
                    break
            if f <= stops[0][0]:
                colour = stops[0][1]
        else:
            colour = base
        if streaks and section >= 0:
            key = int(i // 2) if length == 0.0 else (section, round(length, 6), round(shift, 6))
            if key not in streak_of:
                streak_of[key] = rng.uniform() < float(streaks.get("share", 0.2))
            if streak_of[key]:
                colour = _linear(streaks["color"])
        if tips and section >= 0:
            colour = colour + (tip_colour - colour) * _smooth(float(tips.get("from", 0.6)), min(1.0, float(tips.get("from", 0.6)) + 0.3), s)
        if roots and section >= 0:
            colour = root_colour + (colour - root_colour) * _smooth(0.0, root_len, s * length)
        elif roots and section == -1:
            colour = root_colour
        # hair under hair is darker
        open_ = 1.0 - occlusion * shut[i]
        if section == -1 and s > 0.0:  # the cap's rim (see cap_vertex): hair in the open
            shade = shade + (1.0 - shade) * 0.92 * s
            open_ = 1.0 - occlusion * shut[i] * (1.0 - s)
        colour = colour * shade * open_
        # a strand shines where it lies across the line between the lamp above and the eye outside it
        if section != -1:  # under locks the cap is only the dark between the roots
            level = np.array([outward[0], outward[1], 0.0])
            level = _unit(level) if np.linalg.norm(level) > 0.05 else np.array([0.0, -1.0, 0.0])
            # the band lies where the round of the head turns from facing up to facing out: a ring all the way
            # round, whichever way the hair is combed (each lock's own shift breaks the ring into a zigzag).
            # It goes by where the hair is, not by each lock's own slope, or neighbouring locks differ in patches.
            shine = math.exp(-(((float(outward[2]) + shift - float(sheen["at"])) / float(sheen["wide"])) ** 2))
            facing = 1.0
            # hair that hangs catches the lamp in front of it all the way down
            flat = max(0.0, 1.0 - float(tangent @ level) ** 2) ** 3 * max(0.0, float(outward @ level))
            colour = colour + sheen_colour * (float(sheen["strength"]) * shine * facing + float(sheen.get("lengths", 0.0)) * flat) * shade * open_ * open_
        out[i] = colour
    return out
