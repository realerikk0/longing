import * as THREE from 'three';
import type { BodyMesh } from '../body/bodyMesh';
import { H } from '../body/figure';
import { DIM } from '../body/sdf';
import { Y_WAIST } from '../sim/skirt';
import { PANELS, ROOM } from './studio';
import { RAY_W } from './rays';
import { SHARED } from './shade';
import { DETAIL_TILE, FOLLICLE_GRID, FOLLICLES } from './skinDetail';

// The down of the body: the fine, short, all but colourless hair that grows nearly everywhere on
// skin. One hair is a fortieth of a millimetre thick and a few millimetres long, and from two
// paces off none of them can be told. What they do together can: skin lit from behind has a soft
// bright edge where smooth skin would end in a line, and from near by it is the hairs, more than
// the pores, that say this is skin and not a cast of it.
//
// Every hair is drawn: a narrow ribbon turned to the eye, rooted in a triangle of the skin and
// carried along with it, bent over toward the skin the way hair lies. How many grow where, how
// long and how dark, follows the body: about 14 to the square centimetre on the calf, 17 on the
// thigh, more and finer on the trunk (Otberg et al., "Variations of hair follicle size and
// distribution in different body sites", J. Invest. Dermatol. 122, 2004), longer and darker
// below the knee, none on the soles, the toes and the folds.
//
// A hair is far thinner than a pixel. It is drawn a pixel wide and as faint as the share of the
// pixel it covers; from far off only some of the hairs are drawn, each standing for several.
//
// The light a hair gives back is that of a glass fibre with a rough skin: a glint off its
// surface, light that has gone through it and comes out ahead (the bright edge against the
// light), and light that has gone in, round the back and out again, tinted by what pigment there
// is (Marschner et al., "Light Scattering from Human Hair Fibers", SIGGRAPH 2003, in the short
// form of Karis, "Physically Based Hair Shading in Unreal", SIGGRAPH 2016 course notes).

/** pieces a hair is drawn in */
const SEG = 4;
/** a pixel of this size (metres on the skin, where the camera looks) or finer shows every hair */
const FINE_PIXEL = 0.0004;
/** a pixel coarser than this shows no bend in a hair: it is drawn as one straight piece */
const STRAIGHT_PIXEL = 0.0005;
/** the least share of the hairs that is drawn, from however far off */
const LEAST = 0.12;

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bell = (...d: number[]) => {
  let s = 0;
  for (const v of d) s += v * v;
  return Math.exp(-s);
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** smooth noise over space, 0..1 */
function noise3(x: number, y: number, z: number) {
  const h = (i: number, j: number, k: number) => {
    let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t);
  const fx = s(x - i), fy = s(y - j), fz = s(z - k);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(i, j, k), h(i + 1, j, k), fx), l(h(i, j + 1, k), h(i + 1, j + 1, k), fx), fy),
    l(l(h(i, j, k + 1), h(i + 1, j, k + 1), fx), l(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), fx), fy),
    fz,
  );
}

/** what grows at a place of the body at rest */
interface Growth {
  /** hairs to the square centimetre */
  per: number;
  /** length, metres, and half the thickness */
  len: number;
  rad: number;
  /** how much pigment: 0 the clear down, 1 dark hair */
  tone: number;
  /** how far from upright a hair leaves the skin, radians */
  lean: number;
  /** the way the hair lies, in the room of the rest pose (not yet laid on the skin) */
  way: [number, number, number];
}

