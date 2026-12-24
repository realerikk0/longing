# The hand as it hangs at rest: the base's, bent at its joints from the spread hand of the sculpt to a
# relaxed one, made slender, and laid with its open end on the figure's forearm.
#
#   HAND_WORK=<work> python3 scripts/hand/pose.py      reads female.npz and forearm.txt (forearm.ts), writes hand.npz
#
# In this order: forearm.ts, pose.py, under.py (its numbers go into upperShape.ts by hand), then
# forearm.ts, pose.py and bake.py once more: what lies under the hand has changed the arm it is laid on.
#
# The bones turn the skin as they would on the page, blended smoothly over the joints. What such
# blending does to a bent joint (it caves in on one side and is pinched on the other) is mended by what
# is known as delta mush: the sculpt is smoothed, and what the smoothing took off it is kept, for each
# place as it lies in its own skin; the bent hand is smoothed as much, and that is put back on.
#
# Frame of the result: millimetres from the middle of the wrist on a figure of the survey's stature
# (times LEN on the page): d toward the fingertips, t toward the thumb, b out of the back of the hand.
import numpy as np
import scipy.sparse as sparse
from scipy.spatial import cKDTree

from base import FINE, JOINTS, QUADS, WRIST, work

LEN = 1.660 / 1.578                                             # the figure's stature over the survey's (upperShape.ts)
DEG = np.pi / 180
N = len(FINE)

# ---- the pose
SCALE = 0.925 / LEN                                             # the whole of it
SLENDER = {'finger': 0.95, 'thumb': 0.93, 'palm': 0.99}         # and across the bones besides
# and how much fuller than that each finger is along its length: at its knuckle, half way to the next joint,
# there, and so on to its end. The fingers of the sculpt are thinner than its palm is broad (three quarters of
# it at the middle joints together, where people have four fifths), waisted between their joints, and at their
# roots so thin that daylight shows between them even when they are laid together
FULL = [(1.0, 1.0, 1.0, 1.15, 1.06, 1.06, 1.05), (1.04, 1.18, 1.08, 1.14, 1.09, 1.10, 1.06), (1.04, 1.20, 1.08, 1.14, 1.09, 1.10, 1.06),
        (1.04, 1.16, 1.08, 1.14, 1.09, 1.10, 1.06), (1.04, 1.16, 1.09, 1.14, 1.10, 1.11, 1.07)]
ASIDE, DROOP = -7.5, 4.0                                        # the hand turned at the wrist: toward the little finger, toward the palm
# each finger: how far aside it points (+ toward the thumb), and how far each of its bones is bent
# toward the palm from the line of the hand
FINGER = {1: (-4.6, (12, 29, 39)), 2: (0.2, (13, 31, 42)), 3: (4.2, (14, 34, 46)), 4: (11.8, (11.5, 33, 47))}
# the thumb: the way each of its bones goes (toward the fingertips, toward the thumb's side, out of the
# palm), and how far it is turned about itself, so that its pad faces the fingers
THUMB = (((0.925, 0.255, 0.175), 14), ((0.975, -0.02, 0.05), 18), ((0.975, -0.16, 0.0), 20))


