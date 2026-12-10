// How the figure moves, worked out without the page: the body alone (no cloth), stepped by hand.
//
//   node scripts/run.mjs scripts/motion.ts [lift] [floor] [step] [idle] [land]
//
// - lift, floor: the checks of src/dev/motion.ts (the foot that stands does not slide, nothing
//   goes through the floor).
// - step: a leg sent to a pose and back: how it sets off, whether it swings past, and when the
//   weight goes over to the other leg, counted from when the foot leaves the floor.
// - idle: the figure left to itself for a minute: how far it wanders, and how smoothly.
// - land: a lifted foot put down: how the leg that takes the weight gives.
import { BodyMesh } from '../src/body/bodyMesh';
import { Balance } from '../src/body/balance';
import { Flesh } from '../src/body/flesh';
import { PoseController } from '../src/body/ik';
import { DIM } from '../src/body/sdf';
import { Skeleton } from '../src/body/skeleton';
import { floorCheck, liftCheck } from '../src/dev/motion';

const STEP = 1 / 60;
const body = new BodyMesh();
const skel = new Skeleton();
const pose = new PoseController(skel);
const balance = new Balance(skel, body);
balance.aim = pose.target;
const flesh = body.flesh = new Flesh(body);

const bodyStep = (n = 1) => {
  for (let i = 0; i < n; i++) {
    pose.update(STEP);
    balance.pull = null;
    balance.update(STEP);
    flesh.breath = balance.breath;
    skel.update();
    body.skin(skel);
  }
};
const lab = {
  body, skel, balance, pose,
  setPose(side: number, p: Record<string, number>) { Object.assign(pose.target[side], p); },
  bodyStep,
  tick: bodyStep,
} as any;

const r = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const want = process.argv.slice(3);
const on = (name: string) => want.length === 0 || want.includes(name);
const out: Record<string, unknown> = {};

/** the largest change of speed from one step to the next, of a row of values a step apart */
const jolt = (xs: number[]) => {
  let m = 0;
  for (let i = 2; i < xs.length; i++) m = Math.max(m, Math.abs(xs[i] - 2 * xs[i - 1] + xs[i - 2]));
  return m;
};

if (on('lift')) {
  balance.alive = 0;
  out.lift = liftCheck(lab);
}
if (on('floor')) {
  balance.alive = 0;
  out.floor = floorCheck(lab);
}

if (on('step')) {
  balance.alive = 0;
  pose.reset();
  bodyStep(120);
  const flex: number[] = [], knee: number[] = [], ankle: number[] = [], px: number[] = [], lift: number[] = [];
  const rec = () => {
    flex.push(skel.pose[1].flex); knee.push(skel.pose[1].knee); ankle.push(skel.pose[1].ankle);
    px.push(skel.pelvis.x); lift.push(skel.o[6 * 3 + 1] - DIM.ANKLE[1]);
  };
  rec();
  lab.setPose(1, { flex: 0.9, knee: 1.2 });
  for (let i = 0; i < 150; i++) { bodyStep(1); rec(); }
  const up = flex.length;
  lab.setPose(1, { flex: 0, knee: 0 });
  for (let i = 0; i < 180; i++) { bodyStep(1); rec(); }
  const peakF = Math.max(...flex.slice(0, up)), endX = px[up - 1];
  const first = (xs: number[], f: (x: number) => boolean) => xs.findIndex(f);
  out.step = {
    // how hard it sets off: the speed it has after one step, as a share of the fastest it gets
    firstStepShareOfTopSpeed: r((flex[1] - flex[0]) / Math.max(...flex.slice(1, up).map((x, i) => x - flex[i]))),
    overshootFlexPct: r((peakF / 0.9 - 1) * 100, 2),
    overshootKneePct: r((Math.max(...knee.slice(0, up)) / knee[up - 1] - 1) * 100, 2),
    t90Flex_s: r(first(flex, (x) => x > 0.81) / 60, 2),
    t90Knee_s: r(first(knee, (x) => x > 1.08) / 60, 2),
    footOff_s: r(first(lift, (x) => x > 0.022) / 60, 2),
    pelvisHalfway_s: r(first(px, (x) => Math.abs(x) > Math.abs(endX) / 2) / 60, 2),
    pelvisShiftMm: r(endX * 1000, 1),
    pelvisOvershootPct: r((Math.max(...px.slice(0, up).map(Math.abs)) / Math.abs(endX) - 1) * 100, 2),
    ankleRange: [r(Math.min(...ankle)), r(Math.max(...ankle))],
    joltFlexUp: r(jolt(flex.slice(0, up)), 4),
    joltPelvisMm: r(jolt(px) * 1000, 3),
  };
}

