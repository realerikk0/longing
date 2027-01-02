import * as THREE from 'three';
import { KNOBS, UP } from '../body/figure';
import { TOP, belowEdge, makeTop } from '../body/upperMesh';
import { ARM_A, FORE, JOINT, UPPER_ARM, ease } from '../body/upperShape';
import { Skinned, type UpperRig } from '../body/upperBody';
import { made } from '../body/prebuilt';
import { veilAt, type Veil } from '../body/hairStrands';
import { CUT_PARS, GLSL_NOISE, TILT_PARS, cutLast, lightsBegin, swap } from './shade';
import { DRAPE_PARS } from './drape';
import { SASH } from '../body/sash';

// The upper half of the dress: black velvet.
//
// Its mesh is the figure a little way out from the skin (body/upperMesh.ts), moved by the same
// bones. Where the cloth ends is worked out per pixel from where the pixel lies on the figure at
// rest (the ends of the sleeves, the hem inside the band at the hips) and from how far below the
// upper edge the mesh says it is.
//
// Velvet is all but black where it is looked at or lit square on, for the light goes down between
// the hairs of its pile and is lost there, and bright where it is seen along the cloth, for there
// the hairs stand side on and scatter it: three.js has that as "sheen". The pile does not lie one
// way all over: stroked and pressed, it gives the light back more here and less there (VELVET.nap).

const f = (v: number) => v.toFixed(5);
const v3 = (v: number[]) => `vec3(${f(v[0])}, ${f(v[1])}, ${f(v[2])})`;

/**
 * Velvet, for whatever is made of it (the skirt of the dress as well: skirtMaterial.ts). Its colour where it is
 * seen square on; the colour and the breadth of the sheen; how much the sheen differs from place to place by
 * how the pile lies, in patches `nap[0]` and `nap[1]` to the metre, and from tuft to tuft.
 */
export const VELVET = {
  color: '#060607', roughness: 1, sheen: 1, sheenRoughness: 0.36, sheenColor: [0.19, 0.19, 0.21] as const, env: 0.35,
  nap: [48, 190],
  /** how much the tufts of the pile differ, seen from near; and the breadth of cloth in a pixel (metres) up to which all of that shows, and from which none */
  pile: 0.7, tuft: [0.0003, 0.0015],
};
/** GLSL: how much of the sheen the pile gives back at a place p of the cloth (metres), about 1 */
export const VELVET_PARS = /* glsl */ `
float velvetNap(vec3 p) { return 0.71 + 0.38 * vnoise(p * ${f(VELVET.nap[0])}) + 0.20 * vnoise(p * ${f(VELVET.nap[1])} + 7.3); }
// The pile itself, seen from near: tuft by tuft it gives back more light or less, about 1. From where a pixel takes
// in many tufts (more than a millimetre and a half of cloth) there is none of it: they are one even tone then.
float velvetPile(vec3 p) {
  float near = 1.0 - smoothstep(${f(VELVET.tuft[0])}, ${f(VELVET.tuft[1])}, length(fwidth(p)));
  return near > 0.0 ? 1.0 + near * (${f(VELVET.pile)} * (vnoise(p * 4200.0) - 0.5) + ${f(0.6 * VELVET.pile)} * (vnoise(p * 1700.0 + 3.1) - 0.5)) : 1.0;
}
`;
export function velvetBase(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(VELVET.color),
    roughness: VELVET.roughness,
    metalness: 0,
    sheen: VELVET.sheen,
    sheenRoughness: VELVET.sheenRoughness,
    sheenColor: new THREE.Color(...VELVET.sheenColor),
    side: THREE.DoubleSide,
    envMapIntensity: VELVET.env,
  });
  m.shadowSide = THREE.DoubleSide;
  return m;
}

/** what a lamp still gives the cloth where its shadow map says it gives nothing */
const SHADOW_LEFT = 0.5;
/**
 * The fold in the armpit: while the arm hangs, the underside of the sleeve next to the pit lies folded against the
 * side of the chest and looks down into the fold. Where the middle of that place is on the figure at rest, and how
 * far from it the fold is deepest and at its end. (Read off a picture of the figure from behind.)
 */
const FOLD = { at: [0.170 * (1 + 0.7 * (KNOBS.shoulders - 1)), UP.axilla - 0.003, 0.008], far: [0.028, 0.055] };

/** the hair that hangs over the shoulders keeps the light from the upper edge, and from the cloth as far down from there, metres */
const UNDER_HAIR = 0.035;

