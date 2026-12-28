# The face moved on from the one fit.py bends the sculpt to, to the one she is to have.
#
#   python3 face.py <headCode.ts as bake.py wrote it> <headCode.ts to write>
#
# fit.py lays the sculpt on measures of a face. The pictures she is made after now (they are not in
# this repository) show the same face but for a few places, none of them off by more than 2.7
# millimetres: there the points are moved here, by amounts measured on those pictures (a head-on
# portrait and a true profile, laid on pictures of this head: from before with the middles of the
# irises on each other, a circle fitted to the rim of each; from the side with the tip of the nose
# and the outline). What is moved:
# - the lower lid lies lower on the eye under the iris, and as it was at both corners: the eye is rounder;
# - the lids meet a millimetre and a half nearer to the iris at the outer end: the lower one comes up
#   to the upper one over its last five millimetres, and the upper one stays as the sculpt has it;
# - the mouth is a little narrower and does not smile: the line its lips meet on is all but level, where
#   its corners stood two millimetres over its middle; the lips are fuller: the bow of the upper one
#   higher and deeper, and that lip higher toward the corners, the lower one deeper by a millimetre
#   and a half and further forward, with a hollow under it; the red of the upper lip is round across
#   its middle, where drawing the bow up had left a ridge, and the groove over the bow is as shallow
#   as the sculpt's;
# - the chin ends a millimetre higher and comes forward a little under that hollow;
# - the face is narrower by a good millimetre on either side from under the cheekbones to the angle of the jaw;
# - the root of the nose lies deeper, and its nostrils show less from before: their sills come up.
#   (sill: the back of a nostril's rim, by the lip)
# Everything is moved smoothly, and nothing below the chin's own under side: the neck, where the body
# takes over (headModel.ts: NECK_JOIN), stays as fit.py and neck.ts made it.
#
# Millimetres, in the frame of the head (src/body/headShape.ts). The head is written with what
# was done to it (pack.py: HEAD_FACE), so that it is not done twice.
import sys

import numpy as np

import pack

NAME = 'second'


def smooth(a, b, x):
    """0 at a, 1 at b, smoothly between (a may be the larger)"""
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bell(x, wide):
    return np.exp(-(x / wide) ** 2)


def zones(head):
    """what each point is part of: the most particular of the faces it lies on (as headModel.ts has it)"""
    z = np.zeros(head.n, int)
    for f in range(len(head.faces)):
        for i in pack.on_faces(head, [f]):
            z[i] = max(z[i], head.zone[f])
    return z


def off_line(P, L):
    """how far points are from a row of points joined up"""
    best = np.full(len(P), 1e9)
    for a, b in zip(L, L[1:]):
        u = b - a
        t = np.clip(((P - a) @ u) / (u @ u), 0, 1)
        best = np.minimum(best, np.linalg.norm(P - a - t[:, None] * u, axis=1))
    return best


def over(head, X, name):
    """a line of the face as a curve over x: height and depth at x (past its ends: as at them)"""
    p = X[pack.along(head, head.rows[name])]
    return (lambda x: np.interp(x, p[:, 0], p[:, 1])), (lambda x: np.interp(x, p[:, 0], p[:, 2])), p


def run(xs, values):
    """a smooth curve over x through these places (and level past the last)"""
    xs, values = np.asarray(xs, float), np.asarray(values, float)

    def at(x):
        x = np.clip(x, xs[0], xs[-1])
        i = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        # (the slopes: those of the chords to either side, none at the ends)
        slope = np.zeros(len(xs))
        slope[1:-1] = (values[2:] - values[:-2]) / (xs[2:] - xs[:-2])
        a, b = slope[i] * h, slope[i + 1] * h
        return (2 * t ** 3 - 3 * t ** 2 + 1) * values[i] + (t ** 3 - 2 * t ** 2 + t) * a + (-2 * t ** 3 + 3 * t ** 2) * values[i + 1] + (t ** 3 - t ** 2) * b
    return at


