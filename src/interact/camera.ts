import * as THREE from 'three';

/** damped orbit camera with clamped pitch and zoom */
export class OrbitCam {
  az = 0;
  pol = 1.535;
  dist = 1.56;
  target = new THREE.Vector3(0, 0.7, 0);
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
    this.tY = Math.min(1.15, Math.max(0.08, this.tY + dy * this.tDist * 0.0011));
  }

  reset() {
    this.tAz = Math.round(this.az / (Math.PI * 2)) * Math.PI * 2;
    this.tPol = 1.535;
    this.tDist = 1.56;
    this.tY = 0.7;
  }

  update(dt: number) {
    const k = 1 - Math.exp(-dt * 12);
    this.az += (this.tAz - this.az) * k;
    this.pol += (this.tPol - this.pol) * k;
    this.dist += (this.tDist - this.dist) * k;
    this.target.y += (this.tY - this.target.y) * k;
    this.apply();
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
