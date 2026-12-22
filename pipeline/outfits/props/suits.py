"""The men's jackets, tees and headsets, pass 4: a garment from the library as body and sleeves (made roomier where the cut asks
for it), and everything that makes it that garment laid on it from one painted atlas (textures/atlas/<name>.mjs).

Recipes for try_on.py. They replace `biker` of pass 3. Names, jokes and pieces come from the table in docs/redesign/outfits.md.
"""
import copy
import math

from mathutils import Vector

import fit as F
import kit as K
import pieces as P
from props_lib import X, Y, Z, facing, frame, move, resample, scale3, smooth_path
from stone import surfaces

TAU = 2 * math.pi
T = None  # try_on.py itself, set by it
ARMS_LESS = {"upperarm": 0.35, "lowerarm": 0.0, "hand": 0.0}
LAPELS = {"upperarm": 0.3, "lowerarm": 0.0, "hand": 0.0, "neck": 0.12, "head": 0.0, "to": "spine_03"}  # lapels lie on the chest: no part of them turns with the neck


def snap(b, place, out, r=0.0052, region="steel"):
    """A press stud: a low dome with a rim."""
    side = (X - out * X.dot(out)).normalized()
    up = out.cross(side).normalized()
    b.use(region, "leather")
    ring = lambda k, h: [place + (side * math.cos(TAU * i / 10) + up * math.sin(TAU * i / 10)) * r * k + out * h * r for i in range(10)]
    b.cloth([ring(1.0, 0.0), ring(1.0, 0.45), ring(0.72, 0.5), ring(0.5, 0.75), ring(0.02, 0.85)], lambda i, k: (i / 10, k / 4), closed=True, kind="leather")
    b.kind = "leather"


def puller(b, place, out, along, length=0.011):
    """A zip's slider and its tag, hanging down the cloth."""
    side = out.cross(along).normalized()
    b.use("steel", "leather")
    b.box(facing(place + out * 0.0012, out, side), (0.0070, 0.0036, 0.0090), b.mat)
    hang = (-Z - out * (-Z).dot(out)).normalized()
    across = hang.cross(out).normalized()
    b.box(facing(place + out * 0.0018 + hang * (0.003 + length / 2), out, across), (0.0046, 0.0014, length), b.mat)
    b.kind = "leather"


def sheet_of(w, atlas, region, top, height, under):
    """The surface to lay things on: a body_sheet over the garment, not kept."""
    ghost = K.Make("ghost", atlas, region)
    verts, _, shell = K.body_sheet(w, ghost, region, [(-40, -10), (650, -10), (650, height + 10), (-40, height + 10)], top, height, lift=0.0015, columns=(5.0, 9.0), step=0.012, whole=True, under=under)
    ghost.bm.free()
    return K.Sheet(verts), shell


