import type { User } from "@supabase/supabase-js";
import { getFrontendEnv } from "../../lib/env";
import { getSupabaseClient } from "../../lib/supabase";
import { useAuth } from "./useAuth";

/** Result of tapping "Try a demo": signed in, or a reason it did not work. */
export type DemoSignInResult = "ok" | "notConfigured" | "failed";

/**
 * Signs this device in to the shared demo account (`VITE_DEMO_EMAIL` /
 * `VITE_DEMO_PASSWORD`), which already holds sample machines. `useAuth` then
 * sees the new session, so every page shows the demo data. Never throws.
 */
export async function signInToDemo(): Promise<DemoSignInResult> {
  const env = getFrontendEnv();
  const client = getSupabaseClient();
  if (!env.isDemoConfigured || !client) {
    return "notConfigured";
  }
  try {
    const { error } = await client.auth.signInWithPassword({
      email: env.demoEmail,
      password: env.demoPassword,
    });
    return error ? "failed" : "ok";
  } catch {
    return "failed";
  }
}

/** True when `user` is the shared demo account (compared by email, case ignored). */
export function isDemoUser(user: User | null): boolean {
  const { demoEmail, isDemoConfigured } = getFrontendEnv();
  return Boolean(isDemoConfigured && user?.email && user.email.toLowerCase() === demoEmail);
}

/**
 * True while the shared demo account is signed in. Screens use it to hide
 * actions one visitor could use to break the demo for the next one (removing
 * machines or items, changing the password). The database still allows them.
 */
export function useIsDemoUser(): boolean {
  const { user } = useAuth();
  return isDemoUser(user);
}
