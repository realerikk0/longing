import { bodyRing } from '../body/bodyMesh';
import type { BodyCollider } from '../body/sdf';
import type { Skeleton } from '../body/skeleton';

/** columns / rows of skirt particles */
export const SU = 168;
export const SV = 30;
const LEN = 0.265;
export const Y_WAIST = 0.972;
const FLARE = 1.0;
const SUB = 8;
const MARGIN = 0.0065;
const MAX_CAND = 48;

export interface SkirtSnapshot {
  n: number;
  pos: Float32Array; vel: Float32Array; invM: Float32Array; uv: Float32Array; ang: Float32Array;
  tear: Float32Array; weak: Uint8Array; rowP: Uint8Array; vc: Int32Array; nInc: Uint8Array;
  cc: Int32Array; alive: Uint8Array;
}

/**
 * Woven circle skirt. XPBD on a quad grid where every cell owns its corner
 * ids, so tearing is a vertex split that just re-points some cells at a
 * duplicate particle; all constraints are derived from the cell corners.
 */
export class Skirt {
  readonly cap = SU * SV + 9000;
  n = SU * SV;
  pos = new Float32Array(this.cap * 3);
  prev = new Float32Array(this.cap * 3);
  vel = new Float32Array(this.cap * 3);
  nrm = new Float32Array(this.cap * 3);
  invM = new Float32Array(this.cap);
  uv = new Float32Array(this.cap * 2);
  ang = new Float32Array(this.cap * 2);
  tear = new Float32Array(this.cap);
  fade = new Float32Array(this.cap).fill(1);
  weak = new Uint8Array(this.cap);
  rowP = new Uint8Array(this.cap);
  vc = new Int32Array(this.cap * 4).fill(-1);
  nInc = new Uint8Array(this.cap);
  private slack = new Float32Array(this.cap);
  private plane = new Float32Array(this.cap * 4);
  private planeBone = new Int8Array(this.cap).fill(-1);

  readonly nCells = SU * (SV - 1);
  cc = new Int32Array(this.nCells * 4);
  alive = new Uint8Array(this.nCells).fill(1);
  private detachT = new Float32Array(this.nCells);
  private detached = new Uint8Array(this.nCells);
  private restH = new Float32Array(SV);
  private restV = LEN / (SV - 1);
  private restD = new Float32Array(SV - 1);

  index = new Uint32Array(this.nCells * 6);
  indexCount = 0;
  indexDirty = true;
  attrDirty = true;
  private topoDirty = false;

  // tuning
  shearC = 0.9;
  bendC = 5;
  /** tear resistance multiplier (UI) */
  strength = 1;

  // grab
  private grabIds: number[] = [];
  private grabOff: number[] = [];
  private grabW: number[] = [];
  private grabTarget = [0, 0, 0];

  // tear candidates of the current substep
  private candA = new Int32Array(MAX_CAND);
  private candB = new Int32Array(MAX_CAND);
  private candS = new Float32Array(MAX_CAND);
  private nCand = 0;

  // events for audio / undo
  evSplits = 0;
  evSpeed = 0;
  evStrain = 0;
  evPanX = 0;
  private snap0!: SkirtSnapshot;

