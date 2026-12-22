# The things of the item mode that lie on the table: modelled, painted and baked into one atlas.
#
#   .tools/blender-4.5.18-windows-x64/blender.exe --background --factory-startup --python pipeline/props/build_items.py -- [--look [roll jammer shredder]] [--size 1024]
#   node pipeline/props/pack_items.mjs                    -> client/public/models/items/items.glb
#
# --look renders each thing by itself into captures/wip/props (path traced, to judge the make before it goes to the table).
# Metres, z up here, y up in the game. Every thing stands on its origin. Own work, nothing is downloaded.
import bpy, bmesh, sys, os, math, random, subprocess
from mathutils import Vector, Matrix, noise

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from itemkit import *  # noqa: E402,F401,F403

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'captures', 'wip', 'props')
os.makedirs(OUT, exist_ok=True)
ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
SIZE = int(ARGS[ARGS.index('--size') + 1]) if '--size' in ARGS else 1024

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 16
scene.cycles.use_denoising = False
random.seed(7)

# where each thing lies in its atlas: u, v, size (the first holds the fruit, the wok and the seal; `more` the next three; `desk` the rest)
PLACES = {
    'skin': (0.004, 0.004, 0.49),
    'flesh': (0.504, 0.004, 0.17),
    'stalk': (0.690, 0.004, 0.09),
    'wok': (0.004, 0.504, 0.49),
    'seal': (0.504, 0.640, 0.355),
    'roll': (0.004, 0.004, 0.44),
    'flap': (0.450, 0.004, 0.14),
    'jammer': (0.004, 0.504, 0.40),
    'shredder': (0.450, 0.404, 0.54),
    'jacket': (0.004, 0.004, 0.56),
    'urge': (0.575, 0.004, 0.42),
    'pen': (0.575, 0.440, 0.36),
}

# ---------------------------------------------------------------- 1. the odd fruit

FRUIT_HEIGHT = 0.108


def fruit_shape(z, angle):
    """Its outline: a heavy uneven body, a waist, and a thin neck that leans over. Height (0 to 1) and angle -> radius, and where its middle is."""
    body = 0.0325 * math.sqrt(max(0.0, 1 - ((z - 0.29) / 0.30) ** 2)) if z < 0.59 else 0.0
    neck = 0.0145 - 0.0078 * max(0.0, z - 0.45) / 0.55 + 0.0022 * math.exp(-((z - 0.8) / 0.07) ** 2)
    # (the two run into each other without a crease)
    k = 0.021
    h = max(k - abs(body - neck), 0) / k
    r = max(body, neck) + h * h * h * k / 6
    if z > 0.94:
        r *= math.sqrt(max(0.05, 1 - ((z - 0.94) / 0.061) ** 2))
    if z < 0.03:
        r *= 0.62 + 0.38 * z / 0.03
    lobes = 1 + (0.075 * math.sin(angle * 2 + 0.6) + 0.06 * math.sin(angle * 3 + 2.1) + 0.03 * math.sin(angle * 5 + z * 9)) * max(0.0, 1 - z / 0.62)
    lean = max(0.0, z - 0.5) / 0.5
    return min(r * lobes, 0.0345), Vector((0.018 * lean ** 1.8 - 0.004 * math.sin(z * 5.0), 0.007 * lean ** 1.6, 0))


def make_fruit():
    bm = bmesh.new()
    rings, around = 44, 40
    previous = None
    for i in range(rings + 1):
        z = i / rings
        z = z * 0.86 + 0.14 * (3 * z * z - 2 * z * z * z)
        ring = []
        for k in range(around):
            a = 2 * PI * k / around
            r, middle = fruit_shape(z, a)
            p = Vector((r * math.cos(a), r * math.sin(a), z * FRUIT_HEIGHT)) + middle
            p += Vector((math.cos(a), math.sin(a), 0)) * 0.0016 * noise.noise(p * 55) * min(1.0, r / 0.02)
            ring.append(bm.verts.new(p))
        if previous:
            for k in range(around):
                bm.faces.new((previous[k], previous[(k + 1) % around], ring[(k + 1) % around], ring[k]))
        else:
            bm.faces.new(list(reversed(ring)))
        previous = ring
    bm.faces.new(previous)
    skin = from_bmesh('fruit', bm)
    modifier(skin, 'DECIMATE', ratio=0.5)
    unwrap(skin, PLACES['skin'])
    # the bite: two rows of teeth went through its shoulder, on the side away from the sticker
    cutter = bmesh.new()
    for (x, y, z, r) in [(-0.0150, 0.0275, 0.0545, 0.0066), (-0.0095, 0.0285, 0.0590, 0.0078), (-0.0032, 0.0285, 0.0608, 0.0086), (0.0040, 0.0285, 0.0606, 0.0084), (0.0105, 0.0280, 0.0580, 0.0076), (0.0152, 0.0275, 0.0530, 0.0062), (-0.0110, 0.0315, 0.0445, 0.0072), (-0.0040, 0.0325, 0.0420, 0.0078), (0.0035, 0.0325, 0.0422, 0.0078), (0.0105, 0.0315, 0.0455, 0.0070), (0.0, 0.0345, 0.0515, 0.0178)]:
        bmesh.ops.create_icosphere(cutter, subdivisions=3, radius=r, matrix=Matrix.Translation((x, y, z)))
    bite = from_bmesh('bite', cutter)
    modifier(bite, 'REMESH', mode='VOXEL', voxel_size=0.0010)
    modifier(bite, 'DECIMATE', ratio=0.25)
    bite.data.shade_smooth()
    unwrap(bite, PLACES['flesh'])
    skin.data.materials.append(fruit_skin())
    bite.data.materials.append(fruit_flesh())
    plug = skin.copy()
    plug.data = skin.data.copy()
    plug.name = plug.data.name = 'fruit_piece'
    scene.collection.objects.link(plug)
    for obj, how in ((skin, 'DIFFERENCE'), (plug, 'INTERSECT')):
        modifier(obj, 'BOOLEAN', operation=how, object=bite, solver='EXACT', material_mode='TRANSFER')
    # (of the piece only its skin is ever seen: before the bite)
    bm = bmesh.new()
    bm.from_mesh(plug.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index != 0], context='FACES')
    bm.to_mesh(plug.data)
    bm.free()
    bpy.data.objects.remove(bite)
    # the stalk: a dry stub at the end of the neck, cut off crooked
    _, end = fruit_shape(1.0, 0)
    top = end + Vector((0, 0, FRUIT_HEIGHT - 0.0022))
    stalk = tube('stalk', [top, top + Vector((0.0016, 0.0004, 0.0035)), top + Vector((0.0046, 0.001, 0.0072)), top + Vector((0.0092, 0.0016, 0.0098))], [0.0031, 0.0022, 0.0021, 0.0027], 8)
    stalk.data.materials.append(bark())
    unwrap(stalk, PLACES['stalk'])
    return join([skin, stalk], 'fruit'), plug


