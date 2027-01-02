import * as THREE from 'three';
import { type RayPart, RayTree, WALK } from './rayTree';
import { NR, NU } from '../body/bodyMesh';
import { PANELS, ROOM, panelFrame } from './studio';

// What of the room each point of the skin, and of the floor around the feet, sees: found by
// sending rays from it.
//
// The shaders guess at it: the legs are capsules, the skirt a sheet that hangs from the waist,
// how open a fold is was worked out once for the body at rest, and the floor has the shadow map
// of the key light alone. Here the rays go out against the meshes as they are now (body, skirt,
// waistband): to random points of the softboxes, for the soft shadows they throw, and over the
// half of the sky a point faces, for how much of the room's light reaches it.
//
// The rays start from fixed points: the vertices of the skin, and a grid over the floor. What
// they find belongs to those points, not to the pixels of a picture: the camera may turn and it
// still holds, and on the skin it moves along with the skin. Each picture adds a few rays to the
// average of each point. While the figure moves, the average is kept to the last few pictures,
// so it follows; once everything is still, it is taken over all of them, and when there are
// enough no more rays are sent.

/** texels across the textures that hold one texel per vertex of the skin */
export const RAY_W = 256;
/** the patch of floor whose shadows are traced: from (x0, z0), `size` metres square, `n` texels across */
export const FLOOR = { x0: -1.0, z0: -2.6, size: 3.4, n: 340 };

/** rays of each kind a point has had when no more are sent */
const ENOUGH = 96;
/**
 * While things move, the average is over about this many rays of each kind: older ones fade.
 * Where the skin itself moves the light on it changes quickly, and it keeps fewer, down to
 * MOVING_FAST at FAST metres a picture. Fewer still, or fewer because the cloth alone swings,
 * and the grain of the few rays left outweighs the lag it saves (docs/optimization-plan.md, B2).
 */
const MOVING = 12;
const MOVING_FAST = 4;
const FAST = 0.003;
/** the floor stands still, but the shade of a foot must leave it when the foot does: while a leg goes FAST its points keep so many */
const FLOOR_FAST = 3;
/**
 * The grain of a dozen rays and fewer shows, as dark and light spots like scales on a leg that walks. So what
 * is drawn of the legs and of the floor then is a mean over each point and the eight next to it, some 7 mm
 * away on the skin (3 to 16) and 10 on the floor: wholly while a point's average is over no more rays than the first of
 * these, and not at all from the second on. (In what is drawn only: evened out in the averages themselves, the
 * light would run on from point to point with every picture.)
 */
const EVEN = [MOVING, 40];
/** how much of that mean is drawn, for so many rays */
const evened = (n: number) => Math.min(1, Math.max(0, (EVEN[1] - n) / (EVEN[1] - EVEN[0])));
/** and by how much of it that may change from one picture to the next: she who stirs again after a rest has all her rays still, and the mean must not come in at one stroke */
const EVEN_STEP = 1 / 14;
/** rays of each kind per point per picture once everything stands still */
const ROUNDS_STILL = 2;
/**
 * And it stands still when nothing has moved for so many pictures. (What swings its last changes only in
 * every few of them, and going over to and fro between the two ways to send rays shows as a flicker.)
 */
const QUIET = 10;
/**
 * What was found while things moved is out of date then. So for so many pictures the averages are kept to so
 * many rays, which leaves a thousandth of it. Fewer rays and it is gone sooner, but then each picture shows
 * mostly the few it has sent itself: with two of them it took five pictures, and all the shades glittered.
 */
const SETTLE = { rays: 18, pictures: 64 };
/**
 * While things move, so many pictures make one turn, in which each point has sent one ray of each kind:
 * a point of the skin to the sky, to the key, to the two strips and to the card, one after the other, a point
 * of the floor all it has at once, in one picture of the four.
 */
const SLICES = 4;
/** and those of the skin above the waist, two thirds of all points, wait this many times as long: what light it gets hardly changes */
const SLOWER = 4;
/**
 * There the average is over about this many rays while things move, and half as many where the
 * skin goes at FAST: the figure breathes for as long as she lives, so this is what one sees of
 * neck and face, and the grain of a dozen rays is a rash on them. Until a point has had so many
 * it waits no longer than those of the legs: some three seconds from the start.
 * (But the hands go in and out of the shade of the skirt: while they swing, or an arm opens, theirs
 * is over fewer, down to MOVING at FAST. With all of them a hand would carry the shade it hung in
 * about for half a minute.)
 */
const MOVING_CALM = 48;
/** a skirt that has been cut is shared out anew among the boxes of the tree when it has not been cut any further for so many pictures: see cut() */
const HEALED = 20;
/** by so many places it is told how far the hands go */
const HAND_PLACES = 16;
/** the panels a ray is sent to: the key, the two strips behind, the card at the front right */
const LIT = [PANELS.key, PANELS.rim, PANELS.rimLeft, PANELS.fill];
/** the softboxes as the light on the skin is reckoned: those, and the one overhead */
const BOXES = [...LIT, PANELS.top];
/** how far off the floor a point of the skin must be for the floor not to hide part of the room from it, metres */
const FLOOR_NEAR = 0.3;
/**
 * How much of each softbox throws the shadows, about its middle. All of it is what the room has,
 * but then the shadow of a leg is gone from the floor a hand's breadth behind the heel; with the
 * middle 60 % it reaches out across the floor, still soft (chosen by eye, docs/shots/tune-soft-grid.png).
 */
