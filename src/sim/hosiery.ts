import * as THREE from 'three';
import { BodyMesh, NU, NR, J_FAN, J_FOOT, J_WEB } from '../body/bodyMesh';
import { Y_WAIST } from './skirt';

/** wales around one leg: the needles of the machine that knitted it */
export const WALES = 400;
/** how many ladders one wale of one leg can carry */
export const LADDERS = 2;
/** wales to a column of the mesh, on average */
const WPC = WALES / NU;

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
/** a wale that has run lies this many times as wide as it was knitted: its stitches are floats now */
const LADDER_SLACK = 2.2;
const SV_STRETCH = 1.2;
/** rows either way over which the slack of the knit along the leg is taken: about so far, metres */
const SPAN = 4, SPAN_LONG = 0.022;
/**
 * Over the instep the rows of the mesh fan out from one line, to go round the heel: there a dozen of them lie
 * within 10 mm, and when the foot points they take most of the bend. Told row by row, the knit there would be
 * drawn out to eight times its area, and gone from sight: a pale patch across the ankle. But a knit slides over
 * the skin until it is as taut here as there. So about the ankle, between the first and the last of these rows
 * (and wholly from the second to the third), its area is a mean over SPAN_LONG of the wale either way.
 */
const ANKLE = [J_FAN - 14, J_FAN - 6, J_FOOT + 4, J_FOOT + 10], ANKLES = ANKLE[3] - ANKLE[0];
/** outside of them SPAN_LONG is fewer rows than this */
const BEYOND = 6;
/** rest-pose height of the top edge of the tights: under the skirt's waistband */
export const Y_TOP = Y_WAIST + 0.028;
/** edges shorter than this on the body are measured as if they had this length when judging a tear */
const MIN_EDGE = 0.0015;
const MAX_AWAKE = 9000;
/**
 * How whole the cells of the mesh must be around a stitch for it to hold (knitAt in render/shade.ts). A hole is
 * wider than the cells that are gone: the knit ends on the cells that are left, which have drawn back from the
 * hole, not on those that have been pulled open into it. (Within a cell that is gone the wholeness around stays
 * under three quarters.)
 */
export const KNIT_EDGE = 0.86;
/** how long it takes to mend the tights, seconds, and after which share of that the last hole has closed */
const MEND = 0.9, CLOSED = 0.88;
/** how much deeper a cell counts for every cell it is nearer to where its hole closes last: so the hole narrows to a point there, and no part of it closes all at once */
const TILT = 0.35;

export interface HosSnapshot {
  integ: Float32Array;
  ladder: Float32Array;
  ladders: Float32Array;
  off: Float32Array;
  hasOff: Uint8Array;
  track: Int32Array;
  dead: Uint8Array;
  awake: Int32Array;
}

/** a ladder that is still running: the head of it */
interface Run {
  side: number;
  /** its first wale, and how many wales wide it is */
  wale: number;
  width: number;
  /** where each of its wales is kept in the table of ladders */
  slots: number[];
  /** the row and column of cells its head is in, and which way along the leg it runs */
  row: number;
  col: number;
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
  /** where the knit lay when the last step began (for pictures between two steps) */
  get was(): Float32Array { return this.bPrev; }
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
  /** per cell: how many of its wales have run */
  ladder: Float32Array;
  /**
   * The ladders, wale by wale: for each leg LADDERS rows of WALES entries, each one stretch of
   * a wale that has run: from which row of the mesh to which (cells and fractions of them), four
   * times the width of the ladder it belongs to plus the number of its wales that lie before
   * this one, and how plainly it shows (it fades while the tights are mended). No entry: width 0.
   */
  ladders: Float32Array;
  ladderTex: THREE.DataTexture;
  private laddersDirty = false;
  /** what the last refresh of the damage textures took, ms */
  texMs = 0;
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

  /** per vertex: area of the knit now over its area off the body */
  stretch: Float32Array;
  /**
   * per vertex: length of the knit along the leg now over its length on the body at rest, taken
   * over a few rows either way (a knit that has gone slack does not stay slack in one place)
   */
  lengthwise: Float32Array;
  /** per vertex: metres of knit down its wale from the row of the crotch to here, as it lies now */
  along: Float32Array;
  /** the same on the body at rest */
  private along0: Float32Array;
  /** the vertex SPAN rows up the wale of each vertex, and the one as far down */
  private spanUp: Int32Array;
  private spanDn: Int32Array;
  private sumNow: Float32Array;
  private sumRest: Float32Array;
  /** for the vertices about the ankle (ANKLE), row by row: where on their wale the mean begins and where it ends, in rows */
  private readonly evenFrom = new Float32Array(2 * NU * ANKLES);
  private readonly evenTo = new Float32Array(2 * NU * ANKLES);
  /** down one wale past the ankle: how much knit there is from the first of the rows to the middle of each, as it lies and as it was made */
  private readonly upTo = [new Float64Array(ANKLES + 2 * BEYOND), new Float64Array(ANKLES + 2 * BEYOND)];

  tex: [THREE.DataTexture, THREE.DataTexture];
  private texData: [Uint8Array, Uint8Array];
  private texDirty = true;
  /** the sums of what the knit was made for (updateStretch) are to be taken again */
  private restStale = true;
  /** whose turn it is to be measured (updateStretch), and which measure a body that has stopped is still owed */
  private stretchTurn = 0;
  private stretchOwed = 0;

