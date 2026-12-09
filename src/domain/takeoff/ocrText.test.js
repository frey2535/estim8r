import assert from "node:assert/strict";
import { recognizeImage } from "./ocrText.js";

const result = await recognizeImage("page-image", async () => ({
  recognize: async () => ({ data: { text: " PANEL A \n GFCI ", words: [{ text: "PANEL" }, { text: "GFCI" }] } }),
  terminate: async () => {},
}));
assert.equal(result.ok, true);
assert.equal(result.text, "PANEL A GFCI");
assert.equal(result.words.length, 2);
assert.equal((await recognizeImage(null, async () => ({}))).ok, false);
const { ocrWordsToPdfItems } = await import("./ocrText.js");
const mapped = ocrWordsToPdfItems([
  { text: "E1.1", confidence: 96, bbox: { x0: 200, y0: 100, x1: 260, y1: 140 } },
  { text: "", bbox: { x0: 0, y0: 0, x1: 0, y1: 0 } },
], 2);
assert.equal(mapped.length, 1);
assert.deepEqual(
  { x: mapped[0].x, y: mapped[0].y, w: mapped[0].w, h: mapped[0].h },
  { x: 100, y: 50, w: 30, h: 20 },
);
console.log("ocr text checks passed");
