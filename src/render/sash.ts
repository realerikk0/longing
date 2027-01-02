import * as THREE from 'three';
import { made } from '../body/prebuilt';
import { Ribbons, SASH, SASH_SEAM, makeSash, sashEnd } from '../body/sash';
import { SU, SV, TRIM_FLOOR, type Skirt } from '../sim/skirt';

// The sash of the dress as it is drawn: satin, black with the dress the page opens in.
//
// The band round the waist, the bow and the ends down to the seam of the skirt are one mesh that is
// worn on the pelvis (body/sash.ts). From the seam on, the ends are another, laid on the cloth of the
// skirt: each of its vertices lies in a cell of that cloth, a little way off it, and goes where the
// cell goes, whatever is done to the skirt.

/**
 * Satin: smooth, and bright along its folds. Its floats lie side by side and mirror the lamps in a soft, broad
 * light: without that a black sash is one black patch, and nothing is seen of the bow but its outline.
 */
function makeSatin(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0a0a0c'),
    roughness: 0.45,
    metalness: 0,
    specularIntensity: 0.7,
    // (a coat too thin to see: the same program as the shoes and the jewels, see render/jewels.ts)
    clearcoat: 0.01,
    clearcoatRoughness: 0.74,
    side: THREE.DoubleSide,
    envMapIntensity: 0.6,
  });
  m.shadowSide = THREE.DoubleSide;
  return m;
}

export class Sash {
  /** the band, the bow and the upper part of the ends */
  readonly mesh: THREE.Mesh;
  /** the ends where they lie on the skirt */
  readonly ends: THREE.Mesh;
  private rest: Float32Array;
  private restN: Float32Array;
  private now: Float32Array;
  private was: Float32Array;
  private moved = false;
  private fresh = true;
  private shownAt = 1;
  private pos: THREE.BufferAttribute;
  private nrm: THREE.BufferAttribute;
  /** per vertex of the ends on the skirt: the cell of the cloth it lies in, where in the cell (across, down), and how far off the cloth */
  private cell: Int32Array;
  private where: Float32Array;
  private endPos: THREE.BufferAttribute;

