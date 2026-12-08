import React, { useEffect, useRef, useState } from "react";
import { Download, Eye, Mail } from "lucide-react";
import { GlobalWorkerOptions } from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  createSupplyQuotePdfPreview,
  supplyQuotePreviewKey,
} from "@/domain/estimate/estimateSupplyQuote";
import { downloadBlob } from "@/domain/estimate/projectDocuments";
import { requireSupabase } from "@/api/supabaseClient";
import { getPdfDocument } from "@/lib/pdf-document";

async function describeFunctionError(error) {
  const context = error?.context;
  if (context && typeof context.clone === "function") {
    try {
      const response = context.clone();
      const payload = await response.json().catch(async () => ({ error: await response.text().catch(() => "") }));
      const detail = payload?.error || payload?.message;
      if (detail) return `Supplier email service returned HTTP ${response.status}: ${detail}`;
      return `Supplier email service returned HTTP ${response.status}.`;
    } catch { /* fall through to SDK diagnostic */ }
  }
  const name = String(error?.name || "");
  if (name === "FunctionsFetchError") {
    return "Could not reach the send-supplier-quote Edge Function. It may not be deployed to the configured Supabase project, or its URL/CORS configuration is incorrect.";
  }
  if (name === "FunctionsRelayError") {
    return "Supabase could not route the supplier email request. Verify that send-supplier-quote is deployed to this app's Supabase project.";
  }
  if (name === "FunctionsHttpError") {
    return "The send-supplier-quote Edge Function returned an HTTP error. Check its Supabase logs and required Resend secrets.";
  }
  return error?.message || "Unable to submit the supplier quote request.";
}

if (!GlobalWorkerOptions.workerSrc) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

async function renderPreviewPages(blob, widthCss) {
  const bytes = await blob.arrayBuffer();
  const pdf = await getPdfDocument(bytes);
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.max(0.5, (widthCss * dpr) / base.width);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: false });
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    await page.render({ canvasContext: context, viewport }).promise;
    pages.push({
      pageNumber,
      src: canvas.toDataURL("image/png"),
      width: canvas.width / dpr,
      height: canvas.height / dpr,
    });
  }
  return pages;
}

function previewWidth() {
  if (typeof window === "undefined") return 612;
  const gutter = window.innerWidth < 768 ? 32 : 80;
  return Math.min(720, Math.max(280, window.innerWidth - gutter));
}

