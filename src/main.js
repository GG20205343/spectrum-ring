import * as THREE from 'three';
import { AudioAdapter } from './adapter.js';
import { SpectrumProcessor, TUNE } from './spectrum.js';
import { FrameRecorder } from './recorder.js';
import { listTracks, addFiles as saveTracks, removeTrack, clearTracks, setOrder } from './library.js';
import { t, initLang, setLang, getLang, nextLang, langLabel, localizeDom, LANGS } from './i18n.js';
import { createWpPanel } from './wp-panel.js';
import { PostFX } from './post.js';
import { RingScene } from './scene-ring.js';
import { THEMES, getTheme, THEME_ORDER, makeCustomTheme, normalizeColors, themeStops } from './themes.js';
import { DemoAudio, DEMO_TRACKS, loadDemoPrefs, saveDemoPrefs } from './demo-audio.js';

/** 默认播哪首：优先找名字里带 pulse 的（128bpm 四踩，最能体现频谱） */
const DEFAULT_TRACK_INDEX = Math.max(0, DEMO_TRACKS.findIndex((tr) => /pulse/i.test(tr.file)));

/* 8 个预设模板的顺序可以拖动改，存本地；THEME_ORDER 只当默认值 */
const ORDER_KEY = 'spectrum-ring-theme-order';
let themeOrder = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(ORDER_KEY) || 'null');
    if (Array.isArray(raw)) {
      const list = raw.filter((k) => THEME_ORDER.includes(k));
      for (const k of THEME_ORDER) if (!list.includes(k)) list.push(k);
      if (list.length === THEME_ORDER.length) return list;
    }
  } catch (err) { /* noop */ }
  return THEME_ORDER.slice();
})();

function saveThemeOrder() {
  try { localStorage.setItem(ORDER_KEY, JSON.stringify(themeOrder)); } catch (err) { /* noop */ }
}

const THEME_META_KEY = (key) => 'spectrum-ring-thememeta-' + key;

/** 预设模板也跟自定义槽一样，可以单独选择「是否加入变色循环」 */
function readThemeMeta(key) {
  try {
    const raw = localStorage.getItem(THEME_META_KEY(key));
    if (raw) return { cycle: JSON.parse(raw).cycle !== false };
  } catch (err) { /* noop */ }
  return { cycle: true };
}

function writeThemeMeta(key, meta) {
  try {
    localStorage.setItem(THEME_META_KEY(key), JSON.stringify({ cycle: !!meta.cycle }));
  } catch (err) { /* noop */ }
}

function toggleThemeCycle(key) {
  const on = !readThemeMeta(key).cycle;
  writeThemeMeta(key, { cycle: on });
  syncTemplates();
  ui.toast(t(getTheme(key).name) + ' · ' + t('加入变色循环') + ' · ' + t(on ? '开' : '关'), 1200);
}

function moveTheme(fromKey, toKey) {
  const from = themeOrder.indexOf(fromKey);
  const to = themeOrder.indexOf(toKey);
  if (from < 0 || to < 0 || from === to) return;
  themeOrder.splice(from, 1);
  themeOrder.splice(to, 0, fromKey);
  saveThemeOrder();
  buildTemplates();
}
import { GUIDE, GUIDE_TITLE } from './guide.js';
import { createUI } from './ui.js';
import { createOrbit } from './interaction.js';
import { FamilySplitter } from './families.js';

const DPR_CAP = { high: 1.5, medium: 1.15, low: 0.85 };
const QUALITY_ORDER = ['high', 'medium', 'low'];
const STORE_KEY = 'spectrum-ring-theme';
const COLOR_KEY = 'spectrum-ring-colors';
const VIEW_KEY = 'spectrum-ring-view';
const BASE_BLOOM = 0.55;
const FX_COOLDOWN = { low: 34, mid: 22, high: 14 };
const COOL_MIN = 6;      // 被动高潮最短间隔（秒）
const COOL_MAX = 45;
const FPS_MIN = 30;      // 画面帧率上限
const FPS_MAX = 300;

const state = {
  themeKey: 'arctic',
  intensity: 1,
  targetFps: 60,   // 渲染帧率上限（30–300，可拖动）
  bloom: true,
  effects: true,
  fxRate: 'mid',   // 兼容旧属性：低/中/高三档，会换算成 dropCool
  dropCool: 22,    // 被动高潮最小间隔（秒），滑杆直接改它
  mouseDrag: true,
  mouseFollow: true,
  choreo: true,
  layers: true,
  waterfall: true,
  showClock: true,
  showNowPlaying: true,
  uiVisible: true,
  halo: false,          // 高潮中心那团光晕：默认关，太亮容易晃眼
  corePulse: true,      // 中心球体是否跟着低频震（缩放）
  colorDetail: false,   // 调色精细版：开 = 五个色标，关 = 低/中/高三个
  clickAction: 'drop',  // 壁纸模式下单击做什么：off / drop / flip / palette
  showSettings: true,   // 壁纸右下角那枚设置齿轮（壁纸属性里也能关）
  keysOn: true,         // 快捷键是否生效（壁纸里有些环境收不到键盘，可以整个关掉）
  beatAlgo: 'flux',     // 节拍判定：flux 通量 / energy 能量
  beatSens: 1,          // 节拍灵敏度：0 低 / 1 中 / 2 高
  uiScale: 1,           // 壁纸设置面板的缩放（0.8–1.6）
  wpDx: 0,              // 面板拖动位移（屏幕像素）
  wpDy: 0,
  wpCollapsed: ['画面', '配色'],   // 默认收起不常用的两组，面板别一上来就顶满屏
  autoColor: false,     // 自动变色：隔一段时间渐变到下一套配色
  autoHueT: 0,          // 自动变色：全局色相漂移的时间
  autoHueAmp: 0,        // 漂移幅度（开关时淡入淡出，不会突然开始）
  paletteAt: 0,         // 自动变色里「隔多久换一套配色」
  autoPeriod: 20,       // 自动变色周期（秒）
  colorFade: 1.2,       // 变色渐变时长（秒），0 = 秒切
  colorSwitch: 'fade',  // 「下一套配色」的切换方式：fade 渐变 / instant 秒切
  beatOn: false,        // 节拍触发开关
  beatMode: 'color',    // 节拍触发动作：color 变色 / climax 高潮 / both 高潮+变色
  beatGap: 1.5,         // 节拍动作的最小间隔（秒），0 = 不限制
  beatFade: 1.0,        // 节拍变色的渐变时长（秒），跟自动变色的渐变分开
  beatGate: 0,          // 上一次节拍动作的时间（performance 秒）
  beatGapMs: 0,         // 同上，毫秒口径：间隔设成 0 时也要能每一下都触发
  jet: false,           // 喷流光柱（开关在高潮面板）
  jetDir: 'h',          // 喷流方向：h 横 / v 竖 / mix 随机
  followSens: 1,        // 鼠标跟随灵敏度 0~4（即 0~400%）
  quality: 'high',
  qualityLock: false,
  paused: false,
  recordSeconds: 20,
  recordHD: true,
  recordAudio: true,
  recordFps: 30,        // 录制帧率：30 / 60
  autoRotate: true,
  dropTypes: [],        // 勾选的高潮类型，空 = 随机
  recolorOnRight: false,// 归正瞬间换一套配色
  semitones: 0,
  volume: 100,
  clockStyle: 0,
  toolsCollapsed: false,
  wpToolsCollapsed: false,   // 壁纸右上角快捷条是否收起
  customColors: normalizeColors({ low: '#1e46ff', mid: '#2fd0ff', high: '#86f2ff' }),
  activeSlot: -1,
  musicMode: 'auto',      // 内置试听曲：auto 跟着系统声音让位 / demo 一直放 / off 关掉
  musicVolume: 0.7,       // 内置曲音量（0–1）
  musicTrack: 0,          // 当前曲目下标（启动时按 DEFAULT_TRACK_INDEX 覆盖）
};

const ui = createUI();
const $ = (id) => document.getElementById(id);

