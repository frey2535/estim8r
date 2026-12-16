import { geometrySimilarity } from "./legendGeometry.js";
import { isScannedOrSparsePage, legendGraphicMatch, rasterCandidateSurvivesNoise } from "./takeoffQuality.js";

function boundsToCandidate(minX, minY, maxX, maxY, width, height) {
  const wPx = maxX - minX + 1;
  const hPx = maxY - minY + 1;
  const w = (wPx / width) * 100;
  const h = (hPx / height) * 100;
  const cx = ((minX + maxX + 1) / 2 / width) * 100;
  const cy = ((minY + maxY + 1) / 2 / height) * 100;
  return { cx, cy, w, h, kind: "rect", source: "raster", outline: { kind: "rect", source: "raster", w, h, points: [] } };
}

/**
 * @param {any} width
 * @param {any} height
 * @param {any} options
 */
export function rasterExtractScale(width, height, options = {}) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);
  const coarse = options.coarsePointer === true || (typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches));
  const budget = coarse ? 2_200_000 : 4_500_000;
  // Letter-sized print-to-PDF files can contain a full construction sheet.
  // A fixed 1.35x leaves tiny glyphs illegible. Bound *pixels*, not PDF points.
  const requested = Math.min(4, Number(options.scale) > 0 ? Number(options.scale) : 3);
  return Math.min(requested, Math.sqrt(budget / (w * h)));
}

export async function extractRasterSymbolCandidates(page, options = {}) {
  if (typeof document === "undefined") return [];
  const base = page.getViewport({ scale: 1 });
  const scale = rasterExtractScale(base.width, base.height, options);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) { canvas.width = 1; canvas.height = 1; throw new Error("Could not allocate raster recognition canvas"); }
  try {
    await page.render({ canvasContext: ctx, viewport }).promise;
  } catch (error) {
    canvas.width = 1;
    canvas.height = 1;
    throw error;
  }
  try {
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (options.worker) {
      return await options.worker.run("raster", { data, width, height }, { transfer: [data.buffer] });
    }
    return rasterCandidatesFromPixels({ data, width, height });
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

/** Pure connected-component extraction, executed off the UI thread. */
export function rasterCandidatesFromPixels({ data, width, height }) {
  const step = 2;
  const gw = Math.ceil(width / step);
  const gh = Math.ceil(height / step);
  const dark = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      let hits = 0;
      for (let oy = 0; oy < step && gy * step + oy < height; oy += 1) {
        for (let ox = 0; ox < step && gx * step + ox < width; ox += 1) {
          const i = ((gy * step + oy) * width + gx * step + ox) * 4;
          const lum = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
          if (data[i + 3] > 40 && lum < 150) hits += 1;
        }
      }
      if (hits) dark[gy * gw + gx] = 1;
    }
  }
  const seen = new Uint8Array(dark.length);
  const out = [];
  const neighbors = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[1,-1],[-1,1]];
  for (let start = 0; start < dark.length; start += 1) {
    if (!dark[start] || seen[start]) continue;
    const queue = [start]; seen[start] = 1;
    let minX=gw,maxX=0,minY=gh,maxY=0,count=0;
    for (let q=0;q<queue.length;q+=1) {
      const at=queue[q], x=at%gw, y=Math.floor(at/gw); count+=1;
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      for(const [dx,dy] of neighbors){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=gw||ny>=gh)continue;const ni=ny*gw+nx;if(dark[ni]&&!seen[ni]){seen[ni]=1;queue.push(ni);}}
    }
    const bw=(maxX-minX+1)*step,bh=(maxY-minY+1)*step;
    const long=Math.max(bw/width*100,bh/height*100), short=Math.min(bw/width*100,bh/height*100);
    if(count<3 || long<0.16 || long>3.4 || short<0.06 || long/Math.max(short,0.01)>8) continue;
    out.push(boundsToCandidate(minX*step,minY*step,Math.min(width-1,(maxX+1)*step),Math.min(height-1,(maxY+1)*step),width,height));
  }
  return out;
}

/**
 * @param {any} page
 */
export function pdfPageFromTakeoffPage(page) {
  if (page?.pdfPage && typeof page.pdfPage.getViewport === "function") return page.pdfPage;
  if (typeof page?.getViewport === "function") return page;
  return null;
}

