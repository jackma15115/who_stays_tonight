"""The women's socialite sets, pass 4: cut on the wearer's own body and painted from one atlas per outfit, as the cosplays are.

Recipes for try_on.py. They replace the pass-3 recipes `redcarpet`, `oldmoney`, `gallery`, `firstparty`. Names, jokes and
pieces come from the table in docs/redesign/outfits.md. Never nudity: sheer stockings are opaque from the top of the thigh
up, in the colour of the dress's lining, and every skirt ends above the knee.
"""
import math

from mathutils import Matrix, Vector

import fit as F
import kit as K
import pieces as P
from props_lib import ARM, X, Y, Z, facing, frame, move, resample, scale3, smooth_path
from stone import surfaces

TAU = 2 * math.pi
T = None  # try_on.py itself, set by it
ARMS_LESS = {"upperarm": 0.35, "lowerarm": 0.0, "hand": 0.0}


def strand(b, pts, normals, r, region="pearl", kind="gem", gap=1.04, weights=None):
    """Balls threaded on a path, each touching the next. (A string of pearls.)"""
    ring = [Vector(p) for p in pts] + [Vector(pts[0])]
    total = sum((q - p).length for p, q in zip(ring, ring[1:]))
    count = max(8, round(total / (2 * r * gap)))
    line = resample([Vector(p) for p in pts], count, closed=True)
    b.use(region, kind)
    for p in line:
        near = min(range(len(pts)), key=lambda i: (pts[i] - p).length_squared)
        out = normals[near % len(normals)]
        b.begin(p)
        shown = out.y < 0.15  # (those behind her neck are under fur and hair)
        b.ball(facing(p + out * r * 0.55, out), r, b.mat, 8 if shown else 4, 5 if shown else 3)
        b.end()
    b.kind = "cloth"
    return line


def frog(b, place, out, along, size, region="gold"):
    """A knotted closure: a ball in the middle, a flat loop of cord to either side."""
    side = (along - out * along.dot(out)).normalized()
    up = out.cross(side).normalized()
    at = lambda u, v, h: place + side * u * size + up * v * size + out * h
    b.begin(place)
    for d in (-1, 1):
        b.rope([at(d * u, v, 0.0022) for u, v in ((0.16, 0.0), (0.42, 0.20), (0.74, 0.27), (0.98, 0.10), (0.92, -0.16), (0.66, -0.25), (0.40, -0.16))], 0.0017, region, closed=True, sides=4)
    b.use(region, "gem")
    b.ball(facing(place + out * 0.0035, out), size * 0.17, b.mat, 8, 5)
    b.kind = "cloth"
    b.end()


def fur_wrap(b, shell, path, wide, plump, base="fur", locks="locks", across=8, lift=0.006, long=0.030, seed=4, fall=0.55, spacing=0.0100, card=None):
    """A stole of long fur along `path` (open, over the shoulders): a soft ground that is thick in its middle, and rows of
    short uneven locks over it, each row over the roots of the next. `wide(u)` its half width, `plump(u)` its height."""
    n = len(path)
    grid, outs = [], []
    for i, p in enumerate(path):
        along = (path[min(n - 1, i + 1)] - path[max(0, i - 1)]).normalized()
        out = shell.away(p) if hasattr(shell, "away") else None
        if out is None:
            near = shell.tree.find_nearest(p)
            out = (p - near[0]).normalized() if near[0] is not None and (p - near[0]).length > 1e-4 else near[1]
        out = (out - along * out.dot(along)).normalized()
        side = along.cross(out).normalized()
        row, orow = [], []
        u = i / (n - 1)
        for k in range(across):
            v = 2 * k / (across - 1) - 1
            q = p + side * v * wide(u) + out * (plump(u) * math.sqrt(max(0.0, 1 - v * v * 0.98)) - 0.010 * abs(v))
            row.append(shell.outside(q, lift + plump(u) * (1 - v * v) * 0.8, 3))
            orow.append((out + side * v * 0.8).normalized())
        grid.append(row)
        outs.append(orow)
    lines = [[grid[i][k] for i in range(n)] for k in range(across)]
    lo = [[outs[i][k] for i in range(n)] for k in range(across)]
    b.use(base, "cloth")
    b.cloth(lines, lambda c, r: (0.04 + 0.92 * ((c / (n - 1) * 3.2) % 1.0 if c else 0.0), r / (across - 1)))
    half = across // 2
    for k in range(across):
        toward = 1 if k >= half else -1
        near = lines[min(across - 1, max(0, k + toward))] if 0 <= k + toward < across else None
        downs = []
        for i in range(n):
            if near is not None:
                d = (near[i] - lines[k][i]).normalized()
            else:
                d = (lines[k][i] - lines[k - toward][i]).normalized()
            downs.append((d + Vector((0, 0, -1)) * fall).normalized())
        edge = k in (0, across - 1)
        K.fringe(b, lines[k], downs, lo[k], long * (1.15 if edge else 1.0), locks, spacing=spacing * (0.72 if edge else 1.0), layers=2 if edge else 1, half=0.0105, wild=0.62, lift=0.22 if edge else 0.34, seed=seed + k, card=card)
    for i, s_ in ((0, 1), (n - 1, -1)):  # the two ends
        way = (path[i] - path[min(n - 1, max(0, i + s_))]).normalized()
        K.fringe(b, grid[i], [way] * across, outs[i], long * 1.2, locks, spacing=0.0085, layers=3, half=0.0105, wild=0.5, lift=0.2, seed=seed + 40 + i, card=card)
    return grid


def P_spline(points, weights, count):
    """A smooth line through a few places, evenly spaced, the bone weights of the places blended along it."""
    line, blend = [], []
    n = len(points)
    for i in range(n - 1):
        p0, p1, p2, p3 = points[max(0, i - 1)], points[i], points[i + 1], points[min(n - 1, i + 2)]
        for k in range(12):
            t = k / 12
            line.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
            blend.append((i, t * t * (3 - 2 * t)))
    line.append(points[-1].copy())
    blend.append((n - 2, 1.0))
    walked = [0.0]
    for p, q in zip(line, line[1:]):
        walked.append(walked[-1] + (q - p).length)
    out, found = [], []
    j = 0
    for k in range(count):
        d = walked[-1] * k / (count - 1)
        while j < len(line) - 2 and walked[j + 1] < d:
            j += 1
        g = (d - walked[j]) / max(1e-9, walked[j + 1] - walked[j])
        out.append(line[j].lerp(line[j + 1], g))
        i, share = blend[j] if g < 0.5 else blend[j + 1]
        found.append({name: x for name in {*weights[i], *weights[i + 1]} if (x := weights[i].get(name, 0.0) * (1 - share) + weights[i + 1].get(name, 0.0) * share) > 1e-3})
    return out, found


SHELLS = 160 / 768  # one strip of fur_shell.mjs's picture


