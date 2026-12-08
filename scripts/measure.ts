// Print the anthropometric report of the body:
//   node scripts/run.mjs scripts/measure.ts            the default figure
//   node scripts/run.mjs scripts/measure.ts ideal      a preset of body/figure.ts
//   node scripts/run.mjs scripts/measure.ts '{"slim":0.96}'   single knobs
const arg = process.argv[3];
if (arg) (globalThis as { __LONGING_FIGURE__?: unknown }).__LONGING_FIGURE__ = arg.startsWith('{') ? JSON.parse(arg) : arg;
const t0 = performance.now();
const { formatReport, measureFigure } = await import('../src/dev/measure');
const { H, KNOBS } = await import('../src/body/figure');
const m = measureFigure();
console.log(formatReport(m));
console.log(`knobs ${JSON.stringify(KNOBS)}  equivalent stature ${(H.stature * 100).toFixed(1)} cm  (${(performance.now() - t0).toFixed(0)} ms)`);
if (m.rows.some((r) => !r.ok)) process.exitCode = 1;
