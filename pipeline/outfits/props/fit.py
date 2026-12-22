"""Fitting for the seated game: the characters only ever sit, so skirts, hems, tails and shoes are shaped for that.

What is here:
  garment edits   cut a dress at a height, drop or recolour parts of a garment, and keep the manifest's hidden-skin list right
  Skirt           a skirt made as a standing tube with weights of its own (hips, then both thighs blended across the lap),
                  then put right in the game's seated pose: outside the body, on top of the seat, hem where it should be
  tails           a tail that leaves at the base of the spine, passes over the seat under the backrest and hangs beside the chair
  shoes           what a heel needs from the ankle, measured from the shoe; the same pose applied to the dumped game poses
  checks          per game pose: stretched edges (spikes and tears), sunk vertices, chair and floor
"""
import base64
import math

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

from props_lib import ARM, EXPLICIT, LEG, M, X, Y, Z, Build, cloth, limited, skin_matrix, smooth_path, vertex_weights

TAU = 2 * math.pi


def smoothstep(a, b, x):
    if a == b:
        return 0.0 if x < a else 1.0
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def srgb(colour):
    return tuple((int(colour[i : i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5))


# ------------------------------------------------------------------ garment edits
def islands(obj):
    """Connected parts of a mesh: lists of vertex indices, biggest first."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    seen, out = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, part = [v], []
        seen.add(v.index)
        while stack:
            cur = stack.pop()
            part.append(cur.index)
            for e in cur.link_edges:
                o = e.other_vert(cur)
                if o.index not in seen:
                    seen.add(o.index)
                    stack.append(o)
        out.append(part)
    bm.free()
    return sorted(out, key=len, reverse=True)


def colour_layer(obj):
    mesh = obj.data
    layer = mesh.color_attributes.get("Col")
    if layer is None:
        layer = mesh.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        for item in layer.data:
            item.color = (1.0, 1.0, 1.0, 1.0)
    mesh.color_attributes.active_color = layer
    mesh.color_attributes.render_color_index = list(mesh.color_attributes).index(layer)
    return layer


def paint(obj, pick, colour):
    """Paint the vertices `pick(index, world place)` chooses into the colour the game multiplies in (the part is then dyed flat white)."""
    layer = colour_layer(obj)
    rgb = srgb(colour)
    world = obj.matrix_world
    count = 0
    for v in obj.data.vertices:
        if pick(v.index, world @ v.co):
            layer.data[v.index].color = (*rgb, 1.0)
            count += 1
    return count


def paint_islands(obj, colours):
    """`colours`: island size (vertex count) -> colour; None -> every other island."""
    layer = colour_layer(obj)
    sizes = []
    for part in islands(obj):
        sizes.append(len(part))
        colour = colours.get(len(part), colours.get(None))
        if colour:
            rgb = srgb(colour)
            for i in part:
                layer.data[i].color = (*rgb, 1.0)
    return sizes


def drop(obj, pick):
    """Delete the vertices `pick(index, world place)` chooses."""
    world = obj.matrix_world
    gone = [v.index for v in obj.data.vertices if pick(v.index, world @ v.co)]
    if gone:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.verts.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.verts[i] for i in gone], context="VERTS")
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()
    return len(gone)


def drop_islands(obj, sizes):
    parts = [part for part in islands(obj) if len(part) in sizes]
    gone = {i for part in parts for i in part}
    return drop(obj, lambda i, p: i in gone)


def cut_below(obj, z, where=None):
    """Cut a garment off at a height (rest pose): a clean edge at the plane, weights and UVs carried onto it.
    `where(world place)` limits the cut to part of the garment (one leg of a stocking, say). Returns the cut edge as loops of world points."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    world = obj.matrix_world
    back = world.inverted()
    plane_co = back @ Vector((0, 0, z))
    plane_no = (back.to_3x3() @ Z).normalized()
    if where is None:
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    else:
        faces = [f for f in bm.faces if where(world @ f.calc_center_median())]
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
    result = bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=plane_co, plane_no=plane_no, clear_inner=False, clear_outer=False)
    below = [v for v in bm.verts if (world @ v.co).z < z - 1e-5 and (where is None or where(world @ v.co))]
    bmesh.ops.delete(bm, geom=below, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return boundary_loops(obj, lambda p: abs(p.z - z) < 2e-4)


def boundary_loops(obj, pick=None):
    """Open edges of a mesh as loops of vertex indices (those whose vertices all pass `pick(world place)`)."""
    mesh = obj.data
    world = obj.matrix_world
    count = {}
    for poly in mesh.polygons:
        for key in poly.edge_keys:
            count[key] = count.get(key, 0) + 1
    near = {}
    for (a, b), n in count.items():
        if n != 1:
            continue
        if pick and not (pick(world @ mesh.vertices[a].co) and pick(world @ mesh.vertices[b].co)):
            continue
        near.setdefault(a, []).append(b)
        near.setdefault(b, []).append(a)
    loops, seen = [], set()
    for start in near:
        if start in seen:
            continue
        loop, cur, prev = [start], start, None
        seen.add(start)
        while True:
            nxt = [n for n in near[cur] if n != prev and n not in seen]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            seen.add(cur)
            loop.append(cur)
        if len(loop) > 5:
            loops.append(loop)
    return sorted(loops, key=len, reverse=True)


def unhide_below(manifest, w, slot, z):
    """After a cut: skin below the new edge is no longer under that garment. Clears those bits in the part's hidden-skin list."""
    part = next((p for p in manifest["parts"] if p["slot"] == slot and "hide" in p), None)
    if part is None:
        return 0
    count = manifest["baseVertexCount"]
    raw = bytearray(base64.b64decode(part["hide"]))
    cleared = 0
    for obj in (w.body, w.head):
        ids = obj.data.attributes.get("_VID")
        if ids is None:
            continue
        world = obj.matrix_world
        for v in obj.data.vertices:
            i = int(round(ids.data[v.index].value))
            if i < count and (world @ v.co).z < z + 0.012 and raw[i >> 3] >> (i & 7) & 1:
                raw[i >> 3] &= ~(1 << (i & 7)) & 0xFF
                cleared += 1
    part["hide"] = base64.b64encode(bytes(raw)).decode("ascii")
    part["hidden"] = part.get("hidden", 0) - cleared
    return cleared


def hide_under(manifest, w, slot, covers, reach=0.03, neck=0.0):
    """Add to a part's hidden-skin list the skin that lies under the meshes `covers` (rest pose), leaving a rim under every opening.
    `neck`: skin so near to the garment's highest opening stays in any case. The throat looks down and out, so above a wide collar its
    skin meets the collar from above, counts as covered, and the holes show as dark teeth over the collar's edge."""
    part = next((p for p in manifest["parts"] if p["slot"] == slot), None)
    if part is None:
        return 0
    count = manifest["baseVertexCount"]
    raw = bytearray(base64.b64decode(part["hide"])) if "hide" in part else bytearray((count + 7) // 8)
    verts, tris = [], []
    for obj in covers:
        base = len(verts)
        verts.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
        obj.data.calc_loop_triangles()
        tris.extend(tuple(base + i for i in t.vertices) for t in obj.data.loop_triangles)
    tree = BVHTree.FromPolygons(verts, tris)
    added = 0
    ring = []
    if neck:
        rims = [[obj.matrix_world @ obj.data.vertices[i].co for i in loop] for obj in covers for loop in boundary_loops(obj) if len(loop) > 9]
        ring = max(rims, key=lambda at: sum(p.z for p in at) / len(at))
    for obj in (w.body,):
        ids = obj.data.attributes.get("_VID")
        mesh = obj.data
        covered = [False] * len(mesh.vertices)
        for v in mesh.vertices:
            origin = obj.matrix_world @ v.co
            direction = (obj.matrix_world.to_3x3() @ v.normal).normalized()
            covered[v.index] = tree.ray_cast(origin, direction, reach)[0] is not None and not any((origin - p).length < neck for p in ring)
        for _ in range(2):  # a rim of skin stays under every opening
            rim = set()
            for a, b in (e.vertices for e in mesh.edges):
                if not covered[a]:
                    rim.add(b)
                if not covered[b]:
                    rim.add(a)
            for i in rim:
                covered[i] = False
        for v in mesh.vertices:
            if covered[v.index]:
                i = int(round(ids.data[v.index].value))
                if not raw[i >> 3] >> (i & 7) & 1:
                    raw[i >> 3] |= 1 << (i & 7)
                    added += 1
    part["hide"] = base64.b64encode(bytes(raw)).decode("ascii")
    part["hidden"] = part.get("hidden", 0) + added
    return added


HAND_STEMS = ("hand", "thumb", "index", "middle", "ring", "pinky")


def open_cuffs(manifest, w, slot, sleeve, depth=0.06, room=0.004):
    """What the build's open_cuffs does (pipeline/blender/build_character.py), for a part whose hidden skin hide_under made again:
    the arm stays whole `depth` metres up the sleeve where the cloth leaves it room, and skin bound in part to the hand or the
    fingers is never hidden by the sleeve. The sleeve follows the forearm alone; that skin turns out of the cuff with the hand,
    and hidden it was a hole at the wrist (a white zigzag above the cuff in the player's own hand). Forearm skin under cloth that
    follows the hand in part (可可's long cuffs, their weights blurred) stays hidden: the wrist bends that cloth into it. Rest pose.
    Returns {side: shown}."""
    from mathutils.kdtree import KDTree
    part = next((p for p in manifest["parts"] if p["slot"] == slot and "hide" in p), None)
    ids = w.body.data.attributes.get("_VID")
    if part is None or ids is None:
        return {}
    raw = bytearray(base64.b64decode(part["hide"]))
    count = manifest["baseVertexCount"]
    sleeve.data.calc_loop_triangles()
    tree = BVHTree.FromPolygons([sleeve.matrix_world @ v.co for v in sleeve.data.vertices], [tuple(t.vertices) for t in sleeve.data.loop_triangles])
    world, turn = w.body.matrix_world, w.body.matrix_world.to_3x3()
    names = {g.index: g.name for g in w.body.vertex_groups}
    cloth_names = {g.index: g.name for g in sleeve.vertex_groups}
    near = KDTree(len(sleeve.data.vertices))
    for v in sleeve.data.vertices:
        near.insert(sleeve.matrix_world @ v.co, v.index)
    near.balance()
    shown = {}
    for side in ("l", "r"):
        group = sleeve.vertex_groups.get("lowerarm_" + side)
        if group is None:
            continue
        handed = [sum(g.weight for g in v.groups if cloth_names[g.group].endswith("_" + side) and cloth_names[g.group].split("_")[0] in HAND_STEMS) for v in sleeve.data.vertices]
        elbow, wrist = w.joint("lowerarm_" + side, rest=True), w.joint("hand_" + side, rest=True)
        axis = (wrist - elbow).normalized()
        reach = [(sleeve.matrix_world @ v.co - elbow).dot(axis) for v in sleeve.data.vertices if any(g.group == group.index and g.weight > 0.5 for g in v.groups)]
        if len(reach) < 12 or max(reach) < 0.15 * (wrist - elbow).length:
            continue  # no sleeve on this forearm
        cut = max(reach) - depth
        n = 0
        for v in w.body.data.vertices:
            i = int(round(ids.data[v.index].value))
            if i >= count or not raw[i >> 3] >> (i & 7) & 1 or (world @ v.co - elbow).dot(axis) < cut:
                continue
            stems = {names[g.group].split("_")[0] for g in v.groups if g.weight > 0.0 and names[g.group].endswith("_" + side)}
            if not stems & {"lowerarm", *HAND_STEMS}:
                continue
            if not stems & set(HAND_STEMS):
                hit = tree.ray_cast(world @ v.co, (turn @ v.normal).normalized(), 0.08)
                if hit[0] is not None and hit[3] < room:
                    continue  # a tight cuff keeps hiding what it presses on
                if max(handed[j] for _, j, _ in near.find_n(world @ v.co, 3)) > 0.05:
                    continue  # the cloth over it goes with the hand in part
            raw[i >> 3] &= ~(1 << (i & 7)) & 0xFF
            n += 1
        shown[side] = n
    part["hide"] = base64.b64encode(bytes(raw)).decode("ascii")
    part["hidden"] = part.get("hidden", 0) - sum(shown.values())
    return shown


# ------------------------------------------------------------------ outlines
def hull(points):
    """Convex outline of 2D points, counter-clockwise."""
    pts = sorted(set((round(x, 6), round(y, 6)) for x, y in points))
    if len(pts) < 3:
        return pts

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def hull_radius(outline, angle):
    """How far the convex outline reaches from the origin in a direction (the origin must lie inside)."""
    dx, dy = math.cos(angle), math.sin(angle)
    best = None
    n = len(outline)
    for i in range(n):
        ax, ay = outline[i]
        bx, by = outline[(i + 1) % n]
        ex, ey = bx - ax, by - ay
        det = dx * (-ey) - dy * (-ex)
        if abs(det) < 1e-12:
            continue
        t = (ax * (-ey) - ay * (-ex)) / det
        u = (dx * ay - dy * ax) / det
        if t > 0 and -1e-9 <= u <= 1 + 1e-9 and (best is None or t < best):
            best = t
    return best


def taut_ring(shell, centre, u, v, count, lift, rays=72, reach=0.6, scale=1.0):
    """Cloth pulled taut round whatever the plane through `centre` (spanned by u, v) cuts: the convex outline, `lift` off,
    as `count` points at even angles from u towards v."""
    hits = []
    for i in range(rays):
        a = TAU * i / rays
        away = u * math.cos(a) + v * math.sin(a)
        hit = shell.cast(centre + away * reach, centre, reach)
        if hit:
            d = hit[0] - centre
            hits.append((d.dot(u), d.dot(v)))
    if len(hits) < 3:
        return [centre + (u * math.cos(TAU * i / count) + v * math.sin(TAU * i / count)) * (0.12 + lift) for i in range(count)]
    outline = hull(hits)
    ring = []
    for i in range(count):
        a = TAU * i / count
        r = hull_radius(outline, a) or 0.12
        ring.append(centre + (u * math.cos(a) + v * math.sin(a)) * (r * scale + lift))
    return ring


# ------------------------------------------------------------------ the seat
class Seat:
    """The chair as the seated figure meets it, in the wearer's space (x to the wearer's left, y behind, z up).

    The cushion comes from the pose file (the stage's own solids); the backrest and the open gap under it from the room's
    chair boxes (`client/public/models/room/room.json`, `chairs`): the gap is where a tail passes."""

    def __init__(self, w, info=None, room=None):
        solids = (info or {}).get("solids", [])
        cushion = next((s for s in solids if s["name"].endswith("cushion") or s["name"].endswith(":seat")), None)
        self.top = cushion["centre"].z + cushion["half"].z if cushion else 0.455
        self.x = cushion["half"].x if cushion else 0.232
        self.y = cushion["centre"].y if cushion else 0.02
        self.front = (cushion["centre"].y - cushion["half"].y) if cushion else -0.202
        self.back = (cushion["centre"].y + cushion["half"].y) if cushion else 0.242
        # the backrest: its lower edge, the plane it stands in, and the rails at its sides
        self.gap = 0.123
        self.gap_half = 0.2
        self.backrest_y = self.y + 0.265
        self.backrest_half = 0.226
        self.backrest_top = 1.1
        if room:
            import json

            boxes = {b["name"]: b for b in json.load(open(room, encoding="utf-8")).get("chairs", []) if b["name"].startswith("chair0:")}
            seat, rest, rail = boxes.get("chair0:seat"), boxes.get("chair0:backrest"), boxes.get("chair0:spine_a")
            if seat and rest:
                tall = rest["half"][1] * math.cos(rest.get("pitch", 0.0))
                self.gap = rest["centre"][1] - tall - (seat["centre"][1] + seat["half"][1])
                self.backrest_y = self.y + abs(rest["centre"][2] - seat["centre"][2])
                self.backrest_half = rest["half"][0]
                self.backrest_top = rest["centre"][1] + tall
            if rail:
                self.gap_half = abs(rail["centre"][0]) - rail["half"][0]

    def over(self, p, margin=0.0):
        return abs(p.x) < self.x + margin and self.front - margin < p.y < self.back + margin


# ------------------------------------------------------------------ skirts
class Skirt:
    """A skirt as a tube from the waist to a hem above the knee.

    Made standing (rest pose): rings of taut cloth round the hips and both legs, flaring to the hem. Its bone weights are
    its own: the body's down to the hips, then the two thighs, blended across the lap so that the cloth between the legs
    follows both. Then it is put in the wearer's pose (the game's seated one) and put right there: pushed outside the
    body, laid on the seat where it would pass through it, the sides let down. `grid` and `weights` are kept (in the
    pose) so that aprons, panels, lines and frills can be laid on the same surface and move exactly with it.
    """

    def __init__(self, w, seat, top=None, length=0.62, flare=0.05, rows=10, cols=40, lift=0.012, under=("top", "bottom", "dress"), waist_lift=0.004, drop_front=0.0, fullness=1.0):
        self.w = w
        self.seat = seat
        self.cols = cols
        rest = w.shell([w.body] + w.worn(*under), without=ARM, rest=True)
        hip = (w.joint("thigh_l", rest=True) + w.joint("thigh_r", rest=True)) / 2
        knee = (w.joint("calf_l", rest=True) + w.joint("calf_r", rest=True)) / 2
        half = abs(w.joint("thigh_l", rest=True).x - hip.x)
        top = w.joint("spine_02", rest=True).z if top is None else top
        hem = hip.z - length * (hip.z - knee.z)
        self.hem_z = hem
        heights = [top + (hem - top) * (k / (rows - 1)) for k in range(rows)]
        chain = [w.joint(n, rest=True) for n in ("pelvis", "spine_01", "spine_02", "spine_03")]

        def axis(z):
            if z <= chain[0].z:
                return Vector((chain[0].x, chain[0].y, z))
            for a, b in zip(chain, chain[1:]):
                if a.z <= z <= b.z:
                    return a.lerp(b, (z - a.z) / (b.z - a.z))
            return Vector((chain[-1].x, chain[-1].y, z))

        # column 0 is the middle of the back, cols / 2 the middle of the front (angles from +Y towards +X)
        u, v = Y.copy(), X.copy()
        rings = []
        for k, z in enumerate(heights):
            t = k / (rows - 1)
            centre = axis(z)
            centre.z = z
            ring = taut_ring(rest, centre, u, v, cols, lift if k else waist_lift)
            if k:
                # cloth hangs from the widest place above it; and it flares towards the hem
                below_hip = smoothstep(hip.z + 0.06, hip.z - 0.04, z)
                for c in range(cols):
                    above = rings[-1][c]
                    here = ring[c]
                    r_above = (Vector((above.x, above.y, 0)) - Vector((centre.x, centre.y, 0))).length
                    r_here = (Vector((here.x, here.y, 0)) - Vector((centre.x, centre.y, 0))).length
                    grow = flare * fullness * (heights[k - 1] - z) / max(1e-6, top - hem) * (0.4 + 1.2 * t)
                    r = max(r_here, (r_above + grow) * below_hip + r_here * (1 - below_hip))
                    a = TAU * c / cols
                    ring[c] = centre + (u * math.cos(a) + v * math.sin(a)) * r
            rings.append(ring)
        # weights of its own
        self.weights = []
        for k, ring in enumerate(rings):
            row = []
            for p in ring:
                trunk = {n: x for n, x in rest.sample(p).items() if n.split("_")[0] not in LEG and x > 1e-4} or {"pelvis": 1.0}
                total = sum(trunk.values())
                trunk = {n: x / total for n, x in trunk.items()}
                legs = smoothstep(hip.z + 0.035, hip.z - 0.11, p.z)
                left = smoothstep(-half * 0.9, half * 0.9, p.x - hip.x)
                found = {n: x * (1 - legs) for n, x in trunk.items()}
                found["thigh_l"] = found.get("thigh_l", 0.0) + legs * left
                found["thigh_r"] = found.get("thigh_r", 0.0) + legs * (1 - left)
                row.append({n: x for n, x in found.items() if x > 1e-4})
            self.weights.append(row)
        # into the pose, and put right there
        skins = w.skins
        self.grid = [[(skin_matrix(wt, skins) @ p) if skins else p.copy() for p, wt in zip(ring, row)] for ring, row in zip(rings, self.weights)]
        self.rest_rings = rings
        if skins:
            self._settle(seat, lift, drop_front)
        self.rows = rows

    def _settle(self, seat, lift, drop_front, rounds=48, fall=0.0035):
        """Let the posed tube fall like cloth: every point sinks a little each round, never further from its neighbour
        above (and beside) than it was made, never into the body, never into the cushion. So it lies on the thighs,
        hangs at their sides and bridges the gap between them."""
        w = self.w
        body = w.shell([w.body] + w.worn("top", "bottom", "dress"), without=ARM)
        grid = self.grid
        made = self.rest_rings
        rows, cols = len(grid), self.cols
        down = [[(made[k][c] - made[k - 1][c]).length if k else 0.0 for c in range(cols)] for k in range(rows)]
        across = [[(made[k][c] - made[k][(c + 1) % cols]).length for c in range(cols)] for k in range(rows)]

        def clear(p, k):
            p = body.outside(p, lift if k else 0.004, 1)
            if seat.over(p) and p.z < seat.top + 0.004:
                p.z = seat.top + 0.004
            return p

        for k in range(rows):
            for c in range(cols):
                grid[k][c] = clear(grid[k][c], k)
        for round_no in range(rounds):
            for k in range(1, rows):
                for c in range(cols):
                    p = grid[k][c] + Vector((0, 0, -fall))
                    up = grid[k - 1][c]
                    d = p - up
                    if d.length > down[k][c]:
                        p = up + d.normalized() * down[k][c]
                    for other, length in ((grid[k][c - 1], across[k][c - 1]), (grid[k][(c + 1) % cols], across[k][c])):
                        d = p - other
                        if d.length > length * 1.03:
                            p = p - d.normalized() * (d.length - length * 1.03) * 0.5
                    grid[k][c] = clear(p, k)
            if round_no % 6 == 5:
                for k in range(1, rows):
                    even = smooth_path(grid[k], 1, closed=True)
                    grid[k] = [clear(p.lerp(q, 0.5), k) for p, q in zip(grid[k], even)]
        for c in range(cols):
            for k in range(1, rows - 1):
                grid[k][c] = clear((grid[k - 1][c] + grid[k][c] * 2 + grid[k + 1][c]) / 4, k)
        if drop_front:
            for c in range(cols):
                front = max(0.0, -math.cos(TAU * c / cols))
                grid[-1][c] = grid[-1][c] + Vector((0, 0, -drop_front * front))

    # ---- reading the surface
    def at(self, row, col):
        """A place on the skirt by row (0 the waist, rows-1 the hem; fractions allowed) and column (0 the back's middle,
        cols/2 the front's, fractions allowed): (place, outward normal, bone weights)."""
        rows, cols = len(self.grid), self.cols
        row = max(0.0, min(rows - 1.0, row))
        k0 = min(int(row), rows - 2)
        fk = row - k0
        col = col % cols
        c0 = int(col) % cols
        fc = col - int(col)
        c1 = (c0 + 1) % cols

        def mix(table):
            a = table[k0][c0].lerp(table[k0][c1], fc)
            b = table[k0 + 1][c0].lerp(table[k0 + 1][c1], fc)
            return a.lerp(b, fk)

        place = mix(self.grid)
        across = self.grid[k0][c1].lerp(self.grid[k0 + 1][c1], fk) - self.grid[k0][c0].lerp(self.grid[k0 + 1][c0], fk)
        down = self.grid[k0 + 1][c0].lerp(self.grid[k0 + 1][c1], fc) - self.grid[k0][c0].lerp(self.grid[k0][c1], fc)
        normal = down.cross(across)
        normal = normal.normalized() if normal.length > 1e-9 else Vector((0, -1, 0))
        middle = sum(self.grid[k0], Vector()) / cols
        if normal.dot(place - middle) < 0:
            normal = -normal
        found = {}
        for (k, c), share in (((k0, c0), (1 - fk) * (1 - fc)), ((k0, c1), (1 - fk) * fc), ((k0 + 1, c0), fk * (1 - fc)), ((k0 + 1, c1), fk * fc)):
            for name, x in self.weights[k][c].items():
                found[name] = found.get(name, 0.0) + x * share
        return place, normal, found

    def col_of(self, angle):
        """Column for an angle in degrees: 0 the front's middle, 90 the wearer's left, 180 the back."""
        return (self.cols / 2 + angle / 360.0 * self.cols) % self.cols

    def patch(self, row0, row1, col0, col1, lift, n_rows, n_cols, shape=None):
        """A grid of (places, weights) lying `lift` off the skirt. `shape(u, v)` (0..1 across, 0..1 down) may return an
        (column shift, row shift) to round corners."""
        places, weights = [], []
        for i in range(n_rows):
            vv = i / (n_rows - 1)
            prow, wrow = [], []
            for j in range(n_cols):
                uu = j / (n_cols - 1)
                dc, dr = shape(uu, vv) if shape else (0.0, 0.0)
                place, normal, found = self.at(row0 + (row1 - row0) * vv + dr, col0 + (col1 - col0) * uu + dc)
                prow.append(place + normal * lift)
                wrow.append(found)
            places.append(prow)
            weights.append(wrow)
        return places, weights

    def ring(self, row, lift, count=None):
        count = count or self.cols
        got = [self.at(row, self.cols * i / count) for i in range(count)]
        return [p + n * lift for p, n, _ in got], [n for _, n, _ in got], [f for _, _, f in got]

    # ---- making it
    def into(self, b, mat, row0=0, row1=None, uv_scale=(6.0, 2.0), hem=0.0035, band=None, band_mat=None):
        """The skirt's own cloth between two rows, with a rolled hem and (with `band`, a height in metres) a waistband."""
        row1 = len(self.grid) - 1 if row1 is None else row1
        b.sheet(self.grid[row0 : row1 + 1], mat, closed=True, weights=self.weights[row0 : row1 + 1], uv_scale=uv_scale)
        if hem:
            b.tube(self.grid[row1], hem, 5, mat, closed=True, weights=self.weights[row1])
        if band:
            pts, normals, found = self.ring(row0, 0.003)
            b.band(pts, normals, band, 0.004, band_mat or mat, closed=True, weights=found, smooth=True)

    def tier(self, b, mat, row, width, amp=0.012, lift=0.004, wave=0.035, flare=0.25, hem=0.0025, count=None, phase=0.0):
        """A ruffle round the skirt hanging from a row (a petticoat edge, a layer of a tiered skirt)."""
        pts, normals, found = self.ring(row, lift, count)
        nxt, _, _ = self.ring(min(len(self.grid) - 1.0, row + 0.6), lift, count)
        seat = getattr(self, "seat", None)
        downs = []
        for p, q, n in zip(pts, nxt, normals):
            d = q - p
            d = d.normalized() if d.length > 1e-5 else (-Z - n * (-Z).dot(n)).normalized()
            downs.append(d)
        # past the hem there is no next row: carry on the way the cloth was going, bent a little down
        if row >= len(self.grid) - 1.001:
            prev, _, _ = self.ring(len(self.grid) - 2.0, lift, count)
            downs = [((p - q).normalized() * 0.75 + Vector((0, 0, -0.5))).normalized() for p, q in zip(pts, prev)]
        if seat is not None:  # where the skirt lies on the cushion its ruffle lies on the cushion too, not in it
            for i, (p, d) in enumerate(zip(pts, downs)):
                if not seat.over(p + d * width, 0.01):
                    continue
                least = max(-1.0, min(0.95, (seat.top + 0.016 - p.z) / max(width, 1e-4)))
                if d.z < least:
                    flat = Vector((d.x, d.y, 0.0))
                    flat = flat.normalized() if flat.length > 1e-4 else Vector((0.0, -1.0, 0.0))
                    downs[i] = (flat * math.sqrt(1.0 - least * least) + Z * least).normalized()
        return b.ruffle(pts, downs, normals, width, amp, mat, closed=True, wave=wave, flare=flare, weights=found, hem=hem, phase=phase)


def tight_shorts(w, mat, name="under_shorts", low=0.16, lift=0.0035, drop=0.02):
    """An opaque layer under a short skirt: the body's own surface round the hips and the top of the thighs, a little
    off the skin, with the body's own weights (so it cannot tear). The glass table shows every lap: nothing is left bare under a hem."""
    from pieces import copy_shell, size_of, waist

    s = size_of(w)
    top_z = waist(w, rest=True) - drop * s
    low_z = w.joint("thigh_l", rest=True).z - low * s
    world = w.body.matrix_world

    def keep(place, weights):
        hips = sum(x for n, x in weights.items() if n.split("_")[0] in ("pelvis", "thigh", "spine"))
        return low_z < place.z < top_z and hips > 0.6

    return copy_shell(w, w.body, keep, lift, mat, name)


# ------------------------------------------------------------------ tails
def tail_path(w, seat, side=1, out=0.36, back=0.1, drop=0.2, forward=0.3, curl=0.1, count=16, lift=0.0):
    """Where a tail runs when its wearer sits: from the base of the spine straight back over the cushion, through the
    open gap under the backrest, then round to one side (`side` +1 the wearer's left) behind the chair, forward beside
    it `drop` lower, the tip turning up by `curl`. In the pose the wearer is read in."""
    from props_lib import resample

    root = w.joint("pelvis") + Vector((0, 0.07, 0.03))
    mid = seat.top + seat.gap * 0.5 + lift
    root.z = max(seat.top + 0.05, min(root.z, seat.top + seat.gap - 0.03))
    behind = seat.backrest_y + back
    x = root.x
    pts = [root, Vector((x, (root.y + seat.backrest_y) / 2, mid)), Vector((x, seat.backrest_y, mid)), Vector((x + side * 0.03, behind - 0.02, mid - 0.01))]
    # behind the chair: a quarter turn to the side, sinking
    for i in range(1, 5):
        a = (math.pi / 2) * i / 4
        pts.append(Vector((x + side * out * math.sin(a) * 0.92, behind + 0.05 * math.sin(a * 2), mid - 0.01 - drop * (i / 4) ** 1.3)))
    end = pts[-1]
    # beside the chair, forwards, the tip turning up
    for i in range(1, 5):
        t = i / 4
        pts.append(Vector((end.x + side * 0.05 * t, end.y - forward * t, end.z - 0.03 * t + curl * t * t)))
    return resample(smooth_path(pts, 2, closed=False), count, closed=False)


def tail_weights(w, points):
    """Per point of a tail: the tail's own chain of bones when the rig has one (tail_01...), else the pelvis."""
    chain = sorted(n for n in w.bones if n.startswith("tail_"))
    if not chain:
        return [{"pelvis": 1.0}] * len(points)
    out = []
    for i in range(len(points)):
        t = i / (len(points) - 1) * len(chain)
        k = min(len(chain) - 1, int(t))
        f = t - k
        found = {chain[k]: 1 - f * 0.5}
        if k + 1 < len(chain):
            found[chain[k + 1]] = f * 0.5
        elif k > 0:
            found[chain[k]] = 1.0
        out.append(found)
    return out


# ------------------------------------------------------------------ shoes
def shoe_measure(w, shoes):
    """What a shoe asks of the ankle, from the shoe itself (rest pose, the foot flat as the base figure stands):
    how thick the sole is under the toes, how far the heel's tip reaches below that, and the pose that puts both on the floor."""
    out = {}
    table = vertex_weights(shoes, w.bones)
    world = shoes.matrix_world
    for side in "lr":
        ball = w.joint(f"ball_{side}", rest=True)
        ankle = w.joint(f"foot_{side}", rest=True)
        toe, heel = [], []
        for v, weights in zip(shoes.data.vertices, table):
            p = world @ v.co
            if weights.get(f"ball_{side}", 0) > 0.5:
                toe.append(p)
            elif weights.get(f"foot_{side}", 0) > 0.5:
                heel.append(p)
        if not toe or not heel:
            continue
        sole = -min(p.z for p in toe)
        # the heel's tip: the lowest of what follows the foot, behind the ankle
        behind = [p for p in heel if p.y > ankle.y - 0.01] or heel
        tip = min(behind, key=lambda p: p.z)
        dy, dz = tip.y - ball.y, tip.z - ball.z
        # turn the foot about the ball joint (toes stay) until the tip is level with the sole under the toes
        target = -sole - ball.z
        reach = math.hypot(dy, dz)
        pitch = 0.0
        if reach > 1e-4 and abs(target / reach) <= 1:
            pitch = math.asin(target / reach) - math.atan2(dz, dy)
        ay, az = ankle.y - ball.y, ankle.z - ball.z
        rise = (ay * math.sin(pitch) + az * math.cos(pitch)) - az
        out[side] = {"sole_mm": round(sole * 1000, 1), "heel_below_sole_mm": round((-sole - tip.z) * 1000, 1), "pitch_deg": round(math.degrees(pitch), 1),
                     "ankle_up_mm": round((rise + sole) * 1000, 1), "ankle_forward_mm": round(-((ay * math.cos(pitch) - az * math.sin(pitch)) - ay) * 1000, 1)}
    return out


def heel_skins(w, skins, measure):
    """The same pose with the feet standing on their heels: ankles lifted, feet pitched about the ball, toes level.
    Thigh and shin are turned to reach the new ankle (the knee stays in its plane)."""
    out = dict(skins)
    for side, m in measure.items():
        pitch = math.radians(m["pitch_deg"])
        if abs(pitch) < 0.01 and m["sole_mm"] < 3:
            continue
        hip0, knee0, ankle0, ball0 = (w.joint(f"{n}_{side}", rest=True) for n in ("thigh", "calf", "foot", "ball"))
        hip = skins[f"thigh_{side}"] @ hip0
        knee = skins[f"calf_{side}"] @ knee0
        ankle = skins[f"foot_{side}"] @ ankle0
        ball = skins[f"ball_{side}"] @ ball0
        # the foot as posed: forward along the floor from ankle to ball
        forward = Vector((ball.x - ankle.x, ball.y - ankle.y, 0)).normalized()
        across = Z.cross(forward).normalized()
        turn = Matrix.Rotation(-pitch, 4, across)
        lift = Vector((0, 0, m["sole_mm"] / 1000))
        new_ball = ball + lift
        new_ankle = new_ball + turn.to_3x3() @ (ankle - ball)
        # two-bone reach from the hip to the new ankle
        a, b = (knee - hip).length, (ankle - knee).length
        to = new_ankle - hip
        d = max(abs(a - b) + 1e-4, min(a + b - 1e-4, to.length))
        to_n = to.normalized()
        bend = (knee - hip) - to_n * (knee - hip).dot(to_n)
        bend = bend.normalized() if bend.length > 1e-6 else Vector((0, -1, 0))
        along = (a * a + d * d - b * b) / (2 * d)
        new_knee = hip + to_n * along + bend * math.sqrt(max(0.0, a * a - along * along))
        new_ankle = hip + to_n * d

        def carry(p0, d0, p1, d1):
            q = d0.normalized().rotation_difference(d1.normalized()).to_matrix().to_4x4()
            return Matrix.Translation(p1) @ q @ Matrix.Translation(-p0)

        out[f"thigh_{side}"] = carry(hip, knee - hip, hip, new_knee - hip) @ skins[f"thigh_{side}"]
        out[f"calf_{side}"] = carry(knee, ankle - knee, new_knee, new_ankle - new_knee) @ skins[f"calf_{side}"]
        out[f"foot_{side}"] = Matrix.Translation(new_ankle) @ turn @ Matrix.Translation(-ankle) @ skins[f"foot_{side}"]
        out[f"ball_{side}"] = Matrix.Translation(new_ankle + turn.to_3x3() @ (ball - ankle) - ball) @ skins[f"ball_{side}"]
    return out


# ------------------------------------------------------------------ checks in the game's poses
def posed_points(obj, table, skins):
    world = obj.matrix_world
    cache = {}
    out = []
    for v, weights in zip(obj.data.vertices, table):
        ident = tuple(sorted(weights.items()))
        m = cache.get(ident)
        if m is None:
            m = cache[ident] = skin_matrix(weights, skins)
        out.append(m @ (world @ v.co))
    return out


def check_piece(w, obj, poses, design, seat=None, long_edge=1.6, floor=True):
    """One piece through every dumped pose, against how it was built (`design`: the pose's skins it was shaped in).

    spikes   edges more than `long_edge` times as long as built (a tear or a spike), worst ratio
    chair    vertices under the top of the cushion inside its outline, or under the floor
    """
    table = vertex_weights(obj, w.bones)
    edges = [tuple(e.vertices) for e in obj.data.edges]
    base = posed_points(obj, table, design)
    lengths = [(base[a] - base[b]).length for a, b in edges]
    if obj.get("standing"):  # shaped on the straight limb: there an edge has its full length, in the pose it may be folded up
        world = obj.matrix_world
        rest = [world @ v.co for v in obj.data.vertices]
        lengths = [max(x, (rest[a] - rest[b]).length) for x, (a, b) in zip(lengths, edges)]
    report = {}
    for name, skins in poses.items():
        pts = posed_points(obj, table, skins)
        worst, long_count = 1.0, 0
        for (a, b), before in zip(edges, lengths):
            if before < 0.004:
                continue
            ratio = (pts[a] - pts[b]).length / before
            worst = max(worst, ratio)
            if ratio > long_edge:
                long_count += 1
        entry = {"worst_stretch": round(worst, 2), "long_edges": long_count}
        if seat is not None:
            entry["in_cushion"] = sum(1 for p in pts if seat.over(p, -0.01) and seat.top - 0.06 < p.z < seat.top - 0.012)
        if floor:
            entry["under_floor"] = sum(1 for p in pts if p.z < -0.012)
        report[name] = entry
    return report


def long_places(w, obj, poses, design, long_edge=1.6, most=6):
    """Where the over-long edges of a piece are: (pose, ratio, place as built, the bones of both ends) of the worst few."""
    table = vertex_weights(obj, w.bones)
    base = posed_points(obj, table, design)
    found = []
    short = lambda wt: {n: round(x, 2) for n, x in sorted(wt.items(), key=lambda e: -e[1])[:3]}
    for name, skins in poses.items():
        pts = posed_points(obj, table, skins)
        for a, b in (tuple(e.vertices) for e in obj.data.edges):
            before = (base[a] - base[b]).length
            if before >= 0.004 and (pts[a] - pts[b]).length / before > long_edge:
                found.append((round((pts[a] - pts[b]).length / before, 2), name, tuple(round(v, 3) for v in base[a]), round(before, 4), short(table[a]), short(table[b])))
    return sorted(found, key=lambda e: -e[0])[:most]


# ------------------------------------------------------------------ stockings and tights
LOWER = ("pelvis", "thigh", "calf", "foot", "ball")


def tights(w, mat, name="tights", top=None, offset=0.0012, toes=True, band=None, band_width=0.035, seam=None, brief=None, brief_low=0.1, skip=(), belly=False):
    """Stockings as the leg's own surface a hair off the skin, with the skin's own weights: full tights up to the waist
    (`top` None), or stockings that end at a height `top` (rest pose, metres) with a darker band `band` (a material) there.
    `seam` (a material) runs a seam up the back of each leg. Returns (objects, ids of the base vertices now covered):
    the covered skin is to be hidden, so there is no double surface. `belly`: over the lower belly as well, whose skin
    follows the spine (without it a strip of skin stays between the tights and a waistband, seen from under a hem)."""
    from pieces import copy_shell, waist

    body = w.body
    table = w.weights(body)
    world = body.matrix_world
    limit = (waist(w, rest=True) - 0.015) if top is None else top
    hip = w.joint("thigh_l", rest=True).z

    def lower(weights):
        return sum(x for n, x in weights.items() if n.split("_")[0] in LOWER or (belly and n.startswith("spine")))

    vid = body.data.attributes.get("_VID")
    skipped = set(skip)
    covered = {(round(p.x, 5), round(p.y, 5), round(p.z, 5)) for p in (world @ v.co for v in body.data.vertices if vid and int(round(vid.data[v.index].value)) in skipped)}

    def keep(place, weights):
        if place.z > limit or lower(weights) < 0.5:
            return False
        if top is not None and place.z > hip - 0.02:
            return False
        if not toes and weights and max(weights, key=weights.get).startswith("ball"):
            return False
        if covered and (round(place.x, 5), round(place.y, 5), round(place.z, 5)) in covered:
            return False  # inside the shoe: the skin there is hidden, the stocking is left out too
        return True

    picked = [keep(world @ v.co, table[v.index]) for v in body.data.vertices]
    obj = copy_shell(w, body, keep, offset, mat, name)
    objs = [obj]
    if brief is not None:
        # the top of the tights is opaque whatever the legs are: from the waist to `brief_low` below the hip joints
        obj.data.materials.append(brief)
        line = hip - brief_low
        ow = obj.matrix_world
        for poly in obj.data.polygons:
            if (ow @ poly.center).z > line:
                poly.material_index = 1
    # skin wholly under the stocking: every neighbour picked too
    inner = list(picked)
    for a, b in (e.vertices for e in body.data.edges):
        if not picked[a]:
            inner[b] = False
        if not picked[b]:
            inner[a] = False
    ids = body.data.attributes.get("_VID")
    hidden = [int(round(ids.data[i].value)) for i, on in enumerate(inner) if on] if ids else []
    extra = Build(name + "_trim")
    made = False
    rest_legs = w.shell([body], only=LEG, rest=True)
    for side in "lr":
        hipj, knee, ankle = (w.joint(f"{n}_{side}", rest=True) for n in ("thigh", "calf", "foot"))
        if top is not None and band is not None:
            # a welt round the top of the stocking: a band and a rolled edge, following the thigh
            t = (hipj.z - top) / max(1e-6, hipj.z - knee.z)
            rows = []
            for dz in (0.0, -band_width):
                here = hipj.lerp(knee, t - dz / max(1e-6, hipj.z - knee.z))
                rows.append(taut_ring(rest_legs_side(w, side), here, X, Y, 20, offset + 0.0012, rays=40, reach=0.2))
            found = {f"thigh_{side}": 1.0}
            start = extra.mark()
            extra.sheet(rows, band, closed=True)
            extra.tube(rows[0], 0.0022, 4, band, closed=True)
            extra.weigh(start, found)
            made = True
        if seam is not None:
            # a seam up the back of the leg: a thin strip from the heel to the top
            high = (limit if top is None else top) - 0.01
            pts, wts = [], []
            steps = 22
            for k in range(steps + 1):
                z = ankle.z + 0.02 + (min(high, hipj.z - 0.03) - ankle.z - 0.02) * k / steps
                f = (hipj.z - z) / max(1e-6, hipj.z - ankle.z)
                mid = hipj.lerp(knee, min(1.0, f * 2)) if f < 0.5 else knee.lerp(ankle, f * 2 - 1)
                hit = rest_legs.cast(Vector((mid.x, mid.y + 0.4, z)), Vector((mid.x, mid.y, z)), 0.6)
                if hit:
                    pts.append(hit[0] + hit[1] * (offset + 0.0021))
                    wts.append(rest_legs.sample(hit[0]))
            if len(pts) > 3:
                for _ in range(4):  # even the weights out along the seam, so it does not kink where the skin folds
                    even = []
                    for k, own in enumerate(wts):
                        mixed = {n: x * 0.5 for n, x in own.items()}
                        for other in (wts[max(k - 1, 0)], wts[min(k + 1, len(wts) - 1)]):
                            for n, x in other.items():
                                mixed[n] = mixed.get(n, 0.0) + x * 0.25
                        even.append(mixed)
                    wts = even
                extra.tube(pts, 0.0016, 4, seam, weights=wts)
                made = True
    if made:
        trim = extra.finish()
        from props_lib import bind_skinned

        keep_skins, w.skins = w.skins, None  # made at rest: bound as it is
        bind_skinned(trim, w, rest_legs)
        w.skins = keep_skins
        objs.append(trim)
    else:
        extra.bm.free()
    return objs, hidden


def rest_legs_side(w, side):
    key = ("_legs", side)
    cache = w.__dict__.setdefault("_leg_shells", {})
    if key not in cache:
        cache[key] = w.shell([w.body], only=LEG, side=side, rest=True)
    return cache[key]


def add_hidden(part, manifest, ids):
    """Set bits in a manifest part's hidden-skin list."""
    count = manifest["baseVertexCount"]
    raw = bytearray(base64.b64decode(part["hide"])) if "hide" in part else bytearray((count + 7) // 8)
    added = 0
    for i in ids:
        if i < count and not raw[i >> 3] >> (i & 7) & 1:
            raw[i >> 3] |= 1 << (i & 7)
            added += 1
    part["hide"] = base64.b64encode(bytes(raw)).decode("ascii")
    part["hidden"] = part.get("hidden", 0) + added
    return added


# ------------------------------------------------------------------ tails, made
def tail(w, seat, mat, name="tail", radius=0.04, tip_radius=0.012, sides=10, side=1, tip_mat=None, path=None, **shape):
    """A tail along `tail_path`, thick at the root and thin at the tip, in the pose the wearer is read in.
    Returns (Build, points, weights): the caller adds flukes, fur or spines and finishes it."""
    from props_lib import resample

    pts = path or tail_path(w, seat, side=side, **shape)
    n = len(pts)
    radii = [radius + (tip_radius - radius) * (i / (n - 1)) ** 1.15 for i in range(n)]
    found = tail_weights(w, pts)
    b = Build(name)
    cut = n * 2 // 3 if tip_mat is not None else n
    b.tube(pts[: cut + 1] if tip_mat is not None else pts, radii[: cut + 1] if tip_mat is not None else radii, sides, mat, weights=found[: cut + 1] if tip_mat is not None else found, up=Z)
    if tip_mat is not None:
        b.tube(pts[cut:], radii[cut:], sides, tip_mat, weights=found[cut:], up=Z)
    return b, pts, found


# ------------------------------------------------------------------ shoes, made
def shoe_sides(w, shoes_obj):
    """Per side: the shoe's points (rest pose) in the foot's own frame: (ankle, ahead, across, [(along, across, z, follows the toes)])."""
    table = vertex_weights(shoes_obj, w.bones)
    world = shoes_obj.matrix_world
    out = {}
    for side in "lr":
        ankle = w.joint(f"foot_{side}", rest=True)
        ball = w.joint(f"ball_{side}", rest=True)
        ahead = Vector((ball.x - ankle.x, ball.y - ankle.y, 0)).normalized()
        across = Z.cross(ahead).normalized()
        pts = []
        for v, wt in zip(shoes_obj.data.vertices, table):
            foot, toes = wt.get(f"foot_{side}", 0), wt.get(f"ball_{side}", 0)
            if foot + toes < 0.5:
                continue
            d = world @ v.co - ankle
            pts.append((d.dot(ahead), d.dot(across), (world @ v.co).z, toes > foot))
        if pts:
            out[side] = (ankle, ahead, across, pts, (ball - ankle).dot(ahead))
    return out


def heels_into(b, w, shoes_obj, mat, height, platform=0.0, length=0.3, width=0.8, sole_mat=None, taper=0.75, upright=0.0):
    """Under a flat shoe: a block heel `height` high at the back and, with `platform`, a thick sole under the toes.
    The heel's underside is cut on the slant the floor has once the foot stands on it (the game pitches the foot until
    heel and toes are both on the floor), so it stands flat. Carried by the foot's and the toes' bones alone.
    `upright` 1: the heel is raked forward by as much as the foot will be pitched, so that it stands straight on the floor."""
    sole_mat = sole_mat or mat
    for side, (ankle, ahead, across, pts, ball_a) in shoe_sides(w, shoes_obj).items():
        z0 = min(p[2] for p in pts)
        rear = min(p[0] for p in pts)
        span = ball_a - rear
        slope = height / span
        place = lambda a, c, z: ankle + ahead * a + across * c + Vector((0, 0, z - ankle.z))
        # the heel: under the last `length` of the shoe behind the ball
        a1 = rear + span * length
        near = [p for p in pts if p[0] < a1 and p[2] < z0 + 0.02] or [p for p in pts if p[0] < a1]
        c0, c1 = min(p[1] for p in near), max(p[1] for p in near)
        mid, half = (c0 + c1) / 2, (c1 - c0) / 2 * width
        outline = []
        for i in range(12):
            t = math.pi * (i / 11)  # round the back
            outline.append((rear + 0.004 + half * (1 - math.sin(t)) * 0.9, mid + half * math.cos(t)))
        outline += [(a1, mid - half), (a1, mid + half)]
        top = [place(a, c, z0 + 0.005) for a, c in outline]
        low = [place(rear + 0.004 + (a - rear - 0.004) * taper + span * length * (1 - taper) * 0.35 + upright * height * slope, mid + (c - mid) * taper, z0 - platform - (ball_a - a) * slope) for a, c in outline]
        start = b.mark()
        b.sheet([top, low], sole_mat, closed=True, smooth=False)
        cap = [b.bm.verts.new(p) for p in low]
        b._paint([b.bm.faces.new(cap)], sole_mat, False)
        b.weigh(start, {f"foot_{side}": 1.0})
        if platform:
            front = [(p[0], p[1]) for p in pts if p[0] > ball_a - 0.035 and p[2] < z0 + 0.03]
            ring = hull(front)
            ring = [((1 - k) * p[0] + k * q[0], (1 - k) * p[1] + k * q[1]) for p, q in zip(ring, ring[1:] + ring[:1]) for k in (0.25, 0.75)]  # its corners rounded
            cx = sum(a for a, _ in ring) / len(ring)
            cy = sum(c for _, c in ring) / len(ring)
            top = [place(a, c, z0 + 0.005) for a, c in ring]
            rear_a, tip_a = min(a for a, _ in ring), max(a for a, _ in ring)
            share = lambda a: (a - rear_a) / max(1e-6, tip_a - rear_a)
            # the underside begins further forward (a slant up into the arch, not a cut) and lifts a little at the tip
            low = [place(cx + (a - cx) * 0.97 + min(0.022, platform * 0.9) * (1 - share(a)) ** 2, cy + (c - cy) * 0.97, z0 - platform * (1 - 0.18 * smoothstep(0.75, 1.0, share(a)))) for a, c in ring]
            start = b.mark()
            b.sheet([top, low], sole_mat, closed=True, smooth=False)
            cap = [b.bm.verts.new(p) for p in low]
            b._paint([b.bm.faces.new(cap)], sole_mat, False)
            b.weigh(start, {f"ball_{side}": 1.0})


def ease_weights(w, obj, near, rounds=12):
    """Let the weights of a garment pass softly from bone to bone where the library bound them with a jump (an armpit, a hip):
    each point takes on the mean of its neighbours, `rounds` times. `near(world place)` says how much, 0 to 1."""
    import numpy as np

    world, mesh = obj.matrix_world, obj.data
    spots = [world @ v.co for v in mesh.vertices]
    first, same = {}, []
    for p in spots:  # points on a seam of the picture are one point
        same.append(first.setdefault((round(p.x, 5), round(p.y, 5), round(p.z, 5)), len(first)))
    same = np.array(same)
    names = [g.name for g in obj.vertex_groups]
    held = np.zeros((len(first), len(names)))
    for v in mesh.vertices:
        for g in v.groups:
            held[same[v.index], g.group] = g.weight
    held /= np.maximum(held.sum(1, keepdims=True), 1e-9)
    how = np.zeros(len(first))
    for i, p in enumerate(spots):
        how[same[i]] = near(p)
    ends = np.array([(same[e.vertices[0]], same[e.vertices[1]]) for e in mesh.edges])
    ends = np.unique(np.sort(ends[ends[:, 0] != ends[:, 1]], 1), axis=0)
    count = np.maximum(np.bincount(ends.ravel(), minlength=len(first)), 1)[:, None]
    for _ in range(rounds):
        mean = np.zeros_like(held)
        np.add.at(mean, ends[:, 0], held[ends[:, 1]])
        np.add.at(mean, ends[:, 1], held[ends[:, 0]])
        held += (mean / count - held) * how[:, None] * 0.7
    for i in np.where(how[same] > 0.0)[0]:
        for k, name in enumerate(names):
            x = float(held[same[i], k])
            if x > 0.002:
                obj.vertex_groups[k].add([int(i)], x, "REPLACE")
            else:
                obj.vertex_groups[k].remove([int(i)])
    w.forget(obj)
    return int((how > 0).sum())


def skin_weights(w):
    """place (at rest) -> the bone weights of the skin nearest to it: for what lies close round a joint."""
    from mathutils.kdtree import KDTree

    table = w.weights(w.body)
    points = [w.body.matrix_world @ v.co for v in w.body.data.vertices]
    tree = KDTree(len(points))
    for i, p in enumerate(points):
        tree.insert(p, i)
    tree.balance()

    def at(place):
        mixed = {}
        for _, i, far in tree.find_n(place, 4):
            for n, x in table[i].items():
                mixed[n] = mixed.get(n, 0.0) + x / (far + 0.001)
        whole = sum(mixed.values()) or 1.0
        return {n: x / whole for n, x in mixed.items()}

    return at


def ankle_strap(b, w, side, mat, shell, up=0.035, lift=0.004, width=0.009, buckle=None):
    """A strap round the leg just above the ankle with a small buckle on the outside, carried by the shin (made at rest)."""
    ankle = w.joint(f"foot_{side}", rest=True)
    knee = w.joint(f"calf_{side}", rest=True)
    along = (ankle - knee).normalized()
    here = ankle - along * up
    u = along.cross(Z)
    u = u.normalized() if u.length > 1e-4 else X.copy()
    v = along.cross(u).normalized()
    rows = [taut_ring(shell, here + along * d, u, v, 16, lift, rays=32, reach=0.15) for d in (-width / 2, width / 2)]
    start = b.mark()
    b.sheet(rows, mat, closed=True)
    for row in rows:
        b.tube(row, 0.0016, 4, mat, closed=True)
    if buckle is not None:
        outer = max(range(16), key=lambda i: (rows[0][i].x if side == "l" else -rows[0][i].x))
        p = (rows[0][outer] + rows[1][outer]) / 2
        b.box(Matrix.Translation(p), (0.005, 0.011, 0.011), buckle)
    b.weigh(start, skin_weights(w))  # as the skin: hung on the shin alone it dives into the ankle when the foot is pitched


# ------------------------------------------------------------------ edges and shoes of garments from the library
def roll_edges(obj, loops, radius=0.003, sides=5, lit=False):
    """Give open edges of a garment (lists of vertex indices in order, as from cut_below or boundary_loops) a rolled hem:
    a thin tube along the edge, part of the garment itself, with the edge's own bone weights, colour and material.
    `lit`: with the edge's own baked light too (without it the build's bake counts as shut in there, and the rim is dark)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bm.normal_update()
    deform = bm.verts.layers.deform.verify()
    colour = bm.verts.layers.float_color.get("Col")
    baked = bm.verts.layers.float.get("_AO") if lit else None
    uv = bm.loops.layers.uv.active
    size = obj.matrix_world.to_scale().x or 1.0
    r = radius / size
    made, tube = 0, []
    for src in [[bm.verts[i] for i in loop] for loop in loops]:
        n = len(src)
        if n < 4:
            continue
        closed = any(e.other_vert(src[-1]) is src[0] for e in src[-1].link_edges)
        face = next((f for f in src[0].link_faces), None)
        index = face.material_index if face else 0
        rings = []
        for k, v in enumerate(src):
            a = src[k - 1].co if (k > 0 or closed) else v.co
            b = src[(k + 1) % n].co if (k < n - 1 or closed) else v.co
            t = b - a
            t = t.normalized() if t.length > 1e-9 else Vector((1, 0, 0))
            nrm = v.normal - t * v.normal.dot(t)
            nrm = nrm.normalized() if nrm.length > 1e-6 else t.orthogonal().normalized()
            side = t.cross(nrm)
            where = v.link_loops[0][uv].uv.copy() if uv and v.link_loops else None
            wide = None
            if lit and where is not None:  # its picture is the last millimetres of the cloth: a rim without any width in the
                near = v.link_loops[0].face  # picture gets the ribs' and seams' normals at random, and black specks
                wide = sum((corner[uv].uv for corner in near.loops), where * 0) / len(near.loops) - where
            ring = []
            for i in range(sides):
                ang = TAU * i / sides
                nv = bm.verts.new(v.co + (nrm * math.cos(ang) + side * math.sin(ang)) * r)
                for group, weight in v[deform].items():
                    nv[deform][group] = weight
                if colour is not None:
                    nv[colour] = v[colour]
                if baked is not None:
                    nv[baked] = v[baked]
                ring.append(nv)
            rings.append((ring, where, wide))
        for k in range(n if closed else n - 1):
            (r0, uv0, in0), (r1, uv1, in1) = rings[k], rings[(k + 1) % n]
            for i in range(sides):
                f = bm.faces.new((r0[i], r0[(i + 1) % sides], r1[(i + 1) % sides], r1[i]))
                f.material_index = index
                f.smooth = True
                if uv and uv0 is not None:
                    for corner, where, inward, side_ in zip(f.loops, (uv0, uv0, uv1, uv1), (in0, in0, in1, in1), (i, i + 1, i + 1, i)):
                        corner[uv].uv = where if inward is None else where + inward * (0.08 + 0.6 * abs(2 * (side_ % sides) / sides - 1))
                made += 1
                tube.append(f)
    if lit:  # the tube looks outwards whichever way its edge was walked
        shades = [v[baked] for f in tube for v in f.verts] if baked is not None else [0]
        print('ROLLED', made, 'light on the edges', round(min(shades), 2), 'to', round(max(shades), 2))
        bmesh.ops.recalc_face_normals(bm, faces=tube)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return made


def edge_points(w, obj, loop):
    """A loop of a garment's vertices as (rest places, bone weights), for a trim that rides on that edge."""
    table = w.weights(obj)
    world = obj.matrix_world
    return [world @ obj.data.vertices[i].co for i in loop], [table[i] for i in loop]


def island_table(obj):
    """Connected parts of a garment with their heights: [(vertex indices, lowest, highest)], biggest first."""
    world = obj.matrix_world
    out = []
    for part in islands(obj):
        zs = [(world @ obj.data.vertices[i].co).z for i in part]
        out.append((part, min(zs), max(zs)))
    return out


def shoes_only(w, obj, above=0.035):
    """Shoes that come with socks: drop every connected part that reaches higher than `above` over the ankle joint.
    Returns (parts kept, parts dropped); nothing is dropped when that would leave nothing."""
    ankle = w.joint("foot_l", rest=True).z
    table = island_table(obj)
    gone = [part for part, low, high in table if high > ankle + above]
    if not gone or len(gone) == len(table):
        return len(table), 0
    drop_set = {i for part in gone for i in part}
    drop(obj, lambda i, p: i in drop_set)
    return len(table) - len(gone), len(gone)


def bind_shoes(w, obj, shaft=0.02):
    """Bind a shoe the way the stance needs it to stand on its heel: heel and arch follow the foot's bone, the toe box
    the toes' bone; what rises above the ankle (a boot's shaft) keeps the weights it has."""
    world = obj.matrix_world
    groups = {}
    for name in ("foot_l", "foot_r", "ball_l", "ball_r"):
        groups[name] = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
    frames = {}
    for side in "lr":
        ankle = w.joint(f"foot_{side}", rest=True)
        ball = w.joint(f"ball_{side}", rest=True)
        ahead = Vector((ball.x - ankle.x, ball.y - ankle.y, 0)).normalized()
        frames[side] = (ankle, ahead, (ball - ankle).dot(ahead))
    changed = 0
    for v in obj.data.vertices:
        p = world @ v.co
        side = "l" if p.x > 0 else "r"
        ankle, ahead, ball_a = frames[side]
        k = smoothstep(ankle.z + shaft, ankle.z - 0.005, p.z)
        if k <= 0.0:
            continue
        t = smoothstep(ball_a - 0.01, ball_a + 0.012, (p - ankle).dot(ahead))
        old = {g.group: g.weight for g in v.groups}
        total = sum(old.values()) or 1.0
        for group in obj.vertex_groups:
            if group.index in old:
                group.add([v.index], old[group.index] / total * (1 - k), "REPLACE")
        for name, share in ((f"foot_{side}", 1 - t), (f"ball_{side}", t)):
            if share * k > 1e-4:
                group = groups[name]
                before = old.get(group.index, 0.0) / total * (1 - k)
                group.add([v.index], before + share * k, "REPLACE")
        changed += 1
    return changed


def hidden_ids(manifest, slot):
    """The base vertex ids a manifest part hides."""
    part = next((p for p in manifest["parts"] if p["slot"] == slot and "hide" in p), None)
    if part is None:
        return set()
    raw = base64.b64decode(part["hide"])
    return {i for i in range(manifest["baseVertexCount"]) if raw[i >> 3] >> (i & 7) & 1}


def stand_shoes(w, obj, sole=0.005):
    """Make a shoe from the library one the stance can stand on its heel.

    High heels in the library are shaped as they stand: pitched toes-down round a foot that is flat, the toe box under
    the floor. Here the shoe is carried back to how it sits on the flat foot (the heel then reaches far below the
    floor, as the stance expects), and bound the way the stance needs: heel and arch to the foot's bone, toe box to the
    toes' bone. When the stance pitches the foot to the heel, the shoe is as it was made. A flat shoe is only bound.
    Returns per side the pitch found (degrees) and how low the toe box was."""
    world = obj.matrix_world
    back = world.inverted()
    verts = obj.data.vertices
    places = [world @ v.co for v in verts]
    groups = {name: obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name) for name in ("foot_l", "foot_r", "ball_l", "ball_r")}
    report = {}
    body_points = [w.body.matrix_world @ v.co for v in w.body.data.vertices]
    for side in "lr":
        A = w.joint(f"foot_{side}", rest=True)
        B = w.joint(f"ball_{side}", rest=True)
        ahead = Vector((B.x - A.x, B.y - A.y, 0)).normalized()
        across = Z.cross(ahead).normalized()
        mine = [i for i, p in enumerate(places) if (p.x > 0) == (side == "l")]
        front = [places[i].z for i in mine if (places[i] - A).dot(ahead) > 0.045 and places[i].z < A.z]
        if not mine or not front:
            continue
        low_front = min(front)
        run, rise = (B - A).dot(ahead), B.z - A.z
        theta = 0.0
        tip = max((places[i] - A).dot(ahead) for i in mine if places[i].z < A.z)
        if low_front < -(sole + 0.008):
            # How steep the shoe is: the pitch at which the foot's toes, flat again from the ball, end just inside the
            # shoe's tip. (The height of the toe box says the same far less sharply: 7 mm of sole are 11 degrees there,
            # and a first version that went by the height stood the foot at 38 degrees in a 50 degree shoe, toes out
            # over the toe box.)
            skin = [q for q in body_points if (q.x > 0) == (side == "l") and q.z < A.z + 0.01]
            toes = (max((q - A).dot(ahead) for q in skin) - run) if skin else 0.065
            want = tip - 0.008 - toes  # where the ball of the foot is in the shoe, ahead of the ankle
            if want < run:
                lo, hi = 0.0, 1.0
                for _ in range(40):
                    mid = (lo + hi) / 2
                    if run * math.cos(mid) + rise * math.sin(mid) > want:
                        lo = mid
                    else:
                        hi = mid
                theta = (lo + hi) / 2
        pitch = Matrix.Translation(A) @ Matrix.Rotation(theta, 4, across) @ Matrix.Translation(-A)
        B2 = pitch @ B
        flat = Matrix.Translation(B2 - B)
        same = Matrix.Identity(4)
        for i in mine:
            p = places[i]
            toe = smoothstep(-0.012, 0.012, (p - B2).dot(ahead))  # in front of where the shoe bends
            foot = smoothstep(A.z + 0.035, A.z + 0.005, p.z)  # below the ankle: the foot; above: the shaft, left as it is
            if foot <= 0.0:
                continue
            m = pitch.lerp(flat, toe) if 0.0 < toe < 1.0 else (flat if toe >= 1.0 else pitch)
            if foot < 1.0:
                m = same.lerp(m, foot)
            verts[i].co = back @ (m.inverted() @ p)
            old = {g.group: g.weight for g in verts[i].groups}
            total = sum(old.values()) or 1.0
            for group in obj.vertex_groups:
                if group.index in old:
                    group.add([i], old[group.index] / total * (1 - foot), "REPLACE")
            for name, share in ((f"foot_{side}", 1 - toe), (f"ball_{side}", toe)):
                if share * foot > 1e-4:
                    group = groups[name]
                    group.add([i], old.get(group.index, 0.0) / total * (1 - foot) + share * foot, "REPLACE")
        report[side] = {"pitch_deg": round(math.degrees(theta), 1), "toe_box_low_mm": round(low_front * 1000, 1), "tip_ahead_mm": round(tip * 1000, 1)}
    if any(side["pitch_deg"] > 0 for side in report.values()):
        # the build baked its shading (_AO) with the pitched shoe standing through the flat foot: what was inside the
        # foot there is black, and stays black on the shoe carried back. Lift it.
        shade = obj.data.attributes.get("_AO")
        if shade is not None:
            for item in shade.data:
                item.value = max(item.value, 0.9)
    obj.data.update()
    return report


def slit(obj, centre, facing, half, top):
    """A slit up a skirt from the hem to `top` (rest pose): the cloth between two upright planes through `centre`
    (x, y: the leg's axis), `half` degrees either side of the direction `facing` (degrees, 0 the wearer's left, -90
    straight ahead), is cut out with straight edges. Returns how many faces went."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    world = obj.matrix_world
    back = world.inverted()
    turn = back.to_3x3()
    origin = Vector((centre[0], centre[1], 0.0))
    for sign in (-1, 1):
        a = math.radians(facing + sign * half)
        normal = Vector((-math.sin(a), math.cos(a), 0.0))
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=back @ origin, plane_no=(turn @ normal).normalized(), clear_inner=False, clear_outer=False)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=back @ Vector((0, 0, top)), plane_no=(turn @ Z).normalized(), clear_inner=False, clear_outer=False)
    way = Vector((math.cos(math.radians(facing)), math.sin(math.radians(facing)), 0.0))
    gone = []
    for face in bm.faces:
        c = world @ face.calc_center_median()
        d = Vector((c.x - centre[0], c.y - centre[1], 0.0))
        if c.z < top and d.length > 1e-6 and d.dot(way) > 0 and abs(math.degrees(d.angle(way))) < half:
            gone.append(face)
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return len(gone)


def reset_hidden(manifest, slot):
    """Forget what a part hides (its garment was changed: the list is made again with hide_under)."""
    part = next((p for p in manifest["parts"] if p["slot"] == slot), None)
    if part is not None:
        part.pop("hide", None)
        part["hidden"] = 0


def hide_toes(manifest, w, slot, shoes, margin=0.012, closed=False):
    """A closed shoe holds the toes whatever their width. A pointed toe box is narrower than the toes, which otherwise
    stand out through it: the skin in front of the ball of the foot is hidden too (rest pose, the shoe as it is worn
    there). A shoe that ends short of the toes is taken for an open toe and left alone, unless `closed` says it is not.
    Returns how many were added."""
    part = next((p for p in manifest["parts"] if p["slot"] == slot), None)
    attr = w.body.data.attributes.get("_VID")
    if part is None or attr is None:
        return 0
    world = w.body.matrix_world
    skin = [(v.index, world @ v.co) for v in w.body.data.vertices]
    shoe_points = [shoes.matrix_world @ v.co for v in shoes.data.vertices]
    ids = []
    for side in "lr":
        A = w.joint(f"foot_{side}", rest=True)
        B = w.joint(f"ball_{side}", rest=True)
        ahead = Vector((B.x - A.x, B.y - A.y, 0)).normalized()
        mine = [p for p in shoe_points if (p.x > 0) == (side == "l")]
        toes = [(i, p) for i, p in skin if (p.x > 0) == (side == "l") and p.z < A.z and (p - B).dot(ahead) > margin]
        if not mine or not toes:
            continue
        if not closed and max((p - A).dot(ahead) for p in mine) < max((p - A).dot(ahead) for _, p in toes) - 0.004:
            continue
        ids += [int(round(attr.data[i].value)) for i, _ in toes]
    return add_hidden(part, manifest, ids) if ids else 0
