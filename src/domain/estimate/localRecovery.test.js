import { describe,it,expect } from "vitest";
import { migrateLegacyRecovery } from "./localRecovery.js";
function storage(){
 const rows=new Map([["estim8r.local-recovery:a",'{"id":"a"}'],["estimate",'{"id":"b"}']]);
 return {get length(){return rows.size},key:i=>Array.from(rows.keys())[i],getItem:k=>rows.get(k)??null,removeItem:k=>rows.delete(k)};
}
describe("legacy estimate recovery",()=>{
 it("removes only migrated backups",async()=>{
 const s=storage();const copies=[];
 await migrateLegacyRecovery(s,async value=>{copies.push(value)});
 expect(copies).toEqual([{id:"a"}]);expect(s.getItem("estim8r.local-recovery:a")).toBeNull();expect(s.getItem("estimate")).not.toBeNull();
 });
 it("preserves backups when durable storage fails",async()=>{
 const s=storage();await expect(migrateLegacyRecovery(s,async()=>{throw new Error("quota")})).rejects.toThrow("quota");
 expect(s.getItem("estim8r.local-recovery:a")).not.toBeNull();
 });
});
