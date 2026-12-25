// The figure, as a set of anthropometric landmarks.
//
// Everything the body is built from hangs off this file: the joint positions, the heights the
// shape tables in sdf.ts are keyed to, and the numbers the regression tests hold the finished
// shape to (tests/figure.test.ts).
//
// Baseline: young adult East Asian women. Heights, breadths, depths and girths start from the
// means of the AIST/HQL body dimension database 2003 (young women, N = 48, stature 1578 mm);
// the navel height uses the ratio from Size Korea (0.587 of stature) and the mid-thigh and
// below-knee girths are Size Korea's too. Sources and reasoning: docs/optimization-plan.md, 2.2-2.3.
// The default figure is not that mean but a slim build of it (BUILD below): Size Korea's women
// under a body mass index of 18.5, brought to its height.
//
// Units: metres. Y up, floor at y = 0, the model faces +Z, the +X leg is side 0.

export interface Knobs {
  /** stature the proportions above the crotch belong to, before the legs are lengthened */
  stature: number;
  /** extra length of everything between the ankle and the crotch */
  leg: number;
  /** girths, breadths and depths relative to the default figure */
  slim: number;
  /** waist girth over hip girth */
  whr: number;
  /** build: 0 is the database's own, 1 the slim one (BUILD below) */
  build: number;
}

export const PRESETS: Record<string, Knobs> = {
  /** tall-ish and slim, legs a little longer than the mean: the default */
  default: { stature: 1.66, leg: 1.025, slim: 1, whr: 0.725, build: 1 },
  /** the plain mean of the database */
  mean: { stature: 1.578, leg: 1, slim: 1.01, whr: 0.737, build: 0 },
  /** taller, legs at about the 95th percentile, a narrower waist */
  ideal: { stature: 1.634, leg: 1.091, slim: 0.985, whr: 0.68, build: 0 },
};

function pickKnobs(): Knobs {
  const g = globalThis as { __LONGING_FIGURE__?: string | Partial<Knobs>; document?: unknown; location?: { search?: string }; name?: string };
  let k: Knobs = { ...PRESETS.default };
  const apply = (v: string | Partial<Knobs> | undefined | null) => {
    if (!v) return;
    if (typeof v === 'string') { if (PRESETS[v]) k = { ...PRESETS[v] }; } else k = { ...k, ...v };
  };
  apply(g.__LONGING_FIGURE__);
  // (a worker has an address of its own: what the page's asks for is its name, makeParts.ts)
  const q = g.document ? g.location?.search : g.name;
  if (q) {
    const p = new URLSearchParams(q);
    apply(p.get('figure'));
    for (const key of ['stature', 'leg', 'slim', 'whr', 'build'] as const) {
      const v = Number(p.get(key));
      if (p.has(key) && Number.isFinite(v) && (v > 0 || (key === 'build' && v === 0))) k[key] = v;
    }
  }
  return k;
}

export const KNOBS: Knobs = pickKnobs();
const D = PRESETS.default;

// ---- heights ----------------------------------------------------------------
/** AIST 2003 means, millimetres */
const AIST = {
  stature: 1578,
  waist: 987.3,
  abdomen: 877.9,
  buttock: 775.4,
  trochanter: 770.8,
  crotch: 701.2,
  furrow: 681.1,
  thighGirth: 673.5,
  patella: 412.7,
  calf: 280.3,
  malleolusIn: 75.6,
  malleolusOut: 62.8,
};
/** Size Korea, women in their twenties: navel height over stature */
const NAVEL_RATIO = 0.5866;

function heights(k: Knobs) {
  const S = k.stature / (AIST.stature / 1000);
  /** a height that belongs to the foot: it follows stature only */
  const foot = (mm: number) => (mm / 1000) * S;
  /** a height on the leg, up to the crotch: stretched by the leg factor as well */
  const below = (mm: number) => (mm / 1000) * S * k.leg;
  const crotch = below(AIST.crotch);
  /** a height above the crotch: carried up by the legs, scaled with stature */
  const above = (mm: number) => crotch + ((mm - AIST.crotch) / 1000) * S;
  const patella = below(AIST.patella);
  const waist = above(AIST.waist);
  return {
    /** equivalent stature of the whole figure */
    stature: k.stature + crotch - foot(AIST.crotch),
    top: waist + 0.055,
    waist,
    navel: above(NAVEL_RATIO * AIST.stature),
    abdomen: above(AIST.abdomen),
    buttock: above(AIST.buttock),
    hipJoint: above(AIST.trochanter),
    /** widest point of the hips: a little below the trochanter, where the thighs are fullest outward */
    hipWidest: above(AIST.trochanter - 18),
    crotch,
    furrow: below(AIST.furrow),
    thighGirth: below(AIST.thighGirth),
    midThigh: (crotch + patella) / 2,
    patella,
    kneeJoint: patella - 0.006 * S,
    belowKnee: patella - 0.05 * S * k.leg,
    calf: below(AIST.calf),
    legMin: below(106.7),
    malleolusIn: foot(AIST.malleolusIn),
    malleolusOut: foot(AIST.malleolusOut),
    ankleJoint: foot(68.5),
    floor: 0,
  };
}

