// Where the lamps of the studio stand, in the order they are put into the scene: the key, the
// fill card at the front right, and the rims behind at the right and the left.

export const LAMP_AT = { key: [-1.5, 2.9, 3.0], fill: [2.6, 1.0, 2.0], rim: [2.2, 1.6, -2.6], rimLeft: [-2.6, 1.2, -2.0] } as const;
/** and what all of them are turned to */
export const LAMP_TO = [0, 0.6, 0] as const;

/** the way to each of them */
export const towardLamps = (): number[][] => Object.values(LAMP_AT).map((p) => {
  const d = p.map((v, k) => v - LAMP_TO[k]), l = Math.hypot(d[0], d[1], d[2]);
  return d.map((v) => v / l);
});
