import { trimAuthUrl } from "./authRedirect.js";
import { isPlatformOwner } from "./platformIdentity.js";

export const AUTH_SURFACE_SESSION_KEY = "estim8r.authSurface.v1";
export const PRODUCTION_COMPANY_PWA_HOST = "estim8r.currentflowconsulting.org";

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
 * @param {any} pathname
 */
export function pathnameImpliesCompanySurface(pathname = "/") {
  const path = String(pathname || "/");
  if (pathnameImpliesPlatformSurface(path)) return false;
  if (path === "/login" || path.startsWith("/login/")) return true;
  if (path === "/register" || path.startsWith("/register/")) return true;
  if (path === "/from-buildr" || path.startsWith("/from-buildr/")) return true;
  if (path === "/forgot-password" || path === "/reset-password") return true;
  return false;
}

/**
 * @param {any} hostname
 */
export function isProductionCompanyPwaHost(hostname) {
  return String(hostname || "").trim().toLowerCase() === PRODUCTION_COMPANY_PWA_HOST;
}

/**
 * Cloud-agent / local owner workspace (not the public company PWA).
 * @param {any} hostname
 */
export function isOwnerWorkspaceHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase();
  if (!host || isProductionCompanyPwaHost(host)) return false;
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost")) return true;
  if (host.includes("cursor") || host.endsWith(".cursor.sh") || host.endsWith(".cursor.com")) return true;
  if (host.endsWith(".ngrok.io") || host.endsWith(".ngrok-free.app")) return true;
  return false;
}

/**
 * Platform sessions use sessionStorage so owner-workspace sign-in never writes company PWA localStorage.
 * @param {AuthSurface} surface
 */
export function authPersistenceForSurface(surface) {
  if (typeof globalThis.sessionStorage === "undefined" || typeof globalThis.localStorage === "undefined") {
    return undefined;
  }
  return surface === AuthSurface.PLATFORM ? globalThis.sessionStorage : globalThis.localStorage;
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
  hostname = typeof globalThis.location !== "undefined" ? globalThis.location.hostname : "",
  sessionStorage = null,
  buildTimeSurface = typeof import.meta !== "undefined" ? import.meta.env?.VITE_ESTIM8R_AUTH_SURFACE : "",
} = {}) {
  const fromBuild = normalizedBuildTimeSurface(buildTimeSurface);
  if (fromBuild === AuthSurface.PLATFORM) return AuthSurface.PLATFORM;
  if (pathnameImpliesPlatformSurface(pathname)) return AuthSurface.PLATFORM;
  if (pathnameImpliesCompanySurface(pathname)) return AuthSurface.COMPANY;
  const pinned = readPinnedAuthSurface(sessionStorage);
  if (pinned) return pinned;
  if (isOwnerWorkspaceHost(hostname)) return AuthSurface.PLATFORM;
  if (fromBuild === AuthSurface.COMPANY || isProductionCompanyPwaHost(hostname)) return AuthSurface.COMPANY;
  return AuthSurface.COMPANY;
}

/**
 * @param {Record<string, any>} options
 */
export function shouldReloadForAuthSurfaceRoute({
  pathname = "/",
  hostname = "",
  activeSurface,
  sessionStorage = null,
} = {}) {
  const needed = resolveAuthSurface({ pathname, hostname, sessionStorage });
  if (needed === activeSurface) return false;
  writePinnedAuthSurface(needed, sessionStorage);
  return true;
}

/**
 * @param {any} email
 * @param {Record<string, any>} options
 */
export function signInAuthSurfaceForEmail(email, options = {}) {
  if (isPlatformOwner(email)) return AuthSurface.PLATFORM;
  return resolveAuthSurface(options);
}

/**
 * Pin surface for this browser tab before Supabase client initialization.
 * @param {any} pathname
 * @param {Storage | null | undefined} sessionStorage
 */
export function bootstrapAuthSurfaceFromLocation({
  pathname = "/",
  hostname = "",
  sessionStorage = null,
} = {}) {
  if (readPinnedAuthSurface(sessionStorage)) return;
  if (pathnameImpliesPlatformSurface(pathname)) {
    writePinnedAuthSurface(AuthSurface.PLATFORM, sessionStorage);
    return;
  }
  if (pathnameImpliesCompanySurface(pathname)) {
    writePinnedAuthSurface(AuthSurface.COMPANY, sessionStorage);
    return;
  }
  if (isOwnerWorkspaceHost(hostname)) {
    writePinnedAuthSurface(AuthSurface.PLATFORM, sessionStorage);
  }
}

/** @deprecated Use bootstrapAuthSurfaceFromLocation */
export function bootstrapAuthSurfaceFromPath(pathname, sessionStorage) {
  bootstrapAuthSurfaceFromLocation({ pathname, sessionStorage });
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