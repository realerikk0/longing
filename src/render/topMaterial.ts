import * as THREE from 'three';
import { UP } from '../body/figure';
import { TOP, makeTop, outsideNeck } from '../body/upperMesh';
import { ARM_A, ARM_P, FORE, JOINT, UPPER_ARM, ease } from '../body/upperShape';
import { Skeleton } from '../body/skeleton';
import { ARM_BONES, Skinned, UB, UpperRig } from '../body/upperBody';
import { made } from '../body/prebuilt';
import { veilAt, type Veil } from '../body/hairStrands';
import { CUT_PARS, TILT_PARS, cutLast, lightsBegin, swap } from './shade';

// The knitted top: a fine knit in soft ribs that run up the trunk, over the shoulders and along
// the sleeves, with a closer ribbing at the neck and the cuffs.
//
// Its mesh is the figure a little way out from the skin (body/upperMesh.ts), moved by the same
// bones. Everything of the knit is worked out per pixel from where the pixel lies on the figure
// at rest: where the cloth ends (the collar, the cuffs, the hem), where the sleeves are set in,
// which rib a place is on, and the stitches themselves. Ribs are counted from the middle in
// front and behind, and round a sleeve from its outer side, and are everywhere about as far apart:
// a knitted piece has its ribs at one distance, and stretches them only a little. A top is cut
// for arms that hang, not for arms held out: so about the shoulders the ribs are counted from
// where the cloth lies then (hanging), and they bend when the arm is lifted.

const f = (v: number) => v.toFixed(5);
const v3 = (v: number[]) => `vec3(${f(v[0])}, ${f(v[1])}, ${f(v[2])})`;

/** from one rib to the next, and from one course of stitches to the next, metres; a rib is two columns of stitches */
const RIB = 0.0042, COURSE = 0.0012;
/** how high a rib stands over the furrow beside it: of the body and the sleeves, of the collar and the cuffs */
const HIGH = 0.0008, HIGH_BAND = 0.0006;
/**
 * How the ribs go round the trunk. Before and behind they stand straight up, one RIB apart; from
 * where the trunk turns to the side (within `deep` of the upright plane between front and back, and
 * that is no deeper than the middle of the chest, which is flatter above the breasts: by `less`
 * from the second height of `up` on) they are shared out so that at the flank there is always the
 * same number of them. The knit is stretched over the breasts and drawn in at the waist: 50 and 41
 * are the arcs there over RIB, in the mean.
 */
const SIDE = { z: -0.010, front: { deep: 0.095, ribs: 50 }, back: { deep: 0.070, ribs: 41 }, less: 0.030, up: [UP.bust, UP.axilla + 0.052] };
/** where the sleeve is set in: x at the tip of the shoulder, and at the armpit in front and behind */
const SEAM = { top: 0.157, front: 0.141, back: 0.148, y0: UP.axilla + 0.012, y1: UP.acromion + 0.006 };

/** what a lamp still gives the cloth where its shadow map says it gives nothing */
const SHADOW_LEFT = 0.5;
/**
 * The fold in the armpit: while the arm hangs, the underside of the sleeve next to the pit lies folded against the
 * side of the chest and looks down into the fold. Where the middle of that place is on the figure at rest, and how
 * far from it the fold is deepest and at its end. (Read off a picture of the figure from behind.)
 */
const FOLD = { at: [0.170, UP.axilla - 0.003, 0.008], far: [0.028, 0.055] };

/** the hair that hangs about the neck keeps the light from the collar, and from the cloth as far out from there, metres */
const UNDER_HAIR = 0.035;