const SHADOW_SHARE = 0.6;
/** cloth this close to where a ray starts lets it through, metres: see blocked() */
const CLOTH_THRU = 0.015;

const TRACE = /* glsl */ `
const float uClothThru = ${CLOTH_THRU.toFixed(3)};
${WALK}
uniform sampler2D uPos;
uniform sampler2D uNrm;
uniform sampler2D uPrev0;
uniform sampler2D uPrev1;
uniform int uWidth;
uniform int uCount;
// 0: the skin, every kind of ray; 1: the floor, rays to the sky (no further than uSkyFar) and the key
uniform int uKind;
uniform float uSkyFar;
uniform int uRounds;
// While things move, uSlices pictures make one turn, and this is the uSlice-th of them. Of the floor
// every uSlices-th block of rows gets rays this time; every point of the skin gets some, but of one
// kind only, another in the next picture. (The card works on thousands of points at once, and a
// picture waits for the slowest of them: five rays one after the other from a quarter of the points
// take longer than one ray from each.)
uniform int uSlice;
uniform int uSlices;
// from the point uCalm on it is the skin above the waist, on which the light changes slowly: while things
// move its turn takes uSlower times as many pictures, and only every uSlower-th block of rows gets rays in
// one of them (uTick: pictures since its turn began); and it has an average and a place in the sequence of
// rays of its own
uniform int uCalm;
uniform int uTick;
uniform int uSlower;
uniform float uFirst;
uniform float uKeep;
uniform float uFirstCalm;
uniform float uKeepCalm;
// the points of the hands (from .x, up to .y), and what they keep: they are among those, but move
uniform ivec2 uHands;
uniform float uKeepHands;
// of the floor: how much of the mean over the points round about is drawn (EVEN)
uniform float uEven;
uniform vec3 uPanC[4];
uniform vec3 uPanX[4];
uniform vec3 uPanY[4];
// how much of each softbox the rays are sent to, about its middle (1: all of it)
uniform float uLightScale;
// for the light on the skin that the rays find: the lamps in the order three.js takes them (key,
// fill, rim, left rim), the way to each and its light; the softboxes of the room (key, rim, left
// rim, fill, top), the way to each and the light it gives a surface turned to it; the rest of the room
uniform vec3 uLampDir[4];
uniform vec3 uLampE[4];
uniform vec3 uPanD[5];
uniform vec3 uPanE[5];
uniform vec3 uRoomE;
layout(location = 0) out vec4 out0;
layout(location = 1) out vec4 out1;

uint hash(uint x) {
  x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16;
  return x;
}
// a random shift of the sequence, one for each point and each kind of ray
vec2 shift(uint s) {
  uint a = hash(s), b = hash(a ^ 0x9e3779b9u);
  return vec2(float(a >> 8), float(b >> 8)) / 16777216.0;
}
// The light that falls on vertex v of the skin, by what its rays found last time: the lamps and
// the softboxes it sees, and the room as far as its sky is open.
vec3 lightOn(float v) {
  ivec2 c = ivec2(int(v) % uWidth, int(v) / uWidth);
  vec4 a = texelFetch(uPrev0, c, 0);
  float fill = texelFetch(uPrev1, c, 0).r;
  vec3 n = texelFetch(uNrm, c, 0).xyz;
  vec4 lamps = vec4(a.g, fill, a.b, a.a), boxes = vec4(a.g, a.b, a.a, fill);
  vec3 e = uRoomE * a.r + uPanE[4] * max(dot(n, uPanD[4]), 0.0) * a.r;
  for (int i = 0; i < 4; i++) e += uLampE[i] * max(dot(n, uLampDir[i]), 0.0) * lamps[i] + uPanE[i] * max(dot(n, uPanD[i]), 0.0) * boxes[i];
  return e;
}
// 1 if a ray from p reaches the point u of panel k
float toPanel(vec3 p, vec3 n, int k, vec2 u) {
  // (skin turned well away from a light gets nothing from it, through the skin or not)
  if (dot(n, normalize(uPanC[k] - p)) < -0.4) return 0.0;
  vec3 q = uPanC[k] + (uPanX[k] * (2.0 * u.x - 1.0) + uPanY[k] * (2.0 * u.y - 1.0)) * uLightScale;
  vec3 d = q - p;
  float len = length(d);
  d /= len;
  // Light from a little behind the skin's own horizon still reaches it, through the skin beside
  // it (render/skinScatter.ts): that ray is bent out over the surface, or it would find the skin
  // itself in the way.
  d = normalize(d + n * max(0.0, 0.2 - dot(n, d)));
  if (d.y < 0.0 && -p.y / d.y < len) return 0.0;
  return blocked(p, d, len) ? 0.0 : 1.0;
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  int id = c.y * uWidth + c.x;
  vec4 was0 = texelFetch(uPrev0, c, 0), was1 = texelFetch(uPrev1, c, 0);
  if (id >= uCount) { out0 = vec4(1.0); out1 = vec4(1.0, 0.0, 0.0, 0.0); return; }
  // (by blocks of eight rows: the card works on neighbouring points together, and a point that waits
  // for its neighbours' rays saves nothing)
  bool calm = uKind == 0 && id >= uCalm;
  // (the floor needs but two numbers a point: what is drawn of it goes where the others are kept)
  if (uKind != 0) {
    vec2 mean = vec2(0.0);
    ivec2 last = ivec2(uWidth - 1);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) mean += float((2 - abs(x)) * (2 - abs(y))) / 16.0 * texelFetch(uPrev0, clamp(c + ivec2(x, y), ivec2(0), last), 0).rg;
    was1 = vec4(mix(was0.rg, mean, uEven), 0.0, 0.0);
  }
  int block = c.y / 8, wait = uKind != 0 ? uSlices : calm ? uSlower : 1;
  if (block % wait != (uKind != 0 ? uSlice : uTick % wait)) { out0 = was0; out1 = was1; return; }
  // which rays it sends: to the sky, to the key, to the two strips behind her, to the card in front.
  // The next block sends others, so that no picture has all the long ones.
  bvec4 sends = bvec4(true);
  if (uKind == 0 && uSlices > 1) sends = equal(ivec4((calm ? block / uSlower + uTick / uSlower : block + uSlice) % uSlices), ivec4(0, 1, 2, 3));
  // (the sequence is even only if none of its steps are left out)
  float first = calm ? uFirstCalm : uFirst, keep = !calm ? uKeep : id >= uHands.x && id < uHands.y ? uKeepHands : uKeepCalm;
  vec3 n = texelFetch(uNrm, c, 0).xyz;
  vec3 p = texelFetch(uPos, c, 0).xyz + n * 0.002;
  vec3 t = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), b = cross(n, t);
  uint s = uint(id) * 5u + uint(uKind) * 0x51ed27u;
  vec2 r0 = shift(s), r1 = shift(s + 1u), r2 = shift(s + 2u), r3 = shift(s + 3u), r4 = shift(s + 4u);
  vec4 got0 = vec4(0.0);
  float got1 = 0.0;
  vec3 back = vec3(0.0);
  for (int i = 0; i < uRounds; i++) {
    // the points of a sequence that fills the square evenly (Roberts' R2), shifted for each point
    vec2 u = fract(vec2(0.7548776662, 0.5698402910) * (first + float(i)) + 0.5);
    // the sky: a direction over the surface, as often as the light from it counts (by its cosine)
    vec2 v = fract(u + r0);
    float rr = sqrt(v.x), ph = 6.2831853 * v.y;
    vec3 d = t * (rr * cos(ph)) + b * (rr * sin(ph)) + n * sqrt(max(0.0, 1.0 - v.x));
    bool floor_ = d.y < 0.0 && -p.y / d.y < ${FLOOR_NEAR.toFixed(2)};
    if (!sends.x) {
    } else if (uKind == 0) {
      // On the skin the ray to the sky goes on to what it finds instead: if that is skin, the
      // light on it, which the skin gives back in part (render/skinMaterial.ts). (Not the
      // floor's or the cloth's: the floor of the studio gives back a few percent, and the cloth
      // is dark.)
      float far_ = floor_ ? -p.y / d.y : uSkyFar;
      uvec3 hit;
      vec3 at;
      if (nearest(p, d, far_, hit, at)) {
        // The first pass after a change of clothes has no light to borrow yet.
        vec3 who = vec3(vertexAt(hit.x).w, vertexAt(hit.y).w, vertexAt(hit.z).w);
        if (keep > 0.0 && min(who.x, min(who.y, who.z)) >= 0.0)
          back += at.x * lightOn(who.x) + at.y * lightOn(who.y) + at.z * lightOn(who.z);
      } else if (!floor_) got0.x += 1.0;
    } else got0.x += floor_ || blocked(p, d, uSkyFar) ? 0.0 : 1.0;
    if (sends.y) got0.y += toPanel(p, n, 0, fract(u + r1));
    if (uKind == 0) {
      if (sends.z) {
        got0.z += toPanel(p, n, 1, fract(u + r2));
        got0.w += toPanel(p, n, 2, fract(u + r3));
      }
      if (sends.w) got1 += toPanel(p, n, 3, fract(u + r4));
    }
  }
  float k = 1.0 / float(uRounds);
  if (uKind != 0) got0.zw = vec2(float(uRounds));
  // (what no ray was sent for stays as it was)
  out0 = mix(got0 * k, was0, mix(vec4(1.0), vec4(keep), vec4(sends.xyzz)));
  // (the light given back is a mean over rays sent as often as their cosine: the irradiance)
  out1 = uKind != 0 ? was1 : mix(vec4(got1, back) * k, was1, mix(vec4(1.0), vec4(keep), vec4(sends.wxxx)));
}
`;

