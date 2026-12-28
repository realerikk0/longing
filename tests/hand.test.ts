// The hands as they are drawn (src/body/handModel.ts), without a page.
//
// 1. The mesh: whole, small enough, the same on both sides, its triangles facing outward.
// 2. The measures of a hand against the survey (AIST/HQL 2003, women), and the sizes of its nails.
// 3. Its open end lies on the forearm that upperShape.ts has, so that the arm goes on in it without a step,
//    and the coarse stand-in by which the light goes lies under its skin and close to it.
// 4. The bones: every vertex follows bones of its own finger, and no finger goes through its neighbour.
// 5. The arms: the hands hang clear of the skirt and of the hips, and are not each other's image.

import { describe, expect, it } from 'vitest';
import { BodyMesh } from '../src/body/bodyMesh';
import { HAND_AT, HAND_CODE, HAND_COUNT, HAND_JOINTS, HAND_NAILS } from '../src/body/handCode';
import { handMesh } from '../src/body/handModel';
import { BodyCollider } from '../src/body/sdf';
import { Skeleton } from '../src/body/skeleton';
import { ARM_BONES, type ArmPose, Skinned, UB, UpperRig, easyArm } from '../src/body/upperBody';
import { TOP, pastWrist, skinPart, underNet } from '../src/body/upperMesh';
import { ARM_A, ARM_F, ARM_P, FINGERS, JOINT, LEN, partDist, sdfUpper } from '../src/body/upperShape';
import { SU, SV, Skirt } from '../src/sim/skirt';

const raw = handMesh(), net = skinPart('hands'), N = net.n / 2;
const at = (p: ArrayLike<number>, v: number) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]];
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const from = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const far = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** a vertex of the +X hand in the frame of the hand, millimetres: toward the fingertips, toward the thumb, out of the back of the hand */
const inHand = (v: number) => { const q = from(at(net.pos, v), JOINT.wrist); return [ARM_A, ARM_F, ARM_P].map((a) => dot(q, a) * 1000); };
/** how much of a vertex each finger has, thumb first */
const share = (v: number) => {
  const out = [0, 0, 0, 0, 0];
  for (let k = v * 4; k < v * 4 + 4; k++) { const b = net.bones!.wIdx[k] - UB.FINGER; if (b >= 0 && net.bones!.wVal[k] > 0) out[Math.floor(b / 3)] += net.bones!.wVal[k]; }
  return out;
};
const DEG = Math.PI / 180;

describe('the hands: the mesh', () => {
  it('is whole: no number missing, no hole, nowhere three sheets on an edge', () => {
    for (const a of [net.pos, net.nrm, net.bones!.wVal, net.place]) for (const v of a) if (!Number.isFinite(v)) throw new Error('not a number');
    const edges = new Map<number, number>();
    for (let t = 0; t < net.indices.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = net.indices[t + k], b = net.indices[t + ((k + 1) % 3)], key = Math.min(a, b) * net.n + Math.max(a, b);
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    const open = [...edges].filter((e) => e[1] === 1);
    expect([...edges.values()].every((n) => n <= 2)).toBe(true);
    // (open only at its end, well inside the sleeve)
    for (const [key] of open) expect(pastWrist(...(at(net.pos, key % net.n) as [number, number, number]))).toBeLessThan(TOP.cuff - 0.025);
    expect(new Set(net.indices).size).toBe(net.n);
  });
  it('is no more than the page can carry: 16,000 vertices for both, 60 kilobytes of code', () => {
    expect(net.n).toBeLessThan(16000);
    expect(HAND_COUNT.cage + HAND_COUNT.mid + HAND_COUNT.small).toBe(N);
    expect(HAND_CODE.length).toBeLessThan(60000);
    expect(Math.max(...Object.values(HAND_AT).map(([a, l]) => a + l))).toBeLessThanOrEqual((HAND_CODE.length * 3) / 4);
  });
  it('is the same on both sides', () => {
    for (let v = 0; v < N; v++) {
      for (const a of [net.pos, net.nrm]) { expect(a[(N + v) * 3]).toBe(-a[v * 3]); expect(a[(N + v) * 3 + 1]).toBe(a[v * 3 + 1]); expect(a[(N + v) * 3 + 2]).toBe(a[v * 3 + 2]); }
      for (let k = 0; k < 4; k++) if (net.bones!.wVal[v * 4 + k] > 0) expect(net.bones!.wIdx[(N + v) * 4 + k] - net.bones!.wIdx[v * 4 + k]).toBe(ARM_BONES);
    }
  });
  it('its triangles face the way its normals do, and those are of length one', () => {
    let against = 0;
    for (let v = 0; v < net.n; v++) expect(Math.hypot(...at(net.nrm, v))).toBeCloseTo(1, 4);
    for (let t = 0; t < net.indices.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => net.indices[t + k]), p = at(net.pos, a), u = from(at(net.pos, b), p), w = from(at(net.pos, c), p);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      if (dot(n, at(net.nrm, a)) + dot(n, at(net.nrm, b)) + dot(n, at(net.nrm, c)) <= 0) against++;
    }
    // (deep in the folds between the fingers a few of a tenth of a square millimetre are turned over)
    expect(against).toBeLessThan((net.indices.length / 3) * 0.001);
  });
});

