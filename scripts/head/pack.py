# The half head as the page has it: read out of src/body/headCode.ts, and written into it.
#
# face.py reads a head with it, moves it and writes it again, in the form bake.py writes one in.
# (bake.py still packs its head itself, the same way: it is left as it was, for it cannot be run
# without its work directory to see that it still writes the same. A head that is read and written
# again with nothing done to it has the same mesh to the byte, and of the 97 014 nodes of its grid
# 445 are told another distance, by a quarter of a millimetre, one of them by half.) What is written holds
# - the mesh: the vertices of the cage, and the points between them, each told by how far it lies off
#   the mean of its neighbours as the page will have them (so that errors do not add up), in hundredths
#   of a millimetre. Where the skin is nearly flat, on the skull and the neck, the finest are left out;
# - what each face of the cage is part of, and the lines on the face, as rows of points;
# - a grid of distances to the head without its ears, in quarters of a millimetre.
#
# Millimetres, in the frame of the head (src/body/headShape.ts). The points stand in the order
# headModel.ts makes them in: the vertices of the cage; the middles of edges and faces; the finest.
import base64
import re

import numpy as np
import scipy.sparse as sparse
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree

STEP = 0.01
# (the lines in the order of FaceLines, headModel.ts)
LINES = ('lidUp', 'lidDown', 'rimUp', 'rimDown', 'lipUp', 'lipDown', 'meetUp', 'meetDown', 'nostril')
# the grid of distances: the step between its nodes, its first node, how many nodes
H, O, SIZE = 4.0, np.array([0, -56., -104.]), np.array([23, 74, 57])


class Head:
    """
    faces: the faces of the cage, each the numbers of its three or four corners in turn;
    fine: which of them have the finest points; zone: what each is part of (0 skin, 1 the red of
    the lips, 2 inside the mouth, 3 the rim of the upper lid and behind it, 4 of the lower, 5 inside
    the nostril); rows: name of a line -> the vertices of the cage along it; x: where the points
    are; ball, ball_r: the eyeball; face: what was done to the face after it was fitted ('drawn': nothing).
    """
    def __init__(self, faces, fine, zone, rows, x, ball, ball_r, face='drawn'):
        self.faces, self.fine, self.zone, self.rows = [list(map(int, f)) for f in faces], np.asarray(fine, bool), np.asarray(zone, int), {k: list(map(int, r)) for k, r in rows.items()}
        self.ball, self.ball_r, self.face = np.asarray(ball, float), float(ball_r), face
        self.cage = 1 + max(max(f) for f in self.faces)
        self.near, self.of, self.coarse = points(self.faces, self.fine, self.cage)
        self.x = np.asarray(x, float)
        assert len(self.x) == len(self.near), (len(self.x), len(self.near))

    @property
    def n(self):
        return len(self.x)


def pair(a, b):
    return (min(a, b), max(a, b))


def sides(c):
    """the edges of a face, each as its two corners in turn"""
    return list(zip(c, c[1:] + c[:1]))


def points(faces, fine, cage):
    """
    The points in the order of the page: for each the points on whose mean it is told (none for a
    vertex of the cage), the faces of the cage it lies on, and how many there are without the finest.
    A point has a name: ('e', (a, b)) the middle of an edge, ('f', f) of a face, ('q', a, b) half way
    between a and the middle of the edge from a to b, ('s', f, (a, b)) half way between the middle of
    a face and that of its edge, ('t', f, a) half way between the middle of a face and its corner a.
    """
    order = {('c', a): a for a in range(cage)}
    near = [[] for _ in range(cage)]

    def put(name, about):
        if name not in order:
            order[name] = len(near)
            near.append([order[k] for k in about])
        return order[name]

    for f, c in enumerate(faces):
        for a, b in sides(c):
            put(('e', pair(a, b)), [('c', a), ('c', b)])
        put(('f', f), [('c', a) for a in c])
    coarse = len(near)
    for f, c in enumerate(faces):
        if not fine[f]:
            continue
        for a, b in sides(c):
            put(('q', a, b), [('c', a), ('e', pair(a, b))])
            put(('q', b, a), [('c', b), ('e', pair(a, b))])
            put(('s', f, pair(a, b)), [('e', pair(a, b)), ('f', f)])
        for (a, b), (p, _) in zip(sides(c), sides(c)[-1:] + sides(c)[:-1]):
            put(('t', f, a), [('c', a), ('e', pair(a, b)), ('f', f), ('e', pair(a, p))])
    return near, order, coarse


