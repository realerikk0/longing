// Carry both slopes from the rest surface to the posed surface by the rotation in the
// polar decomposition of the deformation gradient J. Screen x gives a convenient first
// axis in the rest plane, but following its image would turn the grain with the camera
// wherever the two principal stretches differ.
export const SKIN_DEFORM = /* glsl */ `
  vec3 rX = dFdx(vRest), rY = dFdy(vRest);
  vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition);
  vec3 rZ = cross(rX, rY), sZ = cross(sX, sY);
  float rArea = length(rZ), sArea = length(sZ);
  vec3 e1 = rX * inversesqrt(max(dot(rX, rX), 1e-24));
  vec3 e2 = cross(rZ / max(rArea, 1e-15), e1);
  vec3 face = sZ / max(sArea, 1e-15);

  // rX = a e1, rY = b e1 + d e2. The closest rotation sends e1 along
  // J e1 - face x J e2. Multiply through by a*d to avoid inverting a thin triangle.
  float a = dot(rX, e1), b = dot(rY, e1), d = dot(rY, e2);
  vec3 turn = d * sX + cross(face, b * sX - a * sY);
  vec3 E1 = turn * inversesqrt(max(dot(turn, turn), 1e-30));
  vec3 E2 = cross(face, E1);

  // Fade the relief on nearly singular footprints. The area divided by the sum of
  // squared lengths tends to zero on a sliver and stays unchanged on zooming in.
  float rShape = rArea / max(dot(rX, rX) + dot(rY, rY), 1e-10);
  float sShape = sArea / max(dot(sX, sX) + dot(sY, sY), 1e-10);
  float valid = smoothstep(0.0001, 0.001, min(rShape, sShape));
  float taut = sArea / max(rArea, 1e-15);
  float strength = uRelief * valid * clamp(inversesqrt(max(taut, 1e-6)), 0.6, 1.0);
  float keep = strength * skDeep;
  // Compression deepens existing folds a little, without steepening every pore.
  float folds = 1.0 + 0.18 * (1.0 - smoothstep(0.25, 1.0, taut));
  vec3 gMicro = keep * (dot(skGrad, e1) * E1 + dot(skGrad, e2) * E2);
  vec3 gMeso = strength * folds * (dot(skGradM, e1) * E1 + dot(skGradM, e2) * E2);
`;
