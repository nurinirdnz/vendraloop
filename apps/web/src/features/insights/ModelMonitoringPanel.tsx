import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { useLanguage } from "../../i18n/LanguageContext";
import type { PolicyMetricSummary } from "../../types/api";
import { makeMetricFormatters } from "./formatMetrics";
import { fetchDecisionMonitoring, fetchModelEvaluation } from "./insightsApi";
import { MetricList } from "./MetricList";
import { useInsightData } from "./useInsightData";

/** Shows live monitoring separately from the holdout report and simulated replay. */
export function ModelMonitoringPanel() {
  const { language, t } = useLanguage();
  const copy = t.insights;
  const evaluation = useInsightData(fetchModelEvaluation);
  const monitoring = useInsightData(fetchDecisionMonitoring);
  const format = makeMetricFormatters(language, copy.unavailable);
  const report = evaluation.status === "ready" ? evaluation.data : null;
  const runtime = monitoring.status === "ready" ? monitoring.data : null;
  // Keep the release number visible while leaving internal model names in the API.
  const version = /^v?(\d+(?:\.\d+){1,2})(?=$|[-+_])/i.exec(runtime?.model_version?.trim() ?? "")?.[1];
  const dataset = report?.provenance.tier_1_dataset ?? report?.provenance.statistical_metrics;
  const holdoutStart = report?.split_dates.test_start;
  const holdoutEnd = report?.split_dates.test_end;
  const isKaggle = !!dataset && /kaggle/i.test(dataset);

  const baselineNames = new Map([
    ["seasonal_naive_7d", copy.seasonalNaive],
    ["moving_average_7d", copy.naive],
    ["lgbm_mse_point", copy.pointModel],
    ["vendraloop_quantile_lgbm", copy.vendraloopSmart],
  ]);

  /** Maps an internal ML policy key to plain owner-facing wording (never leaks raw code names). */
  function formatPolicyName(policyKey: string): string {
    return baselineNames.get(policyKey) ?? copy.otherMethod;
  }

  /** Formats the shared holdout fields in the units returned by the API. */
  function accuracy(metrics: PolicyMetricSummary) {
    return [
      [copy.mae, format.number(metrics.mae)],
      [copy.rmse, format.number(metrics.rmse)],
      [copy.wape, format.ratio(metrics.wape)],
    ] as const;
  }

  return (
    <>
      <Card className="min-w-0 space-y-4">
        <h2 className="text-lg font-bold tracking-tight">{copy.evaluationTitle}</h2>
        {evaluation.status === "loading" && <LoadingState message={copy.loadingEvaluation} />}
        {evaluation.status === "error" && (
          <ErrorBanner message={evaluation.message} retryLabel={t.errors.retry} onRetry={evaluation.retry} />
        )}
        {report?.status === "not_trained" && <p className="text-sm text-muted">{copy.notTrained}</p>}
        {report?.status === "ready" && (
          <>
            {isKaggle && (
              <p className="rounded-md border border-primary/25 bg-primary-soft p-3 text-sm text-primary">
                {copy.kaggleHoldout}
              </p>
            )}
            {dataset && !isKaggle && (
              <p className="break-words text-sm text-muted">{copy.dataset} {dataset}</p>
            )}
            {holdoutStart && holdoutEnd && (
              <p className="break-words text-sm text-muted">
                {copy.holdoutDates} <time dateTime={holdoutStart}>{holdoutStart}</time>
                {" – "}<time dateTime={holdoutEnd}>{holdoutEnd}</time>
              </p>
            )}
            {report.model_metrics ? (
              <div className="space-y-2 rounded-lg border border-border p-3">
                <h3 className="font-semibold">VendraLoop</h3>
                <MetricList readings={[
                  ...accuracy(report.model_metrics),
                  [copy.pinballP80, format.number(report.model_metrics.pinball_p80)],
                  [copy.pinballP90, format.number(report.model_metrics.pinball_p90)],
                  [copy.coverageP80, format.ratio(report.model_metrics.empirical_coverage_p80)],
                  [copy.coverageP90, format.ratio(report.model_metrics.empirical_coverage_p90)],
                ]} />
              </div>
            ) : <p className="text-sm text-muted">{copy.noEvaluationMetrics}</p>}
            {Object.keys(report.baselines).length > 0 && (
              <div className="space-y-2">
                <h3 className="font-semibold">{copy.baselines}</h3>
                <ul className="divide-y divide-border">
                  {Object.entries(report.baselines).map(([name, metric]) => (
                    <li key={name} className="space-y-2 py-3">
                      <p className="break-words text-sm font-semibold">{formatPolicyName(name)}</p>
                      <MetricList readings={accuracy(metric)} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {report.counterfactual_replay.length > 0 && (
              <section className="space-y-2 border-t border-border pt-4" data-sample="true">
                <h3 className="font-semibold">{copy.replayTitle}</h3>
                <p className="rounded-md border border-accent/25 bg-accent-soft p-3 text-sm text-accent">
                  {copy.replayDisclaimer}
                </p>
                <ul className="divide-y divide-border">
                  {report.counterfactual_replay.map((row) => (
                    <li key={row.policy_name} className="space-y-2 py-3">
                      <p className="break-words text-sm font-semibold">{formatPolicyName(row.policy_name)}</p>
                      <MetricList readings={[
                        [copy.visits, format.number(row.visits_triggered)],
                        [copy.missedUnits, format.number(row.total_missed_units)],
                        [copy.stockoutDays, format.number(row.stockout_days)],
                        [copy.replayCost, format.money(row.simulated_total_cost_rm)],
                      ]} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </Card>
      <Card className="min-w-0 space-y-4">
        <h2 className="text-lg font-bold tracking-tight">{copy.monitoringTitle}</h2>
        {monitoring.status === "loading" && <LoadingState message={copy.loadingMonitoring} />}
        {monitoring.status === "error" && (
          <ErrorBanner message={monitoring.message} retryLabel={t.errors.retry} onRetry={monitoring.retry} />
        )}
        {runtime && (
          <>
            <p className="text-sm text-muted">
              {runtime.storage_backend === "in_memory" ? copy.memoryMonitoring : copy.supabaseMonitoring}
            </p>
            {runtime.total_predictions_logged === 0 && <p className="text-sm text-muted">{copy.noPredictions}</p>}
            <MetricList readings={[
              [copy.modelVersion, version ?? copy.unavailable],
              [copy.logged, format.number(runtime.total_predictions_logged)],
              [copy.coldStart, format.number(runtime.cold_start_predictions)],
              [copy.trainedMode, format.number(runtime.ml_predictions)],
              [copy.latency, runtime.total_predictions_logged > 0 ? format.number(runtime.avg_latency_ms) : copy.unavailable],
              [copy.actuals, format.number(runtime.actuals_backfilled_count)],
              [copy.liveMae, format.number(runtime.live_mae_units)],
              [copy.liveCoverage, format.ratio(runtime.empirical_upper_coverage_p90)],
            ]} />
          </>
        )}
      </Card>
    </>
  );
}
