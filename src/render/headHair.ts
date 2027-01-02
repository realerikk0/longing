import * as THREE from 'three';
import { HAIR, LOCK_POINTS, hairFree, hairNet, hairOnHead, makeHair, strays, type Locks, type Veil } from '../body/hairStrands';
import { made } from '../body/prebuilt';
import { UP } from '../body/figure';
import { HEAD } from '../body/headShape';
import { UB, type Stand } from '../body/upperBody';
import { FACE_LIGHT } from './lamps';

// The hair of the head as it is drawn: single hairs, some forty-four thousand of them.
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
// is turned to a lamp and dark on the other side; on it lie strands, a millimetre or a few broad,
// that catch the light in one place and not in the next; and one hair differs a little from the
// other. On black hair, looked at with a millimetre to the pixel, lightness strays by 1 to 1.5 within
// a millimetre or two (from hair to hair), and by 2 to 4 within 5 to 20 mm (from strand to strand):
// much of the first and little of the second is wire, little of the first is satin. The picture's
// tone curve (renderer.ts) squares what is dark: at the lightness of this hair (L 10) a hundredth
// more light is a sixth of a step of lightness, and from the darkest place on the head (L 5) to the
// middle of the sheen (L 20) there is no more than 2.3 times as much of it.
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

/**
 * Where the hair hangs its bundles wave, each its own way, and many go through one another at a flat angle: there the hairs of
 * the one would all end within a centimetre, cut off square, and those of the other begin so. Therefore one lies over the
 * other from end to end: each bundle is taken to be up to so much nearer to the eye than it is, metres, by its rank
 * (Locks.rank), when it is asked what hides it, and only then. (Along the edge of the neck or of a shoulder that shifts what is
 * seen by a millimetre.)
 */
const OVER = 0.012;
/**
 * And every strand leans: when it is asked what hides it, its middle is taken to be so much nearer to the eye than it is, metres, its
 * one edge twice as much and the other not at all (`hair`: at the most, each has a lean of its own; `band`: so much of its breadth). Where two that run nearly side by side change places, the one
 * beneath then goes out in a long slant point. Flat to the eye it was cut off square, like a chip. (From afar, where a hair is
 * a pixel wide, no such end is seen, and they only glittered with every breath she takes: it goes out as a pixel grows from
 * the one of `far` to the other, metres.)
 */
const LEAN = { hair: 0.0015, band: 0.4, far: [0.0005, 0.0009] };
/** how thick a hair is drawn, metres (a real one is 0.08 mm; there are three times as many of those) */
const WIDTH = 0.00025;
/**
 * No thinner than so much of a pixel; the last part of a hair, from TIP on, is drawn softly. Beneath its soft end it goes on as far as
 * CORE and runs out to a point: the soft ends lie over one another in the order in which they are kept, not by how far off they are,
 * so the end of a lock was painted over by those of the locks behind it, and what was left of it was cut off square.
 */
const LEAST = 0.6, TIP = 0.8, CORE = 0.9;
/**
 * One hair of every lock of the long mass is a band: where the hair hangs it is so much of the breadth of
 * its lock wide, lies on the inner side of it, takes so much of the lights on the strands, and down the back is
 * so dark against the hairs before it. (With none of those lights every hair before it was a line drawn on
 * black.) The rest of the lock hides it; between those one sees hair, and not the skin or the cloth in specks.
 * `each`: so broad is one of the hairs it is drawn as, metres.
 *
 * It goes on to the end of its lock, or that would be a fan of threads one looks through. Past `ends` of its
 * length it draws in, by so much, and past `frays` the hairs it is drawn as end one by one: those at its sides
 * so much of the rest of the way sooner than the middle ones, and one up to so much sooner than the next. So a
 * lock ends in a dense point of single hairs.
 */
const BAND = { thick: 12.4, wide: 0.75, lights: 0.7, tone: 0.80, each: 0.00035, ends: 0.80, draws: 0.4, frays: 0.88, sides: 0.55, apart: 0.35 };
/** points along a hair: one of the outside and its soft end, one of those underneath and its end, one of the short ones in front and its end, one of a thin lock, long or short, and one that stands alone, long or short. (The straight lines from one of the first 28 to the next stray from the curve by 0.27 mm on the mean on the head and by 0.48 mm below it, one in a hundred by 1.1 mm) */
const POINTS = { over: 28, tip: 7, under: 19, end: 4, front: 28, point: 6, thin: 36, veil: 22, loose: 30, down: 15 };
/**
 * Where a pixel is smaller than the first of these, metres, the long thin locks and the long single hairs get another point
 * between each two: they lie over the light cloth one by one, and hung in knees over her shoulder. Where it is smaller
 * than the second, the soft ends of the mass, the thin locks of the bangs and the short single hairs do too; and where it is
 * smaller than the third, those of the outside along all their length: a few of them stand off the crown and the back of the
 * head, and were polygons against the light. And where it is larger than the fourth, every hair has only every other of its
 * points, but for those of the first kind. (The dark locks, which fill up under the rest, never get more.)
 */
const LONE = 0.00055, NEAR = 0.00036, CLOSE = 0.00025, FAR = 0.0006;
/**
 * The parting as it is seen: between the roots of the one side and of the other lies the scalp, a pale line under a
 * millimetre wide, and without it the parting is a dark furrow. The hairs that grow within so far of the line, metres, are
 * drawn in the colour of the scalp over so much of their length from the root: what such skin gives back of the lamps
 * and of the room, as far as those get to the bottom of the furrow, and of that seven tenths, since the hair beside it
 * stands over it (in the pictures she is made after the line is some seven times as light as the hair by it; in the
 * full colour of lit skin it was twice that, and a seam). (Not all of them, and each over a length of its own: `few` of
 * them keep their own colour, or the line is a stripe of paint; and toward the crown, where the hair closes over it,
 * it is half as plain.)
 */
