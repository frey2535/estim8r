import { electricalSheetLooksLikePlan, findSheetId, parseSheetId, tradeFromSheetId } from "./sheetDiscipline.js";

const LEGEND_RE = /electrical\s+legend|lighting\s+legend|symbol\s+legend|\blegend\b|abbreviation/i;
const LIGHTING_SCHED_RE = /lighting\s+fixture\s+schedule|fixture\s+schedule|luminaire\s+schedule|lighting\s+schedule/i;
const DEVICE_SCHED_RE = /device\s+schedule|receptacle\s+schedule|switch\s+schedule/i;
const EQUIP_SCHED_RE = /(?:electrical|equipment|panel)\s+schedules?\b|mechanical\s+equipment/i;
const ONELINE_RE = /\b(?:electrical\s+)?riser(?:\s+diagram)?\b|one[\s-]?line(?:\s+diagram)?|single[\s-]?line/i;
const DETAIL_RE = /\b(?:electrical\s+)?(?:site\s+)?plan\s+details\b|\bsite\s+plan\s+details\b/i;
const SPEC_RE = /specification|general\s+notes|electrical\s+notes|abbreviations/i;
const PLAN_TITLE_RE = /\b(?:electrical\s+)?(?:lighting|power|receptacle|branch\s+power|floor)\s+plans?\b|\broof\s+power\b|\belectrical\s+(?:lighting|power)\b|\bpower\s*(?:&|and)\s*systems?\s+plans?\b/i;
const INDEX_RE = /\bdrawing\s+index\b|\bsheet\s+index\b|\bindex\s+of\s+drawings\b|\bthese\s+drawings\s+reflect\b/i;
const COVER_SHEET_RE = /\bcover\s*(?:sheet|\/)|^\s*cover\b|\bproject\s+cover\b|\btitle\s*sheet\b/i;
const COVERPLATE_RE = /\bcover\s*plates?\b/i;
const RENDERING_RE = /\b(?:artist'?s\s+)?rendering\b|\b3d\s+views?\b|\barchitectural\s+perspectives?\b/i;
const COMCHECK_RE = /\bcomcheck\b/i;
const SITE_ELECTRICAL_PLAN_RE = /\belectrical\s+site\s+plans?\b|\bsite\s+(?:electrical|lighting)\s+plans?\b|\bsite\s+lighting\s+plans?\b/i;
const SKIP = /^(symbol|symbols|description|type|manufacturer|model|remarks|notes|note|qty|quantity|quantities|mounting|voltage|watts|lamp|catalog|all|none|total)$/i;
const TYPE_RE = /^(?:type\s*)?([a-z]{1,3}\d{0,3}[a-z]{0,2}|\d{1,3}[a-z]{0,3})$/i;
const RESERVED_SCHEDULE_TYPES = new Set([
  "ALL", "NO", "YES", "NOT", "AND", "THE", "FOR", "SEE", "TYP", "TYPE",
  "QTY", "QUANTITY", "QUANTITIES", "NOTES", "NOTE", "TOTAL", "NONE",
  "NIC", "NTS", "NEW", "EXISTING", "OR", "OF", "TO", "PER", "EACH",
  "DS", "SF", "CF", "LF", "EA", "AFF", "AHJ", "NEC", "NFPA",
  "AC", "FFE", "ELEC", "EL", "MECH", "ARCH", "GEN", "PNL",
]);
const AREA_TYPE_RE = /\d[\d,]*\s*(?:sf|s\.f\.?|cf|lf)\b/i;
const JUNK_NOTE_TYPE_RE = /^(?:W\d+(?:-\d+)?|FX-?\d+|FD-?\d+|FDC|PIV)$/i;

function parseFraction(value) {
  const text = String(value || "").trim();
  if (!text) return 0;
  if (text.includes("/")) {
    const [a, b] = text.split("/").map(Number);
    return b ? a / b : 0;
  }
  return Number(text) || 0;
}

/**
 * @param {any} text
 */
export function parsePrintedScale(text) {
  const blob = String(text || "");
  const architectural = blob.match(/\b(\d+(?:\/\d+)?|\d*\.\d+)\s*"\s*=\s*(\d+)\s*'\s*(?:-\s*(\d+)\s*")?/i);
  if (architectural) {
    const drawingInches = parseFraction(architectural[1]);
    const feet = Number(architectural[2]) + (Number(architectural[3] || 0) / 12);
    if (drawingInches > 0 && feet > 0) return { drawingInches, realFeet: feet, label: architectural[0].replace(/\s+/g, " ").trim() };
  }
  return null;
}

