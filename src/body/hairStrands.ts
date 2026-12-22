// The hair at rest: long, worn down, parted near the middle, with a light fringe.
//
// It is made of locks, and each lock of single hairs. A lock is a line that grows out of the
// scalp: it sets off the way it is combed (away from the parting; forward for the fringe), is
// drawn down by its weight, and is kept off whatever it meets (the head, the shoulders, the
// cloth), so that it lies where hair lies because of what is under it. The hairs of a lock run
// beside its line, spread over the scalp at the root and drawn together toward the ends; they
// are not worked out here but where they are drawn (render/headHair.ts).
//
// What the hair keeps of the light is worked out here too, once, since it hardly moves over
// itself: all of it is laid into a coarse grid, and from every point of every lock the grid is
// walked toward each lamp and out toward the room.
//
// Everything is in the world at rest. Left and right are not the same.

import { UP } from './figure';
import { HEAD, sdSkull } from './headShape';
import { type NetMesh, surfaceNet } from './surfaceNets';
import { sdEllipsoid } from './shapeKit';
import { TOP } from './upperMesh';
import { sdfUpper } from './upperShape';

const S = HEAD.s;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** points along a lock */
export const LOCK_POINTS = 32;

export const HAIR = {
  /** locks sown over the scalp (some fall outside the hairline), and in the fringe */
  locks: 1750, fringe: 124,
  /** where the parting is, across; from the front hairline back to the crown (front to back, in the head's frame) */
  part: 0.007, partFront: 0.080, crown: -0.030,
  /** how thick the hair lies on the head where it is thickest, and on the shoulders and the back */
  thick: 0.0105, lie: 0.010,
  /** the ends: of what hangs before the shoulders, and down the back */
  frontTip: UP.bust + 0.030, backTip: UP.bust - 0.045,
  /** it keeps this far off the skin and the cloth */
  off: 0.0022,
};

/** the hair grows above this height on the head (its own frame) at a place seen from above: the hairline */
export function hairline(hx: number, hz: number): number {
  const a = Math.abs(hx);
  // the forehead is bare up to 53 mm over the brows in the middle, a little less to the sides;
  // at the temple the line comes down before the ear, runs over it, and behind it down to the nape
  const front = 0.1800 - 0.010 * ss(0.012, 0.045, a) - 0.030 * ss(0.045, 0.064, a);
  const side = mix(0.128, 0.150, ss(0.020, 0.050, hz)), over = 0.128, nape = 0.050;
  const f = ss(0.040, 0.062, hz);
  const s = hz > -0.004 ? mix(over - 0.010, side, ss(-0.004, 0.030, hz)) : mix(nape, over - 0.010, ss(-0.050, -0.018, hz));
  return mix(s, front, f);
}

