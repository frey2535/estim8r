/** A dedicated, cancellable worker. Never fall back to synchronous matching
 * on the UI thread when a worker fails to start. */
export function createTakeoffWorker() {
  const worker = new Worker(new URL("./takeoffWorker.js", import.meta.url), { type: "module" });
  const pending = new Map();
  let nextId = 0;
  let closed = false;
  const close = (reason = new DOMException("Takeoff cancelled", "AbortError")) => {
    if (closed) return;
    closed = true;
    worker.terminate();
    for (const job of pending.values()) job.reject(reason);
    pending.clear();
  };
  worker.onmessage = ({ data }) => {
    const job = pending.get(data.id);
    if (!job) return;
    if (data.progress) { job.onProgress?.(data.progress); return; }
    pending.delete(data.id);
    if (data.error) job.reject(new Error(data.error));
    else job.resolve(data.result);
  };
  worker.onerror = (event) => close(new Error(event.message || "Takeoff worker failed"));
  worker.onmessageerror = () => close(new Error("Takeoff worker could not read the drawing data"));
  return {
    run(kind, payload, { onProgress, transfer = [] } = {}) {
      return new Promise((resolve, reject) => {
        if (closed) { reject(new DOMException("Takeoff cancelled", "AbortError")); return; }
        const id = ++nextId;
        pending.set(id, { resolve, reject, onProgress });
        try { worker.postMessage({ id, kind, payload }, transfer); }
        catch (error) { pending.delete(id); reject(error); }
      });
    },
    close,
  };
}