/** landmark heights of this figure */
export const H = heights(KNOBS);

/**
 * Landmarks above the waist. AIST/HQL 2003 (the women of the heights above) for the neck, the
 * shoulder, the armpit and the bust; the pit of the throat is from AIST 1991-92 (women 18-29,
 * N = 204, stature 1591.3 mm: 1285.7 mm), brought to the stature of the 2003 figures; the chin
 * is the stature less the height of the head (Japanese head database 2001, women, N = 61: 218 mm).
 * Sources: docs/optimization-plan.md.
 */
const AIST_UP = {
  cervicale: 1332.3,
  neckSide: 1324.8,
  acromion: 1268.1,
  /** between the front fold of the armpit (1181.6) and the back one (1155.7) */
  axilla: 1168.7,
  bust: 1129.1,
  underbust: 1072.2,
  suprasternale: 1285.7 * (1578.3 / 1591.3),
  chin: 1578.3 - 218.0 * (1578.3 / 1584.9),
};
/**
 * How much nearer her head stands to her shoulders than theirs (mm, on the women of the heights
 * above). They were told to stand to attention with their gaze level; she stands at ease and
 * carries her head lower.
 */
const NEARER = 14.5;
function upper(k: Knobs) {
  const S = k.stature / (AIST.stature / 1000), crotch = (AIST.crotch / 1000) * S * k.leg;
  const above = (mm: number) => crotch + ((mm - AIST.crotch) / 1000) * S;
  return {
    vertex: above(AIST.stature - NEARER),
    chin: above(AIST_UP.chin - NEARER),
    cervicale: above(AIST_UP.cervicale),
    neckSide: above(AIST_UP.neckSide),
    suprasternale: above(AIST_UP.suprasternale),
    acromion: above(AIST_UP.acromion),
    axilla: above(AIST_UP.axilla),
    bust: above(AIST_UP.bust),
    underbust: above(AIST_UP.underbust),
  };
}
/** landmark heights of this figure above the waist */
export const UP = upper(KNOBS);
/** the same landmarks on the default figure: the shape tables are written in these */
export const H0 = heights(D);

const ANCHORS: (keyof typeof H)[] = ['floor', 'ankleJoint', 'legMin', 'calf', 'belowKnee', 'patella', 'midThigh', 'thighGirth', 'crotch', 'hipWidest', 'buttock', 'abdomen', 'navel', 'waist', 'top'];
/**
 * Height on this figure of a height written for the default figure. Between two landmarks it
 * is linear; the shape tables are splined afterwards, so the outlines stay smooth.
 */
export function ry(y0: number): number {
  const a = ANCHORS;
  if (y0 <= H0[a[0]]) return y0;
  for (let i = 1; i < a.length; i++) {
    const p = H0[a[i - 1]], q = H0[a[i]];
    if (y0 <= q) return H[a[i - 1]] + ((y0 - p) / (q - p)) * (H[a[i]] - H[a[i - 1]]);
  }
  return H.top + (y0 - H0.top);
}

// ---- widths ------------------------------------------------------------------
/** factor on girths, breadths and depths of the limbs and hips */
export const SLIM = KNOBS.slim;
/** how far the figure is taken from the database's build to the slim one */
const BUILT = KNOBS.build;
/** a size of the database's build and of the slim one: what this figure has */
export const built = (base: number, slim: number) => base + (slim - base) * BUILT;
/** waist over hips of the shape tables as the build leaves them */
const WHR0 = built(0.707, 0.725);
/** factor on the waist, on top of SLIM */
export const WAIST = KNOBS.whr / WHR0;
/**
 * The slim build. The shape tables of sdf.ts are drawn to the means of the database; a slim
 * young woman is not that figure made smaller. Size Korea's scans sorted by body mass index
 * (Lim & Park 2011: women of 20 to 39, the group under 18.5 against the group from 18.5 to 23)
 * lose far more depth than breadth: at the hips 9 % against 3.5 %, at the waist 12 % against
 * 7 %. Brought to this figure's height, the slim group is what the rows below take the tables
 * to: [height on the default figure, breadth, depth, where across the leg the breadth is taken
 * off about (0 its inner outline, 0.5 its middle)]. The thighs give more on the outside than
 * between them, the waist is a little wider than the tables' and shallower, and the belly and the
 * flanks under it come in the most. docs/optimization-plan.md has the numbers.
 */
