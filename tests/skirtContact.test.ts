import { Matrix4, BufferAttribute, BufferGeometry } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { expect, it } from 'vitest';
import { Balance } from '../src/body/balance';
import { BodyMesh } from '../src/body/bodyMesh';
import { Flesh } from '../src/body/flesh';
import { PoseController } from '../src/body/ik';
import { BodyCollider } from '../src/body/sdf';
import { Skeleton } from '../src/body/skeleton';
import { Skirt, SU, SV } from '../src/sim/skirt';
import { SkirtContact } from '../src/sim/skirtContact';

it('separates intact folds even after a tear elsewhere, without stitching the crack back together', () => {
  const width = 8, size = width * 4;
  const weak = new Uint8Array(size), loose = new Uint8Array(size), nInc = new Uint8Array(size);
  const contact = new SkirtContact(width, size, weak, loose, nInc);
  const prev = new Float32Array(size * 3), pos = new Float32Array(size * 3);
  const invM = new Float32Array(size).fill(1);
  for (const p of [0, 1, 2, 3]) {
    nInc[p] = nInc[p + 3 * width] = 2;
    invM[p] = 0;
    prev[p * 3] = prev[(p + 3 * width) * 3] = p * 0.04;
    prev[(p + 3 * width) * 3 + 2] = 0.012;
  }
  weak[1] = 1;
  loose[2] = 1;
  nInc[3] = 0;
  pos.set(prev);
  for (let p = 3 * width; p < 3 * width + 4; p++) pos[p * 3 + 2] = -0.001;
  contact.solve(pos, prev, invM, 0);
  expect(pos[2]).toBe(0);
  expect(pos[3 * width * 3 + 2]).toBeGreaterThan(0.005);
  for (let p = 3 * width + 1; p < 3 * width + 4; p++) expect(pos[p * 3 + 2]).toBeCloseTo(-0.001, 6);
});

/** how far up the hem is pushed, metres: half the length of the skirt */
const LIFT = 0.12;

it('keeps the hem from passing through the skirt when pushed up and inward, then released', () => {
  const dt = 1 / 60;
  const body = new BodyMesh(), skel = new Skeleton(), col = new BodyCollider();
  col.bind(skel.o, skel.R, skel.restO);
  const pose = new PoseController(skel), balance = new Balance(skel, body);
  body.flesh = new Flesh(body);
  balance.alive = 0;
  function stand() {
    pose.update(dt);
    balance.update(dt);
    skel.update();
    body.skin(skel);
  }
  for (let i = 0; i < 3; i++) stand();
  const s = new Skirt();
  s.skin = body;
  s.settle(col, skel);
  const o = ((SV - 2) * SU + SU / 4) * 3;
  const from = Array.from(s.pos.slice(o, o + 3));
  expect(s.grab(from)).toBe(true);

  // Intersect the physical sheet with itself, independently of the contact
  // spheres. Each pair of triangles is one grid cell. Skip touching cells.
  s.rebuildIndex();
  expect(s.indexCount).toBe(SU * (SV - 1) * 6);
  const geo = new BufferGeometry(), identity = new Matrix4();
  geo.setAttribute('position', new BufferAttribute(s.pos.subarray(0, s.n * 3), 3));
  const indices = s.index.slice(0, s.indexCount).map(v => s.cc[v]);
  expect(Math.max(...indices)).toBe(s.n - 1);
  geo.setIndex(new BufferAttribute(indices, 1));
  const sheet = new MeshBVH(geo, { indirect: true });
  const rendered = new BufferGeometry();
  rendered.setAttribute('position', new BufferAttribute(s.rPos, 3));
  rendered.setIndex(new BufferAttribute(s.index.slice(0, s.indexCount), 1));
  const pleats = new MeshBVH(rendered, { indirect: true });
  // Include faces wholly on the outside or opened enough to be drawn, as
  // in skirtMaterial. A closed pleat hides its return under the next panel.
  function exposed(triangle: number) {
    let outside = true, open = true;
    for (let k = 0; k < 3; k++) {
      const v = s.index[3 * triangle + k] * 4;
      if (s.rFold[v] < -0.0004) outside = false;
      if (s.rFold[v + 3] < 0.005) open = false;
    }
    return outside || open;
  }
  for (let i = 1; i <= 50; i++) {
    if (i === 41) s.release();
    // (a skirt cut to the body has no fullness to gather: lifted further than this by its hem, it tears)
    if (i <= 30) s.moveGrab([from[0] - 0.05 * i / 30, from[1] + LIFT * i / 30, from[2]]);
    stand();
    s.step(dt, col, skel, 0);
    s.updateNormals();
    s.updatePleats();
    if (![10, 20, 30, 40, 44, 50].includes(i)) continue;
    expect(s.damaged).toBe(false);
    if (i === 30) expect(s.pos[o + 1] - from[1]).toBeGreaterThan(LIFT - 0.04);
    sheet.refit();
    const through = sheet.bvhcast(sheet, identity, {
      intersectsTriangles(a, b, ia, ib) {
        if (ia >= ib) return false;
        const ca = ia >> 1, cb = ib >> 1;
        const du = Math.abs(ca % SU - cb % SU);
        if ((du <= 1 || du === SU - 1) && Math.abs(Math.floor(ca / SU) - Math.floor(cb / SU)) <= 1) return false;
        return a.intersectsTriangle(b);
      },
    });
    expect(through, `step ${i}`).toBe(false);
    // Distant rows can intersect after pleat reconstruction even with a
    // clear physical sheet, both while held and just after release.
    pleats.refit();
    const crossed = pleats.bvhcast(pleats, identity, {
      intersectsTriangles(a, b, ia, ib) {
        if (Math.floor(ib / (2 * SU)) - Math.floor(ia / (2 * SU)) <= 1) return false;
        return exposed(ia) && exposed(ib) && a.intersectsTriangle(b);
      },
    });
    expect(crossed, `exposed pleats at step ${i}`).toBe(false);
  }
}, 60000);