def printed(name):
    """What is printed on a thing (pictures.py draws them all)."""
    path = os.path.join(OUT, name + '.png')
    if not printed.drawn:
        subprocess.run(['python', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pictures.py'), OUT], check=True)
        printed.drawn = True
    return bpy.data.images.load(path)


printed.drawn = False


def fruit_skin():
    p = Paint('fruit_skin')
    x, y, z = p.axis('X'), p.axis('Y'), p.axis('Z')
    # grey green, bruised to a dull plum where the light got at it, tan where it rubbed on its neighbours
    patch = p.noise(24, 5, 0.6, 0.4)
    ripe = p.step(p.add(p.times(y, 9.0), p.times(z, -3.0), patch), 0.22, 0.72)
    color = p.mix(ripe, srgb('#717450'), srgb('#5a3440'))
    color = p.mix(p.times(p.step(p.noise(60, 6, 0.65), 0.5, 0.75), 0.55), color, srgb('#8d8a5c'))
    fine = p.noise(420, 3)
    russet = p.step(p.add(p.noise(33, 6, 0.7, 0.8), p.times(p.step(z, 0.074, 0.104), 0.16)), 0.6, 0.72)
    color = p.mix(p.times(russet, 0.8), color, srgb('#7c6344'))
    pores = p.step(p.cells(290), 0.24, 0.12)
    color = p.mix(p.times(pores, 0.75), color, srgb('#b9b08a'))
    # one soft, dark place
    bruise = p.step(p.add(p.off((-0.027, -0.012, 0.022)), p.times(p.noise(90, 3), 0.007)), 0.0175, 0.010)
    color = p.mix(p.times(bruise, 0.8), color, srgb('#35231c'))
    rough = p.add(p.blend(russet, 0.36, 0.66), p.times(fine, 0.1))
    rough = p.blend(bruise, rough, 0.3)
    height = p.add(p.times(p.noise(110, 4, 0.6), 0.6), p.times(pores, 0.35), p.times(russet, fine, 0.8), p.times(bruise, -0.5))
    # the sticker on its front (towards -y), stuck on askew: laid on from there
    width, tall, turn, high = 0.031, 0.0227, 0.17, 0.0475
    lift = p.math('SUBTRACT', z, high)
    u = p.add(p.times(p.add(p.times(x, math.cos(turn)), p.times(lift, math.sin(turn))), 1 / width), 0.5)
    v = p.add(p.times(p.add(p.times(lift, math.cos(turn)), p.times(x, -math.sin(turn))), 1 / tall), 0.5)
    sticker = p.picture(printed('sticker'), p.node('ShaderNodeCombineXYZ', {0: u, 1: v, 2: 0.0}))
    on = p.times(sticker.outputs[1], p.math('LESS_THAN', y, -0.006))
    color = p.mix(on, color, sticker.outputs[0])
    rough = p.blend(on, rough, 0.5)
    height = p.blend(p.step(on, 0.2, 0.8), height, p.add(1.15, p.times(p.noise(70, 2), 0.25)))
    return p.finish(color, rough, 0.0, height, 0.00055)


def fruit_flesh():
    p = Paint('fruit_flesh')
    # pale, wet, darker towards the core, with threads and a crooked row of flat black pips
    deep = p.step(p.axis('Y'), 0.0295, 0.0175)
    threads = p.noise(300, 5, 0.6, 1.4)
    color = p.mix(deep, srgb('#c3bd97'), srgb('#a98f79'))
    color = p.mix(p.times(p.step(threads, 0.5, 0.7), 0.5), color, srgb('#dcd8b8'))
    pips = 0.0
    for spot in ((-0.0088, 0.020, 0.0490), (-0.0050, 0.018, 0.0527), (-0.0012, 0.017, 0.0512), (0.0030, 0.017, 0.0537), (0.0072, 0.019, 0.0515), (0.0098, 0.021, 0.0551)):
        pips = p.math('MAXIMUM', pips, p.step(p.off(spot, (1.0, 0.3, 0.55)), 0.0012, 0.0009))
    color = p.mix(pips, color, srgb('#1b1512'))
    height = p.add(p.times(threads, 0.7), p.times(pips, 0.9))
    return p.finish(color, p.blend(pips, 0.24, 0.2), 0.0, height, 0.0007)


def bark():
    p = Paint('bark')
    color = p.mix(p.noise(500, 5), srgb('#3a2d1d'), srgb('#7a6545'))
    return p.finish(color, 0.85, 0.0, p.noise(620, 5), 0.0006)


# ---------------------------------------------------------------- 2. the wok

R, D, W = 0.13, 0.066, 0.0026
BALL = (R * R + D * D) / (2 * D)


def make_wok():
    outside, inside = [], []
    steps = 15
    most = math.asin(R / BALL)
    for i in range(steps + 1):
        a = most * i / steps
        outside.append((BALL * math.sin(a), BALL - BALL * math.cos(a)))
        inside.append(((BALL - W) * math.sin(a), BALL - (BALL - W) * math.cos(a)))
    # (the rim: rolled out a little and rounded)
    rim = [(R + 0.0022, D + 0.0012), (R + 0.0027, D + 0.0026), (R + 0.0014, D + 0.0038), (R - 0.0016, D + 0.0034)]
    parts = [lathe('wok', outside + rim + list(reversed(inside)), 56)]
    for side in (1, -1):
        # an ear on each side: a bent iron rod, its feet flattened against the wall
        points = []
        for i in range(17):
            t = i / 16 * 2 - 1
            out = 0.041 * (1 - abs(t) ** 3.6)
            points.append((side * (R + 0.001 + out), t * 0.047 * (1.0 - 0.10 * (1 - abs(t))), D - 0.006 + out * 0.32))
        parts.append(tube('ear', points, 0.0050, 9))
        for t in (-1, 1):
            foot = Vector((side * (R - 0.0035), t * 0.047, D - 0.009))
            out = Vector((side * 0.80, 0, -0.60))
            parts.append(tube('plate', [foot - out * 0.002, foot + out * 0.0042, foot + out * 0.0058], [0.0086, 0.0082, 0.0060], 12))
    whole = join(parts, 'wok')
    whole.data.materials.clear()
    whole.data.materials.append(iron())
    unwrap(whole, PLACES['wok'], margin=0.01)
    return whole


def iron():
    """Years over gas and never once scoured: seasoned black, dull with soot below, worn to the metal at the rim and where the spatula goes."""
    p = Paint('iron')
    x, y, z = p.axis('X'), p.axis('Y'), p.axis('Z')
    r = p.math('SQRT', p.add(p.times(x, x), p.times(y, y)))
    up = p.math('SUBTRACT', BALL, z)
    far = p.math('SQRT', p.add(p.times(r, r), p.times(up, up)))
    inside = p.times(p.math('LESS_THAN', far, BALL - W * 0.5), p.math('LESS_THAN', r, R - 0.001))
    smear = p.noise(14, 6, 0.62, 1.2)
    speck = p.noise(170, 5, 0.7)
    seasoned = p.mix(p.step(smear, 0.35, 0.7), srgb('#0c0e12'), srgb('#17161a'))
    soot = p.mix(p.step(speck, 0.35, 0.7), srgb('#08090b'), srgb('#131417'))
    color = p.mix(inside, soot, seasoned)
    # the bottom inside: scraped in arcs
    turned = p.node('ShaderNodeCombineXYZ', {0: p.times(p.math('ARCTAN2', y, x), 0.6), 1: p.times(r, 26.0), 2: 0.0})
    scraped = p.times(p.step(p.noise(5.5, 6, 0.7, 0.3, turned), 0.53, 0.66), p.step(p.add(r, p.times(smear, 0.03)), 0.095, 0.045), inside)
    # the rim and the ears: rubbed bright in places, rust in others
    high = p.step(z, D - 0.0035, D + 0.002)
    rubbed = p.times(high, p.step(p.noise(55, 5, 0.7), 0.47, 0.62))
    bare = p.math('MAXIMUM', p.times(scraped, 0.3), p.times(rubbed, 0.8))
    rust = p.times(p.step(p.noise(38, 6, 0.75, 0.6), 0.6, 0.72), p.blend(high, p.times(inside, 0.25), 0.8))
    color = p.mix(rust, color, srgb('#3d2115'))
    color = p.mix(bare, color, srgb('#8b8a88'))
    # what burned on and stayed: a ring half way up
    ring = p.times(inside, p.step(p.math('ABSOLUTE', p.add(r, p.times(p.noise(30, 4), 0.02), -0.094)), 0.0065, 0.001))
    color = p.mix(p.times(ring, 0.75), color, srgb('#0c0a08'))
    rough = p.blend(inside, 0.72, p.blend(p.step(smear, 0.3, 0.72), 0.3, 0.52))
    rough = p.add(p.blend(p.math('MAXIMUM', rust, ring), rough, 0.85), p.times(speck, 0.12))
    # beaten by hand: flat facets that run into each other
    beaten = p.cells(62, 'SMOOTH_F1')
    height = p.add(beaten, p.times(speck, 0.09), p.times(p.math('MAXIMUM', ring, rust), 0.14))
    return p.finish(color, rough, p.times(bare, 0.9), height, 0.0011)


# ---------------------------------------------------------------- 3. the seal

def make_seal():
    f = 0.0215
    profile = [
        (0, 0), (f * 0.6, 0), (f - 0.0006, 0), (f, 0.0006), (f, 0.0042),  # the rubber
        (f + 0.0012, 0.0044), (f + 0.0016, 0.0056), (f + 0.0016, 0.0118), (f + 0.0002, 0.0138), (f - 0.0040, 0.0152),  # its holder
        (0.0118, 0.0186), (0.0094, 0.0216),
        (0.0102, 0.0224), (0.0108, 0.0236), (0.0108, 0.0262), (0.0100, 0.0274),  # a brass ring
        (0.0088, 0.0284), (0.0093, 0.0330), (0.0108, 0.0420), (0.0124, 0.0520), (0.0135, 0.0630), (0.0140, 0.0730), (0.0135, 0.0810), (0.0118, 0.0880), (0.0084, 0.0922), (0.0042, 0.0940), (0, 0.0944),
    ]
    whole = lathe('seal', profile, 40)
    whole.data.materials.append(seal_paint())
    unwrap(whole, PLACES['seal'], 60)
    return whole


def seal_paint():
    """Dark turned wood under old lacquer, a black holder, a brass ring, and red ink that has got everywhere."""
    p = Paint('seal')
    z = p.axis('Z')
    grain = p.noise(9, 6, 0.65, 0.6, p.scaled(22.0, 22.0, 2.2))
    wood = p.mix(p.step(grain, 0.36, 0.66), srgb('#35170f'), srgb('#6a3220'))
    worn = p.times(p.step(p.noise(70, 5, 0.7), 0.55, 0.7), p.step(z, 0.055, 0.090))
    wood = p.mix(p.times(worn, 0.55), wood, srgb('#8b5a3c'))
    speck = p.noise(260, 4)
    holder = p.mix(p.step(speck, 0.4, 0.7), srgb('#18181a'), srgb('#29292c'))
    brass = p.mix(p.step(p.noise(120, 4), 0.4, 0.7), srgb('#a8843f'), srgb('#6b5026'))
    is_wood = p.math('GREATER_THAN', z, 0.0278)
    is_brass = p.times(p.math('GREATER_THAN', z, 0.0218), p.math('LESS_THAN', z, 0.0278))
    is_rubber = p.math('LESS_THAN', z, 0.0043)
    color = p.mix(is_wood, holder, wood)
    color = p.mix(is_brass, color, brass)
    color = p.mix(is_rubber, color, srgb('#7d1410'))
    smeared = p.times(p.step(p.add(p.noise(75, 5, 0.7, 0.5), p.times(z, -9.0)), 0.44, 0.52), p.math('LESS_THAN', z, 0.034))
    color = p.mix(p.times(smeared, 0.85), color, srgb('#8f1712'))
    rough = p.blend(is_wood, 0.42, p.blend(worn, 0.24, 0.5))
    rough = p.blend(is_brass, rough, 0.34)
    rough = p.blend(p.math('MAXIMUM', is_rubber, smeared), rough, 0.6)
    height = p.add(p.times(grain, 0.5), p.times(speck, 0.3))
    return p.finish(color, rough, p.times(is_brass, p.less(smeared)), height, 0.00035)


# ---------------------------------------------------------------- 4. the roll of paper

def make_roll():
    r, core, h = 0.0535, 0.0205, 0.098
    profile = [(core, 0.0012), (core + 0.0012, 0.0), (r - 0.0018, 0.0), (r, 0.0018), (r + 0.0002, h * 0.5), (r, h - 0.0018), (r - 0.0018, h), (r * 0.72, h - 0.0008), (core + 0.0014, h - 0.0002),
               (core + 0.0012, h - 0.0002), (core, h - 0.0012), (core - 0.0012, h - 0.0010), (core - 0.0012, 0.0014), (core, 0.0012)]
    body = lathe('roll', profile, 48)
    body.data.materials.append(paper())
    unwrap(body, PLACES['roll'], 50)
    # its loose end: off the roll and down in a soft bend, torn crooked
    bm = bmesh.new()
    rows = []
    for i in range(13):
        t = i / 12
        a = math.radians(205 + 62 * t)
        away = 0.0004 + 0.030 * max(0.0, t - 0.18) ** 1.7
        p = Vector(((r + away) * math.cos(a), (r + away) * math.sin(a), 0))
        row = []
        for k in range(9):
            v = k / 8
            droop = 0.004 * t * t * (1 - v)
            torn = 0.0022 * math.sin(v * 23) * (1 if i == 12 else 0)
            row.append(bm.verts.new(p + Vector((torn, torn * 0.5, 0.0006 + v * (h - 0.0014) - droop * 0.3))))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for k in range(8):
            bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
    flap = from_bmesh('flap', bm)
    modifier(flap, 'SOLIDIFY', thickness=0.0005, offset=0)
    flap.data.materials.append(paper())
    unwrap(flap, PLACES['flap'], 60)
    return join([body, flap], 'roll')


def paper():
    """The cheapest there is: grey, pressed in a pattern of small lozenges, layer on layer at its ends, a cardboard tube inside."""
    p = Paint('paper')
    x, y, z = p.axis('X'), p.axis('Y'), p.axis('Z')
    r = p.math('SQRT', p.add(p.times(x, x), p.times(y, y)))
    angle = p.math('ARCTAN2', y, x)
    fibre = p.noise(420, 4, 0.7)
    end = p.math('MAXIMUM', p.math('GREATER_THAN', z, 0.0963), p.math('LESS_THAN', z, 0.0012))
    tube = p.math('LESS_THAN', r, 0.0212)
    # the lozenges, and a line across where it tears off
    one, two = p.add(p.times(angle, 26.0), p.times(z, 480.0)), p.add(p.times(angle, 26.0), p.times(z, -480.0))
    pressed = p.times(p.math('ABSOLUTE', p.math('SINE', one)), p.math('ABSOLUTE', p.math('SINE', two)))
    layers = p.math('SINE', p.add(p.times(r, 5200.0), p.times(p.noise(60, 3), 9.0), angle))
    color = p.mix(p.step(fibre, 0.3, 0.75), srgb('#a7a196'), srgb('#c9c3b7'))
    color = p.mix(p.times(end, p.step(layers, 0.1, 0.9), 0.5), color, srgb('#807a6e'))
    color = p.mix(tube, color, p.mix(p.noise(90, 5), srgb('#6f5638'), srgb('#8d7250')))
    height = p.blend(end, p.add(p.times(p.step(pressed, 0.0, 0.42), p.less(tube), 0.8), p.times(fibre, 0.25)), p.times(layers, 0.4))
    return p.finish(color, 0.93, 0.0, height, 0.0006)


# ---------------------------------------------------------------- 5. the jammer

def slab(name, half, radius, levels, sides=14):
    """A body whose plan is a bar with round ends: `half` between the ends' middles, [(height, how much further out), ...] from below."""
    bm = bmesh.new()
    rings = []
    for z, out in levels:
        ring = []
        for side in (1, -1):
            for i in range(sides + 1):
                a = (-PI / 2 + PI * i / sides) + (0 if side == 1 else PI)
                ring.append(bm.verts.new((side * half + (radius + out) * math.cos(a), (radius + out) * math.sin(a), z)))
        rings.append(ring)
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return from_bmesh(name, bm)


def cut(obj, boxes):
    """Take boxes (centre, size) out of a body."""
    bm = bmesh.new()
    for at, size in boxes:
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(at) @ Matrix.Diagonal((*size, 1)))
    knife = from_bmesh('knife', bm)
    modifier(obj, 'BOOLEAN', operation='DIFFERENCE', object=knife, solver='EXACT')
    bpy.data.objects.remove(knife)


def flat_shaded(obj, angle=35):
    """Edges stay edges."""
    only(obj)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))


