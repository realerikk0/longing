# Soft strokes along the skin: what a modeller does with a thumb once the form stands. The plate of
# smooth.py carries what the points of the cage tell it, some 3 mm apart, evenly over all that lies
# between them; a crease or a ridge finer than that is pressed in, or drawn out, afterwards.
import numpy as np
import scipy.sparse as sparse


def way(places, step=0.25):
    """a smooth curve through places (rows of numbers, the first three of them x, y, z), told every so many millimetres"""
    p = np.asarray(places, float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p[:, :3], axis=0), axis=1))]
    m = np.zeros_like(p)
    # (the slope at each place: that of the parabola through it and the ones beside it)
    h, d = np.diff(s)[:, None], np.diff(p, axis=0) / np.diff(s)[:, None]
    m[1:-1] = (h[1:] * d[:-1] + h[:-1] * d[1:]) / (h[1:] + h[:-1])
    m[0], m[-1] = d[0], d[-1]
    q = np.linspace(0, s[-1], max(2, int(s[-1] / step) + 1))
    i = np.clip(np.searchsorted(s, q) - 1, 0, len(p) - 2)
    g = (s[i + 1] - s[i])[:, None]
    t = (q - s[i])[:, None] / g
    return (2 * t ** 3 - 3 * t ** 2 + 1) * p[i] + (t ** 3 - 2 * t ** 2 + t) * g * m[i] + (3 * t ** 2 - 2 * t ** 3) * p[i + 1] + (t ** 3 - t ** 2) * g * m[i + 1]


def beside(n, f):
    """which of the n points of the four-sided faces f are joined by an edge"""
    e = np.concatenate([f[:, [k, (k + 1) % 4]] for k in range(4)])
    near = sparse.csr_matrix((np.ones(2 * len(e)), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n))
    near.data[:] = 1
    return near


def normals(x, f, rounds=3):
    """which way the skin looks at each point of the four-sided faces f, evened out over a few rings of neighbours"""
    n = np.cross(x[f[:, 2]] - x[f[:, 0]], x[f[:, 3]] - x[f[:, 1]])
    N = np.zeros_like(x)
    for k in range(4):
        np.add.at(N, f[:, k], n)
    near = beside(len(x), f)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    for _ in range(rounds):
        N += near @ N
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    return N


def stroke(x, N, places, along=None):
    """
    How far each point goes under a stroke. A place of it is x, y, z, how far the skin goes there
    (out: more than nothing, in: less) and how wide it is (at that distance from the stroke a third
    of it is left). It goes the way it looks (N), or all of it one way (along).
    """
    w = way(places)
    out = np.zeros_like(x)
    low, high = w[:, :3].min(0) - 3 * w[:, 4].max(), w[:, :3].max(0) + 3 * w[:, 4].max()
    k = np.where(((x > low) & (x < high)).all(1))[0]
    r = np.linalg.norm(x[k][:, None] - w[None, :, :3], axis=2)
    j = r.argmin(1)
    much = w[j, 3] * np.exp(-(r[np.arange(len(k)), j] / w[j, 4]) ** 2)
    out[k] = much[:, None] * (N[k] if along is None else np.asarray(along, float) / np.linalg.norm(along))
    return out


def evened(x, f, place, wide, rounds):
    """the skin smoothed about a place, less and less over so many millimetres: so many times each point goes half the way to the middle of the ones beside it"""
    much = 0.5 * np.exp(-((x - place) ** 2).sum(1) / wide ** 2)[:, None]
    near = beside(len(x), f)
    near = sparse.diags(1 / np.maximum(1, np.asarray(near.sum(1)).ravel())) @ near
    for _ in range(rounds):
        x = x + much * (near @ x - x)
    return x
