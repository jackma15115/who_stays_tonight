"""Real cloth for the library garments the outfits share: a knitted or jersey top, and trousers, that settle on the seated wearer.

The usual clothes (usual.py) do this garment by garment; here it is once, for the outfits whose jumper, T-shirt or trousers come from
the same few library pieces. Both work with drape.py and leave the garment's faces, weights and picture where they are.
"""
import math

import fit as F
import pieces as P
from drape import divide, drape, even_edge, fill_holes, hang, lighter, relaxed, single_rims, turned_hem, weld_short
from usual import armpits, loops_at, rims_of, slim_calf


def settled_top(c, top, sleeves="short", over=(), grow=0.05, ease=0.006, bend=1.6, mass=0.26, frames=60, cuts=1, keep=None, tucked=True, front=0.95, still=0.0, hems=True, cuffs=True):
    """A top that hangs from its neck band and the shoulders. `sleeves`: "short" or "long" (held at the wrist, folds at the elbow).
    `tucked`: its lower end stays in the trousers. `front`: how calm the middle of the chest stays (0 to 1). `keep`: share of the faces left.
    `hems`: its ends are turned in and sewn (not under a band of its own); `cuffs` False: not the sleeves', which stay as the library made them."""
    w = c.w
    s = P.size_of(w)
    world = top.matrix_world
    shoulder, elbow, wrist = (w.joint(n, rest=True) for n in ("upperarm_l", "lowerarm_l", "hand_l"))
    fill_holes(top)
    faces = len(top.data.polygons)
    bottom = min((world @ v.co).z for v in top.data.vertices)
    sleeve = lambda p: abs(p.x) > abs(shoulder.x) + 0.05 * s
    single_rims(top, pick=lambda mid: (not tucked or mid.z > bottom + 0.10 * s) and (cuffs or not sleeve(mid)))  # (a hem that is held keeps its fold)
    if hems:  # the neck: the library folds a collar down inside there, further behind
        single_rims(top, reach=0.024 * s, most=6, pick=lambda mid: mid.z > shoulder.z and abs(mid.x) < 0.04)
    weld_short(top)
    if cuts:
        divide(top, cuts, 0.5)
    necks = loops_at(top, shoulder.z, 9.0)
    for loop in necks:
        even_edge(top, loop)
        if hems:
            relaxed(top, loop, 0.06 * s, 26)
    for loop in F.boundary_loops(top) if hems and cuffs else ():
        if len(loop) >= 10 and sleeve(world @ top.data.vertices[loop[0]].co):  # the step the library modelled above a sleeve's end
            relaxed(top, loop, 0.065 * s, 26)
    hang(c, top, shoulder.z - 0.10 * s, shoulder.z - 0.20 * s, ease=ease * s, fall=0.7)
    band = [world @ top.data.vertices[i].co for loop in loops_at(top, shoulder.z, 9.0) for i in loop]
    from_band = lambda p: min((p - q).length for q in band)
    rim, pressed = rims_of(top), armpits(w, 0.05, 0.10)
    low = min((world @ v.co).z for v in top.data.vertices)
    flat = lambda p: math.exp(-((p.x / (0.07 * s)) ** 2)) * F.smoothstep(shoulder.z - 0.27 * s, shoulder.z - 0.15 * s, p.z) * (p.y < 0)
    arm = lambda p: F.smoothstep(abs(shoulder.x) + 0.02 * s, abs(shoulder.x) + 0.07 * s, abs(p.x))
    # a tucked hem is held all along its edge, which is not level: by its height alone the sides and the back fell and crumpled
    foot = lambda p: max(F.smoothstep(low + 0.06 * s, low + 0.015 * s, p.z), F.smoothstep(0.060 * s, 0.025 * s, rim(p)) * (p.z < low + 0.13 * s) * (not sleeve(p)))

    def held(p):
        much = max(F.smoothstep(0.045 * s, 0.018 * s, from_band(p)), 0.3 * F.smoothstep(shoulder.z - 0.01 * s, shoulder.z + 0.03 * s, p.z), foot(p) if tucked else 0.0)
        if sleeves == "long":
            much = max(much, F.smoothstep(abs(wrist.x) - 0.06 * s, abs(wrist.x) - 0.02 * s, abs(p.x)), 0.0 if cuffs else F.smoothstep(0.075 * s, 0.050 * s, rim(p)) * sleeve(p))
        return much

    def cut(p):
        body = F.smoothstep(0.05 * s, 0.20 * s, from_band(p)) * (1 - front * flat(p))
        return max(body * (1 - arm(p)), (0.8 if sleeves == "long" else 0.35) * arm(p)) * (1 - pressed(p)) * F.smoothstep(0.004 * s, 0.05 * s, rim(p))

    drape(c, top, over=over, grow=grow, frames=frames, held=held, cut=cut, bend=bend, mass=mass, friction=5.0, table=sleeves == "long",
          stiff=lambda p: F.smoothstep(0.03 * s, 0.015 * s, rim(p)),
          calm=lambda p: max(flat(p) ** 5, 0.85 * pressed(p), still, 0.3 * F.smoothstep(0.06 * s, 0.03 * s, abs(abs(p.x) - abs(elbow.x))) if sleeves == "long" else 0.0))
    for loop in F.boundary_loops(top):
        p = world @ top.data.vertices[loop[0]].co
        if p.z < shoulder.z and (cuffs or not sleeve(p)):
            even_edge(top, loop, 14, 0.035 * s)
    if keep:
        lighter(top, keep)
    if hems:
        turned_hem(top, [loop for loop in F.boundary_loops(top) if len(loop) >= 10 and (cuffs or not sleeve(world @ top.data.vertices[loop[0]].co)) and not (tucked and (world @ top.data.vertices[loop[0]].co).z < low + 0.06 * s)], thick=0.0026 * s, deep=0.014 * s)
    print("SETTLED", top.name, faces, "to", len(top.data.polygons), "faces")
    w.forget(top)
    return top


