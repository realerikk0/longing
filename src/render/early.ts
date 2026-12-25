import * as THREE from 'three';
import type { Stage } from './renderer';
import type { Studio } from './studio';
import { downMaterial } from './bodyHair';
import { eyeMaterial } from './eyes';
import { faceHairMaterial } from './faceHair';
import { casterMaterial, strandMaterial } from './headHair';
import { makeHosieryMaterial } from './hosieryMaterial';
import { knitMaterial, knitTarget, softMaterial, softTarget } from './knitBuffer';
import { rayFloor, rayMaterial, rayTarget, rayType, rayUniforms } from './rays';
import { flatSkinDetail, flatSkinPigment } from './skinDetail';
import { makeSkinMaterial } from './skinMaterial';
import { fringeMaterial } from './skirtFringe';
import { makeSkirtMaterial } from './skirtMaterial';
import { makeTopMaterial } from './topMaterial';

// The programs of the first picture, made while the page is still setting itself up.
//
// A graphics card that has never drawn this page has none of its 26 programs, and they are seconds of
// work. It comes in two parts. A program is compiled once it is asked for: several at a time, and nobody
// has to wait. But not before something is drawn with it does the driver fit it to what it draws into, one
// program after the other, and all that is asked of the card meanwhile waits. three.js asks for a program
// where it is first drawn with. Most of them would be asked for by the first picture, one by one.
//
// So they are all asked for here, as soon as there is a stage. The figure is not there yet: a triangle of
// nothing stands in for each of its parts, made of the very material the part will be made of. And whenever
// the page has a moment, the triangles whose programs are there by then are drawn, so that they are fitted
// too. When the parts come, three.js finds the programs by what they are made of. (A part of a new material
// wants a triangle here. Without one all is drawn as it should be, only later.)

/** a program as three.js keeps it: its types leave this out */
interface Program {
  isReady(): boolean;
  getUniforms(): { seq: { id: string; type: number }[] };
  getAttributes(): Record<string, { type: number }>;
}
/** something to be drawn once its programs are there */
interface Trial { programs: Program[]; draw(): void }

/** what a program does not say of the part that it is to draw, though it is fitted to that */
interface Part {
  /** it has normals (three.js has another program for what has none) */
  normal?: boolean;
  /** what goes by the hair and not by the corner: numbers, and bytes that lie side by side, four and four */
  each?: string[];
  bytes?: string[];
  /** it casts a shadow */
  casts?: boolean;
}

export class Early {
  private trials: Trial[] = [];
  /** the one that is not for its programs alone: with it the light of the room is baked */
  private light: Trial | null = null;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly gl: WebGL2RenderingContext;
  private readonly camera = new THREE.PerspectiveCamera();

  constructor(stage: Stage, studio: Studio) {
    const r = this.renderer = stage.renderer, gl = this.gl = r.getContext() as WebGL2RenderingContext;
    // (when the card is taken away all of them are gone, and nothing waits for them any more. Once it is given back
    // the studio makes its light, and the first picture asks for the rest)
    if (gl.isContextLost()) return;
    stage.canvas.addEventListener('webglcontextlost', () => { this.trials = []; });
    // a room that is lit as the studio is, with next to no shadow maps, and one for what no light falls on
    const room = new THREE.Scene(), dark = new THREE.Scene();
    this.light = this.add((asking) => { studio.light(asking); room.environment = stage.scene.environment; });
    for (const o of stage.scene.children) if (o instanceof THREE.DirectionalLight) {
      const lamp = o.clone();
      lamp.shadow.mapSize.set(4, 4);
      room.add(lamp);
    }
    const picture = stage.sample(), lit = (material: THREE.Material, part?: Part) => this.stand(room, picture, material, part);
    const unlit = (target: THREE.WebGLRenderTarget, material: THREE.Material) => this.stand(dark, target, material);
    const white = new THREE.Color(1, 1, 1), none = { value: 0 }, turn = { value: new THREE.Matrix3() };
    const skin = makeSkinMaterial(flatSkinDetail(), flatSkinPigment()), floor = new THREE.ShadowMaterial(), solid = { normal: true };
    rayFloor(floor, { uniforms: rayUniforms() });
    const lock = { each: ['aHair', 'aMore'], bytes: ['aLit0', 'aLit1', 'aLit2', 'aLit3'] };
    // (whole numbers: with a picture of another kind in this place the rays draw nothing)
    const list = new THREE.DataTexture(new Uint32Array(4), 1, 1, THREE.RGBAIntegerFormat, THREE.UnsignedIntType);
    list.needsUpdate = true;

    // The quick ones first: they keep the driver busy while the others are being compiled, the skin longest of all.
    lit(stage.bg, solid);
    lit(casterMaterial(), { casts: true });
    lit(faceHairMaterial(white, white, none, { own: white }));
    lit(faceHairMaterial(white, white, none));
    unlit(softTarget(), softMaterial());
    unlit(knitTarget(), knitMaterial());
    // (the last pass, from the picture of linear light onto the canvas, three.js keeps to itself: it comes with any picture)
    const { render } = r;
    this.add(() => render.call(r, new THREE.Scene(), this.camera));
    lit(downMaterial(), { each: ['aV', 'aRoot', 'aLie', 'aShape'] });
    lit(fringeMaterial());
    lit(floor, solid);
    unlit(rayTarget(1, 1, rayType(r)), rayMaterial({ uTris: { value: list } }));
    lit(strandMaterial(false), lock);
    lit(strandMaterial(true), lock);
    lit(makeSkirtMaterial(), solid);
    lit(makeSkirtMaterial(true), solid);
    lit(eyeMaterial({ uBlink: none, uEyeIn: turn, uGaze: turn }), solid);
    lit(makeTopMaterial(), solid);
    lit(makeHosieryMaterial().material);
    lit(skin.head, solid);
    lit(skin.material, solid);
    gl.flush();
  }

