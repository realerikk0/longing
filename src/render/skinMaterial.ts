import * as THREE from 'three';
import { DIM, TOES, toeAt } from '../body/sdf';
import { H, KNOBS, SLIM, STANCE, UP, hipsX, ry } from '../body/figure';
import { HEAD } from '../body/headShape';
import { SLEEVE_X, TOP, WAIST_SEAM } from '../body/upperMesh';
import { LID_NORMAL, LID_PARS, LID_POSITION } from './eyeSkin';
import { HEAD_COLOR, HEAD_PARS, PORTRAIT_PARS, PORTRAIT_SHADE } from './faceSkin';
import { FACE_LIGHT } from './lamps';
import { HAND_COLOR, HAND_HOLLOW, HAND_LEE } from './nails';
import { DISPLAY_COLOR } from './renderer';
import { SKIN_DEFORM } from './skinDeform';
import { DETAIL_TILE, FACE_RELIEF } from './skinDetail';
import { LIGHT_SIN, SCATTER_PARS, flatScatterLUT } from './skinScatter';
import { RAY_VERTEX } from './rays';
import { GLSL_NOISE, KNIT_PARS, SHARED, SURROUND_FRAG_PARS, SURROUND_VERT, SURROUND_VERT_PARS, TILT_PARS, CUT_PARS, cutLast, insideEdges, lightsBegin, swap } from './shade';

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
const SKIN_MOLES = /* glsl */ `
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
`;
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
// (the front point of the hip bone is written as it lies on the drawn figure: figure.ts)
const SPINE = [0.112 * SLIM * hipsX(0.925), ry(0.925) - DIM.NAVEL_Y], PUBIS = [0.03, H.crotch + 0.05 - DIM.NAVEL_Y];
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

