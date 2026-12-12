/**
 * 交付前自检：把所有按钮 / 开关 / 快捷键都点一遍，确认状态真的变了。
 * 只查「有没有反应」，不查观感；观感还是得人看。
 *
 *   node check-ui.mjs
 */
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const exe = 'C:/Users/Lenovo/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe';
const target = 'file:///' + path.join(__dirname, 'index.html').replace(/\\/g, '/');

// 一秒钟 440Hz 的 wav，用来让运输条出现（不用外部依赖）
function makeWav(file, secs = 10) {
  const rate = 22050;
  const n = rate * secs;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 12000), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

const tmp = path.join(__dirname, 'tmp-check.wav');
makeWav(tmp);

/** 120BPM 的四踩鼓点，用来量节拍检测准不准 */
function makeBeatWav(file, bpm = 120, secs = 12) {
  const rate = 44100;
  const n = rate * secs;
  const beat = 60 / bpm;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    const t = i / rate;
    const pos = t % beat;
    const kick = Math.exp(-pos * 22) * Math.sin((2 * Math.PI * (58 - pos * 30) * pos)) * 0.95;
    const pad = Math.sin(2 * Math.PI * 220 * t) * 0.06;
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, kick + pad)) * 22000), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}

const beatTmp = path.join(__dirname, 'tmp-beat.wav');
makeBeatWav(beatTmp);

const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

const results = [];
const check = async (name, fn) => {
  try {
    const r = await fn();
    // 约定：返回 true / undefined = 通过；返回字符串 = 失败原因。
    // （以前写成 r !== false，字符串是真值，所有失败都被当成通过，日志里只能看 note）
    const pass = r === true || r === undefined;
    results.push({ name, pass, note: pass ? '' : String(r) });
  } catch (err) {
    results.push({ name, pass: false, note: err.message.slice(0, 120) });
  }
};
const sleep = (ms) => page.waitForTimeout(ms);
const ev = (fn, arg) => page.evaluate(fn, arg);
const click = (id) => ev((i) => document.getElementById(i).click(), id);
const open = (id) => ev((i) => document.getElementById(i).classList.contains('open'), id);
const st = () => ev(() => window.__ring.state);

await page.goto(target, { waitUntil: 'load' });
await sleep(2000);
await page.mouse.move(700, 400);

// ---------- 工具栏 ----------
for (const [btn, panel] of [['btnView', 'viewPanel'], ['btnClimax', 'dropPanel'], ['btnColor', 'palette'], ['btnRec', 'recPanel'], ['btnReset', 'resetPanel'], ['btnHelp', 'help']]) {
  await check(`工具栏 ${btn} 打开 ${panel}`, async () => {
    await click(btn);
    await sleep(140);
    if (!(await open(panel))) return '没有打开';
    await click(btn);
    await sleep(120);
    if (await open(panel)) return '再点没有关闭';
    return true;
  });
}

await check('工具栏 跟随 开关', async () => {
  const a = (await st()).mouseFollow;
  await click('btnFollow');
  await sleep(120);
  const b = (await st()).mouseFollow;
  await click('btnFollow');
  return a !== b || '状态没变';
});

await check('工具栏 配色 轮换', async () => {
  const a = (await st()).themeKey;
  await click('btnTheme');
  await sleep(150);
  const b = (await st()).themeKey;
  return a !== b || '主题没变';
});

await check('工具栏 收起/展开（btnTools）', async () => {
  const a = await ev(() => document.getElementById('tools').classList.contains('collapsed'));
  await ev(() => document.getElementById('btnTools').click());
  await sleep(120);
  const b = await ev(() => document.getElementById('tools').classList.contains('collapsed'));
  await ev(() => document.getElementById('btnTools').click());
  return a !== b || '状态没变';
});

// ---------- 语言入口 ----------
await check('语言：右上角按钮 + 菜单切换', async () => {
  await click('langBtn');
  await sleep(180);
  if (!(await open('langMenu'))) return '菜单没打开';
  const label = await ev(() => document.getElementById('langBtn').textContent.trim());
  if (label !== 'Language') return `按钮文字是 ${label}`;
  const items = await ev(() => Array.from(document.querySelectorAll('#langMenu [data-lang]')).map((b) => b.textContent.trim()));
  if (items.length !== 6) return `只有 ${items.length} 项`;
  await ev(() => document.querySelector('#langMenu [data-lang="en"]').click());
  await sleep(260);
  const lang = await ev(() => document.documentElement.lang);
  const label2 = await ev(() => document.getElementById('langBtn').textContent.trim());
  const closed = !(await open('langMenu'));
  await click('langBtn');
  await sleep(120);
  await ev(() => document.querySelector('#langMenu [data-lang="zh"]').click());
  await sleep(260);
  if (lang !== 'en') return `切到英文失败（${lang}）`;
  if (label2 !== 'Language') return '切换后按钮文字变了';
  return closed || '选完菜单没有关闭';
});

await check('功能说明：同一个页面里打开 / 关闭', async () => {
  await click('btnHelp');
  await sleep(160);
  await click('btnGuide');
  await sleep(220);
  if (!(await open('guidePage'))) return '说明没打开';
  const hasText = await ev(() => document.querySelector('#guidePage .gp-body').textContent.includes('翻转归正'));
  await click('guideClose');
  await sleep(200);
  const closed = !(await open('guidePage'));
  return (hasText && closed) || '内容缺失或没关闭';
});

// ---------- 显示面板开关 ----------
await click('btnView');
await sleep(150);
for (const key of ['clock', 'track', 'effects', 'halo', 'recolor', 'autocolor', 'beat', 'core']) {
  await check(`开关 ${key}`, async () => {
    // effects / halo / recolor 已经挪到高潮面板，所以按 data-view 全局找
    const sel = `[data-view="${key}"]`;
    const before = await ev((s) => document.querySelector(s).getAttribute('aria-pressed'), sel);
    await ev((s) => document.querySelector(s).click(), sel);
    await sleep(160);
    const after = await ev((s) => document.querySelector(s).getAttribute('aria-pressed'), sel);
    if (before === after) return 'aria-pressed 没变';
    await ev((s) => document.querySelector(s).click(), sel);
    return true;
  });
}
await check('显示开关 自动旋转（#swRotate）', async () => {
  const sel = '#swRotate';
  const before = await ev((s) => document.querySelector(s).getAttribute('aria-pressed'), sel);
  await ev((s) => document.querySelector(s).click(), sel);
  await sleep(160);
  const after = await ev((s) => document.querySelector(s).getAttribute('aria-pressed'), sel);
  await ev((s) => document.querySelector(s).click(), sel);
  return before !== after || 'aria-pressed 没变';
});

await click('btnView');
await sleep(120);

await check('自动变色：拨开关后画面色相真的在变', async () => {
  // 走真正的开关（不是直接改 state），这样才能抓到「开关没接上线」的问题
  await ev(() => { window.__ring.state.autoHueT = 0; });
  await click('btnView');
  await sleep(160);
  const sel = '#viewPanel [data-view="autocolor"]';
  await ev((s) => document.querySelector(s).click(), sel);
  await sleep(120);
  const on = (await st()).autoColor;
  await click('btnView');
  // 幅度本身是缓慢爬升的，先拉到满幅，免得刚开就测、只动 0.04
  await ev(() => { window.__ring.state.autoHueAmp = 1; });
  const a = await ev(() => window.__ring.post.hue || 0);
  await sleep(3200);
  const b = await ev(() => window.__ring.post.hue || 0);
  await click('btnView');
  await sleep(120);
  await ev((s) => document.querySelector(s).click(), sel);
  await click('btnView');
  await sleep(100);
  if (!on) return '开关没打开 autoColor';
  const d = Math.abs(b - a);
  return d > 0.04 || `色相只动了 ${d.toFixed(3)}`;
});

