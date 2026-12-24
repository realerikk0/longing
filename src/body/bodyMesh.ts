import { DIM, KNUCKLES, TOES, TOE_K, aheadOfKnuckles, legAxis, sdfSide, sdfRest, sdToe, toeAt, NBONES, B } from './sdf';
import { H } from './figure';
import type { Flesh } from './flesh';
import type { Skeleton } from './skeleton';

/** columns around each leg */
export const NU = 64;
const NH = 165; // horizontal ring intervals from torso top down to the ankle pivot
const NF = 20; // fan rows around the heel
const NA = 15; // rows from the instep to the toe bases
const NB = 13; // rows along each toe
const NT = NA + NB; // rows along the foot
/** rows per leg: cap + horizontal + fan + foot */
export const NR = 1 + (NH + 1) + NF + NT;
export const J_FAN = NH + 2; // first fan row
export const J_FOOT = J_FAN + NF; // first row along the foot
/** first row that belongs to the toes */
export const J_TOES = J_FAN + NF + NA;
/** from this row on a garment does not follow each toe: it spans them, see BodyMesh.buildGarment */
export const J_WEB = J_TOES - 3;
/** cells each toe gets across its top (and again across its underside), big toe first */
const ARC = [7, 5, 5, 5, 6];
/** first column of each toe's upper arc; one spare cell bridges to the next toe */
const TOP0 = [0, 8, 14, 20, 26];
const DY = (DIM.Y_TOP - DIM.PIVOT_Y) / NH;

function march(cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, tMax: number): number {
  let t = 0;
  let d = sdfSide(cx, cy, cz);
  if (d >= 0) return 0.002;
  let tPrev = 0;
  for (let it = 0; it < 400; it++) {
    tPrev = t;
    t += Math.max(-d * 0.7, 0.0006);
    if (t >= tMax) return tMax;
    d = sdfSide(cx + dx * t, cy + dy * t, cz + dz * t);
    if (d >= 0) {
      let lo = tPrev, hi = t;
      for (let k = 0; k < 14; k++) {
        const m = (lo + hi) / 2;
        if (sdfSide(cx + dx * m, cy + dy * m, cz + dz * m) < 0) lo = m;
        else hi = m;
      }
      return (lo + hi) / 2;
    }
  }
  return t;
}

/** underside and top of the foot at (x, z), or null where there is no foot */
function footSpan(x: number, z: number): [number, number] | null {
  let best = -1e-5, by = -1;
  for (let y = 0.002; y < 0.1; y += 0.003) {
    const d = sdfSide(x, y, z);
    if (d < best) { best = d; by = y; }
  }
  if (by < 0) return null;
  return [by - march(x, by, z, 0, -1, 0, 0.2), by + march(x, by, z, 0, 1, 0, 0.2)];
}

/**
 * Structured "tights" mesh of the lower body. Each leg is a grid of NU columns
 * by NR rows. Rows below the crotch are closed rings; rows above it are open
 * arcs that start on the front centre line and end on the back centre line,
 * where the two legs are welded (the same way a pair of tights is seamed).
 */
export class BodyMesh {
  readonly n: number;
  rest: Float32Array;
  restN: Float32Array;
  pos: Float32Array;
  prevPos: Float32Array;
  nrm: Float32Array;
  wIdx: Uint8Array;
  wVal: Float32Array;
  rowOf: Int16Array;
  colOf: Int16Array;
  sideOf: Uint8Array;
  open = new Uint8Array(NR);
  /** first closed row (just below the crotch) */
  jCrotch = 0;
  /** cells of one leg that span the open gap between two toes and are not drawn */
  private hidden = new Uint8Array(NU * NR);
  /**
   * Triangles that close the skin where two toes part, six numbers each: the cell that is not
   * drawn whose place it takes and which half of it, its three corners (vertices of the +X leg),
   * and whether it faces toward +x or -x there.
   */
  private walls: number[] = [];
  /** where to sample the normal of a vertex that sits in a crease: an offset into its own toe */
  private probe = new Float32Array(NU * NR * 2);
  /** toe (1..5) whose own shape a vertex lies on, where it no longer follows the merged surface */
  private own = new Uint8Array(NU * NR);
  /** z of each toe's group of columns at every row of the foot (row m of generate), 5 per row */
  private toeZ = new Float64Array((NT + 1) * 5);

  /**
   * Where something worn on the skin lies. That is the skin itself, except at the toes: fabric
   * does not dip into the gaps between them, it is stretched across from one toe to the next.
   */
  gRest: Float32Array;
  gRestN: Float32Array;
  gPos: Float32Array;
  gNrm: Float32Array;
  gPrev: Float32Array;

  // render topology (seam vertices duplicated for continuous uv)
  readonly nRender = 2 * NR * (NU + 1);
  rMap: Int32Array;
  rUV: Float32Array;
  rSide: Float32Array;
  /**
   * How a garment lies at each render vertex: how far along its row the vertex is, as a share of
   * the row's length (the wales of a knit are evenly spaced along it, whatever the columns of the
   * mesh do), and how far off the skin the garment is there, in metres.
   */
  rLay: Float32Array;
  indices: Uint32Array;
  /** the same triangles for a garment, which also has the cells the skin leaves out between the toes */
  gIndices: Uint32Array;
  /** 4 unique-vertex ids per cell: tl, tr, bl, br */
  cellCorner: Int32Array;
  /** index-buffer offset of each cell's 6 indices */
  readonly nCells = 2 * NU * (NR - 1);

  constructor() {
    this.n = 2 * NR * NU + NR;
    const n = this.n;
    this.rest = new Float32Array(n * 3);
    this.restN = new Float32Array(n * 3);
    this.pos = new Float32Array(n * 3);
    this.prevPos = new Float32Array(n * 3);
    this.nrm = new Float32Array(n * 3);
    this.wIdx = new Uint8Array(n * 4);
    this.wVal = new Float32Array(n * 4);
    this.rowOf = new Int16Array(n);
    this.colOf = new Int16Array(n);
    this.sideOf = new Uint8Array(n);
    this.rMap = new Int32Array(this.nRender);
    this.rUV = new Float32Array(this.nRender * 2);
    this.rSide = new Float32Array(this.nRender);
    this.rLay = new Float32Array(this.nRender * 2);
    this.indices = new Uint32Array(this.nCells * 6 + 6);
    this.gIndices = new Uint32Array(this.nCells * 6 + 6);
    this.cellCorner = new Int32Array(this.nCells * 4);
    this.gRest = new Float32Array(n * 3);
    this.gRestN = new Float32Array(n * 3);
    this.gPos = new Float32Array(n * 3);
    this.gNrm = new Float32Array(n * 3);
    this.gPrev = new Float32Array(n * 3);
    this.generate();
    this.buildWeights();
    this.buildGarment();
    this.buildTopology();
    this.buildToes();
    this.pos.set(this.rest);
    this.prevPos.set(this.rest);
    this.nrm.set(this.restN);
    this.gPos.set(this.gRest);
    this.gPrev.set(this.gRest);
    this.gNrm.set(this.gRestN);
  }

  /** what the flesh makes of the skin once it hangs on the skeleton (none: the skin as skinned), and the time between two skinnings */
  flesh: Flesh | null = null;
  /** per vertex the bone it hangs on alone (-1: on several) */
  private solo = new Int8Array(0);
  dt = 1 / 60;

  /**
   * The toes bend at their knuckles (Skeleton.toes). What lies in front of the line of the
   * knuckles turns with them, what lies in the fold of it by a share: per foot the vertices of
   * the skin, and those of the web a garment spans between the toes, each with its share.
   */
  private toeSkin: { ids: Int32Array; w: Float32Array }[] = [];
  private toeWeb: { ids: Int32Array; w: Float32Array }[] = [];

  private buildToes() {
    const share = (x: number, z: number) => {
      const t = Math.min(1, Math.max(0, (aheadOfKnuckles(x, z) + 0.012) / 0.024));
      return t * t * (3 - 2 * t);
    };
    for (let s = 0; s < 2; s++) {
      const ids: number[] = [], w: number[] = [], gi: number[] = [], gw: number[] = [];
      for (let j = J_FAN; j < NR; j++) {
        for (let i = 0; i < NU; i++) {
          const v = (s * NR + j) * NU + i, o = v * 3;
          if (this.rest[o + 1] < 0.05) {
            const k = share(this.rest[o], this.rest[o + 2]);
            if (k > 0) { ids.push(v); w.push(k); }
          }
          if (j >= J_WEB) {
            const k = share(this.gRest[o], this.gRest[o + 2]);
            if (k > 0) { gi.push(v); gw.push(k); }
          }
        }
      }
      this.toeSkin.push({ ids: new Int32Array(ids), w: new Float32Array(w) });
      this.toeWeb.push({ ids: new Int32Array(gi), w: new Float32Array(gw) });
    }
  }

