const KEY = 'pos.printer';
const DEFAULT_SETTING = { route: 'browser', widthMm: null };

export function getPrinter() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTING };
    const parsed = JSON.parse(raw);
    const widthMm = parsed?.widthMm === 58 || parsed?.widthMm === 80 ? parsed.widthMm : null;
    const route = typeof parsed?.route === 'string' && parsed.route ? parsed.route : 'browser';
    return { ...DEFAULT_SETTING, ...parsed, route, widthMm };
  } catch {
    return { ...DEFAULT_SETTING };
  }
}

export function setPrinter(next) {
  const merged = { ...getPrinter(), ...(next ?? {}) };
  try {
    localStorage.setItem(KEY, JSON.stringify(merged));
  } catch {
    // storage blocked: keep the caller running without throwing
  }
  return merged;
}