/**
 * @param {any} page
 */
export function printedScaleCalibration(page) {
  const scale = page?.printedScale;
  const widthPt = Number(page?.widthPt) || 0;
  if (!scale?.drawingInches || !scale.realFeet || !widthPt) return null;
  const sheetWidthInches = widthPt / 72;
  const feetPerDrawingInch = scale.realFeet / scale.drawingInches;
  return {
    feet: sheetWidthInches * feetPerDrawingInch,
    percentLength: 100,
    source: "printed-scale",
    scaleLabel: scale.label,
  };
}

const STRONG_LEGEND_TITLE_RE = /\belectrical\s+(?:symbol\s+)?legend(?:\s*(?:and|&)\s*schedules?)?\b|\belectrical\s+legend\s+and\s+schedules\b|\bgeneral\s+notes\s*(?:&|and)\s*legends?\b/i;
const LIGHTING_PLAN_TITLE_RE = /\b(?:electrical\s+)?lighting(?:\s+floor)?\s+plans?\b|\bfloor\s+lighting\s+plans?\b/i;
const POWER_PLAN_TITLE_RE = /\broof\s+power\b|\b(?:electrical\s+)?power(?:\s+floor)?\s+plans?\b|\bbranch\s+power\s+plans?\b|\bpower\s*(?:&|and)\s*systems?\s+plans?\b/i;

/**
 * @param {any} text
 */
export function isPlanTitleText(text) {
  const blob = String(text || "");
  if (DETAIL_RE.test(blob) || ONELINE_RE.test(blob)) return false;
  return LIGHTING_PLAN_TITLE_RE.test(blob)
    || POWER_PLAN_TITLE_RE.test(blob)
    || PLAN_TITLE_RE.test(blob)
    || SITE_ELECTRICAL_PLAN_RE.test(blob);
}

/**
 * @param {any} text
 */
export function isIndexText(text) {
  const blob = String(text || "");
  if (INDEX_RE.test(blob)) return true;
  // Real floor plans cite many panel/room/sheet IDs. Only treat a bare ID
  // list as an index when the page is not already a lighting/power plan.
  if (isPlanTitleText(blob)) return false;
  const ids = blob.match(/\b[A-Z]{1,3}[- ]?\d{1,2}[.-]\d{2}[A-Z]?\b|\b[A-Z]{1,3}\d{3,4}[A-Z]?\b/gi) || [];
  return new Set(ids.map((id) => id.toUpperCase().replace(/[\s-]/g, ""))).size >= 8;
}

/**
 * @param {any} text
 */
export function isCoverOrRenderingText(text) {
  const blob = String(text || "");
  if (isIndexText(blob)) return false;
  if (LIGHTING_PLAN_TITLE_RE.test(blob) || POWER_PLAN_TITLE_RE.test(blob) || SITE_ELECTRICAL_PLAN_RE.test(blob)) {
    return false;
  }
  if (RENDERING_RE.test(blob)) return true;
  if (COVER_SHEET_RE.test(blob)) return true;
  if (COVERPLATE_RE.test(blob)) return false;
  return false;
}

/**
 * @param {any} page
 */
export function pageTextBlob(page) {
  const tokenText = (page?.tokens || []).map((token) => token.text).filter(Boolean);
  const parts = [page?.title, page?.sheetId, ...tokenText];
  if (!tokenText.length && page?.text) parts.push(page.text);
  return parts.filter(Boolean).join(" ");
}

/**
 * @param {any} value
 */
