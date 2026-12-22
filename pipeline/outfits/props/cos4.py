"""The four women's cosplays, pass 4: painted cloth from one atlas per outfit, cut edges, baked shade (kit.py).

Recipes for try_on.py (`--recipe cat4`, ...). They replace the pass-3 recipes `cat`, `whale`, `dragon`, `scholar`, which stay
as they are for the builds made with them. Each follows its picture in .tools/dl/ref_mascots piece for piece (looked at,
never copied from): what is a company's mark there is a plain star, flower or whale of our own here.
"""
import math

from mathutils import Matrix, Vector

import fit as F
import kit as K
import pieces as P
from props_lib import ARM, LEG, X, Y, Z, facing, frame, move, resample, smooth_path, turn

TAU = 2 * math.pi
T = None  # try_on.py itself, set by it: shoes_ready, finish_own and the other helpers of the recipes
ARMS_LESS = {"upperarm": 0.35, "lowerarm": 0.0, "hand": 0.0}


def surfaces(c, atlas, *kinds):
    for kind in kinds:
        more = dict(K.SURFACE[kind])
        c.surface(atlas.mat(kind), more.pop("class"), **more)


def dark_shorts(c, A, region, low=0.15, ratio=0.35):
    """Shorts of dark cloth under a short skirt, their top well below the belt. White tights are opaque to the waist, but
    seen from low down white between the thighs reads as underwear; dark cloth reads as what it is."""
    shorts = F.tight_shorts(c.w, A.mat("cloth"), "under_shorts", low=low, lift=0.0045, drop=0.045)
    c.add(K.thin(K.repaint(shorts, A, region), ratio), "copy of the body's own surface")


