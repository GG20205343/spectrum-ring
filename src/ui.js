import { t, formatDate } from './i18n.js';

export function createUI() {
  const $ = (id) => document.getElementById(id);
  const timeEl = $('time');
  const dateEl = $('date');
  const npTitle = $('npTitle');
  const npArtist = $('npArtist');
  const coverEl = $('cover');
  const coverText = $('coverText');
  const tools = $('tools');
  const hint = $('hint');
  const toastEl = $('toast');
  const dropMask = $('dropmask');
  const progressFill = $('progressFill');

  let toastTimer = 0;
  let dimTimer = 0;

  function tick() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    timeEl.textContent = hh + ':' + mm;
    dateEl.textContent = formatDate(d);
  }

  function poke() {
    document.body.classList.remove('dim');
    clearTimeout(dimTimer);
    dimTimer = setTimeout(() => document.body.classList.add('dim'), 3800);
  }

  function toast(message, ms = 2400) {
    toastEl.textContent = message;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  function setTrack({ title, artist } = {}) {
    if (title !== undefined) npTitle.textContent = title || t('未知曲目');
    if (artist !== undefined) npArtist.textContent = artist || '';
    if (!npTitle.textContent) npTitle.textContent = t('未知曲目');
    const ch = (npTitle.textContent || '·').trim().charAt(0);
    coverText.textContent = ch;
  }

  function setCover(src) {
    if (!src || typeof src !== 'string') return;
    const img = new Image();
    img.onload = () => {
      coverEl.style.backgroundImage = 'url("' + src + '")';
      coverEl.classList.add('has-image');
    };
    img.onerror = () => {};
    img.src = src;
  }

  function setThemeName(name) {
    const btn = $('btnTheme');
    if (btn) btn.textContent = t('配色') + ' · ' + t(name);
  }

  function setMode(modeLabel) {
    document.body.dataset.mode = modeLabel;
  }

  function showTools(visible) {
    tools.style.display = visible ? '' : 'none';
    hint.style.display = visible ? '' : 'none';
    if (!visible) {
      const palette = $('palette');
      const view = $('viewPanel');
      if (palette) palette.classList.remove('open');
      if (view) view.classList.remove('open');
    }
  }

  function setDropActive(active) {
    document.body.classList.toggle('dragging', active);
    dropMask.style.opacity = active ? '1' : '0';
  }

  function setProgress(ratio) {
    const r = typeof ratio === 'number' && isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
    progressFill.style.width = (r * 100).toFixed(2) + '%';
  }

  window.addEventListener('pointermove', poke, { passive: true });
  window.addEventListener('pointerdown', poke, { passive: true });
  window.addEventListener('keydown', poke);

  tick();
  setInterval(tick, 1000);
  poke();

  return {
    tick,
    poke,
    toast,
    setTrack,
    setCover,
    setThemeName,
    setMode,
    showTools,
    setDropActive,
    setProgress,
  };
}
