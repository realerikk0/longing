import * as THREE from 'three';
import { LAMP_AT, LAMP_TO } from './lamps';

// The scene needs a colour attachment the tights and hair can blend into before
// the final tone map. Three's output pass asks for four samples (up to the GL
// limit). A renderable RGBA16F texture need not support that many samples.
export function sceneOutput(gl: WebGL2RenderingContext) {
  if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
    return { outputBufferType: THREE.UnsignedByteType, antialias: false };
  }
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
  const supports = (format: number) =>
    gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES)?.includes(samples) === true;
  return {
    outputBufferType: THREE.HalfFloatType,
    antialias: samples > 1 && supports(gl.RGBA16F) && supports(gl.DEPTH_COMPONENT24),
  };
}

// The backdrop and the grey visibility readout are specified in display sRGB.
// On the direct path Three tone maps in the material itself. In the linear
// scene pass, undo Neutral's toe and exposure so the final pass reproduces them.
export const DISPLAY_COLOR = /* glsl */ `
#ifndef TONE_MAPPING
uniform float toneMappingExposure;
#endif
vec3 displayColor(vec3 c) {
  #ifdef TONE_MAPPING
    return c;
  #else
    vec3 rgb = sRGBTransferEOTF(vec4(clamp(c, 0.0, 1.0), 1.0)).rgb;
    float lo = min(rgb.r, min(rgb.g, rgb.b));
    // Only the greys reach Neutral's shoulder. Limit white to the last 8-bit step.
    if (lo > 0.76) rgb = vec3(0.52 + 0.0576 / max(1.0 - lo, 0.004));
    float offset = lo < 0.04 ? 0.4 * sqrt(lo) - lo : 0.04;
    return (rgb + offset) / max(toneMappingExposure, 1e-4);
  #endif
}
`;

const BG_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

/** the backdrop as it is lit in the middle, half way out and at the edges (display sRGB) */
export type Backdrop = readonly [readonly number[], readonly number[], readonly number[]];
/** that of the dark studio the page opens in */
export const BACKDROP: Backdrop = [[0.455, 0.535, 0.572], [0.262, 0.345, 0.392], [0.135, 0.196, 0.243]];
const v3 = (c: readonly number[]) => `vec3(${c.map((v) => +v.toFixed(3)).map((v) => (Number.isInteger(v) ? v.toFixed(1) : String(v))).join(', ')})`;

