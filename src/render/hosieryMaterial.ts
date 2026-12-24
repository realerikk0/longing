import * as THREE from 'three';
import { NU } from '../body/bodyMesh';
import { COURSES, CUT_PARS, GLSL_NOISE, KNIT_PARS, SHARED, SURROUND_FRAG_PARS, SURROUND_VERT, SURROUND_VERT_PARS, WALE_PARS, cutLast, lightsBegin, swap } from './shade';
import { KNIT_VERT_PARS } from './knitMesh';
import { WALES } from '../sim/hosiery';

export interface HosieryUniforms {
  /** colour of the yarn */
  uFiber: { value: THREE.Color };
  /** how much the yarn shines: 0 matte, 1 plain nylon, more for a glossy finish */
  uGloss: { value: number };
  /** the pinch (see Hosiery.pinch): where and how hard; the body's normal there and two ways across it; which way it is dragged, and the leg */
  uPinch: { value: THREE.Vector4 };
  uPinchN: { value: THREE.Vector3 };
  uPinchU: { value: THREE.Vector3 };
  uPinchV: { value: THREE.Vector3 };
  uPinchDir: { value: THREE.Vector3 };
}

/** metres from one fold of a slack knit to the next */
const FOLD = 0.0032;
/**
 * What the yarn mirrors. Nylon gives back some 4.5% of the light that meets it squarely, and a
 * yarn, being round, spreads that over a cone; in a knit the yarns also stand in one another's
 * light, but each is a bundle of filaments that all mirror. Of the light of a lamp about three
 * hundredths come back at the peak of a highlight, and of the room's a little more: set by eye,
 * so that sheer tights carry the grey bloom they have under studio lamps.
 */
const MIRROR_LAMP = 0.031, MIRROR_ROOM = 0.038;

const f = (v: number) => v.toFixed(4);

const HOS_PARS = /* glsl */ `
uniform vec3 uFiber;
uniform float uGloss;
uniform vec4 uPinch;
uniform vec3 uPinchN;
uniform vec3 uPinchU;
uniform vec3 uPinchV;
uniform vec3 uPinchDir;
varying float vHSide;
// how far the knit is stretched (its area over its area off the body), how much of its length
// along the leg it has kept, and how far down its wale this place lies, in metres
varying vec3 vStretch;
varying vec2 vHuv;
varying vec2 vLay;
varying vec3 vRest;
float hTau = 1.0;
// how much of the stitches a pixel can show, and which way the yarn of the stitch under it leans
float hShow = 0.0, hLean = 0.0;
// how much yarn there is at this place of the knit, for what there is of it on the average, and
// how well the yarn of this stitch lies for mirroring a lamp
float hYarn = 1.0, hGlint = 1.0;
// the knit in view space: its normal, the way to the eye, the way around the leg, the way along
// it, and the way the legs of the loops run (along the leg, leaning)
vec3 hN = vec3(0.0, 0.0, 1.0), hV = vec3(0.0, 0.0, 1.0), hTu = vec3(1.0, 0.0, 0.0), hTv = vec3(0.0, 1.0, 0.0), hTw = vec3(0.0, 1.0, 0.0);
// share of the yarn that runs around the leg, and along it
vec2 hShare = vec2(0.5);
// how much of its shine the knit shows to an eye this low over it
float hSeen = 1.0;
vec3 hSpec = vec3(0.0);
${GLSL_NOISE}
${SURROUND_FRAG_PARS}
${KNIT_PARS}
${WALE_PARS}
float hosLit(vec3 l) { return legLight(vWorld, inverseTransformDirection(l, viewMatrix), vRest); }
float hosBend(vec3 l) { return bendPass(vWorld, inverseTransformDirection(l, viewMatrix), vRest); }
// Yarn mirrors a lamp wherever the half vector between the lamp and the eye stands square to
// it, whatever the surface does: that is what draws one long highlight down a shin lit from
// above. The yarn of a knit runs two ways, around the leg in the heads of its loops and along
// the leg in their legs, so there are two such highlights, at right angles.
float yarnLight(vec3 l, vec3 colour) {
  float nl = dot(hN, l);
  if (nl > 0.0) {
    vec3 h = normalize(l + hV);
    float a = dot(hTu, h), b = dot(hTw, h);
    float lobe = hShare.x * pow(max(1.0 - a * a, 0.0), 8.0) + hShare.y * pow(max(1.0 - b * b, 0.0), 8.0);
    // yarn deep in the knit is hidden by its neighbours from a lamp low over the surface
    hSpec += colour * (lobe * smoothstep(0.0, 0.3, nl) * smoothstep(0.15, 0.7, dot(hN, h)));
  }
  return 1.0;
}
#ifdef USE_ENVMAP
// The same for the room: what a yarn mirrors of it is gathered along the fan of normals that
// stand square to the yarn.
vec3 yarnRoom(vec3 across) {
  vec3 s = 0.4 * getIBLRadiance(hV, hN, 0.38);
  s += 0.25 * (getIBLRadiance(hV, normalize(hN * 0.906 + across * 0.423), 0.38) + getIBLRadiance(hV, normalize(hN * 0.906 - across * 0.423), 0.38));
  s += 0.05 * (getIBLRadiance(hV, normalize(hN * 0.643 + across * 0.766), 0.38) + getIBLRadiance(hV, normalize(hN * 0.643 - across * 0.766), 0.38));
  return s;
}
#endif
`;