  constructor() {
    const ring = bodyRing(Y_WAIST, SU, 0.0075);
    let C0 = 0;
    for (let i = 0; i < SU; i++) {
      const j = (i + 1) % SU;
      C0 += Math.hypot(ring[j * 3] - ring[i * 3], ring[j * 3 + 2] - ring[i * 3 + 2]);
    }
    for (let r = 0; r < SV; r++) this.restH[r] = (C0 + 2 * Math.PI * FLARE * r * this.restV) / SU;
    for (let r = 0; r < SV - 1; r++) this.restD[r] = Math.sqrt(this.restV * this.restV + this.restH[r] * this.restH[r + 1]);

    const cz = -0.012;
    const F = 0.72; // initial cone half-angle from vertical (rad)
    const folds = 14;
    for (let r = 0; r < SV; r++) {
      const s = r * this.restV;
      const cNow = C0 + 2 * Math.PI * s * Math.sin(F);
      const ratio = (this.restH[r] * SU) / cNow;
      const Rm = cNow / (2 * Math.PI);
      const amp = (Rm / folds) * Math.sqrt(2 * Math.max(0, ratio * ratio - 1));
      for (let i = 0; i < SU; i++) {
        const p = r * SU + i;
        const x0 = ring[i * 3], z0 = ring[i * 3 + 2] - cz;
        const R0 = Math.hypot(x0, z0);
        const a = (i / SU) * Math.PI * 2;
        const R = R0 + s * Math.sin(F) + amp * Math.cos(folds * a + 0.7);
        this.pos[p * 3] = (x0 / R0) * R;
        this.pos[p * 3 + 1] = Y_WAIST - s * Math.cos(F);
        this.pos[p * 3 + 2] = cz + (z0 / R0) * R;
        this.invM[p] = r === 0 ? 0 : 1;
        this.rowP[p] = r;
        this.uv[p * 2] = i / SU;
        this.uv[p * 2 + 1] = r / (SV - 1);
        this.ang[p * 2] = Math.cos(a);
        this.ang[p * 2 + 1] = Math.sin(a);
      }
    }
    this.prev.set(this.pos);
    for (let r = 0; r < SV - 1; r++) {
      for (let i = 0; i < SU; i++) {
        const c = r * SU + i, i1 = (i + 1) % SU;
        const ids = [r * SU + i, r * SU + i1, (r + 1) * SU + i, (r + 1) * SU + i1];
        for (let k = 0; k < 4; k++) {
          this.cc[c * 4 + k] = ids[k];
          this.addInc(ids[k], c);
        }
      }
    }
    this.slack.fill(0);
    this.updateNormals();
    this.rebuildIndex();
  }

  private addInc(p: number, c: number) {
    for (let k = 0; k < 4; k++) if (this.vc[p * 4 + k] < 0) { this.vc[p * 4 + k] = c; this.nInc[p]++; return; }
  }
  private removeInc(p: number, c: number) {
    for (let k = 0; k < 4; k++) if (this.vc[p * 4 + k] === c) { this.vc[p * 4 + k] = -1; this.nInc[p]--; return; }
  }

  /** let the cloth come to rest before the first frame */
  settle(col: BodyCollider, skel: Skeleton, steps = 100) {
    for (let i = 0; i < steps; i++) this.step(1 / 60, col, skel, 0);
    this.evSplits = 0;
    this.snap0 = this.snapshot();
  }

  // ------------------------------------------------------------ simulation
  step(dt: number, col: BodyCollider, skel: Skeleton, maxBodyMove: number) {
    const h = dt / SUB;
    this.updateNormals();
    this.evStrain = 0;
    for (let s = 0; s < SUB; s++) {
      this.integrate(h);
      this.applyGrab();
      this.nCand = 0;
      this.solve();
      this.collide(col, skel, maxBodyMove / SUB, (s & 1) === 0);
      const { pos, prev, vel, invM, n } = this;
      const ih = 1 / h;
      for (let p = 0; p < n; p++) {
        if (invM[p] === 0) continue;
        const o = p * 3;
        vel[o] = (pos[o] - prev[o]) * ih;
        vel[o + 1] = (pos[o + 1] - prev[o + 1]) * ih;
        vel[o + 2] = (pos[o + 2] - prev[o + 2]) * ih;
      }
      if (this.nCand > 0 && s % 3 === 0) this.applyTears();
    }
    this.updateDetached(dt);
    // hem speed for the rustle sound
    let sp = 0, cnt = 0;
    for (let p = (SV - 6) * SU; p < SU * SV; p += 5) {
      sp += Math.hypot(this.vel[p * 3], this.vel[p * 3 + 1], this.vel[p * 3 + 2]);
      cnt++;
    }
    this.evSpeed = sp / cnt;
    this.attrDirty = true;
  }

