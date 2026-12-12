/**
 * 内置试听曲：壁纸里没有系统声音时，用包内的 ogg 带动画面。
 *
 * 三条约束决定了这里的写法：
 *  1. WE 的 CEF 不允许随便读本地文件（fetch/XHR 常被 CORS 挡），所以走 <audio> 元素
 *     而不是 decodeAudioData；
 *  2. <audio> 的自动播放可能被拦，被拦时要等第一次鼠标/按键再重试 —— 壁纸里用户
 *     迟早要动鼠标，所以一定会成功，只是晚一点；
 *  3. 万一 createMediaElementSource 在 file:// 下拿不到数据（静音），不能就这么僵着，
 *     退化成按 BPM 合成的频段，至少节拍和高潮还能看出来。
 */

import TRACKS_JSON from './audio-tracks.json';

const BANDS = 64;

/* 曲目清单由 build.mjs 扫 audio/ 生成（src/audio-tracks.json），编译时内联进来：
 * 导入音乐 = 把文件丢进 audio/ 再构建一次。这里留一份兜底，防止清单为空时没有曲目。 */
const FALLBACK_TRACKS = [
  { file: 'audio/halftime-84.ogg', name: 'Half Time', bpm: 84 },
  { file: 'audio/downtempo-96.ogg', name: 'Downtempo', bpm: 96 },
  { file: 'audio/ambient-70.ogg', name: 'Ambient', bpm: 70 },
  { file: 'audio/pulse-128.ogg', name: 'Pulse', bpm: 128 },
];

export const DEMO_TRACKS = (Array.isArray(TRACKS_JSON) && TRACKS_JSON.length)
  ? TRACKS_JSON
  : FALLBACK_TRACKS;

const LS_KEY = 'spectrum-ring-demo-audio';

