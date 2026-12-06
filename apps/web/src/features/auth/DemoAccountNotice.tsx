import { useState } from "react";
import { CalendarClock, Info, LogOut } from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import { getSupabaseClient } from "../../lib/supabase";
import { isDemoUser, refreshDemoData } from "./demoAccount";
import { useAuth } from "./useAuth";

/**
 * Slim note at the top of every page while the shared demo account is signed
 * in: says the data is sample data and the demo is view only, with a
 * "Bring dates up to today" button (moves the sample's dates forward, then
 * reloads the page so every screen shows them) and a "Leave demo" button.
 * Sign-out is local, so other judges stay signed in.
 * If sign-out fails it shows the same message as the Sign out button.
 * Renders nothing for real owners and guests.
 */
export function DemoAccountNotice() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const [isLeaving, setIsLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");

  if (!isDemoUser(user)) {
    return null;
  }

  const handleLeave = async (): Promise<void> => {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setIsLeaving(true);
    setLeaveError("");
    try {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) {
        setLeaveError(t.auth.signOutError);
      }
    } catch {
      setLeaveError(t.auth.signOutError);
    } finally {
      setIsLeaving(false);
    }
  };

  const handleRefresh = async (): Promise<void> => {
    setIsRefreshing(true);
    setRefreshError("");
    try {
      await refreshDemoData();
      // Every page loads its own data, so a reload shows the new dates everywhere.
      window.location.reload();
    } catch {
      setRefreshError(t.demoAccount.refreshError);
      setIsRefreshing(false);
    }
  };

  return (
    <div
      data-sample="true"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"
    >
      <p className="flex max-w-prose items-start gap-2 leading-relaxed">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        {t.demoAccount.notice}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={isRefreshing}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-amber-300 bg-surface px-3 text-sm font-semibold text-amber-950 transition-colors duration-150 hover:bg-amber-100 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <CalendarClock className="h-4 w-4" aria-hidden="true" />
          {isRefreshing ? t.demoAccount.refreshing : t.demoAccount.refresh}
        </button>
        <button
          type="button"
          onClick={() => void handleLeave()}
          disabled={isLeaving}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-amber-300 bg-surface px-3 text-sm font-semibold text-amber-950 transition-colors duration-150 hover:bg-amber-100 disabled:cursor-wait disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          {isLeaving ? t.demoAccount.leaving : t.demoAccount.leave}
        </button>
      </div>
      {refreshError && (
        <div className="w-full">
          <ErrorBanner message={refreshError} />
        </div>
      )}
      {leaveError && (
        <div className="w-full">
          <ErrorBanner message={leaveError} />
        </div>
      )}
    </div>
  );
}
