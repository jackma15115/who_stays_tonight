# Builds the late-night office around the card table, bakes its lighting and exports it for the game.
#
#   blender --background --factory-startup --python pipeline/room/build_room.py -- [options]
#     --preview <png> [--view front|left|right|back|down|top] [--size W H] [--spp N]   path-traced picture from the player's seat
#     --bake [--lm 2048] [--bake-spp N]     bake the lightmap and export captures/wip/room/room_raw.glb, lightmap.png, room.json
#     --save <blend>                        keep the scene for inspection
#
# Game coordinates: the player sits at (0, -0.82) looking towards +z, their left is +x, y is up.
# Blender coordinates here: x = game x, y = -game z, z = up.  P(x, y, z) converts a game point.
import bpy, bmesh, sys, os, math, json, random, time
import numpy as np
from mathutils import Vector, Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from roomkit import *  # noqa: E402,F401,F403
import roomkit  # noqa: E402

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def option(name, count=1, default=None):
    if name not in ARGS:
        return default
    i = ARGS.index(name)
    values = ARGS[i + 1:i + 1 + count]
    return values[0] if count == 1 else values


WIP = os.path.join(ROOT, 'captures', 'wip', 'room')
os.makedirs(WIP, exist_ok=True)
PI = math.pi
T0 = time.time()


def log(*parts):
    print('[room %6.1fs]' % (time.time() - T0), *parts)
    sys.stdout.flush()


# ---------------------------------------------------------------- the room's measures (game coordinates)
X0, X1 = -6.0, 6.0
Z0, Z1 = -4.6, 7.2
H = 2.8
SILL, HEAD = 0.68, 2.52
LEFT_WINDOWS_FROM = 0.3        # the left wall (+x) is solid behind this z
BEAM_Z, BEAM_LOW, BEAM_DEPTH = 4.2, 2.2, 0.7
COLUMN = 0.66
COLUMNS = [(-2.3, 4.2), (2.3, 4.2), (-2.3, -2.6), (2.3, -2.6)]
TABLE_R, TABLE_H = 0.56, 0.74
SEAT_R, SEAT_H = 0.82, 0.455
SEAT_ANGLES = [0.0, 1.83, PI, -1.83]
KEY_HEIGHT = 2.25              # where the light itself is: well above the fitting, so the cone is steep and narrow
LAMP_LOW = 1.43                # the mouth of the lamp: seen from the player's seat, just clear of the top of the clock
LAMP_RADIUS = 0.055            # a black tube 11 cm across
GLASS_THICK = 0.012            # the table top
EYE = (0.0, 1.18, -0.65)

SCREEN_KINDS = ['alert', 'dashboard', 'code', 'stream', 'buildFailed', 'sheet', 'shop', 'video', 'stocks', 'chat', 'game', 'jobs', 'slides']
# the light each kind of screen throws on its desk (linear colour): what the drawn picture averages to, pushed a little
SCREEN_GLOW = {
    'alert': (0.60, 0.05, 0.03), 'dashboard': (0.06, 0.12, 0.30), 'code': (0.06, 0.10, 0.28), 'stream': (0.04, 0.22, 0.08),
    'buildFailed': (0.35, 0.07, 0.04), 'sheet': (0.75, 0.85, 0.75), 'shop': (0.95, 0.70, 0.50), 'video': (0.70, 0.42, 0.22),
    'stocks': (0.05, 0.25, 0.12), 'chat': (0.80, 0.85, 0.90), 'game': (0.50, 0.52, 0.55), 'jobs': (0.70, 0.80, 1.00), 'slides': (0.40, 0.40, 0.45),
}
SCREEN_BOOST = float(option('--screen-boost', default=4.0))
SKY_GLOW = (0.21, 0.25, 0.38)
SKY_BOOST = float(option('--sky-boost', default=3.0))
# a little light from everywhere, dimmed in corners and under things, so nothing in the room is lost in black
FILL = tuple(float(option('--fill', default=1.0)) * c for c in (0.05, 0.053, 0.061))
KEY_COLOR = srgb(0xffe2c6)       # a little warm against the cold room, no more
KEY_CANDELA = float(option('--key', default=7.0))
KEY_WATTS = KEY_CANDELA * 4 * PI * PI
# A narrow cone: the table whole, the faces in its edge (a third to a half of the light on the table, wherever a
# head is held), the shoulders in the last of it, the backs outside.
KEY_ANGLE, KEY_BLEND = 0.75, 0.55


def P(x, y, z):
    return Vector((x, -z, y))


def at(x, z, turn=0.0, y=0.0):
    """Where a prop stands: game position, turned about the vertical (0 faces +z, pi/2 faces +x)."""
    return Matrix.Translation(P(x, y, z)) @ rot_z(turn)


# ---------------------------------------------------------------- scene and collections
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def collection(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c


C_STATIC = collection('static')      # joined into the lightmapped room
C_SCREENS = collection('screens')    # lit monitor pictures, one mesh per kind in the end
C_EMIT = collection('emitters')      # light sources that exist only for the bake
C_PREVIEW = collection('preview')    # stand-ins for the game's drawn signs, only in preview pictures
C_DYNAMIC = collection('dynamic')    # exported on their own, lit in the game
C_MARK = collection('marks')         # anchors for the game's drawn content
C_PROTO = collection('protos')

PROTOS = []


def proto(ob):
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    C_PROTO.objects.link(ob)
    PROTOS.append(ob)
    return ob


COUNT = {}


def put(source, matrix, into=None):
    """One more copy of a prototype (sharing its mesh) at `matrix`."""
    sources = source if isinstance(source, (list, tuple)) else [source]
    out = []
    for s in sources:
        ob = bpy.data.objects.new(s.name, s.data)
        ob.matrix_world = matrix
        (into or C_STATIC).objects.link(ob)
        COUNT[s.name] = COUNT.get(s.name, 0) + 1
        out.append(ob)
    return out


def mark(name, x, y, z, turn):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.2
    e.matrix_world = Matrix.Translation(P(x, y, z)) @ rot_z(turn)
    C_MARK.objects.link(e)
    return e


# ---------------------------------------------------------------- materials
def tex(*parts):
    return os.path.join(TEXTURES, *parts)


def dl(*parts):
    return os.path.join(DOWNLOADS, *parts)


def own(*parts):
    """A picture drawn by this folder's own scripts (make_surfaces.mjs, make_decals.mjs, make_decals2.mjs)."""
    return os.path.join(HERE, 'tex', *parts)


# the carpet tiles, wall paint, ceiling tile, felt and leather are drawn by make_surfaces.mjs
carpet = textured('carpet', own('carpet.jpg'), rough=0.94, tint=(1.1, 1.12, 1.2))
plaster = textured('plaster', own('wall.jpg'), rough=0.9, tint=(0.28, 0.287, 0.30))
dado = textured('plaster_dado', own('wall.jpg'), rough=0.9, tint=(0.28, 0.287, 0.30))   # the lower wall: one paint with the upper now
plaster_dark = textured('plaster_dark', own('wall.jpg'), rough=0.9, tint=(0.052, 0.054, 0.058))   # charcoal: the beam and the columns
ceiling_mat = textured('ceiling', own('ceiling.jpg'), rough=0.95, tint=(0.50, 0.50, 0.52))
walnut = textured('walnut', dl('tex_walnut_veneer', 'walnut_veneer_diff.jpg'), rough=0.3, tint=(0.34, 0.24, 0.19))
felt = textured('felt', own('felt.jpg'), rough=0.95)
leather = textured('leather', own('leather.jpg'), rough=0.42)
fabric = textured('fabric', dl('tex_denim_fabric_05', 'denim_fabric_05_diff.jpg'), rough=0.95, tint=(0.30, 0.31, 0.35))
fabric_dark = textured('fabric_dark', dl('tex_denim_fabric_05', 'denim_fabric_05_diff.jpg'), rough=0.9, tint=(0.09, 0.09, 0.10))
fabric_rust = textured('fabric_rust', dl('tex_denim_fabric_05', 'denim_fabric_05_diff.jpg'), rough=0.95, tint=(0.46, 0.17, 0.10))
decals = textured('decals', own('decals.png'), rough=0.6)
decals_glow = textured('decals_glow', own('decals.png'), rough=0.6, emit=1.0)
decals2 = textured('decals2', own('decals2.png'), rough=0.6)
with open(own('decals.json')) as handle:
    DECALS = json.load(handle)
with open(own('decals2.json')) as handle:
    DECALS2 = json.load(handle)
# the relief of the surfaces the lamp reaches: the packer adds these pictures to the export
roomkit.MAPS.update({
    'carpet': {'normal': own('carpet_nor.png')},
    'plaster_dado': {'normal': own('wall_nor.png')},
    'felt': {'normal': own('felt_nor.png')},
    'walnut': {'normal': dl('tex_walnut_veneer', 'walnut_veneer_nor.jpg'), 'arm': dl('tex_walnut_veneer', 'walnut_veneer_arm.jpg')},
    'leather': {'normal': dl('tex_fabric_leather_02', 'fabric_leather_02_nor.jpg'), 'arm': dl('tex_fabric_leather_02', 'fabric_leather_02_arm.jpg')},
    'fabric': {'normal': dl('tex_denim_fabric_05', 'denim_fabric_05_nor.jpg')},
    'fabric_dark': {'normal': dl('tex_denim_fabric_05', 'denim_fabric_05_nor.jpg')},
    'fabric_rust': {'normal': dl('tex_denim_fabric_05', 'denim_fabric_05_nor.jpg')},
    'laminate': {'normal': dl('tex_black_walnut_veneer_01', 'black_walnut_veneer_01_nor.jpg'), 'arm': dl('tex_black_walnut_veneer_01', 'black_walnut_veneer_01_arm.jpg')},
})

frame_dark = flat('frame_dark', srgb(0x25272c), rough=0.45)
plastic_black = flat('plastic_black', srgb(0x25272b), rough=0.5)
laminate = textured('laminate', tex('black_walnut_veneer_01_diff.jpg'), rough=0.55, tint=(0.95, 0.9, 0.84))
plastic_white = flat('plastic_white', srgb(0xd6d4cc), rough=0.5)
plastic_grey = flat('plastic_grey', srgb(0x86888c), rough=0.55)
chrome = flat('chrome', srgb(0xb4b8be), rough=0.25)
alu = flat('alu', srgb(0x9c9fa3), rough=0.4)
tbar = flat('tbar', srgb(0xb2b0a8), rough=0.6)
blind = flat('blind', srgb(0x2e3137), rough=0.9)
ceramic = flat('ceramic', srgb(0xe4e0d6), rough=0.3)
bottle = flat('bottle', srgb(0x6fa3c8), rough=0.2)
glass_dark = flat('glass_dark', srgb(0x0b0d11), rough=0.12)
troffer_off = flat('troffer_off', srgb(0xa5a6a2), rough=0.6)
pot_mat = flat('pot', srgb(0x2f3034), rough=0.35)
soil = flat('soil', srgb(0x1d150f), rough=1.0)
canvas = flat('canvas', srgb(0x4d5a45), rough=0.95)
brass = flat('brass', srgb(0xc9a25a), rough=0.32, metal=1.0)
kraft = flat('kraft', srgb(0xb98d5a), rough=0.9)
shell_teal = flat('shell_teal', srgb(0x2c6a70), rough=0.38)
sticky = flat('sticky', srgb(0xf0cf45), rough=0.85)
# the card table and what stands at it: clear glass on black steel, meeting chairs, a black tube of a lamp
steel_black = flat('steel_black', srgb(0x1b1c1f), rough=0.55)
metal_steel = flat('metal_steel', srgb(0xaeb3b9), rough=0.34, metal=1.0)
metal_alu = flat('metal_alu', srgb(0xbfc3c8), rough=0.32, metal=1.0)
mesh_black = flat('mesh_black', srgb(0x111215), rough=0.85)
table_glass = flat('table_glass', srgb(0x9fd0c4), rough=0.06)
table_glass_edge = flat('table_glass_edge', srgb(0x2f9a88), rough=0.12)
lamp_body = flat('lamp_body', srgb(0x131315), rough=0.6)
cup_white = flat('cup_white', srgb(0xc9cbcc), rough=0.7)
cup_sleeve = flat('cup_sleeve', srgb(0x45484d), rough=0.9)
can_black = flat('can_black', srgb(0x17181b), rough=0.45)
can_stripe = flat('can_stripe', srgb(0x7fc4e8), rough=0.5)
washer_glow = flat('washer_glow', (0, 0, 0), emit=3.0, emit_color=srgb(0xd6e4ff))
# the rest of the room: a bare slab with its services hung under it, white desks on black frames, an unlit glass office
slab = textured('plaster_slab', own('wall.jpg'), rough=0.95, tint=(0.07, 0.073, 0.079))
accent = textured('plaster_accent', own('wall.jpg'), rough=0.9, tint=(0.035, 0.07, 0.115))   # one wall in a deep cold blue
desk_white = flat('desk_white', srgb(0xd4d7da), rough=0.6)
desk_dark = flat('desk_dark', srgb(0x1c1e22), rough=0.36)
leather_black = flat('leather_black', srgb(0x15161a), rough=0.4)
duct_mat = flat('duct', srgb(0x70757c), rough=0.55)
tray_mat = flat('tray', srgb(0x3a3d42), rough=0.6)
sofa_mat = flat('sofa', srgb(0x566070), rough=0.92)
cot_cloth = flat('cot_cloth', srgb(0x24272c), rough=0.9)
sleeping_bag = flat('sleeping_bag', srgb(0x6f87a6), rough=0.75)
pack_grey = flat('pack_grey', srgb(0x5b6068), rough=0.8)
pack_pale = flat('pack_pale', srgb(0x9a9fa6), rough=0.8)
camera_white = flat('camera_white', srgb(0xc4c8cc), rough=0.45)
office_glass = flat('office_glass', srgb(0x0d1218), rough=0.1)
# the linear fittings: two left on behind the player, one far off whose driver is failing (baked into a map of its
# own, which the game fades in and out), the rest dark
LINEAR = float(option('--linear', default=80.0))
linear_glow = flat('linear_glow', (0, 0, 0), emit=LINEAR, emit_color=srgb(0xdfe8ff))
linear_flicker = flat('linear_flicker_glow', (0, 0, 0), emit=LINEAR, emit_color=srgb(0xdfe8ff))
principled(linear_flicker).inputs['Emission Strength'].default_value = 0.0
linear_off = flat('linear_off', srgb(0x7d8187), rough=0.5)
fridge_glow = flat('fridge_glow', (0, 0, 0), emit=float(option('--fridge', default=0.8)), emit_color=srgb(0xcfe0ff))
camera_led = flat('camera_led_glow', (0, 0, 0), emit=1.0, emit_color=(1.0, 0.04, 0.02))
phone_glow = flat('phone_glow', (0, 0, 0), emit=float(option('--phone', default=6.0)), emit_color=srgb(0xdfe8ff))
# the two ceiling panels left on, and the one whose tube is failing: the drawn fitting shines by its own picture.
# The failing one is dark in the room's lightmap and baked into a map of its own, which the game fades in and out.
TROFFER = float(option('--troffer', default=7.0)) * 1.65
troffer_glow = textured('troffer_glow', own('decals2.png'), rough=0.6, emit=TROFFER)
troffer_flicker = textured('troffer_flicker', own('decals2.png'), rough=0.6, emit=TROFFER)
principled(troffer_flicker).inputs['Emission Strength'].default_value = 0.0
lamp_glow = flat('lamp_glow', (0, 0, 0), emit=6.0, emit_color=srgb(0xffd6a0))
lamp_shade = flat('lamp_shade', srgb(0x1c4634), rough=0.3)
lamp_inner = flat('lamp_inner', (0, 0, 0), emit=1.0, emit_color=srgb(0xffd9b0))
lamp_cord = flat('lamp_cord', srgb(0x151515), rough=0.6)
desk_glow = flat('desk_glow', (0, 0, 0), emit=3.0, emit_color=srgb(0xffd9a8))
bulb_off = flat('bulb_off', srgb(0xcfcabd), rough=0.4)
skyline = flat('skyline', (0, 0, 0), emit=SKY_BOOST, emit_color=SKY_GLOW)
caster = flat('caster', (0.2, 0.2, 0.2))
SCREEN_MATS = {k: flat('screen_' + k, (0, 0, 0), emit=SCREEN_BOOST, emit_color=SCREEN_GLOW[k]) for k in SCREEN_KINDS}
tv_glow = flat('tv_glow', (0, 0, 0), emit=1.6, emit_color=(0.12, 0.15, 0.32))
pv_banner = flat('pv_banner', (0, 0, 0), emit=0.62, emit_color=(0.45, 0.03, 0.03))
pv_paper = flat('pv_paper', (0, 0, 0), emit=0.62, emit_color=(0.60, 0.60, 0.58))
pv_poster = flat('pv_poster', (0, 0, 0), emit=0.62, emit_color=(0.30, 0.10, 0.08))
pv_clock = flat('pv_clock', (0, 0, 0), emit=0.8, emit_color=(0.75, 0.74, 0.70))


def rect(name):
    """A decal's corner coordinates in its sheet: u0, v0 (bottom), u1, v1 (top)."""
    sheet = DECALS if name in DECALS['rects'] else DECALS2
    x, y, w, h = sheet['rects'][name]
    s = sheet['size']
    inset = 0.6
    return ((x + inset) / s, 1 - (y + h - inset) / s, (x + w - inset) / s, 1 - (y + inset) / s)


def sheet_of(name):
    """The material of the sheet a decal is drawn on."""
    return decals if name in DECALS['rects'] else decals2


def uv4(r):
    return [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])]


