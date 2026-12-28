const RETRY_DELAYS_MS = [0, 75, 150, 300, 600];

/**
 * @param {CanvasRenderingContext2D} context
 * @param {number} width
 * @param {number} height
 */
export function primeCanvasWhite(context, width, height) {
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.restore();
}

/**
 * Detect a failed raster PDF draw (canvas cleared to opaque black).
 * @param {CanvasRenderingContext2D} context
 * @param {number} width
 * @param {number} height
 */
export function isCanvasLikelyBlank(context, width, height) {
  if (!width || !height) return true;
  const samples = [
    [0.5, 0.5],
    [0.12, 0.12],
    [0.88, 0.12],
    [0.5, 0.08],
    [0.08, 0.88],
  ];
  return samples.every(([fx, fy]) => {
    const x = Math.min(width - 1, Math.max(0, Math.floor(width * fx)));
    const y = Math.min(height - 1, Math.max(0, Math.floor(height * fy)));
    const [r, g, b] = context.getImageData(x, y, 1, 1).data;
    return r < 12 && g < 12 && b < 12;
  });
}

function shouldRetryRenderError(error) {
  const message = String(error?.message || "");
  return /not ready|dependent image|image/i.test(message);
}

/**
 * Render one PDF.js page to a canvas, retrying while embedded images decode.
 * @param {import('pdfjs-dist').PDFPageProxy} page
 * @param {HTMLCanvasElement} canvas
 * @param {import('pdfjs-dist').PageViewport} viewport
 * @param {{ maxAttempts?: number, onRenderTask?: (task: { cancel?: () => void }) => void }} [options]
 */
export async function renderPdfPageToCanvas(page, canvas, viewport, options = {}) {
  const maxAttempts = Math.max(1, Number(options.maxAttempts) || RETRY_DELAYS_MS.length);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Unable to allocate a drawing canvas.");
  const width = Math.max(1, Math.floor(viewport.width));
  const height = Math.max(1, Math.floor(viewport.height));
  canvas.width = width;
  canvas.height = height;

  let lastError;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const delay = RETRY_DELAYS_MS[attempt] ?? 600;
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    primeCanvasWhite(context, width, height);
    context.setTransform(1, 0, 0, 1, 0, 0);
    try {
      const task = page.render({ canvasContext: context, viewport });
      options.onRenderTask?.(task);
      await task.promise;
      if (!isCanvasLikelyBlank(context, width, height)) return;
      lastError = new Error("PDF sheet rendered blank before embedded images were ready.");
    } catch (error) {
      if (error?.name === "RenderingCancelledException") throw error;
      lastError = error;
      if (attempt >= maxAttempts - 1 || !shouldRetryRenderError(error)) break;
    }
  }
  throw lastError || new Error("PDF sheet could not be rendered.");
}