import * as THREE from 'three';
import type { Skeleton } from '../body/skeleton';
import { DIM } from '../body/sdf';
import { UP } from '../body/figure';
import type { Stage } from './renderer';
import type { Scene } from './scenes';

// The light of a photo studio: softboxes in a dark room, baked into the environment the
// materials reflect, plus the fit of the key light's shadow to the figure.
//
// Seen from the camera's home position the key softbox stands high at the front left, where
// the key light of the stage shines from. Two strips behind the figure draw the long
// highlights down the outlines of the legs, a panel overhead lights whatever faces up, and a
// large dim card at the front right keeps the shadow side from going black.

/** middle of the figure: the environment is what a point here sees around it */
const CENTRE = new THREE.Vector3(0, 0.6, 0);

export interface Panel {
  /** from the middle of the figure toward the panel */
  dir: [number, number, number];
  dist: number;
  w: number;
  h: number;
  /** radiance, in the units of a light's intensity */
  power: number;
  tint: [number, number, number];
}

export const PANELS: Record<string, Panel> = {
  key: { dir: [-1.5, 2.3, 3.0], dist: 3.2, w: 1.5, h: 2.1, power: 3.0, tint: [1, 0.985, 0.965] },
  rim: { dir: [2.2, 1.0, -2.6], dist: 3.0, w: 0.6, h: 2.4, power: 7, tint: [0.92, 0.96, 1] },
  rimLeft: { dir: [-2.6, 0.6, -2.0], dist: 3.0, w: 0.5, h: 2.2, power: 3.5, tint: [1, 0.96, 0.92] },
  top: { dir: [0, 1, 0.08], dist: 2.8, w: 2.0, h: 2.0, power: 1.4, tint: [1, 1, 1] },
  fill: { dir: [2.6, 0.4, 2.0], dist: 3.5, w: 2.4, h: 2.4, power: 1.2, tint: [1, 0.975, 0.95] },
};
/** what the walls and the floor of the room give back, and the tint of the walls */
export const ROOM = { walls: 0.09, floor: 0.03, tint: [0.5, 0.56, 0.62] as [number, number, number] };

function studioScene(): THREE.Scene {
  const scene = new THREE.Scene();
  const glow = (r: number, g: number, b: number, power: number, side: THREE.Side = THREE.DoubleSide) =>
    new THREE.MeshLambertMaterial({ color: 0x000000, emissive: new THREE.Color(r, g, b), emissiveIntensity: power, side });

  // the room: dark walls, a darker floor
  const room = new THREE.Mesh(new THREE.BoxGeometry(12, 7, 12), glow(ROOM.tint[0], ROOM.tint[1], ROOM.tint[2], ROOM.walls, THREE.BackSide));
  room.position.set(0, 3.5, 0);
  scene.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), glow(0.55, 0.57, 0.6, ROOM.floor));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.001;
  scene.add(floor);

  for (const p of Object.values(PANELS)) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.h), glow(p.tint[0], p.tint[1], p.tint[2], p.power));
    const at = panelFrame(p);
    m.position.copy(at.position);
    m.quaternion.copy(at.quaternion);
    scene.add(m);
  }
  return scene;
}

/** where a panel hangs, turned to face the middle of the figure (its width along x, its height along y) */
export function panelFrame(p: Panel): THREE.Object3D {
  const o = new THREE.Object3D();
  o.position.copy(CENTRE).addScaledVector(new THREE.Vector3(...p.dir).normalize(), p.dist);
  o.lookAt(CENTRE);
  o.updateMatrixWorld();
  return o;
}

/** metres of depth between the near and far planes of the key light's shadow */
const SHADOW_DEPTH = 7;
/** how fast a shadow softens with the distance to what casts it: the angular size of the key softbox */
const SHADOW_SOFT = 0.17;

/**
 * Shadows that are crisp where a thing touches what it shades and soft far from it, the way a
 * softbox draws them. three.js keeps the shadow map behind a comparison sampler, so the
 * distance to the caster cannot be read; it is bracketed by asking the map whether anything
 * lies more than 0, 1.2, 4, 12 and 35 cm in front of the surface. The depth compared against
 * follows the plane of the surface, so a wide filter does not shade the surface with itself.
 * A shadow is never crisper than SHADOW_CRISP metres: 1.2 mm, unless a material defines its own
 * (cloth on a coarse grid does: render/skirtMaterial.ts).
 * A material that defines SHADOW_PLANE gives the plane itself, as the slope of the map's depth
 * across the map, in shadowPlaneSlope before the lights are added up (the cloth does, from its
 * smooth normal, where the triangles of its grid do not lie in one plane). While no lamp throws
 * shadows (USE_SHADOWMAP is not defined) there is none of this, and no shadowPlaneSlope either.
 *
 * The radius of the light's shadow carries the width of the map in metres.
 */
