// Holds the camera to how it is meant to look at the figure: at the whole of it through the wide
// lens, at the head as a portrait is taken, from a good distance through a longer lens, with as much in the
// picture as the wide lens would show from nearer by; and to come nearer to what is pointed at.

import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHOD, UP } from '../src/body/figure';
import { HOME, OrbitCam } from '../src/interact/camera';
import { Pointer, type PointerHooks } from '../src/interact/pointer';
import type { RayPart } from '../src/render/rayTree';

/** a camera brought to look at a height from so far off, and what it shows */
function look(y: number, dist: number, pol = Math.PI / 2) {
  const eye = new THREE.PerspectiveCamera(30, 0.75, 0.05, 30), cam = new OrbitCam(eye);
  cam.jump(0, pol, dist, y);
  cam.update(1);
  eye.updateMatrixWorld();
  return { cam, eye, high: 2 * Math.tan((eye.fov * Math.PI) / 360) * eye.position.distanceTo(cam.target) };
}

describe('camera', () => {
  it('opens with the wide lens, from the distance of HOME', () => {
    const { eye, cam } = look(HOME.y, HOME.dist);
    expect(eye.fov).toBeCloseTo(30, 6);
    expect(cam.away).toBeCloseTo(HOME.dist, 6);
  });
  it('opens on all of her, from the top of the head to the toes, and from the height of her neck', () => {
    const { eye } = look(HOME.y, HOME.dist, HOME.pol), at = (y: number, z: number) => new THREE.Vector3(0, y, z).project(eye).y;
    // (from the middle of the picture up and down: 1 is its edge)
    // (she stands in her shoes: SHOD higher than the figure at rest)
    expect(at(UP.vertex + SHOD, 0)).toBeGreaterThan(0.80);
    expect(at(UP.vertex + SHOD, 0)).toBeLessThan(0.93);
    expect(at(0, 0.12)).toBeLessThan(-0.80);
    expect(at(0, 0.12)).toBeGreaterThan(-0.97);
    // (from lower down her face is seen from below, from higher up it is foreshortened)
    expect(eye.position.y).toBeGreaterThan(UP.acromion + SHOD);
    expect(eye.position.y).toBeLessThan(UP.chin + SHOD);
  });
  it('close to the head it stands back and shows as much as the wide lens would from nearer by', () => {
    for (const dist of [0.42, 0.62, 0.9, 1.4]) {
      const { cam, eye, high } = look(UP.chin + 0.09, dist);
      expect(cam.away).toBeGreaterThan(1.8);
      expect(eye.position.distanceTo(cam.target)).toBeCloseTo(cam.away, 6);
      expect(high).toBeCloseTo(2 * Math.tan(Math.PI / 12) * dist, 6);
    }
  });
  it('close to the legs and the skirt it is as near as it is asked to be', () => {
    for (const y of [0.1, 0.8, UP.bust]) expect(look(y, 0.5).cam.away).toBeCloseTo(0.5, 6);
  });
  it('goes over from the one to the other without a jump', () => {
    let last = look(UP.bust, 0.6).cam.away;
    for (let y = UP.bust; y < UP.vertex; y += 0.005) { const a = look(y, 0.6).cam.away; expect(a).toBeGreaterThanOrEqual(last - 1e-9); expect(a - last).toBeLessThan(0.06); last = a; }
  });
});

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** her middle, which the opening view looks at */
const MIDDLE = v3(0, HOME.y, 0);
/** places on her as she stands */
const EYES = UP.chin + 0.095, FACE = v3(0, EYES, 0.095), HAND = v3(0.225, 0.78, 0.12);
const STANDING = { face: FACE, crown: v3(0, UP.vertex - 0.008, 0.02), ear: v3(-0.075, EYES, 0), shoulder: v3(0.17, UP.acromion - 0.002, 0), chest: v3(0.05, UP.bust - 0.006, 0.12), hand: HAND, hip: v3(-0.15, 0.82, 0.05), knee: v3(0.065, 0.45, 0.05), toes: v3(0.07, 0.02, 0.14), hair: v3(0.03, 1.4, -0.14) };
/** and on a foot that has been lifted, before her, beside her and behind her */
const LIFTED = { before: v3(0.08, 0.75, 0.85), beside: v3(0.7, 0.7, 0.1), behind: v3(0.08, 0.55, -0.55) };
const views = [[0, HOME.pol], [0.9, 1.1], [Math.PI, 1.75], [-2.2, 1.3]];
/** no nearer and no further off than this */
const NEAR = 0.42, FAR = 4.6;
/** a notch of the wheel; so many of them lead from the opening view to the nearest and back again (18 on the figure of the database: the taller she is, the further off it opens) */
const NOTCH = Math.exp(0.12), ALL = Math.ceil(Math.log(HOME.dist / NEAR) / 0.12);

