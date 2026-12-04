export async function protectLocalEstimate(estimate) {
  const payload = JSON.stringify(estimate);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  const key = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
  const db = await new Promise((resolve,reject) => {
    const request = indexedDB.open("estim8r-local-recovery",1);
    request.onupgradeneeded = () => request.result.createObjectStore("snapshots",{keyPath:"key"});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Recovery database is blocked"));
  });
  try {
    await new Promise((resolve,reject) => {
      const tx = db.transaction("snapshots","readwrite");
      tx.objectStore("snapshots").put({key,payload,createdAt:new Date().toISOString()});
      tx.oncomplete = () => resolve(undefined);
      tx.onabort = tx.onerror = () => reject(tx.error || new Error("Recovery write failed"));
    });
  } finally { db.close(); }
}
