import * as THREE from 'three';
import { SU } from '../sim/skirt';
import { KNIT_EDGE, LADDERS, WALES, Y_TOP } from '../sim/hosiery';
import { FOOT, H, H0, SLIM, hipsX } from '../body/figure';
import { DIM } from '../body/sdf';
import { NU, NR } from '../body/bodyMesh';
import type { Skeleton } from '../body/skeleton';

// What the skin and the tights have in common: the light that reaches a point depends on what
// stands around it (the other leg, the folded shin, the skirt) and on what lies over it (the
// knit). Both materials read the same uniforms and the same GLSL from here.

export const GLSL_NOISE = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y);
  float b = mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y);
  return mix(a, b, f.z);
}
float fbm3(vec3 p) {
  return vnoise(p) * 0.55 + vnoise(p * 2.13 + 7.1) * 0.3 + vnoise(p * 4.7 + 3.3) * 0.15;
}
`;

export const SHARED = {
  /** hip, knee and ankle joints of the +X leg, then of the -X leg, as posed */
  uLeg: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3()) },
  /** the way each foot points, heel to toes, as posed */
  uFoot: { value: [0, 1].map(() => new THREE.Vector3(0, 0, 1)) },
  /** where each column of the skirt hangs from (row 0) and where it ends now (row 1) */
  uHem: { value: null as THREE.Texture | null },
  /** 1 while the skirt is worn */
  uSkirtOn: { value: 1 },
  /** 1 while the tights are worn */
  uHosOn: { value: 1 },
  /** damage of the tights, per cell and per leg */
  uTex0: { value: null as THREE.Texture | null },
  uTex1: { value: null as THREE.Texture | null },
  /** the ladders of the tights, per wale and per leg (Hosiery.ladderTex) */
  uTrack: { value: null as THREE.Texture | null },
  /** optical depth of the knit seen head-on, at the stretch it has on the body (set from the denier, main.ts) */
  uTau: { value: 0.31 },
  uGrid: { value: new THREE.Vector2(NU, NR - 1) },
  /** where the simulated vertices of the tights are, their normals, how the knit is stretched there (render/knitMesh.ts) */
  uKnitTex: { value: null as THREE.Texture | null },
  /** the tights as they lie over the picture, pixel by pixel (render/knitBuffer.ts) */
  uKnitBuf: { value: null as THREE.Texture | null },
  /** the distance from the eye that the depths in uKnitBuf are counted from */
  uKnitMid: { value: 0 },
  /** how much of the knit is there, evenly over a patch of the picture (render/knitBuffer.ts) */
  uKnitSoft: { value: null as THREE.Texture | null },
  /** from a pixel of the picture to a place in uKnitSoft (.xy), and the size of a pixel a metre from the eye (.z) */
  uKnitScale: { value: new THREE.Vector3(1, 1, 0.001) },
};

/** move the joints the shaders shade around to where the skeleton stands now */
export function syncShared(skel: Skeleton) {
  const o = skel.o, R = skel.R, leg = SHARED.uLeg.value;
  for (let s = 0; s < 2; s++) {
    for (let k = 0; k < 3; k++) {
      const b = (1 + s * 3 + k) * 3;
      leg[s * 3 + k].set(o[b], o[b + 1], o[b + 2]);
    }
    const f = (3 + s * 3) * 9;
    SHARED.uFoot.value[s].set(R[f + 2], R[f + 5], R[f + 8]);
  }
}

const f = (v: number) => v.toFixed(4);

/**
 * Vertex side: how much of the sky a point under the skirt still sees. The skirt is taken as
 * the sheet between where a column hangs from and where it ends; a point sees out through
 * the opening under the hem only.
 */
export const SURROUND_VERT_PARS = /* glsl */ `
uniform sampler2D uHem;
uniform float uSkirtOn;
varying float vSkirtVis;
varying vec3 vWorld;
float skirtVisibility(vec3 p, vec3 n) {
  // the column that hangs over this point: around the trunk from where the point is, or,
  // for a point near the middle, from where it faces
  vec2 dir = p.xz - vec2(0.0, -0.012) + n.xz * 0.05;
  float fc = fract(atan(dir.x, dir.y) / 6.2831853) * ${SU}.0;
  int c0 = int(floor(fc)) % ${SU}, c1 = (c0 + 1) % ${SU};
  float t = fract(fc);
  vec3 top = mix(texelFetch(uHem, ivec2(c0, 0), 0).xyz, texelFetch(uHem, ivec2(c1, 0), 0).xyz, t);
  vec3 hem = mix(texelFetch(uHem, ivec2(c0, 1), 0).xyz, texelFetch(uHem, ivec2(c1, 1), 0).xyz, t);
  vec3 fall = hem - top;
  vec3 along = fall - n * dot(fall, n);
  float la = length(along);
  if (la < 1e-5) return 1.0;
  along /= la;
  vec3 d = hem - p;
  float out_ = dot(d, n);
  float down = dot(d, along);
  // the hem as an edge over the point: the lower it hangs past the point, the less sky is left
  float vis = 0.5 * (1.0 - down / sqrt(down * down + max(out_, 0.006) * max(out_, 0.006)));
  // not under the sheet at all: above where it hangs from, or facing away from it
  float under = (1.0 - smoothstep(-0.012, 0.012, dot(top - p, along))) * smoothstep(-0.03, 0.01, out_);
  return mix(1.0, vis, under * uSkirtOn);
}
`;
export const SURROUND_VERT = /* glsl */ `
vWorld = transformed;
vSkirtVis = skirtVisibility(transformed, normalize(objectNormal));
`;

const KNEE_Y = H.kneeJoint, CROTCH_Y = H.crotch;
/**
 * Fragment side: the legs as tapered capsules. They hide part of the sky from each other and
 * throw soft shadows for the lights that have no shadow map.
 */
export const SURROUND_FRAG_PARS = /* glsl */ `
uniform vec3 uLeg[6];
varying float vSkirtVis;
varying vec3 vWorld;
// share of the half-space over a point that a tapered capsule hides
float capHide(vec3 p, vec3 n, vec3 a, vec3 b, float ra, float rb, float h0, float h1) {
  vec3 ba = b - a;
  float h = clamp(dot(p - a, ba) / dot(ba, ba), h0, h1);
  vec3 d = a + ba * h - p;
  float l = length(d), s = min(mix(ra, rb, h) / l, 1.0);
  return max(dot(d, n) / l, 0.0) * s * sqrt(s);
}
// share of a light from direction l that passes a tapered capsule
float capPass(vec3 p, vec3 l, vec3 a, vec3 b, float ra, float rb, float h0, float h1) {
  vec3 ba = b - a, oa = p - a;
  float oad = dot(oa, l), dba = dot(l, ba), baba = dot(ba, ba), oaba = dot(oa, ba);
  float den = max(baba - dba * dba, 1e-6);
  float t = max((-oad * baba + dba * oaba) / den, 0.0001);
  float h = clamp((oaba - oad * dba) / den, h0, h1);
  float d = length(a + ba * h - (p + l * t)) - mix(ra, rb, h);
  float s = clamp(4.0 * d / t + 0.5, 0.0, 1.0);
  return s * s * (3.0 - 2.0 * s);
}
// which capsules count for a point: never the one it lies on (.x own thigh, .y own shin)
vec2 legOwn(vec3 rest) {
  return vec2(
    max(1.0 - smoothstep(${f(KNEE_Y - 0.12)}, ${f(KNEE_Y - 0.04)}, rest.y), smoothstep(${f(CROTCH_Y)}, ${f(CROTCH_Y + 0.05)}, rest.y)),
    smoothstep(${f(KNEE_Y + 0.04)}, ${f(KNEE_Y + 0.12)}, rest.y));
}
const float R_HIP = 0.088, R_KNEE = 0.056, R_SHIN = 0.058, R_ANKLE = 0.034;
// Share of the half-space over a point that the bend of its own knee hides. The backs of thigh
// and shin stand over each other there like two walls that meet in the fold: the nearer a point
// lies to the plane between the two, and the more it faces across it, the less it sees. (The
// capsules cannot say this: next to the knee a point lies on both.)
float bendHide(vec3 p, vec3 n, vec3 rest, int s) {
  vec3 k = uLeg[s + 1], t = normalize(uLeg[s] - k), a = normalize(uLeg[s + 2] - k);
  float bent = smoothstep(-0.9, -0.2, dot(t, a));
  // (a straight leg has no bend to stand in)
  if (bent <= 0.0) return 0.0;
  vec3 m = normalize(t - a), i = normalize(t + a);
  float side = rest.y > ${f(KNEE_Y)} ? 1.0 : -1.0, d = side * dot(p - k, m);
  // the other wall is as far beyond the plane as this one is short of it
  float w = min(R_KNEE / max(2.0 * d, 1e-4), 1.0);
  return bent * smoothstep(0.0, 0.03, dot(p - k, i)) * max(-side * dot(n, m), 0.0) * w * sqrt(w);
}
// what is left of the sky over a point between the legs
float legSky(vec3 p, vec3 n, vec3 rest) {
  int s = rest.x < 0.0 ? 3 : 0, o = 3 - s;
  vec2 own = legOwn(rest);
  float bend = bendHide(p, n, rest, s), below = step(rest.y, ${f(KNEE_Y)});
  float v = 1.0 - capHide(p, n, uLeg[o], uLeg[o + 1], R_HIP, R_KNEE, 0.25, 1.0);
  v *= 1.0 - capHide(p, n, uLeg[o + 1], uLeg[o + 2], R_SHIN, R_ANKLE, 0.0, 1.0);
  v *= 1.0 - max(own.x * capHide(p, n, uLeg[s], uLeg[s + 1], R_HIP, R_KNEE, 0.25, 0.85), below * bend);
  v *= 1.0 - max(own.y * capHide(p, n, uLeg[s + 1], uLeg[s + 2], R_SHIN, R_ANKLE, 0.15, 1.0), (1.0 - below) * bend);
  return v;
}
// Share of a light from direction l that the bend of the point's own knee lets by: the wall the
// other half of the leg makes stands in it, as far along and as wide as the leg is. (A shadow
// map needs this too: where calf lies on thigh it lets the light in under the edge.)
float bendPass(vec3 p, vec3 l, vec3 rest) {
  int s = rest.x < 0.0 ? 3 : 0;
  vec3 k = uLeg[s + 1], t = normalize(uLeg[s] - k), a = normalize(uLeg[s + 2] - k);
  float bent = smoothstep(-0.9, -0.2, dot(t, a));
  if (bent <= 0.0) return 1.0;
  vec3 m = t - a, i = t + a;
  // (sine and cosine of half the angle the two walls stand at)
  float sn = 0.5 * length(m), cs = 0.5 * length(i);
  m /= 2.0 * sn; i /= 2.0 * cs;
  float side = rest.y > ${f(KNEE_Y)} ? 1.0 : -1.0, d = max(side * dot(p - k, m), 0.0), r = dot(p - k, i);
  float q = -side * dot(l, m), li = dot(l, i), den = cs * q - li * sn;
  // (a light on this side of the plane, or one that looks out of the bend, does not come by the other wall)
  if (q <= 1e-4 || den <= 1e-5) return 1.0;
  // where it comes through that wall: so far out from the fold, so far to the side of this point
  float u = (r * q + li * d) / den, aside = (d + max(u, 0.0) * sn) / q * sqrt(max(1.0 - q * q - li * li, 0.0));
  return 1.0 - bent * smoothstep(0.0, 0.03, r) * (1.0 - smoothstep(0.6 * R_KNEE, 1.4 * R_KNEE, aside)) * (1.0 - smoothstep(0.25, 0.4, u));
}
// what is left of a light without a shadow map of its own: the legs and the skirt stand in it
float legLight(vec3 p, vec3 l, vec3 rest) {
  int s = rest.x < 0.0 ? 3 : 0, o = 3 - s;
  vec2 own = legOwn(rest);
  float v = bendPass(p, l, rest) * capPass(p, l, uLeg[o], uLeg[o + 1], R_HIP, R_KNEE, 0.25, 1.0);
  v *= capPass(p, l, uLeg[o + 1], uLeg[o + 2], R_SHIN, R_ANKLE, 0.0, 1.0);
  v *= mix(1.0, capPass(p, l, uLeg[s], uLeg[s + 1], R_HIP, R_KNEE, 0.25, 0.85), own.x);
  v *= mix(1.0, capPass(p, l, uLeg[s + 1], uLeg[s + 2], R_SHIN, R_ANKLE, 0.15, 1.0), own.y);
  return v * smoothstep(0.2, 0.55, vSkirtVis);
}
`;

/**
 * The way the wales of the tights run at a point of the body, in the world as posed: down the
 * trunk and the leg, then along the foot. (Needs SURROUND_FRAG_PARS.)
 */
export const WALE_PARS = /* glsl */ `
uniform vec3 uFoot[2];
vec3 waleWay(vec3 rest) {
  int s = rest.x < 0.0 ? 3 : 0;
  vec3 w = mix(vec3(0.0, -1.0, 0.0), normalize(uLeg[s + 1] - uLeg[s]), (1.0 - smoothstep(${f(CROTCH_Y - 0.02)}, ${f(H.hipJoint + 0.03)}, rest.y)));
  w = mix(w, normalize(uLeg[s + 2] - uLeg[s + 1]), (1.0 - smoothstep(${f(KNEE_Y - 0.06)}, ${f(KNEE_Y + 0.06)}, rest.y)));
  // Below the ankle they turn to run along the foot. (Between the two the way is a slant one,
  // and what is left of it on the surface is right: down the back of the heel, forward under it,
  // slanting around its sides and over the instep.)
  return normalize(mix(w, uFoot[s / 3], (1.0 - smoothstep(${f(0.035 * FOOT)}, ${f(0.135 * FOOT)}, rest.y))));
}
`;

/** courses to a row of the mesh (a course is about 0.8 mm on the leg) */
export const COURSES = 8;

/**
 * The knit at a point of the tights: .x optical depth seen head-on (nothing where there is a
 * hole), .y how close a hole's edge is, .z how much of the place is a wale that has run, .w the
 * unevenness of the knit there. The point is given by its place in the grid of the mesh, its leg,
 * how far the knit is stretched there, where it lies on the body at rest and how far around the
 * leg it lies (0..1 along its row). (The skin does not ask this for itself: it reads what the
 * tights were found to be over each of its pixels, render/knitBuffer.ts.)
 *
 * What is damaged is kept coarsely: per cell of the mesh how whole it is and how many of its
 * wales have run (Hosiery.tex), per wale where its ladders begin and end (Hosiery.ladderTex).
 * The knit itself is finer than either, and where a pixel can tell its stitches apart the damage
 * is drawn stitch by stitch. A hole ends at whole stitches. The wales it cut through have run on
 * a little way above and below it, each as far as its next stitch held: a comb of short ladders.
 * At its sides the yarn of the courses it cut has drawn back onto the last whole wale, a beaded
 * edge, and here and there an end of it hangs into the hole, or a yarn still spans it. A wale
 * that has run leaves the floats of its courses behind, one yarn across at every course.
 */
export const KNIT_PARS = /* glsl */ `
uniform sampler2D uTex0;
uniform sampler2D uTex1;
uniform sampler2D uTrack;
uniform float uTau;
uniform vec2 uGrid;
uniform float uHosOn;
const float WALES = ${f(WALES)}, COURSES = ${f(COURSES)}, KNIT_EDGE = ${f(KNIT_EDGE)};
// whether a hole is near the pixel (0: none), and how whole the knit is at it by its stitches
// (under one half: a hole); knitAt sets them
float knitNear = 0.0, knitInteg = 1.0;
// How many times thicker than on the leg the knit is: the band at the top, the brief (cut high
// over the hips), the seam up its middle, and the toes.
float knitWeight(vec3 rest) {
  float ax = abs(rest.x);
  float band = smoothstep(${f(Y_TOP - 0.028)}, ${f(Y_TOP - 0.024)}, rest.y);
  float cut = ${f(CROTCH_Y + 0.004)} + 0.105 * smoothstep(0.035, ${f(0.165 * SLIM * hipsX(H0.hipWidest))}, ax);
  float brief = smoothstep(cut - 0.003, cut + 0.003, rest.y);
  float seam = (1.0 - smoothstep(0.0008, 0.0022, ax)) * smoothstep(${f(CROTCH_Y - 0.012)}, ${f(CROTCH_Y + 0.004)}, rest.y);
  // (the toe cap takes up the front quarter of the foot: it ends a centimetre behind the webs of the toes)
  float toes = ${f(DIM.ANKLE[2] + 0.135 * FOOT)} - 0.3 * (ax - ${f(DIM.ANKLE[0])});
  float toe = smoothstep(toes - 0.004, toes + 0.004, rest.z) * (1.0 - smoothstep(${f(0.055 * FOOT)}, ${f(0.075 * FOOT)}, rest.y));
  return 1.0 + 1.3 * brief + 2.2 * band + 2.5 * seam + 1.0 * toe;
}
// The damage of the cells of the mesh: .r how whole, .g how many wales have run, .b whether a
// hole is near. While the tights are mended (Hosiery.stepMend) .a says by how much what is whole
// is more than that, and .r is a share of it; not at the top of the tights, which is no hole.
vec4 knitCell(vec2 uv, float side, float hem) {
  vec4 c = side < 0.5 ? textureLod(uTex0, uv, 0.0) : textureLod(uTex1, uv, 0.0);
  c.a *= hem;
  c.r *= 1.0 + c.a;
  return c;
}
// The ladder that a wale is part of at a row of the mesh, if there is one: .x how
// plainly it shows there, .y how many wales of the ladder lie before this one, .z how many wales
// wide it is, .w how plainly the stitch that holds its end shows, on that stitch.
vec4 knitLadder(float wale, float side, float row) {
  vec4 r = vec4(0.0, 0.0, 1.0, 0.0);
  int x = int(clamp(wale, 0.0, WALES - 1.0));
  for (int k = 0; k < ${LADDERS}; k++) {
    vec4 t = texelFetch(uTrack, ivec2(x, int(side + 0.5) * ${LADDERS} + k), 0);
    if (t.z < 0.5) continue;
    float n = floor(t.z * 0.25 + 0.01);
    if (row >= t.x && row < t.y) r = vec4(t.w, t.z - 4.0 * n, n, 0.0);
    else if (r.x == 0.0 && row >= t.x - ${f(1 / COURSES)} && row < t.y + ${f(1 / COURSES)}) r = vec4(0.0, t.z - 4.0 * n, n, t.w);
  }
  return r;
}
// How much of a pixel a yarn covers that lies across the knit, y courses from the pixel's middle,
// where the pixel is fwy courses high. (The yarn is as thick as the knit is heavy.)
float knitYarn(float y, float fwy) {
  float half_ = 0.045 * sqrt(uTau / 0.31);
  fwy = max(fwy, 1e-4);
  return clamp((y + half_) / fwy + 0.5, 0.0, 1.0) - clamp((y - half_) / fwy + 0.5, 0.0, 1.0);
}
// What a wale that has run leaves behind: the floats of its courses, one yarn across at every
// course, hanging a little slack, now and then one snapped. Their optical depth at a place x of
// the way across the ladder numbered id; fine is how well a pixel tells the courses apart.
float knitRungs(vec2 kf, float fwy, float x, float id, float fine) {
  float h = hash31(vec3(floor(kf.y), id, 7.0));
  float y = fract(kf.y) - 0.5 - (h - 0.5) * 0.5 * sin(3.14159 * x);
  float cover = mix(0.082 * sqrt(uTau / 0.31), knitYarn(y, fwy) * step(0.09, h), fine);
  return -log(1.0 - 0.95 * min(cover, 1.0));
}
// The yarn that a hole has cut: on one course in three an end of it hangs into the hole from the
// edge, most of them short, a few as far as the cells that are gone are wide. How much of the
// pixel it covers; level is one half at the edge of the hole and falls into it.
float knitEnds(vec2 kf, float fwy, float level, float side) {
  float h = hash31(vec3(floor(kf.y), side, 23.0));
  if (h > 0.36) return 0.0;
  float r = fract(h * 61.7);
  r *= r * r * r * r;
  float into = max(0.5 - level, 0.0) / (0.05 + 0.85 * r);
  if (into >= 1.0) return 0.0;
  // (a loose end curls, the more the further it is from where it is held)
  float y = fract(kf.y) - 0.5 - 0.32 * into * sin(kf.x * 1.3 + h * 90.0);
  return knitYarn(y, fwy) * (1.0 - smoothstep(0.8, 1.0, into));
}
// An unevenness of the knit that is smooth from stitch to stitch (st counts wales and courses):
// -1..1, a few stitches across.
float knitWob(vec2 st, float side) {
  return 0.5 * sin(0.9 * st.x + 1.9 * sin(0.37 * st.y + 4.0 * side))
    + 0.3 * sin(0.53 * st.y + 2.3 * sin(0.41 * st.x + 1.0))
    + 0.2 * sin(1.9 * st.x + 1.1 * st.y + 2.0 * sin(0.7 * st.y - 0.6 * st.x));
}
// How firmly the stitch numbered st holds, whose middle lies at uv: from one half up it is there.
float knitHold(vec2 st, vec2 uv, float side, float hem) {
  return knitCell(uv, side, hem).r + hem * (0.5 - KNIT_EDGE + 0.07 * knitWob(st, side) + 0.1 * (hash31(vec3(st, 11.0 + side)) - 0.5));
}
vec4 knitAt(vec2 uv, float side, float stretch, vec3 rest, float lay) {
  vec2 g = uv * uGrid;
  // the knit's own grid: wales around the leg, courses along it
  vec2 kf = vec2(lay * WALES, g.y * COURSES);
  vec2 kx = dFdx(kf), ky = dFdy(kf);
  vec2 fw = abs(kx) + abs(ky);
  // how well a pixel tells the wales apart, and the courses
  vec2 fine = 1.0 - smoothstep(vec2(0.5, 0.35), vec2(1.2, 0.8), fw);
  // A stitch is one piece of yarn: where a pixel shows stitches, what is asked about the knit is
  // asked at the middle of the stitch.
  vec2 unit = 1.0 / vec2(WALES, COURSES * uGrid.y);
  vec2 own = floor(kf);
  vec2 uq = uv + fine * (own + 0.5 - kf) * unit;
  vec2 gq = uq * uGrid;
  float nz = vnoise(vec3(gq * 1.9, side * 9.0)) * 0.55 + vnoise(vec3(gq * 5.3, 3.0 + side)) * 0.3 + vnoise(vec3(gq * 13.0, 1.0)) * 0.15;
  float tau = uTau * knitWeight(rest) * (2.0 / max(stretch, 0.5)) * (0.93 + 0.14 * nz);
  // (the top of the tights is no hole: it ends straight)
  float hem = 1.0 - smoothstep(${f(Y_TOP - 0.014)}, ${f(Y_TOP - 0.006)}, rest.y);
  vec4 dmg = knitCell(uv, side, hem);
  knitNear = dmg.b;
  knitInteg = 1.0;
  if (dmg.b <= 0.0 && dmg.g <= 0.0) return vec4(tau, 0.0, 0.0, nz);

  float fq = fine.x * fine.y;
  // The outline of a hole is uneven below the size of a cell. Seen from afar that is all there is
  // to it; from near by, the stitches around the pixel are there or not, and the outline runs
  // between those that are and those that are not.
  float level = dmg.r + hem * (0.5 - KNIT_EDGE + 0.07 * knitWob(kf - 0.5, side));
  // (from afar: as steep across the outline as it is from one stitch to the next)
  float whole = clamp(0.5 + 6.0 * (level - 0.5), 0.0, 1.0), slope = 0.96 * fw.x + 0.75 * fw.y, sideways = 0.0;
  if (fq > 0.0) {
    vec2 p = kf - 0.5, i0 = floor(p), t = p - i0;
    vec2 u0 = uv + (i0 + 0.5 - kf) * unit;
    float s00 = step(0.5, knitHold(i0, u0, side, hem));
    float s10 = step(0.5, knitHold(i0 + vec2(1.0, 0.0), u0 + vec2(unit.x, 0.0), side, hem));
    float s01 = step(0.5, knitHold(i0 + vec2(0.0, 1.0), u0 + vec2(0.0, unit.y), side, hem));
    float s11 = step(0.5, knitHold(i0 + 1.0, u0 + unit, side, hem));
    // (how fast the outline is crossed, from one pixel to the next)
    vec2 gs = vec2(mix(s10 - s00, s11 - s01, t.y), mix(s01 - s00, s11 - s10, t.x));
    whole = mix(whole, mix(mix(s00, s10, t.x), mix(s01, s11, t.x), t.y), fq);
    slope = mix(slope, abs(dot(gs, kx)) + abs(dot(gs, ky)), fq);
    // how much the outline here is the side of a hole, not its top or bottom
    sideways = fq * abs(gs.x) / (abs(gs.x) + 1.7 * abs(gs.y) + 1e-4);
  }
  knitInteg = whole;
  // How much of the pixel is knit: the outline is as wide as a pixel. (But no wider than from one stitch
  // to the next, where a pixel takes in more than that: or no hole would be open, and no knit beside
  // one whole, however far from the outline.)
  float edge = clamp((whole - 0.5) / clamp(slope, 1e-4, 1.0) + 0.5, 0.0, 1.0);
  float ends = edge < 1.0 && fq > 0.0 ? 0.95 * fq * hem * knitEnds(kf, fw.y, dmg.r + 0.5 - KNIT_EDGE, side) : 0.0;
  if (edge <= 0.0) return vec4(ends > 0.0 ? -log(1.0 - ends) : 0.0, 0.0, 1.0, nz);

  // (the edge of a hole that is being mended lies flat again: it is no denser than the knit around it)
  float flat_ = 1.0 - dmg.a, rim = flat_ * (1.0 - smoothstep(0.5, 0.58, level));
  // Above and below a hole the wales it cut through have run a little way, each as far as its
  // next stitch held: the edge there is a comb of short ladders.
  float reach = hash31(vec3(own.x, side, 5.0));
  reach *= reach * reach;
  reach = (0.03 + 0.8 * reach * reach) * fine.x * hem / uGrid.y;
  float lad = 0.0;
  if (reach > 0.0 && dmg.b > 0.0) {
    float held = min(knitCell(uq + vec2(0.0, reach), side, hem).r, knitCell(uq - vec2(0.0, reach), side, hem).r) + 0.5 - KNIT_EDGE + 0.07 * knitWob(own, side);
    lad = (1.0 - step(0.5, held)) * (1.0 - sideways);
  }
  float x = fract(kf.x), id = own.x, knot = 0.0;
  if (dmg.g > 0.0) {
    // (each wale by the share of the pixel's width that it takes up: a ladder narrower than a pixel
    // neither flickers nor breaks up into dots)
    float wide = clamp(fw.x, 1e-3, 4.0), from = kf.x - 0.5 * wide, to = from + wide, run = 0.0;
    vec4 b = vec4(0.0);
    for (int k = 0; k < 5; k++) {
      float at = floor(from) + float(k);
      if (at >= to) break;
      vec4 l = knitLadder(at, side, g.y);
      run += l.x * (min(at + 1.0, to) - max(at, from));
      if (at == own.x) b = l;
    }
    lad = max(lad, run / wide);
    // (the stitch that holds its end is seen where a pixel tells stitches apart; from further off it would be a dark dot that comes and goes)
    knot = b.w * fq;
    // (a ladder several wales wide is one ladder: its floats span it)
    if (b.x > 0.0) { x = (b.y + x) / b.z; id = own.x - b.y; }
  }
  // At the sides of a hole the yarn of the courses it cut has drawn back onto the last wale that
  // held: an edge of little bunches, course by course.
  float roll = flat_ * sideways * (1.0 - smoothstep(0.5, 1.0, whole)) * (0.4 + 1.2 * hash31(vec3(own.y, side, 31.0)));
  tau *= (1.0 + mix(2.2, 1.2, hem) * rim) * (1.0 + 1.6 * flat_ * knot) * (1.0 + 5.0 * roll);
  // (by the light that passes, not by how dense the two are: of a ladder beside a dense knit next to nothing would be seen from afar)
  if (lad > 0.0) tau = -log(mix(exp(-tau), exp(-knitRungs(kf, fw.y, x, id, fine.y)), lad));
  if (edge < 1.0) tau = -log(1.0 - edge * (1.0 - exp(-tau)) - (1.0 - edge) * ends);
  return vec4(tau, rim, lad, nz);
}
// share of the light that passes the knit at the cosine c to its normal: yarn has thickness,
// so it does not close up at grazing angles as fast as a flat screen would
float knitPass(float tau, float c) {
  return exp(-tau / pow(max(c, 0.03), 0.7));
}
`;

/**
 * A normal tilted by the slope of a height (metres) that changes by dh from one pixel to the
 * next (needs vViewPosition).
 */
export const TILT_PARS = /* glsl */ `
vec3 tiltBy(vec3 n, vec2 dh) {
  vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, n), r2 = cross(n, px);
  float det = dot(px, r1);
  if (abs(det) < 1e-12) return n;
  return normalize(n - (dh.x * r1 + dh.y * r2) / det);
}
`;

/**
 * What a shader hands from the corners of a triangle to its pixels is worked out at the middle of the
 * pixel, and at the edge of a triangle that may lie beside it. Where skin turns away from the viewer,
 * at the rim of a finger or a nostril, beside it is far off: the pixel gets a place, a normal and a
 * shadow of nowhere, and now and then the whole light of the key lamp, as one bright dot. With this
 * it is worked out inside the triangle. (three.js writes `varying`, and says before the shader what
 * that stands for; nothing changes for a pixel that lies in the triangle altogether.)
 */
export function insideEdges(sh: { vertexShader: string; fragmentShader: string }) {
  sh.vertexShader = `#undef varying\n#define varying centroid out\n${sh.vertexShader}`;
  sh.fragmentShader = `#undef varying\n#define varying centroid in\n${sh.fragmentShader}`;
}

