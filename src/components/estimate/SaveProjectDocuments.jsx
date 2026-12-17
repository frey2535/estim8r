import React, { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/lib/AuthContext";
import { buildrApiUrl, fetchBuildrAccountStatus, saveBuildrProjectDocuments } from "@/api/buildrBridge";
import { readLinkedBuildrCompanyId } from "@/lib/buildrCompany";
import { RESTORE_JOB_KEY, readEstimate, writeEstimate, writeLiveEstimateDraft } from "@/domain/estimate/estimateStore";
import {
  PROJECT_FOLDER_INDEX_KEY,
  buildMarkupPages,
  makeEstimateId,
  buildrSyncFromResult,
  canSaveProjectDocuments,
  decideSaveDestination,
  estimateContentFingerprint,
  estimateFileNameForSave,
  getDrawingFile,
  isDrawingFileName,
  matchCompanyProject,
  readTakeoffSession,
  saveRequiresProjectName,
  upsertProjectFolder,
} from "@/domain/estimate/projectDocuments";
import { titleBlockForMarkup } from "@/domain/estimate/fromDrawings";
import { estimatePdfBlob } from "@/domain/estimate/estimatePdf";
import { listEstimatePhotos, syncEstimatePhotos } from "@/domain/estimate/estimatePhotos";
import { readCompanyBranding } from "@/domain/estimate/branding";

function promptKey(projectName) {
  return `estim8r.projectDocs.prompted:${String(projectName || "").trim().toLowerCase()}`;
}

function storedEstimate(estimate, storageName, fileSize) {
  return readEstimate(storageName, fileSize)
    || readEstimate(estimate?.fileName, estimate?.fileSize)
    || estimate
    || {};
}

export default function SaveProjectDocuments({ estimate, onProjectName }) {
  const { user } = useAuth();
  const fileName = estimate?.fileName || "";
  const fileSize = estimate?.fileSize || 0;
  const projectName = estimate?.header?.projectName || "";
  const projectAddress = estimate?.header?.projectAddress || "";
  const hasDrawing = isDrawingFileName(fileName);
  const takeoff = hasDrawing ? readTakeoffSession(fileName, fileSize) : null;
  const fingerprint = estimateContentFingerprint(estimate, takeoff);
  const [promptOpen, setPromptOpen] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [nameError, setNameError] = useState("");
  const [status, setStatus] = useState("");
  const [statusKind, setStatusKind] = useState("");
  const [busy, setBusy] = useState(false);
  const lastRun = useRef("");
  const promptedFor = useRef("");
  const backupInput = useRef(null);
  const lastCloudId = useRef("");
  const [cloudStatus, setCloudStatus] = useState("");

  useEffect(() => {
    const matches = (event) => {
      const id = estimate?.id || readEstimate(fileName, fileSize)?.id || lastCloudId.current;
      return Boolean(id && (event.detail?.estimateId === id || event.detail?.estimateIds?.includes(id)));
    };
    const onConflict = (event) => {
      if (matches(event)) setCloudStatus("Company sync paused: this estimate changed on another device. Your local draft is preserved. Open the latest company estimate from the Estimates folder to reconcile it.");
    };
    const onError = (event) => {
      if (matches(event)) setCloudStatus("Company sync is unavailable. Your local draft is saved. Wait and retry; do not clear browser data.");
    };
    const onSaved = (event) => { if (matches(event)) setCloudStatus(""); };
    window.addEventListener("estim8r-cloud-sync-conflict", onConflict);
    window.addEventListener("estim8r-cloud-sync-error", onError);
    window.addEventListener("estim8r-cloud-sync-saved", onSaved);
    return () => {
      window.removeEventListener("estim8r-cloud-sync-conflict", onConflict);
      window.removeEventListener("estim8r-cloud-sync-error", onError);
      window.removeEventListener("estim8r-cloud-sync-saved", onSaved);
    };
  }, [fileName, fileSize, estimate?.id]);

  function setOk(message) {
    setStatusKind("ok");
    setStatus(message);
  }

  function setErrorStatus(message) {
    setStatusKind("error");
    setStatus(message);
  }

  function persistDraft(name, extra = {}) {
    const storageName = extra.fileName || estimateFileNameForSave({ fileName, projectName: name });
    const current = storedEstimate(estimate, storageName, fileSize);
    const saved = writeEstimate({
      ...current,
      ...estimate,
      ...extra,
      fileName: storageName,
      fileSize: fileSize || 0,
      id: extra.id || current.id || estimate?.id,
      header: {
        ...current.header,
        ...estimate?.header,
        projectName: name,
      },
    });
    lastCloudId.current = saved.id;
    return saved;
  }

  async function saveLocal(extra = {}, name = projectName) {
    const storageName = estimateFileNameForSave({ fileName, projectName: name });
    const saved = persistDraft(name, { fileName: storageName });
    const verified = readEstimate(storageName, fileSize);
    if (!verified || verified.id !== saved.id || JSON.stringify(verified) !== JSON.stringify(saved)) {
      throw new Error("Estimate storage verification failed. Keep this estimate open and retry.");
    }
    const folder = upsertProjectFolder({
      projectName: name,
      projectAddress,
      fileName: storageName,
      fileSize: fileSize || 0,
      savedTo: extra.savedTo || "estim8r",
      buildrProjectId: extra.buildrProjectId || null,
      drawingName: extra.drawingName || (hasDrawing ? fileName : ""),
    });
    const folders = JSON.parse(localStorage.getItem(PROJECT_FOLDER_INDEX_KEY) || "[]");
    if (!folders.some((entry) => entry.id === folder.id && entry.fileName === storageName)) {
      throw new Error("Estimate folder verification failed.");
    }
    return storageName;
  }

  function persistSync(result, name = projectName) {
    const storageName = estimateFileNameForSave({ fileName, projectName: name });
    const current = storedEstimate(estimate, storageName, fileSize);
    const sync = buildrSyncFromResult(result, current.id || estimate?.id);
    persistDraft(name, { buildrSync: sync, id: current.id || estimate?.id });
    return sync;
  }

  async function saveToBuildr(createProject, name = projectName) {
    const storageName = estimateFileNameForSave({ fileName, projectName: name });
    const current = persistDraft(name, { fileName: storageName });
    const drawingFile = hasDrawing ? await getDrawingFile(fileName, fileSize) : null;
    const session = hasDrawing ? readTakeoffSession(fileName, fileSize) : null;
    const markedSheets = (session?.marks || []).map((mark) => Number(mark.sheet) || 1);
    const pageCount = Math.max(Number(session?.pageCount) || 1, Number(session?.sheet) || 1, ...markedSheets, 1);
    const markupPages = (hasDrawing || session?.marks?.length)
      ? buildMarkupPages({
        fileName,
        pageCount,
        marks: session?.marks || [],
        calibration: session?.calibration || null,
        titleBlock: titleBlockForMarkup(estimate?.header),
      })
      : null;
    const customerPdf = estimatePdfBlob(current, readCompanyBranding());
    // Sync first so Buildr receives the actual stored image/file bytes, not browser shortcuts or local URLs.
    await syncEstimatePhotos(current.id);
    const estimatePhotos = await listEstimatePhotos(current.id);
    const result = await saveBuildrProjectDocuments({
      email: user?.email,
      companyId: readLinkedBuildrCompanyId(user),
      projectName: name,
      projectAddress,
      createProject,
      estimate: current,
      drawingFile,
      markupPages,
      estimatePdf: customerPdf.blob,
      estimatePdfFileName: customerPdf.fileName,
      estimatePhotos,
      estim8rEstimateId: current.id,
      buildrProjectId: current.buildrSync?.projectId || estimate?.buildrSync?.projectId || null,
      buildrInvoiceId: current.buildrSync?.invoiceId || estimate?.buildrSync?.invoiceId || null,
      customerCompany: current.header?.customerCompany || estimate?.header?.customerCompany || "",
      customerName: current.header?.customerName || estimate?.header?.customerName || "",
      customerEmail: current.header?.customerEmail || estimate?.header?.customerEmail || "",
      customerPhone: current.header?.customerPhone || estimate?.header?.customerPhone || "",
    });
    const sync = persistSync(result, name);
    await saveLocal({
      savedTo: "buildr",
      buildrProjectId: sync.projectId,
      drawingName: drawingFile?.name || (hasDrawing ? fileName : ""),
    }, name);
    return result;
  }

  /**
   * @param {{ forceLocal?: boolean; force?: boolean; nameOverride?: string; }} [options]
   */
  async function runSave({ forceLocal = true, force = false, nameOverride } = {}) {
    const name = String(nameOverride || projectName || "").trim();
    if (!estimate) return;
    if (!canSaveProjectDocuments({ projectName: name })) {
      setDraftName("");
      setNameError(saveRequiresProjectName({ projectName: name }));
      setNameOpen(true);
      setErrorStatus(saveRequiresProjectName({ projectName: name }));
      return;
    }
    if (!force && !forceLocal && lastRun.current === fingerprint && !promptOpen) return;
    setBusy(true);
    setStatusKind("");
    setStatus("Saving estimate…");
    writeLiveEstimateDraft(estimate);
    try {
      if (forceLocal) {
        await saveLocal({ savedTo: "estim8r" }, name);
        lastRun.current = fingerprint;
        setOk("Saved on this device in the Estimates folder. Company sync is separate.");
        return;
      }
      const companyId = readLinkedBuildrCompanyId(user);
      const storageName = estimateFileNameForSave({ fileName, projectName: name });
      const current = storedEstimate(estimate, storageName, fileSize);
      const existingProjectId = current.buildrSync?.projectId || estimate?.buildrSync?.projectId || null;
      const expectBuildr = Boolean(companyId || existingProjectId);

      if (!buildrApiUrl()) {
        await saveLocal({ savedTo: "estim8r" }, name);
        lastRun.current = fingerprint;
        setOk(expectBuildr
          ? "Saved in Estim8r. Buildr is not configured in this session, so it was not synced."
          : "Saved in the Estimates folder under this project name.");
        return;
      }

      if (!user?.email) {
        await saveLocal({ savedTo: "estim8r" }, name);
        lastRun.current = fingerprint;
        setOk(expectBuildr
          ? "Saved in Estim8r. Sign in to send this estimate to Buildr."
          : "Saved in the Estimates folder under this project name.");
        return;
      }

      await saveLocal({ savedTo: "estim8r" }, name);
      const account = await fetchBuildrAccountStatus(user.email, companyId);
      const matchingProject = matchCompanyProject(account.projects, {
        projectId: existingProjectId,
        projectName: name,
        projectAddress,
      });
      const decision = decideSaveDestination({
        hasBuildrAccount: account.hasAccount,
        canUseBuildr: account.canUseBuildr,
        matchingProject,
        existingProjectId,
        linkedCompanyId: companyId,
        accountError: account.error,
      });
      if (decision.action === "error") {
        lastRun.current = fingerprint;
        setErrorStatus(`${decision.error} The estimate was saved in Estim8r.`);
        return;
      }
      if (decision.action === "buildr") {
        await saveToBuildr(false, name);
        lastRun.current = fingerprint;
        setOk(existingProjectId
          ? "Updated the same estimate on the Buildr project Estimate tab."
          : `Saved to the Buildr project “${decision.project.name || name}” Estimate tab.`);
        return;
      }
      if (decision.action === "prompt") {
        if (!force && sessionStorage.getItem(promptKey(name)) === "declined") {
          lastRun.current = fingerprint;
          setOk("Saved in the Estimates folder under this project name.");
          return;
        }
        if (force || promptedFor.current !== name) {
          promptedFor.current = name;
          setPromptOpen(true);
        }
        return;
      }
      lastRun.current = fingerprint;
      setOk(decision.warning
        ? `${decision.warning} Saved in Estim8r.`
        : "Saved in the Estimates folder under this project name.");
    } catch (error) {
      writeLiveEstimateDraft(estimate);
      setErrorStatus(`${error?.message || "Unable to save estimate."} Keep this estimate open; your edits have not been cleared. Retry Save estimate.`);
    } finally {
      setBusy(false);
    }
  }

  // Editing an estimate must not create additional folder entries or Buildr
  // projects. Save and Buildr transfer are explicit user actions only.

  async function acceptCreate() {
    setPromptOpen(false);
    setBusy(true);
    try {
      const result = await saveToBuildr(true);
      lastRun.current = fingerprint;
      sessionStorage.removeItem(promptKey(projectName));
      setOk(`Created “${result.project?.name || projectName}” in Buildr and saved the estimate on its Estimate tab.`);
    } catch (error) {
      await saveLocal({ savedTo: "estim8r" });
      setErrorStatus(error?.message || "Buildr could not create the project. The estimate was saved in Estim8r only.");
    } finally {
      setBusy(false);
    }
  }

  async function declineCreate() {
    sessionStorage.setItem(promptKey(projectName), "declined");
    setPromptOpen(false);
    await saveLocal({ savedTo: "estim8r" });
    lastRun.current = fingerprint;
    setOk("Saved in the Estimates folder under this project name.");
  }

  async function saveAnotherCopy() {
    if (!canSaveProjectDocuments({ projectName })) {
      requestSave();
      return;
    }
    setBusy(true);
    try {
      const name = `${projectName} (copy ${new Date().toISOString().replace(/[:.]/g, "-")})`;
      const copyName = estimateFileNameForSave({ fileName: "", projectName: name });
      const copy = writeEstimate({
        ...estimate,
        id: makeEstimateId(),
        fileName: copyName,
        fileSize: 0,
        buildrSync: null,
        header: { ...estimate.header, projectName: name },
      });
      upsertProjectFolder({
        projectName: name, projectAddress, fileName: copy.fileName,
        fileSize: copy.fileSize, savedTo: "estim8r",
      });
      setOk(`Created a separate estimate copy named "${name}". The original remains unchanged.`);
    } catch (error) {
      setErrorStatus(error?.message || "Unable to create estimate copy.");
    } finally { setBusy(false); }
  }

  async function restoreBackupFile(event) {
    const file = event?.target?.files?.[0];
    if (!file) return;
    setBusy(true);
    setErrorStatus("");
    try {
      const parsed = JSON.parse(await file.text());
      const name = String(parsed?.header?.projectName || "").trim();
      if (!name || !Array.isArray(parsed?.lines)) {
        throw new Error("This is not a valid Estim8r estimate backup.");
      }
      const storageName = estimateFileNameForSave({ fileName: parsed.fileName || "", projectName: name });
      const restored = {
        ...parsed,
        id: parsed.id || makeEstimateId(),
        fileName: storageName,
        fileSize: Number(parsed.fileSize) || 0,
        header: { ...parsed.header, projectName: name },
      };
      // Restore locally without starting a cloud write. The user can explicitly
      // save/sync after confirming the restored estimate is correct.
      writeEstimate(restored, { skipCloud: true });
      sessionStorage.setItem(RESTORE_JOB_KEY, "/estimates/new");
      window.location.assign(`/estimates/new?file=${encodeURIComponent(storageName)}&size=${restored.fileSize}`);
    } catch (error) {
      setErrorStatus(error?.message || "Could not restore this estimate backup.");
      setBusy(false);
      if (event?.target) event.target.value = "";
    }
  }

  function requestSave() {
    writeLiveEstimateDraft(estimate);
    setStatus("Save requested…");
    if (!canSaveProjectDocuments({ projectName })) {
      setDraftName(projectName);
      setNameError(saveRequiresProjectName({ projectName }));
      setNameOpen(true);
      setErrorStatus(saveRequiresProjectName({ projectName }));
      return;
    }
    void runSave({ force: true, forceLocal: false });
  }

  function acceptName(event) {
    event?.preventDefault();
    const name = String(draftName || "").trim();
    const error = saveRequiresProjectName({ projectName: name });
    if (error) {
      setNameError(error);
      setErrorStatus(error);
      return;
    }
    setNameError("");
    setNameOpen(false);
    onProjectName?.(name);
    void runSave({ force: true, forceLocal: true, nameOverride: name });
  }

  const nameMessage = saveRequiresProjectName({ projectName });

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <button
        type="button"
        onClick={requestSave}
        disabled={busy}
        className="min-h-[48px] touch-manipulation w-fit rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-60 dark:bg-orange-500"
      >
        {busy ? "Saving…" : "Save estimate"}
      </button>
      <input ref={backupInput} type="file" accept="application/json,.json" className="hidden" onChange={restoreBackupFile} aria-label="Select an Estim8r estimate backup" />
      <button type="button" disabled={busy} onClick={() => backupInput.current?.click()} className="min-h-[44px] touch-manipulation w-fit rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-60">Restore estimate backup</button>
      <button type="button" disabled={busy} onClick={() => void saveAnotherCopy()}
        className="w-fit rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-60">
        Save another copy
      </button>
      <button type="button" disabled={busy} onClick={() => void runSave({ force: true, forceLocal: false })}
        className="w-fit rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-60">
        Send to Buildr
      </button>
      <p
        className={`text-sm ${statusKind === "error" ? "text-destructive" : "text-muted-foreground"}`}
        role={statusKind === "error" ? "alert" : "status"}
      >
        {busy
          ? "Saving…"
          : status || (nameMessage || (hasDrawing
            ? "Saves the estimate, drawings, and markup pages under this project name."
            : "Saves this estimate without drawings or takeoff."))}
      </p>
      {cloudStatus && <p role="alert" className="text-sm text-destructive">{cloudStatus}</p>}
      <AlertDialog open={nameOpen} onOpenChange={setNameOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Name this estimate</AlertDialogTitle>
            <AlertDialogDescription>
              A project name is required to save. Drawings and takeoff are optional.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <form onSubmit={acceptName} className="space-y-2">
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-muted-foreground">Project name</span>
              <input
                value={draftName}
                onChange={(e) => { setDraftName(e.target.value); setNameError(""); }}
                autoFocus
                className="w-full rounded-lg border border-input bg-background px-3 py-2.5"
                placeholder="Project name"
                aria-invalid={Boolean(nameError)}
                aria-describedby={nameError ? "estimate-save-name-error" : undefined}
              />
            </label>
            {nameError ? (
              <p id="estimate-save-name-error" className="text-sm text-destructive">{nameError}</p>
            ) : null}
          </form>
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
            <button
              type="button"
              onClick={acceptName}
              className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Save estimate
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={promptOpen} onOpenChange={setPromptOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Create this project in Buildr?</AlertDialogTitle>
            <AlertDialogDescription>
              No Buildr project matches “{projectName}” for this company.
              {hasDrawing
                ? " Create one from the Project and Customer cards and save the drawings, estimate, and markup pages on that project’s Estimate tab?"
                : " Create one from the Project and Customer cards and save this estimate on that project’s Estimate tab?"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => void declineCreate()}>Not now</AlertDialogCancel>
            <AlertDialogAction onClick={() => void acceptCreate()}>Create in Buildr</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
