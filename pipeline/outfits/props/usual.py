"""What everybody wears to work: the plain clothes of pipeline/characters/<id>.json made real. Cloth that falls and folds, edges with
a thickness, and one small sign of the long day for each. The cloth itself (weave, seams, stitches, stains) is painted by
pipeline/tools/tailor.mjs from the "tailor" key of the spec.

Recipes for try_on.py.
"""
import math

from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

import fit as F
import kit as K
import pieces as P
from cave import slab
from drape import along_cloth, clear_between, divide, drape, even_edge, fill_holes, hang, laid_on, lighter, pressed_flat, straight_hem, sunk_under, turned_hem, under_layer
from props_lib import X, Y, Z, facing, move, resample, smooth_path
from rich import ARMS_LESS, Jacket, white_trainers
from stone import surfaces
from suits import cut_from, sheet_of, uv_panels

TAU = 2 * math.pi
T = None  # try_on.py itself, set by it


def loops_at(obj, low, high, least=10):
    """The open edges of a garment whose middle height lies between two heights: lists of vertices in order."""
    world = obj.matrix_world
    out = []
    for loop in F.boundary_loops(obj):
        z = sum((world @ obj.data.vertices[i].co).z for i in loop) / len(loop)
        if len(loop) >= least and low <= z <= high:
            out.append(loop)
    return out


def rims_of(obj, reach=0.06):
    """A test for the rest pose of a garment: how far over the cloth a place lies from an open edge (9 where that is further than `reach`)."""
    world = obj.matrix_world
    key = lambda p: (round(p.x, 5), round(p.y, 5), round(p.z, 5))
    edges = [i for loop in F.boundary_loops(obj) for i in loop]
    far = {key(world @ obj.data.vertices[i].co): d for i, (d, _) in along_cloth(obj, edges, reach).items()}
    return lambda p: far.get(key(p), 9.0)


def armpits(w, near=0.035, wide=0.075):
    """A test: 0 to 1, how close a place lies to an armpit, where sleeve and side are pressed together (no crumbs of folds there)."""
    s, shoulder = P.size_of(w), w.joint("upperarm_l", rest=True)
    pit = Vector((abs(shoulder.x) - 0.01 * s, shoulder.y, shoulder.z - 0.085 * s))
    return lambda p: F.smoothstep(wide * s, near * s, (Vector((abs(p.x), p.y, p.z)) - pit).length)


def skin_near(w):
    """The skin's own weights at a place (without thumb and fingers: a cuff goes with the hand, not with them)."""
    from mathutils.kdtree import KDTree

    skin = w.weights(w.body)
    tree = KDTree(len(skin))
    for i, v in enumerate(w.body.data.vertices):
        tree.insert(w.body.matrix_world @ v.co, i)
    tree.balance()

    def at(p, side):
        mix = {}
        for _, i, far in tree.find_n(p, 4):
            for name, x in skin[i].items():
                name = f"hand_{side}" if not name.startswith(("lowerarm", "hand", "upperarm")) else name
                mix[name] = mix.get(name, 0.0) + x / (far + 0.004)
        total = sum(mix.values())
        return {name: x / total for name, x in mix.items() if x / total > 0.01}

    return at


def give(obj, v, mix):
    for g in list(v.groups):
        obj.vertex_groups[g.group].remove([v.index])
    for name, x in mix.items():
        (obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)).add([v.index], x, "REPLACE")


def forearms(w, obj, sides="lr", start=-9.0):
    """Every point of a sleeve below the elbow: (side, vertex, place, share of the way to the wrist, what it lies off the bone, the way, its length)."""
    world = obj.matrix_world
    for side in sides:
        elbow, wrist = (w.joint(f"{n}_{side}", rest=True) for n in ("lowerarm", "hand"))
        way = wrist - elbow
        long = way.length
        way.normalize()
        for v in obj.data.vertices:
            p = world @ v.co
            u = (p - elbow).dot(way) / long
            off = p - elbow - way * (u * long)
            if u >= start and off.length < 0.12 and (p.x > 0) == (elbow.x > 0) and abs(p.x) > abs(w.joint(f"upperarm_{side}", rest=True).x):
                yield side, v, p, u, off, way, long


def longer_sleeves(w, obj, more, start=0.6, wide=0.0):
    """Sleeves that reach further over the hand: the lower part of each forearm is drawn out by `more` metres, and widened by `wide`.
    What lies beyond the wrist goes with the hand."""
    back, near, moved = obj.matrix_world.inverted(), skin_near(w), 0
    for side, v, p, u, off, way, long in list(forearms(w, obj, start=start)):
        k = F.smoothstep(start, 1.0, u)
        p = p + way * (more * k) + off * (wide * k)
        v.co = back @ p
        moved += 1
        if (u - 1) * long + more * k > -0.02:
            give(obj, v, near(p, side))
    obj.data.update()
    w.forget(obj)
    print("SLEEVES", moved, "points drawn out")


def pushed_up(w, obj, side, to, start=-0.06, folds=4, amp=0.006, gap=0.004, flare=0.10, seed=0.0):
    """A sleeve pushed up the forearm: its end at the share `to` of the way from the elbow to the wrist, the cloth above it in rings,
    the cuff a little wider than it was. The skin that comes out is shown again (F.reset_hidden, F.hide_under afterwards)."""
    back, near = obj.matrix_world.inverted(), skin_near(w)
    points = list(forearms(w, obj, side, start))
    end = max(u for _, _, _, u, *_ in points)
    skin = w.shell([w.body], rest=True)
    for _, v, p, u, off, way, long in points:
        k = (u - start) / (end - start)
        n = start + (to - start) * (0.55 * k + 0.45 * k * k)  # the cloth crowds most at the elbow
        axis = p - off - way * (u * long)
        around = math.atan2(off.dot(way.orthogonal()), off.dot(way.cross(way.orthogonal())))
        ring = 0.5 + 0.5 * math.cos(TAU * (k * folds + 0.16 * math.sin(around + seed) + 0.09 * math.sin(2 * around + 1.7 * seed)))
        push = amp * (ring ** 1.6 - 0.25) * F.smoothstep(0.0, 0.25, k) * F.smoothstep(1.0, 0.86, k)
        # the elbow is a joint: what comes to lie above it goes along the upper arm
        far = n * long
        if far < 0:
            upper = (w.joint(f"upperarm_{side}", rest=True) - axis).normalized()
            here = axis + upper * -far
        else:
            here = axis + way * far
        out = off.normalized()
        hit = skin.cast(here + out * 0.13, here, 0.13)
        bare = (hit[0] - here).dot(out) if hit else off.length
        r = max(off.length * (1 + flare * F.smoothstep(0.7, 1.0, k)), bare + gap) + push
        r = max(r, bare + gap * 0.7)
        v.co = back @ (here + out * r)
        give(obj, v, near(here + out * bare, side))
    obj.data.update()
    w.forget(obj)
    print("PUSHED UP", side, len(points), "points; the end was at", round(end, 2))


def slim_calf(w, obj, wide, pick=None):
    """Trousers that keep room for the neighbour's knee: the cloth gathered behind the knee stood out 13 cm from the bone, and the game counts
    a leg as round (client/src/stage/clip.ts). `wide`: metres from the bone at the knee and at the ankle; what goes beyond keeps a fifth."""
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    legs = [(w.joint(f"calf_{side}", rest=True), w.joint(f"foot_{side}", rest=True)) for side in "lr"]
    before = after = count = 0
    for i, v in enumerate(obj.data.vertices):
        if pick and i not in pick:
            continue
        p = world @ v.co
        a, b = legs[0 if p.x > 0 else 1]
        long = (b - a).length
        way = (b - a) / long
        u = (p - a).dot(way) / long
        if u < -0.35 or p.z > a.z + 0.2:
            continue
        axis = a + way * (u * long)
        off = p - axis
        most = wide[0] + (wide[1] - wide[0]) * min(1.0, max(0.0, u))
        if off.length <= most:
            continue
        goal = most + 0.2 * (off.length - most)
        k = F.smoothstep(-0.35, -0.12, u)
        before = max(before, off.length)
        v.co = back @ (axis + off.normalized() * (off.length + (goal - off.length) * k))
        after = max(after, off.length + (goal - off.length) * k if u > -0.1 else 0)
        count += 1
    obj.data.update()
    print("CALF", count, "points nearer to the bone; the widest was", round(1000 * before), "is", round(1000 * after), "mm")


def clean_cuff(w, obj, side, loop, band=0.020, reach=0.055, gap=0.0035):
    """The open end of a sleeve made round again after the folds: a smooth ring fitted to the edge, a sewn band `band` metres deep behind it,
    and the cloth beyond follows. A simulated edge of so few points ends in teeth like torn paper."""
    import numpy

    world, back = obj.matrix_world, obj.matrix_world.inverted()
    a, b = w.joint(f"lowerarm_{side}", rest=True), w.joint(f"hand_{side}", rest=True)
    way = (b - a).normalized()
    e1 = way.orthogonal().normalized()
    e2 = way.cross(e1)
    skin = w.shell([w.body], rest=True)
    at = [world @ obj.data.vertices[i].co for i in loop]
    n = len(loop)
    offs = [p - a - way * (p - a).dot(way) for p in at]
    turns = [math.atan2(o.dot(e2), o.dot(e1)) for o in offs]
    area = sum(math.sin(turns[(k + 1) % n] - turns[k]) for k in range(n))
    way_round = 1 if area > 0 else -1
    first = [turns[k] - way_round * TAU * k / n for k in range(n)]
    zero = math.atan2(sum(math.sin(x) for x in first), sum(math.cos(x) for x in first))
    angle = {i: zero + way_round * TAU * k / n for k, i in enumerate(loop)}
    base = lambda x, m: [1.0] + [f(j * x) for j in range(1, m + 1) for f in (math.cos, math.sin)]

    def fitted(values, m):
        keep = numpy.ones(n, bool)
        rows, values = numpy.array([base(x, m) for x in turns]), numpy.array(values)
        for _ in range(3):
            k = numpy.linalg.lstsq(rows[keep], values[keep], rcond=None)[0]
            off = numpy.abs(rows @ k - values)
            keep = off <= max(1e-4, 1.6 * float(numpy.std((rows @ k - values)[keep])))
        return lambda x: float(numpy.dot(base(x, m), k))

    wide, far_ = fitted([o.length for o in offs], 2), fitted([(p - a).dot(way) for p in at], 1)

    def ring(x, deep):
        here = a + way * (far_(x) - deep)
        out = e1 * math.cos(x) + e2 * math.sin(x)
        hit = skin.cast(here + out * 0.13, here, 0.13)
        return here + out * max(wide(x), ((hit[0] - here).dot(out) if hit else 0.0) + gap)

    shift = {i: ring(angle[i], 0.0) - p for i, p in zip(loop, at)}
    for i, (far, root) in along_cloth(obj, loop, reach).items():
        v = obj.data.vertices[i]
        p = world @ v.co
        k = F.smoothstep(reach, band, far)
        goal = ring(angle[root], min(far, band)) if far <= band else p + shift[root]
        v.co = back @ (p + (goal - p) * k)
    # the cloth pushed together behind the band stays behind it and lies in soft rolls: folded forward, its corners stood out past the edge
    behind = {i: far for i, (far, _) in along_cloth(obj, loop, 0.085).items() if far > band}
    spots = {i: world @ obj.data.vertices[i].co for i in along_cloth(obj, loop, 0.12)}
    near = {i: set() for i in spots}
    for e in obj.data.edges:
        m, n_ = e.vertices
        if m in near and n_ in near:
            near[m].add(n_)
            near[n_].add(m)
    for turn in range(10):
        for i, far in behind.items():
            p = spots[i]
            u = (p - a).dot(way)
            off = p - a - way * u
            x = math.atan2(off.dot(e2), off.dot(e1))
            u = min(u, far_(x) - 0.75 * min(far, 0.05))
            spots[i] = a + way * u + off.normalized() * min(off.length, wide(x) + 0.003 + 0.16 * (far - band))
        if turn < 9:
            now = dict(spots)
            for i, far in behind.items():
                k = 0.6 * F.smoothstep(0.085, 0.05, far)
                if near[i]:
                    spots[i] = now[i].lerp(sum((now[j] for j in near[i]), Vector()) / len(near[i]), k)
    for i in behind:
        obj.data.vertices[i].co = back @ spots[i]
    obj.data.update()
    print("CUFF", side, n, "points, worst moved", round(1000 * max(d.length for d in shift.values()), 1), "mm")


