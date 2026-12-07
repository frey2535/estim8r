import { isDeviceMark, isPointDevice } from "./deviceStyles.js";
import { looksLikeHexNoteGlyph } from "./legendGeometry.js";
import { isJunkGeometry, pointHitsOutline } from "./vectorSymbols.js";

const MAX_CIRCUITS = 800;
const MAX_ROOMS = 120;
const CIRCUIT_TAG_RE = /^(?:LN|LP|PP|RP|H|L|EM)\\d{1,2}(?:[-–]\\s*\\d{1,3}(?:\\s*,\\s*\\d{1,3})*)?$/i;
const KIND_RANK = {
  "recognized-device": 0,
  "unclassified-vector": 1,
  circuit: 2,
  room: 3,
};

function fixed(value) { return Number(value || 0).toFixed(3); }

function span(path) {
  const w = Number(path?.w) || 0;
  const h = Number(path?.h) || 0;
  return {
    w,
    h,
    long: Math.max(w, h),
    short: Math.min(w, h),
    area: Math.max(0, w * h),
    cx: Number(path?.cx) || 0,
    cy: Number(path?.cy) || 0,
  };
}

/**
 * @param {any} path
 */
export function classifySheetPath(path) {
  if (!path) return null;
  const { w, h, long, short, area } = span(path);
  if (long < 0.12 || long > 96) return null;
  if (w > 88 && h > 88) return null;
  const aspect = long / Math.max(short, 0.001);
  if (long <= 2.4 && short >= 0.1 && aspect <= 4.5 && area <= 6) return "symbol";
  if (long >= 4 && short >= 3 && aspect <= 3.2 && area >= 18 && area <= 4200 && long < 78 && short < 70) return "room";
  // A long/thin bounding box is not evidence of an electrical circuit. It may
  // be a dimension, leader, wall edge, underline, or arbitrary CAD stroke.
  // Circuit classification is contextual and performed by isElectricalCircuitPath.
  return null;
}

function pathVertices(path) {
  const points = path?.points?.length >= 2 ? path.points : path?.outline?.points;
  return Array.isArray(points)
    ? points.map((point) => ({ x: Number(point.x), y: Number(point.y) })).filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    : [];
}

function distanceToPath(point, points) {
  if (!point || points.length < 2) return Infinity;
  let best = Infinity;
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    const t = length2 ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length2)) : 0;
    best = Math.min(best, Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)));
  }
  return best;
}

function isCircuitTagToken(token) {
  return CIRCUIT_TAG_RE.test(String(token?.text || "").trim().replace(/\\s+/g, ""));
}

/**
 * Distinguish actual electrical branch wiring from arbitrary long/thin CAD
 * strokes. A circuit path must be a real multi-vertex vector path and have
 * electrical context: a printed circuit tag on/near the path, or a path that
 * physically joins at least two already-recognized electrical devices.
 */
export function isElectricalCircuitPath(path, tokens = [], devices = []) {
  const points = pathVertices(path);
  if (points.length < 3 || path?.closed === true || path?.outline?.closed === true) return false;
  const { long, short } = span(path);
  if (long < 1.6 || long > 90 || short > 0.55 || long / Math.max(short, 0.001) < 5) return false;
  const tagEvidence = (tokens || []).some((token) => {
    if (!isCircuitTagToken(token)) return false;
    return distanceToPath({ x: Number(token.x), y: Number(token.y) }, points) <= 1.35;
  });
  if (tagEvidence) return true;
  const endpoint = [points[0], points[points.length - 1]];
  const connectedEndpoints = endpoint.filter((point) => (devices || []).some((device) => (
    Math.hypot((Number(device.x) || 0) - point.x, (Number(device.y) || 0) - point.y) <= 0.85
  ))).length;
  return connectedEndpoints >= 2;
}

function outlineFor(path) {
  return path.outline || {
    kind: path.kind,
    source: "vector",
    w: path.w,
    h: path.h,
    r: path.r,
    cx: path.cx,
    cy: path.cy,
    points: path.points || [],
  };
}

/**
 * @param {any} path
 */
export function linePointsForPath(path) {
  const source = path?.points?.length >= 2 ? path.points : path?.outline?.points;
  if (source?.length >= 2) return source.map((point) => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 }));
  const { w, h, cx, cy } = span(path);
  if (w >= h) return [{ x: cx - w / 2, y: cy }, { x: cx + w / 2, y: cy }];
  return [{ x: cx, y: cy - h / 2 }, { x: cx, y: cy + h / 2 }];
}

/**
 * @param {any} path
 */
export function roomPointsForPath(path) {
  const source = path?.points?.length >= 3 ? path.points : path?.outline?.points;
  if (source?.length >= 3) return source.map((point) => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 }));
  const { w, h, cx, cy } = span(path);
  return [
    { x: cx - w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy + h / 2 },
    { x: cx - w / 2, y: cy + h / 2 },
  ];
}

