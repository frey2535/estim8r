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
import { shouldRunFullPageOcr, shouldSkipPageGeometry, TITLE_BLOCK_CROP } from "./aiPageOcr.js";
import { extractRasterSymbolCandidates, hydrateRasterPaths, rasterExtractScale } from "./rasterSymbols";
import { ocrResultWords, ocrWordsToPdfItems } from "./ocrText.js";

export { persistableAiPages, shouldExtractRaster };

function yieldToUi() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function recognizePageRegion(page, viewport, ocrWorker, { crop = null, scale = 2 } = {}) {
  const renderScale = Number(scale) > 0 ? Number(scale) : 2;
  const renderViewport = page.getViewport({ scale: renderScale });
  const canvas = document.createElement("canvas");
  const useCrop = crop && crop.xMin != null && crop.yMin != null;
  const cropX = useCrop ? viewport.width * crop.xMin : 0;
  const cropY = useCrop ? viewport.height * crop.yMin : 0;
  canvas.width = Math.max(1, Math.floor((useCrop ? viewport.width - cropX : viewport.width) * renderScale));
  canvas.height = Math.max(1, Math.floor((useCrop ? viewport.height - cropY : viewport.height) * renderScale));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return { items: [], ocrUsed: false, ocrConfidence: null };
  try {
    if (useCrop) {
      context.translate(-cropX * renderScale, -cropY * renderScale);
    }
    await page.render({ canvasContext: context, viewport: renderViewport }).promise;
    const result = await ocrWorker.recognize(canvas, {}, { blocks: true });
    const words = ocrResultWords(result);
    const items = ocrWordsToPdfItems(words, renderScale).map((item) => (
      useCrop ? { ...item, x: item.x + cropX, y: item.y + cropY } : item
    ));
    const confidences = words.map((word) => Number(word?.confidence)).filter(Number.isFinite);
    const ocrConfidence = confidences.length
      ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length
      : null;
    return { items, ocrUsed: items.length > 0, ocrConfidence };
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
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
    const sparseText = items.length < 3 || items.map((item) => item.str).join(" ").trim().length < 12;
    if (sparseText) {
      try {
        if (!ocrWorker) {
          const { createWorker } = await import("tesseract.js");
          ocrWorker = await createWorker("eng");
        }
        const title = await recognizePageRegion(page, viewport, ocrWorker, { crop: TITLE_BLOCK_CROP, scale: 2 });
        items = title.items;
        ocrUsed = title.ocrUsed;
        ocrConfidence = title.ocrConfidence;
        const titleTokens = items.map((item) => ({
          text: item.str.trim(),
          x: viewport.width ? (item.x / viewport.width) * 100 : 0,
          y: viewport.height ? (item.y / viewport.height) * 100 : 0,
        })).filter((item) => item.text);
        const titleText = titleTokens.map((item) => item.text).join("\n");
        const probe = {
          kind: classifyPageItems(items, viewport),
          sheetId: findSheetId(titleTokens) || parseSheetId(titleText),
          discipline: classifySheetDiscipline(titleText, titleTokens),
          tokens: titleTokens,
        };
        if (shouldRunFullPageOcr(probe, options)) {
          const fullScale = rasterExtractScale(viewport.width, viewport.height, { scale: 3 });
          const full = await recognizePageRegion(page, viewport, ocrWorker, { scale: fullScale });
          if (full.items.length) {
            items = full.items;
            ocrUsed = full.ocrUsed;
            ocrConfidence = full.ocrConfidence;
          }
        }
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
    const discipline = classifySheetDiscipline(text, tokens);
    const planType = inferPlanType(items, viewport)
      || inferElectricalPlanTypeFromSheetId(sheetId)
      || pagePlanType({ sheetId, tokens, discipline, kind });
    let paths = [];
    let sheetGeometry = [];
    let geometryError = "";
    const pageMeta = { kind, sheetId, discipline };
    if (!shouldSkipPageGeometry(pageMeta, options)) {
      try { ({ paths, sheetGeometry } = await extractPageGeometry(page, options.worker)); }
      catch (error) { options.signal?.throwIfAborted(); geometryError = String(error?.message || "Vector extraction failed"); }
    }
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
