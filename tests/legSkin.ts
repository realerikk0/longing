import { BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { BodyMesh } from '../src/body/bodyMesh';
import { H } from '../src/body/figure';

/** Intersect the skin triangles below mid-thigh, independently of the solver's collision shapes. */
export function legsIntersect(body: BodyMesh): boolean {
  const indices: number[][] = [[], []];
  const { indices: tris, rMap, sideOf, rest } = body;
  for (let i = 0; i < tris.length; i += 3) {
    const a = rMap[tris[i]], b = rMap[tris[i + 1]], c = rMap[tris[i + 2]];
    if (a === b || b === c || c === a || rest[3 * a + 1] > H.midThigh) continue;
    indices[sideOf[a]].push(a, b, c);
  }
  const legs = indices.map((index) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(body.pos, 3));
    geometry.setIndex(index);
    return new MeshBVH(geometry);
  });
  return legs[0].bvhcast(legs[1], new Matrix4(), { intersectsTriangles: (a, b) => a.intersectsTriangle(b) });
}
