import { GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { getPdfDocument } from "@/lib/pdf-document";
import { recognize } from "tesseract.js";

function pdfPageToRows(items) {
  const positioned = items.filter((item) => typeof item.str === "string" && item.str.trim()).map((item) => ({
    text: item.str.trim(),
    x: Number(item.transform?.[4]) || 0,
    y: Number(item.transform?.[5]) || 0,
    width: Number(item.width) || 0,
  })).sort((a,b)=>b.y-a.y || a.x-b.x);
  const rows=[];
  for(const item of positioned) {
    let row=rows.find(candidate=>Math.abs(candidate.y-item.y)<=3);
    if(!row){row={y:item.y,items:[]};rows.push(row);}
    row.items.push(item);
  }
  return rows.sort((a,b)=>b.y-a.y).map(row=>{
    const cells=row.items.sort((a,b)=>a.x-b.x);
    let output="",lastRight=null;
    for(const cell of cells){
      const gap=lastRight===null?0:cell.x-lastRight;
      output+=(lastRight===null?"":gap>24?"\t":" ")+cell.text;
      lastRight=cell.x+cell.width;
    }
    return output;
  }).join("\n");
}

export async function extractQuoteDocument(file) {
  if (file.size > 15*1024*1024) throw new Error("Quote must be 15 MB or smaller.");
  if (/\.csv$/i.test(file.name)) return file.text();
  if (/\.pdf$/i.test(file.name)) {
    GlobalWorkerOptions.workerSrc ||= workerUrl;
    const pdf=await getPdfDocument(await file.arrayBuffer());
    const pages=[];
    for(let i=1;i<=pdf.numPages;i++){
      const page=await pdf.getPage(i);
      const content=await page.getTextContent();
      let text=pdfPageToRows(content.items || []);
      if(!text.trim()){
        const viewport=page.getViewport({scale:2});
        const canvas=document.createElement("canvas");
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
        await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
        text=(await recognize(canvas,"eng")).data.text;
      }
      pages.push(text);
    }
    return pages.join("\n");
  }
  if(file.type.startsWith("image/")) return (await recognize(file,"eng")).data.text;
  throw new Error("Use a PDF, image or CSV. Export spreadsheets as CSV.");
}