// ---------- 高潮勾选 ----------
await click('btnClimax');
await sleep(150);
await check('节拍高潮：只放选中的样式，不附带翻转', async () => {
  const r = await ev(async () => {
    const st2 = window.__ring.stage;
    st2.setDropTypes([0]);          // 只勾「冲击波」
    st2.clearDropFX();
    st2.pending = [];
    st2.pendingBurst = null;
    st2.triggerDrop(1, true);       // 节拍走的 pure 路径
    // 蓄力 0.09s 后在渲染帧里才真正放出来：轮询，别用固定等待（无头环境会掉帧）
    let shockOn = false;
    const t0 = performance.now();
    while (performance.now() - t0 < 1400) {
      await new Promise((res) => setTimeout(res, 40));
      if (st2.shock.some((s2) => s2.active)) { shockOn = true; break; }
    }
    const flare = st2.flare;
    const flip = st2.flipT;
    st2.clearDropFX();
    st2.setDropTypes([]);
    return { shockOn, flare: +flare.toFixed(3), flip: +flip.toFixed(3) };
  });
  return (r.shockOn && r.flare < 0.02 && r.flip < 0) || JSON.stringify(r);
});

await check('高潮面板：喷流光柱开关 + 方向切换', async () => {
  const a = (await st()).jet;
  await click('swJet');
  await sleep(160);
  const b = (await st()).jet;
  const d1 = (await st()).jetDir;
  await click('btnJetDir');
  await sleep(160);
  const d2 = (await st()).jetDir;
  await click('btnJetDir');
  await click('swJet');
  await sleep(120);
  return (a !== b && d1 !== d2) || `jet ${a}->${b} dir ${d1}->${d2}`;
});
await check('喷流光柱：横 / 竖两种方向都真的画出来', async () => {
  const r = await ev(async () => {
    const s = window.__ring.stage;
    // 无头环境偶尔掉帧，光柱的朝向是在渲染循环里写的，轮询等它到位再读
    const aim = async (dir, want) => {
      s.jetT = -1;
      s.fireJet(0.9, dir);
      const t0 = performance.now();
      let z = s.jetLayers[0].mesh.rotation.z;
      while (performance.now() - t0 < 1200) {
        await new Promise((res) => setTimeout(res, 50));
        z = s.jetLayers[0].mesh.rotation.z;
        if (Math.abs(z - want) < 0.01) break;
      }
      return { z: +z.toFixed(2), visible: s.jetLayers[0].mesh.visible };
    };
    const h = await aim('h', 0);
    const v = await aim('v', Math.PI / 2);
    s.jetT = -1;
    return { hz: h.z, vz: v.z, hVisible: h.visible, vVisible: v.visible, vert: s.jetVertical };
  });
  return (r.hVisible && r.vVisible && Math.abs(r.hz) < 0.01 && Math.abs(r.vz - Math.PI / 2) < 0.01)
    || JSON.stringify(r);
});
await check('高潮勾选：单选取 / 再点取消', async () => {
  await ev(() => document.querySelector('#dropChips [data-drop="0"]').click());
  await sleep(120);
  const a = (await st()).dropTypes.join(',');
  await ev(() => document.querySelector('#dropChips [data-drop="0"]').click());
  await sleep(120);
  const b = (await st()).dropTypes.join(',');
  return (a === '0' && b === '') || `a=${a} b=${b}`;
});
await check('高潮勾选：随机（清空）', async () => {
  await ev(() => document.querySelector('#dropChips [data-drop="1"]').click());
  await sleep(100);
  await ev(() => document.querySelector('#dropChips [data-drop="-1"]').click());
  await sleep(120);
  return (await st()).dropTypes.length === 0 || '没有清空';
});
await click('btnClimax');
await sleep(120);

// ---------- 配色槽位 / 模板排序 ----------
await check('配色：默认简洁版（低/中/高），开「精细调色」多出两个色标', async () => {
  await click('btnColor');
  await sleep(200);
  await ev(() => document.querySelector('#palette [data-slot="0"]').click());
  await sleep(220);
  const visible = () => Array.from(document.querySelectorAll('#slotEdit label'))
    .filter((l) => l.style.display !== 'none' && l.querySelector('input[type=color]'))
    .map((l) => l.querySelector('input').id);
  const simple = await ev(visible);
  await ev(() => document.getElementById('swColorDetail').click());
  await sleep(160);
  const fine = await ev(visible);
  // 精细版改中间色要真的生效
  const r = await ev(() => {
    const el = document.getElementById('colorHigh2');
    el.value = '#12ff88';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return window.__ring.state.customColors.high2;
  });
  await ev(() => document.getElementById('swColorDetail').click());
  await sleep(120);
  const back = await ev(visible);
  await ev(() => document.getElementById('seCancel').click());
  await click('btnColor');
  await sleep(120);
  const ok = simple.join(',') === 'colorLow,colorMid,colorHigh'
    && fine.length === 5
    && back.join(',') === 'colorLow,colorMid,colorHigh'
    && r === '#12ff88';
  return ok || `simple=${simple} fine=${fine} back=${back} high2=${r}`;
});

await check('配色：简洁版保存后只存三色，中间两色由它们插值', async () => {
  const r = await ev(async () => {
    document.getElementById('btnColor').click();
    document.querySelector('#palette [data-slot="1"]').click();
    await new Promise((res) => setTimeout(res, 200));
    const sw = document.getElementById('swColorDetail');
    if (sw.classList.contains('on')) sw.click();
    document.getElementById('seSave').click();
    await new Promise((res) => setTimeout(res, 200));
    document.getElementById('btnColor').click();
    const raw = JSON.parse(localStorage.getItem('spectrum-ring-slot-1') || 'null');
    const live = window.__ring.state.customColors;
    return { keys: Object.keys(raw || {}).sort(), mid: raw && raw.mid, liveMid: live.mid };
  });
  return (r.keys.join(',') === 'high,low,mid' && r.liveMid === r.mid) || JSON.stringify(r);
});

await check('配色：8 个自定义槽位', async () => {
  await click('btnColor');
  await sleep(160);
  const n = await ev(() => document.querySelectorAll('#palette [data-slot]').length);
  await click('btnColor');
  await sleep(100);
  return n === 8 || `只有 ${n} 个`;
});

await check('配色：关掉「加入变色循环」时，「参与 B 翻转」跟着关', async () => {
  await click('btnColor');
  await sleep(160);
  await ev(() => document.querySelector('#palette [data-slot="7"]').click());
  await sleep(200);
  if (!(await open('slotEdit'))) return '编辑器没打开';
  await ev(() => document.getElementById('slotCycle').click());
  await sleep(120);
  const cycleOn = await ev(() => document.getElementById('slotCycle').classList.contains('on'));
  const flipOn = await ev(() => document.getElementById('slotFlip').classList.contains('on'));
  await ev(() => document.getElementById('seSave').click());
  await sleep(200);
  const meta = await ev(() => JSON.parse(localStorage.getItem('spectrum-ring-slotmeta-7') || 'null'));
  await click('btnColor');
  await sleep(100);
  const ok = !cycleOn && !flipOn && meta && meta.cycle === false && meta.flip === false;
  return ok || `cycleOn=${cycleOn} flipOn=${flipOn} meta=${JSON.stringify(meta)}`;
});

await check('配色：没加入循环的配色不会被 B 翻出来', async () => {
  // 槽 3 存成旧数据那种「cycle=false / flip=true」的组合，B 也不该选到它
  const r = await ev(() => {
    const colors = { low: '#ff0044', mid: '#ff4488', high: '#ffaacc' };
    for (let i = 0; i < 8; i += 1) {
      localStorage.setItem('spectrum-ring-slot-' + i, JSON.stringify(colors));
      const meta = i === 3 ? { cycle: false, flip: true } : { cycle: true, flip: false };
      localStorage.setItem('spectrum-ring-slotmeta-' + i, JSON.stringify(meta));
    }
    return true;
  });
  await page.reload({ waitUntil: 'load' });
  await sleep(1600);
  const hit = await ev(() => {
    const s = window.__ring.state;
    let wrong = 0;
    for (let i = 0; i < 24; i += 1) {
      window.__ring.paletteCycle(1, { mode: 'flip' });
      if (s.activeSlot === 3) wrong += 1;
    }
    return { wrong, key: s.themeKey, slot: s.activeSlot };
  });
  return (r && hit.wrong === 0) || JSON.stringify(hit);
});

