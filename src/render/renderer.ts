import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const BG_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

const BG_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uAspect;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
void main() {
  vec2 p = vUv - vec2(0.5, 0.44);
  p.x *= mix(1.0, uAspect, 0.45);
  float r = length(p * vec2(1.0, 1.08));
  // warm unbleached washi / linen studio backdrop
  vec3 inner = vec3(0.941, 0.922, 0.884);
  vec3 mid   = vec3(0.896, 0.870, 0.822);
  vec3 outer = vec3(0.836, 0.803, 0.745);
  vec3 c = mix(inner, mid, smoothstep(0.0, 0.52, r));
  c = mix(c, outer, smoothstep(0.44, 1.15, r));
  // gentle warm sunlight lift at top-left, subtle grounded darkening near floor
  c *= 1.0 + 0.022 * smoothstep(0.4, 1.0, vUv.y) * smoothstep(0.7, 0.0, vUv.x);
  c *= 1.0 - 0.045 * smoothstep(0.32, 0.0, vUv.y);
  // delicate washi fiber grain + anti-banding dither
  vec2 fiberUv = gl_FragCoord.xy * vec2(0.18, 0.045);
  float fiber = (vnoise2(fiberUv) - 0.5) * 0.0085 + (vnoise2(gl_FragCoord.xy * vec2(0.05, 0.22)) - 0.5) * 0.0065;
  c += fiber + (hash(gl_FragCoord.xy) - 0.5) / 255.0 * 1.4;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  key: THREE.DirectionalLight;
  private bg: THREE.ShaderMaterial;

  constructor(public canvas: HTMLCanvasElement) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const pmrem = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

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

    // key: front-left, high — gentle warm studio daylight
    const key = new THREE.DirectionalLight(0xfff5e8, 2.35);
    key.position.set(-1.5, 2.9, 3.0);
    key.target.position.set(0, 0.6, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -0.95; sc.right = 0.95; sc.top = 0.95; sc.bottom = -0.95; sc.near = 1; sc.far = 8;
    key.shadow.bias = -0.0003;
    key.shadow.normalBias = 0.012;
    key.shadow.radius = 5;
    this.key = key;
    this.scene.add(key, key.target);

    const fill = new THREE.DirectionalLight(0xeee7dc, 0.62);
    fill.position.set(2.6, 1.0, 2.0);
    fill.target.position.set(0, 0.6, 0);
    this.scene.add(fill, fill.target);

    const rim = new THREE.DirectionalLight(0xf6eee2, 1.1);
    rim.position.set(2.2, 1.6, -2.6);
    rim.target.position.set(0, 0.6, 0);
    this.scene.add(rim, rim.target);

    const rim2 = new THREE.DirectionalLight(0xffe9d6, 0.65);
    rim2.position.set(-2.6, 1.2, -2.0);
    rim2.target.position.set(0, 0.6, 0);
    this.scene.add(rim2, rim2.target);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 8),
      new THREE.ShadowMaterial({ color: 0x3b3126, opacity: 0.16 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    this.resize();
  }

  setQuality(pixelRatio: number, shadows: boolean) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, pixelRatio));
    this.key.castShadow = shadows;
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.bg.uniforms.uAspect.value = w / h;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
