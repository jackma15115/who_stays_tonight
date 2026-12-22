"""The stone-age sets of pass 4 that are more than one pelt: 薇薇安, 阿杰, 王姐, 小唐, 可可. Built like those in stone.py (one atlas
each, brushes of textures/atlas/stone.mjs) with real short fur along the edges (textures/atlas/fur_shell.mjs). Names, jokes and
pieces come from the table in docs/redesign/outfits.md.

Recipes for try_on.py.
"""
import math

from mathutils import Matrix, Vector

import fit as F
import kit as K
import pieces as P
from props_lib import ARM, X, Y, Z, facing, frame, move, resample, scale3, smooth_path
from stone import ARMS_LESS, fang, knuckle, surfaces

TAU = 2 * math.pi
T = None  # try_on.py itself, set by it
DOWN = Vector((0, 0, -1))


# ------------------------------------------------------------------ fur
class Coat:
    """The soft fur of an outfit: its picture (fur_<name>.png of fur_shell.mjs) with one or two strips of cards."""

    def __init__(self, c, name, two=True, sheen=0.2):
        self.mat = K.fur_card(name, nap=True)
        c.surface(self.mat, "satin", roughness=0.72, env=sheen)
        self.tall = 896 if two else 768
        self.long = (640 / self.tall, 768 / self.tall)  # cards in the colour of the shells
        self.pelt = (768 / self.tall, 1.0)  # cards in the second colour


def across_normals(grid, outs):
    """Each place's own normal on a band that swells, on the side `outs` lies."""
    rows = len(grid)
    made = []
    for r, row in enumerate(grid):
        line = []
        for i, _ in enumerate(row):
            n = (row[min(len(row) - 1, i + 1)] - row[max(0, i - 1)]).cross(grid[min(rows - 1, r + 1)][i] - grid[max(0, r - 1)][i])
            n = n.normalized() if n.length > 1e-12 else outs[r][i]
            line.append(n if n.dot(outs[r][i]) > 0 else -n)
        made.append(line)
    return made


