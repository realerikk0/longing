// How well does the surface a garment rests on cover the toes?
//   node scripts/run.mjs scripts/toes.ts [row to list]
import { BodyMesh, NU, NR, J_WEB } from '../src/body/bodyMesh';

const t0 = performance.now();
const b = new BodyMesh();
console.log('body built in', (performance.now() - t0).toFixed(0), 'ms; garment rows from', J_WEB, 'to', NR - 1);
const R = b.rest, RN = b.restN, G = b.gRest, GN = b.gRestN;
const H0 = 0.0006; // the fabric rests this far above the garment surface (sim/hosiery.ts)
const jb = J_WEB - 1;

// fabric triangles of the +X foot from row jb - 2 on
const tri: number[] = [];
const fab = (v: number) => [G[v * 3] + GN[v * 3] * H0, G[v * 3 + 1] + GN[v * 3 + 1] * H0, G[v * 3 + 2] + GN[v * 3 + 2] * H0];
for (let k = 0; k + 2 < b.gIndices.length; k += 3) {
  const v = [b.rMap[b.gIndices[k]], b.rMap[b.gIndices[k + 1]], b.rMap[b.gIndices[k + 2]]];
  if (v.some((q) => q >= NR * NU || b.rowOf[q] < jb - 2)) continue;
  if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
  tri.push(...fab(v[0]), ...fab(v[1]), ...fab(v[2]));
}
/** where the line p + t n meets the fabric: nearest hit in front and nearest behind */
function hits(p: number[], n: number[]) {
  let front = Infinity, back = -Infinity;
  for (let k = 0; k < tri.length; k += 9) {
    const e1 = [tri[k + 3] - tri[k], tri[k + 4] - tri[k + 1], tri[k + 5] - tri[k + 2]];
    const e2 = [tri[k + 6] - tri[k], tri[k + 7] - tri[k + 1], tri[k + 8] - tri[k + 2]];
    const h = [n[1] * e2[2] - n[2] * e2[1], n[2] * e2[0] - n[0] * e2[2], n[0] * e2[1] - n[1] * e2[0]];
    const a = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
    if (Math.abs(a) < 1e-14) continue;
    const s = [p[0] - tri[k], p[1] - tri[k + 1], p[2] - tri[k + 2]];
    const u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / a;
    if (u < -1e-6 || u > 1 + 1e-6) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const w = (n[0] * q[0] + n[1] * q[1] + n[2] * q[2]) / a;
    if (w < -1e-6 || u + w > 1 + 1e-6) continue;
    const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / a;
    if (t >= 0) front = Math.min(front, t); else back = Math.max(back, t);
  }
  return { front, back };
}

// every skin vertex of the toe rows, and the middle of every skin cell that is drawn
let bare = 0, worst = 0, n = 0, far = 0, near = Infinity;
const list: string[] = [];
const probe = (p: number[], nr: number[], tag: string) => {
  n++;
  const h = hits(p, nr);
  if (h.front < Infinity) { far = Math.max(far, h.front); near = Math.min(near, h.front); return; }
  bare++;
  const depth = h.back > -Infinity ? -h.back : NaN;
  if (!(depth <= worst)) worst = depth;
  if (list.length < 40) list.push(`${tag} at ${p.map((v) => (v * 1000).toFixed(1)).join(' ')} pokes out ${(depth * 1000).toFixed(2)} mm`);
};
for (let j = jb + 1; j < NR; j++) {
  for (let i = 0; i < NU; i++) {
    const v = j * NU + i;
    probe([R[v * 3], R[v * 3 + 1], R[v * 3 + 2]], [RN[v * 3], RN[v * 3 + 1], RN[v * 3 + 2]], `vertex ${j}/${i}`);
  }
}
const W = NU + 1;
for (let j = jb; j < NR - 1; j++) {
  for (let i = 0; i < NU; i++) {
    const k = (j * NU + i) * 6;
    if (b.indices[k] === b.indices[k + 1] && b.indices[k + 1] === b.indices[k + 2]) continue; // a cell the skin leaves out
    const c = [j * W + i, j * W + i + 1, (j + 1) * W + i, (j + 1) * W + i + 1].map((r) => b.rMap[r]);
    const p = [0, 0, 0], nr = [0, 0, 0];
    for (const v of c) for (let d = 0; d < 3; d++) { p[d] += R[v * 3 + d] / 4; nr[d] += RN[v * 3 + d]; }
    const l = Math.hypot(nr[0], nr[1], nr[2]) || 1;
    probe(p, nr.map((v) => v / l), `cell ${j}/${i}`);
  }
}
console.log(`${n} places on the skin of the toes: ${bare} not under the fabric (worst ${(worst * 1000).toFixed(2)} mm); fabric ${(near * 1000).toFixed(2)} to ${(far * 1000).toFixed(1)} mm above`);
for (const s of list) console.log('  ', s);

