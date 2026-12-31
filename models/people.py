"""Models the people of the Office page as parts, each with its joint at its own origin.

  blender --background --python models/people.py -- [--draft]

The page puts the parts together, colours and moves them (src/office/people.ts), so that a crowd is
a few draw calls. A person looks along +z and is about 1.5 m tall. Writes src/office/assets/people.glb.
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from kit import MATERIALS, Group, at, compress, join, material, reset  # noqa: E402

OUT = HERE.parent / 'src' / 'office' / 'assets' / 'people.glb'
parts = []


def part(name):
    """Collects what the block builds into one part."""

    class Part(Group):
        def __enter__(self):
            return self

        def __exit__(self, *error):
            if not any(error):
                parts.append(join(self.parts, name))

    return Part()


def loft(g, rings, mat='white', sides=20, power=2.0):
    """A smooth body through rings (y, half width, half depth, z offset), with round ends."""
    bm = bmesh.new()
    rows = []
    for y, rx, rz, oz in rings:
        row = []
        for i in range(sides):
            a = i / sides * math.tau
            c, s = math.cos(a), math.sin(a)
            # A power above 2 squares the outline a little, as a body in clothes.
            x = math.copysign(abs(c) ** (2 / power), c) * rx
            z = math.copysign(abs(s) ** (2 / power), s) * rz + oz
            row.append(bm.verts.new(at(x, y, z)))
        rows.append(row)
    for low, high in zip(rows, rows[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            bm.faces.new((low[i], high[i], high[j], low[j]))
    bm.faces.new(rows[0])
    bm.faces.new(rows[-1][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = g.add(bm, mat)
    mod = obj.modifiers.new('round', 'SUBSURF')
    mod.levels = 1
    return obj


def limb(g, length, top, bottom):
    """Round at both ends, so that a bent joint shows no gap."""
    rings = []
    for i in range(5):
        a = math.pi / 2 * (1 - i / 4)
        rings.append((math.sin(a) * top, math.cos(a) * top + 0.0005, math.cos(a) * top + 0.0005, 0))
    rings.append((-length * 0.5, (top + bottom) / 2, (top + bottom) / 2, 0))
    for i in range(5):
        a = math.pi / 2 * i / 4
        rings.append((-length - math.sin(a) * bottom, math.cos(a) * bottom + 0.0005, math.cos(a) * bottom + 0.0005, 0))
    return loft(g, rings, sides=14)


def head_shape(y):
    """Half width and half depth of the head at a height: 0 is the neck, 0.4 the crown."""
    t = max(0.0, min(1.0, y / 0.4))
    r = math.sqrt(max(0, 1 - (2 * t - 1) ** 2)) ** 0.82
    return 0.198 * r * (1.03 - 0.1 * t), 0.188 * r


def shell(g, low, grow, cut, mat='white', back=0.0, top=0.012):
    """Hair as a layer over the head. `cut(angle)` is how far down it comes, from 0 in front to pi at the back."""
    bm = bmesh.new()
    sides, rows = 40, 12
    grid = []
    for j in range(rows + 1):
        row = []
        for i in range(sides):
            a = i / sides * math.tau
            facing = abs(math.atan2(math.sin(a - math.pi / 2), math.cos(a - math.pi / 2)))
            bottom = max(low, cut(facing))
            y = 0.4 - (0.4 - bottom) * (j / rows) ** 1.25 if j else 0.3995
            rx, rz = head_shape(y)
            swell = grow * min(1, 0.35 + j / 4)
            x, z = math.cos(a) * (rx + swell), math.sin(a) * (rz + swell)
            if z < 0:
                z -= back * math.sin(math.pi * min(1, j / rows)) * (facing / math.pi)
            row.append(bm.verts.new(at(x, y + (top if j < 3 else top * (1 - j / rows)), z)))
        grid.append(row)
    for a, b in zip(grid, grid[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(grid[0][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = g.add(bm, mat)
    mod = obj.modifiers.new('thick', 'SOLIDIFY')
    mod.thickness, mod.offset = 0.022, -1
    return obj


def step(value, low, high):
    t = max(0, min(1, (value - low) / (high - low)))
    return t * t * (3 - 2 * t)


reset()
for name, color, rough in (('white', '#ffffff', 0.75), ('dark', '#26272c', 0.35), ('metal', '#c8cbd1', 0.3), ('sole', '#ffffff', 0.7)):
    material(name, color, rough)

# ---- the head: its origin is the neck ----
with part('head') as g:
    rings = [(0.4 * (0.5 - 0.5 * math.cos(math.pi * i / 14)), *[max(0.004, r) for r in head_shape(0.4 * (0.5 - 0.5 * math.cos(math.pi * i / 14)))], 0) for i in range(15)]
    loft(g, rings, sides=28)
    for sx in (-1, 1):
        g.ball(sx * 0.196, 0.18, -0.005, 0.026, 0.042, 0.034, 'white', 2)
    g.ball(0, 0.165, 0.19, 0.021, 0.02, 0.024, 'white', 2)
    loft(g, [(-0.07, 0.056, 0.056, 0), (0.0, 0.054, 0.054, 0), (0.06, 0.06, 0.06, 0)], sides=14)

with part('eyes') as g:
    for sx in (-1, 1):
        g.ball(sx * 0.072, 0, 0.176, 0.0175, 0.025, 0.012, 'dark', 2)

with part('glints') as g:
    for sx in (-1, 1):
        g.ball(sx * 0.072 + 0.006, 0.009, 0.1875, 0.0052, 0.0062, 0.003, 'white', 1)

with part('brows') as g:
    for sx in (-1, 1):
        g.rod((sx * 0.05, 0.0, 0.181), (sx * 0.074, 0.007, 0.178), 0.0062, 'white', sides=8)
        g.rod((sx * 0.074, 0.007, 0.178), (sx * 0.098, 0.0, 0.168), 0.0062, 'white', 0.004, sides=8)

with part('smile') as g:
    points = [(math.sin(a) * 0.036, -math.cos(a) * 0.022 + 0.022, 0.181 - abs(a) * 0.006) for a in (-1.15, -0.75, -0.38, 0, 0.38, 0.75, 1.15)]
    for a, b in zip(points, points[1:]):
        g.rod(a, b, 0.0048, 'white', sides=8)
        g.ball(*b, 0.0048, 0.0048, 0.0048, 'white', 1)

# The mouth of whoever gets a slap.
with part('ouch') as g:
    g.ball(0, 0.004, 0.176, 0.021, 0.027, 0.012, 'white', 3)

# ---- hair ----
with part('hairShort') as g:
    shell(g, 0.1, 0.02, lambda f: 0.305 - 0.175 * step(f, 0.75, 1.5))
    g.ball(0.05, 0.4, 0.11, 0.115, 0.045, 0.07, 'white', 3)
    g.ball(-0.06, 0.405, 0.09, 0.1, 0.04, 0.07, 'white', 3)

with part('hairSide') as g:
    shell(g, 0.09, 0.022, lambda f: 0.29 - 0.17 * step(f, 0.85, 1.35))
    for i in range(6):
        t = i / 5
        g.ball(0.11 - t * 0.23, 0.37 + math.sin(t * 2.6) * 0.045, 0.13 - t * 0.02, 0.07, 0.042, 0.065, 'white', 3)

with part('hairBob') as g:
    shell(g, 0.03, 0.034, lambda f: 0.3 - 0.27 * step(f, 0.7, 1.05), back=0.03)
    g.ball(0.08, 0.325, 0.15, 0.1, 0.05, 0.05, 'white', 3)
    g.ball(-0.07, 0.335, 0.15, 0.09, 0.045, 0.05, 'white', 3)

with part('hairLong') as g:
    shell(g, 0.02, 0.03, lambda f: 0.31 - 0.29 * step(f, 0.75, 1.1), back=0.03)
    loft(g, [(-0.2, 0.1, 0.035, -0.175), (-0.1, 0.15, 0.06, -0.17), (0.05, 0.19, 0.08, -0.15), (0.2, 0.17, 0.08, -0.13)], sides=18, power=2.4)
    g.ball(0.06, 0.345, 0.14, 0.12, 0.045, 0.06, 'white', 3)

with part('hairBun') as g:
    shell(g, 0.09, 0.018, lambda f: 0.32 - 0.2 * step(f, 0.8, 1.5))
    g.ball(0, 0.44, -0.07, 0.085, 0.08, 0.085, 'white', 3)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.058, minor_radius=0.016, location=at(0, 0.385, -0.06), rotation=(-0.25, 0, 0))
    ring = bpy.context.active_object
    ring.data.materials.append(MATERIALS['dark'])
    ring.data.shade_smooth()
    g.parts.append(ring)

with part('hairCurly') as g:
    shell(g, 0.12, 0.02, lambda f: 0.31 - 0.17 * step(f, 0.8, 1.4))
    for i in range(46):
        t = (i + 0.5) / 46
        y, a = 0.44 - t * 0.27, i * 2.39996
        f = abs(math.atan2(math.sin(a - math.pi / 2), math.cos(a - math.pi / 2)))
        if y < 0.315 - 0.17 * step(f, 0.8, 1.4):
            continue
        rx, rz = head_shape(min(0.385, y))
        g.ball(math.cos(a) * (rx + 0.022), y, math.sin(a) * (rz + 0.022), 0.056, 0.054, 0.056, 'white', 2)

with part('hairPony') as g:
    shell(g, 0.1, 0.018, lambda f: 0.315 - 0.19 * step(f, 0.8, 1.5))
    loft(g, [(-0.02, 0.014, 0.014, -0.29), (0.06, 0.05, 0.045, -0.3), (0.17, 0.062, 0.055, -0.29), (0.27, 0.045, 0.045, -0.25), (0.31, 0.02, 0.02, -0.2)], sides=14)
    g.ball(0.05, 0.36, 0.13, 0.12, 0.04, 0.06, 'white', 3)

with part('beard') as g:
    bm = bmesh.new()
    rows = []
    for j in range(7):
        y = 0.004 + j * 0.022
        row = []
        for i in range(17):
            a = math.pi * (0.0 + i / 16)
            rx, rz = head_shape(y)
            lift = 0.02 * (0.4 + math.sin(a) * 0.6) * (1 - (j / 6) ** 3 * 0.8)
            dip = 0.045 * step(j, 3, 6) * step(math.sin(a), 0.85, 1.0)
            row.append(bm.verts.new(at(math.cos(a) * (rx + lift), y - dip, math.sin(a) * (rz + lift))))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for i in range(16):
            bm.faces.new((a[i], b[i], b[i + 1], a[i + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = g.add(bm, 'white')
    mod = obj.modifiers.new('thick', 'SOLIDIFY')
    mod.thickness = 0.02
    mod.offset = 0
    obj.modifiers.new('round', 'SUBSURF').levels = 1

# ---- what they wear on the head ----
with part('glasses') as g:
    for sx in (-1, 1):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.046, minor_radius=0.0055, major_segments=28, minor_segments=8, location=at(sx * 0.073, 0, 0.199), rotation=(math.pi / 2, 0, sx * 0.18))
        ring = bpy.context.active_object
        ring.data.materials.append(MATERIALS['dark'])
        ring.data.shade_smooth()
        g.parts.append(ring)
        g.rod((sx * 0.118, 0.01, 0.185), (sx * 0.203, 0.012, 0.0), 0.0052, 'dark', sides=8)
    g.rod((-0.028, 0.006, 0.206), (0.028, 0.006, 0.206), 0.0052, 'dark', sides=8)

with part('headphones') as g:
    steps = 16
    band = [(math.cos(a) * 0.232, 0.185 + math.sin(a) * 0.262, -0.01) for a in (math.pi * i / steps for i in range(steps + 1))]
    for a, b in zip(band, band[1:]):
        g.rod(a, b, 0.0135, 'white', sides=10)
        g.ball(*b, 0.0135, 0.0135, 0.0135, 'white', 1)
    for sx in (-1, 1):
        g.rod((sx * 0.198, 0.18, -0.01), (sx * 0.252, 0.18, -0.01), 0.062, 'white', 0.054, sides=24)
        g.rod((sx * 0.188, 0.18, -0.01), (sx * 0.205, 0.18, -0.01), 0.056, 'dark', sides=24)

with part('cap') as g:
    shell(g, 0.27, 0.034, lambda f: 0.285)
    g.box(0, 0.268, 0.245, 0.22, 0.014, 0.17, 'white', 0.006, tilt=0.12)
    g.ball(0, 0.43, 0, 0.018, 0.012, 0.018, 'white', 2)

with part('helmet') as g:
    shell(g, 0.25, 0.042, lambda f: 0.265, top=0.03)
    g.lathe(0, 0.255, 0.012, [(0.2, 0), (0.262, 0.0), (0.262, 0.014), (0.2, 0.02)], 'white', 40)
    g.box(0, 0.30, 0.0, 0.05, 0.155, 0.40, 'white', 0.024, segments=3)

# ---- the body: the hips' origin is between the legs' joints ----
with part('hips') as g:
    loft(g, [(-0.07, 0.07, 0.075, 0), (-0.05, 0.125, 0.105, 0), (0.0, 0.145, 0.115, 0), (0.07, 0.14, 0.11, 0), (0.1, 0.12, 0.09, 0)], power=2.4)

with part('torso') as g:
    # Its origin is the waist; the neck is at 0.4.
    loft(g, [(-0.045, 0.125, 0.1, 0), (-0.03, 0.146, 0.118, 0), (0.06, 0.15, 0.122, 0.004), (0.18, 0.158, 0.122, 0.004), (0.28, 0.165, 0.112, 0), (0.345, 0.14, 0.092, -0.004), (0.385, 0.075, 0.066, -0.004), (0.4, 0.05, 0.05, -0.004)], power=2.5)

with part('collar') as g:
    g.lathe(0, 0.375, -0.002, [(0.062, 0), (0.078, 0.0), (0.072, 0.034), (0.058, 0.036)], 'white', 28)

with part('vest') as g:
    obj = loft(g, [(-0.05, 0.136, 0.112, 0), (-0.02, 0.158, 0.13, 0), (0.06, 0.163, 0.135, 0.004), (0.18, 0.17, 0.134, 0.004), (0.28, 0.17, 0.122, 0), (0.34, 0.128, 0.1, -0.004), (0.37, 0.09, 0.08, -0.004)], power=2.5)

with part('stripes') as g:
    for y, rx, rz in ((0.05, 0.1655, 0.1375), (0.17, 0.172, 0.137)):
        loft(g, [(y, rx * 0.98, rz * 0.98, 0.004), (y + 0.004, rx, rz, 0.004), (y + 0.026, rx, rz, 0.004), (y + 0.03, rx * 0.98, rz * 0.98, 0.004)], power=2.5)

with part('apron') as g:
    g.box(0, -0.1, 0.13, 0.23, 0.38, 0.012, 'white', 0.006, tilt=0.0, segments=2)
    g.box(0, 0.02, 0.139, 0.13, 0.085, 0.01, 'white', 0.005)
    g.rod((-0.09, 0.27, 0.128), (-0.055, 0.385, 0.05), 0.007, 'white', sides=8)
    g.rod((0.09, 0.27, 0.128), (0.055, 0.385, 0.05), 0.007, 'white', sides=8)

with part('tie') as g:
    g.box(0, 0.33, 0.106, 0.034, 0.032, 0.024, 'white', 0.008, tilt=0.35)
    g.box(0, 0.12, 0.124, 0.046, 0.21, 0.012, 'white', 0.006, tilt=0.03)

with part('badge') as g:
    g.rod((-0.055, 0.385, 0.05), (0.0, 0.2, 0.131), 0.0045, 'dark', sides=6)
    g.rod((0.055, 0.385, 0.05), (0.0, 0.2, 0.131), 0.0045, 'dark', sides=6)
    g.box(0, 0.125, 0.133, 0.058, 0.076, 0.007, 'white', 0.003)

# ---- arms and legs hang down from their joint ----
with part('upperArm') as g:
    limb(g, 0.19, 0.058, 0.047)
with part('foreArm') as g:
    limb(g, 0.16, 0.0475, 0.038)
with part('hand') as g:
    g.ball(0, -0.036, 0.004, 0.036, 0.05, 0.042, 'white', 3)
    g.ball(0.0, -0.022, 0.04, 0.0165, 0.03, 0.0165, 'white', 2)
with part('thigh') as g:
    limb(g, 0.265, 0.082, 0.064)
with part('shin') as g:
    limb(g, 0.255, 0.064, 0.05)
with part('shoe') as g:
    loft(g, [(-0.083, 0.05, 0.1, 0.045), (-0.075, 0.056, 0.108, 0.045), (-0.05, 0.057, 0.106, 0.043), (-0.02, 0.05, 0.075, 0.018), (0.02, 0.047, 0.05, 0.0), (0.03, 0.03, 0.03, 0)], sides=18, power=2.3)
with part('sole') as g:
    loft(g, [(-0.1, 0.055, 0.108, 0.045), (-0.095, 0.0585, 0.113, 0.045), (-0.078, 0.0585, 0.113, 0.045), (-0.074, 0.054, 0.106, 0.045)], sides=18, power=2.3)

# ---- what they hold ----
with part('folder') as g:
    g.box(0, -0.12, 0, 0.3, 0.24, 0.022, 'white', 0.008)
    g.box(-0.085, 0.115, -0.003, 0.11, 0.028, 0.012, 'white', 0.005)
with part('paper') as g:
    g.box(0.01, -0.105, 0.0, 0.27, 0.226, 0.014, 'sole', 0.002)
with part('mug') as g:
    g.lathe(0, -0.05, 0, [(0.034, 0), (0.04, 0.01), (0.04, 0.095), (0.034, 0.095), (0.031, 0.02)], 'white', 20)
    g.box(0.052, -0.025, 0, 0.024, 0.05, 0.013, 'white', 0.006)
with part('tablet') as g:
    g.box(0, -0.13, 0, 0.2, 0.26, 0.014, 'dark', 0.006)
    g.box(0, -0.115, 0.0075, 0.175, 0.23, 0.002, 'white', 0)
with part('crate') as g:
    g.box(0, 0, 0, 0.44, 0.34, 0.44, 'white', 0.018, segments=3)
with part('tape') as g:
    g.box(0, -0.002, 0, 0.075, 0.345, 0.446, 'white', 0.018, segments=3)

# Held before the body, its head on the floor.
with part('broom') as g:
    g.rod((0, -0.7, 0.235), (0, 0.32, -0.1), 0.0125, 'white', sides=12)
with part('bristles') as g:
    g.box(0, -0.72, 0.245, 0.4, 0.045, 0.06, 'white', 0.012)
    g.box(0, -0.775, 0.245, 0.38, 0.06, 0.045, 'dark', 0.01)

print('people triangles', {p.name: sum(len(f.vertices) - 2 for f in p.data.polygons) for p in parts})
OUT.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(OUT), export_format='GLB', export_yup=True, export_apply=True, export_animations=False)
compress(OUT, simplify=0.3)
