import * as THREE from 'three';
import { HEAD } from '../body/headShape';
import { UB, type UpperRig } from '../body/upperBody';

// The head as a picture taken of a head: a cloud of Gaussian splats (.spz, .ply, .splat,
// .ksplat, .sog) in place of the head that headShape.ts makes by rule.
//
// A splat file holds what a head looked like from all sides in the light it was taken in. It
// is set on the head's bone and goes with it as one rigid thing: it does not blink, its hair
// does not swing, and the lamps of the room do not light it. The head and hair made by rule,
// the eyes and the skin above the neck are left out while it is shown (main.ts); the neck made
// by rule goes on up into it, and the splats fade out downward over it, so that the one runs
// into the other.
//
// Which file, and how it lies on the head, is said in public/head-splat.json. No file is part
// of this repository: without one ("url": null) nothing here is loaded, the renderer for it
// included.

export type HeadSplatConfig = {
  /** the splat file, from the page's root; null: the head made by rule */
  url: string | null;
  /** metres of this head's frame (a head 228 mm from chin to crown) to one unit of the file */
  scale?: number;
  /** turns the file's axes into the head's (x to its left, y up, z the way it looks): degrees about x, y, z, in that order */
  rotation?: [number, number, number];
  /** where the file's origin lies in the head's frame: metres left, up from the bottom of the chin, forward of the ear opening */
  position?: [number, number, number];
  /**
   * Where the file's splats end downward, in the head's frame: the height of the cut where
   * the ear is (metres over the chin, below it negative), how much it rises toward the back
   * for each metre (negative: lower at the back, which keeps hair that hangs over the nape),
   * and over what height the splats fade out.
   */
  cut?: { y: number; slope?: number; soft?: number };
  /** up to where the skin made by rule is shown under it: metres over the chin */
  skin?: number;
  /** colour the splats are multiplied by, to bring the file's skin to the body's */
  tint?: [number, number, number];
};

export async function loadHeadSplatConfig(url = 'head-splat.json'): Promise<HeadSplatConfig | null> {
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) return null;
    const c = (await r.json()) as HeadSplatConfig;
    return c && typeof c.url === 'string' && c.url ? c : null;
  } catch {
    return null;
  }
}

/** what turns a point of the file into one of the head's frame */
export function headSplatMatrix(c: HeadSplatConfig): THREE.Matrix4 {
  const d = Math.PI / 180, r = c.rotation ?? [0, 0, 0], p = c.position ?? [0, 0, 0], k = c.scale ?? 1;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(p[0], p[1], p[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0] * d, r[1] * d, r[2] * d, 'XYZ')),
    new THREE.Vector3(k, k, k),
  );
}

/**
 * The cut of a configuration with what it leaves unsaid filled in, in the head's frame. The
 * splats are whole from half the fade above the cut and gone half the fade below it; the skin
 * made by rule goes up to `skin`, which unless said otherwise is some millimetres into where
 * the splats are whole, so that no gap opens between the two.
 */
export function headSplatCut(c: HeadSplatConfig): { y: number; slope: number; soft: number; skin: number } {
  const y = c.cut?.y ?? -0.02, slope = c.cut?.slope ?? 0, soft = Math.max(0, c.cut?.soft ?? 0.012);
  return { y, slope, soft, skin: c.skin ?? y + soft + 0.006 };
}

/** the height of that cut at a place of the head's frame: `of` is the cut's own height or the skin's */
export const cutHeight = (of: number, slope: number, z: number): number => of - slope * z;

export class HeadSplat {
  /** everything of it, in the frame of the head (metres on a 228 mm head, from the bottom of the chin and the ear) */
  readonly group = new THREE.Group();
  /** resolves when the file is in and can be drawn */
  readonly ready: Promise<void>;
  /** what the skin's material needs to leave out the head made by rule: the height in the figure's rest frame, and its slope front to back */
  readonly skinCut = new THREE.Vector2();
  private bone = new THREE.Matrix4();
  private rest = new THREE.Matrix4();
  private mesh: THREE.Object3D | null = null;
  private plane: THREE.Object3D | null = null;
  private spark: THREE.Object3D | null = null;
  private edit: { softEdge: number } | null = null;

