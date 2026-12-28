import { type HeadMesh, ZONE, headHalf } from '../body/headModel';
import { FACE, HEAD, lidEdges } from '../body/headShape';
import { hairline } from '../body/hairStrands';

// What is painted on the head, vertex by vertex: how far each is from the lines that matter on a
// face. They are lines of the mesh itself (headModel.ts), so what is painted lies where the form is.
//
// The head has no veins and no creased skin, so its vertices carry the first four of these in
// the place where those of the body say how the skin is made (aTissue), and how far they turn in
// a blink in the third of the numbers of aRegion.

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export interface FacePaint {
  /**
   * per vertex, in millimetres, up to 30: how far inside the red of the lips (outside:
   * negative); how far from the line where the lips meet; how far up the skin from the edge of the
   * upper lid (behind it, on the rim: negative); how far down from that of the lower lid
   */
  edge: Float32Array;
  /** per vertex: how far over the hairline (mm, from -45 to 45); how deep it is in there (nostril, mouth, ear: 0..1; and a little where the light is kept off the face); whether it is of the front of the face (0..1) */
  face: Float32Array;
  /** per vertex: how far it turns about the eyeball when the lids shut, radians */
  turn: Float32Array;
}

/** the square of how far point v of `p` is from the piece of a line whose two ends stand in `q` from `a` on and from `b` on */
function toPiece(p: ArrayLike<number>, v: number, q: ArrayLike<number>, a: number, b = a + 3): number {
  const ux = q[b] - q[a], uy = q[b + 1] - q[a + 1], uz = q[b + 2] - q[a + 2], wx = p[v * 3] - q[a], wy = p[v * 3 + 1] - q[a + 1], wz = p[v * 3 + 2] - q[a + 2];
  const t = Math.min(1, Math.max(0, (ux * wx + uy * wy + uz * wz) / (ux * ux + uy * uy + uz * uz || 1)));
  return (wx - ux * t) ** 2 + (wy - uy * t) ** 2 + (wz - uz * t) ** 2;
}
/** how far a point is from a row of points joined up */
function toLine(p: Float32Array, row: number[], v: number): number {
  let best = 1e9;
  for (let i = 0; i + 1 < row.length; i++) best = Math.min(best, toPiece(p, v, p, row[i] * 3, row[i + 1] * 3));
  return Math.sqrt(best);
}

/** before the ear short fine hair grows lower down than the long, metres (that one is laid by `hairline`) */
const beforeEar = (x: number, z: number) => 0.020 * ss(0.050, 0.062, Math.abs(x)) * ss(0.000, 0.014, z) * ss(0.066, 0.046, z);
/**
 * How far each point of the head is from the hairline, millimetres, up to 45 (over it: positive).
 * (Where the line runs down before the ear a height over it would say little of that: the line is
 * looked for on the faces of the mesh, and the way to the nearest piece of it taken. What stands
 * 120 mm over or under it is further off than that wherever it runs.)
 */
function overHairline(pos: Float32Array, indices: Uint32Array, n: number): Float32Array {
  const high = new Float32Array(n), line: number[] = [], out = new Float32Array(n);
  for (let v = 0; v < n; v++) high[v] = pos[v * 3 + 1] - hairline(pos[v * 3], pos[v * 3 + 2]) + beforeEar(pos[v * 3], pos[v * 3 + 2]);
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = indices[t + k], b = indices[t + (k + 1) % 3];
    if (high[a] < 0 === high[b] < 0) continue;
    const s = high[a] / (high[a] - high[b]);
    for (let c = 0; c < 3; c++) line.push(pos[a * 3 + c] + (pos[b * 3 + c] - pos[a * 3 + c]) * s);
  }
  for (let v = 0; v < n; v++) {
    let best = 0.045 ** 2;
    if (Math.abs(high[v]) < 0.12) for (let i = 0; i < line.length; i += 6) best = Math.min(best, toPiece(pos, v, line, i));
    out[v] = (high[v] < 0 ? -1000 : 1000) * Math.sqrt(best);
  }
  return out;
}

