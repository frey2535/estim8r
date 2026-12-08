import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Trash2, FileText, Link as LinkIcon } from "lucide-react";
import { extractQuoteDocument } from "@/domain/estimate/quoteDocument";
import { parseSupplierQuoteText } from "@/domain/estimate/supplierQuoteExtraction";
import { requireSupabase } from "@/api/supabaseClient";
import { addEstimatePhoto, deleteSyncedEstimatePhoto, listEstimatePhotos, syncEstimatePhotos, updateEstimatePhoto } from "@/domain/estimate/estimatePhotos";

export default function EstimatePhotosPanel({ estimateId, onApplySupplierQuote }) {
  const galleryRef = useRef(null);
  const cameraRef = useRef(null);
  const [photos, setPhotos] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [supplier,setSupplier]=useState("");
  const [agent,setAgent]=useState("");
  const [received,setReceived]=useState(new Date().toISOString().slice(0,10));
  const [reference,setReference]=useState("");
  const [quoteResult,setQuoteResult]=useState(null);
  useEffect(() => {
    let active = true;
    syncEstimatePhotos(estimateId).then((rows) => { if (active) setPhotos(rows); }).catch((err) => { if (active) { setError(err.message); listEstimatePhotos(estimateId).then(setPhotos).catch(() => {}); } });
    return () => { active = false; };
  }, [estimateId]);

  async function refresh() { setPhotos(await syncEstimatePhotos(estimateId)); setError(""); }

  async function retrySync() {
    if (busy) return;
    setBusy(true);
    try { await refresh(); }
    catch (err) { setError(err.message || "Cloud synchronization failed. Local attachments are preserved."); }
    finally { setBusy(false); }
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length || busy) return;
    setBusy(true);
    setError("");
    try {
      for (const file of files) {
        const record = await addEstimatePhoto(estimateId, file);
        setPhotos((current) => [record, ...current.filter((item) => item.id !== record.id)]);
        if (/\.(pdf|csv)$/i.test(file.name) || file.type.startsWith("image/")) {
          try {
            if (!supplier.trim() || !received) throw new Error("Enter supplier and date received to process supplier pricing.");
            const extracted = await extractQuoteDocument(file);
            const rows = parseSupplierQuoteText(extracted,{supplier,effectiveDate:received,reference});
            if (!rows.length) throw new Error("No part-number and price rows could be reliably extracted. The attachment is saved; no estimate prices were changed.");
            setQuoteResult({fileName:file.name,rows,applied:0,unmatched:[]});
            const client=requireSupabase();
            const {data:{user}}=await client.auth.getUser();
            const {data:profile,error:profileError}=await client.from("profiles").select("org_id").eq("id",user.id).single();
            if(profileError||!profile?.org_id) throw new Error("Company membership required.");
            const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(await file.arrayBuffer()))),b=>b.toString(16).padStart(2,"0")).join("");
            const records=rows.map((row,i)=>({org_id:profile.org_id,supplier:supplier.trim(),supplier_agent:agent.trim()||null,quote_reference:reference,quote_received_at:new Date(received+"T12:00:00").toISOString(),quote_date:received,part_number:row.model,description:row.description,quoted_unit:row.unit,quoted_price:row.unitCost,quantity:row.quantity,source_file:file.name,source_hash:hash,source_row:i+1}));
            const {error}=await client.from("supplier_price_history").upsert(records,{onConflict:"org_id,source_hash,source_row",ignoreDuplicates:true});
            if(error) throw error;
            const reconciliation = onApplySupplierQuote?.(rows, {supplier:supplier.trim(), reference, agent:agent.trim(), received});
            const applied = reconciliation?.updated || 0;
            const added = reconciliation?.added || 0;
            const unmatched = reconciliation?.unmatched || [];
            setQuoteResult({fileName:file.name,rows,applied,added,unmatched});
            setError("Supplier quote processed: "+rows.length+" quoted items; "+applied+" existing lines updated; "+added+" missing lines added; "+unmatched.length+" items require review.");
          } catch(processError) { setError("Attachment saved, but pricing was not applied: "+processError.message); }
        }
      }
      try { await refresh(); }
      catch (syncError) {
        setPhotos(await listEstimatePhotos(estimateId));
        setError("Attachment saved on this device. Cloud sync is unavailable: " + (syncError.message || "Unknown error") + ". Your local copy is preserved; retry after storage is repaired.");
      }
    } catch (err) { setPhotos(await listEstimatePhotos(estimateId)); setError(err.message || "Unable to save attachment."); }
    finally { setBusy(false); }
  }

  async function upload(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    await uploadFiles(files);
  }

  function handleDragOver(event) {
    event.preventDefault();
    event.stopPropagation();
    if (!busy) event.dataTransfer.dropEffect = "copy";
  }

  function handleDragEnter(event) {
    event.preventDefault();
    event.stopPropagation();
    if (!busy && Array.from(event.dataTransfer?.types || []).includes("Files")) setDragging(true);
  }

  function handleDragLeave(event) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
  }

  async function handleDrop(event) {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    if (busy) return;
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length) await uploadFiles(files);
  }
  async function remove(photo) {
    if (!window.confirm("Delete this attachment from this estimate?")) return;
    try { await deleteSyncedEstimatePhoto(photo); await refresh(); }
    catch (err) { setError(err.message); }
  }

  return (
    <section className={`rounded-xl border bg-card p-4 space-y-4 transition-colors ${dragging ? "border-2 border-dashed border-primary bg-primary/5 ring-2 ring-primary/20" : "border-border"}`} onDragEnter={handleDragEnter} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop} aria-label="Estimate photos and attachments drop area">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1"><h3 className="font-bold">Estimate Photos & Attachments</h3><p className="text-xs text-muted-foreground">Attachments synchronize across signed-in company devices. Existing device attachments are uploaded when opened; Buildr transfer is not yet available.</p><div className="mt-2 grid gap-2 sm:grid-cols-4"><input aria-label="Supplier name for quote import" value={supplier} onChange={e=>setSupplier(e.target.value)} placeholder="Supplier name" className="rounded border bg-background p-2 text-xs"/><input aria-label="Supplier selling agent" value={agent} onChange={e=>setAgent(e.target.value)} placeholder="Supplier selling agent" className="rounded border bg-background p-2 text-xs"/><input aria-label="Quote date received" type="date" value={received} onChange={e=>setReceived(e.target.value)} className="rounded border bg-background p-2 text-xs"/><input aria-label="Supplier quote reference" value={reference} onChange={e=>setReference(e.target.value)} placeholder="Quote number" className="rounded border bg-background p-2 text-xs"/></div></div>
        <div className="flex flex-wrap gap-2">
          <input ref={galleryRef} className="hidden" type="file" multiple onChange={upload} aria-label="Upload estimate attachments" />
          <input ref={cameraRef} className="hidden" type="file" accept="image/*" capture="environment" onChange={upload} aria-label="Take estimate photo" />
          <button type="button" disabled={!estimateId || busy} onClick={() => galleryRef.current?.click()} className="rounded-lg border px-3 py-2 text-sm flex items-center gap-2"><ImagePlus size={16}/>Upload</button>
          <button type="button" disabled={!estimateId || busy} onClick={() => cameraRef.current?.click()} className="rounded-lg border px-3 py-2 text-sm flex items-center gap-2"><Camera size={16}/>Take photo</button>
        </div>
      </div>
      {dragging && <div className="rounded-lg border-2 border-dashed border-primary bg-primary/5 px-4 py-6 text-center text-sm font-semibold text-primary" role="status">Drop files to attach them to this estimate</div>}
      <button
        type="button"
        disabled={!estimateId || busy}
        onClick={() => galleryRef.current?.click()}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`flex min-h-32 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${dragging ? "border-primary bg-primary/10 text-primary" : "border-primary/40 bg-muted/30 hover:border-primary hover:bg-primary/5"}`}
        aria-label="Drop photos and attachments here or browse files"
      >
        <ImagePlus size={28} className="text-primary" />
        <span className="text-sm font-semibold">Drag & drop photos or attachments here</span>
        <span className="text-xs text-muted-foreground">or tap to browse files · Multiple files supported</span>
        <span className="text-xs text-muted-foreground">PDF, images and other estimate attachments</span>
      </button>
      {busy && <p role="status">Saving attachments...</p>}
      {quoteResult && <div className="rounded border p-3 text-sm"><strong>Supplier quote import results — {quoteResult.fileName}</strong><p>{quoteResult.rows.length} quoted rows extracted; {quoteResult.applied} estimate lines updated.</p>{quoteResult.rows.map((row,i)=><div key={row.id || i} className="grid grid-cols-4 gap-2 border-t py-1"><span>{row.model}</span><span>{row.description}</span><span>{row.unit}</span><strong>{row.unitCost == null ? "Needs review" : row.unitCost}</strong></div>)}{quoteResult.unmatched.length>0 && <p>Unmatched estimate items: {quoteResult.unmatched.join(", ")}</p>}</div>}
      {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-600"><span>{error}</span><button type="button" disabled={busy} onClick={retrySync} className="rounded border px-3 py-1 text-foreground">Retry cloud sync</button></div>}
      {!photos.length && <p className="text-sm text-muted-foreground">No estimate attachments yet.</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {photos.map((photo) => <PhotoCard key={photo.id} photo={photo} onDelete={() => remove(photo)} onChange={async (description) => {
          try { await updateEstimatePhoto({ ...photo, description }); await refresh(); }
          catch (err) { setError(err.message); }
        }} />)}
      </div>
    </section>
  );
}

