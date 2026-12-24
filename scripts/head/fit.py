# Bends the base head (base.py) to the face of the figure and lays its neck on the figure's.
#
#   node scripts/run.mjs scripts/head/neck.ts > <work>/neck.txt      our neck, as the code has it
#   HEAD_WORK=<work> python3 scripts/head/fit.py                     writes <work>/fit.npz
#
# Three steps. First the space the sculpt stands in is bent, as smoothly as can be, so that chosen
# vertices of its cage come to where they are wanted: the sculpt stays as fair as it was. Then its
# surface is moved the last little way, point by point, bending as little as can be: the lids, the
# lips closed on each other, the wings of the nose, the outline, the lower edge on the neck. Last
# comes what is finer than the cage, drawn with soft strokes (strokes.py): the lobes of the wings
# of the nose, the groove over the lip, the hollow under the jaw, the fullness of the cheeks, the
# folds of the ear.
#
# Millimetres, in the frame of the head (src/body/headShape.ts): x to the figure's left, y up from
# the height of its chin, z forward from the opening of the ear, on a head 228 high. The places
# below are the measures this head is to have, from the front and from the side.
import json
import os

import numpy as np

from base import D, P, faces, loop, nb, vf, work
from points import BROW, KEEP, KEPT, NUMBER, ROW, along, flood, of_faces, pair, ring
from smooth import Curve, Loop, Plate, Table
from strokes import evened, normals, stroke

EAR = np.array([0, 0, 52.0])                                    # the opening of the ear of the base, before the middle of its body
SYM = np.load(work('sym.npz'))
CAGE = SYM['S0'] - EAR                                          # the vertices of its cage in the frame of the head
USED = np.unique(np.concatenate([faces[f] for f in KEEP]))
BALL, BALL_R = np.array([32.6, 101.2, 67.4]), 12.0              # the eyeball
want = {}                                                       # vertex of the cage -> (where to, how firmly)


def put(i, to, firm=1.0):
    want[int(i)] = (np.array(to, float), firm)


