"""Pass 4: pieces with painted cloth. One 1024 px atlas per outfit (pipeline/outfits/textures/atlas/<name>.mjs draws it),
clean cut edges, soft outlines, and shade baked where cloth meets cloth.

  Atlas       the painted picture: its regions, and the materials that share it (cloth, satin, metal: at most three)
  Make        a Build (props_lib) whose faces take their UVs from a region of the atlas
  body_sheet  a garment for the trunk as taut cloth round the figure, cut along a drawn outline (the same numbers the
              atlas paints its seams and trims with)
  Skull       places on the head by bearing and height with a steady outward direction: from the shape of the whole
              place, not from the one lock of hair a ray happens to hit
  bake        occlusion of the finished pieces in the game's seated pose, as `_AO` (the web build darkens with it)
  covered     the skin a piece covers, for the hidden-skin list

Units are metres; the character faces -Y, its left is +X. Sizes in the recipes are for a 1.62 m figure, times `s`.
"""
import json
import math
import os

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

import fit as F
import pieces as P
from props_lib import (ARM, FOREARM, LEG, X, Y, Z, Build, facing, frame, move, resample, scale3, skin_matrix, smooth_path, turn,
                       vertex_weights)

TAU = 2 * math.pi
HERE = os.path.dirname(os.path.abspath(__file__))
ATLASES = os.path.join(os.path.dirname(HERE), "textures", "atlas")


# ------------------------------------------------------------------ the picture
class Atlas:
    def __init__(self, name):
        self.name = name
        self.data = json.load(open(os.path.join(ATLASES, name + ".json"), encoding="utf-8"))
        self.size = self.data["size"]
        self.shapes = self.data.get("shapes", {})
        self.made = {}

    def rect(self, region):
        return self.data["regions"][region]["rect"]

    def mm(self, region):
        return self.data["regions"][region]["mm"]

    def wide(self, region):
        """Regions as wide as the picture repeat along u."""
        return self.rect(region)[2] >= self.size

    def uv(self, region, u, v):
        x, y, w, h = self.rect(region)
        if not self.wide(region):
            u = min(1.0, max(0.0, u))
        v = min(1.0, max(0.0, v))
        return ((x + u * w) / self.size, 1.0 - (y + v * h) / self.size)

    def mat(self, kind="cloth"):
        """The atlas as a material: `cloth`, `satin`, `metal`, `gem` or `leather`. The same picture in all of them."""
        name = f"outfit_{self.name}" + ("" if kind == "cloth" else f"_{kind}")
        if name in self.made:
            return self.made[name]
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        mat.use_backface_culling = False
        tree = mat.node_tree
        shader = tree.nodes["Principled BSDF"]
        shader.inputs["Roughness"].default_value = {"cloth": 0.85, "satin": 0.5, "metal": 0.3, "gem": 0.25, "leather": 0.4, "glow": 0.5, "velvet": 0.9, "fur": 0.9, "glass": 0.14, "steel": 0.3, "board": 0.46, "sequin": 0.3, "crystal": 0.08, "pearl": 0.2, "silk": 0.42}[kind]
        shader.inputs["Metallic"].default_value = 1.0 if kind == "metal" else 0.0
        image = tree.nodes.new("ShaderNodeTexImage")
        image.image = bpy.data.images.load(os.path.join(ATLASES, self.name + ".png"), check_existing=True)
        tree.links.new(image.outputs["Color"], shader.inputs["Base Color"])
        if kind == "glow":  # gives off its own colours
            tree.links.new(image.outputs["Color"], shader.inputs["Emission Color"])
            shader.inputs["Emission Strength"].default_value = 1.6
        normal = os.path.join(ATLASES, self.name + "_n.png")
        if kind not in ("gem", "glass", "crystal", "pearl") and os.path.exists(normal):
            image = tree.nodes.new("ShaderNodeTexImage")
            image.image = bpy.data.images.load(normal, check_existing=True)
            image.image.colorspace_settings.name = "Non-Color"
            bump = tree.nodes.new("ShaderNodeNormalMap")
            tree.links.new(image.outputs["Color"], bump.inputs["Color"])
            tree.links.new(bump.outputs["Normal"], shader.inputs["Normal"])
        self.made[name] = mat
        return mat


def fur_card(name, nap=False):
    """The material of soft fur (textures/atlas/fur_cards.mjs): eight clumps of single strands side by side, clear between
    them. Cut out by alpha, both sides drawn. Give it to `fringe(card=...)`.
    `nap`: for cards and shells that lie over something solid: the client lets these cast no shadow, or the layers
    would shade each other to specks."""
    mat = bpy.data.materials.new(f"outfit_fur_{name}" + ("_nap" if nap else ""))
    mat.use_nodes = True
    mat.use_backface_culling = False
    tree = mat.node_tree
    shader = tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = 1.0
    image = tree.nodes.new("ShaderNodeTexImage")
    image.image = bpy.data.images.load(os.path.join(ATLASES, f"fur_{name}.png"), check_existing=True)
    cut = tree.nodes.new("ShaderNodeMath")  # the exporter reads this as alphaMode MASK
    cut.operation = "GREATER_THAN"
    cut.inputs[1].default_value = 0.36 if nap else 0.35  # (the web build would merge two that differ by name only)
    tree.links.new(image.outputs["Color"], shader.inputs["Base Color"])
    tree.links.new(image.outputs["Alpha"], cut.inputs[0])
    tree.links.new(cut.outputs["Value"], shader.inputs["Alpha"])
    return mat


SURFACE = {"cloth": {"class": "cloth"}, "satin": {"class": "satin", "roughness": 0.5}, "metal": {"class": "metal", "roughness": 0.34},
           "gem": {"class": "leather", "roughness": 0.22, "env": 0.9}, "leather": {"class": "leather", "roughness": 0.36}, "velvet": {"class": "velvet"}, "fur": {"class": "fur"},
           "glass": {"class": "cloth", "roughness": 0.14, "env": 1.3}, "steel": {"class": "cloth", "roughness": 0.3, "env": 1.1}, "board": {"class": "cloth", "roughness": 0.46, "env": 0.6},
           "sequin": {"class": "sequin"}, "crystal": {"class": "cloth", "roughness": 0.16, "env": 4.0, "lit": 0.2}, "pearl": {"class": "cloth", "roughness": 0.26, "env": 1.4, "lit": 0.13}, "silk": {"class": "satin", "roughness": 0.42, "env": 0.4}}


class Make(Build):
    """A Build that paints from an atlas: `use(region, kind)` before adding pieces, the old piece functions included."""

    def __init__(self, name, atlas, region=None, kind="cloth"):
        super().__init__(name)
        self.atlas = atlas
        self.region = region
        self.kind = kind
        self.straight = False  # UVs already in atlas space

    def finish(self):
        """Locks of fur take the light of the surface they grow on (`soft`, set by `fringe`), not each its own: with their own
        they glitter like splinters. Their faces are turned that way too, for the client shades backs the other way round."""
        soft = self.bm.verts.layers.float_vector.get("soft") is not None
        obj = super().finish()
        if soft:
            mesh = obj.data
            held = mesh.attributes["soft"].data
            wish = [Vector(item.vector) for item in held]
            for poly in mesh.polygons:
                way = sum((wish[i] for i in poly.vertices), Vector())
                if way.length > 1e-6 and poly.normal.dot(way) < 0:
                    poly.flip()
            mesh.update()
            mesh.normals_split_custom_set_from_vertices([tuple(v) for v in wish])  # (0, 0, 0) leaves a vertex its own
            mesh.attributes.remove(mesh.attributes["soft"])
        return obj

    def use(self, region, kind=None):
        self.region = region
        if kind:
            self.kind = kind
        return self.atlas.mat(self.kind)

    @property
    def mat(self):
        return self.atlas.mat(self.kind)

    def _paint(self, faces, mat, smooth):
        super()._paint(faces, mat, smooth)
        if self.straight or self.region is None:
            return
        wide = self.atlas.wide(self.region)
        for face in faces:
            if all(abs(loop[self.uv].uv[0]) + abs(loop[self.uv].uv[1]) < 1e-9 for loop in face.loops):  # a cap without a picture of its own
                for loop in face.loops:
                    loop[self.uv].uv = self.atlas.uv(self.region, 0.5, 0.55)
                continue
            for loop in face.loops:
                u, v = loop[self.uv].uv
                loop[self.uv].uv = self.atlas.uv(self.region, u if wide else (u % 1.0 if u > 1.0001 or u < 0 else u), v % 1.0 if v > 1.0001 or v < 0 else v)

    # ---- sheets with UVs given as (u, v) in the region
    def cloth(self, rows, uvs, closed=False, weights=None, smooth=True, kind=None, skip=None):
        """A grid of quads. `uvs`: a function (column, row) -> (u, v) in the current region; for a closed sheet the last
        column is asked for as `n`, so that the picture meets itself at the seam."""
        mat = self.atlas.mat(kind or self.kind)
        grid = [[self.bm.verts.new(Vector(p)) for p in row] for row in rows]
        n = len(rows[0])
        if weights is not None:
            for vrow, wrow in zip(grid, weights):
                for v, wt in zip(vrow, wrow):
                    self._give(v, wt)
        faces = []
        for r in range(len(rows) - 1):
            for c in range(n if closed else n - 1):
                if skip and skip(c, r):
                    continue
                c1 = (c + 1) % n
                face = self.bm.faces.new((grid[r][c], grid[r][c1], grid[r + 1][c1], grid[r + 1][c]))
                for loop, (i, j) in zip(face.loops, ((c, r), (c + 1, r), (c + 1, r + 1), (c, r + 1))):
                    loop[self.uv].uv = self.atlas.uv(self.region, *uvs(i, j))
                faces.append(face)
        self.straight = True
        self._paint(faces, mat, smooth)
        self.straight = False
        return grid

    def rope(self, points, radius, region="braid", closed=False, weights=None, sides=5, pitch=0.128, kind=None, squash=1.0, up=None):
        """A round trim along a path (a braid, a chain, a piping): the strip `region` runs along it, once every `pitch` metres."""
        mat = self.atlas.mat(kind or self.kind)
        pts = [Vector(p) for p in points]
        n = len(pts)
        frames, slip = self._frames(pts, closed, up)
        rings, at = [], [0.0]
        for i in range(n):
            normal, side, _ = frames[i]
            spin = -slip * i / n
            r = radius[i] if hasattr(radius, "__len__") else radius
            ring = [self.bm.verts.new(pts[i] + (normal * (math.cos(TAU * k / sides + spin) * squash) + side * math.sin(TAU * k / sides + spin)) * r) for k in range(sides)]
            if weights is not None:
                self._own(ring, weights[i])
            rings.append(ring)
            at.append(at[-1] + (pts[(i + 1) % n] - pts[i]).length if (i < n - 1 or closed) else at[-1])
        total = at[n] if closed else at[n - 1]
        turns = max(1, round(total / pitch * 8)) / 8 if self.atlas.wide(region) else 1.0
        faces = []
        for i in range(n if closed else n - 1):
            r0, r1 = rings[i], rings[(i + 1) % n]
            u0, u1 = at[i] / total * turns, at[i + 1] / total * turns
            for k in range(sides):
                face = self.bm.faces.new((r0[k], r0[(k + 1) % sides], r1[(k + 1) % sides], r1[k]))
                for loop, (u, v) in zip(face.loops, ((u0, k / sides), (u0, (k + 1) / sides), (u1, (k + 1) / sides), (u1, k / sides))):
                    loop[self.uv].uv = self.atlas.uv(region, u, v)
                faces.append(face)
        if not closed:
            for ring in (rings[0][::-1], rings[-1]):
                face = self.bm.faces.new(ring)
                for loop in face.loops:
                    loop[self.uv].uv = self.atlas.uv(region, 0.0, 0.5)
                faces.append(face)
        self.straight = True
        self._paint(faces, mat, True)
        self.straight = False

    def flounce(self, points, downs, outs, width, amp, region="frill", closed=False, wave=0.034, waves=None, rows=3, flare=0.15, weights=None, phase=0.0,
                strip=8, kind=None, taper=0, lean=0.35, per=6, narrow=None, skip=None):
        """A gathered frill hanging from a path: round waves that open towards the hem, each wave leaning a little over
        its neighbour. One wave takes one eighth (`strip`) of the frill's strip in the atlas.
        `taper`: that many waves at each open end run out to nothing. `narrow(t)`: the width along the path (0..1)."""
        mat_kind = kind or self.kind
        pts = [Vector(p) for p in points]
        n = len(pts)
        ring = pts + [pts[0]] if closed else pts
        lengths = [0.0]
        for a, c in zip(ring, ring[1:]):
            lengths.append(lengths[-1] + (c - a).length)
        total = lengths[-1]
        waves = waves or max(3, round(total / wave))
        count = waves * per + (0 if closed else 1)
        grid = [[] for _ in range(rows + 1)]
        wgrid = [[] for _ in range(rows + 1)]
        span = total / waves
        for i in range(count):
            f = i / (count if closed else count - 1)
            d = total * f
            j = 0
            while j < len(ring) - 2 and lengths[j + 1] < d:
                j += 1
            k = (j + 1) % n
            g = 0.0 if lengths[j + 1] - lengths[j] < 1e-9 else min(1.0, (d - lengths[j]) / (lengths[j + 1] - lengths[j]))
            p = ring[j].lerp(ring[j + 1], g)
            down = Vector(downs[j]).lerp(Vector(downs[k]), g).normalized()
            out = Vector(outs[j]).lerp(Vector(outs[k]), g).normalized()
            along = (ring[j + 1] - ring[j]).normalized()
            size = narrow(f) if narrow else 1.0
            if taper and not closed:
                size *= min(1.0, 0.12 + min(f, 1 - f) * waves / taper)
            a = TAU * i / per + phase
            for r in range(rows + 1):
                t = r / rows
                swing = math.sin(a) * amp * t**0.75
                slide = math.cos(a) * span * 0.25 * lean * t**0.8  # the wave leans: a fold, not a sine
                grid[r].append(p + down * (width * size * t) + out * ((swing + flare * width * t) * size) + along * slide)
                if weights is not None:
                    wgrid[r].append(weights[j] if g < 0.5 else weights[k])
        self.region, keep = region, self.region
        # the strip's valley (three quarters of a wave) under the swing's low point
        self.cloth(grid, lambda c, r: ((c / per + phase / TAU) / strip, r / rows), closed=closed, weights=wgrid if weights is not None else None, kind=mat_kind,
                   skip=(lambda c, r: skip(c / count)) if skip else None)
        self.region = keep
        return grid


