import { lazy, Suspense } from "react";
import { LoadingState } from "../components/LoadingState";
import { BenchmarkScoreboard } from "../features/insights/BenchmarkScoreboard";
import { ModelMonitoringPanel } from "../features/insights/ModelMonitoringPanel";
import { useLanguage } from "../i18n/LanguageContext";

const ForecastComparisonChart = lazy(() => import("../features/insights/ForecastComparisonChart").then(
  (module) => ({ default: module.ForecastComparisonChart }),
));

/** Loads the forecast, model and fleet panels on the existing Insights route. */
export function InsightsPage() {
  const { t } = useLanguage();

  return (
    <div className="min-w-0 space-y-5">
      <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">
        {t.insights.title}
      </h1>
      <Suspense fallback={<LoadingState message={t.insights.loadingForecast} />}>
        <ForecastComparisonChart />
      </Suspense>
      <ModelMonitoringPanel />
      <BenchmarkScoreboard />
    </div>
  );
}
