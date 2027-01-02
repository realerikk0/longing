import * as THREE from 'three';
import { CUT_PARS, GLSL_NOISE, cutLast, swap } from './shade';
import { bodyRing } from '../body/bodyMesh';
import type { Skeleton } from '../body/skeleton';
import { LEN, SU, TRIM_FLOOR, Y_WAIST } from '../sim/skirt';
import { DRAPE_PARS, seamAngleGLSL } from './drape';
import { VELVET_PARS, velvetBase } from './topMaterial';
import { LINING } from './outfits';

const PARS = /* glsl */ `
varying vec2 vAng;
varying float vTear;
varying float vFade;
varying vec2 vSuv;
varying vec2 vCloth;
varying vec4 vFold;
varying vec2 vOver;
varying vec3 vShadowN;
varying float vOut;
`;

const SEAM_ANGLE = seamAngleGLSL();

const FRAG_PARS = /* glsl */ `
uniform vec3 uLining;
${GLSL_NOISE}
${CUT_PARS}${VELVET_PARS}${SEAM_ANGLE}
// how much of the sheen the pile gives back here
float skirtNap = 1.0;
// which side of the cloth is seen (1: the right side), and from where (1: from outside the skirt)
float clothRight;
float seenOut;
${DRAPE_PARS}
// where the pixel lies on the figure at rest: at what angle round it, and how high
#ifdef BAND
#define DRAPE_A (6.2831853 * vSuv.x)
#define DRAPE_Y (${Y_WAIST.toFixed(5)} + vCloth.y)
#else
#define DRAPE_A seamAngle(vSuv.x)
#define DRAPE_Y (${Y_WAIST.toFixed(5)} - ${LEN.toFixed(5)} * vSuv.y)
#endif
// the slope of a height (metres) that changes by dh from pixel to pixel: its gradient over the surface
vec3 slopeOf(vec3 n, vec2 dh) {
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, n), r2 = cross(n, px);
  float det = dot(px, r1);
  if (abs(det) < 1e-12) return vec3(0.0);
  return (dh.x * r1 + dh.y * r2) / det;
}
`;

