// The inner loops of the skirt (skirt.ts) for WebAssembly: a substep on for the particles, and
// one pass over what holds the cloth together. They do what Skirt.integrate() and Skirt.solve()
// do there, and for cloth held in a hand Skirt.applyGrab() and Skirt.solveCells(), bond for bond
// in the same order (keep the two in step), only in single precision and with a particle a
// vector: its three coordinates are worked on at once.
//
//   npm run build:kernel     (scripts/kernel.mjs: this file into skirtKernelCode.ts)
//
// The arrays are the skirt's own: the script allots them in this module's memory and says where
// they are (setup). What is the kernel's alone is `at`: where the particles are within a
// substep, in four floats each (the fourth nought), so that a particle is one vector to load
// and one to store. Into three floats a vector takes two stores, which cost more than all the
// arithmetic on it. The particles are written into `at` as they are moved on, and from it back
// into `pos` when the pass is done.

#include <wasm_simd128.h>

typedef float f32;
typedef int i32;
typedef unsigned char u8;
typedef v128_t v4;

#define EXPORT(name) __attribute__((export_name(#name)))

static i32 SU, SV;
static f32 *pos, *prev, *vel, *nrm, *invM, *restH, *at;
static i32 *cc, *nextU, *nextL, *below2;
static u8 *nInc, *link, *loose;

static f32 restV, openH, kF, shearC, bendV, kOpen, kPress;
static f32 gravity, airN, airT, speedMost, ragMost;

// For cloth in a hand (see hand()). Of the skirt: the row a particle belongs to, whether a tear
// ends at it, the cells it is a corner of (four, -1 for none), and the list of threads about to
// give. What is held: which particles, where each was from the hand when it was taken (in fours,
// the fourth nought), and how much of the way there it is brought in a substep. And the kernel's
// own: the threads about to give row by row, MAX_CAND to a row and how many there are in each.
#define MAX_CAND 48
static u8 *rowP, *weak;
static i32 *vc, *candA, *candB, *heldIds, *listA, *listB, *listN;
static f32 *candS, *heldOff, *heldBy, *listS;
static i32 nHeld, tears, nCand;
static f32 handX, handY, handZ, strength;

/** the most a thread was found strained in the pass (its length over what it should be), where that is more than a tenth */
static f32 strain;
/** the lowest any particle hangs */
static f32 lowY;

EXPORT(setup)
void setup(i32 su, i32 sv, f32 *pos_, f32 *prev_, f32 *vel_, f32 *nrm_, f32 *invM_, u8 *nInc_, i32 *cc_, u8 *link_, i32 *nextU_,
           i32 *nextL_, i32 *below2_, f32 *restH_, f32 *at_, u8 *loose_) {
  SU = su; SV = sv;
  pos = pos_; prev = prev_; vel = vel_; nrm = nrm_; invM = invM_; nInc = nInc_;
  cc = cc_; link = link_; nextU = nextU_; nextL = nextL_; below2 = below2_; restH = restH_;
  at = at_; loose = loose_;
}

EXPORT(setupHand)
void setupHand(u8 *rowP_, u8 *weak_, i32 *vc_, i32 *candA_, i32 *candB_, f32 *candS_, i32 *heldIds_, f32 *heldOff_, f32 *heldBy_,
               i32 *listA_, i32 *listB_, f32 *listS_, i32 *listN_) {
  rowP = rowP_; weak = weak_; vc = vc_; candA = candA_; candB = candB_; candS = candS_;
  heldIds = heldIds_; heldOff = heldOff_; heldBy = heldBy_;
  listA = listA_; listB = listB_; listS = listS_; listN = listN_;
}

