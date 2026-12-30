// The figure let go: held up by her trunk, her arms and her legs hang as their weight has them; or
// held by nothing, all of her falls, and lies as she fell.
//
// As she stands, nothing of her has weight: the legs are where they are asked to be (ik.ts), the
// pelvis where that leaves the balance (balance.ts), the arms where she carries them (carriage.ts).
// Let go ("half": the trunk and the head are held, a hand's breadth off the floor, as on a stand),
// her limbs are stiff parts hung on their joints (ragdoll.ts): they fall to where they hang, swing
// when they are moved, and a limb a hand has lifted falls back when the hand lets it go.
//
// Let go wholly ("full"), her trunk is of such parts too, the loins on the pelvis, the chest on the
// loins, the neck and the head: nothing holds any of them, she sinks to the floor, and comes to
// rest where every part of her lies on the floor or on another. She is one body still: a joint
// goes no further than it goes in a living one, and no part of her goes through another.
//
// What comes of that is handed on as the angles of her joints, and her bones are laid out from
// those as they always are (skeleton.ts, upperBody.ts): so no bone is ever longer or shorter than
// it is, whatever is left over in what was worked out.
//
// From lying she does not get up by herself: she is taken by the trunk and lifted to where she
// hangs ("half"), her limbs trailing, and from there let down on her feet.
//
// A joint lets its limb go as far as that of a living body goes, and no further: the hip by the
// rule the posed legs are held to (clampPose), the arm against the side of the chest where she
// carries it at ease. And what holds a joint that is let go is not nothing: it lies a little bent
// by itself (the elbow, the foot that hangs), and is drawn back there softly.

import { lowPoints, type Balance } from './balance';
import type { BodyMesh } from './bodyMesh';
import { FOOT, H, UP } from './figure';
import type { PoseController } from './ik';
import { Ragdoll, type JointDef, type PartDef } from './ragdoll';
import { B, DIM, KNUCKLES, TOES, aheadOfKnuckles, legAxis, sdfFoot, sdfRest } from './sdf';
import { LIMITS, clampPose, hipQuat, legBones, pelvisQuat, qconj, qmul, qrot, qslerp, qx, qy, qz, type LegPose, type PelvisPose, type Q, type Skeleton } from './skeleton';
import { ARM_BONES, NUB, UB, easyArm, type UpperRig } from './upperBody';
import { ARM_A, ARM_F, ARM_P, ARM_REST, FINGERS, FORE, JOINT, LEN, UPPER_ARM, partDist } from './upperShape';

/** how she is let go: not at all, her limbs (her trunk held up), or all of her */
export type Slack = 'off' | 'half' | 'full';

/** The +X shoe's floor contacts relative to the ankle, the bend it holds in the toes and whether it is on. */
interface Footwear { low: Float32Array; pitch: number; shod(): boolean }
interface Model { parts: PartDef[]; doll: Ragdoll }

/** how far off the floor she is held up, metres; how long she takes to be lifted there, and to stand again, seconds */
const LIFT = 0.15, LIFTS = 1.0, STANDS = 1.0;
/** her weight, kilograms: a body mass index of 18.5, the upper end of the slim build (figure.ts) */
const WEIGHT = 18.5 * H.stature * H.stature;
/** the share of it that half of her shoulders is: the shoulder blade, the collarbone and what lies on them */
const GIRDLE = 0.025;
/** how hard a hand can pull at a leg and at an arm, newtons; and at her trunk, when nothing else holds it: more than she weighs, it lifts her */
const HAND = { leg: 220, arm: 70, trunk: 640 };
/** how soon what the camera goes by follows where she lies, seconds */
const FOLLOWS = 0.3;
/**
 * Her knees give as she is let go: so hard are the thigh and the shin of each leg pushed forward at the knee, newton
 * seconds, the second leg a little less than the first. (What stands on straight legs with nothing to hold it does
 * not sink down: it goes over like a post, whichever way it happens to lean. A body that lets go sinks at the knees.)
 */
const GIVE = { thigh: 2.4, shin: 0.8, other: 0.8 };
/** how hard the knit pulls at a leg for each metre it is drawn out, and at the most, newtons */
const KNIT = { by: 160, most: 28 };

/** the parts: the trunk and the head, the collarbones, then three an arm (+X first) and three a leg */
export const LP = { PELVIS: 0, SPINE: 1, CHEST: 2, NECK: 3, HEAD: 4, CLAV: 5, ARM: 7, LEG: 13, N: 19 } as const;
/** the joints: three an arm (+X first), then three a leg; then those of the trunk, and where the collarbones are made fast to the chest */
const LJ = { SHOULDER: 0, ELBOW: 1, WRIST: 2, HIP: 6, KNEE: 7, ANKLE: 8, SPINE: 12, CHEST: 13, NECK: 14, HEAD: 15, CLAV: 16 } as const;

