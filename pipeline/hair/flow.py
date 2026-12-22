"""Hair as locks cut from flowing surfaces (the "flows" of a style; hairgen.py puts the result into one mesh).

A flow is one smooth surface of hair: a handful of guide lines drawn on the head, root to tip, and everything between
them. A lock is a strip cut out of that surface that narrows to its own point. Locks of one flow never cross, share the
flow's bends, and their edges are geometry, so they are smooth at any distance.

A flow (style "flows": [...], innermost first; every key but guides may be left out):

    name
    guides        [{"at": 0..1, "keys": [key, ...]}, ...]: lines from root to tip, all with the same number of keys, key k
                  of one line answering key k of the next. A key is a point:
                    [bearing, elevation, off]     on the head, seen from the skull's middle (bearing 0 the face, 90 the
                                                  character's left, 180 the back; elevation 90 the top), `off` metres
                                                  off the skin
                    ["o", over, lateral, off]     the same by degrees over the top (0 the face, 90 up, 180 the back) and
                                                  degrees to the side: for the parting and the top of the head
                    ["l", u, inset, off]          on the hairline: u 0 the middle of the forehead .. 1 the middle of the
                                                  nape (0.2 the corner of the forehead, 0.4 the foot of the sideburn, 0.6
                                                  over the ear), `inset` metres inside it; a negative u lies on
                                                  the character's right
                    ["h", bearing, z, r]          hanging: z metres against the eye line, r = 1 the skull's own width
                    ["x", x, y, z]                metres from the skull's middle axis at eye height (left, back, up)
    mirror        true: the same on the character's other side (bearings and laterals change sign), with its own locks
                  ("only": drawn on the other side alone, for a fringe swept the other way)
    meet          [first, last]: that edge of the flow lies on the middle line and its locks reach over it
    clear         metres kept from skin, clothes and glasses (0.002)
    worn          false: only the skin pushes this flow away, not what is worn (hair that lies under the band of a hat, or
                  passes a thin temple of glasses)
    ease          passes of smoothing over the finished surface (4)
    tube          {"axis": [key, ...], "radius": [profile, metres], "flat": 1, "turn": 0, "up": [x, y, z]} instead of
                  guides: a bundle round a line (a tail, a loose strand with body); `at` runs once round it
    coil          {"at": [bearing, elevation], "radius", "turns", "thick": [first, last], "rise", "stand"} instead of
                  guides: a rope of hair wound into a knot
    shade         how light the whole flow is (1)
    locks         [tier, ...], each a number of locks spread over the flow:
        n         how many, over `span` [from, to] of the flow
        w         width in shares of its place (1.4: neighbours overlap); or "mm": width in millimetres (loose strands)
        cols, rows     quads across and along (3, 14)
        from, to  [lo, hi] where along the flow a lock starts and ends (0..1; past 1 it runs on)
        open      where, as a share of its length, it begins to narrow; tip: its width at the end (0.12); pow: how late it narrows
        root      its width at the start against the full width (1); a lock that starts inside the hair: 0.2
        grow      the share of its length over which it widens from `root` to the full width (0.3); 0.1 with a root of 0.1 is
                  hair that comes out of the skin in points
        lift      metres above the surface, a profile root to tip; tuck: every other lock lies this much higher
        bulge     metres its middle stands out; drift: how far it wanders sideways, in shares of its place
        wave      {amp, length, from, twist, sweep, out, apart}: metres; a wave along the lock from `from` on; amp may be a profile over the
                  flow (curls that open towards the ends); `twist` how it differs lock to lock, `sweep` across the flow,
                  `apart` (radians) on the mirrored side: without it the two sides make a pattern
        edge      0..1 how much darker its edges are (0.3); tone: how much locks differ (0.07); shade
        streak    how many of this tier's locks take colour.streaks (without it: colour.streaks.share)
        jitter    how unevenly the locks are spread (0.25)
        rise      the lock comes out of the flow's first edge (a hairline) and turns into the flow over this much of its length:
                  roots that leave the hairline
        points    metres at the end over which the lock parts into finer points (0.018)
        slant     how far, in shares of the flow's width, a root stands beside the lock's own way: hair leaves the skin in tufts that
                  lean this way and that (0; 0.03 is plenty). It is gone a third of the way along
        ragged    how much later locks start in some places along the flow's first edge (0; 0.05): thin places in a hairline
"""

