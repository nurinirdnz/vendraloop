import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getFrontendEnv } from "./env";

let cachedClient: SupabaseClient | null = null;

/**
 * Returns the browser Supabase client when public keys are configured, or null
 * during unconfigured local previews so the app starts cleanly without secrets.
 */
export function getSupabaseClient(): SupabaseClient | null {
  const env = getFrontendEnv();
  if (!env.isSupabaseConfigured) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return cachedClient;
}