const SCALP = { near: [0.0002, 0.0010], long: [0.0005, 0.0022], tint: [0.21, 0.155, 0.125], few: 0.45 };
/** how far aside the parting goes (hairStrands.ts: strays) by how far forward: at so many places from the first of these to the last, metres in the head's frame */
const PARTING = { from: -0.03, to: 0.09, n: 64 };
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
/** so far may the mass of the hair be from where it belongs, metres: the last seconds of the swing are less, and nobody sees them in its shadow, but the light on all of her would be reckoned anew each time */
const SLACK = 0.0001;
/** no harder than this does the head pull at the hair, m/s^2 */
const PUSH = 6;
/** what lies on the head stirs too where it hangs loose, most the single hairs, so far from its root: of the swing of the ends, and metres from the root */
const STIRS = { single: 0.35, bangs: 0.20, from: 0.02, to: 0.18 };
/** the middle of the head, from which its hair is lit as one round: how high, and how far forward, metres in the world at rest */
const MIDDLE = { y: UP.chin + 0.12, z: HEAD.z0 - 0.006 };
/** the boxes in which the way of the hair and the light on it are evened: how large, metres, how many across, up and forward, and from which corner on (three more to the sides, before, behind and above than the hair fills, one and a half below) */
export const BOX = 0.015, BOXES = [32, 53, 26], CORNER = [-0.24, UP.chin - 0.500, -0.207];
/**
 * So many locks stand one under another in the pictures of them, and the next as many beside
 * those. (One under another all of them are some 5100 rows: Chrome on Android gives no picture more
 * than 4096, whatever the card could do, and WebGL 2 itself promises 2048.)
 */
const ROWS = 2048;
/**
 * The lights on the strands: at so many heights, one so far under the other, metres, it is laid down
 * how much light a hair catches there, and between two of them it goes over from the one to the other.
 * So a light runs along a hair for some six centimetres and rises and falls softly, down to its very end:
 * the lowest of the heights lies under the longest of them. What is laid down
 * goes by the place and not by the hair: hairs of several locks lie in between one another there, and
 * those side by side catch the same light, or each would be a line by itself. `fine`, `broad`: how far
 * it is from the middle of one strand to that of the next, metres: a small one, and one of several.
 */
export const LIGHTS = { rows: 16, step: 0.057, top: UP.chin + 0.270, fine: 0.0019, broad: 0.0042 };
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

/** how far down its way a place of the hair is, in steps of LIGHTS: by its height, and on the head by how far it is from the middle of it, for there the hair runs outward */
export const downTo = (x: number, y: number, z: number) => (LIGHTS.top - y + 0.5 * Math.sqrt(x * x + (z - MIDDLE.z) ** 2)) / LIGHTS.step;
/** where round the figure a place of the hair is, metres: before the chest straight across it, else round the head and the back (`row`: how far down, in steps; near the crown the way round is short) */
function roundAt(x: number, y: number, z: number, row: number): number {
  return z > 0.03 && y < UP.chin + 0.03 ? x + 2 : Math.atan2(x, MIDDLE.z - z) * Math.min(0.11, 0.03 + 0.6 * LIGHTS.step * row);
}

/**
 * How much light each hair of a list catches at each of the heights of LIGHTS (0..255), worked out
 * once from where it passes them. It takes some 20 ms for all of them.
 */