export default function EstimateSupplyQuotePreview({ quote }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [blob, setBlob] = useState(null);
  const [pages, setPages] = useState([]);
  const [retry, setRetry] = useState(0);
  const requestRef = useRef(0);
  const [emailOpen, setEmailOpen] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sendStatus, setSendStatus] = useState("");
  const [contacts,setContacts] = useState([]);
  const [contactName,setContactName] = useState("");
  const [history,setHistory] = useState([]);
  async function loadEmailRecords() {
    try {
      const client = requireSupabase();
      const [c,h] = await Promise.all([
        client.from("supplier_quote_contacts").select("id,name,email").order("name"),
        client.from("supplier_quote_emails").select("id,recipient,subject,filename,status,created_at").order("created_at",{ascending:false}).limit(50)
      ]);
      if(c.error || h.error) throw new Error("Could not load supplier contacts or history");
      setContacts(c.data || []); setHistory(h.data || []);
    } catch(error) { setSendStatus(error.message); }
  }
  async function refreshDelivery() {
    try {
      const {data,error} = await requireSupabase().functions.invoke("send-supplier-quote",{body:{action:"refresh"}});
      if(error) throw error;
      await loadEmailRecords();
      setSendStatus(data.failed ? "Some delivery statuses could not be retrieved. Check Resend key permissions." : "Delivery history refreshed.");
    } catch(error) { setSendStatus("Tracking refresh failed: "+error.message); }
  }
  async function downloadSentQuote(id) {
    try {
      const {data,error} = await requireSupabase().from("supplier_quote_emails").select("pdf,filename").eq("id",id).single();
      if(error || !data) throw new Error("Could not retrieve sent PDF");
      downloadBlob(new Blob([Uint8Array.from(atob(data.pdf),c=>c.charCodeAt(0))],{type:"application/pdf"}),data.filename);
    } catch(error) { setSendStatus(error.message); }
  }
  async function saveContact() {
    try {
      const client = requireSupabase();
      const {data:{user}} = await client.auth.getUser();
      const {data:profile,error} = await client.from("profiles").select("org_id").eq("id",user.id).single();
      if(error || !profile?.org_id) throw new Error("Company membership required");
      const result = await client.from("supplier_quote_contacts").upsert({org_id:profile.org_id,name:contactName.trim(),email:recipient.trim().toLowerCase()},{onConflict:"org_id,email"});
      if(result.error) throw result.error;
      await loadEmailRecords();
    } catch(error) { setSendStatus(error.message); }
  }
  const sendLock = useRef(false);
  const sendAttempt = useRef(null);

  async function sendQuote(event) {
    event.preventDefault();
    if (!blob || status !== "ready" || sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    setSendStatus("");
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const pdf = btoa(binary);
      const fingerprint = JSON.stringify([recipient, subject, message, fileName, pdf]);
      if (sendAttempt.current?.fingerprint !== fingerprint) sendAttempt.current = { fingerprint, id: crypto.randomUUID() };
      const {data, error} = await requireSupabase().functions.invoke("send-supplier-quote", {body:{to:recipient.trim(),subject,message,filename:fileName,pdf,requestId:sendAttempt.current.id}});
      if (error) throw new Error(await describeFunctionError(error));
      if (!data?.id) throw new Error(data?.error || "Supplier email service returned no submission reference.");
      await loadEmailRecords();
      setSendStatus("Submitted to Resend. Delivery is not yet confirmed. Reference: " + data.id);
    } catch (error) { setSendStatus("Send failed: " + (error?.message || "Unknown error") + " Your request has not been confirmed; retrying will reuse the same request ID."); }
    finally { sendLock.current = false; setSending(false); }
  }

  const previewKey = supplyQuotePreviewKey(quote);

  useEffect(() => {
    if (!open) {
      setStatus("idle");
      setError("");
      setPages([]);
      setBlob(null);
      return undefined;
    }

    let cancelled = false;
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setStatus("loading");
    setError("");

    const timer = window.setTimeout(async () => {
      try {
        const preview = createSupplyQuotePdfPreview(quote);
        if (cancelled || requestRef.current !== requestId) return;
        setFileName(preview.fileName);
        if (preview.status === "empty") {
          setBlob(null);
          setPages([]);
          setStatus("empty");
          return;
        }
        const nextPages = await renderPreviewPages(preview.blob, previewWidth());
        if (cancelled || requestRef.current !== requestId) return;
        setBlob(preview.blob);
        setPages(nextPages);
        setStatus("ready");
      } catch (nextError) {
        if (cancelled || requestRef.current !== requestId) return;
        setBlob(null);
        setPages([]);
        setStatus("error");
        console.error("Supply quote PDF preview failed", nextError);
        setError("Could not create the supply house quote PDF.");
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, previewKey, quote, retry]);

  function downloadPreview() {
    if (!blob) return;
    downloadBlob(blob, fileName || "supply-quote.pdf");
  }

  return (
    <>
      <button
        type="button"
        data-testid="preview-supply-quote-pdf"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-semibold hover:bg-muted"
      >
        <Eye className="h-3 w-3" /> Preview
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-full max-w-none flex-col gap-0 overflow-hidden p-0 sm:h-[92vh] sm:max-w-4xl sm:rounded-lg">
          <DialogHeader className="shrink-0 space-y-1 border-b border-border px-4 py-3 pr-12 text-left sm:px-5">
            <DialogTitle>Supply house quote preview</DialogTitle>
            <DialogDescription>
              {fileName || "The same filtered quote PDF that Download produces."}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-auto bg-muted/40 px-3 py-4 sm:px-6">
            {status === "loading" || status === "idle" ? (
              <div className="mx-auto flex w-full max-w-[45rem] flex-col items-center gap-3" role="status" data-testid="supply-quote-preview-loading">
                <Skeleton className="aspect-[612/792] w-full max-w-[22rem] sm:max-w-[28rem]" />
                <p className="text-sm text-muted-foreground">Building the supply house quote…</p>
              </div>
            ) : null}
            {status === "empty" ? (
              <div className="mx-auto max-w-md rounded-2xl border border-dashed border-border bg-card p-6 text-center" data-testid="supply-quote-preview-empty">
                <h3 className="font-semibold">No supply-house items yet</h3>
                <p className="mt-2 text-sm text-muted-foreground">
                  Add equipment or material lines to preview the quote. Labor-only work such as Site/Earthwork, hand trenching, and sawcutting stays on the estimate.
                </p>
              </div>
            ) : null}
            {status === "error" ? (
              <Alert variant="destructive" className="mx-auto max-w-md" data-testid="supply-quote-preview-error">
                <AlertTitle>Quote preview failed</AlertTitle>
                <AlertDescription>
                  <p>{error}</p>
                  <button
                    type="button"
                    onClick={() => setRetry((count) => count + 1)}
                    className="mt-3 inline-flex items-center rounded-md border border-destructive/40 px-3 py-1.5 text-sm font-semibold"
                  >
                    Try again
                  </button>
                </AlertDescription>
              </Alert>
            ) : null}
            {status === "ready" ? (
              <div className="mx-auto flex w-full max-w-[46rem] flex-col items-center gap-4" data-testid="supply-quote-preview-pages">
                {pages.map((page) => (
                  <figure key={page.pageNumber} className="w-full">
                    <img
                      src={page.src}
                      alt={`Supply house quote page ${page.pageNumber} of ${pages.length}`}
                      className="mx-auto h-auto w-full rounded-md border border-border bg-white shadow-sm"
                    />
                    {pages.length > 1 ? (
                      <figcaption className="mt-2 text-center text-xs text-muted-foreground">
                        Page {page.pageNumber} of {pages.length}
                      </figcaption>
                    ) : null}
                  </figure>
                ))}
              </div>
            ) : null}
          </div>
          {emailOpen && <form onSubmit={sendQuote} className="max-h-[45vh] overflow-auto space-y-2 border-t p-4">
            <label className="block text-sm">Saved supplier<select disabled={sending} value={contacts.find(c=>c.email===recipient)?.id || ""} onChange={e=>{setRecipient(contacts.find(c=>c.id===e.target.value)?.email || "");setSendStatus("");}} className="block w-full rounded border bg-background p-2"><option value="">Enter email manually</option>{contacts.map(c=><option key={c.id} value={c.id}>{c.name} — {c.email}</option>)}</select></label>
            <label className="block text-sm">Supplier email<input required type="email" value={recipient} disabled={sending} onChange={e=>{setRecipient(e.target.value);setSendStatus("");}} className="block w-full rounded border bg-background p-2"/></label>
            <div className="flex gap-2"><input aria-label="Supplier name" placeholder="Supplier name" value={contactName} onChange={e=>setContactName(e.target.value)} className="min-w-0 flex-1 rounded border bg-background p-2"/><button type="button" disabled={sending || !contactName.trim() || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(recipient)} onClick={saveContact} className="rounded border px-2">Save contact</button></div>
            <label className="block text-sm">Subject<input required maxLength={200} value={subject} disabled={sending} onChange={e=>{setSubject(e.target.value);setSendStatus("");}} className="block w-full rounded border bg-background p-2"/></label>
            <label className="block text-sm">Message<textarea maxLength={10000} value={message} disabled={sending} onChange={e=>{setMessage(e.target.value);setSendStatus("");}} className="block w-full rounded border bg-background p-2"/></label>
            <p className="text-xs">Attached: {fileName}</p>
            <button type="submit" disabled={sending || !blob || status !== "ready" || sendStatus.startsWith("Submitted")} className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50">{sending ? "Sending..." : "Send quote request"}</button>
            <p role="status" className="text-sm">{sendStatus}</p>
            <details><summary>Recent company quote emails</summary><button type="button" disabled={sending} onClick={refreshDelivery} className="rounded border px-2 py-1">Refresh delivery status</button>{history.map(h=><div key={h.id} className="border-t py-2 text-xs">{h.recipient} · {h.status} · {new Date(h.created_at).toLocaleString()}<div>{h.subject}</div><button type="button" onClick={()=>downloadSentQuote(h.id)} className="underline">View saved PDF (download)</button></div>)}</details>
          </form>}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 sm:px-5">
            <p className="text-xs text-muted-foreground">
              Live from Estimate Lines. Labor-only catalog rows are left off this quote.
            </p>
            <button type="button" disabled={!blob || sending || status !== "ready"} onClick={() => { if (!emailOpen) { void loadEmailRecords(); setSubject("Request for Material Quote - " + quote.projectName); setMessage("Please provide pricing, availability and lead times for the attached material list. Thank you."); } setEmailOpen(!emailOpen); }} className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-bold"><Mail size={16}/>Send to Supplier</button>
            <button
              type="button"
              data-testid="download-supply-quote-pdf-from-preview"
              onClick={downloadPreview}
              disabled={!blob}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 dark:bg-orange-500"
            >
              <Download className="h-4 w-4" /> Download PDF
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
