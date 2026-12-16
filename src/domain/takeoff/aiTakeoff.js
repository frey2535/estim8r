import { attachDetectionRecord, isReviewOnlyMark, labelLocationFromToken, nearbyCircuitTag, reviewCandidateMark, REVIEW_VISUAL_THRESHOLD } from "./detectionRecord.js";
import { applyDeviceTypeColors, isUsablePaintOutline, paintDeviceOutline } from "./deviceStyles.js";
import { findSheetId, isSheetChrome, pageDiscipline, pageMatchesTrade, tradeFromSheetId } from "./sheetDiscipline.js";
import {
  fixtureSizeFromWholeToken,
  isCanDeviceText,
  isLightingFixtureCode,
  isNonPlanSheetKind,
  isNotesOrTitleBand,
  isPlanInterior,
  isPlotStampToken,
  isQuotedTypeMark,
  isReferenceCallout,
  isTitleBlockLetter,
  isTitleBlockRegion,
  normalizeTypeMark,
  persistedPlanDeviceCount,
  isPersistedPlanDetection,
  resolveCanSymbol,
  shouldAcceptPlanToken,
  taggedEquipmentCode,
} from "./symbolDetection.js";
import { DETECT_SOURCE_ORIGINAL_PDF } from "./accuracyReview.js";
import { describeReconciliation, reconcilePlanToSchedule } from "./countReconciliation.js";
import { extractSheetNotes, notesToMarks } from "./sheetNotes.js";
import { isPlanTitleText, looksLikeCoverOrRendering, looksLikeElectricalPlan, looksLikeIndexPage, pagePlanType } from "./drawing-docs.js";
import { associateGeometry, assembleTrofferNearTag, assignExclusiveGeometry, containsPoint, isAdjacentThinFixtureBar, looksLikeRecessedCanBody, placeOnSymbolGeometry, shapeHintFromLabel, tagAdjacentToSymbolBody, tagOnSymbolGeometry } from "./vectorSymbols.js";
import { orthogonalizePolyline } from "./ortho.js";
import { attachConfirmedGeometryPrototypes, attachFragmentPrototypes, attachLegendGeometryPrototypes, attachPowerGlyphPrototypes, attachProjectPrototypes, entryFamily, findNearbyOccupancyGlyph, findNearbyReceptacleGlyph, isEmergencyHatch, isHatchedFixture, isHatchTickCluster, looksLikeHexNoteGlyph, looksLikeOccupancyGlyph, nearbyLegendEntry, paintableGlyphOutline, recoverMissedLegendSymbols, scanPageByLegendGeometry, scanUnlabeledPowerGlyphs, snapToEntryPrototype, symbolBodyOutline } from "./legendGeometry.js";
import { matchRasterToLegend, rasterCandidatesFromPage } from "./rasterSymbols.js";
import { ANCHOR_SYMBOL_IDS, DEFAULT_MAX_HOMERUNS } from "./trades.js";
import { buildTradeSearchManifest, legendEntryAppliesToPlan } from "./searchManifest.js";
import { dedupePhysicalSymbols } from "./takeoffQuality.js";
import { pagesIncludedInTakeoff } from "./interactiveSheet.js";

const STOP = new Set(["the", "and", "for", "with", "from", "this", "that", "sheet", "note", "see", "typ", "all", "new", "nic", "nts", "rev"]);
const TYPE_CODE = /^(?:[A-Z]{1,3}\d{0,2}[A-Z]?|\d{1,2}[A-Z]?)$/i;
const SECTION_WORD = /^(section|sections|conduit|run|detail|det)$/i;
const SECTION_PHRASE = /(?:conduit\s*)?(?:section|run)s?\s*([a-z])\b|\b([a-z])\s*(?:conduit|section)s?\b/i;
export const DEFAULT_CLUSTER_RADIUS = 22;

const SYNONYMS = [
  { test: /padmount|padmounted|padtx/, id: "pad-tx" },
  { test: /transformer|xfmr/, id: "transformer" },
  { test: /groundrod|groundingelectrode|groundgrid|grounding/, id: "ground-rod" },
  { test: /sitelight|arealight|polelight/, id: "site-pole" },
  { test: /ventfan/, id: "vf" },
  { test: /exhaustfan/, id: "ef" },
];

/**
 * @param {any} text
 */
export function normalizeTakeoffText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[′’'`"]/g, "")
    .replace(/[×✕✖]/g, "x")
    .replace(/[^a-z0-9x]+/g, "");
}

function findById(symbols, id) {
  return (symbols || []).find((item) => item.id === id) || null;
}

function findFixtureBySize(symbols, key) {
  const lighting = (symbols || []).filter((item) => item.category === "Lighting");
  return lighting.find((item) => item.id === key)
    || lighting.find((item) => normalizeTakeoffText(item.abbr) === key)
    || null;
}

function fixtureSizeKey(text) {
  const compact = normalizeTakeoffText(text);
  const size = compact.match(/(\d{1,2})x(\d{1,2})/);
  if (!size) return "";
  return `${Number(size[1])}x${Number(size[2])}`;
}

function findFixtureInText(symbols, text, options = {}) {
  if (isReferenceCallout(text)) return null;
  if (isCanDeviceText(text)) return resolveCanSymbol(symbols);
  const whole = fixtureSizeFromWholeToken(text);
  if (whole) return findFixtureBySize(symbols, whole);
  if (!options.allowEmbedded) return null;
  const compact = normalizeTakeoffText(text);
  let best = null;
  let bestScore = -1;
  for (let index = 0; index < compact.length; index += 1) {
    const size = compact.slice(index).match(/^(\d{1,2})x(\d{1,2})/);
    if (!size) continue;
    const key = `${Number(size[1])}x${Number(size[2])}`;
    const symbol = findFixtureBySize(symbols, key);
    if (!symbol) continue;
    const before = index === 0 ? "" : compact[index - 1];
    const boundary = index === 0 || !/\d/.test(before);
    const score = (boundary ? 2 : 0) + (symbol.id === key ? 1 : 0);
    if (score > bestScore) {
      best = symbol;
      bestScore = score;
    }
  }
  if (best) return best;
  const stripped = compact.replace(/^[a-z]{1,3}\d{0,2}(?=\d)/, "");
  if (stripped !== compact) return findFixtureBySize(symbols, fixtureSizeKey(stripped));
  return null;
}

function findLabelMatch(symbols, text) {
  const compact = normalizeTakeoffText(text);
  if (!compact) return null;
  let best = null;
  let bestLen = 0;
  for (const item of symbols || []) {
    if (item.category === "Raceway") continue;
    const label = normalizeTakeoffText(item.label);
    if (label.length < 6 || !compact.includes(label)) continue;
    if (label.length > bestLen) {
      best = item;
      bestLen = label.length;
    }
  }
  return best;
}

function findSynonym(symbols, text) {
  const compact = normalizeTakeoffText(text);
  if (!compact) return null;
  for (const row of SYNONYMS) {
    if (!row.test.test(compact)) continue;
    const hit = findById(symbols, row.id);
    if (hit) return hit;
  }
  return null;
}

/**
 * @param {any} pages
 * @param {any} symbols
 * @param {any} trade
 */
export function fixtureAliasesFromSchedules(pages, symbols, trade) {
  const aliases = [];
  const seen = new Set();
  for (const page of pages || []) {
    const kind = String(page.kind || "");
    if (!kind.includes("schedule") && kind !== "legend") continue;
    if (trade && !pageMatchesTrade(page, trade)) {
      const discipline = pageDiscipline(page);
      if (discipline && discipline !== "unknown") continue;
    }
    const rows = [];
    const sorted = [...(page.tokens || [])].sort((a, b) => a.y - b.y || a.x - b.x);
    for (const token of sorted) {
      const last = rows[rows.length - 1];
      if (last && Math.abs(last.y - token.y) <= 1.2) last.tokens.push(token);
      else rows.push({ y: token.y, tokens: [token] });
    }
    for (const row of rows) {
      const blob = row.tokens.map((token) => token.text).join(" ");
      const symbol = (isCanDeviceText(blob) && resolveCanSymbol(symbols))
        || findFixtureInText(symbols, blob, { allowEmbedded: true })
        || findLabelMatch(symbols, blob)
        || findSynonym(symbols, blob);
      if (!symbol) continue;
      const taken = new Set((symbols || []).map((item) => normalizeTakeoffText(item.abbr)).filter((abbr) => abbr.length >= 2));
      for (const token of row.tokens) {
        const typeAnchor = row.tokens.findIndex((item) => /^type$/i.test(String(item.text || "").trim()));
        const codeToken = typeAnchor >= 0 ? row.tokens[typeAnchor + 1] : row.tokens[0];
        if (!codeToken || token !== codeToken) continue;
        const code = normalizeTypeMark(token.text);
        if (!TYPE_CODE.test(code) || fixtureSizeKey(code) === symbol.id) continue;
        if (/^\d+W$/i.test(code)) continue;
        if (isLegendQuantityCode(code, row.tokens)) continue;
        if (taken.has(normalizeTakeoffText(code))) continue;
        const id = code.toUpperCase();
        if (seen.has(id)) continue;
        seen.add(id);
        aliases.push({ code: id, symbol });
      }
    }
  }
  return aliases;
}

/**
 * @param {any} drawingSymbols
 * @param {any} catalogSymbols
 */
function equipmentAliasesFromRiserSchedules(pages, catalogSymbols, trade) {
  if (trade && trade !== "electrical") return [];
  const aliases = [];
  const seen = new Set();
  for (const page of pages || []) {
    if (String(page.kind || "").toLowerCase() !== "oneline") continue;
    if (!pageMatchesTrade(page, "electrical")) continue;
    const tokens = page.tokens || [];
    // E3.01-style riser sheets may contain a motor/equipment schedule even
    // though the overall page classifier calls the sheet a one-line diagram.
    const hasMotorSchedule = tokens.some((token) => /^motor$/i.test(String(token.text || "").trim()));
    if (!hasMotorSchedule) continue;
    for (const token of tokens) {
      const match = String(token.text || "").trim().match(/^(EF|VF)-?\d+$/i);
      if (!match) continue;
      const code = match[1].toUpperCase();
      if (seen.has(code)) continue;
      const symbol = (catalogSymbols || []).find((item) => (
        String(item.id || "").toLowerCase() === code.toLowerCase()
        || String(item.abbr || "").toUpperCase() === code
      )) || findSynonym(catalogSymbols, code === "EF" ? "exhaust fan" : "vent fan");
      if (!symbol) continue;
      seen.add(code);
      aliases.push({
        code,
        symbol,
        legend: { ...token, label: code === "EF" ? "Exhaust fan" : "Vent fan", source: "equipment-schedule", page: page.page },
      });
    }
  }
  return aliases;
}

export function aliasesFromDrawingSymbols(drawingSymbols, catalogSymbols) {
  const aliases = [];
  const seen = new Set();
  for (const item of drawingSymbols || []) {
    const code = normalizeTypeMark(item.abbr || item.type || "");
    if (!code || (!TYPE_CODE.test(code) && !/^GFI\/WP$/i.test(code))) continue;
    const id = code.toUpperCase();
    if (seen.has(id)) continue;
    const resolved = (isCanDeviceText(item.label) && resolveCanSymbol(catalogSymbols))
      || findFixtureInText(catalogSymbols, item.label || "", { allowEmbedded: true })
      || findLabelMatch(catalogSymbols, item.label || "")
      || findSynonym(catalogSymbols, item.label || "")
      || item;
    seen.add(id);
    aliases.push({
      code: id,
      legend: item,
      symbol: {
        ...resolved,
        category: resolved.takeoffCategory || (resolved.category === "From drawing" ? item.takeoffCategory || item.category : resolved.category),
        takeoffCategory: resolved.takeoffCategory || item.takeoffCategory || resolved.category,
      },
    });
  }
  return aliases;
}

function isLegendQuantityCode(code, rowTokens = []) {
  if (!/^\d{2,3}$/.test(code)) return false;
  return (rowTokens || []).some((token) => {
    const text = String(token.text || "").trim().replace(/^type\s+/i, "");
    return TYPE_CODE.test(text) && !/^\d+$/.test(text);
  });
}

function mergeAliases(...lists) {
  const seen = new Set();
  const merged = [];
  for (const list of lists) {
    for (const alias of list || []) {
      const id = String(alias.code || "").toUpperCase();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      merged.push(alias);
    }
  }
  return merged;
}

function usableDrawingSymbols(drawingSymbols, pages, trade) {
  return (drawingSymbols || []).filter((item) => {
    if (!item.page) return true;
    const source = (pages || []).find((page) => page.page === item.page);
    if (!source || pageMatchesTrade(source, trade)) return true;
    const discipline = pageDiscipline(source);
    return !discipline || discipline === "unknown";
  });
}

/**
 * @param {any} pages
 * @param {any} drawingSymbols
 * @param {any} catalogSymbols
 * @param {any} trade
 */
