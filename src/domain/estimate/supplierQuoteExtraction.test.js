import { describe, expect, it } from "vitest";
import { parseSupplierQuoteText } from "./supplierQuoteExtraction.js";

describe("supplier quote extraction",()=>{
  it("extracts part, quantity, LF unit price and extended price from a tabular PDF text layout",()=>{
    const text=[
      "Part Number\tDescription\tQty\tUOM\tUnit Price\tExtended Price",
      "WIRE123\tTHHN copper wire\t125\tLF\t$0.85\t$106.25",
      "B340\t3 pole breaker\t2\tEA\t$85.00\t$170.00"
    ].join("\n");
    const rows=parseSupplierQuoteText(text,{supplier:"City Electric",reference:"Q-100"});
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({model:"WIRE123",quantity:125,unit:"LF",unitCost:0.85,extendedPrice:106.25});
    expect(rows[1]).toMatchObject({model:"B340",quantity:2,unit:"EA",unitCost:85,extendedPrice:170});
  });
  it("does not guess the unit or choose between multiple amounts in an unstructured OCR line",()=>{
    const rows=parseSupplierQuoteText("WIRE123 THHN COPPER 125 $106.25 $0.85");
    expect(rows).toHaveLength(0);
  });
  it("does not invent a unit for unlabelled quote rows",()=>{
    const rows=parseSupplierQuoteText("WIRE123 THHN COPPER $0.85");
    expect(rows).toHaveLength(0);
  });
});
