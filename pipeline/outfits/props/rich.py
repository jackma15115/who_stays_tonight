"""The men's socialite sets of pass 4 beside 老周's (suits.py): 托尼, 阿杰, 强哥. Three kinds of rich: more client than the client, the
day the bell was rung, the day the compensation came. Names, jokes and pieces come from the table in docs/redesign/outfits.md.

Recipes for try_on.py.
"""
import math

from mathutils import Matrix, Vector

import fit as F
import kit as K
import pieces as P
from cave import slab
from props_lib import X, Y, Z, facing, frame, move, resample, scale3, smooth_path
from stone import surfaces
from suits import ARMS_LESS, LAPELS, cut_from, dress_watch, sheet_of, signet, uv_panels

TAU = 2 * math.pi
T = None  # try_on.py itself, set by it


# ------------------------------------------------------------------ jackets of the library
class Jacket:
    """A suit of the library with what every one of these sets asks of it."""

    def __init__(self, c, A, cuff=1.88):
        self.c, self.A, self.w = c, A, c.w
        w = self.w
        self.s = P.size_of(w)
        self.suit = w.part("top")
        self.world = self.suit.matrix_world
        self.neck = w.joint("neck_01", rest=True).z
        self.top = self.neck + 0.030 * self.s
        self.cuff = cuff
        self.marks = {side: P.limb_points(w, side) for side in "lr"}
        self.line = {side: [(t / 40, P.limb_at(self.marks[side], t / 40)[0]) for t in range(56, 90)] for side in "lr"}
        self.shorten(cuff)
        c.edited.append(self.suit)
        self.parts = [list(part) for part in F.islands(self.suit)]
        self.high = max((self.world @ v.co).z for v in self.suit.data.vertices)
        self.end = None

    def shorten(self, to):
        """No cloth of the sleeves beyond `to` along the arm (1 the elbow, 2 the wrist)."""
        elbow = abs(self.w.joint("lowerarm_l", rest=True).x)

        def beyond(_, p):
            if abs(p.x) < elbow:
                return False
            return min(self.line["l" if p.x > 0 else "r"], key=lambda e: (e[1] - p).length_squared)[0] > to

        F.drop(self.suit, beyond)
        self.w.forget(self.suit)

    def island(self, size, slack=14):
        """The vertices of the part of that size (pipeline/assets/garment_parts.json counts them)."""
        best = min(self.parts, key=lambda part: abs(len(part) - size))
        return best if abs(len(best) - size) <= slack else []

    def spots(self, part):
        return [self.world @ self.suit.data.vertices[i].co for i in part]

    def faces_of(self, part):
        inside = set(part)
        return [poly.index for poly in self.suit.data.polygons if poly.vertices[0] in inside]

    def satin_lapels(self, region="lapel", least=150, share=0.035, reach=0.12, shirt=(), cord=0.0019, cord_kind="satin", cord_region=None):
        """The jacket's own facing in satin, with a corded edge (`cord` thick; of "cloth" it does not glitter from afar). `shirt`: the faces that are no part of the jacket."""
        shirt = set(shirt)
        c, w, s, suit = self.c, self.w, self.s, self.suit
        own = w.shell([suit], rest=True)
        chosen = []
        for faces in uv_panels(suit):
            if faces[0] in shirt:
                continue
            spots = [self.world @ suit.data.vertices[i].co for f in faces for i in suit.data.polygons[f].vertices]
            low, tall = min(p.z for p in spots), max(p.z for p in spots)
            if len(faces) > 60:
                print("PANEL", len(faces), "low", round(low, 3), "tall", round(tall, 3), "x", round(min(p.x for p in spots), 3), round(max(p.x for p in spots), 3), "front", round(min(p.y for p in spots), 3))
            if len(faces) > least and low > P.waist(w, rest=True) - 0.03 and tall > self.high - share * s and min(p.y for p in spots) < -reach * s:
                chosen += faces
        turnm = self.world.to_3x3()
        seen = []
        for f in chosen:  # what lies inside the jacket is left out
            poly = suit.data.polygons[f]
            p, o = self.world @ poly.center, (turnm @ poly.normal).normalized()
            if own.cast(p + o * 0.0015, p + o * 0.035, 0.0335) is None:
                seen.append(f)
        at = {}
        for f in chosen:
            for v in suit.data.polygons[f].vertices:
                at.setdefault(v, []).append(f)
        for _ in range(2):  # one lapel goes on under the other: no ragged end where they cross
            seen = sorted({g for f in seen for v in suit.data.polygons[f].vertices for g in at[v]})
        print("LAPEL", len(chosen), len(seen))
        lapels = cut_from(suit, seen, "satin_lapels", self.A, region, "satin", lift=0.0010 * s)
        c.add(lapels, "copy of the jacket's own facing, with its weights")
        b = K.Make("lapel_edge", self.A, "cord", cord_kind)
        for loop in F.boundary_loops(lapels):
            pts, wts = F.edge_points(w, lapels, loop)
            if len(pts) > 24:
                b.rope(pts, cord * s, cord_region or region, closed=True, weights=wts, sides=5, kind=cord_kind)
        c.add(T.finish_own(b, w), "the facing's own edge, with its weights")
        return lapels

    def pocket(self):
        """The breast pocket's welt: (its middle, the way it runs, its width)."""
        found = []
        for faces in uv_panels(self.suit):
            if 6 <= len(faces) <= 60:
                spots = [self.world @ self.suit.data.vertices[i].co for f in faces for i in self.suit.data.polygons[f].vertices]
                low, tall = min(p.z for p in spots), max(p.z for p in spots)
                if min(p.x for p in spots) > 0.03 * self.s and max(p.x for p in spots) < 0.18 * self.s and low > P.waist(self.w, rest=True) + 0.04 * self.s and tall < self.neck - 0.10 * self.s:
                    x0, x1 = min(p.x for p in spots), max(p.x for p in spots)
                    edge = lambda near: max((p for p in spots if abs(p.x - near) < 0.3 * (x1 - x0)), key=lambda p: p.z)
                    found.append((x1 - x0, edge(x0), edge(x1)))
        if not found:
            return None
        _, p0, p1 = max(found, key=lambda item: item[0])
        return (p0 + p1) / 2, (p1 - p0).normalized(), (p1 - p0).length

    def empty_pocket(self, mid, wide):
        """The library's own square, a dark scrap that stands up behind the welt, taken away."""
        s = self.s
        mesh, scrap = self.suit.data, []
        for faces in uv_panels(self.suit):
            spots = [self.world @ mesh.vertices[i].co for f in faces for i in mesh.polygons[f].vertices]
            if len(faces) < 60 and min(p.x for p in spots) > mid.x - wide * 0.7 and max(p.x for p in spots) < mid.x + wide * 0.7 and min(p.z for p in spots) > mid.z - 0.05 * s and max(p.z for p in spots) < mid.z + 0.07 * s:
                print("SCRAP", len(faces), "z", round(min(p.z for p in spots) - mid.z, 4), round(max(p.z for p in spots) - mid.z, 4))
                if max(p.z for p in spots) > mid.z + 0.010 * s:
                    scrap += faces
        if scrap:
            import bmesh

            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in set(scrap)], context="FACES")
            bm.to_mesh(mesh)
            bm.free()
            self.w.forget(self.suit)

    def square(self, b, shell, region, kind="cloth", peaks=((-0.40, 0.027, 0.66), (0.38, 0.034, 0.68))):
        """A folded square in the breast pocket: three points that stand up behind each other, thick at the root."""
        found = self.pocket()
        if not found:
            print("NO POCKET")
            return
        s = self.s
        mid, along, wide = found
        self.empty_pocket(mid, wide)
        hits = [shell.cast(Vector((mid.x + dx * s, -0.4, mid.z + dz * s)), Vector((mid.x + dx * s, 0.05, mid.z + dz * s)), 0.45) for dx in (-0.02, 0.0, 0.02) for dz in (-0.004, 0.010, 0.022)]
        hits = [h for h in hits if h]
        out = sum((h[1] for h in hits), Vector()).normalized()
        m = facing(Vector((mid.x, min([mid.y] + [h[0].y for h in hits]), mid.z)), out, along)
        half = wide * 0.52
        b.begin(mid)
        b.region = region
        for k, (at, tall, share) in enumerate(peaks):
            rows = []
            back = 0.0030 * (1 - k * 0.5) * s
            for r, v in enumerate((-0.18, 0.0, 0.35, 0.7, 1.0)):
                row = []
                for i in range(9):
                    u = 2 * i / 8 - 1
                    spread = half * share * (1 - 0.93 * max(0.0, v) ** 1.7)
                    x = at * half * (1 + 0.10 * max(0.0, v)) + u * spread
                    fold = 0.0052 * (1 - abs(u)) * (1 - 0.45 * max(0.0, v)) + 0.0008 * math.cos(u * 9)
                    row.append(m @ Vector((x, -(back + fold * s + 0.0006), v * tall * s)))
                rows.append(row)
            b.cloth(rows[::-1], lambda i, r: ((k + 0.1 + 0.8 * i / 8) / len(peaks), 0.05 + 0.2 * r), kind=kind)
        b.end()

    def cuffs(self, region="linen", long_=0.022):
        """Shirt cuffs that show under the sleeves."""
        w, s = self.w, self.s
        skin = w.shell([w.body], rest=True)
        b = K.Make("shirt_cuffs", self.A, region, "cloth")
        for side in "lr":
            t1 = self.cuff
            down = K.under_side(w, self.c.design, side)
            K.limb_cloth(w, b, region, side, skin, [(t1 - 0.05, None, 0.0004), (t1 + 0.010, None, 0.0008), (t1 + long_ * 1.6, None, 0.0008), (t1 + long_ * 1.9, None, 0.0), (t1 + long_ * 1.8, None, -0.0018)], count=22, lift=0.0026 * s, flat=(down, 0.0012))
        self.c.add(T.finish_own(b, w), "bones: the forearm's own")

    def gold(self, at=1.955, watch=1.0, ring=True, name="watch_and_ring", loose=0.0, strap="strap", case="gold"):
        """A gold watch on his left wrist (`watch` its size, `loose` metres too wide), a signet ring on the right hand."""
        w, s = self.w, self.s
        b = K.Make(name, self.A, "gold", "gem")
        here, along = P.limb_at(self.marks["l"], at)
        round_ = P.limb_ring(P.limb_shell(w, "l"), here, along, 16, None, 0.0012)
        _, v = P.limb_frame(along)
        up = -v if v.z < 0 else v
        across = up.cross(along).normalized()
        b.begin(bones={"lowerarm_l": 1.0})
        rx, rz = max(abs((p - here).dot(across)) for p in round_), max(abs((p - here).dot(up)) for p in round_)
        dress_watch(b, frame(here, along, across, up) @ scale3(watch, 1, 1), rx + loose, rz + loose, s * watch, strap=strap, case=case)
        b.end()
        if ring:
            a0, a1 = w.joint("ring_01_r", rest=True), w.joint("ring_02_r", rest=True)
            b.begin(bones={"ring_01_r": 1.0})
            signet(b, w, a0.lerp(a1, 0.52), (a1 - a0).normalized(), Z, s)
            b.end()
        self.c.add(T.finish_own(b, w), "bones: lowerarm_l, ring_01_r")