# ---- the lower lid
# The axis the lids of the sculpt turn about, its height at x; it lies at the depth of the middle of the eyeball.
# The lower lid is turned about it, and the lids are brought together about it in the outer corner. (The page turns
# them about one that is fitted to the two lines as they are after this: src/render/facePaint.ts, LID_AXIS.)
def lid_axis(x):
    return 100.17 - 0.0446 * np.maximum(0, 30.95 - x) ** 2 - 0.84 * np.exp(-((x - 43.61) / 2.35) ** 2)


# by how much its edge turns down under the iris, radians (1.55 mm there); from where to where along the eye:
# all of it from under the inner rim of the pupil to under the outer rim of the iris, none at the corners (at the
# inner one the rim of the upper lid runs round into it, and on the pictures the lid rises toward it from under the
# iris on: 0.75 mm higher 9 mm inward of the middle of the eye than it was with all of it from 7.6 mm inward on);
# and how far down the cheek the skin still goes with it, falling off as in a blink (LID_GIVES)
LOWER_LID = {'turn': 0.141, 'from': (19.5, 29.0), 'to': (36.5, 47.8), 'reach': 9.5, 'pow': 1.35}


def lower_lid(head, X, zone):
    L, ball = LOWER_LID, head.ball
    up_y, _, up = over(head, X, 'lidUp')
    low_y, _, low = over(head, X, 'lidDown')
    x, y = X[:, 0], X[:, 1]
    along = smooth(*L['from'], x) * smooth(L['to'][1], L['to'][0], x)
    near = (np.abs(x - ball[0]) < 34) & (np.abs(y - ball[1]) < 30) & (X[:, 2] > 35) & (along > 0)
    # the rim, and what lies behind it, goes all the way; of the skin, what lies below the edge, less and less
    rim = (zone >= 3) & (zone <= 4) & (y < (up_y(x) + low_y(x)) / 2)
    skin = (zone == 0) & (y < low_y(x) + 0.3)
    share = np.zeros(len(X))
    share[near & rim] = 1
    m = near & skin
    share[m] = np.clip(1 - off_line(X[m], low) / L['reach'], 0, 1) ** L['pow']
    a = L['turn'] * along * share
    c, s = np.cos(a), np.sin(a)
    q = X[:, 1:] - np.c_[lid_axis(x), np.full(len(X), ball[2])]
    out = X.copy()
    out[:, 1] = lid_axis(x) + c * q[:, 0] - s * q[:, 1]
    out[:, 2] = ball[2] + s * q[:, 0] + c * q[:, 1]
    # The lid lies on the ball: what has turned stays as far from the middle of the ball as it was. (The axis runs
    # 1 to 2 mm under that middle, and turned about it alone the rim stood off the ball by up to 0.3 mm more.)
    k = a != 0
    was = np.sqrt(np.maximum(np.sum((X[k] - ball) ** 2, axis=1) - (x[k] - ball[0]) ** 2, 1e-9))
    now = np.linalg.norm(out[k, 1:] - ball[1:], axis=1)
    out[k, 1:] = ball[1:] + (out[k, 1:] - ball[1:]) * (was / now)[:, None]
    return out


# ---- the outer corner of the eye
# The lids meet nearer to the iris at the outer end: 14 mm from the middle of the eye, not 15. The lower lid does it:
# its edge is turned up about the axis toward the upper one, the way it would shut, nothing of it up to `from` outward
# of the middle of the eye, all of it from `to` on (millimetres). The upper one stays as the sculpt has it: on the
# pictures the line of the upper lashes runs as the sculpt's does as far as it can be followed, 11 mm out, and the lower
# lid comes up to it in a bow over the last 5 mm. (`upper` is how much of the way the upper edge makes where the
# closing begins and in the corner, between the two places of `shared`: none. With three fifths and a third of it, as
# this was first done, the upper lid came down by 1.6 mm at 10 mm out, the corner lay a millimetre lower, and the
# eye was rounder than hers.) What was the last millimetre of the opening is the line they lie on each other in, and
# runs on outward from the corner. The rim behind the edge and the skin next to it are carried along by as much as
# the edge goes there, less and less up to `reach` away from it (up the upper lid; down the cheek), and past the ends
# of the two edges the same goes out over `past`. (They are carried, not turned with it: at the corner the axis runs
# through the lids themselves, and what lies a little further from it would be swept a long way round.)
OUTER = {'from': 8.4, 'to': 15.0, 'upper': (0.0, 0.0), 'shared': (9.5, 12.4), 'reach': (8.8, 9.5), 'pow': 1.35, 'past': 6.0}


