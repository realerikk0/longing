/**
 * Timings and checks of the simulation, run in the page on the lab (window.__lab):
 *
 *   const p = await import('/src/dev/perf.ts'); p.skirtTimes(__lab, 'march')
 *
 * They step the simulation by hand, so they run in a tab that is not being shown.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Lab = any;

/**
 * Time the named methods of an object from now on: milliseconds and calls each, counted up
 * until they are read with take(). The methods are replaced where the object has them from
 * (its class), and put back by remove(): taking a property off an object itself would leave
 * the object slow for good, and with it everything timed afterwards.
 */
export function watch(obj: any, names: string[]) {
  const ms: Record<string, number> = {}, calls: Record<string, number> = {};
  const undo: (() => void)[] = [];
  for (const n of names) {
    let home = obj;
    while (home && !Object.prototype.hasOwnProperty.call(home, n)) home = Object.getPrototypeOf(home);
    if (!home || typeof home[n] !== 'function') continue;
    const f = home[n];
    ms[n] = 0; calls[n] = 0;
    home[n] = function (this: any, ...a: any[]) {
      const t = performance.now();
      const r = f.apply(this, a);
      ms[n] += performance.now() - t;
      calls[n]++;
      return r;
    };
    undo.push(() => { home[n] = f; });
  }
  return {
    /** what has been counted since the last take() */
    take() {
      const out: Record<string, number> = {};
      for (const n of Object.keys(ms)) { out[n] = ms[n]; out[n + '#'] = calls[n]; ms[n] = 0; calls[n] = 0; }
      return out;
    },
    remove() { for (const u of undo) u(); },
  };
}

/** time the named methods of an object while `run` runs; milliseconds each, in all */
export function timed(obj: any, names: string[], run: () => void): Record<string, number> {
  const w = watch(obj, names);
  try { run(); } finally { w.remove(); }
  return w.take();
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** bring the figure into a state to be timed in: 'rest', 'march', or a leg held up ('lift') */
export function scene(lab: Lab, what: string, warm = 90) {
  if (lab.life) lab.life.on = false;
  lab.balance.alive = 0;
  lab.pose.marching = what === 'march';
  if (what !== 'march') lab.pose.reset();
  if (what === 'lift') lab.setPose(0, { flex: 1.2, knee: 1.4, abd: 0.1 });
  lab.tick(warm);
}

/** the mean of the lower half of some timings: a tab is not given the processor evenly, and its clock is coarse */
const median = (a: number[]) => {
  const b = a.slice().sort((x, y) => x - y), n = Math.max(1, b.length >> 1);
  let s = 0;
  for (let i = 0; i < n; i++) s += b[i];
  return b.length ? s / n : 0;
};

/**
 * What a step of the skirt costs, part by part (ms a step), in a scene (see scene()): the mean
 * of the quicker half of the steps timed (see `median`). Timing the parts costs time itself:
 * `step` is measured again on its own, with nothing inside it timed.
 */
export function skirtTimes(lab: Lab, what = 'rest', steps = 120, awake = true) {
  scene(lab, what);
  const sk = lab.skirt, col = lab.collider;
  const names = ['step', 'integrate', 'solve', 'solveCells', 'hoop', 'collide', 'finish', 'bodyWent', 'updateNormals', 'hashSkin', 'updateDetached', 'applyTears', 'applyGrab', 'ride', 'floor'];
  const per: Record<string, number[]> = {};
  const go = () => { if (awake) sk.wake(); lab.tick(1); };
  let sdf = 0, grad = 0;
  {
    // (`kernel`: the substeps that are taken in WebAssembly, in place of integrate and solve, or in a hand of those and applyGrab and solveCells)
    const a = watch(sk, names), b = watch(col, ['sdf', 'gradient']), k = sk.kern ? watch(sk.kern, ['advance', 'advanceHeld']) : null;
    try {
      // (the methods have just been replaced: the first steps after that are slow)
      for (let i = 0; i < 20; i++) go();
      a.take(); b.take(); k?.take();
      for (let i = 0; i < steps; i++) {
        go();
        const t = a.take(), c = b.take(), w = k?.take();
        sdf += c['sdf#']; grad += c['gradient#'];
        for (const k of Object.keys(t)) if (!k.endsWith('#') && t[k + '#'] > 0) (per[k] ??= []).push(t[k]);
        if (w && w['advance#'] + w['advanceHeld#'] > 0) (per.kernel ??= []).push(w.advance + w.advanceHeld);
      }
    } finally { a.remove(); b.remove(); k?.remove(); }
  }
  const whole: number[] = [];
  {
    const a = watch(sk, ['step']);
    try {
      for (let i = 0; i < 20; i++) go();
      a.take();
      for (let i = 0; i < steps; i++) { go(); whole.push(a.take().step); }
    } finally { a.remove(); }
  }
  const out: Record<string, number | string | boolean> = { scene: what, step: r3(whole.reduce((a, b) => a + b, 0) / steps), stepQuick: r3(median(whole)), stepMin: r3(Math.min(...whole)) };
  // (the clock of a page goes in steps of a tenth of a millisecond: only the mean of many calls says what a short one takes)
  for (const k of Object.keys(per)) out[k === 'step' ? 'stepWithTimers' : k] = r3(per[k].reduce((a, b) => a + b, 0) / steps);
  out.sdfCalls = Math.round(sdf / steps);
  out.gradCalls = Math.round(grad / steps);
  out.asleep = !!sk.asleep;
  out.contacts = sk.nCon;
  return out;
}

/** what a whole frame costs on the processor (ms): a step of everything, the buffers, the picture as it is handed over */
export function frameTimes(lab: Lab, what = 'rest', frames = 120) {
  scene(lab, what);
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) lab.tick(1);
  const all = (performance.now() - t0) / frames;
  const t = lab.timing;
  return { scene: what, frame: r3(all), skin: r3(t.skin), skirt: r3(t.skirt), tights: r3(t.hos) };
}