/** the colour, the gloss and the small relief of the skin of the body (that of the head: faceSkin.ts) */
const BODY_COLOR = /* glsl */ `
{
  vec3 rp = vRest;
  float sx = rp.x < 0.0 ? -1.0 : 1.0;
  float crease = 0.0;
  // what lies under the skin, and how it is made
  vec4 tissue = vTissue;${CREASES}
  // toenails: a smoother, paler plate on top of every toe tip, in a fold of skin, with a pale
  // half-moon at its root
  float nail = 0.0, nailEdge = 0.0, nailMoon = 0.0, nailFold = 0.0;
  // (they are found by where a point lies over the floor: only the feet are asked)
  if (rp.y < 0.08) {
${NAILS}
  }${HAND_COLOR}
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
  // (the lines of the neck are fainter than those of the limbs: it goes on from the face, which has none to be seen)
  relief *= 1.0 - 0.6 * skShare;
  skGrad *= 1.0 - 0.6 * skShare;
  vec4 pg = tw.x * texture2D(uPigment, q.zy) + tw.y * texture2D(uPigment, q.xz) + tw.z * texture2D(uPigment, q.xy);
  vec4 pg2 = tw.x * texture2D(uPigment, turn * q2.zy) + tw.y * texture2D(uPigment, turn * q2.xz) + tw.z * texture2D(uPigment, turn * q2.xy);
  float follicle = pg.r * smooth_ * (1.0 - tissue.w);
  float grain = pg.g - 0.5 + 0.7 * (pg2.g - 0.5), speck = pg.b - 0.5 + 0.8 * (pg2.b - 0.5), oil = pg.a + pg2.a - 1.0;
  // creased skin is lined more deeply, skin drawn tight over bone less
  skDeep = (1.0 + 0.9 * tissue.z - 0.3 * max(vRegion.z, 0.0)) * smooth_;
  // the lines and pits hold no gloss
  skCavity = clamp(1.0 + 2.2 * relief * skDeep, 0.35, 1.15);

  float mott = fbm3(rp * 46.0);
  float blot = vLow.x;
  vec3 c = diffuseColor.rgb * portraitTone(rp);
  // regions of the body: flushed (in blotches and specks, not evenly), pale or tanned
  // (The thick skin of the sole is full of blood and has no pigment over it: flushed, it goes a
  // deeper and more orange red than thin skin does; unflushed, it is a little yellow.)
  c *= mix(vec3(1.0), mix(vec3(1.0, 0.72, 0.70), vec3(1.0, 0.53, 0.46), tissue.w), clamp(vRegion.x * (0.7 + 0.6 * blot + mix(0.45, 0.12, tissue.w) * speck), 0.0, 1.0));
  c *= mix(vec3(1.0), vec3(1.0, 0.96, 0.86), tissue.w);
  c *= mix(vec3(1.0), vec3(1.07, 1.085, 1.12), max(vRegion.y, 0.0));
  c *= mix(vec3(1.0), vec3(0.92, 0.885, 0.82 - 0.03 * skShare), max(-vRegion.y, 0.0));
  // Skin owes its colour to two pigments, and neither lies evenly. The blood under it takes
  // green and blue: here and there a blotch a few centimetres across is redder, the small
  // vessels show as a faint net a finger's breadth wide where the skin is thin over fat, and
  // closer still the blood lies in specks. Melanin takes blue most: the tan is a little uneven
  // over a hand's breadth, and grained finely.
  // (Less of either than the average would turn the tone grey or green, not paler: the
  // unevenness is mostly more blood, not less.)
  vec3 wob = vWob;
  float net = 1.0 - smoothstep(0.02, 0.15, abs(vnoise(rp * 52.0 + 1.6 * wob + 40.0) - 0.5));
  float blood = 0.14 * smoothstep(0.4, 0.75, blot) + 0.22 * (mott - 0.5) + 0.13 * speck + 0.12 * (net - 0.3) * tissue.y * (0.4 + 1.2 * blot);
  float mel = 0.3 * (vLow.y - 0.5) + 0.14 * grain;
  c *= exp(-uChroma * (vec3(0.04, 0.6, 0.5) * blood + vec3(0.3, 0.5, 0.8) * mel));
  // A vein under thin skin takes the red that goes deep enough to meet it and leaves the rest:
  // a soft line, bluer and greener than the skin beside it. They run along the limb.
  if (tissue.x > 0.03) {
    float along = 1.0 - smoothstep(0.06, 0.1, rp.y);
    float vein = mix(veinLine(rp * vec3(36.0, 9.0, 36.0) + 1.5 * wob), veinFoot(rp), along);
    // (not everywhere: but where the skin is thinnest, on the instep, hardly a stretch is without one)
    vein *= mix(smoothstep(0.3, 0.6, vLow.z), 1.0, 0.6 * tissue.x) * tissue.x;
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
  diffuseColor.rgb = c * uSkinTint;
  roughnessMod = (mott - 0.5) * 0.08 - 0.13 * vRegion.z - 0.24 * nail - 0.03 * oil + 0.06 * mole.x;
  // (from the chest up it is as matt as the face)
  skOil = (1.0 + 0.5 * oil + 0.8 * (mott - 0.5)) * (1.0 - 0.60 * skShare);
  skMatt = max(skShare, smoothstep(${f(UP.suprasternale - 0.02)}, ${f(UP.suprasternale + 0.03)}, rp.y));
  // (what hides the sky in the small, which the rays from the vertices do not find: render/rays.ts)
  skinFine = (1.0 - 0.5 * crease * step(rp.y, 0.034)) * (1.0 - 0.35 * nailFold) * ${HAND_HOLLOW};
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
    // (a knee with more over it has as much less slack skin: figure.ts, the knob knee)
    float front = smoothstep(0.0, 0.03, rp.z - ${f(DIM.KNEE[2])}) * fade * ${f(KNOBS.knee)};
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
  // (At the edge of a triangle there can be next to no way from one pixel to the next: the skin in a
  // hole stood up there like a wall, as one white dot. It rises by four tenths of a millimetre in three.)
  if (skBulge != vec2(0.0)) {
    vec3 r1 = cross(sY, skN), r2 = cross(skN, sX);
    skBulge *= min(1.0, 0.14 * abs(dot(sX, r1)) / max(length(skBulge.x * r1 + skBulge.y * r2), 1e-15));
  }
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
const skinShade = (head: boolean) => /* glsl */ `
{
  vec3 wn = inverseTransformDirection(skN, viewMatrix);
${head ? `  float sky = mix(skinOcc, vRt0.r * skinFine, uRtW);
  const float floorOcc = 1.0, knitSky = 1.0, knitView = 1.0, giveBack = 1.0;` : `  float nearFloor = 1.0 - smoothstep(0.0, 0.04, vWorld.y);
  float floorOcc = mix(1.0 - 0.9 * nearFloor * clamp(0.45 - 0.9 * wn.y, 0.0, 1.0), 1.0, uRtW);
  float sky = vRt0.r * skinFine;
  if (uRtW < 1.0) sky = mix(floorOcc * skinOcc * legSky(vWorld, wn, vRest) * mix(0.1, 1.0, vSkirtVis), sky, uRtW);
  float knitSky = 1.0, knitView = 1.0;
  if (skKnit > 0.0) {
    knitSky = exp(-1.4 * skKnit);
    knitView = knitPass(skKnit, abs(dot(skN, normalize(vViewPosition))));
  }
  // Approximate the two crossings at the neighbouring skin by the local knit depth.
  // It goes to zero in a hole or above the waistband, and thins as the knit stretches.
  float giveBack = exp(-2.0 * skKnit);`}
  float fold = mix(1.0, mix(skinOcc, skinFine, uRtW), 0.6);
  reflectedLight.directDiffuse *= mix(1.0, floorOcc, 0.4) * fold;
  // (The lamps are softboxes, and would lie on a face as hard bright bars: it has little of their
  // gloss, and that of the soft light before it instead. What its hollows throw on is in skinHollow.)
  float shine = floorOcc * fold * fold * skCavity * mix(1.0, 0.20, skShare);
  reflectedLight.directSpecular *= shine;
  clearcoatSpecularDirect *= shine;
${PORTRAIT_SHADE}
  reflectedLight.indirectDiffuse *= room * knitSky;
  reflectedLight.indirectDiffuse += uRtW * uBounce * mix(1.0, 0.3, skShare) * giveBack * knitSky * vRt1.gba * material.diffuseColor * BRDF_Lambert(material.diffuseColor);${head ? '' : HAND_LEE}
  float mirrored = sky * sky * knitView * skCavity * mix(1.0, uFaceRoom.w, skShare);
  reflectedLight.indirectSpecular *= mirrored;
  clearcoatSpecularIndirect *= mirrored;
  sheenSpecularIndirect *= sky * knitSky;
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
  /** the tone of her skin, as so many times the default's, by colour (body/characters.ts) */
  uSkinTint: { value: THREE.Vector3 };
  /** how unevenly blood and melanin lie */
  uChroma: { value: number };
  /** how much darker the furrows and pores are */
  uCavity: { value: number };
  /** what the rays from each vertex found (render/rays.ts): sky, key, rim, left rim; fill */
  uRt0: { value: THREE.Texture | null };
  uRt1: { value: THREE.Texture | null };
  /** how far to go by the rays rather than the guesses */
  uRtW: { value: number };
  /** how much of a mean over the points round about to take on the legs, and between which of their rings (RAY_VERTEX in render/rays.ts) */
  uRtEven: { value: number };
  uRtRings: { value: THREE.Vector2 };
  /** for looking at the rays' answers alone: 1 sky, 2 key, 3 rim, 4 left rim, 5 fill (0: the skin) */
  uRtShow: { value: number };
  /** how much of the light the skin gives back to itself is added (1: as reckoned) */
  uBounce: { value: number };
  /** where the upper lids are: 0 as at rest, 1 shut, less than 0 raised (eyes.ts: lidAt) */
  uBlink: { value: number };
  /** how much of the way up the brows are, and the skin under them (facePaint.ts: BROW_LIFT) */
  uBrows: { value: number };
  /** above this height of the figure at rest (x), which changes front to back by y for each metre, the head is left out: a picture of a head stands there (render/headSplat.ts) */
  uHeadCut: { value: THREE.Vector2 };
  /** the top is worn (1) or off (0) */
  uTopOn: { value: number };
  /** how the head's bone is turned: what of the lids moves goes with it */
  uHeadTurn: { value: THREE.Matrix3 };
  /** how far the head is from where it stands at rest, metres: where the face is seen from goes by this */
  uHeadOff: { value: THREE.Vector3 };
  // the light of a portrait, from the chest up (render/faceSkin.ts):
  /** how much of each lamp there is of it (key, fill, rim, left rim) */
  uFaceLamp: { value: THREE.Vector4 };
  /** the soft light from the front: its colour, and how far it reaches round (as a cosine); and the way to it */
  uFaceFill: { value: THREE.Vector4 };
  uFaceWay: { value: THREE.Vector3 };
  /** and the light a card throws back from the other side */
  uFaceCard: { value: THREE.Vector3 };
  /** the light that goes along with whoever walks round her: its colour, and how softly it begins to take the place of the soft light from the front (as a sine; it has all of it a quarter turn round) */
  uFaceRound: { value: THREE.Vector4 };
  /** what the hair keeps of the light: how much of what is told of that (vFace.w) acts on the soft light, how much on all other, and the power it is raised to; and how much of the shade over the top of the forehead there is */
  uFaceVeil: { value: THREE.Vector4 };
  /** the light of the room: how it is tinted, and how much of what it mirrors on the skin is left */
  uFaceRoom: { value: THREE.Vector4 };
  /** the soft light's gloss on the skin: how strong, how rough; how much of a lamp the hair and what else stands before it lets by, and how much of the light of the room */
  uFaceGloss: { value: THREE.Vector4 };
  /** the tone of the skin there, over that of the body */
  uFaceTone: { value: THREE.Vector3 };
  /** the relief of the skin of a face (render/skinDetail.ts) */
  uPores: { value: THREE.Texture };
}

