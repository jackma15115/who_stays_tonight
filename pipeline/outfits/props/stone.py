"""The stone-age sets, pass 4: pelts with hairy edges, tanned hide, sinew, bone and flint, painted on one atlas per outfit
(textures/atlas/<name>.mjs on the brushes of stone.mjs). Names, jokes and pieces come from the table in docs/redesign/outfits.md.

Recipes for try_on.py. They replace the `cave_*` recipes of pass 3.
"""
import math

from mathutils import Vector
from mathutils.bvhtree import BVHTree

import fit as F
import kit as K
import pieces as P
from props_lib import X, Y, Z, facing, frame, move, scale3, smooth_path

TAU = 2 * math.pi
T = None  # try_on.py itself, set by it
ARMS_LESS = {"upperarm": 0.35, "lowerarm": 0.0, "hand": 0.0}


def surfaces(c, atlas, *kinds):
    for kind in kinds:
        more = dict(K.SURFACE[kind])
        c.surface(atlas.mat(kind), more.pop("class"), **more)


# ------------------------------------------------------------------ things of bone and stone
def fang(make, m, length, radius, curve=0.3, region="tooth", sides=7):
    """A tooth: root at the matrix's origin, down its -Z, curving towards its -Y."""
    pts = [m @ Vector((0, -curve * length * t * t, -length * t)) for t in (0.0, 0.25, 0.55, 0.82, 1.0)]
    make.region = region
    make.tube(pts, [radius * k for k in (0.72, 1.0, 0.8, 0.42, 0.05)], sides, make.mat, up=m.to_3x3() @ X, uv_scale=(1.0, 0.98 / length))


def knuckle(make, m, length, radius, region="bone"):
    """A bone along the matrix's X: a waisted shaft, two knobs at each end."""
    make.region = region
    xs = (-0.5, -0.34, -0.12, 0.12, 0.34, 0.5)
    make.tube([m @ Vector((x * length, 0, 0)) for x in xs], [radius * k for k in (1.3, 0.95, 0.8, 0.8, 0.95, 1.3)], 8, make.mat, up=m.to_3x3() @ Z, uv_scale=(1.0, 0.95 / length))
    for sx in (-1, 1):
        for sz in (-1, 1):
            make.ball(m @ move(sx * length * 0.5, 0, sz * radius * 1.0) @ scale3(1.2, 0.95, 1.0), radius * 1.55, make.mat, 8, 5)


def binding(make, m, radius, length, region="thong", turns=3):
    """Thong wound round a handle along the matrix's X."""
    pts = []
    for i in range(turns * 7 + 1):
        a = TAU * i / 7
        pts.append(m @ Vector((-length / 2 + length * i / (turns * 7), math.cos(a) * radius, math.sin(a) * radius)))
    make.rope(pts, 0.0024, region, sides=4)


def rolled(make, grid, outs, thick):
    """Turn the two long edges of a laid band under, so that it reads as a thick pelt and not as a strip of paper."""
    for r, press in ((0, 1.0), (len(grid) - 1, 1.0)):
        for i, (p, o) in enumerate(zip(grid[r], outs[r])):
            grid[r][i] = p - o * thick * press


