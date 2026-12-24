# Writes the fitted half head (fit.py) out for the page: src/body/headCode.ts, which headModel.ts reads.
#
#   HEAD_WORK=<work> python3 scripts/head/bake.py [file]     the file: src/body/headCode.ts beside these scripts, if none is named
#
# It holds
# - the mesh: the vertices of the cage, and the points between them, each told by how far it lies off
#   the mean of its neighbours as the page will have them (so that errors do not add up), in hundredths
#   of a millimetre. Where the skin is nearly flat, on the skull and the neck, the finest are left out;
# - what each face of the cage is part of, and the lines on the face, as rows of points;
# - a grid of distances to the head without its ears, in quarters of a millimetre.
import base64
import os
import sys

import numpy as np
import scipy.sparse as sparse
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree

from base import faces, vf, work
from points import BROW, KEEP, KEPT, NUMBER, ROW, flood, pair, ring

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '..', 'src', 'body', 'headCode.ts')
FIT = np.load(work('fit.npz'))
BALL, BALL_R = FIT['ball'], float(FIT['br'])
PLACE = dict(zip(FIT['id2'].tolist(), FIT['v2']))


def place(name):
    return PLACE[NUMBER[name]]


def sides(f):
    """the edges of a face of the cage, each as its two vertices in turn"""
    c = [int(a) for a in faces[f]]
    return list(zip(c, c[1:] + c[:1]))


# ---- which faces are drawn with the finest points: about the eyes, the nose, the mouth, and wherever the coarser ones stray from them
def stray(f):
    m = 0
    for a, b in sides(f):
        e = place(('e', pair(a, b)))
        m = max(m, np.linalg.norm(place(('q', a, b)) - (place(('c', a)) + e) / 2), np.linalg.norm(place(('s', f, pair(a, b))) - (e + place(('f', f))) / 2))
    return m


x, y, z = np.array([np.mean([place(('c', int(a))) for a in faces[f]], axis=0) for f in KEEP]).T
features = ((np.hypot(x - 32.6, (y - 103) * 1.1) < 25) & (z > 38)) | ((x < 24) & (y > 44) & (y < 92) & (z > 70)) | ((x < 32) & (y > 14) & (y < 56) & (z > 58))
on_ear = (x > 64) & (y > 55) & (y < 120) & (z > -34) & (z < 14)
FINE = features | (np.array([stray(f) for f in KEEP]) > np.where(on_ear, 0.26, 0.11))
FINE &= on_ear | (z >= -20)                                     # (the hair lies on the back of the head)

# ---- the points in the order headModel.ts makes them: vertices of the cage; middles of edges and faces; the finest
ORDER = {}                                                      # name -> number in the page's mesh
for f in KEEP:
    for a, _ in sides(f):
        ORDER.setdefault(('c', a), len(ORDER))
CAGE = len(ORDER)
for f in KEEP:
    for a, b in sides(f):
        ORDER.setdefault(('e', pair(a, b)), len(ORDER))
    ORDER.setdefault(('f', f), len(ORDER))
COARSE = len(ORDER)
for f, fine in zip(KEEP, FINE):
    if fine:
        for a, b in sides(f):
            for name in (('q', a, b), ('q', b, a), ('s', f, pair(a, b))):
                ORDER.setdefault(name, len(ORDER))
        for a, _ in sides(f):
            ORDER.setdefault(('t', f, a), len(ORDER))
NAMES = list(ORDER)
N = len(NAMES)
X = np.array([place(k) for k in NAMES])


def neighbours(name):
    """the points on whose mean a point is told"""
    kind, rest = name[0], name[1:]
    if kind == 'e':
        return [('c', a) for a in rest[0]]
    if kind == 'f':
        return [('c', a) for a, _ in sides(rest[0])]
    if kind == 'q':
        return [('c', rest[0]), ('e', pair(*rest))]
    if kind == 's':
        return [('e', rest[1]), ('f', rest[0])]
    f, a = rest
    return [('c', a), ('f', f)] + [('e', pair(p, q)) for p, q in sides(f) if a in (p, q)]


