export const BANDS = 64;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

const PITCH_WORKLET = `
class PitchShift extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: 'ratio', defaultValue: 1, minValue: 0.5, maxValue: 2, automationRate: 'k-rate' }];
  }
  constructor() {
    super();
    this.G = Math.max(1024, Math.round(sampleRate * 0.085));
    this.N = 32768;
    this.bufs = [];
    this.w = 0;
    this.d = 0;
    this.ratio = 1;
  }
  read(buf, pos) {
    let p = pos % this.N;
    if (p < 0) p += this.N;
    const i0 = p | 0;
    const i1 = i0 + 1 >= this.N ? 0 : i0 + 1;
    const f = p - i0;
    return buf[i0] + (buf[i1] - buf[i0]) * f;
  }
  process(inputs, outputs, params) {
    const input = inputs[0] || [];
    const output = outputs[0];
    if (!output || !output.length) return true;
    const chans = output.length;
    const n = output[0].length;
    const ratio = params.ratio[0];

    while (this.bufs.length < chans) this.bufs.push(new Float32Array(this.N));

    // 直通：不做处理也要写缓冲，切回来时不会跳变
    if (Math.abs(ratio - 1) < 0.0008) {
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < chans; c++) {
          const src = input[c] || input[0];
          const v = src ? src[i] : 0;
          this.bufs[c][this.w] = v;
          output[c][i] = v;
        }
        this.w = (this.w + 1) % this.N;
      }
      this.ratio = 1;
      return true;
    }

    const G = this.G;
    const step = 1 - ratio;
    const G2 = G * 0.5;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < chans; c++) {
        const src = input[c] || input[0];
        this.bufs[c][this.w] = src ? src[i] : 0;
      }
      this.d += step;
      if (this.d >= G) this.d -= G;
      else if (this.d < 0) this.d += G;

      const w1 = 0.5 - 0.5 * Math.cos((2 * Math.PI * this.d) / G);
      const w2 = 1 - w1;
      let d2 = this.d + G2;
      if (d2 >= G) d2 -= G;

      for (let c = 0; c < chans; c++) {
        const buf = this.bufs[c];
        const a = this.read(buf, this.w - this.d);
        const b = this.read(buf, this.w - d2);
        output[c][i] = a * w1 + b * w2;
      }
      this.w = (this.w + 1) % this.N;
    }
    this.ratio = ratio;
    return true;
  }
}
registerProcessor('pitch-shift', PitchShift);
`;


// 录制取音：在变调之后、音量之前抓 PCM，攒满 20ms 发给主线程
const RECORD_WORKLET = `
class RecordTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.n = Math.round(sampleRate / 50);
    this.buf = [new Float32Array(this.n), new Float32Array(this.n)];
    this.i = 0;
  }
  process(inputs, outputs) {
    const input = inputs[0] || [];
    const out = outputs[0] || [];
    const l = input[0];
    const r = input[1] || input[0];
    const len = l ? l.length : 0;
    for (let i = 0; i < len; i++) {
      this.buf[0][this.i] = l ? l[i] : 0;
      this.buf[1][this.i] = r ? r[i] : 0;
      this.i++;
      if (this.i >= this.n) {
        this.port.postMessage([this.buf[0].slice(0), this.buf[1].slice(0)]);
        this.i = 0;
      }
    }
    // 输出静音，只为让节点被持续拉取
    for (let c = 0; c < out.length; c++) out[c].fill(0);
    return true;
  }
}
registerProcessor('record-tap', RecordTap);
`;

const AUDIO_RE = /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)$/i;

/** 环形缓冲的线性插值读取：AudioWorklet 版和 ScriptProcessor 兜底版共用 */
function readRing(buf, pos, n) {
  let p = pos % n;
  if (p < 0) p += n;
  const i0 = p | 0;
  const i1 = i0 + 1 >= n ? 0 : i0 + 1;
  const f = p - i0;
  return buf[i0] + (buf[i1] - buf[i0]) * f;
}