function strandLights(L: Locks): (list: number[][]) => Uint8Array {
  const { rows, fine, broad } = LIGHTS, P = LOCK_POINTS, at = new Float32Array(L.n * rows), by = new Float32Array(L.n * rows), h = new Float32Array(P);
  for (let l = 0; l < L.n; l++) {
    const o = l * P * 4, [root, half, tip, own] = L.size.subarray(l * 4);
    for (let k = 0; k < P; k++) h[k] = downTo(L.pos[o + k * 4], L.pos[o + k * 4 + 1], L.pos[o + k * 4 + 2]);
    for (let r = 0, k = 0; r < rows; r++) {
      // (each bundle has its heights a little higher or lower than the next, or the lights would lie in rows)
      const to = r - own;
      while (k < P - 2 && h[k + 1] < to) k++;
      const u = Math.min(1, Math.max(0, (to - h[k]) / Math.max(1e-4, h[k + 1] - h[k]))), a = o + k * 4, s = (k + u) / (P - 1);
      const x = L.pos[a] + (L.pos[a + 4] - L.pos[a]) * u, y = L.pos[a + 1] + (L.pos[a + 5] - L.pos[a + 1]) * u, z = L.pos[a + 2] + (L.pos[a + 6] - L.pos[a + 2]) * u;
      // the way across the lock there: aside of the way it runs and of the way out
      const tx = L.pos[a + 4] - L.pos[a], ty = L.pos[a + 5] - L.pos[a + 1], tz = L.pos[a + 6] - L.pos[a + 2], nx = L.out[a], ny = L.out[a + 1], nz = L.out[a + 2];
      const sx = ty * nz - tz * ny, sy = tz * nx - tx * nz, sz = tx * ny - ty * nx, long = Math.hypot(sx, sy, sz) || 1, across = s < 0.35 ? THREE.MathUtils.lerp(root, half, THREE.MathUtils.smoothstep(s, 0, 0.35)) : THREE.MathUtils.lerp(half, tip, THREE.MathUtils.smoothstep(s, 0.62, 1));
      const here = roundAt(x, y, z, to), next = roundAt(x + (across * sx) / long, y + (across * sy) / long, z + (across * sz) / long, to), wide = next - here;
      at[l * rows + r] = here + 40; by[l * rows + r] = Math.abs(wide) > 0.02 ? 0 : wide;
    }
  }
  const dice = new Uint8Array(4096);
  for (let i = 0, v = 11; i < dice.length; i++) { v = (Math.imul(v, 1103515245) + 12345) & 0x7fffffff; dice[i] = v >>> 16; }
  /** a number that goes softly from one to the next as x goes on, 0..255 */
  const soft = (x: number, row: number) => { const i = x | 0, f = x - i, a = dice[(i + row * 611) & 4095], b = dice[(i + 1 + row * 611) & 4095]; return a + (b - a) * f * f * (3 - 2 * f); };
  return (list) => {
    const out = new Uint8Array(list.length * rows);
    for (let i = 0; i < list.length; i++) {
      const o = list[i][0] * rows, across = list[i][1];
      for (let r = 0; r < rows; r++) { const x = at[o + r] + across * by[o + r]; out[i * rows + r] = 0.5 * soft(x / fine, r) + 0.5 * soft(x / broad, r + 29); }
    }
    return out;
  };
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
attribute vec4 aLit0, aLit1, aLit2, aLit3;   // how much light it catches at each of the heights of LIGHTS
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
varying vec3 vBand;     // of a band: on which of the hairs it stands for the place is, and how far along them; and how far on its way out (of a hair 0)
#else
varying vec4 vSide;     // which side of the hair it is, -1 to 1; and of a band: how many hairs it stands for (of a hair 0), how far along it the place is, and a number of its own
varying vec4 vScalp;    // the scalp where this hair grows, as it is lit; and whether that is in the line of the parting (at the root: from there it goes out toward the next point)
const float PARTING[${PARTING.n}] = float[${PARTING.n}](${Array.from({ length: PARTING.n }, (_, i) => strays(PARTING.from + ((PARTING.to - PARTING.from) * i) / (PARTING.n - 1)).toFixed(6)).join(', ')});
#endif
float h1(float n) { return fract(sin(n * 78.233 + 1.7) * 43758.5453); }
void main() {
  int lock = int(aHair.x);
  bool single = aHair.x >= uSingle, leaves = single && aMore.x > 0.0, band = aMore.y > ${f(0.75 * BAND.thick)};
  float seed = aHair.w, t = position.x;
  vec4 size = texelFetch(uSize, ivec2(lock % 256, lock / 256), 0);
  float rank = floor(size.w) / 255.0;
  size.w = 2.0 * fract(size.w);
  // each ends at its own length, those of the bangs over a quarter of it: their ends are feathered; and a wisp grows thinner from hair to hair over the lower half of its own (did they end together it would be a claw)
  bool bangs = !single && aHair.x >= uBangs;
  float whole = h1(seed);
  whole = single && aMore.z > ${f(DARK)} ? 1.0 - 0.5 * whole : 1.0 - (bangs ? 0.24 : 0.07) * whole * whole;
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
  float breadth = 2.0 * across;
  // (one in thirty strays from its lock, and more of the thin ones do; not where it bends over by the parting, or it would stand up there in a loop)
  float stray = single || band ? 0.0 : step(0.97 - 0.35 * aMore.z, h1(seed + 3.0)) * smoothstep(0.03, 0.15, s);
  float deep = mix(0.0006, 0.45 * across + 0.0005, smoothstep(0.0, 0.12, s)) * (1.0 + 1.1 * stray);
  // (Where the hair hangs a lock has no edge: some of its hairs lie closer to its line, some
  // further off, up to half as far again, and those are finer. So one lock runs into the next, and
  // the mass ends in single hairs, not in a cut line.)
  float off = h1(seed + 17.0), hung = single ? 0.0 : smoothstep(0.2, 0.55, s);
  off *= off;
  across *= 1.0 + 0.8 * stray + (off - 0.33) * hung;
  // (within a lock the hairs change places on the way down)
  float turn = band ? 0.0 : (h1(seed + 9.0) - 0.5) * 2.2 * s;
  vec2 q = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * aHair.yz;
  vec2 by = vec2(across * q.x, (0.5 + 0.5 * q.y) * deep);
  // the waver of the hair
  by += (0.0005 + 0.0004 * smoothstep(0.3, 0.8, s) + 0.0012 * stray) * smoothstep(0.02, 0.2, run) * vec2(sin(run * 47.0 + 40.0 * seed), sin(run * 36.0 + 23.0 * seed));
  // (a hair of a wisp bends a little its own way, by up to a twelfth of how far it has come: bent all alike they are the teeth of a comb.
  // No more than 3 mm, and 1.25 mm in the dark small locks that fill up under the rest and hang over the shoulders: further apart these are no strands any more but a grey net)
  // (Those of a thin lock, which hangs clear of the rest, waver more than the others, or they would be one before the neck.)
  by.x += single ? (h1(seed + 23.0) - 0.5) * min(0.17 * run, aMore.z > ${f(DARK)} ? 0.006 : 0.0025) * s : aMore.z > 0.0 ? 0.0017 * smoothstep(0.10, 0.25, run) * sin(run * 41.0 + 29.0 * seed) : 0.0;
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
  wide *= 1.0 - 0.45 * hung * smoothstep(0.3, 0.9, off);
  float shows = band ? 1.0 - smoothstep(${f(UP.chin + 0.02)}, ${f(UP.chin + 0.09)}, p.y) : 0.0;
  if (band) {
    // (a lock is a quarter as deep as it is broad: seen from its side the band is so much narrower, and in the middle of it, or it would stand out beside the lock as a strap)
    vec3 outOf = (viewMatrix * vec4(N, 0.0)).xyz;
    float aslant = min(1.0, abs(dot(outOf, side)));
    wide = mix(${f(WIDTH)}, ${f(BAND.wide)} * (breadth * sqrt(1.0 - aslant * aslant) + deep * aslant), shows) * (1.0 - ${f(BAND.draws)} * smoothstep(${f(BAND.ends)}, 1.0, t));
    mv.xyz += 0.5 * deep * aslant * outOf;
  }
  float drawn = single ? wide : max(wide, least) * step(aMore.x * least, wide);
#ifdef SOFT
  // (a pixel wider than it is: its edges are drawn as soft as a line's that is only partly in a pixel.
  // Each is drawn three times as thick as a hair is: what stands alone lets nearly half of what
  // lies behind it through, but at its root)
  float alone = max(0.45 * aMore.z, single ? 0.4 : 0.0) * (leaves ? 1.0 : smoothstep(0.01, 0.05, run));
  vSoft = vec4(position.y, drawn / pixel, drawn > 0.0 ? drawn / pixel + 1.0 : 0.0, (leaves ? smoothstep(0.0, aMore.x, run) : 1.0) * (1.0 - alone) * (1.0 - smoothstep(single ? 0.75 : 0.92, 1.0, t)));
  vBand = band ? vec3(0.5 * position.y * shows * wide * ${f(1 / BAND.each)} + 19.0 * seed + 0.7 * sin(31.0 * run + 5.0 * seed), 55.0 * run, 0.001 + smoothstep(${f(BAND.frays)}, 1.0, t)) : vec3(0.0);
  drawn = vSoft.z * pixel;
#else
  // (under its soft end; one hardly wider than a pixel has no more than that end)
  float point = t > ${f(TIP + 0.001)} ? (1.0 - smoothstep(${f(TIP)}, ${f(CORE)}, t)) * smoothstep(1.0, 2.0, drawn / pixel) : 1.0;
  vSide = vec4(position.y * point, band ? shows * wide * ${f(1 / BAND.each)} : 0.0, run, seed);
  drawn *= point;
#endif
  mv.xyz += side * position.y * 0.5 * drawn;
  gl_Position = projectionMatrix * mv;
  // (all by one height, long and short, thick and single, or what crosses would not lie in one order; what only fills up under the rest has no rank)
  mv.z += ${f(OVER)} * rank * (1.0 - smoothstep(${f(UP.chin + 0.02)}, ${f(UP.chin + 0.12)}, p.y));
  // (toward the eye only, or it would go under the skin it lies on)
  float lean = (2.0 * h1(seed + 29.0) - 1.0) * (1.0 - smoothstep(${f(LEAN.far[0])}, ${f(LEAN.far[1])}, pixel));
  mv.z += (band ? ${f(LEAN.band)} * wide : ${f(LEAN.hair)} * smoothstep(0.01, 0.08, run)) * (lean * position.y + abs(lean));
  gl_Position.z = gl_Position.w * (projectionMatrix[2].z * mv.z + projectionMatrix[3].z) / (projectionMatrix[2].w * mv.z + projectionMatrix[3].w);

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
  // (how far it runs askew to the hair about it, where it hangs: there one lock lies across another)
  vec3 way = turnBy * (2.0 * textureLod(uWay, box, 0.0).xyz - 1.0);
  float askew = (1.0 - smoothstep(0.80, 0.95, dot(T, way))) * hangs;
  T = mix(T, way, mix(mix(0.50, 0.05, line), mix(0.50, 0.10, low), hangs));
  T = normalize(T - mix(0.5 - 0.5 * line, 0.12, hangs) * dot(T, outward) * outward);
  vec3 F = normalize(mix(normalize(outward - dot(outward, T) * T), N, 0.15));
  // How much a hair takes of all the light: at the root it stands in the shade of the others; what
  // lies deeper in its lock, and at its sides, gets less; and no lock is quite like the next, nor
  // any hair. (Hair against hair only by 5 in a hundred at the most, before the chest, where one stands near
  // to it, by 10: with a third every hair is a drawn line, and with the sides of a lock half as light as
  // its middle each lock is a cord.)
  float own = h1(seed + 13.0) - 0.5, about = size.w - 0.5, which = h1(aHair.x + 0.37);
  float level = clamp((${f(LIGHTS.top)} - p.y + 0.5 * length(p.xz - vec2(0.0, ${f(MIDDLE.z)}))) * ${f(1 / LIGHTS.step)} + size.w, 0.0, ${f(LIGHTS.rows - 1)});
  const vec4 ROW = vec4(0.0, 1.0, 2.0, 3.0);
  float caught = dot(max(vec4(0.0), 1.0 - abs(level - ROW)), aLit0) + dot(max(vec4(0.0), 1.0 - abs(level - 4.0 - ROW)), aLit1) + dot(max(vec4(0.0), 1.0 - abs(level - 8.0 - ROW)), aLit2) + dot(max(vec4(0.0), 1.0 - abs(level - 12.0 - ROW)), aLit3);
  // Soft lights lie over all of it, two centimetres broad and eight long, drawn out along the hair;
  // at their edges they break up into single hairs. On the head they stir the tone by a fifth, at its sides
  // by a quarter, in front by four tenths; and where the hair hangs, before the chest and down the back, its waves
  // are seen by them: two and a half times as much light on one place as beside it. (They go by the place and not by the lock:
  // the locks run into one another, and what is light and dark from lock to lock is so from hair to
  // hair where they do. Across the hair is, on the sides of the head, forward and up; at the back
  // of it, and where it hangs, to the side.)
  float before = smoothstep(-0.04, 0.03, p.z), behind = 1.0 - before, front = before * hangs, flanks = smoothstep(0.45, 0.85, abs(bulk.x)), down = 1.0 - smoothstep(${f(UP.chin - 0.02)}, ${f(UP.chin + 0.08)}, p.y), wander = 1.5 * sin(19.0 * p.y) + 1.4 * own;
  float spots = mix(sin(150.0 * (p.z - 0.7 * p.y + p.x * mix(0.4, 1.0, behind)) + wander), sin(190.0 * p.x + 120.0 * p.z * behind + wander), down) * sin(38.0 * p.y + 25.0 * p.x + 1.6 * own), bright = max(0.0, spots);
  // On that lie the lights of the strands (LIGHTS): two millimetres or a few more broad and some
  // six centimetres long, they thin out toward both ends, and between them it is dark. Where the hair
  // hangs they are half of what is light; on the head, where it lies close, they stir its tone by three tenths, and at its sides by four: all
  // of one tone those are a helmet. And a bundle catches the light in its own places too, some four centimetres long and one
  // from the next by 16, its locks a little sooner or later than one another, and each of them in
  // places of its own besides: on the back of the head, where one looks along the hair, hardly at all, or its
  // bundles are stripes, and most where it hangs down the back and they part and cross. (There the lightness of the
  // hair strays by 1 to 1.5 within 2 mm, by 2 within 7 and by more than 2 within 25: a few broad lights and not many
  // thin ones, which are scratches.) (All this goes by the bundle and the lock: where locks run into one another
  // the hairs of a dark one lie across a light one, and each is a line or a torn edge. So it is less
  // than what goes by the place; and where one lock lies across another, and is seen in short pieces
  // between its hairs, the lights of both are weaker. Before the chest one hair catches such a light a
  // little sooner than the next, and within a lock it goes from side to side: hairs side by side of one
  // tone are there a flat stroke that ends in steps.)
  float lights = 0.5 + 0.5 * sin(6.2832 * which + 42.0 * run + 2.2 * q.x), shared = 0.5 + 0.5 * sin(9.4 * size.w + 38.0 * run + 1.2 * q.x), shines = smoothstep(mix(0.44, 0.36, hangs * behind), mix(0.88, 0.80, hangs * behind), caught + 0.35 * own * front) * (1.0 - ${f(1 - BAND.lights)} * shows);
  lights *= lights; shared *= shared;
  float strands = 1.0 + mix(mix(0.85, 1.25, flanks), mix(1.2, 0.95, before), hangs) * (1.0 - 0.7 * askew) * (shines - 0.2) + mix(mix(0.10, 0.55, before), mix(0.70, 0.35, before), hangs) * (0.44 * lights * lights + 0.66 * shared * shared - 0.24);
  strands *= 1.0 + 0.30 * front * sin(31.4 * which + 25.0 * run + 7.0 * q.x);
  // (few of the soft ones toward the ends: there the hairs cross, and where it is light each shows)
  bright *= bright * mix(0.8, 1.0, smoothstep(${f(UP.chin - 0.27)}, ${f(UP.chin - 0.12)}, p.y));
  // (A bundle that were lighter than the next from the crown to its end would be a stripe: on the back of the head, where it lies smooth, it is so by a quarter at the most, on its sides by four tenths, and by a fifth where it hangs down the back. In front, where they part and cross, by four tenths too.)
  float takes = (1.0 + mix(mix(mix(0.45, 0.85, flanks), 0.40, hangs), 0.80, before) * about) * mix((1.0 + mix(mix(0.20, 0.27, flanks), 0.43, before) * spots) * mix(0.90, 1.0, before), mix(0.72, 0.74, before) + mix(1.20, 1.10, before) * bright, hangs) * (1.0 + mix(0.10, 0.20, front) * own) * (single ? mix(1.0, strands, 0.4) : strands) * (1.0 + mix(0.22 * smoothstep(${f(UP.chin + 0.01)}, ${f(UP.chin + 0.09)}, p.y) + 0.16 * smoothstep(${f(UP.chin + 0.165)}, ${f(UP.chin + 0.215)}, p.y), 0.18 * smoothstep(${f(UP.chin + 0.125)}, ${f(UP.chin + 0.175)}, p.y), before)) * (single ? mix(0.75, 1.0, hangs) : 1.0);
  // (Of the lengths what lies before the chest hangs in the shade of the head, and is nearly black between
  // its lights: three tenths less gets there than the grid says, or an eighth on the side that is turned away
  // from the key lamp, where little gets anyway. What hangs at the sides stands out of it, seen from there, and
  // the ends come out below it. Down the back it is less and less from the neck on, by a sixth at the last.)
  float flank = 1.0 - max(before, 1.0 - smoothstep(-0.10, -0.05, p.z)) * (1.0 - smoothstep(0.100, 0.130, abs(p.x)) * smoothstep(0.4, 0.9, abs(V.x)));
  takes *= 1.0 + mix(before * mix(-0.30, -0.12, smoothstep(-0.03, 0.03, ${f(AWAY)} * p.x)), 0.12, flank) * (1.0 - smoothstep(${f(UP.chin - 0.11)}, ${f(UP.chin - 0.02)}, p.y)) * smoothstep(${f(UP.chin - 0.31)}, ${f(UP.chin - 0.20)}, p.y);
  takes *= (leaves ? 1.0 : mix(mix(0.6, 1.1, line), 1.0, smoothstep(0.008, 0.050, run))) * mix(0.64, 0.74, clamp(0.5 + 0.5 * q.y, 0.0, 1.0)) * (1.0 - 0.1 * min(1.0, q.x * q.x));
  takes *= (1.0 - 0.18 * behind * (1.0 - smoothstep(${f(UP.chin - 0.25)}, ${f(UP.chin + 0.04)}, p.y))) * (1.0 - ${f(1 - BAND.tone)} * shows * behind);
  // What gets here through the rest of the hair, from each lamp and from the room: of a lamp what
  // gets to all the hair about this place, and less of it the more hair lies over this one, down to a
  // seventh, that comes through however much it is (before the chest, where light falls straight into the gaps between
  // the locks and shows how deep they are, down to a thirtieth). (By the
  // cheeks and the neck, in the hollow behind the bangs, a third of all light is there whatever lies before
  // it, and on the side that is turned to the key lamp two thirds: it comes back from the skin, and without
  // it the hair there is a hole.)
  float beside = mix(0.65, 0.32, smoothstep(-0.03, 0.03, ${f(AWAY)} * p.x)) * (1.0 - smoothstep(${f(UP.chin + 0.06)}, ${f(UP.chin + 0.15)}, p.y)) * smoothstep(${f(UP.chin - 0.16)}, ${f(UP.chin - 0.03)}, p.y), clearAbove = max(mix(b4.w, c4.w, u), 0.48 * low);
  // (Past the neck one looks at the inner side of what hangs behind it: of the light there a third is missing.)
  float inner = smoothstep(0.0, 0.35, -dot(outward, V)) * behind * (1.0 - smoothstep(${f(UP.chin + 0.06)}, ${f(UP.chin + 0.10)}, p.y)) * smoothstep(${f(UP.chin - 0.12)}, ${f(UP.chin - 0.07)}, p.y);
  takes *= 1.0 - 0.3 * inner;
  vec4 comes = textureLod(uReach, box, 0.0);
  vec4 lamp = (beside + (1.0 - beside) * mix(mix(0.15, 0.03, front), 1.0, smoothstep(0.05, 0.55, clearAbove)) * comes) * takes;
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
  float sky = (0.15 + beside + (0.85 - beside) * 0.85 * (1.0 - exp(-2.5 * clearAbove))) * takes * (1.0 - 0.35 * turned);
  // Of the room a thread mirrors what lies on a cone about it. Three places on that are looked at,
  // the one over against the eye and one to either side: how near each is to the ceiling, and
  // whether it can be seen from there at all or lies behind the hair. (Toward the ends the hair
  // hangs straight down and looks the ceiling no more in the face: the wall before it and the
  // floor, which are lit too, come to that there, or it would be a black hole.)
  vec3 along = -dot(T, V) * T, toEye = V + along, sideways = cross(T, V);
  float lift = mix(0.05, 0.15, before) * about + 0.08 * spots + 0.75 * (1.0 - smoothstep(${f(UP.chin - 0.22)}, ${f(UP.chin - 0.13)}, p.y));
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
  // there between the eye and the forehead. She turns her head by 20 degrees at the most, too
  // little to turn the egg with it.)
  const vec3 EGG = vec3(0.072, 0.145, 0.065);
  vec3 past = cross((vec3(0.0, ${f(UP.chin + 0.045)}, ${f(HEAD.z0 + 0.0205)}) - p) / EGG, normalize(V / EGG));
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
    8.0 * thin * thin * open * smoothstep(0.05, 0.40, clearAbove) + 0.5 * brow + 1.0 * fringe * lamp[0] + 0.4 * max(0.0, -N.y) + 0.6 * away + hangs * (0.20 * bright * shines + 0.35 * mirrored * mirrored) * before),
    max(low, 0.35 * (1.0 - smoothstep(-0.55, 0.15, bulk.z))));
  // (Of the bangs beyond the forehead the inner side is seen. No lamp gets there, but it looks at the lit forehead, and mirrors that: without it there is a black hole beside the brow.)
  room.z = max(room.z, 0.7 * smoothstep(0.0, 0.4, -facing) * smoothstep(0.02, 0.05, p.z) * smoothstep(${f(UP.chin + 0.05)}, ${f(UP.chin + 0.10)}, p.y));
  // (So does what hangs behind the neck: it looks at the skin of that, most on the side of the key lamp.)
  room.z = max(room.z, 0.35 * inner * strands * mix(1.0, 0.6, smoothstep(-0.03, 0.03, ${f(AWAY)} * p.x)));
  // no two hairs are of one colour, nor are two locks, and the ends are paler; the scales of a hair lean toward its end, those of one more than those of another
  vec3 tone = vec3((1.0 + 0.1 * own + mix(0.15, 0.30, before) * about) * (1.0 + 0.25 * smoothstep(0.45, 1.0, s)), 0.07 + 0.02 * own + 0.03 * spots + 0.04 * about, low);
  vGiven = given(T, V, lamp, tone, room);
  // (What the locks lose in contrast by being lit in part as all the hair about them is given back
  // here, about a lightness of 7 to 8, the middle of the lengths: lighter than that it grows lighter,
  // darker darker.)
  vGiven *= pow(clamp(vGiven.g / mix(0.036, 0.033, low), 0.05, 2.5), 0.12);
  // (And no hair grows lighter than some L 27, however much comes together in one place: a few at L 40 among
  // others at 10 are bright wires. Up to L 20 this changes less than half a step.)
  float most = vGiven.g * vGiven.g / (0.075 * 0.075);
  vGiven *= pow(1.0 + most * most * most, -1.0 / 6.0);
  // (Black hair, and yet no grey: the more a lock gives back the warmer it is, most of all in the lengths,
  // where it is paler. What shines on the surface alone is as blue as the lamps behind her, and light at
  // L 20 would be violet there. An a* of 3 with next to no b* down the back; before the chest, where it is
  // seen against the skin and the light cloth, it turns so a little sooner, and a* is 4 and b* 1 to 2: more
  // of either and the hair is brown.)
  vGiven *= mix(vec3(1.0, 1.0, 1.0 - 0.03 * low * behind), mix(vec3(1.08, 0.985, 1.02), mix(vec3(1.13, 0.973, 0.93), vec3(1.10, 0.980, 0.96), before), low), smoothstep(mix(0.045, mix(0.030, 0.022, before), low), mix(0.090, 0.070, low), vGiven.g) * (1.0 - 0.7 * skin));