const COLOR = /* glsl */ `
{
  clothRight = gl_FrontFacing ? 1.0 : 0.0;
  // The shadow filter compares depths along the plane the surface lies in. Taken from each
  // triangle (as the filter does by itself), that plane turns from one triangle of the grid to
  // the next where the cloth is bunched (pleats pulled open beside a tear: 5 mm of depth over a
  // 15 mm cell), and across the centimetre the filter looks over (SHADOW_CRISP) one triangle's
  // plane runs under its neighbours: every other triangle stood in their shadow, a row of dark
  // teeth down the pleat. The cloth's own normal turns smoothly from corner to corner.
  // (With the shadows switched off no lamp throws any: there is no filter then, and nothing to tell it.)
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  shadowPlaneSlope = -vShadowN.xy / (vShadowN.z < 0.0 ? min(vShadowN.z, -1e-5) : max(vShadowN.z, 1e-5));
  #endif
  // The right side of a panel faces out of the skirt (vFold.z 1) or, folded back under the pleat
  // before, into it (-1): seen there, it is seen from inside. Unless the eye is outside the skirt
  // (vOut) and looks in under the fold at a pleat pulled open, the panel standing in it like the
  // riser of a step. (A pleat opens from row to row, and vFold.z between a corner at -1 and one
  // at 1 says nothing: taken at its word there, the lining began halfway across each cell, a
  // step to every row.) The wrong side likewise: of a panel whose right side faces out it is
  // seen from inside, of one folded back from outside, and between the two the eye says which.
  // (Cloth pinched in the fingers lies pressed flat, a panel folded back at one row and laid
  // open at the next: the cell between is twisted, half of it turned over. Taken as seen from
  // inside wherever vFold.z came out above nothing, the half turned over was drawn as lining,
  // on top of the panel that should cover it: pale triangles at the fingers.)
  bool riser = gl_FrontFacing && vFold.z < 0.99;
  seenOut = gl_FrontFacing ? (riser ? step(0.0, vOut) : 1.0) : vFold.z < 0.0 ? 1.0 : vFold.z < 0.99 ? step(0.0, vOut) : 0.0;
  // What lies under the pleat before it, seen from outside. The panel folded back under there
  // (its wrong side is the one seen) is not drawn while the pleats lie closed (the layers are a
  // millimetre apart: not drawing it is surer than trusting them to stay in order). The panel
  // that runs on under there is the floor of the gap under the fold: looked into from the side,
  // it is what is seen in it, and without it the legs are. Either is drawn only where it lies
  // clear of the panel over it, which goes under the surface by vOver.x for every metre in from
  // the fold, as far as vOver.y: not where the two are pressed into one, and not where pleats
  // that stand open unevenly (beside a tear, over a raised thigh) would bring it through the one
  // over it. The floor is kept for the last 0.4 mm before the fold, where it comes out from
  // under it. The panel folded back is not: it ends at the fold, where the panel over it ends
  // too, and its wrong side is never seen from outside but through that one. (Kept there as
  // well, it showed wherever the two lay out of order, in cloth bunched in the hand: a pale
  // hairline down the fold, lit as the panel under it would be.)
  float clearOf = vFold.y - min(vOver.x * -vFold.x, vOver.y), last = gl_FrontFacing ? -0.0004 : 0.0, dClear = fwidth(clearOf), dOut = fwidth(vOut);
  vec4 dFold = fwidth(vFold);
  if (seenOut > 0.5 && !riser && vFold.x < last && ((!gl_FrontFacing && vFold.w < 0.005) || clearOf < 0.0004)) {
    // (No more is worked out for it here, for a good part of the cloth lies there, but only where the other three
    // pixels of its square lie there as well, by more than any of this changes within the square: see cutLast.)
    if (abs(vOut) > dOut && abs(vFold.z - 0.99) > dFold.z && abs(vFold.z) > dFold.z && vFold.x < last - dFold.x && ((!gl_FrontFacing && vFold.w < 0.005 - dFold.w) || clearOf < 0.0004 - dClear)) discard;
    cutAway = true;
  }
  vec3 pc = vec3(vCloth, 0.0);
#ifndef BAND
  // the notch in the hem, where the end of the wrap lies over its beginning (render/drape.ts)
  if ((1.0 - vSuv.y) * ${LEN.toFixed(5)} < drapeNotch(DRAPE_A)) cutAway = true;
#endif
  // screen-door fade for pieces that have fallen off
  if (vFade < 0.999 && hash31(vec3(gl_FragCoord.xy, 1.0)) > vFade) cutAway = true;
  // ragged edge along tears
  float fr = vnoise(pc * 1000.0) * 0.6 + vnoise(pc * 2700.0) * 0.4;
  if (vTear > 0.01 && fr < vTear * 0.42 - 0.1) cutAway = true;
  float fray = smoothstep(0.25, 0.9, vTear);
  // velvet: its pile gives the light back more here and less there (render/topMaterial.ts); the lining inside has none
  float pile = velvetPile(pc);
  skirtNap = velvetNap(pc) * pile * seenOut;
  vec3 c = diffuseColor.rgb * mix(1.0, pile, 0.5 * seenOut);
#ifndef BAND
  // inside the skirt: the lining, smooth
  c = mix(uLining * (0.92 + 0.16 * vnoise(pc * 900.0)), c, seenOut);
#endif
  // loose threads at torn edges read lighter
  c = mix(c, c * 1.6 + 0.03, fray * step(0.55, fr));
  diffuseColor.rgb = c;
}`;

const NORMAL = /* glsl */ `
{
  // the folds the cloth is wrapped in (render/drape.ts): seen from outside, on the right side of it
  float up = seenOut * drapeHigh(DRAPE_A, DRAPE_Y) * (gl_FrontFacing ? 1.0 : -1.0);
#ifndef BAND
  // the hem is turned up inside: the cloth stands half a millimetre proud of it (along the notch as well)
  float hem = (1.0 - vSuv.y) * ${LEN.toFixed(5)} - drapeNotch(DRAPE_A);
  up += 0.0005 * (1.0 - smoothstep(0.0110, 0.0135, hem));
#endif
  normal = normalize(normal - slopeOf(normal, vec2(dFdx(up), dFdy(up))));
}`;

