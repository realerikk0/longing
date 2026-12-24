// The nails of the fingers, the tone of the hands, and the shade in their hollows.
//
// A vertex of a hand knows where on its finger it lies (handModel.ts, HandMesh.place): across, from the
// middle line outward in half breadths of the nail, and along, from -1 at the root of the nail to 1 at its
// free edge. Over the body's skin these two numbers are the first two of the attribute aFace, which only
// the head has another use for; off the fingers both are OFF_FINGER. So the nail is drawn between the
// vertices with a clean round edge, however coarse the mesh, and it goes with the finger. The third number
// of the attribute is how hollow the skin lies there.

import { OFF_FINGER } from '../body/handModel';
import { SLEEVE_X } from '../body/upperMesh';
import { ARM_A, JOINT } from '../body/upperShape';

const f = (v: number) => v.toFixed(4);
const vec = (v: readonly number[]) => `vec3(${v.map(f).join(', ')})`;

/**
 * The part of the colour of the skin (skinMaterial.ts) that is about the hands, before anything else is said
 * of a place.
 *
 * The hand sees as much of the sun as the face, and what the clothes cover sees none: over the lower half
 * of the forearm the tone goes over into one with which the hands are as light in the picture as the face
 * (the middle of all its points at L 67 from before and 60 from three quarters, theirs within 3 of it).
 *
 * Where a nail is it adds to nail (the plate: rosier and smoother than the skin, with a soft shine), nailEdge
 * (its free edge, pale), nailMoon (what is paler at its root) and nailFold (the fold of skin it is set in),
 * as the toenails do. The nails are short and oval: the sides run nearly level and turn in toward both
 * ends, the root is a flat arc. The free edge is a narrow crescent, a twelfth of the length in the
 * middle and more toward the corners. The half moon is a trace; the whole plate is a little paler than that
 * of a toe, which is seen through more horn.
 */
export const HAND_COLOR = /* glsl */ `
  if (abs(rp.x) > ${f(SLEEVE_X)}) {
    float past = dot(vec3(abs(rp.x), rp.yz) - ${vec(JOINT.wrist)}, ${vec(ARM_A)});
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.625, 0.62, 0.635), smoothstep(-0.18, 0.0, past));
  }
  float soft = max(length(fwidth(vFace.xy)), 0.05);
  if (vFace.x < 1.7 && abs(vFace.y) < 1.7) {
    vec2 n = vFace.xy;
    float far = pow(pow(abs(n.x), 2.4) + pow(abs(n.y), n.y > 0.0 ? 2.1 : 2.3), 0.43);
    float m = 1.0 - smoothstep(1.0 - soft, 1.0 + 0.4 * soft, far);
    nail = max(nail, m);
    nailEdge = max(nailEdge, m * smoothstep(-0.05, 0.05, n.y - 0.84 + 0.22 * n.x * n.x));
    nailMoon = max(nailMoon, m * (0.55 + 0.30 * (1.0 - smoothstep(0.40, 0.62, length(vec2(n.x * 0.75, n.y + 1.08))))));
    // (the fold is deepest along the sides, a soft line at the root, and past the free edge there is none)
    nailFold = max(nailFold, mix(0.45, 0.28, (1.0 - smoothstep(-0.8, -0.3, n.y))) * smoothstep(0.93, 1.02, far) * (1.0 - smoothstep(1.04, 1.32, far)) * (1.0 - smoothstep(0.25, 0.75, n.y)));
  }
`;

/**
 * How much of the light of the room gets into the hollows of the hands: between the tendons, between the
 * knuckles and at the roots of the fingers. They are two to four millimetres across and half a millimetre
 * deep, too small for the coarse shape that the rays and the shade of the clothes go by.
 */
export const HAND_HOLLOW = /* glsl */ `(1.0 - 0.32 * max(vFace.z, 0.0))`;

/**
 * What hides the room from the inside of a hand is not black: it is the hand itself, and beside it the skirt
 * and the thigh, which the lamps light. Of what they throw back the rays know only what comes from skin.
 * So a place gets a little light for all that is hidden from it, nearly without colour (dark skin turns
 * orange in the toning of the picture as it is): the palm, which no lamp reaches, is then at L 20, and not at 5.
 * Over the lower half of the forearm it comes on, as the tone of the hands does: with the top off there is
 * skin from there up, and an edge of light would run across it.
 */
export const HAND_LEE = /* glsl */ `
  if (abs(vRest.x) > ${f(SLEEVE_X)}) {
    float past = dot(vec3(abs(vRest.x), vRest.yz) - ${vec(JOINT.wrist)}, ${vec(ARM_A)});
    reflectedLight.indirectDiffuse += smoothstep(-0.18, 0.0, past) * (1.0 - clamp(sky, 0.0, 1.0)) * vec3(0.52, 0.53, 0.57) * BRDF_Lambert(material.diffuseColor);
  }
`;

/**
 * Puts what is known of each vertex of the hands (HandMesh.place) into aFace, and OFF_FINGER for every other
 * vertex: the hands are the last of the whole skin, which ends at vertex `end`.
 */
export function placeHands(place: Float32Array, end: number, face: Float32Array) {
  for (let v = 0; v < face.length; v += 4) face[v] = face[v + 1] = OFF_FINGER;
  for (let v = 0, o = (end - place.length / 3) * 4; v < place.length; v += 3, o += 4) for (let k = 0; k < 3; k++) face[o + k] = place[v + k];
}