JAMMER = {'half': 0.0105, 'radius': 0.0190, 'height': 0.070}


def make_jammer():
    h = JAMMER['height']
    e = 0.0022
    body = slab('jammer', JAMMER['half'], JAMMER['radius'], [(0.0, -e), (e * 0.35, -e * 0.35), (e, 0), (h * 0.80, 0), (h * 0.80 + 0.0005, -0.0008), (h * 0.80 + 0.0015, -0.0008), (h * 0.80 + 0.002, 0), (h - e, 0), (h - e * 0.35, -e * 0.35), (h, -e)])
    # slits for the air on the side that faces the table, and a recess for the switch on top
    cut(body, [((-0.004, -0.0190, 0.013 + i * 0.0042), (0.024, 0.0030, 0.0016)) for i in range(4)] + [((0.0165, 0.0055, h), (0.0085, 0.0068, 0.005))])
    parts = [body]
    # the switch: a small steel lever
    parts.append(tube('lever', [(0.0165, 0.0055, h - 0.0024), (0.0158, 0.0050, h + 0.0022), (0.0150, 0.0044, h + 0.0062)], [0.0014, 0.0013, 0.0017], 8))
    # four stubs of different length, screwed on with a nut
    for x, y, tall in ((-0.0215, 0.0, 0.050), (-0.0105, 0.0062, 0.038), (-0.0085, -0.0078, 0.044), (0.0035, 0.0004, 0.030)):
        foot = lathe('stub', [(0, h - 0.001), (0.0040, h - 0.001), (0.0040, h + 0.0030), (0.0034, h + 0.0034), (0.0036, h + 0.0036), (0.0036, h + tall * 0.55), (0.0032, h + tall * 0.94), (0.0022, h + tall * 0.99), (0, h + tall)], 12)
        foot.data.transform(Matrix.Translation((x, y, 0)))
        parts.append(foot)
    whole = join(parts, 'jammer')
    flat_shaded(whole)
    whole.data.materials.clear()
    whole.data.materials.append(black_box())
    unwrap(whole, PLACES['jammer'], 60, 0.01)
    return whole