function distanceToSegment(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (!len2) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function pointNearLine(item, point, threshold = 0.7) {
  const points = item?.points?.length >= 2 ? item.points : linePointsForPath(item);
  if (!points || points.length < 2) return false;
  for (let index = 1; index < points.length; index += 1) {
    if (distanceToSegment(point, points[index - 1], points[index]) <= threshold) return true;
  }
  return false;
}

function objectArea(item) {
  const w = Number(item?.outline?.w || item?.w) || 0;
  const h = Number(item?.outline?.h || item?.h) || 0;
  return w * h;
}

function objectContainsPoint(item, point) {
  if (!item || !point) return false;
  if (item.objectKind === "circuit") return pointNearLine(item, point, 0.7);
  const tolerance = item.objectKind === "room" ? 0.15 : item.objectKind === "recognized-device" ? 1.0 : 0.5;
  return pointHitsOutline(item.outline, { x: item.x, y: item.y }, point, tolerance);
}

/**
 * @param {Record<string, any>} pages
 */
export function buildDrawingObjectLayer({ pages = [], detectedMarks = [], trade = "electrical" } = {}) {
  const objects = (detectedMarks || []).filter(isDeviceMark).map((mark) => ({
    ...mark,
    outline: detectedDeviceOutline(mark),
    objectId: mark.objectId || `drawing-object:${mark.id}`,
    sourceMarkId: mark.id,
    objectKind: "recognized-device",
    selectable: true,
    editable: true,
  }));
  for (const page of pages || []) {
    const sheet = page.page || 1;
    const known = objects.filter((item) => (item.sheet || 1) === sheet);
    const circuits = [];
    const rooms = [];
    const seenLines = new Set();
    const pagePaths = [...(page.paths || []), ...(page.sheetGeometry || [])];
    for (let index = 0; index < pagePaths.length; index += 1) {
      const path = pagePaths[index];
      const kind = classifySheetPath(path) === "circuit" && isElectricalCircuitPath(path, page.tokens || [], known)\n        ? "circuit"\n        : classifySheetPath(path);
      const { long, area, cx, cy } = span(path);
      if (kind === "circuit") {
        const key = `${Math.round(cx)}:${Math.round(cy)}:${Math.round(long)}`;
        if (seenLines.has(key)) continue;
        seenLines.add(key);
        const objectId = ["drawing-line", sheet, index, fixed(cx), fixed(cy)].join(":");
        const points = linePointsForPath(path);
        circuits.push({
          id: objectId,
          objectId,
          objectKind: "circuit",
          prediction: true,
          trade,
          sheet,
          type: "route",
          tool: "circuit",
          category: "Raceway",
          symbolLabel: "Line",
          abbr: "",
          x: cx,
          y: cy,
          w: path.w,
          h: path.h,
          points,
          outline: { ...outlineFor(path), points },
          selectable: true,
          editable: true,
          lengthRank: long,
        });
        continue;
      }
      if (kind === "room") {
        const objectId = ["drawing-room", sheet, index, fixed(cx), fixed(cy)].join(":");
        const points = roomPointsForPath(path);
        rooms.push({
          id: objectId,
          objectId,
          objectKind: "room",
          prediction: true,
          trade,
          sheet,
          type: "area",
          tool: "area",
          category: "Rooms",
          symbolLabel: "Unnamed room",
          roomName: "",
          abbr: "",
          x: cx,
          y: cy,
          w: path.w,
          h: path.h,
          points,
          outline: { ...outlineFor(path), kind: outlineFor(path).kind || "path", points },
          selectable: true,
          editable: true,
          areaRank: area,
        });
        continue;
      }
      if (kind !== "symbol") continue;
      if (isJunkGeometry(path) || looksLikeHexNoteGlyph(path)) continue;
      const short = Math.min(Number(path.w) || 0, Number(path.h) || 0);
      if (long > 2.3 || short < 0.1 || long / Math.max(short, 0.001) > 4.5) continue;
      if (known.some((item) => Math.hypot((item.x || 0) - cx, (item.y || 0) - cy) <= Math.max(0.42, long * 0.65))) continue;
      const objectId = ["drawing-vector", sheet, index, fixed(cx), fixed(cy)].join(":");
      objects.push({
        id: objectId, objectId, objectKind: "unclassified-vector", trade, sheet,
        type: "count", tool: "count", category: "Unclassified", symbol: "unclassified-device",
        symbolLabel: "Unclassified device", abbr: "?", x: cx, y: cy,
        outline: outlineFor(path),
        selectable: true, editable: true, requiresClassification: true, prediction: true,
      });
    }
    circuits.sort((a, b) => b.lengthRank - a.lengthRank);
    rooms.sort((a, b) => b.areaRank - a.areaRank);
    objects.push(...circuits.slice(0, MAX_CIRCUITS), ...rooms.slice(0, MAX_ROOMS));
  }
  return objects;
}

function detectedDeviceOutline(mark) {
  // Upgrade small generic outlines (r < 0.5) to the larger standard hit-test size
  if (mark?.outline?.kind === "circle" && mark.outline.source === "generic" && Number(mark.outline.r || 0) < 0.5) {
    const x = Number(mark?.symbolBodyLocation?.x ?? mark?.outline?.cx ?? mark?.x) || 0;
    const y = Number(mark?.symbolBodyLocation?.y ?? mark?.outline?.cy ?? mark?.y) || 0;
    return {
      kind: "circle",
      source: "generic",
      cx: x,
      cy: y,
      r: 0.52,
      w: 1.04,
      h: 1.04,
    };
  }
  if (mark?.outline) return mark.outline;
  if (!isPointDevice(mark)) return mark?.outline || null;
  const x = Number(mark?.symbolBodyLocation?.x ?? mark?.x) || 0;
  const y = Number(mark?.symbolBodyLocation?.y ?? mark?.y) || 0;
  return {
    kind: "circle",
    source: "generic",
    cx: x,
    cy: y,
    r: 0.52,
    w: 1.04,
    h: 1.04,
  };
}

/**
 * @param {any} object
 */
export function printedSelectionId(object) {
  if (!object) return null;
  return `printed:${object.objectId || object.id}`;
}

/** Stroke the geometry that is already on the sheet. No extra box is invented. */
export function printedHighlightGeometry(object) {
  if (!object) return null;
  const outline = object.outline || {};
  const source = outline.points?.length >= 2 ? outline.points : object.points;
  if (source?.length >= 2) {
    return {
      kind: "path",
      points: source.map((point) => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 })),
    };
  }
  if (outline.kind === "circle" && Number(outline.r) > 0) {
    return {
      kind: "circle",
      cx: Number.isFinite(Number(outline.cx)) ? Number(outline.cx) : Number(object.x) || 0,
      cy: Number.isFinite(Number(outline.cy)) ? Number(outline.cy) : Number(object.y) || 0,
      r: Number(outline.r),
    };
  }
  const w = Number(outline.w);
  const h = Number(outline.h);
  if (!(w > 0) || !(h > 0)) return null;
  const cx = Number.isFinite(Number(outline.cx)) ? Number(outline.cx) : Number(object.x) || 0;
  const cy = Number.isFinite(Number(outline.cy)) ? Number(outline.cy) : Number(object.y) || 0;
  return {
    kind: "path",
    points: [
      { x: cx - w / 2, y: cy - h / 2 },
      { x: cx + w / 2, y: cy - h / 2 },
      { x: cx + w / 2, y: cy + h / 2 },
      { x: cx - w / 2, y: cy + h / 2 },
    ],
  };
}