/** the opening view in a picture of this shape, seen from so far round and so high up */
function opening(aspect = 1.6, az = 0, pol = HOME.pol) {
  const eye = new THREE.PerspectiveCamera(30, aspect, 0.05, 30), cam = new OrbitCam(eye);
  cam.jump(az, pol, HOME.dist, HOME.y);
  cam.update(1);
  return {
    cam, eye,
    /** where a place is in the picture: from its middle to its edges it is 1 */
    seen: (p: THREE.Vector3) => { eye.updateMatrixWorld(); return p.clone().project(eye); },
    /** waits until it is where it has been asked to be */
    rest: () => { for (let i = 0; i < 4; i++) cam.update(1); },
  };
}

describe('held up off the floor', () => {
  it('she stays where she was in the picture, and what is pointed at on her comes nearer as it does when she stands', () => {
    const lift = 0.15;
    for (const [y, dist] of [[HOME.y, HOME.dist], [UP.chin + 0.09, 0.62], [0.5, 1.2]]) {
      const a = look(y, dist, HOME.pol), b = look(y, dist, HOME.pol);
      b.cam.lift = lift;
      expect(b.cam.update(1)).toBe(true);
      b.eye.updateMatrixWorld();
      // a place on her, as she stands and as she hangs, is seen at the same place
      for (const p of [[0, UP.vertex, 0], [0.2, 0.9, 0.05], [-0.1, 0.1, 0.1]]) {
        const stands = new THREE.Vector3(p[0], p[1], p[2]).project(a.eye), hangs = new THREE.Vector3(p[0], p[1] + lift, p[2]).project(b.eye);
        expect(hangs.x).toBeCloseTo(stands.x, 9);
        expect(hangs.y).toBeCloseTo(stands.y, 9);
      }
      expect(b.eye.fov).toBeCloseTo(a.eye.fov, 9);
      // and nothing more comes of it once it is there
      expect(b.cam.update(1)).toBe(false);
      // pointing at her knee and coming nearer leaves the same of her in the picture either way
      a.cam.zoom(0.7, new THREE.Vector3(0.09, 0.48, 0.03));
      b.cam.zoom(0.7, new THREE.Vector3(0.09, 0.48 + lift, 0.03));
      for (let i = 0; i < 200; i++) { a.cam.update(1 / 60); b.cam.update(1 / 60); }
      expect(b.cam.target.x).toBeCloseTo(a.cam.target.x, 9);
      expect(b.cam.target.y).toBeCloseTo(a.cam.target.y, 9);
      expect(b.cam.target.z).toBeCloseTo(a.cam.target.z, 9);
      expect(b.eye.position.y).toBeCloseTo(a.eye.position.y + lift, 9);
    }
  });
});

