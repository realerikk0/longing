# Writes the hand at rest (pose.py) out for the page: src/body/handCode.ts, which handModel.ts reads.
#
#   HAND_WORK=<work> python3 scripts/hand/bake.py [file]     the file: src/body/handCode.ts beside these scripts, if none is named
#
# It holds
# - the mesh: the vertices of the cage and the points between them, each told by how far it lies off the
#   mean of its neighbours as the page will have them (so that errors do not add up). The middles of the
#   edges and of the faces are drawn everywhere; the finest points where the others stray from the skin,
#   and on the nails;
# - the bones each vertex of the cage follows and how much (what lies between them follows the same);
# - for each finger the joints of the hand at rest, and the way from a place to its nail.
import base64
import os
import sys

import numpy as np

from base import FINE, JOINTS, KEEP, NUMBER, OWN, QUADS, cage, pair, sides, work
from pose import LEN, NEAR, normals

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '..', 'src', 'body', 'handCode.ts')
GOT = np.load(work('hand.npz'))
HAND, WEIGHTS, REST, AXIS = GOT['hand'], GOT['weights'], GOT['rest'], GOT['axis']
# (the skin goes on 31 mm before the wrist, 30 mm under the edge of the sleeve: upperMesh.ts, TOP.cuff and UNDER)
KEEP = [f for f in KEEP if max(HAND[OWN[a], 0] for a in cage[f]) * LEN > -31]


def at(name):
    return OWN[NUMBER[name]]


# ---- the nails, as the sculpt has them: seen straight from above, the middle of the nail's root and of its
# free edge and half its breadth, in millimetres of the base from a place 8 mm short of the finger's end:
# aside, root, end, half the breadth. (They are cut short: the ends of the fingers, made softer in pose.py,
# lie a millimetre further back)
NAIL = {0: (1.0, -4.3, 8.0, 5.5), 1: (0.9, -4.3, 6.5, 4.4), 2: (0.1, -4.8, 6.6, 4.6), 3: (-0.4, -5.0, 6.6, 3.9), 4: (0.3, -3.4, 6.7, 3.5)}
SEEN = {0: (0.25, 0.9, 0.45), 1: (0, 0, 1), 2: (0, 0, 1), 3: (0, 0, 1), 4: (0, -0.45, 1)}   # about which way it faces


def nails():
    """for each finger two rows that give the place on its nail of a place on the skin: across and along, 1 at its edges; and the way out of it"""
    out, n0, n1 = [], normals(FINE), normals(HAND)
    for f in range(5):
        a = JOINTS[f, 3] - JOINTS[f, 2]
        a /= np.linalg.norm(a)
        n, c = np.array(SEEN[f], float), JOINTS[f, 3] - 8 * a
        for _ in range(5):
            n -= a * (n @ a)
            n /= np.linalg.norm(n)
            n = n0[(np.linalg.norm(FINE - c, axis=1) < 10) & (n0 @ n > 0.86)].mean(0)
        n -= a * (n @ a)
        n /= np.linalg.norm(n)
        u, (aside, root, end, half) = np.cross(a, n), NAIL[f]
        across, along = ((FINE - c) @ u - aside) / half, ((FINE - c) @ a - (root + end) / 2) / ((end - root) / 2)
        on = (np.hypot(across, along) < 1.25) & (n0 @ n > 0.3) & (np.linalg.norm(FINE - c, axis=1) < 14)
        A = np.c_[HAND[on], np.ones(on.sum())]
        rows = [np.linalg.lstsq(A, w[on], rcond=None)[0] for w in (across, along)]
        miss = [np.abs(A @ r - w[on]).max() for r, w in zip(rows, (across, along))]
        face = n1[on & (np.hypot(across, along) < 0.8)].mean(0)
        face /= np.linalg.norm(face)
        print('nail', f, 'points', on.sum(), 'told to within', np.round(miss, 3), 'breadth', round(2 / np.linalg.norm(rows[0][:3]) * LEN, 1), 'length', round(2 / np.linalg.norm(rows[1][:3]) * LEN, 1), 'mm')
        out.append((rows[0], rows[1], face, on))
    return out


NAILS = nails()

# ---- which faces are drawn with the finest points
OUT_OF = normals(HAND)


def stray(f):
    """how far the coarser faces are off the skin, millimetres"""
    def off(name, *near):
        i = at(name)
        return abs((HAND[i] - np.mean([HAND[at(k)] for k in near], axis=0)) @ OUT_OF[i])
    mid = ('f', f)
    return max(max(off(('q', a, b), ('c', a), ('e', pair(a, b))), off(('s', f, pair(a, b)), ('e', pair(a, b)), mid), off(('t', f, a), ('c', a), mid)) for a, b in sides(f))


nail = np.zeros(len(FINE), bool)
for _, _, _, on in NAILS:
    nail |= on
STRAY = np.array([stray(f) for f in KEEP])
ON_NAIL = np.array([nail[[at(('c', a)) for a in cage[f]] + [at(('f', f))]].any() for f in KEEP])
MIDDLE = np.array([HAND[at(('f', f))] for f in KEEP])
FINEST = ON_NAIL | ((STRAY > 0.20) & (MIDDLE[:, 0] > 2))
print('faces drawn finest', FINEST.sum(), 'of', len(KEEP), '; the others stray by up to', STRAY[~FINEST].max().round(3), 'mm; on nails', ON_NAIL.sum())

# ---- the points in the order handModel.ts makes them
ORDER = {}
for f in KEEP:
    for a, _ in sides(f):
        ORDER.setdefault(('c', a), len(ORDER))