def white_trainers(c, A, region="trainer"):
    """The library's trainers (`shoes05`) without their maker's marks: everything but the sock painted anew on the same layout."""
    w = c.w
    shoes = w.part("shoes")
    uv = shoes.data.uv_layers.active.data
    sock = lambda poly: all(uv[i].uv[0] > 0.74 and uv[i].uv[1] < 0.17 for i in poly.loop_indices)
    keep = [poly.index for poly in shoes.data.polygons if not sock(poly)]
    print("TRAINERS", len(keep), "of", len(shoes.data.polygons))
    c.add(cut_from(shoes, keep, "trainers", A, region, "leather"), "copy of the library's shoes, with their weights")
    if len(keep) == len(shoes.data.polygons):
        print("TRAINERS: no sock left")
    gone = set(keep)
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(shoes.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in gone], context="FACES")
    bm.to_mesh(shoes.data)
    bm.free()
    w.forget(shoes)
    c.edited.append(shoes)


# ------------------------------------------------------------------ 托尼: 「甲方买单」
def client4(c):
    """托尼, more client than the client: an ivory dinner jacket with a black satin shawl collar, a black bow tie, a pleated
    cummerbund and a pocket square in bottle green velvet, gold watch and signet ring; a gold-rimmed name plate on which his
    side of the contract has been pasted over with the other."""
    w = c.w
    A = K.Atlas("client")
    surfaces(c, A, "satin", "cloth", "gem", "leather", "velvet")
    j = Jacket(c, A)
    s = j.s
    j.satin_lapels()
    j.cuffs()
    # ---- the cummerbund, where the jacket opens above its button
    front = j.island(222)
    low = min(p.z for p in j.spots(front))
    end = (j.top - low) / s * 1000
    shirt = cut_from(j.suit, j.faces_of(front), "shirt_only")
    verts, shell = sheet_of(w, A, "sash", j.top, 330, (shirt,))
    coat = w.shell([cut_from(j.suit, [f for f in range(len(j.suit.data.polygons)) if f not in set(j.faces_of(front))], "coat_only")], rest=True)
    b = K.Make("cummerbund", A, "sash", "velvet")
    rows, cols = 16, 17
    grid = []
    y0, y1 = end - 64, end + 8
    print("CUMMERBUND", round(y0), round(y1))
    for r in range(rows):
        v = r / (rows - 1)
        row = []
        for k in range(cols):
            u = 2 * k / (cols - 1) - 1
            y = y0 + (y1 - y0) * v + 5 * u * u
            place, out = K.on_sheet(verts, K.bearing(305 + u * (36 - 14 * v)), y)
            pleat = abs(math.sin(v * math.pi * 3.5)) ** 0.6
            away = (0.0012 + 0.0034 * pleat) * s
            under = coat.cast(place + out * 0.0002, place + out * 0.04, 0.04)
            if under:  # below the coat it goes flat
                away = min(away, 0.45 * (under[0] - place).length)
            row.append(place + out * away)
        grid.append(row)
    b.cloth(grid, lambda i, r: (i / (cols - 1), 0.02 + 0.96 * r / (rows - 1)), kind="velvet")
    c.add(P.finish_skinned(b, w, shell, smooth=2, limit=LAPELS), "surface under it, neck and arms limited")
    import bpy

    for name in ("shirt_only", "coat_only"):
        bpy.data.objects.remove(bpy.data.objects[name])
    # ---- the square, the plate
    verts, shell = sheet_of(w, A, "sash", j.top, 420, (j.suit,))
    b = K.Make("square_and_plate", A, "square", "velvet")
    j.square(b, shell, "square", "velvet")
    place, out = K.on_sheet(verts, K.bearing(213), 182)
    b.begin(place)
    out = Vector((out.x * 0.8, out.y, 0.35 * out.z)).normalized()
    m = facing(place + out * 0.0055 * s, out) @ Matrix.Rotation(math.radians(-2.5), 4, "Y")
    hw, hh = 0.0325 * s, 0.0152 * s
    corner = lambda k: [(math.copysign(hw - 0.003, x) + 0.003 * math.cos(a), math.copysign(hh - 0.003, z) + 0.003 * math.sin(a)) for x, z, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for a in (math.radians(a0 + 45 * q) for q in range(3))]
    slab(b, m, corner(0), 0.0036 * s, "plate", body="gold", kind="gem", bevel=0.985)
    b.end()
    c.add(P.finish_skinned(b, w, shell, limit=ARMS_LESS), "surface under it (anchored)")
    j.gold()
    c.pale = (A, ("plate",), 0.5)
    c.bake = 0.6


