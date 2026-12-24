# The points of the sculpt that are used, by what each lies between on the cage; and the rows of
# the cage's vertices that the features of the face lie along.
#
# The second level of the sculpt has 25 points to a four-sided face of the cage and 19 to a
# three-sided one. Each has a name:
#   ('c', a)          the vertex a of the cage
#   ('e', (a, b))     the middle of an edge
#   ('f', f)          the middle of a face
#   ('q', a, b)       half way between a and the middle of the edge from a to b
#   ('s', f, (a, b))  half way between the middle of a face and that of its edge a, b
#   ('t', f, a)       half way between the middle of a face and its corner a
import numpy as np

from base import D, P, ef, faces, nb, work

KEEP = [int(f) for f in np.load(work('keep.npy'))]              # the faces of the cage that are used
KEPT = set(KEEP)


def pair(a, b):
    return (min(a, b), max(a, b))


def name_all():
    """name of a point -> its number in the second level"""
    of = {}
    first = np.r_[0, np.cumsum([4 * len(f) for f in faces])]
    small = D['li2'].reshape(-1, 4)
    for f in KEEP:
        c = [int(a) for a in faces[f]]
        turn, home = {}, {}
        for q in small[first[f]:first[f + 1]].tolist():
            for k in range(4):
                turn[(q[k], q[(k + 1) % 4])] = (q[(k + 2) % 4], q[(k + 3) % 4])
                home[q[k]] = q[k:] + q[:k]
        for k, a in enumerate(c):
            b, p = c[(k + 1) % len(c)], c[k - 1]
            # the small face at the corner, then the ones across its two inner sides
            _, qb, t, qp = home[a]
            eb, sb = turn[(t, qb)]
            sp, ep = turn[(qp, t)]
            of.update({('c', a): a, ('q', a, b): qb, ('q', a, p): qp, ('t', f, a): t, ('f', f): turn[(t, sb)][0],
                       ('e', pair(a, b)): eb, ('s', f, pair(a, b)): sb, ('e', pair(a, p)): ep, ('s', f, pair(a, p)): sp})
    return of


NUMBER = name_all()


def of_faces(some):
    """the numbers of all the points on these faces of the cage"""
    s = set()
    for f in some:
        c = [int(a) for a in faces[f]]
        s.add(NUMBER[('f', f)])
        for a, b in zip(c, c[1:] + c[:1]):
            s.update(NUMBER[k] for k in (('c', a), ('q', a, b), ('q', b, a), ('e', pair(a, b)), ('s', f, pair(a, b)), ('t', f, a)))
    return s


def chain(row):
    """the way along edges of the cage from each vertex of a row to the next: they are neighbours, or have one between them"""
    out = [int(row[0])]
    for b in row[1:]:
        a = out[-1]
        if b not in nb[a]:
            between = [x for x in nb[a] if b in nb[x] and ('e', pair(a, x)) in NUMBER and ('e', pair(x, b)) in NUMBER]
            out.append(int(min(between, key=lambda x: np.linalg.norm(P[x] - (P[a] + P[b]) / 2))))
        out.append(int(b))
    return out


def along(row, closed=False):
    """the numbers of the points along a row, four to an edge"""
    way = chain(list(row) + [row[0]] if closed else row)
    out = [way[0]]
    for a, b in zip(way, way[1:]):
        out += [NUMBER[('q', a, b)], NUMBER[('e', pair(a, b))], NUMBER[('q', b, a)], b]
    return out[:-1] if closed else out


def ring(*rows):
    """the edges of a wall: along these rows, and from the end of each to the beginning of the next"""
    w = set()
    for r in rows:
        w |= {pair(a, b) for a, b in zip(chain(r), chain(r)[1:])}
    ends = [r[-1] for r in rows], [r[0] for r in rows[1:]] + [rows[0][0]]
    return w | {pair(a, b) for a, b in zip(*ends) if a != b}


def flood(start, wall):
    """the used faces reached from one of them without crossing an edge of the wall"""
    seen, todo = {start}, [start]
    while todo:
        c = faces[todo.pop()]
        for k in range(len(c)):
            e = pair(c[k], c[(k + 1) % len(c)])
            for g in ef[e] if e not in wall else ():
                if g in KEPT and g not in seen:
                    seen.add(g)
                    todo.append(g)
    return seen


# ---- rows of vertices: from the middle of the face or the inner corner of the eye outward
ROW = {
    # the outer edge of the rim of the upper lid, where the lashes stand, and of the lower one; the inner edges, on the ball
    'lidUp': [7943, 6732, 7386, 6718, 6719, 7283, 6720, 6721, 6722, 6723, 7628, 6724],
    'lidDown': [6717, 6716, 7383, 6728, 7284, 6727, 6726, 7285, 6725, 7896, 6730, 7906],
    'rimUp': [7938, 6731, 7387, 6701, 6695, 7286, 6700, 6696, 6697, 6698, 7629, 6702],
    'rimDown': [6699, 6703, 7384, 6691, 7288, 6692, 6693, 7290, 6694, 7887, 6729, 7908],
    # the edge of the red of the lips, the middle of the red, where the lips meet, and the first row behind that
    'lipUp': [8007, 10485, 6769, 6885, 6939, 6830, 6770, 6925, 7560, 7561, 7063],
    'lipDown': [7983, 6835, 6940, 6834, 6956, 6903, 7193, 6833, 6832, 6831],
    'redUp': [8006, 10565, 7364, 7365, 7366, 7367, 7368, 7369, 7564, 7565, 7370],
    'redDown': [7984, 7379, 7378, 7377, 7376, 7375, 7374, 7373, 7372, 7371],
    'meetUp': [8005, 10541, 6912, 6947, 6768, 6767, 6788, 6801, 7576, 7577, 7064, 6775],
    'meetDown': [7985, 7019, 7018, 7017, 7016, 7015, 7194, 7014, 6798],
    'behindUp': [8004, 10574, 6671, 6674, 6662, 6663, 6664, 6665, 7556, 7557],
    'behindDown': [7986, 6670, 6673, 6669, 6682, 6668, 6684, 6667],
    # the rim of the nostril
    'nostril': [6741, 6740, 7195, 6746, 6745, 6744, 6742, 7196, 7249, 6737],
}
BROW = 8026                                                     # a vertex in the middle over the brows
