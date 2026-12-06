import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, vi } from "vitest";

// jsdom does not implement `window.scrollTo`; provide a no-op stub so route scroll resets stay silent in tests.
window.scrollTo = () => {};

// Each test starts with empty phone storage (kept stock drafts, ticked shopping items).
afterEach(() => {
  window.localStorage.clear();
});

// Tests start with no demo account and no real Supabase project, whatever a
// developer's own .env holds, so local runs match CI and never reach the live
// database. Tests that need a client mock `getSupabaseClient`; demo tests turn
// the demo account on with `vi.stubEnv`.
beforeEach(() => {
  vi.stubEnv("VITE_DEMO_EMAIL", "");
  vi.stubEnv("VITE_DEMO_PASSWORD", "");
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "");
  vi.stubEnv("VITE_PUBLIC_APP_URL", "");
  vi.stubEnv("VITE_VAPID_PUBLIC_KEY", "");
});
