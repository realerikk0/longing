import * as THREE from 'three';
import { makeHairdo, makeParts } from './body/makeParts';
import { made } from './body/prebuilt';
import { Stage } from './render/renderer';
import { HOME, OrbitCam } from './interact/camera';
import { BodyMesh, J_TOES, NU } from './body/bodyMesh';
import { Skeleton } from './body/skeleton';
import { Balance, type Pull } from './body/balance';
import { Flesh } from './body/flesh';
import { BodyCollider, DIM } from './body/sdf';
import { PoseController } from './body/ik';
import { LP, Loose, partOfLeg, partOfUpper, type Slack } from './body/loose';
import { ARM_BONES, Skinned, UB, UpperRig } from './body/upperBody';
import { Carriage } from './body/carriage';
import { Idle } from './body/idle';
import { pickCharacter } from './body/characters';
import { Occluder } from './body/occluder';
import { skinNet, underNet } from './body/upperMesh';
import { headMesh } from './body/headModel';
import { paintHead, upperRegions, upperTissue } from './render/upperSkin';
import { EYE_COLORS, Eyes, type EyeColor } from './render/eyes';
import { HeadSplat, loadHeadSplatConfig } from './render/headSplat';
import { HeadHair } from './render/headHair';
import { FACE_LIGHT } from './render/lamps';
import { makeHair, veilAt } from './body/hairStrands';
import { HAIRDOS, isHairdo, pickHairdo } from './body/hairdos';
import { Top } from './render/topMaterial';
import { Sash } from './render/sash';
import { SHOE } from './body/shoe';
import { Shoes } from './render/shoes';
import { Jewels } from './render/jewels';
import { LEN, SKIRT_SUPPORT, SU, Skirt, Y_WAIST, type SkirtSnapshot } from './sim/skirt';
import { Hosiery, type HosSnapshot } from './sim/hosiery';
import { Studio } from './render/studio';
import { SCENES } from './render/scenes';
import { OUTFITS, wear, type Wardrobe } from './render/outfits';
import { Early } from './render/early';
import { SHARED, syncShared } from './render/shade';
import { flatSkinDetail, flatSkinPigment, makeSkinDetail, makeSkinPigment } from './render/skinDetail';
import { skinOpenness, skinRegions, skinTissue, toRender } from './render/skinRegions';
import { makeSkinMaterial } from './render/skinMaterial';
import { placeHands } from './render/nails';
import { makeScatterLUT } from './render/skinScatter';
import { makeSkirtMaterial, makeWaistband, poseBand, updateBandNormals } from './render/skirtMaterial';
import { SkirtFringe } from './render/skirtFringe';
import { FABRIC_COLORS, makeHosieryMaterial, tauForDenier } from './render/hosieryMaterial';
import { KnitBuffer } from './render/knitBuffer';
import { Rays, rayFloor } from './render/rays';
import type { RayPart } from './render/rayTree';
import { KnitMesh } from './render/knitMesh';
import { BodyHair } from './render/bodyHair';
import { Pointer, type Poser } from './interact/pointer';
import { AudioEngine } from './audio/audio';
import { IDLES, UI, WEARS } from './ui/ui';
import css from './ui/ui.css?inline';

// (the page itself has only what it shows until there is a picture: index.html)
const styles = document.head.appendChild(document.createElement('style'));
styles.textContent = css;
import.meta.hot?.accept('./ui/ui.css?inline', (now) => { styles.textContent = now?.default; });

const STEP = 1 / 60;
// (what takes long goes to the workers first, and is waited for where it is wanted)
const parts = makeParts();
const canvas = document.getElementById('stage') as HTMLCanvasElement;
const stage = new Stage(canvas);
const studio = new Studio(stage);
const early = new Early(stage, studio);
// (on a first visit the driver has all the shaders to compile, and the picture waits longer for those than for the
// parts. Both at once would share the processors: so the workers let it go ahead)
void early.half().finally(parts.work);
// (the workers start only while the page stands still: from here on it is busy, and they would wait for a second)
await parts.begun;
await early.turn();
const cam = new OrbitCam(stage.camera);
const audio = new AudioEngine();

// ------------------------------------------------------------------ body
const body = new BodyMesh();
await early.turn();
const skel = new Skeleton();
const collider = new BodyCollider();
collider.bind(skel.o, skel.R, skel.restO);
const pose = new PoseController(skel);
const balance = new Balance(skel, body);
balance.aim = pose.target;
// her shoes: she stands in them from the first, so that what is hung on her next hangs from where she stands
const shoes = new Shoes(body, skel);
let shoesOn = true;
balance.shoes(shoes.low);
balance.wear(true, true);
balance.update(STEP);
skel.update();
stage.scene.add(shoes.group);
const flesh = body.flesh = new Flesh(body);
/** the leg a bone belongs to (-1: the pelvis, which is neither's) */
const legOf = (bone: number) => (bone === 0 ? -1 : bone >= 4 ? 1 : 0);
/** what of the body the pointer rests on: the vertex under it (-1: none) */
let under = -1;
/** and the foot it is on, if it is on one (-1: none): a foot that is come near stirs its toes, once */
let onFoot = -1;
/** the vertex a finger came down on to take a leg, while it holds it (-1: none) */
let pressed = -1;

// ------------------------------------------------------- above the waist
// The trunk, the arms and the head hang on bones of their own over the pelvis. Their skin (what
// of it the top leaves bare) is drawn as part of the one skin of the figure: its vertices come
// after those of the legs in everything the renderer is given.
const rig = new UpperRig(skel);
const carriage = new Carriage(rig);
// what she does by herself while she stands and nobody is at her (idle.ts)
const idle = new Idle();
idle.on = IDLES;
carriage.gesture = idle.gesture;
// let go, her limbs hang on her as their weight has them (loose.ts)
const loose = new Loose(skel, rig, body, balance, pose, { low: shoes.low, pitch: SHOE.pitch, shod: () => balance.shod });
loose.skirt(SKIRT_SUPPORT, Y_WAIST - LEN);
// The foot cannot be made rigid halfway through a change of shoes.
let pendingLoose: Slack = 'off';
/** she is let go, or stands by herself; whoever asks for the one has asked the other to end */
function setLoose(mode: Slack) {
  if (mode !== 'off') pose.marching = false;
  pendingLoose = balance.changingShoes ? mode : 'off';
  if (pendingLoose === 'off') loose.set(mode);
  wake();
}
// (what needs none of the parts from the workers is set up while the page would only wait for them)
const skirt = new Skirt();
skirt.skin = body;
skirt.settle(collider, skel);
await early.turn();
// where the skirt hangs, for the shading of what is under it
skirt.updateSpan();
const waistband = makeWaistband();
const hos = new Hosiery(body);
// the tone and polish of the skin from place to place; what lies under it, and how it is made
const regions = skinRegions(body), tissue = skinTissue(body);
// the eyes: set in the head, they look at whoever looks, and blink while the figure stirs
const eyes = new Eyes();
stage.scene.add(eyes.group);
const drawn = early.done();
await parts('skin.head', 'skin.chest', 'skin.hands', 'under');
const bare = skinNet();
const upper = new Skinned(bare);
upper.skin(rig, true);
/** the skin the top covers: it is drawn, and goes with the bones, only while the top is off */
const covered = new Skinned(made('under', underNet));
covered.skin(rig, true);
let topOn = true;
/**
 * Vertices of the skin: the legs', then those above the waist that always show, then those the
 * top covers. The last are at the end of everything, so that all of it stops short of them
 * while the top is worn. (The head's are the first of those above the waist.)
 */