const HOS_COLOR = /* glsl */ `
{
  vec4 k = knitAt(vHuv, vHSide, vStretch.x, vRest, vLay.x);
  if (k.x <= 0.0) cutAway = true;
  // the stitches at the size they have, shown where a pixel is fine enough to hold them. (The
  // wales are counted along the row by its length: the columns of the mesh are not all as wide.)
  vec2 kf = vec2(vLay.x * ${f(WALES)}, vHuv.y * uGrid.y * ${f(COURSES)});
  hShow = 1.0 - smoothstep(0.22, 0.6, max(fwidth(kf.x), fwidth(kf.y)));
  float knit = 1.0;
  // which row of yarn this is, counted from the middle of one gap between rows to the next
  float row = kf.y;
  if (hShow > 0.0) {
    // No knit is a lattice. The loops do not sit square: the rows drift, a wale leans on its
    // neighbour. And no two stitches hold as much yarn.
    vec2 kq = kf + vec2(0.3, 0.42) * (vec2(vnoise(vec3(kf * 0.29, 7.0 + vHSide)), vnoise(vec3(kf * 0.23, 3.0 + vHSide))) - 0.5)
      + 0.22 * (vec2(vnoise(vec3(kf * 1.3, 17.0 + vHSide)), vnoise(vec3(kf * 1.1, 23.0 + vHSide))) - 0.5);
    // How wide a stitch lies for its height, as the knit is drawn over the leg here. Drawn wide,
    // a loop is two runs of yarn across the leg with short legs between them: what shows is the
    // rows, line after line. Left narrow, down at the ankle, its legs stand up and the wales show
    // with the rows: a mesh.
    vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition);
    vec2 jx = dFdx(kf), jy = dFdy(kf);
    float wide = smoothstep(0.45, 0.85, length(px * jy.y - py * jx.y) / max(length(py * jx.x - px * jy.x), 1e-9));
    float v = fract(kq.x);
    // the legs of the loops lean together into a V, wale by wale
    float along = kq.y + mix(0.5, 0.14, wide) * abs(2.0 * v - 1.0);
    row = mix(kf.y, along, min(4.0 * hShow, 1.0));
    float d = 0.5 + 0.5 * cos(6.2831853 * along);
    float rib = 1.0 + mix(0.667, 0.2, wide) * cos(6.2831853 * v);
    // (the yarn is one thread from stitch to stitch: it does not change at the edge of a stitch)
    float own = 1.0 + mix(1.2, 0.8, wide) * (vnoise(vec3(kq, 41.0 + vHSide)) - 0.5);
    // (no stitches where the wale has run: knitAt has drawn the floats it left)
    knit = mix(1.0, (0.3 + 1.4 * d * rib) * own, hShow * (1.0 - k.z));
    // A loop mirrors a lamp from the stretch of its yarn that happens to lie right for it, and no
    // two loops lie alike: of a highlight on the knit, a few stitches give most and most give little.
    float glint = smoothstep(0.2, 0.8, vnoise(vec3(kq + 0.5, 67.0 + vHSide)));
    hGlint = mix(1.0, 0.4 + 1.8 * glint * glint, hShow * (1.0 - k.z));
    hLean = (v < 0.5 ? 1.0 : -1.0) * hShow * (1.0 - k.z);
  }
  // One course is not knitted quite as tight as the next, and the yarn is not quite as thick from
  // one turn around the leg to the next: the rows are not all as dark. (By little: in a
  // photograph of tights the rows are told apart by it, and no stripes are seen from further off.
  // Each of the two is dropped where a pixel no longer tells it apart.)
  {
    float fy = fwidth(kf.y);
    float bands = (hash31(vec3(floor(row + 0.5), 11.0, 5.0)) - 0.5) * (1.0 - smoothstep(0.4, 0.9, fy))
      + 0.4 * (vnoise(vec3(kf.y * 0.37, 2.0, 9.0)) - 0.5) * (1.0 - smoothstep(0.4, 0.9, fy * 0.37));
    knit *= 1.0 + 0.14 * bands * (1.0 - k.z);
  }
  hYarn = knit;
  hTau = k.x * knit;
  diffuseColor.rgb = uFiber * (1.0 + 0.25 * (k.w - 0.5));
}
`;

