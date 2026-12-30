// What the workers can make (prebuilt.ts): each of these is the same call the page would make itself.

import { FACE_LIGHT, towardLamps } from '../render/lamps';
import { hairNet, makeHair } from './hairStrands';
import { occluderNet } from './occluder';
import type { PartName } from './prebuilt';
import { makeSash } from './sash';
import type { NetMesh } from './surfaceNets';
import { Skinned } from './upperBody';
import { makeTop, skinPart, underNet } from './upperMesh';

/** a mesh with the bones its vertices follow */
const bound = (net: NetMesh): NetMesh => { const s = new Skinned(net); return { ...net, bones: { wIdx: s.wIdx, wVal: s.wVal, arm: s.arm } }; };

/** `apart`: another worker sees to the mesh of the hair's mass; if not, the hair brings its own */
export const MAKE: Record<PartName, (apart?: boolean) => unknown> = {
  hair: (apart = true) => { const made = makeHair(towardLamps(), FACE_LIGHT); return apart ? made : { ...made, net: hairNet(made.locks) }; },
  'hair.net': () => hairNet(),
  'skin.head': () => bound(skinPart('head')),
  'skin.chest': () => bound(skinPart('chest')),
  'skin.hands': () => bound(skinPart('hands')),
  under: () => bound(underNet()),
  top: () => { const t = makeTop(); return { net: bound(t.net), open: t.open }; },
  sash: () => makeSash(),
  occluder: () => bound(occluderNet(true)),
};
