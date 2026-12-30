import * as THREE from 'three';
import type { BodyMesh } from '../body/bodyMesh';
import { B } from '../body/sdf';
import { makeShoe } from '../body/shoe';
import type { Skeleton } from '../body/skeleton';

// The shoes as they are drawn: black patent leather.
//
// Each is one stiff piece that goes with the bone of its foot (body/shoe.ts makes the one of the +X
// foot; the other is that one in a mirror). Like the rest of the figure they are shown between the
// last two steps taken.

export class Shoes {
  readonly group = new THREE.Group();
  /** what of the +X shoe can come to the floor, from the ankle of the foot at rest */
  readonly low: Float32Array;
  private mesh: THREE.Mesh[] = [];
  /** per foot: where its bone is and how it is turned, after the step before the last and after the last */
  private was = new Float64Array(14);
  private now = new Float64Array(14);
  private moved = true;
  private shownAt = -1;
  private rest: THREE.Vector3[] = [];

  constructor(body: BodyMesh, skel: Skeleton) {
    const net = makeShoe(body);
    this.low = net.low;
    const patent = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#030304'),
      roughness: 0.22,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.55,
      side: THREE.DoubleSide,
    });
    patent.shadowSide = THREE.DoubleSide;
    for (let s = 0; s < 2; s++) {
      const pos = net.pos.slice(), nrm = net.nrm.slice(), idx = net.indices.slice();
      if (s === 1) {
        for (let k = 0; k < pos.length; k += 3) { pos[k] = -pos[k]; nrm[k] = -nrm[k]; }
        for (let t = 0; t < idx.length; t += 3) { const a = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = a; }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      const mesh = new THREE.Mesh(g, patent);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = mesh.receiveShadow = true;
      this.mesh.push(mesh);
      this.group.add(mesh);
      const b = (s === 0 ? B.FOOT_L : B.FOOT_R) * 3;
      this.rest.push(new THREE.Vector3(skel.restO[b], skel.restO[b + 1], skel.restO[b + 2]));
    }
    this.seat(skel);
    this.was.set(this.now);
    this.show(1);
  }

  /** a step has been taken: the shoes as the feet carry them now. Says whether they have moved. */
  seat(skel: Skeleton): boolean {
    const t = this.was;
    this.was = this.now;
    this.now = t;
    let moved = false;
    for (let s = 0; s < 2; s++) {
      const b = s === 0 ? B.FOOT_L : B.FOOT_R, o = s * 7;
      for (let k = 0; k < 3; k++) t[o + k] = skel.o[b * 3 + k];
      for (let k = 0; k < 4; k++) t[o + 3 + k] = skel.q[b * 4 + k];
    }
    for (let k = 0; k < 14; k++) if (t[k] !== this.was[k]) moved = true;
    if (moved || this.moved) this.shownAt = -1;
    this.moved = moved;
    return moved;
  }

  /** bring the picture to where the shoes stood `at` of the way from the step before the last to the last */
  show(at: number) {
    if (!this.moved) at = 1;
    if (at === this.shownAt) return;
    this.shownAt = at;
    const a = this.was, b = this.now, q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (let s = 0; s < 2; s++) {
      const o = s * 7;
      q0.set(a[o + 3], a[o + 4], a[o + 5], a[o + 6]);
      q1.set(b[o + 3], b[o + 4], b[o + 5], b[o + 6]);
      if (at < 1) q1.copy(q0.slerp(q1, at));
      p.copy(this.rest[s]).negate().applyQuaternion(q1);
      p.x += a[o] + (b[o] - a[o]) * at; p.y += a[o + 1] + (b[o + 1] - a[o + 1]) * at; p.z += a[o + 2] + (b[o + 2] - a[o + 2]) * at;
      this.mesh[s].matrix.compose(p, q1, one);
      this.mesh[s].matrixWorldNeedsUpdate = true;
    }
  }
}