# ---- how the skin hangs together
E = np.concatenate([QUADS[:, [0, 1]], QUADS[:, [1, 2]], QUADS[:, [2, 3]], QUADS[:, [3, 0]]])
E = np.unique(np.sort(E, axis=1), axis=0)
NEAR = sparse.csr_matrix((np.ones(2 * len(E)), (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), shape=(N, N))
COUNT = np.asarray(NEAR.sum(1)).ravel()
MEAN = sparse.diags(1 / COUNT) @ NEAR
_e = np.sort(np.concatenate([QUADS[:, [0, 1]], QUADS[:, [1, 2]], QUADS[:, [2, 3]], QUADS[:, [3, 0]]]), axis=1)
_u, _c = np.unique(_e, axis=0, return_counts=True)
RIM = np.unique(_u[_c == 1])                                    # the open end


def smooth(x, share, times):
    """each place drawn toward the mean of its neighbours: `share` of the way (per place), so many times"""
    s = np.broadcast_to(np.asarray(share, float), (N,))[:, None]
    for _ in range(times):
        x = x + s * (MEAN @ x - x)
    return x


def normals(p):
    a, b, c, d = (p[QUADS[:, k]] for k in range(4))
    n = np.zeros_like(p)
    f = np.cross(d - b, c - a)                                  # (d, t, b is a left-handed frame)
    for k in range(4):
        np.add.at(n, QUADS[:, k], f)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def about(axis, angle):
    """a turn about an axis"""
    x, y, z = unit(axis)
    K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(angle) * K + (1 - np.cos(angle)) * K @ K


def onto(a, b):
    """the least turn that takes one way to another"""
    a, b = unit(a), unit(b)
    c = np.cross(a, b)
    s = np.linalg.norm(c)
    return np.eye(3) if s < 1e-9 else about(c, np.arctan2(s, a @ b))


def segment(p, a, b):
    """how far places are from a bone, and how far along it they lie (0 to 1, and beyond)"""
    u = b - a
    s = (p - a) @ u / (u @ u)
    return np.linalg.norm(p - a - np.clip(s, 0, 1)[:, None] * u, axis=1), s


# ---- whose the skin is: bone 0 the forearm, 1 the hand, 2 + 3 f + k the bone k of finger f
BONES = 2 + 15


def weigh():
    p = FINE
    palm = np.stack([segment(p, WRIST + [8, 0, 0], JOINTS[f, 0])[0] for f in range(1, 5)], 1).min(1)
    fingers = np.stack([np.stack([segment(p, JOINTS[f, k], JOINTS[f, k + 1])[0] for k in range(3)], 1).min(1) for f in range(5)], 1)
    of = fingers[:, 1:].argmin(1) + 1
    W = np.zeros((N, BONES))
    bone = np.ones(N, int)
    # beyond the knuckles the skin is the nearest finger's
    for f in range(1, 5):
        u = unit(JOINTS[f, 1] - JOINTS[f, 0])
        here = (of == f) & ((p - JOINTS[f, 0]) @ u > 0)
        bone[here] = 2 + 3 * f
        for k in (1, 2):
            v = unit(unit(JOINTS[f, k] - JOINTS[f, k - 1]) + unit(JOINTS[f, k + 1] - JOINTS[f, k]))
            bone[here & ((p - JOINTS[f, k]) @ v > 0)] = 2 + 3 * f + k
    # the ball of the thumb is the thumb's
    near = segment(p, JOINTS[0, 0], JOINTS[0, 1])[0]
    thumb = (fingers[:, 0] < fingers[:, 1:].min(1)) & (fingers[:, 0] < palm + 1.0)
    bone[thumb] = 2
    for k in (1, 2):
        v = unit(unit(JOINTS[0, k] - JOINTS[0, k - 1]) + unit(JOINTS[0, k + 1] - JOINTS[0, k]))
        bone[thumb & ((p - JOINTS[0, k]) @ v > 0)] = 2 + k
    bone[p[:, 0] < WRIST[0]] = 0
    W[np.arange(N), bone] = 1
    # how softly one goes over into the next, millimetres: widely at the wrist and about the ball of the
    # thumb, less at the knuckles, least at the last joints
    soft = np.full(N, 6.0)
    for f in range(1, 5):
        for k, w in ((1, 3.4), (2, 2.8)):
            dist = np.linalg.norm(p - JOINTS[f, k], axis=1)
            soft = np.where((of == f) & (fingers[:, f] < 14), soft + (w - soft) * np.exp(-(dist / 14) ** 4), soft)
    soft = np.where(thumb & (bone > 2), 4.5, soft)
    soft = np.maximum(soft, 10.0 * np.exp(-(near / 26) ** 4) * (bone <= 2))
    soft = np.maximum(soft, 9.0 * np.exp(-((p[:, 0] - WRIST[0]) / 22) ** 4))
    soft = smooth(soft[:, None], 1, 60)[:, 0]
    most = soft.max()
    W = smooth(W, (soft / most) ** 2, int(np.ceil(most ** 2 / 0.2)))
    return W / W.sum(1, keepdims=True)


W = weigh()

# ---- the sculpt made younger: of what stands out on the back of the hand within a finger's breadth, the
# tendons and the hollows between them, so much is taken away; and the creases of the fold between thumb and
# forefinger, which the spread thumb had drawn, and two pits between the last two bones of the palm are gone
EVEN = 0.25


def soften():
    p, back = FINE, normals(FINE)[:, 2]
    dorsal = (np.clip(back / 0.5, 0, 1) * np.clip((p[:, 0] + 118) / 20, 0, 1) * np.clip((-8 - p[:, 0]) / 16, 0, 1) * np.clip((34 - p[:, 1]) / 10, 0, 1))[:, None]
    web = np.exp(-(np.linalg.norm((p - [-52, 34, 4]) / [17, 13, 17], axis=1) ** 4))[:, None]
    pits = np.exp(-(segment(p, np.array([-77, -28.5, 23.5]), np.array([-42, -34, 19.5]))[0] / 8) ** 4)
    dorsal, web = smooth(dorsal, 1, 40), smooth(web, 1, 40)
    wide = smooth(p, 1, 220)
    return p + (wide - p) * EVEN * dorsal + (smooth(p, web[:, 0], 160) - p) + (smooth(p, 0.9 * pits, 120) - p)


def fill(p):
    """each finger as much fuller as FULL says, out from the line of its bones"""
    out = p.copy()
    for f in range(5):
        J, own = JOINTS[f], W[:, 2 + 3 * f:5 + 3 * f].sum(1)
        far = np.stack([segment(p, J[k], J[k + 1])[0] for k in range(3)], 1)
        k = far.argmin(1)
        a, u = J[k], (J[1:] - J[:-1])[k]
        t = np.clip(((p - a) * u).sum(1) / (u * u).sum(1), 0, 1)
        more = np.interp(k + t, np.arange(7) / 2, FULL[f]) - 1
        out += (p - a - t[:, None] * u) * (own * more)[:, None]
    return out


# In the spread hand the bones of the palm are spread as well. In the hand at rest those of the ring and the
# little finger lie nearer to the middle one, by so much at their knuckles and less toward the wrist, millimetres of the base
CLOSED = np.array([0, 0, 0, 1.2, 2.4])


def close(p):
    line = np.stack([segment(p, WRIST + [8, 0, 0], JOINTS[f, 0])[0] for f in range(1, 5)], 1)
    own = np.stack([W[:, 2 + 3 * f:5 + 3 * f].sum(1) for f in range(5)], 1)
    palm = np.zeros((N, 5))
    palm[np.arange(N), 1 + line.argmin(1)] = 1
    own += (1 - own.sum(1, keepdims=True)) * smooth(palm, 1, 150)
    p = p.copy()
    p[:, 1] += own @ CLOSED * np.clip((p[:, 0] - WRIST[0]) / (JOINTS[4, 0, 0] - WRIST[0]), 0, 1)
    return p


def ends(p):
    """The fold about each nail and the nail's free edge made softer: in the sculpt they stand out so sharply
    that at the size the page has them they read as a cap; the page draws them besides (render/nails.ts)"""
    near = np.min([np.linalg.norm(FINE - JOINTS[f, 3], axis=1) for f in range(5)], axis=0)
    root = np.min([np.linalg.norm(FINE - JOINTS[f, 3] - 12 * unit(JOINTS[f, 2] - JOINTS[f, 3]), axis=1) for f in range(5)], axis=0)
    return smooth(smooth(p, 0.6 * np.clip((17 - near) / 5, 0, 1), 4), 0.7 * np.clip((9 - root) / 3, 0, 1), 6)


SCULPT = close(fill(ends(soften())))

# ---- where the bones go
S = SCALE
to_arm = onto(unit([48.0, 1.6, -1.8]), [1, 0, 0])
hand = about([0, 0, 1], ASIDE * DEG) @ about([0, 1, 0], DROOP * DEG)


def stretch(axis, along, across):
    """longer or thinner about an axis"""
    a = unit(axis)
    return across * np.eye(3) + (along - across) * np.outer(a, a)


TURN, FROM, TO = np.zeros((BONES, 3, 3)), np.zeros((BONES, 3)), np.zeros((BONES, 3))
TURN[0], FROM[0] = to_arm * S, WRIST
wide = SLENDER['palm']
TURN[1], FROM[1] = hand @ np.diag([1, wide, 1]) * S, WRIST
REST = np.zeros((5, 4, 3))                                      # the joints of the hand at rest
AXIS = np.zeros((5, 3))                                         # what each finger bends about: by a positive angle toward the palm (the frame is a left-handed one)
for f in range(5):
    in_ = np.array([0, CLOSED[f], 0])
    at = TURN[1] @ (JOINTS[f, 0] + in_ - WRIST)
    REST[f, 0] = at
    for k in range(3):
        base = JOINTS[f, k + 1] - JOINTS[f, k]
        if f == 0:
            way, roll = THUMB[k]
            to = unit([way[0], way[1], -way[2]])
            R = about(to, roll * DEG) @ onto(hand @ base, to) @ hand
        else:
            aside, bent = FINGER[f][0] * DEG, FINGER[f][1][k] * DEG
            to = np.array([np.cos(bent) * np.cos(aside), np.cos(bent) * np.sin(aside), -np.sin(bent)])
            R = onto(hand @ base, to) @ hand
        i = 2 + 3 * f + k
        TURN[i], FROM[i], TO[i] = R @ stretch(base, S, S * SLENDER['finger' if f else 'thumb']), JOINTS[f, k] + in_, at
        at = at + to * np.linalg.norm(base) * S
        REST[f, k + 1] = at
    if f:
        aside = FINGER[f][0] * DEG
        AXIS[f] = [np.sin(aside), -np.cos(aside), 0]
    else:
        # (toward its pad, which lies opposite its nail: that one faces aside in the sculpt)
        AXIS[f] = unit(np.cross(REST[0, 2] - REST[0, 1], TURN[3] @ [0.25, 0.9, 0.45]))

# ---- the skin with them
MUSH = np.full(N, 1.0)
soft = smooth(SCULPT, 0.8 * MUSH, 90)
n0 = normals(soft)
e0 = soft[NEAR.indices[NEAR.indptr[:-1]]] - soft
e0 -= n0 * (e0 * n0).sum(1, keepdims=True)
e0 /= np.linalg.norm(e0, axis=1, keepdims=True)
f0 = np.cross(n0, e0)
off = SCULPT - soft
off = np.stack([(off * e0).sum(1), (off * f0).sum(1), (off * n0).sum(1)], 1) * S

X = np.zeros((N, 3))
for i in range(BONES):
    X += W[:, i:i + 1] * ((SCULPT - FROM[i]) @ TURN[i].T + TO[i])
Y = smooth(X, 0.8 * MUSH, 90)
n1 = normals(Y)
e1 = Y[NEAR.indices[NEAR.indptr[:-1]]] - Y
e1 -= n1 * (e1 * n1).sum(1, keepdims=True)
e1 /= np.linalg.norm(e1, axis=1, keepdims=True)
f1 = np.cross(n1, e1)
HAND = Y + e1 * off[:, :1] + f1 * off[:, 1:2] + n1 * off[:, 2:]

# ---- the open end, on the forearm
rows = {}
for line in open(work('forearm.txt')):
    k, r = line.split(':')
    rows[float(k)] = [float(v) for v in r.split()]
ALONG = np.array(sorted(k for k in rows if k <= -16))
AROUND = np.array([rows[k] for k in ALONG]) / LEN


def forearm(d, angle):
    """how far out the skin of the figure's forearm is; past the last row it goes straight on"""
    u = np.clip((d * LEN - ALONG[0]) / (ALONG[1] - ALONG[0]), 0, len(ALONG) - 1.001)
    v = (angle / (2 * np.pi) % 1) * AROUND.shape[1]
    i, j = u.astype(int), v.astype(int)
    a, b, m = u - i, v - j, AROUND.shape[1]
    j %= m
    return (AROUND[i, j] * (1 - b) + AROUND[i, (j + 1) % m] * b) * (1 - a) + (AROUND[i + 1, j] * (1 - b) + AROUND[i + 1, (j + 1) % m] * b) * a


def ease(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# (on the side of the thumb the sculpt widens within a few millimetres past the wrist: that is drawn out into
# one sweep before the forearm is laid under it)
d, phi = HAND[:, 0], np.arctan2(HAND[:, 2], HAND[:, 1])
HAND = smooth(HAND, ease(-30.0, 0.0, d * LEN) * ease(46.0, 22.0, d * LEN) * ease(-0.6, 0.7, np.cos(phi)), 260)
d, r, phi = HAND[:, 0], np.hypot(HAND[:, 1], HAND[:, 2]), np.arctan2(HAND[:, 2], HAND[:, 1])
on = 1 - ease(-4.0, 30.0 - 6.0 * np.clip(np.cos(phi), 0, 1), d * LEN)
want = forearm(d, phi)
r = r + (want - r) * on
HAND = np.stack([d, r * np.cos(phi), r * np.sin(phi)], 1)
print('the end: the sculpt was off the forearm by', np.abs(want - np.hypot(HAND[:, 1], HAND[:, 2]))[d < -2].max().round(2))

if __name__ == '__main__':
    n = normals(HAND)
    # how near the fingers come to each other
    own = W[:, 2:].reshape(N, 5, 3).sum(2)
    for a, b in ((1, 2), (2, 3), (3, 4), (0, 1)):
        A, B = np.where(own[:, a] > 0.97)[0], np.where(own[:, b] > 0.97)[0]
        dist, j = cKDTree(HAND[B]).query(HAND[A])
        side = np.einsum('ij,ij->i', HAND[A] - HAND[B][j], n[B][j])
        gap = np.where((side < 0) & (dist < 6), -dist, dist)
        out = [f'{gap[m].min():.1f}' if m.any() else '-' for m in (np.abs(HAND[A, 0] - q) < 4 for q in range(84, 160, 8))]
        print('fingers', a, b, 'gap', *out, ' least', gap.min().round(2), 'at', HAND[A[gap.argmin()]].round(1))
    print('joints at rest\n', REST.round(1))
    print('length', (np.linalg.norm(np.diff(REST[2], axis=0), axis=1).sum() + REST[2, 0, 0]).round(1), 'of 173; tip', HAND[:, 0].max().round(1))
    m = np.abs(HAND[:, 0] - 75) < 1
    print('breadth and thickness at 75', np.ptp(HAND[m & (own[:, 0] < 0.3), 1]).round(1), np.ptp(HAND[m & (own[:, 0] < 0.3), 2]).round(1), 'of 74 and 26')
    np.savez(work('hand.npz'), hand=HAND, weights=W, rest=REST, axis=AXIS)
