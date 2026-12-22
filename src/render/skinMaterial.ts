import * as THREE from 'three';
import { DIM, TOES, toeAt } from '../body/sdf';
import { H, STANCE, UP } from '../body/figure';
import { FACE, HEAD, LID, LIP_BOW, LIP_DRAWN, NOSTRIL_TURN } from '../body/headShape';
import { SLEEVE_X, TOP, WAIST_SEAM } from '../body/upperMesh';
import { DISPLAY_COLOR } from './renderer';
import { SKIN_DEFORM } from './skinDeform';
import { DETAIL_TILE } from './skinDetail';
import { LIGHT_SIN, SCATTER_PARS, flatScatterLUT } from './skinScatter';
import { RAY_W } from './rays';
import { GLSL_NOISE, KNIT_PARS, SHARED, SURROUND_FRAG_PARS, SURROUND_VERT, SURROUND_VERT_PARS, TILT_PARS, lightsBegin, swap } from './shade';

const f = (v: number) => v.toFixed(4);
const f5 = (v: number) => v.toFixed(5);
// A toenail is a small plate, wider than long and squarer than an ellipse. It ends a little short
// of the tip of the toe and reaches back about half way to the toe's last joint.
const NAILS = TOES.map((t) => {
  const a = 0.62 * t.rt, b = 0.52 * t.rt;
  return `  {
    vec2 dn = vec2((rp.x - sx * ${f(t.tx)}) / ${f(a)}, (rp.z - ${f(t.tz + 0.22 * t.rt)}) / ${f(b)});
    vec2 d3 = dn * dn * abs(dn);
    float rr = pow(d3.x + d3.y, 0.3333), top = smoothstep(${f(t.ty + 0.3 * t.rt)}, ${f(t.ty + 0.5 * t.rt)}, rp.y);
    float m = (1.0 - smoothstep(0.82, 1.0, rr)) * top;
    nail = max(nail, m);
    nailEdge = max(nailEdge, m * smoothstep(0.5, 0.9, dn.y));
    nailMoon = max(nailMoon, m * (1.0 - smoothstep(0.5, 0.72, length(vec2(dn.x * 0.8, dn.y + 1.15)))));
    nailFold = max(nailFold, smoothstep(0.84, 0.98, rr) * (1.0 - smoothstep(1.02, 1.3, rr)) * top * (1.0 - smoothstep(0.35, 0.8, dn.y)));
  }`;
}).join('\n');
// the creases between neighbouring toes, as lines in the rest pose: light does not reach into them
const CREASES = [0, 1, 2, 3].map((k) => {
  const a = TOES[k], b = TOES[k + 1];
  const line = (z: number) => {
    const pa = toeAt(k, Math.min(z, a.tz)), pb = toeAt(k + 1, Math.min(z, b.tz));
    return pa.x + ((pb.x - pa.x) * pa.r) / (pa.r + pb.r);
  };
  const z0 = Math.max(a.zs, b.zs) + 0.008, z1 = Math.min(a.tz + a.rt, b.tz + b.rt);
  return `  {
    float dc = abs(rp.x * sx - mix(${f(line(z0))}, ${f(line(z1))}, clamp((rp.z - ${f(z0)}) / ${f(z1 - z0)}, 0.0, 1.0)));
    float run = smoothstep(${f(z0 - 0.004)}, ${f(z0 + 0.014)}, rp.z) * (1.0 - smoothstep(${f(z1 - 0.001)}, ${f(z1 + 0.002)}, rp.z));
    crease = max(crease, (1.0 - smoothstep(0.0001, 0.002, dc)) * run);
  }`;
}).join('\n');

// The knuckles of the toes: two or three fine creases across the top of each, over its joint,
// bowed back at their ends and none of them quite straight.
const KNUCKLES = TOES.map((t, k) => {
  const lines = k === 0 ? [-0.0042, -0.0021, 0.0002] : [-0.0026, -0.0008];
  const deep = [1, 0.7, 0.5];
  return `  {
    float dx = p.x - ${f(t.mx)};
    float w = (1.0 - smoothstep(${f(0.4 * t.rm)}, ${f(0.95 * t.rm)}, abs(dx))) * smoothstep(${f(t.my)}, ${f(t.my + 0.35 * t.rm)}, p.y);
    float z = p.z - ${f(t.mz)} + ${f(0.0007 / (t.rm * t.rm))} * dx * dx - 0.0007 * (vnoise(vec3(p.x * 420.0, ${f(k * 3.1)}, 0.5)) - 0.5);
    h -= w * ${f(k === 0 ? 0.00008 : 0.00006)} * (${lines.map((l, i) => `${f(deep[i])} * exp(-(z - ${f(l)}) * (z - ${f(l)}) / 3.6e-7)`).join(' + ')});
  }`;
}).join('\n');
// Where the skin folds and unfolds all day it keeps the folds. Heights in metres.
const KNEE_AT = [STANCE.knee + 0.004, H.patella], HOLLOW_Y = H.kneeJoint + 0.01;
const CREASE_PARS = /* glsl */ `
// Over the knee of a straight leg, across (.x) and up (.y) from the middle of the kneecap: the
// slack skin lies in three shallow folds over the kneecap, drooping at their ends, with a fine
// crinkle between them.
float kneeH(vec2 p, float side) {
  float x2 = p.x * p.x, h = 0.0;
  float wob = 0.0009 * sin(p.x * 95.0 + 4.0 * side) + 0.0005 * sin(p.x * 260.0 + 1.3 + side);
  float d = p.y - 0.035 + 9.0 * x2 + wob;
  h -= 0.00010 * exp(-d * d / 3.2e-6) * exp(-x2 / (0.024 * 0.024));
  d = p.y - 0.025 + 11.0 * x2 - 0.8 * wob;
  h -= 0.00013 * exp(-d * d / 3.6e-6) * exp(-(p.x - 0.004) * (p.x - 0.004) / (0.019 * 0.019));
  d = p.y - 0.016 + 13.0 * x2 + 0.6 * wob;
  h -= 0.00008 * exp(-d * d / 2.6e-6) * exp(-(p.x + 0.003) * (p.x + 0.003) / (0.013 * 0.013));
  float crinkle = vnoise(vec3(p.x * 230.0, p.y * 1000.0, 7.0 * side)) + 0.5 * vnoise(vec3(p.x * 520.0 + 3.0, p.y * 2100.0, 3.0 * side));
  return h + 0.00002 * (crinkle - 0.75) * exp(-x2 / (0.03 * 0.03) - (p.y - 0.005) * (p.y - 0.005) / (0.045 * 0.045));
}
// The hollow of the knee, across and up from its middle: the crease the knee bends in, and a fainter one under it.
float hollowH(vec2 p) {
  float x2 = p.x * p.x, d = p.y - 0.0013 * sin(p.x * 130.0) - 4.0 * x2;
  float run = 0.55 + 0.9 * vnoise(vec3(p.x * 110.0, 3.0, 1.0));
  float h = -0.00012 * run * exp(-d * d / 3.4e-6) * exp(-x2 / (0.026 * 0.026));
  d = p.y + 0.012 + 0.001 * sin(p.x * 170.0 + 2.0) - 3.0 * x2;
  return h - 0.00006 * (1.6 - run) * exp(-d * d / 2.2e-6) * exp(-x2 / (0.017 * 0.017));
}
// The tops of the toes of the +X foot, over (x, y, z) of the rest pose.
float toeH(vec3 p) {
  float h = 0.0;
${KNUCKLES}
  return h;
}
// Moles and freckles: a grid over the body has one in a few of its cells, of its own size and
// darkness, and wholly inside its cell, so that a place has only its own cell to ask.
// .x how much of a mole this place is, .y which shade (0..1).
vec2 skinMole(vec3 p) {
  vec3 g = p * ${f(1 / 0.024)}, id = floor(g);
  float pick = hash31(id + 17.3);
  if (pick > 0.22) return vec2(0.0);
  float size = hash31(id + 2.9);
  float r = 0.00045 + 0.0016 * size * size * size;
  float d = length(id + 0.1 + 0.8 * vec3(hash31(id), hash31(id + 5.1), hash31(id + 9.7)) - g) * 0.024;
  return vec2(1.0 - smoothstep(0.55 * r, r, d), fract(pick * 41.0));
}
// a vein, as a line where a smooth unevenness passes its middle: some 3 mm wide, soft-edged,
// wider where two meet
float veinLine(vec3 p) {
  return 1.0 - smoothstep(0.012, 0.06, abs(vnoise(p) - 0.5));
}
// the veins of the instep run from the toes toward the ankle, a centimetre or so apart, wandering,
// each plain for a stretch and then sunk out of sight
float veinFoot(vec3 p) {
  float t = p.x * 80.0 + 3.0 * (vnoise(vec3(p.z * 18.0, p.x * 10.0, 5.0)) - 0.5) + 0.35 * (vnoise(vec3(p.z * 60.0, p.x * 30.0, 2.0)) - 0.5);
  float plain = smoothstep(0.4, 0.65, vnoise(vec3(floor(t) * 7.3, p.z * 14.0, 9.0)));
  return (1.0 - smoothstep(0.02, 0.24, abs(fract(t) - 0.5))) * plain;
}
`;

