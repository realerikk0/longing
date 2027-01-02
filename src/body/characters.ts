// Who stands in the studio. There is one figure, made by rule from a handful of numbers (figure.ts): another
// character is other numbers for it (her height, the length of her legs, her build), other hair, other eyes, another
// tone of skin, and the dress she comes in. Her build is what the whole page is made from, so who she is is said in
// the address of the page (?who=), and the page is opened anew for another.

export interface Character {
  id: string;
  name: string;
  /** what of the figure is other than the default's (figure.ts: Knobs) */
  knobs: Record<string, number>;
  /** her hairstyle (hairdos.ts), the colour of her eyes (render/eyes.ts) and the outfit she comes in (render/outfits.ts) */
  hair: string;
  eyes: string;
  outfit: string;
  /** the tone of her skin, and of her hair, as so many times the default's, by colour */
  skin: readonly [number, number, number];
  hairTint: readonly [number, number, number];
}

/** (the first is who stands there when the address names nobody) */
export const CHARACTERS: Character[] = [
  { id: 'zhixia', name: '知夏', knobs: {}, hair: 'shoulder', eyes: 'brown', outfit: 'noir', skin: [1, 1, 1], hairTint: [1, 1, 1] },
  // taller and leaner, with longer legs and squarer shoulders; fair, her hair down her back
  { id: 'qinghe', name: '青禾', knobs: { stature: 1.72, leg: 1.09, shoulders: 1.07, bust: 0.25, hips: 1.03 }, hair: 'back', eyes: 'grey', outfit: 'navy', skin: [1.03, 1.0, 0.985], hairTint: [1, 1, 1] },
  // smaller and rounder; her skin a tone darker and warmer, her hair chestnut, with a fringe
  { id: 'xiaoman', name: '小满', knobs: { stature: 1.585, leg: 1.045, head: 0.985, bust: 0.75, hips: 1.09 }, hair: 'curtain', eyes: 'brown', outfit: 'rose', skin: [0.87, 0.80, 0.74], hairTint: [4.2, 2.7, 1.8] },
];

/** who the address of the page names (a worker's is its name: makeParts.ts), or the first of them */
export function pickCharacter(): Character {
  const g = globalThis as { __LONGING_WHO__?: string; document?: unknown; name?: string; location?: { search?: string } };
  const search = g.document ? g.location?.search : g.name ?? g.location?.search;
  const named = g.__LONGING_WHO__ ?? (search ? new URLSearchParams(search).get('who') : null);
  return CHARACTERS.find((c) => c.id === named) ?? CHARACTERS[0];
}