/**
 * For the vertex stage of the skin: what the rays found at a vertex (`a`, `b`: uRt0 and uRt1), and how much of
 * it is a mean over the points round about while few rays are in (EVEN). On the legs only: there the vertices
 * are rings of NU + 1, the last over the first, ring under ring. (Between the crotch and the toes, that is:
 * uRtRings; above it they are no rings, and over the toes they go from one toe to the next.)
 */
export const RAY_VERTEX = /* glsl */ `
uniform sampler2D uRt0;
uniform sampler2D uRt1;
uniform float uRtEven;
uniform vec2 uRtRings;
void rayVertex(out vec4 a, out vec4 b) {
  ivec2 at = ivec2(gl_VertexID % ${RAY_W}, gl_VertexID / ${RAY_W});
  a = texelFetch(uRt0, at, 0);
  b = texelFetch(uRt1, at, 0);
  int ring = gl_VertexID / ${NU + 1}, i = gl_VertexID % ${NU + 1};
  float j = float(ring % ${NR});
  if (uRtEven <= 0.0 || ring >= ${2 * NR} || j <= uRtRings.x || j >= uRtRings.y) return;
  vec4 ma = vec4(0.0), mb = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    int k = (ring + y) * ${NU + 1} + (i + x + ${NU}) % ${NU};
    at = ivec2(k % ${RAY_W}, k / ${RAY_W});
    float w = float((2 - abs(x)) * (2 - abs(y))) / 16.0;
    ma += w * texelFetch(uRt0, at, 0);
    mb += w * texelFetch(uRt1, at, 0);
  }
  a = mix(a, ma, uRtEven);
  b = mix(b, mb, uRtEven);
}
`;

