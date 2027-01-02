// The hairstyles: how the hair runs is a matter of style, so it is drawn, not worked out.
//
// A hairstyle is a few sheets of hair on each side of the parting. Each sheet is drawn as curves
// of its outermost hair, from the parting to the ends, for places along the parting from the front
// backward; `rows` of bundles fill it (body/hairStrands.ts lays them), and wisps, each drawn by
// itself, break its edges. The two sides of a head need not be done alike.

import { pickCharacter } from './characters';
import { HEAD } from './headShape';

const S = HEAD.s;
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * A sheet as it is drawn: curves of the outermost hair of the +X side, from the parting to the
 * ends (millimetres in the frame of the head: headShape.ts); `to`: where the scalp ends under each
 * of them, the hindmost roots of its hair.
 *
 * The curves of the long hair all have twenty points, and a point is at about the same place on
 * every one of them: 0 to 3 from the parting over the round of the head, 10 by the ear, 12 at the
 * height of the chin, 14 on the ridge of the shoulder, 19 at the ends. Much of what is done to a
 * lock on its way goes by those.
 */
export interface Style {
  /** bangs are short, and stand off the forehead; of the long hair one sheet falls before the shoulder, another behind it */
  kind: 'bangs' | 'front' | 'back';
  runs: number[][][]; to: number[][];
  /**
   * What is done with a lock depends on where in its sheet it lies too: next to the neck or over
   * the shoulder, beside the ear or in the middle of the back. Those places are known by the
   * curves of the sheets this was first made for: before the shoulder three of them (0 the edge
   * beside the neck, 2 the outermost, over the shoulder), behind it four (0 beside the ear, 3 the
   * middle of the back). A sheet of other curves says here where each of its own lies among those.
   */
  as?: number[];
  /** where its two sides do not hang alike: moves a point of it (the world, metres; `u` counted in curves, `j` in their points) */
  lean?: (p: number[], side: number, u: number, j: number) => void;
  /**
   * Before the shoulder: below the jaw the innermost hair lies further in than the outermost, beside
   * the neck (hairStrands.ts: BESIDE_NECK). By how much of that under each of the curves: what hangs
   * before the throat has nothing further in to lie on.
   */
  beside?: number[];
  /**
   * From the ridge of the shoulder on (point 14) a sheet hangs, and does not follow the figure into
   * its hollows: it is no thicker than this there, millimetres, by the points from that one on.
   * (What falls behind the shoulder has such a limit of its own; before it, where the sheet lies on
   * the chest all the way, there is none unless one is given.)
   */
  deep?: number[];
}

/** a row of bundles through a sheet */
export interface Row {
  /** how many bundles, over which part of the parting (counted in curves), and from where to where on the way from the parting to the hairline their hair grows (from below nought: a little across the parting) */
  count: number; u: number[]; v: number[];
  /** half the breadth of a bundle, metres, how many locks it has and how many hairs those, and how thick these are drawn */
  wide: number; locks: number; hairs: number; thick: number;
  /** how much a lock keeps to its bundle (0..1): what lies under the rest is spread out, and closes the gaps */
  keep: number;
  /** at which points of the curves they end, one here, one there (else as long as the rest) */
  ends?: number[];
  /** where along the parting they have gone over to on the way down, one here, one there, in curves (else about where they grow) */
  over?: number[];
  /** these have come loose, and stand off the rest by up to so much for a while, metres */
  off?: number;
  /** so thin that they are seen through; light goes through them too, but for those that `cast` a shadow */
  thin?: boolean; cast?: boolean;
  /** how much light comes through them from behind (0: they are dense, and hide what lies behind; 1: only skin lies behind) */
  clear?: number;
  /** they hang straight and close together, never before the edge of the mass: they shut what one would look through to */
  fills?: boolean;
  /** of the bangs: how many of them go on into what hangs before the shoulder (0..1), on her right and on her left; the others end in the wing */
  sweeps?: number[];
  /** of the bangs: these end at their lower edge. Over the temple they keep a little higher than the curves and run back sooner; and so many of them (0..1) let go of the rest beside the end of the brow, and hang out of it */
  brow?: number;
}

/** wisps: each falls somewhere between two curves (of the +X side, millimetres in the frame of the head) and strays from there by up to about `astray` millimetres, cut off at its own length, `cut` of the curve at least; `count` of them on each side, of so many hairs */
export interface Wisps {
  a: number[][]; b: number[][]; count: number; hairs: number[]; cut: number; astray: number;
  /** how far the long ones swing in waves, how far they bend forward or back, each its own way, and how far their ends turn outward, millimetres */
  wave?: number; sway?: number; flick?: number;
  /** their ends curl, one inward, the next outward, by up to so much, millimetres */
  curl?: number;
  /** small locks as dense and dark as the mass, and not a veil; whether they come down on the figure and lie there; and how much further out they do so on her right, and less on her left, millimetres */
  dark?: boolean; lies?: boolean; aside?: number;
  /** how close together the hairs of a strand lie, against the others (below 1: they stick together to one dark strand); and how far they part again toward their ends, against the breadth of its middle (else they run together to a point) */
  tight?: number; open?: number;
  /** how much light comes through them from the skin behind (0..1): little where there is none behind them */
  through?: number;
  /** they lie side by side, evenly from the one curve to the other, and not where it falls to them */
  even?: boolean;
  /** they come out of the mass and run along before it at first: there they get as little light as the locks beside them, or they would be drawn on those as pale lines */
  within?: boolean;
  /** on one side only: 1 her left, -1 her right */
  only?: number;
}

/** a sheet and the rows of bundles that fill it; of bangs: the curves along which some of them turn down (as SWEEP says) */
export interface Filled { style: Style; rows: Row[]; sweep?: Style }

export interface Hairdo {
  /** the long hair, and the bangs: the sheets of her left side, and those of her right (each drawn as of the +X side) */
  long: Filled[][]; bangs: Filled[][];
  wisps: Wisps[];
  /** how tousled it is: how many more single hairs leave the mass than of combed hair, and how many times as far they lift off it */
  wild?: { more: number; lift: number };
}

// ---- parted in the middle, with curtain bangs, and long before both shoulders --------

/** the curtain bangs: from the front of the parting up and aside, along the hairline, and forward only by the temple, down over the side of the forehead, over the outer end of the brow and the temple; from there they swing back and outward over the top of the ear, and end as a wing that stands off the rest. The first curve is that of the thin veil at their inner edge, the second the edge of the thick hair: it lies close to the temple and comes down behind the end of the brow (64 mm before the ear), so that from the side the eye and the brow are free. What hangs between the two is fine, and lies one lock before the other as seen from the front: from there it looks dense, from the side one looks between them. Right behind the hairline they rise as high over the skull as on the crown: seen from the side the head is round in front too. In the wing the last three curves lie one above the other as a sheet that faces forward and outward; were the middle one further forward, one would look at its underside */
const BANGS: Style = {
  kind: 'bangs',
  // (the curtain before the temple hangs some 4 mm nearer to the face on her left than on her right)
  lean: (p, _side, u, j) => { p[0] -= 0.0036 * S * ss(5, 10, j) * (1 - ss(0.8, 1.8, u)); },
  runs: [
    [[1.5, 177, 83.5], [7, 183, 87.5], [13.5, 184.5, 92.5], [19, 180.5, 96.5], [22.5, 172, 99.5], [25, 162.5, 101], [27, 153, 101], [29.5, 144, 99.5], [33.5, 135.5, 97], [39, 128.5, 94], [45, 121.5, 90.5], [50.5, 113.5, 86.5], [55, 105, 82], [58, 95, 77.5], [59.5, 84.5, 73.5], [59.5, 74, 69.5], [58.5, 63, 66], [57, 52, 63], [55, 41, 61]],
    [[1.5, 196, 67], [10.5, 204, 70], [21, 204, 75.5], [31.5, 196, 81.5], [40, 183, 85], [45.5, 167.5, 84.5], [50, 151, 79.5], [54.5, 136, 72], [60.5, 124.5, 62.5], [67.5, 115.5, 50.5], [75, 108, 36.5], [83.5, 101.5, 20], [92.5, 95.5, 3.5], [102, 88.5, -10.5], [110.5, 79.5, -21.5], [118, 67.5, -30], [121.5, 53.5, -36], [121, 36, -41], [118, 20, -44]],
    [[1.5, 208.5, 49.5], [8.5, 215.5, 52.3], [20.5, 223, 56.8], [34.5, 217, 61.3], [48, 203, 64.5], [58, 185.5, 65.5], [65, 167, 63.5], [70.5, 148, 58], [76.5, 131.5, 46.5], [84, 118, 31.5], [92.5, 108, 13.5], [101.5, 100.5, -4], [110, 91.5, -19], [117, 80, -30.5], [122, 65, -39], [123.5, 49.5, -45], [122, 35, -49], [119.5, 20, -51], [118, 3, -50]],
    [[1.5, 216, 34], [8, 225.5, 34.8], [20, 235, 36.5], [35, 230.5, 38], [50, 217.5, 38.5], [64, 200.5, 36.5], [76, 179, 32.5], [85.5, 159, 26], [93.5, 139, 16], [101, 121, 3], [108.5, 106, -12], [115.5, 95, -27], [122.5, 85, -39], [128, 71.5, -49], [128.5, 56, -56], [124.5, 42, -60], [119.5, 27, -63], [116.5, 9, -64], [117, -11, -61]],
  ],
  to: [[22, 173.5, 82], [38, 169, 75], [52, 157, 62], [62, 146, 48]],
};
/**
 * Not all of the bangs go out into that wing. These curves leave the temple with the last three of
 * them, but by the ear they turn down and run on into what falls before the shoulder, on the
 * outside of it. Each bundle goes its own way somewhere between the two: so they turn down one here
 * and one there, the wing has no closed lower edge, and no ground shows behind its ends.
 */