function growth(x: number, y: number, z: number, nx: number, ny: number, nz: number): Growth {
  const sg = x < 0 ? -1 : 1, ax = Math.abs(x);
  /** how far the skin faces away from the other leg */
  const out = nx * sg;
  const fz = z - DIM.ANKLE[2];
  // how much of each part of the body a place is
  const trunk = ss(H.crotch + 0.01, H.crotch + 0.07, y);
  const thigh = (1 - trunk) * ss(H.kneeJoint + 0.03, H.kneeJoint + 0.1, y);
  const knee = (1 - trunk) * (1 - thigh) * ss(H.kneeJoint - 0.1, H.kneeJoint - 0.04, y);
  const foot = 1 - ss(H.ankleJoint + 0.015, H.ankleJoint + 0.06, y);
  const shin = (1 - trunk) * (1 - thigh) * (1 - knee) * (1 - foot);

  let per = 22 * trunk + 16 * thigh + 7 * knee + 13 * shin;
  // the inside of the thigh has less, the hollow of the knee and the kneecap next to none
  per *= 1 - 0.5 * thigh * ss(0.3, 0.8, -out);
  per *= 1 - 0.7 * bell((y - H.kneeJoint) / 0.05) * ss(0.2, 0.7, Math.abs(nz));
  // between the legs, and where the legs meet the trunk in front: none (the figure is a dress form there)
  per *= 1 - ss(0.35, 0.75, -out) * bell((y - H.crotch) / 0.05);
  per *= 1 - Math.min(1, 1.8 * bell(x / 0.06, (y - (H.crotch + 0.025)) / 0.05) * ss(-0.2, 0.3, nz));
  // none where the skin of the trunk takes over (WAIST_SEAM of body/upperMesh.ts): that has no down
  per *= 1 - ss(H.top - 0.11, H.top - 0.04, y);
  // the foot: a little on the instep and around the ankle, none on the sole, the heel and the toes
  per += foot * 4 * ss(0.3, 0.7, ny) * (1 - ss(0.07, 0.1, fz)) * ss(0.03, 0.05, y);

  const len = 0.0024 * trunk + 0.0033 * thigh + 0.003 * knee + 0.0044 * shin + 0.0028 * foot;
  const rad = (7 * trunk + 8.5 * thigh + 9.5 * knee + 12 * shin + 11 * foot) * 1e-6;
  const tone = 0.05 * trunk + 0.14 * thigh + 0.22 * knee + 0.36 * shin + 0.28 * foot
    // (a little more, and a little longer, down the middle of the belly below the navel)
    + 0.12 * trunk * bell(x / 0.014) * ss(-0.2, 0.3, nz) * (1 - ss(H.navel - 0.02, H.navel + 0.01, y));
  const lean = 1.02 * trunk + 1.1 * thigh + 1.12 * knee + 1.22 * shin + 1.15 * foot;

  // The hair lies in streams. Down the leg, a little outward and to the back; on the trunk
  // downward and in toward the middle; on the foot forward to the toes.
  const lower = 1 - trunk, mid = ss(0.004, 0.05, ax);
  const way: [number, number, number] = [
    lower * 0.22 * sg - trunk * 0.55 * sg * mid,
    -1 + foot * 0.75,
    -0.25 * lower * (1 - foot) + foot * 1.0,
  ];
  return { per, len, rad, tone, lean, way };
}

// One projected pore can carry one hair. Use the strongest of the three texture projections
// (zy, xz, xy as in skinMaterial), then lift each centre back onto the triangle. The fraction
// that grow hair accounts for the area lost to projection. The barycentric pair goes on being
// valid as the skin stretches, all the way across the seams and through negative tile indices.
function rootsOnFace(
  rest: Float32Array, a: number, e1: number[], e2: number[], nx: number, ny: number, nz: number,
  want: number, rnd: () => number, roots: number[],
) {
  roots.length = 0;
  const x = Math.abs(nx), y = Math.abs(ny), z = Math.abs(nz);
  const axis = x >= y && x >= z ? 0 : y >= z ? 1 : 2;
  const i = axis === 0 ? 2 : 0, j = axis === 1 ? 2 : 1;
  const n = FOLLICLE_GRID, scale = n / DETAIL_TILE;
  const s = rest[a + i] * scale, t = rest[a + j] * scale;
  const ds1 = e1[i] * scale, dt1 = e1[j] * scale, ds2 = e2[i] * scale, dt2 = e2[j] * scale;
  const det = ds1 * dt2 - ds2 * dt1;
  if (Math.abs(det) < 1e-9) return;
  const chance = Math.min(1, 2 * want / Math.abs(det));
  const x0 = Math.floor(s + Math.min(0, ds1, ds2)), x1 = Math.floor(s + Math.max(0, ds1, ds2));
  const y0 = Math.floor(t + Math.min(0, dt1, dt2)), y1 = Math.floor(t + Math.max(0, dt1, dt2));
  for (let row = y0; row <= y1; row++) for (let col = x0; col <= x1; col++) {
    const tileX = Math.floor(col / n), tileY = Math.floor(row / n);
    const site = FOLLICLES[(row - tileY * n) * n + (col - tileX * n)];
    const ds = (tileX + site[0]) * n - s, dt = (tileY + site[1]) * n - t;
    const u = (ds * dt2 - dt * ds2) / det, v = (dt * ds1 - ds * dt1) / det;
    if (u >= 0 && v >= 0 && u + v < 1 && rnd() < chance) roots.push(u, v);
  }
}