const ROUGH = /* glsl */ `
#ifndef BAND
roughnessFactor = mix(0.62, roughnessFactor, seenOut);
#endif`;

/** what the folds of the pleats keep the light from: the cloth just under a fold, and what lies deep between two */
const SHADE = /* glsl */ `
{
  float deep = max(vFold.y, 0.0);
  float edge = (1.0 - smoothstep(0.0, 0.003, vFold.x)) * smoothstep(0.0002, 0.0012, deep);
  float lit = (1.0 - 0.5 * edge) * (1.0 - 0.4 * (1.0 - exp(-deep / 0.006)));
  outgoingLight *= mix(1.0, lit, seenOut);
}
#include <opaque_fragment>`;

/** metres: how far what runs on under the pleat before stands back along the line of sight (see below) */
const UNDER_BACK = '0.002';
/** metres: nothing nearer the light than this casts a shadow on the cloth (see below) */
const SHADOW_GAP = '0.012';
/**
 * metres: the least width of the edge of a shadow on the cloth (see the shadow filter in studio.ts). A fold a
 * few millimetres proud throws a shadow centimetres long in raking light, and where the cloth turns from
 * the light it shades itself: on a grid this coarse the edges of both came out as steps, a row high.
 * Softened over the width of a row they are the gradual shade they should be.
 */
const SHADOW_CRISP = '0.010';

/**
 * The velvet of the dress (render/topMaterial.ts) as its skirt has it: with a turned-up hem, a lining on
 * the wrong side, frayed tear edges and a dithered fade for fallen pieces. The same cloth makes the band
 * the skirt is sewn to at the hips (band = true).
 */