def black_box():
    """Black plastic from a market stall: rubbed grey along its edges, a white print on its front, steel where it is steel."""
    p = Paint('black_box')
    x, y, z = p.axis('X'), p.axis('Y'), p.axis('Z')
    h = JAMMER['height']
    fine = p.noise(620, 3)
    dirt = p.noise(48, 5, 0.65, 0.5)
    color = p.mix(p.step(dirt, 0.35, 0.7), srgb('#101113'), srgb('#1b1c1f'))
    top = p.step(p.math('ABSOLUTE', p.add(z, -h + 0.0012)), 0.0016, 0.0004)
    worn = p.times(top, p.step(p.noise(90, 5, 0.7), 0.5, 0.68))
    color = p.mix(p.times(worn, 0.6), color, srgb('#55575c'))
    front = p.math('LESS_THAN', y, -0.0150)
    where = p.node('ShaderNodeCombineXYZ', {0: p.add(p.times(x, 1 / 0.034), 0.60), 1: p.add(p.times(z, 1 / 0.017), -2.02), 2: 0.0})
    label = p.picture(printed('jammer'), where)
    color = p.mix(p.times(label.outputs[1], front, 0.85), color, label.outputs[0])
    lever = p.times(p.math('GREATER_THAN', z, h - 0.0016), p.math('GREATER_THAN', x, 0.0118), p.math('GREATER_THAN', p.add(z, p.times(p.off((0.0158, 0.0050, h)), -1.0)), h - 0.0085))
    nuts = p.times(p.math('GREATER_THAN', z, h + 0.0002), p.math('LESS_THAN', z, h + 0.0031), p.math('LESS_THAN', x, 0.0100))
    metal = p.math('MAXIMUM', p.times(lever, p.math('GREATER_THAN', z, h + 0.0002)), nuts, clamp=True)
    color = p.mix(metal, color, srgb('#9a978f'))
    rough = p.blend(metal, p.add(0.44, p.times(fine, 0.16), p.times(worn, 0.15)), 0.32)
    return p.finish(color, rough, metal, p.add(p.times(fine, 0.6), p.times(dirt, 0.2)), 0.00022)


# ---------------------------------------------------------------- 6. the shredder

SHREDDER = {'half': 0.0235, 'radius': 0.0300, 'low': 0.082, 'high': 0.121, 'slot': (0.0355, 0.0021)}


def make_shredder():
    """Its head: the drawer below is clear, and what falls into it is made in the game (Items.ts)."""
    low, high = SHREDDER['low'], SHREDDER['high']
    e = 0.0040
    head = slab('shredder', SHREDDER['half'], SHREDDER['radius'], [(low, -0.0022), (low + 0.0006, -0.0006), (low + 0.0022, 0), (low + 0.0105, 0), (low + 0.0110, -0.0009), (low + 0.0122, -0.0009), (low + 0.0127, 0), (high - e, 0), (high - e * 0.45, -e * 0.16), (high - e * 0.12, -e * 0.5), (high, -e * 1.1)], 16)
    # the slot goes right through: wider at its mouth, so that a card finds it
    wide, thick = SHREDDER['slot']
    cut(head, [((0, 0, (low + high) / 2), (wide * 2, thick * 2, high - low + 0.01))])
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        up = v.co.z > 0
        v.co = Vector((v.co.x * 2 * (wide + (0.0030 if up else 0)), v.co.y * 2 * (thick + (0.0050 if up else 0)), high + 0.0004 if up else high - 0.0055))
    funnel = from_bmesh('funnel', bm)
    modifier(head, 'BOOLEAN', operation='DIFFERENCE', object=funnel, solver='EXACT')
    bpy.data.objects.remove(funnel)
    # slits on the side to the table
    cut(head, [((-0.012 + i * 0.0048, -0.0300, low + 0.0245), (0.0018, 0.0034, 0.0130)) for i in range(5)])
    parts = [head]
    # its button, and four feet of the drawer's frame
    button = lathe('button', [(0, 0), (0.0044, 0), (0.0044, 0.0013), (0.0038, 0.0019), (0, 0.0021)], 20)
    button.data.transform(Matrix.Translation((0.0245, -0.0293, low + 0.0245)) @ Matrix.Rotation(PI / 2, 4, 'X'))
    parts.append(button)
    whole = join(parts, 'shredder')
    flat_shaded(whole)
    whole.data.materials.clear()
    whole.data.materials.append(office_grey())
    unwrap(whole, PLACES['shredder'], 60, 0.01)
    return whole


