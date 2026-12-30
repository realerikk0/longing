import * as THREE from 'three';
import { SHOD, UP } from '../body/figure';

/** as tall as she stands when the page opens: in her shoes */
const TALL = UP.vertex + SHOD;
/** the figure fills six sevenths of the height of the picture (the lens is 30 degrees) */
const WHOLE = TALL / 0.86 / (2 * Math.tan((15 * Math.PI) / 180));
/** the view the app opens with: the whole figure, from the top of the head to the toes */
export const HOME = {
  // (from the height of her neck, a quarter of the way up from the tips of her shoulders to her chin: from
  // lower down her face would be seen from below. On the figure of the database that is 1.42)
  pol: Math.acos((SHOD + UP.acromion + 0.25 * (UP.chin - UP.acromion) - TALL * 0.5) / WHOLE),
  dist: WHOLE,
  y: TALL * 0.5,
};

/** no nearer than the first, no further off than the second does it stand from what it looks at, metres */
const NEAR = 0.42, FAR = 4.6;
/** from no nearer than this is the head looked at, metres */
const PORTRAIT = 1.9;
/** the middle of her: what the opening view looks at */
const MIDDLE = new THREE.Vector3(0, HOME.y, 0);
/** how far from there she reaches as she stands: to her hands, to crown and floor, to her toes and the hair down her back, metres */
const REACH = new THREE.Vector3(0.26, 0.89, 0.18);
/** what is pointed at is her skin or her clothes; what is looked at lies this far behind it, about in the middle of a limb or the head, so that one can go round that, metres */
const INSIDE = 0.06;
/**
 * What one comes nearer to moves a little toward the middle of the picture on the way: from the opening view
 * to the nearest by a quarter of how far it was from there, two hundredths at every notch of the wheel. The
 * face stands close under the upper edge at first: left in its place, it would have its forehead cut off there.
 */
const INWARD = 0.15;
/** of what lies on the floor: how much of its height a place on her keeps at the least, and from how far above it is seen, for each metre off */
const LOW = 0.08, STOOP = 0.22;
/** what is left of its distance from the middle of the picture for who has come from so far off to so near */
export const inward = (was: number, now: number) => (now / was) ** INWARD;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** how much of the way from her middle to what is pointed at has been gone by who has come so near: none in the opening view */
const gone = (dist: number) => Math.max(0, 1 - (dist / HOME.dist) * inward(HOME.dist, dist));
const ss = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** damped orbit camera with clamped pitch and zoom */
export class OrbitCam {
  az = 0;
  pol = HOME.pol;
  /** how far off it stands with the lens as it is; nearer than that it is only for the head (see `away`) */
  dist = HOME.dist;
  /** the lens: the angle the height of the picture takes in, degrees */
  lens = 30;
  /** how far off it really stands, metres */
  away = HOME.dist;
  target = new THREE.Vector3(0, HOME.y, 0);
  /**
   * How far off the floor she is held up, metres. What is looked at is a place on her, counted as she stands; held
   * up, she is looked at that much higher, from that much higher: she stays where she was in the picture.
   *
   * Under nought: she is let go wholly, and the middle of her trunk has sunk by so much; `aside`: and has gone so
   * far to the side (x, z). She is looked at where she lies: what was looked at on her as she stood is as much
   * nearer the floor as she is, and is seen from a little above, as one looks down at what lies at one's feet.
   */
  lift = 0;
  aside = [0, 0];
  /** how much of its height what is looked at keeps, as she has sunk */
  private get low(): number {
    return this.lift < 0 ? Math.max(LOW, 1 + this.lift / UP.underbust) : 1;
  }
  private tAz = this.az;
  private tPol = this.pol;
  private tDist = this.dist;
  private tTarget = this.target.clone();

  constructor(private cam: THREE.PerspectiveCamera) {
    this.apply();
  }

  rotate(dx: number, dy: number) {
    this.tAz -= dx * 0.0052;
    this.tPol = clamp(this.tPol - dy * 0.0042, 0.75, 1.9);
  }

  /**
   * Nearer (`f` below 1) or further off (above). `at`: a place on the figure. It stays where it is in the
   * picture, but for a little (`INWARD`), and the rest grows or shrinks about it; without one, that is the middle of the picture.
   */
  zoom(f: number, at?: THREE.Vector3) {
    const was = this.tDist, now = this.tDist = clamp(was * f, NEAR, FAR), to = this.tTarget, from = to.clone();
    // (the place is where it is in the room: on her as she stands, it is lower by as much as she is held up)
    if (at && (this.lift !== 0 || this.aside[0] !== 0 || this.aside[1] !== 0)) at = new THREE.Vector3(at.x - this.aside[0], this.lift < 0 ? at.y / this.low : at.y - this.lift, at.z - this.aside[1]);
    if (at && now !== was) {
      // What is looked at goes toward the place, by as much as it comes nearer: were the lens always the same,
      // the camera would go along the line on which the place is seen. As it is not (see `stand`), the
      // place is put by how large things are in the picture so far before what is looked at.
      const back = new THREE.Vector3().setFromSphericalCoords(1, this.tPol, this.tAz), aside = at.clone().sub(from), deep = aside.dot(back);
      aside.addScaledVector(back, -deep);
      const size = (dist: number, deep: number) => { const a = this.stand(dist, to, this.tAz, this.tPol); return a / (dist * Math.max(0.05, a - deep)); };
      const held = size(was, deep), next = INSIDE + (deep - INSIDE) * (now / was);
      // (the lens goes by the height that is looked at, and that by the lens: each round is some ten times as near)
      for (let i = 0; i < 4; i++) {
        const by = (held / size(now, next)) * inward(was, now);
        to.copy(at).addScaledVector(aside, -by).addScaledVector(back, -next);
      }
    }
    if (f > 1) {
      // Further off, more of her has to be in the picture: what is looked at may lie the less far from her
      // middle, and at the distance of the opening view it is that, as it was at first. Who has come from there by
      // pointing goes back the way he came, and from what lies further out than she reaches as she stands, as a foot
      // that is lifted, straight back. (Where `pan` has led is not left at once, but by a third at every notch of the wheel.)
      const left = gone(now), had = gone(was), part = had > 0 ? left / had : 0;
      for (const c of ['x', 'y', 'z'] as const) {
        const far = REACH[c] * left + Math.max(0, Math.abs(from[c] - MIDDLE[c]) - REACH[c] * had) * (c === 'y' ? Math.max(part, f ** -4) : part);
        to[c] = MIDDLE[c] + clamp(to[c] - MIDDLE[c], -far, far);
      }
    }
    this.level();
  }