export function isJunkScheduleType(value) {
  const raw = String(value || "").trim();
  if (!raw) return true;
  if (AREA_TYPE_RE.test(raw) || /,/.test(raw) || /\bsf\b/i.test(raw)) return true;
  const key = raw.replace(/^type\s+/i, "").replace(/[.,;:()]+$/g, "").trim().toUpperCase();
  if (!key || RESERVED_SCHEDULE_TYPES.has(key)) return true;
  if (JUNK_NOTE_TYPE_RE.test(key.replace(/\s+/g, ""))) return true;
  return false;
}

/**
 * @param {any} value
 * @param {any} label
 */
export function isPrintedFixtureType(value, label = "") {
  if (isJunkScheduleType(value)) return false;
  const key = String(value || "").replace(/^type\s+/i, "").replace(/[.,;:()]+$/g, "").trim().toUpperCase();
  if (!/^(?:[A-Z]{1,3}\d{0,3}[A-Z]{0,2}|\d{1,3}[A-Z]{0,3}|GFI(?:\/WP)?)$/i.test(key)) return false;
  if (/\b(?:square\s*feet|quantit|all fixtures|do not|see note)\b/i.test(label)) return false;
  return true;
}

/**
 * @param {any} rows
 */
export function hasPrintedQtyHeader(rows = []) {
  return (rows || []).some((row) => {
    const text = String(row.text || "");
    if (/\bno\s+quantit/i.test(text)) return false;
    if (/\bquantities\b/i.test(text) && !/\bqty\b/i.test(text)) return false;
    if (text.split(/\s+/).length > 10) return false;
    return /\b(?:qty|quantity)\b/i.test(text);
  });
}

/**
 * @param {any} page
 */
export function looksLikeIndexPage(page) {
  if (!page) return false;
  if (page.kind === "index") return true;
  return isIndexText(pageTextBlob(page));
}

/**
 * @param {any} page
 */
export function looksLikeCoverOrRendering(page) {
  if (!page) return false;
  if (/^(cover|rendering|photo|title)$/i.test(String(page.kind || ""))) return true;
  const blob = pageTextBlob(page);
  if (isCoverOrRenderingText(blob)) return true;
  const id = page.sheetId || findSheetId(page.tokens || []);
  if (!id && !isPlanTitleText(blob) && !COMCHECK_RE.test(blob) && (page.tokens || []).length > 0 && (page.tokens || []).length <= 140) {
    if (/\bpreliminary\b|\bnot for construction\b|\bpermit set\b|\badd\s+\d+\s+set\b|\bcopyright\b/i.test(blob)) {
      return true;
    }
  }
  return false;
}

/**
 * @param {any} page
 */
export function looksLikeElectricalPlan(page) {
  if (!page) return false;
  if (looksLikeCoverOrRendering(page) || looksLikeIndexPage(page)) return false;
  const blob = pageTextBlob(page);
  if (COMCHECK_RE.test(blob)) return false;
  const id = page.sheetId || findSheetId(page.tokens || []);
  const fromId = tradeFromSheetId(id);
  if (fromId && fromId !== "electrical") return false;
  if (STRONG_LEGEND_TITLE_RE.test(blob) && !LIGHTING_PLAN_TITLE_RE.test(blob) && !POWER_PLAN_TITLE_RE.test(blob) && !SITE_ELECTRICAL_PLAN_RE.test(blob)) {
    return false;
  }
  if (/\babbreviations?\b/i.test(blob) && !LIGHTING_PLAN_TITLE_RE.test(blob) && !POWER_PLAN_TITLE_RE.test(blob)) {
    return false;
  }
  const electricalNamed = LIGHTING_PLAN_TITLE_RE.test(blob)
    || POWER_PLAN_TITLE_RE.test(blob)
    || SITE_ELECTRICAL_PLAN_RE.test(blob)
    || /\belectrical\s+(?:lighting|power|site)\b/i.test(blob);
  if (electricalNamed && !isIndexText(blob)) return true;
  if (electricalSheetLooksLikePlan(id)) {
    if (STRONG_LEGEND_TITLE_RE.test(blob) && !isPlanTitleText(blob)) return false;
    if (/\b(?:diagrams?\s*(?:&|and)\s*schedules?|panelboard\s+schedules?)\b/i.test(blob) && !isPlanTitleText(blob)) return false;
    return true;
  }
  return false;
}