def outer_corner(head, X, zone):
    L, ball = OUTER, head.ball
    up_y, up_z, up = over(head, X, 'lidUp')
    low_y, low_z, low = over(head, X, 'lidDown')
    x, y, z = X.T
    end = min(up[-1, 0], low[-1, 0])
    at = np.minimum(x, end)
    axis = lid_axis(at)
    u, d = np.c_[up_y(at) - axis, up_z(at) - ball[2]], np.c_[low_y(at) - axis, low_z(at) - ball[2]]
    # what is between the two edges at x, as the angle about the axis
    gap = np.maximum(0, np.arctan2(u[:, 0], u[:, 1]) - np.arctan2(d[:, 0], d[:, 1]))
    along = smooth(ball[0] + L['from'], ball[0] + L['to'], x) * smooth(end + L['past'], end, x)
    near = (np.abs(x - ball[0]) < 34) & (np.abs(y - ball[1]) < 30) & (z > 35) & (along > 0)
    # how much a place is of the upper lid (1) or of the lower (0): between the two edges, and on their rims, of both
    upper = np.clip((y - low_y(at)) / np.maximum(up_y(at) - low_y(at), 1e-6), 0, 1)
    lid = (zone >= 3) & (zone <= 4)
    # how much of the way the upper edge makes at x
    part = L['upper'][0] + (L['upper'][1] - L['upper'][0]) * smooth(ball[0] + L['shared'][0], ball[0] + L['shared'][1], x)
    out = X.copy()
    for line, reach, q, turn, of in ((up, L['reach'][0], u, part, upper), (low, L['reach'][1], d, part - 1, 1 - upper)):
        share = np.zeros(len(X))
        share[near & lid] = 1
        m = near & (zone == 0)
        share[m] = np.clip(1 - off_line(X[m], line) / reach, 0, 1) ** L['pow']
        # where the edge goes at this x: turned toward the other one (down: a positive angle)
        a = turn * along * gap
        c, s_ = np.cos(a), np.sin(a)
        out[:, 1] += of * share * (c * q[:, 0] - s_ * q[:, 1] - q[:, 0])
        out[:, 2] += of * share * (s_ * q[:, 0] + c * q[:, 1] - q[:, 1])
    return out


