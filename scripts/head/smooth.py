# What fit.py draws with: smooth curves through places, a height told by rows, and the skin of
# half a head as a thin plate that bends as little as it can.
import numpy as np
import scipy.sparse as sparse
from scipy.sparse.linalg import splu


class Curve:
    """
    Through all the places, y over x (y may have several columns). As a beam would lie, its ends
    free ('beam'), or never higher or lower than the places on either side ('mono').
    """
    def __init__(self, x, y, kind='mono'):
        order = np.argsort(np.asarray(x, float))
        self.x, self.y = np.asarray(x, float)[order], np.asarray(y, float)[order]
        n, h = len(self.x), np.diff(self.x)
        hh = h if self.y.ndim == 1 else h[:, None]
        d = np.diff(self.y, axis=0) / hh
        if kind == 'mono':
            m = np.zeros_like(self.y)
            w1, w2 = 2 * hh[1:] + hh[:-1], hh[1:] + 2 * hh[:-1]
            with np.errstate(divide='ignore', invalid='ignore'):
                m[1:-1] = np.where(d[:-1] * d[1:] > 0, (w1 + w2) / (w1 / d[:-1] + w2 / d[1:]), 0)
            m[0], m[-1] = d[0], d[-1]
        else:
            A, b = np.zeros((n, n)), np.zeros_like(self.y)
            A[0, :2], b[0] = (2, 1), 3 * d[0]
            A[-1, -2:], b[-1] = (1, 2), 3 * d[-1]
            for i in range(1, n - 1):
                A[i, i - 1:i + 2] = h[i], 2 * (h[i - 1] + h[i]), h[i - 1]
                b[i] = 3 * (h[i] * d[i - 1] + h[i - 1] * d[i])
            m = np.linalg.solve(A, b)
        self.m = m

    def __call__(self, q):
        q = np.asarray(q, float)
        i = np.clip(np.searchsorted(self.x, q) - 1, 0, len(self.x) - 2)
        h = self.x[i + 1] - self.x[i]
        t = np.clip((q - self.x[i]) / h, 0, 1)
        if self.y.ndim == 2:
            h, t = h[..., None], t[..., None]
        t2, t3 = t * t, t * t * t
        return (2 * t3 - 3 * t2 + 1) * self.y[i] + (t3 - 2 * t2 + t) * h * self.m[i] + (3 * t2 - 2 * t3) * self.y[i + 1] + (t3 - t2) * h * self.m[i + 1]


class Loop:
    """a smooth curve through places that closes on itself; one step of its parameter leads from each place to the next"""
    def __init__(self, y):
        self.y = np.asarray(y, float)
        n = len(self.y)
        A = 4 * np.eye(n) + np.roll(np.eye(n), 1, 1) + np.roll(np.eye(n), -1, 1)
        self.m = np.linalg.solve(A, 3 * (np.roll(self.y, -1, 0) - np.roll(self.y, 1, 0)))

    def __call__(self, q):
        q = np.asarray(q, float)
        i = np.floor(q).astype(int)
        a, b, t = i % len(self.y), (i + 1) % len(self.y), (q - i)[..., None]
        t2, t3 = t * t, t * t * t
        return (2 * t3 - 3 * t2 + 1) * self.y[a] + (t3 - 2 * t2 + t) * self.m[a] + (3 * t2 - 2 * t3) * self.y[b] + (t3 - t2) * self.m[b]


class Table:
    """a depth over height and breadth, the same on both sides of x = 0, from rows: height -> its values at the breadths xs"""
    def __init__(self, rows, xs, step=0.5):
        heights, xs = np.array(sorted(rows)), np.asarray(xs, float)
        self.low, self.step = heights[0], step
        across = [Curve(np.r_[-xs[:0:-1], xs], np.r_[rows[y][:0:-1], rows[y]], 'beam')(np.arange(0, xs[-1] + 1e-9, step)) for y in heights]
        self.z = Curve(heights, across, 'beam')(np.arange(heights[0], heights[-1] + 1e-9, step))

    def __call__(self, y, x):
        z = self.z
        u = np.clip((np.asarray(y, float) - self.low) / self.step, 0, len(z) - 1.0001)
        v = np.clip(np.abs(np.asarray(x, float)) / self.step, 0, z.shape[1] - 1.0001)
        i, j = u.astype(int), v.astype(int)
        a, b = u - i, v - j
        return (z[i, j] * (1 - b) + z[i, j + 1] * b) * (1 - a) + (z[i + 1, j] * (1 - b) + z[i + 1, j + 1] * b) * a


