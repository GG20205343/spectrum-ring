export const THEMES = {
  arctic: {
    key: 'arctic',
    name: '冷蓝',
    bg: '#03060d',
    low: '#1e46ff',
    mid: '#2fd0ff',
    high: '#86f2ff',
    accent: '#8bf6ff',
  },
  magenta: {
    key: 'magenta',
    name: '品红',
    bg: '#08040f',
    low: '#ff1f6d',
    mid: '#ff5ea8',
    high: '#ffcb8a',
    accent: '#ff8ac0',
  },
  amber: {
    key: 'amber',
    name: '琥珀',
    bg: '#0a0603',
    low: '#ff5a00',
    mid: '#ffa733',
    high: '#ffe9b0',
    accent: '#ffcf70',
  },
  emerald: {
    key: 'emerald',
    name: '翡翠',
    bg: '#020c08',
    low: '#00b884',
    mid: '#38f0b0',
    high: '#d6ffe9',
    accent: '#6dffc8',
  },
  violet: {
    key: 'violet',
    name: '紫罗兰',
    bg: '#06030f',
    low: '#6a1fff',
    mid: '#b06bff',
    high: '#f0d6ff',
    accent: '#c48cff',
  },
  coral: {
    key: 'coral',
    name: '珊瑚',
    bg: '#0d0406',
    low: '#ff2d55',
    mid: '#ff7a6b',
    high: '#ffe0b8',
    accent: '#ff9a80',
  },
  aurora: {
    key: 'aurora',
    name: '极光',
    bg: '#02100c',
    low: '#00c2a8',
    mid: '#7affd4',
    high: '#eaffb0',
    accent: '#a6ffd6',
  },
  mono: {
    key: 'mono',
    name: '墨白',
    bg: '#07080a',
    low: '#2a303b',
    mid: '#9aa7b8',
    high: '#ffffff',
    accent: '#c9d4e0',
  },
};

export const THEME_ORDER = ['arctic', 'magenta', 'amber', 'emerald', 'violet', 'coral', 'aurora', 'mono'];

export function getTheme(key) {
  return THEMES[key] || THEMES.arctic;
}

function hexToRgb(hex) {
  const raw = String(hex).replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw.padEnd(6, '0');
  const n = parseInt(full.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(r, g, b) {
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('');
}

/** 两色混合，用来给老的三色主题补出中间两个色标 */
export function mixHex(a, b, k) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return toHex(A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, A[2] + (B[2] - A[2]) * k);
}

/**
 * 一套配色统一成 5 个色标：低频 → 中低 → 中频 → 中高 → 高频。
 * 老的三色（low / mid / high）会自动在中间插值出 low2 / high2，
 * 所以预设主题和旧存档都不用改。
 */
export function normalizeColors(colors = {}) {
  const low = colors.low || '#1e46ff';
  const mid = colors.mid || '#2fd0ff';
  const high = colors.high || '#86f2ff';
  return {
    low,
    low2: colors.low2 || mixHex(low, mid, 0.5),
    mid,
    high2: colors.high2 || mixHex(mid, high, 0.5),
    high,
  };
}

/**
 * 主题也可能只有三色：补齐成 5 个色标的数组，渲染端只认 stops。
 */
export function themeStops(theme = {}) {
  if (Array.isArray(theme.stops) && theme.stops.length === 5) return theme.stops.slice();
  const c = normalizeColors(theme);
  return [c.low, c.low2, c.mid, c.high2, c.high];
}

export function makeCustomTheme(colors) {
  const c = normalizeColors(typeof colors === 'string' ? { low: colors } : colors);
  const [lr, lg, lb] = hexToRgb(c.low);
  const bg = toHex(
    Math.max(2, lr * 0.085),
    Math.max(3, lg * 0.085),
    Math.max(5, lb * 0.085)
  );
  return {
    key: 'custom',
    name: '自定义',
    bg,
    low: c.low,
    low2: c.low2,
    mid: c.mid,
    high2: c.high2,
    high: c.high,
    stops: [c.low, c.low2, c.mid, c.high2, c.high],
    accent: c.mid,
  };
}
