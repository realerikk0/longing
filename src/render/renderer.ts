import * as THREE from 'three';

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
void main() {
  vec2 p = vUv - vec2(0.5, 0.36);
  p.x *= mix(1.0, uAspect, 0.55);
  float r = length(p * vec2(1.0, 1.15));
  vec3 inner = vec3(0.455, 0.535, 0.572);
  vec3 mid = vec3(0.262, 0.345, 0.392);
  vec3 outer = vec3(0.135, 0.196, 0.243);
  vec3 c = mix(inner, mid, smoothstep(0.0, 0.55, r));
  c = mix(c, outer, smoothstep(0.45, 1.15, r));
  c *= 1.0 - 0.18 * smoothstep(0.55, 1.0, vUv.y);
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0 * 1.5;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  key: THREE.DirectionalLight;
  /** the floor: it shows nothing of itself, only the shadows on it */
  floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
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

    const fill = new THREE.DirectionalLight(0xbfd4ff, 0.55);
    fill.position.set(2.6, 1.0, 2.0);
    fill.target.position.set(0, 0.6, 0);
    this.scene.add(fill, fill.target);

    const rim = new THREE.DirectionalLight(0xcfe6ff, 1.5);
    rim.position.set(2.2, 1.6, -2.6);
    rim.target.position.set(0, 0.6, 0);
    this.scene.add(rim, rim.target);

    const rim2 = new THREE.DirectionalLight(0xffe6d2, 0.7);
    rim2.position.set(-2.6, 1.2, -2.0);
    rim2.target.position.set(0, 0.6, 0);
    this.scene.add(rim2, rim2.target);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.28 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.floor = floor;
    this.scene.add(floor);

    this.resize();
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

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
