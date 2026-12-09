// Times of the build and of one simulation step, piece by piece.
//
//   node scripts/run.mjs scripts/bench.ts
import { BodyMesh } from '../src/body/bodyMesh';
import { BodyCollider } from '../src/body/sdf';
import { Skeleton } from '../src/body/skeleton';
import { Hosiery } from '../src/sim/hosiery';
import { Skirt } from '../src/sim/skirt';

const ms = (f: () => void, n = 1) => { const t = performance.now(); for (let i = 0; i < n; i++) f(); return (performance.now() - t) / n; };

let body!: BodyMesh;
console.log(`body build        ${ms(() => { body = new BodyMesh(); }).toFixed(0)} ms (first time, nothing warmed up)`);
const skel = new Skeleton();
const col = new BodyCollider();
col.bind(skel.o, skel.R, skel.restO);
let skirt!: Skirt, hos!: Hosiery;
console.log(`skirt build       ${ms(() => { skirt = new Skirt(); }).toFixed(0)} ms`);
console.log(`tights build      ${ms(() => { hos = new Hosiery(body); }).toFixed(0)} ms`);

const STEP = 1 / 60;
const frame = () => { skel.update(); body.skin(skel); skirt.step(STEP, col, skel, 0); hos.step(STEP); };
for (let i = 0; i < 240; i++) frame();

console.log(`skin              ${ms(() => body.skin(skel), 300).toFixed(2)} ms`);
console.log(`tights, asleep    ${ms(() => hos.step(STEP), 300).toFixed(2)} ms`);

// the skirt at rest: the whole step, and how much of it is collision
const s = skirt as any;
let inCollide = 0, passes = 0;
const collide = s.collide.bind(s);
s.collide = (...a: unknown[]) => { const t = performance.now(); collide(...a); inCollide += performance.now() - t; passes++; };
const N = 200;
let move = 0;
const before = new Float64Array(s.n * 3);
const total = ms(() => {
  before.set(s.pos.subarray(0, s.n * 3));
  skirt.step(STEP, col, skel, 0);
  for (let k = 0; k < s.n * 3; k++) move = Math.max(move, Math.abs(s.pos[k] - before[k]));
}, N);
console.log(`skirt, standing   ${total.toFixed(2)} ms a step, ${(inCollide / N).toFixed(2)} ms of it in ${passes / N} collision passes; ${s.n} particles, the fastest moves ${(move * 1000).toFixed(2)} mm a step`);
