import { GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { getPdfDocument } from "@/lib/pdf-document";
import { recognize } from "tesseract.js";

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
      let text=content.items.map(item=>"str" in item ? item.str+(item.hasEOL?"\n":" ") : "").join("");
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
