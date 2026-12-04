import { describe, expect, it } from "vitest";
import { reconcileSupplierQuote } from "./reconcileSupplierQuote.js";

const makeLine=()=>({id:"new",description:"",model:"",unit:"EA",quantity:"",materialUnitCost:"",laborMhPerUnit:"",laborRate:75});
describe("supplier quote reconciliation",()=>{
 it("updates matching material price and purchasing quantity without changing install quantity or labor",()=>{
  const original={id:"a",model:"WIRE123",description:"THHN copper",unit:"LF",quantity:"120",materialQuantity:null,materialUnitCost:0.5,laborMhPerUnit:0.04,laborRate:90};
  const result=reconcileSupplierQuote([original],[{model:"WIRE123",description:"THHN copper",unit:"LF",quantity:125,unitCost:0.85}],{makeLine,supplier:"City Electric",agent:"Agent A",received:"2026-12-04"});
  expect(result.results.updated).toBe(1);
  expect(result.lines[0]).toMatchObject({quantity:"120",materialQuantity:125,materialUnitCost:0.85,laborMhPerUnit:0.04,laborRate:90});
 });
 it("adds quote items that do not exist in estimate without inventing labor",()=>{
  const result=reconcileSupplierQuote([], [{model:"B340",description:"3 pole breaker",unit:"EA",quantity:2,unitCost:85}],{makeLine,supplier:"Inline",received:"2026-12-04"});
  expect(result.results.added).toBe(1);
  expect(result.lines[0]).toMatchObject({model:"B340",description:"3 pole breaker",unit:"EA",materialQuantity:2,materialUnitCost:85,laborMhPerUnit:"",quantity:""});
 });
 it("does not choose between duplicate possible estimate matches",()=>{
  const lines=[{id:"a",model:"X1",unit:"EA"},{id:"b",model:"X1",unit:"EA"}];
  const result=reconcileSupplierQuote(lines,[{model:"X1",unit:"EA",unitCost:4}],{makeLine});
  expect(result.results.unmatched).toHaveLength(1);
  expect(result.lines).toHaveLength(2);
 });
});
