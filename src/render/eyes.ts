import * as THREE from 'three';
import { FACE, HEAD, lidRims } from '../body/headShape';
import { UB, type Stand } from '../body/upperBody';
import { browHairs, faceHairMaterial, hairGeometry, lashHairs, sizePixels } from './faceHair';
import { fromAbove, isAbove, lidTurn } from './facePaint';
import { FACE_LIGHT } from './lamps';
import { GLSL_NOISE } from './shade';
import { PANELS, panelFrame } from './studio';

// The eyes, with their lashes and the eyebrows.
//
// What shows between the lids is the front of a ball 24 mm across, and in the corners, past the
// ball, the wet skin that runs from it to the lids. That surface lies still; what turns is what
// is drawn on it: the round of the iris and the cornea over it, where the eye looks. Light is
// bent where it enters the cornea, so the iris lies as deep in the eye as it does. The two lamps
// before the figure are mirrored in it, smaller and rounder than the softboxes they are.
//
// The lashes are single hairs along the edges of the lids (faceHair.ts); those of the upper lid
// go with it when the eye blinks or looks up or down (the lid itself: eyeSkin.ts).

const f4 = (v: number) => v.toFixed(4);
const S = HEAD.s;
/** where the head's middle is at rest: how far it is from there now is told to the skin (uHeadOff) */
const AT_REST = new THREE.Vector3(0, HEAD.y0, HEAD.z0);
/** the furthest the eyes look to the side and up or down, radians */
const SIDE = 0.42, UPDOWN = 0.26;
/**
 * How far the round of the iris is turned from the line of sight, outward and up (radians): an eye
 * does not look out through the middle of its pupil but from a little beside it. And who is nearer
 * than so many metres is looked at as if from there: eyes that turn in further look crossed.
 */
const ASIDE = { out: 0.018, up: 0.034 }, NEAR = 1.0;
/**
 * The pupil, millimetres: wide, as in a dim room, and as much wider as her iris is (what is seen of it through the
 * cornea is a ninth larger). Its middle lies a trace above that of the iris and toward the nose: a ring of the iris
 * is seen between it and the lid.
 */
const PUPIL = { r: 2.15, up: 0.22, in: 0.12 };
/**
 * The cornea: a round of this radius whose middle lies so far before that of the ball (millimetres), and the plane of the iris.
 * (It stands 1.2 mm out over the ball. Over an iris as wide as hers a round of 7.8 mm, as a cornea has, would stand out 2.1, and
 * lift the lids.)
 */
const CORNEA_R = 8.8;
const CORNEA = { r: CORNEA_R, at: Math.sqrt((FACE.eyeRad * 1000) ** 2 - (FACE.iris * 1000) ** 2) - Math.sqrt(CORNEA_R ** 2 - (FACE.iris * 1000) ** 2), iris: 9.28 };
/**
 * The colours an iris can have. `iris`: what it throws back between its ring and its rim; `inner`: what the
 * ring next to the pupil has of that, by colour, where it is warmest; `ring`: what the lighter ring further out has more; `rim`: how
 * much darker the ring at its rim is. (They are dim: an iris lies behind the cornea, under the lid.) `swatch`: as the settings show it.
 */
export const EYE_COLORS = [
  // (the first is the one she has when the page opens: a dark brown, as most eyes are, and hers by her hair and her face)
  { id: 'brown', name: '棕', swatch: '#5b3a22', iris: [0.0400, 0.0225, 0.0125], inner: [1.12, 0.74, 0.48], ring: [1.08, 0.90, 0.68], rim: 0.36 },
  { id: 'grey', name: '灰', swatch: '#8f9199', iris: [0.0738, 0.0732, 0.0853], inner: [1.0, 0.76, 0.62], ring: [1.0, 0.95, 0.88], rim: 0.27 },
  { id: 'blue', name: '蓝', swatch: '#6d8db8', iris: [0.0480, 0.0730, 0.1200], inner: [1.02, 0.80, 0.64], ring: [0.92, 1.0, 1.06], rim: 0.30 },
] as const;
export type EyeColor = (typeof EYE_COLORS)[number]['id'];

/** how much further off than it is a place counts, by how far that is (metres) */
const movedOff = (far: number) => Math.max(1, NEAR / Math.max(0.05, far));
/** how much of a look at a place there is (0..1) that lies so far before the eyes (metres): all of it from 35 cm on, none of it beside the head or behind it */
const looksAt = (ahead: number) => Math.min(1, Math.max(0, (ahead - 0.05) / 0.3));
/**
 * How far an eye (side 1: the +X one, -1: the other) turns to look at a place: to the figure's
 * left, and up, radians. The place in the head's frame as the world has it, from between the two
 * eyes, metres; what is beside the head or behind it is not looked at.
 */