import math

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import strands

LOCK = {"n": 8, "span": [0.0, 1.0], "w": 1.4, "mm": None, "cols": 3, "rows": 14, "from": [0.0, 0.0], "to": [0.94, 1.0], "open": 0.6, "tip": 0.12, "pow": 1.8, "root": 1.0, "grow": 0.3,
        "lift": 0.0, "tuck": 0.002, "bulge": 0.0018, "drift": 0.2, "wave": None, "edge": 0.3, "tone": 0.07, "shade": 1.0, "jitter": 0.25, "points": 0.018, "rise": None, "streak": None, "slant": 0.0, "ragged": 0.0}


def _smooth(a, b, v):
    t = min(1.0, max(0.0, (v - a) / (b - a))) if b != a else float(v >= b)
    return t * t * (3.0 - 2.0 * t)


def _unit(v):
    n = float(np.linalg.norm(v))
    return v / n if n > 1e-12 else v


def _units(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def _profile(value, s):
    if not isinstance(value, (list, tuple)):
        return float(value)
    return float(np.interp(s, np.linspace(0.0, 1.0, len(value)), value))


def _spline(x, y, at):
    """A smooth curve through (x, y) (y may have more dimensions), at `at`: cubic Hermite with averaged slopes, no overshoot to speak of."""
    x, y, at = np.asarray(x, float), np.asarray(y, float), np.asarray(at, float)
    if len(x) == 1:
        return np.repeat(y[:1], len(at), axis=0)
    h = np.diff(x)
    shape = (-1,) + (1,) * (y.ndim - 1)
    d = np.diff(y, axis=0) / h.reshape(shape)
    m = np.empty_like(y)
    m[0], m[-1] = d[0], d[-1]
    if len(x) > 2:
        w0, w1 = h[1:].reshape(shape), h[:-1].reshape(shape)
        m[1:-1] = (d[:-1] * w0 + d[1:] * w1) / (w0 + w1)
        # the ends bend on instead of starting straight
        m[0], m[-1] = 1.5 * d[0] - 0.5 * m[1], 1.5 * d[-1] - 0.5 * m[-2]
    k = np.clip(np.searchsorted(x, at, side="right") - 1, 0, len(x) - 2)
    t = ((at - x[k]) / h[k]).reshape(shape)
    hk = h[k].reshape(shape)
    return (2 * t**3 - 3 * t**2 + 1) * y[k] + (t**3 - 2 * t**2 + t) * hk * m[k] + (-2 * t**3 + 3 * t**2) * y[k + 1] + (t**3 - t**2) * hk * m[k + 1]


class Skin:
    """The head's surface with an even normal, and what hair must stay clear of."""

    def __init__(self, head):
        self.head = head
        self.S = head.scale
        self.tris = head.h_v
        self.bvh = BVHTree.FromPolygons([Vector(p) for p in head.co], [tuple(int(i) for i in t) for t in head.h_v])
        self.a, self.b = head.half_width, 0.5 * (head.back - head.front)
        self.collider = head.collider

    def nearest(self, p):
        """(point, even normal, distance) on the head's skin."""
        loc, _, index, dist = self.bvh.find_nearest(Vector(p))
        a, b, c = (self.head.co[i] for i in self.tris[index])
        loc = np.array(loc)
        v0, v1, v2 = b - a, c - a, loc - a
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
        det = d00 * d11 - d01 * d01
        if abs(det) < 1e-16:
            w = np.array([1.0, 0.0, 0.0])
        else:
            v, u = (d11 * d20 - d01 * d21) / det, (d00 * d21 - d01 * d20) / det
            w = np.array([1.0 - v - u, v, u])
        return loc, _unit(self.head.normal[self.tris[index]].T @ w), dist

    def point(self, key, side):
        """A key as (point, metres off the skin or nan where it hangs free)."""
        head, S = self.head, self.S
        if key[0] == "h":
            _, az, z, r = key
            a = math.radians(az) * side
            return np.array([self.a * r * math.sin(a), head.centre[1] - self.b * r * math.cos(a), head.eye[2] + z * S]), np.nan
        if key[0] == "x":
            return np.array([key[1] * S * side, head.centre[1] + key[2] * S, head.eye[2] + key[3] * S]), np.nan
        if key[0] == "l":
            _, u, inset, off = key
            line = head.hairline3d[1.0 if side * (u if u else 1.0) > 0 else -1.0]  # a negative u: the other side's hairline
            u = abs(u)
            at = np.concatenate([[0.0], np.cumsum(np.linalg.norm(line[1:] - line[:-1], axis=1))])
            p = np.array([np.interp(u * at[-1], at, line[:, c]) for c in range(3)])
            _, n, _ = self.nearest(p)
            inward = head.centre + np.array([0.0, 0.0, 0.06 * S]) - p
            inward = _unit(inward - n * float(inward @ n))
            q, n, _ = self.nearest(p + inward * inset * S)
            return q + n * off * S, off * S
        if key[0] == "o":
            _, over, lateral, off = key
            f, l = math.radians(over), math.radians(lateral) * side
            d = np.array([math.sin(l), -math.cos(l) * math.cos(f), math.cos(l) * math.sin(f)])
        else:
            az, el, off = key
            a, e = math.radians(az) * side, math.radians(el)
            d = np.array([math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)])
        hit = self.bvh.ray_cast(Vector(head.centre + d * 0.4), Vector(-d), 0.4)
        p = np.array(hit[0]) if hit[0] is not None else head.centre + d * self.a
        _, n, _ = self.nearest(p)
        return p + n * off * S, off * S

    def clear(self, p, gap):
        """A point pushed out to `gap` metres from skin and what is worn."""
        loc, nrm, _, dist = self.collider.find_nearest(Vector(p))
        if loc is None:
            return p
        loc, nrm = np.array(loc), np.array(nrm)
        away = p - loc
        if float(away @ nrm) < 0.0:
            return loc + nrm * gap if dist < 0.03 else p
        if dist < gap:
            way = _unit(away) if dist > 1e-6 else nrm
            return loc + _unit(way * 0.5 + nrm * 0.5) * gap
        return p