/**
 * Where the time of a frame goes on the processor, part by part (ms a frame, the mean over
 * `frames` frames of a scene): the steps of the simulation, what is made ready to be drawn, and
 * the drawing as it is handed over to the graphics card.
 */
export function frameParts(lab: Lab, what = 'rest', frames = 120, awake = true) {
  scene(lab, what);
  const sets: [string, any, string[]][] = [
    ['pose', lab.pose, ['update']], ['balance', lab.balance, ['update']], ['skel', lab.skel, ['update']],
    ['body', lab.body, ['skin']], ['flesh', lab.body.flesh, ['shape']],
    ['skirt', lab.skirt, ['step', 'updateNormals', 'updatePleats', 'updateSpan', 'rebuildIndex']],
    ['tights', lab.hos, ['step']], ['knit', lab.knit, ['sync']], ['knitBuf', lab.knitBuf, ['render']],
    ['stage', lab.stage, ['render']], ['studio', lab.studio, ['fitShadow']], ['pointer', lab.pointer, ['update']],
    ['audio', lab.audio, ['update']],
  ];
  const ws = sets.filter((s) => s[1]).map((s) => [s[0], watch(s[1], s[2])] as const);
  const sum: Record<string, number> = {};
  let all = 0;
  try {
    for (let i = 0; i < 20; i++) { if (awake) lab.skirt.wake(); lab.tick(1); }
    for (const [, w] of ws) w.take();
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) { if (awake) lab.skirt.wake(); lab.tick(1); }
    all = (performance.now() - t0) / frames;
    for (const [name, w] of ws) {
      const t = w.take();
      for (const k of Object.keys(t)) if (!k.endsWith('#')) sum[name + '.' + k] = r3(t[k] / frames);
    }
  } finally { for (const [, w] of ws) w.remove(); }
  let known = 0;
  for (const k of Object.keys(sum)) if (k !== 'flesh.shape' && !(k === 'skirt.updateNormals')) known += sum[k];
  return { scene: what, frame: r3(all), ...sum, rest: r3(all - known) };
}

/**
 * The collider's grids against the collider without them, at the particles of the skirt and
 * round about them: how far the distances differ (mm) and the directions out (degrees).
 */
