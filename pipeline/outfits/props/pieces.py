"""The pieces of the outfit line, on top of props_lib.

Rigid pieces are functions `<name>_into(b, m, ...)`: they add the piece to a Build at the frame `m`
(origin where it touches the wearer, facing -Y). Fitted pieces take a Wearer and a Shell and return an object.
All shapes are our own: plain rosettes and sparkles stand where a reference design wears a company mark.
"""
import math

from mathutils import Matrix, Vector

from props_lib import (ARM, FOREARM, LEG, M, X, Y, Z, Build, cloth, facing, frame, material, move, path_length, resample, scale3,
                       smooth_path, solid, star_points, turn, bone_into, bow_into, ram_stick_into, tooth_into, work_badge_into)

TAU = 2 * math.pi


def lin(a, b, n):
    return [a + (b - a) * i / (n - 1) for i in range(n)]


# ------------------------------------------------------------------ rigid pieces
def ring_into(b, m, inner=0.0092):
    """A plain gold signet ring: the finger runs along X, the flat table faces +Z."""
    n = 14
    pts = [m @ (Vector((0, math.cos(TAU * i / n), math.sin(TAU * i / n))) * (inner + 0.0011)) for i in range(n)]
    b.tube(pts, [0.0011 + 0.0007 * max(0.0, math.sin(TAU * i / n)) for i in range(n)], 6, M["gold"](), closed=True, up=m.to_3x3() @ X)
    b.box(m @ move(0, 0, inner + 0.0022), (0.0105, 0.0085, 0.0022), M["gold"]())
    b.box(m @ move(0, 0, inner + 0.0034), (0.0078, 0.006, 0.0006), M["gem"]())


def watch_into(b, m, wrist=(0.031, 0.024)):
    """A plain dress watch of our own design, no maker's mark: the arm runs along X, the dial faces +Z."""
    rx, rz = wrist  # half widths of the wrist: across (Y) and through (Z)
    n = 18
    loop = [Vector((0, rx * math.cos(TAU * i / n), rz * math.sin(TAU * i / n))) for i in range(n)]
    turnm = m.to_3x3()
    b.band([m @ p for p in loop], [turnm @ Vector((0, p.y / rx, p.z / rz)).normalized() for p in loop], 0.018, 0.0022, M["gold"](), closed=True)
    top = m @ move(0, 0, rz + 0.002)
    b.cone(top @ move(0, 0, 0.0035), 0.0195, 0.0195, 0.007, 14, M["gold"]())
    b.cone(top @ move(0, 0, 0.0074), 0.0185, 0.0165, 0.0012, 14, M["gold"]())  # bezel
    b.cone(top @ move(0, 0, 0.0079), 0.0158, 0.0158, 0.0008, 14, M["dial"](), smooth=False)
    for k in range(4):  # four plain batons, no numerals
        b.box(top @ turn(90 * k, "Z") @ move(0.0125, 0, 0.0085), (0.0042, 0.0011, 0.0006), M["ink"]())
    b.box(top @ move(0, 0, 0.0086) @ turn(60, "Z") @ move(0.0045, 0, 0), (0.009, 0.0012, 0.0005), M["ink"]())
    b.box(top @ move(0, 0, 0.0088) @ turn(158, "Z") @ move(0.006, 0, 0), (0.012, 0.0009, 0.0005), M["ink"]())
    b.cone(top @ move(0, -0.0212, 0.0035) @ turn(90, "X"), 0.0026, 0.0026, 0.004, 6, M["gold"]())  # crown


def brooch_into(b, m, size=1.0):
    """An oversized oval brooch: a dark red stone in a gold rim, a ring of seed pearls."""
    lie = m @ turn(90, "X")
    b.cone(lie @ scale3(1.0, 1.3, 1.0), 0.021 * size, 0.021 * size, 0.004, 14, M["gold"]())
    b.ball(lie @ move(0, 0, 0.002) @ scale3(1.0, 1.3, 0.45), 0.0155 * size, M["gem"](), 10, 5)
    for k in range(12):
        a = TAU * k / 12
        b.ball(m @ move(0.0215 * size * math.cos(a), -0.003, 0.028 * size * math.sin(a)), 0.0034 * size, M["pearl"](), 6, 4)


def horn_into(b, m, side, mat=None, rise=0.062):
    """A ribbed horn: it leaves the head going back, sweeps up and curls a little forward at the tip. `side` +1 is the wearer's left."""
    mat = mat or solid("#f4f1f6", 0.45, name="outfit_horn")
    n = 13
    pts, radii = [], []
    for i in range(n + 1):
        t = i / n
        phi = 2.0 * t
        pts.append(m @ Vector((side * (0.01 + 0.075 * math.sin(1.5 * t)), rise * math.sin(phi), rise * (1 - math.cos(phi)) + 0.012 * t)))
        radii.append((0.024 * (1 - t) ** 0.8 + 0.003) * (1.0 + (0.11 if i % 2 else -0.05)))
    b.tube(pts, radii, 7, mat, up=m.to_3x3() @ X, smooth=False)


def cat_ear_into(b, m, side, outer, inner, height=0.078):
    """A cat ear standing on the head, facing -Y: an outer triangle with a smaller inner one."""
    w = height * 0.46
    shape = lambda k: [(-w * k, 0.0), (-w * 0.62 * k, height * 0.55 * k), (side * 0.004, height * k), (w * 0.62 * k, height * 0.55 * k), (w * k, 0.0)]
    b.prism(m, shape(1.0), 0.012, outer)
    b.prism(m @ move(0, -0.0068, 0.008), shape(0.66), 0.002, inner)


def ear_fin_into(b, m, side, outer, inner):
    """A whale ear-fin on the side of the head: it points out and droops back. Front (-Y) pale, back dark."""
    shape = [(0.0, 0.024), (0.05, 0.03), (0.092, 0.008), (0.12, -0.04), (0.078, -0.03), (0.034, -0.034), (0.0, -0.026)]
    b.prism(m, [(side * x, z) for x, z in shape][::side], 0.009, outer)
    # the pale inside, set into the front: the fin reads dark outside and white inside
    middle = (0.05, -0.008)
    b.prism(m @ move(0, -0.005, 0), [(side * (middle[0] + (x - middle[0]) * 0.62), middle[1] + (z - middle[1]) * 0.62) for x, z in shape][::side], 0.002, inner)


def sparkle_into(b, m, size=0.03, mat=None):
    """A four-point sparkle of our own: a plain pearly star, a smaller one beside it."""
    mat = mat or material("outfit_sparkle", "#d9f3ff", 0.18, 0.3, "#a8e6ff", 0.6)
    b.prism(m, star_points(size, size * 0.3), 0.003, mat)
    b.prism(m @ move(size * 0.95, 0, -size * 0.55), star_points(size * 0.45, size * 0.14), 0.003, mat)


