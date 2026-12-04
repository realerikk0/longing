import * as THREE from 'three';
import { BodyMesh, NU, NR, J_WEB } from '../body/bodyMesh';

const H0 = 0.0006; // resting height above the skin
const SUB = 6;
const ITER = 2;
const LOCK = 1.7; // knit locks up beyond this stretch (relative to on-body length)
const ALPHA_U = 16;
const ALPHA_V = 22;
const ALPHA_D = 90;
const MU_S = 0.9;
const MU_K = 0.7;
const ADH = 3.5e-5;
/** yarn released by an unravelled stitch lets the ladder widen by about this much */
const LADDER_SLACK = 2.2;
const SV_STRETCH = 1.2;
/** edges shorter than this on the body are measured as if they had this length when judging a tear */
const MIN_EDGE = 0.0015;
const MAX_AWAKE = 9000;

export interface HosSnapshot {
  integ: Float32Array;
  ladder: Float32Array;
  off: Float32Array;
  hasOff: Uint8Array;
  track: Int32Array;
  dead: Uint8Array;
}

interface Run {
  cell: number;
  dir: number;
  budget: number;
}

/**
 * Sheer tights. The particles share the body grid, so each grid column is a
 * knit wale. Fabric is pre-stretched over the skin and held by friction; only
 * the neighbourhood of a grab or a fresh tear is simulated, everything else
 * rides on the skin.
 */
export class Hosiery {
  readonly n: number;
  pos: Float32Array;
  nrm: Float32Array;
  private vel: Float32Array;
  private prev: Float32Array;
  private bPrev: Float32Array;
  private w: Float32Array;
  awake: Uint8Array;
  private pinned: Uint8Array;
  private inRange: Uint8Array;
  dead: Uint8Array;
  private grabbed: Uint8Array;
  private track: Int32Array;
  private off: Float32Array;
  private hasOff: Uint8Array;
  private vCells: Int32Array;

  readonly nCells: number;
  cellOK: Uint8Array;
  integ: Float32Array;
  ladder: Float32Array;
  private strengthK: Float32Array;
  private tearable: Uint8Array;
  private bodyLen: Float32Array; // top, bottom, left, right
  private rest: Float32Array;
  private restDiag: Float32Array;
  private garmentArea: Float32Array;

  private awakeList: Int32Array;
  nAwake = 0;
  private activeCells: Int32Array;
  private nActive = 0;
  private boundary: Int32Array;
  private bTarget: Float32Array;
  private nBoundary = 0;
  private cStamp: Int32Array;
  private pStamp: Int32Array;
  private stamp = 1;
  private listsDirty = false;

  readonly jTop: number;
  denier = 20;
  /** tear resistance multiplier (UI) */
  strength = 1;

  stretch: Float32Array;
  private sumNow: Float32Array;
  private sumRest: Float32Array;

  tex: [THREE.DataTexture, THREE.DataTexture];
  private texData: [Uint8Array, Uint8Array];
  private texDirty = true;

  private runs: Run[] = [];
  private runClock = 0;
  private quiet = 0;
  private awakeAge = 0;
  private mendT = 0;
  private floatT: Uint8Array;

  // grab
  private grabIds: number[] = [];
  private grabOff: number[] = [];
  private grabT = [0, 0, 0];
  private grabPrevT = [0, 0, 0];
  private grabNext = [0, 0, 0];

  // events
  evTears = 0;
  evLadder = 0;
  evSnap = 0;
  evStrain = 0;
  evSlide = 0;
  evPanX = 0;
  /** set when the fabric was damaged during the current step */
  evDamaged = false;

