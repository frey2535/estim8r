import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";
import { authSurfaceUsedByClient } from "@/api/supabaseClient";
import { shouldReloadForAuthSurfaceRoute } from "@/lib/authSurface";

/** Reinitialize the Supabase singleton when SPA navigation crosses auth partitions. */
export default function AuthSurfaceRouteSync() {
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    if (shouldReloadForAuthSurfaceRoute({
      pathname,
      hostname: window.location.hostname,
      activeSurface: authSurfaceUsedByClient,
      sessionStorage: window.sessionStorage,
    })) {
      window.location.reload();
    }
  }, [pathname]);

  return null;
}