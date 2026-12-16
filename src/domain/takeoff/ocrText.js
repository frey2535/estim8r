export async function recognizeImage(image, createWorker) {
  if (!image || typeof createWorker !== "function") {
    return { ok: false, error: "OCR needs a page image and the Tesseract worker." };
  }
  const worker = await createWorker("eng");
  try {
    const result = await worker.recognize(image, {}, { blocks: true });
    const text = String(result?.data?.text || "").replace(/\s+/g, " ").trim();
    return { ok: true, text, words: ocrResultWords(result) };
  } finally {
    await worker.terminate?.();
  }
}

/**
 * Convert Tesseract word boxes from a rendered PDF page back to PDF viewport
 * coordinates. PDF.js and the takeoff pipeline use top-left-origin page units.
 */
export function ocrWordsToPdfItems(words = [], renderScale = 1) {
  const scale = Number(renderScale) > 0 ? Number(renderScale) : 1;
  return (words || []).map((word) => {
    const box = word?.bbox || {};
    const x0 = Number(box.x0);
    const y0 = Number(box.y0);
    const x1 = Number(box.x1);
    const y1 = Number(box.y1);
    const str = String(word?.text || "").trim();
    if (!str || ![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) return null;
    return {
      str,
      x: x0 / scale,
      y: y0 / scale,
      w: (x1 - x0) / scale,
      h: (y1 - y0) / scale,
      confidence: Number.isFinite(Number(word?.confidence)) ? Number(word.confidence) : null,
      source: "ocr",
    };
  }).filter(Boolean);
}


// Tesseract 6/7 no longer returns a flat words array by default.
export function ocrResultWords(result) {
  const data = result?.data;
  if (data?.words?.length) return data.words;
  return (data?.blocks || []).flatMap((block) =>
    (block.paragraphs || []).flatMap((paragraph) =>
      (paragraph.lines || []).flatMap((line) => line.words || [])));
}