def office_grey():
    """Office plastic that was light grey once: yellowed, handled for years, shiny where the hands go, black in the slot."""
    p = Paint('office_grey')
    x, y, z = p.axis('X'), p.axis('Y'), p.axis('Z')
    low, high = SHREDDER['low'], SHREDDER['high']
    fine = p.noise(520, 3)
    dirt = p.noise(40, 5, 0.65, 0.5)
    color = p.mix(p.step(dirt, 0.35, 0.7), srgb('#8b867a'), srgb('#a5a093'))
    # (grime in the seam and towards its foot)
    color = p.mix(p.times(p.step(z, low + 0.0125, low + 0.0085), 0.45), color, srgb('#3a3733'))
    top = p.step(z, high - 0.0045, high - 0.001)
    near = p.step(p.math('ABSOLUTE', y), 0.0145, 0.004)
    dust = p.times(top, near, p.step(p.noise(160, 6, 0.75), 0.42, 0.7))
    color = p.mix(p.times(dust, 0.45), color, srgb('#57534b'))
    inside = p.times(p.math('LESS_THAN', p.math('ABSOLUTE', y), 0.0023), p.math('LESS_THAN', p.math('ABSOLUTE', x), 0.0358), p.math('LESS_THAN', z, high - 0.0052))
    color = p.mix(inside, color, srgb('#070708'))
    # what it must not be fed, printed small beside the slot; and its button
    where = p.node('ShaderNodeCombineXYZ', {0: p.add(p.times(x, 1 / 0.044), 0.5), 1: p.add(p.times(y, 1 / 0.0125), 1.92), 2: 0.0})
    label = p.picture(printed('shredder'), where)
    color = p.mix(p.times(label.outputs[1], top, 0.85), color, label.outputs[0])
    button = p.times(p.step(p.off((0.0245, -0.0305, low + 0.0245)), 0.0050, 0.0046), p.math('LESS_THAN', y, -0.0291))
    color = p.mix(button, color, srgb('#7c1712'))
    worn = p.step(p.math('ABSOLUTE', x), 0.040, 0.050)
    rough = p.add(p.blend(p.times(worn, 0.7), 0.52, 0.3), p.times(fine, 0.12), p.times(dust, 0.2))
    return p.finish(color, rough, 0.0, p.add(p.times(fine, 0.6), p.times(dirt, 0.2)), 0.00022)


# ---------------------------------------------------------------- 7. the desk bell and the spike

URGE = {'half': 0.035, 'radius': 0.036, 'plate': 0.007, 'bell': 0.034, 'high': 0.072, 'spike': 0.158}


def make_urge():
    """One iron plate: a desk bell at x < 0, a spike for paper at x > 0 with some old slips still on it."""
    h = URGE['plate']
    x = URGE['half']
    parts = [slab('urge', x, URGE['radius'], [(0.0, -0.0016), (0.0006, 0), (h - 0.0016, 0), (h - 0.0005, -0.0006), (h, -0.0018)])]
    b = URGE['bell']
    bell = lathe('bell', [(0, h - 0.001), (0.0290, h - 0.001), (0.0300, h + 0.0010), (0.0300, h + 0.0110), (0.0285, h + 0.0130),  # its foot
                          (0.0285, h + 0.0165), (b, h + 0.0165), (b + 0.0008, h + 0.0172), (b + 0.0008, h + 0.0186), (b, h + 0.0196),  # the dome's lip
                          (0.0337, h + 0.0260), (0.0318, h + 0.0350), (0.0280, h + 0.0430), (0.0222, h + 0.0492), (0.0145, h + 0.0530), (0.0062, h + 0.0546),
                          (0.0036, h + 0.0548), (0.0030, h + 0.0556), (0.0030, h + 0.0594), (0.0062, h + 0.0600), (0.0070, h + 0.0612), (0.0070, h + 0.0630), (0.0052, h + 0.0644), (0, h + 0.0650)], 36)
    bell.data.transform(Matrix.Translation((-x, 0, 0)))
    spike = lathe('spike', [(0, h - 0.001), (0.0105, h - 0.001), (0.0105, h + 0.0012), (0.0088, h + 0.0030), (0.0036, h + 0.0044), (0.0019, h + 0.0065), (0.0017, 0.060), (0.0015, 0.128), (0.0008, 0.150), (0, URGE['spike'])], 12)
    spike.data.transform(Matrix.Translation((x, 0, 0)))
    parts += [bell, spike]
    # the old slips: thin paper, each bent its own way, pushed right down
    for i, (turn, long, wide, high) in enumerate(((0.5, 0.030, 0.021, 0.0128), (-0.75, 0.034, 0.017, 0.0148), (1.9, 0.028, 0.023, 0.0172))):
        bm = bmesh.new()
        grid = []
        for a in range(5):
            row = []
            for c in range(4):
                u, v = (a / 4 - 0.45) * 2, (c / 3 - 0.55) * 2
                lift = 0.0060 * abs(u) ** 2.2 * (1 if i != 1 else 0.6) - 0.0020 * v * u
                at = Matrix.Rotation(turn, 3, 'Z') @ Vector((u * long, v * wide, high + max(-0.002, lift)))
                row.append(bm.verts.new((at.x + x, at.y, at.z)))
            grid.append(row)
        for a in range(4):
            for c in range(3):
                bm.faces.new((grid[a][c], grid[a + 1][c], grid[a + 1][c + 1], grid[a][c + 1]))
        sheet = from_bmesh('slip', bm)
        modifier(sheet, 'SOLIDIFY', thickness=0.0003, offset=0)
        parts.append(sheet)
    whole = join(parts, 'urge')
    flat_shaded(whole)
    whole.data.materials.clear()
    whole.data.materials.append(bell_paint())
    unwrap(whole, PLACES['urge'], 60, 0.008)
    return whole


def bell_paint():
    """Iron lacquered black and chipped, a brass dome under a great many fingers, a steel spike, yellowed paper."""
    p = Paint('bell')
    x, y, z = p.axis('X'), p.axis('Y'), p.axis('Z')
    h, side = URGE['plate'], URGE['half']
    fine, dirt = p.noise(420, 4), p.noise(60, 5, 0.65, 0.5)
    at_bell = p.math('LESS_THAN', p.off((-side, 0, 0), (1, 1, 0)), URGE['bell'] + 0.0012)
    chrome = p.times(at_bell, p.math('GREATER_THAN', z, h + 0.0160))
    needle = p.math('LESS_THAN', p.off((side, 0, 0), (1, 1, 0)), 0.0112)
    needle = p.times(needle, p.math('GREATER_THAN', z, h + 0.0002), p.math('MAXIMUM', p.math('LESS_THAN', p.off((side, 0, 0), (1, 1, 0)), 0.0030), p.math('LESS_THAN', z, h + 0.0040)))
    paper = p.times(p.math('GREATER_THAN', z, h + 0.0034), p.less(at_bell), p.less(needle))
    lacquer = p.mix(p.step(dirt, 0.35, 0.7), srgb('#131416'), srgb('#1f2023'))
    edge = p.times(p.step(z, h - 0.0026, h - 0.0010), p.step(p.off((0, 0, h), (0.55, 1, 0)), 0.024, 0.034))
    chipped = p.times(edge, p.step(p.noise(150, 5, 0.75), 0.52, 0.60))
    lacquer = p.mix(chipped, lacquer, srgb('#74706a'))
    smear = p.step(p.noise(55, 6, 0.7, 1.2), 0.42, 0.66)
    shine = p.mix(p.times(smear, 0.4), srgb('#d2b06a'), srgb('#9a7c46'))
    rust = p.times(p.step(p.noise(210, 5, 0.75), 0.58, 0.70), p.step(z, h + 0.0225, h + 0.0165))
    shine = p.mix(p.times(rust, 0.7), shine, srgb('#5b3a22'))
    # some lines of faded print on the old slips
    lines = p.times(p.step(p.math('SINE', p.times(p.add(y, p.times(x, 0.4)), 1500.0)), 0.35, 0.6), p.step(p.noise(180, 2), 0.42, 0.5))
    slip = p.mix(p.times(lines, 0.42), p.mix(p.step(dirt, 0.3, 0.7), srgb('#c8bfa4'), srgb('#d8d2c0')), srgb('#55524c'))
    color = p.mix(chrome, lacquer, shine)
    color = p.mix(needle, color, srgb('#a9a7a1'))
    color = p.mix(paper, color, slip)
    metal = p.math('MAXIMUM', p.math('MAXIMUM', chrome, needle), chipped, clamp=True)
    metal = p.times(metal, p.less(p.times(rust, chrome)), p.blend(chrome, 1.0, 0.62))
    rough = p.blend(chrome, p.add(0.42, p.times(fine, 0.18)), p.add(0.24, p.times(smear, 0.2), p.times(rust, 0.4)))
    rough = p.blend(needle, rough, 0.3)
    rough = p.blend(paper, rough, 0.85)
    return p.finish(color, rough, metal, p.add(p.times(fine, p.less(chrome), 0.6), p.times(chipped, -0.8)), 0.00022)