export function turnTo(side: number, x: number, y: number, z: number): [number, number] {
  const off = movedOff(Math.hypot(x, y, z)), ahead = z * off, out = x * off - side * HEAD.at(FACE.eye)[0], front = looksAt(ahead);
  if (front === 0) return [0, 0];
  const most = (a: number, m: number) => Math.max(-m, Math.min(m, a)) * front;
  return [most(Math.atan2(out, ahead), SIDE), most(Math.atan2(y * off, Math.hypot(out, ahead)), UPDOWN)];
}
/** how far up the brows go (0..1) for who stands at such a place: the eyes have to look at them, and they well over her (facePaint.ts: BROW_LIFT) */
function browsFor(x: number, y: number, z: number): number {
  const far = Math.hypot(x, y, z);
  return isAbove(y / Math.max(1e-6, far)) * looksAt(z * movedOff(far));
}

/**
 * Of the way the eye turns up, or down, the upper lid goes so much with it. (In life it goes down as
 * far as the eye, and the lower lid a little way before it. Here the lower one stays, and the eye would be half shut.)
 */
const LID_GOES = { up: 0.8, down: 0.55 };
/**
 * Where the upper lid is when the eye looks so far up (radians; down: negative) and is shut so
 * far (0..1): 0 as it is when she looks straight ahead, 1 on the lower lid, less than 0 higher
 * up. It goes up and down with the eye, or who looks up would do so from under half shut lids,
 * and who looks down would stare.
 */
export function lidAt(up: number, shut: number): number {
  const goes = (-up * (up > 0 ? LID_GOES.up : LID_GOES.down)) / lidTurn(FACE.eye[0]);
  return goes + (1 - goes) * shut;
}

/** a place so far along a row of places (0..1; beyond its ends it runs on) */
function along(p: number[][]): (t: number) => number[] {
  const run = [0];
  for (let i = 1; i < p.length; i++) run.push(run[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]));
  const whole = run[run.length - 1];
  return (t) => {
    const w = t * whole;
    let i = 0;
    while (i < p.length - 2 && run[i + 1] < w) i++;
    const u = (w - run[i]) / (run[i + 1] - run[i] || 1);
    return [0, 1, 2].map((k) => p[i][k] + (p[i + 1][k] - p[i][k]) * u);
  };
}

/**
 * What shows of the +X eye between its lids and a little way behind them, about the middle of
 * the ball, in metres. Per point also how far it is from the edge the upper lid lies on it with,
 * from that of the lower one (behind them: negative), and from the inner corner and the outer (millimetres).
 */
