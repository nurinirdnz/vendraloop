import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { LogIn, LogOut, ShieldCheck, UserPlus } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import { getSupabaseClient } from "../../lib/supabase";
import { isDemoUser } from "./demoAccount";
import { useAuth } from "./useAuth";

/**
 * Owner account card on Home: local preview notice when Supabase is not set up,
 * Sign in / Create account buttons (to `/login`) when signed out, and account
 * actions when signed in.
 */
export function AuthStatusCard() {
  const { t } = useLanguage();
  const { isConfigured, isLoading, user } = useAuth();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  const handleSignOut = async (): Promise<void> => {
    const client = getSupabaseClient();
    if (!client) {
      return;
    }
    setIsSigningOut(true);
    setSignOutError("");
    try {
      // The shared demo account signs out on this device only, so other judges stay in.
      const { error } = await client.auth.signOut(isDemoUser(user) ? { scope: "local" } : undefined);
      if (error) {
        setSignOutError(t.auth.signOutError);
      }
    } catch {
      setSignOutError(t.auth.signOutError);
    } finally {
      setIsSigningOut(false);
    }
  };

  const header = (badge: ReactNode) => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2.5">
        <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
        <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">{t.auth.title}</h2>
      </div>
      {badge}
    </div>
  );

  if (!isConfigured) {
    return (
      <Card>
        {header(<StatusBadge tone="neutral" label={t.auth.statusUnconfigured} />)}
        <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted">
          {t.auth.unconfiguredNote}
        </p>
      </Card>
    );
  }

  if (isLoading) {
    return (
      <Card>
        {header(null)}
        <div className="mt-3">
          <LoadingState message={t.auth.checking} />
        </div>
      </Card>
    );
  }

  if (!user) {
    return (
      <Card>
        {header(null)}
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted">{t.auth.intro}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            to="/login"
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            {t.auth.signInTab}
          </Link>
          <Link
            to="/login?mode=signup"
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            {t.auth.signUpTab}
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      {header(<StatusBadge tone="success" label={t.auth.signedInBadge} />)}
      <p className="mt-3 break-all text-sm leading-relaxed text-ink">
        {formatText(t.auth.signedInAs, { email: user.email ?? "" })}
      </p>
      {signOutError && (
        <div className="mt-3">
          <ErrorBanner message={signOutError} />
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <Link
          to="/machines"
          className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t.auth.goToMachines}
        </Link>
        <button
          type="button"
          onClick={() => void handleSignOut()}
          disabled={isSigningOut}
          className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          {isSigningOut ? t.auth.signingOut : t.auth.signOut}
        </button>
      </div>
    </Card>
  );
}
