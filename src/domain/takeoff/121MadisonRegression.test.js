import { readFileSync } from "node:fs";
import { shouldScan } from "./aiTakeoff.js";
import { classifyPageText, inferElectricalPlanTypeFromSheetId, pagePlanType } from "./drawing-docs.js";
import { pageMatchesTrade, parseSheetId } from "./sheetDiscipline.js";

function assert(condition, message) {
  if (!condition) {
    console.error("FAIL", message);
    process.exitCode = 1;
  }
}

const fixture = JSON.parse(readFileSync(new URL("./fixtures/121-madison-full-set.json", import.meta.url), "utf8"));
assert(fixture.pdfPages === 85, "full set contains all 85 pages");
assert(fixture.sourceKind.includes("image-only"), "fixture records that this is a rasterized print-to-PDF with no text layer");

const electricalPlans = fixture.sheets.filter((sheet) => sheet.discipline === "electrical" && sheet.kind === "drawing");
assert(electricalPlans.map((sheet) => sheet.sheetId).join(",") === "E1.1,E1.2,E2.1,E2.2,E2.3", "five electrical lighting/power plans are identified");
const expectedElectricalPages = { "E1.1": 75, "E1.2": 76, "E2.1": 77, "E2.2": 78, "E2.3": 79 };
for (const sheet of electricalPlans) {
  assert(sheet.pdfPage === expectedElectricalPages[sheet.sheetId], `${sheet.sheetId} is mapped to the OCR-verified PDF page`);
}
const ocrTitleSamples = [
  { text: "1ST FLOOR LIGHTING PLAN E1.1", sheetId: "E1.1", kind: "drawing" },
  { text: "2ND FLOOR LIGHTING PLAN E1.2", sheetId: "E1.2", kind: "drawing" },
  { text: "1ST FLOOR - POWER PLAN E2.1", sheetId: "E2.1", kind: "drawing" },
  { text: "2ND FLOOR - POWER PLAN E2.2", sheetId: "E2.2", kind: "drawing" },
  { text: "ROOF POWER E2.3", sheetId: "E2.3", kind: "drawing" },
  { text: "ELECTRICAL RISER DIAGRAM E3.1", sheetId: "E3.1", kind: "oneline" },
  { text: "ELECTRICAL SCHEDULES E3.2", sheetId: "E3.2", kind: "equipment-schedule" },
  { text: "ELECTRICAL SPECIFICATIONS E4.1", sheetId: "E4.1", kind: "spec" },
];
for (const sample of ocrTitleSamples) {
  assert(parseSheetId(sample.text) === sample.sheetId, `OCR title sample resolves ${sample.sheetId}`);
  assert(classifyPageText(sample.text) === sample.kind, `OCR title sample classifies ${sample.sheetId} as ${sample.kind}`);
}
for (const sheet of electricalPlans) {
  assert(parseSheetId(sheet.sheetId) === sheet.sheetId, `sheet ID ${sheet.sheetId} parses`);
  assert(pageMatchesTrade(sheet, "electrical"), `${sheet.sheetId} belongs to electrical`);
  assert(shouldScan(sheet, "electrical"), `${sheet.sheetId} is eligible for electrical AI scan`);
  assert(!shouldScan(sheet, "mechanical"), `${sheet.sheetId} is excluded from mechanical AI scan`);
  const expectedPlan = sheet.sheetId.startsWith("E1.") ? "lighting" : "power";
  assert(inferElectricalPlanTypeFromSheetId(sheet.sheetId) === expectedPlan, `${sheet.sheetId} maps to ${expectedPlan} plan family`);
  assert(pagePlanType({ sheetId: sheet.sheetId }) === expectedPlan, `pagePlanType resolves ${sheet.sheetId} without OCR title`);
}

const electricalNonPlans = fixture.sheets.filter((sheet) => sheet.discipline === "electrical" && sheet.kind !== "drawing");
for (const sheet of electricalNonPlans) {
  assert(pageMatchesTrade(sheet, "electrical"), `${sheet.sheetId} remains associated with electrical discipline`);
  assert(!shouldScan(sheet, "electrical"), `${sheet.sheetId} ${sheet.kind} is not scanned as a device floor plan`);
}

for (const sheet of fixture.sheets.filter((item) => item.discipline !== "electrical")) {
  assert(!pageMatchesTrade(sheet, "electrical"), `${sheet.sheetId} ${sheet.discipline} sheet is excluded from electrical`);
  assert(!shouldScan(sheet, "electrical"), `${sheet.sheetId} is not scanned as electrical`);
}

assert(classifyPageText("FIRST FLOOR LIGHTING PLAN") === "drawing", "lighting plan title is classified as drawing");
assert(classifyPageText("FIRST FLOOR POWER PLAN") === "drawing", "power plan title is classified as drawing");
assert(classifyPageText("ELECTRICAL RISER") === "oneline", "electrical riser is not classified as floor plan");
assert(classifyPageText("ELECTRICAL SCHEDULES") === "equipment-schedule", "electrical schedules remain separate from floor plans");

if (!process.exitCode) console.log("121 Madison full-set discipline and sheet-index regression checks passed");