// The belly, finer than the mesh can carry it: heights in metres over (x, height above the navel)
// of the front of the rest pose. The navel is a bowl taller than wide whose upper rim hangs over
// it, in a shallow dimple; a furrow runs down the middle of the belly, plain above the navel and
// fading below it; the front points of the hip bones stand out a little, and a groove runs from
// each down toward the middle.
const SPINE = [0.112, 0.925 - DIM.NAVEL_Y], PUBIS = [0.03, H.crotch + 0.05 - DIM.NAVEL_Y];
const BELLY = /* glsl */ `
float navelR2(vec2 p) {
  float v = p.y > 0.0 ? p.y * 1.3 : p.y * 0.92;
  return (p.x * p.x) / (0.0052 * 0.0052) + (v * v) / (0.0088 * 0.0088);
}
float bellyH(vec2 p) {
  float r2 = navelR2(p);
  float bowl = r2 < 1.0 ? -0.0055 * (1.0 - r2) * (1.0 - r2) : 0.0;
  float pad = 0.0008 * exp(-((p.y - 0.0105) * (p.y - 0.0105)) / (0.0035 * 0.0035) - (p.x * p.x) / (0.009 * 0.009));
  float dimple = -0.0012 * exp(-dot(p, p) / (0.016 * 0.016));
  float run = p.y > 0.0 ? 1.0 : 0.6 * exp(-(p.y * p.y) / (0.04 * 0.04));
  float furrow = -0.00045 * exp(-(p.x * p.x) / (0.006 * 0.006)) * run;
  vec2 m = vec2(abs(p.x), p.y), a = vec2(${f(SPINE[0])}, ${f(SPINE[1])}), ab = vec2(${f(PUBIS[0])}, ${f(PUBIS[1])}) - a;
  float spine = 0.0011 * exp(-dot(m - a, m - a) / (0.015 * 0.015));
  float t = clamp(dot(m - a, ab) / dot(ab, ab), 0.0, 1.0);
  vec2 off = m - a - ab * t;
  float groove = -0.0006 * exp(-dot(off, off) / (0.009 * 0.009)) * smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(0.75, 1.0, t));
  return bowl + pad + dimple + furrow + spine + groove;
}
// The small of the back, over (x, height): the furrow over the spine of the loin, which ends where
// the sacrum begins, at the height of the navel, and a dimple on either side of the sacrum below it.
float backH(vec2 p) {
  float furrow = -0.003 * exp(-(p.x * p.x) / (0.015 * 0.015)) * smoothstep(${f(H.navel - 0.06)}, ${f(H.navel + 0.01)}, p.y);
  vec2 d = vec2(abs(p.x) - 0.048, p.y - ${f(H.navel - 0.037)});
  return furrow - 0.0016 * exp(-dot(d, d) / (0.011 * 0.011));
}
`;

/** the fine relief is laid on twice: as it is, and coarser and turned, so the tile does not show */
const COARSE = 0.37, COARSE_SHARE = 0.3;

/** the middle of the +X eyeball on the figure at rest */
const EYE_AT = HEAD.at(FACE.eye);
// (where the nostrils open on the under side of the nose, as the skin there lies)
const NOSTRIL_AT = HEAD.at(FACE.nostril);
/**
 * The edges of the lids, as headShape.ts has them (eyeOpening): how far inside the upper lid's
 * edge and the lower one's a point of the skin at rest is, seen from the front. `shut` lowers
 * the upper one.
 */