export function gridCheck(lab: Lab, spread = 0.012) {
  const col = lab.collider, sk = lab.skirt, P = sk.pos as Float32Array;
  let seed = 7;
  const rnd = () => (((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5) * 2 * spread;
  let worst = 0, sum = 0, cnt = 0, worstA = 0, sumA = 0, cntA = 0, at: number[] = [], ata: number[] = [];
  for (let p = 0; p < sk.n; p++) {
    for (let k = 0; k < 3; k++) {
      const x = P[p * 3] + (k ? rnd() : 0), y = P[p * 3 + 1] + (k ? rnd() : 0), z = P[p * 3 + 2] + (k ? rnd() : 0);
      col.grids = true;
      const d1 = col.sdf(x, y, z);
      let g1: number[] | null = null;
      if (d1 < 0.012) { col.gradient(d1); g1 = [col.gx, col.gy, col.gz]; }
      col.grids = false;
      const d0 = col.sdf(x, y, z);
      if (d0 >= 0.03 && d1 >= 0.03) continue;
      const e = Math.abs(d1 - d0);
      sum += e; cnt++;
      if (e > worst) { worst = e; at = [x, y, z, d0, d1]; }
      if (g1) {
        col.gradient(d0);
        const c = Math.min(1, g1[0] * col.gx + g1[1] * col.gy + g1[2] * col.gz), a = Math.acos(c);
        sumA += a; cntA++;
        if (a > worstA) { worstA = a; ata = [x, y, z, d0]; }
      }
    }
  }
  col.grids = true;
  const deg = 180 / Math.PI;
  return {
    points: cnt, maxMm: r3(worst * 1000), meanMm: r3((sum / cnt) * 1000), at: at.map(r3),
    normals: cntA, maxDeg: r3(worstA * deg), meanDeg: r3((sumA / cntA) * deg), atNormal: ata.map(r3),
    grid: col.gridStats,
  };
}

/** nanoseconds a look at the collider takes, at the particles of the skirt: with its grids, and without */
export function queryTimes(lab: Lab, rounds = 40) {
  const col = lab.collider, sk = lab.skirt, P = sk.pos as Float32Array;
  const run = (grad: boolean) => {
    let s = 0, best = 1e9;
    for (let r = 0; r < rounds; r++) {
      const t = performance.now();
      for (let k = 0; k < 4; k++) {
        for (let p = 168; p < sk.n; p++) {
          const d = col.sdf(P[p * 3], P[p * 3 + 1], P[p * 3 + 2]);
          if (grad) { col.gradient(d); s += col.gx; }
          s += d;
        }
      }
      best = Math.min(best, performance.now() - t);
    }
    return [(best * 1e6) / (4 * (sk.n - 168)), s];
  };
  const out: Record<string, number> = {};
  for (const on of [true, false, true, false]) {
    col.grids = on;
    out[(on ? 'grid' : 'exact') + 'Sdf'] = Math.round(run(false)[0]);
    out[(on ? 'grid' : 'exact') + 'Both'] = Math.round(run(true)[0]);
  }
  col.grids = true;
  return out;
}

/**
 * How the skirt hangs, in numbers, for comparing one way of working it out with another: per
 * row its mean distance from the upright through the pelvis and its height, the longest and
 * shortest its warp is stretched to, and how close it comes to the body.
 */
export function skirtShape(lab: Lab) {
  const sk = lab.skirt, col = lab.collider, P = sk.pos as Float32Array, SU = 168, SV = 30;
  const rows: number[][] = [];
  for (let r = 0; r < SV; r += 4) {
    let rad = 0, y = 0;
    for (let i = 0; i < SU; i++) { const o = (r * SU + i) * 3; rad += Math.hypot(P[o], P[o + 2]); y += P[o + 1]; }
    rows.push([r, r3((rad / SU) * 1000), r3((y / SU) * 1000)]);
  }
  let lo = 9, hi = 0, near = 9, nearAt = -1, under = 0;
  const cc = sk.cc as Int32Array, restV = sk.restV as number;
  for (let c = 0; c < sk.nCells; c++) {
    if (!sk.alive[c]) continue;
    const a = cc[c * 4] * 3, d = cc[c * 4 + 2] * 3;
    const L = Math.hypot(P[a] - P[d], P[a + 1] - P[d + 1], P[a + 2] - P[d + 2]) / restV;
    if (L < lo) lo = L;
    if (L > hi) hi = L;
  }
  col.grids = false;
  for (let p = SU; p < sk.n; p++) {
    if (sk.nInc[p] === 0) continue;
    const d = col.sdf(P[p * 3], P[p * 3 + 1], P[p * 3 + 2]);
    if (d < near) { near = d; nearAt = p; }
    if (d < 0.0055) under++;
  }
  col.grids = true;
  let hem = 0;
  for (let i = 0; i < SU; i++) hem += P[((SV - 1) * SU + i) * 3 + 1];
  return { rows, warp: [r3(lo), r3(hi)], nearestMm: r3(near * 1000), nearestAt: nearAt, closerThan5_5mm: under, hemMm: r3((hem / SU) * 1000) };
}

/** where a point of the room is on the page (client pixels) */
export function screenOf(lab: Lab, x: number, y: number, z: number): number[] {
  const cam = lab.stage.camera, cv = lab.stage.renderer.domElement as HTMLCanvasElement, r = cv.getBoundingClientRect();
  const e = cam.matrixWorldInverse.elements, q = cam.projectionMatrix.elements;
  const vx = e[0] * x + e[4] * y + e[8] * z + e[12], vy = e[1] * x + e[5] * y + e[9] * z + e[13], vz = e[2] * x + e[6] * y + e[10] * z + e[14];
  const cx = q[0] * vx + q[8] * vz, cy = q[5] * vy + q[9] * vz, cw = -vz;
  return [r.left + (cx / cw * 0.5 + 0.5) * r.width, r.top + (0.5 - cy / cw * 0.5) * r.height];
}

/**
 * The skirt while the figure moves, in numbers: over `steps` steps of a scene the longest its
 * warp is stretched to, the nearest it comes to the body (mm; the collider without its grids),
 * how many of its particles are ever nearer than 4 mm, how fast its hem goes, and how high it
 * hangs at the lowest and the highest.
 */
export function skirtRun(lab: Lab, what = 'march', steps = 180) {
  scene(lab, what, 30);
  const sk = lab.skirt, col = lab.collider, P = sk.pos as Float32Array, SU = 168, SV = 30;
  const cc = sk.cc as Int32Array, restV = sk.restV as number;
  let hi = 0, near = 9, deep = 0, sp = 0, spMax = 0, hemLo = 9, hemHi = 0, wide = 0;
  for (let t = 0; t < steps; t++) {
    lab.tick(1);
    sp += sk.evSpeed; spMax = Math.max(spMax, sk.evSpeed);
    for (let c = 0; c < sk.nCells; c += 3) {
      if (!sk.alive[c]) continue;
      const a = cc[c * 4] * 3, d = cc[c * 4 + 2] * 3;
      const L = Math.hypot(P[a] - P[d], P[a + 1] - P[d + 1], P[a + 2] - P[d + 2]) / restV;
      if (L > hi) hi = L;
    }
    if (t % 6 === 0) {
      col.grids = false;
      for (let p = SU; p < sk.n; p++) {
        if (sk.nInc[p] === 0) continue;
        const d = col.sdf(P[p * 3], P[p * 3 + 1], P[p * 3 + 2]);
        if (d < near) near = d;
        if (d < 0.004) deep++;
      }
      col.grids = true;
      let hem = 0, rad = 0;
      for (let i = 0; i < SU; i++) { const o = ((SV - 1) * SU + i) * 3; hem += P[o + 1]; rad = Math.max(rad, Math.hypot(P[o], P[o + 2])); }
      hem /= SU;
      hemLo = Math.min(hemLo, hem); hemHi = Math.max(hemHi, hem); wide = Math.max(wide, rad);
    }
  }
  return {
    scene: what, warpMax: r3(hi), nearestMm: r3(near * 1000), under4mm: deep, hemSpeed: r3(sp / steps), hemSpeedMax: r3(spMax),
    hemMm: [r3(hemLo * 1000), r3(hemHi * 1000)], widestMm: r3(wide * 1000),
  };
}

/** take the skirt by its hem at the front and pull: how far it tears (particles it has more than whole) */
export function skirtTear(lab: Lab, dx = 260, dy = 120, frames = 40) {
  scene(lab, 'rest', 60);
  lab.view(0, 1.535, 2.594, 0.556);
  const sk = lab.skirt, P = sk.pos as Float32Array, SU = 168, SV = 30;
  // the particle of the hem that is furthest to the front
  let best = -1, bz = -9;
  for (let i = 0; i < SU; i++) { const p = (SV - 2) * SU + i; if (P[p * 3 + 2] > bz) { bz = P[p * 3 + 2]; best = p; } }
  const [x, y] = screenOf(lab, P[best * 3], P[best * 3 + 1], P[best * 3 + 2]);
  lab.pointer.tool = 'tear';
  const r = lab.grabDrag(x, y, x + dx, y + dy, frames, 20, true);
  lab.pointer.tool = 'pose';
  lab.tick(60);
  return { from: [Math.round(x), Math.round(y)], split: sk.n - SU * SV, strain: r3(sk.evStrain), ...r };
}