const HOS_NORMAL = /* glsl */ `
{
  hV = normalize(vViewPosition);
  // the way along the leg and the way around it, on the surface. (Taken from the limb, not from
  // the grid of the mesh: a highlight drawn along the edges of the mesh shows every cell of it.)
  vec3 way = (viewMatrix * vec4(waleWay(vRest), 0.0)).xyz;
  vec3 tv = way - normal * dot(way, normal);
  // (at the tip of a toe the wales run straight at the eye: any way across the surface will do)
  if (dot(tv, tv) < 1e-4) tv = cross(normal, vec3(0.6, 0.0, 0.8));
  hTv = normalize(tv);
  hTu = cross(hTv, normal);
  // Where the leg under the knit has grown shorter than the knit was stretched over it, the
  // knit lies slack and gathers in fine folds across the leg: behind a bent knee, in front of
  // a flexed ankle.
  float slack = clamp((0.86 - vStretch.y) / 0.3, 0.0, 1.0);
  if (slack > 0.0) {
    // The folds are as far apart as the knit is stiff, however much of its length it has lost:
    // they are counted along the knit as it lies now. They wander a little across the leg.
    float ph = vStretch.z * ${f(1 / FOLD)} + 2.1 * vnoise(vec3(vLay.x * 34.0, vStretch.z * 48.0, 5.0 + vHSide));
    float fine = slack * (1.0 - smoothstep(0.3, 0.8, fwidth(ph)));
    // no fold runs all the way around: each dies out and another takes over beside it
    fine *= smoothstep(0.22, 0.62, vnoise(vec3(vLay.x * 75.0, vStretch.z * 130.0, 9.0 + vHSide)));
    normal = normalize(normal - 0.75 * fine * sin(6.2831853 * ph) * hTv);
    hTv = normalize(hTv - normal * dot(hTv, normal));
    hTu = cross(hTv, normal);
    // a fold stacks the knit: denser where it turns under
    hTau *= 1.0 + 0.35 * fine * (0.5 + 0.5 * cos(6.2831853 * ph));
  }
  // Pinched and pulled, the knit is drawn tight along the lines that run out from the fingers
  // and has width to spare between them: it gathers in folds that fan out from the pinch, each
  // a narrow ridge, some long and some short. Dragged over the leg it trails them behind.
  if (uPinch.w > 0.0) {
    vec3 d = vRest - uPinch.xyz;
    vec2 q = vec2(dot(d, uPinchU), dot(d, uPinchV));
    vec2 qx = dFdx(q), qy = dFdy(q);
    vec3 rx = dFdx(vRest), ry = dFdy(vRest), px = dFdx(vViewPosition), py = dFdy(vViewPosition);
    float r = length(q), reach = 0.035 + 0.05 * uPinch.w;
    if (r > 0.003 && r < reach && abs(vHSide - uPinchDir.z) < 0.5 && abs(dot(d, uPinchN)) < 0.04) {
      vec2 e = q / r;
      const float COUNT = 17.0;
      float ph = (COUNT * atan(q.y, q.x) + 1.7 * vnoise(vec3(q * 50.0, 3.0))) / 6.2831853;
      // (the angle jumps where it has come round: how fast it turns is taken from the place)
      float fph = COUNT * (abs(q.x * qx.y - q.y * qx.x) + abs(q.x * qy.y - q.y * qy.x)) / (6.2831853 * r * r);
      float id = mod(floor(ph), COUNT), u = fract(ph) - 0.5;
      float strong = hash31(vec3(id, 3.0, uPinchDir.z)), far = hash31(vec3(id, 17.0, uPinchDir.z));
      float len = reach * (0.4 + 0.6 * far);
      float fine = uPinch.w * (0.15 + 0.85 * strong * strong) * smoothstep(0.005, 0.016, r) * (1.0 - smoothstep(0.5 * len, len, r))
        * (1.0 - smoothstep(0.25, 0.7, fph)) * (1.0 - 0.75 * max(dot(e, uPinchDir.xy), 0.0));
      // the way across the folds, on the knit as it lies now
      vec3 az = uPinchV * e.x - uPinchU * e.y;
      float a11 = dot(rx, rx), a12 = dot(rx, ry), a22 = dot(ry, ry), b1 = dot(rx, az), b2 = dot(ry, az);
      float det = a11 * a22 - a12 * a12;
      if (fine > 0.0 && det > 1e-4 * a11 * a22) {
        az = -((b1 * a22 - b2 * a12) * px + (b2 * a11 - b1 * a12) * py);
        az -= normal * dot(az, normal);
        float c = cos(3.14159265 * u), c2 = c * c;
        if (dot(az, az) > 0.0) normal = normalize(normal + 0.42 * fine * 6.0 * c2 * c2 * c * sin(3.14159265 * u) * normalize(az));
        hTv = normalize(hTv - normal * dot(hTv, normal));
        hTu = cross(hTv, normal);
        // on a ridge the knit is gathered
        hTau *= 1.0 + 0.7 * fine * c2 * c2 * c2;
      }
    }
  }
  hN = normal;
  hTw = normalize(hTv + 0.55 * hLean * hTu);
  // the further the knit is stretched around the leg, the more of its yarn runs around
  float around = 0.5 + 0.2 * clamp(vStretch.x - 1.5, 0.0, 1.0);
  hShare = vec2(around, 1.0 - around);
}
`;