let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas: $('stage'),
    antialias: false,
    alpha: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
} catch (err) {
  ui.toast(t('当前环境不支持 WebGL'), 6000);
  throw err;
}
renderer.setClearColor(0x000000, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const stage = new RingScene(getTheme(state.themeKey));
const post = new PostFX(renderer, { bloom: state.bloom, strength: 0.55 });
const spectrum = new SpectrumProcessor(64);
spectrum.setCooldown(state.dropCool);
const splitter = new FamilySplitter(64);
// 用 let：壁纸模式下 AudioAdapter 构造时就会回调 onState，
// 那一刻 adapter 还没赋值，同步 UI 必须能容忍 null
let adapter = null;
adapter = new AudioAdapter({ onState: handleAudioState, onPlaylist: renderPlaylist });

/* 内置试听曲：壁纸里系统没声音时用它带动画面。
 * 单独一个模块（src/demo-audio.js），用 <audio> + AnalyserNode 取 64 段频段，
 * 每帧写回 adapter.bands，后面的频谱处理、节拍判定一行都不用改。 */
const demoPrefs = loadDemoPrefs();
const demoAudio = new DemoAudio({
  mode: demoPrefs.mode || 'auto',
  index: Number.isFinite(demoPrefs.index) ? demoPrefs.index : DEFAULT_TRACK_INDEX,
  volume: typeof demoPrefs.volume === 'number' ? demoPrefs.volume : 0.7,
  // 播放状态是异步回来的（play() 的 promise），播完要回头刷一次按钮
  onState: () => syncMusicUI(),
});
state.musicMode = demoAudio.mode;
state.musicVolume = demoAudio.volume;
state.musicTrack = demoAudio.index;
// 第一次进来（本地没存过）就落到 pulse；重置也回它
if (!Number.isFinite(demoPrefs.index)) demoAudio.setTrack(DEFAULT_TRACK_INDEX);

const MUSIC_MODE_LABELS = { auto: '自动（跟随系统）', demo: '只用内置曲', off: '关闭' };

function setMusicMode(m, opts = {}) {
  demoAudio.setMode(m);
  state.musicMode = demoAudio.mode;
  saveDemoPrefs(demoAudio);
  if (!opts.silent) ui.toast(t('内置曲') + ' · ' + t(MUSIC_MODE_LABELS[demoAudio.mode]), 1200);
}

function musicListItems() {
  return DEMO_TRACKS.map((tr) => ({ name: tr.name, bpm: tr.bpm || 0 }));
}

/**
 * 用户主动点「播放 / 点曲目」时统一走这里。
 * 网页版的 auto 模式是「不自动播」，所以要切成 demo，否则 play() 之后
 * 下一帧 tick 又会把它停掉（看起来就是「点了没声音」）。
 */
function startMusicPlayback() {
  if (!adapter.hosted && demoAudio.mode === 'auto') setMusicMode('demo', { silent: true });
  if (demoAudio.mode === 'off') setMusicMode(adapter.hosted ? 'auto' : 'demo', { silent: true });
  demoAudio.play();
}

function pickMusic(i) {
  demoAudio.setTrack(i);
  state.musicTrack = demoAudio.index;
  saveDemoPrefs(demoAudio);
  startMusicPlayback();      // 点列表 = 想听，直接播（浏览器里这也是一次用户手势）
  syncMusicUI();
}

function musicTrackLabel() {
  const tr = demoAudio.track();
  return tr.name + ' · ' + tr.bpm + 'bpm';
}

function musicNote() {
  const info = demoAudio.info();
  if (info.failed) return t('没找到内置曲目（单文件版没有 audio 目录）');
  if (info.mode === 'off') return t('壁纸音乐已关闭');
  if (info.playing) {
    const mm = Math.floor(info.position / 60);
    const ss = Math.floor(info.position % 60);
    return t('试听中 · {name} · {t}', { name: info.name, t: mm + ':' + String(ss).padStart(2, '0') });
  }
  if (info.blocked) return t('浏览器拦了自动播放，点一下画面或按任意键即可开始');
  return t('未播放 · {name}', { name: info.name });
}

/** 定位：把曲目在包里的位置摊开给用户看（壁纸里没法直接开资源管理器，只能给路径 + 另存为） */
let musicLocated = false;
function locateMusic() {
  musicLocated = !musicLocated;
  if (wpPanel) wpPanel.rebuild();
}

function locateMusicText() {
  const info = demoAudio.info();
  // 自定义歌曲在包外，只报它在磁盘上的位置
  if (info.custom) return t('自定义歌曲') + '：' + info.file;
  // 两行分开写：一整句挤在一起会折成四行，面板里很难看
  return t('包内位置') + '：' + info.file + '\n' + t('创意工坊目录：431960/<物品ID>/audio/');
}

function saveMusicFile() {
  const tr = demoAudio.track();
  const name = tr.file.split('/').pop();
  const a = document.createElement('a');
  a.href = tr.file;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  ui.toast(t('已请求保存 · {name}', { name }), 2600);
}

/**
 * 启用壁纸后的引导：左下角那颗齿轮是唯一的入口，不认识它的人会以为「没有设置」。
 * 只显示一次（记 localStorage），动一下鼠标就收起，14 秒后自己消失。
 */
function showWpTip(force = false) {
  const el = $('wpTip');
  if (!el) return;
  let seen = false;
  try { seen = localStorage.getItem('spectrum-ring-tip-v1') === '1'; } catch (err) { seen = false; }
  if (seen && !force) return;
  const hide = () => {
    el.classList.remove('show');
    try { localStorage.setItem('spectrum-ring-tip-v1', '1'); } catch (err) { /* noop */ }
    window.removeEventListener('pointerdown', hide, true);
    window.removeEventListener('keydown', hide, true);
    clearTimeout(hideTimer);
  };
  const hideTimer = setTimeout(hide, 14000);
  setTimeout(() => {
    el.classList.add('show');
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('keydown', hide, true);
  }, 1200);
}

/* ---------------- 总设置里的「音乐」----------------
 * 壁纸面板里已经有一组，这里再放一份：网页版没有齿轮，用户只能从工具条进设置，
 * 不给入口就等于「这个功能藏起来了」。 */
function renderMusicList() {
  const box = $('musicList');
  if (!box) return;
  box.textContent = '';
  DEMO_TRACKS.forEach((tr, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'music-item';
    b.dataset.i = String(i);
    const nm = document.createElement('b');
    nm.textContent = tr.name;
    const bpm = document.createElement('i');
    bpm.textContent = tr.bpm ? tr.bpm + 'bpm' : '';
    b.append(nm, bpm);
    b.addEventListener('click', () => pickMusic(i));
    box.appendChild(b);
  });
}

function syncMusicUI() {
  const sw = $('swMusic');
  if (sw) {
    const on = demoAudio.mode !== 'off';
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const play = $('btnMusicPlay');
  if (play) play.textContent = demoAudio.playing ? '❚❚' : '▶';
  const list = $('musicList');
  if (list) {
    const cur = demoAudio.info().custom ? -1 : demoAudio.index;
    list.querySelectorAll('.music-item').forEach((el) => {
      el.classList.toggle('on', Number(el.dataset.i) === cur);
    });
  }
  syncWpTools();
  const val = $('musicVolVal');
  const fill = $('musicVolFill');
  if (val) val.textContent = Math.round(demoAudio.volume * 100) + '%';
  if (fill) fill.style.width = (demoAudio.volume * 100).toFixed(0) + '%';
}

if ($('swMusic')) {
  $('swMusic').addEventListener('click', () => {
    // 壁纸里开 = 自动（有系统声音就让位）；网页版开 = 直接试听，否则点了没声音像坏了
    const on = demoAudio.mode === 'off';
    setMusicMode(on ? (adapter.hosted ? 'auto' : 'demo') : 'off');
    syncMusicUI();
  });
}
if ($('btnMusicPlay')) {
  $('btnMusicPlay').addEventListener('click', () => {
    if (demoAudio.playing) demoAudio.pause();
    else startMusicPlayback();
    saveDemoPrefs(demoAudio);
    syncMusicUI();
  });
}
renderMusicList();
if ($('musicVolCtl')) {
  makeDragControl($('musicVolCtl'), {
    get: () => Math.round(demoAudio.volume * 100),
    apply: (v) => {
      demoAudio.setVolume(v / 100);
      saveDemoPrefs(demoAudio);
      syncMusicUI();
    },
    perPx: 0.7,
    dbl: 70,
  });
}
if ($('musicVolReset')) {
  $('musicVolReset').addEventListener('click', () => {
    demoAudio.setVolume(0.7);
    saveDemoPrefs(demoAudio);
    syncMusicUI();
  });
}
/* 右上角快捷条：常用开关不打开面板也能点，收起后只剩一个小箭头 */
function syncWpTools() {
  const box = $('wpTools');
  if (!box) return;
  const m = $('wpTMusic');
  if (m) m.textContent = '♪ ' + demoAudio.title();
  const b = $('wpTBeat');
  if (b) {
    b.textContent = t('节拍');
    b.classList.toggle('on', state.beatOn);
  }
  const a = $('wpTAlgo');
  if (a) a.textContent = t(BEAT_ALGO_LABELS[state.beatAlgo] || '通量');
  const s = $('wpTSens');
  if (s) s.textContent = t(BEAT_SENS_LABELS[state.beatSens] || '中');
  const p = $('wpTPlay');
  if (p) p.textContent = demoAudio.playing ? '❚❚' : '▶';
  box.classList.toggle('folded', !!state.wpToolsCollapsed);
}

if ($('wpTMusic')) {
  $('wpTMusic').addEventListener('click', () => {
    demoAudio.next(1);
    state.musicTrack = demoAudio.index;
    saveDemoPrefs(demoAudio);
    ui.toast(t('内置曲') + ' · ' + demoAudio.title(), 1200);
    syncMusicUI();
  });
}
if ($('wpTBeat')) {
  $('wpTBeat').addEventListener('click', () => {
    setView('beat', !state.beatOn);
    syncWpTools();
  });
}
if ($('wpTAlgo')) {
  $('wpTAlgo').addEventListener('click', () => {
    const i = BEAT_ALGOS.indexOf(state.beatAlgo);
    setBeatAlgo(BEAT_ALGOS[(i + 1) % BEAT_ALGOS.length]);
    syncWpTools();
  });
}
if ($('wpTSens')) {
  $('wpTSens').addEventListener('click', () => {
    setBeatSense((state.beatSens + 1) % 3);
    syncWpTools();
  });
}
if ($('wpTPlay')) {
  $('wpTPlay').addEventListener('click', () => {
    if (demoAudio.playing) demoAudio.pause();
    else startMusicPlayback();
    saveDemoPrefs(demoAudio);
    syncMusicUI();
  });
}
if ($('wpTFold')) {
  $('wpTFold').addEventListener('click', () => {
    state.wpToolsCollapsed = !state.wpToolsCollapsed;
    syncWpTools();
    persistView();
  });
}

if ($('btnShowTip')) {
  $('btnShowTip').addEventListener('click', () => {
    try { localStorage.removeItem('spectrum-ring-tip-v1'); } catch (err) { /* noop */ }
    showWpTip(true);
  });
}

const orbit = createOrbit({ enabled: !adapter.hosted });

const mouse = { x: 0, y: 0, tx: 0, ty: 0, lastMove: performance.now() };
const mouseState = { x: 0, y: 0 };
let followEase = 1;
const NP_EQ_BANDS = [2, 12, 24, 38, 54];
const npEqBars = Array.from(document.querySelectorAll('#npEq i'));
let npEqT = 0;
let hueEase = 0;
let progressTick = 0;
let pauseSince = 0;        // 暂停开始的时刻（0 = 没暂停），恢复时用它算暂停了多久
let lastAudioLabel = '';   // 上一首曲名：变了就说明换曲，要重置频谱计时

function applyFollow() {
  const btn = $('btnFollow');
  if (btn) btn.textContent = t('跟随') + ' · ' + t(state.mouseFollow ? '开' : '关');
}

function toggleFollow() {
  state.mouseFollow = !state.mouseFollow;
  applyFollow();
  ui.toast(t(state.mouseFollow ? '鼠标跟随已开启' : '鼠标跟随已关闭'), 1200);
}

function handleAudioState(info) {
  if (info.mode === 'wallpaper') {
    ui.showTools(false);
    syncTransport();
    return;
  }
  if (info.mode === 'file') {
    ui.setTrack({ title: info.label, artist: t('本地音频') });
    // 换曲 = 重新开始：不重置的话，上一首攒的「该高潮了」会直接砸到新歌开头
    if (info.label && info.label !== lastAudioLabel) {
      lastAudioLabel = info.label;
      spectrum.rearm(99);
    }
  } else if (info.mode === 'mic') {
    ui.setTrack({ title: t('麦克风输入'), artist: t('实时采集') });
    spectrum.rearm(99);
  }
  syncTransport();
  syncPlayIcon();
}


/* ---------------- 播放条 / 播放列表 / 快捷键表 ---------------- */
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
let seeking = false;
let lastPlaying = null;

function fmtTime(sec) {
  const t = Math.max(0, Math.floor(sec || 0));
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}

function syncTransport() {
  const el = $('transport');
  if (!el) return;
  const show = !!adapter && adapter.mode === 'file';
  el.classList.toggle('show', show);
  if (!show) {
    const pl = $('playlist');
    if (pl) pl.classList.remove('open');
  }
}

function syncPlayIcon() {
  if (!adapter) return;
  const playing = adapter.isPlaying;
  if (playing === lastPlaying) return;
  lastPlaying = playing;
  const icon = $('playIcon');
  if (!icon) return;
  icon.innerHTML = playing
    ? '<path d="M3 2h2.1v8H3zM6.9 2H9v8H6.9z"/>'
    : '<path d="M3.6 2L10 6 3.6 10z"/>';
  const btn = $('btnPlay');
  if (btn) btn.setAttribute('aria-label', playing ? '暂停' : '播放');
}

function renderSeek(ratio) {
  const r = Math.max(0, Math.min(1, ratio || 0));
  const fill = $('seekFill');
  const knob = $('seekKnob');
  if (fill) fill.style.width = (r * 100).toFixed(2) + '%';
  if (knob) knob.style.left = (r * 100).toFixed(2) + '%';
  const cur = $('tCur');
  if (cur) cur.textContent = fmtTime(r * adapter.duration);
}

function seekFromEvent(e) {
  const bar = $('seekBar');
  if (!bar) return;
  const rect = bar.getBoundingClientRect();
  const r = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  adapter.seekRatio(r);
  renderSeek(r);
  // 跳到别的段落 = 重新开始算，别把上一段的「该高潮了」带过来
  if (typeof spectrum !== 'undefined') spectrum.rearm(1);
}

function fmtRate(v) {
  return v.toFixed(2) + '×';
}

function setRateUI(value, opts = {}) {
  const v = Math.max(0.5, Math.min(2, Math.round(value * 100) / 100));
  const applied = adapter.setRate(v);
  const val = $('rateVal');
  const fill = $('rateFill');
  if (val) val.textContent = fmtRate(applied);
  if (fill) fill.style.width = (((applied - 0.5) / 1.5) * 100).toFixed(1) + '%';
  if (!opts.silent) ui.toast(t('倍速 ') + fmtRate(applied), 900);
}

function fmtSemi(n) {
  if (Math.abs(n) < 0.05) return t('原调');
  const s = Math.abs(n).toFixed(1);
  return (n > 0 ? '+' : '-') + s;
}

let pitchWarned = false;
function setPitchUI(value, opts = {}) {
  const n = Math.max(-12, Math.min(12, Math.round(value * 10) / 10));
  state.semitones = n;
  adapter.setSemitones(n).then(() => {
    // 有些内嵌内核没有 AudioWorklet：以前是静默失效（拖了没反应），至少要说一声
    if (adapter.pitchFailed && !pitchWarned) {
      pitchWarned = true;
      ui.toast(t('这个环境不支持变调，请用 Chrome / Edge 打开'), 3600);
    }
  });
  const val = $('pitchVal');
  const fill = $('pitchFill');
  if (val) val.textContent = fmtSemi(n);
  if (fill) fill.style.width = (((n + 12) / 24) * 100).toFixed(1) + '%';
  if (!opts.silent) {
    ui.toast(Math.abs(n) < 0.05 ? t('回到原调') : (n > 0 ? t('升 ') : t('降 ')) + Math.abs(n).toFixed(1) + t(' 个半音'), 1000);
  }
  persistView();
}

const VOLUME_MAX = 200;   // 100% 以上是增益，输出端有软限幅兜着，不会削顶爆音
function setVolumeUI(value, opts = {}) {
  const v = Math.max(0, Math.min(VOLUME_MAX, Math.round(value)));
  state.volume = v;
  adapter.setVolume(v);
  const val = $('volVal');
  const fill = $('volFill');
  if (val) val.textContent = v + '%';
  if (fill) fill.style.width = (v / VOLUME_MAX) * 100 + '%';
  if (!opts.silent) ui.toast(t('音量') + ' ' + v + '%', 800);
  persistView();
}

function stepRate(dir, fine = false) {
  setRateUI(adapter.rate + dir * (fine ? 0.01 : 0.05));
}

/* 水平拖动改数值：向右变大，双击复位 */
function makeDragControl(el, { get, apply, perPx, dbl }) {
  if (!el) return;
  let active = false;
  let startX = 0;
  let startVal = 0;
  el.addEventListener('pointerdown', (e) => {
    active = true;
    startX = e.clientX;
    startVal = get();
    el.classList.add('active');
    if (el.setPointerCapture) {
      try { el.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    e.preventDefault();
  });
  window.addEventListener('pointermove', (e) => {
    if (!active) return;
    apply(startVal + (e.clientX - startX) * perPx);
  });
  const stop = () => {
    if (!active) return;
    active = false;
    el.classList.remove('active');
  };
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  el.addEventListener('dblclick', () => { if (dbl !== undefined) apply(dbl); });
}

function seekBy(delta) {
  if (adapter.mode !== 'file') return;
  adapter.seek(adapter.currentTime + delta);
  spectrum.rearm(1);
  ui.toast(t(delta > 0 ? '快进' : '快退') + ' ' + Math.abs(delta) + t(' 秒'), 800);
}

function closePanels(except) {
  for (const id of ['palette', 'viewPanel', 'playlist', 'recPanel', 'dropPanel', 'resetPanel', 'help', 'langMenu']) {
    if (id === except) continue;
    const node = $(id);
    if (node) node.classList.remove('open');
  }
  if (typeof updateEmptyHint === 'function') updateEmptyHint();
}

function togglePlaylist(force) {
  const el = $('playlist');
  if (!el) return;
  const next = force === undefined ? !el.classList.contains('open') : !!force;
  el.classList.toggle('open', next);
  if (next) {
    closePanels('playlist');
    const list = $('plList');
    if (list) list.scrollTop = 0;
  }
  updateEmptyHint();
}

const HELP_GROUPS = [
  {
    title: '播放',
    rows: [
      ['空格', '播放 / 暂停'],
      ['← →', '快退 / 快进 5 秒'],
      ['Shift ← →', '上一首 / 下一首'],
      ['↑ ↓', '倍速'],
      ['- =', '音量 −1% / +1%'],
      ['L', '播放列表'],
    ],
  },
  {
    title: '画面',
    rows: [
      ['1 – 8', '配色模板'],
      ['[ ]', '上一套 / 下一套配色'],
      [', .', '变调 −0.1 / +0.1'],
      ['U', '切换语言'],
      ['H', '显示 / 隐藏界面'],
      ['T / N', '时间 / 曲名开关'],
      ['E / Y', '高潮特效 / 时间样式'],
    ],
  },
  {
    title: '镜头',
    rows: [
      ['拖动', '旋转视角'],
      ['滚轮', '推拉镜头'],
      ['Shift 滚轮', '广角'],
      ['R', '镜头复位'],
    ],
  },
  {
    title: '其他',
    rows: [
      ['G', '手动高潮'],
      ['B', '翻转归正'],
      ['F', '全屏'],
      ['\\', '收放工具栏'],
      ['拖动时间', '移动时钟'],
      ['?', '打开 / 关闭本表'],
      ['Esc', '关闭所有面板'],
    ],
  },
];

function buildHelp() {
  const wrap = $('helpGrid');
  if (!wrap) return;
  wrap.innerHTML = '';
  for (const group of HELP_GROUPS) {
    const box = document.createElement('div');
    box.className = 'group';
    const h = document.createElement('h5');
    h.textContent = t(group.title);
    box.appendChild(h);
    for (const [k, v] of group.rows) {
      const row = document.createElement('div');
      row.className = 'row';
      const kb = document.createElement('kbd');
      kb.textContent = t(k);
      const sp = document.createElement('span');
      sp.textContent = t(v);
      row.append(kb, sp);
      box.appendChild(row);
    }
    wrap.appendChild(box);
  }
}

function toggleHelp(force) {
  const el = $('help');
  if (!el) return;
  const next = force === undefined ? !el.classList.contains('open') : !!force;
  el.classList.toggle('open', next);
  if (next) closePanels('help');
  updateEmptyHint();
}

const META_CACHE = new WeakMap();
let lastPlIndex = -1;

function fmtDur(sec) {
  const t = Math.max(0, Math.round(sec || 0));
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}

function loadMeta(file) {
  return new Promise((resolve) => {
    if (META_CACHE.has(file)) {
      resolve(META_CACHE.get(file));
      return;
    }
    let url = '';
    const audio = new Audio();
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      try { URL.revokeObjectURL(url); } catch (err) { /* noop */ }
      META_CACHE.set(file, value);
      resolve(value);
    };
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => done(isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => done(0);
    try {
      url = URL.createObjectURL(file);
      audio.src = url;
    } catch (err) {
      done(0);
    }
    setTimeout(() => done(0), 8000);
  });
}

async function hydrateDurations() {
  if (!adapter || !adapter.playlist.length) return;
  const missing = adapter.playlist.filter((f) => !META_CACHE.has(f));
  if (!missing.length) return;
  for (const file of missing) await loadMeta(file);
  renderPlaylist(adapter.playlist, adapter.index);
}

// 自定义曲名：按「文件名|大小」记在 localStorage，重开文件也还在
const NAME_KEY = 'spectrum-ring-names';
let customNames = {};
try { customNames = JSON.parse(localStorage.getItem(NAME_KEY) || '{}') || {}; } catch (err) { customNames = {}; }

const nameKey = (file) => String((file && file.name) || '') + '|' + String((file && file.size) || 0);
function rememberName(file, name) {
  const k = nameKey(file);
  if (name) customNames[k] = name;
  else delete customNames[k];
  try { localStorage.setItem(NAME_KEY, JSON.stringify(customNames)); } catch (err) { /* noop */ }
}

function displayName(file) {
  const custom = customNames[nameKey(file)];
  if (custom) return custom;
  return String((file && file.name) || '').replace(/\.[^.]+$/, '');
}

function beginRename(file, nameEl) {
  if (!nameEl || !file) return;
  const input = document.createElement('input');
  input.className = 'rename';
  input.type = 'text';
  input.value = displayName(file);
  input.maxLength = 64;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (commit && v) rememberName(file, v);
    renderPlaylist(adapter.playlist, adapter.index);
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('pointerdown', (e) => e.stopPropagation());
}

/** 行内拖动排序：拖动超过 5px 才算拖，避免误触播放 */
function attachRowDrag(li, i, st) {
  let active = false;
  let startY = 0;
  let marker = null;
  let rows = null;
  let target = i;

  const onMove = (e) => {
    if (!active) return;
    if (!st.moved) {
      if (Math.abs(e.clientY - startY) < 5) return;
      st.moved = true;
      const list = li.parentElement;
      rows = Array.from(list.querySelectorAll('li')).filter((n) => !n.classList.contains('empty') && n !== marker);
      li.classList.add('dragging');
      marker = document.createElement('li');
      marker.className = 'dropmark';
      list.insertBefore(marker, li);
    }
    const list = li.parentElement;
    let idx = rows.length;
    for (let k = 0; k < rows.length; k += 1) {
      const r = rows[k].getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { idx = k; break; }
    }
    target = idx;
    if (rows[idx]) list.insertBefore(marker, rows[idx]);
    else list.appendChild(marker);
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (!active) return;
    active = false;
    if (!st.moved) return;
    li.classList.remove('dragging');
    if (marker && marker.parentElement) marker.remove();
    marker = null;
    let to = target;
    if (to > i) to -= 1;
    if (to !== i) {
      adapter.moveItem(i, to);
      persistOrder();
    } else {
      renderPlaylist(adapter.playlist, adapter.index);
    }
  };

  li.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest && e.target.closest('.rm, .edit, input')) return;
    active = true;
    st.moved = false;
    startY = e.clientY;
    target = i;
    rows = null;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });
}

/** 拖动排序后把新顺序写回 IndexedDB */
function persistOrder() {
  if (!adapter || !adapter.playlist.length) return;
  setOrder(adapter.playlist.map((f) => (f ? f.__dbId : null))).catch(() => {});
}

/**
 * 打开页面时恢复上次的播放列表。
 * 恢复后不自动播：浏览器不允许无手势播放，而且用户可能只是打开看看。
 */
async function restorePlaylist() {
  if (!adapter || adapter.hosted) return; // 壁纸模式由系统播放器接管，不去抢
  try {
    const rows = await listTracks();
    if (!rows.length || adapter.playlist.length) return;
    const files = [];
    for (const r of rows) {
      if (!r || !r.blob) continue;
      let f;
      try {
        f = new File([r.blob], r.name || 'track', {
          type: r.type || 'audio/mpeg',
          lastModified: r.lastModified || Date.now(),
        });
      } catch (err) {
        f = new File([r.blob], r.name || 'track');
      }
      f.__dbId = r.id;
      files.push(f);
    }
    if (!files.length) return;
    adapter.playlist = files;
    await adapter.playIndex(0, { autoplay: false });
    hydrateDurations();
    updateEmptyHint();
    syncTransport();
    syncPlayIcon();
    ui.toast(t('已恢复播放列表 · {n} 首', { n: files.length }), 2400);
  } catch (err) { /* 记忆失败就当没有，不影响播放 */ }
}

function renderPlaylist(files, index) {
  const list = $('plList');
  const title = $('plTitle');
  if (!list) return;
  const arr = Array.from(files || []);
  if (title) title.textContent = t('播放列表');
  list.innerHTML = '';

  if (!arr.length) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = t('还没有曲目 · 拖入音频文件开始');
    list.appendChild(empty);
    const total = $('plTotal');
    if (total) total.textContent = '';
    lastPlIndex = -1;
    // 列表被清空（或删到只剩零首）时收起面板，把底部空状态卡片让出来
    const panel = $('playlist');
    if (panel && panel.classList.contains('open')) panel.classList.remove('open');
    syncTransport();
    updateEmptyHint();
    return;
  }

  let known = 0;
  let sum = 0;
  arr.forEach((file, i) => {
    const li = document.createElement('li');
    if (i === index) li.className = 'active';
    const st = { moved: false };
    const idx = document.createElement('span');
    idx.className = 'idx';
    idx.textContent = String(i + 1).padStart(2, '0');
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = displayName(file);
    nm.title = displayName(file) + ' · 双击改名';
    const dur = document.createElement('span');
    dur.className = 'dur';
    const d = META_CACHE.get(file);
    if (d) {
      dur.textContent = fmtDur(d);
      known += 1;
      sum += d;
    } else {
      dur.textContent = '--:--';
    }
    const edit = document.createElement('span');
    edit.className = 'edit';
    edit.textContent = '✎';
    edit.title = '重命名';
    edit.addEventListener('click', (ev) => {
      ev.stopPropagation();
      beginRename(file, li.querySelector('.nm'));
    });
    const rm = document.createElement('span');
    rm.className = 'rm';
    rm.textContent = '×';
    rm.title = '从列表移除';
    rm.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const id = file && file.__dbId;
      adapter.removeAt(i);
      if (id) removeTrack(id);
    });
    li.addEventListener('click', () => {
      if (st.moved) { st.moved = false; return; }
      adapter.playIndex(i);
    });
    li.addEventListener('dblclick', (ev) => {
      if (ev.target.closest && ev.target.closest('.rm, .edit')) return;
      beginRename(file, li.querySelector('.nm'));
    });
    attachRowDrag(li, i, st);
    li.append(idx, nm, dur, edit, rm);
    list.appendChild(li);
  });

  const total = $('plTotal');
  if (total) {
    total.textContent = arr.length + ' 首' + (known === arr.length ? ' · ' + fmtDur(sum) : '');
  }

  if (adapter.mode === 'file' && arr[index]) {
    ui.setTrack({
      title: displayName(arr[index]),
      artist: t('本地播放 · {a}/{b}', { a: index + 1, b: arr.length }),
    });
  }

  if (lastPlIndex !== index) {
    lastPlIndex = index;
    const active = list.querySelector('li.active');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
  }

  syncTransport();
  syncPlayIcon();
}

const CLOCK_STYLE_NAMES = ['大字', '横排', '双行', '极简'];
const CLOCK_POS_KEY = 'spectrum-ring-clockpos';
let clockPos = null;

function applyClockStyle(index, opts = {}) {
  const n = CLOCK_STYLE_NAMES.length;
  const i = ((Math.round(index) % n) + n) % n;
  state.clockStyle = i;
  const el = $('clock');
  if (el) {
    el.classList.remove('style-a', 'style-b', 'style-c', 'style-d');
    el.classList.add('style-' + 'abcd'[i]);
  }
  const btn = $('btnClockStyle');
  if (btn) btn.textContent = t(CLOCK_STYLE_NAMES[i]);
  if (!opts.silent) ui.toast(t('时间样式 · {name}', { name: t(CLOCK_STYLE_NAMES[i]) }), 900);
  persistView();
}

function saveClockPos() {
  try {
    if (clockPos) localStorage.setItem(CLOCK_POS_KEY, JSON.stringify(clockPos));
    else localStorage.removeItem(CLOCK_POS_KEY);
  } catch (err) { /* noop */ }
}

function applyClockPos(x, y) {
  const el = $('clock');
  if (!el) return;
  const s = state.uiScale || 1;
  const w = (el.offsetWidth || 160) * s;
  const h = (el.offsetHeight || 60) * s;
  const cx = Math.max(8, Math.min(window.innerWidth - w - 8, x));
  const cy = Math.max(8, Math.min(window.innerHeight - h - 8, y));
  clockPos = { x: Math.round(cx), y: Math.round(cy) };
  el.style.left = clockPos.x + 'px';
  el.style.top = clockPos.y + 'px';
  el.style.right = 'auto';
}

function resetClockPos() {
  const el = $('clock');
  clockPos = null;
  if (el) {
    el.style.left = '';
    el.style.top = '';
    el.style.right = '';
  }
  saveClockPos();
}

function initClockDrag() {
  const el = $('clock');
  if (!el) return;
  let dragging = false;
  let ox = 0;
  let oy = 0;

  el.addEventListener('pointerdown', (e) => {
    if (adapter && adapter.hosted) return;
    const rect = el.getBoundingClientRect();
    dragging = true;
    ox = e.clientX - rect.left;
    oy = e.clientY - rect.top;
    el.classList.add('dragging');
    el.style.right = 'auto';
    el.style.left = rect.left + 'px';
    el.style.top = rect.top + 'px';
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    applyClockPos(e.clientX - ox, e.clientY - oy);
  });
  const stop = () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('dragging');
    saveClockPos();
  };
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  el.addEventListener('dblclick', () => {
    resetClockPos();
    ui.toast(t('时钟已复位'), 900);
  });

  try {
    const raw = localStorage.getItem(CLOCK_POS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) applyClockPos(p.x, p.y);
    }
  } catch (err) { /* noop */ }

  window.addEventListener('resize', () => {
    if (clockPos) applyClockPos(clockPos.x, clockPos.y);
  });
}

const NOW_POS_KEY = 'spectrum-ring-nowpos';
let nowPos = null;

function saveNowPos() {
  try {
    if (nowPos) localStorage.setItem(NOW_POS_KEY, JSON.stringify(nowPos));
    else localStorage.removeItem(NOW_POS_KEY);
  } catch (err) { /* noop */ }
}

function applyNowPos(x, y) {
  const el = $('now');
  if (!el) return;
  const s = state.uiScale || 1;
  const bw = el.offsetWidth || 260;
  const bh = el.offsetHeight || 64;
  const w = bw * s;
  const h = bh * s;
  const cx = Math.max(8, Math.min(window.innerWidth - w - 8, x));
  const cy = Math.max(8, Math.min(window.innerHeight - h - 8, y));
  nowPos = { x: Math.round(cx), y: Math.round(cy) };
  // transform-origin 是 bottom right：视觉左上角比布局左上角小 (s-1)*宽，
  // 所以布局坐标要往右下补偿，视觉位置才正好落在 x/y
  el.style.left = (nowPos.x + bw * (s - 1)) + 'px';
  el.style.top = (nowPos.y + bh * (s - 1)) + 'px';
  el.style.right = 'auto';
  el.style.bottom = 'auto';
}

function resetNowPos() {
  const el = $('now');
  nowPos = null;
  if (el) {
    el.style.left = '';
    el.style.top = '';
    el.style.right = '';
    el.style.bottom = '';
  }
  saveNowPos();
}

function initNowDrag() {
  const el = $('now');
  if (!el) return;
  let dragging = false;
  let ox = 0;
  let oy = 0;

  el.addEventListener('pointerdown', (e) => {
    if (adapter && adapter.hosted) return;
    const rect = el.getBoundingClientRect();
    dragging = true;
    ox = e.clientX - rect.left;
    oy = e.clientY - rect.top;
    el.classList.add('dragging');
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    applyNowPos(rect.left, rect.top);
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    applyNowPos(e.clientX - ox, e.clientY - oy);
  });
  const stop = () => {
    if (!dragging) return;
    dragging = false;
    el.classList.remove('dragging');
    saveNowPos();
  };
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  el.addEventListener('dblclick', () => {
    resetNowPos();
    ui.toast(t('曲名位置已复位'), 900);
  });

  try {
    const raw = localStorage.getItem(NOW_POS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) applyNowPos(p.x, p.y);
    }
  } catch (err) { /* noop */ }

  window.addEventListener('resize', () => {
    if (nowPos) applyNowPos(nowPos.x, nowPos.y);
  });
}

function buildTemplates() {
  const grid = $('tplGrid');
  if (!grid) return;
  grid.innerHTML = '';
  for (const key of themeOrder) {
    const theme = THEMES[key];
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.theme = key;
    b.title = t(theme.name);
    const st = themeStops(theme);
    b.style.background = 'linear-gradient(90deg,' + st[0] + ' 0%,' + st[1] + ' 25%,' + st[2] + ' 50%,' + st[3] + ' 75%,' + st[4] + ' 100%)';
    // 拖动换顺序（8 个预设模板）
    let dragged = false;
    b.draggable = true;
    b.addEventListener('dragstart', (e) => {
      dragged = true;
      b.classList.add('drag');
      try { e.dataTransfer.setData('text/plain', key); } catch (err) { /* noop */ }
      e.dataTransfer.effectAllowed = 'move';
    });
    b.addEventListener('dragend', () => {
      b.classList.remove('drag');
      grid.querySelectorAll('.over').forEach((n) => n.classList.remove('over'));
      setTimeout(() => { dragged = false; }, 30);
    });
    b.addEventListener('dragover', (e) => {
      e.preventDefault();
      b.classList.add('over');
    });
    b.addEventListener('dragleave', () => b.classList.remove('over'));
    b.addEventListener('drop', (e) => {
      e.preventDefault();
      b.classList.remove('over');
      const from = e.dataTransfer.getData('text/plain');
      if (from && from !== key) moveTheme(from, key);
    });
    b.addEventListener('click', () => {
      if (dragged) return;
      applyTheme(key);
    });
    const badge = document.createElement('b');
    badge.className = 'tk';
    badge.textContent = String(themeOrder.indexOf(key) + 1);
    b.appendChild(badge);
    // 左上角小圆点：是否加入变色循环（点它不换色、不触发拖动排序）
    const cy = document.createElement('span');
    cy.className = 'cy';
    cy.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      b.draggable = false;
      setTimeout(() => { b.draggable = true; }, 320);
    });
    cy.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleThemeCycle(key);
    });
    b.appendChild(cy);
    grid.appendChild(b);
  }
  syncTemplates();
}

