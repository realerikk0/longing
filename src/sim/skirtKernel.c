// The inner loops of the skirt (skirt.ts) for WebAssembly: a substep on for the particles, and
// one pass over what holds the cloth together. They do what Skirt.integrate() and Skirt.solve()
// do there, bond for bond in the same order (keep the two in step), only in single precision
// and with a particle a vector: its three coordinates are worked on at once.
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
static u8 *nInc, *link;

static f32 restV, openH, kF, shearC, bendV, kOpen, kPress;
static f32 gravity, airN, airT;

/** the most a thread was found strained in the pass (its length over what it should be), where that is more than a tenth */
static f32 strain;
/** the lowest any particle hangs */
static f32 lowY;

EXPORT(setup)
void setup(i32 su, i32 sv, f32 *pos_, f32 *prev_, f32 *vel_, f32 *nrm_, f32 *invM_, u8 *nInc_, i32 *cc_, u8 *link_, i32 *nextU_,
           i32 *nextL_, i32 *below2_, f32 *restH_, f32 *at_) {
  SU = su; SV = sv;
  pos = pos_; prev = prev_; vel = vel_; nrm = nrm_; invM = invM_; nInc = nInc_;
  cc = cc_; link = link_; nextU = nextU_; nextL = nextL_; below2 = below2_; restH = restH_;
  at = at_;
}

/** what the cloth is like (see the fields and constants of the same names in skirt.ts) */
EXPORT(tune)
void tune(f32 restV_, f32 openH_, f32 kF_, f32 shearC_, f32 bendV_, f32 kOpen_, f32 kPress_, f32 gravity_, f32 airN_, f32 airT_) {
  restV = restV_; openH = openH_; kF = kF_; shearC = shearC_; bendV = bendV_; kOpen = kOpen_; kPress = kPress_;
  gravity = gravity_; airN = airN_; airT = airT_;
}

EXPORT(low)
f32 low(void) { return lowY; }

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
 * back by the air. Where they come to is written into `at`; `pos` is left as it is.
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
 * A substep of the n particles there are, as long as h: on they go, and what holds the cloth
 * together is passed over once. Returns how far the most strained thread was strained (0: none
 * by more than a tenth).
 */
EXPORT(advance)
f32 advance(i32 n, f32 h, i32 went) {
  strain = 0;
  integrate(n, h, went);
  solve();
  // Back into three floats each. A vector stored there runs on into the first float of the
  // next particle, which the next store then sets right; the last one is stored by halves.
  const f32 *from = at + 4 * SU;
  f32 *to = pos + 3 * SU;
  for (i32 p = SU; p < n - 1; p++, from += 4, to += 3) wasm_v128_store(to, wasm_v128_load(from));
  const v4 last = wasm_v128_load(from);
  wasm_v128_store64_lane(to, last, 0);
  wasm_v128_store32_lane(to + 2, last, 2);
  return strain;
}
