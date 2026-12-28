import { getDocument } from "pdfjs-dist";

const cache = new WeakMap();

/**
 * @param {any} fileBytes
 */
export function getPdfDocument(fileBytes) {
  if (!fileBytes) return Promise.reject(new Error("No PDF data"));
  const hit = cache.get(fileBytes);
  if (hit) return hit;
  const promise = getDocument({
    data: new Uint8Array(fileBytes.slice(0)),
    // Raster/scanned plan sheets need embedded images fetched during page render.
    disableAutoFetch: false,
    disableStream: true,
    wasmUrl: `${import.meta.env.BASE_URL}pdfjs/wasm/`, 
    standardFontDataUrl: `${import.meta.env.BASE_URL}pdfjs/standard_fonts/`,
  }).promise;
  cache.set(fileBytes, promise);
  return promise;
}