export const EYE_PARS = /* glsl */ `
void eyeLidsAt(vec2 e, float shut, out float up, out float down) {
  up = ${f5(LID.up.R * HEAD.s)} - length(e - vec2(${f5(LID.up.cx * HEAD.s)}, ${f5(LID.up.cy * HEAD.s)})) - shut * ${f5((FACE.lidUp + FACE.lidDown) * 1.02 * HEAD.s)};
  down = ${f5(LID.down.R * HEAD.s)} - length(e - vec2(${f5(LID.down.cx * HEAD.s)}, ${f5(LID.down.cy * HEAD.s)}));
}
void eyeLids(vec3 r, float shut, out float up, out float down) {
  eyeLidsAt(vec2(abs(r.x) - ${f5(EYE_AT[0])}, r.y - ${f5(EYE_AT[1])}), shut, up, down);
}`;
/** the outline of the lips and the line they close on, as headShape.ts has them (hp: across and up, metres on the head of its frame) */
const LIP_PARS = /* glsl */ `
// how far inside the red a place is, and how far over the line the lips close on, in millimetres
float lipAt(vec2 hp, out float seam) {
  float t = min(1.0, hp.x / ${f5(FACE.mouthHalf)});
  float taper = pow(max(1.0 - t * t, 0.0), 0.75);
  float line = ${f5(FACE.mouthY)} + ${f5(FACE.mouthRise)} * pow(hp.x / ${f5(FACE.mouthHalf)}, 2.0);
  float bow = 1.0 - ${f5(LIP_BOW.dip)} * exp(-pow(hp.x / ${f5(LIP_BOW.dipWide)}, 2.0)) + ${f5(LIP_BOW.peak)} * exp(-pow((hp.x - ${f5(LIP_BOW.peakAt)}) / ${f5(LIP_BOW.peakWide)}, 2.0));
  seam = 1000.0 * (hp.y - line);
  return 1000.0 * min(min(line + ${f5(FACE.lipUp)} * bow * pow(taper, 0.9) - hp.y, hp.y - line + ${f5(FACE.lipDown)} * pow(taper, 1.25)), (${f5(FACE.mouthHalf)} - hp.x) * 0.6);
}
// what is drawn of their form over what the mesh has: each a cushion that rises quickly at its
// edge and rolls in to the line, and a low crest along the edge of the upper one
float lipH(vec2 hp) {
  float seam, in_ = lipAt(vec2(abs(hp.x), hp.y), seam);
  float cushion = smoothstep(-0.8, 3.4, in_), roll = 1.0 - exp(-pow(seam / 1.7, 2.0));
  float crest = 0.07 * exp(-pow((in_ + 0.2) / 0.7, 2.0)) * smoothstep(0.0, 2.0, seam);
  return ${f5(LIP_DRAWN)} * (cushion * (0.35 + 0.65 * roll) + crest) - 0.0005 * exp(-pow(seam / 0.7, 2.0)) * smoothstep(-0.5, 0.6, in_);
}`;
/** the small relief about the eye, finer than the mesh of the face: the fold of the upper lid and the roll under the lower one */
const EYE_RELIEF = /* glsl */ `
float eyeFold(float x) { return mix(${f5(0.0015 * HEAD.s)}, ${f5(0.0031 * HEAD.s)}, smoothstep(${f5(-0.012 * HEAD.s)}, ${f5(0.001 * HEAD.s)}, x)); }
float eyeH(vec2 e) {
  float up, down;
  eyeLidsAt(e, uBlink, up, down);
  float run = 1.0 - smoothstep(0.010, 0.0165, abs(e.x));
  float q = (up + eyeFold(e.x)) / 0.0007, w = (down + 0.0026) / 0.0017;
  return (-0.00030 * exp(-q * q) * (1.0 - uBlink) + 0.00042 * exp(-w * w) * step(e.y, 0.0)) * run;
}`;