/** by how much the edge of the upper lid turns about the eyeball to come down onto the lower one, at x (the head's frame) */
export function lidTurn(x: number): number {
  const l = lidEdges(), at = Math.min(l.to, Math.max(l.from, x)), u = l.up(at), d = l.down(at), y = lidAxis(at), z = FACE.eye[2];
  return Math.max(0, Math.atan2(u.y - y, u.z - z) - Math.atan2(d.y - y, d.z - z));
}
/**
 * The axis it turns about runs from side to side at the depth of the middle of the eyeball, a
 * millimetre below it, and bends down toward the nose and a little over the outer third, so that
 * the edge of the lid comes to lie on that of the lower one all along (fitted to the two lines of
 * the mesh as scripts/head/face.py leaves them: they meet within 0.16 mm). Metres, the head's frame.
 */
export const LID_AXIS = { y: 0.10027, nose: { from: 0.03003, bend: 52.66 }, outer: { at: 0.04361, wide: 0.00235, deep: 0.00084 } };
/** its height at x */
export const lidAxis = (x: number) => LID_AXIS.y - LID_AXIS.nose.bend * Math.max(0, LID_AXIS.nose.from - x) ** 2 - LID_AXIS.outer.deep * Math.exp(-(((x - LID_AXIS.outer.at) / LID_AXIS.outer.wide) ** 2));
/** how much of that turn a place so far up from the edge of the lid still makes: none from `to` on, over the fold (metres) */
export const LID_GIVES = { to: 0.0088, pow: 1.35 };
const lidGives = (up: number) => (1 - Math.min(1, Math.max(0, up / LID_GIVES.to))) ** LID_GIVES.pow;
/**
 * Toward the outer corner the eye closes within four millimetres, and so that turn falls off as fast. The edge of the
 * lid has to make it, to come down on the other one. The skin over the edge has not: turned like the edge under it,
 * the shut lid ended in a wall before the corner, two millimetres high within one, and a fold ran up from there. So the
 * skin takes the turn of another place, as if the fall were `by` times as long about its middle: less before that, more
 * after it, running out over the skin past the corner (`past`: from where to where beyond it, metres). `up`: how far
 * over the edge that begins, and from where on it is all of it. (Over the inner half of the eye nothing comes of it:
 * the turn is all but the same there for a long way.)
 */
export const LID_SPREAD = { by: 2, up: [0.0005, 0.0035], past: [0.003, 0.008] };
/** the turn of the edge at x as the lid makes it: none any more 4 mm beside the ends of the opening */
const edgeTurn = (x: number) => { const l = lidEdges(); return lidTurn(x) * (1 - ss(0, 0.004, Math.max(0, l.from - x, x - l.to))); };
let fallAt = 0;
/** where, outward of the middle of the eye, that turn is down to half of what it is there (the head's frame) */
function lidFall(): number {
  if (!fallAt) {
    let a = FACE.eye[0], b = lidEdges().to;
    const half = lidTurn(a) / 2;
    for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (lidTurn(m) > half) a = m; else b = m; }
    fallAt = (a + b) / 2;
  }
  return fallAt;
}
/** the turn of the skin of the upper lid at x, so far up from its edge */
export function skinTurn(x: number, up: number): number {
  const s = LID_SPREAD, far = ss(s.up[0], s.up[1], up) * ss(0, 0.0025, x - FACE.eye[0]), own = edgeTurn(x);
  if (far <= 0) return own;
  const m = lidFall();
  return own + (edgeTurn(m + (x - m) / s.by) * (1 - ss(s.past[0], s.past[1], x - lidEdges().to)) - own) * far;
}

/**
 * Who looks down at her sees the eyes otherwise: between these heights over the level of her eyes (as sines: 8 and
 * 30 degrees) the brows, the lids, their lashes and the shade on the eyes go over into what they are from above. (The eyes
 * and the lids turn up by some 15 degrees and no further: for who stands higher the brow would hang before them.)
 */
