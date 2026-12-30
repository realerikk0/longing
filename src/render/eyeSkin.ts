import { BROW_ENDS, FACE, HEAD, browAt, lidEdges, lidRims, lowerLashRoot } from '../body/headShape';
import { BROW_LIFT, BROW_LIFTS, LID_AXIS, LID_GIVES, fromAbove, lidTurn } from './facePaint';

// The skin about the eyes: the lids that shut, the shades and the line on them, the wet rim of
// the lower one, and the powder under the hairs of the brows. (The eyes themselves and the hairs:
// eyes.ts, faceHair.ts. What vEdge and vFace tell: faceSkin.ts, facePaint.ts.)

const f5 = (v: number) => v.toFixed(5);
const EYE = HEAD.at(FACE.eye), S = HEAD.s;
/**
 * The outer corner of the eye, where what is seen of it between the lids ends: so far outward of the middle of the eyeball and
 * so far up from it, millimetres; and where the edges of the lids come together, a little further out. What is painted about
 * the corner was first laid out for one 14.7 mm out: `o` is such a place for the corner where it is.
 */
const OUT = ((c) => [(c[0] - FACE.eye[0]) * 1000, (c[1] - FACE.eye[1]) * 1000])(lidRims().up[lidRims().up.length - 1]), END = (lidEdges().to - FACE.eye[0]) * 1000;
const o = (was: number, share = 1) => (was + (OUT[0] - 14.7) * share).toFixed(2);

// ---- the lids -------------------------------------------------------------------------
/** vertex side: the upper lids turn down when the eyes shut (aRegion.z: how far) and a little up or down as these look (eyes.ts: lidAt), and go with the head */
export const LID_PARS = /* glsl */ `${BROW_LIFTS}
uniform float uBlink;
uniform mat3 uHeadTurn;
// how high the axis lies that they turn about, so far to the side (facePaint.ts: lidAxis)
float lidAxis(float x) {
  float nose = max(${f5(LID_AXIS.nose.from * S)} - x, 0.0), outer = (x - ${f5(LID_AXIS.outer.at * S)}) / ${f5(LID_AXIS.outer.wide * S)};
  return ${f5(HEAD.y0 + LID_AXIS.y * S)} - ${f5(LID_AXIS.nose.bend / S)} * nose * nose - ${f5(LID_AXIS.outer.deep * S)} * exp(-outer * outer);
}
vec3 lidShut(vec3 q, float a) { float c = cos(a), s = sin(a); return vec3(q.x, c * q.y - s * q.z, s * q.y + c * q.z); }`;
export const LID_NORMAL = /* glsl */ `
// (Raised, the lid goes up over the eye but stays where it is at the inner corner: there its rim runs on into
// that of the lower lid, and would be torn from it. The first lashes stand 21.6 mm from the middle of the face.)
float lidBy = aRegion.z * uBlink * (uBlink < 0.0 ? smoothstep(${f5(0.0180 * S)}, ${f5(0.0212 * S)}, abs(aRest.x)) : 1.0), lidFrom = max(aTissue.z, 0.0), lidFlat = 0.0;
if (lidBy != 0.0) {
  vec3 n = lidShut(aRestN, lidBy);
  // As the lid goes down its fold opens: the dent of it fills (lidFlat: how far that has gone, by how
  // far the edge has turned), and the skin runs on from the lashes to where the turn ends in one round.
  lidFlat = smoothstep(0.08, 0.62, lidBy / pow(max(1.0 - lidFrom / ${f5(LID_GIVES.to * 1000)}, 0.02), ${f5(LID_GIVES.pow)}));
  float lean = mix(0.50, 0.10, clamp(lidFrom / 6.0, 0.0, 1.0));
  n.yz = mix(n.yz, length(n.yz) * normalize(vec2(-lean, 1.0)), lidFlat * smoothstep(0.0, 0.8, lidFrom) * (1.0 - smoothstep(5.5, ${f5(LID_GIVES.to * 1000)}, lidFrom)));
  objectNormal += uHeadTurn * (n - aRestN);
}`;
export const LID_POSITION = /* glsl */ `
if (lidBy != 0.0) {
  vec3 q = vec3(0.0, aRest.yz - vec2(lidAxis(abs(aRest.x)), ${f5(EYE[2])}));
  // (the dent lies 2.7 mm from the edge, nearer to it toward the nose, and is 0.65 mm deep, twice that at the outer end)
  float side = abs(aRest.x) * ${f5(1000 / S)}, dent = (lidFrom - 2.65 + 0.45 * (1.0 - smoothstep(25.0, 30.0, side))) / 0.75;
  transformed += uHeadTurn * (lidShut(q, lidBy) - q + vec3(0.0, 0.0, lidFlat * (0.00065 + 0.00060 * smoothstep(37.0, ${o(47)}, side)) * ${f5(S)} * exp(-dent * dent)));
}
// (the brows go up without the edge of the lid, which goes with the eye: the skin between them follows more and more)
if (uBrows > 0.0) transformed += uHeadTurn * vec3(0.0, browLift(aRest) * smoothstep(${BROW_LIFT.skin.map((v) => v.toFixed(1)).join(', ')}, lidFrom), 0.0);`;