const SWEEP: Style = {
  kind: 'bangs',
  runs: [
    [...BANGS.runs[1].slice(0, 11), [82, 100.5, 21], [90, 91, 4], [98, 78, -11], [104, 62, -22], [107, 43, -28], [107, 20, -27], [104, -6, -18], [101, -35, -1], [100, -66, 21]],
    [...BANGS.runs[2].slice(0, 11), [100, 99, -3], [107.5, 88, -18], [112, 73, -30], [113.5, 55, -37], [112.5, 34, -39], [112, 8, -34], [114.5, -19, -21], [118.5, -48, -1], [123, -80, 23]],
    [...BANGS.runs[3].slice(0, 11), [114, 92, -28], [117, 76, -41], [117, 57, -48], [115, 35, -50], [114.5, 9, -46], [118.5, -18, -32], [124.5, -46, -10], [131, -77, 15], [138, -108, 36]],
  ],
  to: BANGS.to.slice(1),
};
/** what falls before the shoulder: back over the top of the ear, down behind it, and forward again onto the chest. The last two curves start forward behind the neck, some 50 mm over the cloth, under the hair of the back, and go over the ridge of the shoulder (it is highest 30 mm behind the ear, 50 to 63 mm under the chin) at 45 degrees and more: hair that came down on the ridge first and turned there would lie across the shoulder like a strap */
const FRONT: Style = {
  kind: 'front',
  lean: (p, side, u, j) => {
    // (the hair before the shoulders falls a little to her right: there it stands out further over the shoulder, and on her left all of it lies closer to the middle)
    p[0] -= S * (side < 0 ? 0.008 * ss(0.6, 1.8, u) * ss(11.5, 14, j) * (1 - ss(15, 17.5, j)) : 0.016 * ss(-0.4, 1.9, u) * ss(12, 15.5, j) * (1 - 0.7 * ss(16.5, 19, j)));
    // (nor do the two hang alike: on her left they stand out furthest some 140 mm under the chin and draw in below that, on her right they do so only at 220 to 240)
    const at = (c: number, r: number) => Math.exp(-(((j - c) / r) ** 2));
    p[0] += side * S * ss(0.5, 1.7, u) * (side > 0 ? 0.007 * at(15, 0.9) - 0.020 * at(17.3, 1.4) : 0.011 * at(17.7, 1.1) - 0.018 * at(15.1, 1.2));
  },
  runs: [
    [[1.5, 214.5, 38], [9, 224.5, 38.8], [22, 232.5, 40], [41, 224.5, 40.6], [58, 205, 37.5], [71, 181, 32], [82, 160, 24], [90, 138, 13], [97, 117, -2], [104.5, 95, -18], [108, 70, -30], [106, 36, -28], [102, 0, -13], [98, -33, 6], [95, -66, 28], [96, -104, 51], [99, -153, 79], [99, -206, 101], [95, -270, 109], [88, -352, 103]],
    [[1.5, 222.5, 19], [6, 234.5, 19.6], [18.5, 245, 20.6], [40, 236, 21.3], [62, 212, 18], [76, 191, 13], [87, 168, 5], [96.5, 145, -6], [105.5, 121, -19], [111.5, 97, -31], [111.5, 72, -40], [109.5, 37, -41], [111, 3, -31], [115.5, -29, -12], [120, -61, 10], [124, -100, 38], [130, -151, 63], [130, -206, 84], [122, -274, 95], [108, -358, 93]],
    [[1.5, 227.5, 1], [3.5, 244, 1], [15, 249.5, 0], [40, 238, -4], [63, 216, -10], [78, 196, -17], [90, 173.5, -25], [99, 152, -34], [107, 127, -42], [111.5, 101, -49], [111.5, 75, -53], [111, 40, -53], [114, 6, -46], [120, -24, -30], [127, -53, -4], [135, -89, 26], [143, -144, 50], [144, -201, 62], [136, -266, 73], [122, -348, 79]],
  ],
  to: [[67, 139, 34], [75, 121, 5], [70, 107, -27]],
};
/** what falls down the back, from beside the ear round to the middle. Its first curve falls over the place where the hair before the shoulder starts forward, and covers it */
const BACK: Style = {
  kind: 'back',
  runs: [
    [[1.5, 227.5, 1], [3.5, 244, 1], [15, 249.5, 0], [40, 238, -5], [63, 216, -12], [78, 195.5, -19], [90, 172.5, -28], [99, 151, -38], [107, 126, -48], [114, 100, -55], [116.5, 73, -57], [118.5, 37, -56], [121.5, 0, -53], [125, -41, -58], [122, -86, -83], [115, -137, -111], [111, -192, -128], [107, -252, -130], [100, -320, -128], [86, -398, -120]],
    [[1.5, 227.5, -2], [4, 245, -5], [14, 248.5, -17], [33, 236, -36], [50, 218, -51], [62.5, 195.5, -63.5], [71, 172, -75], [77, 147, -80], [81, 122, -84], [84, 97, -87], [87.5, 72, -90], [91, 37, -96], [93.5, 0, -103], [96, -43, -110], [97, -90, -120], [97, -142, -133], [95, -202, -140], [90, -268, -137], [82, -343, -132], [68, -432, -124]],
    [[1, 227.5, -3], [2.5, 245.5, -8], [7, 248.5, -21], [18, 237.5, -43], [29, 219, -62], [37.5, 196, -78], [43, 172, -92], [46, 146, -96], [48, 120, -98], [49, 95, -99], [50, 70, -101], [51, 35, -107], [52, -2, -114], [53, -46, -121], [54, -94, -130], [54, -147, -142], [54, -211, -148], [52, -282, -143], [47, -366, -135], [38, -466, -127]],
    [[0, 227.5, -4], [0, 246, -9], [0, 248.5, -22], [0, 238, -44], [0, 219.5, -65], [0, 194.5, -83], [0, 169, -98], [0, 143, -102], [0, 118, -102], [0, 93, -102], [0, 68, -104], [0, 33, -110], [0, -4, -117], [0, -49, -124], [0, -99, -133], [0, -154, -145], [0, -221, -149], [0, -297, -143], [0, -386, -134], [0, -490, -127]],
  ],
  to: [[69, 104, -30], [51, 66, -46], [27, 52, -63], [0, 51, -71]],
};
const ROWS: { bangs: Row[]; front: Row[]; back: Row[] } = {
  bangs: [
    // (the front of the parting is covered by hair that goes over to the sides; from the hairline the veil falls, fine locks with the skin seen between them, and short hair before it)
    { count: 15, u: [-0.05, 1.55], v: [-0.01, 0.18], wide: 0.0034, locks: 5, hairs: 11, thick: 0.85, keep: 0.8, over: [0.92, 1.7], ends: [9.5, 14], thin: true, cast: true, clear: 0, brow: 0.6 },
    { count: 13, u: [0.14, 0.75], v: [0.7, 1], wide: 0.0040, locks: 3, hairs: 3, thick: 0.36, keep: 0.75, ends: [9.5, 15], thin: true, clear: 1 },
    { count: 11, u: [0.35, 1.05], v: [0.7, 1], wide: 0.0046, locks: 3, hairs: 5, thick: 0.40, keep: 0.8, ends: [10, 15.5], thin: true, clear: 1 },
    { count: 12, u: [0.5, 1.15], v: [0.3, 1], wide: 0.0050, locks: 3, hairs: 6, thick: 0.45, keep: 0.8, ends: [9.5, 14], thin: true, clear: 0.8 },
    { count: 9, u: [0.2, 1], v: [0.7, 1], wide: 0.0040, locks: 2, hairs: 3, thick: 0.32, keep: 0.7, ends: [7.5, 12], thin: true, clear: 1 },
    // (these stand before the edge of the thick hair, over the end of the brow and the temple: they leave it one after the other and hang out of it, each to its own point)
    { count: 18, u: [1, 1.8], v: [0, 0.5], wide: 0.0030, locks: 3, hairs: 8, thick: 0.55, keep: 0.92, over: [0.35, 1.05], ends: [8.5, 13.5], thin: true, clear: 0.5 },
    { count: 4, u: [1.05, 1.7], v: [0, 0.3], wide: 0.0050, locks: 4, hairs: 11, thick: 0.65, keep: 0.95, over: [0.6, 1.1], ends: [10.5, 13.5], thin: true, clear: 0.2, brow: 0.5 },
    { count: 13, u: [1.2, 3.1], v: [-0.012, 0.2], wide: 0.0065, locks: 7, hairs: 15, thick: 1, keep: 0.92, sweeps: [0.38, 0.62], brow: 0 },
    // (what lies under those ends sooner than they do, or its ends, where no light comes, would hang out from under the wing as a black tuft)
    { count: 11, u: [1.25, 3], v: [0.15, 0.55], wide: 0.0070, locks: 7, hairs: 13, thick: 1.1, keep: 0.85, ends: [9.5, 13.5], sweeps: [0.5, 0.7], brow: 0 },
    { count: 10, u: [1.45, 3], v: [0.45, 1], wide: 0.0090, locks: 7, hairs: 11, thick: 1.5, keep: 0.4, ends: [9.5, 13.5], sweeps: [0.4, 0.5], brow: 0 },
    { count: 11, u: [1.35, 3.1], v: [0, 0.10], wide: 0.0034, locks: 2, hairs: 10, thick: 0.5, keep: 0.95, ends: [9, 18], off: 0.011, thin: true, sweeps: [0.3, 0.5] },
    // (over the top of the ear)
    { count: 4, u: [2, 3.2], v: [0.2, 0.8], wide: 0.0090, locks: 7, hairs: 9, thick: 1.8, keep: 0.4, ends: [12, 13.5] },
    // (short ones along the hairline, under those that rise from the parting: the scalp would show there)
    { count: 9, u: [-0.05, 1.1], v: [0.15, 0.95], wide: 0.0036, locks: 4, hairs: 9, thick: 0.95, keep: 0.6, over: [0.9, 1.7], ends: [5.5, 8.5], thin: true, cast: true, clear: 0 },
  ],
  front: [
    { count: 11, u: [0, 2.25], v: [-0.012, 0.10], wide: 0.010, locks: 9, hairs: 15, thick: 1, keep: 0.94 },
    { count: 9, u: [0, 2.25], v: [0.04, 0.32], wide: 0.011, locks: 9, hairs: 14, thick: 1.1, keep: 0.9 },
    { count: 10, u: [0, 2.2], v: [0.3, 0.65], wide: 0.013, locks: 9, hairs: 10, thick: 1.9, keep: 0.45 },
    { count: 10, u: [0, 2.2], v: [0.6, 1], wide: 0.014, locks: 9, hairs: 9, thick: 2.2, keep: 0.3 },
    // (beside the neck, where the layers lie far apart)
    { count: 5, u: [0, 0.45], v: [0.45, 1], wide: 0.0095, locks: 7, hairs: 8, thick: 1, keep: 0.8 },
    { count: 9, u: [0.4, 2.1], v: [0, 0.10], wide: 0.004, locks: 2, hairs: 13, thick: 0.6, keep: 0.95, off: 0.022, thin: true },
    { count: 8, u: [0.2, 2.1], v: [0, 0.10], wide: 0.004, locks: 2, hairs: 12, thick: 0.6, keep: 0.95, ends: [9, 16], off: 0.006, thin: true },
    // (on the chest, where those from the neck part from those over the shoulder: what lies under them would be bare there)
    { count: 2, u: [0.05, 0.65], v: [0, 0.10], wide: 0.011, locks: 8, hairs: 14, thick: 1, keep: 0.94, ends: [18.2, 19] },
    // (behind the locks that are seen beside the neck: closed, or the skin shines through them)
    { count: 7, u: [0.15, 0.75], v: [0.8, 1], wide: 0.010, locks: 9, hairs: 10, thick: 2.2, keep: 0.3, fills: true },
    // (and over the shoulder, where the hair parts: under the first of the back and the last of the front, or the neck is seen between them)
    { count: 3, u: [1.6, 2.35], v: [0.5, 1], wide: 0.012, locks: 8, hairs: 8, thick: 2.2, keep: 0.3, ends: [12.8, 13.8], fills: true },
  ],
  back: [
    { count: 14, u: [-0.1, 3.3], v: [-0.012, 0.09], wide: 0.013, locks: 10, hairs: 12, thick: 1.12, keep: 0.94 },
    { count: 12, u: [-0.1, 3.3], v: [0.05, 0.28], wide: 0.014, locks: 9, hairs: 11, thick: 1.15, keep: 0.9 },
    // (these begin a little before the first curve, on the ridge of the shoulder: from above one looks in there)
    { count: 14, u: [-0.55, 3.3], v: [0.25, 0.6], wide: 0.014, locks: 9, hairs: 10, thick: 2.5, keep: 0.45 },
    { count: 13, u: [-0.65, 3.3], v: [0.55, 1], wide: 0.014, locks: 9, hairs: 9, thick: 2.7, keep: 0.3 },
    { count: 9, u: [-0.1, 3], v: [0, 0.09], wide: 0.004, locks: 2, hairs: 12, thick: 0.6, keep: 0.95, off: 0.020, thin: true },
    { count: 9, u: [-0.1, 3.1], v: [0, 0.09], wide: 0.004, locks: 2, hairs: 11, thick: 0.6, keep: 0.95, ends: [9, 16], off: 0.006, thin: true },
    // (behind the outermost of them, and behind the shoulder blades, where the bundles draw apart: under the gaps between them, or the cloth shows there in slits)
    { count: 2, u: [-0.35, 0.45], v: [0.2, 0.6], wide: 0.012, locks: 7, hairs: 9, thick: 2.4, keep: 0.3, ends: [16, 17.5] },
    { count: 7, u: [0.1, 2.6], v: [0.4, 0.9], wide: 0.015, locks: 8, hairs: 8, thick: 2.6, keep: 0.3, ends: [16, 17.5] },
  ],
};
const WISPS: Wisps[] = [
  // over the side of the forehead, single hairs that turn aside above the brow
  { a: [[5, 179, 85], [10, 178, 93], [12.5, 168, 99.5], [14, 154, 102.5], [22, 141, 101.5], [32, 132, 96.5], [40, 128.5, 91.5]], b: [[14, 183, 90], [20, 177, 97], [25, 165, 102], [29, 150, 103], [36, 136, 99.5], [45, 126, 93.5], [54, 119, 86.5]], count: 11, hairs: [1, 4], cut: 0.55, astray: 4 },
  // short ones out of the upper edge of the bangs, each of its own length: that edge is soft
  { a: [[3, 180, 84], [9, 181, 91], [13, 175, 97], [17, 165.5, 101], [20, 154.5, 102.5]], b: [[18, 182.5, 91], [24, 177, 97.5], [29.5, 167.5, 101], [34, 157, 100.5], [38, 147, 98]], count: 26, hairs: [1, 6], cut: 0.35, astray: 3 },
  // at the temple, short: they break the lower edge of the bangs
  { a: [[36, 172, 83], [44.5, 160, 87], [49.5, 145, 86], [53, 131, 82], [56, 118, 76], [58.5, 105, 70], [59, 92, 64], [57.5, 79, 58], [55.5, 67, 54]], b: [[46, 160, 72], [57, 146, 70], [64, 130, 63], [69, 114, 53], [73, 100, 43], [75, 87, 36], [74.5, 75, 30], [73, 63, 27], [71, 52, 26]], count: 16, hairs: [2, 12], cut: 0.4, astray: 6, sway: 9, tight: 0.6, open: 0.9 },
  // small locks before the ear, that draw together to a point beside the cheek; short hairs that curl there; and single ones down the cheek to the jaw
  { a: [[55, 150, 61], [62, 134, 52], [67, 119, 43], [70, 105, 36], [71, 94, 31], [70.5, 83, 28], [69, 72, 26], [66.5, 62, 26], [63, 52, 28]], b: [[61, 148, 49], [68, 132, 40], [72, 117, 32], [74.5, 104, 27], [75, 94, 23], [74, 83, 21], [72, 72, 21], [69, 62, 23], [65, 53, 26]], count: 11, hairs: [3, 24], cut: 0.42, astray: 4, sway: 6, open: 0.9 },
  // from there to the ear: small locks that hang out of the lower edge of the bangs, one further, one less
  { a: [[56, 150, 62], [64, 132, 52], [70, 116, 42], [74, 104, 33.5], [75, 94, 28], [74, 84, 25], [72, 74, 24]], b: [[66, 146, 38], [75, 128, 27], [80, 113, 19], [82, 102, 14], [82, 92, 11], [81, 83, 10], [79, 74, 10]], count: 12, hairs: [3, 14], cut: 0.42, astray: 6, sway: 16, tight: 0.8, open: 1 },
  { a: [[58, 128, 62], [63, 114, 56], [66, 101, 50], [67, 90, 45], [66, 82, 41], [64, 78, 42], [62.5, 79, 46]], b: [[62, 126, 54], [67, 112, 47], [70, 99, 40], [71, 88, 34], [70, 79, 30], [68, 74, 31], [66.5, 75, 35]], count: 6, hairs: [1, 4], cut: 0.8, astray: 5 },
  { a: [[46, 160, 76], [54, 143, 73], [58, 124, 65], [61, 104, 57], [61, 82, 50], [57, 58, 47], [52, 36, 46]], b: [[56, 150, 64], [63, 132, 58], [68, 113, 47], [71, 92, 38], [70, 70, 31], [66, 47, 28], [58, 22, 28]], count: 14, hairs: [1, 4], cut: 0.5, astray: 4 },
  // over the back of the ear and down behind it: the hair there has an edge that is too clean without them
  { a: [[79, 115, 23], [87, 107, 7], [92, 97, -6], [93, 84, -11], [90, 67, -13], [86, 47, -12], [82, 25, -7]], b: [[84, 113, 15], [92, 104, -1], [97, 92, -13], [97, 76, -18], [94, 56, -20], [90, 33, -19], [87, 9, -13]], count: 16, hairs: [2, 12], cut: 0.5, astray: 5, tight: 0.7, open: 0.9 },
  // these leave the outline below the ears and fall over the shoulder
  { a: [[101, 120, -20], [113, 88, -36], [121, 50, -44], [125, 10, -36], [131, -30, -18], [139, -70, 6], [146, -105, 28], [150, -140, 40], [147, -180, 46], [142, -220, 63]], b: [[104, 110, -35], [117, 80, -46], [125, 45, -48], [132, 5, -42], [142, -35, -28], [155, -70, -8], [167, -98, 10], [180, -128, 18], [186, -160, 26], [186, -195, 30]], count: 11, hairs: [4, 16], cut: 0.35, astray: 9, wave: 8, dark: true, tight: 0.6, open: 0.6 },
  // small locks that part from the mass above the shoulder, run out over it and curl in again on the chest: the edge of the hair would be cut out of paper without them
  { a: [[107, 40, -40], [111, 5, -34], [119, -28, -18], [133, -60, 2], [148, -90, 22], [157, -120, 38], [159, -155, 46], [154, -190, 55], [149, -225, 63]], b: [[110, 45, -48], [117, 8, -43], [130, -28, -30], [151, -60, -14], [171, -88, 6], [181, -118, 22], [178, -152, 32], [168, -187, 42], [160, -222, 52]], count: 13, hairs: [6, 24], cut: 0.5, astray: 6, wave: 5, dark: true, lies: true, aside: 6, tight: 0.8, open: 0.6 },
  { a: [[121, -40, -10], [133, -71, 12], [148, -105, 32], [156, -140, 44], [156, -175, 54], [151, -210, 64], [144, -245, 74], [139, -280, 80]], b: [[125, -36, -18], [141, -70, 4], [158, -105, 24], [169, -140, 34], [168, -175, 44], [161, -212, 54], [153, -248, 64], [150, -285, 72]], count: 10, hairs: [7, 26], cut: 0.45, astray: 6, wave: 5, dark: true, lies: true, aside: 7, tight: 0.8, open: 0.6 },
  // and these the hair beside the neck, over the collarbone
  { a: [[60, 30, -30], [52, 6, -14], [43, -21, 5], [34, -50, 24], [27, -78, 34], [22, -105, 40], [22, -132, 50], [26, -160, 64]], b: [[74, 26, -32], [68, 0, -19], [60, -30, 2], [53, -62, 22], [48, -95, 34], [46, -125, 44], [48, -155, 60], [52, -185, 76]], count: 8, hairs: [2, 10], cut: 0.5, astray: 9, wave: 7, lies: true, tight: 0.4, open: 1 },
  // the ends of the bangs: fine locks part from the wing one after the other, and hang beside it with their tips turned out
  { a: [[95, 110, 9], [106, 101, -8], [116, 90, -20], [123, 77, -29], [126, 62, -35], [126, 46, -39], [124, 30, -41], [121, 14, -42]], b: [[104, 116, -6], [115, 104, -23], [125, 91, -34], [132, 76, -42], [136, 59, -48], [137, 42, -51], [137, 25, -53], [136, 8, -53]], count: 13, hairs: [2, 16], cut: 0.5, astray: 6, wave: 3, flick: 7 },
  // small locks at the sides of the back: each leaves the outline at its own height, and its end turns out
  { a: [[108, 40, -74], [114, -6, -80], [118, -50, -87], [118, -94, -101], [114, -135, -114], [109, -175, -122], [104, -212, -123], [98, -248, -120]], b: [[92, 30, -88], [95, -20, -98], [96, -70, -108], [94, -120, -122], [90, -165, -132], [85, -210, -134], [79, -252, -130], [73, -292, -122]], count: 22, hairs: [4, 24], cut: 0.35, astray: 12, wave: 9, flick: 20, open: 0.9 },
  { a: [[64, 34, -34], [57, 16, -24], [50, -4, -10], [44, -24, 4], [40, -46, 17], [40, -68, 28]], b: [[72, 28, -38], [65, 8, -26], [58, -12, -12], [52, -34, 4], [49, -58, 18], [50, -82, 30]], count: 7, hairs: [2, 8], cut: 0.55, astray: 5, wave: 4, lies: true, tight: 0.4, open: 1 },
  // locks out of the edge of the mass beside the neck: they come forward over the collarbone, one here, one there, and turn back again
  { a: [[60, 18, -24], [53, -6, -8], [44, -28, 9], [34, -50, 25], [27, -72, 36], [27, -94, 43], [34, -118, 50], [42, -142, 58]], b: [[70, 0, -28], [62, -24, -7], [52, -46, 13], [41, -68, 30], [34, -92, 41], [35, -116, 49], [43, -140, 60], [53, -166, 70]], count: 8, hairs: [5, 28], cut: 0.55, astray: 6, wave: 5, dark: true, lies: true, tight: 0.6, open: 1.1 },
  // and further down on the chest
  { a: [[72, -80, 30], [65, -108, 46], [58, -134, 58], [55, -160, 68], [58, -186, 78], [66, -212, 86], [75, -236, 92]], b: [[86, -100, 38], [80, -130, 54], [73, -158, 66], [70, -186, 76], [75, -212, 86], [84, -238, 94], [92, -262, 98]], count: 7, hairs: [4, 24], cut: 0.5, astray: 6, wave: 4, dark: true, lies: true, tight: 0.7, open: 1.3 },
  // out of the bangs at the end of the brow, before the edge of the cheek, down to the cheekbone: they make the face slim; on her left they hang some 4 mm nearer to it
  { a: [[44, 150, 90], [50, 136, 87], [54.5, 122, 83], [57.5, 108, 77], [58.5, 94, 71], [58, 82, 66], [59, 70, 62], [62, 60, 58]], b: [[53, 148, 82], [59, 132, 78], [62.5, 116, 72], [64.5, 101, 65], [65, 88, 58], [64, 76, 53], [65, 65, 50], [68, 56, 48]], count: 9, hairs: [5, 19], cut: 0.62, astray: 3, wave: 2, tight: 0.45, open: 1.2, aside: 3.5 },
  // strands that come out of the mass where the bangs turn down (they start inside it, or they would lie across it like strings), stand off the forehead with air behind them, and hang to the height of the eye
  { a: [[6, 193, 66], [12, 195, 75], [18, 190.5, 87.5], [24, 183.5, 97.5], [29, 174, 105.5], [34, 160, 109], [39, 145, 108.5], [44, 130, 104], [50, 115, 96], [55, 101, 87]], b: [[14, 199, 58], [22, 200, 66.5], [31, 194.5, 79], [39, 185.5, 89.5], [46, 174, 97], [51, 159, 100.5], [55, 144, 99], [59, 129, 93.5], [63, 114, 85], [66, 100, 76]], count: 9, hairs: [3, 11], cut: 0.62, astray: 4, wave: 3, tight: 0.5, open: 1.2, through: 0.15, within: true },
  // by the crown the parting ends: there hair from her right goes over it aslant and backward, and the dome of the hair is closed, only a little ruffled
  { a: [[-21, 226, 24], [-13, 234.5, 19.5], [-5, 237, 14], [3, 238.5, 8], [11, 241.5, 1.5], [20, 242, -5], [30, 237.5, -12], [41, 229, -19], [51, 217, -26], [60, 203, -32]], b: [[-22, 233, -4], [-14, 240.5, -9], [-5, 243.2, -15], [2, 243.8, -21], [10, 243.6, -28], [19, 240, -36], [28, 233, -44], [36, 224, -52], [43, 212, -59], [49, 198, -65]], count: 24, hairs: [2, 6], cut: 0.7, astray: 3, dark: true, open: 1.5, only: 1 },
  // the parting is not cleanly drawn: here and there a small strand of the one side lies over it to the other, further front from her right, further back from her left
  { a: [[-7, 189, 73], [-2, 194.5, 72], [5, 199.5, 72], [14, 201.5, 74], [25, 199.5, 78], [35, 190, 82], [42, 178.5, 84]], b: [[-8, 208, 47], [-3, 212, 47], [4, 215.5, 48], [13, 219.5, 50], [25, 223, 53], [37, 216, 57], [48, 203, 61]], count: 6, hairs: [2, 6], cut: 0.6, astray: 3, dark: true, open: 1.5, only: 1 },
  { a: [[-7, 210.5, 44], [-2, 215, 44], [5, 218.5, 44.5], [14, 222.5, 45.5], [26, 226.5, 48], [39, 221.5, 51], [51, 209, 54]], b: [[-6, 222.5, 20], [-1, 227.5, 19.5], [6, 231, 19.5], [17, 236.5, 20], [30, 237, 21], [46, 229, 21], [60, 215.5, 18]], count: 7, hairs: [2, 6], cut: 0.6, astray: 3, dark: true, open: 1.5, only: -1 },
  // over the forehead, a strand or two that stick together: straight down from the hairline, then aside to the brow. On her right they make one thicker lock, on her left they are few
  { a: [[12, 178, 88], [17, 174, 94], [19.5, 163, 98], [21.5, 152, 100], [26.5, 142, 99.5], [34, 133, 96], [41, 127.5, 91], [47, 122.5, 85.5]], b: [[19, 177, 88], [24, 171, 94], [26.5, 160, 98.5], [29, 149, 100], [34, 139.5, 98], [41, 131.5, 93], [48, 125.5, 86.5], [54, 119, 80]], count: 6, hairs: [8, 23], cut: 0.85, astray: 2.5, tight: 0.45, open: 1.2, only: -1 },
  { a: [[8, 177, 87], [13, 175, 93], [14, 165, 97.5], [13.5, 154, 100], [19, 143, 100], [29, 133.5, 97], [38, 128, 92]], b: [[20, 178, 88], [26, 171, 95], [29, 159, 99], [32, 148, 99.5], [38, 138, 95], [44, 130, 89], [50, 122, 83]], count: 6, hairs: [3, 9], cut: 0.7, astray: 3, tight: 0.4, open: 1.2, only: 1 },
  // from the temple to the ear, locks of the bangs that let go of the rest one after the other: their lower edge is no line
  { a: [[50, 140, 78], [57, 126, 72], [62, 112, 64], [65, 100, 57], [66.5, 89, 52], [66.5, 79, 49]], b: [[70, 134, 34], [77, 119, 24], [80, 106, 17], [81, 95, 13], [81, 85, 11], [80, 75, 11]], count: 4, hairs: [4, 15], cut: 0.45, astray: 5, wave: 3, sway: 10, tight: 0.9, open: 1.3 },
  // a dense lock before the front of the ear, that draws together beside the cheek: the face ends at it. And over the temple before it more hair, open at its ends, with the skin seen through it
  { a: [[50, 152, 77], [56, 136, 73], [60, 121, 67], [63.5, 107, 59], [67, 93, 49], [68, 80, 39], [68, 67, 31], [67, 56, 27]], b: [[60, 148, 61], [65, 132, 56], [68.5, 118, 49], [70.5, 104, 41], [71.5, 91, 33], [71.5, 78, 27], [70.5, 66, 24], [68.5, 54, 23]], count: 9, hairs: [3, 22], cut: 0.42, astray: 4, wave: 2, tight: 0.8, open: 1.2, aside: 2.5 },
  { a: [[44, 158, 84], [51, 143, 82], [55.5, 128, 77], [58.5, 114, 71], [60.5, 101, 64], [61.5, 90, 58]], b: [[58, 146, 66], [64, 131, 60], [67.5, 117, 53], [69.5, 104, 45], [70.5, 92, 38], [70.5, 81, 33]], count: 9, hairs: [6, 24], cut: 0.5, astray: 4, open: 1.5, aside: 3 },
  // from under the wing of the bangs into the long hair behind the ear: the one goes over into the other, and one does not look in between them
  { a: [[88, 114, 16], [101, 105, -1], [113, 94, -15], [122, 80, -25], [125, 64, -33], [123, 46, -38], [117, 26, -39], [112, 4, -36], [110, -18, -28]], b: [[94, 119, 2], [107, 109, -14], [118, 97, -28], [126, 81, -38], [127, 63, -45], [124, 43, -49], [119, 23, -50], [116, 1, -47], [116, -22, -38]], count: 13, hairs: [10, 32], cut: 0.7, astray: 4, wave: 3, dark: true, open: 1.5, even: true },
  // from behind the lobe of the ear, well before the edge of the mass, over the side of the neck and onto the collarbone
  { a: [[74, 66, -36], [70, 48, -27], [64, 26, -13], [55, 2, 4], [46, -22, 21], [39, -46, 34], [34, -68, 41]], b: [[80, 58, -42], [77, 38, -34], [71, 14, -20], [62, -10, -2], [54, -36, 17], [48, -62, 32], [45, -88, 41]], count: 8, hairs: [2, 8], cut: 0.5, astray: 6, wave: 4, lies: true, tight: 0.5, open: 1.2 },
  // and along that edge single hairs, that leave it one here, one there: it is cut with a knife else
  { a: [[88, 92, -20], [83, 73, -9], [73, 53, -6], [62, 33, -3], [54, 13, 5], [48, -8, 17]], b: [[92, 88, -30], [87, 68, -20], [78, 48, -18], [67, 28, -15], [58, 8, -7], [53, -14, 4]], count: 10, hairs: [1, 4], cut: 0.4, astray: 4, wave: 2, open: 1.5 },
  // under the outer locks before the shoulder: the cloth would shine through between them
  { a: [[111, 24, -46], [115, -10, -36], [121, -43, -14], [129, -77, 14], [137, -112, 38], [139, -145, 52], [136, -180, 60], [131, -215, 68]], b: [[114, 14, -50], [120, -18, -36], [129, -50, -12], [139, -84, 16], [146, -118, 37], [147, -150, 50], [144, -186, 57], [138, -222, 66]], count: 4, hairs: [22, 38], cut: 0.8, astray: 4, dark: true, lies: true, open: 1.3, aside: 5, even: true },
  // on her left more strands along the inner edge of the bangs: there the forehead is open as far as on her right
  { a: [[16, 178, 88], [22, 174, 94], [25, 164, 98.5], [27.5, 152, 100], [32, 141, 99], [38.5, 132, 95], [45, 125.5, 89.5], [51, 118, 83]], b: [[24, 177, 87], [31, 171, 93.5], [34.5, 160, 97], [37.5, 149, 97.5], [41.5, 139, 95.5], [46.5, 130.5, 91], [52, 123, 85], [57, 115, 79]], count: 8, hairs: [4, 17], cut: 0.75, astray: 3, wave: 2, tight: 0.7, open: 1.3, only: 1 },
  // and there the bangs cover more of the temple, to 56 mm from the middle: open locks one before the other, each to its own height
  // (light enough to end hair by hair: ended all at once, the one beside the eye was a small black claw)
  { a: [[45, 154, 87], [51, 140, 83], [54.5, 125, 79], [56.5, 111, 73], [58.5, 98, 66], [60, 86, 59]], b: [[56, 149, 76], [61, 133, 71], [63.5, 118, 65], [65, 104, 58], [66, 91, 50], [66.5, 79, 43]], count: 7, hairs: [8, 23], cut: 0.45, astray: 5, wave: 3, dark: true, through: 0.2, open: 1.8, only: 1 },
  // one lock of them goes on before the edge of the cheek, hangs clear of it, and thins out by the lobe of the ear; nearer to the face a few single hairs
  { a: [[54, 150, 80], [59.5, 134, 75], [62.5, 119, 69], [64, 105, 62], [64.5, 94, 58], [63.5, 83, 57], [61.5, 72, 57.5], [60, 61, 57], [59, 52, 56]], b: [[58, 147, 74], [63.5, 131, 68], [66.5, 116, 61], [68, 102, 54], [68, 91, 50], [67, 80, 49.5], [65, 69, 50.5], [63.5, 58, 51], [62, 50, 51]], count: 3, hairs: [9, 21], cut: 0.55, astray: 3, wave: 2, tight: 0.8, open: 1.4, only: 1, even: true },
  { a: [[50, 142, 86], [55, 123, 81.5], [57.5, 105, 76], [57, 87, 71.5], [57.5, 69, 68], [59, 51, 64]], b: [[55, 139, 82], [60, 119, 77], [61.5, 101, 71], [61, 83, 66], [61.5, 65, 63], [62, 48, 60]], count: 5, hairs: [1, 3], cut: 0.6, astray: 4, wave: 2, only: 1 },
  // and some of those that arch before the forehead hang on down before the end of the brow to the height of the eye
  { a: [[10, 195, 68], [18, 195.5, 79], [26, 188.5, 92.5], [33, 177.5, 103], [39, 163, 107.5], [44, 147, 108.5], [48, 131, 106.5], [51.5, 115, 102], [54, 101, 95], [55.5, 90, 88]], b: [[18, 199, 60], [27, 197.5, 71.5], [36, 189, 85.5], [43, 177.5, 95], [48, 163, 99], [52, 147, 99], [55.5, 131, 95.5], [58.5, 115, 90], [60.5, 100, 84], [61.5, 88, 78]], count: 7, hairs: [3, 10], cut: 0.72, astray: 4, wave: 3, tight: 0.6, open: 1.3, through: 0.3, within: true },
  // on her right the temple is covered too, 4 mm further out, by fewer of them
  { a: [[50, 148, 84], [55.5, 133, 79], [58.5, 118, 74], [60.5, 104, 67], [62, 92, 61], [63, 81, 55]], b: [[60, 143, 70], [65, 127, 64], [67.5, 112, 57], [69, 98, 50], [69.5, 86, 43], [69.5, 75, 37]], count: 4, hairs: [8, 19], cut: 0.45, astray: 4, wave: 3, dark: true, through: 0.2, open: 1.8, only: -1 },
  // on her left between the lock before the shoulder and those that part from it there: they would stand beside it as an open ring over the pit of the arm
  { a: [[112, -45, 8], [121, -78, 28], [131, -112, 50], [136, -145, 66], [138, -180, 77], [140, -216, 84], [138, -254, 90], [132, -292, 94]], b: [[119, -45, -2], [130, -77, 19], [142, -110, 41], [150, -144, 57], [153, -180, 69], [153, -216, 77], [149, -254, 85], [141, -290, 91]], count: 8, hairs: [14, 32], cut: 0.74, astray: 3, wave: 4, dark: true, lies: true, tight: 0.9, open: 1, even: true, only: 1 },
  // over her left shoulder, under the lock that parts from the mass there: one would see her neck through the gap
  { a: [[80, 44, -68], [81, 14, -65], [83, -10, -61], [87, -27, -57], [96, -39, -55], [109, -51, -54]], b: [[80, 44, -50], [81, 14, -46], [83, -10, -42], [87, -27, -38], [96, -39, -34], [109, -51, -31]], count: 12, hairs: [34, 46], cut: 0.9, astray: 2, dark: true, tight: 1.4, open: 2, even: true, only: 1 },
  // long fine strands that hang out of the bangs before the edge of the cheek and bend in over it, one as far down as the mouth, one less
  { a: [[50, 146, 86], [54.5, 130, 83], [57, 114, 78], [58, 99, 73], [56.5, 84, 71], [53.5, 70, 70], [50.5, 57, 68], [49, 46, 65]], b: [[57, 143, 77], [61, 126, 72], [63.5, 110, 66], [64, 95, 62], [62.5, 80, 61], [59, 66, 62], [55.5, 53, 61], [53.5, 42, 59]], count: 3, hairs: [6, 12], cut: 0.8, astray: 3, wave: 2, tight: 0.4, open: 1.6, even: true },
  // close behind the edge of the mass beside the neck, a little further in: between its first locks one would look onto the skin, and it would shine there as bright as beside them
  { a: [[88.5, 92, -9], [88.5, 80, -12.5], [85.5, 70, -15.5], [76, 60, -17.5], [65.5, 50, -17.5], [58.5, 40, -16], [53.5, 28, -14.5], [51.5, 15, -12.5], [49.5, 2, -6], [47, -10, 2]], b: [[89, 92, -18], [89, 80, -21.5], [86.5, 70, -24.5], [78, 60, -26.5], [69, 50, -26.5], [63, 40, -25], [58.5, 28, -23.5], [56, 15, -21.5], [53.5, 2, -15], [51, -10, -7]], count: 9, hairs: [34, 44], cut: 0.92, astray: 1, dark: true, even: true, within: true, open: 1 },
  // (and the same from the collarbone down to the chest, where those end: eleven of them, for with eight they hung 0.4 mm apart as one looks along
  // them from 60 degrees on her left, and 20 mm under the chin two thirds of the neck came through between the edge and the first of them)
  { a: [[52, 16, -11], [50, 3, -4], [49.5, -10, 3], [48, -20, 10], [46, -30, 15], [43.3, -41, 18.5], [41, -52, 22.5], [39, -64, 26.5], [38.5, -77, 31], [39.5, -90, 37]], b: [[56, 16, -21], [53.5, 3, -14], [52.5, -10, -6], [51.5, -20, 2], [50, -30, 8], [48, -41, 13], [46, -52, 17], [44, -64, 22], [43.5, -77, 27], [44.5, -90, 33]], count: 11, hairs: [30, 40], cut: 0.92, astray: 1, dark: true, even: true, within: true, open: 1 },
];
const CURTAIN: Hairdo = {
  long: [1, -1].map(() => [{ style: FRONT, rows: ROWS.front }, { style: BACK, rows: ROWS.back }]),
  bangs: [1, -1].map(() => [{ style: BANGS, rows: ROWS.bangs, sweep: SWEEP }]),
  wisps: WISPS,
};