// fabric cells that face inward, or that are folded
let flipped = 0;
for (let j = jb; j < NR - 1; j++) {
  for (let i = 0; i < NU; i++) {
    const a = (j * NU + i) * 3, bb = (j * NU + ((i + 1) % NU)) * 3, c = a + NU * 3, d = bb + NU * 3;
    const u = [G[d] - G[a], G[d + 1] - G[a + 1], G[d + 2] - G[a + 2]], v = [G[bb] - G[c], G[bb + 1] - G[c + 1], G[bb + 2] - G[c + 2]];
    const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
    const area = Math.hypot(nx, ny, nz) / 2;
    if (area < 2e-8) continue;
    const m = [a, bb, c, d].reduce((s, o) => [s[0] + GN[o], s[1] + GN[o + 1], s[2] + GN[o + 2]], [0, 0, 0]);
    if (nx * m[0] + ny * m[1] + nz * m[2] < 0) { flipped++; if (flipped <= 10) console.log(`   cell ${j}/${i} faces inward, ${(area * 1e6).toFixed(2)} mm2`); }
  }
}
console.log('fabric cells facing inward:', flipped);

const row = Number(process.argv[3] ?? 0);
if (row) {
  console.log('row', row, ': col  skin(x y z)  garment(x y z)');
  for (let i = 0; i < NU; i++) {
    const o = (row * NU + i) * 3;
    const f = (v: number) => (v * 1000).toFixed(2).padStart(7);
    console.log(String(i).padStart(3), f(R[o]), f(R[o + 1]), f(R[o + 2]), ' | ', f(G[o]), f(G[o + 1]), f(G[o + 2]));
  }
}

// sharp folds: neighbouring fabric cells whose normals differ by more than 60 degrees
{
  const cellN = (j: number, i: number) => {
    const a = (j * NU + i) * 3, bb = (j * NU + ((i + 1) % NU)) * 3, c = a + NU * 3, d = bb + NU * 3;
    const u = [G[d] - G[a], G[d + 1] - G[a + 1], G[d + 2] - G[a + 2]], v = [G[bb] - G[c], G[bb + 1] - G[c + 1], G[bb + 2] - G[c + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]);
    return l < 4e-8 ? null : n.map((q) => q / l);
  };
  const folds: string[] = [];
  for (let j = jb; j < NR - 1; j++) {
    for (let i = 0; i < NU; i++) {
      const n0 = cellN(j, i);
      if (!n0) continue;
      for (const [dj, di] of [[0, 1], [1, 0]]) {
        if (j + dj >= NR - 1) continue;
        const n1 = cellN(j + dj, (i + di) % NU);
        if (!n1) continue;
        const dot = n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2];
        if (dot < 0.5) folds.push(`cells ${j}/${i} and ${j + dj}/${(i + di) % NU}: ${(Math.acos(dot) * 180 / Math.PI).toFixed(0)} deg at ${[0, 1, 2].map((d) => (G[(j * NU + i) * 3 + d] * 1000).toFixed(1)).join(' ')}`);
      }
    }
  }
  console.log('sharp folds between fabric cells:', folds.length);
  for (const s of folds.slice(0, 40)) console.log('  ', s);
}
