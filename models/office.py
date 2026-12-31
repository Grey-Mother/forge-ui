"""Models the office, bakes its light by day and by night, and writes where everything is.

  blender --background --python models/office.py -- [--draft | --check]

Writes src/office/assets and src/office/layout.json. `--draft` bakes
small and fast, and takes pictures into models/.preview. `--check` only looks for surfaces that would
flicker, which every other run does first.
"""
import json
import math
import random
import subprocess
import sys
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from kit import MATERIALS, Group, at, compress, join, linear, material, overlaps, reset  # noqa: E402

DRAFT = '--draft' in sys.argv
OUT = HERE.parent / 'src' / 'office' / 'assets'
LAYOUT = HERE.parent / 'src' / 'office' / 'layout.json'
PREVIEW = HERE / '.preview'
SIZE = 2048 if DRAFT else 4096
# What drives off: the van and its two doors.
TRUCK = ('van', 'doorL', 'doorR')
SAMPLES = 32 if DRAFT else 192
# What a texel of 1 stands for. Lamps are brighter than white paper, and must not burn out.
RANGE = 4.0
W, D = 30, 19
QUARTER = math.pi / 2
# People are 1.5 m tall, so their furniture is lower than ours.
TOP = 0.605
SEAT = 0.36

rng = random.Random(7)
layout = {'size': [W, D], 'places': {}, 'solids': []}
glass = []
solid_group = []


def place(kind, group, x, z, yaw=0, y=0, **more):
    """Remembers a spot: where someone sits or stands, or where a screen hangs."""
    spot = group.matrix @ at(x, y, z)
    turn = group.matrix.to_euler().z + yaw
    turn = math.atan2(math.sin(turn), math.cos(turn))
    item = {'x': round(spot.x, 3), 'y': round(spot.z, 3), 'z': round(-spot.y, 3), 'yaw': round(turn, 4), **more}
    layout['places'].setdefault(kind, []).append(item)


def solid(group, x, z, w, d):
    """The floor under something people walk round."""
    corners = [group.matrix @ at(x + sx * w / 2, 0, z + sz * d / 2) for sx in (-1, 1) for sz in (-1, 1)]
    xs, zs = [c.x for c in corners], [-c.y for c in corners]
    layout['solids'].append([round(v, 3) for v in (min(xs), min(zs), max(xs), max(zs))])


def group(*args, **kwargs):
    g = Group(*args, **kwargs)
    solid_group.append(g)
    return g


def make_materials():
    for name, color, rough in [
        ('oak1', '#d9b48a', 0.55), ('oak2', '#d2ab7f', 0.55), ('oak3', '#dfbd95', 0.55), ('oak4', '#cba276', 0.55),
        ('slab', '#f1ede6', 0.9), ('wall', '#f6f1e8', 0.95), ('trim', '#fffdf8', 0.7), ('concrete', '#c9c6c0', 0.9),
        ('rugPlan', '#a9cdd3', 1), ('rugBuild', '#c9cbd6', 1), ('rugReview', '#ecd9ae', 1), ('rugYou', '#f3c9aa', 1),
        ('rugLounge', '#c5d4b5', 1), ('rugEdge', '#fbf7ef', 1),
        ('plan', '#2f8599', 0.7), ('build', '#4b5570', 0.7), ('review', '#d49a3a', 0.7), ('you', '#e8703a', 0.6),
        ('done', '#4f9a5b', 0.7), ('coral', '#d97757', 0.8),
        ('desk', '#e9cfa9', 0.45), ('walnut', '#8a5a3c', 0.45), ('dark', '#2b2d33', 0.5), ('grey', '#8d9098', 0.7),
        ('white', '#fbfaf7', 0.5), ('paper', '#fffef9', 0.9), ('cream', '#f3e3c8', 0.9), ('felt', '#7f8896', 1),
        ('leaf1', '#4e8a55', 0.7), ('leaf2', '#6ba566', 0.7), ('leaf3', '#33704a', 0.7), ('soil', '#4c392c', 1),
        ('pot', '#e8dccb', 0.8), ('terracotta', '#c9714b', 0.85), ('card', '#c99a66', 0.9), ('tape', '#e9c998', 0.6),
        ('blue', '#5c86c4', 0.8), ('pink', '#dc93a4', 0.8), ('yellow', '#f0c552', 0.8), ('mint', '#93c9b0', 0.8),
        ('rubber', '#34363c', 0.9),
    ]:
        material(name, color, rough)
    material('metal', '#b9bcc2', 0.3, 0.9)
    material('brass', '#d2a552', 0.3, 0.9)
    material('lamp', '#ffe1ae', 0.5, glow=1)
    material('sky', '#cfe6f5', 0.4, glow=1)
    material('glass', '#dff0f2', 0.05)


# ---- things ----


def chair(g, x, z, yaw, mat='felt'):
    c = group(0, 0)
    c.matrix = g.matrix @ Group(x, z, yaw).matrix
    c.box(0, SEAT - 0.09, 0.02, 0.5, 0.09, 0.48, mat, 0.04, segments=3)
    c.box(0, SEAT + 0.07, -0.25, 0.46, 0.44, 0.08, mat, 0.035, tilt=-0.12, segments=3)
    c.rod((0, SEAT - 0.03, -0.24), (0, SEAT + 0.2, -0.27), 0.022, 'dark')
    c.rod((0, 0.1, 0), (0, SEAT - 0.05, 0), 0.028, 'metal')
    for i in range(5):
        a = i / 5 * math.tau + 0.3
        ex, ez = math.cos(a) * 0.27, math.sin(a) * 0.27
        c.rod((0, 0.11, 0), (ex, 0.07, ez), 0.022, 'dark', 0.014)
        c.ball(ex, 0.035, ez, 0.032, 0.035, 0.032, 'dark', 2)


def mug(g, x, y, z, mat):
    g.lathe(x, y, z, [(0.034, 0), (0.038, 0.01), (0.038, 0.09), (0.032, 0.09), (0.03, 0.02)], mat, 16)
    g.box(x + 0.048, y + 0.025, z, 0.022, 0.045, 0.012, mat, 0.005)


def books(g, x, y, z, count, along='x'):
    for _ in range(count):
        w, h = rng.uniform(0.03, 0.055), rng.uniform(0.19, 0.27)
        mat = rng.choice(['plan', 'coral', 'cream', 'blue', 'yellow', 'mint', 'build', 'white', 'pink'])
        tilt = rng.choice([0, 0, 0, 0.09])
        if along == 'x':
            g.box(x + w / 2, y, z, w, h, 0.17, mat, 0.006, roll=tilt, segments=1)
        else:
            g.box(x, y, z + w / 2, 0.17, h, w, mat, 0.006, segments=1)
        if along == 'x':
            x += w + 0.004 + tilt * 0.1
        else:
            z += w + 0.004


def plant(g, x, z, size=1.0, kind=0, y=0, pot='pot'):
    r = 0.2 * size
    g.lathe(x, y, z, [(r * 0.72, 0), (r * 0.78, 0.01), (r, 0.34 * size), (r * 1.06, 0.36 * size), (r * 1.06, 0.4 * size), (r * 0.92, 0.4 * size), (r * 0.9, 0.35 * size)], pot, 28)
    g.lathe(x, y + 0.33 * size, z, [(r * 0.9, 0), (r * 0.9, 0.045 * size)], 'soil', 28)
    top = y + 0.36 * size
    if kind == 0:
        for i in range(17):
            turn = i * 2.4 + rng.uniform(-0.2, 0.2)
            rise = rng.uniform(0.75, 1.45)
            g.leaf(x, top, z, rng.uniform(0.6, 0.95) * size, 0.15 * size, turn, rise, rng.choice(['leaf1', 'leaf2', 'leaf3']), rng.uniform(0.5, 1.2))
    elif kind == 1:
        g.rod((x, top, z), (x + 0.03, top + 0.75 * size, z), 0.028 * size, 'walnut', 0.018 * size)
        for i in range(9):
            a, h = i * 2.4, rng.uniform(0.6, 1.05)
            r2 = 0.24 * size * (1.2 - abs(h - 0.8))
            g.ball(x + math.cos(a) * r2, top + h * size, z + math.sin(a) * r2, 0.2 * size, 0.17 * size, 0.2 * size, rng.choice(['leaf1', 'leaf2', 'leaf3']), 2, 0.09, i)
    else:
        for i in range(9):
            a = i * 2.4
            out = rng.uniform(0.02, 0.09) * size
            g.leaf(x + math.cos(a) * out, top, z + math.sin(a) * out, rng.uniform(0.5, 0.85) * size, 0.085 * size, a, 1.45, rng.choice(['leaf3', 'leaf1']), 0.1)


