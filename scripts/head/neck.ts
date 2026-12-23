// The neck of the figure as the code has it (src/body/upperShape.ts), for fit.py, which lays the
// lower edge of the head on it:
//
//   node scripts/run.mjs scripts/head/neck.ts > <work>/neck.txt
//
// To be run, with what follows it, after every change to the neck in upperShape.ts.
//
// Millimetres in the frame of the head (src/body/headShape.ts). A row for every 5 of height, and
// in it how far the skin is out from the line at z = -21, every 15 degrees from the front to the back.
import { HEAD } from '../../src/body/headShape';
import { neckDist } from '../../src/body/upperShape';

const S = HEAD.s;
/** how far a place is from the neck: its height, how far out from the line it is, and which way */
const off = (y: number, r: number, angle: number): number =>
  neckDist(r * Math.sin(angle) * S, HEAD.y0 + y * S, HEAD.z0 + (r * Math.cos(angle) - 0.021) * S);

for (let y = -75; y <= 60; y += 5) {
  const row: string[] = [];
  for (let degrees = 0; degrees <= 180; degrees += 15) {
    const angle = (degrees * Math.PI) / 180;
    // outward until it is out of the skin, and then in between
    let hi = 0.01;
    while (hi < 0.2 && off(y / 1000, hi, angle) <= 0) hi += 0.002;
    let lo = hi - 0.002;
    for (let i = 0; i < 24; i++) {
      const m = (lo + hi) / 2;
      if (off(y / 1000, m, angle) < 0) lo = m; else hi = m;
    }
    row.push((lo * 1000).toFixed(1));
  }
  console.log(`${y}: ${row.join(' ')}`);
}