# ---- the mouth
# how much narrower it is (the corners come 1 mm nearer)
NARROWER = 0.045
# By how much the line the lips meet on comes down, over x. On the sculpt its corners stood 2.2 mm over its middle, as
# in a smile; on the pictures it is all but level (the corners 0.6 mm over the middle from the front, and in profile it
# runs level from the front of the lips to the corner). Both lips, what lies behind them in the mouth and the skin about
# them go with it: up toward the nose and down toward the chin over `reach` from the edges of the red, and outward of the
# corner over `past`. (Down toward the chin it runs out over 14 mm: over 9, as the lower lip's own, the hollow the sculpt
# has under each corner of the mouth was pressed into half its height and stood twice as deep.)
SEAM = {'down': ([0, 5, 8, 10, 12, 15, 20.5], [0.45, 0.45, 0.7, 1.1, 1.5, 1.75, 1.75]), 'past': 9.0, 'reach': (7.0, 14.0)}
# By how much the edge of the red of the upper lip then goes up from that line, over x, and that of the lower lip (down:
# negative), in the narrower mouth. (Measured down upright lines of the head-on picture and of a picture of this head:
# where the red begins and ends, both sides of the mouth averaged.) The bow has its tops 4 mm from the middle and is
# 1.9 mm deep; outward of them the upper lip stays 3 mm high to within 5 mm of the corner, where the sculpt's ran out
# thin; the lower lip is fuller over its middle and stays full to 16 mm out.
LIP_UP = ([0, 2.0, 3.9, 5.5, 7.5, 10, 12.5, 15, 17.5, 19.5, 21.9], [0.3, 1.0, 1.45, 1.1, 0.85, 0.8, 0.95, 1.1, 0.85, 0.7, 0])
LIP_LOW = ([0, 3, 6, 8, 10, 12, 14, 16, 17.5, 19, 20.5, 21.9], [-1.4, -1.48, -1.65, -1.7, -1.3, -1.0, -0.8, -0.7, 0.0, 0.3, 0.3, 0])
# how far over the edge the skin goes with it: up toward the nose, down toward the chin
LIP_REACH = {'up': 7.0, 'down': 9.0}
# Under the lower lip the skin goes with its edge as that edge does only next to it, to none of that `near` mm under it:
# further down it goes as the edge does on an average over `wide` mm to either side. (The edge comes down by 0.7 mm
# more than the line the lips meet on to 16 mm out and by none 1.5 mm further out: taken along as it is, that step ran
# on down the skin as a groove beside the chin, half a millimetre deep.)
UNDER = {'near': 3.0, 'wide': 2.5}
# along the middle line, forward (+) or back: the lower lip, the hollow under it, the chin; each (how much, at
# what height, over how much of it up and down), and how far to the side they reach
PROFILE = {'lip': (1.4, 28.8, 3.6), 'hollow': (-1.6, 19.0, 3.6), 'chin': (0.6, 9.5, 6.0), 'wide': 13.5}
# Seen across, the red of the upper lip stood as a roof beside its middle line: half way up it fell away by half a
# millimetre for each one outward, from a millimetre beside the middle on (27 degrees to either side, and the ridge
# between them under a millimetre wide; the sculpt has 17, and drawing the bow up beside the middle made it steeper).
# A light from one side lay on one half of it and not on the other, with an edge between them from the bow down to
# where the lips meet. It is round there now: at each height the red is evened out across, over `wide` mm to either
# side, and what the middle line would lose by that the lip gets back over `keep` mm to either side: seen from the
# side it stands as far forward as it did, and it is fuller beside its middle. None of it at the edge of the red nor
# where the lips meet (`high`: shares of the way up between the two, none below the first and over the last, all of
# it between the middle two), nor outward of `out`. (`tall`: over how many mm up and down a place is told by what
# stands about it at its height.)
ROUND = {'wide': 2.6, 'keep': 5.5, 'out': (8.0, 13.0), 'high': (0.04, 0.24, 0.70, 0.97), 'tall': 0.5}
# Over the bow the groove that runs down from the nose stood 0.8 mm deep between its ridges, 2 mm over the edge of the
# red, where the sculpt has 0.5: the tops of the bow went up by more than its middle, and the ridges with them. In a
# light from one side it was a pale band with a dark edge, from the nose down to the bow. It is filled along the middle
# line by `fill`, falling off to either side over `wide`: all of that from the first of `to` mm over the edge of the red
# down to the second of `from`, none at the first of `from` and from the second of `to` on up.
GROOVE = {'fill': 0.3, 'wide': 2.4, 'from': (0.4, 1.8), 'to': (4.5, 9.0)}


