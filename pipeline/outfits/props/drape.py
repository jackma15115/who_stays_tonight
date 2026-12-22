"""Real folds in a garment: Blender's own cloth, let fall once on the wearer as it sits in the game, then carried back to rest.

The library's shirts follow the skin like paint. `drape` gives one some width, lets it settle on the seated body (skin,
trousers and cushion are in its way) and writes the settled shape into the garment's rest pose, so that the design pose
shows it exactly and every other pose bends it as it bends any garment. Weights, faces and picture layout stay the garment's.
"""
import heapq
import math
import time

import bpy
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

import fit as F
from props_lib import skin_matrix


def _plain(name, points, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(p) for p in points], [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def _box(name, low, high):
    x0, y0, z0 = low
    x1, y1, z1 = high
    points = [(x, y, z) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    return _plain(name, points, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)])


def divide(obj, cuts=1, smooth=0.6, pick=None):
    """Finer cloth (all of it, or the part `pick(vertex index)` names), its curves carried on; weights and picture places go with it."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if not pick or all(pick(v.index) for v in e.verts)], cuts=cuts, use_grid_fill=True, smooth=smooth)
    bm.to_mesh(obj.data)
    bm.free()
    for poly in obj.data.polygons:
        poly.use_smooth = True


def weld_short(obj, least=0.0013):
    """The ends of edges shorter than `least` metres made one: a face without area bursts the simulated cloth. Before `divide`."""
    import bmesh

    size = obj.matrix_world.to_scale().x or 1.0
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    gone = 0
    for _ in range(8):
        to, used = {}, set()
        for e in sorted(bm.edges, key=lambda e: e.calc_length()):
            if e.calc_length() * size >= least:
                break
            a, b = e.verts
            if a in used or b in used:
                continue
            if b.is_boundary and not a.is_boundary:
                a, b = b, a
            to[b] = a
            used |= {a, b}
        if not to:
            break
        gone += len(to)
        bmesh.ops.weld_verts(bm, targetmap=to)
    flat = [f for f in bm.faces if f.calc_area() * size * size < 1e-8]
    bmesh.ops.delete(bm, geom=flat, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print("WELDED", obj.name, gone, "short edges,", len(flat), "faces without area")


def single_rims(obj, reach=0.009, most=4, pick=None):
    """The library turns the ends of its garments in, a second layer a millimetre behind the first; simulated, the two push each other apart
    and crumple. The inner one is cut off, ring by ring (`pick(middle of the edge)` chooses the edges); `turned_hem` makes a clean one later."""
    world = obj.matrix_world
    cut = 0
    for _ in range(most):
        at = [world @ v.co for v in obj.data.vertices]
        tree = BVHTree.FromPolygons(at, [tuple(p.vertices) for p in obj.data.polygons])
        gone = set()
        for loop in F.boundary_loops(obj):
            if len(loop) < 8:
                continue
            mid = sum((at[i] for i in loop), Vector()) / len(loop)
            if pick and not pick(mid):
                continue
            axis = sum(((at[loop[k - 1]] - mid).cross(at[loop[k]] - mid) for k in range(len(loop))), Vector()).normalized()
            inside = 0
            for i in loop:
                out = at[i] - mid
                out = (out - axis * out.dot(axis)).normalized()
                if tree.ray_cast(at[i] + out * 0.0002, out, reach)[0] is not None:
                    inside += 1
            if inside > 0.5 * len(loop):
                gone |= set(loop)
        if not gone:
            break
        cut += len(gone)
        F.drop(obj, lambda i, _: i in gone)
    print("RIMS", obj.name, cut, "points of turned-in edges cut off")


def relaxed(obj, loop, reach, rounds=12):
    """The cloth beside an open edge without the steps the library modelled there: evened out within `reach` metres, the edge itself stays."""
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    near, fixed = _beside(obj), {i for one in F.boundary_loops(obj) for i in one}
    far = {i: d for i, (d, _) in along_cloth(obj, loop, reach).items() if i not in fixed}
    at = [world @ v.co for v in obj.data.vertices]
    for _ in range(rounds):
        for i, p in [(i, at[i].lerp(sum((at[j] for j in near[i]), Vector()) / len(near[i]), 0.6 * F.smoothstep(reach, reach * 0.6, d))) for i, d in far.items()]:
            at[i] = p
    for i in far:
        obj.data.vertices[i].co = back @ at[i]
    obj.data.update()


def fill_holes(obj, most=8):
    """Small holes in the library's cloth (a missing square) closed, with the picture of the faces beside them."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv = bm.loops.layers.uv.active
    made = bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if len(e.link_faces) == 1], sides=most)["faces"]
    for face in made:
        beside = next(f for e in face.edges for f in e.link_faces if f is not face)
        face.material_index, face.smooth = beside.material_index, True
        for corner in face.loops:
            other = next((l for l in corner.vert.link_loops if l.face is not face and l.face not in made), None)
            if other and uv:
                corner[uv].uv = other[uv].uv
    bm.to_mesh(obj.data)
    bm.free()
    if made:
        print("HOLES", obj.name, len(made), "closed")


