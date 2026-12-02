import { lazy, Suspense, useEffect, useState } from "react";
import { Card } from "../components/Card";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingState } from "../components/LoadingState";
import { StatusBadge } from "../components/StatusBadge";
import { ApprovalInbox } from "../features/approvals/ApprovalInbox";
import { DexUploader } from "../features/dex/DexUploader";
import { DEMO_MACHINES } from "../features/fleet/demoFleet";
import { RouteSummaryPanel } from "../features/fleet/RouteSummaryPanel";
import { FULL_STOCK_PERCENT, MIN_STOCK_PERCENT, requestDemoRoute } from "../features/fleet/routePlan";
import { useLanguage } from "../i18n/LanguageContext";
import { ApiClientError } from "../lib/api";
import type { DexIngestResponse, RoutePlanResponse } from "../types/api";

const PLAN_DELAY_MS = 250;
const ShahAlamMap = lazy(() =>
  import("../features/fleet/ShahAlamMap").then((module) => ({ default: module.ShahAlamMap })),
);

type PlanResult =
  | { requestKey: string; route: RoutePlanResponse }
  | { requestKey: string; error: unknown };

/** Displays the Shah Alam fleet preview and recalculates it when simulated stock changes. */
export function FleetPage() {
  const { language, t } = useLanguage();
  const [showDemo, setShowDemo] = useState(false);
  const [stockPercent, setStockPercent] = useState(FULL_STOCK_PERCENT);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<PlanResult | null>(null);
  const [sampleAudits, setSampleAudits] = useState<Record<string, DexIngestResponse>>({});
  const [approvalRefreshKey, setApprovalRefreshKey] = useState(0);

  const requestKey = `${stockPercent}-${retry}`;
  const current = result?.requestKey === requestKey ? result : null;
  const route = current && "route" in current ? current.route : null;
  const error = current && "error" in current ? current.error : null;
  const orderedStops = route
    ? [...route.ordered_stops].sort((first, second) => first.sequence - second.sequence)
    : [];
  const fleet = t.fleet;

  useEffect(() => {
    if (!showDemo) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void requestDemoRoute(stockPercent, controller.signal, sampleAudits)
        .then((nextRoute) => {
          if (controller.signal.aborted) return;
          setResult({ requestKey, route: nextRoute });
          setApprovalRefreshKey((value) => value + 1);
        })
        .catch((nextError: unknown) => {
          if (!controller.signal.aborted) setResult({ requestKey, error: nextError });
        });
    }, PLAN_DELAY_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [requestKey, showDemo, stockPercent, sampleAudits]);

  /** Updates a matching simulated marker and requests a fresh plan from the API. */
  function refreshDemoAudit(report: DexIngestResponse, sample: boolean): void {
    const code = report.machine_code.trim().toUpperCase();
    if (!sample || !DEMO_MACHINES.some((machine) => machine.machine_id === code)) return;

    setSampleAudits((previous) => ({ ...previous, [code]: report }));
    setShowDemo(true);
    setRetry((value) => value + 1);
  }

  const errorMessage = error instanceof ApiClientError
    ? error.statusCode === 501
      ? fleet.routeUnavailable
      : language === "ms" ? error.messageMs : error.message
    : fleet.routeError;

  return (
    <div className="min-w-0 space-y-5">
      <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">{fleet.title}</h1>
      <Card className="space-y-4" data-sample="true">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label htmlFor="fleet-demo" className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold">
            <input
              id="fleet-demo"
              type="checkbox"
              checked={showDemo}
              onChange={(event) => {
                setResult(null);
                setStockPercent(FULL_STOCK_PERCENT);
                setShowDemo(event.currentTarget.checked);
              }}
              className="h-5 w-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              data-sample="true"
            />
            {fleet.demoToggle}
          </label>
          <StatusBadge tone="neutral" label={fleet.sampleBadge} />
        </div>
        {showDemo && (
          <div className="space-y-2 border-t border-border pt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <label htmlFor="depot-stock" className="text-sm font-semibold">{fleet.stockSlider}</label>
              <output htmlFor="depot-stock" className="text-sm font-semibold tabular-nums" aria-live="off">
                {stockPercent}%
              </output>
            </div>
            <input
              id="depot-stock"
              type="range"
              min={MIN_STOCK_PERCENT}
              max={FULL_STOCK_PERCENT}
              value={stockPercent}
              aria-valuetext={`${stockPercent}%`}
              onChange={(event) => setStockPercent(event.currentTarget.valueAsNumber)}
              className="h-8 w-full cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              data-sample="true"
            />
          </div>
        )}
      </Card>
      {showDemo && (
        <div data-sample="true" className="flex flex-wrap gap-2" aria-label={fleet.legend} role="group">
          <StatusBadge tone="success" label={fleet.refill} />
          <StatusBadge tone="warning" label={fleet.bundled} />
          <StatusBadge tone="neutral" label={fleet.healthy} />
        </div>
      )}
      <Suspense fallback={<LoadingState message={fleet.mapLoading} />}>
        <ShahAlamMap showDemo={showDemo} orderedStops={orderedStops} sampleAudits={sampleAudits} />
      </Suspense>
      {!showDemo && <p className="text-sm text-muted">{fleet.demoHint}</p>}
      {showDemo && !current && <LoadingState message={fleet.routeLoading} />}
      {showDemo && current && "error" in current && (
        <ErrorBanner
          message={errorMessage}
          retryLabel={t.errors.retry}
          onRetry={() => setRetry((value) => value + 1)}
        />
      )}
      {showDemo && route && <RouteSummaryPanel route={route} orderedStops={orderedStops} />}
      <DexUploader onParsed={refreshDemoAudit} />
      <ApprovalInbox refreshKey={approvalRefreshKey} />
    </div>
  );
}