#ifndef SOFT
  // the scalp in the parting (SCALP): lit as skin that faces out of the hair there
  float hz = (p.z - ${f(HEAD.z0)}) / ${f(HEAD.s)}, gx = clamp((hz - ${f(PARTING.from)}) * ${f((PARTING.n - 1) / (PARTING.to - PARTING.from))}, 0.0, ${f(PARTING.n - 1.001)});
  int gi = int(gx);
  float lineX = (${f(HAIR.part)} + mix(PARTING[gi], PARTING[gi + 1], gx - float(gi))) * ${f(HEAD.s)};
  float inLine = t > 0.0 || single ? 0.0 : (1.0 - smoothstep(${f(SCALP.near[0])}, ${f(SCALP.near[1])}, abs(p.x - lineX))) * smoothstep(${f(UP.chin + 0.150)}, ${f(UP.chin + 0.175)}, p.y) * smoothstep(${f(HAIR.crown - 0.010)}, ${f(HAIR.crown + 0.006)}, hz);
  inLine *= step(${f(SCALP.few)}, h1(seed + 43.0)) * mix(0.5, 1.0, h1(seed + 41.0)) * mix(0.6, 1.0, smoothstep(0.015, 0.065, hz));
  vec4 gets = comes * max(vec4(0.0), vec4(dot(outward, uLampDir[0]), dot(outward, uLampDir[1]), dot(outward, uLampDir[2]), dot(outward, uLampDir[3])));
  vScalp = vec4(${v3(SCALP.tint)} * (0.318 * (uLampColor[0] * gets.x + uLampColor[1] * gets.y + uLampColor[2] * gets.z + uLampColor[3] * gets.w) + 0.46 * (0.15 + 0.85 * (1.0 - exp(-2.5 * clearAbove)))), inLine);