// What stands around the leg takes light from the knit as it does from the skin; and in place
// of the even gloss of a smooth surface the knit has the highlights of its yarn.
const HOS_SHADE = /* glsl */ `
{
  vec3 wn = inverseTransformDirection(hN, viewMatrix);
  float nearFloor = 1.0 - smoothstep(0.0, 0.04, vWorld.y);
  float floorOcc = 1.0 - 0.9 * nearFloor * clamp(0.45 - 0.9 * wn.y, 0.0, 1.0);
  float sky = floorOcc * legSky(vWorld, wn, vRest) * mix(0.1, 1.0, vSkirtVis);
  vec3 room = vec3(0.0);
  #ifdef USE_ENVMAP
    room = hShare.x * yarnRoom(hTv) + hShare.y * yarnRoom(cross(hN, hTw));
  #endif
  // A smooth sheet shines most toward an eye low over it. A knit does the opposite: seen from
  // there its yarns stand in front of one another, and what the eye meets is their shaded sides.
  hSeen = mix(0.15, 1.0, smoothstep(0.08, 0.55, dot(hN, hV)));
  reflectedLight.indirectDiffuse *= sky;
  // (it is the yarn that shines: between the stitches there is none)
  reflectedLight.indirectSpecular = room * (${f(MIRROR_ROOM)} * uGloss * hSeen * sky * sky * hYarn);
  reflectedLight.directDiffuse *= mix(1.0, floorOcc, 0.4);
  reflectedLight.directSpecular = hSpec * (${f(MIRROR_LAMP)} * uGloss * hSeen * floorOcc * hYarn * hGlint);
}
`;

/**
 * Sheer knit. How much of it lies in a line of sight follows the yarn's cover: it thins where
 * the knit is stretched and thickens toward grazing angles, which is what darkens the outline
 * of a leg in tights. The yarn itself is dark and shines along its length. Holes and ladders
 * come from a per-cell damage texture (see KNIT_PARS in shade.ts: the skin under the tights
 * reads the same state, and is lit through the same knit).
 */
