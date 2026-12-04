import * as THREE from 'three';
import { Stage } from './render/renderer';
import { OrbitCam } from './interact/camera';
import { BodyMesh, NU } from './body/bodyMesh';
import { Skeleton } from './body/skeleton';
import { BodyCollider } from './body/sdf';
import { PoseController } from './body/ik';
import { Skirt, type SkirtSnapshot } from './sim/skirt';
import { Hosiery, type HosSnapshot } from './sim/hosiery';
import { makeSkinMaterial } from './render/skinMaterial';
import { makeSkirtMaterial, makeWaistband } from './render/skirtMaterial';
import { FABRIC_COLORS, makeHosieryMaterial, tauForDenier } from './render/hosieryMaterial';
import { Pointer } from './interact/pointer';
import { AudioEngine } from './audio/audio';
import { UI } from './ui/ui';

const STEP = 1 / 60;
const canvas = document.getElementById('stage') as HTMLCanvasElement;
const stage = new Stage(canvas);
const cam = new OrbitCam(stage.camera);
const audio = new AudioEngine();

// ------------------------------------------------------------------ body
const body = new BodyMesh();
const skel = new Skeleton();
const collider = new BodyCollider();
collider.bind(skel.o, skel.R, skel.restO);
const pose = new PoseController(skel);

const rPos = new Float32Array(body.nRender * 3);
const rNrm = new Float32Array(body.nRender * 3);
const rRest = new Float32Array(body.nRender * 3);
for (let r = 0; r < body.nRender; r++) {
  const v = body.rMap[r] * 3;
  rRest[r * 3] = body.rest[v]; rRest[r * 3 + 1] = body.rest[v + 1]; rRest[r * 3 + 2] = body.rest[v + 2];
}
const skinGeo = new THREE.BufferGeometry();
skinGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3).setUsage(THREE.DynamicDrawUsage));
skinGeo.setAttribute('normal', new THREE.BufferAttribute(rNrm, 3).setUsage(THREE.DynamicDrawUsage));
skinGeo.setAttribute('uv', new THREE.BufferAttribute(body.rUV, 2));
skinGeo.setAttribute('aRest', new THREE.BufferAttribute(rRest, 3));
skinGeo.setIndex(new THREE.BufferAttribute(body.indices, 1));
const skin = new THREE.Mesh(skinGeo, makeSkinMaterial());
skin.frustumCulled = false;
skin.castShadow = true;
skin.receiveShadow = true;
stage.scene.add(skin);

// --------------------------------------------------------------- hosiery
const hos = new Hosiery(body);
const hPos = new Float32Array(body.nRender * 3);
const hNrm = new Float32Array(body.nRender * 3);
const hStretch = new Float32Array(body.nRender);
const hosGeo = new THREE.BufferGeometry();
hosGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3).setUsage(THREE.DynamicDrawUsage));
hosGeo.setAttribute('normal', new THREE.BufferAttribute(hNrm, 3).setUsage(THREE.DynamicDrawUsage));
hosGeo.setAttribute('uv', new THREE.BufferAttribute(body.rUV, 2));
hosGeo.setAttribute('aSide', new THREE.BufferAttribute(body.rSide, 1));
hosGeo.setAttribute('aStretch', new THREE.BufferAttribute(hStretch, 1).setUsage(THREE.DynamicDrawUsage));
{
  // only the cells below the waist line of the tights, plus the gusset
  const src = body.gIndices;
  const out: number[] = [];
  for (let c = 0; c < body.nCells; c++) {
    if (!hos.cellOK[c]) continue;
    for (let k = 0; k < 6; k++) out.push(src[c * 6 + k]);
  }
  for (let k = body.nCells * 6; k < src.length; k++) out.push(src[k]);
  hosGeo.setIndex(out);
}
const hosMat = makeHosieryMaterial(hos.tex[0], hos.tex[1]);
const hosMesh = new THREE.Mesh(hosGeo, hosMat.material);
hosMesh.frustumCulled = false;
hosMesh.receiveShadow = true;
hosMesh.renderOrder = 2;
stage.scene.add(hosMesh);

