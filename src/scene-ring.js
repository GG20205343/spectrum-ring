import * as THREE from 'three';
import { themeStops } from './themes.js';

const BANDS = 64;
const MAX_BAR_HEIGHT = 1.7;
const FLOOR_SIZE = 26;
const BASE_PHI = 1.13;
const SHOCK_LIFE = 1.15;
const BEAM_LIFE = 0.92;
const JET_LIFE = 0.85;   // 横贯光柱
const CHARGE_TIME = 0.09;   // 蓄力时长

const RING_DEFS = [
  { key: 'kick', count: 16, radius: 1.55, w0: 0.34, w1: 0.28, maxH: 0.78, bright: 1.0, gradSpan: 0.2, opacity: 1, colorKey: 'low' },
  { key: 'main', count: 64, radius: 2.9, w0: 0.104, w1: 0.05, maxH: MAX_BAR_HEIGHT, bright: 1.0, gradSpan: 1.0, opacity: 1, colorKey: 'gradient' },
  { key: 'harm', count: 64, radius: 3.86, ribbon: true, ribbonGap: 1.02, maxH: 0.42, bright: 0.5, gradSpan: 1.0, opacity: 0.18, colorKey: 'mid' },
  { key: 'perc', count: 64, radius: 4.6, w0: 0.06, w1: 0.038, maxH: 0.58, bright: 1.0, gradSpan: 1.0, opacity: 0.42, colorKey: 'high' },
];

const SHOTS = [
  { phi: 0.0, zoom: 1.0 },
  { phi: -0.07, zoom: 1.12 },
  { phi: 0.07, zoom: 1.03 },
  { phi: -0.02, zoom: 0.99 },
];

function makeDotTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 十字星芒：中心一团热核 + 四条柔和光带。
 * 用 2D canvas 现画，不引外部图片，壁纸打包时也没有额外资源依赖。
 *
 * 光带用「压扁的径向渐变」而不是三角形：三角形放大后边缘是硬的，
 * 看起来像贴了张星星贴纸；渐变被压扁后自带柔边，才像光。
 */
function makeFlareTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const half = size / 2;

  const glow = (radius, sx, sy, alpha) => {
    ctx.save();
    ctx.translate(half, half);
    ctx.scale(sx, sy);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    g.addColorStop(0, 'rgba(255,255,255,' + alpha + ')');
    g.addColorStop(0.25, 'rgba(255,255,255,' + alpha * 0.42 + ')');
    g.addColorStop(0.62, 'rgba(255,255,255,' + alpha * 0.1 + ')');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  ctx.globalCompositeOperation = 'lighter';
  // 主光带：横向细长、纵向稍短，模拟镜头里的十字光
  glow(half * 0.98, 1, 0.075, 0.95);
  glow(half * 0.82, 0.075, 1, 0.85);
  // 斜向短光带，增加层次
  ctx.save();
  ctx.translate(half, half);
  ctx.rotate(Math.PI / 4);
  ctx.translate(-half, -half);
  glow(half * 0.52, 1, 0.06, 0.4);
  glow(half * 0.52, 0.06, 1, 0.4);
  ctx.restore();
  // 中心热核
  glow(half * 0.3, 1, 1, 1);
  glow(half * 0.12, 1, 1, 1);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 纯白柔光球：中心极亮，边缘一路收到 0，给光爆当底图 */
function makeGlowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const half = size / 2;
  const g = ctx.createRadialGradient(half, half, 0, half, half, half);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.14, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.44)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.15)');
  g.addColorStop(0.78, 'rgba(255,255,255,0.04)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const CORE_VERT = /* glsl */ `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const CORE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uPower;
uniform float uIntensity;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  float f = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vView)), 0.0, 1.0), uPower);
  gl_FragColor = vec4(uColor * f * uIntensity, f);
}
`;

const FLOOR_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FLOOR_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
uniform float uSize;
uniform float uRing;
uniform float uGrid;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0 * uSize;
  float d = length(p);
  float band = exp(-pow((d - uRing) / 0.9, 2.0)) * 0.55;
  float rim = smoothstep(0.04, 0.0, abs(d - uRing)) * 0.3;

  float ringLine = 1.0 - smoothstep(0.0, 0.022, abs(d - floor(d + 0.5)));
  float ang = atan(p.y, p.x) / 6.283185;
  float sectors = 24.0;
  float arc = abs(fract(ang * sectors + 0.5) - 0.5) * (6.283185 / sectors) * d;
  float spoke = 1.0 - smoothstep(0.0, 0.022, arc);
  float fade = smoothstep(7.5, 1.4, d);
  float grid = (ringLine * 0.55 + spoke * 0.4) * fade;

  vec3 c = uColor * (band + rim + grid * uGrid) * uIntensity;
  gl_FragColor = vec4(c, 1.0);
}
`;

const SHOCK_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SHOCK_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uWidth;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float d = length(p);
  float k = 1.0 - smoothstep(0.0, uWidth, abs(d - 1.0));
  k = pow(k, 1.6) * uOpacity;
  gl_FragColor = vec4(uColor * k, 1.0);
}
`;

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const JET_FRAG = /* glsl */ `
uniform vec3 uColor;      // 核心：白热
uniform vec3 uColor2;     // 中段：这一套配色的主色
uniform vec3 uColor3;     // 尖端：更深的同族色
uniform float uOpacity;
uniform float uSoft;
uniform float uTime;
varying vec2 vUv;

// 三段插值：每一段都在变，不让中段糊成一片纯白。
// 屏幕上只看得到中间一小段（光柱比画面长得多），所以渐变必须在 0.6 之前走完，
// 否则边角那一段还是核心色，看起来仍然是白的。
vec3 ramp(float t) {
  vec3 c = mix(uColor, uColor2, smoothstep(0.0, 0.04, t));
  return mix(c, uColor3, smoothstep(0.04, 0.30, t));
}

void main() {
  float x = abs(vUv.x - 0.5) * 2.0;          // 0 中心 1 两端
  float y = abs(vUv.y - 0.5) * 2.0;
  // 靠球体的那一段更粗：束腰放在中心，往外才收细
  float nearCore = 1.0 - smoothstep(0.0, 0.62, x);
  float width = mix(1.0, 0.34, nearCore);
  float core = exp(-y * y * mix(30.0, 9.0, uSoft) * width);
  float glow = exp(-y * y * 2.6 * width) * 0.32;

  // 整根都在变暗：核心最亮，往外连续衰减，末端再收个干净的边
  float tail = 0.06 + 0.94 * exp(-x * 6.2);
  float ends = smoothstep(1.0, 0.82, x);
  float body = tail * ends;

  vec3 col = ramp(x);
  // 流光的「流」：两道从核心往外跑的亮带，越靠外越淡
  float flow = 0.5 + 0.5 * sin(x * 8.0 - uTime * 5.0);
  col += uColor2 * flow * 0.26 * smoothstep(0.03, 0.30, x) * (0.35 + 0.65 * body);

  // 平面在 y 方向是硬边：不把上下边缘淡掉，会看到一条矩形边界
  float softY = smoothstep(1.0, 0.58, y);
  float a = uOpacity * (core + glow) * body * softY * (1.0 + nearCore * 0.36);
  gl_FragColor = vec4(col * (1.02 + core * 0.20), a);
}
`;

const BEAM_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
varying vec2 vUv;
void main() {
  float h = clamp(vUv.y, 0.0, 1.0);

  // 上窄下宽的锥形：直接用 uv 做，不用几何体去削
  float w = mix(0.62, 0.24, pow(h, 0.7));
  float x = abs(vUv.x - 0.5) * 2.0 / w;

  // 横向：中间一道亮芯，两侧快速淡出
  float body = pow(max(0.0, 1.0 - x), 2.4);
  float core = pow(max(0.0, 1.0 - x), 10.0) * 1.7;
  float mask = 1.0 - smoothstep(0.86, 1.0, x);

  // 竖向：根部扎实，越往上越散
  float fade = smoothstep(1.0, 0.26, h) * smoothstep(0.0, 0.1, h);

  // 向上流动的能量条纹
  float streak = 0.86 + 0.14 * sin(h * 26.0 - uTime * 12.0);

  float a = uOpacity * (body * 0.52 + core) * mask * fade * streak;
  gl_FragColor = vec4(uColor * (0.75 + core * 1.5), a);
}
`;

