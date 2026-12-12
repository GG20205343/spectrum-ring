/**
 * 壁纸模式的设置面板。
 *
 * Wallpaper Engine 只把鼠标事件转发给网页壁纸，键盘拿不到焦点，
 * 所以这里的每一行都必须是「点一下 / 拖一下」就能完成的：
 * 开关、循环按钮、拖动条、勾选块、语言格。
 *
 * 面板本身只负责画和收集点击，具体改哪个值由 main.js 传进来的 groups 决定，
 * 这样和侧栏共用同一套 state / 存储，不会出现两份设置打架。
 */

export function createWpPanel({ t, groups, host, onOpen, onClose, getOffset, onMove, onCollapse, collapsed: initialCollapsed }) {
  const scroll = document.getElementById('wpScroll');
  const panel = document.getElementById('wpPanel');
  const gear = document.getElementById('wpGear');
  const closeBtn = document.getElementById('wpClose');
  const bar = document.getElementById('wpBar');
  const track = document.getElementById('wpBarTrack');
  const thumb = document.getElementById('wpBarThumb');
  const barUp = document.getElementById('wpBarUp');
  const barDn = document.getElementById('wpBarDn');
  if (!scroll || !panel) return null;

  /** 每次 rebuild 后重建的控件表，sync() 只认这些 */
  let nodes = [];
  const collapsed = new Set(Array.isArray(initialCollapsed) ? initialCollapsed : []);
  let opened = false;
  let closedAt = -1e9;
  let idleTimer = 0;

  /* ---------------- 工具 ---------------- */

  const label = (text) => {
    const s = document.createElement('span');
    s.textContent = text;
    return s;
  };

  function makeSwitch(row) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sw';
    b.appendChild(document.createElement('i'));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      row.set(!row.get());
      sync();
    });
    return b;
  }

  function makeCycle(row) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wp-btn';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      row.next();
      sync();
    });
    return b;
  }

  function makeSlider(row) {
    const box = document.createElement('div');
    box.className = 'wp-slider';
    const fill = document.createElement('i');
    fill.className = 'fill';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    box.append(fill, lbl);

    let active = false;
    let startX = 0;
    let startVal = 0;
    const clamp = (v) => Math.max(row.min, Math.min(row.max, v));
    box.addEventListener('pointerdown', (e) => {
      active = true;
      startX = e.clientX;
      startVal = row.get();
      box.classList.add('active');
      if (box.setPointerCapture) {
        try { box.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      }
      e.preventDefault();
      e.stopPropagation();
    });
    window.addEventListener('pointermove', (e) => {
      if (!active) return;
      const step = row.step || 1;
      const raw = startVal + (e.clientX - startX) * row.perPx;
      row.set(clamp(Math.round(raw / step) * step));
      updateSlider(box, row);
    });
    const stop = () => {
      if (!active) return;
      active = false;
      box.classList.remove('active');
    };
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    box.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      if (row.dbl !== undefined) {
        row.set(row.dbl);
        updateSlider(box, row);
      }
    });
    box._row = row;
    box._fill = fill;
    box._lbl = lbl;
    return box;
  }

  function updateSlider(box, row) {
    const v = row.get();
    const k = (v - row.min) / Math.max(0.0001, row.max - row.min);
    if (box._fill) box._fill.style.width = (k * 100).toFixed(1) + '%';
    if (box._lbl) box._lbl.textContent = row.fmt ? row.fmt(v) : String(v);
  }

  /* ---------------- 渲染 ---------------- */

  function rebuild() {
    scroll.innerHTML = '';
    nodes = [];
    for (const group of groups()) {
      const body = document.createElement('div');
      body.className = 'wp-body';
      if (group.title) {
        const h = document.createElement('button');
        h.type = 'button';
        h.className = 'wp-sec';
        h.textContent = t(group.title);
        const key = group.title;
        if (collapsed.has(key)) h.classList.add('closed');
        h.addEventListener('click', (e) => {
          e.stopPropagation();
          if (collapsed.has(key)) collapsed.delete(key);
          else collapsed.add(key);
          h.classList.toggle('closed', collapsed.has(key));
          body.classList.toggle('hidden', collapsed.has(key));
          if (onCollapse) onCollapse(key, collapsed.has(key));
        });
        scroll.appendChild(h);
        scroll.appendChild(body);
      } else {
        scroll.appendChild(body);
      }
      for (const row of group.rows) {
        if (row.type === 'chips') {
          const wrap = document.createElement('div');
          wrap.className = 'wp-chips';
          row.items().forEach((item, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = t(item.label);
            b.addEventListener('click', (e) => {
              e.stopPropagation();
              row.pick(i);
              sync();
            });
            wrap.appendChild(b);
          });
          body.appendChild(wrap);
          nodes.push({ kind: 'chips', el: wrap, row });
          continue;
        }
        if (row.type === 'tracks') {
          // 曲目列表：一行一首，点一下就切过去并开始播
          const list = document.createElement('div');
          list.className = 'wp-tracks';
          row.items().forEach((it, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'wp-track';
            const nm = document.createElement('b');
            nm.textContent = it.name;
            const bpm = document.createElement('i');
            bpm.textContent = it.bpm ? it.bpm + 'bpm' : '';
            b.append(nm, bpm);
            b.addEventListener('click', (e) => {
              e.stopPropagation();
              row.pick(i);
              sync();
            });
            list.appendChild(b);
            nodes.push({ kind: 'track', el: b, row, i });
          });
          body.appendChild(list);
          continue;
        }

        if (row.type === 'note') {
          const n = document.createElement('div');
          n.className = 'wp-note';
          const raw = typeof row.text === 'function' ? row.text() : row.text;
          n.textContent = t(raw);
          body.appendChild(n);
          nodes.push({ kind: 'note', el: n, row });
          continue;
        }
        if (row.type === 'swatches') {
          const wrap = document.createElement('div');
          wrap.className = 'wp-sw';
          row.items().forEach((item, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.style.background = item.bg;
            b.classList.toggle('empty', !!item.empty);
            if (item.title) b.title = item.title;
            b.addEventListener('click', (e) => {
              e.stopPropagation();
              row.pick(i);
              sync();
            });
            wrap.appendChild(b);
          });
          body.appendChild(wrap);
          nodes.push({ kind: 'swatches', el: wrap, row });
          continue;
        }
        if (row.type === 'langs') {
          const wrap = document.createElement('div');
          wrap.className = 'wp-langs';
          for (const item of row.items) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = item.label;
            b.dataset.code = item.code;
            b.addEventListener('click', (e) => {
              e.stopPropagation();
              row.pick(item.code);
              sync();
            });
            wrap.appendChild(b);
          }
          body.appendChild(wrap);
          nodes.push({ kind: 'langs', el: wrap, row });
          continue;
        }
        if (row.type === 'actions') {
          const wrap = document.createElement('div');
          wrap.className = 'wp-acts';
          for (const act of row.items) {
            if (act.mode) {
              // 分裂按钮：左半格执行动作，右半格是它的「切换方式」（渐变 / 秒切）
              const split = document.createElement('div');
              split.className = 'wp-split';
              const b = document.createElement('button');
              b.type = 'button';
              b.className = 'wp-btn' + (act.hot ? ' hot' : '');
              b.textContent = t(act.label);
              b.addEventListener('click', (e) => {
                e.stopPropagation();
                act.run();
              });
              const m = document.createElement('button');
              m.type = 'button';
              m.className = 'wp-btn mode';
              m.textContent = act.mode.label();
              m.title = act.mode.title ? act.mode.title() : '';
              m.addEventListener('click', (e) => {
                e.stopPropagation();
                act.mode.next();
                sync();
              });
              split.append(b, m);
              wrap.appendChild(split);
              nodes.push({ kind: 'mode', el: m, mode: act.mode });
              continue;
            }
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'wp-btn' + (act.hot ? ' hot' : '');
            b.textContent = t(act.label);
            b.addEventListener('click', (e) => {
              e.stopPropagation();
              act.run();
            });
            wrap.appendChild(b);
          }
          body.appendChild(wrap);
          continue;
        }

        const line = document.createElement('div');
        line.className = 'wp-row';
        line.appendChild(label(t(row.label)));
        if (row.type === 'switch') {
          const sw = makeSwitch(row);
          line.appendChild(sw);
          nodes.push({ kind: 'switch', el: sw, row });
        } else if (row.type === 'cycle') {
          const b = makeCycle(row);
          line.appendChild(b);
          nodes.push({ kind: 'cycle', el: b, row });
        } else if (row.type === 'drag') {
          const box = makeSlider(row);
          line.appendChild(box);
          nodes.push({ kind: 'drag', el: box, row });
        } else if (row.type === 'button') {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'wp-btn' + (row.hot ? ' hot' : '') + (row.wide ? ' wide' : '');
          b.textContent = t(typeof row.text === 'function' ? row.text() : row.text);
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            if (row.enabled && !row.enabled()) return;
            row.run();
            sync();
          });
          line.appendChild(b);
          nodes.push({ kind: 'button', el: b, row });
        }
        body.appendChild(line);
      }
    }
    // 标题也走词表：rebuild 时统一处理一次（data-i18n 由主程序负责，这里只重写动态部分）
    const head = panel.querySelector('.wp-head b');
    if (head) head.textContent = t('壁纸设置');
    const closeTitle = closeBtn;
    if (closeTitle) closeTitle.title = t('关闭');
    if (gear) gear.title = t('壁纸设置');
    sync();
    requestAnimationFrame(updateBar);
  }

  /** onlyLive = 只刷新会变的行（录制状态、按钮文案），4Hz 定时器用 */
  function sync(onlyLive = false) {
    for (const n of nodes) {
      if (onlyLive && n.kind !== 'note' && n.kind !== 'button' && n.kind !== 'mode' && n.kind !== 'track') continue;
      if (n.kind === 'switch') {
        const on = !!n.row.get();
        n.el.classList.toggle('on', on);
        n.el.setAttribute('aria-pressed', on ? 'true' : 'false');
        n.el.title = t(on ? '开' : '关');
      } else if (n.kind === 'cycle') {
        n.el.textContent = n.row.value();
      } else if (n.kind === 'drag') {
        updateSlider(n.el, n.row);
      } else if (n.kind === 'chips') {
        const items = n.row.items();
        Array.from(n.el.children).forEach((b, i) => {
          b.textContent = t(items[i].label);
          b.classList.toggle('on', !!items[i].on);
        });
      } else if (n.kind === 'swatches') {
        const items = n.row.items();
        Array.from(n.el.children).forEach((b, i) => {
          b.style.background = items[i].bg;
          b.classList.toggle('on', !!items[i].on);
        });
      } else if (n.kind === 'track') {
        const on = n.row.active() === n.i;
        if (n.el.classList.contains('on') !== on) n.el.classList.toggle('on', on);
      } else if (n.kind === 'mode') {
        const txt = n.mode.label();
        if (n.el.textContent !== txt) n.el.textContent = txt;
        if (n.mode.title) n.el.title = n.mode.title();
      } else if (n.kind === 'note') {
        const raw = typeof n.row.text === 'function' ? n.row.text() : n.row.text;
        const txt = t(raw);
        if (n.el.textContent !== txt) n.el.textContent = txt;
      } else if (n.kind === 'button') {
        const raw = typeof n.row.text === 'function' ? n.row.text() : n.row.text;
        const txt = t(raw);
        if (n.el.textContent !== txt) n.el.textContent = txt;
        const off = !!(n.row.enabled && !n.row.enabled());
        n.el.classList.toggle('off', off);
        n.el.setAttribute('aria-disabled', off ? 'true' : 'false');
      } else if (n.kind === 'langs') {
        const cur = n.row.active();
        Array.from(n.el.children).forEach((b) => {
          b.classList.toggle('on', b.dataset.code === cur);
        });
      }
    }
  }

  /* ---------------- 开关面板 ---------------- */

  function wake() {
    if (!opened) document.body.classList.add('wp-awake');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!opened) document.body.classList.remove('wp-awake');
    }, 2600);
  }

  let tickTimer = 0;
  function open() {
    opened = true;
    document.body.classList.add('wp-settings');
    document.body.classList.add('wp-awake');
    rebuild();
    scroll.scrollTop = 0;   // 每次打开都从头看，别停在上次拖到一半的位置
    requestAnimationFrame(updateBar);
    // 录制状态要边走边显示，光靠点击刷新是死的
    clearInterval(tickTimer);
    tickTimer = setInterval(() => {
      if (!opened) return;
      sync(true);
      updateBar();
    }, 300);
    if (onOpen) onOpen();
  }

  function close() {
    if (!opened) return;
    opened = false;
    closedAt = performance.now();
    clearInterval(tickTimer);
    document.body.classList.remove('wp-settings');
    document.body.classList.remove('wp-awake');
    if (onClose) onClose();
  }

  function toggle() {
    if (opened) close();
    else open();
  }

  /** 刚刚因为点到面板外面才关掉的：这一次点击不要再当成放高潮 */
  function justClosed() {
    return performance.now() - closedAt < 300;
  }

  /* ---------------- 滚动条（自己画一条） ----------------
   * 壁纸引擎的 CEF 里，原生滚动条基本拖不动（点滑块没反应、滚轮倒是能用），
   * 所以这里把原生滚动条藏掉，自己画一条：拖动滑块 / 点轨道跳转 / 点两端箭头 / 在空白处直接上下拖。
   */
  const contentScale = () => {
    const r = panel.getBoundingClientRect();
    return panel.offsetHeight ? Math.max(0.2, r.height / panel.offsetHeight) : 1;
  };

  function barMetrics() {
    const max = Math.max(0, scroll.scrollHeight - scroll.clientHeight);
    const trackH = track ? track.clientHeight : 0;
    const ratio = scroll.clientHeight / Math.max(1, scroll.scrollHeight);
    const thumbH = Math.max(24, Math.min(trackH, Math.round(trackH * ratio)));
    return { max, trackH, thumbH, travel: Math.max(1, trackH - thumbH) };
  }

  function updateBar() {
    if (!bar) return;
    const m = barMetrics();
    bar.classList.toggle('off', m.max < 2 || !m.trackH);
    if (thumb) {
      thumb.style.height = m.thumbH + 'px';
      const k = m.max > 0 ? scroll.scrollTop / m.max : 0;
      thumb.style.transform = 'translateY(' + (m.travel * k).toFixed(2) + 'px)';
    }
  }

  const scrollStep = () => Math.max(48, Math.round(scroll.clientHeight * 0.8));

  if (barUp) {
    barUp.addEventListener('click', (e) => {
      e.stopPropagation();
      scroll.scrollTop -= scrollStep();
      updateBar();
    });
  }
  if (barDn) {
    barDn.addEventListener('click', (e) => {
      e.stopPropagation();
      scroll.scrollTop += scrollStep();
      updateBar();
    });
  }

  if (track) {
    // 点轨道空白处：把滑块中心挪到点击位置（真滚动条的行为）
    track.addEventListener('pointerdown', (e) => {
      if (thumb && (e.target === thumb || thumb.contains(e.target))) return;
      e.preventDefault();
      e.stopPropagation();
      const m = barMetrics();
      const rect = track.getBoundingClientRect();
      const y = (e.clientY - rect.top) / contentScale() - m.thumbH / 2;
      scroll.scrollTop = (y / m.travel) * m.max;
      updateBar();
    });
  }

  if (thumb) {
    let drag = null;
    thumb.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const m = barMetrics();
      drag = { y: e.clientY, top: scroll.scrollTop, max: m.max, travel: m.travel, id: e.pointerId };
      thumb.classList.add('drag');
      if (thumb.setPointerCapture) {
        try { thumb.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      }
    });
    thumb.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = (e.clientY - drag.y) / contentScale();
      scroll.scrollTop = drag.top + (dy / drag.travel) * drag.max;
      updateBar();
    });
    const drop = () => {
      if (!drag) return;
      drag = null;
      thumb.classList.remove('drag');
    };
    thumb.addEventListener('pointerup', drop);
    thumb.addEventListener('pointercancel', drop);
  }

  // 在面板空白处直接上下拖（触屏手感）：壁纸里鼠标按住拖动最稳
  let pan = null;
  scroll.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const el = e.target;
    if (el && el.closest && el.closest('button, .wp-slider, input, select, textarea, a')) return;
    if (scroll.scrollHeight <= scroll.clientHeight + 2) return;
    pan = { y: e.clientY, top: scroll.scrollTop, id: e.pointerId, moved: 0 };
    if (scroll.setPointerCapture) {
      try { scroll.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
  });
  scroll.addEventListener('pointermove', (e) => {
    if (!pan) return;
    const dy = (e.clientY - pan.y) / contentScale();
    pan.moved = Math.max(pan.moved, Math.abs(dy));
    scroll.scrollTop = pan.top - dy;
    if (pan.moved > 3) scroll.classList.add('panning');
  });
  const stopPan = () => {
    if (!pan) return;
    pan = null;
    scroll.classList.remove('panning');
  };
  scroll.addEventListener('pointerup', stopPan);
  scroll.addEventListener('pointercancel', stopPan);
  scroll.addEventListener('scroll', updateBar, { passive: true });
  window.addEventListener('resize', () => { if (opened) updateBar(); });

  /* ---------------- 滚轮 ---------------- *
   * CEF 里滚轮事件是会给到网页的，之前只是没接：面板里滚一下就能上下走，
   * 比拖滑块省事。这里吃掉事件，免得同一下滚轮又把镜头推远。 */
  scroll.addEventListener('wheel', (e) => {
    if (!opened) return;
    const step = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaY;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    scroll.scrollTop += step / contentScale();
    updateBar();
  }, { passive: false });

  /* ---------------- 拖动面板 ---------------- */
  const head = panel.querySelector('.wp-head');
  if (head && onMove) {
    let dragging = false;
    let sx = 0;
    let sy = 0;
    let ox = 0;
    let oy = 0;
    head.addEventListener('pointerdown', (e) => {
      if (e.target && e.target.closest && e.target.closest('#wpClose')) return;
      const off = getOffset ? getOffset() : { dx: 0, dy: 0 };
      dragging = true;
      sx = e.clientX;
      sy = e.clientY;
      ox = off.dx;
      oy = off.dy;
      head.classList.add('dragging');
      if (head.setPointerCapture) {
        try { head.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      }
      e.preventDefault();
    });
    head.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const cur = getOffset ? getOffset() : { dx: 0, dy: 0 };
      const r = panel.getBoundingClientRect();
      let dx = ox + (e.clientX - sx);
      let dy = oy + (e.clientY - sy);
      // 换算成「这一步会让面板移动多少」，别让它整块跑出屏幕
      const moveX = dx - cur.dx;
      const moveY = dy - cur.dy;
      const left = r.left + moveX;
      const right = r.right + moveX;
      const top = r.top + moveY;
      const bottom = r.bottom + moveY;
      if (left < 6) dx += 6 - left;
      else if (right > window.innerWidth - 6) dx -= right - (window.innerWidth - 6);
      if (top < 6) dy += 6 - top;
      else if (bottom > window.innerHeight - 6) dy -= bottom - (window.innerHeight - 6);
      onMove(dx, dy, false);
    });
    const stopDrag = () => {
      if (!dragging) return;
      dragging = false;
      head.classList.remove('dragging');
      const cur = getOffset ? getOffset() : { dx: 0, dy: 0 };
      onMove(cur.dx, cur.dy, true);
    };
    head.addEventListener('pointerup', stopDrag);
    head.addEventListener('pointercancel', stopDrag);
  }

  if (gear) {
    gear.addEventListener('click', (e) => {
      e.stopPropagation();
      toggle();
    });
  }
  if (closeBtn) closeBtn.addEventListener('click', (e) => { e.stopPropagation(); close(); });

  // 点面板外面：收起（壁纸里没有 Esc 键）
  window.addEventListener('pointerdown', (e) => {
    if (!opened) return;
    const target = e.target;
    if (target && target.closest && target.closest('#wpPanel, #wpGear')) return;
    close();
  }, true);

  return {
    open,
    close,
    toggle,
    rebuild,
    sync,
    justClosed,
    wake,
    get opened() { return opened; },
  };
}
