import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { getSupabaseClient } from "../../lib/supabase";

export interface AuthState {
  /** False when Supabase keys are missing (local preview mode). */
  isConfigured: boolean;
  /** True while the saved session is being restored on page load. */
  isLoading: boolean;
  session: Session | null;
  user: User | null;
}

/**
 * Tracks the signed-in Supabase owner and updates on sign-in, sign-out and
 * token refresh. Safe to call from any component; no provider is required.
 */
export function useAuth(): AuthState {
  const client = getSupabaseClient();
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(client !== null);

  useEffect(() => {
    if (!client) {
      return;
    }
    let active = true;

    client.auth
      .getSession()
      .then(({ data }) => {
        if (active) {
          setSession(data.session);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    const { data } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (active) {
        setSession(nextSession);
        setIsLoading(false);
      }
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [client]);

  return {
    isConfigured: client !== null,
    isLoading,
    session,
    user: session?.user ?? null,
  };
}