# ------------------------------------------------------------------ cutting a sheet along an outline
def signed(polygon, x, y):
    """Distance to a closed outline, positive inside."""
    inside = False
    best = 1e18
    n = len(polygon)
    for i in range(n):
        (ax, ay), (bx, by) = polygon[i], polygon[(i + 1) % n]
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
        dx, dy = bx - ax, by - ay
        t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / max(1e-12, dx * dx + dy * dy)))
        best = min(best, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2)
    d = math.sqrt(best)
    return d if inside else -d


def rounded(points, steps=6, closed=False):
    """A smooth line through drawn points (Catmull-Rom), as the atlas draws it."""
    n = len(points)
    at = (lambda i: points[i % n]) if closed else (lambda i: points[max(0, min(n - 1, i))])
    out = []
    for i in range(n if closed else n - 1):
        a, b, c, d = at(i - 1), at(i), at(i + 1), at(i + 2)
        for k in range(steps):
            t = k / steps
            out.append(tuple(0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t**3) for j in range(2)))
    if not closed:
        out.append(tuple(points[-1]))
    return out


def clip(verts, faces, field):
    """Keep the part of a mesh where `field(vertex)` is positive, with a clean edge through the faces it crosses.
    A vertex is a tuple of Vectors / numbers that can be blended (`blend`). Returns (verts, faces, edge chains)."""
    value = [field(v) for v in verts]
    out, index, cut = [], {}, {}

    def keep(i):
        if i not in index:
            index[i] = len(out)
            out.append(verts[i])
        return index[i]

    def cross(i, j):
        key = (min(i, j), max(i, j))
        if key not in cut:
            a, b = key
            lo, hi, fa = 0.0, 1.0, value[a]
            for _ in range(9):  # the outline is curved: look for the crossing, not for the chord's
                mid = (lo + hi) / 2
                fm = field(blend(verts[a], verts[b], mid))
                if (fm > 0) == (fa > 0):
                    lo = mid
                else:
                    hi = mid
            cut[key] = len(out)
            out.append(blend(verts[a], verts[b], (lo + hi) / 2))
        return cut[key]

    kept, edges = [], []
    for face in faces:
        ring, seam = [], []
        for i, j in zip(face, face[1:] + face[:1]):
            if value[i] > 0:
                ring.append(keep(i))
            if (value[i] > 0) != (value[j] > 0):
                c = cross(i, j)
                ring.append(c)
                seam.append(c)
        if len(ring) >= 3:
            kept.append(ring)
            if len(seam) == 2:
                edges.append(tuple(seam))
    near = {}
    for a, b in edges:
        near.setdefault(a, []).append(b)
        near.setdefault(b, []).append(a)
    chains, seen = [], set()
    for start in sorted(near, key=lambda i: len(near[i])):  # open ends first
        if start in seen:
            continue
        chain, cur = [start], start
        seen.add(start)
        while True:
            nxt = [k for k in near[cur] if k not in seen]
            if not nxt:
                break
            cur = nxt[0]
            seen.add(cur)
            chain.append(cur)
        chains.append((chain, len(near[start]) == 2 and start in near[cur] and len(chain) > 2))
    return out, kept, chains


def blend(a, b, k):
    out = []
    for p, q in zip(a, b):
        if isinstance(p, dict):
            m = {n: x * (1 - k) for n, x in p.items()}
            for n, x in q.items():
                m[n] = m.get(n, 0.0) + x * k
            out.append(m)
        elif isinstance(p, Vector):
            out.append(p.lerp(q, k))
        else:
            out.append(p + (q - p) * k)
    return tuple(out)


# ------------------------------------------------------------------ cloth round the trunk
FRONT, SIDE_AT, BACK_AT = 220.0, 220.0, 305.0


def across(degrees):
    """The drawing's x for a bearing round the trunk: the front quarter 220 wide, the back quarter 85 (hair and chair hide it)."""
    a = abs(degrees)
    return a / 90 * SIDE_AT if a <= 90 else SIDE_AT + (a - 90) / 90 * (BACK_AT - SIDE_AT)


def bearing(x):
    """The other way round: the bearing of a drawing's x on a sheet drawn whole (its front's middle at 305)."""
    a = abs(x - BACK_AT)
    return math.copysign(a / SIDE_AT * 90 if a <= SIDE_AT else 90 + (a - SIDE_AT) / (BACK_AT - SIDE_AT) * 90, x - BACK_AT)


def body_sheet(w, make, region, outline, top, height, lift=0.0045, columns=(5.5, 11.0), step=0.0145, bridge=1.0, closed_front=True, extra=None, straight=None,
               under=(), edge=None, holes=(), whole=False):
    """A garment for the trunk (rest pose): taut cloth round the figure from `top` (a height, metres) down `height` mm,
    cut along `outline` (a closed polygon in the drawing's x and y, for one half; the other half is its mirror).
    `holes`: closed polygons cut out of it (an armhole inside a strap that runs over the shoulder).
    `whole`: the drawing is the whole garment, 610 wide as seen from the front (x 305 the middle, his right at x 85).
    `bridge` 1 pulls the cloth straight over hollows, 0 follows the skin (a number, or a function of degrees and y: 0 round an
    opening, whose edge would otherwise stand off the hollow it shows). `extra(degrees, y)` adds metres of standing
    off. Returns (vertices, edge chains): each vertex (place, x, y, degrees)."""
    s = P.size_of(w)
    across_ = (lambda deg: BACK_AT + math.copysign(across(deg), deg)) if whole else across
    shell = w.shell([w.body] + list(under), without=ARM, rest=True)
    angles = []
    a = -180.0
    while a < 180.0 - 1e-6:
        angles.append(a)
        a += columns[0] if -96 <= a < 96 else columns[1]
    n = len(angles)
    rows = max(3, round(height / 1000 * s / (step * s))) + 1
    grid = []
    for r in range(rows):
        y = height * r / (rows - 1)
        z = top - y / 1000 * s
        centre = w.axis(z)
        centre.z = z
        hits, raw = [], {}
        for k in range(96):
            t = TAU * k / 96
            away = -Y * math.cos(t) + X * math.sin(t)
            hit = shell.cast(centre + away * 0.6, centre, 0.6)
            if hit:
                d = hit[0] - centre
                hits.append((-d.y, d.x))
                raw[k] = d.length
        outline2 = F.hull(hits)
        row = []
        for deg in angles:
            t = math.radians(deg)
            taut = F.hull_radius(outline2, t % TAU) or 0.1
            k = (deg / 360 * 96) % 96
            near = raw.get(int(k) % 96), raw.get((int(k) + 1) % 96)
            own = near[0] + (near[1] - near[0]) * (k - int(k)) if None not in near else taut
            row.append(own + (taut - own) * (bridge(deg, y) if callable(bridge) else bridge))
        grid.append(row)
    for _ in range(2):  # even the cloth out up and down, so it spans under the bust as a cut piece does
        grid = [[(grid[max(0, r - 1)][c] + 2 * grid[r][c] + grid[min(rows - 1, r + 1)][c]) / 4 for c in range(n)] for r in range(rows)]
        grid = [[(row[c - 1] + 4 * row[c] + row[(c + 1) % n]) / 6 for c in range(n)] for row in grid]
    verts, faces = [], []
    for r in range(rows):
        y = height * r / (rows - 1)
        z = top - y / 1000 * s
        centre = w.axis(z)
        centre.z = z
        for c, deg in enumerate(angles):
            t = math.radians(deg)
            away = -Y * math.cos(t) + X * math.sin(t)
            p = centre + away * (grid[r][c] + lift + (extra(deg, y) if extra else 0.0))
            p = shell.outside(p, lift * 0.8, 2)
            verts.append((p, deg, y))
    for r in range(rows - 1):
        for c in range(n):
            c1 = (c + 1) % n
            faces.append([r * n + c, r * n + c1, (r + 1) * n + c1, (r + 1) * n + c])
    # the seam at the back: the last column's right edge is the first column at +180
    seam = {}
    for face in faces:
        degs = [verts[i][1] for i in face]
        if max(degs) - min(degs) > 180:
            for k, i in enumerate(face):
                if verts[i][1] < 0:
                    if i not in seam:
                        seam[i] = len(verts)
                        verts.append((verts[i][0].copy(), verts[i][1] + 360.0, verts[i][2]))
                    face[k] = seam[i]
    make.uncut = list(verts)  # for a Sheet: what lies on the garment follows it past its cut edges
    shape = [tuple(p) for p in outline]
    cuts = [[tuple(p) for p in hole] for hole in holes]
    field = lambda v: min([signed(shape, across_(v[1]), v[2])] + [-signed(cut, across_(v[1]), v[2]) for cut in cuts])
    verts, faces, chains = clip(verts, faces, field)
    W, H = make.atlas.mm(region)
    made = [make.bm.verts.new(p) for p, _, _ in verts]
    out = []
    for face in faces:
        try:
            f = make.bm.faces.new([made[i] for i in face])
        except ValueError:
            continue
        for loop, i in zip(f.loops, face):
            loop[make.uv].uv = make.atlas.uv(region, across_(verts[i][1]) / W, verts[i][2] / H)
        out.append(f)
    make.straight = True
    make._paint(out, make.mat, True)
    make.straight = False
    make.bm.verts.ensure_lookup_table()
    if edge:  # a rolled edge along every cut
        for chain, closed in chains:
            pts = [verts[i][0] for i in chain]
            if len(pts) > 3:
                pts = smooth_path(pts, 1, closed=closed)
                make.rope(pts, edge[0], edge[1], closed=closed, sides=5, kind=edge[2] if len(edge) > 2 else None)
    return verts, chains, shell


class Sheet:
    """The places of a whole body_sheet that was not cut, for laying things on it without a ripple: `at(degrees, y)`
    goes between the four places round it and smooths over `soft` rows and columns."""

    def __init__(self, verts, soft=1, smooth_out=False):
        # smooth_out: the outward direction goes smoothly between the places of the sheet, not cell by cell: where the sheet
        # bends sharply (into the neck) a band lifted off it along its cells' own directions came out in kinks
        self.smooth_out = smooth_out
        self.degs = sorted({round(v[1], 3) for v in verts if v[1] < 179.9})
        self.ys = sorted({round(v[2], 3) for v in verts})
        found = {(round(v[1], 3), round(v[2], 3)): v[0] for v in verts}
        grid = [[found.get((d, y)) for d in self.degs] for y in self.ys]
        self.grid = [row for row in grid if None not in row]
        self.ys = [y for y, row in zip(self.ys, grid) if None not in row]
        rows, n = len(self.grid), len(self.degs)
        for _ in range(soft):
            self.grid = [[(self.grid[max(0, r - 1)][c] + self.grid[min(rows - 1, r + 1)][c] + self.grid[r][c - 1] + self.grid[r][(c + 1) % n] + self.grid[r][c] * 2) / 6 for c in range(n)] for r in range(rows)]

    def at(self, degrees, y):
        import bisect

        n = len(self.degs)
        d = (degrees + 180) % 360 - 180
        c = bisect.bisect_right(self.degs, d) - 1
        d0, d1 = self.degs[c], self.degs[c + 1] if c + 1 < n else 180.0
        f = (d - d0) / max(1e-9, d1 - d0)
        r = max(0, min(len(self.ys) - 2, bisect.bisect_right(self.ys, y) - 1))
        g = (y - self.ys[r]) / (self.ys[r + 1] - self.ys[r])
        g = max(0.0, min(1.0, g))
        c1 = (c + 1) % n
        place = self.grid[r][c].lerp(self.grid[r][c1], f).lerp(self.grid[r + 1][c].lerp(self.grid[r + 1][c1], f), g)
        t = math.radians(d)
        away = -Y * math.cos(t) + X * math.sin(t)
        if self.smooth_out:
            rows = len(self.grid)

            def corner(rr, cc):
                across_ = self.grid[rr][(cc + 1) % n] - self.grid[rr][(cc - 1) % n]
                down_ = self.grid[min(rows - 1, rr + 1)][cc] - self.grid[max(0, rr - 1)][cc]
                o = down_.cross(across_).normalized()
                return o if o.dot(away) > 0 else -o

            out = corner(r, c).lerp(corner(r, c1), f).lerp(corner(r + 1, c).lerp(corner(r + 1, c1), f), g).normalized()
            return place, out
        across_ = self.grid[r][c1] - self.grid[r][c]
        down_ = self.grid[r + 1][c] - self.grid[r][c]
        out = down_.cross(across_).normalized()
        return place, (out if out.dot(away) > 0 else -out)


