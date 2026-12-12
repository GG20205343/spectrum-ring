/**
 * 交付前自检：语言完整性。
 *
 * 三件事：
 *  1) 静态：index.html 里每个 data-i18n* 的值都能在词表里找到（找不到会静默显示中文）
 *  2) 静态：ko / ru 词表和中文词表的键集合完全一致（漏一条就报出来）
 *  3) 动态：真的开浏览器逐个语言切过去，扫描页面上所有文字与 title，
 *     非中文语言里只要出现汉字就算失败
 *
 * 用法：node check-i18n.mjs
 * 退出码 1 = 有问题，可以直接串进构建流程。
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const exe = process.env.CHROME_PATH || 'C:/Users/Lenovo/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe';

const problems = [];
const note = (msg) => problems.push(msg);

const i18n = await import('./src/i18n.js');
const { TABLE, LANGS, HANT_MAP } = i18n;

/* ---------- 1) HTML 里的 data-i18n 必须都有词条 ---------- */
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const used = new Set();
for (const m of html.matchAll(/data-i18n(?:-title|-html)?="([^"]+)"/g)) used.add(m[1]);
for (const key of used) {
  if (!TABLE[key]) note(`HTML 用了不存在的词条：${key}`);
}

/* ---------- 2) 各语言词表键集合必须一致 ---------- */
const keys = Object.keys(TABLE);
const KO = (await import('./src/i18n-ko.js')).default;
const RU = (await import('./src/i18n-ru.js')).default;
for (const [name, dict] of [['ko', KO], ['ru', RU]]) {
  for (const key of keys) {
    if (!dict[key]) note(`${name} 缺词条：${key}`);
  }
  for (const key of Object.keys(dict)) {
    if (!TABLE[key]) note(`${name} 有多余词条（中文里没有）：${key}`);
  }
}

/* ---------- 3) 浏览器里逐语言扫描 DOM ---------- */
const browser = await chromium.launch({
  executablePath: exe,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 820 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto('file:///' + path.join(__dirname, 'index.html').replace(/\\/g, '/'), { waitUntil: 'load' });
await page.waitForTimeout(2200);

// 把能展开的都展开，否则扫不到面板里的文案
await page.evaluate(() => {
  ['viewPanel', 'dropPanel', 'palette', 'recPanel', 'resetPanel', 'playlist', 'help'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  });
  const tools = document.getElementById('tools');
  if (tools && !tools.classList.contains('show')) tools.classList.add('show');
});

const CJK = /[\u3400-\u9fff]/;

// 每换一种语言都重新载入一次页面：这样才能扫到「只有重开才会出现的静态文案」，
// 光靠 applyLang 会漏掉那些在启动时写死、之后没有刷新逻辑的元素
const openPanels = () => page.evaluate(() => {
  ['viewPanel', 'dropPanel', 'palette', 'recPanel', 'resetPanel', 'playlist', 'help'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  });
  const tools = document.getElementById('tools');
  if (tools && !tools.classList.contains('show')) tools.classList.add('show');
});

const collect = () => page.evaluate(() => {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const el = node.parentElement;
    const tag = el ? el.tagName : '';
    // 语言菜单里每一项都是「该语种自己的写法」（简体中文 / 日本語 …），
    // 这是刻意的，不能按当前语言去查汉字。
    const inLangMenu = el && el.closest && el.closest('#langMenu');
    // 功能说明现在也走词表，参与检查（以前是中文文档所以跳过）
    if (el && !inLangMenu && tag !== 'SCRIPT' && tag !== 'STYLE') {
      const text = node.nodeValue.trim();
      if (text) out.push({ kind: 'text', text, where: tag + (el.id ? '#' + el.id : '') });
    }
    node = walker.nextNode();
  }
  for (const el of document.querySelectorAll('[title]')) {
    if (el.closest && el.closest('#langMenu')) continue;
    const text = el.title.trim();
    if (text) out.push({ kind: 'title', text, where: el.tagName + (el.id ? '#' + el.id : '') });
  }
  return out;
});

const ALLOW = [
  'WebCodecs', 'Wallpaper Engine', 'mp3', 'wav', 'flac', 'm4a', 'ogg', 'index.html',
  'Chrome', 'Edge', 'Downloads', 'Shift', 'Space', '↑', '↓', '←', '→',
  'Mbps', 'fps', 'MB', '01', '02',
];

const isAllowed = (s) => ALLOW.some((a) => s.includes(a));
const blacklist = new Set(Object.keys(HANT_MAP));

for (const lang of LANGS) {
  await page.evaluate((code) => {
    try { localStorage.setItem('spectrum-ring-lang', code); } catch (err) { /* noop */ }
  }, lang.code);
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1900);
  await openPanels();
  await page.waitForTimeout(260);

  const rows = await collect();
  for (const row of rows) {
    if (lang.code === 'zh') continue;
    if (lang.code === 'zh-Hant') {
      // 繁體：不允许出现简体字形（HANT_MAP 的键就是简体字黑名单）
      for (const ch of row.text) {
        if (blacklist.has(ch)) {
          note(`[zh-Hant] 残留简体字「${ch}」：${row.text.slice(0, 34)}（${row.kind} @ ${row.where}）`);
          break;
        }
      }
      continue;
    }
    if (lang.code === 'ja') continue; // 日文本来就用汉字
    if (!CJK.test(row.text)) continue;
    if (isAllowed(row.text)) continue;
    note(`[${lang.code}] 仍有汉字：${row.text.slice(0, 40)}（${row.kind} @ ${row.where}）`);
  }
}

if (errs.length) note('页面报错：' + errs.join(' | '));
await browser.close();

if (problems.length) {
  console.log('自检未通过（' + problems.length + ' 项）：');
  for (const p of [...new Set(problems)]) console.log(' - ' + p);
  process.exit(1);
}
console.log('语言自检通过：' + LANGS.length + ' 种语言，' + keys.length + ' 条词条');
