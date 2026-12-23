# The cage of the base head and its sculpt, in the axes of the figure's head, and what part of it
# is used: the outer skin of the half on the figure's left, the two halves made one.
#
#   python3 scripts/head/base.py <work>        reads <work>/female.npz (export.py), writes sym.npz and keep.npy there
#
# As a module it gives fit.py and bake.py the cage. Millimetres; x to the figure's left, y up from
# the height of the chin of the base, z forward from the middle of its body.
import os
import sys
from collections import deque

import numpy as np
from scipy.spatial import cKDTree

WORK = os.environ.get('HEAD_WORK') or (sys.argv[1] if len(sys.argv) > 1 else '')
if not WORK or not os.path.exists(os.path.join(WORK, 'female.npz')):
    sys.exit('the work folder (first argument) has to hold female.npz: see scripts/head/export.py')


def work(name):
    return os.path.join(WORK, name)


D = np.load(work('female.npz'))
MID = float((D['eyeL'].mean(0) + D['eyeR'].mean(0))[0] / 2)     # the body stands beside the middle of its file
CHIN = 1.418                                                    # the height of its chin, metres


def frame(p):
    """from metres in Blender's axes to the head's"""
    return (p[..., [0, 2, 1]] * [1, 1, -1] - [MID, CHIN, 0]) * 1000


LEVELS = [frame(D[f'v{k}'].astype(np.float64)) for k in range(4)]
n0 = len(LEVELS[0])
P = LEVELS[3][:n0]                                              # the cage's vertices, where the finest level has them

# ---- the cage: faces, neighbours, the faces at an edge and at a vertex
faces = [tuple(D['li0'][s:s + n]) for s, n in zip(D['ls0'], D['lt0'])]
nb, ef, vf = {}, {}, {}
for fi, q in enumerate(faces):
    for k in range(len(q)):
        a, b = q[k], q[(k + 1) % len(q)]
        nb.setdefault(a, set()).add(b)
        nb.setdefault(b, set()).add(a)
        ef.setdefault((min(a, b), max(a, b)), []).append(fi)
        vf.setdefault(a, []).append(fi)


def straight(a, b):
    """the edge that goes on from a, b across b: the one that shares no face with it"""
    if len(nb[b]) != 4:
        return None
    here = set(ef[(min(a, b), max(a, b))])
    c = [x for x in nb[b] if x != a and not (set(ef[(min(b, x), max(b, x))]) & here)]
    return c[0] if len(c) == 1 else None


def loop(a, b, cap=400):
    """the row of vertices that a, b lies in, and whether it closes"""
    r = [a, b]
    while len(r) < cap:
        c = straight(r[-2], r[-1])
        if c is None:
            break
        if c == r[0]:
            return r, True
        r.append(c)
    s = [b, a]
    while len(s) < cap:
        c = straight(s[-2], s[-1])
        if c is None:
            break
        s.append(c)
    return s[::-1] + r[2:], False


def one_half():
    """
    Every vertex of the half on the figure's left goes half the way, along its normal, to where
    the mirrored other half has the surface: a sculpted face is never the same on both sides.
    """
    out = {}
    for level in (1, 2, 3):
        v, F = LEVELS[level], D[f'li{level}'].reshape(-1, 4)
        a, b, c, d = (v[F[:, k]] for k in range(4))
        n = np.cross(c - a, d - b)
        N = np.zeros_like(v)
        for k in range(4):
            np.add.at(N, F[:, k], n)
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        head = v[:, 1] > -95
        neg, pos = np.where(head & (v[:, 0] < 1.5))[0], np.where(head & (v[:, 0] > -1.5))[0]
        m, nm = v[pos] * [-1, 1, 1], N[pos] * [-1, 1, 1]
        d, i = cKDTree(v[neg]).query(m, k=4)
        # among the four nearest one that faces the same way (the two sides of a lid lie close together)
        face = np.einsum('ikj,ij->ik', N[neg][i], nm)
        k = np.argmax(np.where(face > 0.5, -d, -99), axis=1)
        row = np.arange(len(pos))
        j = neg[i[row, k]]
        ok = (face[row, k] > 0.5) & (d[row, k] < 4)
        off = np.where(ok, np.clip(np.einsum('ij,ij->i', v[j] - m, N[j]), -3, 3), 0)
        q = v.copy()
        q[pos] = v[pos] + N[pos] * (0.5 * off)[:, None]
        print('level', level, 'moved mm: median', np.median(np.abs(off) / 2).round(3), 'most', (np.abs(off) / 2).max().round(2))
        out[f'S{level}'] = q
    out['S0'] = out['S3'][:n0].copy()
    return out


# the row of vertices inside the lids
EYE = [6712, 6709, 6710, 6711, 7627, 6713, 7902, 6707, 7892, 6706, 7291, 6705, 6704, 7289, 6686, 7400, 6690, 6688, 7939, 6689, 7402, 6715, 6708, 7287]


def outer_skin():
    """the faces of the cage reached from the forehead without crossing the row inside the lids, that inside the lips, one low on the neck, or the middle"""
    def edges(r):
        return {(min(a, b), max(a, b)) for a, b in zip(r, r[1:] + r[:1])}
    assert all(b in nb[a] for a, b in zip(EYE, EYE[1:] + EYE[:1]))
    wall = edges(EYE)
    for a, b in ((8003, 10528), (8050, 7547), (8014, 8013)):
        wall |= edges(loop(a, b)[0])
    left = [min(P[i][0] for i in f) > -1.6 and P[list(f)][:, 0].mean() > 0 for f in faces]
    start = next(f for f in vf[8024] if left[f])
    seen, todo = {start}, deque([start])
    while todo:
        f = todo.popleft()
        p = faces[f]
        for k in range(len(p)):
            a, b = p[k], p[(k + 1) % len(p)]
            e = (min(a, b), max(a, b))
            if e in wall:
                continue
            for g in ef[e]:
                if g not in seen:
                    seen.add(g)
                    todo.append(g)
    return np.array(sorted(seen))


if __name__ == '__main__':
    np.savez(work('sym.npz'), **one_half())
    keep = outer_skin()
    np.save(work('keep.npy'), keep)
    print('faces of the cage kept', len(keep))