def uv_panels(obj):
    """The cut panels of a garment: lists of face indices that hang together in its picture, biggest first."""
    mesh = obj.data
    uv = mesh.uv_layers.active.data
    parent = list(range(len(mesh.polygons)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    edges = {}
    for poly in mesh.polygons:
        ends = [(v, round(uv[i].uv[0], 4), round(uv[i].uv[1], 4)) for v, i in zip(poly.vertices, poly.loop_indices)]
        for a, b in zip(ends, ends[1:] + ends[:1]):
            key = (a, b) if a < b else (b, a)
            if key in edges:
                parent[find(poly.index)] = find(edges[key])
            else:
                edges[key] = poly.index
    out = {}
    for poly in mesh.polygons:
        out.setdefault(find(poly.index), []).append(poly.index)
    return sorted(out.values(), key=len, reverse=True)


def cut_from(obj, faces, name, atlas=None, region=None, kind="cloth", lift=0.0):
    """A copy of some faces of a garment with its weights, `lift` metres off it, painted with `region` of the atlas."""
    import bmesh
    import bpy

    new = obj.copy()
    new.data = obj.data.copy()
    new.name = new.data.name = name
    bpy.context.scene.collection.objects.link(new)
    keep = set(faces)
    bm = bmesh.new()
    bm.from_mesh(new.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context="FACES")
    bm.normal_update()
    if lift:
        for v in bm.verts:
            v.co += v.normal * lift
    bm.to_mesh(new.data)
    bm.free()
    if atlas:
        layer = new.data.uv_layers.active
        layer.name = "UVMap"
        us, vs = [d.uv[0] for d in layer.data], [d.uv[1] for d in layer.data]
        (u0, u1), (v0, v1) = (min(us), max(us)), (min(vs), max(vs))
        for d in layer.data:
            d.uv = atlas.uv(region, 0.02 + 0.96 * (d.uv[0] - u0) / max(1e-6, u1 - u0), 0.02 + 0.96 * (1 - (d.uv[1] - v0) / max(1e-6, v1 - v0)))
        new.data.materials.clear()
        new.data.materials.append(atlas.mat(kind))
        for poly in new.data.polygons:
            poly.material_index = 0
            poly.use_smooth = True
        for other in [l for l in new.data.uv_layers if l.name != "UVMap"]:
            new.data.uv_layers.remove(other)
        for extra in list(new.data.color_attributes):
            new.data.color_attributes.remove(extra)
    return new


def dress_watch(b, m, rx, rz, s, strap="strap", case="gold", dial="dial"):
    """A dress watch of nobody's make: the arm runs along X, the dial faces +Z; `rx`, `rz` half the wrist across and through."""
    n = 20
    rows = []
    for x, off in ((-0.0095, 0.0004), (-0.0085, 0.0018), (0.0085, 0.0018), (0.0095, 0.0004)):
        rows.append([m @ Vector((x * s, (rx + off) * math.cos(TAU * i / n), (rz + off) * math.sin(TAU * i / n))) for i in range(n)])
    b.region = strap
    b.cloth(rows, lambda i, r: (i / n, r / 3), closed=True, kind="leather")
    ring = lambda r, h: [m @ Vector((math.cos(TAU * i / 18) * r * s, math.sin(TAU * i / 18) * r * s, rz + h * s)) for i in range(18)]
    b.region = case
    b.cloth([ring(0.0185, 0.0005), ring(0.0198, 0.0035), ring(0.0196, 0.0068), ring(0.0178, 0.0084), ring(0.0160, 0.0076)], lambda i, r: (i / 18, (0.95, 0.6, 0.35, 0.1, 0.5)[r]), closed=True, kind="gem")
    b.box(m @ move(0, -0.0215 * s, rz + 0.0045 * s), (0.004 * s, 0.004 * s, 0.004 * s), b.atlas.mat("gem"))
    b.region = dial
    b.cloth([ring(0.0162, 0.0076), ring(0.0001, 0.0077)], lambda i, r: (0.5 + (0.48 if r == 0 else 0) * math.cos(TAU * i / 18), 0.5 - (0.48 if r == 0 else 0) * math.sin(TAU * i / 18)), closed=True, kind="gem")
    b.region = case


def signet(b, w, middle, along, up, s, metal="gold", stone="stone"):
    """A signet ring fitted to the finger as it is: round `middle`, the finger along `along`, its table on the `up` side."""
    up = (up - along * up.dot(along)).normalized()
    side = along.cross(up).normalized()
    skin = w.shell([w.body], rest=True)
    n = 14
    pts = []
    for i in range(n):
        d = side * math.cos(TAU * i / n) + up * math.sin(TAU * i / n)
        hit = skin.cast(middle, middle + d * 0.016, 0.016)
        pts.append((hit[0] - middle).length if hit else 0.0088 * s)
    mean = sorted(pts)[n // 2]
    ring = [middle + (side * math.cos(TAU * i / n) + up * math.sin(TAU * i / n)) * (min(pts[i], mean * 1.12) + 0.0006) for i in range(n)]
    b.region = metal
    b.tube(ring, [0.0011 + 0.0009 * max(0.0, math.sin(TAU * i / n)) for i in range(n)], 5, b.atlas.mat("gem"), closed=True, up=along)
    m = frame(ring[round(n / 4)], along, side, up)
    b.box(m @ move(0, 0, 0.0012), (0.0112 * s, 0.0098 * s, 0.0026 * s), b.atlas.mat("gem"))
    b.region = stone
    b.box(m @ move(0, 0, 0.0027), (0.0080 * s, 0.0068 * s, 0.0010 * s), b.atlas.mat("gem"))
    b.region = metal


def sleeve_end(w, garment, side):
    """How far down the arm (0..1 upper arm, 1..2 forearm) a garment's sleeve reaches."""
    points = P.limb_points(w, side)
    sign = 1 if side == "l" else -1
    line = [(t / 60, P.limb_at(points, t / 60)[0]) for t in range(0, 130)]
    far = max(sign * (garment.matrix_world @ v.co).x for v in garment.data.vertices)
    last = [garment.matrix_world @ v.co for v in garment.data.vertices if sign * (garment.matrix_world @ v.co).x > far - 0.004]
    middle = sum(last, Vector()) / len(last)
    return min(line, key=lambda e: (e[1] - middle).length_squared)[0]


def edge_band(b, shell, pts, downs, outs, region, rows, kind="cloth"):
    """A band sewn on along an open edge of a garment: `rows` = (metres in from the edge, metres off the cloth), the edge first."""
    n = len(pts)
    grid = []
    for inward, off in rows:
        row = []
        for p, d, o in zip(pts, downs, outs):
            q = p - d * inward
            hit = shell.cast(q + o * 0.03, q - o * 0.03, 0.06)
            row.append((hit[0] if hit and inward > 0.001 else q) + o * off)
        grid.append(row)
    for _ in range(2):
        grid = [[(row[i - 1] + row[i] * 2 + row[(i + 1) % n]) / 4 for i in range(n)] for row in grid]
    ring = pts + [pts[0]]
    ends = [0.0]
    for p, q in zip(ring, ring[1:]):
        ends.append(ends[-1] + (q - p).length * 1000)
    wide = b.atlas.mm(region)[0]
    turns = max(1, round(ends[-1] / wide * 4)) / 4 if ends[-1] > wide / 4 else ends[-1] / wide
    b.region = region
    b.cloth(grid, lambda i, r: (ends[i] / ends[-1] * turns, r / (len(rows) - 1)), closed=True, kind=kind)
    return grid


# ------------------------------------------------------------------ 老周: 「显卡管够」
def biker4(c):
    """老周's black leather jacket: roomy, bloused over its belt; a stand-up collar with a gap to the neck, two big lapels
    with snaps and steel teeth along their edges, a slanting zip closed half-way over a charcoal tee, slanted pocket zips,
    epaulettes, zips at the cuffs, a belt with holes and a steel buckle."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("biker")
    surfaces(c, A, "leather", "cloth")
    jacket = w.part("top")
    neck = w.joint("neck_01", rest=True).z
    waist = P.waist(w, rest=True)
    top = neck + 0.030 * s
    marks = {side: P.limb_points(w, side) for side in "lr"}
    lower = {side: K.under_side(w, c.design, side) for side in "lr"}
    shoulder = abs(w.joint("upperarm_l", rest=True).x)

    def room(p, n):
        side = "l" if p.x > 0 else "r"
        line = [(t / 20, P.limb_at(marks[side], t / 20)[0]) for t in range(0, 44)]
        t = min(line, key=lambda e: (e[1] - p).length_squared)[0]
        arm = F.smoothstep(shoulder * 0.85, shoulder * 1.15, abs(p.x)) if p.z > waist + 0.12 * s or t > 0.6 else 0.0
        trunk = 0.0085 + 0.0095 * math.exp(-(((p.z - waist - 0.012 * s) / (0.036 * s)) ** 2))  # it blouses over the belt
        trunk *= F.smoothstep(waist - 0.085 * s, waist - 0.02 * s, p.z) * (1 - 0.8 * F.smoothstep(neck - 0.02 * s, neck + 0.02 * s, p.z))
        sleeve = 0.0095 * (1 - 0.75 * F.smoothstep(1.45, 1.95, t))
        press = 1 - F.smoothstep(0.0, 0.6, n.dot(lower[side])) * F.smoothstep(0.9, 1.3, t)  # flat where the arm lies on the table
        return (trunk * (1 - arm) + sleeve * press * arm) * s

    K.fuller(c, "top", room)
    belt_y = (top - waist) / s * 1000 + 46  # the belt's upper edge: a short jacket, down to the hip bones
    c.cut("top", top - (belt_y + 40) / 1000 * s)
    verts, shell = sheet_of(w, A, "hide", top, belt_y + 44, (jacket,))
    ox, oy = 195, 22  # where the opening's drawing sits on the sheet (its middle 110 is the front's middle 305)
    opening = [(x + ox, y + oy) for x, y in A.shapes["opening"]]
    # the jacket is open there: its cloth goes, the tee shows
    # (wider than the opening: what is left of it under the lapels came through them in points when the shoulder went forward)
    inner = K.rounded([(x + (-12 if x < 305 else 12) * (1 - F.smoothstep(150, 215, y - oy)) + (6 if x < 305 else -6) * F.smoothstep(150, 215, y - oy), y - 6) for x, y in opening], 3, closed=True)

    def inside(i, p):
        if p.y > w.axis(p.z).y or p.z > top:
            return p.z > top - 0.03 * s and p.y < w.axis(p.z).y + 0.01 and abs(p.x) < 0.085 * s
        a = w.axis(p.z)
        deg = math.degrees(math.atan2(p.x - a.x, -(p.y - a.y)))
        return K.signed(inner, K.BACK_AT + math.copysign(K.across(deg), deg), (top - p.z) / s * 1000) > 0

    F.drop(jacket, inside)
    w.forget(jacket)
    b = K.Make("biker_tee", A, "tee")
    wide = [(x + (-26 if x < 305 else 26), y + (0 if y < 60 else 10)) for x, y in opening]
    # (its neck runs nearly level at the base of the neck, under the lapels' tops: with its sides 16 mm under the collar's top it
    # lay on the neck, and seated, with the head forward, the neck's skin covered it but for its edges, which stood out of the
    # skin beside the neck in dark bars and steps)
    # (level in height, which is not level in the drawing: where the neck meets the shoulder the drawing's millimetres climb the
    # neck, and corners drawn level stood 5 to 14 mm up the neck, in thin dark spikes beside it from the seat across)
    wide = [(222, 62), (229, 62), (235, 57), (240, 50), (246, 47), (266, 46), (286, 47), (305, 48), (324, 47), (344, 46), (366, 46), (372, 49), (378, 54), (384, 60), (390, 62)] + [p for p in wide[2:]]  # 6 mm above its rib, or skin shows between them
    ghost_uv = lambda x, y: ((x - ox) / 220, (y - oy) / 238)
    tee_verts, edges_, body = K.body_sheet(w, b, "tee", wide, top, 300, lift=0.0032, columns=(5.0, 14.0), step=0.012, whole=True)
    # the rib runs along the edge the tee really has: laid by the drawing, it hung as a cord over a strip of skin
    away = lambda v: Vector((math.sin(math.radians(v[1])), -math.cos(math.radians(v[1])), 0.0))
    ends = {i for chain, _ in edges_ for i in chain if tee_verts[i][2] < 58 and abs(tee_verts[i][1]) < 90}
    ends = sorted((tee_verts[i] for i in ends), key=lambda v: v[1])
    rib = [v for v in ends if not any(o is not v and abs(o[1] - v[1]) < 0.6 and o[0].z > v[0].z + 0.002 for o in ends)]
    # only the round neck, between its two highest points: beyond them the tee's edge runs down under the lapels, and the rib
    # laid along it there stood above their tops beside the neck, in dark bars with steps, seen from the seat across
    half_ = len(rib) // 2
    low = min(v[2] for v in rib[:half_]), min(v[2] for v in rib[half_:])
    first = next(i for i in range(half_) if rib[i][2] <= low[0] + 0.5)
    last = max(i for i in range(half_, len(rib)) if rib[i][2] <= low[1] + 0.5)
    print("TEE rib", len(rib), [round(v[2]) for v in rib], "kept", first, "to", last)
    rib = rib[first:last + 1]
    # (the tee's edge there is one straight run across the neck's base, between its two corners, 72 mm apart; the rib lies
    # along its middle only, 20 mm each side, thinning out at its ends: seated, with the head forward, the neck's skin covers
    # that middle, and the rib's ends beyond it, at the corners, stood out beside the neck in flat dark tabs from the seat across)
    mid = w.axis(rib[len(rib) // 2][0].z).x
    a, z = min(rib, key=lambda v: v[0].x)[0], max(rib, key=lambda v: v[0].x)[0]
    t0, t1 = (mid - 0.020 * s - a.x) / (z.x - a.x), (mid + 0.020 * s - a.x) / (z.x - a.x)
    print("TEE rib from x", round((a.x - mid) / s * 1000), "to", round((z.x - mid) / s * 1000), "laid", round(t0, 2), "to", round(t1, 2))
    path = [a.lerp(z, t0 + (t1 - t0) * k / 10) + Vector((0.0, -0.0012 * s, 0.0)) for k in range(11)]
    n_ = len(path) - 1
    b.rope(path, [0.0034 * s * (0.15 + 0.85 * F.smoothstep(0.0, 0.4, min(i, n_ - i) / n_)) for i in range(n_ + 1)], "dark", sides=5, squash=0.7)
    mm = A.mm("tee")
    b.bm.verts.ensure_lookup_table()
    for face in b.bm.faces:  # the drawing of the tee starts at the opening's corner, not at the sheet's
        for loop in face.loops:
            place = loop.vert.co
            near = min(tee_verts, key=lambda v: (v[0] - place).length_squared)
            if (near[0] - place).length > 1e-5:
                continue
            u, v = ghost_uv(K.BACK_AT + math.copysign(K.across(near[1]), near[1]), near[2])
            loop[b.uv].uv = A.uv("tee", min(0.995, max(0.005, u)), min(0.995, max(0.005, v)))
    del mm
    c.add(P.finish_skinned(b, w, body, smooth=1, limit=ARMS_LESS), "surface under it")

    # the tee is tucked in: where the trousers dip in front, cloth shows under the belt and not a belly
    tucked = F.tight_shorts(w, A.mat("cloth"), "tucked_tee", low=0.04, lift=0.0042, drop=-0.015)
    K.clear_under([tucked], w.part("bottom"), rim=0.014, reach=0.03, behind=0.012)
    c.hidden += K.covered(w, [tucked], rim=1)
    c.add(K.repaint(tucked, A, "dark"), "copy of the body's own surface")
    shoes = w.part("shoes")  # their shafts end under the trouser legs
    shaft = w.joint("foot_l", rest=True).z + 0.030 * s
    F.drop(shoes, lambda i, p: p.z > shaft)
    w.forget(shoes)
    c.edited.append(shoes)
    # ---- lapels, laid from the opening outwards; the roll stands highest, the edge comes down to the cloth
    b = K.Make("biker_front", A, "lapel", "leather")
    # (they begin 16 mm lower than they did and lie nearly flat at their tips, rising to the full roll over the first 15 %: the
    # tips stood up beside the neck, in kinks where the sheet bends sharply into the neck (its facets turn the lift there), and
    # seated, with the head forward of the rest pose, the neck's skin went through them and their edging in points; notch and
    # point stay where they were)
    right = K.rounded([(239, 42), (236, 74), (278, 138), (318, 188), (334, 243)], 5)
    left = K.rounded([(371, 42), (376, 74), (362, 150), (346, 205), (334, 243)], 5)

    def shape(peak, notch, broad):  # narrow under the collar, a step out to the point, then in to the zip
        return lambda u: 20 + (broad - 20) * F.smoothstep(notch - 0.05, notch + 0.06, u) * (1 - F.smoothstep(peak, 1.0, u) * 0.92)

    smooth = copy.copy(verts)  # lifted off the sheet along a direction that goes smoothly from place to place (no kinks at the neck)
    smooth.smooth_out = True
    # (and they begin at the step out to the point: the narrow strip above it was meant to lie under the collar, but with the
    # collar's ends further back it stood in the opening beside the neck, and from the seat across it, its zip teeth and the
    # top of its edging read as dark comb teeth against the skin. The top is now a plain edge low on the cloth, and the roll
    # rises from there)
    cut = 3  # points of the drawn line (21 of them) left out at the top
    for line, sign, peak, notch, broad in ((right, 1, 0.296, 0.091, 86), (left, -1, 0.296, 0.091, 64)):
        half = shape(peak, notch, broad)
        n = len(line)
        u0 = cut / (n - 1)
        full = lambda u: u0 + u * (1 - u0)  # where on the whole line a place of the shortened one lies
        lift = lambda u, v: (0.0095 + 0.0085 * math.sin(math.pi * min(1.0, 0.18 + 0.82 * v)) * (1 - 0.7 * full(u)) - 0.0045 * v) * s * (0.3 + 0.7 * F.smoothstep(0.0, 0.12, full(u) - u0))
        top_round = lambda u: 0.55 + 0.45 * F.smoothstep(0.0, 0.09, u)  # the top narrower, its outer corner rounded off
        grid, outs = K.laid(b, "lapel", smooth, line[cut:], lambda u: sign * half(full(u)) * top_round(u), lift, rows=7, uv=lambda i, r: ((i + cut) / (n - 1), r / 6), kind="leather")
        # (the zip and the roll's edging end a little short of the top, which is left a plain edge: an edging along the top
        # crossed the collar's end, and the ropes' ends turned out beside the neck)
        b.region = "zip"
        b.rope(K.smooth_path([p + o * 0.0012 for p, o in zip(grid[-1][1:], outs[-1][1:])], 1, closed=False), 0.0026 * s, "zip", sides=4, kind="leather")
        b.region = "hide"
        b.rope(K.smooth_path([p - o * 0.002 for p, o in zip(grid[0][1:], outs[0][1:])], 1, closed=False), 0.0030 * s, "hide", sides=5, kind="leather")
        point = max(range(n), key=lambda i: half(i / (n - 1)))
        for i, r in ((point + 1, 5), (min(n - 2, int(n * 0.62)), 5)):
            i = min(n - 1, i) - cut
            snap(b, grid[r][i] + outs[r][i] * 0.0012, outs[r][i])
    # ---- the zip closed below the opening, under a narrow flap
    line = [(334 - 36 * t, 240 + (belt_y - 236) * t) for t in [i / 14 for i in range(15)]]
    flap, fouts = K.laid(b, "hide", verts, line, 20, lambda u, v: (0.0052 + 0.0022 * math.sin(math.pi * v)) * s, rows=4, uv=lambda i, r: (i / 14 * 0.6, 0.1 + r / 16), kind="leather")
    b.rope([p + o * 0.001 for p, o in zip(flap[-1], fouts[-1])], 0.0017 * s, "hide", sides=4, kind="leather")
    K.laid(b, "zip", verts, line, -9, lambda u, v: 0.0062 * s, rows=2, kind="leather")
    place, out = K.on_sheet(verts, K.bearing(337), 238)
    puller(b, place + out * 0.0068 * s, out, (Vector((0.18, 0, -1))).normalized(), 0.022 * s)
    # ---- pockets: two slanted zips low down, one on his left breast; a welt either side of the teeth
    for (x0, y0), (x1, y1) in (((192, 322), (228, 412)), ((424, 322), (392, 412)), ((404, 256), (454, 242))):
        line = [(x0 + (x1 - x0) * i / 7, y0 + (y1 - y0) * i / 7) for i in range(8)]
        for w0 in (-13, 13):
            grid, outs = K.laid(b, "hide", verts, line, w0, lambda u, v: (0.0050 - 0.0030 * v) * s, rows=3, uv=lambda i, r: (0.3 + i / 7 * 0.3, 0.4 + r * 0.05), kind="leather")
        band = [(x - (y1 - y0) / math.hypot(x1 - x0, y1 - y0) * -4.5, y + (x1 - x0) / math.hypot(x1 - x0, y1 - y0) * -4.5) for x, y in line]
        K.laid(b, "zip", verts, band, 9, lambda u, v: 0.0062 * s, rows=2, kind="leather")
        place, out = K.on_sheet(verts, K.bearing(x0), y0)
        puller(b, place + out * 0.0066 * s, out, Vector((x1 - x0, 0, -(y1 - y0))).normalized())
    # ---- the collar: stands up round the neck with air inside it, open in front
    # (seated, his head hangs forward of the rest pose, and when he looks down at his cards the jaw comes lower still: with the
    # collar's ends near the front, high there and turning with the neck by only 0.4, the skin of neck and jaw came out through
    # the ends and their edging in points, seen from every seat. The ends now stop further back and lower, and the top goes
    # more with the neck)
    rows, wts = K.neck_band(w, b, "collar", low=(-0.034, -0.002), top=(0.004, 0.040), lift=0.0125, spread=0.016, count=34, rows=6, lean=0.007, gap=0.66, edge=None, kind="leather", neck=0.7)
    b.rope(rows[-1], 0.0024 * s, "hide", weights=wts[-1], sides=5, kind="leather")
    b.rope([row[0] for row in rows], 0.0022 * s, "hide", weights=[r[0] for r in wts], sides=5, kind="leather")
    b.rope([row[-1] for row in rows], 0.0022 * s, "hide", weights=[r[-1] for r in wts], sides=5, kind="leather")
    middle = w.axis(rows[2][0].z)
    for i in (1, -2):
        p = rows[4][i]
        out = Vector((p.x - middle.x, p.y - middle.y, 0)).normalized()
        b.begin(bones=wts[4][i])
        snap(b, p + out * 0.0008, out)
        b.end()
    front = P.finish_skinned(b, w, shell, smooth=3, limit=LAPELS)
    K.keep_off_neck(c, front, lambda p: p.z > neck - 0.06 * s)  # in the game's poses the skin of neck and jaw stays inside
    c.add(front, "surface under it; the collar turns a little with the neck")
    # ---- belt with a buckle, its tongue hanging
    b = K.Make("biker_belt", A, "belt", "leather")
    ring = [(610 * i / 48, belt_y) for i in range(49)]
    round_ = [[], [], [], []]
    for x, _ in ring[:-1]:
        for k, (dy, off) in enumerate(((0, 0.004), (6, 0.0075), (28, 0.0075), (34, 0.004))):
            place, out = K.on_sheet(verts, K.bearing(x), (belt_y + dy))
            round_[k].append(place + out * off * s)
    b.cloth(round_, lambda i, k: ((2.6 * i / 48) % 1.0 if i < 48 else 0.6, (0.02, 0.12, 0.88, 0.98)[k]), closed=True, kind="leather")
    place, out = K.on_sheet(verts, K.bearing(300), (belt_y + 17))
    b.begin(place)
    m = facing(place + out * 0.0125 * s, out, X)
    b.use("steel", "leather")
    frame_ = [m @ Vector((x * s, 0, z * s)) for x, z in ((-0.022, -0.022), (0.022, -0.022), (0.022, 0.022), (-0.022, 0.022))]
    b.tube(frame_, 0.0034 * s, 5, b.mat, closed=True)
    b.tube([m @ Vector((-0.022 * s, -0.002, 0)), m @ Vector((0.024 * s, -0.003, 0))], 0.0024 * s, 5, b.mat)
    b.kind = "leather"
    rows = []
    for k in range(7):  # the tongue, past the buckle and down
        t = k / 6
        p = m @ Vector(((0.020 + 0.058 * t) * s, -0.004 + 0.010 * t, (-0.030 * t * t) * s))
        rows.append([p + (Z * 0.014 + X * 0.006 * t) * s * (1 - 0.7 * F.smoothstep(0.8, 1.0, t)), p - (Z * 0.014 + X * 0.006 * t) * s * (1 - 0.7 * F.smoothstep(0.8, 1.0, t))])
    b.region = "belt"
    b.cloth(rows, lambda i, r: (0.05 + 0.17 * r / 6, 0.1 + 0.8 * i), kind="leather")
    b.end()
    # ---- epaulettes, and a short zip up the back of each cuff
    over = w.shell([w.body, jacket], without=("lowerarm", "hand"), rest=True)
    for side, sx in (("l", 1), ("r", -1)):
        joint = w.joint(f"upperarm_{side}", rest=True)
        grid = []
        for k in range(8):
            t = k / 7
            x = sx * (shoulder * (0.90 - 0.40 * t))
            half = 0.0175 * s * (1.0 if t < 0.85 else 0.6)
            row = []
            for f in (-1.0, 0.0, 1.0):
                hit = over.cast(Vector((x, joint.y + 0.004 + f * half, joint.z + 0.3)), Vector((x, joint.y + 0.004 + f * half, joint.z - 0.3)), 0.6)
                p = hit[0] if hit else Vector((x, joint.y, joint.z + 0.05))
                row.append(p + Z * (0.0048 if f == 0 and k not in (0, 7) else 0.0010) * s)
            grid.append(row)
        b.region = "strap"
        b.cloth(grid if sx > 0 else [row[::-1] for row in grid], lambda i, r: (r / 7, i / 2), kind="leather")
        snap(b, grid[6][1] - Z * 0.0010, (Z + X * sx * 0.45).normalized(), r=0.0042)
        points = marks[side]
        cuff = w.shell([w.body, jacket], rest=True)
        up_side = -lower[side]
        strip = []
        for k in range(8):
            here, along = P.limb_at(points, 1.52 + 0.40 * k / 7)
            way = (up_side - along * up_side.dot(along)).normalized()
            across = along.cross(way).normalized()
            row = []
            for f in (-0.0045, 0.0045):
                hit = cuff.cast(here + way * 0.2 + across * f * s, here + across * f * s, 0.2)
                row.append((hit[0] if hit else here + way * 0.04) + way * 0.0022)
            strip.append(row)
        b.region = "zip"
        b.cloth([[r[0] for r in strip], [r[1] for r in strip]], lambda i, r: (i / 7 * 0.44, 0.02 + 0.96 * r), kind="leather")
    c.add(P.finish_skinned(b, w, w.shell([w.body, jacket], rest=True), smooth=1), "surface under it")
    c.bake = 0.55


# ------------------------------------------------------------------ 阿杰: 「二十件灰T」
def lift_shade(c, obj, reach=0.09, least=0.86):
    """The build bakes a garment's shade before the ribs and cuffs are on it, and leaves soot along its open edges: within
    `reach` of an edge no vertex stays darker than `least`, easing out."""
    shade = obj.data.attributes.get("_AO")
    if not shade:
        return
    edges = [obj.data.vertices[i].co for loop in F.boundary_loops(obj) for i in loop]
    darkest, lifted = 1.0, 0
    for v in obj.data.vertices:
        near = min((v.co - e).length for e in edges) if edges else 1.0
        want = least * (1 - F.smoothstep(0.55 * reach, reach, near))
        value = shade.data[v.index].value
        if near < reach:
            darkest = min(darkest, value)
        if value < want:
            shade.data[v.index].value = want
            lifted += 1
    print("SHADE", obj.name, "lifted", lifted, "darkest was", round(darkest, 2))
    if obj not in c.edited:
        c.edited.append(obj)


def slim_legs(c, obj, by=0.09):
    """Trousers taken in below the knee by the share `by` of their width: the library's are cut wide, and a neighbour's shin meets them."""
    w = c.w
    world = obj.matrix_world
    back = world.inverted()
    joints = {side: (w.joint(f"calf_{side}", rest=True), w.joint(f"foot_{side}", rest=True)) for side in "lr"}
    for v in obj.data.vertices:
        p = world @ v.co
        knee, foot = joints["l" if p.x > 0 else "r"]
        t = (knee.z - p.z) / (knee.z - foot.z)
        if t < -0.15:
            continue
        axis = knee.lerp(foot, min(1.0, max(0.0, t)))
        take = by * F.smoothstep(-0.15, 0.2, t) * (1 - 0.5 * F.smoothstep(0.85, 1.05, t))
        p.x += (axis.x - p.x) * take
        p.y += (axis.y - p.y) * take
        v.co = back @ p
    obj.data.update()
    if obj not in c.edited:
        c.edited.append(obj)


def twenty4(c):
    """阿杰, twenty identical grey tees: a heather tee with a ribbed collar and twice-stitched sleeves, jeans, white trainers,
    a thin gold chain over the tee, and a headset of nobody's make pushed up on his forehead."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("tee")
    surfaces(c, A, "cloth", "glass", "steel", "leather")
    tee = w.part("top")
    marks = {side: P.limb_points(w, side) for side in "lr"}
    shoulder = abs(w.joint("upperarm_l", rest=True).x)
    waist = P.waist(w, rest=True)
    neck = w.joint("neck_01", rest=True).z

    def room(p, n):  # a size too big: it hangs from the shoulder blades and the chest
        arm = F.smoothstep(shoulder * 0.85, shoulder * 1.2, abs(p.x))
        body = 0.0075 * F.smoothstep(waist - 0.10 * s, waist - 0.02 * s, p.z) * (1 - F.smoothstep(neck - 0.045 * s, neck - 0.01 * s, p.z))
        return (body * (1 - arm) + 0.0065 * arm) * s

    from cloth import settled_top, settled_trousers
    K.fuller(c, "top", room)
    settled_trousers(c, w.part("bottom"), grow=0.055, bend=1.5, mass=0.28, keep=0.6)
    settled_top(c, tee, "short", over=(w.part("bottom"),), grow=0.055, ease=0.008, bend=2.0, mass=0.30, keep=0.6, still=0.12)  # heavy cotton: few folds, and soft
    shoes = w.part("shoes")  # their shafts end under the trouser legs
    shaft = w.joint("foot_l", rest=True).z + 0.030 * s
    F.drop(shoes, lambda i, p: p.z > shaft)
    w.forget(shoes)
    from rich import white_trainers

    white_trainers(c, A)  # the library's carry a maker's marks
    c.hidden += K.covered(w, [w.part("bottom")], rim=1, through=0.030, keep=lambda p: 0.13 * s < p.z < w.joint("calf_l", rest=True).z + 0.03)
    # the belly over the waistband came through the jeans in two spots, under the hem of the tee
    hip = w.joint("thigh_l", rest=True)
    belly = K.covered(w, [w.part("bottom"), tee], rim=0, reach=0.06, through=0.045, keep=lambda p: hip.z - 0.05 * s < p.z < waist + 0.12 * s and abs(p.x) < abs(hip.x) + 0.08 * s)
    print("BELLY", len(belly), "hip", round(hip.z, 3), "waist", round(waist, 3), "jeans up to", round(max((w.part("bottom").matrix_world @ v.co).z for v in w.part("bottom").data.vertices), 3))
    c.hidden += belly
    # neck band and sleeve ends are its own cloth, turned in; ribs and stitches are the tailor's ("hems")
    lift_shade(c, tee)
    trunk = w.shell([w.body, tee], without=("upperarm", "lowerarm", "hand"), rest=True)
    b = K.Make("thin_chain", A, "chain", "steel")
    high, n = P.neck_base(w) - 0.012 * s, 56
    pts, _ = trunk.around([high - 0.124 * s * ((1 - math.cos(TAU * i / n)) / 2) ** 2.0 for i in range(n)], 0.0024)
    b.rope(smooth_path(pts, 1), 0.0021 * s, "chain", closed=True, sides=5, kind="steel")
    c.add(P.finish_skinned(b, w, trunk, smooth=1, limit=P.ON_CHEST), "surface under it, arms left out")

    # ---- the headset: `a` runs round the head from the visor's middle (+ to his left), `h` along the visor's height
    skull = K.Skull(w, ("hair",))
    right = (skull.turn @ X).normalized()
    ahead = skull.way(0, 33)
    up = ahead.cross(right).normalized()
    heart = skull.centre + (skull.turn @ Z) * 0.006 * s
    way = lambda a: right * math.sin(a) + ahead * math.cos(a)

    def reach(a, h):
        start = heart + up * h
        hit = skull.shell.cast(start + way(a) * 0.4, start, 0.4)
        return (hit[0] - start).length if hit else 0.085 * s

    count = 72
    ring = []
    for i in range(count):  # the head's outline there, hair pressed a little
        a = TAU * i / count
        found = sorted(reach(a, h * s) for h in (-0.022, -0.012, 0.0, 0.012, 0.022))
        ring.append(found[3])
    for _ in range(5):
        ring = [(ring[i - 1] + ring[i] * 2 + ring[(i + 1) % count]) / 4 for i in range(count)]

    def base(a):
        at = (a % TAU) / TAU * count
        i = int(at) % count
        return ring[i] + (ring[(i + 1) % count] - ring[i]) * (at - int(at))

    half_a, half_h = math.radians(56), 0.037 * s
    n = 48

    def outline(k, t):
        q = TAU * k / n
        fold = lambda v: math.copysign(abs(v) ** 0.62, v)
        a, h = half_a * t * fold(math.cos(q)), half_h * t * fold(math.sin(q))
        if h < 0:  # room for the nose
            h += 0.0135 * s * t * math.exp(-((math.degrees(a) / 13) ** 2))
        return a, h

    def spot(k, t, depth):
        a, h = outline(k, t)
        back = 1 - 0.38 * (abs(a) / half_a) ** 2
        return heart + up * h + way(a) * (base(a) + depth * back)

    b = K.Make("headset", A, "glass", "glass")
    deep = 0.032 * s
    rings = [(0.02, 0.0045), (0.35, 0.0040), (0.62, 0.0030), (0.80, 0.0012), (0.90, -0.0012), (0.945, -0.0038)]
    picture = lambda k, t: (lambda a, h: (0.5 + 0.5 * a / half_a, 0.5 - 0.5 * h / half_h))(*outline(k, t))
    b.cloth([[spot(k, t, deep + d * s) for k in range(n)] for t, d in rings], lambda i, r: picture(i, rings[r][0]), closed=True, kind="glass")
    rim = [(0.945, deep - 0.0030 * s), (0.955, deep - 0.0010 * s), (0.985, deep - 0.0022 * s), (1.0, deep - 0.0065 * s), (1.0, deep * 0.45), (0.985, deep * 0.30)]
    b.region = "shell"
    b.cloth([[spot(k, t, d) for k in range(n)] for t, d in rim], lambda i, r: ((i / n * 4) % 1.0 if i < n else 1.0, (0.05, 0.12, 0.25, 0.45, 0.85, 0.97)[r]), closed=True, kind="steel")
    b.region = "foam"
    b.cloth([[spot(k, t, d) for k in range(n)] for t, d in ((0.975, deep * 0.34), (0.955, deep * 0.12), (0.93, -0.008 * s))], lambda i, r: ((i / n * 5) % 1.0 if i < n else 1.0, 0.05 + 0.45 * r), closed=True, kind="cloth")
    # the knitted band, wider behind
    m = 60
    a0 = half_a - math.radians(5)
    rows = [[] for _ in range(6)]
    for i in range(m + 1):
        t = i / m
        a = a0 + (TAU - 2 * a0) * t
        wide = (0.0105 + 0.0085 * math.sin(math.pi * t) ** 1.5) * s
        near = 0.006 * s * (1 - F.smoothstep(0.0, 0.10, min(t, 1 - t)))  # it comes out of the shell's end
        for k, (f, off) in enumerate(((-1.0, 0.0002), (-0.93, 0.0028), (-0.4, 0.0036), (0.4, 0.0036), (0.93, 0.0028), (1.0, 0.0002))):
            start = heart + up * wide * f
            tops = max(reach(a + da, wide * f + dh * s) for da in (-0.05, 0.0, 0.05) for dh in (-0.004, 0.004))  # locks beside it must not come through
            rows[k].append([start, way(a), max(base(a), tops), near + (off + 0.0014) * s])
    for _ in range(3):
        for row in rows:
            for i in range(1, m):
                row[i][2] = max(row[i][2], (row[i - 1][2] + row[i + 1][2]) / 2)
    rows = [[start + d * (r_ + off) for start, d, r_, off in row] for row in rows]
    b.region = "band"
    long = sum((q - p).length for p, q in zip(rows[2], rows[2][1:])) * 1000 / A.mm("band")[0]
    b.cloth(rows, lambda i, r: (i / m * long, (0.98, 0.94, 0.7, 0.3, 0.06, 0.02)[r]), kind="cloth")
    for side in (0, m):  # the hinge where the band is fixed
        p = (rows[2][side] + rows[3][side]) / 2
        out = way(a0 if side == 0 else -a0)
        b.use("shell", "steel")
        b.box(facing(p + out * 0.002 * s, out, up.cross(out).normalized()), (0.016 * s, 0.006 * s, 0.026 * s), b.mat)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    c.bake = 0.7


# ------------------------------------------------------------------ 老周: 「酒窖主人」
def cellar4(c):
    """老周 up from his own wine cellar: a wine velvet smoking jacket with a black satin shawl collar and turned satin cuffs, a
    corded toggle, a cream shirt, a crimson silk scarf with a small gold pattern tied loose, a gold watch over the cuff, a signet ring."""
    from gala import frog

    w = c.w
    s = P.size_of(w)
    A = K.Atlas("cellar")
    surfaces(c, A, "satin", "cloth", "gem", "leather")
    suit = w.part("top")
    neck = w.joint("neck_01", rest=True).z
    top = neck + 0.030 * s
    world = suit.matrix_world
    marks = {side: P.limb_points(w, side) for side in "lr"}
    line = {side: [(t / 40, P.limb_at(marks[side], t / 40)[0]) for t in range(56, 90)] for side in "lr"}
    CUFF = 1.88  # the sleeves end at the wrist's bone, under a turned cuff

    def beyond(i, p, limit=None):
        if abs(p.x) < abs(w.joint("lowerarm_l", rest=True).x):
            return False
        return min(line["l" if p.x > 0 else "r"], key=lambda e: (e[1] - p).length_squared)[0] > (limit or CUFF)

    F.drop(suit, beyond)
    w.forget(suit)
    c.edited.append(suit)
    high = max((world @ v.co).z for v in suit.data.vertices)
    # ---- the lapels: the jacket's own facing, in satin
    own = w.shell([suit], rest=True)
    chosen = []
    for faces in uv_panels(suit):
        spots = [world @ suit.data.vertices[i].co for f in faces for i in suit.data.polygons[f].vertices]
        low, tall = min(p.z for p in spots), max(p.z for p in spots)
        if len(faces) > 150 and low > P.waist(w, rest=True) - 0.03 and tall > high - 0.035 * s and min(p.y for p in spots) < -0.145 * s:
            chosen += faces
    seen = []
    turnm = world.to_3x3()
    for f in chosen:  # what lies inside the jacket is left out
        poly = suit.data.polygons[f]
        p, o = world @ poly.center, (turnm @ poly.normal).normalized()
        if own.cast(p + o * 0.0015, p + o * 0.035, 0.0335) is None:
            seen.append(f)
    print("LAPEL", len(chosen), len(seen))
    lapels = cut_from(suit, seen, "satin_lapels", A, "lapel", "satin", lift=0.0010 * s)
    c.add(lapels, "copy of the jacket's own facing, with its weights")
    b = K.Make("lapel_edge", A, "cord", "satin")
    for loop in F.boundary_loops(lapels):
        pts, wts = F.edge_points(w, lapels, loop)
        if len(pts) > 24:
            b.rope(pts, 0.0019 * s, "lapel", closed=True, weights=wts, sides=5, kind="satin")
    # ---- the shirt alone, for the scarf to lie on: it goes under the lapels
    shirt_faces = []
    parts = {len(part): set(part) for part in F.islands(suit)}
    front = min(parts, key=lambda n_: abs(n_ - 222))
    for poly in suit.data.polygons:
        if poly.vertices[0] in parts[front]:
            shirt_faces.append(poly.index)
    shirt = cut_from(suit, shirt_faces, "shirt_only")
    verts, shell = sheet_of(w, A, "silk", top, 330, (shirt,))
    place_at = lambda x, y: K.on_sheet(verts, K.bearing(x), y)
    collar = [part for size, part in parts.items() if abs(size - 535) < 12]
    # the knot sits where the shirt collar's two points meet: its lowest fifth
    knot_z = sorted((world @ suit.data.vertices[i].co).z for i in collar[0])[len(collar[0]) // 5] if collar else neck - 0.02 * s
    y0 = (top - knot_z) / s * 1000
    end = (top - min((world @ suit.data.vertices[i].co).z for i in parts[front])) / s * 1000 - 4
    print("SCARF", round(y0), round(end), round(knot_z, 3))

    def blade(shift, lean, y1, broad, off, u0, u1):
        rows, cols = 13, 15
        grid = []
        for r in range(rows):
            v = r / (rows - 1)
            row = []
            half = 14 + (broad - 14) * F.smoothstep(0.0, 0.42, v) - 0.86 * broad * F.smoothstep(0.42, 1.0, v)  # it follows the opening down to its point
            for k in range(cols):
                u = 2 * k / (cols - 1) - 1
                place, out = place_at(305 + shift * v + lean * v * v + u * half, y0 + 6 + (y1 - y0 - 6) * v)
                puff = 0.0115 * math.sin(math.pi * min(1.0, 0.16 + 0.80 * v)) ** 0.8 * (1 - 0.62 * u * u)
                pleat = 0.0021 * math.cos(u * math.pi * 2.6) * (1 - 0.45 * v)
                tuck = F.smoothstep(0.50, 0.92, v)  # its end goes down behind the closed lapels
                row.append(place + out * ((off + puff) * (1 - tuck) + pleat * (1 - 0.6 * tuck) - 0.001 * tuck) * s)
            grid.append(row)
        b.region = "silk"
        b.cloth(grid, lambda i, r: (u0 + (u1 - u0) * i / (cols - 1), 0.01 + 0.98 * r / (rows - 1)), kind="satin")
        return grid

    c.add(T.finish_own(b, w), "the facing's own edge, with its weights")
    b = K.Make("silk_scarf", A, "silk", "satin")
    blade(-9, -4, end + 24, 30, 0.0012, 0.0, 0.8)
    main = blade(3, 0, end + 34, 37, 0.0052, 0.0, 1.0)
    place, out = place_at(305, y0 - 2)
    m = facing(place + out * 0.004 * s, out, X)
    grid = []
    for r in range(8):  # the knot: soft, a little crooked, wider above
        v = r / 7
        row = []
        for k in range(11):
            u = 2 * k / 10 - 1
            bulge = math.sqrt(max(0.0, 1 - abs(u) ** 2.6)) * math.sin(math.pi * (0.10 + 0.80 * v)) ** 0.6
            row.append(m @ Vector((u * (0.0275 - 0.0080 * v) * s, -(0.0215 * bulge - 0.004) * s, (0.0175 - 0.040 * v + 0.0030 * u) * s)))
        grid.append(row)
    b.region = "knot"
    b.cloth(grid, lambda i, r: (i / 10, r / 7), kind="satin")
    pin = main[3][7]
    out = place_at(305, y0 + 40)[1]
    b.begin(place)
    b.use("gold", "gem")
    b.ball(facing(pin + out * 0.0010, out) @ scale3(1.0, 0.6, 1.0), 0.0052 * s, b.mat, 9, 5)
    b.use("stone", "gem")
    b.ball(facing(pin + out * 0.0034, out), 0.0030 * s, b.mat, 7, 5)
    b.end()
    b.kind = "satin"
    c.add(P.finish_skinned(b, w, shell, smooth=2, limit=LAPELS), "surface under it, neck and arms limited")
    import bpy

    bpy.data.objects.remove(shirt)
    # ---- the toggles at the waist
    verts, shell = sheet_of(w, A, "silk", top, 420, (suit,))
    b = K.Make("jacket_cords", A, "cord", "satin")
    buttons = [part for part in F.islands(suit) if len(part) == 213 and abs(sum((world @ suit.data.vertices[i].co).x for i in part)) / len(part) < 0.05]
    if buttons:
        spot = sum((world @ suit.data.vertices[i].co for i in buttons[0]), Vector()) / len(buttons[0])
    else:
        spot = Vector((-0.011, -0.152, 1.034)) * s
    deg = math.degrees(math.atan2(spot.x, -(spot.y - w.axis(spot.z).y)))
    y = (top - spot.z) / s * 1000
    for dy in (0, -52):
        place, out = K.on_sheet(verts, deg, y + dy)
        frog(b, place + out * 0.0022, out, X, 0.036 * s, "cord")
    b.kind = "cloth"
    b.region = "linen"
    pocket = []
    for faces in uv_panels(suit):  # the breast pocket's welt: the widest small panel on his left breast
        if 6 <= len(faces) <= 60:
            spots = [world @ suit.data.vertices[i].co for f in faces for i in suit.data.polygons[f].vertices]
            low, tall = min(p.z for p in spots), max(p.z for p in spots)
            if min(p.x for p in spots) > 0.03 * s and max(p.x for p in spots) < 0.18 * s and low > P.waist(w, rest=True) + 0.04 * s and tall < neck - 0.10 * s:
                x0, x1 = min(p.x for p in spots), max(p.x for p in spots)
                edge = lambda near: max((p for p in spots if abs(p.x - near) < 0.3 * (x1 - x0)), key=lambda p: p.z)
                pocket.append((x1 - x0, edge(x0), edge(x1)))
    if pocket:  # one soft puff of linen in the pocket's own plane, moved as one
        _, p0, p1 = max(pocket, key=lambda item: item[0])
        mid = (p0 + p1) / 2
        hits = [shell.cast(Vector((mid.x + dx * s, -0.4, mid.z + dz * s)), Vector((mid.x + dx * s, 0.05, mid.z + dz * s)), 0.45) for dx in (-0.02, 0.0, 0.02) for dz in (-0.004, 0.010, 0.022)]
        hits = [h for h in hits if h]
        out = sum((h[1] for h in hits), Vector()).normalized()
        m = facing(Vector((mid.x, min([mid.y] + [h[0].y for h in hits]), mid.z)), out, (p1 - p0).normalized())
        broad = (p1 - p0).length * 0.40
        rows = []
        for r, (up_, puff) in enumerate(((-0.004, 0.0010), (0.004, 0.0052), (0.45, 0.0084), (0.80, 0.0076), (0.97, 0.0048), (0.93, 0.0006))):
            row = []
            for i in range(19):
                u = 2 * i / 18 - 1
                tall = (0.0215 + 0.0030 * math.cos(u * 4.4 + 0.5)) * s * max(0.0, 1 - abs(u) ** 3.2) ** 0.5
                z = up_ * s if r < 2 else tall * up_
                row.append(m @ Vector((u * broad * (1.0 + 0.10 * min(1.0, max(0.0, z / (0.02 * s)))), -(puff * (1 - 0.55 * u * u) + (0.0012 * math.cos(u * 8.0 + 0.9 * r) if r else 0.0)) * s, z)))
            rows.append(row)
        b.begin(mid)
        b.cloth(rows[::-1], lambda i, r: (0.1 + 0.8 * i / 18, 0.95 - 0.16 * r), kind="cloth")
        b.end()
    c.add(P.finish_skinned(b, w, shell, limit=ARMS_LESS), "surface under it")
    # ---- cuffs: satin turned back over the sleeve, linen under it; the watch is worn over the shirt cuff, to be seen
    skin = w.shell([w.body], rest=True)
    sleeves = w.shell([w.body, suit], rest=True)
    b = K.Make("cuffs", A, "cuff", "satin")
    for side in "lr":
        t1 = CUFF
        down = K.under_side(w, c.design, side)
        b.kind = "cloth"
        K.limb_cloth(w, b, "linen", side, skin, [(t1 - 0.014, None, -0.0014), (t1 + 0.010, None, 0.0), (t1 + 0.034, None, 0.0004), (t1 + 0.040, None, 0.0), (t1 + 0.038, None, -0.0018)], count=22, lift=0.0026 * s, flat=(down, 0.0012))
        b.kind = "satin"
        K.limb_cloth(w, b, "cuff", side, sleeves, [(t1 - 0.235, None, -0.0010), (t1 - 0.232, None, 0.0024), (t1 - 0.17, None, 0.0030), (t1 - 0.12, None, 0.0030), (t1 - 0.07, None, 0.0030), (t1 - 0.022, None, 0.0028)], count=24, lift=0.0010 * s, flat=(down, 0.0016),
                     onward=((0.0085 * s, 0.0), (0.0105 * s, 0.0008), (0.0095 * s, 0.0020)), uv=lambda i, r: (i / 24, (0.0, 0.05, 0.28, 0.48, 0.68, 0.88, 0.96, 0.99, 1.0)[r]))
    c.add(T.finish_own(b, w), "bones: the forearm's own")
    F.drop(suit, lambda i, p: beyond(i, p, CUFF - 0.17))  # no velvet runs on under the turned cuff: where the arm twists it came through
    w.forget(suit)
    # ---- gold: a watch on his left wrist, a signet ring on the right hand
    b = K.Make("watch_and_ring", A, "gold", "gem")
    here, along = P.limb_at(marks["l"], 1.955)
    ring = P.limb_ring(P.limb_shell(w, "l"), here, along, 16, None, 0.0012)
    u, v = P.limb_frame(along)
    up = -v if v.z < 0 else v
    across = up.cross(along).normalized()
    b.begin(bones={"lowerarm_l": 1.0})
    dress_watch(b, frame(here, along, across, up), max(abs((p - here).dot(across)) for p in ring), max(abs((p - here).dot(up)) for p in ring), s)
    b.end()
    a0, a1 = w.joint("ring_01_r", rest=True), w.joint("ring_02_r", rest=True)
    b.begin(bones={"ring_01_r": 1.0})
    signet(b, w, a0.lerp(a1, 0.52), (a1 - a0).normalized(), Z, s)
    b.end()
    c.add(T.finish_own(b, w), "bones: lowerarm_l, ring_01_r")
    c.bake = 0.6


# ------------------------------------------------------------------ 强哥: 「Out-RAM-an」
def lamp(atlas, name, region_image=True):
    """A material the game drives (its name starts with `outfit_light`): white in the picture, the colour comes from the client."""
    import os

    import bpy

    mat = bpy.data.materials.new(f"outfit_light_{name}")
    mat.use_nodes = True
    mat.use_backface_culling = False
    tree = mat.node_tree
    shader = tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = 0.35
    image = tree.nodes.new("ShaderNodeTexImage")
    image.image = bpy.data.images.load(os.path.join(K.ATLASES, f"{atlas.name if region_image else 'halo'}.png"), check_existing=True)
    if region_image:
        # every lamp a hair darker than the last: the optimiser merges materials that differ in nothing but their name
        shader.inputs["Base Color"].default_value = (0.10, 0.10, 0.11 + 0.004 * (int(name) if name.isdigit() else 0), 1.0)
        tree.links.new(image.outputs["Color"], shader.inputs["Emission Color"])
        shader.inputs["Emission Strength"].default_value = 1.0
    else:  # the glow on the wool: its picture is only an alpha
        tree.links.new(image.outputs["Color"], shader.inputs["Base Color"])
        tree.links.new(image.outputs["Alpha"], shader.inputs["Alpha"])
        shader.inputs["Emission Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        shader.inputs["Emission Strength"].default_value = 1.0
    return mat


def memory(b, m, length, height, region="small", chips=0, thick=0.0020, back="back"):
    """A memory module as anyone knows one: board, chips, gold fingers, the notch cut out of its lower edge. Long side along
    X, chips facing -Y. `chips`: that many stand out of the board; else they are only painted."""
    xs = (-length / 2, -length * 0.085, -length * 0.045, length / 2)
    zs = (height / 2, -height * 0.30, -height / 2)
    u = lambda x: x / length + 0.5
    v = lambda z: 0.5 - z / height
    for y, turn_, picture in ((-thick / 2, False, region), (thick / 2, True, back)):
        b.region = picture
        order = xs[::-1] if turn_ else xs
        b.cloth([[m @ Vector((x, y, z)) for x in order] for z in zs], lambda i, r: (u(order[i]) if not turn_ else 1 - u(order[i]), v(zs[r])), smooth=False, kind="board", skip=lambda i, r: r == 1 and i == 1)
    rim = [(xs[0], zs[0]), (xs[3], zs[0]), (xs[3], zs[2]), (xs[2], zs[2]), (xs[2], zs[1]), (xs[1], zs[1]), (xs[1], zs[2]), (xs[0], zs[2])]
    b.region = region
    b.cloth([[m @ Vector((x, -thick / 2, z)) for x, z in rim], [m @ Vector((x, thick / 2, z)) for x, z in rim]], lambda i, r: (0.01, 0.06 + 0.03 * r), closed=True, smooth=False, kind="board")
    if chips:
        step = (length - 0.006 * length / 0.138) / chips
        b.region = "chip"
        for i in range(chips):
            x = -length / 2 + 0.003 * length / 0.138 + step * (i + 0.5)
            b.box(m @ move(x, -(thick / 2 + 0.0011), height * 0.10), (step * 0.80, 0.0024, height * 0.44), b.atlas.mat("board"))


def mine(obj):
    """Marks a piece as one that its wearer does not see from his own seat (the optimiser gives it a mesh of its own)."""
    layer = obj.data.attributes.get("_OWN") or obj.data.attributes.new("_OWN", "FLOAT", "POINT")
    for item in layer.data:
        item.value = 1.0
    return obj


def outram4(c):
    """强哥 as Out-RAM-an, every memory module of the building on him: his jumper with ribbed neck and cuffs; a webbing
    bandolier from the left shoulder to the right hip full of small modules under elastic; a chest strap that holds one big
    module by two clips, its light bar lit (`outfit_light_*`, driven by the game); three in a pocket on the right thigh,
    three in the band of his cap."""
    import random

    w = c.w
    s = P.size_of(w)
    A = K.Atlas("ram")
    surfaces(c, A, "cloth", "steel", "board")
    dice = random.Random(12)
    jumper = w.part("top")
    neck = w.joint("neck_01", rest=True).z
    top = neck + 0.030 * s
    marks = {side: P.limb_points(w, side) for side in "lr"}
    shoulder = abs(w.joint("upperarm_l", rest=True).x)
    shoes = w.part("shoes")  # their shafts end under the trouser legs
    shaft = w.joint("foot_l", rest=True).z + 0.030 * s
    F.drop(shoes, lambda i, p: p.z > shaft)
    w.forget(shoes)
    c.edited.append(shoes)
    from cloth import settled_top, settled_trousers

    settled_trousers(c, w.part("bottom"), grow=0.06, bend=2.2, mass=0.34, keep=0.6)  # work trousers: few folds, and stiff
    trousers = w.part("bottom")  # their waistband goes under the jumper and bends with it: it came through at the back
    K.slip_in(c, trousers, inset=0.006, reach=0.05, over=jumper, fade=(0.010, 0.050), above=w.joint("thigh_l", rest=True).z)
    c.edited.append(trousers)
    w.forget(trousers)
    settled_top(c, jumper, "long", over=(trousers,), grow=0.05, ease=0.004, bend=2.4, mass=0.36, keep=0.6, front=1.0, still=0.08, cuffs=False)  # wool, with the strap over its chest
    # ---- the jumper's ribs: the neck's are the tailor's ("hems"), the cuffs have a band of their own
    shell = w.shell([jumper], rest=True)
    b = K.Make("jumper_ribs", A, "rib")
    for loop in F.boundary_loops(jumper):
        pts, _ = F.edge_points(w, jumper, loop)
        middle = sum(pts, Vector()) / len(pts)
        if len(pts) < 10 or abs(middle.x) < shoulder:
            continue
        pts = resample(pts, 44, closed=True)
        side = "l" if middle.x > 0 else "r"
        along = P.limb_at(marks[side], 1.9)[1].normalized()
        outs = [(p - middle - along * (p - middle).dot(along)).normalized() for p in pts]
        # the open edge lies inside the sleeve, which is turned in: the band goes on to where the sleeve really ends
        tip = max((jumper.matrix_world @ u.co - middle).dot(along) for u in jumper.data.vertices if (jumper.matrix_world @ u.co - middle).length < 0.07 * s)
        pts = [p + along * (tip - (p - middle).dot(along)) for p in pts]
        print("CUFF", side, "turned in", round(1000 * tip, 1), "mm")
        edge_band(b, shell, pts, [along] * len(pts), outs, "rib", ((0.050, 0.0003), (0.046, 0.0018), (0.032, 0.0024), (0.022, 0.0028), (0.015, 0.0030), (0.009, 0.0030), (0.004, 0.0026), (0.001, 0.0030), (0.002, -0.0010)))
    c.add(P.finish_skinned(b, w, shell, smooth=1), "surface under it")
    verts, body = sheet_of(w, A, "web", top, 420, (jumper,))
    y_c = 142.0
    b = K.Make("bandolier", A, "web")
    # ---- the bandolier
    trunk = P.trunk_shell(w)
    high = Vector((w.joint("clavicle_l").x + 0.085 * s, 0, w.joint("clavicle_l").z + 0.06 * s))
    low = Vector((w.joint("thigh_r").x - 0.085 * s, 0, w.joint("pelvis").z + 0.095 * s))
    middle = (high + low) / 2
    centre = Vector((middle.x, w.axis(middle.z).y - 0.04 * s, middle.z))
    up = (high - low).normalized()
    pts, normals = trunk.section(centre, up, Y, 72, 0.0050)
    pts = smooth_path(pts, 2)
    for _ in range(3):
        normals = [(normals[i - 1] + v * 2 + normals[(i + 1) % len(normals)]).normalized() for i, v in enumerate(normals)]
    half = 0.0225 * s
    rows = [[], [], [], []]
    for i, p in enumerate(pts):
        along = (pts[(i + 1) % len(pts)] - pts[i - 1]).normalized()
        out = (normals[i] - along * normals[i].dot(along)).normalized()
        across = along.cross(out).normalized()
        for k, (f, off) in enumerate(((-1.0, -0.0020), (-0.93, 0.0018), (0.93, 0.0018), (1.0, -0.0020))):
            rows[k].append(p + across * half * f + out * off)
    b.region = "web"
    b.cloth(rows, lambda i, k: (3.0 * i / len(pts), (0.0, 0.04, 0.96, 1.0)[k]), closed=True, kind="cloth")
    c.add(P.finish_skinned(b, w, trunk, smooth=2, limit=ARMS_LESS), "surface under it, arms limited")
    # the big module: level on the chest, as close as the straps under it allow
    over = w.shell([w.body, jumper, c.items[-1][0]], without=("upperarm", "lowerarm", "hand"), rest=True)
    wide, tall = 0.126 * s, 0.042 * s
    z_c = top - y_c / 1000 * s
    hits = {(fx, fz): over.front(fx * wide / 2, z_c + fz * tall / 2, 0.0) for fx in (-0.95, -0.5, 0.0, 0.5, 0.95) for fz in (-0.9, 0.0, 0.9)}
    rise = [h[0].y for k_, h in hits.items() if h and k_[1] > 0 and abs(k_[0]) < 0.6]
    fall = [h[0].y for k_, h in hits.items() if h and k_[1] < 0 and abs(k_[0]) < 0.6]
    slope = (min(rise) - min(fall)) / (0.9 * tall) if rise and fall else 0.0  # the chest leans back towards the neck
    out = Vector((0, -1, max(-0.12, min(0.34, slope)))).normalized()
    y = min((h[0].y + (h[0].z - z_c) * -out.z / -out.y * -1.0) for h in hits.values() if h)
    spot = Vector((0.0, y, z_c)) + out * 0.0030 * s
    m = facing(spot, out, X)
    gap = max(0.0, max((m.inverted() @ h[0]).y for k_, h in hits.items() if h and abs(k_[0]) > 0.9))
    print("BIG", [round(v, 3) for v in spot], "slope", round(slope, 2), "gap at the ends", round(gap, 4))
    # ---- the chest strap: round the ribs, and from there taut to the module's clips
    b = K.Make("chest_strap", A, "web")
    level = lambda x: y_c + 62 * math.sin(math.radians(abs(K.bearing(x)))) ** 1.4 + 26 * (abs(K.bearing(x)) / 180) ** 2
    n, leave = 44, 118.0  # it leaves the chest that far from the middle (mm on the sheet)
    clip = lambda sx, z_: m @ Vector((sx * wide * 0.455, 0.0022 * s, z_ * s))
    xs = [305 + leave + (610 - 2 * leave) * i / n for i in range(n + 1)]
    strap = [[], [], [], []]
    for k, (dy, off) in enumerate(((-15, 0.0010), (-14, 0.0036), (14, 0.0036), (15, 0.0010))):
        line = []
        for x in xs:
            place, out_ = K.on_sheet(verts, K.bearing(x if x <= 610 else x - 610), level(x if x <= 610 else x - 610) + dy)
            line.append(place + out_ * off * s)
        first, last = clip(1, -dy / 1000 * 0.86), clip(-1, -dy / 1000 * 0.86)
        strap[k] = [first, first.lerp(line[0], 0.5)] + line + [last.lerp(line[-1], 0.5), last]
    b.cloth(strap, lambda i, k: (2 * i / (n + 4), (0.0, 0.04, 0.96, 1.0)[k]), kind="cloth")
    b.region = "steel"
    c.add(P.finish_skinned(b, w, trunk, smooth=2, limit={"upperarm": 0.0, "lowerarm": 0.0, "hand": 0.0}), "surface under it, arms left out")
    for i in range(4):
        A.made[f"outfit_ram_lamp{i}"] = lamp(A, str(i))
    A.made["outfit_ram_halo"] = lamp(A, "halo", False)
    b = K.Make("big_module", A, "big", "steel")
    memory(b, m, wide, tall, "big", chips=8, thick=0.0026 * s, back="back")
    bar = [(0.0034, 0.0), (0.0034, 0.0105), (-0.0052, 0.0105), (-0.0052, 0.0)]
    z0 = tall / 2 - 0.0012 * s
    b.region = "led"
    for i in range(4):
        x0, x1 = (-0.485 + 0.97 * i / 4) * wide, (-0.485 + 0.97 * (i + 1) / 4) * wide
        cols = [x0 + (x1 - x0) * k / 3 for k in range(4)]
        b.cloth([[m @ Vector((x, y_ * s, z0 + z_ * s)) for x in cols] for y_, z_ in bar], lambda k, r: (k / 3, (0.02, 0.3, 0.5, 0.98)[r]), smooth=False, kind=f"lamp{i}")
    b.kind = "steel"
    b.region = "black"
    for sx in (-1, 1):  # the caps of the bar
        b.box(m @ move(sx * wide * 0.4925, -0.0009 * s, z0 + 0.0052 * s), (0.0030 * s, 0.0100 * s, 0.0124 * s), b.atlas.mat("steel"))
    b.region = "steel"
    for sx in (-1, 1):  # sprung steel over the board's ends, bent round its upper and lower edge
        x = sx * wide * 0.465
        prof = [(0.0040, 0.026), (-0.0030, 0.0262), (-0.0052, 0.0215), (-0.0046, 0.0), (-0.0052, -0.0215), (-0.0030, -0.0262), (0.0040, -0.026)]
        b.cloth([[m @ Vector((x - 0.0042 * s, y_ * s, z_ * s)) for y_, z_ in prof], [m @ Vector((x + 0.0042 * s, y_ * s, z_ * s)) for y_, z_ in prof]], lambda i, r: (0.1 + 0.8 * i / 6, 0.2 + 0.6 * r), smooth=False, kind="steel")
        b.box(m @ move(x, -0.0060 * s, 0), (0.0052 * s, 0.0026 * s, 0.0052 * s), b.atlas.mat("steel"))
    c.add(mine(P.finish_rigid(b, w, "spine_03")), "bone: spine_03; its wearer does not see it from his own seat")
    # the light it throws on the wool: a sheet that lies on the chest round the bar
    b = K.Make("bar_glow", A, "led", "halo")
    rows, cols = 7, 11
    y_bar = y_c - (tall / 2 + 0.004 * s) / s * 1000
    places = [[None] * cols for _ in range(rows)]
    for r in range(rows):
        for k in range(cols):
            place, o = K.on_sheet(verts, K.bearing(305 + 230 * (k / (cols - 1) - 0.5)), y_bar + 104 * (r / (rows - 1) - 0.5))
            places[r][k] = b.bm.verts.new(place + o * 0.0072 * s)
    for r in range(rows - 1):
        for k in range(cols - 1):
            face = b.bm.faces.new((places[r][k], places[r][k + 1], places[r + 1][k + 1], places[r + 1][k]))
            for loop, (i, j) in zip(face.loops, ((k, r), (k + 1, r), (k + 1, r + 1), (k, r + 1))):
                loop[b.uv].uv = (i / (cols - 1), 1 - j / (rows - 1))
            b.straight = True
            b._paint([face], A.mat("halo"), True)
            b.straight = False
    c.add(mine(P.finish_skinned(b, w, body, smooth=2, limit=ARMS_LESS)), "surface under it; not in the wearer's own view")
    # ---- the small ones
    b = K.Make("small_modules", A, "small", "steel")

    def loaded(place, out, across, tilt=0.0, slip=0.0, size=1.0):
        """One module under its elastic: `across` its long side."""
        mm_ = facing(place + out * 0.0046 * s, out, across)
        across = (mm_.to_3x3() @ X).normalized()
        from mathutils import Matrix

        mm_ = mm_ @ Matrix.Rotation(tilt, 4, "Y")
        b.begin(place)
        memory(b, mm_ @ move(slip, 0, 0), 0.064 * s * size, 0.0275 * s * size, "small", thick=0.0024 * s)
        b.region = "elastic"
        band_ = [(0.0045, -0.0165), (-0.0022, -0.0162), (-0.0030, 0.0), (-0.0022, 0.0162), (0.0045, 0.0165)]
        b.cloth([[mm_ @ Vector((-0.0165 * s, y_ * s, z_ * s)) for y_, z_ in band_], [mm_ @ Vector((-0.0065 * s, y_ * s, z_ * s)) for y_, z_ in band_]], lambda i, r: (i / 4 * 0.14, 0.05 + 0.9 * r), smooth=False, kind="cloth")
        b.end()

    ring = [0.0]
    for p, q in zip(pts, pts[1:] + pts[:1]):
        ring.append(ring[-1] + (q - p).length)
    start = max(range(len(pts)), key=lambda i: pts[i].z)  # on top of the shoulder
    ahead = 1 if pts[(start + 6) % len(pts)].y < pts[start - 6].y else -1
    count, made = int(ring[-1] / (0.0305 * s)), 0
    for k in range(count):
        d = (ring[start] + ahead * (0.055 * s + 0.0305 * s * k)) % ring[-1]
        j = max(i for i in range(len(pts)) if ring[i] <= d)
        g = (d - ring[j]) / max(1e-9, ring[j + 1] - ring[j])
        p = pts[j].lerp(pts[(j + 1) % len(pts)], g)
        out = normals[j].lerp(normals[(j + 1) % len(pts)], g).normalized()
        along = (pts[(j + 1) % len(pts)] - pts[j]).normalized() * ahead
        out = (out - along * out.dot(along)).normalized()
        if abs(p.x) < wide / 2 + 0.018 * s and abs(p.z - z_c - 0.006 * s) < tall / 2 + 0.020 * s and p.y < 0:
            continue  # the big one lies there
        if p.z < low.z + 0.012 * s:
            continue  # he sits on that part
        across = along.cross(out)
        if (facing(p, out, across).to_3x3() @ Z).dot(along) > 0:
            across = -across  # contacts down the strap
        loaded(p, out, across, tilt=(dice.random() - 0.5) * 0.16, slip=(0.004 + 0.008 * dice.random()) * s)
        made += 1
    print("SMALL", made)
    c.add(P.finish_skinned(b, w, trunk, smooth=0, limit=ARMS_LESS), "surface under each (anchored)")
    # ---- in the band of his cap
    skull = K.Skull(w, ("hair", "headwear"))
    b = K.Make("cap_modules", A, "elastic", "cloth")
    level = lambda yaw: 15.5 + 7.5 * math.cos(math.radians(yaw))
    m_ = 48
    reach = {k: [max(skull.radius(360 * i / m_, level(360 * i / m_) + dp, share=0.8, spread=4.0) for dp in (-2, 2)) for i in range(m_)] for k in (0,)}[0]
    for _ in range(3):
        reach = [max(reach[i], (reach[i - 1] + reach[(i + 1) % m_]) / 2) for i in range(m_)]
    band_rows = []
    for dp, off in ((-4.6, 0.0004), (-4.0, 0.0030), (4.0, 0.0030), (4.6, 0.0004)):
        band_rows.append([skull.centre + skull.way(360 * i / m_, level(360 * i / m_) + dp) * (reach[i] + off * s) for i in range(m_)])
    b.cloth(band_rows, lambda i, r: (i / m_ * 2.2, (0.95, 0.85, 0.15, 0.05)[r]), closed=True, kind="cloth")
    b.kind = "steel"

    def tucked(yaw, pitch, lean, lift, size=1.0):
        from mathutils import Matrix

        i = round((yaw % 360) / 360 * m_) % m_
        d = skull.way(yaw, pitch)
        place = skull.centre + d * (reach[i] + lift * s)
        out = (d - (skull.turn @ Z) * d.dot(skull.turn @ Z) * 0.6).normalized()
        up_ = (skull.turn @ Z - out * out.dot(skull.turn @ Z)).normalized()
        mm_ = facing(place, out, up_) @ Matrix.Rotation(lean, 4, "Y")
        sunk = 0.0  # how deep the board's back lies in the cap, over the whole board
        for fx in (-0.5, -0.25, 0.0, 0.25, 0.5):
            for fz in (-0.5, 0.0, 0.5):
                p = mm_ @ Vector((fx * 0.060 * s * size, 0.0011 * s, fz * 0.026 * s * size))
                hit = skull.shell.cast(p + out * 0.12, p - out * 0.02, 0.14)
                if hit:
                    sunk = max(sunk, (hit[0] - p).dot(out))
        mm_ = move(*(out * (sunk + 0.0006 * s))) @ mm_
        memory(b, mm_, 0.060 * s * size, 0.026 * s * size, "small", thick=0.0022 * s)
        b.region = "elastic"  # the band runs on over the board
        x_ = -0.0125 * s * size
        over_ = [(sunk / s + 0.012, -0.0245), (0.0050, -0.0190), (-0.0024, -0.0142), (-0.0030, 0.0), (-0.0024, 0.0142), (0.0050, 0.0190), (sunk / s + 0.012, 0.0245)]
        flip = 1 if (mm_.to_3x3() @ X).dot(skull.turn @ Z) > 0 else -1
        b.cloth([[mm_ @ Vector((x_ * flip + e * 0.0058 * s, y_ * s, z_ * s)) for y_, z_ in over_] for e in (-1, 1)], lambda i, r: (i / 6 * 0.2, 0.05 + 0.9 * r), kind="cloth")
        b.kind = "steel"

    for yaw, lean in ((33, 0.10), (56, -0.06), (-38, -0.12)):
        tucked(yaw, level(yaw) + 7.0, lean, 0.0010)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated: a pocket on the right thigh with three more
    c.seated()
    lap = w.shell([w.body, w.part("bottom")], without=("lowerarm", "hand", "upperarm"))
    hip, knee = w.joint("thigh_r"), w.joint("calf_r")
    along = (knee - hip).normalized()
    side = along.cross(Z).normalized()
    if side.x > 0:
        side = -side  # outwards, his right
    b = K.Make("thigh_pocket", A, "web")
    on_lap = lambda t, off: lap.cast(hip.lerp(knee, t) + side * off * s + Z * 0.3, hip.lerp(knee, t) + side * off * s - Z * 0.05, 0.4)
    grid = []
    for r in range(5):
        row = []
        for k in range(7):
            hit = on_lap(0.40 + 0.24 * r / 4, 0.012 + 0.092 * (k / 6 - 0.5))
            p, o = hit if hit else (hip.lerp(knee, 0.5) + Z * 0.08, Z)
            edge = r in (0, 4) or k in (0, 6)
            row.append(p + o * (0.0030 if edge and r else 0.0085) * s)
        grid.append(row)
    b.begin(bones={"thigh_r": 1.0})
    b.cloth(grid, lambda i, r: (0.22 * i / 6, 0.02 + 0.96 * r / 4), kind="cloth")
    b.kind = "steel"
    for k, (off, t, lean) in enumerate(((-0.020, 0.355, 0.05), (0.012, 0.335, -0.04), (0.043, 0.36, 0.08))):
        hits = [h for h in (on_lap(t + dt, off + do) for dt in (-0.06, 0.0, 0.06) for do in (-0.012, 0.0, 0.012)) if h]
        if hits:
            from mathutils import Matrix

            # a stiff board on soft cloth: it lies on the highest folds under it, level with their mean
            o = sum((h[1] for h in hits), Vector()).normalized()
            p = on_lap(t, off)[0] if on_lap(t, off) else hits[0][0]
            p = p + o * max((h[0] - p).dot(o) for h in hits)
            memory(b, facing(p + o * 0.0030 * s, o, along) @ Matrix.Rotation(lean, 4, "Y"), 0.064 * s, 0.0275 * s, "small", thick=0.0024 * s)
    b.end()
    c.add(T.finish_own(b, w), "bone: thigh_r")
    c.bake = 0.6


def lapels4(c):
    """托尼's cosplay keeps the library's suit as it is, but its lapels' points stood off the chest at the notch. Within 3 cm of the
    jacket's open edge there, the cloth comes down to a thin gap over the jacket's own cloth under it (a ray straight in; the shirt
    under the opening does not count, it lies deep); the moves are smoothed, so that a lapel stays one calm surface. Nothing is added.
    (The slit on his left lapel was the picture's grey in a narrow opening of the library's cloth: tailor's "bleed" closes it.)"""
    import heapq

    from mathutils.bvhtree import BVHTree

    w = c.w
    s = P.size_of(w)
    top = w.part("top")
    world = top.matrix_world
    back = world.inverted()
    sh = w.joint("upperarm_l", rest=True)
    pts = [world @ v.co for v in top.data.vertices]
    faces = [tuple(p.vertices) for p in top.data.polygons]
    near = [[] for _ in pts]
    for e in top.data.edges:
        a, b = e.vertices
        near[a].append(b)
        near[b].append(a)
    island = {}
    for k, part in enumerate(F.islands(top)):
        for v in part:
            island[v] = k
    reach = 0.03 * s
    dist = {i: 0.0 for loop in F.boundary_loops(top) for i in loop}
    heap = [(0.0, i) for i in dist]
    while heap:  # how far along the cloth from an open edge
        d, i = heapq.heappop(heap)
        if d > dist[i]:
            continue
        for j in near[i]:
            far = d + (pts[i] - pts[j]).length
            if far <= reach and far < dist.get(j, 9.0):
                dist[j] = far
                heapq.heappush(heap, (far, j))
    low, high = sh.z - 0.08 * s, sh.z + 0.06 * s
    under = BVHTree.FromPolygons(pts, faces)
    gap = 0.0025 * s
    room, moves = {}, {}
    for i, d in dist.items():
        p = pts[i]
        middle = w.axis(p.z)
        if not (p.y < middle.y - 0.03 * s and 0.03 * s < abs(p.x) < 0.17 * s and low < p.z < high):
            continue
        best = None
        normal = (world.to_3x3() @ top.data.vertices[i].normal).normalized()
        for way in (Vector((middle.x - p.x, middle.y - p.y, 0.0)).normalized(), -normal, normal):  # straight in, or through its own face
            if way.dot(Vector((middle.x - p.x, middle.y - p.y, 0.0))) <= 0.0:
                continue
            hit = under.ray_cast(p + way * 0.0008 * s, way, 0.03 * s)
            if hit[0] is not None and island[faces[hit[2]][0]] == island[i] and (best is None or hit[3] < best[1]):
                best = (way, hit[3])
        if best is None:
            continue
        inward, hit = best[0], (None, None, None, best[1])
        room[i] = hit[3] + 0.0008 * s - 0.0012 * s
        if room[i] + 0.0012 * s > gap:
            moves[i] = inward * (room[i] + 0.0012 * s - gap) * F.smoothstep(reach, 0.008 * s, d) * F.smoothstep(low, low + 0.03 * s, p.z)
    for _ in range(3):
        moves = {i: m * 0.5 + sum((moves.get(j, Vector()) for j in near[i]), Vector()) * (0.5 / max(1, len(near[i]))) for i, m in moves.items()}
    print("LAPELS most", sorted(((round(m.length * 1000, 1), [round(x, 3) for x in pts[i]]) for i, m in moves.items()), reverse=True)[:6])
    most = 0.0
    for i, m in moves.items():
        if m.length > max(0.0, room[i]):
            m = m.normalized() * max(0.0, room[i])
        top.data.vertices[i].co = back @ (pts[i] + m)
        most = max(most, m.length)
    top.data.update()
    # in his seat the arms come forward for the cards, and the points went with them (a fifth of their weight was the upper arm's):
    # the front of the chest under the collar, lapels and the cloth under them alike, follows the spine
    groups = {g.name: g for g in top.vertex_groups}
    spine = groups.get("spine_03") or top.vertex_groups.new(name="spine_03")
    moved = 0
    for v in top.data.vertices:
        p = pts[v.index]
        middle = w.axis(p.z)
        k = F.smoothstep(0.15 * s, 0.09 * s, abs(p.x)) * F.smoothstep(sh.z - 0.12 * s, sh.z - 0.08 * s, p.z) * F.smoothstep(middle.y - 0.01 * s, middle.y - 0.05 * s, p.y)
        if k <= 0.0:
            continue
        side = "l" if p.x > 0 else "r"
        freed = 0.0
        for name, share in ((f"upperarm_{side}", 0.85), (f"clavicle_{side}", 0.5)):
            g = groups.get(name)
            if g is None:
                continue
            try:
                had = g.weight(v.index)
            except RuntimeError:
                continue
            g.add([v.index], had * (1 - share * k), "REPLACE")
            freed += had * share * k
        if freed > 0.0:
            try:
                base = spine.weight(v.index)
            except RuntimeError:
                base = 0.0
            spine.add([v.index], base + freed, "REPLACE")
            moved += 1
    print("LAPELS weights to the spine at", moved, "points")
    print("LAPELS pressed", sum(1 for m in moves.values() if m.length > 0.0005), "points, most", round(most * 1000, 1), "mm; left",
          sorted(((round(m.length * 1000, 1), [round(x, 3) for x in pts[i]]) for i, m in moves.items() if pts[i].x > 0), reverse=True)[:8])
    w.forget(top)
    c.edited.append(top)


RECIPES = {f.__name__: f for f in (biker4, twenty4, cellar4, outram4, lapels4)}
