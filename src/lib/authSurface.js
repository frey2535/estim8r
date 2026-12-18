import { trimAuthUrl } from "./authRedirect.js";

export const AUTH_SURFACE_SESSION_KEY = "estim8r.authSurface.v1";

/** @typedef {"company" | "platform"} AuthSurface */

export const AuthSurface = {
  COMPANY: "company",
  PLATFORM: "platform",
};

/**
 * @param {any} value
 * @returns {value is AuthSurface}
 */
export function isAuthSurface(value) {
  return value === AuthSurface.COMPANY || value === AuthSurface.PLATFORM;
}

/**
 * Default Supabase auth storage key (matches @supabase/supabase-js).
 * @param {any} supabaseUrl
 */
export function defaultSupabaseAuthStorageKey(supabaseUrl) {
  const hostname = trimAuthUrl(supabaseUrl).replace(/^https?:\/\//, "").split("/")[0].split(".")[0];
  return `sb-${hostname}-auth-token`;
}

/**
 * @param {any} supabaseUrl
 * @param {AuthSurface} surface
 */
export function supabaseAuthStorageKey(supabaseUrl, surface = AuthSurface.COMPANY) {
  const base = defaultSupabaseAuthStorageKey(supabaseUrl);
  return surface === AuthSurface.PLATFORM ? `${base}-platform` : base;
}

/**
 * @param {any} pathname
 */
export function pathnameImpliesPlatformSurface(pathname = "/") {
  const path = String(pathname || "/");
  return path.startsWith("/login/owner") || path === "/admin" || path.startsWith("/admin/");
}

/**
 * @param {any} buildTimeSurface
 */
function normalizedBuildTimeSurface(buildTimeSurface) {
  const raw = String(buildTimeSurface || "").trim().toLowerCase();
  if (raw === AuthSurface.PLATFORM) return AuthSurface.PLATFORM;
  if (raw === AuthSurface.COMPANY) return AuthSurface.COMPANY;
  return null;
}

/**
 * @param {Storage | null | undefined} sessionStorage
 */
export function readPinnedAuthSurface(sessionStorage) {
  if (!sessionStorage) return null;
  try {
    const value = sessionStorage.getItem(AUTH_SURFACE_SESSION_KEY);
    return isAuthSurface(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * @param {AuthSurface} surface
 * @param {Storage | null | undefined} sessionStorage
 */
export function writePinnedAuthSurface(surface, sessionStorage) {
  if (!sessionStorage || !isAuthSurface(surface)) return;
  try {
    sessionStorage.setItem(AUTH_SURFACE_SESSION_KEY, surface);
  } catch {
    /* private mode */
  }
}

/**
 * @param {Record<string, any>} options
 * @returns {AuthSurface}
 */
export function resolveAuthSurface({
  pathname = "/",
  sessionStorage = null,
  buildTimeSurface = typeof import.meta !== "undefined" ? import.meta.env?.VITE_ESTIM8R_AUTH_SURFACE : "",
} = {}) {
  const fromBuild = normalizedBuildTimeSurface(buildTimeSurface);
  if (fromBuild) return fromBuild;
  const pinned = readPinnedAuthSurface(sessionStorage);
  if (pinned) return pinned;
  if (pathnameImpliesPlatformSurface(pathname)) return AuthSurface.PLATFORM;
  return AuthSurface.COMPANY;
}

/**
 * Pin surface for this browser tab before Supabase client initialization.
 * @param {any} pathname
 * @param {Storage | null | undefined} sessionStorage
 */
export function bootstrapAuthSurfaceFromPath(pathname, sessionStorage) {
  if (readPinnedAuthSurface(sessionStorage)) return;
  if (!pathnameImpliesPlatformSurface(pathname)) return;
  writePinnedAuthSurface(AuthSurface.PLATFORM, sessionStorage);
}

/**
 * Ensure sign-in uses the expected surface. Reloads once when the Supabase client
 * was created with a different partition (module singleton).
 * @param {AuthSurface} expected
 * @param {AuthSurface} activeSurface
 * @param {Storage | null | undefined} sessionStorage
 * @param {any} reload
 * @returns {boolean}
 */
export function prepareAuthSurfaceForSignIn(
  expected,
  activeSurface,
  sessionStorage,
  reload = globalThis.location?.reload?.bind(globalThis.location),
) {
  if (!isAuthSurface(expected)) expected = AuthSurface.COMPANY;
  writePinnedAuthSurface(expected, sessionStorage);
  if (activeSurface !== expected && typeof reload === "function") {
    reload();
    return false;
  }
  return true;
}