CAGE = len(ORDER)
for f in KEEP:
    for a, b in sides(f):
        ORDER.setdefault(('e', pair(a, b)), len(ORDER))
    ORDER.setdefault(('f', f), len(ORDER))
COARSE = len(ORDER)
for f, fine in zip(KEEP, FINEST):
    if fine:
        for a, b in sides(f):
            for name in (('q', a, b), ('q', b, a), ('s', f, pair(a, b))):
                ORDER.setdefault(name, len(ORDER))
        for a, _ in sides(f):
            ORDER.setdefault(('t', f, a), len(ORDER))
NAMES = list(ORDER)
N = len(NAMES)
X = np.array([HAND[at(k)] for k in NAMES])


def neighbours(name):
    """the points on whose mean a point is told"""
    kind, rest = name[0], name[1:]
    if kind == 'e':
        return [('c', a) for a in rest[0]]
    if kind == 'f':
        return [('e', pair(a, b)) for a, b in sides(rest[0])]
    if kind == 'q':
        return [('c', rest[0]), ('e', pair(*rest))]
    if kind == 's':
        return [('e', rest[1]), ('f', rest[0])]
    f, a = rest
    return [('q', a, b) if a == p else ('q', a, p) for p, b in sides(f) if a in (p, b)] + [('s', f, pair(p, b)) for p, b in sides(f) if a in (p, b)]


# (hundredths of a millimetre, but fortieths for the middles of edges and faces, which lie further off)
STEPS = np.where((np.arange(N) < CAGE) | (np.arange(N) >= COARSE), 0.01, 0.025)
told, have = np.zeros((N, 3), int), np.zeros((N, 3))
for i, name in enumerate(NAMES):
    mean = np.mean([have[ORDER[k]] for k in neighbours(name)], axis=0) if i >= CAGE else np.zeros(3)
    told[i] = np.round((X[i] - mean) / STEPS[i])
    if i >= CAGE:
        told[i] = np.clip(told[i], -127, 127)
    have[i] = mean + told[i] * STEPS[i]
print('points: cage', CAGE, 'between', COARSE - CAGE, 'finest', N - COARSE, 'together', N, '; told to within', np.abs(have - X).max().round(4), 'mm')

# ---- the bones: of a vertex of the cage the three it follows most, in two hundred and fifty-fifths
who = []
for name in NAMES[:CAGE]:
    w = WEIGHTS[at(name)]
    best = [b for b in np.argsort(-w)[:3] if w[b] > 0.012]
    q = np.round(w[best] / w[best].sum() * 255).astype(int)
    q[0] += 255 - q.sum()
    who += [len(best)] + [v for b, s in zip(best, q) for v in (int(b), int(s))]

# ---- what is written
face_no = np.array([[ORDER[('c', a)] for a in cage[f]] for f in KEEP], np.uint16)
parts = {
    'cage': told[:CAGE].astype('<i2').tobytes(),
    'faces': face_no.astype('<u2').tobytes(),
    'fine': np.packbits(FINEST, bitorder='little').tobytes(),
    'mid': told[CAGE:COARSE].astype(np.int8).tobytes(),
    'small': told[COARSE:].astype(np.int8).tobytes(),
    'bones': bytes(who),
}
where, blob = {}, b''
for k, b in parts.items():
    blob += b'\0' * (-len(blob) % 2)
    where[k] = [len(blob), len(b)]
    blob += b
text = base64.b64encode(blob).decode()


def row(v, digits):
    return '[' + ', '.join(f'{x:.{digits}f}'.rstrip('0').rstrip('.') if digits else str(int(x)) for x in np.asarray(v).tolist()) + ']'


lines = ['// The hand of the figure at rest, written by scripts/hand/bake.py: not to be edited by hand. handModel.ts reads it.',
         '//',
         '// It is the hand of "Body Female - Realistic" by Dan Ulrich out of the Human Base Meshes of Blender',
         '// Studio, version 1.4.1 (https://www.blender.org/download/demo-files/#assets), which are given to the',
         '// public domain (CC0), brought from the spread hand of the sculpt into a relaxed one.',
         '//',
         '// Millimetres on a figure of the survey\'s stature, from the middle of the wrist: toward the fingertips,',
         '// toward the thumb, out of the back of the hand.',
         '',
         f'export const HAND_COUNT = {{ cage: {CAGE}, mid: {COARSE - CAGE}, small: {N - COARSE}, faces: {len(KEEP)} }};',
         '/** the joints of each finger at rest, thumb first: where it begins, its two joints, and where it ends */',
         'export const HAND_JOINTS = [']
lines += ['  [' + ', '.join(row(p, 1) for p in REST[f]) + '],' for f in range(5)]
lines += ['];', '/** what the joints of each finger bend about */', 'export const HAND_AXES = [' + ', '.join(row(a, 4) for a in AXIS) + '];',
          '/** for each finger: what to multiply a place with (and then 1) to have where on its nail it lies, across and along it, in half breadths and half lengths; and the way the nail faces */',
          'export const HAND_NAILS = [']
lines += ['  [' + ', '.join(row(v, 5) for v in (a, b, n)) + '],' for a, b, n, _ in NAILS]
lines += ['];', '/** where in the code each part begins, and how long it is, bytes */',
          'export const HAND_AT = { ' + ', '.join(f'{k}: {v}' for k, v in where.items()) + ' };',
          'export const HAND_CODE = `']
width = 150
lines[-1] += text[:width]
lines += [text[i:i + width] for i in range(width, len(text), width)]
lines[-1] += '`;'
open(OUT, 'w').write('\n'.join(lines) + '\n')
print('written', OUT, len(blob), 'bytes,', os.path.getsize(OUT), 'as text;', {k: v[1] for k, v in where.items()})