export const FROM_ABOVE = [0.14, 0.50];
const gl = (a: number[]) => a.map((v) => v.toFixed(5)).join(', ');
/** how much of that there is (0..1) by the sine of how high the viewer stands: for GLSL, and as a number */
export const fromAbove = (sin: string) => `smoothstep(${gl(FROM_ABOVE)}, ${sin})`;
export const isAbove = (sin: number) => ss(FROM_ABOVE[0], FROM_ABOVE[1], sin);

/**
 * Who walks round to her side sees the skin that looks forward from its edge: what lies on it beside each other over
 * a centimetre is crowded into two millimetres there, next to the side of the nose, which faces them and has
 * none of it. A stain that is soft from before ends in an upright line then. So it goes out by how far round
 * they are (the sine of it: from 44 to 72 degrees) and by how far the skin is turned away from them round the upright
 * axis (the cosine of it: from 26 to 84 degrees). How much it looks up does not count: that crowds nothing together from
 * side to side.
 */
export const EDGE_ON = { round: [0.70, 0.95], faces: [0.10, 0.90] };
/** how far such a stain is gone (0..1): for GLSL, and as a number */
export const edgeOn = (round: string, faces: string) => `smoothstep(${gl(EDGE_ON.round)}, ${round}) * (1.0 - smoothstep(${gl(EDGE_ON.faces)}, ${faces}))`;
export const isEdgeOn = (round: number, faces: number) => ss(EDGE_ON.round[0], EDGE_ON.round[1], round) * (1 - ss(EDGE_ON.faces[0], EDGE_ON.faces[1], faces));

/**
 * Who looks up at somebody who stands well over them lifts the brows, and with these the skin between brow and
 * lid. Left where it is it hangs before the lid that follows the eye up: from above one sees its lower edge, which
 * runs down toward the nose, and neither the lid nor its lashes, and she seems to glare.
 *
 * By how much it goes up when that is all there, millimetres: `up` over the inner end of the eye and the beginning of the
 * brow, so much of it (`least`) at the tail. It begins between the heights `from` over the chin, over the lid, and is gone
 * again on the forehead (`to`); `out`: from where to where it grows less to the side; `front`: how far before the ear it begins.
 * `skin`: how far over the edge of the lid the skin begins to go with the brows, and from where on it goes all the way.
 */
export const BROW_LIFT = { up: 4.6, least: 0.4, from: [101, 111], to: [126, 152], out: [24, 52], front: [42, 60], skin: [1.5, 8.0] };
/** how much of it a place on the front of the head has (millimetres in the head's frame) */
export const browLift = (x: number, y: number, z: number) => { const L = BROW_LIFT; return L.up * ss(L.from[0], L.from[1], y) * ss(L.to[1], L.to[0], y) * (1 - (1 - L.least) * ss(L.out[0], L.out[1], Math.abs(x))) * ss(L.front[0], L.front[1], z); };
/** the same for the vertices of the skin and of the brows' hairs: how far up a place at rest goes (metres), `uBrows` being how much of it there is */
export const BROW_LIFTS = /* glsl */ `
uniform float uBrows;
float browLift(vec3 r) {
  vec3 h = vec3(abs(r.x), r.y - ${HEAD.y0.toFixed(5)}, r.z - ${HEAD.z0.toFixed(5)}) * ${(1000 / HEAD.s).toFixed(3)};
  return uBrows * ${((BROW_LIFT.up * HEAD.s) / 1000).toFixed(6)} * smoothstep(${gl(BROW_LIFT.from)}, h.y) * (1.0 - smoothstep(${gl(BROW_LIFT.to)}, h.y)) * mix(1.0, ${BROW_LIFT.least.toFixed(3)}, smoothstep(${gl(BROW_LIFT.out)}, h.x)) * smoothstep(${gl(BROW_LIFT.front)}, h.z);
}`;

