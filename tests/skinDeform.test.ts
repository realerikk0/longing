import { MathUtils, Vector3 } from 'three';
import * as AST from 'three/addons/transpiler/AST.js';
import GLSLDecoder from 'three/addons/transpiler/GLSLDecoder.js';
import { describe, expect, it } from 'vitest';
import { Balance } from '../src/body/balance';
import { BodyMesh } from '../src/body/bodyMesh';
import { H } from '../src/body/figure';
import { Flesh } from '../src/body/flesh';
import { PoseController } from '../src/body/ik';
import { B } from '../src/body/sdf';
import { Skeleton } from '../src/body/skeleton';
import { SKIN_DEFORM } from '../src/render/skinDeform';

// Run the actual slope expressions in Node, with the screen derivatives supplied by
// the test. Three's GLSL decoder lets us test the shader without a second polar solver.
const main = new GLSLDecoder().parse('void main() {' + SKIN_DEFORM + '}').body[0] as AST.FunctionDeclaration;
const x = new Vector3(1, 0, 0), y = new Vector3(0, 1, 0);

function deform(rX: Vector3, rY: Vector3, sX: Vector3, sY: Vector3) {
  type Value = Vector3 | number;
  const vars: Record<string, Value> = { rX, rY, sX, sY, skGrad: x, skGradM: y, uRelief: 1, skDeep: 1 };
  function value(node: AST.Statement): Value {
    if (node instanceof AST.Number) return Number(node.value);
    if (node instanceof AST.Accessor) return vars[node.property];
    if (node instanceof AST.FunctionCall) {
      const [a, b, c] = node.params.map(value);
      const { min, max, sqrt } = Math;
      switch (node.name) {
        case 'dot': return (a as Vector3).dot(b as Vector3);
        case 'cross': return new Vector3().crossVectors(a as Vector3, b as Vector3);
        case 'length': return (a as Vector3).length();
        case 'inverseSqrt': return 1 / sqrt(+a);
        case 'min': return min(+a, +b);
        case 'max': return max(+a, +b);
        case 'clamp': return MathUtils.clamp(+a, +b, +c);
        case 'smoothstep': return MathUtils.smoothstep(+c, +a, +b);
      }
    }
    if (node instanceof AST.Operator) {
      const a = value(node.left), b = value(node.right);
      switch (node.type) {
        case '+': return a instanceof Vector3 ? a.clone().add(b as Vector3) : a + +b;
        case '-': return a instanceof Vector3 ? a.clone().sub(b as Vector3) : a - +b;
        case '/': return a instanceof Vector3 ? a.clone().divideScalar(+b) : a / +b;
        case '*':
          if (a instanceof Vector3) return a.clone().multiplyScalar(+b);
          return b instanceof Vector3 ? b.clone().multiplyScalar(a) : a * b;
      }
    }
    throw new Error('unhandled skin deformation expression');
  }
  for (const line of main.body) {
    if (line instanceof AST.Comment) continue;
    if (!(line instanceof AST.VariableDeclaration)) throw new Error('expected a declaration');
    for (let v: AST.VariableDeclaration | null = line; v; v = v.next) vars[v.name] ??= value(v.value);
  }
  return { micro: vars.gMicro as Vector3, meso: vars.gMeso as Vector3 };
}

describe('skin relief on a moving surface', () => {
  it('rotates a slope by the polar angle of a simple shear, also from the other side', () => {
    // J = [[1, 1], [0, 1]], area unchanged, angle atan2(-1, 2).
    const turnX = new Vector3(2, -1, 0).normalize(), turnY = new Vector3(1, 2, 0).normalize();
    const shear = new Vector3(1, 1, 0);
    for (const result of [deform(x, y, x, shear), deform(y, x, shear, x)]) {
      expect(result.micro.distanceTo(turnX)).toBeLessThan(1e-7);
      expect(result.meso.distanceTo(turnY)).toBeLessThan(1e-7);
    }
  });

  it('flattens stretched skin, deepens compressed folds only and fades singular footprints', () => {
    const stretched = deform(x, y, x, new Vector3(0, 4, 0));
    expect(stretched.micro.length()).toBeCloseTo(0.6);
    expect(stretched.meso.length()).toBeCloseTo(0.6);
    const folded = deform(x, y, x, new Vector3(0, 0.1, 0));
    expect(folded.micro.length()).toBeCloseTo(1);
    expect(folded.meso.length()).toBeCloseTo(1.18);
    for (const edge of [new Vector3(), x, new Vector3(1, 1e-7, 0)]) {
      for (const result of [deform(edge, x, x, y), deform(x, y, edge, x)]) {
        expect(result.micro.length()).toBe(0);
        expect(result.meso.length()).toBe(0);
      }
    }
  });

  it('keeps the same slope on a deeply flexed knee when the screen axes change', () => {
    const body = new BodyMesh(), skel = new Skeleton();
    const pose = new PoseController(skel), balance = new Balance(skel, body);
    balance.alive = 0;
    balance.aim = pose.target;
    body.flesh = new Flesh(body);
    Object.assign(pose.target[1], { flex: 2, knee: 2 });
    for (let n = 0; n < 90; n++) {
      pose.update(1 / 60);
      balance.update(1 / 60);
      body.flesh.breath = balance.breath;
      skel.update();
      body.skin(skel);
    }

    const knee = new Vector3().fromArray(skel.o, 3 * B.SHIN_R);
    const cameras = [[0, 1.535], [0.85, 1.15]].map(([az, pol]) => {
      const dir = new Vector3().setFromSphericalCoords(1, pol, az);
      const right = new Vector3().crossVectors(y, dir).normalize();
      return { eye: knee.clone().addScaledVector(dir, 1.55), dir, up: dir.clone().cross(right), right };
    });
    const { indices, rMap, rest, pos } = body;
    const at = (p: Float32Array, i: number) => new Vector3().fromArray(p, 3 * rMap[indices[i]]);
    let tested = 0, worst = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const r = at(rest, i);
      if (body.sideOf[rMap[indices[i]]] !== 1 || Math.abs(r.y - H.patella) > 0.04) continue;
      const u = at(rest, i + 1).sub(r), v = at(rest, i + 2).sub(r);
      if (new Vector3().crossVectors(u, v).normalize().z < 0.8) continue;
      const p = at(pos, i), U = at(pos, i + 1).sub(p), V = at(pos, i + 2).sub(p);
      const normal = new Vector3().crossVectors(U, V).normalize();
      const [a, b] = cameras.map(({ eye, dir, up, right }) => {
        const ray = eye.clone().sub(p).normalize();
        if (ray.dot(normal) < 0.25) return null;
        // Invert the perspective projection's two derivatives on this triangle.
        // The common determinant and focal length cancel when normalising the frame.
        const proj = (axis: Vector3) => axis.clone().addScaledVector(dir, -axis.dot(ray) / dir.dot(ray));
        const dx = proj(up), dy = proj(right).negate();
        const grad = (A: Vector3, B: Vector3, axis: Vector3) =>
          A.clone().multiplyScalar(V.dot(axis)).addScaledVector(B, -U.dot(axis));
        return deform(grad(u, v, dx), grad(u, v, dy), grad(U, V, dx), grad(U, V, dy));
      });
      if (!a || !b) continue;
      expect(a.micro.length()).toBeGreaterThan(0.45);
      worst = Math.max(worst, a.micro.distanceTo(b.micro), a.meso.distanceTo(b.meso));
      tested++;
    }
    expect(tested).toBeGreaterThan(70);
    expect(worst).toBeLessThan(1e-6);
  });
});