function patchShadowFilter() {
  const src = THREE.ShaderChunk.shadowmap_pars_fragment;
  const a = src.indexOf('float getShadow( sampler2DShadow shadowMap');
  const b = src.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )');
  if (a < 0 || b < a || !src.includes('vogelDiskSample( int sampleIndex')) throw new Error('studio: the shadow filter of three.js changed');
  const f = (v: number) => v.toFixed(5);
  THREE.ShaderChunk.shadowmap_pars_fragment = src.slice(0, a) + `
#ifndef SHADOW_CRISP
#define SHADOW_CRISP 0.0012
#endif
#ifdef SHADOW_PLANE
vec2 shadowPlaneSlope = vec2( 0.0 );
#endif
float getShadow( sampler2DShadow shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {

			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
				const float toward = 1.0;
			#else
				shadowCoord.z += shadowBias;
				const float toward = - 1.0;
			#endif

			// how the depth of this surface changes across the map
			#ifdef SHADOW_PLANE
			vec2 slope = shadowPlaneSlope;
			#else
			vec3 cx = dFdx( shadowCoord.xyz ), cy = dFdy( shadowCoord.xyz );
			float det = cx.x * cy.y - cy.x * cx.y;
			vec2 slope = abs( det ) > 1e-12 ? vec2( cx.z * cy.y - cy.z * cx.y, cy.z * cx.x - cx.z * cy.x ) / det : vec2( 0.0 );
			#endif
			float perMetre = 1.0 / shadowRadius;
			float steep = length( slope ) * ${f(SHADOW_DEPTH)} * perMetre;
			slope *= min( 1.0, 3.0 / max( steep, 1e-6 ) );

			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			if ( ! ( inFrustum && shadowCoord.z <= 1.0 && shadowCoord.z >= 0.0 ) ) return 1.0;

			float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
			const float dz = toward / ${f(SHADOW_DEPTH)};
			float search = 0.045 * perMetre;
			vec4 hit = vec4( 0.0 );
			float hit4 = 0.0;
			// (the last of them is the place itself: a shadow narrower than the gaps of the
			// search is still found from inside it, where missing it would leave lit specks)
			for ( int i = 0; i < 9; i ++ ) {
				vec2 o = i < 8 ? vogelDiskSample( i, 8, phi ) * search : vec2( 0.0 );
				vec2 uv = shadowCoord.xy + o;
				float z = shadowCoord.z + dot( slope, o );
				hit += 1.0 - vec4(
					texture( shadowMap, vec3( uv, z ) ),
					texture( shadowMap, vec3( uv, z + 0.012 * dz ) ),
					texture( shadowMap, vec3( uv, z + 0.04 * dz ) ),
					texture( shadowMap, vec3( uv, z + 0.12 * dz ) ) );
				hit4 += 1.0 - texture( shadowMap, vec3( uv, z + 0.35 * dz ) );
			}
			if ( hit.x == 0.0 ) return 1.0;
			// mean distance to what stands in the light, from the share of it beyond each depth
			float far = ( 0.006 * ( hit.x + hit.y ) + 0.014 * ( hit.y + hit.z ) + 0.04 * ( hit.z + hit.w ) + 0.115 * ( hit.w + hit4 ) + 0.15 * hit4 ) / hit.x;
			float radius = clamp( ${f(SHADOW_SOFT)} * far, SHADOW_CRISP, 0.045 ) * perMetre;
			float lit = 0.0;
			for ( int i = 0; i < 20; i ++ ) {
				vec2 o = vogelDiskSample( i, 20, phi ) * radius;
				lit += texture( shadowMap, vec3( shadowCoord.xy + o, shadowCoord.z + dot( slope, o ) ) );
			}
			return mix( 1.0, lit * 0.05, shadowIntensity );

		}

	` + src.slice(b);
}

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