/** swap a piece of a three.js shader chunk, loudly when the chunk no longer has it */
export function swap(src: string, from: string, to: string): string {
  if (!src.includes(from)) throw new Error('shader: three.js chunk changed: ' + from);
  return src.replace(from, to);
}

/**
 * A pixel is thrown away at the very end of the shader, not where it is found out that it should be.
 * Pixels are worked out in squares of four, and once one of them has stopped every later difference
 * between neighbours (dFdx, fwidth, the size a texture is read at) is undefined for the other three:
 * along the edges of what was cut away some graphics cards drew black dashes. So a shader sets
 * `cutAway` (CUT_PARS declares it) and goes on; cutLast lets it act on that.
 */
export const CUT_PARS = 'bool cutAway = false;\n';
export const cutLast = (fragment: string): string => swap(fragment, '#include <dithering_fragment>', '#include <dithering_fragment>\nif (cutAway) discard;');

/**
 * The loop over the directional lights, with hooks, each an expression in
 * directLight.direction (the direction to the light, in view space) that scales the light:
 * `unshadowed` for the lights that have no shadow map, `every` for all of them; `shadowed`
 * takes what the shadow map says of a light that has one and gives what to scale it by instead.
 */
export function lightsBegin(hooks: { unshadowed?: string; every?: string; shadowed?: (shadow: string) => string }): string {
  let src = THREE.ShaderChunk.lights_fragment_begin;
  // (first what stands behind the shadow, for once that is wrapped its end can no longer be told)
  const anchor = /vDirectionalShadowCoord\[ i \] \) : 1\.0;\s*#endif/;
  if (!anchor.test(src)) throw new Error('shader: three.js chunk changed: the loop over the directional lights');
  let add = '';
  if (hooks.unshadowed) add += `
		#if ! defined( USE_SHADOWMAP ) || ( UNROLLED_LOOP_INDEX >= NUM_DIR_LIGHT_SHADOWS )
		directLight.color *= ${hooks.unshadowed};
		#endif`;
  if (hooks.every) add += `
		directLight.color *= ${hooks.every};`;
  src = src.replace(anchor, (m) => m + add);
  if (hooks.shadowed) {
    const line = /directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \][^;]*vDirectionalShadowCoord\[ i \] \) : 1\.0);/;
    if (!line.test(src)) throw new Error('shader: three.js chunk changed: the shadow of a directional light');
    const wrap = hooks.shadowed;
    src = src.replace(line, (_m, shadow: string) => `directLight.color *= ${wrap(shadow)};`);
  }
  return src;
}