def plush(f, grid, outs, coat, s, hair=(0.0022, 0.0046, 0.0078, 0.0114), over=0.020, under=0.013, sag=0.5, spacing=0.0062, half=0.0082, wild=0.42, strip=None, weights=None, keep=None):
    """Thick soft fur on a band of cloth (`grid`, rows across it, its lower or outer edge last): shells combed towards that
    edge, soft clumps over both edges (`over` the outer, `under` the inner; 0 for none)."""
    rows, count = len(grid), len(grid[0]) - 1
    grid = [smooth_path(row, min(6, 2 * r), closed=False) for r, row in enumerate(grid)]
    away = [(q - p).normalized() for p, q in zip(grid[-2], grid[-1])]
    lies = lambda d, o: (d - o * d.dot(o)).normalized()  # the edges curl under: the hair there runs on over the cloth, not into it
    first, last = [lies(d, o) for d, o in zip(away, outs[0])], [lies(d, o) for d, o in zip(away, outs[-1])]
    normals = across_normals(grid, outs)
    comb = [[(d * 0.8 + DOWN * sag).normalized() for d in away] for _ in grid]
    long_ = sum((q - p).length for p, q in zip(grid[rows // 2], grid[rows // 2][1:]))
    run = [sum((grid[k + 1][count // 2] - grid[k][count // 2]).length for k in range(r)) for r in range(rows)]
    K.shells(f, grid, normals, comb, coat.mat, hair, lambda i, r: (run[r] / 0.240 + i / count * 0.35, i / count * long_ / 0.130), coat.tall, weights=weights)
    strip = strip or coat.long
    if over:
        K.fringe(f, grid[-1], [(d + lies(DOWN, o) * sag * 0.7).normalized() for d, o in zip(last, outs[-1])], outs[-1], over * s, "ruff", spacing=spacing, layers=2, wild=wild, lift=0.42, card=coat.mat, half=half, strip=strip, weights=weights and weights[-1], keep_=keep)
    if under:
        K.fringe(f, grid[0], [(o * 0.35 - d).normalized() for d, o in zip(first, outs[0])], outs[0], under * s, "ruff", spacing=spacing * 1.2, layers=1, wild=wild, lift=0.5, seed=5, card=coat.mat, half=half, strip=strip, weights=weights and weights[0])


def coat_over(f, b, verts, coat, hair=(0.0030, 0.0062, 0.0100), lean=0.8, where=None):
    """Shells of combed fur over a whole body_sheet (`b` holds its faces, `verts` its places): each layer further off along
    the sheet's own normals and further down."""
    strip = 160 / coat.tall
    ping = lambda x: 0.005 + 0.99 * (1 - abs(1 - (x % 2.0)))
    normal = [Vector() for _ in verts]
    faces = []
    b.bm.verts.index_update()
    for face in b.bm.faces:
        idx = [v.index for v in face.verts]
        if max(idx) >= len(verts):
            continue
        n = face.normal.copy() if face.normal.length > 0.5 else Vector()
        if n.length < 0.5:
            face.normal_update()
            n = face.normal.copy()
        t = math.radians(verts[idx[0]][1])
        if n.dot(-Y * math.cos(t) + X * math.sin(t)) < 0:
            n = -n
        for i in idx:
            normal[i] += n
        if where is None or where(sum(verts[i][1] for i in idx) / len(idx), sum(verts[i][2] for i in idx) / len(idx)):
            faces.append(idx)
    normal = [n.normalized() if n.length > 1e-9 else Z for n in normal]
    used = sorted({i for idx in faces for i in idx})
    for layer, away in enumerate(hair, start=1):
        made = {i: f.bm.verts.new(verts[i][0] + normal[i] * away + DOWN * away * lean) for i in used}
        new = []
        for idx in faces:
            face = f.bm.faces.new([made[i] for i in idx])
            xs = [K.BACK_AT + math.copysign(K.across(verts[i][1]), verts[i][1]) for i in idx]
            vs = [x / 130 for x in xs]
            us = [verts[i][2] / 240 for i in idx]
            u0, v0 = math.floor(min(us)), math.floor(min(vs))
            for loop, u, v in zip(face.loops, us, vs):
                loop[f.uv].uv = (ping(u), 1 - strip * (layer + 0.012 + 0.976 * ping(v)))
            new.append(face)
            del u0, v0
        f.straight = True
        f._paint(new, coat.mat, True)
        f.straight = False


# ------------------------------------------------------------------ dresses cut from a pelt
def closeness(outline, holes, middle=24.0, hollow=0.35):
    """For body_sheet's `bridge`: over the breasts the hide spans; at its cut edges and in the hollow between them it lies on her."""

    def near(deg, y):
        x = K.BACK_AT + math.copysign(K.across(deg), deg)
        gap = min([K.signed(outline, x, y)] + [-K.signed(cut, x, y) for cut in holes])
        return F.smoothstep(2.0, 44.0, gap) * (hollow + (1 - hollow) * F.smoothstep(4.0, middle, abs(deg)))

    return near


def pelt_body(c, A, name, outline, holes, height=402, lift=0.0048, hollow=0.35):
    """The upper part: returns the trimmed Make (still open, for shells), its places, edge chains, the sheet and the shell."""
    w = c.w
    s = P.size_of(w)
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    b = K.Make(name, A, "bodice", "cloth")
    verts, chains, shell = K.body_sheet(w, b, "bodice", outline, top, height, lift=lift, columns=(6.0, 12.0), step=0.0145, whole=True, holes=holes, bridge=closeness(outline, holes, hollow=hollow))
    return b, verts, chains, K.Sheet(b.uncut), shell, top


def hole_fur(f, verts, chain, coat, s, length=0.011, strip=None, spacing=0.0070, half=0.0066):
    """Short fur round an armhole: it lies out over the arm and round the edge."""
    pts = smooth_path([verts[i][0] for i in chain], 1, closed=True)
    centre = sum(pts, Vector()) / len(pts)
    side = 1.0 if centre.x > 0 else -1.0
    outs = [Vector((side, (p - centre).y * 1.5, 0.35)).normalized() for p in pts]
    ways = [(X * side * 0.75 + (p - centre).normalized() * -0.55 + DOWN * 0.15).normalized() for p in pts]
    K.fringe(f, pts, ways, outs, length * s, "ruff", closed=True, spacing=spacing, layers=2, wild=0.35, lift=0.25, card=coat.mat, half=half, strip=strip or coat.pelt)


def hem_fur(f, places, wts, seat, coat, s, length=0.022, strip=None, spacing=0.0062, layers=3, half=0.0080, lift=0.22, wild=0.32):
    """Fur along the hem of a skirt laid over a lap; what would go into the cushion is under her and left out."""
    rim, before = places[-1][:-1], places[-2][:-1]
    middle = sum(rim, Vector()) / len(rim)
    fall = [((p - q).normalized() * 0.85 + DOWN * 0.3).normalized() for p, q in zip(rim, before)]
    outs = []
    for p, d in zip(rim, fall):
        o = p - middle
        o = o - d * o.dot(d)
        outs.append(o.normalized() if o.length > 1e-6 else Z)
    clear = lambda root, tip: not (seat.over(tip, 0.01) and tip.z < seat.top + 0.012)
    K.fringe(f, rim, fall, outs, length * s, "ruff", closed=True, spacing=spacing, layers=layers, weights=wts[-1][:-1], wild=wild, lift=lift, card=coat.mat, half=half, strip=strip or coat.long, keep_=clear)


def pelt_skirt(c, A, name, top, length=0.86, flare=0.016, start=0.366, lift=0.0088, rows=12, cols=57, pleats=None):
    """A short skirt for knees together, cut from the same pelt, and an opaque layer of hide under it."""
    w = c.w
    s = P.size_of(w)
    c.standing()
    shorts = F.tight_shorts(w, A.mat("cloth"), name + "_under", low=0.13, lift=0.0030, drop=0.045)
    c.add(K.thin(K.repaint(shorts, A, "hide"), 0.45), "copy of the body's own surface")
    seat = c.seated()
    sk = F.Skirt(w, seat, top=top - start * s, length=length, flare=flare, rows=12, cols=48, lift=lift, under=())
    b = K.Make(name + "_skirt", A, "skirt", "cloth")
    from gala import laid_skirt

    places, wts = laid_skirt(b, w, sk, rows, cols, pleats=pleats)
    K.on_cushion(b, seat)
    return b, places, wts, seat, sk


def slab(b, m, outline, thick, face, body="bone", kind="cloth", bevel=0.93):
    """A flat stone or bone with its picture `face` on the side that looks along the matrix's -Y. `outline`: (x, z) places
    round it in metres, the picture fits their box."""
    xs, zs = [p[0] for p in outline], [p[1] for p in outline]
    x0, x1, z0, z1 = min(xs), max(xs), min(zs), max(zs)
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    ring = lambda k, y: [m @ Vector((cx + (x - cx) * k, y, cz + (z - cz) * k)) for x, z in outline]
    n = len(outline)
    b.region = body
    b.cloth([ring(bevel, thick / 2), ring(1.0, thick * 0.3), ring(1.0, -thick * 0.25), ring(bevel, -thick / 2)], lambda i, r: (i / n, 0.1 + 0.8 * r / 3), closed=True, kind=kind)
    b.cloth([ring(0.02, thick / 2), ring(bevel, thick / 2)], lambda i, r: (i / n, r), closed=True, kind=kind)
    b.region = face
    uv = lambda i, k: (0.5 + ((outline[i % n][0] - cx) * k) / (x1 - x0), 0.5 - ((outline[i % n][1] - cz) * k) / (z1 - z0))
    b.cloth([ring(bevel, -thick / 2), ring(0.02, -thick / 2 - 0.0002)], lambda i, r: uv(i, (bevel, 0.02)[r]), closed=True, kind=kind)


def rough_card(half, tall, corner=0.12, wobble=0.03, seed=3, count=24):
    """The outline of a hand-cut slab, `half` wide each way and `tall` high, its top at 0."""
    import random

    dice = random.Random(seed)
    pts = []
    for i in range(count):
        a = TAU * i / count
        c_, s_ = math.cos(a), math.sin(a)
        k = 1 / max(abs(c_), abs(s_))
        x, z = c_ * k, s_ * k
        r = math.hypot(x, z)
        soft = 1 - corner * max(0.0, r - 1.0) / 0.414
        w_ = 1 + wobble * (dice.random() - 0.5)
        pts.append((x * soft * w_ * half, (z * soft * w_ - 1) * tall / 2))
    return pts


# ------------------------------------------------------------------ 薇薇安: 「原始人事部」
def hr4(c):
    """薇薇安, who does the tribe's "optimising": a short dress cut from a leopard, two broad straps and a deep V edged with
    thick cream fur, cream fur along the hem; a plaited thong knotted round her waist; the staff card, a slab of bone with
    her likeness scratched in, on a thong round her neck; a bone through her very tidy hair; bare legs, bare feet."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("hr")
    surfaces(c, A, "cloth")
    coat = Coat(c, "hr")
    half = [tuple(p) for p in A.shapes["neck"]]
    neck = K.rounded(half + [(610 - x, y) for x, y in half[::-1][1:]], 4)
    outline = neck + [(650, 402), (-40, 402)]
    hole = K.rounded([tuple(p) for p in A.shapes["armhole"]], 3, closed=True)
    holes = [hole, [(610 - x, y) for x, y in hole]]
    b, verts, chains, sheet, shell, top = pelt_body(c, A, "hr_dress", outline, holes)
    f = K.Make("hr_fur", A, "mane")
    for chain, closed in chains:
        if closed:
            hole_fur(f, verts, chain, coat, s)
    # cream fur round the whole neckline
    line = K.rounded([p for p in half if p[0] > 0] + [(610 - x, y) for x, y in half[::-1][1:] if x > 0], 3)
    puff = lambda u, v: (0.0050 + 0.0115 * math.sin(math.pi * min(1.0, 0.10 + 0.86 * v))) * s
    grid, outs = K.laid(b, "mane", sheet, line, lambda u: 27 + 7 * math.exp(-(((u - 0.5) / 0.09) ** 2)) + 2.5 * math.sin(u * 47) + 1.8 * math.sin(u * 83 + 1), puff, rows=6)
    plush(f, grid, outs, coat, s, hair=(0.0030, 0.0070, 0.0115, 0.0165), over=0.031, under=0.019, wild=0.62, half=0.0100, spacing=0.0066)
    # the belt: a plaited thong twice round, a knot on her right, two ends with a bone bead
    for y in (362, 373):
        ring = [sheet.at(-180 + 360 * i / 44, y) for i in range(44)]
        b.rope([p + o * 0.0066 for p, o in ring], 0.0046 * s, "thong", closed=True, sides=6)
    p, out = sheet.at(-24, 367)
    b.begin(p)
    m = facing(p + out * 0.0135, out)
    b.region = "thong"
    b.ball(m @ scale3(1.25, 0.8, 1.0), 0.0098 * s, b.mat, 8, 6)
    for dx, long_, sway in ((-0.007, 0.062, -0.010), (0.006, 0.048, 0.008)):
        pts = [m @ Vector(((dx + sway * t * t) * s, -0.001 + 0.004 * t, -long_ * t * s)) for t in (0.0, 0.35, 0.7, 1.0)]
        b.rope(pts, 0.0034 * s, "thong", sides=5)
        b.region = "bone"
        b.ball(Matrix.Translation(pts[-1]) @ scale3(0.9, 0.9, 1.25), 0.0068 * s, b.mat, 7, 5)
    b.end()
    # ---- the staff card
    way = K.rounded([(2, 78), (30, 50), (60, 20), (88, 4), (140, 10), (180, 34), (218, 76), (256, 126), (298, 190)], 3)
    line = []
    for x, y in way + [(610 - x, y) for x, y in way[::-1]]:
        q, o = sheet.at(max(-179.9, min(179.9, K.bearing(x))), y)
        line.append(q + o * (0.0150 + 0.004 * F.smoothstep(60, 150, y)) * s)
    b.rope(resample(smooth_path(line, 3, closed=False), 46, closed=False), 0.0024 * s, "thong", sides=5)
    p, out = sheet.at(0.0, 196)
    p = p + out * 0.0150 * s
    b.begin(p)
    out = Vector((0.0, out.y, 0.25 * out.z)).normalized()
    m = facing(p, out)
    b.region = "thong"
    b.ball(m @ move(0, -0.001, 0.002 * s), 0.0052 * s, b.mat, 7, 5)
    slab(b, m @ move(0, -0.0010, -0.006 * s), rough_card(0.0320 * s, 0.0960 * s, seed=5), 0.0070 * s, "card")
    b.end()
    dress = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    fur = P.finish_skinned(f, w, shell, smooth=2, limit=ARMS_LESS)
    fur["shade_of"] = "hr_dress"
    c.add([dress, fur], "surface under it")
    c.hidden += K.covered(w, [dress])
    # ---- the bone in her hair, over her left ear
    skull = K.Skull(w)
    b = K.Make("hair_bone", A, "bone")
    m = skull.seat(50, 40, lift=0.0075, patch=12.0)
    knuckle(b, m @ Matrix.Rotation(math.radians(24), 4, "Y"), 0.086 * s, 0.0050 * s)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated
    b, places, wts, seat, sk = pelt_skirt(c, A, "hr", top)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    f = K.Make("hr_hem", A, "mane")
    hem_fur(f, places, wts, seat, coat, s, length=0.026)
    c.add(T.finish_own(f, w), "the hem's own weights")
    c.pale = (A, ("mane", "card", "bone"), 0.45)
    c.bake = 0.8


# ------------------------------------------------------------------ pelts thrown over the shoulders, belts, slabs hung on a thong
def rides(obj):
    """The weights of a finished piece by place: what lies on it moves exactly as it does."""
    from mathutils.kdtree import KDTree

    names = {g.index: g.name for g in obj.vertex_groups}
    tree = KDTree(len(obj.data.vertices))
    for v in obj.data.vertices:
        tree.insert(obj.matrix_world @ v.co, v.index)
    tree.balance()
    table = [{names[g.group]: g.weight for g in v.groups if g.weight > 1e-4} for v in obj.data.vertices]
    return lambda p: table[tree.find(p)[1]]


def on_grid(grid, j, k):
    """The place at column `j`, row `k` (fractions allowed) of a grid."""
    j, k = max(0.0, min(len(grid[0]) - 1.001, j)), max(0.0, min(len(grid) - 1.001, k))
    a, b = int(j), int(k)
    return grid[b][a].lerp(grid[b][a + 1], j - a).lerp(grid[b + 1][a].lerp(grid[b + 1][a + 1], j - a), k - b)


def grid_outs(grid):
    n = len(grid[0])
    middle = [sum(row, Vector()) / n for row in grid]
    return across_normals(grid, [[Vector((p.x - m.x, p.y - m.y, 0.02)).normalized() for p in row] for row, m in zip(grid, middle)])


def tufts(f, grid, outs, wts, coat, s, rows, long, strip, spacing=0.0110, half=0.0110, lift=0.30, seed=31, off=0.004):
    """Tier over tier of long clumps on a pelt, like shingles: the hair of a big animal. `rows`: at which rows of the grid
    (fractions allowed); `off`: how far above the pelt they are rooted."""
    last = len(grid) - 1
    for k, r in enumerate(rows):
        wave = [0.24 * math.sin(1.9 * j + 2.3 * k) + 0.18 * math.sin(0.83 * j + 1.1 * k * k) for j in range(len(grid[0]))]  # no rows of tiles
        line = lambda q: [on_grid(grid, j, max(0.0, min(last, q + wave[j]))) for j in range(len(grid[0]))]
        away = [(b - a).normalized() for a, b in zip(line(r - 0.6), line(r + 0.6))]
        near = min(last, round(r))
        K.fringe(f, [p + o * off * s for p, o in zip(line(r), outs[near])], [(d + DOWN * 0.25).normalized() for d in away], outs[near], long * s, "ruff", spacing=spacing, layers=1, wild=0.60, lift=lift, card=coat.mat, half=half,
                 strip=strip, weights=wts[near], seed=seed + k)


def pelt_cape(c, A, coat, name, over, top, hem, gap, long=0.034, hair=(0.0040, 0.0090, 0.0145, 0.0200), region="cape", lift=0.0105, flare=0.012, dip=0.012, rows=9, count=49, edge=0.024, half=0.0110,
              spacing=0.0072, strip=None, share=0.50, tiers=(), tuft=1.3):
    """A shaggy pelt over the shoulders, open in front (made in the wearer's pose): K.cape with fur on all of it, long clumps
    along the hem and the front edges and, at the rows `tiers`, across it. Returns (the pelt, its fur still open, grid, its
    outward directions, the weights by place)."""
    w = c.w
    s = P.size_of(w)
    b = K.Make(name, A, region)
    grid = K.cape(w, b, over, region, top, hem, gap=gap, rows=rows, count=count, lift=lift, flare=flare, dip=dip * s)
    pelt = P.finish_skinned(b, w, over, smooth=12, limit={"upperarm": share, "lowerarm": 0.0, "hand": 0.0, "to": "spine_03"})
    outs = grid_outs(grid)
    at = rides(pelt)
    wts = [[at(p) for p in row] for row in grid]
    f = K.Make(name + "_fur", A, "ruff")
    strip = strip or coat.long
    plush(f, grid, outs, coat, s, hair=hair, over=long, under=0.0, sag=0.75, spacing=spacing, half=half, wild=0.40, strip=strip, weights=wts)
    for col, sign in ((0, -1), (count - 1, 1)):  # the front edges: the hair lies down and out over them
        pts = [grid[r][col] for r in range(rows)]
        ways = []
        for r in range(rows):
            side = (grid[r][col] - grid[r][col - sign]).normalized()
            ways.append((side * 0.75 + DOWN * 0.8).normalized())
        K.fringe(f, pts, ways, [outs[r][col] for r in range(rows)], edge * s, "ruff", spacing=spacing, layers=2, wild=0.35, lift=0.35, card=coat.mat, half=half, strip=strip, weights=[wts[r][col] for r in range(rows)], seed=11 + col)
    tufts(f, grid, outs, wts, coat, s, tiers, long * 0.9, strip, spacing=spacing * tuft, half=half * 1.1, off=hair[-1] * 0.75)
    return pelt, f, grid, outs, at


def girdle(b, region, sheet, y0, y1, off, u_of, count=48, rows=4, bulge=0.0014, start=-180.0, end=180.0, closed=True):
    """A belt laid round a whole sheet between two heights of its drawing; `u_of(degrees)`: where in the picture."""
    b.region = region
    degs = [start + (end - start) * i / count for i in range(count + (0 if closed else 1))]
    grid = []
    for r in range(rows):
        v = r / (rows - 1)
        y = y0 + (y1 - y0) * v
        row = []
        for d in degs:
            p, o = sheet.at(max(-179.99, min(179.99, d)), y)
            row.append(p + o * (off + bulge * math.sin(math.pi * v)))
        grid.append(smooth_path(row, 1, closed=closed))
    b.cloth(grid, lambda i, r: (u_of(start + (end - start) * i / count), r / (rows - 1)), closed=closed)
    # its thickness: the edges turned in
    for r, sign in ((0, -1), (rows - 1, 1)):
        inner = [p + (sheet.at(max(-179.99, min(179.99, d)), y0 if r == 0 else y1)[0] - p) * 0.8 for p, d in zip(grid[r], degs)]
        pair = [inner, grid[r]] if r == 0 else [grid[r], inner]
        b.cloth(pair, lambda i, q, r=r: (u_of(start + (end - start) * i / count), 0.02 if r == 0 else 0.98), closed=closed)
    return grid


def half_way(deg):
    """u for a picture that shows a belt from one side to the other in front, and once more, mirrored, behind."""
    x = abs(deg) / 90
    return 0.5 + math.copysign(0.5 * (x if x <= 1 else 2 - x), deg)


def neck_thong(sheet, s, way, off=0.0150, count=46):
    """A thong round the neck down to a place on the breast: `way` (x, y of the drawing) on his right side, its mirror after it."""
    way = K.rounded(way, 3)
    line = []
    for x, y in way + [(610 - x, y) for x, y in way[::-1]]:
        q, o = sheet.at(max(-179.9, min(179.9, K.bearing(x))), y)
        line.append(q + o * (off + 0.004 * F.smoothstep(60, 150, y)) * s)
    return resample(smooth_path(line, 3, closed=False), count, closed=False)


def label_on(f, grid, outs, at, region, j, k, wide, tall, up, tilt=0.0, cols=5, rows=5):
    """A patch sewn on a pelt, bent as the pelt is: its middle at column `j`, row `k`; `wide`, `tall` in metres."""
    p = on_grid(grid, j, k)
    da = (on_grid(grid, j + 0.5, k) - on_grid(grid, j - 0.5, k)).length
    dk = (on_grid(grid, j, k + 0.5) - on_grid(grid, j, k - 0.5)).length
    o = outs[int(k)][int(j)]
    made = []
    for r in range(rows):
        row = []
        for i in range(cols):
            x, y = (i / (cols - 1) - 0.5) * wide, (r / (rows - 1) - 0.5) * tall
            x, y = x * math.cos(tilt) - y * math.sin(tilt), x * math.sin(tilt) + y * math.cos(tilt)
            q = on_grid(grid, j + x / da, k + y / dk)  # the columns run from the left front edge round behind: seen from outside, to the right
            row.append(q + o * up)
        made.append(row)
    f.region = region
    f.cloth(made, lambda i, r: (i / (cols - 1), r / (rows - 1)), weights=[[at(p) for _ in row] for row in made])
    return p, o


# ------------------------------------------------------------------ 王姐: 「母系社会」
def matriarch4(c):
    """王姐, who keeps the tribe's books and the tribe: a short dress with long sleeves cut from a rust-red jaguar, a dark heavy
    pelt over her shoulders, the ledger on her breast (a cord with knotted strings, some dyed, and a hide tag that says so), a
    broad belt with sums burnt in and two tally sticks stuck in it, one big bone right through her bun; her red glasses."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("matriarch")
    surfaces(c, A, "cloth")
    coat = Coat(c, "matriarch")
    half = [tuple(p) for p in A.shapes["neck"]]
    outline = K.rounded(half + [(610 - x, y) for x, y in half[::-1][1:]], 4) + [(650, 402), (-40, 402)]
    hole = K.rounded([tuple(p) for p in A.shapes["armhole"]], 3, closed=True)
    holes = [hole, [(610 - x, y) for x, y in hole]]
    b, verts, chains, sheet, shell, top = pelt_body(c, A, "clan_dress", outline, holes)
    # the belt over the waist, its two tally sticks
    girdle(b, "belt", sheet, 326, 392, 0.0125 * s, half_way)
    for deg, y, lean, tall in ((37, 330, 9, 0.088), (52, 334, 20, 0.074)):
        p, out = sheet.at(deg, y)
        b.begin(p)
        m = facing(p + out * 0.0100 * s + Z * 0.036 * s, out) @ Matrix.Rotation(math.radians(lean), 4, "Y")
        slab(b, m, rough_card(0.0105 * s, tall * s, corner=0.3, seed=int(deg)), 0.0050 * s, "tally")
        b.end()
    dress = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(dress, "surface under it")
    c.hidden += K.covered(w, [dress])
    # ---- the sleeves, on the straight arm, a short ruff of the cat's own fur at the wrist
    sleeves = []
    for side in "lr":
        arm = P.limb_shell(w, side)
        points = P.limb_points(w, side)
        b = K.Make(f"clan_sleeve_{side}", A, "sleeve")
        crease = lambda a, t: 0.0013 * s * math.sin(3 * a + 13 * t) * F.smoothstep(0.5, 0.9, t)
        K.limb_cloth(w, b, "sleeve", side, arm, [(0.10, None, 0.002), (0.24, None, 0.002), (0.42, None, 0.002), (0.62, None, 0.002), (0.80, None, 0.0025), (0.92, None, 0.003), (1.0, None, 0.003), (1.08, None, 0.003), (1.22, None, 0.003), (1.38, None, 0.003), (1.52, None, 0.003), (1.62, None, 0.003)],
                     count=16, wave=crease, lift=0.0045)
        sleeve = P.finish_skinned(b, w, arm)
        c.hidden += K.covered(w, [sleeve], through=0.004, keep=K.on_limb(w, side, 0.0, 1.45))
        f = K.Make(f"clan_wrist_{side}", A, "ruff")
        ring, wts = K.limb_cloth(w, f, "ruff", side, arm, [(1.585, None, 0.0040), (1.60, None, 0.0060), (1.625, None, 0.0045)], count=18, lift=0.0045)
        under = K.under_side(w, c.design, side)
        along = P.limb_at(points, 1.6)[1]
        middle = sum(ring[1], Vector()) / len(ring[1])
        outs = [(p - middle).normalized() for p in ring[1]]
        K.fringe(f, ring[1], [along] * len(outs), outs, 0.017 * s, "ruff", closed=True, spacing=0.0066, layers=2, wild=0.35, lift=0.28, card=coat.mat, half=0.0075, strip=coat.pelt, weights=wts[1],
                 keep_=lambda root, tip, middle=middle, under=under: (root - middle).normalized().dot(under) < 0.35)
        c.add([sleeve, P.finish_skinned(f, w, arm)], "bones: upperarm, lowerarm by place along the arm")
        sleeves.append(sleeve)
    # ---- the bone through the bun
    skull = K.Skull(w)
    b = K.Make("bun_bone", A, "bone")
    m = skull.seat(180, 27, lift=-0.024, patch=10.0)
    knuckle(b, m @ Matrix.Rotation(math.radians(33), 4, "Y"), 0.215 * s, 0.0074 * s)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated: skirt, mantle
    b, places, wts, seat, sk = pelt_skirt(c, A, "clan", top, length=0.90)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    f = K.Make("clan_hem", A, "mane")
    hem_fur(f, places, wts, seat, coat, s, length=0.022, strip=coat.pelt)
    c.add(T.finish_own(f, w), "the hem's own weights")
    over = w.shell([w.body, dress] + sleeves, without=T.FOREARM)
    neck = w.joint("neck_01")
    elbow = (w.joint("lowerarm_l") + w.joint("lowerarm_r")) / 2
    shoulder = (w.joint("upperarm_l") + w.joint("upperarm_r")) / 2
    pelt, f, grid, outs, at = pelt_cape(c, A, coat, "clan_mantle", over, neck.z + 0.012 * s, shoulder.z + (elbow.z - shoulder.z) * 0.40, gap=(20, 60), region="mane", long=0.044, tiers=(1, 3, 5), rows=8, count=41, hair=(0.0060, 0.0140, 0.0210), flare=0.016)
    c.add([pelt, T.finish_own(f, w)], "surface under it, evened out; the arms' share limited")
    ledge = w.joint("upperarm_l", rest=True).z - 0.030 * s
    print("CLEARED under the mantle", K.clear_under([dress], pelt, rim=0.045, where=lambda p: p.z > ledge and abs(p.x) > 0.055 * s), K.sink_under(sleeves, pelt))
    # ---- the ledger: a cord from one edge of the pelt to the other, its strings, the tag
    b = K.Make("ledger", A, "thong")
    front = w.shell([w.body, dress], without=ARM)

    def before(x, z, off, tall=0.0):
        """The place in front of her at a height; with `tall`: clear of everything down to there."""
        found = []
        for k in range(5 if tall else 1):
            hit = front.cast(Vector((x, -1.0, z - tall * k / 4)), Vector((x, 0.5, z - tall * k / 4)), 1.5)
            if hit:
                found.append(hit[0].y)
        return Vector((x, min(found) - off, z)) if found else None

    row = 3.3
    ends = [on_grid(grid, 0.6, row) + outs[3][0] * 0.016 * s, on_grid(grid, len(grid[0]) - 1.6, row) + outs[3][-1] * 0.016 * s]
    line, count = [], 28
    for i in range(count + 1):
        u = i / count
        p = ends[0].lerp(ends[1], u)
        p.z -= 0.034 * s * math.sin(math.pi * u) ** 0.8
        q = before(p.x, p.z, 0.0090 * s)
        line.append(p.lerp(q, F.smoothstep(0.0, 0.16, min(u, 1 - u))) if q else p)
    line = smooth_path(line, 3, closed=False)
    b.rope(line, 0.0052 * s, "thong", weights=[{"spine_03": 1.0}] * len(line), sides=6)
    import random

    dice = random.Random(8)
    strings = 15
    for n in range(strings):
        u = 0.09 + 0.82 * n / (strings - 1)
        i = u * count
        p = line[int(i)].lerp(line[int(i) + 1], i - int(i))
        if abs(u - 0.5) < 0.10:
            continue
        long_ = (0.082 + 0.058 * dice.random()) * s
        colour = ("pale", "red", "pale", "soot", "red")[n % 5]
        pts = [p + Vector((0, -0.002 * s, 0))]
        for k in range(1, 6):
            t = k / 5
            x, z = p.x + 0.004 * s * math.sin(3 * t + n), p.z - long_ * t
            q = before(x, z, 0.0070 * s)
            pts.append(Vector((x, min(q.y, pts[-1].y + 0.004) if q else pts[-1].y, z)))
        wts = [{"spine_03": 1 - 0.4 * k / 5, "spine_02": 0.4 * k / 5 + 1e-3} for k in range(6)]
        b.rope(pts, 0.0032 * s, colour, weights=wts, sides=5)
        for k in ([1, 2, 4], [1, 3, 5], [2, 3, 4], [1, 4])[n % 4]:  # the knots: that is where the sums are
            b.begin(bones=wts[k])
            b.region = colour
            b.ball(Matrix.Translation(pts[k]) @ scale3(1, 1, 1.2), 0.0068 * s, b.mat, 6, 4)
            b.end()
    p = line[count // 2]
    tall = 0.066 * s
    head, foot = before(p.x, p.z - 0.006 * s, 0.0110 * s), before(p.x, p.z - tall, 0.0110 * s)
    head.y = min(head.y, p.y - 0.004 * s)
    fall = (foot - head).normalized()
    b.begin(bones={"spine_03": 1.0})
    m = facing(head, Vector((0, fall.z, -fall.y)).normalized())
    slab(b, m, rough_card(0.0330 * s, tall, corner=0.10, seed=7), 0.0046 * s, "tag", body="hide")
    b.region = "thong"
    b.ball(m @ move(0, -0.003 * s, 0.002 * s), 0.0078 * s, b.mat, 7, 5)
    b.end()
    for i in (1, count - 1):  # a tooth at each end of the cord, where it is tied to the pelt
        b.begin(bones={"spine_03": 1.0})
        fang(b, facing(line[i] + Vector((0, -0.006, 0.002)) * s, Vector((0, -1, 0.1)).normalized()), 0.046 * s, 0.0078 * s)
        b.end()
    c.add(T.finish_own(b, w), "bones: spine_03, spine_02")
    c.pale = (A, ("tag", "tally", "bone", "tooth", "pale"), 0.45)
    c.bake = 0.7


# ------------------------------------------------------------------ 小唐: 「史前实习生」
def intern4(c):
    """小唐, new in the tribe: the fur everybody is given, in a size for a hunter: it stands up to her chin and hangs over her
    elbows, with a pale collar, two bone toggles and the label that says why; under it a high-necked hide tunic and a spotted
    skirt with a fur hem down to the knee; a small bone in her hair; bare feet."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("intern")
    surfaces(c, A, "cloth")
    coat = Coat(c, "intern")
    half = [tuple(p) for p in A.shapes["neck"]]
    outline = K.rounded(half + [(610 - x, y) for x, y in half[::-1][1:]], 4) + [(650, 402), (-40, 402)]
    hole = K.rounded([tuple(p) for p in A.shapes["armhole"]], 3, closed=True)
    b, verts, chains, sheet, shell, top = pelt_body(c, A, "intern_tunic", outline, [hole, [(610 - x, y) for x, y in hole]])
    girdle(b, "thong", sheet, 352, 372, 0.0105 * s, lambda d: 0.5 + d / 360, rows=3)
    tunic = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(tunic, "surface under it")
    c.hidden += K.covered(w, [tunic])
    skull = K.Skull(w)
    b = K.Make("small_bone", A, "bone")
    m = skull.seat(-52, 44, lift=0.0070, patch=12.0)
    knuckle(b, m @ Matrix.Rotation(math.radians(-28), 4, "Y"), 0.070 * s, 0.0046 * s)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated
    b, places, wts, seat, sk = pelt_skirt(c, A, "intern", top, length=0.92)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    f = K.Make("intern_hem", A, "ruff")
    hem_fur(f, places, wts, seat, coat, s, length=0.026)
    c.add(T.finish_own(f, w), "the hem's own weights")
    over = w.shell([w.body, tunic], without=T.FOREARM)
    neck = w.joint("neck_01")
    elbow = (w.joint("lowerarm_l") + w.joint("lowerarm_r")) / 2
    shoulder = (w.joint("upperarm_l") + w.joint("upperarm_r")) / 2
    pelt, f, grid, outs, at = pelt_cape(c, A, coat, "company_fur", over, neck.z + 0.010 * s, shoulder.z + (elbow.z - shoulder.z) * 0.90, gap=(6, 15), lift=0.0150, flare=0.032, dip=0.020, long=0.050, edge=0.026, tiers=(2.2, 3.0, 3.8, 4.6, 5.4, 6.2, 7.0), tuft=1.45, rows=9, count=41,
                                        hair=(0.0060, 0.0140), half=0.0125, spacing=0.0088, share=0.45)
    # the collar: a thick roll of pale fur, up to her chin
    n = len(grid[0])
    roll, routs = [], []
    for r in range(7):
        v = r / 6
        row, orow = [], []
        for j in range(n):
            p = on_grid(grid, j, 0.05 + 2.0 * v)
            o = outs[min(2, int(2.0 * v))][j]
            row.append(p + o * (0.012 + 0.028 * math.sin(math.pi * (0.10 + 0.86 * v))) * s + Z * 0.030 * s * (1 - v) ** 1.6)
            orow.append(o)
        roll.append(row)
        routs.append(orow)
    wts = [[at(p) for p in row] for row in roll]
    f.region = "mane"
    f.cloth(roll, lambda i, r: (i / (n - 1), 0.06 + 0.88 * r / 6), weights=wts)
    tufts(f, roll, across_normals(roll, routs), wts, coat, s, (0, 1, 2, 3, 4, 5, 6), 0.036, coat.pelt, spacing=0.0125, half=0.0115)
    for col in (0, n - 1):  # its two ends, over the opening
        K.fringe(f, [row[col] for row in roll], [(X * (-1 if col == 0 else 1) + DOWN * 0.7).normalized()] * 7, [(Vector((0, -1, 0)) + routs[r][col]).normalized() for r in range(7)], 0.026 * s, "ruff", spacing=0.0065, layers=2, wild=0.5, lift=0.4, card=coat.mat, half=0.0105,
                 strip=coat.pelt, weights=[row[col] for row in wts], seed=60 + col)
    # bone toggles where the fur meets, and the label on her right breast
    for k in (3.2, 5.1):
        a, z = on_grid(grid, 0, k), on_grid(grid, n - 1, k)
        middle = (a + z) / 2
        out = Vector((0, -1, 0.12)).normalized()
        f.begin(bones={"spine_03": 1.0})
        m = facing(middle + out * 0.026 * s, out)
        knuckle(f, m, 0.066 * s, 0.0060 * s)
        f.rope([a + out * 0.012 * s, m @ Vector((-0.012 * s, 0.006, 0)), m @ Vector((0.012 * s, 0.006, 0)), z + out * 0.012 * s], 0.0030 * s, "thong", sides=5)
        f.end()
    label_on(f, grid, outs, at, "label", n - 5.6, 5.0, 0.078 * s, 0.086 * s, 0.0310 * s, tilt=-0.09)
    c.add([pelt, T.finish_own(f, w)], "surface under it, evened out; the arms' share limited")
    c.hidden += K.covered(w, [pelt], through=0.02)
    ledge = w.joint("upperarm_l", rest=True).z - 0.030 * s
    print("CLEARED under the fur", K.clear_under([tunic], pelt, rim=0.045, where=lambda p: p.z > ledge))
    c.pale = (A, ("label", "bone", "mane"), 0.45)
    c.bake = 0.6


def ahead(front, x, z, off, wide=0.0, tall=0.0):
    """The place in front of a chest at a height, clear of everything across `wide` and down to `tall` below it."""
    found = []
    for i in range(5 if wide else 1):
        for k in range(5 if tall else 1):
            at = Vector((x + wide * (i / 4 - 0.5) if wide else x, 0.0, z - tall * k / 4))
            hit = front.cast(at + Vector((0, -1.0, 0)), at + Vector((0, 0.5, 0)), 1.5)
            if hit:
                found.append(hit[0].y)
    return Vector((x, min(found) - off, z)) if found else None


def lighter(obj, ratio):
    """Collapses a copy of a dense garment to `ratio` of its faces; weights and picture layout go along."""
    import bpy

    flat = obj.copy()
    flat.modifiers.clear()
    flat.parent = None
    bpy.context.scene.collection.objects.link(flat)
    flat.modifiers.new("Decimate", "DECIMATE").ratio = ratio
    graph = bpy.context.evaluated_depsgraph_get()
    light = bpy.data.meshes.new_from_object(flat.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
    bpy.data.objects.remove(flat)
    obj.data = light
    for poly in light.polygons:
        poly.use_smooth = True


# ------------------------------------------------------------------ 阿杰: 「刀耕火种」
def handmade4(c):
    """阿杰, who makes everything himself: the fur everybody is given, worn as a waistcoat over a hide tee, its label on the
    front; a keyboard cut out of slate on a thong round his neck; a string of teeth with a bone key in the middle; a flint
    axe stuck in his belt; torn hide trousers, bare feet, his black glasses."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("handmade")
    surfaces(c, A, "cloth")
    coat = Coat(c, "handmade")
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    # ---- the shirt: the library's, laid anew on the hide of this atlas (its own picture is one flat brown with holes in it)
    lib = w.part("top")
    # it falls as cloth on him first, as the others' garments do: smooth, it read as a moulded shell beside them (a raw hide has no hems)
    # (a jacket of the library: open in front, no neck band of its own; it hangs from the shoulders, the sleeves keep to the arms)
    from drape import drape, even_edge, fill_holes, hang, lighter, weld_short
    from usual import armpits, rims_of
    sh = w.joint("upperarm_l", rest=True)
    fill_holes(lib)
    weld_short(lib)
    lighter(lib, 0.5)  # (thinned to 0.34 afterwards in any case; at its full size the simulation ran out of time)
    w.forget(lib)
    lib = w.part("top")
    hang(c, lib, sh.z - 0.10 * s, sh.z - 0.20 * s, ease=0.007 * s, fall=0.7)
    rim, pressed = rims_of(lib), armpits(w, 0.05, 0.10)
    arm = lambda p: F.smoothstep(abs(sh.x) + 0.02 * s, abs(sh.x) + 0.08 * s, abs(p.x))
    held = lambda p: max(F.smoothstep(sh.z - 0.04 * s, sh.z + 0.02 * s, p.z), 0.9 * arm(p))
    cut = lambda p: F.smoothstep(sh.z - 0.06 * s, sh.z - 0.20 * s, p.z) * (1 - pressed(p)) * (1 - arm(p)) * F.smoothstep(0.004 * s, 0.05 * s, rim(p))
    drape(c, lib, over=[w.part("bottom")], grow=0.08, frames=70, held=held, cut=cut, bend=1.2, mass=0.32, friction=5.0,  # an old, worn hide
          stiff=lambda p: F.smoothstep(0.03 * s, 0.015 * s, rim(p)), calm=lambda p: 0.85 * pressed(p))
    for loop in F.boundary_loops(lib):
        even_edge(lib, loop, 14, 0.035 * s)
    w.forget(lib)
    lib = w.part("top")
    # under the arms the library's weights go from the arm to the chest within a finger's width, and a reach pulled the
    # hide there to four times its length (hidden by the fur waistcoat, until it moves): blurred over a palm's width
    # round each armpit, the cloth there follows the arm and the chest by halves and stretches over the whole width
    from gala import soften_weights
    groups = [g.name for g in lib.vertex_groups]

    def shares(v):
        wts = {groups[g.group]: g.weight for g in v.groups}
        return sum(x for n, x in wts.items() if n.startswith("upperarm")), sum(x for n, x in wts.items() if n.startswith(("spine", "clavicle")))

    pits = {}
    for v in lib.data.vertices:
        p = lib.matrix_world @ v.co
        if min(shares(v)) > 0.2 and p.z < sh.z - 0.02 * s:
            pits.setdefault(p.x > 0, []).append(p)
    pits = {side: sum(ps, Vector()) / len(ps) for side, ps in pits.items()}

    def under_arm(v):
        p = lib.matrix_world @ v.co
        return 0.0 if (p.x > 0) not in pits else 0.95 * (1 - F.smoothstep(0.05 * s, 0.10 * s, (p - pits[p.x > 0]).length))

    print("SLEEVES weights blurred under the arms at", soften_weights(lib, under_arm, rounds=48), "points; armpits", {k: tuple(round(x, 3) for x in v) for k, v in pits.items()})
    shoulder = abs(w.joint("upperarm_l", rest=True).x)
    marks = {side: P.limb_points(w, side) for side in "lr"}
    world = lib.matrix_world
    centre = [sum((world @ lib.data.vertices[v].co for v in poly.vertices), Vector()) / len(poly.vertices) for poly in lib.data.polygons]

    def on_trunk(p, first):
        deg = math.degrees(math.atan2(p.x, -(p.y - w.axis(p.z).y)))
        x = K.BACK_AT + math.copysign(K.across(deg), deg)
        if first is not None:
            x = min((x - 610, x, x + 610), key=lambda v: abs(v - first[0] * 610))
        return (max(0.0, min(1.0, x / 610)), max(0.0, min(1.0, (top - p.z) / s * 1000 / 500)))

    def on_sleeve(p, first):
        side = "l" if p.x > 0 else "r"
        a0, a1 = marks[side][0], marks[side][1]
        d = a1 - a0
        t = (p - a0).dot(d) / d.length_squared
        way = p - a0 - d * t
        u = 0.5 + 0.36 * math.atan2(way.y, way.z) / math.pi
        return (u if first is None or abs(u - first[0]) < 0.4 else first[0], max(0.02, min(0.98, 0.30 + 0.62 * t)))

    along_ = lambda p: (p - marks["l" if p.x > 0 else "r"][0]).dot((marks["l" if p.x > 0 else "r"][1] - marks["l" if p.x > 0 else "r"][0]).normalized()) / (marks["l"][1] - marks["l"][0]).length
    arms_ = [i for i, p in enumerate(centre) if abs(p.x) > shoulder - 0.014 * s]
    torn = 0.40  # its sleeves end in holes: from here on they are made below
    rest_ = [i for i in range(len(centre)) if i not in set(arms_)]
    arms_ = [i for i in arms_ if along_(centre[i]) < torn]
    from rich import relaid

    pieces_ = [relaid(lib, rest_, "hide_shirt", A, "shirt", "cloth", on_trunk), relaid(lib, arms_, "hide_sleeves", A, "shirt", "cloth", on_sleeve)]
    for piece in pieces_:  # the library's shirt is far finer than anything beside it
        lighter(piece, 0.34)
    c.add(pieces_, "copies of the garment, with its weights")
    for side in "lr":  # the ends of the sleeves, wide, one thickness of hide with its raw side in
        way = (marks[side][1] - marks[side][0]).normalized()
        near = [q for v in pieces_[1].data.vertices for q in [pieces_[1].matrix_world @ v.co] if (q.x > 0) == (side == "l") and torn - 0.10 < along_(q) < torn]
        reach = sorted(((q - marks[side][0]) - way * (q - marks[side][0]).dot(way)).length for q in near)
        r = reach[int(len(reach) * 0.62)] + 0.0015 * s
        b = K.Make(f"sleeve_end_{side}", A, "shirt")
        slack = lambda a, t: 0.0022 * s * math.sin(3 * a + 1.0) * F.smoothstep(torn - 0.05, 0.6, t)
        arm = P.limb_shell(w, side)
        K.limb_cloth(w, b, "shirt", side, arm, [(torn - 0.055, r - 0.0030 * s, 0.0), (torn - 0.04, r, 0.0), (torn + 0.05, r + 0.0010 * s, 0.0), (0.53, r + 0.0012 * s, 0.0), (0.60, r + 0.0020 * s, 0.0)], count=20, wave=slack, lift=0.0)
        K.limb_cloth(w, b, "hide", side, arm, [(torn + 0.04, r - 0.0030 * s, 0.0), (0.60, r + 0.0012 * s, 0.0)], count=20, wave=slack, lift=0.0, reverse=True)
        c.add(P.finish_skinned(b, w, arm), "bones: upperarm by place along the arm")
    c.hidden += K.covered(w, pieces_, rim=1, through=0.012)
    behind = {i for i, p in enumerate(centre) if p.y > w.axis(p.z).y + 0.05 * s and abs(p.x) < 0.05 * s and top - 0.30 * s < p.z < top - 0.12 * s}  # a scrap of it stays, under the fur on his back
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(lib.data)
    bmesh.ops.delete(bm, geom=[x for x in bm.faces if x.index not in behind], context="FACES")
    bm.to_mesh(lib.data)
    bm.free()
    w.forget(lib)
    c.edited.append(lib)
    print("SHIRT", len(rest_), len(arms_), "left", len(behind))
    tee = pieces_[0]
    trunk = w.shell([w.body] + pieces_, without=ARM, rest=True)
    b = K.Make("shirt_places", A, "shirt")
    K.body_sheet(w, b, "shirt", [(-40, -20), (650, -20), (650, 480), (-40, 480)], top, 430, lift=0.0050, columns=(8.0, 14.0), step=0.018, whole=True, under=pieces_)
    under = K.Sheet(b.uncut)  # only its places are wanted
    b = K.Make("hide_belt", A, "belt")
    girdle(b, "belt", under, 352, 396, 0.0060 * s, half_way)
    # the axe: a flint on a bone, stuck through the belt on his right
    p, out = under.at(K.bearing(219), 356)
    b.begin(p)
    m = facing(p + out * 0.0150 * s, out) @ Matrix.Rotation(math.radians(-9), 4, "Y")
    knuckle(b, m @ move(0, 0, 0.006 * s) @ Matrix.Rotation(math.radians(90), 4, "Y"), 0.136 * s, 0.0074 * s)
    head = [(0.058, -0.030), (0.066, -0.004), (0.060, 0.026), (0.030, 0.017), (-0.016, 0.012), (-0.028, 0.002), (-0.018, -0.011), (0.028, -0.018)]  # its edge towards the front
    slab(b, m @ move(0, -0.0050 * s, 0.047 * s), [(x * s, z * s) for x, z in head], 0.0160 * s, "flint", body="flint", bevel=0.66)
    for dx, turn_ in ((-0.004, 28), (0.0, -28), (0.004, 28)):
        ring = [Vector((math.sin(a) * math.sin(math.radians(turn_)) * 0.016 + dx, -0.005 + math.cos(a) * 0.0145, math.sin(a) * 0.0185 + 0.047)) * s for a in [TAU * i / 10 for i in range(10)]]
        b.rope([m @ q for q in ring], 0.0030 * s, "thong", closed=True, sides=4)
    b.end()
    belt = P.finish_skinned(b, w, trunk, smooth=2, limit=ARMS_LESS)
    # ---- the waistcoat
    b = K.Make("company_vest", A, "vest")
    edge = K.rounded([tuple(p) for p in A.shapes["edge"]], 3)
    gap = edge + [(610 - x, y) for x, y in edge[::-1]]
    hole = K.rounded([tuple(p) for p in A.shapes["armhole"]], 3, closed=True)
    holes = [gap, hole, [(610 - x, y) for x, y in hole]]
    outline = [(-40, 14), (650, 14), (650, 402), (-40, 402)]
    verts, chains, shell = K.body_sheet(w, b, "vest", outline, top, 402, lift=0.0150, columns=(7.5, 14.0), step=0.0190, whole=True, holes=holes, under=(tee,))
    sheet = K.Sheet(b.uncut)
    vest = P.finish_skinned(b, w, shell, smooth=3, limit=ARMS_LESS)
    f = K.Make("company_vest_fur", A, "ruff")
    for y in range(34, 402, 29):  # tier over tier, cut out where there is no cloth
        run, runs = [], []
        for i in range(73):
            deg = -126 + 252 * i / 72
            x = K.BACK_AT + math.copysign(K.across(deg), deg)
            yy = y + 7 * math.sin(1.7 * i + y) + 5 * math.sin(0.6 * i + 2 * y)
            if yy > 16 and all(K.signed(cut, x, yy) < -7 for cut in holes):
                run.append((deg, yy))
            else:
                runs.append(run)
                run = []
        for run in runs + [run]:
            if len(run) < 3:
                continue
            at = [sheet.at(d, yy) for d, yy in run]
            ways = [((sheet.at(d, min(401, yy + 12))[0] - p).normalized() + DOWN * 0.25).normalized() for (d, yy), (p, _) in zip(run, at)]
            K.fringe(f, [p + o * 0.0060 * s for p, o in at], ways, [o for _, o in at], 0.043 * s, "ruff", spacing=0.0108, layers=1, wild=0.60, lift=0.26, card=coat.mat, half=0.0125, strip=coat.long, seed=y)
    for chain, closed in chains:
        pts = [verts[i][0] for i in chain]
        ys, degs = [verts[i][2] for i in chain], [verts[i][1] for i in chain]
        if closed:
            hole_fur(f, verts, chain, coat, s, length=0.024, strip=coat.long, half=0.0100)
        elif len(pts) > 6 and max(abs(d) for d in degs) < 60:  # a front edge: the hair falls over it
            way = Vector((0.85 if pts[len(pts) // 2].x < 0 else -0.85, -0.15, -0.7)).normalized()
            K.fringe(f, smooth_path(pts, 1, closed=False), [way] * len(pts), [Vector((0, -1, 0.1)).normalized()] * len(pts), 0.028 * s, "ruff", spacing=0.0072, layers=2, wild=0.45, lift=0.30, card=coat.mat, half=0.0110, strip=coat.long, seed=9)
    low = [sheet.at(d, 398) for d in range(-126, 127, 6) if abs(K.across(d)) > 62]
    for part in ([e for e in low if e[0].x < 0], [e for e in low if e[0].x > 0]):
        K.fringe(f, [p for p, _ in part], [DOWN] * len(part), [o for _, o in part], 0.038 * s, "ruff", spacing=0.0072, layers=2, wild=0.45, lift=0.22, card=coat.mat, half=0.0115, strip=coat.long, seed=21)
    # the label
    rows = []
    for r in range(5):
        row = []
        for i in range(5):
            x, y = (i / 4 - 0.5) * 66, (r / 4 - 0.5) * 73
            p, o = sheet.at(K.bearing(203 + (x * 0.995 + y * 0.09) * 0.88), 160 + (y * 0.995 - x * 0.09) * 0.88)
            row.append(p + o * 0.0240 * s)
        rows.append(row)
    f.region = "label"
    f.cloth(rows, lambda i, r: (i / 4, r / 4))
    fur = P.finish_skinned(f, w, shell, smooth=3, limit=ARMS_LESS)
    fur["shade_of"] = "company_vest"
    c.add([vest, fur], "surface under it")
    c.add(belt, "surface under it")
    # ---- the teeth, and the key among them
    front = w.shell([w.body, tee], without=ARM, rest=True)
    b = K.Make("teeth", A, "thong")
    pts, outs = P.necklace_path(w, front, 0.108 * s, 0.0050 * s, count=48)
    b.rope(pts, 0.0024 * s, "thong", closed=True, sides=5)
    for i, long_ in ((16, 0.028), (18, 0.034), (20, 0.040), (22, 0.046), (26, 0.046), (28, 0.040), (30, 0.034), (32, 0.028)):
        b.begin(pts[i])
        out = Vector((outs[i].x * 0.6, outs[i].y, 0.1)).normalized()
        fang(b, facing(pts[i] + out * 0.004 * s, out), long_ * s, 0.0068 * s)
        b.end()
    p = pts[24]
    b.begin(p)
    key = ahead(front, p.x, p.z, 0.0100 * s, wide=0.03 * s, tall=0.034 * s)
    slab(b, facing(key, Vector((0, -1, 0.12)).normalized()), rough_card(0.0155 * s, 0.0310 * s, corner=0.16, wobble=0.015, seed=2), 0.0110 * s, "key", body="bone", bevel=0.84)
    b.end()
    # ---- the keyboard on its thong
    wide, tall = 0.160 * s, 0.068 * s
    z = top - 0.226 * s
    q = ahead(front, 0.0, z, 0.0120 * s, wide=wide, tall=tall)
    b.begin(q)
    lower = ahead(front, 0.0, z - tall, 0.0120 * s, wide=wide)
    fall = (Vector((0, max(-0.02, min(0.02, lower.y - q.y)), -tall))).normalized()
    m = facing(q, Vector((0, fall.z, -fall.y)).normalized()) @ Matrix.Rotation(math.radians(-3.0), 4, "Y")
    slab(b, m, rough_card(wide / 2, tall, corner=0.07, wobble=0.035, seed=4, count=30), 0.0120 * s, "slate", body="stone", bevel=0.955)
    ends = {}
    for side, sx in (("r", -1), ("l", 1)):  # through a hole at each upper corner
        ends[sx] = m @ Vector((sx * wide * 0.445, -0.0070 * s, -0.0050 * s))
        b.region = "thong"
        b.ball(Matrix.Translation(ends[sx]) @ scale3(1, 0.8, 1), 0.0062 * s, b.mat, 7, 5)
    b.end()
    for sx in (-1, 1):
        line = [ends[sx]]
        for x, y in ((92, 176), (88, 120), (80, 70), (84, 36), (100, 24)):
            p, o = under.at(sx * abs(K.bearing(305 - x)), y)
            line.append(p + o * 0.0045 * s)
        b.rope(resample(smooth_path(line, 2, closed=False), 18, closed=False), 0.0034 * s, "thong", sides=5)
    c.add(P.finish_skinned(b, w, front, smooth=1, limit=P.ON_CHEST), "surface under it, arms left out")
    c.pale = (A, ("label", "key", "bone", "tooth", "slate"), 0.45)
    c.bake = 0.7


# ------------------------------------------------------------------ 可可: 「壁画第八稿」
def dipped(c, A, region, deep):
    """Fingers dipped in paint: the fingers' own skin a hair further out, cut off straight where the paint ends. `deep`: finger
    ("index_r") -> where, 0 the middle joint, 1 the last one, 1.9 the tip."""
    import bmesh

    w = c.w
    s = P.size_of(w)
    body = w.body
    keep = lambda p, weights: sum(x for n, x in weights.items() if "_".join(n.split("_")[::2]) in deep and n.split("_")[1] in ("02", "03")) > 0.5
    table = w.weights(body)
    world = body.matrix_world
    obj = P.copy_shell(w, body, keep, 0.0004, A.mat("cloth"), "paint_on_fingers")
    ways = {}
    for name in deep:
        finger, side = name.split("_")
        root, last = w.joint(f"{finger}_02_{side}", rest=True), w.joint(f"{finger}_03_{side}", rest=True)
        tip = last + (last - root).normalized() * 0.024 * s
        ways[name] = (root.lerp(last, deep[name]), (last - root).normalized(), root, tip)

    def whose(p):
        def off(name):
            _, _, root, tip = ways[name]
            d = tip - root
            return (root + d * max(0.0, min(1.0, (p - root).dot(d) / d.length_squared)) - p).length

        return min((n for n in ways if n.endswith("l" if p.x > 0 else "r")), key=off)

    into = obj.matrix_world.inverted()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    of = {f: whose(obj.matrix_world @ f.calc_center_median()) for f in bm.faces}
    for name, (place, way, _, _) in ways.items():
        faces = [f for f in bm.faces if of.get(f) == name]
        geom = faces + list({v for f in faces for v in f.verts}) + list({x for f in faces for x in f.edges})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=into @ place, plane_no=(into.to_3x3() @ way).normalized(), clear_inner=True)
        of = {f: whose(obj.matrix_world @ f.calc_center_median()) for f in bm.faces}
    bm.to_mesh(obj.data)
    bm.free()
    layer = obj.data.uv_layers.active or obj.data.uv_layers.new(name="UVMap")
    layer.name = "UVMap"
    for loop in obj.data.loops:
        p = obj.matrix_world @ obj.data.vertices[loop.vertex_index].co
        place, way, _, tip = ways[whose(p)]
        far = (p - place).dot(way) / (tip - place).dot(way)  # 0 where the paint ends, 1 at the finger's tip
        around = (p - place) - way * (p - place).dot(way)
        layer.data[loop.index].uv = A.uv(region, 0.03 + 0.94 * abs(math.atan2(around.y, around.z) / math.pi), max(0.01, min(0.99, 1.0 - far)))
    under = [keep(None, table[v.index]) and (lambda e: (world @ v.co - e[0]).dot(e[1]) > 0.004)(ways[whose(world @ v.co)]) for v in body.data.vertices]
    inner = list(under)
    for a, b in (e.vertices for e in body.data.edges):
        if not under[a]:
            inner[b] = False
        if not under[b]:
            inner[a] = False
    ids = body.data.attributes.get("_VID")
    c.hidden += [int(round(ids.data[i].value)) for i, on in enumerate(inner) if on]
    c.add(obj, "copy of the fingers' own surface")


def draft4(c):
    """可可, whose wall painting is in its eighth draft: a short dress cut from a zebra, over one shoulder with the mane
    standing on it, prints of her own hand on it; round her waist the drafts, seven crossed out and the first one ringed;
    fingers dipped in ochre, two strokes of it on each cheek (skin paint, see `look`), a brush of bone in her hair."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("draft")
    surfaces(c, A, "cloth")
    coat = Coat(c, "draft")
    line = K.rounded([tuple(p) for p in A.shapes["outline"]], 4)
    outline = line + [(650, 402), (-40, 402)]
    hole = K.rounded([tuple(p) for p in A.shapes["armhole"]], 3, closed=True)
    b, verts, chains, sheet, shell, top = pelt_body(c, A, "draft_dress", outline, [hole])
    f = K.Make("draft_fur", A, "mane")
    for chain, closed in chains:
        if closed:
            hole_fur(f, verts, chain, coat, s, length=0.012, strip=coat.long)
    # the mane, standing up along the edge and over the shoulder: short on the breast, long where the neck was
    crest = K.rounded([(120, 192), (150, 194), (206, 184), (282, 151), (349, 98), (384, 62), (414, 32), (442, 23), (490, 20), (540, 23), (572, 48), (588, 90)], 4)
    at = [sheet.at(max(-179.9, min(179.9, K.bearing(x))), y) for x, y in crest]
    m = len(at)
    bands = [(0.0, 0.20, 0.013), (0.17, 0.36, 0.019), (0.32, 0.50, 0.028), (0.46, 0.64, 0.040), (0.60, 0.88, 0.052), (0.84, 1.0, 0.036)]
    for k, (off, lean) in enumerate(((-0.0050, -0.30), (0.0, 0.0), (0.0050, 0.30))):
        for a, z, long_ in bands:
            part = at[int(a * m):max(int(a * m) + 3, int(z * m) + 1)]
            if len(part) < 3:
                continue
            sides_ = [((part[min(len(part) - 1, i + 1)][0] - part[max(0, i - 1)][0]).normalized().cross(o)).normalized() for i, (_, o) in enumerate(part)]
            ways = [(o * 0.75 + Z * 0.65 + d * lean).normalized() for (_, o), d in zip(part, sides_)]
            K.fringe(f, [p + d * off * s + o * 0.001 for (p, o), d in zip(part, sides_)], ways, [d if lean >= 0 else -d for d in sides_], long_ * s, "mane", spacing=0.0060, layers=1, wild=0.26, lift=0.10, card=coat.mat, half=0.0085, strip=coat.pelt, seed=17 * k + int(100 * a))
    # ---- the drafts round her waist, tied behind with a thong
    place = lambda d: K.BACK_AT + math.copysign(K.across(d), d)
    girdle(b, "drafts", sheet, 322, 380, 0.0105 * s, lambda d: max(0.0, min(1.0, (place(d) - 65) / 480)), count=40, rows=4, start=K.bearing(65), end=K.bearing(545), closed=False)
    for y in (344, 356):
        ring = [sheet.at(d, y) for d in [K.bearing(536) + (360 - 2 * K.bearing(536)) * i / 16 for i in range(17)]]
        b.rope([p + o * 0.0080 * s for p, o in ring], 0.0036 * s, "thong", sides=5)
    p, out = sheet.at(0.0, 338)
    b.begin(p)
    out = Vector((0.0, out.y, 0.4 * out.z)).normalized()
    m = facing(p + out * 0.0155 * s, out) @ Matrix.Rotation(math.radians(4), 4, "Y")
    slab(b, m @ move(0, 0, 0.034 * s), rough_card(0.0400 * s, 0.0820 * s, corner=0.26, wobble=0.05, seed=6), 0.0036 * s, "first", body="hide", bevel=0.97)
    for sx in (-1, 1):
        b.region = "thong"
        b.ball(m @ move(sx * 0.029 * s, -0.003 * s, 0.026 * s), 0.0050 * s, b.mat, 7, 5)
    b.end()
    dress = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    fur = P.finish_skinned(f, w, shell, smooth=2, limit=ARMS_LESS)
    fur["shade_of"] = "draft_dress"
    c.add([dress, fur], "surface under it")
    c.hidden += K.covered(w, [dress])
    # ---- paint on her fingers: the whole right hand's, two of the left
    dipped(c, A, "dip", {"thumb_r": 0.92, "index_r": 0.35, "middle_r": 0.55, "ring_r": 0.85, "pinky_r": 1.0, "index_l": 0.7, "middle_l": 0.95})
    # ---- the brush in her hair
    skull = K.Skull(w)
    b = K.Make("bone_brush", A, "bone")
    m = skull.seat(-48, 42, lift=0.0080, patch=12.0) @ Matrix.Rotation(math.radians(-32), 4, "Y")
    xs = (-0.070, -0.050, -0.010, 0.030, 0.046)
    b.tube([m @ Vector((x * s, 0, 0)) for x in xs], [r * s for r in (0.0072, 0.0046, 0.0042, 0.0050, 0.0058)], 8, b.mat, up=m.to_3x3() @ Z, uv_scale=(1.0, 0.95 / 0.116 / s))
    b.ball(m @ move(-0.072 * s, 0, 0), 0.0084 * s, b.mat, 8, 5)
    b.region = "thong"
    b.rope([m @ Vector((0.040 * s + 0.010 * s * i / 14, math.cos(TAU * i / 7) * 0.0068 * s, math.sin(TAU * i / 7) * 0.0068 * s)) for i in range(15)], 0.0022 * s, "thong", sides=4)
    b.region = "bristle"
    b.tube([m @ Vector((x * s, 0, 0)) for x in (0.046, 0.058, 0.074, 0.088)], [r * s for r in (0.0062, 0.0098, 0.0086, 0.0012)], 9, b.mat, up=m.to_3x3() @ Z, uv_scale=(1.0, 0.97 / 0.042 / s))
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated
    b, places, wts, seat, sk = pelt_skirt(c, A, "draft", top)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    f = K.Make("draft_hem", A, "mane")
    hem_fur(f, places, wts, seat, coat, s, length=0.030, strip=coat.pelt)
    c.add(T.finish_own(f, w), "the hem's own weights")
    c.pale = (A, ("drafts", "first", "bone", "bodice", "skirt"), 0.35)
    c.bake = 0.8


RECIPES = {f.__name__: f for f in (hr4, matriarch4, intern4, handmade4, draft4)}
_ = (ARM, frame, coat_over, neck_thong)