  constructor(private body: BodyMesh) {
    const n = (this.n = body.n);
    this.pos = new Float32Array(n * 3);
    this.nrm = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.prev = new Float32Array(n * 3);
    this.bPrev = new Float32Array(n * 3);
    this.w = new Float32Array(n);
    this.awake = new Uint8Array(n);
    this.pinned = new Uint8Array(n);
    this.inRange = new Uint8Array(n);
    this.dead = new Uint8Array(n);
    this.grabbed = new Uint8Array(n);
    this.track = new Int32Array(n);
    this.off = new Float32Array(n * 3);
    this.hasOff = new Uint8Array(n);
    this.vCells = new Int32Array(n * 4).fill(-1);
    this.stretch = new Float32Array(n).fill(2);
    this.sumNow = new Float32Array(n);
    this.sumRest = new Float32Array(n);
    this.awakeList = new Int32Array(n);
    this.boundary = new Int32Array(n);
    this.bTarget = new Float32Array(n * 3);
    this.pStamp = new Int32Array(n);
    this.floatT = new Uint8Array(n);

    const nc = (this.nCells = body.nCells);
    this.cellOK = new Uint8Array(nc);
    this.integ = new Float32Array(nc).fill(1);
    this.ladder = new Float32Array(nc);
    this.strengthK = new Float32Array(nc);
    this.tearable = new Uint8Array(nc);
    this.bodyLen = new Float32Array(nc * 4);
    this.rest = new Float32Array(nc * 4);
    this.restDiag = new Float32Array(nc);
    this.garmentArea = new Float32Array(nc);
    this.activeCells = new Int32Array(nc);
    this.cStamp = new Int32Array(nc);

    // waist line of the tights sits under the skirt's waistband
    let jTop = 1;
    while (body.rest[body.vid(0, NU / 2, jTop) * 3 + 1] > 1.0) jTop++;
    this.jTop = jTop;
    const jLo = body.jCrotch + 3;
    const jHi = J_WEB - 1; // over the toes the fabric stays put

    for (let v = 0; v < n; v++) {
      const j = body.rowOf[v];
      this.inRange[v] = j >= jTop ? 1 : 0;
      this.pinned[v] = j < jLo || j > jHi ? 1 : 0;
      this.track[v] = v;
      this.off[v * 3 + 2] = H0;
    }

    // how much each row is stretched around the leg (garment is narrower than the body)
    const su = new Float32Array(NR);
    const R = body.gRest;
    const dist = (a: number, b: number) => Math.hypot(R[a * 3] - R[b * 3], R[a * 3 + 1] - R[b * 3 + 1], R[a * 3 + 2] - R[b * 3 + 2]);
    for (let j = 0; j < NR; j++) {
      let C = 0;
      for (let i = 0; i < NU; i++) C += dist(body.vid(0, i, j), body.vid(0, i + 1, j));
      su[j] = 1.25 + 0.85 * Math.min(1, Math.max(0, (C - 0.2) / 0.35));
    }

    for (let s = 0; s < 2; s++) {
      for (let j = 0; j < NR - 1; j++) {
        for (let i = 0; i < NU; i++) {
          const c = body.cellId(s, i, j);
          if (j < jTop) continue;
          this.cellOK[c] = 1;
          this.tearable[c] = j >= jLo && j < jHi ? 1 : 0;
          const c4 = c * 4;
          const a = body.cellCorner[c4], b = body.cellCorner[c4 + 1], d = body.cellCorner[c4 + 2], e = body.cellCorner[c4 + 3];
          const lt = dist(a, b), lb = dist(d, e), ll = dist(a, d), lr = dist(b, e);
          this.bodyLen[c4] = lt; this.bodyLen[c4 + 1] = lb; this.bodyLen[c4 + 2] = ll; this.bodyLen[c4 + 3] = lr;
          this.rest[c4] = lt / su[j]; this.rest[c4 + 1] = lb / su[j + 1];
          this.rest[c4 + 2] = ll / SV_STRETCH; this.rest[c4 + 3] = lr / SV_STRETCH;
          const mu = (this.rest[c4] + this.rest[c4 + 1]) / 2, mv = (this.rest[c4 + 2] + this.rest[c4 + 3]) / 2;
          this.restDiag[c] = Math.hypot(mu, mv);
          // the skin under the cell, shrunk by how far the knit is stretched over it; taken from
          // the true area, so a skewed cell of the grid does not read as denser fabric
          const ux = R[e * 3] - R[a * 3], uy = R[e * 3 + 1] - R[a * 3 + 1], uz = R[e * 3 + 2] - R[a * 3 + 2];
          const vx = R[b * 3] - R[d * 3], vy = R[b * 3 + 1] - R[d * 3 + 1], vz = R[b * 3 + 2] - R[d * 3 + 2];
          const skin = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
          this.garmentArea[c] = Math.max(1e-9, skin / (0.5 * (su[j] + su[j + 1]) * SV_STRETCH));
          const hsh = Math.sin(c * 12.9898 + 4.1) * 43758.5453;
          this.strengthK[c] = 0.86 + 0.28 * (hsh - Math.floor(hsh));
          for (const v of [a, b, d, e]) {
            for (let k = 0; k < 4; k++) {
              if (this.vCells[v * 4 + k] === c) break;
              if (this.vCells[v * 4 + k] < 0) { this.vCells[v * 4 + k] = c; break; }
            }
          }
        }
      }
    }

    const mk = () => {
      const data = new Uint8Array(NU * (NR - 1) * 4);
      const t = new THREE.DataTexture(data, NU, NR - 1, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.colorSpace = THREE.NoColorSpace;
      return { data, t };
    };
    const t0 = mk(), t1 = mk();
    this.tex = [t0.t, t1.t];
    this.texData = [t0.data, t1.data];
    this.followSkin();
    this.updateStretch();
    this.updateTextures();
  }

  // ------------------------------------------------------------- helpers
  private nb(v: number, di: number, dj: number): number {
    const b = this.body;
    let j = b.rowOf[v] + dj;
    if (j < 1) j = 1; else if (j > NR - 1) j = NR - 1;
    return b.vid(b.sideOf[v], b.colOf[v] + di, j);
  }

  /** world position of a sleeping particle from its skin-relative offsets */
  private framePos(v: number, out: Float32Array, o: number) {
    const S = this.body.gPos, N = this.body.gNrm;
    const k = this.track[v];
    const a = this.off[v * 3], b = this.off[v * 3 + 1], c = this.off[v * 3 + 2];
    const k3 = k * 3;
    const u0 = this.nb(k, -1, 0) * 3, u1 = this.nb(k, 1, 0) * 3, v0 = this.nb(k, 0, -1) * 3, v1 = this.nb(k, 0, 1) * 3;
    out[o] = S[k3] + a * 0.5 * (S[u1] - S[u0]) + b * 0.5 * (S[v1] - S[v0]) + c * N[k3];
    out[o + 1] = S[k3 + 1] + a * 0.5 * (S[u1 + 1] - S[u0 + 1]) + b * 0.5 * (S[v1 + 1] - S[v0 + 1]) + c * N[k3 + 1];
    out[o + 2] = S[k3 + 2] + a * 0.5 * (S[u1 + 2] - S[u0 + 2]) + b * 0.5 * (S[v1 + 2] - S[v0 + 2]) + c * N[k3 + 2];
  }

  /** express a particle's world position as offsets in its tracked skin frame */
  private storeOffsets(v: number) {
    const S = this.body.gPos, N = this.body.gNrm, P = this.pos;
    const k = this.track[v], k3 = k * 3, v3 = v * 3;
    const u0 = this.nb(k, -1, 0) * 3, u1 = this.nb(k, 1, 0) * 3, v0 = this.nb(k, 0, -1) * 3, v1 = this.nb(k, 0, 1) * 3;
    const tux = 0.5 * (S[u1] - S[u0]), tuy = 0.5 * (S[u1 + 1] - S[u0 + 1]), tuz = 0.5 * (S[u1 + 2] - S[u0 + 2]);
    const tvx = 0.5 * (S[v1] - S[v0]), tvy = 0.5 * (S[v1 + 1] - S[v0 + 1]), tvz = 0.5 * (S[v1 + 2] - S[v0 + 2]);
    let dx = P[v3] - S[k3], dy = P[v3 + 1] - S[k3 + 1], dz = P[v3 + 2] - S[k3 + 2];
    const c = dx * N[k3] + dy * N[k3 + 1] + dz * N[k3 + 2];
    dx -= N[k3] * c; dy -= N[k3 + 1] * c; dz -= N[k3 + 2] * c;
    const uu = tux * tux + tuy * tuy + tuz * tuz, vv = tvx * tvx + tvy * tvy + tvz * tvz, uv = tux * tvx + tuy * tvy + tuz * tvz;
    const du = dx * tux + dy * tuy + dz * tuz, dv = dx * tvx + dy * tvy + dz * tvz;
    const det = uu * vv - uv * uv || 1e-12;
    const a = (du * vv - dv * uv) / det, b = (dv * uu - du * uv) / det;
    this.off[v3] = a; this.off[v3 + 1] = b; this.off[v3 + 2] = Math.max(H0, c);
    this.hasOff[v] = Math.abs(a) + Math.abs(b) > 0.012 || c > H0 + 3e-5 || k !== v ? 1 : 0;
    if (!this.hasOff[v]) { this.off[v3] = 0; this.off[v3 + 1] = 0; this.off[v3 + 2] = H0; }
  }

  private followSkin() {
    const S = this.body.gPos, N = this.body.gNrm, P = this.pos, Nr = this.nrm;
    const n = this.n;
    for (let v = 0; v < n; v++) {
      if (this.awake[v]) continue;
      const o = v * 3;
      if (this.hasOff[v] && !this.dead[v]) {
        this.framePos(v, P, o);
      } else {
        P[o] = S[o] + H0 * N[o]; P[o + 1] = S[o + 1] + H0 * N[o + 1]; P[o + 2] = S[o + 2] + H0 * N[o + 2];
      }
      Nr[o] = N[o]; Nr[o + 1] = N[o + 1]; Nr[o + 2] = N[o + 2];
    }
  }

  private wake(v: number, dtFrame: number) {
    if (this.awake[v] || this.pinned[v] || this.dead[v] || !this.inRange[v] || this.nAwake >= MAX_AWAKE) return;
    this.awake[v] = 1;
    this.w[v] = 1;
    const k = this.track[v] * 3, o = v * 3;
    const S = this.body.gPos, Sp = this.body.gPrev;
    const idt = dtFrame > 0 ? 1 / dtFrame : 0;
    this.vel[o] = (S[k] - Sp[k]) * idt; this.vel[o + 1] = (S[k + 1] - Sp[k + 1]) * idt; this.vel[o + 2] = (S[k + 2] - Sp[k + 2]) * idt;
    this.awakeList[this.nAwake++] = v;
    this.listsDirty = true;
  }

  private wakeRing(v0: number, rings: number, dtFrame = 1 / 60) {
    const st = ++this.stamp;
    let frontier = [v0];
    this.pStamp[v0] = st;
    this.wake(v0, dtFrame);
    for (let r = 0; r < rings; r++) {
      const next: number[] = [];
      for (const v of frontier) {
        for (let k = 0; k < 4; k++) {
          const c = this.vCells[v * 4 + k];
          if (c < 0) continue;
          for (let q = 0; q < 4; q++) {
            const u = this.body.cellCorner[c * 4 + q];
            if (this.pStamp[u] === st) continue;
            this.pStamp[u] = st;
            this.wake(u, dtFrame);
            next.push(u);
          }
        }
      }
      frontier = next;
    }
  }

  private rebuildLists() {
    this.listsDirty = false;
    // compact the awake list
    let m = 0;
    for (let k = 0; k < this.nAwake; k++) {
      const v = this.awakeList[k];
      if (this.awake[v]) this.awakeList[m++] = v;
    }
    this.nAwake = m;
    const st = ++this.stamp;
    let na = 0, nb = 0;
    const cc = this.body.cellCorner;
    for (let k = 0; k < m; k++) {
      const v = this.awakeList[k];
      for (let q = 0; q < 4; q++) {
        const c = this.vCells[v * 4 + q];
        if (c < 0 || this.cStamp[c] === st) continue;
        this.cStamp[c] = st;
        this.activeCells[na++] = c;
        for (let z = 0; z < 4; z++) {
          const u = cc[c * 4 + z];
          if (this.awake[u] || this.pStamp[u] === st) continue;
          this.pStamp[u] = st;
          this.boundary[nb++] = u;
        }
      }
    }
    this.nActive = na;
    this.nBoundary = nb;
  }

  private sleepAll() {
    for (let k = 0; k < this.nAwake; k++) {
      const v = this.awakeList[k];
      if (!this.awake[v]) continue;
      this.awake[v] = 0;
      this.w[v] = 0;
      if (!this.dead[v]) this.storeOffsets(v);
    }
    this.nAwake = 0;
    this.nActive = 0;
    this.nBoundary = 0;
    this.quiet = 0;
    this.awakeAge = 0;
  }

  // ---------------------------------------------------------- simulation
  step(dt: number) {
    this.evStrain = 0;
    this.evSlide = 0;
    this.evDamaged = false;
    this.bPrev.set(this.pos);
    this.followSkin();
    if (this.mendT > 0) this.stepMend(dt);

    if (this.nAwake > 0) {
      if (this.listsDirty) this.rebuildLists();
      this.grabPrevT = this.grabT;
      this.grabT = this.grabNext;
      for (let k = 0; k < this.nBoundary; k++) {
        const v = this.boundary[k] * 3, o = k * 3;
        this.bTarget[o] = this.pos[v]; this.bTarget[o + 1] = this.pos[v + 1]; this.bTarget[o + 2] = this.pos[v + 2];
      }
      this.simulate(dt);
      this.updateTracking();
      this.tearCheck(dt);
      this.checkGrabDetached();
      this.dropShreds();
      this.grow(dt);
      this.updateSleep(dt);
    }
    this.advanceRuns(dt);
    if (this.listsDirty) this.rebuildLists();
    this.updateNormals();
    this.updateStretch();
    if (this.texDirty) this.updateTextures();
  }

  private simulate(dt: number) {
    const P = this.pos, V = this.vel, Pv = this.prev, W = this.w;
    const S = this.body.gPos, Sp = this.body.gPrev, N = this.body.gNrm;
    const h = dt / SUB, ih = 1 / h;
    const damp = 0.9;
    const nA = this.nAwake, list = this.awakeList;
    for (let s = 0; s < SUB; s++) {
      const al = (s + 1) / SUB;
      for (let k = 0; k < nA; k++) {
        const v = list[k], o = v * 3;
        if (W[v] === 0) continue;
        Pv[o] = P[o]; Pv[o + 1] = P[o + 1]; Pv[o + 2] = P[o + 2];
        // damp motion relative to the skin underneath
        const t3 = this.track[v] * 3;
        const sx = (S[t3] - Sp[t3]) / dt, sy = (S[t3 + 1] - Sp[t3 + 1]) / dt, sz = (S[t3 + 2] - Sp[t3 + 2]) / dt;
        V[o] = sx + (V[o] - sx) * damp; V[o + 1] = sy + (V[o + 1] - sy) * damp; V[o + 2] = sz + (V[o + 2] - sz) * damp;
        P[o] += V[o] * h; P[o + 1] += V[o + 1] * h; P[o + 2] += V[o + 2] * h;
      }
      // kinematic: grabbed particles and the sleeping rim of the island
      for (let g = 0; g < this.grabIds.length; g++) {
        const o = this.grabIds[g] * 3;
        P[o] = this.grabPrevT[0] + (this.grabT[0] - this.grabPrevT[0]) * al + this.grabOff[g * 3];
        P[o + 1] = this.grabPrevT[1] + (this.grabT[1] - this.grabPrevT[1]) * al + this.grabOff[g * 3 + 1];
        P[o + 2] = this.grabPrevT[2] + (this.grabT[2] - this.grabPrevT[2]) * al + this.grabOff[g * 3 + 2];
      }
      const bP = this.bPrev, bT = this.bTarget;
      for (let k = 0; k < this.nBoundary; k++) {
        const o = this.boundary[k] * 3, q = k * 3;
        P[o] = bP[o] + (bT[q] - bP[o]) * al; P[o + 1] = bP[o + 1] + (bT[q + 1] - bP[o + 1]) * al; P[o + 2] = bP[o + 2] + (bT[q + 2] - bP[o + 2]) * al;
      }
      for (let it = 0; it < ITER; it++) this.solveCells();
      // contact with the skin (tangent plane of the tracked skin vertex) + Coulomb friction
      for (let k = 0; k < nA; k++) {
        const v = list[k], o = v * 3;
        if (W[v] === 0) continue;
        const t3 = this.track[v] * 3;
        const nx = N[t3], ny = N[t3 + 1], nz = N[t3 + 2];
        const sx = Sp[t3] + (S[t3] - Sp[t3]) * al, sy = Sp[t3 + 1] + (S[t3 + 1] - Sp[t3 + 1]) * al, sz = Sp[t3 + 2] + (S[t3 + 2] - Sp[t3 + 2]) * al;
        const depth = H0 - ((P[o] - sx) * nx + (P[o + 1] - sy) * ny + (P[o + 2] - sz) * nz);
        if (depth <= 0) continue;
        let x = P[o] + nx * depth, y = P[o + 1] + ny * depth, z = P[o + 2] + nz * depth;
        let rx = x - Pv[o] - (S[t3] - Sp[t3]) / SUB, ry = y - Pv[o + 1] - (S[t3 + 1] - Sp[t3 + 1]) / SUB, rz = z - Pv[o + 2] - (S[t3 + 2] - Sp[t3 + 2]) / SUB;
        const rn = rx * nx + ry * ny + rz * nz;
        rx -= nx * rn; ry -= ny * rn; rz -= nz * rn;
        const tl = Math.sqrt(rx * rx + ry * ry + rz * rz);
        if (tl > 1e-12) {
          const f = tl < MU_S * depth + ADH ? 1 : Math.min(1, (MU_K * depth + ADH) / tl);
          x -= rx * f; y -= ry * f; z -= rz * f;
          if (f < 1 && tl * ih > this.evSlide) this.evSlide = tl * ih;
        }
        P[o] = x; P[o + 1] = y; P[o + 2] = z;
      }
      for (let k = 0; k < nA; k++) {
        const v = list[k], o = v * 3;
        if (W[v] === 0) continue;
        V[o] = (P[o] - Pv[o]) * ih; V[o + 1] = (P[o + 1] - Pv[o + 1]) * ih; V[o + 2] = (P[o + 2] - Pv[o + 2]) * ih;
      }
    }
  }

  private spring(a: number, b: number, rest: number, lock: number, alpha: number) {
    const W = this.w, P = this.pos;
    const wa = W[a], wb = W[b], ws = wa + wb;
    if (ws === 0) return;
    const ao = a * 3, bo = b * 3;
    const dx = P[bo] - P[ao], dy = P[bo + 1] - P[ao + 1], dz = P[bo + 2] - P[ao + 2];
    const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (L < 1e-9) return;
    // soft elastic part, then a stiff limit once the knit has locked
    let m = ((L - rest) * ws) / (ws + alpha);
    const Ln = L - m;
    if (Ln > lock) m += (Ln - lock) * 0.4;
    const f = m / (L * ws);
    P[ao] += dx * f * wa; P[ao + 1] += dy * f * wa; P[ao + 2] += dz * f * wa;
    P[bo] -= dx * f * wb; P[bo + 1] -= dy * f * wb; P[bo + 2] -= dz * f * wb;
  }

  private solveCells() {
    const cc = this.body.cellCorner, rest = this.rest, bl = this.bodyLen;
    for (let k = 0; k < this.nActive; k++) {
      const c = this.activeCells[k];
      if (this.integ[c] < 0.5) continue;
      const c4 = c * 4;
      const a = cc[c4], b = cc[c4 + 1], d = cc[c4 + 2], e = cc[c4 + 3];
      const lad = this.ladder[c] > 0.5;
      if (lad) {
        // an unravelled wale: the course floats are nearly slack
        this.spring(a, b, rest[c4] * LADDER_SLACK, bl[c4] * 2.6, ALPHA_U);
        this.spring(d, e, rest[c4 + 1] * LADDER_SLACK, bl[c4 + 1] * 2.6, ALPHA_U);
      } else {
        this.spring(a, b, rest[c4], bl[c4] * LOCK, ALPHA_U);
        this.spring(d, e, rest[c4 + 1], bl[c4 + 1] * LOCK, ALPHA_U);
      }
      this.spring(a, d, rest[c4 + 2], bl[c4 + 2] * LOCK, ALPHA_V);
      this.spring(b, e, rest[c4 + 3], bl[c4 + 3] * LOCK, ALPHA_V);
      const dg = this.restDiag[c];
      this.spring(a, e, dg, 1e9, ALPHA_D);
      this.spring(b, d, dg, 1e9, ALPHA_D);
    }
  }

  /** keep each awake particle attached to the closest skin vertex */
  private updateTracking() {
    const P = this.pos, S = this.body.gPos, b = this.body;
    const jMin = b.jCrotch + 1, jMax = NR - 3;
    for (let k = 0; k < this.nAwake; k++) {
      const v = this.awakeList[k], o = v * 3;
      if (!this.awake[v]) continue;
      let t = this.track[v];
      for (let it = 0; it < 3; it++) {
        let best = t, t3 = t * 3;
        let bd = (P[o] - S[t3]) ** 2 + (P[o + 1] - S[t3 + 1]) ** 2 + (P[o + 2] - S[t3 + 2]) ** 2;
        for (let q = 0; q < 4; q++) {
          const u = this.nb(t, q === 0 ? -1 : q === 1 ? 1 : 0, q === 2 ? -1 : q === 3 ? 1 : 0);
          const j = b.rowOf[u];
          if (j < jMin || j > jMax) continue;
          const u3 = u * 3;
          const dd = (P[o] - S[u3]) ** 2 + (P[o + 1] - S[u3 + 1]) ** 2 + (P[o + 2] - S[u3 + 2]) ** 2;
          if (dd < bd) { bd = dd; best = u; }
        }
        if (best === t) break;
        t = best;
      }
      this.track[v] = t;
    }
  }

  private tearRatio(): number {
    return 1 + (1.2 + 0.02 * this.denier) * this.strength;
  }

  private tearCheck(dt: number) {
    const cc = this.body.cellCorner, P = this.pos, bl = this.bodyLen;
    const thr0 = this.tearRatio();
    const cand: number[] = [];
    const score: number[] = [];
    const grabbing = this.grabIds.length > 0;
    const gx = this.grabT[0], gy = this.grabT[1], gz = this.grabT[2];
    const len = (a: number, b: number) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    for (let k = 0; k < this.nActive; k++) {
      const c = this.activeCells[k];
      if (this.integ[c] < 0.5 || !this.tearable[c]) continue;
      const c4 = c * 4;
      const a = cc[c4], b = cc[c4 + 1], d = cc[c4 + 2], e = cc[c4 + 3];
      // the sliver cells where the grid gathers between two toes must not count as overstretched
      const r = Math.max(len(a, b) / Math.max(bl[c4], MIN_EDGE), len(d, e) / Math.max(bl[c4 + 1], MIN_EDGE),
        len(a, d) / Math.max(bl[c4 + 2], MIN_EDGE), len(b, e) / Math.max(bl[c4 + 3], MIN_EDGE));
      if (r < 1.25) continue;
      let thr = thr0 * this.strengthK[c];
      // a neighbouring hole concentrates stress
      if (this.nearHole(c)) thr = 1 + (thr - 1) * 0.9;
      const q = (r - 1) / (thr - 1);
      if (q > this.evStrain) this.evStrain = q;
      if (r > thr && grabbing) {
        // the fabric only fails near the hand; it never unzips on its own
        const a3 = a * 3;
        const dd = (P[a3] - gx) ** 2 + (P[a3 + 1] - gy) ** 2 + (P[a3 + 2] - gz) ** 2;
        if (dd < 0.13 * 0.13) { cand.push(c); score.push(q); }
      }
    }
    const maxKill = 3;
    for (let n = 0; n < maxKill && cand.length > 0; n++) {
      let bi = 0;
      for (let i = 1; i < cand.length; i++) if (score[i] > score[bi]) bi = i;
      this.destroyCell(cand[bi], true);
      cand.splice(bi, 1); score.splice(bi, 1);
    }
    void dt;
  }

  private cellNb(c: number, di: number, dj: number): number {
    const rows = NR - 1;
    const s = c >= rows * NU ? 1 : 0;
    const r = c - s * rows * NU;
    const j = ((r / NU) | 0) + dj, i = (((r % NU) + di) % NU + NU) % NU;
    if (j < 0 || j >= rows) return -1;
    return (s * rows + j) * NU + i;
  }

  private nearHole(c: number): boolean {
    for (let q = 0; q < 4; q++) {
      const nbc = this.cellNb(c, q === 0 ? -1 : q === 1 ? 1 : 0, q === 2 ? -1 : q === 3 ? 1 : 0);
      if (nbc >= 0 && this.cellOK[nbc] && this.integ[nbc] < 0.5) return true;
    }
    return false;
  }

  private destroyCell(c: number, spawnRuns: boolean) {
    if (this.integ[c] < 0.5) return;
    this.integ[c] = 0;
    this.ladder[c] = 0;
    this.texDirty = true;
    this.evTears++;
    this.evDamaged = true;
    const cc = this.body.cellCorner;
    this.evPanX = this.pos[cc[c * 4] * 3];
    for (let q = 0; q < 4; q++) {
      const v = cc[c * 4 + q];
      let aliveCells = 0;
      for (let k = 0; k < 4; k++) {
        const c2 = this.vCells[v * 4 + k];
        if (c2 >= 0 && this.integ[c2] > 0.5) aliveCells++;
      }
      if (aliveCells === 0 && !this.pinned[v]) {
        this.dead[v] = 1;
        this.awake[v] = 0;
        this.w[v] = 0;
        this.hasOff[v] = 0;
        this.track[v] = v;
      } else this.wakeRing(v, 5);
    }
    this.listsDirty = true;
    this.quiet = 0;
    this.awakeAge = 0;
    if (spawnRuns) {
      const reach = 4 + (1 - Math.min(1, this.denier / 80)) * 46;
      for (const dir of [-1, 1]) {
        if (Math.random() < 0.82) this.runs.push({ cell: c, dir, budget: 2 + Math.floor(reach * Math.pow(Math.random(), 1.6)) });
      }
    }
  }

  /** ladders: a broken stitch unravels along its wale */
  private advanceRuns(dt: number) {
    if (this.runs.length === 0) return;
    this.runClock += dt;
    const tick = 0.016;
    while (this.runClock >= tick) {
      this.runClock -= tick;
      for (let r = this.runs.length - 1; r >= 0; r--) {
        const run = this.runs[r];
        const nx = this.cellNb(run.cell, 0, run.dir);
        if (nx < 0 || !this.cellOK[nx] || !this.tearable[nx] || this.integ[nx] < 0.5 || this.ladder[nx] > 0.5 || run.budget <= 0) {
          this.runs.splice(r, 1);
          continue;
        }
        this.ladder[nx] = 1;
        run.cell = nx;
        run.budget--;
        this.texDirty = true;
        this.evLadder++;
        this.evDamaged = true;
        const cc = this.body.cellCorner;
        this.evPanX = this.pos[cc[nx * 4] * 3];
        for (let q = 0; q < 4; q++) this.wakeRing(cc[nx * 4 + q], 3);
        this.quiet = 0;
      }
    }
  }

  /** shreds that were ripped loose and are left hanging in the air are removed */
  private dropShreds() {
    if (this.grabIds.length > 0) return;
    const P = this.pos, S = this.body.gPos, N = this.body.gNrm;
    const kill: number[] = [];
    for (let k = 0; k < this.nAwake; k++) {
      const v = this.awakeList[k];
      if (!this.awake[v]) continue;
      const o = v * 3, t3 = this.track[v] * 3;
      const hgt = (P[o] - S[t3]) * N[t3] + (P[o + 1] - S[t3 + 1]) * N[t3 + 1] + (P[o + 2] - S[t3 + 2]) * N[t3 + 2];
      const far = Math.abs(hgt) > 0.012 || (P[o] - S[t3]) ** 2 + (P[o + 1] - S[t3 + 1]) ** 2 + (P[o + 2] - S[t3 + 2]) ** 2 > 0.03 * 0.03;
      if (!far) { this.floatT[v] = 0; continue; }
      if (++this.floatT[v] > 14) { kill.push(v); this.floatT[v] = 0; }
    }
    for (const v of kill) {
      for (let q = 0; q < 4; q++) {
        const c = this.vCells[v * 4 + q];
        if (c >= 0 && this.cellOK[c] && this.tearable[c]) this.destroyCell(c, false);
      }
    }
  }

  /** wake the sleeping rim wherever the disturbance has reached it */
  private grow(dt: number) {
    if (this.nAwake >= MAX_AWAKE) return;
    const V = this.vel, S = this.body.gPos, Sp = this.body.gPrev;
    const cc = this.body.cellCorner;
    const toWake: number[] = [];
    for (let k = 0; k < this.nBoundary; k++) {
      const u = this.boundary[k];
      if (this.pinned[u] || this.dead[u]) continue;
      let hit = false;
      for (let q = 0; q < 4 && !hit; q++) {
        const c = this.vCells[u * 4 + q];
        if (c < 0) continue;
        for (let z = 0; z < 4; z++) {
          const v = cc[c * 4 + z];
          if (!this.awake[v]) continue;
          const o = v * 3, t3 = this.track[v] * 3;
          const rx = V[o] - (S[t3] - Sp[t3]) / dt, ry = V[o + 1] - (S[t3 + 1] - Sp[t3 + 1]) / dt, rz = V[o + 2] - (S[t3 + 2] - Sp[t3 + 2]) / dt;
          if (rx * rx + ry * ry + rz * rz > 0.03 * 0.03) { hit = true; break; }
        }
      }
      if (hit) toWake.push(u);
    }
    for (const u of toWake) this.wakeRing(u, 2, dt);
  }

  private updateSleep(dt: number) {
    const V = this.vel, S = this.body.gPos, Sp = this.body.gPrev;
    let maxRel = 0;
    for (let k = 0; k < this.nAwake; k++) {
      const v = this.awakeList[k];
      if (!this.awake[v] || this.w[v] === 0) continue;
      const o = v * 3, t3 = this.track[v] * 3;
      const rx = V[o] - (S[t3] - Sp[t3]) / dt, ry = V[o + 1] - (S[t3 + 1] - Sp[t3 + 1]) / dt, rz = V[o + 2] - (S[t3 + 2] - Sp[t3 + 2]) / dt;
      const r = rx * rx + ry * ry + rz * rz;
      if (r > maxRel) maxRel = r;
    }
    const busy = this.grabIds.length > 0 || this.runs.length > 0;
    this.awakeAge = busy ? 0 : this.awakeAge + dt;
    if (!busy && maxRel < 0.012 * 0.012) this.quiet++;
    else this.quiet = 0;
    if (this.quiet > 14 || this.awakeAge > 4) this.sleepAll();
  }

  private updateNormals() {
    const P = this.pos, Nr = this.nrm, N = this.body.gNrm, b = this.body;
    const one = (v: number) => {
      if (this.dead[v]) return;
      const u0 = b.vid(b.sideOf[v], b.colOf[v] - 1, b.rowOf[v]) * 3, u1 = b.vid(b.sideOf[v], b.colOf[v] + 1, b.rowOf[v]) * 3;
      const v0 = this.nb(v, 0, -1) * 3, v1 = this.nb(v, 0, 1) * 3;
      const ax = P[u1] - P[u0], ay = P[u1 + 1] - P[u0 + 1], az = P[u1 + 2] - P[u0 + 2];
      const bx = P[v1] - P[v0], by = P[v1 + 1] - P[v0 + 1], bz = P[v1 + 2] - P[v0 + 2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const o = v * 3;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l < 1e-12) return;
      const sgn = nx * N[o] + ny * N[o + 1] + nz * N[o + 2] < 0 ? -1 / l : 1 / l;
      nx *= sgn; ny *= sgn; nz *= sgn;
      // lean on the skin normal so shading stays smooth near the body
      Nr[o] = nx * 0.75 + N[o] * 0.25; Nr[o + 1] = ny * 0.75 + N[o + 1] * 0.25; Nr[o + 2] = nz * 0.75 + N[o + 2] * 0.25;
    };
    for (let k = 0; k < this.nAwake; k++) one(this.awakeList[k]);
    for (let k = 0; k < this.nBoundary; k++) if (this.hasOff[this.boundary[k]]) one(this.boundary[k]);
  }

  private updateStretch() {
    const P = this.pos, cc = this.body.cellCorner;
    this.sumNow.fill(0);
    this.sumRest.fill(0);
    for (let c = 0; c < this.nCells; c++) {
      if (!this.cellOK[c]) continue;
      const a = cc[c * 4], b = cc[c * 4 + 1], d = cc[c * 4 + 2], e = cc[c * 4 + 3];
      const a3 = a * 3, b3 = b * 3, d3 = d * 3, e3 = e * 3;
      const ux = P[e3] - P[a3], uy = P[e3 + 1] - P[a3 + 1], uz = P[e3 + 2] - P[a3 + 2];
      const vx = P[b3] - P[d3], vy = P[b3 + 1] - P[d3 + 1], vz = P[b3 + 2] - P[d3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const area = 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz);
      const g = this.garmentArea[c];
      this.sumNow[a] += area; this.sumNow[b] += area; this.sumNow[d] += area; this.sumNow[e] += area;
      this.sumRest[a] += g; this.sumRest[b] += g; this.sumRest[d] += g; this.sumRest[e] += g;
    }
    for (let v = 0; v < this.n; v++) {
      if (this.sumRest[v] > 0) this.stretch[v] = this.sumNow[v] / this.sumRest[v];
    }
  }

  private updateTextures() {
    this.texDirty = false;
    const rows = NR - 1;
    for (let s = 0; s < 2; s++) {
      const data = this.texData[s];
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < NU; i++) {
          const c = (s * rows + j) * NU + i, o = (j * NU + i) * 4;
          let integ = this.cellOK[c] ? this.integ[c] : 0;
          if (this.mendT > 0 && integ < 0.5) integ = this.mendT * this.mendT;
          data[o] = Math.round(integ * 255);
          data[o + 1] = Math.round(this.ladder[c] * (this.mendT > 0 ? 1 - this.mendT : 1) * 255);
          data[o + 2] = this.tearable[c] ? 255 : 0;
          data[o + 3] = 255;
        }
      }
      this.tex[s].needsUpdate = true;
    }
  }

  // ----------------------------------------------------------------- grab
  /** pinch the fabric around a body vertex; returns false when there is nothing to hold */
  grabAt(v0: number, point: number[]): boolean {
    if (this.pinned[v0] || this.dead[v0] || !this.inRange[v0] || this.mendT > 0) return false;
    this.wakeRing(v0, 11);
    this.grabIds = [];
    this.grabOff = [];
    const st = ++this.stamp;
    let frontier = [v0];
    this.pStamp[v0] = st;
    const cc = this.body.cellCorner;
    const cand: number[] = [v0];
    for (let r = 0; r < 2; r++) {
      const next: number[] = [];
      for (const v of frontier) for (let k = 0; k < 4; k++) {
        const c = this.vCells[v * 4 + k];
        if (c < 0) continue;
        for (let q = 0; q < 4; q++) {
          const u = cc[c * 4 + q];
          if (this.pStamp[u] === st) continue;
          this.pStamp[u] = st;
          next.push(u); cand.push(u);
        }
      }
      frontier = next;
    }
    for (const u of cand) {
      if (!this.awake[u]) continue;
      const dx = this.pos[u * 3] - point[0], dy = this.pos[u * 3 + 1] - point[1], dz = this.pos[u * 3 + 2] - point[2];
      if (u !== v0 && Math.hypot(dx, dy, dz) > 0.016) continue;
      this.grabIds.push(u);
      this.grabOff.push(dx, dy, dz);
      this.grabbed[u] = 1;
      this.w[u] = 0;
    }
    this.grabT = this.grabPrevT = this.grabNext = [point[0], point[1], point[2]];
    this.quiet = 0;
    return this.grabIds.length > 0;
  }

  moveGrab(target: number[]) {
    this.grabNext = [target[0], target[1], target[2]];
  }

  release() {
    if (this.grabIds.length === 0) return;
    for (const u of this.grabIds) {
      this.grabbed[u] = 0;
      if (this.awake[u]) { this.w[u] = 1; this.vel[u * 3] = this.vel[u * 3 + 1] = this.vel[u * 3 + 2] = 0; }
    }
    this.grabIds = [];
    this.evSnap++;
    this.quiet = 0;
  }

  get grabbing() {
    return this.grabIds.length > 0;
  }

  /** once the pinched scrap has torn free of the garment, drop it */
  private checkGrabDetached() {
    if (this.grabIds.length === 0) return;
    const cc = this.body.cellCorner;
    let bridges = 0;
    const scrap: number[] = [];
    const st = ++this.stamp;
    for (const u of this.grabIds) {
      for (let k = 0; k < 4; k++) {
        const c = this.vCells[u * 4 + k];
        if (c < 0 || this.cStamp[c] === st || this.integ[c] < 0.5) continue;
        this.cStamp[c] = st;
        let allG = true;
        for (let q = 0; q < 4; q++) if (!this.grabbed[cc[c * 4 + q]]) allG = false;
        if (allG) scrap.push(c);
        else bridges++;
      }
    }
    this.listsDirty = true; // cStamp was reused
    if (bridges > 0) return;
    for (const c of scrap) this.destroyCell(c, false);
    this.release();
  }

  // ---------------------------------------------------------- undo / mend
  snapshot(): HosSnapshot {
    this.sleepAll();
    return {
      integ: this.integ.slice(), ladder: this.ladder.slice(), off: this.off.slice(),
      hasOff: this.hasOff.slice(), track: this.track.slice(), dead: this.dead.slice(),
    };
  }

  restore(s: HosSnapshot) {
    this.release();
    this.evSnap = 0;
    this.awake.fill(0); this.w.fill(0);
    this.nAwake = this.nActive = this.nBoundary = 0;
    this.integ.set(s.integ); this.ladder.set(s.ladder); this.off.set(s.off);
    this.hasOff.set(s.hasOff); this.track.set(s.track); this.dead.set(s.dead);
    this.runs = [];
    this.mendT = 0;
    this.texDirty = true;
  }

  get damaged(): boolean {
    for (let c = 0; c < this.nCells; c++) if (this.cellOK[c] && (this.integ[c] < 0.5 || this.ladder[c] > 0.5)) return true;
    return false;
  }

  /** knit the holes closed again */
  mend() {
    if (this.mendT > 0) return;
    this.release();
    this.sleepAll();
    this.runs = [];
    this.mendT = 0.0001;
  }

  private stepMend(dt: number) {
    this.mendT = Math.min(1, this.mendT + dt / 0.9);
    const k = Math.min(1, dt * 7);
    for (let v = 0; v < this.n; v++) {
      if (!this.hasOff[v]) continue;
      const o = v * 3;
      this.off[o] *= 1 - k; this.off[o + 1] *= 1 - k;
      this.off[o + 2] += (H0 - this.off[o + 2]) * k;
    }
    this.texDirty = true;
    if (this.mendT >= 1) {
      this.mendT = 0;
      this.integ.fill(1);
      this.ladder.fill(0);
      this.dead.fill(0);
      this.hasOff.fill(0);
      for (let v = 0; v < this.n; v++) { this.track[v] = v; this.off[v * 3] = 0; this.off[v * 3 + 1] = 0; this.off[v * 3 + 2] = H0; }
    }
  }

  // ------------------------------------------------------------- queries
  cellIntact(c: number): boolean {
    return this.cellOK[c] === 1 && this.integ[c] > 0.5;
  }

  /** debug / scripted damage: punch a hole of the given radius (in cells) */
  punch(side: number, i: number, j: number, radius = 1) {
    for (let dj = -radius; dj <= radius; dj++) for (let di = -radius; di <= radius; di++) {
      if (di * di + dj * dj > radius * radius + 0.5) continue;
      const c = this.body.cellId(side, ((i + di) % NU + NU) % NU, j + dj);
      if (this.cellOK[c] && this.tearable[c]) this.destroyCell(c, di === 0);
    }
  }

  get holeCount(): number {
    let n = 0;
    for (let c = 0; c < this.nCells; c++) if (this.cellOK[c] && this.integ[c] < 0.5) n++;
    return n;
  }
}
