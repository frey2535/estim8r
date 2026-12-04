import { normalizeSupplierUnit } from "./supplierPriceIntelligence.js";

function normalized(value) {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9]+/g," ").trim();
}
function sameMaterial(line, quote) {
  const linePart=normalized(line.model || line.modelNumber || line.catalogNumber);
  const quotePart=normalized(quote.model || quote.partNumber || quote.sku);
  if(linePart && quotePart && linePart===quotePart) return true;
  const lineDescription=normalized(line.description);
  const quoteDescription=normalized(quote.description);
  return Boolean(lineDescription && quoteDescription && lineDescription===quoteDescription);
}

/**
 * Update material pricing for matched rows and append every unmatched quote row.
 * Never changes installation quantity or labor fields on existing lines.
 */
export function reconcileSupplierQuote(lines, quoteRows, { makeLine, supplier="", agent="", reference="", received="" }={}) {
  const next=(lines || []).map(line=>({...line}));
  const matchedQuoteIndexes=new Set();
  const results={updated:0,added:0,unmatched:[]};
  for(const quote of quoteRows || []) {
    const quoteUnit=normalizeSupplierUnit(quote.unit);
    const candidates=next.map((line,index)=>({line,index})).filter(({line})=>{
      if(normalizeSupplierUnit(line.unit)!==quoteUnit) return false;
      return sameMaterial(line,quote);
    });
    if(candidates.length===1) {
      const {line,index}=candidates[0];
      next[index]={
        ...line,
        materialUnitCost:Number(quote.unitCost),
        materialCostEdited:true,
        ...(quote.quantity!=null ? {materialQuantity:quote.quantity} : {}),
        materialPriceMeta:{...(line.materialPriceMeta||{}),sourceType:"Supplier quote",supplier,reference,effectiveDate:received,agent},
        materialPriceHistory:[...(line.materialPriceHistory||[]),{supplier,agent,reference,effectiveDate:received,unit:quoteUnit,unitCost:Number(quote.unitCost),quantity:quote.quantity??null,capturedAt:new Date().toISOString()}],
      };
      matchedQuoteIndexes.add(quote);
      results.updated++;
    } else {
      const duplicate=next.some(line=>sameMaterial(line,quote) && normalizeSupplierUnit(line.unit)===quoteUnit);
      if(duplicate || candidates.length>1) {
        results.unmatched.push({quote,reason:"Multiple possible estimate matches"});
        continue;
      }
      if(typeof makeLine!=="function") {
        results.unmatched.push({quote,reason:"Cannot create estimate line"});
        continue;
      }
      const line=makeLine();
      next.push({
        ...line,
        description:quote.description || quote.model || "Supplier quote item",
        model:quote.model || "",
        unit:quoteUnit,
        quantity:"",
        ...(quote.quantity!=null ? {materialQuantity:quote.quantity} : {}),
        materialUnitCost:Number(quote.unitCost),
        materialCostEdited:true,
        materialPriceMeta:{sourceType:"Supplier quote",supplier,reference,effectiveDate:received,agent},
        materialPriceHistory:[{supplier,agent,reference,effectiveDate:received,unit:quoteUnit,unitCost:Number(quote.unitCost),quantity:quote.quantity??null,capturedAt:new Date().toISOString()}],
        laborMhPerUnit:"",
        laborMhEdited:false,
        laborItemId:"",
        laborSelection:null,
        notes:"Added from supplier quote; installation labor and quantity require estimating",
      });
      results.added++;
    }
  }
  return {lines:next,results};
}