export class AudioAdapter {
  constructor({ onState, onPlaylist } = {}) {
    this.bands = new Float32Array(BANDS);
    this.mode = 'idle';
    this.gain = 1;
    this.label = '';
    this.volume = 100;
    this.onState = onState || (() => {});
    this.onPlaylist = onPlaylist || (() => {});

    this.ctx = null;
    this.analyser = null;
    this.data = null;
    this.ranges = null;
    this.sampleRate = 44100;

    this.audioEl = null;
    this.elementSource = null;
    this.micSource = null;
    this.stream = null;
    this.objectUrl = null;

    this.playlist = [];
    this.index = 0;
    this.rate = 1;
    this.semitones = 0;
    this.pitchNode = null;
    this.pitchKind = null;       // 'worklet' | 'script'
    this.pitchRatio = 1;
    this.pitchFailed = false;   // 两条路都不通时才置真（用来提示，而不是静默失效）
    this.pitchReady = false;
    this.pitchLoading = null;
    this.playMode = 'seq';
    this.masterGain = null;
    this.limiter = null;        // 音量超过 100% 时的软限幅
    this.tapNode = null;
    this.tapModule = null;

    this.lastPushAt = -1e9;
    this.hostLevel = 0;     // 系统音频的原始电平（bands 可能被内置试听曲覆盖，这个不会）
    this.synthTime = 0;
    this.hosted = false;
    this.noise = new Float32Array(BANDS);
    for (let i = 0; i < BANDS; i++) this.noise[i] = Math.random();

    this.hosted = this._detectHost();
  }

  _detectHost() {
    if (typeof window.wallpaperRegisterAudioListener === 'function') {
      try {
        window.wallpaperRegisterAudioListener((arr) => this._pushHostAudio(arr));
        this.mode = 'wallpaper';
        this.label = '系统音频';
        this.onState({ mode: 'wallpaper', label: this.label });
        return true;
      } catch (err) {
        return false;
      }
    }
    return false;
  }

  _pushHostAudio(arr) {
    if (!arr || !arr.length) return;
    const n = arr.length;
    const raw = this._hostRaw || (this._hostRaw = new Float32Array(BANDS));
    const sm = this._hostSmooth || (this._hostSmooth = new Float32Array(BANDS));

    // 1) 先并成 64 段原始值（WE 给 128 个时是左右声道各一半）
    if (n >= 128) {
      for (let i = 0; i < BANDS; i++) {
        raw[i] = clamp01(((arr[i] || 0) + (arr[n - 1 - i] || 0)) * 0.5);
      }
    } else {
      const ratio = n / BANDS;
      for (let i = 0; i < BANDS; i++) {
        const from = Math.min(n - 1, Math.floor(i * ratio));
        const to = Math.max(from + 1, Math.min(n, Math.floor((i + 1) * ratio)));
        let peak = 0;
        for (let j = from; j < to; j++) if (arr[j] > peak) peak = arr[j];
        raw[i] = clamp01(peak);
      }
    }

    /* 2) 沿频率轴做 3 点环绕平滑。
     * WE 推过来的频谱经常只有一根特别高（某个频点正好撞上），
     * 不平滑的话画面里就变成「一根柱子飞出去、旁边全趴着」。 */
    for (let i = 0; i < BANDS; i++) {
      const a = raw[(i + BANDS - 1) % BANDS];
      const c = raw[(i + 1) % BANDS];
      sm[i] = (a + raw[i] * 2 + c) * 0.25;
    }

    /* 3) 视听补偿：系统音频里高频能量天生比低频低一大截，
     * 直接线性映射会让整排柱子都趴着（只有低频几根动）。
     * 开个 0.68 次方把中小值抬起来，整体高度才和浏览器里接近。 */
    let sum = 0;
    let rawSum = 0;
    for (let i = 0; i < BANDS; i++) {
      // 0.56 次方 + 一点整体增益：壁纸里的柱子整体比浏览器矮一截，这里补回来
      const v = Math.min(1, Math.pow(sm[i], 0.56) * 1.16);
      this.bands[i] = v;
      sum += v;
      rawSum += sm[i];
    }
    /* 静音门限看「原始均值」：0.56 次方会把 0.002 的底噪抬到 0.04，
     * 用抬过之后的值做门限等于没门限，静音时会留一排抖动的矮墙。 */
    if (rawSum / BANDS < 0.012) {
      this.bands.fill(0);
      this.hostLevel = 0;
    } else {
      this.hostLevel = rawSum / BANDS;
    }

    this.lastPushAt = performance.now();
    if (this.mode !== 'wallpaper') {
      this.mode = 'wallpaper';
      this.label = '系统音频';
      this.onState({ mode: 'wallpaper', label: this.label });
    }
  }