def mouth(head, X, zone):
    x, y, z = X.T
    out = X.copy()
    out[:, 0] -= NARROWER * x * smooth(36, 24, x) * smooth(14, 24, y) * smooth(54, 44, y) * smooth(62, 72, z)
    x = out[:, 0]
    # the line the lips meet on comes down, and with it all that lies between the edges of the red; over and under them less and less
    up_y, _, _ = over(head, out, 'lipUp')
    low_y, _, _ = over(head, out, 'lipDown')
    corner = over(head, out, 'meetUp')[2][-1, 0]
    s = np.maximum(y - up_y(x), 0) / SEAM['reach'][0] + np.maximum(low_y(x) - y, 0) / SEAM['reach'][1]
    out[:, 1] -= run(*SEAM['down'])(x) * np.where(zone == 2, 1, np.clip(1 - s ** 2, 0, 1) ** 2) * smooth(corner + SEAM['past'], corner, x) * smooth(58, 66, z)
    y = out[:, 1].copy()
    up_y, _, _ = over(head, out, 'lipUp')
    low_y, _, _ = over(head, out, 'lipDown')
    a, _, _ = over(head, out, 'meetUp')
    b, _, _ = over(head, out, 'meetDown')
    meet = (a(x) + b(x)) / 2
    here = (z > 70) & (x < 26) & (zone != 2)
    # the upper lip: the red is drawn out from the line the lips meet on, the skin over it goes along less and less
    s = y - up_y(x)
    f = np.where(s >= 0, np.clip(1 - (s / LIP_REACH['up']) ** 2, 0, 1) ** 2, np.clip((y - meet) / np.maximum(up_y(x) - meet, 0.3), 0, 1))
    out[:, 1] += here * (y > meet - 0.05) * run(*LIP_UP)(x) * f
    # the lower lip
    s = low_y(x) - y
    f = np.where(s >= 0, np.clip(1 - (s / LIP_REACH['down']) ** 2, 0, 1) ** 2, np.clip((meet - y) / np.maximum(meet - low_y(x), 0.3), 0, 1))
    t = np.arange(-3, 3.01, 0.25) * UNDER['wide']
    g = np.exp(-(t / UNDER['wide']) ** 2 / 2)
    even = sum(k * run(*LIP_LOW)(np.abs(x + d)) for k, d in zip(g, t)) / g.sum()
    w = smooth(UNDER['near'], 0, s)
    out[:, 1] += here * (y < meet + 0.05) * (run(*LIP_LOW)(x) * w + even * (1 - w)) * f
    # (what lies inside the mouth behind the lower lip comes forward with it)
    front = smooth(60, 72, z) * bell(x, PROFILE['wide'])
    for much, at, high in (PROFILE['lip'], PROFILE['hollow'], PROFILE['chin']):
        out[:, 2] += much * bell(out[:, 1] - at, high) * front
    return upper_middle(head, out, zone, here)


def upper_middle(head, X, zone, here):
    """the red of the upper lip round across its middle, and the groove over the bow shallower"""
    x, y, z = (v.copy() for v in X.T)
    out = X.copy()
    up_y = over(head, X, 'lipUp')[0]
    meet = (over(head, X, 'meetUp')[0](x) + over(head, X, 'meetDown')[0](x)) / 2
    tall = np.maximum(up_y(x) - meet, 0.3)
    # how far up a place is between the line the lips meet on (0) and the edge of the red (1), and how far over that line, mm
    h, v = (y - meet) / tall, y - meet
    red = here & (zone == 1) & (y > meet - 0.05)
    about = here & (x < ROUND['out'][1] + 5) & (red | ((zone == 0) & (h >= 1) & (h < 1.6)))
    twice = about & (x > 1e-6)
    xs, vs, zs = np.r_[x[about], -x[twice]], np.r_[v[about], v[twice]], np.r_[z[about], z[twice]]

    def across(x0, v0, wide):
        """how far forward the lip stands at a place, evened out over `wide` mm across at its height: by a line over height through what stands about it"""
        w = np.exp(-(xs - x0) ** 2 / (2 * wide ** 2) - (vs - v0) ** 2 / (2 * ROUND['tall'] ** 2))
        d = vs - v0
        n = w.sum()
        d1, d2, z0, z1 = (w * d).sum() / n, (w * d * d).sum() / n, (w * zs).sum() / n, (w * zs * d).sum() / n
        return z0 - (z1 - z0 * d1) / max(d2 - d1 * d1, 1e-9) * d1

    # (how far forward the middle line itself stands, over height)
    mid = np.flatnonzero(red & (x < 1e-6))
    mid = mid[np.argsort(v[mid])]
    lo, full, to, hi = ROUND['high']
    for i in np.flatnonzero(red & (x < ROUND['out'][1]) & (h > lo) & (h < hi)):
        lost = np.interp(v[i], v[mid], z[mid]) - across(0, v[i], ROUND['wide'])
        even = across(x[i], v[i], ROUND['wide']) + lost * np.exp(-x[i] ** 2 / (2 * ROUND['keep'] ** 2))
        out[i, 2] += (even - z[i]) * smooth(lo, full, h[i]) * smooth(hi, to, h[i]) * smooth(ROUND['out'][1], ROUND['out'][0], x[i])
    s = y - up_y(x)
    out[:, 2] += here * (zone == 0) * GROOVE['fill'] * bell(x, GROOVE['wide']) * smooth(*GROOVE['from'], s) * smooth(GROOVE['to'][1], GROOVE['to'][0], s)
    return out


