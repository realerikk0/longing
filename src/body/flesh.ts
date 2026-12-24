import { NR, NU, type BodyMesh } from './bodyMesh';
import { H } from './figure';
import { B, DIM, overKneecap, sdfNoKneecap } from './sdf';
import type { Skeleton } from './skeleton';
import { Lag } from './spring';

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** some of the vertices, each with its share */
interface Part {
  ids: Int32Array;
  w: Float32Array;
}
const part = (ids: number[], w: number[]): Part => ({ ids: Int32Array.from(ids), w: Float32Array.from(w) });

/** where the joints of the pelvis, a thigh and a shin are at rest (+X leg) */
const DIM_AT = [DIM.PELVIS, DIM.HIP, DIM.KNEE];

/** the knee bent this far (radians), the kneecap has gone all the way over to the shin */
const CAP_FROM = 0.05, CAP_FULL = 0.6;
/** from so far bent the flesh behind the knee is pressed up, and so far it stands out at the most (m) */
const FOLD_FROM = 0.4, FOLD_FULL = 1.5, FOLD_OUT = 0.004;
/** how wide the swell either side of the fold is along the leg, and how far from the fold its middle lies (m) */
const FOLD_WIDE = 0.03, FOLD_OFF = 0.028;
/**
 * Calf against thigh: from so far bent they can meet, and are pressed flat on each other from
 * so near the plane between them (m), with this much left between the two skins (m).
 */
const MEET_FROM = 0.5, MEET_FULL = 1.2, MEET_NEAR = 0.006, MEET_GAP = 0.0004;

/** how much of the change in the way a lump's weight hangs its stiffness lets through */
const SAG = 0.15;
/** the belly breathes from here up (just over the waistband), and so far out at its front (m) */
const BELLY_FROM = H.abdomen + 0.004, BREATH = 0.0034;
/**
 * How much of the belly's own motion is left at a height: none from 3 cm under the end of this
 * mesh (H.top) on, for with the top off the skin of the trunk goes on from there, and it has
 * none of it (WAIST_SEAM of upperMesh.ts).
 */
const bellyRim = (y: number) => 1 - ss(H.top - 0.075, H.top - 0.036, y);
/** a dent under a finger: how wide (m, to where it turns into its rim), how far it reaches in those, how deep in the softest flesh (m) */
const DENT = 0.017, DENT_REACH = 2.6, PRESS = 0.005;
/** what the flesh gives over bone, as a share of what it gives where it is softest */
const SOFT_LEAST = 0.22;

/** a dent in the flesh round a vertex: the vertices it reaches, how deep it is and where that is going (m) */
interface Dent {
  v: number;
  ids: Int32Array;
  lag: Lag;
  to: number;
  w: number;
  zeta: number;
}

/**
 * A lump of soft tissue. It hangs on its bone; thrown by the bone speeding up or stopping it
 * lags behind and swings back, like a weight on a spring, and where the limb is held another
 * way up than it stands it sags that way a little.
 */
class Lump {
  /** how far out of its place it is (m), and how fast that changes */
  readonly d = [0, 0, 0];
  private u = [0, 0, 0];
  /** where its place was a step ago, and how fast that moved */
  private p = [0, 0, 0];
  private vp = [0, 0, 0];
  private fresh = true;
  /** what the skin is moved by: `d`, held to `most` */
  readonly out = [0, 0, 0];

  /**
   * @param at its place, from where the bone's joint is at rest
   * @param w how fast it swings (rad/s)
   * @param most as far as it goes (m)
   */
  constructor(readonly bone: number, private at: number[], private w: number, private zeta: number, private most: number, readonly part: Part) {}

  /** where its place was at the last step (in the room) */
  get place(): readonly number[] {
    return this.p;
  }

  /** thrown from outside: that much faster (m/s) */
  throw(x: number, y: number, z: number) {
    this.u[0] += x; this.u[1] += y; this.u[2] += z;
  }