  _ensureContext() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctor();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      // 0.55 → 0.4：分析器自带的平滑会把鼓点的上升沿抹开，实测检测延迟从 60ms 降到 45ms、
      // 抖动少一半。柱子的观感由 SpectrumProcessor 自己的 attack/release 负责，不会变抖。
      this.analyser.smoothingTimeConstant = 0.4;
      this.analyser.minDecibels = -92;
      this.analyser.maxDecibels = -12;
      this.data = new Uint8Array(this.analyser.frequencyBinCount);
      this.sampleRate = this.ctx.sampleRate;
      this._buildRanges();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  _ensureAudioEl() {
    if (this.audioEl) return this.audioEl;
    this.audioEl = new Audio();
    this.audioEl.loop = false;
    this.audioEl.playbackRate = this.rate;
    this.audioEl.addEventListener('ended', () => this.next(true));
    this.elementSource = this.ctx.createMediaElementSource(this.audioEl);
    if (this.pitchNode) this.elementSource.connect(this.pitchNode);
    this._wireOutput();
    return this.audioEl;
  }

  /** 音源出口（变调后）接到：分析器（不受音量影响）+ 主音量 + 录制/取音 */
  _wireOutput() {
    if (!this.ctx) return;
    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this._gainOf(this.volume);
      // 音量最高 200%（4 倍增益）：不压一下会直接削顶，听起来是"炸"而不是"响"。
      // 阈值 -3dB、20:1 的压缩器当限幅用，100% 以下基本不动作。
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -3;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.25;
      this.masterGain.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);
    }
    const src = this.pitchNode || this.elementSource;
    if (!src) return;
    const tryConnect = (target) => {
      if (!target) return;
      try { src.connect(target); } catch (err) { /* 已连接 */ }
    };
    // 分析器取变调后的信号但绕开音量：音量拉到 0 时画面不能跟着停
    tryConnect(this.analyser);
    tryConnect(this.masterGain);
    tryConnect(this.recordDest);
    tryConnect(this.tapNode);
  }

  _gainOf(pct) {
    // 平方曲线：50% ≈ -12dB，200% = 4 倍（限幅器兜底）
    return Math.pow(Math.max(0, Number(pct) || 0) / 100, 2);
  }

  /** 听感音量，0–200，平方曲线（50% ≈ -12dB，>100% 交给限幅器） */
  setVolume(pct) {
    this.volume = Math.max(0, Math.min(200, Number(pct) || 0));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this._gainOf(this.volume),
        this.ctx.currentTime,
        0.02
      );
    }
    return this.volume;
  }

  /**
   * 懒加载变调节点：把 elementSource 改成 源 → 变调 → 分析器/输出。
   *
   * 两条路：
   *  1. AudioWorklet（首选，延迟低）。有些内核/内嵌环境里 addModule(blob:) 会因为
   *     「跨源脚本」被拒（file:// 下 origin 是 null 就会这样），所以再退一步试 data: URL。
   *  2. 都不行就用 ScriptProcessorNode 跑同一套颗粒算法 —— 老 API 慢一点，但到处都有。
   * 以前只有第 1 条，失败就只是弹一句「不支持变调」，等于这个功能直接没了。
   */
  async ensurePitch() {
    if (this.pitchNode) return true;
    if (this.pitchLoading) return this.pitchLoading;
    this._ensureContext();
    if (!this.ctx) return false;
    this.pitchLoading = (async () => {
      let ok = false;
      try {
        if (this.ctx.audioWorklet) ok = await this._loadWorkletPitch();
      } catch (err) { ok = false; }
      if (!ok) ok = this._loadScriptPitch();
      this.pitchReady = ok;
      this.pitchFailed = !ok;
      this.pitchLoading = null;
      if (!ok) return false;
      this._rewirePitch();
      this.applyPitch();
      return true;
    })();
    return this.pitchLoading;
  }

  async _loadWorkletPitch() {
    const urls = [];
    try {
      urls.push(URL.createObjectURL(new Blob([PITCH_WORKLET], { type: 'application/javascript' })));
    } catch (err) { /* noop */ }
    try {
      urls.push('data:text/javascript;base64,' + btoa(unescape(encodeURIComponent(PITCH_WORKLET))));
    } catch (err) { /* noop */ }
    let registered = false;
    for (const url of urls) {
      try {
        await this.ctx.audioWorklet.addModule(url);
        registered = true;
        break;
      } catch (err) { /* 试下一种 URL */ }
    }
    try { if (urls[0]) URL.revokeObjectURL(urls[0]); } catch (err) { /* noop */ }
    if (!registered) return false;
    const node = new AudioWorkletNode(this.ctx, 'pitch-shift', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    this.pitchNode = node;
    this.pitchKind = 'worklet';
    return true;
  }

  /** 兜底：ScriptProcessorNode 版颗粒变调（算法与 worklet 版一致） */
  _loadScriptPitch() {
    const ctx = this.ctx;
    if (!ctx || typeof ctx.createScriptProcessor !== 'function') return false;
    const N = 32768;
    const G = Math.max(1024, Math.round(ctx.sampleRate * 0.085));
    const G2 = G * 0.5;
    const bufs = [new Float32Array(N), new Float32Array(N)];
    let w = 0;
    let d = 0;
    const node = ctx.createScriptProcessor(2048, 2, 2);
    node.onaudioprocess = (e) => {
      const inBuf = e.inputBuffer;
      const outBuf = e.outputBuffer;
      const inL = inBuf.getChannelData(0);
      const inR = inBuf.numberOfChannels > 1 ? inBuf.getChannelData(1) : inL;
      const outL = outBuf.getChannelData(0);
      const outR = outBuf.getChannelData(1);
      const n = outL.length;
      const ratio = Math.max(0.5, Math.min(2, this.pitchRatio || 1));
      const pass = Math.abs(ratio - 1) < 0.0008;
      const step = 1 - ratio;
      for (let i = 0; i < n; i++) {
        const l = inL[i] || 0;
        const r = inR[i] || 0;
        bufs[0][w] = l;
        bufs[1][w] = r;
        if (pass) {
          outL[i] = l;
          outR[i] = r;
        } else {
          d += step;
          if (d >= G) d -= G;
          else if (d < 0) d += G;
          const w1 = 0.5 - 0.5 * Math.cos((2 * Math.PI * d) / G);
          const w2 = 1 - w1;
          let d2 = d + G2;
          if (d2 >= G) d2 -= G;
          outL[i] = readRing(bufs[0], w - d, N) * w1 + readRing(bufs[0], w - d2, N) * w2;
          outR[i] = readRing(bufs[1], w - d, N) * w1 + readRing(bufs[1], w - d2, N) * w2;
        }
        w = (w + 1) % N;
      }
    };
    this.pitchNode = node;
    this.pitchKind = 'script';
    this.pitchRatio = Math.pow(2, (this.semitones || 0) / 12);
    return true;
  }

  /** 把音源改接进变调节点，再把节点接到所有出口 */
  _rewirePitch() {
    const node = this.pitchNode;
    if (!node) return;
    if (this.elementSource) {
      try { this.elementSource.disconnect(); } catch (err) { /* noop */ }
      try { this.elementSource.connect(node); } catch (err) { /* noop */ }
    }
    if (this.micSource) {
      try { this.micSource.connect(node); } catch (err) { /* noop */ }
    }
    this._wireOutput();
  }

  applyPitch() {
    if (!this.pitchNode) return;
    const ratio = Math.pow(2, this.semitones / 12);
    this.pitchRatio = Math.max(0.5, Math.min(2, ratio));
    if (this.pitchKind === 'script') return;   // 兜底版直接读 pitchRatio
    const p = this.pitchNode.parameters.get('ratio');
    if (p) {
      const now = this.ctx.currentTime;
      p.cancelScheduledValues(now);
      p.setTargetAtTime(this.pitchRatio, now, 0.03);
    }
  }

  async setSemitones(n) {
    // 0.1 半音（10 音分）为步进，±12 半音
    const v = Math.max(-12, Math.min(12, Math.round(n * 10) / 10));
    this.semitones = v;
    if (v === 0) {
      this.pitchFailed = false;
      this.applyPitch();
      return v;
    }
    const ok = await this.ensurePitch();
    this.pitchFailed = !ok;
    if (ok) this.applyPitch();
    return v;
  }

  /** 启动 PCM 抓取（WebCodecs 录制用），回调 [左, 右] Float32 */
  async startAudioTap(onBlock) {
    this._ensureContext();
    if (!this.ctx || !this.ctx.audioWorklet) return false;
    try {
      if (!this.tapModule) {
        const url = URL.createObjectURL(new Blob([RECORD_WORKLET], { type: 'application/javascript' }));
        this.tapModule = this.ctx.audioWorklet.addModule(url).then(() => {
          URL.revokeObjectURL(url);
          return true;
        });
      }
      await this.tapModule;
      if (this.tapNode) this.stopAudioTap();
      const node = new AudioWorkletNode(this.ctx, 'record-tap', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      node.port.onmessage = (e) => {
        const d = e.data;
        if (d && d[0]) onBlock(d[0], d[1]);
      };
      this.tapNode = node;
      this._wireOutput();
      // 必须接到 destination（增益 0）否则节点不会被拉取
      const mute = this.ctx.createGain();
      mute.gain.value = 0;
      node.connect(mute);
      mute.connect(this.ctx.destination);
      this.tapMute = mute;
      return true;
    } catch (err) {
      this.tapNode = null;
      return false;
    }
  }

  stopAudioTap() {
    if (this.tapNode) {
      try { this.tapNode.port.onmessage = null; } catch (err) { /* noop */ }
      try { this.tapNode.disconnect(); } catch (err) { /* noop */ }
      this.tapNode = null;
    }
    if (this.tapMute) {
      try { this.tapMute.disconnect(); } catch (err) { /* noop */ }
      this.tapMute = null;
    }
  }

  /** 录制用的音频轨：把当前音源额外接到一个 MediaStreamDestination */
  createRecordTap() {
    if (!this.ctx) this._ensureContext();
    if (!this.ctx) return null;
    if (!this.recordDest) this.recordDest = this.ctx.createMediaStreamDestination();
    if (this.pitchNode) {
      try { this.pitchNode.connect(this.recordDest); } catch (err) { /* 已连接 */ }
    } else if (this.elementSource) {
      try { this.elementSource.connect(this.recordDest); } catch (err) { /* 已连接 */ }
    }
    if (this.micSource) {
      try { this.micSource.connect(this.recordDest); } catch (err) { /* 已连接 */ }
    }
    return this.recordDest.stream;
  }

  _buildRanges() {
    const nyquist = this.sampleRate / 2;
    const bins = this.analyser.frequencyBinCount;
    const fMin = 30;
    const fMax = 16000;
    const ranges = new Int32Array(BANDS * 2);
    for (let i = 0; i < BANDS; i++) {
      const f0 = fMin * Math.pow(fMax / fMin, i / BANDS);
      const f1 = fMin * Math.pow(fMax / fMin, (i + 1) / BANDS);
      let b0 = Math.floor((f0 / nyquist) * bins);
      let b1 = Math.ceil((f1 / nyquist) * bins);
      b0 = Math.max(0, Math.min(bins - 1, b0));
      b1 = Math.max(b0 + 1, Math.min(bins, b1));
      ranges[i * 2] = b0;
      ranges[i * 2 + 1] = b1;
    }
    this.ranges = ranges;
  }

  /** 拖入一批文件：追加进播放列表并从头开始播 */
  async loadFiles(files) {
    const list = Array.from(files || []).filter((f) => f && (AUDIO_RE.test(f.name || '') || (f.type || '').startsWith('audio/')));
    if (!list.length) return false;
    this._ensureContext();
    this._ensureAudioEl();
    this._releaseStream();
    this.playlist = this.playlist.concat(list);
    await this.playIndex(this.playlist.length - list.length);
    return true;
  }

  async loadFile(file) {
    return this.loadFiles([file]);
  }

  async playIndex(i, { autoplay = true } = {}) {
    if (!this.playlist.length) return false;
    const n = this.playlist.length;
    this.index = ((i % n) + n) % n;
    const file = this.playlist[this.index];
    this._ensureContext();
    this._ensureAudioEl();

    if (this.objectUrl) {
      try { URL.revokeObjectURL(this.objectUrl); } catch (err) { /* noop */ }
    }
    this.objectUrl = URL.createObjectURL(file);
    this.audioEl.src = this.objectUrl;
    this.audioEl.playbackRate = this.rate;
    this.mode = 'file';
    this.label = (file.name || '').replace(/\.[^.]+$/, '');
    const playing = autoplay ? await this.audioEl.play().then(() => true).catch(() => false) : false;
    this.onState({ mode: 'file', label: this.label, playing });
    this.onPlaylist(this.playlist, this.index);
    return playing;
  }

  setPlayMode(mode) {
    if (mode === 'seq' || mode === 'one' || mode === 'shuffle') this.playMode = mode;
    return this.playMode;
  }

  _randomIndex() {
    const n = this.playlist.length;
    if (n <= 1) return this.index;
    let i = this.index;
    while (i === this.index) i = Math.floor(Math.random() * n);
    return i;
  }

  next(auto = false) {
    const n = this.playlist.length;
    if (!n) return;
    if (auto && this.playMode === 'one') {
      this.seek(0);
      if (this.audioEl) this.audioEl.play().catch(() => {});
      return;
    }
    if (this.playMode === 'shuffle') {
      this.playIndex(this._randomIndex());
      return;
    }
    if (n <= 1) {
      this.seek(0);
      if (auto && this.audioEl) this.audioEl.play().catch(() => {});
      return;
    }
    this.playIndex(this.index + 1);
  }

  prev() {
    if (!this.audioEl) return;
    if (this.playlist.length <= 1) {
      this.seek(0);
      return;
    }
    if (this.audioEl.currentTime > 3) {
      this.seek(0);
      return;
    }
    if (this.playMode === 'shuffle') {
      this.playIndex(this._randomIndex());
      return;
    }
    this.playIndex(this.index - 1);
  }

  moveItem(from, to) {
    const n = this.playlist.length;
    if (from < 0 || from >= n || to < 0 || to >= n || from === to) return;
    const current = this.playlist[this.index];
    const [item] = this.playlist.splice(from, 1);
    this.playlist.splice(to, 0, item);
    this.index = Math.max(0, this.playlist.indexOf(current));
    this.onPlaylist(this.playlist, this.index);
  }

  removeAt(i) {
    if (i < 0 || i >= this.playlist.length) return;
    const wasCurrent = i === this.index;
    this.playlist.splice(i, 1);
    if (!this.playlist.length) {
      if (this.audioEl) this.audioEl.pause();
      this.mode = 'idle';
      this.label = '';
      this.onPlaylist([], 0);
      this.onState({ mode: 'idle', label: '' });
      return;
    }
    if (wasCurrent) {
      this.playIndex(Math.min(i, this.playlist.length - 1));
    } else {
      if (i < this.index) this.index -= 1;
      this.onPlaylist(this.playlist, this.index);
    }
  }

  clearPlaylist() {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.removeAttribute('src');
    }
    this.playlist = [];
    this.index = 0;
    this.mode = 'idle';
    this.label = '';
    this.onPlaylist([], 0);
    this.onState({ mode: 'idle', label: '' });
  }

  seek(seconds) {
    if (!this.audioEl || !isFinite(this.audioEl.duration)) return;
    const t = Math.max(0, Math.min(this.audioEl.duration - 0.05, seconds));
    this.audioEl.currentTime = t;
  }

  seekRatio(r) {
    if (!this.audioEl || !isFinite(this.audioEl.duration)) return;
    this.seek(this.audioEl.duration * Math.max(0, Math.min(1, r)));
  }

  setRate(rate) {
    this.rate = Math.max(0.5, Math.min(2, Number(rate) || 1));
    if (this.audioEl) this.audioEl.playbackRate = this.rate;
    return this.rate;
  }

  async useMic() {
    const ctx = this._ensureContext();
    this._releaseStream();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.stream = stream;
    this.micSource = ctx.createMediaStreamSource(stream);
    this.micSource.connect(this.analyser);
    if (this.recordDest) this.micSource.connect(this.recordDest);
    if (this.tapNode) this.micSource.connect(this.tapNode);
    if (this.audioEl) this.audioEl.pause();
    this.mode = 'mic';
    this.label = '麦克风';
    this.onState({ mode: 'mic', label: this.label });
    return this;
  }

  _releaseStream() {
    if (this.micSource) {
      try { this.micSource.disconnect(); } catch (err) { /* noop */ }
      this.micSource = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
  }

  togglePlay() {
    if (this.mode !== 'file' || !this.audioEl) return false;
    if (this.audioEl.paused) {
      this.ctx.resume().catch(() => {});
      this.audioEl.play().catch(() => {});
    } else {
      this.audioEl.pause();
    }
    return !this.audioEl.paused;
  }

  get isPlaying() {
    return !!(this.audioEl && !this.audioEl.paused);
  }

  get currentTime() {
    return this.audioEl ? this.audioEl.currentTime || 0 : 0;
  }

  get duration() {
    return this.audioEl && isFinite(this.audioEl.duration) ? this.audioEl.duration : 0;
  }

  update(dt) {
    if (this.mode === 'file' || this.mode === 'mic') {
      if (!this.analyser) return;
      this.analyser.getByteFrequencyData(this.data);
      const r = this.ranges;
      for (let i = 0; i < BANDS; i++) {
        const b0 = r[i * 2];
        const b1 = r[i * 2 + 1];
        let sum = 0;
        for (let b = b0; b < b1; b++) sum += this.data[b];
        let v = sum / ((b1 - b0) * 255);
        v *= 0.72 + 0.95 * Math.pow(i / BANDS, 0.55);
        this.bands[i] = v > 1 ? 1 : v;
      }
      return;
    }

    if (this.mode === 'wallpaper') {
      const idleFor = performance.now() - this.lastPushAt;
      if (idleFor > 700) {
        const k = Math.exp(-dt * 2.2);
        for (let i = 0; i < BANDS; i++) this.bands[i] *= k;
      }
      return;
    }

    this._synth(dt);
  }

  _synth(dt) {
    this.synthTime += dt;
    const t = this.synthTime;
    const beat = Math.pow(Math.max(0, Math.sin(t * 1.9)), 12);
    const drift1 = 0.19 + 0.06 * Math.sin(t * 0.5);
    const drift2 = 0.46 + 0.1 * Math.sin(t * 0.31 + 2.0);

    for (let i = 0; i < BANDS; i++) {
      const f = i / BANDS;
      const n = this.noise[i];
      const jitter = 0.5 + 0.5 * Math.sin(t * (3.0 + n * 5.0) + n * 11.0);
      const wobble = 0.5 + 0.5 * Math.sin(t * 2.3 + n * 6.28);

      let v = 0.05 + 0.09 * wobble * (1 - f * 0.7);
      v += 0.62 * Math.exp(-Math.pow((f - 0.015) / 0.07, 2)) * (0.3 + 0.7 * beat);
      v += 0.32 * Math.exp(-Math.pow((f - drift1) / 0.085, 2)) * (0.45 + 0.55 * Math.sin(t * 1.7 + 1.1));
      v += 0.24 * Math.exp(-Math.pow((f - drift2) / 0.11, 2)) * (0.45 + 0.55 * Math.sin(t * 2.1 + 0.4));
      v += 0.12 * Math.exp(-Math.pow((f - 0.84) / 0.13, 2)) * Math.pow(Math.max(0, Math.sin(t * 3.7 + 1.0)), 6);

      v *= 0.5 + 0.5 * jitter;
      this.bands[i] = clamp01(v);
    }
  }
}
