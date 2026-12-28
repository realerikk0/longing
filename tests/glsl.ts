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

/** the words of the shading language (ES 3.00) and the functions it brings along */
const OWN = new Set(`if else for while do switch case default return break continue discard const in out inout uniform centroid flat smooth layout location precision
  highp mediump lowp invariant struct true false radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log exp2 log2 sqrt inversesqrt
  abs sign floor trunc round roundEven ceil fract mod modf min max clamp mix step smoothstep isnan isinf floatBitsToInt floatBitsToUint intBitsToFloat uintBitsToFloat
  packSnorm2x16 unpackSnorm2x16 packUnorm2x16 unpackUnorm2x16 packHalf2x16 unpackHalf2x16 length distance dot cross normalize faceforward reflect refract
  matrixCompMult outerProduct transpose determinant inverse lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual any all not dFdx dFdy fwidth textureSize
  texture textureProj textureLod textureOffset texelFetch texelFetchOffset textureProjOffset textureLodOffset textureProjLod textureProjLodOffset textureGrad
  textureGradOffset textureProjGrad textureProjGradOffset`.split(/\s+/));
const TYPE = /^(void|float|u?int|bool|[iub]?vec[234]|mat[234](x[234])?|[iu]?sampler(2D|3D|Cube|2DArray)|sampler(2D|Cube|2DArray)Shadow)$/;
const split = (line: string): string[] => line.match(/0x[\da-f]+u?|(\d+\.?\d*|\.\d+)(e[-+]?\d+)?[uf]?|\w+|\S/gi) ?? [];

/**
 * A shader word by word as the card takes it: only what stands under an #if that holds, and in the place of a #define
 * what it stands for. An #if that nobody can answer is left standing as one word: other than in C, a name that is not
 * defined, or defined as nothing, is no 0 there, and the card refuses the program.
 */
export function taken(glsl: string): string[] {
  const macros = new Map([['GL_ES', ['1']], ['__VERSION__', ['300']]]), ifs: { outer: boolean; done: boolean }[] = [], out: string[] = [];
  let on = true;
  const holds = (test: string) => {
    let asks = test.replace(/defined\s*(?:\(\s*(\w+)\s*\)|(\w+))/g, (_, a, b) => String(macros.has(a ?? b)));
    // (one name may stand for another)
    for (let n = 0; n < 9; n++) asks = asks.replace(/\b[a-z_]\w*/gi, (w) => macros.get(w)?.join(' ') || w);
    try { return Boolean(new Function(`return ${asks};`)()); } catch { out.push(`#if ${test}`); return false; }
  };
  const say = (w: string, within: string[] = []) => {
    const stands = within.includes(w) ? undefined : macros.get(w);
    if (stands) for (const s of stands) say(s, [...within, w]);
    else out.push(w);
  };
  for (const line of glsl.replace(/\/\*[^]*?\*\/|\/\/.*/g, ' ').split('\n')) {
    const [, order, rest] = /^\s*#\s*(\w+)\s*(.*?)\s*$/.exec(line) ?? [];
    if (order === undefined) { if (on) for (const w of split(line)) say(w); }
    else if (/^if/.test(order)) ifs.push({ outer: on, done: on = on && (order === 'if' ? holds(rest) : macros.has(rest) === (order === 'ifdef')) });
    else if (/^(el|endif)/.test(order) && ifs.length === 0) out.push(`#${order}`);
    else if (/^el/.test(order)) { const now = ifs[ifs.length - 1]; on = now.outer && !now.done && (order === 'else' || holds(rest)); now.done ||= on; }
    else if (order === 'endif') on = ifs.pop()!.outer;
    else if (on && order === 'undef') macros.delete(rest);
    else if (on && order === 'define') {
      // (what is handed to it in brackets is read where that stands: here only the words of its own are wanted)
      const [, name, args = '', stands] = /^(\w+)(?:\(([^)]*)\))?\s*(.*)$/.exec(rest)!, handed = split(args);
      macros.set(name, split(stands).filter((w) => !handed.includes(w)));
    }
  }
  if (ifs.length > 0) out.push('#if');
  return out;
}

/**
 * The names a shader uses where nothing has declared them (and an #if nobody can answer, and a brace or an #if without
 * its other half). The card refuses such a program, and what it was to draw is simply not there; in Node there is no
 * card that would say so.
 *
 * It is no compiler. It does not see: a part of a struct that is not there, the count of a loop used after the loop, a
 * name used in its own first value, what the language has for one of the two shaders alone, a call with the wrong
 * arguments. And it knows less than a card takes: blocks of uniforms, a struct and its variable declared in one go,
 * macros that declare something or go over several lines, a division in an #if. (The page has none of these.)
 */
export function undeclared(glsl: string): string[] {
  const t = taken(glsl), scopes = [new Set<string>()], types = new Set<string>(), missing = new Set<string>();
  const type = (w = '') => TYPE.test(w) || types.has(w), name = (w = '') => /^[a-z_]/i.test(w) && !type(w) && !OWN.has(w) && !w.startsWith('gl_');
  // (how many brackets are open; at how many a comma goes on to the next of what is being declared; whether the words are those between the name of a function and its body)
  let open = 0, list = -1, head = false;
  for (let i = 0; i < t.length; i++) {
    const w = t[i], here = scopes[scopes.length - 1];
    if (/^#./.test(w)) missing.add(w);
    else if (w === '{') { if (!head) scopes.push(new Set()); head = false; }
    else if (w === '}') { if (scopes.length > 1) scopes.pop(); else missing.add(w); }
    else if (w === '(' || w === '[') open++;
    else if (w === ')' || w === ']') { if (list === open--) list = -1; }
    else if (w === ';') { if (head) scopes.pop(); head = false; list = -1; }
    else if (w === ',') { if (list === open && name(t[i + 1])) here.add(t[++i]); }
    else if (w === '.') i++;
    else if (w === 'struct') types.add(t[++i]);
    else if (type(w)) {
      const at = t[i + 1] === '[' ? t.indexOf(']', i) + 1 : i + 1;
      if (!name(t[at])) continue;
      here.add(t[i = at]);
      if (t[i + 1] === '(') { scopes.push(new Set()); head = true; } else list = open;
    } else if (name(w) && !scopes.some((s) => s.has(w))) missing.add(w);
  }
  if (scopes.length > 1) missing.add('{');
  return [...missing];
}

/**
 * What the pixels of a program ask for (a varying) and the corners do not hand on, or hand on as something else:
 * the card does not join two such shaders, and what they were to draw is not there either.
 */
export function unhanded(vertex: string, fragment: string): string[] {
  const [corner, pixel] = [vertex, fragment].map((s) => taken(s).join(' '));
  const kinds = (words: string, way: string) => new Map([...words.matchAll(new RegExp(`\\b${way}(?: \\w+p)? (\\w+) ([^;()=]+) ;`, 'g'))]
    .flatMap(([, type, names]) => names.split(' , ').map((n): [string, string] => [n.split(' ')[0], n.replace(/^\w+/, type)])));
  const given = kinds(corner, 'out');
  // (one that is declared and never used may be missing)
  return [...kinds(pixel, 'in')].filter(([name, kind]) => given.get(name) !== kind && pixel.split(new RegExp(`\\b${name}\\b`)).length > 2).map(([name]) => name);
}