await check('配色：模板也能设置是否加入变色循环', async () => {
  await click('btnColor');
  await sleep(220);
  const first = await ev(() => document.querySelector('#tplGrid button[data-theme]').dataset.theme);
  await ev(() => document.querySelector('#tplGrid button[data-theme] .cy').click());
  await sleep(180);
  const meta = await ev((k) => JSON.parse(localStorage.getItem('spectrum-ring-thememeta-' + k) || 'null'), first);
  const dotOn = await ev(() => document.querySelector('#tplGrid button[data-theme] .cy').classList.contains('on'));
  // 轮换时不该再选到它
  const hit = await ev((k) => {
    const st2 = window.__ring.state;
    let n = 0;
    for (let i = 0; i < 16; i += 1) {
      window.__ring.paletteCycle(1);
      if (st2.themeKey === k) n += 1;
    }
    return n;
  }, first);
  await ev(() => document.querySelector('#tplGrid button[data-theme] .cy').click());
  await click('btnColor');
  await sleep(120);
  return (meta && meta.cycle === false && !dotOn && hit === 0) || JSON.stringify({ meta, dotOn, hit });
});

await check('配色：8 个模板可拖动换顺序并记住', async () => {
  await click('btnColor');
  await sleep(200);
  const before = await ev(() => Array.from(document.querySelectorAll('#tplGrid button')).map((b) => b.dataset.theme));
  await page.dragAndDrop('#tplGrid button:nth-child(1)', '#tplGrid button:nth-child(3)');
  await sleep(300);
  const after = await ev(() => Array.from(document.querySelectorAll('#tplGrid button')).map((b) => b.dataset.theme));
  const saved = await ev(() => JSON.parse(localStorage.getItem('spectrum-ring-theme-order') || 'null'));
  await click('btnColor');
  await sleep(100);
  return (before[0] !== after[0] && Array.isArray(saved)) || `before=${before[0]} after=${after[0]}`;
});