export function eyeFront(): { pos: Float32Array; nrm: Float32Array; at: Float32Array; indices: number[] } {
  const rims = lidRims(), up = along(rims.up), low = along(rims.low), [cx, cy, cz] = FACE.eye, r = FACE.eyeRad;
  const U = 60, V = 30, n = (U + 1) * (V + 1), pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), at = new Float32Array(n * 4), indices: number[] = [];
  const ends = [0, 1].map((t) => [0, 1, 2].map((k) => (up(t)[k] + low(t)[k]) / 2));
  for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) {
    // (closer together toward the corners, and a little past them)
    const s = i / U, t = -0.05 + 1.10 * (0.5 - 0.5 * Math.cos(Math.PI * s) + (s - 0.5 + 0.5 * Math.cos(Math.PI * s)) * 0.55), v = -0.45 + (1.9 * j) / V, w = Math.min(1, Math.max(0, v));
    const a = low(t), b = up(t), p = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * v), out = Math.abs(v - w) * Math.max(0.002, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    // (beyond the lids' edges on up and down, at least so far that nothing shows past them)
    const dx = p[0] - cx, dy = p[1] - cy + Math.sign(v - w) * Math.max(0, 0.004 * Math.abs(v - w) / 0.45 - out), d = Math.hypot(dx, dy);
    const ball = d < r * 0.999 ? Math.sqrt(r * r - d * d) : r * Math.sqrt(1 - 0.999 ** 2) - (d - r * 0.999) * 3;
    // where the lids stand off the ball, in the corners, the surface runs up to them
    const lid = a[2] + (b[2] - a[2]) * w - cz - 1.2 * out - (t < 0 ? -t : t > 1 ? t - 1 : 0) * 0.02, short = Math.max(0, lid - ball);
    const o = (i * (V + 1) + j) * 3;
    pos[o] = dx * S; pos[o + 1] = dy * S; pos[o + 2] = (ball + (short * short) / (short + 0.0004)) * S;
  }
  const q = (i: number, j: number) => (Math.min(U, Math.max(0, i)) * (V + 1) + Math.min(V, Math.max(0, j))) * 3;
  for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) {
    const o = q(i, j), a = q(i - 1, j), b = q(i + 1, j), c = q(i, j - 1), d = q(i, j + 1);
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[d] - pos[c], vy = pos[d + 1] - pos[c + 1], vz = pos[d + 2] - pos[c + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    nrm[o] = nx / l; nrm[o + 1] = ny / l; nrm[o + 2] = nz / l;
    const v = -0.45 + (1.9 * j) / V, x = pos[o] / S + cx, y = pos[o + 1] / S + cy, z = pos[o + 2] / S + cz;
    // (Along the surface: where the rim stands off the ball the way out to it does not count, neither in how far it is, nor in
    // which piece of it is the nearest, nor in which side of it this is. Else what is told would jump, and with it the shade on
    // the white. Past the ends of the rim, behind the corners of the eye, it has no sides: there `behind` says it.)
    const near = (row: number[][], up: number, behind: boolean) => {
      let best = 9, side = 1;
      for (let k = 0; k + 1 < row.length; k++) {
        const g = row[k], h = row[k + 1], [ax, ay, az] = [g[0] - x, g[1] - y, g[2] - z], [lx, ly, lz] = [h[0] - g[0], h[1] - g[1], h[2] - g[2]];
        const s = Math.min(1, Math.max(0, -(ax * lx + ay * ly + az * lz) / (lx * lx + ly * ly + lz * lz || 1))), wx = ax + lx * s, wy = ay + ly * s, wz = az + lz * s;
        const far = wx * wx + wy * wy + wz * wz - (wx * nrm[o] + wy * nrm[o + 1] + wz * nrm[o + 2]) ** 2;
        if (far >= best) continue;
        best = far;
        if ((k === 0 && s === 0) || (k + 2 === row.length && s === 1)) side = behind ? -1 : 1;
        else side = up * ((ly * wz - lz * wy) * nrm[o] + (lz * wx - lx * wz) * nrm[o + 1] + (lx * wy - ly * wx) * nrm[o + 2]) < 0 ? -1 : 1;
      }
      return side * Math.sqrt(Math.max(0, best)) * 1000;
    };
    const k = (o / 3) * 4;
    at[k] = near(rims.up, 1, v > 1); at[k + 1] = near(rims.low, -1, v < 0);
    at[k + 2] = Math.hypot(x - ends[0][0], y - ends[0][1], z - ends[0][2]) * 1000; at[k + 3] = Math.hypot(x - ends[1][0], y - ends[1][1], z - ends[1][2]) * 1000;
    if (i < U && j < V) { const e = o / 3, f = e + V + 1; indices.push(e, f, f + 1, e, f + 1, e + 1); }
  }
  return { pos, nrm, at, indices };
}

/**
 * What the eye mirrors of the two lamps. The fill, where it stands: a faint round light. The key not where it stands
 * but half as far to the side and up, before her, as a window does that she looks toward (metres, the room's frame;
 * so wide and so high): a pale square with a cross of bars over the pupil, toward the side the light of the face
 * comes from, the same in both eyes. `give`: how much of the lamp's light it has; `tint`: of what colour.
 */
const SEEN = {
  key: { at: [-0.62, 2.18, 3.08], w: 1.75, h: 1.45, give: 1.10, tint: [0.82, 0.95, 1.15] },
  fill: { wide: 0.85, high: 0.85, give: 0.20 },
};
const SOFT = (() => {
  const axes = (o: THREE.Object3D, w: number, h: number) => ({
    at: o.position.clone(),
    x: new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion).divideScalar(w / 2),
    y: new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion).divideScalar(h / 2),
  });
  const window_ = new THREE.Object3D();
  window_.position.fromArray(SEEN.key.at);
  window_.lookAt(0, 1.55, 0);
  const k = PANELS.key, f = PANELS.fill;
  return {
    key: { ...axes(window_, SEEN.key.w, SEEN.key.h), glow: k.tint.map((v, i) => v * SEEN.key.tint[i] * k.power * 2.4 * SEEN.key.give) },
    fill: { ...axes(panelFrame(f), f.w * SEEN.fill.wide, f.h * SEEN.fill.high), glow: f.tint.map((v) => v * f.power * 2.4 * SEEN.fill.give) },
  };
})();
const vec = (v: number[] | THREE.Vector3) => `vec3(${(Array.isArray(v) ? v : v.toArray()).map(f4).join(', ')})`;
const onto = ({ at, x, y }: { at: THREE.Vector3; x: THREE.Vector3; y: THREE.Vector3 }) => `vec3 n = ${vec(new THREE.Vector3().crossVectors(x, y).normalize())}, w = ${vec(at)} - o;
    float k = dot(w, n) / dot(d, n);
    vec3 q = d * k - w;
    vec2 u = vec2(dot(q, ${vec(x)}), dot(q, ${vec(y)}));`;
