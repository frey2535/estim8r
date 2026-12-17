export const PANEL_MIN_W = 300;
export const PANEL_MIN_H = 280;
export const PANEL_MAX_W = 900;
export const PANEL_MAX_H = 920;
export const PANEL_DEFAULT_W = 420;
export const PANEL_EDGE_MARGIN = 12;
/** Keep the panel below browser chrome / PWA safe area (not flush to y=0). */
export const PANEL_MIN_TOP = 56;

export function panelTopInset(doc = typeof document !== "undefined" ? document : null) {
  if (!doc?.documentElement) return PANEL_MIN_TOP;
  try {
    const el = doc.createElement("div");
    el.style.cssText = "position:fixed;top:0;left:0;padding-top:env(safe-area-inset-top,0px);visibility:hidden;pointer-events:none";
    doc.documentElement.appendChild(el);
    const safe = Number.parseFloat(getComputedStyle(el).paddingTop) || 0;
    el.remove();
    return Math.max(PANEL_MIN_TOP, Math.ceil(safe) + PANEL_EDGE_MARGIN);
  } catch {
    return PANEL_MIN_TOP;
  }
}

export function clampPanelGeometry(geom, viewport = typeof window !== "undefined" ? window : null) {
  const vw = viewport?.innerWidth ?? 1024;
  const vh = viewport?.innerHeight ?? 768;
  const side = PANEL_EDGE_MARGIN;
  const top = panelTopInset(typeof document !== "undefined" ? document : null);
  const maxW = Math.min(PANEL_MAX_W, vw - side * 2);
  const maxH = Math.min(PANEL_MAX_H, vh - top - side);
  const w = Math.min(maxW, Math.max(PANEL_MIN_W, Number(geom?.w) || PANEL_DEFAULT_W));
  const h = Math.min(maxH, Math.max(PANEL_MIN_H, Number(geom?.h) || 520));
  const x = Math.min(vw - w - side, Math.max(side, Number(geom?.x) || side));
  const y = Math.min(vh - h - side, Math.max(top, Number(geom?.y) || top));
  return { x, y, w, h };
}

export function defaultPanelGeometry(viewport = typeof window !== "undefined" ? window : null) {
  const vw = viewport?.innerWidth ?? 1024;
  const vh = viewport?.innerHeight ?? 768;
  const margin = 16;
  const w = Math.min(PANEL_DEFAULT_W, vw - margin * 2);
  const h = Math.min(Math.round(vh * 0.85), 640, vh - margin * 2);
  return clampPanelGeometry({
    x: vw - w - margin,
    y: vh - h - margin,
    w,
    h,
  }, viewport);
}

export function readPanelGeometry(storage, key) {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const clamped = clampPanelGeometry(parsed);
    if (Number(parsed.y) < panelTopInset() || clamped.y !== Number(parsed.y)) {
      writePanelGeometry(storage, key, clamped);
    }
    return clamped;
  } catch {
    return null;
  }
}

export function writePanelGeometry(storage, key, geom) {
  if (!storage || !key) return;
  try {
    storage.setItem(key, JSON.stringify(clampPanelGeometry(geom)));
  } catch {
    /* quota / private mode */
  }
}