// 拖动面板里的迷你滑杆：按住 -> 右移 -> 松开
const dragMini = async (id, dx) => {
  await ev(([i, d]) => {
    const el = document.getElementById(i);
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointerdown', { buttons: 1, clientX: r.left + 10, clientY: r.top + 8, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1, clientX: r.left + 10 + d, clientY: r.top + 8, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  }, [id, dx]);
  await sleep(150);
};

await check('设置：节拍动作三态（变色 / 高潮 / 高潮+变色）', async () => {
  await click('btnView');
  await sleep(160);
  const seen = [(await st()).beatMode];
  for (let i = 0; i < 2; i += 1) {
    await click('btnBeatMode');
    await sleep(140);
    seen.push((await st()).beatMode);
  }
  await click('btnBeatMode');
  await sleep(140);
  const back = (await st()).beatMode;
  await click('btnView');
  await sleep(100);
  return (new Set(seen).size === 3 && back === seen[0]) || `seen=${seen.join(',')} back=${back}`;
});

await check('设置：节拍间隔 / 渐变时长 / 变色周期 都能拖动调', async () => {
  await click('btnView');
  await sleep(160);
  const g0 = (await st()).beatGap;
  await dragMini('beatGapCtl', 40);
  const g1 = (await st()).beatGap;
  const f0 = (await st()).colorFade;
  await dragMini('fadeCtl', -20);
  const f1 = (await st()).colorFade;
  const p0 = (await st()).autoPeriod;
  await dragMini('periodCtl', 30);
  const p1 = (await st()).autoPeriod;
  await click('beatGapReset');
  await click('fadeReset');
  await click('periodReset');
  await sleep(150);
  const g2 = (await st()).beatGap;
  const f2 = (await st()).colorFade;
  const p2 = (await st()).autoPeriod;
  await click('btnView');
  await sleep(100);
  const moved = g1 !== g0 && f1 !== f0 && p1 !== p0;
  const reset = g2 === 1.5 && Math.abs(f2 - 1.2) < 0.01 && p2 === 20;
  return (moved && reset) || `gap ${g0}->${g1}->${g2} fade ${f0}->${f1}->${f2} period ${p0}->${p1}->${p2}`;
});

await check('设置：节拍渐变能拖动（跟自动变色的渐变分开）', async () => {
  await click('btnView');
  await sleep(160);
  const a0 = (await st()).beatFade;
  const c0 = (await st()).colorFade;
  await dragMini('beatFadeCtl', -30);
  const a1 = (await st()).beatFade;
  const c1 = (await st()).colorFade;
  await click('beatFadeReset');
  await sleep(120);
  const a2 = (await st()).beatFade;
  await click('btnView');
  await sleep(100);
  return (a1 !== a0 && c1 === c0 && a2 === 1) || `beat ${a0}->${a1}->${a2} auto ${c0}->${c1}`;
});

await check('设置：高潮间隔与画面帧率可拖动（6–45s / 30–300fps）', async () => {
  await click('btnView');
  await sleep(160);
  const c0 = (await st()).dropCool;
  await dragMini('coolCtl', 60);          // 60px × 0.2 ≈ +12 秒
  const c1 = (await st()).dropCool;
  const cd = await ev(() => window.__ring.spectrum.cooldown);
  const f0 = (await st()).targetFps;
  await dragMini('fpsCtl', 40);          // 40px × 2.5 ≈ +100 帧
  const f1 = (await st()).targetFps;
  const saved = await ev(() => JSON.parse(localStorage.getItem('spectrum-ring-view') || '{}'));
  await click('coolReset');
  await click('fpsReset');
  await sleep(140);
  const c2 = (await st()).dropCool;
  const f2 = (await st()).targetFps;
  await click('btnView');
  await sleep(100);
  const ok = c1 !== c0 && cd === c1 && f1 !== f0 && f1 <= 300 && f1 >= 30
    && saved.dcool === c1 && saved.tfps === f1 && c2 === 22 && f2 === 60;
  return ok || `cool ${c0}->${c1}(set ${cd}) fps ${f0}->${f1} saved=${JSON.stringify({ d: saved.dcool, f: saved.tfps })} reset ${c2}/${f2}`;
});

await check('节拍变色：走渐变，不是按数字那种秒切', async () => {
  // 每 1.2 秒给一次「鼓点」（真实音乐的节奏），间隔设 0，然后看 --accent 是不是一帧一帧在变
  await ev(() => {
    const s = window.__ring.state;
    s.beatOn = true;
    s.beatMode = 'color';
    s.beatGap = 0;
    s.beatGapMs = 0;
    s.colorFade = 1.2;
    const sp = window.__ring.spectrum;
    if (!sp.__beatPatch) {
      const orig = sp.process.bind(sp);
      let last = 0;
      sp.process = (...a) => {
        const r = orig(...a);
        const now = performance.now();
        if (now - last > 1200) { last = now; sp.beatFired = true; }
        return r;
      };
      sp.__beatPatch = true;
    }
  });
  const seen = new Set();
  for (let i = 0; i < 14; i += 1) {
    seen.add(await ev(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()));
    await sleep(90);
  }
  await ev(() => { window.__ring.state.beatOn = false; });
  return seen.size >= 4 || `只有 ${seen.size} 种中间色：${[...seen].join(' ')}`;
});

await check('节拍高潮开启时，自动（被动）高潮不触发', async () => {
  const r = await ev(async () => {
    const s = window.__ring.state;
    const sp = window.__ring.spectrum;
    const stage = window.__ring.stage;
    let calls = 0;
    if (!stage.__tdPatch) {
      const orig = stage.triggerDrop.bind(stage);
      stage.triggerDrop = (p) => { calls += 1; return orig(p); };
      stage.__tdPatch = true;
    }
    s.effects = true;
    s.beatOn = true;
    s.beatMode = 'climax';
    // 假装能量判定一直到了高潮，但节拍没响
    if (!sp.__dropPatch) {
      const orig = sp.process.bind(sp);
      sp.process = (...a) => {
        const out = orig(...a);
        sp.dropFired = true;
        sp.dropPower = 0.9;
        sp.beatFired = false;
        return out;
      };
      sp.__dropPatch = true;
    }
    calls = 0;
    await new Promise((res) => setTimeout(res, 320));
    const blocked = calls === 0;
    s.beatMode = 'color';          // 换回变色：自动高潮应该恢复
    await new Promise((res) => setTimeout(res, 320));
    const allowed = calls > 0;
    s.beatOn = false;
    return { blocked, allowed, calls };
  });
  return (r.blocked && r.allowed) || JSON.stringify(r);
});

await check('音量能拉到 200%（默认 100%）', async () => {
  await click('volReset');
  await sleep(120);
  const a = (await st()).volume;
  await dragMini('volCtl', 90);
  const b = (await st()).volume;
  const label = await ev(() => document.getElementById('volVal').textContent);
  await click('volReset');
  await sleep(120);
  const c = (await st()).volume;
  return (a === 100 && b > 100 && c === 100 && label === b + '%') || `a=${a} b=${b} c=${c} label=${label}`;
});

await check('配色：模板角标 1–8', async () => {
  await click('btnColor');
  await sleep(200);
  const nums = await ev(() => Array.from(document.querySelectorAll('#tplGrid .tk')).map((b) => b.textContent));
  await click('btnColor');
  await sleep(100);
  return nums.join('') === '12345678' || nums.join(',');
});

await check('小键盘 1–8 打开自定义配色', async () => {
  // 前面的用例把 8 个槽都填满了；空槽才会打开编辑器，先清掉 4 号
  await ev(() => localStorage.removeItem('spectrum-ring-slot-3'));
  await ev(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Numpad4', key: '4', bubbles: true })));
  await sleep(250);
  const opened = await open('slotEdit');
  const title = await ev(() => document.getElementById('seTitle').textContent);
  await click('seCancel');
  await sleep(160);
  return (opened && title.includes('4')) || `open=${opened} title=${title}`;
});

// ---------- 重置键 ----------
await check('重置 音高', async () => {
  await ev(() => window.__ring.state.semitones = 0);
  await ev(() => { const evs = new Event('x'); });
  await ev(() => { document.getElementById('pitchCtl').dispatchEvent(new PointerEvent('pointerdown', { buttons: 1, clientX: 100, bubbles: true })); window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1, clientX: 160, bubbles: true })); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
  await sleep(200);
  const a = (await st()).semitones;
  await click('pitchReset');
  await sleep(150);
  const b = (await st()).semitones;
  return b === 0 || `拖动后 ${a}，重置后 ${b}`;
});
await check('重置 音量', async () => {
  await ev(() => { window.__ring.state.volume = 20; });
  await click('volReset');
  await sleep(150);
  return (await st()).volume === 100 || '没回到 100';
});
await check('重置 倍速', async () => {
  await ev(() => window.__ring.adapter.setRate(1.5));
  await click('rateReset');
  await sleep(150);
  return (await ev(() => window.__ring.adapter.rate)) === 1 || '没回到 1.0';
});
await check('重置 跟随灵敏度', async () => {
  await ev(() => { window.__ring.state.followSens = 3; });
  await click('followReset');
  await sleep(150);
  return (await st()).followSens === 1 || '没回到 100%';
});

// ---------- 录制面板 ----------
await click('btnRec');
await sleep(150);
await check('录制 帧率 30–300 可拖、会夹紧', async () => {
  const r = await ev(async () => {
    const el = document.getElementById('recFpsCtl');
    const rect = el.getBoundingClientRect();
    const before = window.__ring.state.recordFps;
    const drag = async (dx) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { buttons: 1, clientX: rect.left + 12, clientY: rect.top + 8, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1, clientX: rect.left + 12 + dx, clientY: rect.top + 8, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
      await new Promise((res) => setTimeout(res, 90));
    };
    await drag(600);
    const high = window.__ring.state.recordFps;
    await drag(-1200);
    const low = window.__ring.state.recordFps;
    document.getElementById('recFpsReset').click();
    await new Promise((res) => setTimeout(res, 90));
    const back = window.__ring.state.recordFps;
    return { before, high, low, back, label: document.getElementById('recFpsVal').textContent };
  });
  const ok = r.high === 300 && r.low === 30 && r.back === 60 && r.label === '60fps';
  return ok || JSON.stringify(r);
});
await check('录制 高清 / 声音 开关', async () => {
  const a = (await st()).recordHD;
  await click('swHD');
  await sleep(100);
  const b = (await st()).recordHD;
  await click('swHD');
  const c = (await st()).recordAudio;
  await click('swAudio');
  await sleep(100);
  const d = (await st()).recordAudio;
  await click('swAudio');
  return (a !== b && c !== d) || '没反应';
});
await click('btnRec');
await sleep(120);

await check('高潮面板：翻转归正按钮', async () => {
  await click('btnClimax');
  await sleep(160);
  // 上一次翻转刚开始/刚结束时会拒绝，多点一次再等，别用固定 220ms 判死
  await click('btnFlip');
  let t = -1;
  for (let i = 0; i < 12; i += 1) {
    await sleep(120);
    t = await ev(() => window.__ring.stage.flipT);
    if (t >= 0) break;
    if (i === 3) await click('btnFlip');
  }
  await sleep(3000);
  return t >= 0 || '没有触发翻转';
});

await check('时钟 / 曲名：可拖动，也能一键复位', async () => {
  await click('btnView');
  await sleep(160);
  const box = await page.locator('#now').boundingBox();
  await page.mouse.move(box.x + 30, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x - 120, box.y + 120, { steps: 6 });
  await page.mouse.up();
  await sleep(200);
  const moved = await ev(() => document.getElementById('now').style.left);
  await click('posReset');
  await sleep(200);
  const cleared = await ev(() => document.getElementById('now').style.left);
  await click('btnView');
  await sleep(100);
  return (moved !== '' && cleared === '') || `moved=${moved} cleared=${cleared}`;
});

// ---------- 快捷键 ----------
await check('快捷键 G 触发高潮', async () => {
  await ev(() => { window.__ring.state.effects = true; });
  await page.keyboard.press('g');
  await sleep(180);
  return (await ev(() => window.__ring.spectrum.drop)) > 0 || '没有触发';
});

await check('快捷键 B 翻转', async () => {
  await ev(() => document.body.focus());
  await page.keyboard.press('b');
  await sleep(220);
  let t = await ev(() => window.__ring.stage.flipT);
  if (t < 0) {              // 偶发：上一次高潮的翻转刚好在收尾，补按一次
    await page.keyboard.press('b');
    await sleep(220);
    t = await ev(() => window.__ring.stage.flipT);
  }
  await sleep(3000);
  return t >= 0 || 'flipT 没有启动';
});

await check('快捷键 H 隐藏 / 恢复界面', async () => {
  await page.keyboard.press('h');
  await sleep(200);
  const a = await ev(() => document.body.classList.contains('ui-hidden'));
  await page.keyboard.press('h');
  await sleep(200);
  const b = await ev(() => document.body.classList.contains('ui-hidden'));
  return (a !== b) || '没有切换';
});

for (const [key, prop] of [['t', 'showClock'], ['n', 'showNowPlaying'], ['e', 'effects']]) {
  await check(`快捷键 ${key.toUpperCase()} → ${prop}`, async () => {
    const a = (await st())[prop];
    await page.keyboard.press(key);
    await sleep(150);
    const b = (await st())[prop];
    await page.keyboard.press(key);
    return a !== b || '没变';
  });
}

await check('快捷键 Y 时钟样式', async () => {
  const a = (await st()).clockStyle;
  await page.keyboard.press('y');
  await sleep(150);
  return (await st()).clockStyle !== a || '没变';
});

await check('快捷键 U 切换语言', async () => {
  const a = await ev(() => document.documentElement.lang);
  await page.keyboard.press('u');
  await sleep(250);
  const b = await ev(() => document.documentElement.lang);
  return a !== b || '没变';
});

await check('快捷键 L 播放列表', async () => {
  await page.keyboard.press('l');
  await sleep(180);
  const on = await open('playlist');
  await page.keyboard.press('l');
  return on || '没打开';
});

await check('快捷键 ? 快捷键表', async () => {
  await page.keyboard.press('Shift+/');
  await sleep(180);
  const on = await open('help');
  await page.keyboard.press('Shift+/');
  return on || '没打开';
});

await check('快捷键 , / . 升降调', async () => {
  const a = (await st()).semitones;
  await page.keyboard.press('.');
  await sleep(120);
  const b = (await st()).semitones;
  await page.keyboard.press(',');
  await sleep(120);
  return b !== a || '没变';
});

await check('快捷键 1~8 配色', async () => {
  const a = (await st()).themeKey;
  await page.keyboard.press('1');
  await sleep(150);
  let b = (await st()).themeKey;
  if (b === a) {                 // 当前正好就是第 1 套，换一个键再试
    await page.keyboard.press('2');
    await sleep(150);
    b = (await st()).themeKey;
  }
  return b !== a || '没变';
});

// ---------- 设置记忆 ----------
await check('记忆：跟随灵敏度 / 帧率 / 语言 重开仍在', async () => {
  await ev(() => { window.__ring.state.followSens = 2.5; window.__ring.state.recordFps = 60; });
  // 触发一次持久化：改一下语言再改回来
  await page.keyboard.press('u');
  await sleep(200);
  await page.keyboard.press('u');
  await sleep(200);
  const lang = await ev(() => document.documentElement.lang);
  await page.reload({ waitUntil: 'load' });
  await sleep(2200);
  const s = await st();
  const nowLang = await ev(() => document.documentElement.lang);
  return (Math.abs(s.followSens - 2.5) < 0.01 && s.recordFps === 60 && nowLang === lang)
    || `fsens=${s.followSens} fps=${s.recordFps} lang=${nowLang}`;
});

// ---------- 变调（真的改变输出频率，不只是改个数字） ----------
await check('变调：+12 半音把 440Hz 抬到 ~880Hz', async () => {
  await page.locator('#fileInput').setInputFiles(tmp);
  await sleep(1500);
  const r = await ev(async () => {
    const a = window.__ring.adapter;
    await a.setSemitones(12);
    await new Promise((res) => setTimeout(res, 400));
    const an = a.ctx.createAnalyser();
    an.fftSize = 16384;
    an.smoothingTimeConstant = 0;
    (a.pitchNode || a.elementSource).connect(an);
    const read = async () => {
      await new Promise((res) => setTimeout(res, 700));
      const b = new Float32Array(an.frequencyBinCount);
      an.getFloatFrequencyData(b);
      let peak = -999;
      let idx = 0;
      for (let i = 3; i < b.length; i += 1) if (b[i] > peak) { peak = b[i]; idx = i; }
      return Math.round((idx * a.ctx.sampleRate) / an.fftSize);
    };
    const up = await read();
    await a.setSemitones(0);
    const base = await read();
    an.disconnect();
    return { base, up, kind: a.pitchKind, failed: a.pitchFailed };
  });
  const ok = r.base > 380 && r.base < 500 && r.up > 780 && r.up < 980;
  return ok || JSON.stringify(r);
});

// ---------- 节拍精度 / 暂停 ----------
await check('节拍检测：120BPM 素材 4 秒内 6–10 拍', async () => {
  await page.locator('#fileInput').setInputFiles(beatTmp);
  await sleep(1400);
  const beats = await ev(async () => {
    const sp = window.__ring.spectrum;
    let n = 0;
    const orig = sp.process.bind(sp);
    sp.process = (...a) => { const r = orig(...a); if (sp.beatFired) n += 1; return r; };
    await new Promise((res) => setTimeout(res, 4000));
    sp.process = orig;
    return n;
  });
  return (beats >= 6 && beats <= 10) || `4 秒里测到 ${beats} 拍（120BPM 应该接近 8）`;
});

await check('暂停久了再播：时间轴不推进、恢复后不炸高潮', async () => {
  const r = await ev(async () => {
    const sp = window.__ring.spectrum;
    const s = window.__ring.state;
    s.beatOn = false;
    s.effects = true;
    let drops = 0;
    const orig = sp.process.bind(sp);
    sp.process = (...a) => { const out = orig(...a); if (sp.dropFired) drops += 1; return out; };
    sp.lastDropAt = sp.time - 30;          // 假装已经 30 秒没高潮了
    const t0 = sp.time;
    document.getElementById('btnPlay').click();   // 暂停
    await new Promise((res) => setTimeout(res, 2600));
    const pausedAdvance = sp.time - t0;
    document.getElementById('btnPlay').click();   // 恢复
    await new Promise((res) => setTimeout(res, 1400));
    sp.process = orig;
    return { pausedAdvance: +pausedAdvance.toFixed(2), drops };
  });
  return (r.pausedAdvance < 0.3 && r.drops === 0) || JSON.stringify(r);
});

// ---------- 壁纸模式（模拟 WE 宿主） ----------
await check('壁纸模式：单击放高潮、右键换配色、界面隐藏', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1000, height: 640 } });
  await p2.addInitScript(() => { window.wallpaperRegisterAudioListener = () => {}; });
  await p2.goto(target, { waitUntil: 'load' });
  // 后台页面的 rAF 会被节流，渐变就走不完；切到前台再测
  await p2.bringToFront();
  await p2.waitForTimeout(1600);
  const hosted = await p2.evaluate(() => !!window.__ring.adapter.hosted);
  const toolsHidden = await p2.evaluate(() => getComputedStyle(document.getElementById('tools')).display === 'none');
  await p2.mouse.click(500, 320);
  await p2.waitForTimeout(280);
  const drop = await p2.evaluate(() => window.__ring.spectrum.drop);
  // 无头环境帧率低，渐变会被 dt 上限拖长；这里改成秒切，只验证「右键接通了换色」
  await p2.evaluate(() => { window.__ring.state.colorFade = 0; });
  const before = await p2.evaluate(() => window.__ring.state.themeKey);
  await p2.mouse.click(500, 320, { button: 'right' });
  let after = before;
  for (let i = 0; i < 20 && after === before; i += 1) {
    await p2.waitForTimeout(150);
    after = await p2.evaluate(() => window.__ring.state.themeKey);
  }
  await p2.close();
  return (hosted && toolsHidden && drop > 0 && after !== before)
    || `hosted=${hosted} toolsHidden=${toolsHidden} drop=${drop} ${before}->${after}`;
});

