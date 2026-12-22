"""Put the scripted pieces of one outfit on a built character, in the game's own seated pose, test them, and add them to that build.

    blender -b <build dir>/character.blend --python pipeline/outfits/props/try_on.py -- --recipe <name> --build <build dir> --poses <poses.json> [--shots <dir>]

The build dir is one made by pipeline/blender/build_character.py with --preview (it keeps character.blend).
The poses file is one written by pipeline/outfits/pose_dump.mjs for this character (rest, and the far points of play, slam and phone).

Writes into the build dir:
  props.glb      every scripted piece of the outfit, skinned to the character's bones, and the manifest part `props`
                 (with the skin it covers in its hidden-skin list)
  <part>.glb     again, for garments the recipe cut or recoloured (their hidden-skin lists put right in the manifest)
  outfit.json    leg pose, surface class per material, and the checks: per piece and per pose, stretched edges,
                 points in the cushion and under the floor
After this, pipeline/tools/optimize_glb.mjs turns the build dir into a folder the game can load.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, HERE)

import cos4
import stone  # noqa: E402
import suits  # noqa: E402
import gala  # noqa: E402
import cave  # noqa: E402
import rich  # noqa: E402
import usual  # noqa: E402
import fit as F  # noqa: E402
import pieces as P  # noqa: E402
import shots  # noqa: E402
from props_lib import (ARM, FOREARM, LEG, M, Build, GamePoses, Wearer, X, Y, Z, apply_skins, bone_into, cloth, facing, frame, material, move,  # noqa: E402
                       resample, scale3, smooth_path, solid, triangles, turn)

args = sys.argv[sys.argv.index("--") + 1 :]
opt = dict(zip(args[::2], args[1::2]))
BUILD = os.path.abspath(opt["--build"])
SHOTS = os.path.abspath(opt.get("--shots", BUILD))
ROOM = os.path.join(ROOT, "client", "public", "models", "room", "room.json")
NAVY, WHITE, BLACK, IVORY, ORANGE, GOLD = "#22366b", "#f5f5f2", "#17171a", "#f1e9d6", "#e8762c", "#c9a13a"


class Outfit:
    """What a recipe works with: the wearer, the game's poses, the seat, and what it hands back."""

    def __init__(self):
        self.w = Wearer()
        self.poses = GamePoses(os.path.abspath(opt["--poses"]))
        self.design = self.poses.skins("rest", 2)
        self.seat = None
        # the manifest as the build wrote it is kept aside: every run starts from it, whatever earlier runs changed
        pristine = os.path.join(BUILD, "manifest.build.json")
        if not os.path.exists(pristine):
            import shutil

            shutil.copyfile(os.path.join(BUILD, "manifest.json"), pristine)
        self.manifest = json.load(open(pristine, encoding="utf-8"))
        self.items = []  # (object, how it attaches)
        self.edited = []  # garments changed: written again over their part files
        self.hidden = []  # base vertex ids of skin the pieces cover
        self.info = {"legs": self.poses.data.get("stance", {}).get("pose", "apart"), "surfaces": {}}
        self.notes = []
        self.dropped = []  # slots whose garment the recipe took off and replaced
        self.bake = False  # occlusion of the scripted pieces in the seated pose (kit.bake)
        self.pale = None  # (atlas, white regions, their share of it)

    def drop_part(self, slot):
        """Take a garment of the build off (its hidden skin with it): the recipe makes its own in its place."""
        obj = self.w.part(slot)
        if obj is None:
            return
        self.w.meshes.pop(obj.name, None)
        self.w.forget(obj)
        self.manifest["parts"] = [part for part in self.manifest["parts"] if part["slot"] != slot]
        self.dropped.append(slot)
        self.notes.append(f"{slot}: the build's {obj.name} taken off, replaced by scripted cloth")
        bpy.data.objects.remove(obj, do_unlink=True)

    def seated(self):
        """From here on the figure is read as it sits in the game; pieces are built on it there."""
        self.w.pose_as(self.design)
        if self.seat is None:
            self.seat = F.Seat(self.w, self.poses.seat(2), ROOM if os.path.exists(ROOM) else None)
        return self.seat

    def standing(self):
        self.w.pose_as(None)

    def add(self, objs, attach):
        for obj in objs if isinstance(objs, (list, tuple)) else [objs]:
            self.items.append((obj, attach))
            obj["standing"] = not self.w.skins  # which figure it was shaped on (fit.check_piece)

    def surface(self, mat, kind, **more):
        """Which surface class a material is (cloth, leather, satin, velvet, metal, fur, sheer)."""
        self.info["surfaces"][mat.name] = {"class": kind, **more}
        return mat

    def part_of(self, obj):
        return next(p for p in self.manifest["parts"] if obj.name.lower().startswith(p["slot"] + "_"))

    def cut(self, slot, z):
        """Cut a garment off below a height (rest pose) and give the skin under the cut back."""
        obj = self.w.part(slot)
        F.cut_below(obj, z)
        self.w.forget(obj)
        cleared = F.unhide_below(self.manifest, self.w, slot, z)
        if obj not in self.edited:
            self.edited.append(obj)
        self.notes.append(f"{slot} cut at {z:.3f} m, {cleared} skin vertices shown again")
        return obj


def finish_own(b, w):
    """A piece whose every vertex has bone weights of its own."""
    return P.finish_skinned(b, w, None)