/**
 * @param {any} text
 */
export function classifyPageText(text) {
  const blob = String(text || "");
  if (isIndexText(blob)) return "index";
  if (COMCHECK_RE.test(blob) && !isPlanTitleText(blob)) return "spec";
  if (isCoverOrRenderingText(blob)) return "cover";
  if (STRONG_LEGEND_TITLE_RE.test(blob) && !isPlanTitleText(blob)) return "legend";
  // Real plan sheets often carry fixture/equipment schedules in a side panel.
  // The plan title must win over schedule text or AI skips the entire floor plan.
  if (isPlanTitleText(blob) && !isIndexText(blob)) return "drawing";
  if (LIGHTING_SCHED_RE.test(blob)) return "lighting-schedule";
  if (DEVICE_SCHED_RE.test(blob)) return "device-schedule";
  if (EQUIP_SCHED_RE.test(blob)) return "equipment-schedule";
  if (ONELINE_RE.test(blob)) return "oneline";
  if (DETAIL_RE.test(blob)) return "detail";
  if (LEGEND_RE.test(blob)) return "legend";
  if (SPEC_RE.test(blob)) return "spec";
  return "other";
}

/**
 * @param {any} items
 * @param {any} viewport
 */
export function classifyPageItems(items = [], viewport = {}) {
  const width = Number(viewport?.width) || 1;
  const height = Number(viewport?.height) || 1;
  const full = (items || []).map((item) => String(item.str || "").trim()).filter(Boolean).join("\n");
  const titleBlock = (items || [])
    .filter((item) => (Number(item.x) || 0) >= width * 0.58 && (Number(item.y) || 0) >= height * 0.62)
    .map((item) => String(item.str || "").trim()).filter(Boolean).join(" ");
  if (isIndexText(titleBlock) || isIndexText(full)) return "index";
  if (isCoverOrRenderingText(titleBlock) && !isPlanTitleText(titleBlock)) return "cover";
  if (COMCHECK_RE.test(titleBlock) || (COMCHECK_RE.test(full) && !isPlanTitleText(titleBlock))) return "spec";
  if (STRONG_LEGEND_TITLE_RE.test(titleBlock) && !isPlanTitleText(titleBlock)) return "legend";
  if (isPlanTitleText(titleBlock)) return "drawing";
  return classifyPageText(full);
}

/**
 * @param {any} blob
 */
export function inferPlanTypeFromText(blob) {
  const text = String(blob || "");
  if (!text.trim()) return "";
  if (SITE_ELECTRICAL_PLAN_RE.test(text)) return "site";
  if (LIGHTING_PLAN_TITLE_RE.test(text)) return "lighting";
  if (POWER_PLAN_TITLE_RE.test(text)) return "power";
  if (STRONG_LEGEND_TITLE_RE.test(text) || (LEGEND_RE.test(text) && !isPlanTitleText(text))) return "";
  if (ONELINE_RE.test(text) || EQUIP_SCHED_RE.test(text) || DEVICE_SCHED_RE.test(text) || LIGHTING_SCHED_RE.test(text)) return "";
  // Short pump-house / level titles can name lighting without the word "plan".
  if (text.length <= 160 && /\blighting\b/i.test(text) && !POWER_PLAN_TITLE_RE.test(text)) return "lighting";
  return "";
}

/**
 * Common CD sets use E1.x for lighting plans and E2.x for power (121 Madison, Soccer).
 * @param {any} sheetId
 */
export function inferElectricalPlanTypeFromSheetId(sheetId) {
  const normalized = parseSheetId(String(sheetId || "")) || String(sheetId || "").trim().toUpperCase();
  const dotted = normalized.match(/^E(?:[A-Z]*)?(\d+)\.(\d+)/);
  if (!dotted) return "";
  const series = Number(dotted[1]);
  if (series === 1) return "lighting";
  if (series === 2) return "power";
  return "";
}