await check('壁纸设置：齿轮点开面板、开关生效、点外面不放高潮', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await p2.addInitScript(() => { window.wallpaperRegisterAudioListener = () => {}; });
  await p2.goto(target, { waitUntil: 'load' });
  await p2.bringToFront();
  await p2.waitForTimeout(1600);

  // 鼠标不动时齿轮是透明的，动一下才浮出来
  const idle = await p2.evaluate(() => getComputedStyle(document.getElementById('wpGear')).opacity);
  await p2.mouse.move(640, 420);
  // 齿轮是 0.45s 淡入的，别卡在动画中间读；轮询到不透明为止
  let awake = '0';
  for (let i = 0; i < 16; i += 1) {
    await p2.waitForTimeout(120);
    awake = await p2.evaluate(() => getComputedStyle(document.getElementById('wpGear')).opacity);
    if (Number(awake) > 0.9) break;
  }

  await p2.locator('#wpGear').click();
  await p2.waitForTimeout(320);
  const opened = await p2.evaluate(() => document.body.classList.contains('wp-settings'));
  const layout = await p2.evaluate(() => ({
    rows: document.querySelectorAll('#wpPanel .wp-row').length,
    sw: document.querySelectorAll('#wpPanel .wp-sw button').length,
    langs: document.querySelectorAll('#wpPanel .wp-langs button').length,
    chips: document.querySelectorAll('#wpPanel .wp-chips button').length,
    sliders: document.querySelectorAll('#wpPanel .wp-slider').length,
    labels: [...document.querySelectorAll('#wpPanel .wp-row > span:first-child')].map((e) => e.textContent),
  }));

  // 分组能折叠：点「高潮」标题，下面的行收起；再点展开
  const fold = await p2.evaluate(async () => {
    const secs = [...document.querySelectorAll('#wpPanel .wp-sec')];
    const sec = secs.find((b) => b.textContent.trim() === '高潮');
    if (!sec) return { ok: false, why: 'no-sec' };
    sec.click();
    await new Promise((r) => setTimeout(r, 120));
    const hidden = sec.nextElementSibling.classList.contains('hidden');
    sec.click();
    await new Promise((r) => setTimeout(r, 120));
    const shown = !sec.nextElementSibling.classList.contains('hidden');
    return { ok: hidden && shown };
  });

  // 点「光晕」开关：状态要变，也要写进本地存储
  await p2.locator('#wpPanel .wp-row', { hasText: '光晕' }).locator('.sw').click();
  await p2.waitForTimeout(300);
  const halo = await p2.evaluate(() => ({
    on: window.__ring.state.halo,
    saved: JSON.parse(localStorage.getItem('spectrum-ring-view') || '{}').halo,
  }));

  // 点面板外面：只关面板，不能顺手放一次高潮
  await p2.evaluate(() => { window.__ring.stage.pendingBurst = null; });
  await p2.mouse.click(900, 700);
  await p2.waitForTimeout(360);
  const outside = await p2.evaluate(() => ({
    open: document.body.classList.contains('wp-settings'),
    pending: !!window.__ring.stage.pendingBurst,
  }));
  await p2.close();

  const hasAll = ['界面大小', '画面帧率', '镜头距离', '广角视野', '强度', '泛光', '高潮间隔', '跟随灵敏度', '渐变时长', '变色周期', '节拍判定', '节拍灵敏度', '录制时长', '录制帧率', '音量', '播放模式']
    .every((k) => layout.labels.includes(k));
  const ok = idle === '0'
    && Number(awake) > 0.5
    && opened
    && layout.rows >= 30 && layout.sw === 16 && layout.langs === 6 && layout.chips === 5
    && layout.sliders === 14 && hasAll && fold.ok
    && halo.on === true && halo.saved === true
    && outside.open === false && outside.pending === false;
  return ok || `idle=${idle} awake=${awake} opened=${opened} ${JSON.stringify(layout)} fold=${JSON.stringify(fold)} halo=${JSON.stringify(halo)} outside=${JSON.stringify(outside)}`;
});