const BUILD: number[][] = [
  [0.02, 0.985, 0.985, 0.5],
  [0.115, 0.983, 0.983, 0.5], // the slimmest point above the ankle: bone and tendon, it hardly changes
  [0.205, 0.965, 0.965, 0.5],
  [0.302, 0.95, 0.948, 0.5], // calf
  [0.391, 0.957, 0.955, 0.5],
  [0.445, 0.963, 0.958, 0.5], // knee
  [0.51, 0.955, 0.95, 0.45],
  [0.6, 0.947, 0.945, 0.35],
  [0.726, 0.95, 0.943, 0.28],
  [0.772, 0.953, 0.95, 0.25],
  [0.805, 0.958, 0.96, 0.25], // hips
  [0.842, 0.962, 0.96, 0.4],
  [0.875, 0.965, 0.96, 0.5],
  [0.905, 0.96, 0.95, 0.5],
  [0.942, 0.955, 0.94, 0.5], // belly
  [0.992, 0.975, 0.955, 0.5],
  [1.025, 1.008, 0.965, 0.5],
  [1.057, 1.03, 0.975, 0.5], // waist
  [1.112, 1, 0.98, 0.5],
];
/** the build at a height of the default figure: factor on breadth, on depth, and the line across the leg the breadth is taken about */
export function buildAt(y0: number): { x: number; z: number; pin: number } {
  const B = BUILD, n = B.length;
  let i = 1;
  while (i < n - 1 && B[i][0] < y0) i++;
  const a = B[i - 1], b = B[i], t = Math.min(1, Math.max(0, (y0 - a[0]) / (b[0] - a[0])));
  return { x: built(1, a[1] + (b[1] - a[1]) * t), z: built(1, a[2] + (b[2] - a[2]) * t), pin: a[3] + (b[3] - a[3]) * t };
}
/**
 * The waist knob acts around the waist only. Its share at a height of the default figure:
 * 1 at the waist, next to nothing at the fullest point of the belly.
 */
export const waistShare = (y0: number) => Math.exp(-(((y0 - H0.waist) / 0.075) ** 2));
/** scale of the feet: they follow stature */
export const FOOT = KNOBS.stature / D.stature;

/** how far each joint sits from the mid-plane: the legs converge toward the feet */
export const STANCE = { hip: 0.085, knee: 0.0625, ankle: 0.05 };
/**
 * Seen from the side a standing leg is not a plumb line. The pelvis rides over the middle of
 * the foot, so the knee stands behind the hip joint and the ankle further behind (about this
 * far), and the knee is pressed back a little past the straight line between the two.
 */
export const LEAN = { knee: 0.024, ankle: 0.036 };
const LEAN_Z = (() => {
  const dy = 0.001, n = Math.ceil(H.hipJoint / dy);
  const s1 = LEAN.knee / (H.hipJoint - H.kneeJoint), s2 = (LEAN.ankle - LEAN.knee) / (H.kneeJoint - H.ankleJoint);
  const mix = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
  // how fast the leg falls back per unit of height: it eases in below the hip, changes over
  // the length of the knee and runs out into the ankle, so the outlines keep no kink
  const slope = (y: number) =>
    y > H.kneeJoint + 0.06 ? mix(s1, 0, (y - (H.hipJoint - 0.08)) / 0.08)
      : y > H.kneeJoint - 0.06 ? mix(s2, s1, (y - (H.kneeJoint - 0.06)) / 0.12)
        : mix(0, s2, (y - (H.ankleJoint - 0.03)) / 0.06);
  const z = new Float64Array(n + 1);
  for (let i = n - 1; i >= 0; i--) z[i] = z[i + 1] - 0.5 * dy * (slope(H.hipJoint - (n - i) * dy) + slope(H.hipJoint - (n - i - 1) * dy));
  return { z, dy, n };
})();
/** how far behind the hip joint the leg stands at height y: 0 at the hip, negative below */
export function leanAt(y: number): number {
  const u = LEAN_Z.n - (H.hipJoint - y) / LEAN_Z.dy;
  if (u >= LEAN_Z.n) return 0;
  if (u <= 0) return LEAN_Z.z[0];
  const i = Math.floor(u);
  return LEAN_Z.z[i] + (LEAN_Z.z[i + 1] - LEAN_Z.z[i]) * (u - i);
}

