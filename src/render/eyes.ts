import * as THREE from 'three';
import { FACE, HEAD, eyeBulge } from '../body/headShape';
import { UB, type UpperRig } from '../body/upperBody';
import { EYE_PARS } from './skinMaterial';
import { GLSL_NOISE } from './shade';
import { browHairs, faceHairMaterial, hairGeometry, lashHairs, sizePixels } from './faceHair';

// The eyes, with their lashes and the eyebrows.
//
// What shows of an eye between the lids is a smooth round set into the head (headShape.ts: not
// a ball that turns). The iris is drawn on it where the eye looks, with the bulge of the cornea
// over it; the lids' edges are those the skin is cut along (skinMaterial.ts), and shade it.
// The lashes are single hairs along the edges of the lids (faceHair.ts); those of the upper lid
// go down with it when the eye blinks.

const f5 = (v: number) => v.toFixed(5);
const S = HEAD.s;
/** how far the iris goes for the eye to look straight to the side: as if the eye turned about a point this far behind it */
const TURN = 0.0115 * S;
/** the furthest the eyes look to the side and up or down, radians */
const SIDE = 0.42, UPDOWN = 0.26;
/** how far the upper lid's edge turns about the middle of the eye from open to shut */
const LID_TURN = Math.asin(FACE.lidUp / FACE.lidRad[1]) + Math.asin(FACE.lidDown / FACE.lidRad[1]);

function eyeMaterial(uniforms: { uBlink: { value: number } }, gaze: { value: THREE.Vector2 }) {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.32, metalness: 0, ior: 1.376,
    // the film of tears over it
    clearcoat: 1, clearcoatRoughness: 0.085, envMapIntensity: 1,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { uGaze: gaze });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEye;\nuniform vec2 uGaze;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