  private runs: Run[] = [];
  private runClock = 0;
  /** metres from one wale to the next on the body at rest, row by row, and the rows a ladder may reach */
  private walePitch = new Float32Array(NR);
  private jLo = 0;
  private jHi = 0;
  private quiet = 0;
  private awakeAge = 0;
  /** how much of the mend is done, 0..1 (0: nothing is being mended) */
  private mendT = 0;
  /** the tights as they are with nothing torn and nothing pulled out of its place */
  private readonly snap0: HosSnapshot;
  /** what it closes: the cells of every hole, how deep in the hole each of them lies, and how deep the hole is (planMend) */
  private holes: { cells: number[]; deep: number[]; most: number }[] = [];
  /** the cells that are whole, but had been pulled away from where they belong when it began */
  private slid: number[] = [];
  /** how whole each cell of a hole is by now, and by how much the knit around the holes is more than whole (stepMend) */
  private shut: Float32Array;
  private over = 0;
  private floatT: Uint8Array;

  // grab
  private grabIds: number[] = [];
  private grabOff: number[] = [];
  private grabSkin: number[] = [];
  private grabT = [0, 0, 0];
  private grabPrevT = [0, 0, 0];
  private grabNext = [0, 0, 0];
  /**
   * The pinch, for whoever draws the knit: pulled by a pinch the knit is drawn tight along the
   * lines that run out from the fingers and gathers between them, and for a few seconds after it
   * is let go it has not yet lain flat again. (The folds are too fine for the mesh: they are
   * drawn, not simulated.)
   */
  readonly pinch = {
    /** where it is, as the place on the body at rest that the knit there was made for; and how far it is pulled, 0..1 */
    at: new THREE.Vector4(0, 0, 0, 0),
    /** the normal of the body there and two ways across it, at rest */
    n: new THREE.Vector3(0, 0, 1),
    u: new THREE.Vector3(1, 0, 0),
    v: new THREE.Vector3(0, 1, 0),
    /** which way it is dragged over the body, along u and v (shorter the more it is lifted straight off); and the leg */
    dir: new THREE.Vector3(),
    /** the vertex of the body under it, and how far the knit is pulled from there (metres, in the world) */
    vertex: -1,
    pull: [0, 0, 0],
  };
  private pinchV0 = -1;
  private pinchBase = [0, 0, 0];

  // events
  evTears = 0;
  evLadder = 0;
  evSnap = 0;
  evStrain = 0;
  evSlide = 0;
  evPanX = 0;
  /** set when the fabric was damaged during the current step */
  evDamaged = false;
  /** set when the current step was the last of a mend */
  evMended = false;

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
    this.lengthwise = new Float32Array(n).fill(1);
    this.sumNow = new Float32Array(n);
    this.sumRest = new Float32Array(n);
    this.along = new Float32Array(n);
    this.along0 = new Float32Array(n);
    this.spanUp = new Int32Array(n);
    this.spanDn = new Int32Array(n);
    this.awakeList = new Int32Array(n);
    this.boundary = new Int32Array(n);
    this.bTarget = new Float32Array(n * 3);
    this.pStamp = new Int32Array(n);
    this.floatT = new Uint8Array(n);

    const nc = (this.nCells = body.nCells);
    this.cellOK = new Uint8Array(nc);
    this.integ = new Float32Array(nc).fill(1);
    this.shut = new Float32Array(nc);
    this.ladder = new Float32Array(nc);
    this.ladders = new Float32Array(WALES * 2 * LADDERS * 4);
    this.ladderTex = new THREE.DataTexture(this.ladders, WALES, 2 * LADDERS, THREE.RGBAFormat, THREE.FloatType);
    this.ladderTex.magFilter = this.ladderTex.minFilter = THREE.NearestFilter;
    this.ladderTex.generateMipmaps = false;
    this.ladderTex.colorSpace = THREE.NoColorSpace;
    this.ladderTex.needsUpdate = true;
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
    while (body.rest[body.vid(0, NU / 2, jTop) * 3 + 1] > Y_TOP) jTop++;
    this.jTop = jTop;
    const jLo = body.jCrotch + 3;
    const jHi = J_WEB - 1; // over the toes the fabric stays put
    this.jLo = jLo; this.jHi = jHi;
    for (let j = body.jCrotch; j < NR; j++) {
      let girth = 0;
      for (let i = 0; i < NU; i++) {
        const a = body.vid(0, i, j) * 3, b = body.vid(0, (i + 1) % NU, j) * 3, G = body.gRest;
        girth += Math.hypot(G[a] - G[b], G[a + 1] - G[b + 1], G[a + 2] - G[b + 2]);
      }
      this.walePitch[j] = girth / WALES;
    }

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
    this.measureAlong(body.gRest, this.along0);
    for (let v = 0; v < n; v++) {
      const j = body.rowOf[v], a = this.along0;
      let up = Math.min(SPAN, Math.max(0, j - jTop)), dn = SPAN;
      if (j > ANKLE[0] && j < ANKLE[3]) {
        // (where the rows lie close, as many of them as it takes)
        while (a[v] - a[this.nb(v, 0, -up)] < SPAN_LONG) up++;
        while (a[this.nb(v, 0, dn)] - a[v] < SPAN_LONG) dn++;
        // the row, and how far it is on to the next, so many metres down the wale from here
        const at = (far: number) => {
          let r = -up;
          while (a[this.nb(v, 0, r + 1)] - a[v] < far) r++;
          const p = a[this.nb(v, 0, r)] - a[v], q = a[this.nb(v, 0, r + 1)] - a[v];
          return j + r + (far - p) / (q - p);
        };
        // (the last column of all is the seam up the back of the body: on the leg it is the first one once more)
        const k = (body.sideOf[v] * NU + body.colOf[v]) * ANKLES + j - ANKLE[0];
        if (body.colOf[v] < NU) { this.evenFrom[k] = at(-SPAN_LONG); this.evenTo[k] = at(SPAN_LONG); }
      }
      this.spanUp[v] = this.nb(v, 0, -up);
      this.spanDn[v] = this.nb(v, 0, dn);
    }
    this.followSkin();
    this.updateStretch(3);
    this.updateTextures();
    this.snap0 = this.snapshot();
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