def on_sheet(verts, degrees, y):
    """The place on a body_sheet nearest to a bearing and a height of the drawing: (place, outward direction)."""
    if isinstance(verts, Sheet):
        return verts.at(degrees, y)
    near = sorted(verts, key=lambda v: (v[1] - degrees) ** 2 * 6 + (v[2] - y) ** 2)[:6]
    total = sum(1 / (1 + (v[1] - degrees) ** 2 * 6 + (v[2] - y) ** 2) for v in near)
    place = sum((v[0] * (1 / (1 + (v[1] - degrees) ** 2 * 6 + (v[2] - y) ** 2)) for v in near), Vector()) / total
    t = math.radians(degrees)
    return place, (-Y * math.cos(t) + X * math.sin(t))


def laid(make, region, verts, line, width, lift, rows=4, uv=None, mirror=False, kind=None):
    """A band laid on a whole sheet along `line` (places of its drawing), `width` mm to the side of it that lies on the
    cloth (a number, or a function of 0..1 along it; + is to the right of the line's way). `lift(u, v)`: metres above the
    sheet. Returns the grid, line first, and the outward direction there."""
    n = len(line)
    grid, outs = [], []
    for r in range(rows):
        v = r / (rows - 1)
        row, orow = [], []
        for i in range(n):
            (ax, ay), (bx, by) = line[max(0, i - 1)], line[min(n - 1, i + 1)]
            l = math.hypot(bx - ax, by - ay) or 1.0
            u = i / (n - 1)
            wide = width(u) if callable(width) else width
            x, y = line[i][0] - (by - ay) / l * wide * v, line[i][1] + (bx - ax) / l * wide * v
            place, out = on_sheet(verts, bearing(x), y)
            row.append(place + out * lift(u, v))
            orow.append(out)
        grid.append(row)
        outs.append(orow)
    keep = make.region
    make.region = region
    length = sum((q - p).length for p, q in zip(grid[0], grid[0][1:])) * 1000 / make.atlas.mm(region)[0]
    make.cloth(grid, uv or (lambda c, r: (c / (n - 1) * (length if make.atlas.wide(region) else 1.0), r / (rows - 1))), kind=kind)
    make.region = keep
    return grid, outs


def fringe(make, points, downs, outs, length, region, spacing=0.0048, layers=2, half=0.0024, closed=False, weights=None, wild=0.35, lift=0.25, seed=3, droop=0.0, kind=None, keep_=None, card=None, strip=(0.0, 1.0)):
    """The hairy edge of a pelt: locks along a path, every one of its own length and lean, in layers. It is what makes fur
    look like fur in the outline. 4 triangles a lock (`keep_(root, tip)` says no to one, under the wearer say). `lift`: how far they stand off (0 along `downs`, 1 half-way out);
    `droop`: metres the tips sink. `weights` go with `points`.
    `card` (see `fur_card`): each lock is a card of many single strands instead of one blade; `half` is then half the card.
    `strip`: where in the picture's height the cards lie, from its upper edge (fur_shell.mjs keeps them under its shells)."""
    import random

    dice = random.Random(seed)
    ring = [Vector(p) for p in points] + ([Vector(points[0])] if closed else [])
    lengths = [0.0]
    for a, c in zip(ring, ring[1:]):
        lengths.append(lengths[-1] + (c - a).length)
    n = len(points)
    U = make.atlas.mm(region)[0] / 1000
    keep = make.region
    make.region = region
    soft = make.bm.verts.layers.float_vector.get("soft") or make.bm.verts.layers.float_vector.new("soft")
    for layer in range(layers):
        d = spacing * (0.5 * layer + 0.3)
        while d < lengths[-1]:
            j = 0
            while j < len(ring) - 2 and lengths[j + 1] < d:
                j += 1
            k = (j + 1) % n
            g = (d - lengths[j]) / max(1e-9, lengths[j + 1] - lengths[j])
            along = (ring[j + 1] - ring[j]).normalized()
            down = Vector(downs[j]).lerp(Vector(downs[k]), g).normalized()
            out = Vector(outs[j]).lerp(Vector(outs[k]), g).normalized()
            long = length * (0.55 + 0.75 * dice.random()) * (1.0 if layer == 0 else 0.8)
            way = (down + out * (lift * (0.4 + 1.2 * dice.random()) + 0.25 * layer) + along * (dice.random() * 2 - 1) * wild).normalized()
            root = ring[j].lerp(ring[j + 1], g) - down * 0.004 + out * (0.0012 + 0.0022 * layer)
            wide = half * (0.7 + 0.7 * dice.random())
            side = way.cross(out).normalized()
            bend = (down * 0.5 - out * 0.35 + along * (dice.random() - 0.5) * 0.8) * long * 0.22
            rows = []
            for t, w_ in ((0.0, 0.9), (0.45, 1.0), (1.0, 1.15 if card else 0.12)):
                c = root + way * long * t + bend * t * t - Z * droop * t * t
                rows.append([c - side * wide * w_, c + side * wide * w_])
            d += spacing * (0.7 + 0.6 * dice.random())
            if keep_ and not keep_(root, root + way * long):
                continue
            u0 = dice.random() * (U - 0.02) / U
            wide_u = 2 * wide / U
            found = [[weights[j if g < 0.5 else k]] * 2] * 3 if weights is not None else None
            if card:
                clump = dice.randrange(8)
                made = [[make.bm.verts.new(p) for p in row] for row in rows]
                if found:
                    for vrow, wrow in zip(made, found):
                        for v, wt in zip(vrow, wrow):
                            make._give(v, wt)
                faces = []
                for r in range(2):
                    face = make.bm.faces.new((made[r][0], made[r][1], made[r + 1][1], made[r + 1][0]))
                    for loop, (i, j) in zip(face.loops, ((0, r), (1, r), (1, r + 1), (0, r + 1))):
                        loop[make.uv].uv = ((clump + i) / 8, 1 - strip[0] - (0.0, 0.5, 1.0)[j] * (strip[1] - strip[0]))
                    faces.append(face)
                make.straight = True
                make._paint(faces, card, True)
                make.straight = False
            else:
                made = make.cloth(rows, lambda c, r: (u0 + c * wide_u, (0.1, 0.5, 0.97)[r]), weights=found, kind=kind)
            glow = (out + down * 0.25 + along * (dice.random() - 0.5) * (0.12 if card else 0.5)).normalized()
            for v in (v for row in made for v in row):
                v[soft] = glow
    make.region = keep


def shells(make, grid, outs, combs, card, hair, uv, tall, weights=None, edge=True):
    """Short fur over a grid: the painted pelt and thinner and thinner layers of combed hair over it (fur_shell.mjs's
    picture, `tall` pixels high), `hair`: how far each stands off, 0 the pelt itself. `combs`: which way the hair lies, a
    layer higher up lies further that way. `uv(column, row)`: u along the hair (240 mm the picture), v across (130 mm)."""
    strip = 160 / tall
    ping = lambda x: 0.005 + 0.99 * (1 - abs(1 - (x % 2.0)))
    for layer, away in enumerate(hair):
        made = [[make.bm.verts.new(p + o * away + d * away * 0.8) for p, o, d in zip(row, orow, drow)] for row, orow, drow in zip(grid, outs, combs)]
        if weights is not None:
            for vrow, wrow in zip(made, weights):
                for v, wt in zip(vrow, wrow):
                    make._give(v, wt)
        faces = []
        for r in range(len(made) - 1):
            for c in range(len(made[0]) - 1):
                face = make.bm.faces.new((made[r][c], made[r][c + 1], made[r + 1][c + 1], made[r + 1][c]))
                for loop, (i, j) in zip(face.loops, ((c, r), (c + 1, r), (c + 1, r + 1), (c, r + 1))):
                    u, v = uv(i, j)
                    loop[make.uv].uv = (ping(u), 1 - strip * (layer + 0.012 + 0.976 * ping(v)))
                faces.append(face)
        make.straight = True
        make._paint(faces, card, True)
        make.straight = False


