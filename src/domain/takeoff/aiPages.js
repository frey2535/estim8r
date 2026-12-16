import {
  classifyPageItems,
  inferPlanType,
  inferElectricalPlanTypeFromSheetId,
  pagePlanType,
  extractPdfPageItems,
} from "./drawing-docs";
import { extractPageGeometry } from "./pdfPaths";
import { classifySheetDiscipline, findSheetId, parseSheetId } from "./sheetDiscipline";
import { getPdfDocument } from "@/lib/pdf-document";
import { persistableAiPages, shouldExtractRaster } from "./aiPageBudget.js";
import { extractRasterSymbolCandidates, hydrateRasterPaths, rasterExtractScale } from "./rasterSymbols";
import { ocrResultWords, ocrWordsToPdfItems } from "./ocrText.js";

export { persistableAiPages, shouldExtractRaster };

function yieldToUi() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export async function readAiPages(fileBytes, options = {}) {
  const includeRaster = options.includeRaster === true;
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : null;
  const pdf = await getPdfDocument(fileBytes);
  const pages = [];
  let ocrWorker = null;
  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    options.signal?.throwIfAborted();
    onProgress?.(pageNumber, pdf.numPages);
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    let items = await extractPdfPageItems(pdf, pageNumber);
    let ocrUsed = false;
    let ocrConfidence = null;
    let ocrError = "";
    // The AI takeoff pipeline must use the same scanned-page OCR evidence as
    // document indexing. Without this, image-only plans are rasterized for
    // geometry but their sheet IDs, legend tags and circuit labels stay empty.
    if (items.length < 3 || items.map((item) => item.str).join(" ").trim().length < 12) {
      try {
        if (!ocrWorker) {
          const { createWorker } = await import("tesseract.js");
          ocrWorker = await createWorker("eng");
        }
        const renderScale = rasterExtractScale(viewport.width, viewport.height, { scale: 4 });
        const renderViewport = page.getViewport({ scale: renderScale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        const context = canvas.getContext("2d", { alpha: false });
        try {
        if (context) {
          await page.render({ canvasContext: context, viewport: renderViewport }).promise;
          const result = await ocrWorker.recognize(canvas, {}, { blocks: true });
          const words = ocrResultWords(result);
          items = ocrWordsToPdfItems(words, renderScale);
          const confidences = words.map((word) => Number(word?.confidence)).filter(Number.isFinite);
          ocrConfidence = confidences.length
            ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length
            : null;
          ocrUsed = items.length > 0;
        }
        } finally { canvas.width = 1; canvas.height = 1; }
      } catch (error) {
        // A page OCR failure must not abort takeoff of the rest of the set.
        ocrError = String(error?.message || "OCR failed");
        options.onPageOcrError?.({ page: pageNumber, error });
      }
    }
    options.signal?.throwIfAborted();
    options.onPageText?.({ pageNumber, items, viewport: { width: viewport.width, height: viewport.height }, ocrUsed, ocrError });
    const tokens = items.map((item) => ({
      text: item.str.trim(),
      x: viewport.width ? (item.x / viewport.width) * 100 : 0,
      y: viewport.height ? (item.y / viewport.height) * 100 : 0,
    })).filter((item) => item.text);
    const text = tokens.map((item) => item.text).join("\n");
    const kind = classifyPageItems(items, viewport);
    const sheetId = findSheetId(tokens) || parseSheetId(text);
    const planType = inferPlanType(items, viewport)
      || inferElectricalPlanTypeFromSheetId(sheetId)
      || pagePlanType({ sheetId, tokens });
    const discipline = classifySheetDiscipline(text, tokens);
    let paths = [];
    let sheetGeometry = [];
    let geometryError = "";
    try { ({ paths, sheetGeometry } = await extractPageGeometry(page, options.worker)); }
    catch (error) { options.signal?.throwIfAborted(); geometryError = String(error?.message || "Vector extraction failed"); }
    const recorded = {
      page: pageNumber,
      kind,
      tokens,
      sheetId,
      discipline,
      planType,
      paths,
      sheetGeometry,
      pdfPage: page,
      geometryError,
      scanned: ocrUsed && paths.length < 8,
      rasterPaths: [],
      ocrUsed,
      ocrConfidence,
      ocrTokenCount: ocrUsed ? tokens.length : 0,
      ocrError,
    };
    // Raster blobs stay on rasterPaths. Merging them into paths made the
    // geometry-first scan O(paths × legend × prototypes) hang on real CAD PDFs.
    if (includeRaster && shouldExtractRaster(recorded)) {
      try {
        const rasterPaths = await extractRasterSymbolCandidates(page, options);
        recorded.rasterPaths = rasterPaths;
        await hydrateRasterPaths(recorded, options);
        recorded.rasterPaths = recorded.rasterPaths || rasterPaths;
      } catch {
        recorded.rasterPaths = [];
      }
    }
    pages.push(recorded);
    await yieldToUi();
    }
  } finally {
    await ocrWorker?.terminate?.();
  }
  return pages;
}