/** a small random number generator: the hair is the same at every start */
function dice(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** the figure the hair lies on: skin and cloth, melted together across what is hollow */
const figure = (x: number, y: number, z: number) => sdfUpper(Math.abs(x), y, z, 0.012) - TOP.thick;

/**
 * What is kept clear for the face, in the head's frame (inside: negative): a tall round before
 * it, narrower at the height of the jaw, where the hair may lie over the edge of the cheek.
 */
function faceClear(hx: number, hy: number, hz: number): number {
  const w = mix(0.0560, 0.0610, ss(0.03, 0.10, hy));
  return sdEllipsoid(hx, Math.max(hy, 0.085) - 0.085, hz - 0.110, w, 0.098, 0.088);
}

/** the locks as they lie at rest */
export interface Locks {
  /** how many; the last `fringe` of them are the fringe */
  n: number;
  fringe: number;
  /** per lock, LOCK_POINTS points: x, y, z, and how open the place is to the room (0..1) */
  pos: Float32Array;
  /** per point: the way out from the figure, and how long the lock is up to there (metres) */
  out: Float32Array;
  /** per point: how much of each of the lamps gets there (0..1) */
  light: Float32Array;
  /** per lock: half its breadth at the root, along it and at the ends (metres), and which way it waves (0..1) */
  size: Float32Array;
}

interface Path { p: number[]; n: number[]; len: number }

/** let a lock grow from a place on the scalp */
function grow(root: number[], comb: number[], o: { layer: number; front: boolean; fringe: boolean; endY: number; endX: number; toX: number; endZ: number; lift: number; wave: number }): Path {
  const ds = 0.0055, p = [...root], d = [...comb];
  const pts: number[] = [...root], ns: number[] = [];
  let len = 0;
  const e = 0.0012;
  const grad = (x: number, y: number, z: number, f0: number): number[] => {
    const g = [figure(x + e, y, z) - f0, figure(x, y + e, z) - f0, figure(x, y, z + e) - f0], l = Math.hypot(g[0], g[1], g[2]) || 1;
    return [g[0] / l, g[1] / l, g[2] / l];
  };
  let n = grad(p[0], p[1], p[2], figure(p[0], p[1], p[2]));
  ns.push(...n);
  for (let step = 0; step < 220; step++) {
    const hy = (p[1] - HEAD.y0) / S, hz = (p[2] - HEAD.z0) / S;
    const head0 = ss(0.10, 0.15, hy);
    // its weight draws it down; at first it goes the way it was combed
    const combed = 1 - ss(0.02, o.fringe ? 0.05 : 0.10, len);
    const pull = [0, -1, 0];
    // (what is to lie before the shoulder is led there, and what is to go behind it, behind)
    if (!o.fringe && hy < 0.13) {
      // (a spring to where it is to hang, front to back and across, held back so that it does not
      // swing past. What goes behind spreads evenly over the back, as it came round the head)
      if (o.endX < 0) {
        const round = Math.atan2(p[0], -(p[2] - HEAD.z0 + 0.006)) / 1.75;
        o.endX = 1; o.toX = Math.max(-1, Math.min(1, round)) * 0.062 + (o.wave - 0.5) * 0.020;
      }
      const t = o.front ? ss(0.05, -0.05, hy) : ss(0.10, -0.02, hy), tx = ss(0.13, 0.0, hy);
      pull[2] += t * (o.endZ - p[2]) * (o.front ? 10 : 5) - 0.35 * t * d[2];
      pull[0] += tx * (o.toX - p[0]) * 9 - 0.5 * tx * d[0];
    }
    if (o.fringe) { pull[0] = (o.toX - p[0]) * 9; }
    const kg = (o.fringe ? 26 : mix(75, 30, head0)) * ds, kc = 34 * combed * ds;
    for (let k = 0; k < 3; k++) d[k] += kg * pull[k] + kc * comb[k];
    // on something it slides along it
    const dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
    const f = figure(p[0], p[1], p[2]);
    const head = ss(0.02, 0.10, hy);
    // how far off it lies: the locks from near the parting lie over those from below it
    const depth = mix(HAIR.lie, HAIR.thick, head) * o.layer;
    const want = HAIR.off + depth * ss(0, 0.09, len) + o.lift * ss(0.004, 0.02, len) * (o.fringe ? Math.sin(Math.min(1, len / 0.075) * Math.PI) : 1 - ss(0.05, 0.12, len));
    if (dn < 0 && f < want + 0.004) for (let k = 0; k < 3; k++) d[k] -= dn * n[k];
    // (and it does not fly off what it slides over, as a stone would)
    else if (dn > 0 && !o.fringe && hy > -0.02) for (let k = 0; k < 3; k++) d[k] -= 0.55 * dn * n[k];
    let l = Math.hypot(d[0], d[1], d[2]) || 1;
    for (let k = 0; k < 3; k++) { d[k] /= l; p[k] += d[k] * ds; }
    let f1 = figure(p[0], p[1], p[2]);
    n = grad(p[0], p[1], p[2], f1);
    // out of what it runs into, and, on the head, back onto it
    if (f1 < want) for (let k = 0; k < 3; k++) p[k] += n[k] * (want - f1);
    else if (len < 0.10 || o.fringe) { const t = o.fringe ? 0.35 : 0.5 * ss(0.03, 0.12, hy); for (let k = 0; k < 3; k++) p[k] -= n[k] * (f1 - want) * t; }
    if (!o.fringe) {
      // the face is kept clear
      const cx = (p[0]) / S, cy = (p[1] - HEAD.y0) / S, cz = (p[2] - HEAD.z0) / S, w = faceClear(cx, cy, cz);
      if (w < 0) {
        const sx = p[0] < 0 ? -1 : 1, gx = (faceClear(cx + 0.001 * sx, cy, cz) - w) * sx, gz = (faceClear(cx, cy, cz + 0.001) - w) * 0.7, gl = Math.hypot(gx, gz) || 1;
        p[0] += (gx / gl) * -w * S; p[2] += (gz / gl) * -w * S;
      }
    }
    // (which way it has really gone)
    const q = pts.length - 3;
    const v = [p[0] - pts[q], p[1] - pts[q + 1], p[2] - pts[q + 2]];
    l = Math.hypot(v[0], v[1], v[2]) || 1;
    for (let k = 0; k < 3; k++) d[k] = 0.5 * d[k] + 0.5 * v[k] / l;
    len += l;
    pts.push(p[0], p[1], p[2]);
    // (free of the figure, the way out is away from the middle of the neck)
    const free = ss(0.02, 0.05, f1), ax = p[0], az = p[2] + 0.02, al = Math.hypot(ax, az) || 1;
    ns.push(mix(n[0], ax / al, free), mix(n[1], 0, free), mix(n[2], az / al, free));
    if (p[1] < o.endY) break;
  }
  return { p: pts, n: ns, len };
}

/** the points of a path smoothed, and taken at LOCK_POINTS places evenly along it */
function settle(path: Path, out: Float32Array, nrm: Float32Array, at: number) {
  const p = path.p, n = path.n, m = p.length / 3;
  for (let it = 0; it < 14; it++) {
    for (const a of [p, n]) {
      let px = a[0], py = a[1], pz = a[2];
      for (let i = 1; i < m - 1; i++) {
        const o = i * 3, x = a[o], y = a[o + 1], z = a[o + 2];
        a[o] = 0.25 * px + 0.5 * x + 0.25 * a[o + 3]; a[o + 1] = 0.25 * py + 0.5 * y + 0.25 * a[o + 4]; a[o + 2] = 0.25 * pz + 0.5 * z + 0.25 * a[o + 5];
        px = x; py = y; pz = z;
      }
    }
  }
  const run = new Float64Array(m);
  for (let i = 1; i < m; i++) run[i] = run[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2], p[i * 3 + 2] - p[i * 3 - 1]);
  let i = 0;
  for (let k = 0; k < LOCK_POINTS; k++) {
    const want = (run[m - 1] * k) / (LOCK_POINTS - 1);
    while (i < m - 2 && run[i + 1] < want) i++;
    const t = Math.min(1, (want - run[i]) / (run[i + 1] - run[i] || 1)), o = (at + k) * 4, a = i * 3;
    for (let c = 0; c < 3; c++) out[o + c] = mix(p[a + c], p[a + 3 + c], t);
    let nx = mix(n[a], n[a + 3], t), ny = mix(n[a + 1], n[a + 4], t), nz = mix(n[a + 2], n[a + 5], t);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    nrm[o] = nx; nrm[o + 1] = ny; nrm[o + 2] = nz; nrm[o + 3] = want;
  }
}