/** points that send rays, and the averages of what their rays found */
class Probe {
  /** rays of each kind in each point's average now; in that of each point where the light changes slowly; and in that of those on the hands */
  n = 0;
  calm = 0;
  hands = 0;
  /** how much of the mean over the points round about is drawn: see EVEN */
  even = 1;
  /**
   * What the rays found so far. For the skin (sky, key, rim, left rim) and (fill, light given back) per point;
   * for the floor (sky, key, -, -) and the same two as they are drawn
   */
  readonly found = { tex0: { value: null as THREE.Texture | null }, tex1: { value: null as THREE.Texture | null } };
  readonly pos: THREE.DataTexture;
  readonly nrm: THREE.DataTexture;
  private seq = 0;
  private seqCalm = 0;
  private flip = 0;
  private readonly targets: THREE.WebGLRenderTarget[];
  /** how many of the points are in use (the first so many): the others send no rays */
  live: number;

  constructor(readonly kind: number, readonly width: number, readonly count: number, type: THREE.TextureDataType, readonly skyFar: number) {
    const h = Math.ceil(count / width);
    this.targets = [0, 1].map(() => rayTarget(width, h, type));
    const data = () => {
      const tex = new THREE.DataTexture(new Float32Array(width * h * 4), width, h, THREE.RGBAFormat, THREE.FloatType);
      tex.minFilter = tex.magFilter = THREE.NearestFilter;
      return tex;
    };
    this.pos = data();
    this.nrm = data();
    this.live = count;
  }

  get pending() {
    return this.n < ENOUGH;
  }

  reset() {
    this.n = this.seq = this.calm = this.hands = this.seqCalm = 0;
    this.even = 1;
  }

  /** `slower`: how many times as long the points wait where the light changes slowly; `first`: the first picture of a turn of theirs */
  trace(renderer: THREE.WebGLRenderer, mat: THREE.ShaderMaterial, scene: THREE.Scene, cam: THREE.Camera, rounds: number, slice = 0, slices = 1, slower = 1, first = slice === 0) {
    const prev = this.targets[this.flip], next = this.targets[1 - this.flip];
    const u = mat.uniforms;
    u.uPos.value = this.pos;
    u.uNrm.value = this.nrm;
    u.uPrev0.value = prev.textures[0];
    u.uPrev1.value = prev.textures[1];
    u.uWidth.value = this.width;
    u.uCount.value = this.live;
    u.uKind.value = this.kind;
    u.uSkyFar.value = this.skyFar;
    u.uRounds.value = rounds;
    u.uSlice.value = slice;
    u.uSlices.value = slices;
    // Reserve the sample for all the slices at once. If the motion stops half way through,
    // the next whole pass must not repeat it on the rows that have already had it.
    if (slice === 0) this.seq = (this.seq + rounds) % 4096;
    if (first) this.seqCalm = (this.seqCalm + rounds) % 4096;
    u.uFirst.value = (this.seq + 4096 - rounds) % 4096;
    u.uFirstCalm.value = (this.seqCalm + 4096 - rounds) % 4096;
    u.uKeep.value = this.n / (this.n + rounds);
    u.uKeepCalm.value = this.calm / (this.calm + rounds);
    u.uKeepHands.value = this.hands / (this.hands + rounds);
    this.even += Math.min(EVEN_STEP, Math.max(-EVEN_STEP, evened(this.n) - this.even));
    u.uEven.value = this.even;
    u.uSlower.value = slower;
    renderer.setRenderTarget(next);
    renderer.render(scene, cam);
    this.flip = 1 - this.flip;
    this.n += rounds / slices;
    this.calm += rounds / (slices * slower);
    this.hands += rounds / (slices * slower);
    this.found.tex0.value = next.textures[0];
    this.found.tex1.value = next.textures[1];
  }
}