/**
 * @param {any} items
 * @param {any} viewport
 */
export function inferPlanType(items = [], viewport = {}) {
  const width = Number(viewport?.width) || 1;
  const height = Number(viewport?.height) || 1;
  const titleBlock = (items || [])
    .filter((item) => (Number(item.x) || 0) >= width * 0.5 && (Number(item.y) || 0) >= height * 0.58)
    .map((item) => String(item.str || "").trim()).filter(Boolean).join(" ");
  const fromTitle = inferPlanTypeFromText(titleBlock);
  if (fromTitle && fromTitle !== "site") return fromTitle;
  const full = (items || []).map((item) => String(item.str || "").trim()).filter(Boolean).join(" ");
  const fromFull = inferPlanTypeFromText(full);
  if (fromFull) return fromFull;
  return "";
}

/**
 * @param {any} page
 */
export function pagePlanType(page) {
  const explicit = String(page?.planType || "").trim().toLowerCase();
  if (explicit === "lighting" || explicit === "power" || explicit === "site") return explicit;
  const blob = [page?.title, page?.sheetId, ...(page?.tokens || []).map((token) => token.text)].filter(Boolean).join(" ");
  const fromText = inferPlanTypeFromText(blob);
  if (fromText) return fromText === "site" ? "site" : fromText;
  const fromSheet = inferElectricalPlanTypeFromSheetId(page?.sheetId || findSheetId(page?.tokens || []));
  return fromSheet || "";
}

/**
 * @param {any} items
 * @param {any} yTolerance
 */
/**
 * Cluster takeoff page tokens (0–100 sheet coordinates) into OCR rows.
 * @param {any} tokens
 * @param {number} yTolerance
 */
export function clusterPercentTokenRows(tokens = [], yTolerance = 1.35) {
  const sorted = [...tokens].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const token of sorted) {
    const text = String(token?.text || "").trim();
    if (!text) continue;
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - token.y) <= yTolerance) last.tokens.push(text);
    else rows.push({ y: token.y, tokens: [text] });
  }
  return rows.filter((row) => row.tokens.length);
}

/**
 * Parse legend / schedule symbols from an indexed AI page (post-OCR tokens).
 * @param {any} page
 */
export function parseDrawingSymbolsFromIndexedPage(page) {
  const symbols = [];
  const scheduleItems = [];
  if (!page) return { symbols, scheduleItems };
  const tokenBlob = (page.tokens || []).map((token) => token.text).filter(Boolean).join("\n");
  let kind = String(page.kind || "").toLowerCase();
  const inferred = classifyPageText(tokenBlob);
  if (kind === "drawing" || kind === "other") {
    if (inferred && inferred !== "other" && inferred !== "cover" && inferred !== "index") kind = inferred;
  }
  if (kind === "drawing") return { symbols, scheduleItems };
  const rows = clusterPercentTokenRows(page.tokens || []);
  if (rows.length < 2 && tokenBlob.trim().length < 12) return { symbols, scheduleItems };
  const pageNumber = Number(page.page) || 0;
  if (kind === "legend") {
    symbols.push(...parseLegendRows(rows, { hasQtyColumn: hasPrintedQtyHeader(rows) }).map((item) => ({ ...item, page: pageNumber })));
  }
  if (kind === "lighting-schedule" || kind === "device-schedule" || kind === "equipment-schedule" || kind === "spec") {
    scheduleItems.push(...parseScheduleRows(rows, kind).map((item) => ({ ...item, page: pageNumber })));
    if (kind === "spec" || kind === "legend") {
      symbols.push(...parseLegendRows(rows).map((item) => ({ ...item, page: pageNumber })));
    }
  }
  return { symbols, scheduleItems };
}

