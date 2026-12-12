import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { GUIDE, GUIDE_TITLE } from './src/guide.js';
import { TABLE, toHant } from './src/i18n.js';
import KO from './src/i18n-ko.js';
import RU from './src/i18n-ru.js';

const watch = process.argv.includes('--watch');

const options = {
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['chrome100'],
  outfile: 'app.js',
  legalComments: 'none',
  logLevel: 'info',
};

const STATIC_FILES = ['index.html', 'app.js', 'project.json', 'preview.png', 'guide.html'];

/* ---------------- 曲目清单：扫 audio/ 生成，构建时内联进 app.js ----------------
 * 这样「导入音乐」只需要把文件丢进 audio/ 再构建一次，不用改代码。
 * 想自定义名字 / BPM，就写 audio/tracks.json（可选），按里面的顺序排在前面。 */
const AUDIO_EXT = /\.(ogg|mp3|m4a|wav|flac|opus)$/i;

function scanAudio() {
  const dir = 'audio';
  const out = [];
  const seen = new Set();
  if (!fs.existsSync(dir)) {
    fs.writeFileSync('src/audio-tracks.json', '[]\n');
    console.log('audio: 没有 audio/ 目录，内置曲为空');
    return out;
  }
  let meta = [];
  const metaPath = path.join(dir, 'tracks.json');
  if (fs.existsSync(metaPath)) {
    try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch (err) { console.warn('audio/tracks.json 解析失败，忽略'); }
  }
  const files = fs.readdirSync(dir).filter((f) => AUDIO_EXT.test(f)).sort((a, b) => a.localeCompare(b, 'en'));
  for (const m of (Array.isArray(meta) ? meta : [])) {
    const name = String(m.file || '').split('/').pop();
    if (!files.includes(name) || seen.has(name)) continue;
    seen.add(name);
    out.push({ file: 'audio/' + name, name: m.name || name.replace(/\.[^.]+$/, ''), bpm: Number(m.bpm) || 0 });
  }
  for (const f of files) {
    if (seen.has(f)) continue;
    const base = f.replace(/\.[^.]+$/, '');
    const hit = base.match(/(\d{2,3})\s*bpm/i);
    const pretty = base.replace(/[_-]+/g, ' ').replace(/\b\d{2,3}\s*bpm\b/i, '').trim();
    out.push({
      file: 'audio/' + f,
      name: pretty || base,
      bpm: hit ? Number(hit[1]) : 0,
    });
  }
  fs.writeFileSync('src/audio-tracks.json', JSON.stringify(out, null, 2) + '\n');
  console.log('audio: ' + out.length + ' 首 -> src/audio-tracks.json');
  return out;
}

function copyToDist() {
  const dist = 'dist';
  fs.mkdirSync(dist, { recursive: true });
  for (const file of STATIC_FILES) {
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(dist, file));
  }
  // 单文件版也想有声音：把 audio/ 一起放到 dist，html 和 audio 同级就能播
  if (fs.existsSync('audio')) {
    fs.cpSync('audio', path.join(dist, 'audio'), { recursive: true });
  }
  console.log('dist/ refreshed');
}

/**
 * 单文件版：把 app.js 内联进 index.html，得到一个可以直接双击打开的 .html。
 * 只做字符串替换，不引第三方库；`</script` 必须转义，否则会提前闭合脚本标签。
 */
function buildSingleFile() {
  const html = fs.readFileSync('index.html', 'utf8');
  const js = fs.readFileSync('app.js', 'utf8').replace(/<\/script/gi, '<\\/script');
  const tag = '<script src="./app.js"></script>';
  if (!html.includes(tag)) throw new Error('single: 找不到 app.js 的 script 标签');
  // 用函数做替换：js 里含有 $& / $' 之类，字符串替换会被当成替换模式展开
  const out = html.replace(tag, () => `<script>\n${js}\n</script>`);
  fs.writeFileSync(path.join('dist', 'spectrum-ring.html'), out);
  console.log('dist/spectrum-ring.html written (' + (out.length / 1024).toFixed(0) + ' KB)');
}