/**
 * @param {any} objects
 * @param {any} point
 * @param {any} sheet
 */
export function hitDrawingObject(objects = [], point, sheet = 1) {
  if (!point) return null;
  const hits = (objects || []).filter((item) => (
    (item.sheet || 1) === sheet
    && item.selectable !== false
    && objectContainsPoint(item, point)
  ));
  hits.sort((a, b) => (KIND_RANK[a.objectKind] ?? 4) - (KIND_RANK[b.objectKind] ?? 4) || objectArea(a) - objectArea(b));
  return hits[0] || null;
}

/**
 * @param {any} objects
 * @param {any} point
 * @param {any} sheet
 */
export function enclosingRoom(objects = [], point, sheet = 1) {
  if (!point) return null;
  const rooms = (objects || []).filter((item) => (
    item.objectKind === "room"
    && (item.sheet || 1) === sheet
    && objectContainsPoint(item, point)
  ));
  rooms.sort((a, b) => objectArea(a) - objectArea(b));
  return rooms[0] || null;
}

/**
 * @param {any} object
 * @param {any} existingMarks
 */
export function materializeDrawingObject(object, existingMarks = []) {
  if (!object) return null;
  const linked = (existingMarks || []).find((mark) =>
    mark.objectId === object.objectId || mark.sourceObjectId === object.objectId || mark.id === object.sourceMarkId
  );
  if (linked) return { mark: linked, existing: true };
  const prediction = object.objectKind === "circuit" || object.objectKind === "room" || object.requiresClassification === true;
  return {
    existing: false,
    mark: {
      ...object,
      id: object.sourceMarkId || `mark:${object.objectId}`,
      sourceObjectId: object.objectId,
      source: object.objectKind === "recognized-device" ? "drawing-object" : "interactive-geometry",
      reviewStatus: object.requiresClassification ? "needs-classification" : (object.reviewStatus || "accepted"),
      detectSource: object.detectSource || "original-pdf",
      fillOpacity: object.fillOpacity ?? (object.objectKind === "room" ? 0.12 : 0.32),
      prediction,
      bidUse: prediction ? false : object.bidUse,
      typeCode: object.requiresClassification ? "UNKNOWN" : object.typeCode,
    },
  };
}