# ---- the chin, the root of the nose
# by how much the chin ends higher; from what height on down all of that; how far up the neck (0.8 y + 0.6 z) it
# has gone out, and how far to the side
CHIN = {'up': 1.0, 'from': (16, 2), 'neck': (-8, 12), 'side': (42, 24)}
# how much deeper the root of the nose lies, at what height, over how much up and down, and to either side
ROOT = {'back': 1.5, 'y': 96.0, 'high': 9.0, 'wide': 8.0}


# The side of the face comes in below the cheekbones. Seen from the front as a portrait is taken (from 1.2 m; from further
# off the difference is larger, from 0.8 m half of it), its outline lay 1.1 to 1.4 mm further out than on the picture on
# either side, from the height of the nostrils down to the angle of the jaw; the neck under it did not. By how much it comes
# in over height; none of it at the first x and all of it from the second on, and likewise from back to front (the ear and
# what lies behind the jaw stay).
# Where the cheek turns under, at the edge of the jaw (it runs where 0.8 y + 0.6 z is `edge`), the edge comes in as a
# whole: what lies under it, and over it up to the first of `over`, by as much as the edge does where it is nearest;
# from the second of `over` on up by what its own height says, and under the edge all of it down to the first of
# `under` and none from the second on. (By its own height alone, the skin over the edge came in further than the skin
# under it, and 24 mm before the ear the jaw had 10 degrees less of an edge. The heights of `in` are those of the
# edge, which is what is seen of the jaw from the front.)
JAW = {'in': ([17, 23, 28, 51, 61, 72], [0, 1.0, 1.25, 1.25, 0.85, 0]), 'out': (22, 40), 'front': (-5, 12), 'edge': 32.0, 'under': (3.0, 12.0), 'over': (3.0, 12.0)}


def jaw(X):
    x, y, z = X.T
    out = X.copy()
    u, v = 0.8 * y + 0.6 * z, 0.6 * y - 0.8 * z
    e = JAW['edge']
    high = 0.6 * v + 0.8 * (e + np.maximum(u - e, 0) * smooth(e + JAW['over'][0], e + JAW['over'][1], u))
    out[:, 0] -= run(*JAW['in'])(high) * smooth(*JAW['out'], x) * smooth(*JAW['front'], z) * smooth(JAW['edge'] - JAW['under'][1], JAW['edge'] - JAW['under'][0], u)
    return out


# Seen from before, a nostril is a slit 1.2 mm high on the pictures, and that of the sculpt stood open by 1.9: its rim
# lies tilted, the back of it, by the lip, 1.9 mm under its front. That back, the sill, comes up: by how much; all of it
# from the second depth on back and none from the first on forward; across, none at the first x, all between the second
# and the third, none from the fourth; below it the lip goes along from the first height up to the second, and above it
# the wing less and less from the fourth height up to the third (what lies inside the nostril goes with its rim).
SILL = {'up': 0.8, 'z': (95.5, 90.5), 'x': (2.5, 5.0, 10.5, 13.0), 'y': (49.5, 53.5, 58.0, 63.0)}


def sill(X, zone):
    x, y, z = X.T
    out = X.copy()
    L = SILL
    out[:, 1] += L['up'] * smooth(*L['z'], z) * smooth(80, 84, z) * smooth(L['x'][0], L['x'][1], x) * smooth(L['x'][3], L['x'][2], x) * smooth(L['y'][0], L['y'][1], y) * np.where(zone == 5, 1, smooth(L['y'][3], L['y'][2], y))
    return out


