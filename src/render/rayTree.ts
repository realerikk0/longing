// The tree of all the triangles that stand in the light, laid out for the card to walk.
//
// three-mesh-bvh finds how the triangles are best shared out among its boxes. Its own textures and
// shader functions serve for any ray on any mesh; here some hundred thousand rays go out at every picture, a
// few of them through three hundred boxes, and the picture waits for them. So the tree lies on
// the card in a layout of its own:
//
// - a node holds the boxes of its two children, and what they are, in four texels side by side: one
//   step of the walk reads them together, and a child that the ray misses takes no step of its own;
// - the textures are TREE_W texels across, a power of two, and the place of a number in them is
//   found by a shift and a mask. (The library's are as good as square, whatever that comes to: it
//   divides whole numbers for the place of every texel it reads, and that took half of the time.)
//
// Fitting it to where the triangles are now happens in this layout too, right where the card takes it from.

import * as THREE from 'three';
import { CENTER, MeshBVH } from 'three-mesh-bvh';

/** texels across the textures of the tree, and the bits of a number below that */
const TREE_W = 1024, BITS = 10;
/** texels of a node; floats of a node */
const NODE = 4, FLOATS = NODE * 4;
/** the tree goes no deeper than this (the card keeps a list this long, for every ray, of what it still has to look into), the nodes counted in that join the trees of the single meshes */
const DEEP = 32, JOINTS = 4;
/** no box is parted any further that holds no more triangles than this */
const LEAF = 3;
/** the textures are made a few rows taller than they have to be, by so many at a time: a skirt loses a few triangles whenever a rag that was torn off it is gone, and clothes are put on and off */
const SPARE = 8;