class Surface:
    """A flow's surface: G[t, s] and its outward normal N[t, s] on a fine grid."""

    def __init__(self, G, N, wrap=False, meet=(False, False)):
        self.G, self.N, self.wrap, self.meet = G, N, wrap, meet
        self.nt, self.ns = G.shape[0], G.shape[1]

    def take(self, t, s):
        """(point, normal) at t (across, 0..1) and s (along, 0..1; a little past 1 it runs on)."""
        flip = False
        if self.wrap:
            t = t % 1.0
            a = t * self.nt
            i0 = int(a) % self.nt
            i1, f = (i0 + 1) % self.nt, a - int(a)
        else:
            if t < 0.0 and self.meet[0]:
                t, flip = -t, True
            elif t > 1.0 and self.meet[1]:
                t, flip = 2.0 - t, True
            t = min(1.0, max(0.0, t))
            a = t * (self.nt - 1)
            i0 = min(int(a), self.nt - 2)
            i1, f = i0 + 1, a - i0
        over = max(0.0, s - 1.0)
        b = min(1.0, max(0.0, s)) * (self.ns - 1)
        j = min(int(b), self.ns - 2)
        g = b - j

        def mix(F):
            return (F[i0, j] * (1 - g) + F[i0, j + 1] * g) * (1 - f) + (F[i1, j] * (1 - g) + F[i1, j + 1] * g) * f

        p, n = mix(self.G), _unit(mix(self.N))
        if over > 0.0:
            step = (self.G[i0, -1] - self.G[i0, -3]) * (1 - f) + (self.G[i1, -1] - self.G[i1, -3]) * f
            p = p + step * over * (self.ns - 1) / 2.0
        if flip:
            p, n = p * np.array([-1.0, 1.0, 1.0]), n * np.array([-1.0, 1.0, 1.0])
        return p, n

    def width(self, s):
        """Metres across the whole flow, per unit of t, by s: the mean."""
        j = int(round(min(1.0, max(0.0, s)) * (self.ns - 1)))
        row = self.G[:, j]
        return float(np.linalg.norm(np.diff(row, axis=0), axis=1).sum()) + (float(np.linalg.norm(row[0] - row[-1])) if self.wrap else 0.0)

    def local_width(self, t, s):
        d = 0.5 / self.nt
        return float(np.linalg.norm(self.take(t + d, s)[0] - self.take(t - d, s)[0])) / (2.0 * d)


