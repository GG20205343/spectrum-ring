/**
 * 柱高饱和度报告：用真实 BGM 跑与 app 完全一致的 FFT / 频段映射 / 频谱处理，
 * 统计 64 根柱子的高度分布，回答「是不是经常跑满、有没有错落」。
 *
 * 用法：node analysis/bar-report.mjs [baseline|current]
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const MODE = process.argv[2] || 'current';
const mod = await import(MODE === 'baseline' ? './spectrum-baseline.mjs' : '../src/spectrum.js');
const SpectrumProcessor = mod.SpectrumProcessor;
if (process.env.TUNE) Object.assign(mod.TUNE, JSON.parse(process.env.TUNE));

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
const WINDOW = 60;

const files = [
  '2022-intro-候选.mp3',
  '2023-METAMORPHOSIS.mp3',
  '2023-Ticking-Away.mp3',
  '2024-Sea-Of-Problems.mp3',
  'DOGs.mp3',
  'Illusion-Original-Mix.mp3',
  'Left-Aloned-MIKS-Slowed.mp3',
  'Liquid-Stutter.mp3',
  'Merry-Christmas-Mr-Lawrence.mp3',
  'Nothing-To-Fear.mp3',
];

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
        re[l] = re[j] - tre;
        im[l] = im[j] - tim;
        re[j] += tre;
        im[j] += tim;
      }
    }
  }
}

function decode(file, dur) {
  const args = ['-v', 'error', '-t', String(dur), '-i', file, '-f', 'f32le', '-acodec', 'pcm_f32le', '-ac', '1', '-ar', String(SR), '-'];
  const out = execFileSync(FFMPEG, args, { maxBuffer: 1024 * 1024 * 512 });
  const pcm = new Float32Array(out.length / 4);
  for (let i = 0; i < pcm.length; i++) pcm[i] = out.readFloatLE(i * 4);
  return pcm;
}

const bins = [0, 0, 0, 0, 0, 0, 0]; // <0.2 .2 .4 .6 .8 .9 1.0
const hist = new Array(11).fill(0);
let samples = 0;
let wallFrames = 0;
let frames = 0;
const bandMean = new Float64Array(BANDS);
const bandAbove = new Float64Array(BANDS);
const perTrack = [];

for (const name of files) {
  const file = path.join(DIR, name);
  const pcm = decode(file, WINDOW);
  const proc = new SpectrumProcessor(BANDS);
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  const mag = new Float64Array(BINS);
  const smoothMag = new Float64Array(BINS);
  const bytes = new Uint8Array(BINS);
  const bands = new Float32Array(BANDS);
  const framesN = Math.max(0, Math.floor((pcm.length - FFT) / HOP));

  let sat = 0;
  let n = 0;
  let wall = 0;
  let spreadSum = 0;
  let localSum = 0;
  let rawLocalSum = 0;
  let rawSpreadSum = 0;

  for (let f = 0; f < framesN; f++) {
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
    for (let i = 0; i < BANDS; i++) {
      const [b0, b1] = ranges[i];
      let sum = 0;
      for (let b = b0; b < b1; b++) sum += bytes[b];
      let v = sum / ((b1 - b0) * 255);
      v *= 0.72 + 0.95 * Math.pow(i / BANDS, 0.55);
      bands[i] = v > 1 ? 1 : v;
    }
    proc.process(bands, DT, 1);

    if (proc.time < 6) continue; // 跳过预热
    const val = proc.value;
    let above = 0;
    let mean = 0;
    let sq = 0;
    for (let i = 0; i < BANDS; i++) {
      const v = val[i];
      mean += v;
      bandMean[i] += v;
      if (v >= 0.9) { above += 1; bandAbove[i] += 1; }
      if (v >= 0.95) sat += 1;
      if (v < 0.2) bins[0] += 1; else if (v < 0.4) bins[1] += 1;
      else if (v < 0.6) bins[2] += 1; else if (v < 0.8) bins[3] += 1;
      else if (v < 0.9) bins[4] += 1; else if (v < 0.99) bins[5] += 1; else bins[6] += 1;
      hist[Math.min(10, Math.floor(v * 10))] += 1;
      sq += v * v;
    }
    mean /= BANDS;
    const variance = Math.max(0, sq / BANDS - mean * mean);
    spreadSum += Math.sqrt(variance);
    let local = 0;
    for (let i = 1; i < BANDS; i++) local += Math.abs(val[i] - val[i - 1]);
    localSum += local / (BANDS - 1);
    let rm = 0;
    for (let i = 0; i < BANDS; i++) rm += bands[i];
    rm /= BANDS;
    let rv = 0;
    let rlocal = 0;
    for (let i = 0; i < BANDS; i++) rv += (bands[i] - rm) * (bands[i] - rm);
    for (let i = 1; i < BANDS; i++) rlocal += Math.abs(bands[i] - bands[i - 1]);
    rawSpreadSum += Math.sqrt(rv / BANDS);
    rawLocalSum += rlocal / (BANDS - 1);
    if (above >= 25) wall += 1;
    n += BANDS;
  }

  samples += n;
  wallFrames += wall;
  frames += 1;
  const denom = Math.max(1, framesN - 360);
  perTrack.push({ name: name.replace(/\.mp3$/, ''), sat: sat / n, wall: wall / denom, spread: spreadSum / denom, local: localSum / denom, rawSpread: rawSpreadSum / denom, rawLocal: rawLocalSum / denom });
}

const totalSat = bins.reduce((a, b) => a + b, 0);
const pct = (x) => (100 * x / totalSat).toFixed(2) + '%';

console.log(`\n=== ${MODE} · 每首（前 ${WINDOW}s，跳过预热 6s）===`);
console.log('曲目'.padEnd(30) + '≥.95'.padStart(8) + '整片占比'.padStart(9) + '帧内离散'.padStart(9) + '相邻差'.padStart(8) + '| 原始离散'.padStart(11) + '原始相邻差'.padStart(11));
for (const r of perTrack) {
  console.log(r.name.padEnd(30) + (100 * r.sat).toFixed(1).padStart(7) + '%' + (100 * r.wall).toFixed(0).padStart(8) + '%' + r.spread.toFixed(3).padStart(9) + r.local.toFixed(3).padStart(8) + '|' + r.rawSpread.toFixed(3).padStart(10) + r.rawLocal.toFixed(3).padStart(11));
}

console.log(`\n=== 全体柱高分布（${(samples / 64 / 60).toFixed(0)} 分钟）===`);
const labels = ['0–.2', '.2–.4', '.4–.6', '.6–.8', '.8–.9', '.9–.99', '.99–1'];
for (let i = 0; i < labels.length; i++) {
  console.log(labels[i].padEnd(8) + pct(bins[i]).padStart(8) + '  ' + '█'.repeat(Math.round(40 * bins[i] / totalSat)));
}
console.log('');
console.log('每段平均高度：' + Array.from(bandMean).map((v) => (v / (samples / 64)).toFixed(2)).join(' '));
console.log('每段≥0.9占比：' + Array.from(bandAbove).map((v) => (100 * v / (samples / 64)).toFixed(0)).join(' '));