def planter(x, z, length, along='z'):
    """A low divider with plants, between two departments."""
    g = group(x, z, 0 if along == 'z' else QUARTER)
    g.box(0, 0, 0, 0.34, 0.62, length, 'desk', 0.025)
    g.box(0, 0.6, 0, 0.26, 0.04, length - 0.08, 'soil', 0)
    steps = int(length / 0.17)
    for i in range(steps):
        pz = -length / 2 + 0.14 + i * (length - 0.28) / max(1, steps - 1)
        for _ in range(3):
            g.leaf(rng.uniform(-0.06, 0.06), 0.62, pz, rng.uniform(0.25, 0.5), 0.085, rng.uniform(0, math.tau), rng.uniform(0.7, 1.4), rng.choice(['leaf1', 'leaf2', 'leaf3']), 0.8)
    solid(g, 0, 0, 0.34, length)


def monitor(g, x, y, z, yaw, kind, w=0.72, h=0.42):
    m = group(0, 0)
    m.matrix = g.matrix @ Group(x, z, yaw, y).matrix
    m.box(0, 0, -0.06, 0.24, 0.015, 0.17, 'metal', 0.006)
    m.rod((0, 0.01, -0.08), (0, 0.26, -0.055), 0.017, 'metal')
    m.box(0, 0.13, -0.02, w + 0.03, h + 0.03, 0.03, 'dark', 0.012)
    place(kind, m, 0, -0.0035, 0, 0.145 + h / 2, w=w, h=h)


def desk_top(g, w, d, mat='desk'):
    g.box(0, TOP - 0.045, 0, w, 0.045, d, mat, 0.018)
    for sx in (-1, 1):
        for sz in (-1, 1):
            g.rod((sx * (w / 2 - 0.09), TOP - 0.045, sz * (d / 2 - 0.09)), (sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05)), 0.026, 'white', 0.016)


def bay(pod, side, station, index):
    """One worker's half of a pod: they face the middle."""
    g = group(0, 0)
    g.matrix = pod.matrix @ Group(side * 0.44, 0, side * QUARTER).matrix
    desk_top(g, 1.72, 0.84)
    monitor(g, 0, TOP, -0.2, 0, f'screen:{station}')
    g.box(0, TOP, 0.14, 0.46, 0.018, 0.15, 'white', 0.007)
    g.box(0.34, TOP, 0.15, 0.065, 0.022, 0.1, 'white', 0.01, segments=3)
    g.box(0.02, TOP - 0.003, 0.13, 0.95, 0.009, 0.34, 'grey', 0.002)
    accent = {'plan': 'plan', 'build': 'build', 'review': 'review'}[station]
    kind = (index * 7 + (side > 0) * 3) % 5
    mug(g, -0.56, TOP, 0.02 + 0.03 * kind, rng.choice(['coral', 'mint', 'yellow', 'white', accent]))
    if kind in (0, 3):
        plant(g, 0.7, -0.24, 0.36, 2, TOP, 'terracotta')
    if kind in (1, 4):
        books(g, 0.52, TOP, -0.27, 5)
    if kind == 2:
        g.box(0.62, TOP, -0.2, 0.25, 0.05, 0.33, 'white', 0.01)
        for i in range(4):
            g.box(0.62, TOP + 0.052 + i * 0.006, -0.2, 0.21, 0.004, 0.29, 'paper', 0, yaw=rng.uniform(-0.1, 0.1))
    # A tray for the ticket's folder.
    g.box(-0.6, TOP, -0.24, 0.3, 0.012, 0.36, accent, 0.004)
    # A lamp, lit while someone works late.
    g.lathe(-0.78, TOP, -0.34, [(0.07, 0), (0.07, 0.015), (0.015, 0.025)], 'white', 20)
    g.rod((-0.78, TOP + 0.015, -0.34), (-0.8, TOP + 0.375, -0.36), 0.01, 'white')
    g.rod((-0.8, TOP + 0.375, -0.36), (-0.62, TOP + 0.475, -0.2), 0.01, 'white')
    g.lathe(-0.6, TOP + 0.375, -0.18, [(0.085, 0), (0.03, 0.11), (0.01, 0.12)], accent, 20)
    g.ball(-0.6, TOP + 0.38, -0.18, 0.05, 0.022, 0.05, 'lamp', 2)
    chair(g, 0, 0.72, math.pi, 'felt')
    place(f'seat:{station}', g, 0, 0.7, math.pi, SEAT)
    place(f'tray:{station}', g, -0.6, -0.24, 0, TOP + 0.02)
    place(f'visit:{station}', g, 1.22, 0.62, -2.3)
    place(f'guest:{station}', g, -1.22, 0.62, 2.3)


def pod(x, z, station, index):
    g = group(x, z)
    for side in (-1, 1):
        bay(g, side, station, index * 2 + (side > 0))
    g.box(0, TOP - 0.1, 0, 0.035, 0.46, 1.6, {'plan': 'rugPlan', 'build': 'rugBuild', 'review': 'rugReview'}[station], 0.015)
    solid(g, 0, 0, 1.76, 1.76)
    for side in (-1, 1):
        solid(g, side * 1.16, 0, 0.44, 0.5)


def bench(x, z, station, count, spacing):
    """The checkers' long table along the wall. They face the room."""
    g = group(x, z)
    w = count * spacing + 0.3
    g.box(0, TOP - 0.05, 0, w, 0.05, 0.72, 'desk', 0.02)
    g.box(0, 0.16, 0.33, w - 0.12, 0.4, 0.03, {'plan': 'plan', 'build': 'build', 'review': 'review'}[station], 0.012)
    for sx in (-1, 1):
        g.box(sx * (w / 2 - 0.06), 0, 0, 0.05, TOP - 0.05, 0.64, 'white', 0.015)
    for i in range(count):
        px = (i - (count - 1) / 2) * spacing
        g.box(px, TOP, 0.0, 0.36, 0.014, 0.25, 'metal', 0.006)
        g.box(px, TOP + 0.015, 0.13, 0.36, 0.2, 0.012, 'metal', 0.006, tilt=-0.25)
        mug(g, px + 0.34, TOP, 0.05, rng.choice(['coral', 'mint', 'yellow', 'white']))
        chair(g, px, -0.62, 0)
        place(f'staff:{station}', g, px, -0.6, 0, SEAT)
    if count > 1:
        plant(g, (count / 2 - 0.5) * spacing + 0.47, 0.17, 0.33, 0, TOP, 'terracotta')
    solid(g, 0, 0, w, 0.76)


def wall_board(name, x, y, w, h, z=-9.36):
    g = group(x, z)
    g.box(0, y, 0, w + 0.1, h + 0.1, 0.07, 'dark', 0.03)
    place(name, g, 0, 0.04, 0, y + 0.05 + h / 2, w=w, h=h)


def window(x, w=1.7, y=1.0, h=1.7, z=-9.4, yaw=0):
    g = group(x, z, yaw)
    g.box(0, y, -0.02, w, h, 0.03, 'sky', 0)
    for px in (-w / 2, 0, w / 2):
        g.box(px, y - 0.04, 0.02, 0.06, h + 0.08, 0.1, 'trim', 0.012)
    for py in (y - 0.04, y + h * 0.62, y + h):
        g.box(0, py, 0.02, w + 0.06, 0.06, 0.1, 'trim', 0.012)
    g.box(0, y - 0.09, 0.1, w + 0.2, 0.05, 0.26, 'desk', 0.015)


def pendant(x, z, height=2.35, mat='white', r=0.34):
    g = group(x, z)
    g.rod((0, height + 0.2, 0), (0, height + 1.0, 0), 0.009, 'dark', sides=6)
    g.lathe(0, height, 0, [(r, 0), (r * 0.97, 0.03), (r * 0.55, 0.17), (r * 0.16, 0.23), (0.02, 0.25)], mat, 32)
    g.ball(0, height + 0.03, 0, r * 0.36, r * 0.3, r * 0.36, 'lamp', 3)


