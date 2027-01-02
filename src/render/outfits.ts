import * as THREE from 'three';

// What she can change into. The cut of the dress stays: a change of clothes is another cloth for the
// dress, its sash and her shoes, and the tights that go with them.

export interface Outfit {
  id: string;
  name: string;
  /** what the dress is seen as in the row of those to choose among */
  swatch: string;
  /** the velvet of the dress where it is seen square on, and what its pile gives back along the cloth (and how broadly) */
  dress: string;
  sheen: readonly [number, number, number];
  sheenRoughness: number;
  /** the lining inside the skirt, and the yarn ends where it is torn */
  lining: string;
  fringe: string;
  /** the satin of the sash and its bow */
  sash: string;
  /** the patent leather of the shoes */
  shoes: string;
  /** the tights that go with it (render/hosieryMaterial.ts: FABRIC_COLORS), and how thick they are */
  tights: string;
  denier: number;
}

/** (the first is what she has on when the page opens: render/topMaterial.ts VELVET, render/sash.ts, render/shoes.ts) */
export const OUTFITS: Outfit[] = [
  { id: 'noir', name: '夜礼服', swatch: '#1b1b20', dress: '#060607', sheen: [0.19, 0.19, 0.21], sheenRoughness: 0.36, lining: '#222227', fringe: '#2b2e36', sash: '#040405', shoes: '#030304', tights: 'black', denier: 50 },
  { id: 'wine', name: '酒红', swatch: '#6a1628', dress: '#2a040b', sheen: [0.42, 0.10, 0.15], sheenRoughness: 0.38, lining: '#2a1216', fringe: '#5a2530', sash: '#040405', shoes: '#030304', tights: 'black', denier: 20 },
  { id: 'navy', name: '藏青', swatch: '#1f2c58', dress: '#060a1c', sheen: [0.14, 0.19, 0.40], sheenRoughness: 0.38, lining: '#141a2c', fringe: '#2a3352', sash: '#d8d2c6', shoes: '#030304', tights: 'grey', denier: 30 },
  { id: 'emerald', name: '墨绿', swatch: '#14513c', dress: '#03170f', sheen: [0.10, 0.34, 0.24], sheenRoughness: 0.38, lining: '#10221a', fringe: '#24493a', sash: '#040405', shoes: '#030304', tights: 'nude', denier: 15 },
  { id: 'ivory', name: '月白', swatch: '#e6e0d4', dress: '#b9b1a3', sheen: [0.55, 0.53, 0.50], sheenRoughness: 0.5, lining: '#a39c90', fringe: '#d6d0c4', sash: '#1a2547', shoes: '#c9bfae', tights: 'white', denier: 40 },
  { id: 'rose', name: '樱粉', swatch: '#dba3b0', dress: '#b06a7a', sheen: [0.60, 0.42, 0.46], sheenRoughness: 0.48, lining: '#946070', fringe: '#d9a9b4', sash: '#e9e6e0', shoes: '#c9bfae', tights: 'white', denier: 20 },
];

export const isOutfit = (id: string): boolean => OUTFITS.some((o) => o.id === id);

/** the lining inside the skirt: one colour for whatever is drawn with the skirt's material (render/skirtMaterial.ts) */
export const LINING = { value: new THREE.Color(OUTFITS[0].lining) };

/** what the clothes are drawn with: the velvet of the top, the skirt and its band; the satin of the sash; the leather of the shoes; the colour of the yarn ends */
export interface Wardrobe {
  velvet: THREE.MeshPhysicalMaterial[];
  satin: THREE.MeshPhysicalMaterial[];
  leather: THREE.MeshPhysicalMaterial[];
  fringe: THREE.Color;
}

/** the clothes are of this outfit's cloth from the next picture on (the tights are the caller's: they have a hand of their own) */
export function wear(o: Outfit, w: Wardrobe) {
  for (const m of w.velvet) {
    m.color.set(o.dress);
    m.sheenColor.setRGB(...o.sheen);
    m.sheenRoughness = o.sheenRoughness;
  }
  for (const m of w.satin) m.color.set(o.sash);
  for (const m of w.leather) m.color.set(o.shoes);
  LINING.value.set(o.lining);
  w.fringe.set(o.fringe);
}
