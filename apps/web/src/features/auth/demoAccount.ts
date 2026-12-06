import type { User } from "@supabase/supabase-js";
import { getFrontendEnv } from "../../lib/env";
import { getSupabaseClient } from "../../lib/supabase";
import { useAuth } from "./useAuth";

/** True when `user` is the shared demo account (compared by email, case ignored). */
export function isDemoUser(user: User | null): boolean {
  const { demoEmail, isDemoConfigured } = getFrontendEnv();
  return Boolean(isDemoConfigured && user?.email && user.email.toLowerCase() === demoEmail);
}

/**
 * True while the shared demo account is signed in. The demo is view only:
 * screens use this to swap save buttons for a short note, and the database
 * refuses every change to the demo account's data as well.
 */
export function useIsDemoUser(): boolean {
  const { user } = useAuth();
  return isDemoUser(user);
}


/**
 * Moves every date of the shared demo forward to today (database function
 * `refresh_demo_data`, which only the demo account may run), so "5 hours ago"
 * stays "5 hours ago" however long ago the sample was made. Stock, items and
 * statuses are not changed. Throws when it could not be done.
 */
export async function refreshDemoData(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Supabase is not configured");
  const { error } = await client.rpc("refresh_demo_data");
  if (error) throw new Error(error.message);
}