/** what the cloth is like (see the fields and constants of the same names in skirt.ts) */
EXPORT(tune)
void tune(f32 restV_, f32 openH_, f32 kF_, f32 shearC_, f32 bendV_, f32 kOpen_, f32 kPress_, f32 gravity_, f32 airN_, f32 airT_,
          f32 speedMost_, f32 ragMost_) {
  restV = restV_; openH = openH_; kF = kF_; shearC = shearC_; bendV = bendV_; kOpen = kOpen_; kPress = kPress_;
  gravity = gravity_; airN = airN_; airT = airT_; speedMost = speedMost_; ragMost = ragMost_;
}

/**
 * The hand, for the step that follows: how many particles it holds (of those set down in
 * heldIds; none, and the cloth is only worked cell after cell), where it is, and how hard the
 * cloth is to tear (Skirt.strength).
 */
EXPORT(grip)
void grip(i32 count, f32 x, f32 y, f32 z, f32 strength_) {
  nHeld = count; handX = x; handY = y; handZ = z; strength = strength_;
}

EXPORT(low)
f32 low(void) { return lowY; }

/** how many threads the last substep in a hand found about to give (they are in the skirt's list) */
EXPORT(found)
i32 found(void) { return nCand; }

static inline v4 get(const f32 *P, i32 p) { return wasm_v128_load(P + 4 * p); }
static inline void put(f32 *P, i32 p, v4 v) { wasm_v128_store(P + 4 * p, v); }
static inline f32 dot(v4 a, v4 b) {
  const v4 m = wasm_f32x4_mul(a, b);
  return wasm_f32x4_extract_lane(m, 0) + wasm_f32x4_extract_lane(m, 1) + wasm_f32x4_extract_lane(m, 2);
}
static inline v4 times(v4 a, f32 k) { return wasm_f32x4_mul(a, wasm_f32x4_splat(k)); }

/**
 * A substep on: the particles go on as they went (with `went`, as the substep before left
 * them: from where they were to where they are; else as their speeds say), fall, and are held
 * back by the air; none faster than speedMost, and none of a rag (`loose`) than ragMost (why:
 * SPEED_MOST and RAG_MOST in skirt.ts). Where they come to is written into `at`; `pos` is left
 * as it is.
 */
static void integrate(i32 n, f32 h, i32 went) {
  f32 *const P = at;
  const v4 xyz = wasm_i32x4_make(-1, -1, -1, 0);
  // (the first row is the seam, which is held; no other particle is)
  for (i32 p = 0; p < SU; p++) put(P, p, wasm_v128_and(wasm_v128_load(pos + 3 * p), xyz));
  const f32 fN = airN * h < 1 ? airN * h : 1, fT = 1 - airT * h;
  const v4 fall = wasm_f32x4_make(0, -gravity * h, 0, 0), ih = wasm_f32x4_splat(1 / h), vh = wasm_f32x4_splat(h), vT = wasm_f32x4_splat(fT);
  f32 lowest = 1;
  for (i32 p = SU; p < n; p++) {
    // (a vector loaded from three floats takes the first of the next particle along: that is dropped)
    const v4 x = wasm_v128_and(wasm_v128_load(pos + 3 * p), xyz);
    if (!nInc[p]) { put(P, p, x); continue; }
    v4 v = went ? wasm_f32x4_mul(wasm_f32x4_sub(x, wasm_v128_load(prev + 3 * p)), ih) : wasm_v128_load(vel + 3 * p);
    v = wasm_f32x4_add(v, fall);
    const v4 nr = wasm_v128_load(nrm + 3 * p);
    v = wasm_f32x4_mul(wasm_f32x4_sub(v, times(nr, dot(v, nr) * fN)), vT);
    const f32 vv = dot(v, v), most = loose[p] ? ragMost : speedMost;
    if (vv > most * most) v = times(v, most / __builtin_sqrtf(vv));
    const v4 x1 = wasm_v128_and(wasm_f32x4_add(x, wasm_f32x4_mul(v, vh)), xyz);
    put(P, p, x1);
    const f32 y = wasm_f32x4_extract_lane(x1, 1);
    if (y < lowest) lowest = y;
  }
  lowY = lowest;
  // where they were
  const f32 *from = pos + 3 * SU;
  f32 *to = prev + 3 * SU;
  const i32 m = (n - SU) * 3;
  i32 k = 0;
  for (; k + 4 <= m; k += 4) wasm_v128_store(to + k, wasm_v128_load(from + k));
  for (; k < m; k++) to[k] = from[k];
}