/** what an average over many rays is kept in (a half float cannot hold one over a hundred: the last ones would not move it) */
export const rayType = (renderer: THREE.WebGLRenderer) => (renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType);

/** what the rays found, a pixel for every point that sends some, in two pictures at once */
export function rayTarget(width: number, height: number, type: THREE.TextureDataType) {
  const t = new THREE.WebGLRenderTarget(width, height, {
    count: 2, type, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    depthBuffer: false, generateMipmaps: false,
  });
  for (const x of t.textures) x.colorSpace = THREE.NoColorSpace;
  return t;
}

/** what the skin and the floor read of the rays */
export const rayUniforms = () => ({
  uRt0: { value: null as THREE.Texture | null },
  uRt1: { value: null as THREE.Texture | null },
  uFloorRt: { value: null as THREE.Texture | null },
  uRtW: { value: 0 },
  uRtEven: { value: 0 },
  uRtRings: { value: new THREE.Vector2() },
  /** how dark the floor goes where the key's light does not reach it, and where the room's does not */
  uFloorKey: { value: 0.28 },
  uFloorSky: { value: 0.42 },
});

/** what sends the rays, and keeps what they find (`tree`: what they may run into) */
export function rayMaterial(tree: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  const panel = (f: (o: THREE.Object3D, p: (typeof LIT)[number]) => THREE.Vector3) => LIT.map((p) => f(panelFrame(p), p));
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...tree,
      uPos: { value: null },
      uNrm: { value: null },
      uPrev0: { value: null },
      uPrev1: { value: null },
      uWidth: { value: RAY_W },
      uCount: { value: 0 },
      uKind: { value: 0 },
      uSkyFar: { value: 2 },
      uRounds: { value: 1 },
      uSlice: { value: 0 },
      uSlices: { value: 1 },
      uCalm: { value: 1 << 30 },
      uTick: { value: 0 },
      uSlower: { value: 1 },
      uFirst: { value: 0 },
      uKeep: { value: 0 },
      uFirstCalm: { value: 0 },
      uKeepCalm: { value: 0 },
      uHands: { value: new THREE.Vector2() },
      uKeepHands: { value: 0 },
      uEven: { value: 0 },
      uPanC: { value: panel((o) => o.position.clone()) },
      uPanX: { value: panel((o, p) => new THREE.Vector3().setFromMatrixColumn(o.matrixWorld, 0).normalize().multiplyScalar(p.w / 2)) },
      uPanY: { value: panel((o, p) => new THREE.Vector3().setFromMatrixColumn(o.matrixWorld, 1).normalize().multiplyScalar(p.h / 2)) },
      uLightScale: { value: SHADOW_SHARE },
      uLampDir: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, 1, 0)) },
      uLampE: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
      // (a softbox of radiance L and size w by h at a distance d gives L w h / d² to a surface
      // turned to it; the walls give their radiance times pi, all round)
      uPanD: { value: BOXES.map((p) => new THREE.Vector3(...p.dir).normalize()) },
      uPanE: { value: BOXES.map((p) => new THREE.Vector3(...p.tint).multiplyScalar((p.power * p.w * p.h) / (p.dist * p.dist))) },
      uRoomE: { value: new THREE.Vector3(...ROOM.tint).multiplyScalar(Math.PI * ROOM.walls) },
    },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: TRACE,
    depthTest: false,
    depthWrite: false,
  });
}

/**
 * The rays. update() each picture, before anything is drawn: it finds out whether anything has
 * moved, and sends the next rays if the points want more.
 *
 * What the skin reads (render/skinMaterial.ts): uRt0 per vertex how much of the sky (r) and of
 * the key (g), the rim (b) and the left rim (a) it sees, uRt1 the fill card (r) and the light that
 * falls on the skin its sky rays run into (gba: the skin gives part of it back); uRtW how far to
 * trust them over the shaders' own guesses, and uRtEven how much of a mean over neighbouring points
 * to take (RAY_VERTEX). What the floor reads: uFloorRt, the sky (r) and the key (g) over the patch FLOOR.
 */
export class Rays {
  readonly uniforms = rayUniforms();
  /** off: the skin and the floor go back to the guesses, and no rays are sent */
  private enabled = true;
  get on() { return this.enabled; }
  set on(value: boolean) {
    if (value === this.enabled) return;
    this.enabled = value;
    this.resetHistory();
  }
  /** the lamps, in the order three.js takes them (the one with a shadow map first): for the light the skin gives back */
  lamps: THREE.DirectionalLight[] = [];
  /** milliseconds the last build of the tree took, and the last refit */
  readonly ms = { build: 0, refit: 0 };
  readonly skin: Probe;
  readonly floor: Probe;
  private readonly scene = new THREE.Scene();
  private readonly flat = new THREE.Camera();
  private readonly mat: THREE.ShaderMaterial;
  private readonly tree = new RayTree();
  /** the parts the tree was built for: how many vertices and triangles each */
  private shape = '';
  private worn = 0;
  private stale = true;
  /** pictures until the triangles of a skirt that was cut are shared out anew (HEALED: it was cut since the last one; 0: they are) */
  private torn = 0;
  /** the tree on the card is behind where the meshes are; the last picture fitted it */
  private lag = false;
  private refitted = false;
  /** consecutive pictures drawn while things moved */
  private tick = 0;
  /** how many times as long the points wait now where the light changes slowly, and the picture their turn began with */
  private slower = 1;
  private turn = 0;
  /** pictures in a row in which nothing has moved, and in how many more of them what was found before is let go of: see SETTLE */
  private quiet = QUIET;
  private settling = 0;
  /** samples since the last reset, independent of the shorter blend window during motion */
  private warmup = 0;
  /** some vertices on the hands, and where they were at the last picture */
  private handPlaces: number[] = [];
  private handWas = new Float32Array(0);

