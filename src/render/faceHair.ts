import * as THREE from 'three';
import { faceFront } from '../body/headModel';
import { BROW_ENDS, FACE, HEAD, browAt, lidEdges, lowerLashRoot } from '../body/headShape';
import { BROW_LIFTS, fromAbove, lidAxis, lidTurn } from './facePaint';
import { DISPLAY_COLOR } from './renderer';

// The short hairs of the face: the lashes and the eyebrows, each hair on its own.
//
// A hair is a narrow ribbon along a curve, turned with its breadth to the camera. From where a
// face is looked at nearly all of them are thinner than a pixel. Such a hair is drawn a good
// pixel wide and covers only so much of what is behind it as it would of that pixel: so the hairs
// together are as dense from afar as from near by, and none of them stands out as a stroke.
//
// They give no light of their own but take it from what is behind them: its colour is multiplied
// by theirs. So a brow in the shade is as much in the shade as the skin it grows on, and the
// hairs may be drawn in any order.

/**
 * One hair: points along it from its root (metres), how wide it is where it is widest, how light it
 * is (0: the darker of the two colours it is drawn with, 1: the lighter); if it stands on a lid, how
 * far it turns when the lid is shut (radians), and the height of the axis it turns about; and how much
 * further forward and up its tip reaches for who looks from beside it (metres).
 */
export interface Hair { p: number[][]; wide: number; light: number; lid?: [number, number]; ahead?: [number, number] }