def chin(X):
    x, y, z = X.T
    out = X.copy()
    out[:, 1] += CHIN['up'] * smooth(*CHIN['from'], y) * smooth(*CHIN['neck'], 0.8 * y + 0.6 * z) * smooth(*CHIN['side'], x)
    return out


def root(X):
    x, y, z = X.T
    out = X.copy()
    out[:, 2] -= ROOT['back'] * bell(y - ROOT['y'], ROOT['high']) * bell(x, ROOT['wide']) * smooth(60, 75, z)
    return out


def moved(head):
    """the points of a head as fit.py made it, with her face"""
    assert head.face == 'drawn', 'this head has been moved before: ' + head.face
    zone = zones(head)
    X = lower_lid(head, head.x, zone)
    X = outer_corner(head, X, zone)
    X = mouth(head, X, zone)
    X = sill(root(jaw(chin(X))), zone)
    X[np.abs(head.x[:, 0]) < 1e-6, 0] = 0
    return X


def told(head, X):
    """a few measures of a face, for the eye"""
    def at(name, x):
        p = X[pack.along(head, head.rows[name])]
        return np.interp(x, p[:, 0], p[:, 1])
    mid = X[np.abs(X[:, 0]) < 1e-6]
    front = mid[mid[:, 2] > 60]
    low = front[np.argmin(front[:, 1])]
    cx = head.ball[0]
    open_ = lambda v: at('lidUp', cx + v) - at('lidDown', cx + v)
    return {
        'the eye is open by, at 6, 9, 11, 12, 13, 14, 15 outward of its middle': [round(float(open_(v)), 2) for v in (6, 9, 11, 12, 13, 14, 15)],
        'and the rims at the same': [round(float(at('rimUp', cx + v) - at('rimDown', cx + v)), 2) for v in (6, 9, 11, 12, 13, 14)],
        'lids at the middle of the eye: upper edge, lower edge, lower rim over the middle of the ball': [round(float(at(n, cx) - head.ball[1]), 2) for n in ('lidUp', 'lidDown', 'rimDown')],
        'upper lip: edge at 0, 4, 10, 15': [round(float(at('lipUp', v)), 2) for v in (0, 4, 10, 15)],
        'lips meet at 0, 5, 10, 15, 20': [round(float(at('meetUp', v)), 2) for v in (0, 5, 10, 15, 20)],
        'lower lip: edge at 0, 5, 10, 15': [round(float(at('lipDown', v)), 2) for v in (0, 5, 10, 15)],
        'corner of the mouth x': round(float(X[pack.along(head, head.rows['meetUp'])][-1, 0]), 2),
        'a nostril: its rim from .. to in height, and its middle': [round(float(v), 2) for v in (lambda p: (p[:, 1].min(), p[:, 1].max(), *p.mean(0)))(X[np.array(head.rows['nostril'][1:])])],
        'chin ends at': round(float(low[1]), 2),
        'the face is wide by half, at 30, 40, 50, 60 over the chin': [round(float(X[(X[:, 1] >= v) & (X[:, 1] < v + 2) & (X[:, 2] > 5), 0].max()), 2) for v in (30, 40, 50, 60)],
        'root of the nose: z at 96': round(float(np.interp(96, front[np.argsort(front[:, 1]), 1], front[np.argsort(front[:, 1]), 2])), 2),
    }


if __name__ == '__main__':
    head, _ = pack.read(sys.argv[1])
    X = moved(head)
    for (k, a), b in zip(told(head, head.x).items(), told(head, X).values()):
        print(k, ':', a, '->', b)
    print('moved at most', np.linalg.norm(X - head.x, axis=1).max().round(2), 'mm ; points moved by over 0.05 mm:', int((np.linalg.norm(X - head.x, axis=1) > 0.05).sum()), 'of', head.n)
    head.x, head.face = X, NAME
    pack.write(sys.argv[2], head)
