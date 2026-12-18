import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";
import { authSurfaceUsedByClient } from "@/api/supabaseClient";
import { shouldReloadForAuthSurfaceRoute } from "@/lib/authSurface";

const RELOAD_GUARD_KEY = "estim8r.authSurfaceReloadGuard";

/** Reinitialize the Supabase singleton when SPA navigation crosses auth partitions. */
export default function AuthSurfaceRouteSync() {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    const storage = window.sessionStorage;
    try {
      if (storage.getItem(RELOAD_GUARD_KEY) === pathname) {
        storage.removeItem(RELOAD_GUARD_KEY);
        return;
      }
    } catch {
      /* private mode */
    }
    if (shouldReloadForAuthSurfaceRoute({
      pathname,
      hostname: window.location.hostname,
      activeSurface: authSurfaceUsedByClient,
      sessionStorage: storage,
    })) {
      try {
        storage.setItem(RELOAD_GUARD_KEY, pathname);
      } catch {
        /* private mode */
      }
      window.location.reload();
    }
  }, [pathname]);

  return null;
}