def triangles():
    """as headModel.ts makes them"""
    T = []
    for f, fine in zip(KEEP, FINE):
        c, mid = sides(f), ORDER[('f', f)]
        for (a, b), (p, _) in zip(c, c[-1:] + c[:-1]):
            A, after, before = ORDER[('c', a)], ORDER[('e', pair(a, b))], ORDER[('e', pair(a, p))]
            qa, qb = ORDER.get(('q', a, b)), ORDER.get(('q', a, p))
            if fine:
                sa, sb, t = ORDER[('s', f, pair(a, b))], ORDER[('s', f, pair(a, p))], ORDER[('t', f, a)]
                for q in ((A, qa, t, qb), (qa, after, sa, t), (t, sa, mid, sb), (qb, t, sb, before)):
                    T += [(q[0], q[1], q[2]), (q[0], q[2], q[3])]
            else:
                # (beside a finer face the finer point of the edge is taken in: no gap is left)
                way = [mid, before] + [qb] * (qb is not None) + [A] + [qa] * (qa is not None) + [after]
                T += [(way[0], way[j], way[j + 1]) for j in range(1, len(way) - 1)]
    return np.array(T)


T = triangles()
STEP = 0.01
told = np.zeros((N, 3), int)
have = np.zeros((N, 3))                                         # where the page will have the points
for i, name in enumerate(NAMES):
    mean = np.mean([have[ORDER[k]] for k in neighbours(name)], axis=0) if i >= CAGE else np.zeros(3)
    told[i] = np.round((X[i] - mean) / STEP)
    have[i] = mean + told[i] * STEP
assert np.abs(told[:COARSE]).max() < 32767 and np.abs(told[COARSE:]).max() < 128
print('points on the half: cage', CAGE, 'between', COARSE - CAGE, 'finest', N - COARSE, 'together', N, '; triangles', len(T), '; told to within', np.abs(have - X).max().round(4), 'mm')

# ---- what the faces are part of: 0 skin, 1 the red of the lips, 2 inside the mouth, 3 the rim of the upper lid and behind it, 4 of the lower, 5 inside the nostril
WALL = ring(ROW['lidUp'], ROW['lidDown'][::-1]) | ring(ROW['lipUp'], ROW['lipDown'][::-1]) | ring(ROW['meetUp'], ROW['meetDown'][::-1]) | ring(ROW['nostril'])
ZONE = dict.fromkeys(KEEP, 0)
rest = KEPT - flood(next(f for f in vf[BROW] if f in KEPT), WALL)
while rest:
    part = flood(min(rest), WALL)
    rest -= part
    middle = {f: np.mean([place(('c', int(a))) for a in faces[f]], axis=0) for f in part}
    height = np.mean([m[1] for m in middle.values()])
    if height > 85:
        up, down = (np.array([place(('c', a)) for a in ROW[k]]) for k in ('lidUp', 'lidDown'))
        for f, m in middle.items():
            ZONE[f] = 3 if np.linalg.norm(up - m, axis=1).min() < np.linalg.norm(down - m, axis=1).min() else 4
    elif height > 48:
        ZONE.update(dict.fromkeys(part, 5))
    else:
        red = set(ROW['lipUp'] + ROW['lipDown'])
        ZONE.update(dict.fromkeys(part, 1 if any(red & set(faces[f]) for f in part) else 2))
print('faces of the cage: skin, lips, mouth, upper lid, lower lid, nostril', np.bincount(list(ZONE.values())))

# ---- the head without its ears, which the distances are to: where an ear stands the skin of the skull is drawn over
corners = [X[T[:, k]] for k in range(3)]
normal = np.zeros((N, 3))
for k in range(3):
    np.add.at(normal, T[:, k], np.cross(corners[1] - corners[0], corners[2] - corners[0]))
normal /= np.linalg.norm(normal, axis=1)[:, None]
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

# ---- the distances, at the nodes of a grid over half the head
H, O, SIZE = 4.0, np.array([0, -56., -104.]), np.array([23, 74, 57])