def cat4(c):
    """薇薇安 as the twin-star cat: a cropped halter top of navy violet with a high collar, a pale inset with a star, a
    violet satin band under the bust; detached sleeves (a white puff, a narrow navy bell with gold lines, a white frill at
    the wrist); a navy belt and panels over white pleats, a fine chain, star jewels; a strap on the thigh, slouched knit
    leg warmers, platform shoes; ears set apart in front of the buns, a big star beside the left one; a tail."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("cat")
    surfaces(c, A, "cloth", "gem")
    # ---- standing: what is cut on the body itself
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    outline = K.rounded([p for p in A.shapes["bodice"][2:-1]], 5)
    outline = [(-20, 20), (132, 20)] + [p for p in outline if p[1] > 20] + [(-20, 358)]
    b = K.Make("cat_bodice", A, "bodice")
    verts, _, shell = K.body_sheet(w, b, "bodice", outline, top, 370, lift=0.0068, extra=lambda deg, y: 0.0025 * F.smoothstep(70, 30, y), columns=(7.5, 15.0), step=0.018, edge=(0.0021 * s, "navy"))
    for y, r in ((112, 0.0155), (232, 0.0105), (302, 0.021)):
        place, out = K.on_sheet(verts, 0, y)
        ahead = Vector((0, -1, 0.12 if y < 200 else -0.05)).normalized()
        b.begin(place)
        K.star_gem(b, facing(place + ahead * 0.0055, ahead), r * s)
        b.end()
        del out
    bodice = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(bodice, "surface under it")
    c.hidden += K.covered(w, [bodice])
    b = K.Make("cat_collar", A, "collar")
    K.neck_band(w, b, "collar", count=32)
    c.add(T.finish_own(b, w), "bones: spine_03, neck_01")
    shoes = T.shoes_ready(c, "leather", 0.4)
    b = K.Make("platform_heels", A, "sole", "gem")
    F.heels_into(b, w, shoes, b.mat, 0.055, platform=0.03, length=0.3, width=0.85, taper=0.8, upright=1.0)
    c.add(T.finish_own(b, w), "bones: foot, ball")
    K.stockings(c, tint="#cfc6e4", base=0.22, ratio=0.3)
    dark_shorts(c, A, "navy", ratio=0.4)
    # ---- the sleeves, on the straight arm
    for side in "lr":
        arm = P.limb_shell(w, side)
        b = K.Make(f"cat_sleeve_{side}", A, "puff")
        gather = lambda a, t: 0.0024 * s * math.sin(9 * a) * math.sin(math.pi * min(1, max(0, (t - 0.40) / 0.4))) ** 0.6
        puff, pw = K.limb_cloth(w, b, "puff", side, arm, [(0.40, None, 0.001), (0.44, None, 0.008), (0.52, None, 0.0155), (0.61, None, 0.018), (0.70, None, 0.014), (0.77, None, 0.005)], count=26, wave=gather)
        points = P.limb_points(w, side)
        along = P.limb_at(points, 0.42)[1]
        K.ring_frill(b, puff[0], -along, 0.017 * s, amp=0.003, waves=10, per=4, flare=0.45, weights=pw[0], rows=2)
        b.use("bell")
        folds = lambda a, t: 0.0042 * s * math.sin(5 * a + 0.8) * F.smoothstep(1.0, 1.8, t)
        steps = [(0.755, None, 0.007), (0.80, None, 0.008), (0.90, None, 0.008), (1.0, None, 0.008), (1.14, 0.041 * s), (1.34, 0.046 * s), (1.56, 0.051 * s), (1.76, 0.057 * s), (1.88, 0.061 * s)]
        down = K.hang(w, c.design, f"lowerarm_{side}")
        hang = lambda t: 0.012 * s * max(0.0, t - 1.1)
        under = K.under_side(w, c.design, side)
        press = (under, lambda t: 0.031 * s * F.smoothstep(1.05, 1.6, t))  # it lies on the table there; hung out it holds the hand up
        bell, bw = K.limb_cloth(w, b, "bell", side, arm, steps, count=24, wave=folds, sag=hang, down=down, flat=press)
        K.limb_cloth(w, b, "lining", side, arm, steps[5:], count=24, wave=folds, sag=hang, down=down, inside=0.0045, reverse=True, flat=press)
        b.rope(bell[-1], 0.0028 * s, "braid", closed=True, weights=bw[-1])
        b.rope(bell[0], 0.0034 * s, "navy", closed=True, weights=bw[0])
        # the frill of the shirt under it, at the wrist
        here, along = P.limb_at(points, 1.78)
        ring = F.taut_ring(arm, here, *P.limb_frame(along), 24, 0.008, rays=32, reach=0.2)
        heart = sum(ring, Vector()) / len(ring)
        ring = [p - (p - heart).normalized() * 0.0055 * max(0.0, (p - heart).normalized().dot(under)) for p in ring]
        K.ring_frill(b, ring, along, 0.044 * s, amp=0.0055, waves=9, rows=2, per=5, flare=0.42, weights=[K.arm_rule(side)(1.8)] * 24, narrow=K.short_under(ring, under))
        # a bow with a star at the top of the bell, outside
        here, along = P.limb_at(points, 0.80)
        out = Vector((1 if side == "l" else -1, -0.75, 0.1))
        out = (out - along * out.dot(along)).normalized()
        hit = arm.cast(here + out * 0.2, here, 0.3)
        if hit:
            spot = hit[0] + out * 0.014
            b.begin(bones=K.arm_rule(side)(0.8))
            m = facing(spot, out, along.cross(out))
            K.ribbon_bow(b, m, 0.062 * s, 0.034 * s, "violet", tails=0.030 * s, knot_region="violet")
            K.star_gem(b, m @ move(0, -0.012 * s, 0), 0.0125 * s)
            b.end()
        sleeve = P.finish_skinned(b, w, arm)
        c.hidden += K.covered(w, [sleeve], through=0.004, keep=K.on_limb(w, side, 0.5, 1.45))
        c.add(sleeve, "bones: upperarm, lowerarm by place along the arm")
    # ---- the head
    skull = K.Skull(w)
    b = K.Make("cat_ears_and_stars", A, "ear_out")
    for side in (1, -1):
        place, out = skull.place(side * 60, 43)
        up = (out * 0.72 + Z * 0.8).normalized()
        ahead = Vector((side * 0.32, -1, 0.05))
        ahead = (ahead - up * ahead.dot(up)).normalized()
        across = (-ahead).cross(up).normalized()
        K.cat_ear(b, frame(place - up * 0.007, across, -ahead, up), side, height=0.098 * s, width=0.086 * s)
    for yaw, pitch, r in ((47, 25, 0.042), (36, 12, 0.014), (-58, 24, 0.017), (-46, 12, 0.010)):
        K.star_gem(b, skull.seat(yaw, pitch, 0.008), r * s)
    b.use("gold", "cloth")
    # drops under the big star: two short chains with a small star each
    for yaw, length, r in ((55, 0.040, 0.010), (62, 0.070, 0.013)):
        top_at, out = skull.place(yaw, 6)
        start = top_at + out * 0.010
        end = start - Z * length * s
        b.rope([start.lerp(end, t) for t in (0, 0.33, 0.66, 1)], 0.0010 * s, "chain", sides=4)
        for t in (0.3, 0.62):
            b.use("gold", "cloth")
            b.ball(move(*start.lerp(end, t)), 0.0026 * s, b.mat, 6, 4)
        K.star_gem(b, facing(end - Z * r * 1.1 * s, out), r * s)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated
    seat = c.seated()
    sk = F.Skirt(w, seat, top=P.waist(w, rest=True) - 0.035 * s, length=0.82, flare=0.10, rows=8, cols=44, under=())
    last = sk.rows - 1
    b = K.Make("cat_skirt", A, "pleat")
    panels = [(-56, 30), (66, 150), (-150, -72)]
    inner = [(a + 6, z - 6) for a, z in panels]
    K.pleated(b, sk, 0.5, last - 0.6, 40, rows=6, hidden=inner, depth=0.0065 * s)
    K.skirt_frill(b, sk, last - 2.3, 0.046 * s, hidden=inner, amp=0.010, lift=0.007, wave=0.046, per=5, rows=2, flare=0.25)
    K.skirt_frill(b, sk, last - 0.8, 0.046 * s, amp=0.011, lift=0.002, wave=0.046, per=5, rows=2, flare=0.2, phase=1.6)
    edge = (0.0017 * s, "navy")
    K.skirt_patch(b, sk, 0.9, last - 1.1, *panels[0], "panel", lift=0.0155, rows=9, cols=13, edge=edge)
    K.skirt_patch(b, sk, 0.9, last - 0.7, *panels[1], "panel", lift=0.0155, rows=8, cols=11, edge=edge)
    K.skirt_patch(b, sk, 0.9, last - 0.7, *panels[2], "panel", lift=0.0155, rows=8, cols=11, edge=edge, mirror=True)
    # the belt, dipping to a point in front
    count = 48
    dip = lambda deg: 0.75 * math.exp(-((deg / 26) ** 2))
    grid, weights = [], []
    for k in range(4):
        row, wrow = [], []
        for i in range(count):
            deg = 360 * i / count - 180
            place, normal, found = sk.at(0.0 + 1.55 * k / 3 + dip(deg) * k / 3, sk.cols * i / count)
            row.append(place + normal * (0.009 + (0.009 if k else 0.0) + 0.002 * (k in (1, 2))))
            wrow.append(found)
        grid.append(row)
        weights.append(wrow)
    b.use("belt")
    b.cloth(grid, lambda i, k: (1 - abs(1 - 2 * i / count), k / 3), closed=True, weights=weights)
    b.rope(grid[-1], 0.0021 * s, "braid", closed=True, weights=weights[-1], sides=4)
    # chains, and stars on the belt
    for stops in (((1.2, -40), (2.6, -20), (3.0, 4), (2.0, 34), (1.5, 48)), ((1.2, -42), (2.7, -62), (3.0, -86), (1.6, -112))):
        pts, _, found = K.skirt_line(sk, stops, 0.021, 26)
        b.rope(pts, 0.0024 * s, "chain", weights=found, sides=4)
    for row, deg, r in ((1.35, 0, 0.018), (0.9, -40, 0.0145), (0.9, 38, 0.0145), (2.5, 50, 0.027)):
        place, normal, found = sk.at(row, K.col(sk, deg))
        b.begin(bones=found)
        K.star_gem(b, facing(place + normal * 0.019, normal, X), r * s)
        b.end()
    K.on_cushion(b, seat)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    # ---- the legs
    for side in "lr":
        # the leg warmer: slouched, ribbed at the top
        leg = P.limb_shell(w, side, "leg")
        b = K.Make(f"leg_warmer_{side}", A, "warmer")
        K.limb_cloth(w, b, "navy", side, leg, [(1.30, None, 0.0), (1.335, None, 0.0006), (1.375, None, 0.0)], count=18, kind="leg", lift=0.0085)
        profile = [(1.36 + 0.59 * k / 12, None, 0.010 + (0.004 if k > 1 else 0) + 0.004 * F.smoothstep(6, 11, k)) for k in range(13)]
        slouch = lambda a, t: 0.0050 * s * math.sin((t - 1.36) * 62 + 1.1 * math.sin(a) + 0.7 * math.sin(2 * a)) * F.smoothstep(1.40, 1.5, t) * (1 - 0.6 * max(0.0, math.cos(a))) - 0.0065 * max(0.0, math.cos(a)) ** 2  # flatter on the inner side: the calves lie side by side
        rows, rw = K.limb_cloth(w, b, "warmer", side, leg, profile, count=18, kind="leg", wave=slouch)
        b.rope(rows[0], 0.0035 * s, "white", closed=True, weights=rw[0], sides=4)
        points = P.limb_points(w, side, "leg")
        here, along = P.limb_at(points, 1.46)
        out = Vector((1 if side == "l" else -1, -0.5, 0))
        out = (out - along * out.dot(along)).normalized()
        hit = leg.cast(here + out * 0.2, here, 0.3)
        if hit:
            b.begin(bones={f"calf_{side}": 1.0})
            for down, r in ((0.0, 0.016), (0.040, 0.010)):
                K.star_gem(b, facing(hit[0] + out * 0.021 + along * down * s, out, along.cross(out)), r * s)
            b.end()
        c.add(T.finish_own(b, w), "bone: calf")
    leg = P.limb_shell(w, "r", "leg")
    b = K.Make("thigh_strap", A, "black", "gem")
    ring, rw = K.limb_cloth(w, b, "black", "r", leg, [(0.555, None, 0.0), (0.60, None, 0.0)], count=24, kind="leg", lift=0.0035)
    for row, wrow in zip(ring, rw):
        b.rope(row, 0.0014 * s, "gold", closed=True, weights=wrow, sides=4)
    here, along = P.limb_at(P.limb_points(w, "r", "leg"), 0.578)
    out = Vector((-0.35, -0.2, 1)) - along * Vector((-0.35, -0.2, 1)).dot(along)
    hit = leg.cast(here + out.normalized() * 0.25, here, 0.4)
    if hit:
        b.begin(bones=rw[0][0])
        K.star_gem(b, facing(hit[0] + hit[1] * 0.006, hit[1], along.cross(hit[1])), 0.015 * s)
        b.end()
    c.add(T.finish_own(b, w), "bone: thigh")
    # ---- the tail
    path = F.tail_path(w, seat, side=-1, out=0.34, forward=0.3, drop=0.16, curl=0.2, count=18)
    found = F.tail_weights(w, path)
    n = len(path)
    radii = [s * (0.021 + 0.021 * F.smoothstep(0.15, 0.8, i / (n - 1))) * (1 - 0.8 * F.smoothstep(0.85, 1.0, i / (n - 1)) ** 1.6) for i in range(n)]
    b = K.Make("cat_tail", A, "tail")
    total = sum((q - p).length for p, q in zip(path, path[1:]))
    b.tube(path, radii, 10, b.mat, weights=found, up=Z, uv_scale=(1.0, 0.995 / total))
    for i in range(3, n - 1):  # locks of fur that break the outline
        d = (path[min(n - 1, i + 1)] - path[i - 1]).normalized()
        side_v = d.cross(Z).normalized() if abs(d.z) < 0.95 else X
        up = side_v.cross(d)
        for k in range(4):
            a = TAU * (k + 0.5 * (i % 2)) / 4
            out = side_v * math.cos(a) + up * math.sin(a)
            start = path[i] + out * radii[i] * 0.90
            mark = b.mark()
            K.tuft(b, start, start + (d * 0.95 + out * 0.20 * min(1.0, (n - 1 - i) / 4)).normalized() * 0.060 * s * min(1.0, 0.55 + (n - 1 - i) / 9), 0.016 * s, "tail", out)
            b.weigh(mark, found[i])
            v = i / (n - 1)
            for face in {f for vert in b._since(mark) for f in vert.link_faces}:
                for loop in face.loops:
                    u0 = (loop[b.uv].uv[0] * A.size - A.rect("tail")[0]) / A.rect("tail")[2]
                    v0 = 1 - loop[b.uv].uv[1]
                    v0 = (v0 * A.size - A.rect("tail")[1]) / A.rect("tail")[3]
                    loop[b.uv].uv = A.uv("tail", u0, min(0.99, v + 0.06 * v0))
    c.add(T.finish_own(b, w), "bone: pelvis (a tail chain when the rig has one)")
    c.info["tail"] = {"points": [[round(v, 4) for v in p] for p in path], "radius": 0.042}
    c.pale = (A, ("puff", "warmer", "white", "frill"), 0.6)
    c.bake = True


def whale4(c):
    """小唐 as the whale maid: a white pleated blouse front between two navy straps with white frills, a navy corset with
    gold buttons, a high white collar with a navy bow and a blue brooch; small navy puffs off the shoulder, long sleeves,
    star cuffs, white wrist frills; a navy skirt open over a striped blue panel, gold tendrils and a white petticoat at the
    hem; a round apron frilled all round with a small whale of our own; a frilled band over the crown, flippers for ears, a
    light blue bow at the left one; white stockings, navy strap shoes with a block heel, a whale's tail."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("whale")
    surfaces(c, A, "cloth", "gem")
    # ---- standing
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    b = K.Make("maid_bodice", A, "bodice")
    outline = [(-20, 150), (80, 149)] + K.rounded([(84, 146), (94, 108), (99, 60), (101, 25)], 5) + [(272, 25)] + K.rounded([(268, 60), (262, 108), (290, 122), (330, 124)], 5) + [(330, 397), (-20, 397)]
    verts, _, shell = K.body_sheet(w, b, "bodice", outline, top, 400, lift=0.0068, columns=(7.5, 15.0), step=0.018, holes=[K.rounded(A.shapes["armhole"], 3, closed=True)], edge=(0.0020 * s, "navy"))
    # a small frill along the square neck, buttons down the front and on the corset
    line = [K.on_sheet(verts, x / 220 * 90, 152) for x in range(-78, 79, 13)]
    b.flounce([p + o * 0.002 for p, o in line], [Vector((0, 0, 1)) + o * 0.25 for _, o in line], [o for _, o in line], 0.012 * s, 0.0024, region="lace", waves=14, rows=1, per=4)
    for y in (176, 208, 240):
        place, out = K.on_sheet(verts, 0, y)
        b.use("navy", "cloth")
        b.ball(facing(place + out * 0.001, out) @ K.scale3(1, 0.5, 1), 0.0058 * s, b.mat, 8, 5)
    for x in (39, -39):
        for y in (292, 334):
            place, out = K.on_sheet(verts, x / 220 * 90, y)
            b.use("gold", "cloth")
            b.ball(facing(place + out * 0.001, out) @ K.scale3(1, 0.5, 1), 0.0080 * s, b.mat, 8, 5)
    # the straps' frills: over each shoulder from the bust to the shoulder blade
    for side in (1, -1):
        stops = K.rounded([(150, 172), (139, 126), (135, 82), (139, 46), (170, 34), (206, 34), (240, 48), (246, 104), (242, 150)], 4)
        line = []
        for x, y in stops:
            deg = x / 220 * 90 if x <= 220 else 90 + (x - 220) / 85 * 90
            line.append(K.on_sheet(verts, side * deg, y))
        pts = K.resample([p + o * 0.003 for p, o in line], 22, closed=False)
        downs, outs = [], []
        for i, p in enumerate(pts):
            along = (pts[min(21, i + 1)] - pts[max(0, i - 1)]).normalized()
            up = Vector((side * 0.35, p.y * 5 / s, 0.55 + 6 * max(0.0, p.z - (top - 0.09)))).normalized()
            up = (up - along * up.dot(along)).normalized()
            d = along.cross(up).normalized()
            if d.dot(Vector((side, 0, -0.1))) < 0:
                d = -d
            downs.append((d + up * 0.35).normalized())
            outs.append(up)
        b.flounce(pts, downs, outs, 0.034 * s, 0.0058, region="lace", waves=12, rows=2, per=5, flare=0.1, taper=1.6)
    bodice = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(bodice, "surface under it")
    c.hidden += K.covered(w, [bodice])
    # the collar, its bow and brooch
    b = K.Make("maid_collar", A, "collar")
    rows, wts = K.neck_band(w, b, "collar", low=(-0.022, 0.0), top=(0.019, 0.037), count=32, edge=("lace", 0.0014))
    chin = rows[0][0]
    m = facing(chin + Vector((0, -0.006, 0.004)) * s, Vector((0, -1, 0.18)).normalized())
    b.begin(bones={"spine_03": 1.0})
    K.ribbon_bow(b, m, 0.112 * s, 0.056 * s, "bow", tails=0.062 * s, knot_region="bow", tail_spread=20)
    b.use("brooch", "gem")
    b.ball(m @ move(0, -0.013 * s, 0) @ K.scale3(1, 0.45, 1.1), 0.0098 * s, b.mat, 10, 6)
    b.end()
    c.add(T.finish_own(b, w), "bones: spine_03, neck_01")
    # ---- the sleeves, on the straight arm
    for side in "lr":
        arm = P.limb_shell(w, side)
        b = K.Make(f"maid_sleeve_{side}", A, "puff")
        gather = lambda a, t: 0.0026 * s * math.sin(9 * a) * math.sin(math.pi * min(1, max(0, (t - 0.24) / 0.42))) ** 0.6
        puff, pw = K.limb_cloth(w, b, "puff", side, arm, [(0.24, None, 0.001), (0.275, None, 0.010), (0.35, None, 0.021), (0.44, None, 0.025), (0.53, None, 0.020), (0.61, None, 0.010), (0.655, None, 0.002)], count=26, wave=gather)
        crease = lambda a, t: 0.0016 * s * math.sin(3 * a + 14 * t)
        K.limb_cloth(w, b, "sleeve", side, arm, [(0.64, None, 0.0), (0.76, None, 0.002), (0.88, None, 0.003), (0.96, None, 0.003), (1.04, None, 0.003), (1.14, None, 0.003), (1.32, None, 0.003), (1.52, None, 0.004), (1.70, None, 0.005)], count=16, wave=crease, lift=0.005)
        under = K.under_side(w, c.design, side)
        cuff, cw = K.limb_cloth(w, b, "cuff", side, arm, [(1.665, None, 0.0065), (1.68, None, 0.0095), (1.80, None, 0.0110), (1.815, None, 0.0085)], count=22, flat=(under, 0.0075))
        points = P.limb_points(w, side)
        along = P.limb_at(points, 1.8)[1]
        K.ring_frill(b, cuff[2], along, 0.040 * s, amp=0.0055, waves=10, rows=2, per=5, flare=0.42, weights=cw[2], narrow=K.short_under(cuff[2], under))
        sleeve = P.finish_skinned(b, w, arm)
        c.hidden += K.covered(w, [sleeve], through=0.004, keep=K.on_limb(w, side, 0.5, 1.45))
        c.add(sleeve, "bones: upperarm, lowerarm by place along the arm")
    # ---- shoes and stockings
    shoes = T.shoes_ready(c, "leather", 0.35)
    b = K.Make("block_heels", A, "sole", "gem")
    F.heels_into(b, w, shoes, b.mat, 0.055, platform=0.012, length=0.28, width=0.82, taper=0.85, upright=1.0)
    c.add(T.finish_own(b, w), "bones: foot, ball")
    K.stockings(c, A, region="stocking", ratio=0.34)
    dark_shorts(c, A, "navy", low=0.12)
    # ---- the head
    skull = K.Skull(w)
    b = K.Make("maid_headband", A, "wband")
    K.headband(b, skull)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    b = K.Make("whale_ears", A, "fin")
    for side in (1, -1):
        place, out = skull.place(side * 88, 2)
        ahead = Vector((side * 0.10, -1, 0.06)).normalized()
        reach = Vector((side, 0.12, -0.36))
        reach = (reach - ahead * reach.dot(ahead)).normalized()
        up = Vector((0, 0, 1))
        up = (up - ahead * up.dot(ahead) - reach * up.dot(reach)).normalized()
        K.flipper(b, frame(place - reach * 0.012 * s, reach, -ahead, up), length=0.128 * s, depth=0.058 * s)
        if side > 0:  # one light blue bow, on her left as in the picture
            spot, away = skull.place(side * 76, 14)
            look = (away + Vector((0, -0.8, 0))).normalized()
            K.ribbon_bow(b, facing(spot + away * 0.010, look), 0.060 * s, 0.032 * s, "bow_blue", tails=0.018 * s)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated
    seat = c.seated()
    # its top lies over the corset's lower edge (the corset ends at 397 of the drawing)
    sk = F.Skirt(w, seat, top=top - 0.366 * s, length=0.80, flare=0.15, rows=9, cols=44, under=())
    last = sk.rows - 1
    b = K.Make("maid_skirt", A, "skirt")
    folds = lambda i, k: 0.0050 * s * math.sin(TAU * i / 44 * 14) * F.smoothstep(1.0, last, k)
    grid, weights = [], []
    for k in range(sk.rows):
        row, wrow = [], []
        for i in range(sk.cols * 2):
            place, normal, found = sk.at(k, i / 2)
            row.append(place + normal * (0.002 + folds(i / 2, k)))
            wrow.append(found)
        grid.append(row)
        weights.append(wrow)
    n = sk.cols * 2
    b.cloth(grid, lambda i, k: (abs(1 - 2 * i / n), k / last), closed=True, weights=weights)
    K.skirt_frill(b, sk, last - 0.12, 0.042 * s, amp=0.011, lift=-0.009, wave=0.048, per=5, rows=2, flare=0.2)
    shape = K.bib_shape(0.5, last - 1.2)
    numbers = (0.5, last - 1.2, -50, 50)
    K.skirt_patch(b, sk, *numbers, "apron", lift=0.0105, rows=9, cols=13, shape=shape)
    K.border_frill(b, sk, *numbers, 0.034 * s, lift=0.0112, rows=9, cols=13, shape=shape, sides_from=1, amp=0.0055, wave=0.040, per=5)
    # the white band round the waist
    count = 40
    rows, wrows = [], []
    for k in range(3):
        got = [sk.at(0.0 + 0.62 * k, sk.cols * i / count) for i in range(count)]
        rows.append([p + n_ * (0.0105 + (0.0035 if k == 1 else 0.0)) for p, n_, _ in got])
        wrows.append([f for _, _, f in got])
    b.use("wband")
    b.cloth(rows, lambda i, k: (abs(1 - 2 * i / count), k / 2), closed=True, weights=wrows)
    # small gold bows where the skirt opens beside the panel
    for deg in (-36, 36):
        place, normal, found = sk.at(last - 0.75, K.col(sk, deg))
        b.begin(bones=found)
        K.ribbon_bow(b, facing(place + normal * 0.012, normal, X), 0.046 * s, 0.024 * s, "bow_gold", tails=0.022 * s)
        b.end()
    K.on_cushion(b, seat)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    # ---- the tail
    path = F.tail_path(w, seat, side=1, out=0.36, forward=0.24, drop=0.10, curl=0.08, count=16)
    found = F.tail_weights(w, path)
    n = len(path)
    radii = [s * (0.049 - 0.027 * F.smoothstep(0.1, 1.0, i / (n - 1))) for i in range(n)]
    b = K.Make("whale_tail", A, "whale")
    total = sum((q - p).length for p, q in zip(path, path[1:]))
    b.tube(path, radii, 12, b.mat, weights=found, up=Z, uv_scale=(1.0, 0.995 / total))
    d = (path[-1] - path[-3]).normalized()
    flat = Vector((d.x, d.y, 0)).normalized()
    d = (d * 0.6 + flat * 0.4).normalized()
    across = d.cross(Z).normalized()
    b.begin(bones=found[-1])
    K.flukes(b, frame(path[-1] - d * 0.018 * s, across, d, across.cross(d).normalized()), 0.31 * s)
    b.end()
    c.add(T.finish_own(b, w), "bone: pelvis (a tail chain when the rig has one)")
    c.info["tail"] = {"points": [[round(v, 4) for v in p] for p in path], "radius": 0.047}
    c.pale = (A, ("apron", "wband", "collar", "white", "stocking", "frill", "lace"), 0.5)
    c.bake = True


