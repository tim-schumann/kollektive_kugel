"""Builds net.js (the "Abwicklung") from geodesic_sphere_net.dxf.

    python3 tools/build_net.py            (needs numpy)

The DXF holds the 180 fillings as closed 3-point polylines, in mm, seen from
outside the sphere. Each filling is grown back into its frame (every edge moved
15 mm outwards). Frames that share an edge exactly are the hinges of the net:
they form a tree through all 180 panels. That tree is matched to the panels of
geodesic.js; of the 60 rotations of the icosahedron that fit, the one with the
north pole (groups 1-5) at the central five-group star and group 1 pointing up
is used. The script then unfolds the sphere along the tree, the same way the
web page does, and checks that the result lands exactly on the drawing.
"""

import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DXF = ROOT / 'geodesic_sphere_net.dxf'
OUT = ROOT / 'net.js'
RADIUS_MM = 600
INSET_MM = 15
CORNER_SUBFACES = {1, 5, 9}


# --- geodesic.js, ported (same order of panels and corners) -----------------

def icosahedron():
    lat = math.atan(0.5)
    r, h = math.cos(lat), math.sin(lat)
    v = [np.array([0.0, 1.0, 0.0])]
    for k in range(5):
        a = k * 2 * math.pi / 5
        v.append(np.array([r * math.cos(a), h, r * math.sin(a)]))
    for k in range(5):
        a = (k + 0.5) * 2 * math.pi / 5
        v.append(np.array([r * math.cos(a), -h, r * math.sin(a)]))
    v.append(np.array([0.0, -1.0, 0.0]))
    U = lambda k: 1 + k % 5
    L = lambda k: 6 + k % 5
    faces = [[0, U(k), U(k + 1)] for k in range(5)]
    faces += [[L(k), U(k + 1), U(k)] for k in range(5)]
    faces += [[U(k + 1), L(k), L(k + 1)] for k in range(5)]
    faces += [[11, L(k + 1), L(k)] for k in range(5)]
    for f in faces:
        a, b, c = (v[i] for i in f)
        if np.cross(b - a, c - a).dot(a + b + c) < 0:
            f[1], f[2] = f[2], f[1]
    return v, faces


def build_tiles():
    v, faces = icosahedron()
    tiles = []
    for fi, f in enumerate(faces):
        A, B, C = (v[i] for i in f)

        def P(i, j):
            p = A + (B - A) * i / 3 + (C - A) * j / 3
            return p / np.linalg.norm(p)

        tris = []
        for row in range(3):
            for j in range(row + 1):
                i = row - j
                tris.append([P(i, j), P(i + 1, j), P(i, j + 1)])
                if j < row:
                    tris.append([P(i, j), P(i, j + 1), P(i - 1, j + 1)])
        for ti, tri in enumerate(tris):
            sub = ti + 1
            typ = 2 if sub in CORNER_SUBFACES else 1
            if np.cross(tri[1] - tri[0], tri[2] - tri[0]).dot(sum(tri)) < 0:
                tri[1], tri[2] = tri[2], tri[1]
            tiles.append({'type': typ, 'group': fi + 1, 'field': sub, 'v': tri})
    return tiles


# --- DXF -----------------------------------------------------------------------

def read_triangles(path):
    lines = path.read_text(encoding='latin-1').splitlines()
    polys, cur, vert = [], None, None
    for i in range(0, len(lines) - 1, 2):
        code, val = lines[i].strip(), lines[i + 1].strip()
        if code == '0':
            if vert is not None and cur is not None:
                cur.append(vert[:2])
            vert = None
            if val == 'POLYLINE':
                cur = []
                polys.append(cur)
            elif val == 'VERTEX':
                vert = [0.0, 0.0, 0.0]
            elif val == 'SEQEND':
                cur = None
        elif vert is not None and code in ('10', '20', '30'):
            vert[('10', '20', '30').index(code)] = float(val)
    tris = [[np.array(p) for p in poly] for poly in polys]
    if len(tris) != 180 or any(len(t) != 3 for t in tris):
        sys.exit(f'Expected 180 triangles in {path.name}, found {len(tris)}.')
    return tris


def dist(a, b):
    return float(np.linalg.norm(a - b))