const VERT = /* glsl */ `
uniform sampler2D uSkinPos;
uniform sampler2D uSkinNrm;
uniform sampler2D uRt0;
uniform sampler2D uRt1;
uniform sampler2D uKnitBuf;
uniform float uRtW;
uniform float uHosOn;
uniform float uSkirtOn;
uniform float uKnitMid;
// the size of a pixel a metre from the eye, metres
uniform float uPixel;
// how many of the hairs are drawn, and how many each of them stands for
uniform float uDrawn;
uniform float uEach;
uniform float uBend;
uniform float uThick;
uniform float uLong;
uniform float uDark;
uniform vec3 uLampDir[4];
uniform vec3 uLampE[4];
uniform vec3 uAmbient;
// the three vertices of the skin a hair grows between
attribute vec3 aV;
// where between them (.xy), how far from upright it leaves the skin (.z), how far it bends over (.w)
attribute vec4 aRoot;
// the way it lies, along the first two edges of its triangle (.xy); how far it turns aside (.z); its pigment (.w)
attribute vec4 aLie;
// its length and half its thickness, metres; how high it grows on the body at rest; how open its place is
attribute vec4 aShape;
varying vec3 vCol;
// across the ribbon, pixels from its middle (.x); half its width (.y); the share of a pixel the hair covers (.z)
varying vec3 vEdge;
// how much of what is behind it the hair hides, where it covers
varying float vBlock;

ivec2 at(float i) { int k = int(i + 0.5); return ivec2(k % ${RAY_W}, k / ${RAY_W}); }
// The way a hair points at u of its length, on skin that faces n and where it lies along tg (bn
// is across): it leaves the skin leaning, bends over as it goes, and turns a little aside.
vec3 lie(vec3 n, vec3 tg, vec3 bn, float u) {
  float phi = min(aRoot.z + aRoot.w * u * u, 1.5), psi = aLie.z * u;
  return n * cos(phi) + (tg * cos(psi) + bn * sin(psi)) * sin(phi);
}

const float AREA = 0.16;
float fibreG(float b, float t) { return exp(-0.5 * t * t / (b * b)) / (2.5066283 * b); }
float fibreF(float c) { float m = 1.0 - c, m2 = m * m; return 0.0465 + 0.9535 * m2 * m2 * m; }
// What a hair along t gives back to v of light from l: the glint off its surface, the light that
// went through it, and the light that went in, round the back and out again. base is what a
// thickness of the hair lets through.
vec3 fibre(vec3 t, vec3 l, vec3 v, vec3 base) {
  float vl = dot(v, l), sl = clamp(dot(t, l), -1.0, 1.0), sv = clamp(dot(t, v), -1.0, 1.0);
  float cd = cos(0.5 * abs(asin(sv) - asin(sl)));
  vec3 lp = l - sl * t, vp = v - sv * t;
  float cphi = dot(lp, vp) * inversesqrt(dot(lp, lp) * dot(vp, vp) + 1e-4);
  float chalf = sqrt(clamp(0.5 + 0.5 * cphi, 0.0, 1.0));
  const float SHIFT = 0.035, R2 = 0.1;
  // the glint
  float sa = sin(-2.0 * SHIFT), ca = cos(-2.0 * SHIFT);
  float off = 2.0 * sa * (ca * chalf * sqrt(max(1.0 - sv * sv, 0.0)) + sa * sv);
  vec3 s = vec3(fibreG(max((AREA + R2) * 1.4142 * chalf, 0.03), sl + sv - off) * 0.25 * chalf * fibreF(sqrt(clamp(0.5 + 0.5 * vl, 0.0, 1.0))));
  // through
  float a = 1.0 / (1.19 / cd + 0.36 * cd);
  float h = chalf * (1.0 + a * (0.6 - 0.8 * cphi));
  float f = fibreF(cd * sqrt(clamp(1.0 - h * h, 0.0, 1.0)));
  s += fibreG(AREA + 0.5 * R2, sl + sv - SHIFT) * exp(-3.65 * cphi - 3.98) * (1.0 - f) * (1.0 - f)
    * pow(base, vec3(0.5 * sqrt(max(1.0 - h * h * a * a, 0.0)) / cd));
  // in, round the back, and out
  f = fibreF(cd * 0.5);
  s += fibreG(AREA + 2.0 * R2, sl + sv - 4.0 * SHIFT) * exp(17.0 * cphi - 16.78) * (1.0 - f) * (1.0 - f) * f * pow(base, vec3(0.8 / cd));
  return s;
}

void main() {
  vCol = vec3(0.0);
  vEdge = vec3(0.0);
  vBlock = 0.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  float id = float(gl_InstanceID);
  // (the last tenth of the hairs that are drawn come in by degrees, so none appears at once)
  float share = clamp((uDrawn - id) / max(0.1 * uDrawn, 1.0), 0.0, 1.0);
  if (share <= 0.0) return;

  ivec2 i0 = at(aV.x), i1 = at(aV.y), i2 = at(aV.z);
  vec3 p0 = texelFetch(uSkinPos, i0, 0).xyz, p1 = texelFetch(uSkinPos, i1, 0).xyz, p2 = texelFetch(uSkinPos, i2, 0).xyz;
  vec3 b = vec3(1.0 - aRoot.x - aRoot.y, aRoot.xy);
  vec3 root = b.x * p0 + b.y * p1 + b.z * p2;
  vec3 n = normalize(b.x * texelFetch(uSkinNrm, i0, 0).xyz + b.y * texelFetch(uSkinNrm, i1, 0).xyz + b.z * texelFetch(uSkinNrm, i2, 0).xyz);
  vec3 eye = normalize(cameraPosition - root);
  // on the far side of the body: not seen (a hair is too short to show over the edge from there)
  if (dot(n, eye) < -0.4) return;
  vec4 rc = projectionMatrix * viewMatrix * vec4(root, 1.0);
  if (rc.w <= 0.0 || any(greaterThan(abs(rc.xy), vec2(rc.w * 1.1)))) return;

  // Where the tights lie over the skin the hair is pressed flat under them and does not show;
  // where they are torn open it stands up again. Under the waistband and the top of the skirt,
  // which lie on the body, likewise.
  float shown = share;
  if (uHosOn > 0.5) {
    ivec2 size = textureSize(uKnitBuf, 0);
    vec4 kb = texelFetch(uKnitBuf, clamp(ivec2((rc.xy / rc.w * 0.5 + 0.5) * vec2(size)), ivec2(0), size - 1), 0);
    if (kb.g < rc.w - uKnitMid + 0.003) shown *= 1.0 - smoothstep(0.02, 0.1, kb.r);
  }
  shown *= 1.0 - uSkirtOn * smoothstep(${(Y_WAIST - 0.15).toFixed(4)}, ${(Y_WAIST - 0.1).toFixed(4)}, aShape.z) * (1.0 - smoothstep(${(Y_WAIST + 0.033).toFixed(4)}, ${(Y_WAIST + 0.04).toFixed(4)}, aShape.z));
  if (shown <= 0.003) return;

  // the way the hair lies, carried along by the skin
  vec3 tg = aLie.x * (p1 - p0) + aLie.y * (p2 - p0);
  tg -= n * dot(tg, n);
  tg *= inversesqrt(max(dot(tg, tg), 1e-16));
  vec3 bn = cross(n, tg);
  // As the hair becomes too small to resolve, slide the three interior vertices down to
  // the root. The last piece then spans the same endpoints as the one-piece ribbon.
  float t = position.y < 1.0 ? position.y * uBend : 1.0;
  float piece = aShape.x * uLong / ${SEG}.0;
  vec3 at_ = root;
  for (int m = 0; m < ${SEG}; m++) {
    float part = t * ${SEG}.0 - float(m);
    if (part <= 0.0) break;
    at_ += lie(n, tg, bn, (float(m) + 0.5) / ${SEG}.0) * (piece * min(part, 1.0));
  }
  vec3 dir = lie(n, tg, bn, t);
  vec4 mv = viewMatrix * vec4(at_, 1.0);
  vec3 v = normalize(cameraPosition - at_);
  vec3 across = cross(dir, v);
  across *= inversesqrt(max(dot(across, across), 1e-12));
  // thick at the root, fine at the tip
  float pix = -mv.z * uPixel;
  float wide = 2.0 * aShape.y * uThick * (1.0 - 0.85 * t * t) / pix;
  float half_ = 0.5 * (max(wide, 1.0) + 1.0);
  vEdge = vec3(position.x * half_, half_, min(wide, 1.0) * shown * uEach);
  mv.xyz += (viewMatrix * vec4(across, 0.0)).xyz * (position.x * half_ * pix);
  gl_Position = projectionMatrix * mv;

  // the light on it: what the rays from the skin found at its root, and none from behind the skin
  vec4 r0 = b.x * texelFetch(uRt0, i0, 0) + b.y * texelFetch(uRt0, i1, 0) + b.z * texelFetch(uRt0, i2, 0);
  float fill = b.x * texelFetch(uRt1, i0, 0).r + b.y * texelFetch(uRt1, i1, 0).r + b.z * texelFetch(uRt1, i2, 0).r;
  float tone = clamp(aLie.w * uDark, 0.0, 1.0);
  vec3 base = mix(vec3(0.86, 0.76, 0.62), vec3(0.2, 0.11, 0.06), tone);
  // (of the light of the room all round, a clear hair mostly passes on what is behind it, which
  // is the skin, and that is seen through it as it is: only what it mirrors is its own)
  vec3 col = uAmbient * mix(1.0, r0.r, uRtW) * aShape.w * (0.07 + 0.1 * base);
  vec4 lit = mix(vec4(1.0), vec4(r0.g, fill, r0.b, r0.a), uRtW);
  for (int i = 0; i < 4; i++) {
    vec3 l = uLampDir[i];
    col += uLampE[i] * (lit[i] * smoothstep(-0.3, 0.15, dot(n, l))) * fibre(dir, l, v, base);
  }
  vCol = col;
  // clear down lets most of what is behind it through; dark hair does not
  vBlock = mix(0.35, 0.92, tone);
}
`;

