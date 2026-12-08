/**
 * Checks of how the figure moves, run in the page on the lab (window.__lab):
 *
 *   const m = await import('/src/dev/motion.ts'); m.motionReport(__lab)
 *
 * They step the simulation by hand, so they run in a tab that is not being shown.
 */

interface Lab {
  body: {
    n: number; pos: Float32Array; rest: Float32Array; sideOf: Uint8Array; wIdx: Uint8Array; wVal: Float32Array;
    rowOf: Int16Array; colOf: Int16Array;
  };
  skel: { pelvis: Record<string, number>; leg: Record<string, number>[]; toes: number[]; o: Float64Array; R: Float64Array };
  balance: { alive: number; still: boolean; floor: number; support: number[]; pull: unknown };
  life?: { on: boolean };
  pose: { target: Record<string, number>[]; marching: boolean; reset(): void };
  hos: { pinch: { vertex: number; pull: number[] }; holeCount: number };
  pointer: { tool: string };
  stage: { renderer: { domElement: HTMLCanvasElement } };
  setPose(side: number, p: Record<string, number>): void;
  tick(n?: number): void;
  bodyStep(n?: number): void;
  view(az: number, pol: number, dist: number, y: number, x?: number, z?: number): void;
  grabDrag(x0: number, y0: number, x1: number, y1: number, frames?: number, hold?: number, release?: boolean): unknown;
}

/** vertices that are wholly a foot's and lie on the floor at rest: what must not slide */
function soles(lab: Lab): number[] {
  const b = lab.body, out: number[] = [];
  for (let v = 0; v < b.n; v++) {
    if (b.rest[v * 3 + 1] > 0.008) continue;
    let w = 0;
    for (let k = 0; k < 4; k++) if (b.wIdx[v * 4 + k] === 3 || b.wIdx[v * 4 + k] === 6) w += b.wVal[v * 4 + k];
    if (w > 0.999) out.push(v);
  }
  return out;
}

/** how far the sole of a foot is from where it stands at rest, at most (mm) */
function slide(lab: Lab, sole: number[], side: number): number {
  const b = lab.body;
  let mx = 0;
  for (const v of sole) {
    if (b.sideOf[v] !== side) continue;
    const d = Math.hypot(b.pos[v * 3] - b.rest[v * 3], b.pos[v * 3 + 1] - b.rest[v * 3 + 1], b.pos[v * 3 + 2] - b.rest[v * 3 + 2]);
    if (d > mx) mx = d;
  }
  return mx * 1000;
}

