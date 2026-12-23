# The coarse stand-in of the hand: the cones, the loft of the palm and the two balls that upperShape.ts
# has where the hand is. It is what the light and the cloth go by, so it has to lie inside the hand that is
# drawn and close under its skin. This finds its numbers and prints them as upperShape.ts writes them down.
#
#   HAND_WORK=<work> python3 scripts/hand/under.py      reads hand.npz (pose.py)
#
# Least squares: the distances of upperShape.ts, asked at the skin that is drawn, are to be DEEP there;
# where they are less the stand-in is too near the skin or outside, and that counts OUTSIDE times as much;
# where they are more it counts the more the further it is.
import numpy as np

from base import KEEP, NUMBER, OWN, cage, pair, sides, work
from pose import LEN

DEEP, OUTSIDE = 0.6, 8.0
SLIM = 1.0                                                      # KNOBS.slim of the figure (figure.ts)
W = SLIM / LEN * 1000                                           # what upperShape.ts writes times W, in millimetres here
GOT = np.load(work('hand.npz'))
REST = GOT['rest']
names = {('c', a) for f in KEEP for a in cage[f]} | {('e', pair(a, b)) for f in KEEP for a, b in sides(f)} | {('f', f) for f in KEEP}
at = np.array([OWN[NUMBER[k]] for k in names])
P, SHARE = GOT['hand'][at], GOT['weights'][at]
use = P[:, 0] > 3
P, SHARE = P[use], SHARE[use]
d, t, b = P.T


def smin(x, y, k):
    h = np.maximum(k - np.abs(x - y), 0) / k
    return np.minimum(x, y) - h * h * k * 0.25


def cone(p, a, b, r1, r2):
    ba, pa = b - a, p - a
    l2, rr = ba @ ba, r1 - r2
    a2, il2, y = l2 - rr * rr, 1 / l2, pa @ ba
    z = y - l2
    q = pa * l2 - ba * y[:, None]
    x2, y2, z2 = (q * q).sum(1), y * y * l2, z * z * l2
    k = np.sign(rr) * rr * rr * x2
    side = (np.sqrt(x2 * a2 * il2) + y * rr) * il2 - r1
    return np.where(np.sign(z) * a2 * z2 > k, np.sqrt(x2 + z2) * il2 - r2, np.where(np.sign(y) * a2 * y2 < k, np.sqrt(x2 + y2) * il2 - r1, side))


def ellipsoid(q, r):
    k0 = np.sqrt(((q / r) ** 2).sum(1)) + 1e-9
    return k0 * (k0 - 1) / np.sqrt(((q / r ** 2) ** 2).sum(1))


def curve(keys, x):
    """the smooth curve through keys of shapeKit.ts, at many places at once"""
    n, K = len(keys), keys
    i = np.clip(np.searchsorted(K[:, 0], x, side='left') - 1, 0, n - 2)
    h = K[i + 1, 0] - K[i, 0]
    u = np.clip((x - K[i, 0]) / h, 0, 1)
    lo, hi = np.maximum(i - 1, 0), np.minimum(i + 2, n - 1)
    m1 = (K[i + 1] - K[lo]) / (K[i + 1, 0] - K[lo, 0])[:, None]
    m2 = (K[hi] - K[i]) / (K[hi, 0] - K[i, 0])[:, None]
    u, h = u[:, None], h[:, None]
    return ((2 * u ** 3 - 3 * u ** 2 + 1) * K[i] + (u ** 3 - 2 * u ** 2 + u) * h * m1 + (-2 * u ** 3 + 3 * u ** 2) * K[i + 1] + (u ** 3 - u ** 2) * h * m2)[:, 1:]


def loft(keys, end):
    v = curve(keys, np.minimum(d, end))
    g = np.sqrt(np.maximum(0, 1 - (np.maximum(np.minimum(d, end) - (end - 7), 0) / 7) ** 2))
    r = np.maximum(v[:, 2:6] * g[:, None], 0.4)
    da, db = b - v[:, 0], t - v[:, 1]
    ra, rb, n = np.where(da > 0, r[:, 0], r[:, 1]), np.where(db > 0, r[:, 2], r[:, 3]), v[:, 6]
    aa, ab = np.abs(da / ra), np.abs(db / rb)
    pa, pb = aa ** n, ab ** n
    G = (pa + pb) ** (1 / n)
    gn = (pa + pb) / G
    off = (G - 1) / np.hypot(pa / np.maximum(aa, 1e-9) / ra / gn, pb / np.maximum(ab, 1e-9) / rb / gn)
    e = np.maximum(d - end, 0)
    return np.where(e > 0, np.where(off > 0, np.hypot(off, e), e), off)


# ---- what is looked for, as it is before
FOREARM = np.array([[-32.0, 0, 0, 0.0200 * W, 0.0195 * W, 0.0254 * W, 0.0254 * W, 2.3], [0, 0, 0, 0.0171 * W, 0.0169 * W, 0.0243 * W, 0.0243 * W, 2.5]])
AT = [14, 30, 48, 66, 80, 90, 97]
END = 101.0
start = {
    'palm': np.array([[1.0, 1.0, 10, 13, 28, 27, 2.6], [1.5, 2.0, 11, 14, 31, 30, 2.6], [0.5, 0.5, 10, 13, 33, 33, 2.8], [0, 0, 10, 12, 33, 34, 2.8], [-1, 0, 10, 11, 33, 32, 2.8], [-2, 0, 9, 10, 32, 26, 2.7], [-3, 2, 8, 9, 29, 18, 2.6]], float),
    'r': np.array([[13.0, 10, 8.5, 6.5], [8.2, 7.2, 6.4, 5.4], [8.4, 7.4, 6.6, 5.6], [8, 7, 6.2, 5.2], [7, 6.2, 5.5, 4.6]], float),
    'thenar': np.array([32.0, 20, -9, 26, 14, 12, 0.45, 0.0]),   # its middle, its half-axes, how far it is turned toward the thumb, and out of the palm
    'heel': np.array([36.0, -22, -8, 27, 10, 10, 0.0, 0.0]),
    'low': np.zeros((5, 4)),                                    # how far the cones run nearer to the pads than the bones turn about
}
WEB, WEB_THUMB, JOINT_K, BALLS = 4.0, 9.0, 1.6, (9.0, 8.0)