def _normals(G, out, wrap):
    """The way out of a surface grid, on the side `out` lies on."""
    along = np.gradient(G, axis=1)
    across = (np.roll(G, -1, axis=0) - np.roll(G, 1, axis=0)) if wrap else np.gradient(G, axis=0)
    N = np.cross(along, across)
    size = np.linalg.norm(N, axis=-1, keepdims=True)
    good = size[..., 0] > 1e-9
    N = np.where(size > 1e-9, N / np.maximum(size, 1e-12), out)
    turn = np.sign((N * out).sum(axis=-1, keepdims=True))
    N = np.where(turn < 0, -N, N)
    N = np.where(good[..., None], N, out)
    for _ in range(3):
        M = N.copy()
        if wrap:
            M += 0.5 * (np.roll(N, 1, axis=0) + np.roll(N, -1, axis=0))
        else:
            M[1:-1] += 0.5 * (N[2:] + N[:-2])
        M[:, 1:-1] += 0.5 * (N[:, 2:] + N[:, :-2])
        N = _units(M)
    return N


def _guided(skin, spec, side, nt=49, ns=49):
    guides = sorted(spec["guides"], key=lambda g: g["at"])
    P, off = [], []
    for g in guides:
        pts = [skin.point(k, side) for k in g["keys"]]
        P.append([p for p, _ in pts])
        off.append([o for _, o in pts])
    if len({len(p) for p in P}) != 1:
        raise ValueError(f"flow {spec.get('name')}: its guides have different numbers of keys")
    P, off = np.array(P), np.array(off)
    at = np.array([float(g["at"]) for g in guides])
    t = np.linspace(at[0], at[-1], nt)
    s = np.linspace(0.0, 1.0, ns)
    chord = np.linalg.norm(np.diff(P, axis=1), axis=2).mean(axis=0)
    knots = np.concatenate([[0.0], np.cumsum(np.maximum(chord, 1e-4))])
    knots /= knots[-1]
    hang = np.isnan(off).any(axis=0)
    clear = float(spec.get("clear", 0.002)) * skin.S
    off = np.where(np.isnan(off), clear, off)
    across = _spline(at, P, t)  # (nt, keys, 3)
    offs = _spline(at, off, t)
    # keys on the head stay on the head between the guides
    for k in range(P.shape[1]):
        if not hang[k]:
            for i in range(nt):
                loc, n, _ = skin.nearest(across[i, k])
                across[i, k] = loc + n * offs[i, k]
    G = _spline(knots, across.transpose(1, 0, 2), s).transpose(1, 0, 2)
    want = np.stack([np.interp(s, knots, offs[i]) for i in range(nt)])
    lies = np.interp(s, knots, 1.0 - hang.astype(float))  # 1 on the head, 0 hanging
    head = skin.head
    for i in range(nt):
        for j in range(ns):
            p = G[i, j]
            if lies[j] > 0.999:
                loc, n, _ = skin.nearest(p)
                G[i, j] = loc + n * max(want[i, j], 0.0012)
            else:
                if lies[j] > 0.0:
                    loc, n, _ = skin.nearest(p)
                    if float((p - loc) @ n) < want[i, j]:
                        p = p + (loc + n * want[i, j] - p) * _smooth(0.0, 0.6, lies[j])
                G[i, j] = skin.clear(p, clear)
    for turn in range(int(spec.get("ease", 4))):
        M = G.copy()
        M[:, 1:-1] = 0.25 * G[:, :-2] + 0.5 * G[:, 1:-1] + 0.25 * G[:, 2:]
        G = M.copy()
        M[1:-1] = 0.25 * G[:-2] + 0.5 * G[1:-1] + 0.25 * G[2:]
        G = M
    for i in range(nt):
        for j in range(1, ns):
            G[i, j] = skin.clear(G[i, j], 0.0012 if lies[j] > 0.5 else clear)
    if head.hat_rim is not None:
        # nothing of the hair above the band of a hat: every line starts where it comes out from under it
        for i in range(nt):
            shown = np.flatnonzero([head.below_band(p) > -0.004 for p in G[i]])
            if len(shown) and 0 < shown[0] < ns - 2:
                rest = G[i, shown[0]:]
                G[i] = np.stack([np.interp(np.linspace(0.0, len(rest) - 1.0, ns), np.arange(len(rest)), rest[:, c]) for c in range(3)], axis=1)
    out = np.array([[head.outward(p) for p in row] for row in G])
    meet = tuple(spec.get("meet", (False, False)))
    if meet[0]:
        G[0, :, 0] = 0.0
    if meet[1]:
        G[-1, :, 0] = 0.0
    return Surface(G, _normals(G, out, False), False, meet)