/** a place on the bare skull in a direction from its middle (the head's frame) */
function onSkull(dx: number, dy: number, dz: number): number[] {
  const c = [0, 0.130, -0.006];
  const f = (x: number, y: number, z: number) => Math.min(sdSkull(Math.abs(x), y, z), y > 0.18 ? sdEllipsoid(x, y - 0.140, z + 0.0060, 0.0760, 0.088, 0.0880) : 9);
  let lo = 0.03, hi = 0.14;
  for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (f(c[0] + dx * m, c[1] + dy * m, c[2] + dz * m) < 0) lo = m; else hi = m; }
  return [c[0] + dx * lo, c[1] + dy * lo, c[2] + dz * lo];
}

/** the hair of the figure at rest; `lamps`: the way to each of the lamps (up to four) */
export function growHair(lamps: number[][]): Locks {
  const roll = dice(20261222);
  const paths: { path: Path; size: number[] }[] = [];
  const world = (h: number[]) => [h[0] * S, HEAD.y0 + h[1] * S, HEAD.z0 + h[2] * S];
  const unit = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < HAIR.locks; i++) {
    // evenly over the round of the head, each moved a little
    const u = 1 - (1.55 * (i + 0.5)) / HAIR.locks, r = Math.sqrt(Math.max(0, 1 - u * u)), a = i * golden + (roll() - 0.5) * 0.05;
    const h = onSkull(r * Math.cos(a), u + (roll() - 0.5) * 0.02, r * Math.sin(a));
    const line = hairline(h[0], h[2]);
    if (h[1] < line + 0.002 * roll()) continue;
    // away from the parting, and off the face; behind the crown, away from the crown
    const z0 = Math.min(HAIR.partFront, Math.max(HAIR.crown, h[2] + 0.006));
    let c = [h[0] - HAIR.part, 0, h[2] - z0];
    if (h[2] > HAIR.crown) { const s = c[0] < 0 ? -1 : 1; c = [s, -0.15, -0.10 - 0.42 * ss(0.075, 0.02, h[2]) * ss(-0.02, 0.02, h[2])]; } else c = unit([c[0], -0.02, c[2]]);
    const near = Math.abs(h[0] - HAIR.part);
    // those rooted high lie over those rooted low
    const layer = Math.min(1, Math.max(0, 0.12 + 0.88 * ss(0.085, 0.205, h[1]) + (roll() - 0.5) * 0.35));
    // what grows before the ear falls before the shoulder, the rest behind
    const front = h[2] + 0.010 * (roll() - 0.5) > 0.022;
    const tip = front ? mix(HAIR.frontTip, HAIR.frontTip + 0.085, Math.pow(roll(), 1.3) * ss(0.015, 0.05, h[2]) + 0.25 * roll()) : HAIR.backTip + 0.055 * Math.pow(roll(), 2) + 0.05 * Math.min(1, Math.abs(h[0]) / 0.07);
    const path = grow(world(h), unit(c), { layer, front, fringe: false, endY: tip, endX: front ? 1 : -1, toX: (h[0] < HAIR.part ? -1 : 1) * (0.062 + 0.030 * roll()), endZ: front ? 0.052 + 0.022 * roll() : -0.095, lift: 0.0018 * (1 - ss(0.0, 0.03, near)), wave: roll() });
    paths.push({ path, size: [0.0078, 0.0062 + 0.0022 * roll(), 0.0024 + 0.0016 * roll(), roll()] });
  }
  // (a lock that came to lie across a shoulder, neither before it nor behind, is left out)
  for (let i = paths.length - 1; i >= 0; i--) {
    const p = paths[i].path.p;
    let astray = false;
    for (let k = 0; k < p.length; k += 3) if (p[k + 1] < UP.neckSide + 0.02 && Math.abs(p[k]) > (p[k + 2] > 0.02 ? 0.104 : 0.112)) astray = true;
    if (astray) paths.splice(i, 1);
  }
  const main = paths.length;
  // The fringe: from the front of the crown, forward and down over the forehead. It is thin in the
  // middle, where the forehead shows through it down to the brows; to the sides its locks are
  // longer, lie under what falls from the parting and swing outward, over the temple and past the corner of the eye, till they run on
  // into what frames the cheeks.
  for (let i = 0; i < HAIR.fringe; i++) {
    const v = (i + 0.5) / HAIR.fringe * 2 - 1, t = Math.sign(v) * Math.pow(Math.abs(v), 0.88), a = Math.abs(t), row = roll();
    // (between the two the eyes are left free)
    const long = a > 0.62, b = long ? (a - 0.62) / 0.38 : a / 0.62;
    const x0 = t * 0.043, z = mix(0.068 - 0.030 * row, 0.046 - 0.016 * row, ss(0.55, 1, a));
    const h = onSkull(...(unit([x0, mix(0.060, 0.050, ss(0.5, 1, a)), z + 0.006]) as [number, number, number]));
    const x1 = long ? Math.sign(t) * (0.0555 + 0.012 * b + 0.003 * roll()) : t / 0.62 * 0.0420 + (roll() - 0.5) * 0.010 + 0.004;
    const end = long ? 0.098 - 0.066 * Math.pow(b, 0.8) * (0.55 + 0.45 * roll()) - 0.02 * roll() : 0.1290 + 0.019 * (roll() - 0.45) - 0.006 * b * b;
    const path = grow(world(h), unit([t * 0.55, 0.05, 1 - 0.55 * a]), { layer: (0.10 + 0.25 * roll()) * (1 - 0.9 * ss(0.55, 0.95, a)), front: true, fringe: true, endY: HEAD.y0 + end * S, endX: 1, toX: x1 * S, endZ: 0, lift: (0.0045 + 0.003 * row) * (1 - 0.85 * ss(0.55, 0.95, a)), wave: roll() });
    paths.push({ path, size: [0.0050, 0.0034 + 0.0016 * roll() + 0.0010 * ss(0.5, 1, a), 0.0003 + 0.0004 * roll(), roll()] });
  }

  const n = paths.length, P = LOCK_POINTS;
  const pos = new Float32Array(n * P * 4), out = new Float32Array(n * P * 4), light = new Float32Array(n * P * 4), size = new Float32Array(n * 4);
  paths.forEach(({ path, size: s }, l) => { settle(path, pos, out, l * P); size.set(s, l * 4); });
  shade(n, main, pos, out, light, lamps);
  return { n, fringe: n - main, pos, out, light, size };
}