/**
 * @param {any} page
 */
export function rasterCandidatesFromPage(page) {
  if (Array.isArray(page?.rasterCandidates) && page.rasterCandidates.length) return page.rasterCandidates;
  if (Array.isArray(page?.rasterPaths) && page.rasterPaths.length) return page.rasterPaths;
  return (page?.paths || []).filter((path) => path?.source === "raster" || path?.outline?.source === "raster");
}

export async function hydrateRasterPaths(page, options = {}) {
  if (!page) return [];
  if (Array.isArray(page.rasterCandidates) && page.rasterCandidates.length) return page.rasterCandidates;
  if (Array.isArray(page.rasterPaths) && page.rasterPaths.length) return page.rasterPaths;
  const pdfPage = pdfPageFromTakeoffPage(page);
  if (!pdfPage || typeof document === "undefined") return [];
  const extracted = await extractRasterSymbolCandidates(pdfPage, options);
  page.rasterPaths = extracted;
  return extracted;
}

const SPARSE_VECTOR_LIMIT = 80;

/**
 * @param {any} pages
 * @param {any} options
 */
export function pagesNeedingRaster(pages, options = {}) {
  const coarse = options.coarsePointer === true
    || (typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches));
  // Raster candidates are required for every eligible sparse/scanned plan page.
  // Keep an explicit maxPages option for constrained previews/tests, but never
  // silently stop after the first 6/10 pages in a production takeoff.
  const maxPages = Number(options.maxPages) > 0 ? Number(options.maxPages) : Infinity;
  const sparseLimit = Number(options.sparseVectorLimit) > 0
    ? Number(options.sparseVectorLimit)
    : SPARSE_VECTOR_LIMIT;
  return (pages || [])
    .filter((page) => {
      if (!page) return false;
      if ((page.rasterPaths || []).length || (page.rasterCandidates || []).length) return false;
      return (page.paths || []).length < sparseLimit || isScannedOrSparsePage(page);
    })
    .slice()
    .sort((a, b) => (a.paths?.length || 0) - (b.paths?.length || 0))
    .slice(0, maxPages);
}

export async function hydratePagesRaster(pages, options = {}) {
  const yieldToUi = typeof options.yieldToUi === "function"
    ? options.yieldToUi
    : () => new Promise((resolve) => setTimeout(resolve, 0));
  for (const page of pages || []) {
    options.signal?.throwIfAborted();
    options.onProgress?.(page);
    try { await hydrateRasterPaths(page, options); } catch (error) {
      options.signal?.throwIfAborted();
      page.rasterError = String(error?.message || "Raster recognition failed");
    }
    await yieldToUi();
  }
  return pages;
}

/**
 * @param {any} candidates
 * @param {any} dictionary
 * @param {any} options
 */
export function matchRasterToLegend(candidates, dictionary, options = {}) {
  const threshold = Number(options.threshold) || 0.72;
  const entries = (dictionary?.entries || []).filter((entry) => entry?.prototype);
  if (!entries.length) return [];
  const hits = [];
  for (const candidate of candidates || []) {
    if (!rasterCandidateSurvivesNoise(candidate)) continue;
    let best = null;
    let bestScore = 0;
    let runner = 0;
    for (const entry of entries) {
      const protos = entry.prototypes?.length ? entry.prototypes : [entry.prototype];
      const score = Math.max(...protos.map((proto) => legendGraphicMatch(candidate, proto) || geometrySimilarity(candidate, proto) || 0));
      if (score > bestScore) {
        runner = bestScore;
        bestScore = score;
        best = entry;
      } else if (score > runner) {
        runner = score;
      }
    }
    if (!best || bestScore < threshold) continue;
    hits.push({
      geometry: {
        ...candidate,
        source: "raster",
        outline: {
          kind: candidate.kind || candidate.outline?.kind || "rect",
          source: "raster",
          w: candidate.w,
          h: candidate.h,
          r: candidate.r,
          points: candidate.points || candidate.outline?.points || [],
        },
      },
      entry: best,
      score: bestScore,
      margin: bestScore - runner,
      ambiguous: bestScore - runner < 0.045,
    });
  }
  return hits.sort((a, b) => b.score - a.score);
}
