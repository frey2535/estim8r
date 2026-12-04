import { parseSupplierPriceCsv } from "./supplierPriceIntelligence.js";
export function parseSupplierQuoteText(text,{supplier="",effectiveDate="",reference=""}={}) {
 const raw=String(text||"");
 if(/^\s*(?:[^\n]*,){2,}[^\n]*/m.test(raw) && /part number|catalog|sku|unit price|description/i.test(raw.slice(0,2000))) {
   try { return parseSupplierPriceCsv(raw,{supplier,effectiveDate,reference}); } catch { /* continue to text extraction */ }
 }
 const rows=[];
 for(const line of raw.split(/\r?\n/)) {
   const value=line.replace(/\s+/g," ").trim();
   if(!value) continue;
   // Conservative tabular extraction: require an explicit part/SKU-like token and a currency amount.
   const priceMatches=[...value.matchAll(/(?:\$\s*)?([0-9]{1,7}(?:,[0-9]{3})*(?:\.\d{2,4})?)/g)];
   if(!priceMatches.length) continue;
   const part=value.match(/\b(?=[A-Z0-9._/-]{4,}\b)(?=[A-Z0-9._/-]*\d)[A-Z0-9][A-Z0-9._/-]{3,}\b/);
   if(!part) continue;
   const priceMatch=priceMatches[priceMatches.length-1];
   const price=Number(priceMatch[1].replace(/,/g,""));
   if(!Number.isFinite(price)||price<0) continue;
   const before=value.slice(0,priceMatch.index).trim();
   const description=before.replace(part[0],"").replace(/[|,;\s-]+$/,"").trim();
   rows.push({id:"ocr-"+rows.length,model:part[0],description,supplier,effectiveDate,reference,unit:"EA",unitCost:price,matchScore:0,needsReview:true,sourceText:value});
 }
 return rows;
}
