import { formatMoney } from "@/domain/estimate/formatMoney";
import React, { useState } from "react";
import { supplierComparison, exactQuoteOffer } from "@/domain/estimate/supplierPriceIntelligence";

import { extractQuoteDocument } from "@/domain/estimate/quoteDocument";
import { parseSupplierQuoteText } from "@/domain/estimate/supplierQuoteExtraction";
import { requireSupabase } from "@/api/supabaseClient";

export default function SupplierPriceIntelligence({ lines = [], books = [], onChange, onApplyPrice }) {
  const [supplier, setSupplier] = useState("");
  const [effectiveDate, setEffectiveDate] = useState("");
  const [reference, setReference] = useState("");
  const [agent,setAgent] = useState("");
  const [received,setReceived] = useState("");
  const [history,setHistory] = useState([]);
  const [historyPart,setHistoryPart] = useState("");
  const [historySupplier,setHistorySupplier] = useState("");
  const [historyAgent,setHistoryAgent] = useState("");
  const [busy,setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function importFile(file) {
    if (!file || busy) return;
    if (!supplier.trim() || !received) { setStatus("Enter supplier and date received first."); return; }
    setBusy(true);
    try {
      const text = await extractQuoteDocument(file);
      const rows = parseSupplierQuoteText(text, { supplier, effectiveDate, reference });
      if (!rows.length) throw new Error("No reliably identifiable part-number and price rows were found. Check the document or upload a supplier CSV.");
      if (rows.some(row=>!row.model || !row.unit || row.unitCost == null)) throw new Error("Some rows are missing a part number, unit or valid price. Correct the supplier export or use manual review.");
      const client = requireSupabase();
      const {data:{user}} = await client.auth.getUser();
      if (!user) throw new Error("Sign in required");
      const {data:profile,error:profileError} = await client.from("profiles").select("org_id").eq("id",user.id).single();
      if(profileError || !profile?.org_id) throw new Error("Company membership required");
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([supplier.trim().toUpperCase(),reference.trim(),received,text])))),b=>b.toString(16).padStart(2,"0")).join("");
      const records = rows.map((row,i)=>({org_id:profile.org_id,supplier:supplier.trim(),supplier_agent:agent.trim(),quote_reference:reference,quote_received_at:new Date(received+"T12:00:00").toISOString(),quote_date:effectiveDate || null,part_number:row.model,description:row.description,quoted_unit:row.unit,quoted_price:row.unitCost,source_file:file.name,source_hash:hash,source_row:i+1}));
      const {error} = await client.from("supplier_price_history").upsert(records,{onConflict:"org_id,source_hash,source_row",ignoreDuplicates:true});
      if(error) throw error;
      let applied=0;
      for(const line of lines) {
        const match=exactQuoteOffer(line,rows);
        if(match) { onApplyPrice?.(line,match); applied++; }
      }
      onChange?.([{ id: crypto.randomUUID(), supplier, effectiveDate, reference, fileName: file.name, importedAt: new Date().toISOString(), rows }, ...books]);
      setStatus("Saved "+rows.length+" quoted prices; updated "+applied+" exact estimate matches. Review remaining lines.");
    } catch (error) { setStatus(error.message || "Could not import supplier prices."); } finally { setBusy(false); }
  }

  async function loadHistory() {
    try {
      let query=requireSupabase().from("supplier_price_history").select("id,supplier,supplier_agent,part_number,quoted_unit,quoted_price,quote_received_at,quote_reference,quantity,price_basis,currency").order("quote_received_at",{ascending:false});
      if(historyPart.trim()) query=query.ilike("part_number",historyPart.trim().replace(/[%_]/g,""));
      if(historySupplier.trim()) query=query.ilike("supplier",historySupplier.trim().replace(/[%_]/g,""));
      if(historyAgent.trim()) query=query.ilike("supplier_agent",historyAgent.trim().replace(/[%_]/g,""));
      const {data,error}=await query.limit(200);
      if(error) throw error;
      setHistory(data || []);
    } catch(error) { setStatus(error.message); }
  }
  const pricedLines = lines.filter((line) => line.description || line.model);
  return <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
    <div>
      <p className="text-xs font-bold uppercase tracking-widest text-blue-600 dark:text-orange-500">Supplier Intelligence</p>
      <h2 className="mt-1 text-xl font-black">Supplier price books &amp; quotes</h2>
      <p className="mt-1 text-sm text-muted-foreground">Import supplier quote PDFs, scans, images or CSV. Extracted rows are matched by exact part number and unit; ambiguous rows require review.</p>
    </div>
    <div className="mt-4 grid gap-2 md:grid-cols-4">
      <Input label="Supplier" value={supplier} set={setSupplier} placeholder="Supplier name" />
      <Input label="Sales representative" value={agent} set={setAgent} />
      <Input label="Date received" type="date" value={received} set={setReceived} />
      <Input label="Effective date" type="date" value={effectiveDate} set={setEffectiveDate} />
      <Input label="Quote / reference" value={reference} set={setReference} placeholder="Quote #" />
      <label className="min-w-0"><span className="mb-1 block text-[11px] font-bold text-muted-foreground">Supplier quote (PDF, image or CSV)</span><input type="file" disabled={busy} accept=".csv,.pdf,image/*" onChange={(e) => importFile(e.target.files?.[0])} className="block w-full text-xs" /></label>
    </div>
    {status ? <p className="mt-2 text-xs text-muted-foreground">{status}</p> : null}
    <details className="mt-4"><summary>Company price history — compare selling agents</summary><div className="grid gap-2 sm:grid-cols-3"><Input label="Exact part number" value={historyPart} set={setHistoryPart}/><Input label="Supplier" value={historySupplier} set={setHistorySupplier}/><Input label="Selling agent (optional)" value={historyAgent} set={setHistoryAgent}/></div><button type="button" onClick={loadHistory} className="rounded border p-2">Compare recorded prices</button>{history.map(row=><div key={row.id} className="border-b py-2 text-sm">{row.part_number} · {row.supplier} · {money(row.quoted_price)} / {row.quoted_unit}<div>{row.quote_received_at.slice(0,10)} · {row.supplier_agent || "Agent not recorded"} · {row.quote_reference} · Quantity: {row.quantity ?? "unknown"} · Basis: {row.price_basis} · {row.currency}</div></div>)}</details>
    <div className="mt-4 space-y-3">
      {pricedLines.map((line) => {
        const matches = supplierComparison(line, books).slice(0, 4);
        if (!matches.length) return null;
        return <div key={line.id} className="rounded-xl border border-border p-3">
          <div className="font-bold">{line.description || line.model}</div>
          <div className="mt-2 grid gap-2 lg:grid-cols-2">{matches.map((match) => <div key={match.id + match.supplier} className="flex items-center justify-between gap-3 rounded-lg bg-muted/30 p-2 text-xs">
            <div><strong>{match.supplier || "Supplier"}</strong> · {money(match.unitCost)} / {match.unit || line.unit || "unit"}<div className="text-[10px] text-muted-foreground">{match.model || match.description} · match {match.matchScore}% · {match.effectiveDate || "undated"}</div></div>
            <button type="button" onClick={() => onApplyPrice?.(line, match)} className="rounded-md border border-border px-2 py-1 font-bold hover:bg-muted">Use price</button>
          </div>)}</div>
        </div>;
      })}
    </div>
  </section>;
}
function Input({ label, value, set, type = "text", placeholder = "" }) { return <label><span className="mb-1 block text-[11px] font-bold text-muted-foreground">{label}</span><input type={type} value={value} placeholder={placeholder} onChange={(e) => set(e.target.value)} className="w-full rounded-md border border-input bg-background px-2 py-2 text-sm" /></label>; }
function money(value) { return formatMoney(value); }