def grow(tri, d):
    """Moves every edge outwards by d: scale about the incentre."""
    A, B, C = tri
    a, b, c = dist(B, C), dist(C, A), dist(A, B)
    s = (a + b + c) / 2
    centre = (a * A + b * B + c * C) / (2 * s)
    r = math.sqrt(s * (s - a) * (s - b) * (s - c)) / s
    return [centre + (p - centre) * (r + d) / r for p in tri]


def ccw(tri):
    (x0, y0), (x1, y1), (x2, y2) = tri
    return (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0) > 0


# --- Matching -------------------------------------------------------------------

def main():
    tiles = build_tiles()
    frames = [grow(t, INSET_MM) for t in read_triangles(DXF)]
    frames = [f if ccw(f) else [f[0], f[2], f[1]] for f in frames]   # seen from outside = counter-clockwise
    net_type = [2 if min(dist(f[k], f[(k + 1) % 3]) for k in range(3)) < 220 else 1 for f in frames]

    # Hinges: frame edges that coincide (within 0.5 mm), running opposite ways.
    hinges = []
    for i in range(180):
        for j in range(i + 1, 180):
            for k in range(3):
                for m in range(3):
                    if max(dist(frames[i][k], frames[j][(m + 1) % 3]),
                           dist(frames[i][(k + 1) % 3], frames[j][m])) < 0.5:
                        hinges.append((i, k, j, m))
    if len(hinges) != 179:
        sys.exit(f'Expected 179 hinges (a tree through 180 panels), found {len(hinges)}.')
    links = {i: [] for i in range(180)}
    for i, k, j, m in hinges:
        links[i].append((k, j, m))
        links[j].append((m, i, k))

    key = lambda p: tuple(np.round(p, 5))
    edge_of = {}
    for t, tile in enumerate(tiles):
        for k in range(3):
            edge_of[(key(tile['v'][k]), key(tile['v'][(k + 1) % 3]))] = (t, k)

    def across(t, k):
        v = tiles[t]['v']
        return edge_of[(key(v[(k + 1) % 3]), key(v[k]))]

    # Net panel i -> (tile, r): net corner k is tile corner (k + r) % 3.
    def propagate(tile, r):
        mapping, stack = {0: (tile, r)}, [0]
        while stack:
            i = stack.pop()
            t, r = mapping[i]
            for k, j, m in links[i]:
                tj, kj = across(t, (k + r) % 3)
                expected = (tj, (kj - m) % 3)
                if j in mapping:
                    if mapping[j] != expected:
                        return None
                else:
                    mapping[j] = expected
                    stack.append(j)
        return mapping

    solutions = []
    for t in range(180):
        for r in range(3):
            mapping = propagate(t, r)
            if (mapping and len(mapping) == 180
                    and len({x[0] for x in mapping.values()}) == 180
                    and all(tiles[mapping[i][0]]['type'] == net_type[i] for i in range(180))):
                solutions.append(mapping)
    print(f'{len(solutions)} ways to lay the sphere onto the drawing (60 = all rotations)')
    if not solutions:
        sys.exit('The drawing does not match the sphere.')

    def centre_of(mapping, pick):
        pts = [np.mean(frames[i], axis=0) for i, (t, _) in mapping.items() if pick(tiles[t])]
        return np.mean(pts, axis=0)

    # North pole at the five-group star closest to the middle of the drawing, group 1 up.
    def score(mapping):
        pole = centre_of(mapping, lambda t: t['group'] <= 5 and t['field'] == 1)
        up = centre_of(mapping, lambda t: t['group'] == 1) - pole
        middle = np.mean([p for f in frames for p in f], axis=0)
        return round(dist(pole, middle) / 50), abs(math.atan2(up[0], up[1]))

    mapping = min(solutions, key=score)

    net = [None] * 180
    for i, (t, r) in mapping.items():
        corners = [None] * 3
        for k in range(3):
            corners[(k + r) % 3] = frames[i][k]
        net[t] = corners

    # Tree with the root in its middle: fewest hinges to the farthest panel.
    adjacent = {t: [] for t in range(180)}
    for i, _, j, _ in hinges:
        adjacent[mapping[i][0]].append(mapping[j][0])
        adjacent[mapping[j][0]].append(mapping[i][0])

    def depths(root):
        d, queue = {root: 0}, [root]
        for x in queue:
            for y in adjacent[x]:
                if y not in d:
                    d[y] = d[x] + 1
                    queue.append(y)
        return d

    root = min(range(180), key=lambda r: max(depths(r).values()))
    d = depths(root)
    parent = [-1 if t == root else next(p for p in adjacent[t] if d[p] == d[t] - 1) for t in range(180)]

    check_unfolding(tiles, net, parent, root)

    lo = np.min([p for f in net for p in f], axis=0)
    hi = np.max([p for f in net for p in f], axis=0)
    data = {
        'root': root,
        'parent': parent,
        'corners': [[[round(float(x), 2) for x in p] for p in f] for f in net],
    }
    rt = tiles[root]
    OUT.write_text(
        '// net.js: the "Abwicklung", generated by tools/build_net.py from geodesic_sphere_net.dxf.\n'
        '// Do not edit by hand; change the drawing and run the script again.\n'
        '//\n'
        '// Per panel, in the order of buildTiles() in geodesic.js:\n'
        '//   corners: the frame corners in the drawing (mm, seen from outside), in the\n'
        '//            same order as the panel\'s vertices on the sphere\n'
        '//   parent:  the panel it hangs on in the net (they share an edge), -1 for the root\n'
        f'// Root: Typ {rt["type"]} - Gruppe {rt["group"]} - Feld {rt["field"]}. '
        f'Drawing: {hi[0] - lo[0]:.0f} x {hi[1] - lo[1]:.0f} mm.\n\n'
        f'export const NET = {json.dumps(data, separators=(",", ":"))};\n'
    )
    print(f'Wrote {OUT.relative_to(ROOT)} (root: Typ {rt["type"]} - Gruppe {rt["group"]} - Feld {rt["field"]}, '
          f'{max(d.values())} hinges deep)')