def front_quad(b, material, w, h, centre, name, y=0.0, m=None):
    """A decal on a face that looks towards -y."""
    cx, cz = centre
    corners = [(cx - w / 2, y, cz - h / 2), (cx + w / 2, y, cz - h / 2), (cx + w / 2, y, cz + h / 2), (cx - w / 2, y, cz + h / 2)]
    b.quad(material, corners, uv4(rect(name)) if name else None, m)


def top_quad(b, material, w, d, centre, z, name, m=None):
    """A decal on a face that looks up; its picture's bottom edge is towards -y."""
    cx, cy = centre
    corners = [(cx - w / 2, cy - d / 2, z), (cx + w / 2, cy - d / 2, z), (cx + w / 2, cy + d / 2, z), (cx - w / 2, cy + d / 2, z)]
    b.quad(material, corners, uv4(rect(name)) if name else None, m)


# ---------------------------------------------------------------- modelled props (each faces -y, stands on z = 0)
MONITOR_TILT = rot_x(-0.09)
MONITOR_PANEL = move(0, 0.0, 0.315) @ MONITOR_TILT
SCREEN_W, SCREEN_H = 0.518, 0.324


def make_monitor():
    b = Builder()
    b.box(plastic_black, (0.55, 0.022, 0.352), (0, 0, 0), bevel=0.004, m=MONITOR_PANEL)
    b.box(plastic_black, (0.36, 0.03, 0.23), (0, 0.022, 0), bevel=0.012, m=MONITOR_PANEL)
    r = rect('monitorBack')
    y = 0.0375
    b.quad(decals, [(0.15, y, -0.075), (-0.15, y, -0.075), (-0.15, y, 0.075), (0.15, y, 0.075)], uv4(r), MONITOR_PANEL)
    # on an arm: a post clamped to the desk behind it, a short link to the back of the panel
    b.cyl(steel_black, 0.016, 0.016, 0.37, (0, 0.115, 0.185), segs=8)
    b.box(steel_black, (0.07, 0.06, 0.02), (0, 0.115, 0.01), bevel=0.004)
    b.box(steel_black, (0.036, 0.1, 0.03), (0, 0.075, 0.33), bevel=0.006)
    # a dark sheet behind the picture, so a switched-off screen is still a screen
    y = -0.0112
    b.quad(glass_dark, [(-0.262, y, -0.165), (0.262, y, -0.165), (0.262, y, 0.165), (-0.262, y, 0.165)], None, MONITOR_PANEL)
    return b.finish('monitor')


def make_screen(kind):
    b = Builder()
    y = -0.0125
    w, h = SCREEN_W / 2, SCREEN_H / 2
    b.quad(SCREEN_MATS[kind], [(-w, y, -h), (w, y, -h), (w, y, h), (-w, y, h)], [(0, 0), (1, 0), (1, 1), (0, 1)], MONITOR_PANEL)
    return b.finish('screen_' + kind, weighted=False, lightmap=False)


def make_keyboard():
    b = Builder()
    b.box(plastic_black, (0.44, 0.14, 0.018), (0, 0, 0.011), bevel=0.004)
    top_quad(b, decals, 0.43, 0.13, (0, 0), 0.0203, 'keyboard')
    return b.finish('keyboard')


def make_mouse():
    b = Builder()
    b.ball(plastic_black, 0.03, (0, 0, 0.014), scale=(1.0, 1.75, 0.62), u=10, v=6)
    return b.finish('mouse', weighted=False)


def make_tower():
    b = Builder()
    b.box(plastic_black, (0.2, 0.45, 0.42), (0, 0, 0.215), bevel=0.006)
    front_quad(b, decals, 0.19, 0.405, (0, 0.2125), 'tower', y=-0.2255)
    return b.finish('tower')


def make_chair(arms):
    b = Builder()
    s = SEAT_H
    for i in range(5):
        m = move(0, 0.02, 0) @ rot_z(i / 5 * 2 * PI + 0.3)
        b.box(plastic_black, (0.045, 0.29, 0.028), (0, 0.155, 0.072), bevel=0.006, m=m)
        b.cyl(plastic_black, 0.026, 0.026, 0.022, (0, 0.285, 0.027), segs=8, rot=rot_y(PI / 2), m=m)
    b.cyl(plastic_black, 0.046, 0.04, 0.06, (0, 0.02, 0.085), segs=10)
    b.cyl(plastic_black, 0.031, 0.031, 0.13, (0, 0.02, 0.17), segs=10)
    b.cyl(chrome, 0.019, 0.019, s - 0.3, (0, 0.02, (s - 0.07 + 0.23) / 2), segs=8)
    b.box(plastic_black, (0.2, 0.25, 0.035), (0, 0.03, s - 0.085), bevel=0.008)
    b.box(fabric, (0.48, 0.46, 0.07), (0, 0.02, s - 0.035), bevel=0.026, segs=2)
    b.box(plastic_black, (0.075, 0.03, 0.42), (0, 0.268, s + 0.1), bevel=0.008, rot=rot_x(-0.2))
    b.box(fabric, (0.45, 0.055, 0.5), (0, 0.27, s + 0.33), bevel=0.022, segs=2, rot=rot_x(-0.14))
    if arms:
        for side in (-1, 1):
            b.box(plastic_black, (0.03, 0.05, 0.2), (side * 0.262, 0.06, s + 0.07), bevel=0.006)
            b.box(plastic_black, (0.06, 0.25, 0.026), (side * 0.262, 0.04, s + 0.182), bevel=0.01)
    return b.finish('chair_arms' if arms else 'chair', uv_scale=3.0)


CHAIR_BACK = 0.385   # the middle of a meeting chair's back, above its seat


def make_meeting_chair():
    """A meeting chair: mesh back in a slim frame, a thin seat, a polished five-star base.

    The seat, the column and the star keep the measures of the desk chair: the players' legs are posed round them.
    The back is carried by two arms from under the sides of the seat, so that between the seat and the back there is
    an open gap 12 cm high and 40 cm wide, nothing in the middle of it (a costume's tail goes out through it).
    """
    b = Builder()
    s = SEAT_H
    for i in range(5):
        m = move(0, 0.02, 0) @ rot_z(i / 5 * 2 * PI + 0.3)
        b.box(metal_alu, (0.038, 0.27, 0.02), (0, 0.16, 0.068), bevel=0.007, rot=rot_x(-0.07), m=m)
        b.cyl(plastic_black, 0.011, 0.011, 0.028, (0, 0.285, 0.05), segs=8, m=m)
        for side in (-1, 1):
            b.cyl(plastic_black, 0.026, 0.026, 0.013, (side * 0.012, 0.285, 0.026), segs=10, rot=rot_y(PI / 2), m=m)
    b.cyl(metal_alu, 0.05, 0.038, 0.05, (0, 0.02, 0.08), segs=12)
    b.cyl(plastic_black, 0.028, 0.028, 0.12, (0, 0.02, 0.165), segs=10)
    b.cyl(chrome, 0.018, 0.018, s - 0.3, (0, 0.02, (s - 0.07 + 0.23) / 2), segs=8)
    b.box(plastic_black, (0.2, 0.25, 0.035), (0, 0.03, s - 0.085), bevel=0.008)
    b.box(plastic_black, (0.47, 0.45, 0.024), (0, 0.02, s - 0.056), bevel=0.011)
    b.box(fabric_dark, (0.48, 0.46, 0.046), (0, 0.02, s - 0.023), bevel=0.02, segs=2)
    # the back: an arm up each side from under the seat, a frame of bent tube, the mesh stretched in it, a bar across the small of the back
    for side in (-1, 1):
        b.tube(plastic_black, [(side * 0.19, 0.08, s - 0.058), (side * 0.205, 0.2, s - 0.058), (side * 0.222, 0.262, s - 0.03), (side * 0.224, 0.272, s + 0.05), (side * 0.216, 0.262, s + 0.21)], 0.012, segs=6)
    back = move(0, 0.285, s + CHAIR_BACK) @ rot_x(-0.13)
    w, h, r = 0.215, 0.25, 0.06
    outline = []
    for cx, cz, a0 in ((w - r, h - r, 0.0), (-(w - r), h - r, PI / 2), (-(w - r), -(h - r), PI), (w - r, -(h - r), 3 * PI / 2)):
        for k in range(5):
            a = a0 + k / 4 * PI / 2
            outline.append((cx + r * math.cos(a), 0.0, cz + r * math.sin(a)))
    outline.append(outline[0])
    b.tube(plastic_black, outline, 0.011, segs=6, m=back)
    b.box(mesh_black, (2 * w - 0.02, 0.004, 2 * h - 0.02), (0, 0.0, 0), m=back)
    b.box(plastic_black, (2 * w - 0.03, 0.02, 0.05), (0, 0.004, -0.13), bevel=0.008, m=back)
    return b.finish('meeting_chair', uv_scale=3.0)


TABLE_FEET = (0.915, 2.486, -0.915, -2.486)   # between the seats, as seat angles
TABLE_BASE = []   # the base as boxes, for the game's check that no leg passes through it


def make_table():
    """The card table's base, in black steel: one slim column (5 cm: from the player's seat it stands in the gap
    between the knees of the player opposite and hides nobody's lap), four flat feet on the floor between the seats,
    and over them four flat arms under the glass, each ending in a pad.
    """
    b = Builder()
    under = TABLE_H - GLASS_THICK
    b.cyl(steel_black, 0.027, 0.027, under - 0.05, (0, 0, (under + 0.05) / 2 - 0.012), segs=24)
    b.lathe(steel_black, [(0.0, 0.006), (0.07, 0.006), (0.07, 0.022), (0.042, 0.036), (0.027, 0.04)], segs=24)
    b.lathe(steel_black, [(0.027, under - 0.03), (0.044, under - 0.024), (0.044, under - 0.008), (0.0, under - 0.008)], segs=24)
    TABLE_BASE.append({'name': 'column', 'centre': [0, round(under / 2, 4), 0], 'half': [0.027, round(under / 2, 4), 0.027], 'turn': 0})
    TABLE_BASE.append({'name': 'hub', 'centre': [0, 0.02, 0], 'half': [0.07, 0.02, 0.07], 'turn': 0})
    for phi in TABLE_FEET:
        m = rot_z(-phi)
        x, z = math.sin(phi), -math.cos(phi)
        turn = round(math.atan2(x, z), 4)
        # a flat foot on the floor, on a steel glide
        b.box(steel_black, (0.05, 0.37, 0.013), (0, 0.245, 0.0145), bevel=0.004, m=m)
        b.cyl(plastic_black, 0.02, 0.02, 0.008, (0, 0.405, 0.004), segs=12, m=m)
        TABLE_BASE.append({'name': 'foot', 'centre': [round(x * 0.245, 4), 0.0105, round(z * 0.245, 4)], 'half': [0.025, 0.0105, 0.19], 'turn': turn})
        # an arm under the glass, its pad against it
        b.box(steel_black, (0.032, 0.26, 0.011), (0, 0.17, under - 0.0135), bevel=0.003, m=m)
        b.cyl(plastic_black, 0.022, 0.022, 0.008, (0, 0.28, under - 0.004), segs=14, m=m)
        TABLE_BASE.append({'name': 'arm', 'centre': [round(x * 0.175, 4), round(under - 0.0095, 4), round(z * 0.175, 4)], 'half': [0.024, 0.0095, 0.135], 'turn': turn})
    return b.finish('table', uv_scale=1.6)


def make_glass():
    """The table top: clear glass 12 mm thick, its edge polished. The game draws it (see Room.ts); it is not baked."""
    b = Builder()
    h, r = TABLE_H, TABLE_R
    b.lathe(table_glass, [(r - 0.0015, h), (0.0, h)], segs=72, uv='planar', span=2 * r)
    b.lathe(table_glass_edge, [(r - 0.0015, h - GLASS_THICK), (r, h - GLASS_THICK + 0.0015), (r, h - 0.0015), (r - 0.0015, h)], segs=72)
    return b.finish('glass', weighted=False, lightmap=False)


def make_desk_top():
    b = Builder()
    b.box(laminate, (1.53, 0.75, 0.02), (0, 0, TABLE_H + 0.009), bevel=0.005)
    return b.finish('desk_top', uv_scale=1.4)


def make_bin():
    b = Builder()
    b.cyl(plastic_black, 0.105, 0.135, 0.3, (0, 0, 0.15), segs=12, bevel=0.006)
    b.cyl(glass_dark, 0.12, 0.12, 0.004, (0, 0, 0.3005), segs=12)
    b.ball(plastic_white, 0.045, (0.03, -0.01, 0.3), scale=(1, 0.9, 0.7), u=7, v=5)
    return b.finish('bin', weighted=False)


def make_mug():
    b = Builder()
    b.cyl(ceramic, 0.037, 0.04, 0.09, (0, 0, 0.045), segs=12, bevel=0.003)
    top_quad(b, decals, 0.052, 0.052, (0, 0), 0.0905, 'coffee')
    b.box(ceramic, (0.012, 0.032, 0.05), (0.048, 0, 0.047), bevel=0.005)
    return b.finish('mug', weighted=False)


def make_noodles(segs=14, name='noodles'):
    b = Builder()
    r1, r2, h = 0.044, 0.057, 0.105
    r = rect('noodles')
    for i in range(segs):
        a0, a1 = i / segs * 2 * PI, (i + 1) / segs * 2 * PI
        u0 = r[0] + (r[2] - r[0]) * i / segs
        u1 = r[0] + (r[2] - r[0]) * (i + 1) / segs
        b.quad(decals, [(r1 * math.cos(a0), r1 * math.sin(a0), 0), (r1 * math.cos(a1), r1 * math.sin(a1), 0), (r2 * math.cos(a1), r2 * math.sin(a1), h), (r2 * math.cos(a0), r2 * math.sin(a0), h)],
               [(u0, r[1]), (u1, r[1]), (u1, r[3]), (u0, r[3])])
    top_quad(b, decals, 0.08, 0.08, (0, 0), h, 'lid')
    b.box(plastic_white, (0.012, 0.16, 0.004), (0.02, 0.0, h + 0.004), rot=rot_z(0.5))
    return b.finish(name, weighted=False, weld=True)


def make_tub(segs=10):
    """A tub of instant noodles gone cold: plain, a grey band round it, the fork left in."""
    b = Builder()
    r1, r2, h = 0.044, 0.057, 0.105
    b.cyl(pack_pale, r1, r2, h, (0, 0, h / 2), segs=segs)
    b.cyl(pack_grey, r1 + 0.0055, r1 + 0.0105, 0.034, (0, 0, 0.05), segs=segs, cap=False)
    b.cyl(cup_white, r2 + 0.002, r2 + 0.002, 0.004, (0, 0, h + 0.002), segs=segs)
    b.box(plastic_white, (0.012, 0.16, 0.004), (0.02, 0.0, h + 0.006), rot=rot_z(0.5))
    return b.finish('tub', weighted=False)


def make_dispenser():
    b = Builder()
    b.box(plastic_white, (0.32, 0.33, 0.98), (0, 0, 0.49), bevel=0.016, segs=2)
    front_quad(b, decals, 0.29, 0.372, (0, 0.76), 'dispenser', y=-0.1658)
    b.cyl(bottle, 0.05, 0.13, 0.06, (0, 0, 1.01), segs=14)
    b.cyl(bottle, 0.13, 0.13, 0.3, (0, 0, 1.19), segs=14, bevel=0.02)
    for k in range(3):
        b.cyl(bottle, 0.134, 0.134, 0.012, (0, 0, 1.1 + k * 0.08), segs=14, cap=False)
    return b.finish('dispenser')


def make_printer():
    b = Builder()
    b.box(plastic_white, (0.6, 0.58, 0.7), (0, 0, 0.4), bevel=0.012)
    for k in range(3):
        b.box(plastic_grey, (0.56, 0.02, 0.19), (0, -0.295, 0.17 + k * 0.215), bevel=0.006)
        b.box(plastic_black, (0.16, 0.012, 0.03), (0, -0.305, 0.215 + k * 0.215), bevel=0.004)
    for sx in (-0.26, 0.26):
        for sy in (-0.24, 0.24):
            b.cyl(plastic_black, 0.03, 0.03, 0.05, (sx, sy, 0.025), segs=8)
    b.box(glass_dark, (0.46, 0.4, 0.1), (0, -0.1, 0.8))
    b.box(plastic_white, (0.62, 0.6, 0.14), (0, 0, 0.92), bevel=0.012)
    b.box(plastic_grey, (0.52, 0.42, 0.07), (0.02, 0.06, 1.025), bevel=0.014)
    b.box(plastic_white, (0.36, 0.2, 0.012), (0.02, -0.02, 1.066), bevel=0.004, rot=rot_x(0.12))
    m = move(0.0, -0.33, 0.93) @ rot_x(0.9)
    b.box(plastic_black, (0.44, 0.11, 0.03), (0, 0, 0), bevel=0.006, m=m)
    b.quad(decals_glow, [(-0.21, -0.05, 0.0155), (0.21, -0.05, 0.0155), (0.21, 0.05, 0.0155), (-0.21, 0.05, 0.0155)], uv4(rect('panel')), m)
    return b.finish('printer')


def make_pot(radius, height):
    b = Builder()
    b.cyl(pot_mat, radius * 0.78, radius, height, (0, 0, height / 2), segs=18, bevel=0.008)
    b.cyl(pot_mat, radius * 1.04, radius * 1.04, 0.03, (0, 0, height - 0.015), segs=18, bevel=0.006)
    b.cyl(soil, radius * 0.9, radius * 0.9, 0.006, (0, 0, height + 0.001), segs=18)
    return b.finish('pot_%d' % round(radius * 100), weighted=False)


