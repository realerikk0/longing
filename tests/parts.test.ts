// The parts that workers make at the start (src/body/makeParts.ts): the same as those the page
// would make itself, handed out once, and made on the page where no worker brings them.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MAKE } from '../src/body/parts';
import { makeParts } from '../src/body/makeParts';
import { PARTS, done, made } from '../src/body/prebuilt';
import { surfaceNet, type NetMesh } from '../src/body/surfaceNets';
import { Skinned } from '../src/body/upperBody';
import { skinNet, skinPart, topNet, underNet } from '../src/body/upperMesh';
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
    await makeParts();
    expect(done.size).toBe(0);
  });
  it('the skin put together from them, with its bones, is the one the page would make', () => {
    const plain = new Skinned(skinNet());
    for (const p of ['skin.face', 'skin.back', 'skin.hands'] as const) done.set(p, structuredClone(MAKE[p]()));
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
