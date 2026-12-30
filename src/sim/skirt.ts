import { bodyRing, type BodyMesh } from '../body/bodyMesh';
import { B, type BodyCollider } from '../body/sdf';
import type { Skeleton } from '../body/skeleton';
import { H } from '../body/figure';
import { openKernel } from './skirtKernel';
import { SkirtContact } from './skirtContact';

/** columns / rows of skirt particles */
export const SU = 168;
export const SV = 30;
/** the waistband sits on the hips, a little under the fullest point of the belly */
export const Y_WAIST = H.abdomen - 0.012;
/** the hem falls a hand's breadth below the crotch */
export const LEN = (Y_WAIST - (H.crotch - 0.065)) * 1.04;
/** knife pleats around the skirt; each takes PER columns of the grid */
export const PLEATS = 24;
const PER = SU / PLEATS;
/** columns of a pleat that run back under the pleat before it, from its outer fold to its inner one */
const UNDER = 2;
// The skirt of a fitted dress: cut to the body. From the seam down it widens as the hips do (FIT more at their fullest,
// FIT_BY metres under the seam: the outline of the body is 6, 11, 15, 17 and 18 hundredths longer 20, 40, 60, 80 and
// 100 mm under it), and from there it comes in again by NARROW to the hem, as a skirt does that is to lie on the thighs.
const FIT = 0.19, FIT_BY = 0.115, NARROW = 0.08;
/** how wide a row is cut, in widths of the seam: r rows under it, the rows `step` apart */
const cut = (r: number, step: number): number => {
  const t = Math.min(1, (r * step) / FIT_BY), d = Math.max(0, (r * step - FIT_BY) / ((SV - 1) * step - FIT_BY));
  return 1 + FIT * (1 - (1 - t) * (1 - t)) - NARROW * d * d * (3 - 2 * d);
};
/**
 * The skirt of the dress has no pleats: its cloth is drawn where it is simulated. (What draws knife pleats into the
 * simulated surface is kept below: a pleated skirt is this one with FOLDED and another cut.)
 */
const FOLDED = false;
/**
 * How wide a stitch can get, in widths of it at the waist. The velvet gives: a row is drawn to the width it was cut
 * to (softly, as a pleat is drawn shut) and can be stretched to STRETCH more than the widest row before it is cloth
 * that gives no further. That is the room a thigh takes when it is lifted, which a skirt cut to the body has not got
 * otherwise: with 3 hundredths, a thigh lifted level drove the cloth through itself.
 */