// ---- parted in the middle, the forehead open: long before her left shoulder, and behind her right ----
// (after the pictures she is made after: docs/optimization-plan.md, H3. The curves lie close to the
// head, as those pictures have it: seen from before her the hair stands 106 mm from the middle beside
// the eyes, 20 mm outside the ears, and no further beside the neck on her right.)

/**
 * Her left side, all of it but a strip in the middle of the back. It comes forward: from the parting
 * down over the temple and the ear, which it covers, beside the cheek and the neck, and onto the chest,
 * where it lies as one broad lock over the breast and the front of the arm, down to the waist. The
 * first curve is its edge beside the face: from the front of the parting aside and down over the corner
 * of the forehead, which it covers (at half the height of the forehead the skin is bare as far as 45 mm
 * from the middle; the hairline is 55 to 60 mm out there), behind the end of the brow and the corner of the
 * eye (seen from the side the eye is free), along the cheek, and under the jaw inward before the throat.
 * The last two come down the back of the head, and at the nape they turn out round the side of the neck
 * and forward over the shoulder, well above its ridge: under them the side of the neck is bare, but for
 * what is too short to go along (NAPE); the back of it is covered by the strip that stays behind (LEFT_BACK).
 */
const LEFT_FRONT: Style = {
  kind: 'front',
  as: [0, 0.3, 0.6, 0.9, 1.2, 1.5, 1.75, 2],
  beside: [0, 0.1, 0.3, 0.55, 0.8, 1, 1.1, 1.1],
  deep: [60, 45, 38, 32, 26, 20],
  runs: [
    [[1.5, 177, 83.5], [9, 184.5, 88], [20, 186.5, 90], [31, 182.5, 90.5], [41, 175, 88], [51, 164, 83], [60.5, 150.5, 76], [62.5, 134, 75], [66, 115, 71.5], [70, 95, 66], [71, 72, 57], [68, 38, 46.5], [38, 3, 41], [31, -31, 41], [33, -64, 44], [53, -108, 52], [71, -165, 104], [90, -240, 134], [113, -322, 124], [128, -415, 114]],
    [[1.5, 196, 67], [10, 205.5, 69], [22, 208, 70], [35, 201.5, 71.5], [47.5, 190, 72.5], [58.5, 175, 72.5], [67.5, 159, 71], [74.5, 141.5, 68], [79.5, 124, 64.5], [83.5, 106, 61.5], [85, 76, 55], [77, 39, 46], [53, 3, 37], [47.5, -31, 38], [51, -64, 43], [71, -108, 60], [88, -165, 114], [104, -240, 139], [123, -322, 128], [133, -415, 116]],
    [[1.5, 208.5, 49.5], [9, 219, 51.5], [21, 222, 51.5], [35, 215.5, 53], [50, 203, 55], [64, 185.5, 55], [75, 166, 53], [83, 145.5, 49.5], [87.5, 125, 46], [93, 105, 44.5], [96.5, 75, 42.5], [85.5, 39, 38], [68.5, 3, 30], [64, -31, 34], [69, -64, 41], [89, -108, 67], [104, -165, 118], [118, -240, 137], [133, -322, 126], [137, -415, 114]],
    [[1.5, 215, 36], [8, 227.5, 37], [19.5, 232, 36], [37, 224, 35.5], [56, 209.5, 36], [72, 190, 34.5], [84, 167, 31.5], [91, 144.5, 27.5], [93, 124, 24], [99, 103, 22.5], [102, 74, 22.5], [94, 38, 21], [82.5, 3, 16.5], [81, -31, 26], [87, -64, 37], [106, -108, 71], [121, -165, 114], [132, -240, 126], [143, -322, 117], [142, -415, 108]],
    [[1.5, 222.5, 19], [6, 237.5, 19.5], [17.5, 240, 18], [38, 231.5, 17], [59, 215, 14.5], [76.5, 194, 11], [88.5, 170, 7.5], [94, 147, 5], [96, 126, 3.5], [100.5, 105, 4], [103.5, 76.5, 4], [102, 38, 4], [95.5, 3, 1.5], [96.5, -31, 14], [105, -64, 31], [124, -108, 68], [138, -165, 100], [146, -240, 104], [153, -322, 100], [146, -415, 96]],
    [[1.5, 227.5, 1], [3.5, 244, 1], [14.5, 245, -0.5], [38, 236.5, -3.5], [59.5, 218.5, -6], [77.5, 197.5, -8.5], [89.5, 172, -11.5], [95, 148.5, -12.5], [96, 127, -13], [100.5, 106, -14], [103.5, 77, -14], [106, 38, -16], [106, 5, -13.5], [111, -28, 0], [122, -60, 23], [142, -108, 60], [155, -165, 82], [164, -240, 84], [168, -322, 84], [157, -415, 84]],
    [[1.5, 227.5, -1], [3.5, 244.5, -2], [13.5, 245.5, -6], [36.5, 238, -13.5], [57.5, 221.5, -22], [74.5, 200.5, -29.5], [86, 175.5, -36.5], [91, 150, -41], [95, 127.5, -44], [102, 104.5, -46.5], [106, 75.5, -46.5], [105, 38, -45], [107, 10, -39], [115, -20, -20], [131, -54, 12], [160, -108, 51], [171, -165, 66], [180, -240, 67], [181, -322, 68], [163, -415, 70]],
    [[1, 227.5, -3], [2.5, 245, -8], [7.5, 246.5, -21], [19, 239.5, -43.5], [30.5, 223, -63.5], [37.5, 201.5, -79.5], [41, 176, -92], [42.5, 150.5, -96.5], [44.5, 125, -100.5], [46, 99, -101], [50, 72, -99], [66, 38, -93], [92, 18, -73], [106, -2, -45], [124, -44, -6], [177, -108, 42], [188, -165, 52], [196, -240, 52], [194, -322, 54], [170, -415, 58]],
  ],
  to: [[22, 173.5, 82], [38, 169, 75], [52, 157, 62], [64, 143, 42], [75, 121, 5], [70, 107, -27], [51, 66, -46], [20, 51, -66]],
};
/**
 * The strip that is left of her left side: what grows down the middle of the back of the head, 45 mm of
 * it. Below the skull it spreads as far as 55 mm from the middle, so that seen from behind the neck is
 * covered from side to side, and down the back it comes in again, to 20 mm below the shoulder blades;
 * its ends run to the same point as the hair of her right side, a little to her right of the middle.
 * Its first curve is its edge on her left: beside that the shoulder is bare, as far as the hair that
 * goes forward over it.
 */