export class Studio {
  private oven: { pmrem: THREE.PMREMGenerator; env: THREE.Scene } | null = null;
  /** what the light of the room lies in, on the card */
  private baked: THREE.WebGLRenderTarget | null = null;
  /** the lamps (key, fill, rim, left rim) and the softboxes as the dark studio has them: every scene is told from there (render/scenes.ts) */
  private readonly lamps: { lamp: THREE.DirectionalLight; color: THREE.Color; intensity: number }[] = [];
  private readonly boxes = Object.fromEntries(Object.entries(PANELS).map(([k, p]) => [k, { power: p.power, tint: [...p.tint] }]));
  private readonly walls = { power: ROOM.walls, floor: ROOM.floor, tint: [...ROOM.tint], shadow: NaN };

  constructor(private stage: Stage) {
    patchShadowFilter();
    const { renderer, scene } = stage;
    // The browser may take the graphics card away from a page and give it back. three.js sends again what it was
    // handed, but this light was worked out on the card. (It is asked for from the first moment on: the page is
    // still waiting for its parts when somebody opens it and looks at something else. What it was being made with
    // then went with the card, too, and there is nothing left of it to free.)
    stage.canvas.addEventListener('webglcontextrestored', () => { this.oven = this.baked = null; this.light(); });
    // Exposed for skin of its measured tone, which is darker than a painted mannequin's.
    renderer.toneMappingExposure = 1.5;
    const white = new THREE.Color(1, 1, 1);
    scene.traverse((o) => {
      const l = o as THREE.DirectionalLight;
      if (!l.isDirectionalLight) return;
      // The camera is balanced for the key light: the lights keep only a hint of their tint,
      // or the tint of the key ends up as the tone of the skin.
      l.color.lerp(white, 0.75);
      // The softboxes now do part of what the plain lights did alone.
      if (l !== stage.key) l.intensity *= 0.6;
    });
    scene.traverse((o) => {
      const lamp = o as THREE.DirectionalLight;
      if (lamp.isDirectionalLight) this.lamps.push({ lamp, color: lamp.color.clone(), intensity: lamp.intensity });
    });
    stage.key.shadow.mapSize.set(2048, 2048);
    stage.key.shadow.bias = -0.00012;
    stage.key.shadow.normalBias = 0.0015;
    const sc = stage.key.shadow.camera;
    if (Math.abs(sc.far - sc.near - SHADOW_DEPTH) > 1e-6) throw new Error('studio: the depth of the key light\'s shadow changed');
  }

  /**
   * Another scene: the same lamps and softboxes where they stand, in another light, before another backdrop. The
   * lamps and the room are changed here, and the light of the room is baked again; whoever has worked something out
   * from PANELS and ROOM has to do that again (Rays.relight, BodyHair.relight).
   */
  dress(s: Scene) {
    const of = [s.key, s.fill, s.rim, s.rimLeft];
    this.lamps.forEach(({ lamp, color, intensity }, i) => {
      const [r, g, b, gain] = of[i] ?? [1, 1, 1, 1];
      lamp.color.setRGB(color.r * r, color.g * g, color.b * b);
      lamp.intensity = intensity * gain;
    });
    // (every softbox is the lamp that shines from where it hangs; the one overhead has none)
    const boxes: Record<string, readonly number[]> = { key: s.key, fill: s.fill, rim: s.rim, rimLeft: s.rimLeft, top: s.top };
    for (const [k, p] of Object.entries(PANELS)) {
      const was = this.boxes[k], [r, g, b, gain] = boxes[k] ?? [1, 1, 1, 1];
      p.power = was.power * gain;
      p.tint = [was.tint[0] * r, was.tint[1] * g, was.tint[2] * b];
    }
    const [r, g, b, gain] = s.walls;
    ROOM.walls = this.walls.power * gain;
    ROOM.floor = this.walls.floor * gain;
    ROOM.tint = [this.walls.tint[0] * r, this.walls.tint[1] * g, this.walls.tint[2] * b];
    // (how dark the shadow on the floor is in the dark studio: as the stage made it, seen the first time another is asked for)
    const floor = this.stage.floor.material;
    if (Number.isNaN(this.walls.shadow)) this.walls.shadow = floor.opacity;
    floor.opacity = this.walls.shadow * s.shadow;
    this.stage.backdrop(s.backdrop);
    if (this.baked) this.light();
  }

