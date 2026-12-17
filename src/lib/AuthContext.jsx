import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { base44 } from "@/api/base44Client";
import { isLocalAuthFallbackEnabled, supabase } from "@/api/supabaseClient";
import { entitlementGrantsAccess, getProductEntitlement } from "@/api/entitlementRepository";
import { applyPlatformIdentity, hasPlatformAccess } from "@/lib/platformIdentity";
import { persistBuildrCompanyId } from "@/lib/buildrCompany";
import { clearBuildrFamilyAccess, hasBuildrCompanyGrant, readBuildrFamilyAccess } from "@/lib/buildrFamilyAccess";
import { localFallbackIdentity, readLocalEmailOverride } from "@/lib/ownerCursorChat";
import { describeAuthError, hasAuthCode, isSignedOutAuthError, readAuthCallbackError, waitForAuthCallbackSession } from "@/lib/authRedirect";
import { createAuthEventScheduler, createAuthRefreshCoordinator, withAuthTimeout } from "@/lib/authRefresh";
import { isDrawingPickerOpen } from "@/domain/takeoff/drawingUpload";

/** @type {React.Context<any>} */
const AuthContext = createContext(null);
const AUTH_STARTUP_TIMEOUT_MS = 15000; // Allow the Data API to return its specific pool-acquisition error.
export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings, setIsLoadingPublicSettings] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [productEntitlement, setProductEntitlement] = useState(null);
  const [hasProductAccess, setHasProductAccess] = useState(false);
  const [entitlementChecked, setEntitlementChecked] = useState(false);

  const refreshRef = useRef(null);
  if (!refreshRef.current) refreshRef.current = createAuthRefreshCoordinator();
  const identityRef = useRef(null);
  const loggingOutRef = useRef(false);

  const checkAppState = useCallback((options) => {
    if (loggingOutRef.current) return Promise.resolve({ ok: false, stale: true });
    return refreshRef.current.run(async ({ silent, isCurrent }) => {
      // A full refresh flips loading flags and ProtectedRoute unmounts /takeoff.
      // The native file picker blurs the window; a loading remount drops the selected File.
      if (isLocalAuthFallbackEnabled) {
        const search = typeof window !== "undefined" ? window.location.search : "";
        const storage = typeof window !== "undefined" ? window.sessionStorage : null;
        const email = readLocalEmailOverride(search, storage) || "local@localhost";
        setUser(applyPlatformIdentity(localFallbackIdentity(email)));
        setIsAuthenticated(true);
        setHasProductAccess(true);
        setProductEntitlement({ status: "trial" });
        setEntitlementChecked(true);
        setAuthChecked(true);
        setIsLoadingAuth(false);
        setIsLoadingPublicSettings(false);
        setAuthError(null);
        return { ok: true };
      }
      if (!silent) {
        setAuthError(null);
        setIsLoadingAuth(true);
        setEntitlementChecked(false);
      }
      try {
        if (supabase && typeof window !== "undefined") {
          const callbackError = readAuthCallbackError(window.location.search, window.location.hash);
          if (callbackError) {
            const authCallbackError = new Error(describeAuthError(callbackError, { google: true }));
            /** @type {any} */ (authCallbackError).status = 401;
            throw authCallbackError;
          }
          if (hasAuthCode(window.location.search, window.location.hash)) {
            await withAuthTimeout(
              waitForAuthCallbackSession(supabase),
              AUTH_STARTUP_TIMEOUT_MS,
              "Google sign-in did not finish establishing a session. Try Sign in with Google again.",
            );
          }
        }
        const current = await withAuthTimeout(base44.auth.me(), AUTH_STARTUP_TIMEOUT_MS, "Authentication took too long. Refresh Estim8r.");
        if (!isCurrent()) return { ok: false, stale: true };
        const identity = current.authUser?.id || current.id || current.email;
        const sameIdentity = Boolean(identity && identityRef.current?.id === identity
          && identityRef.current?.orgId === current.org_id
          && identityRef.current?.companyId === current.buildr_company_id);
        const preserveAccess = silent && sameIdentity;
        let entitlement;
        let access;
        if (hasBuildrCompanyGrant(current)) {
          const companyGrant = readBuildrFamilyAccess();
          if (companyGrant?.companyId) {
            persistBuildrCompanyId(companyGrant.companyId, current).catch(() => {});
          }
        }
        try {
          entitlement = await withAuthTimeout(getProductEntitlement(), AUTH_STARTUP_TIMEOUT_MS,
            "Product access verification took too long. Try signing in again.");
          access = entitlementGrantsAccess(entitlement)
            || hasPlatformAccess(current)
            || hasBuildrCompanyGrant(current);
        } catch (entitlementError) {
          // During rollout, missing entitlement RPC must fail closed for normal users.
          // Silent refresh keeps the current entitlement so a blip does not remount takeoff.
          if (!isCurrent()) return { ok: false, stale: true };
          if (!preserveAccess) {
            entitlement = null;
            access = hasPlatformAccess(current) || hasBuildrCompanyGrant(current);
          }
          console.error("Estim8r entitlement check failed", entitlementError);
        }
        if (!isCurrent()) return { ok: false, stale: true };
        // Publish identity and its own access together. Never carry another
        // company's entitlement over a change in authenticated account.
        identityRef.current = { id: identity, orgId: current.org_id, companyId: current.buildr_company_id };
        setUser(current);
        setIsAuthenticated(true);
        setAuthError(null);
        if (entitlement !== undefined) setProductEntitlement(entitlement);
        if (access !== undefined) setHasProductAccess(access);
        setEntitlementChecked(true);
        return { ok: true };
      } catch (error) {
        if (!isCurrent()) return { ok: false, stale: true };
        const signedOut = isSignedOutAuthError(error);
        if (silent && !signedOut) {
          console.error("Estim8r silent auth refresh failed", error);
          return { ok: false, error };
        }
        identityRef.current = null;
        setUser(null);
        setIsAuthenticated(false);
        setProductEntitlement(null);
        setHasProductAccess(false);
        setEntitlementChecked(true);
        if (!signedOut) setAuthError(error);
        return { ok: false, error: signedOut ? null : error };
      } finally {
        if (isCurrent()) {
          if (!silent) {
            setIsLoadingAuth(false);
            setIsLoadingPublicSettings(false);
          }
          setAuthChecked(true);
        }
      }
    }, { silent: Boolean(options?.silent), force: Boolean(options?.force) });
  }, []);

  useEffect(() => {
    checkAppState();
    if (!supabase) return () => refreshRef.current.invalidate();
    let lastEventIdentity = null;
    const scheduler = createAuthEventScheduler((event, userId) => {
      if (event === "SIGNED_OUT") {
        // The SDK has already confirmed the session was removed. Do not
        // wait for another network request or let a stale refresh restore it.
        refreshRef.current.invalidate();
        lastEventIdentity = null;
        identityRef.current = null;
        setUser(null);
        setIsAuthenticated(false);
        setProductEntitlement(null);
        setHasProductAccess(false);
        setEntitlementChecked(true);
        setAuthChecked(true);
        setIsLoadingAuth(false);
        setIsLoadingPublicSettings(false);
        setAuthError(null);
        clearBuildrFamilyAccess();
        return;
      }
      if (userId && userId !== identityRef.current?.id && userId !== lastEventIdentity) {
        lastEventIdentity = userId;
        checkAppState();
        return;
      }
      if (userId) lastEventIdentity = userId;
      // Keep takeoff mounted on routine token refresh/focus. Auth SDK calls
      // must occur after the event callback has returned and released its lock.
      checkAppState({ silent: true });
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => scheduler.notify(event, session?.user?.id));
    return () => {
      scheduler.dispose();
      data.subscription.unsubscribe();
      refreshRef.current.invalidate();
    };
  }, [checkAppState]);

  useEffect(() => {
    const refresh = () => {
      if (isDrawingPickerOpen()) return;
      if (document.visibilityState && document.visibilityState !== "visible") return;
      checkAppState({ silent: true });
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [checkAppState]);

  const logout = async () => {
    loggingOutRef.current = true;
    refreshRef.current.invalidate();
    identityRef.current = null;
    setUser(null);
    setIsAuthenticated(false);
    setProductEntitlement(null);
    setHasProductAccess(false);
    setIsLoadingAuth(false);
    setEntitlementChecked(true);
    setAuthChecked(true);
    setAuthError(null);
    clearBuildrFamilyAccess();
    try {
      await base44.auth.logout();
    } finally {
      loggingOutRef.current = false;
    }
  };

  return <AuthContext.Provider value={{
    user, isAuthenticated, isLoadingAuth, isLoadingPublicSettings, authError, authChecked,
    productEntitlement, hasProductAccess, entitlementChecked,
    appPublicSettings: { id: "estim8r", public_settings: { auth_required: true } },
    logout, navigateToLogin: () => { window.location.href = "/login"; },
    checkUserAuth: checkAppState, checkAppState,
  }}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const c = useContext(AuthContext);
  if (!c) throw new Error("useAuth must be used within an AuthProvider");
  return c;
};