const SKIN_COLOR = /* glsl */ `
{
  vec3 rp = vRest;
  float sx = rp.x < 0.0 ? -1.0 : 1.0;
  float crease = 0.0;
${CREASES}
  // toenails: a smoother, paler plate on top of every toe tip, in a fold of skin, with a pale
  // half-moon at its root
  float nail = 0.0, nailEdge = 0.0, nailMoon = 0.0, nailFold = 0.0;
  // (they are found by where a point lies over the floor: only the feet are asked)
  if (rp.y < 0.08) {
${NAILS}
  }
  skNail = nail;

  // fine relief, and what colours the skin in the small, projected along the three axes of the rest pose
  vec3 tw = pow(abs(normalize(vRestN)), vec3(4.0));
  tw /= tw.x + tw.y + tw.z;
  vec3 q = rp * ${f(1 / DETAIL_TILE)}, q2 = q * ${f(COARSE)};
  mat2 turn = mat2(0.8660254, 0.5, -0.5, 0.8660254);
  vec4 ax = texture2D(uDetail, q.zy), ay = texture2D(uDetail, q.xz), az = texture2D(uDetail, q.xy);
  vec4 bx = texture2D(uDetail, turn * q2.zy), by = texture2D(uDetail, turn * q2.xz), bz = texture2D(uDetail, turn * q2.xy);
  vec2 gx = ax.xy + ${f(COARSE_SHARE)} * (bx.xy * turn), gy = ay.xy + ${f(COARSE_SHARE)} * (by.xy * turn), gz = az.xy + ${f(COARSE_SHARE)} * (bz.xy * turn);
  float smooth_ = 1.0 - nail;
  skGrad = (tw.x * vec3(0.0, gx.y, gx.x) + tw.y * vec3(gy.x, 0.0, gy.y) + tw.z * vec3(gz.x, gz.y, 0.0)) * smooth_;
  // The two octaves store separate second moments. Subtracting the square of their
  // combined slope would invent a cross term, even at full texture resolution.
  vec3 fineLost = vec3(lostSlope(ax), lostSlope(ay), lostSlope(az));
  vec3 coarseLost = vec3(lostSlope(bx), lostSlope(by), lostSlope(bz));
  skLost = dot(tw, fineLost + ${f(COARSE_SHARE * COARSE_SHARE)} * coarseLost) * smooth_;
  float relief = (tw.x * ax.w + tw.y * ay.w + tw.z * az.w) * smooth_;
  vec4 pg = tw.x * texture2D(uPigment, q.zy) + tw.y * texture2D(uPigment, q.xz) + tw.z * texture2D(uPigment, q.xy);
  vec4 pg2 = tw.x * texture2D(uPigment, turn * q2.zy) + tw.y * texture2D(uPigment, turn * q2.xz) + tw.z * texture2D(uPigment, turn * q2.xy);
  float follicle = pg.r * smooth_ * (1.0 - vTissue.w);
  float grain = pg.g - 0.5 + 0.7 * (pg2.g - 0.5), speck = pg.b - 0.5 + 0.8 * (pg2.b - 0.5), oil = pg.a + pg2.a - 1.0;
  // creased skin is lined more deeply, skin drawn tight over bone less
  skDeep = (1.0 + 0.9 * vTissue.z - 0.3 * max(vRegion.z, 0.0)) * smooth_;
  // the lines and pits hold no gloss
  skCavity = clamp(1.0 + 2.2 * relief * skDeep, 0.35, 1.15);

  float mott = fbm3(rp * 46.0);
  float blot = vLow.x;
  vec3 c = diffuseColor.rgb;
  // regions of the body: flushed (in blotches and specks, not evenly), pale or tanned
  // (The thick skin of the sole is full of blood and has no pigment over it: flushed, it goes a
  // deeper and more orange red than thin skin does; unflushed, it is a little yellow.)
  c *= mix(vec3(1.0), mix(vec3(1.0, 0.72, 0.70), vec3(1.0, 0.53, 0.46), vTissue.w), clamp(vRegion.x * (0.7 + 0.6 * blot + mix(0.45, 0.12, vTissue.w) * speck), 0.0, 1.0));
  c *= mix(vec3(1.0), vec3(1.0, 0.96, 0.86), vTissue.w);
  c *= mix(vec3(1.0), vec3(1.07, 1.085, 1.12), max(vRegion.y, 0.0));
  c *= mix(vec3(1.0), vec3(0.92, 0.885, 0.82), max(-vRegion.y, 0.0));
  // Skin owes its colour to two pigments, and neither lies evenly. The blood under it takes
  // green and blue: here and there a blotch a few centimetres across is redder, the small
  // vessels show as a faint net a finger's breadth wide where the skin is thin over fat, and
  // closer still the blood lies in specks. Melanin takes blue most: the tan is a little uneven
  // over a hand's breadth, and grained finely.
  // (Less of either than the average would turn the tone grey or green, not paler: the
  // unevenness is mostly more blood, not less.)
  vec3 wob = vWob;
  float net = 1.0 - smoothstep(0.02, 0.15, abs(vnoise(rp * 52.0 + 1.6 * wob + 40.0) - 0.5));
  float blood = 0.14 * smoothstep(0.4, 0.75, blot) + 0.22 * (mott - 0.5) + 0.13 * speck + 0.12 * (net - 0.3) * vTissue.y * (0.4 + 1.2 * blot);
  float mel = 0.3 * (vLow.y - 0.5) + 0.14 * grain;
  c *= exp(-uChroma * (vec3(0.04, 0.6, 0.5) * blood + vec3(0.3, 0.5, 0.8) * mel));
  // A vein under thin skin takes the red that goes deep enough to meet it and leaves the rest:
  // a soft line, bluer and greener than the skin beside it. They run along the limb.
  if (vTissue.x > 0.03) {
    float along = 1.0 - smoothstep(0.06, 0.1, rp.y);
    float vein = mix(veinLine(rp * vec3(36.0, 9.0, 36.0) + 1.5 * wob), veinFoot(rp), along);
    // (not everywhere: but where the skin is thinnest, on the instep, hardly a stretch is without one)
    vein *= mix(smoothstep(0.3, 0.6, vLow.z), 1.0, 0.6 * vTissue.x) * vTissue.x;
    c *= 1.0 - uChroma * vein * vec3(0.2, 0.075, 0.03);
  }
  // each follicle shows a little darker and redder; a mole is brown, some nearly black
  c *= 1.0 - uChroma * follicle * vec3(0.05, 0.12, 0.11);
  vec2 mole = skinMole(rp);
  c = mix(c, c * mix(vec3(0.66, 0.46, 0.36), vec3(0.36, 0.22, 0.16), mole.y), mole.x * smooth_ * min(uChroma, 1.0));
  // furrows and pits hold less light and show more of the blood under them
  c *= 1.0 + clamp(relief * skDeep, -0.6, 0.3) * vec3(0.1, 0.16, 0.18) * uCavity;
  c = mix(c, c * vec3(1.03, 0.9, 0.89) + 0.025, nail * 0.8);
  c = mix(c, c * 1.05 + 0.05, nailMoon * 0.55);
  c = mix(c, vec3(0.93, 0.86, 0.82), nail * nailEdge * 0.55);
  c *= mix(vec3(1.0), vec3(0.86, 0.72, 0.7), nailFold);
  // The face. The red of the lips is thin skin over blood, deeper toward the line they close
  // on; the brows are short hairs that lie along them; the edge of the upper lid carries the
  // lashes, and is dark with their roots.
  // (the scalp is dark with the roots of the hair, and along the hairline ever fewer of them stand)
  if (vFace.x > -1.5) {
    float roots = smoothstep(-1.2, 1.6, vFace.x + 1.4 * (vnoise(vec3(rp.x * 900.0, rp.y * 500.0, rp.z * 500.0)) - 0.5));
    c = mix(c, vec3(0.020, 0.0135, 0.0105), 0.93 * roots);
    skHair = roots;
  }
  if (vFace.w > 0.01) {
    // (the outline of the lips and the line they close on, as headShape.ts has them, in
    // millimetres: worked out here, since the vertices are too few to carry the corners)
    vec2 hp = vec2(abs(rp.x), rp.y - ${f5(HEAD.y0)}) / ${f5(HEAD.s)};
    float lipSeam, lipIn = lipAt(hp, lipSeam);
    // (the red has no hard edge: it comes in over two millimetres)
    float lip = smoothstep(-0.7, 2.1, lipIn) * vFace.w;
    skLip = lip;
    vec3 lipC = c * vec3(0.86, 0.445, 0.455);
    lipC = mix(lipC, lipC * vec3(0.82, 0.55, 0.58), 1.0 - smoothstep(0.0, 5.2, abs(lipSeam)));
    // (the fine upright lines of the lips)
    lipC *= 1.0 - 0.10 * smoothstep(0.45, 0.8, vnoise(vec3(rp.x * 2600.0, rp.y * 300.0, 3.0)));
    c = mix(c, lipC, lip * 0.82);
    if (lipIn > -3.0) {
      const float D = 0.0003;
      float h0 = lipH(hp);
      skGradM += vec3(sx * (lipH(hp + vec2(D, 0.0)) - h0), lipH(hp + vec2(0.0, D)) - h0, 0.0) / D * vFace.w;
    }
    float seam = (1.0 - smoothstep(0.12, 0.75, abs(lipSeam))) * smoothstep(-0.5, 0.4, lipIn) * vFace.w;
    c *= 1.0 - 0.62 * seam;
    // (the hairs of the brows are drawn one by one, faceHair.ts: here is the shade they lie in, fainter where the brow begins)
    float brow = smoothstep(-1.9, 1.2, vFace.y) * vFace.w * mix(0.35, 1.0, smoothstep(${f5(FACE.brow[0][0] * HEAD.s)}, ${f5((FACE.brow[0][0] + 0.009) * HEAD.s)}, abs(rp.x)));
    c *= mix(vec3(1.0), vec3(0.40, 0.31, 0.27), 0.80 * brow);
    // little light gets into a nostril
    // (dark inside, and the dark falls off over the rim; the hollow is turned as headShape.ts has it)
    vec3 nq = vec3(abs(rp.x), rp.yz) - vec3(${f5(NOSTRIL_AT[0])}, ${f5(NOSTRIL_AT[1])}, ${f5(NOSTRIL_AT[2])});
    vec3 np = vec3(nq.x * ${f5(Math.cos(NOSTRIL_TURN))} + nq.z * ${f5(Math.sin(NOSTRIL_TURN))}, nq.y, nq.z * ${f5(Math.cos(NOSTRIL_TURN))} - nq.x * ${f5(Math.sin(NOSTRIL_TURN))}) / vec3(${f5(0.0027 * HEAD.s)}, nq.y < 0.0 ? ${f5(0.0042 * HEAD.s)} : ${f5(0.0034 * HEAD.s)}, ${f5(0.0046 * HEAD.s)});
    // (under it the dark reaches further: the sill of the nostril lies in the shade of the nose)
    // (and only the under side of the nose opens into it: from the front they are hardly seen)
    skHole = (1.0 - smoothstep(0.50, 1.30, length(np))) * vFace.w * smoothstep(0.20, -0.30, normalize(vRestN).y);
    c *= mix(vec3(1.0), vec3(0.16, 0.09, 0.08), skHole);
    // (the tip of the nose is thin enough for the light to come through to the pillar under it)
    vec3 tq = (rp - vec3(0.0, ${f5(HEAD.at([0, 0.0640, 0.0935])[1])}, ${f5(HEAD.at([0, 0.0640, 0.0935])[2])})) / vec3(0.0036, 0.0042, 0.0080);
    skThin = exp(-dot(tq, tq)) * vFace.w;
    if (eyeNear) {
      vec2 e = vec2(abs(rp.x) - ${f5(EYE_AT[0])}, rp.y - ${f5(EYE_AT[1])});
      float along = smoothstep(-0.0022, -0.0004, eyeDown);
      // the lid under its fold is thin and a little brown, more so toward the outer corner
      float lid = smoothstep(${f5(-0.0085 * HEAD.s)}, ${f5(-0.0010 * HEAD.s)}, eyeUp) * smoothstep(-0.006, 0.001, eyeDown);
      c *= mix(vec3(1.0), vec3(0.80, 0.66, 0.61), lid * mix(0.42, 0.85, smoothstep(${f5(-0.004 * HEAD.s)}, ${f5(0.015 * HEAD.s)}, e.x)));
      // the lashes stand close at their roots: a fine dark line, thicker outward
      float thick = mix(0.0006, 0.0015, smoothstep(${f5(-0.012 * HEAD.s)}, ${f5(0.012 * HEAD.s)}, e.x));
      float liner = smoothstep(-thick - 0.0005, -thick + 0.0003, eyeUp) * along;
      c *= 1.0 - 0.88 * liner;
      // the edge of the lower lid is wet and a little pink; under it lies a soft roll, and under that its shade
      float lower = smoothstep(-0.003, -0.0005, eyeUp);
      c = mix(c, c * vec3(1.0, 0.80, 0.78), 0.55 * smoothstep(-0.0012, -0.0002, eyeDown) * lower);
      float mid = 1.0 - smoothstep(${f5(0.007 * HEAD.s)}, ${f5(0.015 * HEAD.s)}, abs(e.x));
      c *= 1.0 + 0.07 * exp(-pow((eyeDown + 0.0026) / 0.0014, 2.0)) * mid - vec3(0.10, 0.14, 0.14) * exp(-pow((eyeDown + 0.0058) / 0.0013, 2.0)) * mid;
      // the fold of the upper lid: nearer its edge at the inner corner
      float fold = exp(-pow((eyeUp + eyeFold(e.x)) / 0.00042, 2.0)) * smoothstep(${f5(-0.0125 * HEAD.s)}, ${f5(-0.009 * HEAD.s)}, e.x) * (1.0 - smoothstep(${f5(0.0145 * HEAD.s)}, ${f5(0.0185 * HEAD.s)}, e.x)) * (1.0 - uBlink);
      c *= mix(vec3(1.0), vec3(0.50, 0.36, 0.32), 0.85 * fold);
      const float D = 0.00025;
      float h0 = eyeH(e);
      skGradM += vec3(sx * (eyeH(e + vec2(D, 0.0)) - h0), eyeH(e + vec2(0.0, D)) - h0, 0.0) / D;
    }
  }
  diffuseColor.rgb = c;
  roughnessMod = (mott - 0.5) * 0.08 - 0.13 * vRegion.z - 0.24 * nail - 0.03 * oil + 0.06 * mole.x - 0.17 * skLip + 0.45 * max(skHole, skHair);
  // (no shine from inside a nostril)
  skOil = (1.0 + 0.5 * oil + 0.8 * (mott - 0.5)) * (1.0 - max(skHole, skHair));
  // (the face is made up: powdered, but for the lips)
  skOil *= 1.0 - 0.80 * max(vFace.w, 0.0) * (1.0 - skLip);
  roughnessMod += 0.15 * max(vFace.w, 0.0) * (1.0 - skLip);
  skMatt = max(vFace.w, smoothstep(${f(UP.suprasternale - 0.02)}, ${f(UP.suprasternale + 0.03)}, rp.y)) * (1.0 - skLip);
  // (what hides the sky in the small, which the rays from the vertices do not find: render/rays.ts)
  skinFine = (1.0 + 3.0 * skThin) * (1.0 - 0.5 * crease * step(rp.y, 0.034)) * (1.0 - 0.35 * nailFold) * (1.0 - 0.75 * skHole);
  // how much of the rest pose a pixel spans: what is finer than that is left out
  float span = length(fwidth(rp));
  // the belly (bellyH)
  if (rp.z > 0.02 && rp.y > ${f(H.crotch)} && abs(rp.x) < 0.17) {
    vec2 bp = vec2(rp.x, rp.y - ${f(DIM.NAVEL_Y)});
    float w = smoothstep(0.02, 0.05, rp.z) / 0.0006;
    skGradM += w * vec3(bellyH(bp + vec2(0.0003, 0.0)) - bellyH(bp - vec2(0.0003, 0.0)), bellyH(bp + vec2(0.0, 0.0003)) - bellyH(bp - vec2(0.0, 0.0003)), 0.0);
    // little light gets into the navel, least under its upper rim, and what does is red
    float pit = max(1.0 - navelR2(bp), 0.0);
    pit = pit * (0.7 + 0.3 * smoothstep(-0.004, 0.004, bp.y));
    skinFine *= 1.0 - 0.8 * pow(pit, 0.8);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.8, 0.6, 0.56), pit);
  }
  // the small of the back (backH)
  if (rp.z < -0.03 && rp.y > ${f(H.navel - 0.09)}) {
    float w = 1.0 - smoothstep(-0.055, -0.03, rp.z);
    skGradM += (w / 0.0006) * vec3(backH(rp.xy + vec2(0.0003, 0.0)) - backH(rp.xy - vec2(0.0003, 0.0)), backH(rp.xy + vec2(0.0, 0.0003)) - backH(rp.xy - vec2(0.0, 0.0003)), 0.0);
    skinFine *= 1.0 + 30.0 * w * backH(rp.xy);
  }
  // the folds over the knee (kneeH) and in its hollow (hollowH)
  if (abs(rp.y - ${f(H.patella)}) < 0.07 && span < 0.004) {
    float fade = 1.0 - smoothstep(0.0015, 0.004, span);
    vec2 kp = vec2(abs(rp.x) - ${f(KNEE_AT[0])}, rp.y - ${f(KNEE_AT[1])});
    float front = smoothstep(0.0, 0.03, rp.z - ${f(DIM.KNEE[2])}) * fade;
    if (front > 0.0) {
      float h0 = kneeH(kp, sx);
      skGradM += (front / 0.0003) * vec3(sx * (kneeH(kp + vec2(0.0003, 0.0), sx) - h0), kneeH(kp + vec2(0.0, 0.0003), sx) - h0, 0.0);
      skinFine *= 1.0 + 900.0 * front * min(h0, 0.0);
    }
    float back = smoothstep(0.0, 0.03, ${f(DIM.KNEE[2])} - rp.z) * fade;
    if (back > 0.0) {
      vec2 hp = vec2(abs(rp.x) - ${f(STANCE.knee)}, rp.y - ${f(HOLLOW_Y)});
      float h0 = hollowH(hp);
      skGradM += (back / 0.0003) * vec3(sx * (hollowH(hp + vec2(0.0003, 0.0)) - h0), hollowH(hp + vec2(0.0, 0.0003)) - h0, 0.0);
      skinFine *= 1.0 + 1100.0 * back * h0;
    }
  }
  // the knuckles of the toes (toeH)
  if (rp.y < 0.045 && rp.z > ${f(DIM.ANKLE[2] + 0.1)} && span < 0.002) {
    float fade = (1.0 - smoothstep(0.0008, 0.002, span)) * smooth_;
    vec3 tp = vec3(abs(rp.x), rp.yz);
    float h0 = toeH(tp);
    skGradM += (fade / 0.0002) * vec3(sx * (toeH(tp + vec3(0.0002, 0.0, 0.0)) - h0), 0.0, toeH(tp + vec3(0.0, 0.0, 0.0002)) - h0);
    skinFine *= 1.0 + 1800.0 * fade * h0;
  }
  if (uHosOn > 0.5) {
    // What the tights keep from this pixel of skin is what lies over it in the picture
    // (render/knitBuffer.ts), not what was knitted over it. Knit behind the skin keeps nothing.
    vec4 kb = texelFetch(uKnitBuf, ivec2(gl_FragCoord.xy), 0);
    if (kb.g < vViewPosition.z - uKnitMid + 0.0015) {
      skKnit = kb.r;
      // The yarn that has gathered along the edge of a hole stands on the skin: it keeps the
      // light from a narrow ring just inside the hole, half a stitch wide.
      if (kb.a < 0.5) skinFine *= 1.0 - 0.3 * smoothstep(0.0, 0.5, kb.a);
      // The knit holds the leg in a little: in a hole the skin stands out of it, by four tenths
      // of a millimetre, and rises to that over three millimetres across the edge. (The slope is
      // taken off the soft copy of the knit, between two places that far apart.)
      if (kb.b > 0.0) {
        float d = max(0.0015 / (vViewPosition.z * uKnitScale.z), 4.0), lod = log2(d) - 2.0;
        vec2 q = gl_FragCoord.xy * uKnitScale.xy, dx = vec2(d * uKnitScale.x, 0.0), dy = vec2(0.0, d * uKnitScale.y);
        skBulge = (-0.0004 / (2.0 * d)) * vec2(
          textureLod(uKnitSoft, q + dx, lod).r - textureLod(uKnitSoft, q - dx, lod).r,
          textureLod(uKnitSoft, q + dy, lod).r - textureLod(uKnitSoft, q - dy, lod).r);
      }
    }
  }
  skinOcc = vRegion.w * skinFine;
}
`;