/** a thread that does not give: its ends are put back as far apart as it is long, each by its weight; and how far it was strained is kept */
static __attribute__((noinline)) void edge(i32 a, i32 b, f32 rest) {
  f32 *const P = at;
  const f32 wa = invM[a], wb = invM[b], w = wa + wb;
  if (w == 0) return;
  const v4 A = get(P, a), B = get(P, b), d = wasm_f32x4_sub(A, B);
  const f32 len = __builtin_sqrtf(dot(d, d));
  if (len < 1e-9f) return;
  const f32 ratio = len / rest;
  if (ratio > 1.1f && ratio > strain) strain = ratio;
  const f32 corr = (len - rest) / (len * w);
  put(P, a, wasm_f32x4_sub(A, times(d, corr * wa)));
  put(P, b, wasm_f32x4_add(B, times(d, corr * wb)));
}

/** a stitch of the weave around the skirt: as wide as its pleat stands open, pulled toward the width it was pressed to */
static inline void weft(f32 *P, i32 a, i32 b, f32 rest) {
  const v4 A = get(P, a), B = get(P, b), d = wasm_f32x4_sub(A, B);
  const f32 len = __builtin_sqrtf(dot(d, d));
  // (laid out flat it is plain cloth)
  if (len > openH) { edge(a, b, openH); return; }
  if (len > 1e-9f) {
    const v4 c = times(d, (1 - rest / len) * (len > rest ? kOpen : kPress));
    put(P, a, wasm_f32x4_sub(A, c));
    put(P, b, wasm_f32x4_add(B, c));
  }
}

/** bending around the skirt: q is pulled toward the line through p and t, and they the other way */
static inline void flat(f32 *P, i32 p, i32 q, i32 t) {
  const v4 A = get(P, p), Q = get(P, q), T = get(P, t);
  const v4 h = times(wasm_f32x4_sub(wasm_f32x4_sub(wasm_f32x4_add(Q, Q), A), T), kF);
  const v4 h2 = wasm_f32x4_add(h, h);
  put(P, p, wasm_f32x4_add(A, h2));
  put(P, t, wasm_f32x4_add(T, h2));
  put(P, q, wasm_f32x4_sub(Q, wasm_f32x4_add(h2, h2)));
}

/**
 * One pass over what holds the cloth together, row by row from the waist down, and in a row
 * one kind of bond after another (see Skirt.solve()). Only the seam is held, the first row of
 * particles: every other particle weighs the same.
 */
