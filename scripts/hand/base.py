# The hand of the base mesh, cut out of the body, with the joints it bends at.
#
# As a module it gives pose.py and bake.py the hand on the +X side of the body: its cage, the three
# levels of its sculpt, and names for the points between the vertices of the cage (as
# scripts/head/points.py has them for the head). HAND_WORK is the folder with female.npz, which
# scripts/head/export.py writes; the same folder holds what these scripts hand on.
#
# Frame: millimetres of the base; d toward the fingertips, t toward the thumb, b out of the back of
# the hand, from a place in the middle of the palm.
import os
import sys

import numpy as np

WORK = os.environ.get('HAND_WORK', '')
if not WORK or not os.path.exists(os.path.join(WORK, 'female.npz')):
    sys.exit('HAND_WORK has to name the folder that holds female.npz: see scripts/head/export.py')


def work(name):
    return os.path.join(WORK, name)


D = np.load(work('female.npz'))
MID = float(D['v0'][:, 0].min() + D['v0'][:, 0].max()) / 2      # the body stands beside the middle of its file
AT = np.array([0.385, 0.76, 0.075])                             # the middle of the palm, metres
WAY = np.array([0.4624, -0.8463, 0.2644])                       # toward the fingertips
SIDE = np.array([-0.1511, 0.2186, 0.9640])                      # and about toward the thumb
WAY /= np.linalg.norm(WAY)
BACK = np.cross(SIDE, WAY)
BACK /= np.linalg.norm(BACK)
SIDE = np.cross(WAY, BACK)
AXES = np.stack([WAY, SIDE, BACK])


def frame(p):
    """from metres in Blender's axes to the hand's"""
    return ((p[..., [0, 2, 1]] * [1, 1, -1] - [MID, 0, 0]) - AT) @ AXES.T * 1000


LEVELS = [frame(D[f'v{k}'].astype(np.float64)) for k in range(4)]
FINEST = LEVELS[3]                                              # (its first vertices are those of the cage)

# ---- the joints: where each finger begins, bends and ends, read off sections across it. Thumb first.
JOINTS = np.array([
    [[-102.0, 9.0, 1.0], [-71.0, 41.5, -0.5], [-43.5, 60.0, -7.8], [-21.5, 75.3, -9.0]],
    [[-20.0, 20.5, 17.0], [21.5, 34.6, 15.4], [41.0, 40.8, 7.4], [59.5, 44.6, 3.6]],
    [[-20.0, -1.5, 18.0], [30.5, 3.6, 16.0], [56.0, 8.3, 5.4], [76.3, 11.0, 0.4]],
    [[-21.0, -22.5, 14.0], [22.5, -24.3, 11.2], [47.5, -21.3, -1.0], [67.0, -19.0, -7.2]],
    [[-23.0, -43.0, 6.0], [9.5, -55.4, 0.4], [24.5, -58.2, -4.9], [42.4, -61.0, -9.4]],
])
WRIST = np.array([-115.0, -18.9, 9.6])
ENDS = -158.0                                                   # so far up the forearm it is cut off

# ---- the faces of the cage that are used: from a fingertip on, up to there
cage = [tuple(int(a) for a in D['li0'][s:s + n]) for s, n in zip(D['ls0'], D['lt0'])]
_at = {}
for _f, _q in enumerate(cage):
    for _a in _q:
        _at.setdefault(_a, []).append(_f)
_start = int(np.argmin(np.linalg.norm(LEVELS[0] - JOINTS[2, 3], axis=1)))
_seen, _todo = {_start}, [_start]
while _todo:
    for _f in _at[_todo.pop()]:
        if FINEST[list(cage[_f]), 0].mean() > ENDS:
            for _a in cage[_f]:
                if _a not in _seen:
                    _seen.add(_a)
                    _todo.append(_a)
KEEP = [f for f, q in enumerate(cage) if all(a in _seen for a in q) and FINEST[list(q), 0].mean() > ENDS]


def pair(a, b):
    return (min(a, b), max(a, b))


def sides(f):
    """the edges of a face of the cage, each as its two vertices in turn"""
    c = cage[f]
    return list(zip(c, c[1:] + c[:1]))


# ---- the points between, in the finest level of the sculpt: it has 9 x 9 to a face of the cage
# ('c', a) a vertex; ('e', (a, b)) the middle of an edge; ('f', f) the middle of a face; ('q', a, b) half way
# between a and the middle of a, b; ('s', f, (a, b)) half way between the middles of a face and of its edge;
# ('t', f, a) half way between the middle of a face and its corner a
def name_all():
    of, first, small = {}, np.r_[0, np.cumsum([16 * len(q) for q in cage])], D['li3'].reshape(-1, 4)
    for f in KEEP:
        a, b, c, d = cage[f]
        turn, grid = {}, {}
        for q in small[first[f]:first[f + 1]].tolist():
            for k in range(4):
                turn[(q[k], q[(k + 1) % 4])] = (q[(k + 2) % 4], q[(k + 3) % 4])
            if a in q:
                k = q.index(a)
                grid[0, 0], grid[1, 0], grid[1, 1], grid[0, 1] = q[k:] + q[:k]
        # (from one small face to the next across the edge they share)
        for j in range(8):
            if j:
                grid[1, j + 1], grid[0, j + 1] = turn[(grid[0, j], grid[1, j])]
            for i in range(1, 8):
                grid[i + 1, j], grid[i + 1, j + 1] = turn[(grid[i, j + 1], grid[i, j])]
        assert (grid[8, 0], grid[8, 8], grid[0, 8]) == (b, c, d)
        of.update({('c', a): a, ('c', b): b, ('c', c): c, ('c', d): d, ('f', f): grid[4, 4]})
        for (p, q), (x, y), (u, v) in (((a, b), (0, 0), (1, 0)), ((b, c), (8, 0), (0, 1)), ((c, d), (8, 8), (-1, 0)), ((d, a), (0, 8), (0, -1))):
            # (u, v): the way along the edge; inward from it is the way turned to the left
            of.update({('q', p, q): grid[x + 2 * u, y + 2 * v], ('e', pair(p, q)): grid[x + 4 * u, y + 4 * v], ('q', q, p): grid[x + 6 * u, y + 6 * v],
                       ('s', f, pair(p, q)): grid[x + 4 * u - 2 * v, y + 4 * v + 2 * u], ('t', f, p): grid[x + 2 * u - 2 * v, y + 2 * v + 2 * u]})
    return of


NUMBER = name_all()

# ---- the finest level of those faces, on its own: 64 small faces to a four-sided one of the cage
_first = np.r_[0, np.cumsum([16 * len(q) for q in cage])]
_small = D['li3'].reshape(-1, 4)
_quads = np.concatenate([_small[_first[f]:_first[f + 1]] for f in KEEP])
IDS = np.unique(_quads)                                         # their numbers in the whole body
OWN = np.full(len(FINEST), -1)
OWN[IDS] = np.arange(len(IDS))
FINE = FINEST[IDS]
QUADS = OWN[_quads]
if __name__ == '__main__':
    print('faces of the cage', len(KEEP), 'its vertices', len({a for f in KEEP for a in cage[f]}), 'points of the finest level', len(IDS), 'from', FINE.min(0).round(1), 'to', FINE.max(0).round(1))
    print('sides of its faces', np.bincount([len(cage[f]) for f in KEEP]))