def settled_trousers(c, trousers, grow=0.05, bend=1.6, mass=0.26, frames=60, cuts=1, keep=None, knee=0.016, calf=(0.088, 0.078), loose=0.12, still=0.04):
    """Trousers that fold across the lap and behind the knee and lie on the shoe. The crotch is held (or points of it hang down), the calf
    keeps room for a neighbour's knee. `knee`: how far the day has pushed the cloth out there."""
    w = c.w
    s = P.size_of(w)
    world, back = trousers.matrix_world, trousers.matrix_world.inverted()
    hip, joint = w.joint("thigh_l", rest=True), w.joint("calf_l", rest=True)
    faces = len(trousers.data.polygons)
    single_rims(trousers)
    weld_short(trousers)
    if cuts:
        divide(trousers, cuts, 0.5)
    for v in trousers.data.vertices if knee else ():
        p = world @ v.co
        q = (p if p.x > 0 else P.Vector((-p.x, p.y, p.z))) - joint
        k = math.exp(-((q.z - 0.004) / 0.075) ** 2) * F.smoothstep(0.03, -0.05, q.y)
        v.co = back @ (p + P.Vector((0, -knee * s * k, -0.004 * s * k)))
    trousers.data.update()
    w.forget(trousers)
    rim = rims_of(trousers)
    at = [world @ v.co for v in trousers.data.vertices]
    fork = min((p for p in at if abs(p.x) < 0.006 * s), key=lambda p: p.z)
    crotch = lambda p: F.smoothstep(0.12 * s, 0.08 * s, abs(p.z - fork.z)) * F.smoothstep(0.080 * s, 0.050 * s, abs(p.x))
    held = lambda p: max(crotch(p), F.smoothstep(hip.z - 0.04 * s, hip.z + 0.04 * s, p.z), F.smoothstep(0.17 * s, 0.10 * s, p.z), loose)
    cut = lambda p: 0.75 * F.smoothstep(hip.z + 0.03 * s, hip.z - 0.09 * s, p.z) * (1 - crotch(p)) * F.smoothstep(0.004 * s, 0.04 * s, rim(p))
    drape(c, trousers, grow=grow, frames=frames, held=held, cut=cut, bend=bend, mass=mass, friction=5.0, exact=True, stiff=lambda p: 0.5, calm=lambda p: still)
    if keep:
        lighter(trousers, keep)
    slim_calf(w, trousers, (calf[0] * s, calf[1] * s))
    turned_hem(trousers, [loop for loop in F.boundary_loops(trousers) if len(loop) >= 10 and (world @ trousers.data.vertices[loop[0]].co).z < joint.z], thick=0.0028 * s, deep=0.016 * s)
    print("SETTLED", trousers.name, faces, "to", len(trousers.data.polygons), "faces")
    w.forget(trousers)
    return trousers
