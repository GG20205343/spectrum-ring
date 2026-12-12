import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uThreshold;
uniform float uKnee;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = max(max(c.r, c.g), c.b);
  float w = smoothstep(uThreshold, uThreshold + uKnee, l);
  gl_FragColor = vec4(c * w, 1.0);
}
`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec2 uTexel;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec2 o = uDir * uTexel;
  vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227027;
  s += (texture2D(tDiffuse, vUv + o * 1.3846).rgb + texture2D(tDiffuse, vUv - o * 1.3846).rgb) * 0.316216;
  s += (texture2D(tDiffuse, vUv + o * 3.2307).rgb + texture2D(tDiffuse, vUv - o * 3.2307).rgb) * 0.070270;
  gl_FragColor = vec4(s, 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloom;
uniform float uExposure;
uniform float uBeat;
uniform float uVignette;
uniform float uHue;
uniform float uFlash;
uniform float uAberration;
uniform float uGrain;
varying vec2 vUv;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

vec3 hueShift(vec3 c, float h) {
  const vec3 k = vec3(0.57735);
  float ca = cos(h);
  float sa = sin(h);
  return c * ca + cross(k, c) * sa + k * dot(k, c) * (1.0 - ca);
}

void main() {
  vec2 dir = vUv - 0.5;
  vec3 base;
  if (uAberration > 0.0002) {
    vec2 off = dir * uAberration * (0.5 + dot(dir, dir) * 3.0);
    base.r = texture2D(tScene, vUv + off).r;
    base.g = texture2D(tScene, vUv).g;
    base.b = texture2D(tScene, vUv - off).b;
  } else {
    base = texture2D(tScene, vUv).rgb;
  }

  vec3 bloom = texture2D(tBloom, vUv).rgb;
  vec3 c = base + bloom * uBloom;

  c *= uExposure * (1.0 + uBeat * 0.12);
  c = aces(c);

  if (uHue != 0.0) c = hueShift(c, uHue);

  vec2 p = vUv - 0.5;
  float fmask = smoothstep(0.9, 0.0, length(p) * 1.2);
  c += vec3(0.9, 0.96, 1.0) * uFlash * (0.18 + fmask * 0.82);

  float vig = smoothstep(1.05, 0.26, length(p) * 1.28);
  c *= mix(1.0 - uVignette, 1.0, vig);

  c += (hash(vUv * 1024.0) - 0.5) * uGrain;
  c = pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(c, 1.0);
}
`;

class Quad {
  constructor(fragmentShader, uniforms) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  get uniforms() {
    return this.material.uniforms;
  }
}

export class PostFX {
  constructor(renderer, { bloom = true, strength = 1.0 } = {}) {
    this.renderer = renderer;
    this.bloom = bloom;
    this.strength = strength;
    this.blurPasses = 2;
    this.exposure = 1.0;
    this.vignette = 0.3;
    this.grain = 0.01;
    this.hue = 0;

    const rtOpts = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    };

    this.rtScene = new THREE.WebGLRenderTarget(2, 2, { ...rtOpts, depthBuffer: true });
    this.rtA = new THREE.WebGLRenderTarget(2, 2, rtOpts);
    this.rtB = new THREE.WebGLRenderTarget(2, 2, rtOpts);

    this.brightPass = new Quad(BRIGHT_FRAG, {
      tDiffuse: { value: null },
      uThreshold: { value: 0.52 },
      uKnee: { value: 0.34 },
    });

    this.blurPass = new Quad(BLUR_FRAG, {
      tDiffuse: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
      uDir: { value: new THREE.Vector2(1, 0) },
    });

    this.compositePass = new Quad(COMPOSITE_FRAG, {
      tScene: { value: null },
      tBloom: { value: null },
      uBloom: { value: bloom ? strength : 0 },
      uExposure: { value: 1.0 },
      uBeat: { value: 0 },
      uVignette: { value: this.vignette },
      uHue: { value: 0 },
      uFlash: { value: 0 },
      uAberration: { value: 0 },
      uGrain: { value: 0.01 },
    });

    this.size = new THREE.Vector2(2, 2);
  }

  setSize(width, height, pixelRatio) {
    const bw = Math.max(2, Math.floor(width * pixelRatio));
    const bh = Math.max(2, Math.floor(height * pixelRatio));
    const hw = Math.max(2, Math.floor(bw / 2));
    const hh = Math.max(2, Math.floor(bh / 2));

    this.size.set(bw, bh);
    this.rtScene.setSize(bw, bh);
    this.rtA.setSize(hw, hh);
    this.rtB.setSize(hw, hh);
    this.blurPass.uniforms.uTexel.value.set(1 / hw, 1 / hh);
  }

  setQuality(level) {
    if (level === 'low') this.blurPasses = 1;
    else this.blurPasses = 2;
  }

  _renderQuad(quad, target) {
    this.renderer.setRenderTarget(target);
    this.renderer.render(quad.scene, quad.camera);
  }

  setHue(radians) {
    this.hue = radians;
  }

  render(scene, camera, { beat = 0, exposure = 1, flash = 0, aberration = 0 } = {}) {
    const r = this.renderer;

    r.setRenderTarget(this.rtScene);
    r.render(scene, camera);

    if (this.bloom) {
      this.brightPass.uniforms.tDiffuse.value = this.rtScene.texture;
      this._renderQuad(this.brightPass, this.rtA);

      for (let i = 0; i < this.blurPasses; i++) {
        this.blurPass.uniforms.tDiffuse.value = this.rtA.texture;
        this.blurPass.uniforms.uDir.value.set(1, 0);
        this._renderQuad(this.blurPass, this.rtB);

        this.blurPass.uniforms.tDiffuse.value = this.rtB.texture;
        this.blurPass.uniforms.uDir.value.set(0, 1);
        this._renderQuad(this.blurPass, this.rtA);
      }
    }

    const u = this.compositePass.uniforms;
    u.tScene.value = this.rtScene.texture;
    u.tBloom.value = this.rtA.texture;
    u.uBloom.value = this.bloom ? this.strength : 0;
    u.uExposure.value = exposure * this.exposure;
    u.uBeat.value = beat;
    u.uVignette.value = this.vignette;
    u.uHue.value = this.hue || 0;
    u.uFlash.value = flash;
    u.uAberration.value = aberration;
    u.uGrain.value = this.grain;

    r.setRenderTarget(null);
    r.render(this.compositePass.scene, this.compositePass.camera);
  }

  dispose() {
    this.rtScene.dispose();
    this.rtA.dispose();
    this.rtB.dispose();
    this.brightPass.material.dispose();
    this.blurPass.material.dispose();
    this.compositePass.material.dispose();
  }
}