export function makeSkirtMaterial(band = false): THREE.MeshPhysicalMaterial {
  const m = velvetBase();
  m.defines = { ...m.defines, SHADOW_CRISP, SHADOW_PLANE: '' };
  if (band) m.defines = { ...m.defines, BAND: '' };
  m.onBeforeCompile = (sh) => {
    // (the lining is of the outfit she wears: render/outfits.ts)
    sh.uniforms.uLining = LINING;
    sh.vertexShader = swap(sh.vertexShader, '#include <common>', `#include <common>
attribute vec2 aAng;
attribute float aTear;
attribute float aFade;
attribute vec2 aCloth;
attribute vec4 aFold;
attribute vec2 aOver;
attribute vec3 aOut;
${PARS}`);
    sh.vertexShader = swap(sh.vertexShader, '#include <begin_vertex>',
      '#include <begin_vertex>\nvAng = aAng; vTear = aTear; vFade = aFade; vSuv = uv; vCloth = aCloth; vFold = aFold; vOver = aOver;');
    // (more than none: the eye is outside the skirt there)
    sh.vertexShader = swap(sh.vertexShader, '#include <project_vertex>', `#include <project_vertex>
vOut = dot(normalMatrix * aOut, -mvPosition.xyz);
// The panel that runs on under the pleat before stands back along the line of sight, as seen
// from outside: where it is on the screen stays, what it lies behind does not. A pleat all but
// closed that runs in under one pulled open beside it (cloth held in a hand) is drawn a
// millimetre or two from where the panel over it takes it to be, and came out through that
// panel by a fraction of a millimetre: a dark hairline down the pleat, 3 mm from its fold.
// Stood back, it loses to the panel just behind it and still covers whatever lies further off.
if (aFold.x < 0.0 && aFold.z > 0.0 && vOut > 0.0) {
  mvPosition.xyz *= 1.0 + ${UNDER_BACK} * min(1.0, aFold.x / -0.002) / length(mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}`);
    // The shadows the cloth takes from the map: none from anything less than SHADOW_GAP nearer
    // the light than itself. The grid of the cloth is 5 to 10 mm wide: where it is pulled taut
    // aslant (held in a hand), its triangles stand a few millimetres proud of one another, and in
    // raking light the map had every other one in the shadow of the next: a row of teeth along
    // the fold. What lies that close over the cloth is its own folds, and those are shaded from
    // where they lie in the pleat (SHADE), not from the map.
    sh.vertexShader = swap(sh.vertexShader, '#include <shadowmap_vertex>', `#include <shadowmap_vertex>
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  // The cloth's own normal in the map's coordinates (the map's axes are square to each other, so
  // a normal goes over as a direction does, each axis divided by its scale squared).
  {
    mat3 sm = mat3(directionalShadowMatrix[ 0 ]);
    vec3 r0 = vec3(sm[0][0], sm[1][0], sm[2][0]), r1 = vec3(sm[0][1], sm[1][1], sm[2][1]), r2 = vec3(sm[0][2], sm[1][2], sm[2][2]);
    vShadowN = (sm * shadowWorldNormal) / vec3(dot(r0, r0), dot(r1, r1), dot(r2, r2));
  }
  // (the third row of the matrix is how fast the depth in the map grows along the light, per metre)
  vDirectionalShadowCoord[ 0 ].z -= ${SHADOW_GAP} * length(vec3(directionalShadowMatrix[ 0 ][ 0 ][ 2 ], directionalShadowMatrix[ 0 ][ 1 ][ 2 ], directionalShadowMatrix[ 0 ][ 2 ][ 2 ]));
#endif`);
    const frag = (from: string, to: string) => { sh.fragmentShader = swap(sh.fragmentShader, from, to); };
    frag('#include <common>', '#include <common>\n' + PARS + FRAG_PARS);
    frag('#include <color_fragment>', '#include <color_fragment>\n' + COLOR);
    frag('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + ROUGH);
    frag('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + NORMAL);
    frag('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor *= skirtNap;');
    frag('#include <opaque_fragment>', SHADE);
    sh.fragmentShader = cutLast(sh.fragmentShader);
  };
  m.customProgramCacheKey = () => (band ? 'skirt-band-v24' : 'skirt-v24');
  return m;
}

/**
 * The band at the hips: a flat band of the dress's cloth that its skirt is sewn to, and into which its upper
 * half goes. It lies against the body at its upper edge and stands off it at the lower one by what the skirt under it takes up.
 */
export function makeWaistband(): THREE.Mesh {
  const N = SU;
  // up the band, from the lip under its lower edge to the roll of its upper one: height over the waist seam, off the body
  // (the lip goes inward and up: were it to hang a hair's breadth under the edge, it would be seen from above as a
  // dark line a quarter of a pixel wide, here one dash of it and there another)
  // (a plain skirt takes up little under it: the band stands off the body by hardly more than the cloth does)
  const FACE = 6, y0 = -0.004, y1 = 0.03, o0 = 0.0084, o1 = 0.005;
  const prof: number[][] = [[y0 + 0.0014, o0 - 0.0028, 0], [y0 + 0.0003, o0 - 0.0009, 0]];
  for (let k = 0; k <= FACE; k++) {
    const t = k / FACE;
    prof.push([y0 + (y1 - y0) * t, o0 + (o1 - o0) * t + 0.0003 * Math.sin(Math.PI * t), t]);
  }
  prof.push([y1 + 0.0017, 0.0041, 1], [y1 + 0.0024, 0.0026, 1], [y1 + 0.002, 0.0012, 1]);
  const ROWS = prof.length, W = N + 1;
  const pos = new Float32Array(W * ROWS * 3);
  const uv = new Float32Array(W * ROWS * 2);
  const cloth = new Float32Array(W * ROWS * 2);
  const ang = new Float32Array(W * ROWS * 2);
  for (let r = 0; r < ROWS; r++) {
    const [dy, off, t] = prof[r];
    const ring = bodyRing(Y_WAIST + dy, N, off);
    let run = 0;
    for (let i = 0; i <= N; i++) {
      const v = r * W + i, s = (i % N) * 3;
      if (i > 0) { const q = (i - 1) * 3; run += Math.hypot(ring[s] - ring[q], ring[s + 2] - ring[q + 2]); }
      pos[v * 3] = ring[s]; pos[v * 3 + 1] = ring[s + 1]; pos[v * 3 + 2] = ring[s + 2];
      uv[v * 2] = i / N; uv[v * 2 + 1] = t;
      cloth[v * 2] = run; cloth[v * 2 + 1] = dy;
      const a = (i / N) * Math.PI * 2;
      ang[v * 2] = Math.cos(a); ang[v * 2 + 1] = Math.sin(a);
    }
  }
  const idx: number[] = [];
  for (let r = 0; r < ROWS - 1; r++) for (let i = 0; i < N; i++) {
    const a = r * W + i, b = a + 1, c = a + W, d = b + W;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aCloth', new THREE.BufferAttribute(cloth, 2));
  g.setAttribute('aAng', new THREE.BufferAttribute(ang, 2));
  g.setAttribute('aTear', new THREE.BufferAttribute(new Float32Array(W * ROWS), 1));
  g.setAttribute('aFade', new THREE.BufferAttribute(new Float32Array(W * ROWS).fill(1), 1));
  // (nothing folded: all of it lies on top, right side out)
  g.setAttribute('aFold', new THREE.BufferAttribute(new Float32Array(W * ROWS * 4).map((_, k) => [1, 0, 1, 0][k & 3]), 4));
  g.setAttribute('aOver', new THREE.BufferAttribute(new Float32Array(W * ROWS * 2), 2));
  g.setAttribute('aOut', new THREE.BufferAttribute(new Float32Array(W * ROWS * 3), 3));
  g.setIndex(idx);
  updateBandNormals(g);
  const mesh = new THREE.Mesh(g, makeSkirtMaterial(true));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Carry the whole band with the sewn edge. Its lower lip or a corner of the
 * roll can touch the floor first. Recompute normals after interpolation if bent. */
export function poseBand(skel: Skeleton, rise: Float32Array, rest: { pos: Float32Array; nrm: Float32Array }, P: Float32Array, N: Float32Array): boolean {
  const o = skel.o, R = skel.R, r = skel.restO, P0 = rest.pos, N0 = rest.nrm;
  let bent = false;
  for (let k = 0; k < P.length; k += 3) {
    const i = (k / 3) % (SU + 1);
    const x = P0[k] - r[0], y = P0[k + 1] - r[1] + rise[i % SU], z = P0[k + 2] - r[2];
    P[k] = o[0] + R[0] * x + R[1] * y + R[2] * z;
    P[k + 1] = o[1] + R[3] * x + R[4] * y + R[5] * z;
    P[k + 2] = o[2] + R[6] * x + R[7] * y + R[8] * z;
    if (P[k + 1] < TRIM_FLOOR) { P[k + 1] = TRIM_FLOOR; bent = true; }
    if (rise[i % SU] > 0) bent = true;
    if (bent) continue;
    const nx = N0[k], ny = N0[k + 1], nz = N0[k + 2];
    N[k] = R[0] * nx + R[1] * ny + R[2] * nz;
    N[k + 1] = R[3] * nx + R[4] * ny + R[5] * nz;
    N[k + 2] = R[6] * nx + R[7] * ny + R[8] * nz;
  }
  return bent;
}

/** The band can bend along its length when a thigh lifts it. */
export function updateBandNormals(g: THREE.BufferGeometry) {
  g.computeVertexNormals();
  // (the seam at the back: the first and the last column are the same place)
  const nr = g.attributes.normal.array as Float32Array;
  for (let a = 0; a < nr.length; a += (SU + 1) * 3) {
    const b = a + SU * 3;
    for (let k = 0; k < 3; k++) { const s = nr[a + k] + nr[b + k]; nr[a + k] = nr[b + k] = s; }
    for (const o of [a, b]) { const l = Math.hypot(nr[o], nr[o + 1], nr[o + 2]) || 1; nr[o] /= l; nr[o + 1] /= l; nr[o + 2] /= l; }
  }
}
