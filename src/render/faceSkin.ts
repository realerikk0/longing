import { UP } from '../body/figure';
import { NECK_JOIN } from '../body/headModel';
import { FACE, HEAD, lipsMeet } from '../body/headShape';
import { EYE_COLOR, poly } from './eyeSkin';
import { EDGE_ON, UNDER_NOSE, edgeOn } from './facePaint';
import { FACE_LIGHT } from './lamps';
import { DETAIL_TILE, PORE_TILE } from './skinDetail';

// The skin of the head (skinMaterial.ts): its tone and what lies unevenly in it, the pores, the
// red of the lips, the hollows, the scalp under the hair; and the light a portrait is given,
// which goes on down the neck to the chest. (The lids, what is about the eyes and the brows:
// eyeSkin.ts.)
//
// How far each place is from the lines all this goes by is told by the vertices (facePaint.ts):
// vEdge, in millimetres: inside the red of the lips, from the line they meet on, up from the edge
// of the upper lid, down from that of the lower. vFace: over the hairline (millimetres), how
// deep it is in there, whether it is of the front of the face.
//
// The colours and the light are set in CIE Lab, at some fifty places from the forehead to the
// chest.

const f = (v: number) => v.toFixed(4), f5 = (v: number) => v.toFixed(5), mm = (v: number) => (v * 1000).toFixed(3);
const S = HEAD.s;
/** a height over the bottom of the chin or a depth before the ear, in millimetres, as the shader has them in metres at rest */
const m = (v: number) => f5((v / 1000) * S);
const unit = (d: number[]) => { const l = Math.hypot(...d); return d.map((v) => v / l); };
/** how light goes out on skin, by colour, as powers of what is left of it: red goes on the longest, for it comes through from where it is lit. (With still less than 0.86 for the red the far cheek turns orange.) */
const FADES = '0.86, 1.0, 1.03';
/** which side of her lies in the shade of the broad soft light: 1 her left (+x), -1 her right */
const AWAY = FACE_LIGHT[0] < 0 ? 1 : -1, away = AWAY.toFixed(1);
/** the way to a card that stands on that side, a little behind her and under the height of her eyes */
const CARD = unit([0.90 * AWAY, -0.15, -0.40]).map(f).join(', ');
/**
 * The way to a second light that goes along with whoever walks round her, for one who stands at her
 * left (+x): over their shoulder, between them and where she looks. It is broader than that from
 * before and lights whatever faces it at all: `REACH`, as a cosine.
 */
export const ALONG = unit([0.84, 0.15, 0.52]), REACH = 1.0;
/**
 * How that one goes out, by colour, as powers of what is left of it: hair and skin stand all round what it does not
 * reach on the face and throw warm light back there, so the shade turns golden, not grey. Down the neck, and on the
 * under side of the chin, open air and pale clothes throw light back as well: there it is hardly warmer than the light.
 */
const GOLDEN = '0.80, 1.0, 1.07', CALM = '0.84, 0.97, 0.97';

// ---- its light -------------------------------------------------------------------------
/** heights of the figure at rest between which the light of a portrait begins: from a little under the pit of the arm to a little under the collarbones */
export const LIT = [UP.axilla - 0.023, UP.suprasternale - 0.015];
/**
 * For both materials: how much of a place has this light (skShare, set before anything else is
 * asked), what of it gets there, and the tone of the skin in it. (Places are those at rest.)
 */