describe('the hands: measures', () => {
  it('length, breadth and thickness', () => {
    // from the middle of the wrist along the middle finger laid out straight: 173 mm in the survey
    const J = HAND_JOINTS[2], long = J[0][0] + far(J[0], J[1]) + far(J[1], J[2]) + far(J[2], J[3]);
    expect(Math.abs(long / 173 - 1)).toBeLessThan(0.03);
    // across the knuckles without the thumb: 74 mm, and this is a slim hand
    const across = Array.from({ length: N }, (_, v) => v).filter((v) => Math.abs(inHand(v)[0] - 75 * LEN) < 2.5 && share(v)[0] < 0.3).map(inHand);
    const wide = Math.max(...across.map((q) => q[1])) - Math.min(...across.map((q) => q[1]));
    expect(wide / LEN / 74).toBeGreaterThan(0.93); expect(wide / LEN / 74).toBeLessThan(1.03);
    // and through the hand behind the middle finger's knuckle: 26 mm
    const mid = across.filter((q) => Math.abs(q[1] - FINGERS[2].joint[0][2] * 1000 + JOINT.wrist[2] * 1000) < 5);
    const thick = Math.max(...mid.map((q) => q[2])) - Math.min(...mid.map((q) => q[2]));
    expect(Math.abs(thick / LEN / 26 - 1)).toBeLessThan(0.12);
  });
  it('the nails: a little longer than broad, broadest on the thumb, where the ends of the fingers are', () => {
    const size = HAND_NAILS.map(([a, b]) => [2 / Math.hypot(a[0], a[1], a[2]), 2 / Math.hypot(b[0], b[1], b[2])].map((v) => v * LEN));
    size.forEach(([wide, long], f) => { expect(wide).toBeGreaterThan(f === 4 ? 6 : 7); expect(wide).toBeLessThan(f === 0 ? 12 : 9.5); expect(long / wide).toBeGreaterThan(1.05); expect(long / wide).toBeLessThan(1.7); });
    expect(size[0][0]).toBe(Math.max(...size.map((s) => s[0])));
    for (let f = 0; f < 5; f++) {
      // the vertices of the nail: enough of them to be round, facing one way, within 16 mm of the finger's end
      const on = Array.from({ length: N }, (_, v) => v).filter((v) => share(v)[f] > 0.5 && Math.hypot(net.place[v * 3], net.place[v * 3 + 1]) < 1);
      expect(on.length, `finger ${f}`).toBeGreaterThan(40);
      const face = [0, 1, 2].map((k) => HAND_NAILS[f][2][0] * ARM_A[k] + HAND_NAILS[f][2][1] * ARM_F[k] + HAND_NAILS[f][2][2] * ARM_P[k]);
      for (const v of on) { if (Math.hypot(net.place[v * 3], net.place[v * 3 + 1]) < 0.9) expect(dot(at(net.nrm, v), face), `finger ${f}`).toBeGreaterThan(0.1); expect(far(at(net.pos, v), FINGERS[f].joint[3])).toBeLessThan(0.016 * LEN); }
    }
    // and nowhere else is there one
    for (let v = 0; v < net.n; v++) if (Math.hypot(net.place[v * 3], net.place[v * 3 + 1]) < 1.4) expect(Math.max(...share(v % N))).toBeGreaterThan(0.95);
  });
  it('the back of the hand is not smooth: hollows between the knuckles and, fainter, between the tendons', () => {
    for (let v = 0; v < net.n; v++) { const h = net.place[v * 3 + 2]; expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThanOrEqual(1); }
    /** how hollow the back of the hand is within a box, millimetres from the wrist and toward the thumb */
    const back = Array.from({ length: N }, (_, v) => v).filter((v) => dot(at(net.nrm, v), ARM_P) > 0.3);
    const hollow = (d: number[], t: number[]) => {
      const all = back.filter((v) => { const q = inHand(v); return q[0] > d[0] && q[0] < d[1] && q[1] > t[0] && q[1] < t[1]; }).map((v) => net.place[v * 3 + 2]);
      return { most: Math.max(...all), mean: all.reduce((a, b) => a + b, 0) / all.length };
    };
    const J = HAND_JOINTS.map((j) => [j[0][0] * LEN, j[0][1] * LEN]);
    for (let f = 1; f < 5; f++) expect(hollow([J[f][0] - 3, J[f][0] + 3], [J[f][1] - 3, J[f][1] + 3]).mean, `on the knuckle of ${f}`).toBeLessThan(0.2);
    for (let f = 1; f < 4; f++) expect(hollow([J[f + 1][0] + 5, J[f + 1][0] + 25], [J[f + 1][1], J[f][1]]).most, `between the knuckles of ${f} and ${f + 1}`).toBeGreaterThan(0.8);
    // (halfway down the hand: between the bones of the index and the middle finger, and along the latter)
    expect(hollow([50, 65], [1.5, 6.5]).mean).toBeGreaterThan(hollow([50, 65], [-5, -0.5]).mean + 0.1);
  });
});