def step(a, b, t):
    u = np.clip((np.asarray(t, float) - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


# ---- the middle line: vertex -> (height, forward)
MIDDLE = {
    # the lip under the nose, the nose, the forehead
    8009: (48.0, 92.7), 8010: (51.6, 93.0), 8011: (53.0, 96.0), 8012: (54.7, 100.2), 8013: (57.5, 103.7), 8014: (61.8, 105.1), 8015: (66.0, 104.0),
    2832: (70.2, 102.0), 8016: (74.6, 99.7), 8017: (79.3, 97.5), 8018: (84.2, 95.4), 8068: (89.0, 93.9), 8019: (93.9, 93.1), 8020: (99.5, 93.0),
    8021: (106.5, 93.7), 8022: (114.5, 94.9), 8023: (122.5, 95.7), 8024: (130.5, 95.8), 8025: (138.5, 95.3), 8026: (146.5, 94.2), 8027: (154, 92.6),
    # over the crown and down the back
    8028: (161, 90.3), 8029: (168, 87.2), 8030: (174.5, 83.3), 9387: (181, 78.6), 9386: (187, 73.4), 9385: (193, 67.3), 9384: (198.8, 60.6),
    8031: (204.5, 52.8), 8032: (210.2, 43.8), 8033: (215.8, 33.6), 8034: (220.8, 22), 8035: (224.8, 9), 8036: (227.4, -5), 8063: (228, -19.5),
    8062: (225.5, -34.5), 8037: (219.5, -49.5), 8038: (209.5, -63.5), 8066: (195, -75.3), 8039: (177, -83.6), 8067: (157.5, -88.3), 8040: (137.5, -89.5),
    8065: (118.5, -88), 8041: (100.5, -84.5), 8042: (85, -79.5),
    # the lips and the chin
    8008: (44.0, 93.2), 8007: (40.0, 93.7), 8006: (37.3, 92.9), 7984: (29.7, 89.5), 7983: (24.9, 87.1), 7982: (22.9, 85.0), 7981: (21.2, 84.0),
    7980: (19.6, 83.45), 7979: (17.9, 83.15), 7978: (15.7, 82.95), 7977: (13.0, 82.8), 9281: (10.2, 82.5), 9282: (7.3, 81.9), 7976: (4.6, 81.0),
    7975: (2.0, 79.7), 7974: (-0.3, 77.7), 7973: (-2.0, 74.6), 7972: (-2.8, 70.6), 7968: (-2.5, 65.8), 7967: (-1.4, 61.0), 7966: (0.1, 56.2),
    8064: (1.8, 51.6), 7969: (3.7, 47.1), 7970: (5.1, 42.8), 7971: (4.6, 38.6),
}
for i, (y, z) in MIDDLE.items():
    put(i, [0, y, z], 4 if 40 < y < 130 and z > 60 else 2)

# ---- the lids. The points inside the outer edges of their rims were laid on the ball and along the
# measured opening once, and are kept as they are: lids.json, number in the second level -> place.
# (The edge of the upper one, x to height: 18.3 96.9, 22.5 101.4, 27.5 104.3, 33 105.35, 39 104.5,
# 45 101.5, 47.3 100; of the lower: 20 96.9, 25 96.55, 33 95.95, 40 96.95, 44 98.5, 47.3 99.9.)
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lids.json')) as file:
    LID = {int(i): np.array(p) for i, p in json.load(file).items()}
for i in ROW['rimUp'] + ROW['rimDown'] + ROW['lidUp'] + ROW['lidDown']:
    put(i, LID[i], 20)

# ---- the lips: how high and how far forward the edges of the red, the middle of it and the line the
# lips meet on run, over x. Seen from the front as measured; drawn back to the corners along the
# arch of the teeth. They end 22.9, 22.2 and 21.5 mm off the middle of the face.
END = {'lip': 22.9, 'red': 22.2, 'meet': 21.5}
EDGE_Y = {'Up': Curve([0, 2.6, 5.5, 8, 10, 12.5, 15, 17.5, 20, 22.9], [40.0, 40.55, 41.3, 41.2, 40.7, 39.85, 38.9, 38.05, 37.45, 37.2], 'beam'),
          'Down': Curve([0, 5, 10, 12.5, 15, 17.5, 20, 22.9], [24.9, 25.3, 26.8, 28.0, 29.6, 31.6, 34.0, 36.55], 'beam')}
EDGE_Z = {'Up': Curve([0, 2.6, 5.6, 8.65, 11.9, 14.7, 17.1, 19, 20.4, 21.5, 22.9], [93.7, 93.9, 93.3, 91.8, 89.7, 87.3, 84.8, 82.3, 80.4, 78.9, 77.5]),
          'Down': Curve([0, 4.6, 8.7, 12, 14.8, 17.1, 19.2, 20.8, 22.9], [87.1, 86.9, 86.0, 84.6, 82.9, 81.2, 79.6, 78.5, 77.4])}
RED_Z = {'Up': Curve([0, 5.6, 8.65, 11.9, 14.7, 17.1, 19, 20.7, 22.2], [92.9, 92.5, 91.1, 89.1, 86.7, 84.2, 81.7, 79.3, 77.2]),
         'Down': Curve([0, 4.6, 8.7, 12, 14.8, 17.1, 19.2, 20.8, 22.2], [89.5, 89.2, 88.1, 86.3, 84.0, 81.8, 79.7, 78.4, 77.2])}
RED = {'Up': 0.50, 'Down': 0.49}                                # how far from the line they meet on to the edge the middle of the red lies
MEET_Y = Curve([0, 5, 10, 15, 20, 22.9], [34.5, 34.9, 35.5, 35.8, 36.4, 36.92], 'beam')
MEET_Z = Curve([0, 2.7, 5.55, 8.5, 11.3, 13.8, 16.1, 17.8, 19.2, 20.4, 21.5], [88.2, 88.1, 87.7, 86.9, 85.8, 84.4, 82.6, 81.0, 79.5, 78.1, 76.9])


def across(x, end):
    """a row of the lips drawn out to where it ends, each point as far along as it was"""
    x = np.maximum(x, 0)
    return x / x[-1] * end


def edge_at(x, side):
    return np.c_[x, EDGE_Y[side](x), EDGE_Z[side](x)]


def red_at(x, side):
    y = MEET_Y(x)
    return np.c_[x, y + RED[side] * (EDGE_Y[side](x) - y), RED_Z[side](x)]


for side in ('Up', 'Down'):
    for i, to in zip(ROW['lip' + side], edge_at(across(CAGE[ROW['lip' + side], 0], END['lip']), side)):
        put(i, to, 4)
for side in ('Up', 'Down'):
    for i, to in zip(ROW['red' + side], red_at(across(CAGE[ROW['red' + side], 0], END['red']), side)):
        put(i, to, 3)
# (the rows at the line stand 1.4 mm apart as the space is bent: they are closed in the second step)
for side, off in (('Up', 0.7), ('Down', -0.7)):
    for i, x in zip(ROW['meet' + side], across(CAGE[ROW['meet' + side], 0], END['meet'])):
        put(i, [x, MEET_Y(x) + off * (1 - (x / END['meet']) ** 4), MEET_Z(x)], 1.5)

# ---- the nose: from the bridge down in rows from the middle outward; its under side; the rim of the nostril
NOSE = {
    10538: (2.7, 78.9, 97.3), 7269: (5.4, 77.6, 96.6), 7270: (8.5, 75.9, 93.0), 7271: (11.8, 74.0, 88.9), 7272: (15.2, 71.8, 84.7),
    10563: (2.8, 74.3, 99.5), 6919: (5.5, 73.3, 98.5), 6921: (8.2, 71.8, 94.9), 7013: (10.7, 70.1, 90.3), 6877: (12.9, 68.0, 86.6), 6918: (15.9, 65.3, 83.5),
    10581: (3.0, 70.0, 101.5), 6871: (5.9, 69.1, 99.7), 6920: (8.4, 67.9, 95.6), 7142: (10.7, 66.6, 90.9), 6882: (12.9, 65.3, 87.3), 6785: (14.6, 63.3, 85.3),
    6761: (15.9, 61.1, 83.9), 6917: (17.6, 61.6, 82.4), 6821: (15.6, 55.0, 82.9), 6916: (19.8, 59.2, 80.9),
    10514: (3.2, 65.9, 103.6), 6874: (6.2, 65.3, 102.0), 6913: (8.7, 64.4, 98.1), 7144: (10.8, 63.8, 93.4), 6883: (12.7, 62.9, 89.9), 6755: (14.2, 60.8, 87.4),
    6754: (14.9, 58.4, 85.0), 6784: (14.3, 56.3, 84.9),
    10572: (3.3, 61.6, 104.7), 6797: (6.3, 61.1, 103.0), 6914: (8.8, 60.4, 99.2), 6886: (10.6, 59.9, 95.4), 7141: (12.6, 60.0, 91.6), 6887: (13.4, 58.0, 88.2),
    6888: (12.5, 56.3, 87.3), 7030: (11.1, 55.0, 86.1),
    10543: (2.9, 57.2, 103.2), 6892: (5.5, 57.1, 101.6), 10567: (2.4, 54.8, 99.9), 6823: (4.2, 55.3, 98.6), 10492: (2.1, 53.2, 95.7), 7250: (3.6, 54.1, 94.8),
    10566: (2.2, 51.8, 92.7), 7143: (4.7, 52.2, 91.6), 6743: (8.1, 52.8, 89.0),
    6741: (6.7, 56.6, 97.8), 6740: (8.6, 57.0, 96.0), 7195: (9.9, 56.8, 93.6), 6746: (10.2, 56.3, 91.2), 6745: (9.7, 55.6, 89.5), 6744: (8.8, 55.0, 88.9),
    6742: (7.2, 54.3, 89.7), 7196: (5.4, 53.9, 91.4), 7249: (4.5, 54.7, 94.2), 6737: (5.2, 55.6, 96.7),
}
# (Inside the nostril the floor runs back from the sill, and then the walls go up: from the front one looks in over the sill, and what one sees there lies deep.)
IN_NOSTRIL = {
    6736: (8.5, 54.4, 87.2), 7244: (9.5, 55.1, 87.6), 7293: (7.2, 53.8, 88.0), 7245: (5.9, 54.0, 88.8), 6738: (10.4, 57.5, 89.6), 6735: (9.6, 59.0, 92.6),
    6734: (8.0, 59.8, 95.0), 6733: (6.6, 59.6, 96.4), 6739: (5.2, 59.2, 95.8), 7248: (4.1, 58.3, 94.0), 7292: (4.6, 58.0, 91.0), 7294: (8.3, 56.5, 84.6),
    7246: (8.1, 61.0, 87.0), 7247: (6.2, 60.0, 86.6), 7295: (6.5, 62.5, 93.0),
}
for i, to in NOSE.items():
    put(i, to, 4)


# ---- the ear goes as it is, but nearer to the head: turned 11 degrees back about its root and a tenth less far out
def on_ear(p):
    return (p[:, 0] > 71.5) & (p[:, 1] > 60) & (p[:, 1] < 120) & (p[:, 2] > -32) & (p[:, 2] < 13)


def laid_back(p):
    x, z = p[0] - 70, p[2] - 6
    a = np.radians(11) * min(1, max(0, -z / 6 + 0.2))
    return np.array([70 + x * np.cos(a) * (0.90 if x > 0 else 1) + z * np.sin(a) - 2.0, p[1] - 2.0, 6 + z * np.cos(a) - x * np.sin(a) * 0.5])


EARS = USED[on_ear(CAGE[USED])]
for i in EARS[::2]:
    put(i, laid_back(CAGE[i]), 0.7)


# ---- the skull goes with the middle line, front and back: sixty places spread over it
def moved(ids):
    """how far the middle line goes, over its height in the base"""
    y = np.array([CAGE[i][1] for i in ids])
    order = np.argsort(y)
    return Curve(y[order], np.array([np.array(MIDDLE[i]) - CAGE[i][1:] for i in ids])[order])


FRONT = moved([7976, 9281, 7979, 7983, 8007, 8010, 8014, 8017, 8020, 8023, 8026, 8029, 9386, 8031, 8034, 8063])
BACK = moved([8042, 8041, 8065, 8040, 8067, 8039, 8066, 8038, 8037, 8063])


def skull(p):
    w = step(2, 86, p[2])
    return p + np.r_[-0.010 * p[0], BACK(p[1]) * (1 - w) + FRONT(p[1]) * w]


over = [i for i in USED if CAGE[i][0] > 14 and (CAGE[i][1] > 140 or (CAGE[i][2] < -40 and CAGE[i][1] > 85) or (CAGE[i][1] > 126 and CAGE[i][2] < 40))]
far = np.full(len(over), 1e9)
for _ in range(60):
    i = over[int(np.argmax(far))]
    put(i, skull(CAGE[i]), 0.6)
    far = np.minimum(far, np.linalg.norm(CAGE[over] - CAGE[i], axis=1))
# (and close about the ear, so that what presses the ear on does not dent the skull)
for i in USED:
    p = CAGE[i]
    if i in want or p[0] < 45 or p[2] > 40 or p[1] < 50 or p[1] > 150 or (p[2] > -8 and p[1] < 120):
        continue
    if 5 < np.linalg.norm(CAGE[EARS] - p, axis=1).min() < 20:
        put(i, skull(p) - [np.clip((95 - abs(p[1] - 95)) / 95, 0, 1), 0, 0], 0.8)

# ---- the neck: onto ours. neck.txt has it in sections, 5 mm apart: how far it is out from a line at z = -21, every 15 degrees from the front to the back
with open(work('neck.txt')) as file:
    SECTIONS = {int(y): [float(v) for v in r.split()] for y, r in (row.split(':') for row in file if ':' in row)}
NECK_Y = np.array(sorted(SECTIONS))
NECK_R = np.array([SECTIONS[y] for y in NECK_Y])


def on_neck(y, angle):
    j = np.clip(np.searchsorted(NECK_Y, y) - 1, 0, len(NECK_Y) - 2)
    t = np.clip((y - NECK_Y[j]) / 5, 0, 1)
    r = np.interp(angle, np.arange(0, 181, 15.), NECK_R[j] * (1 - t) + NECK_R[j + 1] * t)
    return np.array([r * np.sin(np.radians(angle)), y, -21 + r * np.cos(np.radians(angle))])


for start, firm in ((9322, 0.35), (9321, 1), (9320, 1), (8048, 1), (8049, 1)):
    row = [i for i in loop(start, [x for x in nb[start] if P[x][0] > 0.5][0])[0] if P[i][0] > -0.4]
    z = CAGE[row][:, 2]
    for i in row:
        put(i, on_neck(CAGE[i][1] - 0.5, np.degrees(np.arctan2(max(CAGE[i][0], 0), CAGE[i][2] - (z.max() + z.min()) / 2))), firm)


# ---- the first step: the space bent
def bend(want, give=8.0):
    """
    Both halves of the space, moved so that each vertex told of comes to its place but for what it
    gives (more, the less firmly it is held): a sum of the cubes of the distances to them, which of
    all ways through given places is the one that bends least, and has no crease or cone at any.
    """
    ids = np.array(list(want))
    to, firm, at = np.array([want[i][0] for i in ids]), np.array([want[i][1] for i in ids]), CAGE[ids].copy()
    mid = np.abs(at[:, 0]) < 0.6
    to[mid, 0] = at[mid, 0] = 0
    twin = [-1, 1, 1]
    at, to, firm = np.r_[at, at[~mid] * twin], np.r_[to, to[~mid] * twin], np.r_[firm, firm[~mid]]
    n = len(at)
    A = np.linalg.norm(at[:, None] - at[None], axis=2) ** 3 / 1e3
    A[np.arange(n), np.arange(n)] += give / firm
    Q = np.c_[np.ones(n), at]
    S = np.linalg.solve(np.block([[A, Q], [Q.T, np.zeros((4, 4))]]), np.r_[to - at, np.zeros((4, 3))])

    def f(p):
        out = np.empty_like(p)
        for a in range(0, len(p), 4000):
            q = p[a:a + 4000]
            out[a:a + 4000] = q + (np.linalg.norm(q[:, None] - at[None], axis=2) ** 3 / 1e3) @ S[:n] + np.c_[np.ones(len(q)), q] @ S[n:]
        return out
    return f


# the second level of the sculpt on the faces that are used: its small faces, its points
owner = np.repeat(np.arange(len(faces)), [4 * len(f) for f in faces])
small = D['li2'].reshape(-1, 4)[np.isin(owner, KEEP)]
IDS = np.unique(small)                                          # their numbers in the whole level
AT = {int(i): k for k, i in enumerate(IDS)}
F = np.searchsorted(IDS, small)
base = SYM['S2'][IDS] - EAR
edges, count = np.unique(np.sort(np.concatenate([F[:, [k, (k + 1) % 4]] for k in range(4)]), axis=1), axis=0, return_counts=True)
MID = np.zeros(len(IDS), bool)
MID[edges[count == 1].ravel()] = True
MID &= np.abs(base[:, 0]) < 1.2
base[MID, 0] = 0
x = bend(want)(base)
x[MID, 0] = 0
left = np.array([np.linalg.norm(x[AT[i]] - p) for i, (p, _) in want.items()])
print('step one:', len(want), 'vertices led; left over, mm: median', np.median(left).round(2), '95 %', np.quantile(left, .95).round(2), 'most', left.max().round(1))

# ---- the second step: the surface moved the last little way. What draws at it: (points, where to, how firmly)
plate = Plate(x, F)
start = next(f for f in vf[BROW] if f in KEPT)


def at(numbers):
    return np.array([AT[int(i)] for i in numbers])


def beyond(*rows):
    """the faces of the cage that lie beyond these rows, seen from the brow"""
    seen = flood(start, ring(*rows))
    return [f for f in KEEP if f not in seen]


IN_LIDS, IN_MOUTH, IN_NOSE = beyond(ROW['lidUp'], ROW['lidDown'][::-1]), beyond(ROW['meetUp'], ROW['meetDown'][::-1]), beyond(ROW['nostril'])
hidden = np.zeros(len(x), bool)
hidden[at(of_faces(IN_LIDS + IN_MOUTH + IN_NOSE))] = True
draw = []

ids = sorted(of_faces(IN_LIDS))
draw.append((at(ids), np.array([LID[i] for i in ids]), 300))


# The lips closed: the two rows a tenth of a millimetre apart, so that each lip is nearer to its own,
# and behind them each lip's skin runs on past the other's. Towards the corners the line they meet on
# lies as deep as the bending left the two on the mean, so that the corner keeps its soft pit.
def corner(x):
    return step(16.5, 20.5, x)


rows = [x[at(along(ROW['meet' + side]))] for side in ('Up', 'Down')]


def meet(v):
    was = sum(np.interp(v, r[:, 0] * END['meet'] / r[-1, 0], r[:, 2]) for r in rows) / 2
    return np.c_[MEET_Y(v), MEET_Z(v) * (1 - corner(v)) + was * corner(v)]


closed = set()
for side, sign in (('Up', 1), ('Down', -1)):
    row = at(along(ROW['meet' + side]))
    v = x[row, 0] * END['meet'] / x[row[-1], 0]
    draw.append((row, np.c_[v, meet(v) + [0.05 * sign, 0]], 300))
    # how far back from the row, 0 to 1, the points of the first faces behind it are
    depth, near, behind = {}, set(ROW['meet' + side]), set(ROW['behind' + side])
    for f in IN_MOUTH:
        c = [int(a) for a in faces[f]]
        if len(c) != 4 or sum(a in near for a in c) != 2 or sum(a in behind for a in c) != 2:
            continue
        back = {a: float(a in behind) for a in c}
        depth[NUMBER[('f', f)]] = 0.5
        for a, b, p in zip(c, c[1:] + c[:1], c[-1:] + c[:-1]):
            half = (back[a] + back[b]) / 2
            depth.update({a: back[a], NUMBER[('e', pair(a, b))]: half, NUMBER[('s', f, pair(a, b))]: (half + 0.5) / 2,
                          NUMBER[('q', a, b)]: (back[a] + half) / 2, NUMBER[('q', b, a)]: (back[b] + half) / 2,
                          NUMBER[('t', f, a)]: (back[a] + 0.5) / 2})
    some = at([i for i, t in depth.items() if t > 0])
    t = np.array([t for t in depth.values() if t > 0])
    draw.append((some, np.c_[x[some, 0], meet(x[some, 0])[:, 0] + sign * (0.05 - 0.35 * t), x[some, 2]], (1, 100, 1)))
    closed |= set(row) | set(some)
# (further in: as the bending left it, only a millimetre further back)
rest = np.array([k for k in at(sorted(of_faces(IN_MOUTH))) if k not in closed])
draw.append((rest, x[rest] - [0, 0, 1.0], 2))

# the red (at the corners its depth is left to itself), the nose, the middle line
for side in ('Up', 'Down'):
    row = at(along(ROW['lip' + side]))
    v = x[row, 0] * END['lip'] / x[row[-1], 0]
    draw.append((row, edge_at(v, side), 30 * np.c_[1 + 0 * v, 1 + 0 * v, 1 - 0.98 * corner(v)]))
for side in ('Up', 'Down'):
    row = at(ROW['red' + side])
    v = x[row, 0] * END['red'] / x[row[-1], 0]
    draw.append((row, red_at(v, side), 10 * np.c_[1 + 0 * v, 1 + 0 * v, 1 - 0.98 * corner(v)]))
some = [i for i in NOSE if i not in ROW['nostril']]
draw.append((at(some), np.array([NOSE[i] for i in some]), 30))
row = at(along(ROW['nostril'], closed=True))
draw.append((row, Loop([NOSE[i] for i in ROW['nostril']])(np.arange(len(row)) * len(ROW['nostril']) / len(row)), 30))
draw.append((at(IN_NOSTRIL), np.array(list(IN_NOSTRIL.values())), 10))
draw.append((at(MIDDLE), np.array([[0, y, z] for y, z in MIDDLE.values()]), 20))

# The skin between the brow and the lid, fuller than in the sculpt, as in a young face: how far
# forward it lies, x -> height -> z. (The nearest point is not quite there: along the slope of the skin.)
SOCKET = {
    12: {116: 93.8, 112: 92.4}, 16: {124: 94.2, 120: 93.5, 116: 92.3, 112: 90.4},
    20: {124: 93.2, 120: 92.2, 116: 90.8, 112: 88.8, 108: 85.8, 104: 82.4}, 24: {124: 91.7, 120: 90.7, 116: 89.1, 112: 87.0, 108: 84.0},
    28: {124: 90.0, 120: 89.0, 116: 87.4, 112: 85.3, 109.5: 83.3}, 33: {124: 87.5, 120: 86.7, 116: 85.3, 112: 83.6, 110: 82.4},
    38: {122: 84.9, 118: 84.0, 114: 82.7, 111: 81.4}, 44: {122: 80.9, 116: 80.4, 112: 79.4, 108: 77.6},
}
seen = ~hidden & (x[:, 2] > 55)
some, deep = [], []
for a, column in SOCKET.items():
    for b, z in column.items():
        off = np.hypot(x[:, 0] - a, x[:, 1] - b)
        k = np.where(seen & (off < 1.6))[0]
        k = k[np.argmin(off[k])]
        about = x[seen & (off < 3.5)]
        slope = np.linalg.lstsq(np.c_[np.ones(len(about)), about[:, :2]], about[:, 2], rcond=None)[0]
        some.append(k)
        deep.append(z + (x[k, 0] - a) * slope[1] + (x[k, 1] - b) * slope[2])
draw.append((np.array(some), np.c_[np.zeros((len(some), 2)), deep], (0, 0, 1.5)))

# The nose from the brows down to the ball, and the cheek at its foot: a broad, gently rounded front that
# keeps to the profile, sides no steeper than 60 degrees, and a foot that goes over into the cheek and the
# inner corner of the eye in one soft hollow: height -> z at these breadths. (As it was sculpted it
# is a ridge of 5 mm radius, on which the light stands as a ruled line.)
FRONT_X = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 21, 24, 28]
NOSE_FRONT = Table({
    112: [94.6, 94.45, 94.2, 93.9, 93.5, 92.9, 92.3, 91.5, 90.5, 89.6, 88.4, 87.0, 85.2],
    108: [93.9, 93.75, 93.45, 92.95, 92.2, 91.2, 90.1, 89.0, 88.0, 86.9, 85.4, 83.9, 82.0],
    104: [93.4, 93.25, 92.85, 92.1, 90.8, 89.0, 87.2, 85.7, 84.5, 83.4, 81.4, 78.9, 78.5],
    100: [93.0, 92.83, 92.25, 90.95, 88.8, 86.2, 83.6, 81.5, 79.9, 78.6, 77.4, 77.5, 78.0],
    96: [92.95, 92.78, 92.15, 90.65, 88.25, 85.45, 82.55, 79.95, 78.05, 76.85, 77.55, 78.6, 78.8],
    92: [93.3, 93.13, 92.5, 91.0, 88.65, 86.3, 84.1, 82.15, 80.75, 80.0, 79.5, 79.2, 78.9],
    88: [94.2, 94.03, 93.4, 91.9, 89.55, 87.25, 85.2, 83.3, 81.7, 80.55, 79.9, 79.45, 78.9],
    84: [95.5, 95.33, 94.7, 93.15, 90.8, 88.45, 86.35, 84.45, 82.8, 81.6, 80.5, 79.8, 78.9],
    80: [97.2, 97.0, 96.35, 94.75, 92.25, 89.65, 87.35, 85.35, 83.7, 82.45, 81.2, 80.2, 79.2],
    76: [99.0, 98.8, 98.2, 96.65, 94.0, 91.05, 88.35, 86.05, 84.25, 82.95, 81.5, 80.5, 79.4],
    72: [101.0, 100.85, 100.2, 98.6, 95.4, 91.4, 87.8, 85.25, 83.45, 82.3, 81.0, 80.2, 79.3],
    68: [103.1, 103.0, 102.3, 100.5, 97.0, 92.1, 87.4, 84.0, 82.5, 81.7, 80.8, 80.1, 79.2]}, FRONT_X)


def nose_front(x):
    k = np.where(~hidden & (x[:, 0] < 27) & (x[:, 1] > 69) & (x[:, 1] < 111) & (x[:, 2] > 72))[0]
    # (nothing is asked of the lids, nor of the skin right at the inner corner of the eye)
    near = np.hypot(x[k, 0] - 19.5, x[k, 1] - 97.5)
    firm = 3 * step(27, 19, x[k, 0]) * step(69, 73, x[k, 1]) * step(111, 104, x[k, 1]) * step(2.5, 6, near) * (1 - step(17, 19, x[k, 0]) * step(90, 94, x[k, 1]))
    return k, np.c_[np.zeros((len(k), 2)), NOSE_FRONT(x[k, 1], x[k, 0])], np.c_[0 * firm, 0 * firm, firm]


draw.append(nose_front(x))

# The wing of the nose and the cheek beside it: a low round lobe whose side falls no steeper than
# 70 degrees and runs out into the cheek within 4 mm. There is no furrow between the two, and over
# the wing the flank of the nose goes straight down into the cheek: height -> z at these breadths.
WING_X = [0, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 28]
WING = Table({
    74: [100.0, 94.5, 90.9, 89.5, 88.2, 87.0, 86.0, 85.1, 84.3, 83.6, 82.9, 82.0, 81.1, 80.4, 79.4],
    70: [102.0, 96.0, 91.6, 89.8, 88.2, 86.8, 85.6, 84.7, 83.9, 83.2, 82.6, 81.6, 80.9, 80.2, 79.3],
    68: [103.1, 96.6, 91.7, 89.6, 87.9, 86.5, 85.3, 84.4, 83.6, 83.0, 82.4, 81.4, 80.7, 80.1, 79.2],
    66: [104.0, 97.9, 92.7, 90.4, 88.3, 86.6, 85.2, 84.2, 83.4, 82.8, 82.2, 81.2, 80.5, 79.9, 79.0],
    64: [104.6, 100.1, 94.9, 92.9, 90.5, 88.0, 85.9, 84.4, 83.4, 82.7, 82.1, 81.1, 80.4, 79.7, 78.7],
    62: [105.1, 100.9, 96.0, 94.1, 92.0, 89.7, 87.3, 85.2, 83.7, 82.8, 82.1, 81.1, 80.2, 79.5, 78.4],
    60: [104.8, 100.2, 96.3, 94.5, 92.6, 90.6, 88.0, 85.5, 83.7, 82.7, 82.0, 80.9, 80.0, 79.3, 78.1],
    58: [103.9, 99.0, 95.1, 93.3, 91.3, 89.1, 86.7, 84.6, 83.2, 82.3, 81.6, 80.5, 79.7, 79.0, 77.8],
    56: [101.9, 95.0, 91.0, 89.5, 88.0, 86.6, 85.2, 84.0, 82.9, 82.0, 81.4, 80.3, 79.5, 78.8, 77.6],
    54: [98.5, 90.0, 87.0, 85.8, 85.0, 84.4, 83.7, 83.0, 82.3, 81.6, 81.1, 80.1, 79.3, 78.6, 77.4]}, WING_X)


def wing(x):
    k = np.where(~hidden & (x[:, 0] > 10) & (x[:, 0] < 26) & (x[:, 1] > 54) & (x[:, 1] < 74) & (x[:, 2] > 74))[0]
    # (nothing is asked of its under side, which one height meets twice)
    under = step(13.5, 12, x[k, 0]) * step(59, 57.5, x[k, 1])
    firm = 3 * step(10, 11.5, x[k, 0]) * step(26, 21, x[k, 0]) * step(54, 56, x[k, 1]) * step(74, 70, x[k, 1]) * (1 - under)
    return k, np.c_[np.zeros((len(k), 2)), WING(x[k, 1], x[k, 0])], np.c_[0 * firm, 0 * firm, firm]


# the lower edge: on the neck
up = 0.8 * x[:, 1] + 0.6 * x[:, 2]
low = np.where(up < -10)[0]
to = np.array([on_neck(y, a) for y, a in zip(x[low, 1], np.degrees(np.arctan2(np.maximum(x[low, 0], 0), x[low, 2] + 21)))])
to[MID[low], 0] = 0
draw.append((low, to, 3 * step(-8, -22, up[low])[:, None] * np.ones(3)))

# The outline from the front, the mean of both sides, as a lens sees it that stands 2.5 m before the
# face at the height of the eyes: half the breadth of the face at a height, and how high the under
# side of the chin is at a breadth. (What lies further back looks smaller.)
LEVEL = 94.62
SIDE = Curve([13.5, 19.3, 25.5, 32.4, 39.8, 47.7, 56, 66, 76, 86], [29.9, 36.35, 42.1, 47.4, 51.5, 54.8, 57.3, 59.9, 62.2, 64.8], 'beam')
UNDER = Curve([0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30], [-1.75, -1.5, -0.95, 0.0, 1.3, 2.85, 4.5, 6.4, 8.6, 10.95, 13.6], 'beam')
EAR_THERE = on_ear(base) | ((base[:, 0] > 69.5) & (base[:, 1] > 58) & (base[:, 1] < 122) & (base[:, 2] > -34) & (base[:, 2] < 14))


def outline(x):
    """the points the outline runs through now, and where they ought to be: those of the sides, how far out; those of the chin, how high"""
    k = 2488 / (2588 - x[:, 2])
    X, Y = x[:, 0] * k, LEVEL + (x[:, 1] - LEVEL) * k
    side, chin = set(), set()
    for y in np.arange(14.25, 87, 1.5):
        # (what lies further back at the height of the chin is the neck)
        row = np.where(~EAR_THERE & (np.abs(Y - y) < 0.75) & (x[:, 2] > np.interp(y, [13, 20, 30, 40], [40, 34, 22, 8])))[0]
        side.add(row[np.argmax(X[row])])
    for v in np.arange(0, 29.1, 1.5):
        row = np.where((np.abs(X - v) < 0.75) & (x[:, 2] > 46))[0]
        chin.add(row[np.argmin(Y[row])])
    side, chin = np.array(sorted(side)), np.array(sorted(chin))
    return side, SIDE(Y[side]) / k[side], chin, LEVEL + (UNDER(X[chin]) - LEVEL) / k[chin]


# Under the lower lip one soft hollow, widest in the middle, and the chin round from side to side
# (the sculpt has a ridge there with a dent on either side): height -> z at these breadths.
CHIN = Table({25.5: [87.45, 87.3, 86.9, 86.05, 84.8], 24: [86.15, 86.0, 85.6, 84.8, 83.6], 22.5: [84.75, 84.6, 84.2, 83.4, 82.25], 21: [83.85, 83.7, 83.25, 82.4, 81.2],
              19.5: [83.4, 83.22, 82.7, 81.8, 80.5], 18: [83.1, 82.92, 82.38, 81.4, 80.0], 16.5: [83.02, 82.82, 82.22, 81.22, 79.82], 15: [82.92, 82.72, 82.12, 81.07, 79.62],
              13.5: [82.83, 82.63, 82.01, 80.96, 79.51]}, [0, 2.5, 5, 7.5, 10])


def chin_front(x):
    k = np.where(~hidden & (x[:, 0] < 10) & (x[:, 1] > 14) & (x[:, 1] < 24.5) & (x[:, 2] > 70))[0]
    firm = 3 * step(10, 6.5, x[k, 0]) * step(14, 16, x[k, 1]) * step(24.5, 23, x[k, 1])
    return k, np.c_[np.zeros((len(k), 2)), CHIN(x[k, 1], x[k, 0])], np.c_[0 * firm, 0 * firm, firm]


# Where the sculpt has a mark of its own that is not wanted, the skin is laid smooth: the crumpled
# corner of the mouth, the valley that runs down from it below the red, the crease under the lower
# lid, the edge that runs down from where the lobe of the ear is grown on.
def about(px, py, rx, ry, turn=0):
    c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn))
    a, b = x[:, 0] - px, x[:, 1] - py
    return np.where(x[:, 2] > 50, np.exp(-((a * c + b * s) / rx) ** 2 - ((b * c - a * s) / ry) ** 2), 0)