// ---- targets -----------------------------------------------------------------
export interface Target {
  /** what is measured, in the words of the plan */
  label: string;
  value: number;
  /** allowed relative deviation */
  tol: number;
  unit: 'm' | 'ratio';
}
const TOL_H = 0.015, TOL_G = 0.03, TOL_B = 0.04;
const hT = (label: string, value: number): Target => ({ label, value, tol: TOL_H, unit: 'm' });
const gT = (label: string, mm: number, f = SLIM): Target => ({ label, value: (mm / 1000) * f, tol: TOL_G, unit: 'm' });
const bT = (label: string, mm: number, f = SLIM): Target => ({ label, value: (mm / 1000) * f, tol: TOL_B, unit: 'm' });

/** what the finished shape has to measure, keyed like the report of src/dev/measure.ts */
export const TARGETS: Record<string, Target> = {
  waistH: hT('最小腰围处高度', H.waist),
  abdomenH: hT('腹部最突点高度', H.abdomen),
  buttockH: hT('臀突点高度', H.buttock),
  hipWidestH: { ...hT('臀部最宽处高度', H.hipWidest), tol: 0.03 },
  crotchH: hT('裆高', H.crotch),
  furrowH: { ...hT('臀沟高度', H.furrow), tol: 0.02 },
  patellaH: hT('髌骨中点高度', H.patella),
  calfH: { ...hT('腿肚最粗处高度', H.calf), tol: 0.03 },
  malleolusInH: { ...hT('内踝高度', H.malleolusIn), tol: 0.04 },
  malleolusOutH: { ...hT('外踝高度', H.malleolusOut), tol: 0.04 },

  hipBreadth: bT('臀宽', built(338, 332)),
  hipDepth: bT('臀厚', built(215, 205)),
  hipGirth: gT('臀围', built(905, 880)),
  waistBreadth: bT('腰宽', built(228, 235), SLIM * WAIST),
  waistDepth: bT('腰厚', built(166, 162), SLIM * WAIST),
  waistGirth: gT('腰围', built(640, 643), SLIM * WAIST),
  abdomenGirth: gT('腹围', built(780, 756), SLIM * (1 + (WAIST - 1) * waistShare(H0.abdomen))),
  thighBreadth: bT('大腿宽', built(164, 156)),
  thighDepth: bT('大腿厚', built(172, 162)),
  thighGirth: gT('大腿围', built(530, 500)),
  midThighGirth: { ...gT('大腿中部围', built(467, 441)), tol: 0.05 },
  kneeBreadth: bT('膝宽', built(108, 104)),
  kneeDepth: bT('膝厚', built(114, 110)),
  kneeGirth: gT('膝围', built(350, 336)),
  belowKneeGirth: { ...gT('膝下围', built(318, 304)), tol: 0.05 },
  calfBreadth: bT('腿肚宽', built(106, 100.5)),
  calfDepth: bT('腿肚厚', built(110, 105)),
  calfGirth: gT('腿肚围', built(342, 323)),
  legMinBreadth: bT('踝上最细处宽', built(53, 52.5)),
  legMinDepth: bT('踝上最细处厚', built(70, 69.5)),
  legMinGirth: gT('踝上最细处围', built(198, 194)),
  footLength: { label: '足长', value: 0.245 * FOOT, tol: 0.02, unit: 'm' },
  footBreadth: { label: '足宽', value: 0.095 * FOOT, tol: TOL_B, unit: 'm' },
  // The girth is taken the way a scanner takes it: the hull of a plumb cut through both balls of
  // the foot. Scanned feet measure 2.38 to 2.40 girths to the breadth (ZOZOMAT, 527 000 women in
  // Japan: 226.5 to 95; European size 38: 230.5 to 96.2). A tape reads more, about 2.5 (AIST:
  // 232 to 93), and a foot shaped to reach that on a cut is some 5 mm too thick through the ball.
  ballGirth: { label: '跖围', value: 0.227 * FOOT, tol: TOL_G, unit: 'm' },
  heelBreadth: { label: '足跟宽', value: 0.062 * FOOT, tol: TOL_B, unit: 'm' },

  kneeRatio: { label: '（裆→髌骨）÷ 髌骨高', value: (H.crotch - H.patella) / H.patella, tol: 0.03, unit: 'ratio' },
  whr: { label: '腰臀比', value: KNOBS.whr, tol: 0.03, unit: 'ratio' },
  calfBehindKnee: { label: '腿肚后缘超出膝后缘', value: 0.018, tol: 0.3, unit: 'm' },
};