// The relief bends the normal; what a pixel is too coarse to show of it widens the highlight.
//
// The slope of the relief is known in the rest pose. It is carried to the posed surface by the
// turn between the two alone: were the squeeze of the pose carried along too, a fold of the hip,
// where a centimetre of skin ends up in a millimetre, would make the furrows ten times as steep
// and the fold a row of black specks. Skin that the pose pulls taut does lose some of its relief.
const SKIN_NORMAL = /* glsl */ `
{
  skN = nonPerturbedNormal;
${SKIN_DEFORM}
  normal = tiltBy(normalize(normal - gMicro - gMeso), skBulge);
  // Light that comes out of the skin has spread under it over a millimetre or more: the
  // furrows and pores, a tenth of that, are all but gone from it. Only the gloss on top shows them.
  skDN = tiltBy(normalize(skN - gMeso - uDiffDetail * gMicro), skBulge);
  // Largest normal change per metre, independent of the orientation of the screen
  // axes. Express the two derivatives on the orthonormal surface frame, then take
  // the largest singular value of the normal gradient. The LUT expects 1/mm.
  vec3 nX = dFdx(skN), nY = dFdy(skN);
  vec3 dx = cross(sY, face) / max(sArea, 1e-15), dy = cross(face, sX) / max(sArea, 1e-15);
  vec3 n1 = nX * dot(dx, E1) + nY * dot(dy, E1);
  vec3 n2 = nX * dot(dx, E2) + nY * dot(dy, E2);
  float xx = dot(n1, n1), yy = dot(n2, n2);
  skCurv = valid * 0.001 * sqrt(0.5 * (xx + yy + length(vec2(xx - yy, 2.0 * dot(n1, n2)))));
  skLost *= keep * keep;
  float a2 = roughnessFactor * roughnessFactor;
  roughnessFactor = min(1.0, sqrt(sqrt(a2 * a2 + skLost)));
}
`;