// (and is rounder than the eye it stands on: what is mirrored in it is small and bright)
{
  vec2 q = (position.xy - uGaze) / ${f5(FACE.iris * S)};
  objectNormal = normalize(objectNormal + vec3(q * 0.6 * (1.0 - smoothstep(0.95, 1.35, length(q))), 0.0));
}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vEye = position;
// the cornea stands out over the iris
transformed += normalize(normal) * ${f5(0.0011 * S)} * (1.0 - smoothstep(0.0, ${f5(FACE.iris * 1.3 * S)}, length(position.xy - uGaze))) * step(0.0, position.z);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vEye;
uniform vec2 uGaze;
uniform float uBlink;
${GLSL_NOISE}
${EYE_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  if (vEye.z < 0.0) discard;
  vec2 q = (vEye.xy - uGaze) / ${f5(S)};
  float r = length(q), ri = r / ${f5(FACE.iris)}, phi = atan(q.y, q.x);
  // the white: not white, and redder toward the corners, where the small vessels are
  float side = smoothstep(0.004, 0.016, abs(vEye.x) / ${f5(S)});
  vec3 white = mix(vec3(0.47, 0.455, 0.44), vec3(0.42, 0.33, 0.31), 0.75 * side * side);
  white *= 1.0 - 0.10 * smoothstep(0.45, 0.75, vnoise(vec3(vEye.xy * 900.0, 2.0))) * side;
  // the iris: fibres that run out from the pupil, a paler ring around it, a dark rim
  float fib = vnoise(vec3(phi * 9.0, ri * 2.5, 1.0)) * 0.6 + vnoise(vec3(phi * 28.0, ri * 5.0, 5.0)) * 0.4;
  vec3 iris = mix(vec3(0.014, 0.0072, 0.0042), vec3(0.060, 0.030, 0.0150), fib);
  // (light that comes in from above lights the far, lower side of it)
  iris *= mix(0.7, 1.9, smoothstep(0.35, -0.75, q.y / ${f5(FACE.iris)}));
  iris *= mix(1.25, 0.8, smoothstep(0.3, 0.75, ri));
  iris *= 1.0 - 0.8 * smoothstep(0.80, 1.0, ri);
  iris = mix(iris, vec3(0.010), smoothstep(${f5(FACE.pupil + 0.0003)}, ${f5(FACE.pupil - 0.0002)}, r));
  vec3 c = mix(iris, white, smoothstep(${f5(FACE.iris - 0.0005)}, ${f5(FACE.iris + 0.0004)}, r));
  // the lids shade it: the upper one, with its lashes, further in than the lower
  float up, down;
  eyeLidsAt(vEye.xy, uBlink, up, down);
  float shade = mix(0.13, 1.0, smoothstep(${f5(-0.0004 * S)}, ${f5(0.0056 * S)}, up)) * mix(0.84, 1.0, smoothstep(0.0, ${f5(0.0020 * S)}, down));
  // (and toward the corners the ball turns away from the light, under the lids)
  shade *= mix(0.60, 1.0, smoothstep(${f5(0.0165 * S)}, ${f5(0.0060 * S)}, abs(vEye.x)));
  // the pink fold in the inner corner
  c = mix(c, vec3(0.80, 0.52, 0.50), smoothstep(${f5(-0.0108 * S)}, ${f5(-0.0136 * S)}, vEye.x));
  diffuseColor.rgb = c * shade;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
float eyeWhite = smoothstep(${f5(FACE.iris * S * 0.9)}, ${f5(FACE.iris * S * 1.15)}, length(vEye.xy - uGaze));
roughnessFactor = mix(0.12, 0.5, eyeWhite);`)
      // (the white is not as smooth as the cornea: what is mirrored in it is dimmer and wider)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
material.clearcoat *= mix(1.0, 0.12, eyeWhite);
material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.22, eyeWhite);`)
      // the lamps of the room, mirrored small and bright in the cornea
      .replace('#include <opaque_fragment>', `{
  float lidUp, lidDown;
  eyeLidsAt(vEye.xy, uBlink, lidUp, lidDown);
  vec3 back = reflect(-normalize(vViewPosition), normal);
  vec3 glint = vec3(0.0);
  #if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) glint += directionalLights[i].color * smoothstep(0.978, 0.992, dot(back, directionalLights[i].direction));
  #endif
  outgoingLight += glint * 0.5 * (1.0 - 0.93 * eyeWhite) * smoothstep(0.0, ${f5(0.0025 * S)}, lidUp);
}
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'eye-v4';
  return m;
}

export class Eyes {
  readonly group = new THREE.Group();
  /** how far the upper lids are down (0 open, 1 shut): the skin's material is given the same */
  readonly uniforms = { uBlink: { value: 0 } };
  /** the eye looks at what looks at it (off: straight ahead) */
  follow = true;
  private balls: THREE.Mesh[] = [];
  private lashes: THREE.Mesh[] = [];
  private lower: THREE.Mesh[] = [];
  private brows: THREE.Mesh;
  private gaze = [{ value: new THREE.Vector2() }, { value: new THREE.Vector2() }];
  /** where the eyes look: to the figure's left, and up, radians */
  private look = new THREE.Vector2();
  /** seconds until the next blink; seconds into the one under way (-1: none) */
  private wait = 2.5;
  private blink = -1;
  private bone = new THREE.Matrix4();
  private was = '';
  /** the eyes are still on their way to where they look, or in a blink */
  busy = false;

  constructor() {
    const rad = FACE.eyeRad, ball = new THREE.SphereGeometry(1, 48, 32);
    ball.scale(rad[0] * S, rad[1] * S, rad[2] * S);
    // (the flesh of the inner corner: headShape.ts)
    const bp = ball.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) if (bp.getZ(i) > 0) bp.setZ(i, bp.getZ(i) + eyeBulge(bp.getX(i) / S, bp.getY(i) / S) * S * Math.min(1, bp.getZ(i) / (0.004 * S)));
    ball.computeVertexNormals();
    const dark = faceHairMaterial(new THREE.Color(0.0065, 0.0048, 0.0042)), brown = faceHairMaterial(new THREE.Color(0.030, 0.0195, 0.0145));
    const up = hairGeometry(lashHairs(false)), down = hairGeometry(lashHairs(true));
    for (let s = 0; s < 2; s++) {
      const b = new THREE.Mesh(ball, eyeMaterial(this.uniforms, this.gaze[s]));
      const l = new THREE.Mesh(up, dark), w = new THREE.Mesh(down, brown);
      sizePixels(l); sizePixels(w);
      for (const m of [b, l, w]) { m.matrixAutoUpdate = false; m.frustumCulled = false; this.group.add(m); }
      this.balls.push(b); this.lashes.push(l); this.lower.push(w);
    }
    const brows = new THREE.Mesh(hairGeometry(browHairs()), brown);
    sizePixels(brows);
    brows.matrixAutoUpdate = false; brows.frustumCulled = false;
    this.group.add(brows);
    this.brows = brows;
  }

  /**
   * Put the eyes where the head is, look at `eye` (a place in the world), and blink now and
   * then while `lively`. Returns whether anything of them has changed since the last time.
   */
  update(rig: UpperRig, eye: THREE.Vector3, dt: number, lively: boolean): boolean {
    const R = rig.R, T = rig.T, b = UB.HEAD, r = b * 9, t = b * 3;
    this.bone.set(R[r], R[r + 1], R[r + 2], T[t], R[r + 3], R[r + 4], R[r + 5], T[t + 1], R[r + 6], R[r + 7], R[r + 8], T[t + 2], 0, 0, 0, 1);
    // blinking: quick down, slower up
    let shut = 0;
    if (lively) {
      if (this.blink < 0) { this.wait -= dt; if (this.wait <= 0) { this.blink = 0; this.wait = 1.8 + 4.5 * Math.random(); } }
      if (this.blink >= 0) {
        this.blink += dt;
        const DOWN = 0.07, UP = 0.16;
        shut = this.blink < DOWN ? this.blink / DOWN : Math.max(0, 1 - (this.blink - DOWN) / UP);
        shut = shut * shut * (3 - 2 * shut);
        if (this.blink >= DOWN + UP) this.blink = -1;
      }
    } else this.blink = -1;
    this.uniforms.uBlink.value = shut;
    // where to look: at the eye that looks, as far as the eyes turn; from behind, straight ahead
    const c = HEAD.at(FACE.eye);
    const dx = eye.x - T[t], dy = eye.y - T[t + 1], dz = eye.z - T[t + 2];
    const hx = R[r] * dx + R[r + 3] * dy + R[r + 6] * dz, hy = R[r + 1] * dx + R[r + 4] * dy + R[r + 7] * dz - c[1], hz = R[r + 2] * dx + R[r + 5] * dy + R[r + 8] * dz - c[2];
    let wantX = 0, wantY = 0;
    if (this.follow && hz > 0.05) {
      const front = Math.min(1, (hz - 0.05) / 0.3);
      wantX = Math.max(-SIDE, Math.min(SIDE, Math.atan2(hx, hz))) * front;
      wantY = Math.max(-UPDOWN, Math.min(UPDOWN, Math.atan2(hy, Math.hypot(hx, hz)))) * front;
    }
    const k = dt > 0 ? 1 - Math.exp(-dt / 0.09) : 1;
    this.look.x += (wantX - this.look.x) * k; this.look.y += (wantY - this.look.y) * k;
    if (Math.abs(wantX - this.look.x) < 1e-4) this.look.x = wantX;
    if (Math.abs(wantY - this.look.y) < 1e-4) this.look.y = wantY;
    const gx = Math.sin(this.look.x) * TURN, gy = Math.sin(this.look.y) * TURN;
    const m = new THREE.Matrix4(), lid = new THREE.Matrix4().makeRotationX(shut * LID_TURN);
    for (let s = 0; s < 2; s++) {
      const sg = s ? -1 : 1;
      // (the -X eye is the +X one seen in a mirror: what is to its left there is to its right here)
      this.gaze[s].value.set(gx * sg, gy);
      m.makeTranslation(c[0] * sg, c[1], c[2]).scale(new THREE.Vector3(sg, 1, 1));
      this.balls[s].matrix.multiplyMatrices(this.bone, m);
      this.balls[s].matrixWorldNeedsUpdate = true;
      this.lashes[s].matrix.multiplyMatrices(this.bone, m).multiply(lid);
      this.lashes[s].matrixWorldNeedsUpdate = true;
      this.lower[s].matrix.copy(this.balls[s].matrix);
      this.lower[s].matrixWorldNeedsUpdate = true;
    }
    this.brows.matrix.copy(this.bone);
    this.brows.matrixWorldNeedsUpdate = true;
    const now = `${shut.toFixed(3)} ${gx.toFixed(5)} ${gy.toFixed(5)} ${R[r].toFixed(6)} ${R[r + 1].toFixed(6)} ${R[r + 5].toFixed(6)} ${T[t].toFixed(5)} ${T[t + 1].toFixed(5)} ${T[t + 2].toFixed(5)}`;
    this.busy = this.blink >= 0 || this.look.x !== wantX || this.look.y !== wantY;
    const changed = now !== this.was;
    this.was = now;
    return changed;
  }
}