  private integrate(h: number) {
    const { pos, prev, vel, invM, nrm, nInc, n } = this;
    const gh = -9.81 * h;
    const fN = Math.min(1, 7.0 * h), fT = 1 - 0.5 * h;
    for (let p = 0; p < n; p++) {
      if (invM[p] === 0 || nInc[p] === 0) continue;
      const o = p * 3;
      let vx = vel[o], vy = vel[o + 1] + gh, vz = vel[o + 2];
      const nx = nrm[o], ny = nrm[o + 1], nz = nrm[o + 2];
      const vn = (vx * nx + vy * ny + vz * nz) * fN;
      vx = (vx - nx * vn) * fT; vy = (vy - ny * vn) * fT; vz = (vz - nz * vn) * fT;
      prev[o] = pos[o]; prev[o + 1] = pos[o + 1]; prev[o + 2] = pos[o + 2];
      pos[o] += vx * h; pos[o + 1] += vy * h; pos[o + 2] += vz * h;
    }
  }

  private applyGrab() {
    const { pos } = this;
    for (let k = 0; k < this.grabIds.length; k++) {
      const p = this.grabIds[k] * 3;
      const f = 0.12 + 0.5 * this.grabW[k];
      pos[p] += (this.grabTarget[0] + this.grabOff[k * 3] - pos[p]) * f;
      pos[p + 1] += (this.grabTarget[1] + this.grabOff[k * 3 + 1] - pos[p + 1]) * f;
      pos[p + 2] += (this.grabTarget[2] + this.grabOff[k * 3 + 2] - pos[p + 2]) * f;
    }
  }

  /** rigid-ish distance constraint that also records tear candidates */
  private edge(a: number, b: number, rest: number, hem: boolean) {
    const { pos, invM } = this;
    const wa = invM[a], wb = invM[b], w = wa + wb;
    if (w === 0) return;
    const ao = a * 3, bo = b * 3;
    const dx = pos[ao] - pos[bo], dy = pos[ao + 1] - pos[bo + 1], dz = pos[ao + 2] - pos[bo + 2];
    const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (L < 1e-9) return;
    const ratio = L / rest;
    if (ratio > 1.1) {
      if (ratio > this.evStrain) this.evStrain = ratio;
      if (ratio > 1.3 && this.grabIds.length > 0 && this.nCand < MAX_CAND) {
        const ra = this.rowP[a], rb = this.rowP[b];
        // a tear grows from a free edge or an existing crack tip far more easily than it starts
        const sa = this.splittable(a, b), sb = this.splittable(b, a);
        const fa = sa && (this.weak[a] === 1 || this.nInc[a] < 4);
        const fb = sb && (this.weak[b] === 1 || this.nInc[b] < 4);
        if (sa || sb) {
          let thr = fa || fb ? 1.36 : 2.5;
          if (hem) thr *= 1.3;
          if (ra <= 1 || rb <= 1) thr *= 2.0; // reinforced waist seam
          thr = 1 + (thr - 1) * this.strength;
          if (ratio > thr) {
            const k = this.nCand++;
            if (fa || (!fb && sa)) { this.candA[k] = a; this.candB[k] = b; } else { this.candA[k] = b; this.candB[k] = a; }
            this.candS[k] = ratio / thr;
          }
        }
      }
    }
    const corr = (L - rest) / (L * w);
    pos[ao] -= dx * corr * wa; pos[ao + 1] -= dy * corr * wa; pos[ao + 2] -= dz * corr * wa;
    pos[bo] += dx * corr * wb; pos[bo + 1] += dy * corr * wb; pos[bo + 2] += dz * corr * wb;
  }

  private soft(a: number, b: number, rest: number, compliance: number) {
    const { pos, invM } = this;
    const wa = invM[a], wb = invM[b], w = wa + wb;
    if (w === 0) return;
    const ao = a * 3, bo = b * 3;
    const dx = pos[ao] - pos[bo], dy = pos[ao + 1] - pos[bo + 1], dz = pos[ao + 2] - pos[bo + 2];
    const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (L < 1e-9) return;
    const corr = (L - rest) / (L * (w + compliance));
    pos[ao] -= dx * corr * wa; pos[ao + 1] -= dy * corr * wa; pos[ao + 2] -= dz * corr * wa;
    pos[bo] += dx * corr * wb; pos[bo + 1] += dy * corr * wb; pos[bo + 2] += dz * corr * wb;
  }