# ------------------------------------------------------------------ 阿杰: 「期权兑现」
def rosette(b, m, r, folds, region, tall=0.4, inner=0.12, kind="satin", turn=0.0):
    """A ring of folded satin that opens towards the matrix's -Y: its rim runs in `folds` soft waves."""
    cols = folds * 6
    rows = []
    for v in (0.0, 0.3, 0.65, 1.0, 0.93):
        row = []
        for i in range(cols):
            a = TAU * i / cols + turn
            wave = math.cos(a * folds)
            far = r * (inner + (1 - inner) * v) * (1 + 0.10 * v * wave)
            rise = r * tall * (v ** 0.8) * (1 + 0.38 * v * wave) if v != 0.93 else r * tall * 0.55
            row.append(m @ Vector((math.cos(a) * far, -rise, math.sin(a) * far)))
        rows.append(row)
    b.region = region
    b.cloth(rows, lambda i, k: (0.02 + 0.96 * abs(((i / 6 * 0.5) % 1.0) * 2 - 1), (0.02, 0.3, 0.65, 0.98, 0.5)[k]), closed=True, kind=kind)


def ipo4(c):
    """阿杰 on the day the bell was rung: a midnight velvet dinner suit with black satin lapels, a shirt a shade cooler than white,
    the bow tie already undone round the collar; the red corsage of the guests on his lapel, and still, over everything, the
    staff card; a gold watch a size too large that has slipped down on his hand."""
    w = c.w
    A = K.Atlas("ipo")
    surfaces(c, A, "satin", "cloth", "gem", "leather", "velvet")
    j = Jacket(c, A)
    s = j.s
    front = j.island(806)
    for part in j.parts:  # the shirt's buttons lie half in the cloth
        spots = j.spots(part)
        if max(abs(p.x) for p in spots) < 0.012 * s and max(p.z for p in spots) - min(p.z for p in spots) < 0.016 * s and min(p.z for p in spots) > P.waist(w, rest=True):
            for i in part:
                j.suit.data.vertices[i].co.y -= 0.0016 * s
    j.satin_lapels(shirt=j.faces_of(front))
    j.cuffs()
    # ---- the tie, undone: two ends that come out from under the collar's points
    shirt = cut_from(j.suit, j.faces_of(front), "shirt_only")
    others = [f for f in range(len(j.suit.data.polygons)) if f not in set(j.faces_of(front))]
    coat = w.shell([cut_from(j.suit, others, "coat_only")], rest=True)
    verts, shell = sheet_of(w, A, "tie", j.top, 330, (shirt,))
    b = K.Make("tie_undone", A, "tie", "satin")
    for x0, lean, y0, y1, over in ((290, -9, 26, 176, 0.0), (321, 7, 26, 142, 0.0008)):
        grid = []
        rows, cols = 13, 7
        for r in range(rows):
            v = r / (rows - 1)
            half = 9.5 + 11.5 * F.smoothstep(0.42, 0.80, v) - 5.0 * F.smoothstep(0.86, 1.0, v)
            row = []
            for k in range(cols):
                u = 2 * k / (cols - 1) - 1
                place, out = K.on_sheet(verts, K.bearing(x0 + lean * v + 3.0 * math.sin(v * 5) + u * half), y0 + (y1 - y0) * v)
                away = (0.0030 + over + 0.0036 * (1 - u * u) * (1 - 0.5 * v) + 0.0016 * math.sin(v * 7 + u)) * s
                under = coat.cast(place + out * 0.0002, place + out * 0.04, 0.04)
                if under:
                    away = min(away, 0.5 * (under[0] - place).length)
                row.append(place + out * away)
            grid.append(row)
        b.cloth(grid, lambda i, r: (i / (cols - 1), 0.02 + 0.96 * r / (rows - 1)), kind="satin")
    c.add(P.finish_skinned(b, w, shell, smooth=2, limit=LAPELS), "surface under it, neck and arms limited")
    import bpy

    for name in ("shirt_only", "coat_only"):
        bpy.data.objects.remove(bpy.data.objects[name])
    # ---- the lanyard over the jacket, the card
    verts, shell = sheet_of(w, A, "lanyard", j.top, 430, (j.suit,))
    b = K.Make("lanyard_and_card", A, "lanyard", "cloth")
    way = K.rounded([(2, 34), (40, 14), (88, -2), (150, -4), (206, 20), (232, 74), (248, 150), (276, 222), (303, 270)], 3)
    line = []
    for x, y in way + [(610 - x, y) for x, y in way[::-1]]:
        q, o = K.on_sheet(verts, max(-179.9, min(179.9, K.bearing(x))), y)
        line.append((q + o * 0.0036 * s, o))
    pts = smooth_path([q for q, _ in line], 3, closed=False)
    even = resample(pts, 64, closed=False)
    outs = [min(line, key=lambda e: (e[0] - q).length_squared)[1] for q in even]
    grid = [[], [], []]
    for i, q in enumerate(even):
        d = (even[min(len(even) - 1, i + 1)] - even[max(0, i - 1)]).normalized()
        side = d.cross(outs[i]).normalized()
        for k, off in enumerate((-0.0062, 0.0, 0.0062)):
            grid[k].append(q + side * off * s + outs[i] * (0.0006 if k == 1 else 0.0) * s)
    b.cloth(grid, lambda i, r: (i / 63, 0.06 + 0.44 * r), kind="cloth")
    p, out = K.on_sheet(verts, 0.0, 270)
    b.begin(p)
    out = Vector((0.02, out.y, 0.30 * out.z)).normalized()
    m = facing(p + out * 0.0062 * s, out)
    b.region = "steel"
    b.box(m @ move(0, 0, -0.003 * s), (0.0150 * s, 0.0050, 0.0110 * s), A.mat("gem"))
    b.box(m @ move(0, 0, -0.0125 * s), (0.0060 * s, 0.0036, 0.0120 * s), A.mat("gem"))
    hw, hh = 0.0290 * s, 0.0410 * s
    mc = m @ move(0, 0, -0.0160 * s - hh) @ Matrix.Rotation(math.radians(2.0), 4, "Y")
    slab(b, mc, [(math.copysign(hw - 0.004, x) + 0.004 * math.cos(a), math.copysign(hh - 0.004, z) + 0.004 * math.sin(a)) for x, z, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for a in (math.radians(a0 + 45 * q) for q in range(3))], 0.0026 * s, "card", body="steel", kind="gem", bevel=0.985)
    b.end()
    # ---- the corsage on his left lapel, with its ribbon
    p, out = K.on_sheet(verts, K.bearing(392), 122)
    b.begin(p)
    m = facing(p + out * 0.0050 * s, out)
    for x, turn, long_, region in ((-0.012, 14.0, 0.070, "petal"), (0.0, -2.0, 0.104, "ribbon")):
        grid = []
        for r in range(7):
            v = r / 6
            row = []
            for k in range(3):
                u = k - 1
                q = Matrix.Rotation(math.radians(turn), 4, "Y") @ Vector((x * s + u * 0.0152 * s * (0.75 + 0.25 * F.smoothstep(0, 0.2, v)), 0.0, -0.010 * s - long_ * s * v - (0.007 * s * abs(u) if r == 6 and region == "petal" else 0)))
                place, away = K.on_sheet(verts, K.bearing(392) + 0.0, 122)
                world = m @ q
                hit = shell.cast(world + out * 0.05, world - out * 0.05, 0.1)
                base = hit[0] if hit else world
                row.append(base + out * (0.0042 + (0.0022 if region == "ribbon" else 0.0) + 0.0020 * math.sin(v * 6.5 + 0.6) + 0.0010 * (1 - abs(u))) * s)
            grid.append(row)
        b.region = region
        b.cloth(grid, lambda i, r: (0.02 + 0.48 * i, 0.01 + 0.98 * r / 6), kind="satin")
    rosette(b, m @ move(0, -0.004 * s, 0), 0.0290 * s, 9, "petal", tall=0.30)
    rosette(b, m @ move(0, -0.0085 * s, 0), 0.0190 * s, 7, "petal", tall=0.42, turn=0.3)
    rosette(b, m @ move(0, -0.0125 * s, 0), 0.0100 * s, 5, "petal", tall=0.60, turn=0.8)
    b.region = "gold"
    b.ball(m @ move(0, -0.0175 * s, 0) @ scale3(1, 0.6, 1), 0.0046 * s, A.mat("gem"), 8, 5)
    b.end()
    c.add(P.finish_skinned(b, w, shell, smooth=1, limit=ARMS_LESS), "surface under it (card and corsage anchored)")
    j.gold(at=1.975, watch=1.22, loose=0.0035, ring=False, strap="gold", name="watch")
    white_trainers(c, A)
    c.pale = (A, ("card", "ribbon"), 0.4)
    c.bake = 0.6


