/**
 * Typed frontend environment configuration.
 * Only public browser-safe variables (`VITE_*`) are read here.
 */
export interface FrontendEnv {
  apiBaseUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  isSupabaseConfigured: boolean;
}

const DEFAULT_API_BASE_URL = "http://localhost:8000";

/**
 * Reads and normalises runtime Vite environment variables.
 */
export function getFrontendEnv(): FrontendEnv {
  const rawApi = (import.meta.env.VITE_API_BASE_URL ?? DEFAULT_API_BASE_URL).trim();
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
  const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

  return {
    apiBaseUrl: rawApi.replace(/\/+$/, ""),
    supabaseUrl,
    supabaseAnonKey,
    isSupabaseConfigured: Boolean(supabaseUrl && supabaseAnonKey),
  };
}