export function clusterTextRows(items, yTolerance = 3.5) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows = [];
  for (const item of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - item.y) <= yTolerance) {
      last.cells.push(item);
    } else {
      rows.push({ y: item.y, cells: [item] });
    }
  }
  return rows.map((row) => {
    const cells = [...row.cells].sort((a, b) => a.x - b.x);
    return {
      y: row.y,
      text: cells.map((cell) => cell.str.trim()).filter(Boolean).join(" "),
      tokens: cells.map((cell) => cell.str.trim()).filter(Boolean),
    };
  }).filter((row) => row.text);
}

/**
 * @param {any} rows
 * @param {any} options
 */
export function parseLegendRows(rows, options = {}) {
  const symbols = [];
  const hasQtyColumn = Boolean(options.hasQtyColumn || hasPrintedQtyHeader(rows));
  for (const row of rows) {
    const tokens = row.tokens;
    if (tokens.length < 2) continue;
    const abbr = tokens[0];
    if (SKIP.test(abbr) || abbr.length > 12 || isJunkScheduleType(abbr)) continue;
    const label = tokens.slice(1).join(" ").replace(/\s+/g, " ").trim();
    if (label.length < 4 || SKIP.test(label)) continue;
    const scheduleQty = isPrintedFixtureType(abbr, label)
      ? scheduleQuantityFromTokens(tokens, { hasQtyColumn, kind: "legend" })
      : null;
    symbols.push({
      id: `legend:${slug(abbr)}:${slug(label).slice(0, 40)}`,
      category: guessCategory(label),
      drawingCategory: "From drawing",
      label,
      abbr: abbr.slice(0, 10),
      source: "legend",
      ...(scheduleQty != null ? { scheduleQty } : {}),
    });
  }
  return uniqueById(symbols);
}

const VOLTAGE = new Set(["120", "208", "240", "277", "347", "480", "600"]);

/**
 * @param {any} tokens
 * @param {any} options
 */
export function scheduleQuantityFromTokens(tokens = [], options = {}) {
  const list = (tokens || []).map((token) => String(token || "").trim()).filter(Boolean);
  const qtyIndex = list.findIndex((token) => /^(qty|quantity)$/i.test(token));
  if (qtyIndex >= 0) {
    const parsed = parsePrintedQty(list[qtyIndex + 1]);
    if (parsed != null) return parsed;
  }
  if (!options.hasQtyColumn && options.kind !== "legend") return null;
  return parsePrintedQty(list[list.length - 1]);
}

function parsePrintedQty(text) {
  const raw = String(text || "").trim();
  if (!/^\d{1,3}$/.test(raw)) return null;
  if (VOLTAGE.has(raw)) return null;
  const value = Number(raw);
  if (value < 1 || value > 500) return null;
  return value;
}

/**
 * @param {any} rows
 * @param {any} source
 * @param {any} options
 */
