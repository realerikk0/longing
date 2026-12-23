import * as THREE from 'three';
import { HAIR, LOCK_POINTS, hairFree, hairNet, hairOnHead, makeHair, type Locks, type Veil } from '../body/hairStrands';
import { made } from '../body/prebuilt';
import { UP } from '../body/figure';
import { HEAD } from '../body/headShape';
import { UB, type Stand } from '../body/upperBody';
import { FACE_LIGHT } from './lamps';

// The hair of the head as it is drawn: single hairs, some forty-two thousand of them.
//
// The locks they belong to are worked out once (body/hairStrands.ts) and lie on the card as a few
// small pictures. A hair is a ribbon a hair wide that always turns its breadth to the camera; its
// place beside the line of its lock, its own length and its waver are worked out where its
// vertices are drawn, so moving the hair costs nothing here: it goes with the head, below the
// shoulders with the chest, and what hangs free swings a little behind the head's movements. It
// does not swing as one: there are four swings, from slow and wide to quick and short, each bundle
// of locks goes by one of them or by something between two, and its ends come after its middle.
//
// Hair is lit along itself: a round, shiny thread gives back light in a cone about its own
// direction. So the highlights lie across the hair, one white from its surface and a second,
// wider one of its own colour that has been inside. How much of each lamp gets to a place
// through the rest of the hair is known beforehand, and so is how much of the room it sees: the
// ceiling lies mirrored in the hair wherever it turns from lying to hanging.
//
// Hair and not satin it is by light and shade of every size. The round of the head is light where it
// is turned to a lamp and dark on the other side; on it lie strands of a few locks each, that catch
// the light in one place and not in the next; and one hair differs a little from the other. On black
// hair, looked at with a millimetre to the pixel, lightness strays by 1 to 1.5 within a millimetre or
// two (from hair to hair), and by 2 to 4 within 5 to 20 mm (from strand to strand): much of the first
// and little of the second is wire, little of the first is satin. The picture's tone curve
// (renderer.ts) squares what is dark: at the lightness of this hair (L 10) a hundredth more light is
// a sixth of a step of lightness, and from the darkest place on the head (L 5) to the middle of the
// sheen (L 20) there is no more than 2.3 times as much of it.
//
// Black hair is nearly all mirror: what little colour it has shows in its depth. What the scene
// has to hold for it to look so is worked out backward from the picture's tones: a tenth more red
// and blue than green, or it turns brown. Brown it is where light comes through it, over the skin
// and at its ends, and in its lights: the lighter a strand, the browner.
//
// No hair of the mass is drawn thinner than 0.6 of a pixel; seen from further off, fewer of them
// are drawn instead. The last fifth of each, the thin locks and the single hairs that stand off
// the rest are drawn softly over the picture, as faint as they are thin: otherwise they would be
// wires.

/** how thick a hair is drawn, metres (a real one is 0.08 mm; there are three times as many of those) */
const WIDTH = 0.00025;
/** no thinner than so much of a pixel; the last part of a hair, from here on, is drawn softly */
const LEAST = 0.6, TIP = 0.8;
/** where the mass hangs there are fewer hairs to a place than on the head: each is drawn so much wider there, or the cloth would show through in specks */
const FILLS = 0.55;
/** points along a hair: one of the outside and its soft end, one of those underneath and its end, one of the short ones in front and its end, one of a thin lock, long or short, and one that stands alone, long or short. (The straight lines from one of 25 to the next stray from the curve by 0.33 mm on the mean on the head and by 0.65 mm below it, one in a hundred by 1.5 mm) */
const POINTS = { over: 25, tip: 7, under: 17, end: 4, front: 19, point: 6, thin: 36, veil: 22, loose: 22, down: 15 };
/** a thin lock shorter than this is one of the bangs, metres; and a single hair shorter than this one of the hairline, or one that stands up by the parting, if it has its root where it begins (at the temples there are short ones that come out of the bangs: begun at once in full, a bundle of those is a black wedge on the thin hair behind it) */
const SHORT = 0.33, DOWN = 0.08;
/** single hairs through which less light comes than this are small locks as dark as the mass, that fill up under it and between it */
const DARK = 0.15;
/** a longer single hair does not grow where it begins, it leaves the mass there: it comes out over so much of its length, metres, or it would stand on the skin as if cut off */
const COMES = 0.02;
/** what lies on the chest swings only so much of the way sideways: it would go into it */
const ON_CHEST = 0.35;
/** the four swings: how often in a second, how soon each dies away, how much of the head's movement it takes up, and of the air's */
const SWINGS = [{ hz: 0.85, damp: 0.20, takes: 1.25, air: 1.3 }, { hz: 1.05, damp: 0.22, takes: 1.05, air: 1 }, { hz: 1.30, damp: 0.24, takes: 0.85, air: 0.8 }, { hz: 1.65, damp: 0.27, takes: 0.65, air: 0.7 }];
/** the ends are so long behind the middle, seconds */
const LATE = 0.10;
/** no harder than this does the head pull at the hair, m/s^2 */
const PUSH = 6;
/** what lies on the head stirs too where it hangs loose, most the single hairs, so far from its root: of the swing of the ends, and metres from the root */
const STIRS = { single: 0.35, bangs: 0.20, from: 0.02, to: 0.18 };
/** the middle of the head, from which its hair is lit as one round: how high, and how far forward, metres in the world at rest */
const MIDDLE = { y: UP.chin + 0.12, z: 0.0035 };
/** the boxes in which the way of the hair and the light on it are evened: how large, metres, how many across, up and forward, and from which corner on (three more to the sides, before, behind and above than the hair fills, nearly one below) */
export const BOX = 0.015, BOXES = [32, 53, 26], CORNER = [-0.24, UP.chin - 0.500, -0.207];
/**
 * So many locks stand one under another in the pictures of them, and the next as many beside
 * those. (One under another all of them are some 5100 rows: Chrome on Android gives no picture more
 * than 4096, whatever the card could do, and WebGL 2 itself promises 2048.)
 */
const ROWS = 2048;
/** which side of her is turned away from the light before the face: 1 her left, -1 her right */
const AWAY = FACE_LIGHT[0] < 0 ? 1 : -1;
const f = (v: number) => v.toFixed(5), v3 = (v: number[]) => `vec3(${v.map(f).join(', ')})`;

/**
 * Two small pictures in the round of all the hair: which way it runs at a place, and how much of
 * each lamp gets there, both evened over some 4 cm. The locks of a head lie some 0.15 one from
 * another in their run, and a lamp that grazes the head reaches one of them and not the next (by
 * the grid of 8 mm it is worked out from: 0.7 of it on the mean, and 0.3 more or less from lock to
 * lock). Lit by its own run and its own share, each lock is a stripe from the crown to the ear;
 * lit for the greater part by these, they take the light as one round. What lies outside counts
 * most: that is what is seen. It takes some 10 ms.
 */