function syncTemplates() {
  document.querySelectorAll('#tplGrid button[data-theme]').forEach((b) => {
    // 模板按钮是启动时一次性建好的，切语言时必须在这里补译，否则 title 永远是中文
    const theme = THEMES[b.dataset.theme];
    if (theme) b.title = t(theme.name);
    b.classList.toggle('active', b.dataset.theme === state.themeKey);
    const cy = b.querySelector('.cy');
    if (cy) {
      const on = readThemeMeta(b.dataset.theme).cycle;
      cy.classList.toggle('on', on);
      cy.title = t('加入变色循环') + ' · ' + t(on ? '开' : '关');
    }
  });
}

function applyRecordSeconds(sec) {
  const v = Math.max(5, Math.min(120, Math.round(sec || 20)));
  state.recordSeconds = v;
  const val = $('recVal');
  const fill = $('recFill');
  if (val) val.textContent = t('{n} 秒', { n: v });
  if (fill) fill.style.width = (((v - 5) / 115) * 100).toFixed(1) + '%';
  const btn = $('btnRecord');
  if (btn && !isRecording()) btn.textContent = t('开始录制');
  updateRecordHint();
  persistView();
}

const REC_FPS_MIN = 30;
const REC_FPS_MAX = 300;

function clampRecFps(v) {
  const n = Math.round(Number(v) / 5) * 5;
  if (!Number.isFinite(n)) return REC_FPS_MIN;
  return Math.max(REC_FPS_MIN, Math.min(REC_FPS_MAX, n));
}

function syncFpsBtn() {
  const val = $('recFpsVal');
  const fill = $('recFpsFill');
  if (val) val.textContent = state.recordFps + 'fps';
  if (fill) fill.style.width = (((state.recordFps - REC_FPS_MIN) / (REC_FPS_MAX - REC_FPS_MIN)) * 100).toFixed(1) + '%';
}

function setRecordFps(v, opts = {}) {
  state.recordFps = clampRecFps(v);
  syncFpsBtn();
  persistView();
  if (!opts.silent) ui.toast(t('录制帧率') + ' · ' + state.recordFps + 'fps', 900);
}

/* ---------------- 配色渐变 ----------------
 * 自动变色如果直接 applyTheme，颜色是「啪」地跳过去的，很生硬。
 * 这里用 2.6 秒做一次三色插值，插值期间直接改场景材质和 CSS 变量，
 * 走完再把 themeKey / 本地存储真正落定。
 */
let colorFade = null;
/** 渐变的「目标」：让连续的节拍变色能接着往下排，而不是每次都回到同一个下一套 */
function fadeTargetId() {
  if (colorFade && colorFade.targetId) return colorFade.targetId;
  return state.themeKey === 'custom'
    ? (state.activeSlot >= 0 ? 'slot:' + state.activeSlot : 'custom')
    : 'theme:' + state.themeKey;
}

const rgbOf = (hex) => {
  const raw = String(hex || '#000').replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hexOf = (r, g, b) => '#' + [r, g, b]
  .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
  .join('');

function mixHex(a, b, t) {
  const A = rgbOf(a);
  const B = rgbOf(b);
  return hexOf(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}

/** 只改画面颜色，不动 themeKey / 槽位 / 存储 */
function paintLive(colors) {
  const theme = makeCustomTheme(colors);
  stage.setTheme(theme);
  document.documentElement.style.setProperty('--accent', theme.accent);
  document.body.style.background = theme.bg;
  state.customColors = normalizeColors(theme);
}

const COLOR_KEYS = ['low', 'low2', 'mid', 'high2', 'high'];

function startColorFade(to, commit, dur = 2.6, targetId = '') {
  // 0 秒 = 直接切，不留动画（用户把「渐变时长」拖到底就是想要硬切）
  if (!(dur > 0.02)) {
    colorFade = null;
    paintLive(to);
    commit();
    return;
  }
  colorFade = {
    from: { ...state.customColors },
    to,
    t: 0,
    dur,
    commit,
    targetId,
  };
}

function stepColorFade(dt) {
  if (!colorFade) return;
  colorFade.t = Math.min(1, colorFade.t + dt / colorFade.dur);
  const k = colorFade.t;
  // easeInOutQuad：两头慢中间快，看起来像「化开」而不是「换挡」
  const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  const mixed = {};
  for (const key of COLOR_KEYS) {
    mixed[key] = mixHex(colorFade.from[key] || colorFade.from.mid, colorFade.to[key] || colorFade.to.mid, e);
  }
  paintLive(mixed);
  if (colorFade.t >= 1) {
    const f = colorFade;
    colorFade = null;
    f.commit();
  }
}

function applyTheme(key, options = {}) {
  colorFade = null;   // 手动换色优先，取消正在跑的渐变
  if (key === 'custom') {
    applyCustom(state.customColors, options);
    return;
  }
  const theme = getTheme(key);
  state.themeKey = theme.key;
  state.activeSlot = -1;
  state.customColors = normalizeColors(theme);
  stage.setTheme(theme);
  document.documentElement.style.setProperty('--accent', theme.accent);
  document.body.style.background = theme.bg;
  ui.setThemeName(theme.name);
  syncTemplates();
  syncColorInputs();
  try { localStorage.setItem(STORE_KEY, theme.key); } catch (err) { /* noop */ }
  if (!options.silent) ui.toast(t('配色 · {name}', { name: t(theme.name) }), 1200);
}

// 翻转「归正」冲顶那一瞬的钩子：可选换一套配色。
// 这里是「秒切」——不留渐变：切换发生在最后一根柱子冲顶的那一帧，
// 硬切才有「被砸了一下」的感觉，渐变会把这口气拖散。
stage.onRight = () => {
  if (!state.recolorOnRight) return;
  colorFade = null;   // 正在跑的渐变先掐掉，否则会盖住这次硬切
  paletteCycle(1, { silent: true, mode: 'flip' });
};

function applyCustom(colors, options = {}) {
  if (!options.live) colorFade = null;
  const theme = makeCustomTheme(colors);
  state.themeKey = 'custom';
  state.customColors = normalizeColors(theme);
  state.activeSlot = typeof options.keepSlot === 'number' ? options.keepSlot : -1;
  stage.setTheme(theme);
  document.documentElement.style.setProperty('--accent', theme.accent);
  document.body.style.background = theme.bg;
  ui.setThemeName('自定义');
  syncTemplates();
  syncColorInputs();
  if (!options.live) {
    try {
      localStorage.setItem(STORE_KEY, 'custom');
      localStorage.setItem(COLOR_KEY, JSON.stringify(state.customColors));
    } catch (err) { /* noop */ }
  }
  if (!options.silent) ui.toast(t('配色 · {name}', { name: t('自定义') }), 1200);
}

function syncColorInputs() {
  const c = normalizeColors(state.customColors);
  for (const key of COLOR_KEYS) {
    const el = $('color' + key.charAt(0).toUpperCase() + key.slice(1));
    if (el) el.value = c[key];
  }
}

function parseWeColor(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const parts = value.trim().split(/\s+/).map(Number);
  if (parts.length < 3 || parts.some((v) => Number.isNaN(v))) return fallback;
  const hex = (v) => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0');
  return '#' + hex(parts[0]) + hex(parts[1]) + hex(parts[2]);
}

function viewState() {
  return {
    clock: state.showClock,
    track: state.showNowPlaying,
    chrome: state.uiVisible,
    effects: state.effects,
    halo: state.halo,
    core: state.corePulse,
    cdetail: state.colorDetail,
    autocolor: state.autoColor,
    aperiod: state.autoPeriod,
    cdur: state.colorFade,
    cswitch: state.colorSwitch,
    bfade: state.beatFade,
    beat: state.beatOn,
    beatmode: state.beatMode,
    bgap: state.beatGap,
    jet: state.jet,
    jetdir: state.jetDir,
    fsens: state.followSens,
    keys: state.keysOn,
    balgo: state.beatAlgo,
    bsens: state.beatSens,
    uiscale: state.uiScale,
    wpdx: state.wpDx,
    wpdy: state.wpDy,
    wpcollapsed: state.wpCollapsed.slice(),
    intens: state.intensity,
    bloom: state.bloom,
    choreo: state.choreo,
    layers: state.layers,
    waterfall: state.waterfall,
    mdrag: state.mouseDrag,
    mfollow: state.mouseFollow,
    dcool: state.dropCool,
    tfps: state.targetFps,
    style: state.clockStyle,
    rec: state.recordSeconds,
    hd: state.recordHD,
    audio: state.recordAudio,
    fps: state.recordFps,
    rotate: state.autoRotate,
    drop: state.dropTypes.slice(),
    recolor: state.recolorOnRight,
    pitch: state.semitones,
    vol: state.volume,
    q: state.quality,
    qlock: state.qualityLock,
    tools: state.toolsCollapsed,
    wptools: state.wpToolsCollapsed,
    mode: adapter ? adapter.playMode : 'seq',
  };
}

function syncSwitches() {
  if (typeof syncWpTools === 'function') syncWpTools();
  const map = viewState();
  document.querySelectorAll('#viewPanel [data-view], #dropPanel [data-view]').forEach((btn) => {
    const on = !!map[btn.dataset.view];
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function persistView() {
  try { localStorage.setItem(VIEW_KEY, JSON.stringify(viewState())); } catch (err) { /* noop */ }
}

function applyVisibility() {
  $('clock').style.display = state.showClock ? '' : 'none';
  $('now').style.display = state.showNowPlaying ? '' : 'none';
  document.body.classList.toggle('ui-hidden', !state.uiVisible);
  if (state.uiVisible) ui.poke();
  syncSwitches();
  persistView();
}


function toggleTools() {
  state.toolsCollapsed = !state.toolsCollapsed;
  const tools = $('tools');
  if (tools) tools.classList.toggle('collapsed', state.toolsCollapsed);
  persistView();
}

/** [ ] 循环：预设配色 → 已保存的我的配色 → 回到第一个预设 */
/* 手动换色（按钮 / 右键 / [ ]）不让用户等 10 秒：
 * 渐变时长拉得很长时，点一下「下一套配色」几乎看不出变化，就会被当成没反应。 */
const MANUAL_FADE_MAX = 2.2;
function manualFade() {
  return Math.min(state.colorFade, MANUAL_FADE_MAX);
}

function paletteCycle(dir, opts = {}) {
  const slots = readSlots();
  const flipMode = opts.mode === 'flip';
  const items = themeOrder.filter((k) => readThemeMeta(k).cycle).map((k) => ({ type: 'theme', key: k }));
  slots.forEach((slot, i) => {
    if (!slot) return;
    const meta = readSlotMeta(i);
    /* 「加入变色循环」是总开关：没勾的配色任何轮换都不该出现，
     * 「参与 B 翻转」只是在循环里的进一步筛选。
     * 以前 B 只看 flip（默认就是开的），所以没加入循环的配色照样会被 B 翻出来；
     * 而且一个都没勾时还会退回「用全部自定义色」，等于把你取消的勾选又全勾回去了。 */
    if (!meta.cycle) return;
    if (flipMode ? meta.flip : true) items.push({ type: 'slot', index: i });
  });
  if (!items.length) {
    if (!opts.silent) ui.toast(t('没有可切换的配色'), 1500);
    return;
  }
  if (items.length === 1) {
    if (!opts.silent) ui.toast(t('循环里只有这一套配色'), 1500);
    return;
  }
  const idOf = (it) => (it.type === 'theme' ? 'theme:' + it.key : 'slot:' + it.index);
  // 渐变过程中「当前是哪一套」要认渐变的目标，否则连着两拍都会指向同一套，越切越不动
  const activeId = fadeTargetId();
  let cur = items.findIndex((it) => idOf(it) === activeId);
  if (cur < 0) cur = 0;
  const next = items[(cur + dir + items.length) % items.length];
  if (next.type === 'theme') {
    if (opts.fade) {
      const theme = getTheme(next.key);
      startColorFade(
        normalizeColors(theme),
        () => applyTheme(next.key, { silent: true }),
        opts.dur === undefined ? 2.6 : opts.dur,
        idOf(next)
      );
      if (!opts.silent) ui.toast(t('配色') + ' · ' + t(theme.name), 1000);
    } else {
      applyTheme(next.key, opts);
    }
  } else {
    const colors = slots[next.index];
    if (!colors) return;
    if (opts.fade) {
      startColorFade({ ...colors }, () => {
        state.activeSlot = next.index;
        applyCustom(colors, { silent: true, keepSlot: next.index });
        renderSlots();
      }, opts.dur === undefined ? 2.6 : opts.dur, idOf(next));
    } else {
      state.activeSlot = next.index;
      applyCustom(colors, { silent: true, keepSlot: next.index });
      renderSlots();
      if (!opts.silent) ui.toast(t('我的配色 {n}', { n: next.index + 1 }), 1000);
    }
  }
}

const COLOR_SWITCH_LABELS = { fade: '渐变', instant: '秒切' };

function syncColorSwitchBtn() {
  const b = $('btnColorSwitch');
  if (b) b.textContent = t(COLOR_SWITCH_LABELS[state.colorSwitch] || '渐变');
}

function setColorSwitch(mode, opts = {}) {
  state.colorSwitch = mode === 'instant' ? 'instant' : 'fade';
  syncColorSwitchBtn();
  persistView();
  if (!opts.silent) ui.toast(t('配色切换') + ' · ' + t(COLOR_SWITCH_LABELS[state.colorSwitch]), 1100);
}

/**
 * 「下一套配色」的统一入口：按钮、右键、单击动作、键盘共用。
 * 秒切 / 渐变由「切换方式」决定，渐变时长仍然用侧栏那个滑杆，两处不会各说各话。
 */
function nextPalette(dir = 1, opts = {}) {
  const fade = state.colorSwitch !== 'instant';
  return paletteCycle(dir, { ...opts, fade, dur: fade ? manualFade() : 0 });
}

/**
 * 显式设置某个开关（面板里点开关时用，比 toggleView 多一层「值一样就不动」的判断）。
 * 壁纸设置面板和侧栏共用这一套，状态永远只有一份。
 */
function setView(key, on) {
  const cur = viewState()[key];
  if (!!cur !== !!on) toggleView(key);
}

function cycleBeatMode(opts = {}) {
  const i = BEAT_MODES.indexOf(state.beatMode);
  state.beatMode = BEAT_MODES[(i + 1) % BEAT_MODES.length];
  syncBeatModeBtn();
  persistView();
  if (!opts.silent) ui.toast(t('节拍动作') + ' · ' + t(BEAT_MODE_LABELS[state.beatMode]), 1200);
}

function toggleView(key) {
  const map = viewState();
  const next = !map[key];
  if (key === 'keys') {
    state.keysOn = next;
    ui.toast(t('按键触发') + ' · ' + t(next ? '开' : '关'), 1100);
  } else if (key === 'clock') state.showClock = next;
  else if (key === 'track') state.showNowPlaying = next;
  else if (key === 'chrome') state.uiVisible = next;
  else if (key === 'effects') state.effects = next;
  else if (key === 'core') {
    state.corePulse = next;
    stage.setCorePulse(next);
    ui.toast(t('球体缩放') + ' · ' + t(next ? '开' : '关'), 1100);
  } else if (key === 'halo') {
    state.halo = next;
    stage.setHalo(next);
    // 切到「开」时立刻放一次，让你马上看到区别；切到「关」时球体辉光会立刻暗下去
    if (next) { fireClimax(0.8); ui.toast(t('光晕已开'), 1200); }
    else ui.toast(t('光晕已关'), 1200);
  } else if (key === 'recolor') {
    state.recolorOnRight = next;
    ui.toast(t('归正变色') + ' · ' + t(next ? '开' : '关'), 1200);
  } else if (key === 'beat') {
    state.beatOn = next;
    state.beatGate = 0;
    state.beatGapMs = 0;
    if (!next) {
      // 关掉节拍高潮时，别让自动高潮「攒了半天的气」一关就炸
      spectrum.lastDropAt = -100;
    }
    ui.toast(t('节拍触发') + ' · ' + t(next ? '开' : '关'), 1200);
  } else if (key === 'autocolor') {
    state.autoColor = next;
    ui.toast(t('自动变色') + ' · ' + t(next ? '开' : '关'), 1200);
  } else if (key === 'effects') {
    if (!next) stage.clearDropFX();
    ui.toast(t('高潮特效') + ' · ' + t(next ? '开' : '关'), 1200);
  }
  applyVisibility();
  if (key === 'chrome' && !next) ui.toast(t('界面已隐藏 · 按 H 恢复'), 2800);
}

function applySize() {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const baseDpr = Math.min(window.devicePixelRatio || 1, DPR_CAP[state.quality]);
  // 录制时把画布像素提到 2 倍，但宽不超过 3840（VP9 5.1 的上限，再大编码器直接失败）
  const cap = Math.max(1, 3840 / width);
  const dpr = recordDPR ? Math.min(Math.max(baseDpr, recordDPR), cap) : baseDpr;
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  stage.resize(width, height);
  post.setSize(width, height, dpr);
  post.setQuality(state.quality);
}

function degrade() {
  if (state.qualityLock) return;
  const idx = QUALITY_ORDER.indexOf(state.quality);
  if (idx < 0 || idx >= QUALITY_ORDER.length - 1) return;
  state.quality = QUALITY_ORDER[idx + 1];
  if (state.quality === 'low') post.bloom = false;
  applySize();
  syncQualityBtn();
}

function upgrade() {
  if (state.qualityLock) return;
  const idx = QUALITY_ORDER.indexOf(state.quality);
  if (idx <= 0) return;
  state.quality = QUALITY_ORDER[idx - 1];
  post.bloom = state.bloom;
  applySize();
  syncQualityBtn();
}

async function loadFiles(files) {
  const list = Array.from(files || []);
  if (!list.length) return;
  try {
    const before = adapter.playlist.length;
    const ok = await adapter.loadFiles(list);
    if (!ok) {
      ui.toast(t('没有可播放的音频文件'), 2200);
      return;
    }
    // 记住这批文件：下次打开 index.html 列表还在（存的是 Blob 本体，不是路径）
    const added = adapter.playlist.slice(before);
    saveTracks(added).then((ids) => {
      added.forEach((f, i) => { if (ids[i] !== undefined) f.__dbId = ids[i]; });
    }).catch(() => {});
    ui.toast(list.length > 1 ? t('已加入 {n} 首', { n: list.length }) : t('已载入 · {name}', { name: adapter.label }), 2000);
    syncTransport();
    syncPlayIcon();
    hydrateDurations();
    updateEmptyHint();
    if (state.semitones) adapter.setSemitones(state.semitones);
  } catch (err) {
    ui.toast(t('无法读取该音频文件'), 2400);
  }
}

function togglePlay() {
  if (adapter.mode === 'file') {
    const playing = adapter.togglePlay();
    ui.toast(t(playing ? '播放' : '暂停'), 900);
    syncPlayIcon();
  } else if (adapter.mode === 'wallpaper') {
    ui.toast(t('壁纸模式由系统播放器控制'), 1600);
  } else {
    ui.toast(t('先载入一个音频文件'), 1600);
  }
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

$('btnFile').addEventListener('click', () => $('fileInput').click());
$('fileInput').addEventListener('change', (e) => {
  loadFiles(e.target.files);
  e.target.value = '';
});
$('btnMic').addEventListener('click', async () => {
  try {
    await adapter.useMic();
    ui.toast(t('麦克风已连接'), 1600);
  } catch (err) {
    ui.toast(t('麦克风不可用'), 2400);
  }
});
$('btnTheme').addEventListener('click', () => {
  const idx = themeOrder.indexOf(state.themeKey);
  applyTheme(themeOrder[(idx + 1) % themeOrder.length]);
});
$('btnFollow').addEventListener('click', toggleFollow);

$('btnPlay').addEventListener('click', togglePlay);
$('btnPrev').addEventListener('click', () => { adapter.prev(); syncPlayIcon(); });
$('btnNext').addEventListener('click', () => { adapter.next(); syncPlayIcon(); });
$('btnList').addEventListener('click', () => togglePlaylist());
$('btnClear').addEventListener('click', () => {
  adapter.clearPlaylist();
  clearTracks();
  syncTransport();
  ui.toast(t('播放列表已清空'), 1200);
});
$('btnHelp').addEventListener('click', () => toggleHelp());

const seekBar = $('seekBar');
if (seekBar) {
  seekBar.addEventListener('pointerdown', (e) => {
    seeking = true;
    seekBar.classList.add('dragging');
    seekFromEvent(e);
    e.preventDefault();
  });
  window.addEventListener('pointermove', (e) => {
    if (seeking) seekFromEvent(e);
  }, { passive: true });
  window.addEventListener('pointerup', () => {
    if (!seeking) return;
    seeking = false;
    seekBar.classList.remove('dragging');
  });
}

makeDragControl($('rateCtl'), {
  get: () => (adapter ? adapter.rate : 1),
  apply: (v) => setRateUI(v, { silent: true }),
  perPx: 0.006,
  dbl: 1,
});
makeDragControl($('recCtl'), {
  get: () => state.recordSeconds,
  apply: (v) => applyRecordSeconds(v),
  perPx: 0.45,
  dbl: 20,
});
makeDragControl($('recFpsCtl'), {
  get: () => state.recordFps,
  apply: (v) => setRecordFps(v, { silent: true }),
  perPx: 1.2,     // 96px ≈ 115 帧
  dbl: 60,
});
if ($('recFpsReset')) $('recFpsReset').addEventListener('click', () => setRecordFps(60));

const PLAY_MODES = [['seq', '顺序'], ['one', '单曲'], ['shuffle', '随机']];
function syncModeButton() {
  const btn = $('btnMode');
  if (!btn) return;
  const cur = PLAY_MODES.find((m) => m[0] === (adapter ? adapter.playMode : 'seq'));
  btn.textContent = t(cur ? cur[1] : '顺序');
}
$('btnMode').addEventListener('click', () => {
  const idx = PLAY_MODES.findIndex((m) => m[0] === adapter.playMode);
  const next = PLAY_MODES[(idx + 1) % PLAY_MODES.length];
  adapter.setPlayMode(next[0]);
  syncModeButton();
  persistView();
  ui.toast(t('播放模式 · {mode}', { mode: t(next[1]) }), 1000);
});



/* ---------------- 语言 ---------------- */
function refreshI18nUI() {
  syncLangMenu();
  syncBeatModeBtn();
  syncBeatAlgoBtns();
  syncPeriodCtl();
  syncFadeCtl();
  syncColorSwitchBtn();
  syncBeatGapCtl();
  syncBeatFadeCtl();
  syncJetUI();
  syncColorDetail();
  syncCoolCtl();
  syncFpsCtl();
  syncNowPlaceholder();
  buildHelp();
  renderGuide();
  syncQualityBtn();
  if (wpPanel) wpPanel.rebuild();
  applyClockStyle(state.clockStyle, { silent: true });
  syncDropChips();
  syncModeButton();
  applyRecordSeconds(state.recordSeconds);
  syncRecPanel();
  const hint = $('slotHintTxt');
  if (hint && editingSlot < 0) hint.textContent = t('点色块新建配色 · 小键盘 1–8 直接启用');
  syncTemplates();
  const pitchVal = $('pitchVal');
  if (pitchVal) pitchVal.textContent = fmtSemi(state.semitones);
  const seTitle = $('seTitle');
  if (seTitle) {
    seTitle.textContent = editingSlot >= 0
      ? t('编辑 · 配色 {n}', { n: editingSlot + 1 })
      : t('新建 · 配色 {n}', { n: 1 });
  }
  const resetBtn = $('btnResetAll');
  if (resetBtn && !resetBtn.classList.contains('arming')) {
    resetBtn.textContent = t('恢复默认设置');
  }
  const theme = getTheme(state.themeKey);
  ui.setThemeName(state.themeKey === 'custom' ? '自定义' : theme.name);
  if (ui && ui.tick) ui.tick();
  applyFollow({ silent: true });
  syncNowPlaceholder();
  updateEmptyHint();
  renderPlaylist(adapter.playlist, adapter.index);
}

function applyLang(code, opts = {}) {
  setLang(code);
  refreshI18nUI();
  if (!opts.silent) ui.toast(langLabel(getLang()), 1000);
}

function syncLangMenu() {
  const cur = getLang();
  document.querySelectorAll('#langMenu [data-lang]').forEach((b) => {
    b.classList.toggle('on', b.dataset.lang === cur);
  });
}

// 外面永远写 Language；点开才是各语种自己的写法
$('langBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  syncLangMenu();
  const menu = $('langMenu');
  const next = !menu.classList.contains('open');
  closePanels('langMenu');
  menu.classList.toggle('open', next);
});

document.querySelectorAll('#langMenu [data-lang]').forEach((b) => {
  b.addEventListener('click', () => {
    applyLang(b.dataset.lang);
    $('langMenu').classList.remove('open');
  });
});

syncLangMenu();

// 点外面收起（面板里的点击不算）
document.addEventListener('pointerdown', (e) => {
  if (e.target && e.target.closest && (e.target.closest('#langMenu') || e.target.closest('#langBtn'))) return;
  const menu = $('langMenu');
  if (menu) menu.classList.remove('open');
}, true);

/* ---------------- 画质 / 恢复默认 ---------------- */
const QUALITY_LABELS = { high: '高', medium: '中', low: '低' };

function syncQualityBtn() {
  const btn = $('btnQuality');
  if (btn) btn.textContent = t(QUALITY_LABELS[state.quality] || '高');
}

function setQuality(level, opts = {}) {
  state.quality = QUALITY_LABELS[level] ? level : 'high';
  state.qualityLock = true;
  post.bloom = state.quality === 'low' ? false : state.bloom;
  applySize();
  syncQualityBtn();
  if (!opts.silent) ui.toast(t('画质 · {name}', { name: t(QUALITY_LABELS[state.quality]) }), 900);
  persistView();
}

let resetArmedAt = 0;

function resetAllDefaults() {
  // 内置试听曲也一起回默认，否则「重置所有设置」之后音乐还停在旧曲目上
  for (const key of [STORE_KEY, COLOR_KEY, VIEW_KEY, CLOCK_POS_KEY, NOW_POS_KEY, ORDER_KEY, 'spectrum-ring-demo-audio', 'spectrum-ring-tip-v1']) {
    try { localStorage.removeItem(key); } catch (err) { /* noop */ }
  }
  state.themeKey = 'arctic';
  state.intensity = 1;
  state.bloom = true;
  state.effects = true;
  state.halo = false;
  stage.setHalo(false);
  state.corePulse = true;
  stage.setCorePulse(true);
  state.keysOn = true;
  state.beatAlgo = 'flux';
  spectrum.setBeatMode('flux');
  state.beatSens = 1;
  spectrum.setBeatSense(1);
  syncBeatAlgoBtns();
  state.uiScale = 1;
  applyUiScale();
  setMusicMode('auto', { silent: true });
  demoAudio.setTrack(DEFAULT_TRACK_INDEX);
  demoAudio.setVolume(0.7);
  state.wpDx = 0;
  state.wpDy = 0;
  state.wpCollapsed = ['画面', '配色'];
  applyWpOffset();
  state.intensity = 1;
  state.bloom = true;
  post.bloom = true;
  state.choreo = true;
  stage.setChoreography(true);
  state.layers = true;
  stage.setLayers(true);
  state.waterfall = true;
  stage.setWaterfall(true);
  state.mouseDrag = true;
  state.mouseFollow = true;
  applyFollow({ silent: true });
  state.colorDetail = false;
  syncColorDetail();
  state.autoColor = false;
  state.autoPeriod = 20;
  state.colorFade = 1.2;
  state.colorSwitch = 'fade';
  state.beatOn = false;
  state.beatMode = 'color';
  state.beatGap = 1.5;
  state.beatFade = 1.0;
  state.beatGate = 0;
  state.beatGapMs = 0;
  state.jet = false;
  state.jetDir = 'h';
  syncPeriodCtl();
  syncFadeCtl();
  syncColorSwitchBtn();
  syncBeatGapCtl();
  syncBeatFadeCtl();
  syncBeatModeBtn();
  syncJetUI();
  state.autoHueT = 0;
  state.autoHueAmp = 0;
  state.followSens = 1;
  syncFollowCtl();
  state.fxRate = 'mid';
  state.dropCool = 22;
  syncCoolCtl();
  state.targetFps = 60;
  syncFpsCtl();
  state.mouseDrag = true;
  state.mouseFollow = true;
  state.choreo = true;
  state.layers = true;
  state.waterfall = true;
  state.showClock = true;
  state.showNowPlaying = true;
  state.uiVisible = true;
  state.quality = 'high';
  state.qualityLock = false;
  state.recordSeconds = 20;
  state.recordHD = true;
  state.recordAudio = true;
  state.recordFps = 30;
  syncFpsBtn();
  state.autoRotate = true;
  state.dropTypes = [];
  state.recolorOnRight = false;
  stage.setDropTypes([]);
  state.semitones = 0;
  state.volume = 100;
  state.clockStyle = 0;
  state.toolsCollapsed = false;
  state.wpToolsCollapsed = false;

  applyTheme('arctic', { silent: true });
  post.bloom = true;
  post.grain = 0.01;
  spectrum.setCooldown(22);
  orbit.reset();
  if (!adapter.hosted) orbit.setEnabled(true);
  stage.setLayers(true);
  stage.setWaterfall(true);
  stage.setChoreography(true);
  applyAutoRotate(true, { silent: true });
  syncDropChips();
  setPitchUI(0, { silent: true });
  setVolumeUI(100, { silent: true });
  adapter.setRate(1);
  adapter.setPlayMode('seq');
  syncModeButton();
  applyRecordSeconds(20);
  applyClockStyle(0, { silent: true });
  resetClockPos();
  resetNowPos();
  $('tools').classList.toggle('collapsed', false);
  const rateVal = $('rateVal');
  const rateFill = $('rateFill');
  if (rateVal) rateVal.textContent = fmtRate(1);
  if (rateFill) rateFill.style.width = (((1 - 0.5) / 1.5) * 100).toFixed(1) + '%';
  applyVisibility();
  syncQualityBtn();
  syncRecPanel();
  closePanels();
  ui.toast(t('已恢复默认设置'), 1800);
}

$('btnResetAll').addEventListener('click', () => {
  const btn = $('btnResetAll');
  const now = Date.now();
  if (now - resetArmedAt < 3500) {
    resetArmedAt = 0;
    btn.classList.remove('arming');
    btn.textContent = t('恢复默认设置');
    resetAllDefaults();
    return;
  }
  resetArmedAt = now;
  btn.classList.add('arming');
  btn.textContent = t('再点一次确认');
  setTimeout(() => {
    if (Date.now() - resetArmedAt >= 3400) {
      btn.classList.remove('arming');
      btn.textContent = t('恢复默认设置');
    }
  }, 3500);
});

$('btnQuality').addEventListener('click', () => {
  const order = ['high', 'medium', 'low'];
  const idx = order.indexOf(state.quality);
  setQuality(order[(idx + 1) % order.length]);
});

$('btnClockStyle').addEventListener('click', () => applyClockStyle(state.clockStyle + 1));

const DROP_STYLES = ['随机', '冲击波', '光柱', '压弹', '色散'];
let dropDemoTimer = 0;

/** 把 state.dropTypes 同步到按钮的勾选态 */
function syncDropChips() {
  document.querySelectorAll('#dropChips [data-drop]').forEach((b) => {
    const v = Number(b.dataset.drop);
    const on = v < 0 ? state.dropTypes.length === 0 : state.dropTypes.indexOf(v) >= 0;
    b.classList.toggle('on', on);
  });
}

function dropStyleLabel() {
  if (!state.dropTypes.length) return t('随机');
  return state.dropTypes.map((v) => t(DROP_STYLES[v + 1])).join(' + ');
}

function setDropTypes(next, opts = {}) {
  state.dropTypes = (next || []).filter((v) => v >= 0 && v < 4).sort((a, b) => a - b);
  syncDropChips();
  stage.setDropTypes(state.dropTypes);
  persistView();
  if (!opts.silent) ui.toast(t('高潮样式 · {name}', { name: dropStyleLabel() }), 1200);
}

function applyAutoRotate(value, opts = {}) {
  state.autoRotate = !!value;
  stage.setAutoRotate(state.autoRotate);
  const btn = $('swRotate');
  if (btn) {
    btn.classList.toggle('on', state.autoRotate);
    btn.setAttribute('aria-pressed', state.autoRotate ? 'true' : 'false');
  }
  if (!opts.silent) ui.toast(t(state.autoRotate ? '视角自动旋转已开' : '视角自动旋转已关'), 900);
  persistView();
}

function updateEmptyHint() {
  const el = $('emptyHint');
  if (!el) return;
  const pl = $('playlist');
  const help = $('help');
  const overlayOpen = (pl && pl.classList.contains('open')) || (help && help.classList.contains('open'));
  const show = !!adapter && adapter.mode !== 'wallpaper'
    && adapter.playlist.length === 0 && !overlayOpen;
  el.classList.toggle('show', show);
  // toast 和卡片都在底部中间，卡片一出现就得让位，否则两行字叠在一起
  document.body.classList.toggle('has-empty', show);
}

function syncRecPanel() {
  const hd = $('swHD');
  const au = $('swAudio');
  if (hd) {
    hd.classList.toggle('on', state.recordHD);
    hd.setAttribute('aria-pressed', state.recordHD ? 'true' : 'false');
  }
  if (au) {
    au.classList.toggle('on', state.recordAudio);
    au.setAttribute('aria-pressed', state.recordAudio ? 'true' : 'false');
  }
  updateRecordHint();
}

const FOLLOW_MAX = 8;   // 800%
function syncFollowCtl() {
  const v = Number(state.followSens || 0);
  const val = $('followVal');
  const fill = $('followFill');
  if (val) val.textContent = Math.round(v * 100) + '%';
  if (fill) fill.style.width = Math.max(0, Math.min(100, (v / FOLLOW_MAX) * 100)).toFixed(1) + '%';
}

function setFollowSens(value, opts = {}) {
  state.followSens = Math.max(0, Math.min(FOLLOW_MAX, Math.round(value * 100) / 100));
  syncFollowCtl();
  persistView();
  if (!opts.silent) ui.toast(t('跟随灵敏度') + ' · ' + Math.round(state.followSens * 100) + '%', 900);
}

makeDragControl($('followCtl'), {
  get: () => state.followSens,
  apply: (v) => setFollowSens(v, { silent: true }),
  perPx: 0.05,    // 160px 走完 0 → 800%
  dbl: 1,
});
syncFollowCtl();

/* ---------------- 高潮间隔 / 画面帧率 ---------------- */
function syncCoolCtl() {
  const val = $('coolVal');
  const fill = $('coolFill');
  if (val) val.textContent = Math.round(state.dropCool) + 's';
  if (fill) fill.style.width = (((state.dropCool - COOL_MIN) / (COOL_MAX - COOL_MIN)) * 100).toFixed(1) + '%';
}

function setDropCool(value, opts = {}) {
  state.dropCool = Math.max(COOL_MIN, Math.min(COOL_MAX, Math.round(value)));
  spectrum.setCooldown(state.dropCool);
  syncCoolCtl();
  persistView();
  if (!opts.silent) ui.toast(t('高潮间隔') + ' · ' + state.dropCool + 's', 900);
}

makeDragControl($('coolCtl'), {
  get: () => state.dropCool,
  apply: (v) => setDropCool(v, { silent: true }),
  perPx: 0.2,     // 100px ≈ 20 秒
  dbl: 22,
});

function syncFpsCtl() {
  const val = $('fpsVal');
  const fill = $('fpsFill');
  const v = Math.round(state.targetFps);
  if (val) val.textContent = v + 'fps';
  if (fill) fill.style.width = (((v - FPS_MIN) / (FPS_MAX - FPS_MIN)) * 100).toFixed(1) + '%';
}

function setTargetFps(value, opts = {}) {
  state.targetFps = Math.max(FPS_MIN, Math.min(FPS_MAX, Math.round(value / 5) * 5));
  syncFpsCtl();
  persistView();
  if (!opts.silent) ui.toast(t('画面帧率') + ' · ' + state.targetFps + 'fps', 900);
}

makeDragControl($('fpsCtl'), {
  get: () => state.targetFps,
  apply: (v) => setTargetFps(v, { silent: true }),
  perPx: 2.5,     // 100px ≈ 250 帧
  dbl: 60,
});
syncCoolCtl();
syncFpsCtl();

$('coolReset').addEventListener('click', () => setDropCool(22));
$('fpsReset').addEventListener('click', () => setTargetFps(60));

makeDragControl($('pitchCtl'), {
  get: () => state.semitones,
  apply: (v) => setPitchUI(v, { silent: true }),
  // 一格 0.1 半音；横向 140px 走完 ±12 半音
  perPx: 0.12,
  dbl: 0,
});

makeDragControl($('volCtl'), {
  get: () => state.volume,
  apply: (v) => setVolumeUI(v, { silent: true }),
  perPx: 0.6,
  dbl: 100,
});

// 重置键：双击也能复位，但没人看得出来，所以给一个能点的
$('pitchReset').addEventListener('click', () => setPitchUI(0));
$('volReset').addEventListener('click', () => setVolumeUI(100));
$('rateReset').addEventListener('click', () => setRateUI(1));
$('followReset').addEventListener('click', () => setFollowSens(1));

$('swRotate').addEventListener('click', () => applyAutoRotate(!state.autoRotate));

document.querySelectorAll('#dropChips [data-drop]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const v = Number(btn.dataset.drop);
    if (v < 0) {
      setDropTypes([], { silent: true });
    } else {
      const next = state.dropTypes.slice();
      const i = next.indexOf(v);
      if (i >= 0) next.splice(i, 1);
      else next.push(v);
      setDropTypes(next, { silent: true });
    }
    // 连点几个时只演示最后一次，不然会连着炸
    clearTimeout(dropDemoTimer);
    dropDemoTimer = setTimeout(() => {
      if (!state.effects) return;
      fireClimax(0.9);
      ui.toast(t('高潮样式 · {name}', { name: dropStyleLabel() }), 1200);
    }, 340);
  });
});

$('btnFireDrop').addEventListener('click', () => {
  fireClimax(0.9);
  ui.toast(t('高潮'), 700);
});

$('btnRec').addEventListener('click', () => {
  const panel = $('recPanel');
  const next = !panel.classList.contains('open');
  closePanels('recPanel');
  panel.classList.toggle('open', next);
  syncRecPanel();
});
$('swHD').addEventListener('click', () => {
  state.recordHD = !state.recordHD;
  syncRecPanel();
  persistView();
});
$('swAudio').addEventListener('click', () => {
  state.recordAudio = !state.recordAudio;
  syncRecPanel();
  persistView();
});
// 帧率改用拖动条：30–300 连续可调（原来的 30/60 二选一太窄）

const emptyHintEl = $('emptyHint');
if (emptyHintEl) {
  emptyHintEl.addEventListener('click', () => {
    const input = $('fileInput');
    if (input) input.click();
  });
  emptyHintEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const input = $('fileInput');
      if (input) input.click();
    }
  });
}