def triangles(head):
    """as headModel.ts makes them"""
    T, of = [], head.of
    for f, c in enumerate(head.faces):
        s, mid = sides(c), of[('f', f)]
        for (a, b), (p, _) in zip(s, s[-1:] + s[:-1]):
            after, before = of[('e', pair(a, b))], of[('e', pair(a, p))]
            qa, qb = of.get(('q', a, b)), of.get(('q', a, p))
            if head.fine[f]:
                sa, sb, t = of[('s', f, pair(a, b))], of[('s', f, pair(a, p))], of[('t', f, a)]
                for q in ((a, qa, t, qb), (qa, after, sa, t), (t, sa, mid, sb), (qb, t, sb, before)):
                    T += [(q[0], q[1], q[2]), (q[0], q[2], q[3])]
            else:
                # (beside a finer face the finer point of the edge is taken in: no gap is left)
                way = [mid, before] + [qb] * (qb is not None) + [a] + [qa] * (qa is not None) + [after]
                T += [(way[0], way[j], way[j + 1]) for j in range(1, len(way) - 1)]
    return np.array(T)


def on_faces(head, some):
    """the numbers of all the points on these faces of the cage"""
    s, of = set(), head.of
    for f in some:
        c = head.faces[f]
        s.add(of[('f', f)])
        for a, b in sides(c):
            s.update(of[k] for k in (('c', a), ('e', pair(a, b)), ('q', a, b), ('q', b, a), ('s', f, pair(a, b)), ('t', f, a)) if k in of)
    return s


def along(head, row, closed=False):
    """the numbers of the points along a row of vertices of the cage, all there are of them"""
    out, of = [], head.of
    way = list(row) + [row[0]] if closed else list(row)
    for a, b in zip(way, way[1:]):
        out += [a] + [of[k] for k in (('q', a, b), ('e', pair(a, b)), ('q', b, a)) if k in of]
    return out if closed else out + [way[-1]]


# ---- reading
def read(path):
    """the head a headCode.ts holds, and the distances of its grid in millimetres"""
    with open(path) as file:
        text = file.read()

    def numbers(name):
        return [float(v) for v in re.findall(r'-?\d+(?:\.\d+)?', re.search(name + r' = (\{[^;]*\}|\[[^;]*\]);', text).group(1))]

    cage, mid, small, n_faces = (int(v) for v in numbers('HEAD_COUNT'))
    where = re.search(r'HEAD_AT = \{([^;]*)\};', text).group(1)
    at = {k: (int(a), int(b)) for k, a, b in re.findall(r'(\w+): \[(\d+), (\d+)\]', where)}
    ball = numbers('HEAD_BALL_AT')
    blob = base64.b64decode(''.join(re.findall(r"'([A-Za-z0-9+/=]+)'", text[text.index('HEAD_CODE'):])))

    def part(name, kind):
        a, n = at[name]
        return np.frombuffer(blob[a:a + n], kind)

    corners = part('faces', '<u2').reshape(-1, 4)
    faces = [[int(a) for a in c if a != 0xffff] for c in corners]
    assert len(faces) == n_faces
    fine = np.unpackbits(part('fine', np.uint8), bitorder='little')[:n_faces].astype(bool)
    rings, rows, i = part('rings', '<u2'), {}, 0
    for name in LINES:
        rows[name] = [int(v) for v in rings[i + 1:i + 1 + rings[i]]]
        i += rings[i] + 1
    near, _, coarse = points(faces, fine, cage)
    assert coarse == cage + mid and len(near) == coarse + small, 'the points are not those the file tells of'
    told = np.concatenate([part('cage', '<i2').reshape(-1, 3), part('mid', '<i2').reshape(-1, 3), part('small', np.int8).reshape(-1, 3)]).astype(float)
    x = np.zeros((len(near), 3))
    for k, about in enumerate(near):
        x[k] = (np.mean(x[about], axis=0) if about else 0) + told[k] * STEP
    made = re.search(r"HEAD_FACE = '(\w+)'", text)
    head = Head(faces, fine, part('zone', np.uint8), rows, x, ball[:3], ball[3], made.group(1) if made else 'drawn')
    return head, grid_of(part('grid', np.uint8))


