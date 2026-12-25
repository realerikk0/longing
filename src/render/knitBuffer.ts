import * as THREE from 'three';
import { GLSL_NOISE, KNIT_PARS, SHARED } from './shade';
import { KNIT_VERT_PARS } from './knitMesh';

/**
 * What the knit keeps from the skin, pixel by pixel: the tights are drawn once on their own into
 * a buffer the size of the picture, and the skin reads its own pixel of it. The knit does not
 * stay where it was knitted: around a hole it draws back, a pinch lifts it and drags it along.
 * Asked by its place in the mesh, the skin would be shaded by knit that is no longer over it and
 * lit where knit has come to lie; asked by the pixel, the two agree wherever the knit is drawn.
 *
 * A pixel holds: the optical depth of the knit seen head-on (0: a hole, or none), how far from
 * the eye it lies, whether a hole is near, and how whole the knit is at its own stitch (see
 * knitAt). Where there are no tights it holds no knit, infinitely far.
 *
 * The distance is counted from the middle of the figure (uKnitMid): a half float tells half a
 * millimetre apart within a metre of zero, but only two millimetres at the three metres the
 * camera stands off.
 *
 * A second, small buffer (uKnitSoft) holds how much of the knit is there over a patch of the
 * picture, at every size of patch: the knit holds the leg in a little, and where it is open
 * the skin stands out of it, over a width that is the skin's and not the stitches'.
 */
export class KnitBuffer {
  readonly target: THREE.WebGLRenderTarget;
  readonly soft: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private softScene = new THREE.Scene();
  private flat = new THREE.Camera();
  private size = new THREE.Vector2();
  private clear = new THREE.Color(0, 1e4, 0);
  private mid = new THREE.Vector3();
  private was = new THREE.Color();
  private inv = { value: new THREE.Vector2(1, 1) };

  constructor(geometry: THREE.BufferGeometry) {
    this.target = knitTarget();
    this.soft = softTarget();
    const mesh = new THREE.Mesh(geometry, knitMaterial());
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    // the soft copy
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const blur = new THREE.Mesh(tri, softMaterial(this.inv));
    blur.frustumCulled = false;
    this.softScene.add(blur);
    SHARED.uKnitBuf.value = this.target.texture;
    SHARED.uKnitSoft.value = this.soft.texture;
  }

  /** draw the tights as they lie now, seen from the camera (nobody reads the buffers while they are off) */
  render(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    if (SHARED.uHosOn.value < 0.5) return;
    renderer.getDrawingBufferSize(this.size);
    const w = this.size.x, h = this.size.y, sw = Math.ceil(w / 4), sh = Math.ceil(h / 4);
    if (this.target.width !== w || this.target.height !== h) {
      this.target.setSize(w, h);
      this.soft.setSize(sw, sh);
    }
    this.inv.value.set(1 / w, 1 / h);
    SHARED.uKnitScale.value.set(0.25 / sw, 0.25 / sh, 2 / (camera.projectionMatrix.elements[5] * h));
    camera.updateMatrixWorld();
    SHARED.uKnitMid.value = -this.mid.set(0, 0.55, 0).applyMatrix4(camera.matrixWorldInverse).z;
    const target = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.was);
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(this.clear, 1);
    renderer.clear();
    renderer.render(this.scene, camera);
    renderer.setRenderTarget(this.soft);
    renderer.render(this.softScene, this.flat);
    renderer.setRenderTarget(target);
    renderer.setClearColor(this.was, alpha);
  }
}

/** what the tights are drawn into on their own, and the small copy of it */
export function knitTarget() {
  const t = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    generateMipmaps: false,
  });
  t.texture.colorSpace = THREE.NoColorSpace;
  return t;
}
export function softTarget() {
  const t = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    generateMipmaps: true,
  });
  t.texture.colorSpace = THREE.NoColorSpace;
  return t;
}

/** what they are drawn with there: what a pixel holds of them */
export function knitMaterial(): THREE.ShaderMaterial {
  const { uTex0, uTex1, uTrack, uTau, uGrid, uHosOn, uKnitMid, uKnitTex } = SHARED;
  return new THREE.ShaderMaterial({
    uniforms: { uTex0, uTex1, uTrack, uTau, uGrid, uHosOn, uKnitMid, uKnitTex },
    vertexShader: /* glsl */ `
attribute float aSide;
attribute vec2 aLay;
attribute vec3 aRest;
varying float vHSide;
varying float vStretch;
varying float vLay;
varying vec2 vHuv;
varying vec3 vRest;
varying float vDepth;
${KNIT_VERT_PARS}
void main() {
  knitVertex();
  vHSide = aSide; vStretch = kStr.x; vLay = aLay.x; vHuv = uv; vRest = aRest;
  vec4 mv = modelViewMatrix * vec4(kPos, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
varying float vHSide;
varying float vStretch;
varying float vLay;
varying vec2 vHuv;
varying vec3 vRest;
varying float vDepth;
uniform float uKnitMid;
${GLSL_NOISE}
${KNIT_PARS}
void main() {
  vec4 k = knitAt(vHuv, vHSide, vStretch, vRest, vLay);
  gl_FragColor = vec4(k.x, vDepth - uKnitMid, knitNear, knitInteg);
}`,
    side: THREE.FrontSide,
  });
}

/** and the copy: each of its pixels is sixteen of the picture's (`inv`: one over the size of that) */
export function softMaterial(inv = { value: new THREE.Vector2(1, 1) }): THREE.ShaderMaterial {
  const { uKnitBuf } = SHARED;
  return new THREE.ShaderMaterial({
    uniforms: { uKnitBuf, uInv: inv },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
uniform sampler2D uKnitBuf;
uniform vec2 uInv;
void main() {
  vec2 c = gl_FragCoord.xy * 4.0;
  float a = texture2D(uKnitBuf, (c + vec2(-1.0, -1.0)) * uInv).a + texture2D(uKnitBuf, (c + vec2(1.0, -1.0)) * uInv).a
    + texture2D(uKnitBuf, (c + vec2(-1.0, 1.0)) * uInv).a + texture2D(uKnitBuf, (c + vec2(1.0, 1.0)) * uInv).a;
  gl_FragColor = vec4(0.25 * a);
}`,
    depthTest: false,
    depthWrite: false,
  });
}