$('btnTools').addEventListener('click', () => {
  state.toolsCollapsed = !state.toolsCollapsed;
  $('tools').classList.toggle('collapsed', state.toolsCollapsed);
  persistView();
});

// 点击快捷键表以外的地方关闭它
document.addEventListener('pointerdown', (e) => {
  const help = $('help');
  if (!help || !help.classList.contains('open')) return;
  if (help.contains(e.target)) return;
  if (e.target.closest && e.target.closest('#btnHelp')) return;
  toggleHelp(false);
}, true);

/**
 * 调色面板的关闭：
 *  - 右上角那个 × 以前只是画在那里，从来没绑过点击（所以「关不掉」）；
 *  - 壁纸里没有 Esc、工具条又是隐藏的，所以点面板外面也要能收，且这一下不能顺手放高潮。
 */
let paletteClosedAt = -1e9;

function closePalette() {
  const panel = $('palette');
  if (!panel || !panel.classList.contains('open')) return;
  panel.classList.remove('open');
  paletteClosedAt = performance.now();
}

/* × 的点击用「捕获阶段的 pointerdown」处理：
 *  - click 在某些内核对被缩放的按钮可能不派发，pointerdown 更早也更稳；
 *  - 顺带把事件吃掉，别让它落到下面的画布上。 */
function bindPaletteClose() {
  const btn = $('paletteClose');
  if (!btn) return;
  const hit = (e) => {
    e.preventDefault();
    e.stopPropagation();
    closePalette();
  };
  btn.addEventListener('pointerdown', hit, true);
  btn.addEventListener('click', hit);
}
bindPaletteClose();

// 点面板外面也收（网页版同样适用）：工具条上那颗「调色」按钮除外，
// 否则 pointerdown 先关、click 又打开，看起来就像「关不掉」。
window.addEventListener('pointerdown', (e) => {
  const panel = $('palette');
  if (!panel || !panel.classList.contains('open')) return;
  const t = e.target;
  if (!t || !t.closest) return;
  if (t.closest('#palette, #wpPanel, #wpGear, #btnColor, #tools')) return;
  closePalette();
}, true);

$('btnColor').addEventListener('click', () => {
  const panel = $('palette');
  const next = !panel.classList.contains('open');
  closePanels('palette');
  panel.classList.toggle('open', next);
});

$('btnView').addEventListener('click', () => {
  const view = $('viewPanel');
  const next = !view.classList.contains('open');
  closePanels('viewPanel');
  view.classList.toggle('open', next);
  syncSwitches();
});

document.querySelectorAll('#viewPanel [data-view], #dropPanel [data-view]').forEach((btn) => {
  btn.addEventListener('click', () => toggleView(btn.dataset.view));
});

for (const key of ['low', 'low2', 'mid', 'high2', 'high']) {
  const el = $('color' + key.charAt(0).toUpperCase() + key.slice(1));
  if (!el) continue;
  el.addEventListener('input', () => applyCustom(readColorInputs(), { silent: true, live: true }));
  el.addEventListener('change', () => applyCustom(readColorInputs(), { silent: true }));
}

$('btnFlip').addEventListener('click', () => {
  if (!state.effects) { ui.toast(t('高潮特效已关闭'), 1600); return; }
  if (stage.triggerFlip()) {
    closePanels();
    ui.toast(t('翻转归正'), 1000);
  }
});

$('posReset').addEventListener('click', () => {
  resetClockPos();
  resetNowPos();
  ui.toast(t('位置已复位'), 1000);
});

/**
 * 功能说明：内容来自 src/guide.js，中文原文即词条键，切语言时整篇重建。
 * 一条里带 `|` 时前半段加粗（标题式的引子）。
 */