  constructor(
    renderer: THREE.WebGLRenderer,
    private readonly skinPos: Float32Array,
    private readonly skinNrm: Float32Array,
    private readonly parts: () => RayPart[],
  ) {
    const type = rayType(renderer);
    this.skin = new Probe(0, RAY_W, skinPos.length / 3, type, 0.8);
    // (on the floor, the figure as a whole hides little of the room: only what is near counts)
    this.floor = new Probe(1, FLOOR.n, FLOOR.n * FLOOR.n, type, 0.6);
    const P = this.floor.pos.image.data as Float32Array, N = this.floor.nrm.image.data as Float32Array;
    for (let j = 0; j < FLOOR.n; j++) {
      for (let i = 0; i < FLOOR.n; i++) {
        const o = (j * FLOOR.n + i) * 4;
        P[o] = FLOOR.x0 + ((i + 0.5) / FLOOR.n) * FLOOR.size;
        P[o + 1] = -0.0015;
        P[o + 2] = FLOOR.z0 + ((j + 0.5) / FLOOR.n) * FLOOR.size;
        N[o + 1] = 1;
      }
    }
    this.floor.pos.needsUpdate = this.floor.nrm.needsUpdate = true;

    this.mat = rayMaterial(this.tree.uniforms);
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const quad = new THREE.Mesh(tri, this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** how much of each softbox casts the shadows, about its middle: 1 all of it, less for crisper shadows */
  get lightScale(): number {
    return this.mat.uniforms.uLightScale.value;
  }
  set lightScale(v: number) {
    if (v === this.lightScale) return;
    this.mat.uniforms.uLightScale.value = v;
    this.resetHistory();
  }

  private resetHistory() {
    this.skin.reset();
    this.floor.reset();
    this.tick = this.settling = this.warmup = 0;
    this.quiet = QUIET;
    this.uniforms.uRtW.value = 0;
  }

  /** whether any point wants more rays */
  get pending() {
    return this.on && (this.stale || this.skin.pending || this.floor.pending);
  }

  /** how many of the skin's vertices are drawn now (the first so many): only they send rays */
  get skinLive(): number {
    return this.skin.live;
  }
  set skinLive(n: number) {
    if (n === this.skin.live) return;
    this.skin.live = n;
    // (those that come in have no rays yet, and the others see something else now: all start over)
    this.resetHistory();
    this.stale = true;
  }

  /** from this vertex of the skin on the light changes slowly: see SLOWER */
  set calmFrom(n: number) {
    this.mat.uniforms.uCalm.value = n;
  }

  /** the vertices of a leg are rings from the one after the first of these to the one before the second: see RAY_VERTEX */
  set rings([from, to]: [number, number]) {
    this.uniforms.uRtRings.value.set(from, to);
  }

  /** the hands are these vertices of the skin, from the first up to the second */
  set hands([from, to]: [number, number]) {
    this.mat.uniforms.uHands.value.set(from, to);
    // (some places on both of them tell how far they go)
    this.handPlaces = Array.from({ length: HAND_PLACES }, (_, i) => from + Math.floor(((i + 0.5) * (to - from)) / HAND_PLACES));
    this.handWas = new Float32Array(HAND_PLACES * 3);
    this.handsWent();
  }
  /** how far the hands went since the last picture: on any axis, up to FAST */
  private handsWent(): number {
    let far = 0;
    this.handPlaces.forEach((v, i) => { for (let k = 0; k < 3; k++) { const p = this.skinPos[v * 3 + k]; far = Math.max(far, Math.abs(p - this.handWas[i * 3 + k])); this.handWas[i * 3 + k] = p; } });
    return Math.min(FAST, far);
  }

  /** what the card held of the rays is lost: send them all anew */
  forget() {
    this.resetHistory();
    this.stale = true;
  }

  /**
   * The skirt has come apart at some of its threads. Its triangles are the same as before, only their corners
   * part: the tree still holds them all, and is fitted to them as after any other motion. (To share them out
   * anew takes three times as long as that, and while somebody tears at it, it is cut at nearly every picture.)
   * But the further the pieces are apart the more the boxes reach over one another, and the longer the rays
   * take: so they are shared out anew once, when the tearing is over. (Where there are more of them or fewer
   * than before, for the skirt was mended or a rag of it is gone, it is done at once.)
   */
  cut() {
    this.torn = HEALED;
  }

  /** the softboxes and the walls give another light (Studio.dress): what the skin has of them is reckoned with that from now on */
  relight() {
    const u = this.mat.uniforms;
    BOXES.forEach((p, i) => u.uPanE.value[i].set(...p.tint).multiplyScalar((p.power * p.w * p.h) / (p.dist * p.dist)));
    u.uRoomE.value.set(...ROOM.tint).multiplyScalar(Math.PI * ROOM.walls);
  }

  /** look whether anything moved, and send the next rays if they are wanted */
  update(renderer: THREE.WebGLRenderer) {
    if (!this.on) return;
    const u = this.mat.uniforms;
    this.lamps.forEach((l, i) => {
      if (i > 3) return;
      u.uLampDir.value[i].subVectors(l.position, l.target.position).normalize();
      u.uLampE.value[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity);
    });
    const parts = this.parts(), hands = this.handsWent();
    const shape = parts.map((p) => `${p.pos.length}:${p.count}`).join(' ');
    const other = this.stale || shape !== this.shape, cut = this.torn === HEALED, healed = this.torn > 0 && --this.torn === 0;
    let moved = true, travel = FAST;
    if (!other) [moved, travel] = this.follow(parts);
    // Clothes put on or taken off change the light all over: start afresh. A cut changes it
    // near the cut alone, and a skirt being torn is cut anew at every picture: going back to
    // the guesses each time would switch the light of the whole figure for as long as it
    // tears. It counts as a fast motion instead, and what was found before fades as it does then.
    if (cut) { moved = true; travel = FAST; }
    if (other || healed) {
      const changed = parts.length !== this.worn;
      this.build(parts, shape, this.stale || healed);
      this.syncSkin();
      this.refitted = true;
      this.lag = false;
      if (changed) {
        this.resetHistory();
        this.trace(renderer, ROUNDS_STILL);
        return;
      }
    } else {
      if (moved) this.lag = true;
      // While things move, the tree is fitted to them every other picture (the fit takes a millisecond
      // or two, and the averages lag behind by a few pictures anyway).
      if (this.lag && (!this.refitted || this.warmup === 0 || !moved)) this.catchUp();
      else this.refitted = false;
    }
    // (where all is begun anew at rest, nothing moved: it goes on as at rest)
    this.quiet = this.warmup === 0 ? QUIET : moved ? 0 : this.quiet + 1;
    if (this.quiet < QUIET && this.warmup > 0) {
      this.skin.n = Math.min(this.skin.n, MOVING / (1 + (MOVING / MOVING_FAST - 1) * travel / FAST));
      const most = MOVING_CALM / (1 + travel / FAST);
      this.skin.calm = Math.min(this.skin.calm, most);
      this.skin.hands = Math.min(this.skin.hands, MOVING_CALM / (1 + (MOVING_CALM / MOVING - 1) * hands / FAST));
      this.floor.n = Math.min(this.floor.n, MOVING / (1 + (MOVING / FLOOR_FAST - 1) * travel / FAST));
      this.settling = SETTLE.pictures;
      // (how long they wait changes only from one turn of theirs to the next)
      if (this.tick === 0 || this.tick - this.turn >= SLICES * this.slower) {
        this.turn = this.tick;
        this.slower = this.skin.calm < 0.9 * most ? 1 : SLOWER;
      }
      const at = this.tick - this.turn;
      this.mat.uniforms.uTick.value = at;
      this.trace(renderer, 1, this.tick++ % SLICES, SLICES, this.slower, at === 0);
    } else this.trace(renderer, ROUNDS_STILL);
  }

  /** send rays until every point has enough (nothing may move meanwhile) */
  settle(renderer: THREE.WebGLRenderer) {
    this.update(renderer);
    if (this.lag) this.catchUp();
    this.quiet = QUIET;
    while (this.pending) this.trace(renderer, ROUNDS_STILL);
  }

  /** fit the tree on the card to where the meshes are now */
  private catchUp() {
    this.refit();
    this.syncSkin();
    this.lag = false;
    this.refitted = true;
  }

  private trace(renderer: THREE.WebGLRenderer, rounds: number, slice = 0, slices = 1, slower = 1, first = slice === 0) {
    if (!this.pending) return;
    if (slices === 1) {
      this.tick = 0;
      if (this.settling > 0) {
        this.settling--;
        this.skin.n = Math.min(this.skin.n, SETTLE.rays);
        // (where it hardly changed there is little to forget: the grain of a few rays would show)
        this.skin.calm = Math.min(this.skin.calm, MOVING_CALM / 2);
        this.skin.hands = Math.min(this.skin.hands, SETTLE.rays);
        this.floor.n = Math.min(this.floor.n, SETTLE.rays);
      }
    }
    const was = renderer.getRenderTarget();
    for (const p of [this.skin, this.floor]) if (p.pending) p.trace(renderer, this.mat, this.scene, this.flat, rounds, slice, slices, slower, first);
    renderer.setRenderTarget(was);
    const u = this.uniforms;
    u.uRt0.value = this.skin.found.tex0.value;
    u.uRt1.value = this.skin.found.tex1.value;
    u.uRtEven.value = this.skin.even;
    // (with what its rays found up to the picture before: see TRACE)
    u.uFloorRt.value = this.floor.found.tex1.value;
    this.warmup = Math.min(8, this.warmup + rounds / slices);
    u.uRtW.value = Math.max(0, (this.warmup - 2) / 6);
  }

  /** `anew`: the triangles of what can be cut are shared out anew too, though there are as many as before */
  private build(parts: RayPart[], shape: string, anew: boolean) {
    const t0 = performance.now();
    // (where a rag of the skirt is gone, or it was mended, that has been done now: not a second time when the tearing is over)
    if (this.tree.build(parts, anew)) this.torn = 0;
    this.shape = shape;
    this.worn = parts.length;
    this.stale = false;
    this.ms.build = performance.now() - t0;
  }

  /** copy where the parts are now: whether any of them moved, and how far the skin did (the first
   * part; its largest displacement on any axis, up to FAST) */
  private follow(parts: RayPart[]): [boolean, number] {
    const pos = this.tree.pos;
    let o = 0, travel = 0, skin = 0;
    for (const p of parts) {
      const src = p.pos;
      for (let k = 0; k < src.length && travel < FAST; k++) {
        travel = Math.max(travel, Math.abs(pos[o + k] - src[k]));
      }
      if (travel > 1e-6) pos.set(src, o);
      if (o === 0) skin = Math.min(FAST, travel);
      o += src.length;
    }
    return [travel > 1e-6, skin];
  }

  /** fit the boxes of the tree to where the triangles are now, and hand both to the card */
  private refit() {
    const t0 = performance.now();
    this.tree.fit();
    this.ms.refit = performance.now() - t0;
  }

  /** where the vertices of the skin are, and which way they face, for the rays to start from */
  private syncSkin() {
    const P = this.skin.pos.image.data as Float32Array, N = this.skin.nrm.image.data as Float32Array;
    const p = this.skinPos, n = this.skinNrm;
    for (let v = 0, c = this.skin.live; v < c; v++) {
      P[v * 4] = p[v * 3]; P[v * 4 + 1] = p[v * 3 + 1]; P[v * 4 + 2] = p[v * 3 + 2];
      N[v * 4] = n[v * 3]; N[v * 4 + 1] = n[v * 3 + 1]; N[v * 4 + 2] = n[v * 3 + 2];
    }
    this.skin.pos.needsUpdate = true;
    this.skin.nrm.needsUpdate = true;
  }
}

/**
 * The floor's shadows from the rays, once they are in: the key softbox's, crisp where the feet
 * touch and soft far from them, and the dark the feet keep from the room around them. (A patch
 * of the ShadowMaterial of the floor; the shadow map is for until the rays are in.)
 */
export function rayFloor(material: THREE.ShadowMaterial, rays: Pick<Rays, 'uniforms'>) {
  material.onBeforeCompile = (sh) => {
    const { uFloorRt, uRtW, uFloorKey, uFloorSky } = rays.uniforms;
    Object.assign(sh.uniforms, { uFloorRt, uRtW, uFloorKey, uFloorSky });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFloorAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloorAt = (modelMatrix * vec4(transformed, 1.0)).xz;');
    const line = 'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );';
    if (!sh.fragmentShader.includes(line)) throw new Error('shader: three.js chunk changed: the shadow material');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uFloorRt;
uniform float uRtW;
uniform float uFloorKey;
uniform float uFloorSky;
varying vec2 vFloorAt;
// what the rays found here, between the four nearest points of the grid; nothing off the patch,
// and less and less toward its edge
vec2 floorRays() {
  vec2 g = (vFloorAt - vec2(${FLOOR.x0.toFixed(3)}, ${FLOOR.z0.toFixed(3)})) * ${(FLOOR.n / FLOOR.size).toFixed(4)} - 0.5;
  vec2 f = fract(g);
  ivec2 a = clamp(ivec2(floor(g)), ivec2(0), ivec2(${FLOOR.n - 1})), b = min(a + 1, ivec2(${FLOOR.n - 1}));
  vec2 v = mix(mix(texelFetch(uFloorRt, a, 0).rg, texelFetch(uFloorRt, ivec2(b.x, a.y), 0).rg, f.x),
    mix(texelFetch(uFloorRt, ivec2(a.x, b.y), 0).rg, texelFetch(uFloorRt, b, 0).rg, f.x), f.y);
  vec2 e = min(g, vec2(${FLOOR.n - 1}) - g) / ${(FLOOR.n * 0.1).toFixed(1)};
  return mix(vec2(1.0), v, clamp(min(e.x, e.y), 0.0, 1.0));
}`)
      .replace(line, `vec2 rt = floorRays();
	float rtDark = 1.0 - (1.0 - uFloorKey * (1.0 - rt.y)) * (1.0 - uFloorSky * (1.0 - rt.x));
	gl_FragColor = vec4( color, uRtW >= 1.0 ? rtDark : mix( opacity * ( 1.0 - getShadowMask() ), rtDark, uRtW ) );`);
  };
  material.customProgramCacheKey = () => 'ray-floor-v3';
  material.needsUpdate = true;
}
