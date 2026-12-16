// Cloud writes are optimistic, and a revision conflict is not retryable.
export function isEstimateRevisionConflict(error) {
  const code = String(error?.code || error?.status || "");
  const message = String(error?.message || error || "");
  return code === "PT409" || code === "409" ||
    (code === "40001" && /estimate changed on another device/i.test(message)) ||
    /estimate changed on another device/i.test(message);
}

export function isCloudPoolUnavailable(error) {
  const code = String(error?.code || error?.status || "");
  return ["PGRST003", "503", "504"].includes(code) ||
    /timed out acquiring connection|connection pool|gateway timeout/i.test(String(error?.message || error || ""));
}

// Compare JSON semantically, since Postgres JSONB may reorder object keys.
export function equivalentEstimatePayload(a, b) {
  const canonical = (value) => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined)
        .map(key => [key, canonical(value[key])]));
    }
    return value;
  };
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

export function createCloudSaveGuard(now = Date.now) {
  const active = new Set();
  const conflicts = new Set();
  let unavailableUntil = 0;
  return {
    canQueue(id) { return !conflicts.has(id) && now() >= unavailableUntil; },
    isActive(id) { return active.has(id); },
    start(id) {
      if (!this.canQueue(id) || active.has(id)) return false;
      active.add(id);
      return true;
    },
    finish(id) { active.delete(id); },
    conflict(id) { conflicts.add(id); },
    unavailable() { unavailableUntil = Math.max(unavailableUntil, now() + 30000); },
    reconcile(id) { conflicts.delete(id); },
  };
}