function renderGuide() {
  const body = $('guideBody');
  if (!body) return;
  body.innerHTML = '';
  const title = document.querySelector('#guidePage .gp-head h3');
  if (title) title.textContent = t(GUIDE_TITLE);
  for (const sec of GUIDE) {
    const h = document.createElement('h4');
    h.textContent = t(sec.h);
    body.appendChild(h);
    if (sec.li) {
      const ul = document.createElement('ul');
      for (const line of sec.li) {
        const li = document.createElement('li');
        const text = t(line);
        const cut = text.indexOf('|');
        if (cut > 0) {
          const b = document.createElement('b');
          b.textContent = text.slice(0, cut);
          const rest = text.slice(cut + 1);
          // 拉丁/西里尔字母前面补一个空格；中日韩和全角标点直接贴上去
          const gap = /^[\u3000-\u303f\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(rest) ? '' : ' ';
          li.append(b, document.createTextNode(gap + rest));
        } else {
          li.textContent = text;
        }
        ul.appendChild(li);
      }
      body.appendChild(ul);
    }
    if (sec.keys) {
      const kv = document.createElement('div');
      kv.className = 'gp-kv';
      for (const [k, d] of sec.keys) {
        const a = document.createElement('span');
        a.textContent = t(k);
        const b2 = document.createElement('span');
        b2.textContent = t(d);
        kv.append(a, b2);
      }
      body.appendChild(kv);
    }
  }
}

function toggleGuide(force) {
  const el = $('guidePage');
  if (!el) return;
  const next = force === undefined ? !el.classList.contains('open') : !!force;
  el.classList.toggle('open', next);
  if (next) closePanels();
}
$('btnGuide').addEventListener('click', () => toggleGuide(true));
$('guideClose').addEventListener('click', () => toggleGuide(false));
$('guidePage').addEventListener('click', (e) => {
  if (e.target && e.target.id === 'guidePage') toggleGuide(false);
});

$('btnPaletteReset').addEventListener('click', () => {
  applyTheme('arctic');
  ui.toast(t('已恢复预设配色'), 1400);
});

const SLOT_KEY = (i) => 'spectrum-ring-slot-' + i;
const SLOT_META_KEY = (i) => 'spectrum-ring-slotmeta-' + i;
const SLOT_COUNT = 8;

let editingSlot = -1;
let beforeEdit = null;

/** 每个自定义配色槽的用途：是否参与自动变色循环 / 是否参与 B 翻转换色 */
function readSlotMeta(i) {
  try {
    const raw = localStorage.getItem(SLOT_META_KEY(i));
    if (raw) {
      const v = JSON.parse(raw);
      const cycle = v.cycle !== false;
      // 「参与 B 翻转」必须建立在「加入变色循环」之上，旧数据里 cycle=false / flip=true 的
      // 组合按没勾处理，否则 B 又会翻出没加入循环的配色
      return { cycle, flip: v.flip !== false && cycle };
    }
  } catch (err) { /* noop */ }
  return { cycle: true, flip: true };
}

function writeSlotMeta(i, meta) {
  try {
    localStorage.setItem(SLOT_META_KEY(i), JSON.stringify({
      cycle: !!meta.cycle,
      flip: !!meta.flip,
    }));
  } catch (err) { /* noop */ }
}

function readSlots() {
  const out = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    let v = null;
    try {
      const raw = localStorage.getItem(SLOT_KEY(i));
      if (raw) v = JSON.parse(raw);
    } catch (err) { /* noop */ }
    out.push(v && v.low && v.mid && v.high ? normalizeColors(v) : null);
  }
  return out;
}

function readColorInputs() {
  const out = {};
  for (const key of COLOR_KEYS) {
    const el = $('color' + key.charAt(0).toUpperCase() + key.slice(1));
    out[key] = el ? el.value : '#2fd0ff';
  }
  // 简洁版只认低/中/高：中间两色现算，不受隐藏输入框里的旧值影响
  if (!state.colorDetail) {
    out.low2 = mixHex(out.low, out.mid, 0.5);
    out.high2 = mixHex(out.mid, out.high, 0.5);
  }
  return normalizeColors(out);
}

/** 精细调色开关：关 = 只有低/中/高（中间两色自动插值），开 = 五个色标 */
function syncColorDetail() {
  const on = !!state.colorDetail;
  const sw = $('swColorDetail');
  if (sw) {
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const a = $('rowColorLow2');
  const b = $('rowColorHigh2');
  if (a) a.style.display = on ? '' : 'none';
  if (b) b.style.display = on ? '' : 'none';
}

function setColorDetail(on, opts = {}) {
  state.colorDetail = !!on;
  syncColorDetail();
  // 切到精细版时，把当前插值出来的中间色填进输入框，当作起点
  syncColorInputs();
  persistView();
  if (!opts.silent) ui.toast(t('精细调色') + ' · ' + t(state.colorDetail ? '开' : '关'), 1000);
}

function renderSlots() {
  const slots = readSlots();
  document.querySelectorAll('#palette [data-slot]').forEach((chip) => {
    const i = Number(chip.dataset.slot);
    const slot = slots[i];
    chip.classList.toggle('filled', !!slot);
    chip.classList.toggle('active', state.activeSlot === i && editingSlot !== i);
    chip.classList.toggle('editing', editingSlot === i);
    const fill = chip.querySelector('i');
    if (fill) {
      fill.style.background = slot
        ? 'linear-gradient(100deg,' + slot.low + ' 0%,' + slot.low2 + ' 25%,' + slot.mid + ' 50%,' + slot.high2 + ' 75%,' + slot.high + ' 100%)'
        : 'transparent';
    }
    const cy = chip.querySelector('.cy');
    if (cy) {
      const on = readSlotMeta(i).cycle;
      cy.classList.toggle('on', on);
      cy.title = t('加入变色循环') + ' · ' + t(on ? '开' : '关');
    }
  });
}

/** 打开某个色块的编辑界面：三色选择器出现，画面实时预览 */
function openSlotEditor(i) {
  const slots = readSlots();
  beforeEdit = { theme: state.themeKey, colors: { ...state.customColors } };
  editingSlot = i;
  const seed = slots[i] || state.customColors;
  // 这一套存过独立的中间色就用精细版打开，别把它悄悄抹平
  const raw = (() => {
    try { return JSON.parse(localStorage.getItem(SLOT_KEY(i)) || 'null'); } catch (err) { return null; }
  })();
  state.colorDetail = !!(raw && (raw.low2 || raw.high2));
  syncColorDetail();
  const seed5 = normalizeColors(seed);
  for (const key of COLOR_KEYS) {
    const el = $('color' + key.charAt(0).toUpperCase() + key.slice(1));
    if (el) el.value = seed5[key];
  }
  const title = $('seTitle');
  if (title) title.textContent = t(slots[i] ? '编辑 · 配色 {n}' : '新建 · 配色 {n}', { n: i + 1 });
  const meta = readSlotMeta(i);
  const swCycle = $('slotCycle');
  const swFlip = $('slotFlip');
  if (swCycle) {
    swCycle.classList.toggle('on', meta.cycle);
    swCycle.setAttribute('aria-pressed', meta.cycle ? 'true' : 'false');
  }
  if (swFlip) {
    swFlip.classList.toggle('on', meta.flip);
    swFlip.setAttribute('aria-pressed', meta.flip ? 'true' : 'false');
  }
  $('slotEdit').classList.add('open');
  const hint = $('slotHintTxt');
  if (hint) hint.textContent = t('配色 {n} 编辑中 · 保存后写入该槽位并立即启用', { n: i + 1 });
  renderSlots();
  applyCustom(seed, { silent: true, live: true, keepSlot: -1 });
}

function closeSlotEditor(restore) {
  editingSlot = -1;
  $('slotEdit').classList.remove('open');
  const hint = $('slotHintTxt');
  if (hint) hint.textContent = t('点色块新建配色 · 小键盘 1–8 直接启用');
  if (restore && beforeEdit) {
    if (beforeEdit.theme === 'custom') {
      applyCustom(beforeEdit.colors, { silent: true, keepSlot: -1 });
    } else {
      const theme = getTheme(beforeEdit.theme);
      state.activeSlot = -1;
      applyTheme(theme.key, { silent: true });
    }
  }
  beforeEdit = null;
  renderSlots();
}

document.querySelectorAll('#palette [data-slot] .cy').forEach((cy) => {
  const chip = cy.closest('[data-slot]');
  const i = Number(chip.dataset.slot);
  cy.addEventListener('pointerdown', (e) => e.stopPropagation());
  cy.addEventListener('click', (e) => {
    e.stopPropagation();
    const on = !readSlotMeta(i).cycle;
    // 加入循环时顺手把「参与 B 翻转」也打开；移出循环就两个一起关
    writeSlotMeta(i, { cycle: on, flip: on });
    renderSlots();
    if (editingSlot === i) {
      const swCycle = $('slotCycle');
      const swFlip = $('slotFlip');
      if (swCycle) swCycle.classList.toggle('on', on);
      if (swFlip) swFlip.classList.toggle('on', on);
    }
    ui.toast(t('我的配色 {n}', { n: i + 1 }) + ' · ' + t('加入变色循环') + ' · ' + t(on ? '开' : '关'), 1200);
  });
});

document.querySelectorAll('#palette [data-slot]').forEach((chip) => {
  const i = Number(chip.dataset.slot);
  chip.addEventListener('click', (e) => {
    const isPen = e.target && e.target.classList && e.target.classList.contains('pen');
    const slot = readSlots()[i];
    if (editingSlot >= 0) closeSlotEditor(true);
    if (!slot || isPen) {
      openSlotEditor(i);
      return;
    }
    state.activeSlot = i;
    applyCustom(slot, { silent: true, keepSlot: i });
    renderSlots();
    ui.toast(t('已启用 · 配色 {n}', { n: i + 1 }), 1200);
  });
});

/** 用键位直接启用某个自定义配色；空槽位就打开编辑 */
function applySlotKey(i) {
  const slot = readSlots()[i];
  if (editingSlot >= 0) closeSlotEditor(true);
  if (!slot) {
    openSlotEditor(i);
    return;
  }
  state.activeSlot = i;
  applyCustom(slot, { silent: true, keepSlot: i });
  renderSlots();
  ui.toast(t('已启用 · 配色 {n}', { n: i + 1 }), 1200);
}

$('seCancel').addEventListener('click', () => closeSlotEditor(true));

$('swColorDetail').addEventListener('click', () => setColorDetail(!state.colorDetail));

function setSlotSwitch(id, on) {
  const b = $(id);
  if (!b) return;
  b.classList.toggle('on', !!on);
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
}

$('slotCycle').addEventListener('click', () => {
  const on = !$('slotCycle').classList.contains('on');
  setSlotSwitch('slotCycle', on);
  // 总开关关掉时，子开关一起关：不加入循环的配色本就不该被 B 翻出来
  if (!on) setSlotSwitch('slotFlip', false);
});

$('slotFlip').addEventListener('click', () => {
  const on = !$('slotFlip').classList.contains('on');
  setSlotSwitch('slotFlip', on);
  // 想参与 B 就得先在循环里
  if (on && !$('slotCycle').classList.contains('on')) setSlotSwitch('slotCycle', true);
});

$('seSave').addEventListener('click', () => {
  if (editingSlot < 0) return;
  const i = editingSlot;
  const colors = readColorInputs();
  const stored = state.colorDetail
    ? colors
    : { low: colors.low, mid: colors.mid, high: colors.high };
  try { localStorage.setItem(SLOT_KEY(i), JSON.stringify(stored)); } catch (err) { /* noop */ }
  writeSlotMeta(i, {
    cycle: $('slotCycle').classList.contains('on'),
    flip: $('slotFlip').classList.contains('on'),
  });
  editingSlot = -1;
  beforeEdit = null;
  $('slotEdit').classList.remove('open');
  const hint = $('slotHintTxt');
  if (hint) hint.textContent = t('点色块新建配色 · 小键盘 1–8 直接启用');
  state.activeSlot = i;
  applyCustom(colors, { silent: true, keepSlot: i });
  renderSlots();
  ui.toast(t('已保存 · 配色 {n}（已启用）', { n: i + 1 }), 1600);
});

/* ---------------- 节拍 / 渐变 / 周期 三个滑杆 ----------------
 * 以前「变色周期」是个点一下换一档的按钮，用户要的任意值给不了；
 * 「节拍间隔」和「渐变时长」干脆没有。现在三个都做成跟跟随灵敏度一样的拖动条。
 */
const PERIOD_MIN = 5;
const PERIOD_MAX = 120;
const FADE_MAX = 10;
const BEAT_FADE_MAX = 6;
const GAP_MAX = 8;

const BEAT_ALGOS = ['flux', 'energy'];
const BEAT_ALGO_LABELS = { flux: '通量', energy: '能量' };
const BEAT_SENS_LABELS = ['低', '中', '高'];
const BEAT_MODES = ['color', 'climax', 'both'];
const BEAT_MODE_LABELS = { color: '变色', climax: '高潮', both: '高潮+变色' };

function syncBeatAlgoBtns() {
  const a = $('btnBeatAlgo');
  if (a) a.textContent = t(BEAT_ALGO_LABELS[state.beatAlgo] || '通量');
  const b = $('btnBeatSens');
  if (b) b.textContent = t(BEAT_SENS_LABELS[state.beatSens] || '中');
  if (typeof syncWpTools === 'function') syncWpTools();
}

function setBeatAlgo(mode, opts = {}) {
  state.beatAlgo = BEAT_ALGOS.indexOf(mode) >= 0 ? mode : 'flux';
  spectrum.setBeatMode(state.beatAlgo);
  syncBeatAlgoBtns();
  persistView();
  if (!opts.silent) ui.toast(t('节拍判定') + ' · ' + t(BEAT_ALGO_LABELS[state.beatAlgo]), 1100);
}

function setBeatSense(level, opts = {}) {
  state.beatSens = Math.max(0, Math.min(2, Math.round(Number(level) || 0)));
  spectrum.setBeatSense(state.beatSens);
  syncBeatAlgoBtns();
  persistView();
  if (!opts.silent) ui.toast(t('节拍灵敏度') + ' · ' + t(BEAT_SENS_LABELS[state.beatSens]), 1100);
}

function syncBeatModeBtn() {
  const b = $('btnBeatMode');
  if (b) b.textContent = t(BEAT_MODE_LABELS[state.beatMode] || '变色');
}

function syncPeriodCtl() {
  const val = $('periodVal');
  const fill = $('periodFill');
  if (val) val.textContent = state.autoPeriod + 's';
  if (fill) fill.style.width = (((state.autoPeriod - PERIOD_MIN) / (PERIOD_MAX - PERIOD_MIN)) * 100).toFixed(1) + '%';
}

function syncFadeCtl() {
  const val = $('fadeVal');
  const fill = $('fadeFill');
  if (val) val.textContent = state.colorFade <= 0 ? t('秒切') : state.colorFade.toFixed(1) + 's';
  if (fill) fill.style.width = ((state.colorFade / FADE_MAX) * 100).toFixed(1) + '%';
}

function syncBeatFadeCtl() {
  const val = $('beatFadeVal');
  const fill = $('beatFadeFill');
  if (val) val.textContent = state.beatFade <= 0 ? t('秒切') : state.beatFade.toFixed(1) + 's';
  if (fill) fill.style.width = ((state.beatFade / BEAT_FADE_MAX) * 100).toFixed(1) + '%';
}

function syncBeatGapCtl() {
  const val = $('beatGapVal');
  const fill = $('beatGapFill');
  if (val) val.textContent = state.beatGap <= 0 ? t('不限制') : state.beatGap.toFixed(1) + 's';
  if (fill) fill.style.width = ((state.beatGap / GAP_MAX) * 100).toFixed(1) + '%';
}

function setAutoPeriod(v, opts = {}) {
  state.autoPeriod = Math.max(PERIOD_MIN, Math.min(PERIOD_MAX, Math.round(v)));
  syncPeriodCtl();
  persistView();
  if (!opts.silent) ui.toast(t('变色周期') + ' · ' + state.autoPeriod + 's', 900);
}

function setColorFade(v, opts = {}) {
  const n = Math.max(0, Math.min(FADE_MAX, Math.round(v * 10) / 10));
  state.colorFade = n;
  syncFadeCtl();
  syncColorSwitchBtn();
  persistView();
  if (!opts.silent) ui.toast(t('渐变时长') + ' · ' + (n <= 0 ? t('秒切') : n.toFixed(1) + 's'), 900);
}

function setBeatFade(v, opts = {}) {
  const n = Math.max(0, Math.min(BEAT_FADE_MAX, Math.round(v * 10) / 10));
  state.beatFade = n;
  syncBeatFadeCtl();
  persistView();
  if (!opts.silent) ui.toast(t('节拍渐变') + ' · ' + (n <= 0 ? t('秒切') : n.toFixed(1) + 's'), 900);
}

function setBeatGap(v, opts = {}) {
  const n = Math.max(0, Math.min(GAP_MAX, Math.round(v * 10) / 10));
  state.beatGap = n;
  syncBeatGapCtl();
  persistView();
  if (!opts.silent) ui.toast(t('节拍间隔') + ' · ' + (n <= 0 ? t('不限制') : n.toFixed(1) + 's'), 900);
}

makeDragControl($('periodCtl'), {
  get: () => state.autoPeriod,
  apply: (v) => setAutoPeriod(v, { silent: true }),
  perPx: 0.35,   // 96px ≈ 34 秒，够细也够快
  dbl: 20,
});
makeDragControl($('fadeCtl'), {
  get: () => state.colorFade,
  apply: (v) => setColorFade(v, { silent: true }),
  perPx: 0.06,   // 96px ≈ 5.8 秒
  dbl: 1.2,
});
makeDragControl($('beatGapCtl'), {
  get: () => state.beatGap,
  apply: (v) => setBeatGap(v, { silent: true }),
  perPx: 0.05,   // 96px ≈ 4.8 秒
  dbl: 1.5,
});
makeDragControl($('beatFadeCtl'), {
  get: () => state.beatFade,
  apply: (v) => setBeatFade(v, { silent: true }),
  perPx: 0.045,   // 96px ≈ 4.3 秒
  dbl: 1.0,
});
$('periodReset').addEventListener('click', () => setAutoPeriod(20));
$('fadeReset').addEventListener('click', () => setColorFade(1.2));
if ($('btnColorSwitch')) {
  $('btnColorSwitch').addEventListener('click', () => {
    setColorSwitch(state.colorSwitch === 'instant' ? 'fade' : 'instant');
  });
}
$('beatGapReset').addEventListener('click', () => setBeatGap(1.5));
$('beatFadeReset').addEventListener('click', () => setBeatFade(1.0));

$('btnBeatMode').addEventListener('click', () => cycleBeatMode());
$('btnBeatAlgo').addEventListener('click', () => {
  const i = BEAT_ALGOS.indexOf(state.beatAlgo);
  setBeatAlgo(BEAT_ALGOS[(i + 1) % BEAT_ALGOS.length]);
});
$('btnBeatSens').addEventListener('click', () => setBeatSense((state.beatSens + 1) % 3));

/* ---------------- 面板缩放 ---------------- */
const UI_SCALE_MIN = 0.8;
const UI_SCALE_MAX = 2.2;
function applyUiScale() {
  const k = state.uiScale.toFixed(2);
  document.documentElement.style.setProperty('--wp-scale', k);
  document.documentElement.style.setProperty('--ui-scale', k);
  // 时钟 / 曲名是绝对定位的：缩放变了要把存的坐标按新尺寸重新夹一次，
  // 否则放大后它们会有一半挂在屏幕外
  if (clockPos) applyClockPos(clockPos.x, clockPos.y);
  if (nowPos) applyNowPos(nowPos.x, nowPos.y);
}

function applyWpOffset() {
  document.documentElement.style.setProperty('--wp-dx', Math.round(state.wpDx) + 'px');
  document.documentElement.style.setProperty('--wp-dy', Math.round(state.wpDy) + 'px');
}

function setWpOffset(dx, dy, persist) {
  state.wpDx = Math.round(dx);
  state.wpDy = Math.round(dy);
  applyWpOffset();
  if (persist) persistView();
}

function resetWpOffset() {
  setWpOffset(0, 0, true);
}
function setIntensity(v, opts = {}) {
  state.intensity = Math.max(0.4, Math.min(2.2, Math.round(v * 10) / 10));
  persistView();
  if (!opts.silent) ui.toast(t('强度') + ' · ' + state.intensity.toFixed(1), 900);
}

function setBloom(on, opts = {}) {
  state.bloom = !!on;
  post.bloom = state.bloom;
  persistView();
  if (!opts.silent) ui.toast(t('泛光') + ' · ' + t(on ? '开' : '关'), 1000);
}

function setChoreo(on, opts = {}) {
  state.choreo = !!on;
  stage.setChoreography(state.choreo);
  persistView();
  if (!opts.silent) ui.toast(t('自动运镜') + ' · ' + t(on ? '开' : '关'), 1000);
}

function setLayers(on, opts = {}) {
  state.layers = !!on;
  stage.setLayers(state.layers);
  persistView();
  if (!opts.silent) ui.toast(t('分层光环') + ' · ' + t(on ? '开' : '关'), 1000);
}

function setWaterfall(on, opts = {}) {
  state.waterfall = !!on;
  stage.setWaterfall(state.waterfall);
  persistView();
  if (!opts.silent) ui.toast(t('瀑布残影') + ' · ' + t(on ? '开' : '关'), 1000);
}

function setMouseDrag(on, opts = {}) {
  state.mouseDrag = !!on;
  orbit.setEnabled(state.mouseDrag);
  persistView();
  if (!opts.silent) ui.toast(t('鼠标拖拽') + ' · ' + t(on ? '开' : '关'), 1000);
}

function setMouseFollow(on, opts = {}) {
  state.mouseFollow = !!on;
  applyFollow({ silent: true });
  persistView();
  if (!opts.silent) ui.toast(t('鼠标跟随') + ' · ' + t(on ? '开' : '关'), 1000);
}

function setUiScale(v, opts = {}) {
  state.uiScale = Math.max(UI_SCALE_MIN, Math.min(UI_SCALE_MAX, Math.round(v * 20) / 20));
  applyUiScale();
  persistView();
  if (!opts.silent) ui.toast(t('界面大小') + ' · ' + Math.round(state.uiScale * 100) + '%', 900);
}

/* 喷流光柱：开关挪到高潮面板，方向可切 */
const JET_DIRS = ['h', 'v', 'mix'];
const JET_DIR_LABELS = { h: '横', v: '竖', mix: '随机' };

function syncJetUI() {
  const sw = $('swJet');
  if (sw) {
    sw.classList.toggle('on', state.jet);
    sw.setAttribute('aria-pressed', state.jet ? 'true' : 'false');
  }
  const b = $('btnJetDir');
  if (b) b.textContent = t(JET_DIR_LABELS[state.jetDir] || '横');
}

function setJet(on, opts = {}) {
  state.jet = !!on;
  syncJetUI();
  persistView();
  if (state.jet && !opts.silent) stage.fireJet(0.9, state.jetDir);
  if (!opts.silent) ui.toast(t('喷流光柱') + ' · ' + t(state.jet ? '开' : '关'), 1200);
}

function setJetDir(dir, opts = {}) {
  state.jetDir = JET_DIRS.indexOf(dir) >= 0 ? dir : 'h';
  syncJetUI();
  persistView();
  if (state.jet) stage.fireJet(0.85, state.jetDir);
  if (!opts.silent) ui.toast(t('喷流方向') + ' · ' + t(JET_DIR_LABELS[state.jetDir]), 1000);
}

$('swJet').addEventListener('click', () => setJet(!state.jet));
$('btnJetDir').addEventListener('click', () => {
  const i = JET_DIRS.indexOf(state.jetDir);
  setJetDir(JET_DIRS[(i + 1) % JET_DIRS.length]);
});

function fireClimax(power = 0.9, opts = {}) {
  if (!state.effects) {
    ui.toast(t('高潮特效已关闭'), 1600);
    return;
  }
  const p = Math.max(0.4, Math.min(1, power));
  spectrum.drop = p;
  spectrum.dropPower = p;
  // pure：只放勾选的那种，不叠公共层、不附带翻转（节拍触发走这条）
  stage.triggerDrop(p, !!opts.pure);
  if (state.jet) stage.fireJet(p, state.jetDir);
}

$('btnReset').addEventListener('click', () => {
  const panel = $('resetPanel');
  const next = !panel.classList.contains('open');
  closePanels('resetPanel');
  panel.classList.toggle('open', next);
});

$('btnClimax').addEventListener('click', () => {
  const panel = $('dropPanel');
  const next = !panel.classList.contains('open');
  closePanels('dropPanel');
  panel.classList.toggle('open', next);
});

/* ---------------- 录制（WebCodecs 逐帧编码） ---------------- */
let rec = null;          // FrameRecorder
let legacyRec = null;    // MediaRecorder 兜底（老内核）
let legacyTrack = null;  // 兼容模式下手动推帧用的轨道
let legacyNextAt = 0;    // 推帧节流：限制在 30fps，不跟着显示器刷新率跑
let legacyMirror = null; // 兼容模式的 2D 中转画布
let legacyCtx = null;
let recTimer = 0;
let recTick = 0;
let recWatchdog = 0;
let recordDPR = 0;
let recordStartAt = 0;
let recHasAudio = false;
/**
 * 录制降级阶梯：0 高清 → 1 原生分辨率(低延迟) → 2 兼容模式(MediaRecorder)。
 * 一格一格往下退，退到底才报错。以前用两个布尔量(forceLegacy/recLite)互相打架，
 * 结果「兼容模式失败后反向重试」的条件永远为假，等于根本没有兜底。
 */
let recStep = 0;
let recDiag = 'idle';

const isRecording = () => !!(rec || legacyRec);

function resetRecordBtn() {
  const btn = $('btnRecord');
  if (btn) {
    btn.textContent = t('开始录制');
    btn.classList.remove('recording');
  }
  updateRecordHint();
}

let lastRec = null;

function triggerDownload(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** 把录制结果留在内存里，并显示保存条：自动下载被拦时还能手动取回 */
function storeRecording(blob, meta) {
  if (lastRec && lastRec.url) {
    try { URL.revokeObjectURL(lastRec.url); } catch (err) { /* noop */ }
  }
  const name = 'spectrum-ring-' + Date.now() + '.webm';
  lastRec = { blob, url: URL.createObjectURL(blob), name, meta };
  const metaEl = $('rrMeta');
  if (metaEl) metaEl.textContent = meta;
  const note = $('rrNote');
  if (note) {
    note.textContent = (window.self !== window.top)
      ? t('当前在预览窗内，下载常被拦截 —— 用「打开」在新标签页另存，或直接在浏览器里打开 index.html 再录')
      : t('没弹出下载？点「保存文件」。默认落在浏览器下载目录（下载 / Downloads）');
  }
  const box = $('recResult');
  if (box) box.classList.add('show');
  // 录完时 UI 可能因为长时间没动鼠标已经淡出，把闲置计时重置一下，
  // 让「保存文件」在这几秒里是能点的
  if (ui && ui.poke) ui.poke();
  return lastRec;
}

function saveLastRec() {
  if (!lastRec) {
    ui.toast(t('还没录'), 1200);
    return;
  }
  triggerDownload(lastRec.url, lastRec.name);
  ui.toast(t('已请求下载 · {name}', { name: lastRec.name }), 2600);
}

$('btnSaveRec').addEventListener('click', saveLastRec);

$('btnOpenRec').addEventListener('click', () => {
  if (!lastRec) return;
  const win = window.open(lastRec.url, '_blank');
  if (!win) ui.toast(t('浏览器拦截了新窗口，请改用「保存文件」'), 3000);
});

function pickMime() {
  const list = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  for (const m of list) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (err) { /* noop */ }
  }
  return 'video/webm';
}

/** 壁纸设置面板里的录制状态：一行字说清「在录 / 录好了 / 还没录」 */
function recPanelNote() {
  if (isRecording()) {
    const elapsed = Math.min(state.recordSeconds, (performance.now() - recordStartAt) / 1000);
    return t('录制中 {t}s / {total}s · {n} 帧', {
      t: elapsed.toFixed(1),
      total: state.recordSeconds,
      n: rec ? rec.frames : 0,
    });
  }
  if (lastRec) {
    const line = t('已录好 · {meta}', { meta: lastRec.meta });
    return adapter.hosted ? line + ' · ' + t('壁纸里录不到声音（只录画面）') : line;
  }
  return adapter.hosted
    ? t('点「开始录制」录一段（壁纸里没有声音）')
    : t('点「开始录制」录一段');
}

function updateRecordHint() {
  const hint = $('recHint');
  if (!hint) return;
  if (!isRecording()) {
    hint.textContent = 'WebCodecs · '
      + t(state.recordAudio ? '含声音' : '无声音')
      + ' · ' + t('存到下载目录');
    return;
  }
  const elapsed = Math.min(state.recordSeconds, (performance.now() - recordStartAt) / 1000);
  const frames = rec ? rec.frames : 0;
  hint.textContent = t('录制中 {t}s / {total}s · {n} 帧', {
    t: elapsed.toFixed(1),
    total: state.recordSeconds,
    n: frames,
  });
}

async function stopRecord() {
  if (rec) {
    const r = rec;
    rec = null;
    clearTimeout(recTimer);
    clearInterval(recTick);
    clearTimeout(recWatchdog);
    adapter.stopAudioTap();
    // 先把画面恢复原分辨率、按钮给出反馈，再做耗时的 flush，
    // 否则高清录制收尾那几秒画面会一直在 2 倍分辨率上卡着
    post.grain = 0.01;
    if (recordDPR) { recordDPR = 0; applySize(); }
    const btnBusy = $('btnRecord');
    if (btnBusy) {
      btnBusy.textContent = t('正在保存…');
      btnBusy.classList.remove('recording');
    }
    const out = await r.finish();
    resetRecordBtn();
    // 只有文件头、没有画面 = 编码器没吐数据，存下来也是打不开的几 KB 文件
    if (!out.blob || !out.videoChunks || out.videoBytes < 8000) {
      recDiag = 'empty:' + out.videoChunks + ':' + out.videoBytes;
      if (recStep < 2) {
        ui.toast(t('编码器没有输出画面，正在降低分辨率重试'), 3000);
        startRecord(recStep + 1);
        return;
      }
      ui.toast(t('这台机器编码不出画面，录制已停止'), 3600);
      return;
    }
    const mb = (out.blob.size / 1048576).toFixed(1);
    const secs = out.seconds.toFixed(1);
    const fps = (out.frames / Math.max(0.1, out.seconds)).toFixed(0);
    const saved = storeRecording(
      out.blob,
      mb + 'MB · ' + out.width + '×' + out.height + ' · ' + secs + 's · ' + fps + 'fps'
    );
    // 先试着自动下载；被浏览器/内嵌预览拦掉时，面板里的「保存文件」是兜底
    triggerDownload(saved.url, saved.name);
    ui.toast(t('录制完成 · {mb}MB —— 没看到下载就点「保存文件」', { mb }), 4200);
    return;
  }
  if (legacyRec) legacyRec.stop();
}

/** 丢掉这次录制，降一档重来 */
function retryRecord(reasonKey) {
  const r = rec;
  if (!r) return;
  const from = recStep;
  rec = null;
  clearTimeout(recTimer);
  clearInterval(recTick);
  adapter.stopAudioTap();
  try { r.finish().catch(() => {}); } catch (err) { /* noop */ }
  if (recordDPR) { recordDPR = 0; applySize(); }
  resetRecordBtn();

  if (from >= 2) {
    ui.toast(t('这台机器编码不出画面，录制已停止'), 3600);
    return;
  }
  ui.toast(t(reasonKey), 3000);
  startRecord(from + 1);
}

async function startRecord(step = 0) {
  if (isRecording()) { recDiag = 'already'; return; }
  const canvas = $('stage');
  if (!canvas) { recDiag = 'no-canvas'; return; }
  recStep = step;
  const hd = step === 0;
  const lite = step >= 1;

  // 壁纸里不做 2 倍超采样：桌面常见 2K/4K，再乘 2 编码器直接崩，原生分辨率已经够清楚
  if (state.recordHD && hd && !adapter.hosted) {
    recordDPR = Math.max(2, recordDPR);
    applySize();
  }
  // 等一帧，确保画布尺寸已经生效再编码
  await new Promise((resolve) => { requestAnimationFrame(() => resolve()); });

  const w = canvas.width;
  const h = canvas.height;
  // 逐帧编码用不到 27Mbps 那么高的码率，8%~9% 像素率已经几乎没有可见损失
  const fps = clampRecFps(state.recordFps);
  const bitrate = Math.min(40e6, Math.max(3.5e6, Math.round(w * h * fps * 0.085)));

  if (step < 2 && await FrameRecorder.supported()) {
    try {
      // 壁纸宿主只往网页里推频谱数组，没有 PCM 通路：
      // 这时候硬挂音频轨只会录到一条静音，干脆只录画面。
      const wantAudio = !!state.recordAudio && !adapter.hosted;
      const r = new FrameRecorder({
        canvas,
        fps,
        bitrate,
        sampleRate: adapter.ctx ? adapter.ctx.sampleRate : 48000,
        hasAudio: wantAudio,
        realtime: lite,
      });
      await r.init();
      if (wantAudio) {
        recHasAudio = await adapter.startAudioTap((left, right) => {
          if (rec === r) r.pushAudio(left, right);
        });
      } else {
        recHasAudio = false;
      }
      post.grain = 0;
      recDiag = 'wc';
      r.start();
      rec = r;
      recordStartAt = performance.now();
      recTimer = setTimeout(stopRecord, Math.max(3, state.recordSeconds) * 1000);
      recTick = setInterval(updateRecordHint, 100);
      const btn = $('btnRecord');
      if (btn) {
        btn.textContent = t('停止录制');
        btn.classList.add('recording');
      }
      updateRecordHint();
      ui.toast(t('录制中 · {w}×{h} · {mbps}Mbps', { w, h, mbps: Math.round(bitrate / 1e6) })
        + (recHasAudio ? ' · ' + t('含声音') : ' · ' + t('无声音')), 2600);
      return;
    } catch (err) {
      recDiag = 'init:' + (err && err.message ? err.message : String(err));
      rec = null;
      adapter.stopAudioTap();
      if (recordDPR) { recordDPR = 0; applySize(); }
      if (step < 2) {
        ui.toast(t('这台机器的高清编码不可用，正在降低分辨率重试'), 3000);
        startRecord(step + 1);
        return;
      }
    }
  }
  if (step < 2) { startRecord(2); return; }

  // —— 兜底：MediaRecorder ——
  if (!canvas.captureStream || typeof MediaRecorder === 'undefined') {
    recDiag = 'no-api';
    ui.toast(t('当前浏览器不支持录制'), 2400);
    if (recordDPR) { recordDPR = 0; applySize(); }
    return;
  }
  let stream = null;
  let track = null;
  try {
    // 用 2D 中转画布，而不是直接抓 WebGL 画布：
    // 直接 captureStream(0) + requestFrame 在 WebGL 画布上很不稳，很多机器一帧都进不了流，
    // 录完只剩一个约 1KB 的文件头 —— 「下载了却打不开的 webm」就是这么来的。
    // 2D 画布的捕帧路径稳定得多，代价是每帧多一次 drawImage。
    legacyMirror = document.createElement('canvas');
    legacyMirror.width = w;
    legacyMirror.height = h;
    legacyCtx = legacyMirror.getContext('2d', { alpha: false });
    stream = legacyMirror.captureStream(0);
    track = stream.getVideoTracks()[0];
    if (!track || typeof track.requestFrame !== 'function') {
      stream = canvas.captureStream(30);
      track = null;
      legacyMirror = null;
      legacyCtx = null;
    }
  } catch (err) {
    recDiag = 'capture:' + err.message;
    ui.toast(t('无法捕获画面'), 2200);
    if (recordDPR) { recordDPR = 0; applySize(); }
    return;
  }
  if (state.recordAudio && !adapter.hosted) {
    try {
      const tap = adapter.createRecordTap();
      if (tap) tap.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch (err) { /* 静音录制 */ }
  }
  try {
    legacyRec = new MediaRecorder(stream, {
      mimeType: pickMime(),
      videoBitsPerSecond: Math.min(48e6, Math.max(10e6, Math.round(w * h * 30 * 0.25))),
      audioBitsPerSecond: 192000,
    });
  } catch (err) {
    recDiag = 'mr:' + err.message;
    ui.toast(t('录制初始化失败'), 2200);
    legacyRec = null;
    if (recordDPR) { recordDPR = 0; applySize(); }
    return;
  }

  const chunks = [];
  legacyRec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  legacyRec.onerror = (e) => {
    recDiag = 'mr-error:' + (e && e.error ? e.error.message : 'unknown');
    legacyRec = null;
    legacyTrack = null;
    legacyMirror = null;
    legacyCtx = null;
    clearTimeout(recTimer);
    clearInterval(recTick);
    post.grain = 0.01;
    if (recordDPR) { recordDPR = 0; applySize(); }
    resetRecordBtn();
    ui.toast(t('录制出错，已停止'), 2400);
  };
  legacyRec.onstop = () => {
    const blob = new Blob(chunks, { type: 'video/webm' });
    legacyRec = null;
    legacyTrack = null;
    legacyMirror = null;
    legacyCtx = null;
    clearTimeout(recTimer);
    clearInterval(recTick);
    post.grain = 0.01;
    if (recordDPR) { recordDPR = 0; applySize(); }
    resetRecordBtn();
    // 20KB 是「真的有画面」的下限：只有文件头的 webm 大约 100~1000 字节，
    // 这种文件存下来也打不开，宁可明确报失败也不要塞给用户一个坏文件
    if (!blob.size || blob.size < 20000) {
      recDiag = 'legacy-empty:' + (blob ? blob.size : 0);
      ui.toast(t('没有采集到画面，请用 Chrome / Edge 直接打开 index.html 再录'), 4200);
      return;
    }
    const secs = ((performance.now() - recordStartAt) / 1000).toFixed(1);
    const saved = storeRecording(blob, (blob.size / 1048576).toFixed(1) + 'MB · ' + w + '×' + h + ' · ' + secs + 's · ' + t('兼容模式'));
    triggerDownload(saved.url, saved.name);
    ui.toast(t('录制完成 —— 没看到下载就点「保存文件」'), 3800);
  };

  post.grain = 0;
  recDiag = 'legacy:' + (track ? 'rf' : 'auto');
  legacyTrack = track;
  legacyNextAt = 0;
  // 500ms 一片，避免整段堆到 stop 才吐
  legacyRec.start(500);
  recordStartAt = performance.now();
  recTimer = setTimeout(stopRecord, Math.max(3, state.recordSeconds) * 1000);
  recTick = setInterval(updateRecordHint, 100);
  const btn = $('btnRecord');
  if (btn) {
    btn.textContent = t('停止录制');
    btn.classList.add('recording');
  }
  updateRecordHint();
  ui.toast(t('录制中（兼容模式）'), 2200);
}

$('btnRecord').addEventListener('click', () => {
  if (isRecording()) {
    stopRecord();
  } else {
    // 手动再开一次时重新给硬件编码一次机会：上次失败可能只是那台机器临时抽风
    recStep = 0;
    startRecord(0);
  }
});

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragDepth += 1;
  ui.setDropActive(true);
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragDepth -= 1;
  if (dragDepth <= 0) {
    dragDepth = 0;
    ui.setDropActive(false);
  }
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  ui.setDropActive(false);
  const files = e.dataTransfer && e.dataTransfer.files;
  if (files && files.length) loadFiles(files);
});