const N_LEGS = body.nRender, N_BARE = N_LEGS + upper.n, N_SKIN = N_BARE + covered.n;
const I_BARE = body.indices.length + upper.indices.length;
const skinIndex = new Uint32Array(I_BARE + covered.indices.length);
skinIndex.set(body.indices);
for (let i = 0; i < upper.indices.length; i++) skinIndex[body.indices.length + i] = upper.indices[i] + N_LEGS;
for (let i = 0; i < covered.indices.length; i++) skinIndex[I_BARE + i] = covered.indices[i] + N_BARE;
/** the bones above the waist are moved to where the pelvis and the arms have them, and what hangs on them with them */
function skinUpper() {
  rig.update(skel);
  headHair.step(rig, STEP);
  let same = true;
  for (let k = 0; k < rigWas.length && same; k++) if (rigWas[k] !== rig.dq[k]) same = false;
  // (once more after they have come to rest: what is kept of the step before then stands where they do)
  if (same) { if (upperStill++ > 0) return; } else upperStill = 0;
  rigWas.set(rig.dq);
  upper.skin(rig);
  jewels.skin(rig);
  if (topOn) top.sk.skin(rig); else covered.skin(rig);
  occluder().sk.skin(rig);
  upperNew = true;
}
const rigWas = new Float64Array(rig.dq.length);
/** it is not yet with the graphics card as the last step left it; steps since its bones last moved */
let upperNew = true, upperStill = 0;

const rPos = new Float32Array(N_SKIN * 3);
const rNrm = new Float32Array(N_SKIN * 3);
const rRest = new Float32Array(N_SKIN * 3);
rRest.set(upper.rest, N_LEGS * 3);
rRest.set(covered.rest, N_BARE * 3);
for (let r = 0; r < body.nRender; r++) {
  const v = body.rMap[r] * 3;
  rRest[r * 3] = body.rest[v]; rRest[r * 3 + 1] = body.rest[v + 1]; rRest[r * 3 + 2] = body.rest[v + 2];
}
// where a vertex of the skin is in the grid, and where it lies at rest
const aUV = new THREE.BufferAttribute((() => { const uv = new Float32Array(N_SKIN * 2); uv.set(body.rUV); return uv; })(), 2);
const aRest = new THREE.BufferAttribute(rRest, 3);
const rRegion = toRender(body, regions, 4, new Float32Array(N_SKIN * 4));
rRegion.set(upperRegions(upper), N_LEGS * 4);
rRegion.set(upperRegions(covered), N_BARE * 4);
const aRegion = new THREE.BufferAttribute(rRegion, 4);
const skinGeo = new THREE.BufferGeometry();
skinGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3).setUsage(THREE.DynamicDrawUsage));
skinGeo.setAttribute('normal', new THREE.BufferAttribute(rNrm, 3).setUsage(THREE.DynamicDrawUsage));
skinGeo.setAttribute('uv', aUV);
skinGeo.setAttribute('aRest', aRest);
const rRestN = toRender(body, body.restN, 3, new Float32Array(N_SKIN * 3));
rRestN.set(upper.restN, N_LEGS * 3);
rRestN.set(covered.restN, N_BARE * 3);
skinGeo.setAttribute('aRestN', new THREE.BufferAttribute(rRestN, 3));
skinGeo.setAttribute('aRegion', aRegion);
const rTissue = toRender(body, tissue, 4, new Float32Array(N_SKIN * 4));
rTissue.set(upperTissue(upper), N_LEGS * 4);
rTissue.set(upperTissue(covered), N_BARE * 4);
skinGeo.setAttribute('aTissue', new THREE.BufferAttribute(rTissue, 4));
// what is painted on the head (the rest has none of it)
const rFace = new Float32Array(N_SKIN * 4);
// (.z: -1 marks the skin of the legs, which the shader cuts off at the seam above the waist while the top is off)
for (let v = 0; v < N_SKIN; v++) { rFace[v * 4 + 2] = v < N_LEGS ? -1 : 0; rFace[v * 4 + 3] = 1; }
placeHands(bare.hands.place, N_LEGS + upper.n, rFace);
paintHead(headMesh(), N_LEGS, rRegion, rTissue, rFace);
skinGeo.setAttribute('aFace', new THREE.BufferAttribute(rFace, 4));
skinGeo.setIndex(new THREE.BufferAttribute(skinIndex, 1));
skinGeo.setDrawRange(0, I_BARE);
// (the head is drawn with a material of its own)
const I_HEAD = body.indices.length;
skinGeo.addGroup(0, I_HEAD, 0);
skinGeo.addGroup(I_HEAD, bare.head.count, 1);
skinGeo.addGroup(I_HEAD + bare.head.count, skinIndex.length - I_HEAD - bare.head.count, 0);
// who stands there (body/characters.ts): her build is in the figure already, the rest of her is put on here
const who = pickCharacter();
const skinMat = makeSkinMaterial(flatSkinDetail(), flatSkinPigment());
skinMat.uniforms.uSkinTint.value.fromArray(who.skin);
Object.assign(skinMat.uniforms, eyes.uniforms);
/** the time the eyes and the hair have not yet been told of, seconds; whether the figure stirs */
const eyeClock = { dt: 0, lively: false };
/** the down of the body (render/bodyHair.ts): grown once the first frame is out */
let hair: BodyHair | null = null;
let hairOn = true;
/**
 * The parts of the skin's look that take a moment to work out: how open each fold of the body
 * is to the sky, the tile of its fine relief, how light spreads under it, and the hair that
 * grows on it. The first frame goes out without them.
 */
let refined = false;
function refineSkin() {
  if (refined) return;
  refined = true;
  skinOpenness(body, regions);
  toRender(body, regions, 4, rRegion);
  aRegion.needsUpdate = true;
  skinMat.uniforms.uDetail.value.dispose();
  skinMat.uniforms.uDetail.value = makeSkinDetail(stage.renderer.capabilities.getMaxAnisotropy()).texture;
  skinMat.uniforms.uPigment.value.dispose();
  skinMat.uniforms.uPigment.value = makeSkinPigment();
  skinMat.uniforms.uScatter.value.dispose();
  skinMat.uniforms.uScatter.value = makeScatterLUT();
  hair = new BodyHair(body, rRest, rRestN, (v) => regions[v * 4 + 3], rays.uniforms, rays.lamps);
  hair.mesh.visible = hairOn;
  hair.sync(rPos, rNrm);
  stage.scene.add(hair.mesh);
  wake();
}
const skin = new THREE.Mesh(skinGeo, [skinMat.material, skinMat.head]);
skin.frustumCulled = false;
skin.castShadow = true;
skin.receiveShadow = true;
stage.scene.add(skin);

// --------------------------------------------------------------- hosiery
const knit = new KnitMesh(body, hos, rRest);
const hosGeo = knit.geometry;
SHARED.uTex0.value = hos.tex[0];
SHARED.uTex1.value = hos.tex[1];
SHARED.uTrack.value = hos.ladderTex;
hos.denier = WEARS.denier;
SHARED.uTau.value = tauForDenier(hos.denier);
const hosMat = makeHosieryMaterial();
hosMat.uniforms.uPinch.value = hos.pinch.at;
hosMat.uniforms.uPinchN.value = hos.pinch.n;
hosMat.uniforms.uPinchU.value = hos.pinch.u;
hosMat.uniforms.uPinchV.value = hos.pinch.v;
hosMat.uniforms.uPinchDir.value = hos.pinch.dir;
const hosMesh = new THREE.Mesh(hosGeo, hosMat.material);
hosMesh.frustumCulled = false;
hosMesh.receiveShadow = true;
hosMesh.renderOrder = 2;
stage.scene.add(hosMesh);
const knitBuf = new KnitBuffer(hosGeo);
/** the picture: first the rays, and what the tights keep from the skin, then everything */
function draw() {
  // (what hangs on the head goes with it as it is shown, which may be between two steps: see `shown`)
  const now = rig.between(shown.at);
  eyes.update(now, stage.camera.position, eyeClock.dt, eyeClock.lively);
  headSplat?.update(now);
  if (headHair.update(now, Math.min(eyeClock.dt, 0.05), eyeClock.lively)) stage.renderer.shadowMap.needsUpdate = true;
  jewels.update(now, eyeClock.dt);
  eyeClock.dt = 0;
  if (hair) hair.range = cam.away;
  headHair.range = cam.away;
  rays.update(stage.renderer);
  knitBuf.render(stage.renderer, stage.camera);
  stage.render();
}