const ROOM_SEEN = /* glsl */ `
// what the eye mirrors from a place in a direction: the dim room and the two lamps before the figure
vec3 roomSeen(vec3 o, vec3 d) {
  vec3 c = mix(vec3(0.020), vec3(0.055, 0.060, 0.066), smoothstep(-0.3, 0.4, d.y));
  {
    ${onto(SOFT.key)}
    // (its rim and its bars are never finer than what a point of the picture covers, or they would glitter from afar)
    float fine = min(max(fwidth(u.x), fwidth(u.y)), 0.4), soft = max(0.09, 1.5 * fine);
    float pane = (1.0 - smoothstep(1.0 - soft, 1.0 + soft, abs(u.x))) * (1.0 - smoothstep(1.0 - soft, 1.0 + soft, abs(u.y)));
    float bar = 1.0 - smoothstep(0.035, 0.035 + max(0.035, fine), min(abs(u.x + 0.08), abs(u.y - 0.14)));
    c += ${vec(SOFT.key.glow)} * step(0.0, k) * pane * (1.0 - 0.62 * bar * min(0.07 / max(fine, 1e-4), 1.0));
  }
  {
    ${onto(SOFT.fill)}
    c += ${vec(SOFT.fill.glow)} * step(0.0, k) * (1.0 - smoothstep(0.05, 1.50, length(u)));
  }
  return c;
}`;