def _tubed(skin, axis, radius, spec, nt=24, ns=49):
    """A bundle round a line: axis (ns, 3)."""
    tangent = _units(np.gradient(axis, axis=0))
    up = np.array(spec.get("up", [0.0, -0.3, 1.0]), dtype=float)
    e1 = np.empty_like(axis)
    last = _unit(np.cross(tangent[0], up))
    for i in range(len(axis)):  # carried along the line without twisting
        last = _unit(last - tangent[i] * float(last @ tangent[i]))
        e1[i] = last
    e2 = np.cross(tangent, e1)
    s = np.linspace(0.0, 1.0, len(axis))
    r = np.array([_profile(radius, v) for v in s]) * skin.S
    flat, turn = float(spec.get("flat", 1.0)), 2.0 * math.pi * float(spec.get("turn", 0.0))
    G, N = np.empty((nt, len(axis), 3)), np.empty((nt, len(axis), 3))
    for i in range(nt):
        a = 2.0 * math.pi * i / nt + turn * s
        d = e1 * np.cos(a)[:, None] + e2 * np.sin(a)[:, None] * flat
        G[i] = axis + d * r[:, None]
        N[i] = _units(e1 * np.cos(a)[:, None] * flat + e2 * np.sin(a)[:, None])
    return Surface(G, N, True)


def surface(skin, spec, side):
    if "tube" in spec:
        tube = spec["tube"]
        keys = np.array([skin.point(k, side)[0] for k in tube["axis"]])
        knots = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(keys, axis=0), axis=1))])
        axis = _spline(knots / knots[-1], keys, np.linspace(0.0, 1.0, 49))
        gap = float(spec.get("clear", 0.012)) * skin.S
        first = int(spec.get("free", 8))
        for _ in range(3):
            for j in range(first, len(axis)):
                axis[j] = skin.clear(axis[j], gap)
            axis[1:-1] = 0.25 * axis[:-2] + 0.5 * axis[1:-1] + 0.25 * axis[2:]
        return _tubed(skin, axis, tube["radius"], tube)
    if "coil" in spec:
        coil = spec["coil"]
        S = skin.S
        at, _ = skin.point([*coil["at"], 0.0], side)
        out = _unit(at - skin.head.centre) * np.array([1.0, 1.0, float(coil.get("level", 0.6))])
        out = _unit(out)
        up = _unit(np.array([0.0, 0.0, 1.0]) - out * float(out[2]))
        right = np.cross(up, out)
        turns, radius = float(coil.get("turns", 2.2)), float(coil.get("radius", 0.034)) * S
        rise, stand = float(coil.get("rise", 0.02)) * S, float(coil.get("stand", 0.01)) * S
        begin = math.radians(float(coil.get("begin", 200.0)))
        axis = []
        for v in np.linspace(0.0, 1.0, 97):  # from the outer round inwards and up
            a = begin + side * 2.0 * math.pi * turns * v
            r = radius * (1.0 - v) ** 0.75
            axis.append(at + out * (stand + rise * v**0.8) + (right * math.cos(a) + up * math.sin(a) * float(coil.get("tall", 1.0))) * r)
        return _tubed(skin, np.array(axis), list(coil.get("thick", [0.016, 0.014, 0.011])), {**coil, "up": list(out)}, nt=20)
    return _guided(skin, spec, side)