static void solve(void) {
  f32 *const P = at;
  const i32 *const C = cc;
  const u8 *const K = link;
  const i32 lastRow = SV - 2;
  const f32 hot2 = 1.21f * restV * restV, rest2 = 2 * restV;
  for (i32 r = 0; r <= lastRow; r++) {
    const i32 base = r * SU, end = base + SU;
    const i32 top = r > 0, hem = r == lastRow;
    const f32 restT = restH[r], restB = restH[r + 1];
    // ---- the weave around the skirt
    for (i32 par = 0; par < 2; par++) {
      for (i32 c = base + par; c < end; c += 2) {
        const u8 f = K[c];
        if (!f) continue;
        const i32 *q = C + 4 * c;
        if (top) weft(P, q[0], q[1], restT);
        // (its lower edge is nobody else's: the hem, or a tear)
        if (!(f & 1)) weft(P, q[2], q[3], restB);
      }
    }
    // ---- the threads down the skirt, which do not give
    {
      const f32 k0 = top ? 0.5f : 1;
      for (i32 c = base; c < end; c++) {
        const u8 f = K[c];
        if (!f) continue;
        const i32 *q = C + 4 * c;
        const i32 a = q[0], d = q[2];
        const v4 A = get(P, a), D = get(P, d), ad = wasm_f32x4_sub(A, D);
        const f32 L2 = dot(ad, ad);
        // (strained: that is counted)
        if (L2 > hot2) edge(a, d, restV);
        else if (L2 > 1e-18f) {
          const v4 m = times(ad, (1 - restV / __builtin_sqrtf(L2)) * k0);
          if (top) put(P, a, wasm_f32x4_sub(A, m));
          put(P, d, wasm_f32x4_add(D, m));
        }
        if (!(f & 2)) edge(q[1], q[3], restV);
      }
    }
    // ---- shear: the two diagonals of a cell stay as long as each other, whatever its width
    {
      const f32 iw = 1 / ((top ? 4 : 2) + shearC);
      for (i32 par = 0; par < 2; par++) {
        for (i32 c = base + par; c < end; c += 2) {
          if (!K[c]) continue;
          const i32 *q = C + 4 * c;
          const i32 a = q[0], b = q[1], d = q[2], e = q[3];
          const v4 A = get(P, a), B = get(P, b), D = get(P, d), E = get(P, e);
          const v4 u = wasm_f32x4_sub(E, A), v = wasm_f32x4_sub(D, B);
          const f32 lu = __builtin_sqrtf(dot(u, u)), lv = __builtin_sqrtf(dot(v, v));
          if (lu < 1e-9f || lv < 1e-9f) continue;
          const f32 k = (lu - lv) * iw;
          const v4 mu = times(u, k / lu), mv = times(v, k / lv);
          if (top) {
            put(P, a, wasm_f32x4_add(A, mu));
            put(P, b, wasm_f32x4_sub(B, mv));
          }
          put(P, e, wasm_f32x4_sub(E, mu));
          put(P, d, wasm_f32x4_add(D, mv));
        }
      }
    }
    // ---- bending around the skirt, across cells that are still joined
    if (top || hem) {
      for (i32 m = 0; m < 3; m++) {
        for (i32 c = base + m; c < end; c += 3) {
          if (!(K[c] & 2)) continue;
          const i32 *q = C + 4 * c;
          if (top) flat(P, q[0], q[1], nextU[c]);
          if (hem) flat(P, q[2], q[3], nextL[c]);
        }
      }
    }
    // ---- bending down the skirt: a particle and the one two rows under it
    {
      const f32 iw = 1 / ((top ? 2 : 1) + bendV);
      for (i32 c = base; c < end; c++) {
        if (!(K[c] & 1)) continue;
        const i32 a = C[4 * c], t = below2[c];
        const v4 A = get(P, a), T = get(P, t), d = wasm_f32x4_sub(A, T);
        const f32 len = __builtin_sqrtf(dot(d, d));
        if (len < 1e-9f) continue;
        const v4 m = times(d, (1 - rest2 / len) * iw);
        if (top) put(P, a, wasm_f32x4_sub(A, m));
        put(P, t, wasm_f32x4_add(T, m));
      }
    }
  }
}

/**
 * Where the particles have come to, back from `at` into `pos`: into three floats each. A vector
 * stored there runs on into the first float of the next particle, which the next store then
 * sets right; the last one is stored by halves.
 */
static void back(i32 n) {
  const f32 *from = at + 4 * SU;
  f32 *to = pos + 3 * SU;
  for (i32 p = SU; p < n - 1; p++, from += 4, to += 3) wasm_v128_store(to, wasm_v128_load(from));
  const v4 last = wasm_v128_load(from);
  wasm_v128_store64_lane(to, last, 0);
  wasm_v128_store32_lane(to + 2, last, 2);
}

/**
 * A substep of the n particles there are, as long as h: on they go, and what holds the cloth
 * together is passed over once. Returns how far the most strained thread was strained (0: none
 * by more than a tenth).
 */
