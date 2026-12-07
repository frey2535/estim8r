import { isPrintedFixtureType, looksLikeElectricalPlan, parseScheduleRows, scheduleQuantityFromTokens } from "./drawing-docs.js";
import { isAutoBidEligibleMark } from "./detectionRecord.js";
import { electricalSheetLooksLikePlan, pageMatchesTrade, tradeFromSheetId } from "./sheetDiscipline.js";
import { isAbbreviationJunkType, isNonPlanSheetKind, isNotesOrTitleBand, normalizeTypeMark, taggedEquipmentCode } from "./symbolDetection.js";

export { scheduleQuantityFromTokens };

/**
 * @param {any} value
 */
export function typeKey(value) {
  const tagged = taggedEquipmentCode(value);
  if (tagged) return tagged;
  const text = normalizeTypeMark(value).toUpperCase();
  if (text === "GFIWP" || text === "WPGFI" || text === "GFI/WP") return "GFI/WP";
  return text;
}

/**
 * @param {any} mark
 */
export function markTypeKey(mark) {
  const typed = typeKey(mark?.typeCode || mark?.abbr);
  if (typed && typed !== "?" && typed !== "UNKNOWN" && !isAbbreviationJunkType(typed) && isPrintedFixtureType(typed)) {
    return typed;
  }
  const symbol = normalizeTypeMark(mark?.symbol).toUpperCase();
  const category = String(mark?.category || "");
  const label = String(mark?.symbolLabel || "");
  if (isAbbreviationJunkType(typed) || isAbbreviationJunkType(symbol)) return "";
  const receptacle = /recept|duplex|gfi/i.test(`${symbol} ${category} ${label}`);
  if (receptacle) {
    if (/gfi/i.test(`${symbol} ${label} ${typed}`)) return "GFI";
    if (/\bWP\b/.test(symbol) || /^WP$/i.test(typed)) return "WP";
    if (/\bSP\b/.test(symbol) || /^SP$/i.test(typed)) return "SP";
    return "R";
  }
  if (symbol && symbol !== "UNKNOWN" && symbol !== "?" && isPrintedFixtureType(symbol) && !isAbbreviationJunkType(symbol)) {
    return typeKey(symbol);
  }
  if (/switch/i.test(category) && typed && !isAbbreviationJunkType(typed)) return typed;
  return "";
}

/**
 * @param {any} mark
 * @param {any} pageKinds
 * @param {any} pages
 */
export function sheetAllowsPlanCount(mark, pageKinds = {}, pages = []) {
  const page = (pages || []).find((item) => Number(item.page) === Number(mark?.sheet));
  if (page) {
    const kind = String(page.kind || "").toLowerCase();
    const discipline = String(page.discipline || "").toLowerCase();
    // "other" is an uncertain classifier result, not proof that a page is
    // non-plan. Check positive electrical-plan evidence before applying the
    // broad non-plan-kind predicate (which includes "other").
    if (/schedule|legend|detail|riser|one.?line|spec|cover|index|rendering|photo|comcheck/.test(kind)) return false;
    if (discipline && discipline !== "electrical") return false;
    if (looksLikeElectricalPlan(page)) return true;
    // Match the permissive CAD/geometry fallback used by shouldScanWithDictionary.
    // A weak or missing title must not cause reconciliation to throw away marks
    // from an E1xx-E4xx electrical plan that the AI scan already accepted.
    const sheetId = page.sheetId || "";
    if (electricalSheetLooksLikePlan(sheetId) && (page.paths || []).length >= 12) return true;
    if ((kind === "drawing" || pageKinds?.[mark?.sheet] === "drawing")
      && (discipline === "electrical" || tradeFromSheetId(sheetId) === "electrical" || looksLikeElectricalPlan(page))) return true;
    return false;
  }
  const kind = pageKinds?.[mark?.sheet];
  if (kind === "drawing") return true;
  if (isNonPlanSheetKind(kind)) return false;
  return true;
}

/**
 * @param {any} mark
 * @param {any} pageKinds
 * @param {any} pages
 */