def rug(x, z, w, d, mat, bevel=0.35):
    for grow, up, which in ((0.12, 0.0, 'rugEdge'), (0, 0.006, mat)):
        g = group(x, z)
        obj = g.box(0, up, 0, w + grow, 0.014, d + grow, which, 0)
        mod = obj.modifiers.new('round', 'BEVEL')
        mod.width, mod.segments, mod.limit_method, mod.angle_limit = bevel, 8, 'ANGLE', 1
        mod.affect = 'EDGES'
        # Only the four upright edges, so that the corners are round and the top stays flat.
        weights = obj.data.attributes.new('bevel_weight_edge', 'FLOAT', 'EDGE')
        for edge in obj.data.edges:
            a, b = (obj.data.vertices[i].co for i in edge.vertices)
            weights.data[edge.index].value = 1.0 if abs(a.z - b.z) > 0.005 else 0.0
        mod.limit_method = 'WEIGHT'
        obj.modifiers.move(len(obj.modifiers) - 1, 0)


def pane(g, x, y, z, w, h, d=0.02, yaw=0):
    glass.append(g.box(x, y, z, w, h, d, 'glass', 0, yaw=yaw))
    g.parts.pop()


# ---- rooms ----


def shell():
    g = group()
    g.box(0, -0.62, 0, W + 0.7, 0.6, D + 0.7, 'slab', 0.18, segments=4)
    # Planks across the whole floor. What is under them is near, as a deep black joint sparkles from afar.
    g.box(0, -0.026, 0, W - 0.02, 0.02, D - 0.02, 'oak3', 0)
    z = -D / 2
    row = 0
    while z < D / 2 - 0.01:
        x = -W / 2 - rng.uniform(0, 1.5)
        while x < W / 2:
            length = rng.uniform(1.6, 2.8)
            a, b = max(x, -W / 2), min(x + length, W / 2)
            if b - a > 0.05:
                g.box((a + b) / 2, -0.03, z + 0.1187, b - a - 0.005, 0.03, 0.232, rng.choice(['oak1', 'oak2', 'oak3', 'oak4']), 0)
            x += length
        z += 0.2375
        row += 1
    height = 3.1
    # The numbers of the factory, on top of the wall: seen from everywhere, and in nobody's way.
    for x in (-3.2, 3.2):
        g.rod((x, height - 0.1, -D / 2 - 0.12), (x, height + 0.3, -D / 2 - 0.12), 0.05, 'dark')
    wall_board('board:wall', 0, height + 0.18, 9, 1.5, z=-D / 2 - 0.12)
    g.box(0, -0.05, -D / 2 - 0.12, W + 0.48, height, 0.24, 'wall', 0.03)
    g.box(-W / 2 - 0.12, -0.05, 0, 0.24, height, D + 0.48, 'wall', 0.03)
    g.box(0, 0, -D / 2 + 0.02, W, 0.14, 0.04, 'trim', 0.012)
    g.box(-W / 2 + 0.02, 0, 0, 0.04, 0.14, D, 'trim', 0.012)
    g.box(0, height - 0.05, -D / 2 - 0.12, W + 0.52, 0.06, 0.3, 'trim', 0.02)
    g.box(-W / 2 - 0.12, height - 0.05, 0, 0.3, 0.06, D + 0.52, 'trim', 0.02)
    # A kerb where the open sides are.
    # Open where the van leaves, by a drive of its own.
    left, gate = -W / 2 - 0.12, W / 2 - 2.5
    g.box((left + gate) / 2, -0.03, D / 2 + 0.06, gate - left, 0.16, 0.12, 'trim', 0.03)
    g.box(gate + 1.25, -0.614, D / 2 + 1.8, 2.5, 0.6, 3.6, 'concrete', 0.1, segments=3)
    g.box(W / 2 + 0.06, -0.03, 0, 0.12, 0.16, D + 0.24, 'trim', 0.03)


def path():
    """The way of a ticket, as dashes on the floor."""
    g = group()

    def dash(ax, az, bx, bz):
        length = math.hypot(bx - ax, bz - az)
        n = max(1, round(length / 0.5))
        for i in range(n):
            t = (i + 0.5) / n
            g.box(ax + (bx - ax) * t, 0, az + (bz - az) * t, 0.27, 0.006, 0.075, 'you', 0, yaw=-math.atan2(bz - az, bx - ax))

    y = 1.05
    dash(-13.4, y, 13.2, y)
    dash(-1.25, y, -1.25, 2.5)
    dash(6.6, y, 6.6, 2.7)
    dash(12.7, y, 12.7, 2.9)


def intake():
    g = group(-14.55, -5.0, QUARTER)
    cols, rows = 9, 4
    cw, rh = 0.72, 0.5
    w, h = cols * cw, rows * rh
    g.box(0, 0.16, -0.17, w + 0.1, h + 0.07, 0.03, 'cream', 0)
    for i in range(cols + 1):
        g.box((i - cols / 2) * cw, 0.12, 0, 0.035, h + 0.12, 0.36, 'desk', 0.008)
    for j in range(rows + 1):
        g.box(0, 0.12 + j * rh, 0, w + 0.06, 0.035, 0.38, 'desk', 0.008)
    g.box(0, 0, 0, w, 0.12, 0.3, 'white', 0.01)
    for j in range(rows - 1, -1, -1):
        for i in range(cols):
            for k in range(2):
                place('shelf', g, (i - (cols - 1) / 2) * cw - 0.15 + k * 0.3, 0.02, 0, 0.155 + j * rh)
    solid(g, 0, 0, w + 0.1, 0.5)
    for i, px in enumerate((-2.6, -1.9, 2.5)):
        plant(g, px, 0, 0.5, i % 3, 0.12 + h + 0.04, ['terracotta', 'pot', 'white'][i])
    books(g, 0.3, 0.12 + h + 0.035, 0, 9)
    g.box(-0.6, 0.12 + h + 0.035, 0, 0.4, 0.26, 0.3, 'card', 0.015)
    wall_board('board:intake', -12.6, 1.35, 3.0, 1.1)
    # A trolley for what comes in.
    t = group(-12.1, -4.2, 0.35)
    for y in (0.22, 0.62):
        t.box(0, y, 0, 0.8, 0.03, 0.5, 'plan', 0.012)
        t.box(0, y, 0.25, 0.8, 0.09, 0.02, 'plan', 0.008)
        t.box(0, y, -0.25, 0.8, 0.09, 0.02, 'plan', 0.008)
    for sx in (-1, 1):
        for sz in (-1, 1):
            t.rod((sx * 0.39, 0.06, sz * 0.24), (sx * 0.39, 0.86, sz * 0.24), 0.014, 'metal', sides=8)
            t.ball(sx * 0.39, 0.05, sz * 0.24, 0.045, 0.05, 0.03, 'dark', 2)
        t.rod((sx * 0.39, 0.86, -0.24), (sx * 0.39, 0.86, 0.24), 0.014, 'metal', sides=8)
    for i in range(7):
        t.box(-0.26 + i * 0.075, 0.65, 0, 0.022, 0.27, 0.36, rng.choice(['cream', 'yellow', 'mint', 'pink', 'paper']), 0.004, roll=0.12, segments=1)
    for i in range(4):
        t.box(-0.1, 0.25 + i * 0.035, 0, 0.36, 0.03, 0.3, rng.choice(['cream', 'paper', 'yellow']), 0.006, yaw=rng.uniform(-0.2, 0.2), segments=1)
    solid(t, 0, 0, 0.8, 0.5)
    rug(-12.3, -2.6, 2.4, 2.4, 'rugLounge', 1.1)
    # A round table to talk a ticket over.
    r = group(-12.3, -2.0)
    r.lathe(0, 0, 0, [(0.3, 0), (0.3, 0.034), (0.05, 0.06), (0.045, 0.68), (0.2, 0.7), (0.52, 0.71), (0.54, 0.73), (0.52, 0.75)], 'white', 36)
    r.box(0.1, 0.75, 0.06, 0.3, 0.012, 0.22, 'dark', 0.005, yaw=0.5)
    mug(r, -0.22, 0.75, 0.1, 'coral')
    solid(r, 0, 0, 0.95, 0.95)
    plant(group(-10.6, -8.7), 0, 0, 1.35, 0)
    layout['solids'].append([-10.85, -8.95, -10.35, -8.45])