  private solve() {
    const { cc, alive, restH, restV, restD, nCells } = this;
    const lastRow = SV - 2;
    for (let c = 0; c < nCells; c++) {
      if (!alive[c]) continue;
      const c4 = c * 4;
      const a = cc[c4], b = cc[c4 + 1], d = cc[c4 + 2], e = cc[c4 + 3];
      const r = (c / SU) | 0, i = c - r * SU;
      this.edge(a, b, restH[r], false);
      this.edge(a, d, restV, false);
      const cb = c + SU;
      const sharedBelow = r < lastRow && alive[cb] && cc[cb * 4] === d && cc[cb * 4 + 1] === e;
      if (!sharedBelow) this.edge(d, e, restH[r + 1], r === lastRow);
      const cr = r * SU + ((i + 1) % SU);
      const sharedRight = alive[cr] && cc[cr * 4] === b && cc[cr * 4 + 2] === e;
      if (!sharedRight) this.edge(b, e, restV, false);
      this.soft(a, e, restD[r], this.shearC);
      this.soft(b, d, restD[r], this.shearC);
      // bending across neighbouring cells that are still joined
      if (sharedRight) {
        this.soft(a, cc[cr * 4 + 1], 2 * restH[r], this.bendC);
        if (r === lastRow) this.soft(d, cc[cr * 4 + 3], 2 * restH[r + 1], this.bendC);
      }
      if (sharedBelow) this.soft(a, cc[cb * 4 + 2], 2 * restV, this.bendC);
    }
  }

  private collide(col: BodyCollider, skel: Skeleton, bodyMove: number, full: boolean) {
    const { pos, prev, invM, nInc, slack, plane, planeBone, n } = this;
    for (let p = 0; p < n; p++) {
      if (invM[p] === 0 || nInc[p] === 0) continue;
      const o = p * 3;
      let x = pos[o], y = pos[o + 1], z = pos[o + 2];
      if (y < 0.004) {
        pos[o + 1] = y = 0.004;
        pos[o] = x = prev[o] + (x - prev[o]) * 0.2;
        pos[o + 2] = z = prev[o + 2] + (z - prev[o + 2]) * 0.2;
      }
      const mx = x - prev[o], my = y - prev[o + 1], mz = z - prev[o + 2];
      slack[p] -= Math.sqrt(mx * mx + my * my + mz * mz) + bodyMove;
      let gx: number, gy: number, gz: number, push: number, bone: number;
      const p4 = p * 4;
      if (full) {
        planeBone[p] = -1;
        if (slack[p] > 0.002) continue;
        const d = col.sdf(x, y, z);
        slack[p] = d - MARGIN;
        if (d >= MARGIN) continue;
        bone = col.lastBone;
        col.gradient(d);
        gx = col.gx; gy = col.gy; gz = col.gz;
        push = MARGIN - d;
        x += gx * push; y += gy * push; z += gz * push;
        plane[p4] = gx; plane[p4 + 1] = gy; plane[p4 + 2] = gz;
        plane[p4 + 3] = gx * x + gy * y + gz * z;
        planeBone[p] = bone;
      } else {
        // reuse the contact plane found on the previous substep
        bone = planeBone[p];
        if (bone < 0) continue;
        gx = plane[p4]; gy = plane[p4 + 1]; gz = plane[p4 + 2];
        push = plane[p4 + 3] - (gx * x + gy * y + gz * z);
        if (push <= 0) continue;
        x += gx * push; y += gy * push; z += gz * push;
      }
      // friction against the moving body
      const b3 = bone * 3, b9 = bone * 9;
      const R = skel.R, Rp = skel.prevR, O = skel.o, Op = skel.prevO;
      const dx = x - O[b3], dy = y - O[b3 + 1], dz = z - O[b3 + 2];
      const lx = R[b9] * dx + R[b9 + 3] * dy + R[b9 + 6] * dz;
      const ly = R[b9 + 1] * dx + R[b9 + 4] * dy + R[b9 + 7] * dz;
      const lz = R[b9 + 2] * dx + R[b9 + 5] * dy + R[b9 + 8] * dz;
      const bx = (x - (Rp[b9] * lx + Rp[b9 + 1] * ly + Rp[b9 + 2] * lz + Op[b3])) / SUB;
      const by = (y - (Rp[b9 + 3] * lx + Rp[b9 + 4] * ly + Rp[b9 + 5] * lz + Op[b3 + 1])) / SUB;
      const bz = (z - (Rp[b9 + 6] * lx + Rp[b9 + 7] * ly + Rp[b9 + 8] * lz + Op[b3 + 2])) / SUB;
      let rx = x - prev[o] - bx, ry = y - prev[o + 1] - by, rz = z - prev[o + 2] - bz;
      const rn = rx * gx + ry * gy + rz * gz;
      rx -= gx * rn; ry -= gy * rn; rz -= gz * rn;
      const tl = Math.sqrt(rx * rx + ry * ry + rz * rz);
      if (tl > 1e-9) {
        const f = tl < 0.6 * push ? 1 : Math.min(1, (0.45 * push) / tl);
        x -= rx * f; y -= ry * f; z -= rz * f;
      }
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    }
  }