const LEFT_BACK: Style = {
  kind: 'back',
  as: [1.2, 2.1, 3],
  runs: [
    [[1, 227.5, -3], [2.5, 245, -8], [7.5, 246.5, -21], [19, 239.5, -43.5], [30.5, 223, -63.5], [37.5, 201.5, -79.5], [41, 176, -92], [42.5, 150.5, -96.5], [44.5, 125, -100.5], [46, 99, -101], [50, 70, -100.5], [54, 35, -102], [56, -2, -108], [50, -42, -118.5], [41, -86, -128.5], [32, -132, -136], [25, -184, -139], [20, -250, -136], [16, -330, -130], [3, -400, -123]],
    [[0.5, 227.5, -3.5], [1.5, 245.5, -8.5], [4, 247, -21], [9.5, 240.5, -44.5], [15.5, 224.5, -66], [19, 202.5, -82.5], [21, 176.5, -95.5], [22, 151, -101], [22.5, 125, -102.5], [23, 99, -102.5], [25, 70, -103.5], [27, 35, -107.5], [28, -2, -113.5], [25, -42, -121.5], [20.5, -86, -130.5], [16, -132, -138], [12.5, -184, -141.5], [8.5, -250, -138], [5, -330, -132], [-2.5, -405, -125]],
    [[0, 227.5, -4], [0, 245.5, -9], [0, 247, -21], [0, 241, -45], [0, 225, -67], [0, 202.5, -84], [0, 176.5, -97.5], [0, 151, -102.5], [0, 125, -103.5], [0, 99, -103], [0, 70, -104.5], [0, 35, -110], [0, -2, -117], [0, -42, -123.5], [0, -86, -132], [0, -132, -139], [0, -184, -142.5], [-1, -250, -139], [-4, -330, -133], [-12, -410, -126]],
  ],
  to: [[20, 51, -66], [10, 51, -69], [0, 51, -71]],
};
/**
 * Her right side: all of it behind the shoulder. What grows by the front of the parting goes aside
 * over the corner of the forehead as on her left, but at the temple it is taken back over the top
 * of the ear and down behind it: the ear is free. Beside the neck the first four curves are the
 * front of the mass; on the ridge of the shoulder they go behind it, and from there on they lie
 * inside the mass, under what comes down from the crown (the fifth curve, its outline, and the last
 * three, round to the middle). The outline is 100 mm from the middle beside the neck and 124 where
 * the hair lies on the ridge of the shoulder, and comes in again below that. The ends run together
 * to a point a little to her right of the middle, some 400 mm under the chin.
 */