/** the mean of what each point has and what its neighbours on the mesh have, so many times over */
function evened(a: Float32Array, tri: ArrayLike<number>, times: number): Float32Array {
  for (; times > 0; times--) {
    const sum = a.slice(), many = new Float32Array(a.length).fill(1);
    for (let t = 0; t < tri.length; t += 3) for (let k = 0; k < 3; k++) {
      const p = tri[t + k], q = tri[t + ((k + 1) % 3)];
      sum[p] += a[q]; sum[q] += a[p]; many[p]++; many[q]++;
    }
    for (let v = 0; v < a.length; v++) a[v] = sum[v] / many[v];
  }
  return a;
}

/**
 * How deep each point of the ear lies among what stands round it, metres: in the bowl of the ear
 * there is something higher on every side, on its rim and on the cheek before it there is not.
 * It is asked of the mesh, so that the bowl is dark wherever its form has it: how far out the ear
 * comes is noted on a grid of 1.5 mm over height and depth, and from a point one looks 13 mm along it
 * in twelve directions. (The third lowest of what is seen there counts: a bowl may be open where the lobe hangs from it.
 * What lies hidden behind the ear is deep under it too: that is left out by its height, where it shows, under the lobe.)
 */
function earDepth(pos: Float32Array, n: number): Float32Array {
  const cell = 0.0015, y0 = 0.045, z0 = -0.045, W = 48, H = 58, out = new Float32Array(n), high = new Float32Array(W * H), seen = new Float32Array(12), at: number[] = [];
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], j = Math.round((pos[v * 3 + 1] - y0) / cell), i = Math.round((pos[v * 3 + 2] - z0) / cell);
    if (x < 0.055 || i < 1 || j < 1 || i > W - 2 || j > H - 2) continue;
    at.push(v);
    // (each point stands for the cells about it: they lie closer than its neighbours do)
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const o = (j + b) * W + i + a; high[o] = Math.max(high[o], x); }
  }
  for (const v of at) {
    for (let k = 0; k < 12; k++) {
      const c = Math.cos((k * Math.PI) / 6), s = Math.sin((k * Math.PI) / 6);
      seen[k] = 0;
      for (let r = 0.0025; r < 0.013; r += cell) {
        const j = Math.round((pos[v * 3 + 1] + r * s - y0) / cell), i = Math.round((pos[v * 3 + 2] + r * c - z0) / cell);
        if (i >= 0 && j >= 0 && i < W && j < H) seen[k] = Math.max(seen[k], high[j * W + i] - pos[v * 3]);
      }
    }
    out[v] = seen.sort()[2];
  }
  return out;
}

const bell = (a: number, b: number) => Math.exp(-a * a - b * b);
/** how high the lower edge of the lobe of the ear hangs over the chin, over the depth before the ear (metres): it rises toward the back */
const lobeEdge = (z: number) => 0.062 + 18 * Math.max(0, 0.006 - z) ** 2;
/** the shade the lobe throws on the skin that lies behind it: deepest close under its edge, gone 10 mm below that, and none where the lobe goes over into the cheek */
const underLobe = (x: number, y: number, z: number) => 0.8 * ss(0.0620, 0.0595, x) * ss(-0.010, 0.0005, y - lobeEdge(z)) * ss(0.095, 0.080, y) * ss(0.0060, -0.0030, z) * ss(-0.034, -0.022, z);
/** and how much of the dark there is in its bowl: all of it behind the flap that stands before its opening, less toward the back, where the bowl lies open */
const inBowl = (z: number) => 0.50 + 0.50 * ss(-0.0115, -0.0045, z);
/** the dark of a nostril by how far inside its rim a place is (m, less than nothing on the skin beside it): it begins 1.2 mm outside, or the rim would stand round it as a pale line, and is whole 3.7 mm in, about as far as one sees */
const atRim = (inside: number) => ss(-0.0012, 0.0037, inside);
/** the light that is kept off the skin right under the nose: how much of it, how far to either side, how high over the chin, and how far up and down (metres) */
export const UNDER_NOSE = { much: 0.36, wide: 0.0095, y: 0.0503, high: 0.0034 };
/** how much of a hollow a place on the front of the face is that is none, but has the light kept off it: right under the nose, under the lower lip, under the eyes */
const kept = (x: number, y: number) => UNDER_NOSE.much * bell(x / UNDER_NOSE.wide, (y - UNDER_NOSE.y) / UNDER_NOSE.high) + 0.12 * bell(x / 0.011, (y - 0.0192) / 0.0030) + 0.12 * bell((x - 0.031) / 0.013, (y - 0.0883) / 0.0055);

