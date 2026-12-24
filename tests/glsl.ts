/** the arguments of every call of a function in the text of a shader, parted at the commas that stand in no bracket of their own */
function calls(glsl: string, name: string): string[][] {
  const found: string[][] = [];
  for (const m of glsl.matchAll(new RegExp(`\\b${name}\\(`, 'g'))) {
    const args = [''];
    let deep = 1;
    for (let i = m.index + m[0].length; i < glsl.length && deep > 0; i++) {
      const c = glsl[i];
      deep += c === '(' || c === '[' ? 1 : c === ')' || c === ']' ? -1 : 0;
      if (deep === 0) found.push(args.map((a) => a.trim()));
      else if (c === ',' && deep === 1) args.push('');
      else args[args.length - 1] += c;
    }
  }
  return found;
}

/** the least and the most of something, for a vector of each of its parts */
type Span = [number, number][];
const widest = (a?: Span, b?: Span): Span | undefined => a && b && Array.from({ length: Math.max(a.length, b.length) }, (_, i) => { const p = a[i % a.length], q = b[i % b.length]; return [Math.min(p[0], q[0]), Math.max(p[1], q[1])]; });
/** the arguments of `name`, if all of an expression is one call of it */
function callOf(e: string, name: string): string[] | undefined {
  if (!e.startsWith(`${name}(`)) return undefined;
  for (let i = name.length, deep = 0; i < e.length; i++) {
    deep += e[i] === '(' ? 1 : e[i] === ')' ? -1 : 0;
    if (deep === 0) return i === e.length - 1 ? calls(e, name)[0] : undefined;
  }
  return undefined;
}

/** between which numbers an expression lies, as far as its text tells: a number, a vector of numbers, one of two such, and what lies between two of them */
function span(e: string): Span | undefined {
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(e)) return [[Number(e), Number(e)]];
  const either = /^\w+ \? ([^?:]+) : ([^?:]+)$/.exec(e);
  if (either) return widest(span(either[1]), span(either[2]));
  const mix = callOf(e, 'mix');
  if (mix) return widest(span(mix[0]), span(mix[1]));
  const parts = (callOf(e, 'vec2') ?? callOf(e, 'vec3') ?? callOf(e, 'vec4'))?.map(span);
  return parts?.every((p) => p?.length === 1) ? parts.map((p) => p![0]) : undefined;
}

/** whether one edge lies under the other wherever they are; undefined if the text does not tell */
function ordered(from: string, to: string): boolean | undefined {
  // (two that go from one value to another by the same measure are compared at both its ends)
  const a = callOf(from, 'mix'), b = callOf(to, 'mix');
  if (a && b && a[2] === b[2]) { const ends = [ordered(a[0], b[0]), ordered(a[1], b[1])]; return ends.includes(undefined) ? undefined : ends[0]! && ends[1]!; }
  const p = span(from), q = span(to);
  return p && q && Array.from({ length: Math.max(p.length, q.length) }, (_, i) => p[i % p.length][1] < q[i % q.length][0]).every(Boolean);
}
const steps = (glsl: string, is: boolean | undefined) => [...new Set(calls(glsl, 'smoothstep').filter((a) => a.length === 3 && ordered(a[0], a[1]) === is).map(([from, to]) => `${from}, ${to}`))];

/**
 * The edges of every smoothstep of a shader that stand the wrong way round. With the upper one first the
 * language leaves open what comes out, and not every graphics card has to make the same of it.
 */
export const turned = (glsl: string): string[] => steps(glsl, false);
/** and those of which the text does not tell: somebody has to look at each of them */
export const untold = (glsl: string): string[] => steps(glsl, undefined);