/**
 * Skin: a base tone with the regional differences of a real body and the uneven lie of its
 * pigments, a fine relief that breaks up the highlight, an oily film over a rougher surface (two
 * highlights of different width, each as wide as the softboxes make it), and light that comes
 * out of the skin a little way from where it went in (render/skinScatter.ts): soft and red where
 * the skin curves sharply, and blind to the fine relief.
 *
 * It is two materials that share all their uniforms: one for the head, which has a face and none
 * of what the shader has to ask about feet, knees and tights, and one for the rest. Where the
 * two meet, at the neck, they are the same.
 */
export function makeSkinMaterial(detail: THREE.Texture, pigment: THREE.Texture) {
  const uniforms: SkinUniforms = {
    // (The fine relief stands higher than it was measured, more of it shows in the light out of the skin, and blood and melanin lie
    // more unevenly than the even tone they were set to: at the size of a pixel the skin as measured was as smooth as a doll's.)
    uDetail: { value: detail }, uPigment: { value: pigment }, uRelief: { value: 1.6 }, uScatter: { value: flatScatterLUT() },
    uLightSize: { value: (LIGHT_SIN / 2) ** 2 }, uDiffDetail: { value: 0.45 }, uChroma: { value: 1.25 }, uSkinTint: { value: new THREE.Vector3(1, 1, 1) }, uCavity: { value: 0.95 },
    uRt0: { value: null }, uRt1: { value: null }, uRtW: { value: 0 }, uRtEven: { value: 0 }, uRtRings: { value: new THREE.Vector2() }, uRtShow: { value: 0 }, uBounce: { value: 1 }, uBlink: { value: 0 }, uBrows: { value: 0 }, uTopOn: { value: 1 }, uHeadCut: { value: new THREE.Vector2(1e3, 0) },
    uHeadTurn: { value: new THREE.Matrix3() }, uHeadOff: { value: new THREE.Vector3() }, uFaceLamp: { value: new THREE.Vector4(0.08, 0.25, 0.25, 0.25) }, uFaceFill: { value: new THREE.Vector4(0.70, 0.705, 0.695, 0.35) }, uFaceWay: { value: new THREE.Vector3().fromArray(FACE_LIGHT) },
    uFaceCard: { value: new THREE.Vector3(0.195, 0.160, 0.141) }, uFaceRound: { value: new THREE.Vector4(0.742, 0.711, 0.687, 0.1) }, uFaceRoom: { value: new THREE.Vector4(0.26, 0.248, 0.24, 0.35) }, uFaceGloss: { value: new THREE.Vector4(1.8, 0.48, 0.40, 0.48) }, uFaceTone: { value: new THREE.Vector3(1.03, 0.97, 1.0) }, uFaceVeil: { value: new THREE.Vector4(1, 0.4, 1.2, 1) }, uPores: FACE_RELIEF,
  };
  return { material: skinPart(false, uniforms), head: skinPart(true, uniforms), uniforms };
}

