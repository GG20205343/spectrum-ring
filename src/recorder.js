/**
 * WebCodecs 逐帧录制：VideoEncoder(VP9) + AudioEncoder(Opus) + 自写 WebM 封装。
 *
 * 为什么不用 MediaRecorder：
 *  - MediaRecorder 只能实时抓 canvas，丢帧无法补，编码器固定跑「实时档」，同码率下明显更糊
 *  - WebCodecs 能自己定码率、定编码模式，帧时间戳自己给，不会因为渲染慢就丢帧
 *  - 输出体积小一半以上（同清晰度）
 *
 * 封装只做最小可用集：Info / Tracks / Cluster / Cues，够所有播放器和剪辑软件读。
 */

/* ---------------- EBML / Matroska 常量 ---------------- */

const ID = {
  EBML: [0x1a, 0x45, 0xdf, 0xa3],
  EBMLVersion: [0x42, 0x86],
  EBMLReadVersion: [0x42, 0xf7],
  EBMLMaxIDLength: [0x42, 0xf2],
  EBMLMaxSizeLength: [0x42, 0xf3],
  DocType: [0x42, 0x82],
  DocTypeVersion: [0x42, 0x87],
  DocTypeReadVersion: [0x42, 0x85],
  Segment: [0x18, 0x53, 0x80, 0x67],
  Info: [0x15, 0x49, 0xa9, 0x66],
  TimecodeScale: [0x2a, 0xd7, 0xb1],
  MuxingApp: [0x4d, 0x80],
  WritingApp: [0x57, 0x41],
  Duration: [0x44, 0x89],
  Tracks: [0x16, 0x54, 0xae, 0x6b],
  TrackEntry: [0xae],
  TrackNumber: [0xd7],
  TrackUID: [0x73, 0xc5],
  TrackType: [0x83],
  FlagLacing: [0x9c],
  CodecID: [0x86],
  CodecPrivate: [0x63, 0xa2],
  CodecDelay: [0x56, 0xaa],
  SeekPreRoll: [0x56, 0xbb],
  DefaultDuration: [0x23, 0xe3, 0x83],
  Video: [0xe0],
  PixelWidth: [0xb0],
  PixelHeight: [0xba],
  Audio: [0xe1],
  SamplingFrequency: [0xb5],
  Channels: [0x9f],
  Cluster: [0x1f, 0x43, 0xb6, 0x75],
  Timecode: [0xe7],
  SimpleBlock: [0xa3],
  Cues: [0x1c, 0x53, 0xbb, 0x6b],
  CuePoint: [0xbb],
  CueTime: [0xb3],
  CueTrackPositions: [0xb7],
  CueTrack: [0xf7],
  CueClusterPosition: [0xf1],
};

const enc = new TextEncoder();

function encSize(n) {
  let len = 1;
  while (len < 8 && n >= Math.pow(2, 7 * len) - 1) len += 1;
  const out = new Uint8Array(len);
  let v = n;
  for (let i = len - 1; i >= 0; i -= 1) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  out[0] |= 0x80 >> (len - 1);
  return out;
}

function encUint(n) {
  if (n <= 0) return new Uint8Array([0]);
  let len = 1;
  while (Math.pow(2, 8 * len) <= n) len += 1;
  const out = new Uint8Array(len);
  let v = n;
  for (let i = len - 1; i >= 0; i -= 1) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  return out;
}

function encF64(v) {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, v);
  return out;
}

function concat(parts) {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function el(id, payload) {
  return concat([new Uint8Array(id), encSize(payload.length), payload]);
}

function elUint(id, v) {
  return el(id, encUint(v));
}

function elStr(id, s) {
  return el(id, enc.encode(s));
}

/* Opus 的 CodecPrivate：19 字节 OpusHead */
function opusHead(channels, sampleRate, preSkip) {
  const head = new Uint8Array(19);
  head.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 0); // "OpusHead"
  head[8] = 1; // version
  head[9] = channels;
  head[10] = preSkip & 0xff;
  head[11] = (preSkip >> 8) & 0xff;
  head[12] = sampleRate & 0xff;
  head[13] = (sampleRate >> 8) & 0xff;
  head[14] = (sampleRate >> 16) & 0xff;
  head[15] = (sampleRate >> 24) & 0xff;
  head[16] = 0; // output gain
  head[17] = 0;
  head[18] = 0; // mapping family
  return head;
}