  /** a step on: is it still on the move? */
  step(skel: Skeleton, dt: number): boolean {
    const b = this.bone, R = skel.R, o9 = b * 9, a = this.at, p = this.p, vp = this.vp, d = this.d, u = this.u;
    const now = [
      skel.o[b * 3] + R[o9] * a[0] + R[o9 + 1] * a[1] + R[o9 + 2] * a[2],
      skel.o[b * 3 + 1] + R[o9 + 3] * a[0] + R[o9 + 4] * a[1] + R[o9 + 5] * a[2],
      skel.o[b * 3 + 2] + R[o9 + 6] * a[0] + R[o9 + 7] * a[1] + R[o9 + 8] * a[2],
    ];
    if (this.fresh) {
      this.fresh = false;
      p[0] = now[0]; p[1] = now[1]; p[2] = now[2];
    }
    // What throws it: its bone changing speed, and its own weight: down, where at rest that was
    // down the bone. No harder than takes it as far as it goes.
    const w2 = this.w * this.w, g = 9.8 * SAG;
    const drive = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const v = (now[i] - p[i]) / dt;
      drive[i] = -(v - vp[i]) / dt + g * R[o9 + 1 + i * 3];
      vp[i] = v;
      p[i] = now[i];
    }
    drive[1] -= g;
    const dl = Math.hypot(drive[0], drive[1], drive[2]), cap = 1.2 * this.most * w2;
    if (dl > cap) { drive[0] *= cap / dl; drive[1] *= cap / dl; drive[2] *= cap / dl; }
    const h = dt / 2, c = 2 * this.zeta * this.w;
    let far = 0, fast = 0;
    for (let i = 0; i < 3; i++) {
      for (let k = 0; k < 2; k++) {
        u[i] += (drive[i] - c * u[i] - w2 * d[i]) * h;
        d[i] += u[i] * h;
      }
      // (where it comes to rest, held as it is)
      far = Math.max(far, Math.abs(d[i] - drive[i] / w2));
      fast = Math.max(fast, Math.abs(u[i]));
    }
    const moving = far > 2e-6 || fast > 2e-5;
    if (!moving) for (let i = 0; i < 3; i++) { d[i] = drive[i] / w2; u[i] = 0; }
    const k = this.most / Math.hypot(this.most, d[0], d[1], d[2]);
    this.out[0] = d[0] * k; this.out[1] = d[1] * k; this.out[2] = d[2] * k;
    return moving;
  }
}

/**
 * What the flesh does that the bones do not say: the shape of the skin after it has been hung
 * on the skeleton.
 *
 * - A thigh brought up draws the buttock out over the hip: it lies flatter under it, and the
 *   fold it has over the thigh runs out, where the skin by itself would hang like a pouch.
 * - A foot pointed down bunches the calf up under the knee, most when it carries weight.
 * - The kneecap is held to the shin by its ligament: as the knee bends it goes down over the end
 *   of the thigh with the shin, where the skin by itself would spread it over the whole bend.
 * - Behind a bent knee the flesh of thigh and calf is pressed up either side of the fold, and
 *   bent far the calf lies flat against the thigh instead of going into it.
 * - Thigh, buttock and calf are soft: they lag behind what moves them, and swing.
 * - The belly goes out and in with the breath.
 * - Under a finger the flesh gives: it dents, with a low rim round the dent, and let go it
 *   comes back and rings. Flicked, it rings without having been held.
 */
export class Flesh {
  /** nothing of it is on the move */
  still = true;
  /** where the breath is: 0 out .. 1 in (Balance.breath) */
  breath = 0;
  private seat: Part[] = [];
  /** the skin under the buttock: per vertex itself, the one above it and the one below, and its share */
  private under: { ids: Int32Array; w: Float32Array }[] = [];
  private calf: Part[] = [];
  /** the front of the knee: per vertex how far the kneecap raises the skin at rest (m) */
  private cap: { ids: Int32Array; h: Float32Array }[] = [];
  /**
   * The back of the leg either side of the knee: per vertex how far up the leg from the knee it
   * lies at rest (m, below it negative), and how much it faces backward.
   */
  private back: { ids: Int32Array; at: Float32Array; w: Float32Array }[] = [];
  /** how far behind the knee joint the skin of its hollow lies (m) */
  private hollow = 0.05;
  /**
   * All of a leg that the knee may reshape, each vertex with its neighbours in the grid (before
   * and after it round the leg, above and below it) and which way round they go; and the stretch
   * of the vertices that holds them all.
   */
  private knee: { ids: Int32Array; nb: Int32Array; turn: Float32Array; from: number; to: number }[] = [];
  /** the skin of that stretch as it was before the knee reshaped it; and which of it the knee has moved */
  private was: Float32Array;
  private stirred: Uint8Array;
  private lumps: Lump[] = [];
  /** the front of the belly over the waistband: how far out each vertex goes with a full breath (m) */
  private belly: Part;
  /** how much the flesh gives under a finger, per vertex: 1 the softest of it .. little over bone */
  private soft: Float32Array;
  /** the dents in it: the first is the finger's while it is on the skin, the others ring out by themselves */
  private dents: Dent[] = [];
  private finger: Dent | null = null;

