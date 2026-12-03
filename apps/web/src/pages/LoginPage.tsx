import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { Card } from "../components/Card";
import { LoadingState } from "../components/LoadingState";
import { StatusBadge } from "../components/StatusBadge";
import { AuthForm, type AuthMode } from "../features/auth/AuthForm";
import { useAuth } from "../features/auth/useAuth";
import { useLanguage } from "../i18n/LanguageContext";

/** Where to go after signing in: the page that sent the owner here, else Machines. */
function getRedirectTarget(state: unknown): string {
  if (state && typeof state === "object" && "from" in state) {
    const from = (state as { from: unknown }).from;
    if (typeof from === "string" && from.startsWith("/") && from !== "/login") {
      return from;
    }
  }
  return "/machines";
}

/**
 * Dedicated sign-in / create-account page at `/login`.
 * `/login?mode=signup` opens the Create account tab. Signed-in owners are sent
 * straight on to their machines (or the page they came from).
 */
export function LoginPage() {
  const { t } = useLanguage();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { isConfigured, isLoading, user } = useAuth();
  const initialMode: AuthMode = searchParams.get("mode") === "signup" ? "signUp" : "signIn";

  if (user) {
    return <Navigate to={getRedirectTarget(location.state)} replace />;
  }

  return (
    <div className="mx-auto w-full max-w-md space-y-5">
      <div data-reveal="load">
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">
          {t.login.title}
        </h1>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted">{t.login.intro}</p>
      </div>

      <div data-reveal="load">
        <Card>
        {!isConfigured ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
              <StatusBadge tone="neutral" label={t.auth.statusUnconfigured} />
            </div>
            <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted">
              {t.auth.unconfiguredNote}
            </p>
          </>
        ) : isLoading ? (
          <LoadingState message={t.auth.checking} />
        ) : (
          // `key` resets the form when the mode in the address changes.
          <AuthForm key={initialMode} initialMode={initialMode} />
        )}
      </Card>
      </div>

      <p className="text-sm text-muted">
        {t.login.sampleHint}{" "}
        <Link
          to="/"
          className="font-medium text-primary underline underline-offset-2 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t.login.sampleLink}
        </Link>
      </p>
    </div>
  );
}
