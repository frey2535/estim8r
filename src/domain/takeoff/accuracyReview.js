import { isReviewOnlyMark } from "./detectionRecord.js";
import { deviceTypeKey, isDeviceMark } from "./deviceStyles.js";

export const DETECT_SOURCE_ORIGINAL_PDF = "original-pdf";

/**
 * @param {any} mark
 * @param {any} options
 */
export function cropWindowForMark(mark, options = {}) {
  if (mark?.type === "coverage" && mark.symbolBodyBounds) {
    const bounds = mark.symbolBodyBounds;
    const w = clamp(Number(bounds.w) || 10, 4, 40);
    const h = clamp(Number(bounds.h) || 10, 4, 40);
    return {
      x: clamp(Number(bounds.x) || 0, 0, 100 - w),
      y: clamp(Number(bounds.y) || 0, 0, 100 - h),
      w,
      h,
    };
  }
  const pad = Number.isFinite(Number(options.pad)) ? Number(options.pad) : 3.5;
  const outline = mark?.outline || {};
  const bodyW = Number(outline.w) || (outline.r ? Number(outline.r) * 2 : 0);
  const bodyH = Number(outline.h) || (outline.r ? Number(outline.r) * 2 : 0);
  const w = clamp(Math.max(bodyW, 1.2) + pad * 2, 4, 28);
  const h = clamp(Math.max(bodyH, 1.2) + pad * 2, 4, 28);
  const x = Number(mark?.symbolBodyLocation?.x ?? mark?.x) || 0;
  const y = Number(mark?.symbolBodyLocation?.y ?? mark?.y) || 0;
  return {
    x: clamp(x - w / 2, 0, 100 - w),
    y: clamp(y - h / 2, 0, 100 - h),
    w,
    h,
  };
}

/**
 * @param {any} crop
 * @param {any} viewport
 */
export function cropToViewportPixels(crop, viewport) {
  const width = Number(viewport?.width) || 0;
  const height = Number(viewport?.height) || 0;
  return {
    sx: (crop.x / 100) * width,
    sy: (crop.y / 100) * height,
    sw: (crop.w / 100) * width,
    sh: (crop.h / 100) * height,
  };
}

/**
 * @param {any} mark
 */
export function isUncertainDetection(mark) {
  if (!isDeviceMark(mark)) return false;
  if (isReviewOnlyMark(mark) || mark.requiresReview === true) return true;
  if (mark.confidence === "low" || mark.uncertain === true) return true;
  if (mark.outlineSource && mark.outlineSource !== "vector") return true;
  if (!deviceTypeKey(mark)) return true;
  return false;
}

/**
 * @param {any} marks
 * @param {any} sheet
 */
export function devicesForAccuracyReview(marks, sheet) {
  return (marks || []).filter((mark) => (
    isDeviceMark(mark)
    && (sheet == null || mark.sheet === sheet)
  ));
}

/**
 * @param {any} mark
 */
export function reviewStatusForMark(mark) {
  if (mark?.reviewStatus === "accepted" || mark?.reviewStatus === "rejected") return mark.reviewStatus;
  return "pending";
}

/**
 * @param {any} marks
 * @param {any} mark
 */
export function typeInstanceCount(marks, mark) {
  const key = deviceTypeKey(mark);
  if (!key) return 1;
  return devicesForAccuracyReview(marks).filter((item) => !isUncertainDetection(item) && deviceTypeKey(item) === key).length;
}

/**
 * @param {any} marks
 * @param {any} sheet
 */
export function reviewQueue(marks, sheet) {
  const all = devicesForAccuracyReview(marks);
  const local = devicesForAccuracyReview(marks, sheet);
  const reviewedTypes = new Set(
    all
      .filter((item) => !isUncertainDetection(item) && reviewStatusForMark(item) !== "pending")
      .map((item) => deviceTypeKey(item))
      .filter(Boolean),
  );
  const seenTypes = new Set();
  const queue = [];
  for (const mark of local) {
    if (isUncertainDetection(mark)) {
      if (reviewStatusForMark(mark) === "pending") queue.push(mark);
      continue;
    }
    const key = deviceTypeKey(mark);
    if (!key || seenTypes.has(key) || reviewedTypes.has(key)) continue;
    seenTypes.add(key);
    queue.push(mark);
  }
  return queue;
}

/**
 * @param {any} mark
 * @param {any} marks
 * @param {any} sheet
 */
export function needsAccuracyReview(mark, marks, sheet) {
  if (!mark) return false;
  return reviewQueue(marks || [mark], sheet ?? mark.sheet).some((item) => item.id === mark.id);
}

/**
 * @param {any} marks
 * @param {any} currentId
 * @param {any} direction
 * @param {any} sheet
 */
export function neighborReviewId(marks, currentId, direction = 1, sheet) {
  const items = reviewQueue(marks, sheet);
  if (!items.length) return null;
  const index = items.findIndex((mark) => mark.id === currentId);
  const start = index < 0 ? 0 : index;
  const next = (start + direction + items.length) % items.length;
  return items[next].id;
}

/**
 * @param {any} marks
 * @param {any} current
 * @param {any} status
 */
export function applyReviewDecision(marks, current, status) {
  if (!current) return marks || [];
  const type = deviceTypeKey(current);
  const instanceOnly = isUncertainDetection(current) || !type;
  return (marks || []).map((mark) => {
    if (!isDeviceMark(mark)) return mark;
    if (instanceOnly) return mark.id === current.id ? reviewDecisionFields(mark, status) : mark;
    if (isUncertainDetection(mark)) return mark;
    if (deviceTypeKey(mark) !== type) return mark;
    return reviewDecisionFields(mark, status);
  });
}

/**
 * @param {any} marks
 * @param {any} sheet
 */
export function reviewSummary(marks, sheet) {
  const items = devicesForAccuracyReview(marks, sheet);
  const queue = reviewQueue(marks, sheet);
  let accepted = 0;
  let rejected = 0;
  let vector = 0;
  let text = 0;
  for (const mark of items) {
    const status = reviewStatusForMark(mark);
    if (status === "accepted") accepted += 1;
    else if (status === "rejected") rejected += 1;
    if (mark.outlineSource === "vector") vector += 1;
    else text += 1;
  }
  return {
    total: items.length,
    pending: queue.length,
    accepted,
    rejected,
    vector,
    text,
    typesPending: queue.filter((mark) => !isUncertainDetection(mark)).length,
    uncertainPending: queue.filter((mark) => isUncertainDetection(mark)).length,
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function reviewDecisionFields(mark, status) {
  if (status !== "accepted") return { ...mark, reviewStatus: status, reviewedByUser: true };
  const knownType = Boolean(deviceTypeKey(mark));
  return {
    ...mark,
    reviewStatus: "accepted",
    reviewedByUser: true,
    requiresReview: false,
    reviewReason: "",
    layer: knownType ? "device" : mark.layer,
  };
}