def flower_into(b, m, radius=0.046, ribbon=0.12):
    """A many-petalled orange flower with a black ribbon hanging behind it."""
    for count, r, tilt, colour, lift in ((14, radius, 18, "#e8762c", 0.0), (10, radius * 0.68, 38, "#f39a3d", 0.006), (6, radius * 0.38, 58, "#f7b765", 0.011)):
        mat = solid(colour, 0.6)
        for k in range(count):
            petal = m @ move(0, -lift, 0) @ turn(360 * k / count + count, "Y") @ turn(-tilt, "X")
            b.prism(petal, [(0.0, 0.004), (r * 0.2, r * 0.45), (r * 0.12, r * 0.92), (0.0, r), (-r * 0.12, r * 0.92), (-r * 0.2, r * 0.45)], 0.0016, mat)
    b.ball(m @ move(0, -0.012, 0), radius * 0.2, solid("#8a3d12", 0.6), 6, 4)
    if ribbon:
        black = solid("#17171a", 0.6)
        bow_into(b, m @ move(0, 0.006, -radius * 0.7), radius * 1.5, radius * 0.7, black, tails=ribbon)


def rosette_into(b, m, radius=0.03):
    """A round white rosette of our own: overlapping petals turned like a pinwheel round a pale lilac bead."""
    white = solid("#f6f4f8", 0.55, name="outfit_rosette")
    b.cone(m @ turn(90, "X"), radius, radius, 0.003, 12, white)
    for k in range(7):
        petal = m @ move(0, -0.003, 0) @ turn(360 * k / 7, "Y") @ move(0, 0, radius * 0.2) @ turn(-24, "Z")
        b.prism(petal, [(-radius * 0.34, 0.0), (-radius * 0.3, radius * 0.5), (0.0, radius * 0.78), (radius * 0.3, radius * 0.5), (radius * 0.34, 0.0)], 0.003, white)
    b.ball(m @ move(0, -0.006, 0), radius * 0.22, solid("#cfc3ea", 0.4), 6, 4)


def wing_into(b, m, side, span=0.3, mat=None):
    """A small dragon wing spread behind the shoulder: three fingers and a scalloped membrane. `side` +1 is the wearer's left."""
    mat = mat or cloth("#f4f1f6", 0.6, name="outfit_wing")
    k = span / 0.3
    shape = [(0.0, 0.0), (0.09, 0.15), (0.3, 0.2), (0.235, 0.085), (0.27, -0.02), (0.17, -0.035), (0.15, -0.125), (0.065, -0.05), (0.0, -0.045)]
    b.prism(m, [(side * x * k, z * k) for x, z in shape][::side], 0.003, mat)
    for tip in ((0.3, 0.2), (0.27, -0.02), (0.15, -0.125)):
        pts = [m @ Vector((side * x * k, -0.003, z * k)) for x, z in ((0.0, -0.01), (0.09 * 0.9, 0.15 * 0.75), tip)]
        b.tube(pts, [0.0075 * k, 0.006 * k, 0.002 * k], 5, mat, up=m.to_3x3() @ Y)


def tail_into(b, m, points, radii, mat, tip=None, sides=8):
    """A tail along `points` (in the frame `m`). `tip` paints the last third another colour."""
    pts = [m @ Vector(p) for p in points]
    cut = len(pts) * 2 // 3 if tip else len(pts)
    b.tube(pts[: cut + 1] if tip else pts, radii[: cut + 1] if tip else radii, sides, mat, up=m.to_3x3() @ Y)
    if tip:
        b.tube(pts[cut:], radii[cut:], sides, tip, up=m.to_3x3() @ Y)


def flukes_into(b, m, span, outer, under):
    """Whale tail flukes lying flat (in the frame's XY plane), notch at the back: dark above, pale below."""
    shape = [(0.0, 0.1), (0.25, 0.0), (0.5, -0.32), (0.32, -0.42), (0.12, -0.3), (0.0, -0.36), (-0.12, -0.3), (-0.32, -0.42), (-0.5, -0.32), (-0.25, 0.0)]
    b.prism(m @ turn(90, "X"), [(x * span, z * span) for x, z in shape], 0.012, under, back=outer)


def book_into(b, m, size=(0.15, 0.21, 0.032)):
    """A thick dark book lying with its cover up (+Z): gold bars where a title would be, no lettering."""
    w, h, t = size
    cover = solid("#3a1f1a", 0.6, name="outfit_book_cover")
    b.box(m, (w, h, t), cover)
    b.box(m @ move(0.004, 0, 0), (w - 0.004, h - 0.008, t - 0.006), solid("#efe6cf", 0.7, name="outfit_book_pages"))
    for y, width in ((0.045, 0.085), (0.02, 0.06)):
        b.box(m @ move(0.004, y, t / 2), (width, 0.012, 0.0008), M["gold"]())
    b.box(m @ move(0.004, -0.06, t / 2), (0.04, 0.04, 0.0008), M["gold"]())
    for y in (-0.07, 0.07):
        b.box(m @ move(-w / 2, y, 0), (0.0012, 0.006, t + 0.001), M["gold"]())


def tassel_into(b, m, length, mat):
    """A tassel hanging along -Z."""
    b.ball(m @ move(0, 0, -0.008), 0.008, mat, 6, 4)
    b.cone(m @ move(0, 0, -0.012 - length / 2), 0.011, 0.005, length, 7, mat)


def whale_mark_into(b, m, size, mat):
    """A small whale of our own drawing: a round body, a tail, a spout. Faces -Y."""
    body = [(-0.5, 0.0), (-0.42, 0.2), (-0.15, 0.3), (0.15, 0.24), (0.34, 0.08), (0.5, 0.22), (0.6, 0.2), (0.52, 0.0), (0.6, -0.14), (0.46, -0.1), (0.3, -0.08), (0.0, -0.2), (-0.36, -0.16)]
    b.prism(m, [(x * size, z * size) for x, z in body], 0.0016, mat)
    b.prism(m @ move(-0.18 * size, 0, 0.36 * size), [(x * size, z * size) for x, z in ((-0.03, 0.0), (-0.12, 0.16), (0.0, 0.08), (0.12, 0.16), (0.03, 0.0))], 0.0016, mat)


# ------------------------------------------------------------------ where things go on a wearer
def size_of(w):
    """Offsets are written for a 1.62 m figure and scale with the wearer."""
    return w.tail("head", rest=True).z / 1.62