class Plate:
    """
    The skin of the half on the figure's left, its points v (n x 3) and its four-sided faces f; the
    other half is its image. What is kept, or taken off, is how much it bends at each point: the sum
    over its neighbours of how far they lie off, weighed by the cotangents of the angles between.
    """
    def __init__(self, v, f):
        self.n, self.mid = len(v), np.abs(v[:, 0]) < 1e-6
        e, count = np.unique(np.sort(np.concatenate([f[:, [k, (k + 1) % 4]] for k in range(4)]), axis=1), axis=0, return_counts=True)
        edge = e[count == 1]
        self.open = np.zeros(self.n, bool)                      # its free edge; the middle line is not one
        self.open[edge[~(self.mid[edge[:, 0]] & self.mid[edge[:, 1]])].ravel()] = True
        # (each face cut both ways: so no direction is before the other)
        self.tris = np.concatenate([f[:, k] for k in ([0, 1, 2], [0, 2, 3], [0, 1, 3], [1, 2, 3])])

    def bending(self, x):
        """the sum over the neighbours at each point, for what is even across the middle (y, z) and for what is odd (x), and the area of each point"""
        T, n, mid = self.tris, self.n, self.mid
        A, B, C = (x[T[:, k]] for k in range(3))
        area = np.linalg.norm(np.cross(B - A, C - A), axis=1) + 1e-9
        cot = [((q - p) * (r - p)).sum(1) / area for p, q, r in ((A, B, C), (B, C, A), (C, A, B))]
        I = np.concatenate([T[:, k] for k in (1, 2, 2, 0, 0, 1)])
        J = np.concatenate([T[:, k] for k in (2, 1, 0, 2, 1, 0)])
        W = 0.25 * np.concatenate([cot[k] for k in (0, 0, 1, 1, 2, 2)])
        W = np.minimum(np.maximum(W, 1e-3 * np.abs(W).mean()), 20)
        own = np.zeros(n)
        for k in range(3):
            np.add.at(own, T[:, k], area / 12)
        # on the middle line everything counts twice: the other half has the same there
        K = sparse.diags(np.where(mid, 2.0, 1.0)) @ sparse.csr_matrix((W, (I, J)), shape=(n, n))
        whole = sparse.diags(np.asarray(K.sum(1)).ravel())
        return (K - whole).tocsr(), (K @ sparse.diags((~mid).astype(float)) - whole).tocsr(), np.where(mid, 2 * own, own)

    def settle(self, x, keep, wants, tie):
        """
        Where the points come to rest that are at x: each keeps so much of its bending (keep), the
        wants draw some of them somewhere (numbers, places, how firmly, for all axes or for each),
        and all are held where they are ever so little (tie).
        """
        hold, pull = np.full((self.n, 3), float(tie)), x * tie
        for ids, to, firm in wants:
            firm = np.broadcast_to(np.asarray(firm, float), (len(ids), 3)) if np.ndim(firm) < 2 else firm
            np.add.at(hold, ids, firm)
            np.add.at(pull, ids, np.asarray(to, float) * firm)
        even, odd, own = self.bending(x)
        stiff = np.where(self.open, 0, 1.0)
        out = x.copy()
        for k, L in enumerate((odd, even, even)):
            A = (L.T @ sparse.diags(stiff / own) @ L + sparse.diags(hold[:, k])).tocsc()
            b = L.T @ (stiff * keep * (L @ x[:, k]) / own) + pull[:, k]
            free = np.where(~self.mid)[0] if k == 0 else np.arange(self.n)
            out[free, k] = splu(A[free][:, free], permc_spec='MMD_AT_PLUS_A', options=dict(SymmetricMode=True), diag_pivot_thresh=0.0).solve(b[free])
        out[self.mid, 0] = 0
        return out