def lighter(obj, ratio):
    """Fewer triangles, most where the cloth bends; weights, light and picture go with them (K.thin takes a garment's bones away)."""
    copy = obj.copy()
    copy.modifiers.clear()
    bpy.context.scene.collection.objects.link(copy)
    copy.modifiers.new("Decimate", "DECIMATE").ratio = ratio
    graph = bpy.context.evaluated_depsgraph_get()
    light = bpy.data.meshes.new_from_object(copy.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
    was = len(obj.data.polygons)
    bpy.data.objects.remove(copy, do_unlink=True)
    obj.data = light
    for poly in light.polygons:
        poly.use_smooth = True
    print("LIGHTER", obj.name, was, "to", len(light.polygons), "faces")


def _beside(obj):
    near = [[] for _ in obj.data.vertices]
    for edge in obj.data.edges:
        a, b = edge.vertices
        near[a].append(b)
        near[b].append(a)
    return near


def along_cloth(obj, start, reach):
    """How far (metres, over the cloth) the garment's points lie from some of its points, and from which: {vertex: (far, start)}."""
    world = obj.matrix_world
    at = [world @ v.co for v in obj.data.vertices]
    near = _beside(obj)
    out, todo = {}, [(0.0, i, i) for i in start]
    while todo:
        far, i, root = heapq.heappop(todo)
        if i in out or far > reach:
            continue
        out[i] = (far, root)
        for j in near[i]:
            if j not in out:
                heapq.heappush(todo, (far + (at[i] - at[j]).length, j, root))
    return out


def hang(c, obj, top, full, ease=0.006, fall=0.8, slope=0.10, arms=("upperarm", "lowerarm", "hand"), pick=None):
    """Cut a top that follows the body like paint as a tailor would: below the bust (the shoulder blades, the belly) it goes straight down
    from the widest place above, `ease` metres off all round. Nothing changes above the height `top`, everything below `full`.
    `slope`: how much it may fall inwards again, metres per metre."""
    w = c.w
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    table = w.weights(obj)
    at = [world @ v.co for v in obj.data.vertices]
    sleeve = [min(1.0, 2.0 * sum(x for name, x in t.items() if name.startswith(arms))) for t in table]
    if pick:
        sleeve = [s if pick(p) else 1.0 for s, p in zip(sleeve, at)]
    mine = [i for i, s in enumerate(sleeve) if s < 0.5]
    low = min(at[i].z for i in mine)
    mid = sum(at[i].y for i in mine) / len(mine)
    turns, step = 72, 0.01
    levels = int((top + 0.06 - low) / step) + 2
    wide = [[0.0] * turns for _ in range(levels)]
    where = lambda p: (math.atan2(p.y - mid, p.x) / (2 * math.pi) * turns) % turns
    for i in mine:
        p = at[i]
        k = int((p.z - low) / step)
        if 0 <= k < levels:
            a = int(where(p)) % turns
            r = math.hypot(p.x, p.y - mid)
            for da in (-1, 0, 1):
                for dk in (0, 1):
                    if k + dk < levels:
                        wide[k + dk][(a + da) % turns] = max(wide[k + dk][(a + da) % turns], r if da == 0 else r * 0.985)
    for _ in range(3):
        wide = [[max(row[a], (row[a - 1] + 2 * row[a] + row[(a + 1) % turns]) / 4) for a in range(turns)] for row in wide]
    for k in range(levels - 2, -1, -1):  # the curtain
        wide[k] = [max(wide[k][a], wide[k + 1][a] - slope * step) for a in range(turns)]
    moved = []
    for i in mine:
        p = at[i]
        k = F.smoothstep(top, full, p.z) * (1 - sleeve[i])
        if k <= 0:
            continue
        a, z = where(p), min(max((p.z - low) / step, 0), levels - 1.001)
        a0, z0 = int(a) % turns, int(z)
        fa, fz = a - int(a), z - z0
        r1 = sum(wide[z0 + dz][(a0 + da) % turns] * (fz if dz else 1 - fz) * (fa if da else 1 - fa) for dz in (0, 1) for da in (0, 1))
        r = math.hypot(p.x, p.y - mid)
        gain = k * (fall * max(0.0, r1 - r) + ease)
        moved.append(gain)
        obj.data.vertices[i].co = back @ Vector((p.x * (r + gain) / r, mid + (p.y - mid) * (r + gain) / r, p.z))
    obj.data.update()
    w.forget(obj)
    print("HANG", obj.name, len(moved), "points, mean", round(sum(moved) / max(1, len(moved)) * 1000, 1), "most", round(max(moved, default=0) * 1000, 1), "mm")


def even_edge(obj, loop, rounds=12, reach=0.05):
    """An open edge without its corners: each point goes towards the middle of its neighbours; the cloth beside it follows."""
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    pts = [world @ obj.data.vertices[i].co for i in loop]
    was = [p.copy() for p in pts]
    n = len(pts)
    for _ in range(rounds):
        pts = [p * 0.5 + (pts[k - 1] + pts[(k + 1) % n]) * 0.25 for k, p in enumerate(pts)]
    # a loop shrinks when it is smoothed: give it its breadth back
    middle, mean = sum(was, Vector()) / n, sum(pts, Vector()) / n
    grow = sum((p - middle).length for p in was) / sum((p - mean).length for p in pts)
    pts = [mean + (p - mean) * grow for p in pts]
    shift = {i: b - a for i, a, b in zip(loop, was, pts)}
    for i, (far, root) in along_cloth(obj, loop, reach).items():
        v = obj.data.vertices[i]
        v.co = back @ (world @ v.co + shift[root] * F.smoothstep(reach, 0.0, far))
    obj.data.update()


def seated_edit(c, obj, change):
    """Work on a garment as it sits: `change(points, rest)` gets the places on the seated wearer (and at rest) and alters the first
    list; what moved goes back into the rest pose."""
    w, skins = c.w, c.design
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    w.forget(obj)
    table = w.weights(obj)
    was = F.posed_points(obj, table, skins)
    now = [p.copy() for p in was]
    change(now, [world @ v.co for v in obj.data.vertices])
    moved = 0
    for v, a, b, weights in zip(obj.data.vertices, was, now, table):
        if (b - a).length < 1e-6:
            continue
        moved += 1
        m = skin_matrix(weights, skins)
        if abs(m.to_3x3().determinant()) > 0.35:
            v.co = back @ (m.inverted() @ b)
        else:
            v.co = back @ (world @ v.co + m.to_3x3().to_quaternion().to_matrix().inverted() @ (b - a))
    obj.data.update()
    w.forget(obj)
    if obj not in c.edited:
        c.edited.append(obj)
    return moved


def seated_skin(c):
    w = c.w
    return BVHTree.FromPolygons(F.posed_points(w.body, w.weights(w.body), c.design), [tuple(p.vertices) for p in w.body.data.polygons])


def pressed_flat(c, obj, where, rounds=40, gap=0.0035):
    """Cloth without crumbs on the seated wearer: at the places where `where(rest place)` is over 0 (0 to 1) each point goes towards the
    middle of its neighbours, round after round, and stays off the skin."""
    skin, near = seated_skin(c), _beside(obj)
    for loop in F.boundary_loops(obj):  # an open edge is evened along itself: towards the cloth it would shrink
        for k, i in enumerate(loop):
            near[i] = [loop[k - 1], loop[(k + 1) % len(loop)]]

    def change(at, rest):
        much = [where(p) for p in rest]
        some = [i for i, m in enumerate(much) if m > 0.01 and near[i]]
        for _ in range(rounds):
            for i, p in [(i, at[i].lerp(sum((at[j] for j in near[i]), Vector()) / len(near[i]), 0.6 * much[i])) for i in some]:
                at[i] = p
        for i in some:
            spot, way, _, _ = skin.find_nearest(at[i], 0.02)
            if spot and (at[i] - spot).dot(way) < gap:
                at[i] = spot + way * gap

    print("PRESSED", obj.name, seated_edit(c, obj, change), "points")


def straight_hem(c, obj, pick, reach=0.07, level=2, shape=6, gap=0.0035):
    """A pressed hem, straight on the seated wearer: the open edge whose rest places all pass `pick` is drawn again without anything
    shorter than a `level`-th of its length up and down, and a `shape`-th in and out; the cloth beside it follows, and stays off the legs."""
    loop = max(F.boundary_loops(obj, pick), key=len)
    legs = seated_skin(c)
    near = along_cloth(obj, loop, reach)

    def change(at, rest):
        pts = [at[i].copy() for i in loop]
        n, m = len(pts), 240
        mean = sum(pts, Vector()) / n
        # the plane the edge lies in: its normal is what a walk round it turns about
        normal = sum(((pts[k] - mean).cross(pts[(k + 1) % n] - mean) for k in range(n)), Vector()).normalized()
        side = normal.cross(Vector((1, 0, 0))).normalized()
        other = side.cross(normal).normalized()
        run = [0.0]
        for k in range(n):
            run.append(run[-1] + (pts[(k + 1) % n] - pts[k]).length)
        even, k = [], 0
        for j in range(m):
            d = run[-1] * j / m
            while run[k + 1] < d:
                k += 1
            even.append(pts[k].lerp(pts[(k + 1) % n], (d - run[k]) / max(1e-9, run[k + 1] - run[k])))

        def low_pass(values, most):
            mid = sum(values) / m
            waves = [(2 / m * sum(v * math.cos(math.tau * h * j / m) for j, v in enumerate(values)), 2 / m * sum(v * math.sin(math.tau * h * j / m) for j, v in enumerate(values))) for h in range(1, most + 1)]
            return lambda f: mid + sum((a * math.cos(math.tau * h * f) + b * math.sin(math.tau * h * f)) * (1.0 if h < most else 0.6) for h, (a, b) in enumerate(waves, 1))

        fa, fr, fu = low_pass([(p - mean).dot(normal) for p in even], level), low_pass([(p - mean).dot(other) for p in even], shape), low_pass([(p - mean).dot(side) for p in even], shape)
        shift = {}
        for k, i in enumerate(loop):
            f = run[k] / run[-1]
            q = mean + normal * fa(f) + other * fr(f) + side * fu(f)
            spot, way, _, _ = legs.find_nearest(q, 0.03)
            if spot and (q - spot).dot(way) < gap:
                q = spot + way * gap
            shift[i] = q - pts[k]
        print("STRAIGHT HEM", n, "points, round", round(run[-1], 3), "m; moved mean", round(1000 * sum(v.length for v in shift.values()) / n, 1), "mm, most", round(1000 * max(v.length for v in shift.values()), 1))
        for i, (far, root) in near.items():
            at[i] = at[i] + shift[root] * F.smoothstep(reach, 0.0, far)

    seated_edit(c, obj, change)
    return loop


def laid_on(c, obj, outer, inner, pick, gap=0.003, spread=0.7, rounds=4):
    """The lower edge of an upper layer that lies on the lap of the seated wearer: points of `outer` whose rest place passes `pick` (0 to 1)
    and that are below the lap (`inner`, seen from above) come up on it, and go forward by `spread` of what they were below."""
    faces = [tuple(p.vertices) for p in obj.data.polygons if p.vertices[0] in inner]
    near = _beside(obj)

    def change(at, rest):
        tree = BVHTree.FromPolygons(at, faces)

        def below(p):
            hit = tree.ray_cast(Vector((p.x, p.y, p.z + 0.09)), Vector((0, 0, -1)), 0.2)
            if hit[0] is None or abs(hit[1].z) < 0.35:
                return 0.0
            return max(0.0, hit[0].z + gap - p.z)

        some = [i for i in outer if pick(rest[i]) > 0]
        first = {i: below(at[i]) * pick(rest[i]) for i in some}
        first = {i: d for i, d in first.items() if 0 < d < 0.08}
        push = {i: Vector((0, -d * spread, 0)) for i, d in first.items()}
        for _ in range(rounds):
            for i in {j for k in push for j in near[k] if j in outer} | set(push):
                mean = sum((push.get(j, Vector()) for j in near[i]), Vector()) / len(near[i])
                push[i] = max((mean, push.get(i, Vector()) * 0.9), key=lambda v: v.length)
        for i, v in push.items():
            at[i] = at[i] + v
        up = {i: d for i, d in ((i, below(at[i])) for i in set(some) | set(push)) if 0 < d < 0.08}
        for i, d in up.items():
            at[i] = at[i] + Vector((0, 0, d))
        print("LAID ON", len(first), "points, up to", round(1000 * max(first.values(), default=0), 1), "mm; then up", len(up))

    seated_edit(c, obj, change)


def sunk_under(c, obj, inner, outer, gap=0.003, reach=0.03, rounds=6, clear=0.012, off_skin=0.004):
    """A lower layer of a garment on the seated wearer, pressed down by the one that lies on it: points of `inner` (vertices) that stand over
    the surface of `outer`, or nearer under it than `gap`, go under it, `clear` metres beyond its edge as well; the cloth round them follows."""
    faces = [tuple(p.vertices) for p in obj.data.polygons if p.vertices[0] in outer]
    near, skin = _beside(obj), seated_skin(c)

    def change(at, rest):
        tree = BVHTree.FromPolygons(at, faces)
        start = {i: at[i].copy() for i in inner}
        push = {}
        for i in inner:
            spot, way, _, _ = tree.find_nearest(at[i], reach)
            if spot is None:
                continue
            off = at[i] - spot
            high = off.dot(way)
            beside = (off - way * high).length
            if high > -gap and beside < clear:
                push[i] = -way * (gap + high) * F.smoothstep(clear, clear * 0.4, beside)
        full = dict(push)
        for _ in range(rounds):
            grown = {}
            for i in {j for k in full for j in near[k] if j in inner} | set(full):
                mean = sum((full.get(j, Vector()) for j in near[i]), Vector()) / len(near[i])
                grown[i] = max((mean * 0.92, push.get(i, Vector())), key=lambda v: v.length)
            full = grown
        for i, v in full.items():
            at[i] = start[i] + v
            spot, way, _, _ = skin.find_nearest(at[i], 0.03)
            if spot and (at[i] - spot).dot(way) < off_skin:
                at[i] = spot + way * off_skin
        print("SUNK UNDER", len(push), "of", len(inner), "points, most", round(1000 * max((v.length for v in push.values()), default=0), 1), "mm")

    seated_edit(c, obj, change)


SHARE = (0.10, 0.25, 0.45, 0.8)  # how far into the last row of the cloth's picture each line of a turned hem lies


def under_layer(obj, inner, gap=0.003, reach=0.022):
    """A garment's inner layer where it came through its outer one: put back `gap` metres under it."""
    inner = set(inner)
    world, back = obj.matrix_world, obj.matrix_world.inverted()
    mesh = obj.data
    at = [world @ v.co for v in mesh.vertices]
    outer = BVHTree.FromPolygons(at, [tuple(p.vertices) for p in mesh.polygons if p.vertices[0] not in inner])
    count = 0
    for i in inner:
        spot, normal, _, far = outer.find_nearest(at[i], reach)
        if spot is None:
            continue
        off = at[i] - spot
        high = off.dot(normal)
        if high > -gap and (off - normal * high).length < 0.0025:
            mesh.vertices[i].co = back @ (spot - normal * gap)
            count += 1
    mesh.update()
    print("PUT UNDER", count, "of", len(inner), "points of", obj.name)


def clear_between(obj, inner, reach=0.03, rim=2):
    """The faces of a garment's inner layer (`inner`: its vertices) that its own outer layer covers, taken away: nobody sees them. A rim stays."""
    import bmesh

    inner = set(inner)
    world = obj.matrix_world
    mesh = obj.data
    at = [world @ v.co for v in mesh.vertices]
    outer = BVHTree.FromPolygons(at, [tuple(p.vertices) for p in mesh.polygons if p.vertices[0] not in inner])
    turn = world.to_3x3()
    hid = {i for i in inner if outer.ray_cast(at[i], (turn @ mesh.vertices[i].normal).normalized(), reach)[0] is not None}
    near = _beside(obj)
    for _ in range(rim):
        hid -= {i for i in hid if any(j not in hid for j in near[i])}
    bm = bmesh.new()
    bm.from_mesh(mesh)
    gone = [f for f in bm.faces if all(v.index in hid for v in f.verts)]
    count = len(gone)
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(mesh)
    bm.free()
    print("COVERED", count, "faces of", obj.name, "taken away")


def turned_hem(obj, loops, thick=0.0022, deep=0.013, dark=0.45):
    """Open edges (as F.boundary_loops gives them) turned in and sewn down: the cloth goes round its edge and `deep` metres back up on
    the inside, in shade there. The strip is not joined to the cloth, so that the edge still counts as one (tailor.mjs, "hems")."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.normal_update()
    tree = BVHTree.FromBMesh(bm)
    bm.faces.ensure_lookup_table()
    deform = bm.verts.layers.deform.verify()
    colour = bm.verts.layers.float_color.get("Col")
    baked = bm.verts.layers.float.get("_AO")
    uv = bm.loops.layers.uv.active
    size = obj.matrix_world.to_scale().x or 1.0
    t, d = thick / size, deep / size
    made = []
    for src in [[bm.verts[i] for i in loop] for loop in loops]:
        n = len(src)
        closed = any(e.other_vert(src[-1]) is src[0] for e in src[-1].link_edges)
        rings = []
        inward = []
        for k, v in enumerate(src):
            a = src[k - 1].co if (k > 0 or closed) else v.co
            b = src[(k + 1) % n].co if (k < n - 1 or closed) else v.co
            run = (b - a).normalized() if (b - a).length > 1e-9 else Vector((1, 0, 0))
            up = v.normal.cross(run)
            mid = sum((f.calc_center_median() for f in v.link_faces), Vector()) / len(v.link_faces) - v.co
            inward.append((up if up.dot(mid) > 0 else -up).normalized())
        for _ in range(3):
            inward = [(inward[k - 1] + 2 * inward[k] + inward[(k + 1) % n]).normalized() for k in range(n)]
        behind = []
        for k, v in enumerate(src):
            spot, normal, _, _ = tree.find_nearest(v.co + inward[k] * d)
            behind.append(spot - normal * t)
        for _ in range(4):  # the inner edge is a line, whatever the folds do
            behind = [(behind[k - 1] + 2 * behind[k] + behind[(k + 1) % n]) / 4 if closed or 0 < k < n - 1 else behind[k] for k in range(n)]
        for k, p in enumerate(behind):  # but never through the cloth
            spot, normal, _, _ = tree.find_nearest(p)
            behind[k] = p - normal * max(0.0, (p - spot).dot(normal) + t * 1.4)
        for k, v in enumerate(src):
            here = [v.co + inward[k] * t * 0.7 - v.normal * t * 0.25, v.co - inward[k] * t * 0.5 - v.normal * t * 0.35, v.co - v.normal * t, behind[k]]
            ring = []
            for m, p in enumerate(here):
                nv = bm.verts.new(p)
                for group, weight in v[deform].items():
                    nv[deform][group] = weight
                if colour is not None:
                    nv[colour] = v[colour]
                if baked is not None:
                    nv[baked] = v[baked] * (1.0, 1.0, 0.8, dark)[m]
                ring.append(nv)
            rings.append(ring)
        index = src[0].link_faces[0].material_index
        for k in range(n if closed else n - 1):
            r0, r1 = rings[k], rings[(k + 1) % n]
            edge = next(e for e in src[k].link_edges if e.other_vert(src[k]) is src[(k + 1) % n])
            cloth = edge.link_faces[0]  # its picture is the last of the cloth of its own panel
            ends = [next(corner[uv].uv.copy() for corner in cloth.loops if corner.vert is v) for v in (src[k], src[(k + 1) % n])]
            heart = sum((corner[uv].uv for corner in cloth.loops), ends[0] * 0) / len(cloth.loops)
            for m in range(3):
                quad = [(r0[m], ends[0].lerp(heart, SHARE[m])), (r0[m + 1], ends[0].lerp(heart, SHARE[m + 1])),
                        (r1[m + 1], ends[1].lerp(heart, SHARE[m + 1])), (r1[m], ends[1].lerp(heart, SHARE[m]))]
                f = bm.faces.new([q[0] for q in quad])
                f.normal_update()
                want = [-inward[k] + src[k].normal * 0.3, -inward[k] - src[k].normal, -src[k].normal][m]
                if f.normal.dot(want) < 0:
                    f.normal_flip()
                f.material_index = index
                f.smooth = True
                place = {q[0]: q[1] for q in quad}
                for corner in f.loops:
                    corner[uv].uv = place[corner.vert]
                made.append(f)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print("HEM", obj.name, len(loops), "edges,", len(made) * 2, "triangles")


def drape(c, obj, over=(), grow=0.07, frames=70, held=None, cut=None, room=0.006, bend=0.25, mass=0.18, tension=18.0, gap=0.004, sink=0.012, seat=True, friction=12.0, calm=None, stiff=None, table=False, riders=(), exact=False, clear=False):
    """`over`: garments it lies on. `grow`: how much wider than the skin the cloth is cut (0.07 is seven in a hundred).
    `held(rest place)`: 0 to 1, how firmly a place stays where it is (the neck, the shoulders). `cut(rest place)`: 0 to 1, the share
    of `grow` it gets there (none at a neck band, or it gathers). `room`: metres it starts off the skin.
    `bend`: stiffness against folding (jersey 0.1, denim 5). `sink`: how deep the cushion gives way.
    `exact`: what is held stays to the millimetre (straps in two halves, or they part).
    `riders`: loose bits (buttons), each a set of vertices: they go where the cloth under them goes.
    `table`: long sleeves lie on it: nothing of them may come through the glass.
    `stiff(rest place)`: 0 to 1, where it is doubled (a hem, a band) and folds six times as hard.
    `calm(rest place)`: 0 to 1, where folds are smoothed out again; everywhere the sharpest creases are."""
    w = c.w
    skins = c.design
    world = obj.matrix_world.copy()
    rest = [world @ v.co for v in obj.data.vertices]
    w.forget(obj)
    table = w.weights(obj)
    start = F.posed_points(obj, table, skins)
    faces = [tuple(p.vertices) for p in obj.data.polygons]
    sim = _plain("drape_cloth", start, faces)
    normals = [v.normal.copy() for v in sim.data.vertices]
    for v, n, p in zip(sim.data.vertices, normals, rest):  # a little out of true, or both sides fold alike
        if exact and held and held(p) > 0.95:
            continue
        v.co += n * room * (1.0 + 0.8 * noise.noise(v.co * 11.0)) + noise.noise_vector(v.co * 7.0) * room * 0.6
    group = sim.vertex_groups.new(name="hold")
    ride = {i for bit in riders for i in bit}
    pinched = {i for e in sim.data.edges if (start[e.vertices[0]] - start[e.vertices[1]]).length < 0.0007 for i in e.vertices}
    print("PINCHED", len(pinched), "points held: threads without length burst")
    ride |= pinched
    for i, p in enumerate(rest):
        group.add([i], 1.0 if i in ride else float(held(p)) if held else 0.0, "REPLACE")
    snug = sim.vertex_groups.new(name="snug")
    for i, p in enumerate(rest):
        snug.add([i], 1.0 - float(cut(p)) if cut else 0.0, "REPLACE")
    blocks = []
    skin = None
    for other in (w.body, *over):
        points = F.posed_points(other, w.weights(other), skins)
        skin = skin or BVHTree.FromPolygons(points, [tuple(p.vertices) for p in other.data.polygons])
        blocks.append(_plain("drape_" + other.name, points, [tuple(p.vertices) for p in other.data.polygons]))
    if seat:
        c.seat = c.seat or F.Seat(w, c.poses.seat(2), None)
        s = c.seat
        blocks.append(_box("drape_seat", (-s.x, s.front, s.top - 0.1), (s.x, s.back, s.top - sink)))
    if clear:  # a garment the build has tucked in starts inside the skin: it comes out first, or the skin throws it out
        out = 0
        for v, p in zip(sim.data.vertices, rest):
            spot, way, _, _ = skin.find_nearest(v.co, 0.05)
            if spot and (v.co - spot).dot(way) < gap * 1.2:
                v.co = spot + way * gap * 1.2
                out += 1
        sim.data.update()
        print("CLEAR", out, "points came out of the skin")
    for block in blocks:
        block.modifiers.new("Collision", "COLLISION")
        block.collision.thickness_outer = gap
        block.collision.thickness_inner = 0.012
        block.collision.cloth_friction = friction
        block.collision.damping = 0.5
    cloth = sim.modifiers.new("Cloth", "CLOTH")
    k = cloth.settings
    k.quality = 10
    k.mass = mass
    k.air_damping = 2.0
    k.tension_stiffness = k.compression_stiffness = tension
    k.shear_stiffness = tension * 0.35
    k.tension_damping = k.compression_damping = k.shear_damping = 8.0
    k.bending_model = "ANGULAR"
    k.bending_stiffness = bend
    k.bending_damping = 0.5
    if stiff:
        double = sim.vertex_groups.new(name="stiff")
        for i, p in enumerate(rest):
            double.add([i], float(stiff(p)), "REPLACE")
        k.bending_stiffness_max = bend * 6
        k.vertex_group_bending = "stiff"
    k.shrink_min, k.shrink_max = -grow, 0.0
    k.vertex_group_shrink = "snug"
    k.vertex_group_mass = "hold"
    k.pin_stiffness = 1.0
    g = cloth.collision_settings
    g.collision_quality = 4
    g.distance_min = gap
    g.use_self_collision = True
    g.self_distance_min = 0.003
    scene = bpy.context.scene
    scene.frame_start, scene.frame_end = 1, frames
    cloth.point_cache.frame_start, cloth.point_cache.frame_end = 1, frames
    begun = time.time()
    for f in range(1, frames + 1):
        scene.frame_set(f)
        if f % 6 == 0:
            now = sim.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices
            worst = max(range(len(start)), key=lambda i: (now[i].co - start[i]).length)
            if (now[worst].co - start[worst]).length > 0.6:
                raise RuntimeError(f"the cloth of {obj.name} bursts at {[round(x, 3) for x in rest[worst]]} (rest pose), frame {f}")
        if time.time() - begun > 90:  # cloth that starts inside something never comes to rest: it eats all the memory instead
            raise RuntimeError(f"the cloth of {obj.name} runs away: {f} of {frames} frames in 90 s")
    print("FELL", obj.name, len(rest), "points,", frames, "frames in", round(time.time() - begun, 1), "s")
    graph = bpy.context.evaluated_depsgraph_get()
    done = sim.evaluated_get(graph).to_mesh()
    settled = [v.co.copy() for v in done.vertices]
    beside = [[] for _ in settled]
    for edge in sim.data.edges:
        a, b = edge.vertices
        beside[a].append(b)
        beside[b].append(a)
    still = [calm(p) if calm else 0.0 for p in rest]
    firm = [held(p) if held else 0.0 for p in rest]
    for turn_ in range(40):
        settled = [p.lerp(sum((settled[j] for j in near), p * 0) / len(near), (1 - h) * max(0.5 * q, 0.18 if turn_ == 0 else 0.0)) if near and (turn_ == 0 or q > 0.02) else p
                   for p, near, q, h in zip(settled, beside, still, firm)]
    loose = {i for bit in riders for i in bit}
    if loose:
        cloth_ = [i for i in range(len(start)) if i not in loose and beside[i]]
        for bit in riders:
            mid = sum((start[i] for i in bit), Vector()) / len(bit)
            under = min(cloth_, key=lambda i: (start[i] - mid).length_squared)
            for i in bit:
                settled[i] = start[i] + settled[under] - start[under]
    sunk = 0
    for i, p in enumerate(settled):  # smoothing took it into the skin here and there (the armpit)
        spot, normal, _, far = skin.find_nearest(p, 0.02)
        if spot and firm[i] < 0.9 and (p - spot).dot(normal) < gap * 0.8:
            settled[i] = spot + normal * gap * 0.8
            sunk += 1
    print("OFF THE SKIN", sunk)
    if table:
        glass = c.poses.seat(2)["table"]
        top, mid, r = glass["centre"].z + 0.0016, glass["centre"], glass["radius"] + 0.01
        low = [i for i, p in enumerate(settled) if top - 0.03 < p.z < top and math.hypot(p.x - mid.x, p.y - mid.y) < r]
        for i in low:
            settled[i].z = top
        print("ON THE GLASS", len(low), "points of", obj.name, "lifted")
    far = [(a - b).length for a, b in zip(settled, start)]
    print("DRAPE", obj.name, len(settled), "points; moved mean", round(sum(far) / len(far) * 1000, 1), "mm, most", round(max(far) * 1000, 1))
    # back to rest: through the inverse of each point's own blend of bones
    back = world.inverted()
    cache = {}
    for v, here, was, r, weights in zip(obj.data.vertices, settled, start, rest, table):
        ident = tuple(sorted(weights.items()))
        m = cache.get(ident)
        if m is None:
            m = cache[ident] = skin_matrix(weights, skins)
        turn = m.to_3x3()
        if abs(turn.determinant()) > 0.35:
            place = m.inverted() @ here
        else:  # bones that pull apart there (a deep bend): only the way it moved, by the nearest turn
            place = r + turn.to_quaternion().to_matrix().inverted() @ (here - was)
        v.co = back @ place
    obj.data.update()
    for item in [sim, *blocks]:
        bpy.data.objects.remove(item, do_unlink=True)
    scene.frame_set(1)
    w.forget(obj)
    if obj not in c.edited:
        c.edited.append(obj)
    c.notes.append(f"{obj.name}: draped on the seated figure, {grow:.0%} of width")