def dragon4(c):
    """王姐 as the white dragon: white cloth with lilac grey in its folds and silver trims; a cropped-shoulder bodice with two
    straps crossing under a high collar and silver lacing down the front; ornamental bands on the upper arms with a plain
    flower, open sleeves in three ruffled layers, bands at the wrists; a draped skirt with a woven silver border, a
    cascade of ruffles at the slit, two frills at the hem; a chain with links and tassels, plain flowers at the hips and in
    the hair; ringed horns with spurs, folded wings, a scaled tail with spines; white stockings, a garter, white heels. She
    keeps her own red glasses."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("dragon")
    surfaces(c, A, "cloth", "gem")
    # ---- standing
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    outline = [(-20, 20), (131, 20)] + [p for p in K.rounded(A.shapes["bodice"][1:8], 5) if p[1] > 20] + [(330, 397), (-20, 397)]
    b = K.Make("dragon_bodice", A, "bodice")
    verts, _, shell = K.body_sheet(w, b, "bodice", outline, top, 400, lift=0.0068, extra=lambda deg, y: 0.0025 * F.smoothstep(70, 30, y), columns=(7.5, 15.0), step=0.018, edge=(0.0020 * s, "white"))
    b.use("stone", "gem")
    for y, r in ((122, 0.0105), (262, 0.0085)):
        place, out = K.on_sheet(verts, 0, y)
        jewel(b, facing(place + out * 0.004, out), r * s)
    b.use("bodice", "cloth")
    bodice = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(bodice, "surface under it")
    c.hidden += K.covered(w, [bodice])
    b = K.Make("dragon_collar", A, "collar")
    K.neck_band(w, b, "collar", count=32)
    c.add(T.finish_own(b, w), "bones: spine_03, neck_01")
    # ---- the sleeves, on the straight arm: a band, an open sleeve in three ruffled layers, a band at the wrist
    for side in "lr":
        arm = P.limb_shell(w, side)
        points = P.limb_points(w, side)
        rule = K.arm_rule(side)
        down = K.hang(w, c.design, f"lowerarm_{side}")
        b = K.Make(f"dragon_sleeve_{side}", A, "band")
        band, bw = K.limb_cloth(w, b, "band", side, arm, [(0.34, None, 0.0005), (0.355, None, 0.004), (0.445, None, 0.005), (0.46, None, 0.0015)], count=20)
        flow = lambda a, t: 0.0040 * s * math.sin(5 * a + 1.2) * F.smoothstep(0.7, 1.4, t)
        steps = [(0.45, None, 0.002), (0.56, None, 0.008), (0.72, None, 0.011), (0.88, None, 0.012), (1.0, None, 0.012), (1.12, None, 0.012), (1.30, 0.044 * s), (1.46, 0.050 * s)]
        hang = lambda t: 0.012 * s * max(0.0, t - 1.05)
        under = K.under_side(w, c.design, side)
        tube, tw = K.limb_cloth(w, b, "sleeve", side, arm, steps, count=20, wave=flow, sag=hang, down=down, flat=(under, lambda t: 0.010 * s * F.smoothstep(1.1, 1.45, t)))
        for ring, width, waves, flare in ((1, 0.046, 9, 0.42), (3, 0.056, 9, 0.40), (7, 0.050, 10, 0.30)):
            t = steps[ring][0]
            along = P.limb_at(points, min(1.95, t + 0.15))[1]
            K.ring_frill(b, [p + (p - sum(tube[ring], Vector()) / 20).normalized() * 0.0015 for p in tube[ring]], along, width * s, amp=0.0072 * s, waves=waves, rows=2, per=5, flare=flare, weights=tw[ring], region="lace", narrow=K.short_under(tube[ring], under, 0.35) if ring == 7 else None)
        cuff, cw = K.limb_cloth(w, b, "band", side, arm, [(1.70, None, 0.0), (1.715, None, 0.0016), (1.83, None, 0.0016), (1.845, None, 0.0)], count=18, lift=0.0024, flat=(under, 0.0024))  # thin: it lies on the table's edge when the other hand reaches
        # the flower on the upper arm, two short tassels under it
        here, along = P.limb_at(points, 0.40)
        out = Vector((1 if side == "l" else -1, -0.85, 0.1))
        out = (out - along * out.dot(along)).normalized()
        hit = arm.cast(here + out * 0.2, here, 0.3)
        if hit:
            b.begin(bones=rule(0.4))
            spot = hit[0] + out * 0.007
            K.blossom(b, facing(spot, out, along.cross(out)), 0.021 * s)
            b.end()
        sleeve = P.finish_skinned(b, w, arm)
        c.hidden += K.covered(w, [sleeve], through=0.004, keep=K.on_limb(w, side, 0.5, 1.4))
        c.add(sleeve, "bones: upperarm, lowerarm by place along the arm")
        del band, bw, cuff, cw
    # ---- shoes, stockings, a garter on her right leg
    shoes = T.shoes_ready(c, "leather", 0.35)
    b = K.Make("dragon_heels", A, "sole", "gem")
    F.heels_into(b, w, shoes, b.mat, 0.062, platform=0.010, length=0.24, width=0.66, taper=0.62, upright=1.0)
    c.add(T.finish_own(b, w), "bones: foot, ball")
    K.stockings(c, A, region="stocking", ratio=0.3)
    dark_shorts(c, A, "shade", low=0.12)
    leg = P.limb_shell(w, "r", "leg")
    b = K.Make("garter", A, "band")
    ring, rw = K.limb_cloth(w, b, "band", "r", leg, [(0.80, None, 0.0), (0.81, None, 0.0025), (0.87, None, 0.0025), (0.88, None, 0.0)], count=20, kind="leg", lift=0.0045)
    c.add(T.finish_own(b, w), "bone: thigh")
    del ring, rw
    # an ornamental strap round each ankle, a small tassel on its outer side
    b = K.Make("ankle_bands", A, "band")
    for side in "lr":
        shin = P.limb_shell(w, side, "leg")
        ring, rw = K.limb_cloth(w, b, "band", side, shin, [(1.83, None, 0.0), (1.838, None, 0.002), (1.872, None, 0.002), (1.88, None, 0.0)], count=16, kind="leg", lift=0.0045)
        outer = max(ring[2], key=lambda p: p.x if side == "l" else -p.x)
        away = Vector((0.004 if side == "l" else -0.004, 0, 0))
        K.tassel(b, [outer + away, outer + away * 1.6 - Z * 0.034 * s], 0.0042 * s, weights=[{f"calf_{side}": 1.0}] * 6)
    b.weigh(0, F.skin_weights(w))
    c.add(T.finish_own(b, w), "as the skin under it")
    # ---- the head: horns, a flower with a tassel over her left temple
    skull = K.Skull(w)
    b = K.Make("dragon_horns", A, "horn")
    for side in (1, -1):
        place, out = skull.place(side * 62, 46)
        up = (out * 0.40 + Z * 0.92).normalized()
        ahead = Vector((side * 0.20, -1, 0.0))
        ahead = (ahead - up * ahead.dot(up)).normalized()
        K.horn(b, frame(place - up * 0.004, (-ahead).cross(up).normalized(), -ahead, up), side, length=0.175 * s, radius=0.0275 * s)
    spot, away = skull.place(66, 14)
    b.use("petal", "cloth")
    K.blossom(b, skull.seat(66, 14, 0.004), 0.027 * s)
    lower, below = skull.place(68, -4)
    start = lower + below * 0.012
    b.rope([spot + away * 0.012 - Z * 0.02, start, start - Z * 0.022 * s], 0.0013 * s, "chain", sides=4)
    K.tassel(b, [start - Z * 0.028 * s, start - Z * 0.064 * s], 0.0052 * s)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated
    seat = c.seated()
    sk = F.Skirt(w, seat, top=top - 0.366 * s, length=0.80, flare=0.15, rows=9, cols=44, under=())
    last = sk.rows - 1
    b = K.Make("dragon_skirt", A, "skirt")
    folds = lambda i, k: 0.0055 * s * math.sin(TAU * i / 44 * 12) * F.smoothstep(1.0, last, k)
    grid, weights = [], []
    n = sk.cols * 2
    for k in range(sk.rows):
        got = [sk.at(k, i / 2) for i in range(n)]
        grid.append([p + q * (0.002 + folds(i / 2, k)) for i, (p, q, _) in enumerate(got)])
        weights.append([f for _, _, f in got])
    b.cloth(grid, lambda i, k: (abs(1 - 2 * i / n), k / last), closed=True, weights=weights)
    K.skirt_frill(b, sk, last - 0.15, 0.044 * s, amp=0.011, lift=-0.007, wave=0.050, per=5, rows=2, flare=0.2)
    # a silver band where the skirt meets the bodice
    count = 40
    rows, wrows = [], []
    for k in range(4):
        got = [sk.at(0.42 * k / 3, sk.cols * i / count) for i in range(count)]
        rows.append([p + q * (0.0085 + (0.003 if k in (1, 2) else 0.0)) for p, q, _ in got])
        wrows.append([f for _, _, f in got])
    b.use("band")
    b.cloth(rows, lambda i, k: ((4 * abs(1 - 2 * i / count)) % 1.0 if i % 10 else (0.0 if (i // 10) % 2 == 0 else 1.0), k / 3), closed=True, weights=wrows)
    # the cascade: two ruffles that fall from the hip along the slit on her right
    for shift, wide in ((0.0, 0.040), (9.0, 0.032)):
        pts, normals, found = K.skirt_line(sk, ((1.0, -26 + shift), (2.4, -33 + shift), (4.6, -39 + shift), (last - 0.2, -42 + shift)), 0.010 + shift * 0.0003, 20)
        downs = []
        for i, p in enumerate(pts):
            along = (pts[min(19, i + 1)] - pts[max(0, i - 1)]).normalized()
            d = along.cross(normals[i]).normalized()
            downs.append(d if d.dot(-X) > 0 else -d)
        b.flounce(pts, downs, normals, wide * s, 0.0085 * s, region="lace", waves=8, rows=2, per=5, flare=0.18, weights=found, taper=1.2)
    # the chain: from the right hip across the lap to the left, links on it, tassels at the left
    for stops in (((0.5, -56), (1.3, -28), (2.0, 4), (2.1, 34), (1.3, 58)), ((0.9, 60), (1.2, 96), (0.9, 140), (0.5, 180), (0.7, 230), (0.35, 298))):
        pts, _, found = K.skirt_line(sk, stops, 0.0135, 26)
        b.rope(pts, 0.0034 * s, "chain", weights=found, sides=4)
    b.use("stone", "gem")
    for row, deg in ((1.22, -30), (1.82, -8), (2.10, 14), (2.12, 34)):
        place, normal, found = sk.at(row, K.col(sk, deg))
        b.begin(bones=found)
        toward = (normal + Vector((0, -0.7, 0.5))).normalized()  # in the crease of the hip the cloth faces the lap
        jewel(b, facing(place + normal * 0.0145 + toward * 0.003, toward, X), 0.0115 * s, 1.35)
        b.end()
    b.use("tassel", "cloth")
    for row, deg, long in ((2.5, 22, 1.9), (2.4, 36, 2.9), (2.1, 50, 2.2), (1.3, -50, 2.2)):
        pts, _, found = K.skirt_line(sk, ((row, deg), (row + long * 0.5, deg + 1), (min(last - 0.1, row + long), deg + 1)), 0.0185, 6)
        K.tassel(b, pts, 0.0085 * s, weights=found)
    for row, deg, r in ((1.0, 46, 0.039), (0.55, -48, 0.036)):
        place, normal, found = sk.at(row, K.col(sk, deg))
        b.begin(bones=found)
        K.blossom(b, facing(place + normal * 0.013, normal, X), r * s)
        b.end()
    K.on_cushion(b, seat)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    # ---- the wings: from the shoulder blades, in the gap before the backrest, folded down outside its edges
    b = K.Make("dragon_wings", A, "wing")
    blade = w.joint("spine_03")
    neck = w.joint("neck_01")
    back = min(seat.backrest_y - 0.045, blade.y + 0.125 * s)
    for side in (1, -1):
        at = lambda x, y, z: Vector((side * x * s, y, z))
        K.wing(b, at(0.055, back, neck.z - 0.115 * s), at(0.300, back + 0.012, neck.z + 0.040 * s),
               [at(0.452, back + 0.045, neck.z - 0.245 * s), at(0.372, back + 0.030, neck.z - 0.330 * s), at(0.270, back + 0.012, neck.z - 0.345 * s)], at(0.075, back - 0.004, neck.z - 0.260 * s))
    c.add(P.finish_rigid(b, w, "spine_03"), "bone: spine_03")
    # ---- the tail
    path = F.tail_path(w, seat, side=1, out=0.37, forward=0.26, drop=0.13, curl=0.14, count=20)
    found = F.tail_weights(w, path)
    n = len(path)
    radii = [s * (0.051 - 0.044 * F.smoothstep(0.05, 1.0, i / (n - 1))) for i in range(n)]
    b = K.Make("dragon_tail", A, "scales")
    total = sum((q - p).length for p, q in zip(path, path[1:]))
    b.tube(path, radii, 12, b.mat, weights=found, up=Z, uv_scale=(1.0, 0.99 / total))
    for i in range(1, n - 1):
        for half in (0.0, 0.5):
            p = path[i].lerp(path[i + 1], half)
            d = (path[i + 1] - path[i - 1]).normalized()
            up = (Z - d * d.z).normalized()
            r = radii[i] + (radii[i + 1] - radii[i]) * half
            mark = b.mark()
            K.thorn(b, p + up * r * 0.93, (up + d * 0.75).normalized(), d, 0.010 * s + r * 0.36, 0.006 * s + r * 0.10, "white")
            b.weigh(mark, found[i])
    c.add(T.finish_own(b, w), "bone: pelvis (a tail chain when the rig has one)")
    c.info["tail"] = {"points": [[round(v, 4) for v in p] for p in path], "radius": 0.051}
    c.bake = 0.4  # white cloth passes light on


def jewel(b, m, r, tall=1.25):
    """A four-sided cut stone facing -Y, on the region `stone`."""
    ring = [Vector((0, 0, r * tall)), Vector((r, 0, 0)), Vector((0, 0, -r * tall)), Vector((-r, 0, 0))]
    top = Vector((0, -r * 0.5, 0))
    faces = []
    for p, q in zip(ring, ring[1:] + ring[:1]):
        face = b.bm.faces.new([b.bm.verts.new(m @ v) for v in (p, q, top)])
        for loop, v in zip(face.loops, (p, q, top)):
            loop[b.uv].uv = b.atlas.uv("stone", 0.5 + v.x / r / 2, 0.5 - v.z / (r * tall) / 2)
        faces.append(face)
    b.straight = True
    b._paint(faces, b.atlas.mat("gem"), False)
    b.straight = False


def scholar4(c):
    """可可 as the orange scholar: an ivory blouse with a high frilled collar, ruffles down its front, a black neck cloth
    under a plain orange flower; a short cape with two orange lines and a flower on each side; puff sleeves over laced
    lower sleeves with a frilled cuff; a black corset with gold buttons and a chain; an ivory skirt with orange vines,
    an orange and a black panel over it, flowers on black bows with tassels; a flower with black ribbon and tassels in the
    hair on her left; ivory stockings, cream ankle boots with a heel."""
    w = c.w
    s = P.size_of(w)
    A = K.Atlas("scholar")
    surfaces(c, A, "cloth", "gem")
    # ---- standing
    top = w.joint("neck_01", rest=True).z + 0.030 * s
    b = K.Make("scholar_bodice", A, "bodice")
    outline = [(-20, 20), (101, 20), (104, 12), (272, 12)] + K.rounded([(268, 60), (262, 108), (290, 122), (330, 124)], 5) + [(330, 397), (-20, 397)]
    verts, _, shell = K.body_sheet(w, b, "bodice", outline, top, 400, lift=0.0068, columns=(7.5, 15.0), step=0.018, holes=[K.rounded(A.shapes["armhole"], 3, closed=True)], edge=(0.0018 * s, "ivory"))
    # ruffles down the front: four short tiers, each over the one below it
    for y, half, wide in ((206, 24, 0.040), (174, 36, 0.044), (140, 46, 0.046), (100, 50, 0.046)):
        xs = [half * (i / 4 - 1) for i in range(9)]
        line = [K.on_sheet(verts, x / 220 * 90, y - abs(x) * 0.25) for x in xs]
        b.flounce([p + o * 0.004 for p, o in line], [Vector((0, 0, -1)) + o * 0.10 for _, o in line], [o for _, o in line], wide * s, 0.0058, region="lace", waves=6, rows=2, per=6, flare=0.16, taper=0.8)
    # gold buttons on the corset, two rows
    b.use("gold", "cloth")
    for x in (38, -38):
        for y in (292, 330, 368):
            place, out = K.on_sheet(verts, x / 220 * 90, y)
            b.ball(facing(place + out * 0.001, out) @ K.scale3(1, 0.5, 1), 0.0074 * s, b.mat, 8, 5)
    bodice = P.finish_skinned(b, w, shell, smooth=2, limit=ARMS_LESS)
    c.add(bodice, "surface under it")
    c.hidden += K.covered(w, [bodice])
    # the collar with a small frill standing on it; the neck cloth, two tails under a flower
    b = K.Make("scholar_collar", A, "collar")
    rows, wts = K.neck_band(w, b, "collar", low=(-0.024, 0.0), top=(0.012, 0.034), count=32, edge=("ivory", 0.0012))
    b.flounce([p.copy() for p in rows[-1]], [Vector((0, 0, 1))] * len(rows[-1]), [Vector((p.x, p.y - w.joint("neck_01", rest=True).y, 0)).normalized() for p in rows[-1]], 0.011 * s, 0.0022, region="lace", closed=True, waves=16, rows=1, per=4, flare=0.25, weights=[wts[-1][i] for i in range(len(rows[-1]))])
    b.begin(bones={"spine_03": 1.0})
    knot, ahead = K.on_sheet(verts, 0, 44)
    knot = Vector((0, min(knot.y, rows[0][0].y) - 0.012, knot.z))
    for side, lean, lift in ((-1, 0.20, 0.0), (1, -0.13, 0.005)):
        grid = []
        for k in range(6):
            v = k / 5
            half = (0.008 + 0.026 * v ** 0.8) * s
            down = 0.082 * s * v
            base, _ = K.on_sheet(verts, 0, 44 + 82 * v)
            y0 = min(base.y - 0.030 * s, knot.y + 0.002)
            row = []
            for i in range(7):
                u = i / 6 * 2 - 1
                fold = 0.0042 * s * math.sin(u * 5.2 + side) * v
                tip = 0.012 * s * abs(u) * v * v
                x = u * half + side * 0.007 * s * v
                row.append(Vector((x * math.cos(lean) + side * (down + tip) * abs(math.sin(lean)), y0 - lift - fold, knot.z - (down + tip) * math.cos(lean) + side * x * abs(math.sin(lean)))))
            grid.append(row)
        b.use("cravat", "cloth")
        b.cloth(grid, lambda i, k: (i / 6, k / 5))
    b.use("petal", "cloth")
    K.blossom(b, facing(knot + Vector((0, -0.008, 0.004)), Vector((0, -1, 0.12)).normalized()), 0.029 * s, heart="gold", rings=((9, 1.0, 0.12, 0.0), (7, 0.70, 0.52, 0.5)), full=1.04)
    b.end()
    c.add(T.finish_own(b, w), "bones: spine_03, neck_01")
    # ---- the sleeves, on the straight arm: a puff gathered into a band above the elbow, a laced sleeve, a frilled cuff
    sleeves = []
    shoulders = {side: K.on_limb(w, side, -1.0, 0.24) for side in "lr"}  # marks on the straight arm: taken before she sits
    for side in "lr":
        arm = P.limb_shell(w, side)
        points = P.limb_points(w, side)
        b = K.Make(f"scholar_sleeve_{side}", A, "puff")
        gather = lambda a, t: 0.0028 * s * math.sin(9 * a) * math.sin(math.pi * min(1, max(0, (t - 0.10) / 0.76))) ** 0.6
        puff, pw = K.limb_cloth(w, b, "puff", side, arm, [(0.10, None, 0.0), (0.22, None, 0.001), (0.36, None, 0.003), (0.50, None, 0.011), (0.62, None, 0.024), (0.73, None, 0.027), (0.82, None, 0.014), (0.86, None, 0.002)], count=26, wave=gather)
        band, bw = K.limb_cloth(w, b, "band", side, arm, [(0.85, None, 0.002), (0.862, None, 0.005), (0.918, None, 0.005), (0.93, None, 0.001)], count=20)
        K.ring_frill(b, band[2], P.limb_at(points, 0.92)[1], 0.020 * s, amp=0.0034, waves=10, rows=1, per=4, flare=0.35, weights=bw[2], region="lace")
        K.limb_cloth(w, b, "sleeve", side, arm, [(0.91, None, 0.0), (1.0, None, 0.0015), (1.1, None, 0.0015), (1.24, None, 0.0015), (1.40, None, 0.002), (1.56, None, 0.003), (1.70, None, 0.004)], count=18, lift=0.005)
        under = K.under_side(w, c.design, side)
        cuff, cw = K.limb_cloth(w, b, "band", side, arm, [(1.665, None, 0.0055), (1.677, None, 0.0085), (1.733, None, 0.0085), (1.745, None, 0.0065)], count=20, flat=(under, 0.0055))
        K.ring_frill(b, cuff[2], P.limb_at(points, 1.8)[1], 0.044 * s, amp=0.0060, waves=10, rows=2, per=5, flare=0.42, weights=cw[2], region="lace", narrow=K.short_under(cuff[2], under))
        sleeve = P.finish_skinned(b, w, arm)
        c.hidden += K.covered(w, [sleeve], through=0.004, keep=K.on_limb(w, side, 0.4, 1.45))
        sleeve["shade"] = 0.35  # it lies under the cape in the pose it is baked in, not when the arm goes up
        c.add(sleeve, "bones: upperarm, lowerarm by place along the arm")
        sleeves.append(sleeve)
        del puff, pw
    # ---- boots and stockings
    shoes = T.shoes_ready(c, "leather", 0.35)
    boot = w.shell([shoes], rest=True)
    b = K.Make("boot_laces", A, "lace_cord")
    for side in "lr":
        ankle, ball = w.joint(f"foot_{side}", rest=True), w.joint(f"ball_{side}", rest=True)
        ahead = Vector((ball.x - ankle.x, ball.y - ankle.y, 0)).normalized()
        out = (ahead + Z * 0.55).normalized()
        line = [ankle + ahead * 0.02 + Z * 0.075, ankle + ahead * 0.03 + Z * 0.035, ankle.lerp(ball, 0.42) + Z * 0.03, ankle.lerp(ball, 0.80) + Z * 0.02]
        K.lacing(b, boot, line, 0.011 * s, 8, 0.0014 * s, "lace_cord", out, {f"foot_{side}": 1.0})
    c.add(T.finish_own(b, w), "bone: foot")
    K.stockings(c, A, region="stocking", ratio=0.34, shod=K.in_boot(c))
    dark_shorts(c, A, "black", low=0.12)
    # ---- the head: a flower over her left temple, a black bow behind it, an ivory ribbon and two tassels
    skull = K.Skull(w)
    b = K.Make("scholar_flower", A, "petal")
    spot, away = skull.place(58, 16)
    under, _ = skull.place(64, 2)
    K.ribbon_bow(b, skull.seat(63, 10, 0.006), 0.100 * s, 0.050 * s, "bow", tails=0.070 * s, tail_spread=14)
    K.blossom(b, skull.seat(58, 17, 0.016), 0.040 * s, heart="gold", rings=((10, 1.0, 0.10, 0.0), (9, 0.74, 0.42, 0.5), (6, 0.46, 0.9, 0.2)), full=1.02)
    for lean, long in ((-0.012, 0.030), (0.010, 0.046)):
        start = under + away * 0.022 + Y * lean * s
        end = start - Z * long * s
        b.rope([start + Z * 0.02, start, end], 0.0013 * s, "chain", sides=4)
        K.tassel(b, [end - Z * 0.004, end - Z * 0.040 * s], 0.0066 * s, bead="gold")
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    # ---- seated: the skirt
    seat = c.seated()
    sk = F.Skirt(w, seat, top=top - 0.366 * s, length=0.80, flare=0.16, rows=9, cols=44, under=())
    last = sk.rows - 1
    b = K.Make("scholar_skirt", A, "skirt")
    folds = lambda i, k: 0.0055 * s * math.sin(TAU * i / 44 * 14) * F.smoothstep(1.0, last, k)
    n = sk.cols * 2
    grid, weights = [], []
    for k in range(sk.rows):
        got = [sk.at(k, i / 2) for i in range(n)]
        grid.append([p + q * (0.002 + folds(i / 2, k)) for i, (p, q, _) in enumerate(got)])
        weights.append([f for _, _, f in got])
    b.cloth(grid, lambda i, k: (abs(1 - 2 * i / n), k / last), closed=True, weights=weights)
    print("SIZE skirt half hem", round(sum((grid[-1][i] - grid[-1][i - 1]).length for i in range(n)) / 2, 3), "half waist", round(sum((grid[1][i] - grid[1][i - 1]).length for i in range(n)) / 2, 3), "long", round(sum((grid[k + 1][0] - grid[k][0]).length for k in range(last)), 3))
    K.skirt_frill(b, sk, last - 0.12, 0.044 * s, amp=0.011, lift=-0.007, wave=0.048, per=5, rows=2, flare=0.2)
    K.skirt_patch(b, sk, 0.9, last - 0.25, 12, 46, "panel", lift=0.0110, rows=9, cols=9)
    K.skirt_patch(b, sk, 1.0, last - 0.35, -62, -34, "panel_b", lift=0.0110, rows=9, cols=7)
    # flowers on black bows with tassels where the panels are caught up
    for row, deg, r in ((2.7, 52, 0.030), (2.9, -32, 0.028)):
        place, normal, found = sk.at(row, K.col(sk, deg))
        look = (normal + Vector((0, -0.5, 0.2))).normalized()
        b.begin(bones=found)
        K.ribbon_bow(b, facing(place + normal * 0.017, look, X), 0.088 * s, 0.044 * s, "bow", tails=0.046 * s)
        b.use("petal", "cloth")
        K.blossom(b, facing(place + normal * 0.017 + look * 0.010, look, X), r * s, heart="gold", rings=((9, 1.0, 0.12, 0.0), (7, 0.70, 0.52, 0.5)), full=1.04)
        b.end()
        for shift in (-5, 6):
            pts, _, fw = K.skirt_line(sk, ((row + 0.95, deg + shift), (row + 1.7, deg + shift * 1.1), (row + 2.4, deg + shift * 1.2)), 0.0195, 6)
            K.tassel(b, pts, 0.0066 * s, weights=fw, bead="gold")
    # the chain of the corset and an orange tassel
    for stops in (((0.15, -14), (0.75, 4), (0.7, 26), (0.1, 44)), ((0.15, -14), (1.05, 10), (1.0, 34), (0.1, 52))):
        pts, _, found = K.skirt_line(sk, stops, 0.0150, 22)
        b.rope(pts, 0.0024 * s, "chain", weights=found, sides=4)
    pts, _, found = K.skirt_line(sk, ((0.3, 46), (1.2, 48), (2.0, 49)), 0.0175, 6)
    K.tassel(b, pts, 0.0080 * s, region="tassel_o", weights=found, bead="gold")
    K.on_cushion(b, seat)
    c.add(T.finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    # ---- the cape over the sleeves
    over = w.shell([w.body, bodice] + sleeves, without=T.FOREARM)
    neck = w.joint("neck_01")
    elbow = (w.joint("lowerarm_l") + w.joint("lowerarm_r")) / 2
    shoulder = (w.joint("upperarm_l") + w.joint("upperarm_r")) / 2
    b = K.Make("scholar_cape", A, "cape")
    grid = K.cape(w, b, over, "cape", neck.z - 0.004 * s, shoulder.z + (elbow.z - shoulder.z) * 0.62, gap=(24, 46), lift=0.0095, dip=0.012 * s)
    print("SIZE cape half hem", round(sum((q - p).length for p, q in zip(grid[-1], grid[-1][1:])) / 2, 3), "half neck", round(sum((q - p).length for p, q in zip(grid[2], grid[2][1:])) / 2, 3), "long", round(sum((grid[k + 1][12] - grid[k][12]).length for k in range(len(grid) - 1)), 3), "elbow", tuple(round(v, 3) for v in elbow), "shoulder", tuple(round(v, 3) for v in shoulder))
    # the ruffle along its front edges, from the collar to the arm
    b.tube(grid[-1], 0.0016 * s, 4, b.use("orange"))
    cape = P.finish_skinned(b, w, over, smooth=12, limit={"upperarm": 0.50, "lowerarm": 0.0, "hand": 0.0, "to": "spine_03"})
    c.add(cape, "surface under it, evened out; the arms' share limited")
    c.hidden += K.covered(w, [cape], through=0.02)
    # what the cape always covers: the blouse over the shoulders, the top quarter of the puffs
    ledge = w.joint("upperarm_l", rest=True).z - 0.030 * s
    gone = K.clear_under([bodice], cape, rim=0.045, where=lambda p: p.z > ledge and abs(p.x) > 0.055 * s)
    for side, sleeve in zip("lr", sleeves):
        gone += K.clear_under([sleeve], cape, where=shoulders[side])
    print("CLEARED under the cape", gone, "pressed flat", K.sink_under(sleeves, cape))
    c.bake = 0.5  # as above


RECIPES = {f.__name__: f for f in (cat4, whale4, dragon4, scholar4)}
_ = (ARM, LEG, Matrix, Y, resample, smooth_path, turn)
