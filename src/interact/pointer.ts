import * as THREE from 'three';
import type { BodyMesh } from '../body/bodyMesh';
import type { RayPart } from '../render/rayTree';
import type { Hosiery } from '../sim/hosiery';
import type { Skirt } from '../sim/skirt';
import { inward, type OrbitCam } from './camera';

export type Tool = 'pose' | 'tear';

interface Hit {
  t: number;
  point: number[];
  cell: number;
  v: number;
}

export interface PointerHooks {
  /** called once on the first user gesture (audio unlock) */
  firstGesture(): void;
  /** before the fabric is grabbed, so an undo snapshot can be taken */
  beforeGrab(): void;
  afterGrab(): void;
  cursor(c: string): void;
  /** a finger comes down on the body at this vertex and takes hold of it there (the pose tool) */
  touch(v: number, point: number[]): void;
  /** and is taken off again; `tap`: it has not moved meanwhile, and was not long about it */
  letGo(tap: boolean): void;
  /** what of the body the pointer rests on: the vertex under it (-1: none of it) */
  over(v: number): void;
  /** all of the figure and of what it wears, as it is shown now */
  figure(): RayPart[];
  /** what of the figure above the waist a finger can take hold of (null: nothing of it): its skin, and the bone each corner of that goes with */
  above?(): { pos: Float32Array; indices: Uint32Array; bone(v: number): number } | null;
  /** a finger on what goes with this bone above the waist would take it (bone 0: on the hips, below it) */
  takes?(bone: number): boolean;
}

/** what a finger on the body takes hold of, and what goes after it */
export interface Poser {
  /** a finger comes down at `world` on what goes with a bone of the legs, or (`above`) of what is above the waist: false if nothing there can be taken */
  beginDrag(bone: number, world: number[], above?: boolean): boolean;
  /** the finger has gone to `world`; `toward`: the way to whoever looks */
  dragTo(world: number[], toward: number[]): void;
  endDrag(): void;
}

type Mode = 'none' | 'orbit' | 'pan' | 'pose' | 'hos' | 'skirt';

/** how exactly one points with a mouse, and with two fingers, whose middle is meant: pixels */
const MOUSE = 10, FINGERS = 30;
/** a wheel that has not been turned for so long begins anew, milliseconds (longer than it takes to set the finger back on it for the next turn) */
const PAUSE = 1000;

/** picking and gestures: pose legs, pinch and pull fabric, orbit the camera */
export class Pointer {
  tool: Tool = 'pose';
  /** the skirt and the tights are on the figure; off it, there is only the body to take hold of */
  worn = true;
  private mode: Mode = 'none';
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane();
  private start = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private lastX = 0;
  private lastY = 0;
  private touches = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  /** what is being zoomed in on: the place on the figure (none: the background), where on the screen it was found and from how far off, and when it was last asked for */
  private aim: { on: THREE.Vector3 | undefined; x: number; y: number; dist: number; at: number } | null = null;
  private gestureStarted = false;
  private hoverX = -1;
  private hoverY = -1;
  private hoverDirty = false;
  /** where and when the finger came down that has the body now, and how far it has gone since (px) */
  private down = { x: 0, y: 0, at: 0, went: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private camera: THREE.PerspectiveCamera,
    private cam: OrbitCam,
    private body: BodyMesh,
    private hos: Hosiery,
    private skirt: Skirt,
    private pose: Poser,
    private hooks: PointerHooks,
  ) {
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('pointerleave', () => { if (this.mode === 'none') this.hooks.over(-1); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
  }

  get busy() {
    return this.mode !== 'none';
  }

  /** a hand is on the figure or its clothes (turning the view is not) */
  get holding() {
    return this.mode !== 'none' && this.mode !== 'orbit';
  }

  /** the pointer has moved since its hover was last looked at */
  get hovering() {
    return this.hoverDirty;
  }

  private setRay(x: number, y: number) {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
  }

  private static tri(
    P: Float32Array, a: number, b: number, c: number,
    ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  ): number {
    const ax = P[a], ay = P[a + 1], az = P[a + 2];
    const e1x = P[b] - ax, e1y = P[b + 1] - ay, e1z = P[b + 2] - az;
    const e2x = P[c] - ax, e2y = P[c + 1] - ay, e2z = P[c + 2] - az;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-12 && det < 1e-12) return -1;
    const inv = 1 / det;
    const tx = ox - ax, ty = oy - ay, tz = oz - az;
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) return -1;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inv;
    if (v < 0 || u + v > 1) return -1;
    return (e2x * qx + e2y * qy + e2z * qz) * inv;
  }

