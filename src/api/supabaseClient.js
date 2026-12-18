import { createClient } from '@supabase/supabase-js';
import { trimAuthUrl } from '@/lib/authRedirect';
import {
  AuthSurface,
  authPersistenceForSurface,
  prepareAuthSurfaceForSignIn as prepareAuthSurfacePartition,
  resolveAuthSurface,
  supabaseAuthStorageKey,
} from '@/lib/authSurface';

const supabaseUrl = trimAuthUrl(import.meta.env.VITE_SUPABASE_URL);
const supabaseAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

function isLocalDevelopmentHost() {
  if (import.meta.env.DEV) return true;
  if (typeof window === 'undefined') return false;
  const hostname = window.location.hostname;
  return hostname === 'localhost'
    || hostname === '127.0.0.1'
    || hostname === '::1'
    || hostname.endsWith('.localhost');
}

export const isLocalAuthFallbackEnabled = !isSupabaseConfigured && isLocalDevelopmentHost();
export const isProductionAuthMisconfigured = !isSupabaseConfigured && !isLocalAuthFallbackEnabled;

const activeAuthSurface = typeof window !== 'undefined'
  ? resolveAuthSurface({
    pathname: window.location.pathname,
    hostname: window.location.hostname,
    sessionStorage: window.sessionStorage,
  })
  : resolveAuthSurface();

export const authSurfaceUsedByClient = activeAuthSurface;

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
        storageKey: supabaseAuthStorageKey(supabaseUrl, activeAuthSurface),
        storage: authPersistenceForSurface(activeAuthSurface),
      },
    })
  : null;

/** @param {import('@/lib/authSurface').AuthSurface} [expected]
 * @returns {boolean}
 */
export function prepareAuthSurfaceForSignIn(expected = AuthSurface.COMPANY) {
  return prepareAuthSurfacePartition(
    expected,
    activeAuthSurface,
    typeof window !== 'undefined' ? window.sessionStorage : null,
  );
}

export function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  return supabase;
}
