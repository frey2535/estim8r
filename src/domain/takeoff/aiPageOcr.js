import { inferElectricalPlanTypeFromSheetId, looksLikeElectricalPlan } from "./drawing-docs.js";
import { electricalSheetLooksLikePlan, tradeFromSheetId } from "./sheetDiscipline.js";

const LEGEND_KINDS = new Set([
  "legend",
  "lighting-schedule",
  "device-schedule",
  "equipment-schedule",
]);

/**
 * Title-block crop for a fast sheet-id pass on image-only PDFs.
 */
export const TITLE_BLOCK_CROP = { xMin: 0.52, yMin: 0.55 };

/**
 * Whether a sparse page needs a full-page OCR pass (not just the title block).
 * @param {{ kind?: string, discipline?: string, sheetId?: string, tokens?: { text?: string }[] }} page
 * @param {{ trade?: string }} options
 */
export function shouldRunFullPageOcr(page, options = {}) {
  if (!page) return false;
  const kind = String(page.kind || "").toLowerCase();
  if (LEGEND_KINDS.has(kind)) return true;
  const sheetId = page.sheetId || "";
  const fromId = tradeFromSheetId(sheetId);
  const discipline = String(page.discipline || "").toLowerCase();
  if (discipline === "electrical" || fromId === "electrical") return true;
  if (looksLikeElectricalPlan(page)) return true;
  const trade = String(options.trade || "").toLowerCase();
  if (trade === "electrical") {
    const nonElectrical = discipline && discipline !== "unknown" && discipline !== "electrical" && fromId !== "electrical";
    if (nonElectrical && !LEGEND_KINDS.has(kind)) return false;
    if (fromId === "electrical" || looksLikeElectricalPlan({ sheetId, tokens: page.tokens, kind })) return true;
    if (inferElectricalPlanTypeFromSheetId(sheetId) || electricalSheetLooksLikePlan(sheetId)) return true;
    if (!discipline || discipline === "unknown") return false;
  }
  return false;
}

/**
 * Skip vector extraction during electrical takeoff on sheets that cannot be plans.
 * @param {{ discipline?: string, sheetId?: string, kind?: string }} page
 * @param {{ trade?: string }} options
 */
export function shouldSkipPageGeometry(page, options = {}) {
  if (String(options.trade || "").toLowerCase() !== "electrical") return false;
  const discipline = String(page?.discipline || "").toLowerCase();
  const fromId = tradeFromSheetId(page?.sheetId || "");
  if (fromId === "electrical") return false;
  if (discipline === "electrical" || !discipline || discipline === "unknown") return false;
  if (LEGEND_KINDS.has(String(page?.kind || "").toLowerCase())) return false;
  return true;
}