# ------------------------------------------------------------------ 强哥: 「拆迁到账」
def relaid(obj, faces, name, A, region, kind, place):
    """A copy of some faces of a garment whose own picture layout is of no use (a tile that runs on): `place(point, first)` gives
    a point's place on the region (0..1 each way); `first` is the face's first place, so that a face is not torn at the seam."""
    new = cut_from(obj, faces, name, A, region, kind)
    world = new.matrix_world
    mesh = new.data
    uv = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        first = None
        if hasattr(place, "start"):  # a pattern laid face by face wants to know the face's middle
            place.start(world @ poly.center)
        for li, vi in zip(poly.loop_indices, poly.vertices):
            at = place(world @ mesh.vertices[vi].co, first)
            first = first or at
            uv[li].uv = A.uv(region, *at)
    return new


def rounder(obj):
    """Every face of a garment in four, its outline carried round by the surface's own bend."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=1, use_grid_fill=True, smooth=0.9)
    bm.to_mesh(obj.data)
    bm.free()
    for poly in obj.data.polygons:
        poly.use_smooth = True


def curb_chain(b, line, outs, s, length=0.0170, wide=0.0150, thick=0.0029, region="link", kind="gem"):
    """A heavy curb chain: flat links that each lie a little over the next. `line`: places from one end to the other."""
    total = sum((q - p).length for p, q in zip(line, line[1:]))
    step = length * 0.60 * s
    count = int(total / step)
    even = resample(line, count + 1, closed=False)
    b.region = region
    for i in range(count):
        mid = (even[i] + even[i + 1]) / 2
        d = (even[i + 1] - even[i]).normalized()
        out = min(zip(line, outs), key=lambda e: (e[0] - mid).length_squared)[1]
        out = (out - d * out.dot(d)).normalized()
        side = d.cross(out).normalized()
        tilt = math.radians(17)
        d2, out2 = (d * math.cos(tilt) + out * math.sin(tilt)).normalized(), (out * math.cos(tilt) - d * math.sin(tilt)).normalized()
        turn = math.radians(24)
        d3, side3 = d2 * math.cos(turn) + side * math.sin(turn), side * math.cos(turn) - d2 * math.sin(turn)
        b.begin(mid)
        rows = []
        for k in range(9):
            a = TAU * k / 9
            spine = d3 * math.cos(a) * (length / 2 - thick) * s + side3 * math.sin(a) * (wide / 2 - thick) * s
            away = spine.normalized()
            rows.append([mid + spine + (away * math.cos(q) * 1.15 + out2 * math.sin(q) * 0.85) * thick * s for q in (0.6, 2.0, 3.3, 4.6, 5.7)])
        b.cloth(rows + rows[:1], lambda i, r: (r / 9, (0.30, 0.05, 0.75, 0.97, 0.6, 0.30)[i]), closed=True, kind=kind)
        b.end()


def satin_cap(c, A):
    """His cap, the same one as ever, in the satin of the collar, with a round badge of gold thread. The library's cap laid out anew:
    the crown seen from above, the peak from above; only the strap at the back stays the library's."""
    from mathutils.bvhtree import BVHTree

    w = c.w
    hat = w.part("headwear")
    world = hat.matrix_world
    crown, peak = sorted((set(part) for part in F.islands(hat)), key=len, reverse=True)[:2]
    faces = {name: [poly.index for poly in hat.data.polygons if poly.vertices[0] in part] for name, part in (("crown", crown), ("peak", peak))}
    spots = [world @ hat.data.vertices[i].co for i in crown]
    low, high = min(p.z for p in spots), max(p.z for p in spots)
    back = max(p.y for p in spots)
    half = max(abs(p.x) for p in spots)
    heart = Vector((0.0, back - half * 1.12, low + 0.012))
    edge = [world @ hat.data.vertices[i].co for i in peak]
    near, far, wide = max(p.y for p in edge), min(p.y for p in edge), max(abs(p.x) for p in edge)

    def on_crown(p, first):
        q = p - heart
        flat = math.hypot(q.x, q.y)
        r = min(0.5, math.degrees(math.atan2(flat, q.z)) / 100 * 0.5)
        return (0.5 + q.x / max(flat, 1e-6) * r, 0.5 - q.y / max(flat, 1e-6) * r)

    on_peak = lambda p, first: (0.5 + 0.47 * p.x / wide, 0.03 + 0.9 * (near - p.y) / (near - far))
    tree = BVHTree.FromPolygons([world @ v.co for v in hat.data.vertices], [tuple(hat.data.polygons[f].vertices) for f in faces["crown"]])
    b = K.Make("cap_badge", A, "badge", "satin")
    b.begin(bones={"head": 1.0})
    # its middle a badge's breadth over the root of the peak, laid along the crown there
    root = max(p.z for p in edge if abs(p.x) < 0.02)
    ahead = Vector((0.0, 1.0, 0.0))
    middle, out, _, _ = tree.ray_cast(Vector((0.0, -0.5, root + 0.0205)), ahead)
    out = Vector((0.0, -abs(out.y), abs(out.z))).normalized()
    up = Vector((0.0, out.z, -out.y))
    up = up if up.z > 0 else -up
    rows = []
    for ring in (0.02, 0.5, 0.93, 1.0):
        row = []
        for i in range(18):
            spot = middle + X * (ring * 0.0195 * math.cos(TAU * i / 18)) + up * (ring * 0.0195 * math.sin(TAU * i / 18))
            hit, normal, _, _ = tree.ray_cast(spot + out * 0.05, -out)
            row.append((hit or spot) + out * (0.0022 if ring < 1.0 else 0.0003))
        rows.append(row)
    size = (0.02, 0.5, 0.93, 1.0)
    b.cloth(rows, lambda i, r: (0.5 + 0.485 * size[r] * math.cos(TAU * i / 18), 0.5 - 0.485 * size[r] * math.sin(TAU * i / 18)), closed=True, kind="satin")
    b.end()
    c.add(T.finish_own(b, w), "bone: head")
    parts = [K.thin(relaid(hat, faces["crown"], "cap_crown", A, "crown", "satin", on_crown), 0.5), K.thin(relaid(hat, faces["peak"], "cap_peak", A, "peak", "satin", on_peak), 0.6)]
    c.add(parts, "copies of the library's cap, with its weights")
    F.drop(hat, lambda i, p: i in crown or i in peak)
    w.forget(hat)
    c.edited.append(hat)