export function isPlanCountMark(mark, pageKinds = {}, pages = []) {
  if (!mark) return false;
  if (mark.type !== "count" && mark.type !== "drop") return false;
  if (mark.source === "legend") return false;
  // AI candidates awaiting confirmation must never inflate the estimate total.
  // Reconciliation must use the same bid-eligibility gate as the quantity rollup:
  // unresolved and unpaintable AI candidates cannot become counted plan devices.
  if (!isAutoBidEligibleMark(mark)) return false;
  if (isNotesOrTitleBand(mark)) return false;
  if (!sheetAllowsPlanCount(mark, pageKinds, pages)) return false;
  const key = markTypeKey(mark);
  if (!key || isAbbreviationJunkType(key)) return false;
  return true;
}

function tokenRows(tokens = []) {
  const sorted = [...tokens].sort((a, b) => (Number(a.y) || 0) - (Number(b.y) || 0) || (Number(a.x) || 0) - (Number(b.x) || 0));
  const rows = [];
  for (const token of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs((Number(token.y) || 0) - last.y) <= 1.2) last.tokens.push(token);
    else rows.push({ y: Number(token.y) || 0, tokens: [token] });
  }
  return rows.map((row) => {
    const cells = row.tokens.map((token) => String(token.text || "").trim()).filter(Boolean);
    return { y: row.y, tokens: cells, text: cells.join(" ") };
  }).filter((row) => row.text);
}

/**
 * @param {any} pages
 * @param {any} trade
 */
export function scheduleItemsFromPages(pages, trade) {
  const items = [];
  for (const page of pages || []) {
    const kind = String(page.kind || "");
    if (!kind.includes("schedule") && kind !== "legend") continue;
    if (trade && !pageMatchesTrade(page, trade)) continue;
    const rows = tokenRows(page.tokens || []);
    const parsed = parseScheduleRows(rows, kind || "legend", { kind });
    items.push(...parsed.filter((item) => isPrintedFixtureType(item.type || item.abbr, item.label)));
  }
  return items;
}

/**
 * @param {Record<string, any>} marks
 */
export function reconcilePlanToSchedule({ marks, scheduleItems = [], pages = [], pageKinds = {}, trade } = {}) {
  const planCounts = new Map();
  for (const mark of marks || []) {
    if (!isPlanCountMark(mark, pageKinds, pages)) continue;
    const key = markTypeKey(mark);
    if (!key) continue;
    planCounts.set(key, (planCounts.get(key) || 0) + 1);
  }

  const fromPages = pages.length ? scheduleItemsFromPages(pages, trade) : [];
  const schedule = new Map();
  for (const item of [...fromPages, ...scheduleItems]) {
    const raw = item.type || item.abbr;
    const key = typeKey(raw);
    const qty = item.scheduleQty;
    if (!key || qty == null) continue;
    if (!isPrintedFixtureType(raw, item.label)) continue;
    const previous = schedule.get(key);
    if (previous == null || qty > previous) schedule.set(key, qty);
  }

  const keys = [...new Set([...planCounts.keys(), ...schedule.keys()])].sort();
  const rows = keys.map((type) => {
    const planCount = planCounts.get(type) || 0;
    const scheduleQty = schedule.has(type) ? schedule.get(type) : null;
    let status = "plan-only";
    if (scheduleQty != null) {
      if (planCount === scheduleQty) status = "match";
      else if (planCount < scheduleQty) status = "short";
      else status = "over";
    }
    return {
      type,
      planCount,
      scheduleQty,
      persistedCount: planCount,
      status,
    };
  });

  return {
    rows,
    persistedCount: [...planCounts.values()].reduce((sum, value) => sum + value, 0),
    discrepancyCount: rows.filter((row) => row.status === "short" || row.status === "over").length,
  };
}

/**
 * @param {any} result
 */
export function describeReconciliation(result) {
  if (!result?.rows?.length) return "No schedule quantities were printed next to legend types. Plan counts stay as the takeoff.";
  if (!result.discrepancyCount) {
    return `Plan counts match the printed schedule quantities for ${result.rows.length} type${result.rows.length === 1 ? "" : "s"}. Takeoff still uses the plan detections.`;
  }
  return `${result.discrepancyCount} type${result.discrepancyCount === 1 ? "" : "s"} differ from the printed schedule quantity. The takeoff keeps the plan count, not the legend total.`;
}