  private rayBody(): Hit | null {
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    const P = this.body.pos, cc = this.body.cellCorner;
    let best = 1e9, bc = -1;
    for (let c = 0; c < this.body.nCells; c++) {
      const a = cc[c * 4] * 3, b = cc[c * 4 + 1] * 3, dd = cc[c * 4 + 2] * 3, e = cc[c * 4 + 3] * 3;
      let t = Pointer.tri(P, a, dd, b, o.x, o.y, o.z, d.x, d.y, d.z);
      if (t > 0 && t < best) { best = t; bc = c; }
      t = Pointer.tri(P, b, dd, e, o.x, o.y, o.z, d.x, d.y, d.z);
      if (t > 0 && t < best) { best = t; bc = c; }
    }
    if (bc < 0) return null;
    const point = [o.x + d.x * best, o.y + d.y * best, o.z + d.z * best];
    let v = cc[bc * 4], bd = 1e9;
    for (let q = 0; q < 4; q++) {
      const u = cc[bc * 4 + q];
      const dist = Math.hypot(P[u * 3] - point[0], P[u * 3 + 1] - point[1], P[u * 3 + 2] - point[2]);
      if (dist < bd) { bd = dist; v = u; }
    }
    return { t: best, point, cell: bc, v };
  }

  /** where the ray meets her above the waist, if a finger can take her there: `v` is the bone that goes with */
  private rayAbove(): Hit | null {
    const part = this.hooks.above?.();
    if (!part) return null;
    const o = this.ray.ray.origin, d = this.ray.ray.direction, { pos, indices } = part;
    let best = 1e9, at = -1;
    for (let i = 0; i < indices.length; i += 3) {
      const t = Pointer.tri(pos, indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3, o.x, o.y, o.z, d.x, d.y, d.z);
      if (t > 0 && t < best) { best = t; at = i; }
    }
    if (at < 0) return null;
    return { t: best, point: [o.x + d.x * best, o.y + d.y * best, o.z + d.z * best], cell: at / 3, v: part.bone(indices[at]) };
  }

  private raySkirt(): Hit | null {
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    const P = this.skirt.pos, cc = this.skirt.cc;
    let best = 1e9, bc = -1;
    for (let c = 0; c < this.skirt.nCells; c++) {
      if (!this.skirt.alive[c]) continue;
      const a = cc[c * 4] * 3, b = cc[c * 4 + 1] * 3, dd = cc[c * 4 + 2] * 3, e = cc[c * 4 + 3] * 3;
      let t = Pointer.tri(P, a, dd, b, o.x, o.y, o.z, d.x, d.y, d.z);
      if (t > 0 && t < best) { best = t; bc = c; }
      t = Pointer.tri(P, b, dd, e, o.x, o.y, o.z, d.x, d.y, d.z);
      if (t > 0 && t < best) { best = t; bc = c; }
    }
    if (bc < 0) return null;
    return { t: best, point: [o.x + d.x * best, o.y + d.y * best, o.z + d.z * best], cell: bc, v: cc[bc * 4] };
  }

  /** the place on the figure, or on what it wears, that is seen at a point of the screen; where there is none, one that is seen no further than `beside` pixels from there */
  private pick(x: number, y: number, beside: number): THREE.Vector3 | undefined {
    this.setRay(x, y);
    const o = this.ray.ray.origin, d = this.ray.ray.direction, parts = this.hooks.figure();
    let best = 1e9;
    for (const { pos, index, count } of parts) {
      for (let i = 0; i < count; i += 3) {
        const t = Pointer.tri(pos, index[i] * 3, index[i + 1] * 3, index[i + 2] * 3, o.x, o.y, o.z, d.x, d.y, d.z);
        if (t > 0 && t < best) best = t;
      }
    }
    if (best === 1e9) {
      // (how far aside of the ray a corner lies for each metre along it, squared)
      let least = (beside * 2 * Math.tan((this.camera.fov * Math.PI) / 360) / this.canvas.getBoundingClientRect().height) ** 2;
      for (const { pos, index, count } of parts) {
        for (let i = 0; i < count; i++) {
          const a = index[i] * 3, vx = pos[a] - o.x, vy = pos[a + 1] - o.y, vz = pos[a + 2] - o.z, t = vx * d.x + vy * d.y + vz * d.z;
          const off = (vx * vx + vy * vy + vz * vz) / (t * t) - 1;
          if (t > 0 && off < least) { least = off; best = t; }
        }
      }
    }
    return best < 1e9 ? new THREE.Vector3().copy(d).multiplyScalar(best).add(o) : undefined;
  }