  /** turn the toes of a foot up about their knuckles by `bend`: these vertices of P and their normals in N */
  private bendToes(skel: Skeleton, s: number, bend: number, list: { ids: Int32Array; w: Float32Array }, P: Float32Array, N: Float32Array) {
    const b = 3 + s * 3, R = skel.R, o9 = b * 9, m = s === 0 ? 1 : -1;
    const K = KNUCKLES;
    // the line of the knuckles as the foot lies now. (On the other foot it is mirrored, and
    // so is the way round it that is up.)
    const lx = m * K.at[0] - skel.restO[b * 3], ly = K.at[1] - skel.restO[b * 3 + 1], lz = K.at[2] - skel.restO[b * 3 + 2];
    const cx = skel.o[b * 3] + R[o9] * lx + R[o9 + 1] * ly + R[o9 + 2] * lz;
    const cy = skel.o[b * 3 + 1] + R[o9 + 3] * lx + R[o9 + 4] * ly + R[o9 + 5] * lz;
    const cz = skel.o[b * 3 + 2] + R[o9 + 6] * lx + R[o9 + 7] * ly + R[o9 + 8] * lz;
    const ax = m * K.dir[0], az = K.dir[2];
    const dx = R[o9] * ax + R[o9 + 2] * az, dy = R[o9 + 3] * ax + R[o9 + 5] * az, dz = R[o9 + 6] * ax + R[o9 + 8] * az;
    const { ids, w } = list;
    for (let k = 0; k < ids.length; k++) {
      const o = ids[k] * 3, th = -m * bend * w[k];
      const c = Math.cos(th), sn = Math.sin(th);
      let x = P[o] - cx, y = P[o + 1] - cy, z = P[o + 2] - cz;
      let d = (dx * x + dy * y + dz * z) * (1 - c);
      P[o] = cx + x * c + (dy * z - dz * y) * sn + dx * d;
      P[o + 1] = cy + y * c + (dz * x - dx * z) * sn + dy * d;
      P[o + 2] = cz + z * c + (dx * y - dy * x) * sn + dz * d;
      x = N[o]; y = N[o + 1]; z = N[o + 2];
      d = (dx * x + dy * y + dz * z) * (1 - c);
      N[o] = x * c + (dy * z - dz * y) * sn + dx * d;
      N[o + 1] = y * c + (dz * x - dx * z) * sn + dy * d;
      N[o + 2] = z * c + (dx * y - dy * x) * sn + dz * d;
    }
  }

  /** unique vertex id for (side, column, row); handles ring wrap and centre welds */
  vid(s: number, i: number, j: number): number {
    if (this.open[j]) {
      if (i <= 0) return j * NU; // front centre lives in side 0, column 0
      if (i >= NU) return 2 * NR * NU + j; // back centre
      return (s * NR + j) * NU + i;
    }
    i = ((i % NU) + NU) % NU;
    return (s * NR + j) * NU + i;
  }

  cellId(s: number, i: number, j: number): number {
    return (s * (NR - 1) + j) * NU + i;
  }

  private generate() {
    const AX = DIM.AX;
    const rest = this.rest;
    const set = (id: number, x: number, y: number, z: number) => {
      rest[id * 3] = x; rest[id * 3 + 1] = y; rest[id * 3 + 2] = z;
    };
    const ss = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };

    // below the crotch the ring axis follows the centre line of the leg
    const axisAt = (y: number): [number, number] => {
      const w = 1 - ss(H.crotch - 0.09, H.crotch + 0.03, y);
      if (w <= 0) return [AX, 0];
      const c = legAxis(y);
      return [AX + (c[0] - AX) * w, c[1] * w];
    };
    const ankleX = axisAt(DIM.PIVOT_Y)[0];
    // Around the heel the rows fan out from a pivot line above the instep. Their axis leaves the
    // leg's own axis at the top and arrives at the middle of the foot's section, so the columns
    // run on without a kink at either end of the fan.
    const fanTop = DIM.PIVOT_Z - axisAt(DIM.PIVOT_Y)[1];
    const sole = footSpan(ankleX, DIM.PIVOT_Z);
    const fanEnd = DIM.PIVOT_Y - (sole ? (sole[0] + sole[1]) / 2 : 0.035);