def make_door():
    b = Builder()
    w, h = 0.94, 2.08
    b.box(frame_dark, (0.08, 0.1, h + 0.08), (-w / 2 - 0.04, -0.03, (h + 0.08) / 2), bevel=0.006)
    b.box(frame_dark, (0.08, 0.1, h + 0.08), (w / 2 + 0.04, -0.03, (h + 0.08) / 2), bevel=0.006)
    b.box(frame_dark, (w + 0.16, 0.1, 0.08), (0, -0.03, h + 0.04), bevel=0.006)
    b.box(desk_dark, (w, 0.045, h), (0, -0.03, h / 2), bevel=0.004)
    b.box(plastic_black, (0.05, 0.02, 0.11), (-0.66, -0.01, 1.12), bevel=0.004)   # the card reader beside it
    b.box(frame_dark, (0.26, 0.012, 0.96), (0.22, -0.056, 1.42), bevel=0.004)
    b.quad(glass_dark, [(0.12, -0.0625, 0.97), (0.32, -0.0625, 0.97), (0.32, -0.0625, 1.87), (0.12, -0.0625, 1.87)])
    b.box(frame_dark, (w - 0.04, 0.006, 0.24), (0, -0.054, 0.14))
    b.box(chrome, (0.05, 0.012, 0.2), (-0.36, -0.058, 1.02), bevel=0.004)
    b.cyl(chrome, 0.011, 0.011, 0.06, (-0.36, -0.09, 1.05), segs=8, rot=rot_x(PI / 2))
    b.box(chrome, (0.14, 0.02, 0.022), (-0.31, -0.115, 1.05), bevel=0.006)
    return b.finish('door', uv_scale=1.2)


def make_exit():
    b = Builder()
    b.box(plastic_black, (0.47, 0.05, 0.17), (0, 0, 0), bevel=0.006)
    front_quad(b, decals_glow, 0.45, 0.15, (0, 0), 'exit', y=-0.0256)
    return b.finish('exit_sign')


def make_whiteboard():
    """A glass writing board: a sheet of dark back-painted glass held off the wall on four steel buttons."""
    b = Builder()
    w, h = 2.4, 1.2
    b.box(glass_dark, (w, 0.006, h), (0, -0.005, 0))
    for sx in (-1, 1):
        b.box(table_glass_edge, (0.006, 0.008, h + 0.012), (sx * (w / 2 + 0.003), -0.005, 0))
    for sz in (-1, 1):
        b.box(table_glass_edge, (w, 0.008, 0.006), (0, -0.005, sz * (h / 2 + 0.003)))
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.cyl(metal_steel, 0.014, 0.014, 0.022, (sx * (w / 2 - 0.07), -0.012, sz * (h / 2 - 0.07)), segs=12, rot=rot_x(PI / 2))
    b.box(metal_steel, (0.5, 0.05, 0.008), (0.6, -0.028, -h / 2 - 0.05))
    for k, colour in enumerate((plastic_black, plastic_white, plastic_black)):
        b.cyl(colour, 0.008, 0.008, 0.13, (0.45 + k * 0.15, -0.03, -h / 2 - 0.038), segs=6, rot=rot_y(PI / 2))
    return b.finish('whiteboard_frame')


def make_tv():
    b = Builder()
    b.box(plastic_black, (1.66, 0.05, 0.96), (0, 0.026, 0), bevel=0.008)
    b.box(plastic_black, (0.5, 0.06, 0.3), (0, 0.07, 0), bevel=0.01)
    b.quad(glass_dark, [(-0.81, -0.0005, -0.46), (0.81, -0.0005, -0.46), (0.81, -0.0005, 0.46), (-0.81, -0.0005, 0.46)])
    return b.finish('tv_body')


def make_campbed():
    """A camp bed with a sleeping bag on it, its top thrown back, and somebody's slippers beside it."""
    b = Builder()
    w, l, h = 0.66, 1.86, 0.36
    for sy in (-1, 1):
        b.cyl(steel_black, 0.014, 0.014, w + 0.02, (0, sy * (l / 2), h), segs=8, rot=rot_y(PI / 2))
    for sx in (-1, 1):
        b.cyl(steel_black, 0.014, 0.014, l, (sx * w / 2, 0, h), segs=8, rot=rot_x(PI / 2))
    for sy in (-0.62, 0.0, 0.62):
        for lean in (-1, 1):
            b.cyl(steel_black, 0.011, 0.011, 0.8, (0, sy, h / 2), segs=6, rot=rot_y(lean * 1.12))
    b.box(cot_cloth, (w - 0.02, l - 0.03, 0.012), (0, 0, h + 0.002), bevel=0.004)
    # the bag: flat where nobody lies in it, bunched towards the head, a fold thrown back
    b.ball(sleeping_bag, 0.3, (0, 0.06, h + 0.06), scale=(0.95, 2.7, 0.24), u=14, v=8)
    b.ball(sleeping_bag, 0.2, (0.03, -0.68, h + 0.075), scale=(1.2, 0.8, 0.42), u=10, v=6)
    b.ball(sleeping_bag, 0.2, (-0.12, -0.25, h + 0.1), scale=(1.0, 1.3, 0.3), u=10, v=6, rot=rot_z(0.5))
    b.box(pack_pale, (0.36, 0.24, 0.07), (0.02, -0.76, h + 0.15), bevel=0.03, segs=2, rot=rot_z(0.12))
    # a phone left on it, charging, its screen on: the only light the bed has
    m = move(0.2, -0.38, h + 0.115) @ rot_z(0.4) @ rot_y(0.5)   # its screen tipped towards the room
    b.box(plastic_black, (0.075, 0.155, 0.009), (0, 0, 0), bevel=0.003, m=m)
    b.quad(phone_glow, [(-0.033, -0.072, 0.0048), (0.033, -0.072, 0.0048), (0.033, 0.072, 0.0048), (-0.033, 0.072, 0.0048)], None, m)
    for k in range(2):
        b.box(pack_grey, (0.095, 0.25, 0.035), (w / 2 + 0.17 + k * 0.13, -0.45 + k * 0.05, 0.02), bevel=0.014, rot=rot_z(0.2 - k * 0.5))
    return b.finish('campbed', uv_scale=2.0)


def make_washer(length):
    """A linear wall washer: a slim black profile held off the wall on thin arms, its strip of light on the underside."""
    b = Builder()
    arms = max(2, round(length / 1.1) + 1)
    for i in range(arms):
        sx = (i / (arms - 1) - 0.5) * (length - 0.16)
        b.box(frame_dark, (0.012, 0.1, 0.012), (sx, -0.05, 0.004))
    b.box(frame_dark, (length, 0.032, 0.03), (0, -0.1, 0.0), bevel=0.004)
    b.quad(washer_glow, [(-length / 2 + 0.02, -0.11, -0.0155), (length / 2 - 0.02, -0.11, -0.0155), (length / 2 - 0.02, -0.09, -0.0155), (-length / 2 + 0.02, -0.09, -0.0155)], facing=(0, 0, -1))
    return b.finish('washer')


# ---------------------------------------------------------------- what a long night leaves about
def wrap(b, material, name, r1, r2, z0, z1, segs=16, m=None):
    """A printed band once round a cup or a can: radius r1 at z0, r2 at z1."""
    r = rect(name)
    for i in range(segs):
        a0, a1 = i / segs * 2 * PI, (i + 1) / segs * 2 * PI
        u0 = r[0] + (r[2] - r[0]) * i / segs
        u1 = r[0] + (r[2] - r[0]) * (i + 1) / segs
        b.quad(material, [(r1 * math.cos(a0), r1 * math.sin(a0), z0), (r1 * math.cos(a1), r1 * math.sin(a1), z0), (r2 * math.cos(a1), r2 * math.sin(a1), z1), (r2 * math.cos(a0), r2 * math.sin(a0), z1)],
               [(u0, r[1]), (u1, r[1]), (u1, r[3]), (u0, r[3])], m)


def make_paper_cup(segs=16, name='paper_cup'):
    """A takeaway coffee in its sleeve."""
    b = Builder()
    r1, r2, h = 0.029, 0.041, 0.112
    b.lathe(plastic_white, [(0.0, 0.0), (r1, 0.0), (r2, h)], segs=segs)
    wrap(b, decals2, 'coffeeCup', 0.0330, 0.0392, 0.03, 0.088, segs=segs)
    b.lathe(plastic_black, [(r2 + 0.0015, h - 0.004), (r2 + 0.0025, h + 0.003), (r2 - 0.004, h + 0.011), (r2 - 0.012, h + 0.011), (r2 - 0.014, h + 0.008), (0.0, h + 0.008)], segs=segs)
    return b.finish(name, weighted=False, weld=True)


def make_tea_cup():
    """Milk tea: a tall cup in its printed wrap, sealed, with a fat straw."""
    b = Builder()
    r1, r2, h = 0.030, 0.045, 0.142
    b.lathe(plastic_white, [(0.0, 0.0), (r1, 0.0), (r2, h)], segs=16)
    wrap(b, decals2, 'teaCup', r1 + 0.0006, r1 + (r2 - r1) * 0.86 + 0.0006, 0.0, h * 0.86)
    b.lathe(decals2, [(r2, h), (0.0, h)], segs=16, uv='planar', span=2 * r2, into=rect('cupLid'))
    b.cyl(plastic_black, 0.0055, 0.0055, 0.2, (0.012, 0.0, h + 0.03), segs=6, rot=rot_y(0.2))
    return b.finish('tea_cup', weighted=False, weld=True)


def make_can():
    """An energy drink."""
    b = Builder()
    r, h = 0.0265, 0.134
    b.lathe(alu, [(0.0, 0.0), (r - 0.004, 0.0), (r, 0.006), (r, h - 0.008), (r - 0.003, h)], segs=14)
    wrap(b, decals2, 'energyCan', r + 0.0005, r + 0.0005, 0.006, h - 0.008, segs=14)
    b.lathe(decals2, [(r - 0.003, h), (0.0, h - 0.002)], segs=14, uv='planar', span=2 * (r - 0.003), into=rect('canTop'))
    return b.finish('can', weighted=False, weld=True)


def make_coffee(segs=32):
    """A takeaway coffee gone cold: a plain cup, a grey sleeve, a black lid."""
    b = Builder()
    r1, r2, h = 0.029, 0.041, 0.112
    b.lathe(cup_white, [(0.0, 0.0), (r1, 0.0), (r2, h)], segs=segs)
    b.lathe(cup_sleeve, [(0.0326, 0.03), (0.0340, 0.031), (0.0400, 0.087), (0.0390, 0.088)], segs=segs)
    b.lathe(plastic_black, [(r2 + 0.0015, h - 0.004), (r2 + 0.0025, h + 0.003), (r2 - 0.004, h + 0.011), (r2 - 0.012, h + 0.011), (r2 - 0.014, h + 0.008), (0.0, h + 0.008)], segs=segs)
    return b.finish('coffee', weighted=False, weld=True)


def make_energy_can(segs=24, name='energy_can'):
    """An energy drink: a slim matt-black can with one cold stripe and no name."""
    b = Builder()
    r, h = 0.0265, 0.135
    b.lathe(metal_alu, [(0.0, 0.0), (r - 0.005, 0.0), (r - 0.001, 0.007)], segs=segs)
    b.lathe(can_black, [(r - 0.001, 0.007), (r, 0.012), (r, h - 0.014), (r - 0.002, h - 0.008)], segs=segs)
    b.lathe(can_stripe, [(r + 0.0003, 0.046), (r + 0.0003, 0.058)], segs=segs)
    b.lathe(metal_alu, [(r - 0.002, h - 0.008), (r - 0.0035, h), (r - 0.006, h - 0.0015), (0.0, h - 0.0015)], segs=segs)
    b.box(metal_alu, (0.011, 0.02, 0.001), (0, 0.005, h - 0.001))
    return b.finish(name, weighted=False, weld=True)


def make_sticky_pad():
    """A pad of sticky notes with tonight's reminder on top, and the pen that wrote it."""
    b = Builder()
    b.box(sticky, (0.076, 0.076, 0.011), (0, 0, 0.0055))
    top_quad(b, decals2, 0.075, 0.075, (0, 0), 0.0112, 'stickies')
    b.cyl(plastic_black, 0.0042, 0.0042, 0.138, (0.058, 0.006, 0.0042), segs=6, rot=rot_x(PI / 2))
    return b.finish('sticky_pad', weighted=False)


def make_receipt():
    """The takeaway's slip of thermal paper, one end still curling."""
    b = Builder()
    w, l, steps = 0.05, 0.12, 6
    r = rect('receipt')
    for i in range(steps):
        t0, t1 = i / steps, (i + 1) / steps
        z0, z1 = 0.0008 + 0.012 * t0 ** 3, 0.0008 + 0.012 * t1 ** 3
        y0, y1 = -l / 2 + l * t0, -l / 2 + l * t1
        v0, v1 = r[1] + (r[3] - r[1]) * t0, r[1] + (r[3] - r[1]) * t1
        b.quad(decals2, [(-w / 2, y0, z0), (w / 2, y0, z0), (w / 2, y1, z1), (-w / 2, y1, z1)], [(r[0], v0), (r[2], v0), (r[2], v1), (r[0], v1)])
    return b.finish('receipt', weighted=False, weld=True)


def make_bag():
    """A paper takeaway bag, its top folded over, the shop's print on both faces."""
    b = Builder()
    w, d, h = 0.26, 0.15, 0.30
    b.box(kraft, (w, d, h), (0, 0, h / 2), bevel=0.006)
    b.box(kraft, (w * 0.98, 0.02, 0.055), (0, 0.004, h + 0.02), bevel=0.004, rot=rot_x(0.25))
    front_quad(b, decals2, 0.2, 0.2, (0, 0.15), 'bag', y=-d / 2 - 0.0006)
    y = d / 2 + 0.0006
    b.quad(decals2, [(0.1, y, 0.05), (-0.1, y, 0.05), (-0.1, y, 0.25), (0.1, y, 0.25)], uv4(rect('bag')))
    return b.finish('takeaway_bag', weighted=False)


def make_plastic_bag():
    """A thin white carrier bag with boxes in it, its handles knotted."""
    b = Builder()
    b.ball(plastic_white, 0.12, (0, 0, 0.085), scale=(1.15, 0.85, 0.72), u=12, v=8)
    for side in (-1, 1):
        b.ball(plastic_white, 0.03, (side * 0.03, 0, 0.185), scale=(0.6, 0.5, 1.5), u=6, v=5, rot=rot_y(side * 0.5))
    return b.finish('plastic_bag', weighted=False)


def make_meal_boxes():
    """Two takeaway bowls, lids on, chopsticks across."""
    b = Builder()
    for k in range(2):
        z = k * 0.052
        b.lathe(plastic_white, [(0.0, z), (0.055, z), (0.072, z + 0.045), (0.074, z + 0.05), (0.0, z + 0.05)], segs=14)
    for dx in (-0.006, 0.006):
        b.cyl(kraft, 0.0025, 0.0025, 0.2, (dx, 0.0, 0.1055), segs=5, rot=rot_x(PI / 2) @ rot_y(dx * 6))
    return b.finish('meal_boxes', weighted=False)


def make_backpack(name, cloth):
    """A day pack, set down by a chair leg. Its front faces -y."""
    b = Builder()
    w, d, h = 0.30, 0.17, 0.44
    b.box(cloth, (w, d, h), (0, 0, h / 2 + 0.005), bevel=0.055, segs=3)
    b.box(cloth, (w * 0.8, 0.06, h * 0.42), (0, -d / 2 - 0.012, h * 0.3), bevel=0.025, segs=2)
    b.box(plastic_black, (w * 0.62, 0.004, 0.006), (0, -d / 2 - 0.043, h * 0.46))
    b.box(plastic_black, (w * 0.7, 0.006, 0.006), (0, -d / 2 + 0.01, h * 0.88), rot=rot_x(0.5))
    for side in (-1, 1):
        b.box(plastic_black, (0.05, 0.022, h * 0.78), (side * 0.085, d / 2 + 0.006, h * 0.5), bevel=0.008, rot=rot_x(0.04))
        b.box(cloth, (0.02, 0.09, 0.14), (side * (w / 2 + 0.004), 0.0, 0.11), bevel=0.008)
        b.box(plastic_black, (0.012, 0.016, 0.03), (side * 0.04, 0.03, h + 0.006))
    b.box(plastic_black, (0.092, 0.016, 0.012), (0, 0.03, h + 0.02), bevel=0.004)
    return b.finish(name, uv_scale=6.0)


def hang_jacket(b, cloth, turn, z, length=0.78, spread=0.2):
    """A jacket on a hook of the coat rack: hung by its collar, sleeves down."""
    m = rot_z(turn) @ move(0, -0.115, z)
    b.ball(cloth, 0.2, (0, 0.035, -length * 0.5), scale=(spread / 0.2, 0.4, length * 0.5 / 0.2), u=10, v=8, m=m)
    for side in (-1, 1):
        b.ball(cloth, 0.055, (side * (spread + 0.005), 0.035, -length * 0.47), scale=(0.9, 0.9, length * 0.44 / 0.055), u=8, v=6, rot=rot_y(side * 0.06), m=m)
    b.ball(cloth, 0.07, (0, 0.02, -0.03), scale=(1.35, 0.8, 0.7), u=8, v=5, m=m)


