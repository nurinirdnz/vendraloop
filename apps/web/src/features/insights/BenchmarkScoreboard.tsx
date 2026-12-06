import { useId } from "react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { useLanguage } from "../../i18n/LanguageContext";
import { makeMetricFormatters } from "./formatMetrics";
import { fetchFleetBenchmark } from "./insightsApi";
import { MetricList } from "./MetricList";
import { useInsightData } from "./useInsightData";

/** Compares API-supplied fleet strategies in a mobile-friendly simulated benchmark table. */
export function BenchmarkScoreboard() {
  const { language, t } = useLanguage();
  const titleId = useId();
  const copy = t.insights;
  const benchmark = useInsightData(fetchFleetBenchmark);
  const result = benchmark.status === "ready" ? benchmark.data : null;
  const format = makeMetricFormatters(language, copy.unavailable);
  const strategyLabels = new Map([
    ["fixed_3day", copy.benchmarkFixedSchedule],
    ["basic_30pct", copy.benchmarkLowStockAlerts],
    ["separate_refill_repair", copy.benchmarkSeparateTrips],
    ["vendraloop_combined", copy.benchmarkCombinedTrips],
    // Older replies included the display name without the stable key.
    ["Fixed 3-Day Schedule", copy.benchmarkFixedSchedule],
    ["Basic 30% Alerts", copy.benchmarkLowStockAlerts],
    ["Separate Refill & Repair", copy.benchmarkSeparateTrips],
    ["VendraLoop Combined Plan", copy.benchmarkCombinedTrips],
  ]);

  return (
    <Card className="min-w-0 space-y-4" data-sample="true">
      <h2 id={titleId} className="text-lg font-bold tracking-tight">{copy.benchmarkTitle}</h2>
      <div className="space-y-1 rounded-lg border border-accent/25 bg-accent-soft p-3 text-sm text-accent">
        <p className="font-semibold">{copy.benchmarkDisclaimer}</p>
        {result && <p className="break-words">{language === "ms" ? result.disclaimer_ms : result.disclaimer_en}</p>}
      </div>
      {benchmark.status === "loading" && <LoadingState message={copy.loadingBenchmark} />}
      {benchmark.status === "error" && (
        <ErrorBanner message={benchmark.message} retryLabel={t.errors.retry} onRetry={benchmark.retry} />
      )}
      {result && result.policies.length === 0 && <p className="text-sm text-muted">{copy.noBenchmark}</p>}
      {result && result.policies.length > 0 && (
        <table aria-labelledby={titleId} className="w-full table-fixed text-left text-sm">
          <thead className="border-b border-border bg-canvas">
            <tr>
              <th scope="col" className="w-[28%] break-words px-2 py-2">{copy.policy}</th>
              <th scope="col" className="break-words px-2 py-2">{copy.policyResults}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {result.policies.map((row) => {
              const key = "policy_key" in row && typeof row.policy_key === "string" ? row.policy_key : row.policy_name;
              return (
                <tr key={key}>
                  <th scope="row" className="break-words px-2 py-3 align-top font-semibold">{strategyLabels.get(key) ?? copy.otherMethod}</th>
                  <td className="min-w-0 px-2 py-3 align-top">
                    <MetricList readings={[
                      [copy.visits, format.number(row.visits)],
                      [copy.distance, format.number(row.total_distance_km)],
                      [copy.missedSales, format.money(row.missed_sales_rm)],
                      [copy.repairs, format.number(row.emergency_repairs)],
                      [copy.totalCost, format.money(row.total_cost_rm)],
                      [copy.automated, format.ratio(row.automated_tasks_pct / 100)],
                    ]} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}