/**
 * 右下角那张卡片的占位文案。
 * 壁纸里：没拿到系统媒体信息时显示「系统音频 / 音频响应中」+ 电平条；
 * 浏览器里：没载入音频时显示演示文案。
 * 真实曲名（文件 / 麦克风 / 系统媒体）不会被这里覆盖。
 */
function syncNowPlaceholder() {
  if (!adapter) return;
  if (adapter.hosted) {
    if (!wpHasMedia) ui.setTrack({ title: t('系统音频'), artist: t('音频响应中') });
    return;
  }
  if (adapter.mode === 'idle' && adapter.playlist.length === 0) {
    ui.setTrack({ title: t('演示模式'), artist: t('拖入音频文件开始') });
  }
}

/* ---------------- 壁纸模式下的鼠标交互 ----------------
 * Wallpaper Engine 会把鼠标事件转发给网页壁纸（键盘不行，没有焦点）。
 * 所以壁纸里能玩的就是：移动视差、拖拽旋转、滚轮推拉、单击 / 右键。
 * 单击动作由 project.json 的「鼠标单击」属性决定，默认放一次高潮。
 */
const INTERACTIVE = () => adapter && adapter.hosted;

function doClickAction() {
  if (!INTERACTIVE() || state.clickAction === 'off') return;
  // 设置面板开着，或者刚才点到面板外面才收起：这一次点击只是在关面板
  if (wpPanel && (wpPanel.opened || wpPanel.justClosed())) return;
  // 调色面板同理：点外面收起来的那一下，不要再放一次高潮
  if (performance.now() - paletteClosedAt < 320) return;
  if (state.clickAction === 'flip') {
    stage.triggerFlip();
    return;
  }
  if (state.clickAction === 'palette') {
    nextPalette(1, { silent: true });
    return;
  }
  fireClimax(0.9);
}

(function bindWallpaperClicks() {
  const el = $('stage');
  if (!el) return;
  let downAt = 0;
  let dx = 0;
  let dy = 0;
  let sx = 0;
  let sy = 0;
  el.addEventListener('pointerdown', (e) => {
    if (!INTERACTIVE()) return;
    if (e.button !== undefined && e.button !== 0) { downAt = 0; return; }   // 右键走 contextmenu
    downAt = performance.now();
    sx = e.clientX;
    sy = e.clientY;
    dx = 0;
    dy = 0;
  });
  el.addEventListener('pointermove', (e) => {
    if (!downAt) return;
    dx = Math.max(dx, Math.abs(e.clientX - sx));
    dy = Math.max(dy, Math.abs(e.clientY - sy));
  });
  el.addEventListener('pointerup', () => {
    if (!downAt) return;
    const quick = performance.now() - downAt < 420;
    const still = dx < 7 && dy < 7;      // 拖动旋转就不算点击了
    downAt = 0;
    if (quick && still) doClickAction();
  });
  // 右键换配色：挂在 window 上，避免事件被别的层吃掉
  window.addEventListener('contextmenu', (e) => {
    if (!INTERACTIVE()) return;
    if (e.target && e.target.closest && e.target.closest('#wpPanel, #wpGear, input, textarea')) return;
    e.preventDefault();
    nextPalette(1, { silent: true });
  }, true);
  // 鼠标一动就把齿轮浮出来；静止 2.6 秒后自己淡回去
  window.addEventListener('pointermove', () => { if (wpPanel) wpPanel.wake(); }, { passive: true });
})();

/* ---------------- 壁纸设置面板 ----------------
 * 壁纸里没有键盘，所有可调项都收在这个纯鼠标面板里：点开关、点循环按钮、左右拖。
 * 面板只负责收集操作，改的仍然是同一份 state，所以和浏览器里的侧栏完全同步。
 */