export const PORTRAIT_PARS = /* glsl */ `
// how far the head is from where it stands at rest (in her shoes she stands higher): what is seen of the face from where goes by this
uniform vec3 uHeadOff;
uniform vec4 uFaceLamp;
uniform vec4 uFaceFill;
uniform vec3 uFaceWay;
uniform vec4 uFaceRoom;
uniform vec4 uFaceGloss;
uniform vec3 uFaceTone;
uniform vec4 uFaceVeil;
uniform vec3 uFaceCard;
uniform vec4 uFaceRound;
float skShare = 0.0;
// how much of the soft light gets past the nose to what lies behind it
float skPast = 1.0;
// how much of the inside of a nostril this place is, how high over the plane of its rim it lies, and how far over that the dark in it is reached, in millimetres
float skInner = 0.0, skSill = 0.0, skInto = 1.4;
float portrait(vec3 r) { return smoothstep(${f(LIT[0])}, ${f(LIT[1])}, r.y); }
// How far round to the side of the shade the picture is taken from: 0 from before her, from behind and
// from above, 1 from right beside her there, -1 from beside her on the side of the light.
float seenFrom() { return normalize(cameraPosition - uHeadOff - vec3(0.0, ${f5(HEAD.y0 + 0.1)}, ${f5(HEAD.z0)})).x * ${away}; }
// How much of the light from before the figure gets past the head to the neck. It comes from one
// side, so on the other the jaw and the chin throw a soft shade on the neck: its edge runs down and
// outward from under the chin, it is gone some 60 mm below, and toward the nape, where that light
// would not come anyway. On the side of the light the jaw and the hair keep it only from the side of
// the neck, from under the ear forward: without that the cheek runs on into the neck. That shade
// begins under the edge of the jaw, not on it, or a dark line would stand round the face, and goes
// out slowly downward, over 50 mm. Seen from before that skin is a narrow strip along the jaw, and
// so would its shade be: there only a third of it is there next to the jaw, and all of it when one
// has walked 30 degrees round to that side. But from there one looks onto the flank of the neck, and
// sees the jaw end by what is behind it: so up to 50 degrees round that shade gives way to a broader
// one, which begins 3 to 5 mm further in, or it would lie on the edge as a band, and which reaches round
// onto the throat. (What the hair keeps of the light over the face: vFace.w.)
float neckShade(vec3 r) {
  float y = r.y - ${f5(HEAD.y0)}, z = r.z - ${f5(HEAD.z0)}, down = 0.8 * y + 0.6 * z, side = r.x * ${away};
  float jaw = max((1.0 - smoothstep(${m(18)}, ${m(40)}, down)), (1.0 - smoothstep(${m(-8)}, ${m(4)}, y))) * smoothstep(${m(-68)}, ${m(-46)}, y) * smoothstep(-0.013, 0.013, 0.5 * (y + 0.005) + side) * smoothstep(${m(-2)}, ${m(18)}, z);
  float turned = seenFrom(), strip = mix(1.0, 0.36, smoothstep(-0.5, 0.0, turned) * smoothstep(${m(-22)}, ${m(14)}, down));
  float edge = 0.52 * strip * (1.0 - smoothstep(${m(25)}, ${m(35)}, down)) * smoothstep(${m(-44)}, ${m(12)}, down) * smoothstep(0.020, 0.036, -side);
  float flank = 0.38 * (1.0 - smoothstep(${m(20)}, ${m(32)}, down)) * smoothstep(${m(-60)}, ${m(12)}, down) * smoothstep(0.0, 0.020, -side);
  return (1.0 - 0.41 * jaw) * (1.0 - mix(flank, edge, smoothstep(-0.8, 0.0, turned)) * smoothstep(${m(-22)}, ${m(4)}, z));
}
// The chest and the clothes throw light back up onto the throat, down to 45 mm under the chin, the
// lip onto the under side of the tip of the nose, the cheek onto the wing beside it, and the neck
// onto the under side of the lobe of the ear: so much more of the room those see. (Without it a dark
// line would stand along the edge of the lobe, and one round the wing.)
float thrownUp(vec3 r) {
  float y = r.y - ${f5(HEAD.y0)};
  return 0.20 * (1.0 - smoothstep(${m(-18)}, ${m(-4)}, y)) * smoothstep(${m(-46)}, ${m(-30)}, y) * smoothstep(0.0, 0.03, r.z)
    + (0.62 * exp(-pow2(r.x / ${m(6.5)}) - pow2((y - ${m(53.8)}) / ${m(2.6)}))
      + 0.45 * exp(-pow2((abs(r.x) - ${m(12.5)}) / ${m(3.5)}) - pow2((y - ${m(60)}) / ${m(4.5)}))) * smoothstep(${m(72)}, ${m(80)}, r.z - ${f5(HEAD.z0)})
    + 0.5 * exp(-pow2((abs(r.x) - ${m(60.5)}) / ${m(5)}) - pow2((y - ${m(63.5)}) / ${m(4)}) - pow2((r.z - ${f5(HEAD.z0)} + ${m(3)}) / ${m(9)}));
}
// The tone of the skin over that of the body: down the neck to the chest, which sees less of the sun than the face, it grows paler, rosier and less yellow, from 17 mm under the chin to 52.
// Under the jaw the skin is yellower than the face, on the side of the light too, where no shade warms it: or it would be pink there and orange across from it.
vec3 portraitTone(vec3 r) {
  float y = r.y - ${f5(HEAD.y0)}, z = r.z - ${f5(HEAD.z0)};
  float neck = (1.0 - smoothstep(${m(8)}, ${m(24)}, 0.8 * y + 0.6 * z)) * smoothstep(${m(-24)}, ${m(2)}, y) * smoothstep(0.008, 0.028, r.x * ${(-AWAY).toFixed(1)});
  return mix(vec3(1.0), uFaceTone * mix(vec3(1.0), vec3(1.07, 1.12, 1.26), (1.0 - smoothstep(${m(-52)}, ${m(-17)}, y))) * mix(vec3(1.0), vec3(1.01, 0.965, 0.90), neck), skShare);
}
// What is hidden of the room from a hollow of skin is hidden by skin, which throws light on: a
// hollow is redder than it is dark (the fit of Jimenez et al., "Practical Realtime Strategies for
// Accurate Indirect Occlusion", 2016). open: the share of the room that is seen.
vec3 skinHollow(float open, vec3 albedo) {
  vec3 a = 2.0404 * albedo - 0.3324, b = -4.7951 * albedo + 0.6417, c = 2.7552 * albedo + 0.6903;
  return max(vec3(open), ((open * a + b) * open + c) * open);
}
// How much of lamp i a place has, of which it sees so much (the lamps in the order three.js takes
// them: the key, the fill card, the rim, the left rim). Hair lets some light through, and what
// comes round it and out of the skin beside is red. (What is told by the vertices can come to a
// little less than nothing at the rim of a triangle: no power of that is a number.)
vec3 portraitLamp(int i, float seen) {
  if (skShare == 0.0) return vec3(seen);
  return mix(vec3(seen), uFaceLamp[i] * pow(vec3(mix(uFaceGloss.z, 1.0, clamp(seen, 0.0, 1.0))), vec3(0.70, 1.0, 1.08)), skShare);
}
`;