function skinPart(head: boolean, uniforms: SkinUniforms): THREE.MeshPhysicalMaterial {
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
varying vec4 ${head ? 'vEdge' : 'vTissue'};
${RAY_VERTEX}
varying vec4 vRt0;
varying vec4 vRt1;
// What is uneven over a hand's breadth is worked out at the vertices, which lie a few
// millimetres apart: how blotched with blood (.x), how tanned (.y), how plain the veins (.z);
// and a wobble for what runs in lines (on the head: what is uneven over a centimetre, the tan (.x) and the blood (.y), and the tan over half of one (.z)).
varying vec3 vLow;
varying vec3 vWob;
${GLSL_NOISE}
${head ? LID_PARS : SURROUND_VERT_PARS}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>${head ? LID_NORMAL : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${head ? LID_POSITION : ''}
vRest = aRest; vRestN = aRestN; vRegion = aRegion; ${head ? 'vEdge' : 'vTissue'} = aTissue; vFace = aFace;
vLow = vec3(fbm3(aRest * 9.0 + 4.0), fbm3(aRest * 6.0 + 11.0), vnoise(aRest * 10.0 + 31.0));
vWob = ${head ? 'vec3(vnoise(aRest * 90.0 + 3.1), vnoise(aRest * 130.0 + 7.7), vnoise(aRest * 210.0 + 21.3))' : 'vec3(vnoise(aRest * 23.0 + 3.1), vnoise(aRest * 23.0 + 7.7), vnoise(aRest * 23.0 + 12.3))'} - 0.5;
rayVertex(vRt0, vRt1);
${head ? '' : SURROUND_VERT}`);
    // The light that comes out of the skin is looked up by the angle to the light and the
    // curvature (render/skinScatter.ts), on the normal without the fine relief. The highlights
    // keep the plain cosine, or they would flare up along edges turned from the light.
    let lights = THREE.ShaderChunk.lights_physical_pars_fragment;
    lights = swap(lights, 'vec3 irradiance = dotNL * directLight.color;',
      `vec3 irradiance = dotNL * directLight.color;
	vec3 skinWrap = directLight.color * skinScatter(dot(skDN, directLight.direction), skCurv);${head ? `
	// (an ear is thin enough for some of the light from behind it to come through, red)
	skinWrap += skThin * directLight.color * max(-dot(skDN, directLight.direction), 0.0) * vec3(0.26, 0.07, 0.04);` : ''}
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
uniform sampler2D uPigment;
uniform float uRelief;
uniform float uLightSize;
uniform float uDiffDetail;
uniform vec3 uSkinTint;
uniform float uChroma;
uniform float uCavity;
${head ? 'uniform float uBlink;' : `uniform sampler2D uDetail;
uniform sampler2D uKnitBuf;
uniform float uKnitMid;
uniform sampler2D uKnitSoft;
uniform vec3 uKnitScale;`}
varying vec3 vRest;
varying vec3 vRestN;
varying vec4 vRegion;
varying vec4 ${head ? 'vEdge' : 'vTissue'};
varying vec4 vFace;
uniform vec2 uHeadCut;
uniform float uTopOn;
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
// how much of the red of a lip, of a hollow, of a skin that is matt, of one that light comes through, of the roots of the hair and of a wet rim this place is
float skLip = 0.0, skRim = 0.0, skHole = 0.0, skMatt = 0.0, skThin = 0.0, skHair = 0.0, skWet = 0.0;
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
${TILT_PARS}
${CUT_PARS}${PORTRAIT_PARS}
${head ? HEAD_PARS : `${SURROUND_FRAG_PARS}
${KNIT_PARS}
${BELLY}
${SKIN_MOLES}
${CREASE_PARS}
// (these guesses take longer than all else that is worked out for the skin of a leg: once the rays are in, none is made)
float skinLit(vec3 l) { if (uRtW >= 1.0) return 1.0; return legLight(vWorld, inverseTransformDirection(l, viewMatrix), vRest); }
float skinBend(vec3 l) { if (uRtW >= 1.0) return 1.0; return bendPass(vWorld, inverseTransformDirection(l, viewMatrix), vRest); }
float skinUnderKnit(vec3 l) { return skKnit > 0.0 ? knitPass(skKnit, dot(skN, l)) : 1.0; }`}
// how much of light i reaches here: the rays' answer, or until they are in, the guess g
// (the lights in the order three.js takes them: the key, the fill card, the rim, the left rim)
float skinRay(int i, float g) { return mix(g, i == 0 ? vRt0.g : i == 1 ? vRt1.r : i == 2 ? vRt0.b : vRt0.a, uRtW); }
// what of light i, which comes from l, falls on the skin, where the shaders' guess is g
vec3 skinLamp(int i, vec3 l, float g) { return portraitLamp(i, skinRay(i, g${head ? '' : ' * (i == 0 ? skinBend(l) : 1.0)'})); }`);
    // What the top covers of the belly is not drawn while it is worn: under the cloth the belly
    // breathes, and would come through it. (Above the waist what is covered is not drawn at all then.)
    frag('#include <color_fragment>', `#include <color_fragment>
${head ? '' : `float skStep = length(fwidth(vRest));
if (uTopOn > 0.5) {
  float under = min(min(vRest.y - ${f(TOP.hem + 0.006)}, ${f(H.top + 0.01)} - vRest.y), ${f(SLEEVE_X)} - abs(vRest.x));
  // (nothing more is worked out for what lies further in than from one pixel to the next: all four of its square do. See cutLast)
  if (under > skStep) discard;
  if (under > 0.0) cutAway = true;
} else if (abs(vRest.x) < ${f(SLEEVE_X)} && (vFace.z < -0.5 ? vRest.y > ${f(WAIST_SEAM)} : vRest.y < ${f(WAIST_SEAM)})) {
  // with the top off, the skin of the legs (vFace.z: -1) ends at the seam above the waist and that of the trunk begins there
  cutAway = true;
}`}
if (vFace.z > -0.5 && abs(vRest.x) < 0.14 && vRest.y > uHeadCut.x + uHeadCut.y * (vRest.z - ${f5(HEAD.z0)})) cutAway = true;
skShare = portrait(vRest);
${head ? HEAD_COLOR : BODY_COLOR}`);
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
      // (the guess at the key lamp is its shadow map, asked some fifty times for every pixel)
      shadowed: (shadow) => `skinLamp( UNROLLED_LOOP_INDEX, directLight.direction, uRtW >= 1.0 ? 1.0 : ( ${shadow} ) )`,
      unshadowed: `skinLamp( UNROLLED_LOOP_INDEX, directLight.direction, ${head ? '1.0' : 'skinLit( directLight.direction )'} )`,
      every: head ? undefined : 'skinUnderKnit( directLight.direction )',
    }));
    frag('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + skinShade(head));
    sh.fragmentShader = cutLast(sh.fragmentShader);
    frag('#include <dithering_fragment>', `#include <dithering_fragment>
if (uRtShow > 0) {
  float visibility = uRtShow == 1 ? vRt0.r : uRtShow == 2 ? vRt0.g : uRtShow == 3 ? vRt0.b : uRtShow == 4 ? vRt0.a : vRt1.r;
  gl_FragColor = vec4(displayColor(vec3(visibility)), 1.0);
}`);
    insideEdges(sh);
  };
  m.customProgramCacheKey = () => (head ? 'skin-v91-head' : 'skin-v91');
  return m;
}
