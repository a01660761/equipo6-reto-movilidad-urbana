# I used Claude Sonnet 5.5 (Anthropic) for assistance and guidance in writing this code.
# Claude helped with ideas, suggestions on how to implement the features, and drafts of the
# code, which I then reviewed, ran and tested myself (type check and browser tests) before
# adding it to the project.

import numpy
import sys
import os

# Simplifies the voxel (8-bit) models of the cars:
#   1. the two triangles of every square face are joined again in a rectangle
#   2. the faces hidden between two touching blocks are removed
#      (same place, opposite normal)
#   3. the neighbour rectangles with the same material and the same normal
#      are merged in bigger rectangles (greedy meshing)
# Usage: python simplify_obj.py input.obj output.obj

UNIT = 0.1875  # all the coordinates of the models are a multiple of this size


def read_obj(path):
    vertices = []
    normals = []
    triangles = []  # (material, [3 vertex indices], normal index)
    header = []
    mtllib = None
    material = None
    for line in open(path, encoding = "utf-8"):
        words = line.split()
        if not words:
            continue
        if words[0] == "#":
            header.append(line.rstrip("\n"))
        elif words[0] == "mtllib":
            mtllib = words[1]
        elif words[0] == "v":
            vertices.append([float(words[1]), float(words[2]), float(words[3])])
        elif words[0] == "vn":
            normals.append([float(words[1]), float(words[2]), float(words[3])])
        elif words[0] == "usemtl":
            material = words[1]
        elif words[0] == "f":
            corners = [word.split("/") for word in words[1:]]
            if len(corners) != 3:
                raise ValueError("Only triangles are supported")
            triangles.append((material, [int(c[0]) - 1 for c in corners], int(corners[0][2]) - 1))
    return numpy.asarray(vertices), numpy.asarray(normals), triangles, header, mtllib


def to_units(value):
    units = value / UNIT
    if abs(units - round(units)) > 1e-6:
        raise ValueError("Coordinate out of the grid: " + str(value))
    return int(round(units))


def triangles_to_cells(vertices, normals, triangles):
    # Every triangle covers half of a rectangle. Two triangles with the same
    # material, normal and bounding box form that rectangle.
    groups = {}
    for material, indices, normal_index in triangles:
        normal = normals[normal_index]
        axis = int(numpy.argmax(numpy.abs(normal)))
        sign = 1 if normal[axis] > 0 else -1
        points = vertices[indices]
        plane = to_units(points[0][axis])
        u_axis = (axis + 1) % 3
        v_axis = (axis + 2) % 3
        u_values = [to_units(p[u_axis]) for p in points]
        v_values = [to_units(p[v_axis]) for p in points]
        key = (material, axis, sign, plane, min(u_values), max(u_values), min(v_values), max(v_values))
        groups[key] = groups.get(key, 0) + 1

    # The unit cells of every plane: cells[(axis, sign, plane)][(u, v)] = material
    cells = {}
    duplicated = 0
    for key, count in groups.items():
        material, axis, sign, plane, u0, u1, v0, v1 = key
        if count != 2:
            raise ValueError("A rectangle without its two triangles: " + str(key))
        plane_cells = cells.setdefault((axis, sign, plane), {})
        for u in range(u0, u1):
            for v in range(v0, v1):
                if (u, v) in plane_cells:
                    duplicated += 1
                plane_cells[(u, v)] = material
    return cells, duplicated


def remove_hidden(cells):
    # A face with another one at the same place and the opposite normal is
    # between two touching blocks, so it can not be seen from the outside
    removed = 0
    for (axis, sign, plane) in list(cells.keys()):
        if sign != 1:
            continue
        positive = cells[(axis, 1, plane)]
        negative = cells.get((axis, -1, plane), {})
        for cell in list(positive.keys()):
            if cell in negative:
                del positive[cell]
                del negative[cell]
                removed += 2
    return removed


def greedy_rectangles(plane_cells):
    # Rectangles that cover the cells of every material
    rectangles = []
    for material in sorted(set(plane_cells.values())):
        pending = set(cell for cell, name in plane_cells.items() if name == material)
        while pending:
            u, v = min(pending, key = lambda cell: (cell[1], cell[0]))
            width = 1
            while (u + width, v) in pending:
                width += 1
            height = 1
            while all((u + i, v + height) in pending for i in range(width)):
                height += 1
            for i in range(width):
                for j in range(height):
                    pending.remove((u + i, v + j))
            rectangles.append((material, u, u + width, v, v + height))
    return rectangles


def corner(axis, plane, u, v):
    point = [0.0, 0.0, 0.0]
    point[axis] = plane * UNIT
    point[(axis + 1) % 3] = u * UNIT
    point[(axis + 2) % 3] = v * UNIT
    return tuple(point)


def write_obj(path, name, mtllib, normals, cells):
    vertex_index = {}
    vertex_list = []
    faces = {}  # material -> list of (indices, normal index)

    def vertex(point):
        key = tuple(round(value, 6) for value in point)
        if key not in vertex_index:
            vertex_index[key] = len(vertex_list) + 1
            vertex_list.append(key)
        return vertex_index[key]

    for (axis, sign, plane) in sorted(cells.keys()):
        normal = [0.0, 0.0, 0.0]
        normal[axis] = float(sign)
        normal_number = 1 + next(i for i, n in enumerate(normals) if list(n) == normal)
        for material, u0, u1, v0, v1 in greedy_rectangles(cells[(axis, sign, plane)]):
            a = vertex(corner(axis, plane, u0, v0))
            b = vertex(corner(axis, plane, u1, v0))
            c = vertex(corner(axis, plane, u1, v1))
            d = vertex(corner(axis, plane, u0, v1))
            # Counter clockwise when seen from the side of the normal
            ring = [a, b, c, d] if sign == 1 else [a, d, c, b]
            faces.setdefault(material, []).append(([ring[0], ring[1], ring[2]], normal_number))
            faces[material].append(([ring[0], ring[2], ring[3]], normal_number))

    with open(path, "w", encoding = "utf-8", newline = "\n") as out:
        out.write("# " + name + " (simplified: coplanar faces merged, hidden faces removed)\n")
        out.write("mtllib " + mtllib + "\n")
        for normal in normals:
            out.write("vn %g %g %g\n" % tuple(normal))
        out.write("vt 0 0\n")
        for point in vertex_list:
            out.write("v %g %g %g\n" % point)
        for material in sorted(faces.keys()):
            out.write("usemtl " + material + "\n")
            for indices, normal_number in faces[material]:
                out.write("f " + " ".join("%d/1/%d" % (i, normal_number) for i in indices) + "\n")
    return sum(len(f) for f in faces.values())


def main():
    source = sys.argv[1]
    target = sys.argv[2]
    vertices, normals, triangles, header, mtllib = read_obj(source)
    cells, duplicated = triangles_to_cells(vertices, normals, triangles)
    removed = remove_hidden(cells)
    count = write_obj(target, os.path.basename(target), mtllib, normals, cells)
    print(os.path.basename(source), ":", len(triangles), "->", count, "triangles",
          "| hidden cells removed:", removed, "| duplicated cells:", duplicated)


if __name__ == "__main__":
    main();