describe('the hands: on the arm', () => {
  it('the open end lies on the forearm from the edge of the sleeve up, and goes over into the hand smoothly', () => {
    let off = 0, moved = 0, turned = 1;
    for (let v = 0; v < N; v++) {
      const p = at(net.pos, v) as [number, number, number];
      if (pastWrist(...p) < TOP.cuff) {
        off = Math.max(off, Math.abs(sdfUpper(...p)));
        const e = 0.0008, g = [0, 1, 2].map((k) => { const d = [0, 0, 0]; d[k] = e; return sdfUpper(p[0] + d[0], p[1] + d[1], p[2] + d[2]) - sdfUpper(p[0] - d[0], p[1] - d[1], p[2] - d[2]); });
        turned = Math.min(turned, dot(g, at(net.nrm, v)) / Math.hypot(...g));
      }
      moved = Math.max(moved, far(p, at(raw.pos, v)));
    }
    expect(off).toBeLessThan(0.0003);
    expect(turned).toBeGreaterThan(Math.cos(3 * DEG));
    // (what the page moves of it is little: the knob of the ulna, which the scripts leave to it)
    expect(moved).toBeLessThan(0.004);
    // the skin under the sleeve goes on under it
    const under = underNet();
    let gap = 0;
    for (let v = 0; v < N; v++) {
      const p = at(net.pos, v), past = pastWrist(p[0], p[1], p[2]);
      if (past > TOP.cuff - 0.029) continue;
      let best = 1;
      for (let u = 0; u < under.n; u++) if (under.pos[u * 3] > 0.3) best = Math.min(best, far(p, at(under.pos, u)));
      gap = Math.max(gap, best);
    }
    expect(gap).toBeLessThan(0.006);
  });
  it('the stand-in for the light lies under the skin and close to it', () => {
    let out = 0, deep = 0;
    const all: number[] = [];
    for (let v = 0; v < N; v++) {
      const p = at(net.pos, v);
      if (pastWrist(p[0], p[1], p[2]) < 0.014) continue;
      const d = sdfUpper(p[0], p[1], p[2]);
      out = Math.min(out, d); deep = Math.max(deep, d); all.push(d);
    }
    all.sort((a, b) => a - b);
    // (what the rays run into lies another 1.4 mm further in: occluder.ts)
    expect(out).toBeGreaterThan(-0.0012);
    expect(deep).toBeLessThan(0.0035);
    expect(all[all.length >> 1]).toBeLessThan(0.0015);
    for (const f of FINGERS) for (const j of f.joint) expect(sdfUpper(...j)).toBeLessThan(0);
  });
});

