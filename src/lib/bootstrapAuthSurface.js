import { bootstrapAuthSurfaceFromPath } from "@/lib/authSurface";

if (typeof window !== "undefined") {
  bootstrapAuthSurfaceFromPath(window.location.pathname, window.sessionStorage);
}