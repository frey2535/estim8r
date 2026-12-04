import assert from "node:assert/strict";
import { pagesNeedingRaster } from "./rasterSymbols.js";

const pages = Array.from({length:18},(_,index)=>({
  page:index+1,
  paths:[],
  tokens:[],
}));
assert.equal(pagesNeedingRaster(pages).length,18,"all sparse pages are scheduled for raster recognition by default");
assert.equal(pagesNeedingRaster(pages,{maxPages:6}).length,6,"explicit preview cap is honored");
assert.equal(pagesNeedingRaster([...pages,{page:19,paths:Array(100).fill({}),tokens:Array(20).fill({})}]).length,18,"dense vector pages do not waste raster budget");
const scanned = pages.map((page,index)=>index===17?{...page,forceRaster:true,paths:Array(100).fill({}),tokens:Array(20).fill({})}:page);
assert.equal(pagesNeedingRaster(scanned).length,18,"explicitly scanned pages remain raster eligible even with vector paths");
console.log("raster page coverage checks passed");
