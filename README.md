# Spectrum Ring · 声之环

一圈随音乐起伏的 3D 频谱环。可以当普通网页跑，也可以发布成 Wallpaper Engine 网页壁纸。

[在线演示](https://GG20205343.github.io/spectrum-ring/) ·
[创意工坊](https://steamcommunity.com/sharedfiles/filedetails/?id=3838266003) ·
[功能说明](docs/功能说明.md) ·
[English](#english)

![频谱环](docs/images/preview-1.jpg)

![冲击波与光柱](docs/images/preview-2.jpg)

## 这是什么

64 段频谱柱围成一圈，中心球体跟着低频涨缩；鼓点触发变色或高潮（冲击波 / 喷流光柱 / 压弹 / 色散 / 翻转归正）。系统里放什么它就跟着动，不需要指定播放器；系统彻底安静时，7 首内置合成曲会自己接上。

同一套代码有两种运行形态：

| 形态 | 音源 | 说明 |
|---|---|---|
| 网页版 | 浏览器 Web Audio（本地文件 / 麦克风 / 系统共享） | 带完整播放列表，录制可带声音 |
| Wallpaper Engine 壁纸 | WE 推给网页的 64 段频谱 | 壁纸内录制为无声视频（宿主不给音频） |

## 特性

- **64 段频谱环**：中心脉动、地面光环、环形瀑布残影，乐器分层（kick / perc / harm）
- **节拍判定两套算法**（频谱通量 / 能量），三档灵敏度，可只变色、只放高潮，或两者都要
- **高潮特效**：冲击波、喷流光柱（白热 → 主色 → 深色三段渐变）、压弹、色散、整面翻转归正
- **8 套预设配色 + 8 个自定义槽位**（三色快调 / 五色精细），下一套配色可渐变可秒切
- **7 首内置曲**：纯代码合成，无第三方采样，可随包分发；系统有声就自动让位
- **6 种语言**：简体中文 / 繁體中文 / English / 日本語 / 한국어 / Русский
- **录制**：30–300 fps，网页版走 WebCodecs + opus 48k，壁纸内按原生分辨率录
- **界面**：时钟 4 种样式 + SMTC 曲名，界面缩放 80–220%，2K/4K/超宽屏

## 跑起来

### 直接看

<https://GG20205343.github.io/spectrum-ring/>

### 本地

```bash
npm install
node build.mjs            # 产出 app.js 与 dist/spectrum-ring.html
npx serve .               # 或用 python -m http.server 8000
# 打开 http://localhost:8000/
```

`app.js` 已随仓库提交，只想看效果的话起个静态服务器就能跑，不用装依赖。

> 不要直接双击 `index.html`（`file://` 协议下 audio 与 Web Audio 会被浏览器拦），用本地服务器。

### 当 Wallpaper Engine 壁纸

仓库根目录本身就是一个合法的 WE 工程（`project.json` + `index.html` + `app.js` + `audio/`）：

1. 把整个目录放进 `.../wallpaper_engine/projects/myprojects/`
2. Wallpaper Engine →「创建壁纸」→「打开项目」，选中它
3. 鼠标移到左下角 → ⚙ 打开面板

细节见 [Wallpaper-Engine.md](docs/Wallpaper-Engine.md) 与 [安装说明.txt](docs/安装说明.txt)。

### 自检

```bash
npm run check       # 语言完整性 + UI/交互回归（依赖 playwright-core 的 chromium）
npm run build       # 只构建
```

## 内置曲目

| 曲目 | BPM | 时长 | 感觉 |
|---|---|---|---|
| Pulse | 128 | 46s | 四踩，最“满”，默认 |
| Drive | 132 | 37s | 标准推进感 |
| Neon | 126 | 39s | 和声更亮，琶音走高八度 |
| Surge | 140 | 42s | 最凶，16 分低音推着走 |
| Half Time | 84 | 52s | 半拍感，柱状跳动慢 |
| Downtempo | 96 | 56s | 暖色 maj7，边击 + 16 分踩镲 |
| Ambient | 70 | 49s | 一小节一下底鼓，长音铺底 |

全部由 `tools/audio-gen/make-tracks.py` 生成（纯 Python，正弦/噪声合成，无采样），噪声音源与和弦进行写在脚本里，改 `bpm` / `kick` / `prog` 就能出新的。编码用 Vorbis q6（约 150 kbps）。

## 目录

```
.
├── index.html          入口（网页版 UI + 壁纸模式）
├── app.js              构建产物（提交进仓库，免得大家都要装依赖）
├── project.json        Wallpaper Engine 工程描述（28 项属性）
├── audio/              7 首内置曲（ogg）+ tracks.json 曲目清单
├── src/                源码
│   ├── main.js         主循环、面板、状态、持久化
│   ├── scene-ring.js   Three.js 场景：频谱柱、球体、喷流、翻转
│   ├── spectrum.js     频谱处理、节拍判定、自动高潮
│   ├── adapter.js      音源适配层（WE 频谱 / Web Audio）
│   ├── demo-audio.js   内置曲播放与让位
│   ├── recorder.js     WebCodecs 录制
│   ├── wp-panel.js     壁纸模式设置面板
│   └── i18n*.js        六种语言词条
├── build.mjs           esbuild 构建 + 单文件版
├── check-i18n.mjs      词条完整性
├── check-ui.mjs        UI 回归（playwright）
├── docs/               说明文档与截图
└── tools/              离线分析、音频生成脚本
```

## 许可

- 代码：[MIT](LICENSE)
- `audio/` 里的 7 首曲子由本仓库脚本合成，随仓库以 CC0 释出，商用、二次分发都不需要署名
- `docs/images/` 的截图可自由使用

## English

A 3D spectrum ring driven by live audio. Runs as a plain web page, or as a Wallpaper Engine web wallpaper.

64 spectrum bars ring a core that pulses with the bass; beats trigger colour shifts or drops (shockwave / jet beam / compress / chromatic / flip). It listens to whatever the system is playing — no player selection — and falls back to seven built-in synth tracks when everything goes quiet.

**Demo:** <https://GG20205343.github.io/spectrum-ring/>

**Run locally:**

```bash
npm install && node build.mjs
npx serve .
```

**As a wallpaper:** drop the repo folder into `wallpaper_engine/projects/myprojects/` and open it from Wallpaper Engine — the root is a valid web wallpaper project.

Docs are in Chinese; the code and UI are bilingual (6 languages). Code is MIT, the bundled tracks are CC0.