def make_coat_rack():
    """A coat stand with what people came in wearing: two jackets and a tote bag."""
    b = Builder()
    b.lathe(frame_dark, [(0.0, 0.0), (0.2, 0.0), (0.2, 0.012), (0.06, 0.03), (0.022, 0.05), (0.018, 0.08)], segs=20)
    b.cyl(frame_dark, 0.016, 0.016, 1.68, (0, 0, 0.9), segs=10)
    b.ball(frame_dark, 0.026, (0, 0, 1.75), u=8, v=6)
    hooks = []
    for k in range(6):
        a = k / 6 * 2 * PI + 0.2
        z = 1.6 if k in (0, 3) else 1.47
        m = rot_z(a)
        b.cyl(frame_dark, 0.007, 0.007, 0.13, (0, -0.055, z + 0.035), segs=6, rot=rot_x(1.0), m=m)
        b.ball(frame_dark, 0.012, (0, -0.11, z + 0.07), u=6, v=4, m=m)
        hooks.append((a, z + 0.07))
    # two jackets back to back, so the stand is no wider than one of them seen from the front (hook 0's side)
    hang_jacket(b, fabric_dark, hooks[0][0], hooks[0][1])
    hang_jacket(b, fabric_rust, hooks[3][0], hooks[3][1], length=0.7, spread=0.19)
    # a lanyard and badge left on a hook
    m = rot_z(hooks[1][0]) @ move(0, -0.118, hooks[1][1])
    for side in (-1, 1):
        b.box(plastic_white, (0.008, 0.002, 0.3), (side * 0.012, 0.0, -0.15), rot=rot_y(-side * 0.06), m=m)
    b.quad(decals2, [(-0.03, -0.004, -0.39), (0.03, -0.004, -0.39), (0.03, -0.004, -0.3), (-0.03, -0.004, -0.3)], uv4(rect('badge')), m)
    return b.finish('coat_rack', uv_scale=5.0)


def make_fan():
    """A floor fan in its tube stand, tilted up and switched off: low enough to stay under the players' heads. It faces -y."""
    b = Builder()
    pivot, half = 0.27, 0.235
    # the stand: one tube from pivot to pivot, round the floor behind the head
    stand = [(-half, 0.0, pivot), (-half, -0.15, 0.03), (-half, -0.19, 0.012), (-half, 0.17, 0.012), (-half + 0.03, 0.2, 0.012),
             (half - 0.03, 0.2, 0.012), (half, 0.17, 0.012), (half, -0.19, 0.012), (half, -0.15, 0.03), (half, 0.0, pivot)]
    b.tube(chrome, stand, 0.011, segs=6)
    for side in (-1, 1):
        b.cyl(plastic_black, 0.022, 0.022, 0.03, (side * (half - 0.012), 0, pivot), segs=10, rot=rot_y(PI / 2))
        for y in (-0.17, 0.15):
            b.box(plastic_black, (0.03, 0.05, 0.012), (side * half, y, 0.006), bevel=0.004)
    # the head is built about its own axis (z towards the front), then tipped back
    head = move(0, 0.0, pivot) @ rot_x(PI / 2 - 0.5)
    R = 0.21
    ring = [(R + 0.006 * math.cos(t / 8 * 2 * PI), 0.006 * math.sin(t / 8 * 2 * PI)) for t in range(9)]
    b.lathe(chrome, ring, segs=28, m=head)
    for i in range(28):
        a = i / 28 * 2 * PI
        c, s = math.cos(a), math.sin(a)
        b.tube(chrome, [(0.04 * c, 0.04 * s, 0.056), (0.13 * c, 0.13 * s, 0.045), (R * c, R * s, 0.0)], 0.0022, segs=3, m=head)
        if i % 2 == 0:
            b.tube(chrome, [(0.06 * c, 0.06 * s, -0.075), (0.15 * c, 0.15 * s, -0.06), (R * c, R * s, 0.0)], 0.0022, segs=3, m=head)
    b.lathe(plastic_white, [(0.045, 0.05), (0.045, 0.058), (0.0, 0.06)], segs=14, m=head)
    b.lathe(plastic_white, [(0.0, -0.15), (0.05, -0.14), (0.075, -0.11), (0.075, -0.08), (0.06, -0.07)], segs=14, m=head)
    b.cyl(plastic_grey, 0.03, 0.03, 0.05, (0, 0, -0.01), segs=10, m=head)
    for k in range(3):
        blade = head @ rot_z(k / 3 * 2 * PI + 0.4)
        b.ball(plastic_grey, 0.09, (0.105, 0, -0.012), scale=(1.0, 0.55, 0.07), u=10, v=6, rot=rot_x(0.35), m=blade)
    return b.finish('floor_fan', weighted=False)


def make_trolley():
    """A three-shelf utility cart on casters; its shelves are at 0.149, 0.469 and 0.789."""
    b = Builder()
    w, l = 0.42, 0.70
    for z in (0.14, 0.46, 0.78):
        b.box(plastic_grey, (w, l, 0.018), (0, 0, z), bevel=0.004)
        for sx in (-1, 1):
            b.box(plastic_grey, (0.012, l, 0.045), (sx * (w / 2 - 0.006), 0, z + 0.028), bevel=0.003)
        for sy in (-1, 1):
            b.box(plastic_grey, (w, 0.012, 0.045), (0, sy * (l / 2 - 0.006), z + 0.028), bevel=0.003)
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (w / 2 - 0.012), sy * (l / 2 - 0.012)
            b.cyl(chrome, 0.011, 0.011, 0.74, (x, y, 0.47), segs=8)
            b.box(chrome, (0.026, 0.05, 0.05), (x, y - sy * 0.012, 0.095))
            b.cyl(plastic_black, 0.035, 0.035, 0.022, (x, y - sy * 0.02, 0.035), segs=10, rot=rot_y(PI / 2))
        b.cyl(chrome, 0.011, 0.011, 0.17, (sx * (w / 2 - 0.012), l / 2 + 0.03, 0.87), segs=8, rot=rot_x(-0.5))
    b.cyl(chrome, 0.012, 0.012, w - 0.02, (0, l / 2 + 0.07, 0.943), segs=8, rot=rot_y(PI / 2))
    return b.finish('trolley')


PEDESTAL_TOP = 0.66


def make_pedestal():
    """A drawer pedestal rolled out from under a desk. Its drawers face -y."""
    b = Builder()
    w, d, h = 0.40, 0.52, PEDESTAL_TOP - 0.07
    b.box(plastic_grey, (w, d, h), (0, 0, 0.07 + h / 2), bevel=0.006)
    for z, dh in ((0.07 + h - 0.065, 0.11), (0.07 + h - 0.185, 0.11), (0.07 + 0.165, 0.31)):
        b.box(plastic_white, (w - 0.024, 0.012, dh - 0.012), (0, -d / 2 - 0.004, z), bevel=0.003)
        b.box(chrome, (0.12, 0.012, 0.012), (0, -d / 2 - 0.016, z + dh / 2 - 0.03), bevel=0.003)
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.cyl(plastic_black, 0.03, 0.03, 0.022, (sx * (w / 2 - 0.05), sy * (d / 2 - 0.06), 0.03), segs=10, rot=rot_y(PI / 2))
            b.box(chrome, (0.026, 0.04, 0.03), (sx * (w / 2 - 0.05), sy * (d / 2 - 0.06), 0.06))
    return b.finish('pedestal')


def make_suitcase():
    """A hard-shell cabin case with its handle up: somebody came straight from the airport."""
    b = Builder()
    w, d, h = 0.37, 0.24, 0.53
    b.box(shell_teal, (w, d, h), (0, 0, 0.05 + h / 2), bevel=0.045, segs=3)
    for k in range(5):
        b.box(shell_teal, (0.018, d + 0.012, h - 0.13), (-0.12 + k * 0.06, 0, 0.05 + h / 2), bevel=0.006)
    b.box(plastic_black, (w + 0.006, 0.012, h - 0.09), (0, 0, 0.05 + h / 2))
    for sx in (-1, 1):
        for sy in (-1, 1):
            b.cyl(plastic_black, 0.024, 0.024, 0.02, (sx * (w / 2 - 0.045), sy * (d / 2 - 0.04), 0.024), segs=10, rot=rot_y(PI / 2))
        b.cyl(chrome, 0.007, 0.007, 0.42, (sx * 0.07, d / 2 - 0.035, 0.05 + h + 0.2), segs=6)
    b.box(plastic_black, (0.18, 0.03, 0.028), (0, d / 2 - 0.035, 0.05 + h + 0.41), bevel=0.01)
    b.box(plastic_black, (0.11, 0.02, 0.02), (0, 0, 0.05 + h + 0.008), bevel=0.006)
    return b.finish('suitcase')


def make_jug():
    """A spare bottle for the water dispenser."""
    b = Builder()
    profile = [(0.0, 0.0), (0.12, 0.0), (0.135, 0.02)]
    z = 0.02
    for _ in range(3):
        profile += [(0.135, z + 0.075), (0.128, z + 0.085), (0.128, z + 0.1), (0.135, z + 0.11)]
        z += 0.11
    profile += [(0.135, 0.385), (0.11, 0.435), (0.05, 0.468), (0.03, 0.478), (0.03, 0.5), (0.0, 0.5)]
    b.lathe(bottle, profile, segs=18)
    b.cyl(plastic_white, 0.034, 0.034, 0.026, (0, 0, 0.497), segs=12)
    return b.finish('water_jug', weighted=False)


def make_power_strip():
    """A five-way extension lead with two plugs and a phone charger in it."""
    b = Builder()
    b.box(plastic_white, (0.30, 0.056, 0.03), (0, 0, 0.015), bevel=0.005)
    top_quad(b, decals2, 0.292, 0.0526, (0, 0), 0.0303, 'powerStrip')
    for x in (-0.110, 0.025):
        b.box(plastic_black, (0.036, 0.036, 0.03), (x, 0, 0.045), bevel=0.006)
    b.box(plastic_white, (0.04, 0.03, 0.024), (-0.065, 0, 0.042), bevel=0.005)
    return b.finish('power_strip', weighted=False)


def make_box_label(source):
    """The courier's label and the packing tape of a cardboard box: placed together with the box."""
    xs = [v.co.x for v in source.data.vertices]
    ys = [v.co.y for v in source.data.vertices]
    zs = [v.co.z for v in source.data.vertices]
    w, d, h = max(xs) - min(xs), max(ys) - min(ys), max(zs)
    b = Builder()
    top = h + 0.0015
    b.quad(decals2, [(-w * 0.49, -0.026, top), (w * 0.49, -0.026, top), (w * 0.49, 0.026, top), (-w * 0.49, 0.026, top)], uv4(rect('tape')))
    top_quad(b, decals2, 0.14, 0.098, (w * 0.2, d * 0.24), top + 0.0006, 'parcel')
    front_quad(b, decals2, 0.14, 0.098, (-w * 0.14, h * 0.56), 'parcel', y=min(ys) - 0.0015)
    return b.finish('box_label', weighted=False), (w, d, h)


def make_led_lamp(lit):
    """A slim LED desk lamp: a weighted foot, a stem, a flat bar of light. The bar reaches towards -y."""
    b = Builder()
    b.box(plastic_white, (0.16, 0.11, 0.016), (0, 0.02, 0.008), bevel=0.006)
    b.cyl(alu, 0.007, 0.007, 0.36, (0, 0.03, 0.19), segs=8, rot=rot_x(0.12))
    head = move(0, -0.14, 0.375) @ rot_x(-0.12)
    b.box(plastic_white, (0.045, 0.36, 0.014), (0, 0, 0), bevel=0.005, m=head)
    b.quad(desk_glow if lit else bulb_off, [(-0.016, -0.16, -0.0075), (0.016, -0.16, -0.0075), (0.016, 0.13, -0.0075), (-0.016, 0.13, -0.0075)], None, head, facing=(0, 0, -1))
    return b.finish('led_lamp_on' if lit else 'led_lamp_off')


LAMP_BULB = LAMP_LOW + 0.012   # where the lamp's glow sits: just inside its mouth


def make_pendant():
    """The lamp over the card table: a slim matt-black tube on its flex, the light set back behind a baffle."""
    b = Builder()
    low, R = LAMP_LOW, LAMP_RADIUS
    top = low + 0.3
    b.lathe(lamp_body, [(R - 0.005, low), (R, low + 0.0015), (R, top - 0.006), (R - 0.006, top), (0.014, top + 0.003), (0.014, top + 0.03), (0.0045, top + 0.034)], segs=36)
    # inside: the lit lens, and the baffle from it down to the lip
    b.lathe(lamp_glow, [(0.0, low + 0.015), (R - 0.01, low + 0.015)], segs=36)
    b.lathe(lamp_inner, [(R - 0.01, low + 0.015), (R - 0.005, low)], segs=36)
    b.cyl(lamp_cord, 0.0045, 0.0045, H - 0.03 - (top + 0.03), (0, 0, (H - 0.03 + top + 0.03) / 2), segs=6)
    return b.finish('lamp', weighted=False, lightmap=False)


# ---------------------------------------------------------------- the open office: desks, chairs, the lounge, the coffee point
SIT, STAND = TABLE_H + 0.019, 1.14   # the top of a desk set for sitting, and of one left raised


def make_sit_stand(top, name):
    """A sit-stand desk: a white top on two black legs that telescope, a tray for the flexes under its back edge."""
    b = Builder()
    b.box(desk_white, (1.5, 0.75, 0.025), (0, 0, top - 0.0125), bevel=0.004)
    under = top - 0.025
    for side in (-1, 1):
        x = side * 0.58
        b.box(steel_black, (0.07, 0.68, 0.025), (x, 0.0, 0.0125), bevel=0.004)
        b.box(steel_black, (0.085, 0.055, 0.54), (x, 0.03, 0.295))
        b.box(steel_black, (0.062, 0.036, under - 0.03 - 0.565), (x, 0.03, (under - 0.03 + 0.565) / 2))
        b.box(steel_black, (0.05, 0.56, 0.03), (x, 0.0, under - 0.015))
    b.box(steel_black, (1.11, 0.05, 0.03), (0, 0.03, under - 0.015))
    b.box(steel_black, (1.0, 0.11, 0.05), (0, 0.27, under - 0.07), bevel=0.004)
    b.box(plastic_black, (0.09, 0.022, 0.014), (0.5, -0.366, under - 0.007))
    return b.finish(name, uv_scale=1.4)


def make_desk_chair():
    """A task chair: black mesh back, black seat, black five-star base. Plainer than the chairs at the card table:
    there are two dozen of them in the dark."""
    b = Builder()
    s = SEAT_H
    for i in range(5):
        m = move(0, 0.02, 0) @ rot_z(i / 5 * 2 * PI + 0.3)
        b.box(plastic_black, (0.04, 0.28, 0.024), (0, 0.155, 0.07), bevel=0.005, m=m)
        b.cyl(plastic_black, 0.026, 0.026, 0.022, (0, 0.285, 0.027), segs=6, rot=rot_y(PI / 2), m=m)
    b.cyl(plastic_black, 0.03, 0.03, 0.14, (0, 0.02, 0.15), segs=8)
    b.cyl(chrome, 0.018, 0.018, s - 0.3, (0, 0.02, (s - 0.07 + 0.23) / 2), segs=6)
    b.box(plastic_black, (0.2, 0.25, 0.035), (0, 0.03, s - 0.085), bevel=0.008)
    b.box(fabric_dark, (0.48, 0.46, 0.06), (0, 0.02, s - 0.03), bevel=0.022, segs=2)
    b.box(plastic_black, (0.06, 0.03, 0.34), (0, 0.262, s + 0.09), bevel=0.008, rot=rot_x(-0.2))
    back = move(0, 0.275, s + 0.37) @ rot_x(-0.14)
    b.box(mesh_black, (0.44, 0.012, 0.5), (0, 0, 0), m=back)
    for side in (-1, 1):
        b.box(plastic_black, (0.022, 0.026, 0.52), (side * 0.225, 0, 0), bevel=0.006, m=back)
        b.box(plastic_black, (0.47, 0.026, 0.024), (0, 0, side * 0.255), bevel=0.006, m=back)
        b.box(plastic_black, (0.03, 0.05, 0.19), (side * 0.262, 0.06, s + 0.07), bevel=0.006)
        b.box(plastic_black, (0.06, 0.24, 0.024), (side * 0.262, 0.04, s + 0.176), bevel=0.01)
    return b.finish('desk_chair', uv_scale=3.0)


def make_hoodie():
    """A hoodie left over the back of a task chair (same frame as the chair)."""
    b = Builder()
    back = move(0, 0.275, SEAT_H + 0.37) @ rot_x(-0.14)
    b.box(fabric, (0.5, 0.08, 0.36), (0, 0.0, 0.1), bevel=0.03, segs=2, m=back)
    for side in (-1, 1):
        b.box(fabric, (0.09, 0.05, 0.42), (side * 0.2, 0.05, -0.13), bevel=0.022, segs=2, rot=rot_y(side * 0.08), m=back)
    b.ball(fabric, 0.09, (0, 0.07, 0.2), scale=(1.2, 0.5, 1.0), u=8, v=5, m=back)
    return b.finish('hoodie', uv_scale=3.0)


def make_boss_desk():
    """The desk in the glass office: a long dark top on two slabs, a panel across its front. Whoever sits at it is on -y."""
    b = Builder()
    b.box(desk_dark, (1.9, 0.85, 0.04), (0, 0, TABLE_H + 0.01), bevel=0.004)
    for side in (-1, 1):
        b.box(desk_dark, (0.04, 0.78, TABLE_H - 0.01), (side * 0.9, 0, (TABLE_H - 0.01) / 2))
    b.box(desk_dark, (1.76, 0.02, 0.42), (0, 0.34, 0.5))
    # a nameplate, a telephone, a closed laptop
    b.box(metal_steel, (0.22, 0.03, 0.05), (-0.45, 0.3, TABLE_H + 0.055), bevel=0.004, rot=rot_x(0.25))
    b.box(plastic_black, (0.16, 0.2, 0.05), (0.62, 0.12, TABLE_H + 0.055), bevel=0.01)
    b.box(metal_alu, (0.33, 0.23, 0.016), (-0.1, -0.12, TABLE_H + 0.038), bevel=0.004)
    return b.finish('boss_desk', uv_scale=1.4)