  /**
   * What one zooms in on who points there. It is looked for once and then kept, as long as the zooming goes on
   * and the pointer stays: else it would change on the way, when the figure moves or grows until the pointer lies on it.
   */
  private aimed(x: number, y: number, beside: number): THREE.Vector3 | undefined {
    const now = performance.now(), a = this.aim, stays = a !== null && Math.hypot(x - a.x, y - a.y) <= beside;
    if (stays && now - a.at <= PAUSE) { a.at = now; return a.on; }
    // (who goes on after a while and has not moved the pointer means the same place as before: that is looked for where it has gone in the picture since)
    if (stays && a.on) {
      const r = this.canvas.getBoundingClientRect(), mx = r.left + r.width / 2, my = r.top + r.height / 2, by = inward(a.dist, this.cam.dist);
      a.at = now;
      return a.on = this.pick(mx + (a.x - mx) * by, my + (a.y - my) * by, beside);
    }
    return (this.aim = { on: this.pick(x, y, beside), x, y, dist: this.cam.dist, at: now }).on;
  }

  private beginPlane(point: number[]) {
    this.start.set(point[0], point[1], point[2]);
    this.camera.getWorldDirection(this.tmp);
    this.plane.setFromNormalAndCoplanarPoint(this.tmp, this.start);
  }

  private planeTarget(): THREE.Vector3 | null {
    return this.ray.ray.intersectPlane(this.plane, this.tmp);
  }