lobe = np.exp(-((x - [56, 55.5, 5]) ** 2).sum(1) / 7 ** 2)
keep = (1 - 0.97 * about(21.5, float(MEET_Y(21.5)), 2.4, 2.4)) * (1 - 0.6 * about(18.5, 30.5, 5.5, 2.6, 45)) * (1 - 0.7 * about(31, 92.7, 10, 2.2)) * (1 - 0.75 * lobe)


def off(x):
    side, wide, chin, high = outline(x)
    return f'outline off by at most {np.abs(x[side, 0] - wide).max():.1f} mm at the sides, {np.abs(x[chin, 1] - high).max():.1f} at the chin'


# (three times: which points the outline runs through, and how high and far out those of the wing lie, is only known when they are there)
y = x
for _ in range(3):
    side, wide, chin, high = outline(y)
    none = np.zeros(len(side)), np.zeros(len(chin))
    y = plate.settle(x, keep, draw + [(side, np.c_[wide, none[0], none[0]], (1.0, 0, 0)), (chin, np.c_[none[1], high, none[1]], (0, 1.0, 0)), chin_front(y), wing(y)], tie=2e-4)
    print('step two:', off(y))
for name, some, to in (('nose', NOSE, NOSE.values()), ('middle line', MIDDLE, [(0, *p) for p in MIDDLE.values()]), ('lids', ids, [LID[i] for i in ids])):
    print(name, 'off by at most', np.linalg.norm(y[at(some)] - np.array(list(to)), axis=1).max().round(2), 'mm')