class WebmMuxer {
  constructor({ width, height, fps, videoCodec, sampleRate, channels, hasAudio }) {
    this.width = width;
    this.height = height;
    this.fps = fps;
    this.videoCodec = videoCodec;
    this.sampleRate = sampleRate;
    this.channels = channels;
    this.hasAudio = hasAudio;
    this.clusters = [];
    this.cur = null;
    this.durationMs = 0;
  }

  _newCluster(timeMs) {
    this.cur = { time: Math.max(0, Math.floor(timeMs)), blocks: [] };
    this.clusters.push(this.cur);
  }

  _push(track, timeMs, data, isKey) {
    if (!this.cur) this._newCluster(timeMs);
    const drift = timeMs - this.cur.time;
    if (drift > 1500 || drift < -1000 || (isKey && track === 1 && this.cur.blocks.length > 0)) {
      this._newCluster(timeMs);
    }
    let rel = Math.round(timeMs - this.cur.time);
    if (rel > 32000) rel = 32000;
    if (rel < -32000) rel = -32000;
    const head = new Uint8Array(4);
    head[0] = 0x80 | track; // 轨道号 vint（1..126 单字节即可）
    head[1] = (rel >> 8) & 0xff;
    head[2] = rel & 0xff;
    head[3] = isKey ? 0x80 : 0x00;
    this.cur.blocks.push(concat([head, data]));
    if (timeMs > this.durationMs) this.durationMs = timeMs;
  }

  addVideo(data, timeMs, isKey) {
    this._push(1, timeMs, data, isKey);
  }

  addAudio(data, timeMs) {
    this._push(2, timeMs, data, true);
  }

  finalize() {
    const header = el(ID.EBML, concat([
      elUint(ID.EBMLVersion, 1),
      elUint(ID.EBMLReadVersion, 1),
      elUint(ID.EBMLMaxIDLength, 4),
      elUint(ID.EBMLMaxSizeLength, 8),
      elStr(ID.DocType, 'webm'),
      elUint(ID.DocTypeVersion, 4),
      elUint(ID.DocTypeReadVersion, 2),
    ]));

    const info = el(ID.Info, concat([
      elUint(ID.TimecodeScale, 1000000),
      elStr(ID.MuxingApp, 'spectrum-ring'),
      elStr(ID.WritingApp, 'spectrum-ring'),
      el(ID.Duration, encF64(Math.max(1, this.durationMs))),
    ]));

    const videoEntry = el(ID.TrackEntry, concat([
      elUint(ID.TrackNumber, 1),
      elUint(ID.TrackUID, 1),
      elUint(ID.TrackType, 1),
      elUint(ID.FlagLacing, 0),
      elStr(ID.CodecID, this.videoCodec),
      elUint(ID.DefaultDuration, Math.round(1e9 / this.fps)),
      el(ID.Video, concat([
        elUint(ID.PixelWidth, this.width),
        elUint(ID.PixelHeight, this.height),
      ])),
    ]));

    const audioEntry = this.hasAudio
      ? el(ID.TrackEntry, concat([
        elUint(ID.TrackNumber, 2),
        elUint(ID.TrackUID, 2),
        elUint(ID.TrackType, 2),
        elUint(ID.FlagLacing, 0),
        elStr(ID.CodecID, 'A_OPUS'),
        el(ID.CodecPrivate, opusHead(this.channels, this.sampleRate, 312)),
        elUint(ID.CodecDelay, 6500000),
        elUint(ID.SeekPreRoll, 80000000),
        el(ID.Audio, concat([
          el(ID.SamplingFrequency, encF64(this.sampleRate)),
          elUint(ID.Channels, this.channels),
        ])),
      ]))
      : new Uint8Array(0);

    const tracks = el(ID.Tracks, concat(audioEntry.length ? [videoEntry, audioEntry] : [videoEntry]));

    const clusterParts = [];
    const cues = [];
    let offset = info.length + tracks.length;
    for (const c of this.clusters) {
      if (!c.blocks.length) continue;
      // 每个块都要包一层 SimpleBlock 元素，裸 payload 会让解封装读错位置
      const body = concat([
        elUint(ID.Timecode, c.time),
        ...c.blocks.map((b) => el(ID.SimpleBlock, b)),
      ]);
      const bytes = el(ID.Cluster, body);
      cues.push(el(ID.CuePoint, concat([
        elUint(ID.CueTime, c.time),
        el(ID.CueTrackPositions, concat([
          elUint(ID.CueTrack, 1),
          elUint(ID.CueClusterPosition, offset),
        ])),
      ])));
      clusterParts.push(bytes);
      offset += bytes.length;
    }

    const cueBlock = cues.length ? el(ID.Cues, concat(cues)) : new Uint8Array(0);
    const payloadLen = offset + cueBlock.length;
    const segmentHeader = concat([new Uint8Array(ID.Segment), encSize(payloadLen)]);

    return new Blob(
      [header, segmentHeader, info, tracks, ...clusterParts, cueBlock],
      { type: 'video/webm' }
    );
  }
}