  /** `draw` is gone through once now, only to ask for its programs, and once more when they are there */
  private add(draw: (asking: boolean) => void): Trial {
    const r = this.renderer, had = new Set(r.info.programs), { render } = r;
    r.render = (scene, camera) => { r.compile(scene, camera); };
    try { draw(true); } finally { r.render = render; }
    const trial = { programs: r.info.programs!.filter((p) => !had.has(p)) as unknown as Program[], draw: () => draw(false) };
    this.trials.push(trial);
    return trial;
  }

  /** a triangle of nothing, of `material`, is drawn into `target` */
  private stand(scene: THREE.Scene, target: THREE.WebGLRenderTarget | null, material: THREE.Material, { normal, each = [], bytes = [], casts = false }: Part = {}) {
    const r = this.renderer, gl = this.gl, triangle = each.length ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry(), mesh = new THREE.Mesh(triangle, material);
    // (three hairs too: if there were only one the driver would take its bytes for something else than those of many)
    const corners = (size: number) => new THREE.BufferAttribute(new Float32Array(3 * size), size), hairs = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(3 * size), size);
    triangle.setAttribute('position', corners(3));
    if (normal) triangle.setAttribute('normal', corners(3));
    mesh.frustumCulled = false;
    mesh.castShadow = casts;
    const trial = this.add((asking) => {
      r.setRenderTarget(target);
      if (asking) {
        // (what draws the shadows three.js keeps to itself as well: it is a material like this one)
        if (casts) r.compile(new THREE.Mesh(triangle, new THREE.MeshDepthMaterial({ side: THREE.DoubleSide })), this.camera, scene);
      } else {
        // the program says what else it takes of a corner or a hair
        const sizes: Record<number, number> = { [gl.FLOAT]: 1, [gl.FLOAT_VEC2]: 2, [gl.FLOAT_VEC3]: 3, [gl.FLOAT_VEC4]: 4 };
        const side = new THREE.InstancedInterleavedBuffer(new Uint8Array(12 * bytes.length), 4 * bytes.length);
        for (const [name, { type }] of Object.entries(program.getAttributes())) if (sizes[type] && !triangle.hasAttribute(name)) {
          triangle.setAttribute(name, bytes.includes(name) ? new THREE.InterleavedBufferAttribute(side, 4, 4 * bytes.indexOf(name), true) : (each.includes(name) ? hairs : corners)(sizes[type]));
        }
        // and which pictures it reads (it draws nothing if two of different kinds are left in one place)
        const { uniforms } = material as THREE.ShaderMaterial, pictures: number[] = [gl.SAMPLER_2D, gl.SAMPLER_3D];
        if (uniforms) for (const { id, type } of program.getUniforms().seq) if (pictures.includes(type)) uniforms[id] ??= { value: null };
      }
      const { needsUpdate } = r.shadowMap;
      r.shadowMap.needsUpdate = casts;
      scene.add(mesh);
      r.render(scene, this.camera);
      scene.remove(mesh);
      r.shadowMap.needsUpdate = needsUpdate;
      r.setRenderTarget(null);
    });
    // (it may be one that another part has asked for already)
    const { currentProgram: program } = r.properties.get(material) as { currentProgram: Program };
    trial.programs.push(program);
  }

  /** draw with those that are there */
  private step() {
    const ready: Trial[] = [], rest: Trial[] = [];
    for (const t of this.trials) (t.programs.every((p) => p.isReady()) ? ready : rest).push(t);
    this.trials = rest;
    // (before its first use three.js asks a program what it takes, and the answer waits for all that was drawn before:
    // so all are asked first, and then all are drawn with)
    for (const { programs } of ready) for (const p of programs) p.getUniforms();
    for (const { draw } of ready) draw();
    if (ready.length) this.gl.flush();
  }

  /**
   * Settled when the driver has compiled half of them, or has been at it for a second: some browsers take many, and
   * nothing else should wait for that long. (A driver that has kept them since another visit has them at once.)
   */
  async half() {
    const asked = [...new Set(this.trials.flatMap((t) => t.programs))], until = performance.now() + 1000;
    // (they are done about in the order they were asked for, and to ask after one takes time: so it is one at a time)
    for (let n = 0; n < asked.length / 2 && !this.gl.isContextLost() && performance.now() < until;) {
      if (asked[n].isReady()) n++; else await new Promise((ok) => { setTimeout(ok, 4); });
    }
  }

  /** the page stops for a moment: whatever waits for it has its turn, and the card is given what is ready for it */
  turn(ms = 0): Promise<void> {
    // (whatever may go wrong with a triangle, the page goes on)
    return new Promise((ok) => { setTimeout(() => { try { this.step(); } finally { ok(); } }, ms); });
  }

  /** settled when all of them have been drawn with (or after so long that the first picture had better ask for the rest) */
  async done() {
    const until = performance.now() + 20000;
    while (this.trials.length && performance.now() < until) await this.turn(4);
    // (the first picture asks for programs, but nothing after this would bake the light)
    if (this.trials.some((t) => t === this.light)) this.light!.draw();
  }
}