function evened(L: Locks): { way: Uint8Array; reach: Uint8Array } {
  const [nx, ny, nz] = BOXES, n = nx * ny * nz;
  // (x, y, z of the way and how much was counted; the four lamps)
  let sum = new Float32Array(n * 8);
  const cell = (v: number, c: number) => Math.max(0, Math.min(BOXES[c] - 1, Math.floor((v - CORNER[c]) / BOX)));
  // (every other point of a lock will do: they lie closer than the boxes are wide)
  for (let l = 0; l < L.n; l++) for (let k = 1; k < LOCK_POINTS - 1; k += 2) {
    const o = (l * LOCK_POINTS + k) * 4, at = (cell(L.pos[o], 0) + nx * (cell(L.pos[o + 1], 1) + ny * cell(L.pos[o + 2], 2))) * 8;
    const dx = L.pos[o + 4] - L.pos[o - 4], dy = L.pos[o + 5] - L.pos[o - 3], dz = L.pos[o + 6] - L.pos[o - 2], w = L.hairs[l * 4] * (0.01 + L.pos[o + 3] * L.pos[o + 3]), long = w / Math.sqrt(dx * dx + dy * dy + dz * dz + 1e-12);
    sum[at] += dx * long; sum[at + 1] += dy * long; sum[at + 2] += dz * long; sum[at + 3] += w;
    for (let c = 0; c < 4; c++) sum[at + 4 + c] += w * L.light[o + c];
  }
  for (let pass = 0; pass < 2; pass++) for (const step of [8, 8 * nx, 8 * nx * ny]) {
    const next = new Float32Array(n * 8);
    for (let i = step; i < n * 8 - step; i++) next[i] = 0.5 * sum[i] + 0.25 * (sum[i - step] + sum[i + step]);
    sum = next;
  }
  const way = new Uint8Array(n * 4), reach = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const w = sum[i * 8 + 3] || 1;
    for (let c = 0; c < 4; c++) { way[i * 4 + c] = Math.round(127.5 + (127.5 * sum[i * 8 + c]) / w); reach[i * 4 + c] = Math.round((255 * sum[i * 8 + 4 + c]) / w); }
  }
  return { way, reach };
}

const LIGHT = /* glsl */ `
uniform vec3 uLampDir[4], uLampColor[4];
uniform vec3 uTint, uShine, uBrown, uRoom, uLow, uGlow, uThrough;
uniform vec4 uGloss, uLobe;
// What a hair gives back at a place. T: the way it runs, V: the way to the eye; lamp: how much of
// each lamp gets there; tone: how light the hair is, how far its scales lean, and how far down it
// is; room: how much of the room's light gets there, how much of it is mirrored, how much warm light
// comes through the hair or up from the shoulders, and whether what is mirrored is the ceiling (0)
// or the rest of the room (1).
vec3 given(vec3 T, vec3 V, vec4 lamp, vec3 tone, vec4 room) {
  vec3 colour = uTint * tone.x, sum = vec3(0.0);
  float tv = dot(T, V), sv = sqrt(max(0.0, 1.0 - tv * tv)), av = asin(clamp(tv, -1.0, 1.0)), lean = tone.y;
  // the highlight of the surface lies nearer the root, the coloured one nearer the end
  for (int i = 0; i < 4; i++) {
    vec3 L = uLampDir[i];
    float tl = dot(T, L), sl = sqrt(max(0.0, 1.0 - tl * tl));
    // the angle the two make with the thread, taken together
    float both = 0.5 * (asin(clamp(tl, -1.0, 1.0)) + av), one = both - lean, two = both + 1.6 * lean;
    // round the thread: from the front the surface shines, from behind light comes through
    float cphi = (dot(L, V) - tl * tv) / max(1e-4, sl * sv), ahead = clamp(0.5 + 0.5 * cphi, 0.0, 1.0);
    // The shine is held back at its very top, from a lightness of some 20 on: where a lock bends over
    // the ear all of it would be lit at once, and it would stand out 20 lighter than the hair beside
    // it. (With this the lightest hundredths of that lock are at 25. That of each lamp by itself:
    // held back after all four are added up it costs 0.2 ms more.)
    float shine = (1.0 - 0.2 * tone.z) * uGloss[i] * exp(-one * one * uLobe[i]) * sqrt(ahead) * lamp[i], much = shine * uLampColor[i].g;
    shine /= 1.0 + much * much;
    vec3 lit = colour * (0.62 * sl * (0.55 + 0.45 * ahead));
    lit += uBrown * uGloss[i] * exp(-two * two / (2.0 * 0.24 * 0.24)) * ahead * ahead * tone.x;
    float back = max(0.0, -cphi);
    back *= back;
    lit += uThrough * exp(-both * both / (2.0 * 0.2 * 0.2)) * back * back * back;
    sum += (lit * lamp[i] + shine * uShine) * uLampColor[i];
  }
  // the room: what of its light is given back dully, what is mirrored, and what comes through
  return sum + colour * (0.9 * room.x) + uGlow * room.z + mix(uRoom, uLow, room.w) * room.y;
}`;