describe('let go wholly, lying where she fell', () => {
  it('she is looked at where she lies, from above the floor, and pointing at her there brings that nearer', () => {
    const sunk = -1.0, aside = [0.4, -0.3];
    for (const [y, dist] of [[HOME.y, HOME.dist], [UP.chin + 0.09, 0.62], [0.2, 1.2]]) {
      const b = look(y, dist, HOME.pol);
      b.cam.lift = sunk; b.cam.aside[0] = aside[0]; b.cam.aside[1] = aside[1];
      expect(b.cam.update(1)).toBe(true);
      b.eye.updateMatrixWorld();
      // what is in the middle of the picture is down by the floor, over where she has gone: no higher than a body lies
      const mid = new THREE.Vector3(0, 0, -1).unproject(b.eye), far = new THREE.Vector3(0, 0, 1).unproject(b.eye), t = (b.eye.position.y - 0.1) / (b.eye.position.y - far.y);
      const at = b.eye.position.clone().lerp(far, t);
      expect(mid.distanceTo(b.eye.position)).toBeGreaterThan(0);
      expect(b.eye.position.y).toBeGreaterThan(0.25);
      // (the line of sight comes down to the height of a body that lies within reach of where she is)
      expect(Math.hypot(at.x - aside[0], at.z - aside[1])).toBeLessThan(0.45);
      expect(b.cam.update(1)).toBe(false);
      // pointing at a place on her and coming nearer keeps what is looked at by her
      b.cam.zoom(0.7, new THREE.Vector3(aside[0] + 0.1, 0.08, aside[1]));
      for (let i = 0; i < 200; i++) b.cam.update(1 / 60);
      b.eye.updateMatrixWorld();
      const seen = new THREE.Vector3(aside[0] + 0.1, 0.08, aside[1]).project(b.eye);
      expect(Math.abs(seen.x)).toBeLessThan(1);
      expect(Math.abs(seen.y)).toBeLessThan(1);
    }
  });

  it('and as she sinks the picture goes over to that without a jump', () => {
    const b = look(HOME.y, HOME.dist, HOME.pol);
    let last = b.eye.position.clone(), jump = 0;
    for (let k = 0; k <= 100; k++) {
      b.cam.lift = -k / 100; b.cam.aside[0] = 0.3 * k / 100;
      b.cam.update(1 / 60);
      jump = Math.max(jump, b.eye.position.distanceTo(last));
      last = b.eye.position.clone();
    }
    expect(jump).toBeLessThan(0.03);
    // back on her feet, it is where it was
    b.cam.lift = 0; b.cam.aside[0] = 0;
    b.cam.update(1 / 60);
    const a = look(HOME.y, HOME.dist, HOME.pol);
    expect(b.eye.position.distanceTo(a.eye.position)).toBeLessThan(1e-9);
  });
});

