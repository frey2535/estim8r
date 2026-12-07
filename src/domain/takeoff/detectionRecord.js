import { classifyAiEvidence } from "./takeoffQuality.js";

export const REVIEW_VISUAL_THRESHOLD = 0.72;
export const ACCEPT_VISUAL_THRESHOLD = 0.9;

const CIRCUIT_TAG_RE = /^(?:LN|LP|PP|RP|H|L|EM)\d{1,2}$|^P\d{2}$/i;

/**
 * @param {any} geometry
 */
export function pointFromGeometry(geometry) {
  if (!geometry) return null;
  const rawX = geometry.cx ?? geometry.x;
  const rawY = geometry.cy ?? geometry.y;
  if (rawX == null || rawY == null || rawX === "" || rawY === "") return null;
  const x = Number(rawX);
  const y = Number(rawY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

/**
 * @param {any} geometry
 */
export function boundsFromGeometry(geometry) {
  if (!geometry) return null;
  const w = Number(geometry.w ?? geometry.outline?.w) || 0;
  const h = Number(geometry.h ?? geometry.outline?.h) || 0;
  const r = Number(geometry.r ?? geometry.outline?.r) || 0;
  const body = pointFromGeometry(geometry);
  if (!body || !Number.isFinite(w) || !Number.isFinite(h) || !Number.isFinite(r)) return null;
  if (w < 0 || h < 0 || r < 0) return null;
  if (w <= 0 && h <= 0 && r <= 0) return null;
  return {
    x: body.x - (w || r * 2) / 2,
    y: body.y - (h || r * 2) / 2,
    w: w || r * 2,
    h: h || r * 2,
    kind: geometry.kind || geometry.outline?.kind || "rect",
  };
}

/**
 * @param {any} mark
 */
export function isReviewOnlyMark(mark) {
  if (!mark) return false;
  if (mark.layer === "review" || mark.reviewStatus === "rejected") return true;
  // A candidate explicitly requiring review is not a bid quantity until a user accepts it.
  if (mark.requiresReview === true && mark.reviewStatus !== "accepted") return true;
  // A counted AI device must have a measured perimeter that the drawing overlay can actually paint.
  const outlineSource = String(mark.outlineSource || mark.outline?.source || "").toLowerCase();
  if (mark.source === "ai" && (!mark.outline || !["vector", "raster", "mixed"].includes(outlineSource))) return true;
  if (mark.symbol === "unknown" || String(mark.typeCode || "").toUpperCase() === "UNKNOWN") return true;
  return false;
}

/**
 * Automatic bid eligibility is stricter than detection/review pipeline eligibility.
 * Keep this gate at the quantity boundary so it cannot suppress candidate generation,
 * matching, or benchmark detection upstream.
 * @param {any} mark
 */
export function isAutoBidEligibleMark(mark) {
  if (isReviewOnlyMark(mark) || mark?.requiresReview === true) return false;
  if (mark?.source === "ai") {
    const outline = mark.outline;
    const source = String(mark.outlineSource || outline?.source || "").toLowerCase();
    if (!outline || source === "text") return false;
    if (outline.kind === "path" && (outline.points || []).length < 3) return false;
    if (outline.kind === "composite" && !(outline.parts || []).length) return false;
    if (!["path", "circle", "ellipse", "rect", "composite"].includes(outline.kind)) return false;
  }
  return true;
}

/**
 * @param {any} marks
 */
export function pipelineDetectionMarks(marks = []) {
  return (marks || []).filter((mark) => (
    (mark?.type === "count" || mark?.type === "drop")
    && !isReviewOnlyMark(mark)
  ));
}

/** Marks allowed into the automatic bid quantity output. */
export function bidDeviceMarks(marks = []) {
  return pipelineDetectionMarks(marks).filter(isAutoBidEligibleMark);
}

/**
 * @param {any} token
 */
export function labelLocationFromToken(token) {
  if (!token || !Number.isFinite(Number(token.x)) || !Number.isFinite(Number(token.y))) return null;
  return { x: Number(token.x), y: Number(token.y) };
}

/**
 * @param {any} token
 * @param {any} tokens
 */
export function nearbyCircuitTag(token, tokens = []) {
  if (!token) return null;
  let best = null;
  let bestDist = 2.2;
  for (const other of tokens || []) {
    if (other === token) continue;
    const text = String(other.text || "").trim();
    if (!CIRCUIT_TAG_RE.test(text)) continue;
    const dist = Math.hypot((Number(other.x) || 0) - (Number(token.x) || 0), (Number(other.y) || 0) - (Number(token.y) || 0));
    if (dist < bestDist) {
      best = { x: Number(other.x) || 0, y: Number(other.y) || 0, text };
      bestDist = dist;
    }
  }
  return best;
}

/**
 * @param {any} mark
 * @param {any} fields
 */
export function attachDetectionRecord(mark, fields = {}) {
  const body = fields.symbolBodyLocation || pointFromGeometry(fields.geometry) || { x: Number(mark.x) || 0, y: Number(mark.y) || 0 };
  const sources = fields.detectionSources
    || [mark.matchedFrom, mark.outlineSource, fields.geometry?.source].filter(Boolean);
  const uniqueSources = [...new Set(sources)];
  const vectorScore = Number(fields.vectorMatchScore ?? (mark.outlineSource === "vector" ? (mark.geometryScore || 0.9) : 0));
  const legendScore = Number(fields.legendMatchScore ?? (mark.matchedFrom === "legend" || mark.matchedFrom === "legend-geometry" ? 0.85 : 0));
  const visualScore = Number(fields.visualMatchScore ?? (mark.matchedFrom === "plan-repeat" || mark.matchedFrom === "legend-geometry" ? (mark.geometryScore || 0.8) : 0));
  const textScore = Number(fields.textContextScore ?? (fields.labelLocation ? 0.7 : 0));
  const evidence = classifyAiEvidence({
    visual: visualScore,
    legend: legendScore,
    context: Math.max(textScore, vectorScore),
  });
  const combined = Number.isFinite(Number(fields.combinedConfidence))
    ? Number(fields.combinedConfidence)
    : Math.max(vectorScore, legendScore, visualScore, textScore, evidence.combined);
  const textOnly = uniqueSources.length > 0
    && uniqueSources.every((item) => item === "text" || item === "drawing")
    && !uniqueSources.includes("vector")
    && !uniqueSources.includes("raster")
    && mark.outlineSource !== "vector"
    && mark.outlineSource !== "raster";
  const requiresReview = fields.requiresReview != null
    ? Boolean(fields.requiresReview)
    : Boolean(mark.detectionAmbiguous || mark.confidence === "low" || mark.confidence === "medium" || textOnly);
  return {
    ...mark,
    x: body.x,
    y: body.y,
    symbolBodyLocation: body,
    symbolBodyBounds: fields.symbolBodyBounds || boundsFromGeometry(fields.geometry || { ...(mark.outline || {}), cx: body.x, cy: body.y, w: mark.outline?.w, h: mark.outline?.h, r: mark.outline?.r, kind: mark.outline?.kind }),
    labelLocation: fields.labelLocation || null,
    circuitTagLocation: fields.circuitTagLocation || null,
    visualMatchScore: visualScore,
    vectorMatchScore: vectorScore,
    legendMatchScore: legendScore,
    textContextScore: textScore,
    combinedConfidence: combined,
    evidenceDecision: evidence.decision,
    evidenceSources: evidence.sources,
    detectionSources: uniqueSources,
    requiresReview,
    reviewReason: fields.reviewReason || mark.reviewReason || (textOnly ? "text-only-body" : requiresReview ? "needs-review" : ""),
  };
}

/**
 * @param {Record<string, any>} trade
 */
/**
 * @param {Record<string, any>} options
 */
export function reviewCandidateMark({
  trade,
  sheet,
  geometry,
  label,
  reason,
  color = "#94a3b8",
  sources = [],
  scores = {},
}) {
  const body = pointFromGeometry(geometry) || (label ? { x: label.x, y: label.y } : null);
  if (!body) return null;
  return attachDetectionRecord({
    source: "ai",
    trade,
    type: "count",
    sheet,
    x: body.x,
    y: body.y,
    category: "From drawing",
    symbol: "unknown",
    symbolLabel: "Unknown / review",
    abbr: "?",
    typeCode: "UNKNOWN",
    color,
    matchedFrom: "review",
    outline: geometry?.outline || null,
    outlineSource: geometry?.outline?.source || geometry?.source || (label && !geometry ? "text" : "vector"),
    confidence: "low",
    reviewStatus: "pending",
    layer: "review",
    detectionAmbiguous: true,
  }, {
    geometry,
    symbolBodyLocation: body,
    labelLocation: label || null,
    detectionSources: sources.length ? sources : ["review"],
    visualMatchScore: scores.visual || 0,
    vectorMatchScore: scores.vector || 0,
    legendMatchScore: scores.legend || 0,
    textContextScore: scores.text || 0,
    requiresReview: true,
    reviewReason: reason || "low-confidence",
  });
}