  constructor(skirt: Skirt) {
    const net = made('sash', makeSash);
    this.rest = net.pos; this.restN = net.nrm;
    this.now = net.pos.slice(); this.was = net.pos.slice();
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(net.pos.slice(), 3).setUsage(THREE.DynamicDrawUsage);
    this.nrm = new THREE.BufferAttribute(net.nrm.slice(), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nrm);
    g.setAttribute('uv', new THREE.BufferAttribute(net.uv, 2));
    g.setIndex(new THREE.BufferAttribute(net.indices, 1));
    const satin = makeSatin();
    this.mesh = new THREE.Mesh(g, satin);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = this.mesh.receiveShadow = true;

    // ---- the ends on the skirt
    const B = new Ribbons(), cell: number[] = [], where: number[] = [];
    /** the column of the cloth under the bow: the seam is laid out from the middle of the front toward her left, at even distances */
    const turn = (SASH.at / (2 * Math.PI)) * SU, under = skirt.bandColumn[Math.floor(turn)] + (skirt.bandColumn[Math.floor(turn) + 1] - skirt.bandColumn[Math.floor(turn)]) * (turn - Math.floor(turn));
    for (let k = 0; k < 2; k++) {
      const ROWS = 24, ACROSS = 7, rows: [number, number, number][][] = [];
      for (let j = 0; j < ROWS; j++) {
        const row: [number, number, number][] = [];
        for (let i = 0; i < ACROSS; i++) {
          const s = (2 * i) / (ACROSS - 1) - 1, last = SASH.ends[k].long + SASH.aslant * s * (k ? -1 : 1);
          const d = SASH_SEAM + (last - SASH_SEAM) * (j / (ROWS - 1)), e = sashEnd(k, d, s);
          /** how far down the cloth from its seam, in rows; and round it, in columns */
          const down = Math.min(SV - 1.001, Math.max(0, (d - SASH_SEAM - SASH.join) / skirt.rowStep)), r = Math.floor(down);
          const wide = skirt.stepAcross(r) + (skirt.stepAcross(r + 1) - skirt.stepAcross(r)) * (down - r), col = (((under + e.u / wide) % SU) + SU) % SU, c = Math.floor(col);
          cell.push(r * SU + c);
          // (at the seam it stands as far off as the part above it does, which lies over the band at the hips)
          where.push(col - c, down - r, e.off + 0.0034 * (1 - Math.min(1, down / 4)) ** 2);
          row.push([0, 0, 0]);
        }
        rows.push(row);
      }
      B.sheet(rows, [0, 0, 1], [0, 0], false, (j, i) => [SASH_SEAM + (SASH.ends[k].long - SASH_SEAM) * (j / (ROWS - 1)), i / (ACROSS - 1)]);
    }
    const ends = B.net();
    this.cell = Int32Array.from(cell); this.where = Float32Array.from(where);
    const h = new THREE.BufferGeometry();
    this.endPos = new THREE.BufferAttribute(ends.pos, 3).setUsage(THREE.DynamicDrawUsage);
    h.setAttribute('position', this.endPos);
    h.setAttribute('normal', new THREE.BufferAttribute(ends.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    h.setAttribute('uv', new THREE.BufferAttribute(ends.uv, 2));
    h.setIndex(new THREE.BufferAttribute(ends.indices, 1));
    this.ends = new THREE.Mesh(h, satin);
    this.ends.frustumCulled = false;
    this.ends.castShadow = this.ends.receiveShadow = true;
    this.ride(skirt);
    // (a sheet of nothing faces no way: now that it lies on the cloth, it is to face out of the skirt)
    const n = h.attributes.normal as THREE.BufferAttribute, o = this.cell[0] * 4 * 3;
    if (n.getX(0) * skirt.rNrm[o] + n.getY(0) * skirt.rNrm[o + 1] + n.getZ(0) * skirt.rNrm[o + 2] < 0) {
      const I = h.index!.array;
      for (let t = 0; t < I.length; t += 3) { const a = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = a; }
      h.computeVertexNormals();
    }
  }

  /** the pelvis has not moved in the last step */
  hold() {
    if (this.moved) { this.was.set(this.now); this.moved = false; }
  }

  /** a step has been taken: the sash as the pelvis carries it now (where the pelvis is, how it is turned, and where it is at rest) */
  seat(o: ArrayLike<number>, R: ArrayLike<number>, r: ArrayLike<number>) {
    const t = this.was;
    this.was = this.now;
    this.now = t;
    const P = this.now, P0 = this.rest, N = this.nrm.array as Float32Array, N0 = this.restN;
    for (let k = 0; k < P.length; k += 3) {
      const x = P0[k] - r[0], y = P0[k + 1] - r[1], z = P0[k + 2] - r[2];
      P[k] = o[0] + R[0] * x + R[1] * y + R[2] * z;
      P[k + 1] = Math.max(TRIM_FLOOR, o[1] + R[3] * x + R[4] * y + R[5] * z);
      P[k + 2] = o[2] + R[6] * x + R[7] * y + R[8] * z;
      const nx = N0[k], ny = N0[k + 1], nz = N0[k + 2];
      N[k] = R[0] * nx + R[1] * ny + R[2] * nz;
      N[k + 1] = R[3] * nx + R[4] * ny + R[5] * nz;
      N[k + 2] = R[6] * nx + R[7] * ny + R[8] * nz;
    }
    this.nrm.needsUpdate = true;
    this.moved = this.fresh = true;
  }

  /** bring the picture to where the sash stood `at` of the way from the step before the last to the last */
  show(at: number) {
    if (!this.moved) at = 1;
    if (!this.fresh && at === this.shownAt) return;
    const out = this.pos.array as Float32Array, a = this.was, b = this.now;
    if (at >= 1) out.set(b);
    else for (let k = 0; k < out.length; k++) out[k] = a[k] + (b[k] - a[k]) * at;
    this.pos.needsUpdate = true;
    this.fresh = false;
    this.shownAt = at;
  }

  /** lay the ends on the cloth of the skirt as that is drawn now */
  ride(skirt: Skirt) {
    const P = skirt.rPos, N = skirt.rNrm, out = this.endPos.array as Float32Array, { cell, where } = this;
    for (let v = 0; v < cell.length; v++) {
      const c = cell[v] * 12, f = where[v * 3], g = where[v * 3 + 1], off = where[v * 3 + 2];
      const w0 = (1 - f) * (1 - g), w1 = f * (1 - g), w2 = (1 - f) * g, w3 = f * g;
      let nx = 0, ny = 0, nz = 0;
      for (let k = 0; k < 3; k++) out[v * 3 + k] = P[c + k] * w0 + P[c + 3 + k] * w1 + P[c + 6 + k] * w2 + P[c + 9 + k] * w3;
      nx = N[c] * w0 + N[c + 3] * w1 + N[c + 6] * w2 + N[c + 9] * w3;
      ny = N[c + 1] * w0 + N[c + 4] * w1 + N[c + 7] * w2 + N[c + 10] * w3;
      nz = N[c + 2] * w0 + N[c + 5] * w1 + N[c + 8] * w2 + N[c + 11] * w3;
      const l = off / (Math.hypot(nx, ny, nz) || 1);
      out[v * 3] += nx * l; out[v * 3 + 1] = Math.max(TRIM_FLOOR, out[v * 3 + 1] + ny * l); out[v * 3 + 2] += nz * l;
    }
    this.endPos.needsUpdate = true;
    this.ends.geometry.computeVertexNormals();
  }
}