def head_turn(w):
    """How the head is turned in the pose the wearer is read in (identity at rest)."""
    return w.skins["head"].to_3x3() if w.skins else Matrix.Identity(3)


def head_centre(w):
    return w.joint("head") + head_turn(w) @ Vector((0, -0.012, 0.09 * size_of(w)))


def head_shell(w):
    return w.shell([w.head] + w.worn("hair", "headwear"))


def trunk_shell(w, *slots):
    """Body and the garments in `slots` (top, bottom and dress by default), without the forearms and without the head:
    with the chin in the way a collar would be laid round the jaw."""
    return w.shell([w.body] + w.worn(*(slots or ("top", "bottom", "dress"))), without=FOREARM)


def on_head(w, shell, yaw, pitch):
    """A place on the head: yaw 0 in front, 90 the wearer's left, 180 behind; pitch up from level. (place, outward normal)."""
    c = head_centre(w)
    y, p = math.radians(yaw), math.radians(pitch)
    d = head_turn(w) @ Vector((math.sin(y) * math.cos(p), -math.cos(y) * math.cos(p), math.sin(p)))
    return shell.cast(c + d * 0.5, c, 0.6) or (c + d * 0.1, d)


def neck_base(w):
    return w.joint("neck_01").z + 0.035 * size_of(w)


def chest(w):
    return w.joint("clavicle_l").z - 0.075 * size_of(w)


def waist(w, rest=False):
    return w.joint("spine_02", rest).z


def necklace_path(w, shell, drop, lift=0.005, count=40):
    """A loop round the neck that hangs `drop` lower in front."""
    top = neck_base(w)
    heights = [top - drop * ((1 - math.cos(TAU * i / count)) / 2) ** 2.2 for i in range(count)]
    pts, normals = shell.around(heights, lift)
    return smooth_path(pts, 1), normals


def finish_skinned(b, w, shell, middle=0.0, smooth=0, limit=None):
    from props_lib import bind_skinned

    obj = b.finish()
    bind_skinned(obj, w, shell, middle, smooth, limit)
    return obj


def finish_rigid(b, w, bone):
    from props_lib import bind_rigid

    obj = b.finish()
    bind_rigid(obj, w, bone)
    return obj


NECK = {"spine_03": 0.65, "neck_01": 0.35}  # what a collar rides on: it stays on the shoulders when the head turns
ON_CHEST = {"upperarm": 0.0, "lowerarm": 0.0, "hand": 0.0, "clavicle": 0.35, "to": "spine_03"}  # necklaces and what is pinned on the chest do not follow the arms


# ------------------------------------------------------------------ fitted: round the neck
def pearls(w, shell, drop=0.07, radius=0.005, name="pearl_necklace", mat=None):
    pts, _ = necklace_path(w, shell, drop, radius)
    even = resample(pts, max(12, int(path_length(pts) / (radius * 2.05))))
    b = Build(name)
    for p in even:
        b.begin(p)
        b.ball(move(*p), radius, mat or M["pearl"](), 6, 4)
        b.end()
    return finish_skinned(b, w, shell, limit=ON_CHEST)


def chain(w, shell, drop=0.16, radius=0.0055, name="gold_chain", mat=None):
    """A heavy rope chain: a twisted square section, so every quarter turn reads as a link."""
    pts, _ = necklace_path(w, shell, drop, radius)
    even = resample(pts, max(24, int(path_length(pts) / 0.011)))
    b = Build(name)
    b.tube(even, [radius * (1.0 + 0.16 * math.cos(math.pi * i)) for i in range(len(even))], 4, mat or M["gold"](), closed=True, smooth=False, twist=math.pi / 4)
    return finish_skinned(b, w, shell, limit=ON_CHEST)