def ball(at, r, n=26):
    """the front of an eyeball, as triangles"""
    a, b = np.linspace(0, np.pi, n), np.linspace(0, 2 * np.pi, 2 * n, endpoint=False)
    pts = np.array([[np.sin(u) * np.cos(w), np.cos(u), np.sin(u) * np.sin(w)] for u in a for w in b]) * r + at
    m = 2 * n
    i, j = (k.ravel() for k in np.meshgrid(np.arange(n - 1), np.arange(m), indexing='ij'))
    p, q = i * m + j, i * m + (j + 1) % m
    tri = np.stack([np.c_[p, p + m, q], np.c_[q, p + m, q + m]], axis=1).reshape(-1, 3)
    return pts, tri[pts[tri].mean(1)[:, 2] > at[2] + 4]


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
for p, t in ((V, T), (V * mirror, T[:, ::-1]), (neck, sleeve), (neck * mirror, sleeve), ball(BALL, BALL_R), ball(BALL * mirror, BALL_R)):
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
lids = [f for f in KEEP if ZONE[f] in (3, 4)]
on_lid = {('f', f) for f in lids} | {k for f in lids for a, b in sides(f) for k in (
    ('c', a), ('e', pair(a, b)), ('q', a, b), ('q', b, a), ('s', f, pair(a, b)), ('t', f, a))}
starts = np.array([i for i, k in enumerate(NAMES) if k in on_lid and normal[i, 2] > -0.1])
u = (X[starts] + 2.0 * normal[starts] - O) / H
low, along = np.floor(u).astype(int), u - np.floor(u)
nodes = [tuple((low + [k >> 2 & 1, k >> 1 & 1, k & 1]).T) for k in range(8)]
weights = np.stack([np.prod(np.where([k & 4, k & 2, k & 1], along, 1 - along), axis=1) for k in range(8)], axis=1)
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


# ---- all of it as bytes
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


# (the lines in the order of FaceLines, headModel.ts)
LINES = ('lidUp', 'lidDown', 'rimUp', 'rimDown', 'lipUp', 'lipDown', 'meetUp', 'meetDown', 'nostril')
blob, where = b'', []
for name, data in (
        ('cage', short(told[:CAGE])),
        ('faces', short([[ORDER[('c', int(a))] for a in faces[f]] + [0xffff] * (4 - len(faces[f])) for f in KEEP], '<u2')),
        ('fine', np.packbits(FINE, bitorder='little')),
        ('zone', short([ZONE[f] for f in KEEP], np.uint8)),
        ('mid', short(told[CAGE:COARSE])),
        ('small', short(told[COARSE:], np.int8)),
        ('rings', short([v for k in LINES for v in [len(ROW[k])] + [ORDER[('c', a)] for a in ROW[k]]], '<u2')),
        ('grid', halves(q))):
    blob += b'\0' * (len(blob) & 1)
    where.append(f'{name}: [{len(blob)}, {data.nbytes}]')
    blob += data.tobytes()
code = base64.b64encode(blob).decode()
lines = ' +\n'.join(f"  '{code[i:i + 160]}'" for i in range(0, len(code), 160))


def row(values):
    return ', '.join(f'{v:g}' for v in values)


text = f'''// Made by scripts/head (fit.py, bake.py): not to be edited.
//
// The head of the figure as data: half a mesh, each finer point told by how far it lies off the
// middle of its neighbours, and a grid of distances to it. headModel.ts reads it.
//
// It is bent from the head of "Body Female - Realistic" (Dan Ulrich) of the Human Base Meshes of
// Blender Studio, version 1.4.1, which are given to the public domain (CC0).

/** numbers of points of the cage, of points between them, of still finer ones; of faces */
export const HEAD_COUNT = {{ cage: {CAGE}, mid: {COARSE - CAGE}, small: {N - COARSE}, faces: {len(KEEP)} }};
/** where each part of the data begins and how long it is, bytes */
export const HEAD_AT = {{ {', '.join(where)} }};
/** the grid: its first node and the step between nodes, millimetres; how many nodes */
export const HEAD_GRID = {{ o: [{row(O)}], h: {H:g}, n: [{row(SIZE)}] }};
/** the eyeball: its middle and its radius, millimetres */
export const HEAD_BALL_AT = [{row(BALL)}, {BALL_R}];

/** the data, base64 */
export const HEAD_CODE =
{lines};
'''
with open(OUT, 'w') as file:
    file.write(text)
print(os.path.normpath(OUT), len(text), 'bytes')
