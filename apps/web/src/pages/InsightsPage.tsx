import { Info, LogIn } from "lucide-react";
import { Link } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";
import { LoadingState } from "../components/LoadingState";
import { useAuth } from "../features/auth/useAuth";
import { OwnerInsights } from "../features/insights/OwnerInsights";
import { useLanguage } from "../i18n/LanguageContext";

/**
 * Insights: only the owner's own saved data (this week vs last, daily sales,
 * what needs attention, best and slow sellers, sales per machine). Sample,
 * simulated and public test data live on "How VendraLoop works", linked at
 * the bottom, so they are never mixed with the owner's numbers.
 * Signed-in owners only (the demo account included); guests get a sign-in card.
 */
export function InsightsPage() {
  const { t } = useLanguage();
  const { isConfigured, isLoading, user } = useAuth();

  return (
    <div className="min-w-0 space-y-5">
      <div data-reveal="load">
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">
          {t.insights.title}
        </h1>
        <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted">
          {t.insights.subtitle}
        </p>
      </div>
      {isConfigured && isLoading ? (
        <LoadingState message={t.auth.checking} />
      ) : !user ? (
        <EmptyState
          icon={LogIn}
          title={t.insights.signInTitle}
          description={t.insights.signInDescription}
          actionLabel={t.insights.signInAction}
          actionTo="/login"
        />
      ) : (
      <div className="space-y-5" data-reveal-group="">
        <div data-reveal="load">
          <OwnerInsights />
        </div>
        <p data-reveal="" className="text-sm">
          <Link
            to="/how-it-works"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t.howItWorks.fromInsights}
          </Link>
        </p>
      </div>
      )}
    </div>
  );
}