const STRETCH = 0.32;
const CLOTH = 1 + FIT + STRETCH;
/** metres between two layers of a pleat that lies closed */
const PLY = 0.0014;
/** how readily a pleat opens, and how readily cloth pressed closed gives further */
const PLEAT_C = 24, PRESS_C = 3;
// A row is a hoop (see hoop()) as long as it hangs level from the waist with its pleats pressed,
// round about the body: carried by HOOP_HUNG of its columns or more (by HOOP_LOOSE of them or
// fewer it is none), its pleats laid open by less than HOOP_PRESSED (by HOOP_OPEN: none; 0 is
// pressed closed, 1 laid out flat), and enclosing HOOP_ROUND of its room or more (HOOP_FLAT of
// it or less: none). Worn, walked in, lifted and pulled about, the rows of a whole skirt are
// well within all three: for them nothing is different.
const HOOP_HUNG = 0.75, HOOP_LOOSE = 0.5;
const HOOP_PRESSED = 0.9, HOOP_OPEN = 1;
const HOOP_ROUND = 0.75, HOOP_FLAT = 0.5;
// Mended, cloth is put home at once where the body bars its way there (see home()): where the
// straight way goes HOME_BAR or more into the body (metres), looked at every HOME_PACE of it
// (at HOME_MOST places at the most); nearer home than HOME_NEAR it is as good as there. And
// home is home only while the thighs stand to the pelvis as they stood when the skirt was
// hung, to within HOME_STAND (metres, their turning counted at the arm WAKE_ARM).
const HOME_BAR = 0.005, HOME_PACE = 0.015, HOME_MOST = 32, HOME_NEAR = 0.01, HOME_STAND = 0.02;
// And a torn skirt is sewn together where it hangs, across gaps of up to half a metre. Its
// threads would close them within a step, and what they fetch flies on: all of the skirt was
// thrown up over the waist. So for SEW_TIME (seconds) no particle goes faster than SEW_MOST
// (m/s; see slowly()): a gap closes in 0.4 s then, the widest in 0.7, and the hem stays down.
const SEW_TIME = 0.9, SEW_MOST = 1;
// The hand that holds the cloth does not go into the body (see reach()). It goes toward where it
// is wanted HAND_PACE at a time (metres; HAND_MOST paces in a step at the most), and where a pace
// takes it into the body it is put out again, HAND_OFF over it, which takes it along the body:
// by HAND_SLIDE in a step and no more, so that the cloth comes after it the way it went, and
// not across. A pace that brings it nearer by less than HAND_GAIN of itself is not taken: it
// is where the body stops it.
const HAND_PACE = 0.01, HAND_MOST = 96, HAND_OFF = 0.0005, HAND_SLIDE = 0.05, HAND_GAIN = 0.05;
const SUB = 8;
/** how the cloth falls (m/s²), and how the air holds it back: across its face, and along it (per second) */
const GRAVITY = 9.81, AIR_N = 7.0, AIR_T = 0.5;
// No particle goes on faster than SPEED_MOST (m/s; integrate()). How fast a particle goes is how
// far the substep before brought it, and that is not only how it flew: the threads that hold
// it, the hand and the body under it put it where it has to be, and all of that is speed in the
// substep after. In cloth strained many times over what it bears (a hand that tears away faster
// than threads may give) the two feed each other: what the threads fetch back flies on past
// where it belongs, is fetched back harder for it, and within a few substeps the cloth goes at
// hundreds of metres a second and is flung across the room. Cloth that hangs, swings or is
// thrown about by the legs does not come to 20 m/s.
const SPEED_MOST = 25;
// What is torn off (a rag: nothing joins it to the waist or to the hand any more) goes on no
// faster than RAG_MOST (m/s). It comes off cloth strained like that with whatever a thread had
// thrown it last: scraps of a few cells left at 10 to 25 m/s and came down 5 to 15 m away. A rag
// falls, and is flicked aside; from the waist to the floor it falls to 4.4 m/s.
const RAG_MOST = 6;
const MARGIN = 0.0065;
// Cloth doubled back on itself, the inner side of one layer facing the inner side of the other
// (pulled across itself in a hand): the folds of each are drawn no deeper than half the way to
// the other. A layer is looked for as far under a particle as two pleats stand deep at the
// most (LAP_REACH, metres), within LAP_WIDE of the line in under it, among the particles in a
// grid of LAP_GRID cells each way, LAP_CELL wide, that hangs from the waist (1.44 m: all a skirt
// can reach while it is worn; what is torn off and lies further away is not looked at).
const LAP_REACH = 0.06, LAP_WIDE = 0.012, LAP_CELL = 0.03, LAP_GRID = 48;
const WAIST_AXIS_Z = -0.012;
const BAND_CLEARANCE = MARGIN + 0.005;
const MAX_CAND = 48;
// How much room a particle must be known to have under it for the body not to be looked at
// again: none to speak of where it could only have come to touch it (TOUCH, metres); and where
// the folds of its pleat stand in that room and are drawn as deep as it lets them, a little
// more than they are deep (NEAR over their depth), though that count need not be kept every step.
const TOUCH = 0.0004, NEAR = 0.002;
/** a particle this near to touching the body (metres) is given the plane it will lie on before it does */
const AHEAD = 0.002;
/** particles lower than this (metres) are looked at for the floor */
const FLOOR_NEAR = 0.03;
/** Floor contact of the cloth and the height of the skin it supports (metres). */
export const CLOTH_FLOOR = 0.004, SKIRT_SUPPORT = CLOTH_FLOOR + MARGIN;
/** The thinner outer trims can be pressed into the gap under the cloth. */
export const TRIM_FLOOR = 0.001;
// Asleep: the cloth has not moved on the pelvis by more than REST_MOVE a step (metres) for
// REST_STEPS steps. It wakes when a leg has moved from where it stood to the pelvis by more
// than WAKE_THIGH or WAKE_SHIN (metres, at an arm of WAKE_ARM for its turning), or when the
// pelvis itself goes faster than a figure standing still sways (per step: metres, and radians).
const REST_MOVE = 0.000025, REST_STEPS = 40;
const WAKE_THIGH = 0.0025, WAKE_SHIN = 0.012, WAKE_ARM = 0.3, WAKE_GO = 0.0001, WAKE_TURN = 0.0002;
// The skin as it is drawn, for the cloth to lie on where the skin stands out of the collider
// (which is the pelvis and the legs as rigid pieces: round the far side of a bent hip the skin
// spans what opens between them): cells of the hash its vertices are kept in (metres, and how
// many), how far to the side of a vertex its skin is taken to run on flat, and how far behind
// it cloth is still pushed out
const SKIN_CELL = 0.012, SKIN_HASH = 1 << 15;
const SKIN_SIDE = 0.01, SKIN_BEHIND = 0.012;
/** (while the hips are turned less than this, radians, skin and collider are the same to within what the cloth keeps clear) */
const SKIN_FROM = 0.12;
// Most of the skin lies in the collider's surface, and is not looked at: only where a vertex
// stands out of it by more than OUT_MIN (metres) is there skin to lie on. Where that is, is
// kept by cells of OUT_CELL: skin that stands out and is not known of in the cell of a point
// is further from the point than OUT_SEEN.
const OUT_MIN = 0.001, OUT_CELL = 0.025, OUT_SEEN = OUT_CELL - 0.008;
const skinKey = (x: number, y: number, z: number) =>
  (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (SKIN_HASH - 1);

export interface SkirtSnapshot {
  n: number;
  pos: Float32Array; vel: Float32Array; invM: Float32Array; uv: Float32Array; ang: Float32Array;
  tear: Float32Array; weak: Uint8Array; rowP: Uint8Array; vc: Int32Array; nInc: Uint8Array;
  cc: Int32Array; alive: Uint8Array;
}

/**
 * Pleated wool skirt. XPBD on a quad grid where every cell owns its corner
 * ids, so tearing is a vertex split that just re-points some cells at a
 * duplicate particle; all constraints are derived from the cell corners.
 *
 * What is simulated is the surface the outer folds of the pleats lie in. Around the skirt it
 * behaves like the bellows it is: every stitch of it can be anything from a pleat pressed
 * closed to the cloth of that pleat laid out flat, and is pulled toward closed. The pleats
 * themselves are drawn into that surface afterwards (updatePleats): a zigzag of flat panels,
 * every cell of the grid a piece of one, so a tear through the grid is a tear through them.
 */
export class Skirt {
  readonly cap = SU * SV + 9000;
  n = SU * SV;
  /**
   * The inner loops in WebAssembly, where that is to be had (skirtKernel.ts): a substep on and
   * the pass over what holds the cloth together, three times as fast as integrate() and solve()
   * here do the same, and as applyGrab() and solveCells() do it for cloth in a hand. What it
   * works on lies in its memory (f32() and the others).
   */
  private kern = openKernel();
  /** set to work the cloth out in script all the same (for comparing) */
  script = false;
  pos = this.f32(this.cap * 3);
  prev = this.f32(this.cap * 3);
  vel = this.f32(this.cap * 3);
  nrm = this.f32(this.cap * 3);
  invM = this.f32(this.cap);
  uv = new Float32Array(this.cap * 2);
  ang = new Float32Array(this.cap * 2);
  tear = new Float32Array(this.cap);
  fade = new Float32Array(this.cap).fill(1);
  weak = this.u8(this.cap);
  rowP = this.u8(this.cap);
  vc = this.i32(this.cap * 4).fill(-1);
  nInc = this.u8(this.cap);
  /** the particle is of a rag: of cloth torn off, that hangs on nothing any more (see updateDetached()) */
  private loose = this.u8(this.cap);
  private contact = new SkirtContact(SU, SU * SV, this.weak, this.loose, this.nInc);
  /** how much room a particle has under it before it touches the body, at the least (metres; none: it touches) */
  private slack = new Float32Array(this.cap);
  /** where the particle was when that was measured: it has that room less as far as it has gone from there */
  private seen = new Float32Array(this.cap * 3);
  /** the room a particle has under it where it is now, at the least, as of the end of the last step */
  private room = new Float32Array(this.cap);
  // What a particle that touches the body lies on, for the step: a plane it does not pass, the
  // bone that plane belongs to, and how far the body goes by under it in a substep. `con` lists
  // the particles that have one; `looked` those the body has been looked at for in this step.
  private plane = new Float32Array(this.cap * 4);
  private planeBone = new Int8Array(this.cap).fill(-1);
  private bodyGo = new Float32Array(this.cap * 3);
  private con = new Int32Array(this.cap);
  private nCon = 0;
  private looked = new Uint8Array(this.cap);
  private turn = 0;
  /** the lowest any particle hangs (metres) */
  private lowY = 1;
  /** where the particles were when the step began */
  private pos0 = new Float32Array(this.cap * 3);
  /** the normals are those of the particles as they lie now */
  private nrmFresh = false;

  /**
   * Nothing of the skirt has moved for a while: it is not worked out, and rides on the pelvis
   * as it lies (see rest(), ride()). `lie` is where the particles lie counted from the pelvis,
   * `stood` how the legs stood to it then, `rode` where the pelvis was when they last rode on it.
   */
  asleep = false;
  private calm = 0;
  private lie = new Float32Array(this.cap * 3);
  private stood = new Float64Array(6 * 12);
  private rode = new Float64Array(12);
  /** how far the cloth moved on the pelvis in the last step, at the most (metres) */
  moved = 0;

  readonly nCells = SU * (SV - 1);
  cc = this.i32(this.nCells * 4);
  alive = new Uint8Array(this.nCells).fill(1);
  private detachT = new Float32Array(this.nCells);
  private detached = new Uint8Array(this.nCells);
  /** width of a column where its pleat lies closed, by row; and where the pleat is laid out flat */
  private restH = this.f32(SV);
  private openH = 0;
  private restV = LEN / (SV - 1);
  /** from one row of the cloth to the next, and from one column of a row to the next: as it is cut, metres */
  get rowStep(): number { return this.restV; }
  stepAcross(row: number): number { return this.restH[Math.min(SV - 1, Math.max(0, row))]; }
  /** width of a pleat pressed closed, by row; and the cloth in a pleat */
  private wide = new Float32Array(SV);
  private cloth = 0;
  /** what the rows enclose as pressed, seen from above (m²); and which rows are no longer whole rings */
  private area0 = new Float32Array(SV);
  private ringCut = new Uint8Array(SV);
  /** how far each row still hangs from the waist all the way round, as a hoop must: 1 it does, 0 by too little of its length (see relink) */
  private hung = new Float32Array(SV).fill(1);

  // the pleats, per particle: which way the columns run on, how far the pleat stands open
  // (1: closed), and from that where its inner fold lies: along the surface from the outer
  // fold, and under it
  private tan = new Float32Array(this.cap * 3);
  private openQ = new Float32Array(this.cap);
  private nEdge = new Float32Array(this.cap);
  private qCell = new Float32Array(this.nCells);
  private pW = new Float32Array(this.cap);
  private pA = new Float32Array(this.cap);
  private pD = new Float32Array(this.cap);
  /** how evenly the cloth lies round a particle: the least its normal agrees with those across the cells it is a corner of */
  private even = new Float32Array(this.cap);
  /** how far under a particle cloth lies that is doubled back under it, inner side to inner side (metres; infinite: none near enough to be in the way) */
  private lap = new Float32Array(this.cap);
  /** how deep the deepest pleat stands that is drawn at a particle, its own or one that lies in under it (metres; none: no lap is looked for) */
  private lapWant = new Float32Array(this.cap);
  /** what the search itself found for a particle, before its neighbours' is taken into account */
  private lapRaw = new Float32Array(this.cap);
  /** how deep the pleat of a cell stands, where that is deeper than it may against the body in any case (else none) */
  private lapDeep = new Float32Array(this.nCells);
  /** the grid: the first particle in each of its cells and the next after each particle (-1: none) */
  private lapHead = new Int32Array(LAP_GRID * LAP_GRID * LAP_GRID).fill(-1);
  private lapNext = new Int32Array(this.cap);
  /** between which bounds the normals of the particles in a cell of the grid lie, axis by axis */
  private lapLo = new Float32Array(LAP_GRID * LAP_GRID * LAP_GRID * 3);
  private lapHi = new Float32Array(LAP_GRID * LAP_GRID * LAP_GRID * 3);
  /** the cells of the grid that hold particles */
  private lapUsed = new Int32Array(this.cap);
  private lapUsedN = 0;
  /** how deep the folds of a particle's pleat stand in under the simulated surface (it keeps that much further off the body) */
  private depth = new Float32Array(this.cap);
  /** which cells still hang on to the cell before them in their row: 1 along their upper edge, 2 along their lower */
  private joinL = new Uint8Array(this.nCells);
  private joinDirty = true;
  private linkDirty = true;
  // For the solver, per cell: 4 it is there, 1 it hangs on to the cell under it, 2 to the cell
  // after it in its row; the particle after its own along its upper edge and along its lower
  // one, and the particle two rows down from its first.
  private link = this.u8(this.nCells);
  private nextU = this.i32(this.nCells);
  private nextL = this.i32(this.nCells);
  private below2 = this.i32(this.nCells);

  // what is drawn: four corners to every cell
  readonly rCount = this.nCells * 4;
  rPos = new Float32Array(this.rCount * 3);
  rNrm = new Float32Array(this.rCount * 3);
  /** around the skirt and down it, 0..1 */
  rUV = new Float32Array(this.rCount * 2);
  /** place in the cloth, metres: across it and down it */
  rCloth = new Float32Array(this.rCount * 2);
  rAng = new Float32Array(this.rCount * 2);
  rTear = new Float32Array(this.rCount);
  rFade = new Float32Array(this.rCount).fill(1);
  /**
   * Where a corner lies in its pleat: metres on from the fold that lies over it (less than none:
   * under that fold) and under the surface; whether the right side of its panel faces out of
   * the skirt (1) or in (-1); and how deep the folds of its pleat stand there, metres.
   */
  rFold = new Float32Array(this.rCount * 4);
  /**
   * What lies over a corner that runs on under the pleat before it: the panel of that pleat,
   * which goes under the surface by so much for every metre in from its fold (first), as far
   * as the room under the cloth lets it (second, metres).
   */
  rOver = new Float32Array(this.rCount * 2);
  /** the way out of the skirt at a corner: the normal of the simulated surface where the corner lies in it */
  rOut = new Float32Array(this.rCount * 3);

  /** where each column hangs from (first row) and where it ends now (second row), xyz in four floats each */
  readonly span = new Float32Array(SU * 2 * 4);

  index = new Uint32Array(this.nCells * 6);
  indexCount = 0;
  indexDirty = true;
  attrDirty = true;
  private topoDirty = false;

  /** the skin of the body, once it is to be collided with as well as the collider (see SKIN_CELL) */
  skin: BodyMesh | null = null;
  private skinIds = new Int32Array(0);
  /** The last entries of both lists cover the knees, only needed under a lifted hem. */
  private kneeCount = 0;
  /** those of them that can stand out of the collider at all (see hashSkin) */
  private skinOut = new Int32Array(0);
  private skinHead = new Int32Array(SKIN_HASH + 1);
  private skinNext = new Int32Array(SKIN_HASH);
  private skinList = new Int32Array(0);
  private skinKeys = new Int32Array(0);
  private skinStale = true;
  private skinOn = false;
  /** where the waist seam lies on the figure at rest */
  private seam!: Float32Array;
  /** Rise along the pelvis' up axis, shared by the sewn row and the visible waistband. */
  private rise = new Float32Array(SU);
  private riseNext = new Float32Array(SU);
  /** How much of each column is carried outward over a raised thigh (0..1). */
  private support = new Float32Array(SU);
  /** the column of the cloth at each of SU even angles round the figure, from the middle of the front toward her left */
  readonly bandColumn = new Float32Array(SU);
  readonly bandRise = new Float32Array(SU);
  /** per particle, for the step: 0 not looked yet, 1 the skin under it as a plane (skinPl), 2 none near */
  private skinAt = new Uint8Array(this.cap);
  private skinPl = new Float32Array(this.cap * 4);
  /** how far the skin stands out of the collider in a cell of OUT_CELL or next to it, at the most (hashed like the skin) */
  private skinNear = new Float32Array(SKIN_HASH);

  // tuning
  shearC = 2;
  /** how firmly the cloth stays smooth around the skirt (0..1) and straight down the pleats (compliance) */
  bendH = 0.2;
  bendV = 1.6;
  /** how firmly a row keeps the room its pressed pleats enclose (0..1), and how much of that room */
  hoopK = 0.2;
  hoopA = 1;
  /** tear resistance multiplier (UI) */
  strength = 1;

  // grab: the particles the hand holds, where each was from the hand when it took them, and how
  // much of the way back there each is brought in a substep (the more the nearer the hand)
  private grabIds: number[] = [];
  private grabOff: number[] = [];
  private grabBy: number[] = [];
  /** the kernel has been given what is held (it has room for it: see SkirtKernel.hold()) */
  private kernHolds = false;
  private grabTarget = [0, 0, 0];
  /** where the hand is: where it is wanted (grabTarget), as far as the body lets it go there (see reach()) */
  private grabAt = [0, 0, 0];
  private grabNext = [0, 0, 0];

  // tear candidates of the current substep
  private candA = this.i32(MAX_CAND);
  private candB = this.i32(MAX_CAND);
  private candS = this.f32(MAX_CAND);
  private nCand = 0;

  // events for audio / undo
  evSplits = 0;
  evSpeed = 0;
  evStrain = 0;
  evPanX = 0;
  private snap0!: SkirtSnapshot;
  /** where the pelvis was and how it was turned when that was taken (3 + 9 numbers), and how the thighs stood to it (12 each) */
  private hungAt = new Float64Array(12);
  private hungLegs = new Float64Array(24);
  /** mended, and so many times still to be looked at for cloth the body bars from its place (see home()) */
  private homing = 0;
  /** mended, and for so long still being drawn together (seconds; see slowly()) */
  private sewing = 0;

  constructor() {
    // the waist seam: evenly spaced along the outline of the body, so every pleat is as wide as the next
    const NF = SU * 4, fine = bodyRing(Y_WAIST, NF, 0.0075);
    const cum = new Float64Array(NF + 1);
    for (let i = 0; i < NF; i++) {
      const j = (i + 1) % NF;
      cum[i + 1] = cum[i] + Math.hypot(fine[j * 3] - fine[i * 3], fine[j * 3 + 2] - fine[i * 3 + 2]);
    }
    const C0 = cum[NF];
    // The band is sampled at equal angles, the seam at equal arc lengths.
    for (let i = 0; i < SU; i++) this.bandColumn[i] = cum[i * 4] * SU / C0;
    const ring = new Float32Array(SU * 3);
    for (let i = 0, k = 0; i < SU; i++) {
      const at = (C0 * i) / SU;
      while (k < NF - 1 && cum[k + 1] < at) k++;
      const t = (at - cum[k]) / (cum[k + 1] - cum[k]), j = (k + 1) % NF;
      ring[i * 3] = fine[k * 3] + (fine[j * 3] - fine[k * 3]) * t;
      ring[i * 3 + 2] = fine[k * 3 + 2] + (fine[j * 3 + 2] - fine[k * 3 + 2]) * t;
    }
    const w0 = C0 / PLEATS;
    this.cloth = CLOTH * w0;
    this.openH = this.cloth / PER;
    for (let r = 0; r < SV; r++) {
      this.wide[r] = w0 * cut(r, this.restV);
      this.restH[r] = this.wide[r] / PER;
    }

    // as pressed: the pleats closed from top to bottom, which is a cone
    const cz = WAIST_AXIS_Z;
    let y = Y_WAIST, out = 0;
    for (let r = 0; r < SV; r++) {
      const o = (PLEATS * this.wide[r] - C0) / (2 * Math.PI);
      if (r > 0) y -= Math.sqrt(Math.max(0, this.restV * this.restV - (o - out) * (o - out)));
      out = o;
      for (let i = 0; i < SU; i++) {
        const p = r * SU + i;
        const x0 = ring[i * 3], z0 = ring[i * 3 + 2] - cz;
        const R0 = Math.hypot(x0, z0);
        const a = (i / SU) * Math.PI * 2;
        this.pos[p * 3] = x0 * (1 + out / R0);
        this.pos[p * 3 + 1] = y;
        this.pos[p * 3 + 2] = cz + z0 * (1 + out / R0);
        this.invM[p] = r === 0 ? 0 : 1;
        this.rowP[p] = r;
        this.uv[p * 2] = i / SU;
        this.uv[p * 2 + 1] = r / (SV - 1);
        this.ang[p * 2] = Math.cos(a);
        this.ang[p * 2 + 1] = Math.sin(a);
      }
    }
    this.prev.set(this.pos);
    this.seam = this.pos.slice(0, SU * 3);
    for (let r = 0; r < SV - 1; r++) {
      for (let i = 0; i < SU; i++) {
        const c = r * SU + i, i1 = (i + 1) % SU;
        const ids = [r * SU + i, r * SU + i1, (r + 1) * SU + i, (r + 1) * SU + i1];
        for (let k = 0; k < 4; k++) {
          this.cc[c * 4 + k] = ids[k];
          this.addInc(ids[k], c);
          // what does not change of what is drawn: where in the skirt and in the cloth a corner lies
          const v = c * 4 + k, col = i + (k & 1), row = r + (k >> 1), m = (i % PER) + (k & 1);
          const U = (this.cloth - this.wide[row]) / 2, F = (this.cloth + this.wide[row]) / 2;
          this.rUV[v * 2] = col / SU;
          this.rUV[v * 2 + 1] = row / (SV - 1);
          this.rCloth[v * 2] = Math.floor(i / PER) * this.cloth + (m <= UNDER ? (U * m) / UNDER : U + (F * (m - UNDER)) / (PER - UNDER));
          this.rCloth[v * 2 + 1] = row * this.restV;
          const a = (col / SU) * Math.PI * 2;
          this.rAng[v * 2] = Math.cos(a);
          this.rAng[v * 2 + 1] = Math.sin(a);
        }
      }
    }
    for (let r = 0; r < SV; r++) this.area0[r] = this.ringArea(r)[0];
    this.slack.fill(0);
    this.updateNormals();
    this.updatePleats();
    this.rebuildIndex();
    const { pos, prev, vel, nrm, invM, nInc, loose, cc, link, nextU, nextL, below2, restH, rowP, weak, vc, candA, candB, candS } = this;
    this.kern?.setup(SU, SV, this.cap, { pos, prev, vel, nrm, invM, nInc, loose, cc, link, nextU, nextL, below2, restH, rowP, weak, vc, candA, candB, candS });
  }

  // (arrays the kernel works on are allotted in its memory, where there is one)
  private f32(n: number): Float32Array { return this.kern ? this.kern.f32(n) : new Float32Array(n); }
  private i32(n: number): Int32Array { return this.kern ? this.kern.i32(n) : new Int32Array(n); }
  private u8(n: number): Uint8Array { return this.kern ? this.kern.u8(n) : new Uint8Array(n); }

  private ringOut = [0, 0, 0, 0];
  /** what row r encloses seen from above, the middle of it, and how wide its stitches are (the mean of the squares) */
  private ringArea(r: number): number[] {
    const { pos, ringOut } = this;
    const o = r * SU * 3, end = o + SU * 3;
    // (the area is the same about any point: here about the first of the row)
    const x0 = pos[o], z0 = pos[o + 2];
    let cx = 0, cz = 0, A = 0, px = pos[end - 3] - x0, pz = pos[end - 1] - z0;
    let py = pos[end - 2], W = 0;
    for (let k = o; k < end; k += 3) {
      const x = pos[k] - x0, y = pos[k + 1], z = pos[k + 2] - z0;
      A += px * z - x * pz;
      cx += x; cz += z;
      const dx = x - px, dy = y - py, dz = z - pz;
      W += dx * dx + dy * dy + dz * dz;
      px = x; py = y; pz = z;
    }
    ringOut[0] = Math.abs(A) * 0.5; ringOut[1] = x0 + cx / SU; ringOut[2] = z0 + cz / SU; ringOut[3] = W / SU;
    return ringOut;
  }

  private addInc(p: number, c: number) {
    for (let k = 0; k < 4; k++) if (this.vc[p * 4 + k] < 0) { this.vc[p * 4 + k] = c; this.nInc[p]++; return; }
  }
  private removeInc(p: number, c: number) {
    for (let k = 0; k < 4; k++) if (this.vc[p * 4 + k] === c) { this.vc[p * 4 + k] = -1; this.nInc[p]--; return; }
  }

  /** let the cloth come to rest before the first frame */
  settle(col: BodyCollider, skel: Skeleton, steps = 100) {
    for (let i = 0; i < steps; i++) this.step(1 / 60, col, skel, 0);
    this.evSplits = 0;
    this.snap0 = this.snapshot();
    for (let k = 0; k < 3; k++) this.hungAt[k] = skel.o[k];
    for (let k = 0; k < 9; k++) this.hungAt[3 + k] = skel.R[k];
    Skirt.toPelvis(skel, B.THIGH_L, this.hungLegs, 0);
    Skirt.toPelvis(skel, B.THIGH_R, this.hungLegs, 12);
  }

  // ------------------------------------------------------------ simulation
  /** The seam can slide up the trunk when the top of a raised thigh reaches it.
   * Find clearance in thigh space so the trunk itself cannot push the belt up. */
  private liftWaist(col: BodyCollider, skel: Skeleton) {
    const { rise, riseNext, seam, now, support } = this;
    rise.fill(0);
    support.fill(0);
    let lifted = false, carried = false;
    for (let side = 0; side < 2; side++) {
      const flex = skel.leg[side].flex;
      if (flex <= 0.8) continue;
      const bone = side === 0 ? B.THIGH_L : B.THIGH_R;
      Skirt.toPelvis(skel, bone, now, 0);
      // The hem starts to turn over the thigh before the thigh reaches
      // the waistband. Measure distance to the hip-to-knee ray in the
      // pelvis plane. Carry the middle 10 cm of cloth with it, tapering
      // across the sides of the thigh into the unsupported drape.
      const inv = 1 / Math.max(1e-8, Math.hypot(now[4], now[10]));
      const u = -now[4] * inv, v = -now[10] * inv;
      const tilt = Math.min(1, (flex - 0.8) / 0.5);
      for (let i = 0; i < SU; i++) {
        const x = seam[3 * i] - now[0], z = seam[3 * i + 2] - now[2];
        const d = Math.hypot(x * v - z * u, Math.min(0, x * u + z * v));
        support[i] = Math.max(support[i], tilt * Math.min(1, (0.17 - d) / 0.12));
      }
      carried = true;
      if (flex < 1.2) continue;
      const r = skel.restO, j = bone * 3;
      for (let i = 0; i < SU; i++) {
        const x = seam[3 * i] - r[0] - now[0], y = Y_WAIST - r[1] - now[1], z = seam[3 * i + 2] - r[2] - now[2];
        const a = r[j]     + now[3] * x + now[6] * y + now[9] * z;
        const b = r[j + 1] + now[4] * x + now[7] * y + now[10] * z;
        const c = r[j + 2] + now[5] * x + now[8] * y + now[11] * z;
        let h = rise[i];
        for (let k = 0; k < 8; k++) {
          const d = col.own(a + h * now[6], b + h * now[7], c + h * now[8], bone);
          // Leave room for the lower lip of the band as well as the folds.
          if (!(d < BAND_CLEARANCE)) break;
          h += BAND_CLEARANCE - d;
        }
        rise[i] = h;
        if (h > 0) lifted = true;
      }
    }
    if (!lifted) { this.bandRise.fill(0); return carried; }
    // A stiff band carries its neighbours with it. A slope of 1 in 5 adds about
    // 2% to a stitch's length. Limit it both ways around the closed loop, then
    // round the corners without losing contact clearance.
    const drop = this.restH[0] * 0.2;
    for (let i = 0; i < SU * 2; i++) {
      const p = i % SU, q = SU - 1 - p;
      rise[p] = Math.max(rise[p], rise[(p + SU - 1) % SU] - drop);
      rise[q] = Math.max(rise[q], rise[(q + 1) % SU] - drop);
    }
    for (let pass = 0; pass < 12; pass++) {
      for (let i = 0; i < SU; i++) riseNext[i] = Math.max(rise[i], (rise[(i + SU - 1) % SU] + rise[(i + 1) % SU]) * 0.5);
      rise.set(riseNext);
    }
    for (let i = 0; i < SU; i++) {
      const u = this.bandColumn[i], a = Math.floor(u);
      this.bandRise[i] = rise[a] + (rise[(a + 1) % SU] - rise[a]) * (u - a);
    }
    return true;
  }

  /** Keep a triangle from buckling through the sheet as it is squeezed
   * between thigh and abdomen. Its signed double area along the support
   * normal is ((b - a) × (c - a)) · n. Project a lower bound on that area
   * using the three gradients and inverse masses, leaving the seam fixed. */
  private unfold(a: number, b: number, c: number, nx: number, ny: number, nz: number, min: number) {
    const { pos, invM } = this, wa = invM[a], wb = invM[b], wc = invM[c];
    a *= 3; b *= 3; c *= 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const bx = vy * nz - vz * ny, by = vz * nx - vx * nz, bz = vx * ny - vy * nx;
    const deficit = min - (ux * bx + uy * by + uz * bz);
    if (deficit <= 0) return;
    const cx = ny * uz - nz * uy, cy = nz * ux - nx * uz, cz = nx * uy - ny * ux;
    const ax = -bx - cx, ay = -by - cy, az = -bz - cz;
    const k = deficit / (1e-8 + wa * (ax * ax + ay * ay + az * az)
      + wb * (bx * bx + by * by + bz * bz) + wc * (cx * cx + cy * cy + cz * cz));
    pos[a] += ax * k * wa; pos[a + 1] += ay * k * wa; pos[a + 2] += az * k * wa;
    pos[b] += bx * k * wb; pos[b + 1] += by * k * wb; pos[b + 2] += bz * k * wb;
    pos[c] += cx * k * wc; pos[c + 1] += cy * k * wc; pos[c + 2] += cz * k * wc;
  }

  /** Where a thigh has raised the band, let the gathered cloth leave it outwards.
   * Otherwise the next few rows can roll back up inside the band, especially at
   * the transition between the raised leg and the standing one. */
  private clearBand(skel: Skeleton) {
    const { rise, seam, pos } = this, R = skel.R;
    for (let i = 0; i < SU; i++) {
      const carried = this.support[i];
      if (!rise[i] && !carried) continue;
      const a = i * 3, x = seam[a], z = seam[a + 2] - WAIST_AXIS_Z;
      const radius = Math.hypot(x, z);
      const nx = (R[0] * x + R[2] * z) / radius;
      const ny = (R[3] * x + R[5] * z) / radius;
      const nz = (R[6] * x + R[8] * z) / radius;
      // A rise of about one band width opens the fold fully. Leave the hem free to hang.
      const slope = Math.max(0.5 * carried, 0.65 * Math.min(1, rise[i] / 0.028));
      if (carried) {
        // Rotate the outward normal up over the thigh. At full support
        // allow the projected stitch to compress to 45% of its waist area.
        const c = Math.cos(carried * Math.PI / 2), d = Math.sin(carried * Math.PI / 2);
        const x = c * nx + d * R[1], y = c * ny + d * R[4], z = c * nz + d * R[7];
        const min = 0.45 * this.restV * this.restH[0] * Math.min(1, 3 * carried);
        for (let j = 1; j < SV; j++) {
          const p = i + j * SU, q = (i + 1) % SU + j * SU;
          if (this.weak[p] || this.weak[q] || !this.nInc[p] || !this.nInc[q] || this.loose[p] || this.loose[q]) break;
          this.unfold(p - SU, p, q - SU, x, y, z, min);
          this.unfold(q, q - SU, p, x, y, z, min);
        }
      }
      for (let j = 1; j < SV; j++) {
        const p = i + j * SU, k = p * 3;
        if (this.weak[p] || !this.nInc[p] || this.loose[p]) break;
        const out = nx * (pos[k] - pos[a]) + ny * (pos[k + 1] - pos[a + 1]) + nz * (pos[k + 2] - pos[a + 2]);
        const push = slope * Math.min(j * this.restV, LEN * 0.62) - out;
        if (push <= 0) continue;
        pos[k] += nx * push; pos[k + 1] += ny * push; pos[k + 2] += nz * push;
      }
    }
  }

  step(dt: number, col: BodyCollider, skel: Skeleton, maxBodyMove: number) {
    const h = dt / SUB;
    if (this.asleep) {
      if (this.grabIds.length === 0 && !this.stirred(skel)) {
        this.ride(skel);
        return;
      }
      this.wake();
    }
    const lifted = this.liftWaist(col, skel);
    // the waist seam is sewn to the band
    {
      const o = skel.o, R = skel.R, r = skel.restO, S = this.seam, P = this.pos;
      for (let i = 0, k = 0; i < SU; i++, k += 3) {
        if (this.invM[i] !== 0) continue;
        const x = S[k] - r[0], y = S[k + 1] - r[1] + this.rise[i], z = S[k + 2] - r[2];
        P[k] = o[0] + R[0] * x + R[1] * y + R[2] * z;
        P[k + 1] = Math.max(CLOTH_FLOOR, o[1] + R[3] * x + R[4] * y + R[5] * z);
        P[k + 2] = o[2] + R[6] * x + R[7] * y + R[8] * z;
      }
    }
    col.frame();
    if (this.grabIds.length > 0) this.reach(col);
    else if (this.homing > 1 || (this.homing > 0 && this.sewing === 0)) this.home(col, skel);
    this.skinOn = false;
    if (this.skin) {
      const q = skel.q, p = B.PELVIS * 4;
      for (const b of [B.THIGH_L, B.THIGH_R]) {
        const d = Math.abs(q[b * 4] * q[p] + q[b * 4 + 1] * q[p + 1] + q[b * 4 + 2] * q[p + 2] + q[b * 4 + 3] * q[p + 3]);
        if (2 * Math.acos(Math.min(1, d)) > SKIN_FROM) this.skinOn = true;
      }
      if (this.skinOn) {
        if (maxBodyMove > 0 || this.skinStale) this.hashSkin(col, lifted);
        this.skinAt.fill(0, 0, this.n);
      } else this.skinStale = true;
    }
    if (!this.nrmFresh) this.updateNormals();
    const n0 = this.n;
    this.pos0.set(this.pos.subarray(0, n0 * 3));
    // The body has gone to where it is in this step already: whatever room the cloth had over
    // it, it has less by as far as the body near it has moved. And nothing lies on it yet.
    {
      const { slack, planeBone, looked } = this;
      const go = this.bodyWent(maxBodyMove);
      if (go > 0) for (let p = SU; p < n0; p++) slack[p] -= go;
      planeBone.fill(-1, 0, n0);
      looked.fill(0, 0, n0);
      this.nCon = 0;
      this.turn++;
    }
    this.evStrain = 0;
    // (In a hand the cloth is solved cell after cell (solveCells()): what is pulled at one
    // place then goes round the whole row within a pass, and how soon a thread gives under
    // the pull was set by that. The other way passes it on a cell or two at a time, which
    // is all the same to cloth that hangs or swings, but tears half as much again.)
    const held = this.grabIds.length > 0, cellwise = this.legacy || held;
    const folds = this.contact.begin(held, dt);
    if (held) this.contact.cushion(col, this.pos, this.grabIds, this.grabBy, this.grabAt, this.restV, MARGIN);
    const kern = this.script || (held && !this.kernHolds) ? null : this.kern;
    if (kern) {
      if (this.linkDirty) this.relink();
      kern.tune(this.restV, this.openH, this.bendH / 12, this.shearC, this.bendV, 1 / (2 + PLEAT_C), 1 / (2 + PRESS_C), GRAVITY, AIR_N, AIR_T, SPEED_MOST, RAG_MOST);
      if (cellwise) kern.grip(held, this.grabAt[0], this.grabAt[1], this.grabAt[2], this.strength);
    }
    for (let s = 0; s < SUB; s++) {
      this.nCand = 0;
      if (kern) {
        let strain: number;
        if (cellwise) {
          // (a thread that gave has changed which cells hang together)
          if (this.linkDirty) this.relink();
          // integrate(), applyGrab() and solveCells(), in one go; the threads about to give are
          // listed in the substeps in which one may (every third: see below)
          strain = kern.advanceHeld(this.n, h, s > 0, held && s % 3 === 0);
          this.nCand = kern.found;
        } else strain = kern.advance(this.n, h, s > 0); // integrate() and solve(), in one go
        if (strain > this.evStrain) this.evStrain = strain;
        this.lowY = kern.low;
      } else {
        this.integrate(h, s > 0);
        this.applyGrab();
        if (cellwise) this.solveCells();
        else this.solve();
      }
      this.hoop();
      if (lifted) this.clearBand(skel);
      if (folds) this.contact.solve(this.pos, this.prev, this.invM, s);
      if (this.sewing > 0) this.slowly(h);
      this.collide(col, skel, s);
      // A moving thigh can push cloth through the floor even if it was clear before
      // the body projection. Resolve the support last, also on the impact substep.
      if (this.lowY < FLOOR_NEAR || s === SUB - 1) this.floor();
      if (this.nCand > 0 && s % 3 === 0) this.applyTears();
    }
    this.sewing = Math.max(0, this.sewing - dt);
    this.finish(h, skel);
    this.updateDetached(dt);
    // hem speed for the rustle sound
    let sp = 0, cnt = 0;
    for (let p = (SV - 6) * SU; p < SU * SV; p += 5) {
      sp += Math.hypot(this.vel[p * 3], this.vel[p * 3 + 1], this.vel[p * 3 + 2]);
      cnt++;
    }
    this.evSpeed = sp / cnt;
    this.attrDirty = true;
    this.nrmFresh = false;
  }

  /** how far the body near the skirt has moved in the last step, at the most (metres) */
  private bodyWent(all: number): number {
    const body = this.skin;
    if (!body) return all;
    // (what of it is lower than the cloth hangs, by more than the collider looks out, is not near it)
    const P = body.pos, Q = body.prevPos, low = this.lowY - 0.07;
    let m2 = 0;
    for (let v = 0, o = 0; v < body.n; v += 2, o += 6) {
      if (P[o + 1] < low && Q[o + 1] < low) continue;
      const dx = P[o] - Q[o], dy = P[o + 1] - Q[o + 1], dz = P[o + 2] - Q[o + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > m2) m2 = d2;
    }
    // (every other vertex was looked at: the ones between have not moved much further)
    return m2 > 0 ? Math.sqrt(m2) * 1.1 : 0;
  }

  /** sort the skin of the hips and thighs into the hash, as it lies now; and find where it stands out of the collider */
  private hashSkin(col: BodyCollider, lifted: boolean) {
    const body = this.skin!;
    if (this.skinIds.length === 0) {
      const ids: number[] = [], knees: number[] = [];
      // Every other vertex: they lie 4 to 8 mm apart, within SKIN_SIDE.
      // A lifted hem can reach past the thigh grid to the bend of the knee.
      // Which of them can stand out of the collider: those that hang on more than one bone (the
      // collider's pieces go each with its own), and those that already at rest stand out of
      // the piece they go with (where it runs into another: that one may turn away from under them).
      const out: number[] = [], W = body.wVal, I = body.wIdx, R0 = body.rest;
      for (let v = 0; v < body.n; v += 2) {
        const y = R0[v * 3 + 1];
        if (y <= H.crotch - 0.17) {
          if (y > H.kneeJoint - 0.035) knees.push(v);
          continue;
        }
        if (y >= Y_WAIST + 0.03) continue;
        ids.push(v);
        let most = 0, bone = 0;
        for (let k = 0; k < 4; k++) if (W[v * 4 + k] > most) { most = W[v * 4 + k]; bone = I[v * 4 + k]; }
        if (most < 0.999 || !(col.own(R0[v * 3], y, R0[v * 3 + 2], bone) <= OUT_MIN)) out.push(v);
      }
      this.kneeCount = knees.length;
      ids.push(...knees);
      out.push(...knees);
      this.skinOut = Int32Array.from(out);
      this.skinIds = Int32Array.from(ids);
      this.skinList = new Int32Array(ids.length);
      this.skinKeys = new Int32Array(ids.length);
    }
    const { skinIds, skinHead, skinNext, skinList, skinKeys } = this, P = body.pos, inv = 1 / SKIN_CELL;
    const skip = lifted ? 0 : this.kneeCount, count = skinIds.length - skip;
    skinHead.fill(0);
    for (let k = 0; k < count; k++) {
      const o = skinIds[k] * 3;
      const key = skinKey(Math.floor(P[o] * inv), Math.floor(P[o + 1] * inv), Math.floor(P[o + 2] * inv));
      skinKeys[k] = key;
      skinHead[key + 1]++;
    }
    for (let i = 0; i < SKIN_HASH; i++) { skinNext[i] = skinHead[i]; skinHead[i + 1] += skinHead[i]; }
    for (let k = 0; k < count; k++) skinList[skinNext[skinKeys[k]]++] = skinIds[k];
    const near = this.skinNear, side = body.sideOf, io = 1 / OUT_CELL;
    near.fill(0);
    const list = this.skinOut, upperCount = list.length - this.kneeCount;
    for (let k = 0; k < list.length - skip; k++) {
      const upper = k < upperCount, v = list[k], o = v * 3;
      // cover() only knows the pelvis and upper thigh grids.
      if (!upper && P[o + 1] < this.lowY - OUT_CELL) continue;
      const out = upper ? col.cover(P[o], P[o + 1], P[o + 2], side[v]) : col.sdf(P[o], P[o + 1], P[o + 2]);
      if (!(out > OUT_MIN)) continue;
      const ix = Math.floor(P[o] * io), iy = Math.floor(P[o + 1] * io), iz = Math.floor(P[o + 2] * io);
      for (let c = 0; c < 27; c++) {
        const key = skinKey(ix + (c % 3) - 1, iy + (((c / 3) | 0) % 3) - 1, iz + ((c / 9) | 0) - 1);
        if (near[key] < out) near[key] = out;
      }
    }
    this.skinStale = false;
  }

  /**
   * A substep on: the particles go on as they went (with `went`, as the substep before left
   * them: from where they were to where they are; else as their speeds say), fall, and are
   * held back by the air; none faster than SPEED_MOST, and none of a rag than RAG_MOST.
   */
  private integrate(h: number, went: boolean) {
    const { pos, prev, vel, nrm, nInc, loose, n } = this;
    const gh = -GRAVITY * h, ih = 1 / h;
    const fN = Math.min(1, AIR_N * h), fT = 1 - AIR_T * h;
    let low = 1;
    // (the first row is the seam, which is held; no other particle is)
    for (let p = SU; p < n; p++) {
      if (nInc[p] === 0) continue;
      const o = p * 3;
      const x = pos[o], y = pos[o + 1], z = pos[o + 2];
      let vx: number, vy: number, vz: number;
      if (went) { vx = (x - prev[o]) * ih; vy = (y - prev[o + 1]) * ih; vz = (z - prev[o + 2]) * ih; }
      else { vx = vel[o]; vy = vel[o + 1]; vz = vel[o + 2]; }
      vy += gh;
      const nx = nrm[o], ny = nrm[o + 1], nz = nrm[o + 2];
      const vn = (vx * nx + vy * ny + vz * nz) * fN;
      vx = (vx - nx * vn) * fT; vy = (vy - ny * vn) * fT; vz = (vz - nz * vn) * fT;
      // (and no faster than it may: SPEED_MOST, RAG_MOST)
      const most = loose[p] === 1 ? RAG_MOST : SPEED_MOST, vv = vx * vx + vy * vy + vz * vz;
      if (vv > most * most) { const k = most / Math.sqrt(vv); vx *= k; vy *= k; vz *= k; }
      prev[o] = x; prev[o + 1] = y; prev[o + 2] = z;
      const y1 = y + vy * h;
      pos[o] = x + vx * h; pos[o + 1] = y1; pos[o + 2] = z + vz * h;
      if (y1 < low) low = y1;
    }
    this.lowY = low;
  }

  /** while the mended skirt is drawn together (sewing): no particle goes further in a substep than SEW_MOST takes it, whatever fetches it. Only the body may push it further, for it has its say after. */
  private slowly(h: number) {
    const { pos, prev, n } = this, most = SEW_MOST * h;
    for (let p = SU, o = SU * 3; p < n; p++, o += 3) {
      const x = prev[o], y = prev[o + 1], z = prev[o + 2];
      const dx = pos[o] - x, dy = pos[o + 1] - y, dz = pos[o + 2] - z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 <= most * most) continue;
      const k = most / Math.sqrt(d2);
      pos[o] = x + dx * k; pos[o + 1] = y + dy * k; pos[o + 2] = z + dz * k;
    }
  }

  /**
   * The end of a step: how fast the particles go, how much room they are known to have under
   * them where they are now, and whether the cloth has come to rest. At
   * rest it lies still on the pelvis, which may itself be on the move (a figure that stands
   * sways): what counts is how far a particle has gone from where the pelvis would have taken it.
   */
  private finish(h: number, skel: Skeleton) {
    const { pos, prev, pos0, vel, nInc, slack, seen, room, n } = this;
    const ih = 1 / h;
    const O = skel.o, R = skel.R, Op = skel.prevO, Rp = skel.prevR;
    // the turn the pelvis has made in the step, less none at all (R * Rp^T - 1)
    const m00 = R[0] * Rp[0] + R[1] * Rp[1] + R[2] * Rp[2] - 1, m01 = R[0] * Rp[3] + R[1] * Rp[4] + R[2] * Rp[5], m02 = R[0] * Rp[6] + R[1] * Rp[7] + R[2] * Rp[8];
    const m10 = R[3] * Rp[0] + R[4] * Rp[1] + R[5] * Rp[2], m11 = R[3] * Rp[3] + R[4] * Rp[4] + R[5] * Rp[5] - 1, m12 = R[3] * Rp[6] + R[4] * Rp[7] + R[5] * Rp[8];
    const m20 = R[6] * Rp[0] + R[7] * Rp[1] + R[8] * Rp[2], m21 = R[6] * Rp[3] + R[7] * Rp[4] + R[8] * Rp[5], m22 = R[6] * Rp[6] + R[7] * Rp[7] + R[8] * Rp[8] - 1;
    const tx = O[0] - Op[0], ty = O[1] - Op[1], tz = O[2] - Op[2];
    let most = 0;
    for (let p = SU; p < n; p++) {
      if (nInc[p] === 0) continue;
      const o = p * 3;
      const x = pos[o], y = pos[o + 1], z = pos[o + 2];
      vel[o] = (x - prev[o]) * ih; vel[o + 1] = (y - prev[o + 1]) * ih; vel[o + 2] = (z - prev[o + 2]) * ih;
      const sx = x - seen[o], sy = y - seen[o + 1], sz = z - seen[o + 2];
      room[p] = slack[p] - Math.sqrt(sx * sx + sy * sy + sz * sz);
      const ax = pos0[o], ay = pos0[o + 1], az = pos0[o + 2];
      const lx = ax - Op[0], ly = ay - Op[1], lz = az - Op[2];
      const ex = x - ax - (m00 * lx + m01 * ly + m02 * lz + tx);
      const ey = y - ay - (m10 * lx + m11 * ly + m12 * lz + ty);
      const ez = z - az - (m20 * lx + m21 * ly + m22 * lz + tz);
      const e2 = ex * ex + ey * ey + ez * ez;
      if (e2 > most) most = e2;
    }
    this.moved = Math.sqrt(most);
    let loose = this.grabIds.length > 0;
    if (!loose) for (let c = 0; c < this.nCells; c++) if (this.detached[c]) { loose = true; break; }
    this.calm = !loose && this.moved < REST_MOVE ? this.calm + 1 : 0;
    if (this.calm >= REST_STEPS) this.rest(skel);
  }

  /** a leg bone as it stands to the pelvis: where its joint is, and how it is turned (12 numbers) */
  private static toPelvis(skel: Skeleton, b: number, out: Float64Array, at: number) {
    const O = skel.o, R = skel.R, b3 = b * 3, b9 = b * 9;
    const dx = O[b3] - O[0], dy = O[b3 + 1] - O[1], dz = O[b3 + 2] - O[2];
    for (let c = 0; c < 3; c++) {
      out[at + c] = R[c] * dx + R[3 + c] * dy + R[6 + c] * dz;
      for (let k = 0; k < 3; k++) out[at + 3 + c * 3 + k] = R[c] * R[b9 + k] + R[3 + c] * R[b9 + 3 + k] + R[6 + c] * R[b9 + 6 + k];
    }
  }

  /** go to sleep as it lies */
  private rest(skel: Skeleton) {
    const { pos, lie, vel, n } = this, O = skel.o, R = skel.R;
    for (let p = 0, o = 0; p < n; p++, o += 3) {
      const dx = pos[o] - O[0], dy = pos[o + 1] - O[1], dz = pos[o + 2] - O[2];
      lie[o] = R[0] * dx + R[3] * dy + R[6] * dz;
      lie[o + 1] = R[1] * dx + R[4] * dy + R[7] * dz;
      lie[o + 2] = R[2] * dx + R[5] * dy + R[8] * dz;
    }
    vel.fill(0, 0, n * 3);
    for (let b = 1; b < 7; b++) Skirt.toPelvis(skel, b, this.stood, (b - 1) * 12);
    for (let k = 0; k < 3; k++) this.rode[k] = O[k];
    for (let k = 0; k < 9; k++) this.rode[3 + k] = R[k];
    this.asleep = true;
    this.moved = 0;
  }

  private now = new Float64Array(12);
  /** asleep: has the body moved under the cloth by more than the cloth can be let lie through? */
  private stirred(skel: Skeleton): boolean {
    const O = skel.o, R = skel.R, Op = skel.prevO, Rp = skel.prevR;
    if (Math.hypot(O[0] - Op[0], O[1] - Op[1], O[2] - Op[2]) > WAKE_GO) return true;
    for (let k = 0; k < 9; k++) if (Math.abs(R[k] - Rp[k]) > WAKE_TURN) return true;
    const now = this.now, was = this.stood;
    for (let b = 1; b < 7; b++) {
      Skirt.toPelvis(skel, b, now, 0);
      const at = (b - 1) * 12;
      let turn = 0;
      for (let k = 3; k < 12; k++) turn = Math.max(turn, Math.abs(now[k] - was[at + k]));
      const went = Math.hypot(now[0] - was[at], now[1] - was[at + 1], now[2] - was[at + 2]) + WAKE_ARM * turn;
      if (went > (b === B.THIGH_L || b === B.THIGH_R ? WAKE_THIGH : WAKE_SHIN)) return true;
    }
    return false;
  }

  /** asleep: go where the pelvis goes */
  private ride(skel: Skeleton) {
    this.evSpeed = 0;
    const O = skel.o, R = skel.R, rode = this.rode;
    let same = true;
    for (let k = 0; k < 3; k++) if (rode[k] !== O[k]) same = false;
    for (let k = 0; k < 9; k++) if (rode[3 + k] !== R[k]) same = false;
    if (same) return;
    for (let k = 0; k < 3; k++) rode[k] = O[k];
    for (let k = 0; k < 9; k++) rode[3 + k] = R[k];
    const { pos, prev, lie, n } = this;
    for (let p = 0, o = 0; p < n; p++, o += 3) {
      const x = lie[o], y = lie[o + 1], z = lie[o + 2];
      prev[o] = pos[o] = O[0] + R[0] * x + R[1] * y + R[2] * z;
      prev[o + 1] = pos[o + 1] = Math.max(CLOTH_FLOOR, O[1] + R[3] * x + R[4] * y + R[5] * z);
      prev[o + 2] = pos[o + 2] = O[2] + R[6] * x + R[7] * y + R[8] * z;
    }
    this.attrDirty = true;
    this.nrmFresh = false;
  }

  /**
   * Mended, the cloth is sewn together where it hangs, and draws itself home. Cloth that a
   * hand has dragged in between the legs or round one cannot: the body bars its way, and it
   * would stay strung across it for good. So what cannot go home in a straight line for the
   * body is put there at once.
   *
   * Home is where it hung when the skirt was new, which is where it belongs only while the
   * figure stands as it stood then (over a lifted thigh it would be cut in two by it): until
   * it does, this waits. And a leg that is lifted while the gaps are still closing (sewing)
   * can come through one of them: so when they are closed all of it is looked at once more.
   */
  private home(col: BodyCollider, skel: Skeleton) {
    const now = this.now, legs = this.hungLegs;
    for (let s = 0; s < 2; s++) {
      Skirt.toPelvis(skel, s ? B.THIGH_R : B.THIGH_L, now, 0);
      const at = s * 12;
      let turn = 0;
      for (let k = 3; k < 12; k++) turn = Math.max(turn, Math.abs(now[k] - legs[at + k]));
      if (Math.hypot(now[0] - legs[at], now[1] - legs[at + 1], now[2] - legs[at + 2]) + WAKE_ARM * turn > HOME_STAND) return;
    }
    this.homing = this.sewing > 0 ? 1 : 0;
    // where the pelvis has gone since the skirt was hung, home has gone with it (R * R0^T)
    const O = skel.o, R = skel.R, was = this.hungAt, m = new Float64Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] = R[i * 3] * was[3 + j * 3] + R[i * 3 + 1] * was[4 + j * 3] + R[i * 3 + 2] * was[5 + j * 3];
    const { pos, prev, vel, nInc, slack } = this, from = this.snap0.pos;
    let put = 0;
    for (let p = SU, end = Math.min(this.n, this.snap0.n); p < end; p++) {
      if (nInc[p] === 0) continue;
      const o = p * 3;
      const lx = from[o] - was[0], ly = from[o + 1] - was[1], lz = from[o + 2] - was[2];
      const hx = O[0] + m[0] * lx + m[1] * ly + m[2] * lz, hy = O[1] + m[3] * lx + m[4] * ly + m[5] * lz, hz = O[2] + m[6] * lx + m[7] * ly + m[8] * lz;
      const x = pos[o], y = pos[o + 1], z = pos[o + 2];
      const dx = hx - x, dy = hy - y, dz = hz - z, far = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (far < HOME_NEAR) continue;
      const n = Math.min(HOME_MOST, Math.ceil(far / HOME_PACE));
      let barred = false;
      for (let k = 1; k < n && !barred; k++) {
        const t = k / n;
        barred = col.sdf(x + dx * t, y + dy * t, z + dz * t) < -HOME_BAR;
      }
      // (nor is it put inside the body)
      if (!barred || col.sdf(hx, hy, hz) < 0) continue;
      pos[o] = prev[o] = hx; pos[o + 1] = prev[o + 1] = hy; pos[o + 2] = prev[o + 2] = hz;
      vel[o] = vel[o + 1] = vel[o + 2] = 0;
      slack[p] = 0;
      put++;
    }
    if (put > 0) { this.nrmFresh = false; this.attrDirty = true; }
  }

  /** work the cloth out again from the next step on */
  wake() {
    this.calm = 0;
    if (!this.asleep) return;
    this.asleep = false;
    // (where the body is now from the cloth has to be looked at afresh)
    this.slack.fill(0, 0, this.n);
  }

  /** put a point that is in the body (d over it: less than nothing) out of it the nearest way; how far it is over it then */
  private static out(col: BodyCollider, p: number[], d: number): number {
    for (let i = 0; i < 3 && d < 0; i++) {
      col.gradient(d);
      const by = HAND_OFF - d;
      p[0] += col.gx * by; p[1] += col.gy * by; p[2] += col.gz * by;
      d = col.sdf(p[0], p[1], p[2]);
    }
    return d;
  }

  /**
   * The hand goes to where it is wanted, but not into the body: there it goes along it, as a
   * hand does, and stays on the side it came from. (It used to go straight through, and the
   * cloth with it: pulled through a thigh or the hips, cloth is strung across them and never
   * comes to rest.) With nothing in its way it is where it is wanted at once, as it always was.
   */
  private reach(col: BodyCollider) {
    const at = this.grabAt, to = this.grabTarget, next = this.grabNext;
    // (the body may have come upon it where it was)
    const d0 = col.sdf(at[0], at[1], at[2]);
    if (d0 < 0) Skirt.out(col, at, d0);
    let slid = 0;
    for (let k = 0; k < HAND_MOST; k++) {
      const dx = to[0] - at[0], dy = to[1] - at[1], dz = to[2] - at[2];
      const far = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (far === 0) return;
      if (far > HAND_PACE) {
        const f = HAND_PACE / far;
        next[0] = at[0] + dx * f; next[1] = at[1] + dy * f; next[2] = at[2] + dz * f;
      } else { next[0] = to[0]; next[1] = to[1]; next[2] = to[2]; }
      const d = col.sdf(next[0], next[1], next[2]);
      if (d < 0) {
        // into the body: out of it again the nearest way, and so along it
        if (Skirt.out(col, next, d) < 0) return;
        // (no nearer for that: it is as near as the body lets it come)
        const left = Math.hypot(to[0] - next[0], to[1] - next[1], to[2] - next[2]);
        if (left > far - HAND_PACE * HAND_GAIN) return;
        slid += Math.hypot(next[0] - at[0], next[1] - at[1], next[2] - at[2]);
      }
      at[0] = next[0]; at[1] = next[1]; at[2] = next[2];
      if (slid >= HAND_SLIDE) return;
    }
  }

  private applyGrab() {
    const { pos } = this, at = this.grabAt;
    for (let k = 0; k < this.grabIds.length; k++) {
      const p = this.grabIds[k] * 3, f = this.grabBy[k];
      pos[p] += (at[0] + this.grabOff[k * 3] - pos[p]) * f;
      pos[p + 1] += (at[1] + this.grabOff[k * 3 + 1] - pos[p + 1]) * f;
      pos[p + 2] += (at[2] + this.grabOff[k * 3 + 2] - pos[p + 2]) * f;
    }
  }

  /** rigid-ish distance constraint that also records tear candidates */
  private edge(a: number, b: number, rest: number, hem: boolean) {
    const { pos, invM } = this;
    const wa = invM[a], wb = invM[b], w = wa + wb;
    if (w === 0) return;
    const ao = a * 3, bo = b * 3;
    const dx = pos[ao] - pos[bo], dy = pos[ao + 1] - pos[bo + 1], dz = pos[ao + 2] - pos[bo + 2];
    const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (L < 1e-9) return;
    const ratio = L / rest;
    if (ratio > 1.1) {
      if (ratio > this.evStrain) this.evStrain = ratio;
      if (ratio > 1.3 && this.grabIds.length > 0 && this.nCand < MAX_CAND) {
        const ra = this.rowP[a], rb = this.rowP[b];
        // a tear grows from a free edge or an existing crack tip far more easily than it starts
        const sa = this.splittable(a, b), sb = this.splittable(b, a);
        const fa = sa && (this.weak[a] === 1 || this.nInc[a] < 4);
        const fb = sb && (this.weak[b] === 1 || this.nInc[b] < 4);
        if (sa || sb) {
          let thr = fa || fb ? 1.36 : 2.5;
          if (hem) thr *= 1.3;
          if (ra <= 1 || rb <= 1) thr *= 2.0; // reinforced waist seam
          thr = 1 + (thr - 1) * this.strength;
          if (ratio > thr) {
            const k = this.nCand++;
            if (fa || (!fb && sa)) { this.candA[k] = a; this.candB[k] = b; } else { this.candA[k] = b; this.candB[k] = a; }
            this.candS[k] = ratio / thr;
          }
        }
      }
    }
    const corr = (L - rest) / (L * w);
    pos[ao] -= dx * corr * wa; pos[ao + 1] -= dy * corr * wa; pos[ao + 2] -= dz * corr * wa;
    pos[bo] += dx * corr * wb; pos[bo + 1] += dy * corr * wb; pos[bo + 2] += dz * corr * wb;
  }

  /** set to solve the cells one after another as they come always, not only in a hand (for comparing; see step) */
  legacy = false;

  private soft(a: number, b: number, rest: number, compliance: number) {
    const { pos, invM } = this;
    const wa = invM[a], wb = invM[b], w = wa + wb;
    if (w === 0) return;
    const ao = a * 3, bo = b * 3;
    const dx = pos[ao] - pos[bo], dy = pos[ao + 1] - pos[bo + 1], dz = pos[ao + 2] - pos[bo + 2];
    const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (L < 1e-9) return;
    const corr = (L - rest) / (L * (w + compliance));
    pos[ao] -= dx * corr * wa; pos[ao + 1] -= dy * corr * wa; pos[ao + 2] -= dz * corr * wa;
    pos[bo] += dx * corr * wb; pos[bo + 1] += dy * corr * wb; pos[bo + 2] += dz * corr * wb;
  }

  /**
   * A stitch of the weave around the skirt, in row r. It is as wide as its pleat stands open:
   * pulled toward the width it was pressed to, harder to press narrower than that, and plain
   * cloth once the pleat is laid out flat. Returns the width it had.
   */
  private weft(a: number, b: number, r: number, hem: boolean): number {
    const { pos, invM } = this;
    const ao = a * 3, bo = b * 3;
    const dx = pos[ao] - pos[bo], dy = pos[ao + 1] - pos[bo + 1], dz = pos[ao + 2] - pos[bo + 2];
    const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (L > this.openH) { this.edge(a, b, this.openH, hem); return this.openH; }
    const wa = invM[a], wb = invM[b], w = wa + wb;
    if (w === 0 || L < 1e-9) return L;
    const rest = this.restH[r];
    const corr = (L - rest) / (L * (w + (L > rest ? PLEAT_C : PRESS_C)));
    pos[ao] -= dx * corr * wa; pos[ao + 1] -= dy * corr * wa; pos[ao + 2] -= dz * corr * wa;
    pos[bo] += dx * corr * wb; pos[bo + 1] += dy * corr * wb; pos[bo + 2] += dz * corr * wb;
    return L;
  }

  /** shear: the two diagonals of a cell stay as long as each other, whatever its width */
  private square(a: number, b: number, d: number, e: number) {
    const { pos, invM } = this;
    const wa = invM[a], wb = invM[b], wd = invM[d], we = invM[e], w = wa + wb + wd + we;
    if (w === 0) return;
    const ao = a * 3, bo = b * 3, d3 = d * 3, eo = e * 3;
    const ux = pos[eo] - pos[ao], uy = pos[eo + 1] - pos[ao + 1], uz = pos[eo + 2] - pos[ao + 2];
    const vx = pos[d3] - pos[bo], vy = pos[d3 + 1] - pos[bo + 1], vz = pos[d3 + 2] - pos[bo + 2];
    const lu = Math.sqrt(ux * ux + uy * uy + uz * uz), lv = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (lu < 1e-9 || lv < 1e-9) return;
    const k = (lu - lv) / (w + this.shearC), su = k / lu, sv = k / lv;
    pos[ao] += ux * su * wa; pos[ao + 1] += uy * su * wa; pos[ao + 2] += uz * su * wa;
    pos[eo] -= ux * su * we; pos[eo + 1] -= uy * su * we; pos[eo + 2] -= uz * su * we;
    pos[bo] -= vx * sv * wb; pos[bo + 1] -= vy * sv * wb; pos[bo + 2] -= vz * sv * wb;
    pos[d3] += vx * sv * wd; pos[d3 + 1] += vy * sv * wd; pos[d3 + 2] += vz * sv * wd;
  }

  /**
   * Bending around the skirt: q is pulled toward the line through its neighbours p and s and
   * they the other way, which leaves the lengths of the stitches alone (a spring from p to s
   * would open the pleats to straighten the cloth) and an evenly curved row as it is.
   */
  private flat(p: number, q: number, s: number, k: number) {
    const { pos, invM } = this;
    const wp = invM[p], wq = invM[q], ws = invM[s], w = wp + ws + 2 * wq;
    if (w === 0) return;
    const po = p * 3, qo = q * 3, so = s * 3, f = k / (3 * w);
    const hx = (2 * pos[qo] - pos[po] - pos[so]) * f;
    const hy = (2 * pos[qo + 1] - pos[po + 1] - pos[so + 1]) * f;
    const hz = (2 * pos[qo + 2] - pos[po + 2] - pos[so + 2]) * f;
    pos[po] += 2 * wp * hx; pos[po + 1] += 2 * wp * hy; pos[po + 2] += 2 * wp * hz;
    pos[so] += 2 * ws * hx; pos[so + 1] += 2 * ws * hy; pos[so + 2] += 2 * ws * hz;
    pos[qo] -= 4 * wq * hx; pos[qo + 1] -= 4 * wq * hy; pos[qo + 2] -= 4 * wq * hz;
  }

  /**
   * One pass over what holds the cloth together, cell after cell: every bond of a cell, then the
   * next cell round the skirt, and row after row from the waist down. What is pulled at one
   * place has then gone round its whole row and down to the hem within the pass: it is how cloth
   * in a hand is worked (see step()).
   *
   * A row begins one cell further round than the row above it began. That is all the same to
   * the cloth, and lets the kernel work several rows at once to the very same end (cells() in
   * skirtKernel.c, which is this pass: keep the two in step).
   */
  private solveCells() {
    const { cc, alive, restV } = this;
    const lastRow = SV - 2, kH = this.bendH;
    for (let r = 0; r <= lastRow; r++) {
      for (let m = 0, i = r % SU; m < SU; m++, i = i + 1 === SU ? 0 : i + 1) {
        const c = r * SU + i;
        if (!alive[c]) continue;
        const c4 = c * 4;
        const a = cc[c4], b = cc[c4 + 1], d = cc[c4 + 2], e = cc[c4 + 3];
        this.weft(a, b, r, false);
        this.edge(a, d, restV, false);
        const cb = c + SU;
        const sharedBelow = r < lastRow && alive[cb] && cc[cb * 4] === d && cc[cb * 4 + 1] === e;
        if (!sharedBelow) this.weft(d, e, r + 1, r === lastRow);
        const cr = r * SU + ((i + 1) % SU);
        const sharedRight = alive[cr] && cc[cr * 4] === b && cc[cr * 4 + 2] === e;
        if (!sharedRight) this.edge(b, e, restV, false);
        this.square(a, b, d, e);
        // bending across neighbouring cells that are still joined
        if (sharedRight) {
          this.flat(a, b, cc[cr * 4 + 1], kH);
          if (r === lastRow) this.flat(d, e, cc[cr * 4 + 3], kH);
        }
        if (sharedBelow) this.soft(a, cc[cb * 4 + 2], 2 * restV, this.bendV);
      }
    }
  }

  /** which cells hang together, for the solver (see `link`) */
  private relink() {
    const { cc, alive, link, nextU, nextL, below2, nCells } = this;
    const lastRow = SV - 2;
    for (let c = 0; c < nCells; c++) {
      if (!alive[c]) { link[c] = 0; continue; }
      const r = (c / SU) | 0, i = c - r * SU, c4 = c * 4;
      const b = cc[c4 + 1], d = cc[c4 + 2], e = cc[c4 + 3];
      let f = 4;
      const cb = c + SU;
      if (r < lastRow && alive[cb] && cc[cb * 4] === d && cc[cb * 4 + 1] === e) { f |= 1; below2[c] = cc[cb * 4 + 2]; }
      const cr = r * SU + ((i + 1) % SU);
      if (alive[cr] && cc[cr * 4] === b && cc[cr * 4 + 2] === e) { f |= 2; nextU[c] = cc[cr * 4 + 1]; nextL[c] = cc[cr * 4 + 3]; }
      link[c] = f;
    }
    // And for the hoop: how many of its columns each row still hangs from the waist by, cell
    // on cell without a break.
    const { hung } = this;
    hung.fill(0);
    for (let i = 0; i < SU; i++) {
      for (let r = 0, c = i; r <= lastRow && link[c] && (r === 0 || link[c - SU] & 1); r++, c += SU) hung[r + 1]++;
    }
    for (let r = 1; r < SV; r++) hung[r] = Math.min(1, Math.max(0, (hung[r] / SU - HOOP_LOOSE) / (HOOP_HUNG - HOOP_LOOSE)));
    this.linkDirty = false;
  }

  /**
   * One pass over what holds the cloth together, row by row from the waist down (so that what
   * hangs from the seam is held up by it within the pass), and in a row one kind of bond after
   * another: the weave around the skirt (weft), the threads down it (edge), the squareness of
   * the cells (square), and its stiffness around (flat) and down (soft). Bonds of one kind are
   * taken so that no two in a row share a particle: every other cell, or every third. They then
   * do not wait for each other, and the processor works several of them at once; taken cell by
   * cell as they come, each waits for the one before it, and the pass takes twice as long.
   *
   * Only the seam is held (the first row of particles): every other particle weighs the same.
   */
  private solve() {
    if (this.linkDirty) this.relink();
    const { pos, cc, link, nextU, nextL, below2, restH, restV, openH } = this;
    const lastRow = SV - 2, kF = this.bendH / 12, shearC = this.shearC, bendV = this.bendV;
    const kOpen = 1 / (2 + PLEAT_C), kPress = 1 / (2 + PRESS_C);
    const hot2 = 1.21 * restV * restV, rest2 = 2 * restV;
    for (let r = 0; r <= lastRow; r++) {
      const base = r * SU, end = base + SU;
      const top = r > 0, hem = r === lastRow;
      const restT = restH[r], restB = restH[r + 1];
      // ---- the weave around the skirt: a stitch is as wide as its pleat stands open
      for (let par = 0; par < 2; par++) {
        for (let c = base + par; c < end; c += 2) {
          const f = link[c];
          if (f === 0) continue;
          const c4 = c * 4;
          if (top) {
            const a = cc[c4] * 3, b = cc[c4 + 1] * 3;
            const dx = pos[a] - pos[b], dy = pos[a + 1] - pos[b + 1], dz = pos[a + 2] - pos[b + 2];
            const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
            // (laid out flat it is plain cloth, and may tear)
            if (L > openH) this.edge(cc[c4], cc[c4 + 1], openH, false);
            else if (L > 1e-9) {
              const k = (1 - restT / L) * (L > restT ? kOpen : kPress);
              pos[a] -= dx * k; pos[a + 1] -= dy * k; pos[a + 2] -= dz * k;
              pos[b] += dx * k; pos[b + 1] += dy * k; pos[b + 2] += dz * k;
            }
          }
          if ((f & 1) === 0) {
            // its lower edge is nobody else's: the hem, or a tear
            const a = cc[c4 + 2] * 3, b = cc[c4 + 3] * 3;
            const dx = pos[a] - pos[b], dy = pos[a + 1] - pos[b + 1], dz = pos[a + 2] - pos[b + 2];
            const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (L > openH) this.edge(cc[c4 + 2], cc[c4 + 3], openH, hem);
            else if (L > 1e-9) {
              const k = (1 - restB / L) * (L > restB ? kOpen : kPress);
              pos[a] -= dx * k; pos[a + 1] -= dy * k; pos[a + 2] -= dz * k;
              pos[b] += dx * k; pos[b + 1] += dy * k; pos[b + 2] += dz * k;
            }
          }
        }
      }
      // ---- the threads down the skirt, which do not give
      {
        const k0 = top ? 0.5 : 1;
        for (let c = base; c < end; c++) {
          const f = link[c];
          if (f === 0) continue;
          const c4 = c * 4, a = cc[c4] * 3, d = cc[c4 + 2] * 3;
          const dx = pos[a] - pos[d], dy = pos[a + 1] - pos[d + 1], dz = pos[a + 2] - pos[d + 2];
          const L2 = dx * dx + dy * dy + dz * dz;
          // (strained: that is counted, and it may tear)
          if (L2 > hot2) this.edge(cc[c4], cc[c4 + 2], restV, false);
          else if (L2 > 1e-18) {
            const k = (1 - restV / Math.sqrt(L2)) * k0;
            if (top) { pos[a] -= dx * k; pos[a + 1] -= dy * k; pos[a + 2] -= dz * k; }
            pos[d] += dx * k; pos[d + 1] += dy * k; pos[d + 2] += dz * k;
          }
          if ((f & 2) === 0) this.edge(cc[c4 + 1], cc[c4 + 3], restV, false);
        }
      }
      // ---- shear: the two diagonals of a cell stay as long as each other, whatever its width
      {
        const iw = 1 / ((top ? 4 : 2) + shearC);
        for (let par = 0; par < 2; par++) {
          for (let c = base + par; c < end; c += 2) {
            if (link[c] === 0) continue;
            const c4 = c * 4, a = cc[c4] * 3, b = cc[c4 + 1] * 3, d = cc[c4 + 2] * 3, e = cc[c4 + 3] * 3;
            const ux = pos[e] - pos[a], uy = pos[e + 1] - pos[a + 1], uz = pos[e + 2] - pos[a + 2];
            const vx = pos[d] - pos[b], vy = pos[d + 1] - pos[b + 1], vz = pos[d + 2] - pos[b + 2];
            const lu = Math.sqrt(ux * ux + uy * uy + uz * uz), lv = Math.sqrt(vx * vx + vy * vy + vz * vz);
            if (lu < 1e-9 || lv < 1e-9) continue;
            const k = (lu - lv) * iw, su = k / lu, sv = k / lv;
            if (top) {
              pos[a] += ux * su; pos[a + 1] += uy * su; pos[a + 2] += uz * su;
              pos[b] -= vx * sv; pos[b + 1] -= vy * sv; pos[b + 2] -= vz * sv;
            }
            pos[e] -= ux * su; pos[e + 1] -= uy * su; pos[e + 2] -= uz * su;
            pos[d] += vx * sv; pos[d + 1] += vy * sv; pos[d + 2] += vz * sv;
          }
        }
      }
      // ---- bending around the skirt, across cells that are still joined: a particle is pulled
      // toward the line through its two neighbours and they the other way, which leaves the
      // lengths of the stitches alone and an evenly curved row as it is
      if (top || hem) {
        for (let m = 0; m < 3; m++) {
          for (let c = base + m; c < end; c += 3) {
            if ((link[c] & 2) === 0) continue;
            const c4 = c * 4;
            if (top) {
              const p = cc[c4] * 3, q = cc[c4 + 1] * 3, t = nextU[c] * 3;
              const hx = (2 * pos[q] - pos[p] - pos[t]) * kF, hy = (2 * pos[q + 1] - pos[p + 1] - pos[t + 1]) * kF, hz = (2 * pos[q + 2] - pos[p + 2] - pos[t + 2]) * kF;
              pos[p] += 2 * hx; pos[p + 1] += 2 * hy; pos[p + 2] += 2 * hz;
              pos[t] += 2 * hx; pos[t + 1] += 2 * hy; pos[t + 2] += 2 * hz;
              pos[q] -= 4 * hx; pos[q + 1] -= 4 * hy; pos[q + 2] -= 4 * hz;
            }
            if (hem) {
              const p = cc[c4 + 2] * 3, q = cc[c4 + 3] * 3, t = nextL[c] * 3;
              const hx = (2 * pos[q] - pos[p] - pos[t]) * kF, hy = (2 * pos[q + 1] - pos[p + 1] - pos[t + 1]) * kF, hz = (2 * pos[q + 2] - pos[p + 2] - pos[t + 2]) * kF;
              pos[p] += 2 * hx; pos[p + 1] += 2 * hy; pos[p + 2] += 2 * hz;
              pos[t] += 2 * hx; pos[t + 1] += 2 * hy; pos[t + 2] += 2 * hz;
              pos[q] -= 4 * hx; pos[q + 1] -= 4 * hy; pos[q + 2] -= 4 * hz;
            }
          }
        }
      }
      // ---- bending down the skirt: a particle and the one two rows under it
      {
        const iw = 1 / ((top ? 2 : 1) + bendV);
        for (let c = base; c < end; c++) {
          if ((link[c] & 1) === 0) continue;
          const a = cc[c * 4] * 3, t = below2[c] * 3;
          const dx = pos[a] - pos[t], dy = pos[a + 1] - pos[t + 1], dz = pos[a + 2] - pos[t + 2];
          const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (L < 1e-9) continue;
          const k = (1 - rest2 / L) * iw;
          if (top) { pos[a] -= dx * k; pos[a + 1] -= dy * k; pos[a + 2] -= dz * k; }
          pos[t] += dx * k; pos[t + 1] += dy * k; pos[t + 2] += dz * k;
        }
      }
    }
  }

  /**
   * Pressed pleats stand against each other, and a row of them holds its round like the hoop
   * of a lampshade: it will not hang in on the legs. Stitch by stitch that takes far more
   * passes than there are, so it is said of the row as a whole: it keeps the room it encloses.
   * (A row that has been torn through is cloth like any other.)
   *
   * That is so of a row that hangs level from the waist with its pleats pressed, and of no
   * other. What a row encloses is taken as seen from above, and one that hangs aslant shows the
   * less of it the larger it is made, for it then hangs the more aslant: torn loose of the skirt
   * above it along most of its length, or dragged aslant in a hand, it would be made larger
   * without end, and stitch by stitch nothing takes that back in time either. So the less a
   * row is a hoop, the less is done for it (HOOP_HUNG and the others): one most of whose
   * columns no longer hang from the waist, one whose pleats are laid out flat as it is (larger
   * still would only strain its threads), and one folded flat or over on itself, which to make
   * it larger does not open.
   */
  private hoop() {
    const { pos, area0, ringCut, hung, restH } = this;
    const k = this.hoopK;
    if (k <= 0) return;
    if (this.linkDirty) this.relink();
    const open2 = this.openH * this.openH;
    for (let r = 1; r < SV; r++) {
      if (ringCut[r] || hung[r] === 0) continue;
      const m = this.ringArea(r), A = m[0], want = area0[r] * this.hoopA;
      if (A >= want) continue;
      // how far its pleats are laid open (0 pressed .. 1 flat), and how much of a hoop it is by the least of the three
      const rest2 = restH[r] * restH[r], open = (m[3] - rest2) / (open2 - rest2);
      const part = Math.min(hung[r], (HOOP_OPEN - open) / (HOOP_OPEN - HOOP_PRESSED), (A / want - HOOP_FLAT) / (HOOP_ROUND - HOOP_FLAT));
      if (!(part > 0)) continue;
      const g = (Math.sqrt(want / A) - 1) * k * part, cx = m[1], cz = m[2];
      for (let o = r * SU * 3, end = o + SU * 3; o < end; o += 3) {
        pos[o] += (pos[o] - cx) * g;
        pos[o + 2] += (pos[o + 2] - cz) * g;
      }
    }
  }

  /** nothing goes through the floor, and what lies on it does not slide far */
  private floor() {
    const { pos, prev, nInc, n } = this;
    for (let p = SU; p < n; p++) {
      const o = p * 3;
      if (pos[o + 1] >= CLOTH_FLOOR || nInc[p] === 0) continue;
      pos[o + 1] = CLOTH_FLOOR;
      pos[o] = prev[o] + (pos[o] - prev[o]) * 0.2;
      pos[o + 2] = prev[o + 2] + (pos[o + 2] - prev[o + 2]) * 0.2;
    }
  }

  /**
   * Keep the cloth off the body. Every other substep the particles that may have come near the
   * body are looked at: one that has is given the plane it is not to pass, which it keeps for
   * the rest of the step (the body does not move within a step, and the cloth not far). It is
   * given it a little before it touches, so it need not be looked at again until it does. Then
   * all that have a plane are put back behind it, and rubbed by the body as it goes by.
   */
  private collide(col: BodyCollider, skel: Skeleton, s: number) {
    const { pos, prev, nInc, slack, seen, plane, planeBone, bodyGo, con, looked, depth, n, skinHead, skinList, skinAt, skinPl, skinNear } = this;
    if ((s & 1) === 0) {
      const skin = this.skinOn ? this.skin : null, SP = skin ? skin.pos : pos, SN = skin ? skin.nrm : pos, inv = 1 / SKIN_CELL, io = 1 / OUT_CELL;
      const R = skel.R, Rp = skel.prevR, O = skel.o, Op = skel.prevO, turn = this.turn;
      let nCon = this.nCon;
      for (let p = SU; p < n; p++) {
        if (planeBone[p] >= 0 || nInc[p] === 0) continue;
        const o = p * 3;
        let x = pos[o], y = pos[o + 1], z = pos[o + 2];
        // the room it had where it was last looked at, and how far it has gone from there
        const room = slack[p];
        if (room > TOUCH) {
          const mx = x - seen[o], my = y - seen[o + 1], mz = z - seen[o + 2];
          const m2 = mx * mx + my * my + mz * mz, far = room - TOUCH;
          if (m2 < far * far) {
            // It cannot have come to the body. It is looked at all the same where its pleat
            // wants to know how much room it has (updatePleats): once in a step, and in turns.
            if (looked[p] !== 0 || ((p + turn) & 3) !== 0) continue;
            const spare = room - NEAR - depth[p];
            if (spare > 0 && m2 < spare * spare) continue;
          }
        }
        looked[p] = 1;
        const d = col.sdf(x, y, z);
        seen[o] = x; seen[o + 1] = y; seen[o + 2] = z;
        let over = d;
        let gx = 0, gy = 0, gz = 0;
        const p4 = p * 4;
        if (skin) {
          // the skin itself, where it stands out of the collider: the lowest the cloth stands over any of it
          const out = skinNear[skinKey(Math.floor(x * io), Math.floor(y * io), Math.floor(z * io))];
          if (out > 0 && d - out < MARGIN + AHEAD) {
            over = Math.min(d, SKIN_SIDE);
            if (skinAt[p] === 0) {
              // once a step: the skin does not move within one, and the cloth not far
              let best = over, at = -1;
              const ix = Math.floor(x * inv), iy = Math.floor(y * inv), iz = Math.floor(z * inv);
              for (let c = 0; c < 27; c++) {
                const key = skinKey(ix + (c % 3) - 1, iy + (((c / 3) | 0) % 3) - 1, iz + ((c / 9) | 0) - 1);
                for (let k = skinHead[key], end = skinHead[key + 1]; k < end; k++) {
                  const o = skinList[k] * 3;
                  const wx = x - SP[o], wy = y - SP[o + 1], wz = z - SP[o + 2];
                  const s = wx * SN[o] + wy * SN[o + 1] + wz * SN[o + 2];
                  if (s >= best || s < -SKIN_BEHIND || wx * wx + wy * wy + wz * wz - s * s > SKIN_SIDE * SKIN_SIDE) continue;
                  best = s; at = o;
                }
              }
              if (at < 0) skinAt[p] = 2;
              else {
                skinAt[p] = 1;
                skinPl[p4] = SN[at]; skinPl[p4 + 1] = SN[at + 1]; skinPl[p4 + 2] = SN[at + 2];
                skinPl[p4 + 3] = SN[at] * SP[at] + SN[at + 1] * SP[at + 1] + SN[at + 2] * SP[at + 2];
              }
            }
            if (skinAt[p] === 1) {
              const s = skinPl[p4] * x + skinPl[p4 + 1] * y + skinPl[p4 + 2] * z - skinPl[p4 + 3];
              if (s < over && s > -2 * SKIN_BEHIND) { over = s; gx = skinPl[p4]; gy = skinPl[p4 + 1]; gz = skinPl[p4 + 2]; }
            }
          } else {
            // (none of it stands out further than that near here, and what does elsewhere is far)
            over = Math.min(d - out, OUT_SEEN);
          }
        }
        slack[p] = over - MARGIN;
        if (over >= MARGIN + AHEAD) continue;
        const bone = col.lastBone;
        // (out along the skin where that is what stands highest, else along the collider)
        if (gx === 0 && gy === 0 && gz === 0) { col.gradient(d); gx = col.gx; gy = col.gy; gz = col.gz; }
        // the plane through where it would lie on the body from here (which it may not have come down to yet)
        const push = MARGIN - over;
        x += gx * push; y += gy * push; z += gz * push;
        plane[p4] = gx; plane[p4 + 1] = gy; plane[p4 + 2] = gz;
        plane[p4 + 3] = gx * x + gy * y + gz * z;
        planeBone[p] = bone;
        // how far the body goes by there in a substep: the bone has come from where it was a step ago
        const b3 = bone * 3, b9 = bone * 9;
        const dx = x - O[b3], dy = y - O[b3 + 1], dz = z - O[b3 + 2];
        const lx = R[b9] * dx + R[b9 + 3] * dy + R[b9 + 6] * dz;
        const ly = R[b9 + 1] * dx + R[b9 + 4] * dy + R[b9 + 7] * dz;
        const lz = R[b9 + 2] * dx + R[b9 + 5] * dy + R[b9 + 8] * dz;
        bodyGo[o] = (x - (Rp[b9] * lx + Rp[b9 + 1] * ly + Rp[b9 + 2] * lz + Op[b3])) / SUB;
        bodyGo[o + 1] = (y - (Rp[b9 + 3] * lx + Rp[b9 + 4] * ly + Rp[b9 + 5] * lz + Op[b3 + 1])) / SUB;
        bodyGo[o + 2] = (z - (Rp[b9 + 6] * lx + Rp[b9 + 7] * ly + Rp[b9 + 8] * lz + Op[b3 + 2])) / SUB;
        con[nCon++] = p;
      }
      this.nCon = nCon;
    }
    for (let k = 0, nCon = this.nCon; k < nCon; k++) {
      const p = con[k], o = p * 3, p4 = p * 4;
      let x = pos[o], y = pos[o + 1], z = pos[o + 2];
      const gx = plane[p4], gy = plane[p4 + 1], gz = plane[p4 + 2];
      const push = plane[p4 + 3] - (gx * x + gy * y + gz * z);
      if (push <= 0) continue;
      x += gx * push; y += gy * push; z += gz * push;
      // friction against the moving body
      let rx = x - prev[o] - bodyGo[o], ry = y - prev[o + 1] - bodyGo[o + 1], rz = z - prev[o + 2] - bodyGo[o + 2];
      const rn = rx * gx + ry * gy + rz * gz;
      rx -= gx * rn; ry -= gy * rn; rz -= gz * rn;
      const tl = Math.sqrt(rx * rx + ry * ry + rz * rz);
      if (tl > 1e-9) {
        const f = tl < 0.6 * push ? 1 : Math.min(1, (0.45 * push) / tl);
        x -= rx * f; y -= ry * f; z -= rz * f;
      }
      pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    }
  }

  // --------------------------------------------------------------- tearing
  private applyTears() {
    let best = -1, bs = 0;
    for (let k = 0; k < this.nCand; k++) if (this.candS[k] > bs) { bs = this.candS[k]; best = k; }
    if (best < 0) return;
    const a = this.candA[best], b = this.candB[best];
    if (!this.split(a, b)) this.split(b, a);
  }

  /** true when the cells around `a` can be divided into those touching `b` and the rest */
  private splittable(a: number, b: number): boolean {
    if (this.rowP[a] === 0 || this.invM[a] === 0) return false;
    const { vc, cc } = this;
    let plus = 0, minus = 0;
    for (let k = 0; k < 4; k++) {
      const c = vc[a * 4 + k];
      if (c < 0) continue;
      const c4 = c * 4;
      if (cc[c4] === b || cc[c4 + 1] === b || cc[c4 + 2] === b || cc[c4 + 3] === b) plus++;
      else minus++;
    }
    return plus > 0 && minus > 0;
  }

  /** separate the cells around `a` that contain `b` from those that do not */
  private split(a: number, b: number): boolean {
    if (this.rowP[a] === 0 || this.invM[a] === 0 || this.n >= this.cap) return false;
    const { vc, cc } = this;
    const plus: number[] = [], minus: number[] = [];
    for (let k = 0; k < 4; k++) {
      const c = vc[a * 4 + k];
      if (c < 0) continue;
      const c4 = c * 4;
      if (cc[c4] === b || cc[c4 + 1] === b || cc[c4 + 2] === b || cc[c4 + 3] === b) plus.push(c);
      else minus.push(c);
    }
    if (plus.length === 0 || minus.length === 0) return false;
    const a2 = this.n++;
    for (let k = 0; k < 3; k++) {
      this.pos[a2 * 3 + k] = this.pos[a * 3 + k];
      this.prev[a2 * 3 + k] = this.prev[a * 3 + k];
      this.vel[a2 * 3 + k] = this.vel[a * 3 + k];
      this.nrm[a2 * 3 + k] = this.nrm[a * 3 + k];
    }
    this.invM[a2] = this.invM[a];
    this.rowP[a2] = this.rowP[a];
    this.uv[a2 * 2] = this.uv[a * 2]; this.uv[a2 * 2 + 1] = this.uv[a * 2 + 1];
    this.ang[a2 * 2] = this.ang[a * 2]; this.ang[a2 * 2 + 1] = this.ang[a * 2 + 1];
    this.fade[a2] = this.fade[a];
    this.loose[a2] = this.loose[a];
    this.slack[a2] = 0;
    this.room[a2] = this.room[a];
    this.planeBone[a2] = -1;
    this.looked[a2] = 0;
    for (let k = 0; k < 3; k++) this.pos0[a2 * 3 + k] = this.pos0[a * 3 + k];
    this.nInc[a2] = 0;
    for (let k = 0; k < 4; k++) vc[a2 * 4 + k] = -1;
    for (const c of plus) {
      for (let k = 0; k < 4; k++) if (cc[c * 4 + k] === a) cc[c * 4 + k] = a2;
      this.removeInc(a, c);
      this.addInc(a2, c);
    }
    this.tear[a] = 1;
    this.tear[a2] = 1;
    this.weak[a] = 1;
    this.weak[a2] = 1;
    // the far ends of the new slit become crack tips
    for (const cp of plus) for (const cm of minus) {
      for (let i = 0; i < 4; i++) {
        const v = cc[cp * 4 + i];
        if (v === a2) continue;
        for (let j = 0; j < 4; j++) if (cc[cm * 4 + j] === v) { this.weak[v] = 1; this.tear[v] = Math.max(this.tear[v], 0.6); }
      }
    }
    this.ringCut[this.rowP[a]] = 1;
    this.joinDirty = this.linkDirty = true;
    this.indexDirty = true;
    this.topoDirty = true;
    this.homing = 0;
    this.evSplits++;
    this.evPanX = this.pos[a * 3];
    return true;
  }

  /** find pieces no longer connected to the waistband (or the hand) and let them fall away */
  private updateDetached(dt: number) {
    const { cc, alive, vc, nCells } = this;
    if (this.topoDirty) {
      this.topoDirty = false;
      const seenP = new Uint8Array(this.n);
      const seenC = new Uint8Array(nCells);
      const stack: number[] = [];
      for (let p = 0; p < SU; p++) { seenP[p] = 1; stack.push(p); }
      for (const g of this.grabIds) if (!seenP[g]) { seenP[g] = 1; stack.push(g); }
      while (stack.length) {
        const p = stack.pop()!;
        for (let k = 0; k < 4; k++) {
          const c = vc[p * 4 + k];
          if (c < 0 || seenC[c]) continue;
          seenC[c] = 1;
          for (let q = 0; q < 4; q++) {
            const v = cc[c * 4 + q];
            if (!seenP[v]) { seenP[v] = 1; stack.push(v); }
          }
        }
      }
      for (let c = 0; c < nCells; c++) {
        const det = alive[c] && !seenC[c] ? 1 : 0;
        if (!det) this.detachT[c] = 0;
        this.detached[c] = det;
      }
      // (and which particles are of a rag: they go on no faster than RAG_MOST)
      const loose = this.loose;
      loose.fill(0, 0, this.n);
      for (let c = 0; c < nCells; c++) if (this.detached[c]) for (let k = 0; k < 4; k++) loose[cc[c * 4 + k]] = 1;
    }
    let any = false;
    for (let c = 0; c < nCells; c++) {
      if (!this.detached[c]) continue;
      any = true;
      const t = (this.detachT[c] += dt);
      if (t > 3.4) {
        alive[c] = 0;
        this.detached[c] = 0;
        this.ringCut[(c / SU) | 0] = this.ringCut[((c / SU) | 0) + 1] = 1;
        this.joinDirty = this.linkDirty = true;
        for (let k = 0; k < 4; k++) this.removeInc(cc[c * 4 + k], c);
        this.indexDirty = true;
      } else if (t > 2.4) {
        const f = 1 - (t - 2.4);
        for (let k = 0; k < 4; k++) this.fade[cc[c * 4 + k]] = f;
      }
    }
    if (any) this.attrDirty = true;
  }

  updateNormals() {
    const { pos, nrm, cc, alive, nCells, n } = this;
    nrm.fill(0, 0, n * 3);
    for (let c = 0; c < nCells; c++) {
      if (!alive[c]) continue;
      const a = cc[c * 4] * 3, b = cc[c * 4 + 1] * 3, d = cc[c * 4 + 2] * 3, e = cc[c * 4 + 3] * 3;
      // diagonal cross product = area-weighted quad normal
      const ux = pos[e] - pos[a], uy = pos[e + 1] - pos[a + 1], uz = pos[e + 2] - pos[a + 2];
      const vx = pos[b] - pos[d], vy = pos[b + 1] - pos[d + 1], vz = pos[b + 2] - pos[d + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      nrm[a] += nx; nrm[a + 1] += ny; nrm[a + 2] += nz;
      nrm[b] += nx; nrm[b + 1] += ny; nrm[b + 2] += nz;
      nrm[d] += nx; nrm[d + 1] += ny; nrm[d + 2] += nz;
      nrm[e] += nx; nrm[e + 1] += ny; nrm[e + 2] += nz;
    }
    for (let p = 0; p < n; p++) {
      const o = p * 3;
      const l = Math.hypot(nrm[o], nrm[o + 1], nrm[o + 2]) || 1;
      nrm[o] /= l; nrm[o + 1] /= l; nrm[o + 2] /= l;
    }
    this.nrmFresh = true;
  }

  /** follow every column down from the waist to the last piece of it that still hangs there */
  updateSpan() {
    const { cc, alive, detached, pos, span } = this;
    for (let i = 0; i < SU; i++) {
      let p = i;
      for (let r = 0; r < SV - 1; r++) {
        const c = r * SU + i;
        if (!alive[c] || detached[c]) break;
        p = cc[c * 4 + 2];
      }
      const a = i * 4, b = (SU + i) * 4;
      span[a] = pos[i * 3]; span[a + 1] = pos[i * 3 + 1]; span[a + 2] = pos[i * 3 + 2];
      span[b] = pos[p * 3]; span[b + 1] = pos[p * 3 + 1]; span[b + 2] = pos[p * 3 + 2];
    }
  }

  /**
   * How far under each particle the cloth lies doubled back, for updatePleats.
   *
   * The pleats are drawn in under the simulated surface, and nothing keeps that surface from
   * lying over itself. Pulled sideways in a hand it is drawn across the cloth beside it and
   * doubles back: two layers a centimetre apart, the inner side of one to the inner side of
   * the other. Pleats half open stand 2 cm deep, and those of the layer behind were drawn out
   * through the one in front: a pale flap of lining on the outside of the skirt.
   *
   * Only looked for where a pleat stands deeper than it may against the body in any case (and
   * for the particles such a pleat is drawn under: those of the seven columns before it), no
   * further under than that pleat could reach, and only in cells of the grid that hold cloth
   * turned the other way at all: hanging, the skirt has none, and no two particles are compared.
   */
  private findLaps() {
    const { pos, nrm, cc, alive, nCells, n, nEdge, pD, even, rowP, ringCut, lap, lapRaw, lapWant, lapDeep, lapHead, lapNext, lapLo, lapHi, lapUsed } = this;
    lap.fill(Infinity, 0, n);
    lapWant.fill(0, 0, n);
    for (let c = 0; c < nCells; c++) {
      let d = 0;
      if (alive[c]) {
        for (let o = c * 4, e = o + 4; o < e; o++) {
          // (on a whole row the folds are pressed flat into crumpled cloth only later, in fitPleats; on a cut one they are already)
          const q = cc[o], h = ringCut[rowP[q]] ? pD[q] : pD[q] * even[q];
          if (h > d) d = h;
        }
      }
      lapDeep[c] = d > MARGIN - 0.003 ? d : 0;
    }
    let any = false;
    for (let r0 = 0; r0 < nCells; r0 += SU) {
      for (let i = 0; i < SU; i++) {
        const c = r0 + i;
        if (!alive[c]) continue;
        let d = 0;
        for (let k = 0, j = i; k <= PER; k++) { const e = lapDeep[r0 + j]; if (e > d) d = e; if (++j === SU) j = 0; }
        if (d === 0) continue;
        for (let b = c * 4, e = b + 4; b < e; b++) {
          const p = cc[b];
          if (lapWant[p] < d) lapWant[p] = d;
        }
        any = true;
      }
    }
    for (let i = 0; i < this.lapUsedN; i++) lapHead[lapUsed[i]] = -1;
    this.lapUsedN = 0;
    if (!any) return;
    // the grid: round the middle of the waist, and more of it below than above
    const inv = 1 / LAP_CELL, G = LAP_GRID, half = 0.5 * G * LAP_CELL;
    let x0 = 0, y0 = 0, z0 = 0;
    for (let p = 0; p < SU; p++) { x0 += pos[p * 3]; y0 += pos[p * 3 + 1]; z0 += pos[p * 3 + 2]; }
    x0 = x0 / SU - half; y0 = y0 / SU - 1.4 * half; z0 = z0 / SU - half;
    for (let p = 0; p < n; p++) {
      if (nEdge[p] === 0) continue;
      const o = p * 3;
      const ix = Math.floor((pos[o] - x0) * inv), iy = Math.floor((pos[o + 1] - y0) * inv), iz = Math.floor((pos[o + 2] - z0) * inv);
      if (ix < 0 || ix >= G || iy < 0 || iy >= G || iz < 0 || iz >= G) { lapWant[p] = 0; continue; }
      const key = (ix * G + iy) * G + iz, b = key * 3;
      if (lapHead[key] < 0) {
        lapUsed[this.lapUsedN++] = key;
        lapLo[b] = lapHi[b] = nrm[o]; lapLo[b + 1] = lapHi[b + 1] = nrm[o + 1]; lapLo[b + 2] = lapHi[b + 2] = nrm[o + 2];
      } else {
        for (let k = 0; k < 3; k++) {
          const v = nrm[o + k];
          if (v < lapLo[b + k]) lapLo[b + k] = v; else if (v > lapHi[b + k]) lapHi[b + k] = v;
        }
      }
      lapNext[p] = lapHead[key]; lapHead[key] = p;
    }
    // Every other particle looks, chequered (and all of those a tear has made), and what one
    // finds counts for those next to it along the edges of its cells as well: they are nearer to
    // one another than the search is wide.
    const wide2 = LAP_WIDE * LAP_WIDE, first = SU * SV;
    let found = false;
    lapRaw.fill(Infinity, 0, n);
    for (let p = 0; p < n; p++) {
      if (lapWant[p] === 0 || (p < first && ((p % SU + ((p / SU) | 0)) & 1))) continue;
      // (a layer further under than both may stand deep, each to half the way, is in the way of neither)
      const reach = Math.min(LAP_REACH, 2 * (lapWant[p] + PLY));
      const o = p * 3, x = pos[o], y = pos[o + 1], z = pos[o + 2], nx = nrm[o], ny = nrm[o + 1], nz = nrm[o + 2];
      const ex = x - nx * reach, ey = y - ny * reach, ez = z - nz * reach;
      const ax = Math.max(0, Math.floor((Math.min(x, ex) - LAP_WIDE - x0) * inv)), bx = Math.min(G - 1, Math.floor((Math.max(x, ex) + LAP_WIDE - x0) * inv));
      const ay = Math.max(0, Math.floor((Math.min(y, ey) - LAP_WIDE - y0) * inv)), by = Math.min(G - 1, Math.floor((Math.max(y, ey) + LAP_WIDE - y0) * inv));
      const az = Math.max(0, Math.floor((Math.min(z, ez) - LAP_WIDE - z0) * inv)), bz = Math.min(G - 1, Math.floor((Math.max(z, ez) + LAP_WIDE - z0) * inv));
      let least = reach;
      for (let ix = ax; ix <= bx; ix++) for (let iy = ay; iy <= by; iy++) for (let iz = az; iz <= bz; iz++) {
        const key = (ix * G + iy) * G + iz;
        if (lapHead[key] < 0) continue;
        // (nothing in that cell can be turned away from this particle: all of it its own layer)
        const b = key * 3;
        if (Math.min(nx * lapLo[b], nx * lapHi[b]) + Math.min(ny * lapLo[b + 1], ny * lapHi[b + 1]) + Math.min(nz * lapLo[b + 2], nz * lapHi[b + 2]) >= 0) continue;
        for (let q = lapHead[key]; q >= 0; q = lapNext[q]) {
          const b = q * 3, dx = pos[b] - x, dy = pos[b + 1] - y, dz = pos[b + 2] - z;
          const under = -(dx * nx + dy * ny + dz * nz);
          if (under <= 0 || under >= least) continue;
          if (dx * dx + dy * dy + dz * dz - under * under > wide2) continue;
          // (the inner side of the other layer faces this one)
          if (nrm[b] * nx + nrm[b + 1] * ny + nrm[b + 2] * nz < 0) least = under;
        }
      }
      if (least < reach) { lapRaw[p] = least; found = true; }
    }
    if (!found) return;
    lap.set(lapRaw.subarray(0, n));
    for (let c = 0; c < nCells; c++) {
      if (!alive[c]) continue;
      const o = c * 4, a = cc[o], b = cc[o + 1], d = cc[o + 2], e = cc[o + 3];
      const ab = Math.min(lapRaw[a], lapRaw[b]), de = Math.min(lapRaw[d], lapRaw[e]), ad = Math.min(lapRaw[a], lapRaw[d]), be = Math.min(lapRaw[b], lapRaw[e]);
      const la = Math.min(ab, ad), lb = Math.min(ab, be), ld = Math.min(de, ad), le = Math.min(de, be);
      if (la < lap[a]) lap[a] = la;
      if (lb < lap[b]) lap[b] = lb;
      if (ld < lap[d]) lap[d] = ld;
      if (le < lap[e]) lap[e] = le;
    }
  }

  /**
   * On a whole row both panels must agree on a single inner fold. Clipping each
   * corner independently can put the middle of the return deeper than its tip.
   * Fit the triangle O-I-O' to the available room at every sample along it.
   * A cut row keeps its local folds so nothing reaches across a tear.
   */
  private fitPleats() {
    const { pW, pA, pD, room, even, lap } = this;
    // The opening ratios have been converted to widths. Reuse their storage.
    const free = this.contact.pleatRoom(this.pos, this.openQ);
    for (let r = 0; r < SV; r++) {
      if (this.ringCut[r]) continue;
      const row = r * SU;
      for (let col = 0; col < SU; col += PER) {
        const i = row + col + UNDER, W = pW[i], a = pA[i];
        let D = pD[i], flat = even[i], space = free ? free[i] : 1;
        for (let m = 1; m < PER; m++) {
          // This corner is t of the way from its outer fold to I.
          const t = m <= UNDER ? m / UNDER : (PER - m) / (PER - UNDER);
          const along = m <= UNDER ? a * t : W + (a - W) * t;
          const u = row + (col + SU + Math.floor(along * PER / W)) % SU;
          const v = u + 1 === row + SU ? row : u + 1;
          flat = Math.min(flat, even[u], even[v]);
          if (free) space = Math.min(space, free[u], free[v]);
          // (and against cloth doubled back under it, as updatePleats has it for each corner)
          const under = Math.min(room[u], room[v], 0.5 * Math.min(lap[u], lap[v]) - PLY - (MARGIN - 0.003));
          D = Math.min(D, (MARGIN - 0.003 + Math.max(0, under)) / t);
        }
        if (space < 1 && D > 2 * PLY) D = 2 * PLY + (D - 2 * PLY) * space;
        pD[i] = D * flat;
      }
      // Where the next pleat runs back under this one, its slope in row
      // coordinates must be steeper. Leave a third of its depth for separation.
      for (let col = SU - PER; col >= 0; col -= PER) {
        const i = row + col + UNDER, j = row + (col + PER) % SU + UNDER;
        if (pA[j] >= 0) continue;
        // A crumple pressed flat at one fold must not flatten the whole ring.
        const slope = Math.max(2 * PLY, pD[j]) / (-pA[j] / pW[j]);
        pD[i] = Math.min(pD[i], (1 - pA[i] / pW[i]) * slope * (2 / 3));
      }
    }
  }

  /**
   * Draw the pleats into the simulated surface: for every corner of every cell where it lies
   * in its pleat, and which way the panel it belongs to faces.
   *
   * Seen from above, the cloth of a pleat runs from its outer fold O back under the pleat
   * before it to the inner fold I (the first UNDER columns), then forward to the next outer
   * fold O' (the rest). O and O' lie in the simulated surface, W apart; pressed closed, W is the
   * width w the pleat shows and I lies flat under O; laid out flat, W is all the cloth. In
   * between, O, I and O' are a triangle with two sides given by the cloth.
   *
   * A corner is found by going along its row from its own particle to where it lies in the
   * pleat and then in under the surface there, so the layers of a closed pleat lie exactly
   * under one another however the skirt curves.
   */
  updatePleats() {
    const { pos, nrm, cc, vc, alive, nCells, n, tan, openQ, nEdge, qCell, pW, pA, pD, depth, restH, wide, rowP, room: slack, joinL, even, lap } = this;
    if (this.joinDirty) {
      this.joinDirty = false;
      for (let c = 0; c < nCells; c++) {
        const l = c % SU === 0 ? c + SU - 1 : c - 1;
        joinL[c] = alive[c] && alive[l] ? (cc[l * 4 + 1] === cc[c * 4] ? 1 : 0) | (cc[l * 4 + 3] === cc[c * 4 + 2] ? 2 : 0) : 0;
      }
    }
    tan.fill(0, 0, n * 3);
    openQ.fill(0, 0, n);
    nEdge.fill(0, 0, n);
    even.fill(1, 0, n);
    for (let c = 0; c < nCells; c++) {
      if (!alive[c]) continue;
      const r = (c / SU) | 0;
      {
        const a = cc[c * 4], b = cc[c * 4 + 1], d = cc[c * 4 + 2], e = cc[c * 4 + 3], a3 = a * 3, b3 = b * 3, d3 = d * 3, e3 = e * 3;
        const f = Math.min(nrm[a3] * nrm[e3] + nrm[a3 + 1] * nrm[e3 + 1] + nrm[a3 + 2] * nrm[e3 + 2],
          nrm[b3] * nrm[d3] + nrm[b3 + 1] * nrm[d3 + 1] + nrm[b3 + 2] * nrm[d3 + 2]);
        if (f < even[a]) even[a] = f;
        if (f < even[b]) even[b] = f;
        if (f < even[d]) even[d] = f;
        if (f < even[e]) even[e] = f;
      }
      for (let k = 0; k < 2; k++) {
        const p = cc[c * 4 + k * 2], q = cc[c * 4 + k * 2 + 1], po = p * 3, qo = q * 3;
        const dx = pos[qo] - pos[po], dy = pos[qo + 1] - pos[po + 1], dz = pos[qo + 2] - pos[po + 2];
        // how wide the edge is for its row
        const o = Math.sqrt(dx * dx + dy * dy + dz * dz) / restH[r + k];
        tan[po] += dx; tan[po + 1] += dy; tan[po + 2] += dz;
        tan[qo] += dx; tan[qo + 1] += dy; tan[qo + 2] += dz;
        openQ[p] += o; openQ[q] += o;
        nEdge[p]++; nEdge[q]++;
      }
    }
    for (let p = 0; p < n; p++) if (nEdge[p] > 0) openQ[p] /= nEdge[p];
    // a pleat opens as a whole: even the opening out over its width
    for (let pass = 0; pass < 2; pass++) {
      for (let c = 0; c < nCells; c++) {
        if (alive[c]) qCell[c] = 0.25 * (openQ[cc[c * 4]] + openQ[cc[c * 4 + 1]] + openQ[cc[c * 4 + 2]] + openQ[cc[c * 4 + 3]]);
      }
      for (let p = 0; p < n; p++) {
        let sum = 0, cnt = 0;
        for (let k = 0; k < 4; k++) { const c = vc[p * 4 + k]; if (c >= 0 && alive[c]) { sum += qCell[c]; cnt++; } }
        if (cnt > 0) openQ[p] = sum / cnt;
      }
    }
    const S = this.cloth;
    for (let p = 0; p < n; p++) {
      if (nEdge[p] === 0) continue;
      const o3 = p * 3, w = wide[rowP[p]];
      const W = Math.min(S, Math.max(w, w * openQ[p]));
      const U = (S - w) / 2, F = (S + w) / 2;
      const a = (W * W + U * U - F * F) / (2 * W);
      // (stiff panels would stand a pleat on end the moment it opens a hair: cloth eases into it)
      const h = Math.sqrt(Math.max(0, U * U - a * a)) * Math.min(1, Math.sqrt((W - w) / (0.2 * (S - w))));
      // (where the cloth is crumpled the folds are pressed flat into it: drawn standing they would cut through one another)
      const ev = Math.min(1, Math.max(0, (even[p] - 0.55) / 0.35));
      even[p] = ev * ev * (3 - 2 * ev);
      pW[p] = W; pA[p] = a; pD[p] = h + 2 * PLY;
      if (this.ringCut[rowP[p]]) pD[p] *= even[p];
      depth[p] += (h - depth[p]) * 0.3;
      // the way the columns run on, square to the normal
      const nx = nrm[o3], ny = nrm[o3 + 1], nz = nrm[o3 + 2];
      let tx = tan[o3], ty = tan[o3 + 1], tz = tan[o3 + 2];
      const d = tx * nx + ty * ny + tz * nz;
      tx -= nx * d; ty -= ny * d; tz -= nz * d;
      const l = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
      tan[o3] = tx / l; tan[o3 + 1] = ty / l; tan[o3 + 2] = tz / l;
    }
    this.findLaps();
    this.fitPleats();
    const { rPos, rNrm, rTear, rFade, rFold, rOver, rOut, tear, fade } = this;
    for (let c = 0; c < nCells; c++) {
      if (!alive[c]) continue;
      const m0 = c % SU % PER, under = m0 < UNDER;
      for (let k = 0; k < 4; k++) {
        const p = cc[c * 4 + k], v = c * 4 + k, v3 = v * 3, m = m0 + (k & 1);
        if (!FOLDED) {
          // (plain cloth: the corner is its particle, and all of it lies on top, right side out)
          const o3 = p * 3;
          rPos[v3] = pos[o3]; rPos[v3 + 1] = pos[o3 + 1]; rPos[v3 + 2] = pos[o3 + 2];
          rNrm[v3] = rOut[v3] = nrm[o3]; rNrm[v3 + 1] = rOut[v3 + 1] = nrm[o3 + 1]; rNrm[v3 + 2] = rOut[v3 + 2] = nrm[o3 + 2];
          rFold[v * 4] = 1; rFold[v * 4 + 1] = 0; rFold[v * 4 + 2] = 1; rFold[v * 4 + 3] = 0;
          rOver[v * 2] = 0; rOver[v * 2 + 1] = 0;
          rTear[v] = tear[p];
          rFade[v] = fade[p];
          continue;
        }
        const cut = this.ringCut[rowP[p]];
        const fold = cut ? p : c - m0 + (k >> 1) * SU + UNDER;
        const W = pW[fold], a = pA[fold], D = pD[fold];
        // along the surface from the outer fold, and under it
        let along: number, sink: number;
        if (m <= UNDER) { const f = m / UNDER; along = a * f; sink = D * f; }
        else { const g = (m - UNDER) / (PER - UNDER); along = a + (W - a) * g; sink = D * (1 - g); }
        // the particle of this column lies m columns on from the outer fold: so many columns back from it
        const back = m - (along * PER) / W;
        let x: number, y: number, z: number, nx: number, ny: number, nz: number, tx: number, ty: number, tz: number, room: number, lapped: number;
        // how steeply the panel of the pleat before goes under: as this pleat stands, or (below) as steeply as any stretch of the row from here back to where the corner lies would have it
        let steep = D / (W - a);
        let whole = true;
        if (back <= 0) {
          // (a hair further on, where the pleat is laid out flat)
          const o3 = p * 3, e = (-back * W) / PER;
          nx = nrm[o3]; ny = nrm[o3 + 1]; nz = nrm[o3 + 2]; tx = tan[o3]; ty = tan[o3 + 1]; tz = tan[o3 + 2];
          x = pos[o3] + tx * e; y = pos[o3 + 1] + ty * e; z = pos[o3 + 2] + tz * e;
          room = slack[p];
          lapped = lap[p];
        } else {
          // walk back along the row, cell by cell, as far as the cloth is whole
          const steps = back | 0, bit = k < 2 ? 1 : 2, base = k & 2;
          let cur = c, right = (k & 1) === 1, q0 = p, q1 = -1, s = 0;
          if (!cut) {
            // On an unbroken ring particle ids still run in column order.
            const row = rowP[p] * SU;
            q1 = p - steps;
            if (q1 < row) q1 += SU;
            q0 = q1 === row ? row + SU - 1 : q1 - 1;
            s = steps + 1;
            // (the panel over this corner is that of the pleats from this one back to the one q0 is of)
            for (let f = fold, left = m - s; left < 0; left += PER) {
              f -= PER;
              if (f < row) f += SU;
              const st = (pD[f] * pW[f]) / (W * (pW[f] - pA[f]));
              if (st > steep) steep = st;
            }
          }
          while (s <= steps) {
            if (right) right = false;
            else { if (!(joinL[cur] & bit)) break; cur = cur % SU === 0 ? cur + SU - 1 : cur - 1; }
            q1 = q0; q0 = cc[cur * 4 + base]; s++;
            // (the panel over this corner is drawn from the particles between here and the corner's own)
            const st = (pD[q0] * pW[q0]) / (W * (pW[q0] - pA[q0]));
            if (st > steep) steep = st;
          }
          const a3 = q0 * 3;
          if (s > steps) {
            // between q1 and q0
            const b3 = q1 * 3, f = back - steps, g = 1 - f;
            x = pos[b3] * g + pos[a3] * f; y = pos[b3 + 1] * g + pos[a3 + 1] * f; z = pos[b3 + 2] * g + pos[a3 + 2] * f;
            nx = nrm[b3] * g + nrm[a3] * f; ny = nrm[b3 + 1] * g + nrm[a3 + 1] * f; nz = nrm[b3 + 2] * g + nrm[a3 + 2] * f;
            tx = tan[b3] * g + tan[a3] * f; ty = tan[b3 + 1] * g + tan[a3 + 1] * f; tz = tan[b3 + 2] * g + tan[a3 + 2] * f;
            room = Math.min(slack[q1], slack[q0]);
            lapped = Math.min(lap[q1], lap[q0]);
          } else {
            // torn off before that: straight on from the last of it, and nothing lies over it any more
            whole = false;
            const e = ((back - s) * W) / PER;
            nx = nrm[a3]; ny = nrm[a3 + 1]; nz = nrm[a3 + 2]; tx = tan[a3]; ty = tan[a3 + 1]; tz = tan[a3 + 2];
            x = pos[a3] - tx * e; y = pos[a3 + 1] - ty * e; z = pos[a3 + 2] - tz * e;
            room = slack[q0];
            lapped = lap[q0];
          }
        }
        // against the body the folds lie as flat as the room under the cloth makes them, and against cloth doubled back under them (findLaps): never flatter than against the body itself
        const most = MARGIN - 0.003 + Math.max(0, Math.min(room, 0.5 * lapped - PLY - (MARGIN - 0.003))), deep = Math.min(sink, most);
        rPos[v3] = x - nx * deep; rPos[v3 + 1] = y - ny * deep; rPos[v3 + 2] = z - nz * deep;
        // the right side of the panel: the one that faces out when the pleat is open
        const ct = under ? D : -D, cn = under ? a : W - a;
        let px = tx * ct + nx * cn, py = ty * ct + ny * cn, pz = tz * ct + nz * cn;
        const il = 1 / (Math.sqrt(px * px + py * py + pz * pz) || 1);
        rNrm[v3] = px * il; rNrm[v3 + 1] = py * il; rNrm[v3 + 2] = pz * il;
        rFold[v * 4] = whole ? along : 1; rFold[v * 4 + 1] = deep; rFold[v * 4 + 2] = cn < 0 ? -1 : 1; rFold[v * 4 + 3] = cut ? Math.min(D, most) : D;
        rOver[v * 2] = steep; rOver[v * 2 + 1] = most;
        rOut[v3] = nx; rOut[v3 + 1] = ny; rOut[v3 + 2] = nz;
        rTear[v] = tear[p];
        rFade[v] = fade[p];
      }
    }
  }

  rebuildIndex() {
    const { alive, index, nCells } = this;
    let k = 0;
    for (let c = 0; c < nCells; c++) {
      if (!alive[c]) continue;
      const v = c * 4;
      index[k++] = v; index[k++] = v + 2; index[k++] = v + 1;
      index[k++] = v + 1; index[k++] = v + 2; index[k++] = v + 3;
    }
    this.indexCount = k;
    this.indexDirty = false;
  }

  // ------------------------------------------------------------------ grab
  grab(point: number[]): boolean {
    this.grabIds = [];
    this.grabOff = [];
    this.grabBy = [];
    const R = 0.034;
    for (let p = SU; p < this.n; p++) {
      if (this.nInc[p] === 0 || this.invM[p] === 0) continue;
      const dx = this.pos[p * 3] - point[0], dy = this.pos[p * 3 + 1] - point[1], dz = this.pos[p * 3 + 2] - point[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < R) {
        this.grabIds.push(p);
        this.grabOff.push(dx, dy, dz);
        this.grabBy.push(0.12 + 0.5 * (1 - d / R));
      }
    }
    this.grabTarget = [point[0], point[1], point[2]];
    this.grabAt = [point[0], point[1], point[2]];
    this.kernHolds = this.kern !== null && this.kern.hold(this.grabIds, this.grabOff, this.grabBy);
    this.topoDirty = true;
    if (this.grabIds.length > 0) {
      this.wake();
      // (a hand is not held back)
      this.sewing = 0;
    }
    return this.grabIds.length > 0;
  }

  moveGrab(target: number[]) {
    this.grabTarget = [target[0], target[1], target[2]];
  }

  release() {
    this.grabIds = [];
    this.topoDirty = true;
  }

  get grabbing() {
    return this.grabIds.length > 0;
  }

  // ----------------------------------------------------------- undo / mend
  snapshot(): SkirtSnapshot {
    const n = this.n;
    return {
      n,
      pos: this.pos.slice(0, n * 3), vel: this.vel.slice(0, n * 3), invM: this.invM.slice(0, n),
      uv: this.uv.slice(0, n * 2), ang: this.ang.slice(0, n * 2), tear: this.tear.slice(0, n),
      weak: this.weak.slice(0, n), rowP: this.rowP.slice(0, n), vc: this.vc.slice(0, n * 4),
      nInc: this.nInc.slice(0, n), cc: this.cc.slice(), alive: this.alive.slice(),
    };
  }

  restore(s: SkirtSnapshot, keepPositions = false) {
    const oldN = this.n;
    this.n = s.n;
    if (!keepPositions) { this.pos.set(s.pos); this.vel.set(s.vel); }
    else {
      // only re-seat particles that did not exist or have fallen away
      for (let p = 0; p < s.n; p++) {
        if (p >= oldN || this.nInc[p] === 0 || this.fade[p] < 1 || this.pos[p * 3 + 1] < 0.3) {
          for (let k = 0; k < 3; k++) { this.pos[p * 3 + k] = s.pos[p * 3 + k]; this.vel[p * 3 + k] = 0; }
        }
      }
    }
    this.prev.set(this.pos);
    this.wake();
    this.invM.set(s.invM); this.uv.set(s.uv); this.ang.set(s.ang); this.tear.fill(0); this.tear.set(s.tear);
    this.weak.fill(0); this.weak.set(s.weak); this.rowP.set(s.rowP);
    this.vc.fill(-1); this.vc.set(s.vc); this.nInc.fill(0); this.nInc.set(s.nInc);
    this.cc.set(s.cc); this.alive.set(s.alive);
    this.fade.fill(1);
    this.ringCut.fill(0);
    for (let p = SU * SV; p < s.n; p++) this.ringCut[this.rowP[p]] = 1;
    for (let c = 0; c < this.nCells; c++) if (!this.alive[c]) this.ringCut[(c / SU) | 0] = this.ringCut[((c / SU) | 0) + 1] = 1;
    this.detachT.fill(0);
    this.detached.fill(0);
    this.loose.fill(0);
    this.slack.fill(0);
    this.homing = 0;
    this.sewing = 0;
    this.grabIds = [];
    this.contact.reset();
    this.topoDirty = true;
    this.joinDirty = this.linkDirty = true;
    this.indexDirty = true;
    this.attrDirty = true;
    this.updateNormals();
    this.updatePleats();
  }

  /** sew everything back together */
  mend() {
    // (asked for once more while it is still being drawn together, it goes on as it was)
    const sewing = this.damaged ? SEW_TIME : this.sewing;
    this.restore(this.snap0, true);
    this.homing = 2;
    this.sewing = sewing;
  }

  get damaged(): boolean {
    return this.n > SU * SV;
  }
}