/** what the light of the room and the soft light from the front come to; before it: `sky`, how much of the room is seen */
export const PORTRAIT_SHADE = /* glsl */ `
  vec3 room = vec3(sky);
  if (skShare > 0.0) {
    vec3 free = skinHollow(mix(uFaceGloss.w + thrownUp(vRest), 1.0, clamp(sky, 0.0, 1.0)), material.diffuseColor);
    // (the shade of the jaw is warmer than the end of the light: what gets there has come by way of skin)
    float past = neckShade(vRest);
    vec3 open = free * pow(vec3(past), vec3(0.84, 1.0, 1.07));
    // (what of the light gets through the hair: of the soft light, and of all other)
    // (The hair that hangs beside the neck stands close to it at its edge alone: from some 30 mm under the
    // chin down to the collar the light finds its way past it, and its shade is a soft edge at the side.)
    float held = clamp(vFace.w, 0.0, 1.0), height = vRest.y - ${f5(HEAD.y0)}, lost = 1.0 - held;
    float throat = (1.0 - smoothstep(${m(-52)}, ${m(-24)}, height)) * smoothstep(${m(-130)}, ${m(-95)}, height);
    float veil = mix(pow(held, uFaceVeil.z), 1.0 - lost * lost * lost, throat), hung = mix(1.0, veil, uFaceVeil.y);
    // (Over the temple the bangs lie on the skin: under them, and next to their edge, hardly any light gets to it, of whatever lamp.)
    float roof = smoothstep(${m(92)}, ${m(112)}, height) * (1.0 - smoothstep(0.02, 0.26, held));
    hung *= 1.0 - 0.45 * roof;
    room = mix(room, open * uFaceRoom.rgb * hung, skShare);
    reflectedLight.directDiffuse *= mix(1.0, hung, skShare);
    // A broad source before the face, a little over it: its light reaches some way round the cheeks,
    // turns red where it fades, goes out without an edge, and lies on the skin as wide, soft lights.
    // (Into a nostril and the corners of the mouth little of it finds its way.)
    vec3 at = inverseTransformDirection(skDN, viewMatrix);
    float faces = (dot(at, uFaceWay) + uFaceFill.w) / (1.0 + uFaceFill.w);
    vec3 r = vRest - vec3(0.0, ${f5(HEAD.y0)}, ${f5(HEAD.z0)});
    float turned = seenFrom(), aside = abs(turned), down = 0.8 * r.y + 0.6 * r.z, over = smoothstep(${m(18)}, ${m(36)}, down);
    float goes = aside * aside * (1.0 + uFaceRound.w) / (aside + uFaceRound.w), hole = 1.0 - 0.45 * smoothstep(0.25, 0.85, skHole);
    float front = 0.5 * (faces + sqrt(faces * faces + 0.02)) * hole * skPast;
    // Past where it ends a card throws a little light back, warm from skin and hair: the shade
    // levels out there instead of sinking, is of one tone, and has form from its own side. (It stands
    // so that it lights the lower side of the jaw as well: the shade the chin throws is not its.)
    // (Skin that looks straight at so broad a source has it all before it, even in a hollow that
    // hides much of the room: it is dimmed by what stands in the way, skPast and neckShade, and not by that.)
    vec3 soft = pow(vec3(front * mix(1.0, veil, uFaceVeil.x)), vec3(${FADES})) * uFaceFill.rgb * mix(open, vec3(past), smoothstep(0.55, 1.0, dot(at, uFaceWay)))
      + max(dot(at, vec3(${CARD})), 0.0) * hung * uFaceCard * free;
    // Whoever walks round her takes a light along, on either side: what is before them is lit from about where
    // they stand, and the shade models the face from before alone. It does not come on top of the light from
    // before but stands in for it, more and more up to a quarter turn: so every place goes steadily from what it
    // has in the one to what it has in the other, and none flares up between or goes out.
    if (goes > 0.0) {
      float lit = (dot(at, vec3(sign(turned) * ${f(AWAY * ALONG[0])}, ${f(ALONG[1])}, ${f(ALONG[2])})) + ${f(REACH)}) / ${f(1 + REACH)};
      float round_ = 0.5 * (lit + sqrt(lit * lit + 0.02)) * hole;
      // (Its shade lies under the jaw, on the neck, and not on the edge: deepest right behind it, gone some 70 mm
      // further down. Toward the chin it begins within 6 mm, so that the jaw is seen to end there; toward the ear, where the bone lies deep, within 14.)
      round_ *= 1.0 - 0.62 * (1.0 - smoothstep(mix(${m(22)}, ${m(30)}, smoothstep(${m(16)}, ${m(38)}, r.z)), ${m(36)}, down)) * smoothstep(${m(-58)}, ${m(12)}, down);
      // (The hair that hangs behind the jaw keeps some of it from what lies next to it, under the ear and down the neck;
      // and it comes from above, so the lower face has a little less of it than the cheek, and the jaw is seen to turn under.)
      round_ *= (1.0 - 0.28 * (1.0 - smoothstep(${m(4)}, ${m(34)}, r.z)) * (1.0 - smoothstep(${m(16)}, ${m(52)}, r.y))) * (1.0 - 0.11 * over * (1.0 - smoothstep(${m(8)}, ${m(44)}, r.y)));
      // (into a nostril none of it finds its way: the wing stands before it, and what is seen under its rim is the inner wall)
      round_ *= 1.0 - 0.94 * smoothstep(0.20, 0.55, skHole) * step(abs(r.x), ${m(16)});
      // (from the middle of the cheek back to the ear, and down to the edge of the jaw, the hair behind it and the neck under it warm it more and more)
      float back = (1.0 - smoothstep(${m(40)}, ${m(80)}, r.z + 0.5 * r.y)) * smoothstep(${m(-4)}, ${m(20)}, r.y);
      vec3 fades = mix(vec3(${CALM}), vec3(${GOLDEN}), smoothstep(${m(-8)}, ${m(26)}, down) * smoothstep(-1.0, -0.6, at.y));
      // (A third of what the hair keeps off is kept off here: beside the face it hangs close, and the light finds its way behind it. But the
      // nape, seen between what falls before the shoulder and what falls behind it, lies deep under both.)
      float hides = 0.35 + 0.65 * (1.0 - smoothstep(${m(-30)}, 0.0, r.z)) * (1.0 - smoothstep(${m(-40)}, 0.0, r.y));
      soft = mix(soft, pow(round_ * free, fades) * mix(1.0, veil, max(hides, 0.7 * roof)) * uFaceRound.rgb * mix(vec3(1.0), vec3(1.0, 0.957, 0.925), back), goes);
    }
    reflectedLight.directDiffuse += skShare * soft * material.diffuseColor;
    vec3 l = normalize((viewMatrix * vec4(uFaceWay, 0.0)).xyz);
    PhysicalMaterial broad = material;
    // (the lips have a gloss on them, but for the rim of the upper one, which is matt; and in the pit of the throat and on the collarbones it would lie as a stain.
    // That gloss is as much wider as the pixel is blind to the cushions of the red: it was not, and where they are too small to
    // be seen the light lay on a lip that has them as on one that is smooth, in one small hard mark.)
    broad.roughness = mix(mix(uFaceGloss.y, 0.60, skRim), min(1.0, sqrt(sqrt(${f(0.36 ** 4)} + skLost))), skLip);
    float gloss = uFaceGloss.x * mix(mix(1.0, 0.40, skRim), 1.10, skLip) * mix(0.35, 1.0, smoothstep(${m(-65)}, ${m(-25)}, vRest.y - ${f5(HEAD.y0)})) * veil * open.g * open.g * skCavity * (1.0 - max(skHole, skHair)) * (1.0 - 0.6 * goes * over);
    reflectedLight.directSpecular += skShare * gloss * max(dot(normal, l), 0.0) * PI * uFaceFill.rgb * BRDF_GGX(l, geometryViewDir, normal, broad);
    // (What is seen inside a nostril has its light through its rim and its walls alone, whichever way the
    // lamps stand: right at the rim the wall is a brown as light as the skin beside it in the shade, and from
    // there up it sinks evenly into the dark. So its lower edge is soft: one dark all over would look like a hole cut
    // into the face, and from some steps off like a black dot. But lit deep into it, it looks as if it were filled.)
    reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, vec3(0.050, 0.0165, 0.0120) * exp((1.0 - smoothstep(-0.4, skInto, skSill)) * vec3(1.20, 1.38, 1.36)), skInner);
    reflectedLight.directSpecular *= 1.0 - skInner;
    room *= 1.0 - skInner;
  }
`;

// ---- its colour ------------------------------------------------------------------------
/** the mean square slope of the tile of the body seen from afar: the head's skin is as dull where it goes over into the neck */
const BODY_LOST = 0.055;
/** the plane the rim of a nostril lies in: how high over the chin it is at one place beside the middle of the face and before the ear, millimetres, and how much it rises for each outward and forward */
export const NOSTRIL_RIM = { y: 54.5, x: 5.5, z: 90, outward: 0.42, forward: 0.19 };
/** the crease behind the wing of the nose is a ring round the middle of the wing, so high over the chin and so far before the ear; and how far it is from it, on the side of the light and on that of the shade: millimetres */
export const WING = { y: 60.5, z: 90.0, lit: 6.3, dim: 7.0 };
/**
 * The edge of the opening of the ear as it is seen from beside her: that of the flap before it and that of
 * the rim under it, two straight lines with a round corner between them. Of each line the way it looks,
 * into the opening, and a point it runs through: how far before the ear and how high over the chin,
 * millimetres. (The points of the mesh are 1.5 to 2 mm apart there: were the dark of the bowl told by them
 * alone, one would see its every corner.)
 */