def mink(b, over_, shell, path, outs, half, thick, weights, card, lobes=2, hair=(0.0018, 0.0040, 0.0066), edge=0.010, lift=0.004, seed=4, tile=0.240, off=None):
    """A stole of sleek short fur along `path`: a plump flat roll of `lobes` pelts side by side, their dark backs and their
    sheen painted, and over its outer side three thinner and thinner shells of combed hair (`hair`: how far each stands
    off), a short nap along both edges. `card`: fur_shell.mjs's picture as (pelt's material, nap's material). `outs`: which way is off the
    body; `half(u)`, `thick(u)`: half its width and its height; `weights`: bones per place of the path."""
    walked = [0.0]
    for p, q in zip(path, path[1:]):
        walked.append(walked[-1] + (q - p).length)
    n = max(9, round(walked[-1] / (tile / 8)) + 1)
    line = resample(path, n, closed=False)
    near = [min(range(len(path)), key=lambda i: (path[i] - p).length_squared) for p in line]
    outs, weights = [outs[i] for i in near], [weights[i] for i in near]
    steps = lobes * 6
    outer = [(2 * k / steps - 1, k % 6) for k in range(steps + 1)]
    m = len(outer)
    rings, alongs, sides_, ways = [], [], [], []
    for i, p in enumerate(line):
        along = (line[min(n - 1, i + 1)] - line[max(0, i - 1)]).normalized()
        out = (outs[i] - along * outs[i].dot(along)).normalized()
        side = along.cross(out).normalized()
        u = i / (n - 1)
        h, t = half(u), thick(u)
        ring = [p + side * v * h + out * t * (math.sqrt(max(0.0, 1 - v * v)) ** 0.8 * (0.93 if k == 0 else 1.0) + 0.12) for v, k in outer]
        ring += [p + side * v * h - out * t * 0.12 for v in (0.72, 0.0, -0.72)]
        rings.append([shell.outside(q, lift, 2) for q in ring])
        alongs.append(along)
        sides_.append(side)
        ways.append(out)
    for _ in range(4):  # in a sharp bend the rings would cross and the roll fold over itself
        rings = [rings[0]] + [[(a + 2 * p + z) / 4 for a, p, z in zip(rings[r - 1], rings[r], rings[r + 1])] for r in range(1, n - 1)] + [rings[-1]]
    # rounded ends: the last ring drawn together over the end, beyond its furthest place
    caps = []
    for r, sign in ((0, -1), (n - 1, 1)):
        middle = sum(rings[r], Vector()) / len(rings[r])
        way = alongs[r] * sign
        rings[r] = [p - way * (p - middle).dot(way) for p in rings[r]]  # the end is cut straight across
        cap = [[p.lerp(middle, k) + way * far for p in rings[r]] for k, far in ((0.30, 0.014), (0.97, 0.021))]
        caps.append(cap)
    rings = caps[0][::-1] + rings + caps[1]
    pad = lambda seq: [seq[0]] * 2 + list(seq) + [seq[-1]] * 2
    weights, ways, sides_, alongs = pad(weights), pad(ways), pad(sides_), pad(alongs)
    total = len(rings)
    normals = []
    for r in range(total):
        row = []
        for k in range(m):
            down = rings[min(total - 1, r + 1)][k] - rings[max(0, r - 1)][k]
            cross = rings[r][min(m - 1, k + 1)] - rings[r][max(0, k - 1)]
            normal = cross.cross(down)
            guide = ways[r] * 0.8 + sides_[r] * outer[k][0]
            if r < 2 or r > total - 3:  # over the ends: outwards and on
                row.append((guide * 0.7 + alongs[r] * (-0.7 if r < 2 else 0.7)).normalized())
                continue
            normal = normal.normalized() if normal.length > 1e-10 else guide.normalized()
            row.append(normal if normal.dot(guide) > 0 else -normal)
        normals.append(row)
    ping = lambda r: 0.005 + 0.99 * (1 - abs(1 - (r % 16) / 8))
    b.use("fur", "fur")
    over_.use("fur", "fur")

    def sheet(b, layer, away):
        cols = m if layer else len(rings[0])
        across = [(v + 1) / 2 for v, _ in outer] + [0.86, 0.5, 0.14, 0.0]
        rows = []
        for r in range(total):
            if layer:
                rows.append([rings[r][k] + normals[r][k] * away - alongs[r] * (away * 0.5 if r < total / 2 else -away * 0.5) for k in range(m)])
            else:
                rows.append(rings[r])
        made = [[b.bm.verts.new(p) for p in row] for row in rows]
        for vrow, wt in zip(made, weights):
            for v in vrow:
                b._give(v, wt)
        faces = []
        for r in range(total - 1):
            for k in range(cols - 1 if layer else cols):
                k1 = (k + 1) % cols
                face = b.bm.faces.new((made[r][k], made[r][k1], made[r + 1][k1], made[r + 1][k]))
                for loop, (i, j) in zip(face.loops, ((k, r), (k + 1, r), (k + 1, r + 1), (k, r + 1))):
                    loop[b.uv].uv = (ping(j), 1 - SHELLS * (layer + 0.012 + 0.976 * across[i]))
                faces.append(face)
        b.straight = True
        b._paint(faces, card[1 if layer else 0], True)
        b.straight = False

    sheet(b, 0, 0.0)
    for layer, away in enumerate(hair, 1):
        sheet(over_, layer, away)
    for k in (0, m - 1):
        v = outer[k][0]
        pts = [ring[k] for ring in rings[1:-1]]
        downs, over = [], []
        for i in range(1, total - 1):
            comb = alongs[i] * (1 if i >= total / 2 else -1)
            downs.append((comb * 0.9 + sides_[i] * v * 0.5).normalized())
            over.append((ways[i] * 0.5 + sides_[i] * v).normalized())
        K.fringe(over_, pts, downs, over, edge, "fur", spacing=0.0066, layers=1, half=0.0070, weights=weights[1:-1], wild=0.30, lift=0.30, seed=seed + k, card=card[1], keep_=off, strip=(4 * SHELLS, 1.0))
    return rings


def lobes_of(w):
    """Where an earring hangs (rest pose), {side: place}: the lowest place of each ear, found as what stands furthest out
    at the side of the head between the mouth and the eyes."""
    head = [w.head.matrix_world @ v.co for v in w.head.data.vertices]
    c = w.joint("head", rest=True)
    s = P.size_of(w)
    found = {}
    for name, side in (("l", 1), ("r", -1)):
        near = [p for p in head if (p.x - c.x) * side > 0 and 0.0 < p.z - c.z < 0.13 * s]
        far = max((p.x - c.x) * side for p in near)
        ear = [p for p in near if (p.x - c.x) * side > far - 0.016 * s]
        found[name] = min(ear, key=lambda p: p.z)
    return found


def drop_earrings(b, w, s, size=0.0066, rows=(("pearl", "gem", 1.0),), hook="gold", gap=0.0035):
    """Earrings at both lobes (rest pose; follow the head): a small hook, then the stones of `rows` one under another,
    each (region, kind, its size against `size`)."""
    for side, lobe in lobes_of(w).items():
        out = X if side == "l" else -X
        at = lobe + out * 0.0035 * s + Z * 0.004 * s
        b.use(hook, "gem")
        b.tube([at, at - Z * (gap + 0.004) * s], 0.0011 * s, 4, b.mat)
        b.ball(facing(at, out), 0.0026 * s, b.mat, 6, 4)
        z = at - Z * (gap + 0.002) * s
        for region, kind, k in rows:
            r = size * k * s
            b.use(region, kind)
            z = z - Z * r
            b.ball(facing(z, out), r, b.mat, 10, 7)
            z = z - Z * r * 1.02