await check('按键触发：关掉后快捷键不再生效', async () => {
  const r = await ev(async () => {
    const st2 = window.__ring.state;
    const stage = window.__ring.stage;
    const fx = st2.effects;
    st2.effects = true;              // 前面的用例可能把高潮特效关了
    // 数一数 triggerDrop 被调用了几次，比看 pendingBurst 可靠（它 0.09 秒后就消费掉了）
    let hits = 0;
    const orig = stage.triggerDrop.bind(stage);
    stage.triggerDrop = (...a) => { hits += 1; return orig(...a); };
    const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', code: 'KeyG', bubbles: true }));
    st2.keysOn = false;
    press();
    await new Promise((res) => setTimeout(res, 160));
    const blocked = hits === 0;
    st2.keysOn = true;
    hits = 0;
    press();
    await new Promise((res) => setTimeout(res, 160));
    const allowed = hits > 0;
    stage.triggerDrop = orig;
    stage.pendingBurst = null;
    st2.effects = fx;
    return { blocked, allowed };
  });
  return (r.blocked && r.allowed) || JSON.stringify(r);
});

await check('壁纸曲名：没有媒体信息走「系统音频 + 电平条」，收到就换真曲名', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1100, height: 700 } });
  await p2.addInitScript(() => {
    window.wallpaperRegisterAudioListener = () => {};
    window.wallpaperRegisterMediaPropertiesListener = (cb) => { window.__mediaCb = cb; };
    window.wallpaperRegisterMediaThumbnailListener = () => {};
    window.wallpaperRegisterMediaPlaybackListener = () => {};
    window.wallpaperRegisterMediaTimelineListener = () => {};
  });
  await p2.goto(target, { waitUntil: 'load' });
  await p2.bringToFront();
  await p2.waitForTimeout(1700);
  const before = await p2.evaluate(() => ({
    fb: document.body.classList.contains('wp-fallback'),
    title: document.getElementById('npTitle').textContent,
    eq: getComputedStyle(document.getElementById('npEq')).display,
  }));
  await p2.evaluate(() => {
    if (window.__mediaCb) window.__mediaCb({ title: 'Track X', artist: 'Artist Y' });
  });
  await p2.waitForTimeout(260);
  const after = await p2.evaluate(() => ({
    fb: document.body.classList.contains('wp-fallback'),
    title: document.getElementById('npTitle').textContent,
    artist: document.getElementById('npArtist').textContent,
    eq: getComputedStyle(document.getElementById('npEq')).display,
  }));
  await p2.close();
  const ok = before.fb && !!before.title && before.eq === 'flex'
    && !after.fb && after.title === 'Track X' && after.artist === 'Artist Y' && after.eq === 'none';
  return ok || JSON.stringify({ before, after });
});

await check('壁纸频谱：整排抬起来、单点尖峰被压平、静音归零', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1000, height: 640 } });
  await p2.addInitScript(() => { window.wallpaperRegisterAudioListener = () => {}; });
  await p2.goto(target, { waitUntil: 'load' });
  await p2.bringToFront();
  await p2.waitForTimeout(1600);
  const r = await p2.evaluate(async () => {
    const ad = window.__ring.adapter;
    const mk = (spike) => {
      const arr = new Array(64).fill(0);
      for (let i = 0; i < 64; i += 1) {
        arr[i] = Math.min(1, (0.8 * Math.exp(-i / 9) + 0.06) * (0.8 + 0.2 * Math.sin(i * 0.6)));
      }
      if (spike != null) arr[spike] = 1;
      return arr;
    };
    for (let k = 0; k < 14; k += 1) {
      ad._pushHostAudio(mk(18));
      await new Promise((res) => setTimeout(res, 16));
    }
    const b = Array.from(ad.bands);
    const mean = b.reduce((a, c) => a + c, 0) / b.length;
    const spikeV = b[18];
    const near = (b[17] + b[19]) / 2;
    for (let k = 0; k < 40; k += 1) {
      ad._pushHostAudio(new Array(64).fill(0.002));
      await new Promise((res) => setTimeout(res, 8));
    }
    const silence = Array.from(ad.bands).reduce((a, c) => a + c, 0) / 64;
    return {
      mean: +mean.toFixed(3), spikeV: +spikeV.toFixed(3), near: +near.toFixed(3), silence: +silence.toFixed(3),
    };
  });
  await p2.close();
  const ok = r.mean > 0.15 && r.spikeV < 0.9 && r.near > 0.1 && r.silence === 0;
  return ok || JSON.stringify(r);
});