const texture = (data: Float32Array | Uint32Array, rows: number) => {
  const whole = data instanceof Uint32Array;
  const t = new THREE.DataTexture(data as Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>, TREE_W, rows, whole ? THREE.RGBAIntegerFormat : THREE.RGBAFormat, whole ? THREE.UnsignedIntType : THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
};

/** a mesh that stands in the light: where its vertices are now, and the triangles it has now */
export interface RayPart {
  pos: Float32Array;
  index: ArrayLike<number>;
  /** how many of the indices are in use */
  count: number;
  /** the vertex of the skin that stands where each of its vertices does, whose light a ray that comes here finds (-1, or none at all: it is cloth) */
  skin?: Int32Array;
  /** its triangles do not stay as they are: it can be cut */
  cut?: boolean;
}

/** how the triangles of one mesh are shared out among boxes: a tree of its own, all its numbers counted from 0 */
interface Branch {
  /** two to a node: its children, each a node (its number) or a leaf (-1 less its first triangle). No node comes before the one it hangs from */
  kids: Int32Array;
  /** four numbers to a triangle, those of a leaf side by side: its vertices, and 1 if it is the last of its leaf */
  tris: Uint32Array;
  /** the vertices of the leaves (three times their number), each once to a leaf; from which of these on those of every child stand here */
  verts: Int32Array;
  from: Int32Array;
}

function grow(part: RayPart, pos: Float32Array): Branch {
  // (of a mesh that has been cut down to nothing: one triangle without extent, which no ray meets)
  const geo = new THREE.BufferGeometry(), index = new Uint32Array(Math.max(3, part.count)), kids: number[] = [], many: number[] = [], open: number[] = [], filled: number[] = [];
  for (let k = 0; k < part.count; k++) index[k] = part.index[k];
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // (its triangles are put in another order here)
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  // (split at the middle: as quick to walk here as the surface-area split, and quicker to build)
  const bvh = new MeshBVH(geo, { strategy: CENTER, targetLeafSize: LEAF, maxDepth: DEEP - JOINTS, verbose: false });
  let nodes = 0;
  bvh.traverse((depth, leaf, _box, first, count) => {
    const it = leaf ? -1 - first : nodes++;
    // (one leaf is all there is: a node whose children are both that leaf)
    for (const k of depth > 0 ? [open[depth - 1] * 2 + filled[depth - 1]++] : leaf ? [0, 1] : []) {
      kids[k] = it;
      many[k] = leaf ? count : 0;
    }
    if (!leaf) { open[depth] = it; filled[depth] = 0; }
  });
  const tris = new Uint32Array((index.length / 3) * 4), verts: number[] = [], from = new Int32Array(kids.length + 1);
  for (let t = 0; t < index.length / 3; t++) for (let c = 0; c < 3; c++) tris[t * 4 + c] = index[t * 3 + c];
  for (let k = 0; k < kids.length; k++) {
    const start = (from[k] = verts.length), first = -1 - kids[k];
    if (first < 0) continue;
    for (let i = first * 3; i < (first + many[k]) * 3; i++) {
      const v = index[i] * 3;
      let j = start;
      while (j < verts.length && verts[j] !== v) j++;
      if (j === verts.length) verts.push(v);
    }
    tris[(first + many[k] - 1) * 4 + 3] = 1;
  }
  from[kids.length] = verts.length;
  return { kids: Int32Array.from(kids), tris, verts: Int32Array.from(verts), from };
}

/** the boxes of these children, the last first; `pos`: their vertices, `node`: which node the first two are of (and their numbers are counted from) */
function fitBoxes(box: Float32Array, { kids, from, verts }: Pick<Branch, 'kids' | 'from' | 'verts'>, pos: Float32Array, node: number) {
  for (let k = kids.length - 1; k >= 0; k--) {
    const it = kids[k], o = node * FLOATS + k * 8;
    let x0: number, y0: number, z0: number, x1: number, y1: number, z1: number;
    if (it >= 0) {
      const a = (node + it) * FLOATS;
      x0 = Math.min(box[a], box[a + 8]); y0 = Math.min(box[a + 1], box[a + 9]); z0 = Math.min(box[a + 2], box[a + 10]);
      x1 = Math.max(box[a + 4], box[a + 12]); y1 = Math.max(box[a + 5], box[a + 13]); z1 = Math.max(box[a + 6], box[a + 14]);
    } else {
      let i = from[k], v = verts[i];
      x0 = x1 = pos[v]; y0 = y1 = pos[v + 1]; z0 = z1 = pos[v + 2];
      for (const e = from[k + 1]; ++i < e;) {
        v = verts[i];
        const x = pos[v], y = pos[v + 1], z = pos[v + 2];
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z);
        x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
      }
    }
    box[o] = x0; box[o + 1] = y0; box[o + 2] = z0;
    box[o + 4] = x1; box[o + 5] = y1; box[o + 6] = z1;
  }
}

export class RayTree {
  readonly uniforms = {
    /** four texels a node: least and greatest corner of its left child's box, then of its right one's. In the fourth
     * number of each least corner stands what that child is: a node (its number), or a leaf (-1 less its first triangle) */
    uNodes: { value: null as THREE.DataTexture | null },
    /** a triangle a texel: its three vertices, and 1 if it is the last of its leaf */
    uTris: { value: null as THREE.DataTexture | null },
    /** a vertex a texel: where it is, and which vertex of the skin it stands for (-1: it is cloth) */
    uVerts: { value: null as THREE.DataTexture | null },
  };
  /** where the vertices of all the meshes are, one mesh after the other: write here, then fit() */
  pos: Float32Array = new Float32Array(0);
  /** how many nodes it has */
  nodes = 0;
  /** the tree of each mesh, where its vertices stand, and which node of all it begins with */
  private branches: { of: Branch; pos: Float32Array; node: number }[] = [];
  /** the nodes that join them, two and two: these come first */
  private joints: Pick<Branch, 'kids' | 'from' | 'verts'> = { kids: new Int32Array(0), from: new Int32Array(0), verts: new Int32Array(0) };
  /** the branches grown so far, by the triangles of their meshes */
  private readonly grown = new WeakMap<object, { of: Branch; count: number }>();

