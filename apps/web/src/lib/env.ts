/**
 * Typed frontend environment configuration.
 * Only public browser-safe variables (`VITE_*`) are read here.
 */
export interface FrontendEnv {
  apiBaseUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  isSupabaseConfigured: boolean;
  /**
   * Shared demo account for judges ("Try a demo"). Not a secret: anyone who
   * taps the button signs in to it, so it must only ever hold sample data.
   */
  demoEmail: string;
  demoPassword: string;
  /** True when both demo account values are set. */
  isDemoConfigured: boolean;
  /** Public web address put in QR stickers, without a trailing slash; "" when not set. */
  publicAppUrl: string;
  /** Public VAPID key for phone alerts; "" turns phone alerts off in the app. */
  vapidPublicKey: string;
}

const DEFAULT_API_BASE_URL = "http://localhost:8000";

/**
 * Reads and normalises runtime Vite environment variables.
 */
export function getFrontendEnv(): FrontendEnv {
  const rawApi = (import.meta.env.VITE_API_BASE_URL ?? DEFAULT_API_BASE_URL).trim();
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
  const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();
  const demoEmail = (import.meta.env.VITE_DEMO_EMAIL ?? "").trim().toLowerCase();
  const demoPassword = import.meta.env.VITE_DEMO_PASSWORD ?? "";
  const publicAppUrl = (import.meta.env.VITE_PUBLIC_APP_URL ?? "").trim().replace(/\/+$/, "");
  const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY ?? "").trim();

  return {
    apiBaseUrl: rawApi.replace(/\/+$/, ""),
    supabaseUrl,
    supabaseAnonKey,
    isSupabaseConfigured: Boolean(supabaseUrl && supabaseAnonKey),
    demoEmail,
    demoPassword,
    isDemoConfigured: Boolean(demoEmail && demoPassword),
    publicAppUrl,
    vapidPublicKey,
  };
}
