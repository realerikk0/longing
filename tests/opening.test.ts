// Holds what the page shows while it opens to what it shows then. The backdrop that its styles paint has to be the
// one the stage draws, so that nothing but the figure and the controls comes up; and it has to lie over the canvas
// until something is drawn on that, and to be there as soon as the page is.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BG_FRAG, Stage } from '../src/render/renderer';

// (the page itself cannot be loaded without a browser: its words are looked at)
const read = (file: string): string => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const plain = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
const page = read('index.html').replace(/<!--[^]*?-->/g, '');

/** the rules that the page brings itself: the block that a rule stands in, its selector, and what it says */
const rules: string[][] = [];
let block = '';
for (const [, opens, selector, says] of plain(/<style>([^]*?)<\/style>/.exec(page)![1]).matchAll(/(@(?!property)[^{}]*)\{|([^{}]*)\{([^{}]*)\}|\}/g)) {
  if (selector === undefined) block = opens ?? '';
  else rules.push([block, selector.trim(), says.trim()]);
}
/** what is said of a selector: in one rule only (of those that speak of `about`), and for windows of every size */
function rule(selector: string, about = ''): string {
  const at = rules.filter((r) => r[1] === selector && r[2].includes(about));
  expect(at.map((r) => r[0]), `where ${selector} stands`).toEqual(['']);
  return at[0][2];
}
/** the numbers in a text that has to read like this one, word for word, where # stands for a number */
function numbers(text: string, like: string): number[] {
  const bare = (t: string) => t.replace(/\s+/g, '');
  const found = new RegExp(`^${bare(like).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/#(?![0-9a-f]{6})/g, '(-?\\d*\\.?\\d+)')}$`).exec(bare(text));
  if (!found) throw new Error(`The backdrop is not painted as this test knows it. The page has to follow the stage, and this test both. It reads\n${text}\nand not\n${like}`);
  return found.slice(1).map(Number);
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** the colour the stage draws at a place of the window, across and down from 0 to 1 (0 to 255; without its grain) */
const drawn = (() => {
  const [mx, my, wide, high, r0, g0, b0, r1, g1, b1, r2, g2, b2, a, b, c, d, dark, e, f] = numbers(plain(BG_FRAG.slice(BG_FRAG.indexOf('void main()'))), `
    void main() {
      vec2 p = vUv - vec2(#, #);
      p.x *= mix(1.0, uAspect, #);
      float r = length(p * vec2(1.0, #));
      vec3 inner = vec3(#, #, #);
      vec3 mid = vec3(#, #, #);
      vec3 outer = vec3(#, #, #);
      vec3 c = mix(inner, mid, smoothstep(#, #, r));
      c = mix(c, outer, smoothstep(#, #, r));
      c *= 1.0 - # * smoothstep(#, #, vUv.y);
      c += (hash(gl_FragCoord.xy) - 0.5) / 255.0 * 1.5;
      gl_FragColor = vec4(displayColor(c), 1.0);
    }`);
  return (x: number, y: number, shape: number) => {
    const r = Math.hypot((x - mx) * mix(1, shape, wide), (1 - y - my) * high);
    return [[r0, r1, r2], [g0, g1, g2], [b0, b1, b2]].map(([inner, mid, outer]) => 255 * mix(mix(inner, mid, step(a, b, r)), outer, step(c, d, r)) * (1 - dark * step(e, f, 1 - y)));
  };
})();

/** and the one the page paints there */
const painted = (() => {
  // (the stops are taken out of the rule: whatever is left of it has to read as below)
  const shades: number[][] = [], lights: number[][] = [];
  const take = (into: number[][]) => (_: string, ...found: string[]) => { into.push(found.slice(0, -2).map(Number)); return ''; };
  const rest = rule('#backdrop').replace(/(?:,\s*)?rgb\(0 0 0 \/ ([\d.]+)\) ([\d.]+)%/g, take(shades)).replace(/(?:,\s*)?rgb\((\d+) (\d+) (\d+)\) ([\d.]+)%/g, take(lights));
  // (a browser that cannot take the picture is left with the colour, which is why that has a line of its own)
  const [size, one, wide, high, mx, my] = numbers(rest, `
    position: fixed;
    inset: 0;
    pointer-events: none;
    --across: 100dvw;
    --down: 100dvh;
    background-color: #22313b;
    background-image:
      linear-gradient(),
      radial-gradient(ellipse calc(#% / (# + # * tan(atan2(var(--across), var(--down))))) #% at #% #%);`);
  /** the colour at `t` per cent of the way */
  const between = (stops: number[][], t: number) => {
    const k = stops.findIndex((s) => s.at(-1)! >= t), q = stops.at(k)!, p = stops[Math.max(0, k - 1)];
    const u = k < 1 ? 1 : (t - p.at(-1)!) / (q.at(-1)! - p.at(-1)!);
    return p.slice(0, -1).map((v, i) => mix(v, q[i], u));
  };
  return (x: number, y: number, shape: number) => {
    const t = 100 * Math.hypot((x - mx / 100) / (size / 100 / (one + wide * shape)), (y - my / 100) / (high / 100));
    return between(lights, t).map((v) => v * (1 - between(shades, 100 * y)[0]));
  };
})();

describe('the page while it opens', () => {
  it('shows the backdrop that the stage draws, in windows of every shape', () => {
    for (const shape of [0.46, 0.75, 1, 1.56, 1.78, 2.37]) {
      let most = 0;
      for (let y = 0; y <= 1; y += 0.02) for (let x = 0; x <= 1; x += 0.02) {
        const a = painted(x, y, shape), b = drawn(x, y, shape);
        for (let i = 0; i < 3; i++) most = Math.max(most, Math.abs(a[i] - b[i]));
      }
      // (of 255; the stage lays a grain of 1.5 over it)
      expect(most, `at a width of ${shape} heights`).toBeLessThan(1.3);
    }
    // (the sides of the window have to be lengths by name, for the browsers that take no two units together)
    for (const side of ['across', 'down']) expect(rule(`@property --${side}`)).toBe("syntax: '<length>'; inherits: false; initial-value: 1px;");
    // (and what the stage makes of a colour on its way to the screen is this, which displayColor undoes)
    expect(plain(read('src/render/renderer.ts'))).toContain('toneMapping = THREE.NeutralToneMapping;');
  });

  it('keeps it over the canvas and the controls until there is a picture', () => {
    // (it lies on top because it comes last, and the rule below finds it beside the canvas)
    expect(page).toMatch(/<canvas id="stage"[^>]*><\/canvas>\s*<div id="ui"[^>]*><\/div>\s*<div id="backdrop"[^>]*><\/div>/);
    // it goes when the stage says so, and fades: hidden any sooner, nothing would be seen of that
    const names: string[] = [];
    let lost = true;
    const appear = () => Stage.prototype.appear.call({ canvas: { classList: { add: (name: string) => names.push(name) } }, renderer: { getContext: () => ({ isContextLost: () => lost }) } } as unknown as Stage);
    appear();
    expect(names, 'without the graphics card').toEqual([]);
    lost = false;
    appear();
    expect(names).toHaveLength(1);
    expect(rule(`#stage.${names[0]} ~ #backdrop`, 'opacity: 0;')).toMatch(/\bvisibility: hidden; transition: opacity (0\.[1-9]\d*s)\b[^,;]*, visibility (?:0s )?\1;/);
    // the page asks for it once it has nothing left to wait for, and again when the card is given back
    const main = plain(read('src/main.ts'));
    expect(main.search(/\nstage\.appear\(\);/)).toBeGreaterThan(main.lastIndexOf('\nawait '));
    expect(main).toMatch(/'webglcontextrestored', \(\) => \{[^}]*\bstage\.appear\(\);/);
  });

  it('is not enlarged by two fingers before the script is there', () => {
    // (what a touch may do goes by all that lies around the place it falls on; with the script every touch is its own, and an enlarged page would stay so)
    expect(rule('html, body')).toMatch(/\btouch-action: none;/);
    // (what a browser paints beside the page is as dark from the start)
    expect(rule('html, body')).toMatch(/\bbackground: #22313b;/);
    expect(rule(':root')).toBe('color-scheme: dark;');
  });

  it('has it from the first moment on, and all other styles before the stage is made', () => {
    // (nothing is painted before every style sheet that the page names is there, nor before a script that is not a module has run)
    expect(page).not.toMatch(/<link\b[^>]*\bstylesheet\b|@import|<script(?![^>]*\btype="module")/);
    // (the stage goes by the size that its canvas has by then)
    const main = plain(read('src/main.ts')), given = main.indexOf('styles.textContent = css;');
    expect(given).toBeGreaterThan(0);
    expect(given).toBeLessThan(main.indexOf('new Stage('));
    expect(plain(read('src/ui/ui.css'))).not.toContain('#backdrop');
  });
});