/** WE 的 file 属性给的是 Windows 绝对路径（可能带空格），<audio> 要 URL */
function toFileUrl(p) {
  if (!p) return '';
  const raw = String(p).trim();
  if (/^(https?|blob|data|file):/i.test(raw)) return raw;
  let s = raw.replace(/\\/g, '/');
  if (/^[a-zA-Z]:\//.test(s)) s = 'file:///' + s;
  else if (s.startsWith('//')) s = 'file:' + s;
  return encodeURI(s).replace(/#/g, '%23').replace(/\?/g, '%3F');
}

function baseName(p) {
  const s = String(p || '').replace(/\\/g, '/');
  const i = s.lastIndexOf('/');
  return decodeURI(i >= 0 ? s.slice(i + 1) : s) || '自定义歌曲';
}

export class DemoAudio {
  constructor(opts = {}) {
    this.mode = opts.mode || 'auto';          // auto | demo | off
    this.volume = typeof opts.volume === 'number' ? opts.volume : 0.7;
    this.index = Math.max(0, Math.min(DEMO_TRACKS.length - 1, opts.index | 0));
    this.onState = opts.onState || (() => {});

    this.bands = new Float32Array(BANDS);
    this.peak = new Float32Array(BANDS);

    this.ctx = null;
    this.el = null;
    this.analyser = null;
    this.gain = null;
    this.freq = null;

    this.playing = false;
    this.driving = false;       // 这一帧是不是由内置曲驱动画面
    this.loaded = false;
    this.failed = false;        // 文件缺失 / 解码失败
    this.blocked = false;       // 等着用户第一次交互
    this.fallback = false;      // analyser 没数据，改用合成频段
    this.silentFrames = 0;
    this.sysSilentFor = 0;
    this.lastState = '';
    this.custom = null;      // WE 属性里选的自定义歌曲 { url, name, raw }

    this._gestureArmed = false;
    this._onGesture = () => {
      this.blocked = false;
      this.play();
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
  }

  /* ---------------- 生命周期 ---------------- */

  track() {
    return DEMO_TRACKS[this.index] || DEMO_TRACKS[0];
  }

  /** 实际播放的地址：WE 里选了自定义歌曲就优先用它 */
  source() {
    return this.custom ? this.custom.url : this.track().file;
  }

  title() {
    return this.custom ? this.custom.name : this.track().name;
  }

  bpmOf() {
    return this.custom ? 100 : this.track().bpm;
  }

  /** WE 属性「自定义歌曲」：路径可以是绝对路径，也可以是包内相对路径 */
  setCustomPath(path) {
    const url = toFileUrl(path);
    if (!url) { this.clearCustom(); return; }
    if (this.custom && this.custom.url === url) return;
    const wasPlaying = this.playing;
    this.custom = { url, name: baseName(path), raw: String(path) };
    this.silentFrames = 0;
    this.fallback = false;
    this.failed = false;
    if (this.el) {
      this.el.src = url;
      this.el.load();
    }
    this._emit(true);
    if (wasPlaying) this.play();
  }

  clearCustom() {
    if (!this.custom) return;
    const wasPlaying = this.playing;
    this.custom = null;
    this.failed = false;
    if (this.el) {
      this.el.src = this.source();
      this.el.load();
    }
    this._emit(true);
    if (wasPlaying) this.play();
  }

  _ensure() {
    if (this.ctx) return true;
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) { this.failed = true; return false; }
    try {
      this.ctx = new Ctor();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = this.volume;
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.72;
      this.analyser.minDecibels = -95;
      this.analyser.maxDecibels = -12;
      this.freq = new Uint8Array(this.analyser.frequencyBinCount);

      this.el = document.createElement('audio');
      this.el.loop = true;
      this.el.preload = 'auto';
      this.el.src = this.source();
      this.el.addEventListener('error', () => {
        this.failed = true;
        this.playing = false;
        this.driving = false;
        this._emit(true);
      });
      this.el.addEventListener('canplay', () => { this.loaded = true; this._emit(true); });

      const src = this.ctx.createMediaElementSource(this.el);
      src.connect(this.analyser);
      this.analyser.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      this.srcNode = src;
      return true;
    } catch (err) {
      this.failed = true;
      return false;
    }
  }

  _armGesture() {
    if (this._gestureArmed) return;
    this._gestureArmed = true;
    const opts = { once: true, passive: true, capture: true };
    for (const ev of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
      window.addEventListener(ev, this._onGesture, opts);
    }
  }

  play() {
    if (this.mode === 'off' || this.failed) return Promise.resolve(false);
    if (!this._ensure()) return Promise.resolve(false);
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this.el.volume = 1;
    const p = this.el.play();
    if (!p || !p.then) return Promise.resolve(true);
    return p.then(() => {
      this.playing = true;
      this.blocked = false;
      this._emit(true);
      return true;
    }).catch(() => {
      this.playing = false;
      this.blocked = true;
      this._armGesture();
      this._emit(true);
      return false;
    });
  }

  pause() {
    if (this.el) {
      try { this.el.pause(); } catch (err) { /* noop */ }
    }
    this.playing = false;
    this.driving = false;
    this._emit(true);
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
  }

  next(dir = 1) {
    const wasPlaying = this.playing;
    this.custom = null;      // 手动换曲 = 不想要自定义那首了
    this.index = (this.index + dir + DEMO_TRACKS.length) % DEMO_TRACKS.length;
    this.silentFrames = 0;
    this.fallback = false;
    if (this.el) {
      this.el.src = this.source();
      this.el.load();
    }
    this._emit(true);
    if (wasPlaying) this.play();
  }

  setTrack(i) {
    const n = Math.max(0, Math.min(DEMO_TRACKS.length - 1, i | 0));
    if (n === this.index && !this.custom) return;
    const wasPlaying = this.playing;
    this.custom = null;
    this.index = n;
    this.silentFrames = 0;
    this.fallback = false;
    if (this.el) {
      this.el.src = this.source();
      this.el.load();
    }
    this._emit(true);
    if (wasPlaying) this.play();
  }

  setMode(mode) {
    if (mode !== 'auto' && mode !== 'demo' && mode !== 'off') return;
    this.mode = mode;
    if (mode === 'off') this.pause();
    else if (mode !== 'auto') this.play();
    this._emit(true);
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, Number(v) || 0));
    if (this.gain) {
      // 0 也要留一点点：完全 0 会被当成「关掉了内置曲」，音量靠这里调更符合直觉
      this.gain.gain.value = this.volume;
    }
    this._emit(true);
  }

  info() {
    return {
      index: this.index,
      name: this.title(),
      file: this.custom ? this.custom.raw : this.track().file,
      bpm: this.bpmOf(),
      custom: !!this.custom,
      playing: this.playing,
      blocked: this.blocked,
      failed: this.failed,
      fallback: this.fallback,
      mode: this.mode,
      position: this.el ? this.el.currentTime || 0 : 0,
      duration: this.el && this.el.duration && isFinite(this.el.duration) ? this.el.duration : 0,
    };
  }

  _emit(force) {
    const s = [
      this.mode, this.playing, this.blocked, this.failed, this.index, this.fallback,
    ].join('|');
    if (!force && s === this.lastState) return;
    this.lastState = s;
    this.onState(this.info());
  }

  /* ---------------- 每帧 ---------------- */

  /**
   * sysActive：系统音频当前有没有声音（来自 WE 的频谱）。
   * auto 模式下有系统声音就让位，安静 1.5 秒后再把内置曲接回来。
   */
  tick(dt, sysActive, hosted = true) {
    if (this.mode === 'off') {
      this.driving = false;
      this.bands.fill(0);
      return;
    }
    // 网页版不自动开：用户自己选了「只用内置曲」才放，免得一进页面就出声
    if (this.mode === 'auto' && !hosted) {
      if (this.playing) this.pause();
      this.driving = false;
      for (let i = 0; i < BANDS; i++) this.bands[i] *= 0.86;
      return;
    }
    if (this.mode === 'auto') {
      if (sysActive) {
        this.sysSilentFor = 0;
        if (this.playing) this.pause();
      } else {
        this.sysSilentFor += dt;
        // blocked 时不要再每帧调 play()：失败会一直 reject，白刷控制台
        if (!this.playing && !this.failed && !this.blocked && this.sysSilentFor > 1.5) this.play();
      }
    } else if (this.mode === 'demo' && !this.playing && !this.failed && !this.blocked) {
      this.play();
    }

    if (!this.playing) {
      this.driving = false;
      // 不驱动时把频段收回去，避免画面停在最后一帧的柱子上
      for (let i = 0; i < BANDS; i++) this.bands[i] *= 0.86;
      return;
    }

    this.driving = true;
    if (this.analyser && !this.fallback) {
      this.analyser.getByteFrequencyData(this.freq);
      this._fromAnalyser();
      let sum = 0;
      for (let i = 0; i < BANDS; i++) sum += this.bands[i];
      // 连续 90 帧（约 1.5 秒）全零：多半是 file:// 下 MediaElementSource 被静音了
      if (sum < 0.02) {
        this.silentFrames += 1;
        if (this.silentFrames > 90) this.fallback = true;
      } else {
        this.silentFrames = 0;
      }
    }
    if (this.fallback) this._fromSynth(this.el ? this.el.currentTime || 0 : performance.now() / 1000);

    // 峰值保持：柱子往下掉得比涨得慢，看起来才不像抽风
    for (let i = 0; i < BANDS; i++) {
      const v = this.bands[i];
      this.peak[i] = v > this.peak[i] ? v : this.peak[i] * 0.88 + v * 0.12;
    }
  }

  _fromAnalyser() {
    const sr = this.ctx.sampleRate;
    const bins = this.freq.length;
    const nyq = sr / 2;
    const fMin = 34;
    const fMax = Math.min(16000, nyq * 0.92);
    const ratio = Math.pow(fMax / fMin, 1 / BANDS);
    for (let i = 0; i < BANDS; i++) {
      const f0 = fMin * Math.pow(ratio, i);
      const f1 = f0 * ratio;
      const b0 = Math.max(0, Math.floor((f0 / nyq) * bins));
      const b1 = Math.min(bins - 1, Math.max(b0, Math.ceil((f1 / nyq) * bins)));
      let peak = 0;
      for (let b = b0; b <= b1; b += 1) if (this.freq[b] > peak) peak = this.freq[b];
      // 高频能量天生低，抬一抬才不会右边一排全趴着
      const tilt = 1 + i / BANDS * 0.85;
      this.bands[i] = Math.min(1, Math.pow(peak / 255, 0.82) * tilt);
    }
  }

  /** 兜底：按 BPM 合成一条“像频谱”的东西，节拍和高潮仍然对得上 */
  _fromSynth(t) {
    const bpm = this.bpmOf() || 100;
    const beat = 60 / bpm;
    const phase = (t % beat) / beat;
    const kick = Math.exp(-phase * 7.5);
    const hatPhase = ((t * 2) % 1);
    const hat = Math.exp(-hatPhase * 22) * 0.55;
    const wob = 0.5 + 0.5 * Math.sin(t * 0.9);
    for (let i = 0; i < BANDS; i++) {
      const k = i / BANDS;
      const lowTilt = Math.exp(-k * 4.2);
      const hiTilt = Math.pow(k, 2.4);
      let v = 0.10 + wob * 0.10 * Math.exp(-Math.abs(k - 0.35) * 4);
      v += kick * lowTilt * 0.95;
      v += hat * hiTilt * 0.85;
      this.bands[i] = Math.min(1, v);
    }
  }

  /** 把频段写进 adapter 的数组，后面所有消费方（频谱柱、电平条、节拍）不用改 */
  writeInto(dst) {
    for (let i = 0; i < BANDS && i < dst.length; i += 1) dst[i] = this.bands[i];
  }
}

/* ---------------- 记住用户的选择 ---------------- */

export function loadDemoPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (!raw) return {};
    return {
      mode: raw.mode === 'demo' || raw.mode === 'off' ? raw.mode : 'auto',
      index: Number.isFinite(raw.index) ? raw.index : 0,
      volume: Number.isFinite(raw.volume) ? raw.volume : 0.7,
    };
  } catch (err) {
    return {};
  }
}

export function saveDemoPrefs(demo) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({
      mode: demo.mode, index: demo.index, volume: demo.volume,
    }));
  } catch (err) { /* 隐私模式 / 配额满了就算了 */ }
}