def make_boss_chair():
    """The chair behind that desk: black leather, its back as high as a sitter's head."""
    b = Builder()
    s = 0.5
    for i in range(5):
        m = move(0, 0.02, 0) @ rot_z(i / 5 * 2 * PI + 0.3)
        b.box(metal_alu, (0.045, 0.31, 0.022), (0, 0.17, 0.07), bevel=0.007, m=m)
        b.cyl(plastic_black, 0.028, 0.028, 0.024, (0, 0.31, 0.028), segs=8, rot=rot_y(PI / 2), m=m)
    b.cyl(plastic_black, 0.032, 0.032, 0.14, (0, 0.02, 0.15), segs=10)
    b.cyl(chrome, 0.02, 0.02, s - 0.32, (0, 0.02, (s - 0.1 + 0.22) / 2), segs=8)
    b.box(plastic_black, (0.24, 0.28, 0.04), (0, 0.03, s - 0.12), bevel=0.008)
    b.box(leather_black, (0.56, 0.54, 0.12), (0, 0.0, s - 0.04), bevel=0.04, segs=3)
    back = move(0, 0.3, s + 0.44) @ rot_x(-0.16)
    b.box(leather_black, (0.58, 0.12, 0.86), (0, 0, 0), bevel=0.045, segs=3, m=back)
    b.box(leather_black, (0.4, 0.07, 0.2), (0, -0.04, 0.3), bevel=0.03, segs=2, m=back)
    for side in (-1, 1):
        b.box(metal_alu, (0.035, 0.05, 0.2), (side * 0.3, 0.04, s + 0.09), bevel=0.008)
        b.box(leather_black, (0.075, 0.34, 0.05), (side * 0.3, 0.02, s + 0.21), bevel=0.02, segs=2)
    return b.finish('boss_chair', uv_scale=3.0)


def make_sofa():
    """A low sofa for three, dark grey, on black legs; its front is -y."""
    b = Builder()
    w, d = 2.0, 0.86
    cw = (w - 0.2) / 3
    b.box(sofa_mat, (w, d, 0.16), (0, 0, 0.21), bevel=0.02)
    for k in range(3):
        b.box(sofa_mat, (cw - 0.012, d - 0.28, 0.13), ((k - 1) * cw, -0.08, 0.355), bevel=0.035, segs=2)
        b.box(sofa_mat, (cw - 0.012, 0.16, 0.36), ((k - 1) * cw, 0.25, 0.57), bevel=0.04, segs=2, rot=rot_x(-0.1))
    b.box(sofa_mat, (w, 0.12, 0.6), (0, d / 2 - 0.06, 0.43), bevel=0.02)
    for side in (-1, 1):
        b.box(sofa_mat, (0.1, d, 0.44), (side * (w / 2 - 0.05), 0, 0.35), bevel=0.02)
        for sy in (-1, 1):
            b.box(steel_black, (0.03, 0.03, 0.13), (side * (w / 2 - 0.08), sy * (d / 2 - 0.08), 0.065))
    return b.finish('sofa', uv_scale=1.5)


def make_low_table():
    b = Builder()
    b.cyl(desk_dark, 0.36, 0.36, 0.022, (0, 0, 0.371), segs=28, bevel=0.004)
    b.cyl(steel_black, 0.03, 0.03, 0.35, (0, 0, 0.185), segs=10)
    b.cyl(steel_black, 0.2, 0.2, 0.012, (0, 0, 0.006), segs=20)
    return b.finish('low_table', weighted=False)


def make_pouf():
    b = Builder()
    b.box(sofa_mat, (0.46, 0.46, 0.4), (0, 0, 0.2), bevel=0.05, segs=2)
    return b.finish('pouf')


def make_floor_lamp():
    """A standing lamp by the sofa, switched off."""
    b = Builder()
    b.cyl(steel_black, 0.14, 0.14, 0.015, (0, 0, 0.0075), segs=18)
    b.cyl(steel_black, 0.011, 0.011, 1.5, (0, 0, 0.76), segs=8)
    b.cyl(tray_mat, 0.2, 0.17, 0.26, (0, 0, 1.56), segs=20)
    return b.finish('floor_lamp', weighted=False)


def make_snack_shelf():
    """Open shelves of what keeps people here: tubs of noodles, biscuits in plain packs, gaps where things sold out."""
    b = Builder()
    w, d, h = 0.9, 0.36, 1.86
    for side in (-1, 1):
        for sy in (-1, 1):
            b.box(steel_black, (0.03, 0.03, h), (side * (w / 2 - 0.015), sy * (d / 2 - 0.015), h / 2))
    levels = [0.12, 0.5, 0.88, 1.26, 1.64]
    for z in levels + [h - 0.01]:
        b.box(steel_black, (w, d, 0.02), (0, 0, z))
    pick = random.Random(11)
    for z in levels:
        x = -w / 2 + 0.06
        while x < w / 2 - 0.2:
            kind = pick.random()
            if kind < 0.5:
                bw, bh, bd = pick.uniform(0.1, 0.18), pick.uniform(0.12, 0.24), pick.uniform(0.16, 0.26)
                b.box(pick.choice((pack_grey, pack_pale, cot_cloth)), (bw, bd, bh), (x + bw / 2, pick.uniform(-0.03, 0.03), z + 0.01 + bh / 2), bevel=0.004)
                x += bw + pick.uniform(0.01, 0.05)
            elif kind < 0.8:
                for k in range(pick.randrange(1, 3)):
                    b.cyl(pack_pale, 0.044, 0.056, 0.1, (x + 0.056, 0.0, z + 0.06 + k * 0.1), segs=8)
                x += 0.13
            else:
                x += pick.uniform(0.1, 0.25)
    return b.finish('snack_shelf', uv_scale=1.4)


def make_coffee_counter():
    """The coffee point: a dark counter, a machine with one cold strip of light, a few paper cups."""
    b = Builder()
    w, d, h = 1.6, 0.6, 0.9
    b.box(steel_black, (w, d - 0.03, h - 0.14), (0, 0.015, 0.1 + (h - 0.14) / 2))
    b.box(frame_dark, (w - 0.06, d - 0.1, 0.1), (0, 0.03, 0.05))
    b.box(desk_dark, (w + 0.02, d + 0.02, 0.04), (0, 0, h - 0.02), bevel=0.004)
    for k in range(3):
        b.box(frame_dark, (0.005, 0.005, h - 0.2), (-w / 4 + k * w / 4, -d / 2 + 0.028, 0.1 + (h - 0.14) / 2))
    m = move(-0.42, 0.04, h)
    b.box(plastic_black, (0.3, 0.42, 0.4), (0, 0, 0.2), bevel=0.012, m=m)
    b.box(metal_steel, (0.3, 0.02, 0.1), (0, -0.215, 0.33), bevel=0.004, m=m)
    b.box(metal_steel, (0.22, 0.14, 0.012), (0, -0.25, 0.012), m=m)
    b.cyl(metal_steel, 0.012, 0.012, 0.06, (0, -0.25, 0.25), segs=8, m=m)
    b.quad(washer_glow, [(-0.1, -0.2255, 0.345), (0.1, -0.2255, 0.345), (0.1, -0.2255, 0.355), (-0.1, -0.2255, 0.355)], None, m)
    for k, (cx, cy) in enumerate(((0.0, -0.05), (0.1, 0.02), (0.02, 0.1))):
        b.cyl(cup_white, 0.03, 0.041, 0.11 + k * 0.03, (cx, cy, h + 0.055 + k * 0.015), segs=10)
    return b.finish('coffee_counter', uv_scale=1.4)


def make_fridge():
    """A glass-door drinks fridge: the one thing in the room that is always lit and always full."""
    b = Builder()
    w, d, h = 0.66, 0.62, 1.9
    b.box(plastic_black, (w, d, h), (0, 0.0, h / 2), bevel=0.008)
    y = -d / 2 - 0.001
    b.quad(fridge_glow, [(-w / 2 + 0.05, y, 0.32), (w / 2 - 0.05, y, 0.32), (w / 2 - 0.05, y, h - 0.16), (-w / 2 + 0.05, y, h - 0.16)])
    for k in range(5):
        z = 0.34 + k * 0.29
        b.box(plastic_black, (w - 0.1, 0.004, 0.012), (0, y - 0.003, z))
        x = -w / 2 + 0.09
        n = 0
        while x < w / 2 - 0.08:
            tall = 0.13 + (0.05 if (k * 7 + n) % 3 == 0 else 0.0)
            b.box(can_black, (0.05, 0.004, tall), (x, y - 0.004, z + 0.006 + tall / 2))
            x += 0.068
            n += 1
    b.box(metal_steel, (0.02, 0.03, 0.5), (w / 2 - 0.035, y - 0.02, 1.1), bevel=0.004)
    return b.finish('fridge', uv_scale=1.4)


# ---------------------------------------------------------------- downloaded props
def kit(asset, budget, scale=1.0, rough=0.6, special=None):
    """Loads a model part by part ({part name: triangle budget}), leaving the parts where the author put them."""
    return [proto(load_asset(asset, parts=[part], scale=scale, tris=tris, rough=rough, centre=False, name=part, special=special)) for part, tris in budget.items()]


def single(asset, tris=None, scale=1.0, rough=0.6, parts=None, name=None, special=None, centre=True):
    return proto(load_asset(asset, parts=parts, scale=scale, tris=tris, rough=rough, name=name, special=special, centre=centre))


log('loading props')
glassy = {'_glass': glass_dark}
desk = single('metal_office_desk', tris=2800, scale=(0.75, 0.76, TABLE_H / 0.79), rough=0.45)
monitor = proto(make_monitor())
screens = {k: proto(make_screen(k)) for k in SCREEN_KINDS}
keyboard = proto(make_keyboard())
mouse = proto(make_mouse())
tower = proto(make_tower())
chair = proto(make_meeting_chair())
chair_arms = proto(make_chair(True))
table = proto(make_table())
desk_top = proto(make_desk_top())
bin_ = proto(make_bin())
mug = proto(make_mug())
noodles = proto(make_tub())
noodles_near = proto(make_noodles(32, 'noodles_near'))   # the one at the player's elbow: rounder
dispenser = proto(make_dispenser())
printer = proto(make_printer())
pot_big = proto(make_pot(0.2, 0.36))
pot_small = proto(make_pot(0.13, 0.22))
door = proto(make_door())
exit_sign = proto(make_exit())
whiteboard_frame = proto(make_whiteboard())
tv_body = proto(make_tv())
campbed = proto(make_campbed())
WASHER_PROTOS = {}
paper_cup = proto(make_paper_cup())
paper_cup_near = proto(make_paper_cup(32, 'paper_cup_near'))
tea_cup = proto(make_tea_cup())
can = proto(make_can())
sticky_pad = proto(make_sticky_pad())
coffee = proto(make_coffee())
energy_can = proto(make_energy_can())
receipt = proto(make_receipt())
bag = proto(make_bag())
plastic_bag = proto(make_plastic_bag())
meal_boxes = proto(make_meal_boxes())
backpack_dark = proto(make_backpack('backpack_dark', fabric_dark))
backpack_rust = proto(make_backpack('backpack_rust', fabric_rust))
coat_rack = proto(make_coat_rack())
floor_fan = proto(make_fan())
trolley = proto(make_trolley())
pedestal = proto(make_pedestal())
suitcase = proto(make_suitcase())
jug = proto(make_jug())
power_strip = proto(make_power_strip())
led_on = proto(make_led_lamp(True))
led_off = proto(make_led_lamp(False))
desk_sit = proto(make_sit_stand(SIT, 'desk_sit'))
desk_stand = proto(make_sit_stand(STAND, 'desk_stand'))
desk_chair = proto(make_desk_chair())
hoodie = proto(make_hoodie())
boss_desk = proto(make_boss_desk())
boss_chair = proto(make_boss_chair())
sofa = proto(make_sofa())
low_table = proto(make_low_table())
pouf = proto(make_pouf())
floor_lamp = proto(make_floor_lamp())
snack_shelf = proto(make_snack_shelf())
coffee_counter = proto(make_coffee_counter())
fridge = proto(make_fridge())
can_far = proto(make_energy_can(10, 'energy_can_far'))

drawer_cabinet = single('drawer_cabinet', tris=3200, rough=0.55)
shelves_a = single('steel_frame_shelves_01', tris=2400, scale=0.1, rough=0.55)
shelves_b = single('steel_frame_shelves_03', tris=4200, rough=0.55)
counter = single('modern_wooden_cabinet', tris=4200, rough=0.5)
stool = single('metal_stool_01', tris=1200, rough=0.5)
lamp_on = single('desk_lamp_arm_01', tris=2600, rough=0.45, name='desk_lamp_on', special={'_light': desk_glow})
lamp_off = single('desk_lamp_arm_01', tris=2600, rough=0.45, name='desk_lamp_off', special={'_light': bulb_off})
box = single('cardboard_box_01', tris=700, rough=0.9)
binder = single('binder_notebook', tris=500, parts=['binder_notebook_closed'], name='binder')
binder_open = single('binder_notebook', tris=700, parts=['binder_notebook'], name='binder_open')
pad_yellow = single('office_notepads', parts=['office_notepads_yellow_pad'], name='pad_yellow', rough=0.8)
pad_a4 = single('office_notepads', parts=['office_notepads_a4_stack'], name='pad_a4', rough=0.8)
sheet_a4 = single('office_notepads', parts=['office_notepads_a4_b'], name='sheet_a4', rough=0.8)
pad_sticky = single('office_notepads', parts=['office_notepads_sticky_stack'], name='pad_sticky', rough=0.8)
pencil_cup = single('stationery_supplies', parts=['stationery_supplies_pencilcup'], tris=320, name='pencil_cup', rough=0.4)
clipboard = single('clipboard', tris=500, rough=0.7)
books = single('book_encyclopedia_set_01', tris=2600, rough=0.7)
trashbag = single('trashbag', tris=1200, rough=0.35)
thermos = single('plastic_thermos', tris=500, rough=0.4)
thermos_b = single('modified_thermos', tris=500, rough=0.4)
duck = single('rubber_duck_toy', tris=800, scale=0.45, rough=0.4)
kettle = single('vintage_electric_kettle', tris=1200, rough=0.35, special=glassy)
microwave = single('vintage_microwave', tris=1500, scale=0.52, rough=0.45, special=glassy)
wet_sign = single('WetFloorSign_01', rough=0.5)
extinguisher = single('korean_fire_extinguisher_01', tris=1500, rough=0.4, special=glassy)
fire_alarm = single('fire_alarm', tris=300, rough=0.5, centre=False)
hand_truck = single('hand_truck', tris=2000, rough=0.5)
crate = single('plastic_crate_01', tris=1000, rough=0.5)
pillow = single('throw_pillows_01', tris=600, parts=['throw_pillows_01_pillow02'], scale=0.75, name='pillow', rough=0.9)
cans = single('long_life_food', parts=['long_life_food_milk', 'long_life_food_beans', 'long_life_food_tomatoes'], tris=900, name='cans', rough=0.4)
cart = single('industrial_storage_cart', tris=2600, scale=0.62, rough=0.5)
plant_desk = single('potted_plant_04', tris=1500, rough=0.6)
plant_a = kit('potted_plant_02', {'potted_plant_02_pot': 800, 'potted_plant_02_leaves': 5200, 'potted_plant_02_dirt': 160}, rough=0.65)
plant_b = kit('potted_plant_01', {'potted_plant_01_pot': 800, 'potted_plant_01_stem': 1200, 'potted_plant_01_leaves': 9000, 'potted_plant_01_pebbles': 200}, rough=0.65)
tree = kit('pachira_aquatica_01', {'pachira_aquatica_01_bark_d': 1500, 'pachira_aquatica_01_leaves_d': 8000}, rough=0.65)
calathea = single('calathea_orbifolia_01', parts=['calathea_orbifolia_01_a'], tris=2600, name='calathea', rough=0.6)
box_label, BOX_SIZE = make_box_label(box)
box_label = proto(box_label)
STOOL_HEIGHT = max(v.co.z for v in stool.data.vertices)


def recoloured(source, picture, suffix):
    """A copy of a downloaded prop with another colour picture (same mesh, same relief)."""
    ob = source.copy()
    ob.data = source.data.copy()
    ob.name = ob.data.name = source.name + suffix
    for slot in ob.material_slots:
        name = slot.material.name
        if name.startswith('ph_') and name in roomkit.MAPS:
            slot.material = textured(name + suffix, picture, rough=roomkit.ROUGH[name][0])
            roomkit.MAPS[name + suffix] = roomkit.MAPS[name]
    return proto(ob)


def lamp_light(ob):
    """Where a desk lamp's light leaves it, and which way, from its glowing faces."""
    slots = [i for i, slot in enumerate(ob.material_slots) if slot.material == desk_glow]
    faces = [p for p in ob.data.polygons if slots and p.material_index == slots[0]]
    if not faces:
        return Vector((0, -0.2, 0.6)), Vector((0, 0, -1))
    return sum((p.center for p in faces), Vector()) / len(faces), sum((p.normal * p.area for p in faces), Vector()).normalized()


# the desk lamps: the same arm lamp in three paints, and a slim LED one; (lit, unlit, turn on the desk)
LAMP_TURN = -2.0  # an arm lamp is clamped to the desk's back corner, its head over the desk beside the screen
DESK_LAMPS = [
    (lamp_on, lamp_off, LAMP_TURN),
    (recoloured(lamp_on, own('lamp_black.jpg'), '_black'), recoloured(lamp_off, own('lamp_black.jpg'), '_black'), LAMP_TURN),
    (led_on, led_off, 0.95),
    (recoloured(lamp_on, own('lamp_cream.jpg'), '_cream'), recoloured(lamp_off, own('lamp_cream.jpg'), '_cream'), LAMP_TURN),
]

