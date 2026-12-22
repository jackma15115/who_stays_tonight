"""The strand atlas of generated hair: one 1024 x 1024 RGBA image, made here by script (numpy only, no bpy).

    <blender python> pipeline/hair/strands.py [out.png]

RGB is grey: fine strand lines in a few soft groups; the hair's colour comes from the tint and the vertex colours, so one
atlas serves every colour. Every lock's shape is geometry (flow.py): it narrows to its point itself. The alpha is
therefore solid from the root on and only parts the last stretch of a lock into two to four clean finer points: no
frayed edges, no loose islands, nothing that a mip level could break into dots.

Tiles (see TILES), each root (top) to tip (bottom), all at about TEXEL metres to the texel across:
    wide_a..c     192 px    a lock of 3 to 5 cm, ends in four points
    mid_a..c       96 px    1.5 to 3 cm, two or three points
    slim_a..b      48 px    under 1.5 cm, one point
    hair_a..d      16 px    a single thin strand
    cap          1024 x 96  closed strands, for the cap under the locks
Between BAND - and BAND + down each lock tile lies its light: strands that catch the lamp one a little higher than the
next. flow.py lays that stretch of the tile where the head's round turns from up to out, so the locks of a head share one
broken band of light.
"""

import os
import struct
import sys
import zlib

import numpy as np

SIZE = 1024
TEXEL = 0.0002  # metres of hair per texel, across
LOCK_H = 896
BAND = 0.27  # where along a tile its light lies
POINTS_FROM = 0.84  # from here down a tile parts into its finer points
TILES = {}
_x = 0
for _name, _w in [("wide_a", 192), ("wide_b", 192), ("wide_c", 192), ("mid_a", 96), ("mid_b", 96), ("mid_c", 96), ("slim_a", 48), ("slim_b", 48), ("hair_a", 16), ("hair_b", 16), ("hair_c", 16), ("hair_d", 16)]:
    TILES[_name] = (_x, 0, _w, LOCK_H)
    _x += _w
TILES["cap"] = (0, LOCK_H + 16, SIZE, SIZE - LOCK_H - 16)
CLASSES = {"wide": ("wide_a", "wide_b", "wide_c"), "mid": ("mid_a", "mid_b", "mid_c"), "slim": ("slim_a", "slim_b"), "hair": ("hair_a", "hair_b", "hair_c", "hair_d")}
POINTS = {"wide_a": 4, "wide_b": 3, "wide_c": 4, "mid_a": 2, "mid_b": 3, "mid_c": 2, "slim_a": 1, "slim_b": 1}


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def noise1(rng, n, cells):
    """Smooth 1D noise over n samples, `cells` bumps, in -1..1."""
    knots = rng.uniform(-1.0, 1.0, cells + 3)
    x = np.linspace(0.0, cells, n)
    i = np.floor(x).astype(int)
    f = x - i
    f = f * f * (3.0 - 2.0 * f)
    return knots[i] * (1.0 - f) + knots[i + 1] * f


def soften(row, passes):
    for _ in range(passes):
        row = (np.roll(row, 1) + 2.0 * row + np.roll(row, -1)) / 4.0
    return row


def unit(row):
    row = row - row.mean()
    return row / max(1e-6, np.abs(row).max())