def longer_body(w, obj, more, start=0.16):
    """A top that reaches `more` metres further down: drawn out over its last `start` metres."""
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    trunk = abs(w.joint("upperarm_l", rest=True).x) + 0.03
    at = [(v, world @ v.co) for v in obj.data.vertices]
    low = min(p.z for _, p in at if abs(p.x) < trunk)
    for v, p in at:
        if abs(p.x) < trunk and p.z < low + start:
            v.co = back @ Vector((p.x, p.y, p.z - more * F.smoothstep(low + start, low, p.z)))
    obj.data.update()
    w.forget(obj)


def on_sleeve(c, b, obj, side, t, region, long_, wide, turn=0.0, out=Vector((0.25, -1.0, 0.2)), peel=0.006, rows=6, cols=13, lift=0.0018):
    """A strip (tape, a patch) stuck on a sleeve, its length along the arm (turned by `turn` degrees), one end coming off a little."""
    w = c.w
    shell = w.shell([obj], rest=True)
    a, e, h = (w.joint(f"{n}_{side}", rest=True) for n in ("upperarm", "lowerarm", "hand"))
    here = a.lerp(e, t) if t < 1 else e.lerp(h, t - 1)
    along = ((e - a) if t < 1 else (h - e)).normalized()
    out = Vector((out.x * (1 if side == "l" else -1), out.y, out.z))
    out = (out - along * out.dot(along)).normalized()
    side_ = along.cross(out)
    spin = Matrix.Rotation(math.radians(turn), 3, out)
    along, side_ = spin @ along, spin @ side_
    flat = [here + along * ((k / (cols - 1) - 0.5) * long_) + side_ * ((r / (rows - 1) - 0.5) * wide) for r in range(rows) for k in range(cols)]
    hits = [shell.cast(p + out * 0.12, p - out * 0.02, 0.14) for p in flat]
    far = [(hit[0] - p).dot(out) if hit else -0.02 for p, hit in zip(flat, hits)]
    lay = list(far)
    for _ in range(12):  # it bridges the hollows of the cloth
        lay = [max(far[i], 0.45 * lay[i] + 0.55 * sum(lay[m] for m in near) / len(near)) for i, near in
               ((i, [m for m in (i - cols, i + cols, i - 1 if i % cols else -1, i + 1 if i % cols < cols - 1 else -1) if 0 <= m < rows * cols]) for i in range(rows * cols))]
    grid = [[flat[r * cols + k] + out * (lay[r * cols + k] + lift + peel * F.smoothstep(0.86, 1.0, k / (cols - 1)) ** 1.5) for k in range(cols)] for r in range(rows)]
    b.begin(grid[rows // 2][cols // 2])
    b.region = region
    b.cloth(grid, lambda i, r: (i / (cols - 1), r / (rows - 1)), kind="cloth")
    b.end()
    return shell


def hair_tie(c, b, side="l", t=1.93, thick=0.0030):
    """A cloth hair tie round the wrist, twice."""
    w = c.w
    marks = P.limb_points(w, side)
    b.begin(bones={f"lowerarm_{side}": 1.0})
    for k, at in enumerate((t, t + 0.022)):
        here, along = P.limb_at(marks, at)
        ring = P.limb_ring(P.limb_shell(w, side), here, along, 20, None, thick * 0.6)
        ring = [p + along * (0.0016 * math.sin(TAU * i / 20 * 2 + k * 2.4)) for i, p in enumerate(ring)]
        b.rope(ring, thick, "band", closed=True, sides=6, kind="cloth")
    b.end()


def usual_xiao_tang(c):
    """小唐, the intern: the company's anniversary T-shirt, a size too wide and washed too often, over jeans; a hair tie round her wrist."""
    w = c.w
    s = P.size_of(w)
    tee = w.part("top")
    shoulder = w.joint("upperarm_l", rest=True)
    divide(tee, 1, 0.5)

    for loop in loops_at(tee, shoulder.z, 9.0):
        even_edge(tee, loop)
    # it hangs from the neck band, the shoulders and the bust, and is wide below
    band = [tee.matrix_world @ tee.data.vertices[i].co for loop in loops_at(tee, shoulder.z, 9.0) for i in loop]
    from_band = lambda p: min((p - q).length for q in band)
    held = lambda p: max(F.smoothstep(0.045 * s, 0.018 * s, from_band(p)), 0.3 * F.smoothstep(shoulder.z - 0.01 * s, shoulder.z + 0.03 * s, p.z))
    hang(c, tee, shoulder.z - 0.10 * s, shoulder.z - 0.20 * s, ease=0.006 * s)
    # no spare width down the middle of the chest, or a fold hangs from the neck band like a pleat; none in the hems, or they ripple
    edges = [i for loop in F.boundary_loops(tee) for i in loop]
    rims = {tuple(round(x, 5) for x in tee.matrix_world @ tee.data.vertices[i].co): far for i, (far, _) in along_cloth(tee, edges, 0.06 * s).items()}
    rim = lambda p: rims.get(tuple(round(x, 5) for x in p), 9.0)
    flat = lambda p: math.exp(-((p.x / (0.075 * s)) ** 2)) * F.smoothstep(shoulder.z - 0.27 * s, shoulder.z - 0.15 * s, p.z)
    cut = lambda p: F.smoothstep(0.05 * s, 0.21 * s, from_band(p)) * (1.0 - 0.95 * flat(p)) * F.smoothstep(0.004 * s, 0.05 * s, rim(p))
    pit = Vector((abs(shoulder.x) - 0.01 * s, shoulder.y, shoulder.z - 0.085 * s))  # where the sleeve is pressed to the side: no crumbs of folds
    pressed = lambda p: F.smoothstep(0.075 * s, 0.035 * s, (Vector((abs(p.x), p.y, p.z)) - pit).length)
    drape(c, tee, over=[w.part("bottom")], grow=0.045, frames=70, held=held, cut=lambda p: cut(p) * (1 - pressed(p)), bend=1.2, mass=0.22, friction=5.0,
          stiff=lambda p: F.smoothstep(0.024 * s, 0.014 * s, rim(p)), calm=lambda p: max(flat(p) ** 5 if p.y < 0 else 0.0, 0.8 * pressed(p)))
    hip = w.joint("thigh_l", rest=True).z
    low = min((tee.matrix_world @ v.co).z for v in tee.data.vertices)
    print("BELLY", show_skin(c.manifest, w, "top", lambda p: hip - 0.02 * s < p.z < low + 0.16 * s and abs(p.x) < 0.2 * s, show=False), "from", round(hip, 3), "hem", round(low, 3))
    # the jeans' waistband and fly came through where the tee lies on the lap; the tee covers them always
    jeans = w.part("bottom")
    front = min((tee.matrix_world @ v.co).z for v in tee.data.vertices if v.co.y < 0 and abs(v.co.x) < 0.05)
    before = len(jeans.data.vertices)
    F.drop(jeans, lambda _, p: p.z > front + 0.030 * s and p.y < 0.02)
    print("FLY", before - len(jeans.data.vertices), "vertices of the jeans under the tee gone, above", round(front + 0.030 * s, 3))
    w.forget(jeans)
    c.edited.append(jeans)
    for loop in F.boundary_loops(tee):
        neck = (tee.matrix_world @ tee.data.vertices[loop[0]].co).z > shoulder.z
        if not neck:
            even_edge(tee, loop, 60 if len(loop) > 70 else 16, 0.060 * s if len(loop) > 70 else 0.045 * s)
        print("EDGE", len(loop))
    turned_hem(tee, F.boundary_loops(tee), thick=0.0022 * s, deep=0.013 * s)
    socks = w.part("shoes")  # they came through the jeans at the calf
    F.drop(socks, lambda _, p: p.z > 0.135)
    w.forget(socks)
    c.edited.append(socks)
    w.forget(tee)
    A = K.Atlas("usual_plain")
    surfaces(c, A, "cloth")
    b = K.Make("hair_tie", A, "band", "cloth")
    hair_tie(c, b)
    c.add(T.finish_own(b, w), "bones: the forearm's own")


def part_with(obj, pick):
    """The connected part of a garment that holds the first vertex `pick(place)` accepts: its vertices as a set."""
    world = obj.matrix_world
    for part in F.islands(obj):
        if any(pick(world @ obj.data.vertices[i].co) for i in part):
            return set(part)
    return set()


def usual_qiang_ge(c):
    """强哥, the works foreman: dungarees that have been on every site, faded at the knees, one place mended by hand; under them a T-shirt
    gone grey. The straps carry what is in the pocket."""
    w = c.w
    s = P.size_of(w)
    top = w.part("top")
    world = top.matrix_world
    shoulder, hip, knee = (w.joint(n, rest=True) for n in ("upperarm_l", "thigh_l", "calf_l"))
    # ---- the buckles are drawn on the straps' ends: black plastic, a surface of their own
    small = [faces for faces in uv_panels(top) if min((world @ top.data.polygons[f].center).z for f in faces) > shoulder.z - 0.22 * s and len(faces) > 250
             and max(abs((world @ top.data.polygons[f].center).x) for f in faces) < 0.13 * s]
    buckle = [f for faces in small for f in faces]
    print("BUCKLES", [len(f) for f in small])
    shine = top.data.materials[0].copy()
    shine.name = top.data.materials[0].name + "@leather"
    top.data.materials.append(shine)
    dye = top.data.attributes["_DYE"].data
    for f in buckle:
        poly = top.data.polygons[f]
        poly.material_index = len(top.data.materials) - 1
        for i in poly.vertices:
            dye[i].vector = F.srgb("#15181e")
    chosen = set(buckle)  # plastic has corners
    sides = {}
    for poly in top.data.polygons:
        if poly.index in chosen:
            for k in poly.edge_keys:
                sides.setdefault(k, []).append(poly.normal)
    for edge in top.data.edges:
        n = sides.get(edge.key)
        if n and (len(n) < 2 or n[0].angle(n[1], 0.0) > math.radians(28)):
            edge.use_edge_sharp = True
    hard_at = {tuple(round(x, 5) for x in world @ top.data.vertices[i].co) for f in buckle for i in top.data.polygons[f].vertices}
    F.drop_islands(top, [4])  # a paper label that stood off the bib
    # ---- the T-shirt: finer cloth, so that it can fold
    tee = part_with(top, lambda p: abs(p.x) > 0.27 * s and p.z > 0.9)
    divide(top, 1, 0.5, pick=lambda i: i in tee)
    tee = part_with(top, lambda p: abs(p.x) > 0.27 * s and p.z > 0.9)
    at = [world @ v.co for v in top.data.vertices]
    key = lambda p: (round(p.x, 5), round(p.y, 5), round(p.z, 5))
    is_tee = {key(at[i]) for i in tee}
    hard = {i for i, p in enumerate(at) if key(p) in hard_at}
    is_hard = hard_at
    straps = [p for i, p in enumerate(at) if i not in tee and p.z > shoulder.z - 0.10 * s]
    from mathutils.kdtree import KDTree

    tree = KDTree(len(straps))
    for i, p in enumerate(straps):
        tree.insert(p, i)
    tree.balance()
    loaded = lambda p: F.smoothstep(0.030 * s, 0.014 * s, tree.find(p)[2])  # under a strap the shirt cannot move
    crew = [at[i] for loop in F.boundary_loops(top) for i in loop if at[i].z > shoulder.z + 0.01 * s and i in tee]
    band = lambda p: F.smoothstep(0.045 * s, 0.018 * s, min((p - q).length for q in crew))
    rim, pressed = rims_of(top), armpits(w)

    tucked = min(at[i].z for i in tee)  # its end is inside the dungarees

    def held(p):
        if key(p) in is_hard:
            return 1.0
        if key(p) in is_tee:
            return max(loaded(p), band(p), F.smoothstep(tucked + 0.05 * s, tucked + 0.015 * s, p.z), 0.3 * F.smoothstep(shoulder.z - 0.01 * s, shoulder.z + 0.03 * s, p.z))
        bib = F.smoothstep(hip.z + 0.07 * s, hip.z + 0.19 * s, p.z)  # the bib hangs from the straps, the seat is wide, the ends lie on the shoes
        return max(1.0 if p.z > shoulder.z - 0.20 * s else 0.0, 0.10 + 0.84 * bib, F.smoothstep(0.16 * s, 0.10 * s, p.z))

    def cut(p):
        edge = F.smoothstep(0.004 * s, 0.05 * s, rim(p))
        if key(p) in is_tee:
            return 0.75 * edge * (1 - pressed(p)) * (1 - loaded(p)) * (1 - band(p))
        return 0.55 * edge * F.smoothstep(hip.z + 0.20 * s, hip.z + 0.04 * s, p.z)

    hang(c, top, shoulder.z - 0.10 * s, shoulder.z - 0.20 * s, ease=0.003 * s, fall=0.35, pick=lambda p: key(p) in is_tee)
    at = [world @ v.co for v in top.data.vertices]
    is_tee = {key(at[i]) for i in tee}
    is_hard = {key(at[i]) for i in hard}
    rim = rims_of(top)
    buttons = [set(part) for part in F.islands(top) if len(part) < 60]
    drape(c, top, grow=0.05, frames=60, riders=buttons, exact=True, held=held, cut=cut, bend=1.2, mass=0.3, friction=5.0,
          stiff=lambda p: 0.0 if key(p) in is_tee else 1.0, calm=lambda p: 0.8 * pressed(p) if key(p) in is_tee else 0.0)
    for loop in F.boundary_loops(top):
        if loop[0] in tee and top.data.vertices[loop[0]].co.z * world.to_scale().z < shoulder.z:
            even_edge(top, loop, 14, 0.04 * s)
    under_layer(top, tee, 0.003 * s)
    clear_between(top, tee)
    loops = F.boundary_loops(top)
    tee = part_with(top, lambda p: abs(p.x) > 0.27 * s and p.z > 0.9)
    turned = [loop for loop in loops if loop[0] in tee and (len(loop) in (28, 56) or (world @ top.data.vertices[loop[0]].co).z > shoulder.z)]
    print("EDGES", [(len(loop), round((world @ top.data.vertices[loop[0]].co).z, 2), loop[0] in tee) for loop in loops])
    turned_hem(top, turned, thick=0.0024 * s, deep=0.008 * s)
    c.edited.append(top)
    w.forget(top)


def show_skin(manifest, w, slot, where, show=True):
    """Skin that a part hides shown again at the places `where` names (rest pose): a collar that was opened. With `show` False the other
    way round: skin under loose cloth that only a view from below finds."""
    import base64

    part = next((p for p in manifest["parts"] if p["slot"] == slot and "hide" in p), None)
    ids = w.body.data.attributes.get("_VID")
    if part is None or ids is None:
        return 0
    raw, shown = bytearray(base64.b64decode(part["hide"])), 0
    for v in w.body.data.vertices:
        i = int(ids.data[v.index].value)
        if bool(raw[i >> 3] >> (i & 7) & 1) == show and where(w.body.matrix_world @ v.co):
            raw[i >> 3] ^= 1 << (i & 7)
            shown += 1 if show else -1
    part["hide"] = base64.b64encode(bytes(raw)).decode()
    part["hidden"] = part.get("hidden", 0) - shown
    return shown


def usual_lao_zhou(c):
    """老周, a partner: the navy worsted suit he sat through a dinner in. The top button is open, the tie pulled loose, elbows and lap are
    creased; there is a spot of wine on his shirt."""
    import bmesh
    import bpy

    w = c.w
    s = P.size_of(w)
    top = w.part("top")
    world, back = top.matrix_world, top.matrix_world.inverted()
    parts = F.islands(top)
    jacket, trousers, shirt, tie = (set(part) for part in parts[:4])
    print("PARTS", [len(part) for part in parts[:4]])
    neck = w.joint("neck_01", rest=True)
    # ---- the pocket square, gone limp in its pocket, keeps its white
    dye = top.data.attributes["_DYE"].data
    square = []
    for faces in uv_panels(top):
        spots = [world @ top.data.polygons[f].center for f in faces]
        x0, x1, z0, z1 = min(p.x for p in spots), max(p.x for p in spots), min(p.z for p in spots), max(p.z for p in spots)
        if len(faces) < 60 and x0 > 0.02 * s and x1 < 0.14 * s and z0 > neck.z - 0.24 * s and z1 < neck.z - 0.10 * s and z1 - z0 < 0.03 * s and top.data.polygons[faces[0]].vertices[0] in jacket:
            print("SQUARE?", len(faces), [round(v, 3) for v in (x0, x1, z0, z1)])
            square.append((z1, faces))
    for f in max(square)[1] if square else []:
        for i in top.data.polygons[f].vertices:
            dye[i].vector = F.srgb("#a9b1bb")
    # ---- the tie: pulled down and to the side, lying on the shirt all the way
    linen_ = BVHTree.FromPolygons([world @ v.co for v in top.data.vertices], [tuple(p.vertices) for p in top.data.polygons if p.vertices[0] in shirt])

    def lies(z):
        hits = [linen_.ray_cast(Vector((x * s, -0.6, z)), Vector((0, 1, 0)), 0.7)[0] for x in (-0.012, -0.006, 0.006, 0.012)]
        hits = [hit.y for hit in hits if hit]
        return sum(hits) / len(hits) if hits else None

    knot = [world @ top.data.vertices[i].co for i in tie]
    head = max(p.z for p in knot)
    drop, lean = 0.015 * s, math.radians(5)
    for i in tie:
        v = top.data.vertices[i]
        p = world @ v.co
        q = Vector((p.x + math.tan(lean) * (head - p.z) * 0.55 - 0.004 * s, p.y, p.z - drop))
        was, now = lies(p.z), lies(q.z)
        if was is not None and now is not None:
            q.y += min(0.03, max(-0.03, now - was))
        v.co = back @ q
    # ---- the collar: the top button undone, its two ends apart
    bm = bmesh.new()
    bm.from_mesh(top.data)
    bm.verts.ensure_lookup_table()
    inside = {bm.verts[i] for i in shirt}
    of = lambda v: world @ v.co
    mid = sum(of(v).y for v in inside) / len(inside)
    crown = max(of(v).z for v in inside if abs(of(v).x) < 0.006 and of(v).y < mid)
    start = crown - 0.040 * s
    middle = [e for v in inside for e in v.link_edges if all(abs(of(q).x) < 6e-4 and of(q).z > start - 0.002 and of(q).y < mid for q in e.verts)]
    middle = list(set(middle))
    bmesh.ops.split_edges(bm, edges=middle)
    bm.verts.ensure_lookup_table()
    whole = set()
    walk = [v for v in inside if v.is_valid]
    while walk:  # both halves of what was cut
        v = walk.pop()
        if v in whole:
            continue
        whole.add(v)
        walk.extend(e.other_vert(v) for e in v.link_edges)
    for v in whole:
        p = of(v)
        if p.z <= start or p.y > mid + 0.03 * s:
            continue
        side = 1 if p.x > 6e-4 else -1 if p.x < -6e-4 else (1 if sum((world @ f.calc_center_median()).x for f in v.link_faces) > 0 else -1)
        k = F.smoothstep(start, crown, p.z) * F.smoothstep(0.085 * s, 0.015 * s, abs(p.x)) * F.smoothstep(mid + 0.03 * s, mid - 0.02 * s, p.y)
        v.co = back @ (p + Vector((side * 0.013 * s * k, 0.003 * s * k, -0.004 * s * k)))
    print("OPEN", len(middle), "edges from", round(start, 3), "to", round(crown, 3), "whole", len(whole), "of", len(inside))
    bm.to_mesh(top.data)
    bm.free()
    top.data.update()
    w.forget(top)
    # the skin in the opening is shown again; what is under the suit stays hidden
    print("SHOWN", show_skin(c.manifest, w, "top", lambda p: p.z > start - 0.012 * s and abs(p.x) < 0.050 * s and p.y < mid))
    # ---- the cloth: jacket and trousers settle on him; shirt, tie and buttons are where they are
    parts = F.islands(top)
    at = [world @ v.co for v in top.data.vertices]
    before = [p.copy() for p in at]
    rim = rims_of(top)
    key = lambda p: (round(p.x, 5), round(p.y, 5), round(p.z, 5))
    is_jacket, is_trousers = ({key(at[i]) for i in part} for part in parts[:2])
    linen = {key(at[i]) for part in parts[2:4] for i in part}
    riders = [set(part) for part in parts[4:]]
    shoulder, elbow, wrist, hip = (w.joint(n, rest=True) for n in ("upperarm_l", "lowerarm_l", "hand_l", "thigh_l"))
    pressed = armpits(w)
    low = min(p.z for i, p in enumerate(at) if key(p) in is_jacket)

    fork = min((p for p in at if key(p) in is_trousers and abs(p.x) < 0.004 * s), key=lambda p: p.z)  # where the legs part
    crotch = lambda p: F.smoothstep(0.11 * s, 0.07 * s, abs(p.z - fork.z)) * F.smoothstep(0.075 * s, 0.045 * s, abs(p.x))

    def held(p):
        k = key(p)
        if k in is_trousers:
            return max(crotch(p), F.smoothstep(hip.z - 0.02 * s, hip.z + 0.06 * s, p.z), F.smoothstep(0.17 * s, 0.10 * s, p.z), 0.14)
        if k not in is_jacket:
            return 1.0
        x = abs(p.x)
        if x > abs(shoulder.x) + 0.02 * s:  # a sleeve: free round the elbow
            return max(F.smoothstep(abs(shoulder.x) + 0.09 * s, abs(shoulder.x) + 0.03 * s, x), F.smoothstep(abs(wrist.x) - 0.09 * s, abs(wrist.x) - 0.02 * s, x), 0.06)
        chest = F.smoothstep(shoulder.z - 0.30 * s, shoulder.z - 0.16 * s, p.z)
        edge = F.smoothstep(0.10 * s, 0.03 * s, x) if p.y < 0 else 0.0
        return max(0.95 * chest, 0.45 * F.smoothstep(0.045 * s, 0.02 * s, rim(p)), 0.9 * edge * F.smoothstep(low + 0.05 * s, low + 0.2 * s, p.z), 0.10)

    def cut(p):
        k = key(p)
        if k in is_trousers:
            return 0.55 * (1 - crotch(p))
        if k not in is_jacket:
            return 0.0
        return (1 - pressed(p)) * F.smoothstep(0.004 * s, 0.05 * s, rim(p)) * (1.0 if abs(p.x) > abs(shoulder.x) + 0.05 * s else 0.45)

    calm = lambda p: max(0.7 * pressed(p), 0.9 * F.smoothstep(0.05 * s, 0.025 * s, rim(p))) if key(p) in is_jacket else 0.35 if key(p) in is_trousers else 0.0
    how = dict(grow=0.055, frames=45, bend=3.0, mass=0.32, friction=5.0, riders=riders, exact=True)
    drape(c, top, held=lambda p: held(p) if key(p) in is_trousers else 1.0, cut=lambda p: cut(p) if key(p) in is_trousers else 0.0, calm=calm, **how)
    legs = set(parts[1])
    under = cut_from(top, [f.index for f in top.data.polygons if f.vertices[0] in legs], "trousers_only")
    now = {key(world @ top.data.vertices[i].co): key(before[i]) for i in range(len(before))}
    was = lambda p: Vector(now[key(p)])
    free = lambda p: key(p) in now and now[key(p)] in is_jacket
    drape(c, top, over=[under], held=lambda p: held(was(p)) if free(p) else 1.0, cut=lambda p: cut(was(p)) if free(p) else 0.0,
          stiff=lambda p: 0.5 if free(p) and abs(p.x) < abs(shoulder.x) else 0.0, calm=lambda p: calm(was(p)) if free(p) else 0.0, table=True, **how)
    bpy.data.objects.remove(under)
    for part, name in zip(parts, ("jacket", "trousers", "shirt", "tie")):
        far = sorted(((world @ top.data.vertices[i].co - before[i]).length, i) for i in part)[-1]
        print("MOVED", name, round(1000 * far[0]), "mm at", [round(x, 3) for x in before[far[1]]])
    for loop in F.boundary_loops(top):
        spots = [world @ top.data.vertices[i].co for i in loop]
        if len(loop) > 30 and loop[0] in parts[0] and sum(p.z for p in spots) / len(spots) < shoulder.z - 0.15 * s and abs(sum(p.x for p in spots) / len(spots)) < abs(shoulder.x):
            print("HEM of the jacket", len(loop))
            even_edge(top, loop, 14, 0.04 * s)
        elif loop[0] in parts[0] and len(loop) > 8 and abs(sum(p.x for p in spots) / len(spots)) > abs(wrist.x) - 0.08 * s:
            even_edge(top, loop, 12, 0.03 * s)
    # ---- the shirt's cuffs: back where they were (they had gone with the cloth), and the sleeves clear of them all round
    cuffs = [part for part in parts[4:] if len(part) > 80 and all(abs(before[i].x) > abs(wrist.x) - 0.14 * s for i in part)]
    for i in (i for part in cuffs for i in part):
        top.data.vertices[i].co = back @ before[i]
    sleeve_of, cuff_of = parts[0], {i for part in cuffs for i in part}
    faces = [(tuple(p.vertices), p.vertices[0]) for p in top.data.polygons]
    lifted = sunk = 0
    for _ in range(3):
        now_at = [world @ v.co for v in top.data.vertices]
        inner = BVHTree.FromPolygons(now_at, [f for f, i in faces if i in cuff_of]) if cuff_of else None
        for i in sleeve_of:
            p = now_at[i]
            if inner is None or abs(p.x) < abs(wrist.x) - 0.12 * s:
                continue
            side = "l" if p.x > 0 else "r"
            a, b = w.joint(f"lowerarm_{side}", rest=True), w.joint(f"hand_{side}", rest=True)
            way = (b - a).normalized()
            axis = a + way * (p - a).dot(way)
            out = (p - axis).normalized()
            hit = inner.ray_cast(axis + out * 0.12, -out, 0.12)[0]
            if hit is not None and (p - axis).length < (hit - axis).length + 0.0040 * s:
                top.data.vertices[i].co = back @ (axis + out * ((hit - axis).length + 0.0045 * s))
                lifted += 1
        now_at = [world @ v.co for v in top.data.vertices]
        outer = BVHTree.FromPolygons(now_at, [f for f, i in faces if i in sleeve_of])
        for i in cuff_of:  # and between the points of the sleeve, where its faces cut the corner
            p = now_at[i]
            side = "l" if p.x > 0 else "r"
            a, b = w.joint(f"lowerarm_{side}", rest=True), w.joint(f"hand_{side}", rest=True)
            way = (b - a).normalized()
            axis = a + way * (p - a).dot(way)
            out = (p - axis).normalized()
            hit = outer.ray_cast(axis + out * 0.005, out, 0.12)[0]
            if hit is not None and (hit - axis).length < (p - axis).length + 0.0015 * s:
                top.data.vertices[i].co = back @ (axis + out * ((hit - axis).length - 0.0022 * s))
                sunk += 1
    slim_calf(w, top, (0.086 * s, 0.076 * s), pick=set(parts[1]))
    print("CUFFS", [len(part) for part in cuffs], "sleeve lifted", lifted, "cuff sunk", sunk)
    top.data.update()
    w.forget(top)
    # (the loop of the tie lies under the leaves of the collar: the knot hangs just below the open button)


def usual_wang_jie(c):
    """王姐: a heavy fisherman's jumper that has seen many winters, bobbled, its cuffs stretched from being pushed up; a thread of it has
    come loose and hangs."""
    w = c.w
    s = P.size_of(w)
    top = w.part("top")
    world = top.matrix_world
    shoulder, neck = w.joint("upperarm_l", rest=True), w.joint("neck_01", rest=True)
    fill_holes(top)
    divide(top, 1, 0.6)
    pushed_up(w, top, "l", 0.62, folds=4, amp=0.008 * s, gap=0.005 * s, seed=0.4)
    pushed_up(w, top, "r", 0.50, folds=5, amp=0.008 * s, gap=0.005 * s, seed=2.1)
    longer_body(w, top, 0.02 * s)
    hang(c, top, shoulder.z - 0.10 * s, shoulder.z - 0.20 * s, ease=0.010 * s)
    rim, pressed = rims_of(top), armpits(w, 0.055, 0.105)
    band = [world @ top.data.vertices[i].co for loop in loops_at(top, shoulder.z, 9.0) for i in loop]
    from_band = lambda p: min((p - q).length for q in band)
    elbow = abs(w.joint("lowerarm_l", rest=True).x)
    low = min((world @ v.co).z for v in top.data.vertices)
    flat = lambda p: math.exp(-((p.x / (0.07 * s)) ** 2)) * F.smoothstep(shoulder.z - 0.27 * s, shoulder.z - 0.15 * s, p.z) * (p.y < 0)
    arm = lambda p: F.smoothstep(elbow - 0.07 * s, elbow - 0.02 * s, abs(p.x))
    held = lambda p: max(F.smoothstep(0.05 * s, 0.02 * s, from_band(p)), 0.3 * F.smoothstep(shoulder.z - 0.01 * s, shoulder.z + 0.03 * s, p.z), 0.92 * arm(p),
                         0.7 * F.smoothstep(low + 0.075 * s, low + 0.03 * s, p.z))
    cut = lambda p: F.smoothstep(0.05 * s, 0.2 * s, from_band(p)) * (1 - 0.95 * flat(p)) * (1 - pressed(p)) * (1 - arm(p)) * F.smoothstep(0.004 * s, 0.05 * s, rim(p))
    drape(c, top, over=[w.part("bottom")], grow=0.05, frames=60, held=held, cut=cut, bend=4.0, mass=0.45, friction=5.0,
          stiff=lambda p: F.smoothstep(0.045 * s, 0.03 * s, rim(p)),
          calm=lambda p: max(flat(p) ** 5, 0.9 * pressed(p), 0.9 * F.smoothstep(low + 0.07 * s, low + 0.035 * s, p.z)), table=True)
    for loop in F.boundary_loops(top):
        if (world @ top.data.vertices[loop[0]].co).z < shoulder.z:
            even_edge(top, loop, 12, 0.04 * s)
    lighter(top, 0.6)
    F.reset_hidden(c.manifest, "top")
    print("HIDDEN", F.hide_under(c.manifest, w, "top", [top], reach=0.045, neck=0.034))
    print("CUFFS OPEN", F.open_cuffs(c.manifest, w, "top", top))
    w.forget(top)
    A = K.Atlas("usual_wang_jie")
    surfaces(c, A, "cloth")
    # ---- the thread: from the cuff of the arm that holds the cards, down with the weight it has not got
    c.seated()
    shell = w.shell([top])
    a, d = w.joint("lowerarm_l"), w.joint("hand_l")
    here = a.lerp(d, 0.585)
    under = shell.cast(here + Vector((0.0, -0.02, -0.12)), here, 0.13)
    root = under[0] if under else here + Vector((0, 0, -0.04))
    print("THREAD", [round(v, 3) for v in root])
    b = K.Make("thread", A, "yarn", "cloth")
    b.begin(root, bones={"lowerarm_l": 1.0})
    line = [root + Vector((0.0065 * math.sin(3.4 * k) * k, -0.010 * k + 0.005 * math.sin(5.0 * k + 1) * k, 0.004 - 0.066 * k)) * s for k in (i / 14 for i in range(15))]
    b.rope(line, 0.0011 * s, "yarn", sides=5, kind="cloth")
    b.end()
    c.add(T.finish_own(b, w), "bones: the forearm's own")


def usual_keke(c):
    """可可, the designer: a coarse ribbed turtleneck of charcoal wool, its collar pulled out of shape, its sleeves too long; a strip of
    masking tape with pencil marks still sticks to one of them."""
    w = c.w
    s = P.size_of(w)
    top = w.part("top")
    world, back = top.matrix_world, top.matrix_world.inverted()
    shoulder, neck = w.joint("upperarm_l", rest=True), w.joint("neck_01", rest=True)
    # ---- the picture: one strip of the collar's inside lies outside of it (the tailor paints one square only)
    for faces in uv_panels(top):
        layer = top.data.uv_layers.active.data
        loops = [i for f in faces for i in top.data.polygons[f].loop_indices]
        spots = [layer[i].uv.copy() for i in loops]
        low, high = (Vector((f(p.x for p in spots), f(p.y for p in spots))) for f in (min, max))
        if low.y < -0.02 or high.x > 1.02 or high.y > 1.02:
            print("PANEL MOVED", len(faces), [round(v, 3) for v in (*low, *high)])
            for i, p in zip(loops, spots):
                layer[i].uv = (0.61 + 0.37 * (p.x - low.x) / (high.x - low.x), 0.765 + 0.014 * (p.y - low.y) / (high.y - low.y))
    # ---- the collar: pulled wide, sunk in on itself, lower in front than behind
    foot = neck.z - 0.002 * s
    crew = [v for v in top.data.vertices if abs((world @ v.co).x) < 0.056 * s and (world @ v.co).z > foot]
    mid = sum(((world @ v.co).y for v in crew), 0.0) / len(crew)
    tall = max((world @ v.co).z for v in crew) - foot
    print("COLLAR", len(crew), "tall", round(tall, 4), "mid", round(mid, 4))
    for v in crew:
        p = world @ v.co
        h = (p.z - foot) / tall
        a = math.atan2(p.x, -(p.y - mid))  # 0 in front
        front = 0.5 + 0.5 * math.cos(a)
        wide = 1.0 + h * (0.17 + 0.10 * front) + 0.045 * h * math.sin(h * 9.0 + 1.3 * math.sin(2 * a + 0.6)) + 0.02 * h * math.sin(5 * a + 1.0)
        z = foot + (p.z - foot) * (1.0 - 0.18 - 0.36 * front * h) + 0.0035 * s * h * math.sin(3 * a + 0.5)
        v.co = back @ Vector((p.x * wide, mid + (p.y - mid) * wide - 0.006 * s * front * h, z))
    top.data.update()
    longer_sleeves(w, top, 0.030 * s, wide=0.10)
    longer_body(w, top, 0.035 * s)
    hang(c, top, shoulder.z - 0.10 * s, shoulder.z - 0.20 * s, ease=0.007 * s)
    rim, pressed = rims_of(top), armpits(w, 0.055, 0.105)
    flat = lambda p: math.exp(-((p.x / (0.07 * s)) ** 2)) * F.smoothstep(shoulder.z - 0.27 * s, shoulder.z - 0.15 * s, p.z) * (p.y < 0)
    arm = lambda p: F.smoothstep(abs(shoulder.x) + 0.02 * s, abs(shoulder.x) + 0.07 * s, abs(p.x))
    wrist = abs(w.joint("hand_l", rest=True).x)
    elbow = abs(w.joint("lowerarm_l", rest=True).x)
    low = min((world @ v.co).z for v in top.data.vertices)
    held = lambda p: max(F.smoothstep(neck.z - 0.030 * s, neck.z - 0.004 * s, p.z) * F.smoothstep(0.10 * s, 0.075 * s, abs(p.x)),
                         0.3 * F.smoothstep(shoulder.z - 0.01 * s, shoulder.z + 0.03 * s, p.z), F.smoothstep(wrist - 0.05 * s, wrist - 0.015 * s, abs(p.x)),
                         0.7 * F.smoothstep(low + 0.075 * s, low + 0.03 * s, p.z))  # its band grips the hips, the rest falls over it
    cut = lambda p: F.smoothstep(neck.z - 0.02 * s, neck.z - 0.16 * s, p.z) * (1 - 0.95 * flat(p)) * (1 - pressed(p)) * F.smoothstep(0.004 * s, 0.05 * s, rim(p))
    drape(c, top, over=[w.part("bottom")], grow=0.05, frames=70, held=held, cut=lambda p: max(cut(p), 0.7 * arm(p) * (1 - pressed(p))), bend=2.6, mass=0.34, friction=5.0,
          stiff=lambda p: F.smoothstep(0.045 * s, 0.03 * s, rim(p)), calm=lambda p: max(flat(p) ** 5, 0.9 * pressed(p), 0.25 * arm(p), 0.9 * F.smoothstep(low + 0.07 * s, low + 0.035 * s, p.z), 0.35 * F.smoothstep(0.06 * s, 0.03 * s, abs(abs(p.x) - elbow))), table=True)
    for loop in F.boundary_loops(top):
        even_edge(top, loop, 16, 0.045 * s)
    lighter(top, 0.56)
    # ---- the cuffs over the hands: the cloth past the wrist follows the hand (longer_sleeves), the ring before it the forearm alone,
    # and the weights stepped from one to the other. A bent wrist (the phone held up) then folded the cuff's edge into a peak over the
    # back of the hand, right under the wearer's eyes. Blurred over the cloth from 7 to 2 cm before the wrist: the cloth past that keeps
    # the skin's weights, so the skin under it (shown, see open_cuffs) stays under it (blurred too, the skin came through it).
    from gala import soften_weights
    blur = {}
    for side, v, p, u, off, way, long in forearms(w, top):
        a = (u - 1) * long
        blur[v.index] = F.smoothstep(-0.07 * s, -0.045 * s, a) * (1 - F.smoothstep(-0.025 * s, -0.012 * s, a))
    print("CUFF weights blurred at", soften_weights(top, lambda v: blur.get(v.index, 0.0), rounds=16), "points")
    F.reset_hidden(c.manifest, "top")
    print("HIDDEN", F.hide_under(c.manifest, w, "top", [top], reach=0.045, neck=0.034))
    print("CUFFS OPEN", F.open_cuffs(c.manifest, w, "top", top))
    w.forget(top)
    pants = w.part("bottom")
    divide(pants, 1, 0.8)
    c.edited.append(pants)
    w.forget(pants)
    A = K.Atlas("usual_keke")
    surfaces(c, A, "cloth")
    b = K.Make("tape", A, "tape", "cloth")
    shell = on_sleeve(c, b, top, "l", 0.50, "tape", 0.078 * s, 0.024 * s, turn=14)
    c.add(P.finish_skinned(b, w, shell), "surface under it")


def collar_in(w, obj, points, side=1, behind=124.0, there=92.0, off=0.003, short=0.55):
    """One leaf of a turned-down collar tucked inside its own band, as after dressing in the dark: from `there` degrees (0 in front,
    180 behind) to the front the leaf goes up over the fold and down on the inside; between `behind` and `there` it stands up."""
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    mesh = obj.data
    at = {i: world @ mesh.vertices[i].co for i in points}
    centre = Vector((0.0, sum(p.y for p in at.values()) / len(at), 0.0))
    turn = lambda p: math.degrees(math.atan2(side * p.x, -(p.y - centre.y)))
    radial = lambda p: Vector((p.x, p.y - centre.y, 0.0)).normalized()
    # the band looks at the neck, the leaf away from it: the fold is where the cloth turns over
    looks = {i: (world.to_3x3() @ mesh.vertices[i].normal).normalized().dot(radial(at[i])) for i in points}
    beside = {i: [] for i in points}
    for e in mesh.edges:
        i, j = e.vertices
        if i in beside and j in beside:
            beside[i].append(j)
            beside[j].append(i)
    leaf = {i for i in points if looks[i] > 0.12}
    fold = [i for i in points if i not in leaf and any(j in leaf for j in beside[i])]
    done = 0
    for i in leaf:
        p = at[i]
        a = turn(p)
        k = F.smoothstep(behind, there, a) if a > 0 else 0.0
        if k <= 0:
            continue
        near = sorted(fold, key=lambda j: (at[j] - p).length_squared)[:3]
        share = [1 / ((at[j] - p).length + 0.001) for j in near]
        top = sum((at[j] * q for j, q in zip(near, share)), Vector()) / sum(share)
        out = radial(top)
        d = p - top
        flat, high = d.dot(out), d.z
        aside = d - out * flat - Z * high
        long_ = math.hypot(flat, high)
        was = math.atan2(flat, high)  # from straight up, outwards
        angle = was + (-(math.pi + 0.10) - was) * k
        long_ *= 1 - (1 - short) * F.smoothstep(0.0, 0.5, k)  # it stands up nowhere at its full height
        q = top + out * (math.sin(angle) * long_ - off * F.smoothstep(0.6, 1.0, k)) + Z * (math.cos(angle) * long_) + aside * (1 - 0.6 * k)
        mesh.vertices[i].co = back @ q
        done += 1
    mesh.update()
    w.forget(obj)
    print("COLLAR", done, "points of the leaf turned in; leaf", len(leaf), "fold", len(fold), "of", len(points))


def usual_a_jie(c):
    """阿杰: a soft navy shirt in its third day, sleeves pushed up as they came, one half of the collar still turned in; jeans bagged at the
    knee; the staff card hangs with its back to the front. His trainers bear no maker's marks."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("usual_a_jie")
    surfaces(c, A, "leather")
    white_trainers(c, A)
    suit = w.part("top")
    world, back = suit.matrix_world, suit.matrix_world.inverted()
    hip, knee, shoulder, elbow, neck = (w.joint(n, rest=True) for n in ("thigh_l", "calf_l", "upperarm_l", "lowerarm_l", "neck_01"))
    # ---- shirt and jeans are one mesh, and apart only in the picture: each its own dye
    dye = suit.data.attributes["_DYE"].data
    panels = uv_panels(suit)
    shirt, collar = set(), set()
    for faces in panels:
        ids = {i for f in faces for i in suit.data.polygons[f].vertices}
        low = min((world @ suit.data.vertices[i].co).z for i in ids)
        if low > hip.z:
            shirt |= ids
            if low > shoulder.z - 0.02 * s and len(faces) > 100:
                collar |= ids
    jeans = set(range(len(suit.data.vertices))) - shirt
    for i in jeans:
        dye[i].vector = F.srgb(JEANS)
    print("PARTS shirt", len(shirt), "collar", len(collar), "jeans", len(jeans))
    # ---- as he put it on, and what he did with the sleeves since
    collar_in(w, suit, collar)
    pushed_up(w, suit, "l", 0.60, folds=4, amp=0.0062 * s, gap=0.004 * s, seed=1.3)
    pushed_up(w, suit, "r", 0.86, folds=5, amp=0.0050 * s, gap=0.004 * s, seed=0.2)
    # ---- the knees keep the shape of the day: pushed out in front, slack above and below
    for i in jeans:
        v = suit.data.vertices[i]
        p = world @ v.co
        side = 1 if p.x > 0 else -1
        q = Vector((side * p.x, p.y, p.z)) - knee
        k = math.exp(-((q.z - 0.004) / 0.075) ** 2) * F.smoothstep(0.03, -0.05, q.y)
        v.co = back @ (p + Vector((0, -0.016 * s * k, -0.004 * s * k)))
    suit.data.update()
    w.forget(suit)
    key = lambda p: (round(p.x, 5), round(p.y, 5), round(p.z, 5))
    legs = {key(world @ suit.data.vertices[i].co) for i in jeans}
    stiff_neck = {key(world @ suit.data.vertices[i].co) for i in collar}
    pressed, rim = armpits(w, 0.06, 0.12), rims_of(suit)
    fork = min((world @ suit.data.vertices[i].co for i in jeans if abs((world @ suit.data.vertices[i].co).x) < 0.006 * s), key=lambda p: p.z)
    crotch = lambda p: F.smoothstep(0.12 * s, 0.08 * s, abs(p.z - fork.z)) * F.smoothstep(0.080 * s, 0.050 * s, abs(p.x))
    seam = min((world @ suit.data.vertices[i].co).z for i in shirt)

    def held(p):
        if key(p) in stiff_neck:
            return 1.0
        if key(p) in legs:
            return max(crotch(p), F.smoothstep(hip.z - 0.06 * s, hip.z + 0.02 * s, p.z), F.smoothstep(0.17 * s, 0.10 * s, p.z), 0.12)
        if abs(p.x) > abs(elbow.x) - 0.05 * s:
            return 0.92 * F.smoothstep(abs(elbow.x) - 0.05 * s, abs(elbow.x) - 0.01 * s, abs(p.x))
        return max(F.smoothstep(shoulder.z + 0.02 * s, shoulder.z + 0.06 * s, p.z), 0.85 * F.smoothstep(seam + 0.035 * s, seam + 0.005 * s, p.z), 0.04)

    def cut(p):
        if key(p) in stiff_neck:
            return 0.0
        if key(p) in legs:
            return 0.7 * F.smoothstep(hip.z + 0.03 * s, hip.z - 0.10 * s, p.z) * (1 - crotch(p))
        placket = math.exp(-((p.x / (0.022 * s)) ** 2)) if p.y < 0 else 0.0
        return (1 - pressed(p)) * (1 - 0.8 * placket) * F.smoothstep(abs(elbow.x) - 0.01 * s, abs(elbow.x) - 0.06 * s, abs(p.x)) * F.smoothstep(shoulder.z + 0.05 * s, shoulder.z, p.z)

    drape(c, suit, grow=0.055, frames=55, held=held, cut=cut, bend=1.1, mass=0.24, friction=5.0, exact=True, table=True,
          stiff=lambda p: 0.6 if key(p) in legs else 0.4 * F.smoothstep(0.03 * s, 0.01 * s, rim(p)), calm=lambda p: max(0.95 * pressed(p), 0.08 if key(p) in legs else 0.0))
    # ---- the shirt's own hem over the jeans: cut apart along the seam (each cloth then ends in its own dye), and drawn down over it
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(suit.data)
    bm.faces.ensure_lookup_table()
    is_shirt = [False] * len(bm.faces)
    for faces in panels:
        if (world @ suit.data.vertices[suit.data.polygons[faces[0]].vertices[0]].co).z > seam - 0.001 and all(i in shirt for i in suit.data.polygons[faces[0]].vertices):
            for f in faces:
                is_shirt[f] = True
    between = [e for e in bm.edges if len(e.link_faces) == 2 and is_shirt[e.link_faces[0].index] != is_shirt[e.link_faces[1].index]]
    kind = bm.faces.layers.int.new("shirt")
    for f in bm.faces:
        f[kind] = int(is_shirt[f.index])
    bmesh.ops.split_edges(bm, edges=between)
    layer = bm.verts.layers.float_vector.get("_DYE")
    navy = next(v[layer].copy() for v in bm.verts if v.index in shirt and all(f[kind] for f in v.link_faces) and v.link_faces)
    hem = set()
    for v in bm.verts:
        mine = all(f[kind] for f in v.link_faces)
        v[layer] = navy if mine else Vector(F.srgb(JEANS))
        if mine and v.is_boundary and abs((world @ v.co).x) < abs(shoulder.x) and (world @ v.co).z < shoulder.z - 0.2 * s:
            hem.add(v)
    rows = {v: 0 for v in hem}
    edge = list(hem)
    for row in (1, 2, 3):
        edge = [o for v in edge for e in v.link_edges for o in (e.other_vert(v),) if o not in rows and not rows.update({o: row})]
    turnm = world.to_3x3()
    for v, row in rows.items():
        k = (1.0, 0.7, 0.4, 0.15)[row]
        out = (turnm @ v.normal).normalized()
        v.co = back @ (world @ v.co + (Vector((out.x, out.y, 0)) * 0.0045 - Z * 0.010) * s * k)
    print("SEAM", len(between), "edges cut,", len(hem), "points of the hem")
    bm.to_mesh(suit.data)
    bm.free()
    suit.data.update()
    for loop in F.boundary_loops(suit):
        spots = [world @ suit.data.vertices[i].co for i in loop]
        if len(loop) > 40 and abs(sum(p.z for p in spots) / len(spots) - seam) < 0.06 * s:
            even_edge(suit, loop, 16, 0.03 * s)
    cuffs = [loop for loop in F.boundary_loops(suit) if sum(abs((world @ suit.data.vertices[i].co).x) for i in loop) / len(loop) > abs(elbow.x)]
    for loop in cuffs:
        clean_cuff(w, suit, "l" if (world @ suit.data.vertices[loop[0]].co).x > 0 else "r", loop)
    turned_hem(suit, cuffs, thick=0.0026 * s, deep=0.012 * s)
    slim_calf(w, suit, (0.086 * s, 0.076 * s))
    # the skin that came out of the sleeves; everything else stays hidden under the clothes
    def out_of_sleeve(p):
        side = "l" if p.x > 0 else "r"
        a, b = w.joint(f"lowerarm_{side}", rest=True), w.joint(f"hand_{side}", rest=True)
        return abs(p.x) > abs(a.x) and (p - a).dot(b - a) / (b - a).length_squared > {"l": 0.60, "r": 0.86}[side] - 0.09

    print("SHOWN", show_skin(c.manifest, w, "top", out_of_sleeve))
    # his shirt is sewn to his trousers: under the front that lies on the lap the crotch gives way softly, or points of it hang down
    middle = Vector((0.0, -0.02, hip.z - 0.13))
    F.ease_weights(w, suit, lambda p: F.smoothstep(0.13, 0.07, (p - middle).length), 30)
    if suit not in c.edited:
        c.edited.append(suit)
    w.forget(suit)
    # his socks end under the hem of the trousers: higher up the shin they came through the cloth
    socks = w.part("shoes")
    F.drop(socks, lambda _, p: p.z > 0.135)
    w.forget(socks)
    # ---- the staff card on its band, its back to the front
    verts, shell = sheet_of(w, A, "band", neck.z + 0.030 * s, 430, (suit,))
    b = K.Make("lanyard_and_card", A, "band", "cloth")
    way = K.rounded([(2, 26), (40, 12), (84, 2), (150, 0), (206, 24), (234, 74), (252, 140), (280, 206), (303, 246)], 3)
    # round the neck it lies outside on the collar, a finger's breadth under its upper edge: at the edge itself it jumped between cloth and skin
    ring = [(math.degrees(math.atan2(p.x - neck.x, neck.y - p.y)), p.z) for p in (world @ v.co for v in suit.data.vertices)
            if p.z > neck.z - 0.04 * s and math.hypot(p.x - neck.x, p.y - neck.y) < 0.095 * s]
    apart = lambda a, b: abs((a - b + 180) % 360 - 180)
    course = []
    for x, y in way + [(610 - x, y) for x, y in way[::-1]]:
        at = max(-179.9, min(179.9, K.bearing(x)))
        top = max([z for a, z in ring if apart(a, at) < 12] or [neck.z])
        low = next((k for k in range(0, 110, 2) if K.on_sheet(verts, at, k)[0].z < top - 0.013 * s), y)
        course.append([at, y + (max(y, low) - y) * F.smoothstep(38, 60, abs(at))])
    print("BAND", [(round(a), round(y)) for a, y in course[::4]])
    for _ in range(6):
        ys = [y for _, y in course]
        for i in range(1, len(course) - 1):
            course[i][1] = 0.5 * ys[i] + 0.25 * (ys[i - 1] + ys[i + 1])
    line = []
    for at, y in course:
        q, o = K.on_sheet(verts, at, y)
        line.append((q + o * 0.0034 * s, o))
    pts = smooth_path([q for q, _ in line], 3, closed=False)
    even = resample(pts, 56, closed=False)
    outs = [min(line, key=lambda e: (e[0] - q).length_squared)[1] for q in even]
    grid = [[], [], []]
    for i, q in enumerate(even):
        d = (even[min(len(even) - 1, i + 1)] - even[max(0, i - 1)]).normalized()
        across = d.cross(outs[i]).normalized()
        for k, side in enumerate((-0.0062, 0.0, 0.0062)):
            grid[k].append(q + across * side * s + outs[i] * (0.0006 if k == 1 else 0.0) * s)
    b.cloth(grid, lambda i, r: (i / 55, 0.1 + 0.4 * r), kind="cloth")
    p, out = K.on_sheet(verts, 0.0, 246)
    b.begin(p)
    out = Vector((0.05, out.y, 0.25 * out.z)).normalized()
    m = facing(p + out * 0.0060 * s, out)
    b.region = "steel"
    b.box(m @ move(0, 0, -0.003 * s), (0.0140 * s, 0.0046, 0.0100 * s), A.mat("leather"))
    b.box(m @ move(0, 0, -0.0120 * s), (0.0056 * s, 0.0034, 0.0120 * s), A.mat("leather"))
    hw, hh = 0.0280 * s, 0.0430 * s
    mc = m @ move(0, 0, -0.0160 * s - hh) @ Matrix.Rotation(math.radians(-4.0), 4, "Y")
    corners = [(math.copysign(hw - 0.004, x) + 0.004 * math.cos(a), math.copysign(hh - 0.004, z) + 0.004 * math.sin(a)) for x, z, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for a in (math.radians(a0 + 45 * q) for q in range(3))]
    slab(b, mc, corners, 0.0024 * s, "card_back", body="steel", kind="leather", bevel=0.985)
    b.end()
    c.add(P.finish_skinned(b, w, shell, smooth=1, limit=ARMS_LESS), "surface under it (the card anchored)")
    c.bake = 0.5  # the copied trainers bring the build's shade with them: the band and the card need one too
    c.pale = (A, ("card_back",), 0.4)


def usual_vivian(c):
    """薇薇安, who does not get tired: a pressed suit, shirt cuffs that show the same finger's breadth on both sides; folds only where she
    sits, and sharp. Nothing is wrong but a red pen, clipped into the front of the jacket."""
    w = c.w
    s = P.size_of(w)
    suit = w.part("top")
    world = suit.matrix_world
    hip, shoulder, elbow, wrist = (w.joint(n, rest=True) for n in ("thigh_l", "upperarm_l", "lowerarm_l", "hand_l"))
    waist = P.waist(w, rest=True)
    # ---- small things that weigh more than the skirt: the shirt's buttons are painted (tailor.mjs), the jacket's two stay
    drop = set()
    for part in F.islands(suit):
        if len(part) < 400 and min((world @ suit.data.vertices[i].co).z for i in part) > waist:
            spots = [world @ suit.data.vertices[i].co for i in part]
            if max(p.x for p in spots) - min(p.x for p in spots) < 0.0105 * s:
                drop |= set(part)
    F.drop(suit, lambda i, _: i in drop)
    w.forget(suit)
    print("BUTTONS off", len(drop))
    # ---- the jacket's lower edge: the library turns it in, a second layer a few millimetres behind the first. Simulated, its points came out
    # over her lap as dark nicks; cut away ring by ring before, a sewn hem made again after
    trimmed = 0
    for _ in range(8):
        at = [world @ v.co for v in suit.data.vertices]
        coat_part = set(max(F.islands(suit), key=lambda part: max(abs(at[i].x) for i in part)))
        coat_low = min(at[i].z for i in coat_part)
        tree = BVHTree.FromPolygons(at, [tuple(p.vertices) for p in suit.data.polygons])
        gone = set()
        for loop in F.boundary_loops(suit):
            for i in loop:
                if i in coat_part and at[i].z < coat_low + 0.07 * s:
                    axis = w.axis(at[i].z)
                    out = Vector((at[i].x - axis.x, at[i].y - axis.y, 0.0)).normalized()
                    if tree.ray_cast(at[i] + out * 0.0004, out, 0.008 * s)[0] is not None:
                        gone.add(i)
        if not gone:
            break
        trimmed += len(gone)
        F.drop(suit, lambda i, _: i in gone)
    w.forget(suit)
    print("TURNED-IN EDGE off", trimmed)
    # ---- the skirt with cloth enough to fold across the lap
    parts = F.islands(suit)
    skirt = set(min(parts, key=lambda part: abs(len(part) - 1015)))
    divide(suit, 1, 0.5, pick=lambda i: i in skirt)
    at = [world @ v.co for v in suit.data.vertices]
    before = [p.copy() for p in at]
    key = lambda p: (round(p.x, 5), round(p.y, 5), round(p.z, 5))
    parts = F.islands(suit)
    print("PARTS", [len(part) for part in parts])
    jacket = max(parts, key=lambda part: max(abs(at[i].x) for i in part))
    skirt = min((part for part in parts if part is not jacket), key=lambda part: min(at[i].z for i in part))
    is_jacket, is_skirt = {key(at[i]) for i in jacket}, {key(at[i]) for i in skirt}
    riders = [set(part) for part in parts if len(part) < 400]
    rim, pressed = rims_of(suit), armpits(w)
    low = min(at[i].z for i in skirt)

    def held(p):
        if key(p) in is_skirt:
            return max(F.smoothstep(hip.z - 0.02 * s, hip.z + 0.05 * s, p.z), 0.6 * F.smoothstep(low + 0.05 * s, low + 0.015 * s, p.z), 0.92 * F.smoothstep(-0.02 * s, 0.03 * s, p.y), 0.08)
        if key(p) not in is_jacket:
            return 1.0
        x = abs(p.x)
        if x > abs(shoulder.x) + 0.02 * s:
            return max(F.smoothstep(abs(shoulder.x) + 0.10 * s, abs(shoulder.x) + 0.04 * s, x), F.smoothstep(abs(wrist.x) - 0.10 * s, abs(wrist.x) - 0.04 * s, x), 0.30)
        return max(F.smoothstep(waist - 0.03 * s, waist + 0.05 * s, p.z), 0.45)

    def cut(p):
        if key(p) in is_skirt:
            return 0.6 * F.smoothstep(low + 0.02 * s, low + 0.07 * s, p.z) * F.smoothstep(0.02 * s, -0.03 * s, p.y)
        if key(p) not in is_jacket:
            return 0.0
        return 0.5 * (1 - pressed(p)) * F.smoothstep(0.004 * s, 0.05 * s, rim(p)) * F.smoothstep(abs(shoulder.x) + 0.04 * s, abs(shoulder.x) + 0.10 * s, abs(p.x))

    drape(c, suit, grow=0.05, frames=50, held=held, cut=cut, bend=3.2, mass=0.28, friction=5.0, riders=riders, exact=True, table=True,
          calm=lambda p: max(0.5 * pressed(p), 0.9 * F.smoothstep(0.04 * s, 0.02 * s, rim(p))))
    # the back of the skirt ends on the cushion: longer, it hung down before the seat between her calves
    turned = world.inverted()
    for i in skirt:
        short = F.smoothstep(-0.01 * s, 0.03 * s, before[i].y) * F.smoothstep(low + 0.17 * s, low, before[i].z)
        suit.data.vertices[i].co = turned @ (world @ suit.data.vertices[i].co + Z * 0.055 * s * short)
    hem_ = {i for i in skirt if at[i].z < low + 0.25 * s}
    # nothing crumples on the pressed one: the skirt over the cushion's edge and the jacket's lower edge are ironed where she sits
    now = {key(world @ v.co): v.index for v in suit.data.vertices}
    skirt_, jacket_ = set(skirt), set(jacket)
    base, coat = min(before[i].z for i in skirt), min(before[i].z for i in jacket)

    def ironed(p):
        i = now.get(key(p))
        if i in skirt_:
            r = before[i]
            return F.smoothstep(-0.075 * s, -0.02 * s, r.y) * F.smoothstep(base + 0.34 * s, base + 0.22 * s, r.z)
        return 0.0

    def edge_ironed(p):
        i = now.get(key(p))
        return 0.8 * F.smoothstep(coat + 0.09 * s, coat + 0.03 * s, before[i].z) if i in jacket_ else 0.0

    pressed_flat(c, suit, ironed, 60)
    edge_ = {key(world @ suit.data.vertices[i].co) for i in hem_}
    straight_hem(c, suit, lambda p: key(p) in edge_, 0.085 * s, shape=5)
    place = lambda p: now.get(key(p))
    low_front = lambda p: 1.0 if place(p) in jacket_ and before[place(p)].z < coat + 0.16 * s and before[place(p)].y < 0 else 0.0
    by_now = lambda: now.update({key(world @ v.co): v.index for v in suit.data.vertices})
    by_now()
    laid_on(c, suit, jacket_, skirt_, low_front, 0.006 * s, 0.0)
    by_now()
    pressed_flat(c, suit, edge_ironed, 8)
    sunk_under(c, suit, skirt_, jacket_, 0.004 * s, reach=0.012 * s, clear=0.004 * s, off_skin=0.008 * s)
    for _ in range(3):
        by_now()
        pressed_flat(c, suit, edge_ironed, 3)
        by_now()
        laid_on(c, suit, jacket_, skirt_, low_front, 0.006 * s, 0.0, rounds=1)
    for name, part in (("jacket", jacket), ("skirt", skirt)):
        far = sorted(((world @ suit.data.vertices[i].co - before[i]).length, i) for i in part)[-1]
        print("MOVED", name, round(1000 * far[0]), "mm at", [round(x, 3) for x in before[far[1]]])
    # what lay covered in the build was baked nearly black: the jacket's turned-in edge and the skirt under it. A point of either that
    # comes out over her lap then reads as a hole; with a floor to its shade it is the same cloth
    shade, lifted = suit.data.attributes.get("_AO"), 0
    for i in list(jacket) + list(skirt):
        near_edge = F.smoothstep(coat + 0.10 * s, coat + 0.06 * s, before[i].z) if i in jacket_ else F.smoothstep(base + 0.12 * s, base + 0.18 * s, before[i].z)
        if shade and shade.data[i].value < 0.62 * near_edge:
            shade.data[i].value = 0.62 * near_edge
            lifted += 1
    print("SHADE lifted at", lifted)
    jacket_loops = [loop for loop in F.boundary_loops(suit) if all(i in jacket_ for i in loop)]
    chains = []
    for loop in jacket_loops:
        low_ = [before[i].z < coat + 0.05 * s for i in loop]
        if all(low_) or not any(low_):
            continue
        k = low_.index(False)
        run = []
        for step in range(len(loop)):
            i = loop[(k + step) % len(loop)]
            if before[i].z < coat + 0.05 * s:
                run.append(i)
            elif run:
                chains.append(run)
                run = []
        if run:
            chains.append(run)
    chains = [chain for chain in chains if len(chain) > 6]
    print("HEM of the jacket", [len(chain) for chain in chains])
    turned_hem(suit, chains, thick=0.0020 * s, deep=0.010 * s)
    lighter(suit, 0.62)
    F.reset_hidden(c.manifest, "top")
    print("HIDDEN", F.hide_under(c.manifest, w, "top", [suit], reach=0.045))
    print("CUFFS OPEN", F.open_cuffs(c.manifest, w, "top", suit))
    if suit not in c.edited:
        c.edited.append(suit)
    w.forget(suit)
    A = K.Atlas("usual_vivian")
    surfaces(c, A, "cloth", "leather")
    # ---- the shirt's cuffs
    skin = w.shell([w.body], rest=True)
    b = K.Make("shirt_cuffs", A, "linen", "cloth")
    for side in "lr":
        arm = P.limb_points(w, side)
        ends = [max((world @ v.co).x * (1 if side == "l" else -1) for v in suit.data.vertices)]
        t1 = max((t / 200 for t in range(300, 400) if abs(P.limb_at(arm, t / 200)[0].x) < ends[0] - 0.006 * s), default=1.9)
        print("CUFF", side, round(t1, 3))
        down = K.under_side(w, c.design, side)
        K.limb_cloth(w, b, "linen", side, skin, [(t1 - 0.10, None, 0.0004), (t1 + 0.010, None, 0.0008), (t1 + 0.042, None, 0.0008), (t1 + 0.048, None, 0.0), (t1 + 0.046, None, -0.0018)], count=22, lift=0.0044 * s, flat=(down, 0.0012))
    c.add(T.finish_own(b, w), "bones: the forearm's own")
    # ---- plain opaque tights: sheer ones read as bare brown legs through the smoked glass
    # (never the first piece: thinned, it has lost its bones, and all are joined to the first)
    K.stockings(c, A, region="tights", ratio=0.36, shod=K.in_boot(c))
    # darker towards the top, or the light from the front draws a pale triangle between the thighs
    tights, knee = c.items[-1][0], w.joint("calf_l", rest=True)
    layer = tights.data.uv_layers.active
    for loop in tights.data.loops:
        p = tights.matrix_world @ tights.data.vertices[loop.vertex_index].co
        layer.data[loop.index].uv = A.uv("tights", 0.1 + 0.8 * abs(math.sin(9 * p.x + 5 * p.y)), 0.04 + 0.92 * F.smoothstep(hip.z - 0.07 * s, knee.z + 0.06 * s, p.z))
    # ---- the pen: along the edge of the lapel on her right, its clip over the edge
    parts = F.islands(suit)
    at = [world @ v.co for v in suit.data.vertices]
    coat = max(parts, key=lambda part: max(abs(at[i].x) for i in part))
    coat = set(coat)
    tree = BVHTree.FromPolygons(at, [tuple(p.vertices) for p in suit.data.polygons])
    owner = [p.vertices[0] in coat for p in suit.data.polygons]

    def edge(z):
        for k in range(4, 160):
            hit = tree.ray_cast(Vector((-0.0005 * k * s, -0.6, z)), Vector((0, 1, 0)), 0.7)
            if hit[0] is not None and owner[hit[2]]:
                return hit[0]
        return None

    closed = next((z / 1000 for z in range(int(1000 * waist), int(1000 * shoulder.z), 4) if edge(z / 1000) is not None and edge(z / 1000).x < -0.010 * s), waist)
    foot, head = edge(closed + 0.080 * s), edge(closed + 0.170 * s)
    print("PEN", round(closed, 3), foot and [round(x, 3) for x in foot], head and [round(x, 3) for x in head])
    if foot and head:
        way = (head - foot).normalized()
        across = Vector((1.0, 0.0, 0.0))
        out = across.cross(way).normalized()
        out = out if out.y < 0 else -out
        base = foot + across * 0.0075 * s
        away = -1.0
        for k in range(26):
            p = base + way * (k / 25 * 0.108 * s)
            hit = tree.ray_cast(p + out * 0.05, -out, 0.09)
            if hit[0] is not None:
                away = max(away, (hit[0] - p).dot(out))
        base += out * (away + 0.0046 * s)
        shell = w.shell([suit], rest=True)
        b = K.Make("red_pen", A, "pen", "leather")
        b.begin(base + way * 0.06 * s)
        b.region = "pen"
        long_ = lambda k: base + way * k * s
        b.tube([long_(0.0), long_(0.003), long_(0.010), long_(0.058), long_(0.0585), long_(0.107), long_(0.1085)], [0.0008 * s, 0.0022 * s, 0.0042 * s, 0.0042 * s, 0.0047 * s, 0.0047 * s, 0.0030 * s], 9, A.mat("leather"))
        b.region = "clip"
        side = (-across * 0.8 + out * 0.6).normalized()
        b.tube([long_(0.102) + side * 0.004 * s, long_(0.1035) + side * 0.0085 * s, long_(0.098) + side * 0.0092 * s, long_(0.066) + side * 0.0088 * s], 0.0014 * s, 5, A.mat("leather"))
        b.end()
        c.add(P.finish_skinned(b, w, shell, limit=ARMS_LESS), "surface under it (anchored)")
    c.bake = 0.5


def usual_tony(c):
    """托尼, the consultant from outside: the dinner jacket he came in this morning, its collar gone dull, over a shirt that was
    ironed yesterday; the bow tie hangs askew, a visitor's sticker is still on his chest, a pen in the pocket."""
    w = c.w
    A = K.Atlas("usual_tony")
    surfaces(c, A, "cloth", "leather")
    c.surface(A.mat("satin"), "satin", roughness=0.74, env=0.15)
    j = Jacket(c, A, cuff=1.93)
    s = j.s
    suit, world = j.suit, j.world
    # ---- the bow tie, pulled at once too often
    back = world.inverted()
    tie = [i for part in j.parts if abs(len(part) - 625) < 3 or abs(len(part) - 349) < 3 for i in part]
    spots = [world @ suit.data.vertices[i].co for i in tie]
    if tie:
        mid = sum(spots, Vector()) / len(spots)
        turn = Matrix.Rotation(math.radians(11), 3, "Y")
        for i, p in zip(tie, spots):
            q = p - mid
            sag = 0.004 * s * F.smoothstep(0.008 * s, 0.05 * s, q.x)  # one wing has gone soft
            suit.data.vertices[i].co = back @ (mid + turn @ q + Vector((0.0025 * s, -0.0006 * s, -0.0045 * s - sag)))
    print("TIE", len(tie))
    lapels = j.satin_lapels("lapel", cord=0.0016, cord_kind="cloth", cord_region="cord")
    j.cuffs(long_=0.014)
    # ---- the pocket: no square, a pen
    found = j.pocket()
    verts, shell = sheet_of(w, A, "lapel", j.top, 420, (suit,))
    if found:
        mid, along, wide = found
        j.empty_pocket(mid, wide)
        out = Vector((0.25, -1.0, 0.15)).normalized()
        front = w.shell([suit], rest=True)
        way = (Z + along * 0.16).normalized()
        root = mid + along * wide * 0.20
        # in front of the cloth above the welt all the way up
        away = 0.0
        for up_ in (0.004, 0.012, 0.02, 0.028):
            hit = front.cast(root + way * up_ + out * 0.03, root + way * up_ - out * 0.03, 0.06)
            if hit:
                away = max(away, (hit[0] - root - way * up_).dot(out))
        root += out * (away + 0.0052)
        print("PEN", round(away, 4))
        b = K.Make("pen", A, "pen", "leather")
        b.begin(mid)
        b.region = "pen"
        b.tube([root - way * 0.010, root + way * 0.004, root + way * 0.022, root + way * 0.034, root + way * 0.0355], [0.0046, 0.0046, 0.0046, 0.0044, 0.0026], 9, A.mat("leather"))
        b.region = "clip"
        clip = root + out * 0.0060
        b.tube([clip + way * 0.030, clip + way * 0.0315 - out * 0.001, clip + way * 0.004 + out * 0.0008, clip - way * 0.010], 0.0013, 5, A.mat("leather"))
        b.end()
        c.add(P.finish_skinned(b, w, shell, limit=ARMS_LESS), "surface under it (anchored)")
    # ---- the visitor's sticker, one corner of it come off
    b = K.Make("sticker", A, "visitor", "cloth")
    rows, cols = 7, 10
    hw, hh = 0.0310 * s, 0.0220 * s
    here, out = K.on_sheet(verts, K.bearing(204), 180)
    b.begin(here)
    tilt = Matrix.Rotation(math.radians(-5), 3, out)
    side = tilt @ (X - out * X.dot(out)).normalized()
    up = out.cross(side)
    up = up if up.z > 0 else -up
    trees = [w.shell([obj], rest=True) for obj in (suit, lapels)]
    normal = side.cross(up)
    normal = normal if normal.y < 0 else -normal
    far = []
    grid = []
    for r in range(rows):
        v = 1 - 2 * r / (rows - 1)
        row = []
        for k in range(cols):
            u = 2 * k / (cols - 1) - 1
            p = here + side * (u * hw) + up * (v * hh)
            hits = [h for h in (tree.cast(p + out * 0.05, p - out * 0.05, 0.10) for tree in trees) if h]
            row.append(p)
            far.append(max([(h[0] - p).dot(out) for h in hits] or [0.0]))
        grid.append(row)
    # paper bridges the hollows of the cloth: never below it, and smooth
    lay = list(far)
    for _ in range(30):
        lay = [max(far[i], 0.5 * lay[i] + 0.5 * sum(lay[m] for m in near) / len(near)) for i, near in
               ((i, [m for m in (i - cols, i + cols, i - 1 if i % cols else -1, i + 1 if i % cols < cols - 1 else -1) if 0 <= m < rows * cols]) for i in range(rows * cols))]
    for r in range(rows):
        for k in range(cols):
            u, v = 2 * k / (cols - 1) - 1, 1 - 2 * r / (rows - 1)
            peel = F.smoothstep(1.05, 1.95, -u - v)  # the lower corner on the inner side
            grid[r][k] = grid[r][k] + out * (lay[r * cols + k] + 0.0016) + (out * 0.010 + (side + up) * 0.004) * peel ** 1.4
    print("STICKER", round(min(lay), 4), round(max(lay), 4))
    b.cloth(grid, lambda i, r: (0.01 + 0.98 * i / (cols - 1), 0.01 + 0.98 * r / (rows - 1)), kind="cloth")
    b.end()
    c.add(P.finish_skinned(b, w, shell, limit=ARMS_LESS), "surface under it (anchored)")
    c.pale = (A, ("visitor",), 0.4)
    c.bake = 0.5


JEANS = "#3d434f"
RECIPES = {f.__name__: f for f in (usual_xiao_tang, usual_tony, usual_a_jie, usual_keke, usual_qiang_ge, usual_wang_jie, usual_lao_zhou, usual_vivian)}