  // --------------------------------------------------------------- tearing
  private applyTears() {
    let best = -1, bs = 0;
    for (let k = 0; k < this.nCand; k++) if (this.candS[k] > bs) { bs = this.candS[k]; best = k; }
    if (best < 0) return;
    const a = this.candA[best], b = this.candB[best];
    if (!this.split(a, b)) this.split(b, a);
  }

  /** true when the cells around `a` can be divided into those touching `b` and the rest */
  private splittable(a: number, b: number): boolean {
    if (this.rowP[a] === 0 || this.invM[a] === 0) return false;
    const { vc, cc } = this;
    let plus = 0, minus = 0;
    for (let k = 0; k < 4; k++) {
      const c = vc[a * 4 + k];
      if (c < 0) continue;
      const c4 = c * 4;
      if (cc[c4] === b || cc[c4 + 1] === b || cc[c4 + 2] === b || cc[c4 + 3] === b) plus++;
      else minus++;
    }
    return plus > 0 && minus > 0;
  }

  /** separate the cells around `a` that contain `b` from those that do not */
  private split(a: number, b: number): boolean {
    if (this.rowP[a] === 0 || this.invM[a] === 0 || this.n >= this.cap) return false;
    const { vc, cc } = this;
    const plus: number[] = [], minus: number[] = [];
    for (let k = 0; k < 4; k++) {
      const c = vc[a * 4 + k];
      if (c < 0) continue;
      const c4 = c * 4;
      if (cc[c4] === b || cc[c4 + 1] === b || cc[c4 + 2] === b || cc[c4 + 3] === b) plus.push(c);
      else minus.push(c);
    }
    if (plus.length === 0 || minus.length === 0) return false;
    const a2 = this.n++;
    for (let k = 0; k < 3; k++) {
      this.pos[a2 * 3 + k] = this.pos[a * 3 + k];
      this.prev[a2 * 3 + k] = this.prev[a * 3 + k];
      this.vel[a2 * 3 + k] = this.vel[a * 3 + k];
      this.nrm[a2 * 3 + k] = this.nrm[a * 3 + k];
    }
    this.invM[a2] = this.invM[a];
    this.rowP[a2] = this.rowP[a];
    this.uv[a2 * 2] = this.uv[a * 2]; this.uv[a2 * 2 + 1] = this.uv[a * 2 + 1];
    this.ang[a2 * 2] = this.ang[a * 2]; this.ang[a2 * 2 + 1] = this.ang[a * 2 + 1];
    this.fade[a2] = this.fade[a];
    this.slack[a2] = 0;
    this.planeBone[a2] = -1;
    this.nInc[a2] = 0;
    for (let k = 0; k < 4; k++) vc[a2 * 4 + k] = -1;
    for (const c of plus) {
      for (let k = 0; k < 4; k++) if (cc[c * 4 + k] === a) cc[c * 4 + k] = a2;
      this.removeInc(a, c);
      this.addInc(a2, c);
    }
    this.tear[a] = 1;
    this.tear[a2] = 1;
    this.weak[a] = 1;
    this.weak[a2] = 1;
    // the far ends of the new slit become crack tips
    for (const cp of plus) for (const cm of minus) {
      for (let i = 0; i < 4; i++) {
        const v = cc[cp * 4 + i];
        if (v === a2) continue;
        for (let j = 0; j < 4; j++) if (cc[cm * 4 + j] === v) { this.weak[v] = 1; this.tear[v] = Math.max(this.tear[v], 0.6); }
      }
    }
    this.indexDirty = true;
    this.topoDirty = true;
    this.evSplits++;
    this.evPanX = this.pos[a * 3];
    return true;
  }

