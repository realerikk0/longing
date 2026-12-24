// The end of the figure's forearm as the code has it (src/body/upperShape.ts), for pose.py, which
// lays the open end of the hand on it:
//
//   node scripts/run.mjs scripts/hand/forearm.ts > <work>/forearm.txt
//
// To be run, with what follows it, after every change to the forearm in upperShape.ts.
//
// Millimetres. A row for every 2 mm along the arm, from 60 before the wrist to the wrist itself,
// and in it how far the skin is out from the axis of the arm, every 5 degrees, from the side of the
// thumb (0) round by the back of the hand (90).
import { ARM_A, ARM_F, ARM_P, JOINT, sdfUpper } from '../../src/body/upperShape';

for (let along = -60; along <= 0; along += 2) {
  const row: string[] = [];
  for (let degrees = 0; degrees < 360; degrees += 5) {
    const a = (degrees * Math.PI) / 180;
    const off = (r: number): number => {
      const [x, y, z] = [0, 1, 2].map((k) => JOINT.wrist[k] + (ARM_A[k] * along) / 1000 + (ARM_F[k] * Math.cos(a) + ARM_P[k] * Math.sin(a)) * r);
      return sdfUpper(Math.abs(x), y, z);
    };
    let lo = 0, hi = 0.06;
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (off(m) < 0) lo = m; else hi = m; }
    row.push((lo * 1000).toFixed(3));
  }
  console.log(`${along}: ${row.join(' ')}`);
}