def pack(s):
    return np.concatenate([np.ravel(s[k]) for k in start])


def unpack(x):
    out, i = {}, 0
    for k, v in start.items():
        out[k] = x[i:i + v.size].reshape(v.shape)
        i += v.size
    return out


def turned(p, a, c):
    """into the frame of a ball that is turned by the angles a (toward the thumb) and c (out of the palm)"""
    u = np.array([np.cos(a) * np.cos(c), np.sin(a) * np.cos(c), -np.sin(c)])
    v = np.array([-np.sin(a), np.cos(a), 0])
    return np.stack([p @ u, p @ v, p @ np.cross(u, v)], 1)


def line(r, low):
    """where the cones run: the last place is drawn back from the finger's end by the radius it has there"""
    J = REST.copy()
    for f in range(5):
        u = np.diff(REST[f], axis=0)
        u /= np.linalg.norm(u, axis=1, keepdims=True)
        J[f, 3] = REST[f, 3] - u[2] * (r[f, 3] + DEEP)
        for k in range(4):
            v = u[max(k - 1, 0)] + u[min(k, 2)]
            J[f, k] += low[f, k] * np.cross(v / np.linalg.norm(v), GOT['axis'][f])
    return J


def distance(x):
    s = unpack(x)
    keys = np.vstack([FOREARM, np.c_[AT, s['palm']], np.r_[END, s['palm'][-1]]])
    a = loft(keys, END)
    a = smin(a, ellipsoid(P - [-4 / LEN, -0.0145 * W, 0.0085 * W], np.array([9, 8.5, 9]) / LEN), 12 / LEN)
    for k, w in (('thenar', BALLS[0]), ('heel', BALLS[1])):
        q = s[k]
        a = smin(a, ellipsoid(turned(P - q[:3], q[6], q[7]), q[3:6]), w)
    J, out = line(s['r'], s['low']), a
    for f in range(5):
        df = np.full(len(P), 1e9)
        for k in range(3):
            df = smin(df, cone(P, J[f, k], J[f, k + 1], s['r'][f, k], s['r'][f, k + 1]), JOINT_K)
        out = np.minimum(out, smin(a, df, WEB_THUMB if f == 0 else WEB))
    return out


x = pack(start)
first = x.copy()
lam = 1e-2
size = np.maximum(np.abs(first), 3.0)
low, high = first - 1e9, first + 1e9
for i in range(len(AT)):
    low[i * 7 + 6], high[i * 7 + 6] = 2.0, 3.6
for i in range(20):
    low[len(AT) * 7 + i] = 3.0
low[-20:], high[-20:] = -1.0, 3.0
def cost(y):
    r = distance(y) - DEEP
    w = np.where(r < 0, OUTSIDE, 1 + (r / 1.4) ** 2)
    return r, w, (w * r * r).sum() + 0.02 * (((y - first) / size * 10) ** 2).sum()
r, w, c = cost(x)
print('before:', 'outside', (r < -DEEP).mean().round(3), 'cost', round(c))
for step in range(60):
    J = np.stack([(distance(x + np.eye(len(x))[i] * 0.02) - DEEP - r) / 0.02 for i in range(len(x))], 1)
    ridge = 0.02 * (10 / size) ** 2
    A, g = J.T @ (J * w[:, None]) + np.diag(ridge), J.T @ (w * r) + ridge * (x - first)
    for _ in range(8):
        y = np.clip(x - np.linalg.solve(A + lam * np.diag(np.diag(A)), g), low, high)
        r2, w2, c2 = cost(y)
        if c2 < c:
            done = c - c2 < 1e-4 * c
            x, r, w, c, lam = y, r2, w2, c2, lam * 0.4
            break
        lam *= 4
    else:
        break
    if done and step > 5:
        break
far = r + DEEP
print('after', step, 'cost', round(c), 'outside', (far < 0).mean().round(3), 'the most', far.min().round(2), '; how deep under the skin: median', np.median(far).round(2), '95 % within', np.percentile(far, 95).round(2), 'most', far.max().round(2))
for lo, hi in ((3, 15), (15, 40), (40, 70), (70, 90), (90, 110), (110, 180)):
    m = (d > lo) & (d < hi)
    print(f'  {lo}..{hi}: outside {(far[m] < 0).mean():.3f}, least {far[m].min():.2f}, median {np.median(far[m]):.2f}, most {far[m].max():.2f} at {P[m][far[m].argmax()].round(0)}')
s = unpack(x)
m = lambda v: ', '.join(f'{q / 1000:.5f}'.rstrip('0') if abs(q) > 1e-9 else '0' for q in v)
print('palm: d, out, forward, radius outward, inward, forward, back, exponent')
for k, row in zip(AT, s['palm']):
    print(f'      [{k / 1000:.3f}, {m(row[:6])}, {row[6]:.2f}],')
print('radii, and how far toward the pads')
for row, q in zip(s['r'], s['low']):
    print(f'    [{m(row)}], [{m(q)}],')
for k in ('thenar', 'heel'):
    q = s[k]
    print(k, 'middle (d, t, n)', m([q[0], q[1], -q[2]]), 'half-axes', m(q[3:6]), 'turned', q[6].round(3), q[7].round(3))