EXPORT(advance)
f32 advance(i32 n, f32 h, i32 went) {
  strain = 0;
  integrate(n, h, went);
  solve();
  back(n);
  return strain;
}

// ------------------------------------------------------------------------------ in a hand

/** whether the cells round particle a fall into those that b is a corner of and those it is not (Skirt.splittable()) */
static i32 splittable(i32 a, i32 b) {
  if (rowP[a] == 0 || invM[a] == 0) return 0;
  i32 plus = 0, minus = 0;
  for (i32 k = 0; k < 4; k++) {
    const i32 c = vc[4 * a + k];
    if (c < 0) continue;
    const i32 *q = cc + 4 * c;
    if (q[0] == b || q[1] == b || q[2] == b || q[3] == b) plus++;
    else minus++;
  }
  return plus > 0 && minus > 0;
}

/**
 * A thread of a cell in row r that is strained (its length over what it should be), where that
 * is by more than a tenth: how far is kept, and where threads may give (`tears`), whether this
 * one is about to: what Skirt.edge() does about it. Those about to give are listed row by row
 * (see gather()).
 */
static __attribute__((noinline)) void strained(i32 a, i32 b, f32 ratio, i32 hem, i32 r) {
  if (!(ratio > 1.1f)) return;
  if (ratio > strain) strain = ratio;
  if (!tears || !(ratio > 1.3f)) return;
  const i32 k = listN[r];
  if (k >= MAX_CAND) return;
  // a tear grows from a free edge or an existing crack tip far more easily than it starts
  const i32 sa = splittable(a, b), sb = splittable(b, a);
  if (!(sa || sb)) return;
  const i32 fa = sa && (weak[a] == 1 || nInc[a] < 4), fb = sb && (weak[b] == 1 || nInc[b] < 4);
  f32 thr = fa || fb ? 1.36f : 2.5f;
  if (hem) thr *= 1.3f;
  // (the waist seam is reinforced)
  if (rowP[a] <= 1 || rowP[b] <= 1) thr *= 2.0f;
  thr = 1 + (thr - 1) * strength;
  if (!(ratio > thr)) return;
  const i32 o = r * MAX_CAND + k;
  if (fa || (!fb && sa)) { listA[o] = a; listB[o] = b; }
  else { listA[o] = b; listB[o] = a; }
  listS[o] = ratio / thr;
  listN[r] = k + 1;
}

/**
 * The skirt's list of the threads about to give: the first MAX_CAND of them as the cells come
 * one after another, which is row after row. (The script lists them as it finds them and stops
 * at as many; here the rows are worked several at once, so each keeps its own until all are done.)
 */
static void gather(void) {
  i32 n = 0;
  for (i32 r = 0; r < SV - 1 && n < MAX_CAND; r++) {
    const i32 m = listN[r], o = r * MAX_CAND;
    for (i32 k = 0; k < m && n < MAX_CAND; k++, n++) { candA[n] = listA[o + k]; candB[n] = listB[o + k]; candS[n] = listS[o + k]; }
  }
  nCand = n;
}

/** the particles the hand holds are brought toward where they were from it when it took them (Skirt.applyGrab()) */
static void hand(void) {
  f32 *const P = at;
  const v4 to = wasm_f32x4_make(handX, handY, handZ, 0);
  for (i32 k = 0; k < nHeld; k++) {
    const i32 p = heldIds[k];
    const v4 x = get(P, p);
    put(P, p, wasm_f32x4_add(x, times(wasm_f32x4_sub(wasm_f32x4_add(to, wasm_v128_load(heldOff + 4 * k)), x), heldBy[k])));
  }
}

#define INLINE static inline __attribute__((always_inline))