export function paintFace(m: HeadMesh): FacePaint {
  const h = headHalf(), { pos, zone, line } = h, L = { ...line };
  const edge = new Float32Array(h.n * 4).fill(-30), face = new Float32Array(h.n * 3), turn = new Float32Array(h.n);
  const lids = lidEdges(), hair = overHairline(pos, h.indices, h.n), sunk = evened(earDepth(pos, h.n), h.indices, 8);
  // (the edge of the red runs along the upper lip to the corner and back along the lower one)
  const red = [...L.lipUp, ...[...L.lipDown].reverse()];
  for (let v = 0; v < h.n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], k = zone[v], o = v * 4, p = v * 3;
    edge[o + 1] = 30; edge[o + 2] = edge[o + 3] = 30;
    if (z > 0.045 && y > 0.008 && y < 0.062 && x < 0.045) {
      edge[o] = (k === ZONE.lip || k === ZONE.mouth ? 1 : -1) * toLine(pos, red, v) * 1000;
      edge[o + 1] = Math.min(toLine(pos, L.meetUp, v), toLine(pos, L.meetDown, v)) * 1000;
    }
    if (Math.abs(x - FACE.eye[0]) < 0.032 && Math.abs(y - FACE.eye[1]) < 0.030 && z > 0.035) {
      edge[o + 2] = (k === ZONE.lidUp ? -1 : 1) * toLine(pos, L.lidUp, v) * 1000;
      edge[o + 3] = (k === ZONE.lidDown ? -1 : 1) * toLine(pos, L.lidDown, v) * 1000;
      // the upper lid with its rim turns as its edge does, less and less up to the fold; what lies below the corners does not,
      // nor does the end of that rim, which at the inner corner runs round and a little way along the edge of the lower lid
      const above = k === ZONE.lidUp ? ss(-0.3, 0.3, Math.abs(edge[o + 3]) - Math.abs(edge[o + 2])) : k === ZONE.lidDown ? 0 : ss(-0.0004, 0.0008, y - (x < lids.from ? lids.up(lids.from).y : x > lids.to ? lids.up(lids.to).y : (lids.up(x).y + lids.down(x).y) / 2));
      if (above > 0) turn[v] = above * (k === ZONE.lidUp ? edgeTurn(x) : skinTurn(x, edge[o + 2] / 1000) * lidGives(edge[o + 2] / 1000));
    }
    face[p] = hair[v];
    const front = ss(0.030, 0.050, z) * ss(0.165, 0.150, y) * ss(-0.004, 0.004, y);
    face[p + 1] = k === ZONE.nostril ? atRim(toLine(pos, L.nostril, v)) : k === ZONE.mouth ? ss(0, 0.003, Math.min(toLine(pos, L.meetUp, v), toLine(pos, L.meetDown, v))) : ss(0.0005, 0.0032, sunk[v]) * ss(0.069, 0.076, y) * inBowl(z) + underLobe(x, y, z) + front * kept(x, y) + (x < 0.018 && z > 0.080 && Math.abs(y - 0.0555) < 0.006 ? atRim(-toLine(pos, L.nostril, v)) : 0);
    face[p + 2] = front;
  }
  const out = { edge: new Float32Array(m.n * 4), face: new Float32Array(m.n * 3), turn: new Float32Array(m.n) };
  for (let i = 0; i < m.n; i++) {
    const v = m.of[i];
    for (let c = 0; c < 4; c++) out.edge[i * 4 + c] = edge[v * 4 + c];
    for (let c = 0; c < 3; c++) out.face[i * 3 + c] = face[v * 3 + c];
    out.turn[i] = turn[v];
  }
  return out;
}