// ---- the light the hair keeps ------------------------------------------------------
const CELL = 0.008;
/** a box of cells about the hair, and where it starts */
interface Grid { n: number[]; o: number[]; v: Float32Array }
function gridOver(pos: Float32Array, pad: number): Grid {
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (let i = 0; i < pos.length; i += 4) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i + k]); hi[k] = Math.max(hi[k], pos[i + k]); }
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k] + 2 * pad) / CELL) + 1);
  return { n, o: lo.map((v) => v - pad), v: new Float32Array(n[0] * n[1] * n[2]) };
}

/** how open every point of the locks is to the room, and to each of the lamps */
function shade(n: number, main: number, pos: Float32Array, out: Float32Array, light: Float32Array, lamps: number[][]) {
  const P = LOCK_POINTS, g = gridOver(pos, 0.024), [nx, ny, nz] = g.n, V = g.v;
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  // how much hair is in each cell: its length there by how many hairs run in it
  for (let l = 0; l < n; l++) {
    const share = l < main ? 1 : 0.32;
    for (let k = 0; k < P - 1; k++) {
      const o = (l * P + k) * 4, len = out[o + 7] - out[o + 3], cuts = Math.max(1, Math.ceil(len / 0.006));
      for (let c = 0; c < cuts; c++) {
        const t = (c + 0.5) / cuts, q = [0, 1, 2].map((a) => (mix(pos[o + a], pos[o + 4 + a], t) - g.o[a]) / CELL), b = q.map(Math.floor), f = q.map((v, a) => v - b[a]);
        for (let m = 0; m < 8; m++) {
          const w = (m & 1 ? f[0] : 1 - f[0]) * (m & 2 ? f[1] : 1 - f[1]) * (m & 4 ? f[2] : 1 - f[2]);
          V[at(b[0] + (m & 1), b[1] + ((m >> 1) & 1), b[2] + (m >> 2))] += (w * share * len) / cuts;
        }
      }
    }
  }
  // (a length of lock in a cell, as how much of the light that crosses the cell it stops)
  for (let i = 0; i < V.length; i++) V[i] *= 34;
  // the figure stops all of it
  const B = 2, solid = new Uint8Array(Math.ceil(nx / B) * Math.ceil(ny / B) * Math.ceil(nz / B)), sx = Math.ceil(nx / B), sy = Math.ceil(ny / B), sz = Math.ceil(nz / B);
  for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) {
    solid[(k * sy + j) * sx + i] = figure(g.o[0] + (i + 0.5) * B * CELL, g.o[1] + (j + 0.5) * B * CELL, g.o[2] + (k + 0.5) * B * CELL) < -0.006 ? 1 : 0;
  }
  const through = (x: number, y: number, z: number, d: number[], far: number, skip: number): number => {
    let sum = 0;
    for (let s = skip; s < far; s += CELL) {
      const i = Math.round((x + d[0] * s - g.o[0]) / CELL), j = Math.round((y + d[1] * s - g.o[1]) / CELL), k = Math.round((z + d[2] * s - g.o[2]) / CELL);
      if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) break;
      if (solid[((k >> 1) * sy + (j >> 1)) * sx + (i >> 1)]) return 0;
      sum += V[at(i, j, k)];
      if (sum > 5) return 0;
    }
    return Math.exp(-sum);
  };
  const dirs: number[][] = [];
  for (let i = 0; i < 14; i++) { const y = 1 - (2 * (i + 0.5)) / 14, r = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  for (let v = 0; v < n * P; v++) {
    const o = v * 4, x = pos[o] + out[o] * 0.003, y = pos[o + 1] + out[o + 1] * 0.003, z = pos[o + 2] + out[o + 2] * 0.003;
    let sky = 0, all = 0;
    for (const d of dirs) { const w = 0.6 + 0.4 * d[1]; all += w; sky += w * through(x, y, z, d, 0.12, CELL * 0.8); }
    pos[o + 3] = Math.min(1, (sky / all) * 1.7);
    for (let k = 0; k < 4; k++) light[o + k] = lamps[k] ? through(x, y, z, lamps[k], 0.30, CELL * 0.8) : 0;
  }
  // (evened out along each lock)
  const row = new Float32Array(P);
  for (const [a, c] of [[pos, 3], [light, 0], [light, 1], [light, 2], [light, 3]] as [Float32Array, number][]) for (let l = 0; l < n; l++) for (let it = 0; it < 2; it++) {
    for (let k = 0; k < P; k++) row[k] = a[(l * P + k) * 4 + c];
    for (let k = 0; k < P; k++) a[(l * P + k) * 4 + c] = 0.25 * row[Math.max(0, k - 1)] + 0.5 * row[k] + 0.25 * row[Math.min(P - 1, k + 1)];
  }
}