# ---------------------------------------------------------------- 8. the pen with a stamp at its other end

PEN = {'grip': 0.068, 'radius': 0.0107, 'face': (0.0600, 0.0290)}


def make_pen():
    """A fat red marker; where its cap would be sits a self-inking stamp as wide as three fingers. It stands on its felt tip."""
    long = PEN['grip'] * 2
    r = PEN['radius']
    barrel = lathe('pen', [(0, 0), (0.0016, 0), (0.0030, 0.0014), (0.0036, 0.0062), (0.0036, 0.0085), (0.0056, 0.0088), (0.0066, 0.0100), (0.0088, 0.0205), (0.0090, 0.0225), (r, 0.0230), (r + 0.0002, 0.0240),
                           (r, 0.0940), (r - 0.0008, 0.0946), (r - 0.0008, 0.0962), (r + 0.0006, 0.0966), (r + 0.0006, 0.1050), (r - 0.0004, 0.1060), (0, 0.1060)], 28)
    fw, fd = PEN['face']
    parts = [barrel]
    for wide, deep, low, high, edge in ((fw + 0.0060, fd + 0.0060, 0.1056, 0.1250, 0.0022), (fw + 0.0030, fd + 0.0030, 0.1248, 0.1318, 0.0008), (fw, fd, 0.1316, long, 0.0003)):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0, 0, (low + high) / 2)) @ Matrix.Diagonal((wide, deep, high - low, 1)))
        block = from_bmesh('block', bm)
        modifier(block, 'BEVEL', width=edge, segments=2)
        parts.append(block)
    whole = join(parts, 'pen')
    flat_shaded(whole)
    whole.data.materials.clear()
    whole.data.materials.append(marker_red())
    unwrap(whole, PLACES['pen'], 60, 0.01)
    return whole


def marker_red():
    """Red plastic rubbed pale where it is held, a white band of print, a black stamp housing, and red ink at both ends."""
    p = Paint('marker')
    x, y, z = p.axis('X'), p.axis('Y'), p.axis('Z')
    fine, dirt = p.noise(520, 3), p.noise(70, 5, 0.65, 0.5)
    red = p.mix(p.step(dirt, 0.35, 0.7), srgb('#8e1712'), srgb('#a5211a'))
    around = p.math('ARCTAN2', y, x)
    band = p.times(p.math('GREATER_THAN', z, 0.0420), p.math('LESS_THAN', z, 0.0860), p.math('LESS_THAN', p.math('ABSOLUTE', p.add(around, 1.5708)), 1.15))
    print_ = p.times(p.step(p.math('SINE', p.times(z, 900.0)), 0.0, 0.3), p.step(p.noise(150, 2), 0.44, 0.5), p.math('LESS_THAN', p.math('ABSOLUTE', p.add(around, 1.5708)), 0.8))
    label = p.mix(p.times(print_, 0.8), srgb('#cfcabf'), srgb('#35302c'))
    worn = p.step(p.noise(110, 6, 0.75), 0.50, 0.62)
    label = p.mix(p.times(worn, 0.5), label, srgb('#9c8b80'))
    color = p.mix(band, red, label)
    black = p.math('MAXIMUM', p.math('GREATER_THAN', z, 0.0945), p.math('LESS_THAN', z, 0.0226), clamp=True)
    color = p.mix(black, color, p.mix(p.step(fine, 0.35, 0.7), srgb('#141517'), srgb('#232427')))
    felt = p.math('MAXIMUM', p.math('LESS_THAN', z, 0.0087), p.math('GREATER_THAN', z, 0.1317), clamp=True)
    smear = p.times(p.math('MAXIMUM', p.math('GREATER_THAN', z, 0.1262), p.math('LESS_THAN', z, 0.0170), clamp=True), p.step(p.noise(130, 5, 0.7), 0.46, 0.54))
    color = p.mix(p.times(smear, 0.85), color, srgb('#8f1410'))
    color = p.mix(felt, color, srgb('#a31a13'))
    rough = p.blend(felt, p.add(0.30, p.times(fine, 0.14), p.times(worn, 0.16)), 0.8)
    return p.finish(color, rough, 0.0, p.add(p.times(fine, 0.6), p.times(dirt, 0.2)), 0.00018)


# ---------------------------------------------------------------- 9. the jacket on an empty chair

# the chair's back as it stands in the room, from its seat (metres; +y towards the table): height, where its front is, half its width
BACK = [(0.46, -0.225, 0.235), (0.60, -0.226, 0.222), (0.75, -0.245, 0.215), (0.90, -0.268, 0.214), (1.02, -0.284, 0.226), (1.08, -0.292, 0.215), (1.098, -0.296, 0.196)]


def chair_back():
    """A plain body in the place of the chair's back, for the cloth to lie on."""
    bm = bmesh.new()
    rings = []
    for z, y, wide in BACK:
        rings.append([bm.verts.new(at) for at in ((-wide, y - 0.024, z), (-wide, y, z), (-wide / 2, y + 0.003, z), (wide / 2, y + 0.003, z), (wide, y, z), (wide, y - 0.024, z), (0, y - 0.027, z))])
    for a, b in zip(rings, rings[1:]):
        for i in range(7):
            bm.faces.new((a[i], a[(i + 1) % 7], b[(i + 1) % 7], b[i]))
    bm.faces.new(rings[-1])
    bm.faces.new(list(reversed(rings[0])))
    return from_bmesh('back', bm)