  /** find pieces no longer connected to the waistband (or the hand) and let them fall away */
  private updateDetached(dt: number) {
    const { cc, alive, vc, nCells } = this;
    if (this.topoDirty) {
      this.topoDirty = false;
      const seenP = new Uint8Array(this.n);
      const seenC = new Uint8Array(nCells);
      const stack: number[] = [];
      for (let p = 0; p < SU; p++) { seenP[p] = 1; stack.push(p); }
      for (const g of this.grabIds) if (!seenP[g]) { seenP[g] = 1; stack.push(g); }
      while (stack.length) {
        const p = stack.pop()!;
        for (let k = 0; k < 4; k++) {
          const c = vc[p * 4 + k];
          if (c < 0 || seenC[c]) continue;
          seenC[c] = 1;
          for (let q = 0; q < 4; q++) {
            const v = cc[c * 4 + q];
            if (!seenP[v]) { seenP[v] = 1; stack.push(v); }
          }
        }
      }
      for (let c = 0; c < nCells; c++) {
        const det = alive[c] && !seenC[c] ? 1 : 0;
        if (!det) this.detachT[c] = 0;
        this.detached[c] = det;
      }
    }
    let any = false;
    for (let c = 0; c < nCells; c++) {
      if (!this.detached[c]) continue;
      any = true;
      const t = (this.detachT[c] += dt);
      if (t > 3.4) {
        alive[c] = 0;
        this.detached[c] = 0;
        for (let k = 0; k < 4; k++) this.removeInc(cc[c * 4 + k], c);
        this.indexDirty = true;
      } else if (t > 2.4) {
        const f = 1 - (t - 2.4);
        for (let k = 0; k < 4; k++) this.fade[cc[c * 4 + k]] = f;
      }
    }
    if (any) this.attrDirty = true;
  }

