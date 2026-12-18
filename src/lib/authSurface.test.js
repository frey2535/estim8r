import {
  AuthSurface,
  AUTH_SURFACE_SESSION_KEY,
  bootstrapAuthSurfaceFromPath,
  defaultSupabaseAuthStorageKey,
  pathnameImpliesPlatformSurface,
  prepareAuthSurfaceForSignIn,
  readPinnedAuthSurface,
  resolveAuthSurface,
  supabaseAuthStorageKey,
  writePinnedAuthSurface,
} from "./authSurface.js";

function assert(cond, message) {
  if (!cond) {
    console.error("FAIL", message);
    process.exitCode = 1;
  }
}

function memStorage() {
  const map = new Map();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
  };
}

const supabaseUrl = "https://gqdxvctvufalunaaopyj.supabase.co";

assert(
  defaultSupabaseAuthStorageKey(supabaseUrl) === "sb-gqdxvctvufalunaaopyj-auth-token",
  "default supabase storage key matches SDK",
);
assert(
  supabaseAuthStorageKey(supabaseUrl, AuthSurface.PLATFORM) === "sb-gqdxvctvufalunaaopyj-auth-token-platform",
  "platform surface uses a separate storage key",
);
assert(
  supabaseAuthStorageKey(supabaseUrl, AuthSurface.COMPANY)
    === supabaseAuthStorageKey(supabaseUrl),
  "company surface keeps the default key for existing sessions",
);

assert(pathnameImpliesPlatformSurface("/login/owner"), "owner login route is platform");
assert(pathnameImpliesPlatformSurface("/admin"), "admin route is platform");
assert(!pathnameImpliesPlatformSurface("/takeoff"), "takeoff is company unless pinned");
assert(!pathnameImpliesPlatformSurface("/login"), "company login route");

const store = memStorage();
assert(resolveAuthSurface({ pathname: "/takeoff", sessionStorage: store }) === AuthSurface.COMPANY, "default company");
writePinnedAuthSurface(AuthSurface.PLATFORM, store);
assert(resolveAuthSurface({ pathname: "/takeoff", sessionStorage: store }) === AuthSurface.PLATFORM, "pinned platform wins");
assert(readPinnedAuthSurface(store) === AuthSurface.PLATFORM, "read pinned");
assert(store.getItem(AUTH_SURFACE_SESSION_KEY) === AuthSurface.PLATFORM, "session key written");

store.setItem(AUTH_SURFACE_SESSION_KEY, "");
assert(resolveAuthSurface({ pathname: "/admin", sessionStorage: store }) === AuthSurface.PLATFORM, "admin path without pin");

bootstrapAuthSurfaceFromPath("/admin", store);
writePinnedAuthSurface(AuthSurface.COMPANY, store);
bootstrapAuthSurfaceFromPath("/admin", store);
assert(readPinnedAuthSurface(store) === AuthSurface.COMPANY, "bootstrap does not override an existing pin");

let reloaded = 0;
assert(
  prepareAuthSurfaceForSignIn(AuthSurface.PLATFORM, AuthSurface.COMPANY, memStorage(), () => { reloaded += 1; }) === false,
  "surface change requests reload",
);
assert(reloaded === 1, "reload called once");
assert(
  prepareAuthSurfaceForSignIn(AuthSurface.COMPANY, AuthSurface.COMPANY, memStorage(), () => { reloaded += 1; }) === true,
  "matching surface skips reload",
);

assert(
  resolveAuthSurface({ pathname: "/", buildTimeSurface: "platform" }) === AuthSurface.PLATFORM,
  "build-time platform surface",
);

if (!process.exitCode) console.log("auth surface checks passed");