#endif
}`;

const FRAG = /* glsl */ `
precision highp float;
varying vec3 vGiven;
#ifdef SOFT
varying vec4 vSoft;
varying vec3 vBand;
#else
varying vec4 vSide;
varying vec4 vScalp;
#endif
float h2(vec2 n) { return fract(sin(dot(n, vec2(12.9898, 78.233))) * 43758.5453); }
float lines(vec2 at) {
  vec2 i = floor(at), u = at - i;
  u = u * u * (3.0 - 2.0 * u);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), u.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), u.x), u.y);
}
#include <common>
void main() {
#ifdef SOFT
  // how much of the pixel the hair covers: all, some at its edge, and never more than it is wide
  float light = 1.0, left = vSoft.w, shown = 1.0 - smoothstep(0.35, 0.95, fwidth(vBand.x));
  // (the end of a band: the hairs it stands for, as in the rest of it, and each of them ends in its own place)
  if (vBand.z > 0.0) {
    light += 1.4 * shown * (lines(vBand.xy) - 0.5) - 0.15 * smoothstep(0.6, 1.0, abs(vSoft.x));
    float last = 1.0 - ${f(BAND.sides)} * vSoft.x * vSoft.x - ${f(BAND.apart)} * mix(0.5, lines(vec2(vBand.x, 0.5)), shown);
    left *= 1.0 - smoothstep(last - 0.12, last + 0.12, vBand.z);
  }
  gl_FragColor = vec4(vGiven * light, clamp(0.5 * vSoft.y + 0.5 - 0.5 * vSoft.z * abs(vSoft.x), 0.0, min(1.0, vSoft.y)) * left);
#else
  // (a thread is round: at its sides it is turned away, and darker)
  float light = mix(0.9, 1.05, sqrt(max(0.0, 1.0 - vSide.x * vSide.x)));
  // Near to one sees the bands between the hairs before them, some five pixels broad: of one tone each would be the stroke of
  // a brush. So they are drawn as the hairs they stand for: lines along them, one lighter, the next darker by up to
  // seven tenths, that come and go within two centimetres. Where a line is finer than a pixel they are of one tone after all.
  vec2 at = vec2(0.5 * vSide.x * vSide.y + 19.0 * vSide.w + 0.7 * sin(31.0 * vSide.z + 5.0 * vSide.w), 55.0 * vSide.z);
  float shown = 1.0 - smoothstep(0.35, 0.95, fwidth(vSide.x) * 0.5 * vSide.y);
  if (vSide.y > 0.5) {
    light *= 1.0 + 1.4 * shown * (lines(at) - 0.5) - 0.15 * smoothstep(0.6, 1.0, abs(vSide.x));
  }
  // (the scalp in the parting, over the first millimetres of a hair that grows in its line)
  float scalp = smoothstep(0.35, 0.60, vScalp.w) * (1.0 - smoothstep(${f(SCALP.long[0])}, ${f(SCALP.long[1])}, vSide.z));
  gl_FragColor = vec4(mix(vGiven * light, vScalp.rgb, scalp), 1.0);
#endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

type Strands = THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

/** what the hairs are drawn with: those of the mass, or (`soft`) the thin and the single ones, which lie softly over the picture */
export const strandMaterial = (soft: boolean, uniforms: Record<string, THREE.IUniform> = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, uniforms, transparent: soft, depthWrite: !soft, defines: soft ? { SOFT: 1 } : {} });
/** and what is there for its shadow alone */
export const casterMaterial = () => new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });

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

  /** hair of another colour: so many times the tone it has, by colour (body/characters.ts); what its surface mirrors stays */
  tint(by: readonly [number, number, number]) {
    for (const k of ['uTint', 'uBrown', 'uGlow', 'uThrough']) { const c = this.uniforms[k].value as THREE.Color; c.setRGB(c.r * by[0], c.g * by[1], c.b * by[2]); }
  }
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
  /** how head and chest stood when the mass was last brought to where it belongs, and how far it had swung then */
  private stood = '';
  private hangs = [0, 0];

  /** `lamps`: the lamps of the room, the one with a shadow first; `given`: the hair of a hairstyle as a worker made it (else that of the one she wears from the start) */
  constructor(rig: Stand, private readonly lamps: THREE.DirectionalLight[] = [], given?: ReturnType<typeof makeHair>) {
    const toward = lamps.slice(0, 4).map((l) => new THREE.Vector3().subVectors(l.position, l.target.position).normalize());
    const dirs = toward.map((d) => d.toArray());
    let hair = given ?? made('hair', () => makeHair(dirs, FACE_LIGHT));
    // (made for other lamps than those that are there: made again)
    if (!given && (hair.lamps.length !== dirs.length || hair.lamps.some((d, i) => d.some((v, k) => Math.abs(v - dirs[i][k]) > 1e-6)))) hair = makeHair(dirs, FACE_LIGHT);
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
    this.caster = new THREE.Mesh(cast, casterMaterial());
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
    // (the rank of a lock and the number of its own go together in the last of the four)
    L.size.forEach((v, i) => { size[i] = i % 4 < 3 ? v : 0.5 * Math.min(0.9999, v) + Math.round(255 * L.rank[i >> 2]); });
    const uniforms = this.uniforms = {
      uLock: { value: locks(L.pos) }, uOut: { value: locks(L.out) }, uWay: { value: round(way) }, uReach: { value: round(reach) }, uSize: { value: tex(size, 256, rows) }, uSingle: { value: L.n - L.loose - 0.5 }, uBangs: { value: L.n - L.loose - L.bangs - 0.5 },
      uHead: { value: new THREE.Matrix4() }, uChest: { value: new THREE.Matrix4() }, uSwayX: { value: new THREE.Vector4() }, uSwayZ: { value: new THREE.Vector4() }, uLateX: { value: new THREE.Vector4() }, uLateZ: { value: new THREE.Vector4() }, uPixel: { value: 0.001 },
      uLampDir: { value: [0, 1, 2, 3].map((i) => toward[i] ?? new THREE.Vector3(0, 1, 0)) }, uLampColor: { value: [0, 1, 2, 3].map(() => new THREE.Color(0, 0, 0)) },
      // its own colour, what its surface gives back, and the light of the room as it is mirrored: that of the ceiling on the head, and what comes back from the figure and the floor further down, which is warmer
      uTint: { value: new THREE.Color(0.00765, 0.0070, 0.0070) }, uShine: { value: new THREE.Color(0.03635, 0.0340, 0.0349) }, uRoom: { value: new THREE.Color(0.03535, 0.0369, 0.0421) }, uLow: { value: new THREE.Color(0.0376, 0.0387, 0.0382) },
      // how strong the highlight of each lamp is, and how broad (radians; handed over as one over twice its square): all of them are spread, the fill, a wide white card, most. (The locks of a head lie some 0.15 one from another: with lights narrower than that each lights a few of them, and they stand out as stripes)
      uGloss: { value: new THREE.Vector4(0.49, 0.97, 1.85, 1.14) }, uLobe: { value: new THREE.Vector4().fromArray([0.19, 0.35, 0.26, 0.26].map((b) => 1 / (2 * b * b))) },
      // the second highlight, of light that has been inside; the brown of thin hair with the light behind it, that of the room and that of a lamp
      uBrown: { value: new THREE.Color(0.0085, 0.0055, 0.00455) }, uGlow: { value: new THREE.Color(0.0245, 0.0168, 0.0142) }, uThrough: { value: new THREE.Color(0.04435, 0.0429, 0.04275) },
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
        // (one is up to a quarter thicker or thinner than the next; and the first of a lock of the long mass is its band)
        if (k === 0 && kind < 2 && casts > 0.5 && l < L.n - L.loose - L.bangs) list.push([l, 0, -1, own, BAND.thick, clear, 0]);
        else list.push([l, across, r * Math.sin(a), own, thick * (0.75 + 0.5 * ((own * 7.13) % 1)), clear, 0]);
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
    const lit = strandLights(L), kept = new Map<number[][], THREE.InterleavedBufferAttribute[]>();
    /** the lights of the hairs of a list, four heights to a part (its soft ends have the same as the rest of it) */
    const litOf = (list: number[][]) => {
      let a = kept.get(list);
      if (!a) { const b = new THREE.InstancedInterleavedBuffer(lit(list), LIGHTS.rows); kept.set(list, a = [0, 4, 8, 12].map((o) => new THREE.InterleavedBufferAttribute(b, 4, o, true))); }
      return a;
    };
    const size2 = new THREE.Vector2();
    /** the hairs of a list from one part of their length to another, in so many points (and as many again between them where a pixel is smaller than `fine`, metres: nought for never) */
    const strands = (list: number[][], from: number, to: number, count: number, soft: boolean, fine = soft ? NEAR : 0): Strands => {
      const points = fine > 0 ? 2 * count - 1 : count, g = new THREE.InstancedBufferGeometry(), strip = new Float32Array(points * 6), idx: number[] = [], n = list.length;
      for (let k = 0; k < points; k++) for (let e = 0; e < 2; e++) { strip[(k * 2 + e) * 3] = from + ((to - from) * k) / (points - 1); strip[(k * 2 + e) * 3 + 1] = e * 2 - 1; }
      // (one after the other: all the points; every other one; and of what is fine every fourth, but for the thin locks and the long single hairs: over the cloth one sees each by itself, and it would hang in knees)
      const alone = list === lists.thin || list === lists.loose, lies = (fine > 0 && !alone ? [1, 2, 4] : [1, 2]).map((by) => {
        const start = idx.length;
        for (let k = 0; k < points - 1; k += by) { const a = k * 2, b = Math.min(points - 1, k + by) * 2; idx.push(a, a + 1, b, a + 1, b + 1, b); }
        return [start, idx.length - start];
      });
      if (fine <= 0) lies.unshift(lies[0]); else if (alone) lies.push(lies[1]);
      g.setAttribute('position', new THREE.BufferAttribute(strip, 3));
      g.setAttribute('aHair', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((h) => h.slice(0, 4))), 4));
      g.setAttribute('aMore', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((h) => [h[6], h[4], h[5]])), 3));
      litOf(list).forEach((a, i) => g.setAttribute(`aLit${i}`, a));
      g.setIndex(idx);
      const m = strandMaterial(soft, uniforms);
      const mesh = new THREE.Mesh(g, m), single = list === lists.dark || list === lists.loose || list === lists.down;
      // (how wide the thinnest hair that is drawn can get before this one is left out all along itself)
      const goes = Float32Array.from(list, (h) => (WIDTH * h[4]) / h[6]);
      mesh.frustumCulled = false;
      // What is drawn softly goes in this order, from wherever one looks: the dark locks that fill up
      // under the rest, the fine loose hair, and the soft ends of the mass, which by the ears are the
      // ends of the bangs and lie over both. (Left to itself three.js goes by the middle of these
      // ribbons as they are kept, and turns them about when the eye passes from one side of her to
      // the other. The lashes of the eye that is nearer come before all of it, and those of the other after it: eyes.ts.)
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
        const [first, long] = lies[px * off < fine ? 0 : px * off > FAR ? 2 : 1];
        g.setDrawRange(first, long);
        this.lamps.slice(0, 4).forEach((l, i) => uniforms.uLampColor.value[i].copy(l.color).multiplyScalar(l.intensity));
        m.uniformsNeedUpdate = true;
      };
      return mesh;
    };
    // (the hairs of the outside but for their ends, what lies under them, and what rises over the forehead; those ends; then the thin locks and the single hairs)
    this.mesh.add(strands(lists.over, 0, CORE, POINTS.over, false, CLOSE), strands(lists.under, 0, CORE, POINTS.under, false), strands(lists.front, 0, CORE, POINTS.front, false));
    this.mesh.add(strands(lists.over, TIP, 1, POINTS.tip, true), strands(lists.under, TIP, 1, POINTS.end, true), strands(lists.front, TIP, 1, POINTS.point, true));
    this.mesh.add(strands(lists.thin, 0, 1, POINTS.thin, true, LONE), strands(lists.veil, 0, 1, POINTS.veil, true), strands(lists.dark, 0, 1, POINTS.loose, true, 0), strands(lists.loose, 0, 1, POINTS.loose, true, LONE), strands(lists.down, 0, 1, POINTS.down, true), this.caster);
    this.update(rig, 0, false);
  }

  /** it is shown no more (another hairstyle takes its place): what the graphics card holds of it is given back */
  dispose() {
    for (const m of this.mesh.children as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    for (const u of Object.values(this.uniforms)) if (u.value instanceof THREE.Texture) u.value.dispose();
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
   * stirred a little by the air while `lively`. Returns whether what throws its shadow has moved.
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
    const stands = `${R[h * 9].toFixed(6)} ${R[h * 9 + 1].toFixed(6)} ${R[h * 9 + 5].toFixed(6)} ${T[h * 3].toFixed(5)} ${T[h * 3 + 1].toFixed(5)} ${T[h * 3 + 2].toFixed(5)} ${R[c * 9 + 1].toFixed(6)} ${T[c * 3].toFixed(5)} ${T[c * 3 + 2].toFixed(5)}`;
    const key = `${[...this.sway, ...this.late].map((v) => v.toFixed(5)).join(' ')} ${stands}`;
    if (key === this.was) return false;
    this.was = key;
    const a = h * 9, b = c * 9, ta = h * 3, tb = c * 3, u = this.uniforms, { sway, late } = this;
    u.uHead.value.set(R[a], R[a + 1], R[a + 2], T[ta], R[a + 3], R[a + 4], R[a + 5], T[ta + 1], R[a + 6], R[a + 7], R[a + 8], T[ta + 2], 0, 0, 0, 1);
    u.uChest.value.set(R[b], R[b + 1], R[b + 2], T[tb], R[b + 3], R[b + 4], R[b + 5], T[tb + 1], R[b + 6], R[b + 7], R[b + 8], T[tb + 2], 0, 0, 0, 1);
    u.uSwayX.value.set(sway[0], sway[2], sway[4], sway[6]); u.uSwayZ.value.set(sway[1], sway[3], sway[5], sway[7]);
    u.uLateX.value.set(late[0], late[2], late[4], late[6]); u.uLateZ.value.set(late[1], late[3], late[5], late[7]);
    // The mass, which only throws the shadow and stands in the way of the rays, goes by the mean of them, and
    // while head and chest stand still, only when that is some way from where it hangs.
    const mean = (c: number) => (late[c] + late[c + 2] + late[c + 4] + late[c + 6]) / 4, sx = mean(0), sz = mean(1);
    if (stands === this.stood && Math.hypot(sx - this.hangs[0], sz - this.hangs[1]) < SLACK) return false;
    this.stood = stands;
    this.hangs[0] = sx; this.hangs[1] = sz;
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
