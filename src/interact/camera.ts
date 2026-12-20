import * as THREE from 'three';
import { UP } from '../body/figure';

/** the view the app opens with: the whole figure, from the top of the head to the toes */
export const HOME = {
  pol: 1.535,
  /** the figure fills six sevenths of the height of the picture (the lens is 30 degrees) */
  dist: UP.vertex / 0.86 / (2 * Math.tan((15 * Math.PI) / 180)),
  y: UP.vertex * 0.5,
};

/** damped orbit camera with clamped pitch and zoom */
export class OrbitCam {
  az = 0;
  pol = HOME.pol;
  dist = HOME.dist;
  target = new THREE.Vector3(0, HOME.y, 0);
  private tAz = this.az;
  private tPol = this.pol;
  private tDist = this.dist;
  private tY = this.target.y;

  constructor(private cam: THREE.PerspectiveCamera) {
    this.apply();
  }

  rotate(dx: number, dy: number) {
    this.tAz -= dx * 0.0052;
    this.tPol = Math.min(1.9, Math.max(0.75, this.tPol - dy * 0.0042));
  }

  zoom(f: number) {
    this.tDist = Math.min(4.6, Math.max(0.42, this.tDist * f));
  }

  pan(dy: number) {
    this.tY = Math.min(UP.vertex + 0.02, Math.max(0.06, this.tY + dy * this.tDist * 0.0011));
  }

  reset() {
    this.tAz = Math.round(this.az / (Math.PI * 2)) * Math.PI * 2;
    this.tPol = HOME.pol;
    this.tDist = HOME.dist;
    this.tY = HOME.y;
  }

  /** where the camera was put last: from where it looks, and at what */
  private shown = [NaN, NaN, NaN, NaN, NaN, NaN];

  /**
   * A step toward where it was asked to be. False when there is nothing more to come of that:
   * it is there, and nobody has moved it or what it looks at by hand since.
   */
  update(dt: number): boolean {
    const off = Math.max(Math.abs(this.tAz - this.az), Math.abs(this.tPol - this.pol), Math.abs(this.tDist - this.dist), Math.abs(this.tY - this.target.y));
    if (off > 0 && off < 2e-5) {
      this.az = this.tAz; this.pol = this.tPol; this.dist = this.tDist; this.target.y = this.tY;
    } else if (off > 0) {
      const k = 1 - Math.exp(-dt * 12);
      this.az += (this.tAz - this.az) * k;
      this.pol += (this.tPol - this.pol) * k;
      this.dist += (this.tDist - this.dist) * k;
      this.target.y += (this.tY - this.target.y) * k;
    }
    const s = this.shown, t = this.target;
    // (on its way it counts as moving even where a frame has come too soon to take it any further)
    if (s[0] === this.az && s[1] === this.pol && s[2] === this.dist && s[3] === t.x && s[4] === t.y && s[5] === t.z) return off > 0;
    s[0] = this.az; s[1] = this.pol; s[2] = this.dist; s[3] = t.x; s[4] = t.y; s[5] = t.z;
    this.apply();
    return true;
  }

  private apply() {
    const s = Math.sin(this.pol);
    this.cam.position.set(
      this.target.x + this.dist * s * Math.sin(this.az),
      this.target.y + this.dist * Math.cos(this.pol),
      this.target.z + this.dist * s * Math.cos(this.az),
    );
    this.cam.lookAt(this.target);
  }
}