# ------------------------------------------------------------------ 王姐: 「老钱」
def oldmoney4(c):
    """王姐, who managed every cent of it: an emerald velvet qipao with a quiet pattern of clouds and a branch of plum
    blossom in gold thread, a standing collar, a slanting front with three knots, gold piping, a slit on her left; a cream
    fur stole, two strands of oversized pearls, a big gold brooch; sheer skin-tone stockings
    with a dark green top, black court shoes with a gold bar; tea-coloured glasses."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("qipao")
    surfaces(c, A, "velvet", "cloth", "gem", "pearl")
    # ---- standing: the body of it
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    neckline = [(-40, 17), (205, 17), (244, 22), (305, 26), (366, 22), (405, 17), (650, 17)]
    outline = neckline + [(650, 399), (-40, 399)]
    hole = K.rounded([tuple(p) for p in A.shapes["armhole"]], 3, closed=True)
    drop = K.rounded([tuple(p) for p in A.shapes["drop"]], 2, closed=True)
    b = K.Make("qipao_body", A, "bodice", "velvet")
    gaps = [drop, hole, [(610 - x, y) for x, y in hole]]
    near = lambda deg, y: F.smoothstep(4.0, 46.0, min(-K.signed(gap, K.BACK_AT + math.copysign(K.across(deg), deg), y) for gap in gaps))  # at its cut edges the cloth lies on her
    verts, chains, shell = K.body_sheet(w, b, "bodice", outline, top, 402, lift=0.0062, columns=(6.0, 12.0), step=0.0150, whole=True, holes=[hole, [(610 - x, y) for x, y in hole], drop], bridge=near, extra=lambda deg, y: -0.0024 * (1 - near(deg, y)))
    body = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(body, "surface under it")
    c.hidden += K.covered(w, [body])
    b = K.Make("qipao_trims", A, "gold", "gem")
    for chain, closed in chains:  # the piping round the armholes and the drop stands on the edge itself
        pts = [verts[i][0] for i in chain]
        if closed and len(pts) > 8:
            b.rope(resample(smooth_path(pts, 2, closed=True), min(44, len(pts)), closed=True), 0.0021 * s, "gold", closed=True, sides=5)
    slant = K.rounded([tuple(p) for p in A.shapes["slant"]], 3)
    for x, y in ((250, 142),):
        near = min(range(len(slant)), key=lambda i: (slant[i][0] - x) ** 2 + (slant[i][1] - y) ** 2)
        p0, _ = K.on_sheet(verts, K.bearing(slant[max(0, near - 1)][0]), slant[max(0, near - 1)][1])
        p1, _ = K.on_sheet(verts, K.bearing(slant[min(len(slant) - 1, near + 1)][0]), slant[min(len(slant) - 1, near + 1)][1])
        place, out = K.on_sheet(verts, K.bearing(slant[near][0]), slant[near][1])
        way = (p1 - p0).normalized()
        frog(b, place + out * 0.0012, out, way.cross(out), 0.024 * s)
    b.kind = "velvet"
    K.neck_band(w, b, "collar", low=(-0.022, 0.0), top=(0.006, 0.031), lift=0.0070, count=36, rows=5, edge=("gold", 0.0018), kind="velvet")
    c.add(P.finish_skinned(b, w, shell, smooth=1, limit=P.ON_CHEST), "surface under it; the collar turns a little with the neck")
    b = K.Make("pearl_drops", A, "pearl", "gem")
    drop_earrings(b, w, s, 0.0074, (("pearl", "pearl", 0.7), ("pearl", "pearl", 1.0)))
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- shoes: a court heel, a gold bar lying on the toe; sheer stockings with an opaque top
    shoes = T.shoes_ready(c, "leather", 0.26)
    b = K.Make("court_heels", A, "black", "gem")
    F.heels_into(b, w, shoes, b.mat, 0.056, length=0.24, width=0.60, taper=0.55, upright=1.0)
    upper = w.shell([shoes], rest=True)
    for side, (ankle, ahead, across, pts, ball_a) in F.shoe_sides(w, shoes).items():
        rows = []
        for a_off in (0.020, 0.0245, 0.0305, 0.035):
            row = []
            for k in range(9):
                x = (k / 8 - 0.5) * 0.050 * s
                q = ankle + ahead * (ball_a + a_off * s) + across * x
                hit = upper.cast(Vector((q.x, q.y, q.z + 0.12)), Vector((q.x, q.y, q.z - 0.15)), 0.3)
                p = hit[0] if hit else Vector((q.x, q.y, ankle.z))
                row.append(p + Z * (0.0010 if a_off in (0.020, 0.035) else 0.0026))
            rows.append(row)
        mark = b.mark()
        b.use("gold", "gem")
        b.cloth(rows, lambda i, k: (0.1 + 0.8 * i / 8, 0.1 + 0.8 * k / 3))
        b.weigh(mark, {f"ball_{side}": 1.0})
    c.add(T.finish_own(b, w), "bones: foot, ball")
    K.stockings(c, A, tint="#a87c5c", base=0.3, ratio=0.36, brief="lining", shod=K.in_shoe(c))
    # ---- seated: the skirt, one piece round from the slit on her left
    seat = c.seated()
    sk = F.Skirt(w, seat, top=top - 0.372 * s, length=0.90, flare=0.012, rows=11, cols=48, lift=0.0095, under=())
    last = sk.rows - 1
    b = K.Make("qipao_skirt", A, "skirt", "velvet")
    slit = 30.0

    def part(u, v):  # the edges meet down to the slit's top, then part
        open_ = F.smoothstep(0.62, 1.0, v) * 0.016
        return (open_ * (1 - u) ** 8 - open_ * u ** 8, -0.35 * F.smoothstep(0.6, 1.0, v) * (max(0.0, 1 - u * 14) ** 2 + max(0.0, 1 - (1 - u) * 14) ** 2))

    places, wts = K.skirt_patch(b, sk, 0.0, last, slit, slit + 360.0, "skirt", lift=0.0015, rows=12, cols=65, shape=part)
    rim = [row[-1] for row in places[6:]][::-1]
    wrim = [row[-1] for row in wts[6:]][::-1]
    b.rope([row[0] for row in places[6:]] + places[-1][1:-1] + rim, 0.0021 * s, "gold", weights=[row[0] for row in wts[6:]] + wts[-1][1:-1] + wrim, sides=5, kind="gem")
    K.on_cushion(b, seat)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    # ---- the stole, slipped off her shoulders: behind her back at the height of the arms' middle, round the outside of both
    # upper arms, over the crooks of the elbows, its two ends in her lap
    under = w.shell([w.body, body], without=("hand",))
    trunk = w.shell([w.body, body], without=("upperarm", "lowerarm", "hand"))
    halves = []
    for side in ("l", "r"):
        sgn = 1 if side == "l" else -1
        points = P.limb_points(w, side)
        rule = K.arm_rule(side)
        elbow = points[1]
        at = lambda t, out: P.limb_at(points, t)[0] + (Vector(out) - P.limb_at(points, t)[1] * Vector(out).dot(P.limb_at(points, t)[1])).normalized() * 0.052 * s
        z = points[0].z + (elbow.z - points[0].z) * 0.42
        back = w.axis(z).y
        mid = Vector((0, back + 0.120 * s, z - 0.012 * s))
        stops = [(mid, {"spine_02": 0.4, "spine_03": 0.6}), (Vector((sgn * 0.075 * s, back + 0.112 * s, z - 0.006 * s)), {"spine_02": 0.35, "spine_03": 0.65}),
                 (at(0.40, (sgn * 0.45, 1.0, 0.1)), {f"upperarm_{side}": 0.55, "spine_03": 0.45}), (at(0.56, (sgn * 1.0, 0.25, 0.1)), {f"upperarm_{side}": 0.95, "spine_03": 0.05}), (at(0.72, (sgn * 0.7, -0.8, 0.1)), rule(0.9)),
                 (at(0.90, (-sgn * 0.55, -0.9, 0.35)), {f"upperarm_{side}": 0.6, f"lowerarm_{side}": 0.2, "spine_02": 0.2})]
        lap = w.joint(f"thigh_{side}")
        stops += [(Vector((sgn * 0.100 * s, back - 0.150 * s, elbow.z - 0.030 * s)), {f"upperarm_{side}": 0.25, "spine_02": 0.75}), (Vector((sgn * 0.088 * s, back - 0.185 * s, lap.z + 0.135 * s)), {"spine_01": 1.0}),
                  (Vector((sgn * 0.090 * s, back - 0.270 * s, lap.z + 0.105 * s)), {"spine_01": 0.6, "pelvis": 0.4})]
        halves.append(stops)
    stops = halves[1][:0:-1] + halves[0]
    path, wts = P_spline([p for p, _ in stops], [x for _, x in stops], 90)
    outs = []
    for i, p in enumerate(path):
        path[i] = p = under.outside(p, 0.010, 3)
    path = smooth_path(path, 2, closed=False)
    for p in path:
        place, normal, _ = under.nearest(p)
        outs.append((p - place).normalized() if (p - place).length > 2e-3 else normal)
    for _ in range(6):
        outs = [(outs[max(0, i - 1)] + outs[i] + outs[min(len(outs) - 1, i + 1)]).normalized() for i in range(len(outs))]
    b = K.Make("mink_stole", A, "fur")
    soft = (K.fur_card("mink"), K.fur_card("mink", nap=True))
    for mat in soft:
        c.surface(mat, "satin", roughness=0.66, env=0.25)  # a glossy winter coat: a broad sheen, no rim of light
    ends = lambda u: F.smoothstep(0.0, 0.05, min(u, 1 - u))
    nap = K.Make("mink_nap", A, "fur")
    mink(b, nap, under, path, outs, lambda u: (0.043 + 0.016 * ends(u)) * s, lambda u: (0.018 + 0.012 * ends(u)) * s, wts, soft)
    stole, nap = T.finish_own(b, w), T.finish_own(nap, w)
    stole["shade"] = 0.7
    nap["shade_of"] = "mink_stole"
    c.add([stole, nap], "its own weights: trunk behind her and in the lap, both upper arms between")
    # ---- pearls, two strands; the brooch on her left
    trunk = w.shell([w.body, body], without=("upperarm", "lowerarm", "hand"))
    b = K.Make("pearls", A, "pearl", "gem")
    pts, normals = P.necklace_path(w, trunk, 0.088 * s, 0.0035, 44)
    strand(b, pts, normals, 0.0088 * s, kind="pearl")
    c.add(P.finish_skinned(b, w, trunk, smooth=1, limit=P.ON_CHEST), "surface under it, arms left out")
    b = K.Make("brooch", A, "petal")
    hit = trunk.front(0.052 * s, P.chest(w) + 0.004, 0.006)
    place, out = hit
    b.begin(place)
    m = facing(place + out * 0.002, out)
    K.blossom(b, m, 0.027 * s, region="petal", heart="gem", rings=((8, 1.0, 0.16, 0.0), (7, 0.72, 0.52, 0.45), (5, 0.44, 1.0, 0.2)), kind="gem", full=1.05)
    b.end()
    c.add(P.finish_skinned(b, w, trunk, limit=P.ON_CHEST), "surface under it (anchored)")
    c.pale = (A, ("pearl",), 0.5)
    c.bake = 0.7


# ------------------------------------------------------------------ evening parts all of them share
def soften_weights(obj, amount, rounds=12, top=4):
    """Blur an object's bone weights over its own surface: each round a vertex takes the share `amount(vertex)` (0 to 1)
    of its neighbours' mean, keeps its `top` largest weights and sums them to one. Returns how many vertices moved."""
    me = obj.data
    near = [[] for _ in me.vertices]
    for e in me.edges:
        a, b = e.vertices
        near[a].append(b)
        near[b].append(a)
    weights = [{g.group: g.weight for g in v.groups if g.weight > 0} for v in me.vertices]
    share = [max(0.0, min(1.0, amount(v))) for v in me.vertices]
    moved = [i for i, k in enumerate(share) if k > 1e-3 and near[i]]
    for _ in range(rounds):
        nxt = list(weights)
        for i in moved:
            k, mean = share[i], {}
            for j in near[i]:
                for g, x in weights[j].items():
                    mean[g] = mean.get(g, 0.0) + x / len(near[i])
            mix = sorted(((g, (1 - k) * weights[i].get(g, 0.0) + k * mean.get(g, 0.0)) for g in set(weights[i]) | set(mean)), key=lambda e: -e[1])[:top]
            total = sum(x for _, x in mix) or 1.0
            nxt[i] = {g: x / total for g, x in mix if x / total > 1e-4}
        weights = nxt
    for i in moved:
        for g in [g.group for g in me.vertices[i].groups]:
            obj.vertex_groups[g].remove([i])
        for g, x in weights[i].items():
            obj.vertex_groups[g].add([i], x, "REPLACE")
    return len(moved)