def rotation(axis, angle):
    a = axis / np.linalg.norm(axis)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + math.sin(angle) * K + (1 - math.cos(angle)) * K @ K


def check_unfolding(tiles, net, parent, root):
    """Unfolds the sphere along the tree (as viewer.js does) and compares with the drawing."""
    normal = lambda v: np.cross(v[1] - v[0], v[2] - v[0]) / np.linalg.norm(np.cross(v[1] - v[0], v[2] - v[0]))
    order, queue = [], [root]
    children = {t: [c for c in range(180) if parent[c] == t] for t in range(180)}
    while queue:
        t = queue.pop(0)
        order.append(t)
        queue += children[t]
    M = {root: (np.eye(3), np.zeros(3))}
    for t in order[1:]:
        p = parent[t]
        shared = [v for v in tiles[t]['v'] if any(dist(v, w) < 1e-9 for w in tiles[p]['v'])]
        a = shared[1] - shared[0]
        nc, np_ = normal(tiles[t]['v']), normal(tiles[p]['v'])
        angle = math.atan2(np.cross(nc, np_).dot(a / np.linalg.norm(a)), nc.dot(np_))
        R = rotation(a, angle)
        hinge = (R, shared[0] - R @ shared[0])
        PR, Pt = M[p]
        M[t] = (PR @ hinge[0], PR @ hinge[1] + Pt)
    # Place the root onto the drawing, then compare every corner.
    v = [x * RADIUS_MM for x in tiles[root]['v']]
    n = [np.append(x, 0.0) for x in net[root]]
    e1 = (v[1] - v[0]) / np.linalg.norm(v[1] - v[0])
    f1 = (n[1] - n[0]) / np.linalg.norm(n[1] - n[0])
    nv = normal(v)
    B1 = np.column_stack([e1, np.cross(nv, e1), nv])
    B2 = np.column_stack([f1, np.cross([0, 0, 1], f1), [0, 0, 1]])
    G = B2 @ B1.T
    worst = 0.0
    for t in range(180):
        R, s = M[t]
        for k in range(3):
            p = G @ (R @ tiles[t]['v'][k] * RADIUS_MM + s * RADIUS_MM - v[0]) + n[0]
            worst = max(worst, dist(p, np.append(net[t][k], 0.0)))
    print(f'Unfolded sphere vs. drawing: largest deviation {worst:.4f} mm')
    if worst > 0.5:
        sys.exit('The unfolding does not land on the drawing.')


if __name__ == '__main__':
    main()