export class RingScene {
  constructor(theme) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 160);
    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();
    this.dotTexture = makeDotTexture();
    this.clouds = [];
    this.gradient = new Array(BANDS);
    this.disposables = [];
    this.rings = [];
    this.shock = [];

    this.echoA = new Float32Array(BANDS);
    this.echoB = new Float32Array(BANDS);
    this.overshoot = 0;
    this.lift = 0;           // 向上冲量：只抬柱子，不动相机（归正用）
    this.liftT = -1;
    this._surged = false;    // 这一轮归正的向上冲是否已经走完（用来秒切颜色）
    this.afterglow = 0;      // 归正完成后的余辉：动作太快，用它把观感延长
    this.fovKick = 0;
    this.shockPower = 1;
    this.dropTilt = 0;
    this.dropTiltTarget = 0;
    this.shakeT = 0;
    this.shakeEnv = 0;
    this.fovEase = 40;

    this.idleBlend = 0;
    this.spin = 0;
    this.layers = true;
    this.thump = 0;
    this.wfEnabled = true;
    this.wfLag = [];
    for (let k = 0; k < 6; k++) this.wfLag.push(new Float32Array(BANDS));

    this.variant = -1;
    this.dropTypes = [];     // 勾选的高潮类型，空 = 随机
    this.onRight = null;     // 归正那一瞬的回调（用来触发变色）
    this.autoRotate = true;
    this.beamT = -1;
    this.jetT = -1;
    this.jetPower = 1;
    this.jetVertical = false;
    this.beamPower = 1;
    this.compressT = -1;
    this.compress = 0;
    this.flash = 0;
    this.aberration = 0;

    /* —— 高潮的「增量层」：每次触发都会叠一点，让落点有重量 —— */
    this.coreKick = 0;       // 核心球瞬间鼓胀
    this.corePulse = true;   // 球体是否跟着低频缩放（显示面板可关）
    this.burst = 0;          // 中心白光光爆
    this.haloOn = false;     // 光晕开关（默认关，太亮晃眼）
    this.pendingBurst = null; // 蓄力中的那一下
    this.charge = 0;          // 0→1 蓄力进度，用来压柱子/压核心
    this.flipEdge = 0;
    this.flare = 0;          // 十字星芒强度
    this.flareSpin = 0;      // 星芒缓慢自转，避免每次角度一样
    this.ringPulse = 0;      // 环墙亮度脉冲
    this.pending = [];       // 二次打击队列（同一段高潮里补一下）
    this.clock = 0;
    this.combo = -1;

    this.choreo = {
      enabled: true,
      index: 0,
      phi: 0,
      zoom: 1,
      targetPhi: SHOTS[0].phi,
      targetZoom: SHOTS[0].zoom,
      timer: 0,
      interval: 40,
    };
    this.lastFov = 40;

    this.scene.fog = new THREE.Fog(0x03060d, 5.6, 15.5);

    this._buildBars();
    this._buildRings();
    this._buildHolds();
    this._buildCore();
    this._buildParticles();
    this._buildFloor();
    this._buildShock();
    this._buildBeam();
    this._buildJet();
    this._buildFlare();
    this._buildBurst();
    this._buildWaterfall();
    this.setTheme(theme);

    // 整个场景装进一个组：整组绕 X 轴转 360°，就是「世界翻一圈」，
    // 相机和雾都不动，只有地貌翻过去再翻回来
    this.world = new THREE.Group();
    while (this.scene.children.length) this.world.add(this.scene.children[0]);
    this.scene.add(this.world);

    // 核心球和它身上的光效要留在世界坐标里：翻转的是地貌，球不能跟着倒
    this.scene.add(this.coreGroup);
    this.scene.add(this.flareSprite);
    this.scene.add(this.burstSprite);

    this.flipT = -1;
    this.flipEdge = 0;
  }

  _track(...objs) {
    this.disposables.push(...objs);
  }

  _buildBars() {
    const geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 7, false);
    geo.translate(0, 0.5, 0);
    geo.rotateY(Math.PI / 8);

    const position = geo.attributes.position;
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      const yy = Math.max(0, Math.min(1, y));
      const k = 0.05 + 0.95 * Math.pow(yy, 0.75) + (yy > 0.88 ? ((yy - 0.88) / 0.12) * 0.3 : 0);
      colors[i * 3] = k;
      colors[i * 3 + 1] = k;
      colors[i * 3 + 2] = k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.barGeo = geo;

    const refGeo = geo.clone();
    const refPos = refGeo.attributes.position;
    const refColors = refGeo.attributes.color;
    for (let i = 0; i < refPos.count; i++) {
      const y = refPos.getY(i);
      const k = 0.03 + 0.97 * Math.pow(1 - Math.max(0, Math.min(1, y)), 0.85);
      refColors.setXYZ(i, k, k, k);
    }
    refColors.needsUpdate = true;
    this.refGeo = refGeo;

    const boxGeo = new THREE.BoxGeometry(1, 1, 0.62);
    boxGeo.translate(0, 0.5, 0);
    const boxPos = boxGeo.attributes.position;
    const boxColors = new Float32Array(boxPos.count * 3);
    for (let i = 0; i < boxPos.count; i++) {
      const y = boxPos.getY(i);
      const yy = Math.max(0, Math.min(1, y));
      const k = 0.05 + 0.95 * Math.pow(yy, 0.75);
      boxColors[i * 3] = k;
      boxColors[i * 3 + 1] = k;
      boxColors[i * 3 + 2] = k;
    }
    boxGeo.setAttribute('color', new THREE.BufferAttribute(boxColors, 3));
    this.boxGeo = boxGeo;

    this._track(geo, refGeo, boxGeo);
  }

  _buildRings() {
    for (const def of RING_DEFS) {
      const isEcho = def.opacity < 1;
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        vertexColors: true,
        transparent: isEcho,
        opacity: def.opacity,
        blending: isEcho ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: !isEcho,
      });
      const mesh = new THREE.InstancedMesh(def.ribbon ? this.boxGeo : this.barGeo, mat, def.count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (let i = 0; i < def.count; i++) mesh.setColorAt(i, this.tmpColor.setRGB(0, 0, 0));
      this.scene.add(mesh);
      this._track(mat);

      const ring = { ...def, mesh, mat };
      this.rings.push(ring);

      if (def.key === 'main') {
        this.mainRing = ring;

        const refMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          vertexColors: true,
          transparent: true,
          opacity: 0.17,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        this.barRef = new THREE.InstancedMesh(this.refGeo, refMat, def.count);
        this.barRef.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.barRef.frustumCulled = false;
        for (let i = 0; i < def.count; i++) this.barRef.setColorAt(i, this.tmpColor.setRGB(0, 0, 0));
        this.scene.add(this.barRef);
        this._track(refMat);
      }
    }
  }

  _buildHolds() {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.holdMesh = new THREE.InstancedMesh(geo, mat, BANDS);
    this.holdMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.holdMesh.frustumCulled = false;
    for (let i = 0; i < BANDS; i++) this.holdMesh.setColorAt(i, this.tmpColor.setRGB(0, 0, 0));
    this.scene.add(this.holdMesh);
    this._track(geo, mat);
  }

  _buildCore() {
    this.coreGroup = new THREE.Group();
    this.coreGroup.position.y = 0.92;

    const coreGeo = new THREE.IcosahedronGeometry(0.5, 3);
    this.coreMat = new THREE.ShaderMaterial({
      vertexShader: CORE_VERT,
      fragmentShader: CORE_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color('#2fd0ff') },
        uPower: { value: 3.0 },
        uIntensity: { value: 0.35 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.core = new THREE.Mesh(coreGeo, this.coreMat);

    const shellGeo = new THREE.IcosahedronGeometry(0.472, 3);
    this.shellMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#060a12') });
    this.shell = new THREE.Mesh(shellGeo, this.shellMat);

    const wireGeo = new THREE.IcosahedronGeometry(0.78, 1);
    this.wireMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#9dfff2'),
      wireframe: true,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.wire = new THREE.Mesh(wireGeo, this.wireMat);

    this.coreGroup.add(this.shell, this.core, this.wire);
    this.scene.add(this.coreGroup);
    this._track(coreGeo, this.coreMat, shellGeo, this.shellMat, wireGeo, this.wireMat);
  }

  _buildParticles() {
    const specs = [
      { count: 520, rMin: 3.7, rMax: 7.4, size: 0.032, opacity: 0.45, speed: 0.028 },
      { count: 340, rMin: 1.5, rMax: 3.3, size: 0.022, opacity: 0.3, speed: -0.05 },
    ];
    for (const spec of specs) {
      const positions = new Float32Array(spec.count * 3);
      for (let i = 0; i < spec.count; i++) {
        const r = spec.rMin + Math.random() * (spec.rMax - spec.rMin);
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        positions[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
        positions[i * 3 + 1] = Math.cos(phi) * r * 0.42 + 1.05;
        positions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        size: spec.size,
        map: this.dotTexture,
        transparent: true,
        opacity: spec.opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      });
      const points = new THREE.Points(geo, mat);
      this.scene.add(points);
      this.clouds.push({ points, material: mat, speed: spec.speed, baseOpacity: spec.opacity, rot: Math.random() * 6 });
      this._track(geo, mat);
    }
  }

  _buildFloor() {
    const geo = new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE);
    this.floorMat = new THREE.ShaderMaterial({
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
      uniforms: {
        uColor: { value: new THREE.Color('#1e46ff') },
        uIntensity: { value: 0.14 },
        uSize: { value: FLOOR_SIZE / 2 },
        uRing: { value: 2.9 },
        uGrid: { value: 0.085 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,   // 世界翻面后要从背面看，单面会直接消失
    });
    const floor = new THREE.Mesh(geo, this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);

    const ringGeo = new THREE.TorusGeometry(2.9, 0.0028, 6, 240);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#2fd0ff'),
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.012;
    this.scene.add(ring);
    this.floorMesh = floor;

    this._track(geo, this.floorMat, ringGeo, this.ringMat);
  }

  _buildShock() {
    // 环池：一次高潮只占用空闲的环，已经在飞的环完全不动。
    // 以前每次触发都把三个环的计时全部重置，所以正在扩散的那圈会凭空消失、从头再来。
    for (let k = 0; k < 8; k++) {
      const geo = new THREE.PlaneGeometry(2, 2);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SHOCK_VERT,
        fragmentShader: SHOCK_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color('#2fd0ff') },
          uOpacity: { value: 0 },
          uWidth: { value: 0.07 },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.03;
      mesh.visible = false;
      this.scene.add(mesh);
      this.shock.push({ mesh, mat, t: 0, power: 0, active: false });
      this._track(geo, mat);
    }
  }

  _buildBeam() {
    // 用「永远面向相机的平面」而不是圆柱：
    // 圆柱只能靠侧边发光出效果，两层圆柱就是四条亮边，看起来像几根独立的光柱。
    // 平面配横向渐变，正对着看是一束有芯的光，绕着转也不会露馅。
    const make = (width, weight, soft) => {
      const geo = new THREE.PlaneGeometry(width, 1);
      geo.translate(0, 0.5, 0);
      const mat = new THREE.ShaderMaterial({
        vertexShader: BEAM_VERT,
        fragmentShader: BEAM_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color('#2fd0ff') },
          uOpacity: { value: 0 },
          uTime: { value: 0 },
          uSoft: { value: soft },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 0.05;
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this._track(geo, mat);
      return { mesh, mat, weight };
    };
    this.beamLayers = [
      make(2.5, 1.15, 0),   // 芯：加宽到 2.5，亮度也提上来
      make(5.4, 0.34, 1),   // 外围柔光
    ];
    this.beam = this.beamLayers[0].mesh;
    this.beamMat = this.beamLayers[0].mat;
  }

  /** 黑洞喷射：两道横着的光带，从核心向左右喷出去，横跨整个屏幕 */
  _buildJet() {
    const make = (height, weight, soft) => {
      const geo = new THREE.PlaneGeometry(1, 1);
      const mat = new THREE.ShaderMaterial({
        vertexShader: BEAM_VERT,
        fragmentShader: JET_FRAG,
        uniforms: {
          uColor: { value: new THREE.Color('#ffffff') },
          uColor2: { value: new THREE.Color('#86f2ff') },
          uColor3: { value: new THREE.Color('#2fd0ff') },
          uOpacity: { value: 0 },
          uSoft: { value: soft },
          uTime: { value: 0 },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = 1.0;
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.scene.add(mesh);
      this._track(geo, mat);
      return { mesh, mat, height, weight };
    };
    this.jetLayers = [
      make(0.55, 0.95, 0),
      make(1.9, 0.22, 1),
    ];
  }

  _buildFlare() {
    const tex = makeFlareTexture();
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: new THREE.Color('#ffffff'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.flareSprite = new THREE.Sprite(mat);
    this.flareSprite.scale.set(7, 7, 1);
    this.flareSprite.position.y = 1.0;
    this.flareSprite.visible = false;
    this.flareSprite.renderOrder = 5;
    this.scene.add(this.flareSprite);
    this.flareMat = mat;
    this._track(tex, mat);
  }

  /**
   * 中心白光：高潮瞬间从核心里炸开的一团纯白光。
   *
   * 以前只有星芒，而星芒的亮部很小、又正好压在核心球上，看起来像是贴在球面上的花纹。
   * 现在单独做一个会「膨胀 + 消失」的光爆，它自己就是个独立的光源，
   * 尺寸很快超过核心球，观众看到的是光从里面涌出来，而不是球上有个图案。
   */
  _buildBurst() {
    const tex = makeGlowTexture();
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: new THREE.Color('#ffffff'),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    this.burstSprite = new THREE.Sprite(mat);
    this.burstSprite.scale.set(1, 1, 1);
    this.burstSprite.position.y = 0.92;
    this.burstSprite.visible = false;
    this.burstSprite.renderOrder = 6;
    this.scene.add(this.burstSprite);
    this.burstMat = mat;
    this._track(tex, mat);
  }

  _buildWaterfall() {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.wf = new THREE.InstancedMesh(this.barGeo, mat, 6 * BANDS);
    this.wf.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wf.frustumCulled = false;
    for (let i = 0; i < 6 * BANDS; i++) this.wf.setColorAt(i, this.tmpColor.setRGB(0, 0, 0));
    this.scene.add(this.wf);
    this._track(mat);
  }

  setWaterfall(enabled) {
    this.wfEnabled = !!enabled;
    this.wf.visible = this.wfEnabled;
  }

  setTheme(theme) {
    this.theme = theme;
    const bg = new THREE.Color(theme.bg);
    this.scene.background = bg;
    if (this.scene.fog) this.scene.fog.color.copy(bg);

    const low = new THREE.Color(theme.low);
    const mid = new THREE.Color(theme.mid);
    const high = new THREE.Color(theme.high);
    this.colors = { low, mid, high };

    // 5 个色标（低频 → 中低 → 中频 → 中高 → 高频），沿着柱子逐段插值：
    // 以前只有低/中/高三个点，中间段只能是一根直线，想单独改某一段做不到。
    const stops = themeStops(theme).map((c) => new THREE.Color(c));
    for (let i = 0; i < BANDS; i++) {
      const seg = (i / (BANDS - 1)) * (stops.length - 1);
      const k = Math.min(stops.length - 2, Math.floor(seg));
      const f = seg - k;
      this.gradient[i] = stops[k].clone().lerp(stops[k + 1], f);
    }

    this.floorMat.uniforms.uColor.value.copy(low);
    this.coreMat.uniforms.uColor.value.copy(mid);
    this.shellMat.color.copy(low).multiplyScalar(0.05);
    this.wireMat.color.copy(new THREE.Color(theme.accent || theme.high));
    this.ringMat.color.copy(mid);
    if (this.beamLayers) {
      for (const b of this.beamLayers) b.mat.uniforms.uColor.value.copy(mid);
    }
    if (this.jetLayers) {
      // 三段渐变：核心白热 → 主色 → 更深的同族色。
      // 以前核心色只是「mid 掺一点 high」，很多配色里 high 本来就接近白/奶黄，
      // 结果整根都糊成白的；现在中段直接用 mid、尖端压到 low，每一段都在变色。
      const white = new THREE.Color(0xffffff);
      const jetCore = mid.clone().lerp(high, 0.35).lerp(white, 0.42);
      const jetMid = mid.clone().lerp(high, 0.10);
      const jetTip = low.clone().lerp(mid, 0.30);
      for (const b of this.jetLayers) {
        b.mat.uniforms.uColor.value.copy(jetCore);
        b.mat.uniforms.uColor2.value.copy(jetMid);
        b.mat.uniforms.uColor3.value.copy(jetTip);
      }
    }
    if (this.flareMat) this.flareMat.color.copy(mid).lerp(new THREE.Color(0xffffff), 0.62);
    if (this.burstMat) this.burstMat.color.copy(mid).lerp(new THREE.Color(0xffffff), 0.86);
    for (const cloud of this.clouds) cloud.material.color.copy(mid);
    for (const s of this.shock) s.mat.uniforms.uColor.value.copy(mid);
  }

  setQuality(level) {
    this.quality = level;
    const harmRing = this.rings.find((r) => r.key === 'harm');
    const percRing = this.rings.find((r) => r.key === 'perc');
    if (percRing) percRing.mesh.visible = level === 'high';
    if (harmRing) harmRing.mesh.visible = level !== 'low';
    this.clouds[0].points.visible = level !== 'low';
    this.wire.visible = level !== 'low';
    if (this.wf) this.wf.visible = this.wfEnabled && level !== 'low';
  }

  /** 每次高潮只发一道波：占用一个空闲环，其余参数（宽窄/速度）在 update 里统一定义 */
  _shockWave(power, offset = 0) {
    const ring = this.shock.find((s) => !s.active);
    if (!ring) return;
    ring.active = true;
    ring.power = power;
    ring.t = -offset;
  }

  /**
   * 平面翻 180° 之后不再转回来：停住 → 所有柱子收进平面 → 从平面里升起来「归正」。
   *
   * 为什么可以在收进去那一刻把世界转角直接归零：地面只有同心圆和 24 道辐条，
   * 绕 X 轴转 180° 正对着看和 0° 完全一样；这时所有柱子高度正好是 0（托环也藏了），
   * 所以看不出这一下。柱子是按正常朝向升起来的，不用反转几何，倒影/托环也不用改符号。
   */
  triggerFlip() {
    if (this.flipT >= 0) return false;
    this.flipT = 0;
    this._released = false;
    this._surged = false;
    // 起手一点白，遮住「地面立起来」那一下的接缝
    this.flash = Math.max(this.flash, 0.06);
    this.aberration = Math.max(this.aberration, 0.004);
    return true;
  }

  _updateFlip(dt) {
    if (this.flipT < 0) return;
    this.flipT += dt;
    const turn = 0.95;    // 翻到背面
    const hold = 0.32;    // 停在背面，让「翻过去了」被看清
    const sink = 0.04;    // 所有柱子一起收进平面（为了 0.1s 内完成，只留 40ms）
    const total = turn + hold + sink + 1.2;

    // —— 翻过去 ——
    if (this.flipT < turn) {
      const k = this.flipT / turn;
      this.world.rotation.x = Math.PI * (1 - Math.pow(1 - k, 3));
      this.flipEdge = Math.abs(Math.sin(this.world.rotation.x));
      return;
    }

    // —— 到了背面就停住，不再往回翻 ——
    // 注意：归零之后不能再每帧写回 π，否则「释放」那一帧归零会被下一帧覆盖
    if (!this._released) this.world.rotation.x = Math.PI;
    this.flipEdge = 0;

    // 停稳之后开始收柱子（liftT 驱动 _barLift 的「收进去 → 升起来」）
    if (this.flipT >= turn + hold && this.liftT < 0) this.liftT = 0;

    if (this.flipT < turn + hold + sink) return;

    // 柱子全部收进平面（高度 = 0）的这一刻，把世界转角归零，见方法头注释
    if (!this._released) {
      this._released = true;
      this.world.rotation.x = 0;
      // 动作只有 0.1s，靠这三样把「完成感」延长到 1 秒多：
      // 一波冲击环 + 外环/地面的余辉 + 核心鼓胀
      this.beamPower = 1;
      this.beamT = 0;
      this.flash = Math.max(this.flash, 0.05);
      this.afterglow = 1;
      this.coreKick = Math.max(this.coreKick, 0.8);
      this._shockWave(0.9);
    }

    if (this.flipT >= total) {
      this.flipT = -1;
      this.flipEdge = 0;
      this.liftT = -1;
      this.lift = 0;
      this._released = false;
      this._surged = false;
    }
  }

  /** 关掉「高潮特效」时把正在播的东西一次性收干净，不然关完还在闪 */
  clearDropFX() {
    for (const s of this.shock) {
      s.active = false;
      s.mesh.visible = false;
    }
    this.beamT = -1;
    this.jetT = -1;
    if (this.jetLayers) {
      for (const b of this.jetLayers) { b.mesh.visible = false; b.mat.uniforms.uOpacity.value = 0; }
    }
    for (const b of this.beamLayers) {
      b.mesh.visible = false;
      b.mat.uniforms.uOpacity.value = 0;
    }
    this.pending.length = 0;
    this.pendingBurst = null;
    this.charge = 0;
    this.lift = 0;
    this.liftT = -1;
    this.afterglow = 0;
    this.flipT = -1;
    this.flipEdge = 0;
    this._released = false;
    this._surged = false;
    this.world.rotation.x = 0;
    this.flash = 0;
    this.aberration = 0;
    this.burst = 0;
    this.flare = 0;
    this.coreKick = 0;
    this.ringPulse = 0;
    this.compressT = -1;
    this.compress = 0;
    this.shockPower = 0;
    if (this.burstSprite) { this.burstSprite.visible = false; this.burstMat.opacity = 0; }
    if (this.flareSprite) { this.flareSprite.visible = false; this.flareMat.opacity = 0; }
  }

  /** 喷流光柱：横（左右贯穿）/ 竖（上下贯穿）两种，dir 给 'mix' 时随机取一种 */
  fireJet(power = 1, dir = 'h') {
    if (this.jetT >= 0) return;
    this.jetT = 0;
    this.jetPower = Math.max(0.4, Math.min(1, power));
    this.jetVertical = dir === 'v' || (dir === 'mix' && Math.random() < 0.5);
    this.flash = Math.max(this.flash, 0.03);
  }

  /** 光晕开关：关掉时立刻熄灭，不等自然衰减 */
  setHalo(enabled) {
    this.haloOn = !!enabled;
    if (this.haloOn || !this.burstSprite) return;
    this.burstSprite.visible = false;
    this.burstMat.opacity = 0;
  }

  /** 球体缩放开关：关掉后核心球不再随低频/鼓点涨缩 */
  setCorePulse(enabled) {
    this.corePulse = !!enabled;
  }

  setLayers(enabled) {
    this.layers = !!enabled;
  }

  setChoreography(enabled) {
    this.choreo.enabled = !!enabled;
  }

  /** 传入勾选的类型数组；空数组 = 每次随机抽一种 */
  setDropTypes(types) {
    this.dropTypes = Array.isArray(types) ? types.filter((v) => v >= 0 && v < 4) : [];
  }

  setAutoRotate(enabled) {
    this.autoRotate = !!enabled;
  }

  resize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /**
   * 高潮不再「检测到就立刻炸」：先给 90ms 的蓄力（柱子微微一缩、核心暗一下），
   * 再真正爆开。人耳对 100ms 以内的延迟不敏感，但视觉上「收→放」的重量差很多。
   */
  triggerDrop(power = 1, pure = false) {
    const p = Math.max(0.4, Math.min(1, power));
    if (this.pendingBurst) {
      // 正在蓄力时又来一次：合并成更猛的一下，不排队（排队会连炸，很吵）
      this.pendingBurst.power = Math.max(this.pendingBurst.power, p);
      this.pendingBurst.pure = this.pendingBurst.pure && pure;
      return;
    }
    this.pendingBurst = { power: p, at: this.clock + CHARGE_TIME, pure: !!pure };
  }

  /**
   * 一次高潮 = 基础层 + 主效果 + 可能的二次打击。
   *
   * 以前是「四选一」：一次只放一种效果，所以每次都只有一个动作，显得单薄。
   * 现在基础层（闪白、色差、核心鼓胀、星芒、环墙脉冲）每次都给，
   * 主效果只决定「谁是主角」，整体信息量翻了一倍但不会失去辨识度。
   */
  _fire(power, withCombo, pure = false) {
    const p = Math.max(0.4, Math.min(1, power));
    this.shockPower = p;
    // 运镜（推镜、倾斜、过冲）不算特效，任何模式下都给
    this.overshoot = Math.max(this.overshoot, 0.35 + p * 0.65);
    this.fovKick = Math.max(this.fovKick, 0.3 + p * 0.7);
    this.dropTiltTarget = Math.max(this.dropTiltTarget, p * 0.05);

    if (!withCombo) return;

    const picked = this.dropTypes;
    /* pure = 「只要选中的那个」：
     * 节拍触发的高潮走这条路，不叠公共层、不附带翻转、也不改随机轮换。
     * 随机（一个都没勾）时也只是随机抽一种，而不是「随机 + 全套 + 翻面」。 */
    if (pure) {
      const list = picked.length ? picked : [Math.floor(Math.random() * 4)];
      for (const v of list) this._variant(v, p, true);
      return;
    }
    if (picked.length) {
      // 勾了几个就一起放几个，公共层不加（选什么看到什么）
      for (const v of picked) this._variant(v, p, true);
      return;
    }
    // 自动：轮换一种 + 一层很淡的公共底，避免画面太空
    this.combo = (this.combo + 1) % 4;
    this._variant(this.combo, p, false);
    // 翻面在爆发的这一帧才起，跟蓄力节奏对上
    if (p >= 0.82) this.triggerFlip();
  }

  /**
   * v: 0 冲击波 / 1 光柱 / 2 压炸 / 3 色散
   * pure=true 时不叠加公共层（手动选样式就是这种）
   *
   * 力度分三档，形态跟着档次变：
   *   轻（<0.7）：只有一道波 + 轻微推镜，不闪屏
   *   中（0.7~0.85）：加星芒 + 光柱
   *   重（≥0.85）：全套 + 0.34s 后补第二道波 + 翻面
   */
  _variant(v, p, pure) {
    const tier = pure ? 3 : (p >= 0.85 ? 3 : p >= 0.7 ? 2 : 1);
    const k = tier === 3 ? 1 : tier === 2 ? 0.7 : 0.42;

    if (!pure) {
      this.flash = Math.max(this.flash, (0.014 + p * 0.022) * k);
      this.aberration = Math.max(this.aberration, (0.0016 + p * 0.004) * k);
      this.coreKick = Math.max(this.coreKick, (0.45 + p * 0.4) * k);
      this.ringPulse = Math.max(this.ringPulse, (0.5 + p * 0.4) * k);
      // 光柱型不叠星芒：一束竖光加一个十字，两团光会糊成一坨
      if (tier >= 2 && v !== 1) {
        this.flare = Math.max(this.flare, (0.4 + p * 0.45) * k);
        this.burst = Math.max(this.burst, (0.45 + p * 0.35) * k);
      }
      this.flareSpin += 0.4 + p * 0.4;
    } else {
      // 手动模式至少留一点核心鼓胀，不然只放一道波时像什么都没发生
      this.coreKick = Math.max(this.coreKick, 0.28 + p * 0.22);
      this.flareSpin += 0.4 + p * 0.4;
    }

    if (v === 0) {
      // 冲击波：只有地面那一道环
      this._shockWave(p);
      if (!pure && tier >= 2) { this.beamPower = 0.4; this.beamT = 0; }
    } else if (v === 1) {
      // 光柱：只有一道竖直光束
      this.beamPower = pure ? 1 : tier === 1 ? 0.65 : 1;
      this.beamT = 0;
      this.coreKick = Math.max(this.coreKick, pure ? 0.5 + p * 0.3 : 0.82 + p * 0.18);
      if (!pure && tier >= 3) this._shockWave(p, 0.08);
    } else if (v === 2) {
      // 压炸：柱子先压下去再弹起来，带一记轻微的二次冲击
      this.compressT = 0;
      // 压缩就是「压扁→弹起」，不推波也不起柱，所以不放 pending
      this.overshoot = Math.max(this.overshoot, 0.55 + p * 0.55);
      this.flash = Math.max(this.flash, (pure ? 0.03 + p * 0.03 : 0.02) * (pure ? 1 : k));
    } else {
      // 色散：白闪 + 色差 + 星芒，不推波也不起柱
      this.flash = Math.max(this.flash, (pure ? 0.07 + p * 0.08 : 0.03 + p * 0.05) * (pure ? 1 : k));
      this.aberration = Math.max(this.aberration, pure ? 0.009 + p * 0.014 : (0.004 + p * 0.008) * k);
      this.flare = Math.max(this.flare, pure ? 1 : (0.5 + p * 0.4) * k);
      if (!pure && tier >= 2) { this.beamPower = 0.25; this.beamT = 0; }
    }

    // 重档：补第二道波，落点更有回弹
    if (!pure && tier >= 3 && v !== 2) {
      this.pending.push({ at: this.clock + 0.34, power: p * 0.55 });
    }
  }

  /**
   * 柱子高度倍率（1 = 原位）：
   *   0~0.04s  所有柱子一起收进平面（1 → 0）
   *   0.04~0.10s 所有柱子同时冲到 195%，再落回
   * 没有错峰：整圈同一帧起、同一帧到顶，从倒影到归正完成一共 0.1s。
   * 冲起用缓出（起手最猛、接近顶端略收），比匀速更像被弹上去的。
   * t 只保留参数位（现在不用），方便以后想加回一点层次。
   */
  _barLift(t) {
    if (this.liftT < 0) return 1;
    const sink = 0.04;
    const rise = 0.06;
    if (this.liftT < sink) return 1 - this.liftT / sink;
    const lt = this.liftT - sink;
    if (lt <= 0) return 0;
    if (lt < rise) {
      const u = lt / rise;
      return 1 + 0.95 * (1 - Math.pow(1 - u, 2));   // 1 → 1.95，同一帧起
    }
    return 1 + 0.95 * Math.exp(-(lt - rise) * 7);   // 快速落回
  }

  _updateRing(ring, values, heightScale, boost, idle, time) {
    const { mesh, count, radius, w0, w1, maxH, bright, gradSpan } = ring;
    const grad = this.gradient;
    const dummy = this.dummy;

    for (let i = 0; i < count; i++) {
      const raw = values[i] || 0;
      const v = Math.min(1, Math.max(0, raw * heightScale));
      const t = count > 1 ? i / (count - 1) : 0;
      const angle = (i / count) * Math.PI * 2;
      const wave = 0.5 + 0.5 * Math.sin(time * 0.55 - i * 0.26);
      // 逐柱冲量：整圈一起缩放只是「环变高了」，没有蓄力感
      const barLift = this._barLift(t);
      const h = (0.03 + Math.pow(v, 1.05) * maxH + idle * (0.1 + 0.42 * wave)) * barLift;
      const w = ring.ribbon
        ? ((Math.PI * 2 * radius) / count) * (ring.ribbonGap || 1.04)
        : w0 + (w1 - w0) * t;

      dummy.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      dummy.rotation.set(0, -angle - Math.PI / 2, 0);
      dummy.scale.set(w, h, w);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      const gi = Math.round(t * (grad.length - 1) * gradSpan);
      const g = ring.colorKey && ring.colorKey !== 'gradient' ? this.colors[ring.colorKey] : grad[gi];
      const b = Math.min(1.5, 0.08 + Math.pow(v, 0.9) * bright + boost + idle * 0.55 * wave + Math.max(0, barLift - 1) * 0.5);
      this.tmpColor.setRGB(g.r * b, g.g * b, g.b * b);
      mesh.setColorAt(i, this.tmpColor);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  _updateReflection(values, heightScale, boost, idle, time) {
    const { count, radius, w0, w1, maxH, bright } = this.mainRing;
    const mesh = this.barRef;
    const grad = this.gradient;

    for (let i = 0; i < count; i++) {
      const raw = values[i] || 0;
      const v = Math.min(1, Math.max(0, raw * heightScale));
      const t = i / (count - 1);
      const angle = (i / count) * Math.PI * 2;
      const wave = 0.5 + 0.5 * Math.sin(time * 0.55 - i * 0.26);
      const barLift = this._barLift(t);
      const h = (0.03 + Math.pow(v, 1.05) * maxH + idle * (0.1 + 0.42 * wave)) * barLift;
      const w = w0 + (w1 - w0) * t;

      this.dummy.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      this.dummy.rotation.set(0, -angle - Math.PI / 2, 0);
      this.dummy.scale.set(w, -h * 0.45, w);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);

      const g = grad[Math.round(t * (grad.length - 1))];
      const b = Math.min(1.4, 0.06 + Math.pow(v, 0.9) * bright + boost);
      this.tmpColor.setRGB(g.r * b, g.g * b, g.b * b);
      mesh.setColorAt(i, this.tmpColor);
    }

    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  _updateHolds(sp, heightScale) {
    const { radius, w0, w1, maxH } = this.mainRing;
    const grad = this.gradient;
    for (let i = 0; i < BANDS; i++) {
      const t = i / (BANDS - 1);
      const angle = (i / BANDS) * Math.PI * 2;
      const v = Math.min(1, sp.value[i] * heightScale);
      const hv = Math.min(1, sp.hold[i] * heightScale);
      const y = 0.03 + Math.pow(hv, 1.05) * maxH;
      const barTop = 0.03 + Math.pow(v, 1.05) * maxH;
      const w = w0 + (w1 - w0) * t;
      const gap = y - barTop;
      // 翻转期间一律藏起来：托环不在 lift 的控制里，会跟着世界翻到背面
      const visible = this.flipT < 0 && gap > 0.015 && gap < 0.12;

      this.dummy.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
      this.dummy.rotation.set(0, -angle - Math.PI / 2, 0);
      this.dummy.scale.set(w * 1.02, visible ? 0.007 : 0, w * 1.02);
      this.dummy.updateMatrix();
      this.holdMesh.setMatrixAt(i, this.dummy.matrix);

      const g = grad[Math.round(t * (grad.length - 1))];
      const b = 0.25 + sp.hold[i] * 0.55;
      this.tmpColor.setRGB(g.r * b, g.g * b, g.b * b);
      this.holdMesh.setColorAt(i, this.tmpColor);
    }
    this.holdMesh.instanceMatrix.needsUpdate = true;
    if (this.holdMesh.instanceColor) this.holdMesh.instanceColor.needsUpdate = true;
  }

  update(sp, dt, time, mouse, orbit, fam) {
    if (orbit) this.orbit = orbit;
    const orb = this.orbit || { yaw: 0, pitch: 0, zoom: 7.55, lastActive: 0, dragging: false };

    this.clock += dt;
    this._updateFlip(dt);

    // 蓄力 → 爆发
    if (this.pendingBurst) {
      const left = this.pendingBurst.at - this.clock;
      this.charge = left > 0 ? Math.max(0, 1 - left / CHARGE_TIME) : 0;
      if (this.clock >= this.pendingBurst.at) {
        const p = this.pendingBurst.power;
        const pure = this.pendingBurst.pure;
        this.pendingBurst = null;
        this.charge = 0;
        this._fire(p, true, pure);
      }
    } else if (this.charge > 0) {
      this.charge = 0;
    }

    // 二次打击：到点了真的再发一道波（以前调 _fire(power,false)，那条路只推了镜头，
    // 环根本没发出去，等于白写）
    while (this.pending.length && this.pending[0].at <= this.clock) {
      const hit = this.pending.shift();
      this.shockPower = hit.power;
      this._shockWave(hit.power);
      this.ringPulse = Math.max(this.ringPulse, 0.35 * hit.power);
      this.flash = Math.max(this.flash, 0.022);
    }

    const kA = 1 - Math.exp(-dt / 0.16);
    const kB = 1 - Math.exp(-dt / 0.45);
    for (let i = 0; i < BANDS; i++) {
      this.echoA[i] += (sp.value[i] - this.echoA[i]) * kA;
      this.echoB[i] += (sp.value[i] - this.echoB[i]) * kB;
    }

    const idleTarget = Math.max(0, Math.min(1, 1 - sp.energy * 9));
    this.idleBlend += (idleTarget - this.idleBlend) * (1 - Math.exp(-dt / 1.6));

    const kickDrive = fam && fam.seeded ? fam.kickLevel : 0;
    this.thump = Math.max(this.thump * Math.exp(-dt * 7), Math.min(1, kickDrive * 3.5));

    if (this.wfEnabled) {
      for (let k = 0; k < 6; k++) {
        const kk = 1 - Math.exp(-dt / (0.12 + k * 0.12));
        const arr = this.wfLag[k];
        for (let i = 0; i < BANDS; i++) arr[i] += (sp.value[i] - arr[i]) * kk;
      }
      let wi = 0;
      for (let k = 0; k < 6; k++) {
        const radius = 5.3 + k * 0.3;
        const fade = 0.034 * (1 - k / 8);
        const arr = this.wfLag[k];
        for (let i = 0; i < BANDS; i++) {
          const tt = i / BANDS;
          const angle = tt * Math.PI * 2;
          const v = arr[i];
          this.dummy.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
          this.dummy.rotation.set(0, -angle - Math.PI / 2, 0);
          const wseg = ((Math.PI * 2 * radius) / BANDS) * 1.02;
          this.dummy.scale.set(wseg, 0.012 + Math.pow(v, 1.15) * 0.26, wseg);
          this.dummy.updateMatrix();
          this.wf.setMatrixAt(wi, this.dummy.matrix);
          const g = this.gradient[Math.round(tt * (BANDS - 1))];
          const b = fade * (0.35 + v * 1.4);
          this.tmpColor.setRGB(g.r * b, g.g * b, g.b * b);
          this.wf.setColorAt(wi, this.tmpColor);
          wi += 1;
        }
      }
      this.wf.instanceMatrix.needsUpdate = true;
      if (this.wf.instanceColor) this.wf.instanceColor.needsUpdate = true;
    }

    // 向上冲量：100ms 顶起来，再慢慢落回原位。纯几何量，不参与相机
    if (this.liftT >= 0) {
      this.liftT += dt;
      const lt = this.liftT;
      this.lift = lt < 0.1 ? lt / 0.1 : Math.exp(-(lt - 0.1) * 2.3);

      // 最后一根柱子冲顶的那一帧：秒切配色。
      // 放在 liftT 自增之后，否则比实际冲顶晚 1~2 帧（柱子已经在落了）
      if (this.flipT >= 0 && !this._surged && lt >= 0.05) {
        this._surged = true;
        if (typeof this.onRight === 'function') this.onRight();
      }

      if (lt > 2.6) { this.lift = 0; this.liftT = -1; }
    }

    this.overshoot *= Math.exp(-dt * 2.4);
    this.fovKick *= Math.exp(-dt * 3.2);
    this.dropTiltTarget *= Math.exp(-dt * 2.2);
    // 俯仰冲刺不能瞬间赋值，否则相机在一帧内平移半米，看起来是画面跳了一下
    this.dropTilt += (this.dropTiltTarget - this.dropTilt) * (1 - Math.exp(-dt / 0.16));
    this.flash *= Math.exp(-dt * 4.5);
    this.aberration *= Math.exp(-dt * 5.5);
    this.coreKick *= Math.exp(-dt * 5.2);
    this.burst *= Math.exp(-dt * 3.2);
    this.flare *= Math.exp(-dt * 5.4);
    this.ringPulse *= Math.exp(-dt * 3.6);
    this.afterglow *= Math.exp(-dt * 2.0);   // 约 1.5s 收到 5%

    if (this.compressT >= 0) {
      this.compressT += dt;
      const t = this.compressT;
      if (t < 0.16) {
        this.compress = -0.32 * (t / 0.16);
      } else if (t < 0.62) {
        this.compress = -0.32 + 1.32 * ((t - 0.16) / 0.46);
      } else {
        this.compress = 0;
        this.compressT = -1;
      }
    } else {
      this.compress *= Math.exp(-dt * 6);
    }

    const boost = this.overshoot * 0.16 + this.lift * 0.12;
    // 归正时每根柱子自己蓄力→冲起（在 _updateRing 里按序号错开），
    // 这里的 lift 只留给托环/倒影，幅度小
    const heightScale = (1 + this.overshoot * 0.16 + this.lift * 0.12)
      * (1 + this.compress * 0.5) * (1 - this.charge * 0.22);

    const main = this.mainRing;

    const layered = this.layers && fam && fam.seeded;

    this._updateRing(this.rings[0], layered ? fam.kick : sp.value, heightScale, boost, this.idleBlend * 0.8, time);
    this._updateRing(main, sp.value, heightScale, boost, this.idleBlend, time);
    this._updateRing(this.rings[2], layered ? fam.harm : this.echoA, 1, boost * 0.4, this.idleBlend * 0.5, time);
    this._updateRing(this.rings[3], layered ? fam.perc : this.echoB, 1, boost * 0.2, this.idleBlend * 0.35, time);

    this._updateReflection(sp.value, heightScale, boost, this.idleBlend, time);
    this._updateHolds(sp, heightScale);

    // 关掉「球体缩放」时保持原尺寸：不给起伏，也不给高潮鼓胀
    const coreScale = this.corePulse
      ? 1 + sp.bass * 0.42 + sp.beat * 0.22 - sp.build * 0.12 + this.idleBlend * 0.02 * Math.sin(time * 0.5) + this.coreKick * 0.4
      : 1;
    this.coreGroup.scale.setScalar(coreScale);
    this.coreGroup.rotation.y += dt * 0.16 * (1 - this.idleBlend * 0.5);
    this.coreGroup.position.y = 0.92 + Math.sin(time * 0.7) * 0.04;
    this.wire.rotation.y -= dt * 0.42;
    this.wire.rotation.x += dt * 0.11;
    // 「光晕」不只是高潮那一下的白光，球体本身那层加色辉光也算：
    // 关掉时把它压到三分之一，肉眼立刻能看出区别，不然开关像是没生效
    // 关就彻底关：不留残余辉光，球体只剩线框
    const glow = this.haloOn ? 1 : 0;
    this.coreMat.uniforms.uIntensity.value = (0.42 + sp.energy * 0.55 + sp.build * 0.5) * glow * (1 - this.charge * 0.45);
    this.wireMat.opacity = 0.09 + sp.mid * 0.26;

    for (const cloud of this.clouds) {
      cloud.rot += dt * cloud.speed * (1 + sp.drop * 3.5) * (1 - this.idleBlend * 0.55);
      cloud.points.rotation.y = cloud.rot;
      cloud.material.opacity = cloud.baseOpacity * (0.6 + sp.high * 0.8 + sp.drop * 0.3);
      cloud.points.scale.setScalar(1 + sp.bass * 0.05 + sp.drop * 0.06 + this.thump * 0.04);
    }

    // 翻转经过侧面时把地面纹路点亮：这一下就是「阵法展开」的节拍
    this.floorMat.uniforms.uIntensity.value = 0.055 + sp.bass * 0.16 + sp.drop * 0.12
      + (this.flipEdge || 0) * 0.42 + this.afterglow * 0.26;
    if (this.floorMesh) this.floorMesh.scale.setScalar(1 - this.thump * 0.015);
    this.ringMat.opacity = 0.1 + sp.bass * 0.28 + sp.drop * 0.2 + this.ringPulse * 0.3
      + (this.flipEdge || 0) * 0.5 + this.afterglow * 0.3;

    for (const s of this.shock) {
      if (!s.active) {
        if (s.mesh.visible) s.mesh.visible = false;
        continue;
      }
      s.t += dt;
      // t < 0 是排队等自己的延迟，不能画出来
      if (s.t < 0) {
        s.mesh.visible = false;
        continue;
      }
      const k = s.t / SHOCK_LIFE;
      if (k >= 1) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      // 更快推出去，同时带子更宽，看起来是一道厚实的墙而不是一根细线
      const scale = 1.3 + k * 7.2;
      s.mesh.visible = true;
      s.mesh.scale.setScalar(scale);
      s.mat.uniforms.uWidth.value = 0.34 / scale;
      s.mat.uniforms.uOpacity.value = Math.pow(1 - k, 1.9) * 0.85 * s.power;
    }

    if (this.beamT >= 0) {
      this.beamT += dt;
      const k = this.beamT / BEAM_LIFE;
      if (k >= 1) {
        this.beamT = -1;
        for (const b of this.beamLayers) { b.mesh.visible = false; b.mat.uniforms.uOpacity.value = 0; }
      } else {
        const grow = 1 - Math.pow(1 - Math.min(1, k * 3.6), 2.2);
        const height = (0.45 + grow * 3.1) * (0.55 + this.shockPower * 0.45);
        const shrink = 1 - k * 0.45;
        const op = Math.pow(1 - k, 1.15) * this.shockPower * this.beamPower;
        // 只绕 Y 轴朝向相机：竖直方向不能跟着转，否则光柱会倒
        const face = Math.atan2(this.camera.position.x, this.camera.position.z);
        for (const b of this.beamLayers) {
          b.mesh.visible = true;
          b.mesh.rotation.y = face;
          b.mesh.scale.set(shrink, height, shrink);
          b.mat.uniforms.uTime.value = this.beamT;
          b.mat.uniforms.uOpacity.value = b.weight * op;
        }
      }
    }

    if (this.jetT >= 0) {
      this.jetT += dt;
      const k = this.jetT / JET_LIFE;
      if (k >= 1) {
        this.jetT = -1;
        for (const b of this.jetLayers) { b.mesh.visible = false; b.mat.uniforms.uOpacity.value = 0; }
      } else {
        const face = Math.atan2(this.camera.position.x, this.camera.position.z);
        const grow = 1 - Math.pow(1 - Math.min(1, k * 3.2), 2.4);
        const vert = !!this.jetVertical;
        // 竖着喷要更长：画面高度比宽度小一半，用横着那套长度会显得短一截。
        // 长度只要「刚好冲出画面」就够：以前拉到 52 个单位（画面的 10 倍），
        // 屏幕上永远只看得到贴着核心的那一小截，渐变和衰减全被推到画面外了。
        const len = vert ? 7 + grow * 15 : 6 + grow * 18;
        const thick = (0.7 + grow * 0.5) * (vert ? 1.05 : 1);
        const op = Math.pow(1 - k, 1.25) * this.jetPower;
        for (const b of this.jetLayers) {
          b.mesh.visible = true;
          // 先绕自身 Z 转 90° 把长轴立起来，再绕 Y 面向相机 —— 这时候光带还是正对镜头的
          b.mesh.rotation.set(0, face, vert ? Math.PI * 0.5 : 0);
          b.mesh.scale.set(len, b.height * thick, 1);
          b.mat.uniforms.uOpacity.value = b.weight * op;
          b.mat.uniforms.uTime.value = time;
        }
      }
    }

    // 中心白光：一边膨胀一边变淡，尺寸很快盖过核心球，看得到「光涌出来」
    if (this.haloOn && this.burst > 0.012) {
      const b = Math.min(1, this.burst);
      const grow = 1 - b;
      // 尺寸和不透明度都砍过：原来 10.8 单位 + 0.95 不透明度，整块屏幕会白掉一下
      const s = 1.3 + grow * 6.0;
      this.burstSprite.visible = true;
      this.burstSprite.scale.set(s, s, 1);
      this.burstSprite.position.y = this.coreGroup.position.y;
      this.burstMat.opacity = Math.pow(b, 1.7) * 0.5;
    } else if (this.burstSprite.visible) {
      this.burstSprite.visible = false;
      this.burstMat.opacity = 0;
    }

    // 十字星芒：高潮瞬间在核心位置炸一下，随基础层一起衰减
    if (this.flare > 0.012) {
      const f = Math.min(1, this.flare);
      const s = 3.6 + f * 3.8 + this.coreKick * 1.6;
      this.flareSprite.visible = true;
      this.flareSprite.scale.set(s, s * (0.92 + 0.08 * Math.sin(time * 3.3)), 1);
      this.flareSprite.position.y = this.coreGroup.position.y;
      this.flareMat.rotation = this.flareSpin + time * 0.2;
      this.flareMat.opacity = Math.pow(f, 1.3) * 0.72;
    } else if (this.flareSprite.visible) {
      this.flareSprite.visible = false;
      this.flareMat.opacity = 0;
    }

    const bpmFactor = Math.min(1.55, Math.max(0.7, (sp.bpm || 100) / 100));
    if (this.autoRotate) {
      this.spin += dt * (0.05 * bpmFactor + this.overshoot * 0.04 + this.idleBlend * 0.004);
    }
    const choreo = this.choreo;
    const now = performance.now();
    const userActive = orb.dragging || (orb.lastActive > 0 && now - orb.lastActive < 90000);
    if (choreo.enabled && !userActive) {
      choreo.timer += dt;
      if (choreo.timer >= choreo.interval) {
        choreo.timer = 0;
        choreo.interval = (38 + Math.random() * 24) / bpmFactor;
        let next = Math.floor(Math.random() * SHOTS.length);
        if (next === choreo.index) next = (next + 1) % SHOTS.length;
        choreo.index = next;
        choreo.targetPhi = SHOTS[next].phi;
        choreo.targetZoom = SHOTS[next].zoom;
      }
      const k = 1 - Math.exp(-dt / 2.0);
      choreo.phi += (choreo.targetPhi - choreo.phi) * k;
      choreo.zoom += (choreo.targetZoom - choreo.zoom) * k;
    } else if (userActive) {
      choreo.timer = 0;
    }

    const theta = this.spin + orb.yaw + mouse.x * 0.15;
    const phi = Math.min(1.45, Math.max(0.9, BASE_PHI + orb.pitch + choreo.phi + this.dropTilt - mouse.y * 0.1));
    const framing = Math.min(1, Math.max(0.82, 1.75 / Math.max(1, this.camera.aspect)));
    // 广角只改透视、长焦只压纵深：按视野角对距离做部分补偿（0.55 次方），
    // 不补偿的话 60° 会把整个环推成画面中间的一枚小盘子。
    const camFov = orb.fov || 40;
    const fovComp = Math.pow(
      Math.tan((40 * Math.PI) / 360) / Math.tan((camFov * Math.PI) / 360),
      0.35
    );
    const radius =
      (orb.zoom * choreo.zoom * framing * fovComp - sp.bass * 0.2 - sp.beat * 0.1) * (1 - sp.build * 0.05);

    // 镜头抖动：两个低频正弦叠加出"手持"感。
    // 之前用逐帧 Math.random()，等于给相机灌白噪声，看起来不是震动而是画面在抖；
    // 现在起振有 0.1s 缓入，幅度也收到原来的三分之一。
    this.shakeT += dt;
    const shakeTarget = this.overshoot * 0.9 + this.thump * 0.45;
    this.shakeEnv += (shakeTarget - this.shakeEnv) * (1 - Math.exp(-dt / 0.1));
    const kx = Math.sin(this.shakeT * 8.7) * 0.62 + Math.sin(this.shakeT * 15.3 + 1.7) * 0.38;
    const ky = Math.sin(this.shakeT * 6.9 + 2.4) * 0.62 + Math.sin(this.shakeT * 18.1 + 0.5) * 0.38;
    const sx = kx * this.shakeEnv * 0.019;
    const sy = ky * this.shakeEnv * 0.015;

    this.camera.position.set(
      Math.sin(phi) * Math.sin(theta) * radius + sx,
      Math.cos(phi) * radius + 0.1 + sy,
      Math.sin(phi) * Math.cos(theta) * radius - sx * 0.6
    );
    // 抖动主要作用在看向的点上，读起来是"镜头晃"，而不是整个世界平移
    this.camera.lookAt(sx * 1.6, 0.72 + sy * 1.6, 0);

    const fovTarget = camFov + this.fovKick * 4.5;
    this.fovEase += (fovTarget - this.fovEase) * (1 - Math.exp(-dt / 0.085));
    const fov = this.fovEase;
    if (Math.abs(fov - this.lastFov) > 0.005) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
      this.lastFov = fov;
    }
  }

  dispose() {
    for (const d of this.disposables) if (d && d.dispose) d.dispose();
    this.dotTexture.dispose();
  }
}