const PARS = /* glsl */ `
// where the pixel lies at rest; on a band (the rounded upper edge, the end of a sleeve): how far from its edge, and how far round it; on the body: -1, and how far below the upper edge; how open it is to the room, and how much of all light the hair over it lets through
varying vec3 vRest;
varying vec2 vBand;
varying vec2 vOpen;
${GLSL_NOISE}${CUT_PARS}${TILT_PARS}${VELVET_PARS}${DRAPE_PARS}
float clothShade = 1.0;
float clothNap = 1.0;
// how deep in the fold of the armpit
float clothFold = 0.0;
void dressAt() {
  vec3 p = vec3(abs(vRest.x), vRest.yz);
  // (the rounded edge and the ends of the sleeves are bands of a mesh of their own; the body of the dress ends where they begin)
  bool band = vBand.x > -0.5, wrist = p.x > 0.26;
  float ta = dot(p - ${v3(JOINT.shoulder)}, ${v3(ARM_A)}), cuff = ${f(UPPER_ARM + FORE + TOP.cuff)} - ta, below = band ? 1.0 : vBand.y;
  float sewn = min(below - ${f(TOP.band)}, wrist ? cuff - ${f(TOP.cuffBand)} : 1.0);
  if (!band && (sewn < 0.0 || (p.y < ${f(TOP.hem)} && !wrist))) cutAway = true;
  float px = 0.5 * length(fwidth(vRest));
  clothNap = velvetNap(vRest);
  // The band turned over at the upper edge hangs a little over the cloth under it, and keeps the light from that for a finger's breadth.
  float under = band ? 0.0 : smoothstep(${f(TOP.fold - 0.0025)} - px, ${f(TOP.fold + 0.0005)} + px, below) * (1.0 - smoothstep(${f(TOP.fold + 0.001)}, ${f(TOP.fold + 0.011)} + 2.0 * px, below));
  // where the body of the dress comes down onto a band, and where a band dips under it
  float foot = band ? smoothstep(-0.0030, 0.0002, vBand.x - (wrist ? ${f(TOP.cuffBand)} : 0.0125)) : 1.0 - smoothstep(0.0, 0.0022, sewn);
  clothFold = 1.0 - smoothstep(${f(FOLD.far[0])}, ${f(FOLD.far[1])}, distance(p, ${v3(FOLD.at)}));
  float pile = velvetPile(vRest);
  clothShade = (1.0 - 0.5 * under) * (1.0 - 0.28 * foot) * mix(1.0, pile, 0.5);
  clothNap *= (1.0 - 0.7 * under) * (1.0 - 0.5 * foot) * pile;
}
`;

export function makeTopMaterial(): THREE.MeshPhysicalMaterial {
  const m = velvetBase();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = swap(sh.vertexShader, '#include <common>', '#include <common>\nattribute vec3 aRest;\nattribute vec2 aBand;\nattribute vec2 aOpen;\nvarying vec3 vRest;\nvarying vec2 vBand;\nvarying vec2 vOpen;');
    sh.vertexShader = swap(sh.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest; vBand = aBand; vOpen = aOpen;');
    sh.fragmentShader = cutLast(swap(sh.fragmentShader, '#include <common>', '#include <common>\n' + PARS));
    sh.fragmentShader = swap(sh.fragmentShader, '#include <color_fragment>', '#include <color_fragment>\ndressAt();\ndiffuseColor.rgb *= clothShade;');
    // (Into the fold of the armpit no lamp shines, and by its slope it would have next to nothing of the light of the room either:
    // it is lit as if it faced the eye more than it does, from where the fold is open, and that is the side it is seen from.)
    sh.fragmentShader = swap(sh.fragmentShader, '#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(mix(normal, normalize(vViewPosition), 0.7 * clothFold));
// below the sash the cloth is wrapped, in folds that run out of the bow (render/drape.ts)
if (vRest.y < ${f(SASH.y)} && vBand.x < -0.5) normal = drapeTurn(normal, drapeHigh(atan(vRest.x, vRest.z + 0.012), vRest.y) * (gl_FrontFacing ? 1.0 : -1.0));`);
    sh.fragmentShader = swap(sh.fragmentShader, '#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor *= clothNap;');
    // (Of a shadow on it half is left: what casts most of them is loose hair, a third of it gaps, which the shadow map knows as one closed mass.)
    sh.fragmentShader = swap(sh.fragmentShader, '#include <lights_fragment_begin>', lightsBegin({
      shadowed: (shadow) => `mix( ${f(SHADOW_LEFT)}, 1.0, ${shadow} )`,
    }));
    // What stands close over the cloth keeps the light of the room from it, and some of the lamps'.
    sh.fragmentShader = swap(sh.fragmentShader, '#include <aomap_fragment>', `#include <aomap_fragment>
// (Under the hair a fifth of the light of the room is left, and a tenth of the lamps'.)
float room = mix(0.2, 1.0, vOpen.y), lit = mix(0.1, 1.0, vOpen.y);
reflectedLight.indirectDiffuse *= vOpen.x * room;
reflectedLight.indirectSpecular *= vOpen.x * room;
reflectedLight.directDiffuse *= mix(0.6, 1.0, vOpen.x) * lit;
reflectedLight.directSpecular *= lit;
sheenSpecularDirect *= mix(0.6, 1.0, vOpen.x) * lit; sheenSpecularIndirect *= vOpen.x * room;`);
  };
  m.customProgramCacheKey = () => 'dress-v4';
  return m;
}

/** the upper half of the dress as it is drawn: its mesh, moved by the bones above the waist */
export class Top {
  readonly sk: Skinned;
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private nrm: THREE.BufferAttribute;
  private shownAt = -1;
  /** per vertex: how open it is to the room, and how much light the hair over it lets through */
  private light: THREE.BufferAttribute;

  constructor(rig: UpperRig) {
    const { net, open } = made('top', makeTop), sk = this.sk = new Skinned(net);
    sk.skin(rig, true);
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(sk.pos.slice(), 3).setUsage(THREE.DynamicDrawUsage);
    this.nrm = new THREE.BufferAttribute(sk.nrm.slice(), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nrm);
    g.setAttribute('aRest', new THREE.BufferAttribute(sk.rest, 3));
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
   * The hair hangs over the shoulders and the upper edge of the dress. Under it the edge stands in its
   * shade as the skin there does, where of the lamps' shadows only the key's is known. Further down the
   * hair lies on the cloth, and hides what it shades. `veil`: how much light the hair lets through (body/hairStrands.ts).
   */
  under(veil: Veil) {
    const { rest: p, restN: n } = this.sk;
    for (let v = 0, o = 0; v < this.sk.n; v++, o += 3) {
      const out = Math.max(0, belowEdge(p[o], p[o + 1], p[o + 2]) - TOP.band) / UNDER_HAIR;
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