def make_jacket():
    """A plain office jacket, hung over the chair as if whoever it belongs to had only gone for coffee. Cut as cloth, let fall, then thinned out."""
    bm = bmesh.new()
    rows, cols = 34, 64
    top, low = 1.118, 0.505
    middle = lambda z: -0.012 + sum(b * w for b, w in ((-0.225 + (z - 0.46) / (1.098 - 0.46) * -0.071, 1),))
    grid = {}
    for r in range(rows + 1):
        t = r / rows
        z = top - (top - low) * t
        for c in range(cols + 1):
            # once round, from one edge of the opening to the other
            s = c / cols * 2 - 1
            gap = 0.058 * max(0.0, 1 - t / 0.52) ** 1.1 + 0.006 + 0.028 * max(0.0, t - 0.6)
            angle = s * PI
            wide = 0.232 + 0.016 * t
            deep = 0.036 + 0.026 * t
            power = 0.5
            sx, cy = math.sin(angle), math.cos(angle)
            px = math.copysign(abs(sx) ** power, sx) * wide
            py = math.copysign(abs(cy) ** power, cy) * deep
            # the opening is at the front, towards the table
            if abs(s) > 0.5 and abs(px) < gap:
                px = math.copysign(gap, sx)
            # the shoulders fall away from the neck
            slope = 0.034 * min(1.0, max(0.0, (abs(px) - 0.075) / 0.155)) ** 1.2 * max(0.0, 1 - t * 4.5)
            grid[r, c] = bm.verts.new((px, middle(z) - py, z - slope))
    for r in range(rows):
        for c in range(cols):
            bm.faces.new((grid[r, c], grid[r + 1, c], grid[r + 1, c + 1], grid[r, c + 1]))
    # closed over the shoulders, open at the neck
    for c in range(cols // 2):
        a, b = c, cols - c
        if abs(grid[0, a].co.x) > 0.078 and abs(grid[0, a + 1].co.x) > 0.078 and a + 1 < b - 1:
            pass
    bm.verts.ensure_lookup_table()
    front = [v for (r, c), v in grid.items() if r == 0 and abs(v.co.x) > 0.078 and v.co.y > middle(top)]
    behind = [v for (r, c), v in grid.items() if r == 0 and abs(v.co.x) > 0.078 and v.co.y <= middle(top)]
    for side in (-1, 1):
        f = sorted((v for v in front if v.co.x * side > 0), key=lambda v: abs(v.co.x))
        b = sorted((v for v in behind if v.co.x * side > 0), key=lambda v: abs(v.co.x))
        i = j = 0
        while i < len(f) - 1 or j < len(b) - 1:
            if j >= len(b) - 1 or (i < len(f) - 1 and abs(f[i + 1].co.x) < abs(b[j + 1].co.x)):
                bm.faces.new((f[i], f[i + 1], b[j]))
                i += 1
            else:
                bm.faces.new((f[i], b[j + 1], b[j]))
                j += 1
    # the sleeves: flat tubes that hang from the shoulders, a little to the front
    for side in (-1, 1):
        rings = []
        for i in range(25):
            t = i / 24
            z = 1.088 - 0.516 * t
            out = 0.212 + 0.056 * min(1.0, t * 4) ** 0.6 - 0.012 * t
            ring = []
            for k in range(14):
                a = 2 * PI * k / 14
                # (round at the shoulder, bent at the elbow, creased where it bends)
                rx, ry = 0.026 + 0.010 * math.sin(PI * min(1.0, t * 1.4)) , 0.058 - 0.014 * t
                crease = 1 + 0.10 * math.sin(t * 46 + a * 1.5) * math.exp(-((t - 0.45) / 0.2) ** 2)
                cap = min(1.0, 0.35 + t * 9)
                ring.append(bm.verts.new((side * (out + math.cos(a) * rx * cap * crease), middle(z) + 0.010 + 0.034 * t * t + math.sin(a) * ry * cap * crease, z)))
            rings.append(ring)
        for a, b in zip(rings, rings[1:]):
            for k in range(14):
                bm.faces.new((a[k], a[(k + 1) % 14], b[(k + 1) % 14], b[k]))
        bm.faces.new(rings[0])
    cloth = from_bmesh('jacket', bm)
    back = chair_back()
    back.modifiers.new('hit', 'COLLISION')
    back.collision.thickness_outer = 0.004
    back.collision.cloth_friction = 40
    group = cloth.vertex_groups.new(name='hold')
    group.add([v.index for v in cloth.data.vertices if v.co.z > 1.085 or (abs(v.co.x) > 0.20 and v.co.z > 1.045)], 0.85, 'REPLACE')
    fall = cloth.modifiers.new('fall', 'CLOTH')
    s = fall.settings
    s.quality = 8
    s.mass = 0.35
    s.tension_stiffness = s.compression_stiffness = 18
    s.shear_stiffness = 6
    s.bending_stiffness = 0.25
    s.air_damping = 2
    s.vertex_group_mass = 'hold'
    s.shrink_min = -0.07
    fall.collision_settings.distance_min = 0.004
    fall.collision_settings.use_self_collision = True
    fall.collision_settings.self_distance_min = 0.003
    fall.point_cache.frame_end = 70
    for frame in range(1, 71):
        scene.frame_set(frame)
    only(cloth)
    bpy.ops.object.modifier_apply(modifier='fall')
    bpy.data.objects.remove(back)
    modifier(cloth, 'SMOOTH', factor=0.4, iterations=2)
    # (hung for a while: folds that fall from the shoulders and open towards the hem, and one long crease across)
    for v in cloth.data.vertices:
        down = max(0.0, (1.02 - v.co.z) / 0.5)
        if abs(v.co.x) < 0.236 and v.co.y > -0.27 + 0.0:
            v.co.y += down ** 0.8 * (0.0075 * math.sin(v.co.x * 48 + 1.4 * math.sin(v.co.z * 7)) + 0.004 * math.sin(v.co.x * 101 + v.co.z * 9)) + 0.004 * math.exp(-((v.co.z - 0.72 - v.co.x * 0.35) / 0.016) ** 2)
    parts = [cloth]
    tree = cloth.data
    # collar and lapels: strips laid along the opening's edges and round the neck, a little off the cloth
    for side in (-1, 1):
        edge = [cloth.data.vertices[grid_index(r, 0 if side < 0 else cols, cols)].co.copy() for r in range(0, 19)]
        bm = bmesh.new()
        lines = []
        for i, at in enumerate(edge):
            t = i / 18
            wide = 0.058 * math.sin(PI * min(1.0, 0.24 + t * 0.80)) if t < 0.985 else 0.004
            lines.append([bm.verts.new((at.x + side * wide * k / 3 - side * 0.002, at.y + 0.0055 + 0.004 * math.sin(PI * k / 3) - 0.10 * max(0.0, abs(at.x + side * wide * k / 3) - 0.13), at.z - 0.004 * k)) for k in range(4)])
        for a, b in zip(lines, lines[1:]):
            for k in range(3):
                bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
        parts.append(from_bmesh('lapel', bm))
    bm = bmesh.new()
    lines = []
    for i in range(17):
        a = PI * i / 16
        x = -0.078 * math.cos(a)
        y = middle(top) + 0.040 - 0.082 * math.sin(a)
        lines.append([bm.verts.new((x * (1 + 0.10 * k), y - 0.004 - 0.010 * k * math.sin(a), top + (0.012, 0.014, -0.014)[k] * (0.45 + 0.55 * math.sin(a)) - 0.012 * (1 - math.sin(a)))) for k in range(3)])
    for a, b in zip(lines, lines[1:]):
        for k in range(2):
            bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
    parts.append(from_bmesh('collar', bm))
    whole = join(parts, 'jacket')
    whole.data.materials.clear()
    whole.data.materials.append(wool())
    modifier(whole, 'DECIMATE', ratio=0.40)
    modifier(whole, 'SOLIDIFY', thickness=0.0032, offset=1)
    whole.data.shade_smooth()
    unwrap(whole, PLACES['jacket'], 50, 0.006)
    # (it hangs on the chair, which turns: its origin is the seat's, on the floor)
    return whole


def grid_index(r, c, cols):
    return r * (cols + 1) + c


def wool():
    """Grey wool that has sat in an office for years: a fine weave, darker seams and hem."""
    p = Paint('wool')
    x, y, z = p.axis('X'), p.axis('Y'), p.axis('Z')
    weave = p.times(p.math('SINE', p.times(p.add(x, y), 2600.0)), p.math('SINE', p.times(z, 2600.0)))
    soft = p.noise(30, 5, 0.6, 0.4)
    fine = p.noise(700, 2)
    color = p.mix(p.step(soft, 0.3, 0.72), srgb('#7b7871'), srgb('#96928a'))
    color = p.mix(p.times(p.step(fine, 0.4, 0.7), 0.35), color, srgb('#5f5c57'))
    side = p.math('ABSOLUTE', x)
    seam = p.math('MAXIMUM', p.step(p.math('ABSOLUTE', p.add(z, p.times(side, 0.05), -0.545)), 0.0022, 0.0010), p.step(p.math('ABSOLUTE', p.add(side, -0.242)), 0.0020, 0.0008), clamp=True)
    color = p.mix(p.times(seam, 0.5), color, srgb('#3c3a37'))
    return p.finish(color, 0.92, 0.0, p.add(p.times(weave, 0.3), p.times(fine, 0.5), p.times(soft, 1.5)), 0.0009)


# ---------------------------------------------------------------- one atlas


def bake(objects, group):
    names = ('color', 'normal', 'rough', 'metal', 'occlusion')
    pictures = {name: bpy.data.images.new(name, SIZE, SIZE, is_data=name != 'color') for name in names}
    materials = {m for obj in objects for m in obj.data.materials}
    targets = {}
    for material in materials:
        node = material.node_tree.nodes.new('ShaderNodeTexImage')
        material.node_tree.nodes.active = node
        targets[material] = node
    scene.render.bake.margin = max(4, SIZE // 128)
    scene.render.bake.use_clear = False

    def emit(material, key):
        """Show one value of the paint as light."""
        tree = material.node_tree
        socket = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED').inputs[key]
        out = next(n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL')
        lamp = tree.nodes.new('ShaderNodeEmission')
        if socket.is_linked:
            tree.links.new(socket.links[0].from_socket, lamp.inputs[0])
        elif socket.type == 'RGBA':
            lamp.inputs[0].default_value = socket.default_value
        else:
            lamp.inputs[0].default_value = (*[socket.default_value] * 3, 1)
        tree.links.new(lamp.outputs[0], out.inputs[0])

    def run(name, kind, samples):
        scene.cycles.samples = samples
        for material in materials:
            targets[material].image = pictures[name]
        for obj in objects:
            # (all of them stand in the same place: another one, of another atlas too, would leave its shadow on this one)
            for other in things:
                other.hide_render = other is not obj
            only(obj)
            bpy.ops.object.bake(type=kind)

    run('normal', 'NORMAL', 8)
    run('occlusion', 'AO', 64)
    for name, key in (('color', 'Base Color'), ('rough', 'Roughness'), ('metal', 'Metallic')):
        for material in materials:
            emit(material, key)
        run(name, 'EMIT', 4)
    for name, picture in pictures.items():
        picture.filepath_raw = os.path.join(OUT, f'items_{group}{name}.png')
        picture.file_format = 'PNG'
        picture.save()


def export(groups):
    """One material for each atlas; its pictures are put in by pack_items.mjs."""
    for name, objects in groups.items():
        shared = bpy.data.materials.new('items' + ('_' + name.rstrip('_') if name else ''))
        for obj in objects:
            obj.hide_render = False
            obj.data.materials.clear()
            obj.data.materials.append(shared)
            for polygon in obj.data.polygons:
                polygon.material_index = 0
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'items_raw.glb'), export_format='GLB', use_selection=True, export_yup=True, export_tangents=False)


def look(objects):
    """Each thing by itself under a soft lamp from above, larger than anyone at the table sees it."""
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.resolution_x = scene.render.resolution_y = 640
    scene.world = world = bpy.data.worlds.new('w')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.05, 0.06, 0.09, 1)
    lamp = bpy.data.lights.new('lamp', 'AREA')
    lamp.energy = 9
    lamp.size = 0.35
    lamp_at = link('lamp', lamp)
    lamp_at.location = (0.15, -0.25, 0.75)
    lamp_at.rotation_euler = Vector((-0.15, 0.25, -0.7)).to_track_quat('-Z', 'Y').to_euler()
    bpy.ops.mesh.primitive_plane_add(size=3)
    floor = bpy.context.object
    floor.data.materials.append(Paint('floor').finish((0.02, 0.02, 0.022), 0.25))
    camera = bpy.data.cameras.new('camera')
    camera.lens = 70
    eye = scene.camera = link('camera', camera)
    shots = {'fruit': [((0.05, -0.36, 0.16), 0.05), ((0.10, 0.34, 0.14), 0.05)], 'wok': [((0.32, -0.72, 0.5), 0.03)], 'seal': [((0.10, -0.33, 0.17), 0.036)],
             'roll': [((0.12, -0.42, 0.26), 0.045)], 'jammer': [((-0.10, -0.32, 0.22), 0.05), ((0.12, 0.26, 0.28), 0.05)], 'shredder': [((-0.13, -0.38, 0.36), 0.09), ((0.12, 0.34, 0.34), 0.09)],
             'urge': [((-0.16, -0.40, 0.26), 0.06), ((0.20, 0.36, 0.20), 0.06)], 'pen': [((-0.10, -0.36, 0.16), 0.068), ((0.10, 0.20, 0.36), 0.10)], 'jacket': [((0.25, 1.75, 1.25), 0.80), ((-1.1, 1.3, 1.35), 0.82)]}
    for name, views in shots.items():
        for i, (at, high) in enumerate(views):
            if WANTED and name not in WANTED:
                continue
            # (from behind: with the bite out)
            for obj in objects:
                obj.hide_render = not obj.name.startswith(name) or (obj.name == 'fruit_piece' and i == 1)
            eye.location = at
            lamp_at.location.z = 2.2 if name == 'jacket' else 0.75
            lamp_at.location.y = 0.6 if name == 'jacket' else -0.25
            lamp.energy = 60 if name == 'jacket' else 9
            lamp_at.rotation_euler = (Vector((0, 0, high)) - lamp_at.location).to_track_quat('-Z', 'Y').to_euler()
            eye.rotation_euler = (Vector((0, 0, high)) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
            scene.render.filepath = os.path.join(OUT, f'look_{name}{i}.png')
            bpy.ops.render.render(write_still=True)


WANTED = [name for name in ARGS if not name.startswith('--') and not name.isdigit()]
DESK = (make_urge, make_pen, make_jacket)
if WANTED:
    groups = {'desk_': [make() for make in DESK if make.__name__[5:] in WANTED]} if WANTED[0] in ('urge', 'pen', 'jacket') else {'more_': [make() for make in (make_roll, make_jammer, make_shredder)]}
else:
    fruit, piece = make_fruit()
    groups = {'': [fruit, piece, make_wok(), make_seal()], 'more_': [make_roll(), make_jammer(), make_shredder()], 'desk_': [make() for make in DESK]}
things = [thing for objects in groups.values() for thing in objects]
for thing in things:
    print('[items]', thing.name, len(thing.data.vertices), 'verts', sum(len(p.vertices) - 2 for p in thing.data.polygons), 'tris', [round(v, 4) for v in thing.dimensions])
if '--look' in ARGS:
    look(things)
else:
    for group, objects in groups.items():
        bake(objects, group)
    export(groups)