/** the backdrop in these colours */
export const bgFrag = (of: Backdrop) => /* glsl */ `
${DISPLAY_COLOR}
varying vec2 vUv;
uniform float uAspect;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 p = vUv - vec2(0.5, 0.36);
  p.x *= mix(1.0, uAspect, 0.55);
  float r = length(p * vec2(1.0, 1.15));
  vec3 inner = ${v3(of[0])};
  vec3 mid = ${v3(of[1])};
  vec3 outer = ${v3(of[2])};
  vec3 c = mix(inner, mid, smoothstep(0.0, 0.55, r));
  c = mix(c, outer, smoothstep(0.45, 1.15, r));
  c *= 1.0 - 0.18 * smoothstep(0.55, 1.0, vUv.y);
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0 * 1.5;
  gl_FragColor = vec4(displayColor(c), 1.0);
}`;
/** the backdrop the page opens with (it shows the same until the first picture is there: #backdrop in index.html) */
export const BG_FRAG = bgFrag(BACKDROP);

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  key: THREE.DirectionalLight;
  /** the floor: it shows nothing of itself, only the shadows on it */
  floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
  readonly bg: THREE.ShaderMaterial;
  /** the scene is drawn into a picture of linear light first, and onto the canvas from there */
  private linear: boolean;
  private readonly output: ReturnType<typeof sceneOutput>;

  constructor(public canvas: HTMLCanvasElement) {
    // Request MSAA only on the scene target. The canvas receives one full-screen
    // triangle, and a second multisampled colour/depth buffer wastes GPU memory.
    const context = canvas.getContext('webgl2', {
      alpha: false, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true,
    });
    if (!context) throw new Error('WebGL 2 is required');
    const output = this.output = sceneOutput(context), renderer = new THREE.WebGLRenderer({ canvas, context, ...output });
    this.linear = output.outputBufferType !== THREE.UnsignedByteType;
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // (asked now, while the card has nothing to do, and kept by three.js: any question put to it later waits until it is done with all it was given)
    renderer.capabilities.getMaxAnisotropy();

    this.bg = new THREE.ShaderMaterial({
      vertexShader: BG_VERT,
      fragmentShader: BG_FRAG,
      uniforms: { uAspect: { value: 1 } },
      depthTest: false,
      depthWrite: false,
    });
    const bgMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bg);
    bgMesh.frustumCulled = false;
    bgMesh.renderOrder = -1000;
    this.scene.add(bgMesh);

    // key: front-left, high
    const key = new THREE.DirectionalLight(0xfff1e4, 2.5);
    key.position.set(...LAMP_AT.key);
    key.target.position.set(...LAMP_TO);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -0.95; sc.right = 0.95; sc.top = 0.95; sc.bottom = -0.95; sc.near = 1; sc.far = 8;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.012;
    key.shadow.radius = 5;
    this.key = key;
    this.scene.add(key, key.target);

    const fill = new THREE.DirectionalLight(0xffe9d6, 0.9);
    fill.position.set(...LAMP_AT.fill);
    fill.target.position.set(...LAMP_TO);
    this.scene.add(fill, fill.target);

    const rim = new THREE.DirectionalLight(0xcfe6ff, 1.5);
    rim.position.set(...LAMP_AT.rim);
    rim.target.position.set(...LAMP_TO);
    this.scene.add(rim, rim.target);

    const rim2 = new THREE.DirectionalLight(0xffe6d2, 0.7);
    rim2.position.set(...LAMP_AT.rimLeft);
    rim2.target.position.set(...LAMP_TO);
    this.scene.add(rim2, rim2.target);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.28 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.floor = floor;
    this.scene.add(floor);

    this.resize();
  }

  /**
   * Let the picture be seen: the backdrop that the page shows until there is one fades from over it (index.html).
   * To be called before the frame that draws the first picture, not after it: what begins within a frame Safari
   * shows only with the next, which waits for the skin to be refined, and most of the fade would be over by then.
   */
  appear() {
    // (no picture comes if the card is known to be gone: this is called again when the browser gives it back)
    if (!this.renderer.getContext().isContextLost()) this.canvas.classList.add('shown');
  }

  /** another backdrop behind the figure (render/scenes.ts) */
  backdrop(of: Backdrop) {
    const frag = bgFrag(of);
    if (this.bg.fragmentShader === frag) return;
    this.bg.fragmentShader = frag;
    this.bg.needsUpdate = true;
  }

  setQuality(pixelRatio: number, shadows: boolean) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatio));
    this.key.castShadow = shadows;
    this.resize();
  }

  /** fit the canvas to its element; a given size renders at exactly that many pixels (for pictures) */
  resize(width?: number, height?: number) {
    const w = width ?? (this.canvas.clientWidth || window.innerWidth);
    const h = height ?? (this.canvas.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.bg.uniforms.uAspect.value = w / h;
  }

  /**
   * Have the programs of all that is in the scene put together before the first picture wants them:
   * the graphics card does that beside whatever the page is doing.
   */
  prepare() {
    const r = this.renderer;
    // (without the card there is nothing to make them on, and older browsers then hand out shaders that three.js
    // stumbles over: the first picture makes the programs itself)
    if (r.getContext().isContextLost()) return;
    // (a program that draws into the linear picture is another than one that draws onto the canvas)
    const into = this.linear ? new THREE.WebGLRenderTarget(1, 1) : null;
    r.setRenderTarget(into);
    r.compile(this.scene, this.camera);
    r.setRenderTarget(null);
    into?.dispose();
  }

  /** a picture of one pixel, of the kind the scene is drawn into (null: that is the canvas itself) */
  sample(): THREE.WebGLRenderTarget | null {
    if (!this.linear) return null;
    const { outputBufferType: type, antialias } = this.output;
    return new THREE.WebGLRenderTarget(1, 1, { type, samples: antialias ? 4 : 0, storeMultisampledDepthBuffer: false, resolveDepthBuffer: false });
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
