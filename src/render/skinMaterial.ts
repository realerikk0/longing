import * as THREE from 'three';
import { DIM, TOES } from '../body/sdf';

export const GLSL_NOISE = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y);
  float b = mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y);
  return mix(a, b, f.z);
}
float fbm3(vec3 p) {
  return vnoise(p) * 0.55 + vnoise(p * 2.13 + 7.1) * 0.3 + vnoise(p * 4.7 + 3.3) * 0.15;
}
`;

const f = (v: number) => v.toFixed(4);
const NAILS = TOES.map((t) => {
  const a = 0.66 * t.rt, b = 0.8 * t.rt;
  return `  {
    vec2 dn = vec2((rp.x - sx * ${f(t.tx)}) / ${f(a)}, (rp.z - ${f(t.tz + 0.14 * t.rt)}) / ${f(b)});
    float m = (1.0 - smoothstep(0.82, 1.0, length(dn))) * smoothstep(${f(t.ty + 0.3 * t.rt)}, ${f(t.ty + 0.5 * t.rt)}, rp.y);
    nail = max(nail, m);
    nailEdge = max(nailEdge, m * smoothstep(0.5, 0.9, dn.y));
  }`;
}).join('\n');
// the creases between neighbouring toes, as lines in the rest pose: light does not reach into them
const CREASES = [0, 1, 2, 3].map((k) => {
  const a = TOES[k], b = TOES[k + 1];
  const at = (t: typeof a, z: number) => {
    const u = Math.min(1, Math.max(0, (z - t.bz) / (t.tz - t.bz)));
    return [t.bx + u * (t.tx - t.bx), t.rb + u * (t.rt - t.rb)];
  };
  const line = (z: number) => {
    const [xa, ra] = at(a, z), [xb, rb] = at(b, z);
    return xa + ((xb - xa) * ra) / (ra + rb);
  };
  const z0 = Math.max(a.zs, b.zs) + 0.008, z1 = Math.min(a.tz + a.rt, b.tz + b.rt);
  return `  {
    float dc = abs(rp.x * sx - mix(${f(line(z0))}, ${f(line(z1))}, clamp((rp.z - ${f(z0)}) / ${f(z1 - z0)}, 0.0, 1.0)));
    float run = smoothstep(${f(z0 - 0.004)}, ${f(z0 + 0.014)}, rp.z) * (1.0 - smoothstep(${f(z1 - 0.001)}, ${f(z1 + 0.002)}, rp.z));
    crease = max(crease, (1.0 - smoothstep(0.0001, 0.002, dc)) * run);
  }`;
}).join('\n');
const SKIN_COLOR = /* glsl */ `
{
  vec3 rp = vRest;
  float sx = sign(rp.x);
  // flush on knees, ankles, heels and toes
  vec3 dk = (rp - vec3(sx * ${f(DIM.KNEE[0] + 0.004)}, ${f(DIM.KNEE[1] - 0.003)}, 0.048)) * vec3(17.0, 13.0, 20.0);
  float blush = 0.55 * exp(-dot(dk, dk));
  vec3 dh = (rp - vec3(sx * ${f(DIM.ANKLE[0] + 0.002)}, 0.028, ${f(DIM.ANKLE[2] - 0.036)})) * vec3(20.0, 20.0, 20.0);
  blush += 0.5 * exp(-dot(dh, dh));
  blush += 0.45 * smoothstep(${f(DIM.ANKLE[2] + 0.125)}, ${f(DIM.ANKLE[2] + 0.18)}, rp.z) * step(rp.y, 0.05);
  vec3 de = (rp - vec3(sx * ${f(DIM.ANKLE[0])}, 0.085, ${f(DIM.ANKLE[2])})) * vec3(24.0, 22.0, 24.0);
  blush += 0.22 * exp(-dot(de, de));
  float crease = 0.0;
${CREASES}
  skinOcc = 1.0 - 0.5 * crease * step(rp.y, 0.034);
  // toenails: a smoother, paler plate on top of every toe tip
  float nail = 0.0, nailEdge = 0.0;
${NAILS}
  float mott = fbm3(rp * 46.0);
  float mott2 = fbm3(rp * 13.0 + 4.0);
  vec3 c = diffuseColor.rgb;
  c *= mix(vec3(1.0), vec3(1.0, 0.8, 0.775), clamp(blush, 0.0, 1.0));
  c *= 1.0 + (mott - 0.5) * 0.07;
  c *= mix(vec3(1.0), vec3(1.02, 0.955, 0.94), mott2 * 0.6);
  c = mix(c, c * vec3(1.03, 0.9, 0.89) + 0.025, nail * 0.8);
  c = mix(c, vec3(0.93, 0.86, 0.82), nail * nailEdge * 0.55);
  diffuseColor.rgb = c;
  roughnessMod = (mott - 0.5) * 0.12 - 0.24 * nail;
}
`;

// the floor hides the room from whatever faces it: no sky light or reflections under the foot
const FLOOR_SHADE = /* glsl */ `
{
  vec3 wn = inverseTransformDirection(normal, viewMatrix);
  float nearFloor = 1.0 - smoothstep(0.0, 0.04, vFloorY);
  float occ = 1.0 - 0.9 * nearFloor * clamp(0.45 - 0.9 * wn.y, 0.0, 1.0);
  reflectedLight.indirectSpecular *= occ * occ * skinOcc * skinOcc;
  reflectedLight.directSpecular *= occ * skinOcc * skinOcc;
  reflectedLight.indirectDiffuse *= mix(1.0, occ, 0.75) * skinOcc;
  reflectedLight.directDiffuse *= mix(1.0, occ, 0.4) * skinOcc;
}
`;

/** skin: per-channel wrapped diffuse as a cheap subsurface term, procedural tone variation */
export function makeSkinMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#eac4ae'),
    roughness: 0.5,
    metalness: 0,
    sheen: 0.4,
    sheenRoughness: 0.5,
    sheenColor: new THREE.Color(0.5, 0.2, 0.14),
    specularIntensity: 0.5,
    envMapIntensity: 0.9,
  });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aRest;\nvarying vec3 vRest;\nvarying float vFloorY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest;\nvFloorY = (modelMatrix * vec4(transformed, 1.0)).y;');
    // Light wraps a little way past the terminator, red furthest. Only the diffuse term gets it:
    // highlights and sheen keep the plain cosine, or they flare up along edges turned from the light.
    const swap = (src: string, from: string, to: string) => {
      if (!src.includes(from)) throw new Error('skin shader: three.js chunk changed: ' + from);
      return src.replace(from, to);
    };
    let lights = THREE.ShaderChunk.lights_physical_pars_fragment;
    lights = swap(lights, 'vec3 irradiance = dotNL * directLight.color;',
      `vec3 irradiance = dotNL * directLight.color;
	vec3 wrapW = vec3(0.42, 0.17, 0.09);
	vec3 skinWrap = directLight.color * clamp((dot(geometryNormal, directLight.direction) + wrapW) / (1.0 + wrapW), 0.0, 1.0);`);
    lights = swap(lights, 'irradiance *= sheenEnergyComp;', 'irradiance *= sheenEnergyComp;\n\t\tskinWrap *= sheenEnergyComp;');
    lights = swap(lights, 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );',
      'reflectedLight.directDiffuse += skinWrap * diffuseBRDF * ( 1.0 - F );');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nvarying float vFloorY;\nfloat roughnessMod = 0.0;\nfloat skinOcc = 1.0;\n' + GLSL_NOISE)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + FLOOR_SHADE)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + SKIN_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + roughnessMod, 0.2, 1.0);')
      .replace('#include <lights_physical_pars_fragment>', lights);
  };
  m.customProgramCacheKey = () => 'skin-v7';
  return m;
}
