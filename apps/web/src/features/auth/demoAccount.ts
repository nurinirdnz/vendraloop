import type { User } from "@supabase/supabase-js";
import { getFrontendEnv } from "../../lib/env";
import { useAuth } from "./useAuth";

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