def strand_field(rng, w, h, light=True):
    """Strands running down a tile: fine lines, gathered in soft groups, none ruled: they wander a texel or two together."""
    pad = 24
    n = w + 2 * pad
    fine = unit(soften(rng.uniform(-1.0, 1.0, n), 1))
    group = unit(soften(rng.uniform(-1.0, 1.0, n), 40))
    broad = unit(soften(rng.uniform(-1.0, 1.0, n), 400))
    # a few strands lie proud of the rest, a few gaps between them are darker
    lines = np.zeros(n)
    for _ in range(max(2, n // 11)):
        at, wide = rng.uniform(0, n), rng.uniform(0.7, 1.5)
        lines += rng.uniform(0.5, 1.0) * np.exp(-(((np.arange(n) - at) / wide) ** 2))
    gaps = np.zeros(n)
    for _ in range(max(2, n // 15)):
        at, wide = rng.uniform(0, n), rng.uniform(0.7, 1.7)
        gaps += rng.uniform(0.5, 1.0) * np.exp(-(((np.arange(n) - at) / wide) ** 2))
    lines, gaps = np.clip(lines, 0, 1), np.clip(gaps, 0, 1)
    t = (np.arange(h) + 0.5) / h
    x = np.arange(w) + 0.5
    # each strand fades in and out along its way (few bumps: long, calm streaks)
    swell = np.stack([noise1(rng, h, 5) for _ in range(n // 5 + 2)], axis=1)
    swell2 = np.stack([noise1(rng, h, 4) for _ in range(n // 5 + 2)], axis=1)
    warp = 2.2 * noise1(rng, h, 3)[:, None] + 1.1 * np.stack([noise1(rng, h, 4) for _ in range(5)], axis=1)[:, np.minimum(4, (x / w * 5).astype(int))] * 0.0
    at = np.clip(x[None, :] + pad + warp, 0, n - 2)
    i = at.astype(int)
    f = at - i
    rows = np.arange(h)[:, None]

    def take(row):
        return row[i] * (1.0 - f) + row[i + 1] * f

    def take2(field):
        a = at / 5.0
        k = np.minimum(field.shape[1] - 2, a.astype(int))
        g = a - k
        return field[rows, k] * (1.0 - g) + field[rows, k + 1] * g

    a, b = take2(swell), take2(swell2)
    lum = 0.66 + 0.05 * take(broad) + 0.075 * take(group) * (0.8 + 0.4 * a) + 0.055 * take(fine)
    lum += 0.15 * take(lines) * (0.55 + 0.45 * a) - 0.17 * take(gaps) * (0.55 + 0.45 * b)
    if light:
        # the light: every strand catches it at its own height and strength; edges of the band run out along the strands
        shift = unit(soften(rng.uniform(-1.0, 1.0, n), 2)) * 0.035 + unit(soften(rng.uniform(-1.0, 1.0, n), 30)) * 0.03
        power = 0.45 + 0.35 * unit(soften(rng.uniform(-1.0, 1.0, n), 2)) + 0.2 * unit(soften(rng.uniform(-1.0, 1.0, n), 20))
        d = (t[:, None] - BAND - take(shift)) / 0.085
        lum += 0.2 * np.exp(-np.abs(d) ** 1.6) * take(np.clip(power, 0.05, 1.0))
    return lum


def points_mask(rng, w, h, count):
    """Solid down to the last stretch, which parts into `count` clean points. Alpha 0..1, about two texels soft."""
    y = np.arange(h) + 0.5
    x = np.arange(w) + 0.5
    t = y / h
    if count <= 1:
        c = w / 2.0
        s = np.clip((t - 0.93) / 0.065, 0.0, 1.0)
        hw = (0.5 * w + 2.0) * (1.0 - s ** 2.0)
        return np.clip((hw[:, None] - np.abs(x[None, :] - c)) / 2.0 + 0.5, 0.0, 1.0) * (hw > 1.2)[:, None]
    share = rng.uniform(0.75, 1.25, count)
    edges = np.concatenate([[0.0], np.cumsum(share) / share.sum()]) * w
    out = np.zeros((h, w))
    for k in range(count):
        a, b = edges[k], edges[k + 1]
        opens = rng.uniform(POINTS_FROM, 0.9)
        reach = rng.uniform(0.95, 0.995)
        s = np.clip((t - opens) / (reach - opens), 0.0, 1.0)
        c = 0.5 * (a + b) + rng.uniform(-0.2, 0.2) * (b - a) * s
        hw = (0.5 * (b - a) + 1.5) * (1.0 - s ** 1.7)
        out = np.maximum(out, np.clip((hw[:, None] - np.abs(x[None, :] - c[:, None])) / 2.0 + 0.5, 0.0, 1.0) * (hw > 1.2)[:, None])
    return out


def make_atlas(seed=11):
    """The atlas as float32 (SIZE, SIZE, 4), rows top to bottom, RGB grey 0..1 (sRGB-encoded values)."""
    rng = np.random.default_rng(seed)
    image = np.zeros((SIZE, SIZE, 4), dtype=np.float32)
    image[:, :, :3] = 0.6
    for name, (x, y, w, h) in TILES.items():
        if name == "cap":
            image[y - 8 : y + h, x : x + w, :3] = strand_field(rng, w, h + 8, light=False)[:, :, None]
            image[y - 8 : y + h, x : x + w, 3] = 1.0
            continue
        lum = strand_field(rng, w, h)
        alpha = np.ones((h, w)) if name.startswith("hair") else points_mask(rng, w, h, POINTS[name])
        image[y : y + h, x : x + w, :3] = lum[:, :, None]
        image[y : y + h, x : x + w, 3] = alpha
    # the texture multiplies the tint: its brightest strands are 1, nothing of the range is wasted
    top = np.percentile(image[:, :, 0], 99.7)
    image[:, :, :3] = np.clip(image[:, :, :3] / top, 0.0, 1.0)
    return image


def write_png(path, image):
    """RGBA float image (rows top to bottom) as an 8-bit PNG, with zlib alone."""
    data = (np.clip(image, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8)
    h, w, _ = data.shape
    raw = np.zeros((h, w * 4 + 1), dtype=np.uint8)
    raw[:, 1:] = data.reshape(h, w * 4)

    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n")
        fh.write(chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)))
        fh.write(chunk(b"IDAT", zlib.compress(raw.tobytes(), 9)))
        fh.write(chunk(b"IEND", b""))


def tile_uv(name, inset=1.5):
    """A tile in UV space (v up): (u0, v_root, u1, v_tip)."""
    x, y, w, h = TILES[name]
    return ((x + inset) / SIZE, 1.0 - (y + 2.0) / SIZE, (x + w - inset) / SIZE, 1.0 - (y + h - 0.5) / SIZE)


def ensure(path, light=None):
    """Write the atlas to `path` unless it is there already and newer than this file. `light` (0..1): the same strands with
    that much of the contrast, for white and bright hair: a texture can only darken, and grey strands make white hair grey."""
    if light:
        path = f"{path[:-4]}_light{round(100 * light)}.png"
    if os.path.exists(path) and os.path.getmtime(path) >= os.path.getmtime(os.path.abspath(__file__)):
        return path
    os.makedirs(os.path.dirname(path), exist_ok=True)
    image = make_atlas()
    if light:
        image[:, :, :3] = 1.0 - (1.0 - image[:, :, :3]) * light
    write_png(path, image)
    return path


DEFAULT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "atlas", "strands.png")

if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("-")]
    out = args[0] if args else DEFAULT_PATH
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    write_png(out, make_atlas())
    print("atlas written:", out)