const hold = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const ss = (a: number, b: number, x: number) => { const t = hold((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ID: Q = [0, 0, 0, 1];
const mirrorQ = (q: Q): Q => [q[0], -q[1], -q[2], q[3]];

/** the turn that takes x, y and z to the three given (which stand square to one another) */
function frame(x: number[], y: number[], z: number[]): Q {
  const m = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t = m[0] + m[4] + m[8];
  let q: Q;
  if (t > 0) { const s = 2 * Math.sqrt(t + 1); q = [(m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s, s / 4]; }
  else if (m[0] > m[4] && m[0] > m[8]) { const s = 2 * Math.sqrt(1 + m[0] - m[4] - m[8]); q = [s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s, (m[7] - m[5]) / s]; }
  else if (m[4] > m[8]) { const s = 2 * Math.sqrt(1 + m[4] - m[0] - m[8]); q = [(m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s, (m[2] - m[6]) / s]; }
  else { const s = 2 * Math.sqrt(1 + m[8] - m[0] - m[4]); q = [(m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4, (m[3] - m[1]) / s]; }
  return q;
}
const neg = (v: number[]) => [-v[0], -v[1], -v[2]];
/**
 * The frames the turns of the arm's joints are counted in (ragdoll.ts): x the line a hinge turns about, -y along the
 * limb. The elbow bends about the line the rig bends it about, and the forearm turns about itself; the wrist bends
 * toward the palm, and to the side about the line through the palm.
 */
const AT_ELBOW = frame(neg(ARM_P), neg(ARM_A), neg(ARM_F)), AT_WRIST = frame(neg(ARM_F), neg(ARM_A), ARM_P);
/** and the shoulder's on the arm: its turns are counted from an arm that hangs straight down */
const AT_SHOULDER = qz(ARM_REST);
/**
 * How far an arm is turned about itself by being brought forward by a and out by b, one after the other (ragdoll.ts:
 * JointDef.turn): against an arm carried there by the short way from where it points forward, outward and down,
 * the middle of all it can reach. (Counted from one that hangs, an arm over the head would be turned by half a
 * turn more or less for a hair's breadth to either side of straight up.)
 */
const REACH = qmul(qx(-0.9), qz(0.7));
function carried(a: number, b: number): number {
  const q = qmul(qconj(REACH), qmul(qx(a), qz(b)));
  return 2 * Math.atan(q[1] / q[3]);
}

// ---- what she is made of ---------------------------------------------------------

const PD = new Float64Array(7);
/** how far inside the trunk above the waist a place is (the arms left out), and inside the arm with its hand */
const inTrunk = (x: number, y: number, z: number) => (partDist(Math.abs(x), y, z, PD), -PD[0]);
const inArm = (x: number, y: number, z: number) => (partDist(x, y, z, PD), -Math.min(PD[1], PD[2], PD[3], PD[4], PD[5], PD[6]));
const inHips = (x: number, y: number, z: number) => -sdfRest(x, y, z, 3);

/**
 * Balls that fill a level cut through the trunk at a height: one in the middle of it, and where it is much
 * broader than deep (or deeper than broad) one more to either side of that. `inside`: how far in a place is.
 */
function cut(inside: (x: number, y: number, z: number) => number, y: number, out: number[]) {
  // the middle: where it is deepest in, a little off the mid-plane (the cleft of the seat is in it)
  let zc = 0, deep = -1;
  for (let z = -0.10; z <= 0.10; z += 0.01) { const d = inside(0.03, y, z); if (d > deep) { deep = d; zc = z; } }
  if (deep < 0.02) return;
  const r = Math.max(0.02, inside(0, y, zc));
  out.push(0, y, zc, r);
  const reach = (dx: number, dz: number) => { let t = 0; while (t < 0.3 && inside(dx * (t + 0.005), y, zc + dz * (t + 0.005)) > 0) t += 0.005; return t; };
  for (const [dx, dz] of [[1, 0], [0, 1], [0, -1]]) {
    const far = reach(dx, dz);
    if (far - r < 0.3 * r) continue;
    // a ball that lies against the skin out there
    let rr = r;
    for (let i = 0; i < 4; i++) rr = Math.max(0.015, inside(dx * (far - rr), y, zc + dz * (far - rr)));
    out.push(dx * (far - rr), y, zc + dz * (far - rr), rr);
    if (dx) out.push(-(far - rr), y, zc, rr);
  }
}

/** balls along a line from a to b, every `step` of it: as large as the limb is thick there */
function along(inside: (x: number, y: number, z: number) => number, a: number[], b: number[], step: number, out: number[]) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.round(l / step));
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t, r = inside(x, y, z);
    if (r > 0.006) out.push(x, y, z, r);
  }
}

/**
 * Where a straight way from `a` to `b` first comes into her, coming from outside: put to `out` (x y z), or nothing
 * if it never does. `inside`: how far in a place is.
 */
function skinOn(inside: (x: number, y: number, z: number) => number, a: number[], b: number[], out: number[]) {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.006);
  const at = (t: number) => inside(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  if (at(0) > 0) return;
  for (let i = 1; i <= n; i++) {
    if (at(i / n) <= 0) continue;
    let lo = (i - 1) / n, hi = i / n;
    for (let k = 0; k < 5; k++) { const m = (lo + hi) / 2; if (at(m) > 0) hi = m; else lo = m; }
    out.push(a[0] + (b[0] - a[0]) * hi, a[1] + (b[1] - a[1]) * hi, a[2] + (b[2] - a[2]) * hi);
    return;
  }
}

const add = (a: number[], d: number[], t: number) => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** a list of places (x y z, and whatever comes after, `per` numbers each) as its image in the mid-plane */
const mirrored = (v: number[], per: number) => v.map((x, i) => (i % per === 0 ? -x : x));

/** the parts of the figure, their joints, and which of them can run into which */
function build(body: BodyMesh) {
  const hip = DIM.HIP, knee = DIM.KNEE, ankle = DIM.ANKLE, { shoulder, elbow, wrist } = JOINT;
  // ---- what each fills
  const trunk: number[][] = [[], [], [], [], []];
  for (let y = H.crotch + 0.025; y < H.top; y += 0.035) cut(inHips, y, trunk[0]);
  for (let y = H.top + 0.01; y < UP.vertex - 0.03; y += 0.035) {
    cut(inTrunk, y, trunk[y < JOINT.chest[1] ? 1 : y < JOINT.neck[1] ? 2 : y < JOINT.head[1] ? 3 : 4]);
  }
  if (!trunk[LP.NECK].length) along(inTrunk, JOINT.neck, JOINT.head, 0.035, trunk[LP.NECK]);
  const inLeg = (x: number, y: number, z: number) => -sdfRest(x, y, z, 1);
  const axis = (y: number) => { const [x, z] = legAxis(y); return [x, y, z]; };
  const thigh: number[] = [], shin: number[] = [], foot: number[] = [], upper: number[] = [], fore: number[] = [], hand: number[] = [];
  for (let y = H.crotch - 0.01; y > knee[1]; y -= 0.03) { const p = axis(y); thigh.push(...p, inLeg(p[0], p[1], p[2])); }
  for (let y = knee[1]; y > ankle[1]; y -= 0.03) { const p = axis(y); shin.push(...p, inLeg(p[0], p[1], p[2])); }
  // The ball of the foot is much wider than it is high. A row down the middle
  // leaves both edges and the toes free to pass through the other shin.
  for (const offset of [0, -0.024, 0.030]) {
    const x = ankle[0] + offset * FOOT;
    for (let z = ankle[2] - 0.03 * FOOT; z < ankle[2] + 0.14 * FOOT; z += 0.025 * FOOT) {
      // In a low, wide section the distance on the axis can be as large as
      // the half-width. Fit the ball between the sole and the instep too.
      let lo = Infinity, hi = -Infinity;
      for (let y = 0.001; y < 0.08; y += 0.002) {
        if (sdfFoot(x, y, z) < 0) { lo = Math.min(y, lo); hi = y; }
      }
      if (hi - lo < 0.01) continue;
      const y = (lo + hi) / 2, r = Math.min(-sdfFoot(x, y, z), (hi - lo) / 2 + 0.001);
      if (r > 0.005) foot.push(x, y, z, r);
    }
  }
  for (const toe of TOES) foot.push(toe.mx, toe.my, toe.mz, toe.rm, toe.tx, toe.ty, toe.tz, toe.rt);
  // Fit each inscribed ball to the skin it missed. The calf is deeper than
  // it is wide, and the toes can reach past the last sample. For a point
  // outside the union, move the nearest centre half the gap towards it
  // and add the same to its radius. This keeps all previous points covered
  // without adding the whole gap on the opposite side of the limb.
  for (const [bone, balls] of [[B.SHIN_L, shin], [B.FOOT_L, foot], [B.THIGH_L, thigh]] as const) {
    const p = body.rest;
    for (let v = 0; v < body.n; v++) {
      const k = v * 3;
      if (body.sideOf[v] || p[k + 1] > H.midThigh || body.boneOf(v) !== bone) continue;
      let best = Infinity, at = 0;
      for (let a = 0; a < balls.length; a += 4) {
        const dx = p[k] - balls[a], dy = p[k + 1] - balls[a + 1], dz = p[k + 2] - balls[a + 2];
        const gap = Math.sqrt(dx * dx + dy * dy + dz * dz) - balls[a + 3];
        if (gap < best) { best = gap; at = a; }
        if (best <= 0) break;
      }
      if (best <= 0) continue;
      const t = 0.5 * best / (balls[at + 3] + best);
      for (let c = 0; c < 3; c++) balls[at + c] += (p[k + c] - balls[at + c]) * t;
      balls[at + 3] += 0.5 * best;
    }
    // Leave 2 mm for tissue motion and compression between the skin and bone.
    for (let a = 3; a < balls.length; a += 4) if (balls[a - 2] <= H.midThigh) balls[a] += 0.002;
  }
  along(inArm, add(shoulder, ARM_A, 0.05), add(elbow, ARM_A, -0.02), 0.03, upper);
  along(inArm, elbow, add(wrist, ARM_A, -0.01), 0.03, fore);
  for (const d of [0, 0.025, 0.055, 0.085]) for (const t of [-0.018, 0, 0.018]) {
    const p = add(add(add(wrist, ARM_A, d * LEN), ARM_F, t * LEN), ARM_P, -0.005 * LEN), r = inArm(p[0], p[1], p[2]);
    if (r > 0.004) hand.push(...p, r);
  }
  // Beyond the palm the fingers curl away from the line of the arm.
  for (const finger of FINGERS) for (let i = 0; i < finger.line.length; i++) hand.push(...finger.line[i], finger.r[i]);
  // ---- what of a foot can come to the floor: the lowest of it, whichever way it is turned
  const sole: number[] = [];
  for (let v = 0; v < body.n; v++) {
    if (body.sideOf[v] === 0 && body.boneOf(v) === B.FOOT_L) sole.push(body.rest[v * 3], body.rest[v * 3 + 1], body.rest[v * 3 + 2]);
  }
  const soles = lowPoints(sole, 300);
  // ---- and what of every other part can: places on its skin, of which those are kept that some way of lying brings
  // lowest. Of the pelvis and the leg they are corners of the skin itself;
  const skin: number[][] = [[], [], [], [], []], thighSkin: number[] = [], shinSkin: number[] = [];
  for (let v = 0; v < body.n; v++) {
    const b = body.boneOf(v), to = b === B.PELVIS ? (body.rest[v * 3 + 1] < H.top + 0.03 ? skin[0] : null) : body.sideOf[v] !== 0 ? null : b === B.THIGH_L ? thighSkin : b === B.SHIN_L ? shinSkin : null;
    to?.push(body.rest[v * 3], body.rest[v * 3 + 1], body.rest[v * 3 + 2]);
  }
  // above the waist, where the shape of her (upperShape.ts) is come upon from outside: level round the trunk at
  // every height, and from all round toward the middle of the head (its crown, the nose and the chin)
  for (let y = H.top + 0.006; y < UP.vertex; y += 0.012) {
    let zc = 0, deep = -1;
    for (let z = -0.12; z <= 0.12; z += 0.01) { const d = inTrunk(0, y, z); if (d > deep) { deep = d; zc = z; } }
    if (deep < 0.003) continue;
    const to = skin[y < JOINT.chest[1] ? 1 : y < JOINT.neck[1] ? 2 : y < JOINT.head[1] ? 3 : 4];
    for (let k = 0; k < 24; k++) { const a = (k + 0.5) * Math.PI / 12; skinOn(inTrunk, [0.3 * Math.cos(a), y, zc + 0.3 * Math.sin(a)], [0, y, zc], to); }
  }
  const crown = [0, UP.chin + 0.11 * LEN, 0];
  for (let k = 0; k < 240; k++) {
    const y = 1 - (2 * (k + 0.5)) / 240, r = Math.sqrt(1 - y * y), a = k * 2.399963229728653, at: number[] = [];
    skinOn(inTrunk, [crown[0] + 0.22 * r * Math.cos(a), crown[1] + 0.22 * y, crown[2] + 0.22 * r * Math.sin(a)], crown, at);
    if (at.length && at[1] >= JOINT.head[1]) skin[4].push(...at);
  }
  // and round the arm all along it, and at the ends of the fingers
  const upperSkin: number[] = [], foreSkin: number[] = [], handSkin: number[] = [];
  const round = (from: number[], long: number, step: number, wide: number, to: number[]) => {
    for (let t = 0; t <= long; t += step) for (let k = 0; k < 12; k++) {
      const a = (k + 0.5) * Math.PI / 6, c = add(from, ARM_A, t);
      skinOn(inArm, add(add(c, ARM_P, wide * Math.cos(a)), ARM_F, wide * Math.sin(a)), c, to);
    }
  };
  round(add(shoulder, ARM_A, 0.02), UPPER_ARM - 0.02, 0.015, 0.10, upperSkin);
  round(elbow, FORE, 0.015, 0.09, foreSkin);
  round(wrist, 0.2 * LEN, 0.008, 0.07, handSkin);
  for (let i = -5; i <= 5; i++) for (let j = -2; j <= 2; j++) {
    const o = add(add(wrist, ARM_F, 0.009 * i), ARM_P, 0.009 * j);
    skinOn(inArm, add(o, ARM_A, 0.27 * LEN), add(o, ARM_A, 0.06 * LEN), handSkin);
  }
  const floorOf = { trunk: skin.map((v) => lowPoints(v, 260)), thigh: lowPoints(thighSkin, 200), shin: lowPoints(shinSkin, 200), upper: lowPoints(upperSkin, 140), fore: lowPoints(foreSkin, 140), hand: lowPoints(handSkin, 120) };

  // ---- the parts. Their shares of her weight, and where along each its weight is, are de Leva's
  // (1996) for women; the trunk is his three lengths of it, the neck taken off the head.
  const part = (name: string, share: number, com: number[], axis: number[], long: number, thick: number, balls: number[], soles?: number[]): PartDef =>
    ({ name, mass: WEIGHT * share, com, axis, long, thick, balls, soles });
  const parts: PartDef[] = [
    part('pelvis', 0.1247, [0, H.hipJoint + 0.04, 0], [1, 0, 0], 0.26, 0.09, trunk[0], floorOf.trunk[0]),
    part('loins', 0.1465, [0, (JOINT.spine[1] + JOINT.chest[1]) / 2, -0.02], [0, 1, 0], 0.16, 0.10, trunk[1], floorOf.trunk[1]),
    part('chest', 0.1545 - 2 * GIRDLE, [0, (JOINT.chest[1] + JOINT.neck[1]) / 2, -0.02], [0, 1, 0], 0.22, 0.12, trunk[2], floorOf.trunk[2]),
    part('neck', 0.012, [0, (JOINT.neck[1] + JOINT.head[1]) / 2, -0.02], [0, 1, 0], 0.08, 0.045, trunk[3], floorOf.trunk[3]),
    part('head', 0.0548, [0, UP.chin + 0.11 * LEN, 0], [0, 1, 0], 0.2, 0.085, trunk[4], floorOf.trunk[4]),
  ];
  // (The collarbones are of the chest, and made fast to it: nothing runs into them, and what could lie on the floor
  // of the shoulder the chest and the arm have. Each is weighed as the half of the shoulders it carries, taken off
  // the chest, and as broad as that is: a thing far lighter than the arm that hangs on it would not hold it still.)
  for (let s = 0; s < 2; s++) parts.push(part('collarbone', GIRDLE, [s ? -0.08 : 0.08, JOINT.clav[1], 0], [1, 0, 0], 0.16, 0.06, []));
  for (let s = 0; s < 2; s++) {
    const m = (v: number[], per = 3) => (s ? mirrored(v, per) : v);
    parts.push(
      part('upper arm', 0.0255, m(add(shoulder, ARM_A, 0.5754 * UPPER_ARM)), m(ARM_A), UPPER_ARM, 0.04, m(upper, 4), m(floorOf.upper)),
      part('forearm', 0.0138, m(add(elbow, ARM_A, 0.4559 * FORE)), m(ARM_A), FORE, 0.03, m(fore, 4), m(floorOf.fore)),
      part('hand', 0.0056, m(add(wrist, ARM_A, 0.065 * LEN)), m(ARM_A), 0.16 * LEN, 0.03, m(hand, 4), m(floorOf.hand)),
    );
  }
  for (let s = 0; s < 2; s++) {
    const m = (v: number[], per = 3) => (s ? mirrored(v, per) : v);
    const [a, g] = legBones(0), la = Math.hypot(a[0], a[1], a[2]), lg = Math.hypot(g[0], g[1], g[2]);
    parts.push(
      part('thigh', 0.1478, m(mix(hip, knee, 0.3612)), m(a.map((v) => v / la)), la, 0.07, m(thigh, 4), m(floorOf.thigh)),
      part('shin', 0.0481, m(mix(knee, ankle, 0.4416)), m(g.map((v) => v / lg)), lg, 0.045, m(shin, 4), m(floorOf.shin)),
      part('foot', 0.0129, m([ankle[0], 0.45 * ankle[1], ankle[2] + 0.05 * FOOT]), [0, 0, 1], 0.22 * FOOT, 0.035, m(foot, 4), m(soles)),
    );
  }

  // ---- the joints
  const ease = [easyArm(0), easyArm(1)];
  const joints: JointDef[] = [];
  for (let s = 0; s < 2; s++) {
    const m = (v: number[]) => (s ? mirrored(v, 3) : v), e = ease[s], A = LP.ARM + s * 3;
    // The shoulder. The arm comes forward to over the head and goes back a little; out to the side nearly level;
    // toward the body it comes to where she carries it at ease, against the side of the chest, further only before
    // the body, and less far behind it, where the shoulder blade turns it outward (upperBody.ts: outward).
    const side = ARM_REST - 0.92 * e.down;
    /** how near the body the arm comes, by how far forward it is */
    const near = (fwd: number) => side + 0.2 * Math.tanh((0.62 * Math.max(0, -fwd)) / 0.2) - 0.55 * ss(0.2, 1.0, fwd);
    joints.push({
      parent: LP.CLAV + s, child: A, at: m(shoulder), frameP: ID, frameC: AT_SHOULDER, mirror: s === 1,
      limit: (a) => {
        let fwd = hold(-a[0], -0.75, 2.7);
        // (Brought back square to that line, not straight out from the body: pushed out only, an arm that swings
        // along it would be lifted on the way back and fall on the way forward, and never come to rest.)
        const in_ = near(fwd) - a[1];
        if (in_ > 0) {
          const slope = (near(fwd + 1e-4) - near(fwd - 1e-4)) / 2e-4;
          fwd = hold(fwd + (in_ * slope) / (1 + slope * slope), -0.75, 2.7);
          a[1] += in_ / (1 + slope * slope);
          a[1] = Math.max(a[1], near(fwd));
        }
        a[0] = -fwd;
        a[1] = Math.min(a[1], 1.4);
        a[2] = hold(a[2], -e.twist - 1.1, -e.twist + 1.1);
      },
      // (How far it is turned about itself is counted as an arm is turned in truth, from where she carries it at
      // ease. Counted as the third of three turns, an arm brought down sideways from over the head would be found
      // turned half round, and held there by what it may not do: out to the side, and never falling.)
      turn: (a, b) => carried(a, b) - carried(-e.fwd, side),
      rest: [-e.fwd, side, -e.twist], stiff: [1.2, 0, 1.4], damp: [0.8, 0.15],
    });
    // The elbow: a hinge, and the forearm turned about itself. Let go it lies a little bent.
    joints.push({
      parent: A, child: A + 1, at: m(elbow), frameP: AT_ELBOW, frameC: AT_ELBOW, mirror: s === 1,
      limit: (a) => { a[0] = hold(a[0], 0, 2.5); a[1] = 0; a[2] = hold(a[2], -1.3, 1.2); },
      rest: [e.elbow + 0.35, 0, -e.turn], stiff: [0.75, 0, 0.35], damp: [0.22, 0.03],
    });
    // The wrist bends toward the palm and the back of the hand, and a little to either side.
    joints.push({
      parent: A + 1, child: A + 2, at: m(wrist), frameP: AT_WRIST, frameC: AT_WRIST, mirror: s === 1,
      limit: (a) => { a[0] = hold(a[0], -1.0, 1.2); a[1] = hold(a[1], -0.4, 0.3); a[2] = 0; },
      rest: [e.wrist + 0.15, 0, 0], stiff: [0.16, 0.2, 0], damp: [0.03, 0.03],
    });
  }
  for (let s = 0; s < 2; s++) {
    const m = (v: number[]) => (s ? mirrored(v, 3) : v), L = LP.LEG + s * 3, kneeAt = (LJ.KNEE + s * 3) * 3;
    const leg: LegPose = { flex: 0, abd: 0, twist: 0, knee: 0, ankle: 0 };
    // The hip: as far as a posed leg goes (clampPose), which depends on how the knee is bent.
    joints.push({
      parent: LP.PELVIS, child: L, at: m(hip), frameP: ID, frameC: ID, mirror: s === 1,
      limit: (a, all) => {
        leg.flex = -a[0]; leg.abd = a[1]; leg.twist = a[2]; leg.knee = hold(all[kneeAt], LIMITS.knee[0], LIMITS.knee[1]);
        clampPose(leg);
        a[0] = -leg.flex; a[1] = leg.abd; a[2] = leg.twist;
      },
      // (a leg that hangs turns a little outward)
      rest: [0, 0, 0.10], stiff: [3, 3, 4], damp: [6, 0.5],
    });
    joints.push({
      parent: L, child: L + 1, at: m(knee), frameP: ID, frameC: ID, mirror: s === 1,
      limit: (a) => { a[0] = hold(a[0], LIMITS.knee[0], LIMITS.knee[1]); a[1] = a[2] = 0; },
      rest: [0.10, 0, 0], stiff: [1.5, 0, 0], damp: [1.8, 1.8],
    });
    // The ankle: up and down as a posed foot goes, and a little to either side and about the shin. A foot that
    // hangs points down by its own weight, as far as the front of the ankle lets it.
    joints.push({
      parent: L + 1, child: L + 2, at: m(ankle), frameP: ID, frameC: ID, mirror: s === 1,
      limit: (a) => { a[0] = hold(a[0], LIMITS.ankle[0], LIMITS.ankle[1]); a[1] = hold(a[1], -0.22, 0.22); a[2] = hold(a[2], -0.14, 0.14); },
      rest: [0.30, 0.06, 0], stiff: [0.55, 1.2, 1.2], damp: [0.15, 0.15],
    });
  }
  // The trunk bends forward further than back, to either side, and turns about itself: at the loins a good deal
  // forward and hardly about itself, at the chest the other way round; the neck and the head share what the neck
  // of a living body does. Let go it lies straight where nothing bends it, and is drawn back there as what binds
  // the back draws it: not so hard that it would hold her up against her weight.
  const bend = (parent: number, child: number, at: number[], lo: number[], hi: number[], stiff: number[], damp: number[]) => joints.push({
    parent, child, at, frameP: ID, frameC: ID, mirror: false,
    limit: (a) => { for (let k = 0; k < 3; k++) a[k] = hold(a[k], lo[k], hi[k]); },
    rest: [0, 0, 0], stiff, damp,
  });
  bend(LP.PELVIS, LP.SPINE, JOINT.spine, [-0.25, -0.25, -0.15], [0.55, 0.25, 0.15], [30, 40, 30], [6, 3]);
  bend(LP.SPINE, LP.CHEST, JOINT.chest, [-0.20, -0.25, -0.35], [0.45, 0.25, 0.35], [30, 40, 25], [5, 2.5]);
  bend(LP.CHEST, LP.NECK, JOINT.neck, [-0.40, -0.30, -0.55], [0.45, 0.30, 0.55], [4, 4, 3], [0.6, 0.3]);
  bend(LP.NECK, LP.HEAD, JOINT.head, [-0.40, -0.25, -0.60], [0.35, 0.25, 0.60], [3, 3, 2], [0.4, 0.2]);
  // (a collarbone stays on the chest as it lies when she carries her arms at ease)
  for (let s = 0; s < 2; s++) joints.push({
    parent: LP.CHEST, child: LP.CLAV + s, at: s ? mirrored(JOINT.clav, 3) : JOINT.clav, frameP: qz(-0.08 * ease[s].down - ease[s].drop), frameC: ID, mirror: s === 1,
    limit: (a) => { a[0] = a[1] = a[2] = 0; }, rest: [0, 0, 0], stiff: [0, 0, 0], damp: [0, 0],
  });

  // ---- what can run into what: an arm into the trunk, the legs and the other arm; a leg into the other leg, and
  // (when she folds up, or lies on them) into the trunk above where it hangs
  const pairs: [number, number][] = [];
  for (let s = 0; s < 2; s++) for (let k = 0; k < 3; k++) {
    const a = LP.ARM + s * 3 + k;
    for (let t = LP.PELVIS; t <= LP.HEAD; t++) pairs.push([a, t]);
    for (let l = LP.LEG; l < LP.N; l++) pairs.push([a, l]);
    if (s === 0) for (let o = 0; o < 3; o++) pairs.push([a, LP.ARM + 3 + o]);
  }
  for (let k = 0; k < 3; k++) for (let o = 0; o < 3; o++) pairs.push([LP.LEG + k, LP.LEG + 3 + o]);
  for (let s = 0; s < 2; s++) for (let k = 0; k < 3; k++) for (let t = LP.PELVIS; t <= LP.HEAD; t++) {
    // (the thigh is one flesh with the pelvis, and how far it comes up before the belly its joint says)
    if (k > 0 || t > LP.SPINE) pairs.push([LP.LEG + s * 3 + k, t]);
  }
  return { parts, joints, pairs };
}

/** Keep the instep and ankle, bend the toes as in the skin, and add the sole, heel and point of the shoes. */
function withShoes(parts: PartDef[], { low, pitch }: Footwear): PartDef[] {
  const foot = parts[LP.LEG + 2], { at, dir } = KNUCKLES;
  const turn = (a: number): Q => [dir[0] * Math.sin(-a / 2), 0, dir[2] * Math.sin(-a / 2), Math.cos(a / 2)];
  const bend = (samples: number[], stride: number) => {
    const out = samples.slice();
    for (let i = 0; i < out.length; i += stride) {
      const a = pitch * ss(-0.012, 0.012, aheadOfKnuckles(out[i], out[i + 2]));
      if (!a) continue;
      const r = qrot(turn(a), [out[i] - at[0], out[i + 1] - at[1], out[i + 2] - at[2]]);
      for (let k = 0; k < 3; k++) out[i + k] = at[k] + r[k];
    }
    return out;
  };
  const balls = bend(foot.balls!, 4), soles = bend(foot.soles!, 3);
  // The rigid body's samples are in the unturned figure, whereas the shoe is measured from the ankle.
  const shoe = Array.from(low, (x, i) => x + DIM.ANKLE[i % 3]);
  soles.push(...shoe);
  // In the foot's frame the bottom of the heel is lowest and the point furthest forward.
  // Average over the end of each to find the centre, then follow the taper back to the foot.
  const end = (axis: number, sign: number) => {
    let far = -Infinity, n = 0;
    const centre = [0, 0, 0];
    for (let i = axis; i < shoe.length; i += 3) far = Math.max(far, sign * shoe[i]);
    for (let i = 0; i < shoe.length; i += 3) {
      if (sign * shoe[i + axis] < far - 0.005) continue;
      for (let k = 0; k < 3; k++) centre[k] += shoe[i + k];
      n++;
    }
    return centre.map((v) => v / n);
  };
  const heel = end(1, -1), point = end(2, 1), up = qrot(turn(pitch), [0, 1, 0]), back = qrot(turn(pitch), [0, 0, -1]);
  const height = -heel[1] / up[1];
  for (let i = 0; i <= 9; i++) balls.push(...add(heel, up, height * i / 9), 0.005 + 0.011 * (i / 9) ** 3);
  for (let i = 0; i <= 5; i++) balls.push(...add(point, back, i * 0.01), 0.006 + 0.002 * i);
  const shod = parts.slice();
  shod[LP.LEG + 2] = { ...foot, balls, soles };
  shod[LP.LEG + 5] = { ...parts[LP.LEG + 5], balls: mirrored(balls, 4), soles: mirrored(soles, 3) };
  return shod;
}

/** the bone of the rig each part of the trunk and each collarbone goes with */
const TRUNK_BONE = [UB.PELVIS, UB.SPINE, UB.CHEST, UB.NECK, UB.HEAD, UB.CLAV, UB.CLAV + ARM_BONES];
/** and of an arm's parts: the upper arm, the wrist end of the forearm, the hand */
const ARM_BONE = [UB.UPPER, UB.TWIST, UB.HAND];

export class Loose {
  /** off: she stands by herself. in: she is let go. out: she is on her way back to standing. */
  phase: 'off' | 'in' | 'out' = 'off';
  /**
   * How far off the floor she is held up now, metres; let go wholly, how far the middle of her trunk is from where
   * it is as she stands (under it, as she lies), and how far aside of that (x, z). What looks at her goes by these.
   * (They wait while a hand has her: see update.)
   */
  lift = 0;
  aside = [0, 0];
  private lifted = 0;
  private asided = [0, 0];
  private readonly bare: Model;
  private readonly dressed?: Model;
  private model: Model;
  get doll() { return this.model.doll; }
  private get parts() { return this.model.parts; }
  /** nothing of her is held */
  private full = false;
  /** she has lain, and is lifted to where she hangs: for so long, seconds */
  private raised = false;
  private rise = LIFTS;
  /** once she hangs she is to stand */
  private after = false;
  /** her knees have yet to give */
  private gives = false;
  /** seconds since she was let go, taken by the trunk, or began to stand again */
  private t = 0;
  /** the pelvis as it was when she was let go or taken by the trunk: where, how turned, and how the trunk lay on it */
  private from = { x: 0, y: 0, z: 0, q: ID };
  /** where the trunk comes to stand, before the rig is moved there */
  private o = new Float64Array(NUB * 3);
  private q = new Float64Array(NUB * 4);
  /** her toes as they were when she was let go */
  private toes = [0, 0];
  /** as she hung when she began to stand again: the pelvis, the legs, each foot against its shin, the toes */
  private hung = { pelvis: { x: 0, y: 0, z: 0 }, q: ID, leg: [zero(), zero()], foot: [ID, ID] as Q[], toes: [0, 0] };
  /** what the rig takes of her as she is let go (upperBody.ts: limp) */
  private arms = { q: new Float64Array(32), share: 1, trunk: new Float64Array(24), whole: 0 };
  private stood: PelvisPose = { x: 0, y: 0, z: 0, roll: 0, yaw: 0, pitch: 0 };

  constructor(private skel: Skeleton, private rig: UpperRig, body: BodyMesh, private balance: Balance, private pose: PoseController, private shoes?: Footwear) {
    const { parts, joints, pairs } = build(body);
    // Ragdoll packs the contact shapes at construction. Both sets share all but the feet.
    const make = (parts: PartDef[]) => {
      const doll = new Ragdoll(parts, joints, pairs);
      doll.floor = balance.floor;
      for (let i = 0; i < LP.ARM; i++) doll.hold(i, true);
      // (as she stands at ease her arms lie against her: no nearer than that are they held off her)
      this.seat(0, { parts, doll });
      doll.spare();
      return { parts, doll };
    };
    this.model = this.bare = make(parts);
    if (shoes?.low.length) {
      this.dressed = make(withShoes(parts, shoes));
      if (shoes.shod()) this.model = this.dressed;
    }
  }

  /** The hips and the covered part of each thigh bear weight through the skirt.
   * `clearance` is measured from world zero, the bare sole plane can differ slightly. */
  skirt(clearance: number, hem: number) {
    const pad = clearance > 0 ? Math.max(0, clearance - this.balance.floor) : 0;
    for (const model of [this.bare, this.dressed]) {
      if (!model) continue;
      model.doll.pad(LP.PELVIS, pad);
      for (const thigh of [LP.LEG, LP.LEG + 3]) model.doll.pad(thigh, pad, hem - model.parts[thigh].com[1]);
    }
  }

  /** she is let go and held up, or stands by herself */
  get held(): boolean {
    return this.phase === 'in';
  }

  /** how she is let go now (lifted from where she lay, she hangs: 'half') */
  get slack(): Slack {
    return this.phase !== 'in' ? 'off' : this.full ? 'full' : 'half';
  }

  /** her trunk may lie any way round: she is let go wholly, or is being lifted from where she lay */
  get lies(): boolean {
    return this.phase === 'in' && (this.full || (this.raised && this.t < this.rise));
  }

  /** nothing of what hangs or lies moves any more */
  get still(): boolean {
    return this.phase === 'off' || (this.phase === 'in' && !this.after && (this.full || this.t >= this.rise) && this.doll.still);
  }

  set(mode: Slack) {
    if (mode === 'off') {
      if (this.phase !== 'in') return;
      // (from lying she is lifted to where she hangs first, and stands from there)
      if (this.full) this.take();
      if (this.raised && this.t < this.rise) this.after = true;
      else this.stand();
      return;
    }
    this.after = false;
    if (this.phase !== 'in') {
      const sk = this.skel;
      // Keep one contact shape all the way through the fall, lift and return to standing.
      this.model = this.dressed && this.shoes!.shod() ? this.dressed : this.bare;
      this.seat(1 / 60);
      Object.assign(this.from, { x: sk.pelvis.x, y: sk.pelvis.y, z: sk.pelvis.z, q: [sk.q[0], sk.q[1], sk.q[2], sk.q[3]] });
      this.toes = [sk.toes[0], sk.toes[1]];
      this.rig.limp = this.arms;
      this.arms.share = 1;
      this.arms.whole = 0;
      this.lifted = this.lift;
      this.asided = [this.aside[0], this.aside[1]];
      this.full = this.raised = false;
      this.rise = LIFTS;
      this.write();
      this.phase = 'in';
      this.t = 0;
    }
    if (mode === 'full' && !this.full) {
      for (let i = 0; i < LP.ARM; i++) this.doll.hold(i, false);
      this.full = this.gives = true;
      this.write();
    } else if (mode === 'half' && this.full) this.take();
  }

  /** she lies, and is taken by the trunk: from now on that is held, and goes to where she hangs */
  private take() {
    const sk = this.skel, F = this.from;
    Object.assign(F, { x: sk.pelvis.x, y: sk.pelvis.y, z: sk.pelvis.z, q: [sk.q[0], sk.q[1], sk.q[2], sk.q[3]] });
    for (let i = 0; i < LP.ARM; i++) this.doll.hold(i, true);
    this.full = false;
    this.raised = true;
    // (the further she has to be turned upright, the longer it takes)
    this.rise = LIFTS * (1 + 0.6 * 2 * Math.acos(Math.min(1, Math.abs(F.q[3]))));
    this.lifted = this.lift;
    this.asided = [this.aside[0], this.aside[1]];
    if (this.doll.hand && this.doll.hand.part < LP.ARM) this.doll.hand = null;
    this.t = 0;
  }

  /** she hangs, and begins to stand again */
  private stand() {
    const sk = this.skel, h = this.hung;
    Object.assign(h.pelvis, { x: sk.pelvis.x, y: sk.pelvis.y, z: sk.pelvis.z });
    h.q = [sk.q[0], sk.q[1], sk.q[2], sk.q[3]];
    for (let s = 0; s < 2; s++) {
      Object.assign(h.leg[s], sk.leg[s]);
      const b = (2 + s * 3) * 4, f = (3 + s * 3) * 4;
      h.foot[s] = qmul(qconj([sk.q[b], sk.q[b + 1], sk.q[b + 2], sk.q[b + 3]]), [sk.q[f], sk.q[f + 1], sk.q[f + 2], sk.q[f + 3]]);
      h.toes[s] = sk.toes[s];
    }
    this.doll.hand = null;
    this.lifted = this.lift;
    this.asided = [this.aside[0], this.aside[1]];
    this.after = false;
    this.pose.rest();
    this.phase = 'out';
    this.t = 0;
  }

  /** the parts are put where the bones are now; `dt`: they go on as fast as the pelvis and the legs went in the last step of that length */
  private seat(dt: number, { doll, parts } = this.model) {
    const { skel, rig } = this;
    doll.begin();
    const going = dt > 0 ? [0, 1, 2].map((a) => (skel.o[a] - skel.prevO[a]) / dt) : undefined;
    TRUNK_BONE.forEach((b, i) => doll.place(i, rig.o.subarray(b * 3, b * 3 + 3), rig.restO.subarray(b * 3, b * 3 + 3), parts[i].com, rig.q.subarray(b * 4, b * 4 + 4), going));
    for (let s = 0; s < 2; s++) for (let k = 0; k < 3; k++) {
      const i = LP.ARM + s * 3 + k, b = ARM_BONE[k] + s * ARM_BONES;
      doll.place(i, rig.o.subarray(b * 3, b * 3 + 3), rig.restO.subarray(b * 3, b * 3 + 3), parts[i].com, rig.q.subarray(b * 4, b * 4 + 4), going);
      const l = LP.LEG + s * 3 + k, c = 1 + s * 3 + k, com = parts[l].com, r = skel.restO, d = [com[0] - r[c * 3], com[1] - r[c * 3 + 1], com[2] - r[c * 3 + 2]];
      let v: number[] | undefined;
      if (dt > 0) {
        const R = skel.R, P = skel.prevR, o = skel.o, p = skel.prevO, m = c * 9;
        v = [0, 1, 2].map((a) => (o[c * 3 + a] - p[c * 3 + a] + (R[m + a * 3] - P[m + a * 3]) * d[0] + (R[m + a * 3 + 1] - P[m + a * 3 + 1]) * d[1] + (R[m + a * 3 + 2] - P[m + a * 3 + 2]) * d[2]) / dt);
      }
      doll.place(l, skel.o.subarray(c * 3, c * 3 + 3), r.subarray(c * 3, c * 3 + 3), com, skel.q.subarray(c * 4, c * 4 + 4), v);
    }
    doll.read();
  }

  /**
   * The angles of the legs and the turns of the arms, as the parts hang now, to the skeleton and the rig; and of
   * her let go wholly, where the pelvis has come to lie and how the trunk lies on it.
   */
  private write() {
    const { doll, skel, arms } = this, e = doll.ang, q = doll.q;
    const at = (i: number): Q => [q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]];
    if (this.full) {
      const P = skel.pelvis, r = skel.restO, o = [0, 0, 0];
      doll.bone(LP.PELVIS, r.subarray(0, 3), this.parts[LP.PELVIS].com, o);
      P.x = o[0] - r[0]; P.y = o[1] - r[1]; P.z = o[2] - r[2];
      P.roll = P.yaw = P.pitch = 0;
      skel.pelvisQ = at(LP.PELVIS);
      for (let i = 0; i < 4; i++) arms.trunk.set(qmul(qconj(at(i)), at(i + 1)), i * 4);
      for (let s = 0; s < 2; s++) arms.trunk.set(qmul(qconj(at(LP.CHEST)), at(LP.CLAV + s)), (4 + s) * 4);
      arms.whole = 1;
    }
    for (let s = 0; s < 2; s++) {
      const h = (LJ.HIP + s * 3) * 3, l = skel.leg[s], f = (LP.LEG + s * 3 + 2) * 4;
      l.flex = -e[h]; l.abd = e[h + 1]; l.twist = e[h + 2]; l.knee = Math.max(0, e[h + 3]); l.ankle = e[h + 6];
      skel.footQ[s] = [q[f], q[f + 1], q[f + 2], q[f + 3]];
      const side = (t: Q) => (s ? mirrorQ(t) : t), A = LP.ARM + s * 3, j = (LJ.SHOULDER + s * 3) * 3;
      arms.q.set(qmul(qconj(at(LP.CLAV + s)), at(A)), s * 16);
      arms.q.set(side(qmul(qmul(AT_ELBOW, qx(e[j + 3])), qconj(AT_ELBOW))), s * 16 + 4);
      arms.q.set(side(qmul(qmul(AT_ELBOW, qy(e[j + 5])), qconj(AT_ELBOW))), s * 16 + 8);
      arms.q.set(qmul(qconj(at(A + 1)), at(A + 2)), s * 16 + 12);
    }
    // Closing the chain of joints at its exact bone lengths can put a rigid heel below the
    // floor even when the corresponding part of the doll is on it.
    if (this.model === this.dressed) skel.pelvis.y += this.underFeet();
  }

  /** Floor clearance of the skeleton as it will be drawn, including the length of the shoes. */
  private underFeet(): number {
    const { skel } = this, P = skel.pelvis, qp = skel.pelvisQ ?? pelvisQuat(P);
    let low = 0;
    for (let s = 0; s < 2; s++) {
      const [a, g] = legBones(s), hip = skel.hipAt(s, P, qp), l = skel.leg[s], qt = qmul(qp, hipQuat(s, l));
      const ankle = hip[1] + qrot(qt, a)[1] + qrot(qmul(qt, qx(l.knee)), g)[1];
      const S = this.parts[LP.LEG + s * 3 + 2].soles!, r = skel.restO, b = (3 + s * 3) * 3;
      const u = qrot(qconj(skel.footQ[s]!), [0, 1, 0]);
      const y = ankle - this.balance.floor - u[0] * r[b] - u[1] * r[b + 1] - u[2] * r[b + 2];
      for (let i = 0; i < S.length; i += 3) low = Math.max(low, -(y + u[0] * S[i] + u[1] * S[i + 1] + u[2] * S[i + 2]));
    }
    return low;
  }

  /** how far under the floor the lowest of the trunk would be, with its bones where `o` and `q` (of the rig) have them */
  private under(): number {
    const { rig, parts } = this;
    let low = 0;
    for (let i = 0; i <= LP.HEAD; i++) {
      const b = TRUNK_BONE[i], S = parts[i].soles!, r = rig.restO, qb: Q = [this.q[b * 4], this.q[b * 4 + 1], this.q[b * 4 + 2], this.q[b * 4 + 3]];
      // (which way is up, as the bone has it: see Ragdoll.ground)
      const u = qrot(qconj(qb), [0, 1, 0]), y = this.o[b * 3 + 1] - this.balance.floor - (u[0] * r[b * 3] + u[1] * r[b * 3 + 1] + u[2] * r[b * 3 + 2]);
      for (let k = 0; k < S.length; k += 3) low = Math.max(low, -(y + u[0] * S[k] + u[1] * S[k + 1] + u[2] * S[k + 2]));
    }
    return low;
  }

  /**
   * A step on. Let go: the trunk is held where it hangs, or goes as its weight has it too, and the limbs go as theirs
   * has them. On her way back to standing: `pose` and `balance` have just said how she stands by herself (the
   * skeleton has that now), and she goes over to it from how she hung.
   */
  update(dt: number) {
    const { skel, rig, doll } = this;
    this.t += dt;
    if (this.phase === 'in') {
      if (this.full) {
        if (this.gives) {
          this.gives = false;
          const fwd = qrot([doll.q[0], doll.q[1], doll.q[2], doll.q[3]], [0, 0, 1]), knee = [0, 0, 0];
          for (let s = 0; s < 2; s++) for (let k = 0; k < 2; k++) {
            const i = LP.LEG + s * 3 + k, f = (k ? GIVE.shin : GIVE.thigh) * (s ? GIVE.other : 1) / dt;
            doll.bone(LP.LEG + s * 3 + 1, skel.restO.subarray((2 + s * 3) * 3, (2 + s * 3) * 3 + 3), this.parts[LP.LEG + s * 3 + 1].com, knee);
            doll.push(i, knee, [fwd[0] * f, fwd[1] * f, fwd[2] * f]);
          }
        }
        doll.step(dt);
        this.write();
        // Where the middle of her trunk has gone from where it is as she stands: followed a little late, and not at
        // every knock. And not while a hand has her: the hand is where it is in the picture, and a picture that went
        // after her would take the hand along with it, and the hand her, without end. (Held by a hand that was not
        // quite still she slid on over the floor, 0.2 m a second.) Let go, she is followed again from where it stopped.
        if (!doll.hand) {
          const a = LP.PELVIS, b = LP.CHEST, ca = this.parts[a].com, cb = this.parts[b].com, x = doll.x, k = 1 - Math.exp(-dt / FOLLOWS);
          const gone = (c: number) => (x[a * 3 + c] - ca[c] + x[b * 3 + c] - cb[c]) / 2;
          this.lift += (gone(1) - this.lift) * k;
          this.aside[0] += (gone(0) - this.aside[0]) * k; this.aside[1] += (gone(2) - this.aside[1]) * k;
        }
      } else {
        const up = ss(0, this.rise, this.t), P = skel.pelvis, F = this.from;
        P.x = F.x * (1 - up); P.z = F.z * (1 - up);
        P.y = F.y + (LIFT - F.y) * up;
        P.roll = P.yaw = P.pitch = 0;
        const qp = skel.pelvisQ = qslerp(F.q, ID, up), r = skel.restO;
        // (lifted from where she lay, her trunk straightens as it comes upright)
        this.arms.whole = this.raised ? 1 - up : 0;
        this.lift = this.lifted + (LIFT - this.lifted) * up;
        this.aside[0] = this.asided[0] * (1 - up); this.aside[1] = this.asided[1] * (1 - up);
        rig.trunk([r[0] + P.x, r[1] + P.y, r[2] + P.z], qp, this.o, this.q);
        if (this.raised && up < 1) {
          // (and nothing of it goes into the floor on the way)
          const low = this.under();
          if (low > 0) { P.y += low; for (const b of TRUNK_BONE) this.o[b * 3 + 1] += low; }
        }
        TRUNK_BONE.forEach((b, i) => doll.place(i, this.o.subarray(b * 3, b * 3 + 3), rig.restO.subarray(b * 3, b * 3 + 3), this.parts[i].com, this.q.subarray(b * 4, b * 4 + 4)));
        doll.step(dt);
        this.write();
        if (this.after && up >= 1) { this.stand(); return; }
      }
      // The toes can curl freely only outside a shoe.
      for (let s = 0; s < 2; s++) {
        if (this.model === this.dressed) { skel.toes[s] = this.shoes!.pitch; continue; }
        const high = ss(0.02, 0.07, doll.x[(LP.LEG + s * 3 + 2) * 3 + 1] - this.parts[LP.LEG + s * 3 + 2].com[1]);
        skel.toes[s] = this.toes[s] * (1 - ss(0, 0.3, this.t)) - 0.1 * high;
      }
      return;
    }
    if (this.phase !== 'out') return;
    const m = ss(0, STANDS, this.t), h = this.hung, P = skel.pelvis;
    this.lift = this.lifted * (1 - m);
    this.aside[0] = this.asided[0] * (1 - m); this.aside[1] = this.asided[1] * (1 - m);
    // (the pelvis as she stands by herself, kept before it is changed: the feet are read against it below)
    Object.assign(this.stood, P);
    const qStood = pelvisQuat(this.stood), qp = m >= 1 ? qStood : qslerp(h.q, qStood, m);
    for (const k of ['x', 'y', 'z'] as const) P[k] = h.pelvis[k] + (P[k] - h.pelvis[k]) * m;
    skel.pelvisQ = qp;
    for (let s = 0; s < 2; s++) {
      const l = skel.leg[s], shin = (q: Q, g: LegPose) => qmul(qmul(q, hipQuat(s, g)), qx(g.knee));
      // (the foot against its shin, as it stands by itself: read before the leg is changed)
      const stands = qmul(qconj(shin(qStood, l)), skel.footQ[s] ?? qmul(shin(qStood, l), qx(l.ankle)));
      for (const k of ['flex', 'abd', 'twist', 'knee', 'ankle'] as const) l[k] = h.leg[s][k] + (l[k] - h.leg[s][k]) * m;
      const qs = shin(qp, l), qf = qmul(qs, qslerp(h.foot[s], stands, m));
      skel.footQ[s] = qf;
      skel.toes[s] = h.toes[s] + (skel.toes[s] - h.toes[s]) * m;
    }
    // (no foot goes into the floor on the way: she is let down no faster than her feet come level)
    P.y += this.underFeet();
    this.arms.share = 1 - m;
    if (m >= 1) {
      this.phase = 'off';
      rig.limp = null;
      skel.pelvisQ = null;
    }
  }

  // ---- a hand on her
  /** a hand takes a part at a place of it (in the room): false if that part is held, and nothing a hand can move */
  grab(part: number, world: number[]): boolean {
    if (this.phase !== 'in' || (part < LP.ARM && !this.full)) return false;
    this.doll.hand = { part, at: this.doll.local(part, world), to: [world[0], world[1], world[2]], most: part < LP.ARM ? HAND.trunk : part < LP.LEG ? HAND.arm : HAND.leg };
    return true;
  }

  dragTo(world: number[]) {
    const g = this.doll.hand;
    if (g) g.to = [world[0], world[1], world[2]];
  }

  release() {
    this.doll.hand = null;
  }

  /** the part a hand has (-1: none) */
  get taken(): number {
    return this.doll.hand?.part ?? -1;
  }

  /** the knit on a leg is pulled out by a hand, from `at` by `by`: the leg goes after it */
  pull(bone: number, at: number[], by: number[]) {
    if (this.phase !== 'in' || (bone < 1 && !this.full)) return;
    const l = Math.hypot(by[0], by[1], by[2]), f = Math.min(KNIT.most, KNIT.by * l) / (l || 1);
    this.doll.push(partOfLeg(bone), at, [by[0] * f, by[1] * f, by[2] * f]);
  }

  /** a part is given a knock at a place of it: so many newton seconds */
  knock(part: number, at: number[], by: number[], dt: number) {
    if (this.phase !== 'in' || (part < LP.ARM && !this.full)) return;
    this.doll.push(part, at, [by[0] / dt, by[1] / dt, by[2] / dt]);
  }
}

function zero(): LegPose {
  return { flex: 0, abd: 0, twist: 0, knee: 0, ankle: 0 };
}

/** the part a bone of the legs is (skeleton.ts: thigh, shin and foot of the +X leg are 1, 2, 3) */
export const partOfLeg = (bone: number) => (bone < 1 ? LP.PELVIS : LP.LEG + bone - 1);
/** the part a bone above the waist is (upperBody.ts): the fingers are the hand's, the two ends of the forearm one part */
export function partOfUpper(bone: number): number {
  if (bone < UB.CLAV) return bone;
  const s = bone >= UB.CLAV + ARM_BONES ? 1 : 0, k = bone - s * ARM_BONES;
  return k === UB.CLAV ? LP.CLAV + s : LP.ARM + s * 3 + (k === UB.UPPER ? 0 : k < UB.HAND ? 1 : 2);
}
