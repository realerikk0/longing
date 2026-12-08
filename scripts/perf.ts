// What a frame of the simulation costs on the processor, part by part, without a browser around
// it (whose tabs are not given the processor evenly, and whose clock goes in steps of 0.1 ms).
//
//   node scripts/run.mjs scripts/perf.ts [march|rest|lift|held] [frames]
//   node --cpu-prof --cpu-prof-dir=/tmp/lg/prof scripts/run.mjs scripts/perf.ts march 600
import { BodyMesh } from '../src/body/bodyMesh';
import { Balance } from '../src/body/balance';
import { Flesh } from '../src/body/flesh';
import { PoseController } from '../src/body/ik';
import { BodyCollider } from '../src/body/sdf';
import { Skeleton } from '../src/body/skeleton';
import { Hosiery } from '../src/sim/hosiery';
import { Skirt, SU, SV } from '../src/sim/skirt';

/* eslint-disable @typescript-eslint/no-explicit-any */
const what = process.argv[3] ?? 'march', frames = Number(process.argv[4] ?? 600);
const STEP = 1 / 60;

const body = new BodyMesh();
const skel = new Skeleton();
const col = new BodyCollider();
col.bind(skel.o, skel.R, skel.restO);
const pose = new PoseController(skel);
const balance = new Balance(skel, body);
body.flesh = new Flesh(body);
const hos = new Hosiery(body);
const skirt = new Skirt();
skirt.skin = body;
skirt.settle(col, skel);
balance.alive = 0;

/** where the hand took hold of the hem (held: at the side, and it goes on moving it about; the cloth is too strong to tear) */
let hand: number[] | null = null, handT = 0;

function frame(keepAwake: boolean) {
  if (hand) {
    handT += STEP;
    skirt.moveGrab([hand[0] + 0.1 + 0.03 * Math.sin(handT * 3), hand[1] + 0.04 * Math.cos(handT * 2), hand[2] + 0.03 * Math.sin(handT * 5)]);
  }
  pose.update(STEP);
  balance.pull = null;
  balance.update(STEP);
  skel.update();
  body.skin(skel);
  let maxMove = 0;
  const bp = body.pos, pp = body.prevPos;
  for (let v = 0; v < body.n * 3; v += 15) {
    const m = Math.abs(bp[v] - pp[v]) + Math.abs(bp[v + 1] - pp[v + 1]) + Math.abs(bp[v + 2] - pp[v + 2]);
    if (m > maxMove) maxMove = m;
  }
  if (keepAwake) skirt.wake();
  skirt.step(STEP, col, skel, maxMove);
  hos.step(STEP, maxMove > 1e-7);
  if (skirt.attrDirty) {
    skirt.attrDirty = false;
    skirt.updateNormals();
    skirt.updatePleats();
    skirt.updateSpan();
  }
}

/** time the named methods of an object from now on (they are replaced where the object has them from) */
function watch(obj: any, names: string[], into: Record<string, number>, label: string) {
  for (const n of names) {
    let home = obj;
    while (home && !Object.prototype.hasOwnProperty.call(home, n)) home = Object.getPrototypeOf(home);
    if (!home || typeof home[n] !== 'function') continue;
    const f = home[n], key = label + '.' + n;
    into[key] = 0;
    home[n] = function (this: any, ...a: any[]) {
      const t = performance.now();
      const r = f.apply(this, a);
      into[key] += performance.now() - t;
      return r;
    };
  }
}

pose.marching = what === 'march';
if (what === 'lift') Object.assign(pose.target[0], { flex: 1.2, knee: 1.4, abd: 0.1 });
if (what === 'held') {
  const o = ((SV - 1) * SU + SU / 4) * 3;
  hand = [skirt.pos[o], skirt.pos[o + 1], skirt.pos[o + 2]];
  skirt.strength = 2.2;
  if (!skirt.grab(hand)) throw new Error('held: nothing of the hem where the hand is');
}
for (let i = 0; i < 300; i++) frame(true);

