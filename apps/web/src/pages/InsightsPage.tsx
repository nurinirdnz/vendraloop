import { lazy, Suspense } from "react";
import { ChevronDown, LogIn } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { LoadingState } from "../components/LoadingState";
import { useAuth } from "../features/auth/useAuth";
import { BenchmarkScoreboard } from "../features/insights/BenchmarkScoreboard";
import { ModelMonitoringPanel } from "../features/insights/ModelMonitoringPanel";
import { useLanguage } from "../i18n/LanguageContext";

const ForecastComparisonChart = lazy(() => import("../features/insights/ForecastComparisonChart").then(
  (module) => ({ default: module.ForecastComparisonChart }),
));

/**
 * Insights, business first: the daily sales chart, then the restocking and
 * fleet comparison, and last the forecast accuracy panel inside a closed
 * "More details" section (technical checks stay out of the owner's way).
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
          <Suspense fallback={<LoadingState message={t.insights.loadingForecast} />}>
            <ForecastComparisonChart />
          </Suspense>
        </div>
        <div data-reveal="">
          <BenchmarkScoreboard />
        </div>
        <details data-reveal="" className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block text-base font-bold leading-tight tracking-tight text-ink">
                {t.insights.advancedTitle}
              </span>
              <span className="mt-1 block max-w-prose text-sm leading-relaxed text-muted">
                {t.insights.advancedHint}
              </span>
            </span>
            <ChevronDown
              className="h-5 w-5 shrink-0 text-muted"
              aria-hidden="true"
            />
          </summary>
          <div className="pt-4">
            <ModelMonitoringPanel />
          </div>
        </details>
      </div>
      )}
    </div>
  );
}