const FRAG = /* glsl */ `
varying vec3 vCol;
varying vec3 vEdge;
varying float vBlock;
void main() {
  float cover = vEdge.z * clamp(vEdge.y - abs(vEdge.x), 0.0, 1.0);
  if (cover < 0.002) discard;
  gl_FragColor = vec4(vCol, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * cover, cover * vBlock);
}
`;

/** what the down is drawn with */
export function downMaterial(uniforms: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // (the colour comes multiplied by how much of the pixel the hair covers)
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
}

/** the room all round, as light on a hair: the softboxes by how much of the sky each takes up, and the walls */
function ambient(out: THREE.Vector3): THREE.Vector3 {
  out.set(...ROOM.tint).multiplyScalar(ROOM.walls);
  for (const p of Object.values(PANELS)) out.add(new THREE.Vector3(...p.tint).multiplyScalar((p.power * p.w * p.h) / (p.dist * p.dist) / (4 * Math.PI)));
  return out;
}

export class BodyHair {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** hairs in all */
  readonly count: number;
  /** how far off the camera stands from what it looks at, metres: fewer hairs are drawn from afar (set before a picture) */
  range = 1;
  readonly uniforms: {
    /** factors on the thickness, the length and the pigment of every hair */
    uThick: { value: number };
    uLong: { value: number };
    uDark: { value: number };
  } & Record<string, THREE.IUniform>;
  private readonly pos: THREE.DataTexture;
  private readonly nrm: THREE.DataTexture;
  private readonly size = new THREE.Vector2();