const RIGHT_BACK: Style = {
  kind: 'back',
  as: [-2, -1.5, -1, -0.5, 0, 1, 2, 3],
  runs: [
    [[1.5, 177, 83.5], [10, 185, 88.5], [23.5, 186, 90], [34, 179.5, 90], [42, 168, 90], [53, 155, 84], [63.5, 142, 66], [72, 129.5, 43], [80, 123, 13], [84, 117, -12], [84, 90, -38], [75, 38, -46], [68, 0, -50], [72, -42, -84], [74, -86, -104], [72, -132, -117], [68, -184, -120], [58, -250, -119], [40, -330, -116], [26, -400, -114]],
    [[1.5, 200, 62], [10, 210.5, 64], [23, 212.5, 64.5], [37.5, 205, 65], [51.5, 193, 65], [63.5, 179.5, 61.5], [73.5, 165, 50.5], [81, 150, 33], [87, 136, 9], [92, 124, -18], [93, 95, -43], [81, 44, -52], [77.5, 0, -54], [83, -42, -84], [88.5, -86, -105], [79, -132, -116], [72, -184, -120], [62.5, -250, -119], [44.5, -330, -116], [28, -402, -114]],
    [[1.5, 213.5, 40], [8, 226, 41], [19.5, 230, 39.5], [37, 222.5, 38.5], [55, 209, 38], [70.5, 192, 34], [83, 172.5, 26], [91, 155, 13], [96.5, 139.5, -3], [99.5, 127, -22], [104.5, 92.5, -44], [87.5, 42, -53.5], [86, 0, -57.5], [92, -42, -84], [100.5, -86, -105], [85.5, -132, -116], [75.5, -184, -120], [67, -250, -119], [48.5, -330, -116], [30, -404, -114]],
    [[1.5, 222.5, 19], [6, 237.5, 19.5], [17.5, 240.5, 17.5], [38.5, 232, 15.5], [58.5, 216.5, 11], [75.5, 197.5, 5], [88, 175.5, -3.5], [94, 154.5, -12], [97.5, 137, -19.5], [100, 123, -31.5], [105, 92.5, -44], [93.5, 42, -55.5], [93.5, 0, -61], [100.5, -42, -85.5], [112.5, -86, -105], [92, -132, -116], [79, -184, -120], [71.5, -250, -119], [59, -330, -116], [33, -406, -114]],
    [[1.5, 227.5, 1], [3.5, 244, 0.5], [14.5, 245, -1.5], [38, 236.5, -6], [59.5, 219.5, -12.5], [77, 199, -19.5], [88, 175, -27], [92, 154, -33], [95, 135.5, -39], [98, 118.5, -45], [102, 94, -51], [98, 42, -62], [100, 0, -69.5], [108, -42, -91], [124, -86, -108], [98, -132, -120], [82, -184, -122], [76, -250, -121], [66, -330, -118], [36, -408, -116]],
    [[1.5, 227.5, -2], [4, 245, -5], [13, 246, -16.5], [32.5, 237, -35], [50.5, 220, -50], [64, 198.5, -62.5], [71.5, 173.5, -70], [75, 149.5, -72.5], [79.5, 128.5, -75.5], [85, 107.5, -79], [88, 80.5, -82.5], [81, 38, -92], [82.5, 0, -99.5], [87, -42, -114.5], [100.5, -86, -130], [79, -132, -138], [66, -184, -139], [62, -250, -135], [54, -330, -129], [30, -412, -124]],
    [[1, 227.5, -3], [2.5, 245, -8], [7, 246.5, -21], [18, 239.5, -43.5], [30.5, 223, -63.5], [39, 201.5, -79.5], [44.5, 175.5, -91], [47.5, 150, -95], [52, 125, -99], [55, 99, -102], [56, 72, -104], [42.5, 36, -110], [43, 0, -116], [45, -42, -124], [51, -86, -136], [41, -132, -142], [34.5, -184, -143], [32.5, -250, -139], [28, -330, -133], [22, -416, -127]],
    [[0, 227.5, -4], [0, 245.5, -9], [0, 247, -21], [0, 241, -45], [0, 225, -67], [0, 202.5, -84], [0, 176.5, -97.5], [0, 151, -102.5], [0, 125, -103.5], [0, 99, -103], [0, 70, -104.5], [0, 35, -110], [0, -2, -118], [0, -42, -125], [0, -86, -137], [0, -132, -143], [0, -184, -144], [1.5, -250, -140], [5, -330, -134], [12, -410, -128]],
  ],
  to: [[22, 173.5, 82], [42, 166, 71], [62, 148, 48], [75, 121, 5], [70, 107, -27], [51, 66, -46], [27, 52, -63], [0, 51, -71]],
};
/** the rows of those sheets: as of the first hairstyle, over as many curves as each has */
const LONG: { front: Row[]; back: Row[]; strip: Row[] } = {
  front: [
    { count: 30, u: [0, 7.3], v: [-0.012, 0.10], wide: 0.010, locks: 9, hairs: 15, thick: 1, keep: 0.94 },
    { count: 25, u: [0, 7.3], v: [0.04, 0.32], wide: 0.011, locks: 9, hairs: 14, thick: 1.1, keep: 0.9 },
    { count: 27, u: [0, 7.25], v: [0.3, 0.65], wide: 0.013, locks: 9, hairs: 10, thick: 1.9, keep: 0.45 },
    { count: 27, u: [0, 7.25], v: [0.6, 1], wide: 0.014, locks: 9, hairs: 9, thick: 2.2, keep: 0.3 },
    // (beside the neck, where the layers lie far apart)
    { count: 8, u: [0, 1.6], v: [0.45, 1], wide: 0.0095, locks: 7, hairs: 8, thick: 1, keep: 0.8 },
    { count: 20, u: [0.4, 7.1], v: [0, 0.10], wide: 0.004, locks: 2, hairs: 13, thick: 0.6, keep: 0.95, off: 0.022, thin: true },
    { count: 18, u: [0.2, 7.1], v: [0, 0.10], wide: 0.004, locks: 2, hairs: 12, thick: 0.6, keep: 0.95, ends: [9, 16], off: 0.006, thin: true },
    { count: 4, u: [0.05, 2.2], v: [0, 0.10], wide: 0.011, locks: 8, hairs: 14, thick: 1, keep: 0.94, ends: [18.2, 19] },
    { count: 10, u: [0.15, 2.6], v: [0.8, 1], wide: 0.010, locks: 9, hairs: 10, thick: 2.2, keep: 0.3, fills: true },
  ],
  back: [
    { count: 30, u: [0, 7.3], v: [-0.012, 0.09], wide: 0.013, locks: 10, hairs: 12, thick: 1.12, keep: 0.94 },
    { count: 26, u: [0, 7.3], v: [0.05, 0.28], wide: 0.014, locks: 9, hairs: 11, thick: 1.15, keep: 0.9 },
    { count: 28, u: [0, 7.3], v: [0.25, 0.6], wide: 0.014, locks: 9, hairs: 10, thick: 2.5, keep: 0.45 },
    { count: 27, u: [0, 7.3], v: [0.55, 1], wide: 0.014, locks: 9, hairs: 9, thick: 2.7, keep: 0.3 },
    { count: 20, u: [0.2, 7], v: [0, 0.09], wide: 0.004, locks: 2, hairs: 12, thick: 0.6, keep: 0.95, off: 0.020, thin: true },
    { count: 20, u: [0.2, 7.1], v: [0, 0.09], wide: 0.004, locks: 2, hairs: 11, thick: 0.6, keep: 0.95, ends: [9, 16], off: 0.006, thin: true },
    // (behind the shoulder blades, where the bundles draw apart: under the gaps between them, or the cloth shows there in slits)
    { count: 12, u: [4.1, 6.8], v: [0.4, 0.9], wide: 0.015, locks: 8, hairs: 8, thick: 2.6, keep: 0.3, ends: [16, 17.5] },
  ],
  strip: [
    { count: 9, u: [0.05, 2.3], v: [-0.012, 0.09], wide: 0.013, locks: 10, hairs: 12, thick: 1.12, keep: 0.94 },
    { count: 8, u: [0.05, 2.3], v: [0.05, 0.28], wide: 0.014, locks: 9, hairs: 11, thick: 1.15, keep: 0.9 },
    { count: 9, u: [0.05, 2.3], v: [0.25, 0.6], wide: 0.014, locks: 9, hairs: 10, thick: 2.5, keep: 0.45 },
    { count: 9, u: [0.05, 2.3], v: [0.55, 1], wide: 0.014, locks: 9, hairs: 9, thick: 2.7, keep: 0.3 },
    { count: 6, u: [0.1, 2.1], v: [0, 0.09], wide: 0.004, locks: 2, hairs: 12, thick: 0.6, keep: 0.95, off: 0.020, thin: true },
    { count: 6, u: [0.1, 2.1], v: [0, 0.09], wide: 0.004, locks: 2, hairs: 11, thick: 0.6, keep: 0.95, ends: [9, 16], off: 0.006, thin: true },
    { count: 4, u: [0.1, 1.9], v: [0.4, 0.9], wide: 0.015, locks: 8, hairs: 8, thick: 2.6, keep: 0.3, ends: [16, 17.5] },
  ],
};
/**
 * Before the forehead: no bangs. The thick hair falls from the parting aside over the corners of the forehead, and
 * what is left open between is an arch: 20 mm to either side under the hairline, 45 at half its height, 50 beside the
 * brows. Along the edge of that arch one thin lock hangs on each side, out of the hair and down before the forehead:
 * on her right it turns in at the end, toward the inner end of the brow; on her left it is shorter and turns out.
 * Behind them hang fine hairs that the skin is seen through, and beside the cheeks a few thin strands, to the jaw.
 * (Each curve keeps before the face as headModel.ts has it: the locks 9 mm at the most, the rest 5 to 7.)
 */