const n = TOP.neck;
const PARS = /* glsl */ `
// where the pixel lies at rest; for the count of the ribs: see hanging() below; on the collar and the cuffs: BandNet of body/upperMesh.ts; how open it is to the room, and how much of all light the hair over it lets through
varying vec3 vRest;
varying vec3 vHang;
varying vec2 vBand;
varying vec2 vOpen;
// how far outside the neck opening: outsideNeck of body/upperMesh.ts
float topNeck(vec3 p) {
  float t = smoothstep(${f(-n.turn[0])}, ${f(-n.turn[1])}, -p.z);
  vec2 k = mix(vec2(${f(n.front[0])}, ${f(n.front[1])}), vec2(${f(n.back[0])}, ${f(n.back[1])}), t);
  vec2 u = vec2(p.x / ${f(n.half)}, max(0.0, k.x - p.y) / k.y);
  float g = length(u);
  return g < 0.05 ? -${f(n.half)} : (g - 1.0) * g / length(u / vec2(${f(n.half)}, k.y));
}
// how far out on the sleeve a place is from the seam it is set in with (on the body: negative)
float topSeam(vec3 p) {
  float h = (p.y - ${f(SEAM.y0)}) * ${f(1 / (SEAM.y1 - SEAM.y0))}, low = mix(${f(SEAM.front)}, ${f(SEAM.back)}, smoothstep(-0.01, 0.045, -p.z));
  float x = h > 0.0 ? mix(low, ${f(SEAM.top)}, h) - 0.022 * h * max(0.0, 1.0 - h) : low - 0.42 * (p.y - ${f(SEAM.y0)});
  return p.x - x;
}
${CUT_PARS}${TILT_PARS}
float knitShade = 1.0;
vec2 knitRise = vec2(0.0);
// how deep in the fold of the armpit
float knitFold = 0.0;
void knitAt() {
  vec3 p = vec3(abs(vRest.x), vRest.yz);
  // (the collar and the cuffs are bands of a mesh of their own; the body of the top ends where they are sewn on)
  bool band = vBand.x > -0.5, wrist = p.x > 0.26;
  vec3 q = p - ${v3(JOINT.shoulder)};
  float ta = dot(q, ${v3(ARM_A)}), cuff = ${f(UPPER_ARM + FORE + TOP.cuff)} - ta, neck = topNeck(p) - ${f(TOP.band)};
  float sewn = min(neck, wrist ? cuff - ${f(TOP.cuffBand)} : 1.0);
  if (!band && (sewn < 0.0 || p.y > ${f(TOP.neckTop)} || (p.y < ${f(TOP.hem)} && !wrist))) cutAway = true;

  // which rib: on the body straight up and over the shoulders, closing up toward the flank below the armpits
  float zz = p.z - ${f(SIDE.z)};
  vec2 side = zz > 0.0 ? vec2(${f(SIDE.front.deep)} - ${f(SIDE.less)} * smoothstep(${f(SIDE.up[0])}, ${f(SIDE.up[1])}, p.y), ${f(SIDE.front.ribs)}) : vec2(${f(SIDE.back.deep)}, ${f(SIDE.back.ribs)});
  float cb = mix(abs(vHang.x) * ${f(1 / RIB)}, side.y, pow(max(0.0, 1.0 - abs(zz) / side.x), 1.8) * (1.0 - smoothstep(${f(UP.axilla - 0.030)}, ${f(UP.axilla + 0.045)}, p.y)));
  // along the sleeve, by the arc from its outer side (the arm grows thinner, and the ribs run out at the
  // seam under it); before and behind the armpit, where the sleeve goes over into the body, at even distances
  float thick = 0.0455 - 0.0095 * smoothstep(0.0, 0.22, ta) - 0.0115 * smoothstep(0.30, 0.50, ta);
  float po = vHang.y, round = atan(abs(vHang.z), po);
  float cs = (min(round, 1.5707963) * thick + (po < 0.0 ? mix(-po, (round - 1.5707963) * thick, smoothstep(0.04, 0.11, ta)) : 0.0)) * ${f(1 / RIB)};
  vec2 gb = vec2(dFdx(cb), dFdy(cb)), gs = vec2(dFdx(cs), dFdy(cs)), gc = vec2(dFdx(vBand.y), dFdy(vBand.y));
  float seam = topSeam(p);
  bool sleeve = seam > 0.0;
  // the count at this pixel, how it changes to the next, and how much of a rib a pixel takes in: no less
  // than its size on the cloth has it (on the lines the count begins at it falls and rises from pixel to pixel).
  // In the collar and the cuffs the ribs lie twice as close
  float twice = band ? 2.0 : 1.0, c = band ? vBand.y : sleeve ? cs : cb;
  vec2 dc = band ? gc : sleeve ? gs : gb;
  float w = max(abs(dc.x) + abs(dc.y), min(length(dFdx(vRest)), length(dFdy(vRest))) * twice * ${f(0.7 / RIB)}), seen = 1.0 - smoothstep(0.6, 1.1, w);
  // (along its underside the sleeve is sewn shut: the ribs of its two sides run into the seam there, and are lost in it)
  float px = 0.5 * length(fwidth(vRest)), shut = sleeve && !band && po < 0.0 ? (3.1415927 - round) * thick : 1.0, clear = smoothstep(0.3 * px, 0.0012 + 1.5 * px, shut);
  seen *= clear;

  // A rib is round, with a narrow furrow to the next: from its middle down by the cube of the way.
  // Both the mean depth and the mean slope over a pixel are had from the two ends of it. (It is the mean of two such, a
  // quarter of a pixel to either side: seen from far, four pixels to a rib, what is finer than a pixel in a furrow
  // would beat with the rows of pixels, and draw waves across the cloth.)
  vec4 ends = c + w * vec4(-0.75, -0.25, 0.25, 0.75), s = fract(ends + 0.5) - 0.5, x = 2.0 * abs(s), depth = x * x * x;
  vec4 sum = 0.25 * floor(ends + 0.5) + 2.0 * s * s * s * abs(s);
  float high = band ? ${f(HIGH_BAND)} : ${f(HIGH)}, furrow = mix(0.25, (sum.z + sum.w - sum.x - sum.y) / (2.0 * w), seen);
  knitRise = high * seen * (depth.x + depth.y - depth.z - depth.w) / (2.0 * w) * dc;

  // the stitches: every rib two columns of them, every column a row of Vs
  float along = (band ? vBand.x : sleeve ? ta : p.y) * ${f(1 / COURSE)}, a = fract(2.0 * c) - 0.5;
  vec2 da = vec2(dFdx(along), dFdy(along));
  float fine = clear * (1.0 - smoothstep(0.12, 0.30, max(2.0 * w, abs(da.x) + abs(da.y))));
  float turn = 6.2831853 * (along + 1.1 * abs(a)), hill = 1.0 - 4.0 * a * a, loop = 0.6 + 0.4 * cos(turn), fall = -2.5132741 * sin(turn);
  float stitch = hill * loop;
  knitRise += 0.00010 * fine * ((2.2 * sign(a) * hill * fall - 16.0 * a * loop) * dc + hill * fall * da);

  // the seams: where the sleeve is set in and where it is sewn shut, and where the collar and the cuffs are sewn on
  float groove = band ? 0.0 : 1.0 - smoothstep(0.0002 + 0.5 * px, 0.0020 + 2.0 * px, abs(seam) * 0.95);
  float foot = band ? smoothstep(-0.0030, 0.0002, vBand.x - (wrist ? ${f(TOP.cuffBand)} : ${f(TOP.band)})) : 1.0 - smoothstep(0.0, 0.0022, sewn);
  // (and where the round edge of a band turns in and lies down on the skin)
  float lip = band ? 1.0 - smoothstep(0.0, 0.0018, vBand.x) : 0.0;
  knitRise -= 0.0006 * vec2(dFdx(groove), dFdy(groove));
  // Where the cloth is pushed together, as in the pit of an arm that hangs, its ribs lie closer but stand no steeper: there
  // they fold flat. (By how much less room the cloth takes here than it does at rest.)
  vec3 now = cross(dFdx(vViewPosition), dFdy(vViewPosition)), rest = cross(dFdx(vRest), dFdy(vRest));
  knitFold = 1.0 - smoothstep(${f(FOLD.far[0])}, ${f(FOLD.far[1])}, distance(p, ${v3(FOLD.at)}));
  knitRise *= (1.0 - 0.7 * knitFold) * min(1.0, sqrt(dot(now, now) / max(1e-24, dot(rest, rest))));

  // (into the furrows and between the stitches less light comes)
  knitShade = (1.0 - 0.34 * furrow) * mix(0.95, 0.90 + 0.10 * stitch, fine) * (1.0 - 0.30 * groove) * (0.84 + 0.16 * smoothstep(0.0, 0.0015 + 2.0 * px, shut)) * (1.0 - 0.28 * foot) * (1.0 - 0.10 * lip);
}
`;