function wpGroups() {
  const slots = readSlots();
  return [
    {
      title: '',
      rows: [{
        type: 'langs',
        items: LANGS.map((l) => ({ code: l.code, label: l.short })),
        active: () => getLang(),
        pick: (code) => applyLang(code, { silent: true }),
      }],
    },
    {
      title: '',
      rows: [
        {
          type: 'actions',
          items: [
            { label: '立即触发', hot: true, run: () => fireClimax(0.95) },
            { label: '翻转归正', run: () => stage.triggerFlip() },
            {
              label: '下一套配色',
              run: () => nextPalette(1),
              // 「切换方式」并到这个按钮的右半格，点一下改渐变/秒切（不再单独占一行）
              mode: {
                label: () => t(COLOR_SWITCH_LABELS[state.colorSwitch] || '渐变'),
                next: () => setColorSwitch(state.colorSwitch === 'instant' ? 'fade' : 'instant'),
                title: () => t('切换方式'),
              },
            },
            { label: '回到默认位置', run: () => { resetClockPos(); resetNowPos(); resetWpOffset(); ui.toast(t('位置已复位'), 1200); } },
            { label: '功能说明', run: () => { if (wpPanel) wpPanel.close(); toggleGuide(true); } },
            { label: '调色', run: () => { if (wpPanel) wpPanel.close(); closePanels('palette'); $('palette').classList.add('open'); renderSlots(); } },
          ],
        },
      ],
    },
    {
      title: '显示',
      rows: [
        {
          type: 'drag',
          label: '界面大小',
          get: () => state.uiScale * 100,
          min: Math.round(UI_SCALE_MIN * 100),
          max: Math.round(UI_SCALE_MAX * 100),
          step: 5,
          perPx: 0.5,
          dbl: 100,
          fmt: (v) => Math.round(v) + '%',
          set: (v) => setUiScale(v / 100, { silent: true }),
        },
        { type: 'switch', label: '时间', get: () => state.showClock, set: (v) => setView('clock', v) },
        {
          type: 'cycle',
          label: '时间样式',
          value: () => t(CLOCK_STYLE_NAMES[state.clockStyle] || '大字'),
          next: () => applyClockStyle(state.clockStyle + 1, { silent: true }),
        },
        { type: 'switch', label: '右下角曲名', get: () => state.showNowPlaying, set: (v) => setView('track', v) },
        { type: 'switch', label: '自动旋转', get: () => state.autoRotate, set: (v) => applyAutoRotate(v) },
        { type: 'switch', label: '球体缩放', get: () => state.corePulse, set: (v) => setView('core', v) },
        { type: 'switch', label: '按键触发', get: () => state.keysOn, set: (v) => setView('keys', v) },
        { type: 'note', text: '壁纸里键盘要先点一下桌面；收不到就关掉它，用上面的动作按钮' },
      ],
    },
    {
      title: '高潮',
      rows: [
        {
          type: 'drag',
          label: '高潮间隔',
          get: () => state.dropCool,
          min: COOL_MIN,
          max: COOL_MAX,
          step: 1,
          perPx: 0.2,
          dbl: 22,
          fmt: (v) => v + 's',
          set: (v) => setDropCool(v, { silent: true }),
        },
        { type: 'switch', label: '高潮特效', get: () => state.effects, set: (v) => setView('effects', v) },
        { type: 'switch', label: '光晕', get: () => state.halo, set: (v) => setView('halo', v) },
        { type: 'switch', label: '喷流光柱', get: () => state.jet, set: (v) => setJet(v) },
        {
          type: 'cycle',
          label: '喷流方向',
          value: () => t(JET_DIR_LABELS[state.jetDir] || '横'),
          next: () => {
            const i = JET_DIRS.indexOf(state.jetDir);
            setJetDir(JET_DIRS[(i + 1) % JET_DIRS.length]);
          },
        },
        { type: 'switch', label: '归正变色', get: () => state.recolorOnRight, set: (v) => setView('recolor', v) },
        {
          type: 'chips',
          items: () => [{
            label: '随机',
            on: state.dropTypes.length === 0,
          }].concat(DROP_STYLES.slice(1).map((name, i) => ({
            label: name,
            on: state.dropTypes.indexOf(i) >= 0,
          }))),
          pick: (i) => {
            if (i === 0) {
              setDropTypes([], { silent: true });
              return;
            }
            const v = i - 1;
            const next = state.dropTypes.slice();
            const at = next.indexOf(v);
            if (at >= 0) next.splice(at, 1);
            else next.push(v);
            setDropTypes(next, { silent: true });
          },
        },
      ],
    },
    {
      title: '变色',
      rows: [
        { type: 'switch', label: '自动变色', get: () => state.autoColor, set: (v) => setView('autocolor', v) },
        {
          type: 'drag',
          label: '渐变时长',
          get: () => state.colorFade,
          min: 0,
          max: FADE_MAX,
          step: 0.1,
          perPx: 0.06,
          dbl: 1.2,
          fmt: (v) => (v <= 0 ? t('秒切') : v.toFixed(1) + 's'),
          set: (v) => setColorFade(v, { silent: true }),
        },
        {
          type: 'drag',
          label: '变色周期',
          get: () => state.autoPeriod,
          min: PERIOD_MIN,
          max: PERIOD_MAX,
          step: 1,
          perPx: 0.5,
          dbl: 20,
          fmt: (v) => v + 's',
          set: (v) => setAutoPeriod(v, { silent: true }),
        },
      ],
    },
    {
      title: '节拍',
      rows: [
        { type: 'switch', label: '节拍触发', get: () => state.beatOn, set: (v) => setView('beat', v) },
        {
          type: 'cycle',
          label: '节拍动作',
          value: () => t(BEAT_MODE_LABELS[state.beatMode] || '变色'),
          next: () => cycleBeatMode({ silent: true }),
        },
        {
          type: 'cycle',
          label: '节拍判定',
          value: () => t(BEAT_ALGO_LABELS[state.beatAlgo] || '通量'),
          next: () => {
            const i = BEAT_ALGOS.indexOf(state.beatAlgo);
            setBeatAlgo(BEAT_ALGOS[(i + 1) % BEAT_ALGOS.length], { silent: true });
          },
        },
        {
          type: 'cycle',
          label: '节拍灵敏度',
          value: () => t(BEAT_SENS_LABELS[state.beatSens] || '中'),
          next: () => setBeatSense((state.beatSens + 1) % 3, { silent: true }),
        },
        {
          type: 'drag',
          label: '节拍间隔',
          get: () => state.beatGap,
          min: 0,
          max: GAP_MAX,
          step: 0.1,
          perPx: 0.05,
          dbl: 1.5,
          fmt: (v) => (v <= 0 ? t('不限制') : v.toFixed(1) + 's'),
          set: (v) => setBeatGap(v, { silent: true }),
        },
        {
          type: 'drag',
          label: '节拍渐变',
          get: () => state.beatFade,
          min: 0,
          max: BEAT_FADE_MAX,
          step: 0.1,
          perPx: 0.045,
          dbl: 1,
          fmt: (v) => (v <= 0 ? t('秒切') : v.toFixed(1) + 's'),
          set: (v) => setBeatFade(v, { silent: true }),
        },
      ],
    },
    {
      title: '音乐',
      rows: [
        {
          type: 'tracks',
          items: () => musicListItems(),
          active: () => (demoAudio.info().custom ? -1 : demoAudio.index),
          pick: (i) => pickMusic(i),
        },
        {
          type: 'button',
          text: () => (demoAudio.playing ? '暂停试听' : '播放试听'),
          wide: true,
          hot: true,
          run: () => {
            if (demoAudio.playing) demoAudio.pause();
            else startMusicPlayback();
            saveDemoPrefs(demoAudio);
          },
        },
        {
          type: 'drag',
          label: '音量',
          get: () => Math.round(demoAudio.volume * 100),
          min: 0,
          max: 100,
          step: 5,
          perPx: 0.7,
          dbl: 70,
          fmt: (v) => v + '%',
          set: (v) => {
            demoAudio.setVolume(v / 100);
            state.musicVolume = demoAudio.volume;
            saveDemoPrefs(demoAudio);
          },
        },
        {
          type: 'cycle',
          label: '播放模式',
          value: () => t(MUSIC_MODE_LABELS[demoAudio.mode] || '自动（跟随系统）'),
          next: () => setMusicMode(
            demoAudio.mode === 'auto' ? 'demo' : demoAudio.mode === 'demo' ? 'off' : 'auto',
          ),
        },
        { type: 'button', text: '定位文件', wide: true, run: () => locateMusic() },
        {
          type: 'button',
          text: '另存为',
          wide: true,
          enabled: () => !demoAudio.info().failed && !demoAudio.info().custom,
          run: () => saveMusicFile(),
        },
        { type: 'note', text: () => musicNote() },
        ...(demoAudio.info().custom
          ? [{
            type: 'note',
            text: () => t('自定义歌曲：{name}（在 WE 属性里更换或清空）', { name: demoAudio.title() }),
          }]
          : []),
        ...(musicLocated ? [{ type: 'note', text: () => locateMusicText() }] : []),
      ],
    },
    {
      title: '录制',
      rows: [
        {
          type: 'drag',
          label: '录制时长',
          get: () => state.recordSeconds,
          min: 5,
          max: 60,
          step: 5,
          perPx: 0.3,
          dbl: 20,
          fmt: (v) => v + 's',
          set: (v) => applyRecordSeconds(v),
        },
        {
          type: 'drag',
          label: '录制帧率',
          get: () => state.recordFps,
          min: REC_FPS_MIN,
          max: REC_FPS_MAX,
          step: 5,
          perPx: 1.2,
          dbl: 60,
          fmt: (v) => Math.round(v) + 'fps',
          set: (v) => setRecordFps(v, { silent: true }),
        },
        {
          type: 'button',
          text: () => (isRecording() ? '停止录制' : '开始录制'),
          hot: true,
          wide: true,
          run: () => {
            if (isRecording()) stopRecord();
            else { recStep = 0; startRecord(0); }
          },
        },
        { type: 'button', text: '保存文件', wide: true, enabled: () => !!lastRec, run: () => saveLastRec() },
        { type: 'note', text: () => recPanelNote() },
      ],
    },
    {
      title: '画面',
      rows: [
        {
          type: 'drag',
          label: '镜头距离',
          get: () => orbit.state.zoom,
          min: 4.6,
          max: 12,
          step: 0.1,
          perPx: 0.02,
          dbl: 7.55,
          fmt: (v) => v.toFixed(1),
          set: (v) => orbit.setZoom(v),
        },
        {
          type: 'drag',
          label: '广角视野',
          get: () => orbit.state.fov,
          min: 28,
          max: 56,
          step: 1,
          perPx: 0.08,
          dbl: 40,
          fmt: (v) => String(Math.round(v)),
          set: (v) => orbit.setFov(v),
        },
        {
          type: 'drag',
          label: '跟随灵敏度',
          get: () => state.followSens * 100,
          min: 0,
          max: FOLLOW_MAX * 100,
          step: 5,
          perPx: 5,
          dbl: 100,
          fmt: (v) => Math.round(v) + '%',
          set: (v) => setFollowSens(v / 100, { silent: true }),
        },
        {
          type: 'drag',
          label: '画面帧率',
          get: () => state.targetFps,
          min: FPS_MIN,
          max: FPS_MAX,
          step: 5,
          perPx: 2.5,
          dbl: 60,
          fmt: (v) => Math.round(v) + 'fps',
          set: (v) => setTargetFps(v, { silent: true }),
        },
        {
          type: 'cycle',
          label: '画质',
          value: () => t(QUALITY_LABELS[state.quality] || '高'),
          next: () => {
            const i = QUALITY_ORDER.indexOf(state.quality);
            setQuality(QUALITY_ORDER[(i + 1) % QUALITY_ORDER.length]);
          },
        },
        {
          type: 'drag',
          label: '强度',
          get: () => state.intensity,
          min: 0.4,
          max: 2.2,
          step: 0.1,
          perPx: 0.01,
          dbl: 1,
          fmt: (v) => v.toFixed(1),
          set: (v) => setIntensity(v, { silent: true }),
        },
        { type: 'switch', label: '泛光', get: () => state.bloom, set: (v) => setBloom(v) },
        { type: 'switch', label: '自动运镜', get: () => state.choreo, set: (v) => setChoreo(v) },
        { type: 'switch', label: '分层光环', get: () => state.layers, set: (v) => setLayers(v) },
        { type: 'switch', label: '瀑布残影', get: () => state.waterfall, set: (v) => setWaterfall(v) },
        { type: 'switch', label: '鼠标拖拽', get: () => state.mouseDrag, set: (v) => setMouseDrag(v) },
        { type: 'switch', label: '鼠标跟随', get: () => state.mouseFollow, set: (v) => setMouseFollow(v) },
      ],
    },
    {
      title: '配色',
      rows: [
        {
          type: 'swatches',
          items: () => themeOrder.map((key) => {
            const theme = getTheme(key);
            return {
              bg: swatchBg(themeStops(theme)),
              on: state.themeKey === key,
              title: t(theme.name),
            };
          }),
          pick: (i) => {
            const key = themeOrder[i];
            if (key) applyTheme(key, { silent: true });
          },
        },
        {
          type: 'swatches',
          items: () => slots.map((slot, i) => (slot
            ? { bg: swatchBg(themeStops(makeCustomTheme(slot))), on: state.themeKey === 'custom' && state.activeSlot === i, title: t('我的配色 {n}', { n: i + 1 }) }
            : { bg: 'transparent', empty: true, on: false, title: t('我的配色 {n}', { n: i + 1 }) })),
          pick: (i) => {
            const slot = slots[i];
            if (!slot) {
              ui.toast(t('这个槽位还是空的，先在网页版里新建一套'), 1600);
              return;
            }
            applyCustom(slot, { silent: true, keepSlot: i });
            renderSlots();
          },
        },
      ],
    },
  ];
}

/** 色块缩略图的渐变串：5 个色标均分 */
function swatchBg(stops) {
  return 'linear-gradient(100deg,' + stops[0] + ' 0%,' + stops[1] + ' 25%,'
    + stops[2] + ' 50%,' + stops[3] + ' 75%,' + stops[4] + ' 100%)';
}

const wpPanel = createWpPanel({
  t,
  groups: wpGroups,
  getOffset: () => ({ dx: state.wpDx, dy: state.wpDy }),
  onMove: (dx, dy, persist) => setWpOffset(dx, dy, persist),
  onCollapse: (key, closed) => {
    const set2 = new Set(state.wpCollapsed);
    if (closed) set2.add(key);
    else set2.delete(key);
    state.wpCollapsed = Array.from(set2);
    persistView();
  },
  collapsed: state.wpCollapsed,
});

window.addEventListener('keydown', (e) => {
  if (e.target && /^(input|textarea|select)$/i.test(e.target.tagName)) return;
  // 壁纸里键盘要靠桌面焦点，收不到的时候用户可以把这排快捷键整个关掉
  if (!state.keysOn) return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlay();
    return;
  }
  if (e.key === 'Escape') {
    toggleHelp(false);
    togglePlaylist(false);
    closePanels();
    if ($('guidePage')) $('guidePage').classList.remove('open');
    return;
  }
  if (e.key === '?' || e.key === '？' || (e.key === '/' && e.shiftKey)) {
    e.preventDefault();
    toggleHelp();
    return;
  }
  if (e.key === '[' || e.key === ']') {
    e.preventDefault();
    nextPalette(e.key === ']' ? 1 : -1);
    return;
  }
  if (e.key === ',' || e.key === '.') {
    e.preventDefault();
    setPitchUI(state.semitones + (e.key === '.' ? 0.1 : -0.1));
    return;
  }
  if (e.key === '-' || e.key === '=' || e.key === '_' || e.key === '+') {
    e.preventDefault();
    const up = e.key === '=' || e.key === '+';
    setVolumeUI(state.volume + (up ? 1 : -1) * (e.shiftKey ? 10 : 1));
    return;
  }
  if (e.code === 'Backslash') {
    e.preventDefault();
    toggleTools();
    return;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    if (adapter.mode !== 'file') return;
    if (e.shiftKey) {
      if (e.key === 'ArrowRight') adapter.next();
      else adapter.prev();
      syncPlayIcon();
    } else {
      seekBy(e.key === 'ArrowRight' ? 5 : -5);
    }
    return;
  }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    if (adapter.mode !== 'file') return;
    stepRate(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey);
    return;
  }
  const key = e.key.toLowerCase();
  // 小键盘 1–8 = 自定义配色槽位；主键盘 1–8 仍然是预设模板
  if (/^Numpad[1-8]$/.test(e.code)) {
    e.preventDefault();
    applySlotKey(Number(e.code.slice(6)) - 1);
    return;
  }
  if (/^[1-8]$/.test(key)) {
    const t = themeOrder[Number(key) - 1];
    if (t) applyTheme(t);
  }
  else if (key === 'm') toggleFollow();
  else if (key === 'b' || key === 'v') {
    // B 是主键，V 保留成别名（旧习惯不用改）
    if (stage.triggerFlip()) ui.toast(t('翻转归正'), 1000);
  }
  else if (key === 'g') {
    fireClimax(0.9);
    ui.toast(t('高潮'), 700);
  }
  else if (key === 'h') toggleView('chrome');
  else if (key === 't') toggleView('clock');
  else if (key === 'n') toggleView('track');
  else if (key === 'e') toggleView('effects');
  else if (key === 'y') applyClockStyle(state.clockStyle + 1);
  else if (key === 'u') applyLang(nextLang(getLang()));
  else if (key === 'r') {
    orbit.reset();
    ui.toast(t('镜头已复位'), 1000);
  } else if (key === 'l') togglePlaylist();
  else if (key === 'f') toggleFullscreen();
});

window.addEventListener('pointermove', (e) => {
  mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.ty = -((e.clientY / window.innerHeight) * 2 - 1);
  mouse.lastMove = performance.now();
}, { passive: true });

window.addEventListener('resize', () => {
  // 录制期间尺寸必须锁死：编码器是按开录时的分辨率配置的，
  // 中途改画布会让后续帧尺寸不匹配，编码器会静默丢帧
  if (isRecording()) return;
  applySize();
});

document.addEventListener('visibilitychange', () => {
  lastTime = performance.now();
  acc = 0;
});

/* 壁纸里能不能显示曲名，取决于 Windows 的媒体会话：
 * WE 会把系统正在播放的标题 / 歌手 / 专辑 / 封面推过来，收到了就用真的，
 * 收不到（很多播放器不上报 SMTC）就退回「系统音频 · 电平条」，别留一行没用的占位字。 */
let wpHasMedia = false;

function applyWpTrackUI() {
  const fallback = !!adapter && adapter.hosted && !wpHasMedia;
  document.body.classList.toggle('wp-fallback', fallback);
}

if (typeof window.wallpaperRegisterMediaPropertiesListener === 'function') {
  window.wallpaperRegisterMediaPropertiesListener((info) => {
    if (!info) return;
    const title = info.title || '';
    if (!title) return;
    wpHasMedia = true;
    const sub = info.artist || info.album || '';
    ui.setTrack({ title, artist: sub });
    applyWpTrackUI();
  });
}

if (typeof window.wallpaperRegisterMediaThumbnailListener === 'function') {
  window.wallpaperRegisterMediaThumbnailListener((data) => {
    if (typeof data === 'string' && data.length > 16) {
      ui.setCover(data);
      document.body.classList.add('has-cover');
      applyWpTrackUI();
    }
  });
}

if (typeof window.wallpaperRegisterMediaPlaybackListener === 'function') {
  window.wallpaperRegisterMediaPlaybackListener(() => {});
}

if (typeof window.wallpaperRegisterMediaTimelineListener === 'function') {
  window.wallpaperRegisterMediaTimelineListener((info) => {
    if (info && info.duration > 0) ui.setProgress(info.position / info.duration);
  });
}

/* 壁纸属性 vs 齿轮面板：两边写的是同一份 state，WE 每次加载又会把所有属性整包推一遍。
 * 如果推过来的就是你当初写进 project.json 的默认值，说明用户没在属性面板里动过它，
 * 那就别覆盖掉他在壁纸里点的设置；只有属性被改成非默认值时才以属性为准。
 * （不然「在壁纸里关掉时间 → 重载 → 时间又回来了」，看起来像没保存） */
const WE_DEFAULTS = {
  musicmode: '0',
  musictrack: '0',
  musicvolume: 70,
  showclock: 'true',
  shownowplaying: 'true',
  effects: 'true',
  lang: '0',
  scheme: '0',
  hideui: 'false',
  showsettings: 'true',
  framerate: '60',
  fxrate: '1',
  colorswitch: '0',
};
const weTouched = (key, value) => !(key in WE_DEFAULTS) || String(value) !== WE_DEFAULTS[key];

window.wallpaperPropertyListener = {
  applyUserProperties(props) {
    if (!props) return;
    if (props.colorlow || props.colormid || props.colorhigh) {
      const next = normalizeColors({
        low: parseWeColor(props.colorlow && props.colorlow.value, state.customColors.low),
        mid: parseWeColor(props.colormid && props.colormid.value, state.customColors.mid),
        high: parseWeColor(props.colorhigh && props.colorhigh.value, state.customColors.high),
      });
      state.customColors = next;
      if (state.themeKey === 'custom') applyCustom(next, { silent: true });
      else syncColorInputs();
    }
    if (props.scheme && weTouched('scheme', props.scheme.value)) {
      const idx = parseInt(props.scheme.value, 10);
      if (!Number.isNaN(idx)) {
        const key = idx >= themeOrder.length ? 'custom' : themeOrder[Math.max(0, idx)];
        applyTheme(key, { silent: true });
      }
    }
    if (props.intensity) {
      const v = Number(props.intensity.value);
      if (!Number.isNaN(v)) state.intensity = Math.min(2.2, Math.max(0.4, v));
    }
    if (props.bloom) {
      state.bloom = !!props.bloom.value;
      post.bloom = state.bloom;
    }
    if (props.effects && weTouched('effects', props.effects.value)) {
      state.effects = !!props.effects.value;
    }
    if (props.fxrate !== undefined && weTouched('fxrate', props.fxrate.value)) {
      const map = { '0': 'low', '1': 'mid', '2': 'high' };
      const key = map[String(props.fxrate.value)];
      if (key) {
        state.fxRate = key;
        setDropCool(FX_COOLDOWN[key], { silent: true });
      }
    }
    if (props.mousedrag) {
      state.mouseDrag = !!props.mousedrag.value;
      orbit.setEnabled(state.mouseDrag);
    }
    if (props.mousefollow) {
      state.mouseFollow = !!props.mousefollow.value;
      applyFollow();
    }
    if (props.choreo) {
      state.choreo = !!props.choreo.value;
      stage.setChoreography(state.choreo);
    }
    if (props.layers) {
      state.layers = !!props.layers.value;
      stage.setLayers(state.layers);
    }
    if (props.waterfall) {
      state.waterfall = !!props.waterfall.value;
      stage.setWaterfall(state.waterfall);
    }
    if (props.musicmode && weTouched('musicmode', props.musicmode.value)) {
      const map = { '0': 'auto', '1': 'demo', '2': 'off' };
      const m = map[String(props.musicmode.value)];
      if (m) setMusicMode(m, { silent: true });
    }
    if (props.musicfile !== undefined) {
      // WE 的 file 属性：选了就优先播它，清空就回到内置曲
      const p = String(props.musicfile.value || '').trim();
      if (p) demoAudio.setCustomPath(p);
      else demoAudio.clearCustom();
      if (wpPanel && wpPanel.opened) wpPanel.rebuild();
    }
    if (props.musictrack !== undefined) {
      const i = parseInt(props.musictrack.value, 10);
      if (!Number.isNaN(i)) demoAudio.setTrack(i);
    }
    if (props.musicvolume !== undefined) {
      const v = Number(props.musicvolume.value);
      if (Number.isFinite(v)) demoAudio.setVolume(v / 100);
    }
    if (props.framerate && weTouched('framerate', props.framerate.value)) {
      const v = Number(props.framerate.value);
      if (v > 0) setTargetFps(v, { silent: true });
    }
    if (props.camerazoom) orbit.setZoom(props.camerazoom.value);
    if (props.fov) orbit.setFov(props.fov.value);
    if (props.showclock && weTouched('showclock', props.showclock.value)) {
      state.showClock = !!props.showclock.value;
      applyVisibility();
    }
    if (props.shownowplaying && weTouched('shownowplaying', props.shownowplaying.value)) {
      state.showNowPlaying = !!props.shownowplaying.value;
      applyVisibility();
    }
    if (props.clockstyle !== undefined) {
      const idx = parseInt(props.clockstyle.value, 10);
      if (!Number.isNaN(idx)) applyClockStyle(idx, { silent: true });
    }
    if (props.lang && weTouched('lang', props.lang.value)) {
      const v = String(props.lang.value || '0');
      const map = { '0': 'zh', '1': 'en', '2': 'ja', '3': 'ko', '4': 'ru' };
      if (map[v]) applyLang(map[v], { silent: true });
    }
    if (props.clickaction !== undefined) {
      const map = { '0': 'off', '1': 'drop', '2': 'flip', '3': 'palette' };
      state.clickAction = map[String(props.clickaction.value)] || 'drop';
    }
    if (props.colorswitch !== undefined && weTouched('colorswitch', props.colorswitch.value)) {
      setColorSwitch(String(props.colorswitch.value) === '1' ? 'instant' : 'fade', { silent: true });
    }
    if (props.hideui && weTouched('hideui', props.hideui.value)) {
      state.uiVisible = !props.hideui.value;
      applyVisibility();
    }
    if (props.showsettings && weTouched('showsettings', props.showsettings.value)) {
      state.showSettings = !!props.showsettings.value;
      document.body.classList.toggle('wp-no-gear', state.showSettings === false);
      if (state.showSettings === false && wpPanel) wpPanel.close();
    }
  },
  applyGeneralProperties() {},
};