  updateNormals() {
    const { pos, nrm, cc, alive, nCells, n } = this;
    nrm.fill(0, 0, n * 3);
    for (let c = 0; c < nCells; c++) {
      if (!alive[c]) continue;
      const a = cc[c * 4] * 3, b = cc[c * 4 + 1] * 3, d = cc[c * 4 + 2] * 3, e = cc[c * 4 + 3] * 3;
      // diagonal cross product = area-weighted quad normal
      const ux = pos[e] - pos[a], uy = pos[e + 1] - pos[a + 1], uz = pos[e + 2] - pos[a + 2];
      const vx = pos[b] - pos[d], vy = pos[b + 1] - pos[d + 1], vz = pos[b + 2] - pos[d + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      nrm[a] += nx; nrm[a + 1] += ny; nrm[a + 2] += nz;
      nrm[b] += nx; nrm[b + 1] += ny; nrm[b + 2] += nz;
      nrm[d] += nx; nrm[d + 1] += ny; nrm[d + 2] += nz;
      nrm[e] += nx; nrm[e + 1] += ny; nrm[e + 2] += nz;
    }
    for (let p = 0; p < n; p++) {
      const o = p * 3;
      const l = Math.hypot(nrm[o], nrm[o + 1], nrm[o + 2]) || 1;
      nrm[o] /= l; nrm[o + 1] /= l; nrm[o + 2] /= l;
    }
  }

  rebuildIndex() {
    const { cc, alive, index, nCells } = this;
    let k = 0;
    for (let c = 0; c < nCells; c++) {
      if (!alive[c]) continue;
      const a = cc[c * 4], b = cc[c * 4 + 1], d = cc[c * 4 + 2], e = cc[c * 4 + 3];
      index[k++] = a; index[k++] = d; index[k++] = b;
      index[k++] = b; index[k++] = d; index[k++] = e;
    }
    this.indexCount = k;
    this.indexDirty = false;
  }

  // ------------------------------------------------------------------ grab
  grab(point: number[]): boolean {
    this.grabIds = [];
    this.grabOff = [];
    this.grabW = [];
    const R = 0.034;
    for (let p = SU; p < this.n; p++) {
      if (this.nInc[p] === 0 || this.invM[p] === 0) continue;
      const dx = this.pos[p * 3] - point[0], dy = this.pos[p * 3 + 1] - point[1], dz = this.pos[p * 3 + 2] - point[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < R) {
        this.grabIds.push(p);
        this.grabOff.push(dx, dy, dz);
        this.grabW.push(1 - d / R);
      }
    }
    this.grabTarget = [point[0], point[1], point[2]];
    this.topoDirty = true;
    return this.grabIds.length > 0;
  }

  moveGrab(target: number[]) {
    this.grabTarget = [target[0], target[1], target[2]];
  }

  release() {
    this.grabIds = [];
    this.topoDirty = true;
  }

  get grabbing() {
    return this.grabIds.length > 0;
  }

  // ----------------------------------------------------------- undo / mend
  snapshot(): SkirtSnapshot {
    const n = this.n;
    return {
      n,
      pos: this.pos.slice(0, n * 3), vel: this.vel.slice(0, n * 3), invM: this.invM.slice(0, n),
      uv: this.uv.slice(0, n * 2), ang: this.ang.slice(0, n * 2), tear: this.tear.slice(0, n),
      weak: this.weak.slice(0, n), rowP: this.rowP.slice(0, n), vc: this.vc.slice(0, n * 4),
      nInc: this.nInc.slice(0, n), cc: this.cc.slice(), alive: this.alive.slice(),
    };
  }

  restore(s: SkirtSnapshot, keepPositions = false) {
    const oldN = this.n;
    this.n = s.n;
    if (!keepPositions) { this.pos.set(s.pos); this.vel.set(s.vel); }
    else {
      // only re-seat particles that did not exist or have fallen away
      for (let p = 0; p < s.n; p++) {
        if (p >= oldN || this.nInc[p] === 0 || this.fade[p] < 1 || this.pos[p * 3 + 1] < 0.3) {
          for (let k = 0; k < 3; k++) { this.pos[p * 3 + k] = s.pos[p * 3 + k]; this.vel[p * 3 + k] = 0; }
        }
      }
    }
    this.prev.set(this.pos);
    this.invM.set(s.invM); this.uv.set(s.uv); this.ang.set(s.ang); this.tear.fill(0); this.tear.set(s.tear);
    this.weak.fill(0); this.weak.set(s.weak); this.rowP.set(s.rowP);
    this.vc.fill(-1); this.vc.set(s.vc); this.nInc.fill(0); this.nInc.set(s.nInc);
    this.cc.set(s.cc); this.alive.set(s.alive);
    this.fade.fill(1);
    this.detachT.fill(0);
    this.detached.fill(0);
    this.slack.fill(0);
    this.grabIds = [];
    this.topoDirty = true;
    this.indexDirty = true;
    this.attrDirty = true;
    this.updateNormals();
  }

  /** sew everything back together */
  mend() {
    this.restore(this.snap0, true);
  }

  get damaged(): boolean {
    return this.n > SU * SV;
  }
}