// the whole frame first, with nothing inside it timed
const whole: number[] = [];
for (let i = 0; i < frames; i++) { const t = performance.now(); frame(true); whole.push(performance.now() - t); }
whole.sort((a, b) => a - b);
const mean = whole.reduce((a, b) => a + b, 0) / frames;
console.log(`${what}: ${frames} frames, kept awake${(skirt as any).kern ? ', skirt kernel in WebAssembly' : ', no skirt kernel'}`);
console.log(`  frame            ${mean.toFixed(3)} ms mean, ${whole[frames >> 1].toFixed(3)} median, ${whole[0].toFixed(3)} least, ${whole[Math.floor(frames * 0.95)].toFixed(3)} at 95%`);

// Two ways of doing the same thing, timed against each other in turns (so that whatever else the
// machine is doing weighs on both alike):  AB=<what> node scripts/run.mjs scripts/perf.ts march 1200
// (short: the collider's short way; legacy: the skirt solved cell by cell also where no hand holds it; kernel: its inner loops in WebAssembly)
const AB: Record<string, (on: boolean) => void> = {
  short: (on) => { (col as any).short = on; },
  legacy: (on) => { (skirt as any).legacy = !on; },
  kernel: (on) => { skirt.script = !on; },
};
if (process.env.AB) {
  const set = AB[process.env.AB];
  if (!set) throw new Error('AB: one of ' + Object.keys(AB).join(', '));
  const t: Record<string, number>[] = [{}, {}];
  let which = 0;
  const into = new Proxy({}, { get: (_, k: string) => t[which][k] ?? 0, set: (_, k: string, v) => { t[which][k] = v; return true; } }) as Record<string, number>;
  watch(skirt, ['step', 'integrate', 'solve', 'solveCells', 'hoop', 'collide', 'hashSkin', 'finish'], into, 'skirt');
  watch((skirt as any).kern, ['advance', 'advanceHeld'], into, 'kernel');
  watch(body, ['skin'], into, 'body');
  watch(hos, ['step'], into, 'tights');
  const n = [0, 0], whole = [0, 0];
  for (let block = 0; block < Math.ceil(frames / 50); block++) {
    which = block & 1;
    set(which === 1);
    // (a few frames for the change to take, uncounted)
    const before = { ...t[which] };
    for (let i = 0; i < 5; i++) frame(true);
    for (const k of Object.keys(before)) t[which][k] = before[k];
    const t0 = performance.now();
    for (let i = 0; i < 45; i++) frame(true);
    whole[which] += performance.now() - t0;
    n[which] += 45;
  }
  set(true);
  console.log(`A/B ${process.env.AB}: off | on  (ms per frame, ${n[0]} + ${n[1]} frames)`);
  console.log(`  frame                  ${(whole[0] / n[0]).toFixed(3)} | ${(whole[1] / n[1]).toFixed(3)}`);
  // (what was not run at all on one side has no time there)
  for (const k of new Set([...Object.keys(t[0]), ...Object.keys(t[1])])) console.log(`  ${k.padEnd(22)} ${((t[0][k] ?? 0) / n[0]).toFixed(3)} | ${((t[1][k] ?? 0) / n[1]).toFixed(3)}`);
  process.exit(0);
}

if (!process.execArgv.some((a) => a.startsWith('--cpu-prof'))) {
  const t: Record<string, number> = {};
  watch(body, ['skin'], t, 'body');
  watch(body.flesh, ['shape'], t, 'flesh');
  watch(skirt, ['step', 'integrate', 'solve', 'solveCells', 'hoop', 'collide', 'finish', 'bodyWent', 'hashSkin', 'updateNormals', 'updatePleats', 'updateSpan', 'updateDetached'], t, 'skirt');
  watch((skirt as any).kern, ['advance', 'advanceHeld'], t, 'kernel');
  watch(hos, ['step'], t, 'tights');
  watch(balance, ['update'], t, 'balance');
  watch(pose, ['update'], t, 'pose');
  for (let i = 0; i < 60; i++) frame(true);
  for (const k of Object.keys(t)) t[k] = 0;
  for (let i = 0; i < frames; i++) frame(true);
  for (const k of Object.keys(t)) console.log(`  ${k.padEnd(22)} ${(t[k] / frames).toFixed(3)}`);
}