describe('coming nearer to what is pointed at', () => {
  it('goes from the opening view straight to the face, which stays under the pointer, and over to the long lens without a jump', () => {
    const { cam, eye, seen, rest } = opening(), first = seen(FACE), ray = new THREE.Raycaster(), hit = v3(0, 0, 0);
    const before = new THREE.Plane(v3(0, 0, 1), -FACE.z), big = () => 1 / (Math.tan((eye.fov * Math.PI) / 360) * eye.position.distanceTo(FACE));
    let away = cam.away, size = big(), least = 9;
    for (let f = 0; f < 200; f++) {
      if (f < 6 * ALL && f % 6 === 0) cam.zoom(1 / NOTCH, FACE);
      cam.update(1 / 60);
      // (from where it was it goes no way but toward the middle, and no more than a tenth of the height of the picture)
      const s = seen(FACE);
      expect(Math.abs(s.x)).toBeLessThan(1e-6);
      expect(first.y - s.y).toBeGreaterThan(-0.005);
      expect(first.y - s.y).toBeLessThan(0.22);
      // what lies under the pointer is her face all the time
      ray.setFromCamera(new THREE.Vector2(first.x, first.y), eye);
      expect(ray.ray.intersectPlane(before, hit)!.distanceTo(FACE)).toBeLessThan(0.045);
      // it grows from picture to picture, and by a little each time; so does the way to her get shorter or longer
      expect(big()).toBeGreaterThan(size * 0.9999);
      expect(big()).toBeLessThan(size * 1.04);
      expect(Math.abs(cam.away / away - 1)).toBeLessThan(0.04);
      away = cam.away; size = big(); least = Math.min(least, away);
    }
    rest();
    expect(cam.dist).toBeCloseTo(NEAR, 5);
    expect(least).toBeGreaterThan(1.3);
    expect(cam.away).toBeCloseTo(1.9, 5);
    expect(eye.fov).toBeLessThan(7);
  });

  it('leaves every place on her where it is pointed at, but for a little toward the middle, from wherever she is seen', () => {
    for (const aspect of [1.6, 0.46]) for (const [az, pol] of views) for (const [name, p] of Object.entries({ ...STANDING, ...LIFTED })) {
      const { cam, seen, rest } = opening(aspect, az, pol), first = seen(p);
      for (let i = 0; i < ALL; i++) {
        cam.zoom(1 / NOTCH, p);
        rest();
        const s = seen(p), stays = (cam.dist / HOME.dist) ** 0.15;
        expect(Math.hypot(s.x - first.x * stays, s.y - first.y * stays), `${name}, from ${az} and ${pol}, at ${cam.dist}`).toBeLessThan(0.01);
      }
      expect(cam.dist).toBeCloseTo(NEAR, 5);
    }
  });

  it('comes nearer to the middle of the picture where nothing is pointed at', () => {
    const { cam, rest } = opening();
    for (let i = 1; i <= ALL; i++) {
      cam.zoom(1 / NOTCH);
      rest();
      expect(cam.target.distanceTo(MIDDLE)).toBe(0);
      expect(cam.dist).toBeCloseTo(Math.max(NEAR, HOME.dist / NOTCH ** i), 6);
      expect(cam.away).toBe(cam.dist);
    }
  });

  it('goes back the way it came, and is at the opening view when it is as far off as that', () => {
    for (const [az, pol] of views) for (const [name, p] of Object.entries({ ...STANDING, ...LIFTED })) for (const onHer of [true, false]) {
      const { cam, seen, rest } = opening(1.6, az, pol), way = [cam.target.clone()], what = `${name}, from ${az} and ${pol}, ${onHer ? 'on her' : 'beside her'}`;
      for (let i = 1; i < ALL; i++) { cam.zoom(1 / NOTCH, p); rest(); way.push(cam.target.clone()); }
      for (let i = ALL - 2; i >= 0; i--) {
        cam.zoom(NOTCH, onHer ? p : undefined);
        rest();
        const high = 2 * Math.tan(Math.PI / 12) * cam.dist, s = seen(p);
        // (over the background it looks at the same place until more of her has to be in the picture: that place stays in it)
        if (onHer) expect(cam.target.distanceTo(way[i]) / high, `${what}, at ${cam.dist}`).toBeLessThan(0.005);
        else expect(Math.max(Math.abs(s.x), Math.abs(s.y)), `${what}, at ${cam.dist}`).toBeLessThan(0.95);
      }
      expect(cam.dist).toBeCloseTo(HOME.dist, 5);
      expect(cam.target.distanceTo(MIDDLE), what).toBeLessThan(1e-5);
      // further off still, too
      for (let i = 0; i < 4; i++) { cam.zoom(NOTCH, onHer ? p : undefined); rest(); expect(cam.target.distanceTo(MIDDLE), what).toBeLessThan(1e-9); }
      expect(cam.dist).toBe(FAR);
    }
  });

  it('looks at nothing outside of her, and comes no nearer, goes no further off and tilts no more than it may, whatever is done', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, places = Object.values(STANDING);
    const { cam, eye, seen, rest } = opening();
    let onHer = 0;
    for (let i = 0; i < 4000; i++) {
      // (nothing can be pointed at but what is in the picture)
      const what = rnd(), shown = places.filter((q) => { const s = seen(q); return Math.max(Math.abs(s.x), Math.abs(s.y)) < 1; }), p = shown[Math.floor(rnd() * 1.4 * shown.length)];
      if (p && what < 0.7) onHer++;
      if (what < 0.7) cam.zoom(Math.exp((rnd() - 0.5) * (rnd() < 0.1 ? 8 : 0.6)), p);
      else if (what < 0.9) cam.rotate((rnd() - 0.5) * 400, (rnd() - 0.5) * 400);
      else cam.pan((rnd() - 0.5) * 300);
      rest();
      const t = cam.target;
      expect(Math.abs(t.x)).toBeLessThan(0.3);
      expect(Math.abs(t.z)).toBeLessThan(0.21);
      expect(t.y).toBeGreaterThanOrEqual(0.06);
      expect(t.y).toBeLessThanOrEqual(UP.vertex + 0.02);
      expect(cam.dist).toBeGreaterThanOrEqual(NEAR);
      expect(cam.dist).toBeLessThanOrEqual(FAR);
      expect(cam.pol).toBeGreaterThanOrEqual(0.75);
      expect(cam.pol).toBeLessThanOrEqual(1.9);
      // nor does it stand in her
      expect(Math.hypot(eye.position.x, eye.position.z)).toBeGreaterThan(NEAR * Math.sin(cam.pol) - 1e-6);
      expect(eye.position.distanceTo(t)).toBeCloseTo(cam.away, 6);
    }
    expect(onHer).toBeGreaterThan(1000);
  });

  it('comes to the same place whether the wheel is turned fast or slowly, and glides there', () => {
    for (const p of [FACE, HAND, undefined]) {
      const slow = opening(), fast = opening(), once = opening();
      for (let i = 0; i < ALL; i++) { slow.cam.zoom(1 / NOTCH, p); slow.rest(); fast.cam.zoom(1 / NOTCH, p); }
      once.cam.zoom(NOTCH ** -ALL, p);
      // (in a second and a half: at first by a fifth of the way in a sixtieth of a second, and never beyond the end)
      let last = HOME.dist;
      for (let i = 0; i < 90; i++) {
        fast.cam.update(1 / 60);
        if (i === 0) expect((HOME.dist - fast.cam.dist) / (HOME.dist - NEAR)).toBeCloseTo(1 - Math.exp(-0.2), 6);
        expect(fast.cam.dist).toBeLessThanOrEqual(last);
        expect(fast.cam.dist).toBeGreaterThanOrEqual(NEAR);
        last = fast.cam.dist;
      }
      once.rest();
      expect(fast.cam.target.distanceTo(slow.cam.target)).toBeLessThan(1e-3);
      expect(once.cam.target.distanceTo(slow.cam.target)).toBeLessThan(1e-3);
    }
  });

  it('goes round what it has come near to without losing it, without a jump and not through her', () => {
    for (const [name, p] of Object.entries({ hand: HAND, ...LIFTED })) for (const dist of [NEAR, 0.6, 1.1]) {
      const { cam, eye, seen, rest } = opening(), a = cam as unknown as { tDist: number };
      while (a.tDist > dist) cam.zoom(Math.max(1 / NOTCH, dist / a.tDist), p);
      rest();
      let away = cam.away;
      for (let i = 1; i <= 720; i++) {
        cam.jump((i * Math.PI) / 360, HOME.pol, cam.dist, cam.target.y, cam.target.x, cam.target.z);
        cam.update(1 / 60);
        const s = seen(p), what = `${name}, at ${dist}, from ${i / 2} degrees`;
        expect(Math.max(Math.abs(s.x), Math.abs(s.y)), what).toBeLessThan(0.95);
        expect(Math.abs(cam.away / away - 1), what).toBeLessThan(0.08);
        expect(Math.hypot(eye.position.x, eye.position.z), what).toBeGreaterThan(NEAR * Math.sin(HOME.pol) - 1e-6);
        away = cam.away;
      }
    }
  });

  it('leaves where it has been moved up or down by hand little by little', () => {
    const { cam, rest } = opening();
    cam.pan(170);
    rest();
    let off = cam.target.y - HOME.y;
    expect(off).toBeGreaterThan(0.6);
    for (let i = 0; i < 6; i++) {
      cam.zoom(NOTCH);
      rest();
      const now = cam.target.y - HOME.y;
      expect(now / off).toBeGreaterThan(0.55);
      expect(now / off).toBeLessThan(0.7);
      off = now;
    }
  });

  it('is brought back to the opening view from everywhere', () => {
    const { cam, rest } = opening();
    cam.rotate(300, -80);
    for (let i = 0; i < ALL; i++) cam.zoom(1 / NOTCH, HAND);
    rest();
    expect(cam.target.distanceTo(HAND)).toBeLessThan(0.1);
    cam.reset();
    rest();
    expect(cam.target.distanceTo(MIDDLE)).toBe(0);
    expect(cam.dist).toBe(HOME.dist);
    expect(cam.pol).toBe(HOME.pol);
    expect(Math.sin(cam.az)).toBeCloseTo(0, 9);
  });
});