  /** express a particle's world position as offsets in its tracked skin frame (no lower over the skin than `least`) */
  private storeOffsets(v: number, off = this.off, hasOff = this.hasOff, least = H0) {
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
    off[v3] = a; off[v3 + 1] = b; off[v3 + 2] = Math.max(least, c);
    hasOff[v] = Math.abs(a) + Math.abs(b) > 0.012 || c > H0 + 3e-5 || k !== v ? 1 : 0;
    if (!hasOff[v]) { off[v3] = 0; off[v3 + 1] = 0; off[v3 + 2] = H0; }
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
  /** `moved`: whether the body under the knit has moved since the last step */
  step(dt: number, moved = true) {
    this.evStrain = 0;
    this.evSlide = 0;
    this.evDamaged = this.evMended = false;
    this.bPrev.set(this.pos);
    this.followSkin();
    const busy = moved || this.nAwake > 0 || this.mendT > 0 || this.texDirty;
    if (this.mendT > 0) this.stepMend(dt);

    if (this.nAwake > 0) {
      if (this.listsDirty) this.rebuildLists();
      if (this.grabbing) this.reach();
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
    this.stepPinch(dt);
    if (this.listsDirty) this.rebuildLists();
    this.updateNormals();
    // (a knit that lies still on a body that stands still is stretched as it was)
    // How it is stretched only shows in how it is drawn. While the body alone moves under it,
    // the two measures of that are taken in turns, one in a step; whichever is left behind
    // when the body stops is caught up with in the step after.
    if (this.texDirty || this.nAwake > 0) {
      this.updateStretch(3);
      this.stretchOwed = 0;
    } else if (busy) {
      const turn = 1 + (this.stretchTurn++ & 1);
      this.updateStretch(turn);
      this.stretchOwed = 3 - turn;
    } else if (this.stretchOwed !== 0) {
      this.updateStretch(this.stretchOwed);
      this.stretchOwed = 0;
    }
    if (this.texDirty || this.laddersDirty) this.updateTextures();
  }

  /**
   * A drag toward the middle of the screen can take the fingers into the side of a leg.
   * The held points have zero inverse mass, so move the whole pinch out of their skin
   * planes before solving the knit. Keep the pointer's target for the next step.
   */
  private reach() {
    const S = this.body.gPos, N = this.body.gNrm;
    let [x, y, z] = this.grabNext;
    // Start on the skin where the fingers landed: starting from the last correction
    // lets the hand creep around a bend even with a stationary pointer. Then check
    // the skin it has slid to, which can face another way at the bend of the ankle.
    for (let pass = 0; pass < 2; pass++) {
      for (let g = 0; g < this.grabIds.length; g++) {
        const v = this.grabIds[g], o = g * 3;
        if (this.dead[v]) continue;
        const px = x + this.grabOff[o], py = y + this.grabOff[o + 1], pz = z + this.grabOff[o + 2];
        const start = this.grabSkin[g];
        const t = 3 * (pass === 0 ? start : this.closestSkin(start, px, py, pz, 12));
        const nx = N[t], ny = N[t + 1], nz = N[t + 2];
        const depth = H0 - ((px - S[t]) * nx + (py - S[t + 1]) * ny + (pz - S[t + 2]) * nz);
        if (depth > 0) { x += depth * nx; y += depth * ny; z += depth * nz; }
      }
    }
    this.grabPrevT = this.grabT;
    this.grabT = [x, y, z];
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
      const lad = this.ladder[c];
      if (lad > 0) {
        // the wales that have run are floats now, nearly slack: the cell is that much wider
        const share = Math.min(1, lad / WPC), wide = 1 + share * (LADDER_SLACK - 1), lock = LOCK + share * 0.9;
        this.spring(a, b, rest[c4] * wide, bl[c4] * lock, ALPHA_U);
        this.spring(d, e, rest[c4 + 1] * wide, bl[c4 + 1] * lock, ALPHA_U);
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

  private closestSkin(t: number, x: number, y: number, z: number, steps: number) {
    const S = this.body.gPos, b = this.body;
    const jMin = b.jCrotch + 1, jMax = NR - 3;
    for (let it = 0; it < steps; it++) {
      let best = t, t3 = t * 3;
      let bd = (x - S[t3]) ** 2 + (y - S[t3 + 1]) ** 2 + (z - S[t3 + 2]) ** 2;
      for (let q = 0; q < 4; q++) {
        const u = this.nb(t, q === 0 ? -1 : q === 1 ? 1 : 0, q === 2 ? -1 : q === 3 ? 1 : 0);
        const j = b.rowOf[u];
        if (j < jMin || j > jMax) continue;
        const u3 = u * 3;
        const dd = (x - S[u3]) ** 2 + (y - S[u3 + 1]) ** 2 + (z - S[u3 + 2]) ** 2;
        if (dd < bd) { bd = dd; best = u; }
      }
      if (best === t) break;
      t = best;
    }
    return t;
  }

  /** keep each awake particle attached to the closest skin vertex */
  private updateTracking() {
    const P = this.pos;
    for (let k = 0; k < this.nAwake; k++) {
      const v = this.awakeList[k], o = v * 3;
      if (!this.awake[v]) continue;
      this.track[v] = this.closestSkin(this.track[v], P[o], P[o + 1], P[o + 2], 3);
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
        if (Math.random() < 0.82) this.startRun(c, dir, 2 + Math.floor(reach * Math.pow(Math.random(), 1.6)));
      }
    }
  }

  /** how far around the leg (0..1 along its row) the vertex in column i of row j lies */
  private layAt(s: number, i: number, j: number): number {
    return this.body.rLay[((s * NR + j) * (NU + 1) + i) * 2];
  }

  /**
   * The column of the row of cells j that a wale runs through. (The columns of the mesh do not
   * follow the wales: around the leg a wale keeps its share of the girth, a column its bearing.)
   */
  private colOfWale(s: number, j: number, lay: number, hint: number): number {
    const edge = (i: number) => 0.5 * (this.layAt(s, i, j) + this.layAt(s, i, j + 1));
    let i = Math.min(NU - 1, Math.max(0, hint));
    while (i > 0 && lay < edge(i)) i--;
    while (i < NU - 1 && lay >= edge(i + 1)) i++;
    return i;
  }

  /** where in the table a wale keeps the ladder that crosses a row, or -1; with free: a place for a new one */
  private ladderSlot(s: number, wale: number, row: number, free = false): number {
    for (let k = 0; k < LADDERS; k++) {
      const o = ((s * LADDERS + k) * WALES + wale) * 4, L = this.ladders;
      if (free ? L[o + 2] === 0 : L[o + 2] > 0 && row >= L[o] && row < L[o + 1]) return o;
    }
    return -1;
  }

  /** a stitch has broken at the edge of the cell c: one to three of its wales begin to run from there */
  private startRun(c: number, dir: number, budget: number) {
    const rows = NR - 1;
    const side = c >= rows * NU ? 1 : 0, r = c - side * rows * NU, j = (r / NU) | 0, i = r % NU;
    // the wales that lie wholly in the cell, at the edge the ladder leaves it by
    const je = dir > 0 ? j + 1 : j;
    const w0 = Math.ceil(this.layAt(side, i, je) * WALES), w1 = Math.floor(this.layAt(side, i + 1, je) * WALES);
    if (w1 - w0 < 1) return;
    // A ladder is a wale or two wide, three on a fine ankle: never more than two millimetres
    // of leg, at the widest place it may come to. (A wale that has run lies wider than it was
    // knitted, and makes room for itself: see LADDER_SLACK.)
    let pitch = 0;
    for (let k = 0, jj = je; k <= budget && jj >= this.jLo && jj <= this.jHi; k++, jj += dir) pitch = Math.max(pitch, this.walePitch[jj]);
    let most = 1;
    while (most < 3 && (most + 1) * pitch * (1 + (most + 1) * (LADDER_SLACK - 1) / WPC) <= 0.002) most++;
    const roll = Math.random();
    const width = Math.min(w1 - w0, most, roll < 0.6 ? 1 : roll < 0.9 ? 2 : 3);
    const wale = w0 + Math.floor(Math.random() * (w1 - w0 - width + 1));
    const slots: number[] = [];
    for (let k = 0; k < width; k++) {
      // (not where one runs already)
      if (this.ladderSlot(side, wale + k, je + (dir > 0 ? 0.5 : -0.5)) >= 0) return;
      const o = this.ladderSlot(side, wale + k, 0, true);
      if (o < 0) return;
      slots.push(o);
    }
    // it begins in the middle of the cell that is gone, so that no knit is left between the two
    for (let k = 0; k < width; k++) {
      const o = slots[k], L = this.ladders;
      L[o] = dir > 0 ? j + 0.5 : j; L[o + 1] = dir > 0 ? j + 1 : j + 0.5;
      L[o + 2] = 4 * width + k; L[o + 3] = 1;
    }
    this.laddersDirty = true;
    this.runs.push({ side, wale, width, slots, row: j, col: i, dir, budget });
  }

  /** ladders: a broken stitch unravels along its wale, a row of cells at every tick */
  private advanceRuns(dt: number) {
    if (this.runs.length === 0) return;
    this.runClock += dt;
    const tick = 0.016, rows = NR - 1, L = this.ladders;
    while (this.runClock >= tick) {
      this.runClock -= tick;
      for (let r = this.runs.length - 1; r >= 0; r--) {
        const run = this.runs[r];
        const j = run.row + run.dir;
        let nx = -1, col = run.col;
        if (run.budget > 0 && j >= 0 && j < rows) {
          col = this.colOfWale(run.side, j, (run.wale + run.width / 2) / WALES, run.col);
          nx = (run.side * rows + j) * NU + col;
          if (!this.cellOK[nx] || !this.tearable[nx] || this.integ[nx] < 0.5) nx = -1;
          // (it ends where it meets a ladder that is there already)
          for (let k = 0; k < run.width && nx >= 0; k++) {
            const o = this.ladderSlot(run.side, run.wale + k, j + 0.5);
            if (o >= 0 && o !== run.slots[k]) nx = -1;
          }
        }
        if (nx < 0) {
          this.runs.splice(r, 1);
          continue;
        }
        this.ladder[nx] = Math.min(WPC, this.ladder[nx] + run.width);
        for (const o of run.slots) {
          if (run.dir > 0) L[o + 1] = j + 1;
          else L[o] = j;
        }
        run.row = j;
        run.col = col;
        run.budget--;
        this.texDirty = true;
        this.laddersDirty = true;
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

  /**
   * How far down its wale every vertex lies, over the surface P, counted from the row of the
   * crotch (up from there it is negative). Where the knit is gone the wale is taken to run on
   * as it lay on the body.
   */
  private measureAlong(P: Float32Array, out: Float32Array) {
    const cc = this.body.cellCorner, len0 = this.bodyLen, ok = this.cellOK;
    const rows = NR - 1, jRef = this.body.jCrotch;
    for (let s = 0; s < 2; s++) {
      for (let j = jRef; j < rows; j++) {
        for (let c = (s * rows + j) * NU, end = c + NU; c < end; c++) {
          const a = cc[c * 4], d = cc[c * 4 + 2], a3 = a * 3, d3 = d * 3;
          // (the root of the squares, not Math.hypot: that one takes ten times as long, for cases that do not come up here)
          const x = P[d3] - P[a3], y = P[d3 + 1] - P[a3 + 1], z = P[d3 + 2] - P[a3 + 2];
          out[d] = out[a] + (ok[c] ? Math.sqrt(x * x + y * y + z * z) : len0[c * 4 + 2]);
        }
      }
      for (let j = jRef - 1; j >= 0; j--) {
        for (let c = (s * rows + j) * NU, end = c + NU; c < end; c++) {
          const a = cc[c * 4], b = cc[c * 4 + 1], d = cc[c * 4 + 2], e = cc[c * 4 + 3];
          const a3 = a * 3, b3 = b * 3, d3 = d * 3, e3 = e * 3;
          const x = P[d3] - P[a3], y = P[d3 + 1] - P[a3 + 1], z = P[d3 + 2] - P[a3 + 2];
          const u = P[e3] - P[b3], v = P[e3 + 1] - P[b3 + 1], w = P[e3 + 2] - P[b3 + 2];
          out[a] = out[d] - (ok[c] ? Math.sqrt(x * x + y * y + z * z) : len0[c * 4 + 2]);
          out[b] = out[e] - (ok[c] ? Math.sqrt(u * u + v * v + w * w) : len0[c * 4 + 3]);
        }
      }
    }
  }

  /** how the knit is stretched: `what` 1 its area, 2 its length down the wales, 3 both */
  private updateStretch(what: number) {
    const P = this.pos, cc = this.body.cellCorner;
    const { sumNow, sumRest, along, along0, spanUp, spanDn } = this;
    if (what & 2) {
      this.measureAlong(P, along);
      for (let v = 0; v < this.n; v++) {
        const up = spanUp[v], dn = spanDn[v], l0 = along0[dn] - along0[up];
        if (l0 > 1e-6) this.lengthwise[v] = (along[dn] - along[up]) / l0;
      }
    }
    if (!(what & 1)) return;
    // (what the knit was made for there changes only with the damage)
    const fresh = this.texDirty || this.restStale;
    this.restStale = false;
    sumNow.fill(0);
    if (fresh) sumRest.fill(0);
    for (let c = 0; c < this.nCells; c++) {
      // (a hole is not knit pulled thin: what has opened does not count)
      if (!this.cellOK[c] || this.integ[c] < 0.5) continue;
      const a = cc[c * 4], b = cc[c * 4 + 1], d = cc[c * 4 + 2], e = cc[c * 4 + 3];
      const a3 = a * 3, b3 = b * 3, d3 = d * 3, e3 = e * 3;
      const ux = P[e3] - P[a3], uy = P[e3 + 1] - P[a3 + 1], uz = P[e3 + 2] - P[a3 + 2];
      const vx = P[b3] - P[d3], vy = P[b3 + 1] - P[d3 + 1], vz = P[b3 + 2] - P[d3 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const area = 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz);
      sumNow[a] += area; sumNow[b] += area; sumNow[d] += area; sumNow[e] += area;
      if (fresh) { const g = this.garmentArea[c]; sumRest[a] += g; sumRest[b] += g; sumRest[d] += g; sumRest[e] += g; }
    }
    if (this.mendT > 0) this.countMended();
    for (let v = 0; v < this.n; v++) if (sumRest[v] > 0) this.stretch[v] = sumNow[v] / sumRest[v];
    this.evenAnkles();
  }

  /**
   * While the tights are mended the knit soon counts for the stretch as it is going to lie: what closes a hole
   * is as wide as the skin it was made for, however far the edge of the hole is still pulled out, and what
   * the pull has crowded together (or folded over) along that edge is no denser than the rest of the knit.
   */
  private countMended() {
    const S = this.body.gPos, N = this.body.gNrm, P = this.pos, cc = this.body.cellCorner, { over, sumNow, sumRest } = this;
    const area = (c: number, at: (o: number) => number) => {
      const a = cc[c * 4] * 3, b = cc[c * 4 + 1] * 3, d = cc[c * 4 + 2] * 3, e = cc[c * 4 + 3] * 3;
      const ux = at(e) - at(a), uy = at(e + 1) - at(a + 1), uz = at(e + 2) - at(a + 2);
      const vx = at(b) - at(d), vy = at(b + 1) - at(d + 1), vz = at(b + 2) - at(d + 2);
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      return 0.5 * Math.sqrt(nx * nx + ny * ny + nz * nz);
    };
    const home = (o: number) => S[o] + H0 * N[o], lies = (o: number) => P[o];
    const count = (c: number, now: number, made: number) => { for (let q = 0; q < 4; q++) { const v = cc[c * 4 + q]; sumNow[v] += now; sumRest[v] += made; } };
    for (const { cells } of this.holes) for (const c of cells) count(c, over * area(c, home), over * this.garmentArea[c]);
    for (const c of this.slid) count(c, over * (area(c, home) - area(c, lies)), 0);
  }

  /** about the ankles: the area of the knit as a mean over some way of its wale (see ANKLE) */
  private evenAnkles() {
    const { sumNow, sumRest, evenFrom, evenTo, stretch } = this, [now, rest] = this.upTo, first = ANKLE[0] - BEYOND;
    for (let w = 0; w < 2 * NU; w++) {
      const v0 = (w < NU ? 0 : NR * NU) + (w % NU);
      let a = 0, b = 0;
      for (let r = 0, v = v0 + first * NU; r < now.length; r++, v += NU) {
        now[r] = a + 0.5 * sumNow[v]; a += sumNow[v];
        rest[r] = b + 0.5 * sumRest[v]; b += sumRest[v];
      }
      for (let r = 1, k = w * ANKLES + 1, v = v0 + (ANKLE[0] + 1) * NU; r < ANKLES; r++, k++, v += NU) {
        const p = evenFrom[k] - first, q = evenTo[k] - first, i = p | 0, h = q | 0, t = p - i, u = q - h;
        const made = rest[h] + (rest[h + 1] - rest[h]) * u - rest[i] - (rest[i + 1] - rest[i]) * t;
        if (made <= 0 || sumRest[v] <= 0) continue;
        const lies = now[h] + (now[h + 1] - now[h]) * u - now[i] - (now[i + 1] - now[i]) * t;
        stretch[v] += (lies / made - stretch[v]) * Math.min(1, r / (ANKLE[1] - ANKLE[0]), (ANKLES - r) / (ANKLE[3] - ANKLE[2]));
      }
    }
  }

  /**
   * What the shaders read of the damage (KNIT_PARS in render/shade.ts): per cell how whole it is,
   * how many of its wales have run and whether a hole is next to it, and the table of the ladders.
   * While the tights are mended the knit is more than whole (stepMend), by as much as the last of
   * the four numbers says, and the first is a share of that.
   */
  private updateTextures() {
    if (this.texDirty) this.restStale = true;
    const t0 = performance.now();
    this.texDirty = false;
    const rows = NR - 1, { shut } = this;
    const mending = this.mendT > 0, fade = mending ? 1 - this.mendT : 1;
    const over = mending ? Math.round(this.over * 255) : 0, one = 255 / (1 + over / 255);
    for (let s = 0; s < 2; s++) {
      const data = this.texData[s];
      for (let c = s * rows * NU, o = 0, end = c + rows * NU; c < end; c++, o += 4) {
        const whole = this.cellOK[c] ? this.integ[c] : 0;
        data[o] = whole > 0.5 ? 255 : mending ? Math.min(255, Math.round(shut[c] * one)) : 0;
        data[o + 1] = Math.min(255, Math.round(this.ladder[c] * fade * 31.875));
        data[o + 2] = this.cellOK[c] ? 0 : 255;
        data[o + 3] = over;
      }
      // what lies beside a hole is drawn with more care than the rest: mark it
      for (let j = 0, c = s * rows * NU; j < rows; j++) {
        for (let i = 0; i < NU; i++, c++) {
          if (!this.cellOK[c] || this.integ[c] > 0.5) continue;
          for (let jj = Math.max(0, j - 1), je = Math.min(rows - 1, j + 1); jj <= je; jj++) {
            for (let di = -1; di <= 1; di++) data[(jj * NU + ((i + di + NU) % NU)) * 4 + 2] = 255;
          }
        }
      }
      this.tex[s].needsUpdate = true;
    }
    if (this.laddersDirty) {
      this.laddersDirty = false;
      this.ladderTex.needsUpdate = true;
    }
    this.texMs = performance.now() - t0;
  }

  // ----------------------------------------------------------------- grab
  /** pinch the fabric around a body vertex; returns false when there is nothing to hold */
  grabAt(v0: number, point: number[]): boolean {
    if (this.pinned[v0] || this.dead[v0] || !this.inRange[v0] || this.mendT > 0) return false;
    this.wakeRing(v0, 11);
    this.grabIds = [];
    this.grabOff = [];
    this.grabSkin = [];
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
      this.grabSkin.push(this.track[u]);
      this.grabbed[u] = 1;
      this.w[u] = 0;
    }
    this.grabT = this.grabPrevT = this.grabNext = [point[0], point[1], point[2]];
    this.quiet = 0;
    if (this.grabIds.length === 0) return false;
    this.startPinch(v0, point);
    return true;
  }

  private startPinch(v0: number, point: number[]) {
    const b = this.body, R = b.rest, RN = b.restN, p = this.pinch;
    // the middle of what is held
    let x = 0, y = 0, z = 0, nx = 0, ny = 0, nz = 0;
    for (const u of this.grabIds) {
      x += R[u * 3]; y += R[u * 3 + 1]; z += R[u * 3 + 2];
      nx += RN[u * 3]; ny += RN[u * 3 + 1]; nz += RN[u * 3 + 2];
    }
    const k = 1 / this.grabIds.length;
    p.at.set(x * k, y * k, z * k, 0);
    p.n.set(nx, ny, nz).normalize();
    // across the body: toward the next column of the mesh
    const s = b.sideOf[v0], i = b.colOf[v0], j = b.rowOf[v0];
    const va = b.vid(s, (i + 1) % NU, j) * 3, vb = b.vid(s, (i + NU - 1) % NU, j) * 3;
    p.u.set(R[va] - R[vb], R[va + 1] - R[vb + 1], R[va + 2] - R[vb + 2]);
    p.u.addScaledVector(p.n, -p.u.dot(p.n)).normalize();
    p.v.crossVectors(p.n, p.u);
    p.dir.set(0, 0, s);
    this.pinchV0 = v0;
    // (counted from the skin it was made for: dragged over the leg, the knit slides)
    const t = v0 * 3, S = b.gPos;
    this.pinchBase = [point[0] - S[t], point[1] - S[t + 1], point[2] - S[t + 2]];
  }

  /** how far the pinch is pulled, and which way; let go, the folds it left take a few seconds to lie flat */
  private stepPinch(dt: number) {
    const p = this.pinch;
    if (this.grabIds.length === 0) {
      p.vertex = -1;
      if (p.at.w > 0) {
        p.at.w *= Math.exp(-dt / 1.1);
        if (p.at.w < 0.01) p.at.w = 0;
      }
      return;
    }
    const b = this.body, S = b.gPos, N = b.gNrm, v0 = this.pinchV0, t = v0 * 3;
    const dx = this.grabT[0] - S[t] - this.pinchBase[0], dy = this.grabT[1] - S[t + 1] - this.pinchBase[1], dz = this.grabT[2] - S[t + 2] - this.pinchBase[2];
    const len = Math.hypot(dx, dy, dz);
    p.vertex = v0; p.pull[0] = dx; p.pull[1] = dy; p.pull[2] = dz;
    const a = Math.min(1, Math.max(0, (len - 0.004) / 0.03));
    // (it comes on with the pull, a little behind it)
    p.at.w += (a * a * (3 - 2 * a) - p.at.w) * Math.min(1, dt * 18);
    if (len < 1e-5) return;
    // the same two ways across the body as it stands now
    const s = b.sideOf[v0], i = b.colOf[v0], j = b.rowOf[v0];
    const va = b.vid(s, (i + 1) % NU, j) * 3, vb = b.vid(s, (i + NU - 1) % NU, j) * 3;
    const nx = N[t], ny = N[t + 1], nz = N[t + 2];
    let ux = S[va] - S[vb], uy = S[va + 1] - S[vb + 1], uz = S[va + 2] - S[vb + 2];
    const un = ux * nx + uy * ny + uz * nz;
    ux -= un * nx; uy -= un * ny; uz -= un * nz;
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
    p.dir.x = (dx * ux + dy * uy + dz * uz) / len;
    p.dir.y = (dx * vx + dy * vy + dz * vz) / len;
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
    // (most of the folds go with the pull)
    this.pinch.at.w *= 0.55;
    this.evSnap++;
    this.quiet = 0;
  }

  get grabbing() {
    return this.grabIds.length > 0;
  }

  /** something of the knit is still going on by itself: on a body that stands still, a step would change it */
  get busy() {
    return this.nAwake > 0 || this.mendT > 0 || this.runs.length > 0 || this.pinch.at.w > 0 || this.texDirty || this.laddersDirty || this.grabIds.length > 0;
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
    // (while they are mended, they are kept as they will be then)
    if (this.mendT > 0) return this.snap0;
    // The other leg may still be springing back. Only the copy needs skin-relative offsets.
    const off = this.off.slice(), hasOff = this.hasOff.slice(), awake = this.awakeList.slice(0, this.nAwake);
    for (const v of awake) if (this.awake[v]) this.storeOffsets(v, off, hasOff);
    return {
      integ: this.integ.slice(), ladder: this.ladder.slice(), ladders: this.ladders.slice(), off, hasOff,
      track: this.track.slice(), dead: this.dead.slice(), awake,
    };
  }

  restore(s: HosSnapshot) {
    // (while they are mended, they are on their way there, and go on closing)
    if (s === this.snap0 && this.mendT > 0) return;
    this.release();
    this.evSnap = 0;
    this.awake.fill(0); this.w.fill(0);
    this.nAwake = this.nActive = this.nBoundary = 0;
    this.integ.set(s.integ); this.ladder.set(s.ladder); this.ladders.set(s.ladders); this.off.set(s.off);
    this.hasOff.set(s.hasOff); this.track.set(s.track); this.dead.set(s.dead);
    this.quiet = this.awakeAge = 0;
    this.floatT.fill(0);
    this.followSkin();
    for (const v of s.awake) this.wake(v, 0);
    this.runs = [];
    this.mendT = 0;
    this.pinch.at.w = 0;
    this.texDirty = this.laddersDirty = true;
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
    this.pinch.at.w = 0;
    // Knit that has slid lies on skin it was not made for. It is to go home: from here on it is
    // counted from its own skin, so that it glides there as the holes close, and does not jump. (It may
    // lie round the bend of the leg from there, and so lower than the plane that touches the leg there.)
    for (let v = 0; v < this.n; v++) {
      if (!this.hasOff[v] || this.dead[v] || this.track[v] === v) continue;
      this.track[v] = v;
      this.storeOffsets(v, this.off, this.hasOff, -Infinity);
    }
    this.planMend();
    this.mendT = 0.0001;
  }

  /**
   * How the holes are to close: each from its edge inward, to the one place in it that lies deepest. How deep
   * a cell lies is how many cells it is from the edge, and a little more the nearer it is to that place (TILT).
   */
  private planMend() {
    const { nCells, holes, slid } = this, cc = this.body.cellCorner;
    holes.length = slid.length = 0;
    this.shut.fill(0);
    // from every cell that is gone to the nearest that is whole (no hole is deeper than a leg is long)
    const far = new Float64Array(nCells), open: number[] = [];
    for (let c = 0; c < nCells; c++) {
      if (!this.cellOK[c]) continue;
      if (this.integ[c] < 0.5) { far[c] = NR; open.push(c); }
      else if (this.hasOff[cc[c * 4]] || this.hasOff[cc[c * 4 + 1]] || this.hasOff[cc[c * 4 + 2]] || this.hasOff[cc[c * 4 + 3]]) slid.push(c);
    }
    const around = (c: number, f: (n: number, di: number, dj: number) => void) => {
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const n = this.cellNb(c, di, dj);
        if (n >= 0 && n !== c && this.cellOK[n]) f(n, di, dj);
      }
    };
    for (let again = true; again; open.reverse()) {
      again = false;
      for (const c of open) around(c, (n, di, dj) => {
        const d = far[n] + (di && dj ? Math.SQRT2 : 1);
        if (d < far[c] - 1e-6) { far[c] = d; again = true; }
      });
    }
    const seen = new Uint8Array(nCells);
    for (const first of open) {
      if (seen[first]) continue;
      seen[first] = 1;
      // the cells that hang together with this one, and where each lies from it
      const cells = [first], x = [0], y = [0];
      for (let k = 0; k < cells.length; k++) around(cells[k], (n, di, dj) => {
        if (far[n] === 0 || seen[n]) return;
        seen[n] = 1;
        cells.push(n); x.push(x[k] + di); y.push(y[k] + dj);
      });
      // it closes last where it is deepest: of several such places, at the one nearest to its middle
      const mean = (a: number[]) => a.reduce((sum, v) => sum + v, 0) / a.length, mx = mean(x), my = mean(y);
      const rank = cells.map((c, k) => far[c] - 1e-3 * Math.hypot(x[k] - mx, y[k] - my)), last = rank.indexOf(Math.max(...rank));
      const away = cells.map((_, k) => Math.hypot(x[k] - x[last], y[k] - y[last])), reach = Math.max(...away);
      holes.push({ cells, deep: cells.map((c, k) => far[c] + TILT * (reach - away[k])), most: far[cells[last]] + TILT * reach });
    }
  }

  private stepMend(dt: number) {
    this.mendT = Math.min(1, this.mendT + dt / MEND);
    // The edge of a hole is where the knit is whole by KNIT_EDGE, and it comes in as the cells of the hole fill up
    // one after the other. So that it stays as steep as the edge of any other hole, the knit around it goes on
    // rising past whole while the next cell fills. (Were it to stop there, the last of a hole would be as good as
    // level when it comes near KNIT_EDGE: every little unevenness of the knit would show in it, and all of it be edge.)
    const t = Math.min(1, this.mendT / CLOSED), after = Math.max(0, (this.mendT - CLOSED) / (1 - CLOSED));
    // how many cells deep a hole has filled up: its deepest cell comes to KNIT_EDGE at CLOSED, and then to where the knit around it is
    const filled = (most: number) => t * (most - 1 + KNIT_EDGE) + after * (2 - KNIT_EDGE);
    this.over = Math.min(1, Math.max(0, ...this.holes.map((h) => filled(h.most))));
    for (const { cells, deep, most } of this.holes) for (let k = 0; k < cells.length; k++) this.shut[cells[k]] = Math.min(1 + this.over, Math.max(0, 1 - deep[k] + filled(most)));
    const k = Math.min(1, dt * 7);
    for (let v = 0; v < this.n; v++) {
      if (!this.hasOff[v]) continue;
      const o = v * 3;
      this.off[o] *= 1 - k; this.off[o + 1] *= 1 - k;
      // (round the bend of the leg it comes back over the skin, not straight through the leg: how much lower
      // the skin is there goes with the square of how far off it is)
      const over = this.off[o + 2] - H0;
      this.off[o + 2] = H0 + over * (over < 0 ? (1 - k) * (1 - k) : 1 - k);
    }
    // (the ladders fade as the holes close)
    for (let o = 0; o < this.ladders.length; o += 4) if (this.ladders[o + 2] > 0) this.ladders[o + 3] = 1 - this.mendT;
    this.texDirty = this.laddersDirty = true;
    if (this.mendT >= 1) {
      this.mendT = 0;
      this.evMended = true;
      this.integ.fill(1);
      this.ladder.fill(0);
      this.ladders.fill(0);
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