/* ---------------- 编码器 ---------------- */

const VP9_LEVELS = [
  { max: 1280 * 720, codec: 'vp09.00.31.08' },
  { max: 1920 * 1080, codec: 'vp09.00.40.08' },
  { max: 2560 * 1440, codec: 'vp09.00.50.08' },
  { max: Infinity, codec: 'vp09.00.51.08' },
];

function pickCodec(w, h) {
  const px = w * h;
  for (const l of VP9_LEVELS) if (px <= l.max) return l.codec;
  return 'vp09.00.51.08';
}

export class FrameRecorder {
  constructor({ canvas, fps = 30, bitrate, sampleRate = 48000, channels = 2, hasAudio = true, realtime = false }) {
    this.canvas = canvas;
    this.fps = fps;
    this.bitrate = bitrate;
    // 保守模式：低延迟优先，给「quality 模式编不出东西」的机器第二次机会
    this.realtime = !!realtime;
    // Opus 只接受 48k（以及更低的标准采样率），设备是 44.1k 时先重采样
    this.srcRate = sampleRate;
    this.sampleRate = 48000;
    this.pos = 0;
    this.channels = channels;
    this.hasAudio = hasAudio;
    this.videoEncoder = null;
    this.audioEncoder = null;
    this.muxer = null;
    this.frames = 0;
    this.videoChunks = 0;
    this.videoBytes = 0;
    this.audioChunks = 0;
    this.audioFrames = 0;
    this.audioTs = 0;
    this.error = null;
    this.startedAt = 0;
    this.firstFrameAt = 0;   // 第一帧真正提交给编码器的时间，看门狗用它判断「编码器是不是在动」
    this.backlog = 0;
  }


  /**
   * 预检：用相同参数编一帧。
   *
   * 为什么必须做：某些显卡/驱动上 `configure()` 会成功，但 `encode()` 后一个数据块都不吐，
   * 结果录完得到的是只有文件头、没有画面的 webm（几百字节，播放器打不开）。
   *
   * 优先拿真实画布当源：离屏画布能编、真实 WebGL 画布未必能编，
   * 这一步顺带把「VideoFrame 构造失败」也一起测了。
   */
  static async probe(config, source, visibleRect) {
    if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') return false;
    if (FrameRecorder._probeCache !== undefined) return FrameRecorder._probeCache;

    let canvas = source;
    if (!canvas) {
      if (typeof OffscreenCanvas !== 'function') return true; // 没有离屏画布就不预检，放行
      try {
        canvas = new OffscreenCanvas(Math.max(16, config.width), Math.max(16, config.height));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      } catch (err) {
        return true;
      }
    }

    let enc = null;
    let gotOutput = false;
    let failed = false;

    try {
      enc = new VideoEncoder({
        output: () => { gotOutput = true; },
        error: () => { failed = true; },
      });
      enc.configure(config);
      const frame = visibleRect
        ? new VideoFrame(canvas, { timestamp: 0, visibleRect })
        : new VideoFrame(canvas, { timestamp: 0 });
      enc.encode(frame, { keyFrame: true });
      frame.close();
    } catch (err) {
      if (enc) { try { enc.close(); } catch (e) { /* noop */ } }
      FrameRecorder._probeCache = false;
      return false;
    }

    // latencyMode: 'quality' 会缓冲若干帧，单帧 encode 不一定马上吐数据，
    // 必须 flush 才能确认编码器真的能工作；只用超时判断会误判成失败
    try {
      await Promise.race([
        enc.flush(),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]);
    } catch (err) {
      failed = true;
    }

    try { enc.close(); } catch (err) { /* noop */ }
    const ok = !failed && gotOutput;
    FrameRecorder._probeCache = ok;
    return ok;
  }