def long_gloves(c, atlas, upper, region="glove", kind="silk", ratio=0.42, lift=0.0011, rim=0.0016, soft=0.0):
    """Gloves of satin: the arm's own surface a hair off the skin, with the skin's own weights, from `upper` (0 the
    shoulder, 1 the elbow, 2 the wrist) down to the fingertips; the skin wholly under them is hidden. The picture: u from the
    arm's inner side to its outer side, v down its length (the region's height in mm).

    `soft` (0 to 1): the weights over the back of the wrist, the heel of the hand and the web of the thumb are blurred
    over the glove's own surface, so a bent wrist or a spread thumb bends the cloth over a longer stretch and does not
    pinch it. The skin under it is hidden, so it need not follow; the fingers, and the glove's top where skin goes on,
    keep the skin's weights."""
    w = c.w
    s = P.size_of(w)
    points = {side: [w.joint(f"{n}_{side}", rest=True) for n in ("upperarm", "lowerarm", "hand")] for side in "lr"}

    def down(p, side):
        a, e, h = points[side]
        for k, (q0, q1) in enumerate(((a, e), (e, h))):
            d = q1 - q0
            t = (p - q0).dot(d) / d.length_squared
            if t < 1.0 or k == 1:
                return k + t, (d.length * t if k == 0 else (e - a).length + d.length * t), q0 + d * t, d.normalized()

    side_of = lambda p: "l" if p.x > 0 else "r"

    def keep(p, weights):
        arm = sum(x for n, x in weights.items() if n.split("_")[0] not in ("spine", "clavicle", "neck", "head", "pelvis", "thigh", "calf", "foot", "ball"))
        return arm > 0.5 and down(p, side_of(p))[0] > upper - 0.16

    body = w.body
    table = w.weights(body)
    world = body.matrix_world
    picked = [keep(world @ v.co, table[v.index]) for v in body.data.vertices]
    obj = P.copy_shell(w, body, keep, lift, atlas.mat(kind), "gloves", decimate=ratio)
    import bmesh

    bm = bmesh.new()  # cut straight across the arm at the top
    bm.from_mesh(obj.data)
    into = obj.matrix_world.inverted()
    cut = lambda side: (points[side][0].lerp(points[side][1], upper), points[side][1] - points[side][0]) if upper < 1 else (points[side][1].lerp(points[side][2], upper - 1), points[side][2] - points[side][1])
    for side in points:
        sgn = 1 if side == "l" else -1
        faces = [f for f in bm.faces if f.calc_center_median().x * sgn > 0]
        geom = faces + list({v for f in faces for v in f.verts}) + list({x for f in faces for x in f.edges})
        place, way = cut(side)
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=into @ place, plane_no=(into.to_3x3() @ way).normalized(), clear_inner=True)
    bm.normal_update()
    for v in bm.verts:  # where skin goes on under it, it stands a little further off
        p = obj.matrix_world @ v.co
        v.co += v.normal * 0.0019 * (1 - F.smoothstep(upper + 0.10, upper + 0.24, down(p, side_of(p))[0]))
    bm.to_mesh(obj.data)
    bm.free()
    W, H = atlas.mm(region)
    start = {side: down(cut(side)[0], side)[1] for side in "lr"}
    layer = obj.data.uv_layers.active or obj.data.uv_layers.new(name="UVMap")
    layer.name = "UVMap"
    for loop in obj.data.loops:
        p = obj.matrix_world @ obj.data.vertices[loop.vertex_index].co
        side = side_of(p)
        _, run, mid, way = down(p, side)
        out = (p - mid) - way * (p - mid).dot(way)
        far = Vector((1.0 if side == "l" else -1.0, 0.0, 0.6))
        far = (far - way * far.dot(way)).normalized()
        u = 1 - math.acos(max(-1.0, min(1.0, out.normalized().dot(far)))) / math.pi if out.length > 1e-5 else 0.5
        layer.data[loop.index].uv = atlas.uv(region, 0.02 + 0.96 * u, max(0.004, min(0.996, (run - start[side]) / s * 1000 / H)))
    # the skin wholly under it goes
    picked = [on and down(world @ v.co, side_of(world @ v.co))[0] > upper + 0.02 for on, v in zip(picked, body.data.vertices)]
    inner = list(picked)
    for a, b in (e.vertices for e in body.data.edges):
        if not picked[a]:
            inner[b] = False
        if not picked[b]:
            inner[a] = False
    ids = body.data.attributes.get("_VID")
    c.hidden += [int(round(ids.data[i].value)) for i, on in enumerate(inner) if on]
    if soft:
        names = [g.name for g in obj.vertex_groups]
        finger = lambda n: n.split("_")[0] in ("index", "middle", "ring", "pinky")
        thumb = lambda n: n.startswith("thumb")

        def shares(v):
            wts = {names[g.group]: g.weight for g in v.groups}
            return sum(x for n, x in wts.items() if finger(n)), sum(x for n, x in wts.items() if thumb(n))

        webs = {}  # the middle of the web of each thumb: where the hand's weight and the thumb's are about even
        for v in obj.data.vertices:
            fingers, thumbs = shares(v)
            if min(thumbs, 1 - thumbs - fingers) > 0.25:
                p = obj.matrix_world @ v.co
                webs.setdefault(side_of(p), []).append(p)
        webs = {side: sum(ps, Vector()) / len(ps) for side, ps in webs.items()}

        def amount(v):
            p = obj.matrix_world @ v.co
            at = down(p, side_of(p))[0]
            fingers, thumbs = shares(v)
            wrist = F.smoothstep(upper + 0.10, upper + 0.17, at) * (1 - F.smoothstep(2.22, 2.34, at)) * (1 - F.smoothstep(0.05, 0.3, fingers + thumbs))
            # the web only on the right: the left hand holds the fan all along, and there the glove must keep to the skin (blurred, it went 5 mm into the cards)
            web = (1 - F.smoothstep(0.016 * s, 0.034 * s, (p - webs[side_of(p)]).length)) if side_of(p) in webs and side_of(p) == "r" else 0.0
            return soft * max(wrist, web * (1 - F.smoothstep(0.05, 0.3, fingers)))

        n = soften_weights(obj, amount, rounds=20)
        print("GLOVES weights blurred at", n, "points")
    c.add(obj, "copy of the arm's own surface")
    b = K.Make("glove_hems", atlas, region, kind)
    for loop in F.boundary_loops(obj):  # a rolled hem along the cut
        pts, wts = F.edge_points(w, obj, loop)
        if len(pts) > 6:
            b.rope(pts, rim * s, region, closed=True, weights=wts, sides=5, kind=kind)
    c.add(T.finish_own(b, w), "the glove's own edge")
    return obj


def cut_stone(b, m, rx, rz, deep=0.55, region="crystal", kind="crystal", sides=8, seed=0, pear=0.0):
    """A cut stone facing -Y: a flat table, a ring of facets round it, each facet flat and painted with a tone of its own.
    `pear` draws its upper end to a point."""
    ring = lambda k, y: [m @ Vector((math.sin(TAU * i / sides) * rx * k * (1 - pear * max(0.0, math.cos(TAU * i / sides)) ** 2), y, math.cos(TAU * i / sides) * rz * k * (1 + 0.25 * pear * max(0.0, math.cos(TAU * i / sides))))) for i in range(sides)]
    depth = min(rx, rz) * deep
    girdle, table = ring(1.0, 0.0), ring(0.56, -depth)
    faces = []

    def add(points, n):
        face = b.bm.faces.new([b.bm.verts.new(p) for p in points])
        u, v = ((n * 3 + seed) % 6 + 0.5) / 6, ((n * 5 + seed * 2) % 4 + 0.5) / 4
        for loop, (du, dv) in zip(face.loops, ((-0.3, -0.3), (0.3, -0.3), (0.3, 0.3), (-0.3, 0.3)) * 3):
            loop[b.uv].uv = b.atlas.uv(region, u + du / 6, v + dv / 4)
        faces.append(face)

    for i in range(sides):
        j = (i + 1) % sides
        add([girdle[i], girdle[j], table[j], table[i]], i)
    add(table, 6)
    b.straight = True
    b._paint(faces, b.atlas.mat(kind), False)
    b.straight = False