def hanging(w, shell, drop, name, cord=None, width=0.0, teeth=0, badge=False, bone=0.0):
    """A cord or a flat strap round the neck with things hanging from its front: fangs, a staff card, a bone."""
    pts, normals = necklace_path(w, shell, drop, 0.004)
    even = resample(pts, 40)
    outs = [normals[min(range(len(pts)), key=lambda j: (pts[j] - p).length_squared)] for p in even]
    b = Build(name)
    cord = cord or M["cord"]()
    if width:
        b.band(even, outs, width, 0.0012, cord, closed=True, smooth=True)
    else:
        b.tube(even, 0.0022, 5, cord, closed=True)
    low = min(range(len(even)), key=lambda i: even[i].z)
    if teeth:
        for k in range(teeth):
            i = (low + (k - teeth // 2) * 2) % len(even)
            size = 1.0 - 0.1 * abs(k - teeth // 2)
            b.begin(even[i])
            tooth_into(b, facing(even[i] + outs[i] * 0.003, outs[i]), 0.032 * size, 0.0055 * size)
            b.end()
    if badge:
        b.begin(even[low])
        work_badge_into(b, facing(even[low] + outs[low] * 0.004, outs[low]))
        b.end()
    if bone:
        b.begin(even[low])
        bone_into(b, facing(even[low] + outs[low] * 0.01, outs[low]), bone, bone * 0.055)
        b.end()
    return finish_skinned(b, w, shell, smooth=1, limit=ON_CHEST)


def collar(w, shell, mat, width=0.03, drop=0.03, name="collar", bow=None, bow_size=(0.085, 0.05), tails=0.0, points=True, stand=0.0):
    """A collar round the neck base carried by the top of the spine and the neck (so it cannot tear): a flat band,
    two rounded collar points in front, and (if `bow` is a material) a bow. `stand` makes it a standing collar that high."""
    pts, normals = necklace_path(w, shell, drop, 0.004, 32)
    b = Build(name)
    start = b.mark()
    front = min(range(len(pts)), key=lambda i: pts[i].y)
    if stand:
        # a standing band: up the neck from the ring, leaning in a little, open at the front's middle
        up = [(Z - n * 0.25).normalized() for n in normals]
        order = [(front + 1 + i) % len(pts) for i in range(len(pts) - 1)]
        rows = [[pts[i] + up[i] * (stand * t) + normals[i] * 0.002 for i in order] for t in (0.0, 0.5, 1.0)]
        b.sheet(rows, mat, smooth=True)
        b.tube(rows[-1], 0.0022, 4, mat)
        b.tube(rows[0], 0.0022, 4, mat)
    else:
        b.band(pts, normals, width, 0.003, mat, closed=True, smooth=True)
    place, out = pts[front], normals[front]
    if points:
        for s in (-1, 1):
            shape = [(s * 0.004, 0.012), (s * 0.03, 0.01), (s * 0.052, -0.004), (s * 0.05, -0.022), (s * 0.034, -0.038), (s * 0.012, -0.026), (s * 0.004, -0.012)]
            b.prism(facing(place + out * 0.004, out), shape[::s], 0.003, mat)
    if bow is not None:
        bow_into(b, facing(place + out * 0.009 - Z * 0.012, out), bow_size[0], bow_size[1], bow, tails=tails)
    b.weigh(start, NECK)
    return finish_skinned(b, w, shell)


def front_strip(shell, x, top, length, lift, rows, fallback_y):
    """Places down the front of the figure from a height, `lift` off it."""
    out = []
    for k in range(rows):
        z = top - length * k / (rows - 1)
        hit = shell.front(x, z, lift)
        out.append(hit[0] if hit else Vector((x, out[-1].y if out else fallback_y, z)))
    return smooth_path(out, 1, closed=False)


def neck_tie(w, shell, mat, length=0.3, width=0.07, name="neck_tie", loose=False, knot=0.03):
    """A tie on a bare neck or over a shirt: a band round the neck, a knot, and the blade lying down the chest.
    `loose`: tied low and slack, like a cravat."""
    s = size_of(w)
    pts, normals = necklace_path(w, shell, 0.05 * s if loose else 0.02 * s, 0.004, 32)
    b = Build(name)
    start = b.mark()
    b.band(pts, normals, 0.026 if loose else 0.018, 0.003, mat, closed=True, smooth=True)
    b.weigh(start, NECK)
    front = min(range(len(pts)), key=lambda i: pts[i].y)
    place, out = pts[front], normals[front]
    rows = 9
    mids = front_strip(shell, place.x, place.z - 0.012, length * s, 0.008, rows, place.y)
    grid = []
    for k, mid in enumerate(mids):
        t = k / (rows - 1)
        half = (0.018 + (width / 2 - 0.018) * min(1.0, t * 1.5)) * s
        if t > 0.9:
            half *= max(0.05, (1 - t) / 0.1)
        grid.append([mid + Vector((-half, 0.002, 0)), mid + Vector((0, -0.002, 0)), mid + Vector((half, 0.002, 0))])
    b.sheet(grid, mat, smooth=True, uv_scale=(1.0, 3.0))
    b.tube([row[0] for row in grid] + [row[2] for row in reversed(grid)], 0.0018, 4, mat, closed=True)
    b.begin(place)
    b.box(facing(place + out * 0.008 - Z * 0.014, out), (knot * s, 0.012, knot * 0.9 * s), mat)
    b.end()
    return finish_skinned(b, w, shell, smooth=1)


def loose_bow_tie(w, shell, mat, name="bow_tie_undone", drop=0.11):
    """A bow tie untied and left hanging round the neck: a ribbon whose two ends lie down the chest."""
    s = size_of(w)
    pts, normals = necklace_path(w, shell, 0.015 * s, 0.006, 32)
    front = min(range(len(pts)), key=lambda i: pts[i].y)
    b = Build(name)
    order = [(front + 2 + i) % len(pts) for i in range(len(pts) - 3)]  # open in front
    ring = [pts[i] for i in order]
    outs = [normals[i] for i in order]
    start = b.mark()
    b.band(ring, outs, 0.02, 0.0025, mat, smooth=True)
    b.weigh(start, NECK)
    for end, sign in ((ring[0], 1), (ring[-1], -1)):
        mids = front_strip(shell, end.x + sign * 0.004, end.z, drop * s, 0.008, 6, end.y)
        grid = []
        for k, mid in enumerate(mids):
            t = k / 5
            half = 0.011 + 0.012 * max(0.0, (t - 0.45) / 0.55)  # the paddle of the bow at the end
            if k == 5:
                half *= 0.7
            grid.append([mid + Vector((-half, 0, 0)), mid + Vector((half, 0, 0))])
        b.sheet(grid, mat, smooth=True)
        b.tube([row[0] for row in grid] + [row[1] for row in reversed(grid)], 0.0016, 4, mat, closed=True)
    return finish_skinned(b, w, shell, smooth=1)


# ------------------------------------------------------------------ fitted: across and round the trunk
def bandolier(w, shell, sticks=7, width=0.055):
    """A strap from the left shoulder to the right hip with small memory modules where the cartridges would be."""
    s = size_of(w)
    high = Vector((w.joint("clavicle_l").x + 0.085 * s, 0, w.joint("clavicle_l").z + 0.06 * s))
    low = Vector((w.joint("thigh_r").x - 0.085 * s, 0, w.joint("pelvis").z + 0.075 * s))
    middle = (high + low) / 2
    centre = Vector((middle.x, w.axis(middle.z).y - 0.04 * s, middle.z))
    u = (high - low).normalized()
    pts, normals = shell.section(centre, u, Y, 48, 0.004)
    pts = smooth_path(pts, 2)
    normals = [(n + normals[i - 1] + normals[(i + 1) % len(normals)]).normalized() for i, n in enumerate(normals)]
    b = Build("ram_bandolier")
    b.band(pts, normals, width, 0.004, M["strap"](), closed=True, smooth=True)
    even = resample(pts, 72)
    front = [i for i in range(len(even)) if even[i].y < centre.y - 0.03 * s and abs((even[i] - centre).dot(u)) < 0.2 * s]
    front.sort(key=lambda i: (even[i] - centre).dot(u))
    for k in range(sticks):
        i = front[int((k + 0.5) * len(front) / sticks)]
        out = normals[min(range(len(pts)), key=lambda j: (pts[j] - even[i]).length_squared)]
        along = (even[(i + 1) % len(even)] - even[i - 1]).normalized()
        m = facing(even[i] + out * 0.008, out, along.cross(out))
        b.begin(even[i])
        ram_stick_into(b, m, length=0.0676, height=0.03, chips=3, lit=False, notch=False, bar=0.005)
        b.box(m @ move(0, -0.0012, -0.002), (0.072, 0.0052, 0.009), M["strap"]())  # the loop that holds it
        b.end()
    return finish_skinned(b, w, shell, smooth=1)


def chest_light(w, shell):
    """The lit memory module in the middle of the chest: board, chips, contacts and the glowing bar (`outfit_light`). No plate behind it."""
    s = size_of(w)
    z = chest(w) - 0.005 * s
    hits = [shell.front(x * s, z + dz, 0.0) for x in (-0.07, -0.035, 0.0, 0.035, 0.07) for dz in (-0.02, 0.02)]
    hits = [hit for hit in hits if hit]
    # a flat board on a round chest: just clear of the most forward place under it (the strap across the chest too)
    y = min(hit[0].y for hit in hits) - 0.0065
    out = Vector((0.0, -1.0, 0.1)).normalized()
    b = Build("chest_light")
    m = facing(Vector((0.0, y, z)), out)
    ram_stick_into(b, m, length=0.165, height=0.046, chips=8, lit=True, bar=0.011)
    for x in (-0.06, 0.06):  # two small clips hold it to the jumper
        b.box(m @ move(x, 0.004, -0.004), (0.012, 0.008, 0.02), M["steel"]())
    return finish_rigid(b, w, "spine_03")


def pocket_sticks(w, shell, count=2):
    """Memory modules standing in the back trouser pockets, half out."""
    s = size_of(w)
    b = Build("pocket_sticks")
    z = w.joint("pelvis").z + 0.05 * s
    for side in (-1, 1):
        for k in range(count):
            x = side * (0.065 + 0.03 * k) * s
            hit = shell.cast(Vector((x, 1.0, z)), Vector((x, -1.0, z)), 2.0)
            if not hit:
                continue
            place, out = hit
            m = facing(place + out * 0.006 + Z * (0.035 + 0.012 * k), out, Z.cross(out)) @ turn(90 + side * (6 + 5 * k), "Y")
            b.begin(place)
            ram_stick_into(b, m, length=0.09, height=0.03, chips=4, lit=False, notch=False, bar=0.005)
            b.end()
    return finish_skinned(b, w, shell)


def stole(w, shell, mat, radius=0.045, reach=0.32, name="fur_stole"):
    """A fur stole: behind the neck, over both shoulders, hanging down the front."""
    s = size_of(w)
    sx = w.joint("upperarm_l").x
    top = w.joint("upperarm_l").z
    back = w.axis(top).y
    half = [(0.0, back + 0.075 * s, top + 0.09 * s), (0.45 * sx, back + 0.06 * s, top + 0.1 * s), (0.8 * sx, back - 0.03 * s, top + 0.06 * s),
            (0.84 * sx, back - 0.11 * s, top - 0.02 * s), (0.7 * sx, back - 0.17 * s, top - 0.12 * s), (0.6 * sx, back - 0.19 * s, top - 0.22 * s),
            (0.56 * sx, back - 0.18 * s, top - reach * s)]
    path = [Vector((-x, y, z)) for x, y, z in reversed(half[1:])] + [Vector(p) for p in half]
    pts = resample(path, 34, closed=False)
    for _ in range(3):
        pts = smooth_path([shell.outside(p, radius * 0.75, 3) for p in pts], 1, closed=False)
    pts = [shell.outside(p, radius * 0.7, 3) for p in pts]
    n = len(pts)
    radii = [radius * (0.5 + 0.5 * min(1.0, min(i, n - 1 - i) / 4)) for i in range(n)]
    b = Build(name)
    b.tube(pts, radii, 10, mat, uv_scale=(2.0, 5.0))
    return finish_skinned(b, w, shell, smooth=4, limit={"upperarm": 0.2, "lowerarm": 0.0, "hand": 0.0, "to": "spine_03"})


CAPE_LIMIT = {"upperarm": 0.2, "lowerarm": 0.0, "hand": 0.0, "to": "spine_03"}  # a cape stays on the shoulders when an arm goes up


def cape_grid(w, shell, drop, spread, rows, count, lift, gap=0.0, forward=0.03, start=(0.07, 0.078)):
    """Rows of points falling from the neck over the shoulders, kept `lift` off the figure and evened out."""
    s = size_of(w)
    centre = Vector((0, w.joint("neck_01").y + 0.005, neck_base(w)))
    n = count + (1 if gap else 0)
    grid = []
    for k in range(rows + 1):
        t = k / rows
        row = []
        for i in range(n):
            a = (math.pi + gap / 2 + (TAU - gap) * i / count) if gap else TAU * i / count
            rx = (start[0] + spread[0] * t) * s
            ry = (start[1] + spread[1] * t) * s
            row.append(centre + Vector((rx * math.sin(a), ry * math.cos(a) - forward * s * t, -drop * s * t**1.25)))
        grid.append(row)
    for _ in range(3):
        grid = [[shell.outside(p, lift, 3) for p in row] for row in grid]
        for k in range(1, rows + 1):
            grid[k] = smooth_path(grid[k], 1, closed=not gap)
        for i in range(n):
            for k in range(1, rows):
                grid[k][i] = (grid[k - 1][i] + grid[k][i] * 2 + grid[k + 1][i]) / 4
    return [[shell.outside(p, lift, 2) for p in row] for row in grid]


def edge_frames(grid, closed):
    """Along the last row of a grid: which way the cloth was going (down) and which way is out."""
    hem = grid[-1]
    n = len(hem)
    downs = [(p - q).normalized() for p, q in zip(grid[-1], grid[-2])]
    middle = sum(hem, Vector()) / n
    outs = []
    for i, d in enumerate(downs):
        side = hem[(i + 1) % n if closed else min(i + 1, n - 1)] - hem[i - 1 if closed else max(i - 1, 0)]
        o = side.cross(d)
        o = o.normalized() if o.length > 1e-9 else (hem[i] - middle).normalized()
        outs.append(o if o.dot(hem[i] - middle) > 0 else -o)
    return downs, outs


def capelet(w, shell, mat, drop=0.2, spread=(0.2, 0.1), rows=6, count=36, lift=0.012, edge=None, name="capelet", gap=0.0, collar_mat=None, forward=0.03, ruffle=0.0, ruffle_mat=None):
    """A short cape from the neck over the shoulders, smooth, with a rolled hem (`edge` colours it), and a soft ruffle
    `ruffle` wide under the hem. `gap` (radians) leaves the front open."""
    grid = cape_grid(w, shell, drop, spread, rows, count, lift, gap, forward)
    b = Build(name)
    b.sheet(grid, mat, closed=not gap, uv_scale=(4.0, 1.0))
    hem = grid[-1]
    b.tube(hem, 0.0045 if edge is not None else 0.003, 5, edge or mat, closed=not gap)
    if gap:
        for c in (0, -1):
            b.tube([row[c] for row in grid], 0.003, 5, edge or mat)
    if ruffle:
        downs, outs = edge_frames(grid, not gap)
        b.ruffle(hem, downs, outs, ruffle, 0.008, ruffle_mat or mat, closed=not gap, wave=0.032, flare=0.15, hem=0.002)
    if collar_mat is not None:
        b.tube([p + Vector((0, 0, 0.004)) for p in grid[0]], 0.02, 8, collar_mat, closed=not gap, uv_scale=(1.0, 4.0))
    return finish_skinned(b, w, shell, smooth=3, limit=CAPE_LIMIT)


def cape_layers(w, shell, mat, name="cape_layers", layers=((0.12, 0.10), (0.2, 0.17)), gap=1.5, ruffle=0.03):
    """Soft layers falling from the shoulders, open in front: each a short smooth cape ending in a round-waved ruffle."""
    b = Build(name)
    for index, (drop, spread) in enumerate(layers):
        lift = 0.009 + 0.007 * (len(layers) - index)
        grid = cape_grid(w, shell, drop, (spread, spread * 0.5), 4, 36, lift, gap, forward=-0.02, start=(0.075, 0.08))
        b.sheet(grid, mat, uv_scale=(4.0, 1.0))
        downs, outs = edge_frames(grid, False)
        b.ruffle(grid[-1], downs, outs, ruffle, 0.008, mat, wave=0.03, flare=0.2, hem=0.002, phase=index * 1.3)
        for c in (0, -1):
            b.tube([row[c] for row in grid], 0.0028, 5, mat)
    return finish_skinned(b, w, shell, smooth=3, limit=CAPE_LIMIT)


def trunk_ring(w, shell, z, lift, count=32, tilt=0.0):
    centre = w.axis(z) + Vector((0, -0.04, 0))
    centre.z = z
    pts, normals = shell.section(centre, Vector((1, 0, tilt)).normalized(), Y, count, lift)
    return smooth_path(pts, 1), normals


def wrap(w, shell, z_top, z_low, mat, rows=5, count=32, lift=0.006, gap=0.0, name="wrap", uv_scale=(3.0, 1.0), trim=None, trim_radius=0.014, lacing=None):
    """Cloth wrapped round the trunk between two heights (a corset, a sash). `gap` (radians) leaves the front open; `trim` edges it;
    `lacing` (a material) crosses a cord up the front."""
    grid = []
    for z in lin(z_top, z_low, rows):
        centre = w.axis(z) + Vector((0, -0.04, 0))
        centre.z = z
        if gap:
            pts, _ = shell.section(centre, X, Y, count, lift, start=-math.pi / 2 + gap / 2, sweep=TAU - gap)
            pts = smooth_path(pts, 1, closed=False)
        else:
            pts, _ = shell.section(centre, X, Y, count, lift)
            pts = smooth_path(pts, 1)
        grid.append(pts)
    b = Build(name)
    b.sheet(grid, mat, closed=not gap, uv_scale=uv_scale)
    edge = trim or mat
    radius = trim_radius if trim is not None else 0.003
    b.tube(grid[0], radius, 6, edge, closed=not gap, uv_scale=(1.0, 6.0))
    b.tube(grid[-1], radius, 6, edge, closed=not gap, uv_scale=(1.0, 6.0))
    if gap:
        for c in (0, -1):
            b.tube([row[c] for row in grid], radius, 6, edge, uv_scale=(1.0, 4.0))
    if lacing is not None:
        front = min(range(count), key=lambda i: grid[0][i].y)
        for k in range(rows - 1):
            for a, c in ((-1, 1), (1, -1)):
                p = grid[k][(front + a) % count] + Vector((0, -0.004, 0))
                q = grid[k + 1][(front + c) % count] + Vector((0, -0.004, 0))
                b.tube([p, q], 0.0018, 4, lacing)
    return finish_skinned(b, w, shell, smooth=1)


def waist_cord(w, shell, mat, z=None, tassels=2, name="waist_cord", length=0.07, skirt=None, angle=28):
    """A cord tied round the waist; its tassels lie on the lap (on `skirt` when there is one) at the front left."""
    z = waist(w) if z is None else z
    pts, normals = trunk_ring(w, shell, z, 0.012)
    b = Build(name)
    b.tube(pts, 0.004, 6, mat, closed=True)
    front = min(range(len(pts)), key=lambda i: pts[i].y - 0.6 * pts[i].x)
    for k in range(tassels):
        root = pts[front] + normals[front] * 0.004 + X * (0.016 * k)
        if skirt is not None:
            col = skirt.col_of(angle + 9 * k)
            path = [root] + [skirt.at(r, col)[0] + skirt.at(r, col)[1] * 0.012 for r in (0.8, 1.6 + 0.5 * k, 2.4 + 0.7 * k)]
            found = skirt.at(1.6, col)[2]
            start = b.mark()
            b.tube(path, 0.003, 5, mat)
            end, before = path[-1], path[-2]
            lie = (end - before).normalized()
            side = lie.orthogonal().normalized()
            b.ball(move(*end), 0.008, mat, 6, 4)
            b.cone(frame(end + lie * (0.008 + length / 2), side, lie.cross(side).normalized(), lie), 0.005, 0.011, length, 7, mat)
            b.weigh(start, found)
        else:
            end = root - Z * (0.07 + 0.05 * k)
            b.begin(pts[front])
            b.tube([root, end], 0.003, 5, mat)
            tassel_into(b, move(*end), length, mat)
            b.end()
    return finish_skinned(b, w, shell)


def fur_trim(w, shell, points, mat, radius=0.014, name="fur_trim", closed=True, sides=7, weights=None):
    """A roll of fur along a path on the figure (a neckline, a hem, a cuff)."""
    pts = [shell.outside(p, radius * 0.6, 2) for p in points]
    pts = smooth_path(pts, 1, closed=closed)
    b = Build(name)
    b.tube(pts, radius, sides, mat, closed=closed, uv_scale=(2.0, 8.0), weights=weights)
    return finish_skinned(b, w, shell, smooth=1)


def bib(w, shell, mat, top, low, half_top=0.07, half_low=0.085, name="bib", lift=0.008, buttons=None, edge=None):
    """A panel on the chest between two heights (an apron's bib, a shirt front), following the figure, with a rolled edge.
    Returns the Build (more is added to it) and the grid."""
    s = size_of(w)
    rows, cols = 8, 7
    grid = []
    for k, z in enumerate(lin(top, low, rows)):
        half = (half_top + (half_low - half_top) * k / (rows - 1)) * s
        row = []
        for x in lin(-half, half, cols):
            hit = shell.front(x, z, lift)
            row.append(hit[0] if hit else Vector((x, row[-1].y if row else -0.15, z)))
        grid.append(row)
    for _ in range(2):  # even out what the folds of the dress under it put in
        for k in range(rows):
            grid[k] = smooth_path(grid[k], 1, closed=False)
        grid = [[shell.outside(p, lift, 2) for p in row] for row in grid]
    b = Build(name)
    b.sheet(grid, mat)
    border = [row[-1] for row in grid] + list(reversed(grid[-1]))[1:] + [row[0] for row in reversed(grid)][1:] + grid[0][1:-1]
    b.tube(border, 0.0028, 5, edge or mat, closed=True)
    if buttons is not None:
        for k in (1, 3, 5):
            p = grid[k][cols // 2]
            b.begin(p)
            b.ball(move(p.x, p.y - 0.004, p.z) @ scale3(1, 0.5, 1), 0.0055, buttons, 8, 4)
            b.end()
    return b, grid


def shoulder_straps(b, w, shell, mat, top, half=0.07, width=0.03, lift=0.008, ruffle=0.045):
    """Two straps from the top corners of a bib over the shoulders and down the back, each with a soft ruffle standing out sideways."""
    s = size_of(w)
    for side in (-1, 1):
        x = side * half * s
        centre = Vector((x, w.axis(top).y - 0.03, top - 0.02 * s))
        pts, normals = shell.section(centre, -Y, Z, 20, lift, start=0.18, sweep=math.pi - 0.36)
        pts = smooth_path(pts, 2, closed=False)
        b.band(pts, normals, width * s, 0.003, mat, smooth=True)
        if ruffle:
            b.ruffle(pts, [X * side] * len(pts), normals, ruffle * s, 0.009, mat, wave=0.034, flare=0.2, hem=0.002)


# ------------------------------------------------------------------ fitted: on the limbs
def limb_points(w, side, kind="arm"):
    if kind == "arm":
        a, b_, c = (w.joint(f"{n}_{side}") for n in ("upperarm", "lowerarm", "hand"))
        d = c + (c - b_).normalized() * 0.1 * size_of(w)
    else:
        a, b_, c = (w.joint(f"{n}_{side}") for n in ("thigh", "calf", "foot"))
        d = c + (c - b_).normalized() * 0.06
    return a, b_, c, d


def limb_at(points, t):
    """A place and a direction along a limb: t 0..1 the first bone, 1..2 the second, 2..3 past the wrist or ankle."""
    t = max(0.0, min(2.999, t))
    i = int(t)
    f = t - i
    here = points[i].lerp(points[i + 1], f)
    along = (points[i + 1] - points[i]).normalized()
    if f < 0.2 and i > 0:  # ease the bend at a joint
        along = (points[i] - points[i - 1]).normalized().lerp(along, 0.5 + f / 0.4).normalized()
    elif f > 0.8 and i < 2:
        along = along.lerp((points[i + 2] - points[i + 1]).normalized(), (f - 0.8) / 0.4).normalized()
    return here, along


def limb_frame(along, hint=None):
    u = along.cross(hint or Z)
    u = u.normalized() if u.length > 1e-4 else X.copy()
    v = along.cross(u).normalized()
    return u, v


def limb_ring(shell, here, along, count, radius=None, lift=0.006, sag=0.0, u=None):
    """A ring round a limb: cloth taut round it (`lift` off), or a circle of at least `radius`, its middle let down by `sag`."""
    from fit import taut_ring

    if u is None:
        u, v = limb_frame(along)
    else:
        v = along.cross(u).normalized()
    pts = taut_ring(shell, here, u, v, count, lift, rays=32, reach=0.22)
    if radius is None:
        return pts
    mean = sum((p - here).length for p in pts) / count
    r = max(radius, mean)
    centre = here + Vector((0, 0, -sag))
    return [centre + (u * math.cos(TAU * i / count) + v * math.sin(TAU * i / count)) * r for i in range(count)]


def limb_weights(side, kind="arm"):
    """Bone weights along a limb by t: the first bone, then the second, blended over the joint. Past the wrist a sleeve
    still follows the forearm (it must not bend with the hand)."""
    first, second = ("upperarm", "lowerarm") if kind == "arm" else ("thigh", "calf")

    def at(t):
        k = max(0.0, min(1.0, (t - 0.82) / 0.36))
        k = k * k * (3 - 2 * k)
        found = {}
        if k < 0.999:
            found[f"{first}_{side}"] = 1 - k
        if k > 0.001:
            found[f"{second}_{side}"] = k
        return found

    return at


def sleeve(w, side, shell, profile, mat, name=None, count=14, kind="arm", sag=None, lift=0.006, frill=None, frill_width=0.03, inner=None,
           weights="limb", top_band=None, hem=0.0028, band_radius=0.006, smooth=2):
    """A sleeve (or a leg warmer) lofted along a limb. `profile` is (t, radius or None for skin-tight) pairs.

    `sag(t)` lets the wide end hang (metres, straight down), `frill` adds a soft ruffle at the far end, `inner` lines the
    inside in another colour, `top_band` (a material) rolls a band round the top edge. With weights "limb" every ring
    follows the limb's two bones by its place along it; "surface" takes them from the figure (for the shoulder).
    """
    points = limb_points(w, side, kind)
    rule = limb_weights(side, kind)
    u0, _ = limb_frame(limb_at(points, profile[len(profile) // 2][0])[1])
    rows, wrows = [], []
    for t, radius in profile:
        here, along = limb_at(points, t)
        u = (u0 - along * u0.dot(along)).normalized()
        rows.append(limb_ring(shell, here, along, count, radius, lift, sag(t) if sag else 0.0, u=u))
        wrows.append([rule(t)] * count)
    explicit = wrows if weights == "limb" else None
    b = Build(name or f"sleeve_{side}")
    b.sheet(rows, mat, closed=True, weights=explicit, uv_scale=(3.0, 2.0))
    if inner is not None:
        centre = lambda row: sum(row, Vector()) / len(row)
        k0 = max(0, len(rows) - 4)
        lining = [[p + (centre(row) - p).normalized() * 0.004 for p in row] for row in rows[k0:]]
        b.sheet(lining, inner, closed=True, weights=explicit[k0:] if explicit else None)
    if hem:
        b.tube(rows[-1], hem, 5, mat, closed=True, weights=explicit[-1] if explicit else None)
    if top_band is not None:
        b.tube(rows[0], band_radius, 6, top_band, closed=True, weights=explicit[0] if explicit else None)
    if frill is not None:
        _, along = limb_at(points, profile[-1][0])
        last = rows[-1]
        middle = sum(last, Vector()) / len(last)
        b.ruffle(last, [along] * len(last), [(p - middle).normalized() for p in last], frill_width, 0.006, frill, closed=True, waves=9, flare=0.45,
                 weights=explicit[-1] if explicit else None, hem=0.002)
    return finish_skinned(b, w, shell, smooth=smooth)


def cuff(w, side, shell, mat, name=None, width=0.045, gap=0.012, lift=0.008, frill=0.028, frill_mat=None, count=16, band=None, kind="arm", flare=0.004):
    """A cuff at the wrist carried by the forearm alone: a smooth band `width` long ending `gap` short of the wrist joint,
    a rolled edge, and a soft ruffle towards the hand."""
    points = limb_points(w, side, kind)
    length = (points[2] - points[1]).length
    t1 = 2.0 - gap / length
    t0 = t1 - width / length
    bone = {f"{'lowerarm' if kind == 'arm' else 'calf'}_{side}": 1.0}
    u0, _ = limb_frame(limb_at(points, (t0 + t1) / 2)[1])
    rows = []
    for k, t in enumerate((t0, (t0 + t1) / 2, t1)):
        here, along = limb_at(points, t)
        u = (u0 - along * u0.dot(along)).normalized()
        rows.append(limb_ring(shell, here, along, count, None, lift + flare * k, u=u))
    b = Build(name or f"cuff_{side}")
    start = b.mark()
    b.sheet(rows, mat, closed=True, uv_scale=(2.0, 1.0))
    b.tube(rows[0], 0.003, 5, band or mat, closed=True)
    _, along = limb_at(points, t1)
    last = rows[-1]
    middle = sum(last, Vector()) / len(last)
    if frill:
        b.ruffle(last, [along] * count, [(p - middle).normalized() for p in last], frill, 0.005, frill_mat or mat, closed=True, waves=9, flare=0.5, hem=0.0018)
    else:
        b.tube(last, 0.003, 5, band or mat, closed=True)
    b.weigh(start, bone)
    return finish_skinned(b, w, shell)


def limb_band(w, side, shell, t, mat, width=0.016, lift=0.004, name=None, kind="leg", ornament=None, count=16):
    """A strap round a limb at one place (a thigh strap, an arm band, an ankle strap), following the bone under it."""
    points = limb_points(w, side, kind)
    here, along = limb_at(points, t)
    rule = limb_weights(side, kind)(t)
    half = width / 2
    rows = [limb_ring(shell, here + along * d, along, count, None, lift) for d in (-half, half)]
    b = Build(name or f"band_{side}")
    start = b.mark()
    b.sheet(rows, mat, closed=True)
    for row in rows:
        b.tube(row, 0.002, 4, mat, closed=True)
    if ornament is not None:
        ornament(b, rows, here, along)
    b.weigh(start, rule)
    return finish_skinned(b, w, shell)


def limb_shell(w, side, kind="arm", slots=("top", "dress", "gloves", "bottom", "legwear", "shoes")):
    return w.shell([w.body] + w.worn(*slots), only=ARM if kind == "arm" else LEG, side=side)


def bracelet(w, side, shell, mat, name=None, t=1.9, radius=0.0045, lift=0.006):
    """A bangle on the forearm just above the wrist."""
    points = limb_points(w, side, "arm")
    here, along = limb_at(points, t)
    ring = limb_ring(shell, here, along, 18, None, lift)
    mean = sum((p - here).length for p in ring) / len(ring)
    u, v = limb_frame(along)
    circle = [here + (u * math.cos(TAU * i / 18) + v * math.sin(TAU * i / 18)) * (mean + 0.002) for i in range(18)]
    b = Build(name or f"bracelet_{side}")
    start = b.mark()
    b.tube(circle, radius, 6, mat, closed=True)
    b.weigh(start, {f"lowerarm_{side}": 1.0})
    return finish_skinned(b, w, shell)


def copy_shell(w, source, keep, offset, mat, name, uv_scale=(6.0, 6.0), decimate=0.0):
    """A layer over part of a garment or of the body: its faces copied, pushed out along the normals, with the same bone weights.

    `keep(place, weights)` picks the vertices (rest pose places); a face is kept when all its vertices are.
    """
    import bmesh
    import bpy

    table = w.weights(source)
    world = source.matrix_world
    picked = {v.index for v in source.data.vertices if keep(world @ v.co, table[v.index])}
    bm = bmesh.new()
    bm.from_mesh(source.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.index not in picked], context="VERTS")
    bm.normal_update()
    uv = bm.loops.layers.uv.verify()
    for v in bm.verts:
        v.co += v.normal * offset
    for face in bm.faces:
        face.material_index = 0
        face.smooth = True
        for loop in face.loops:
            co = world @ loop.vert.co
            loop[uv].uv = (math.atan2(co.x, -co.y) / TAU * uv_scale[0], co.z * uv_scale[1])
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for attribute in [a.name for a in mesh.attributes if a.name.startswith("_")]:  # by name: removing one moves the others
        mesh.attributes.remove(mesh.attributes[attribute])
    mesh.materials.clear()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.matrix_world = world
    # the copy keeps the source's vertex groups by index: name them the same
    for group in source.vertex_groups:
        obj.vertex_groups.new(name=group.name)
    for group in [g for g in obj.vertex_groups if g.name not in w.bones]:
        obj.vertex_groups.remove(group)
    if decimate:
        # a copy of a dense garment is far too heavy for a layer: collapse it, the weights go along
        obj.modifiers.new("Decimate", "DECIMATE").ratio = decimate
        graph = bpy.context.evaluated_depsgraph_get()
        light = bpy.data.meshes.new_from_object(obj.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
        obj.modifiers.clear()
        obj.data = light
    obj.parent = w.rig
    obj.modifiers.new("Armature", "ARMATURE").object = w.rig
    return obj


# ------------------------------------------------------------------ on the head (rigid: made at rest)
def headband(w, shell, mat, name="maid_headband", width=0.02, frill=0.03, tilt=8):
    """A band over the head from ear to ear with a soft ruffle standing up along it."""
    c = head_centre(w)
    lean = math.radians(tilt)
    up = Vector((0, -math.sin(lean), math.cos(lean)))
    pts, normals = shell.section(c, X, up, 25, 0.004, start=math.radians(10), sweep=math.radians(160))
    pts = smooth_path(pts, 2, closed=False)
    normals = [(p - c).normalized() for p in pts]
    b = Build(name)
    b.band(pts, normals, width, 0.004, mat, smooth=True)
    b.ruffle(pts, normals, [-Y] * len(pts), frill, 0.006, mat, wave=0.026, flare=0.15, hem=0.0018)
    return finish_rigid(b, w, "head")


def earring(b, w, shell, side, mat, kind="hoop", size=0.022):
    """An earring under the ear lobe: a hoop, or a drop. Added to a Build that follows the head."""
    place, out = on_head(w, shell, side * 84, -14)
    top = place + out * 0.004
    if kind == "hoop":
        ring = [top + Vector((0, math.sin(TAU * i / 14) * size, -size + math.cos(TAU * i / 14) * size)) for i in range(14)]
        b.tube(ring, size * 0.11, 5, mat, closed=True)
    else:
        b.tube([top, top - Z * size], size * 0.06, 4, mat)
        b.ball(move(*(top - Z * (size + size * 0.35))) @ scale3(0.8, 0.8, 1.3), size * 0.35, mat, 8, 5)
