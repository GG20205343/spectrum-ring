const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createOrbit({ enabled = true, minZoom = 4.6, maxZoom = 12 } = {}) {
  const MIN_FOV = 28;
  const MAX_FOV = 56;

  const state = {
    yaw: 0,
    pitch: 0,
    zoom: 7.55,
    fov: 40,
    vy: 0,
    vp: 0,
    dragging: false,
    enabled,
    lastActive: 0,
  };

  let lastX = 0;
  let lastY = 0;
  let activeId = null;

  function onDown(e) {
    if (!state.enabled) return;
    if (e.button !== undefined && e.button !== 0) return;
    state.dragging = true;
    activeId = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
    state.vy = 0;
    state.vp = 0;
    state.lastActive = performance.now();
    document.body.classList.add('grabbing');
    if (e.currentTarget && e.currentTarget.setPointerCapture) {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
  }

  function onMove(e) {
    if (!state.dragging || e.pointerId !== activeId) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    state.yaw -= dx * 0.005;
    state.pitch = clamp(state.pitch - dy * 0.0018, -0.28, 0.16);
    state.vy = clamp(-dx * 0.005, -0.06, 0.06);
    state.vp = clamp(-dy * 0.0018, -0.02, 0.02);
    state.lastActive = performance.now();
  }

  function onUp(e) {
    if (e && e.pointerId !== undefined && e.pointerId !== activeId) return;
    state.dragging = false;
    activeId = null;
    document.body.classList.remove('grabbing');
  }

  // 滚轮 = 推拉镜头（改变相机距离）；Shift / Ctrl + 滚轮 = 广角（改变视野角）
  function onWheel(e) {
    if (!state.enabled) return;
    e.preventDefault();
    const d = clamp(e.deltaY, -120, 120);
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      state.fov = clamp(state.fov + d * 0.055, MIN_FOV, MAX_FOV);
    } else {
      state.zoom = clamp(state.zoom * (1 + d * 0.0009), minZoom, maxZoom);
    }
    state.lastActive = performance.now();
  }

  function update(dt) {
    if (state.dragging) return;
    if (Math.abs(state.vy) > 1e-5 || Math.abs(state.vp) > 1e-5) {
      state.yaw += state.vy * (dt * 60) * 0.3;
      state.pitch = clamp(state.pitch + state.vp * (dt * 60) * 0.3, -0.28, 0.16);
      const damp = Math.exp(-dt * 6);
      state.vy *= damp;
      state.vp *= damp;
    } else {
      state.vy = 0;
      state.vp = 0;
    }
  }

  function setEnabled(value) {
    state.enabled = !!value;
    if (!state.enabled) onUp();
  }

  function setZoom(v) {
    const n = Number(v);
    if (Number.isFinite(n)) state.zoom = clamp(n, minZoom, maxZoom);
  }

  function setFov(v) {
    const n = Number(v);
    if (Number.isFinite(n)) state.fov = clamp(n, MIN_FOV, MAX_FOV);
  }

  function reset() {
    state.yaw = 0;
    state.pitch = 0;
    state.zoom = 7.55;
    state.fov = 40;
    state.vy = 0;
    state.vp = 0;
  }

  const canvas = document.getElementById('stage');
  if (canvas) {
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  return { state, update, setEnabled, setZoom, setFov, reset, MIN_FOV, MAX_FOV };
}
