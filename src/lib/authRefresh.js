// Keep Supabase calls outside the SDK's auth event callback. The SDK can
// hold its session lock while dispatching this event.
export function createAuthEventScheduler(refresh) {
  let timer;
  let latestEvent;
  return {
    notify(event, userId) {
      if (event === "INITIAL_SESSION") return;
      latestEvent = { event, userId };
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        refresh(latestEvent.event, latestEvent.userId);
      }, 0);
    },
    dispose() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}

// A late request must never overwrite a newer verified identity or sign-out.
// Background refreshes join an active request instead of piling up on focus.
export function createAuthRefreshCoordinator() {
  let active = null;
  let revision = 0;
  return {
    run(task, { silent = false, force = false } = {}) {
      if (silent && active && !force) return active.promise;
      const id = ++revision;
      const effectiveSilent = silent && (!active || active.silent);
      const entry = { silent: effectiveSilent, promise: null };
      active = entry;
      const isCurrent = () => revision === id;
      entry.promise = Promise.resolve()
        .then(() => isCurrent() ? task({ silent: effectiveSilent, isCurrent }) : { ok: false, stale: true })
        .finally(() => {
          if (isCurrent()) active = null;
        });
      return entry.promise;
    },
    invalidate() {
      revision += 1;
      active = null;
    },
  };
}

export function withAuthTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
