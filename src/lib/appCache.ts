import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Shared Supabase client + public `app_cache` table helpers.
 *
 * Lazily imports `@supabase/supabase-js` only when VITE_SUPABASE_URL and
 * VITE_SUPABASE_ANON_KEY are configured so users without Supabase don't pay
 * the SDK bundle/parse cost on initial load.
 */

const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const SUPABASE_URL = metaEnv.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = metaEnv.VITE_SUPABASE_ANON_KEY || '';

export const isAppCacheConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const globalForSupabase = globalThis as typeof globalThis & {
  __xainySupabaseClient?: SupabaseClient | null;
  __xainySupabasePromise?: Promise<SupabaseClient | null> | null;
};

export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (!isAppCacheConfigured) return null;
  if (globalForSupabase.__xainySupabaseClient) {
    return globalForSupabase.__xainySupabaseClient;
  }
  if (!globalForSupabase.__xainySupabasePromise) {
    globalForSupabase.__xainySupabasePromise = import('@supabase/supabase-js')
      .then(({ createClient }) => {
        const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          realtime: { params: { eventsPerSecond: 10 } },
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
            storageKey: 'xainy-anon-cache',
          },
        });
        globalForSupabase.__xainySupabaseClient = client;
        return client;
      })
      .catch(() => {
        globalForSupabase.__xainySupabasePromise = null;
        return null;
      });
  }
  return globalForSupabase.__xainySupabasePromise;
}

/** Read a cached JSON value. Returns null on miss, expiry, or any error. */
export async function cacheGet<T = unknown>(key: string): Promise<T | null> {
  const client = await getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await client
      .from('app_cache')
      .select('value, expires_at')
      .eq('key', key)
      .maybeSingle();
    if (error || !data) return null;
    if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) return null;
    return data.value as T;
  } catch {
    return null;
  }
}

/** Fire-and-forget cache write. Never throws, never blocks callers. */
export function cacheSet(key: string, value: unknown, ttlMs: number): void {
  if (!isAppCacheConfigured) return;
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();
  void getSupabaseClient()
    .then((client) => {
      if (!client) return;
      return client.from('app_cache').upsert({ key, value, expires_at: expiresAt });
    })
    .then(() => {})
    .catch(() => {});
}
