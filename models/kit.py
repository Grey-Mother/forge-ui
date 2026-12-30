"""Shapes and materials for the Office page's models. Plan coordinates: x to the right, z towards
the viewer, y up, in metres, as three.js has them; Blender's own z is up."""
import math
import random
import subprocess

import bmesh
import bpy
from mathutils import Matrix, Vector

MATERIALS = {}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATERIALS.clear()


def linear(hex_color):
    channels = [int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels] + [1]


def material(name, color, rough=0.8, metal=0.0, glow=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = linear(color)
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = metal
    if glow:
        shader.inputs['Emission Color'].default_value = linear(color)
        shader.inputs['Emission Strength'].default_value = glow
    MATERIALS[name] = mat
    return mat


def at(x, y, z):
    return Vector((x, -z, y))


class Group:
    """What is built at one place and turned as a whole."""

    def __init__(self, x=0, z=0, yaw=0, y=0):
        self.matrix = Matrix.Translation(at(x, y, z)) @ Matrix.Rotation(yaw, 4, 'Z')
        self.parts = []

    def add(self, bm, mat, smooth=True, name='part'):
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        mesh.materials.append(MATERIALS[mat])
        mesh.shade_smooth() if smooth else mesh.shade_flat()
        obj.matrix_world = self.matrix
        self.parts.append(obj)
        return obj

    def box(self, x, y, z, w, h, d, mat, bevel=0.02, yaw=0, tilt=0, roll=0, segments=2):
        """A box standing at height y, its middle at x and z."""
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
        bevel = min(bevel, w / 2.05, h / 2.05, d / 2.05)
        if bevel > 0:
            bmesh.ops.bevel(
                bm, geom=bm.edges[:], offset=bevel, segments=segments, profile=0.5, affect='EDGES'
            )
        turn = Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(tilt, 4, 'X') @ Matrix.Rotation(roll, 4, 'Y')
        bmesh.ops.transform(bm, matrix=Matrix.Translation(at(x, y + h / 2, z)) @ turn, verts=bm.verts)
        obj = self.add(bm, mat, smooth=bevel > 0)
        if bevel > 0:
            weighted(obj)
        return obj

    def rod(self, start, end, radius, mat, end_radius=None, sides=12):
        a, b = at(*start), at(*end)
        bm = bmesh.new()
        top = radius if end_radius is None else end_radius
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=sides, radius1=radius, radius2=top, depth=(b - a).length
        )
        turn = (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ turn, verts=bm.verts)
        return weighted(self.add(bm, mat))

    def lathe(self, x, y, z, profile, mat, sides=24, scale=(1, 1)):
        """A round thing: its profile as (radius, height) from the bottom up."""
        bm = bmesh.new()
        rings = []
        for radius, height in profile:
            ring = []
            for i in range(sides):
                turn = i / sides * math.tau
                ring.append(
                    bm.verts.new(
                        at(x + math.cos(turn) * radius * scale[0], y + height, z + math.sin(turn) * radius * scale[1])
                    )
                )
            rings.append(ring)
        for low, high in zip(rings, rings[1:]):
            for i in range(sides):
                j = (i + 1) % sides
                bm.faces.new((low[i], high[i], high[j], low[j]))
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1][::-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return weighted(self.add(bm, mat))

    def ball(self, x, y, z, rx, ry, rz, mat, detail=3, bumps=0.0, seed=0):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1)
        rng = random.Random(seed)
        if bumps:
            for v in bm.verts:
                v.co *= 1 + rng.uniform(-bumps, bumps)
        bmesh.ops.transform(
            bm, matrix=Matrix.Translation(at(x, y, z)) @ Matrix.Diagonal((rx, rz, ry, 1)), verts=bm.verts
        )
        return self.add(bm, mat, smooth=not bumps)

    def leaf(self, x, y, z, length, width, turn, rise, mat, bend=0.5):
        """A leaf that grows from a point, rises and bends over."""
        bm = bmesh.new()
        steps = 6
        rows = []
        for i in range(steps + 1):
            t = i / steps
            half = width / 2 * math.sin(math.pi * min(1, t * 0.92 + 0.06)) ** 0.8
            along = length * t
            angle = rise - bend * t * t
            out, up = along * math.cos(angle), along * math.sin(angle)
            row = []
            for side in (-1, 0, 1):
                px = x + math.cos(turn) * out - math.sin(turn) * half * side
                pz = z + math.sin(turn) * out + math.cos(turn) * half * side
                row.append(bm.verts.new(at(px, y + up + abs(side) * half * 0.35, pz)))
            rows.append(row)
        for a, b in zip(rows, rows[1:]):
            for i in range(2):
                bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
        obj = self.add(bm, mat)
        solid = obj.modifiers.new('thick', 'SOLIDIFY')
        solid.thickness = 0.006
        return obj


def weighted(obj):
    """Flat faces stay flat and only the rounded edges shade round."""
    mod = obj.modifiers.new('normals', 'WEIGHTED_NORMAL')
    mod.keep_sharp = False
    mod.weight = 100
    obj.data.set_sharp_from_angle(angle=math.radians(50))
    mod.keep_sharp = True
    return obj


def join(objects, name):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    # Applies the modifiers of all of them at once; one by one takes minutes.
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return joined


def overlaps(obj, near=0.0025):
    """Where two colours lie so close, facing the same way, that a graphics card can't tell which is on
    top. Leaves cross each other anyway."""
    from mathutils.bvhtree import BVHTree

    mesh = obj.data
    names = [m.name for m in mesh.materials]
    mesh.calc_loop_triangles()
    points = [obj.matrix_world @ v.co for v in mesh.vertices]
    faces = [tuple(t.vertices) for t in mesh.loop_triangles]
    mats = [names[t.material_index] for t in mesh.loop_triangles]
    tree = BVHTree.FromPolygons(points, faces)
    rng = random.Random(1)
    found = {}
    for face, mat in zip(faces, mats):
        a, b, c = (points[i] for i in face)
        normal = (b - a).cross(c - a)
        area = normal.length / 2
        if area < 2e-5 or mat.startswith('leaf'):
            continue
        normal.normalize()
        for _ in range(min(6, 1 + int(area * 60))):
            r, s = sorted((rng.random(), rng.random()))
            p = a * r + b * (s - r) + c * (1 - s)
            for hit, way, other, far in tree.find_nearest_range(p, near):
                is_over = abs((hit - p).dot(normal)) >= far * 0.98 - 1e-7
                if mats[other] == mat or mats[other].startswith('leaf') or way.dot(normal) < 0.98 or not is_over:
                    continue
                # Only what can be seen: nothing right in front of it.
                if tree.ray_cast(p + normal * 0.004, normal, 0.05)[0] is None:
                    spot = (round(p.x, 2), round(p.z, 3), round(-p.y, 2))
                    found.setdefault(tuple(sorted((mat, mats[other]))), []).append(spot)
    return found


def compress(path, simplify=None):
    """Packs a .glb to a fifth of its size. three.js unpacks it with its meshopt decoder. `simplify`
    first leaves out triangles, down to that share, where nobody sees the difference."""
    tool = ['npx', '-y', '@gltf-transform/cli@4']
    file = str(path)
    if simplify:
        subprocess.run([*tool, 'weld', file, file], check=True)
        subprocess.run([*tool, 'simplify', file, file, '--ratio', str(simplify), '--error', '0.004'], check=True)
    subprocess.run(
        [*tool, 'meshopt', file, file, '--quantize-texcoord', '16', '--quantize-position', '16'],
        check=True,
    )
