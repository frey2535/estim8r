import assert from "node:assert/strict";
import { isCanvasLikelyBlank, primeCanvasWhite } from "./pdfPageRender.js";

function mockCanvas(width, height, fillRgb) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const offset = i * 4;
    data[offset] = fillRgb[0];
    data[offset + 1] = fillRgb[1];
    data[offset + 2] = fillRgb[2];
    data[offset + 3] = 255;
  }
  return {
    width,
    height,
    getImageData(x, y, w, h) {
      const pixels = new Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row += 1) {
        for (let col = 0; col < w; col += 1) {
          const src = ((y + row) * width + (x + col)) * 4;
          const dst = (row * w + col) * 4;
          pixels[dst] = data[src];
          pixels[dst + 1] = data[src + 1];
          pixels[dst + 2] = data[src + 2];
          pixels[dst + 3] = data[src + 3];
        }
      }
      return { data: pixels, width: w, height: h };
    },
    fillStyle: "",
    fillRect() {},
    save() {},
    restore() {},
    setTransform() {},
  };
}

const black = mockCanvas(200, 300, [0, 0, 0]);
assert.equal(isCanvasLikelyBlank(black, 200, 300), true, "opaque black treated as blank");

const white = mockCanvas(200, 300, [255, 255, 255]);
assert.equal(isCanvasLikelyBlank(white, 200, 300), false, "white sheet is not blank-black");

const ctx = {
  fillStyle: "",
  saved: 0,
  restored: 0,
  filled: null,
  save() { this.saved += 1; },
  restore() { this.restored += 1; },
  setTransform() {},
  fillRect(x, y, w, h) { this.filled = { x, y, w, h }; },
};
primeCanvasWhite(ctx, 120, 80);
assert.equal(ctx.fillStyle, "#ffffff");
assert.deepEqual(ctx.filled, { x: 0, y: 0, w: 120, h: 80 });

console.log("pdf page render helper checks passed");