// ----------------------------------------------------------------- skirt
const hemTex = new THREE.DataTexture(skirt.span, SU, 2, THREE.RGBAFormat, THREE.FloatType);
hemTex.needsUpdate = true;
SHARED.uHem.value = hemTex;
const skirtGeo = new THREE.BufferGeometry();
// (four corners to every cell of the cloth: the pleats are drawn into the simulated surface, see Skirt.updatePleats)
skirtGeo.setAttribute('position', new THREE.BufferAttribute(skirt.rPos, 3).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('normal', new THREE.BufferAttribute(skirt.rNrm, 3).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('uv', new THREE.BufferAttribute(skirt.rUV, 2));
skirtGeo.setAttribute('aCloth', new THREE.BufferAttribute(skirt.rCloth, 2));
skirtGeo.setAttribute('aAng', new THREE.BufferAttribute(skirt.rAng, 2));
skirtGeo.setAttribute('aTear', new THREE.BufferAttribute(skirt.rTear, 1).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('aFade', new THREE.BufferAttribute(skirt.rFade, 1).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('aFold', new THREE.BufferAttribute(skirt.rFold, 4).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('aOver', new THREE.BufferAttribute(skirt.rOver, 2).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setAttribute('aOut', new THREE.BufferAttribute(skirt.rOut, 3).setUsage(THREE.DynamicDrawUsage));
skirtGeo.setIndex(new THREE.BufferAttribute(skirt.index, 1).setUsage(THREE.DynamicDrawUsage));
const skirtMesh = new THREE.Mesh(skirtGeo, makeSkirtMaterial());
skirtMesh.frustumCulled = false;
skirtMesh.castShadow = true;
skirtMesh.receiveShadow = true;
stage.scene.add(skirtMesh);
stage.scene.add(waistband);
// the yarn ends that stand out of the skirt where it is torn
const fringe = new SkirtFringe();
stage.scene.add(fringe.mesh);
// The waistband is worn on the pelvis and goes where it goes. (Its vertices are moved, not the
// mesh: the shaders take where a vertex is for where it is in the room.)
const bandPos = waistband.geometry.attributes.position as THREE.BufferAttribute;
const bandNrm = waistband.geometry.attributes.normal as THREE.BufferAttribute;
const bandRest = { pos: (bandPos.array as Float32Array).slice(), nrm: (bandNrm.array as Float32Array).slice(), at: new Float64Array(12).fill(NaN), rise: new Float32Array(SU) };
// What the rays from the skin and the floor may find in their way: the legs, the rest of the
// figure and its top (as one coarse mesh: body/occluder.ts), the hair, and the
// skirt and its waistband while they are worn (render/rays.ts). The tights lie on the skin: they keep
// light from it, but no ray from it runs into them.
const legsPos = rPos.subarray(0, N_LEGS * 3), legsSkin = Int32Array.from({ length: N_LEGS }, (_, v) => v);
/** all of the figure and what it wears, as it is shown now (what one points at is looked for here too: interact/pointer.ts) */
const standing = (): RayPart[] => {
  const o = occluder();
  const parts: RayPart[] = [{ pos: legsPos, index: body.indices, count: body.indices.length, skin: legsSkin }, { pos: o.shown, index: o.sk.indices, count: o.sk.indices.length, skin: o.skin }, { pos: headHair.pos, index: headHair.indices, count: headHair.indices.length }];
  if (skirtMesh.visible) parts.push({ pos: skirt.rPos, index: skirt.index, count: skirt.indexCount, cut: true });
  if (waistband.visible) {
    const idx = waistband.geometry.index!;
    parts.push({ pos: bandPos.array as Float32Array, index: idx.array, count: idx.count });
  }
  return parts;
};
const rays = new Rays(stage.renderer, rPos, rNrm, standing);
rays.skinLive = N_BARE;
rays.calmFrom = N_LEGS;
rays.rings = [body.jCrotch, J_TOES - 1];
rays.hands = [N_BARE - bare.hands.place.length / 3, N_BARE];
Object.assign(skinMat.uniforms, rays.uniforms);
rays.lamps = stage.scene.children.filter((o): o is THREE.DirectionalLight => (o as THREE.DirectionalLight).isDirectionalLight);
rayFloor(stage.floor.material, rays);

// ------------------------------------------------------ the top, the hair
// These take the workers longest, so they come last. While the page waits for them, the graphics
// card puts together the programs of what is there already.
stage.prepare();
await parts('top', 'sash', 'occluder');
const top = new Top(rig);
stage.scene.add(top.mesh);
/** the sash of the dress and its bow: worn on the pelvis, its ends on the skirt */
const sash = new Sash(skirt);
stage.scene.add(sash.mesh, sash.ends);
// her jewellery: a chain round the neck, and what hangs at her ears
const jewels = new Jewels(rig);
stage.scene.add(jewels.group);
/** what the rays run into above the waist: with the top on, and (made when it is first wanted) without */
const inWay: { on: Occluder; off: Occluder | null } = { on: new Occluder(rig, true, [upper.rest], [N_LEGS]), off: null };
const occluder = () => (topOn ? inWay.on : (inWay.off ??= new Occluder(rig, false, [upper.rest, covered.rest], [N_LEGS, N_BARE])));
stage.prepare();
await parts('hair', 'hair.net');
// (the hair goes with the head and the back, and what hangs swings a little)
let headHair = new HeadHair(rig, rays.lamps);
headHair.tint(who.hairTint);
stage.scene.add(headHair.mesh);
/** what the hair keeps of the light from the skin under it and from the top about the neck */
function shadeOfHair() {
  // (.w: how much of the soft light before the face the hair lets through to the skin, 2 mm over it, as she stands: at rest the arms are held out, and would reach out of the shade of the hair)
  // (the hair is laid about her as she stands barefoot: in her shoes all of this stands so much higher, and is looked up that much lower)
  const up = balance.raised;
  for (const [m, from] of [[upper, N_LEGS], [covered, N_BARE]] as const) for (let v = 0, o = 0; v < m.n; v++, o += 3) {
    rFace[(from + v) * 4 + 3] = veilAt(headHair.veil, m.pos[o] + 0.002 * m.nrm[o], m.pos[o + 1] - up + 0.002 * m.nrm[o + 1], m.pos[o + 2] + 0.002 * m.nrm[o + 2]);
  }
  skinGeo.getAttribute('aFace').needsUpdate = true;
  top.under(headHair.veil);
}
shadeOfHair();
/** the hairstyle she wears, and the one that is being made for her, if any */
let hairdo = pickHairdo(), hairdoNext: Promise<void> | null = null;
/**
 * Another hairstyle. Its hair is made away from the page (a second or two), and takes the place of
 * the one she wears between two pictures: the shade on the skin and the top, the shadow and what
 * the rays run into go with it. While one is being made a second wish waits for it.
 */
function setHairdo(id: string): Promise<void> {
  const wish = (hairdoNext ?? Promise.resolve()).then(async () => {
    if (id === hairdo || !isHairdo(id)) return;
    const dirs = rays.lamps.slice(0, 4).map((l) => new THREE.Vector3().subVectors(l.position, l.target.position).normalize().toArray());
    const part = (await makeHairdo(id)) as ReturnType<typeof makeHair> | undefined;
    // (made here where there is no worker for it, or where that one made it for other lamps than those that are there)
    const lit = part && part.lamps.length === dirs.length && part.lamps.every((d, i) => d.every((v, k) => Math.abs(v - dirs[i][k]) < 1e-6));
    const next = new HeadHair(rig, rays.lamps, lit ? part : makeHair(dirs, FACE_LIGHT, HAIRDOS[id]));
    next.tint(who.hairTint);
    next.mesh.visible = headHair.mesh.visible;
    next.range = headHair.range;
    stage.scene.add(next.mesh);
    // (its programs are those of the hair she wore: asked for before that one gives them back, they need not be put together a second time)
    stage.prepare();
    stage.scene.remove(headHair.mesh);
    headHair.dispose();
    headHair = next;
    hairdo = id;
    shadeOfHair();
    rays.forget();
    stage.renderer.shadowMap.needsUpdate = true;
    wake();
  });
  hairdoNext = wish.catch((e) => { console.error('hairstyle:', e); });
  return hairdoNext;
}
// The head as a picture taken of a head, where a file for one is named (public/head-splat.json):
// the head, hair and eyes made by rule are then left out.
let headSplat: HeadSplat | null = null;
loadHeadSplatConfig().then((config) => {
  if (!config) return;
  const h = new HeadSplat(config, stage.renderer, stage.scene, () => wake());
  h.ready.then(() => {
    headSplat = h;
    eyes.group.visible = false;
    headHair.mesh.visible = false;
    skinMat.uniforms.uHeadCut.value = h.skinCut;
    wake();
  }, (e) => console.error('head splat:', e));
});

// --------------------------------------------------- from step to picture
/**
 * The figure is worked out in steps of a sixtieth of a second, and a display shows its pictures
 * at a pace of its own. Where the two do not go together (a display at 120 Hz, or 90, or 50),
 * every picture shows the figure as it was between the last two steps, as far on from the one to
 * the other as the time has come: without that, some pictures would show a step twice and others
 * skip one. That is one step behind the hand. On a display that keeps the pace of the steps a
 * picture is taken with every step and shows the last one, with nothing behind.
 *
 * Kept for that: the skirt and its waistband as the last step left them and as the one before
 * did (the skin and the knit keep that themselves: BodyMesh.prevPos, Hosiery.was).
 */
const shown = {
  skirt: new Float32Array(skirt.rPos), skirtWas: new Float32Array(skirt.rPos),
  band: bandRest.pos.slice(), bandWas: bandRest.pos.slice(),
  /** the last step moved it */
  skirtMoved: false, bandMoved: false,
  /** a thigh has lifted part of the band: it is bent, and its normals follow where it is drawn */
  bandBent: false,
  /** it is not yet with the graphics card as the last step left it */
  skirtNew: true, bandNew: true,
  /** how far from the step before (0) to the last one (1) each stands in what the card has; and the picture as a whole */
  skirtAt: 1, bandAt: 1, at: 1,
};
/** how far from the step before to the last one the skin above the waist stands in what the card has */
let upperAt = -1;
/** no step has been taken yet: there is nothing before the figure as it stands */
let unstepped = true;

/** the waistband as the pelvis carries it now */
function seatWaistband() {
  const o = skel.o, R = skel.R, r = skel.restO, at = bandRest.at;
  let same = true;
  for (let k = 0; k < 3; k++) if (at[k] !== o[k]) same = false;
  for (let k = 0; k < 9; k++) if (at[3 + k] !== R[k]) same = false;

  // (the sash is worn on the pelvis as the band is, a hand's breadth higher: what a thigh lifts of the band does not reach it)
  if (same) sash.hold(); else sash.seat(o, R, r);
  for (let i = 0; i < SU; i++) if (bandRest.rise[i] !== skirt.bandRise[i]) same = false;
  if (same) {
    if (shown.bandMoved) { shown.bandWas.set(shown.band); shown.bandMoved = false; }
    return;
  }
  bandRest.rise.set(skirt.bandRise);
  for (let k = 0; k < 3; k++) at[k] = o[k];
  for (let k = 0; k < 9; k++) at[3 + k] = R[k];
  const t = shown.bandWas;
  shown.bandWas = shown.band;
  shown.band = t;
  shown.bandMoved = shown.bandNew = true;
  shown.bandBent = poseBand(skel, skirt.bandRise, bandRest, shown.band, bandNrm.array as Float32Array);
  bandNrm.needsUpdate = true;
}

/** a step has been taken: the skirt and the waistband as it left them */
function taken() {
  seatWaistband();
  shoes.seat(skel);
  // (they are on her feet once she stands as high as they have her, and off them before she comes down)
  const shod = balance.shod && (loose.phase !== 'off' || shoesOn);
  if (shoes.group.visible !== shod) { shoes.group.visible = shod; stage.renderer.shadowMap.needsUpdate = true; }
  if (skirt.attrDirty) {
    skirt.attrDirty = false;
    skirt.updateNormals();
    skirt.updatePleats();
    skirt.updateSpan();
    hemTex.needsUpdate = true;
    const t = shown.skirtWas;
    shown.skirtWas = shown.skirt;
    shown.skirt = t;
    shown.skirt.set(skirt.rPos);
    shown.skirtMoved = shown.skirtNew = true;
  } else if (shown.skirtMoved) {
    shown.skirtWas.set(shown.skirt);
    shown.skirtMoved = false;
  }
}

/** a + (b - a) t for whole arrays */
function between(out: Float32Array, a: Float32Array, b: Float32Array, t: number) {
  for (let k = 0; k < out.length; k++) out[k] = a[k] + (b[k] - a[k]) * t;
}

/**
 * Hand the figure to the graphics card as it stood `at` of the way from the step before the last
 * (0) to the last (1). Only what differs from what the card has is sent: of the skin the stretch
 * of vertices that changed, of the knit, the hair, the skirt and the waistband all or nothing.
 */
function present(at = 1) {
  if (unstepped) at = 1;
  shown.at = at;
  const map = body.rMap, bp = body.pos, bw = body.prevPos, bn = body.nrm, f = Math.fround;
  const whole = at >= 1;
  let lo = body.nRender, hi = -1;
  for (let r = 0; r < body.nRender; r++) {
    const v = map[r] * 3, o = r * 3;
    const x = whole ? bp[v] : f(bw[v] + (bp[v] - bw[v]) * at), y = whole ? bp[v + 1] : f(bw[v + 1] + (bp[v + 1] - bw[v + 1]) * at), z = whole ? bp[v + 2] : f(bw[v + 2] + (bp[v + 2] - bw[v + 2]) * at);
    if (rPos[o] === x && rPos[o + 1] === y && rPos[o + 2] === z && rNrm[o] === bn[v] && rNrm[o + 1] === bn[v + 1] && rNrm[o + 2] === bn[v + 2]) continue;
    rPos[o] = x; rPos[o + 1] = y; rPos[o + 2] = z;
    rNrm[o] = bn[v]; rNrm[o + 1] = bn[v + 1]; rNrm[o + 2] = bn[v + 2];
    if (hi < 0) lo = r;
    hi = r;
  }
  if (upperNew || (at !== upperAt && upperStill === 0)) {
    // (above the waist everything moves together or not at all)
    const up = upper.pos, uw = upper.prevPos, o = N_LEGS * 3;
    if (whole) rPos.set(up, o);
    else for (let k = 0; k < up.length; k++) rPos[o + k] = uw[k] + (up[k] - uw[k]) * at;
    rNrm.set(upper.nrm, o);
    occluder().sync(at);
    jewels.sync(at, upperNew);
    if (hi < 0) lo = N_LEGS;
    if (topOn) {
      hi = N_BARE - 1;
      top.sync(at, upperNew);
    } else {
      const un = covered.pos, unw = covered.prevPos, q = N_BARE * 3;
      if (whole) rPos.set(un, q);
      else for (let k = 0; k < un.length; k++) rPos[q + k] = unw[k] + (un[k] - unw[k]) * at;
      rNrm.set(covered.nrm, q);
      hi = N_SKIN - 1;
    }
    upperNew = false;
    upperAt = at;
  }
  if (hi >= 0) {
    for (const a of [skinGeo.attributes.position, skinGeo.attributes.normal] as THREE.BufferAttribute[]) {
      a.addUpdateRange(lo * 3, (hi - lo + 1) * 3);
      a.needsUpdate = true;
    }
    hair?.sync(rPos, rNrm);
  }
  knit.sync(hos, hos.was, at);

  const bandAt = shown.bandMoved ? at : 1;
  if (shown.bandNew || bandAt !== shown.bandAt) {
    if (bandAt >= 1) (bandPos.array as Float32Array).set(shown.band);
    else between(bandPos.array as Float32Array, shown.bandWas, shown.band, bandAt);
    bandPos.needsUpdate = true;
    if (shown.bandBent) { updateBandNormals(waistband.geometry); bandNrm.needsUpdate = true; }
    shown.bandNew = false;
    shown.bandAt = bandAt;
  }
  sash.show(at);
  shoes.show(at);

  let torn = false;
  if (skirt.indexDirty) {
    skirt.rebuildIndex();
    skirtGeo.index!.needsUpdate = true;
    rays.cut();
    fringe.rebuild(skirt);
    torn = true;
  }
  skirtGeo.setDrawRange(0, skirt.indexCount);
  const skirtAt = shown.skirtMoved ? at : 1;
  if (shown.skirtNew || skirtAt !== shown.skirtAt || torn) {
    if (skirtAt >= 1) skirt.rPos.set(shown.skirt);
    else between(skirt.rPos, shown.skirtWas, shown.skirt, skirtAt);
    skirtGeo.attributes.position.needsUpdate = true;
    // (how it faces, where it is torn and how its pleats lie are as the last step left them)
    if (shown.skirtNew) for (const k of ['normal', 'aTear', 'aFade', 'aFold', 'aOver', 'aOut']) skirtGeo.attributes[k].needsUpdate = true;
    shown.skirtNew = false;
    shown.skirtAt = skirtAt;
    fringe.sync(skirt);
    sash.ride(skirt);
  }
}

/** the figure as it stands now, to the graphics card */
function syncBuffers() {
  taken();
  present(1);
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

/**
 * The skirt and the tights are on the figure, or off it. Off, they are not seen, not heard and
 * not to be taken hold of; they go on being worked out all the same, so that they lie as they
 * should when they are put on again.
 */
let worn = true;
function setWorn(on: boolean) {
  worn = pointer.worn = on;
  loose.skirt(on ? SKIRT_SUPPORT : 0, Y_WAIST - LEN);
  hosMesh.visible = skirtMesh.visible = waistband.visible = fringe.mesh.visible = on;
  sash.ends.visible = on && topOn;
  SHARED.uHosOn.value = SHARED.uSkirtOn.value = on ? 1 : 0;
}

/**
 * The top is on the figure, or off it. Off, the skin it covers is drawn in its place: the trunk
 * from the waistband up, and the arms.
 */
function setTop(on: boolean) {
  if (on === topOn) return;
  topOn = on;
  top.mesh.visible = sash.mesh.visible = on;
  sash.ends.visible = on && worn;
  skinMat.uniforms.uTopOn.value = on ? 1 : 0;
  skinGeo.setDrawRange(0, on ? I_BARE : skinIndex.length);
  // (what comes on has stood still since it went off: it is brought to where the bones are, with no step before)
  for (let k = 0; k < 2; k++) { if (on) top.sk.skin(rig); else covered.skin(rig); occluder().sk.skin(rig); }
  upperNew = true;
  upperStill = 0;
  rays.skinLive = on ? N_BARE : N_SKIN;
  stage.renderer.shadowMap.needsUpdate = true;
  wake();
}

/** The shoes are put on, or taken off: she comes up on her toes for them, or down. */
function setShoes(on: boolean) {
  if (on === shoesOn) return;
  shoesOn = on;
  // Keep the visible shoe and its contacts together until the foot stands again.
  if (loose.phase !== 'off') return;
  if (!on) { shoes.group.visible = false; stage.renderer.shadowMap.needsUpdate = true; }
  balance.wear(on);
  wake();
}

/** what her clothes are drawn with (render/outfits.ts) */
const wardrobe: Wardrobe = {
  velvet: [top.mesh.material, skirtMesh.material, waistband.material] as THREE.MeshPhysicalMaterial[],
  satin: [sash.mesh.material as THREE.MeshPhysicalMaterial],
  leather: [...new Set(shoes.group.children.map((m) => (m as THREE.Mesh).material as THREE.MeshPhysicalMaterial))],
  fringe: (fringe.mesh.material as THREE.ShaderMaterial).uniforms.uColour.value,
};
let outfit = OUTFITS[0].id, scene = SCENES[0].id;
/** She changes into another outfit: the same dress of another cloth, with the sash and the shoes that go with it. */
function setOutfit(id: string) {
  const o = OUTFITS.find((x) => x.id === id);
  if (!o) return;
  outfit = id;
  wear(o, wardrobe);
  wake();
}
/** Another scene: the lamps and the room give another light, before another backdrop (render/scenes.ts). */
function setScene(id: string) {
  const s = SCENES.find((x) => x.id === id);
  if (!s) return;
  scene = id;
  studio.dress(s);
  rays.relight();
  hair?.relight();
  // (the words that stand on the backdrop itself are dark before a light one: ui.css)
  document.body.classList.toggle('light', !!s.light);
  stage.renderer.shadowMap.needsUpdate = true;
  wake();
}

// ---------------------------------------------------------------- UI
let debugOn = new URLSearchParams(location.search).has('debug');
const ui = new UI({
  setTool: (t) => { pointer.tool = t; },
  undo: () => {
    const s = undoStack.pop();
    if (!s) return;
    hos.restore(s.hos);
    skirt.restore(s.skirt);
    refreshButtons();
  },
  mend: () => {
    audio.mend();
    hos.mend();
    skirt.mend();
    undoStack.length = 0;
    // (nor is there anything to take back of what a hand is at: the cloth has slipped out of it)
    pending = null;
    ui.setUndoEnabled(false);
  },
  setColor: (id) => {
    const c = FABRIC_COLORS.find((x) => x.id === id)!;
    hosMat.uniforms.uFiber.value.set(c.fiber);
  },
  setDenier: (d) => {
    hos.denier = d;
    SHARED.uTau.value = tauForDenier(d);
  },
  resetPose: () => { setLoose('off'); idle.rest(); pose.reset(); },
  setMarch: (on) => { if (on) setLoose('off'); pose.marching = on; if (!on) pose.reset(); },
  setLoose,
  resetView: () => cam.reset(),
  screenshot: () => {
    draw();
    const a = document.createElement('a');
    a.download = `sheer-${Date.now()}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  },
  setVolume: (v) => audio.setVolume(v),
  setMuted: (m) => audio.setMuted(m),
  setHosStrength: (x) => { hos.strength = x; },
  setSkirtStrength: (x) => { skirt.strength = x; },
  setQuality: (pr) => stage.setQuality(pr, stage.key.castShadow),
  setShadows: (on) => { stage.key.castShadow = on; },
  setRays: (on) => { rays.on = on; },
  setHair: (on) => { hairOn = on; if (hair) hair.mesh.visible = on; },
  setWorn,
  setTop,
  setShoes,
  setEyeColor: (id) => { eyes.setColor(id); wake(); },
  setHairdo,
  setOutfit,
  setScene,
  setIdle: (on) => { idle.on = on; if (on) stir(); },
  setDebug: (on) => { debugOn = on; if (!on) ui.setDebug(null); },
  click: () => { audio.unlock(); audio.click(); },
});

/**
 * What a finger on her takes. As she stands, a leg, which goes where it is led and stays there (ik.ts); let go,
 * any limb, which goes after the finger as far as it can be drawn, and falls back when it is let go.
 */
const hand: Poser = {
  beginDrag: (bone, at, above) => (loose.phase === 'in' ? loose.grab(above ? partOfUpper(bone) : partOfLeg(bone), at) : !above && loose.phase === 'off' && pose.beginDrag(bone, at)),
  dragTo: (to, toward) => { if (loose.taken >= 0) loose.dragTo(to); else pose.dragTo(to, toward); },
  endDrag: () => { if (loose.taken >= 0) loose.release(); else pose.endDrag(); },
};
const pointer = new Pointer(canvas, stage.camera, cam, body, hos, skirt, hand, {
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
  touch: (v) => { pressed = v; flesh.press(v); },
  letGo: (tap) => {
    flesh.release();
    // a finger that only tapped: the figure starts at it, away from the finger
    // (where it came down, not where the pointer was last seen to rest: a finger on glass comes
    // down without having rested anywhere)
    if (tap && pressed >= 0) {
      const o = pressed * 3, n = body.nrm;
      // (let go, nothing in her starts: the limb is knocked, and swings)
      if (loose.phase === 'off') balance.startle(legOf(body.boneOf(pressed)), 0.4, [-n[o], 0, -n[o + 2]]);
      else loose.knock(partOfLeg(body.boneOf(pressed)), [body.pos[o], body.pos[o + 1], body.pos[o + 2]], [-n[o] * 0.5, -n[o + 1] * 0.5, -n[o + 2] * 0.5], STEP);
      flesh.kick([body.pos[o], body.pos[o + 1], body.pos[o + 2]], [-n[o] * 0.03, -n[o + 1] * 0.03, -n[o + 2] * 0.03]);
    }
    pressed = -1;
  },
  over: (v) => {
    under = v;
    const bone = v < 0 ? 0 : body.boneOf(v), foot = bone > 0 && bone % 3 === 0 ? legOf(bone) : -1;
    if (foot >= 0 && foot !== onFoot && !pointer.holding && loose.phase === 'off') balance.wiggle(foot, 0.5);
    onFoot = foot;
  },
  figure: standing,
  above: () => (loose.phase === 'in' ? limbs : null),
  takes: (bone) => loose.slack === 'full' || (bone > 0 && partOfUpper(bone) >= LP.ARM),
});
/** what of her above the waist a finger can take, when she is let go: all of it as one coarse skin, and the bone each corner of it goes with most */
const limbs = {
  get pos() { return occluder().sk.pos; },
  get indices() { return occluder().sk.indices; },
  bone(v: number) {
    const { wIdx, wVal } = occluder().sk;
    let k = 0;
    for (let i = 1; i < 4; i++) if (wVal[v * 4 + i] > wVal[v * 4 + k]) k = i;
    return wIdx[v * 4 + k];
  },
};

// ------------------------------------------------------------- main loop
const timing = { skin: 0, skirt: 0, hos: 0, frame: 0, fps: 60 };
const lp = (key: keyof typeof timing, v: number) => { timing[key] += (v - timing[key]) * 0.06; };
const proj = new THREE.Vector3();
let acc = 0;
/** seconds from one picture to the next, as the display has been giving them */
let pace = STEP;
let last = performance.now();
let frames = 0;

/**
 * Nothing is worked out and nothing drawn while nothing moves: the loop below runs only as long
 * as there is something for it to do, and is set going again by whatever may change the figure
 * or its picture (wake, stir).
 *
 * A figure that stands is never quite still (Balance.alive), which would keep it going for
 * ever. So it stirs only while someone is at it, and for a while after: then it comes to rest.
 */
const life = {
  /** off: how much the figure stirs is left as it is (for the checks, which set it themselves) */
  on: true,
  /** it goes on stirring until then (performance.now()) */
  until: 0,
  /** how long it goes on after a hand was at the page, and after the pointer went over it: seconds */
  hold: 75,
  glance: 40,
  /** and while she does things by herself (idle.ts), so that there is something to see of them: seconds */
  idle: 600,
};
/** the steps in a row after which nothing was moving any more; after CALM of them none is taken */
let calm = 0;
const CALM = 3;
/** the frame that has been asked for (0: none, and the loop stands) */
let asked = 0;
/** what the loop has done so far: frames looked at, steps taken, pictures drawn */
const done = { frames: 0, steps: 0, draws: 0 };
function ask() {
  if (asked === 0) asked = requestAnimationFrame((now) => { asked = 0; frame(now); });
}
/** the picture is to be drawn although nothing has moved: something about how it looks may have changed */
let redraw = true;
// (the shadows are cast again when something has moved, not with every picture)
stage.renderer.shadowMap.autoUpdate = false;

/**
 * How long the graphics card takes over a picture, where the browser lets that be asked
 * (EXT_disjoint_timer_query_webgl2): one picture is timed at a time, and the answer comes a few
 * frames later. Only while the performance readout is shown.
 */
const gpu = (() => {
  const gl = stage.renderer.getContext() as WebGL2RenderingContext;
  const ext = typeof gl.createQuery === 'function' ? gl.getExtension('EXT_disjoint_timer_query_webgl2') : null;
  let query: WebGLQuery | null = null, open = false;
  return {
    /** milliseconds for the last picture that was timed (-1: not known) */
    ms: -1,
    begin() {
      if (!ext || query) return;
      query = gl.createQuery();
      if (!query) return;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      open = true;
    },
    end() {
      if (!ext || !open) return;
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      open = false;
    },
    /** fetch the answer if it has come */
    poll() {
      if (!ext || !query || open) return;
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
      // (an answer taken while the card was interrupted is worth nothing)
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) this.ms += (gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6 - this.ms) * (this.ms < 0 ? 1 : 0.2);
      gl.deleteQuery(query);
      query = null;
    },
  };
})();

/** look again, and draw: something about the picture may have changed */
function wake() {
  redraw = true;
  if (asked === 0) last = performance.now();
  ask();
}
/** a hand is at the page: the figure and what it wears may be moved by it */
function stir() {
  calm = 0;
  life.until = Math.max(life.until, performance.now() + (idle.on ? life.idle : life.hold) * 1000);
  audio.rest(false);
  wake();
}
/** the pointer goes over the page: what is under it is looked at (and nothing drawn for that) */
function glance() {
  life.until = Math.max(life.until, performance.now() + life.glance * 1000);
  if (asked === 0) last = performance.now();
  ask();
}
/** something of the figure or of what it wears is moving, or held, or still to be heard */
function moving(): boolean {
  return pendingLoose !== 'off' || balance.changingShoes || (loose.phase === 'off' ? !pose.settled || !balance.still : !loose.still) || !carriage.still || idle.busy || !(body.flesh?.still ?? true) || !skirt.asleep || hos.busy || pointer.holding || audio.sounding;
}

/** the tights tear, or are let go and snap back; the skirt rips: the figure starts at it, and its flesh is thrown */
function startle(held: number, by: number[]) {
  const len = Math.hypot(by[0], by[1], by[2]), side = held < 0 ? -1 : legOf(body.boneOf(held));
  // (away from the hand: against the way it pulled)
  const away = len > 1e-4 ? [-by[0] / len, 0, -by[2] / len] : [0, 0, 0];
  let k = 0;
  if (hos.evTears > 0) k = Math.max(k, Math.min(1, 0.35 + 0.12 * hos.evTears));
  if (hos.evLadder > 0) k = Math.max(k, 0.25);
  if (skirt.evSplits > 0) k = Math.max(k, 0.25);
  // the knit let go snaps back onto the skin, the harder the further it was pulled out
  const snap = hos.evSnap > 0 && held >= 0 ? Math.min(1, len / 0.12) : 0;
  if (snap > 0.05) {
    k = Math.max(k, 0.15 + 0.5 * snap);
    flesh.tap(held, snap);
  }
  if (k <= 0) return;
  if (loose.phase === 'off') balance.startle(side, k, away);
  if (held >= 0) {
    const o = held * 3, v = 0.07 * k;
    flesh.kick([body.pos[o], body.pos[o + 1], body.pos[o + 2]], [away[0] * v, 0, away[2] * v]);
  }
}

/**
 * The figure a step on: as she holds herself, or as she hangs (loose.ts). `pull`: what a hand on the tights pulls
 * at; `tension`: how near tearing they are; `attend`: the leg a hand may be about to take.
 */
function carry(pull: Pull | null, tension: number, attend: number) {
  if (pendingLoose !== 'off' && !balance.changingShoes) {
    loose.set(pendingLoose);
    pendingLoose = 'off';
  }
  const hangs = loose.phase === 'in', returning = loose.phase === 'out';
  // (she does something by herself only while she stands and stirs, and nobody has a hand on her or on what she wears)
  const led = pose.marching ? 2 : pose.held?.side ?? -1;
  idle.update(STEP, loose.phase === 'off' && pendingLoose === 'off' && balance.alive > 0.5 && led < 0 && !pointer.holding && !balance.changingShoes, pose.target, led);
  carriage.limp = hangs;
  if (hangs) {
    // (nothing in her holds her legs or keeps her on her feet: her trunk is held, and breathes, and her head looks)
    balance.breathe(STEP);
    carriage.update(STEP, skel, stage.camera.position, balance.alive, balance.breath);
    if (pull) loose.pull(pull.bone, pull.at, pull.by);
  } else {
    pose.update(STEP);
    balance.pull = pull;
    balance.tension = tension;
    balance.gripped = pose.held?.side ?? -1;
    balance.attend = attend;
    balance.update(STEP);
  }
  // (and on her way back to standing she goes over from how she hung to what those have just said)
  loose.update(STEP);
  if (returning && loose.phase === 'off') balance.wear(shoesOn);
  cam.lift = loose.lift;
  cam.aside[0] = loose.aside[0]; cam.aside[1] = loose.aside[1];
  flesh.breath = balance.breath;
  skel.update();
  if (!hangs) carriage.update(STEP, skel, stage.camera.position, balance.alive, balance.breath);
}

function simulate() {
  unstepped = false;
  // (what the hand on the tights pulls at, as the last step left it)
  const held = hos.pinch.vertex, by = [hos.pinch.pull[0], hos.pinch.pull[1], hos.pinch.pull[2]];
  carry(
    held < 0 || !hos.grabbing ? null : { bone: body.boneOf(held), at: [body.pos[held * 3], body.pos[held * 3 + 1], body.pos[held * 3 + 2]], by },
    hos.grabbing ? Math.min(1, hos.evStrain) : 0,
    // a leg the pointer rests on is one the hand may be about to take
    pointer.tool === 'pose' && !pointer.busy && under >= 0 ? legOf(body.boneOf(under)) : -1,
  );
  let t = performance.now();
  body.skin(skel);
  skinUpper();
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
  hos.step(STEP, maxMove > 1e-7);
  lp('hos', performance.now() - t);

  if (hos.evDamaged || skirt.evSplits > 0) gestureDamaged = true;
  startle(held, by);
  // sound
  const tearing = hos.evTears + hos.evLadder > 0;
  const px = tearing ? hos.evPanX : skirt.evPanX;
  proj.set(px, 0.7, 0).project(stage.camera);
  // (what is not worn is not heard)
  const heard = worn ? 1 : 0;
  audio.update(STEP, {
    hosTears: heard * hos.evTears,
    ladder: heard * hos.evLadder,
    skirtSplits: heard * skirt.evSplits,
    snap: heard * hos.evSnap,
    strain: Math.max(hos.grabbing ? hos.evStrain : 0, skirt.grabbing ? (skirt.evStrain - 1.05) / 0.3 : 0),
    skirtSpeed: heard * skirt.evSpeed,
    slide: heard * hos.evSlide,
    pan: Math.max(-1, Math.min(1, proj.x)) * 0.7,
  });
  if (hos.evTears + hos.evLadder + skirt.evSplits > 0) ui.setMendEnabled(true);
  if (hos.evMended) refreshButtons();
  hos.evTears = hos.evLadder = hos.evSnap = 0;
  skirt.evSplits = 0;
}

/** the lights and shades that follow the figure */
function light() {
  syncShared(skel);
  // (let go, her arms may be anywhere a hand has taken them: their shadow is kept whole there; and wholly, or lifted
  // from where she lay, her trunk may lie any way round: its shadow is kept where its bones are, the skirt's with the hips)
  let arms: number[] | undefined;
  const lies = loose.phase !== 'off' && loose.lies;
  if (loose.phase !== 'off') {
    arms = [];
    const at = (b: number, r: number, up = 0) => { const k = b * 3, u = b * 9; arms!.push(rig.o[k] + rig.R[u + 1] * up, rig.o[k + 1] + rig.R[u + 4] * up, rig.o[k + 2] + rig.R[u + 7] * up, r); };
    for (let s = 0; s < 2; s++) for (const [b, r] of [[UB.FORE, 0.1], [UB.HAND, 0.2]]) at(b + s * ARM_BONES, r);
    if (lies) {
      at(UB.PELVIS, 0.5); at(UB.SPINE, 0.32); at(UB.CHEST, 0.4, 0.1); at(UB.HEAD, 0.22, 0.09);
      for (let s = 0; s < 2; s++) at(UB.UPPER + s * ARM_BONES, 0.14);
    }
  }
  studio.fitShadow(skel, arms, lies, balance.raised);
}

function frame(now: number) {
  done.frames++;
  const raw = (now - last) / 1000, dt = Math.min(0.1, Math.max(0, raw));
  last = now;
  lp('frame', dt * 1000);
  let lively = balance.alive > 0;
  if (life.on) {
    const want = now < life.until ? 1 : 0;
    let a = balance.alive + (want - balance.alive) * (1 - Math.exp(-dt / 1.2));
    if (Math.abs(want - a) < 0.004) a = want;
    balance.alive = a;
    lively = a > 0 || want > 0;
  }
  // (a figure that stirs, or is about to, is moving)
  if (lively) calm = 0;
  eyeClock.dt += dt; eyeClock.lively = lively;
  // The display's own pace, as far as it can be told from the pictures that came in good time.
  if (raw > 0.004 && raw < 0.05) pace += (raw - pace) * 0.1;
  // A display that keeps the pace of the steps gets a step to every picture, whatever the clock
  // says to a millisecond: counted by the clock, now and then a picture would get none or two.
  const even = Math.abs(pace - STEP) < 0.08 * STEP;
  let steps = 0;
  if (calm < CALM) {
    acc = even && Math.abs(raw - STEP) < 0.4 * STEP ? STEP : acc + dt;
    while (acc >= STEP && steps < 2) {
      simulate();
      acc -= STEP;
      steps++;
      // (between two steps taken at once nothing is shown, unless pictures are taken between steps)
      if (!even || acc < STEP || steps === 2) taken();
    }
    if (acc > STEP) acc = 0;
    done.steps += steps;
  } else acc = 0;
  pointer.update();
  if (steps > 0) calm = moving() ? 0 : calm + 1;
  const turned = cam.update(dt);
  // how far on from the step before the last the figure is shown: all the way once it rests
  const at = even || calm >= CALM ? 1 : acc / STEP;
  const fresh = steps > 0 || redraw || at !== shown.at;
  // (and while the skin wants more rays, pictures go on being drawn although nothing moves)
  if (fresh || turned || eyes.busy || headHair.busy || jewels.busy || rays.pending) {
    if (fresh) {
      // (something may have been changed without a step: a tear undone, cloth mended)
      if (steps === 0) taken();
      present(at);
      stage.renderer.shadowMap.needsUpdate = true;
    }
    redraw = false;
    light();
    if (debugOn) gpu.begin();
    draw();
    gpu.end();
    done.draws++;
  }
  gpu.poll();
  if (!refined) setTimeout(refineSkin, 0);
  const more = calm < CALM || turned || pointer.busy || eyes.busy || headHair.busy || jewels.busy || rays.pending;
  if (debugOn && (++frames % 12 === 0 || !more)) {
    timing.fps = 1000 / Math.max(1, timing.frame);
    ui.setDebug(
      more
        ? `${timing.fps.toFixed(0)} fps  skin ${timing.skin.toFixed(1)}  skirt ${timing.skirt.toFixed(1)}  tights ${timing.hos.toFixed(1)}${gpu.ms >= 0 ? `  gpu ${gpu.ms.toFixed(1)}` : ''} ms  awake ${hos.nAwake}  skirt pts ${skirt.n}`
        : `at rest  skirt pts ${skirt.n}`,
    );
  }
  if (more) ask();
  else audio.rest(true);
}
await drawn;
stir();
window.addEventListener('resize', () => { stage.resize(); wake(); });
// (the next frame draws the first picture)
stage.appear();
// (nobody heard of it if the window changed while the page was still waiting for its parts)
stage.resize();
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
// The browser may take the graphics card away from a page (a phone does when it lies in the background) and
// give it back. three.js sends again what it was handed; what was worked out on the card is gone: the light of
// the room, which the studio bakes again, and all that the rays had found.
canvas.addEventListener('webglcontextrestored', () => {
  rays.forget();
  stage.appear();
  wake();
});
// Whatever a hand does on the page may move the figure or change its picture: the loop is set
// going before the one it was meant for hears of it.
for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'keydown', 'click', 'input', 'change', 'wheel', 'touchstart'] as const) {
  window.addEventListener(type, stir, { capture: true, passive: true });
}
window.addEventListener('pointermove', glance, { capture: true, passive: true });
window.addEventListener('keydown', (e) => {
  if (e.key === '1') { ui.setTool('pose'); pointer.tool = 'pose'; }
  if (e.key === '2' && worn) { ui.setTool('tear'); pointer.tool = 'tear'; }
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); (document.querySelector('.bar .round') as HTMLButtonElement)?.click(); }
});
if (debugOn) ui.setDebug('');
// she comes with the eyes and in the outfit that are hers
if (who.eyes !== EYE_COLORS[0].id) eyes.setColor(who.eyes as EyeColor);
if (who.outfit !== OUTFITS[0].id) ui.wearOutfit(who.outfit);

// deterministic hooks for verification and scripting
(window as any).__lab = {
  loose,
  setLoose,
  stage, studio, cam, body, skel, pose, balance, flesh, collider, skirt, hos, knit, knitBuf, rays, audio, pointer, timing, ui, skinMat, hosMat, shared: SHARED,
  rig, carriage, idle, upper, covered, top, eyes, setTop, setHairdo, shoes, setShoes,
  get headHair() { return headHair; },
  get hairdo() { return hairdo; },
  who,
  setOutfit, setScene,
  get outfit() { return outfit; },
  get scene() { return scene; },
  get headSplat() { return headSplat; },
  life, wake, stir, gpu, fringe,
  get hair() { return hair; },
  /** whether the loop is going, and how many steps in a row have found nothing moving */
  get loop() { return { running: asked !== 0, calm, moving: moving(), alive: balance.alive, pace, at: shown.at, ...done }; },
  /** the loop as the display would drive it, `n` frames `ms` apart, at once: for checking when it works and when it rests */
  run(n: number, ms = 1000 / 60) {
    // (every one of them `ms` after the one before, the first as well)
    let t = last = performance.now();
    for (let i = 0; i < n; i++) frame((t += ms));
    // (the time made up is taken out again)
    life.until -= t - performance.now();
    last = performance.now();
    return this.loop;
  },
  setPose(side: number, p: Partial<{ flex: number; abd: number; knee: number; twist: number }>) {
    Object.assign(pose.target[side], p);
    calm = 0;
    wake();
  },
  /** punch a hole in the tights: side 0/1, u in 0..1 around the leg, y height in metres */
  tearAt(side: number, u: number, y: number, radius = 1) {
    let j = 1;
    while (j < 190 && body.rest[body.vid(side, 0, j) * 3 + 1] > y) j++;
    hos.punch(side, Math.round(u * NU) % NU, j, radius);
    refreshButtons();
    calm = 0;
    wake();
  },
  /** show only the bare body (hides the skirt, waistband and tights) */
  bare(on: boolean) {
    setWorn(!on);
    this.tick(1);
  },
  /** jump the camera: azimuth, polar angle, distance, height of the point it looks at (and its x, z) */
  view(az: number, pol: number, dist: number, y: number, x = 0, z = 0) {
    cam.jump(az, pol, dist, y, x, z);
    this.tick(1);
  },
  /** move the body alone, without the cloth: for the checks of the motion, which take many steps */
  bodyStep(n = 1) {
    for (let i = 0; i < n; i++) {
      carry(null, 0, -1);
      body.skin(skel);
      skinUpper();
    }
  },
  /** send all the rays that are wanted now, and draw (for pictures that should not depend on how long the page has stood) */
  settle() {
    headSplat?.update(rig.between(shown.at));
    rays.settle(stage.renderer);
    knitBuf.render(stage.renderer, stage.camera);
    stage.render();
  },
  /** advance the simulation synchronously (works even when the page is not animating) */
  tick(n = 1) {
    refineSkin();
    for (let i = 0; i < n; i++) { simulate(); taken(); pointer.update(); }
    syncBuffers();
    cam.update(STEP * n);
    light();
    stage.renderer.shadowMap.needsUpdate = true;
    draw();
    // (and the loop goes on from there, if anything is left moving)
    calm = 0;
    redraw = false;
    if (asked === 0) last = performance.now();
    ask();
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
  /** anthropometry of the body against the targets of body/figure.ts */
  async measure() {
    const m = await import('./dev/measure');
    const r = m.measureFigure();
    console.log(m.formatReport(r));
    return r;
  },
  /** cuts through the rest-pose body, drawn over the page; null removes them (see dev/sections.ts) */
  async sections(cut: import('./dev/sections').Cut | null) {
    (await import('./dev/sections')).show(cut);
  },
  /** the toes cut open: the body in black, its skin mesh in green, the mesh a garment rests on in blue */
  async toeCut(axis: 'x' | 'y' | 'z', at: number[], win?: [number, number, number, number]) {
    const expand = (src: Float32Array) => {
      const out = new Float32Array(body.nRender * 3);
      for (let r = 0; r < body.nRender; r++) out.set(src.subarray(body.rMap[r] * 3, body.rMap[r] * 3 + 3), r * 3);
      return out;
    };
    (await import('./dev/sections')).show({
      axis, at, parts: false, step: 0.0005, cols: 1,
      win: win ?? (axis === 'z' ? [0.02, 0.14, -0.004, 0.036] : axis === 'x' ? [0.1, 0.26, -0.004, 0.05] : [0.02, 0.14, 0.14, 0.26]),
      meshes: [
        { pos: expand(body.rest), idx: body.indices, colour: '#2a2' },
        { pos: expand(body.gRest), idx: body.gIndices, colour: '#22d', width: 1.6 },
      ],
    });
  },
  /** a picture of the figure as it stands and is seen now, saved as docs/shots/<name>.png */
  async snap(name: string, width = 900, height = 1200) {
    const pr = stage.renderer.getPixelRatio();
    stage.renderer.setPixelRatio(1);
    stage.resize(width, height);
    try {
      this.tick(0);
      this.settle();
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      const r = await fetch(`/__shot?name=${encodeURIComponent(name + '.png')}`, { method: 'POST', headers: { 'x-longing': 'shot' }, body: blob });
      if (!r.ok) throw new Error(`could not save ${name}: the dev server answered ${r.status}`);
    } finally {
      stage.renderer.setPixelRatio(pr);
      stage.resize();
    }
    return name + '.png';
  },
  /**
   * Pictures of the standing figure from six fixed views, for comparing one state of the work
   * with another. The dev server saves them as docs/shots/<tag>-<view>.png.
   */
  async shots(tag = 'shot', opts: { bare?: boolean; width?: number; height?: number } = {}) {
    const w = opts.width ?? 900, h = opts.height ?? 1200;
    const whole = [HOME.pol, HOME.dist, HOME.y] as const;
    const views: [string, number, number, number, number, number?, number?][] = [
      ['1-front', 0, ...whole],
      ['2-front-quarter', 0.75, ...whole],
      ['3-side', Math.PI / 2, ...whole],
      ['4-back-quarter', Math.PI - 0.75, ...whole],
      ['5-back', Math.PI, ...whole],
      ['6-feet', 0.6, 1.15, 0.8, 0.07, 0, DIM.ANKLE[2] + 0.065],
    ];
    const was = { az: cam.az, pol: cam.pol, dist: cam.dist, y: cam.target.y, x: cam.target.x, z: cam.target.z, pr: stage.renderer.getPixelRatio(), bare: !skirtMesh.visible, on: life.on, alive: balance.alive };
    // (the figure as it stands when nothing stirs it: square on both feet, between two breaths)
    life.on = false;
    balance.alive = 0;
    carriage.rest();
    idle.rest();
    pose.reset();
    for (let i = 0; i < 40 && !(balance.still && pose.settled); i++) this.bodyStep(30);
    this.tick(90);
    this.bare(!!opts.bare);
    stage.renderer.setPixelRatio(1);
    stage.resize(w, h);
    const saved: string[] = [];
    try {
      for (const [name, az, pol, dist, y, x, z] of views) {
        this.view(az, pol, dist, y, x, z);
        this.settle();
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
        const file = `${tag}-${name}.png`;
        const r = await fetch(`/__shot?name=${encodeURIComponent(file)}`, { method: 'POST', headers: { 'x-longing': 'shot' }, body: blob });
        if (!r.ok) throw new Error(`could not save ${file}: the dev server answered ${r.status}`);
        saved.push(file);
      }
    } finally {
      stage.renderer.setPixelRatio(was.pr);
      stage.resize();
      this.bare(was.bare);
      this.view(was.az, was.pol, was.dist, was.y, was.x, was.z);
      life.on = was.on;
      balance.alive = was.alive;
    }
    return saved;
  },
};