/** the lowest vertex of the figure, over the floor (mm; negative: through it) */
function lowest(lab: Lab): number {
  const b = lab.body;
  let lo = 1e9;
  // (the last of the vertices are the back seam's, one to a row: below the hips they are in no
  // triangle, and stand where nothing is)
  const seam = b.n - (b.rowOf[b.n - 1] + 1);
  for (let v = 0; v < b.n; v++) {
    if (v >= seam && b.rest[v * 3 + 1] < 0.7) continue;
    if (b.pos[v * 3 + 1] < lo) lo = b.pos[v * 3 + 1];
  }
  return (lo - lab.balance.floor) * 1000;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/** lift a leg and put it down again: how far the foot that stands slides, and whether anything goes through the floor */
export function liftCheck(lab: Lab) {
  const sole = soles(lab);
  lab.pose.reset();
  lab.bodyStep(90);
  const out: Record<string, number | string> = {};
  let worstSlide = 0, worstLow = 1e9, at = '';
  const look = (side: number, tag: string) => {
    lab.bodyStep(1);
    worstSlide = Math.max(worstSlide, slide(lab, sole, 1 - side));
    const lo = lowest(lab);
    if (lo < worstLow) { worstLow = lo; at = tag; }
  };
  for (const side of [1, 0]) {
    for (const [flex, knee, abd] of [[0.9, 1.2, 0], [0.4, 0, 0.5], [-0.4, 0.9, 0], [1.6, 2.0, 0.2]]) {
      lab.setPose(side, { flex, knee, abd });
      for (let i = 0; i < 120; i++) look(side, `side ${side} up to flex ${flex} knee ${knee} abd ${abd} step ${i}`);
      lab.setPose(side, { flex: 0, knee: 0, abd: 0, twist: 0 });
      for (let i = 0; i < 120; i++) look(side, `side ${side} down from flex ${flex} knee ${knee} abd ${abd} step ${i}`);
    }
  }
  out.supportSlideMm = r2(worstSlide);
  out.lowestMm = r2(worstLow);
  out.lowestAt = at;
  out.restSlideMm = r2(Math.max(slide(lab, sole, 0), slide(lab, sole, 1)));
  lab.tick(30);
  return out;
}

/** every way a leg can be posed, and the ways between: nothing goes through the floor */
export function floorCheck(lab: Lab) {
  lab.pose.reset();
  lab.bodyStep(60);
  let worst = 1e9, at = '';
  const poses: number[][] = [];
  for (const flex of [-0.5, -0.2, 0, 0.3, 0.9, 1.5, 2.05]) {
    for (const abd of [-0.16, 0, 0.3, 0.95]) {
      for (const knee of [0, 0.4, 1.2, 2.3]) {
        for (const twist of [-0.35, 0, 0.6]) poses.push([flex, abd, knee, twist]);
      }
    }
  }
  for (let k = 0; k < poses.length; k++) {
    const [flex, abd, knee, twist] = poses[k];
    const side = k & 1;
    lab.setPose(side, { flex, abd, knee, twist });
    lab.setPose(1 - side, { flex: 0, abd: 0, knee: 0, twist: 0 });
    for (let i = 0; i < 24; i++) {
      lab.bodyStep(1);
      const lo = lowest(lab);
      if (lo < worst) { worst = lo; at = `side ${side} flex ${flex} abd ${abd} knee ${knee} twist ${twist} step ${i}`; }
    }
  }
  lab.pose.reset();
  lab.bodyStep(90);
  lab.tick(30);
  return { poses: poses.length, lowestMm: r2(worst), at };
}

/**
 * Pinch the tights on the thigh and pull: how far the body gives under the hand, and whether it
 * shakes (the largest change of its speed from one step to the next, as an acceleration).
 */
export function pullCheck(lab: Lab, x0 = 425, y0 = 600, x1 = 560, y1 = 610) {
  lab.pose.reset();
  lab.tick(90);
  const b = lab.body;
  lab.pointer.tool = 'tear';
  lab.grabDrag(x0, y0, x0 + 1, y0, 2, 0, false);
  const v = lab.hos.pinch.vertex;
  const cv = lab.stage.renderer.domElement;
  const ev = (type: string, x: number, y: number) => cv.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 7, pointerType: 'mouse', bubbles: true }));
  // (the hand is taken off again, or the pointer would go on turning the view for whoever comes next)
  if (v < 0) { ev('pointerup', x0, y0); return { error: 'nothing grabbed: (x0, y0) is to be a point of the tights on the page as it is now' }; }
  const at0 = [b.pos[v * 3], b.pos[v * 3 + 1], b.pos[v * 3 + 2]];
  const track: number[] = [];
  const where = () => Math.hypot(b.pos[v * 3] - at0[0], b.pos[v * 3 + 1] - at0[1], b.pos[v * 3 + 2] - at0[2]) * 1000;
  // pull out over half a second, hold, let go
  for (let i = 1; i <= 30; i++) { ev('pointermove', x0 + ((x1 - x0) * i) / 30, y0 + ((y1 - y0) * i) / 30); lab.tick(1); track.push(where()); }
  for (let i = 0; i < 60; i++) { lab.tick(1); track.push(where()); }
  const held = track[track.length - 1], by = [...lab.hos.pinch.pull], pull = Math.hypot(...by) * 1000, holes = lab.hos.holeCount;
  const gave = [b.pos[v * 3] - at0[0], b.pos[v * 3 + 1] - at0[1], b.pos[v * 3 + 2] - at0[2]];
  const along = (gave[0] * by[0] + gave[1] * by[1] + gave[2] * by[2]) / ((Math.hypot(...gave) || 1) * (Math.hypot(...by) || 1));
  const knee = [lab.skel.leg[0].knee, lab.skel.leg[1].knee];
  ev('pointerup', x1, y1);
  for (let i = 0; i < 90; i++) { lab.tick(1); track.push(where()); }
  let jerk = 0, peak = 0, back = -1;
  for (let i = 2; i < track.length; i++) jerk = Math.max(jerk, Math.abs(track[i] - 2 * track[i - 1] + track[i - 2]));
  for (const t of track) peak = Math.max(peak, t);
  for (let i = 90; i < track.length; i++) if (back < 0 && track[i] < 0.1 * held) back = (i - 90) / 60;
  // ripple while it is held: the spread of the last half second of the hold
  let lo = 1e9, hi = -1e9;
  for (let i = 60; i < 90; i++) { lo = Math.min(lo, track[i]); hi = Math.max(hi, track[i]); }
  return {
    vertex: v, giveMm: r2(held), peakMm: r2(peak), pullMm: r2(pull), holes, along: r2(along),
    gave: gave.map((x) => r2(x * 1000)), by: by.map((x) => r2(x * 1000)), knee: knee.map((x) => r2(x)),
    rippleMm: r2(hi - lo), jerkMmPerStep2: r2(jerk), backIn_s: r2(back), endMm: r2(track[track.length - 1]),
  };
}

export function motionReport(lab: Lab) {
  // (the figure is not to stir by itself meanwhile, nor the page to drive how much it does)
  const alive = lab.balance.alive, life = lab.life?.on;
  if (lab.life) lab.life.on = false;
  lab.balance.alive = 0;
  const out = { lift: liftCheck(lab), floor: floorCheck(lab), pull: pullCheck(lab) };
  lab.balance.alive = alive;
  if (lab.life) lab.life.on = life!;
  return out;
}
