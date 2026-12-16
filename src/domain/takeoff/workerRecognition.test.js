import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { buildAiMarks, shouldScanWithDictionary } from "./aiTakeoff.js";
import { paletteForTrade } from "./trades.js";
import { rasterExtractScale, rasterCandidatesFromPixels } from "./rasterSymbols.js";
import { ocrResultWords } from "./ocrText.js";
import { geometryFromPayload } from "./pdfPaths.js";
import { paintDeviceOutline } from "./deviceStyles.js";
import { isAutoBidEligibleMark } from "./detectionRecord.js";
import { mergeAiScan } from "./mergeAiScan.js";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/soccer-pavilion-electrical.json", import.meta.url)));
const palette = paletteForTrade("electrical");
const scan = {
  pages: fixture.pages,
  trade: "electrical",
  symbols: palette.symbols,
  drawingSymbols: fixture.drawingSymbols,
  completeScan: true,
};
const progress = [];
const local = buildAiMarks({ ...scan, onProgress: (p) => progress.push(p) });
assert.deepEqual(progress.map((p) => p.page), [48, 50, 51], "every plan sheet receives its own matching pass");
assert(local.deviceCount >= 11, "production quantity gate must not discard the measured fixture outlines");
const bidDevices = local.marks.filter((mark) => mark.type === "count" && isAutoBidEligibleMark(mark));
assert.equal(local.deviceCount, bidDevices.length, "summary must represent actual bid-eligible devices, not recognized text labels");
assert(bidDevices.every((mark) => paintDeviceOutline(mark)), "every counted device has an actual paintable perimeter");
assert(local.sheetDiagnostics.some((page) => page.typedWithoutOutline > 0), "unpaintable text detections are reported, not claimed as completed marks");
assert.equal(new Set(local.marks.map((mark) => mark.id)).size, local.marks.length, "every review candidate and mark has an individual selectable ID");

// A grouped CAD paint operation contains two disconnected symbol bodies.
// The aggregate AABB is far too large to be a device, but both bodies survive.
const rect = (x, y) => [0,x,y,1,x+10,y,1,x+10,y+10,1,x,y+10,4];
const geometry = geometryFromPayload({
  operators: { fnArray: [91], argsArray: [[20, [new Float32Array([...rect(20,20), ...rect(400,300)])], [20,20,410,310]]] },
  transform: [1,0,0,1,0,0], width: 1000, height: 1000,
});
assert.equal(geometry.paths.length, 2);
assert(geometry.paths.every((path) => Math.abs(path.w - 1) < 0.001));

const word = { text: "GFI", bbox: { x0: 1, y0: 2, x1: 4, y1: 5 } };
assert.deepEqual(ocrResultWords({ data: { blocks: [{ paragraphs: [{ lines: [{ words: [word] }] }] }] } }), [word]);
const letterScale = rasterExtractScale(792, 612, { scale: 4 });
assert(letterScale > 2.5, "small print-to-PDF sheets must use the available pixel budget");
assert(792 * 612 * letterScale ** 2 <= 4500001);
const data = new Uint8ClampedArray(1000 * 1000 * 4).fill(255);
for (let y=250;y<260;y++) for (let x=300;x<312;x++) {
  const i=(y*1000+x)*4; data[i]=data[i+1]=data[i+2]=0;
}
assert.equal(rasterCandidatesFromPixels({ data, width: 1000, height: 1000 }).length, 1);

// Re-scanning must not wipe existing marks on a failed/empty sheet or undo
// a manual decision made while the worker was running.
const device = (id, sheet, props = {}) => ({ id, sheet, trade: "electrical", source: "ai", type: "count", x: 10, y: 10, ...props });
const old = [device("failed",1), device("old",2), device("manual",2,{source:"manual",x:20}), device("corrected",2,{correction:"type",x:30}), device("excluded",3), device("rejected",2,{reviewStatus:"rejected",x:40})];
const next = mergeAiScan(old, [device("replacement",2), device("duplicate-manual",2,{x:20}), device("duplicate-corrected",2,{x:30}), device("duplicate-rejected",2,{x:40}), device("excluded-new",3)], [{page:1,scanned:true,acceptedDevices:0},{page:2,scanned:true,acceptedDevices:1},{page:3,scanned:false,acceptedDevices:0}], "electrical");
assert.deepEqual(next.map((mark) => mark.id), ["failed","manual","corrected","excluded","rejected","replacement"]);
assert.equal(shouldScanWithDictionary({page:7,kind:"drawing",discipline:"electrical",planType:"lighting",tokens:[],paths:[]},"electrical",{entries:[]}),true);
assert.equal(shouldScanWithDictionary({page:8,kind:"lighting-schedule",sheetId:"E3.2",tokens:[{text:"GFI",x:30,y:30}],paths:Array(20).fill({})},"electrical",{entries:[{code:"GFI"}]}),false);

// Run the actual browser-worker entry point in a Node thread so the regression
// covers message serialization, sheet progress, and results rather than only
// calling the synchronous detector in tests.
const workerUrl = new URL("./takeoffWorker.js", import.meta.url).href;
const worker = new Worker(`
  const { parentPort } = require("node:worker_threads");
  globalThis.self = { postMessage: (data) => parentPort.postMessage(data) };
  import(${JSON.stringify(workerUrl)}).then(() => parentPort.on("message", (data) => self.onmessage({data})));
`, { eval: true });
try {
  const remote = await new Promise((resolve, reject) => {
    const pages = [];
    worker.on("error", reject);
    worker.on("message", (message) => {
      if (message.error) reject(new Error(message.error));
      else if (message.progress) pages.push(message.progress.page);
      else resolve({ result: message.result, pages });
    });
    worker.postMessage({ id: 1, kind: "scan", payload: scan });
  });
  assert.deepEqual(remote.pages, progress.map((p) => p.page));
  assert.equal(remote.result.deviceCount, local.deviceCount);
  assert.equal(remote.result.reviewCount, local.reviewCount);
} finally { await worker.terminate(); }
console.log(`Background worker / production takeoff regression passed: ${local.deviceCount} countable devices, ${local.reviewCount} unresolved candidates`);