# ------------------------------------------------------------------ 托尼: 「原始方法论」
def method4(c):
    """托尼, the best-dressed caveman: a dark pelt cut like a jacket that leaves his left shoulder bare, darts sewn with
    sinew, a pale fur lapel along the slanting neckline, a breast pocket with a spotted square and the pointer (a polished
    bone with a red tip); a belt with a tally of billed hours and a flint buckle; a pair of fangs worn as a bow tie on a
    string of teeth; a stone sundial on his wrist; hide trousers, boots with a fur top."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("method")
    surfaces(c, A, "cloth", "gem")
    boots = w.part("shoes")
    if boots is not None and w.part("bottom") is not None:  # the trouser legs end inside the boots
        c.cut("bottom", max((boots.matrix_world @ v.co).z for v in boots.data.vertices) - 0.035)
    # ---- standing: the jacket on the body itself
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    b = K.Make("method_jacket", A, "jacket")
    outline = K.rounded([tuple(p) for p in A.shapes["outline"]], 4) + [(630, 440), (-20, 440)]
    hole = K.rounded([tuple(p) for p in A.shapes["armhole"]], 3, closed=True)
    waist = P.waist(w, rest=True)
    height = (top - waist) / s * 1000 + 26
    verts, chains, shell = K.body_sheet(w, b, "jacket", outline, top, min(433, height), lift=0.0085, columns=(7.5, 13.0), step=0.018, holes=[hole], whole=True)
    down = Vector((0, 0, -1))
    coat = K.fur_card("method", nap=True)  # short dense fur with fine tips: the dark pelt's own and the pale lapel's
    c.surface(coat, "satin", roughness=0.72, env=0.2)
    pelt_, mane_ = dict(card=coat, half=0.0085, strip=(768 / 896, 1.0)), dict(card=coat, half=0.0082, strip=(640 / 896, 768 / 896))
    for chain, closed in chains:
        pts = [verts[i][0] for i in chain]
        ys = [verts[i][2] for i in chain]
        if len(pts) < 8 or min(ys) > min(433, height) - 6:
            continue
        pts = smooth_path(pts, 1, closed=closed)
        centre = sum(pts, Vector()) / len(pts)
        axis = [w.axis(p.z) for p in pts]
        outs = [Vector((p.x - a.x, p.y - a.y, 0.0)).normalized() for p, a in zip(pts, axis)]
        if closed:  # the armhole: the fur stands out over the bare arm, short under it
            arm = Vector((-1, 0, -0.25)).normalized()
            K.fringe(b, pts, [(arm + (p - centre) * 2.2).normalized() for p in pts], [(o + Z * 0.6).normalized() for o in outs], 0.027 * s, "ruff", closed=True, spacing=0.0075, layers=3, wild=0.3, lift=0.22, **pelt_)
        else:
            K.fringe(b, pts, [(Z * 0.8 + o * 0.25).normalized() for o in outs], outs, 0.013 * s, "ruff", spacing=0.0085, wild=0.3, lift=0.45, **pelt_)
    # the lapel: from behind his neck over the right shoulder, down the slant, to the foot of the closing
    line = K.rounded([(196, 26), (208, 44), (236, 84), (276, 128), (318, 168), (350, 206), (356, 236)], 4)
    # collar, a notch, then the lapel proper: what says "jacket"
    wide = lambda u: (26 + 24 * u / 0.40 if u < 0.40 else 24 + 40 * F.smoothstep(0.40, 0.50, u) - 44 * F.smoothstep(0.62, 1.0, u))
    puff = lambda u, v: (0.006 + 0.013 * math.sin(math.pi * min(1.0, 0.12 + 0.8 * v)) * min(1.0, 4 * (1 - u) + 0.3)) * s
    grid, outs = K.laid(b, "mane", verts, line, wide, puff, rows=7)
    inner = [(q - p).normalized() for p, q in zip(grid[-2], grid[-1])]
    # its fur: shells of tousled hair, combed out over the lapel's outer edge, and soft clumps along both edges
    f = K.Make("method_lapel", A, "mane")
    grid = [smooth_path(row, 2 * r, closed=False) for r, row in enumerate(grid)]  # (where the line bends sharply the rows would cross)
    normals = []
    for r, row in enumerate(grid):
        line_ = []
        for i, p in enumerate(row):
            n_ = (row[min(len(row) - 1, i + 1)] - row[max(0, i - 1)]).cross(grid[min(6, r + 1)][i] - grid[max(0, r - 1)][i])
            n_ = n_.normalized() if n_.length > 1e-12 else outs[r][i]
            line_.append(n_ if n_.dot(outs[r][i]) > 0 else -n_)
        normals.append(line_)
    comb = [[(d * 0.8 + down * 0.6).normalized() for d in inner] for _ in grid]
    long_ = sum((q - p).length for p, q in zip(grid[3], grid[3][1:]))
    count_ = len(grid[0]) - 1
    across_ = [sum((grid[k + 1][count_ // 2] - grid[k][count_ // 2]).length for k in range(r)) for r in range(7)]
    K.shells(f, grid, normals, comb, coat, (0.0022, 0.0046, 0.0078, 0.0114), lambda i, r: (across_[r] / 0.240 + i / count_ * 0.35, i / count_ * long_ / 0.130), 896)
    K.fringe(f, grid[-1], [(d + down * 0.5).normalized() for d in inner], outs[-1], 0.022 * s, "mane", spacing=0.0062, layers=2, wild=0.45, lift=0.25, **mane_)
    K.fringe(f, grid[0], [(Z * 0.8 - d * 0.4).normalized() for d in inner], outs[0], 0.014 * s, "mane", spacing=0.0075, layers=1, wild=0.4, lift=0.5, seed=5, **mane_)
    # the slant goes on round the back without a lapel; a row of bone toggles where the front closes
    for x, y in ((331, 276), (322, 326)):
        place, out = K.on_sheet(verts, K.bearing(x), y)
        b.begin(place)
        side = (X * 0.98 - Z * 0.2)
        side = (side - out * side.dot(out)).normalized()
        b.use("bone", "cloth")
        knuckle(b, facing(place + out * 0.0075, out, side), 0.034 * s, 0.0042 * s)
        b.rope([place + out * 0.002 - side * 0.030 * s, place + out * 0.0085 - side * 0.006 * s, place + out * 0.013, place + out * 0.0085 + side * 0.006 * s], 0.0018 * s, "thong", sides=4)
        b.end()
    # the breast pocket: a spotted square folded to two points, and the pointer leaning in it
    mouth, out = K.on_sheet(verts, K.bearing(204), 238)
    b.begin(mouth)
    side = X - out * X.dot(out)
    side = (side.normalized() + Z * 0.12).normalized()
    up = out.cross(side).normalized()
    up = up if up.z > 0 else -up
    base = mouth + out * 0.004 + up * -0.004
    for shift, tall, lean in ((-0.014, 0.036, -0.25), (0.006, 0.048, 0.12)):
        rows = []
        for k in range(4):
            v = k / 3
            half = 0.021 * s * (1 - v * 0.96)
            mid = base + side * (shift * s + lean * tall * s * v) + up * tall * s * v + out * (0.003 + 0.004 * math.sin(v * 3))
            rows.append([mid - side * half, mid + out * 0.0045 * (1 - v), mid + side * half])
        b.region = "square"
        b.cloth(rows[::-1], lambda i, r: (0.1 + 0.4 * i, r / 3))
    foot = base + side * 0.024 * s - up * 0.012 * s + out * 0.004
    way = (up * 0.93 + side * 0.32 + out * 0.10).normalized()
    b.region = "bone"
    stick = [foot + way * 0.150 * s * t for t in (0, 0.2, 0.5, 0.8, 0.9)]
    b.tube(stick, [0.0048 * s, 0.0044 * s, 0.0040 * s, 0.0040 * s, 0.0052 * s], 8, b.mat, uv_scale=(1.0, 6.0))
    for t in (0.74, 0.79):
        b.rope([foot + way * 0.150 * s * t + (side * math.cos(a) + out * math.sin(a)) * 0.0050 * s for a in [TAU * i / 7 for i in range(7)]], 0.0011 * s, "thong", closed=True, sides=3)
    b.use("red", "gem")
    b.ball(frame(foot + way * 0.150 * s * 0.93, side, out, way) @ scale3(1, 1, 1.5), 0.0062 * s, b.mat, 8, 6)
    b.kind = "cloth"
    b.end()
    jacket = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    lapel = P.finish_skinned(f, w, shell, smooth=2, limit=ARMS_LESS)
    lapel["shade_of"] = "method_jacket"
    c.add([jacket, lapel], "surface under it")
    c.hidden += K.covered(w, [jacket])
    # a layer of the same hide under the jacket's skirts, whatever the trousers do in front
    shorts = F.tight_shorts(w, A.mat("cloth"), "hide_shorts", low=0.12, lift=0.0045, drop=0.0)
    c.add(K.thin(K.repaint(shorts, A, "hide"), 0.5), "copy of the body's own surface")
    # ---- seated: the skirts of the jacket on the lap, open in front as a cutaway, and the belt over the join
    seat = c.seated()
    sk = F.Skirt(w, seat, top=P.waist(w, rest=True) + 0.004 * s, length=0.46, flare=0.05, rows=6, cols=40, lift=0.014, under=("bottom",))
    last = sk.rows - 1
    b = K.Make("method_tails", A, "tails")
    for a0, a1 in ((-168, 4), (4, 192)):
        cut = lambda u, v, first=(a0 < 0): ((-0.05 * v * v * (u if first else (1 - u))) * (1 if first else -1), -0.10 * last * v * (u if first else 1 - u) ** 3)
        places, wts = K.skirt_patch(b, sk, 0.0, last, a0, a1, "tails", lift=0.004 if a0 < 0 else 0.0015, rows=7, cols=19, shape=cut, mirror=a0 < 0)
        rim = places[-1]
        before = places[-2]
        fall = [((p - q).normalized() * 0.8 + down * 0.3).normalized() for p, q in zip(rim, before)]
        over = [((places[r][min(18, i + 1)] - places[r][max(0, i - 1)]).cross(places[-1][i] - places[-2][i])).normalized() for r in (len(places) - 1,) for i in range(19)]
        middle = sum(rim, Vector()) / len(rim)
        over = [o if o.dot(p - Vector((0, middle.y, seat.top - 0.1))) > 0 else -o for o, p in zip(over, rim)]
        clear = lambda root, tip: not (seat.over(tip, 0.01) and tip.z < seat.top + 0.012)  # what would go into the cushion is under him
        K.fringe(b, rim, fall, over, 0.024 * s, "ruff", spacing=0.0080, layers=3, weights=wts[-1], wild=0.3, lift=0.2, keep_=clear, **pelt_)
        front = [row[-1 if a0 < 0 else 0] for row in places]
        inward = [(row[-1 if a0 < 0 else 0] - row[-2 if a0 < 0 else 1]).normalized() for row in places]
        K.fringe(b, front, [(i * 0.6 + f * 0.8).normalized() for i, f in zip(inward, [(places[min(6, k + 1)][-1 if a0 < 0 else 0] - places[max(0, k - 1)][-1 if a0 < 0 else 0]).normalized() for k in range(7)])],
                 [over[-1 if a0 < 0 else 0]] * 7, 0.018 * s, "ruff", spacing=0.0080, layers=2, weights=[row[-1 if a0 < 0 else 0] for row in wts], wild=0.3, lift=0.25, **pelt_)
    count = 44
    rows, wrows = [], []
    for k, z in enumerate((-0.35, 0.0, 0.42, 0.78)):
        row, wrow = [], []
        for i in range(count):
            place, normal, found = sk.at(max(0.0, z), sk.cols * i / count)
            up_ = Z * 0.018 * s if z < 0 else Vector()
            row.append(place + up_ + normal * (0.0125 + 0.0035 * (k in (1, 2))))
            wrow.append(found)
        rows.append(row)
        wrows.append(wrow)
    b.region = "belt"
    b.cloth(rows, lambda i, k: (1 - abs(1 - 2 * i / count), k / 3), closed=True, weights=wrows)
    # the buckle: a flint ring with a bone pin
    place, normal, found = sk.at(0.2, K.col(sk, 3))
    b.begin(bones=found)
    b.use("flint", "cloth")
    m = facing(place + normal * 0.019, normal, X)
    ring = [m @ Vector((math.cos(a) * 0.029 * s * (1 + 0.07 * math.sin(3 * a + 1)), 0, math.sin(a) * 0.026 * s * (1 + 0.06 * math.cos(2 * a)))) for a in [TAU * i / 16 for i in range(16)]]
    b.tube(ring, 0.0068 * s, 6, b.mat, closed=True, uv_scale=(1.0, 8.0))
    fang(b, m @ frame(Vector((-0.030 * s, -0.007, 0.0)), -Z, Y, -X), 0.058 * s, 0.0052 * s, curve=0.05)
    b.end()
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    # ---- the fangs worn as a bow tie, on a string of teeth
    trunk = P.trunk_shell(w)
    b = K.Make("fang_bow_tie", A, "tooth")
    pts, normals = P.necklace_path(w, trunk, 0.088 * s, 0.0055, 44)
    b.rope(pts, 0.0024 * s, "thong", closed=True, sides=5)
    n = len(pts)
    mid = min(range(n), key=lambda i: pts[i].z)
    for off in (-7, -5, -3, 3, 5, 7):
        i = (mid + off) % n
        o = normals[i % len(normals)] if normals else -Y
        long = (0.030 - 0.0022 * abs(off)) * s
        side = (pts[(i + 1) % n] - pts[i - 1]).normalized()
        o = (o - side * o.dot(side)).normalized()
        b.begin(pts[i])
        hang = (-Z - o * (-Z).dot(o)).normalized()
        fang(b, frame(pts[i] + o * 0.003, side, -o, -hang), long, 0.0046 * s, curve=0.12)
        b.end()
    knot = pts[mid] + (normals[mid % len(normals)] if normals else -Y) * 0.009
    b.begin(knot)
    for sx in (-1, 1):
        for tilt, long in ((0.30, 0.050), (-0.26, 0.044)):
            d = Vector((sx * math.cos(tilt), 0.10, math.sin(tilt))).normalized()
            fang(b, frame(knot + d * 0.003, d.cross(Y).normalized(), Y, -d), long * s, 0.0088 * s, curve=-0.05 if tilt > 0 else 0.05)
    b.use("flint", "cloth")
    b.ball(move(*(knot - Y * 0.005)) @ scale3(0.85, 0.7, 1.15), 0.0105 * s, b.mat, 8, 6)
    b.end()
    c.add(P.finish_skinned(b, w, trunk, limit=P.ON_CHEST), "surface under it")
    # ---- standing again: the sundial on his left wrist, fur round the boots
    c.standing()
    wrist = P.limb_shell(w, "l")
    b = K.Make("wrist_dial", A, "hide")
    under = K.under_side(w, c.design, "l")
    ring, rw = K.limb_cloth(w, b, "hide", "l", wrist, [(1.70, None, 0.0), (1.712, None, 0.0022), (1.768, None, 0.0022), (1.78, None, 0.0)], count=18, lift=0.0022, flat=(under, 0.0018))
    points = P.limb_points(w, "l")
    here, along = P.limb_at(points, 1.74)
    out = -under
    out = (out - along * out.dot(along)).normalized()
    hit = wrist.cast(here + out * 0.15, here, 0.2)
    if hit:
        b.begin(bones={"lowerarm_l": 1.0})
        m = facing(hit[0] + out * 0.0055, out, along.cross(out))
        rim = lambda r, h: [m @ Vector((math.cos(TAU * i / 14) * r * s * (1 + 0.03 * math.sin(i * 2.1)), -h, math.sin(TAU * i / 14) * r * s)) for i in range(14)]
        b.region = "dial"
        disc = [rim(0.0195, 0.0), rim(0.0205, 0.003), rim(0.0185, 0.0062), rim(0.0001, 0.0066)]
        reach = (0.5, 0.5, 0.44, 0.0)
        b.cloth(disc, lambda i, r: (0.5 + reach[r] * math.cos(TAU * i / 14), 0.5 - reach[r] * math.sin(TAU * i / 14)), closed=True)
        b.region = "bone"
        b.cone(m @ move(0, -0.0085, 0.003), 0.0022 * s, 0.0004, 0.006, 5, b.mat)
        b.end()
    c.add(T.finish_own(b, w), "bone: lowerarm")
    if boots is not None:
        b = K.Make("boot_tops", A, "ruff")
        pile = w.shell([boots], rest=True)
        z = max((boots.matrix_world @ v.co).z for v in boots.data.vertices) - 0.012
        for side in "lr":
            knee, foot = w.joint(f"calf_{side}", rest=True), w.joint(f"foot_{side}", rest=True)
            mid = knee.lerp(foot, (knee.z - z) / (knee.z - foot.z))
            pts = F.taut_ring(pile, mid, X, Y, 26, 0.003, rays=40, reach=0.2)
            heart = sum(pts, Vector()) / len(pts)
            outs_ = [Vector((p.x - heart.x, p.y - heart.y, 0)).normalized() for p in pts]
            bone = [{f"calf_{side}": 1.0}] * len(pts)
            K.fringe(b, pts, [down] * len(pts), outs_, 0.055 * s, "ruff", spacing=0.0058, closed=True, weights=bone, wild=0.3, lift=0.2)
            K.fringe(b, [p - o * 0.004 for p, o in zip(pts, outs_)], [Z] * len(pts), outs_, 0.018 * s, "ruff", spacing=0.0058, layers=1, closed=True, weights=bone, wild=0.5, lift=0.4, seed=11)
        c.add(T.finish_own(b, w), "bone: calf")
    c.pale = (A, ("mane", "tooth", "bone"), 0.45)
    c.bake = 0.8


# ------------------------------------------------------------------ 强哥: 「山洞物业」
def works4(c):
    """强哥, who mends the cave: overalls of tanned hide over bare shoulders, bone toggles for buckles, a pocket with the
    job in chalk and a bone spanner in it; a tool belt with a stone hammer and a coil of vine for cable on the lap; a
    patched apron with a ragged hem; half a coconut for a helmet, a glowing stone tied to it; hide trousers torn off at the
    shin, bare feet; the big beard."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("works")
    surfaces(c, A, "cloth", "gem")
    down = Vector((0, 0, -1))
    # ---- standing: the overalls' upper part
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    half = K.rounded([tuple(p) for p in A.shapes["half"]], 4)
    outline = [(305 - x, y) for x, y in reversed(half)] + [(305 + x, y) for x, y in half[1:]] + [(640, 440), (-30, 440)]
    waist = P.waist(w, rest=True)
    height = min(433, (top - waist) / s * 1000 + 30)
    b = K.Make("works_overalls", A, "vest")
    verts, chains, shell = K.body_sheet(w, b, "vest", outline, top, height, lift=0.0095, columns=(7.5, 13.0), step=0.018, whole=True)
    for chain, closed in chains:  # bound edges: a plaited thong
        pts = [verts[i][0] for i in chain]
        ys = [verts[i][2] for i in chain]
        if len(pts) > 6 and min(ys) < height - 6:
            b.rope(smooth_path(pts, 1, closed=closed), 0.0034 * s, "thong", closed=closed, sides=5)
    high = {}
    for sx in (-1, 1):  # the straps: over the shoulders from the bib to the back, a bone through a loop for a buckle
        front, _ = K.on_sheet(verts, K.bearing(305 + sx * 66), 134)
        back, _ = K.on_sheet(verts, K.bearing(305 + sx * 285), 142)
        x = front.x
        centre = Vector((x, (front.y + back.y) / 2, min(front.z, back.z) - 0.03))
        a0 = math.atan2(front.z - centre.z - 0.012, centre.y - front.y)
        a1 = math.atan2(back.z - centre.z - 0.012, centre.y - back.y)
        pts, normals = shell.section(centre, -Y, Z, 26, 0.0085, start=a0, sweep=a1 - a0)
        pts = smooth_path(pts, 2, closed=False)
        toward = [(back.x - front.x) * (k / 25) for k in range(26)]
        rows = [[p + X * (toward[k] + across * 0.021 * s) + n * (0.0 if abs(across) > 0.9 else 0.0028) for k, (p, n) in enumerate(zip(pts, normals))] for across in (-1.0, -0.8, 0.8, 1.0)]
        rows = [[shell.outside(p, 0.0045, 2) for p in row] for row in rows]
        b.region = "strap"
        b.cloth(rows, lambda c, r: (c / 25, (0.0, 0.1, 0.9, 1.0)[r]))
        place, out = pts[1], normals[1]
        side = (X - out * X.dot(out)).normalized()
        b.begin(front)
        b.use("bone", "cloth")
        knuckle(b, facing(place + out * 0.0095, out, side), 0.050 * s, 0.0056 * s)
        up = (pts[3] - pts[0]).normalized()
        for off in (-0.007, 0.007):
            b.rope([place + up * 0.024 * s + side * off * s + out * 0.002, place + out * 0.0155 + side * off * s, place - up * 0.024 * s + side * off * s + out * 0.003], 0.0021 * s, "thong", sides=4)
        b.end()
    del high
    # the spanner in the pocket: a bone, its jaw up
    mouth, out = K.on_sheet(verts, K.bearing(318), 222)
    side = (X - out * X.dot(out)).normalized()
    up = out.cross(side).normalized()
    up = up if up.z > 0 else -up
    lean = (up * 0.98 - side * 0.13 + out * 0.10).normalized()
    across = lean.cross(out).normalized()
    foot_ = mouth + out * 0.0085 - lean * 0.012 * s
    b.begin(mouth)
    b.region = "bone"
    long = 0.070 * s
    b.tube([foot_ + lean * long * t for t in (0, 0.35, 0.75, 1.0)], [0.0078 * s, 0.0068 * s, 0.0066 * s, 0.0086 * s], 8, b.mat, uv_scale=(1.0, 8.0))
    jaw = foot_ + lean * (long + 0.017 * s)
    arc = [jaw + (across * math.cos(a) * 0.0195 + lean * math.sin(a) * 0.0185) * s for a in [math.radians(142 + 256 * i / 12) for i in range(13)]]
    b.tube(arc, [0.0078 * s] + [0.0074 * s] * 11 + [0.0078 * s], 7, b.mat, uv_scale=(1.0, 8.0))
    b.end()
    vest = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(vest, "surface under it")
    c.hidden += K.covered(w, [vest])
    # a layer of hide under it all: the trousers are torn, and end below the belt behind
    shorts = F.tight_shorts(w, A.mat("cloth"), "hide_shorts", low=0.24, lift=0.0035, drop=0.0)
    c.add(K.thin(K.repaint(shorts, A, "hide"), 0.5), "copy of the body's own surface")
    # ---- the helmet: half a coconut, sawn off in a hurry
    skull = K.Skull(w, ("hair",))
    b = K.Make("coconut_helmet", A, "coconut")
    import random

    dice = random.Random(8)
    count, rows = 36, 9
    jag = [1.6 * dice.random() - 0.8 for _ in range(count)]
    rim = lambda yaw: -6 + 18.5 * math.cos(math.radians(yaw)) + 2.5 * math.cos(math.radians(2 * yaw))
    grid = []
    for r in range(rows):
        t = r / (rows - 1)
        row = []
        for i in range(count):
            yaw = 360 * i / count
            pitch = 89.7 + (rim(yaw) - 89.7) * t ** 0.85 + (jag[i] if r == rows - 1 else 0)
            row.append((yaw, pitch))
        grid.append(row)
    reach = [[skull.radius(y, p, share=0.95, spread=9.0) for y, p in row] for row in grid]
    for _ in range(4):  # a shell has one smooth curve, whatever the hair does
        reach = [[max(reach[r][i], (reach[max(0, r - 1)][i] + reach[min(rows - 1, r + 1)][i] + reach[r][i - 1] + reach[r][(i + 1) % count]) / 4) for i in range(count)] for r in range(rows)]
    round_ = [sum(row) / count for row in reach]
    place = lambda r, i, more: skull.centre + skull.way(*grid[r][i]) * (max(reach[r][i], round_[r] * 0.97) + more + 0.016 * s * max(0.0, math.sin(math.radians(grid[r][i][1]))) ** 2)
    shellrows = [[place(r, i, 0.0085 * s) for i in range(count)] for r in range(rows)]
    b.cloth(shellrows, lambda i, r: (i / count, r / (rows - 1)), closed=True)
    b.region = "hide"
    b.cloth([[place(rows - 1, i, 0.0085 * s) for i in range(count)], [place(rows - 1, i, 0.0015) for i in range(count)], [place(rows - 2, i, 0.0015) for i in range(count)]][::-1], lambda i, r: (0.02 + 0.9 * ((i / 6) % 1.0) * 0.2, 0.2 + 0.3 * r), closed=True)
    crown = [shellrows[1][i] * 0.55 + shellrows[0][i] * 0.45 for i in range(0, count, 2)]
    K.fringe(b, crown, [(p - skull.centre).normalized() * 0.6 + Z * 0.5 for p in crown], [(p - skull.centre).normalized() for p in crown], 0.017 * s, "ruff", spacing=0.0030, closed=True, layers=2, half=0.0012, wild=1.3, lift=0.4)
    # the band and the lamp stone tied into it
    band = []
    for i in range(count):
        yaw = 360 * i / count
        pitch = rim(yaw) + 13 - 3 * math.cos(math.radians(yaw))
        t = min(1.0, max(0.0, (88 - pitch) / (88 - rim(yaw)))) ** (1 / 0.85) * (rows - 1)
        r0 = min(rows - 2, int(t))
        d = shellrows[r0][i].lerp(shellrows[r0 + 1][i], t - r0)
        band.append((d, (d - skull.centre).normalized()))
    tilt = skull.turn @ Z
    b.region = "hide"
    wide = 0.0085 * s
    b.cloth([[p + tilt * wide + o * 0.0008 for p, o in band], [p + tilt * wide * 0.7 + o * 0.0032 for p, o in band], [p - tilt * wide * 0.7 + o * 0.0032 for p, o in band], [p - tilt * wide + o * 0.0008 for p, o in band]], lambda i, r: (((i / count) * 4) % 1.0 if i < count else 1.0, 0.3 + 0.12 * r), closed=True)
    b.rope([p + o * 0.0042 for p, o in band], 0.0016 * s, "thong", closed=True, sides=4)
    spot, ahead = band[0]
    ahead = (skull.turn @ Vector((0, -1, 0.12))).normalized()
    side = (X - ahead * X.dot(ahead)).normalized()
    m = facing(spot + ahead * 0.007 * s, ahead, side)
    b.use("flint", "cloth")
    ring = [m @ Vector((math.cos(TAU * i / 12) * 0.0245 * s * (1 + 0.07 * math.sin(i * 2.3)), 0.0, math.sin(TAU * i / 12) * 0.0225 * s * (1 + 0.07 * math.cos(i * 1.7)))) for i in range(12)]
    b.tube(ring, 0.0062 * s, 6, b.mat, closed=True, uv_scale=(1.0, 8.0))
    b.region = "glow"
    b.kind = "glow"
    dome = [(0.0210, 0.001), (0.0185, 0.0072), (0.0115, 0.0118), (0.0001, 0.0132)]
    b.cloth([[m @ Vector((math.cos(TAU * i / 12) * r * s, -h * s, math.sin(TAU * i / 12) * r * s)) for i in range(12)] for r, h in dome],
            lambda i, r: (0.5 + (0.46, 0.38, 0.2, 0.0)[r] * math.cos(TAU * i / 12), 0.5 - (0.46, 0.38, 0.2, 0.0)[r] * math.sin(TAU * i / 12)), closed=True, kind="glow")
    b.kind = "cloth"
    for turn_ in (0.8, -0.8):  # two thongs crossed over the stone
        d = Vector((math.cos(turn_), 0, math.sin(turn_)))
        b.rope([m @ (d * x * s + Vector((0, -y * s, 0))) for x, y in ((-0.030, -0.002), (-0.022, 0.0085), (-0.011, 0.0135), (0, 0.0150), (0.011, 0.0135), (0.022, 0.0085), (0.030, -0.002))], 0.0017 * s, "thong", sides=4)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated: the apron on the lap, the belt, the tools
    seat = c.seated()
    sk = F.Skirt(w, seat, top=waist + 0.006 * s, length=0.80, flare=0.04, rows=9, cols=44, lift=0.012, under=("bottom",))
    last = sk.rows - 1
    b = K.Make("tool_belt", A, "apron")
    ragged = lambda u, v: (0.0, last * v * 0.05 * (math.sin(u * 9.0 + 0.6) + 0.6 * math.sin(u * 23.0)) - last * 0.09 * v * abs(2 * u - 1) ** 3)
    places, wts = K.skirt_patch(b, sk, 0.0, last * 0.93, -74, 74, "apron", lift=0.0135, rows=11, cols=19, shape=ragged)
    b.rope([row[0] for row in places], 0.0026 * s, "thong", weights=[row[0] for row in wts], sides=4)
    b.rope([row[-1] for row in places], 0.0026 * s, "thong", weights=[row[-1] for row in wts], sides=4)
    rimmed = places[-1]
    fall = [((p - q).normalized() * 0.9 + down * 0.35).normalized() for p, q in zip(rimmed, places[-2])]
    over = [((places[-1][min(18, i + 1)] - places[-1][max(0, i - 1)]).cross(places[-1][i] - places[-2][i])).normalized() for i in range(19)]
    over = [o if o.z > -0.2 and (o.z > 0 or o.y < 0) else -o for o in over]
    K.fringe(b, rimmed, fall, over, 0.020 * s, "hide", spacing=0.011, half=0.0052, layers=1, weights=wts[-1], wild=0.3, lift=0.1)
    count = 48
    rows_, wrows = [], []
    for k, z in enumerate((-0.4, 0.0, 0.55, 0.95)):
        row, wrow = [], []
        for i in range(count):
            spot, normal, found = sk.at(max(0.0, z), sk.cols * i / count)
            row.append(spot + (Z * 0.020 * s if z < 0 else Vector()) + normal * (0.0185 + 0.004 * (k in (1, 2))))
            wrow.append(found)
        rows_.append(row)
        wrows.append(wrow)
    b.region = "belt"
    b.cloth(rows_, lambda i, k: (1 - abs(1 - 2 * i / count), k / 3), closed=True, weights=wrows)
    # the hammer: head up behind the belt, the handle along his right thigh; places on the lap are asked for by their x
    def lies(row, x, lift):
        best = min((abs(sk.at(row, K.col(sk, deg))[0].x - x), deg) for deg in range(-88, 89, 4))[1]
        best = min((abs(sk.at(row, K.col(sk, best + d))[0].x - x), best + d) for d in (-3, -2, -1, 0, 1, 2, 3))[1]
        spot, normal, found = sk.at(row, K.col(sk, best))
        return spot + normal * lift, normal, found
    thigh = abs(w.joint("thigh_r").x) * 1.05
    head_at, n0, w0 = lies(0.2, -thigh * 0.72, 0.036)
    stops = ((1.2, 0.80), (2.6, 0.95), (4.0, 1.12), (5.4, 1.28))
    line = [head_at + Z * 0.030 * s] + [lies(r, -thigh * k, 0.026)[0] for r, k in stops]
    lw = [w0] + [lies(r, -thigh * k, 0.0)[2] for r, k in stops]
    b.region = "wood"
    b.tube(line, [0.0100 * s, 0.0092 * s, 0.0098 * s, 0.0108 * s, 0.0118 * s], 8, b.mat, weights=lw, uv_scale=(1.0, 3.6))
    b.begin(bones=w0)
    grip = (line[1] - line[0]).normalized()
    cross_ = grip.cross(n0).normalized()
    b.region = "flint"
    stone_ = [line[0] + cross_ * x * s for x in (-0.050, -0.044, -0.022, 0.0, 0.022, 0.044, 0.050)]
    b.tube(stone_, [0.010 * s, 0.0205 * s, 0.0225 * s, 0.0195 * s, 0.0225 * s, 0.0205 * s, 0.010 * s], 8, b.mat, up=n0, uv_scale=(1.0, 7.0))
    for off in (-0.008, 0.0, 0.008):  # lashed on crosswise
        b.rope([line[0] + cross_ * off * s + (grip * math.cos(a) + n0 * math.sin(a)) * 0.0225 * s for a in [TAU * i / 10 for i in range(10)]], 0.0026 * s, "thong", closed=True, sides=4)
    b.end()
    # the coil of vine on his left thigh, tied at the top to the belt
    heart, up_, found = lies(4.1, thigh * 1.12, 0.018)
    a1 = (lies(2.8, thigh * 1.05, 0.018)[0] - heart).normalized()
    a2 = up_.cross(a1).normalized()
    b.begin(bones=found)
    for k in range(5):
        r = (0.072 - 0.0035 * (k % 3)) * s
        shift = a1 * (0.004 * math.sin(k * 2.1)) * s + a2 * (0.005 * math.cos(k * 1.7)) * s + up_ * (0.0052 * (k // 2) + 0.004 * (k % 2)) * s
        ring = []
        for i in range(20):
            t = TAU * i / 20
            ring.append(heart + shift + (a1 * math.cos(t) * 1.08 + a2 * math.sin(t) * 0.94) * r + up_ * 0.002 * math.sin(3 * t + k))
        b.rope(ring, 0.0052 * s, "vine", closed=True, sides=5, kind="cloth")
    for off in (-0.35, 0.0, 0.35):
        t = off * 0.32
        mid_ = heart + (a1 * math.cos(t) * 1.08 + a2 * math.sin(t) * 0.94) * 0.069 * s + up_ * 0.008 * s
        radial = (a1 * math.cos(t) + a2 * math.sin(t)).normalized()
        b.rope([mid_ + (radial * math.cos(a) * 0.0135 + up_ * math.sin(a) * 0.0145) * s for a in [TAU * i / 8 for i in range(8)]], 0.0024 * s, "thong", closed=True, sides=4)
    b.end()
    ends = [lies(r, thigh * 0.95, 0.026) for r in (0.7, 1.6)]
    tie = [ends[0][0], ends[1][0], heart + a1 * 0.074 * s + up_ * 0.008 * s]
    b.rope(tie, 0.0034 * s, "thong", weights=[ends[0][2], ends[1][2], found], sides=5)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    c.pale = (A, ("bone", "glow"), 0.45)
    c.bake = 0.75


# ------------------------------------------------------------------ 老周: 「原始股东」
def share4(c):
    """老周, who bought in when the company was a cave: a one-shoulder hide with real fur along its edges, his red tie on
    the bare neck, a string of teeth over it."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("share")
    surfaces(c, A, "cloth")
    hide_ = w.part("top")
    # ---- standing: fur along every edge
    b = K.Make("fur_edges", A, "ruff")
    hide_.data.calc_loop_triangles()
    cloth = BVHTree.FromPolygons([hide_.matrix_world @ v.co for v in hide_.data.vertices], [tuple(t.vertices) for t in hide_.data.loop_triangles])
    ankle = w.joint("thigh_l", rest=True).z
    for loop in F.boundary_loops(hide_):
        pts, downs, outs, wts = K.edge_frames(w, hide_, loop)
        if len(pts) < 12:
            continue
        low = sum(p.z for p in pts) / len(pts) < ankle
        free = lambda root, tip: all(cloth.ray_cast(q + (q - w.axis(q.z)).normalized() * 0.0004, (q - w.axis(q.z)).normalized(), 0.06)[0] is None for q in (root, root.lerp(tip, 0.5), tip))  # an edge under another flap has none to show
        K.fringe(b, pts, downs, outs, (0.034 if low else 0.026) * s, "ruff", spacing=0.0068, half=0.0029, layers=2, closed=True, weights=wts, wild=0.45, lift=0.16, keep_=free)
    c.add(T.finish_own(b, w), "the garment's own edge, with its weights")
    # what is under the hem: opaque, and only where the hide does not lie close over it
    shorts = F.tight_shorts(w, A.mat("cloth"), "hide_shorts", low=0.16, lift=0.0030, drop=0.05)
    K.repaint(shorts, A, "hide")
    c.notes.append(f"shorts: {K.clear_under([shorts], hide_, rim=0.012, reach=0.020, behind=0.02)} faces under the hide left out")
    c.add(K.thin(shorts, 0.6), "copy of the body's own surface")
    # ---- the tie: a band that lies on the neck, a knot, and the blade over the folds of the hide
    trunk = w.shell([w.body, w.head, hide_], without=("upperarm", "lowerarm", "hand"), rest=True)
    neck = w.joint("neck_01", rest=True).z
    b = K.Make("red_tie", A, "band")
    rows, wts = K.neck_band(w, b, "band", low=(-0.032, 0.014), top=(-0.012, 0.036), lift=0.0026, count=36, rows=3, lean=0.0, spread=0.004, edge=None, neck=0.35)
    front = min(range(len(rows[0])), key=lambda i: rows[1][i].y)
    place = (rows[0][front] + rows[-1][front]) / 2
    top = place.z - 0.012 * s
    count = 22
    mids = []
    for k in range(count):
        z = top - 0.300 * s * k / (count - 1)
        hit = trunk.front(place.x, z, 0.010)
        mids.append(hit[0] if hit else Vector((place.x, mids[-1].y if mids else place.y, z)))
    for _ in range(3):  # silk spans the hollows of the hide
        mids = [mids[0]] + [Vector((q.x, min(q.y, (p.y + 2 * q.y + r.y) / 4), q.z)) for p, q, r in zip(mids, mids[1:], mids[2:])] + [mids[-1]]
    grid = []
    for k, mid in enumerate(mids):
        t = k / (count - 1)
        half = (0.0165 + 0.0205 * min(1.0, t * 1.35)) * s * (1.0 if t < 0.89 else max(0.03, (1 - t) / 0.11))
        row = []
        for f in (-1.0, -0.5, 0.0, 0.5, 1.0):
            p = mid + Vector((half * f, 0.0016 * f * f * 2 + (0.003 * (1 - abs(f)) if t < 0.3 else 0.0), 0.004 * f * math.sin(t * 5)))
            hit = trunk.front(p.x, p.z, 0.0065)
            if hit and hit[0].y < p.y:
                p.y = hit[0].y
            row.append(p)
        grid.append(row)
    for _ in range(2):
        for r in range(1, count - 1):
            for i in range(5):
                y = (grid[r - 1][i].y + 2 * grid[r][i].y + grid[r + 1][i].y) / 4
                grid[r][i].y = min(grid[r][i].y, y)
    span = grid[-1][0].z - grid[0][0].z
    b.region = "tie"
    b.cloth(grid, lambda i, r: (0.5 + (-0.5, -0.25, 0, 0.25, 0.5)[i] * (0.45 + 0.55 * min(1.0, r / (count - 1) * 1.35)), 0.99 * r / (count - 1)))
    b.rope([row[0] for row in grid] + [row[-1] for row in reversed(grid)], 0.0014 * s, "band", closed=True, sides=4)
    b.region = "knot"
    knot = []
    for t, wide, deep in ((0.0, 0.0150, 0.010), (0.35, 0.0195, 0.014), (0.75, 0.0165, 0.013), (1.0, 0.0125, 0.008)):
        c0 = place + Vector((0, 0.002, 0.012 * s - 0.034 * s * t))
        knot.append([c0 + Vector((math.cos(a) * wide * s, -math.sin(a) * deep * s * (1.0 if math.sin(a) > 0 else 0.4), 0)) for a in [TAU * i / 12 for i in range(12)]])
    b.cloth(knot[::-1], lambda i, r: (i / 12, 1 - r / 3), closed=True)
    del span, neck
    c.add(P.finish_skinned(b, w, trunk, smooth=2, limit=P.ON_CHEST), "surface under it; the band rides on the neck")
    # ---- the teeth, lying below the band and over the tie
    pts, normals = P.necklace_path(w, w.shell([w.body, w.head, hide_], without=("upperarm", "lowerarm", "hand"), rest=True), 0.125 * s, 0.0062, 44)
    return_ = grid
    b = K.Make("tooth_string", A, "tooth")
    n = len(pts)
    mid = min(range(n), key=lambda i: pts[i].z)
    for i in range(n):  # over the tie, not through it
        near = min((q for row in return_ for q in row), key=lambda q: (q - pts[i]).length_squared)
        if abs(pts[i].x - near.x) < 0.012 and (near - pts[i]).length < 0.04 and pts[i].y > near.y - 0.005:
            pts[i].y = near.y - 0.005
    pts = [Vector((p.x, (pts[i - 1].y + 2 * p.y + pts[(i + 1) % n].y) / 4 if p.y > pts[i - 1].y else p.y, p.z)) for i, p in enumerate(pts)]
    b.rope(pts, 0.0024 * s, "thong", closed=True, sides=5)
    for off in (-8, -6, -4, -2, 0, 2, 4, 6, 8):
        i = (mid + off) % n
        o = normals[i % len(normals)]
        side = (pts[(i + 1) % n] - pts[i - 1]).normalized()
        o = (o - side * o.dot(side)).normalized()
        long = (0.040 - 0.0016 * abs(off)) * s
        b.begin(pts[i])
        drop_ = (-Z - o * (-Z).dot(o)).normalized()
        fang(b, frame(pts[i] + o * 0.0035, side, -o, -drop_), long, 0.0056 * s, curve=0.10)
        b.rope([pts[i] + side * x * 0.004 * s + o * 0.003 + drop_ * 0.003 * s for x in (-1.0, 1.0)], 0.0030 * s, "thong", sides=4)
        b.end()
    c.add(P.finish_skinned(b, w, trunk, smooth=1, limit=P.ON_CHEST), "surface under it, arms left out")
    c.pale = (A, ("tooth",), 0.45)
    c.bake = 0.75


RECIPES = {f.__name__: f for f in (method4, works4, share4)}
