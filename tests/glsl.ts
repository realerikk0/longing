/**
 * Every smoothstep of a shader whose edges stand the wrong way round. With the upper one first the
 * language leaves open what comes out, and not every graphics card has to make the same of it.
 */
export const turned = (glsl: string): string[] =>
  [...glsl.matchAll(/\bsmoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)].filter((m) => Number(m[1]) >= Number(m[2])).map((m) => m[0]);