  /**
   * Take these meshes as they are now. Each has a branch of its own, which stays as it is as long
   * as its triangles do: when the skirt is cut, it alone is shared out anew (`stale`: those that can be
   * cut have been), in a tenth of the time that the whole figure takes. Returns whether any that can be cut
   * was shared out.
   */
  build(parts: RayPart[], stale = true): boolean {
    const n = parts.map((p) => p.pos.length / 3), sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
    this.pos = new Float32Array(sum(n) * 3);
    let vert = 0, tri = 0, node = parts.length - 1, shared = false;
    const at = this.room('uVerts', sum(n)) as Float32Array, list = this.room('uTris', sum(parts.map((p) => Math.max(1, p.count / 3)))) as Uint32Array;
    const branches = parts.map((p, i) => {
      const pos = this.pos.subarray(vert * 3, (vert + n[i]) * 3);
      pos.set(p.pos);
      let has = this.grown.get(p.index);
      if (!has || has.count !== p.count || (p.cut && stale)) { this.grown.set(p.index, (has = { of: grow(p, pos), count: p.count })); shared ||= !!p.cut; }
      const { kids, tris } = has.of, branch = { of: has.of, pos, node, tri };
      for (let v = 0; v < n[i]; v++) at[(vert + v) * 4 + 3] = p.skin ? p.skin[v] : -1;
      for (let k = 0; k < tris.length; k += 4) {
        const o = tri * 4 + k;
        list[o] = tris[k] + vert; list[o + 1] = tris[k + 1] + vert; list[o + 2] = tris[k + 2] + vert; list[o + 3] = tris[k + 3];
      }
      vert += n[i];
      tri += tris.length / 4;
      node += kids.length / 2;
      return branch;
    });
    const box = this.room('uNodes', node * NODE) as Float32Array;
    for (const { of: { kids }, node, tri } of branches)
      for (let k = 0; k < kids.length; k++) box[node * FLOATS + k * 8 + 3] = kids[k] >= 0 ? kids[k] + node : kids[k] - tri;
    const joints: number[] = [];
    let next = 0;
    const join = (from: number, to: number): number => {
      if (to - from === 1) return branches[from].node;
      const it = next++, mid = (from + to) >> 1;
      box[it * FLOATS + 3] = joints[it * 2] = join(from, mid);
      box[it * FLOATS + 11] = joints[it * 2 + 1] = join(mid, to);
      return it;
    };
    join(0, parts.length);
    this.joints.kids = Int32Array.from(joints);
    this.branches = branches;
    this.nodes = node;
    this.fit();
    return shared;
  }

  /** the numbers of a texture with room for so many texels: the one that is there, if it is as tall as it has to be */
  private room(name: keyof RayTree['uniforms'], texels: number): Float32Array | Uint32Array {
    const u = this.uniforms[name], rows = Math.max(1, Math.ceil(texels / TREE_W / SPARE)) * SPARE;
    if (u.value?.image.height !== rows) {
      u.value?.dispose();
      const n = rows * TREE_W * 4;
      u.value = texture(name === 'uTris' ? new Uint32Array(n) : new Float32Array(n), rows);
    }
    u.value.needsUpdate = true;
    return u.value.image.data as unknown as Float32Array | Uint32Array;
  }

  /** fit the boxes to where the vertices are now */
  fit() {
    const { uNodes, uVerts } = this.uniforms, { pos } = this;
    const box = uNodes.value!.image.data as Float32Array, at = uVerts.value!.image.data as Float32Array;
    for (const b of this.branches) fitBoxes(box, b.of, b.pos, b.node);
    fitBoxes(box, this.joints, pos, 0);
    for (let v = 0, n = pos.length / 3; v < n; v++) {
      at[v * 4] = pos[v * 3];
      at[v * 4 + 1] = pos[v * 3 + 1];
      at[v * 4 + 2] = pos[v * 3 + 2];
    }
    uNodes.value!.needsUpdate = uVerts.value!.needsUpdate = true;
  }
}