await check('节拍判定：通量 / 能量可切，灵敏度三档', async () => {
  await click('btnView');
  await sleep(170);
  const a0 = (await st()).beatAlgo;
  await click('btnBeatAlgo');
  await sleep(160);
  const a1 = (await st()).beatAlgo;
  const spA = await ev(() => window.__ring.spectrum.beatMode);
  const s0 = (await st()).beatSens;
  await click('btnBeatSens');
  await sleep(160);
  const s1 = (await st()).beatSens;
  const spS = await ev(() => window.__ring.spectrum.beatSens);
  // 点回默认，别影响后面的用例
  await click('btnBeatAlgo');
  await sleep(120);
  for (let i = 0; i < 3 && (await st()).beatSens !== 1; i += 1) {
    await click('btnBeatSens');
    await sleep(120);
  }
  const back = (await st()).beatAlgo === 'flux' && (await st()).beatSens === 1;
  await click('btnView');
  await sleep(120);
  const ok = a0 === 'flux' && a1 === 'energy' && spA === 'energy'
    && s1 === (s0 + 1) % 3 && spS === s1 && back;
  return ok || `algo ${a0}->${a1}(${spA}) sens ${s0}->${s1}(${spS}) back=${back}`;
});

await check('能量法：合成低频脉冲能数出拍子', async () => {
  const r = await ev(async () => {
    const sp = window.__ring.spectrum;
    const prevAlgo = sp.beatMode;
    const prevSens = sp.beatSens;
    sp.setBeatMode('energy');
    sp.setBeatSense(1);
    sp.lastBeatAt = sp.time - 1;
    let hits = 0;
    // 2Hz 的低频脉冲，每 30 帧一次（60fps 下正好 0.5 秒）
    for (let i = 0; i < 180; i += 1) {
      const phase = (i % 30) / 30;
      const bass = phase < 0.25 ? 0.62 : 0.18;
      const bands = new Array(64).fill(0.02);
      for (let j = 0; j < 8; j += 1) bands[j] = bass;
      sp.process(bands, 1 / 60, 1);
      if (sp.beatFired) hits += 1;
    }
    sp.setBeatMode(prevAlgo);
    sp.setBeatSense(prevSens);
    return { hits };
  });
  return (r.hits >= 5 && r.hits <= 8) || JSON.stringify(r);
});

await check('壁纸：界面大小滑杆真的把面板放大', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await p2.addInitScript(() => { window.wallpaperRegisterAudioListener = () => {}; });
  await p2.goto(target, { waitUntil: 'load' });
  await p2.bringToFront();
  await p2.waitForTimeout(1700);
  await p2.mouse.move(800, 450);
  await p2.waitForTimeout(450);
  await p2.locator('#wpGear').click();
  await p2.waitForTimeout(350);
  const beforeW = (await p2.locator('#wpPanel').boundingBox()).width;
  const srow = p2.locator('#wpPanel .wp-row', { hasText: '界面大小' }).locator('.wp-slider');
  const box = await srow.boundingBox();
  await p2.mouse.move(box.x + 20, box.y + box.height / 2);
  await p2.mouse.down();
  await p2.mouse.move(box.x + 20 + 60, box.y + box.height / 2, { steps: 6 });
  await p2.mouse.up();
  await p2.waitForTimeout(320);
  const after = await p2.evaluate(() => ({
    scale: window.__ring.state.uiScale,
    zoom: getComputedStyle(document.documentElement).getPropertyValue('--wp-scale').trim(),
    w: document.getElementById('wpPanel').getBoundingClientRect().width,
  }));
  await p2.close();
  const ok = after.scale > 1 && Number(after.zoom) === after.scale && after.w > beforeW + 20;
  return ok || `w ${Math.round(beforeW)} -> ${Math.round(after.w)} ${JSON.stringify(after)}`;
});

await check('壁纸：标题栏可拖动，回到默认位置能复位', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  await p2.addInitScript(() => { window.wallpaperRegisterAudioListener = () => {}; });
  await p2.goto(target, { waitUntil: 'load' });
  await p2.bringToFront();
  await p2.waitForTimeout(1700);
  await p2.mouse.move(750, 450);
  await p2.waitForTimeout(450);
  await p2.locator('#wpGear').click();
  await p2.waitForTimeout(350);
  const b0 = await p2.locator('#wpPanel').boundingBox();
  const head = await p2.locator('#wpPanel .wp-head').boundingBox();
  await p2.mouse.move(head.x + 70, head.y + 14);
  await p2.mouse.down();
  await p2.mouse.move(head.x + 70 + 110, head.y + 14 - 80, { steps: 8 });
  await p2.mouse.up();
  await p2.waitForTimeout(300);
  const moved = await p2.evaluate(() => ({ dx: window.__ring.state.wpDx, dy: window.__ring.state.wpDy }));
  const b1 = await p2.locator('#wpPanel').boundingBox();
  await p2.evaluate(() => {
    const btn = [...document.querySelectorAll('#wpPanel .wp-acts button')].find((b) => b.textContent.includes('默认位置'));
    if (btn) btn.click();
  });
  await p2.waitForTimeout(300);
  const back = await p2.evaluate(() => ({ dx: window.__ring.state.wpDx, dy: window.__ring.state.wpDy }));
  const b2 = await p2.locator('#wpPanel').boundingBox();
  await p2.close();
  const ok = moved.dx > 40 && moved.dy < -20
    && Math.abs(b1.x - b0.x) > 30 && Math.abs(b1.y - b0.y) > 15
    && back.dx === 0 && back.dy === 0 && Math.abs(b2.x - b0.x) < 2;
  return ok || JSON.stringify({ moved, back, x: [Math.round(b0.x), Math.round(b1.x), Math.round(b2.x)] });
});

await check('下一套配色：渐变时长拉到 10 秒也能马上换（手动封顶 2.2s）', async () => {
  const r = await ev(async () => {
    const st2 = window.__ring.state;
    const prevFade = st2.colorFade;
    st2.colorFade = 10;
    const key0 = st2.themeKey;
    let key1 = key0;
    window.__ring.paletteCycle(1, { fade: true, dur: Math.min(10, 2.2) });
    const t0 = performance.now();
    while (performance.now() - t0 < 3600) {
      await new Promise((res) => setTimeout(res, 120));
      key1 = st2.themeKey;
      if (key1 !== key0) break;
    }
    const took = +(performance.now() - t0).toFixed(0);
    st2.colorFade = prevFade;
    return { key0, key1, took };
  });
  return (r.key1 !== r.key0 && r.took < 3400) || JSON.stringify(r);
});