export function makeHosieryMaterial() {
  const uniforms: HosieryUniforms = {
    uFiber: { value: new THREE.Color(FABRIC_COLORS[0].fiber) },
    uGloss: { value: 1 },
    uPinch: { value: new THREE.Vector4() },
    uPinchN: { value: new THREE.Vector3(0, 0, 1) },
    uPinchU: { value: new THREE.Vector3(1, 0, 0) },
    uPinchV: { value: new THREE.Vector3(0, 1, 0) },
    uPinchDir: { value: new THREE.Vector3() },
  };
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    // the smooth-surface gloss of the base material is switched off: the yarn has its own
    roughness: 1,
    metalness: 0,
    specularIntensity: 0,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    envMapIntensity: 1,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SHARED, uniforms);
    sh.vertexShader = swap(sh.vertexShader, '#include <common>', `#include <common>
attribute float aSide;
attribute vec2 aLay;
attribute vec3 aRest;
varying float vHSide;
varying vec3 vStretch;
varying vec2 vHuv;
varying vec2 vLay;
varying vec3 vRest;
${KNIT_VERT_PARS}
${SURROUND_VERT_PARS}`);
    // (the mesh holds no places of its own: see KnitMesh)
    sh.vertexShader = swap(sh.vertexShader, '#include <beginnormal_vertex>', 'knitVertex();\nvec3 objectNormal = kNrm;');
    sh.vertexShader = swap(sh.vertexShader, '#include <begin_vertex>', `vec3 transformed = kPos;
vHSide = aSide; vStretch = kStr; vHuv = uv; vLay = aLay; vRest = aRest;
${SURROUND_VERT}`);
    // The knit rests 0.6 mm off the skin, and in the folds of a bent leg the flat faces of the two meshes lie further
    // out than that. So it is drawn as if it were 0.8 mm nearer to the eye: where it is on the screen stays, what it
    // lies before does not. (Not by the card's own offset. The part of that which grows with the slope of a triangle
    // knows no bounds at the outline of the hips, and the tights stood before waistband and skirt there as a row of
    // dots; without that part bare skin showed in the folds.)
    sh.vertexShader = swap(sh.vertexShader, '#include <project_vertex>', `#include <project_vertex>
gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - 0.0008 / length(mvPosition.xyz)), 1.0);`);
    const frag = (from: string, to: string) => { sh.fragmentShader = swap(sh.fragmentShader, from, to); };
    sh.fragmentShader = cutLast(sh.fragmentShader);
    frag('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + CUT_PARS + HOS_PARS);
    frag('#include <color_fragment>', '#include <color_fragment>\n' + HOS_COLOR);
    frag('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + HOS_NORMAL);
    frag('#include <lights_fragment_begin>', lightsBegin({ shadowed: (shadow) => `( ${shadow} ) * hosBend( directLight.direction )`, unshadowed: 'hosLit( directLight.direction )', every: 'yarnLight( directLight.direction, directLight.color )' }));
    frag('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + HOS_SHADE);
    frag('#include <opaque_fragment>', `{
  float cosT = abs(dot(hN, hV));
  float cover = clamp(1.0 - knitPass(hTau, cosT), 0.0, 1.0);
  // Where the knit spans a gap, from one toe to the next, what shows through it is the dark of
  // the gap, shut in by the knit itself: not the lit floor that is drawn behind it.
  float shut = mix(cover, 1.0, smoothstep(0.0005, 0.003, vLay.y));
  outgoingLight *= cover / max(shut, 1e-4);
  diffuseColor.a = shut;
}
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'hosiery-v21';
  return { material: m, uniforms };
}

export interface FabricColor {
  id: string;
  name: string;
  /** colour of the yarn */
  fiber: string;
  swatch: string;
}

export const FABRIC_COLORS: FabricColor[] = [
  { id: 'black', name: '墨黑', fiber: '#222226', swatch: '#1b1b20' },
  { id: 'grey', name: '烟灰', fiber: '#4c4f57', swatch: '#555962' },
  { id: 'nude', name: '裸肤', fiber: '#c79a80', swatch: '#d2a68c' },
  { id: 'white', name: '月白', fiber: '#e9e6e0', swatch: '#ecebe6' },
  { id: 'wine', name: '酒红', fiber: '#5a1524', swatch: '#5e1626' },
  { id: 'navy', name: '藏青', fiber: '#18233f', swatch: '#1a2547' },
];

/**
 * How much yarn lies in a line of sight through the knit off the leg, for yarn of d denier. A
 * yarn twice as heavy is not twice as wide, but heavier tights are also knitted closer and of
 * fuller yarn, and by the look of them the knit closes about in step with the weight: at 20 D
 * the front of a thigh shows at some four tenths of its brightness, at 40 D the leg shows where
 * the knit is stretched most (thigh and calf), at 80 D only over the knee.
 */
export function tauForDenier(d: number): number {
  return 0.31 * (d / 20);
}