let lastTime = performance.now();
let acc = 0;
let elapsed = 0;
let perfAcc = 0;
let perfFrames = 0;
let degradeCount = 0;
let goodChecks = 0;
let rafId = 0;

function loop(now) {
  rafId = requestAnimationFrame(loop);
  const raw = Math.min(220, now - lastTime);
  lastTime = now;
  if (state.paused || document.hidden) return;

  acc += raw;
  const minFrame = 1000 / state.targetFps;
  if (acc < minFrame - 0.4) return;

  const dt = Math.min(0.08, acc / 1000);
  acc = 0;
  elapsed += dt;

  perfAcc += raw;
  perfFrames += 1;

  adapter.update(dt);
  // 内置试听曲：系统没声音时顶上；系统有声就自动让位（auto 模式）
  demoAudio.tick(dt, (adapter.hostLevel || 0) > 0.02, adapter.hosted);
  if (demoAudio.driving) demoAudio.writeInto(adapter.bands);
  // 暂停时不喂频谱：画面余量慢慢收掉，时间轴也不推进。
  // 否则「time - lastDropAt」在暂停期间照涨，恢复播放的第一帧就兑现成一次高潮。
  const liveAudio = adapter.mode !== 'file' || adapter.isPlaying;
  if (liveAudio) {
    if (pauseSince) {
      spectrum.rearm((now - pauseSince) / 1000);
      pauseSince = 0;
    }
    splitter.process(adapter.bands, dt);
    spectrum.process(adapter.bands, dt, state.intensity);
  // 壁纸里没有曲名可显示时，封面里的电平条跟着频谱跳
  if (npEqBars.length && document.body.classList.contains('wp-fallback')) {
    npEqT += dt;
    if (npEqT > 0.06) {
      npEqT = 0;
      const tNow = performance.now() / 1000;
      for (let i = 0; i < npEqBars.length; i += 1) {
        const v = adapter.bands[NP_EQ_BANDS[i]] || 0;
        // 没声音时留一点呼吸感，别让封面变成一排静止的小点
        const idle = 0.2 + 0.09 * (0.5 + 0.5 * Math.sin(tNow * 2.1 + i * 1.15));
        npEqBars[i].style.transform = 'scaleY(' + Math.max(idle, 0.16 + Math.min(1, v * 1.1) * 0.84).toFixed(2) + ')';
      }
    }
  }
    spectrum.noteKick(splitter.kickPeak, dt);
  } else {
    if (!pauseSince) pauseSince = now;
    spectrum.pauseIdle(dt);
  }
  orbit.update(dt);

  /* 节拍触发优先：开了哪一半，自动那一半就让位。
   *  - 「高潮 / 高潮+变色」：自动高潮不再触发（能量判定继续算，只是不兑现）
   *  - 「变色 / 高潮+变色」：自动变色不再换套
   * 两条通路各管一半，否则鼓点和能量判定会各打各的，高潮连着炸、配色也在乱跳。 */
  const beatClimaxOn = state.beatOn && (state.beatMode === 'climax' || state.beatMode === 'both');
  const beatColorOn = state.beatOn && (state.beatMode === 'color' || state.beatMode === 'both');
  if (spectrum.dropFired && state.effects && !beatClimaxOn) {
    stage.triggerDrop(spectrum.dropPower);
    if (state.jet) stage.fireJet(spectrum.dropPower, state.jetDir);
  }
  // 让位时把标记吃掉：否则关掉节拍触发的那一刻，会补放一次攒了很久的高潮
  if (beatClimaxOn) spectrum.dropFired = false;

  const ease = Math.min(1, dt * 5);
  if (performance.now() - mouse.lastMove > 4200) {
    mouse.tx += (0 - mouse.tx) * Math.min(1, dt * 0.7);
    mouse.ty += (0 - mouse.ty) * Math.min(1, dt * 0.7);
  }
  mouse.x += (mouse.tx - mouse.x) * ease;
  mouse.y += (mouse.ty - mouse.y) * ease;

  followEase += ((state.mouseFollow ? 1 : 0) - followEase) * Math.min(1, dt * 3);
  mouseState.x = mouse.x * followEase * state.followSens;
  mouseState.y = mouse.y * followEase * state.followSens;

  stepColorFade(dt);

  // 自动变色：不是「每隔一段时间换一套」，而是全局色相一直在极慢地漂，
  // 幅度很小（±0.16 弧度），开关时用 amplitude 淡入淡出，不会突然开始晃
  state.autoHueAmp += ((state.autoColor ? 1 : 0) - state.autoHueAmp) * Math.min(1, dt * 0.7);
  if (state.autoColor && !beatColorOn) {
    state.autoHueT += dt;
    state.paletteAt += dt;
    // 换色周期自己可调（5–120s），渐变时长跟「渐变时长」滑杆一致
    if (state.paletteAt >= state.autoPeriod && !colorFade) {
      state.paletteAt = 0;
      paletteCycle(1, { silent: true, fade: true, dur: state.colorFade });
    }
  } else {
    state.paletteAt = 0;
  }
  // ±0.5 弧度（约 ±29°）、约 28 秒一个来回：能看出在变色，又不至于跳色。
  // 之前是 ±0.16 弧度 / 57 秒，慢到肉眼以为开关坏了。
  const hueDrift = Math.sin(state.autoHueT * 0.22) * 0.5 * state.autoHueAmp;

  /* 节拍触发：踩到鼓点就变色 / 放高潮 / 两者一起。
   * 间隔由「节拍间隔」滑杆控制，0 = 每一下鼓点都触发；
   * 变色走渐变（时长可调），不再是按数字键那种秒切。 */
  if (state.beatOn && spectrum.beatFired) {
    const nowMs = performance.now();
    if (nowMs >= state.beatGapMs) {
      const doColor = state.beatMode === 'color' || state.beatMode === 'both';
      const doClimax = state.beatMode === 'climax' || state.beatMode === 'both';
      // 节拍高潮只放勾选的那种：不叠公共层、不附带翻转归正
      if (doClimax && state.effects) fireClimax(0.9, { pure: true });
      // 节拍变色用自己的渐变时长（跟自动变色分开）
      if (doColor) paletteCycle(1, { silent: true, fade: true, dur: state.beatFade });
      state.beatGate = nowMs / 1000;
      state.beatGapMs = nowMs + state.beatGap * 1000;
    }
  }

  const hueTarget = Math.max(-0.85, Math.min(0.85,
    (spectrum.bass - 0.45) * 0.85 + spectrum.drop * 0.12 + hueDrift));
  hueEase += (hueTarget - hueEase) * Math.min(1, dt * 0.7);
  post.setHue(hueEase);

  stage.update(spectrum, dt, elapsed, mouseState, orbit.state, splitter);

  progressTick += 1;
  if (progressTick % 6 === 0) {
    if (adapter.mode === 'file' && adapter.duration > 0) {
      const ratio = adapter.currentTime / adapter.duration;
      ui.setProgress(ratio);
      if (!seeking) renderSeek(ratio);
      syncPlayIcon();
      const durEl = $('tDur');
      if (durEl) durEl.textContent = fmtTime(adapter.duration);
    }
  }

  const pulse = state.effects ? spectrum.drop : 0;
  post.strength = BASE_BLOOM * (1 + pulse * 0.95);
  post.render(stage.scene, stage.camera, {
    beat: spectrum.beat,
    exposure: 1 + pulse * 0.18,
    flash: stage.flash,
    aberration: stage.aberration,
  });

  if (rec) {
    // 逐帧编码：时间戳用墙钟，丢帧只丢画面不丢时间轴
    rec.capture();
    if (rec.error) {
      recDiag = 'frame:' + (rec.error && rec.error.message ? rec.error.message : String(rec.error));
      stopRecord();
    } else if (rec.startedAt) {
      // 看门狗只看「有没有在动」，不看绝对时间：
      // 刚切到高分辨率时第一帧要重分配渲染目标 + 编译着色器，两三秒很正常，
      // 按绝对时间判死会把它误杀（上一版就是这么把 4K 录制判成失败的）。
      const nowMs = performance.now();
      if (rec.frames === 0) {
        if ((nowMs - rec.startedAt) / 1000 > 8) {
          recDiag = 'stall:noframe';
          retryRecord('编码器没有响应，正在降低分辨率重试');
        }
      } else if (rec.videoChunks === 0 && rec.firstFrameAt) {
        const since = (nowMs - rec.firstFrameAt) / 1000;
        const idle = rec.videoEncoder && rec.videoEncoder.encodeQueueSize === 0;
        if (since > 6 || (idle && since > 2.5)) {
          recDiag = 'stall:nodata:' + since.toFixed(1) + ':' + (idle ? 'idle' : 'busy');
          retryRecord('编码器没有输出画面，正在降低分辨率重试');
        }
      }
    }
  } else if (legacyTrack) {
    // 兼容模式：手动推帧，不依赖合成器的自动抓帧。
    // 必须节流 —— 144Hz 屏上按渲染帧率推，编码器顶不住会直接报错，
    // 结果就是刚开始录就 onerror，最后什么都没录到
    const nowMs = performance.now();
    const frameGap = 1000 / clampRecFps(state.recordFps);
    // 同样留 40% 提前量：源帧率和目标一样时不要因为抖动丢帧（30fps 录成 28fps 就是这么来的）
    if (nowMs >= legacyNextAt - frameGap * 0.4) {
      legacyNextAt = Math.max(legacyNextAt + frameGap, nowMs + frameGap * 0.6);
      try {
        const src = $('stage');
        if (legacyCtx && src) legacyCtx.drawImage(src, 0, 0, legacyCtx.canvas.width, legacyCtx.canvas.height);
        legacyTrack.requestFrame();
      } catch (err) { /* noop */ }
    }
  }

  if (isRecording()) {
    // 录制中不改分辨率，否则视频会中途换尺寸
    perfAcc = 0;
    perfFrames = 0;
  } else if (perfFrames >= 120) {
    const avg = perfAcc / perfFrames;
    perfAcc = 0;
    perfFrames = 0;
    if (avg > 1000 / 42 && degradeCount < 2) {
      degradeCount += 1;
      goodChecks = 0;
      degrade();
    } else if (avg < (1000 / state.targetFps) * 0.86 && state.quality !== 'high') {
      goodChecks += 1;
      if (goodChecks >= 5) {
        goodChecks = 0;
        upgrade();
      }
    } else {
      goodChecks = 0;
    }
  }
}

let savedMouseDrag = null;

function boot() {
  initLang();
  let stored = null;
  let storedColors = null;
  try {
    stored = localStorage.getItem(STORE_KEY);
    const raw = localStorage.getItem(COLOR_KEY);
    if (raw) storedColors = JSON.parse(raw);
    const view = JSON.parse(localStorage.getItem(VIEW_KEY) || 'null');
    if (view) {
      if (typeof view.clock === 'boolean') state.showClock = view.clock;
      if (typeof view.track === 'boolean') state.showNowPlaying = view.track;
      if (typeof view.chrome === 'boolean') state.uiVisible = view.chrome;
      if (typeof view.effects === 'boolean') state.effects = view.effects;
      if (typeof view.halo === 'boolean') state.halo = view.halo;
      if (typeof view.core === 'boolean') state.corePulse = view.core;
      if (typeof view.cdetail === 'boolean') state.colorDetail = view.cdetail;
      if (typeof view.autocolor === 'boolean') state.autoColor = view.autocolor;
      if (typeof view.aperiod === 'number') state.autoPeriod = Math.max(PERIOD_MIN, Math.min(PERIOD_MAX, Math.round(view.aperiod)));
      if (typeof view.cdur === 'number') state.colorFade = Math.max(0, Math.min(FADE_MAX, view.cdur));
      if (view.cswitch === 'instant' || view.cswitch === 'fade') state.colorSwitch = view.cswitch;
      if (typeof view.beat === 'boolean') state.beatOn = view.beat;
      if (view.beatmode === 'climax' || view.beatmode === 'color' || view.beatmode === 'both') state.beatMode = view.beatmode;
      if (typeof view.bgap === 'number') state.beatGap = Math.max(0, Math.min(GAP_MAX, view.bgap));
      if (typeof view.bfade === 'number') state.beatFade = Math.max(0, Math.min(BEAT_FADE_MAX, view.bfade));
      if (typeof view.jet === 'boolean') state.jet = view.jet;
      if (view.jetdir === 'h' || view.jetdir === 'v' || view.jetdir === 'mix') state.jetDir = view.jetdir;
      if (typeof view.fsens === 'number') state.followSens = Math.max(0, Math.min(FOLLOW_MAX, view.fsens));
      if (typeof view.keys === 'boolean') state.keysOn = view.keys;
      if (view.balgo === 'flux' || view.balgo === 'energy') state.beatAlgo = view.balgo;
      if (typeof view.bsens === 'number') state.beatSens = Math.max(0, Math.min(2, Math.round(view.bsens)));
      if (typeof view.uiscale === 'number') state.uiScale = Math.max(UI_SCALE_MIN, Math.min(UI_SCALE_MAX, view.uiscale));
      if (typeof view.wpdx === 'number') state.wpDx = view.wpdx;
      if (typeof view.wpdy === 'number') state.wpDy = view.wpdy;
      if (Array.isArray(view.wpcollapsed)) state.wpCollapsed = view.wpcollapsed.filter((k) => typeof k === 'string');
      if (typeof view.intens === 'number') state.intensity = Math.max(0.4, Math.min(2.2, view.intens));
      if (typeof view.bloom === 'boolean') state.bloom = view.bloom;
      if (typeof view.choreo === 'boolean') state.choreo = view.choreo;
      if (typeof view.layers === 'boolean') state.layers = view.layers;
      if (typeof view.waterfall === 'boolean') state.waterfall = view.waterfall;
      if (typeof view.mdrag === 'boolean') { state.mouseDrag = view.mdrag; savedMouseDrag = view.mdrag; }
      if (typeof view.mfollow === 'boolean') state.mouseFollow = view.mfollow;
      if (typeof view.dcool === 'number') state.dropCool = Math.max(COOL_MIN, Math.min(COOL_MAX, Math.round(view.dcool)));
      if (typeof view.tfps === 'number') state.targetFps = Math.max(FPS_MIN, Math.min(FPS_MAX, Math.round(view.tfps)));
      if (typeof view.style === 'number') state.clockStyle = view.style;
      if (typeof view.rec === 'number') state.recordSeconds = view.rec;
      if (typeof view.hd === 'boolean') state.recordHD = view.hd;
      if (typeof view.audio === 'boolean') state.recordAudio = view.audio;
      if (typeof view.fps === 'number') state.recordFps = clampRecFps(view.fps);
      if (typeof view.rotate === 'boolean') state.autoRotate = view.rotate;
      if (Array.isArray(view.drop)) state.dropTypes = view.drop.filter((v) => typeof v === 'number' && v >= 0 && v < 4);
      if (typeof view.recolor === 'boolean') state.recolorOnRight = view.recolor;
      if (typeof view.pitch === 'number') state.semitones = view.pitch;
      if (typeof view.vol === 'number') state.volume = view.vol;
      if (typeof view.q === 'string' && QUALITY_LABELS[view.q]) state.quality = view.q;
      if (typeof view.qlock === 'boolean') state.qualityLock = view.qlock;
      if (typeof view.tools === 'boolean') state.toolsCollapsed = view.tools;
      if (typeof view.wptools === 'boolean') state.wpToolsCollapsed = view.wptools;
      if (typeof view.mode === 'string') adapter.setPlayMode(view.mode);
    }
  } catch (err) { /* noop */ }
  if (storedColors && storedColors.low && storedColors.mid && storedColors.high) {
    state.customColors = normalizeColors(storedColors);
  }
  const known = stored && (themeOrder.includes(stored) || stored === 'custom');
  applyTheme(known ? stored : state.themeKey, { silent: true });
  applySize();
  applyVisibility();
  applyFollow();
  buildHelp();
  renderGuide();
  buildTemplates();
  applyRecordSeconds(state.recordSeconds);
  syncFpsBtn();
  syncPeriodCtl();
  syncFadeCtl();
  syncColorSwitchBtn();
  syncBeatGapCtl();
  syncBeatFadeCtl();
  syncBeatModeBtn();
  syncJetUI();
  applyClockStyle(state.clockStyle, { silent: true });
  $('tools').classList.toggle('collapsed', state.toolsCollapsed);
  syncModeButton();
  syncRecPanel();
  applyAutoRotate(state.autoRotate, { silent: true });
  syncDropChips();
  setPitchUI(state.semitones, { silent: true });
  setVolumeUI(state.volume, { silent: true });
  syncQualityBtn();
  updateEmptyHint();
  renderPlaylist(adapter.playlist, adapter.index);
  syncTransport();
  syncPlayIcon();
  initClockDrag();
  initNowDrag();
  stage.setChoreography(state.choreo);
  stage.setLayers(state.layers);
  stage.setWaterfall(state.waterfall);
  stage.setHalo(state.halo);
  stage.setCorePulse(state.corePulse);
  syncColorDetail();
  spectrum.setCooldown(state.dropCool);
  spectrum.setBeatMode(state.beatAlgo);
  spectrum.setBeatSense(state.beatSens);
  syncBeatAlgoBtns();
  applyUiScale();
  applyWpOffset();
  post.bloom = state.bloom;
  stage.setChoreography(state.choreo);
  stage.setLayers(state.layers);
  stage.setWaterfall(state.waterfall);
  syncCoolCtl();
  syncFpsCtl();

  if (adapter.hosted) {
    // 壁纸里桌面上拖动会和点图标打架：默认关，但用户在面板里开过就尊重
    if (savedMouseDrag === null) state.mouseDrag = false;
    orbit.setEnabled(state.mouseDrag);
    ui.showTools(false);
    ui.setTrack({ title: t('系统音频'), artist: t('音频响应中') });
    applyWpTrackUI();
    // 壁纸里没有键盘：只留一个鼠标能点开的齿轮，里面的设置和侧栏共用一份 state
    document.body.classList.add('wp-mode');
    if (wpPanel) {
      document.body.classList.toggle('wp-no-gear', state.showSettings === false);
      wpPanel.rebuild();
    }
  }

  // 启用壁纸就自动放内置曲。CEF 可能拦自动播放，被拦了会等第一次鼠标/按键重试。
  syncMusicUI();
  syncWpTools();
  if (adapter.hosted && state.musicMode !== 'off') demoAudio.play();
  if (adapter.hosted) showWpTip();

  // 曲名卡不再吃 data-i18n（否则切语言会冲掉真实曲名），启动时手动写一次
  syncNowPlaceholder();

  lastTime = performance.now();
  rafId = requestAnimationFrame(loop);

  // 放在最后：先把界面点亮，再去读 IndexedDB，别让磁盘 IO 挡住首帧
  restorePlaylist();
}

renderSlots();

window.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  cancelAnimationFrame(rafId);
  ui.toast(t('渲染上下文丢失，请刷新'), 8000);
});

window.__ring = {
  state,
  adapter,
  demoAudio,
  spectrum,
  applyTheme,
  stage,
  post,
  orbit,
  splitter,
  triggerDrop: (power = 1) => fireClimax(power),
  flip: () => stage.triggerFlip(),
  recProbe: (cfg) => FrameRecorder.probe(cfg),
  recStart: () => startRecord(),
  recStop: () => stopRecord(),
  recState: () => ({
    mode: rec ? 'webcodecs' : legacyRec ? 'legacy' : null,
    frames: rec ? rec.frames : 0,
    chunks: rec ? rec.videoChunks : 0,
    bytes: rec ? rec.videoBytes : 0,
    error: rec && rec.error ? String(rec.error) : '',
    diag: recDiag,
    step: recStep,
    tap: recHasAudio,
  }),
  recLast: () => (lastRec ? { size: lastRec.blob.size, meta: lastRec.meta, name: lastRec.name } : null),
  recLastBytes: async () => {
    if (!lastRec) return null;
    const buf = new Uint8Array(await lastRec.blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 1) s += String.fromCharCode(buf[i]);
    return btoa(s);
  },
  recResetStep: () => { recStep = 0; },
  recResetLegacy: () => { recStep = 0; },
  applyLang,
  paletteCycle,          // 自检用：验证「不参与循环的配色不会被 B 翻出来」
  wpPanel,               // 壁纸设置面板
  TUNE,
};

boot();