export function hairGeometry(hairs: Hair[]): THREE.BufferGeometry {
  // (in such an order that any first so many of them are spread over all of the place: from afar fewer are drawn)
  const list = hairs.map((h, i) => ({ h, k: (i * 0.6180339887) % 1 })).sort((a, b) => a.k - b.k).map((q) => q.h);
  const K = list[0].p.length, n = list.length * K * 2;
  const pos = new Float32Array(n * 3), dir = new Float32Array(n * 3), at = new Float32Array(n * 3), lids = new Float32Array(n * 4), idx: number[] = [];
  // (only those of the upper lid turn about their roots)
  const root = list[0].lid && new Float32Array(n * 3);
  list.forEach(({ p, wide, light, lid = [0, 0], ahead = [0, 0] }, i) => {
    const whole = [0, 1, 2].map((m) => p[K - 1][m] - p[0][m]), long = Math.hypot(whole[0], whole[1], whole[2]) || 1;
    for (let k = 0; k < K; k++) {
      const a = p[Math.max(0, k - 1)], b = p[Math.min(K - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1, t = k / (K - 1);
      // (a little of the way from end to end is mixed into the way it runs here: where it points at the camera its breadth would have no side to turn to)
      const d = [0, 1, 2].map((m) => (b[m] - a[m]) / l + (0.3 * whole[m]) / long);
      // it is a little finer at its root, and runs out to nothing
      const here = wide * Math.min(1, 0.45 + 3 * t) * (1 - t ** 1.2);
      for (let e = 0; e < 2; e++) {
        const v = (i * K + k) * 2 + e;
        pos.set(p[k], v * 3); root?.set(p[0], v * 3); dir.set(d, v * 3); at.set([e * 2 - 1, here, light], v * 3); lids.set([...lid, ahead[0] * t ** 1.2, ahead[1] * t ** 1.2], v * 4);
      }
      if (k < K - 1) { const v = (i * K + k) * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  g.setAttribute('aAt', new THREE.BufferAttribute(at, 3));
  g.setAttribute('aLid', new THREE.BufferAttribute(lids, 4));
  if (root) g.setAttribute('aRoot', new THREE.BufferAttribute(root, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/**
 * What the lashes of the upper lid do for who looks down at her (facePaint.ts: FROM_ABOVE). Most of them point 35 degrees
 * up from their roots to their tips, and 47 when the lid is raised as far as it goes: straight at who looks from there, who
 * would see nothing of them. So they turn `down` about their roots (radians), until they lie level, and are seen
 * from their backs, their tips some 3 mm under their roots. `longer`: by how much of itself a dark one is drawn longer, and how
 * much more than that the fairest, so that their tips do not end in one line; and each grows `thinner` and `darker`.
 */
export const LASH_ABOVE = { down: 0.80, longer: [0.45, 0.90], thinner: 0.35, darker: 0.50 };

/**
 * `dark`, `light`: how much of each colour the darkest and the lightest of the hairs leave of what is behind
 * them; `blink`: where the upper lids are (eyes.ts: lidAt; the hairs that stand on one go with it).
 * `own`: a colour of their own that they show for what they take (as it is seen on the screen), the
 * same for all of them, so that their order still does not matter. The lashes of the upper lid have
 * one: they lie many over each other, and what each only darkens would come to a dead black.
 * `uBrows`: for the hairs of the brows, how much of the way up these are (facePaint.ts: BROW_LIFT). For the lashes of
 * the lower lid that is nothing: they and the brows are drawn by the same shader.
 */
export function faceHairMaterial(dark: THREE.Color, light: THREE.Color, blink: { value: number }, { own, uBrows = { value: 0 } }: { own?: THREE.Color; uBrows?: { value: number } } = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: own ? THREE.OneFactor : THREE.ZeroFactor, blendDst: own ? THREE.SrcAlphaFactor : THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    defines: own ? { OWN: '' } : {},
    uniforms: { uDark: { value: dark }, uLight: { value: light }, uOwn: { value: own ?? new THREE.Color(0, 0, 0) }, uPixel: { value: 0.001 }, uStandFor: { value: 1 }, uBlink: blink, uBrows },
    vertexShader: /* glsl */ `
attribute vec3 aDir;
attribute vec3 aAt;                      // which side of it; how wide it is here; how light
attribute vec4 aLid;                     // how far it turns when the lids shut, the height of the axis, and how much further forward and up it reaches seen from the side
uniform float uPixel, uStandFor, uBlink; // how large a pixel is at one metre; how many hairs each that is drawn stands for
varying vec3 vAt;                        // across it and how wide it is, in pixels; how light it is
// turned down so far (radians) about the line from ear to ear
mat3 down(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
#ifdef OWN
attribute vec3 aRoot;
#else
${BROW_LIFTS}
#endif
void main() {
  mat3 shut = down(aLid.x * uBlink), lies = shut;
  vec3 axis = vec3(0.0, aLid.y, 0.0), at = position;
  // Seen from the side the lashes stand out before the eye as a soft fan, which is told by how far round
  // to that side (the +X one of the eye) the picture is taken from: from before and from three quarters
  // they are as long as they are there. (With a lid that comes down they are drawn in again.)
  vec3 seen = normalize((modelViewMatrix * vec4(position, 1.0)).xyz);
  float beside = dot(seen, normalize((modelViewMatrix * vec4(-1.0, 0.0, 0.0, 0.0)).xyz)), open = 1.0 - smoothstep(0.0, 0.5, uBlink);
  vec2 ahead = aLid.zw * smoothstep(0.62, 0.95, beside) * open;
#ifdef OWN
  // From above they lie before the upper part of the eye (LASH_ABOVE).
  float above = ${fromAbove('-dot(seen, normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz))')} * open;
  lies = down(aLid.x * uBlink + ${LASH_ABOVE.down.toFixed(2)} * above);
  at = aRoot;
#endif
  // (on the lid that is shut they stand a little forward of its edge, or the lower one would cover their roots)
  vec3 placed = axis + shut * (at - axis);
#ifdef OWN
  placed += lies * (position - aRoot) * (1.0 + (${LASH_ABOVE.longer[0].toFixed(2)} + ${LASH_ABOVE.longer[1].toFixed(2)} * aAt.z) * above);
#else
  placed.y += browLift(position);
#endif
  vec4 mv = modelViewMatrix * vec4(placed + vec3(0.0, ahead.y, ahead.x + (aLid.x > 0.0 ? 0.0006 * smoothstep(0.6, 1.0, uBlink) : 0.0)), 1.0);
  vec3 side = normalize(cross((modelViewMatrix * vec4(lies * aDir, 0.0)).xyz, mv.xyz) + 1e-9);
  float px = uPixel * -mv.z, wide = aAt.y * uStandFor / px, light = aAt.z;
#ifdef OWN
  wide *= 1.0 - ${LASH_ABOVE.thinner.toFixed(2)} * above; light *= 1.0 - ${LASH_ABOVE.darker.toFixed(2)} * above;
#endif
  float to = 0.5 * wide + 1.0;
  mv.xyz += side * aAt.x * to * px;
  vAt = vec3(aAt.x * to, wide, light);
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uDark, uLight, uOwn;
varying vec3 vAt;
#ifdef OWN
${DISPLAY_COLOR}
#endif
void main() {
  // how much of this pixel it covers
  float cover = clamp(0.5 * (vAt.y + 1.0) - abs(vAt.x), 0.0, min(vAt.y, 1.0));
  vec3 leaves = mix(vec3(1.0), mix(uDark, uLight, vAt.z), cover);
#ifdef OWN
  float left = leaves.g;
  #ifdef TONE_MAPPING
  // (without a picture in linear light to blend into, what is shown is blended)
  left = pow(left, 0.45);
  #endif
  gl_FragColor = vec4(displayColor(uOwn) * (1.0 - left), left);
#else
  gl_FragColor = vec4(leaves, 1.0);
  #include <colorspace_fragment>
#endif
}`,
  });
}

/** a pixel as large as this, metres, or larger: fewer hairs are drawn, and each as wide as those it stands for */
const COARSE = 0.0002;
/** tell the hairs how large a pixel is, whenever they are drawn */
export function sizePixels(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>) {
  const size = new THREE.Vector2(), at = new THREE.Vector3(), all = mesh.geometry.index!.count;
  mesh.onBeforeRender = (renderer, _s, camera) => {
    renderer.getDrawingBufferSize(size);
    const px = (2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360)) / size.y, u = mesh.material.uniforms;
    const far = at.copy(mesh.geometry.boundingSphere!.center).applyMatrix4(mesh.matrixWorld).distanceTo(camera.position);
    const share = Math.min(1, Math.max(0.25, COARSE / (px * far)));
    mesh.geometry.setDrawRange(0, Math.ceil((all * share) / 6) * 6);
    u.uPixel.value = px; u.uStandFor.value = 1 / share;
    mesh.material.uniformsNeedUpdate = true;
  };
}

const S = HEAD.s, mm = 0.001;
/** numbers that look like chance, the same at every start */
const chance = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The hairs of both eyebrows, on the figure at rest: short, dark and close, combed along the brow. They
 * are most of it: the powder they lie in (eyeSkin.ts) only fills it, so that between them the skin is not bare.
 */
export function browHairs(): Hair[] {
  const out: Hair[] = [], N = 1700, K = 5, [from, to] = BROW_ENDS;
  const slope = (x: number, of: 'y' | 'half') => (browAt(x + 0.001)[of] - browAt(x - 0.001)[of]) / 0.002;
  for (const sg of [1, -1]) for (let i = 0; i < N; i++) {
    const roll = (k: number) => chance(i * 7 + k + (sg < 0 ? 9000 : 0));
    // anywhere on the brow, and a little before it begins, but fewer there and toward its tail
    // (it begins faintly: only a third of its length out do they stand as close as further on)
    const t = 1.05 * roll(1) - 0.05, w = roll(3);
    if (w > 0.16 + 2.9 * t || roll(6) < 0.70 * ss(0.80, 1, t)) continue;
    let x = from + (to - from) * t, v = 1.85 * roll(2) - 0.98;
    const long = (4.2 + 2.0 * roll(4)) * mm * (0.72 + 0.28 * ss(0, 0.3, t)) * (1 - 0.45 * ss(0.7, 1, t));
    let y = browAt(x).y + v * browAt(x).half;
    const p: number[][] = [], off = 0.50 * (roll(5) - 0.5);
    for (let k = 0; k < K; k++) {
      const s = k / (K - 1), h = HEAD.at([x, y, faceFront(x, y) + (0.05 + 0.45 * Math.sin(2.2 * s)) * mm]);
      p.push([h[0] * sg, h[1], h[2]]);
      // Where the brow begins they rise, steeply, until they come to its upper edge; further out
      // they lie along it, the lower ones rising to its middle and the upper ones sinking to it.
      const b = browAt(x), q = (x - from) / (to - from);
      v = Math.max(-1.3, Math.min(1.3, (y - b.y) / Math.max(b.half, 0.6 * mm)));
      const lift = 1.9 * (1 - ss(0.02, 0.34, q)) * (1 - ss(0.1, 1.0, v)), m = slope(x, 'y') + v * slope(x, 'half') + lift - 0.20 * v * ss(0.1, 0.4, q) + off * (1 - 0.5 * s);
      const l = Math.hypot(1, m), step = long / (K - 1);
      x += step / l; y += (step * m) / l;
    }
    out.push({ p, wide: (0.036 + 0.050 * w * w) * mm * S, light: Math.max(0.9 * roll(0), 1 - ss(0.0, 0.20, t), 0.7 * ss(0.7, 1.0, t)) });
  }
  return out;
}

/**
 * The edge of a lid of the +X eye from the first of its lashes to the last, as a way along it (0..1; `way`
 * metres long): x there, and how far the lid is turned outward from straight ahead, seen from above
 * (radians; toward the nose its lashes lean less than it does).
 */
function lashLine(lower: boolean) {
  const l = lidEdges(), edge = lower ? l.down : l.up, N = 200, run: number[] = [0];
  const x0 = l.from + (lower ? 4.5 : 3.6) * mm, x1 = l.to - (lower ? 1.6 : 0.9) * mm, X = (i: number) => x0 + ((x1 - x0) * i) / N;
  for (let i = 1; i <= N; i++) { const a = edge(X(i - 1)), b = edge(X(i)); run.push(run[i - 1] + Math.hypot((x1 - x0) / N, b.y - a.y, b.z - a.z)); }
  const at = (u: number) => { const w = Math.min(1, Math.max(0, u)) * run[N]; let i = 0; while (i < N - 1 && run[i + 1] < w) i++; return X(i + (w - run[i]) / (run[i + 1] - run[i])); };
  const faces = (x: number) => { const a = Math.max(l.from, x - 2.5 * mm), b = Math.min(l.to, x + 2.5 * mm), s = Math.atan2(edge(a).z - edge(b).z, b - a); return s < 0 ? 0.55 * s : s; };
  return { edge, way: run[N], at, faces };
}

/**
 * The lashes of the +X eye about the middle of the eyeball: of the upper lid, or of the lower.
 *
 * Those of the upper lid leave it the way it faces, which at its outer end is outward, and fan out
 * further than that; they come out level and bend up, over the outer third less, where they sweep
 * aside. They stand in bundles, a millimetre of the lid in each, whose hairs lean together until
 * they nearly meet at their tips, as lashes do that have a little mascara on them. No two
 * bundles are as long as one another, rise alike or lean the same way: so there is no common edge
 * to them, and between their tips the lid is seen. From the front they reach some 3 mm over the edge
 * of the lid, over the dark line that is painted where they stand (eyeSkin.ts); from the side they are
 * a soft fan. Among them stand fine short hairs, each by itself, in which that line goes out.
 * Those of the lower lid are fine and two thirds as long, 1.2 to 3.2 mm, one by one and here and there two together, and
 * stand from 4.5 mm outward of the inner corner on: on the pictures she is made after they are seen all along the lid,
 * with mascara on them. They stand on the rim of the lid, half a millimetre under the eye (headShape.ts: lowerLashRoot),
 * and hang down over what is left of that rim and over the lid.
 */
export function lashHairs(lower: boolean): Hair[] {
  const { edge, way, at, faces } = lashLine(lower), [cx, cy, cz] = FACE.eye, K = 7, out: Hair[] = [];
  /**
   * one of them: how far along the lid it stands (0..1), how deep in the breadth of the rim (0..1), its length, how far aside it
   * points, how steeply at its root and at its tip, and to which place of the lid it leans (0..1) and how much
   */
  const grow = (u: number, back: number, long: number, side: number, a0: number, a1: number, wide: number, light: number, to = u, lean = 0) => {
    const x = at(u), e = edge(x), x2 = at(to), e2 = edge(x2), step = long / (K - 1), r = lower ? lowerLashRoot(x) : null;
    let p = r ? [x - cx, r.y - cy + 0.03 * mm * r.ny, r.z - cz + 0.03 * mm * r.nz] : [x - cx, e.y - cy + 0.25 * back * mm, e.z - cz + (0.12 - 0.30 * back) * mm];
    const pts = [p.map((v) => v * S)];
    for (let k = 1; k < K; k++) {
      const up = a0 + (a1 - a0) * ((k - 0.5) / (K - 1)) ** 0.9, t = (k / (K - 1)) ** 1.4;
      if (!lower) side += 0.025 * ss(0.3, 1, u);
      p = [p[0] + step * Math.cos(up) * Math.sin(side), p[1] + step * Math.sin(up), p[2] + step * Math.cos(up) * Math.cos(side)];
      const q = [p[0] + (x2 - x) * lean * t, p[1] + (e2.y - e.y) * lean * t, p[2] + (e2.z - e.z) * lean * t];
      // (one that hangs lies before the lid all its way down, not in it: the fullness under the lid comes forward to meet it)
      if (lower) { const skin = faceFront(q[0] + cx, q[1] + cy) + (0.10 + 0.5 * t) * mm - cz; if (q[2] < skin) q[2] = skin; }
      pts.push(q.map((v) => v * S));
    }
    // (Seen from the side the longest over the middle of the lid reach 8.6 mm before their roots, and half
    // of them 4.5; from before it is 4.4 and 2.6. Some rise and some sink on the way, or all of them would
    // run together in one point. At the outer end, where they point at who looks from beside her, they
    // would lie across the white: hardly any more there.)
    // (Those of the lower lid reach no further for who stands beside her: they hang by the lid. Drawn out forward, all
    // of them together were a dark thorn under the eye.)
    const far = (lower ? 0 : (0.35 + 0.45 * chance(out.length + 70000)) * (1 - 0.8 * ss(0.55, 0.95, u))) * long * S;
    out.push({ p: pts, wide: wide * mm * S, light, lid: lower ? undefined : [lidTurn(x), (lidAxis(x) - cy) * S], ahead: [far, far * (lower ? 0 : 1.5 * (chance(out.length + 80000) - 0.4))] });
  };
  if (lower) {
    // (They hang: from before they are seen 1 to 3 mm long under their roots, the longest under the outer half of the lid,
    // no two of them as far from the next, and here and there two that stand together. They fan: toward the inner
    // corner their tips hang a little inward of their roots, toward the outer one more and more outward, each a little
    // its own way, but not so much that every other one crossed the next: 60 of them 0.4 mm apart, each as much aside
    // as it liked, were a row of stitches under the lid. And standing out toward who looks, they were a row of dots.)
    for (let j = 0, w = 0.15 * mm; w < way; j++) {
      const roll = (k: number) => chance(j * 13 + k + 40000), u = w / way, rise = roll(3) - 0.5, two = roll(1) < 0.12 + 0.22 * u;
      for (let i = 0; i < (two ? 2 : 1); i++) {
        const r = (k: number) => chance(j * 131 + i * 17 + k + 41000), v = Math.min(1, u + (i * (0.22 + 0.16 * r(0)) * mm) / way);
        const long = (0.45 + 0.55 * (i ? r(4) : roll(4)) ** 0.8) * (2.8 + 0.6 * ss(0, 0.6, u)) * (i ? 0.8 : 1) * mm;
        // how far along the lid its tip hangs from its root
        const aside = long * (-0.15 + 0.45 * u + 0.24 * (roll(2) - 0.5) + (i ? 0.10 * (r(2) - 0.5) : 0));
        grow(v, 0, long, faces(at(v)) + 0.2 * (roll(5) - 0.5) + 0.05 + 0.30 * u, -0.50 + 0.25 * rise, -1.10 + 0.25 * rise, 0.075 * (0.75 + 0.5 * r(7)), 0.55 * r(8), Math.min(1, Math.max(0, v + aside / way)), 1);
      }
      // (the next stands 0.4 to 0.95 mm further on)
      w += (0.40 + 0.55 * roll(6)) * mm;
    }
    return out;
  }
  /** as long as the longest are there; how steep they are at their roots and at their tips; how far aside they point beyond the way the lid faces */
  const most = (u: number) => (3.3 + 4.3 * ss(0, 0.66, u) - 2.6 * ss(0.78, 1, u)) * mm, end = (u: number) => ss(0.48, 0.96, u);
  const root = 0.08, tip = (u: number) => 1.06 - 0.62 * end(u), aside = (u: number) => 0.30 * u * u - 0.05;
  const fair = (u: number, r: number) => (1 - ss(0.02, 0.30, u)) * (0.6 + 0.3 * r), thick = (u: number) => 0.046 + 0.022 * ss(0, 0.4, u) - 0.014 * end(u);
  for (let j = 0, w = 0.2 * mm; w < way; j++) {
    const roll = (k: number) => chance(j * 31 + k), u = w / way, n = Math.round((3 + 5.5 * ss(0.0, 0.35, u) - 3.2 * ss(0.45, 0.85, u)) * (0.7 + 0.6 * roll(1)));
    const size = 0.58 + 0.44 * roll(2), lean = 0.55 * (roll(3) - 0.5), rise = 0.45 * (roll(4) - 0.5), long = size * most(u), side = faces(at(u)) + aside(u) + lean, meet = 0.55 + 0.45 * roll(6);
    for (let i = 0; i < n; i++) {
      const r = (k: number) => chance(j * 311 + i * 17 + k + 5000), v = Math.min(1, Math.max(0, u + ((i + r(0)) / n - 0.5) * (1.1 * mm) / way));
      grow(v, r(1), long * (1 - 0.45 * r(2) ** 1.4), side + 0.24 * (r(3) - 0.5), root + 0.20 * (r(4) - 0.5), tip(u) + rise + 0.20 * (r(5) - 0.5), thick(u) * (0.70 + 0.60 * r(6)), fair(u, r(7)), u, meet);
    }
    // (the next one stands a little further on: closer together outward)
    w += (0.92 - 0.36 * ss(0.05, 0.4, u)) * (0.6 + 0.8 * roll(5)) * mm;
  }
  const many = 420;
  for (let i = 0; i < many; i++) {
    const roll = (k: number) => chance(i * 13 + k), u = (i + roll(0)) / many;
    if (roll(1) > 0.14 + 2.6 * u) continue;
    const size = 0.34 + 0.56 * roll(4) ** 1.3;
    grow(u, roll(6), size * most(u), faces(at(u)) + aside(u) + 0.7 * (roll(2) - 0.5), root + 0.3 * (roll(3) - 0.5), tip(u) + 0.5 * (roll(5) - 0.5), 0.62 * thick(u) * (0.8 + 0.4 * roll(7)), fair(u, roll(8)));
  }
  return out;
}
