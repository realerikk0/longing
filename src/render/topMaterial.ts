import * as THREE from 'three';
import { TOP } from '../body/upperMesh';
import { ARM_A, ARM_F, ARM_P, FORE, JOINT, UPPER_ARM } from '../body/upperShape';
import { Skinned, type UpperRig } from '../body/upperBody';
import { made } from '../body/prebuilt';
import { makeTop } from '../body/upperMesh';

// The knitted top: a fine knit in broad, soft ribs that run up the trunk and along the sleeves,
// with a closer ribbing at the neck and the cuffs.
//
// Its mesh is the figure a little way out from the skin (body/upperMesh.ts), moved by the same
// bones. Everything of the knit is worked out per pixel from where the pixel lies on the figure
// at rest: where the cloth ends (the neckline, the cuffs, the hem), which way its wales run (up
// the trunk, along the sleeves, square to the edge in the ribbing), and the stitches themselves.

const f = (v: number) => v.toFixed(5);
const v3 = (v: number[]) => `vec3(${f(v[0])}, ${f(v[1])}, ${f(v[2])})`;

/** a wale and a course of the plain knit, metres */
const WALE = 0.0015, COURSE = 0.0011;
/** wales round the trunk and round a sleeve: whole numbers, so the knit closes on itself */
const R_TRUNK = 0.125, R_SLEEVE = 0.04, R_NECK = 0.09;
const round = (r: number, w: number) => Math.round((2 * Math.PI * r) / w);
/** a rib of the body of the top */
const RIB = 0.0056;
const N_TRUNK = round(R_TRUNK, WALE), N_SLEEVE = round(R_SLEEVE, WALE), N_NECK = 2 * Math.round(round(R_NECK, WALE) / 2);

const PARS = /* glsl */ `
varying vec3 vRest;
varying float vArm;
varying float vOpen;
float topNeck(vec3 p) {
  return (length((p - ${v3(TOP.neck.c)}) / ${v3(TOP.neck.r)}) - 1.0) * 0.08;
}
// the bump of a height that is known at this pixel (as a bump map does it)
vec3 knitBump(vec3 pos, vec3 n, float h, float face) {
  vec3 sx = dFdx(pos), sy = dFdy(pos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
float knitShade = 1.0, knitH = 0.0, knitRough = 0.0;
void knitAt() {
  vec3 p = vec3(abs(vRest.x), vRest.yz);
  float neck = topNeck(p);
  vec3 q = p - ${v3(JOINT.shoulder)};
  float ta = dot(q, ${v3(ARM_A)});
  float cuff = ${f(UPPER_ARM + FORE + TOP.cuff)} - ta;
  bool sleeve = vArm > 0.5;
  if (neck < 0.0 || cuff < 0.0 || p.y > ${f(TOP.neckTop)} || (p.y < ${f(TOP.hem)} && p.x < 0.26)) discard;

  // wales (.x) and courses (.y) counted from somewhere: up the trunk, or along the sleeve
  vec2 st;
  if (sleeve) {
    vec3 r = q - ta * ${v3(ARM_A)};
    st = vec2(atan(dot(r, ${v3(ARM_F)}), dot(r, ${v3(ARM_P)})) * ${f(N_SLEEVE / (2 * Math.PI))}, ta * ${f(1 / COURSE)});
  } else {
    st = vec2(atan(p.x, p.z + 0.01) * ${f(N_TRUNK / (2 * Math.PI))}, p.y * ${f(1 / COURSE)});
  }
  // the ribbing: at the cuff it goes on along the sleeve, at the neck it stands square to the edge
  float ribCuff = sleeve ? 1.0 - smoothstep(${f(TOP.cuffBand - 0.0008)}, ${f(TOP.cuffBand + 0.0008)}, cuff) : 0.0;
  float ribNeck = 1.0 - smoothstep(${f(TOP.band - 0.0006)}, ${f(TOP.band + 0.0006)}, neck);
  vec2 sn = vec2(atan(p.x, p.z - ${f(TOP.neck.c[2])}) * ${f(N_NECK / (2 * Math.PI))}, neck * ${f(1 / COURSE)});
  float rib = max(ribCuff, ribNeck);
  vec2 sr = ribNeck > ribCuff ? sn : st;

  // how well a pixel tells the stitches apart
  vec2 w = max(fwidth(st), fwidth(sr) * step(0.001, rib));
  float fine = 1.0 - smoothstep(0.12, 0.3, max(w.x, w.y));
  float fineRib = 1.0 - smoothstep(0.25, 0.55, fwidth(sr.x));

  // plain knit: every wale a column of stitches, each a V
  float a = fract(st.x) - 0.5;
  float col = sqrt(max(1.0 - 4.0 * a * a, 0.0));
  float vee = 0.5 + 0.5 * cos(6.2831853 * (st.y + 1.1 * abs(a)));
  float plain = col * (0.62 + 0.38 * vee);
  // ribbing: one wale up, one down
  float ridge = 0.5 + 0.5 * cos(3.14159265 * sr.x);
  ridge = ridge * ridge * (3.0 - 2.0 * ridge);
  float ar = fract(sr.x) - 0.5;
  float ribbed = ridge * (0.8 + 0.2 * sqrt(max(1.0 - 4.0 * ar * ar, 0.0)) * (0.6 + 0.4 * cos(6.2831853 * (sr.y + 1.1 * abs(ar)))));

  // a seam where the sleeve is set in, and where the ribbing is joined on
  float metre = length(fwidth(vRest)) / max(fwidth(vArm), 1e-6);
  float px = length(fwidth(vRest));
  float seam = (1.0 - smoothstep(0.0005 + px * 0.5, 0.0022 + px, abs(vArm - 0.5) * metre)) * 0.55;
  float join = (1.0 - smoothstep(0.0, 0.0012, abs(neck - ${f(TOP.band)}))) + (sleeve ? 1.0 - smoothstep(0.0, 0.0012, abs(cuff - ${f(TOP.cuffBand)})) : 0.0);

  // the ribs of the top itself: four or five wales up, a narrow furrow between (they bend round
  // the figure and draw together at the waist, and so show how it is shaped)
  float rx = sleeve ? st.x * ${f(round(R_SLEEVE, RIB) / N_SLEEVE)} : st.x * ${f(round(R_TRUNK, RIB) / N_TRUNK)};
  float fr = abs(fract(rx) - 0.5) * 2.0, rw = fwidth(rx);
  float broad = 1.0 - smoothstep(0.20, 0.46, rw);
  float furrow = smoothstep(0.42 - rw, 1.0, fr);
  furrow *= furrow;

  float hp = ${f(0.00016)} * plain * fine - ${f(0.00060)} * furrow * broad, hr = ${f(0.0009)} * ribbed * fineRib + 0.0004;
  knitH = mix(hp, hr, rib) - 0.0004 * max(seam, min(join, 1.0));
  // (between the stitches less light comes back; where they are too small to see, the mean of that)
  float sp = mix(0.92, 0.80 + 0.20 * plain, fine) * mix(0.96, 1.0 - 0.17 * furrow, broad), sb = mix(0.86, 0.68 + 0.32 * ridge, fineRib);
  knitShade = mix(sp, sb, rib) * (1.0 - 0.20 * max(seam, min(join, 1.0)));
}
`;

