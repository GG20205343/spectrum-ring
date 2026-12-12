/** 参数扫描：同一批音频、同一套 FFT，比较不同映射参数下的柱高表现 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { SpectrumProcessor, TUNE } from '../src/spectrum.js';

const FFMPEG = 'C:/Users/Lenovo/tools/ffmpeg/ffmpeg.exe';
const DIR = 'C:/Users/Lenovo/Desktop/豆包的工作文件夹/Vibe知识大赏BGM';
const SR = 48000;
const FFT = 2048;
const BINS = FFT / 2;
const HOP = Math.round(SR / 60);
const BANDS = 64;
const DT = HOP / SR;
const MIN_DB = -92;
const MAX_DB = -12;
const SMOOTH = 0.55;
const WINDOW = 30;

const files = ['DOGs.mp3', 'Liquid-Stutter.mp3', '2023-METAMORPHOSIS.mp3', 'Merry-Christmas-Mr-Lawrence.mp3'];

const fmin = 30;
const fmax = 16000;
const nyq = SR / 2;
const ranges = [];
for (let i = 0; i < BANDS; i++) {
  const f0 = fmin * Math.pow(fmax / fmin, i / BANDS);
  const f1 = fmin * Math.pow(fmax / fmin, (i + 1) / BANDS);
  let b0 = Math.floor((f0 / nyq) * BINS);
  let b1 = Math.ceil((f1 / nyq) * BINS);
  b0 = Math.max(0, Math.min(BINS - 1, b0));
  b1 = Math.max(b0 + 1, Math.min(BINS, b1));
  ranges.push([b0, b1]);
}

const LEVELS = Math.log2(FFT);
const cosT = new Float64Array(FFT / 2);
const sinT = new Float64Array(FFT / 2);
for (let i = 0; i < FFT / 2; i++) {
  cosT[i] = Math.cos((2 * Math.PI * i) / FFT);
  sinT[i] = Math.sin((2 * Math.PI * i) / FFT);
}
const rev = new Uint32Array(FFT);
for (let i = 0; i < FFT; i++) {
  let r = 0;
  for (let b = 0; b < LEVELS; b++) r = (r << 1) | ((i >> b) & 1);
  rev[i] = r;
}
const win = new Float64Array(FFT);
for (let i = 0; i < FFT; i++) {
  const x = (2 * Math.PI * i) / FFT;
  win[i] = 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x);
}
function fftInPlace(re, im) {
  for (let i = 0; i < FFT; i++) {
    const j = rev[i];
    if (j > i) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let size = 2; size <= FFT; size <<= 1) {
    const half = size >> 1;
    const step = FFT / size;
    for (let i = 0; i < FFT; i += size) {
      for (let j = i, k = 0; j < i + half; j++, k += step) {
        const l = j + half;
        const tre = re[l] * cosT[k] + im[l] * sinT[k];
        const tim = -re[l] * sinT[k] + im[l] * cosT[k];
        re[l] = re[j] - tre; im[l] = im[j] - tim;
        re[j] += tre; im[j] += tim;
      }
    }
  }
}
function decode(file, dur) {
  const out = execFileSync(FFMPEG, ['-v', 'error', '-t', String(dur), '-i', file, '-f', 'f32le', '-acodec', 'pcm_f32le', '-ac', '1', '-ar', String(SR), '-'], { maxBuffer: 1024 * 1024 * 512 });
  const pcm = new Float32Array(out.length / 4);
  for (let i = 0; i < pcm.length; i++) pcm[i] = out.readFloatLE(i * 4);
  return pcm;
}

// 预先算好每帧的 64 段输入，参数扫描时只重跑 processor
const framesByFile = [];
for (const name of files) {
  const pcm = decode(path.join(DIR, name), WINDOW);
  const frames = [];
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  const mag = new Float64Array(BINS);
  const smoothMag = new Float64Array(BINS);
  const bytes = new Uint8Array(BINS);
  const n = Math.max(0, Math.floor((pcm.length - FFT) / HOP));
  for (let f = 0; f < n; f++) {
    const off = f * HOP;
    for (let i = 0; i < FFT; i++) { re[i] = pcm[off + i] * win[i]; im[i] = 0; }
    fftInPlace(re, im);
    for (let k = 0; k < BINS; k++) mag[k] = Math.hypot(re[k], im[k]) / FFT;
    if (f === 0) smoothMag.set(mag);
    else for (let k = 0; k < BINS; k++) smoothMag[k] = SMOOTH * smoothMag[k] + (1 - SMOOTH) * mag[k];
    for (let k = 0; k < BINS; k++) {
      const db = 20 * Math.log10(smoothMag[k] + 1e-12);
      const v = Math.round((255 * (db - MIN_DB)) / (MAX_DB - MIN_DB));
      bytes[k] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
    const bands = new Float32Array(BANDS);
    for (let i = 0; i < BANDS; i++) {
      const [b0, b1] = ranges[i];
      let s = 0;
      for (let b = b0; b < b1; b++) s += bytes[b];
      let v = s / ((b1 - b0) * 255);
      v *= 0.72 + 0.95 * Math.pow(i / BANDS, 0.55);
      bands[i] = v > 1 ? 1 : v;
    }
    frames.push(bands);
  }
  framesByFile.push(frames);
  console.log('decoded', name, frames.length + ' frames');
}

function evaluate(label) {
  let sum = 0;
  let cnt = 0;
  let sat = 0;
  let spread = 0;
  let local = 0;
  let framesN = 0;
  let bass = 0;
  let high = 0;
  let mid = 0;
  const all = [];
  for (const frames of framesByFile) {
    const proc = new SpectrumProcessor(BANDS);
    for (let f = 0; f < frames.length; f++) {
      proc.process(frames[f], DT, 1);
      if (proc.time < 6) continue;
      const v = proc.value;
      let m = 0;
      for (let i = 0; i < BANDS; i++) m += v[i];
      m /= BANDS;
      let sq = 0;
      let lc = 0;
      for (let i = 0; i < BANDS; i++) {
        sq += (v[i] - m) * (v[i] - m);
        if (v[i] >= 0.95) sat += 1;
        if (i > 1 && i < 9) bass += v[i];
        if (i >= 50) high += v[i];
      }
      for (let i = 1; i < BANDS; i++) lc += Math.abs(v[i] - v[i - 1]);
      for (let i = 2; i < 9; i++) { /* counted below */ }
      mid += m;
      spread += Math.sqrt(sq / BANDS);
      local += lc / (BANDS - 1);
      sum += m;
      cnt += BANDS;
      framesN += 1;
      if (f % 2 === 0) for (let i = 0; i < BANDS; i++) all.push(v[i]);
    }
  }
  all.sort((a, b) => a - b);
  const q = (x) => all[Math.floor(x * (all.length - 1))];
  console.log(
    label.padEnd(34) +
    'mean ' + (sum / framesN).toFixed(2) +
    ' | spread ' + (spread / framesN).toFixed(3) +
    ' | local ' + (local / framesN).toFixed(3) +
    ' | p90 ' + q(0.9).toFixed(2) +
    ' p99 ' + q(0.99).toFixed(2) +
    ' | ≥.95 ' + (100 * sat / cnt).toFixed(2) + '%' +
    ' | bass ' + (bass / (framesN * 7)).toFixed(2) +
    ' high ' + (high / (framesN * 14)).toFixed(2) +
    ' | mid ' + (mid / framesN).toFixed(2)
  );
}

const grid = [];
for (const gamma of [1.0, 0.85, 0.72]) {
  for (const tiltHigh of [1.3, 1.9, 2.6]) {
    grid.push({ tiltLow: 1.0, knee: 0.78, contrast: 0.95, punch: 0.55, tiltHigh, gamma });
  }
}

for (const g of grid) {
  Object.assign(TUNE, g);
  evaluate(`gamma${g.gamma} high${g.tiltHigh}`);
}
