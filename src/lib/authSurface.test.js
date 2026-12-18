import {
  AuthSurface,
  AUTH_SURFACE_SESSION_KEY,
  authPersistenceForSurface,
  bootstrapAuthSurfaceFromLocation,
  defaultSupabaseAuthStorageKey,
  isOwnerWorkspaceHost,
  isProductionCompanyPwaHost,
  pathnameImpliesCompanySurface,
  pathnameImpliesPlatformSurface,
  prepareAuthSurfaceForSignIn,
  readPinnedAuthSurface,
  resolveAuthSurface,
  shouldReloadForAuthSurfaceRoute,
  signInAuthSurfaceForEmail,
  supabaseAuthStorageKey,
  writePinnedAuthSurface,
} from "./authSurface.js";
import { PLATFORM_OWNER_EMAIL } from "./platformIdentity.js";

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

bootstrapAuthSurfaceFromLocation({ pathname: "/admin", sessionStorage: store });
writePinnedAuthSurface(AuthSurface.COMPANY, store);
bootstrapAuthSurfaceFromLocation({ pathname: "/admin", sessionStorage: store });
assert(readPinnedAuthSurface(store) === AuthSurface.COMPANY, "bootstrap does not override an existing pin");

assert(isProductionCompanyPwaHost("estim8r.currentflowconsulting.org"), "production host");
assert(isOwnerWorkspaceHost("localhost"), "localhost is owner workspace");
assert(!isOwnerWorkspaceHost("estim8r.currentflowconsulting.org"), "production is not owner workspace");

const production = "estim8r.currentflowconsulting.org";
const fresh = memStorage();
bootstrapAuthSurfaceFromLocation({ pathname: "/", hostname: production, sessionStorage: fresh });
assert(readPinnedAuthSurface(fresh) == null, "production home does not pin a surface");
assert(pathnameImpliesCompanySurface("/login"), "login is company surface");
assert(
  resolveAuthSurface({
    pathname: "/login/owner",
    hostname: production,
    sessionStorage: memStorage(),
    buildTimeSurface: "company",
  }) === AuthSurface.PLATFORM,
  "owner login on company build still uses platform partition",
);

assert(
  resolveAuthSurface({ pathname: "/", hostname: "localhost", sessionStorage: memStorage() }) === AuthSurface.PLATFORM,
  "owner workspace defaults to platform",
);

assert(
  signInAuthSurfaceForEmail(PLATFORM_OWNER_EMAIL, { hostname: production, pathname: "/login" }) === AuthSurface.PLATFORM,
  "platform owner email always signs into platform partition",
);

assert(authPersistenceForSurface(AuthSurface.PLATFORM) === globalThis.sessionStorage, "platform uses sessionStorage");
assert(authPersistenceForSurface(AuthSurface.COMPANY) === globalThis.localStorage, "company uses localStorage");

const pinnedCompany = memStorage();
writePinnedAuthSurface(AuthSurface.COMPANY, pinnedCompany);
assert(
  resolveAuthSurface({ pathname: "/admin", hostname: production, sessionStorage: pinnedCompany }) === AuthSurface.PLATFORM,
  "platform routes override a company pin",
);
assert(
  shouldReloadForAuthSurfaceRoute({
    pathname: "/admin",
    hostname: production,
    activeSurface: AuthSurface.COMPANY,
    sessionStorage: memStorage(),
  }),
  "SPA navigation to admin requests reload across partitions",
);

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