# where the money tree's trunk stands in its own file, so a pot can go under it
tree_base = Vector((0, 0, 0))
low = [v.co for v in tree[0].data.vertices if v.co.z < 0.04]
if low:
    tree_base = sum(low, Vector()) / len(low)
    tree_base.z = 0

log('props ready', len(PROTOS), 'box', tuple(round(c, 3) for c in BOX_SIZE), 'stool', round(STOOL_HEIGHT, 3),
    'lamp paints', [slot.material.name for slot in DESK_LAMPS[1][0].material_slots])

# ---------------------------------------------------------------- the shell
log('building the shell')
shell = Builder()


def gbox(material, cx, cy, cz, sx, sy, sz, bevel=0.0, b=None):
    (b or shell).box(material, (sx, sz, sy), P(cx, cy, cz), bevel=bevel)


def wall(material, a, b_, y0, y1, inward):
    """A wall face between game points a and b_ (x, z), looking towards `inward` (game x, z)."""
    corners = [P(a[0], y0, a[1]), P(b_[0], y0, b_[1]), P(b_[0], y1, b_[1]), P(a[0], y1, a[1])]
    normal = (corners[1] - corners[0]).cross(corners[3] - corners[0])
    if normal.dot(Vector((inward[0], -inward[1], 0))) < 0:
        corners.reverse()
    shell.quad(material, corners)


def flat_quad(material, x0, x1, z0, z1, y, up):
    corners = [P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)]
    normal = (corners[1] - corners[0]).cross(corners[3] - corners[0])
    if (normal.z > 0) != up:
        corners.reverse()
    shell.quad(material, corners)


DADO = 0.92   # the lower wall is in gloss paint, up to a rail at this height


def mapped_quad(material, x0, x1, z0, z1, y, up, uv):
    """A level face whose picture is laid by `uv(game x, game z)`."""
    corners = [P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)]
    shell.quad(material, corners, [uv(c.x, -c.y) for c in corners], facing=(0, 0, 1 if up else -1))