def neck_band(w, make, region, low=(-0.034, -0.004), top=(0.014, 0.040), lift=0.0085, spread=0.013, count=40, rows=4, lean=0.002, edge=("braid", 0.0018), gap=0.0, mirror=True,
              neck=0.55, kind=None, sag=None):
    """A standing collar (rest pose). It goes by the neck as it is now, bearing by bearing: its top edge is a tilted level
    (`top`, metres over the neck joint, in front and behind), its foot runs down the neck to where that spreads into the
    shoulders by more than `spread`, no lower than `low`. So it lies round the neck with a gap of `lift` everywhere and is
    never buried. Its top turns partly with the neck (`neck`). `gap`: half the opening in front, radians.
    Returns (rows from the foot up, weights)."""
    s = P.size_of(w)
    shell = w.shell([w.body, w.head], without=ARM, rest=True)
    mid = w.joint("neck_01", rest=True)
    tip = w.joint("head", rest=True)
    axis = lambda z: mid.lerp(tip, max(-0.8, min(1.0, (z - mid.z) / max(1e-6, tip.z - mid.z))))
    n = count
    angles = [(gap + (TAU - 2 * gap) * i / (n - 1)) if gap else TAU * i / n for i in range(n)]
    away = [-Y * math.cos(a) + X * math.sin(a) for a in angles]
    front = [(1 + math.cos(a)) / 2 for a in angles]

    def reach(i, z):
        c = axis(z)
        c = Vector((c.x, c.y, z))
        hit = shell.cast(c + away[i] * 0.2, c, 0.2)
        return (hit[0] - c).length if hit else None

    def even(values, times, keep=None):
        for _ in range(times):
            q = [(values[i - 1] + 2 * values[i] + values[(i + 1) % n]) / 4 if not gap else (values[max(0, i - 1)] + 2 * values[i] + values[min(n - 1, i + 1)]) / 4 for i in range(n)]
            values = [max(x, k) for x, k in zip(q, keep)] if keep else q
        return values

    level = [mid.z + (top[1] + (top[0] - top[1]) * f) * s for f in front]
    least = [mid.z + (low[1] + (low[0] - low[1]) * f) * s for f in front]
    round_neck = [reach(i, level[i]) or 0.055 * s for i in range(n)]
    usual = sorted(round_neck)[n // 2]
    round_neck = even([min(x, usual * 1.35) for x in round_neck], 4)
    foot = []
    for i in range(n):
        z = level[i] - 0.012 * s
        while z > least[i] and (reach(i, z - 0.003) or 0) < round_neck[i] + spread * s * (1 + 2.4 * front[i] ** 2):  # in front it follows the chest further down
            z -= 0.003
        foot.append(max(z, least[i]))
    foot = even(foot, 5)
    rows_out, weights = [], []
    for r in range(rows):
        t = r / (rows - 1)
        z = [f + (l - f) * t for f, l in zip(foot, level)]
        need = [min(reach(i, z[i]) or 0, round_neck[i] + spread * s * (1.5 + 2.2 * front[i] ** 2)) for i in range(n)]
        radii = [max(x, base + spread * s * 0.45 * (1 - t)) for x, base in zip(need, round_neck)]
        radii = even(radii, 3, keep=need)
        row = []
        for i in range(n):
            c = axis(z[i])
            row.append(Vector((c.x, c.y, z[i])) + away[i] * (radii[i] + lift + 0.0035 * front[i] ** 2 * (1 - t) + lean * t + (sag(angles[i], t) if sag else 0.0)))
        rows_out.append(row)
        k = neck * F.smoothstep(0.0, 1.0, t)
        weights.append([{"neck_01": k, "spine_03": 1 - k} if k > 1e-3 else {"spine_03": 1.0}] * n)
    make.region, keep = region, make.region
    span = n - 1 if gap else n
    u = (lambda c: 1 - abs(1 - c / span * 2)) if mirror else (lambda c: c / span)
    make.cloth(rows_out[::-1], lambda c, r: (u(c), r / (rows - 1)), closed=not gap, weights=weights[::-1], kind=kind)
    make.region = keep
    if edge:
        make.rope(rows_out[-1], edge[1] * s, edge[0], closed=not gap, weights=weights[-1], sides=4)
    return rows_out, weights


def keep_off_neck(c, obj, where, margin=0.004, most=0.03, reach=0.012, rounds=2, seats=(2,)):
    """A piece bound to the trunk round a neck (collar, lapel tips, their edging) is kept off the skin that goes with the neck
    and the head, in every pose the game dumped: seated the head hangs forward of the rest pose, and in the hand-held poses
    it looks down, and skin bound to neck and head then went through cloth bound to the chest, in points.
    For each vertex where `where(rest place)` holds: in each pose, how far the skin comes within `margin` of it (along the
    skin's outward side); the worst push, carried back into the rest pose, moves the vertex, and the cloth within `reach` of it
    moves with it, fading (so an edging moves with its panel). At most `most` metres. Returns how many moved and the most."""
    w = c.w
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    poses = [c.poses.skins(name, seat) for seat in seats for name in c.poses.names(seat)]
    moving = lambda weights: sum(x for name, x in weights.items() if name.startswith(("neck", "head"))) > 0.05
    skins = []
    for other in (w.body, w.head):
        if other is None:
            continue
        table = vertex_weights(other, w.bones)
        polys = [tuple(p.vertices) for p in other.data.polygons if any(moving(table[i]) for i in p.vertices)]
        skins.append((other, table, polys))
    moved_total, worst = 0, 0.0
    for _ in range(rounds):
        table = vertex_weights(obj, w.bones)
        rest = [world @ v.co for v in obj.data.vertices]
        chosen = [i for i, p in enumerate(rest) if where(p)]
        push = {}
        for skin_of in poses:
            trees = [BVHTree.FromPolygons(F.posed_points(other, t, skin_of), polys) for other, t, polys in skins]
            mats = {}
            for i in chosen:
                key = tuple(sorted(table[i].items()))
                m = mats.get(key)
                if m is None:
                    m = mats[key] = skin_matrix(table[i], skin_of)
                q = m @ rest[i]
                best = None
                for tree in trees:
                    spot, way, _, far = tree.find_nearest(q, margin + 0.03)
                    if spot is not None and (best is None or far < best[2]):
                        best = (spot, way, far)
                if best is None:
                    continue
                spot, way, _ = best
                short = margin - (q - spot).dot(way)
                if short <= 0:
                    continue
                turn_ = m.to_3x3().to_quaternion().to_matrix().inverted()
                p = turn_ @ (way * short)
                if i not in push or p.length > push[i].length:
                    push[i] = p
        if not push:
            break
        tree = KDTree(len(push))
        for k, i in enumerate(push):
            tree.insert(rest[i], k)
        tree.balance()
        order = list(push)
        moved = 0
        for v, p in zip(obj.data.vertices, rest):
            found = tree.find_range(p, reach)
            if not found:
                continue
            total, share = Vector(), 0.0
            size = 0.0
            for _, k, d in found:
                f = 1 - F.smoothstep(0.0, reach, d)
                size = max(size, push[order[k]].length * f)
                total += push[order[k]] * f
                share += f
            if size < 1e-5 or total.length < 1e-9:
                continue
            step = total.normalized() * min(size, most)
            v.co = back @ (p + step)
            moved += 1
            worst = max(worst, step.length)
        obj.data.update()
        moved_total = max(moved_total, moved)
    print("KEPT OFF THE NECK", obj.name, moved_total, "points moved, most", round(worst * 1000, 1), "mm")
    return moved_total, worst


# ------------------------------------------------------------------ sleeves and leg warmers
def on_limb(w, side, start, end, kind="arm"):
    """A test for `covered`: is a place of the skin between two marks along an arm or a leg (the marks of limb_cloth)."""
    points = P.limb_points(w, side, kind)
    line = [(t / 20, P.limb_at(points, t / 20)[0]) for t in range(41)]
    return lambda p: start < min(line, key=lambda e: (e[1] - p).length_squared)[0] < end


def arm_rule(side):
    """Bone weights along a scripted sleeve: the elbow's bend spread over a hand's breadth, so cloth neither tears on its
    outside nor folds up on its inside. (The skin under it is hidden: it bends more sharply.)"""
    def rule(t):
        k = F.smoothstep(0.70, 1.30, t)
        return {n: x for n, x in ((f"upperarm_{side}", 1 - k), (f"lowerarm_{side}", k)) if x > 1e-4}
    return rule


def limb_cloth(w, make, region, side, shell, profile, count=20, kind="arm", lift=0.005, wave=None, sag=None, mirror=False, turn_to=None, weights=None, uv=None,
               surface=None, inside=0.0, reverse=False, down=None, flat=None, onward=()):
    """Cloth round an arm or a leg: rings at `profile` = (t, radius or None for the skin, stand-off added) along the limb
    (t 0..1 the first bone, 1..2 the second). `wave(angle, t)` adds metres to the radius (gathers, slouch), `sag(t)` lets
    the ring's middle hang. u runs round the limb from its inner side, v down it. Returns the rings and their weights.
    `onward` = (metres along the limb, metres inwards)…: the last ring carried on past the edge of the sleeve it was measured
    on; measured there it would fall on the sleeve here and on the skin there, and end in teeth."""
    points = P.limb_points(w, side, kind)
    rule = arm_rule(side) if kind == "arm" else P.limb_weights(side, kind)
    mid_along = P.limb_at(points, profile[len(profile) // 2][0])[1]
    # the seam faces the body: u = 0.5 is the outer side
    hint = turn_to or (Vector((-1 if side == "l" else 1, 0, 0)))
    u0 = hint - mid_along * hint.dot(mid_along)
    u0 = u0.normalized() if u0.length > 1e-4 else P.limb_frame(mid_along)[0]
    rows, wrows = [], []
    for step in profile:
        t, radius, off = (*step, 0.0)[:3]
        here, along = P.limb_at(points, t)
        u = u0 - along * u0.dot(along)
        u = u.normalized() if u.length > 1e-4 else P.limb_frame(along)[0]
        v = along.cross(u).normalized()
        ring = F.taut_ring(shell, here, u, v, count, lift + off, rays=36, reach=0.22)
        if radius is not None:
            mean = sum((p - here).length for p in ring) / count
            r = max(radius, mean)
            centre = here + (down or -Z) * (sag(t) if sag else 0.0)
            ring = [centre + (u * math.cos(TAU * i / count) + v * math.sin(TAU * i / count)) * r for i in range(count)]
        middle = sum(ring, Vector()) / count
        if wave:
            ring = [p + (p - middle).normalized() * wave(TAU * i / count, t) for i, p in enumerate(ring)]
        if inside:
            ring = [p + (middle - p).normalized() * inside for p in ring]
        if flat:  # (which way, metres or a function of t): thinner on the side the arm lies on
            outs = [(p - middle).normalized() for p in ring]
            press = flat[1](t) if callable(flat[1]) else flat[1]
            ring = [p - o * press * max(0.0, o.dot(flat[0])) for p, o in zip(ring, outs)]
        if side == "r":  # wound the other way, so that left and right are mirror images
            ring = [ring[0]] + ring[:0:-1]
        rows.append(ring)
        wrows.append([rule(t)] * count)
    if onward:
        last, step = rows[-1], P.limb_at(points, profile[-1][0])[1]
        middle = sum(last, Vector()) / count
        for far, inwards in onward:
            rows.append([p + step * far + (middle - p).normalized() * inwards for p in last])
            wrows.append(wrows[-1])
        profile = list(profile) + [(profile[-1][0] + 0.004 * (k + 1), None, 0.0) for k in range(len(onward))]
    given = weights if weights is not None else (None if surface else wrows)
    make.region, keep = region, make.region
    t0, t1 = profile[0][0], profile[-1][0]
    tv = [(p[0] - t0) / (t1 - t0) for p in profile]
    span = (lambda c: 1 - abs(1 - c / count * 2)) if mirror else (lambda c: c / count)
    make.cloth(rows, uv or (lambda c, r: (span(c), 1 - tv[r] if reverse else tv[r])), closed=True, weights=given)
    make.region = keep
    return rows, wrows


def hang(w, design, bone):
    """Which way is down for cloth on a bone that is shaped on the standing figure but judged in the game's pose."""
    return (skin_matrix({bone: 1.0}, design).to_3x3().inverted() @ -Z).normalized()


def under_side(w, design, side, t=1.8):
    """Which way is down at a place of the arm in the game's pose, for cloth that is shaped on the standing figure: the
    side a hand lies on. The stage lifts a hand off the table by its sleeve, so a cuff is thin and its frill short there."""
    return (skin_matrix(arm_rule(side)(t), design).to_3x3().inverted() @ -Z).normalized()


def short_under(ring, down, least=0.3):
    """`narrow` for a frill round `ring`: full width on top, `least` of it on the side facing `down`."""
    middle = sum(ring, Vector()) / len(ring)
    facing_down = [(p - middle).normalized().dot(down) for p in ring]
    count = len(ring)

    def narrow(f):
        at = f * count
        i = int(at) % count
        d = facing_down[i] + (facing_down[(i + 1) % count] - facing_down[i]) * (at - int(at))
        return 1 - (1 - least) * F.smoothstep(-0.1, 0.65, d)

    return narrow


def ring_frill(make, ring, along, width, amp=0.005, waves=10, flare=0.4, weights=None, region="frill", **more):
    """A frill round the end of a sleeve or a leg."""
    middle = sum(ring, Vector()) / len(ring)
    return make.flounce(ring, [along] * len(ring), [(p - middle).normalized() for p in ring], width, amp, region=region, closed=True, waves=waves, flare=flare, weights=weights, **more)


# ------------------------------------------------------------------ on a scripted skirt (fit.Skirt)
def on_cushion(make, seat, lift=0.004):
    """What a panel's own thickness pushed into the seat is laid on top of it (call before finishing a skirt)."""
    for v in make.bm.verts:
        if seat.over(v.co, -0.007) and seat.top - 0.09 < v.co.z < seat.top + lift:
            v.co.z = seat.top + lift


def col(sk, bearing):
    """Column of a skirt for a bearing: 0 the front's middle, + the wearer's left. (fit.Skirt.col_of has the two sides the
    other way round; the pass-3 recipes are made with it, so it stays as it is.)"""
    return (sk.cols / 2 - bearing / 360 * sk.cols) % sk.cols


def under(ranges, bearing):
    return any(a <= bearing <= b for a, b in ranges or ())


def pleated(make, sk, row0, row1, pleats, depth=0.006, region="pleat", lift=0.0, rows=7, strip=16, flat_top=0.15, hidden=None):
    """Knife pleats laid on the skirt's own surface between two rows: a sharp crest just after every valley. One pleat
    takes one of the strip's `strip` painted pleats. `hidden`: bearings (from, to) a panel lies over: left out there."""
    phases = ((0.0, 0.0), (0.1, 1.0), (0.55, 0.55))
    count = pleats * len(phases)
    at = [((i // len(phases)) + phases[i % len(phases)][0]) for i in range(count)]
    grid, weights = [], []
    for r in range(rows):
        t = r / (rows - 1)
        row, wrow = [], []
        for i in range(count):
            place, normal, found = sk.at(row0 + (row1 - row0) * t, sk.cols * at[i] / pleats)
            out = depth * phases[i % len(phases)][1] * (flat_top + (1 - flat_top) * t)
            row.append(place + normal * (lift + out))
            wrow.append(found)
        grid.append(row)
        weights.append(wrow)
    make.region, keep = region, make.region
    make.cloth(grid, lambda c, r: ((at[c] if c < count else pleats) / strip, r / (rows - 1)), closed=True, weights=weights,
               skip=lambda c, r: under(hidden, 180 - at[c] / pleats * 360) and under(hidden, 180 - (at[c] + 1) / pleats * 360))
    make.region = keep
    return grid


def skirt_frill(make, sk, row, width, amp=0.011, lift=0.0, wave=0.036, flare=0.25, region="frill", phase=0.0, rows=3, hidden=None, **more):
    """A flounce round the skirt from one of its rows, lying on the cushion where the skirt does (as Skirt.tier)."""
    count = sk.cols
    pts, normals, found = sk.ring(row, lift, count)
    if row >= len(sk.grid) - 1.001:
        prev, _, _ = sk.ring(len(sk.grid) - 2.0, lift, count)
        downs = [((p - q).normalized() * 0.75 + Vector((0, 0, -0.5))).normalized() for p, q in zip(pts, prev)]
    else:
        nxt, _, _ = sk.ring(min(len(sk.grid) - 1.0, row + 0.6), lift, count)
        downs = [(q - p).normalized() if (q - p).length > 1e-5 else -Z for p, q in zip(pts, nxt)]
    seat = sk.seat
    for i, (p, d) in enumerate(zip(pts, downs)):
        if not seat.over(p + d * width, 0.01):
            continue
        least = max(-1.0, min(0.95, (seat.top + 0.016 - p.z) / max(width, 1e-4)))
        if d.z < least:
            flat = Vector((d.x, d.y, 0.0))
            flat = flat.normalized() if flat.length > 1e-4 else Vector((0.0, -1.0, 0.0))
            downs[i] = (flat * math.sqrt(1.0 - least * least) + Z * least).normalized()
    return make.flounce(pts, downs, normals, width, amp, region=region, closed=True, wave=wave, flare=flare, weights=found, phase=phase, rows=rows, skip=(lambda f: under(hidden, 180 - f * 360)) if hidden else None, **more)


def skirt_patch(make, sk, row0, row1, a0, a1, region, lift=0.012, rows=8, cols=12, shape=None, edge=None, mirror=False):
    """A panel on the skirt between two rows and two bearings (degrees, 0 in front, + the wearer's left). u runs from
    `a0` to `a1`, v down. `shape(u, v)` may shift (column share, row) to round a corner. `edge`: (radius, region, kind)."""
    col0, col1 = sk.cols / 2 - a0 / 360 * sk.cols, sk.cols / 2 - a1 / 360 * sk.cols
    move_ = (lambda u, v: (shape(u, v)[0] * (col1 - col0), shape(u, v)[1])) if shape else None
    places, weights = sk.patch(row0, row1, col0, col1, lift, rows, cols, move_)
    make.region, keep = region, make.region
    make.cloth(places, lambda c, r: ((1 - c / (cols - 1)) if mirror else c / (cols - 1), r / (rows - 1)), weights=weights)
    make.region = keep
    if edge:
        border = [row[0] for row in places] + places[-1][1:-1] + [row[-1] for row in reversed(places)]
        wborder = [row[0] for row in weights] + weights[-1][1:-1] + [row[-1] for row in reversed(weights)]
        make.rope(border, edge[0], edge[1], weights=wborder, sides=4, kind=edge[2] if len(edge) > 2 else None)
    return places, weights


def bib_shape(row0, row1, narrow=0.78, rise=0.72, power=2.8):
    """`shape` for skirt_patch: a panel narrower at the waist whose lower corners are one round line."""
    def shape(u, v):
        x = 2 * u - 1
        wide = narrow + (1 - narrow) * math.sin(min(1.0, v * 1.5) * math.pi / 2)
        lifted = 1 - math.sqrt(max(0.0, 1 - abs(x) ** power * (1 - (1 - rise) ** 2)))
        return (wide - 1) * (u - 0.5), -(row1 - row0) * v * lifted
    return shape


def border_frill(make, sk, row0, row1, a0, a1, width, lift=0.012, rows=8, cols=12, shape=None, amp=0.006, wave=0.042, region="lace", sides_from=0, frill_rows=2, **more):
    """A gathered frill round the sides and the lower edge of a skirt_patch made with the same numbers."""
    col0, col1 = sk.cols / 2 - a0 / 360 * sk.cols, sk.cols / 2 - a1 / 360 * sk.cols
    move_ = (lambda u, v: (shape(u, v)[0] * (col1 - col0), shape(u, v)[1])) if shape else None
    low, weights = sk.patch(row0, row1, col0, col1, lift, rows, cols, move_)
    high, _ = sk.patch(row0, row1, col0, col1, lift + 0.01, rows, cols, move_)
    walk = [(r, 0) for r in range(sides_from, rows)] + [(rows - 1, c) for c in range(1, cols - 1)] + [(r, cols - 1) for r in range(rows - 1, sides_from - 1, -1)]
    pts = [low[r][c] for r, c in walk]
    outs = [(high[r][c] - low[r][c]).normalized() for r, c in walk]
    downs = []
    for i, p in enumerate(pts):
        t = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]
        d = t.cross(outs[i]).normalized()
        inner = low[max(0, walk[i][0] - 1)][min(max(walk[i][1], 1), cols - 2)]
        downs.append(d if d.dot(p - inner) > 0 else -d)
    for _ in range(2):
        downs = [(downs[max(0, i - 1)] + downs[i] * 2 + downs[min(len(downs) - 1, i + 1)]).normalized() for i in range(len(downs))]
    return make.flounce(pts, downs, outs, width, amp, region=region, wave=wave, weights=[weights[r][c] for r, c in walk], taper=1.2, rows=frill_rows, **more)


def skirt_line(sk, stops, lift, count=24):
    """A path on the skirt through (row, bearing) stops, evened out: (places, normals, weights)."""
    smooth = rounded(stops, 8)
    out = []
    for i in range(count):
        f = i / (count - 1) * (len(smooth) - 1)
        k = min(len(smooth) - 2, int(f))
        row = smooth[k][0] + (smooth[k + 1][0] - smooth[k][0]) * (f - k)
        deg = smooth[k][1] + (smooth[k + 1][1] - smooth[k][1]) * (f - k)
        out.append(sk.at(row, col(sk, deg)))
    return [p + n * lift for p, n, _ in out], [n for _, n, _ in out], [f for _, _, f in out]


def repaint(obj, atlas, region, kind="cloth", scale=1.0):
    """Give a piece made without the atlas (stockings, shorts) a plain region of it: its own UVs folded back and forth inside the region."""
    layer = obj.data.uv_layers.active or obj.data.uv_layers.new(name="UVMap")
    fold = lambda v: 1 - abs(1 - (v % 2.0))
    for item in layer.data:
        u, v = item.uv
        item.uv = atlas.uv(region, 0.04 + 0.92 * fold(u * scale), 0.04 + 0.92 * fold(v * scale))
    layer.name = "UVMap"
    obj.data.materials.clear()
    obj.data.materials.append(atlas.mat(kind))
    for poly in obj.data.polygons:
        poly.material_index = 0
    return obj


def thin(obj, ratio):
    """Fewer triangles for a layer copied off the body (the skin under it is hidden, so it need not follow it closely)."""
    obj.modifiers.new("Decimate", "DECIMATE").ratio = ratio
    graph = bpy.context.evaluated_depsgraph_get()
    light = bpy.data.meshes.new_from_object(obj.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
    obj.modifiers.clear()
    obj.data = light
    for poly in light.polygons:
        poly.use_smooth = True
    return obj


def in_shoe(c, through=0.007, rim=1):
    """Skin inside the shoes that the build's own list leaves out, and that stands out through a thin upper at the toes' joint."""
    shoes = c.w.part("shoes")
    ankle = c.w.joint("foot_l", rest=True).z
    ids = covered(c.w, [shoes], reach=0.012, rim=rim, through=through, keep=lambda p: p.z < ankle)
    c.hidden += ids
    return ids


def in_boot(c, below=0.016):
    """The whole foot inside a closed boot, its toes and sole too: everything lower than `below` under the top of the shaft."""
    shoes = c.w.part("shoes")
    tops = {}
    for v in shoes.data.vertices:
        p = shoes.matrix_world @ v.co
        side = p.x > 0
        tops[side] = max(tops.get(side, -1.0), p.z)
    body = c.w.body
    vid = body.data.attributes.get("_VID")
    ids = []
    for v in body.data.vertices:
        p = body.matrix_world @ v.co
        if p.z < tops.get(p.x > 0, -1.0) - below and vid:
            ids.append(int(round(vid.data[v.index].value)))
    c.hidden += ids
    return ids


def slip_in(c, obj, inset=0.0022, reach=0.02, over=None, fade=(0.004, 0.018), above=-1.0):
    """The foot of a stocking goes inside the shoe: what stands out through its wall or its sole is drawn in to `inset` behind it, and
    is carried by the shoe's own bones there, so that the wall and the foot turn as one when the stance pitches the foot. Both fade
    out over the first two centimetres above the rim. Without it the foot breaks through the rim and its edge looks torn.
    `over`: another garment that `obj` belongs under, a waistband under a jumper (`fade`: how far past its edge that is let go;
    `above`: nothing lower than this is touched)."""
    trunk = over is not None
    shoes = over or c.w.part("shoes")
    world = shoes.matrix_world
    points = [world @ v.co for v in shoes.data.vertices]
    shoes.data.calc_loop_triangles()
    tris = [tuple(t.vertices) for t in shoes.data.loop_triangles]
    tree = BVHTree.FromPolygons(points, tris)
    names = {g.index: g.name for g in shoes.vertex_groups}
    carried = [{names[g.group]: g.weight for g in v.groups if g.weight > 0.001} for v in shoes.data.vertices]
    sides = {}
    for side in "lr":
        ankle, ball = c.w.joint(f"foot_{side}", rest=True), c.w.joint(f"ball_{side}", rest=True)
        ahead = Vector((ball.x - ankle.x, ball.y - ankle.y, 0)).normalized()
        sides[side] = (Vector((ankle.x, ankle.y, ankle.z * 0.55)) - ahead * 0.03, Vector((ball.x, ball.y, ball.z)) + ahead * 0.045)
    own = {g.index: g.name for g in obj.vertex_groups}
    turn, back = obj.matrix_world, obj.matrix_world.inverted()
    moved = 0
    for v in obj.data.vertices:
        place = turn @ v.co
        near, normal, index, far = tree.find_nearest(place, reach) if place.z > above else (None, None, None, None)
        if near is None:
            continue
        if trunk:
            core = c.w.axis(near.z).copy()
            core.z = near.z
        else:
            a, b = sides["l" if place.x > 0 else "r"]
            along = (b - a).normalized()
            core = a + along * min((b - a).length, max(0.0, (near - a).dot(along)))
        if normal.dot(near - core) < 0:
            normal = -normal
        out = (place - near).dot(normal)
        beyond = math.sqrt(max(0.0, far * far - out * out))  # how far past the rim
        hold = 1 - F.smoothstep(*fade, beyond)
        if hold <= 0:
            continue
        if out > -inset:
            v.co = back @ (place - normal * (out + inset) * hold)
            moved += 1
        corner = min(tris[index], key=lambda i: (points[i] - near).length_squared)
        found = {own[g.group]: g.weight for g in v.groups}
        total = sum(found.values()) or 1.0
        mixed = {n: x / total * (1 - hold) for n, x in found.items()}
        whole = sum(carried[corner].values()) or 1.0
        for n, x in carried[corner].items():
            mixed[n] = mixed.get(n, 0.0) + x / whole * hold
        for n in set(found) | set(mixed):
            group = obj.vertex_groups.get(n) or obj.vertex_groups.new(name=n)
            own[group.index] = n
            if mixed.get(n, 0.0) > 0.002:
                group.add([v.index], mixed[n], "REPLACE")
            else:
                group.remove([v.index])
    obj.data.update()
    c.notes.append(f"{obj.name}: {moved} places drawn in under {shoes.name}")


def stockings(c, atlas=None, tint=None, base=0.3, region="white", ratio=0.55, top=None, brief=None, shod=(), seam=None):
    """Stockings to the waist: opaque in a plain region of the atlas, or sheer in `tint` (`base`: how dense seen straight on);
    `brief`: the plain region their opaque top is painted in (as the dress: it is the lining seen under a hem).
    `shod`: more skin that is inside the shoe (see `in_shoe`). `seam`: a plain region: a seam up the back of each leg in it."""
    if tint:
        mat = bpy.data.materials.new("outfit_sheer")
        mat.use_nodes = True
        mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (1, 1, 1, 1)
        c.surface(mat, "sheer", base=base, tint=tint)
    else:
        mat = atlas.mat("cloth")
    objs, hidden = F.tights(c.w, mat, "stockings", top=top, skip=list(F.hidden_ids(c.manifest, "shoes")) + list(shod), belly=not tint or bool(brief), brief=atlas.mat("cloth") if brief else None, seam=atlas.mat("cloth") if seam else None)
    for obj in objs if isinstance(objs, (list, tuple)) else [objs]:
        if obj.name.endswith("_trim"):
            repaint(obj, atlas, seam)
            slip_in(c, obj, inset=0.0014)
            c.add(obj, "surface of the leg")
            continue
        thin(obj, ratio)
        ankle = c.w.joint("foot_l", rest=True).z
        for v in obj.data.vertices:  # the foot of it lies on the skin, so that a shoe's strap stays above it
            if v.co.z < ankle + 0.01:
                v.co -= v.normal * 0.0022
        slip_in(c, obj)
        if not tint:
            repaint(obj, atlas, region)
        elif brief:
            layer = obj.data.uv_layers.active
            layer.name = "UVMap"
            fold = lambda v: 1 - abs(1 - (v % 2.0))
            for poly in obj.data.polygons:
                if poly.material_index == 1:
                    for i in poly.loop_indices:
                        u, v = layer.data[i].uv
                        layer.data[i].uv = atlas.uv(brief, 0.05 + 0.9 * fold(u), 0.05 + 0.9 * fold(v))
        c.add(obj, "copy of the leg's own surface")
    c.hidden += hidden


# ------------------------------------------------------------------ places on the head
class Skull:
    """Bearings on the head (0 in front, 90 the wearer's left, 180 behind; height in degrees up from level) with a steady
    outside: the hair's surface is measured over a patch round the place, and the direction is that patch's."""

    def __init__(self, w, slots=("hair", "headwear")):
        self.w = w
        self.shell = w.shell([w.head] + w.worn(*slots))
        self.centre = P.head_centre(w)
        self.turn = P.head_turn(w)
        self.seen = {}

    def way(self, yaw, pitch):
        y, p = math.radians(yaw), math.radians(pitch)
        return self.turn @ Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)))

    def radius(self, yaw, pitch, share=0.65, spread=7.0):
        """How far the hair reaches there: over a small patch, the radius `share` of the hits lie inside of."""
        key = (round(yaw, 1), round(pitch, 1))
        if key not in self.seen:
            found = []
            for dy in (-1, 0, 1):
                for dp in (-1, 0, 1):
                    d = self.way(yaw + dy * spread / max(0.3, math.cos(math.radians(pitch))), pitch + dp * spread)
                    hit = self.shell.cast(self.centre + d * 0.5, self.centre, 0.5)
                    if hit:
                        found.append((hit[0] - self.centre).length)
            found.sort()
            self.seen[key] = found[min(len(found) - 1, int(len(found) * share))] if found else 0.1
        return self.seen[key]

    def over(self, way, patch=11.0, share=0.65):
        """(place, outward direction) for any direction from the skull's middle, the crown included."""
        d = way.normalized()
        a = d.orthogonal().normalized()
        b = d.cross(a)

        def at(v):
            v = v.normalized()
            p = v.orthogonal().normalized()
            q = v.cross(p)
            found = []
            for k in range(9):
                tilt = math.radians(5.0) if k else 0.0
                e = v + (p * math.cos(TAU * k / 8) + q * math.sin(TAU * k / 8)) * math.tan(tilt)
                hit = self.shell.cast(self.centre + e.normalized() * 0.5, self.centre, 0.5)
                if hit:
                    found.append((hit[0] - self.centre).length)
            found.sort()
            return self.centre + v * (found[min(len(found) - 1, int(len(found) * share))] if found else 0.1)

        t = math.tan(math.radians(patch))
        out = (at(d + a * t) - at(d - a * t)).cross(at(d + b * t) - at(d - b * t)).normalized()
        if out.dot(d) < 0:
            out = -out
        return at(d), (out + d * 0.6).normalized()

    def place(self, yaw, pitch, patch=16.0):
        """(place, outward direction) with the direction taken from the patch's own slope."""
        at = lambda a, b: self.centre + self.way(a, b) * self.radius(a, b)
        wide = patch / max(0.35, math.cos(math.radians(pitch)))
        du = at(yaw + wide, pitch) - at(yaw - wide, pitch)
        dv = at(yaw, min(89.0, pitch + patch)) - at(yaw, pitch - patch)
        out = du.cross(dv).normalized()
        d = self.way(yaw, pitch)
        if out.dot(d) < 0:
            out = -out
        out = (out + d * 0.6).normalized()
        return at(yaw, pitch), out

    def seat(self, yaw, pitch, lift=0.004, along=None, patch=16.0):
        """A frame for a piece modelled facing -Y that lies flat on the head there."""
        place, out = self.place(yaw, pitch, patch)
        side = along or (self.turn @ Z).cross(out)
        return facing(place + out * lift, out, side)


# ------------------------------------------------------------------ jewels, bows, ears
def star_gem(make, m, r, region="gem", stretch=1.25, inner=0.38, lift=0.32, rim=0.17, kind="gem"):
    """A faceted star in a setting, facing -Y, lying on the frame's XZ plane. The atlas region holds the star from above."""
    from props_lib import star_points

    def ring(scale, y, notch):
        return [m @ Vector((x, y, z * stretch)) for x, z in star_points(r * scale, r * scale * notch)]

    flat = lambda pts: [(0.5 + (m.inverted() @ p).x / (r / 0.4875) / 2, 0.5 - (m.inverted() @ p).z / (r * stretch / 0.4875) / 2) for p in pts]
    outer, crest, cut = ring(1.0, 0.0, 0.42), ring(0.985, -r * 0.13, 0.42), ring(1 - rim, -r * 0.10, inner)
    top = m @ Vector((0, -r * lift, 0))
    verts = {}

    def v(p):
        key = tuple(round(x, 6) for x in p)
        if key not in verts:
            verts[key] = make.bm.verts.new(p)
        return verts[key]

    faces = []

    def add(points):
        face = make.bm.faces.new([make.bm.verts.new(p) for p in points])  # flat facets: no shared corners
        for loop, uv in zip(face.loops, flat(points)):
            loop[make.uv].uv = make.atlas.uv(region, *uv)
        faces.append(face)

    for i in range(8):
        j = (i + 1) % 8
        add([outer[i], outer[j], crest[j], crest[i]])
        add([crest[i], crest[j], cut[j], cut[i]])
        add([cut[i], cut[j], top])
    make.straight = True
    make._paint(faces, make.atlas.mat(kind), False)
    make.straight = False


def ribbon_bow(make, m, width, height, region, tails=0.0, knot_region=None, plump=0.35, tail_spread=16, pointed=True):
    """A tied ribbon facing -Y: two full loops, a knot and two tails with cut ends."""
    w, h = width / 2, height / 2
    n = 9
    for s in (-1, 1):
        # a loop: out along the front, round, and back behind; the ribbon's own width narrows into the knot
        front, uvs = [], []
        for i in range(n):
            t = i / (n - 1)
            a = math.pi * t
            x = s * w * math.sin(math.pi * t) ** 0.75
            y = -w * plump * math.cos(a) * math.sin(math.pi * t) ** 0.6 * 0.8 - w * 0.06 * (1 - 2 * t)
            half = h * (0.24 + 0.76 * math.sin(math.pi * t) ** 0.8)
            droop = -h * 0.12 * math.sin(math.pi * t)
            front.append([m @ Vector((x, y, half + droop)), m @ Vector((x, y - w * 0.05 * math.sin(math.pi * t), droop)), m @ Vector((x, y, -half + droop))])
            uvs.append(t)
        make.region = region
        make.cloth(front, lambda c, r: (1 - abs(1 - 2 * uvs[r]), c / 2), smooth=True)
        if tails:
            rows = []
            lean = math.radians(tail_spread) * s
            for i in range(5):
                t = i / 4
                half = w * (0.12 + 0.2 * t)
                c = Vector((math.sin(lean) * tails * t + s * w * 0.05, -w * 0.05 - w * 0.10 * math.sin(math.pi * t), -tails * t * math.cos(lean) - h * 0.1))
                cut = -tails * 0.10 * (1 if i == 4 and pointed else 0)
                rows.append([m @ (c + Vector((-half, 0, 0))), m @ (c + Vector((0, -w * 0.05, -cut if i == 4 else 0))), m @ (c + Vector((half, 0, 0)))])
            make.cloth(rows, lambda c, r: (0.1 + 0.8 * r / 4, c / 2), smooth=True)
    make.region = knot_region or region
    make.ball(m @ move(0, -w * 0.12, 0) @ scale3(0.8, 0.62, 1.05), h * 0.34, make.mat, 8, 5)


def headband(make, skull, reach=80, tilt=8.0, width=0.020, frill=0.032, count=40, waves=17, region="wband", lace="lace", lift=0.004):
    """A maid's band over the crown from ear to ear, `tilt` degrees in front of the highest point, with a frill standing
    up from it. It rides on an evened-out line over the hair, not on single locks."""
    ways, places, outs = [], [], []
    for i in range(count):
        a = math.radians(-reach + 2 * reach * i / (count - 1))
        lean = math.radians(tilt)
        ways.append(skull.turn @ Vector((math.sin(a), -math.cos(a) * math.sin(lean), math.cos(a) * math.cos(lean))))
        p, out = skull.over(ways[-1])
        places.append((p - skull.centre).length)
        outs.append(out)
    for _ in range(4):
        places = [(places[max(0, i - 1)] + 2 * places[i] + places[min(count - 1, i + 1)]) / 4 for i in range(count)]
    line = [skull.centre + d * (r + lift) for d, r in zip(ways, places)]
    rows = [[], [], []]
    ups = []
    for i in range(count):
        along = (line[min(count - 1, i + 1)] - line[max(0, i - 1)]).normalized()
        up = (ways[i] - along * ways[i].dot(along)).normalized()
        side = along.cross(up).normalized()
        if side.dot(skull.turn @ Y) < 0:
            side = -side  # towards the back of the head
        ups.append((up, side))
        for r, (across, high) in enumerate(((-0.5, -0.002), (0.0, 0.0025), (0.5, -0.002))):
            rows[r].append(line[i] + side * width * across + up * high)
    make.region = region
    make.cloth(rows, lambda c, r: (c / (count - 1), r / 2))
    if not frill:  # a plain ribbon
        return line, ups
    make.flounce([p + side * width * 0.1 + up * 0.002 for p, (up, side) in zip(line, ups)], [(up + side * 0.18).normalized() for up, side in ups], [side for _, side in ups],
                 frill, 0.0052, region=lace, waves=waves, rows=2, per=5, flare=0.12, taper=2.0)
    return line, ups


def flipper(make, m, length=0.12, depth=0.052, region="fin", back="fin_back", rows=11, cols=6):
    """A whale's flipper worn as an ear, its root at the frame's origin, reaching out along +X, seen from -Y: a full, bent
    leaf with a round leading edge above and a pale underside below. Two skins that meet all round."""
    front, rear = [], []
    for r in range(rows):
        t = r / (rows - 1)
        wide = depth * (0.62 + 0.62 * math.sin(math.pi * min(1.0, t * 1.15 + 0.12)) ** 1.1) * (1 - t**3.2) * 0.86 + 0.0012
        mid = Vector((length * t, 0.010 * t + 0.030 * t * t, -0.020 * math.sin(math.pi * t * 0.8) - 0.010 * t + 0.016 * t**3))
        a = t * 0.35
        f, k = [], []
        for c in range(cols):
            v = c / (cols - 1)
            z = wide * (0.52 - v)
            swell = 0.0062 * (1 - (2 * v - 1) ** 2) ** 0.7 * (1 - t**2 * 0.8)
            under = 0.016 * max(0.0, v - 0.45) ** 1.5 * (1 - t)  # the underside turns towards the viewer
            p = mid + Vector((z * math.sin(a) * 0.5, -under, z))
            f.append(m @ (p + Vector((0, -swell, 0))))
            k.append(m @ (p + Vector((0, swell * 0.7, 0))))
        front.append(f)
        rear.append(k)
    make.region = region
    make.cloth(front, lambda c, r: (r / (rows - 1), c / (cols - 1)))
    make.region = back
    make.cloth(rear, lambda c, r: (r / (rows - 1), c / (cols - 1)))


def flukes(make, m, span, region="fluke", rows=9, cols=9):
    """A whale's tail fin lying in the frame's XY plane, its root at the origin and opening towards +Y: two soft lobes with
    a notch between them, thicker in front. Two skins that meet all round."""
    top, low = [], []
    for c in range(cols):
        k = c / (cols - 1) * 2 - 1
        a = abs(k)
        lead = span * (0.05 + 0.30 * a**1.5)  # the leading edge sweeps back
        trail = span * (0.27 + 0.18 * math.sin(math.pi * min(1.0, a * 1.02)) ** 0.8 * (1 - a * 0.3) + 0.08 * a**3) * (1 if a < 0.999 else 0.0) + (lead if a >= 0.999 else 0.0)
        t_row, l_row = [], []
        for r in range(rows):
            v = r / (rows - 1)
            y = lead + (trail - lead) * v
            thick = span * 0.028 * math.sin(math.pi * min(1.0, v * 0.86 + 0.12)) * (1 - a**2 * 0.85)
            droop = span * 0.10 * a * a
            t_row.append(m @ Vector((span * 0.5 * k * (1 - 0.06 * v), y, thick - droop)))
            l_row.append(m @ Vector((span * 0.5 * k * (1 - 0.06 * v), y, -thick - droop)))
        top.append(t_row)
        low.append(l_row)
    make.region = region
    make.cloth(top, lambda c, r: (r / (cols - 1), c / (rows - 1)))
    make.cloth(low, lambda c, r: (r / (cols - 1), c / (rows - 1)))


def cape(w, make, shell, region, top, hem, gap=(20, 40), rows=9, count=49, lift=0.007, flare=0.012, dip=0.0):
    """A short cape, open in front (made in the wearer's pose): at every height the taut outline of the shoulders and upper
    arms, evened out round and down so that its folds and its hem are smooth lines, then let out where the figure would
    come through. `top`, `hem`: heights; `gap`: half the opening in degrees at the neck and at the hem; `dip`: how much
    lower the hem hangs at the sides than at the front edge. Returns the rows."""
    n = 72
    zs = [top + (hem - top) * (k / (rows - 1)) ** 0.85 for k in range(rows)]
    axis = Vector((0, w.axis(top - 0.05).y, 0))
    need = []
    for z in zs:
        centre = Vector((axis.x, axis.y, z))
        ring = F.taut_ring(shell, centre, -Y, X, n, 0.0, rays=n, reach=0.45)
        need.append([(p - centre).length + lift for p in ring])
    for k in range(1, rows):
        need[k] = [max(a, b) for a, b in zip(need[k], need[k - 1])]

    def even(grid, rounds):
        for _ in range(rounds):
            grid = [[(row[i - 1] + 2 * row[i] + row[(i + 1) % n]) / 4 for i in range(n)] for row in grid]
            grid = [grid[0]] + [[(a + 2 * b + c) / 4 for a, b, c in zip(grid[k - 1], grid[k], grid[k + 1])] for k in range(1, rows - 1)] + [grid[-1]]
        return grid

    radius = even(need, 5)
    for _ in range(4):
        short = [[max(0.0, a - b) for a, b in zip(x, y)] for x, y in zip(need, radius)]
        wide = [[max(row[(i + d) % n] for d in (-2, -1, 0, 1, 2)) for i in range(n)] for row in short]
        radius = [[a + b for a, b in zip(x, y)] for x, y in zip(radius, even(wide, 3))]
    grid = []
    for k in range(rows):
        t = k / (rows - 1)
        half = gap[0] + (gap[1] - gap[0]) * t
        row = []
        for j in range(count):
            deg = half + (360 - 2 * half) * j / (count - 1)
            at = deg / 360 * n
            i = int(at) % n
            r = radius[k][i] + (radius[k][(i + 1) % n] - radius[k][i]) * (at - int(at)) + flare * t * t
            a = math.radians(deg)
            low = dip * t * t * math.sin(math.pi * j / (count - 1)) ** 0.5
            row.append(Vector((r * math.sin(a), axis.y - r * math.cos(a), zs[k] - low)))
        grid.append(row)
    make.region = region
    make.cloth(grid, lambda j, k: (1 - abs(1 - 2 * j / (count - 1)), k / (rows - 1)))
    return grid


def lacing(make, shell, points, half, count, radius, region, out, bones=None):
    """A lace crossed over an opening on a surface: `points` down its middle, `half` its width to each side; laid on the shell."""
    pts = resample([Vector(p) for p in points], count, closed=False)
    ends = []
    for i, p in enumerate(pts):
        along = (pts[min(count - 1, i + 1)] - pts[max(0, i - 1)]).normalized()
        o = (out - along * out.dot(along)).normalized()
        across_ = along.cross(o).normalized()
        found = []
        for side in (-1, 1):
            q = p + across_ * half * side
            hit = shell.cast(q + o * 0.06, q - o * 0.03, 0.09)
            found.append((hit[0] if hit else q) + o * radius * 1.4)
        ends.append((found, o))
    mark = make.mark()
    make.region = region
    for (a, o), (b, _) in zip(ends, ends[1:]):
        for p, q, up in ((a[0], b[1], 0.6), (a[1], b[0], 1.6)):
            make.tube([p, (p + q) / 2 + o * radius * up, q], radius, 4, make.mat)
    if bones:
        make.weigh(mark, bones)
    return ends


def blossom(make, m, r, region="petal", heart="pearl", rings=((7, 1.0, 0.16, 0.0), (6, 0.70, 0.52, 0.4), (4, 0.42, 1.0, 0.2)), kind="cloth", heart_kind="gem", full=1.28):
    """A plain many-petalled flower facing -Y: rings of cupped petals (how many, length, how far they stand up, turn), a
    round heart. Nobody's mark."""
    make.kind, keep_kind = kind, make.kind
    for count, long, lift, turned in rings:
        for k in range(count):
            a = TAU * (k + turned) / count
            c, s_ = math.cos(a), math.sin(a)
            wide = long * r * math.sin(math.pi / count) * full
            rows = []
            for t, w_ in ((0.10, 0.25), (0.45, 0.92), (0.8, 1.0), (1.0, 0.55)):
                row = []
                for v in (-1, 0, 1):
                    rad = long * r * (t - (0.06 if v == 0 and t == 1.0 else 0.0))
                    out = r * (0.10 + lift * (0.26 * t + 0.20 * t * t)) + r * 0.09 * (v * v) * w_
                    x, z = rad * c - v * wide * w_ * s_, rad * s_ + v * wide * w_ * c
                    row.append(m @ Vector((x, -out, z)))
                rows.append(row)
            make.region = region
            make.cloth(rows, lambda i, j: (i / 2, 1 - (0.10, 0.45, 0.8, 1.0)[j]))
    make.region, make.kind = heart, heart_kind
    make.ball(m @ move(0, -r * 0.42, 0) @ scale3(1, 0.7, 1), r * 0.17, make.mat, 8, 5)
    make.kind = keep_kind


def tassel(make, points, r, region="tassel", weights=None, sides=8, bead="silver"):
    """A tassel along a path (a straight line down, or one that lies on a lap): a cap, then threads that open a little."""
    pts = resample([Vector(p) for p in points], 6, closed=False)
    profile = (0.35, 0.95, 0.80, 0.88, 1.0, 1.12)
    marks = (0.0, 0.06, 0.24, 0.5, 0.8, 1.0)
    frames, _ = make._frames(pts, False, None)
    rows = []
    for p, k, (normal, side, _a) in zip(pts, profile, frames):
        rows.append([p + (normal * math.cos(TAU * i / sides) + side * math.sin(TAU * i / sides)) * r * k for i in range(sides)])
    make.region = region
    make.cloth(rows, lambda i, j: (i / sides, marks[j]), closed=True, weights=[[weights[min(len(weights) - 1, j)]] * sides for j in range(6)] if weights else None)
    last = pts[-1] - (pts[-1] - pts[-2]) * 0.12
    make.cloth([rows[-1], [last + (p - last) * 0.12 for p in rows[-1]]], lambda i, j: (i / sides, 0.98 - 0.25 * j), closed=True, weights=[[weights[-1]] * sides] * 2 if weights else None)
    mark = make.mark()
    make.region = bead
    make.ball(move(*(pts[0] - (pts[1] - pts[0]).normalized() * r * 0.5)), r * 0.62, make.mat, 6, 4)
    if weights:
        make.weigh(mark, weights[0])


def horn(make, m, side, length=0.17, radius=0.019, region="horn", rows=26, sides=9, spurs=5):
    """A dragon's horn, its root on the frame's XY plane, +Z up, seen from -Y: out and up, then in and up again, ringed with
    ridges that stand out in its outline, a row of blunt spurs on its outer side."""
    line = [Vector((side * x, y, z)) * (length / 0.17) for x, y, z in ((0, 0, -0.012), (0.016, 0.004, 0.014), (0.044, 0.014, 0.038), (0.062, 0.022, 0.072), (0.054, 0.026, 0.108), (0.036, 0.018, 0.138), (0.040, 0.004, 0.168))]
    pts = resample(smooth_path([m @ p for p in line], 3, closed=False), rows, closed=False)
    radii = []
    for i in range(rows):
        t = i / (rows - 1)
        base = radius * (1 - t) ** 0.72 + 0.0012
        radii.append(base * (1.0 + (0.065 if i % 2 else -0.045) * (1 - 0.5 * t)))
    make.region = region
    make.tube(pts, radii, sides, make.mat, uv_scale=(1.0, 0.985 / sum((q - p).length for p, q in zip(pts, pts[1:]))))
    away = (m.to_3x3() @ Vector((side, 0.25, 0))).normalized()
    for k in range(spurs):
        i = 5 + k * 3
        d = (pts[i + 1] - pts[i - 1]).normalized()
        out = (away - d * away.dot(d)).normalized()
        root = pts[i] + out * radii[i] * 0.72
        size = 0.0165 * (1 - 0.12 * k) * length / 0.17
        thorn(make, root, (out + d * 0.55).normalized(), d, size, size * 0.42, "white")


def thorn(make, root, out, along, height, half, region):
    """A small blunt spine: a four-sided point with its long side along the body it grows from."""
    side = along.cross(out).normalized()
    along = out.cross(side).normalized()
    ring = [root + along * half * 1.5, root + side * half * 0.8, root - along * half * 1.5, root - side * half * 0.8]
    low = [make.bm.verts.new(p) for p in ring]
    tip = make.bm.verts.new(root + out * height)
    faces = [make.bm.faces.new((low[i], low[(i + 1) % 4], tip)) for i in range(4)]
    for face in faces:
        for loop, uv in zip(face.loops, ((0.2, 0.9), (0.8, 0.9), (0.5, 0.1))):
            loop[make.uv].uv = make.atlas.uv(region, *uv)
    make.straight = True
    make._paint(faces, make.mat, True)
    make.straight = False


def wing(make, root, wrist, tips, inner, region="wing", bone="white", rows=6, cols=5, weights=None):
    """A folded membrane wing: an arm from `root` to `wrist`, a finger to each of `tips` (from the outermost inwards) and the
    skin between them and `inner` (where it meets the back), its edge cut in a scallop between each two."""
    def finger(tip, bow):
        d = tip - wrist
        out = Vector((d.z, 0, -d.x)).normalized()
        if out.dot(tips[0] - tips[-1]) < 0:
            out = -out
        return [wrist + d * t + out * d.length * bow * math.sin(math.pi * t) for t in (k / (rows - 1) for k in range(rows))]

    curves = [finger(tip, 0.13 - 0.03 * i) for i, tip in enumerate(tips)]
    curves.append([wrist.lerp(root, min(1.0, t * 1.6)) if t < 0.625 else root.lerp(inner, (t - 0.625) / 0.375) for t in (k / (rows - 1) for k in range(rows))])
    make.region = region
    panels = len(curves) - 1
    for i in range(panels):
        a, b = curves[i], curves[i + 1]
        grid = []
        for r in range(rows):
            t = r / (rows - 1)
            row = []
            for c in range(cols):
                k = c / (cols - 1)
                reach = t * (1 - 0.20 * math.sin(math.pi * k) * t)
                at = reach * (rows - 1)
                j = min(rows - 2, int(at))
                p = a[j].lerp(a[j + 1], at - j).lerp(b[j].lerp(b[j + 1], at - j), k)
                row.append(p + Vector((0, 0.020 * math.sin(math.pi * k) * t, 0)))
            grid.append(row)
        make.cloth(grid, lambda c, r, i=i: ((i + c / (cols - 1)) / panels, 0.03 + 0.94 * r / (rows - 1)))
    make.region = bone
    make.tube([root, root.lerp(wrist, 0.5) + Vector((0, 0.006, 0.012)), wrist], [0.0095, 0.0075, 0.0085], 6, make.mat)
    for curve in curves[:-1]:
        make.tube(curve, [0.0062 * (1 - 0.72 * k / (rows - 1)) for k in range(rows)], 5, make.mat)
    d = (wrist - root).normalized()
    thorn(make, wrist, (d * 0.6 + Z).normalized(), d, 0.030, 0.0062, bone)


def cat_ear(make, m, side, height=0.095, width=0.082, out_region="ear_out", in_region="ear_in", depth=0.024, rows=9, cols=9):
    """A cat's ear facing -Y with its root on the frame's XY plane: a cupped shell, the back furred, the inside pink,
    tapering in a soft curve to a tip that leans outwards. `side` +1 is the wearer's left."""
    outer, inner = [], []
    for r in range(rows):
        t = r / (rows - 1)
        half = width / 2 * max(0.02, (1 - t) ** 0.78 * (1 + 0.16 * math.sin(math.pi * t)))
        lean = side * height * 0.10 * t**1.5
        back = depth * (1 - t) ** 0.7
        row_o, row_i = [], []
        for c in range(cols):
            a = math.pi * c / (cols - 1)
            x = -math.cos(a) * half
            bulge = math.sin(a)
            y = bulge * back + 0.006 * t * height / 0.09 - 0.010 * t * t
            z = height * t - (0.006 * bulge * (1 - t))
            row_o.append(m @ Vector((x + lean, y, z)))
            # the inside: a hollow in front of the back's shell
            row_i.append(m @ Vector((x * 0.94 + lean, y - 0.0045 * bulge - 0.0012 + 0.004 * max(0.0, t - 0.8) * 5, z * 0.96)))
        outer.append(row_o)
        inner.append(row_i)
    make.region = out_region
    make.cloth(outer, lambda c, r: (c / (cols - 1), 1 - r / (rows - 1)))
    make.region = in_region

    # the inside is drawn as a triangle standing on its base: the width of the drawing narrows with the ear
    def inside(c, r):
        t = r / (rows - 1)
        k = (1 - t) ** 0.86
        return 0.5 - math.cos(math.pi * c / (cols - 1)) * 0.5 * k, 1 - t

    make.cloth(inner, inside)
    # the rim: a soft roll of fur along both edges, broken up by small tufts
    rim = [row[0] for row in outer] + [row[-1] for row in reversed(outer)][1:]
    n = len(rim)
    radii = [0.0036 * (0.85 + 0.3 * math.sin(i * 2.1)) * (0.6 + 0.4 * min(1, abs(i - n // 2) / 3)) for i in range(n)]
    make.region = out_region
    make.tube(rim, radii, 6, make.mat, up=m.to_3x3() @ Y, uv_scale=(1.0, 6.0))
    for s in (-1, 1):  # fluff at the root, standing over the hollow
        for k, (x, l, d) in enumerate(((0.30, 0.036, 0.2), (0.18, 0.046, 0.06), (0.06, 0.05, 0.02))):
            root = m @ Vector((s * width * x, 0.002 - 0.004 * k, 0.0))
            tip = m @ Vector((s * width * (x * 0.55 - d * 0.2) + side * 0.003, -0.004, l * height / 0.095))
            tuft(make, root, tip, 0.0085, "white" if "white" in make.atlas.data["regions"] else in_region, m.to_3x3() @ -Y)


def tuft(make, root, tip, half, region, out):
    """One lock of fur: a leaf from root to tip, a little domed."""
    d = (tip - root).normalized()
    side = d.cross(out).normalized()
    out = side.cross(d).normalized()
    rows = []
    for t, k in ((0.0, 0.75), (0.35, 1.0), (0.7, 0.62), (1.0, 0.04)):
        c = root.lerp(tip, t)
        rows.append([c - side * half * k, c + out * half * 0.45 * k, c + side * half * k])
    make.region = region
    make.cloth(rows, lambda c, r: (0.2 + 0.3 * c, r / 3))


# ------------------------------------------------------------------ shade and hidden skin
def _posed(obj, table, skins):
    return F.posed_points(obj, table, skins)


def bake(w, objects, skins, blockers=(), rays=26, reach=0.11, floor=0.12, strength=1.0, pale=None):
    """Occlusion of the finished pieces in the game's pose, by each other, the body, its clothes and the hair: written as
    `_AO` (1 open .. 0 shut in) per vertex. Folds, the underside of a cape and the cloth behind a frill get their shade.
    `strength`: less than 1 for white cloth, which passes light on. A piece may carry its own share, `obj["shade"]`: low for
    what lies under a loose layer in this pose and comes out from under it in others. `pale`: (atlas, names of its white
    regions, share): cloth painted there takes only that share, or its shade reads as soot under the lamp.
    `obj["shade_of"]`: the name of the piece this one lies on as a thin layer (a shell of fur): it shades nothing itself and
    takes that piece's shade."""
    def pale_share(mesh):
        out = [1.0] * len(mesh.vertices)
        if not pale or not mesh.uv_layers:
            return out
        atlas, regions, share = pale
        boxes = [atlas.rect(name) for name in regions]
        layer = mesh.uv_layers.active.data
        for loop in mesh.loops:
            u, v = layer[loop.index].uv
            x, y = u * atlas.size, (1 - v) * atlas.size
            if any(bx - 1 <= x <= bx + bw + 1 and by - 1 <= y <= by + bh + 1 for bx, by, bw, bh in boxes):
                out[loop.vertex_index] = share
        return out

    verts, tris = [], []
    placed = {}
    for obj in list(objects) + list(blockers):
        table = vertex_weights(obj, w.bones)
        pts = _posed(obj, table, skins)
        base = len(verts)
        obj.data.calc_loop_triangles()
        if obj.get("shade_of"):
            placed[obj.name] = pts
            continue
        verts.extend(pts)
        tris.extend(tuple(base + i for i in t.vertices) for t in obj.data.loop_triangles)
        placed[obj.name] = pts
    tree = BVHTree.FromPolygons(verts, tris)
    golden = math.pi * (3 - math.sqrt(5))
    local = []
    for i in range(rays):  # cosine weighted over the half sphere
        r = math.sqrt((i + 0.5) / rays)
        local.append((r * math.cos(golden * i), r * math.sin(golden * i), math.sqrt(max(0.0, 1 - r * r))))
    for obj in sorted(objects, key=lambda o: bool(o.get("shade_of"))):
        pts = placed[obj.name]
        mesh = obj.data
        if obj.get("shade_of"):
            under_ = next(o for o in objects if o.name.startswith(obj["shade_of"]) and not o.get("shade_of"))
            near = KDTree(len(placed[under_.name]))
            for i, p in enumerate(placed[under_.name]):
                near.insert(p, i)
            near.balance()
            found = mesh.attributes.get("_AO") or mesh.attributes.new("_AO", "FLOAT", "POINT")
            for i, p in enumerate(pts):
                found.data[i].value = under_.data.attributes["_AO"].data[near.find(p)[1]].value
            continue
        normals = [Vector() for _ in pts]
        for t in mesh.loop_triangles:
            a, b, c = (pts[i] for i in t.vertices)
            cross = (b - a).cross(c - a)
            for i in t.vertices:
                normals[i] += cross
        found = mesh.attributes.get("_AO") or mesh.attributes.new("_AO", "FLOAT", "POINT")
        shares = pale_share(mesh)
        for i, (p, normal) in enumerate(zip(pts, normals)):
            if normal.length < 1e-14:
                found.data[i].value = 0.8
                continue
            up = normal.normalized()
            side = up.orthogonal().normalized()
            over = up.cross(side)
            shut = [0.0, 0.0]
            for sign in (1, -1):  # a sheet is seen from both sides: the more open one counts
                start = p + up * (0.0016 * sign)
                for x, y, z in local:
                    d = side * x + over * y + up * (z * sign)
                    hit = tree.ray_cast(start, d, reach)
                    if hit[0] is not None:
                        shut[0 if sign > 0 else 1] += 1 - (hit[3] / reach) ** 1.5
                if sign > 0 and shut[0] / rays < 0.5:
                    shut[1] = 1e9
                    break
            found.data[i].value = max(floor, 1 - strength * shares[i] * obj.get("shade", 1.0) * min(shut) / rays)


def sink_under(objects, cover, gap=0.012, most=0.008, rim=0.03):
    """Presses the cloth of `objects` away from `cover` until `gap` lies between them (`most` metres at the utmost), fading out
    towards the open edges of the cover: a full sleeve is flat under a cape, and does not come through when the arm goes up."""
    verts = [cover.matrix_world @ v.co for v in cover.data.vertices]
    cover.data.calc_loop_triangles()
    tree = BVHTree.FromPolygons(verts, [tuple(t.vertices) for t in cover.data.loop_triangles])
    key = lambda p: (round(p.x, 4), round(p.y, 4), round(p.z, 4))
    seen = {}
    for poly in cover.data.polygons:
        ids = list(poly.vertices)
        for a, b in zip(ids, ids[1:] + ids[:1]):
            pair = tuple(sorted((key(verts[a]), key(verts[b]))))
            if pair[0] != pair[1]:
                seen[pair] = seen.get(pair, 0) + 1
    rims = [Vector(p) for pair, n in seen.items() if n == 1 for p in pair]
    moved = 0
    for obj in objects:
        back = obj.matrix_world.inverted()
        for v in obj.data.vertices:
            p = obj.matrix_world @ v.co
            place, _, _, far = tree.find_nearest(p, gap)
            if place is None or far < 1e-6:
                continue
            fade = F.smoothstep(0.006, rim, min((place - q).length for q in rims))
            v.co = back @ (p + (p - place).normalized() * min(most, gap - far) * fade)
            moved += 1
        obj.data.update()
    return moved


def clear_under(objects, cover, rim=0.03, reach=0.05, behind=0.015, where=None):
    """Takes away the cloth of `objects` that lies under `cover` and further than `rim` from its open edges (rest pose): it is
    never seen, and where two layers bend a little differently it would come through. `where(place)`: only there (keep it to
    what no pose uncovers). Returns how many faces went."""
    import bmesh

    verts = [cover.matrix_world @ v.co for v in cover.data.vertices]
    cover.data.calc_loop_triangles()
    tree = BVHTree.FromPolygons(verts, [tuple(t.vertices) for t in cover.data.loop_triangles])
    # its open edges, by place: vertices may be doubled along a seam of the picture
    key = lambda p: (round(p.x, 4), round(p.y, 4), round(p.z, 4))
    seen = {}
    for poly in cover.data.polygons:
        ids = list(poly.vertices)
        for a, b in zip(ids, ids[1:] + ids[:1]):
            pair = tuple(sorted((key(verts[a]), key(verts[b]))))
            if pair[0] != pair[1]:
                seen[pair] = seen.get(pair, 0) + 1
    rims = [Vector(p) for pair, n in seen.items() if n == 1 for p in pair]
    gone = 0
    for obj in objects:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.normal_update()
        world = obj.matrix_world
        under = set()
        for v in bm.verts:
            p = world @ v.co
            if where and not where(p):
                continue
            hit = tree.find_nearest(p, reach)
            if hit[0] is None:
                continue
            if (p - hit[0]).dot(hit[1]) > behind and (p - hit[0]).length > behind:
                continue
            if min((p - r).length for r in rims) > rim:
                under.add(v)
        drop = [f for f in bm.faces if all(v in under for v in f.verts)]
        gone += len(drop)
        bmesh.ops.delete(bm, geom=drop, context="FACES")
        bm.to_mesh(obj.data)
        bm.free()
    return gone


def covered(w, objects, reach=0.03, rim=2, keep=None, through=0.014):
    """Base vertex ids of the skin that lies under `objects` (rest pose), without a rim of `rim` rings under every edge.
    Skin that stands out through the cloth by up to `through` is under it too: it is what must not be seen."""
    verts, tris = [], []
    for obj in objects:
        base = len(verts)
        verts.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
        obj.data.calc_loop_triangles()
        tris.extend(tuple(base + i for i in t.vertices) for t in obj.data.loop_triangles)
    tree = BVHTree.FromPolygons(verts, tris)
    obj = w.body
    ids = obj.data.attributes.get("_VID")
    mesh = obj.data
    turnm = obj.matrix_world.to_3x3()
    under = []
    for v in mesh.vertices:
        p = obj.matrix_world @ v.co
        ok = keep is None or keep(p)
        under.append(ok and tree.ray_cast(p - (turnm @ v.normal).normalized() * through, (turnm @ v.normal).normalized(), through + reach)[0] is not None)
    for _ in range(rim):
        edge = set()
        for a, b in (e.vertices for e in mesh.edges):
            if not under[a]:
                edge.add(b)
            if not under[b]:
                edge.add(a)
        for i in edge:
            under[i] = False
    return [int(round(ids.data[i].value)) for i, on in enumerate(under) if on]


def fuller(c, slot, amount):
    """Makes a garment from the library roomier (rest pose): every place of it goes out along its normal by
    `amount(place, normal)` metres. Doubled vertices along a seam of the picture move as one."""
    obj = c.w.part(slot)
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    key = lambda p: (round(p.x, 4), round(p.y, 4), round(p.z, 4))
    normals = {}
    for poly in obj.data.polygons:
        for i in poly.vertices:
            k = key(world @ obj.data.vertices[i].co)
            normals[k] = normals.get(k, Vector()) + poly.normal * poly.area
    turnm = world.to_3x3()
    for v in obj.data.vertices:
        p = world @ v.co
        n = (turnm @ normals.get(key(p), v.normal)).normalized()
        v.co = back @ (p + n * amount(p, n))
    obj.data.update()
    c.w.forget(obj)
    if obj not in c.edited:
        c.edited.append(obj)
    return obj


def edge_frames(w, obj, loop):
    """For each vertex of an open edge of a garment: (places, the way off the cloth's end, the cloth's outward normal, weights)."""
    pts, wts = F.edge_points(w, obj, loop)
    turnm = obj.matrix_world.to_3x3()
    near = {i: [] for i in loop}
    for poly in obj.data.polygons:
        for i in poly.vertices:
            if i in near:
                near[i].append(poly)
    downs, outs = [], []
    for i, p in zip(loop, pts):
        polys = near[i]
        heart = sum((obj.matrix_world @ poly.center for poly in polys), Vector()) / max(1, len(polys))
        downs.append((p - heart).normalized())
        outs.append((turnm @ sum((poly.normal for poly in polys), Vector())).normalized())
    n = len(loop)
    even = lambda vs: [(vs[i - 1] + vs[i] * 2 + vs[(i + 1) % n]).normalized() for i in range(n)]
    return pts, even(even(downs)), even(outs), wts


__all__ = [name for name in dir() if not name.startswith("_")]
_ = (Matrix, FOREARM, LEG, resample, skin_matrix, turn, frame)