/** a ray's walk through the tree: until something is in its way, or until what is nearest is found */
const walk = (nearest: boolean) => /* glsl */ `
  vec3 inv = 1.0 / d;
  int still[${DEEP}], left = 0, at = 0;
  for (;;) {
    if (at >= 0) {
      ivec2 c = ivec2((at << 2) & ${TREE_W - 1}, at >> ${BITS - 2});
      vec4 a0 = texelFetch(uNodes, c, 0), a1 = texelFetch(uNodes, c + ivec2(1, 0), 0), b0 = texelFetch(uNodes, c + ivec2(2, 0), 0), b1 = texelFetch(uNodes, c + ivec2(3, 0), 0);
      vec3 p = inv * (a0.xyz - o), q = inv * (a1.xyz - o), into = min(p, q), out_ = max(p, q);
      float a = max(max(into.x, into.y), max(into.z, 0.0));
      bool inA = a <= min(min(out_.x, out_.y), min(out_.z, tmax));
      p = inv * (b0.xyz - o); q = inv * (b1.xyz - o); into = min(p, q); out_ = max(p, q);
      float b = max(max(into.x, into.y), max(into.z, 0.0));
      bool inB = b <= min(min(out_.x, out_.y), min(out_.z, tmax));
      if (inA && inB) {
        // (the nearer one first)
        still[left++] = int(a <= b ? b0.w : a0.w);
        at = int(a <= b ? a0.w : b0.w);
        continue;
      }
      if (inA || inB) { at = int(inA ? a0.w : b0.w); continue; }
    } else {
      for (int i = -1 - at; ; i++) {
        uvec4 f = texelFetch(uTris, ivec2(i & ${TREE_W - 1}, i >> ${BITS}), 0);
        vec4 a = vertexAt(f.x);
        vec3 e1 = vertexAt(f.y).xyz - a.xyz, e2 = vertexAt(f.z).xyz - a.xyz, n = cross(e1, e2), ao = o - a.xyz, q = cross(ao, d);
        float k = -1.0 / dot(d, n), dist = dot(ao, n) * k;
        vec2 on = vec2(dot(e2, q), -dot(e1, q)) * k;
        if (min(min(on.x, on.y), 1.0 - on.x - on.y) >= -1e-5 && dist > (a.w >= 0.0 ? 0.0 : uClothThru) && dist < tmax) ${nearest ? '{ tmax = dist; hit = f.xyz; where = vec3(1.0 - on.x - on.y, on); found = true; }' : 'return true;'}
        if (f.w == 1u) break;
      }
    }
    if (left == 0) return ${nearest ? 'found' : 'false'};
    at = still[--left];
  }`;

/**
 * The walk, for a shader: needs `uClothThru`. Cloth that close over where a ray starts lets it
 * through: the waistband and the top of the skirt lie a few millimetres off the skin, and the skin
 * under them would be black to every ray. That is right, but the skin beside the band shares
 * triangles with it, and the black would run out over them.
 */
export const WALK = /* glsl */ `
uniform highp sampler2D uNodes;
uniform highp usampler2D uTris;
uniform highp sampler2D uVerts;
vec4 vertexAt(uint i) { return texelFetch(uVerts, ivec2(i & ${TREE_W - 1}u, i >> ${BITS}u), 0); }
// Whether a mesh lies on the ray within tmax: until the first triangle that does, not the nearest.
bool blocked(vec3 o, vec3 d, float tmax) {${walk(false)}
}
// The nearest mesh on the ray, before tmax (which becomes how far it is): its triangle, and where on it.
bool nearest(vec3 o, vec3 d, inout float tmax, out uvec3 hit, out vec3 where) {
  bool found = false;
  hit = uvec3(0u);
  where = vec3(0.0);${walk(true)}
}`;
