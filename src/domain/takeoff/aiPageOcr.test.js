import assert from "node:assert/strict";
import { shouldRunFullPageOcr, shouldSkipPageGeometry } from "./aiPageOcr.js";

assert.equal(shouldRunFullPageOcr({ kind: "legend", sheetId: "E001", discipline: "electrical" }), true);
assert.equal(shouldRunFullPageOcr({ kind: "drawing", sheetId: "E2.1", discipline: "electrical" }, { trade: "electrical" }), true);
assert.equal(shouldRunFullPageOcr({ kind: "drawing", sheetId: "A101", discipline: "architectural" }, { trade: "electrical" }), false);
assert.equal(shouldRunFullPageOcr({ kind: "drawing", sheetId: "M1.2", discipline: "mechanical" }, { trade: "electrical" }), false);
assert.equal(
  shouldRunFullPageOcr({ kind: "other", sheetId: "E2.2", discipline: "unknown", tokens: [{ text: "E2.2", x: 90, y: 94 }] }, { trade: "electrical" }),
  true,
);
assert.equal(shouldSkipPageGeometry({ sheetId: "A101", discipline: "architectural", kind: "drawing" }, { trade: "electrical" }), true);
assert.equal(shouldSkipPageGeometry({ sheetId: "E2.1", discipline: "electrical", kind: "drawing" }, { trade: "electrical" }), false);

console.log("ai page OCR budget tests passed");