// What the workers can make (prebuilt.ts): each of these is the same call the page would make itself.

import { towardLamps } from '../render/lamps';
import { makeHair } from './hairStrands';
import { occluderNet } from './occluder';
import type { PartName } from './prebuilt';
import type { NetMesh } from './surfaceNets';
import { Skinned } from './upperBody';
import { makeTop, skinPart, underNet } from './upperMesh';

/** a mesh with the bones its vertices follow */
const bound = (net: NetMesh): NetMesh => { const s = new Skinned(net); return { ...net, bones: { wIdx: s.wIdx, wVal: s.wVal, arm: s.arm } }; };

export const MAKE: Record<PartName, () => unknown> = {
  hair: () => makeHair(towardLamps()),
  'skin.face': () => bound(skinPart('face')),
  'skin.back': () => bound(skinPart('back')),
  'skin.hands': () => bound(skinPart('hands')),
  under: () => bound(underNet()),
  top: () => { const t = makeTop(); return { net: bound(t.net), open: t.open }; },
  occluder: () => bound(occluderNet(true)),
};