/** a box about a place, so far to each side: as triangles, like all that is shown */
function box(p: THREE.Vector3, a: number, b: number, c: number): RayPart {
  const g = new THREE.BoxGeometry(2 * a, 2 * b, 2 * c).translate(p.x, p.y, p.z), index = g.index!.array;
  return { pos: g.attributes.position.array as Float32Array, index, count: index.length };
}

/** as much of the page as the camera has to do with: a picture so many pixels wide and high, the pointer on it, and boxes for her head and a hand */
function page(W: number, H: number) {
  const { cam, eye, seen, rest } = opening(W / H), on: Record<string, (e: object) => void> = {};
  const canvas = {
    addEventListener: (type: string, f: (e: object) => void) => { on[type] = f; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: W, height: H }),
    setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false,
  } as unknown as HTMLCanvasElement;
  const parts = [box(v3(0, EYES, 0), 0.07, 0.11, 0.09), box(v3(0.21, 0.76, 0.08), 0.02, 0.08, 0.04)];
  let looked = 0;
  const hooks: PointerHooks = { firstGesture() {}, beforeGrab() {}, afterGrab() {}, cursor() {}, touch() {}, letGo() {}, over() {}, figure: () => { looked++; return parts; } };
  // (there is nothing to take hold of here: every finger turns the view)
  const nothing = { pos: new Float32Array(9), cellCorner: new Int32Array(0), cc: new Int32Array(0), nCells: 0, alive: [], boneOf: () => 0 } as never;
  eye.updateMatrixWorld();
  new Pointer(canvas, eye, cam, nothing, {} as never, nothing, {} as never, hooks);
  return {
    cam, eye, rest,
    /** where a place is seen, pixels */
    px: (p: THREE.Vector3) => { const s = seen(p); return [((s.x + 1) / 2) * W, ((1 - s.y) / 2) * H] as const; },
    wheel: (x: number, y: number, deltaY = -100, keys = {}) => on.wheel({ clientX: x, clientY: y, deltaY, preventDefault() {}, ...keys }),
    finger: (type: 'down' | 'move' | 'up', pointerId: number, x: number, y: number) => on[`pointer${type}`]({ pointerId, pointerType: 'touch', clientX: x, clientY: y, button: 0 }),
    /** how often the place that is pointed at has been looked for */
    looked: () => looked,
  };
}