// ----------------------------------------------------------------- skirt
const skirt = new Skirt();
skirt.settle(collider, skel);
const skirtGeo = new THREE.BufferGeometry();
skirtGeo.setAttribute('position', new THREE.BufferAttribute(skirt.pos, 3).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('normal', new THREE.BufferAttribute(skirt.nrm, 3).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('uv', new THREE.BufferAttribute(skirt.uv, 2).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('aAng', new THREE.BufferAttribute(skirt.ang, 2).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('aTear', new THREE.BufferAttribute(skirt.tear, 1).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('aFade', new THREE.BufferAttribute(skirt.fade, 1).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setIndex(new THREE.BufferAttribute(skirt.index, 1).setUsage(THREE.DynamicDrawUsage));
const skirtMesh = new THREE.Mesh(skirtGeo, makeSkirtMaterial());
skirtMesh.frustumCulled = false;
skirtMesh.castShadow = true;
skirtMesh.receiveShadow = true;
stage.scene.add(skirtMesh);
const waistband = makeWaistband();
stage.scene.add(waistband);

function syncBuffers() {
  const map = body.rMap;
  const bp = body.pos, bn = body.nrm, hp = hos.pos, hn = hos.nrm, hs = hos.stretch;
  for (let r = 0; r < body.nRender; r++) {
    const u = map[r], v = u * 3, o = r * 3;
    rPos[o] = bp[v]; rPos[o + 1] = bp[v + 1]; rPos[o + 2] = bp[v + 2];
    rNrm[o] = bn[v]; rNrm[o + 1] = bn[v + 1]; rNrm[o + 2] = bn[v + 2];
    hPos[o] = hp[v]; hPos[o + 1] = hp[v + 1]; hPos[o + 2] = hp[v + 2];
    hNrm[o] = hn[v]; hNrm[o + 1] = hn[v + 1]; hNrm[o + 2] = hn[v + 2];
    hStretch[r] = hs[u];
  }
  skinGeo.attributes.position.needsUpdate = true;
  skinGeo.attributes.normal.needsUpdate = true;
  hosGeo.attributes.position.needsUpdate = true;
  hosGeo.attributes.normal.needsUpdate = true;
  hosGeo.attributes.aStretch.needsUpdate = true;

  if (skirt.indexDirty) {
    skirt.rebuildIndex();
    skirtGeo.index!.needsUpdate = true;
  }
  skirtGeo.setDrawRange(0, skirt.indexCount);
  if (skirt.attrDirty) {
    skirt.attrDirty = false;
    skirt.updateNormals();
    for (const k of ['position', 'normal', 'uv', 'aAng', 'aTear', 'aFade']) skirtGeo.attributes[k].needsUpdate = true;
  }
}

// ------------------------------------------------------------ undo stack
interface Snap { hos: HosSnapshot; skirt: SkirtSnapshot }
const undoStack: Snap[] = [];
let pending: Snap | null = null;
let gestureDamaged = false;

function refreshButtons() {
  ui.setUndoEnabled(undoStack.length > 0);
  ui.setMendEnabled(hos.damaged || skirt.damaged);
}

function undoLast() {
  const s = undoStack.pop();
  if (!s) return;
  hos.restore(s.hos);
  skirt.restore(s.skirt);
  refreshButtons();
}

// ---------------------------------------------------------------- UI
let debugOn = new URLSearchParams(location.search).has('debug');
const ui = new UI({
  setTool: (t) => { pointer.tool = t; },
  undo: undoLast,
  mend: () => {
    audio.mend();
    hos.mend();
    skirt.mend();
    undoStack.length = 0;
    setTimeout(refreshButtons, 1100);
    ui.setUndoEnabled(false);
  },
  setColor: (id) => {
    const c = FABRIC_COLORS.find((x) => x.id === id)!;
    hosMat.uniforms.uFiber.value.set(c.fiber);
    hosMat.material.sheenColor.setRGB(c.sheen[0], c.sheen[1], c.sheen[2]);
  },
  setDenier: (d) => {
    hos.denier = d;
    hosMat.uniforms.uTau.value = tauForDenier(d);
  },
  resetPose: () => pose.reset(),
  setMarch: (on) => { pose.marching = on; if (!on) pose.reset(); },
  resetView: () => cam.reset(),
  screenshot: () => {
    stage.render();
    const a = document.createElement('a');
    a.download = `liuzhi-${Date.now()}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  },
  setVolume: (v) => audio.setVolume(v),
  setMuted: (m) => audio.setMuted(m),
  setHosStrength: (x) => { hos.strength = x; },
  setSkirtStrength: (x) => { skirt.strength = x; },
  setQuality: (pr) => stage.setQuality(pr, stage.key.castShadow),
  setShadows: (on) => { stage.key.castShadow = on; },
  setDebug: (on) => { debugOn = on; if (!on) ui.setDebug(null); },
  click: () => { audio.unlock(); audio.click(); },
});

const pointer = new Pointer(canvas, stage.camera, cam, body, hos, skirt, pose, {
  firstGesture: () => audio.unlock(),
  beforeGrab: () => {
    pending = { hos: hos.snapshot(), skirt: skirt.snapshot() };
    gestureDamaged = false;
  },
  afterGrab: () => {
    if (pending && gestureDamaged) {
      undoStack.push(pending);
      if (undoStack.length > 12) undoStack.shift();
    }
    pending = null;
    refreshButtons();
  },
  cursor: (c) => { canvas.style.cursor = c; },
});

// ------------------------------------------------------------- main loop
const timing = { skin: 0, skirt: 0, hos: 0, frame: 0, fps: 60 };
const lp = (key: keyof typeof timing, v: number) => { timing[key] += (v - timing[key]) * 0.06; };
const proj = new THREE.Vector3();
let acc = 0;
let last = performance.now();
let frames = 0;

function simulate() {
  pose.update(STEP);
  skel.update();
  let t = performance.now();
  body.skin(skel);
  let maxMove = 0;
  const bp = body.pos, pp = body.prevPos;
  for (let v = 0; v < body.n * 3; v += 15) {
    const m = Math.abs(bp[v] - pp[v]) + Math.abs(bp[v + 1] - pp[v + 1]) + Math.abs(bp[v + 2] - pp[v + 2]);
    if (m > maxMove) maxMove = m;
  }
  lp('skin', performance.now() - t);
  t = performance.now();
  skirt.step(STEP, collider, skel, maxMove);
  lp('skirt', performance.now() - t);
  t = performance.now();
  hos.step(STEP);
  lp('hos', performance.now() - t);

  if (hos.evDamaged || skirt.evSplits > 0) gestureDamaged = true;
  // sound
  const tearing = hos.evTears + hos.evLadder > 0;
  const px = tearing ? hos.evPanX : skirt.evPanX;
  proj.set(px, 0.7, 0).project(stage.camera);
  audio.update(STEP, {
    hosTears: hos.evTears,
    ladder: hos.evLadder,
    skirtSplits: skirt.evSplits,
    snap: hos.evSnap,
    strain: Math.max(hos.grabbing ? hos.evStrain : 0, skirt.grabbing ? (skirt.evStrain - 1.05) / 0.3 : 0),
    skirtSpeed: skirt.evSpeed,
    slide: hos.evSlide,
    pan: Math.max(-1, Math.min(1, proj.x)) * 0.7,
  });
  if (hos.evTears + hos.evLadder + skirt.evSplits > 0) ui.setMendEnabled(true);
  hos.evTears = hos.evLadder = hos.evSnap = 0;
  skirt.evSplits = 0;
}

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  lp('frame', dt * 1000);
  acc += dt;
  let steps = 0;
  while (acc >= STEP && steps < 2) {
    simulate();
    acc -= STEP;
    steps++;
  }
  if (acc > STEP) acc = 0;
  pointer.update();
  syncBuffers();
  cam.update(dt);
  stage.render();
  if (debugOn && ++frames % 12 === 0) {
    timing.fps = 1000 / timing.frame;
    ui.setDebug(
      `${timing.fps.toFixed(0)} fps  skin ${timing.skin.toFixed(1)}  skirt ${timing.skirt.toFixed(1)}  tights ${timing.hos.toFixed(1)} ms  awake ${hos.nAwake}  skirt pts ${skirt.n}`,
    );
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.addEventListener('resize', () => stage.resize());
window.addEventListener('keydown', (e) => {
  if (e.key === '1') { ui.setTool('pose'); pointer.tool = 'pose'; }
  if (e.key === '2') { ui.setTool('tear'); pointer.tool = 'tear'; }
  if (e.key === 'h' || e.key === 'H') { ui.toggleImmersion(); }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    audio.click();
    undoLast();
  }
});
if (debugOn) ui.setDebug('');

// deterministic hooks for verification and scripting
(window as any).__lab = {
  stage, cam, body, skel, pose, skirt, hos, audio, pointer, timing, ui,
  setPose(side: number, p: Partial<{ flex: number; abd: number; knee: number; twist: number }>) {
    Object.assign(pose.target[side], p);
  },
  /** punch a hole in the tights: side 0/1, u in 0..1 around the leg, y height in metres */
  tearAt(side: number, u: number, y: number, radius = 1) {
    let j = 1;
    while (j < 190 && body.rest[body.vid(side, 0, j) * 3 + 1] > y) j++;
    hos.punch(side, Math.round(u * NU) % NU, j, radius);
    refreshButtons();
  },
  /** show only the bare body (hides the skirt, waistband and tights) */
  bare(on: boolean) {
    hosMesh.visible = skirtMesh.visible = waistband.visible = !on;
    this.tick(1);
  },
  /** jump the camera: azimuth, polar angle, distance, target height */
  view(az: number, pol: number, dist: number, y: number) {
    const c = cam as any;
    c.az = c.tAz = az; c.pol = c.tPol = pol; c.dist = c.tDist = dist; c.target.y = c.tY = y;
    this.tick(1);
  },
  /** advance the simulation synchronously (works even when the page is not animating) */
  tick(n = 1) {
    for (let i = 0; i < n; i++) { simulate(); pointer.update(); }
    syncBuffers();
    cam.update(STEP * n);
    stage.render();
  },
  /** grab the cloth under a screen point and drag it to another over `frames` simulated frames */
  grabDrag(x0: number, y0: number, x1: number, y1: number, frames = 40, hold = 10, release = true) {
    const ev = (type: string, x: number, y: number) =>
      canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, pointerId: 7, pointerType: 'mouse', bubbles: true }));
    ev('pointerdown', x0, y0);
    for (let i = 1; i <= frames; i++) {
      ev('pointermove', x0 + ((x1 - x0) * i) / frames, y0 + ((y1 - y0) * i) / frames);
      this.tick(1);
    }
    this.tick(hold);
    if (release) ev('pointerup', x1, y1);
    return { holes: hos.holeCount, skirtPts: skirt.n, undo: undoStack.length, awake: hos.nAwake };
  },
};