# ---- the third step: what is finer than the cage, drawn with strokes. A place of a stroke: x, y, z, how far the skin goes there (out, or in: less than nothing), how wide it is
FORWARD, ASIDE = (0, 0, 1), (1, 0, 0)


def drawn(x, strokes):
    N = normals(x, F)
    x = x + sum(stroke(x, N, places, along) for places, along in strokes)
    x[MID, 0] = 0
    return x


STROKES = [
    # The dip between the ball of the nose and its wing, wide and shallow.
    ([(13.6, 66.6, 86.4, 0, 2.4), (12.2, 67.0, 88.6, -0.16, 2.8), (10.8, 66.2, 91.6, -0.24, 3.0), (10.0, 64.4, 94.6, -0.28, 2.8), (9.9, 62.0, 96.2, -0.26, 2.4),
      (9.9, 59.8, 96.2, -0.05, 2.0)], None),
    # The wing, a round lobe of its own, and a shallow hollow behind it: from the side it tells where the wing ends, from the front there is next to nothing of it.
    ([(11.6, 62.2, 93.2, 0.1, 2.6), (12.7, 61.4, 90.6, 0.42, 2.8), (13.7, 60.4, 88.2, 0.34, 2.6), (14.0, 59.0, 86.4, 0, 2.2)], None),
    ([(15.6, 65.6, 84.2, 0, 1.9), (16.6, 63.0, 83.3, -0.25, 1.9), (16.8, 60.0, 82.9, -0.34, 1.9), (16.2, 57.6, 83.1, -0.14, 1.9), (15.2, 55.8, 83.8, 0, 1.9)], None),
    # Under it the skin is drawn in a little, so that its lower edge has a shade of its own.
    ([(14.4, 58.6, 85.4, 0, 1.8), (13.9, 57.2, 85.2, -0.12, 1.8), (12.9, 55.8, 85.6, -0.35, 1.7), (11.2, 54.3, 86.4, -0.45, 1.6), (9.0, 53.0, 88.2, -0.35, 1.6),
      (6.8, 52.2, 90.0, -0.05, 1.6)], (0.35, -1, 0.35)),
    # The groove from the nose down to the bow of the lip, 8 mm wide between the tops of its two soft ridges and a millimetre deep.
    ([(0, 51.0, 93.0, -0.05, 2.3), (0, 49.0, 92.6, -0.42, 2.5), (0, 46.0, 92.8, -0.6, 2.7), (0, 43.4, 93.1, -0.51, 2.8), (0, 41.4, 93.5, -0.09, 2.7)], FORWARD),
    ([(3.7, 51.2, 92.4, 0, 2.9), (4.2, 49.0, 92.0, 0.17, 3.3), (4.9, 46.0, 92.2, 0.25, 3.6), (5.6, 43.2, 92.8, 0.2, 3.6), (6.2, 41.4, 93.2, 0.04, 3.2)], FORWARD),
    # The hollow under the jaw, from beside the chin to the neck under the ear, some 14 mm below the
    # edge of the jaw. The cheek goes over the jaw into the neck in one even slope of 45 degrees
    # otherwise, and nothing tells where the face ends; the edge itself, which is the outline of
    # the face from the front, stays where it is. It is wide, so that the jaw turns away slowly.
    ([(8, 3.4, 50, 0, 9), (14, 3.8, 46, -1.2, 9), (20, 5.0, 40, -1.9, 10), (27, 7.5, 33, -2.7, 8.5), (34, 12.5, 26, -2.5, 9), (40, 19, 19, -1.9, 10), (45, 27, 12, -1.2, 9),
      (48.5, 36, 5, -0.4, 9), (51, 44, -1, 0, 9)], None),
    # The cheek below the cheekbone, full as in a young face: the sculpt goes straight in there, like
    # a cone. The first is what one sees of it from the side, the second from before the face.
    ([(57, 69, 40, 0, 11), (54, 65, 46, 1.2, 12), (50, 59, 51, 2.3, 13), (45, 51, 55, 2.0, 13), (39, 44, 60, 0, 11)], None),
    ([(43, 72, 73.5, 0, 11), (43.5, 66, 71, 0.8, 11), (43, 59, 68.5, 1.5, 12), (41, 52, 67, 1.3, 12), (37, 45, 67, 0.3, 11), (33, 40, 67, 0, 10)], None),
]
y = drawn(y, STROKES)