  constructor(private body: BodyMesh) {
    const R = body.rest, N = body.restN;
    const give = this.soft = new Float32Array(body.n).fill(SOFT_LEAST);
    const be: number[] = [], bew: number[] = [];
    const yK = DIM.KNEE[1], yA = DIM.ANKLE[1], zH = DIM.HIP[2];
    const yC = R[body.vid(0, 0, body.jCrotch) * 3 + 1];
    this.was = new Float32Array(body.n * 3);
    this.stirred = new Uint8Array(body.n);
    // (the kneecap as body/sdf.ts has it: its middle a little over the landmark)
    const yP = H.patella + 0.005;
    for (let s = 0; s < 2; s++) {
      const sg = s === 0 ? 1 : -1;
      const se: number[] = [], sew: number[] = [], ca: number[] = [], caw: number[] = [];
      const kc: number[] = [], kch: number[] = [], bk: number[] = [], bka: number[] = [], bkw: number[] = [];
      const th: number[] = [], thw: number[] = [], gl: number[] = [], glw: number[] = [], cl: number[] = [], clw: number[] = [];
      const un: number[] = [], unw: number[] = [];
      const gc = [0.085, DIM.HIP[1] + 0.006, zH - 0.085];
      for (let v = 0; v < body.n; v++) {
        const x = R[v * 3] * sg, y = R[v * 3 + 1], z = R[v * 3 + 2];
        // (the middle line belongs to both legs and is left alone)
        if (x < 1e-6) continue;
        const nx = N[v * 3] * sg, nz = N[v * 3 + 2];
        let wp = 0, wt = 0, wsn = 0;
        for (let k = 0; k < 4; k++) {
          const b = body.wIdx[v * 4 + k], val = body.wVal[v * 4 + k];
          if (b === B.PELVIS) wp += val; else if (b === 1 + s * 3) wt += val; else if (b === 2 + s * 3) wsn += val;
        }
        // the belly over the waistband: its front most, its sides a little, its back not
        if (wp > 0.5 && y > BELLY_FROM) {
          const k = ss(BELLY_FROM, BELLY_FROM + 0.06, y) * bellyRim(y) * (Math.pow(Math.max(0, nz), 1.2) + 0.22 * (1 - Math.abs(nz)) * ss(-0.3, 0.3, nz));
          if (k > 0.01) { be.push(v); bew.push(BREATH * k); }
          give[v] = Math.max(give[v], 0.75 * bellyRim(y) * ss(-0.2, 0.5, nz));
        }
        // the seat: behind the hip, where the skin goes over from the pelvis to the thigh
        if (wp > 0 && wp < 1 && z < zH + 0.03) {
          // (most where the pelvis still has the greater part of it: lower down the skin lies on the thigh as it is)
          const k = 5.38 * Math.pow(wp, 1.5) * (1 - wp) * ss(-0.03, 0.08, zH - z) * ss(0, 0.03, x);
          if (k > 1e-3) { se.push(v); sew.push(k); }
        }
        // the skin under the buttock, down over the fold onto the thigh
        if (v < 2 * NR * NU && z < zH - 0.02 && y > H.furrow - 0.09 && y < H.furrow + 0.09) {
          const j = body.rowOf[v], i = body.colOf[v];
          // (by where it is, not by which way it faces: in the fold the skin faces up and down)
          const k = ss(0.02, 0.06, zH - z) * ss(H.furrow - 0.09, H.furrow - 0.055, y) * (1 - ss(H.furrow + 0.055, H.furrow + 0.09, y)) * ss(0.012, 0.035, x);
          if (k > 0.01 && j > 1 && j < NR - 1 && i > 0) {
            un.push(v, body.vid(s, i, j - 1), body.vid(s, i, j + 1));
            unw.push(k);
          }
        }
        // the knee: its front as far as the kneecap can come, and the back of the leg either
        // side of it as far as calf and thigh can meet
        if (v < 2 * NR * NU && wp < 1e-3 && wt + wsn > 0.999) {
          if (nz > 0 && Math.abs(y - yP) < 0.085) {
            kc.push(v);
            kch.push(Math.max(0, sdfNoKneecap(x, y, z)));
          }
          if (nz < 0.5 && Math.abs(y - yK) < 0.26) {
            bk.push(v);
            bka.push(y - yK);
            bkw.push(ss(-0.1, 0.6, -nz));
          }
        }
        // the calf: its belly under the knee swells, and above the heel it draws in
        const t = (y - yA) / (yK - yA);
        if (wsn > 0.5 && nz < 0 && t > 0.1 && t < 1.05) {
          const k = Math.pow(-nz, 1.2) * (0.0035 * Math.exp(-(((t - 0.72) / 0.16) ** 2)) - 0.0012 * Math.exp(-(((t - 0.38) / 0.14) ** 2)));
          if (Math.abs(k) > 2e-5) { ca.push(v); caw.push(k); }
        }
        // what is soft: the back and the inside of the thigh more than its front,
        const soft = 0.35 + 0.65 * Math.max(0, -nz, -nx);
        let k = wt * ss(yK + 0.04, yK + 0.15, y) * (1 - ss(yC - 0.03, yC + 0.05, y)) * soft;
        if (k > 0.01) { th.push(v); thw.push(k); }
        give[v] = Math.max(give[v], k);
        // the buttock,
        const gd = Math.hypot(x - gc[0], y - gc[1], z - gc[2]) / 0.11;
        k = gd < 1 ? (1 - gd * gd) ** 2 * ss(0, 0.5, -nz) : 0;
        if (k > 0.01) { gl.push(v); glw.push(k); }
        give[v] = Math.max(give[v], k);
        // and the back of the calf
        k = wsn * ss(0.25, 0.5, t) * (1 - ss(0.8, 1.0, t)) * Math.pow(Math.max(0, -nz), 0.8);
        if (k > 0.01) { cl.push(v); clw.push(k); }
        give[v] = Math.max(give[v], 0.8 * k);
      }
      this.seat.push(part(se, sew));
      this.under.push(part(un, unw));
      this.calf.push(part(ca, caw));
      this.cap.push({ ids: Int32Array.from(kc), h: Float32Array.from(kch) });
      this.back.push({ ids: Int32Array.from(bk), at: Float32Array.from(bka), w: Float32Array.from(bkw) });
      // every vertex of the two, once, with its neighbours
      const all = Array.from(new Set([...kc, ...bk])).sort((a, b) => a - b);
      const nb = new Int32Array(all.length * 4), turn = new Float32Array(all.length);
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < all.length; k++) {
        const v = all[k], i = body.colOf[v], j = body.rowOf[v];
        const q = [body.vid(s, i - 1, j), body.vid(s, i + 1, j), body.vid(s, i, j - 1), body.vid(s, i, j + 1)];
        nb.set(q, k * 4);
        for (const u of [v, ...q]) { lo = Math.min(lo, u); hi = Math.max(hi, u); }
        const [a, b, c, d] = q.map((u) => u * 3);
        const ux = R[b] - R[a], uy = R[b + 1] - R[a + 1], uz = R[b + 2] - R[a + 2];
        const vx = R[d] - R[c], vy = R[d + 1] - R[c + 1], vz = R[d + 2] - R[c + 2];
        turn[k] = (uy * vz - uz * vy) * N[v * 3] + (uz * vx - ux * vz) * N[v * 3 + 1] + (ux * vy - uy * vx) * N[v * 3 + 2] < 0 ? -1 : 1;
      }
      this.knee.push({ ids: Int32Array.from(all), nb, turn, from: lo, to: hi + 1 });
      if (s === 0) {
        // the hollow of the knee: the skin right behind the joint
        let far = 0;
        for (let k = 0; k < bk.length; k++) if (Math.abs(bka[k]) < 0.008) far = Math.max(far, DIM.KNEE[2] - R[bk[k] * 3 + 2]);
        if (far > 0.02) this.hollow = far;
      }
      const from = (bone: number, p: number[]) => [p[0] * sg - DIM_AT[bone][0] * sg, p[1] - DIM_AT[bone][1], p[2] - DIM_AT[bone][2]];
      this.lumps.push(
        new Lump(1 + s * 3, from(1, [0.08, (yK + yC) / 2 + 0.03, -0.02]), 2 * Math.PI * 4.0, 0.32, 0.004, part(th, thw)),
        new Lump(B.PELVIS, from(0, gc), 2 * Math.PI * 3.4, 0.3, 0.004, part(gl, glw)),
        new Lump(2 + s * 3, from(2, [0.055, yA + 0.68 * (yK - yA), -0.06]), 2 * Math.PI * 5.5, 0.4, 0.0025, part(cl, clw)),
      );
    }
    // (the middle line of the belly, which the loop above leaves out as it belongs to neither leg)
    for (let v = 0; v < body.n; v++) {
      if (Math.abs(R[v * 3]) >= 1e-6 || R[v * 3 + 1] <= BELLY_FROM) continue;
      const y = R[v * 3 + 1], nz = N[v * 3 + 2], k = ss(BELLY_FROM, BELLY_FROM + 0.06, y) * bellyRim(y) * Math.pow(Math.max(0, nz), 1.2);
      if (k > 0.01) { be.push(v); bew.push(BREATH * k); }
      give[v] = Math.max(give[v], 0.75 * bellyRim(y) * ss(-0.2, 0.5, nz));
    }
    this.belly = part(be, bew);
  }

  // ---------------------------------------------------------------- touch
  /** the skin round vertex v, as far as a dent there reaches: on the same side of the body as v */
  private round(v: number): Int32Array {
    const R = this.body.rest, N = this.body.restN, o = v * 3, reach = (DENT_REACH * DENT) ** 2;
    const ids: number[] = [];
    for (let u = 0; u < this.body.n; u++) {
      const i = u * 3, dx = R[i] - R[o], dy = R[i + 1] - R[o + 1], dz = R[i + 2] - R[o + 2];
      if (dx * dx + dy * dy + dz * dz > reach) continue;
      // (not the other thigh, which may lie as near)
      if (N[i] * N[o] + N[i + 1] * N[o + 1] + N[i + 2] * N[o + 2] > 0.2) ids.push(u);
    }
    return Int32Array.from(ids);
  }

  /** a finger comes down on the skin at vertex v and stays (`firm` 0..1: how hard it presses) */
  press(v: number, firm = 1) {
    this.release();
    const d: Dent = { v, ids: this.round(v), lag: new Lag(), to: PRESS * Math.min(1, firm), w: 30, zeta: 0.6 };
    this.finger = d;
    this.dents.push(d);
    this.still = false;
  }

  /** the finger is taken off: the dent comes back by itself */
  release() {
    const d = this.finger;
    if (!d) return;
    this.finger = null;
    d.to = 0; d.w = 26; d.zeta = 0.36;
    this.still = false;
  }

  /** the skin at v is flicked (`hard` 0..1): it goes in and rings, and nothing stays on it */
  tap(v: number, hard = 1) {
    // (no more of them at once than a hand has fingers)
    if (this.dents.length >= 5) return;
    const d: Dent = { v, ids: this.round(v), lag: new Lag(), to: 0, w: 26, zeta: 0.36 };
    // (thrown in so that it goes about as deep as a finger presses)
    d.lag.v = 1.6 * PRESS * d.w * Math.min(1, hard);
    this.dents.push(d);
    this.still = false;
  }

  /** what is soft near a place in the room is thrown: `by` m/s where it is nearest, less further off */
  kick(at: number[], by: number[]) {
    for (const l of this.lumps) {
      const p = l.place, d = Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]);
      const k = Math.max(0, 1 - d / 0.32);
      if (k > 0) l.throw(by[0] * k, by[1] * k, by[2] * k);
    }
    this.still = false;
  }

  /**
   * What a bent knee does to the skin round it (see the class). The skin's own way of facing is
   * kept and turned by as much as its shape has changed: by the difference between the way the
   * mesh faces now and the way it faced before.
   */
  private bendKnee(skel: Skeleton, s: number, pos: Float32Array, nrm: Float32Array) {
    const R = skel.R, o = skel.o, rO = skel.restO, bend = skel.leg[s].knee;
    const bT = 1 + s * 3, bS = 2 + s * 3, bF = 3 + s * 3, sg = s === 0 ? 1 : -1;
    const patch = this.knee[s], was = this.was, stirred = this.stirred;
    was.set(pos.subarray(patch.from * 3, patch.to * 3), patch.from * 3);
    stirred.fill(0, patch.from, patch.to);

    // ---- the kneecap goes with the shin
    {
      const w = ss(CAP_FROM, CAP_FULL, bend), { ids, h } = this.cap[s], q = bS * 9;
      const ox = o[bS * 3], oy = o[bS * 3 + 1], oz = o[bS * 3 + 2];
      for (let k = 0; k < ids.length; k++) {
        const i = ids[k] * 3, nx = nrm[i], ny = nrm[i + 1], nz = nrm[i + 2], h0 = h[k];
        // the skin without its kneecap, taken back to where the shin was at rest (on the +X leg)
        const dx = pos[i] - nx * h0 - ox, dy = pos[i + 1] - ny * h0 - oy, dz = pos[i + 2] - nz * h0 - oz;
        const over = overKneecap(
          sg * (R[q] * dx + R[q + 3] * dy + R[q + 6] * dz + rO[bS * 3]),
          R[q + 1] * dx + R[q + 4] * dy + R[q + 7] * dz + rO[bS * 3 + 1],
          R[q + 2] * dx + R[q + 5] * dy + R[q + 8] * dz + rO[bS * 3 + 2],
          sg * (R[q] * nx + R[q + 3] * ny + R[q + 6] * nz),
          R[q + 1] * nx + R[q + 4] * ny + R[q + 7] * nz,
          R[q + 2] * nx + R[q + 5] * ny + R[q + 8] * nz,
        );
        const c = w * (over - h0);
        if (c === 0) continue;
        pos[i] += nx * c; pos[i + 1] += ny * c; pos[i + 2] += nz * c;
        stirred[ids[k]] = 1;
      }
    }

    // ---- behind it the flesh is pressed up either side of the fold, and calf lies against thigh
    if (bend > FOLD_FROM) {
      const kx = o[bS * 3], ky = o[bS * 3 + 1], kz = o[bS * 3 + 2];
      // the ways up the thigh and down the shin; the plane between them, and the way into the bend
      let tx = o[bT * 3] - kx, ty = o[bT * 3 + 1] - ky, tz = o[bT * 3 + 2] - kz;
      let ax = o[bF * 3] - kx, ay = o[bF * 3 + 1] - ky, az = o[bF * 3 + 2] - kz;
      const tl = 1 / Math.hypot(tx, ty, tz), al = 1 / Math.hypot(ax, ay, az);
      tx *= tl; ty *= tl; tz *= tl; ax *= al; ay *= al; az *= al;
      let mx = tx - ax, my = ty - ay, mz = tz - az, ix = tx + ax, iy = ty + ay, iz = tz + az;
      const ml = 1 / Math.hypot(mx, my, mz), il = 1 / Math.max(1e-9, Math.hypot(ix, iy, iz));
      mx *= ml; my *= ml; mz *= ml; ix *= il; iy *= il; iz *= il;
      // the fold lies where the backs of thigh and shin run into each other: so far from the knee
      const fold = Math.min(0.14, this.hollow * Math.tan(bend / 2)) + FOLD_OFF;
      const out = FOLD_OUT * ss(FOLD_FROM, FOLD_FULL, bend), near = MEET_NEAR * ss(MEET_FROM, MEET_FULL, bend);
      const { ids, at, w } = this.back[s];
      for (let k = 0; k < ids.length; k++) {
        const i = ids[k] * 3, side = at[k] >= 0 ? 1 : -1;
        if (out > 0 && w[k] > 0) {
          const u = (Math.abs(at[k]) - fold) / FOLD_WIDE;
          if (u > -3 && u < 3) {
            const c = out * w[k] * Math.exp(-u * u);
            pos[i] += nrm[i] * c; pos[i + 1] += nrm[i + 1] * c; pos[i + 2] += nrm[i + 2] * c;
            stirred[ids[k]] = 1;
          }
        }
        if (near <= 0) continue;
        const dx = pos[i] - kx, dy = pos[i + 1] - ky, dz = pos[i + 2] - kz;
        // (only behind the joint: in front of it there is nothing to meet)
        const reach = near * ss(0.005, 0.03, dx * ix + dy * iy + dz * iz);
        const d = side * (dx * mx + dy * my + dz * mz);
        if (reach < 1e-6 || d >= reach) continue;
        // what would lie beyond the plane comes to lie on it, and eases into that from `reach` off
        const gap = MEET_GAP * (reach / MEET_NEAR), c = side * (gap + (reach - gap) * Math.exp((d - reach) / (reach - gap)) - d);
        pos[i] += mx * c; pos[i + 1] += my * c; pos[i + 2] += mz * c;
        stirred[ids[k]] = 1;
      }
    }

    // ---- and the skin faces the way its new shape does (where it, or the skin next to it, has moved)
    const { ids, nb, turn } = patch;
    for (let k = 0; k < ids.length; k++) {
      const k4 = k * 4;
      if (!(stirred[ids[k]] | stirred[nb[k4]] | stirred[nb[k4 + 1]] | stirred[nb[k4 + 2]] | stirred[nb[k4 + 3]])) continue;
      const i = ids[k] * 3, a = nb[k4] * 3, b = nb[k4 + 1] * 3, c = nb[k4 + 2] * 3, d = nb[k4 + 3] * 3;
      let ux = was[b] - was[a], uy = was[b + 1] - was[a + 1], uz = was[b + 2] - was[a + 2];
      let vx = was[d] - was[c], vy = was[d + 1] - was[c + 1], vz = was[d + 2] - was[c + 2];
      let gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
      const g0 = Math.sqrt(gx * gx + gy * gy + gz * gz);
      ux = pos[b] - pos[a]; uy = pos[b + 1] - pos[a + 1]; uz = pos[b + 2] - pos[a + 2];
      vx = pos[d] - pos[c]; vy = pos[d + 1] - pos[c + 1]; vz = pos[d + 2] - pos[c + 2];
      const hx = uy * vz - uz * vy, hy = uz * vx - ux * vz, hz = ux * vy - uy * vx;
      const g1 = Math.sqrt(hx * hx + hy * hy + hz * hz);
      // (skin folded flat on itself faces no way that could be told)
      if (g0 < 1e-9 || g1 < 1e-9) continue;
      const t = turn[k];
      const nx = nrm[i] + t * (hx / g1 - gx / g0), ny = nrm[i + 1] + t * (hy / g1 - gy / g0), nz = nrm[i + 2] + t * (hz / g1 - gz / g0);
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (nl < 0.2) continue;
      nrm[i] = nx / nl; nrm[i + 1] = ny / nl; nrm[i + 2] = nz / nl;
    }
  }

  /** the skin as the skeleton leaves it (positions and normals), put right */
  shape(skel: Skeleton, pos: Float32Array, nrm: Float32Array, dt: number) {
    const R = skel.R, o = skel.o;
    for (let s = 0; s < 2; s++) {
      const leg = skel.leg[s], bT = 1 + s * 3, bS = 2 + s * 3, bF = 3 + s * 3;

      // ---- the seat, drawn in toward the hip as the thigh comes up
      const up = 0.1 * ss(0.1, 1.4, leg.flex);
      if (up > 0) {
        const hx = o[bT * 3], hy = o[bT * 3 + 1], hz = o[bT * 3 + 2];
        // (toward the line through the hip the thigh turns about: across the pelvis)
        const ax = R[0], ay = R[3], az = R[6];
        const { ids, w } = this.seat[s];
        for (let k = 0; k < ids.length; k++) {
          const i = ids[k] * 3, c = up * w[k];
          const dx = pos[i] - hx, dy = pos[i + 1] - hy, dz = pos[i + 2] - hz;
          const al = dx * ax + dy * ay + dz * az;
          pos[i] -= (dx - ax * al) * c; pos[i + 1] -= (dy - ay * al) * c; pos[i + 2] -= (dz - az * al) * c;
        }
      }

      // ---- and the skin under it is drawn taut: the fold under the buttock runs out
      const taut = 0.5 * ss(0.15, 1.1, leg.flex);
      if (taut > 0) {
        const { ids, w } = this.under[s];
        for (let it = 0; it < 14; it++) {
          for (let k = 0; k < w.length; k++) {
            const i = ids[k * 3] * 3, a = ids[k * 3 + 1] * 3, b = ids[k * 3 + 2] * 3, c = taut * w[k];
            pos[i] += ((pos[a] + pos[b]) / 2 - pos[i]) * c;
            pos[i + 1] += ((pos[a + 1] + pos[b + 1]) / 2 - pos[i + 1]) * c;
            pos[i + 2] += ((pos[a + 2] + pos[b + 2]) / 2 - pos[i + 2]) * c;
          }
        }
      }

      // ---- the calf, bunched up by a foot pointed down
      const f9 = bF * 9, s9 = bS * 9;
      // (how far down the foot points, counted from the shin)
      const fy = R[f9 + 2] * R[s9 + 1] + R[f9 + 5] * R[s9 + 4] + R[f9 + 8] * R[s9 + 7];
      const fz = R[f9 + 2] * R[s9 + 2] + R[f9 + 5] * R[s9 + 5] + R[f9 + 8] * R[s9 + 8];
      const tense = ss(0.12, 0.75, Math.atan2(-fy, fz)) * (0.45 + 0.55 * ss(0, 0.15, skel.toes[s]));
      if (tense > 0) {
        const { ids, w } = this.calf[s];
        for (let k = 0; k < ids.length; k++) {
          const i = ids[k] * 3, c = tense * w[k];
          pos[i] += nrm[i] * c; pos[i + 1] += nrm[i + 1] * c; pos[i + 2] += nrm[i + 2] * c;
        }
      }
    }

    // ---- what is soft lags and swings
    let moving = false;
    for (const l of this.lumps) {
      if (l.step(skel, dt)) moving = true;
      const [dx, dy, dz] = l.out;
      if (dx === 0 && dy === 0 && dz === 0) continue;
      const { ids, w } = l.part;
      for (let k = 0; k < ids.length; k++) {
        const i = ids[k] * 3, c = w[k];
        pos[i] += dx * c; pos[i + 1] += dy * c; pos[i + 2] += dz * c;
      }
    }

    // ---- the knee, bent
    for (let s = 0; s < 2; s++) if (skel.leg[s].knee > CAP_FROM) this.bendKnee(skel, s, pos, nrm);

    // ---- the belly goes out with the breath
    if (this.breath > 1e-4) {
      const { ids, w } = this.belly, b = this.breath;
      for (let k = 0; k < ids.length; k++) {
        const i = ids[k] * 3, c = b * w[k];
        pos[i] += nrm[i] * c; pos[i + 1] += nrm[i + 1] * c; pos[i + 2] += nrm[i + 2] * c;
      }
    }

    // ---- and under a finger it dents
    const soft = this.soft;
    for (let q = this.dents.length - 1; q >= 0; q--) {
      const d = this.dents[q];
      d.lag.step(d.to, d.w, d.zeta, dt);
      if (d === this.finger) {
        if (!d.lag.settle(d.to, 2e-6, 5e-5)) moving = true;
      } else if (d.lag.settle(0, 2e-6, 5e-5)) {
        // (it has rung out)
        this.dents.splice(q, 1);
        continue;
      } else moving = true;
      const D = d.lag.x;
      if (D === 0) continue;
      // in along the way the skin faces under the finger, measured across that
      const c = d.v * 3, cx = pos[c], cy = pos[c + 1], cz = pos[c + 2], nx = nrm[c], ny = nrm[c + 1], nz = nrm[c + 2];
      const is2 = 1 / (DENT * DENT), ids = d.ids;
      for (let k = 0; k < ids.length; k++) {
        const u = ids[k], i = u * 3;
        let dx = pos[i] - cx, dy = pos[i + 1] - cy, dz = pos[i + 2] - cz;
        const al = dx * nx + dy * ny + dz * nz;
        dx -= al * nx; dy -= al * ny; dz -= al * nz;
        const r2 = dx * dx + dy * dy + dz * dz, x = r2 * is2;
        if (x >= DENT_REACH * DENT_REACH) continue;
        // (a hollow with a low rim round it, which runs out to nothing)
        const fade = 1 - x / (DENT_REACH * DENT_REACH), e = Math.exp(-x) * fade * fade * D * soft[u];
        const h = -(1 - x) * e;
        pos[i] += nx * h; pos[i + 1] += ny * h; pos[i + 2] += nz * h;
        // the skin faces the way the hollow slopes: tipped by how steep it is there
        const r = Math.sqrt(r2);
        if (r > 1e-6) {
          const g = (-(x - 2) * e * 2 * r * is2) / r;
          let mx = nrm[i] - g * dx, my = nrm[i + 1] - g * dy, mz = nrm[i + 2] - g * dz;
          const ml = 1 / Math.hypot(mx, my, mz);
          mx *= ml; my *= ml; mz *= ml;
          nrm[i] = mx; nrm[i + 1] = my; nrm[i + 2] = mz;
        }
      }
    }
    this.still = !moving;
  }
}
