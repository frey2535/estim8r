import { buildAiMarks } from "./aiTakeoff.js";
import { buildDrawingObjectLayer } from "./drawingObjectLayer.js";
import { geometryFromPayload } from "./pdfPaths.js";
import { rasterCandidatesFromPixels } from "./rasterSymbols.js";

// PDF page proxies and functions cannot cross the worker boundary. Only plain
// geometry/tokens, raster pixels and estimator options are posted.
self.onmessage = ({ data }) => {
  const { id, kind, payload } = data;
  try {
    let result;
    if (kind === "scan") result = buildAiMarks({
      ...payload,
      onProgress: (progress) => self.postMessage({ id, progress }),
    });
    else if (kind === "geometry") result = geometryFromPayload(payload);
    else if (kind === "raster") result = rasterCandidatesFromPixels(payload);
    else if (kind === "objects") result = buildDrawingObjectLayer(payload);
    else throw new Error(`Unknown takeoff worker job: ${kind}`);
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) });
  }
};