  static async supported() {
    return typeof VideoEncoder === 'function'
      && typeof VideoFrame === 'function'
      && typeof AudioEncoder === 'function'
      && typeof AudioData === 'function';
  }

  async init() {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    // VP9 是 4:2:0，宽高必须偶数，奇数时用 visibleRect 裁一列/行
    this.width = cw - (cw % 2);
    this.height = ch - (ch % 2);
    this.crop = this.width !== cw || this.height !== ch;
    this.codec = pickCodec(this.width, this.height);

    this.muxer = new WebmMuxer({
      width: this.width,
      height: this.height,
      fps: this.fps,
      videoCodec: 'V_VP9',
      sampleRate: this.sampleRate,
      channels: this.channels,
      hasAudio: this.hasAudio,
    });

    this.videoEncoder = new VideoEncoder({
      output: (chunk) => {
        const buf = new Uint8Array(chunk.byteLength);
        chunk.copyTo(buf);
        this.videoChunks += 1;
        this.videoBytes += buf.length;
        try {
          this.muxer.addVideo(buf, chunk.timestamp / 1000, chunk.type === 'key');
        } catch (err) {
          this.error = err;
        }
      },
      error: (err) => { this.error = err; },
    });

    const base = {
      codec: this.codec,
      width: this.width,
      height: this.height,
      bitrate: this.bitrate,
      framerate: this.fps,
    };
    const qualityFirst = [
      { ...base, latencyMode: 'quality', bitrateMode: 'variable', hardwareAcceleration: 'prefer-hardware' },
      { ...base, latencyMode: 'quality', bitrateMode: 'variable' },
      { ...base, latencyMode: 'realtime', bitrateMode: 'variable' },
      { ...base },
    ];
    const realtimeFirst = [
      { ...base, latencyMode: 'realtime', bitrateMode: 'constant' },
      { ...base, latencyMode: 'realtime', bitrateMode: 'variable' },
      { ...base },
      { ...base, latencyMode: 'quality', bitrateMode: 'variable', hardwareAcceleration: 'prefer-hardware' },
    ];
    const attempts = this.realtime ? realtimeFirst : qualityFirst;
    let configured = false;
    let lastErr = null;
    for (const cfg of attempts) {
      try {
        this.videoEncoder.configure(cfg);
        configured = true;
        this.actualConfig = cfg;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (!configured) {
      try { this.videoEncoder.close(); } catch (err) { /* noop */ }
      this.videoEncoder = null;
      throw lastErr || new Error('VideoEncoder configure failed');
    }

    const probeConfig = this.actualConfig || base;
    const healthy = await FrameRecorder.probe(
      probeConfig,
      this.canvas,
      this.crop ? { x: 0, y: 0, width: this.width, height: this.height } : null
    );
    if (!healthy) {
      try { this.videoEncoder.close(); } catch (err) { /* noop */ }
      this.videoEncoder = null;
      throw new Error('encoder produced no output');
    }

    if (this.hasAudio) {
      this.audioEncoder = new AudioEncoder({
        output: (chunk) => {
          const buf = new Uint8Array(chunk.byteLength);
          chunk.copyTo(buf);
          try {
            this.muxer.addAudio(buf, chunk.timestamp / 1000);
          } catch (err) {
            this.error = err;
          }
        },
        error: (err) => { this.error = err; },
      });
      this.audioEncoder.configure({
        codec: 'opus',
        sampleRate: this.sampleRate,
        numberOfChannels: this.channels,
        bitrate: 160000,
      });
    }
    return this;
  }

  start() {
    this.startedAt = performance.now();
  }

  get elapsed() {
    return this.startedAt ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  /** 每个渲染帧调用；按目标帧率抽样，时间戳用墙钟保证和音频对齐 */
  capture() {
    if (!this.videoEncoder || this.error) return;
    const now = performance.now();
    const ts = now - this.startedAt;
    const interval = 1000 / this.fps;
    if (this.nextAt === undefined) this.nextAt = 0;
    /* 允许 40% 的提前量：渲染本身就在目标帧率附近时，1–2ms 的抖动不该被当成「来得太早」丢掉。
     * 以前是硬比较 ts < nextAt，源是 30fps、目标也是 30fps 时会隔几帧丢一张，
     * 录出来只有 28fps（用户看到的就是这个）。 */
    if (ts < this.nextAt - interval * 0.4) return;
    this.nextAt = Math.max(this.nextAt + interval, ts + interval * 0.6);

    let frame;
    try {
      frame = this.crop
        ? new VideoFrame(this.canvas, {
          timestamp: Math.round(ts * 1000),
          visibleRect: { x: 0, y: 0, width: this.width, height: this.height },
        })
        : new VideoFrame(this.canvas, { timestamp: Math.round(ts * 1000) });
    } catch (err) {
      this.error = err;
      return;
    }
    const keyFrame = this.frames % (this.fps * 2) === 0;
    try {
      this.videoEncoder.encode(frame, { keyFrame });
      this.frames += 1;
      if (!this.firstFrameAt) this.firstFrameAt = now;
    } catch (err) {
      this.error = err;
    }
    frame.close();

    // 编码队列堆积超过 8 帧就说明机器跟不上，丢掉这帧（b-frames 关掉后延迟很低）
    if (this.videoEncoder.encodeQueueSize > 8) this.nextAt = ts + interval * 2;
  }

  /** 收到的音频块：planar Float32，[左..., 右...]，长度 = 帧数 */
  pushAudio(left, right) {
    if (!this.audioEncoder || this.error) return;
    if (!left || !left.length) return;
    if (this.srcRate !== this.sampleRate) {
      this._pushResampled(left, right);
      return;
    }
    this._pushBlock(left, right);
  }

  /** 44.1k → 48k：线性插值，相位跨块连续，避免每块接缝处出现咔哒声 */
  _pushResampled(left, right) {
    const step = this.srcRate / this.sampleRate;
    const outLen = Math.floor((left.length - this.pos) / step);
    if (outLen <= 0) return;
    const l = new Float32Array(outLen);
    const r = new Float32Array(outLen);
    let pos = this.pos;
    const rr = right && right.length === left.length ? right : left;
    for (let i = 0; i < outLen; i += 1) {
      const i0 = Math.floor(pos);
      const i1 = Math.min(left.length - 1, i0 + 1);
      const f = pos - i0;
      l[i] = left[i0] + (left[i1] - left[i0]) * f;
      r[i] = rr[i0] + (rr[i1] - rr[i0]) * f;
      pos += step;
    }
    this.pos = pos - left.length;
    this._pushBlock(l, r);
  }

  _pushBlock(left, right) {
    const frames = left.length;
    if (!frames) return;
    const ch = this.channels;
    const data = new Float32Array(frames * ch);
    data.set(left, 0);
    if (ch > 1) data.set(right && right.length === frames ? right : left, frames);
    const ts = Math.round(this.audioTs);
    this.audioTs += (frames / this.sampleRate) * 1e6;
    let audioData;
    try {
      audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: this.sampleRate,
        numberOfFrames: frames,
        numberOfChannels: ch,
        timestamp: ts,
        data,
      });
      this.audioEncoder.encode(audioData);
      this.audioFrames += frames;
    } catch (err) {
      this.error = err;
    }
    if (audioData) audioData.close();
  }

  async finish() {
    const stop = async (enc) => {
      if (!enc) return;
      try {
        if (enc.state === 'configured') await enc.flush();
        enc.close();
      } catch (err) { /* 已经关闭 */ }
    };
    await stop(this.videoEncoder);
    await stop(this.audioEncoder);
    const blob = this.muxer.finalize();
    return {
      blob,
      frames: this.frames,
      videoChunks: this.videoChunks,
      videoBytes: this.videoBytes,
      seconds: this.muxer.durationMs / 1000,
      width: this.width,
      height: this.height,
      codec: this.codec,
      error: this.error,
    };
  }
}