export function makeTopMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#c6beb2'),
    roughness: 0.92,
    metalness: 0,
    sheen: 0.5,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(0.4, 0.385, 0.36),
    side: THREE.DoubleSide,
    envMapIntensity: 0.6,
  });
  m.shadowSide = THREE.DoubleSide;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = swap(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec3 aRest;\nattribute vec3 aHang;\nattribute vec2 aBand;\nattribute vec2 aOpen;\nvarying vec3 vRest;\nvarying vec3 vHang;\nvarying vec2 vBand;\nvarying vec2 vOpen;');
    sh.vertexShader = swap(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest; vHang = aHang; vBand = aBand; vOpen = aOpen;');
    sh.fragmentShader = cutLast(swap(sh.fragmentShader, '#include <common>', '#include <common>\n' + PARS));
    sh.fragmentShader = swap(sh.fragmentShader, '#include <color_fragment>', '#include <color_fragment>\nknitAt();\ndiffuseColor.rgb *= knitShade;');
    // (Into the fold of the armpit no lamp shines, and by its slope it would have next to nothing of the light of the room either. But what
    // stands round it is cream cloth in the light, which throws that in: from where the fold is open, and that is the side it is seen from.)
    sh.fragmentShader = swap(sh.fragmentShader, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = tiltBy(normalize(mix(normal, normalize(vViewPosition), 0.7 * knitFold)), knitRise);');
    // (Where the cloth itself turns away from a lamp, the sides of its ribs that still face it stand in the shade of the ribs before
    // them. The lamp has run out before the edge of its shadow on the cloth, which would show as a line along a rib.)
    // (Of a shadow on it half is left: what casts most of them is loose hair, a third of it gaps, which the shadow map knows as one closed mass.)
    sh.fragmentShader = swap(sh.fragmentShader, '#include <lights_fragment_begin>', lightsBegin({
      every: 'smoothstep( 0.06, 0.32, dot( nonPerturbedNormal, directLight.direction ) )',
      shadowed: (shadow) => `mix( ${f(SHADOW_LEFT)}, 1.0, ${shadow} )`,
    }));
    // What stands close over the cloth keeps the light of the room from it, and some of the lamps'. But that is cream
    // cloth itself, or skin, and throws half and more of it back: a fold of it is never black, and warmer than what lies open.
    // (How much comes back by the colour of the cloth: Jimenez et al., Practical Realtime Strategies for Accurate Indirect Occlusion, 2016.)
    sh.fragmentShader = swap(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
vec3 back = diffuse, open = vec3(vOpen.x);
open = max(open, ((open * (2.0404 * back - 0.3324) - 4.7951 * back + 0.6417) * open + 2.7552 * back + 0.6903) * open);
// (Under the hair a fifth of the light of the room is left, and a tenth of the lamps'.)
float room = mix(0.2, 1.0, vOpen.y), lit = mix(0.1, 1.0, vOpen.y);
reflectedLight.indirectDiffuse *= open * room;
reflectedLight.indirectSpecular *= vOpen.x * room;
reflectedLight.directDiffuse *= mix(0.6, 1.0, vOpen.x) * lit;
reflectedLight.directSpecular *= lit;
sheenSpecularDirect *= lit; sheenSpecularIndirect *= vOpen.x * room;`);
  };
  m.customProgramCacheKey = () => 'top-v18';
  return m;
}

/**
 * Where the cloth lies while the arms hang, for the count of the ribs, three numbers a vertex: how
 * far from the middle; and across the upper arm from its axis, outward and toward the front.
 */
function hanging(sk: Skinned): Float32Array {
  const rig = new UpperRig(new Skeleton()), out = new Float32Array(sk.n * 3), s = JOINT.shoulder, { rest, pos } = sk, { R, T } = rig;
  sk.skin(rig);
  for (let v = 0; v < sk.n; v++) {
    const o = v * 3, m = rest[o] < 0 ? -1 : 1, b = UB.UPPER + (m < 0 ? ARM_BONES : 0), r = b * 9;
    // (from the elbow on the sleeve follows other bones: there, as on all of the arm, it is where it is at rest)
    let x = rest[o], y = rest[o + 1], z = rest[o + 2];
    if ((x * m - s[0]) * ARM_A[0] + (y - s[1]) * ARM_A[1] < 0.7 * UPPER_ARM) {
      const dx = pos[o] - T[b * 3], dy = pos[o + 1] - T[b * 3 + 1], dz = pos[o + 2] - T[b * 3 + 2];
      x = R[r] * dx + R[r + 3] * dy + R[r + 6] * dz; y = R[r + 1] * dx + R[r + 4] * dy + R[r + 7] * dz; z = R[r + 2] * dx + R[r + 5] * dy + R[r + 8] * dz;
    }
    // Behind the armpit the hanging arm folds the cloth in, and a count by where it lies then would run back
    // upon itself: there it goes by the figure at rest. (At the height of the joint the two are the same.)
    const back = ease((s[1] + 0.02 - rest[o + 1]) / 0.04) * ease((-0.005 - rest[o + 2]) / 0.03);
    out[o] = pos[o] + (rest[o] - pos[o]) * back;
    out[o + 1] = (x * m - s[0]) * ARM_P[0] + (y - s[1]) * ARM_P[1]; out[o + 2] = z - s[2];
  }
  return out;
}

/** the top as it is drawn: its mesh, moved by the bones above the waist */
export class Top {
  readonly sk: Skinned;
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private nrm: THREE.BufferAttribute;
  private shownAt = -1;
  /** per vertex: how open it is to the room, and how much light the hair over it lets through */
  private light: THREE.BufferAttribute;

  constructor(rig: UpperRig) {
    const { net, open } = made('top', makeTop), sk = this.sk = new Skinned(net), hang = hanging(sk);
    sk.skin(rig, true);
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(sk.pos.slice(), 3).setUsage(THREE.DynamicDrawUsage);
    this.nrm = new THREE.BufferAttribute(sk.nrm.slice(), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nrm);
    g.setAttribute('aRest', new THREE.BufferAttribute(sk.rest, 3));
    g.setAttribute('aHang', new THREE.BufferAttribute(hang, 3));
    g.setAttribute('aBand', new THREE.BufferAttribute(net.band, 2));
    this.light = new THREE.BufferAttribute(Float32Array.from({ length: open.length * 2 }, (_, i) => (i % 2 ? 1 : open[i >> 1])), 2);
    g.setAttribute('aOpen', this.light);
    g.setIndex(new THREE.BufferAttribute(sk.indices, 1));
    this.mesh = new THREE.Mesh(g, makeTopMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  /**
   * The hair lies close about the neck. Beside it and behind it the collar stands in its shade as
   * the skin there does, where of the lamps' shadows only the key's is known: without this it
   * shines out between hair and neck as a white speck. Further out the hair lies on the cloth, and
   * hides what it shades. `veil`: how much light the hair lets through (body/hairStrands.ts).
   */
  under(veil: Veil) {
    const { rest: p, restN: n } = this.sk;
    for (let v = 0, o = 0; v < this.sk.n; v++, o += 3) {
      const out = Math.max(0, outsideNeck(p[o], p[o + 1], p[o + 2]) - TOP.band) / UNDER_HAIR;
      if (out >= 1 || p[o + 1] < UP.axilla) continue;
      const clear = ease(veilAt(veil, p[o] + 0.002 * n[o], p[o + 1] + 0.002 * n[o + 1], p[o + 2] + 0.002 * n[o + 2]) / 0.6);
      this.light.setY(v, clear + (1 - clear) * ease(out));
    }
    this.light.needsUpdate = true;
  }

  /** bring the picture to where the top stood `at` of the way from the step before the last to the last; `moved`: it has been skinned anew */
  sync(at: number, moved: boolean) {
    if (!moved && at === this.shownAt) return;
    this.shownAt = at;
    const out = this.pos.array as Float32Array, a = this.sk.prevPos, b = this.sk.pos;
    if (at >= 1) out.set(b);
    else for (let k = 0; k < out.length; k++) out[k] = a[k] + (b[k] - a[k]) * at;
    (this.nrm.array as Float32Array).set(this.sk.nrm);
    this.pos.needsUpdate = true;
    this.nrm.needsUpdate = true;
  }
}