def windfall4(c):
    """强哥 since the money for the old house came in: gold silk pyjamas with the word from the wall woven into them, black
    piping, collar and cuffs; a chain as thick as a finger with that same word on a medallion, red as it was painted; a gold
    watch, a gold ring, and still the cap, now in the collar's satin."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("windfall")
    surfaces(c, A, "cloth", "gem", "leather")
    c.surface(A.mat("satin"), "satin", roughness=0.50, env=0.55)
    suit = w.part("top")
    world = suit.matrix_world
    neck = w.joint("neck_01", rest=True).z
    top = neck + 0.030 * s
    mesh = suit.data
    # the trousers' fly stands open a finger's breadth: sew it up
    import bmesh

    legs_ = set(sorted(F.islands(suit), key=len, reverse=True)[1])
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    fly = [bm.verts[i] for i in legs_ if abs((world @ bm.verts[i].co).x) < 0.016 * s and (world @ bm.verts[i].co).y < w.axis((world @ bm.verts[i].co).z).y]
    print("FLY", len(fly), len(bm.verts))
    bmesh.ops.remove_doubles(bm, verts=fly, dist=0.013 * s)
    print("FLY sewn", len(bm.verts))
    bm.to_mesh(mesh)
    bm.free()
    centre = [world @ poly.center for poly in mesh.polygons]
    parts = sorted((set(part) for part in F.islands(suit)), key=len, reverse=True)
    shoulder = abs(w.joint("upperarm_l", rest=True).x)
    # the library binds the armpit with a jump from trunk to arm: soften it
    pit = w.joint("upperarm_l", rest=True)
    print("ARMPITS", F.ease_weights(w, suit, lambda p: F.smoothstep(0.135 * s, 0.075 * s, math.hypot(abs(p.x) - pit.x, p.z - (pit.z - 0.105 * s))), rounds=25))
    hem = min((world @ mesh.vertices[i].co).z for i in parts[0])
    print("PYJAMAS", [len(part) for part in parts], "top", round(top, 3), "hem", round((top - hem) / s * 1000))
    # seated, the jacket's front lies in a fold on the lap (see lap_front in build_character.py): the waistband goes in behind it
    hip = w.joint("thigh_l", rest=True).z
    turn = world.inverted().to_3x3()
    for i in parts[1]:
        p = world @ mesh.vertices[i].co
        if p.y < w.axis(p.z).y:
            back_ = 0.058 * s * F.smoothstep(hip - 0.015 * s, hip + 0.045 * s, p.z) * F.smoothstep(0.150 * s, 0.085 * s, abs(p.x))
            mesh.vertices[i].co += turn @ Vector((0.0, back_, 0.0))
    # ---- which face is what
    jacket = [poly.index for poly in mesh.polygons if poly.vertices[0] in parts[0]]
    legs = [poly.index for poly in mesh.polygons if poly.vertices[0] in parts[1]]
    # the collar: the flap on the shoulders, a cut panel of its own
    collar = []
    for faces in uv_panels(suit):
        spots = [centre[f] for f in faces]
        low, tall = min(p.z for p in spots), max(p.z for p in spots)
        wide = max(p.x for p in spots) - min(p.x for p in spots)
        if len(faces) > 8:
            print("PANEL", len(faces), "z", round(low, 3), round(tall, 3), "x", round(min(p.x for p in spots), 3), round(max(p.x for p in spots), 3))
        if faces[0] in set(jacket) and low > neck - 0.10 * s and wide < 0.32 * s and len(faces) > 20:
            collar += faces
    print("COLLAR", len(collar))
    flap = set(collar)
    sleeves = [f for f in jacket if f not in flap and abs(centre[f].x) > shoulder + 0.012 * s]
    trunk = [f for f in jacket if f not in flap and f not in set(sleeves)]

    lowest = {}
    for i in parts[0]:
        p = world @ mesh.vertices[i].co
        if abs(p.x) < shoulder:
            key = round(math.degrees(math.atan2(p.x, -(p.y - w.axis(p.z).y))) / 12)
            lowest[key] = min(lowest.get(key, 9.0), p.z)

    def length(p):
        deg = math.degrees(math.atan2(p.x, -(p.y - w.axis(p.z).y))) / 12
        k = math.floor(deg)
        a_, b_ = lowest.get(k, hem), lowest.get(k + 1, hem)
        return (top - (a_ + (b_ - a_) * (deg - k))) / s * 1000

    def on_trunk(p, first):
        deg = math.degrees(math.atan2(p.x, -(p.y - w.axis(p.z).y)))
        x = K.BACK_AT + math.copysign(K.across(deg), deg)
        if first is not None:
            at = first[0] * 650 - 20
            x = min((x - 610, x, x + 610), key=lambda v: abs(v - at))
        y = (top - p.z) / s * 1000
        if y > 470:  # the picture ends above this hem: its last hand's breadth, with the piping, is laid over what is left
            y = 470 + (y - 470) * (574 - 470) / (length(p) - 470)
        return (max(0.0, min(1.0, (x + 20) / 650)), max(0.0, min(1.0, y / 579)))

    marks = {side: P.limb_points(w, side) for side in "lr"}
    line = {side: [(t / 40, *P.limb_at(marks[side], t / 40)) for t in range(0, 92)] for side in "lr"}
    size = {side: (marks[side][1] - marks[side][0]).length + (marks[side][2] - marks[side][1]).length for side in "lr"}

    def on_sleeve(p, first):
        side = "l" if p.x > 0 else "r"
        t, here, along = min(line[side], key=lambda e: (e[1] - p).length_squared)
        way = (p - here) - along * (p - here).dot(along)
        inner = X * (-1 if side == "l" else 1)
        u = (inner - along * inner.dot(along)).normalized()
        v = u.cross(along)
        a = math.atan2(way.dot(v), way.dot(u)) / TAU % 1.0  # 0 and 1 on the inner side
        x = 10 + a * 340
        if first is not None:
            x = min((x - 340, x, x + 340), key=lambda q: abs(q - first[0] * 360))
        far = ((marks[side][1] - marks[side][0]).length * min(t, 1.0) + (marks[side][2] - marks[side][1]).length * max(0.0, t - 1.0) + (p - here).dot(along)) / size[side]
        return (max(0.0, min(1.0, x / 360)), max(0.0, min(1.0, far * 0.985)))

    def on_leg(p, first):
        side = "l" if p.x > 0 else "r"
        hip, foot = w.joint(f"thigh_{side}", rest=True), w.joint(f"foot_{side}", rest=True)
        f = max(0.0, min(1.0, (hip.z - p.z) / (hip.z - foot.z)))
        axis = hip.lerp(foot, f)
        a = math.atan2(p.x - axis.x, -(p.y - axis.y)) / TAU
        u, v = a * 456 / 152, (hip.z - p.z) / s * 1000 / 152
        if first is None:
            return (u % 0.5 + 0.01, v % 0.5 + 0.01)
        return (u, v)

    legs_uv = {}

    def leg_place(p, first):
        u, v = on_leg(p, True)
        u0, v0 = legs_uv["at"]
        u = min((u - 3, u, u + 3), key=lambda q: abs(q - u0))
        return tuple(max(0.0, min(1.0, b_ + d)) for b_, d in zip(legs_uv["base"], (u - u0, v - v0)))

    def leg_start(middle):
        legs_uv["at"] = u, v = on_leg(middle, True)
        legs_uv["base"] = (u % 0.5 + 0.25, v % 0.5 + 0.25)

    leg_place.start = leg_start

    behind = lambda f: centre[f].z > hem + 0.13 * s and centre[f].y > w.axis(centre[f].z).y + 0.03 * s
    body = [relaid(suit, trunk, "pyjama_trunk", A, "trunk", "satin", on_trunk), relaid(suit, sleeves, "pyjama_sleeves", A, "sleeve", "satin", on_sleeve)]
    pants = relaid(suit, [f for f in legs if not behind(f)], "pyjama_trousers", A, "leg", "satin", leg_place)
    flaps = cut_from(suit, collar, "pyjama_collar", A, "black", "satin", lift=0.0008 * s) if collar else None
    c.add([o for o in body + [pants, flaps] if o], "copies of the garment, with its weights")
    # what stays of the library's garment: the back of the waistband, under the jacket
    import bmesh

    gone = set(jacket) | {f for f in legs if not behind(f)}
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in gone], context="FACES")
    bm.to_mesh(mesh)
    bm.free()
    w.forget(suit)
    c.edited.append(suit)
    # ---- the collar's edge in gold, the chain, the medallion
    if flaps:
        b = K.Make("collar_edge", A, "gold", "satin")
        for loop in F.boundary_loops(flaps):
            pts, wts = F.edge_points(w, flaps, loop)
            if len(pts) > 12:
                b.rope(pts, 0.0017 * s, "link", closed=True, weights=wts, sides=5, kind="satin")
        c.add(T.finish_own(b, w), "the collar's own edge")
    verts, shell = sheet_of(w, A, "link", top, 430, tuple(o for o in body + [flaps] if o))
    b = K.Make("chain", A, "link", "gem")
    way = K.rounded([(20, 40), (70, 12), (140, 6), (196, 40), (222, 100), (252, 176), (304, 226)], 3)
    line_, outs = [], []
    for x, y in way + [(610 - x, y) for x, y in way[::-1]]:
        q, o = K.on_sheet(verts, max(-179.9, min(179.9, K.bearing(x))), y)
        line_.append(q + o * 0.0080 * s)
        outs.append(o)
    pts = smooth_path(line_, 3, closed=False)
    curb_chain(b, pts, [outs[min(range(len(line_)), key=lambda k: (line_[k] - p).length_squared)] for p in pts], s, length=0.0225, wide=0.0200, thick=0.0039)
    p, out = K.on_sheet(verts, 0.0, 236)
    b.begin(p)
    out = Vector((0.0, out.y, 0.25 * out.z)).normalized()
    m = facing(p + out * 0.0125 * s, out)
    b.region = "gold"
    ring = [m @ Vector((math.cos(TAU * i / 10) * 0.0065 * s, math.sin(TAU * i / 10) * 0.0025 * s, math.sin(TAU * i / 10) * 0.0075 * s + 0.004 * s)) for i in range(10)]
    b.tube(ring, 0.0020 * s, 5, A.mat("gem"), closed=True)
    r = 0.0365 * s
    slab(b, m @ move(0, -0.0015 * s, -0.0045 * s - r), [(math.cos(TAU * i / 28) * r, math.sin(TAU * i / 28) * r) for i in range(28)], 0.0056 * s, "disc", body="gold", kind="gem", bevel=0.97)
    b.end()
    c.add(P.finish_skinned(b, w, shell, limit=P.ON_CHEST), "surface under it (links and medallion anchored)")
    satin_cap(c, A)
    # ---- watch and ring
    b = K.Make("watch_and_ring", A, "gold", "gem")
    here, along = P.limb_at(marks["l"], 1.955)
    ring_ = P.limb_ring(P.limb_shell(w, "l"), here, along, 16, None, 0.0012)
    _, v = P.limb_frame(along)
    up = -v if v.z < 0 else v
    side = up.cross(along).normalized()
    b.begin(bones={"lowerarm_l": 1.0})
    dress_watch(b, frame(here, along, side, up), max(abs((p - here).dot(side)) for p in ring_), max(abs((p - here).dot(up)) for p in ring_), s * 1.08, strap="gold")
    b.end()
    for finger, share in (("ring", 0.52), ("index", 0.50)):
        a0, a1 = w.joint(f"{finger}_01_r", rest=True), w.joint(f"{finger}_02_r", rest=True)
        b.begin(bones={f"{finger}_01_r": 1.0})
        signet(b, w, a0.lerp(a1, share), (a1 - a0).normalized(), Z, s * (1.0 if finger == "ring" else 1.15), stone="stone" if finger == "ring" else "gold")
        b.end()
    c.add(T.finish_own(b, w), "bones: lowerarm_l, ring_01_r, index_01_r")
    c.pale = (A, ("disc",), 0.4)
    c.bake = 0.55


RECIPES = {f.__name__: f for f in (client4, ipo4, windfall4)}
_ = (X, Y, resample, smooth_path, Matrix)