const swap = (src: string, what: string, by: string) => {
  if (!src.includes(what)) throw new Error('top material: nothing to swap for ' + what);
  return src.replace(what, by);
};

export function makeTopMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#cdc6bb'),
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
    sh.vertexShader = swap(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec3 aRest;\nattribute float aArm;\nattribute float aOpen;\nvarying vec3 vRest;\nvarying float vArm;\nvarying float vOpen;');
    sh.vertexShader = swap(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest; vArm = aArm; vOpen = aOpen;');
    sh.fragmentShader = swap(sh.fragmentShader, '#include <common>', '#include <common>\n' + PARS);
    sh.fragmentShader = swap(sh.fragmentShader, '#include <color_fragment>', '#include <color_fragment>\nknitAt();\ndiffuseColor.rgb *= knitShade;');
    sh.fragmentShader = swap(sh.fragmentShader, '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = knitBump(-vViewPosition, normal, knitH, faceDirection);');
    // what stands close over the cloth keeps the light of the room from it, and some of the lamps'
    sh.fragmentShader = swap(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
reflectedLight.indirectDiffuse *= vOpen;
reflectedLight.indirectSpecular *= vOpen;
reflectedLight.directDiffuse *= mix(0.6, 1.0, vOpen);`);
  };
  m.customProgramCacheKey = () => 'top-v4';
  return m;
}

/** the top as it is drawn: its mesh, moved by the bones above the waist */
export class Top {
  readonly sk: Skinned;
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private nrm: THREE.BufferAttribute;
  private shownAt = -1;

  constructor(rig: UpperRig) {
    const { net, open } = made('top', makeTop), sk = this.sk = new Skinned(net);
    sk.skin(rig, true);
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(sk.pos.slice(), 3).setUsage(THREE.DynamicDrawUsage);
    this.nrm = new THREE.BufferAttribute(sk.nrm.slice(), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nrm);
    g.setAttribute('aRest', new THREE.BufferAttribute(sk.rest, 3));
    g.setAttribute('aArm', new THREE.BufferAttribute(sk.arm, 1));
    g.setAttribute('aOpen', new THREE.BufferAttribute(open, 1));
    g.setIndex(new THREE.BufferAttribute(sk.indices, 1));
    this.mesh = new THREE.Mesh(g, makeTopMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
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