/**
 * The hair as a mass, as a signed distance: what lies within a finger's breadth of a lock, clear
 * of the figure. It is not drawn: it casts the hair's shadows, and stands in the way of the rays
 * (render/rays.ts). The fringe is left out: light goes through it.
 */
export function hairMass(locks: Locks, reach = 0.0075): { sdf: (x: number, y: number, z: number) => number; box: number[] } {
  const P = LOCK_POINTS, g = gridOver(locks.pos, 0.03), [nx, ny, nz] = g.n, V = g.v.fill(4e-4), R = 2;
  for (let l = 0; l < locks.n - locks.fringe; l++) for (let k = 0; k < P - 1; k++) for (let c = 0; c < 3; c++) {
    const o = (l * P + k) * 4, t = c / 3, q = [0, 1, 2].map((a) => mix(locks.pos[o + a], locks.pos[o + 4 + a], t)), b = q.map((v, a) => Math.round((v - g.o[a]) / CELL));
    for (let w = Math.max(0, b[2] - R); w <= Math.min(nz - 1, b[2] + R); w++) for (let j = Math.max(0, b[1] - R); j <= Math.min(ny - 1, b[1] + R); j++) for (let i = Math.max(0, b[0] - R); i <= Math.min(nx - 1, b[0] + R); i++) {
      const at = (w * ny + j) * nx + i, x = g.o[0] + i * CELL - q[0], y = g.o[1] + j * CELL - q[1], z = g.o[2] + w * CELL - q[2], d = x * x + y * y + z * z;
      if (d < V[at]) V[at] = d;
    }
  }
  for (let i = 0; i < V.length; i++) V[i] = Math.sqrt(V[i]);
  const sdf = (x: number, y: number, z: number): number => {
    const q = [(x - g.o[0]) / CELL, (y - g.o[1]) / CELL, (z - g.o[2]) / CELL], b = q.map(Math.floor);
    if (b[0] < 0 || b[1] < 0 || b[2] < 0 || b[0] >= nx - 1 || b[1] >= ny - 1 || b[2] >= nz - 1) return 0.02;
    let d = 0;
    for (let m = 0; m < 8; m++) d += (m & 1 ? q[0] - b[0] : 1 - q[0] + b[0]) * (m & 2 ? q[1] - b[1] : 1 - q[1] + b[1]) * (m & 4 ? q[2] - b[2] : 1 - q[2] + b[2]) * V[((b[2] + (m >> 2)) * ny + b[1] + ((m >> 1) & 1)) * nx + b[0] + (m & 1)];
    d -= reach;
    return d < 0.012 ? Math.max(d, HAIR.off - figure(x, y, z)) : d;
  };
  return { sdf, box: [...g.o, g.o[0] + (nx - 1) * CELL, g.o[1] + (ny - 1) * CELL, g.o[2] + (nz - 1) * CELL] };
}

/** the hair as it is lit by lamps that way: its locks, and the mesh of its mass */
export function makeHair(lamps: number[][]): { lamps: number[][]; locks: Locks; mass: NetMesh } {
  const locks = growHair(lamps), { sdf, box } = hairMass(locks);
  return { lamps, locks, mass: surfaceNet(sdf, { box, h: 0.010 }) };
}

/** how much of a place at rest goes with the head (the rest goes with the chest) */
export const hairOnHead = (y: number) => ss(UP.neckSide - 0.05, UP.chin + 0.01, y);
/** how freely a place at rest swings (0: it lies on the head; 1: the ends) */
export const hairFree = (y: number) => ss(HEAD.y0 + 0.12 * S, HAIR.frontTip, y);