/* ---------------- 独立说明页：和界面内说明同一份数据、六种语言 ---------------- */

const GLANGS = [
  ['zh', '简体中文'],
  ['zh-Hant', '繁體中文'],
  ['en', 'English'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['ru', 'Русский'],
];

function trg(lang, key) {
  if (lang === 'zh') return key;
  if (lang === 'zh-Hant') return toHant(key);
  if (lang === 'ko') return KO[key] || (TABLE[key] && TABLE[key][0]) || key;
  if (lang === 'ru') return RU[key] || (TABLE[key] && TABLE[key][0]) || key;
  const entry = TABLE[key];
  if (!entry) return key;
  return lang === 'en' ? entry[0] : entry[1];
}

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function guideSection(lang) {
  return GUIDE.map((sec) => {
    let body = '';
    if (sec.li) {
      body += '<ul>' + sec.li.map((line) => {
        const tx = trg(lang, line);
        const cut = tx.indexOf('|');
        let inner = esc(tx);
        if (cut > 0) {
          const rest = tx.slice(cut + 1);
          const gap = /^[\u3000-\u303f\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(rest) ? '' : ' ';
          inner = '<b>' + esc(tx.slice(0, cut)) + '</b>' + esc(gap + rest);
        }
        return '<li>' + inner + '</li>';
      }).join('') + '</ul>';
    }
    if (sec.keys) {
      body += '<div class="kv">' + sec.keys
        .map(([k, d]) => '<span>' + esc(trg(lang, k)) + '</span><span>' + esc(trg(lang, d)) + '</span>')
        .join('') + '</div>';
    }
    return '<section data-l="' + lang + '"><h2>' + esc(trg(lang, sec.h)) + '</h2>' + body + '</section>';
  }).join('\n');
}

function buildGuidePage() {
  const sections = GLANGS.map(([code]) => guideSection(code)).join('\n');
  const buttons = GLANGS.map(([code, label], i) => (
    '<button type="button" data-go="' + code + '"' + (i === 0 ? ' class="on"' : '') + '>' + label + '</button>'
  )).join('');
  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(GUIDE_TITLE)} · Spectrum Ring</title>
<style>
  :root {
    --bg: #060a11; --panel: rgba(255,255,255,.035); --line: rgba(255,255,255,.1);
    --ink: #eef7ff; --ink-2: rgba(238,247,255,.72); --ink-3: rgba(238,247,255,.42); --cyan: #2fd0ff;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; background:
      radial-gradient(900px 500px at 15% -10%, rgba(47,208,255,.14), transparent 70%),
      radial-gradient(800px 500px at 90% 0%, rgba(255,94,168,.12), transparent 65%),
      var(--bg);
    color: var(--ink); line-height: 1.75;
    font-family: "Inter", "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .wrap { max-width: 900px; margin: 0 auto; padding: 52px 22px 80px; }
  header .kicker { font-size: 11px; letter-spacing: .28em; text-transform: uppercase; color: var(--cyan); opacity: .85; }
  header h1 { margin: 10px 0 6px; font-size: clamp(24px, 4vw, 36px); font-weight: 600; letter-spacing: .02em; }
  header p { margin: 0; color: var(--ink-2); font-size: 13.5px; max-width: 620px; }
  .langs { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; }
  .langs button {
    font: inherit; font-size: 11.5px; padding: 5px 12px; border-radius: 999px; cursor: pointer;
    border: 1px solid var(--line); background: rgba(255,255,255,.03); color: var(--ink-3);
    transition: color .2s, border-color .2s, background .2s;
  }
  .langs button:hover { color: var(--ink); border-color: rgba(47,208,255,.5); }
  .langs button.on { color: #04121a; background: var(--cyan); border-color: var(--cyan); font-weight: 600; }
  section { margin-top: 26px; padding: 20px 22px; border: 1px solid var(--line); border-radius: 14px; background: var(--panel); }
  section h2 { margin: 0 0 10px; font-size: 15px; letter-spacing: .06em; color: var(--cyan); font-weight: 600; }
  ul { margin: 0; padding-left: 18px; }
  li { margin: 7px 0; color: var(--ink-2); font-size: 13.5px; }
  li b { color: var(--ink); font-weight: 600; }
  .kv { display: grid; grid-template-columns: 92px 1fr; gap: 6px 12px; margin-top: 6px; }
  .kv span:nth-child(odd) {
    font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; color: var(--cyan);
    border: 1px solid var(--line); border-radius: 6px; text-align: center; padding: 1px 0; align-self: start;
  }
  .kv span:nth-child(even) { font-size: 13px; color: var(--ink-2); }
  footer { margin-top: 34px; font-size: 11.5px; color: var(--ink-3); text-align: center; }
  [data-l] { display: none; }
  [data-l].on { display: block; }
  @media (max-width: 560px) { .wrap { padding: 34px 16px 60px; } .kv { grid-template-columns: 76px 1fr; } }
</style>
</head>
<body>
  <div class="wrap">
    <header>
      <div class="kicker">Spectrum Ring</div>
      <h1 id="gTitle">${esc(GUIDE_TITLE)}</h1>
      <p id="gSub"></p>
      <div class="langs" id="gLangs">${buttons}</div>
    </header>
    <main id="gBody">
${sections}
    </main>
    <footer>Spectrum Ring · 2026</footer>
  </div>
<script>
  const T = ${JSON.stringify({
    zh: ['功能说明', '频谱环 · 音频可视化'],
    'zh-Hant': ['功能說明', '頻譜環 · 音訊視覺化'],
    en: ['Quick guide', 'Spectrum Ring · audio visualizer'],
    ja: ['機能ガイド', 'Spectrum Ring · オーディオビジュアライザー'],
    ko: ['기능 설명', 'Spectrum Ring · 오디오 비주얼라이저'],
    ru: ['Руководство', 'Spectrum Ring · аудиовизуализатор'],
  })};
  const KEY = 'spectrum-ring-lang';
  function apply(code) {
    const lang = T[code] ? code : 'zh';
    document.querySelectorAll('[data-l]').forEach((el) => el.classList.toggle('on', el.dataset.l === lang));
    document.querySelectorAll('#gLangs button').forEach((b) => b.classList.toggle('on', b.dataset.go === lang));
    document.getElementById('gTitle').textContent = T[lang][0];
    document.getElementById('gSub').textContent = T[lang][1];
    document.documentElement.lang = lang;
    document.title = T[lang][0] + ' · Spectrum Ring';
    try { localStorage.setItem(KEY, lang); } catch (e) {}
  }
  document.getElementById('gLangs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-go]');
    if (b) apply(b.dataset.go);
  });
  let start = 'zh';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && T[saved]) start = saved;
    else {
      const nav = (navigator.language || 'zh').toLowerCase();
      start = nav.startsWith('zh') ? (nav.includes('hant') || nav.includes('tw') || nav.includes('hk') ? 'zh-Hant' : 'zh')
        : nav.startsWith('en') ? 'en' : nav.startsWith('ja') ? 'ja' : nav.startsWith('ko') ? 'ko' : nav.startsWith('ru') ? 'ru' : 'zh';
    }
  } catch (e) {}
  apply(start);
</script>
</body>
</html>
`;
  fs.writeFileSync('guide.html', html);
  console.log('guide.html written (' + (html.length / 1024).toFixed(0) + ' KB, ' + GLANGS.length + ' langs)');
}

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  console.log('watching src/ ...');
} else {
  scanAudio();
  await esbuild.build(options);
  buildGuidePage();
  copyToDist();
  buildSingleFile();
}