  pan(dy: number) {
    this.tTarget.y += dy * this.tDist * 0.0011;
    this.level();
  }

  /** what is looked at is no higher than her crown and no lower than her ankles */
  private level() {
    this.tTarget.y = clamp(this.tTarget.y, 0.06, UP.vertex + 0.02);
  }

  reset() {
    this.tAz = Math.round(this.az / (Math.PI * 2)) * Math.PI * 2;
    this.tPol = HOME.pol;
    this.tDist = HOME.dist;
    this.tTarget.copy(MIDDLE);
  }

  /** there at once and not on the way there (for scripts and checks); `y`, `x`, `z`: what it looks at */
  jump(az: number, pol: number, dist: number, y: number, x = 0, z = 0) {
    this.az = this.tAz = az; this.pol = this.tPol = pol; this.dist = this.tDist = dist;
    this.target.copy(this.tTarget.set(x, y, z));
  }

  /** where the camera was put last: from where it looks, and at what */
  private shown = [NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN];

  /**
   * A step toward where it was asked to be. False when there is nothing more to come of that:
   * it is there, and nobody has moved it or what it looks at by hand since.
   */
  update(dt: number): boolean {
    const s = this.shown, t = this.target, to = this.tTarget;
    const off = Math.max(Math.abs(this.tAz - this.az), Math.abs(this.tPol - this.pol), Math.abs(this.tDist - this.dist), Math.abs(to.x - t.x), Math.abs(to.y - t.y), Math.abs(to.z - t.z));
    if (off > 0 && off < 2e-5) {
      this.az = this.tAz; this.pol = this.tPol; this.dist = this.tDist; t.copy(to);
    } else if (off > 0) {
      const k = 1 - Math.exp(-dt * 12);
      this.az += (this.tAz - this.az) * k;
      this.pol += (this.tPol - this.pol) * k;
      this.dist += (this.tDist - this.dist) * k;
      t.lerp(to, k);
    }
    // (on its way it counts as moving even where a frame has come too soon to take it any further)
    if (s[0] === this.az && s[1] === this.pol && s[2] === this.dist && s[3] === t.x && s[4] === t.y && s[5] === t.z && s[6] === this.lift && s[7] === this.aside[0] && s[8] === this.aside[1]) return off > 0;
    s[0] = this.az; s[1] = this.pol; s[2] = this.dist; s[3] = t.x; s[4] = t.y; s[5] = t.z; s[6] = this.lift; s[7] = this.aside[0]; s[8] = this.aside[1];
    this.apply();
    return true;
  }

  /** how far off it stands to show as much of a place as the wide lens would from `dist` */
  private stand(dist: number, at: THREE.Vector3, az: number, pol: number): number {
    // The head is looked at as a portrait is taken: from a good distance and through a long lens,
    // which shows as much of it as the wide one would from nearer by. From half a metre off the
    // nose would stand out and the ears fall back, as in a picture taken at arm's length.
    const portrait = dist + Math.max(0, PORTRAIT - dist) * ss(UP.bust, UP.chin, at.y);
    // And it comes no nearer to the line that goes up through the middle of her than when it looks at that: who goes
    // round a hand he has come close to would have the camera go through her hips. It stands beyond them then; only
    // from what is far enough out, a foot that is lifted, does it stay on this side of her.
    const s = Math.sin(pol), near = Math.min(dist, NEAR), q = (at.x * Math.sin(az) + at.z * Math.cos(az)) / s;
    const out = (at.x * at.x + at.z * at.z) / (s * s) - near * near, m = q * q - out;
    if (m <= 0) return portrait;
    if (portrait * portrait >= out) return Math.max(portrait, Math.sqrt(m) - q);
    return q < 0 ? Math.min(portrait, -q - Math.sqrt(m)) : portrait;
  }

  private apply() {
    const { dist, target } = this, away = this.away = this.stand(dist, target, this.az, this.pol);
    const s = Math.sin(this.pol), fov = (360 / Math.PI) * Math.atan((Math.tan((this.lens * Math.PI) / 360) * dist) / away);
    if (fov !== this.cam.fov) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
    const low = this.low, x = target.x + this.aside[0], y = this.lift < 0 ? target.y * low : target.y + this.lift, z = target.z + this.aside[1];
    this.cam.position.set(x + away * s * Math.sin(this.az), y + away * (Math.cos(this.pol) + STOOP * (1 - low)), z + away * s * Math.cos(this.az));
    this.cam.lookAt(x, y, z);
  }
}