  /** bake the softboxes and the room, as PANELS and ROOM describe them now, into what the materials reflect */
  light(asking = false) {
    const { renderer, scene } = this.stage;
    const { pmrem, env } = (this.oven ??= { pmrem: new THREE.PMREMGenerator(renderer), env: studioScene() });
    this.baked?.dispose();
    this.baked = pmrem.fromScene(env, 0.015, 0.1, 30, { position: CENTRE });
    scene.environment = this.baked.texture;
    scene.environmentIntensity = 1;
    if (asking) return;
    this.oven = null;
    pmrem.dispose();
    env.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
  }

  /**
   * Fit the key light's shadow to the figure as it stands now: the tighter the frame, the
   * finer the shadow. The frame moves in whole texels, so the shadow does not crawl.
   * `more`: she is held up off the floor, and this of her is to be in it as well (x, y, z and how far round that,
   * four numbers each): her arms, which are not where she carries them. `whole`: and her trunk may lie any way
   * round, so that `more` has all of her but her legs. `up`: height gained in shoes when standing.
   */
  fitShadow(skel: Skeleton, more?: number[], whole = false, up = 0) {
    const key = this.stage.key, cam = key.shadow.camera;
    key.updateMatrixWorld();
    key.target.updateMatrixWorld();
    cam.position.setFromMatrixPosition(key.matrixWorld);
    _v.setFromMatrixPosition(key.target.matrixWorld);
    cam.lookAt(_v);
    cam.updateMatrixWorld();
    _m.copy(cam.matrixWorld).invert();
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    const add = (x: number, y: number, z: number, r: number) => {
      _v.set(x, y, z).applyMatrix4(_m);
      x0 = Math.min(x0, _v.x - r); x1 = Math.max(x1, _v.x + r);
      y0 = Math.min(y0, _v.y - r); y1 = Math.max(y1, _v.y + r);
    };
    // trunk and skirt, then the joints of both legs and the toes
    // (As she stands the trunk is taken to be where it is at rest: it sways by less than the frame has to spare,
    // and the frame is not to follow that. Held up, it is where the pelvis has been lifted to.)
    const px = more ? skel.pelvis.x : 0, py = more ? skel.pelvis.y : up, pz = more ? skel.pelvis.z : 0;
    if (!whole) {
      add(px, py + DIM.Y_TOP - 0.1, pz, 0.3);
      add(px, py + DIM.HIP[1] - 0.05, pz, 0.36);
      // the chest with the arms as they hang, and the head (above the waist the figure keeps to itself)
      add(px, py + UP.axilla - 0.05, pz, 0.4);
      add(px, py + DIM.HIP[1] - 0.03, pz, 0.42);
      add(px, py + UP.vertex - 0.11, pz, 0.16);
    }
    for (let i = 0; i < (more?.length ?? 0); i += 4) add(more![i], more![i + 1], more![i + 2], more![i + 3]);
    const o = skel.o, R = skel.R;
    for (let s = 0; s < 2; s++) {
      const k = (2 + s * 3) * 3, a = (3 + s * 3) * 3, f = (3 + s * 3) * 9;
      add(o[k], o[k + 1], o[k + 2], 0.13);
      add(o[a], o[a + 1], o[a + 2], 0.11);
      add(o[a] + R[f + 2] * 0.16, o[a + 1] + R[f + 5] * 0.16, o[a + 2] + R[f + 8] * 0.16, 0.07);
      add((o[k] + o[a]) / 2, (o[k + 1] + o[a + 1]) / 2, (o[k + 2] + o[a + 2]) / 2, 0.12);
    }
    // a square frame around all of it, on the grid of its own texels
    const half = Math.max(x1 - x0, y1 - y0) / 2 + 0.06;
    const size = key.shadow.mapSize.x;
    const step = Math.ceil(half / 0.05) * 0.05, texel = (2 * step) / size;
    const cx = Math.round((x0 + x1) / 2 / texel) * texel, cy = Math.round((y0 + y1) / 2 / texel) * texel;
    if (cam.left !== cx - step || cam.right !== cx + step || cam.bottom !== cy - step) {
      cam.left = cx - step; cam.right = cx + step; cam.bottom = cy - step; cam.top = cy + step;
      cam.updateProjectionMatrix();
      key.shadow.radius = 2 * step;
    }
  }
}