def wall_decal(name, x, y, z, w, h, inward, material=None, proud=0.004):
    """A drawn plate or notice flat on a wall: its centre, its size, and the way the wall looks (game x, z)."""
    rx, rz = inward[1], -inward[0]   # to the right of somebody reading it
    cx, cz = x + inward[0] * proud, z + inward[1] * proud
    corners = [P(cx + sx * rx * w / 2, y + sy * h / 2, cz + sx * rz * w / 2) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    shell.quad(material or sheet_of(name), corners, uv4(rect(name)), facing=(inward[0], -inward[1], 0))


# carpet tiles half a metre square (the picture holds two by two); ceiling tiles in step with their grid
mapped_quad(carpet, X0, X1, Z0, Z1, 0.0, True, lambda x, z: (x, z))
mapped_quad(slab, X0, X1, Z0, Z1, H, False, lambda x, z: (x / 2.0, z / 2.0))
# the right wall, the wall behind the player, the left wall's solid part
# (the right wall plain, the wall behind the player charcoal, the solid part of the left wall in the one accent colour)
wall(plaster, (X0, Z0), (X0, Z1), 0, H, (1, 0))
wall(plaster_dark, (X0, Z0), (X1, Z0), 0, H, (0, 1))
wall(accent, (X1, Z0), (X1, LEFT_WINDOWS_FROM), 0, H, (-1, 0))
wall(dado, (X0, Z1), (X1, Z1), 0, SILL, (0, -1))                       # under and over the far windows
wall(plaster, (X0, Z1), (X1, Z1), HEAD, H, (0, -1))
wall(dado, (X1, LEFT_WINDOWS_FROM), (X1, Z1), 0, SILL, (-1, 0))        # under and over the left windows
wall(plaster, (X1, LEFT_WINDOWS_FROM), (X1, Z1), HEAD, H, (-1, 0))
# window reveals
flat_quad(plaster, X0, X1 + 0.3, Z1, Z1 + 0.3, SILL, True)
flat_quad(plaster, X0, X1 + 0.3, Z1, Z1 + 0.3, HEAD, False)
flat_quad(plaster, X1, X1 + 0.3, LEFT_WINDOWS_FROM, Z1, SILL, True)
flat_quad(plaster, X1, X1 + 0.3, LEFT_WINDOWS_FROM, Z1, HEAD, False)
wall(plaster, (X1, LEFT_WINDOWS_FROM), (X1 + 0.3, LEFT_WINDOWS_FROM), SILL, HEAD, (0, 1))
wall(plaster, (X0, Z1), (X0, Z1 + 0.3), SILL, HEAD, (1, 0))

# window frames
MID = (SILL + HEAD) / 2
for i in range(9):
    gbox(frame_dark, X0 + i * 1.5, MID, Z1 + 0.08, 0.06, HEAD - SILL, 0.11, bevel=0.006)
z = LEFT_WINDOWS_FROM
LEFT_MULLIONS = []
while z < Z1 - 0.2:
    LEFT_MULLIONS.append(z)
    gbox(frame_dark, X1 + 0.08, MID, z, 0.11, HEAD - SILL, 0.06, bevel=0.006)
    z += 1.38
for y in (SILL + 0.025, 2.0, HEAD - 0.025):
    gbox(frame_dark, 0, y, Z1 + 0.08, X1 - X0, 0.045, 0.09, bevel=0.004)
    gbox(frame_dark, X1 + 0.08, y, (LEFT_WINDOWS_FROM + Z1) / 2, 0.09, 0.045, Z1 - LEFT_WINDOWS_FROM, bevel=0.004)
# the corner pier hides where the two skyline sheets meet
gbox(dado, X1 - 0.2, DADO / 2, Z1 - 0.2, 0.5, DADO, 0.5, bevel=0.01)
gbox(plaster, X1 - 0.2, (DADO + H) / 2, Z1 - 0.2, 0.5, H - DADO, 0.5, bevel=0.01)

# low dark casings under the windows
gbox(frame_dark, 0, 0.31, Z1 - 0.11, X1 - X0 - 0.7, 0.62, 0.22, bevel=0.008)
gbox(frame_dark, X1 - 0.11, 0.31, (LEFT_WINDOWS_FROM + Z1 - 0.5) / 2, 0.22, 0.62, Z1 - 0.5 - LEFT_WINDOWS_FROM, bevel=0.008)

# roller blinds, most of them up
rng = random.Random(5)
for i, drop in enumerate([0.14, 0.3, 0.12, 0.22, 0.12, 0.42, 0.16, 0.12]):
    xc = X0 + 0.75 + i * 1.5
    gbox(blind, xc, HEAD - drop / 2, Z1 + 0.025, 1.4, drop, 0.006)
    gbox(alu, xc, HEAD - drop, Z1 + 0.025, 1.42, 0.03, 0.022, bevel=0.004)
for i, zc in enumerate(LEFT_MULLIONS):
    drop = [0.5, 0.16, 0.12, 0.3, 0.12][i % 5]
    gbox(blind, X1 + 0.025, HEAD - drop / 2, zc + 0.69, 0.006, drop, 1.28)
    gbox(alu, X1 + 0.025, HEAD - drop, zc + 0.69, 0.022, 0.03, 1.3, bevel=0.004)

# columns, the beam that carries the clock, a low black skirting
for cx, cz in COLUMNS:
    gbox(plaster_dark, cx, H / 2, cz, COLUMN, H, COLUMN, bevel=0.012)
gbox(plaster_dark, 0, (BEAM_LOW + H) / 2, BEAM_Z, X1 - X0, H - BEAM_LOW, BEAM_DEPTH, bevel=0.01)
gbox(frame_dark, X0 + 0.01, 0.05, (Z0 + Z1) / 2, 0.02, 0.1, Z1 - Z0)
gbox(frame_dark, 0, 0.05, Z0 + 0.01, X1 - X0, 0.1, 0.02)
gbox(frame_dark, X1 - 0.01, 0.05, (Z0 + LEFT_WINDOWS_FROM) / 2, 0.02, 0.1, LEFT_WINDOWS_FROM - Z0)
# switches by the display on the right wall and by the door behind the player (the red and green evacuation plan
# that hung on the left wall is gone with the restyle: the room keeps to cold colours)
wall_decal('switch', X0, 1.30, -0.36, 0.086, 0.086, (1, 0))
wall_decal('switch', 3.08, 1.30, Z0, 0.086, 0.086, (0, 1))

# The ceiling is the bare slab with its services hung under it. Nothing of them crosses the lettering on the beam as
# the player sees it: within 40 degrees of straight ahead, nothing hangs lower than the eye plus 0.36 m for each metre
# away. So the ducts keep to the right wall and run across the room near or behind the player, and the lines of
# light fittings before the beam stop two metres past the table.
DUCT_Y, DUCT_R = 2.55, 0.14
TRAY_Y = 2.74
LINEAR_Y = 2.40


def duct(x0, z0, x1, z1):
    """A round duct between two game points, with a band at each joint and a strap to the slab at every other one."""
    length = math.hypot(x1 - x0, z1 - z0)
    rot = rot_y(PI / 2) if abs(x1 - x0) > abs(z1 - z0) else rot_x(PI / 2)
    shell.cyl(duct_mat, DUCT_R, DUCT_R, length, P((x0 + x1) / 2, DUCT_Y, (z0 + z1) / 2), segs=14, rot=rot)
    joints = max(1, round(length / 1.2))
    for k in range(joints + 1):
        t = k / joints
        px, pz = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
        shell.cyl(duct_mat, DUCT_R + 0.008, DUCT_R + 0.008, 0.03, P(px, DUCT_Y, pz), segs=14, rot=rot)
        if k % 2 == 0:
            gbox(tray_mat, px, (DUCT_Y + DUCT_R + H) / 2, pz, 0.012, H - DUCT_Y - DUCT_R, 0.012)


def tray(x0, z0, x1, z1):
    """A ladder tray under the slab with three runs of cable in it."""
    length = math.hypot(x1 - x0, z1 - z0)
    along_x = abs(x1 - x0) > abs(z1 - z0)
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2

    def piece(material, off, y, across, tall, run=None, at_=None):
        """A box `across` wide and `tall` high, `off` to the side of the tray's line: `run` long at `at_`, or the whole length."""
        px, pz = (cx, cz) if at_ is None else at_
        size = length if run is None else run
        if along_x:
            gbox(material, px, y, pz + off, size, tall, across)
        else:
            gbox(material, px + off, y, pz, across, tall, size)

    for side in (-1, 1):
        piece(tray_mat, side * 0.15, TRAY_Y, 0.015, 0.06)
    d = 0.15
    while d < length:
        t = d / length
        piece(tray_mat, 0.0, TRAY_Y - 0.02, 0.3, 0.012, run=0.02, at_=(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t))
        d += 0.3
    for k, off in enumerate((-0.08, 0.0, 0.07)):
        piece(plastic_black, off, TRAY_Y - 0.004, 0.035, 0.022 - k * 0.004)


duct(-5.2, Z0 + 0.06, -5.2, BEAM_Z - BEAM_DEPTH / 2)      # the main, along the right wall
duct(-5.2 + DUCT_R, -2.1, 5.2, -2.1)                      # a branch behind the player
duct(-5.2 + DUCT_R, 0.3, 2.9, 0.3)                        # a branch over the card table
for ox, oz in ((-3.4, -2.1), (-0.6, -2.1), (2.2, -2.1), (4.6, -2.1), (-3.2, 0.3), (1.6, 0.3)):
    shell.cyl(duct_mat, 0.17, 0.1, 0.07, P(ox, DUCT_Y - DUCT_R - 0.03, oz), segs=12)
tray(-5.9, 3.3, 3.1, 3.3)
tray(0.6, Z0 + 0.05, 0.6, 3.3)

# linear fittings on wires, in four lines running away from the player; beyond the beam one more to each line
LINEAR_ON = [(-4.5, -3.3), (4.5, -3.3)]
LINEAR_FLICKER = (-4.5, 5.75)   # far off to the player's right, beyond the beam, over the last desks
for lx in (-4.5, -1.5, 1.5, 4.5):
    for lz in (-3.3, -0.9, 1.35, 5.75):
        if (lx, lz) in LINEAR_ON:
            strip = linear_glow
        elif (lx, lz) == LINEAR_FLICKER:
            strip = linear_flicker
        else:
            strip = linear_off
        gbox(frame_dark, lx, LINEAR_Y, lz, 0.06, 0.06, 1.5, bevel=0.004)
        y = LINEAR_Y - 0.0305
        shell.quad(strip, [P(lx - 0.022, y, lz + 0.73), P(lx + 0.022, y, lz + 0.73), P(lx + 0.022, y, lz - 0.73), P(lx - 0.022, y, lz - 0.73)], facing=(0, 0, -1))
        for sz in (-0.6, 0.6):
            gbox(tray_mat, lx, (LINEAR_Y + 0.03 + H) / 2, lz + sz, 0.004, H - LINEAR_Y - 0.03, 0.004)

# the camera under the beam, below the clock, looking at the table: a white collar, a smoked dome, one red light
CAMERA = (0.0, BEAM_LOW, BEAM_Z - BEAM_DEPTH / 2 + 0.12)
shell.cyl(camera_white, 0.064, 0.064, 0.028, P(CAMERA[0], CAMERA[1] - 0.014, CAMERA[2]), segs=20)
shell.ball(glass_dark, 0.05, P(CAMERA[0], CAMERA[1] - 0.03, CAMERA[2]), scale=(1, 1, 0.9), u=14, v=8)
CAMERA_LED = (CAMERA[0] + 0.03, CAMERA[1] - 0.014, CAMERA[2] - 0.058)
shell.cyl(camera_led, 0.005, 0.005, 0.006, P(*CAMERA_LED), segs=6, rot=rot_x(PI / 2))
shell_ob = shell.finish('shell', uv_scale=0.45, weighted=False)
for c in list(shell_ob.users_collection):
    c.objects.unlink(shell_ob)
C_STATIC.objects.link(shell_ob)

# the city outside: two sheets the game hangs its skyline on; in the bake they are what lights the room through the glass
SKY_LOW, SKY_HIGH, SKY_OUT = -1.3, 3.1, 2.6
SKY_ASPECT = 4.0
sky_width = (SKY_HIGH - SKY_LOW) * SKY_ASPECT


def sky_sheet(name, a, b_, u0):
    builder = Builder()
    length = math.hypot(b_[0] - a[0], b_[1] - a[1])
    u1 = u0 + length / sky_width
    builder.quad(skyline, [P(a[0], SKY_LOW, a[1]), P(b_[0], SKY_LOW, b_[1]), P(b_[0], SKY_HIGH, b_[1]), P(a[0], SKY_HIGH, a[1])], [(u0, 0), (u1, 0), (u1, 1), (u0, 1)])
    ob = builder.finish(name, weighted=False, lightmap=False)
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    C_DYNAMIC.objects.link(ob)
    return ob


sky_sheet('skyline_far', (X1 + 4.5, Z1 + SKY_OUT), (X0 - 4.5, Z1 + SKY_OUT), 0.0)
sky_sheet('skyline_left', (X1 + SKY_OUT, Z0 + 2.0), (X1 + SKY_OUT, Z1 + 4.0), 0.37)

# ---------------------------------------------------------------- furniture
log('placing furniture')
rng = random.Random(23)
SCREENS_PLACED = []
LAMPS_LIT = []
LAMPS_PLACED = []
kind_bag = []


def next_kind(prefer=None):
    global kind_bag
    if prefer:
        return prefer
    if not kind_bag:
        kind_bag = SCREEN_KINDS[:]
        rng.shuffle(kind_bag)
    return kind_bag.pop()


def on(base, source, dx, dy, z, turn=0.0, extra=None):
    """Puts a prop on something else: an offset in that thing's own frame."""
    m = base @ move(dx, dy, z) @ rot_z(turn)
    return put(source, m @ extra if extra is not None else m)


def workstation(x, z, turn, kinds=(None,), lamp=None, seat=True, standing=False):
    """A sit-stand desk with what is on it; `turn` 0 puts the person on the +z side with the screens looking towards +z.

    `standing` leaves the desk raised, its chair pushed aside.
    """
    w = at(x, z, turn)
    top = STAND if standing else SIT
    put(desk_stand if standing else desk_sit, w)
    spread = 0.29 if len(kinds) == 2 else 0.0
    for i, prefer in enumerate(kinds):
        side = (i * 2 - 1) if len(kinds) == 2 else 0
        yaw = -side * 0.2 + rng.uniform(-0.06, 0.06)
        m = w @ move(side * spread + rng.uniform(-0.03, 0.03), 0.13 + abs(side) * 0.02, top) @ rot_z(yaw)
        put(monitor, m)
        if prefer != 'off':
            kind = next_kind(prefer)
            put(screens[kind], m, C_SCREENS)
            SCREENS_PLACED.append(kind)
    on(w, keyboard, rng.uniform(-0.05, 0.05), -0.17, top, rng.uniform(-0.08, 0.08))
    on(w, mouse, 0.33 + rng.uniform(-0.03, 0.03), -0.16, top, rng.uniform(-0.3, 0.3))
    if seat:
        pushed = rng.random()
        back = (0.95 if standing else 0.56) + (0.0 if pushed < 0.5 else rng.uniform(0.1, 0.4))
        m = w @ move(rng.uniform(-0.14, 0.14) + (0.45 if standing else 0.0), -back, 0) @ rot_z(PI + rng.uniform(-0.2, 0.2) + (rng.uniform(-1.2, 1.2) if pushed > 0.6 else 0))
        put(desk_chair, m)
        if rng.random() < 0.3:
            put(hoodie, m)
    if rng.random() < 0.3:
        put(backpack_dark, w @ move(-0.75, -0.2 + rng.uniform(-0.1, 0.1), 0) @ rot_z(rng.uniform(-0.5, 0.5)) @ rot_x(-0.08))
    left, right = -0.52, 0.56
    roll = rng.random()
    if roll < 0.3:
        on(w, mug, right + rng.uniform(-0.05, 0.03), -0.05 + rng.uniform(-0.08, 0.08), top, rng.uniform(0, 6))
    elif roll < 0.6:
        on(w, can_far, right + rng.uniform(-0.05, 0.03), -0.05 + rng.uniform(-0.08, 0.08), top, rng.uniform(0, 6))
        if rng.random() < 0.4:
            on(w, can_far, right - 0.09, 0.06, top, rng.uniform(0, 6))
    if rng.random() < 0.15:
        on(w, noodles, left + 0.1, -0.2, top, rng.uniform(0, 6))
    if rng.random() < 0.4:
        on(w, rng.choice((pad_a4, sheet_a4)), left + rng.uniform(-0.05, 0.1), -0.12 + rng.uniform(-0.06, 0.06), top + 0.001, rng.uniform(-0.5, 0.5))
    if rng.random() < 0.25:
        on(w, tower, rng.choice((-0.3, 0.3)), 0.1, 0, rng.uniform(-0.08, 0.08))
    if rng.random() < 0.3:
        on(w, bin_, 0.75, -0.3, 0, rng.uniform(0, 6))
    return w


CAST = []          # near enough to the lamp to throw a shadow in the game: copied into the hidden shadow casters
TABLE_PROPS = []   # what stands on the table, for the game's check that no hand passes through it


def cast(objects):
    CAST.extend(objects)
    return objects


def polar(radius, angle):
    """A point of the table's plan by seat angle (0 is the player's seat)."""
    return math.sin(angle) * radius, -math.cos(angle) * radius


# where the eight hands rest (Puppet.ts: 0.235 to each side of the seat's middle line, 0.38 in from the seat)
HAND_RESTS = []
for angle in SEAT_ANGLES:
    seat_x, seat_z = polar(SEAT_R, angle)
    for side in (-1, 1):
        HAND_RESTS.append((seat_x - math.sin(angle) * 0.38 + side * math.cos(angle) * 0.235, seat_z + math.cos(angle) * 0.38 + side * math.sin(angle) * 0.235))


def on_table(source, name, radius, angle, turn, half, y=TABLE_H):
    """Stands something on the table and notes its box: `half` is half its size across, up and deep."""
    x, z = polar(radius, angle)
    cast(put(source, at(x, z, turn, y)))
    clear = min(math.hypot(x - hx, z - hz) for hx, hz in HAND_RESTS)
    TABLE_PROPS.append({'name': name, 'centre': [round(x, 4), round(y + half[1], 4), round(z, 4)], 'half': list(half), 'turn': round(turn, 4), 'clearance': round(clear, 3)})


# the card table, its four chairs and the lamp
put(table, at(0, 0))
for angle in SEAT_ANGLES:
    put(chair, at(math.sin(angle) * SEAT_R, -math.cos(angle) * SEAT_R, -angle))


def chair_parts(k, a):
    """A table chair as boxes in the room's space, like the table's base: across, up, and out from the table."""
    s = SEAT_H
    out = (math.sin(a), -math.cos(a))
    across = (math.cos(a), math.sin(a))

    def add(name, lx, ly, y, half, yaw=None, pitch=0.0, seat=False):
        r = SEAT_R + ly
        item = {
            'name': 'chair%d:%s' % (k, name),
            'centre': [round(r * out[0] + lx * across[0], 4), round(y, 4), round(r * out[1] + lx * across[1], 4)],
            'half': [round(v, 4) for v in half],
            'turn': round(math.atan2(out[0], out[1]) if yaw is None else yaw, 4),
        }
        if pitch:
            item['pitch'] = pitch
        if seat:
            item['seat'] = True
        CHAIR_PARTS.append(item)

    add('seat', 0, 0.02, s - 0.034, (0.24, 0.034, 0.23), seat=True)
    add('plate', 0, 0.03, s - 0.085, (0.1, 0.0175, 0.125), seat=True)
    add('column', 0, 0.02, (s - 0.1 + 0.055) / 2, (0.04, (s - 0.1 - 0.055) / 2, 0.04))
    for i in range(5):
        phi = i / 5 * 2 * PI + 0.3
        lx, ly = -math.sin(phi), math.cos(phi)
        dx, dz = ly * out[0] + lx * across[0], ly * out[1] + lx * across[1]
        add('foot', lx * 0.16, 0.02 + ly * 0.16, 0.043, (0.027, 0.043, 0.152), yaw=math.atan2(dx, dz))
    # the back leans away from the table (pitch), its lower edge 12.5 cm above the seat; an arm at each side carries it
    add('backrest', 0, 0.285, s + CHAIR_BACK, (0.226, 0.262, 0.013), pitch=0.13)
    for side, name in ((-1, 'spine_a'), (1, 'spine_b')):
        add(name, side * 0.22, 0.267, s + 0.075, (0.014, 0.14, 0.02))
        add(name + '_low', side * 0.21, 0.18, s - 0.056, (0.02, 0.014, 0.1))


CHAIR_PARTS = []
for k, angle in enumerate(SEAT_ANGLES):
    chair_parts(k, angle)
# The only places on the table no hand rests on or reaches across are the two gaps beside the player, between
# their hands and the neighbours' (the gaps on the far side are 17 cm wide): one tired thing stands in each.
on_table(coffee, 'coffee', 0.50, 0.915, 0.4, (0.044, 0.062, 0.044))
on_table(energy_can, 'energy_drink', 0.50, -0.915, 2.2, (0.0275, 0.068, 0.0275))
log('on the table:', [(item['name'], item['clearance']) for item in TABLE_PROPS])
# The lamp and the glass top are drawn by the game; in the bake the lamp's light is the key placed with the lights,
# and it falls through the table onto the floor.
dynamic = []
for made in (make_pendant(), make_glass()):
    for c in list(made.users_collection):
        c.objects.unlink(made)
    C_DYNAMIC.objects.link(made)
    made.hide_render = True
    dynamic.append(made)
lamp_object = dynamic[0]
rose = Builder()
rose.cyl(frame_dark, 0.05, 0.035, 0.03, (0, 0, H - 0.015), segs=14)
put(proto(rose.finish('lamp_rose')), Matrix.Identity(4))

# rows in front of the player, every screen turned towards the table; the two places on the player's left of the
# first row are the glass office
ROW_X = [-5.15, -3.65, -0.75, 0.75, 3.65, 5.15]
plan = [
    (3.0, [('shop',), ('buildFailed', 'stream'), ('alert',), ('video',), None, None]),
    (4.95, [('chat',), ('code',), ('sheet',), ('jobs',), ('stocks', 'dashboard'), ('game',)]),
    (6.72, [(None,), ('off',), (None, None), (None,), (None,), ('off', None)]),
]
STANDING = {(1, 1), (2, 4)}   # desks left raised: (row, place)
for r_index, (row_z, row) in enumerate(plan):
    for i, kinds in enumerate(row):
        if kinds is not None:
            workstation(ROW_X[i] + rng.uniform(-0.02, 0.02), row_z, PI, kinds, standing=(r_index, i) in STANDING)
# on the right, an island facing the table
workstation(-4.45, -1.2, PI / 2, ('jobs',))
workstation(-4.45, -2.75, PI / 2, ('stocks', 'video'), standing=True)
# behind the player
workstation(-1.5, -3.45, 0.0, ('sheet',))
workstation(0.0, -3.45, 0.0, ('buildFailed', 'code'))
workstation(1.5, -3.45, 0.0, ('slides',))

# the wall behind the player: the coffee point, the fridge, snacks; the door out and its sign; the printer
s = at(X0 + 0.31, -3.45, PI / 2)     # on the right wall, where the player's seat sees it past the column
put(coffee_counter, s)
on(s, noodles, 0.45, -0.1, 0.9, 0.4)
on(s, mug, 0.62, 0.05, 0.9, 1.0)
put(fridge, at(-2.9, Z0 + 0.33))
put(snack_shelf, at(-3.8, Z0 + 0.2))
put(door, at(3.75, Z0))
put(exit_sign, at(3.75, Z0 + 0.03, 0.0, 2.33))
put(printer, at(4.9, Z0 + 0.42, 0.0))
# the right wall: the display, the glass board, under it the camp bed of whoever no longer goes home
put(tv_body, at(X0 + 0.11, -1.4, PI / 2, 1.66))
put(whiteboard_frame, at(X0, 1.4, PI / 2, 1.45))
put(campbed, at(X0 + 0.42, 1.25))
put(pot_small, at(X0 + 0.4, -0.05))
put(calathea, at(X0 + 0.4, -0.05, 0.6, 0.22))
# the left wall behind the office: a sofa under the lettering, a low table with what was left on it, a lamp nobody lit
put(sofa, at(X1 - 0.5, -1.15, -PI / 2))
s = at(4.55, -1.15)
put(low_table, s)
on(s, mug, 0.1, 0.05, 0.382, 2.0)
on(s, noodles, -0.12, -0.08, 0.382, 1.0)
put(pouf, at(3.85, -1.8, 0.4))
put(floor_lamp, at(X1 - 0.35, -2.5))
put(pot_big, at(X1 - 0.45, -3.95))
put(tree, at(X1 - 0.45, -3.95, 1.0, 0.36) @ Matrix.Translation(-tree_base))
# a planter before each column
for sx, pt in ((-1, 0.4), (1, 2.6)):
    put(pot_big, at(sx * 2.3, 3.62))
    put(calathea, at(sx * 2.3, 3.62, pt, 0.36))

# ---------------------------------------------------------------- the glass office: black frames, nobody in, its chair turned to the table
OFFICE = (3.2, LEFT_WINDOWS_FROM, X1, 3.06)   # x0, z0, x1, z1: against the windows, its long glass wall towards the card table
ox0, oz0, ox1, oz1 = OFFICE
POST = 0.045
office = Builder()
front_posts = [oz0 + (oz1 - oz0) * k / 3 for k in range(4)]
side_posts = [ox0 + (ox1 - ox0) * k / 3 for k in range(4)]
for z in front_posts:
    gbox(steel_black, ox0, H / 2, z, POST, H, POST, b=office)
for x in side_posts[1:]:
    for z in (oz0, oz1):
        gbox(steel_black, x, H / 2, z, POST, H, POST, b=office)
for y, t in ((0.03, 0.06), (2.15, 0.04), (H - 0.03, 0.06)):
    gbox(steel_black, ox0, y, (oz0 + oz1) / 2, POST, t, oz1 - oz0, b=office)
    for z in (oz0, oz1):
        gbox(steel_black, (ox0 + ox1) / 2, y, z, ox1 - ox0, t, POST, b=office)
# the door is the middle bay of the long wall: a rail at its foot, a long steel pull
dz0, dz1 = front_posts[1], front_posts[2]
gbox(steel_black, ox0, 0.1, (dz0 + dz1) / 2, 0.03, 0.08, dz1 - dz0 - POST, b=office)
gbox(metal_steel, ox0 - 0.055, 1.1, dz0 + 0.13, 0.022, 0.6, 0.022, b=office)
for y in (0.86, 1.34):
    gbox(metal_steel, ox0 - 0.03, y, dz0 + 0.13, 0.05, 0.016, 0.016, b=office)
put(proto(office.finish('office_frame')), Matrix.Identity(4))
put(boss_desk, at(4.55, 1.68, PI / 2))
put(monitor, at(4.55, 1.68, PI / 2) @ move(0.5, 0.12, TABLE_H + 0.03) @ rot_z(-0.25))
put(boss_chair, at(5.3, 1.72, math.atan2(-5.3, -1.72)))
# The glass itself is drawn by the game (see Room.ts): one sheet to each wall, its picture laid along the wall and up
# it (the left half of the picture is the long wall, the right half an end wall, 2.8 m to each half and to its height).
panes = Builder()


def pane(a, b_, half):
    y0, y1 = 0.06, H - 0.06
    length = math.hypot(b_[0] - a[0], b_[1] - a[1])
    u0, u1 = half * 0.5, half * 0.5 + 0.5 * length / 2.8
    panes.quad(office_glass, [P(a[0], y0, a[1]), P(b_[0], y0, b_[1]), P(b_[0], y1, b_[1]), P(a[0], y1, a[1])], [(u0, y0 / H), (u1, y0 / H), (u1, y1 / H), (u0, y1 / H)])


pane((ox0, oz0), (ox0, oz1), 0)   # the long wall, read from the room
pane((ox1, oz0), (ox0, oz0), 1)   # the end towards the player
pane((ox0, oz1), (ox1, oz1), 1)   # the end towards the rows of desks
office_panes = panes.finish('office_glass', weighted=False, lightmap=False)
for c in list(office_panes.users_collection):
    c.objects.unlink(office_panes)
C_DYNAMIC.objects.link(office_panes)
office_panes.hide_render = True

# ---------------------------------------------------------------- round the table: what the night has piled up
# Everything here is below the sight lines from the player's seat to the screens, the whiteboard, the clock and
# the banners. Nothing tall stands between yaw 22 and 55 degrees either side, where the posters and the heads of the
# players to the left and right are: the coat stand is further round, the fan is a low one on the floor.
BOX_H = BOX_SIZE[2]


def parcel(x, z, turn, y=0.0):
    m = at(x, z, turn, y)
    cast(put(box, m) + put(box_label, m))
    return m


def smooth(points, step=0.08):
    """Points along a rounded line through `points`."""
    pts = [Vector(q) for q in points]
    ext = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        count = max(2, int((p2 - p1).length / step))
        for k in range(count):
            t = k / count
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    out.append(pts[-1])
    return out


floor_cables = Builder()


def cable(points, material=None, radius=0.0045):
    """A flex lying on the carpet through game points (x, z)."""
    floor_cables.tube(material or plastic_black, smooth([P(x, radius, z) for x, z in points]), radius, segs=4)


# Under a glass table everything by the chairs is on show: two bags and the flexes that feed the phones, no more.
cast(put(backpack_dark, at(1.25, -0.12, -2.0) @ rot_x(-0.1)))
cast(put(power_strip, at(1.52, 0.22, 0.9)))
cable([(1.63, 0.31), (2.0, 0.45), (2.5, 0.1), (2.9, -0.5), (3.6, -0.9), (4.2, -0.8)])
cable([(1.43, 0.15), (1.38, 0.04), (1.33, -0.05), (1.29, -0.1)], plastic_white, 0.003)
cast(put(backpack_dark, at(-1.25, -0.1, 2.02) @ rot_x(-0.08)))
cast(put(power_strip, at(-1.42, 1.12, -0.7)))
cable([(-1.55, 1.22), (-2.3, 1.7), (-3.3, 2.0), (-4.5, 2.6), (-5.5, 2.95), (-5.93, 3.0)])
cable([(-1.38, 1.07), (-1.52, 0.96), (-1.72, 0.9)], plastic_white, 0.003)
cast(put(proto(floor_cables.finish('floor_cables', weighted=False)), Matrix.Identity(4)))

# ---------------------------------------------------------------- where the game hangs its drawn content
FACE = BEAM_Z - BEAM_DEPTH / 2 - 0.006
mark('anchor_clock', 0.0, 2.46, FACE, PI)
mark('anchor_banner_0', 2.14, 2.5, FACE, PI)
mark('anchor_banner_1', -2.14, 2.5, FACE, PI)
mark('anchor_banner_2', X0 + 0.006, 2.42, 1.4, PI / 2)
mark('anchor_banner_3', X1 - 0.006, 2.42, -1.15, -PI / 2)
mark('anchor_banner_4', -1.2, 2.45, Z0 + 0.006, 0.0)
mark('anchor_poster_0', 2.3, 1.62, BEAM_Z - COLUMN / 2 - 0.006, PI)
mark('anchor_poster_1', -2.3, 1.62, BEAM_Z - COLUMN / 2 - 0.006, PI)
mark('anchor_poster_2', X0 + 0.006, 1.62, 3.45, PI / 2)
mark('anchor_poster_3', X1 - 0.006, 1.55, -3.0, -PI / 2)
mark('anchor_poster_4', 2.6, 1.6, Z0 + 0.006, 0.0)
mark('anchor_whiteboard', X0 + 0.012, 1.45, 1.4, PI / 2)
mark('anchor_television', X0 + 0.114, 1.66, -1.4, PI / 2)
mark('anchor_lamp', 0.0, LAMP_LOW, 0.0, 0.0)


WASHERS = []


def washer(x, y, z, turn, length):
    """A washer `length` long on the wall at (x, y, z), the wall facing `turn`."""
    m = Matrix.Translation(P(x, y, z)) @ rot_z(turn)
    if length not in WASHER_PROTOS:
        WASHER_PROTOS[length] = proto(make_washer(length))
    put(WASHER_PROTOS[length], m)
    WASHERS.append((m @ Vector((0, -0.1, -0.02)), m.to_3x3() @ Vector((0, 0.32, -1)), length))


for sx in (-1, 1):
    washer(sx * 2.14, 2.778, FACE + 0.006, PI, 3.2)
    washer(sx * 2.3, 2.09, BEAM_Z - COLUMN / 2, PI, 0.62)
washer(X0, 2.69, 1.4, PI / 2, 2.3)
washer(X1, 2.69, -1.15, -PI / 2, 2.3)
washer(X0, 2.09, 3.45, PI / 2, 0.62)


def sheet(material, name, w, h, x, y, z, turn, into):
    b = Builder()
    b.quad(material, [(-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2)], [(0, 0), (1, 0), (1, 1), (0, 1)])
    ob = b.finish(name, weighted=False, lightmap=False)
    ob.matrix_world = Matrix.Translation(P(x, y, z)) @ rot_z(turn)
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    into.objects.link(ob)
    return ob


# the television lights its corner in the bake; the signs are only stand-ins for preview pictures
sheet(tv_glow, 'tv_light', 1.6, 0.9, X0 + 0.118, 1.66, -1.4, PI / 2, C_EMIT)
sheet(pv_clock, 'pv_clock', 0.78, 0.22, 0.0, 2.46, FACE - 0.004, PI, C_PREVIEW)
for name, w, h, x, y, z, turn in (
    ('b0', 3.3, 0.4, 2.14, 2.5, FACE - 0.004, PI), ('b1', 3.3, 0.4, -2.14, 2.5, FACE - 0.004, PI),
    ('b2', 2.4, 0.36, X0 + 0.01, 2.42, 1.4, PI / 2), ('b3', 2.4, 0.36, X1 - 0.01, 2.42, -1.15, -PI / 2),
):
    sheet(pv_banner, 'pv_' + name, w, h, x, y, z, turn, C_PREVIEW)
for name, x, y, z, turn in (('p0', 2.3, 1.62, BEAM_Z - COLUMN / 2 - 0.01, PI), ('p1', -2.3, 1.62, BEAM_Z - COLUMN / 2 - 0.01, PI), ('p2', X0 + 0.01, 1.62, 3.45, PI / 2)):
    sheet(pv_poster, 'pv_' + name, 0.6, 0.8, x, y, z, turn, C_PREVIEW)
sheet(pv_paper, 'pv_wb', 2.4, 1.2, X0 + 0.014, 1.45, 1.4, PI / 2, C_PREVIEW)

# ---------------------------------------------------------------- lights
log('lights')


def spot(name, location, direction, watts, color, angle, blend, radius=0.03):
    data = bpy.data.lights.new(name, 'SPOT')
    data.energy = watts
    data.color = color
    data.spot_size = min(angle * 2, PI * 0.98)
    data.spot_blend = blend
    data.shadow_soft_size = radius
    ob = bpy.data.objects.new(name, data)
    ob.location = location
    ob.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(ob)
    return ob


KEY = spot('key', P(0, KEY_HEIGHT, 0), (0, 0, -1), KEY_WATTS, KEY_COLOR, KEY_ANGLE, KEY_BLEND, radius=0.05)
# The bulb shows under the shade's rim, so some of its light leaves sideways and reaches the walls. The game's lamp
# is a cone on the table only; this spill is baked, with the shadows the things round the table throw in it.
SPILL_CANDELA = float(option('--spill', default=0.0))
spot('spill', P(0, LAMP_BULB, 0), (0, 0, -1), SPILL_CANDELA * 4 * PI * PI, KEY_COLOR, 1.43, 0.25, radius=0.03)
DESK_LIGHTS = []
DESK_GLARE = []
for m, lamp_head, lamp_aim in LAMPS_LIT:
    aim = (m.to_3x3() @ lamp_aim).normalized()
    head = m @ lamp_head + aim * 0.05
    DESK_GLARE.append(m @ lamp_head + aim * 0.14)
    DESK_LIGHTS.append(spot('desk_lamp', head, aim, float(option('--desk-lamp', default=90.0)), srgb(0xffd9a8), 1.1, 0.6, radius=0.03))

# each washer is a strip of light as long as its bar (watts for each metre of it)
for i, (where, aim, length) in enumerate(WASHERS):
    data = bpy.data.lights.new('washer_%d' % i, 'AREA')
    data.shape = 'RECTANGLE'
    data.size = length - 0.04
    data.size_y = 0.02
    data.energy = length * float(option('--washers', default=1.0))
    data.color = srgb(0xe2eaff)
    ob = bpy.data.objects.new('washer_%d' % i, data)
    ob.location = where
    ob.rotation_euler = Vector(aim).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(ob)

world = bpy.data.worlds.new('night')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.006, 0.008, 0.014, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = float(option('--world', default=1.0))
scene.world = world

# ---------------------------------------------------------------- finish the scene: drop prototypes, join the room
for ob in PROTOS:
    bpy.data.objects.remove(ob, do_unlink=True)
bpy.context.view_layer.update()
log('copies placed:', sum(COUNT.values()))


def join(objects, name):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.make_single_user(object=True, obdata=True)
        bpy.ops.object.join()
    else:
        objects[0].data = objects[0].data.copy()
    out = bpy.context.view_layer.objects.active
    out.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return out


# a hidden twin of the table and its chairs, so only they (and not the whole room) are drawn into the lamp's shadow
twins = []
for ob in [o for o in C_STATIC.objects if o.data.name in ('table', 'meeting_chair') or o in CAST]:
    twin = bpy.data.objects.new('twin', ob.data)
    twin.matrix_world = ob.matrix_world
    C_DYNAMIC.objects.link(twin)
    twins.append(twin)
casters = join(twins, 'casters')
casters.data.materials.clear()
casters.data.materials.append(caster)
for p in casters.data.polygons:
    p.material_index = 0
casters.hide_render = True

room = join(list(C_STATIC.objects), 'room')
room.data.calc_loop_triangles()
log('room joined:', len(room.data.loop_triangles), 'triangles,', len(room.material_slots), 'materials')

by_kind = {}
for ob in C_SCREENS.objects:
    by_kind.setdefault(ob.data.name, []).append(ob)
for name, objects in by_kind.items():
    join(objects, name.replace('screen_', 'screens_'))
log('screens:', {k: SCREENS_PLACED.count(k) for k in SCREEN_KINDS})

# ---------------------------------------------------------------- render settings
scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA'):
    try:
        prefs.compute_device_type = kind
        prefs.get_devices()
        if any(d.type == kind for d in prefs.devices):
            break
    except Exception:
        continue
for d in prefs.devices:
    d.use = d.type != 'CPU'
scene.cycles.device = 'GPU'
scene.cycles.use_adaptive_sampling = True
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 4
scene.cycles.caustics_reflective = False
scene.cycles.caustics_refractive = False
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
scene.view_settings.exposure = 0.0
scene.display_settings.display_device = 'sRGB'

VIEWS = {'front': (0.0, 0.12), 'left': (1.2, 0.1), 'right': (-1.2, 0.1), 'back': (2.6, 0.1), 'down': (0.0, 0.75), 'level': (0.0, 0.0), 'up': (0.0, -0.5)}


def camera_for(view):
    data = bpy.data.cameras.new('eye')
    data.sensor_fit = 'VERTICAL'
    data.angle_y = math.radians(62)
    data.clip_start = 0.03
    ob = bpy.data.objects.new('eye', data)
    scene.collection.objects.link(ob)
    if view == 'top':
        ob.location = P(0, 16, 1.3)
        ob.rotation_euler = Vector((0, 0, -1)).to_track_quat('-Z', 'Y').to_euler()
        data.angle_y = math.radians(float(option('--top-fov', default=50)))
        data.clip_start = 16 - 2.15   # looks in under the ceiling and the beam
        return ob
    yaw, pitch = VIEWS[view]
    cos = math.cos(pitch)
    direction = P(math.sin(yaw) * cos, -math.sin(pitch), math.cos(yaw) * cos)
    ob.location = P(*EYE)
    ob.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    return ob


preview = option('--preview')
if preview:
    view = option('--view', default='front')
    size = option('--size', 2, ['1280', '800'])
    scene.render.resolution_x, scene.render.resolution_y = int(size[0]), int(size[1])
    scene.cycles.samples = int(option('--spp', default='128'))
    scene.cycles.use_denoising = True
    scene.camera = camera_for(view)
    if view == 'top':
        room_hide = [p for p in room.data.polygons if p.center.z > 2.6]
        for p in room_hide:
            p.hide = True
    scene.render.filepath = os.path.abspath(preview)
    scene.render.image_settings.file_format = 'PNG'
    log('rendering', view)
    bpy.ops.render.render(write_still=True)
    log('preview written', preview)

# ---------------------------------------------------------------- lightmap
if '--bake' in ARGS:
    size = int(option('--lm', default='2048'))
    spp = int(option('--bake-spp', default='768'))
    for ob in C_PREVIEW.objects:
        ob.hide_render = True
    me = room.data
    activate(room)
    log('packing lightmap islands')
    me.uv_layers.active = me.uv_layers['lm']
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, margin_method='ADD', margin=2.5 / size, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')
    me.uv_layers['UVMap'].active_render = True
    log('packed')

    def target(name):
        image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
        image.colorspace_settings.name = 'Non-Color'
        for slot in room.material_slots:
            nodes = slot.material.node_tree.nodes
            node = nodes.get('BAKE') or nodes.new('ShaderNodeTexImage')
            node.name = 'BAKE'
            node.image = image
            nodes.active = node
        return image

    def bake(name, passes, samples, kind='DIFFUSE'):
        image = target(name)
        scene.cycles.samples = samples
        scene.cycles.use_adaptive_sampling = False
        scene.cycles.use_denoising = False
        activate(room)
        me.uv_layers.active = me.uv_layers['lm']
        log('baking', name, samples, 'samples')
        if kind == 'DIFFUSE':
            bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, margin=6, margin_type='EXTEND', use_clear=True, target='IMAGE_TEXTURES')
        else:
            bpy.ops.object.bake(type=kind, margin=6, margin_type='EXTEND', use_clear=True, target='IMAGE_TEXTURES')
        data = np.empty(size * size * 4, dtype=np.float32)
        image.pixels.foreach_get(data)
        log('baked', name)
        return data.reshape(size, size, 4)[:, :, :3]

    def denoised(name, data):
        """Cycles does not denoise a bake, and the grain of a lightmap shows on every plain wall. The baked picture
        goes through the compositor's denoiser instead, which keeps the edges of shadows and of the islands."""
        if '--noisy' in ARGS:
            return data
        height, width = data.shape[:2]
        noisy = bpy.data.images.new(name + '_noisy', width, height, alpha=False, float_buffer=True)
        noisy.colorspace_settings.name = 'Non-Color'
        rgba = np.ones((height, width, 4), dtype=np.float32)
        rgba[:, :, :3] = data
        noisy.pixels.foreach_set(rgba.ravel())
        noisy.filepath_raw = os.path.join(WIP, name + '_noisy.exr')
        noisy.file_format = 'OPEN_EXR'
        noisy.save()
        loaded = bpy.data.images.load(noisy.filepath_raw)
        loaded.colorspace_settings.name = 'Non-Color'
        if scene.camera is None:
            scene.camera = camera_for('front')
        scene.use_nodes = True
        tree = scene.node_tree
        tree.nodes.clear()
        picture = tree.nodes.new('CompositorNodeImage')
        picture.image = loaded
        clean = tree.nodes.new('CompositorNodeDenoise')
        clean.use_hdr = True
        out = tree.nodes.new('CompositorNodeComposite')
        tree.links.new(picture.outputs['Image'], clean.inputs['Image'])
        tree.links.new(clean.outputs['Image'], out.inputs['Image'])
        scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = width, height, 100
        scene.render.image_settings.file_format = 'OPEN_EXR'
        scene.render.image_settings.color_mode = 'RGB'
        scene.render.image_settings.color_depth = '32'
        scene.render.filepath = os.path.join(WIP, name + '_clean.exr')
        bpy.ops.render.render(write_still=True)
        scene.use_nodes = False
        result = bpy.data.images.load(scene.render.filepath)
        result.colorspace_settings.name = 'Non-Color'
        values = np.empty(width * height * result.channels, dtype=np.float32)
        result.pixels.foreach_get(values)
        for used in (noisy, loaded, result):
            bpy.data.images.remove(used)
        for leftover in (name + '_noisy.exr', name + '_clean.exr'):
            os.remove(os.path.join(WIP, leftover))
        log('denoised', name)
        return np.maximum(values.reshape(height, width, -1)[:, :, :3], 0)

    KEY.hide_render = True
    direct = denoised('lm_direct', bake('lm_direct', {'DIRECT'}, spp))
    KEY.hide_render = False
    bounce = denoised('lm_bounce', bake('lm_bounce', {'INDIRECT'}, spp * 2))
    world.light_settings.distance = 1.8
    occlusion = denoised('lm_ao', bake('lm_ao', set(), 96, kind='AO'))
    total = direct + bounce + occlusion * np.array(FILL, dtype=np.float32)
    np.save(os.path.join(WIP, 'lightmap_linear.npy'), total.astype(np.float16))
    lit = total.max(axis=2)
    peak = float(np.clip(np.percentile(lit[lit > 0], 99.5), 0.6, 1.6))
    encoded = np.clip(total / peak, 0, 1)
    encoded = np.where(encoded <= 0.0031308, encoded * 12.92, 1.055 * np.power(encoded, 1 / 2.4) - 0.055)
    out = bpy.data.images.new('lightmap', size, size, alpha=False)
    out.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((size, size, 4), dtype=np.float32)
    rgba[:, :, :3] = encoded
    out.pixels.foreach_set(rgba.ravel())
    out.filepath_raw = os.path.join(WIP, 'lightmap.png')
    out.file_format = 'PNG'
    out.save()
    log('lightmap written, peak', peak, 'mean', float(lit[lit > 0].mean()))

    # the failing ceiling panel alone, everything else dark: a map of its own, which the game fades in and out
    saved = []
    for material in bpy.data.materials:
        if material.use_nodes:
            for node in material.node_tree.nodes:
                if node.type == 'BSDF_PRINCIPLED':
                    socket = node.inputs['Emission Strength']
                    saved.append((socket, socket.default_value))
                    socket.default_value = 0.0
    lights = [o for o in bpy.data.objects if o.type == 'LIGHT' and not o.hide_render]
    for ob in lights:
        ob.hide_render = True
    night = world.node_tree.nodes['Background'].inputs['Strength']
    night_strength = night.default_value
    night.default_value = 0.0
    principled(linear_flicker).inputs['Emission Strength'].default_value = LINEAR
    flicker = denoised('lm_flicker', bake('lm_flicker', {'DIRECT', 'INDIRECT'}, spp))
    for socket, value in saved:
        socket.default_value = value
    for ob in lights:
        ob.hide_render = False
    night.default_value = night_strength
    half = size // 2
    flicker = flicker.reshape(half, 2, half, 2, 3).mean(axis=(1, 3))
    lit = flicker.max(axis=2)
    flicker_peak = float(np.clip(np.percentile(lit[lit > 0], 99.7), 0.02, 4.0)) if (lit > 0).any() else 1.0
    encoded = np.clip(flicker / flicker_peak, 0, 1)
    encoded = np.where(encoded <= 0.0031308, encoded * 12.92, 1.055 * np.power(encoded, 1 / 2.4) - 0.055)
    out = bpy.data.images.new('flicker', half, half, alpha=False)
    out.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((half, half, 4), dtype=np.float32)
    rgba[:, :, :3] = encoded
    out.pixels.foreach_set(rgba.ravel())
    out.filepath_raw = os.path.join(WIP, 'flicker.png')
    out.file_format = 'PNG'
    out.save()
    log('flicker map written, peak', flicker_peak)

    # ------------------------------------------------------------ export
    for slot in room.material_slots:
        nodes = slot.material.node_tree.nodes
        if nodes.get('BAKE'):
            nodes.remove(nodes['BAKE'])
    untint_for_export()
    casters.hide_render = False
    bpy.ops.object.select_all(action='DESELECT')
    exported = [room, casters] + [o for o in bpy.data.objects if o.name.startswith('screens_')] + list(C_DYNAMIC.objects) + list(C_MARK.objects)
    for ob in exported:
        ob.hide_set(False)
        ob.select_set(True)
    raw = os.path.join(WIP, 'room_raw.glb')
    bpy.ops.export_scene.gltf(filepath=raw, export_format='GLB', use_selection=True, export_apply=False, export_yup=True, export_texcoords=True, export_normals=True,
                              export_materials='EXPORT', export_cameras=False, export_lights=False, export_extras=False, export_animations=False, export_image_format='AUTO')
    info = {
        'lightmapPeak': peak,
        'tints': {name: list(value) for name, value in roomkit.TINTS.items()},
        'surfaces': {name: list(value) for name, value in roomkit.ROUGH.items()},
        'screens': {k: SCREENS_PLACED.count(k) for k in SCREEN_KINDS},
        'screenGlow': SCREEN_GLOW,
        'key': {'candela': KEY_CANDELA, 'color': list(KEY_COLOR), 'angle': KEY_ANGLE, 'penumbra': KEY_BLEND, 'height': KEY_HEIGHT},
        'lampLow': LAMP_LOW,
        'lampBulb': LAMP_BULB,
        'lampRadius': LAMP_RADIUS,
        'props': TABLE_PROPS,
        'base': TABLE_BASE,
        'chairs': CHAIR_PARTS,
        'glass': {'top': TABLE_H, 'thick': GLASS_THICK, 'radius': TABLE_R},
        'troffers': [[x, LINEAR_Y - 0.03, z] for x, z in LINEAR_ON],
        'flicker': {'peak': flicker_peak, 'position': [LINEAR_FLICKER[0], LINEAR_Y - 0.03, LINEAR_FLICKER[1]]},
        'camera': [round(c, 4) for c in CAMERA_LED],
        'office': {'x': [ox0, ox1], 'z': [oz0, oz1]},
        'glare': [[round(c, 3) for c in (v.x, v.z, -v.y)] for v in DESK_GLARE],
        'skyline': {'low': SKY_LOW, 'high': SKY_HIGH},
        'room': {'x': [X0, X1], 'z': [Z0, Z1], 'height': H},
    }
    with open(os.path.join(WIP, 'room.json'), 'w') as handle:
        json.dump(info, handle, indent=1)
    # for the packer: where each material's relief pictures are
    with open(os.path.join(WIP, 'room_maps.json'), 'w') as handle:
        json.dump(roomkit.MAPS, handle, indent=1)
    log('exported', raw)

save = option('--save')
if save:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(save))
log('done')