def plan_room():
    rug(-6.25, -4.7, 7.0, 8.3, 'rugPlan')
    pod(-7.0, -5.3, 'plan', 0)
    pod(-7.0, -1.75, 'plan', 1)
    bench(-7.4, -7.85, 'plan', 2, 1.35)
    wall_board('board:plan', -7.4, 1.5, 3.4, 1.15)
    window(-4.3, 1.9)
    # A drawing table with a plan on it.
    g = group(-3.75, -4.3, -0.5)
    g.box(0, 0.82, 0, 1.35, 0.035, 0.9, 'white', 0.012, tilt=0.32)
    g.box(0, 0.853, 0, 1.15, 0.009, 0.72, 'plan', 0, tilt=0.32)
    for i in range(5):
        g.box(-0.4 + i * 0.2, 0.863, rng.uniform(-0.1, 0.1), 0.13, 0.003, 0.1, 'rugPlan', 0, tilt=0.32)
    for sx in (-1, 1):
        g.rod((sx * 0.5, 0.84, 0), (sx * 0.5, 0, 0.3), 0.022, 'walnut')
        g.rod((sx * 0.5, 0.84, 0), (sx * 0.5, 0, -0.3), 0.022, 'walnut')
    solid(g, 0, 0, 1.2, 0.8)
    # A pinboard on wheels, full of notes.
    b = group(-3.7, -7.7, -0.35)
    b.box(0, 0.75, 0, 1.5, 1.05, 0.05, 'white', 0.02)
    for i in range(14):
        b.box(-0.6 + (i % 5) * 0.29, 0.86 + (i // 5) * 0.3 + rng.uniform(-0.02, 0.02), 0.03, 0.15, 0.15, 0.006, rng.choice(['yellow', 'pink', 'mint', 'rugYou', 'blue']), 0, roll=rng.uniform(-0.12, 0.12))
    for sx in (-1, 1):
        b.rod((sx * 0.68, 0.06, 0), (sx * 0.68, 0.8, 0), 0.02, 'metal')
        b.rod((sx * 0.68, 0.06, -0.24), (sx * 0.68, 0.06, 0.24), 0.02, 'metal')
    solid(b, 0, 0, 1.4, 0.45)
    planter(-9.95, -5.9, 4.6)
    plant(group(-9.95, -0.7), 0, 0, 1.1, 1)
    layout['solids'].append([-10.2, -0.95, -9.7, -0.45])


def build_hall():
    rug(2.5, -4.7, 9.5, 8.3, 'rugBuild')
    pod(-0.1, -5.0, 'build', 0)
    pod(4.95, -5.0, 'build', 1)
    pod(2.45, -1.75, 'build', 2)
    bench(2.45, -7.85, 'build', 4, 1.3)
    wall_board('board:build', 2.45, 1.5, 4.4, 1.15)
    window(-1.15, 1.6)
    window(6.05, 1.6)
    planter(-2.45, -5.9, 4.6)
    planter(7.45, -5.9, 4.6)
    plant(group(-2.45, -0.7), 0, 0, 1.1, 0, pot='terracotta')
    layout['solids'].append([-2.7, -0.95, -2.2, -0.45])
    # A shelf of parts and a stack of crates.
    g = group(6.5, -1.6, -QUARTER)
    g.box(0, 0, 0, 1.3, 0.05, 0.36, 'desk', 0.01)
    for y in (0.45, 0.9):
        g.box(0, y, 0, 1.3, 0.03, 0.36, 'desk', 0.01)
    for sx in (-1, 1):
        g.box(sx * 0.65, 0, 0, 0.03, 1.0, 0.36, 'desk', 0.008)
    for i in range(3):
        g.box(-0.4 + i * 0.4, 0.06, 0, 0.32, 0.24, 0.28, ['coral', 'mint', 'yellow'][i], 0.03)
    books(g, -0.58, 0.49, 0, 9)
    g.box(0.34, 0.49, 0, 0.36, 0.2, 0.26, 'card', 0.012)
    plant(g, -0.3, 0, 0.42, 2, 0.94, 'pot')
    g.ball(0.3, 1.05, 0, 0.12, 0.12, 0.12, 'you', 3)
    solid(g, 0, 0, 1.35, 0.42)


def review_room():
    rug(11.35, -4.7, 6.7, 8.3, 'rugReview')
    pod(11.2, -5.0, 'review', 0)
    pod(11.2, -1.75, 'review', 1)
    bench(11.2, -7.85, 'review', 4, 1.3)
    wall_board('board:review', 11.2, 1.5, 4.0, 1.15)
    # The glass wall of the review room, with a wide door.
    for x0, x1 in ((7.75, 9.55), (12.85, 14.95)):
        g = group((x0 + x1) / 2, 0.15)
        w = x1 - x0
        g.box(0, 0, 0, w, 0.09, 0.09, 'desk', 0.015)
        g.box(0, 2.15, 0, w, 0.08, 0.09, 'desk', 0.015)
        for sx in (-1, 0, 1):
            g.box(sx * (w / 2 - 0.035), 0, 0, 0.07, 2.2, 0.09, 'desk', 0.015)
        pane(g, 0, 0.09, 0, w - 0.06, 2.06)
        solid(g, 0, 0, w, 0.12)
    # A magnifier on a stand: the review's mascot.
    m = group(14.2, -4.2, -0.6)
    m.lathe(0, 0, 0, [(0.24, 0), (0.24, 0.03), (0.04, 0.06)], 'walnut', 28)
    m.rod((0, 0.05, 0), (0, 0.72, 0), 0.035, 'walnut')
    bpy.ops.mesh.primitive_torus_add(major_radius=0.27, minor_radius=0.035, major_segments=40, minor_segments=12, location=at(0, 1.02, 0), rotation=(QUARTER, 0, 0))
    ring = bpy.context.active_object
    ring.data.materials.append(MATERIALS['brass'])
    ring.data.shade_smooth()
    ring.matrix_world = m.matrix @ ring.matrix_world
    m.parts.append(ring)
    solid(m, 0, 0, 0.45, 0.45)
    plant(group(14.45, -8.75), 0, 0, 1.3, 1)
    plant(group(14.4, -0.75), 0, 0, 1.0, 0, pot='terracotta')
    layout['solids'] += [[14.2, -9.0, 14.7, -8.5], [14.15, -1.0, 14.65, -0.5]]


def lounge():
    rug(-10.9, 5.9, 5.6, 4.6, 'rugLounge', 0.6)
    # A sofa that looks into the room.
    g = group(-13.6, 6.0, QUARTER)
    g.box(0, 0.1, 0, 2.5, 0.18, 0.92, 'coral', 0.07, segments=4)
    for i in range(3):
        g.box(-0.76 + i * 0.76, 0.22, 0.07, 0.74, 0.16, 0.74, 'coral', 0.07, segments=4)
        g.box(-0.76 + i * 0.76, 0.32, -0.31, 0.74, 0.46, 0.22, 'coral', 0.09, tilt=-0.14, segments=4)
        place('sofa', g, -0.76 + i * 0.76, 0.1, 0, 0.38)
    for sx in (-1, 1):
        g.box(sx * 1.24, 0.1, 0, 0.2, 0.42, 0.92, 'coral', 0.08, segments=4)
        for sz in (-1, 1):
            g.rod((sx * 1.1, 0.13, sz * 0.36), (sx * 1.14, 0, sz * 0.4), 0.025, 'walnut', 0.016)
    g.box(-0.95, 0.39, -0.08, 0.38, 0.34, 0.13, 'yellow', 0.06, tilt=-0.4, yaw=0.3, segments=4)
    g.box(0.98, 0.39, -0.08, 0.36, 0.32, 0.13, 'rugPlan', 0.06, tilt=-0.4, yaw=-0.3, segments=4)
    solid(g, 0, -0.05, 2.6, 0.95)
    t = group(-11.7, 6.0)
    t.lathe(0, 0, 0, [(0.05, 0.02), (0.05, 0.34)], 'walnut', 16)
    t.lathe(0, 0, 0, [(0.26, 0), (0.26, 0.025), (0.06, 0.04)], 'walnut', 28)
    t.lathe(0, 0.34, 0, [(0.48, 0), (0.5, 0.02), (0.5, 0.035), (0.48, 0.05)], 'desk', 40)
    t.box(0.12, 0.39, 0.1, 0.27, 0.02, 0.2, 'plan', 0.004, yaw=0.5)
    t.box(0.1, 0.41, 0.08, 0.25, 0.018, 0.19, 'pink', 0.004, yaw=0.2)
    mug(t, -0.2, 0.39, -0.12, 'white')
    solid(t, 0, 0, 0.8, 0.8)
    # Two easy chairs.
    for x, z, yaw, mat in ((-9.6, 7.3, -2.2, 'mint'), (-9.7, 4.7, -1.0, 'yellow')):
        a = group(x, z, yaw)
        a.box(0, 0.14, 0, 0.78, 0.22, 0.74, mat, 0.09, segments=4)
        a.box(0, 0.28, -0.31, 0.78, 0.5, 0.2, mat, 0.09, tilt=-0.2, segments=4)
        for sx in (-1, 1):
            a.box(sx * 0.38, 0.16, 0.0, 0.14, 0.34, 0.68, mat, 0.065, segments=4)
            for sz in (-1, 1):
                a.rod((sx * 0.28, 0.22, sz * 0.26), (sx * 0.34, 0, sz * 0.32), 0.02, 'walnut', 0.013)
        place('sofa', a, 0, 0.08, 0, 0.36)
        solid(a, 0, 0, 0.7, 0.7)
    # The coffee bar on the wall by the door.
    c = group(-14.5, 2.6, QUARTER)
    c.box(0, 0, 0, 2.2, 0.88, 0.62, 'plan', 0.02)
    c.box(0, 0.88, 0.01, 2.3, 0.05, 0.7, 'white', 0.018)
    for i in range(4):
        c.box(-0.81 + i * 0.54, 0.08, 0.31, 0.5, 0.74, 0.02, 'plan', 0.012)
        c.rod((-0.63 + i * 0.54, 0.5, 0.34), (-0.63 + i * 0.54, 0.62, 0.34), 0.009, 'brass', sides=8)
    c.box(-0.45, 0.93, -0.05, 0.46, 0.44, 0.4, 'dark', 0.035, segments=3)
    c.box(-0.45, 1.04, 0.1, 0.36, 0.2, 0.14, 'metal', 0.015)
    c.box(-0.45, 0.94, 0.16, 0.4, 0.025, 0.2, 'metal', 0.008)
    c.lathe(-0.45, 1.37, -0.08, [(0.07, 0), (0.12, 0.17), (0.12, 0.19), (0.06, 0.2)], 'walnut', 20)
    for i in range(5):
        mug(c, 0.05 + (i % 3) * 0.13, 0.93, -0.12 + (i // 3) * 0.14, ['coral', 'white', 'mint', 'yellow', 'white'][i])
    c.lathe(0.66, 0.93, 0, [(0.12, 0), (0.18, 0.08), (0.17, 0.08), (0.1, 0.01)], 'terracotta', 28)
    for i in range(5):
        c.ball(0.66 + math.cos(i * 1.3) * 0.075, 1.01 + (i == 4) * 0.05, math.sin(i * 1.3) * 0.075 * (i != 4), 0.048, 0.046, 0.048, ['you', 'yellow', 'done', 'you', 'coral'][i], 2)
    solid(c, 0, 0, 2.3, 0.7)
    c.box(0, 1.75, -0.2, 2.0, 0.04, 0.26, 'desk', 0.012)
    for i in range(8):
        c.lathe(-0.85 + i * 0.24, 1.79, -0.2, [(0.05, 0), (0.055, 0.15), (0.05, 0.16)], ['white', 'cream', 'mint', 'pot', 'rugYou', 'white', 'yellow', 'pot'][i], 16)
    for x, z, yaw in ((-13.45, 2.2, -1.4), (-13.3, 3.05, -2.0), (-12.6, 2.75, 0.9), (-8.6, 6.0, -1.7), (-10.8, 7.9, 2.6), (-11.0, 3.6, 2.9)):
        place('idle', group(), x, z, yaw)
    # Every plan and design, pinned up where people sit.
    b = group(-10.55, 2.6)
    b.box(0, 0.5, 0, 3.32, 1.76, 0.05, 'white', 0.02)
    b.box(0, 0.44, 0.07, 3.0, 0.025, 0.12, 'metal', 0.006)
    for i, mat in enumerate(('coral', 'dark', 'plan')):
        b.rod((0.7 + i * 0.2, 0.475, 0.08), (0.84 + i * 0.2, 0.475, 0.09), 0.01, mat, sides=10)
    for sx in (-1, 1):
        b.rod((sx * 1.69, 0.06, 0), (sx * 1.69, 2.2, 0), 0.022, 'metal')
        b.rod((sx * 1.69, 0.06, -0.26), (sx * 1.69, 0.06, 0.26), 0.022, 'metal')
        for sz in (-1, 1):
            b.ball(sx * 1.69, 0.04, sz * 0.3, 0.04, 0.04, 0.03, 'dark', 2)
    place('board:library', b, 0, 0.026, 0, 1.38, w=3.24, h=1.68)
    solid(b, 0, 0, 3.45, 0.5)
    # The door.
    d = group(-14.96, 8.5, QUARTER)
    d.box(0, 0, 0.0, 1.15, 2.25, 0.06, 'walnut', 0.02)
    d.box(0, 0.15, 0.035, 0.85, 0.85, 0.02, 'walnut', 0.015)
    d.box(0, 1.1, 0.035, 0.85, 0.98, 0.02, 'sky', 0.01)
    for sx in (-1, 1):
        d.box(sx * 0.63, 0, 0.02, 0.12, 2.35, 0.12, 'trim', 0.02)
    d.box(0, 2.27, 0.02, 1.4, 0.12, 0.14, 'trim', 0.02)
    d.ball(0.44, 1.05, 0.08, 0.035, 0.035, 0.035, 'brass', 2)
    d.box(0, 0, 0.6, 1.1, 0.012, 0.7, 'grey', 0.004)
    place('door', group(), -14.4, 8.5, QUARTER)
    window(-14.9 - 0.0, 2.2, z=5.95, yaw=QUARTER, y=1.15, h=1.5)
    plant(group(-14.4, 7.55), 0, 0, 1.0, 1, pot='white')
    layout['solids'].append([-14.65, 7.3, -14.15, 7.8])
    pendant(-11.6, 6.0, 2.2, 'terracotta', 0.42)
    # Table football, for a quiet day.
    f = group(-8.0, 3.4, 0.0)
    f.box(0, 0.62, 0, 1.25, 0.24, 0.72, 'walnut', 0.03)
    f.box(0, 0.85, 0, 1.1, 0.014, 0.57, 'done', 0)
    for i in range(6):
        px = -0.45 + i * 0.18
        f.rod((px, 0.93, -0.52), (px, 0.93, 0.52), 0.009, 'metal', sides=8)
        for k in range(3):
            f.box(px, 0.87, -0.17 + k * 0.17, 0.03, 0.1, 0.035, 'you' if i % 2 else 'blue', 0.01)
        f.rod((px, 0.93, 0.44 * (1 if i % 2 else -1)), (px, 0.93, 0.55 * (1 if i % 2 else -1)), 0.018, 'dark', sides=10)
    for sx in (-1, 1):
        for sz in (-1, 1):
            f.rod((sx * 0.52, 0.64, sz * 0.27), (sx * 0.56, 0, sz * 0.31), 0.035, 'walnut', 0.026)
    solid(f, 0, 0, 1.3, 0.85)
    place('idle', group(), -8.0, 4.25, math.pi)
    place('idle', group(), -8.0, 2.55, 0)


def trophies():
    """What the factory is proud of. The cups are the page's own, as they have to be earned first."""
    g = group(-7.0, 5.7)
    g.box(0, 0.06, 0, 1.9, 0.76, 0.46, 'walnut', 0.02)
    g.box(0, 0, 0, 1.8, 0.06, 0.38, 'dark', 0.004)
    g.box(0, 0.824, 0.01, 1.98, 0.04, 0.52, 'desk', 0.012)
    g.box(0, 0.868, -0.215, 1.9, 0.92, 0.05, 'walnut', 0.018)
    g.box(0, 1.792, -0.16, 1.98, 0.05, 0.2, 'desk', 0.012)
    place('board:trophies', g, 0, -0.186, 0, 1.66, w=1.74, h=0.2)
    for i in range(3):
        x = -0.6 + i * 0.6
        g.box(x, 0.13, 0.232, 0.56, 0.38, 0.02, 'desk', 0.012)
        g.rod((x - 0.05, 0.42, 0.252), (x + 0.05, 0.42, 0.252), 0.008, 'brass', sides=8)
        g.lathe(x, 0.868, 0.03, [(0.17, 0), (0.17, 0.025), (0.155, 0.035)], 'dark', 32)
        place('trophy', g, x, 0.03, 0, 0.903)
        place('plaque', g, x, 0.236, 0, 0.67, w=0.54, h=0.21)
    solid(g, 0, 0, 1.98, 0.52)
    # Where the folders of tickets that take too long pile up.
    for room, x, z in (('plan', -9.35, -3.9), ('build', -1.8, -3.9), ('review', 8.1, -3.9)):
        place(f'pile:{room}', group(), x, z)


def your_office():
    rug(-1.25, 5.6, 8.2, 6.2, 'rugYou', 0.7)
    g = group(-1.25, 6.7)
    # A generous desk with a round front.
    g.box(0, 0.58, 0, 2.7, 0.06, 1.05, 'walnut', 0.028, segments=3)
    g.box(0, 0.1, -0.4, 2.45, 0.48, 0.04, 'you', 0.018)
    for sx in (-1, 1):
        g.box(sx * 1.05, 0, 0.05, 0.44, 0.58, 0.8, 'walnut', 0.02)
        for i in range(3):
            g.box(sx * 1.05, 0.05 + i * 0.175, 0.45, 0.39, 0.15, 0.02, 'desk', 0.012)
            g.rod((sx * 1.05 - 0.06, 0.13 + i * 0.175, 0.475), (sx * 1.05 + 0.06, 0.13 + i * 0.175, 0.475), 0.008, 'brass', sides=8)
    monitor(g, 0.55, 0.64, -0.18, -0.25, 'screen:you', 0.8, 0.46)
    g.box(0.42, 0.64, 0.2, 0.46, 0.018, 0.15, 'white', 0.007, yaw=-0.2)
    g.box(-0.2, 0.638, 0.15, 0.62, 0.01, 0.42, 'coral', 0.002)
    mug(g, 0.05, 0.649, -0.05, 'white')
    # Two trays: what waits for you.
    for i in range(2):
        g.box(-0.95, 0.65 + i * 0.12, -0.05, 0.36, 0.012, 0.46, 'dark', 0.004)
        for sx in (-1, 1):
            g.box(-0.95 + sx * 0.175, 0.65 + i * 0.12, -0.05, 0.01, 0.06, 0.46, 'dark', 0.003)
    place('inbox', g, -0.95, -0.05, 0, 0.79)
    # A lamp with a green shade.
    g.lathe(1.15, 0.64, -0.2, [(0.1, 0), (0.1, 0.02), (0.015, 0.04), (0.012, 0.36)], 'brass', 24)
    g.lathe(1.15, 0.94, -0.2, [(0.2, 0), (0.17, 0.09), (0.05, 0.15), (0.02, 0.16)], 'done', 28)
    g.ball(1.15, 0.97, -0.2, 0.06, 0.04, 0.06, 'lamp', 2)
    solid(g, 0, 0, 2.75, 1.05)
    # Your chair.
    c = group(-1.25, 7.75, math.pi)
    c.box(0, 0.26, 0.02, 0.62, 0.13, 0.58, 'you', 0.06, segments=4)
    c.box(0, 0.56, -0.3, 0.6, 0.64, 0.13, 'you', 0.06, tilt=-0.12, segments=4)
    for sx in (-1, 1):
        c.box(sx * 0.35, 0.5, 0.0, 0.07, 0.05, 0.4, 'dark', 0.022, segments=3)
        c.rod((sx * 0.35, 0.3, -0.05), (sx * 0.35, 0.51, -0.05), 0.017, 'metal')
    c.rod((0, 0.1, 0), (0, 0.28, 0), 0.034, 'metal')
    for i in range(5):
        a = i / 5 * math.tau
        c.rod((0, 0.11, 0), (math.cos(a) * 0.32, 0.07, math.sin(a) * 0.32), 0.026, 'metal', 0.016)
        c.ball(math.cos(a) * 0.32, 0.035, math.sin(a) * 0.32, 0.034, 0.035, 0.034, 'dark', 2)
    solid(c, 0, 0, 0.5, 0.5)
    place('chief', group(), -1.25, 7.55, math.pi, 0.39)
    # Where people wait for you, nearest first.
    spots = []
    for row, (radius, n) in enumerate(((3.0, 6), (4.0, 7))):
        for i in range(n):
            a = (i - (n - 1) / 2) * (0.36 if row == 0 else 0.315)
            spots.append((row, abs(a), -1.25 + math.sin(a) * radius, 7.1 - math.cos(a) * radius, math.atan2(-math.sin(a), math.cos(a))))
    for _, _, x, z, yaw in sorted(spots):
        place('queue', group(), x, z, yaw)
    # Shelves behind, and things that make it yours.
    for x in (-4.9, 2.4):
        s = group(x, 8.0, 0.5 if x < 0 else -0.5)
        plant(s, 0, 0, 1.25, 1 if x < 0 else 0, pot='white')
        solid(s, 0, 0, 0.5, 0.5)
    s = group(-1.25, 9.05, math.pi)
    s.box(0, 0, 0, 3.4, 0.62, 0.42, 'walnut', 0.02)
    for i in range(4):
        s.box(-1.27 + i * 0.845, 0.05, 0.21, 0.8, 0.52, 0.02, 'desk', 0.012)
    books(s, -1.5, 0.62, 0, 12)
    s.box(-0.2, 0.62, 0, 0.3, 0.03, 0.2, 'walnut', 0.01)
    s.lathe(-0.2, 0.65, 0, [(0.05, 0), (0.02, 0.05), (0.03, 0.1), (0.1, 0.24), (0.1, 0.26), (0.02, 0.2)], 'brass', 24)
    plant(s, 0.5, 0, 0.5, 0, 0.62, 'terracotta')
    s.ball(1.2, 0.8, 0, 0.16, 0.16, 0.16, 'blue', 3)
    s.rod((1.2, 0.62, 0), (1.2, 0.675, 0), 0.08, 'brass')
    solid(s, 0, 0, 3.4, 0.42)
    # Low rails that set it apart from the rest of the floor.
    for x in (-5.6, 3.15):
        planter(x, 6.6, 3.2)


def checks():
    """The test machine: a ticket's code goes through it on a belt."""
    g = group(6.75, 5.0)
    g.box(0, -0.0, 0, 5.5, 0.012, 4.2, 'concrete', 0.004)
    g.box(0, 0.42, 0, 4.9, 0.12, 0.72, 'rubber', 0.055, segments=4)
    for sz in (-1, 1):
        g.box(0, 0.4, sz * 0.4, 4.95, 0.16, 0.05, 'metal', 0.015)
    for i in range(13):
        g.rod((-2.3 + i * 0.383, 0.48, -0.41), (-2.3 + i * 0.383, 0.48, 0.41), 0.045, 'grey')
    for x in (-2.1, -0.75, 0.75, 2.1):
        for sz in (-1, 1):
            g.box(x, 0, sz * 0.36, 0.09, 0.44, 0.09, 'grey', 0.012)
    # The tunnel.
    g.box(0.0, 0.0, -0.62, 1.7, 1.5, 0.3, 'white', 0.05, segments=3)
    g.box(0.0, 0.0, 0.62, 1.7, 0.42, 0.3, 'white', 0.05, segments=3)
    g.box(0.0, 1.08, 0.0, 1.7, 0.5, 1.5, 'white', 0.09, segments=4)
    for sx in (-1, 1):
        g.box(sx * 0.7, 0.0, 0.6, 0.28, 1.2, 0.26, 'white', 0.05, segments=3)
        g.box(sx * 0.84, 0.62, 0, 0.02, 0.48, 0.84, 'dark', 0.004)
    g.box(0, 1.58, 0, 0.9, 0.1, 0.8, 'grey', 0.03)
    for i in range(3):
        g.rod((-0.25 + i * 0.25, 1.66, 0.1), (-0.25 + i * 0.25, 1.76, 0.1), 0.05, 'dark')
    place('beacon', g, 0, 0.1, 0, 1.82)
    g.rod((0.62, 1.55, -0.5), (0.62, 2.1, -0.5), 0.05, 'metal')
    g.rod((0.62, 2.1, -0.5), (0.62, 2.13, -0.5), 0.08, 'metal')
    for i in range(4):
        g.ball(-0.6 + i * 0.12, 1.32, 0.76, 0.03, 0.03, 0.02, ['done', 'yellow', 'coral', 'blue'][i], 2)
    place('screen:checks', g, 0.22, 0.757, 0, 1.33, w=0.72, h=0.32)
    g.box(0.22, 1.15, TOP, 0.78, 0.37, 0.02, 'dark', 0.01)
    for x in (-2.0, -1.35, 0.0, 1.4, 2.05):
        place('belt', g, x, 0, 0, 0.545)
    solid(g, 0, 0, 5.0, 1.55)
    # Striped edges, as in a factory.
    for i in range(18):
        g.box(-2.6 + i * 0.306, 0.012, 1.98, 0.15, 0.006, 0.11, 'yellow' if i % 2 else 'dark', 0)
    wall = group(6.75, 8.3)
    wall.box(0, 0, 0, 3.0, 0.75, 0.5, 'grey', 0.02)
    for i in range(3):
        wall.box(-1 + i, 0.06, -0.26, 0.9, 0.62, 0.02, 'white', 0.015)
    for i in range(3):
        wall.box(-1.1 + i * 0.62, 0.75, 0, 0.42, 0.3, 0.34, ['card', 'mint', 'card'][i], 0.02)
    plant(wall, 1.15, 0, 0.55, 2, 0.75, 'terracotta')
    solid(wall, 0, 0, 3.0, 0.5)


def dispatch():
    g = group(12.45, 5.6)
    g.box(0, 0, 0, 4.9, 0.012, 7.0, 'concrete', 0.004)
    for i in range(16):
        g.box(-2.3 + i * 0.306, 0.012, -3.35, 0.15, 0.006, 0.11, 'yellow' if i % 2 else 'dark', 0)
    # Pallets for what shipped.
    for px, pz in ((-1.35, -1.3), (-1.35, 0.6)):
        for i in range(5):
            g.box(px - 0.52 + i * 0.26, 0.11, pz, 0.2, 0.03, 1.2, 'desk', 0.006)
        for dz in (-0.5, 0, 0.5):
            g.box(px, 0.012, pz + dz, 1.25, 0.1, 0.1, 'desk', 0.006)
        for layer in range(2):
            for i in range(2):
                for k in range(2):
                    place('pallet', g, px - 0.29 + i * 0.58, pz - 0.29 + k * 0.58, 0, 0.142 + layer * 0.44)
        solid(g, px, pz, 1.3, 1.25)
    # The van, its back open.
    v = group(13.75, 6.6)
    v.box(0, 0.36, 0.35, 1.7, 1.55, 2.5, 'done', 0.16, segments=5)
    v.box(0, 0.36, 2.0, 1.66, 0.86, 1.1, 'done', 0.18, segments=5)
    v.box(0, 1.0, 1.72, 1.5, 0.75, 0.75, 'done', 0.16, segments=5, tilt=0.0)
    v.box(0, 1.12, 2.02, 1.34, 0.5, 0.3, 'dark', 0.09, tilt=0.42, segments=4)
    v.box(0, 0.44, -0.87, 1.6, 1.38, 0.17, 'done', 0.03)
    v.box(0, 0.52, -0.93, 1.42, 1.22, 0.08, 'dark', 0.03)
    v.box(0, 0.3, 0.7, 1.74, 0.14, 3.7, 'white', 0.05, segments=3)
    v.box(0, 1.15, 0.45, 1.725, 0.1, 2.1, 'white', 0.02)
    for sx in (-1, 1):
        for z in (-0.35, 1.8):
            v.rod((sx * 0.62, 0.33, z), (sx * 0.9, 0.33, z), 0.33, 'rubber', sides=36)
            v.rod((sx * 0.86, 0.33, z), (sx * 0.915, 0.33, z), 0.18, 'white', sides=28)
        v.ball(sx * 0.58, 0.78, 2.53, 0.13, 0.11, 0.06, 'lamp', 3)
    for i in range(3):
        v.box(-0.42 + i * 0.42, 0.56, -0.945, 0.38, 0.34, 0.08, 'card', 0.01)
    solid(v, 0, 0.55, 2.0, 4.1)
    place('van', v, 0, -1.9, 0)
    # Its doors stand open, and shut before it leaves: each turns about its hinge.
    doors = []
    for sx in (-1, 1):
        d = group(13.75, 6.6)
        x, z = sx * 0.8, -1.02
        d.box(x + sx * 0.395 * math.sin(0.35), 0.5, z - 0.395 * math.cos(0.35), 0.05, 1.25, 0.79, 'done', 0.02, yaw=-sx * 0.35)
        place('hinge', d, x, z, 0)
        doors.append(d)
    # It drives off, so it has to come apart from the rest again (see `main`).
    for name, g in zip(TRUCK, (v, *doors)):
        for part in g.parts:
            part.vertex_groups.new(name=name).add(range(len(part.data.vertices)), 1, 'REPLACE')
    # Where the confetti ends up.
    b = group(11.95, 8.35)
    b.lathe(0, 0, 0, [(0.13, 0), (0.17, 0.42), (0.18, 0.43), (0.165, 0.43), (0.13, 0.06), (0, 0.06)], 'dark', 28)
    solid(b, 0, 0, 0.36, 0.36)
    place('bin', b, 0, 0, 0, 0.43)
    c = group(11.0, 8.3)
    c.box(0, 0, 0, 1.1, 0.95, 0.5, 'white', 0.03)
    c.box(0, 0.95, 0, 1.2, 0.05, 0.6, 'done', 0.018)
    c.box(-0.25, 1.0, 0, 0.3, 0.02, 0.22, 'dark', 0.006)
    mug(c, 0.35, 1.0, 0.05, 'coral')
    solid(c, 0, 0, 1.2, 0.6)
    place('staff:deploy', group(), 12.15, 4.35, 0)
    place('seat:deploy', group(), 12.35, 4.6, 0.5)
    plant(group(14.55, 2.75), 0, 0, 0.9, 0)
    layout['solids'].append([14.3, 2.5, 14.8, 3.0])
    sign = group(9.65, 2.65)
    sign.lathe(0, 0, 0, [(0.2, 0), (0.2, 0.03), (0.02, 0.05), (0.02, 1.5)], 'dark', 24)
    sign.box(0, 1.45, 0, 1.25, 0.5, 0.05, 'dark', 0.025)
    place('board:done', sign, 0, 0.028, 0, 1.7, w=1.18, h=0.43)
    solid(sign, 0, 0, 0.4, 0.3)
    sign = group(3.75, 2.65)
    sign.lathe(0, 0, 0, [(0.2, 0), (0.2, 0.03), (0.02, 0.05), (0.02, 1.5)], 'dark', 24)
    sign.box(0, 1.45, 0, 1.25, 0.5, 0.05, 'dark', 0.025)
    place('board:checks', sign, 0, 0.028, 0, 1.7, w=1.18, h=0.43)
    solid(sign, 0, 0, 0.4, 0.3)


# ---- light ----


def lamps(strength):
    for name in ('lamp', 'sky'):
        MATERIALS[name].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = (
            strength if name == 'lamp' else (1.2 if strength < 5 else 0.05)
        )


def sky(color, strength):
    world = bpy.context.scene.world or bpy.data.worlds.new('World')
    bpy.context.scene.world = world
    world.use_nodes = True
    back = world.node_tree.nodes['Background']
    back.inputs['Color'].default_value = linear(color)
    back.inputs['Strength'].default_value = strength


def sun(strength, color, direction):
    light = bpy.data.lights.new('sun', 'SUN')
    light.energy, light.color, light.angle = strength, linear(color)[:3], 0.06
    obj = bpy.data.objects.new('sun', light)
    obj.rotation_euler = (at(0, 0, 0) - at(*direction)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bake(office, truck, image, passes):
    scene = bpy.context.scene
    for mat in office.data.materials:
        nodes = mat.node_tree.nodes
        node = nodes.get('bake') or nodes.new('ShaderNodeTexImage')
        node.name = 'bake'
        node.image = image
        nodes.active = node
    scene.render.bake.margin = 6
    # The truck sees the office, but the office does not see the truck. They share one picture.
    for obj in (office, *truck):
        for part in truck:
            part.hide_render = obj is office
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.bake(type='DIFFUSE', pass_filter=passes, use_clear=obj is office)
    pixels = np.empty(SIZE * SIZE * 4, np.float32)
    image.pixels.foreach_get(pixels)
    return pixels.reshape(SIZE, SIZE, 4)[..., :3].copy()


def save_light(name, light):
    """As 8 bits a channel: the square root keeps the dark end smooth."""
    import tempfile

    coded = np.sqrt(np.clip(light / RANGE, 0, 1))
    image = bpy.data.images.new(name, SIZE, SIZE, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    rgba = np.ones((SIZE, SIZE, 4), np.float32)
    rgba[..., :3] = coded
    image.pixels.foreach_set(rgba.ravel())
    with tempfile.TemporaryDirectory() as folder:
        png = f'{folder}/{name}.png'
        image.filepath_raw, image.file_format = png, 'PNG'
        image.save()
        subprocess.run(['cwebp', '-quiet', '-q', '86', '-m', '6', png, '-o', str(OUT / f'{name}.webp')], check=True)


def smooth(light, times=2):
    """Takes the grain of few samples out, inside each texel's neighbourhood."""
    for _ in range(times):
        light = (
            light * 4 + np.roll(light, 1, 0) + np.roll(light, -1, 0) + np.roll(light, 1, 1) + np.roll(light, -1, 1)
        ) / 8
    return light


def main():
    reset()
    make_materials()
    shell()
    path()
    for room in (intake, plan_room, build_hall, review_room, lounge, trophies, your_office, checks, dispatch):
        room()

    office = join([part for g in solid_group for part in g.parts], 'office')
    panes = join(glass, 'glass')
    print('triangles', sum(len(p.vertices) - 2 for p in office.data.polygons), 'materials', len(office.data.materials))

    found = overlaps(office)
    for pair, spots in found.items():
        print('overlap', pair, len(spots), 'near', spots[0])
    if found:
        raise SystemExit('Surfaces that overlap flicker in the page: move them 4 mm apart.')
    if '--check' in sys.argv:
        return

    LAYOUT.parent.mkdir(parents=True, exist_ok=True)
    LAYOUT.write_text(json.dumps(layout, separators=(',', ':')) + '\n')
    OUT.mkdir(parents=True, exist_ok=True)

    office.data.uv_layers.new(name='light')
    bpy.ops.object.select_all(action='DESELECT')
    office.select_set(True)
    bpy.context.view_layer.objects.active = office
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0, area_weight=0.0)
    bpy.ops.uv.pack_islands(margin=2.0 / SIZE, rotate=True, margin_method='FRACTION', shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')

    # The van drives off: it is a thing of its own, and leaves no shadow in the light of the floor.
    truck = []
    for name in TRUCK:
        bpy.ops.object.select_all(action='DESELECT')
        office.select_set(True)
        bpy.context.view_layer.objects.active = office
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='DESELECT')
        office.vertex_groups.active = office.vertex_groups[name]
        bpy.ops.object.vertex_group_select()
        bpy.ops.mesh.separate(type='SELECTED')
        bpy.ops.object.mode_set(mode='OBJECT')
        part = next(o for o in bpy.context.selected_objects if o != office)
        part.name = name
        print(name, len(part.data.polygons), 'faces')
        truck.append(part)
    for obj in (office, *truck):
        # NOTE: what is split off forgets which map is in use, and would be baked in the wrong place.
        light_map = obj.data.uv_layers['light']
        light_map.active = light_map.active_render = True

    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == 'METAL'
    scene.cycles.device = 'GPU'
    scene.cycles.samples = SAMPLES
    scene.cycles.max_bounces = 6
    scene.cycles.sample_clamp_indirect = 6
    panes.hide_render = True

    image = bpy.data.images.new('light', SIZE, SIZE, float_buffer=True, alpha=False)
    image.colorspace_settings.name = 'Non-Color'

    # By day the page's own sun casts the sharp light, so the bake has only what bounces off it.
    lamps(2.0)
    sky('#dfeaf5', 0.85)
    light = sun(3.2, '#ffedd2', (9, 14, 11))
    day = bake(office, truck, image, {'INDIRECT'})
    bpy.data.objects.remove(light)
    day += bake(office, truck, image, {'DIRECT'})
    for part in truck:
        uv = np.empty(len(part.data.loops) * 2, np.float32)
        part.data.uv_layers['light'].uv.foreach_get('vector', uv)
        x, y = np.clip((uv.reshape(-1, 2).T * SIZE).astype(int), 0, SIZE - 1)
        lit = float((day[y, x].max(axis=1) > 0.01).mean())
        print(part.name, 'lit', round(lit, 2))
        if lit < 0.5:
            raise SystemExit(f'{part.name} got no light: it would be black in the page.')
    save_light('day', smooth(day))

    # Warm pools over the desks, as from lamps too high to see.
    for x, z, watts in ((-7, -3.5, 60), (2.4, -3.8, 80), (11.2, -3.5, 60), (-1.2, 5.2, 70), (6.7, 5, 55), (12.4, 5.5, 55), (-12.6, -4, 35), (-11.4, 5.8, 45)):
        pool = bpy.data.lights.new('pool', 'AREA')
        pool.energy, pool.size, pool.color = watts * 1.5, 1.6, linear('#ffcf94')[:3]
        obj = bpy.data.objects.new('pool', pool)
        obj.location = at(x, 3.4, z)
        scene.collection.objects.link(obj)
    lamps(26.0)
    sky('#5a6da8', 0.13)
    night = bake(office, truck, image, {'DIRECT', 'INDIRECT'})
    save_light('night', smooth(night, 3))
    print('brightest', day.max(), night.max(), 'mean', day.mean(), night.mean())

    for obj in [o for o in bpy.data.objects if o.name.startswith('pool')]:
        bpy.data.objects.remove(obj)
    if DRAFT:
        PREVIEW.mkdir(exist_ok=True)
        camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
        scene.collection.objects.link(camera)
        scene.camera = camera
        camera.data.lens = 40
        scene.render.resolution_x, scene.render.resolution_y = 1200, 675
        scene.view_settings.view_transform = 'AgX'
        scene.cycles.samples = 48
        scene.cycles.use_denoising = True
        panes.hide_render = False
        MATERIALS['glass'].node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 0.2
        lamps(2.0)
        sky('#dfeaf5', 0.85)
        sun(3.2, '#ffedd2', (9, 14, 11))
        for name, eye, target in (
            ('all', (7, 21, 26), (0, 0, 0.4)),
            ('dock', (4.5, 4.4, 1.2), (10.5, 0.5, 6)),
            ('lounge', (-7, 4.2, 9), (-12.6, 0.5, 4.2)),
        ):
            camera.location = at(*eye)
            camera.rotation_euler = (at(*target) - at(*eye)).to_track_quat('-Z', 'Y').to_euler()
            scene.render.filepath = str(PREVIEW / f'{name}.png')
            bpy.ops.render.render(write_still=True)

    for obj in (office, panes):
        for mat in obj.data.materials:
            node = mat.node_tree.nodes.get('bake')
            if node:
                mat.node_tree.nodes.remove(node)
    # The shapes come with a UV map of their own, which nothing uses. The page reads the first one, so
    # the light's has to be the only one.
    for obj in (office, *truck):
        layers = obj.data.uv_layers
        for name in [layer.name for layer in layers if layer.name != 'light']:
            layers.remove(layers[name])
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / 'office.glb'), export_format='GLB', export_yup=True, export_apply=True,
        export_cameras=False, export_lights=False, export_animations=False, export_extras=False,
    )
    compress(OUT / 'office.glb')


main()