const FOREHEAD: Wisps[] = [
  { a: [[21, 170, 87.8], [26, 164.5, 91.5], [28.5, 157, 95], [28.5, 149.5, 97.3], [26, 142.5, 99], [21.5, 136, 100.5], [16.5, 130.5, 101.4], [12.5, 126, 101], [10.5, 121.5, 99.9]], b: [[23.5, 171, 85.1], [28.5, 165.5, 88.6], [31, 157.5, 92.4], [31, 149.5, 94.9], [28.5, 142, 96.9], [24, 135, 98.7], [19, 129, 99.8], [15, 124, 99.4], [13, 119.5, 98.7]], count: 1, hairs: [9, 15], cut: 0.9, astray: 1, wave: 1.5, sway: 1.5, curl: 2, dark: true, tight: 0.55, open: 1, only: -1 },
  { a: [[21, 170.5, 87.5], [25.5, 165, 91.5], [28.5, 158, 94.6], [30, 150.5, 96.4], [31, 143.5, 96.4], [32, 137, 95.5], [33.5, 131.5, 94.1], [35.5, 127.5, 92.7], [38, 125.5, 91.3]], b: [[23.5, 171.5, 84.8], [28, 166, 88.6], [31, 158.5, 92], [32.5, 150.5, 93.9], [33.5, 143, 94], [34.5, 136, 93.1], [36.5, 130, 91.4], [39, 126.5, 89.6], [42, 125, 87.6]], count: 1, hairs: [8, 13], cut: 0.88, astray: 1, wave: 1.5, sway: 1.5, curl: 3, dark: true, tight: 0.55, open: 1.2, only: 1 },
  // the fine hairs behind them, between the lock and the thick hair: each of its own length, and their ends curl
  { a: [[18, 172, 85.4], [22, 166, 89.9], [24.5, 158, 94.1], [25.5, 149, 96.3], [26, 141, 97.2], [26.5, 133, 97.2], [27, 126, 96.6], [27.5, 120, 94.8]], b: [[40, 163, 77.5], [43, 157, 79.1], [45, 150, 80.8], [46.5, 143, 81.6], [47.5, 136, 81.8], [48.5, 129, 81.1], [49.5, 122, 81.2], [50, 116, 81.6]], count: 9, hairs: [2, 4], cut: 0.45, astray: 2.5, wave: 2, sway: 2, curl: 4, open: 1 },
  // along the edge of the thick hair beside the temple and the cheek, to the jaw: thin strands that lie on the cheekbone behind the corner of
  // the eye (seen from the side they leave the eye free), and hang plumb from there
  { a: [[33, 168, 83.5], [40, 160, 83.2], [45, 149, 82.6], [49.5, 137, 79.6], [53, 124, 76.8], [55.5, 111, 73.8], [57, 98, 64.9], [57.5, 85, 66.5], [57, 72, 63], [56, 59, 60.5], [54, 46, 58], [51.5, 35, 56]], b: [[41, 164, 77.9], [47, 155, 76.6], [51.5, 143, 75.7], [55, 131, 73], [58, 118, 69.4], [60, 105, 63.6], [61, 92, 61.3], [61.5, 79, 59], [61, 66, 57.5], [60, 53, 56], [58, 40, 54.5], [55.5, 29, 53]], count: 4, hairs: [5, 14], cut: 0.55, astray: 2.5, wave: 3.5, sway: 3, flick: 2, dark: true, tight: 0.7, open: 0.9 },
  // and single hairs over the forehead under the hairline, each of its own length
  { a: [[5, 178, 85], [10, 176, 88], [13, 166, 93], [16, 153, 97], [23, 141, 96.5], [32, 131, 93], [40, 126, 88]], b: [[14, 178, 85], [20, 175, 87.5], [26, 164, 90.5], [31, 150, 92], [38, 137, 89], [46, 126, 84], [54, 118, 76.5]], count: 24, hairs: [1, 4], cut: 0.45, astray: 4, curl: 4 },
];
/**
 * Where the hair is taken back behind the ear (on her right): long strands that hang before the ear, each of its own
 * length; and short ones from the hairline of the temple down over the top of the ear and before it. Without them the
 * hair that is taken back has an edge there as drawn with a comb, and the whole ear stands bare under it.
 */