export function parseScheduleRows(rows, source, options = {}) {
  const items = [];
  const hasQtyColumn = Boolean(options.hasQtyColumn || hasPrintedQtyHeader(rows));
  for (const row of rows) {
    const tokens = row.tokens;
    if (!tokens.length) continue;
    let type = "";
    let rest = tokens;
    const first = tokens[0].replace(/\.$/, "").replace(/^['"‘’“”`]+|['"‘’“”`]+$/g, "");
    const typed = first.match(TYPE_RE);
    if (typed && !SKIP.test(first) && !isJunkScheduleType(typed[1])) {
      type = typed[1].toUpperCase();
      rest = tokens.slice(1);
    } else if (/^type$/i.test(tokens[0]) && tokens[1] && TYPE_RE.test(tokens[1]) && !isJunkScheduleType(tokens[1])) {
      type = tokens[1].toUpperCase();
      rest = tokens.slice(2);
    }
    if (!type) continue;
    const label = rest.join(" ").replace(/\s+/g, " ").trim();
    if (!label || SKIP.test(label) || label.length < 3) continue;
    if (!isPrintedFixtureType(type, label)) continue;
    const scheduleQty = scheduleQuantityFromTokens(tokens, { hasQtyColumn, kind: options.kind || source });
    items.push({
      id: `sched:${source}:${type}:${slug(label).slice(0, 40)}`,
      category: guessCategory(label) || (source === "equipment-schedule" ? "Equipment" : source === "device-schedule" ? "Receptacles" : "Lighting"),
      drawingCategory: "From drawing",
      label: `Type ${type} — ${label}`,
      abbr: type,
      type,
      source,
      ...(scheduleQty != null ? { scheduleQty } : {}),
    });
  }
  return uniqueById(items);
}

export async function extractPdfPage(pdf, pageNumber) {
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();
  const viewport = page.getViewport({ scale: 1 });
  const items = (content.items || []).map((item) => {
    const [x, y] = viewport.convertToViewportPoint(item.transform?.[4] ?? 0, item.transform?.[5] ?? 0);
    return { str: String(item.str || ""), x, y, w: item.width || 0 };
  }).filter((item) => item.str.trim());
  return { items, viewport, page };
}

export async function extractPdfPageItems(pdf, pageNumber) {
  const { items } = await extractPdfPage(pdf, pageNumber);
  return items;
}

export async function readDrawingDocuments(fileBytes, options = {}) {
  const empty = { pages: [], symbols: [], scheduleItems: [], notes: [], titleBlock: null };
  if (!fileBytes) return empty;
  const { getPdfDocument } = await import("@/lib/pdf-document");
  const { parseTitleBlock, titleBlockRowsFromItems } = await import("@/domain/estimate/fromDrawings");
  const supplied = options.extractedPages;
  const indexedPages = options.indexedPages || [];
  const pdf = supplied ? null : await getPdfDocument(fileBytes);
  const pages = [];
  const symbols = [];
  const scheduleItems = [];
  const notes = [];
  const titleParts = [];
  let ocrWorker = null;
  let createWorker = null;

  try {
    for (let pageNumber = 1; pageNumber <= (supplied ? supplied.length : pdf.numPages); pageNumber += 1) {
    const extracted = supplied ? supplied[pageNumber - 1] : await extractPdfPage(pdf, pageNumber);
    let { items, viewport, page } = extracted;
    let ocrUsed = Boolean(extracted.ocrUsed);
    if (extracted.ocrError) notes.push(`Sheet ${pageNumber} OCR could not complete: ${extracted.ocrError}.`);
    // Scanned/print-to-PDF sheets have no text layer. Automatically OCR these
    // pages so sheet titles, legends, schedules and notes enter the same
    // downstream classification pipeline as searchable PDFs.
    if (!supplied && (items.length < 3 || items.map((item) => item.str).join(" ").trim().length < 12)) {
      try {
        if (!createWorker) {
          const tesseract = await import("tesseract.js");
          createWorker = tesseract.createWorker;
          ocrWorker = await createWorker("eng");
        }
        const renderScale = 2;
        const renderViewport = page.getViewport({ scale: renderScale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.ceil(renderViewport.width));
        canvas.height = Math.max(1, Math.ceil(renderViewport.height));
        const context = canvas.getContext("2d", { alpha: false });
        if (context) {
          await page.render({ canvasContext: context, viewport: renderViewport }).promise;
          const { ocrResultWords, ocrWordsToPdfItems } = await import("./ocrText.js");
          const result = await ocrWorker.recognize(canvas, {}, { blocks: true });
          const words = ocrResultWords(result);
          items = ocrWordsToPdfItems(words, renderScale);
          ocrUsed = items.length > 0;
        }
        canvas.width = 1;
        canvas.height = 1;
      } catch (error) {
        notes.push(`Sheet ${pageNumber} OCR could not complete: ${error?.message || "unknown OCR error"}.`);
      }
    }
    const rows = clusterTextRows(items);
    const text = rows.map((row) => row.text).join("\n");
    const kind = classifyPageItems(items, viewport);
    pages.push({ page: pageNumber, kind, textLength: text.length, text, widthPt: viewport.width, heightPt: viewport.height, printedScale: parsePrintedScale(text), ocrUsed });
    const titleRows = titleBlockRowsFromItems(items, viewport);
    const titleText = titleRows.join("\n");
    if (pageNumber <= 3 || /title\s+sheet|cover\s+sheet/i.test(text) || /title\s+sheet|cover\s+sheet/i.test(titleText)) {
      if (titleText.trim()) titleParts.push(titleText);
    }

  if (indexedPages.length) {
    const indexed = indexedPages[pageNumber - 1];
    if (indexed?.tokens?.length) {
      const parsed = parseDrawingSymbolsFromIndexedPage(indexed);
      symbols.push(...parsed.symbols);
      scheduleItems.push(...parsed.scheduleItems);
    }
  }

  if (kind === "drawing") continue;
    if (items.length < 3 || text.trim().length < 12) {
      notes.push(`Sheet ${pageNumber} looks like a ${kind.replaceAll("-", " ")} but has no extractable text layer. Type devices in manually — Estim8r will not invent them.`);
      continue;
    }
    if (kind === "legend") symbols.push(...parseLegendRows(rows, { hasQtyColumn: hasPrintedQtyHeader(rows) }).map((item) => ({ ...item, page: pageNumber })));
    if (kind === "lighting-schedule" || kind === "device-schedule" || kind === "equipment-schedule" || kind === "spec") {
      scheduleItems.push(...parseScheduleRows(rows, kind).map((item) => ({ ...item, page: pageNumber })));
      if (kind === "spec" || String(kind) === "legend") {
        symbols.push(...parseLegendRows(rows).map((item) => ({ ...item, page: pageNumber })));
      }
    }
    }
  } finally {
    await ocrWorker?.terminate?.();
  }

  return {
    pages,
    symbols: uniqueById(symbols),
    scheduleItems: uniqueById(scheduleItems),
    notes,
    titleBlock: parseTitleBlock(titleParts.join("\n\n")),
  };
}

/**
 * @param {any} docs
 */
export function drawingSymbolsFromDocs(docs) {
  const fromLegend = docs?.symbols || [];
  const fromSched = (docs?.scheduleItems || []).map((item) => ({
    id: item.id,
    category: item.drawingCategory || "From drawing",
    takeoffCategory: item.category,
    label: item.label,
    abbr: item.abbr,
    source: item.source,
    page: item.page,
  }));
  return uniqueById([
    ...fromLegend.map((item) => ({
      ...item,
      category: item.drawingCategory || "From drawing",
      takeoffCategory: item.category,
    })),
    ...fromSched,
  ]);
}

function guessCategory(label) {
  const text = label.toLowerCase();
  if (/water closet|\burinal\b|lavatory|\bsink\b|floor drain|cleanout|hose bibb|plumbing/.test(text)) return "Plumbing";
  if (/\bahu\b|vav box|boiler|chiller|\bpump\b|mechanical/.test(text)) return "Mechanical";
  if (/manhole|catch basin|storm inlet|\bcurb\b|paving/.test(text)) return "Civil";
  if (/\bcolumn\b|footing|\bbrace\b|grid line/.test(text)) return "Structural";
  if (/recept|outlet|gfci|duplex|twist/.test(text)) return "Receptacles";
  if (/light|fixture|troffer|luminaire|exit|emerg|pole|flood|pendant|can /.test(text)) return "Lighting";
  if (/switch|dimmer|occup|sensor|photocell/.test(text)) return "Switches";
  if (/panel|transformer|switchboard|mcc|ats|generator/.test(text)) return "Panels / MCC";
  if (/conduit|emt|imc|raceway|tray/.test(text)) return "Raceway";
  if (/fire|smoke|strobe|horn|pull/.test(text)) return "Fire Alarm";
  if (/data|voice|camera|wap|speaker/.test(text)) return "Low Voltage";
  if (/hvac|condensing|fan-coil|unit heater/.test(text)) return "HVAC";
  if (/\b(?:vent|exhaust)\s*fans?\b/.test(text)) return "Equipment";
  if (/motor|junction|pull box|equipment connection/.test(text)) return "Equipment";
  return "";
}

function slug(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function uniqueById(list) {
  const seen = new Set();
  return list.filter((item) => {
    if (!item?.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}