export const EAR_OPENING = { flap: { looks: [-0.937, -0.350], at: [3.7, 78.5] }, under: { looks: [0.279, 0.960], at: [1.07, 76.3] }, round: 3.6 };
const past = (l: { looks: number[]; at: number[] }, h = 'h') => `dot(${h} - vec2(${l.at.map(f)}), vec2(${l.looks.map(f)}))`, ROUND = f(EAR_OPENING.round);
export const HEAD_PARS = /* glsl */ `
uniform sampler2D uPores;
uniform mat3 uHeadTurn;
// how far inside the opening of the ear a place lies as it is seen from beside her, millimetres (h: how far before the ear, and how high over the chin)
float inOpening(vec2 h) {
  return ${ROUND} - length(max(${ROUND} - vec2(${past(EAR_OPENING.flap)}, ${past(EAR_OPENING.under)}), 0.0));
}
// How much of a place a row of short hairs covers. They stand side by side along the first of these
// ways, so many millimetres apart; each begins at a place of its own along the second, thin, and
// runs on from there. (Narrower than a pixel, px millimetres, a hair is drawn as wide as one and as much fainter.)
float rootRow(float way, float over, float apart, float seed, float px) {
  float cell = way / apart, id = floor(cell), pick = hash31(vec3(id, seed, 1.5));
  float at = 0.25 + 0.5 * hash31(vec3(id, seed, 2.5)) + 0.12 * sin(over * 0.35 + 6.0 * pick);
  float fine = 0.045 / apart, wide = max(fine, 0.5 * px / apart), tip = mix(-6.5, 3.5, pick);
  return fine / wide * (1.0 - smoothstep(0.5 * wide, 1.5 * wide, abs(cell - id - at))) * smoothstep(tip, tip + 4.5, over);
}
// A field of small round cushions, one to each square of a grid: how high a place stands on it (0 to 1), and how it slopes there both ways
vec3 cushions(vec2 p) {
  vec2 i = floor(p), t = fract(p), u = t * t * (3.0 - 2.0 * t);
  float a = hash31(vec3(i, 7.5)), b = hash31(vec3(i + vec2(1.0, 0.0), 7.5)), c = hash31(vec3(i + vec2(0.0, 1.0), 7.5)), d = hash31(vec3(i + vec2(1.0, 1.0), 7.5));
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, 6.0 * t * (1.0 - t) * (vec2(b - a, c - a) + k * u.yx));
}`;
export const HEAD_COLOR = /* glsl */ `
{
  vec3 rp = vRest;
  // the place in the frame of the head, millimetres: outward on either side, up from the chin, forward from the ear
  float across = rp.x * ${f(1000 / S)};
  vec3 hp = vec3(abs(across), (rp.y - ${f5(HEAD.y0)}) * ${f(1000 / S)}, (rp.z - ${f5(HEAD.z0)}) * ${f(1000 / S)});
  // (at its lower end, under the chin, the skin is that of the neck, which the body's material draws)
  float onFace = smoothstep(${mm(NECK_JOIN[1])}, ${mm(NECK_JOIN[1] + 0.036)}, 0.8 * hp.y + 0.6 * hp.z), inFront = clamp(vFace.z, 0.0, 1.0);

  // The way to who looks at her, in the frame of the head, and how far round to this side of it that is (1: right beside
  // her). From there the front of the cheek, some 15 mm between the lower lid and the side of the nose, is seen from its
  // edge, 3 mm wide: what stains it would be crowded into a streaky line from the eye down to the wing of the nose, and
  // goes out there the further a place is turned away from them (facePaint.ts: edgeOn).
  vec3 toHer = normalize(cameraPosition - uHeadOff - vec3(0.0, ${f5(HEAD.y0 + 0.06)}, ${f5(HEAD.z0)})) * uHeadTurn, restN = normalize(vRestN);
  float walked = sign(rp.x) * toHer.x, faces = 1.0, edgeOn = 0.0;
  if (walked > ${f(EDGE_ON.round[0])} && hp.x < 56.0 && hp.y > 50.0 && hp.y < 106.0) {
    faces = dot(restN.xz, toHer.xz) / max(length(restN.xz) * length(toHer.xz), 1e-4);
    edgeOn = inFront * ${edgeOn('walked', 'faces')} * (1.0 - smoothstep(44.0, 56.0, hp.x)) * smoothstep(50.0, 60.0, hp.y) * (1.0 - smoothstep(100.0, 106.0, hp.y));
  }

  // the pores, and what colours the skin in the small, projected along the three axes of the rest pose
  vec3 tw = pow(abs(restN), vec3(4.0));
  tw /= tw.x + tw.y + tw.z;
  vec3 q = rp * ${f(1 / PORE_TILE)}, q2 = rp * ${f(1 / DETAIL_TILE)};
  vec4 ax = texture2D(uPores, q.zy), ay = texture2D(uPores, q.xz), az = texture2D(uPores, q.xy);
  vec4 pg = tw.x * texture2D(uPigment, q2.zy) + tw.y * texture2D(uPigment, q2.xz) + tw.z * texture2D(uPigment, q2.xy);
  // They are widest on the nose and beside it, plain on the middle of the forehead and the chin, and hardly there toward the edge of the face.
  float middle = exp(-pow2(hp.x / 34.0)), nose = exp(-pow2(hp.x / 17.0) - pow2((hp.y - 66.0) / 17.0)) * inFront;
  skDeep = onFace * (0.64 + 0.72 * middle + 0.88 * nose);
  skGrad = tw.x * vec3(0.0, ax.y, ax.x) + tw.y * vec3(ay.x, 0.0, ay.y) + tw.z * vec3(az.x, az.y, 0.0);
  skLost = dot(tw, vec3(lostSlope(ax), lostSlope(ay), lostSlope(az)));
  float relief = tw.x * ax.w + tw.y * ay.w + tw.z * az.w;
  skCavity = clamp(1.0 + 1.6 * relief * skDeep, 0.35, 1.15);

  float mott = fbm3(rp * 46.0), blot = vLow.x;
  float grain = pg.g - 0.5, oil = pg.a - 0.5, speck = mix(pg.b - 0.5, oil, onFace);
  vec3 c = diffuseColor.rgb * portraitTone(rp);
  // where the face is flushed, where it is pale, and where it is a little sallow (upperSkin.ts)
  c *= mix(vec3(1.0), vec3(1.0, 0.70, 0.74), clamp(vRegion.x * (0.75 + 0.5 * blot + 0.12 * speck), 0.0, 1.0) * (1.0 - 0.6 * edgeOn));
  c *= mix(vec3(1.0), vec3(1.0, 1.02, 1.16), max(vRegion.y, 0.0));
  c *= mix(vec3(1.0), vec3(0.92, 0.885, 0.79), max(-vRegion.y, 0.0));
  // Blood and melanin, neither lying quite evenly: as in the skin of the body, but finer, and over
  // a centimetre too. It is about as uneven as skin is over 1 to 12 mm. (On the side of the face, from 36 to
  // 50 mm off its middle, the red lies nearly evenly: a broad cheek seen in one light shows every blotch, and
  // there they looked like a rash. How yellow it is still strays as elsewhere.)
  float even = (1.0 - 0.85 * onFace * smoothstep(36.0, 50.0, hp.x)) * (1.0 - edgeOn);
  float blood = 0.14 * smoothstep(0.4, 0.75, blot) + even * mix(0.22, 0.42, onFace) * (mott - 0.5) + mix(0.13, 0.19, onFace) * speck + 0.16 * onFace * vWob.y * even;
  // (It also differs a little in how yellow it is, at the same lightness: more than a trace of that looks like old bruises.)
  float mel = (0.3 * (vLow.y - 0.5) + mix(0.14, 0.22, onFace) * grain + onFace * (0.17 * vWob.x + 0.13 * vWob.z)) * (1.0 - edgeOn), yellow = onFace * (vWob.x + vWob.z) * (1.0 - edgeOn);
  c *= exp(-uChroma * (vec3(0.04, 0.6, 0.5) * blood + vec3(0.3, 0.5, 0.8) * mel + vec3(0.0, 0.0, 0.05) * yellow));
  // a pore holds less light and shows more of the blood round it
  c *= 1.0 + clamp(relief * skDeep, -0.8, 0.0) * vec3(0.14, 0.24, 0.26) * uCavity;
  // Freckles, few and faint, over the tops of the cheeks and, fewer, the nose: one to every other cell
  // of 3.6 mm, of its own size and strength, and wholly inside its cell. (The cells stand askew, or
  // the freckles would be seen to lie in rows.)
  float strewn = exp(-pow2((hp.y - 77.0) / 11.0) - pow2(hp.x / 44.0)) * mix(0.45, 1.0, smoothstep(6.0, 20.0, hp.x)) * inFront;
  if (strewn > 0.03) {
    vec2 g = mat2(0.83, 0.56, -0.56, 0.83) * vec2(across - 0.6 * sign(across) * hp.z, hp.y) / 3.6, id = floor(g);
    float pick = hash31(vec3(id, 5.0)), size = mix(0.11, 0.24, hash31(vec3(id, 8.0)));
    float spot = 1.0 - smoothstep(0.0, size, length(id + size + (1.0 - 2.0 * size) * vec2(hash31(vec3(id, 1.0)), hash31(vec3(id, 2.0))) - g));
    c *= 1.0 - strewn * spot * smoothstep(0.45, 1.0, pick) * vec3(0.08, 0.14, 0.19);
  }

  // Mouth, chin and the lower cheeks are lighter than the rest of the face: chest and
  // top throw light up there. The top of the forehead lies in the shade of the hair that rises from it.
  c *= mix(vec3(1.0), vec3(1.06, 1.055, 1.055), inFront * (1.0 - smoothstep(36.0, 62.0, hp.y))) * mix(1.0, 0.80, uFaceVeil.w * inFront * smoothstep(130.0, 168.0, hp.y));
  // The flank of the nose and the cheek at its foot throw light at each other, so that the hollow
  // between them is as light as they are.
  c *= 1.0 + 0.07 * inFront * exp(-pow2((hp.x - 12.5) / 5.0) - pow2((hp.y - 75.0) / 9.0));
  // The nose stands between the soft light and what lies behind it: the hollow by the root of the
  // nose, and its flank down to the wing. That soft shade is what gives a nose its form from before.
  float lee = across * ${away};
  skPast = 1.0 - inFront * (0.26 * exp(-pow2((lee - 10.5) / 6.0) - pow2((hp.y - 110.0) / 9.0)) + 0.10 * exp(-pow2((lee - 13.5) / 4.5) - pow2((hp.y - 80.0) / 11.0)));
  // The ridge of the nose is the lightest place of the face and the coolest, all along its middle, and its
  // flanks are a tone darker and warmer than the cheeks: that is how the pictures she is made after show a nose from
  // before, in a light that comes from there. Here the lamp stands to one side, and by itself it makes the flank
  // that looks at it the lightest, and its wing pale: so the middle of the ridge gets light, that flank and that
  // wing a warm shade, and the flank in the shade a little light back. The cheek on the side of the light is a
  // little less light; beside the mouth, where that light falls straight on it, the skin is as warm as round
  // about, or it would stand there as a pale patch. (On the other side the thin skin under the eye would be
  // darker and redder than the shade it lies in: it gets a little back.)
  c *= 1.0 + inFront * (exp(-pow2((lee + 1.0) / 3.0) - pow2((hp.y - 84.0) / 17.0)) * vec3(0.16, 0.26, 0.34)
    - exp(-pow2((lee + 9.5) / 3.5) - pow2((hp.y - 78.0) / 16.0)) * vec3(0.10, 0.20, 0.30)
    - exp(-pow2((lee + 13.0) / 4.0) - pow2((hp.y - 59.5) / 4.5)) * vec3(0.04, 0.20, 0.30)
    + exp(-pow2((lee - 9.0) / 4.0) - pow2((hp.y - 80.0) / 16.0)) * vec3(0.16, 0.20, 0.22)
    - 0.085 * exp(-pow2((lee + 28.0) / 10.0) - pow2((hp.y - 66.0) / 24.0))
    - exp(-pow2((lee + 35.0) / 12.0) - pow2((hp.y - 45.0) / 11.0)) * vec3(0.005, 0.028, 0.085)
    + exp(-pow2((lee - 32.0) / 9.0) - pow2((hp.y - 89.0) / 4.5)) * vec3(0.035, 0.075, 0.080));
  // Two places of the nose are lit by the skin they look at alone: the foot of the bridge between the
  // nostrils by the lip, or one dark bar would run from nostril to nostril; and the wing on the side
  // of the shade by the cheek beside it.
  c *= 1.0 + inFront * (0.42 * exp(-pow2(hp.x / 4.6) - pow2((hp.y - 53.6) / 2.2)) + 0.32 * exp(-pow2((lee - 11.4) / 2.6) - pow2((hp.y - 59.6) / 3.2)));
  // The wing of the nose is a round ball that ends in a crease. Seen from before, the crease lies behind
  // it, and what little of it shows is the shade the rays find there. Who walks round to its side looks
  // straight at it, in a light that comes along with them and throws no shade: so there it is told by how
  // far round her head they are. It runs 7 mm from the middle of the wing, from the back end of the nostril
  // up and over it: warm, deepest in the crease itself, and gone some 4 mm further on, on the cheek. (On the
  // side of the shade that light would stand as a pale strip beside it, for another 6 mm: less of it there.
  // On the side of the light the wall of the crease looks at the lamp, and would stand there as a pale line
  // 6.6 mm from the middle: it runs a little closer there and is deepest on that line.)
  float told = smoothstep(0.30, 0.80, walked) * inFront;
  if (told > 0.0 && hp.x < 50.0) {
    float dim = step(0.0, lee), ring = length(hp.zy - vec2(${f(WING.z)}, ${f(WING.y)})) - mix(${f(WING.lit)}, ${f(WING.dim)}, dim), out_ = hp.x - 16.0 + 0.85 * max(hp.z - 83.2, 0.0), off = length(vec2(ring, out_));
    float crease = smoothstep(-2.8, 0.0, ring) * (1.0 - smoothstep(0.0, mix(3.0, 4.4, dim), length(vec2(max(ring, 0.0), out_)))), beyond = smoothstep(0.0, 3.0, off) * (1.0 - smoothstep(5.0, 11.0, off)) * (1.0 - smoothstep(81.0, 84.0, hp.z));
    c *= exp(-told * ((mix(0.60, 0.75, dim) * crease + 0.60 * (1.0 - dim) * exp(-pow2((ring - 0.35) / 0.80))) * (1.0 - smoothstep(85.0, 91.0, hp.z)) * smoothstep(51.0, 56.0, hp.y) + 0.34 * dim * beyond * smoothstep(48.0, 56.0, hp.y)) * vec3(0.30, 0.46, 0.50));
    // The strip of the cheek that looks straight forward has the least of the light that comes along with them,
    // next to the foot of the nose, which has the most: it would stand there as a thin dark upright line. So the less
    // the skin under the eye faces them, the more it gets, up to a fifth: down to the wing of the nose on the
    // side of the light, and on the other, where that strip is less dark, over the upper half of the way.
    float under = smoothstep(0.80, 0.98, walked) * smoothstep(mix(58.0, 66.0, dim), mix(72.0, 80.0, dim), hp.y) * (1.0 - smoothstep(90.0, 95.0, hp.y)) * (1.0 - smoothstep(34.0, 48.0, hp.x));
    c *= 1.0 + under * exp(-pow2(faces / 0.42)) * vec3(0.16, 0.20, 0.19);
  }
  // (The bridge is powdered: a light all along it looks ruled; so is its foot beside the cheek,
  // where one would stand, seen from the side, like the track of a tear)
  skCavity *= 1.0 - inFront * max(0.75 * exp(-pow2(hp.x / 7.0)) * smoothstep(74.0, 84.0, hp.y) * (1.0 - smoothstep(110.0, 120.0, hp.y)),
    0.85 * exp(-pow2((hp.x - 16.5) / 5.0) - pow2((hp.y - 87.0) / 11.0)));

  // The scalp: dark with the roots of the hair. Along its edge they stand ever further apart over
  // some 9 mm, and the last are single short hairs that lie the way the hair grows there, away from
  // the middle of the face. (Along the parting the hair closes over it.)
  float over = vFace.x, px = ${f(1000 / S)} * length(fwidth(rp));
  if (over > -8.0) {
    vec2 o = vec2(across, hp.y - 117.0);
    float ragged = over + 2.0 * (vnoise(vec3(o * 0.12, 7.0)) - 0.5), front = exp(-pow2(hp.x / 13.0)) * smoothstep(155.0, 168.0, hp.y), bare = 0.0;
    if (ragged < 11.0) {
      float way = atan(o.x, o.y) * 60.0 + 2.2 * (vnoise(vec3(o * 0.10, 3.0)) - 0.5), grown = smoothstep(-1.0, 11.0, ragged);
      bare = (1.0 - grown * grown) * (1.0 - rootRow(way + 0.22 * over, ragged, 0.47, 1.0, px)) * (1.0 - rootRow(way - 0.30 * over, ragged, 0.61, 2.0, px)) * (1.0 - rootRow(way, ragged - 2.5, 0.29, 4.0, px));
    }
    // (at the front end of the parting they stand close from the first on: between them and the hair that rises to both sides the skin would be seen in specks)
    bare *= 1.0 - 0.75 * front * smoothstep(-0.5, 3.5, ragged);
    float roots = 1.0 - bare;
    // (the scalp has no blush and no sun: it is greyer than the face)
    c *= mix(vec3(1.0), vec3(0.74, 0.74, 0.76), smoothstep(-2.0, 8.0, ragged) * (1.0 - roots));
    c = mix(c, vec3(0.0105, 0.0125, 0.0140), 0.94 * roots);
    skHair = roots;
  }

  // Little light gets into the nostrils and the mouth, and what does is red; so it is with the bowl of
  // the ear. What is seen of a nostril from before the face is a soft dark slit, 5 mm long and
  // 1.5 mm high to where it is half as dark, its outer end the higher.
  bool ear = hp.x > 50.0;
  float deep = clamp(vFace.y, 0.0, 1.0), core = 0.0, bowl = 0.0;
  if (ear) {
    // (The bowl is dark from the edge of its opening in, and the skin round that is in its shade for a
    // millimetre, so that flap and rim turn away roundly. What lies hidden behind the flap, and where the
    // bowl runs out toward the back and up under the hair, is as dark as its form has it.)
    float inside = inOpening(hp.zy), here = smoothstep(74.0, 76.0, hp.y) * (1.0 - smoothstep(86.0, 90.0, hp.y)) * smoothstep(-9.0, -5.0, hp.z);
    deep = mix(deep, max(smoothstep(-1.1, 0.7, inside), deep * (1.0 - smoothstep(-1.0, 0.5, inside)) * (1.0 - smoothstep(66.0, 67.5, hp.x))), here);
    // (Darkest it is right behind the flap, where it goes on into the head; from there back it is a shallow cup, and light again after 7 mm.)
    bowl = here * smoothstep(-0.5, 1.0, inside);
    core = here * smoothstep(0.5, 2.5, inside) * (1.0 - smoothstep(1.5, 7.0, ${past(EAR_OPENING.flap, 'hp.zy')}));
  }
  vec2 slit = vec2(hp.x - 7.9, hp.y - 56.45 - 0.33 * (hp.x - 7.9)) / vec2(3.4, 1.0);
  skHole = max(deep, exp(-dot(slit, slit)) * smoothstep(82.0, 86.0, hp.z) * (1.0 - smoothstep(96.5, 99.0, hp.z)));
  // (The bowl takes nearly the same from all three: the toning of the picture takes its least colour away
  // from whatever is dark, so that skin gets redder there by itself, and a red bowl would come out orange.)
  c *= mix(vec3(1.0), ear ? mix(vec3(0.26, 0.170, 0.180), mix(vec3(0.43, 0.415, 0.48), vec3(0.17, 0.155, 0.19), core), bowl) : vec3(0.64, 0.41, 0.385) * (1.0 - 0.25 * deep), skHole);
  // (Of the inside of a nostril one sees the first few millimetres of its walls, and no light falls on them, unless one
  // stands far below her face. From before her the dark begins right over the rim; from below one looks further in, and it comes later.)
  float level = dot(normalize(cameraPosition - uHeadOff - vec3(0.0, ${f5(HEAD.y0 + 0.055)}, ${f5(HEAD.z0 + 0.09)})), uHeadTurn[1]);
  skInto = mix(4.6, 1.4, smoothstep(-0.36, -0.08, level));
  skInner = ear ? 0.0 : smoothstep(0.08, 0.80, deep) * smoothstep(51.5, 53.5, hp.y) * (1.0 - smoothstep(66.0, 70.0, hp.y)) * smoothstep(-0.62, -0.40, level);
  c *= 1.0 - 0.7 * skInner;
  // (Round its rim the skin turns in, and lies in the shade of the hole for a millimetre: without that the
  // dark would end as if it were cut out. What the paint has of the shade under the nose, which reaches up
  // to there, is taken off first.)
  skSill = hp.y - ${f(NOSTRIL_RIM.y)} - ${f(NOSTRIL_RIM.outward)} * (hp.x - ${f(NOSTRIL_RIM.x)}) - ${f(NOSTRIL_RIM.forward)} * max(hp.z - ${f(NOSTRIL_RIM.z)}, 0.0);
  float brim = ear || abs(hp.y - 56.0) > 8.0 ? 0.0 : deep - ${f(UNDER_NOSE.much)} * inFront * exp(-pow2(hp.x / ${mm(UNDER_NOSE.wide)}) - pow2((hp.y - ${mm(UNDER_NOSE.y)}) / ${mm(UNDER_NOSE.high)}));
  c *= mix(vec3(1.0), vec3(0.86, 0.79, 0.78), smoothstep(0.03, 0.16, brim) * (1.0 - skInner));
  // (And further out, under the nose and at the foot of the wing, that shade goes out over 2 mm.)
  if (abs(hp.y - 56.0) < 8.0) c *= mix(vec3(1.0), vec3(0.86, 0.80, 0.79), smoothstep(-2.1, 0.0, skSill) * (1.0 - smoothstep(0.0, 2.1, skSill)) * smoothstep(2.6, 5.0, hp.x) * (1.0 - smoothstep(9.6, 13.0, hp.x)) * smoothstep(80.0, 86.0, hp.z) * (1.0 - smoothstep(95.0, 98.0, hp.z)) * (1.0 - skInner) * (1.0 - smoothstep(0.03, 0.16, brim)));
  // (The whole ear lies in the shade of the hair, and is thin skin over blood: darker than the cheek and redder.)
  if (ear) { skHole *= 0.6; c *= mix(vec3(1.0), vec3(0.76, 0.62, 0.62), smoothstep(60.5, 65.0, hp.x) * (1.0 - smoothstep(4.0, 12.0, hp.z))); }

  // The lips: thin skin over blood, and a coral red put on all of them, out to the corners. It is deepest
  // where they meet and of one tone from there to the edge of the red, which is plain on both lips: the red
  // goes over into the skin within three millimetres on the lower one, and within less on the upper, a
  // little deeper under the bow. The lower lip is the lighter and the pinker of the two.
  float lipIn = vEdge.x, seam = vEdge.y, lipLost = 0.0;
  vec3 lipGrad = vec3(0.0);
  // (How much of the red a pixel covers, for the cushions on it: by how far away it is and by how the lip is turned there. Not
  // by the triangle the pixel lies in, as px is: on the round of a lip every triangle is turned its own way, the cushions of
  // one stood out more than those of the next, and their glints ended along the lines of the mesh.)
  vec3 toEye = normalize(vViewPosition), stepX = dFdx(vViewPosition), stepY = dFdy(vViewPosition);
  float facing = max(abs(dot(normalize(vNormal), toEye)), 0.2);
  float pxLip = ${f(1000 / S)} * sqrt(0.5 * max(dot(stepX, stepX) - pow2(dot(stepX, toEye)) + dot(stepY, stepY) - pow2(dot(stepY, toEye)), 0.0) * (1.0 + 1.0 / (facing * facing)));
  if (lipIn > -5.0) {
    // (fine lines run up and down over them, fanning out toward the corners: plainest on the lower lip)
    float fan = across * (1.0 - 0.010 * abs(hp.y - ${mm(FACE.mouthY)}));
    float line = vnoise(vec3(fan * 1.05 + 41.3, hp.y * 0.13 + 5.0, 5.5)), thread = vnoise(vec3(fan * 2.9 + 83.7, hp.y * 0.21 + 9.0, 9.5));
    // (which lip a place is of: over or under the line they meet on, which is not straight: it is told through eight places)
    float t = min(hp.x / ${mm(FACE.mouthHalf)}, 1.0), upper = smoothstep(-0.5, 0.5, hp.y - ${poly((t) => lipsMeet(FACE.mouthHalf * t) * 1000, 8)});
    float lip = smoothstep(mix(-1.7, -1.2, upper), mix(1.6, 1.2, upper), lipIn + 0.7 * upper * exp(-pow2(hp.x / 4.0)) + 0.5 * (line - 0.5)) * mix(1.0, 0.72, smoothstep(15.0, ${mm(FACE.mouthHalf)}, hp.x));
    vec3 lower = vec3(0.22, 0.022, 0.020) + vec3(0.35, 0.113, 0.100) * (1.0 - exp(-max(seam - 0.6 + 1.8 * smoothstep(6.0, 15.0, hp.x), 0.0) * vec3(0.45, 0.40, 0.40)));
    // (The lower lip turns under toward its edge, and by the light alone it would stand a third darker there than under the
    // line the lips meet on: on the pictures it is as light down to its edge, and a trace more orange there.)
    lower *= 1.0 + vec3(0.40, 0.38, 0.25) * smoothstep(5.2, 9.5, seam);
    vec3 red = mix(lower, mix(vec3(0.53, 0.122, 0.094), vec3(0.64, 0.138, 0.110), smoothstep(0.5, 3.5, lipIn)), upper);
    // (and the upper lip looks down, most in its middle, where it stands furthest forward: it is the lighter there for it)
    red *= mix(vec3(1.0), vec3(1.10, 1.14, 1.06), upper * exp(-pow2(hp.x / 8.0)));
    // (a rose a little deeper than the coral it was mixed as: that one stood on the face as paint, brighter than anything else of it)
    red *= vec3(0.86, 0.80, 0.96);
    red *= 1.0 + 0.12 * (mott - 0.5) + mix(0.17, 0.08, upper) * (line - 0.5) + mix(0.12, 0.06, upper) * (thread - 0.5);
    // a fine light edge stands over the bow of the upper lip
    c *= 1.0 + 0.05 * exp(-pow2((lipIn + 1.0) / 0.8) - pow2(hp.x / 13.0)) * upper;
    c *= mix(vec3(1.0), vec3(0.95, 0.77, 0.73), 0.35 * smoothstep(-3.0, 0.0, lipIn));
    c = mix(c, red, 0.96 * lip);
    // where they meet: a soft line, dark red in the middle, that runs out brown and thinner past the corners, in a faint shade
    // (what of the lips is seen in there would stand in the light as a hook)
    vec2 end = vec2(hp.x - ${mm(FACE.mouthHalf - 0.0012)}, hp.y - ${mm(FACE.mouthCorner - 0.0002)} - 0.06 * (hp.x - ${mm(FACE.mouthHalf)}));
    float corner = 0.64 * exp(-pow2(end.x / (end.x > 0.0 ? 2.2 : 5.0)) - pow2(end.y / mix(1.1, 0.8, smoothstep(0.0, 3.0, end.x)))), outward = smoothstep(11.0, 21.0, hp.x);
    corner = max(corner, 0.30 * exp(-pow2(end.x / 4.0) - pow2((end.y + 0.6) / 2.4))) * smoothstep(-5.0, -3.0, lipIn);
    // (It is the shade of the upper lip on the lower one: darkest under the line, over a millimetre and a half, and less over it.)
    float dark = max(mix(mix(0.62, 0.68, upper), 0.62, outward) * (1.0 - smoothstep(0.1, mix(mix(1.8, 1.3, upper), 2.0, outward), seam)), corner);
    c *= mix(vec3(1.0), mix(vec3(0.40, 0.17, 0.17), vec3(0.41, 0.26, 0.245), outward), dark);
    skHole = max(skHole, 0.55 * dark * outward);
    skCavity *= 1.0 - 0.85 * max(corner, 0.6 * dark);
    // (right in the corner the lower lip folds in, and a millimetre of it looks at the light: a pale nick, palest on her left, where the end of the fold is turned to the lamp)
    float nick = max(0.8 * exp(-pow2((end.x + 0.4) / 2.2) - pow2((end.y + 0.40) / 0.9)), (across > 0.0 ? 0.85 : 0.0) * exp(-pow2((end.x - 1.0) / 0.8) - pow2((end.y + 0.35) / 0.6)));
    skPast *= 1.0 - nick;
    skCavity *= 1.0 - nick;
    // (And there are no pores in the red. The gloss ends inside the edge of the upper lip, and its rim from there to
    // the edge is matt: under a millimetre in from the edge that lip turns from the slope it has of the skin over it into
    // its own round, within one row of the mesh, and round the bow the lamp stood on that turn as a hard white line,
    // seen from three quarters: with the gloss, and fainter with as much shine as the skin of the face has. What is
    // left of it is no reflection: the turn looks at the light, and is a trace lighter than the lip under it.)
    skLip = lip * mix(1.0, smoothstep(0.5, 2.3, lipIn), upper);
    skRim = lip - skLip;
    skDeep *= 1.0 - lip;
    // Nor is the red smooth: between its lines it is a field of small cushions, a millimetre across and a little longer up
    // and down, with finer ones on them. Each has its own glint of the light, and the lines have none: so the light lies
    // on a lip as a patch of small bright marks and not as one. (The cushions tilt the skin by a seventh on an average, the
    // finer ones by a seventeenth. What a pixel is too coarse to show of them widens the gloss instead, as with the pores.)
    vec3 cush = cushions(vec2(fan * 1.15, hp.y * 0.85) + 17.0), grit = cushions(vec2(fan * 2.6 + 0.4 * hp.y, hp.y * 2.0) + 41.0);
    float seen = 1.0 - smoothstep(0.22, 0.55, 1.15 * pxLip), seenFine = 1.0 - smoothstep(0.22, 0.55, 2.6 * pxLip);
    lipGrad = lip * vec3(0.34 * seen * vec2(1.15, 0.85) * cush.yz + 0.06 * seenFine * vec2(2.6, 2.0) * grit.yz, 0.0);
    lipLost = lip * (0.035 * (1.0 - seen * seen) + 0.006 * (1.0 - seenFine * seenFine));
    skCavity = mix(skCavity, mix(0.89, 1.0 - 0.8 * (1.0 - smoothstep(0.18, 0.5, line)), seen), lip);
  }
  // (Where the tilt of a cushion changes within one pixel its glint is narrower than that pixel, and comes and goes as she
  // breathes: seen close, the lower lip went to and fro twice as much as a lip without gloss. So the gloss is as much
  // wider there as the pixel is blind to the tilt: Tokuyoshi and Kaplanyan 2019, a kernel of half a pixel.)
  vec2 turnX = dFdx(lipGrad.xy), turnY = dFdy(lipGrad.xy);
  lipLost += min(0.5 * (dot(turnX, turnX) + dot(turnY, turnY)), 0.18);

${EYE_COLOR}
  // (the tip and the wings of the nose, and the ears, are thin enough for the light to come through)
  vec3 tq = (hp - vec3(0.0, 60.0, 96.0)) / vec3(15.0, 9.0, 10.0);
  skThin = ear ? smoothstep(62.0, 70.0, hp.x) * (1.0 - deep) : 0.4 * exp(-dot(tq, tq)) * inFront;
  // (At the edge of the face a triangle is seen from its side: what its corners tell is carried on far
  // beyond them there, and the exponent above can come to anything. Skin never throws back more light than it gets.)
  diffuseColor.rgb = clamp(c, 0.0, 1.0) * uSkinTint;
  // The face is made up, powdered but for the lips; there is no shine from inside a nostril or from between the roots of the hair.
  float dull = max(skHole, skHair), bright = max(skLip, skWet), powder = inFront * (1.0 - bright);
  roughnessMod = (mott - 0.5) * 0.08 - 0.06 * oil - 0.20 * skLip - 0.30 * skWet + 0.45 * dull + 0.15 * powder;
  skOil = (1.0 + oil + 0.8 * (mott - 0.5)) * (1.0 - dull) * (1.0 - 0.80 * max(powder, 0.75 * skShare * (1.0 - bright)));
  skMatt = max(inFront, skShare) * (1.0 - skLip);
  skinFine = 1.0 - 0.75 * skHole;
  skinOcc = vRegion.w * skinFine;
  // (toward the neck the pores go out, and the skin is as dull as the lines of the body's skin make it)
  skGrad = skGrad * skDeep + lipGrad;
  skLost = mix(${f(BODY_LOST)}, skLost * skDeep * skDeep, onFace) + lipLost;
  skDeep = 1.0;
}
`;