  private onDown = (e: PointerEvent) => {
    if (!this.gestureStarted) {
      this.gestureStarted = true;
      this.hooks.firstGesture();
    }
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    this.aim = null;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (e.pointerType === 'touch') {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) {
        this.endGesture();
        const [a, b] = [...this.touches.values()];
        this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        this.mode = 'orbit';
        return;
      }
    }
    if (this.mode !== 'none') return;
    if (e.button === 1) { this.mode = 'pan'; return; }
    if (e.button === 2 || e.ctrlKey || e.metaKey) { this.mode = 'orbit'; return; }
    this.setRay(e.clientX, e.clientY);
    const tool: Tool = !this.worn ? 'pose' : e.shiftKey ? (this.tool === 'pose' ? 'tear' : 'pose') : this.tool;
    const hb = this.rayBody();
    if (tool === 'tear') {
      const hs = this.raySkirt();
      if (hs && (!hb || hs.t < hb.t)) {
        this.hooks.beforeGrab();
        if (this.skirt.grab(hs.point)) {
          this.beginPlane(hs.point);
          this.mode = 'skirt';
          this.hooks.cursor('grabbing');
          return;
        }
      } else if (hb && this.hos.cellIntact(hb.cell)) {
        this.hooks.beforeGrab();
        if (this.hos.grabAt(hb.v, hb.point)) {
          this.beginPlane(hb.point);
          this.mode = 'hos';
          this.hooks.cursor('grabbing');
          return;
        }
      }
    } else {
      // (an arm before a leg is what the finger is on)
      const ha = this.rayAbove(), arm = ha !== null && (!hb || ha.t < hb.t), hit = arm ? ha : hb;
      if (hit && this.pose.beginDrag(arm ? hit.v : this.body.boneOf(hit.v), hit.point, arm)) {
        this.beginPlane(hit.point);
        this.mode = 'pose';
        this.down.x = e.clientX; this.down.y = e.clientY; this.down.at = performance.now(); this.down.went = 0;
        this.hooks.cursor('grabbing');
        if (!arm) this.hooks.touch(hit.v, hit.point);
        return;
      }
    }
    this.mode = 'orbit';
  };

  private onMove = (e: PointerEvent) => {
    // (every finger goes on from where it was itself: from where the other one is, a pinch would turn the view, and lifting one finger throw it round)
    const was = this.touches.get(e.pointerId), dx = e.clientX - (was?.x ?? this.lastX), dy = e.clientY - (was?.y ?? this.lastY);
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) {
        const [a, b] = [...this.touches.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinchDist > 0) this.cam.zoom(this.pinchDist / dist, this.aimed((a.x + b.x) / 2, (a.y + b.y) / 2, FINGERS));
        this.pinchDist = dist;
        // (half as fast as with one finger, by what lies between the two: that goes half as far as the one that has moved)
        this.cam.rotate(dx * 0.25, dy * 0.25);
        return;
      }
    }
    switch (this.mode) {
      case 'none':
        this.hoverX = e.clientX;
        this.hoverY = e.clientY;
        this.hoverDirty = true;
        break;
      case 'orbit':
        this.cam.rotate(dx, dy);
        break;
      case 'pan':
        this.cam.pan(dy);
        break;
      case 'pose': {
        this.down.went = Math.max(this.down.went, Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y));
        this.setRay(e.clientX, e.clientY);
        const t = this.planeTarget();
        if (t) {
          const d = this.ray.ray.direction;
          this.pose.dragTo([t.x, t.y, t.z], [-d.x, -d.y, -d.z]);
        }
        break;
      }
      case 'hos':
      case 'skirt': {
        this.setRay(e.clientX, e.clientY);
        const t = this.planeTarget();
        if (!t) break;
        // pulling sideways also pulls the fabric away from the body, toward the viewer
        const pull = Math.min(0.5, t.distanceTo(this.start));
        const lift = pull * (this.mode === 'hos' ? 0.5 : 0.3);
        const n = this.plane.normal;
        const tx = t.x - n.x * lift, ty = t.y - n.y * lift, tz = t.z - n.z * lift;
        if (this.mode === 'hos') this.hos.moveGrab([tx, ty, tz]);
        else this.skirt.moveGrab([tx, Math.max(0.01, ty), tz]);
        break;
      }
    }
  };

  private endGesture() {
    if (this.mode === 'pose') {
      this.pose.endDrag();
      this.hooks.letGo(this.down.went < 5 && performance.now() - this.down.at < 400);
    }
    if (this.mode === 'hos') { this.hos.release(); this.hooks.afterGrab(); }
    if (this.mode === 'skirt') { this.skirt.release(); this.hooks.afterGrab(); }
    this.mode = 'none';
  }

  private onUp = (e: PointerEvent) => {
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (e.pointerType === 'touch') {
      this.touches.delete(e.pointerId);
      this.pinchDist = 0;
      if (this.touches.size > 0) return;
    }
    this.endGesture();
    this.hoverX = e.clientX;
    this.hoverY = e.clientY;
    this.hoverDirty = true;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (e.shiftKey) { this.aim = null; this.cam.pan(-e.deltaY * 0.6); }
    else this.cam.zoom(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012)), this.aimed(e.clientX, e.clientY, MOUSE));
  };

  /** called by a fabric sim when it lets go on its own (the scrap tore free) */
  syncRelease() {
    if (this.mode === 'hos' && !this.hos.grabbing) {
      this.mode = 'orbit';
      this.hooks.afterGrab();
    }
  }

  /** once per frame: hover feedback */
  update() {
    this.syncRelease();
    if (!this.hoverDirty || this.mode !== 'none') return;
    this.hoverDirty = false;
    this.setRay(this.hoverX, this.hoverY);
    const hb = this.rayBody();
    this.hooks.over(hb ? hb.v : -1);
    if (this.tool === 'pose' || !this.worn) {
      const ha = this.rayAbove();
      this.hooks.cursor(ha && (!hb || ha.t < hb.t) ? (this.hooks.takes?.(ha.v) ? 'grab' : 'default') : hb && (this.body.boneOf(hb.v) !== 0 || this.hooks.takes?.(0)) ? 'grab' : 'default');
    } else {
      const hs = this.raySkirt();
      const onCloth = (hs && (!hb || hs.t < hb.t)) || (hb && this.hos.cellIntact(hb.cell));
      this.hooks.cursor(onCloth ? 'pointer' : 'default');
    }
  }

  // scripted gestures for verification
  debugRay(x: number, y: number) {
    this.setRay(x, y);
    return { body: this.rayBody(), skirt: this.raySkirt() };
  }
}