describe('the wheel and two fingers', () => {
  const NOSE = v3(0, EYES, 0.09), KNUCKLE = v3(0.21, 0.76, 0.12);
  afterEach(() => { vi.restoreAllMocks(); });

  it('the wheel brings what is under the pointer nearer, in one go or with rests between, and all of her back', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    for (const p of [NOSE, KNUCKLE]) for (const pause of [30, 400, 3000]) {
      const { cam, px, rest, wheel } = page(1400, 900), [x, y] = px(p);
      for (let i = 0; i < ALL; i++) { wheel(x, y); rest(); now += pause; const [u, v] = px(p); expect(Math.hypot(u - x, v - y), `after ${i} rests of ${pause}`).toBeLessThan(100); }
      expect(cam.dist).toBeCloseTo(NEAR, 5);
      expect(cam.target.distanceTo(p)).toBeLessThan(0.1);
      for (let i = 0; i < ALL; i++) { wheel(x, y, 100); rest(); now += pause; }
      expect(cam.target.distanceTo(MIDDLE)).toBeLessThan(1e-9);
      // (whole notches take her back to where she opened, or a part of a notch further: the picture is as much smaller then, about its middle)
      const [u, v] = px(p), k = HOME.dist / cam.dist;
      expect(k).toBeGreaterThan(1 / NOTCH);
      expect(Math.hypot(u - 700 - (x - 700) * k, v - 450 - (y - 450) * k)).toBeLessThan(5);
    }
  });

  it('over the background it goes to the middle as ever, though she grows until she is under the pointer', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    // (where her hand will have come to after ten notches; that it is there is seen only by who begins anew then)
    const ahead = page(1400, 900);
    for (let i = 0; i < 10; i++) ahead.wheel(50, 50);
    ahead.rest();
    const [x, y] = ahead.px(KNUCKLE);
    for (const rests of [false, true]) {
      const { cam, rest, wheel, looked } = page(1400, 900);
      for (let i = 0; i < ALL; i++) {
        wheel(x, y); rest(); now += rests && i === 9 ? 2000 : 100;
        if (i < 10 || !rests) expect(cam.target.distanceTo(MIDDLE)).toBe(0);
      }
      expect(cam.dist).toBeCloseTo(NEAR, 5);
      expect(cam.target.distanceTo(KNUCKLE) < 0.12).toBe(rests);
      expect(looked()).toBe(rests ? 2 : 1);
    }
  });

  it('what is pointed at by a hair\'s breadth beside it is meant too, and with two fingers by a finger\'s', () => {
    const edge = v3(0.23, 0.84, 0.12);
    for (const [beside, meant] of [[7, true], [16, false]] as const) {
      const { cam, px, rest, wheel } = page(1400, 900), [x, y] = px(edge);
      wheel(x + beside, y, -600);
      rest();
      expect(cam.target.x > 0.05).toBe(meant);
    }
    for (const [beside, meant] of [[22, true], [45, false]] as const) {
      const { cam, px, rest, finger } = page(375, 812), [x, y] = px(edge);
      finger('down', 1, x + beside, y - 40); finger('down', 2, x + beside, y + 40);
      for (let h = 45; h <= 90; h += 5) { finger('move', 1, x + beside, y - h); finger('move', 2, x + beside, y + h); }
      rest();
      expect(cam.target.x > 0.05).toBe(meant);
    }
  });

  it('looks for it anew only where the pointer has been moved, or the wheel has not been turned for a while', () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const { px, wheel, finger, looked } = page(1400, 900), [x, y] = px(NOSE), turn = (after: number, dx = 0) => { now += after; wheel(x + dx, y); return looked(); };
    expect(turn(0)).toBe(1);
    // (the finger is set back on the wheel; the hand is not quite still)
    for (let i = 0; i < 5; i++) expect(turn(500, i % 2 ? 4 : -4)).toBe(1);
    expect(turn(20, 40)).toBe(2);
    expect(turn(20, 40)).toBe(2);
    expect(turn(1500, 40)).toBe(3);
    // the view has been moved by hand since, up or down or round
    wheel(x + 40, y, 50, { shiftKey: true });
    expect(turn(20, 40)).toBe(4);
    finger('down', 1, x, y); finger('move', 1, x + 60, y); finger('up', 1, x + 60, y);
    expect(turn(20, 40)).toBe(5);
  });

  it('two fingers that are spread bring what is between them nearer, and do not turn the view', () => {
    for (const [ax, ay] of [[1, 0], [0, 1], [0.7, 0.7]]) {
      const { cam, px, rest, finger } = page(375, 812), [x, y] = px(NOSE), far = (half: number) => [[x - ax * half, y - ay * half], [x + ax * half, y + ay * half]] as const;
      const [a, b] = far(30);
      finger('down', 1, ...a); finger('down', 2, ...b);
      for (let h = 34; h <= 150; h += 4) {
        const [a, b] = far(h);
        finger('move', 1, ...a); finger('move', 2, ...b);
        rest();
        const [u, v] = px(NOSE);
        expect(Math.hypot(u - x, v - y)).toBeLessThan(0.1 * 812);
      }
      expect(cam.dist).toBeCloseTo((HOME.dist * 30) / 150, 1);
      expect(cam.az).toBeCloseTo(0, 6);
      expect(cam.pol).toBeCloseTo(HOME.pol, 6);
      // one of them is lifted first, and the other goes a pixel further
      finger('up', 2, ...far(150)[1]);
      finger('move', 1, far(150)[0][0] + 1, far(150)[0][1]);
      rest();
      expect(Math.abs(cam.az)).toBeLessThan(0.01);
      expect(Math.abs(cam.pol - HOME.pol)).toBeLessThan(0.01);
    }
  });

  it('two fingers that go the same way turn the view half as fast as one, and come no nearer', () => {
    const one = page(375, 812), two = page(375, 812);
    one.finger('down', 1, 100, 400); two.finger('down', 1, 100, 400); two.finger('down', 2, 260, 400);
    for (let i = 1; i <= 20; i++) {
      one.finger('move', 1, 100 + 5 * i, 400 + 2 * i);
      two.finger('move', 1, 100 + 5 * i, 400 + 2 * i); two.finger('move', 2, 260 + 5 * i, 400 + 2 * i);
    }
    one.rest(); two.rest();
    expect(one.cam.az).toBeCloseTo(-0.52, 6);
    expect(two.cam.az).toBeCloseTo(one.cam.az / 2, 6);
    expect(two.cam.pol - HOME.pol).toBeCloseTo((one.cam.pol - HOME.pol) / 2, 6);
    expect(two.cam.dist).toBeCloseTo(HOME.dist, 6);
    expect(two.cam.target.distanceTo(MIDDLE)).toBeLessThan(0.03);
  });
});