def collier(b, pts, normals, sizes, region="crystal", kind="crystal", fringe=(), gap=1.12):
    """A necklace of cut stones lying side by side along a closed path (its front the lowest place): `sizes(f)` the
    half-width at `f`, 0 in front, 1 behind; `fringe`: drops hanging from the front, lengths from the middle outwards."""
    ring = [Vector(p) for p in pts]
    low = min(range(len(ring)), key=lambda i: ring[i].z)
    ring = ring[low:] + ring[:low]
    outs = list(normals[low:]) + list(normals[:low])
    n = len(ring)
    line = [0.0]
    for i in range(n):
        line.append(line[-1] + (ring[(i + 1) % n] - ring[i]).length)
    total = line[-1]

    def at(d):
        d %= total
        i = max(k for k in range(n) if line[k] <= d + 1e-9)
        f = (d - line[i]) / max(1e-9, line[i + 1] - line[i])
        return ring[i].lerp(ring[(i + 1) % n], f), outs[i].lerp(outs[(i + 1) % n], f).normalized(), (ring[(i + 1) % n] - ring[i]).normalized()

    d, k = 0.0, 0
    while d < total / 2 - 1e-4:
        r = sizes(d / (total / 2))
        for sgn in (1, -1) if k else (1,):
            p, out, way = at(d * sgn)
            b.begin(p)
            cut_stone(b, facing(p + out * 0.0008, out, way), r, r * 1.12, seed=k * 2 + (sgn > 0), region=region, kind=kind, sides=6 if d > total * 0.3 else 8)
            b.end()
            if k < len(fringe):
                drop = fringe[k]
                q = p - Z * (r * 1.2 + drop)
                b.begin(p)
                cut_stone(b, facing(q + out * 0.0010, out, X), drop * 0.52, drop, seed=k + 3, region=region, kind=kind, pear=0.75)
                b.end()
        nxt = sizes(min(1.0, (d + 2 * r) / (total / 2)))
        d += (r + nxt) * gap
        k += 1


def without_strap(c):
    """The library's flat strapped shoe made a court shoe: the strap over the instep and its buckle cut away (rest pose)."""
    import bmesh

    w = c.w
    shoes = w.part("shoes")
    back = shoes.matrix_world
    gone = {i for part in F.islands(shoes) if len(part) < 60 for i in part}
    for side in "lr":
        ankle, ball = w.joint(f"foot_{side}", rest=True), w.joint(f"ball_{side}", rest=True)
        ahead = Vector((ball.x - ankle.x, ball.y - ankle.y, 0)).normalized()
        across = Z.cross(ahead).normalized()
        k = (ball - ankle).dot(ahead) / 0.103
        floor = min((back @ v.co).z for v in shoes.data.vertices)
        for v in shoes.data.vertices:
            p = back @ v.co
            if (p.x > 0) != (ankle.x > 0):
                continue
            along, over, up = (p - ankle).dot(ahead) / k, abs((p - ankle).dot(across)) / k, (p.z - floor) / k
            if 0.045 < along < 0.0865 and over < 0.0315 and up > 0.0495 - (along - 0.045) * 0.2:
                gone.add(v.index)
    bm = bmesh.new()
    bm.from_mesh(shoes.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index in gone], context="VERTS")
    bm.to_mesh(shoes.data)
    bm.free()
    parts = F.islands(shoes)
    print("shoe parts after the cut", sorted(len(part) for part in parts))
    ends = {i for part in parts if len(part) < 60 for i in part}  # what is left of the strap where it was sewn on
    if ends:
        bm = bmesh.new()
        bm.from_mesh(shoes.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index in ends], context="VERTS")
        bm.to_mesh(shoes.data)
        bm.free()
    w.forget(shoes)
    return len(gone) + len(ends)


def even_rim(shoes, rounds=10):
    """Where the strap was cut off, the opening has notches and stubs: its edge is evened out, so that wall and binding run in one line."""
    world, back = shoes.matrix_world, shoes.matrix_world.inverted()
    key = lambda p: (round(p.x, 5), round(p.y, 5), round(p.z, 5))
    twins = {}
    for v in shoes.data.vertices:
        twins.setdefault(key(world @ v.co), []).append(v.index)
    for loop in F.boundary_loops(shoes):
        old = [world @ shoes.data.vertices[i].co for i in loop]
        if len(old) <= 14 or max(p.z for p in old) - min(p.z for p in old) <= 0.012:
            continue
        now = [p.copy() for p in old]
        for _ in range(rounds):
            now = [p * 0.4 + (now[i - 1] + now[(i + 1) % len(now)]) * 0.3 for i, p in enumerate(now)]
        for before, after in zip(old, now):
            for i in twins.get(key(before), []):
                shoes.data.vertices[i].co = back @ after
    shoes.data.update()


def pumps(c, atlas, height=0.066, region="black", kind="gem", width=0.42, taper=0.45, gloss=0.16):
    """Court shoes for the evening: a slim heel set under a flat shoe, standing upright on the floor."""
    without_strap(c)
    shoes = T.shoes_ready(c, "leather", gloss)
    even_rim(shoes)
    c.w.forget(shoes)
    F.reset_hidden(c.manifest, "shoes")
    F.hide_under(c.manifest, c.w, "shoes", [shoes])
    b = K.Make("evening_heels", atlas, region, kind)
    F.heels_into(b, c.w, shoes, b.mat, height, length=0.21, width=width, taper=taper, upright=1.0)
    c.w.forget(shoes)
    for loop in F.boundary_loops(shoes):  # a fine binding round the opening
        pts, wts = F.edge_points(c.w, shoes, loop)
        if len(pts) > 14 and max(p.z for p in pts) - min(p.z for p in pts) > 0.012:
            b.rope(smooth_path(pts, 3, closed=True), 0.0013, region, closed=True, weights=wts, sides=4, kind=kind)
    return shoes, b


def sash(b, sheet, y0, y1, region="belt", lift=0.0034, count=72, rows=6, kind="silk", puff=0.0016, dip=0.0):
    """A draped band of satin round a sheet between two heights of its drawing: folds stand out of it."""
    grid = []
    for r in range(rows):
        v = r / (rows - 1)
        row = []
        for i in range(count + 1):
            deg = -180 + 360 * i / count
            low = dip * max(0.0, math.cos(math.radians(deg)))
            p, out = sheet.at(deg, y0 + (y1 - y0) * v + low)
            swell = math.sin(math.pi * v) ** 0.5 * puff + 0.0007 * math.sin(v * 9 + math.radians(deg) * 2)
            row.append(p + out * (lift * (0.4 + 0.6 * math.sin(math.pi * v)) + swell))
        grid.append(row)
    keep, b.kind = b.kind, kind
    b.region = region
    b.cloth(grid, lambda i, r: (i / count, r / (rows - 1)))
    b.kind = keep
    return grid


