// Holds the camera to how it is meant to look at the figure: at the whole of it through the wide
// lens, at the head as a portrait is taken, from a good distance through a longer lens, with as much in the
// picture as the wide lens would show from nearer by.

import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { UP } from '../src/body/figure';
import { HOME, OrbitCam } from '../src/interact/camera';

/** a camera brought to look at a height from so far off, and what it shows */
function look(y: number, dist: number, pol = Math.PI / 2) {
  const eye = new THREE.PerspectiveCamera(30, 0.75, 0.05, 30), cam = new OrbitCam(eye), c = cam as unknown as { tDist: number; tY: number; tPol: number };
  cam.dist = c.tDist = dist; cam.pol = c.tPol = pol; cam.target.y = c.tY = y;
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
    expect(at(UP.vertex, 0)).toBeGreaterThan(0.80);
    expect(at(UP.vertex, 0)).toBeLessThan(0.93);
    expect(at(0, 0.12)).toBeLessThan(-0.80);
    expect(at(0, 0.12)).toBeGreaterThan(-0.97);
    // (from lower down her face is seen from below, from higher up it is foreshortened)
    expect(eye.position.y).toBeGreaterThan(UP.acromion);
    expect(eye.position.y).toBeLessThan(UP.chin);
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