/** a stitch of the weave around the skirt, between two particles neither of which is held (see weft(); laid out flat it may give) */
INLINE void weave(v4 *A, v4 *B, i32 a, i32 b, f32 rest, i32 hem, i32 r) {
  const v4 d = wasm_f32x4_sub(*A, *B);
  const f32 len = __builtin_sqrtf(dot(d, d));
  f32 k;
  if (len > openH) {
    const f32 ratio = len / openH;
    if (ratio > 1.1f) strained(a, b, ratio, hem, r);
    k = (1 - openH / len) * 0.5f;
  } else if (len > 1e-9f) k = (1 - rest / len) * (len > rest ? kOpen : kPress);
  else return;
  const v4 c = times(d, k);
  *A = wasm_f32x4_sub(*A, c);
  *B = wasm_f32x4_add(*B, c);
}

/** a thread down the skirt, which does not give: from a particle of the cell's upper edge (held, where that is the seam: !top) to the one under it */
INLINE void down(v4 *A, v4 *D, i32 a, i32 d, i32 top, f32 hot2, i32 r) {
  const v4 ad = wasm_f32x4_sub(*A, *D);
  const f32 L2 = dot(ad, ad);
  if (!(L2 > 1e-18f)) return;
  const f32 len = __builtin_sqrtf(L2);
  if (L2 > hot2) strained(a, d, len / restV, 0, r);
  const v4 m = times(ad, (1 - restV / len) * (top ? 0.5f : 1));
  if (top) *A = wasm_f32x4_sub(*A, m);
  *D = wasm_f32x4_add(*D, m);
}

/** bending around the skirt (see flat()) */
INLINE void bow(v4 *A, v4 *Q, v4 *T) {
  const v4 h = times(wasm_f32x4_sub(wasm_f32x4_sub(wasm_f32x4_add(*Q, *Q), *A), *T), kF);
  const v4 h2 = wasm_f32x4_add(h, h);
  *A = wasm_f32x4_add(*A, h2);
  *T = wasm_f32x4_add(*T, h2);
  *Q = wasm_f32x4_sub(*Q, wasm_f32x4_add(h2, h2));
}

/**
 * All the bonds of cell c, which is in row r, in the order of Skirt.solveCells(): the weave
 * along its upper edge, the thread down its near side, the weave along its lower edge and the
 * thread down its far side where those are nobody else's, its squareness, and its stiffness
 * around the skirt and down it. `top`: its upper edge is not the seam; `hem`: its lower edge is
 * the hem. Its corners are taken up once and set down once: no bond of it has two ends in one
 * particle.
 */
INLINE void cell(f32 *const P, const i32 c, const i32 r, const i32 top, const i32 hem, const f32 hot2, const f32 rest2, const f32 iwS, const f32 iwB) {
  const u8 f = link[c];
  if (!f) return;
  const i32 *const q = cc + 4 * c;
  const i32 a = q[0], b = q[1], d = q[2], e = q[3];
  v4 A = get(P, a), B = get(P, b), D = get(P, d), E = get(P, e);
  if (top) weave(&A, &B, a, b, restH[r], 0, r);
  down(&A, &D, a, d, top, hot2, r);
  if (!(f & 1)) weave(&D, &E, d, e, restH[r + 1], hem, r);
  if (!(f & 2)) down(&B, &E, b, e, top, hot2, r);
  {
    const v4 u = wasm_f32x4_sub(E, A), v = wasm_f32x4_sub(D, B);
    const f32 lu = __builtin_sqrtf(dot(u, u)), lv = __builtin_sqrtf(dot(v, v));
    if (!(lu < 1e-9f || lv < 1e-9f)) {
      const f32 k = (lu - lv) * iwS;
      const v4 mu = times(u, k / lu), mv = times(v, k / lv);
      if (top) { A = wasm_f32x4_add(A, mu); B = wasm_f32x4_sub(B, mv); }
      E = wasm_f32x4_sub(E, mu);
      D = wasm_f32x4_add(D, mv);
    }
  }
  if (f & 2) {
    if (top) { const i32 t = nextU[c]; v4 T = get(P, t); bow(&A, &B, &T); put(P, t, T); }
    if (hem) { const i32 t = nextL[c]; v4 T = get(P, t); bow(&D, &E, &T); put(P, t, T); }
  }
  if (f & 1) {
    const i32 t = below2[c];
    const v4 T = get(P, t), at2 = wasm_f32x4_sub(A, T);
    const f32 len = __builtin_sqrtf(dot(at2, at2));
    if (!(len < 1e-9f)) {
      const v4 m = times(at2, (1 - rest2 / len) * iwB);
      if (top) A = wasm_f32x4_sub(A, m);
      put(P, t, wasm_f32x4_add(T, m));
    }
  }
  if (top) { put(P, a, A); put(P, b, B); }
  put(P, d, D);
  put(P, e, E);
}