const TUCKED: Wisps[] = [
  { a: [[63, 138, 58], [67, 124, 48], [70.5, 110, 40], [73, 96, 33], [74, 82, 28], [73.5, 68, 26], [72, 54, 26], [69, 40, 28], [66, 28, 31]], b: [[68, 134, 45], [72.5, 120, 36], [76, 106, 27], [77.5, 92, 20], [77.5, 78, 16], [76.5, 64, 14.5], [74.5, 50, 15], [72, 37, 18], [69, 26, 22]], count: 7, hairs: [8, 20], cut: 0.4, astray: 4, wave: 4, sway: 5, dark: true, tight: 0.8, open: 1.2, only: -1 },
  { a: [[70, 143, 42], [74.5, 132, 30], [76, 121, 19], [77.5, 111, 9], [76, 100, 6], [74, 89, 6], [72.5, 78, 8], [69, 67, 11], [65, 56, 14]], b: [[72, 138, 30], [76, 127, 18], [78, 117, 7], [82, 108, -3], [84, 99, -6], [84, 90, -6], [82, 81, -4], [77, 71, 0], [72, 61, 5]], count: 9, hairs: [6, 18], cut: 0.35, astray: 3, wave: 3, sway: 2.5, dark: true, tight: 0.8, open: 1, only: -1 },
];
const FRINGE: Wisps[] = [...FOREHEAD, ...TUCKED];
/**
 * At the nape on her left, where the long hair is taken forward over the shoulder and the neck would be bare under
 * it: what was too short to go along. It hangs down the back and the side of the neck in thin strands, each as far
 * as it is long, the longest to the ridge of the shoulder; between them the skin is seen.
 */