async function isRenderableImage(file, mimeType = "") {
  if (String(mimeType || file?.type || "").toLowerCase().startsWith("image/")) return true;
  if (!file?.slice) return false;
  try {
    const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const starts = (...signature) => signature.every((value, index) => bytes[index] === value);
    return starts(0xff, 0xd8, 0xff)
      || starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
      || starts(0x47, 0x49, 0x46, 0x38)
      || (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50)
      || (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
        && [0x68, 0x65, 0x69, 0x63, 0x6d, 0x69, 0x66].includes(bytes[8]));
  } catch {
    return false;
  }
}

function isWebLocationShortcut(photo) {
  return /\.(webloc|url)$/i.test(String(photo?.name || ""));
}

async function readWebLocationUrl(file) {
  if (!file?.text) return "";
  try {
    const text = await file.text();
    const match = text.match(/https?:\/\/[^\s"'<>]+/i);
    return match?.[0]?.replace(/&amp;/g, "&") || "";
  } catch {
    return "";
  }
}

function PhotoCard({ photo, onDelete, onChange }) {
  const [url, setUrl] = useState("");
  const [imageFile, setImageFile] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [shortcutUrl, setShortcutUrl] = useState("");
  useEffect(() => {
    let active = true;
    const next = URL.createObjectURL(photo.file);
    setUrl(next);
    setImageFailed(false);
    setImageFile(false);
    setShortcutUrl("");
    if (isWebLocationShortcut(photo)) readWebLocationUrl(photo.file).then((value) => { if (active) setShortcutUrl(value); });
    isRenderableImage(photo.file, photo.mimeType).then((result) => {
      if (active) setImageFile(result);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(next);
    };
  }, [photo.file, photo.mimeType]);
  return <div className="rounded-lg border overflow-hidden">
    {url && <a href={url} download={photo.name} className="block">
      {imageFile && !imageFailed ? (
        <img src={url} alt={photo.description || photo.name} onError={() => setImageFailed(true)} className="aspect-square w-full bg-muted object-cover" />
      ) : (
        <div className="flex aspect-square flex-col items-center justify-center gap-2 bg-muted/30 p-3 text-center">
          {isWebLocationShortcut(photo) ? <LinkIcon size={32} /> : <FileText size={32} />}
          <span className="break-all text-xs">{photo.name}</span>
          {isWebLocationShortcut(photo) ? <span className="text-[11px] text-muted-foreground">This is a web link, not an image file. Upload the original photo to display its preview.</span> : null}
          {shortcutUrl ? <span className="text-[11px]"><a href={shortcutUrl} target="_blank" rel="noreferrer" className="text-primary underline">Open Google Photos link</a></span> : null}
          {imageFile && imageFailed ? <span className="text-[11px] text-muted-foreground">This image format cannot be previewed in this browser.</span> : null}
        </div>
      )}
    </a>}
    <div className="p-2 space-y-2">
      <input aria-label="Attachment description" className="w-full rounded border bg-background p-1 text-xs" defaultValue={photo.description} onBlur={(event) => { if (event.target.value !== photo.description) onChange(event.target.value); }} placeholder="Attachment description" />
      <button type="button" onClick={onDelete} className="text-xs text-red-600 flex items-center gap-1"><Trash2 size={13}/>Delete</button>
    </div>
  </div>;
}
