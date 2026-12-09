import { NR, NU, type BodyMesh } from './bodyMesh';
import { H } from './figure';
import { B, DIM } from './sdf';
import type { Skeleton } from './skeleton';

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

/** how much of the change in the way a lump's weight hangs its stiffness lets through */
const SAG = 0.15;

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
 * - Thigh, buttock and calf are soft: they lag behind what moves them, and swing.
 */
export class Flesh {
  /** nothing of it is on the move */
  still = true;
  private seat: Part[] = [];
  /** the skin under the buttock: per vertex itself, the one above it and the one below, and its share */
  private under: { ids: Int32Array; w: Float32Array }[] = [];
  private calf: Part[] = [];
  private lumps: Lump[] = [];

  constructor(body: BodyMesh) {
    const R = body.rest, N = body.restN;
    const yK = DIM.KNEE[1], yA = DIM.ANKLE[1], zH = DIM.HIP[2];
    const yC = R[body.vid(0, 0, body.jCrotch) * 3 + 1];
    for (let s = 0; s < 2; s++) {
      const sg = s === 0 ? 1 : -1;
      const se: number[] = [], sew: number[] = [], ca: number[] = [], caw: number[] = [];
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
        // the buttock,
        const gd = Math.hypot(x - gc[0], y - gc[1], z - gc[2]) / 0.11;
        k = gd < 1 ? (1 - gd * gd) ** 2 * ss(0, 0.5, -nz) : 0;
        if (k > 0.01) { gl.push(v); glw.push(k); }
        // and the back of the calf
        k = wsn * ss(0.25, 0.5, t) * (1 - ss(0.8, 1.0, t)) * Math.pow(Math.max(0, -nz), 0.8);
        if (k > 0.01) { cl.push(v); clw.push(k); }
      }
      this.seat.push(part(se, sew));
      this.under.push(part(un, unw));
      this.calf.push(part(ca, caw));
      const from = (bone: number, p: number[]) => [p[0] * sg - DIM_AT[bone][0] * sg, p[1] - DIM_AT[bone][1], p[2] - DIM_AT[bone][2]];
      this.lumps.push(
        new Lump(1 + s * 3, from(1, [0.08, (yK + yC) / 2 + 0.03, -0.02]), 2 * Math.PI * 4.0, 0.32, 0.004, part(th, thw)),
        new Lump(B.PELVIS, from(0, gc), 2 * Math.PI * 3.4, 0.3, 0.004, part(gl, glw)),
        new Lump(2 + s * 3, from(2, [0.055, yA + 0.68 * (yK - yA), -0.06]), 2 * Math.PI * 5.5, 0.4, 0.0025, part(cl, clw)),
      );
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
    this.still = !moving;
  }
}
