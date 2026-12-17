import assert from "node:assert/strict";
import {
  drawingSymbolsFromDocs,
  parseDrawingSymbolsFromIndexedPage,
} from "./drawing-docs.js";
import {
  legendDictionaryFromPages,
  legendEntryForPrintedToken,
} from "./aiTakeoff.js";
import { shouldRunFullPageOcr } from "./aiPageOcr.js";
import { paletteForTrade } from "./trades.js";

const schedulePage = {
  page: 81,
  kind: "equipment-schedule",
  discipline: "electrical",
  sheetId: "E3.2",
  tokens: [
    { text: "TYPE", x: 12, y: 20 },
    { text: "A1", x: 20, y: 20 },
    { text: "2X4", x: 28, y: 20 },
    { text: "LED", x: 36, y: 20 },
    { text: "TROFFER", x: 44, y: 20 },
    { text: "TYPE", x: 12, y: 24 },
    { text: "GFI", x: 20, y: 24 },
    { text: "20A", x: 28, y: 24 },
    { text: "RECEPTACLE", x: 36, y: 24 },
  ],
};

const parsed = parseDrawingSymbolsFromIndexedPage(schedulePage);
assert(parsed.scheduleItems.length >= 1, "indexed schedule tokens produce schedule types");
const docs = {
  symbols: parsed.symbols,
  scheduleItems: parsed.scheduleItems,
};
const drawingSymbols = drawingSymbolsFromDocs(docs);
assert(drawingSymbols.some((item) => item.abbr === "GFI"), "GFI enters the drawing legend from indexed OCR tokens");

const powerPlan = {
  page: 77,
  kind: "drawing",
  discipline: "electrical",
  sheetId: "E2.1",
  planType: "power",
  tokens: [
    { text: "GFI", x: 40, y: 50 },
    { text: "GFI", x: 42, y: 55 },
    { text: "1ST", x: 70, y: 90 },
    { text: "FLOOR", x: 76, y: 90 },
    { text: "POWER", x: 82, y: 90 },
    { text: "PLAN", x: 88, y: 90 },
    { text: "E2.1", x: 92, y: 94 },
  ],
  paths: [
    { cx: 40, cy: 50, w: 0.75, h: 0.75, kind: "rect" },
    { cx: 42, cy: 55, w: 0.75, h: 0.75, kind: "rect" },
  ],
};

const palette = paletteForTrade("electrical", drawingSymbols);
const dictionary = legendDictionaryFromPages([schedulePage, powerPlan], drawingSymbols, palette.symbols, "electrical");
assert(dictionary.entries.some((entry) => entry.code === "GFI"), "legend dictionary is populated from indexed schedule evidence");

const gfiEntry = legendEntryForPrintedToken({ text: "GFI" }, dictionary);
assert(gfiEntry?.code === "GFI", "printed GFI tokens resolve against the indexed project legend");

assert.equal(
  shouldRunFullPageOcr({ kind: "other", sheetId: "E2.1", discipline: "unknown", tokens: [{ text: "E2.1", x: 90, y: 94 }] }, { trade: "electrical" }),
  true,
  "sparse E2.x sheets still receive full-page OCR for electrical takeoff",
);

console.log("madison indexed legend regression passed");