// ---- its colour ------------------------------------------------------------------------
/** `f` over 0..1 as a polynomial through `n` places, for GLSL: in `t` */
export function poly(f: (t: number) => number, n = 6): string {
  const at = Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / n)), d = at.map(f);
  for (let k = 1; k < n; k++) for (let i = n - 1; i >= k; i--) d[i] = (d[i] - d[i - 1]) / (at[i] - at[i - k]);
  return d.reduceRight((s, v, i) => (s ? `(${v.toFixed(4)} + (t - ${at[i].toFixed(5)}) * ${s})` : v.toFixed(4)), '');
}
/** the eyebrow, from one end (0) to the other (1) */
const onBrow = (t: number) => browAt(BROW_ENDS[0] + (BROW_ENDS[1] - BROW_ENDS[0]) * t);

/**
 * `c` is the skin's colour so far, `rp` the place at rest. All of it is put on as a stain that takes
 * so much of each colour from the skin that is there: exp(-depth * what it takes). What the stains
 * take looks nearly without colour, because the page's tone curve makes what is dark more coloured.
 */
export const EYE_COLOR = /* glsl */ `
  // The eyes. Their place across: .x millimetres outward from the middle of the eyeball, .y up from it.
  vec2 e = vec2(abs(rp.x) - ${f5(EYE[0])}, rp.y - ${f5(EYE[1])}) * ${f5(1000 / S)};
  // (as far as anything of this reaches: cut off sooner, the veil about the outer corner ends in a line across the cheek)
  if (vFace.z > 0.0 && e.x > -30.0 && e.x < 36.0 && e.y > -20.0 && e.y < 34.0) {
    // How far up from the edge of the upper lid, and down from that of the lower one (behind the
    // edges, on the rims: negative); how far over the line through the corners of the eye.
    float lidUp = vEdge.z, lidLow = vEdge.w, over = e.y + 5.2 - ${f5((OUT[1] + 5.2) / (OUT[0] + 14.6))} * (e.x + 14.6), above = smoothstep(-0.8, 0.8, over);
    // toward the inner corner; over the outer third of the lid; past the outer corner (millimetres)
    float inward = (1.0 - smoothstep(-13.0, -2.0, e.x)), third = smoothstep(1.0, ${o(12)}, e.x), past = e.x - ${f5(OUT[0])};
    // How far the lids are down, and by how much the edge of the upper one has turned for that here
    // (radians; through ten places: before the outer corner it falls off within 4 mm, and through six it was a
    // tenth of a radian off there). A lid that is down is drawn out, where a real one unrolls from its fold:
    // \`off\` is how far a place is from the lashes now, for what stands by them stays by them.
    float shut = uBlink, t = clamp((e.x + 14.6) / ${f5(END + 14.6)}, 0.0, 1.0), turned = shut * max(${poly((t) => lidTurn(FACE.eye[0] - 0.0146 + (END + 14.6) * 0.001 * t), 10)}, 0.0);
    float off = lidUp + 13.5 * turned * (1.0 - pow(1.0 - clamp(lidUp / ${f5(LID_GIVES.to * 1000)}, 0.0, 1.0), ${f5(LID_GIVES.pow)})), opens = smoothstep(0.08, 0.62, turned);

    // How much she is looked at from above (facePaint.ts); how much of that there is with the lid held up (none any more
    // when it is a third of the way down); and how much the skin here faces who looks.
    float fromUp = ${fromAbove(`dot(normalize(cameraPosition - uHeadOff - vec3(0.0, ${f5(EYE[1])}, ${f5(EYE[2])})), uHeadTurn[1])`)}, held = fromUp * (1.0 - smoothstep(0.0, 0.3, shut)), facing = dot(restN, toHer);

    // A peach shade on the upper lid and over it up to the brow, deepest beside the nose, where it
    // fades out over a centimetre and a half, and again over the outer end of the eye. Where the lid
    // bulges over the iris there is hardly any of it, unless it is down: then it is all of one tone.
    // (From 37 degrees above, the 14 mm over the lid are seen half as high as from before. All of the peach, crowded
    // into that, would be an orange stripe under the brow, and the brown shade beside the nose, further down, a dark
    // one: from above a little over half of each is left.)
    float peach = (1.0 - smoothstep(9.5, 15.0, e.y)) * smoothstep(mix(-2.0, -10.0, opens), mix(6.0, -4.0, opens), e.y) * smoothstep(-28.0, -12.0, e.x) * (1.0 - smoothstep(${o(14)}, ${o(25)}, e.x));
    vec2 bulge = (e - vec2(2.0, 9.0)) / vec2(8.0, 4.5);
    peach *= (1.0 - 0.45 * fromUp) * (0.42 + 0.26 * (1.0 - smoothstep(-10.0, -1.0, e.x)) * smoothstep(2.0, 14.0, e.y) + 0.24 * smoothstep(${o(6, 0.5)}, ${o(13)}, e.x)) * (1.0 - 0.95 * (1.0 - opens) * exp(-dot(bulge, bulge)));

    // The lights. On the round of the lid lies a trace of pale powder, a little more of it on its inner
    // end, and one under the outer half of the brow, where the bone stands out; another, pink, round the
    // inner corner, where the side of the nose would leave the skin in the shade, and a fainter one in
    // the hollow under that. They open the eye: it looks awake. Against them stands a soft brown shade
    // between the beginning of the brow and the side of the nose. (All of it is wide and faint, and has
    // to be gone where the rest of this ends: that is what \`here\` is for.)
    float here = smoothstep(-30.0, -24.0, e.x) * (1.0 - smoothstep(27.0, 36.0, e.x)) * smoothstep(-20.0, -15.0, e.y) * (1.0 - smoothstep(28.0, 34.0, e.y));
    vec2 lit = (e - vec2(1.0, 9.0)) / vec2(18.0, 7.5), near = (e - vec2(-7.5, 6.5)) / vec2(5.0, 3.5), dawn = (e - vec2(-14.5, -1.5)) / vec2(4.5, e.y > -1.5 ? 3.6 : 4.5);
    vec2 bone = (e - vec2(${o(12, 0.5)}, 11.8)) / vec2(9.0, 3.2), hollow = (e - vec2(-13.6, -11.2)) / vec2(7.0, 5.0), root = (e - vec2(-17.0, 10.5)) / vec2(6.0, 5.0);
    c *= 1.0 + here * (((0.18 * exp(-dot(lit, lit)) + 0.12 * exp(-dot(near, near))) * (1.0 - 0.6 * opens) + 0.16 * exp(-dot(bone, bone))) * above * vec3(1.0, 0.98, 0.98) + 0.22 * exp(-dot(dawn, dawn)) * vec3(1.05, 0.98, 1.06)
      + exp(-dot(hollow, hollow)) * vec3(0.03, 0.03, 0.04));
    c *= exp(-0.12 * (1.0 - 0.45 * fromUp) * here * exp(-dot(root, root)) * vec3(0.80, 1.0, 1.30));

    // The line along the lashes: dark brown where they stand, three quarters of a millimetre high over the inner half
    // of the eye, one over its middle and one and a half toward the outer corner; and over it a
    // faint brown shade that has gone out some three and a half up. What else is dark there are the lashes themselves, with lid
    // between them. Toward the inner corner it grows faint and reddish. It lies on the rim of the lid too,
    // down to the eye, but at the outer end the rim is a little lighter: the line stands clear of it there.
    // (At the inner corner the rim of the upper lid runs round and a millimetre along below: there is no line on that.)
    // Who looks at her from above is looked up at, and the lid is drawn up into its fold: 2 mm are left of the 3.5
    // between that and the lashes. There the brown shade keeps to the skin it lies on (lidUp), or it would run up over
    // the fold, and the line would look broad and blurred. Toward the nose, where it nearly leaves off from before, the
    // line is darker from above: there nothing but the bare edge of the lid would be seen. And of the eye that is further
    // off, the outer end of the lid turns away within 3 mm. Cut off by that, the line would end there in a hard upright
    // edge: so it gets up to two and a half times as narrow before (\`ends\`).
    float ends = 1.0 + 1.5 * fromUp * smoothstep(${o(6, 0.5)}, ${o(12)}, e.x) * (1.0 - smoothstep(0.05, 0.50, facing));
    float core = (0.72 + 0.25 * smoothstep(-11.0, -1.0, e.x) + 0.48 * smoothstep(2.0, ${o(12)}, e.x)) * (1.0 - 0.40 * opens), round_ = (1.0 - smoothstep(0.60, 1.00, lidUp)) * (1.0 - smoothstep(-13.5, -11.5, e.x));
    float high = max(mix(off, max(off, lidUp), fromUp), 0.0) * ends / (mix(1.72, 2.55, smoothstep(-10.0, 0.0, e.x)) * (1.0 - 0.55 * opens));
    float line = max((1.0 - smoothstep(core - 0.6 - 0.4 * third, core + 0.8 + 0.4 * third, off * ends)), 0.40 * exp(-pow(high, 2.6))) * smoothstep(-0.8, 0.3, over - 1.4 * round_) * max(third, smoothstep(-0.30, 0.05, lidLow));
    line *= (1.0 - mix(0.80, 0.50, fromUp * smoothstep(-13.0, -9.0, e.x)) * inward) * smoothstep(-15.5, -12.5, e.x) * (1.0 - smoothstep(-0.5, 3.0, past)) * (1.0 - 0.25 * (1.0 - opens) * smoothstep(${o(8.5)}, ${o(13.5)}, e.x) * (1.0 - smoothstep(0.3, 1.5, off)));
    // Past the corner it runs on for some 4 mm, a little downward, fainter as it goes, until nothing is left of it:
    // it goes on as the edge of the lid comes down to the corner, under a millimetre over where the lids meet, and does
    // not rise from there. (It stood 2 mm over the corner, as a line drawn upward from the lid: on the pictures the
    // dark past the corner lies a millimetre and a half lower than that, and reaches further.)
    float down = smoothstep(0.1, 1.0, shut), far = clamp(past / 5.6, 0.0, 1.0), wing = (e.y - mix(${f5(OUT[1] + 0.8)}, ${f5(OUT[1] + 0.3)}, down) + mix(0.25, 0.08, down) * past) / mix(0.85, 1.05, far);
    // (It goes out more slowly downward, or a light speck of skin is left between it and the shade of the lower lid.
    // From above the lashes are seen from their backs and run out over it: it is less than half as dark there, or
    // the two together would be a black hook.)
    wing *= wing < 0.0 ? 0.72 : 1.0;
    line = max(line, mix(0.80, 0.35, fromUp) * exp(-wing * wing) * smoothstep(-2.0, 0.8, past) * (1.0 - far) * sqrt(1.0 - far));

    // The fold of the lid: a soft, thin, brown line that begins over the inner corner and runs along
    // the lid 3.5 mm from its edge, to 5 mm toward the outer end, where it goes out in a brown smoke.
    // Over the iris there is hardly any of it: the shade over the line goes out there, and the two
    // together would be a second band over the lashes. When the lid goes down the
    // fold opens, and only a trace of it is left, which runs level there.
    // (From above the fold is the edge of the skin that hangs over the lid: a line drawn there as well would be a second one.)
    float outward = smoothstep(3.0, ${o(15)}, e.x), up_ = lidUp - 3.45 - 0.35 * (1.0 - smoothstep(-11.0, -6.0, e.x)) - mix(1.65, -0.90, opens) * outward;
    float crease = up_ / ((up_ > 0.0 ? mix(0.70, 1.35, outward) : mix(0.36, 0.70, outward)) * (1.0 - 0.35 * opens)), fold = exp(-crease * crease);
    fold *= smoothstep(-15.5, -9.0, e.x) * (1.0 - smoothstep(${o(8)}, ${o(18.5)}, e.x)) * (0.08 + 0.22 * (1.0 - smoothstep(-10.0, -4.0, e.x)) + 0.30 * smoothstep(3.0, ${o(10)}, e.x)) * (1.0 - 0.40 * opens) * (1.0 - held);
    float smoke = 0.42 * smoothstep(0.5, ${o(11)}, e.x) * (1.0 - smoothstep(${o(13)}, ${o(22)}, e.x)) * (1.0 - smoothstep(-0.6, 2.0, up_)) * smoothstep(0.5, 2.5, lidUp) * (1.0 - 0.75 * opens);

    // The lid itself, from the lashes up to its fold, has a soft warm brown on it all along, a tone darker than the
    // peach over the fold. (When it comes down it is drawn out, and the tone with it: half of it is left.)
    float lidTone = smoothstep(-0.2, 0.8, lidUp) * (1.0 - smoothstep(2.6, 4.4, lidUp)) * smoothstep(-15.0, -9.0, e.x) * (1.0 - smoothstep(${o(11)}, ${o(16)}, e.x)) * (1.0 - 0.5 * opens);

    // Line, wing and smoke end in a faint brown veil about the outer corner that reaches 5 to 6 mm
    // over the skin beside, above and below it: on clear skin they would look cut out.
    vec2 beside = (e - vec2(${o(17.5)}, ${f5(OUT[1] + 1.0)})) / vec2(6.0, 6.5);
    float veil = 0.34 * exp(-dot(beside, beside));

    // (in light the dark ones are nearly without colour; what lies thin on the skin takes the blue and the green from it)
    c *= exp(-above * (peach * vec3(0.03, 0.35, 0.54) + lidTone * vec3(0.14, 0.26, 0.30) + fold * vec3(0.92, 1.00, 0.95) + smoke * vec3(1.03, 0.94, 0.78))
      - veil * vec3(0.84, 1.00, 0.96) - line * mix(vec3(2.50, 2.75, 2.70), vec3(2.15, 2.75, 2.55), inward));
    // From above the skin under the brow hangs over the fold, and ends before the lid: it is a little darker where it
    // turns away there, or it would be cut out in light skin against the dark of the line. And so is the lid from the
    // line up to its fold, and the skin next to that: left light, the lid would stand between the two as a thin bright
    // thread. (A lid that comes down has no fold, and all of it is seen: the same shade would lie on it like a bruise.
    // Toward the inner corner it runs out where the fold does: from there on the lid has no dark line on it, and would
    // stand under the shade as a pale strip. And it begins clear over the line through the corners, or it would lie on
    // the lower lid as well.)
    float hangs = held * smoothstep(0.3, 1.5, over) * smoothstep(-15.5, -9.0, e.x) * (1.0 - smoothstep(${o(10)}, ${o(18)}, e.x));
    if (hangs > 0.0) c *= exp(-hangs * (0.35 * (1.0 - smoothstep(0.02, 0.42, facing)) * smoothstep(1.2, 3.0, lidUp) * (1.0 - smoothstep(9.0, 14.0, lidUp))
      + 0.45 * smoothstep(0.8, 2.0, lidUp) * (1.0 - smoothstep(2.4, 6.0, lidUp))) * vec3(0.85, 1.0, 0.95));
    // (nothing of it shines, and the lid up to its fold is powdered)
    skHair = max(skHair, min(1.6 * line + 0.4 * smoke + 0.6 * (1.0 - smoothstep(3.2, 4.6, lidUp)) * above, 1.0));

    // Under the eye. The rim of the lower lid is a little moist and pink, and as light as the cheek: on the pictures she
    // is made after half a millimetre of it is seen between the eye and the lashes. The rim of this lid is steep, and
    // from before three times as much of it is seen down to its edge: so the lashes stand on it (headShape.ts:
    // lowerLashRoot), and what is said here of the lid under the lashes begins where they stand, \`lashUp\` up the rim
    // from its edge. (All of the rim left moist and light, it lay under the eye as a pale band a millimetre and a
    // half high, with the lashes hanging from its lower border: the eye looked ringed.)
    // Along the lid, from the lashes two millimetres down, lies a soft reddish line that begins under the iris and is
    // deepest under the outer third of the eye, where it takes a quarter of the light. Below the lid is a small
    // fullness, the roll of a young eye, 3 to 4 mm high and rosier than the skin about it, and under that a faint warm
    // shade. Along the inner half the roll has a pale light on it right under the lashes, and the rim ends at the eye
    // in a thin brown line.
    // (Under the iris the roll stands out furthest to the lamps. There the lid is a little darker for two
    // millimetres below its rim: without that it has a hard light edge.)
    // (Where the skin turns away from who stands beside her all of that goes out: edgeOn, faceSkin.ts. The lid
    // ends there before the side of the nose, which has none of it, and the pink would end with it in an upright edge.
    // But the rim and the skin next to it keep theirs: from beside her the rim is seen all along under the eye, and
    // without its pink it would be a pale line. From 2 mm under it on the stain goes out as far as edgeOn says.)
    float lashUp = max(${poly((t) => lowerLashRoot(FACE.eye[0] - 0.0146 + (END + 14.6) * 0.001 * t).up * 1000, 12)}, 0.0), lidRim = lidLow;
    lidLow += lashUp;
    float under = 1.0 - above, to = (1.0 - smoothstep(${o(15)}, ${o(18)}, e.x)), left = 1.0 - edgeOn * smoothstep(0.0, 2.0, lidLow);
    float rim = (1.0 - smoothstep(-0.30, 0.40, lidLow)) * to;
    float shade = (0.40 * (1.0 - smoothstep(0.6, 3.0, lidLow)) + 0.12 * (1.0 - smoothstep(1.0, 7.0, lidLow))) * smoothstep(-0.6, 0.3, lidLow) * third * (1.0 - smoothstep(${o(14.5)}, ${o(19)}, e.x));
    float edge = (1.0 - smoothstep(1.0, 2.6, lidLow)) * smoothstep(-0.4, 0.8, lidLow) * smoothstep(-5.0, 2.0, e.x) * (1.0 - smoothstep(3.0, 9.0, e.x));
    float deep = mix(1.8, 5.0, smoothstep(-13.0, 1.0, e.x)), under_ = (lidLow - deep) / 1.2;
    float glow = exp(-pow2((lidLow - 0.3) / 0.55)) * smoothstep(-14.5, -11.0, e.x) * (1.0 - smoothstep(-6.0, 2.0, e.x));
    float full = smoothstep(-0.2, 1.4, lidLow) * smoothstep(-15.0, -7.0, e.x) * (1.0 - smoothstep(${o(9, 0.5)}, ${o(20)}, e.x)) * (1.0 - 0.85 * glow);
    c *= exp(-under * left * ((0.25 + 0.35 * smoothstep(-8.0, 6.0, e.x)) * rim * vec3(0.12, 0.23, 0.15) + shade * vec3(0.95, 1.45, 1.33) + edge * vec3(0.23, 0.26, 0.15)
      + full * ((1.0 - smoothstep(deep - 2.0, deep + 2.5, lidLow)) * vec3(0.050, 0.125, 0.150) + exp(-under_ * under_) * vec3(0.09, 0.160, 0.215))));
    // And under all of the eye lies the warm tone of the powder that is on the lid: deepest close under the lashes,
    // half of it 6 mm down, gone a good centimetre below them, where the cheek begins. (None of it where the light
    // on the roll is.) The brown line: on the inner half millimetre of the rim, from the inner corner to under the iris.
    float warmth = smoothstep(-0.3, 1.2, lidLow) * (1.0 - smoothstep(0.5, 13.0, lidLow)) * smoothstep(-19.0, -12.0, e.x) * (1.0 - smoothstep(${o(11)}, ${o(20)}, e.x)) * (1.0 - 0.85 * glow);
    float lowLine = (1.0 - smoothstep(-1.15, -0.65, lidRim)) * smoothstep(-15.5, -13.0, e.x) * (1.0 - smoothstep(-4.0, 5.0, e.x));
    // (and under the iris the rim itself is a tone darker: it looks up there, and as light as the lamps make it, it lay under the eye as a pale band)
    float band = (1.0 - smoothstep(-0.2, 0.3, lidRim)) * exp(-pow2((e.x - 0.5) / 5.5));
    c *= exp(-under * (left * warmth * vec3(0.12, 0.20, 0.34) + lowLine * vec3(0.36, 0.60, 0.68) + band * vec3(0.22, 0.34, 0.42))) * (1.0 + 0.08 * under * left * glow * vec3(0.8, 1.0, 1.3));
    // The inner corner itself lies in a soft reddish shade, and round it, and along the inner third of
    // the lower lid, the skin is thin: a little lighter and pinker than the cheek.
    vec2 inner = (e - vec2(-15.2, -5.4)) / vec2(3.2, 2.0), corner = (e - vec2(-13.9, -3.9)) / vec2(1.5, 1.3);
    float thin = max(exp(-dot(inner, inner)), (1.0 - smoothstep(0.8, 4.0, lidLow)) * smoothstep(-2.6, -1.6, lidLow) * smoothstep(-15.0, -12.5, e.x) * (1.0 - smoothstep(-7.0, 1.0, e.x)));
    c *= (1.0 + left * thin * vec3(-0.01, 0.0, 0.06)) * exp(-left * exp(-dot(corner, corner)) * vec3(0.16, 0.32, 0.28));
    skWet = 0.1 * rim * under;
    // (Its edge is sharp, and would catch the lamp as a white line. And the outer half of the lid is
    // powdered, as far down as its fullness goes: the shine of the lamp made the shade there grey.)
    skHair = max(skHair, max(0.45 * (1.0 - smoothstep(0.2, 1.6, lidLow)) * to, 0.80 * (1.0 - smoothstep(4.0, 8.0, lidLow)) * smoothstep(-4.0, 4.0, e.x) * (1.0 - smoothstep(${o(15)}, ${o(20)}, e.x))) * under);
  }

  // The brows: a thin, soft tone of dark powder, a little deeper along its upper half, that begins
  // faintly, with edges twice as soft as further out, and runs out to the tail. It is so thin that the
  // hairs in it are seen, which are drawn one by one (faceHair.ts) and are the darker part of it.
  {
    float t = (abs(rp.x) - ${f5(BROW_ENDS[0] * S)}) / ${f5((BROW_ENDS[1] - BROW_ENDS[0]) * S)}, y = (rp.y - ${f5(HEAD.y0)}) * ${f5(1000 / S)};
    float on = clamp(t, 0.0, 1.0), beyond = abs(t - on) * ${f5((BROW_ENDS[1] - BROW_ENDS[0]) * 1000)};
    if (beyond < 4.0 && abs(y - ${f5(onBrow(0.5).y * 1000)}) < 9.0) {
      t = on;
      float off = y - ${poly((t) => onBrow(t).y * 1000)}, half_ = ${poly((t) => onBrow(t).half * 1000)};
      float soft = 1.0 + 1.1 * (1.0 - smoothstep(0.0, 0.22, t)), brow = (1.0 - smoothstep(half_ - 1.2 * soft, half_ + 1.0 * soft, length(vec2(max(off, 0.0), 0.7 * beyond)))) * smoothstep(-half_ - 1.4 * soft, 1.6 * soft - half_, off) * (0.74 + 0.26 * smoothstep(-0.7 * half_, 0.5 * half_, off));
      brow *= smoothstep(-0.10, 0.30, t) * (1.0 - smoothstep(0.80, 1.04, t)) * vFace.z;
      c *= exp(-mix(0.66, 0.52, smoothstep(0.25, 0.60, t)) * brow * mix(vec3(1.00, 1.07, 1.10), vec3(1.02, 1.07, 1.05), smoothstep(0.0, 0.40, t)));
      skHair = max(skHair, 0.7 * brow);
    }
  }`;