// What stands around a point takes light away from it: the floor under a foot, a fold of the
// body, the other leg, the skirt. And what little passes the knit of the tights is all the
// skin under them gets. Where the rays from the vertices are in (render/rays.ts), they
// say how much of the room is hidden; the shaders' guesses are for until they are.
const SKIN_SHADE = /* glsl */ `
{
  vec3 wn = inverseTransformDirection(skN, viewMatrix);
  float nearFloor = 1.0 - smoothstep(0.0, 0.04, vWorld.y);
  float floorOcc = mix(1.0 - 0.9 * nearFloor * clamp(0.45 - 0.9 * wn.y, 0.0, 1.0), 1.0, uRtW);
  float sky = mix(floorOcc * skinOcc * legSky(vWorld, wn, vRest) * mix(0.1, 1.0, vSkirtVis), vRt0.r * skinFine, uRtW);
  float knitSky = 1.0, knitView = 1.0;
  if (skKnit > 0.0) {
    knitSky = exp(-1.4 * skKnit);
    knitView = knitPass(skKnit, abs(dot(skN, normalize(vViewPosition))));
  }
  reflectedLight.indirectDiffuse *= sky * knitSky;
  // Approximate the two crossings at the neighbouring skin by the local knit depth.
  // It goes to zero in a hole or above the waistband, and thins as the knit stretches.
  float giveBack = exp(-2.0 * skKnit);
  reflectedLight.indirectDiffuse += uRtW * uBounce * giveBack * knitSky * vRt1.gba * material.diffuseColor * BRDF_Lambert(material.diffuseColor);
  reflectedLight.indirectSpecular *= sky * sky * knitView * skCavity;
  clearcoatSpecularIndirect *= sky * sky * knitView * skCavity;
  sheenSpecularIndirect *= sky * knitSky;
  float fold = mix(1.0, mix(skinOcc, skinFine, uRtW), 0.6);
  reflectedLight.directDiffuse *= mix(1.0, floorOcc, 0.4) * fold;
  reflectedLight.directSpecular *= floorOcc * fold * fold * skCavity;
  clearcoatSpecularDirect *= floorOcc * fold * fold * skCavity;
}
`;

