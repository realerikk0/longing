import * as THREE from 'three';
import { JEWELS, lobeAt, makeDrop, makeNecklace, makeStud, type JewelNet } from '../body/jewels';
import { Skinned, UB, type Stand, type UpperRig } from '../body/upperBody';

// Her jewellery as it is drawn (body/jewels.ts has how it is made): gold and pearls.
//
// The chain round the neck is skinned as the dress is. The flowers on the lobes are set on the head.
// What hangs from them is a pendulum each: it hangs plumb from the lobe wherever the head takes that,
// swings when the head moves, and comes to rest again.

/** how fast what hangs from an ear falls (m/s²), and how soon its swinging dies down (1/s) */
const G = 9.8, DAMP = 3.2;
/** it does not swing in under the ear, into the cheek: no further that way than this share of its length */
const INWARD = 0.03;

function geometry(net: JewelNet, mirror = false): THREE.BufferGeometry {
  const pos = net.pos.slice(), nrm = net.nrm.slice(), idx = net.indices.slice();
  if (mirror) {
    for (let k = 0; k < pos.length; k += 3) { pos[k] = -pos[k]; nrm[k] = -nrm[k]; }
    for (let t = 0; t < idx.length; t += 3) { const a = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = a; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.addGroup(0, net.gold, 0);
  g.addGroup(net.gold, idx.length - net.gold, 1);
  return g;
}

export class Jewels {
  readonly group = new THREE.Group();
  private chain: Skinned;
  private chainPos: THREE.BufferAttribute;
  private chainNrm: THREE.BufferAttribute;
  private shownAt = -1;
  private studs: THREE.Mesh[] = [];
  private drops: THREE.Mesh[] = [];
  /** per ear: where the pearl is and how fast it goes, in the world; whether it has been hung yet */
  private bob = [new THREE.Vector3(), new THREE.Vector3()];
  private vel = [new THREE.Vector3(), new THREE.Vector3()];
  private hung = false;
  /** something of it still swings */
  busy = false;

  constructor(rig: UpperRig) {
    // (Gold, pearl, the patent leather of the shoes and the satin of the sash are one kind of material with different
    // numbers, both sides drawn and a coat on each, however thin: so the driver has one program to make for the four,
    // which a visitor would otherwise wait for before the first picture.)
    const gold = new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#e2b866'), metalness: 1, roughness: 0.28, clearcoat: 0.01, clearcoatRoughness: 0.28, envMapIntensity: 1.5, side: THREE.DoubleSide });
    const pearl = new THREE.MeshPhysicalMaterial({ color: new THREE.Color('#f5e9e2'), metalness: 0, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.25, envMapIntensity: 1.1, side: THREE.DoubleSide });
    const lace = makeNecklace();
    this.chain = new Skinned(lace);
    this.chain.skin(rig, true);
    const g = geometry(lace);
    this.chainPos = (g.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.chainNrm = (g.attributes.normal as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    const chain = new THREE.Mesh(g, [gold, pearl]);
    chain.frustumCulled = false;
    chain.receiveShadow = true;
    this.group.add(chain);
    const stud = makeStud(), drop = makeDrop();
    for (let s = 0; s < 2; s++) {
      const a = new THREE.Mesh(geometry(stud, s === 1), [gold, pearl]), b = new THREE.Mesh(geometry(drop), [gold, pearl]);
      a.matrixAutoUpdate = false;
      a.frustumCulled = b.frustumCulled = false;
      b.castShadow = true;
      a.receiveShadow = b.receiveShadow = true;
      this.studs.push(a); this.drops.push(b);
      this.group.add(a, b);
    }
  }

  /** the bones above the waist have moved: the chain round the neck goes with them */
  skin(rig: UpperRig) { this.chain.skin(rig); }

  /** bring the chain to where it lay `at` of the way from the step before the last to the last; `moved`: it has been skinned anew */
  sync(at: number, moved: boolean) {
    if (!moved && at === this.shownAt) return;
    this.shownAt = at;
    const out = this.chainPos.array as Float32Array, a = this.chain.prevPos, b = this.chain.pos;
    if (at >= 1) out.set(b);
    else for (let k = 0; k < out.length; k++) out[k] = a[k] + (b[k] - a[k]) * at;
    (this.chainNrm.array as Float32Array).set(this.chain.nrm);
    this.chainPos.needsUpdate = this.chainNrm.needsUpdate = true;
  }

  /** set what is on the head where the head is shown, and let what hangs there hang for `dt` seconds more */
  update(now: Stand, dt: number) {
    const R = now.R, T = now.T, b = UB.HEAD, r = b * 9, t = b * 3, L = JEWELS.hang.long, rest = lobeAt();
    const lobe = new THREE.Vector3(), d = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
    let busy = false;
    for (let s = 0; s < 2; s++) {
      const m = s === 0 ? 1 : -1, x = m * rest[0], y = rest[1], z = rest[2];
      this.studs[s].matrix.set(R[r], R[r + 1], R[r + 2], T[t], R[r + 3], R[r + 4], R[r + 5], T[t + 1], R[r + 6], R[r + 7], R[r + 8], T[t + 2], 0, 0, 0, 1);
      this.studs[s].matrixWorldNeedsUpdate = true;
      lobe.set(R[r] * x + R[r + 1] * y + R[r + 2] * z + T[t], R[r + 3] * x + R[r + 4] * y + R[r + 5] * z + T[t + 1], R[r + 6] * x + R[r + 7] * y + R[r + 8] * z + T[t + 2]);
      const p = this.bob[s], v = this.vel[s];
      if (!this.hung) { p.copy(lobe).addScaledVector(down, L); v.set(0, 0, 0); }
      // (in steps short enough for something this small that swings this fast)
      for (let left = Math.min(dt, 0.05); left > 1e-5; left -= 0.008) {
        const h = Math.min(0.008, left);
        v.y -= G * h;
        v.multiplyScalar(Math.exp(-DAMP * h));
        p.addScaledVector(v, h);
        // it stays its length from the lobe, and what of its speed went along the chain is gone
        d.subVectors(p, lobe);
        const len = d.length() || 1;
        d.multiplyScalar(1 / len);
        // (not in under the ear: the way out of the head there is the head's own x)
        const out = m * (R[r] * d.x + R[r + 3] * d.y + R[r + 6] * d.z);
        if (out < -INWARD) { d.x -= m * R[r] * (out + INWARD); d.y -= m * R[r + 3] * (out + INWARD); d.z -= m * R[r + 6] * (out + INWARD); d.normalize(); v.multiplyScalar(0.5); }
        p.copy(lobe).addScaledVector(d, L);
        v.addScaledVector(d, -v.dot(d));
      }
      d.subVectors(p, lobe).normalize();
      if (v.lengthSq() > 4e-6) busy = true;
      const drop = this.drops[s];
      drop.position.copy(lobe);
      drop.quaternion.setFromUnitVectors(down, d);
    }
    this.hung = true;
    this.busy = busy;
  }
}