/**
 * One pass over what holds the cloth together, cell after cell (Skirt.solveCells()): row after
 * row from the waist down, and in a row once round the skirt, beginning one cell further round
 * than the row above began. What is pulled at one place has then gone round its whole row and
 * down to the hem within the pass, and how soon a thread gives in a hand is set by that.
 *
 * Taken so, a cell waits for the cell before it, and every row for the whole row above it: as
 * long a wait as the pass. But a cell has particles in common with few others: in the row above
 * with the cells from as far round its row as itself to three further, and in the row above
 * that with those from two further to four. So a row need only keep LAG cells behind the row
 * above it. Then no two cells that have a particle in common are taken in any other order than
 * one after another, and the cells taken together (one of every row, each LAG further back
 * than the one above) have none in common: the processor works several of them at once, and
 * the pass comes out to the last bit as if taken cell after cell. (Each row beginning further
 * round than the last is what lets a row begin before the row above has come all the way round.)
 *
 * There are three rows of particles at the least, and many more columns than LAG.
 */
#define LAG 4
static void cells(void) {
  f32 *const P = at;
  const i32 lastRow = SV - 2, steps = SU + LAG * lastRow;
  const f32 hot2 = 1.21f * restV * restV, rest2 = 2 * restV;
  const f32 iwS0 = 1 / (2 + shearC), iwS = 1 / (4 + shearC), iwB0 = 1 / (1 + bendV), iwB = 1 / (2 + bendV);
  for (i32 t = 0; t < steps; t++) {
    // the first row hangs from the seam
    if (t < SU) cell(P, t, 0, 0, 0, hot2, rest2, iwS0, iwB0);
    i32 lo = t - SU + LAG, hi = t / LAG;
    lo = lo > LAG ? lo / LAG : 1;
    if (hi > lastRow - 1) hi = lastRow - 1;
    for (i32 r = lo; r <= hi; r++) {
      // (as far round its row as it is: r for where the row began and t - LAG * r for how far it has come)
      i32 i = t - (LAG - 1) * r;
      if (i >= SU) i -= SU;
      cell(P, r * SU + i, r, 1, 0, hot2, rest2, iwS, iwB);
    }
    // the last row ends in the hem
    if (t >= LAG * lastRow) {
      i32 i = t - (LAG - 1) * lastRow;
      if (i >= SU) i -= SU;
      cell(P, lastRow * SU + i, lastRow, 1, 1, hot2, rest2, iwS, iwB);
    }
  }
}

/**
 * A substep of cloth in a hand (see grip()): on go the n particles, those that are held are
 * brought toward the hand, and what holds the cloth together is passed over once, cell after
 * cell. `tears`: threads may give in this substep, and those about to are listed (found() says
 * how many). Returns how far the most strained thread was strained (0: none by more than a tenth).
 */
EXPORT(advanceHeld)
f32 advanceHeld(i32 n, f32 h, i32 went, i32 tears_) {
  strain = 0;
  tears = tears_;
  nCand = 0;
  integrate(n, h, went);
  hand();
  if (tears) for (i32 r = 0; r < SV - 1; r++) listN[r] = 0;
  cells();
  if (tears) gather();
  back(n);
  return strain;
}