def redcarpet4(c):
    """薇薇安 on the red carpet: a long lean sheath of wine sequins hung from her neck, open in front to the breastbone, bare
    shoulders and back; a draped black satin waist with a crystal clasp; black satin gloves to above the elbow; a collier
    and a hair slide of cut crystal; and the staff card, which she still has not taken off. Black stockings with a seam behind."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("redcarpet")
    surfaces(c, A, "sequin", "silk", "cloth", "gem", "crystal")
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    right = K.rounded([tuple(p) for p in A.shapes["right"]], 4)
    left = [(610 - x, y) for x, y in right][::-1]
    outline = right + [(650, 306), (650, 402), (-40, 402), (-40, 306)] + left[:-1]
    b = K.Make("gown_body", A, "bodice", "sequin")

    def near(deg, y):  # over the breasts the cloth spans; at its cut edges, and in the hollow at the breastbone, it lies on her
        gap = K.signed(outline, K.BACK_AT + math.copysign(K.across(deg), deg), y)
        return F.smoothstep(2.0, 44.0, gap) * (0.35 + 0.65 * F.smoothstep(4.0, 24.0, abs(deg)))

    verts, chains, shell = K.body_sheet(w, b, "bodice", outline, top, 402, lift=0.0040, columns=(5.0, 11.0), step=0.0135, whole=True, bridge=near)
    sheet = K.Sheet(b.uncut)
    body = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(body, "surface under it")
    c.hidden += K.covered(w, [body])
    b = K.Make("gown_trims", A, "beads", "crystal")
    for chain, closed in chains:  # one line of beading along every cut edge
        pts = smooth_path([verts[i][0] for i in chain], 2, closed=closed)
        if len(pts) > 6:
            b.rope(resample(pts, max(12, min(64, len(pts) * 2 // 3)), closed=closed), 0.0021 * s, "beads", closed=closed, sides=4, pitch=0.23)
    sash(b, sheet, 334, 384)
    p, out = sheet.at(30, 359)  # the clasp, on her left where the folds meet
    b.begin(p)
    m = facing(p + out * 0.0075, out)
    for i in range(8):
        a = TAU * i / 8
        cut_stone(b, m @ move(math.sin(a) * 0.0165 * s, 0, math.cos(a) * 0.0165 * s), 0.0062 * s, 0.0062 * s, seed=i)
    cut_stone(b, m @ move(0, -0.002, 0), 0.0115 * s, 0.0115 * s, seed=2)
    b.end()
    c.add(P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS), "surface under it, exactly as the cloth it edges")
    # ---- the staff card: its lanyard lies on the gown along the edges of the neckline and meets under its point
    b = K.Make("staff_card", A, "strap", "cloth")
    half = K.rounded([(610, 13), (520, 15), (456, 24), (416, 40), (398, 66), (378, 110), (357, 160), (336, 206), (313, 256), (305, 266)], 5)
    line, outs = [], []
    for x, y in half[:-1] + [(610 - x, y) for x, y in half[::-1]]:
        p, out = sheet.at(max(-179.9, min(179.9, K.bearing(x))), y)
        line.append(p + out * 0.0046)
        outs.append(out)
    line = smooth_path(line, 2, closed=False)
    rows = [[], []]
    for i, p in enumerate(line):
        way = (line[min(len(line) - 1, i + 1)] - line[max(0, i - 1)]).normalized()
        side = way.cross(outs[i]).normalized()
        for k in (0, 1):
            rows[k].append(p + side * (k - 0.5) * 0.0095 * s)
    run = [0.0]
    for p, q in zip(line, line[1:]):
        run.append(run[-1] + (q - p).length)
    b.region = "strap"
    b.cloth(rows, lambda i, r: (run[i] / (0.320 * s), r))
    place, out = sheet.at(0.0, 266)
    place = place + out * 0.0046
    out = Vector((0.0, out.y, 0.15 * out.z)).normalized()
    b.begin(place)
    m = facing(place + out * 0.0030, out)
    b.use("silver", "gem")
    b.box(m @ move(0, 0, -0.006 * s), (0.011 * s, 0.004, 0.016 * s), b.mat)
    b.use("badge", "gem")
    half, tall = 0.0285 * s, 0.0855 * s
    face = [[m @ Vector((x, -0.0016, -0.013 * s - tall * v)) for x in (-half, 0, half)] for v in (0, 0.5, 1)]
    b.cloth(face, lambda i, r: (i / 2, r / 2))
    b.use("silver", "gem")
    b.box(m @ move(0, 0.0002, -0.013 * s - tall / 2), (half * 2 + 0.002, 0.0026, tall + 0.002), b.mat)
    b.end()
    c.add(P.finish_skinned(b, w, shell, smooth=1, limit=P.ON_CHEST), "surface under it")
    long_gloves(c, A, 0.40)
    shoes, b = pumps(c, A)
    c.add(T.finish_own(b, w), "bones: foot, ball")
    K.stockings(c, A, tint="#0b0b0f", base=0.8, ratio=0.36, brief="black", shod=K.in_shoe(c), seam="black")
    # ---- seated: a narrow skirt with a flounce of satin at its hem
    seat = c.seated()
    sk = F.Skirt(w, seat, top=top - 0.366 * s, length=0.95, flare=0.008, rows=13, cols=48, lift=0.0085, under=())
    b = K.Make("gown_skirt", A, "skirt", "sequin")
    places, wts = laid_skirt(b, w, sk, 13, 57)
    b.rope(places[-1][:-1], 0.0020 * s, "frill", closed=True, weights=wts[-1][:-1], sides=4, kind="silk")
    K.on_cushion(b, seat)
    skirt = T.finish_own(b, w)
    skirt["shade"] = 0.55  # sequins in full shade would glint grey
    c.add(skirt, "its own weights: trunk, then both thighs across the lap")
    # ---- a crystal slide where her hair is parted low
    skull = K.Skull(w)
    b = K.Make("hair_slide", A, "crystal", "crystal")
    for i in range(7):
        m = skull.seat(52 + i * 5.2, 50 - i * 4.6 - 1.2 * math.sin(i * 1.1), lift=0.0035, patch=9.0)
        k = (1.0 - 0.09 * abs(i - 2)) * s
        cut_stone(b, m, 0.0058 * k, 0.0064 * k, seed=i * 2 + 1)
        if i in (1, 2, 3, 4):
            cut_stone(b, m @ move(0.004 * s, 0.0004, -0.0125 * k), 0.0040 * k, 0.0066 * k, seed=i + 3, pear=0.6)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- the collier, high on the neck's base; the staff card's lanyard over everything
    trunk = w.shell([w.body, w.head, body], without=ARM)
    b = K.Make("collier", A, "crystal", "crystal")
    pts, normals = P.necklace_path(w, trunk, 0.050 * s, 0.0016, 56)
    collier(b, pts, normals, lambda f: (0.0052 - 0.0026 * f) * s, fringe=[x * s for x in (0.0120, 0.0100, 0.0082, 0.0066)])
    c.add(P.finish_skinned(b, w, trunk, limit=P.ON_CHEST), "surface under it, arms left out")
    c.pale = (A, ("crystal", "beads", "badge"), 0.35)
    c.bake = 0.7


def spanned(ring, share):
    """A closed ring of cloth drawn tight round what it holds: each place moved out towards the ring's convex outline."""
    middle = sum(ring, Vector()) / len(ring)
    n = sum((( ring[k] - middle).cross(ring[(k + 1) % len(ring)] - middle) for k in range(len(ring))), Vector()).normalized()
    e1 = (X - n * X.dot(n)).normalized()
    e2 = n.cross(e1)
    flat = [((p - middle).dot(e1), (p - middle).dot(e2)) for p in ring]
    turn = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    hull = []
    for points in (sorted(flat), sorted(flat, reverse=True)):
        half = []
        for q in points:
            while len(half) > 1 and turn(half[-2], half[-1], q) <= 0:
                half.pop()
            half.append(q)
        hull += half[:-1]
    out = []
    for p, (x, y) in zip(ring, flat):
        k = 1.0
        for a, b in zip(hull, hull[1:] + hull[:1]):  # where the ray from the middle through the place meets the outline
            dx, dy = b[0] - a[0], b[1] - a[1]
            d = x * dy - y * dx
            if abs(d) > 1e-12:
                t = (a[0] * dy - a[1] * dx) / d
                u = (a[0] * y - a[1] * x) / d
                if t > 0 and -1e-6 <= u <= 1 + 1e-6:
                    k = max(k, t)
        out.append(p + (e1 * x + e2 * y) * (k - 1) * share)
    return out


