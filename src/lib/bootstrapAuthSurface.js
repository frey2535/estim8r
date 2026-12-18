import { bootstrapAuthSurfaceFromLocation } from "@/lib/authSurface";

if (typeof window !== "undefined") {
  bootstrapAuthSurfaceFromLocation({
    pathname: window.location.pathname,
    hostname: window.location.hostname,
    sessionStorage: window.sessionStorage,
  });
}