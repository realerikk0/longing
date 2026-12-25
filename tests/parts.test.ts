// The parts that workers make at the start (src/body/makeParts.ts): the same as those the page
// would make itself, handed out once, and made on the page where no worker brings them.

import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MAKE } from '../src/body/parts';
import { KNOBS } from '../src/body/figure';
import type { Locks } from '../src/body/hairStrands';
import { makeParts } from '../src/body/makeParts';
import { PARTS, done, made } from '../src/body/prebuilt';
import { surfaceNet, type NetMesh } from '../src/body/surfaceNets';
import { Skinned } from '../src/body/upperBody';
import { skinNet, topNet, underNet } from '../src/body/upperMesh';
import { LAMP_AT, LAMP_TO, towardLamps } from '../src/render/lamps';

const same = (a: ArrayLike<number>, b: ArrayLike<number>) => { expect(a.length).toBe(b.length); let off = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) off++; expect(off).toBe(0); };

describe('parts made away from the page', () => {
  it('there is a maker for every part', () => {
    expect(Object.keys(MAKE).sort()).toEqual([...PARTS].sort());
  });
  it('a part is handed out once, and made on the spot where there is none', () => {
    done.set('x', 1);
    expect(made('x', () => 2)).toBe(1);
    expect(made('x', () => 2)).toBe(2);
  });
  it('without workers nothing is waited for', async () => {
    expect(typeof Worker).toBe('undefined');
    const parts = makeParts();
    await parts.begun;
    await parts(...PARTS);
    expect(done.size).toBe(0);
  });
  it('each can be waited for by its name, and none for ever', async () => {
    // (two workers that do nothing until they are told to)
    interface Crew { at: string; apart: boolean; gone: boolean; onmessage(e: unknown): void; onerror(): void }
    const crew: Crew[] = [], heard: string[] = [], turn = () => new Promise((ok) => { setTimeout(ok); });
    vi.stubGlobal('Worker', class implements Crew {
      at = ''; apart = true; gone = false;
      constructor() { crew.push(this); }
      onmessage() {}
      onerror() {}
      postMessage(m: { name: string; apart: boolean }) { this.at = m.name; this.apart = m.apart; }
      terminate() { this.gone = true; }
    });
    vi.stubGlobal('navigator', { hardwareConcurrency: 3 });
    const parts = makeParts();
    // the hair brings the mesh of its mass with it where there are so few of them: nobody waits for that by itself
    const rest = PARTS.filter((p) => p !== 'hair.net');
    expect(crew.map((w) => w.at)).toEqual(rest.slice(0, 2));
    expect(crew[0].apart).toBe(false);
    await parts('hair.net');
    // the page hears when both of them have what they need, and what they are at goes on
    let begun = false;
    void parts.begun.then(() => { begun = true; });
    crew[0].onmessage({ data: null });
    await turn();
    expect(begun).toBe(false);
    crew[1].onmessage({ data: null });
    await turn();
    expect(begun).toBe(true);
    expect(crew.map((w) => w.at)).toEqual(rest.slice(0, 2));
    for (const p of rest) void parts(p).then(() => { heard.push(p); });
    // one hands over what it has made while the other is still at the part that takes longest
    crew[1].onmessage({ data: { name: rest[1], part: 1 } });
    await turn();
    expect(heard).toEqual([rest[1]]);
    expect(crew[1].at).toBe(rest[2]);
    // it fails at the next one: that is not waited for any longer, and the other goes on with the rest
    crew[1].onerror();
    await turn();
    expect(heard).toEqual([rest[1], rest[2]]);
    expect(crew[1].gone).toBe(true);
    crew[0].onmessage({ data: { name: rest[0], part: 2 } });
    await turn();
    expect(heard).toEqual([rest[1], rest[2], rest[0]]);
    expect(crew[0].at).toBe(rest[3]);
    // and once nobody is left at work nothing is waited for
    crew[0].onerror();
    await parts(...PARTS);
    expect([...done.keys()]).toEqual([rest[1], rest[0]]);
    done.clear();
    // where there are many no more than five are put to work
    crew.length = 0;
    vi.stubGlobal('navigator', { hardwareConcurrency: 16 });
    makeParts();
    expect(crew.map((w) => w.at)).toEqual(PARTS.slice(0, 5));
    expect(crew[0].apart).toBe(true);
    // and where none can be made nothing is waited for either
    vi.stubGlobal('Worker', class { constructor() { throw new Error('no workers here'); } });
    const none = makeParts();
    await none.begun;
    await none(...PARTS);
    vi.unstubAllGlobals();
  });
  it('a worker hands over what it has made, and one that cannot says so in a way the page hears', async () => {
    let begun = 0;
    const sent: { name: string; part: unknown }[] = [], w = { postMessage: (m: { name: string; part: unknown } | null) => { if (m) sent.push(m); else if (!sent.length) begun++; }, onmessage: (_: unknown) => {} };
    vi.stubGlobal('self', w);
    vi.useFakeTimers();
    await import('../src/body/partWorker');
    w.onmessage({ data: { name: 'skin.hands', knobs: KNOBS } });
    await vi.dynamicImportSettled();
    expect(begun).toBe(1);
    expect(sent.map((m) => m.name)).toEqual(['skin.hands']);
    same((sent[0].part as NetMesh).pos, (MAKE['skin.hands']() as NetMesh).pos);
    // (which figure it is it knows only from the page)
    expect((globalThis as { __LONGING_FIGURE__?: unknown }).__LONGING_FIGURE__).toBe(KNOBS);
    // (it is told whether another sees to the mesh of the hair's mass)
    const hair = vi.spyOn(MAKE, 'hair').mockReturnValue(1);
    w.onmessage({ data: { name: 'hair', knobs: KNOBS, apart: false } });
    await vi.dynamicImportSettled();
    expect(hair).toHaveBeenCalledWith(false);
    expect(sent[1]).toEqual({ name: 'hair', part: 1 });
    hair.mockRestore();
    // (an error thrown there reaches `onerror` here; a promise that comes to nothing does not)
    w.onmessage({ data: { name: 'no such part', knobs: KNOBS } });
    await vi.dynamicImportSettled();
    expect(() => vi.runAllTimers()).toThrow();
    expect(sent).toHaveLength(2);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  it('the skin put together from them, with its bones, is the one the page would make', () => {
    const plain = new Skinned(skinNet());
    for (const p of ['skin.head', 'skin.chest', 'skin.hands'] as const) done.set(p, structuredClone(MAKE[p]()));
    const net = skinNet(), s = new Skinned(net);
    expect(done.size).toBe(0);
    expect(net.bones).toBeDefined();
    for (const k of ['rest', 'restN', 'indices', 'wIdx', 'wVal', 'arm'] as const) same(s[k], plain[k]);
  });
  it('and so are the skin under the top, and the top', () => {
    const u = MAKE.under() as NetMesh, t = MAKE.top() as { net: NetMesh; open: Float32Array };
    same(u.pos, underNet().pos);
    same(t.net.pos, topNet().pos);
    expect(t.open.length).toBe(t.net.n);
    for (const v of t.open) { expect(v).toBeGreaterThanOrEqual(0.3 - 1e-6); expect(v).toBeLessThanOrEqual(1 + 1e-6); }
  });
  it('the mesh of the mass of the hair is the same with its locks and without', () => {
    const bound = MAKE['hair.net']() as NetMesh, hair = MAKE.hair(false) as { locks: Locks; net: NetMesh };
    same(hair.net.pos, bound.pos);
    same(hair.net.indices, bound.indices);
    expect((MAKE.hair() as { net?: NetMesh }).net).toBeUndefined();
  }, 20000);
  it('the hair is lit from where the lamps stand', () => {
    Object.values(LAMP_AT).forEach((p, i) => {
      const d = new THREE.Vector3(...p).sub(new THREE.Vector3(...LAMP_TO)).normalize().toArray();
      d.forEach((v, k) => expect(towardLamps()[i][k]).toBeCloseTo(v, 12));
    });
  });
});

describe('the mesher', () => {
  it('leaves out no part of a surface, whatever it skips', () => {
    // a thin plate, a small ball beside it and a rod: things a coarse look could miss
    const f = (x: number, y: number, z: number) => Math.min(
      Math.hypot(Math.max(0, Math.abs(x) - 0.05), Math.max(0, Math.abs(y) - 0.0004), Math.max(0, Math.abs(z) - 0.05)) - 0.0022,
      Math.hypot(x - 0.02, y - 0.03, z) - 0.004,
      Math.hypot(x + 0.03, z - 0.01) - 0.003);
    const net = surfaceNet(f, { box: [-0.08, -0.06, -0.08, 0.08, 0.06, 0.08], h: 0.002 });
    let ball = 0, rod = 0, worst = 0;
    for (let v = 0; v < net.n; v++) {
      const x = net.pos[v * 3], y = net.pos[v * 3 + 1], z = net.pos[v * 3 + 2];
      worst = Math.max(worst, Math.abs(f(x, y, z)));
      if (Math.hypot(x - 0.02, y - 0.03, z) < 0.005) ball++;
      if (Math.hypot(x + 0.03, z - 0.01) < 0.004 && Math.abs(y) > 0.01) rod++;
    }
    expect(worst).toBeLessThan(0.0006);
    expect(ball).toBeGreaterThan(35);
    expect(rod).toBeGreaterThan(300);
    // closed, but for where the rod runs out of the box
    const count = new Map<number, number>();
    for (let t = 0; t < net.indices.length; t += 3) for (let k = 0; k < 3; k++) { const a = net.indices[t + k], b = net.indices[t + (k + 1) % 3], q = a < b ? a * net.n + b : b * net.n + a; count.set(q, (count.get(q) ?? 0) + 1); }
    let open = 0;
    for (const [q, c] of count) if (c === 1 && Math.abs(net.pos[Math.floor(q / net.n) * 3 + 1]) < 0.055) open++;
    expect(open).toBe(0);
  });
});