def laid_skirt(b, w, sk, rows, cols, lift=0.0010, pleats=None):
    """A skirt all round over a lap with the knees together, in the region in use: its hem evened out (no points where it falls
    off the thighs), lying across from thigh to thigh. `pleats`: (how many, how deep at the hem). Returns places and weights."""
    places, wts = sk.patch(0.0, sk.rows - 1, K.col(sk, 180.0), K.col(sk, 180.0) - sk.cols, lift, rows, cols)
    legs = w.shell([w.body], without=ARM)
    for i in range(rows // 2, rows):
        k = (i - rows // 2 + 1) / (rows - rows // 2)
        even = smooth_path(places[i][:-1], 18, closed=True)
        row = [legs.outside(q.lerp(e, k), 0.009, 2) for q, e in zip(places[i][:-1], even)]
        places[i] = row + [row[0].copy()]
    for i in range(1, rows):  # the cloth lies across from thigh to thigh, it does not go down between them as trousers do
        row = spanned(places[i][:-1], 0.92 * F.smoothstep(0.2, 3.2, i))
        places[i] = row + [row[0].copy()]
    if pleats:  # soft organ pleats, deeper towards the hem
        middle = [sum(row, Vector()) / len(row) for row in places]
        for i, row in enumerate(places):
            for j, q in enumerate(row):
                away = q - middle[i]
                away.z = 0
                row[j] = q + away.normalized() * pleats[1] * F.smoothstep(0.05, 1.0, i / (rows - 1)) * (0.5 + 0.5 * math.cos(TAU * pleats[0] * j / (cols - 1)))
    b.cloth(places, lambda i, r: (i / (cols - 1), r / (rows - 1)), weights=wts)
    return places, wts


def firstparty4(c):
    """小唐 at her first gala, in a little black dress she rented: black velvet, high round neck with a yoke of lace, a satin
    sash with a bow, a full skirt to the knee; short white satin gloves, two rows of pearls and studs, an ivory satin ribbon
    round her own ponytail; smoke-grey stockings, a low heel with one strap. The shop's tag still hangs from the armhole."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("littleblack")
    surfaces(c, A, "velvet", "silk", "cloth", "gem", "pearl")
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    neckline = [(-40, 16)] + [(305 + x, 47 - 31 * F.smoothstep(0, 210, abs(x))) for x in range(-210, 211, 15)] + [(650, 16)]
    outline = neckline + [(650, 402), (-40, 402)]
    hole = K.rounded([tuple(p) for p in A.shapes["armhole"]], 3, closed=True)
    holes = [hole, [(610 - x, y) for x, y in hole]]
    b = K.Make("lbd_body", A, "bodice", "velvet")

    def near(deg, y):
        x = K.BACK_AT + math.copysign(K.across(deg), deg)
        return F.smoothstep(4.0, 40.0, min([-K.signed(gap, x, y) for gap in holes] + [y - 40.0 if abs(deg) < 60 else 40.0]))

    verts, chains, shell = K.body_sheet(w, b, "bodice", outline, top, 402, lift=0.0050, columns=(6.0, 12.0), step=0.0145, whole=True, holes=holes, bridge=near)
    sheet = K.Sheet(b.uncut)
    body = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(body, "surface under it")
    c.hidden += K.covered(w, [body])
    b = K.Make("lbd_trims", A, "piping", "silk")
    for chain, closed in chains:  # satin piping at the neck; the armholes' is painted: a cord there stands off when the arm comes down
        pts = smooth_path([verts[i][0] for i in chain], 5, closed=closed)
        if abs(sum(p.x for p in pts) / len(pts)) > 0.03:
            continue
        if len(pts) > 6:
            b.rope(resample(pts, max(12, min(64, len(pts))), closed=closed), 0.0025 * s, "piping", closed=closed, sides=5)
    sash(b, sheet, 330, 384, region="sash")
    p, out = sheet.at(-34, 356)
    b.begin(p)
    K.ribbon_bow(b, facing(p + out * 0.0100, out), 0.104 * s, 0.056 * s, "ribbon", tails=0.105 * s, knot_region="ribbon")
    b.end()
    # the tag, on a loop of string through the armhole at her right side
    p, out = sheet.at(-46, 176)
    out = (out + Vector((0, -1, 0)) * 0.7).normalized()
    b.begin(p)
    m = facing(p + out * 0.0085, out)
    for dx in (-0.0014, 0.0014):
        b.rope([m @ Vector((dx * k, -0.001, -z * s)) for k, z in ((0.4, -0.008), (2.2, 0.006), (1.8, 0.024), (0.3, 0.0405))], 0.0007 * s, "string", sides=4, kind="cloth")
    b.use("tag", "gem")
    half, tall = 0.0240 * s, 0.0768 * s
    tag = m @ move(0, -0.0016, -0.035 * s)
    b.cloth([[tag @ Vector((x, 0.0016 * math.sin(v * 3.0), -tall * v)) for x in (-half, 0, half)] for v in (0, 0.33, 0.67, 1)], lambda i, r: (i / 2, r / 3))
    b.end()
    c.add(P.finish_skinned(b, w, w.shell([body]), smooth=0, limit=ARMS_LESS), "the dress itself, whose edges it follows")
    long_gloves(c, A, 1.80, ratio=0.45, soft=0.85)  # the wrist and the thumb bend the satin softly (see long_gloves)
    b = K.Make("pearl_studs", A, "pearl", "pearl")
    for side, lobe in lobes_of(w).items():
        out = X if side == "l" else -X
        b.ball(facing(lobe + (out * 0.0040 - Y * 0.0015) * s + Z * 0.005 * s, out), 0.0048 * s, b.mat, 8, 6)
    # the ribbon: laid over the crown behind her fringe, tied on the left with a small flat bow
    skull = K.Skull(w)
    line, ups = K.headband(b, skull, reach=84, tilt=15.0, width=0.024 * s, frill=0.0, count=34, region="ivory", lift=0.0050)
    m = skull.seat(56, 50, lift=0.011, patch=12.0)
    K.ribbon_bow(b, m @ Matrix.Rotation(math.radians(-24), 4, "Y"), 0.086 * s, 0.044 * s, "ivory", tails=0.046 * s, knot_region="ivory", plump=0.26)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- a low heel under the strapped shoe
    shoes = T.shoes_ready(c, "leather", 0.2)
    b = K.Make("low_heels", A, "black", "gem")
    F.heels_into(b, w, shoes, b.mat, 0.036, length=0.26, width=0.66, taper=0.72, upright=1.0)
    c.add(T.finish_own(b, w), "bones: foot, ball")
    K.stockings(c, A, tint="#26272d", base=0.62, ratio=0.36, brief="lining", shod=K.in_shoe(c))
    # ---- seated: a full skirt to the knee
    seat = c.seated()
    sk = F.Skirt(w, seat, top=top - 0.366 * s, length=0.97, flare=0.030, rows=13, cols=60, lift=0.0100, under=())
    b = K.Make("lbd_skirt", A, "skirt", "velvet")
    places, wts = laid_skirt(b, w, sk, 12, 73, pleats=(18, 0.0062 * s))
    b.rope(places[-1][:-1], 0.0019 * s, "piping", closed=True, weights=wts[-1][:-1], sides=4, kind="silk")
    K.on_cushion(b, seat)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    # ---- two rows of pearls over the velvet
    trunk = w.shell([w.body, w.head, body], without=ARM)
    b = K.Make("pearls", A, "pearl", "pearl")
    for drop, r_ in ((0.058, 0.0044), (0.084, 0.0050)):
        pts, normals = P.necklace_path(w, trunk, drop * s, 0.0024, 48)
        strand(b, pts, normals, r_ * s, kind="pearl")
    c.add(P.finish_skinned(b, w, trunk, smooth=1, limit=P.ON_CHEST), "surface under it, arms left out")
    c.pale = (A, ("pearl", "glove", "tag", "ivory"), 0.45)
    c.bake = 0.7


def gallery4(c):
    """可可 at the opening, there for the champagne: a slip of old champagne satin on silver chain, a loose cowl at the breast, bare
    back, the skirt wrapped over and falling to a slant; a silver cuff on her upper arm, large hoops, the cork of tonight's
    bottle on a chain, the gallery's red dot on her waist; black stockings, silver heels with an ankle strap."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("gallery")
    surfaces(c, A, "silk", "cloth", "gem")
    c.surface(A.mat("silk"), "satin", roughness=0.34, env=0.9)
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    right = K.rounded([tuple(p) for p in A.shapes["right"]], 4)
    left = [(610 - x, y) for x, y in right][::-1]
    outline = right + [(650, 302), (650, 402), (-40, 402), (-40, 302)] + left[:-1]
    b = K.Make("slip_body", A, "bodice", "silk")

    def near(deg, y):
        gap = K.signed(outline, K.BACK_AT + math.copysign(K.across(deg), deg), y)
        return max(F.smoothstep(2.0, 40.0, gap), F.smoothstep(30.0, 10.0, abs(deg)) if y < 260 else 0.0)

    verts, chains, shell = K.body_sheet(w, b, "bodice", outline, top, 402, lift=0.0042, columns=(5.0, 11.0), step=0.0135, whole=True, bridge=near)
    sheet = K.Sheet(b.uncut)
    body = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(body, "surface under it")
    c.hidden += K.covered(w, [body])
    b = K.Make("slip_cowl", A, "cowl", "silk")
    # the cowl: rows of cloth hung between the two straps, each lower than the one before, standing out in rolls
    wide, count, rows = 88.0, 25, 15
    grid = []
    for r in range(rows + 1):
        v = max(0.0, (r - 1) / (rows - 1))
        row = []
        for i in range(count):
            u = i / (count - 1) * 2 - 1
            hang_ = 1 - abs(u) ** 1.9
            y = (104 + 26 * v) + (38 + 84 * v) * hang_
            p, out = sheet.at(K.bearing(K.BACK_AT + u * (wide + 7 * v)), y + (5 if r == 0 else 0))
            roll = (0.5 + 0.5 * math.cos(TAU * 3 * v)) * (1 - 0.45 * v)
            row.append(p + out * (0.0050 + hang_ ** 0.8 * (0.0030 + 0.0105 * roll) * (1 - v ** 6) - (0.0060 * hang_ if r == 0 else 0)))
        grid.append(row)
    b.cloth(grid, lambda i, r: (i / (count - 1), max(0.0, (r - 1) / (rows - 1))))
    # ---- hung from chain: over the collarbones and round the back of her neck
    sash(b, sheet, 356, 388, region="cowl", lift=0.0105, puff=0.0012)
    b.kind = "gem"
    for sgn in (1, -1):
        line = []
        for x, y in K.rounded([(393, 108), (393, 84), (399, 58), (418, 36), (456, 22), (520, 14), (610, 12)], 4):
            p, out = sheet.at(K.bearing(K.BACK_AT + sgn * (x - K.BACK_AT)) * 0.9999, y)
            line.append(p + out * 0.0014)
        b.rope(resample(smooth_path(line, 2, closed=False), 34, closed=False), 0.0025 * s, "chain", sides=5, pitch=0.24)
        p, out = sheet.at(K.bearing(K.BACK_AT + sgn * 88), 107)
        b.use("gold", "gem")
        b.ball(facing(p + out * 0.0050, out), 0.0056 * s, b.mat, 8, 5)
    for x0 in (1, -1):  # and across the bare back
        line = []
        for k in range(12):
            deg = 104 + 76 * k / 11
            p, out = sheet.at(x0 * min(179.9, deg), 196 + 34 * math.sin(math.pi / 2 * k / 11))
            line.append(p + out * 0.0012)
        b.rope(line, 0.0019 * s, "chain", sides=4, pitch=0.24)
    # the cork
    p, out = sheet.at(0.0, 124)
    out = Vector((0.0, -1.0, 0.25)).normalized()
    links = []
    for sgn in (1, -1):
        pts = []
        for x, y in K.rounded([(610, 26), (520, 28), (440, 44), (400, 74), (356, 112), (318, 142), (305, 150)], 3)[:: 1]:
            q, o = sheet.at(K.bearing(K.BACK_AT + sgn * (x - K.BACK_AT)) * 0.9999, y)
            pts.append(q + o * (0.0020 + 0.0185 * F.smoothstep(98, 134, y)))
        links.append(pts)
    b.rope(resample(smooth_path(links[0] + links[1][::-1][1:], 1, closed=False), 58, closed=False), 0.0013 * s, "chain", sides=4, pitch=0.24)
    q = links[0][-1]
    b.begin(q)
    m = facing(q, Vector((0.0, -1.0, 0.1)))
    b.use("cork", "cloth")
    # mushroom head under its gold cap, a waist, a foot that has sprung open; about half again as large as life
    prof = ((-0.004, 0.0100), (-0.007, 0.0150), (-0.012, 0.0165), (-0.0165, 0.0160), (-0.020, 0.0143), (-0.025, 0.0146), (-0.036, 0.0172), (-0.0450, 0.0188), (-0.0468, 0.0180), (-0.0470, 0.0010))
    ring = lambda z, r_: [m @ Vector((math.sin(TAU * i / 12) * r_ * s, -math.cos(TAU * i / 12) * r_ * s, z * s)) for i in range(13)]
    b.cloth([ring(z, r_) for z, r_ in prof], lambda i, r: (abs(((i / 12 + 0.5) % 1.0) - 0.0), max(0.01, min(0.99, (prof[0][0] - prof[r][0]) / 0.0415))))
    b.use("gold", "gem")
    b.cloth([ring(z, r_) for z, r_ in ((-0.0016, 0.0030), (-0.0022, 0.0118), (-0.0050, 0.0148), (-0.0066, 0.0158))], lambda i, r: (i / 12, r / 3))
    for k in range(4):  # the wire cage
        a = TAU * (k + 0.5) / 4
        b.tube([m @ Vector((math.sin(a) * r_ * s, -math.cos(a) * r_ * s, z * s)) for z, r_ in ((-0.0066, 0.0160), (-0.0130, 0.0174), (-0.0175, 0.0166), (-0.0222, 0.0144))], 0.0006 * s, 3, b.mat)
    b.tube([m @ Vector((math.sin(TAU * k / 12) * 0.0143 * s, -math.cos(TAU * k / 12) * 0.0143 * s, -0.0225 * s)) for k in range(12)], 0.0008 * s, 3, b.mat, closed=True)
    b.end()
    # sold
    p, out = sheet.at(-31, 318)
    b.begin(p)
    m = facing(p + out * 0.0030, out)
    b.use("dot", "gem")
    disc = 0.0150 * s
    b.cloth([[m @ Vector((x * disc, 0, z * disc)) for x, z in (((i / 6) * 2 - 1, zz) for i in range(7))] if False else [m @ Vector((math.sin(TAU * i / 20) * disc * k, -0.0007 * (1 - k), math.cos(TAU * i / 20) * disc * k)) for i in range(21)] for k in (0.02, 0.96)],
            lambda i, r: (0.5 + 0.47 * (0.02, 0.96)[r] * math.sin(TAU * i / 20), 0.5 - 0.47 * (0.02, 0.96)[r] * math.cos(TAU * i / 20)))
    b.end()
    c.add(P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS), "surface under it, exactly as the cloth it edges")
    # ---- a cuff on her left upper arm, a bangle on her right wrist
    b = K.Make("gold_cuff", A, "cuff", "gem")
    arms = w.shell([w.body], only=("upperarm", "lowerarm", "hand"), rest=True)
    for side, k0, k1, n in (("l", 0.50, 0.66, 5), ("r", 1.78, 1.88, 4)):
        points = [w.joint(f"{q}_{side}", rest=True) for q in ("upperarm", "lowerarm", "hand")]
        base, far = (points[0], points[1]) if k0 < 1 else (points[1], points[2])
        way = (far - base).normalized()
        u = way.cross(Y).normalized()
        v_ = way.cross(u).normalized()
        grid = []
        for r in range(n):
            t_ = (k0 % 1) + ((k1 - k0) * r / (n - 1))
            here = base.lerp(far, t_)
            row = F.taut_ring(arms, here, u, v_, 18, 0.0022 if r in (0, n - 1) else 0.0036, rays=36, reach=0.1)
            grid.append(row + [row[0]])
        mark = b.mark()
        b.cloth(grid, lambda i, r: (i / 18, r / (n - 1)))
        b.weigh(mark, {("upperarm" if k0 < 1 else "lowerarm") + "_" + side: 1.0})
    c.add(T.finish_own(b, w), "bone: the arm it is on")
    b = K.Make("gold_drops", A, "gold", "gem")
    for side, lobe in lobes_of(w).items():
        out = X if side == "l" else -X
        at = lobe + out * 0.0035 * s + Z * 0.004 * s
        b.ball(facing(at, out), 0.0034 * s, b.mat, 6, 4)
        b.rope([at - Z * 0.002, at + out * 0.004 * s - Z * 0.014 * s], 0.0012 * s, "chain", sides=4, pitch=0.24)
        b.use("gold", "gem")
        wide, big = (out * 0.74 + Y * 0.67).normalized(), 0.0270 * s  # a large hoop, turned half to the front
        ring = [at + out * 0.006 * s - Z * (0.014 * s + big) + (wide * math.sin(TAU * k / 22) + Z * math.cos(TAU * k / 22)) * big for k in range(22)]
        b.tube(ring, 0.0021 * s, 6, b.mat, closed=True)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    shoes, b = pumps(c, A, region="gold", gloss=0.24)
    legs = w.shell([w.body], only=("thigh", "calf", "foot", "ball"), rest=True)
    for side in "lr":
        F.ankle_strap(b, w, side, b.mat, legs, buckle=b.mat, up=0.052, lift=0.0066, width=0.007)
    c.add(T.finish_own(b, w), "bones: foot, ball, calf")
    K.stockings(c, A, tint="#0b0b0f", base=0.8, ratio=0.36, brief="black", shod=K.in_shoe(c))
    # ---- seated: a narrow slip of a skirt, the pull of the drape to her left hip painted on it
    seat = c.seated()
    sk = F.Skirt(w, seat, top=top - 0.372 * s, length=0.93, flare=0.014, rows=13, cols=48, lift=0.0085, under=())
    b = K.Make("slip_skirt", A, "skirt", "silk")
    places, wts = laid_skirt(b, w, sk, 13, 57)
    b.rope(places[-1][:-1], 0.0018 * s, "lining", closed=True, weights=wts[-1][:-1], sides=4, kind="silk")
    K.on_cushion(b, seat)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    c.pale = (A, ("dot", "chain", "gold", "cuff"), 0.5)
    c.bake = 0.7


RECIPES = {f.__name__: f for f in (oldmoney4, redcarpet4, firstparty4, gallery4)}