const NAPE: Wisps[] = [
  { a: [[24, 58, -70], [25, 40, -69], [26, 20, -71], [27, 0, -74], [30, -20, -82], [34, -40, -92], [37, -62, -99]], b: [[51, 58, -36], [46, 40, -33], [45, 20, -33], [46, 0, -33], [54, -20, -38], [72, -34, -50], [86, -44, -60]], count: 8, hairs: [6, 18], cut: 0.5, astray: 4, wave: 3.5, sway: 2, dark: true, lies: true, tight: 0.7, open: 0.8, only: 1 },
  { a: [[24, 58, -70], [25, 40, -69], [26, 20, -71], [27, 0, -74], [30, -20, -82], [34, -40, -92], [37, -62, -99]], b: [[51, 58, -36], [46, 40, -33], [45, 20, -33], [46, 0, -33], [54, -20, -38], [72, -34, -50], [86, -44, -60]], count: 16, hairs: [4, 16], cut: 0.4, astray: 5, wave: 3, sway: 2, lies: true, open: 1.5, only: 1 },
];
const SHOULDER: Hairdo = {
  long: [[{ style: LEFT_FRONT, rows: LONG.front }, { style: LEFT_BACK, rows: LONG.strip }], [{ style: RIGHT_BACK, rows: LONG.back }]],
  bangs: [[], []],
  wisps: [...FRINGE, ...NAPE],
  wild: { more: 200, lift: 1.7 },
};

// ---- parted in the middle, behind both ears, and all of it down the back ----------------

/**
 * Both sides as her right side above: behind the ear and the shoulder. There the ends run to a
 * point beside the middle; here the two halves meet in it, and their last curves come back to it
 * (the further from the outline, the more).
 */
const BEHIND: Style = {
  ...RIGHT_BACK,
  runs: RIGHT_BACK.runs.map((run, c) => run.map(([x, y, z], j) => [x - (c > 4 ? ((c - 4) / 3) * RIGHT_BACK.runs[7][j][0] : 0), y, z])),
  // (no two sides of a head hang alike: on her left it lies a finger's breadth further out over the shoulder, and ends a little higher)
  lean: (p, side, u, j) => { if (side > 0) { p[0] += 0.008 * S * ss(12, 14, j) * (1 - ss(15, 18, j)) * ss(2.5, 4, u) * (1 - ss(5, 6.5, u)); p[1] += 0.010 * S * ss(16, 19, j); } },
};
const DOWN_THE_BACK: Hairdo = {
  long: [[{ style: BEHIND, rows: LONG.back }], [{ style: BEHIND, rows: LONG.back }]],
  bangs: [[], []],
  // (the few that hang before the ear do so on both sides)
  wisps: [...FOREHEAD, ...TUCKED.map(({ only: _, ...w }) => w)],
  wild: { more: 200, lift: 1.7 },
};

/** the hairstyles by their names, the one she wears unless another is asked for first */
export const HAIRDOS: Record<string, Hairdo> = { shoulder: SHOULDER, back: DOWN_THE_BACK, curtain: CURTAIN };
/** and what they are called where one chooses among them */
export const HAIRDO_NAMES: { id: string; name: string }[] = [{ id: 'shoulder', name: '侧披' }, { id: 'back', name: '披背' }, { id: 'curtain', name: '刘海' }];

/** whether there is a hairstyle of that name */
export const isHairdo = (id: string): boolean => Object.prototype.hasOwnProperty.call(HAIRDOS, id);

/** the name of the hairstyle she wears: as the address of the page says (?hair=), or as a worker is told (partWorker.ts) */
export function pickHairdo(): string {
  const g = globalThis as { __LONGING_HAIR__?: string; document?: unknown; name?: string; location?: { search?: string } };
  const search = g.document ? g.location?.search : g.name ?? g.location?.search;
  const named = g.__LONGING_HAIR__ ?? (search ? new URLSearchParams(search).get('hair') : null);
  // (one of those that are kept, by a name of its own: an address may say anything)
  if (named && isHairdo(named)) return named;
  // (else the one of who stands there: body/characters.ts)
  const hers = pickCharacter().hair;
  return isHairdo(hers) ? hers : Object.keys(HAIRDOS)[0];
}