  /**
   * `onDirty`: called when a picture drawn now would differ from the last (the file came in,
   * the splats have been put in order for a new point of view).
   */
  constructor(readonly config: HeadSplatConfig, private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private onDirty: () => void) {
    this.group.matrixAutoUpdate = false;
    // (the frame of the head, on the figure at rest)
    const o = HEAD.at([0, 0, 0]);
    this.rest.makeTranslation(o[0], o[1], o[2]).scale(new THREE.Vector3(HEAD.s, HEAD.s, HEAD.s));
    this.ready = this.load();
  }

  private async load(): Promise<void> {
    // (the renderer for splats is some megabytes: fetched only when there is a file to show)
    const { SparkRenderer, SplatMesh, SplatEdit, SplatEditSdf, SplatEditSdfType, SplatEditRgbaBlendMode } = await import('@sparkjsdev/spark');
    const spark = new SparkRenderer({ renderer: this.renderer, onDirty: this.onDirty });
    // (after the cloth and the hair, which are drawn through one another in their own order)
    spark.renderOrder = 20;
    this.scene.add(spark);
    this.spark = spark;
    const mesh = new SplatMesh({ url: this.config.url as string });
    this.mesh = mesh;
    this.group.add(mesh);
    // What of the file lies under the cut is taken away: a plane whose far side (its own -z)
    // is emptied, set in the head's frame with that side down.
    const edit = new SplatEdit({ rgbaBlendMode: SplatEditRgbaBlendMode.MULTIPLY, softEdge: 0 });
    const plane = new SplatEditSdf({ type: SplatEditSdfType.PLANE, opacity: 0 });
    edit.add(plane);
    this.group.add(edit);
    this.plane = plane;
    this.edit = edit;
    this.apply();
    this.scene.add(this.group);
    await mesh.initialized;
    this.onDirty();
  }

  /** take the configuration as it is now (it may be changed while the page is open, to fit a file) */
  apply(): void {
    const c = this.config, cut = headSplatCut(c);
    if (this.mesh) {
      headSplatMatrix(c).decompose(this.mesh.position, this.mesh.quaternion, this.mesh.scale);
      const t = c.tint ?? [1, 1, 1];
      (this.mesh as unknown as { recolor: THREE.Color }).recolor.setRGB(t[0], t[1], t[2]);
    }
    if (this.plane) {
      // (its +z up, leaning with the slope: higher toward the back, where z is negative)
      this.plane.rotation.set(-Math.PI / 2 + Math.atan(cut.slope), 0, 0);
      this.plane.position.set(0, cut.y, 0);
    }
    // (the fade is given in the world's metres, the cut in the head's)
    if (this.edit) this.edit.softEdge = cut.soft * HEAD.s;
    this.skinCut.set(HEAD.y0 + cut.skin * HEAD.s, -cut.slope);
    this.onDirty();
  }

  /** go with the head */
  update(rig: UpperRig): void {
    const R = rig.R, T = rig.T, b = UB.HEAD, r = b * 9, t = b * 3;
    this.bone.set(R[r], R[r + 1], R[r + 2], T[t], R[r + 3], R[r + 4], R[r + 5], T[t + 1], R[r + 6], R[r + 7], R[r + 8], T[t + 2], 0, 0, 0, 1);
    this.group.matrix.multiplyMatrices(this.bone, this.rest);
    this.group.matrixWorldNeedsUpdate = true;
  }

  /**
   * Wait until the splats are in order for this camera, so that a picture taken next shows
   * them as they are (for pictures taken by script).
   */
  async settle(camera: THREE.Camera): Promise<void> {
    await this.ready;
    const s = this.spark as unknown as { update(a: { scene: THREE.Scene; camera: THREE.Camera }): Promise<void>; sorting: boolean; sortDirty: boolean } | null;
    if (!s) return;
    this.group.updateMatrixWorld(true);
    await s.update({ scene: this.scene, camera });
    // (an ordering under way may be one for an earlier view: the one for this view follows it)
    const t0 = performance.now();
    while ((s.sorting || s.sortDirty) && performance.now() - t0 < 60_000) await new Promise((r) => setTimeout(r, 30));
  }
}