def grid_of(data):
    """the distances at the nodes, millimetres, out of their bytes (headModel.ts, readGrid)"""
    nib = np.stack([data >> 4, data & 15], axis=1).ravel().tolist()
    out, i = np.zeros(SIZE.prod()), 0
    for r in range(SIZE[0] * SIZE[1]):
        a = c = 0
        for k in range(SIZE[2]):
            q = nib[i]
            i += 1
            if q == 8:
                v = nib[i] * 16 + nib[i + 1] - 128
                i += 2
            else:
                v = (2 * a - c if k > 1 else a) + (q - 16 if q > 7 else q)
            out[r * SIZE[2] + k] = v * 0.25
            c, a = a, v
    return out.reshape(SIZE)


# ---- the distances
def smooth_skull(X, T, normal):
    """the head without its ears, which the distances are to: where an ear stands the skin of the skull is drawn over"""
    N = len(X)
    E = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])

    def grown(some):
        """with all that hang on them by an edge"""
        g = some.copy()
        g[E[some[E[:, 0]] | some[E[:, 1]]].ravel()] = True
        return g

    def powers(y, z):
        u, v = (y - 90) / 40, (z + 12) / 40
        return np.c_[np.ones_like(u), u, v, u * u, u * v, v * v, u ** 3, u * u * v, u * v * v, v ** 3]

    # how wide the skull is there: a smooth sheet through what is clearly not the ear, x over height and depth
    x, y, z = X.T
    clear = (x > 50) & (y > 30) & (y < 150) & (z > -62) & (z < 34) & (np.hypot((z + 12) / 34., (y - 90) / 43.) > 1.0)
    SHEET = np.linalg.lstsq(powers(y[clear], z[clear]), x[clear], rcond=None)[0]
    sheet = powers(y, z) @ SHEET
    gone = (y > 48) & (y < 124) & (z > -42) & (z < 16) & (x > 55) & ((x - sheet > 0.8) | (normal[:, 0] < 0.72) | (sheet - x > 1.0))
    for _ in range(6):
        gone = grown(gone)
    gone &= (y > 40) & (y < 132) & (z > -52) & (z < 24)
    # the points of the ear, laid as a skin that bends evenly into what is round it, and in the middle of
    # it onto the sheet: they crowd at the root of the ear and would leave a fold there
    ids, stay = np.where(gone)[0], np.where(~gone)[0]
    near = sparse.csr_matrix((np.ones(2 * len(E)), (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), shape=(N, N))
    near.data[:] = 1
    count = np.asarray(near.sum(1)).ravel()
    off = sparse.diags(count) - near
    twice = (off @ off).tocsr()
    V = X.copy()
    V[ids] = spsolve(twice[ids][:, ids].tocsc(), -(twice[ids][:, stay] @ X[stay]))
    inward, reached = np.where(gone, 99, 0), ~gone                  # how many edges in from the edge of it
    for h in range(1, 9):
        more = grown(reached)
        inward[more & ~reached] = h
        reached = more
    share = np.clip((inward[ids] - 1) / 6., 0, 1)
    V[ids, 0] = V[ids, 0] * (1 - share) + powers(V[ids, 1], V[ids, 2]) @ SHEET * share
    for _ in range(12):
        V[ids] = 0.5 * V[ids] + 0.5 * (sparse.diags(1 / count) @ near @ V)[ids]
    print('points of the ear', len(ids), '; the skull there up to', V[ids, 0].max().round(1), 'mm out, the ear', x[gone].max().round(1))
    return V, E


def ball_front(at, r, n=26):
    """the front of an eyeball, as triangles"""
    a, b = np.linspace(0, np.pi, n), np.linspace(0, 2 * np.pi, 2 * n, endpoint=False)
    pts = np.array([[np.sin(u) * np.cos(w), np.cos(u), np.sin(u) * np.sin(w)] for u in a for w in b]) * r + at
    m = 2 * n
    i, j = (k.ravel() for k in np.meshgrid(np.arange(n - 1), np.arange(m), indexing='ij'))
    p, q = i * m + j, i * m + (j + 1) % m
    tri = np.stack([np.c_[p, p + m, q], np.c_[q, p + m, q + m]], axis=1).reshape(-1, 3)
    return pts, tri[pts[tri].mean(1)[:, 2] > at[2] + 4]


def square(p, a, b, c):
    """how far points are from triangles, squared"""
    def dot(u, v):
        return (u * v).sum(-1)

    def way(u, v):
        return np.clip(u / np.where(np.abs(v) < 1e-12, 1e-12, v), 0, 1)[..., None]
    ab, ac = b - a, c - a
    d1, d2, d3, d4, d5, d6 = dot(ab, p - a), dot(ac, p - a), dot(ab, p - b), dot(ac, p - b), dot(ab, p - c), dot(ac, p - c)
    va, vb, vc = d3 * d6 - d5 * d4, d5 * d2 - d1 * d6, d1 * d4 - d3 * d2
    whole = np.where(np.abs(va + vb + vc) < 1e-12, 1e-12, va + vb + vc)
    q = a + ab * (vb / whole)[..., None] + ac * (vc / whole)[..., None]
    for here, at in (((vc <= 0) & (d1 >= 0) & (d3 <= 0), a + ab * way(d1, d1 - d3)),
                     ((vb <= 0) & (d2 >= 0) & (d6 <= 0), a + ac * way(d2, d2 - d6)),
                     ((va <= 0) & (d4 >= d3) & (d5 >= d6), b + (c - b) * way(d4 - d3, d4 - d3 + d5 - d6)),
                     ((d1 <= 0) & (d2 <= 0), a), ((d3 >= 0) & (d4 <= d3), b), ((d6 >= 0) & (d5 <= d6), c)):
        q[here] = at[here]
    return dot(p - q, p - q)


def distances(head, T):
    """the distances at the nodes of a grid over half the head, in quarters of a millimetre"""
    X, N, BALL, BALL_R = head.x, head.n, head.ball, head.ball_r
    corners = [X[T[:, k]] for k in range(3)]
    normal = np.zeros((N, 3))
    for k in range(3):
        np.add.at(normal, T[:, k], np.cross(corners[1] - corners[0], corners[2] - corners[0]))
    normal /= np.linalg.norm(normal, axis=1)[:, None]
    V, E = smooth_skull(X, T, normal)

    # what they are to: both halves, the eyeballs, and the neck, which goes straight on below its edge
    e, times = np.unique(np.sort(E, axis=1), axis=0, return_counts=True)
    rim = e[times == 1]
    rim = rim[~(np.abs(V[rim][:, :, 0]) < 1e-6).all(1)]
    rim = rim[(V[rim[:, 0], 1] < 45) & (V[rim[:, 0]] @ [0, .8, .6] < 0) & (V[rim[:, 0], 2] < 45)]
    down = np.arange(15)[:, None] * np.array([0, -0.93, -0.36]) * 8.0
    neck, sleeve = [], []
    for a, b in rim:
        k = 30 * len(sleeve)
        neck.append(np.stack([V[a] + down, V[b] + down], axis=1).reshape(-1, 3))
        sleeve.append(np.array([t for j in range(k, k + 28, 2) for t in ((j, j + 1, j + 2), (j + 1, j + 3, j + 2))]))
    neck, sleeve = np.concatenate(neck), np.concatenate(sleeve)
    mirror = [-1, 1, 1]
    pts, tris, n = [], [], 0
    for p, t in ((V, T), (V * mirror, T[:, ::-1]), (neck, sleeve), (neck * mirror, sleeve), ball_front(BALL, BALL_R), ball_front(BALL * mirror, BALL_R)):
        pts.append(p)
        tris.append(t + n)
        n += len(p)
    pts, tris = np.concatenate(pts), np.concatenate(tris)
    a, b, c = (pts[tris[:, k]] for k in range(3))
    face = np.cross(b - a, c - a)
    real = np.linalg.norm(face, axis=1) > 1e-9
    a, b, c, face = a[real], b[real], c[real], face[real]
    face /= np.linalg.norm(face, axis=1)[:, None]
    G = np.stack(np.meshgrid(*[O[k] + H * np.arange(SIZE[k]) for k in range(3)], indexing='ij'), -1).reshape(-1, 3)

    middle = (a + b + c) / 3
    nearest = cKDTree(middle).query(G, k=24)[1]
    best, side = np.full(len(G), 1e9), np.zeros(len(G))             # and on which side of the nearest triangle a node is
    for j in nearest.T:
        d2, s = square(G, a[j], b[j], c[j]), ((G - middle[j]) * face[j]).sum(1)
        # (of triangles that are equally near, the one it stands most squarely before)
        m = (d2 < best - 1e-6) | ((np.abs(d2 - best) <= 1e-6) & (np.abs(s) > np.abs(side)))
        best, side = np.where(m, d2, best), np.where(m, s, side)
    d = np.sqrt(best)
    # Inside or out: nodes between which the skin cannot pass, as they are further from it together than
    # from each other, hang together and are all on one side; a node that hangs on none is told by its own.
    grid, number = d.reshape(SIZE), np.arange(len(G)).reshape(SIZE)
    links = []
    for k in range(3):
        lo, hi = (tuple(slice(*cut) if i == k else slice(None) for i in range(3)) for cut in ((0, -1), (1, None)))
        m = grid[lo] + grid[hi] > H * 1.001
        links.append(np.c_[number[lo][m], number[hi][m]])
    links = np.concatenate(links)
    part = connected_components(sparse.csr_matrix((np.ones(len(links)), links.T), shape=(len(G), len(G))), directed=False)[1]
    inside, sizes = side < 0, np.bincount(part)
    for k in np.where(sizes > 1)[0]:
        m = part == k
        inside[m] = (side[m].mean() if sizes[k] < 400 else np.median(side[m])) < 0
    inside |= np.linalg.norm(G - BALL, axis=1) < BALL_R
    q = np.clip(np.round(np.where(inside, -d, d) / 0.25), -127, 127).astype(int).reshape(SIZE)

    # The rim of a lid turns in towards the eyeball, and the grid runs smoothly over it. What starts 2 mm
    # off the skin has to start outside what is laid 1.4 mm inside the told distance (src/body/occluder.ts):
    # where a rim that looks up or forward would lie deeper, the nodes about it are told a little further out.
    on_lid = on_faces(head, [f for f in range(len(head.faces)) if head.zone[f] in (3, 4)])
    starts = np.array([i for i in sorted(on_lid) if normal[i, 2] > -0.1])
    u = (X[starts] + 2.0 * normal[starts] - O) / H
    low, along_ = np.floor(u).astype(int), u - np.floor(u)
    nodes = [tuple((low + [k >> 2 & 1, k >> 1 & 1, k & 1]).T) for k in range(8)]
    weights = np.stack([np.prod(np.where([k & 4, k & 2, k & 1], along_, 1 - along_), axis=1) for k in range(8)], axis=1)
    raised = 0
    while True:
        deep = sum(weights[:, k] * q[nodes[k]] for k in range(8)) * 0.25
        worst = int(np.argmin(deep))
        if deep[worst] > -1.15 or raised > 60:
            break
        k = int(np.argmax(weights[worst]))
        q[tuple(axis[worst] for axis in nodes[k])] += 1
        raised += 1
    print('nodes of the grid', len(G), 'inside', inside.sum(), '; steps they were told further out at the lids', raised)
    return q


# ---- writing
def halves(q):
    """rows along z: how far each value is off a straight run on from the two before it, in half a byte; or 8 and then the value itself in two"""
    n = []
    for row in q.reshape(-1, q.shape[-1]).tolist():
        a = b = 0
        for k, v in enumerate(row):
            r = v - (2 * a - b if k > 1 else a)
            n += [r & 15] if -7 <= r <= 7 else [8, (v + 128) >> 4, (v + 128) & 15]
            a, b = v, a
    n = np.array(n + [0] * (len(n) & 1), np.uint8)
    return n[0::2] << 4 | n[1::2]


def short(a, kind='<i2'):
    return np.asarray(a, dtype=kind)


def write(path, head, q=None):
    """the head into a headCode.ts; `q`: its grid, if it is not to be worked out"""
    X, N, CAGE, COARSE = head.x, head.n, head.cage, head.coarse
    T = triangles(head)
    told = np.zeros((N, 3), int)
    have = np.zeros((N, 3))                                         # where the page will have the points
    for i, about in enumerate(head.near):
        mean = np.mean(have[about], axis=0) if about else np.zeros(3)
        told[i] = np.round((X[i] - mean) / STEP)
        have[i] = mean + told[i] * STEP
    assert np.abs(told[:COARSE]).max() < 32767 and np.abs(told[COARSE:]).max() < 128, 'a point lies too far off the mean of its neighbours to be told'
    print('points on the half: cage', CAGE, 'between', COARSE - CAGE, 'finest', N - COARSE, 'together', N, '; triangles', len(T), '; told to within', np.abs(have - X).max().round(4), 'mm')
    print('faces of the cage: skin, lips, mouth, upper lid, lower lid, nostril', np.bincount(head.zone))
    if q is None:
        q = distances(head, T)
    blob, where = b'', []
    for name, data in (
            ('cage', short(told[:CAGE])),
            ('faces', short([c + [0xffff] * (4 - len(c)) for c in head.faces], '<u2')),
            ('fine', np.packbits(head.fine, bitorder='little')),
            ('zone', short(head.zone, np.uint8)),
            ('mid', short(told[CAGE:COARSE])),
            ('small', short(told[COARSE:], np.int8)),
            ('rings', short([v for k in LINES for v in [len(head.rows[k])] + head.rows[k]], '<u2')),
            ('grid', halves(q))):
        blob += b'\0' * (len(blob) & 1)
        where.append(f'{name}: [{len(blob)}, {data.nbytes}]')
        blob += data.tobytes()
    code = base64.b64encode(blob).decode()
    lines = ' +\n'.join(f"  '{code[i:i + 160]}'" for i in range(0, len(code), 160))

    def row(values):
        return ', '.join(f'{v:g}' for v in values)

    text = f'''// Made by scripts/head (fit.py, bake.py, face.py): not to be edited.
//
// The head of the figure as data: half a mesh, each finer point told by how far it lies off the
// middle of its neighbours, and a grid of distances to it. headModel.ts reads it.
//
// It is bent from the head of "Body Female - Realistic" (Dan Ulrich) of the Human Base Meshes of
// Blender Studio, version 1.4.1, which are given to the public domain (CC0).

/** numbers of points of the cage, of points between them, of still finer ones; of faces */
export const HEAD_COUNT = {{ cage: {CAGE}, mid: {COARSE - CAGE}, small: {N - COARSE}, faces: {len(head.faces)} }};
/** where each part of the data begins and how long it is, bytes */
export const HEAD_AT = {{ {', '.join(where)} }};
/** the grid: its first node and the step between nodes, millimetres; how many nodes */
export const HEAD_GRID = {{ o: [{row(O)}], h: {H:g}, n: [{row(SIZE)}] }};
/** the eyeball: its middle and its radius, millimetres */
export const HEAD_BALL_AT = [{row(head.ball)}, {head.ball_r}];
/** the face it has: as fit.py made it ('drawn'), or moved on from there by face.py to the one named */
export const HEAD_FACE = '{head.face}';

/** the data, base64 */
export const HEAD_CODE =
{lines};
'''
    with open(path, 'w') as file:
        file.write(text)
    print(path, len(text), 'bytes')
    return q