export function legendDictionaryFromPages(pages, drawingSymbols, catalogSymbols, trade) {
  const usableDrawing = usableDrawingSymbols(drawingSymbols, pages, trade);
  const aliases = mergeAliases(
    aliasesFromDrawingSymbols(usableDrawing, catalogSymbols),
    fixtureAliasesFromSchedules(pages, catalogSymbols, trade),
    equipmentAliasesFromRiserSchedules(pages, catalogSymbols, trade),
  );
  const entries = aliases.map((alias) => ({
    code: alias.code,
    symbol: alias.symbol,
    legend: alias.legend || null,
    shapeHint: shapeHintFromLabel(`${alias.symbol?.label || ""} ${alias.symbol?.id || ""} ${alias.code || ""}`),
  }));
  for (const page of pages || []) {
    if (!isNonPlanSheetKind(page.kind)) continue;
    if (trade && !pageMatchesTrade(page, trade)) continue;
    for (const token of page.tokens || []) {
      const code = normalizeTypeMark(token.text).toUpperCase();
      const entry = entries.find((item) => item.code === code);
      if (!entry || entry.shapeHint) continue;
      const geometry = associateGeometry(token, page.paths || [], { radius: 4.2 });
      if (geometry?.kind) entry.shapeHint = geometry.kind;
    }
  }
  return {
    aliases,
    entries,
    hasLegend: entries.length > 0,
    usableDrawing,
  };
}

/**
 * Resolve a printed plan code only when it exists in the extracted drawing
 * legend/schedule dictionary. The broad catalog is a vocabulary, not authority
 * to count a symbol that this project's legend never defined.
 */
export function legendFallbackAllowed(entry, options = {}) {
  if (!entry?.symbol) return false;
  const alias = { ...entry, symbol: entry.symbol };
  if (options.sitePlan && isIndoorLightingAlias(alias)) return false;
  if (options.planType === "power" && isIndoorLightingAlias(alias)) return false;
  return true;
}

export function legendEntryForPrintedToken(token, dictionary) {
  const printed = normalizeTakeoffText(normalizeTypeMark(token?.text || token || ""));
  if (!printed) return null;
  const entries = dictionary?.entries || [];
  const exact = entries.find((entry) => (
    normalizeTakeoffText(normalizeTypeMark(entry?.code || "")) === printed
  ));
  if (exact) return exact;
  // Equipment tags often include an instance number on the plan (EF1/VF2)
  // while the legend defines the equipment family as EF/VF.
  const family = printed.match(/^(ef|vf)-?\d*$/)?.[1] || "";
  if (!family) return null;
  return entries.find((entry) => (
    (normalizeTakeoffText(normalizeTypeMark(entry?.code || "")) === family)
    || (equipmentFamilyCode(entry?.code) === family.toUpperCase())
  )) || null;
}

/**
 * Geometry-only recovery is countable only with a strong, unambiguous match
 * against an extracted legend prototype and a paintable, non-text boundary.
 */
export function isCountableLegendRecovery(visual, outline) {
  if (!visual?.entry?.symbol || visual.ambiguous) return false;
  // Geometry-only lookalikes without a nearby matching printed legend code
  // remain review candidates. This prevents repeated wall/fixture fragments
  // from inflating quantities even when they resemble a prototype.
  if (visual.recoveryReason !== "geometry+type-code") return false;
  if (Number(visual.score) < 0.90) return false;
  if (!outline || outline.source === "text") return false;
  if (!["path", "circle", "ellipse", "rect", "composite"].includes(outline.kind)) return false;
  if (outline.kind === "path" && (outline.points || []).length < 3) return false;
  if (outline.kind === "composite" && !(outline.parts || []).length) return false;
  return true;
}

function shapeHintForToken(text, dictionary) {
  const compact = normalizeTakeoffText(normalizeTypeMark(text));
  if (!compact) return null;
  if (/^(gfi|gfiwp|os|vs)(?:\d+)?$/.test(compact)) return "circle";
  if (/^(wp|sp|spr|r|p2)$/.test(compact)) return "rect";
  if (/^(vf|ef)\d*$/.test(compact)) return "rect";
  const entry = (dictionary?.entries || []).find((item) => normalizeTakeoffText(item.code) === compact);
  if (entry?.shapeHint) return entry.shapeHint;
  return shapeHintFromLabel(`${entry?.symbol?.label || ""} ${text}`);
}

function placementAllowed(point, options = {}) {
  if (!point) return false;
  if (isSheetChrome(point, { adaptive: options.adaptive === true }) || (!options.adaptive && isTitleBlockLetter(point))) return false;
  if (isTitleBlockRegion(point, options.tokens || [])) return false;
  if (!options.adaptive && !options.sitePlan && isNotesOrTitleBand(point)) return false;
  return true;
}

function lightingSymbolForCode(code, symbols) {
  const printed = String(code || "").toUpperCase();
  if (printed === "OS") {
    return (symbols || []).find((item) => item.id === "occ" || item.abbr === "OS") || resolveCanSymbol(symbols);
  }
  return resolveCanSymbol(symbols)
    || (symbols || []).find((item) => item.category === "Lighting")
    || null;
}

/**
 * @param {Record<string, any>} options
 */
function typedLightingBodyMark({
  trade,
  sheet,
  geometry,
  sources = [],
  scores = {},
}) {
  return reviewCandidateMark({
    trade,
    sheet,
    geometry,
    reason: "unlabeled-lighting-can",
    sources,
    scores,
  });
}

function phrasesFromTokens(tokens) {
  const sorted = [...(tokens || [])].sort((a, b) => a.y - b.y || a.x - b.x);
  const phrases = [];
  for (const token of sorted) {
    const last = phrases[phrases.length - 1];
    const atomic = (text) => isQuotedTypeMark(text) || /^(GFI(?:\/WP)?|OS|VS|VF-?\d*|EF-?\d*)$/i.test(normalizeTypeMark(text));
    const close = last && Math.abs(last.y - token.y) < 0.9 && token.x >= last.xEnd - 0.2 && (token.x - last.xEnd) < 2.2
      && !atomic(last.text) && !atomic(token.text);
    if (close) {
      last.text += token.text;
      last.xEnd = token.x + 0.8;
      last.parts.push(token);
    } else {
      phrases.push({ text: token.text, x: token.x, y: token.y, xEnd: token.x + 0.8, parts: [token] });
    }
  }
  return phrases;
}

/**
 * @param {any} page
 * @param {any} trade
 */
export function shouldScan(page, trade) {
  if (!page) return false;
  if (looksLikeCoverOrRendering(page) || looksLikeIndexPage(page)) return false;
  const kind = String(page.kind || "").toLowerCase();
  const titleContext = [page.title, page.sheetId, ...(page.tokens || [])
    .filter((token) => Number(token.x) >= 58 && Number(token.y) >= 62)
    .map((token) => token.text)].filter(Boolean).join(" ");
  const planTitle = isPlanTitleText(titleContext);
  // Sheet number prefixes alone do not make a riser, schedule, detail, or
  // specification sheet a floor plan (e.g. E3.1/E3.2/E4.1 in 121 Madison).
  if (["oneline", "equipment-schedule", "lighting-schedule", "device-schedule", "legend", "detail", "spec"].includes(kind) && !planTitle) return false;
  if (!planTitle && /\b(?:electrical\s+)?riser(?:\s+diagram)?\b|\belectrical\s+schedules?\b|\belectrical\s+specifications?\b/i.test(titleContext)) return false;
  if (isNonPlanSheetKind(page.kind) || page.kind === "spec") {
    if (!(trade === "electrical" && looksLikeElectricalPlan(page))) return false;
  }
  if (trade === "electrical") {
    const id = page.sheetId || findSheetId(page.tokens || []);
    const fromId = tradeFromSheetId(id);
    if (fromId && fromId !== "electrical") return false;
    // OCR-classified electrical floor plans can have no extracted vectors and
    // a garbled sheet-number token. A positive plan classification still
    // deserves the raster pass.
    return looksLikeElectricalPlan(page)
      || (kind === "drawing" && page.discipline === "electrical" && /^(lighting|power)$/.test(page.planType || ""));
  }
  if (trade && !pageMatchesTrade(page, trade)) return false;
  return true;
}

function knownLegendCodes(dictionary) {
  return new Set((dictionary?.entries || [])
    .map((entry) => normalizeTakeoffText(normalizeTypeMark(entry?.code || entry?.symbol?.abbr || "")))
    .filter(Boolean));
}

/**
 * @param {any} page
 * @param {any} trade
 * @param {any} dictionary
 */
export function shouldScanWithDictionary(page, trade, dictionary) {
  if (shouldScan(page, trade)) return true;
  if (!page || trade !== "electrical") return false;
  if (looksLikeCoverOrRendering(page) || looksLikeIndexPage(page)) return false;

  const id = page.sheetId || findSheetId(page.tokens || []);
  const fromId = tradeFromSheetId(id);
  if (fromId && fromId !== "electrical") return false;

  // CAD exports can have an electrical sheet number but no extractable title.
  // Keep geometry-bearing electrical plan sheets eligible even when the
  // text classifier fails; otherwise the entire takeoff silently returns zero.
  // Exclude cover/index and clearly non-plan schedules or specifications.
  const kind = String(page.kind || "").toLowerCase();
  if (["oneline", "equipment-schedule", "lighting-schedule", "device-schedule", "legend", "detail", "spec"].includes(kind)) return false;
  if (fromId === "electrical"
    && !isNonPlanSheetKind(kind)
    && kind !== "spec"
    && (page.paths || []).length >= 12) return true;

  const codes = knownLegendCodes(dictionary);
  if (!codes.size) return false;

  const matchingTypeTokens = (page.tokens || []).filter((token) => (
    codes.has(normalizeTakeoffText(normalizeTypeMark(token?.text)))
    && isPlanInterior(token, { adaptive: true })
    && !isSheetChrome(token)
  ));

  // A real plan may have a weak/missing title block or be exported in a way
  // that defeats looksLikeElectricalPlan(). If the sheet contains known
  // project legend codes in the plan interior, do not silently skip it.
  if (matchingTypeTokens.length >= 1 && (page.paths || []).length >= 12) return true;

  // Do not treat every dense CAD sheet as electrical. That rasterized and
  // scanned architectural / mechanical / plumbing pages on live bid sets and
  // crashed the tab. Legend codes or an electrical sheet id are required.
  return false;
}

/** If sheet gating drops every page, still scan electrical-looking sheets so AI Assist is not empty. */
export function pagesToScan(pages, trade, dictionary) {
  const list = pages || [];
  const eligible = list.filter((page) => shouldScanWithDictionary(page, trade, dictionary));
  if (eligible.length) return eligible;
  return list.filter((page) => {
    if (!page) return false;
    if (looksLikeCoverOrRendering(page) || looksLikeIndexPage(page)) return false;
    if (isNonPlanSheetKind(page.kind) || page.kind === "spec") return false;
    const id = page.sheetId || findSheetId(page.tokens || []);
    const fromId = tradeFromSheetId(id);
    if (fromId && fromId !== "electrical") return false;
    return fromId === "electrical"
      || looksLikeElectricalPlan(page)
      || ((page.paths || []).length >= 12 && knownLegendCodes(dictionary).size > 0 && (page.tokens || []).some((token) => (
        knownLegendCodes(dictionary).has(normalizeTakeoffText(normalizeTypeMark(token?.text)))
        && isPlanInterior(token, { adaptive: true })
      )));
  });
}

function isSectionContext(token, tokens) {
  const compact = normalizeTakeoffText(token.text);
  if (compact.length > 2) return false;
  return (tokens || []).some((other) => (
    other !== token
    && Math.abs((other.y || 0) - (token.y || 0)) <= 1.6
    && Math.abs((other.x || 0) - (token.x || 0)) <= 10
    && SECTION_WORD.test(String(other.text || "").trim())
  ));
}

function addSection(sections, seen, page, x, y, label) {
  const id = String(label || "").toUpperCase();
  if (!id) return;
  const key = `${page}|${id}`;
  if (seen.has(key)) return;
  seen.add(key);
  sections.push({
    id: `section-${page}-${id}`,
    sheet: page,
    x,
    y,
    label: id,
    section: true,
  });
}

/**
 * @param {any} pages
 * @param {any} trade
 * @param {any} dictionary
 */
export function findConduitSections(pages, trade, dictionary = null) {
  const sections = [];
  const seen = new Set();
  for (const page of pages || []) {
    if (!shouldScanWithDictionary(page, trade, dictionary)) continue;
    const tokens = page.tokens || [];
    for (const token of tokens) {
      const letter = String(token.text || "").trim().toUpperCase();
      if (!/^[A-Z]$/.test(letter) || !isSectionContext(token, tokens)) continue;
      addSection(sections, seen, page.page, token.x, token.y, letter);
    }
    for (const phrase of phrasesFromTokens(tokens)) {
      const match = String(phrase.text || "").match(SECTION_PHRASE);
      if (!match) continue;
      addSection(sections, seen, page.page, phrase.x, phrase.y, match[1] || match[2]);
    }
  }
  return sections;
}

/**
 * @param {any} text
 * @param {any} symbols
 * @param {any} aliases
 * @param {any} options
 */