def _wander(rng):
    """A slow sideways wander, 0 at the root."""
    a, b, p, q = rng.uniform(-1, 1), rng.uniform(-0.5, 0.5), rng.uniform(0.6, 1.1), rng.uniform(0, 6.28)
    return lambda s: _smooth(0.0, 0.5, s) * (a * math.sin(math.pi * p * s) + b * math.sin(4.0 * s + q))


def _tufts(x, seed):
    """A slow random line along the flow's edge, -1..1, the same for every tier: hair stands in tufts."""
    def dot(n):
        v = math.sin(n * 127.1 + seed * 311.7) * 43758.5453
        return 2.0 * (v - math.floor(v)) - 1.0
    i = math.floor(x)
    t = x - i
    return dot(i) + (dot(i + 1) - dot(i)) * t * t * (3.0 - 2.0 * t)


def _waving(wave, s):
    """How much of its wave a lock has at s: none at the root, all of it a third of the way on."""
    start = float(wave.get("from", 0.2))
    return _smooth(start, start + 0.35, s)


def cut_locks(surf, spec, tier, skin, rng, sheen_at, mirrored=False):
    """The locks of one tier: dicts of grids (rows + 1, cols + 1)."""
    T = {**LOCK, **tier}
    S = skin.S
    n, cols, rows = int(T["n"]), int(T["cols"]), int(T["rows"])
    lo, hi = T["span"]
    lane = (hi - lo) / max(1, n)
    made = []
    for k in range(n):
        middle = lo + (k + 0.5 + rng.uniform(-0.5, 0.5) * float(T["jitter"])) * lane
        s0, s1 = rng.uniform(*T["from"]), rng.uniform(*T["to"])
        slant = 0.0
        if T["ragged"]:
            s0 += float(T["ragged"]) * (0.5 + 0.5 * _tufts(middle * 13.0, 3.0 + mirrored)) ** 1.5
        if T["slant"]:
            slant = float(T["slant"]) * (0.65 * _tufts(middle * 19.0, 7.0 + mirrored) + 0.6 * rng.uniform(-1.0, 1.0))
        if s1 - s0 < 0.05:
            continue
        wander, drift = _wander(rng), float(T["drift"]) * lane
        half = 0.5 * lane * float(T["w"]) * rng.uniform(0.9, 1.12)
        left, right = middle - half, middle + half
        edge_l, edge_r = surf.wrap or surf.meet[0], surf.wrap or surf.meet[1]
        if not edge_l and left < 0.0:
            left = 0.0
        if not edge_r and right > 1.0:
            right = 1.0
        phase, wave = rng.uniform(-1.0, 1.0), T["wave"]
        lean = rng.uniform(-0.35, 0.35)
        opens, tip, power = float(T["open"]) * rng.uniform(0.9, 1.1), float(T["tip"]), float(T["pow"])

        def lateral(u, s, x):
            """Where across the flow: u -1..1 of the lock, at s along the flow, x along the lock."""
            c = 0.5 * (left + right) + wander(s) * drift + slant * (1.0 - _smooth(0.0, 0.34, x))
            if T["rise"]:  # it comes out of the flow's first edge (the hairline) and turns into the flow
                c *= _smooth(0.0, float(T["rise"]), s - s0) ** 0.7
            z = max(0.0, (x - opens) / max(1e-3, 1.0 - opens))
            thin = 1.0 - (1.0 - tip) * z**power
            grow = float(T["root"]) + (1.0 - float(T["root"])) * _smooth(0.0, float(T["grow"]), x)
            if T["mm"]:
                if not surf.wrap:  # outside the flow there is no width to measure by
                    c = min(0.98 if not surf.meet[1] else 1.5, max(0.02 if not surf.meet[0] else -0.5, c))
                wide = 0.0005 * float(T["mm"]) * S / max(0.01 * S, surf.local_width(min(0.97, max(0.03, abs(c))), s))
                return c + u * wide * (0.35 + 0.65 * _smooth(0.0, 0.2, x)) * thin
            c += lean * half * (1.0 - thin)
            if not surf.wrap:  # a lock that wanders keeps its width inside the flow
                keep = half * grow * thin
                if not surf.meet[0]:
                    c = max(c, keep)
                if not surf.meet[1]:
                    c = min(c, 1.0 - keep)
            return c + u * half * grow * thin

        # rows lie closer where the lock bends and where it narrows
        fine = np.linspace(0.0, 1.0, 65)
        centre = np.array([surf.take(lateral(0.0, s0 + (s1 - s0) * x, x), s0 + (s1 - s0) * x)[0] for x in fine])
        length = float(np.linalg.norm(np.diff(centre, axis=0), axis=1).sum())
        if length < 0.008 * S:
            continue
        way = _units(np.gradient(centre, axis=0))
        bend = np.degrees(np.arccos(np.clip((way[1:] * way[:-1]).sum(axis=1), -1.0, 1.0)))
        need = 1.0 + bend * 64.0 / 60.0 + 1.1 * (fine[1:] > opens)
        if wave:  # and where a wave turns it
            per = float(wave["length"]) * S
            for i, x in enumerate(fine[1:]):
                s = s0 + (s1 - s0) * x
                need[i] += _waving(wave, s) * math.degrees(4.0 * math.atan(2.0 * math.pi * _profile(wave["amp"], s) * S / per)) * length / per / 60.0
        run = np.concatenate([[0.0], np.cumsum(need)])
        xs = np.interp(np.linspace(0.0, run[-1], rows + 1), run, fine)
        last = 1.0 - min(0.45, max(0.0015, float(T["points"])) * S / length)
        if rows > 3:  # a row where the finer points begin
            xs[1 + int(np.argmin(np.abs(xs[1:-1] - last)))] = last
        us = np.linspace(-1.0, 1.0, cols + 1)
        P, N = np.empty((rows + 1, cols + 1, 3)), np.empty((rows + 1, cols + 1, 3))
        tuck = (k % 2) * float(T["tuck"]) * S
        ends = 1.0 - (float(T["root"]) < 0.9) * 1.0  # a lock that starts inside the hair rises out of it
        for i, x in enumerate(xs):
            s = s0 + (s1 - s0) * x
            step = tuck * (1.0 if ends else _smooth(0.0, 0.2, x))
            lift = _profile(T["lift"], x) * S
            low, high = lateral(-1.0, s, x), lateral(1.0, s, x)
            a, b = surf.take(low, s)[0], surf.take(high, s)[0]
            wide = float(np.linalg.norm(b - a))
            body = min(float(T["bulge"]) * S, 0.22 * wide)
            side_way = _unit(b - a) if wide > 1e-6 else None
            for j, u in enumerate(us):
                p, nrm = surf.take(lateral(u, s, x), s)
                if T["mm"] and side_way is not None:  # a thin strand stands on its edge by half, so that no view sees it as a line without width
                    p = p + nrm * u * (0.5 * wide if k % 2 else -0.5 * wide)
                # a lock laid over others touches them with its edges; only a thin strand floats. Where the lock narrows
                # the difference goes with its width, or its tip would stand on edge, blunt from the side
                p = p + nrm * (lift - (0.0 if T["mm"] else min(0.85 * lift, 0.25 * wide)) * u * u + step + body * (1.0 - u * u))
                if wave and side_way is not None:
                    grow, amp = _waving(wave, s), _profile(wave["amp"], s) * S
                    turn = 2.0 * math.pi * s * (length / max(1e-3, s1 - s0)) / (float(wave["length"]) * S) + phase * float(wave.get("twist", 0.6)) + 6.0 * middle * float(wave.get("sweep", 0.4)) + (float(wave.get("apart", 0.0)) if mirrored else 0.0)
                    p = p + side_way * (amp * grow * math.sin(turn)) + nrm * (amp * grow * float(wave.get("out", 0.5)) * math.cos(turn))
                P[i, j] = p
                N[i, j] = _unit(nrm + (side_way * u * 0.55 if side_way is not None else 0.0))
        for i in range(1, rows + 1):  # nothing sinks into skin or cloth
            for j in range(cols + 1):
                P[i, j] = skin.clear(P[i, j], 0.001)
        # ---- which tile, and which stretch of it
        mid = rows // 2
        across = float(np.linalg.norm(np.diff(P[mid], axis=0), axis=1).sum()) / S
        kind = "hair" if T["mm"] else min(("wide", "mid", "slim"), key=lambda c: abs(math.log(max(across, 1e-4) / (strands.TILES[c + "_a"][2] * strands.TEXEL))))
        tile = strands.CLASSES[kind][int(rng.integers(len(strands.CLASSES[kind])))]
        u0, v0, u1, v1 = strands.tile_uv(tile)
        if rng.integers(2):
            u0, u1 = u1, u0
        # the tile's own light lies where the head's round turns from up to out; a lock that never passes there has none
        turnz = np.array([skin.head.outward(P[i, cols // 2])[2] for i in range(rows + 1)])
        cross = None
        for i in range(rows):
            if turnz[i] >= sheen_at > turnz[i + 1]:
                cross = xs[i] + (xs[i + 1] - xs[i]) * (turnz[i] - sheen_at) / max(1e-6, turnz[i] - turnz[i + 1])
                break
        if cross is None:
            vs = 0.47 + 0.53 * xs
        else:
            cross = min(max(cross, 0.03), 0.8)
            vs = np.interp(xs, [0.0, cross, 1.0], [max(0.0, strands.BAND - cross * 1.3), strands.BAND, 1.0])
        # the finer points at the tile's end take the lock's last centimetres, however long it is
        if float(T["tip"]) < 0.3 or not T["points"]:  # a lock that narrows to a point itself needs no finer points: solid to its end
            last = 2.0
        plain = xs <= last
        at_last = float(np.interp(last, xs, vs))
        vs = np.where(plain, vs * strands.POINTS_FROM / max(at_last, strands.POINTS_FROM), strands.POINTS_FROM + (1.0 - strands.POINTS_FROM) * (xs - last) / (1.0 - last))
        if last > 1.0:
            vs = np.minimum(vs, strands.POINTS_FROM - 0.01)
        shift = 0.0
        tone = float(T["shade"]) * float(spec.get("shade", 1.0)) * rng.uniform(1.0 - float(T["tone"]), 1.0 + float(T["tone"]))
        dark = float(T["edge"])
        made.append({
            "P": P, "N": N, "x": xs, "s": s0 + (s1 - s0) * xs, "length": length / max(1e-3, s1 - s0), "tile": tile,
            "streak": None if T["streak"] is None else bool(rng.uniform() < float(T["streak"])),
            "U": u0 + (u1 - u0) * 0.5 * (us + 1.0), "V": v0 + (v1 - v0) * vs, "shift": shift,
            "shade": np.array([[tone * (1.0 - dark * abs(u) ** 1.6 * (1.0 - 0.5 * _smooth(0.7, 1.0, x))) for u in us] for x in xs]),
        })
    return made


def grow(style, head, rng, log=print):
    """All the locks of a style: [(flow index, lock), ...]."""
    skin = Skin(head)
    sheen_at = float((style.get("colour", {}).get("sheen") or {}).get("at", 0.66))
    out = []
    for index, spec in enumerate(style["flows"]):
        count = tris = 0
        skin.collider = head.collider if spec.get("worn", True) else head.collider_skin
        for side in ((-1.0,) if spec.get("mirror") == "only" else (1.0, -1.0) if spec.get("mirror") else (1.0,)):
            surf = surface(skin, spec, side)
            for tier in spec["locks"]:
                for lock in cut_locks(surf, spec, tier, skin, rng, sheen_at, side < 0.0):
                    out.append((index, lock))
                    count += 1
                    tris += 2 * (lock["P"].shape[0] - 1) * (lock["P"].shape[1] - 1)
        log(f"[hairgen] flow {spec.get('name', index)}: {count} locks, {tris} triangles")
    return out