def mix(a, b, k):
    ca = [int(a[i : i + 2], 16) for i in (1, 3, 5)]
    cb = [int(b[i : i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * k):02x}" for x, y in zip(ca, cb))


def show_skin_below(w, z):
    """For the Blender renders only: the kept character hides covered skin with a mask; show it again below a cut."""
    for obj in (w.body,):
        world = obj.matrix_world
        low = [v.index for v in obj.data.vertices if (world @ v.co).z < z + 0.012]
        for modifier in obj.modifiers:
            if modifier.type != "MASK" or not modifier.vertex_group:
                continue
            group = obj.vertex_groups.get(modifier.vertex_group)
            if group is None:
                continue
            if modifier.invert_vertex_group:
                group.remove(low)
            else:
                group.add(low, 1.0, "REPLACE")


def short_dress(c, slot, above_knee, roll=0.0028):
    """Cut a dress or skirt from the library off `above_knee` metres over the knee joint (rest pose), give the new hem a
    rolled edge, and show the skin under the cut again. Returns (garment, hem height, the hem's vertex loops)."""
    w = c.w
    obj = w.part(slot)
    knee = w.joint("calf_l", rest=True).z
    z = knee + above_knee
    low = min((obj.matrix_world @ v.co).z for v in obj.data.vertices)
    if low > z - 0.015:
        c.notes.append(f"{slot}: hem already at {low:.3f} m (knee joint {knee:.3f}), not cut")
        return obj, low, []
    loops = F.cut_below(obj, z)
    F.roll_edges(obj, loops, roll)
    w.forget(obj)
    cleared = F.unhide_below(c.manifest, w, slot, z)
    show_skin_below(w, z)
    if obj not in c.edited:
        c.edited.append(obj)
    c.notes.append(f"{slot}: cut from {low:.3f} to {z:.3f} m ({above_knee * 100:.0f} cm above the knee joint), {cleared} skin vertices shown again, hem rolled over {sum(len(l) for l in loops)} vertices")
    return obj, z, loops


def stockings(c, key, tint, base, seam=False, brief=None):
    """Tights in a tint: sheer on the leg (`base`: how dense facing the viewer), opaque from the top of the thigh up.
    Call after the shoes are settled: what the shoes cover is left out."""
    w = c.w
    skin = c.manifest.get("look", {}).get("skin", "#e8c4a8")
    sheer = c.surface(cloth(mix(skin, tint, min(1.0, base + 0.25)), 0.5, name=f"outfit_sheer_{key}"), "sheer", base=base, tint=tint)
    top = c.surface(cloth(brief or tint, 0.7, name=f"outfit_brief_{key}"), "cloth")
    line = cloth(mix(tint, "#000000", 0.3), 0.6, name=f"outfit_seam_{key}") if seam else None
    objs, hidden = F.tights(w, sheer, f"tights_{key}", brief=top, seam=line, skip=F.hidden_ids(c.manifest, "shoes"))
    c.add(objs, "copy of the leg's own surface")
    c.hidden += hidden


def shoes_ready(c, kind="leather", roughness=0.25, closed=False):
    """The shoes worn, made ready for the stance: socks off (if they come with any), a heel from the library carried
    back to the flat foot, heel and arch bound to the foot's bone and the toe box to the toes' bone, and the skin
    inside them hidden."""
    w = c.w
    shoes = w.part("shoes")
    kept, gone = F.shoes_only(w, shoes)
    found = F.stand_shoes(w, shoes)
    w.forget(shoes)
    if shoes not in c.edited:
        c.edited.append(shoes)
    # the build's own hidden-skin list is right for a shoe that is as it came; one that lost its socks or was carried
    # back to the flat foot gets its list made again from the shoe as it now is
    if gone or any(side.get("pitch_deg", 0) > 0 for side in found.values()):
        F.reset_hidden(c.manifest, "shoes")
        added = f"{F.hide_under(c.manifest, w, 'shoes', [shoes])} skin vertices hidden inside them (list made again), {F.hide_toes(c.manifest, w, 'shoes', shoes, closed=True) if closed else 0} more for the toes"
    else:
        added = "the build's own hidden-skin list kept"
    c.info["surfaces"]["slot:shoes"] = {"class": kind, "roughness": roughness}
    c.info["shoes"] = {"made_flat": found, "measured": F.shoe_measure(w, shoes)}
    c.notes.append(f"shoes: {gone} sock parts dropped, {kept} kept; carried back to the flat foot {found}; {added}")
    return shoes


def heeled(c, kind="leather", roughness=0.25, straps=None, buckle=None, closed=False):
    """Heels from the library (see shoes_ready); with `straps` an ankle strap each. `closed` True hides the toes too.
    That is only right for a shoe whose toe box really holds them: the library's pumps do not (the toes of the flat
    foot lie over the low toe cap), and with the toes hidden the open end of the foot shows above the cap. So the toes
    stay, in their stockings."""
    w = c.w
    shoes = shoes_ready(c, kind, roughness, closed=closed)
    if straps is not None:
        b = Build("ankle_straps")
        legs = w.shell([w.body], only=LEG, rest=True)
        for side in "lr":
            F.ankle_strap(b, w, side, straps, legs, buckle=buckle)
        c.add(finish_own(b, w), "bone: calf")
    return shoes


# ------------------------------------------------------------------ recipes
def whale(c):
    """小唐 as the whale maid, piece for piece from the reference: frilled headband, ear fins, navy dress with puffed
    sleeves and white cuffs, white collar with a black bow, white apron (bib with buttons, frilled straps, lap panel
    with a frill and a small whale), gold line and white petticoat at the hem, white stockings, navy strap shoes with a
    block heel, whale tail. The hem is above the knee."""
    w = c.w
    s = P.size_of(w)
    navy, white = c.surface(cloth(NAVY), "cloth"), c.surface(cloth(WHITE), "cloth")
    gold = c.surface(M["gold"](), "metal")
    # standing: what is the body's own surface, and the shoes
    shoes = shoes_ready(c, "leather", 0.4)
    b = Build("block_heels")
    F.heels_into(b, w, shoes, c.surface(solid("#1b2a55", 0.45), "leather"), 0.04)
    c.add(finish_own(b, w), "bones: foot")
    white_stockings(c)
    head = P.head_shell(w)
    c.add(P.headband(w, head, white), "bone: head")
    fins = Build("ear_fins")
    for side, yaw in ((1, 84), (-1, -84)):
        place, out = P.on_head(w, head, yaw, 6)
        P.ear_fin_into(fins, move(*(place - out * 0.012)) @ turn(side * 28, "Y"), side, solid(NAVY, 0.7), solid(WHITE, 0.7))
    c.add(P.finish_rigid(fins, w, "head"), "bone: head")
    # seated
    seat = c.seated()
    trunk = P.trunk_shell(w)
    c.add(P.collar(w, trunk, white, bow=solid(BLACK), tails=0.05, name="maid_collar"), "bones: spine_03, neck_01")

    sk = F.Skirt(w, seat, length=0.84, flare=0.08, rows=10, cols=40, under=("top",))
    b = Build("maid_skirt")
    sk.into(b, navy, band=0.032, band_mat=white)
    pts, _, found = sk.ring(sk.rows - 2.3, 0.0025)
    b.tube(pts, 0.002, 4, gold, closed=True, weights=found)
    sk.tier(b, white, sk.rows - 1, 0.04, amp=0.011, lift=-0.004, wave=0.036, flare=0.3)
    # the apron's lap panel: on the skirt, round-cornered, frilled all round, a small whale near the hem
    c0, c1 = sk.col_of(-64), sk.col_of(64)
    r0, r1 = 0.25, sk.rows - 3.2

    def round_corners(u, v):
        k = max(0.0, (v - 0.62) / 0.38) ** 2
        return ((0.5 - u) * 0.42 * k * (c1 - c0), 0.0)

    places, weights = sk.patch(r0, r1, c0, c1, 0.011, 15, 21, round_corners)
    b.sheet(places, white, weights=weights)
    edge = [row[0] for row in places] + places[-1][1:-1] + [row[-1] for row in reversed(places)]
    edge_w = [row[0] for row in weights] + weights[-1][1:-1] + [row[-1] for row in reversed(weights)]
    middle = sum((p for row in places for p in row), Vector()) / (len(places) * len(places[0]))
    normals = []
    for p in edge:
        hit = sk.at(*nearest_on(sk, p))
        normals.append(hit[1])
    aways = []
    for i, p in enumerate(edge):
        t = edge[min(i + 1, len(edge) - 1)] - edge[max(i - 1, 0)]
        a = t.cross(normals[i])
        a = a.normalized() if a.length > 1e-9 else (p - middle).normalized()
        aways.append(a if a.dot(p - middle) > 0 else -a)
    b.ruffle(edge, aways, normals, 0.03, 0.0045, white, wave=0.034, flare=0.12, weights=edge_w, hem=0.0018)
    place, normal, found = sk.at(r1 - 1.3, sk.col_of(20))
    b.begin(bones=found)
    P.whale_mark_into(b, facing(place + normal * 0.0135, normal), 0.05 * s, solid(NAVY, 0.7))
    b.end()
    c.add(finish_own(b, w), "its own weights: trunk, then both thighs across the lap")

    # the apron's bib and straps
    top = P.chest(w) + 0.035 * s
    bb, _ = P.bib(w, trunk, white, top, sk.grid[0][sk.cols // 2].z + 0.01, half_top=0.062, half_low=0.075, buttons=solid("#d9dde6", 0.4))
    P.shoulder_straps(bb, w, trunk, white, top, half=0.062)
    c.add(P.finish_skinned(bb, w, trunk, smooth=2, limit=P.ON_CHEST), "surface under it, arms left out")
    for side in "lr":
        arm = P.limb_shell(w, side)
        c.add(P.sleeve(w, side, arm, [(0.03, 0.052 * s), (0.14, 0.078 * s), (0.32, 0.08 * s), (0.5, 0.06 * s), (0.62, None)], navy, name=f"puff_sleeve_{side}", weights="surface"), "surface under it")
        c.add(P.cuff(w, side, arm, white, frill=0.026), "bone: lowerarm")
    # the tail: out under the backrest, round behind the chair, lying beside it
    tb, pts, found = F.tail(w, seat, solid(NAVY, 0.6, name="outfit_whale_skin"), "whale_tail", radius=0.046, tip_radius=0.017, side=1, sides=10)
    d = (pts[-1] - pts[-2]).normalized()
    x = d.cross(Z).normalized()
    tb.begin(bones=found[-1])
    P.flukes_into(tb, frame(pts[-1] - d * 0.01, x, -d, x.cross(-d).normalized()), 0.24 * s, solid(NAVY, 0.6, name="outfit_whale_skin"), solid(WHITE, 0.7))
    tb.end()
    c.add(finish_own(tb, w), "bone: pelvis (a tail chain when the rig has one)")
    c.info["tail"] = {"points": [[round(v, 4) for v in p] for p in pts], "radius": 0.046}


def redcarpet(c):
    """薇薇安's socialite set: the wine-red halter dress cut above the knee, long black gloves, a line of small diamonds,
    the staff card still on, sheer black stockings with a back seam, black patent pointed heels."""
    w = c.w
    short_dress(c, "dress", 0.075)
    c.info["surfaces"].update({"slot:dress": {"class": "satin", "roughness": 0.5, "env": 0.55}, "slot:gloves": {"class": "satin", "roughness": 0.6, "env": 0.35}})
    heeled(c, "leather", 0.12)
    stockings(c, "black", "#0c0c10", 0.82, seam=True)
    c.seated()
    trunk = P.trunk_shell(w)
    # the V stops at the sternum: an insert of the dress's own colour lies on the skin under it, from there down
    s = P.size_of(w)
    skin = w.shell([w.body], without=ARM)
    wine = c.surface(cloth("#8a1528", 0.5, name="outfit_dress_insert"), "satin")
    insert, _ = P.bib(w, skin, wine, P.chest(w) - 0.045 * s, P.waist(w) - 0.02 * s, half_top=0.085, half_low=0.07, name="v_insert", lift=0.0025)
    c.add(P.finish_skinned(insert, w, skin), "skin under it")
    diamond = c.surface(material("outfit_diamond", "#f4f6fb", 0.08, 1.0), "metal")
    c.add(P.pearls(w, trunk, 0.05, 0.0032, "diamond_necklace", mat=diamond), "surface under it")
    c.add(P.hanging(w, trunk, 0.2, "lanyard", cord=M["lanyard"](), width=0.011, badge=True), "surface under it")


def oldmoney(c):
    """王姐's socialite set: an emerald velvet qipao to the knee (standing collar, slanted front with three knots, gold
    piping round hem and side slit), fur stole, oversized pearls, a big brooch, sheer skin-tone stockings, black
    mid-heel court shoes with a gold bar."""
    w = c.w
    s = P.size_of(w)
    gold = c.surface(M["gold"](), "metal")
    dress, hem, _ = short_dress(c, "dress", 0.0, roll=0.0)
    top = hem + 0.16 * s
    hip = w.joint("thigh_l", rest=True)
    gone = F.slit(dress, (hip.x, hip.y), -28, 6.5, top)
    w.forget(dress)
    if dress not in c.edited:
        c.edited.append(dress)
    c.notes.append(f"dress: side slit at the front of the left thigh, {gone} faces out, top at {top:.3f} m")
    c.info["surfaces"]["slot:dress"] = {"class": "velvet"}
    piping = Build("qipao_piping")
    for loop in F.boundary_loops(dress, lambda p: p.z < top + 0.02):
        pts, wts = F.edge_points(w, dress, loop)
        piping.tube(pts, 0.0034, 5, gold, closed=True, weights=wts)
    c.add(finish_own(piping, w), "copy of the dress's own edge, with its weights")
    shoes = shoes_ready(c, "leather", 0.22)
    stockings(c, "nude", "#a87c5c", 0.3, brief="#8f6a50")
    black = c.surface(solid("#141416", 0.22, name="outfit_court_heel"), "leather", roughness=0.22)
    b = Build("court_heels")
    F.heels_into(b, w, shoes, black, 0.05, length=0.24, width=0.6, taper=0.55)
    for side, (ankle, ahead, across, pts, ball_a) in F.shoe_sides(w, shoes).items():
        front = [p for p in pts if abs(p[0] - ball_a - 0.012) < 0.012]
        if not front:
            continue
        mid = (min(p[1] for p in front) + max(p[1] for p in front)) / 2
        high = max(p[2] for p in front)
        place = ankle + ahead * (ball_a + 0.012) + across * mid
        place.z = high + 0.002
        b.begin(bones={f"ball_{side}": 1.0})
        b.box(frame(place, across, ahead, Z), (0.03, 0.01, 0.004), gold)
        b.end()
    c.add(finish_own(b, w), "bones: foot, ball")
    c.info["shoes"] = "flats with a scripted 5 cm heel: the stance measures it"
    c.seated()
    trunk = P.trunk_shell(w)
    emerald = c.surface(cloth("#0f5c4a", 0.9, name="outfit_qipao_collar"), "velvet")
    c.add(P.collar(w, trunk, emerald, name="qipao_collar", points=False, stand=0.034, drop=0.012), "bones: spine_03, neck_01")
    knots = Build("qipao_knots")
    line = []
    for k in range(7):
        t = k / 6
        hit = trunk.front(-0.085 * s * t, P.neck_base(w) - 0.03 * s - (P.neck_base(w) - P.chest(w) - 0.01 * s) * t, 0.004)
        if hit:
            line.append(hit[0])
    if len(line) > 2:
        knots.tube(line, 0.0026, 5, gold)
        for k in (0, len(line) // 2, len(line) - 1):
            knots.begin(line[k])
            knots.ball(Matrix.Translation(line[k] + Vector((0, -0.004, 0))), 0.007, gold, 8, 5)
            knots.end()
    c.add(P.finish_skinned(knots, w, trunk, smooth=1, limit=P.ON_CHEST), "surface under it, arms left out")
    under = P.trunk_shell(w)
    c.add(P.stole(w, under, c.surface(M["fur_cream"](), "fur")), "surface under it, arms limited")
    c.add(P.pearls(w, under, 0.1, 0.0105, "pearls_oversized", mat=c.surface(M["pearl"](), "satin", roughness=0.2)), "surface under it")
    b = Build("brooch")
    place, out = under.front(0.085 * s, P.chest(w) + 0.02, 0.008)
    b.begin(place)
    P.brooch_into(b, facing(place, out), 1.5)
    b.end()
    c.add(P.finish_skinned(b, w, under), "surface under it (anchored)")


def gallery(c):
    """可可's socialite set: the emerald satin halter dress cut above the knee, gold hoops, a fine gold chain, a gold
    bangle, sheer black stockings, gold heels with an ankle strap."""
    w = c.w
    gold = c.surface(M["gold"](), "metal")
    short_dress(c, "dress", 0.08)
    c.info["surfaces"]["slot:dress"] = {"class": "satin", "roughness": 0.5, "env": 0.55}
    heeled(c, "metal", 0.3, straps=gold, buckle=gold)
    stockings(c, "black", "#0c0c10", 0.82)
    head = P.head_shell(w)
    b = Build("gold_hoops")
    for side in (1, -1):
        P.earring(b, w, head, side, gold, "hoop", 0.021)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    c.seated()
    trunk = P.trunk_shell(w)
    c.add(P.chain(w, trunk, 0.09, 0.0026, "gold_necklace"), "surface under it")
    c.add(P.bracelet(w, "r", P.limb_shell(w, "r"), gold, radius=0.004), "bone: lowerarm")


def firstparty(c):
    """小唐's socialite set: the little black dress to just above the knee, two strands of pearls, short white gloves,
    smoke-grey sheer stockings, black heels with an ankle strap."""
    w = c.w
    short_dress(c, "dress", 0.03)
    c.info["surfaces"].update({"slot:dress": {"class": "velvet"}, "slot:gloves": {"class": "satin", "roughness": 0.5, "env": 0.45}})
    black = c.surface(solid("#141416", 0.25, name="outfit_strap_black"), "leather")
    heeled(c, "leather", 0.2, straps=black, buckle=c.surface(M["gold"](), "metal"))
    stockings(c, "smoke", "#3a3c44", 0.74)
    c.seated()
    trunk = P.trunk_shell(w)
    pearl = c.surface(M["pearl"](), "satin", roughness=0.2)
    c.add(P.pearls(w, trunk, 0.05, 0.0045, "pearls_short", mat=pearl), "surface under it")
    c.add(P.pearls(w, trunk, 0.09, 0.0045, "pearls_long", mat=pearl), "surface under it")


def white_stockings(c):
    """Opaque white tights, as the cosplay pictures have them."""
    stocking = c.surface(cloth(WHITE, 0.6, name="outfit_stocking_white"), "cloth")
    objs, hidden = F.tights(c.w, stocking, "white_tights", skip=F.hidden_ids(c.manifest, "shoes"))
    c.add(objs, "copy of the leg's own surface")
    c.hidden += hidden


def with_skirt(c, skirt_obj):
    """The trunk as it is with a scripted skirt on: for pieces that lie over the skirt's waist."""
    w = c.w
    return w.shell([w.body] + w.worn("top", "bottom", "dress") + [skirt_obj], without=FOREARM)


def dragon(c):
    """王姐 as the white dragon, piece for piece from the reference: ridged white horns, an all-white high-necked
    sleeveless dress (the skirt cut above the knee, a ruffle at its hem), soft ruffled cape layers over the shoulders,
    detached sleeves flaring to a ruffle at the wrist, tassel cords at the waist, plain flowers of our own where the
    reference has round knots, white stockings, white heels with a flower at the ankle, a white tail. No wings."""
    w = c.w
    s = P.size_of(w)
    white = c.surface(cloth("#f6f4f8"), "satin", roughness=0.5)
    pale = c.surface(solid("#f6f4f8", 0.5, name="outfit_dragon_white"), "satin", roughness=0.45)
    # opaque white stockings: with the toes hidden the open end of the foot shows only the stocking's white inside
    heeled(c, "leather", 0.3, straps=pale, buckle=pale, closed=True)
    white_stockings(c)
    flowers = Build("ankle_flowers")
    for side in "lr":
        ankle = w.joint(f"foot_{side}", rest=True)
        out = Vector((1 if side == "l" else -1, 0, 0))
        hit = w.shell([w.body], only=LEG, side=side, rest=True).cast(ankle + out * 0.2 + Z * 0.04, ankle + Z * 0.04, 0.4)
        if hit:
            flowers.begin(bones={f"calf_{side}": 1.0})
            P.rosette_into(flowers, facing(hit[0] + hit[1] * 0.006, hit[1], Y), 0.016 * s)
            flowers.end()
    c.add(finish_own(flowers, w), "bone: calf")
    head = P.head_shell(w)
    horns = Build("dragon_horns")
    for side, yaw in ((1, 50), (-1, -50)):
        place, out = P.on_head(w, head, yaw, 50)
        P.horn_into(horns, move(*(place - out * 0.014)), side)
    c.add(P.finish_rigid(horns, w, "head"), "bone: head")
    seat = c.seated()
    trunk = P.trunk_shell(w)
    sk = F.Skirt(w, seat, length=0.8, flare=0.035, rows=9, cols=40, under=("top",))
    b = Build("dragon_skirt")
    sk.into(b, white, band=0.02)
    sk.tier(b, white, sk.rows - 1, 0.04, amp=0.01, lift=-0.003, wave=0.034, flare=0.25)
    for row, angle in ((2.2, 38), (4.6, -30)):
        place, normal, found = sk.at(row, sk.col_of(angle))
        b.begin(bones=found)
        P.rosette_into(b, facing(place + normal * 0.005, normal), 0.027 * s)
        b.end()
    skirt = finish_own(b, w)
    c.add(skirt, "its own weights: trunk, then both thighs across the lap")
    over = with_skirt(c, skirt)
    c.add(P.waist_cord(w, over, pale, z=P.waist(w) - 0.01 * s, tassels=2, skirt=sk, angle=-34, name="tassel_cords"), "surface under it; tassels on the skirt's weights")
    c.add(P.cape_layers(w, trunk, white), "surface under it, arms limited")
    marks = Build("chest_flower")
    hit = trunk.front(0.0, P.chest(w) + 0.05 * s, 0.006)
    if hit:
        marks.begin(hit[0])
        P.rosette_into(marks, facing(hit[0], hit[1]), 0.026 * s)
        marks.end()
    c.add(P.finish_skinned(marks, w, trunk), "surface under it (anchored)")
    for side in "lr":
        arm = P.limb_shell(w, side)
        c.add(P.sleeve(w, side, arm, [(0.55, None), (0.8, None), (1.0, None), (1.3, 0.04 * s), (1.65, 0.055 * s), (1.98, 0.068 * s)], white, name=f"dragon_sleeve_{side}", lift=0.007, top_band=pale, frill=white, frill_width=0.028), "bones: upperarm, lowerarm by place along the arm")
    tb, pts, found = F.tail(w, seat, pale, "dragon_tail", radius=0.05, tip_radius=0.015, side=-1, sides=10, out=0.4, forward=0.42, drop=0.24, curl=0.06, count=20)
    for i in range(2, len(pts) - 2, 2):  # a ridge of small spines along the top
        d = (pts[i + 1] - pts[i - 1]).normalized()
        side_v = d.cross(Z)
        up = side_v.cross(d).normalized() if side_v.length > 1e-4 else Z.copy()
        r = 0.05 + (0.015 - 0.05) * (i / (len(pts) - 1)) ** 1.15
        tb.begin(bones=found[i])
        tb.cone(frame(pts[i] + up * (r + 0.012), d, up.cross(d).normalized(), up), r * 0.34, 0.001, 0.03, 6, pale)
        tb.end()
    c.add(finish_own(tb, w), "bone: pelvis (a tail chain when the rig has one)")
    c.info["tail"] = {"points": [[round(v, 4) for v in p] for p in pts], "radius": 0.05}


def cat(c):
    """薇薇安 as the twin-star cat, piece for piece from the reference: cat ears, two plain four-point stars in the hair,
    a navy-violet cropped top with a white collar, detached bell sleeves (navy outside, violet inside, a white band at
    the top, wrist length, flaring from the elbow), a short navy skirt over two white ruffle layers with a fine gold
    chain, a strap round the left thigh, white leg warmers, blue-violet platform heels, a cat tail. Bare midriff and
    thighs as drawn; white shorts under the skirt."""
    w = c.w
    s = P.size_of(w)
    navy, violet, white = c.surface(cloth("#2c2a6b"), "cloth"), c.surface(cloth("#8e6fe0"), "satin", roughness=0.5), c.surface(cloth(WHITE), "cloth")
    gold = c.surface(M["gold"](), "metal")
    top = w.part("top")
    line = P.waist(w, rest=True) + 0.055 * s
    loops = F.cut_below(top, line)
    F.roll_edges(top, loops, 0.0028)
    w.forget(top)
    cleared = F.unhide_below(c.manifest, w, "top", line)
    show_skin_below(w, line)
    c.edited.append(top)
    c.notes.append(f"top: cropped at {line:.3f} m, {cleared} skin vertices shown again")
    c.add(F.tight_shorts(w, white, "under_shorts", low=0.13), "copy of the body's own surface")
    shoes = shoes_ready(c, "leather", 0.4)
    sole = c.surface(solid("#4a3fc0", 0.3, name="outfit_platform"), "leather", roughness=0.3)
    b = Build("platform_heels")
    F.heels_into(b, w, shoes, sole, 0.055, platform=0.03, length=0.3, width=0.85, taper=0.8)
    c.add(finish_own(b, w), "bones: foot, ball")
    head = P.head_shell(w)
    b = Build("cat_ears_and_clips")
    for side, yaw in ((1, 36), (-1, -36)):
        place, out = P.on_head(w, head, yaw, 58)
        P.cat_ear_into(b, move(*(place - out * 0.012)) @ turn(-side * 16, "Y"), side, solid("#4a6fe0", 0.8), solid("#f3a6c8", 0.8))
    for yaw, pitch, size in ((-58, 30, 0.03), (62, 22, 0.022)):
        place, out = P.on_head(w, head, yaw, pitch)
        P.sparkle_into(b, facing(place + out * 0.005, out), size)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    seat = c.seated()
    trunk = P.trunk_shell(w)
    c.add(P.collar(w, trunk, white, name="cat_collar", width=0.026), "bones: spine_03, neck_01")
    sk = F.Skirt(w, seat, top=P.waist(w, rest=True) - 0.045 * s, length=0.5, flare=0.1, rows=8, cols=40, under=())
    b = Build("cat_skirt")
    sk.into(b, navy, row1=sk.rows - 3, band=0.022, band_mat=navy)
    sk.tier(b, white, sk.rows - 3.4, 0.045, amp=0.011, lift=-0.004, wave=0.034, flare=0.2)
    sk.tier(b, white, sk.rows - 2.0, 0.045, amp=0.011, lift=-0.006, wave=0.034, flare=0.25, phase=1.6)
    pts, _, found = sk.ring(1.4, 0.004)
    b.tube(pts, 0.0026, 4, gold, closed=True, weights=found, smooth=False, twist=math.pi / 5)
    c.add(finish_own(b, w), "its own weights: trunk, then both thighs across the lap")
    for side in "lr":
        arm = P.limb_shell(w, side)
        profile = [(0.45, None), (0.75, None), (1.0, None), (1.3, 0.05 * s), (1.65, 0.07 * s), (1.98, 0.09 * s)]
        c.add(P.sleeve(w, side, arm, profile, navy, name=f"bell_sleeve_{side}", inner=violet, top_band=white, band_radius=0.007, sag=lambda t: 0.035 * s * max(0.0, t - 1.2) ** 2), "bones: upperarm, lowerarm by place along the arm")
        leg = P.limb_shell(w, side, "leg")
        c.add(P.sleeve(w, side, leg, [(1.38, None), (1.5, None), (1.66, None), (1.82, None), (1.95, None)], white, name=f"leg_warmer_{side}", lift=0.013 * s, kind="leg", hem=0.004, top_band=white, band_radius=0.005), "bone: calf")
    c.add(P.limb_band(w, "l", P.limb_shell(w, "l", "leg"), 0.5, c.surface(solid(BLACK, 0.4), "leather"), width=0.014, name="thigh_strap"), "bone: thigh")
    tail_blue = c.surface(solid("#4a6fe0", 0.8, name="outfit_cat_fur_blue"), "fur")
    tail_violet = c.surface(solid("#a37be8", 0.8, name="outfit_cat_fur_violet"), "fur")
    tb, pts, found = F.tail(w, seat, tail_blue, "cat_tail", radius=0.024, tip_radius=0.016, side=-1, sides=8, tip_mat=tail_violet, out=0.34, forward=0.3, drop=0.16, curl=0.2, count=18)
    tb.begin(bones=found[-1])
    tb.ball(Matrix.Translation(pts[-1]), 0.016, tail_violet, 8, 5)
    tb.end()
    c.add(finish_own(tb, w), "bone: pelvis (a tail chain when the rig has one)")
    c.info["tail"] = {"points": [[round(v, 4) for v in p] for p in pts], "radius": 0.024}


def scholar(c):
    """可可 as the orange scholar, piece for piece from the reference: a many-petalled orange flower with black ribbons
    in the hair, an ivory blouse with puffed sleeves and ruffled cuffs, an ivory capelet edged in orange, a black neck
    ribbon tied in a bow, a black corset belt laced in front with two orange tassels, an ivory skirt cut above the
    knee with an orange panel at the left front, a ruffle at the hem and a black layer under it, white gloves, white
    stockings, white lace-up heeled boots, and the thick book at the hip."""
    w = c.w
    s = P.size_of(w)
    ivory, orange, black = c.surface(cloth(IVORY), "cloth"), c.surface(cloth(ORANGE), "satin", roughness=0.5), c.surface(cloth(BLACK), "cloth")
    orange_solid = c.surface(solid(ORANGE, 0.7), "cloth")
    heeled(c, "leather", 0.35)  # the ankle boots are peep-toed: the toes show, in their stockings
    white_stockings(c)
    head = P.head_shell(w)
    b = Build("flower_ornament")
    place, out = P.on_head(w, head, -80, 34)
    P.flower_into(b, facing(place + out * 0.02, out), radius=0.056, ribbon=0.08)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")
    seat = c.seated()
    trunk = P.trunk_shell(w)
    sk = F.Skirt(w, seat, top=P.waist(w, rest=True) - 0.02 * s, length=0.82, flare=0.075, rows=10, cols=40, under=("top",))
    b = Build("scholar_skirt")
    sk.into(b, ivory, band=0.0)
    sk.tier(b, black, sk.rows - 1, 0.055, amp=0.007, lift=-0.008, wave=0.04, flare=0.2)
    sk.tier(b, ivory, sk.rows - 1, 0.035, amp=0.011, lift=-0.003, wave=0.034, flare=0.3, phase=1.1)
    places, weights = sk.patch(0.9, sk.rows - 1.4, sk.col_of(10), sk.col_of(56), 0.01, 11, 11)
    b.sheet(places, orange, weights=weights)
    edge = [row[0] for row in places] + places[-1][1:-1] + [row[-1] for row in reversed(places)] + list(reversed(places[0]))[1:-1]
    edge_w = [row[0] for row in weights] + weights[-1][1:-1] + [row[-1] for row in reversed(weights)] + list(reversed(weights[0]))[1:-1]
    b.tube(edge, 0.0026, 5, orange, closed=True, weights=edge_w)
    skirt = finish_own(b, w)
    c.add(skirt, "its own weights: trunk, then both thighs across the lap")
    over = with_skirt(c, skirt)
    c.add(P.wrap(w, over, P.waist(w) + 0.085 * s, P.waist(w) - 0.05 * s, black, name="corset", lacing=orange_solid), "surface under it")
    c.add(P.waist_cord(w, over, orange_solid, z=P.waist(w) - 0.035 * s, tassels=2, skirt=sk, angle=-30, name="tassel_cord"), "surface under it; tassels on the skirt's weights")
    c.add(P.capelet(w, trunk, ivory, drop=0.17, spread=(0.19, 0.1), edge=orange_solid, name="capelet"), "surface under it, arms limited")
    c.add(P.collar(w, trunk, black, bow=solid(BLACK), tails=0.07, name="neck_ribbon", points=False, drop=0.012, width=0.018), "bones: spine_03, neck_01")
    for side in "lr":
        arm = P.limb_shell(w, side)
        c.add(P.sleeve(w, side, arm, [(0.03, 0.05 * s), (0.14, 0.076 * s), (0.32, 0.08 * s), (0.5, 0.06 * s), (0.62, None)], ivory, name=f"puff_sleeve_{side}", weights="surface"), "surface under it")
        c.add(P.cuff(w, side, arm, ivory, frill=0.026), "bone: lowerarm")
    # the book: standing on the seat beside the left hip, on a strap from the belt
    hip = w.joint("thigh_l")
    side_hit = over.cast(hip + X * 0.4 + Z * 0.02, hip + Z * 0.02, 0.6)
    if side_hit:
        bk = Build("book_at_hip")
        size = (0.105 * s, 0.145 * s, 0.028 * s)
        centre = side_hit[0] + X * (size[2] / 2 + 0.006)
        centre.z = max(seat.top + size[1] / 2 + 0.004, centre.z - 0.02)
        bk.begin(bones={"pelvis": 1.0})
        P.book_into(bk, Matrix.Translation(centre) @ turn(90, "Y") @ turn(90, "Z"), size)
        bk.end()
        high = over.cast(hip + X * 0.4 + Z * 0.14, hip + Z * 0.14, 0.6)
        if high:
            start = bk.mark()
            bk.tube([high[0] + high[1] * 0.004, centre + Z * (size[1] / 2 - 0.01) - X * 0.004], 0.0035, 5, c.surface(M["strap"](), "leather"))
            bk.weigh(start, {"pelvis": 1.0})
        c.add(finish_own(bk, w), "bone: pelvis")


# ------------------------------------------------------------------ the men's sets and the caveman line
HIDE_DARK = "#5b4632"


def classes(c, **slots):
    """Surface class per garment slot."""
    for slot, kind in slots.items():
        c.info["surfaces"][f"slot:{slot}"] = kind if isinstance(kind, dict) else {"class": kind}


def watch(c, side="l"):
    """A gold watch on a wrist, carried by the forearm's bone alone."""
    w = c.w
    here, along = P.limb_at(P.limb_points(w, side, "arm"), 1.88)
    ring = P.limb_ring(P.limb_shell(w, side), here, along, 16, None, 0.0015)
    u, v = P.limb_frame(along)
    up = -v if v.z < 0 else v
    across = up.cross(along).normalized()
    rx = max(abs((p - here).dot(across)) for p in ring)
    rz = max(abs((p - here).dot(up)) for p in ring)
    b = Build(f"gold_watch_{side}")
    b.begin(bones={f"lowerarm_{side}": 1.0})
    P.watch_into(b, frame(here, along, across, up), (rx, rz))
    b.end()
    c.surface(M["gold"](), "metal")
    c.add(finish_own(b, w), "bone: lowerarm")


def edge_roll(c, obj, mat, name, radius=0.011, where=None, sides=6):
    """A roll (fur) along a garment's open edges, carried by the garment's own weights there. Standing."""
    b = Build(name)
    made = 0
    for loop in F.boundary_loops(obj, where):
        pts, wts = F.edge_points(c.w, obj, loop)
        if len(pts) < 8:
            continue
        b.tube(pts, radius, sides, mat, closed=True, weights=wts, uv_scale=(2.0, 8.0))
        made += 1
    if made:
        c.add(finish_own(b, c.w), "copy of the garment's own edge, with its weights")
    return made


def hair_bone(c, yaw, pitch, length=0.09, tilt=25, name="hair_bone"):
    """A bone stuck in the hair. Standing."""
    w = c.w
    place, out = P.on_head(w, P.head_shell(w), yaw, pitch)
    b = Build(name)
    bone_into(b, facing(place + out * 0.008, out) @ turn(tilt, "Y"), length, length * 0.065)
    c.add(P.finish_rigid(b, w, "head"), "bone: head")


def under_shorts(c, colour=HIDE_DARK):
    """Nothing bare under a short hem: an opaque layer on the hips and the top of the thighs. Standing."""
    mat = c.surface(cloth(colour, 0.85, name="outfit_under_shorts"), "cloth")
    c.add(F.tight_shorts(c.w, mat), "copy of the body's own surface")


def teeth(c, trunk, count=5, drop=0.1):
    c.add(P.hanging(c.w, trunk, drop, "tooth_necklace", cord=M["strap"](), teeth=count), "surface under it, arms left out")


def plain(c):
    """Garments from the library only: nothing scripted."""
    classes(c, shoes={"class": "leather", "roughness": 0.4})


def outram(c):
    """强哥 as Out-RAM-an: his jumper and khakis, a strap of small memory modules from the left shoulder to the right
    hip, the lit memory module on the chest (the light is `outfit_light`), more modules in the back pockets."""
    w = c.w
    classes(c, shoes={"class": "leather", "roughness": 0.4})
    for key in ("gold", "steel"):
        c.surface(M[key](), "metal")
    c.seated()
    trunk = P.trunk_shell(w)
    strap = P.bandolier(w, trunk, 7)
    c.add(strap, "surface under it")
    over = w.shell([w.body] + w.worn("top", "bottom") + (strap if isinstance(strap, (list, tuple)) else [strap]), without=FOREARM)
    c.add(P.chest_light(w, over), "bone: spine_03")
    c.add(P.pocket_sticks(w, trunk, 2), "surface under it")


def biker(c):
    """老周's black leather jacket: the black jumper as its body, a wide collar, a slanted zip, a belt with a buckle."""
    w = c.w
    s = P.size_of(w)
    classes(c, top={"class": "leather", "roughness": 0.38}, shoes={"class": "leather", "roughness": 0.3})
    leather = c.surface(solid("#141416", 0.38, name="outfit_biker_leather"), "leather", roughness=0.38)
    steel = c.surface(M["steel"](), "metal")
    c.seated()
    trunk = P.trunk_shell(w)
    c.add(P.collar(w, trunk, leather, width=0.05, drop=0.055, name="biker_collar"), "bones: spine_03, neck_01")
    b = Build("biker_zip")
    top_z, low_z = P.neck_base(w) - 0.05 * s, P.waist(w) + 0.01 * s
    line = []
    for k in range(9):
        t = k / 8
        hit = trunk.front((0.045 - 0.075 * t) * s, top_z + (low_z - top_z) * t, 0.004)
        if hit:
            line.append(hit[0])
    if len(line) > 2:
        b.tube(line, 0.003, 5, steel)
    hit = trunk.front(0.0, P.waist(w) - 0.022 * s, 0.011)
    if hit:
        b.begin(hit[0])
        b.box(facing(hit[0], hit[1]), (0.045, 0.006, 0.034), steel)
        b.end()
    c.add(P.finish_skinned(b, w, trunk, smooth=1, limit=P.ON_CHEST), "surface under it, arms left out")
    c.add(P.wrap(w, trunk, P.waist(w) - 0.004 * s, P.waist(w) - 0.04 * s, leather, rows=2, name="biker_belt", lift=0.007), "surface under it")


def cellar(c):
    """老周's socialite set: the wine velvet smoking jacket, the red tie tied loose as a cravat, a gold watch."""
    w = c.w
    classes(c, top="velvet", shoes={"class": "leather", "roughness": 0.3})
    c.seated()
    trunk = P.trunk_shell(w)
    red = c.surface(cloth("#b3261e", 0.45, name="outfit_tie_red"), "satin")
    c.add(P.neck_tie(w, trunk, red, length=0.14, width=0.09, name="cravat", loose=True), "surface under it")
    watch(c, "l")


def ipo(c):
    """阿杰's socialite set: the midnight velvet dinner suit, a bow tie left undone round the neck, the staff card
    still on, a gold watch, white trainers."""
    w = c.w
    classes(c, top="velvet", shoes={"class": "cloth"})
    c.seated()
    trunk = P.trunk_shell(w)
    black = c.surface(cloth("#141416", 0.4, name="outfit_bow_black"), "satin")
    c.add(P.loose_bow_tie(w, trunk, black), "surface under it")
    c.add(P.hanging(w, trunk, 0.22, "lanyard", cord=M["lanyard"](), width=0.011, badge=True), "surface under it")
    watch(c, "l")


def client_pays(c):
    """托尼's socialite set: the white dinner jacket, a green velvet pocket square, a gold watch."""
    w = c.w
    s = P.size_of(w)
    classes(c, top="cloth", shoes={"class": "leather", "roughness": 0.3})
    c.seated()
    trunk = P.trunk_shell(w)
    green = c.surface(cloth("#12503c", 0.9, name="outfit_velvet_green"), "velvet")
    hit = trunk.front(0.085 * s, P.chest(w) + 0.012 * s, 0.003)
    if hit:
        b = Build("pocket_square")
        b.begin(hit[0])
        b.box(facing(hit[0], hit[1]), (0.05, 0.005, 0.02), green)
        b.end()
        c.add(P.finish_skinned(b, w, trunk, limit=P.ON_CHEST), "surface under it (anchored)")
    watch(c, "l")


def windfall(c):
    """强哥's socialite set: the gold satin pyjamas, a big gold chain, a gold watch."""
    w = c.w
    classes(c, top={"class": "satin", "roughness": 0.5, "env": 0.55}, shoes={"class": "leather", "roughness": 0.3})
    c.seated()
    trunk = P.trunk_shell(w)
    c.surface(M["gold"](), "metal")
    c.add(P.chain(w, trunk, 0.17, 0.0065, "gold_chain_big"), "surface under it, arms left out")
    watch(c, "l")


def cave_shareholder(c):
    """老周's caveman set: the one-shoulder hide tunic with fur along its edges, the red tie on a bare neck, a tooth necklace."""
    w = c.w
    fur = c.surface(M["fur_brown"](), "fur")
    edge_roll(c, w.part("top"), fur, "fur_edges")
    under_shorts(c)
    c.seated()
    trunk = P.trunk_shell(w)
    red = c.surface(cloth("#b3261e", 0.5, name="outfit_tie_red"), "cloth")
    c.add(P.neck_tie(w, trunk, red, name="red_tie"), "surface under it")
    teeth(c, trunk, 5, 0.12)


def cave_hr(c):
    """薇薇安's caveman set: the two-strap spotted hide dress cut above the knee, fur along neckline and hem, the staff
    card on a leather cord, a bone pin in the hair, bare legs and feet."""
    w = c.w
    dress, _, _ = short_dress(c, "dress", 0.09)
    fur = c.surface(M["fur_brown"](), "fur")
    edge_roll(c, dress, fur, "fur_edges")
    under_shorts(c)
    hair_bone(c, 70, 35)
    c.seated()
    trunk = P.trunk_shell(w)
    c.add(P.hanging(w, trunk, 0.2, "lanyard_hide", cord=M["strap"](), width=0.008, badge=True), "surface under it")


def cave_handmade(c):
    """阿杰's caveman set: hide tee, ragged trousers, a fur vest open at the front, a tooth necklace."""
    w = c.w
    s = P.size_of(w)
    c.seated()
    trunk = P.trunk_shell(w)
    fur = c.surface(M["fur_brown"](), "fur")
    top = P.chest(w) + 0.075 * s
    c.add(P.wrap(w, trunk, top, P.waist(w) - 0.03 * s, fur, rows=6, gap=0.9, name="fur_vest", lift=0.012, trim=fur, trim_radius=0.011), "surface under it")
    b = Build("fur_vest_straps")
    P.shoulder_straps(b, w, trunk, fur, top, half=0.095, width=0.06, lift=0.012, ruffle=0.0)
    c.add(P.finish_skinned(b, w, trunk, smooth=2, limit=P.ON_CHEST), "surface under it, arms left out")
    teeth(c, trunk, 5, 0.1)


def cave_matriarch(c):
    """王姐's caveman set: the leopard long-sleeved dress above the knee, a wide hide belt over the cut-outs at the
    sides, a tooth necklace, a bone through the bun, bare legs and feet."""
    w = c.w
    s = P.size_of(w)
    short_dress(c, "dress", 0.04)
    under_shorts(c)
    hair_bone(c, 180, 35, 0.14, 0)
    c.seated()
    trunk = P.trunk_shell(w)
    hide = c.surface(M["hide"](), "leather", roughness=0.8)
    c.add(P.wrap(w, trunk, P.waist(w) + 0.06 * s, P.waist(w) - 0.05 * s, hide, rows=5, name="hide_belt", lift=0.008), "surface under it")
    teeth(c, trunk, 7, 0.11)


def cave_intern(c):
    """小唐's caveman set: hide tee, a short spotted cape with a fur collar, a short hide skirt with fur at the hem,
    a small bone in the hair, bare legs and feet."""
    w = c.w
    under_shorts(c)
    hair_bone(c, -75, 30, 0.06)
    seat = c.seated()
    trunk = P.trunk_shell(w)
    fur = c.surface(M["fur_brown"](), "fur")
    spotted = c.surface(M["hide_spotted"](), "cloth")
    sk = F.Skirt(w, seat, length=0.8, flare=0.06, rows=9, cols=36, under=("top",))
    b = Build("hide_skirt")
    sk.into(b, spotted, band=0.03, band_mat=M["strap"]())
    pts, _, found = sk.ring(sk.rows - 1, 0.004)
    b.tube(pts, 0.011, 6, fur, closed=True, weights=found)
    c.add(finish_own(b, w), "own weights: trunk to both thighs")
    c.add(P.capelet(w, trunk, spotted, drop=0.17, spread=(0.2, 0.1), collar_mat=fur, name="hide_capelet"), "surface under it, arms limited")


def cave_method(c):
    """托尼's caveman set: the belted hide tunic, hide trousers, fur boots, a bone worn as a bow tie."""
    w = c.w
    s = P.size_of(w)
    classes(c, shoes="fur")
    c.seated()
    trunk = P.trunk_shell(w)
    hit = trunk.front(0.0, P.neck_base(w) - 0.035 * s, 0.01)
    if hit:
        b = Build("bone_bow_tie")
        b.begin(hit[0])
        bone_into(b, facing(hit[0], hit[1]), 0.11, 0.008)
        b.end()
        c.add(P.finish_skinned(b, w, trunk, limit=P.ON_CHEST), "surface under it (anchored)")


def cave_draft(c):
    """可可's caveman set: the sleeveless zebra dress cut above the knee, a bone paint brush in the hair, bare legs and feet."""
    short_dress(c, "dress", 0.08)
    under_shorts(c)
    hair_bone(c, 60, 40, 0.12)


def nearest_on(sk, point):
    """Row and column of the skirt's surface point nearest to a place (coarse search, then refined)."""
    best = None
    for r in range(len(sk.grid)):
        for col in range(sk.cols):
            d = (sk.grid[r][col] - point).length_squared
            if best is None or d < best[0]:
                best = (d, r, col)
    _, r, col = best
    step = 0.5
    r, col = float(r), float(col)
    for _ in range(4):
        cands = [(r + dr * step, col + dc * step) for dr in (-1, 0, 1) for dc in (-1, 0, 1)]
        r, col = min(cands, key=lambda rc: (sk.at(rc[0], rc[1])[0] - point).length_squared)
        step /= 2
    return r, col


RECIPES = {f.__name__: f for f in (whale, dragon, cat, scholar, redcarpet, oldmoney, gallery, firstparty, plain, outram, biker, cellar, ipo, client_pays, windfall,
                                    cave_shareholder, cave_hr, cave_handmade, cave_matriarch, cave_intern, cave_method, cave_draft)}
for more in (cos4, stone, suits, gala, cave, rich, usual):
    more.T = sys.modules[__name__]
    RECIPES.update(more.RECIPES)


# ------------------------------------------------------------------ run
def box(name, centre, half, colour):
    mesh = bpy.data.meshes.new(name)
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation(centre) @ scale3(half[0] * 2, half[1] * 2, half[2] * 2))
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material("stage_" + colour[1:], colour, 0.7))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def stage_room(seat):
    """The chair and the floor, plainly, so that the renders show where the seat and the backrest are."""
    made = [box("Cushion", Vector((0, (seat.front + seat.back) / 2, seat.top - 0.035)), (seat.x, (seat.back - seat.front) / 2, 0.035), "#2b2e35"),
            box("Backrest", Vector((0, seat.backrest_y, (seat.top + seat.gap + seat.backrest_top) / 2)), (seat.backrest_half, 0.013, (seat.backrest_top - seat.top - seat.gap) / 2), "#2b2e35"),
            box("Floor", Vector((0, -0.4, -0.01)), (2.0, 2.0, 0.01), "#3c3f46")]
    for sx in (-1, 1):
        made.append(box("Rail", Vector((sx * (seat.gap_half + 0.014), seat.backrest_y - 0.018, seat.top + seat.gap / 2)), (0.014, 0.02, seat.gap / 2 + 0.07), "#2b2e35"))
    return made


def main():
    c = Outfit()
    w = c.w
    names = opt["--recipe"].split("+")
    for name in names:
        c.standing()
        RECIPES[name](c)
    c.standing()
    seat = c.seat or F.Seat(w, c.poses.seat(2), ROOM if os.path.exists(ROOM) else None)

    # every piece through every pose the game dumped, for the seat across the table and the player's own
    poses = {}
    for seat_no in (2, 0):
        for pose in c.poses.names(seat_no):
            poses[f"{pose}@{seat_no}"] = c.poses.skins(pose, seat_no)
    report = {"recipe": names, "legs": c.info["legs"], "surfaces": c.info["surfaces"], "notes": c.notes, "pieces": [], "tail": c.info.get("tail")}
    failing = 0
    for obj, attach in c.items:
        checks = F.check_piece(w, obj, poses, c.design, seat)
        worst = max(checks.values(), key=lambda e: e["worst_stretch"])
        own_skin = attach.startswith("copy of")  # the body's own surface: the client presses it onto the cushion itself
        bad = {name: e for name, e in checks.items() if e["long_edges"] or (e.get("in_cushion", 0) > 0 and not own_skin) or e.get("under_floor", 0) > 0}
        entry = {"name": obj.name, "attach": attach, "triangles": triangles(obj), "materials": [m.name for m in obj.data.materials],
                 "worst_stretch": worst["worst_stretch"], "failing_poses": bad}
        failing += len(bad)
        report["pieces"].append(entry)
        if any(e["long_edges"] for e in bad.values()):
            print("LONG", obj.name, F.long_places(w, obj, poses, c.design))
        print("PIECE", obj.name, triangles(obj), "tris, worst stretch", worst["worst_stretch"], "failing poses", {k: v for k, v in bad.items()})
    report["failing_pose_checks"] = failing

    if c.bake and c.items:
        import time

        import kit

        begun = time.time()
        kit.bake(w, [obj for obj, _ in c.items], c.design, [obj for name, obj in w.meshes.items() if name not in ("Eyes", "Eyebrows", "Eyelashes", "Teeth", "Tongue")], strength=float(c.bake), pale=c.pale)
        print("BAKED", round(time.time() - begun, 1), "s")

    # renders in the game's seated pose
    if opt.get("--render", "1") != "0":
        os.makedirs(SHOTS, exist_ok=True)
        apply_skins(w.rig, c.design)
        stage_room(seat)
        shots.studio()
        cam = shots.camera("TryCam")
        eyes = c.poses.seat(2)["eyes"]
        own = eyes[2]
        look = Vector((0, -0.12, 0.86))
        views = [("across", eyes[0], look, 32), ("left", eyes[1], look, 32), ("right", eyes[3], look, 32),
                 ("down", own + Vector((0, 0.02, 0.03)), Vector((0, -0.38, 0.45)), 20),
                 ("back", Vector((0.9, 1.1, 0.75)), Vector((0, 0.15, 0.55)), 40), ("low", Vector((-0.75, -1.25, 0.5)), Vector((0, -0.1, 0.5)), 40)]
        for label, eye, target, lens in views:
            direction = Vector(eye) - Vector(target)
            shots.aim(cam, target, direction, direction.length, lens)
            cam.data.clip_start = 0.13 if label == "down" else 0.01
            shots.render(os.path.join(SHOTS, f"{names[0]}_{label}.png"), (560, 560), 20)
        apply_skins(w.rig, {})

    manifest = c.manifest
    for obj in c.edited:  # the game wants the garment's own material and the colours
        part = c.part_of(obj)
        shots.export_glb(os.path.join(BUILD, part["file"]), [obj], w.rig)
        part["bytes"] = os.path.getsize(os.path.join(BUILD, part["file"]))
        report.setdefault("edited", []).append(part["file"])
    manifest["parts"] = [part for part in manifest["parts"] if part["slot"] != "props"]
    if c.items:
        bpy.ops.object.select_all(action="DESELECT")
        objs = [obj for obj, _ in c.items]
        for obj in objs:
            obj.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        if len(objs) > 1:
            bpy.ops.object.join()
        props = bpy.context.view_layer.objects.active
        props.name = "Props"
        path = os.path.join(BUILD, "props.glb")
        shots.export_glb(path, [props], w.rig)
        part = {"slot": "props", "asset": "+".join(names), "file": "props.glb", "bytes": os.path.getsize(path)}
        if c.bake:
            part["generated"] = True  # one atlas for all of it: the web build keeps it at 1024 px (pieces without one stay at 512)
        if c.hidden:
            F.add_hidden(part, manifest, c.hidden)
        manifest["parts"].append(part)
        report["props_glb_bytes"] = os.path.getsize(path)
        report["triangles"] = triangles(props)
        report["materials"] = len(props.data.materials)
    json.dump(manifest, open(os.path.join(BUILD, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False)
    json.dump(report, open(os.path.join(BUILD, "outfit.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print("TOTAL", report.get("triangles", 0), "triangles,", report.get("materials", 0), "materials,", report.get("props_glb_bytes", 0), "bytes; failing pose checks", failing)


main()