/** how near the skin of one finger comes to that of another, millimetres (inside it: negative) */
function gap(m: Skinned, a: number, b: number): number {
  const A: number[] = [], B: number[] = [];
  for (let v = 0; v < N; v++) { const s = share(v); if (s[a] > 0.97) A.push(v); else if (s[b] > 0.97) B.push(v); }
  let least = 1e9;
  for (const v of A) {
    const p = at(m.pos, v);
    let best = 1e9, w = 0;
    for (const u of B) { const d = far(p, at(m.pos, u)); if (d < best) { best = d; w = u; } }
    if (best < 0.007) least = Math.min(least, dot(from(p, at(m.pos, w)), at(m.nrm, w)) < 0 ? -best : best);
  }
  return least * 1000;
}

describe('the hands: the bones', () => {
  const skel = new Skeleton(), rig = new UpperRig(skel), hand = new Skinned(net);
  const REST: ArmPose = { down: 0, fwd: 0, twist: 0, elbow: 0, turn: 0, wrist: 0, drop: 0, curl: [0, 0, 0, 0, 0] };
  const pose = (p: Partial<ArmPose>) => { rig.arm = [{ ...REST, ...p }, { ...REST, ...p }]; rig.update(skel); hand.skin(rig, true); };
  it('every vertex has weights that add up to one, the largest first, and the skin of a finger none of another', () => {
    for (let v = 0; v < net.n; v++) {
      const w = [0, 1, 2, 3].map((k) => net.bones!.wVal[v * 4 + k]);
      expect(Math.abs(w[0] + w[1] + w[2] + w[3] - 1)).toBeLessThan(1e-5);
      for (let k = 1; k < 4; k++) expect(w[k]).toBeLessThanOrEqual(w[k - 1]);
    }
    // past the middle joints
    for (let v = 0; v < N; v++) for (let f = 1; f < 5; f++) {
      const s = share(v);
      if (s[f] > 0.5 && net.place[v * 3 + 1] > -7 && net.place[v * 3 + 1] < 3) for (let g = 0; g < 5; g++) if (g !== f) expect(s[g]).toBeLessThan(0.02);
    }
  });
  it('no finger goes through its neighbour, at rest, curled with the others or a little on its own', () => {
    pose({});
    for (const [a, b] of [[1, 2], [2, 3], [3, 4], [0, 1]]) { const g = gap(hand, a, b); expect(g, `${a} and ${b}`).toBeGreaterThan(0.3); if (a) expect(g, `${a} and ${b}`).toBeLessThan(6); }
    // (alone by more than neighbours differ on the page)
    const alone = [0, 1, 2, 3, 4].map((f) => [0, 0, 0, 0, 0].map((_, g) => (f === g ? 0.03 : 0)));
    for (const curl of [[0.3, 0.3, 0.3, 0.3, 0.3], [0.1, 0.1, 0.17, 0.24, 0.3], [0, -0.15, -0.15, -0.15, -0.15], easyArm(0).curl, easyArm(1).curl, ...alone]) {
      pose({ curl });
      for (const [a, b] of [[1, 2], [2, 3], [3, 4], [0, 1]]) expect(gap(hand, a, b), `curled by ${curl}: ${a} and ${b}`).toBeGreaterThan(-0.2);
    }
  });
  it('to curl brings each finger nearer to the palm', () => {
    const palm = [JOINT.wrist[0] + 0.05 * ARM_A[0] - 0.05 * ARM_P[0], JOINT.wrist[1] + 0.05 * ARM_A[1] - 0.05 * ARM_P[1], JOINT.wrist[2]];
    for (let f = 0; f < 5; f++) {
      const curl = [0, 0, 0, 0, 0], tip = Array.from({ length: N }, (_, v) => v).filter((v) => share(v)[f] > 0.97).reduce((a, b) => (far(at(net.pos, a), FINGERS[f].joint[3]) < far(at(net.pos, b), FINGERS[f].joint[3]) ? a : b));
      pose({ curl });
      const was = far(at(hand.pos, tip), palm);
      curl[f] = 0.3;
      pose({ curl });
      expect(was - far(at(hand.pos, tip), palm), `finger ${f}`).toBeGreaterThan(0.006);
    }
  });
});