export interface SkinUniforms {
  uDetail: { value: THREE.Texture };
  /** what colours the skin in the small, laid like the relief (render/skinDetail.ts) */
  uPigment: { value: THREE.Texture };
  /** height of the fine relief, 1 = as measured */
  uRelief: { value: number };
  /** what comes out of the skin by the angle to a light and the curvature (render/skinScatter.ts) */
  uScatter: { value: THREE.Texture };
  /** how much wider the lights make a highlight: added to the square of its width (alpha²) */
  uLightSize: { value: number };
  /** share of the fine relief that still shows in the light that comes out of the skin */
  uDiffDetail: { value: number };
  /** how unevenly blood and melanin lie */
  uChroma: { value: number };
  /** how much darker the furrows and pores are */
  uCavity: { value: number };
  /** what the rays from each vertex found (render/rays.ts): sky, key, rim, left rim; fill */
  uRt0: { value: THREE.Texture | null };
  uRt1: { value: THREE.Texture | null };
  /** how far to go by the rays rather than the guesses */
  uRtW: { value: number };
  /** for looking at the rays' answers alone: 1 sky, 2 key, 3 rim, 4 left rim, 5 fill (0: the skin) */
  uRtShow: { value: number };
  /** how much of the light the skin gives back to itself is added (1: as reckoned) */
  uBounce: { value: number };
  /** how far the upper lids are down over the eyes (0 open, 1 shut) */
  uBlink: { value: number };
  /** above this height of the figure at rest (x), which changes front to back by y for each metre, the head is left out: a picture of a head stands there (render/headSplat.ts) */
  uHeadCut: { value: THREE.Vector2 };
  /** the top is worn (1) or off (0) */
  uTopOn: { value: number };
}

/**
 * Skin: a base tone with the regional differences of a real body and the uneven lie of its
 * pigments, a fine relief that breaks up the highlight, an oily film over a rougher surface (two
 * highlights of different width, each as wide as the softboxes make it), and light that comes
 * out of the skin a little way from where it went in (render/skinScatter.ts): soft and red where
 * the skin curves sharply, and blind to the fine relief.
 */