/** what the eye's shader is told of the colour of the iris: that, what its ring next to the pupil has of it, and what the lighter ring further out has more with, last, how dark its rim is */
type IrisUniforms = { uIris: { value: THREE.Vector3 }; uIrisInner: { value: THREE.Vector3 }; uIrisRing: { value: THREE.Vector4 } };
function irisOf(id: EyeColor, u: IrisUniforms = { uIris: { value: new THREE.Vector3() }, uIrisInner: { value: new THREE.Vector3() }, uIrisRing: { value: new THREE.Vector4() } }): IrisUniforms {
  const c = EYE_COLORS.find((e) => e.id === id) ?? EYE_COLORS[0];
  u.uIris.value.fromArray(c.iris);
  u.uIrisInner.value.fromArray(c.inner);
  u.uIrisRing.value.set(c.ring[0], c.ring[1], c.ring[2], c.rim);
  return u;
}
interface EyeUniforms extends Partial<IrisUniforms> {
  uBlink: { value: number };
  /** from the world to the frame of this eye (the head's; for the -X eye seen in a mirror) */
  uEyeIn: { value: THREE.Matrix3 };
  /** from that to the eye's own frame: z the way it looks */
  uGaze: { value: THREE.Matrix3 };
}
export function eyeMaterial(uniforms: EyeUniforms) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 1, metalness: 0, specularIntensity: 0, envMapIntensity: 1 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, irisOf(EYE_COLORS[0].id), uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aLids;
varying vec3 vEye, vEyeN, vSeen;
varying vec4 vLids;
uniform float uBlink;
uniform mat3 uGaze;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vEyeN = normal;
vLids = aLids;
{
  // the cornea stands out over the iris: out from the ball onto its own round
  vec3 q = uGaze * position * ${f4(1000 / S)};
  float l = length(q), s = length(q.xy) / l;
  if (q.z > 0.0 && s < ${f4(FACE.iris / FACE.eyeRad)}) {
    float r = ${f4(CORNEA.at)} * q.z / l + sqrt(max(${f4(CORNEA.r ** 2)} - ${f4(CORNEA.at ** 2)} * s * s, 0.0));
    // (a lid that comes down over it presses it a little flatter)
    transformed *= 1.0 + max(r / l - 1.0, 0.0) * (1.0 - 0.3 * smoothstep(0.0, 0.3, uBlink));
  }
}
vEye = transformed;
vSeen = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    const swap = (from: string, to: string) => {
      if (!sh.fragmentShader.includes(from)) throw new Error('eye: three.js shader changed: ' + from);
      sh.fragmentShader = sh.fragmentShader.replace(from, to);
    };
    swap('#include <common>', `#include <common>
varying vec3 vEye, vEyeN, vSeen;
varying vec4 vLids;
uniform float uBlink;
uniform mat3 uEyeIn, uGaze;
uniform vec3 uIris, uIrisInner;
uniform vec4 uIrisRing;
${GLSL_NOISE}
${ROOM_SEEN}
// the way the light that comes out of the eye sees its surface; the way what is mirrored in it does; how much of the iris is here, of the edge of the cornea, and of the line of tears
vec3 eyeSoftN, eyeFilmN;
float eyeIris = 0.0, eyeEdge = 0.0, eyeWet = 0.0;`);
    swap('#include <color_fragment>', `#include <color_fragment>
{
  // the eye's own frame, in millimetres
  // (Toward the corners the surface runs up from the ball to the lids. It is lit a little as if the ball went
  // on there: where the two meet it bends within half a millimetre, and that would be seen as a line.)
  vec3 q = uGaze * vEye * ${f4(1000 / S)}, n = normalize(mix(normalize(uGaze * vEyeN), normalize(q), 0.25)), to = uEyeIn * normalize(cameraPosition - vSeen), v = uGaze * to;
  float r = length(q.xy);
  vec3 cn = normalize(q - vec3(0.0, 0.0, ${f4(CORNEA.at)}));
  float cornea = q.z > 0.0 ? (1.0 - smoothstep(${f4(FACE.iris * 1000 - 0.9)}, ${f4(FACE.iris * 1000 + 0.9)}, r)) : 0.0;
  vec3 film = normalize(mix(n, cn, cornea));
  eyeEdge = 4.0 * cornea * (1.0 - cornea);
  // the light that is seen went in through the cornea and was bent there
  vec3 in_ = refract(-v, film, ${f4(1 / 1.336)});
  vec2 i = q.xy + in_.xy * ((${f4(CORNEA.iris)} - q.z) / min(in_.z, -0.05));
  float rho = length(i) / ${f4(FACE.iris * 1000)};

  // the lids as they are now: the upper one comes down over the eye; how far it is to the inner corner and the outer
  float open = max(vLids.x, 0.0) + max(vLids.y, 0.0), up = vLids.x - uBlink * open, low = vLids.y, inner = vLids.z, outer = vLids.w;

  // The white is not white: greyish, and pink toward the corners, where the small vessels are.
  float pink = max((1.0 - smoothstep(3.0, 9.0, inner)), (1.0 - smoothstep(1.0, 7.5, outer)));
  vec3 white = mix(vec3(0.383, 0.350, 0.358), vec3(0.300, 0.198, 0.194), pink) * mix(1.0, 1.15, smoothstep(9.0, 17.0, inner));
  // (Seen from the side its flank is turned to who looks, and has the light of the room, which the lamps
  // before her do not give it. The key lamp stands to one side: from there half as much makes it as light.)
  float flank = 1.0 - smoothstep(0.20, 0.80, v.z), keyed = smoothstep(0.0, 0.6, ${FACE_LIGHT[0] < 0 ? '-' : ''}normalize(cameraPosition - vSeen).x);
  white *= 1.0 + mix(vec3(1.40, 1.68, 1.76), vec3(0.75, 0.90, 0.95), keyed) * flank;
  white *= 1.0 + 0.10 * (vnoise(vec3(vEye.xy * 900.0, 2.0)) - 0.5) * vec3(0.4, 1.0, 1.0);
  // (close round the iris it is a little darker)
  white *= 1.0 - 0.12 * (1.0 - smoothstep(${f4(FACE.iris * 1000 + 0.2)}, ${f4(FACE.iris * 1000 + 1.8)}, r));

  // The iris: of fine fibres that run out from the pupil, warmer in a ring next to the pupil a good
  // millimetre broad, and that more on one side than on the other; a little lighter in one further out; with
  // a dark ring a millimetre broad at its rim, and darker toward the pupil, which is large and not quite black.
  float rim = smoothstep(0.78, 0.96, rho), fromPupil = length(i - vec2(${f4(-PUPIL.in)}, ${f4(PUPIL.up)}));
  vec2 way = i / max(length(i), 1e-3);
  float fib = vnoise(vec3(way * 8.0, rho * 2.2)) + 0.7 * vnoise(vec3(way * 19.0 + 7.0, rho * 3.0)) + 0.6 * vnoise(vec3(way * 47.0 + 3.0, rho * 4.0)) - 1.15;
  float ring = exp(-pow2((rho - 0.60 - 0.05 * fib) / 0.12)), warm = exp(-pow2((rho - 0.43 - 0.04 * fib) / 0.13)) * min(0.62 + 0.55 * vnoise(vec3(way * 1.7 + 11.0, 3.0)), 1.0);
  // (and lighter and darker in patches a millimetre across, most in its outer half)
  float patch_ = (vnoise(vec3(i * 0.95, 4.0)) - 0.5) * smoothstep(0.30, 0.55, rho);
  vec3 iris = uIris * (1.0 + 0.16 * fib + 0.34 * patch_) * (1.0 + 0.08 * ring * uIrisRing.rgb) * mix(vec3(1.0), uIrisInner, warm);
  iris *= (1.0 - uIrisRing.w * rim) * mix(0.78, 1.0, smoothstep(${f4(PUPIL.r + 0.05)}, ${f4(PUPIL.r + 1.25)}, fromPupil));
  iris = mix(vec3(0.022, 0.022, 0.028), iris, smoothstep(${f4(PUPIL.r - 0.35)}, ${f4(PUPIL.r + 0.35)}, fromPupil));
  // (Its rim is a line a third of a millimetre soft. Seen from the side it goes over into the white more slowly, or that
  // would be a hard upright edge.)
  eyeIris = (1.0 - smoothstep(${f4(FACE.iris * 1000 - 0.34)} - 0.9 * flank, ${f4(FACE.iris * 1000 + 0.28)} + 0.5 * flank, r)) * step(0.0, q.z);
  vec3 c = mix(white, iris, eyeIris);

  // the flesh of the inner corner: small, pink, moist
  float flesh = (1.0 - smoothstep(2.6, 4.2, inner + 0.6 * (vnoise(vec3(vEye.xy * 1500.0, 5.0)) - 0.5)));
  c = mix(c, vec3(0.350, 0.182, 0.164), flesh);

  // The lids shade it. The upper one with its lashes keeps the light from it a long way down,
  // further outward, where they are longer: only close over the lower lid is the white as light as
  // it is. The iris lies behind the round of the cornea, which gathers light, and is shaded less.
  float side = smoothstep(9.0, 21.0, inner), reach = clamp((up + 0.5) / mix(3.0, 4.8, side), 0.0, 1.0);
  float shade = mix(mix(0.55, 0.22, smoothstep(4.0, 13.0, inner)) + 0.16 * (1.0 - smoothstep(3.0, 9.0, outer)), 1.0, reach * reach * (3.0 - 2.0 * reach));
  // (where the ball turns away from who looks, it turns in behind the lids: light up to its very edge it would look like a disc)
  shade *= mix(0.45, 1.0, smoothstep(0.0, 0.62, dot(n, v)));
  // (On the iris it is dark for two millimetres under the lid, and below them only a veil that grows toward
  // the outer side: a ring of the iris has to be seen over the pupil, or the eye looks sleepy.)
  shade = mix(shade, mix(0.30, 1.0, smoothstep(-0.2, 2.0, up)) * (1.0 - 0.30 * side * (1.0 - smoothstep(0.0, mix(6.0, 12.0, side), up))), eyeIris);
  shade *= mix(0.92, 1.0, smoothstep(0.0, 6.0, outer));
  // (Who looks from beside it sees the lid and its lashes stand out over the ball like the peak of a cap:
  // under them it is dark for some 4 mm, the iris most of all, and below that the white is light.)
  shade *= mix(1.0, mix(mix(0.25, 0.18, eyeIris), mix(1.0, 0.40, eyeIris), smoothstep(0.3, 4.0, up)), flank);
  // (And who looks down on it sees them stand before its upper half. There the shade lies further down on it, so
  // that iris and white go dark toward the lid, and are not cut off by it.)
  shade *= mix(1.0, mix(0.60, 1.0, smoothstep(0.5, 5.0, up)), ${fromAbove('to.y')});
  // (toward the lower lid the white is rosy from what this throws back, and in the shade of its rim)
  diffuseColor.rgb = c * shade * mix(mix(vec3(0.74, 0.61, 0.59), vec3(0.72), eyeIris), vec3(1.0), smoothstep(-0.3, mix(2.0, 1.3, eyeIris), low));

  // the light that lands in the iris has come through the cornea from the other side: its far side is the bright one
  vec3 deep = normalize(vec3(-0.30 * i / ${f4(FACE.iris * 1000)}, 1.0));
  // (the white lets light through and turns to shade slowly; so does the soft edge of the iris, that is mostly white)
  vec3 soft_ = normalize(mix(mix(n, v, 0.35), deep, smoothstep(0.6, 1.0, eyeIris)));
  // where the lower lid meets the eye the tears stand in a fine line that catches a little light
  eyeWet = exp(-pow2((low - 0.25) / 0.28)) * smoothstep(2.0, 6.0, outer) * smoothstep(0.5, 2.5, inner);
  mat3 back = transpose(uGaze * uEyeIn);
  eyeSoftN = back * soft_; eyeFilmN = back * film;
}`);
    swap('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize((viewMatrix * vec4(eyeSoftN, 0.0)).xyz);`);
    swap('#include <opaque_fragment>', `{
  // the film of tears over it all mirrors the room
  vec3 V = normalize(cameraPosition - vSeen), N = normalize(eyeFilmN), R = reflect(-V, N);
  float f0 = 0.0245, f = f0 + (1.0 - f0) * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  float under = smoothstep(0.3, 2.2, vLids.x - uBlink * (max(vLids.x, 0.0) + max(vLids.y, 0.0)));
  // (What lies over the white is broken up by its unevenness. At the edge of the cornea the surface
  // turns so fast that all the lamps would stand in it as one thin light line.)
  outgoingLight += roomSeen(vSeen, R) * min(f, 0.35) * under * mix(0.10, 1.0, eyeIris) * (1.0 - 0.9 * eyeEdge) + vec3(0.075, 0.066, 0.066) * eyeWet;
}
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'eye-v21';
  return m;
}

export class Eyes {
  readonly group = new THREE.Group();
  /** where the upper lids are (lidAt), how the head is turned, and how much of the way up the brows are (facePaint.ts: BROW_LIFT): the skin's material is given the same */
  readonly uniforms = { uBlink: { value: 0 }, uHeadTurn: { value: new THREE.Matrix3() }, uHeadOff: { value: new THREE.Vector3() }, uBrows: { value: 0 } };
  /** the eye looks at what looks at it (off: straight ahead) */
  follow = true;
  /** the colour of the irises (EYE_COLORS): both eyes are drawn with these */
  private tint = irisOf(EYE_COLORS[0].id);
  private balls: THREE.Mesh[] = [];
  private lashes: THREE.Mesh[] = [];
  private brows: THREE.Mesh;
  private turned: { uEyeIn: { value: THREE.Matrix3 }; uGaze: { value: THREE.Matrix3 } }[] = [];
  /** where each eye looks: to the figure's left, and up, radians */
  private look = [new THREE.Vector2(), new THREE.Vector2()];
  /** seconds until the next blink; seconds into the one under way (-1: none) */
  private wait = 2.5;
  private blink = -1;
  private bone = new THREE.Matrix4();
  private was = '';
  /** the eyes are still on their way to where they look, or in a blink */
  busy = false;

  constructor() {
    const e = eyeFront(), front = new THREE.BufferGeometry();
    front.setAttribute('position', new THREE.BufferAttribute(e.pos, 3));
    front.setAttribute('normal', new THREE.BufferAttribute(e.nrm, 3));
    front.setAttribute('aLids', new THREE.BufferAttribute(e.at, 4));
    front.setIndex(e.indices);
    const { uBlink, uBrows } = this.uniforms, hairs = (dark: number[], light: number[], of: { own?: THREE.Color; uBrows?: { value: number } } = {}) => faceHairMaterial(new THREE.Color(...dark), new THREE.Color(...light), uBlink, of);
    const dark = hairs([0.06, 0.06, 0.06], [0.45, 0.45, 0.45], { own: new THREE.Color(0.090, 0.050, 0.040) }), fair = hairs([0.200, 0.150, 0.140], [0.560, 0.500, 0.485]);
    const up = hairGeometry(lashHairs(false)), down = hairGeometry(lashHairs(true));
    for (let s = 0; s < 2; s++) {
      const u = { uEyeIn: { value: new THREE.Matrix3() }, uGaze: { value: new THREE.Matrix3() } };
      const b = new THREE.Mesh(front, eyeMaterial({ uBlink: this.uniforms.uBlink, ...this.tint, ...u }));
      const l = new THREE.Mesh(up, dark), w = new THREE.Mesh(down, fair);
      sizePixels(l); sizePixels(w);
      for (const m of [b, l, w]) { m.matrixAutoUpdate = false; m.frustumCulled = false; this.group.add(m); }
      this.balls.push(b); this.lashes.push(l, w); this.turned.push(u);
    }
    const brows = new THREE.Mesh(hairGeometry(browHairs()), hairs([0.165, 0.150, 0.150], [0.600, 0.575, 0.575], { uBrows }));
    sizePixels(brows);
    brows.matrixAutoUpdate = false; brows.frustumCulled = false;
    this.group.add(brows);
    this.brows = brows;
  }

  /** give the irises one of the colours of EYE_COLORS */
  setColor(id: EyeColor) { irisOf(id, this.tint); }

  /**
   * Put the eyes where the head is, look at `eye` (a place in the world), and blink now and
   * then while `lively`. Returns whether anything of them has changed since the last time.
   */
  update(rig: Stand, eye: THREE.Vector3, dt: number, lively: boolean): boolean {
    const R = rig.R, T = rig.T, b = UB.HEAD, r = b * 9, t = b * 3;
    this.bone.set(R[r], R[r + 1], R[r + 2], T[t], R[r + 3], R[r + 4], R[r + 5], T[t + 1], R[r + 6], R[r + 7], R[r + 8], T[t + 2], 0, 0, 0, 1);
    this.uniforms.uHeadTurn.value.setFromMatrix4(this.bone);
    // (how far the head is from where it stands at rest: in her shoes that much higher)
    this.uniforms.uHeadOff.value.set(0, HEAD.y0, HEAD.z0).applyMatrix4(this.bone).sub(AT_REST);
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
    // where to look: at the eye that looks, as far as the eyes turn; from behind, straight ahead
    const c = HEAD.at(FACE.eye), k = dt > 0 ? 1 - Math.exp(-dt / 0.09) : 1;
    const dx = eye.x - T[t], dy = eye.y - T[t + 1], dz = eye.z - T[t + 2];
    const hx = R[r] * dx + R[r + 3] * dy + R[r + 6] * dz, hy = R[r + 1] * dx + R[r + 4] * dy + R[r + 7] * dz - c[1], hz = R[r + 2] * dx + R[r + 5] * dy + R[r + 8] * dz - c[2];
    const m = new THREE.Matrix4(), turn = new THREE.Matrix4(), euler = new THREE.Euler();
    let still = true, at = '';
    for (let s = 0; s < 2; s++) {
      const sg = s ? -1 : 1, look = this.look[s];
      const to = this.follow ? turnTo(sg, hx, hy, hz) : [0, 0], wantX = to[0] + ASIDE.out * sg, wantY = to[1] + ASIDE.up;
      look.x += (wantX - look.x) * k; look.y += (wantY - look.y) * k;
      if (Math.abs(wantX - look.x) < 1e-4) look.x = wantX;
      if (Math.abs(wantY - look.y) < 1e-4) look.y = wantY;
      if (look.x !== wantX || look.y !== wantY) still = false;
      at += `${look.x.toFixed(4)} ${look.y.toFixed(4)} `;
      // (the -X eye is the +X one seen in a mirror: what is to its left there is to its right here)
      turn.makeRotationFromEuler(euler.set(-look.y, look.x * sg, 0, 'YXZ'));
      this.turned[s].uGaze.value.setFromMatrix4(turn).transpose();
      this.turned[s].uEyeIn.value.set(R[r] * sg, R[r + 3] * sg, R[r + 6] * sg, R[r + 1], R[r + 4], R[r + 7], R[r + 2], R[r + 5], R[r + 8]);
      m.makeTranslation(c[0] * sg, c[1], c[2]).scale(new THREE.Vector3(sg, 1, 1));
      for (const o of [this.balls[s], this.lashes[s * 2], this.lashes[s * 2 + 1]]) { o.matrix.multiplyMatrices(this.bone, m); o.matrixWorldNeedsUpdate = true; }
      // Who looks from one side of her sees the lashes of the far eye before the fine hair of the far temple, and those of the near eye behind
      // what hangs by the near one: these are drawn before all that is soft in the hair, those after it (headHair.ts). From before her neither meets any.
      for (const o of [this.lashes[s * 2], this.lashes[s * 2 + 1]]) o.renderOrder = hx * sg < 0 ? 7 : 0;
    }
    this.uniforms.uBlink.value = lidAt((this.look[0].y + this.look[1].y) / 2 - ASIDE.up, shut);
    // the brows go up with the eyes when these look up at somebody
    const brows = this.uniforms.uBrows, high = this.follow ? browsFor(hx, hy, hz) : 0;
    brows.value += (high - brows.value) * k;
    if (Math.abs(high - brows.value) < 1e-3) brows.value = high; else still = false;
    this.brows.matrix.copy(this.bone);
    this.brows.matrixWorldNeedsUpdate = true;
    const now = `${shut.toFixed(3)} ${brows.value.toFixed(3)} ${at}${R[r].toFixed(6)} ${R[r + 1].toFixed(6)} ${R[r + 5].toFixed(6)} ${T[t].toFixed(5)} ${T[t + 1].toFixed(5)} ${T[t + 2].toFixed(5)}`;
    this.busy = this.blink >= 0 || !still;
    const changed = now !== this.was;
    this.was = now;
    return changed;
  }
}