  /**
   * @param rRest where the vertices the renderer draws lie at rest, and rRestN which way they face
   * @param open how open each vertex of the body is to the sky, 0..1 (render/skinRegions.ts): none grow in the folds
   * @param rays what the rays from the skin found (Rays.uniforms)
   */
  constructor(
    body: BodyMesh,
    rRest: Float32Array,
    rRestN: Float32Array,
    open: (v: number) => number,
    rays: { uRt0: THREE.IUniform; uRt1: THREE.IUniform; uRtW: THREE.IUniform },
    private readonly lamps: THREE.DirectionalLight[],
  ) {
    const rnd = mulberry32(0x4a17);
    const idx = body.indices, roots: number[] = [];
    const aV: number[] = [], aRoot: number[] = [], aLie: number[] = [], aShape: number[] = [];
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const ia = idx[t], ib = idx[t + 1], ic = idx[t + 2];
      // The fan closing the dress form at the top is a cut surface.
      if (body.rowOf[body.rMap[ia]] === 0 || body.rowOf[body.rMap[ib]] === 0 || body.rowOf[body.rMap[ic]] === 0) continue;
      const a = ia * 3, b = ib * 3, c = ic * 3;
      const e1 = [rRest[b] - rRest[a], rRest[b + 1] - rRest[a + 1], rRest[b + 2] - rRest[a + 2]];
      const e2 = [rRest[c] - rRest[a], rRest[c + 1] - rRest[a + 1], rRest[c + 2] - rRest[a + 2]];
      const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
      const area = 0.5 * Math.hypot(cx, cy, cz);
      if (area < 1e-9) continue;
      const w = 1 / 3;
      const mx = rRest[a] + (e1[0] + e2[0]) * w, my = rRest[a + 1] + (e1[1] + e2[1]) * w, mz = rRest[a + 2] + (e1[2] + e2[2]) * w;
      let nx = rRestN[a] + rRestN[b] + rRestN[c], ny = rRestN[a + 1] + rRestN[b + 1] + rRestN[c + 1], nz = rRestN[a + 2] + rRestN[b + 2] + rRestN[c + 2];
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const g = growth(mx, my, mz, nx, ny, nz);
      const clear = (open(body.rMap[ia]) + open(body.rMap[ib]) + open(body.rMap[ic])) / 3;
      const want = g.per * 1e4 * area * ss(0.35, 0.7, clear);
      if (want <= 0) continue;
      rootsOnFace(rRest, a, e1, e2, nx, ny, nz, want, rnd, roots);
      if (roots.length === 0) continue;
      // the way the hair lies here, on the skin: the stream of the place, turned a little by an
      // unevenness a hand's breadth across
      const d11 = e1[0] * e1[0] + e1[1] * e1[1] + e1[2] * e1[2], d12 = e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2], d22 = e2[0] * e2[0] + e2[1] * e2[1] + e2[2] * e2[2];
      const det = d11 * d22 - d12 * d12;
      const dn = g.way[0] * nx + g.way[1] * ny + g.way[2] * nz;
      let tx = g.way[0] - dn * nx, ty = g.way[1] - dn * ny, tz = g.way[2] - dn * nz;
      const tl = Math.hypot(tx, ty, tz);
      if (tl < 1e-6 || det < 1e-20) continue;
      tx /= tl; ty /= tl; tz /= tl;
      const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
      const swirl = 1.4 * (noise3(mx * 14, my * 14, mz * 14) - 0.5);
      for (let k = 0; k < roots.length; k += 2) {
        const u = roots[k], v = roots[k + 1];
        const turn = swirl + 0.9 * (rnd() - 0.5), ct = Math.cos(turn), st = Math.sin(turn);
        const hx = tx * ct + bx * st, hy = ty * ct + by * st, hz = tz * ct + bz * st;
        const r1 = hx * e1[0] + hy * e1[1] + hz * e1[2], r2 = hx * e2[0] + hy * e2[1] + hz * e2[2];
        // (a few hairs are much longer than the rest, most a little shorter)
        const tall = 0.55 + 0.75 * rnd() + 0.5 * rnd() ** 6;
        aV.push(ia, ib, ic);
        aRoot.push(u, v, g.lean + 0.3 * (rnd() - 0.5), 0.2 + 0.7 * rnd());
        aLie.push((r1 * d22 - r2 * d12) / det, (r2 * d11 - r1 * d12) / det, 1.8 * (rnd() - 0.5), Math.min(1, g.tone * (0.5 + 1.1 * rnd())));
        aShape.push(g.len * tall, g.rad * (0.8 + 0.4 * rnd()), my, ss(0.2, 0.7, clear));
      }
    }
    const count = this.count = aV.length / 3;
    // In no order: the first so many of them are spread as evenly over the body as all of them.
    const order = new Uint32Array(count);
    for (let i = 0; i < count; i++) order[i] = i;
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1)), o = order[i];
      order[i] = order[j]; order[j] = o;
    }
    const mixed = (src: number[], size: number) => {
      const out = new Float32Array(count * size);
      for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) out[i * size + k] = src[order[i] * size + k];
      return new THREE.InstancedBufferAttribute(out, size);
    };
    const geo = new THREE.InstancedBufferGeometry();
    // a ribbon: across it -1 and 1, along it 0 at the root to 1 at the tip
    const strip = new Float32Array((SEG + 1) * 6), tris: number[] = [];
    for (let k = 0; k <= SEG; k++) {
      strip.set([-1, k / SEG, 0, 1, k / SEG, 0], k * 6);
      if (k < SEG) tris.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2);
    }
    // (and after the pieces, the whole of it as one straight piece, for where a hair is a few pixels long)
    tris.push(0, 1, 2 * SEG, 1, 2 * SEG + 1, 2 * SEG);
    geo.setAttribute('position', new THREE.BufferAttribute(strip, 3));
    geo.setIndex(tris);
    geo.setAttribute('aV', mixed(aV, 3));
    geo.setAttribute('aRoot', mixed(aRoot, 4));
    geo.setAttribute('aLie', mixed(aLie, 4));
    geo.setAttribute('aShape', mixed(aShape, 4));
    geo.instanceCount = count;

    const rows = Math.ceil(body.nRender / RAY_W);
    const tex = () => {
      const t = new THREE.DataTexture(new Float32Array(RAY_W * rows * 4), RAY_W, rows, THREE.RGBAFormat, THREE.FloatType);
      t.magFilter = t.minFilter = THREE.NearestFilter;
      t.colorSpace = THREE.NoColorSpace;
      return t;
    };
    this.pos = tex();
    this.nrm = tex();

    const amb = ambient(new THREE.Vector3());
    const { uKnitBuf, uKnitMid, uHosOn, uSkirtOn } = SHARED;
    this.uniforms = {
      uSkinPos: { value: this.pos }, uSkinNrm: { value: this.nrm },
      uRt0: rays.uRt0, uRt1: rays.uRt1, uRtW: rays.uRtW,
      uKnitBuf, uKnitMid, uHosOn, uSkirtOn,
      uPixel: { value: 0.001 }, uDrawn: { value: count }, uEach: { value: 1 }, uBend: { value: 1 },
      uThick: { value: 1 }, uLong: { value: 1 }, uDark: { value: 1 },
      uLampDir: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 1, 0)) },
      uLampE: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
      uAmbient: { value: amb },
    };
    const mat = downMaterial(this.uniforms);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    // after the tights: a hair that stands in a hole stands over the knit beside it
    this.mesh.renderOrder = 3;
    this.mesh.onBeforeRender = (renderer, _scene, camera) => {
      const u = this.uniforms;
      renderer.getDrawingBufferSize(this.size);
      u.uPixel.value = 2 / (camera.projectionMatrix.elements[5] * this.size.y);
      // From afar a hair covers a hundredth of a pixel and less: a share of them is drawn, each
      // standing for as many as were left out.
      const pixel = this.range * u.uPixel.value;
      const share = Math.min(1, Math.max(LEAST, FINE_PIXEL / pixel));
      u.uDrawn.value = Math.ceil(count * share);
      u.uEach.value = 1 / (0.95 * share);
      geo.instanceCount = u.uDrawn.value;
      u.uBend.value = 1 - ss(FINE_PIXEL, STRAIGHT_PIXEL, pixel);
      if (pixel >= STRAIGHT_PIXEL) geo.setDrawRange(SEG * 6, 6);
      else geo.setDrawRange(0, SEG * 6);
      this.lamps.forEach((l, i) => {
        if (i > 3) return;
        u.uLampDir.value[i].subVectors(l.position, l.target.position).normalize();
        u.uLampE.value[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
      });
    };
  }

  /** the softboxes and the walls give another light (Studio.dress) */
  relight() {
    ambient(this.uniforms.uAmbient.value);
  }

  /** where the skin is now, and which way it faces: the hair goes with it */
  sync(rPos: Float32Array, rNrm: Float32Array) {
    const P = this.pos.image.data as Float32Array, N = this.nrm.image.data as Float32Array;
    for (let v = 0, n = rPos.length / 3; v < n; v++) {
      P[v * 4] = rPos[v * 3]; P[v * 4 + 1] = rPos[v * 3 + 1]; P[v * 4 + 2] = rPos[v * 3 + 2];
      N[v * 4] = rNrm[v * 3]; N[v * 4 + 1] = rNrm[v * 3 + 1]; N[v * 4 + 2] = rNrm[v * 3 + 2];
    }
    this.pos.needsUpdate = true;
    this.nrm.needsUpdate = true;
  }
}