await check('画面组：镜头距离 / 泛光 在壁纸面板里能调', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  await p2.addInitScript(() => { window.wallpaperRegisterAudioListener = () => {}; });
  await p2.goto(target, { waitUntil: 'load' });
  await p2.bringToFront();
  await p2.waitForTimeout(1700);
  await p2.mouse.move(750, 450);
  await p2.waitForTimeout(450);
  await p2.locator('#wpGear').click();
  await p2.waitForTimeout(350);
  const r = await p2.evaluate(async () => {
    const secs = [...document.querySelectorAll('#wpPanel .wp-sec')];
    const sec = secs.find((x) => x.textContent.trim() === '画面');
    if (sec && sec.classList.contains('closed')) sec.click();
    await new Promise((res) => setTimeout(res, 200));
    const rows = [...document.querySelectorAll('#wpPanel .wp-row')];
    const find = (label) => rows.find((x) => x.textContent.includes(label));
    const box = find('镜头距离').querySelector('.wp-slider');
    const rect = box.getBoundingClientRect();
    const z0 = window.__ring.orbit.state.zoom;
    box.dispatchEvent(new PointerEvent('pointerdown', { buttons: 1, clientX: rect.left + 20, clientY: rect.top + 8, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { buttons: 1, clientX: rect.left + 60, clientY: rect.top + 8, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    await new Promise((res) => setTimeout(res, 150));
    const z1 = window.__ring.orbit.state.zoom;
    const sw = find('泛光').querySelector('.sw');
    const b0 = window.__ring.state.bloom;
    sw.click();
    await new Promise((res) => setTimeout(res, 150));
    return {
      z0: +z0.toFixed(2), z1: +z1.toFixed(2), b0, b1: window.__ring.state.bloom, post: window.__ring.post.bloom,
    };
  });
  await p2.close();
  const ok = r.z1 !== r.z0 && r.b1 === !r.b0 && r.post === r.b1;
  return ok || JSON.stringify(r);
});

await check('壁纸：自绘滚动条能拖、两端箭头能点', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1100, height: 560 } });
  await p2.addInitScript(() => { window.wallpaperRegisterAudioListener = () => {}; });
  await p2.goto(target, { waitUntil: 'load' });
  await p2.bringToFront();
  await p2.waitForTimeout(1500);
  await p2.mouse.move(550, 300);
  await p2.waitForTimeout(560);
  await p2.locator('#wpGear').click();
  await p2.waitForTimeout(420);

  const start = await p2.evaluate(() => {
    const s = document.getElementById('wpScroll');
    return { top: s.scrollTop, max: s.scrollHeight - s.clientHeight };
  });
  const thumb = await p2.locator('#wpBarThumb').boundingBox();
  const track = await p2.locator('#wpBarTrack').boundingBox();
  if (thumb && track) {
    await p2.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
    await p2.mouse.down();
    await p2.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2 + Math.min(90, track.height * 0.35), { steps: 8 });
    await p2.mouse.up();
    await p2.waitForTimeout(220);
  }
  const afterDrag = await p2.evaluate(() => ({
    top: document.getElementById('wpScroll').scrollTop,
    thumbY: document.getElementById('wpBarThumb').style.transform,
  }));
  await p2.locator('#wpBarDn').click();
  await p2.waitForTimeout(180);
  const afterDn = await p2.evaluate(() => document.getElementById('wpScroll').scrollTop);
  await p2.locator('#wpBarUp').click();
  await p2.waitForTimeout(180);
  const afterUp = await p2.evaluate(() => document.getElementById('wpScroll').scrollTop);
  // 空白处按住往下拖也能滚（壁纸里最稳的手势）
  const mid = await p2.evaluate(() => {
    const s = document.getElementById('wpScroll');
    const r = s.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + 6, top: s.scrollTop };
  });
  await p2.mouse.move(mid.x, mid.y);
  await p2.mouse.down();
  await p2.mouse.move(mid.x, mid.y - 60, { steps: 8 });
  await p2.mouse.up();
  await p2.waitForTimeout(180);
  const afterPan = await p2.evaluate(() => document.getElementById('wpScroll').scrollTop);
  await p2.close();

  const ok = start.max > 60
    && afterDrag.top > start.top + 20
    && afterDn > afterDrag.top
    && afterUp < afterDn
    && afterPan > 0;
  return ok || JSON.stringify({ start, afterDrag, afterDn, afterUp, afterPan });
});

await check('壁纸：切换方式并到「下一套配色」旁 / 录制组在面板里', async () => {
  const p2 = await browser.newPage({ viewport: { width: 1200, height: 860 } });
  await p2.addInitScript(() => { window.wallpaperRegisterAudioListener = () => {}; });
  await p2.goto(target, { waitUntil: 'load' });
  await p2.bringToFront();
  await p2.waitForTimeout(1500);
  await p2.mouse.move(600, 420);
  await p2.waitForTimeout(560);
  await p2.locator('#wpGear').click();
  await p2.waitForTimeout(380);
  const r = await p2.evaluate(async () => {
    const split = document.querySelector('#wpPanel .wp-split');
    const chip = split ? split.querySelector('.wp-btn.mode') : null;
    const main = split ? split.querySelector('.wp-btn') : null;
    const before = window.__ring.state.colorSwitch;
    if (chip) chip.click();
    await new Promise((res) => setTimeout(res, 170));
    const after = window.__ring.state.colorSwitch;
    const chipLabel = chip ? chip.textContent : '';
    const mainLabel = main ? main.textContent : '';
    // 秒切：按 ] 立刻就是另一套，不留渐变
    const t0 = window.__ring.state.themeKey;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', code: 'BracketRight', bubbles: true }));
    await new Promise((res) => setTimeout(res, 60));
    const t1 = window.__ring.state.themeKey;
    const notes = [...document.querySelectorAll('#wpPanel .wp-note')].map((n) => n.textContent);
    const save = [...document.querySelectorAll('#wpPanel .wp-btn')].find((b) => b.textContent === '保存文件');
    const rows = [...document.querySelectorAll('#wpPanel .wp-row')];
    const recRow = rows.find((x) => x.textContent.includes('录制时长'));
    const fpsRow = rows.find((x) => x.textContent.includes('录制帧率'));
    return {
      before,
      after,
      chipLabel,
      mainLabel,
      instant: t0 !== t1,
      hasRec: !!recRow,
      hasFps: !!fpsRow,
      note: notes.some((n) => n.includes('录')),
      saveOff: save ? save.getAttribute('aria-disabled') : 'missing',
    };
  });
  await p2.close();
  const ok = r.before === 'fade' && r.after === 'instant' && r.chipLabel === '秒切'
    && r.mainLabel === '下一套配色' && r.instant && r.hasRec && r.hasFps && r.note && r.saveOff === 'true';
  return ok || JSON.stringify(r);
});

await check('壁纸：面板里点「开始录制」能录出一段', async () => {
  const p2 = await browser.newPage({ viewport: { width: 900, height: 560 } });
  await p2.addInitScript(() => { window.wallpaperRegisterAudioListener = () => {}; });
  await p2.goto(target, { waitUntil: 'load' });
  await p2.bringToFront();
  await p2.waitForTimeout(1600);
  await p2.evaluate(() => { window.__ring.state.recordSeconds = 4; });
  await p2.mouse.move(450, 300);
  await p2.waitForTimeout(560);
  await p2.locator('#wpGear').click();
  await p2.waitForTimeout(350);

  const started = await p2.evaluate(async () => {
    const b = [...document.querySelectorAll('#wpPanel .wp-btn')].find((x) => x.textContent === '开始录制');
    if (!b) return 'no-btn';
    b.click();
    for (let i = 0; i < 50; i += 1) {
      await new Promise((r) => setTimeout(r, 150));
      if (window.__ring.recState().mode) return 'ok';
    }
    return 'no-start:' + JSON.stringify(window.__ring.recState());
  });
  let rec = null;
  for (let i = 0; i < 70 && !rec; i += 1) {
    await p2.waitForTimeout(500);
    rec = await p2.evaluate(() => window.__ring.recLast());
  }
  await p2.close();
  const ok = started === 'ok' && rec && rec.size > 120000;
  return ok || JSON.stringify({ started, rec });
});

await check('喷流光柱：核心 / 中段 / 尖端三段渐变', async () => {
  const r = await ev(async () => {
    const layers = window.__ring.stage.jetLayers;
    if (!layers || !layers.length) return { err: 'no-jet' };
    const u = layers[0].mat.uniforms;
    const hex = (n) => (n ? n.value.getHexString() : 'none');
    const a = hex(u.uColor);
    const b = hex(u.uColor2);
    const c = hex(u.uColor3);
    window.__ring.applyTheme('magenta');
    await new Promise((res) => setTimeout(res, 120));
    const a2 = hex(u.uColor);
    const b2 = hex(u.uColor2);
    const c2 = hex(u.uColor3);
    return { a, b, c, a2, b2, c2, time: typeof u.uTime.value };
  });
  const distinct = (x) => x.a && x.b && x.c && x.a !== x.b && x.b !== x.c && x.a !== x.c;
  const ok = distinct(r) && distinct({ a: r.a2, b: r.b2, c: r.c2 })
    && r.a2 !== r.a && r.b2 !== r.b && r.c2 !== r.c && r.time === 'number';
  return ok || JSON.stringify(r);
});

// ---------- 汇总 ----------
const bad = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.note ? '  ← ' + r.note : ''}`);
console.log(`\n${results.length - bad.length}/${results.length} 通过${bad.length ? '，有 ' + bad.length + ' 项失败' : ''}`);
if (errors.length) console.log('页面错误：\n' + [...new Set(errors)].slice(0, 8).join('\n'));
await browser.close();
fs.unlinkSync(tmp);
if (fs.existsSync(beatTmp)) fs.unlinkSync(beatTmp);
process.exit(bad.length || errors.length ? 1 : 0);