export function makeSkinMaterial(detail: THREE.Texture, pigment: THREE.Texture) {
  const uniforms: SkinUniforms = {
    uDetail: { value: detail }, uPigment: { value: pigment }, uRelief: { value: 1 }, uScatter: { value: flatScatterLUT() },
    uLightSize: { value: (LIGHT_SIN / 2) ** 2 }, uDiffDetail: { value: 0.2 }, uChroma: { value: 1 }, uCavity: { value: 0.7 },
    uRt0: { value: null }, uRt1: { value: null }, uRtW: { value: 0 }, uRtShow: { value: 0 }, uBounce: { value: 1 }, uBlink: { value: 0 }, uTopOn: { value: 1 }, uHeadCut: { value: new THREE.Vector2(1e3, 0) },
  };
  const m = new THREE.MeshPhysicalMaterial({
    // L* 73.5, a* 7.5, b* 13.5: fair skin, a little lighter and less yellow than the inside of the
    // forearm measures (docs/optimization-plan.md 2.3: a* 7, b* 15)
    color: new THREE.Color('#ccaf9c'),
    // (what makes skin dull is mostly finer than the lines the relief tile carries, which add
    // their own share to this from afar: together a slope of 0.28, as skin measures)
    roughness: 0.5,
    metalness: 0,
    // the surface of skin: n = 1.4, so 2.8 % of the light is reflected head-on
    ior: 1.4,
    specularIntensity: 1,
    clearcoat: 0.4,
    clearcoatRoughness: 0.34,
    envMapIntensity: 1,
  });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SHARED, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aRest;
attribute vec3 aRestN;
attribute vec4 aRegion;
attribute vec4 aTissue;
attribute vec4 aFace;
varying vec4 vFace;
varying vec3 vRest;
varying vec3 vRestN;
varying vec4 vRegion;
varying vec4 vTissue;
uniform sampler2D uRt0;
uniform sampler2D uRt1;
varying vec4 vRt0;
varying vec4 vRt1;
// What is uneven over a hand's breadth is worked out at the vertices, which lie a few
// millimetres apart: how blotched with blood (.x), how tanned (.y), how plain the veins (.z);
// and a wobble for what runs in lines.
varying vec3 vLow;
varying vec3 vWob;
${GLSL_NOISE}
${SURROUND_VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vRest = aRest; vRestN = aRestN; vRegion = aRegion; vTissue = aTissue; vFace = aFace;
vLow = vec3(fbm3(aRest * 9.0 + 4.0), fbm3(aRest * 6.0 + 11.0), vnoise(aRest * 10.0 + 31.0));
vWob = vec3(vnoise(aRest * 23.0 + 3.1), vnoise(aRest * 23.0 + 7.7), vnoise(aRest * 23.0 + 12.3)) - 0.5;
ivec2 rtAt = ivec2(gl_VertexID % ${RAY_W}, gl_VertexID / ${RAY_W});
vRt0 = texelFetch(uRt0, rtAt, 0);
vRt1 = texelFetch(uRt1, rtAt, 0);
${SURROUND_VERT}`);
    // The light that comes out of the skin is looked up by the angle to the light and the
    // curvature (render/skinScatter.ts), on the normal without the fine relief. The highlights
    // keep the plain cosine, or they would flare up along edges turned from the light.
    let lights = THREE.ShaderChunk.lights_physical_pars_fragment;
    lights = swap(lights, 'vec3 irradiance = dotNL * directLight.color;',
      `vec3 irradiance = dotNL * directLight.color;
	vec3 skinWrap = directLight.color * skinScatter(dot(skDN, directLight.direction), skCurv);
	// The lights are softboxes, not points: their reflection is as wide as they look from here.
	PhysicalMaterial skWide = material;
	skWide.roughness = min(1.0, sqrt(sqrt(pow4(material.roughness) + uLightSize)));
	#ifdef USE_CLEARCOAT
	skWide.clearcoatRoughness = min(1.0, sqrt(sqrt(pow4(material.clearcoatRoughness) + uLightSize)));
	#endif`);
    lights = swap(lights, 'BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material )',
      'BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, skWide )');
    lights = swap(lights, 'vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );',
      'vec3 specularBRDF = BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, skWide );');
    lights = swap(lights, 'irradiance *= sheenEnergyComp;', 'irradiance *= sheenEnergyComp;\n\t\tskinWrap *= sheenEnergyComp;');
    lights = swap(lights, 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
      'reflectedLight.directDiffuse += skinWrap * diffuseBRDF * ( 1.0 - F );');
    // the light of the room on the skin comes out of it as smooth as the light of the lamps
    const maps = swap(THREE.ShaderChunk.lights_fragment_maps, 'iblIrradiance += getIBLIrradiance( geometryNormal );', 'iblIrradiance += getIBLIrradiance( skDN );');
    const frag = (from: string, to: string) => { sh.fragmentShader = swap(sh.fragmentShader, from, to); };
    frag('#include <common>', `#include <common>
uniform sampler2D uDetail;
uniform sampler2D uPigment;
uniform float uRelief;
uniform float uLightSize;
uniform float uDiffDetail;
uniform float uChroma;
uniform float uCavity;
uniform sampler2D uKnitBuf;
uniform float uKnitMid;
uniform sampler2D uKnitSoft;
uniform vec3 uKnitScale;
varying vec3 vRest;
varying vec3 vRestN;
varying vec4 vRegion;
varying vec4 vTissue;
varying vec4 vFace;
uniform float uBlink;
uniform vec2 uHeadCut;
uniform float uTopOn;
${EYE_PARS}
${EYE_RELIEF}
${LIP_PARS}
varying vec3 vLow;
varying vec3 vWob;
uniform float uRtW;
uniform int uRtShow;
${DISPLAY_COLOR}
float lostSlope(vec4 m) { return max(m.z - dot(m.xy, m.xy), 0.0); }
uniform float uBounce;
varying vec4 vRt0;
varying vec4 vRt1;
float roughnessMod = 0.0;
float skinOcc = 1.0;
float skinFine = 1.0;
float skLost = 0.0;
// how much deeper than the tile the fine relief is here, how much of the gloss its lines and
// pits leave, how much of the film of oil there is, and how much of this place is a toenail
float skDeep = 1.0, skCavity = 1.0, skOil = 1.0, skNail = 0.0;
// how much higher the skin stands from one pixel to the next, where it rises out of a hole in
// the tights: metres, across the picture and up it
vec2 skBulge = vec2(0.0);
// slope of the fine relief (skGrad) and of the folds and hollows of the body (skGradM), in the rest pose
vec3 skGrad = vec3(0.0), skGradM = vec3(0.0);
vec3 skN = vec3(0.0, 0.0, 1.0);
// the normal the light that comes out of the skin sees: the shape, without the fine relief
vec3 skDN = vec3(0.0, 0.0, 1.0);
// curvature of the skin here, 1/mm
float skCurv = 0.0;
${SCATTER_PARS}
// optical depth of the tights over this pixel, seen head-on (0: none)
float skKnit = 0.0;
${GLSL_NOISE}
${SURROUND_FRAG_PARS}
${KNIT_PARS}
${TILT_PARS}
${BELLY}
${CREASE_PARS}
float skinLit(vec3 l) { return legLight(vWorld, inverseTransformDirection(l, viewMatrix), vRest); }
float skinBend(vec3 l) { return bendPass(vWorld, inverseTransformDirection(l, viewMatrix), vRest); }
float skinUnderKnit(vec3 l) { return skKnit > 0.0 ? knitPass(skKnit, dot(skN, l)) : 1.0; }
// how much of light i reaches here: the rays' answer, or until they are in, the guess g
// (the lights in the order three.js takes them: the key, the fill card, the rim, the left rim)
float skinRay(int i, float g) { return mix(g, i == 0 ? vRt0.g : i == 1 ? vRt1.r : i == 2 ? vRt0.b : vRt0.a, uRtW); }`);
    // What the top covers of the belly is not drawn while it is worn: under the cloth the belly
    // breathes, and would come through it. (Above the waist what is covered is not drawn at all then.)
    frag('#include <color_fragment>', `#include <color_fragment>
if (uTopOn > 0.5) {
  if (vRest.y > ${f(TOP.hem + 0.006)} && vRest.y < ${f(H.top + 0.01)} && abs(vRest.x) < ${f(SLEEVE_X)}) discard;
} else if (abs(vRest.x) < ${f(SLEEVE_X)} && (vFace.w < -0.5 ? vRest.y > ${f(WAIST_SEAM)} : vRest.y < ${f(WAIST_SEAM)})) {
  // with the top off, the skin of the legs (vFace.w: -1) ends at the seam above the waist and that of the trunk begins there
  discard;
}
// between the lids the eye shows: the skin of the lids is not drawn there
float eyeUp = -1.0, eyeDown = -1.0, skLip = 0.0, skHole = 0.0, skMatt = 0.0, skThin = 0.0, skHair = 0.0;
bool eyeNear = vFace.w > 0.5 && abs(abs(vRest.x) - ${f5(EYE_AT[0])}) < ${f5(0.024 * HEAD.s)} && abs(vRest.y - ${f5(EYE_AT[1])}) < ${f5(0.018 * HEAD.s)};
if (vFace.w > -0.5 && abs(vRest.x) < 0.14 && vRest.y > uHeadCut.x + uHeadCut.y * (vRest.z - ${f5(HEAD.z0)})) discard;
if (eyeNear) {
  eyeLids(vRest, uBlink, eyeUp, eyeDown);
  if (min(eyeUp, eyeDown) > 0.0) discard;
}
` + SKIN_COLOR);
    frag('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + roughnessMod, 0.2, 1.0);');
    frag('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + SKIN_NORMAL);
    frag('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
#ifdef USE_CLEARCOAT
	clearcoatNormal = normalize(mix(nonPerturbedNormal, normal, 0.7));
#endif`);
    // the oily film lies over the same relief, a little evened out
    frag('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
	// (the down of the face scatters what would glance off it: no glare down the side of the nose from the lamps behind)
	material.specularF90 *= mix(1.0, 0.22, skMatt);
#ifdef USE_CLEARCOAT
	material.clearcoatRoughness = min(1.0, sqrt(sqrt(pow4(material.clearcoatRoughness) + 0.6 * skLost)));
	// the film is uneven; a nail is all gloss
	material.clearcoat = mix(clamp(material.clearcoat * skOil, 0.0, 1.0), 0.85, skNail);
	material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.16, skNail);
#endif`);
    frag('#include <lights_physical_pars_fragment>', lights);
    frag('#include <lights_fragment_maps>', maps);
    frag('#include <lights_fragment_begin>', lightsBegin({
      shadowed: (shadow) => `skinRay( UNROLLED_LOOP_INDEX, ( ${shadow} ) * skinBend( directLight.direction ) )`,
      unshadowed: 'skinRay( UNROLLED_LOOP_INDEX, skinLit( directLight.direction ) )',
      every: 'skinUnderKnit( directLight.direction )',
    }));
    frag('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + SKIN_SHADE);
    frag('#include <dithering_fragment>', `#include <dithering_fragment>
if (uRtShow > 0) {
  float visibility = uRtShow == 1 ? vRt0.r : uRtShow == 2 ? vRt0.g : uRtShow == 3 ? vRt0.b : uRtShow == 4 ? vRt0.a : vRt1.r;
  gl_FragColor = vec4(displayColor(vec3(visibility)), 1.0);
}`);
  };
  m.customProgramCacheKey = () => 'skin-v39';
  return { material: m, uniforms };
}