export function matchTradeSymbol(text, symbols, aliases = [], options = {}) {
  const raw = String(text || "").trim().replace(/[.,;:()]+$/g, "").replace(/^[()]+/, "");
  const token = normalizeTypeMark(raw);
  const lower = token.toLowerCase();
  const compact = normalizeTakeoffText(token);
  if (!compact || STOP.has(lower) || isReferenceCallout(raw) || isReferenceCallout(token)) return null;
  if (/^e\/m$/i.test(token) || (compact === "em" && /e\/m/i.test(raw))) return null;
  if (options.planType === "lighting") {
    if (/^(pc|photocell)$/i.test(token)) return null;
    if (/^(120|208|240|277|480)$/.test(token)) return null;
    if (/^ef(?:[- ]?\d+)?$/i.test(token)) return null;
  }
  if (!isQuotedTypeMark(raw) && (/^\d+['′](?:\s*-\s*\d+['′]?)?$/.test(raw) || /['"′]-/.test(raw) || /^-['"]/.test(raw))) return null;
  if (options.reject && options.reject({ text: raw })) return null;
  const tagged = taggedEquipmentCode(token);
  if (tagged) {
    const equipment = (symbols || []).find((item) => item.id === tagged.toLowerCase() || normalizeTakeoffText(item.abbr) === tagged.toLowerCase());
    if (equipment) return equipment;
  }
  if (/^gfi(?:\/?wp)?$/i.test(token) || compact === "gfiwp" || compact === "wpgfi") {
    const gfi = (compact.includes("wp") && (symbols || []).find((item) => item.id === "wp-gfci"))
      || (symbols || []).find((item) => item.id === "gfci");
    if (gfi) return gfi;
  }
  if (/^facp$/i.test(compact)) {
    return (symbols || []).find((item) => item.id === "facp") || null;
  }
  if (compact === "sp" && options.planType === "power") {
    const special = (symbols || []).find((item) => item.id === "special-rec");
    if (special) return special;
  }
  if (/^p2$/i.test(compact) && options.planType === "power") {
    const special = (symbols || []).find((item) => item.id === "special-rec" || item.id === "dedicated" || item.id === "duplex");
    if (special) return special;
  }
  if (/^(db|bell|chime|doorbell)$/i.test(token) && options.planType === "power") {
    const special = (symbols || []).find((item) => item.id === "special-rec" || item.id === "duplex");
    if (special) return { ...special, id: special.id, label: "Doorbell", abbr: "DB" };
  }
  if (isCanDeviceText(token) || isCanDeviceText(options.nearbyText)) {
    const can = resolveCanSymbol(symbols);
    if (can) return can;
  }
  const fixture = findFixtureInText(symbols, token, { allowEmbedded: options.allowEmbedded });
  if (fixture) return fixture;
  if (options.sectionContext && /^[a-z]{1,2}$/.test(compact)) return null;
  const words = token.split(/\s+/).filter(Boolean);
  if (/^(generator|panelboard|panelboards|exhaustfan|exhaustfans?)$/i.test(compact) && options.planType !== "site") {
    return null;
  }
  if (words.length < 5) {
    const synonym = findSynonym(symbols, token);
    if (synonym) return synonym;
    const label = findLabelMatch(symbols, token);
    if (label) return label;
  }
  const alias = (aliases || []).find((item) => normalizeTakeoffText(item.code) === compact);
  if (alias?.symbol) {
    if (options.sitePlan && isIndoorLightingAlias(alias) && /^[0-9A-Z]{1,3}$/i.test(token)) return null;
    if (options.planType === "power" && isIndoorLightingAlias(alias)) return null;
    return alias.symbol;
  }
  const hits = (symbols || []).filter((item) => (
    item.abbr
    && normalizeTakeoffText(item.abbr) === compact
    && item.abbr.length >= 2
    && item.category !== "Raceway"
  ));
  if (!hits.length) {
    if (options.planType === "lighting" && isLightingFixtureCode(token)) {
      return lightingSymbolForCode(token, symbols);
    }
    return null;
  }
  hits.sort((a, b) => {
    const rank = (item) => (item.category === "Panels / MCC" || item.id === "facp" || item.id === "ahu" ? 1 : 0);
    return rank(b) - rank(a) || b.abbr.length - a.abbr.length;
  });
  return hits[0];
}

function distance(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function pickSeed(remaining, anchors) {
  const usable = (anchors || []).filter((anchor) => remaining.some((device) => device.sheet === anchor.sheet) && !anchor.section);
  if (!usable.length) {
    return [...remaining].sort((a, b) => a.x - b.x || a.y - b.y)[0];
  }
  let best = remaining[0];
  let bestDist = Infinity;
  for (const device of remaining) {
    for (const anchor of usable.filter((item) => item.sheet === device.sheet)) {
      const dist = distance(device, anchor);
      if (dist < bestDist) {
        best = device;
        bestDist = dist;
      }
    }
  }
  return best;
}

function clusterClosest(devices, anchors, cap, radius) {
  const groups = [];
  const remaining = [...devices];
  while (remaining.length) {
    const seed = pickSeed(remaining, anchors);
    const group = [seed];
    remaining.splice(remaining.indexOf(seed), 1);
    while (group.length < cap && remaining.length) {
      let best = null;
      let bestDist = Infinity;
      for (const item of remaining) {
        const dist = Math.min(...group.map((member) => distance(item, member)));
        if (dist < bestDist) {
          best = item;
          bestDist = dist;
        }
      }
      if (bestDist > radius) break;
      group.push(best);
      remaining.splice(remaining.indexOf(best), 1);
    }
    const sheetAnchors = (anchors || []).filter((anchor) => anchor.sheet === group[0].sheet && !anchor.section);
    const centroid = {
      x: group.reduce((sum, item) => sum + item.x, 0) / group.length,
      y: group.reduce((sum, item) => sum + item.y, 0) / group.length,
    };
    const anchor = [...sheetAnchors].sort((a, b) => distance(centroid, a) - distance(centroid, b))[0] || null;
    groups.push({ anchor, devices: group });
  }
  return groups;
}

/**
 * @param {any} items
 * @param {any} start
 */
export function nearestNeighborOrder(items, start = null) {
  const leftover = [...items];
  const path = [];
  let current = start;
  if (!current || !leftover.includes(current)) {
    leftover.sort((a, b) => (current ? distance(a, current) - distance(b, current) : a.x - b.x || a.y - b.y));
    current = leftover[0];
  }
  while (leftover.length) {
    const index = leftover.indexOf(current);
    path.push(leftover.splice(index === -1 ? 0 : index, 1)[0]);
    if (!leftover.length) break;
    const last = path[path.length - 1];
    current = leftover.reduce((best, item) => (distance(item, last) < distance(best, last) ? item : best));
  }
  return path;
}

/**
 * @param {any} devices
 * @param {any} anchor
 */
export function conduitRoutePoints(devices, anchor) {
  const ordered = nearestNeighborOrder(devices, anchor);
  const points = ordered.map((item) => ({ x: item.x, y: item.y }));
  if (anchor) points.push({ x: anchor.x, y: anchor.y });
  // Expand diagonal hops into 90° elbows so AI conduit matches field installs.
  const ortho = [];
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (!ortho.length) {
      ortho.push(point);
      continue;
    }
    const prev = ortho[ortho.length - 1];
    if (Math.abs(prev.x - point.x) > 0.05 && Math.abs(prev.y - point.y) > 0.05) {
      ortho.push({ x: point.x, y: prev.y });
    }
    ortho.push(point);
  }
  return orthogonalizePolyline(ortho);
}

const CALLOUT_PATTERNS = [
  /\((\d{1,2})\)\s*(\d+(?:-\d+\/\d+|\/\d+)?)\s*["”]?\s*(emt|pvc|grc|rmc|rsc|imc|c)\b/i,
  /(\d{1,2})\s*(?:runs?|conduits?)\s+(?:of\s+)?(\d+(?:-\d+\/\d+|\/\d+)?)\s*["”]?\s*(emt|pvc|grc|rmc|rsc|imc)?/i,
  /(\d{1,2})\s*[-x×]\s*(\d+(?:-\d+\/\d+|\/\d+)?)\s*["”]?\s*(emt|pvc|grc|rmc|rsc|imc|c)\b/i,
];

const MATERIAL_NAME = {
  emt: "EMT",
  pvc: "PVC",
  grc: "GRC",
  rmc: "RMC",
  rsc: "RSC",
  imc: "IMC",
  c: "Conduit",
};

/**
 * @param {any} text
 */
export function parseConduitCallout(text) {
  const raw = String(text || "");
  for (const pattern of CALLOUT_PATTERNS) {
    const match = raw.match(pattern);
    if (!match) continue;
    const parallelRuns = Number(match[1]);
    if (!parallelRuns || parallelRuns > 12) continue;
    const sizeRaw = String(match[2] || "").replace(/\s+/g, "");
    const material = MATERIAL_NAME[String(match[3] || "").toLowerCase()] || "";
    return {
      parallelRuns,
      size: sizeRaw ? `${sizeRaw}"` : "",
      material,
    };
  }
  return null;
}

/**
 * @param {any} mark
 */
export function conduitRunLabel(mark) {
  const runs = Number(mark?.parallelRuns) || 1;
  const hrs = Number(mark?.homerunCount) || 0;
  const bits = [mark?.routeVerified === false ? "INFERRED — VERIFY CIRCUIT" : `R${mark?.runNumber || ""}`];
  if (runs > 1) bits.push(`${runs} runs`);
  else if (hrs) bits.push(`${hrs} HR`);
  if (mark?.conduitSize) bits.push(mark.conduitSize);
  if (runs > 1 && mark?.conduitMaterial) bits.push(mark.conduitMaterial);
  return bits.join(" · ");
}

function attachCalloutToPath(conduits, callout) {
  let best = null;
  let bestDist = Infinity;
  for (const mark of conduits) {
    if (mark.sheet !== callout.sheet) continue;
    const dist = Math.min(...(mark.points || []).map((point) => distance(point, callout)));
    if (dist < bestDist) {
      best = mark;
      bestDist = dist;
    }
  }
  if (best && bestDist <= 10) {
    best.parallelRuns = Math.max(Number(best.parallelRuns) || 1, callout.parallelRuns);
    if (callout.size) best.conduitSize = callout.size;
    if (callout.material) best.conduitMaterial = callout.material;
    best.symbolLabel = callout.size && callout.material
      ? `${callout.parallelRuns}× ${callout.size} ${callout.material}`
      : best.symbolLabel;
    best.runLabel = conduitRunLabel(best);
    return true;
  }
  return false;
}

/**
 * @param {any} pages
 * @param {any} trade
 * @param {any} dictionary
 */
export function findConduitRunCallouts(pages, trade, dictionary = null) {
  const callouts = [];
  for (const page of pages || []) {
    if (!shouldScanWithDictionary(page, trade, dictionary)) continue;
    for (const phrase of phrasesFromTokens(page.tokens || [])) {
      const parsed = parseConduitCallout(phrase.text);
      if (!parsed) continue;
      callouts.push({
        ...parsed,
        sheet: page.page,
        x: phrase.x,
        y: phrase.y,
      });
    }
  }
  return callouts;
}

function applyConduitCallouts(conduits, callouts, anchors, startNumber, trade, color) {
  const extra = [];
  let runNumber = startNumber;
  for (const callout of callouts) {
    if (attachCalloutToPath(conduits, callout) || attachCalloutToPath(extra, callout)) continue;
    const sheetAnchors = (anchors || []).filter((anchor) => anchor.sheet === callout.sheet);
    const ordered = [...sheetAnchors].sort((a, b) => distance(a, callout) - distance(b, callout));
    const a = ordered[0];
    const b = ordered[1];
    const points = a && b
      ? [{ x: a.x, y: a.y }, { x: callout.x, y: callout.y }, { x: b.x, y: b.y }]
      : a
        ? [{ x: callout.x, y: callout.y }, { x: a.x, y: a.y }]
        : [];
    if (points.length < 2) continue;
    const mark = {
      id: newId(),
      source: "ai",
      trade,
      type: "route",
      tool: "conduit",
      // The printed callout provides conduit metadata, not the full physical
      // route geometry. The connecting segment remains an inferred aid.
      routeEvidence: "callout-anchor-inference",
      routeVerified: false,
      requiresReview: true,
      reviewReason: "route-geometry-not-traced",
      sheet: callout.sheet,
      points,
      runNumber: runNumber + 1,
      category: "Raceway",
      parallelRuns: callout.parallelRuns,
      conduitSize: callout.size || '3/4"',
      conduitMaterial: callout.material || "EMT",
      symbol: "emt-3-4",
      symbolLabel: callout.size && callout.material
        ? `${callout.parallelRuns}× ${callout.size} ${callout.material}`
        : `${callout.parallelRuns} conduit runs`,
      abbr: callout.size || '3/4"',
      color,
      homerunCount: 0,
    };
    mark.runLabel = conduitRunLabel(mark);
    extra.push(mark);
    runNumber += 1;
  }
  return extra;
}

/**
 * @param {any} devices
 * @param {any} anchors
 * @param {any} maxPerConduit
 * @param {any} options
 */
export function groupHomeruns(devices, anchors, maxPerConduit = DEFAULT_MAX_HOMERUNS, options = {}) {
  const cap = Math.max(1, Number(maxPerConduit) || DEFAULT_MAX_HOMERUNS);
  const radius = Number(options.clusterRadius) > 0 ? Number(options.clusterRadius) : DEFAULT_CLUSTER_RADIUS;
  const sections = options.sections || [];
  const buckets = new Map();
  for (const device of devices || []) {
    const section = sections
      .filter((item) => item.sheet === device.sheet)
      .sort((a, b) => distance(device, a) - distance(device, b))[0];
    const key = `${device.sheet}|${section?.label || "_"}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(device);
  }
  const groups = [];
  for (const bucket of buckets.values()) {
    groups.push(...clusterClosest(bucket, anchors, cap, radius));
  }
  return groups;
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || `ai-${Math.random().toString(36).slice(2)}`;
}

function nearbyText(token, tokens) {
  return (tokens || [])
    .filter((other) => Math.hypot((other.x || 0) - (token.x || 0), (other.y || 0) - (token.y || 0)) <= 2.8)
    .map((other) => other.text)
    .join(" ");
}

function equipmentFamilyCode(value) {
  const direct = taggedEquipmentCode(value);
  if (direct) return direct;
  const compact = normalizeTakeoffText(value);
  if (/^ef\d*$/.test(compact)) return "EF";
  if (/^vf\d*$/.test(compact)) return "VF";
  return "";
}

function equipmentCodeForVisual(visual) {
  return equipmentFamilyCode(visual?.entry?.code)
    || equipmentFamilyCode(visual?.entry?.symbol?.abbr)
    || equipmentFamilyCode(visual?.entry?.symbol?.id)
    || equipmentFamilyCode(visual?.entry?.symbol?.label);
}

function printedEquipmentTags(page, family) {
  return (page?.tokens || []).filter((token) => equipmentFamilyCode(token.text) === family);
}

function hasPrintedEquipmentTagNear(page, family, point, radius = 2.4) {
  if (!family || !point) return false;
  return printedEquipmentTags(page, family).some((token) => (
    Math.hypot((Number(token.x) || 0) - point.x, (Number(token.y) || 0) - point.y) <= radius
  ));
}

function isVisualOnlyEquipmentHit(visual, page, placed) {
  const family = equipmentCodeForVisual(visual);
  if (!family) return false;
  return !hasPrintedEquipmentTagNear(page, family, placed);
}

function isTrustedUnlabeledPowerGlyph(visual, planType) {
  if (planType !== "power") return false;
  if (visual?.source !== "unlabeled-power-glyph") return false;
  const code = String(visual?.entry?.code || "").toUpperCase();
  if (code !== "R") return false;
  const geometry = visual?.geometry || {};
  if ((geometry.source || geometry.outline?.source) !== "vector") return false;
  return Number(visual?.score) >= 0.9;
}

function removeNearbyReviewMarks(counts, seen, sheet, point, radius = 0.34) {
  for (let index = counts.length - 1; index >= 0; index -= 1) {
    const mark = counts[index];
    if (mark.sheet !== sheet || !isReviewOnlyMark(mark)) continue;
    if (distance(mark, point) <= radius) counts.splice(index, 1);
  }
  for (let index = seen.length - 1; index >= 0; index -= 1) {
    const mark = seen[index];
    if (mark.sheet !== sheet || !isReviewOnlyMark(mark)) continue;
    if (distance(mark, point) <= radius) seen.splice(index, 1);
  }
}

function compactLegendCode(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function isPrintedPlanDeviceCode(text) {
  const printed = normalizeTypeMark(text).toUpperCase();
  if (!printed) return false;
  if (isQuotedTypeMark(text)) return true;
  if (isLightingFixtureCode(printed) || printed === "F") return true;
  // Merged size callouts ("2"+"x"+"4") are real plan devices even without a
  // extracted body — place the fill on the printed size phrase.
  if (fixtureSizeKey(text)) return true;
  if (/^(WP|SP|SPR|GFI|GFI\/WP|OS|R|P2|DB|DOORBELL|FACP)$/.test(printed)) return true;
  return Boolean(taggedEquipmentCode(text));
}

function allowsTagOnSymbolFallback(token, symbol) {
  if (isPrintedPlanDeviceCode(token?.text)) return true;
  const id = String(symbol?.id || "");
  // Site equipment labels (TRANSFORMER / GROUNDING) and fixture-size catalog
  // ids must still count when CAD bodies are absent — otherwise they demote to
  // UNKNOWN review and fail the schedule→plan synthetic regressions.
  if (/^(transformer|pad-tx|ground-rod|site-pole|2x4|2x2|1x4)$/.test(id)) return true;
  return false;
}

function isPowerDeviceTag(printedCode, planType) {
  return /^(WP|SP|SPR|P2|DB|DOORBELL|GFI|GFI\/WP)$/.test(printedCode)
    || (planType === "power" && printedCode === "R");
}

function trustedOffsetEmergencyBody(token, geometry, placed) {
  const printed = normalizeTypeMark(token?.text).toUpperCase();
  if (!/^\d{1,2}E$/.test(printed) || !geometry || !placed) return false;
  const long = Math.max(Number(geometry.w) || 0, Number(geometry.h) || 0);
  const short = Math.min(Number(geometry.w) || 0, Number(geometry.h) || 0);
  const aspect = long / (short || 1e-9);
  const dist = Math.hypot(placed.x - token.x, placed.y - token.y);
  return long >= 0.55 && long <= 1.45 && short >= 0.45 && aspect <= 2.1 && dist <= 1.8;
}

function snapQuotedTypeOntoTag(token, geometry, placed, hint) {
  if (!token || !placed) return null;
  const printed = normalizeTypeMark(token.text).toUpperCase();
  const quotedOrLighting = isQuotedTypeMark(token.text)
    || isLightingFixtureCode(printed)
    || printed === "F";
  if (!quotedOrLighting) return null;
  const dist = Math.hypot(placed.x - token.x, placed.y - token.y);
  if (dist <= 0.50) return null;
  if (trustedOffsetEmergencyBody(token, geometry, placed)) return null;
  const long = Math.max(Number(geometry?.w) || 0, Number(geometry?.h) || 0);
  const short = Math.min(Number(geometry?.w) || 0, Number(geometry?.h) || 0);
  const aspect = long / (short || 1e-9);
  // Pottsville E210 type-3 strip bars are intentionally thin/tall (aspect ~2.7,
  // short ~0.20). They are real fixture bodies — do not snap back to the tag.
  if (isAdjacentThinFixtureBar(token, geometry)) return null;
  const junkOffset = long < 0.50 || short < 0.35 || aspect > 2.4;
  // Credible can/troffer bodies stay on extracted geometry. Snapping type 1/2
  // onto the printed tag was yanking lookalike fixtures off their circles and
  // collapsing twin 2x4 prototypes onto text, which broke unlabeled plan-repeat.
  const credibleCircle = (geometry?.kind === "circle" || hint === "circle")
    && long >= 0.45 && long <= 1.35 && aspect <= 1.4;
  const credibleRect = (geometry?.kind === "rect" || geometry?.kind === "path" || geometry?.kind === "composite" || hint === "rect")
    && long >= 0.45 && long <= 1.85 && short >= 0.35 && aspect <= 2.4;
  if (!junkOffset && (credibleCircle || credibleRect)) return null;
  const tagOnSymbolCodes = /^(1|2|4|2E|F)$/;
  if (!junkOffset && !tagOnSymbolCodes.test(printed)) return null;
  return tagOnSymbolGeometry(token, {
    shapeHint: hint || (printed === "F" || isLightingFixtureCode(printed) ? "rect" : "circle"),
  });
}

function matchingPrintedLegend(point, page, dictionary, planType, entry) {
  const typed = nearbyLegendEntry(point, page.tokens || [], dictionary, {
    radius: 1.35,
    planType,
    anchorFamily: entryFamily(entry),
  });
  const printed = compactLegendCode(typed?.entry?.code);
  const wanted = compactLegendCode(entry?.code);
  if (printed && wanted && printed === wanted) return typed;
  return null;
}

function specialtyTypeCode(value) {
  const text = normalizeTypeMark(value).toUpperCase();
  if (text === "GFIWP" || text === "WPGFI" || text === "GFI/WP") return "GFI/WP";
  if (text === "SPR") return "SP";
  if (/^(WP|GFI|OS|SP)$/.test(text)) return text;
  return "";
}

function specialtyCodesMatch(left, right) {
  if (!left || !right) return false;
  if (left === right) return true;
  return (left === "GFI/WP" && right === "GFI") || (left === "GFI" && right === "GFI/WP");
}

function printedSpecialtyTags(page, code) {
  return (page?.tokens || []).filter((token) => specialtyCodesMatch(specialtyTypeCode(token.text), code));
}

function hasPrintedSpecialtyTagNear(page, code, point, radius = 0.72) {
  if (!page || !code || !point) return false;
  return printedSpecialtyTags(page, code).some((token) => (
    Math.hypot((Number(token.x) || 0) - point.x, (Number(token.y) || 0) - point.y) <= radius
  ));
}

function isVisualOnlySpecialtyHit(visual, page, placed) {
  const code = specialtyTypeCode(visual?.entry?.code || visual?.entry?.symbol?.abbr);
  if (!code) return false;
  if (code === "WP" || code === "SP" || code === "GFI/WP") {
    // WP/SP must stay tag-anchored — sheet-wide plan-repeat invents dozens of
    // weatherproof extras on Pottsville/E110.
    return !hasPrintedSpecialtyTagNear(page, code, placed, 0.72);
  }
  if (code === "GFI") {
    // Power lookalike prior: once a GFI tag exists on the sheet, unlabeled
    // circle copies may repeat. Cold sheets with no GFI tag stay blocked.
    return printedSpecialtyTags(page, "GFI").length === 0
      && printedSpecialtyTags(page, "GFI/WP").length === 0;
  }
  if (code === "OS") {
    if (hasPrintedSpecialtyTagNear(page, "OS", placed, 0.72)) return false;
    return !looksLikeOccupancyGlyph(visual.geometry);
  }
  return false;
}

function keepLabeledSpecialtyMarks(marks, pages) {
  const pageMap = new Map((pages || []).map((page) => [page.page, page]));
  const claimed = new Set();
  const ranked = [...(marks || [])].sort((left, right) => {
    const leftToken = left.matchedFrom === "legend" || left.matchedFrom === "drawing" ? 0 : 1;
    const rightToken = right.matchedFrom === "legend" || right.matchedFrom === "drawing" ? 0 : 1;
    return leftToken - rightToken;
  });
  const kept = [];
  for (const mark of ranked) {
    if (isReviewOnlyMark(mark) || (mark.type !== "count" && mark.type !== "drop")) {
      kept.push(mark);
      continue;
    }
    const code = specialtyTypeCode(mark.typeCode || mark.abbr);
    if (code !== "WP" && code !== "SP" && code !== "OS" && code !== "GFI" && code !== "GFI/WP") {
      kept.push(mark);
      continue;
    }
    const page = pageMap.get(mark.sheet);
    const nearest = printedSpecialtyTags(page, code)
      .map((token) => ({
        token,
        dist: Math.hypot((Number(token.x) || 0) - mark.x, (Number(token.y) || 0) - mark.y),
      }))
      .sort((left, right) => left.dist - right.dist)[0];
    const fromToken = mark.matchedFrom === "legend" || mark.matchedFrom === "drawing";
    const planRepeatGfi = code === "GFI"
      && /^(plan-repeat|plan-glyph|legend-geometry|raster)$/.test(String(mark.matchedFrom || ""))
      && (printedSpecialtyTags(page, "GFI").length > 0 || printedSpecialtyTags(page, "GFI/WP").length > 0);
    const tagDist = nearest?.dist ?? Infinity;
    // WP/SP/GFI/WP stay tag-anchored. Only GFI plan-repeat copies may survive
    // away from a printed tag when the sheet already has a GFI seed.
    if ((code === "WP" || code === "SP" || code === "GFI" || code === "GFI/WP") && !fromToken && tagDist > 0.72) {
      if (!planRepeatGfi) continue;
    }
    if (fromToken && tagDist > 1.15 && !mark.labelLocation) continue;
    if (nearest && tagDist <= 0.85) {
      const key = `${mark.sheet}|${code}|${Number(nearest.token.x).toFixed(2)}|${Number(nearest.token.y).toFixed(2)}`;
      if (claimed.has(key)) continue;
      claimed.add(key);
    } else if ((code === "WP" || code === "SP" || code === "GFI" || code === "GFI/WP") && !fromToken) {
      if (!planRepeatGfi) continue;
    }
    kept.push(mark);
  }
  return kept;
}

function addMissingSpecialtyTokenReviewMarks(marks, pages, options = {}) {
  const out = [...(marks || [])];
  const symbols = options.symbols || [];
  const aliases = options.aliases || [];
  for (const page of pages || []) {
    if (!shouldScan(page, options.trade || "electrical")) continue;
    const planType = pagePlanType(page);
    for (const token of page.tokens || []) {
      const code = specialtyTypeCode(token.text);
      if (!code) continue;
      if (!shouldAcceptPlanToken(token, page.tokens || [], { planType, paths: page.paths || [], adaptive: true })) continue;
      const alreadyCovered = out.some((mark) => {
        if (mark.sheet !== page.page || !specialtyCodesMatch(specialtyTypeCode(mark.typeCode || mark.abbr), code)) return false;
        const labelDist = mark.labelLocation
          ? Math.hypot((Number(mark.labelLocation.x) || 0) - (Number(token.x) || 0), (Number(mark.labelLocation.y) || 0) - (Number(token.y) || 0))
          : Infinity;
        const bodyDist = Math.hypot((Number(mark.x) || 0) - (Number(token.x) || 0), (Number(mark.y) || 0) - (Number(token.y) || 0));
        return labelDist <= 0.22 || bodyDist <= 0.42;
      });
      if (alreadyCovered) continue;
      const symbol = matchTradeSymbol(token.text, symbols, aliases, {
        planType,
        nearbyText: nearbyText(token, page.tokens || []),
        reject: (item) => !shouldAcceptPlanToken({ ...token, text: item.text }, page.tokens || [], { planType, paths: page.paths || [], adaptive: true }),
      });
      if (!symbol) continue;
      const shapeHint = code === "OS" || code === "GFI" || code === "GFI/WP" ? "circle" : "rect";
      const geometry = tagOnSymbolGeometry(token, { shapeHint });
      const mark = attachDetectionRecord({
        id: newId(),
        source: "ai",
        trade: options.trade || "electrical",
        type: "count",
        sheet: page.page,
        x: token.x,
        y: token.y,
        category: symbol.takeoffCategory || symbol.category,
        symbol: symbol.id,
        symbolLabel: symbol.label,
        abbr: symbol.abbr,
        typeCode: code,
        color: options.color || "#2563eb",
        matchedFrom: "drawing",
        outline: geometry?.outline || null,
        outlineSource: "text",
        detectSource: DETECT_SOURCE_ORIGINAL_PDF,
        confidence: "low",
        reviewStatus: "pending",
        layer: "device",
      }, {
        geometry,
        symbolBodyLocation: { x: Number(token.x) || 0, y: Number(token.y) || 0 },
        labelLocation: labelLocationFromToken(token),
        detectionSources: ["drawing", "text"],
        textContextScore: 0.7,
        requiresReview: true,
        reviewReason: "text-only-body",
      });
      out.push(mark);
    }
  }
  return out;
}

function validateTaggedEquipmentMarks(marks, pages) {
  const pageMap = new Map((pages || []).map((page) => [page.page, page]));
  return (marks || []).filter((mark) => {
    const family = equipmentFamilyCode(mark.typeCode)
      || equipmentFamilyCode(mark.abbr)
      || equipmentFamilyCode(mark.symbol)
      || equipmentFamilyCode(mark.symbolLabel);
    if (!family) return true;

    const page = pageMap.get(mark.sheet);
    const label = mark.labelLocation;
    if (label && hasPrintedEquipmentTagNear(page, family, label, 0.55)) return true;
    if ((mark.matchedFrom === "drawing" || mark.matchedFrom === "legend")
      && hasPrintedEquipmentTagNear(page, family, { x: mark.x, y: mark.y }, 2.4)) return true;
    return false;
  });
}

function isSitePlanPage(page) {
  const blob = `${page?.title || ""} ${page?.sheetId || ""} ${(page?.tokens || []).map((token) => token.text).join(" ")}`;
  if (/^ES\d/i.test(String(page?.sheetId || ""))) return true;
  return /\belectrical site plan\b|\bsite lighting\b|\bsite plan\b/i.test(blob) && !/\bfloor plan\b/i.test(blob);
}

function isIndoorLightingAlias(alias) {
  const blob = `${alias?.symbol?.id || ""} ${alias?.symbol?.label || ""} ${alias?.code || ""} ${alias?.symbol?.category || ""} ${alias?.symbol?.takeoffCategory || ""}`.toLowerCase();
  if (/site|pole|area light|street|parking|flood/.test(blob) && !/lighting fixture/.test(blob)) return false;
  if (/ceiling fan|bay fan|fanimation|paddle fan/.test(blob)) return true;
  if (/^f\d/.test(String(alias?.code || "").toLowerCase()) && !/recept|gfi|exhaust|vent/.test(blob)) return true;
  if (/\blighting\b/.test(blob) && !/recept|gfi|switch|sensor/.test(blob)) return true;
  return /troffer|downlight|strip|can light|2x4|2x2|1x4|recessed|surface/.test(blob);
}

function candidateKey(item) {
  return `${normalizeTakeoffText(normalizeTypeMark(item.text))}|${Number(item.x || 0).toFixed(1)}|${Number(item.y || 0).toFixed(1)}`;
}

function collectMatchCandidates(page, options = {}) {
  const accept = (token) => shouldAcceptPlanToken(token, page.tokens, options);
  const tokens = (page.tokens || []).filter((token) => !isSheetChrome(token) && accept(token));
  const phrases = phrasesFromTokens(tokens).filter((phrase) => accept(phrase));
  const candidates = [];
  const seen = new Set();
  const add = (item) => {
    const key = candidateKey(item);
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(item);
  };
  const sizePhraseParts = new Set();
  for (const phrase of phrases) {
    const sizeId = fixtureSizeKey(phrase.text);
    if (sizeId && (phrase.parts || []).length >= 2) {
      for (const part of phrase.parts) sizePhraseParts.add(part);
    }
    add({
      text: phrase.text,
      x: phrase.x,
      y: phrase.y,
      nearbyText: phrase.parts.map((part) => part.text).join(" "),
      sectionContext: phrase.parts.some((part) => isSectionContext(part, tokens)) || SECTION_PHRASE.test(phrase.text),
    });
  }
  for (const token of tokens) {
    // Keep "2"+"x"+"4" as one 2x4 candidate. Emitting the digit parts as
    // separate lighting types drops the size phrase under duplicate suppression
    // (synthetic schedule→plan 2x4 regression).
    if (sizePhraseParts.has(token)) continue;
    if (candidates.some((item) => (
      normalizeTakeoffText(normalizeTypeMark(item.text)) === normalizeTakeoffText(normalizeTypeMark(token.text))
      && Math.hypot((item.x || 0) - (token.x || 0), (item.y || 0) - (token.y || 0)) < 0.45
    ))) continue;
    add({
      text: token.text,
      x: token.x,
      y: token.y,
      nearbyText: nearbyText(token, page.tokens),
      sectionContext: isSectionContext(token, tokens),
    });
  }
  return candidates;
}

/**
 * @param {Record<string, any>} options
 */
export function buildAiMarks({
  pages,
  trade,
  symbols,
  drawingSymbols = [],
  maxHomeruns = DEFAULT_MAX_HOMERUNS,
  conduit,
  color = "#2563eb",
  projectPrototypes = [],
  timeBudgetMs = 22000,
  maxPageScanMs = 22000,
  includePage,
  onProgress,
  completeScan = false,
}) {
  // A full drawing set must not consume one shared budget: late plans used to
  // lose every visual matching pass. Each plan sheet gets its own scan cap.
  let deadline = Infinity;
  const perPageCap = Math.max(6000, Number(maxPageScanMs) || 16000);
  const remainingMs = () => deadline - Date.now();
  const timedScan = (page, dictionary, options) => {
    const budget = completeScan
      ? Math.max(0, Math.min(perPageCap, remainingMs()))
      : Math.max(0, Math.min(2800, remainingMs()));
    if (budget < 80) return [];
    const maxSeeds = completeScan ? 4800 : undefined;
    return scanPageByLegendGeometry(page, dictionary, {
      ...options,
      adaptive: true,
      timeBudgetMs: budget,
      ...(maxSeeds ? { maxSeeds } : {}),
    });
  };
  const dictionaryForPlan = (dict, planType) => {
    if (trade !== "electrical" || !planType) return dict;
    const entries = (dict?.entries || []).filter((entry) => legendEntryAppliesToPlan(entry, trade, planType));
    return entries.length ? { ...dict, entries } : dict;
  };
  const anchorIds = new Set(ANCHOR_SYMBOL_IDS[trade] || []);
  let dictionary = attachLegendGeometryPrototypes(legendDictionaryFromPages(pages, drawingSymbols, symbols, trade), pages);
  if (projectPrototypes.length) dictionary = attachProjectPrototypes(dictionary, projectPrototypes);
  const aliases = dictionary.aliases;
  const usableDrawing = dictionary.usableDrawing;
  const matchSymbols = [...(symbols || []), ...usableDrawing];
  const counts = [];
  const seen = [];
  const usedGeometry = new Set();
  // Use exactly the same eligible pages as raster hydration. Previously the
  // raster fallback could extract candidates from a sheet that this loop then
  // silently skipped, producing a completed takeoff with zero device counts.
  const scanPages = pagesIncludedInTakeoff(pagesToScan(pages, trade, dictionary), includePage);
  for (const [scanIndex, page] of scanPages.entries()) {
    deadline = completeScan
      ? Date.now() + perPageCap
      : Date.now() + Math.max(4000, Number(timeBudgetMs) || 22000);
    onProgress?.({ current: scanIndex + 1, total: scanPages.length, page: page.page, sheetId: page.sheetId });
    // Paths are page-local. Keeping previous sheets in this set makes every
    // token association slower on large plan sets.
    usedGeometry.clear();
    const sitePlan = isSitePlanPage(page);
    const planType = pagePlanType(page);
    const pageDictionary = dictionaryForPlan(dictionary, planType);
    const pageCandidates = collectMatchCandidates(page, { planType, paths: page.paths || [], sitePlan, adaptive: true });
    const hits = [];
    for (const token of pageCandidates) {
      // The extracted project legend is the source of truth. Do not let a
      // generic catalog synonym turn unrelated printed text into a counted
      // device merely because it resembles a known electrical abbreviation.
      const legendEntry = legendEntryForPrintedToken(token, pageDictionary);
      if (!legendEntry) continue;
      if (trade === "electrical" && planType && !legendEntryAppliesToPlan(legendEntry, trade, planType)) continue;
      const catalogMatch = matchTradeSymbol(token.text, matchSymbols, aliases, {
        sectionContext: token.sectionContext,
        nearbyText: token.nearbyText,
        sitePlan,
        planType,
        reject: (item) => !shouldAcceptPlanToken({ ...token, text: item.text }, page.tokens, { planType, paths: page.paths || [], sitePlan, adaptive: true }),
      });
      // Legend fallback can resolve numbered equipment families, but must not
      // bypass the plan-family exclusions enforced by the catalog matcher.
      const symbol = catalogMatch || (legendFallbackAllowed(legendEntry, { sitePlan, planType }) ? legendEntry.symbol : null);
      if (!symbol) continue;
      hits.push({ token, symbol, legendEntry });
    }
    const assigned = assignExclusiveGeometry(hits.map((hit) => hit.token), page.paths || [], {
      shapeHintFor: (token) => shapeHintForToken(token.text, dictionary),
    });
    for (const hit of hits) {
      let { token, symbol, legendEntry } = hit;
      const hint = shapeHintForToken(token.text, dictionary)
        || (isCanDeviceText(token.text, token.nearbyText, symbol.label) ? "circle" : null);
      const entry = legendEntry;
      const printedCode = normalizeTypeMark(token.text).toUpperCase();
      const powerDeviceTag = isPowerDeviceTag(printedCode, planType);
      const powerCoverTag = /^(WP|SP|SPR|GFI\/WP)$/.test(printedCode);
      const powerGlyph = powerDeviceTag
        ? findNearbyReceptacleGlyph(token, page.paths || [], {
          radius: printedCode === "WP" || printedCode === "GFI/WP" ? 0.55 : 0.62,
          // SP/SPR share weatherproof cover plates with WP on E110; without
          // cover preference they claim empty path AABBs that deviceOutline
          // rejects (vector + null paint).
          allowWpCover: powerCoverTag,
        })
        : null;
      const occupancyGlyph = printedCode === "OS"
        ? findNearbyOccupancyGlyph(token, page.paths || [], { radius: 0.62 })
        : null;
      const asPowerVector = (glyph) => {
        if (!glyph) return null;
        const outline = paintableGlyphOutline(glyph);
        const origin = { x: Number(glyph.cx) || 0, y: Number(glyph.cy) || 0 };
        // Never claim outlineSource=vector for a body that cannot paint.
        if (!outline || !isUsablePaintOutline(outline, origin)) return null;
        return { ...glyph, source: "vector", outline };
      };
      let geometry = occupancyGlyph
        ? { ...occupancyGlyph, source: "vector", outline: occupancyGlyph.outline || { kind: occupancyGlyph.kind || "path", source: "vector", w: occupancyGlyph.w, h: occupancyGlyph.h, points: occupancyGlyph.points || [] } }
        : asPowerVector(powerGlyph)
        || assigned.get(token) || placeOnSymbolGeometry(token, (page.paths || []).filter((item) => !usedGeometry.has(item)), {
          shapeHint: hint,
          rivals: hits.map((other) => other.token).filter((other) => other !== token),
        })
        // assembleTrofferNearTag runs inside placeOnSymbolGeometry after a direct
        // body association fails; calling it again here re-merged E210 type-3 bars
        // with neighboring cans and yanked Soccer EF fills off their tags.
        || snapToEntryPrototype(token, page, entry, { used: usedGeometry });
      if (geometry && looksLikeHexNoteGlyph(geometry)) {
        geometry = asPowerVector(powerGlyph) || null;
      }
      if (geometry && powerDeviceTag) {
        const away = Math.hypot((geometry.cx || 0) - token.x, (geometry.cy || 0) - token.y);
        // GFI/OS-style circle bodies often sit ~0.9″ from the printed tag. The
        // tight 0.62″ WP/SP glyph limit was clearing those circles and forcing
        // text-only placement, which broke power lookalike plan-repeat.
        const awayLimit = (printedCode === "GFI" || printedCode === "GFI/WP" || geometry?.kind === "circle")
          ? 1.25
          : 0.62;
        if (away > awayLimit) {
          geometry = asPowerVector(powerGlyph) || null;
        }
      }
      // Power tags that still hold an unpaintable vector scrap demote rather
      // than leaving outlineSource=vector with a null paint outline.
      if (geometry && powerDeviceTag && geometry.source !== "text" && geometry.outline?.source !== "text") {
        const origin = { x: Number(geometry.cx) || 0, y: Number(geometry.cy) || 0 };
        if (!geometry.outline || !isUsablePaintOutline(geometry.outline, origin)) {
          geometry = asPowerVector(powerGlyph) || null;
        }
      }
      if (hint === "circle" && geometry && !occupancyGlyph) {
        const away = Math.hypot((geometry.cx || 0) - token.x, (geometry.cy || 0) - token.y);
        const code = normalizeTypeMark(token.text).toUpperCase();
        if (away > 0.48 && code === "OS") {
          geometry = null;
        }
      }
      // Labeled lighting types (Pottsville type 3, Soccer 1E/3/3E) must not keep
      // a neighboring can/OS circle or a foreign rect the tag does not sit
      // on/beside. Legend seeds sometimes flip shapeHint to "circle" for a
      // generic "Type 3 lighting fixture", which would otherwise steal a can
      // ~0.85 away (marker-on-text 3@52). Fall back to an adjacent rect body
      // or clear geometry so the tag-on-symbol path can recover — never invent
      // a boundary, never paint the wrong symbol.
      const labeledLightingType = /^\d{1,2}E?$/i.test(printedCode);
      if (
        (hint === "rect" || labeledLightingType)
        && geometry
        && geometry.source !== "text"
        && geometry.outline?.source !== "text"
        && !containsPoint(geometry, token)
        && !tagAdjacentToSymbolBody(token, geometry)
      ) {
        geometry = placeOnSymbolGeometry(token, (page.paths || []).filter((item) => !usedGeometry.has(item) && item !== geometry), {
          shapeHint: "rect",
          rivals: hits.map((other) => other.token).filter((other) => other !== token),
        }) || null;
      }
      // Soccer EF/VF tags are independently labeled as tag-on-symbol. Hatch
      // shards near the printed "EF-#" label assemble into a fake troffer and
      // yank the fill ~0.7″ off the tag — reject those and keep the mark on
      // the printed equipment tag (matches source verified 100% markers).
      const equipmentFamily = equipmentFamilyCode(token.text) || equipmentFamilyCode(printedCode);
      if (
        (equipmentFamily === "EF" || equipmentFamily === "VF")
        && geometry
        && geometry.source !== "text"
        && geometry.outline?.source !== "text"
      ) {
        const away = Math.hypot((geometry.cx || 0) - token.x, (geometry.cy || 0) - token.y);
        if (away > 0.50 || !containsPoint(geometry, token)) {
          geometry = null;
        }
      }
      if (isCanDeviceText(token.text, token.nearbyText, symbol.label) && geometry?.kind !== "rect") {
        symbol = resolveCanSymbol(matchSymbols) || symbol;
      }
      const lightingType = planType === "lighting" || /^\d{1,2}E?$/.test(printedCode);
      const twinTaken = lightingType && hits.some((other) => {
        if (other.token === token) return false;
        const otherCode = normalizeTypeMark(other.token.text).toUpperCase();
        if (otherCode.replace(/E$/, "") !== printedCode.replace(/E$/, "") || otherCode === printedCode) return false;
        return Math.hypot((other.token.x || 0) - token.x, (other.token.y || 0) - token.y) < 2.8;
      });
      if (twinTaken && (!geometry || geometry.source === "text" || geometry.outline?.source === "text")) {
        const leftover = placeOnSymbolGeometry(token, (page.paths || []).filter((item) => !usedGeometry.has(item)), {
          shapeHint: hint || "rect",
          rivals: [],
          farRadius: 1.7,
        });
        if (leftover && leftover.source !== "text" && !looksLikeHexNoteGlyph(leftover)) {
          const long = Math.max(Number(leftover.w) || 0, Number(leftover.h) || 0);
          if (long >= 0.4 && long <= 1.15) geometry = leftover;
        }
      }
      let paintOutline = geometry ? symbolBodyOutline(geometry, page.tokens, { paths: page.paths }) : null;
      let geometryPoint = geometry ? {
        x: Number(paintOutline?.cx ?? geometry.cx),
        y: Number(paintOutline?.cy ?? geometry.cy),
      } : null;
      // Prefer extracted fixture geometry. When the type mark sits on the symbol
      // itself (slashed-circle cans, OS, GFI, quoted Revit types), the tag *is*
      // the device — place the fill there instead of inventing an offset or
      // dropping the count. Chrome/title-block stays dropped. A classified
      // token with no symbol body stays as UNKNOWN/REVIEW instead of vanishing.
      if (geometryPoint && !placementAllowed(geometryPoint, { sitePlan, adaptive: true, tokens: page.tokens })) continue;
      if (!geometryPoint && allowsTagOnSymbolFallback(token, symbol) && placementAllowed({ x: token.x, y: token.y }, { sitePlan, adaptive: true, tokens: page.tokens })) {
        const fallbackHint = hint
          || (isLightingFixtureCode(printedCode) || printedCode === "F" || fixtureSizeKey(token.text) || /^(2x4|2x2|1x4|transformer|pad-tx)$/.test(symbol?.id || "")
            ? "rect"
            : "circle");
        geometry = tagOnSymbolGeometry(token, { shapeHint: fallbackHint });
        paintOutline = geometry ? symbolBodyOutline(geometry, page.tokens, { paths: page.paths }) : null;
        geometryPoint = geometry ? {
          x: Number(paintOutline?.cx ?? geometry.cx),
          y: Number(paintOutline?.cy ?? geometry.cy),
        } : null;
      }
      if (geometryPoint) {
        const snapped = snapQuotedTypeOntoTag(token, geometry, geometryPoint, hint);
        if (snapped) {
          geometry = snapped;
          paintOutline = symbolBodyOutline(geometry, page.tokens, { paths: page.paths });
          geometryPoint = {
            x: Number(paintOutline?.cx ?? geometry.cx),
            y: Number(paintOutline?.cy ?? geometry.cy),
          };
        }
      }
      if (!geometryPoint) {
        const review = reviewCandidateMark({
          trade,
          sheet: page.page,
          label: labelLocationFromToken(token),
          reason: "classified-without-symbol-body",
          sources: ["text"],
          scores: { text: 0.55 },
        });
        if (review) {
          counts.push(review);
          seen.push({ ...review, tagX: token.x, tagY: token.y });
        }
        continue;
      }
      const placed = geometryPoint;
      const geometrySource = geometry?.outline?.source || geometry?.source || "text";
      const geometryAnchored = geometrySource !== "text";
      const compact = normalizeTakeoffText(normalizeTypeMark(token.text));
      const fromLegend = aliases.some((alias) => normalizeTakeoffText(alias.code) === compact && alias.symbol?.id === symbol.id);
      const printed = normalizeTypeMark(token.text).toUpperCase();
      const typeCode = fromLegend || isLightingFixtureCode(printed) || printed === "F" || /^(WP|SP|SPR|GFI|GFI\/WP|OS|R|P2|DB|DOORBELL|FACP)$/.test(printed)
        ? (printed === "DOORBELL" ? "DB" : printed)
        : (taggedEquipmentCode(token.text) || symbol.abbr || "").toUpperCase();
      const near = seen.some((item) => {
        if (item.sheet !== page.page) return false;
        const sameType = item.typeCode === typeCode
          || (typeCode === "GFI" && item.typeCode === "GFI/WP")
          || (typeCode === "GFI/WP" && item.typeCode === "GFI");
        if (!sameType) return false;
        const tagDist = Math.hypot((item.tagX ?? item.x) - token.x, (item.tagY ?? item.y) - token.y);
        if (powerDeviceTag && tagDist >= 0.55) return false;
        return tagDist < 0.35 || (distance(item, placed) < 0.42 && tagDist < 0.9);
      });
      if (near) continue;
      // Point devices without a trusted vector/raster perimeter stay text-located.
      // Do not invent a generic circle fill — strict AI paint forbids fabricated
      // bodies (detectionRecord / strictAiSymbolPainting).
      const resolvedOutlineSource = paintOutline?.source || geometrySource || "text";
      const mark = attachDetectionRecord({
        id: newId(),
        source: "ai",
        trade,
        type: "count",
        sheet: page.page,
        x: placed.x,
        y: placed.y,
        category: symbol.takeoffCategory || symbol.category,
        symbol: symbol.id,
        symbolLabel: symbol.label,
        abbr: symbol.abbr,
        typeCode,
        color,
        matchedFrom: fromLegend ? "legend" : "drawing",
        legendEntryId: entry?.legend?.id || null,
        legendCode: entry?.code || typeCode,
        legendLabel: entry?.legend?.label || entry?.symbol?.label || symbol?.label || "",
        legendCategory: entry?.legend?.takeoffCategory || entry?.legend?.category || entry?.symbol?.takeoffCategory || entry?.symbol?.category || symbol?.takeoffCategory || symbol?.category || "",
        legendSource: entry?.legend?.source || entry?.symbol?.source || "",
        legendSourcePage: entry?.legend?.page || entry?.symbol?.page || null,
        outline: paintOutline,
        outlineSource: resolvedOutlineSource,
        detectSource: DETECT_SOURCE_ORIGINAL_PDF,
        confidence: geometrySource === "vector" ? "high" : "medium",
        reviewStatus: "pending",
        layer: "device",
        anchor: anchorIds.has(symbol.id),
      }, {
        geometry,
        symbolBodyLocation: placed,
        labelLocation: labelLocationFromToken(token),
        circuitTagLocation: nearbyCircuitTag(token, page.tokens),
        detectionSources: [fromLegend ? "legend" : "drawing", geometrySource].filter(Boolean),
        vectorMatchScore: geometrySource === "vector" ? 0.9 : 0,
        legendMatchScore: fromLegend ? 0.85 : 0,
        textContextScore: 0.7,
        visualMatchScore: powerGlyph ? 0.85 : 0,
        // A printed type label without a measured symbol body is not a device
        // match. Keep it visible for review, but never add it to bid quantities.
        requiresReview: !geometryAnchored || !paintDeviceOutline({
          source: "ai", type: "count", symbol: symbol.id, symbolLabel: symbol.label,
          category: symbol.takeoffCategory || symbol.category, typeCode,
          x: placed.x, y: placed.y, outline: paintOutline, outlineSource: resolvedOutlineSource,
        }),
      });
      counts.push(mark);
      seen.push({ ...mark, tagX: token.x, tagY: token.y });
      if (geometryAnchored) usedGeometry.add(geometry);
    }
    // Process confirmed labeled detections first. Review-only visual candidates
    // must not reserve geometry and suppress actual legend-linked devices.
    // Visual legend pass: detect repeated graphical symbols even when the plan has
    // no adjacent type text. This is required for power receptacles and many light
    // fixtures whose only identity is their legend geometry.
    const visualHits = timedScan(page, pageDictionary, {
      planType,
      threshold: 0.74,
      strictSize: false,
      occupyRadius: 0.24,
      occupied: seen.filter((item) => item.sheet === page.page),
    });
    for (const visual of visualHits) {
      const geometry = visual.geometry;
      const paintOutline = symbolBodyOutline(geometry, page.tokens, { paths: page.paths });
      const placed = {
        x: Number(paintOutline?.cx ?? geometry.cx),
        y: Number(paintOutline?.cy ?? geometry.cy),
      };
      if (isVisualOnlyEquipmentHit(visual, page, placed)) continue;
      if (isVisualOnlySpecialtyHit({ ...visual, geometry }, page, placed)) continue;
      if (!placementAllowed(placed, { sitePlan, adaptive: true, tokens: page.tokens })) continue;
      const duplicate = seen.some((item) => item.sheet === page.page && distance(item, placed) < 0.34);
      if (duplicate) continue;
      const review = reviewCandidateMark({
        trade,
        sheet: page.page,
        geometry,
        reason: "legend-geometry-review",
        sources: ["legend-geometry", "vector"],
        scores: { visual: visual.score, legend: visual.score, vector: visual.score },
      });
      if (!review) continue;
      counts.push(review);
      seen.push({ ...review, tagX: placed.x, tagY: placed.y });
    }
    // After labeled hits exist, copy their extracted bodies and slash/tick
    // fragments across the same sheet to recover devices that have no printed type mark.
    const pageCounts = counts.filter((mark) => mark.sheet === page.page);
    if (planType === "power") dictionary = attachPowerGlyphPrototypes(dictionary, pageCounts, page);
    dictionary = attachConfirmedGeometryPrototypes(dictionary, pageCounts);
    dictionary = attachFragmentPrototypes(dictionary, pageCounts, page);
    const scanDictionary = dictionaryForPlan(dictionary, planType);
    const occupied = seen.filter((item) => (
      item.sheet === page.page
      && (planType !== "lighting" || !isReviewOnlyMark(item))
    ));
    const twinHits = planType === "power" ? [] : timedScan(page, {
      ...scanDictionary,
      entries: (scanDictionary.entries || []).filter((entry) => /^\d{1,2}e?$/i.test(entry.code || "") && /2x4|troffer/i.test(entry.symbol?.label || "")),
    }, {
      planType,
      threshold: 0.80,
      strictSize: false,
      keepSeedBody: true,
      twinHatch: true,
      occupyRadius: 1.55,
      occupied,
    }).filter((hit) => {
      const code = String(hit.entry?.code || "").toLowerCase();
      if (!code.endsWith("e")) return true;
      const nearby = (page.paths || []).filter((path) => Math.hypot((path.cx || 0) - hit.geometry.cx, (path.cy || 0) - hit.geometry.cy) <= 0.8);
      return isEmergencyHatch(hit.geometry, nearby);
    });
    // General high-confidence scan first (Soccer FP guard). Twin hatch pass
    // follows with keepSeedBody so 1 vs 1E can still settle when the generic
    // pass left a gap — distKey now keys by type code so both twins compete.
    const unlabeledHits = [
      ...timedScan(page, scanDictionary, {
        planType,
        threshold: 0.9,
        strictSize: true,
        occupyRadius: 0.72,
        occupied,
      }),
      ...twinHits,
      ...(planType === "power" ? scanUnlabeledPowerGlyphs(page, {
        occupied: occupied.filter((item) => !isReviewOnlyMark(item)),
        symbols: matchSymbols,
      }) : []),
    ];
    for (const visual of unlabeledHits) {
      const geometry = visual.geometry;
      const symbol = visual.entry?.symbol;
      if (!symbol) continue;
      const trustedPowerGlyph = isTrustedUnlabeledPowerGlyph(visual, planType);
      const placed = { x: geometry.cx, y: geometry.cy };
      if (isVisualOnlyEquipmentHit(visual, page, placed)) continue;
      if (!trustedPowerGlyph && isVisualOnlySpecialtyHit({ ...visual, geometry }, page, placed)) continue;
      const titleBand = planType !== "power" && (placed.x > 64 || placed.y < 12);
      if (!placementAllowed(placed, { sitePlan, adaptive: true, tokens: page.tokens }) || !isPlanInterior(placed, { adaptive: true }) || isPlotStampToken(placed, page.tokens) || titleBand) continue;
      if (looksLikeHexNoteGlyph(geometry)) continue;
      const existingIndex = counts.findIndex((mark) => mark.sheet === page.page && distance(mark, placed) < 0.34);
      const existing = existingIndex >= 0 ? counts[existingIndex] : null;
      if (existing && !isReviewOnlyMark(existing)) continue;
      if (trustedPowerGlyph) {
        removeNearbyReviewMarks(counts, seen, page.page, placed);
        const paintOutline = geometry.outline || geometry;
        const mark = attachDetectionRecord({
          id: newId(),
          source: "ai",
          trade,
          type: "count",
          sheet: page.page,
          x: placed.x,
          y: placed.y,
          category: symbol.takeoffCategory || symbol.category || "Receptacles",
          symbol: symbol.id || "duplex",
          symbolLabel: symbol.label || "Duplex receptacle",
          abbr: symbol.abbr || "R",
          typeCode: "R",
          color,
          matchedFrom: "plan-glyph",
          outline: paintOutline,
          outlineSource: paintOutline?.source || geometry?.source || "vector",
          detectSource: DETECT_SOURCE_ORIGINAL_PDF,
          confidence: "high",
          reviewStatus: "pending",
          layer: "device",
          geometryScore: visual.score,
        }, {
          geometry,
          symbolBodyLocation: placed,
          detectionSources: ["plan-glyph", "vector"],
          vectorMatchScore: visual.score,
          visualMatchScore: visual.score,
          combinedConfidence: visual.score,
          requiresReview: false,
        });
        counts.push(mark);
        seen.push({ ...mark, tagX: placed.x, tagY: placed.y });
        continue;
      }
      if (planType === "lighting" && visual.ambiguous) {
        if (existing) continue;
        const review = reviewCandidateMark({
          trade,
          sheet: page.page,
          geometry,
          reason: "detector-disagreement",
          sources: ["plan-repeat", "legend-geometry"],
          scores: { visual: visual.score, legend: visual.score, vector: visual.score },
        });
        if (review) {
          counts.push(review);
          seen.push({ ...review, tagX: placed.x, tagY: placed.y });
        }
        continue;
      }
      // Strong unlabeled legend-geometry hits are typed plan-repeat counts
      // (Soccer/Pottsville unlabeled 1E and 2x4 twins). Ambiguous lighting
      // stays review-only above; specialty/equipment visual-only stays skipped.
      const typeCode = String(visual.entry?.code || symbol.abbr || "").toUpperCase();
      // Soccer FP guard: unlabeled lighting digits without a nearby printed tag
      // may only become bid counts for clear 2x4/troffer twins (hatch settles
      // 1 vs 1E). Strip lights and unmatched E bodies stay review-only.
      if (planType === "lighting" && /^\d{1,2}E?$/i.test(typeCode)) {
        const printed = matchingPrintedLegend(placed, page, dictionary, planType, visual.entry);
        if (!printed) {
          const nearby = (page.paths || []).filter((path) => (
            Math.hypot((path.cx || 0) - placed.x, (path.cy || 0) - placed.y) <= 0.8
          ));
          const trofferFamily = /2x4|troffer/i.test(`${visual.entry?.symbol?.label || ""} ${symbol.label || ""}`);
          // Only sheet-confirmed twins count — catalog 2E must not block a lone
          // type-2 plan-repeat on the unlabeled lookalike fixture.
          const sheetCodes = new Set(
            counts
              .filter((mark) => mark.sheet === page.page && !isReviewOnlyMark(mark))
              .map((mark) => String(mark.typeCode || "").toUpperCase()),
          );
          const twinCode = /E$/i.test(typeCode) ? typeCode.replace(/E$/i, "") : `${typeCode}E`;
          const hasTwin = sheetCodes.has(typeCode) && sheetCodes.has(twinCode);
          const endsE = /E$/i.test(typeCode);
          let allowTyped = true;
          if (hasTwin) {
            if (endsE && !isEmergencyHatch(geometry, nearby)) allowTyped = false;
            else if (!endsE && isHatchedFixture(geometry, nearby)) allowTyped = false;
            else if (!trofferFamily && !/^(1|2|4)$/i.test(typeCode)) allowTyped = false;
          }
          if (!allowTyped) {
            if (existing) continue;
            const review = reviewCandidateMark({
              trade,
              sheet: page.page,
              geometry,
              reason: "unlabeled-lighting-digit",
              sources: ["plan-repeat", "legend-geometry"],
              scores: { visual: visual.score, legend: visual.score, vector: visual.score },
            });
            if (review) {
              counts.push(review);
              seen.push({ ...review, tagX: placed.x, tagY: placed.y });
            }
            continue;
          }
        }
      }
      const mark = attachDetectionRecord({
        id: newId(),
        source: "ai",
        trade,
        type: "count",
        sheet: page.page,
        x: placed.x,
        y: placed.y,
        category: symbol.takeoffCategory || symbol.category,
        symbol: symbol.id,
        symbolLabel: symbol.label,
        abbr: symbol.abbr,
        typeCode,
        color,
        matchedFrom: "plan-repeat",
        outline: geometry.outline,
        outlineSource: geometry.outline?.source || geometry.source || "vector",
        detectSource: DETECT_SOURCE_ORIGINAL_PDF,
        confidence: visual.ambiguous ? "medium" : "high",
        reviewStatus: visual.ambiguous ? "pending" : "accepted",
        detectionAmbiguous: Boolean(visual.ambiguous),
        geometryMargin: visual.margin,
        layer: "device",
        anchor: anchorIds.has(symbol.id),
        geometryScore: visual.score,
      }, {
        geometry,
        symbolBodyLocation: placed,
        detectionSources: ["plan-repeat", "vector"],
        visualMatchScore: visual.score,
        vectorMatchScore: visual.score,
        legendMatchScore: 0.8,
        requiresReview: Boolean(visual.ambiguous),
        reviewReason: visual.ambiguous ? "detector-disagreement" : "",
      });
      if (existing && isReviewOnlyMark(existing)) {
        counts[existingIndex] = mark;
        const seenIndex = seen.findIndex((item) => item.sheet === page.page && distance(item, placed) < 0.34);
        if (seenIndex >= 0) seen[seenIndex] = { ...mark, tagX: placed.x, tagY: placed.y };
      } else {
        counts.push(mark);
        seen.push({ sheet: page.page, x: placed.x, y: placed.y, typeCode, tagX: placed.x, tagY: placed.y });
      }
      for (const part of geometry.parts || []) usedGeometry.add(part);
    }
    // Keep mid-confidence visual hits as UNKNOWN/REVIEW instead of deleting them.
    // Chrome, hex notes, hatch ticks, and title-block stamps stay dropped.
    const reviewHits = timedScan(page, scanDictionary, {
      planType,
      threshold: REVIEW_VISUAL_THRESHOLD,
      occupyRadius: 0.34,
      occupied: seen.filter((item) => item.sheet === page.page),
    });
    for (const visual of reviewHits) {
      const geometry = visual.geometry;
      const placed = { x: geometry.cx, y: geometry.cy };
      const titleBand = planType !== "power" && (placed.x > 64 || placed.y < 12);
      if (!placementAllowed(placed, { sitePlan, adaptive: true, tokens: page.tokens }) || !isPlanInterior(placed, { adaptive: true }) || isPlotStampToken(placed, page.tokens) || titleBand) continue;
      if (looksLikeHexNoteGlyph(geometry) || isHatchTickCluster(geometry, page.paths || [])) continue;
      const duplicate = seen.some((item) => item.sheet === page.page && distance(item, placed) < 0.34);
      if (duplicate) continue;
      // Printed type-tag glyphs next to an accepted fixture body are not a second
      // device — they are the label for the count already on the body.
      const tagGlyphBesideBody = counts.some((mark) => {
        if (mark.sheet !== page.page || isReviewOnlyMark(mark)) return false;
        if (distance(mark, placed) >= 1.55) return false;
        const long = Math.max(Number(geometry.w) || 0, Number(geometry.h) || 0);
        return long > 0 && long < 0.78;
      });
      if (tagGlyphBesideBody) continue;
      const review = reviewCandidateMark({
        trade,
        sheet: page.page,
        geometry,
        reason: "low-confidence-visual",
        sources: ["legend-geometry"],
        scores: { visual: visual.score, legend: visual.score, vector: visual.score },
      });
      if (!review) continue;
      counts.push(review);
      seen.push({ ...review, tagX: placed.x, tagY: placed.y });
    }
    // Final high-recall recovery pass: search each legend type independently
    // after normal detection has established prototypes. This catches repeated
    // symbols that were skipped by the global competition/deduplication pass.
    const recoveryHits = remainingMs() > 200
      ? recoverMissedLegendSymbols(page, scanDictionary, {
        planType,
        occupied: seen.filter((item) => item.sheet === page.page),
        deadline,
        completeScan,
      })
      : [];
    for (const visual of recoveryHits) {
      const geometry = visual.geometry;
      const symbol = visual.entry?.symbol;
      if (!geometry || !symbol) continue;
      const paintOutline = symbolBodyOutline(geometry, page.tokens, { paths: page.paths });
      const placed = {
        x: Number(paintOutline?.cx ?? geometry.cx),
        y: Number(paintOutline?.cy ?? geometry.cy),
      };
      if (isVisualOnlySpecialtyHit(visual, page, placed)) continue;
      if (!placementAllowed(placed, { sitePlan, adaptive: true, tokens: page.tokens }) || !isPlanInterior(placed, { adaptive: true }) || isPlotStampToken(placed, page.tokens)) continue;
      if (placed.y < 12) continue;
      if (looksLikeHexNoteGlyph(geometry) || isHatchTickCluster(geometry, page.paths || [])) continue;
      if (seen.some((item) => item.sheet === page.page && distance(item, placed) < 0.28)) continue;
      const countable = isCountableLegendRecovery(visual, paintOutline);
      const recoveryMark = countable
        ? attachDetectionRecord({
          id: newId(),
          source: "ai",
          trade,
          type: "count",
          sheet: page.page,
          x: placed.x,
          y: placed.y,
          category: symbol.takeoffCategory || symbol.category,
          symbol: symbol.id,
          symbolLabel: symbol.label,
          abbr: symbol.abbr,
          typeCode: String(visual.entry.code || symbol.abbr || "").toUpperCase(),
          color,
          matchedFrom: "legend-geometry-recovery",
          outline: paintOutline,
          outlineSource: paintOutline.source || geometry.source || "vector",
          detectSource: DETECT_SOURCE_ORIGINAL_PDF,
          confidence: "high",
          reviewStatus: "accepted",
          layer: "device",
          geometryScore: visual.score,
        }, {
          geometry,
          symbolBodyLocation: placed,
          detectionSources: ["legend-recovery", "legend-geometry"],
          visualMatchScore: visual.score,
          legendMatchScore: visual.score,
          vectorMatchScore: visual.score,
          requiresReview: false,
        })
        : reviewCandidateMark({
          trade,
          sheet: page.page,
          geometry,
          reason: matchingPrintedLegend(placed, page, dictionary, planType, visual.entry)
            ? "duplicate-legend-recovery"
            : "unlabeled-legend-recovery",
          sources: ["legend-recovery"],
          scores: { visual: visual.score, legend: visual.score, vector: visual.score },
        });
      if (recoveryMark) {
        counts.push(recoveryMark);
        seen.push({ ...recoveryMark, tagX: placed.x, tagY: placed.y });
      }
    }

    const rasterHits = matchRasterToLegend(rasterCandidatesFromPage(page), dictionary, {
      threshold: REVIEW_VISUAL_THRESHOLD,
    });
    for (const visual of rasterHits) {
      const geometry = visual.geometry;
      const paintOutline = symbolBodyOutline(geometry, page.tokens, { paths: page.paths });
      const placed = {
        x: Number(paintOutline?.cx ?? geometry.cx),
        y: Number(paintOutline?.cy ?? geometry.cy),
      };
      if (isVisualOnlyEquipmentHit(visual, page, placed)) continue;
      if (isVisualOnlySpecialtyHit(visual, page, placed)) continue;
      const titleBand = placed.y < 12;
      if (!placementAllowed(placed, { sitePlan, adaptive: true, tokens: page.tokens }) || !isPlanInterior(placed, { adaptive: true }) || isPlotStampToken(placed, page.tokens) || titleBand) continue;
      if (looksLikeHexNoteGlyph(geometry) || isHatchTickCluster(geometry, page.paths || [])) continue;
      const existing = counts.find((mark) => mark.sheet === page.page && distance(mark, placed) < 0.4);
      if (existing) {
        existing.detectionSources = [...new Set([...(existing.detectionSources || []), "raster"])];
        existing.visualMatchScore = Math.max(Number(existing.visualMatchScore) || 0, visual.score);
        const rasterCode = String(visual.entry?.code || "").toUpperCase();
        const codeMatches = compactLegendCode(rasterCode) === compactLegendCode(existing.typeCode);
        // A text-only placeholder shouldn't block a later measured raster
        // match. Preserve the typed identity and keep raster-only evidence in
        // review until the estimator verifies the actual symbol.
        if (codeMatches && visual.score >= 0.9 && !visual.ambiguous
          && (!existing.outline || existing.outlineSource === "text")
          && paintOutline?.source === "raster"
          && isUsablePaintOutline(paintOutline, placed, 2.3)) {
          Object.assign(existing, attachDetectionRecord({
            ...existing, outline: paintOutline, outlineSource: "raster",
            matchedFrom: "raster", confidence: "medium", reviewStatus: "pending",
          }, {
            geometry, symbolBodyLocation: placed, labelLocation: existing.labelLocation,
            circuitTagLocation: existing.circuitTagLocation, detectionSources: existing.detectionSources,
            visualMatchScore: visual.score, legendMatchScore: visual.score,
            requiresReview: true, reviewReason: "raster-only",
          }));
        } else if (rasterCode && !codeMatches && existing.typeCode && !isReviewOnlyMark(existing)) {
          existing.requiresReview = true;
          existing.detectionAmbiguous = true;
          existing.reviewReason = existing.reviewReason || "detector-disagreement";
        }
        continue;
      }
      const symbol = visual.entry?.symbol;
      if (visual.score >= 0.84 && symbol && !visual.ambiguous) {
        const mark = attachDetectionRecord({
          id: newId(),
          source: "ai",
          trade,
          type: "count",
          sheet: page.page,
          x: placed.x,
          y: placed.y,
          category: symbol.takeoffCategory || symbol.category,
          symbol: symbol.id,
          symbolLabel: symbol.label,
          abbr: symbol.abbr,
          typeCode: String(visual.entry.code || symbol.abbr || "").toUpperCase(),
          color,
          matchedFrom: "raster",
          outline: paintOutline,
          outlineSource: paintOutline?.source || "raster",
          detectSource: DETECT_SOURCE_ORIGINAL_PDF,
          confidence: "medium",
          reviewStatus: "pending",
          layer: "device",
          geometryScore: visual.score,
        }, {
          geometry,
          symbolBodyLocation: placed,
          detectionSources: ["raster"],
          visualMatchScore: visual.score,
          requiresReview: true,
          reviewReason: "raster-only",
        });
        counts.push(mark);
        seen.push({ ...mark, tagX: placed.x, tagY: placed.y });
        continue;
      }
      const review = reviewCandidateMark({
        trade,
        sheet: page.page,
        geometry,
        reason: visual.ambiguous ? "detector-disagreement" : "low-confidence-visual",
        sources: ["raster"],
        scores: { visual: visual.score },
      });
      if (!review) continue;
      counts.push(review);
      seen.push({ ...review, tagX: placed.x, tagY: placed.y });
    }
    if (planType === "lighting") {
      for (const path of page.paths || []) {
        if (!looksLikeRecessedCanBody(path)) continue;
        const placed = { x: path.cx, y: path.cy };
        if (!placementAllowed(placed, { sitePlan, adaptive: true, tokens: page.tokens }) || !isPlanInterior(placed, { adaptive: true }) || placed.y < 12) continue;
        if (isPlotStampToken(placed, page.tokens)) continue;
        if (seen.some((item) => item.sheet === page.page && distance(item, placed) < 0.55)) continue;
        // Skip type-tag glyphs sitting beside an already-accepted fixture body.
        if (counts.some((mark) => mark.sheet === page.page && !isReviewOnlyMark(mark) && distance(mark, placed) < 1.55)) continue;
        const review = typedLightingBodyMark({
          trade,
          sheet: page.page,
          geometry: path,
          placed,
          tokens: page.tokens,
          paths: page.paths,
          symbols: matchSymbols,
          color,
          sources: ["vector"],
          scores: { visual: 0.7, vector: 0.75 },
        });
        if (!review) continue;
        counts.push(review);
        seen.push({ ...review, tagX: placed.x, tagY: placed.y });
      }
    }
  }
  let validatedCounts = validateTaggedEquipmentMarks(
    keepLabeledSpecialtyMarks(dedupePhysicalSymbols(counts), pages),
    pages,
  );
  validatedCounts = addMissingSpecialtyTokenReviewMarks(validatedCounts, scanPages, {
    trade,
    color,
    symbols: matchSymbols,
    aliases,
  });
  const anchors = validatedCounts.filter((mark) => mark.anchor && !isReviewOnlyMark(mark));
  const devices = validatedCounts.filter((mark) => !mark.anchor && !isReviewOnlyMark(mark));
  const sections = findConduitSections(pages, trade, dictionary);
  const groups = groupHomeruns(devices, anchors, maxHomeruns, { sections });
  const conduits = groups.map((group, index) => {
    const points = conduitRoutePoints(group.devices, group.anchor);
    if (points.length < 2) return null;
    const mark = {
      id: newId(),
      source: "ai",
      trade,
      type: "route",
      tool: "conduit",
      // This is a proximity-based grouping for estimating, not a traced
      // printed branch-circuit path. Never present it as verified wiring.
      routeEvidence: "proximity-only",
      routeVerified: false,
      requiresReview: true,
      reviewReason: "not-traced-from-print",
      sheet: (group.anchor || group.devices[0]).sheet,
      points,
      runNumber: index + 1,
      category: "Raceway",
      symbol: conduit?.id || "emt-3-4",
      symbolLabel: conduit?.label || '3/4" EMT',
      abbr: conduit?.size || '3/4"',
      conduitSize: conduit?.size || '3/4"',
      conduitMaterial: conduit?.material || "EMT",
      color,
      parallelRuns: 1,
      homerunCount: group.devices.length,
    };
    mark.runLabel = conduitRunLabel(mark);
    return mark;
  }).filter(Boolean);
  const callouts = findConduitRunCallouts(pages, trade, dictionary);
  conduits.push(...applyConduitCallouts(conduits, callouts, anchors, conduits.length, trade, color));
  const cap = Math.max(1, Number(maxHomeruns) || DEFAULT_MAX_HOMERUNS);
  const pageKinds = Object.fromEntries((pages || []).filter((page) => page?.page).map((page) => [page.page, scanPages.includes(page) ? "drawing" : page.kind]));
  const noteMarks = notesToMarks(extractSheetNotes(pages, trade), trade);
  const coloredMarks = applyDeviceTypeColors([
    ...validatedCounts.map(({ anchor, ...mark }) => mark),
    ...conduits,
    ...noteMarks,
  ]);
  const persistedCount = persistedPlanDeviceCount(validatedCounts, pageKinds);
  const legendHits = validatedCounts.filter((mark) => mark.matchedFrom === "legend").length;
  const scannedPageNumbers = new Set(scanPages.map((page) => page.page));
  const skipped = (pages || []).filter((page) => !scannedPageNumbers.has(page.page));
  const skippedSheets = skipped.map((page) => ({
    page: page.page,
    kind: page.kind || "drawing",
    discipline: pageDiscipline(page),
    sheetId: page.sheetId || "",
    title: page.title || "",
  }));
  const skippedTrades = [...new Set(skippedSheets.map((page) => page.discipline))].filter((item) => item && item !== "unknown");
  const skipNote = skipped.length
    ? ` Skipped ${skipped.length} non-${trade} sheet(s)${skippedTrades.length ? ` (${skippedTrades.join(", ")})` : ""}.`
    : "";
  const reconciliation = reconcilePlanToSchedule({
    marks: validatedCounts,
    pages,
    pageKinds,
    trade,
  });
  const searchManifest = buildTradeSearchManifest({
    pages,
    trade,
    dictionary,
    marks: validatedCounts,
    shouldScanPage: (page) => scannedPageNumbers.has(page.page),
  });
  const sheetDiagnostics = (pages || []).map((page) => {
    const scanned = scannedPageNumbers.has(page.page);
    const pageMarks = validatedCounts.filter((mark) => Number(mark.sheet) === Number(page.page));
    const acceptedDevices = pageMarks.filter((mark) => isPersistedPlanDetection(mark, pageKinds)).length;
    const reviewCandidates = pageMarks.filter((mark) => !isPersistedPlanDetection(mark, pageKinds)).length;
    const typedWithoutOutline = pageMarks.filter((mark) => !isReviewOnlyMark(mark) && !paintDeviceOutline(mark)).length;
    const rasterCandidates = rasterCandidatesFromPage(page).length;
    const legendTargets = searchManifest.sheets.find((sheet) => Number(sheet.page) === Number(page.page))?.symbols?.length || 0;
    const status = !scanned ? "not-scanned"
      : !(page.paths || []).length && !rasterCandidates ? "no-symbol-geometry"
        : !acceptedDevices && !reviewCandidates && !legendTargets ? "no-legend-targets"
          : !acceptedDevices && !reviewCandidates ? "no-matches"
            : reviewCandidates ? "review-required"
              : !legendTargets ? "detected-no-legend" : "detected";
    return {
      page: page.page,
      sheetId: page.sheetId || findSheetId(page.tokens || []),
      title: page.title || "",
      kind: page.kind || "drawing",
      scanned,
      textTokens: (page.tokens || []).length,
      vectorPaths: (page.paths || []).length,
      rasterCandidates,
      geometryError: page.geometryError || "",
      rasterError: page.rasterError || "",
      legendTargets,
      acceptedDevices,
      typedWithoutOutline,
      reviewCandidates,
      status,
    };
  });
  return {
    marks: coloredMarks,
    summary: persistedCount
      ? `AI ${trade} takeoff: ${persistedCount} devices from the drawing${legendHits ? ` (${legendHits} matched from the legend)` : ""}, ${conduits.length} conduit runs on ${trade} sheets showing run count and path, max ${cap} homeruns per conduit.${skipNote}`
      : `No ${trade} symbols were found on ${trade} sheets.${skipNote || " Counts stay empty until that trade is labeled on the sheets."}`,
    deviceCount: persistedCount,
    reviewCount: validatedCounts.filter((mark) => !isPersistedPlanDetection(mark, pageKinds)).length,
    conduitCount: conduits.length,
    noteCount: noteMarks.length,
    skippedSheets,
    reconciliation,
    searchManifest,
    sheetDiagnostics,
    reconciliationNote: describeReconciliation(reconciliation),
  };
}