if (on('idle')) {
  pose.reset();
  balance.alive = 1;
  bodyStep(60);
  const px: number[] = [], pz: number[] = [], roll: number[] = [], kL: number[] = [], kR: number[] = [], toe: number[] = [], belly: number[] = [];
  // a vertex on the front of the belly, above the waistband
  let bv = 0, best = -1e9;
  for (let v = 0; v < body.n; v++) {
    const y = body.rest[v * 3 + 1];
    if (y < DIM.NAVEL_Y + 0.02 || y > DIM.NAVEL_Y + 0.05) continue;
    if (body.rest[v * 3 + 2] - Math.abs(body.rest[v * 3]) > best) { best = body.rest[v * 3 + 2] - Math.abs(body.rest[v * 3]); bv = v; }
  }
  const sole: number[] = [];
  // (what of the soles is wholly a foot's, behind the toes: the checks of dev/motion.ts take the same)
  for (let v = 0; v < body.n; v++) {
    if (body.rest[v * 3 + 1] > 0.008 || body.rest[v * 3 + 2] > DIM.ANKLE[2] + 0.06) continue;
    let w = 0;
    for (let k = 0; k < 4; k++) if (body.wIdx[v * 4 + k] === 3 || body.wIdx[v * 4 + k] === 6) w += body.wVal[v * 4 + k];
    if (w > 0.999) sole.push(v);
  }
  let slide = 0;
  for (let i = 0; i < 3600; i++) {
    bodyStep(1);
    px.push(skel.pelvis.x); pz.push(skel.pelvis.z); roll.push(skel.pelvis.roll);
    kL.push(skel.leg[0].knee); kR.push(skel.leg[1].knee); toe.push(Math.max(skel.toes[0], skel.toes[1]));
    // (how far out the belly is from where the pelvis alone would have it)
    const R = skel.R, o = skel.o, ro = skel.restO;
    const x = body.rest[bv * 3] - ro[0], y = body.rest[bv * 3 + 1] - ro[1], z = body.rest[bv * 3 + 2] - ro[2];
    belly.push(Math.hypot(body.pos[bv * 3] - (o[0] + R[0] * x + R[1] * y + R[2] * z), body.pos[bv * 3 + 1] - (o[1] + R[3] * x + R[4] * y + R[5] * z), body.pos[bv * 3 + 2] - (o[2] + R[6] * x + R[7] * y + R[8] * z)));
    for (const v of sole) slide = Math.max(slide, Math.hypot(body.pos[v * 3] - body.rest[v * 3], body.pos[v * 3 + 2] - body.rest[v * 3 + 2]));
  }
  const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
  out.idle = {
    pelvisSideMm: r(span(px) * 1000, 2), pelvisForeAftMm: r(span(pz) * 1000, 2), rollDeg: r((span(roll) * 180) / Math.PI, 2),
    kneeDeg: [r((Math.max(...kL) * 180) / Math.PI, 1), r((Math.max(...kR) * 180) / Math.PI, 1)],
    toesDeg: r((Math.max(...toe) * 180) / Math.PI, 1), bellyMm: r(span(belly) * 1000, 2),
    heelSlideMm: r(slide * 1000, 3), joltPelvisMm: r(jolt(px) * 1000, 4),
  };
  // and left alone, it comes to rest
  balance.alive = 0;
  let n = 0;
  while (n < 1200 && !(balance.still && pose.settled && (body.flesh?.still ?? true))) { bodyStep(1); n++; }
  (out.idle as any).restAfter_s = r(n / 60, 2);
  (out.idle as any).restPelvisMm = [r(skel.pelvis.x * 1000, 3), r(skel.pelvis.z * 1000, 3)];
}

if (on('land')) {
  balance.alive = 0;
  pose.reset();
  bodyStep(120);
  lab.setPose(0, { flex: 0.8, knee: 1.1 });
  bodyStep(120);
  lab.setPose(0, { flex: 0, knee: 0 });
  const kn: number[] = [], py: number[] = [], roll: number[] = [], sup: number[] = [], heel: number[][] = [];
  // (a vertex under the heel of the foot that lands)
  let hv = 0;
  for (let v = 0; v < body.n; v++) if (body.sideOf[v] === 0 && body.rest[v * 3 + 1] < 0.004 && body.rest[v * 3 + 2] < body.rest[hv * 3 + 2]) hv = v;
  for (let i = 0; i < 150; i++) {
    bodyStep(1);
    kn.push(skel.leg[0].knee); py.push(skel.pelvis.y); roll.push(skel.pelvis.roll); sup.push(balance.support[0]);
    heel.push([body.pos[hv * 3], body.pos[hv * 3 + 2]]);
  }
  const touch = sup.findIndex((x) => x > 0), down = sup.findIndex((x) => x > 0.999);
  out.land = {
    // how far the foot still goes over the floor once it stands on it
    slideAfterDownMm: r(Math.hypot(heel[down][0] - heel[149][0], heel[down][1] - heel[149][1]) * 1000, 2),
    // how long the foot takes to come to stand, from when it first touches
    settingDown_s: r((down - touch) / 60, 2),
    kneeGiveAfterDeg: r((Math.max(...kn.slice(down)) * 180) / Math.PI, 2),
    pelvisDipMm: r((py[py.length - 1] - Math.min(...py)) * 1000, 2),
    joltPelvisYMm: r(jolt(py) * 1000, 3),
    joltRollDeg: r((jolt(roll) * 180) / Math.PI, 3),
  };
}

console.log(JSON.stringify(out, null, 1));