describe('the hands: how they hang', () => {
  const skel = new Skeleton(), rig = new UpperRig(skel), hand = new Skinned(net), under = new Skinned(underNet());
  // The skirt of the dress as it hangs on her while she stands: the cloth itself, come to rest. It is cut to the hips: 167 mm to
  // either side at its seam, 185 mm at its widest, 100 mm under that, and all but as wide at its hem, 715 mm over the floor.
  // (A cone stood here for the pleated skirt, drawn by hand on the figure as it was then, 135 mm to either side at 905 mm and 215 mm
  // at a hem 675 mm over the floor: the hips of the figure as it is now are wider than that cone was at its top.)
  const cloth = (() => {
    const body = new BodyMesh(), col = new BodyCollider(), s = new Skirt();
    col.bind(skel.o, skel.R, skel.restO);
    skel.update(); body.skin(skel);
    s.skin = body;
    s.settle(col, skel);
    const pos = s.pos.slice(0, SU * SV * 3), nrm = s.nrm.slice(0, SU * SV * 3);
    let top = 0, hem = 9, wide = 0;
    for (let p = 0; p < pos.length; p += 3) { top = Math.max(top, pos[p + 1]); hem = Math.min(hem, pos[p + 1]); wide = Math.max(wide, Math.abs(pos[p])); }
    return { pos, nrm, top, hem, wide };
  })();
  /** how far outside that cloth a place is, metres (inside it: negative): from the nearest of its particles, which lie 7 mm apart, and on the side that one faces away from */
  const skirt = (x: number, y: number, z: number) => {
    const { pos, nrm } = cloth;
    if (y > cloth.top + 0.04 || y < cloth.hem - 0.04) return 1;
    let best = 1, at = 0;
    for (let p = 0; p < pos.length; p += 3) { const d = (pos[p] - x) ** 2 + (pos[p + 1] - y) ** 2 + (pos[p + 2] - z) ** 2; if (d < best) { best = d; at = p; } }
    return ((x - pos[at]) * nrm[at] + (y - pos[at + 1]) * nrm[at + 1] + (z - pos[at + 2]) * nrm[at + 2] < 0 ? -1 : 1) * Math.sqrt(best);
  };
  /** how clear of the skirt the hands and forearms are, and of the trunk the arms below the armpit */
  const clear = () => {
    hand.skin(rig, true); under.skin(rig, true);
    let off = 1, trunk = 1;
    const PD = new Float64Array(7);
    for (const m of [hand, under]) for (let v = 0; v < m.n; v++) {
      if (m.arm[v] < 0.98) continue;
      const [x, y, z] = at(m.pos, v);
      off = Math.min(off, skirt(x, y, z));
      if (y < 1.2) { partDist(Math.abs(x), y, z, PD); trunk = Math.min(trunk, PD[0]); }
    }
    return [off, trunk];
  };
  it('beside the thighs, 440 to 480 mm apart at their outer edges, clear of the skirt and of the side of the chest', () => {
    rig.update(skel);
    const [off, trunk] = clear();
    const wide = [0, 0];
    for (let v = 0; v < hand.n; v++) wide[v < N ? 0 : 1] = Math.max(wide[v < N ? 0 : 1], Math.abs(hand.pos[v * 3]));
    expect(wide[0] + wide[1]).toBeGreaterThan(0.44); expect(wide[0] + wide[1]).toBeLessThan(0.48);
    expect(cloth.top - cloth.hem).toBeGreaterThan(0.22); expect(cloth.wide).toBeGreaterThan(0.17); expect(cloth.wide).toBeLessThan(0.20);
    // (A hand that hangs at ease all but touches the side of a skirt. This one lies on the hips: the forearm passes its upper end a
    // finger's breadth off, 20 mm, and the hand hangs as far beside it. They were held to 8 to 20 mm from the cone, which stood some
    // millimetres outside the cloth it was drawn for; from the cloth itself that is 25 at the most.)
    expect(off).toBeGreaterThan(0.008); expect(off).toBeLessThan(0.025);
    expect(trunk).toBeGreaterThan(0.0005);
    // the upper arms hang 4 to 7.5 degrees off the plumb line, the forearms up to 10 degrees outward, and forward by what an elbow is bent that does nothing
    for (let s = 0; s < 2; s++) {
      const o = (b: number) => at(rig.o, b + s * ARM_BONES), m = s ? -1 : 1, [a, b, c] = [o(UB.UPPER), o(UB.FORE), o(UB.HAND)];
      const out = (p: number[], q: number[]) => Math.atan2(m * (q[0] - p[0]), p[1] - q[1]) / DEG, forward = (p: number[], q: number[]) => Math.atan2(q[2] - p[2], p[1] - q[1]) / DEG;
      expect(out(a, b)).toBeGreaterThan(4); expect(out(a, b)).toBeLessThan(7.5);
      expect(out(b, c)).toBeLessThan(10); expect(forward(b, c)).toBeGreaterThan(15); expect(forward(b, c)).toBeLessThan(24);
    }
  });
  it('they stay clear of both while the arms swing as they do when she walks', () => {
    // (an arm swings by up to 0.19 rad to and fro, and bends by 0.13 more when it goes forward: carriage.ts;
    // on the way back it goes outward as well: upperBody.ts)
    for (const a of [-0.19, -0.1, 0.1, 0.19]) {
      rig.arm = [easyArm(0), easyArm(1)];
      for (const p of rig.arm) { p.fwd += a; p.elbow += 0.7 * Math.max(0, a); }
      rig.update(skel);
      const [off, trunk] = clear();
      expect(off, `swung by ${a}`).toBeGreaterThan(0);
      expect(trunk, `swung by ${a}`).toBeGreaterThan(-0.001);
    }
  });
  it('they are not each other\'s image: one shoulder is some 4 mm lower, and its arm hangs straighter and its hand lower', () => {
    rig.arm = [easyArm(0), easyArm(1)];
    rig.update(skel);
    const o = (b: number, s: number) => at(rig.o, b + s * ARM_BONES), lower = o(UB.UPPER, 0)[1] - o(UB.UPPER, 1)[1];
    expect(lower).toBeGreaterThan(0.003); expect(lower).toBeLessThan(0.005);
    const a = o(UB.HAND, 0), b = o(UB.HAND, 1), d = far(a, [-b[0], b[1], b[2]]);
    expect(d).toBeGreaterThan(0.008); expect(d).toBeLessThan(0.03);
    expect(a[1] - b[1]).toBeGreaterThan(0.005);
    const [p, q] = [easyArm(0), easyArm(1)];
    // (a lower shoulder with a more bent elbow would bring both hands to one height)
    expect(q.elbow).toBeLessThan(p.elbow - 3 * DEG); expect(q.turn).toBeGreaterThan(p.turn);
    for (let f = 0; f < 5; f++) expect(q.curl[f]).toBeGreaterThan(p.curl[f]);
  });
});