const VERT = /* glsl */ `
precision highp float;
precision highp sampler2D;
precision highp sampler3D;
${LIGHT}
attribute vec4 aHair;   // which lock; its place in it (across, out); a number of its own
attribute vec3 aMore;   // its rank among all hairs, 0..1: from afar those of the last ranks are left out (of a single hair, of which none is left out: over how much of its length it comes out of the mass; 0 if it has its root there); how thick it is against the others; how much light comes through it from behind
uniform sampler2D uLock, uOut, uSize;
uniform sampler3D uWay, uReach;   // evened in boxes: which way the hair runs, and how much of each lamp gets there
uniform mat4 uHead, uChest;
uniform vec4 uSwayX, uSwayZ, uLateX, uLateZ;   // how far the ends have swung aside and forward, by each of the four swings; and the same a moment ago
uniform float uBangs;   // from this lock on they are the bangs
uniform float uPixel;   // how large a pixel is at one metre
uniform float uSingle;  // from this lock on they are single hairs
// (a hair is hardly wider than a pixel, and between two of its points its light changes little: it
// is worked out at the points, not in every pixel, which saves a quarter of the time. And it is
// worked out for all of them: a way out before the end for hair that stands behind the head, or is
// too fine to be drawn from afar, or for lamps that do not reach a place, makes the whole slower by
// a tenth on the graphics chip of a laptop, and what it leaves out does not make up for that)
varying vec3 vGiven;
#ifdef SOFT
varying vec4 vSoft;     // which side of the hair it is; how wide the hair is and how wide it is drawn, in pixels; and how much of it is left toward its end
#else
varying float vSide;    // which side of the hair it is, -1 to 1
#endif
float h1(float n) { return fract(sin(n * 78.233 + 1.7) * 43758.5453); }
void main() {
  int lock = int(aHair.x);
  bool single = aHair.x >= uSingle, leaves = single && aMore.x > 0.0;
  float seed = aHair.w, t = position.x;
  vec4 size = texelFetch(uSize, ivec2(lock % 256, lock / 256), 0);
  // each ends at its own length, those of the bangs over a quarter of it: their ends are feathered
  bool bangs = !single && aHair.x >= uBangs;
  float whole = h1(seed);
  whole = 1.0 - (bangs ? 0.24 : 0.07) * whole * whole;
  float s = t * whole, k = s * ${LOCK_POINTS - 1}.0;
  // the line of the lock, smooth through its points
  int i = int(min(floor(k), ${LOCK_POINTS - 2}.0));
  float u = k - float(i);
  ivec2 first = ivec2((lock / ${ROWS}) * ${LOCK_POINTS}, lock % ${ROWS});
  vec4 b4 = texelFetch(uLock, first + ivec2(i, 0), 0), c4 = texelFetch(uLock, first + ivec2(i + 1, 0), 0);
  vec3 a = texelFetch(uLock, first + ivec2(max(i - 1, 0), 0), 0).xyz, b = b4.xyz, c = c4.xyz, d = texelFetch(uLock, first + ivec2(min(i + 2, ${LOCK_POINTS - 1}), 0), 0).xyz;
  vec3 m1 = 0.5 * (c - a), m2 = 0.5 * (d - b);
  float u2 = u * u, u3 = u2 * u;
  vec3 p = (2.0 * u3 - 3.0 * u2 + 1.0) * b + (u3 - 2.0 * u2 + u) * m1 + (3.0 * u2 - 2.0 * u3) * c + (u3 - u2) * m2;
  vec3 T = normalize((6.0 * u2 - 6.0 * u) * (b - c) + (3.0 * u2 - 4.0 * u + 1.0) * m1 + (3.0 * u2 - 2.0 * u) * m2 + 1e-7);
  vec4 on = mix(texelFetch(uOut, first + ivec2(i, 0), 0), texelFetch(uOut, first + ivec2(i + 1, 0), 0), u);
  vec3 N = normalize(on.xyz - dot(on.xyz, T) * T + 1e-7), B = cross(T, N);
  float run = on.w;
  // its place beside it: spread over the scalp at the root, drawn together toward the ends
  float across = s < 0.35 ? mix(size.x, size.y, smoothstep(0.0, 0.35, s)) : mix(size.y, size.z, smoothstep(0.62, 1.0, s));
  // (one in thirty strays from its lock, and more of the thin ones do; not where it bends over by the parting, or it would stand up there in a loop)
  float stray = single ? 0.0 : step(0.97 - 0.35 * aMore.z, h1(seed + 3.0)) * smoothstep(0.03, 0.15, s);
  float deep = mix(0.0006, 0.45 * across + 0.0005, smoothstep(0.0, 0.12, s)) * (1.0 + 1.1 * stray);
  // (Where the hair hangs a lock has no edge: some of its hairs lie closer to its line, some
  // further off, up to half as far again, and those are finer. So one lock runs into the next, and
  // the mass ends in single hairs, not in a cut line.)
  float off = h1(seed + 17.0), hung = single ? 0.0 : smoothstep(0.2, 0.55, s);
  off *= off;
  across *= 1.0 + 0.8 * stray + (off - 0.33) * hung;
  // (within a lock the hairs change places on the way down)
  float turn = (h1(seed + 9.0) - 0.5) * 2.2 * s;
  vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * aHair.yz;
  vec2 by = vec2(across * q.x, (0.5 + 0.5 * q.y) * deep);
  // the waver of the hair
  by += (0.0005 + 0.0004 * smoothstep(0.3, 0.8, s) + 0.0012 * stray) * smoothstep(0.02, 0.2, run) * vec2(sin(run * 47.0 + 40.0 * seed), sin(run * 36.0 + 23.0 * seed));
  p += B * by.x + N * by.y;

  // with the head, and lower down with the chest
  float w = smoothstep(${f(UP.neckSide - 0.05)}, ${f(UP.chin + 0.01)}, p.y);
  float free = 1.0 - smoothstep(${f(HAIR.frontTip)}, ${f(UP.chin + 0.12)}, p.y);
  vec4 r = vec4(p, 1.0);
  vec3 at = mix((uChest * r).xyz, (uHead * r).xyz, w);
  // its own swing (a bundle keeps together, and goes otherwise than the next one), the ends after the middle
  vec4 mine = max(vec4(0.0), 1.0 - abs(3.0 * size.w - vec4(0.0, 1.0, 2.0, 3.0)));
  vec2 sway = mix(vec2(dot(mine, uSwayX), dot(mine, uSwayZ)), vec2(dot(mine, uLateX), dot(mine, uLateZ)), free) * (single ? 1.25 : 1.0);
  // (as HeadHair.update has it for the mass)
  float aside = sway.x * free * free * mix(1.0, ${f(ON_CHEST)}, smoothstep(-0.03, 0.05, p.z));
  at.x += aside;
  at.z += (2.0 * smoothstep(-0.03, 0.03, p.z) - 1.0) * 0.5 * (abs(sway.y) * free * free + abs(aside));
  // (over the forehead, by the temples and the cheeks, clear of the skin)
  float stirs = (single ? ${f(STIRS.single)} : aHair.x >= uBangs ? ${f(STIRS.bangs)} : 0.0) * (1.0 - free) * smoothstep(${f(STIRS.from)}, ${f(STIRS.to)}, run);
  at += stirs * (vec3(sway.x, 0.0, 0.5 * sway.y) + 0.5 * length(sway) * mat3(uHead) * N);
  mat3 turnBy = mat3(uChest) * (1.0 - w) + mat3(uHead) * w;
  T = normalize(turnBy * T); N = turnBy * N;

  vec4 mv = viewMatrix * vec4(at, 1.0);
  vec3 tv = (viewMatrix * vec4(T, 0.0)).xyz;
  vec3 side = normalize(cross(tv, mv.xyz) + 1e-7);
  // A hair wide enough to be seen is drawn as wide as it is. Thinner than that each is drawn
  // that wide, and as many fewer of them: hair laid over hair is then as dense as it is near
  // by (faint hairs, every one of them there, would cover the same quarters of a pixel).
  float pixel = uPixel * -mv.z, least = ${f(LEAST)} * pixel;
  // (a single hair grows fine from half its length on; those of a small dark lock only toward its tip, or it would end as a veil)
  float wide = ${f(WIDTH)} * aMore.y * (single ? 1.0 - 0.8 * smoothstep(mix(0.75, 0.5, smoothstep(0.1, 0.6, aMore.z)), 1.0, t) : mix(1.0, 0.42, smoothstep(0.76, 1.0, t)));
  if (!single && aMore.z == 0.0) wide *= 1.0 + ${f(FILLS)} * smoothstep(0.45, 0.65, s);
  wide *= 1.0 - 0.45 * hung * smoothstep(0.3, 0.9, off);
  float drawn = single ? wide : max(wide, least) * step(aMore.x * least, wide);
#ifdef SOFT
  // (a pixel wider than it is: its edges are drawn as soft as a line's that is only partly in a pixel.
  // Each is drawn three times as thick as a hair is: what stands alone lets nearly half of what
  // lies behind it through, but at its root)
  float alone = max(0.45 * aMore.z, single ? 0.4 : 0.0) * (leaves ? 1.0 : smoothstep(0.01, 0.05, run));
  vSoft = vec4(position.y, drawn / pixel, drawn > 0.0 ? drawn / pixel + 1.0 : 0.0, (leaves ? smoothstep(0.0, aMore.x, run) : 1.0) * (1.0 - alone) * (1.0 - smoothstep(single ? 0.75 : 0.92, 1.0, t)));
  drawn = vSoft.z * pixel;
#else
  vSide = position.y;
#endif
  mv.xyz += side * position.y * 0.5 * drawn;
  gl_Position = projectionMatrix * mv;

  // ---- how it takes the light ----
  // How far down it is: 0 on the head, 1 on the chest and the back; and how far it hangs: 0 where it
  // lies on the head, 1 where it hangs free. (By its height, the bangs from the edge of the forehead
  // on and the mass from below the crown, and not by its own length: locks of 20 cm and of 60 cm lie
  // side by side, by their length they would differ by a quarter in this, and a short one among long
  // ones would shine out as a wedge. A single hair hangs from a quarter of its length on.)
  float low = 1.0 - smoothstep(${f(UP.chin - 0.11)}, ${f(UP.chin + 0.125)}, p.y);
  float hangs = single ? smoothstep(0.25, 0.6, s) : 1.0 - (bangs ? smoothstep(${f(UP.chin + 0.10)}, ${f(UP.chin + 0.24)}, p.y) : smoothstep(${f(UP.chin - 0.03)}, ${f(UP.chin + 0.16)}, p.y));
  // The way out of all the hair at this place: from the middle of the head, and level below that.
  // The hair faces that way, and is lit as it runs when laid down, half of the way on the head, into
  // that round; and there half as all the hair about it runs, half as its own lock does. (Where it
  // hangs it is the waves of each that show: it keeps its own way, but for a tenth.)
  vec3 bulk = normalize(vec3(p.x * mix(1.0, 0.5, low), max(0.0, p.y - ${f(MIDDLE.y)}), p.z - ${f(MIDDLE.z)})), outward = turnBy * bulk, V = normalize(cameraPosition - at);
  // (by the parting the hair of the one side and of the other are evened together, which run apart: there a hair goes by its own way)
  float line = (1.0 - smoothstep(0.012, 0.042, abs(p.x - ${f(HAIR.part * HEAD.s)}))) * smoothstep(${f(UP.chin + 0.150)}, ${f(UP.chin + 0.175)}, p.y) * smoothstep(-0.030, 0.005, p.z);
  vec3 box = (p - ${v3(CORNER)}) / ${v3(BOXES.map((n) => n * BOX))};
  T = mix(T, turnBy * (2.0 * textureLod(uWay, box, 0.0).xyz - 1.0), mix(mix(0.50, 0.05, line), mix(0.50, 0.10, low), hangs));
  T = normalize(T - mix(0.5 - 0.5 * line, 0.12, hangs) * dot(T, outward) * outward);
  vec3 F = normalize(mix(normalize(outward - dot(outward, T) * T), N, 0.15));
  // How much a hair takes of all the light: at the root it stands in the shade of the others; what
  // lies deeper in its lock, and at its sides, gets less; and no lock is quite like the next, nor
  // any hair. (Hair against hair only by 10 in a hundred at the most: with a third every hair is a drawn
  // line, and with the sides of a lock half as light as its middle each lock is a cord.)
  float own = h1(seed + 13.0) - 0.5, about = size.w - 0.5, which = h1(aHair.x + 0.37);
  // Soft lights lie over all of it, two centimetres broad and eight long, drawn out along the hair;
  // at their edges they break up into single hairs. On the head they stir the tone by a quarter, in
  // front by half; where it hangs some of them shine out of the dark. (They go by the place and not by the lock:
  // the locks run into one another, and what is light and dark from lock to lock is so from hair to
  // hair where they do. Across the hair is, on the sides of the head, forward and up; at the back
  // of it, and where it hangs, to the side.)
  float before = smoothstep(-0.04, 0.03, p.z), behind = 1.0 - before, down = 1.0 - smoothstep(${f(UP.chin - 0.02)}, ${f(UP.chin + 0.08)}, p.y), wander = 1.5 * sin(19.0 * p.y) + 1.4 * own;
  float spots = mix(sin(150.0 * (p.z - 0.7 * p.y + p.x * mix(0.4, 1.0, behind)) + wander), sin(190.0 * p.x + 120.0 * p.z * behind + wander), down) * sin(38.0 * p.y + 25.0 * p.x + 1.6 * own), bright = max(0.0, spots);
  // A bundle catches the light in its own places, some four centimetres long and one from the next
  // by 16, and most of it lies in between; its locks do so a little sooner or later than one another,
  // and each of them in places of its own besides: so a light is as broad as a strand of hair, and
  // ragged at its ends. (A lock that were lighter all along would look dyed; were each lit by itself
  // alone, they would be wires.) Within a lock the hairs stick together to strands a good millimetre
  // broad, one a little lighter, one darker, and where it hangs one a third lighter or darker than the
  // next: else a bundle in the light would be a patch of one tone. On the sides and the back of the
  // head, where they lie close, all this is half as strong.
  float lights = 0.5 + 0.5 * sin(6.2832 * which + 42.0 * run + 2.2 * q.x), shared = 0.5 + 0.5 * sin(9.4 * size.w + 38.0 * run + 1.2 * q.x), fine = sin(31.4 * which + 25.0 * run + 7.0 * q.x);
  lights *= lights; shared *= shared;
  float strands = (1.0 + mix(mix(0.28, 0.55, before), 0.55, hangs) * (0.44 * lights * lights + 0.66 * shared * shared - 0.24)) * (1.0 + mix(0.08, 0.30, hangs) * fine);
  // (few of the soft ones toward the ends: there the hairs cross, and where it is light each shows)
  bright *= bright * mix(0.8, 1.0, smoothstep(${f(UP.chin - 0.27)}, ${f(UP.chin - 0.12)}, p.y));
  float takes = (1.0 + 0.9 * about) * mix(1.0 + mix(0.27, 0.45, before) * spots, 0.78 + 1.10 * bright, hangs) * (1.0 + 0.20 * own) * (single ? mix(1.0, strands, 0.4) : strands) * (1.0 + mix(0.22 * smoothstep(${f(UP.chin + 0.01)}, ${f(UP.chin + 0.09)}, p.y) + 0.16 * smoothstep(${f(UP.chin + 0.165)}, ${f(UP.chin + 0.215)}, p.y), 0.18 * smoothstep(${f(UP.chin + 0.125)}, ${f(UP.chin + 0.175)}, p.y), before)) * (single ? mix(0.75, 1.0, hangs) : 1.0);
  // (Of the lengths what lies before the chest and down the back hangs in the shade of the head, and is
  // nearly black between its lights: a fifth less gets there than the grid says, before the chest a
  // quarter. What hangs at the sides stands out of it, seen from there, and the ends come out below it.)
  float flank = 1.0 - max(before, 1.0 - smoothstep(-0.10, -0.05, p.z)) * (1.0 - smoothstep(0.100, 0.130, abs(p.x)) * smoothstep(0.4, 0.9, abs(V.x)));
  takes *= 1.0 + mix(mix(-0.20, -0.25, before), 0.12, flank) * (1.0 - smoothstep(${f(UP.chin - 0.11)}, ${f(UP.chin - 0.02)}, p.y)) * smoothstep(${f(UP.chin - 0.31)}, ${f(UP.chin - 0.20)}, p.y);
  takes *= (leaves ? 1.0 : mix(mix(0.6, 1.1, line), 1.0, smoothstep(0.008, 0.050, run))) * mix(0.64, 0.74, clamp(0.5 + 0.5 * q.y, 0.0, 1.0)) * (1.0 - 0.1 * min(1.0, q.x * q.x));
  // What gets here through the rest of the hair, from each lamp and from the room: of a lamp what
  // gets to all the hair about this place, and less of it the more hair lies over this one. (By the
  // cheeks, in the hollow behind the bangs, a sixth of all light is there whatever lies before it:
  // it comes back from the skin, and without it the hair there is a hole.)
  float beside = 0.17 * (1.0 - smoothstep(${f(UP.chin + 0.06)}, ${f(UP.chin + 0.15)}, p.y)) * smoothstep(${f(UP.chin - 0.12)}, ${f(UP.chin - 0.03)}, p.y), clearAbove = max(mix(b4.w, c4.w, u), 0.48 * low);
  vec4 lamp = (beside + (1.0 - beside) * smoothstep(0.05, 0.55, clearAbove) * textureLod(uReach, box, 0.0)) * takes;
  // A lamp that strikes the round of the hair aslant goes through more of it on its way to what is
  // seen than one that stands square over it: the grid is too coarse for that, it lets it through or
  // it does not, and the head would be as light on the one side as on the other. (1.65: over the whole
  // round it is as much as without this.) And over the forehead the half of the hair that is turned
  // away from the key lamp lies in the shade from a finger's breadth beside the parting on: the card at
  // that side stands low, and most of its light goes under the bangs, and of the room a third less is
  // seen from there.
  lamp *= 1.65 * smoothstep(vec4(0.0), vec4(1.0), vec4(dot(outward, uLampDir[0]), dot(outward, uLampDir[1]), dot(outward, uLampDir[2]), dot(outward, uLampDir[3])));
  float turned = before * (1.0 - hangs) * smoothstep(0.015, 0.060, ${f(AWAY)} * p.x);
  lamp.y *= 1.0 - 0.7 * turned;
  float sky = (0.12 + beside + (0.88 - beside) * 0.85 * (1.0 - exp(-2.5 * clearAbove))) * takes * (1.0 - 0.35 * turned);
  // Of the room a thread mirrors what lies on a cone about it. Three places on that are looked at,
  // the one over against the eye and one to either side: how near each is to the ceiling, and
  // whether it can be seen from there at all or lies behind the hair. (Toward the ends the hair
  // hangs straight down and looks the ceiling no more in the face: the wall before it and the
  // floor, which are lit too, come to that there, or it would be a black hole.)
  vec3 along = -dot(T, V) * T, toEye = V + along, sideways = cross(T, V);
  float lift = 0.15 * about + 0.08 * spots + 0.75 * (1.0 - smoothstep(${f(UP.chin - 0.22)}, ${f(UP.chin - 0.13)}, p.y));
  const vec3 AHEAD = vec3(1.0, 0.3, 0.3), ASIDE = vec3(0.0, 0.95, -0.95);
  vec3 seen = dot(along, F) + dot(toEye, F) * AHEAD + dot(sideways, F) * ASIDE, high = along.y + toEye.y * AHEAD + sideways.y * ASIDE + lift;
  float mirrored = dot(vec3(0.45, 0.35, 0.35), smoothstep(-0.3, 0.5, seen) * (0.15 + 0.85 * smoothstep(0.05, 1.0, high)));
  float open = 0.75 + 0.35 * F.y;
  // Where the bangs swing back over the ears their hairs run away from the eye, turned to the side
  // or down. No ceiling is mirrored in them there, but the backdrop, and it shines through them.
  float away = smoothstep(0.35, 1.0, abs(dot(T, V))) * (1.0 - smoothstep(0.0, 0.5, N.y)) * (1.0 - low);
  // Light comes through what is thin, and turns brown in it: through the single hairs and the fine
  // locks where skin lies behind them, or the backdrop, as at the outline; not where they lie on
  // black hair, nor in the hollow under the bangs, where there is none to come through. Whether it
  // is skin: the face and the neck stand in an egg, and what the eye sees past the hair goes
  // through that or not. (Over the brows only when seen from before: from the side the bangs lie
  // there between the eye and the forehead. The head turns by some 12 degrees at most, too little
  // to turn the egg with it.)
  const vec3 EGG = vec3(0.072, 0.145, 0.065);
  vec3 past = cross((vec3(0.0, ${f(UP.chin + 0.045)}, 0.030) - p) / EGG, normalize(V / EGG));
  past *= past;
  float skin = (1.0 - smoothstep(0.40, 1.15, dot(past, past))) * smoothstep(-0.03, 0.01, p.z) * mix(1.0, smoothstep(0.1, 0.7, V.z), smoothstep(${f(UP.chin + 0.085)}, ${f(UP.chin + 0.125)}, p.y));
  float facing = dot(N, V), edge = 1.0 - smoothstep(0.15, 0.60, abs(facing));
  // (all the bangs are thin where they lie on the forehead; further out the lamp beside them comes through)
  float brow = skin * smoothstep(0.035, 0.065, p.z) * smoothstep(${f(UP.chin + 0.06)}, ${f(UP.chin + 0.10)}, p.y), fringe = bangs ? hangs : 0.0;
  // (Through a hair of a fine lock comes a seventh of what comes through one that stands alone: in a
  // lock there is hair behind it that light has to get through too. As light as single ones, the
  // seven to twelve of a lock are together a grey streak over the brow.)
  float thin = max(aMore.z * (single ? 0.8 : 0.3) * smoothstep(0.08, 0.4, s) * max(skin, edge), 0.5 * smoothstep(0.78, 1.0, t) * (0.5 + 0.5 * edge));
  // (To what is turned down light comes up from the shoulders. And what shines where the hair hangs
  // before the chest is a warm brown too. The back of the head has no ceiling lamp before it: what
  // it mirrors comes back from the room, and is less blue.)
  vec4 room = vec4(sky * vec3(open,
    (0.22 * open + mix(0.70, 0.50, hangs) * mirrored + 0.2 * away) * (1.0 - 0.5 * max(aMore.z, brow)),
    8.0 * thin * thin * open * smoothstep(0.05, 0.40, clearAbove) + 0.5 * brow + 1.0 * fringe * lamp[0] + 0.4 * max(0.0, -N.y) + 0.6 * away + hangs * (0.45 * bright + 0.5 * mirrored * mirrored) * before),
    max(low, 0.35 * (1.0 - smoothstep(-0.55, 0.15, bulk.z))));
  // (Of the bangs beyond the forehead the inner side is seen. No lamp gets there, but it looks at the lit forehead, and mirrors that: without it there is a black hole beside the brow.)
  room.z = max(room.z, 0.7 * smoothstep(0.0, 0.4, -facing) * smoothstep(0.02, 0.05, p.z) * smoothstep(${f(UP.chin + 0.05)}, ${f(UP.chin + 0.10)}, p.y));
  // no two hairs are of one colour, nor are two locks, and the ends are paler; the scales of a hair lean toward its end, those of one more than those of another
  vec3 tone = vec3((1.0 + 0.1 * own + 0.3 * about) * (1.0 + 0.25 * smoothstep(0.45, 1.0, s)), 0.07 + 0.02 * own + 0.03 * spots + 0.04 * about, low);
  vGiven = given(T, V, lamp, tone, room);
  // (What the locks lose in contrast by being lit in part as all the hair about them is given back
  // here, about a lightness of 7 to 8, the middle of the lengths: lighter than that it grows lighter,
  // darker darker.)
  vGiven *= pow(clamp(vGiven.g / mix(0.036, 0.033, low), 0.05, 2.5), 0.12);
  // (And no hair grows lighter than some L 27, however much comes together in one place: a few at L 40 among
  // others at 10 are bright wires. Up to L 20 this changes less than half a step.)
  float most = vGiven.g * vGiven.g / (0.075 * 0.075);
  vGiven *= pow(1.0 + most * most * most, -1.0 / 6.0);
  // (The more a lock gives back the browner it is, most of all in the lengths and at the ends, where it
  // is paler. What shines on the surface alone is as blue as the lamps behind her: light at L 20
  // would be violet there, where it is a brown: a* of 3 on the head and of 4 to 7 further down, and
  // half as much of b* there, or it is a pink.)
  vGiven *= mix(vec3(1.0, 1.0, 1.0 - 0.03 * low * behind), mix(vec3(1.08, 0.985, 1.02), vec3(1.17, 0.96, 0.88), low), smoothstep(mix(0.045, 0.030, low), mix(0.090, 0.070, low), vGiven.g) * (1.0 - 0.7 * skin));
}`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vGiven;
#ifdef SOFT
varying vec4 vSoft;
#else
varying float vSide;
#endif
#include <common>
void main() {
#ifdef SOFT
  // how much of the pixel the hair covers: all, some at its edge, and never more than it is wide
  gl_FragColor = vec4(vGiven, clamp(0.5 * vSoft.y + 0.5 - 0.5 * vSoft.z * abs(vSoft.x), 0.0, min(1.0, vSoft.y)) * vSoft.w);
#else
  // (a thread is round: at its sides it is turned away, and darker)
  gl_FragColor = vec4(vGiven * mix(0.9, 1.05, sqrt(max(0.0, 1.0 - vSide * vSide))), 1.0);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

type Strands = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

export class HeadHair {
  /** the hairs, and the mass that casts their shadow */
  readonly mesh = new THREE.Group();
  /** what of the hair stands in the light (render/rays.ts): a coarse mesh about all of it but the single hairs */
  readonly pos: Float32Array;
  readonly indices: Uint32Array;
  readonly n: number;
  readonly locks: Locks;
  /** what it keeps from the skin of the soft light before the face */
  readonly veil: Veil;
  /** how far off the camera is, metres: from afar fewer hairs are drawn */
  range = 3;
  private rest: Float32Array;
  private wHead: Float32Array;
  private free: Float32Array;
  private uniforms: Record<string, THREE.IUniform>;
  private caster: THREE.Mesh;
  /** how far the ends have swung from where they hang by each of the swings, how fast, and where they were a moment ago: metres (x and z of the first, of the second ..) */
  private sway = new Float64Array(8);
  private swayV = new Float64Array(8);
  private late = new Float64Array(8);
  /** where the head was at the last step, how fast it went, and how much faster it has become since the last picture: aside and forward, m/s. That is what sets the hair swinging */
  private headWas: number[] | null = null;
  private headV = [0, 0];
  private jolt = [0, 0];
  private clock = 0;
  private was = '';

  /** `lamps`: the lamps of the room, the one with a shadow first */
  constructor(rig: Stand, private readonly lamps: THREE.DirectionalLight[] = []) {
    const toward = lamps.slice(0, 4).map((l) => new THREE.Vector3().subVectors(l.position, l.target.position).normalize());
    const dirs = toward.map((d) => d.toArray());
    let hair = made('hair', () => makeHair(dirs, FACE_LIGHT));
    // (made for other lamps than those that are there: made again)
    if (hair.lamps.length !== dirs.length || hair.lamps.some((d, i) => d.some((v, k) => Math.abs(v - dirs[i][k]) > 1e-6))) hair = makeHair(dirs, FACE_LIGHT);
    const L = this.locks = hair.locks, net = hair.net ?? made('hair.net', () => hairNet(L));
    this.veil = hair.veil;
    this.n = net.n; this.rest = net.pos; this.indices = net.indices;
    this.pos = new Float32Array(net.pos);
    this.wHead = new Float32Array(net.n); this.free = new Float32Array(net.n);
    for (let v = 0; v < net.n; v++) { this.wHead[v] = hairOnHead(net.pos[v * 3 + 1]); this.free[v] = hairFree(net.pos[v * 3 + 1]); }
    const cast = new THREE.BufferGeometry();
    cast.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    cast.setIndex(new THREE.BufferAttribute(this.indices, 1));
    // (it is there for its shadow alone)
    this.caster = new THREE.Mesh(cast, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
    this.caster.castShadow = true;
    this.caster.frustumCulled = false;

    const tex = (data: Float32Array, w: number, h: number) => { const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    const { way, reach } = evened(L), round = (data: Uint8Array) => { const t = new THREE.Data3DTexture(data, BOXES[0], BOXES[1], BOXES[2]); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    const locks = (data: Float32Array) => {
      const one = LOCK_POINTS * 4, wide = Math.ceil(L.n / ROWS) * LOCK_POINTS, out = new Float32Array(wide * ROWS * 4);
      for (let l = 0; l < L.n; l++) out.set(data.subarray(l * one, (l + 1) * one), ((l % ROWS) * wide + Math.floor(l / ROWS) * LOCK_POINTS) * 4);
      return tex(out, wide, ROWS);
    };
    const rows = Math.ceil(L.n / 256), size = new Float32Array(256 * rows * 4);
    size.set(L.size);
    const uniforms = this.uniforms = {
      uLock: { value: locks(L.pos) }, uOut: { value: locks(L.out) }, uWay: { value: round(way) }, uReach: { value: round(reach) }, uSize: { value: tex(size, 256, rows) }, uSingle: { value: L.n - L.loose - 0.5 }, uBangs: { value: L.n - L.loose - L.bangs - 0.5 },
      uHead: { value: new THREE.Matrix4() }, uChest: { value: new THREE.Matrix4() }, uSwayX: { value: new THREE.Vector4() }, uSwayZ: { value: new THREE.Vector4() }, uLateX: { value: new THREE.Vector4() }, uLateZ: { value: new THREE.Vector4() }, uPixel: { value: 0.001 },
      uLampDir: { value: [0, 1, 2, 3].map((i) => toward[i] ?? new THREE.Vector3(0, 1, 0)) }, uLampColor: { value: [0, 1, 2, 3].map(() => new THREE.Color(0, 0, 0)) },
      // its own colour, what its surface gives back, and the light of the room as it is mirrored: that of the ceiling on the head, and what comes back from the figure and the floor further down, which is warmer
      uTint: { value: new THREE.Color(0.0073, 0.0070, 0.0073) }, uShine: { value: new THREE.Color(0.0355, 0.0340, 0.0362) }, uRoom: { value: new THREE.Color(0.0345, 0.0370, 0.0432) }, uLow: { value: new THREE.Color(0.0368, 0.0389, 0.0392) },
      // how strong the highlight of each lamp is, and how broad (radians; handed over as one over twice its square): all of them are spread, the fill, a wide white card, most. (The locks of a head lie some 0.15 one from another: with lights narrower than that each lights a few of them, and they stand out as stripes)
      uGloss: { value: new THREE.Vector4(0.56, 1.10, 2.10, 1.30) }, uLobe: { value: new THREE.Vector4().fromArray([0.19, 0.35, 0.26, 0.26].map((b) => 1 / (2 * b * b))) },
      // the second highlight, of light that has been inside; the brown of thin hair with the light behind it, that of the room and that of a lamp
      uBrown: { value: new THREE.Color(0.0068, 0.0046, 0.0041) }, uGlow: { value: new THREE.Color(0.0245, 0.0168, 0.0142) }, uThrough: { value: new THREE.Color(0.0437, 0.0429, 0.0437) },
    };
    // the hairs of each kind: which lock, its place in it (across, out), a number of its own, how thick it is, how much light comes through it, and its rank
    const lists: Record<'over' | 'under' | 'front' | 'thin' | 'veil' | 'dark' | 'loose' | 'down', number[][]> = { over: [], under: [], front: [], thin: [], veil: [], dark: [], loose: [], down: [] };
    let seed = 7;
    const roll = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let l = 0; l < L.n; l++) {
      const [count, thick, kind, casts] = L.hairs.subarray(l * 4), clear = Math.max(0, kind - 2), long = L.out[((l + 1) * LOCK_POINTS - 1) * 4 + 3];
      // (fine hair that no light comes through covers what lies behind it, like the mass)
      const list = l >= L.n - L.loose ? (casts < 0 && clear < DARK ? lists.dark : long > DOWN || casts < 0 ? lists.loose : lists.down) : kind === 2 ? lists.front : kind > 2 ? (long > SHORT ? lists.thin : lists.veil) : kind > 0.5 ? lists.under : lists.over;
      for (let k = 0; k < count; k++) {
        // (evenly over a lock of the mass; in a thin one, where each is seen, by chance: here two together, there a gap)
        const strewn = kind > 1.5, r = strewn ? Math.pow(roll(), 0.6) : Math.pow((k + 0.5) / count, 0.4), a = strewn ? 6.2832 * roll() : k * 2.39996 + l, across = r * Math.cos(a) + (roll() - 0.5) * 0.25, own = roll() * 10;
        // (one is up to a quarter thicker or thinner than the next)
        list.push([l, across, r * Math.sin(a), own, thick * (0.75 + 0.5 * ((own * 7.13) % 1)), clear, 0]);
      }
    }
    // Each has its rank by chance, so that any first so many of them are spread over the whole head.
    // From further off those of the last ranks are left out, the fine ones sooner than the thick;
    // and they lie in the order in which they go, so that none is worked out that is not drawn.
    for (const h of [...lists.dark, ...lists.loose]) h[6] = COMES;
    for (const list of [lists.over, lists.under, lists.front, lists.thin, lists.veil]) {
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; }
      // (when it goes and which it is in one number: numbers alone are sorted four times as quickly)
      const order = new Float64Array(list.length), was = list.slice();
      was.forEach((h, i) => { h[6] = (i + 0.5) / was.length; order[i] = Math.round((1e6 * h[6]) / h[4]) * 65536 + i; });
      order.sort().forEach((v, i) => { list[i] = was[v % 65536]; });
    }
    const size2 = new THREE.Vector2();
    /** the hairs of a list from one part of their length to another, in so many points */
    const strands = (list: number[][], from: number, to: number, points: number, soft: boolean): Strands => {
      const g = new THREE.InstancedBufferGeometry(), strip = new Float32Array(points * 6), idx: number[] = [], n = list.length;
      for (let k = 0; k < points; k++) for (let e = 0; e < 2; e++) { strip[(k * 2 + e) * 3] = from + ((to - from) * k) / (points - 1); strip[(k * 2 + e) * 3 + 1] = e * 2 - 1; }
      // (all the points; and after them every other one, for the hair seen from afar)
      for (const by of [1, 2]) for (let k = 0; k < points - 1; k += by) { const a = k * 2, b = Math.min(points - 1, k + by) * 2; idx.push(a, a + 1, b, a + 1, b + 1, b); }
      const near = (points - 1) * 6;
      g.setAttribute('position', new THREE.BufferAttribute(strip, 3));
      g.setAttribute('aHair', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((h) => h.slice(0, 4))), 4));
      g.setAttribute('aMore', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((h) => [h[6], h[4], h[5]])), 3));
      g.setIndex(idx);
      const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms, transparent: soft, depthWrite: !soft, defines: soft ? { SOFT: 1 } : {} });
      const mesh = new THREE.Mesh(g, m), single = list === lists.dark || list === lists.loose || list === lists.down;
      // (how wide the thinnest hair that is drawn can get before this one is left out all along itself)
      const goes = Float32Array.from(list, (h) => (WIDTH * h[4] * (h[5] > 0 ? 1 : 1 + FILLS)) / h[6]);
      mesh.frustumCulled = false;
      // What is drawn softly goes in this order, from wherever one looks: the dark locks that fill up
      // under the rest, the fine loose hair, and the soft ends of the mass, which by the ears are the
      // ends of the bangs and lie over both. (Left to itself three.js goes by the middle of these
      // ribbons as they are kept, and turns them about when the eye passes from one side of her to
      // the other.)
      if (soft) mesh.renderOrder = list === lists.dark ? 4 : from > 0 ? 6 : 5;
      mesh.onBeforeRender = (renderer, _scene, camera) => {
        const cam = camera as THREE.PerspectiveCamera;
        renderer.getDrawingBufferSize(size2);
        const px = (2 * Math.tan((cam.fov * Math.PI) / 360)) / size2.y, off = Math.max(0.05, this.range - 0.25);
        uniforms.uPixel.value = px;
        // (the hairs further on in the list are none of them drawn at this distance)
        let some = single ? n : 0;
        if (!single) for (let step = 1 << 16; step >= 1; step /= 2) if (some + step <= n && goes[some + step - 1] > LEAST * px * off) some += step;
        g.instanceCount = some;
        const far = px * off > 0.0006;
        g.setDrawRange(far ? near : 0, far ? idx.length - near : near);
        this.lamps.slice(0, 4).forEach((l, i) => uniforms.uLampColor.value[i].copy(l.color).multiplyScalar(l.intensity));
        m.uniformsNeedUpdate = true;
      };
      return mesh;
    };
    // (the hairs of the outside but for their ends, what lies under them, and what rises over the forehead; those ends; then the thin locks and the single hairs)
    this.mesh.add(strands(lists.over, 0, TIP, POINTS.over, false), strands(lists.under, 0, TIP, POINTS.under, false), strands(lists.front, 0, TIP, POINTS.front, false));
    this.mesh.add(strands(lists.over, TIP, 1, POINTS.tip, true), strands(lists.under, TIP, 1, POINTS.end, true), strands(lists.front, TIP, 1, POINTS.point, true));
    this.mesh.add(strands(lists.thin, 0, 1, POINTS.thin, true), strands(lists.veil, 0, 1, POINTS.veil, true), strands(lists.dark, 0, 1, POINTS.loose, true), strands(lists.loose, 0, 1, POINTS.loose, true), strands(lists.down, 0, 1, POINTS.down, true), this.caster);
    this.update(rig, 0, false);
  }

  /**
   * The figure has gone a step on, `dt` seconds. This is for every step, not for every picture: a
   * display that shows more pictures than there are steps shows the head at one speed between two
   * of them, and told by the pictures it would seem to be pushed only now and then.
   */
  step(rig: Stand, dt: number) {
    const now = [rig.o[UB.HEAD * 3], rig.o[UB.HEAD * 3 + 2]], was = this.headWas;
    this.headWas = now;
    if (!was) return;
    for (let c = 0; c < 2; c++) {
      const v = (now[c] - was[c]) / dt;
      this.jolt[c] += Math.max(-PUSH, Math.min(PUSH, (v - this.headV[c]) / dt)) * dt;
      this.headV[c] = v;
    }
  }

  /**
   * Move the hair with the head and the chest, and let what hangs swing: `dt` seconds on,
   * stirred a little by the air while `lively`. Returns whether it has moved.
   */
  update(rig: Stand, dt: number, lively: boolean): boolean {
    const R = rig.R, T = rig.T, h = UB.HEAD, c = UB.CHEST;
    // the swing: the ends lag behind the head and come after it, as a weight on a string does
    if (dt > 0) {
      this.clock += dt;
      const t = this.clock, behind = 1 - Math.exp(-dt / LATE), jolt = this.jolt;
      let most = 0, fast = 0;
      SWINGS.forEach(({ hz, damp, takes, air }, i) => {
        // (the air: a slow, small push now this way, now that)
        const W = 2 * Math.PI * hz, push = lively ? [air * (0.0035 * Math.sin(t * (0.75 + 0.13 * i) + 1.9 * i) + 0.002 * Math.sin(t * (2.0 + 0.27 * i) + 1 + 0.8 * i)), air * 0.0015 * Math.sin(t * (1.2 + 0.17 * i) + 2 + 1.3 * i)] : [0, 0];
        for (let c = 0; c < 2; c++) {
          const k = i * 2 + c;
          this.swayV[k] += (-W * W * (this.sway[k] - push[c]) - 2 * damp * W * this.swayV[k]) * dt - 0.6 * takes * jolt[c];
          this.sway[k] = Math.max(-0.04, Math.min(0.04, this.sway[k] + this.swayV[k] * dt));
          this.late[k] += (this.sway[k] - this.late[k]) * behind;
          most = Math.max(most, Math.abs(this.sway[k]), Math.abs(this.late[k])); fast = Math.max(fast, Math.abs(this.swayV[k]));
        }
      });
      this.jolt = [0, 0];
      if (!lively && most < 1e-5 && fast < 1e-4) for (const a of [this.sway, this.swayV, this.late]) a.fill(0);
    }
    const key = `${[...this.sway, ...this.late].map((v) => v.toFixed(5)).join(' ')} ${R[h * 9].toFixed(6)} ${R[h * 9 + 1].toFixed(6)} ${R[h * 9 + 5].toFixed(6)} ${T[h * 3].toFixed(5)} ${T[h * 3 + 1].toFixed(5)} ${T[h * 3 + 2].toFixed(5)} ${R[c * 9 + 1].toFixed(6)} ${T[c * 3].toFixed(5)} ${T[c * 3 + 2].toFixed(5)}`;
    if (key === this.was) return false;
    this.was = key;
    const a = h * 9, b = c * 9, ta = h * 3, tb = c * 3, u = this.uniforms, { sway, late } = this;
    // (the mass, which only casts the shadow, goes by the mean of them)
    const mean = (c: number) => (late[c] + late[c + 2] + late[c + 4] + late[c + 6]) / 4, sx = mean(0), sz = mean(1);
    u.uHead.value.set(R[a], R[a + 1], R[a + 2], T[ta], R[a + 3], R[a + 4], R[a + 5], T[ta + 1], R[a + 6], R[a + 7], R[a + 8], T[ta + 2], 0, 0, 0, 1);
    u.uChest.value.set(R[b], R[b + 1], R[b + 2], T[tb], R[b + 3], R[b + 4], R[b + 5], T[tb + 1], R[b + 6], R[b + 7], R[b + 8], T[tb + 2], 0, 0, 0, 1);
    u.uSwayX.value.set(sway[0], sway[2], sway[4], sway[6]); u.uSwayZ.value.set(sway[1], sway[3], sway[5], sway[7]);
    u.uLateX.value.set(late[0], late[2], late[4], late[6]); u.uLateZ.value.set(late[1], late[3], late[5], late[7]);
    const { rest, pos, wHead, free } = this;
    for (let v = 0; v < this.n; v++) {
      const o = v * 3, x = rest[o], y = rest[o + 1], z = rest[o + 2], w = wHead[v], q = 1 - w, f2 = free[v] * free[v], aside = sx * f2 * (1 - (1 - ON_CHEST) * THREE.MathUtils.smoothstep(z, -0.03, 0.05));
      pos[o] = w * (R[a] * x + R[a + 1] * y + R[a + 2] * z + T[ta]) + q * (R[b] * x + R[b + 1] * y + R[b + 2] * z + T[tb]) + aside;
      pos[o + 1] = w * (R[a + 3] * x + R[a + 4] * y + R[a + 5] * z + T[ta + 1]) + q * (R[b + 3] * x + R[b + 4] * y + R[b + 5] * z + T[tb + 1]);
      // (forward and back it swings away from the body only, and less; and what goes sideways is lifted, or it would go into what it lies on)
      pos[o + 2] = w * (R[a + 6] * x + R[a + 7] * y + R[a + 8] * z + T[ta + 2]) + q * (R[b + 6] * x + R[b + 7] * y + R[b + 8] * z + T[tb + 2]) + (2 * THREE.MathUtils.smoothstep(z, -0.03, 0.03) - 1) * 0.5 * (Math.abs(sz) * f2 + Math.abs(aside));
    }
    (this.caster.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    return true;
  }

  /** whether the hair is still swinging */
  get busy(): boolean { return [this.sway, this.swayV, this.late].some((a) => a.some((v) => v !== 0)); }
}