    for (let j = 0; j < J_FAN + NF; j++) {
      let cx = AX, cy = 0, cz = 0, e2y = 0, e2z = 1;
      let fanLimit = 0;
      if (j <= NH + 1) {
        cy = DIM.Y_TOP - Math.max(0, j - 1) * DY;
        [cx, cz] = axisAt(cy);
      } else {
        cx = ankleX;
        const u = (j - J_FAN + 1) / NF;
        const phi = u * (Math.PI / 2);
        const rad = fanTop + (fanEnd - fanTop) * ss(0, 1, u); // pivot line to ring axis
        e2y = Math.sin(phi);
        e2z = Math.cos(phi);
        cy = DIM.PIVOT_Y - rad * e2y;
        cz = DIM.PIVOT_Z - rad * e2z;
        fanLimit = 0.93 * rad;
      }

      // is the body fused across the mid-plane at this row? (rows above the crotch)
      let zIn = 0, minD = 1e9;
      if (j <= NH + 1) {
        for (let z = -0.15; z <= 0.13; z += 0.004) {
          const d = sdfSide(0, cy, z);
          if (d < minD) { minD = d; zIn = z; }
        }
      }
      const isOpen = minD < -0.0005;
      this.open[j] = isOpen ? 1 : 0;
      let thF = 0, thB = Math.PI * 2, zF = 0, zB = 0;
      if (isOpen) {
        let lo = zIn, hi = 0.25;
        for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (sdfSide(0, cy, m) < 0) lo = m; else hi = m; }
        zF = lo;
        lo = zIn; hi = -0.3;
        for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (sdfSide(0, cy, m) < 0) lo = m; else hi = m; }
        zB = lo;
        thF = Math.atan2(zF - cz, cx);
        thB = Math.atan2(zB - cz, cx) + Math.PI * 2;
      }

      for (let i = 0; i < NU; i++) {
        const id = j * NU + i; // side 0
        if (j === 0) { set(id, 0, DIM.Y_TOP, 0); continue; }
        if (isOpen && i === 0) { set(id, 0, cy, zF); continue; }
        const th = isOpen ? thF + ((thB - thF) * i) / NU : (Math.PI * 2 * i) / NU;
        const c = Math.cos(th), s = Math.sin(th);
        const dx = -c, dy = s * e2y, dz = s * e2z;
        let tMax = 0.4;
        if (c > 1e-6) tMax = Math.min(tMax, (cx - 0.0012) / c);
        if (fanLimit > 0 && s > 1e-6) tMax = Math.min(tMax, fanLimit / s);
        const t = march(cx, cy, cz, dx, dy, dz, tMax);
        set(id, cx + dx * t, cy + dy * t, cz + dz * t);
      }
      const bc = 2 * NR * NU + j;
      if (j === 0) set(bc, 0, DIM.Y_TOP, 0);
      else if (isOpen) set(bc, 0, cy, zB);
      else set(bc, rest[j * NU * 3], rest[j * NU * 3 + 1], rest[j * NU * 3 + 2]);
    }
    this.footRows(set, ankleX);
    for (let j = J_FAN + NF; j < NR; j++) set(2 * NR * NU + j, rest[j * NU * 3], rest[j * NU * 3 + 1], rest[j * NU * 3 + 2]);
    for (let j = 0; j < NR; j++) if (!this.open[j]) { this.jCrotch = j; break; }
    // cap row is geometrically a point but must share the open topology of row 1
    this.open[0] = 1;

    // normals from the distance-field gradient
    const h = 0.0012;
    const nr = this.restN;
    const grad = (id: number) => {
      const x = rest[id * 3], y = rest[id * 3 + 1], z = rest[id * 3 + 2];
      const px = id < NR * NU ? x + this.probe[id * 2] : x, py = id < NR * NU ? y + this.probe[id * 2 + 1] : y;
      const toe = id < NR * NU ? this.own[id] - 1 : -1;
      const f = toe >= 0 ? (a: number, b: number, c: number) => sdToe(toe, a, b, c) : sdfSide;
      let gx = f(px + h, py, z) - f(px - h, py, z);
      let gy = f(px, py + h, z) - f(px, py - h, z);
      let gz = f(px, py, z + h) - f(px, py, z - h);
      if (x < 0.0005) gx = 0; // centre line: keep the normal in the mid-plane
      const l = Math.hypot(gx, gy, gz) || 1;
      nr[id * 3] = gx / l; nr[id * 3 + 1] = gy / l; nr[id * 3 + 2] = gz / l;
    };
    for (let j = 0; j < NR; j++) {
      for (let i = 0; i < NU; i++) {
        const id = j * NU + i;
        if (j === 0) { nr[id * 3] = 0; nr[id * 3 + 1] = 1; nr[id * 3 + 2] = 0; } else grad(id);
        this.rowOf[id] = j; this.colOf[id] = i; this.sideOf[id] = 0;
      }
      const bc = 2 * NR * NU + j;
      if (j === 0) { nr[bc * 3 + 1] = 1; } else grad(bc);
      this.rowOf[bc] = j; this.colOf[bc] = NU; this.sideOf[bc] = 0;
    }
    // Two columns share the crease between two toes, each with the normal of its own toe. Behind
    // the webs the toes have not parted yet: there is no crease there, only a shallow valley, and
    // two normals in one place would show as a seam in a highlight. So the less the two differ,
    // the more both take the one between them.
    for (let j = J_FAN + NF; j < NR; j++) {
      for (let k = 0; k < 4; k++) {
        for (const [ca, cb] of [[TOP0[k] + ARC[k], TOP0[k + 1]], [NU - TOP0[k] - ARC[k], NU - TOP0[k + 1]]]) {
          const a = j * NU + ca, b = j * NU + cb, pr = this.probe;
          if (!(pr[a * 2] || pr[a * 2 + 1]) || !(pr[b * 2] || pr[b * 2 + 1])) continue;
          if (Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]) > 0.0003) continue;
          const c = nr[a * 3] * nr[b * 3] + nr[a * 3 + 1] * nr[b * 3 + 1] + nr[a * 3 + 2] * nr[b * 3 + 2];
          const t = Math.min(1, Math.max(0, (c - 0.64) / 0.33)), w = t * t * (3 - 2 * t);
          if (w <= 0) continue;
          const mid = [0, 1, 2].map((q) => (nr[a * 3 + q] + nr[b * 3 + q]) / 2);
          for (const v of [a, b]) {
            const n = [0, 1, 2].map((q) => nr[v * 3 + q] + (mid[q] - nr[v * 3 + q]) * w), l = Math.hypot(n[0], n[1], n[2]) || 1;
            nr[v * 3] = n[0] / l; nr[v * 3 + 1] = n[1] / l; nr[v * 3 + 2] = n[2] / l;
          }
        }
      }
    }
    // mirror to the -X leg
    for (let j = 0; j < NR; j++) {
      for (let i = 0; i < NU; i++) {
        const a = j * NU + i, b = (NR + j) * NU + i;
        rest[b * 3] = -rest[a * 3]; rest[b * 3 + 1] = rest[a * 3 + 1]; rest[b * 3 + 2] = rest[a * 3 + 2];
        nr[b * 3] = -nr[a * 3]; nr[b * 3 + 1] = nr[a * 3 + 1]; nr[b * 3 + 2] = nr[a * 3 + 2];
        this.rowOf[b] = j; this.colOf[b] = i; this.sideOf[b] = 1;
      }
    }
  }

  /**
   * Rows of the foot. Up to the toe bases a row is one loop around the foot, with its columns
   * dealt out to five groups, one per toe, each fanned from its own centre on the mid line of
   * the section. In the toe rows every group closes around its own toe, so the toes come out
   * of the same grid as separate, rounded shapes.
   */
  private footRows(set: (id: number, x: number, y: number, z: number) => void, ankleX: number) {
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
    const ss = (a: number, b: number, x: number) => {
      const t = clamp((x - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    };
    /** distance to the surface from an interior point, along (dx, dy) in the plane z */
    const cast = (x: number, y: number, z: number, dx: number, dy: number) => march(x, y, z, dx, dy, 0, 0.2);
    const span = footSpan;
    const zEnd = TOES.map((t) => t.tz + march(t.tx, t.ty, t.tz, 0, 0, 1, 0.05));
    const footZ0 = DIM.PIVOT_Z;
    /** where each toe sits across the width of the forefoot */
    const across = TOES.map((t) => (t.bx - TOES[0].bx) / (TOES[4].bx - TOES[0].bx));
    /** share of the gap between two neighbouring groups that belongs to the first */
    const share = [0, 1, 2, 3].map((k) => TOES[k].rb / (TOES[k].rb + TOES[k + 1].rb));
    /** extra length a column spacing is charged per radian the outline turns: tight bends get more columns */
    const TURN = 0.006;
    /** two columns that share a crease stay this far apart, so the edge between them does not collapse */
    const HAIR = 0.00005;
    const turnOf = (ux: number, uy: number, vx: number, vy: number) => Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
    /** n cells around c from angle a0 to a1, evenly spaced along the surface rather than by angle */
    const fan = (c: number[], a0: number, a1: number, z0: number, z1: number, n: number): number[][] => {
      const K = 6 * n;
      const hit = (f: number) => {
        const a = lerp(a0, a1, f), zc = lerp(z0, z1, f);
        const t = cast(c[0], c[1], zc, Math.cos(a), Math.sin(a));
        return [c[0] + Math.cos(a) * t, c[1] + Math.sin(a) * t, zc];
      };
      const pts: number[][] = [];
      for (let i = 0; i <= K; i++) pts.push(hit(i / K));
      const turn = (i: number) => (i <= 0 || i >= K ? 0
        : turnOf(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
      const W = [0];
      for (let i = 1; i <= K; i++) {
        W[i] = W[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])
          + TURN * 0.5 * (turn(i - 1) + turn(i));
      }
      const out: number[][] = [];
      for (let i = 0; i <= n; i++) {
        const w = (W[K] * i) / n;
        let s = 0;
        while (s < K - 1 && W[s + 1] < w) s++;
        out.push(hit((s + (w - W[s]) / Math.max(1e-12, W[s + 1] - W[s])) / K));
      }
      return out;
    };
    const sepL: boolean[][] = [], sepR: boolean[][] = [];
    /** where two toes last shared a crease point; a toe's own row must not fall back behind it */
    const held = [-1, -1, -1, -1];
    /** distance from a point inside toe k to that toe's own surface, along (dx, dy) in the plane z */
    const castOwn = (k: number, x: number, y: number, z: number, dx: number, dy: number) => {
      let t = 0, tPrev = 0, d = sdToe(k, x, y, z);
      for (let it = 0; it < 200 && d < 0; it++) {
        tPrev = t;
        t += Math.max(-d * 0.9, 0.0003);
        d = sdToe(k, x + dx * t, y + dy * t, z);
      }
      let lo = tPrev, hi = t;
      for (let it = 0; it < 14; it++) { const mid = (lo + hi) / 2; if (sdToe(k, x + dx * mid, y + dy * mid, z) < 0) lo = mid; else hi = mid; }
      return (lo + hi) / 2;
    };
    /** has toe k left the body of the foot behind at z? From there on its rings follow its own shape. */
    const clear = (k: number, zc: number) => {
      const t = toeAt(k, zc);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 2 * Math.PI, dx = Math.cos(a), dy = Math.sin(a);
        const r = castOwn(k, t.x, t.y, zc, dx, dy);
        if (sdfRest(t.x + dx * r, t.y + dy * r, zc, 1, true) < 0.6 * TOE_K) return false;
      }
      return true;
    };
    const solo = [false, false, false, false, false];

    for (let m = 1; m <= NT; m++) {
      const j = J_FAN + NF + m - 1;
      const put = (col: number, p: number[]) => set(j * NU + (col % NU), p[0], p[1], p[2]);
      sepL[m] = [false, false, false, false];
      sepR[m] = [false, false, false, false];
      if (m === NT) {
        // every toe closes at its own tip
        for (let k = 0; k < 5; k++) {
          const p = [TOES[k].tx, TOES[k].ty, zEnd[k]];
          for (let c = 0; c <= ARC[k]; c++) {
            put(TOP0[k] + c, p); put(NU - TOP0[k] - c, p);
            this.own[j * NU + TOP0[k] + c] = this.own[j * NU + ((NU - TOP0[k] - c) % NU)] = k + 1;
          }
        }
        sepL[m] = [true, true, true, true];
        sepR[m] = [true, true, true, true];
        this.toeZ.set(zEnd, m * 5);
        continue;
      }
      const beta = ss(NA - 3, NA, m); // 1: every group follows its own toe
      const z: number[] = [];
      for (let k = 0; k < 5; k++) {
        z[k] = m <= NA
          ? footZ0 + (TOES[k].zs - footZ0) * (m / NA)
          : TOES[k].zs + (1 - Math.pow(1 - (m - NA) / NB, 1.5)) * (zEnd[k] - TOES[k].zs);
      }
      const zRow = z[2];
      this.toeZ.set(z, m * 5);

      // centre of each group: spread along the mid line of the section, then drawn onto its toe
      const cen: number[][] = [];
      let x0 = 1, x1 = -1;
      if (beta < 1) {
        for (let x = 0.004; x <= 0.13; x += 0.002) if (span(x, zRow)) { if (x < x0) x0 = x; x1 = x; }
        // pin both edges down exactly, so the layout does not wobble from row to row
        for (let lo = x0 - 0.002, it = 0; it < 9; it++) { const mid = (lo + x0) / 2; if (span(mid, zRow)) x0 = mid; else lo = mid; }
        for (let hi = x1 + 0.002, it = 0; it < 9; it++) { const mid = (hi + x1) / 2; if (span(mid, zRow)) x1 = mid; else hi = mid; }
        const half = (x: number) => { const s = span(x, zRow); return s ? (s[1] - s[0]) / 2 : 0.006; };
        let r0 = 0.012, r1 = 0.008;
        for (let it = 0; it < 3; it++) { r0 = clamp(half(x0 + r0), 0.006, 0.02); r1 = clamp(half(x1 - r1), 0.005, 0.02); }
        const xa = x0 + r0, xb = Math.max(xa + 0.002, x1 - r1);
        for (let k = 0; k < 5; k++) {
          const x = lerp(xa, xb, across[k]);
          const s = span(x, z[k]) ?? span(x, zRow);
          cen[k] = [x, s ? (s[0] + s[1]) / 2 : 0.015];
        }
      }
      if (beta > 0) {
        for (let k = 0; k < 5; k++) {
          const t = toeAt(k, z[k]);
          cen[k] = cen[k] ? [lerp(cen[k][0], t.x, beta), lerp(cen[k][1], t.y, beta)] : [t.x, t.y];
        }
      }

      if (beta === 0) {
        // Behind the toes a row is one loop around the foot. It is slanted, so that every group
        // keeps its own z, and its columns move from the even spacing of the heel rings to the
        // places the toes will need them.
        const xJ = [0, 1, 2, 3].map((k) => lerp(cen[k][0], cen[k + 1][0], share[k]));
        const nodeX = [x0, xJ[0], xJ[1], xJ[2], xJ[3], x1];
        const nodeZ = [z[0], (z[0] + z[1]) / 2, (z[1] + z[2]) / 2, (z[2] + z[3]) / 2, (z[3] + z[4]) / 2, z[4]];
        const zAt = (x: number) => {
          if (x <= nodeX[0]) return nodeZ[0];
          for (let i = 1; i < 6; i++) {
            if (x <= nodeX[i]) return lerp(nodeZ[i - 1], nodeZ[i], (x - nodeX[i - 1]) / (nodeX[i] - nodeX[i - 1]));
          }
          return nodeZ[5];
        };
        const rs = span(ankleX, zAt(ankleX));
        const rc = [ankleX, rs ? (rs[0] + rs[1]) / 2 : 0.03];
        /** distance from rc to the outline of the row in direction a */
        const reach = (a: number) => {
          const dx = Math.cos(a), dy = Math.sin(a);
          const f = (t: number) => { const x = rc[0] + dx * t; return sdfSide(x, rc[1] + dy * t, zAt(x)); };
          let t = 0, tPrev = 0, d = f(0);
          for (let it = 0; it < 400 && d < 0 && t < 0.2; it++) {
            tPrev = t;
            t += Math.max(-d * 0.6, 0.0005);
            d = f(t);
          }
          if (d < 0) return t;
          let lo = tPrev, hi = t;
          for (let it = 0; it < 14; it++) { const mid = (lo + hi) / 2; if (f(mid) < 0) lo = mid; else hi = mid; }
          return (lo + hi) / 2;
        };
        // the outline, sampled finely: sample u lies in the direction a ring column u * NU / N would take
        const N = 8 * NU;
        const ang = (u: number) => Math.PI - (2 * Math.PI * u) / N;
        const px = new Float64Array(N + 1), py = new Float64Array(N + 1), pz = new Float64Array(N + 1);
        for (let i = 0; i <= N; i++) {
          const a = ang(i), t = reach(a);
          px[i] = rc[0] + Math.cos(a) * t;
          py[i] = rc[1] + Math.sin(a) * t;
          pz[i] = zAt(px[i]);
        }
        const turn = (i: number) => {
          const a = (i - 1 + N) % N, b = i % N, c = (i + 1) % N;
          return turnOf(px[b] - px[a], py[b] - py[a], px[c] - px[b], py[c] - py[b]);
        };
        // running measure along the outline: its length, plus the charge for turning
        const W = new Float64Array(N + 1);
        for (let i = 1; i <= N; i++) {
          W[i] = W[i - 1] + Math.hypot(px[i] - px[i - 1], py[i] - py[i - 1], pz[i] - pz[i - 1]) + TURN * 0.5 * (turn(i - 1) + turn(i));
        }
        const total = W[N];
        /** measure at a sample index, which may be fractional and may run past either end of the loop */
        const wAt = (u: number) => {
          const laps = Math.floor(u / N), v = u - laps * N, i = Math.min(N - 1, Math.floor(v));
          return laps * total + lerp(W[i], W[i + 1], v - i);
        };
        /** point of the outline at a measure */
        const at = (w: number): number[] => {
          const v = w - Math.floor(w / total) * total;
          let lo = 0, hi = N;
          while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (W[mid] <= v) lo = mid; else hi = mid; }
          const a = ang(lo + (v - W[lo]) / Math.max(1e-12, W[lo + 1] - W[lo])), t = reach(a);
          const x = rc[0] + Math.cos(a) * t;
          return [x, rc[1] + Math.sin(a) * t, zAt(x)];
        };
        /** sample index at which the outline crosses a level of x or y, between samples i0 and i1 */
        const cross = (arr: Float64Array, level: number, i0: number, i1: number, fallback: number) => {
          for (let i = i0; i < i1; i++) {
            const a = arr[(i + N) % N], b = arr[(i + 1 + N) % N];
            if (a !== b && (a - level) * (b - level) <= 0) return i + (level - a) / (b - a);
          }
          return fallback;
        };
        // inner and outer edge at the height of the first and last group, the joins above and below
        const uM = cross(py, cen[0][1], -N / 8, N / 8, 0), uL = cross(py, cen[4][1], (3 * N) / 8, (5 * N) / 8, N / 2);
        const wM = wAt(uM), wL = wAt(uL);
        const wJT = xJ.map((x) => wAt(cross(px, x, Math.ceil(uM), Math.floor(uL), N / 4)));
        const wJB = xJ.map((x) => wAt(cross(px, x, Math.ceil(uL), Math.floor(uM) + N, (3 * N) / 4)));
        // every group's columns evenly between its two ends
        const wg = new Float64Array(NU + 1);
        for (let k = 0; k < 5; k++) {
          const n = ARC[k];
          const s = k === 0 ? wM : wJT[k - 1] + HAIR, e = k === 4 ? wL : wJT[k] - HAIR;
          for (let i = 0; i <= n; i++) wg[TOP0[k] + i] = lerp(s, e, i / n);
          const s2 = k === 4 ? wL : wJB[k] + HAIR, e2 = k === 0 ? wM + total : wJB[k - 1] - HAIR;
          for (let i = 0; i <= n; i++) wg[NU - TOP0[k] - n + i] = lerp(s2, e2, i / n);
        }
        const even = ss(0, 6, m), grouped = ss(4, NA - 3, m);
        const h = NU / 2;
        for (let c = 0; c < NU; c++) {
          const ring = wAt((c * N) / NU);
          const flat = c <= h ? lerp(wM, wL, c / h) : lerp(wL, wM + total, (c - h) / h);
          put(c, at(lerp(lerp(ring, flat, even), wg[c], grouped)));
        }
        continue;
      }

      // A toe that has left the foot behind closes into rings of its own shape. Where it lies
      // against a neighbour the two simply run into each other, and the crease is where they meet.
      // (Not before its row has reached the end of the creases it shared with its neighbours: those
      // lie between the two toes' rows, ahead of the rows of the one that trails, and a ring further
      // back than the crease would fold the skin over.)
      if (m > NA) {
        for (let k = 0; k < 5; k++) {
          if (!solo[k] && z[k] >= (k > 0 ? held[k - 1] : -1) && z[k] >= (k < 4 ? held[k] : -1) && clear(k, z[k])) solo[k] = true;
        }
      }
      /** the point of toe k's ring in direction a */
      const ring = (k: number, a: number) => {
        const c = cen[k], t = castOwn(k, c[0], c[1], z[k], Math.cos(a), Math.sin(a));
        return [c[0] + Math.cos(a) * t, c[1] + Math.sin(a) * t, z[k]];
      };

      // inner and outer edge of the foot
      const tm = cast(cen[0][0], cen[0][1], z[0], -1, 0);
      const medial = solo[0] ? ring(0, Math.PI) : [cen[0][0] - tm, cen[0][1], z[0]];
      const tl = cast(cen[4][0], cen[4][1], z[4], 1, 0);
      const lateral = solo[4] ? ring(4, 0) : [cen[4][0] + tl, cen[4][1], z[4]];

      // where neighbouring groups meet: the crease between two toes, or each toe's own side
      const jT: number[][][] = [[], []], jB: number[][][] = [[], []];
      for (let k = 0; k < 4; k++) {
        /** the point between the two groups in the plane zS, and the direction out of the crease */
        const between = (zS: number) => {
          let mx = lerp(cen[k][0], cen[k + 1][0], share[k]), my = lerp(cen[k][1], cen[k + 1][1], share[k]);
          let nx = 0, ny = 1;
          const a = toeAt(k, zS), b = toeAt(k + 1, zS);
          let ok = a.alive && b.alive;
          if (ok) {
            const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
            const along = clamp((d * d + a.r * a.r - b.r * b.r) / (2 * d), 0.15 * d, 0.85 * d);
            mx = lerp(mx, a.x + (dx * along) / d, beta);
            my = lerp(my, a.y + (dy * along) / d, beta);
            nx = (-dy / d) * beta;
            ny = lerp(1, dx / d, beta);
            const nl = Math.hypot(nx, ny);
            nx /= nl; ny /= nl;
          }
          if (ok && sdfSide(mx, my, zS) > -0.0003) {
            const sp = beta < 1 ? span(mx, zS) : null;
            if (sp) { my = (sp[0] + sp[1]) / 2; nx = 0; ny = 1; } else ok = false;
          }
          return { ok, mx, my, nx, ny, z: zS };
        };
        const zJ = (z[k] + z[k + 1]) / 2;
        const shared = between(zJ);
        // a toe is free of its neighbour once the plane of its own row no longer cuts their join
        const own = [between(z[k]), between(z[k + 1])];
        // (once either has come free, the crease they shared goes no further: it would run ahead
        // of the other toe's rows with the one that left, and fold back when that toe comes free too)
        const both = own[0].ok && own[1].ok && shared.ok && !solo[k] && !solo[k + 1];
        if (both) held[k] = zJ;
        for (let side = 0; side < 2; side++) {
          const me = k + side;
          if (solo[me]) {
            const p = ring(me, side === 0 ? 0 : Math.PI);
            jT[side][k] = p;
            jB[side][k] = p;
            (side === 0 ? sepL : sepR)[m][k] = true;
            continue;
          }
          if (!own[side].ok) {
            const c = cen[me], dir = side === 0 ? 1 : -1;
            const t = cast(c[0], c[1], z[me], dir, 0);
            const p = [c[0] + dir * t, c[1], z[me]];
            jT[side][k] = p;
            jB[side][k] = p;
            (side === 0 ? sepL : sepR)[m][k] = true;
            continue;
          }
          let g = both ? shared : own[side];
          if (!both && z[me] < held[k]) {
            // the neighbour has come free first: wait at the crease until this toe's row gets there
            const w = between(held[k]);
            if (w.ok) g = w;
          }
          const e = side === 0 ? -HAIR : HAIR;
          let ox = g.mx + e * g.ny, oy = g.my - e * g.nx;
          if (sdfSide(ox, oy, g.z) >= 0) { ox = g.mx; oy = g.my; }
          const colT = side === 0 ? TOP0[k] + ARC[k] : TOP0[k + 1];
          const tT = cast(ox, oy, g.z, g.nx, g.ny);
          const tB = cast(ox, oy, g.z, -g.nx, -g.ny);
          const pT = [ox + g.nx * tT, oy + g.ny * tT, g.z];
          const pB = [ox - g.nx * tB, oy - g.ny * tB, g.z];
          jT[side][k] = pT;
          jB[side][k] = pB;
          // a crease has no normal of its own: take the one of the toe this column belongs to
          for (const [col, p] of [[colT, pT], [NU - colT, pB]] as [number, number[]][]) {
            const ux = cen[me][0] - p[0], uy = cen[me][1] - p[1], ul = Math.hypot(ux, uy) || 1;
            const o = (j * NU + col) * 2;
            this.probe[o] = (ux / ul) * 0.0022 * beta;
            this.probe[o + 1] = (uy / ul) * 0.0022 * beta;
          }
        }
      }

      // fan every group's columns between its two ends
      for (let k = 0; k < 5; k++) {
        const c = cen[k], n = ARC[k];
        const s0 = k === 0 ? medial : jT[1][k - 1], e0 = k === 4 ? lateral : jT[0][k];
        let a0 = Math.atan2(s0[1] - c[1], s0[0] - c[0]);
        if (a0 < -Math.PI / 2) a0 += 2 * Math.PI;
        const a1 = Math.atan2(e0[1] - c[1], e0[0] - c[0]);
        if (solo[k]) {
          for (let i = 0; i <= n; i++) {
            put(TOP0[k] + i, ring(k, Math.PI * (1 - i / n)));
            put(NU - TOP0[k] - n + i, ring(k, -Math.PI * (i / n)));
            this.own[j * NU + TOP0[k] + i] = this.own[j * NU + ((NU - TOP0[k] - n + i) % NU)] = k + 1;
          }
          continue;
        }
        const top = fan(c, a0, a1, s0[2], e0[2], n);
        for (let i = 0; i <= n; i++) put(TOP0[k] + i, i === 0 ? s0 : i === n ? e0 : top[i]);
        const s1 = k === 4 ? lateral : jB[0][k], e1 = k === 0 ? medial : jB[1][k - 1];
        let b0 = Math.atan2(s1[1] - c[1], s1[0] - c[0]);
        if (b0 > Math.PI / 2) b0 -= 2 * Math.PI;
        let b1 = Math.atan2(e1[1] - c[1], e1[0] - c[0]);
        if (b1 > 0) b1 -= 2 * Math.PI;
        const under = fan(c, b0, b1, s1[2], e1[2], n);
        for (let i = 0; i <= n; i++) {
          const col = NU - TOP0[k] - n + i;
          if (i === 0) { if (k < 4) put(col, s1); }
          else if (i === n) { if (k > 0) put(col, e1); }
          else put(col, under[i]);
        }
      }
    }

    // The spare cell between two toes is a sliver in their shared crease. Starting from a row where
    // either toe has come free it would span the notch between them like a web, so it is dropped.
    for (let m = NA; m < NT; m++) {
      for (let k = 0; k < 4; k++) {
        if (!(sepL[m][k] || sepR[m][k])) continue;
        const j = J_FAN + NF + m - 1;
        this.hidden[j * NU + TOP0[k] + ARC[k]] = 1;
        this.hidden[j * NU + NU - TOP0[k + 1]] = 1;
      }
    }
    // Where two toes part, the web between them ends in a wall. If both come free in the same row,
    // the last cells of their crease close it. If one comes free first they do not: that toe's
    // side is closed, but the crease the other still keeps gapes from its upper line to its lower
    // one until that toe comes free too. Triangles close it: one across the gap where the first
    // toe leaves, then a strip along the other's side.
    for (let k = 0; k < 4; k++) {
      let mA = NT, mB = NT;
      for (let m = NT; m >= 1; m--) { if (sepL[m][k]) mA = m; if (sepR[m][k]) mB = m; }
      if (mA === mB) continue;
      const m1 = Math.min(mA, mB), m2 = Math.max(mA, mB);
      const cF = mA < mB ? TOP0[k] + ARC[k] : TOP0[k + 1], cL = mA < mB ? TOP0[k + 1] : TOP0[k] + ARC[k];
      const at = (m: number, col: number) => (J_FAN + NF + m - 1) * NU + col;
      // (the first faces the toe that comes free later, the others the one that left first)
      const out = mA < mB ? 1 : -1;
      const tris: number[][] = [[at(m1, cL), at(m1, cF), at(m1, NU - cL), out]];
      for (let m = m1; m < m2 - 1; m++) {
        tris.push([at(m, cL), at(m, NU - cL), at(m + 1, NU - cL), -out], [at(m, cL), at(m + 1, NU - cL), at(m + 1, cL), -out]);
      }
      tris.push([at(m2 - 1, cL), at(m2 - 1, NU - cL), at(m2, cL), -out]);
      const slots: number[] = [];
      for (let m = m1; m < NT; m++) slots.push(at(m, TOP0[k] + ARC[k]), at(m, NU - TOP0[k + 1]));
      tris.forEach((t, i) => this.walls.push(slots[i >> 1], i & 1, t[0], t[1], t[2], t[3]));
    }
  }

  /**
   * The surface a garment rests on. Over the toes that is not the skin: a stocking spans them like
   * a mitten and closes in a seam along their tips. So from J_WEB on a garment row is one loop
   * again. Row m lies in a curtain: a vertical sheet that has moved part of the way from the last
   * skin row to the outline of the toes as seen from above, each toe's lane as far as that toe's
   * own row m. Where the curtain cuts the skin, the garment takes the convex outline of the cut,
   * which bridges the gaps between the toes. The last row is the outline itself, its upper and
   * lower half on one line: the seam.
   */
  private buildGarment() {
    const G = this.gRest, GN = this.gRestN, R = this.rest;
    G.set(R);
    GN.set(this.restN);
    const jb = J_WEB - 1, mb = jb - (J_FAN + NF) + 1, rows = NR - jb;
    const TURN = 0.006, HAIR = 0.00005, FINE = 0.0008, RHO = 0.03, STEP = 0.0005, SLACK = 0.00025, REACH = 0.001;
    const id = (j: number, i: number) => j * NU + (((i % NU) + NU) % NU);
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    /** piecewise linear through (xs, ys), flat beyond both ends */
    const pl = (xs: ArrayLike<number>, ys: ArrayLike<number>, x: number) => {
      const n = xs.length;
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
      return lerp(ys[lo], ys[hi], (x - xs[lo]) / Math.max(1e-12, xs[hi] - xs[lo]));
    };

    // the curtain of the last skin row: its z across the foot
    const base = Array.from({ length: NU / 2 + 1 }, (_, i) => id(jb, i) * 3).sort((a, b) => R[a] - R[b]);
    const bX = base.map((o) => R[o]), bZ = base.map((o) => R[o + 2]);

    // the front of the forefoot seen from above: upper side of the convex outline of all its vertices
    const all: number[] = [];
    for (let j = jb; j < NR; j++) for (let i = 0; i < NU; i++) all.push(id(j, i) * 3);
    all.sort((a, b) => R[a] - R[b] || R[a + 2] - R[b + 2]);
    const front: number[] = [];
    for (const v of all) {
      while (front.length >= 2) {
        const a = front[front.length - 2], b = front[front.length - 1];
        if ((R[b] - R[a]) * (R[v + 2] - R[a + 2]) - (R[b + 2] - R[a + 2]) * (R[v] - R[a]) >= 0) front.pop();
        else break;
      }
      front.push(v);
    }
    const fX = front.map((o) => R[o]), fY = front.map((o) => R[o + 1]), fZ = front.map((o) => R[o + 2]);
    // the front ends where the outline turns into the two sides of the foot; beyond, a row runs straight out to the side
    let ia = 0, ib = fX.length - 1;
    while (ia < ib - 1 && Math.abs(fZ[ia + 1] - fZ[ia]) > 2.5 * (fX[ia + 1] - fX[ia])) ia++;
    while (ib > ia + 1 && Math.abs(fZ[ib] - fZ[ib - 1]) > 2.5 * (fX[ib] - fX[ib - 1])) ib--;
    const xA = fX[ia], xB = fX[ib];
    const frontZ = (x: number) => pl(fX, fZ, Math.min(xB, Math.max(xA, x)));
    const toeX = TOES.map((t) => t.tx);
    const curtain = (s: number[], x: number) => { const b = pl(bX, bZ, x); return b + (frontZ(x) - b) * pl(toeX, s, x); };

    // where two neighbouring lanes meet, seen from above: x at a given z
    const joinX = [0, 1, 2, 3].map((k) => {
      const oa = id(jb, TOP0[k] + ARC[k]) * 3, ob = id(jb, TOP0[k + 1]) * 3;
      const x0 = (R[oa] + R[ob]) / 2, z0 = (R[oa + 2] + R[ob + 2]) / 2;
      const a = TOES[k], b = TOES[k + 1];
      /** half way between the sides of the two toes */
      const mid = (z: number) => {
        const pa = toeAt(k, Math.min(z, a.tz)), pb = toeAt(k + 1, Math.min(z, b.tz));
        return (pa.x + pa.r + pb.x - pb.r) / 2;
      };
      const z1 = Math.max(a.zs, b.zs), z2 = Math.max(z1, Math.min(a.tz, b.tz));
      return (z: number) => (z <= z0 ? x0 : z < z1 ? lerp(x0, mid(z1), (z - z0) / (z1 - z0)) : mid(Math.min(z, z2)));
    });

    /** points of the polyline q (x, y, z each), n cells apart by its length plus a charge for turning */
    const spread = (q: number[][], n: number, hairA: number, hairB: number): number[][] => {
      const K = q.length;
      const gap = (a: number, b: number) => Math.hypot(q[b][0] - q[a][0], q[b][1] - q[a][1], q[b][2] - q[a][2]);
      /**
       * How sharply the polyline turns at point i, in radians per metre along it. Taken over a
       * stretch of it on either side: two points a hair apart can point anywhere (a support of
       * the outline next to a point of the sagging stretch beside it), and that is no turn.
       */
      const bend = (i: number) => {
        if (i <= 0 || i >= K - 1) return 0;
        let a = i - 1, b = i + 1;
        while (a > 0 && gap(a, i) < REACH) a--;
        while (b < K - 1 && gap(i, b) < REACH) b++;
        const lu = gap(a, i), lv = gap(i, b);
        if (lu * lv < 1e-18) return 0;
        const dot = (q[i][0] - q[a][0]) * (q[b][0] - q[i][0]) + (q[i][1] - q[a][1]) * (q[b][1] - q[i][1]) + (q[i][2] - q[a][2]) * (q[b][2] - q[i][2]);
        return Math.acos(Math.min(1, Math.max(-1, dot / (lu * lv)))) / ((lu + lv) / 2);
      };
      const W = [0];
      for (let i = 1, before = bend(0); i < K; i++) {
        const len = gap(i - 1, i), here = bend(i);
        W[i] = W[i - 1] + len * (1 + TURN * 0.5 * (before + here));
        before = here;
      }
      const out: number[][] = [];
      let s = 0;
      for (let c = 0; c <= n; c++) {
        const w = Math.min(W[K - 1] - hairB, Math.max(hairA, (W[K - 1] * c) / n));
        while (s < K - 2 && W[s + 1] < w) s++;
        const t = Math.min(1, Math.max(0, (w - W[s]) / Math.max(1e-12, W[s + 1] - W[s])));
        out.push([lerp(q[s][0], q[s + 1][0], t), lerp(q[s][1], q[s + 1][1], t), lerp(q[s][2], q[s + 1][2], t)]);
      }
      return out;
    };
    /** the stretch of a polyline between xa and xb, cut into fine pieces; its points are (x, u, v) */
    const stretch = (px: number[], pu: number[], pv: number[] | null, xa: number, xb: number, to3: (x: number, u: number, v: number) => number[]) => {
      const P: number[][] = [];
      if (xa > px[0]) P.push([xa, pl(px, pu, xa), pv ? pl(px, pv, xa) : 0]);
      for (let i = 0; i < px.length; i++) if (px[i] >= xa && px[i] <= xb && !(xa > px[0] && px[i] === xa)) P.push([px[i], pu[i], pv ? pv[i] : 0]);
      if (xb < px[px.length - 1]) P.push([xb, pl(px, pu, xb), pv ? pl(px, pv, xb) : 0]);
      const q: number[][] = [];
      for (let i = 0; i < P.length; i++) {
        if (i > 0) {
          const a = P[i - 1], b = P[i];
          const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / FINE);
          for (let e = 1; e < n; e++) q.push(to3(lerp(a[0], b[0], e / n), lerp(a[1], b[1], e / n), lerp(a[2], b[2], e / n)));
        }
        q.push(to3(P[i][0], P[i][1], P[i][2]));
      }
      return q;
    };
    /** lay a loop into row j: for every toe's lane its upper and its lower stretch between the joins */
    const lay = (j: number, joins: number[], upper: (xa: number, xb: number) => number[][], lower: (xa: number, xb: number) => number[][]) => {
      for (let k = 0; k < 5; k++) {
        const n = ARC[k], xa = k === 0 ? -1 : joins[k - 1], xb = k === 4 ? 1 : joins[k];
        const hA = k === 0 ? 0 : HAIR, hB = k === 4 ? 0 : HAIR;
        const top = spread(upper(xa, xb), n, hA, hB), bot = spread(lower(xa, xb), n, hA, hB);
        for (let c = 0; c <= n; c++) {
          G.set(top[c], id(j, TOP0[k] + c) * 3);
          G.set(bot[c], id(j, NU - TOP0[k] - c) * 3);
        }
      }
    };
    /** x at which a curve z(x) across the foot meets each join */
    const joinsOn = (zOf: (x: number) => number) => joinX.map((f) => {
      let x = f(-1);
      for (let it = 0; it < 6; it++) x = f(zOf(x));
      return x;
    });

    const f = new Float64Array(rows * NU);
    for (let m = mb + 1; m < NT; m++) {
      const j = J_FAN + NF + m - 1;
      const s = TOES.map((_, k) => (this.toeZ[m * 5 + k] - this.toeZ[mb * 5 + k]) / (this.toeZ[NT * 5 + k] - this.toeZ[mb * 5 + k]));
      const zOf = (x: number) => curtain(s, x);
      // where the curtain cuts the skin: every edge of the mesh that crosses it
      for (let r = 0; r < rows; r++) for (let i = 0; i < NU; i++) { const o = id(jb + r, i) * 3; f[r * NU + i] = R[o + 2] - zOf(R[o]); }
      const cx: number[] = [], cy: number[] = [];
      const edge = (a: number, b: number) => {
        const fa = f[a], fb = f[b];
        if (fa < 0 === fb < 0) return;
        const t = fa / (fa - fb), oa = (a + jb * NU) * 3, ob = (b + jb * NU) * 3;
        cx.push(lerp(R[oa], R[ob], t));
        cy.push(lerp(R[oa + 1], R[ob + 1], t));
      };
      for (let r = 0; r < rows; r++) {
        for (let i = 0; i < NU; i++) {
          const a = r * NU + i, b = r * NU + ((i + 1) % NU);
          edge(a, b);
          if (r + 1 < rows) { edge(a, a + NU); edge(a, b + NU); edge(b, a + NU); }
        }
      }
      // its convex outline: the upper and the lower side, both from the inner edge to the outer one
      const ord = cx.map((_, i) => i).sort((p, q) => cx[p] - cx[q] || cy[p] - cy[q]);
      const side = (sign: number) => {
        const hx: number[] = [], hy: number[] = [];
        for (const p of ord) {
          while (hx.length >= 2) {
            const e = hx.length - 1;
            if (((hx[e] - hx[e - 1]) * (cy[p] - hy[e - 1]) - (hy[e] - hy[e - 1]) * (cx[p] - hx[e - 1])) * sign >= 0) { hx.pop(); hy.pop(); }
            else break;
          }
          hx.push(cx[p]);
          hy.push(cy[p]);
        }
        return [hx, hy];
      };
      /**
       * Fabric is not a taut string: where it spans from one toe to the next it is drawn down a
       * little by its own pull around the tips. So between the two walls of the outline a ball of
       * radius RHO is rolled over the cut, and the fabric lies where the ball has been.
       */
      const sag = ([hx, hy]: number[][], sign: number) => {
        let a = 0, b = hx.length - 1;
        while (a < b - 1 && Math.abs(hy[a + 1] - hy[a]) > 1.5 * (hx[a + 1] - hx[a])) a++;
        while (b > a + 1 && Math.abs(hy[b] - hy[b - 1]) > 1.5 * (hx[b] - hx[b - 1])) b--;
        const x0 = hx[a], x1 = hx[b];
        if (x1 - x0 < 0.004) return [hx, hy];
        // the outermost point of the cut in every narrow strip, heights counted outward
        const nb = Math.ceil((x1 - x0 + 2 * RHO) / STEP) + 1, xLo = x0 - RHO;
        const sx = new Float64Array(nb), sv = new Float64Array(nb).fill(-1);
        for (let p = 0; p < cx.length; p++) {
          const q = Math.round((cx[p] - xLo) / STEP);
          if (q >= 0 && q < nb && cy[p] * sign > sv[q]) { sv[q] = cy[p] * sign; sx[q] = cx[p]; }
        }
        const px: number[] = [], pv: number[] = [];
        for (let q = 0; q < nb; q++) if (sv[q] > -1) { px.push(sx[q]); pv.push(sv[q]); }
        // height of the ball's centre wherever it can stand
        const cen = new Float64Array(nb).fill(-1);
        for (let q = 0; q < nb; q++) {
          const xc = xLo + q * STEP;
          for (let p = 0; p < px.length; p++) {
            const d = xc - px[p];
            if (d > -RHO && d < RHO) { const h = pv[p] + Math.sqrt(RHO * RHO - d * d); if (h > cen[q]) cen[q] = h; }
          }
        }
        const ox = hx.slice(0, a + 1), oy = hy.slice(0, a + 1);
        let e = a + 1; // the next support of the taut outline
        for (let x = x0 + STEP; x < x1 - STEP / 2; x += STEP) {
          while (e < b && hx[e] < x) { ox.push(hx[e]); oy.push(hy[e]); e++; }
          if (e < b && hx[e] - x < STEP / 4) continue;
          let v = 1e9;
          for (let q = 0; q < nb; q++) {
            const d = x - (xLo + q * STEP);
            if (cen[q] > -1 && d > -RHO && d < RHO) { const h = cen[q] - Math.sqrt(RHO * RHO - d * d); if (h < v) v = h; }
          }
          ox.push(x);
          oy.push(v * sign);
        }
        while (e < hx.length) { ox.push(hx[e]); oy.push(hy[e]); e++; }
        return [ox, oy];
      };
      const [ux, uy] = sag(side(1), 1), [lx, ly] = sag(side(-1), -1);
      const to3 = (x: number, y: number) => [x, y, zOf(x)];
      lay(j, joinsOn(zOf), (xa, xb) => stretch(ux, uy, null, xa, xb, to3), (xa, xb) => stretch(lx, ly, null, xa, xb, to3));
    }
    // the seam: the front of the outline itself
    {
      const seam = (xa: number, xb: number) => stretch(fX, fY, fZ, Math.max(xa, xA), Math.min(xb, xB), (x, y, z) => [x, y, z]);
      lay(NR - 1, joinsOn(frontZ), seam, seam);
    }

    // normals of the new rows, from the cells around every vertex; vertices that share a place share theirs
    const acc = new Float64Array(rows * NU * 3);
    for (let r = 0; r < rows - 1; r++) {
      for (let i = 0; i < NU; i++) {
        const a = id(jb + r, i) * 3, b = id(jb + r, i + 1) * 3, c = id(jb + r + 1, i) * 3, d = id(jb + r + 1, i + 1) * 3;
        const ux = G[d] - G[a], uy = G[d + 1] - G[a + 1], uz = G[d + 2] - G[a + 2];
        const vx = G[b] - G[c], vy = G[b + 1] - G[c + 1], vz = G[b + 2] - G[c + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const o of [a, b, c, d]) { const q = o - jb * NU * 3; acc[q] += nx; acc[q + 1] += ny; acc[q + 2] += nz; }
      }
    }
    const shared = new Map<string, number[]>();
    for (let r = 1; r < rows; r++) {
      for (let i = 0; i < NU; i++) {
        const q = (r * NU + i) * 3, o = q + jb * NU * 3;
        const key = `${Math.round(G[o] * 2e6)},${Math.round(G[o + 1] * 2e6)},${Math.round(G[o + 2] * 2e6)}`;
        const sum = shared.get(key);
        if (sum) { sum[0] += acc[q]; sum[1] += acc[q + 1]; sum[2] += acc[q + 2]; }
        else shared.set(key, [acc[q], acc[q + 1], acc[q + 2]]);
      }
    }
    for (let r = 1; r < rows; r++) {
      for (let i = 0; i < NU; i++) {
        const o = ((jb + r) * NU + i) * 3;
        const n = shared.get(`${Math.round(G[o] * 2e6)},${Math.round(G[o + 1] * 2e6)},${Math.round(G[o + 2] * 2e6)}`)!;
        const l = Math.hypot(n[0], n[1], n[2]);
        if (l > 1e-12) { GN[o] = n[0] / l; GN[o + 1] = n[1] / l; GN[o + 2] = n[2] / l; }
      }
    }
    // The outline of a cut is a polygon: where the fabric leaves one toe for the next a row has a
    // corner, and lit, every corner shows as a facet. A knit under tension has none, so the
    // normals are evened out over the rows (the last skin row keeps its own).
    for (let it = 0; it < 3; it++) {
      acc.fill(0);
      for (let r = 1; r < rows; r++) {
        for (let i = 0; i < NU; i++) {
          const q = (r * NU + i) * 3, o = q + jb * NU * 3;
          const near = [id(jb + r, i - 1), id(jb + r, i + 1), id(jb + r - 1, i)];
          if (r + 1 < rows) near.push(id(jb + r + 1, i));
          let x = 2 * GN[o], y = 2 * GN[o + 1], z = 2 * GN[o + 2];
          for (const v of near) { x += GN[v * 3]; y += GN[v * 3 + 1]; z += GN[v * 3 + 2]; }
          acc[q] = x; acc[q + 1] = y; acc[q + 2] = z;
        }
      }
      shared.clear();
      for (let r = 1; r < rows; r++) {
        for (let i = 0; i < NU; i++) {
          const q = (r * NU + i) * 3, o = q + jb * NU * 3;
          const key = `${Math.round(G[o] * 2e6)},${Math.round(G[o + 1] * 2e6)},${Math.round(G[o + 2] * 2e6)}`;
          const sum = shared.get(key);
          if (sum) { sum[0] += acc[q]; sum[1] += acc[q + 1]; sum[2] += acc[q + 2]; }
          else shared.set(key, [acc[q], acc[q + 1], acc[q + 2]]);
        }
      }
      for (let r = 1; r < rows; r++) {
        for (let i = 0; i < NU; i++) {
          const o = ((jb + r) * NU + i) * 3;
          const n = shared.get(`${Math.round(G[o] * 2e6)},${Math.round(G[o + 1] * 2e6)},${Math.round(G[o + 2] * 2e6)}`)!;
          const l = Math.hypot(n[0], n[1], n[2]);
          if (l > 1e-12) { GN[o] = n[0] / l; GN[o + 1] = n[1] / l; GN[o + 2] = n[2] / l; }
        }
      }
    }
    // The new rows cut corners the skin's own vertices do not, so they stand off by a hair more.
    for (let r = 1; r < rows; r++) {
      const lift = SLACK * Math.min(1, r / 3);
      for (let i = 0; i < NU; i++) {
        const o = ((jb + r) * NU + i) * 3;
        G[o] += GN[o] * lift; G[o + 1] += GN[o + 1] * lift; G[o + 2] += GN[o + 2] * lift;
      }
    }
    // the other leg is the mirror image
    for (let o = J_WEB * NU * 3, end = NR * NU * 3; o < end; o += 3) {
      const q = o + NR * NU * 3;
      G[q] = -G[o]; G[q + 1] = G[o + 1]; G[q + 2] = G[o + 2];
      GN[q] = -GN[o]; GN[q + 1] = GN[o + 1]; GN[q + 2] = GN[o + 2];
    }
  }

  private buildWeights() {
    const { rest, wIdx, wVal } = this;
    const ss = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const yC = rest[this.vid(0, 0, this.jCrotch) * 3 + 1];
    for (let v = 0; v < this.n; v++) {
      const x = rest[v * 3], y = rest[v * 3 + 1];
      const j = this.rowOf[v];
      const ax = Math.abs(x);
      const yHi = yC + 0.004 + (DIM.HIP[1] + 0.085 - yC) * ss(0.0, 0.15, ax);
      const yLo = yHi - 0.115;
      let th = j > NH + 1 ? 1 : 1 - ss(yLo, yHi, y);
      const center = ax < 1e-6;
      const tKnee = j > NH + 1 ? 1 : 1 - ss(DIM.KNEE[1] - 0.06, DIM.KNEE[1] + 0.06, y);
      const wFoot = ss(J_FAN - 7, J_FAN + Math.round(NF * 0.6), j);
      const pel = 1 - th;
      const thigh = th * (1 - tKnee);
      const shin = th * tKnee * (1 - wFoot);
      const foot = th * tKnee * wFoot;
      const o = v * 4;
      if (center) {
        // centre-line vertices are shared by both legs
        wIdx[o] = B.PELVIS; wVal[o] = pel;
        wIdx[o + 1] = B.THIGH_L; wVal[o + 1] = thigh / 2;
        wIdx[o + 2] = B.THIGH_R; wVal[o + 2] = thigh / 2;
        wIdx[o + 3] = 0; wVal[o + 3] = 0;
      } else {
        const sb = (x > 0 ? 0 : 1) * 3;
        wIdx[o] = B.PELVIS; wVal[o] = pel;
        wIdx[o + 1] = 1 + sb; wVal[o + 1] = thigh;
        wIdx[o + 2] = 2 + sb; wVal[o + 2] = shin;
        wIdx[o + 3] = 3 + sb; wVal[o + 3] = foot;
      }
    }
  }

  private buildTopology() {
    const W = NU + 1;
    let k = 0;
    const G = this.gRest, along = new Float64Array(W);
    for (let s = 0; s < 2; s++) {
      for (let j = 0; j < NR; j++) {
        for (let i = 1; i <= NU; i++) {
          const a = this.vid(s, i - 1, j) * 3, b = this.vid(s, i, j) * 3;
          along[i] = along[i - 1] + Math.hypot(G[b] - G[a], G[b + 1] - G[a + 1], G[b + 2] - G[a + 2]);
        }
        for (let i = 0; i <= NU; i++) {
          const r = (s * NR + j) * W + i, v = this.vid(s, i, j);
          this.rMap[r] = v;
          this.rUV[r * 2] = i / NU;
          this.rUV[r * 2 + 1] = j / (NR - 1);
          this.rSide[r] = s;
          this.rLay[r * 2] = along[NU] > 1e-9 ? along[i] / along[NU] : i / NU;
          this.rLay[r * 2 + 1] = j >= J_WEB - 1 ? Math.max(0, sdfSide(Math.abs(G[v * 3]), G[v * 3 + 1], G[v * 3 + 2])) : 0;
        }
      }
      for (let j = 0; j < NR - 1; j++) {
        for (let i = 0; i < NU; i++) {
          const a = (s * NR + j) * W + i, b = a + 1, c = a + W, d = c + 1;
          const idx = this.indices;
          // split every quad along its shorter diagonal
          const R = this.rest, va = this.rMap[a] * 3, vb = this.rMap[b] * 3, vc = this.rMap[c] * 3, vd = this.rMap[d] * 3;
          const ad = Math.hypot(R[va] - R[vd], R[va + 1] - R[vd + 1], R[va + 2] - R[vd + 2]);
          const bc = Math.hypot(R[vb] - R[vc], R[vb + 1] - R[vc + 1], R[vb + 2] - R[vc + 2]);
          const flip = ad < bc * 0.92;
          const quad = (out: Uint32Array, o: number, fl: boolean) => {
            if (s === 0) {
              if (fl) { out[o] = a; out[o + 1] = c; out[o + 2] = d; out[o + 3] = a; out[o + 4] = d; out[o + 5] = b; }
              else { out[o] = a; out[o + 1] = c; out[o + 2] = b; out[o + 3] = b; out[o + 4] = c; out[o + 5] = d; }
            } else if (fl) { out[o] = a; out[o + 1] = b; out[o + 2] = d; out[o + 3] = a; out[o + 4] = d; out[o + 5] = c; }
            else { out[o] = a; out[o + 1] = b; out[o + 2] = c; out[o + 3] = b; out[o + 4] = d; out[o + 5] = c; }
          };
          if (this.hidden[j * NU + i]) idx.fill(a, k, k + 6);
          else quad(idx, k, flip);
          if (j >= J_WEB - 1) {
            const Q = this.gRest;
            const gad = Math.hypot(Q[va] - Q[vd], Q[va + 1] - Q[vd + 1], Q[va + 2] - Q[vd + 2]);
            const gbc = Math.hypot(Q[vb] - Q[vc], Q[vb + 1] - Q[vc + 1], Q[vb + 2] - Q[vc + 2]);
            quad(this.gIndices, k, gad < gbc * 0.92);
          } else quad(this.gIndices, k, flip);
          k += 6;
          const cc = this.cellId(s, i, j) * 4;
          this.cellCorner[cc] = this.vid(s, i, j);
          this.cellCorner[cc + 1] = this.vid(s, i + 1, j);
          this.cellCorner[cc + 2] = this.vid(s, i, j + 1);
          this.cellCorner[cc + 3] = this.vid(s, i + 1, j + 1);
        }
      }
    }
    const idx = this.indices;
    // the walls where toes part (see generate), in the places of cells that are not drawn
    for (let s = 0; s < 2; s++) {
      for (let w = 0; w < this.walls.length; w += 6) {
        const cell = this.walls[w], o = ((s * (NR - 1) + Math.floor(cell / NU)) * NU + (cell % NU)) * 6 + this.walls[w + 1] * 3;
        const [a, b, c] = [0, 1, 2].map((q) => this.walls[w + 2 + q]);
        const r = [a, b, c].map((v) => (s * NR + Math.floor(v / NU)) * W + (v % NU));
        // which way round: on the +X leg so that it faces the way given, on the other leg the other way round
        const R = this.rest;
        const nx = (R[b * 3 + 1] - R[a * 3 + 1]) * (R[c * 3 + 2] - R[a * 3 + 2]) - (R[b * 3 + 2] - R[a * 3 + 2]) * (R[c * 3 + 1] - R[a * 3 + 1]);
        const flip = (nx * this.walls[w + 5] < 0) !== (s === 1);
        idx[o] = r[0]; idx[o + 1] = flip ? r[2] : r[1]; idx[o + 2] = flip ? r[1] : r[2];
      }
    }
    // gusset: closes the gap between the last open row and the first closed rings
    const jg = this.jCrotch - 1;
    const fc = jg * W, bcR = jg * W + NU;
    const inL = (jg + 1) * W, inR = (NR + jg + 1) * W;
    idx[k++] = fc; idx[k++] = bcR; idx[k++] = inL;
    idx[k++] = fc; idx[k++] = inR; idx[k++] = bcR;
    this.gIndices.set(idx.subarray(k - 6, k), k - 6);
  }

  /** index-buffer offset of a cell's two triangles */
  cellIndexOffset(cell: number): number {
    return cell * 6;
  }

  /** CPU dual-quaternion skinning (blended with linear for softer joints) */
  skin(skel: Skeleton) {
    this.prevPos.set(this.pos);
    this.gPrev.set(this.gPos);
    const { rest, restN, pos, nrm, wIdx, wVal } = this;
    const dq = SKIN_DQ;
    for (let b = 0; b < NBONES; b++) {
      const qx = skel.q[b * 4], qy = skel.q[b * 4 + 1], qz = skel.q[b * 4 + 2], qw = skel.q[b * 4 + 3];
      const R = skel.R, o9 = b * 9;
      const rx = skel.restO[b * 3], ry = skel.restO[b * 3 + 1], rz = skel.restO[b * 3 + 2];
      const tx = skel.o[b * 3] - (R[o9] * rx + R[o9 + 1] * ry + R[o9 + 2] * rz);
      const ty = skel.o[b * 3 + 1] - (R[o9 + 3] * rx + R[o9 + 4] * ry + R[o9 + 5] * rz);
      const tz = skel.o[b * 3 + 2] - (R[o9 + 6] * rx + R[o9 + 7] * ry + R[o9 + 8] * rz);
      const o = b * 8;
      dq[o] = qx; dq[o + 1] = qy; dq[o + 2] = qz; dq[o + 3] = qw;
      dq[o + 4] = 0.5 * (tx * qw + ty * qz - tz * qy);
      dq[o + 5] = 0.5 * (-tx * qz + ty * qw + tz * qx);
      dq[o + 6] = 0.5 * (tx * qy - ty * qx + tz * qw);
      dq[o + 7] = 0.5 * (-tx * qx - ty * qy - tz * qz);
      SKIN_T[b * 3] = tx; SKIN_T[b * 3 + 1] = ty; SKIN_T[b * 3 + 2] = tz;
    }
    // Most of the skin hangs on one bone alone (all but what lies round a joint): it is turned
    // and moved with that bone as it is, which is a third of the work of blending four.
    if (this.solo.length !== this.n) {
      this.solo = new Int8Array(this.n);
      for (let v = 0; v < this.n; v++) {
        let bone = -1, many = false;
        for (let k = 0; k < 4; k++) {
          if (!(wVal[v * 4 + k] > 0)) continue;
          if (bone >= 0) many = true;
          bone = wIdx[v * 4 + k];
        }
        this.solo[v] = many ? -1 : bone;
      }
    }
    const solo = this.solo, R = skel.R, T = SKIN_T;
    for (let v = 0; v < this.n; v++) {
      const o4 = v * 4, o3 = v * 3;
      const one = solo[v];
      if (one >= 0) {
        const o9 = one * 9, t3 = one * 3;
        const px = rest[o3], py = rest[o3 + 1], pz = rest[o3 + 2], nx = restN[o3], ny = restN[o3 + 1], nz = restN[o3 + 2];
        pos[o3] = R[o9] * px + R[o9 + 1] * py + R[o9 + 2] * pz + T[t3];
        pos[o3 + 1] = R[o9 + 3] * px + R[o9 + 4] * py + R[o9 + 5] * pz + T[t3 + 1];
        pos[o3 + 2] = R[o9 + 6] * px + R[o9 + 7] * py + R[o9 + 8] * pz + T[t3 + 2];
        nrm[o3] = R[o9] * nx + R[o9 + 1] * ny + R[o9 + 2] * nz;
        nrm[o3 + 1] = R[o9 + 3] * nx + R[o9 + 4] * ny + R[o9 + 5] * nz;
        nrm[o3 + 2] = R[o9 + 6] * nx + R[o9 + 7] * ny + R[o9 + 8] * nz;
        continue;
      }
      let r0 = 0, r1 = 0, r2 = 0, r3 = 0, d0 = 0, d1 = 0, d2 = 0, d3 = 0;
      let fx = 0, fy = 0, fz = 0, fw = 0, first = true;
      for (let k = 0; k < 4; k++) {
        let w = wVal[o4 + k];
        if (w <= 0) continue;
        const o = wIdx[o4 + k] * 8;
        if (first) { fx = dq[o]; fy = dq[o + 1]; fz = dq[o + 2]; fw = dq[o + 3]; first = false; }
        else if (fx * dq[o] + fy * dq[o + 1] + fz * dq[o + 2] + fw * dq[o + 3] < 0) w = -w;
        r0 += w * dq[o]; r1 += w * dq[o + 1]; r2 += w * dq[o + 2]; r3 += w * dq[o + 3];
        d0 += w * dq[o + 4]; d1 += w * dq[o + 5]; d2 += w * dq[o + 6]; d3 += w * dq[o + 7];
      }
      const il = 1 / Math.sqrt(r0 * r0 + r1 * r1 + r2 * r2 + r3 * r3);
      r0 *= il; r1 *= il; r2 *= il; r3 *= il; d0 *= il; d1 *= il; d2 *= il; d3 *= il;
      const tx = 2 * (-d3 * r0 + d0 * r3 - d1 * r2 + d2 * r1);
      const ty = 2 * (-d3 * r1 + d0 * r2 + d1 * r3 - d2 * r0);
      const tz = 2 * (-d3 * r2 - d0 * r1 + d1 * r0 + d2 * r3);
      let px = rest[o3], py = rest[o3 + 1], pz = rest[o3 + 2];
      let ax = r1 * pz - r2 * py + r3 * px, ay = r2 * px - r0 * pz + r3 * py, az = r0 * py - r1 * px + r3 * pz;
      pos[o3] = px + 2 * (r1 * az - r2 * ay) + tx;
      pos[o3 + 1] = py + 2 * (r2 * ax - r0 * az) + ty;
      pos[o3 + 2] = pz + 2 * (r0 * ay - r1 * ax) + tz;
      px = restN[o3]; py = restN[o3 + 1]; pz = restN[o3 + 2];
      ax = r1 * pz - r2 * py + r3 * px; ay = r2 * px - r0 * pz + r3 * py; az = r0 * py - r1 * px + r3 * pz;
      nrm[o3] = px + 2 * (r1 * az - r2 * ay);
      nrm[o3 + 1] = py + 2 * (r2 * ax - r0 * az);
      nrm[o3 + 2] = pz + 2 * (r0 * ay - r1 * ax);
    }
    for (let s = 0; s < 2; s++) if (Math.abs(skel.toes[s]) > 1e-5) this.bendToes(skel, s, skel.toes[s], this.toeSkin[s], pos, nrm);
    if (this.flesh) this.flesh.shape(skel, pos, nrm, this.dt);
    // the garment surface: the toe rows are carried rigidly by the foot
    const { gRest, gRestN, gPos, gNrm } = this;
    gPos.set(pos);
    gNrm.set(nrm);
    for (let s = 0; s < 2; s++) {
      const b = 3 + s * 3, R = skel.R, o9 = b * 9;
      const ox = skel.o[b * 3], oy = skel.o[b * 3 + 1], oz = skel.o[b * 3 + 2];
      const rx = skel.restO[b * 3], ry = skel.restO[b * 3 + 1], rz = skel.restO[b * 3 + 2];
      for (let o = (s * NR + J_WEB) * NU * 3, end = (s + 1) * NR * NU * 3; o < end; o += 3) {
        const x = gRest[o] - rx, y = gRest[o + 1] - ry, z = gRest[o + 2] - rz;
        gPos[o] = ox + R[o9] * x + R[o9 + 1] * y + R[o9 + 2] * z;
        gPos[o + 1] = oy + R[o9 + 3] * x + R[o9 + 4] * y + R[o9 + 5] * z;
        gPos[o + 2] = oz + R[o9 + 6] * x + R[o9 + 7] * y + R[o9 + 8] * z;
        const nx = gRestN[o], ny = gRestN[o + 1], nz = gRestN[o + 2];
        gNrm[o] = R[o9] * nx + R[o9 + 1] * ny + R[o9 + 2] * nz;
        gNrm[o + 1] = R[o9 + 3] * nx + R[o9 + 4] * ny + R[o9 + 5] * nz;
        gNrm[o + 2] = R[o9 + 6] * nx + R[o9 + 7] * ny + R[o9 + 8] * nz;
      }
      if (Math.abs(skel.toes[s]) > 1e-5) this.bendToes(skel, s, skel.toes[s], this.toeWeb[s], gPos, gNrm);
    }
  }

  /** dominant bone of a vertex */
  boneOf(v: number): number {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) if (this.wVal[v * 4 + k] > bw) { bw = this.wVal[v * 4 + k]; best = this.wIdx[v * 4 + k]; }
    return best;
  }
}

const SKIN_DQ = new Float64Array(NBONES * 8);
/** and where each bone has taken what was at the origin at rest (the bones as skin() found them) */
const SKIN_T = new Float64Array(NBONES * 3);

/** rest-pose body outline at height y, sampled radially from the spine axis */
export function bodyRing(y: number, n: number, offset: number): Float32Array {
  const out = new Float32Array(n * 3);
  const cz = -0.012;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const dx = Math.sin(a), dz = Math.cos(a);
    let lo = 0, hi = 0.4;
    // bisect outward from the axis (the torso is star-shaped around it)
    let t = 0, d = sdfRest(0, y, cz, 3);
    for (let it = 0; it < 200 && d < 0; it++) {
      lo = t;
      t += Math.max(-d * 0.7, 0.001);
      d = sdfRest(dx * t, y, cz + dz * t, 3);
    }
    hi = t;
    for (let k = 0; k < 14; k++) {
      const m = (lo + hi) / 2;
      if (sdfRest(dx * m, y, cz + dz * m, 3) < 0) lo = m; else hi = m;
    }
    const r = (lo + hi) / 2 + offset;
    out[i * 3] = dx * r; out[i * 3 + 1] = y; out[i * 3 + 2] = cz + dz * r;
  }
  return out;
}