# The ears lean: from 77 mm off the middle at the top of the rim down to 68 at the lobe, which lies
# close to the head and is small. (The sculpt has them stand off by the same 40 degrees all the way
# down, so that the lobes hang free like handles.) What stands out past the skin before the ear
# (ROOT: how far that is from the middle, over the height) does so by this much less.
ROOT = Curve([56, 60, 65, 70, 75, 80, 85, 90, 95, 100, 105, 110, 118], [58.0, 59.4, 61.0, 62.6, 64.3, 65.5, 67.0, 68.0, 69.0, 69.4, 70.0, 70.5, 71.0])
LEAN = Curve([56, 60, 65, 70, 75, 80, 90, 100, 108, 118], [0.34, 0.36, 0.40, 0.46, 0.54, 0.63, 0.72, 0.79, 0.84, 1.0])
k = np.where((y[:, 0] > 54) & (y[:, 1] > 57) & (y[:, 1] < 118) & (y[:, 2] > -36) & (y[:, 2] < 18))[0]
over = y[k, 0] - ROOT(y[k, 1])
over = 0.5 * (over + np.sqrt(over ** 2 + 1)) * step(17, 9, y[k, 2])
y[k, 0] -= (1 - LEAN(y[k, 1])) * over
y[k, 1] += 0.14 * np.maximum(75 - y[k, 1], 0) * step(0.5, 3.5, over)
y = drawn(y, [
    # its bowl, 10 mm deep below the fold round it
    ([(67.2, 80, 6, -0.6, 3.0), (64.1, 83, 1, -1.7, 4.2), (66.3, 87, -5, -2.2, 5.0), (65.7, 90.5, -10, -1.5, 4.6), (66.7, 92, -13, -0.5, 3.6)], ASIDE),
    # the fold round the bowl, and the leg of it that runs forward over the bowl
    ([(65.6, 79.6, -9, 0.1, 1.7), (66.8, 81.2, -13.5, 0.6, 1.9), (72.0, 85.5, -18, 0.9, 2.0), (72.8, 90.5, -20.3, 1.0, 2.1), (72.5, 96, -19.6, 1.1, 2.3), (71.2, 101.5, -16.5, 0.8, 2.4),
      (70.2, 106.5, -13, 0.2, 2.2)], None),
    ([(71.6, 95.5, -17, 0.2, 1.8), (69.7, 97.8, -12.5, 0.7, 1.9), (67.7, 99.2, -7.5, 0.5, 1.8), (70.4, 99.8, -4, 0, 1.6)], None),
    # the furrow between that fold and the rim, and the hollow between its legs
    ([(69.4, 75.5, -12, 0, 1.6), (71.5, 79.5, -18, -0.5, 1.7), (73.0, 85, -22.2, -0.9, 1.7), (73.8, 91, -24.3, -1.1, 1.7), (73.6, 97, -24.3, -1.2, 1.8), (73.1, 103, -22.6, -1.1, 1.8),
      (73.1, 108, -18.5, -0.8, 1.8), (75.3, 110.2, -13, -0.3, 1.6)], None),
    ([(68.1, 104, -9.5, -0.9, 3.0), (69.5, 102.5, -13, -0.5, 2.4)], None),
    # the flap before its opening, a soft round one, and the skin before that a little hollow; the knob over the lobe that stands across from it
    ([(68.6, 82.5, 4.0, 0.2, 2.4), (69.4, 86.5, 2.6, 1.0, 2.6), (69.6, 89, 1.6, 0.9, 2.4), (69.3, 92, 2.0, 0.2, 2.0)], None),
    ([(66.6, 80, 8.5, 0, 3.0), (67.9, 85, 8.6, -0.5, 3.2), (68.4, 90, 8.6, -0.4, 3.2), (68.6, 95, 8.6, 0, 3.0)], None),
    ([(68.6, 76.4, -4.5, 0.1, 2.2), (69.4, 77.0, -8.0, 0.7, 2.4), (70.0, 77.8, -11.5, 0.3, 2.2)], None),
    # the lower end of the bowl runs out toward the lobe: its floor rises there to meet the edge
    ([(66.0, 77.8, 3.6, 0, 2.4), (64.2, 79.0, 2.0, 1.7, 2.5), (64.0, 78.6, -1.0, 2.0, 2.5), (65.0, 78.6, -5.0, 1.9, 2.5), (66.6, 79.8, -9.5, 1.1, 2.4), (67.6, 81.5, -13, 0, 2.2)], ASIDE),
])
# The flap before the bowl and the edge over the lobe roll over into the bowl, and the lobe into the
# skin behind it, along some 4 mm (the sculpt has upright walls there, which are seen from the side
# as edges cut with a knife); the lobe goes over into the cheek, and the jaw below it into the
# hollow behind it. (Where the lower edge of the lobe runs out into the cheek the sculpt has a pit: it is filled before that.)
y = evened(evened(y, F, (66.5, 79, 0), 6.5, 24), F, (62, 65, -6), 6, 20)
y = drawn(y, [([(57.2, 60.5, -2.5, 0.6, 2.6), (58.0, 61.5, 0.5, 1.8, 2.8), (59.2, 61.8, 3.4, 1.9, 3.0), (60.4, 61.0, 7.5, 0, 3.0)], ASIDE)])
y = evened(evened(y, F, (61.5, 62, 5), 4.5, 14), F, (59.5, 58, 4), 7, 25)
print('step three:', off(y))
np.savez(work('fit.npz'), ball=BALL, br=BALL_R, v2=y, f2=F, id2=IDS)
