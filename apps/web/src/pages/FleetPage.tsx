import { lazy, Suspense, useEffect, useState } from "react";
import { Card } from "../components/Card";
import { ErrorBanner } from "../components/ErrorBanner";
import { LoadingState } from "../components/LoadingState";
import { StatusBadge } from "../components/StatusBadge";
import { ApprovalInbox } from "../features/approvals/ApprovalInbox";
import { useAuth } from "../features/auth/useAuth";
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

type SendState =
  | { requestKey: string; status: "sending" }
  | { requestKey: string; status: "sent"; autoApproved: boolean }
  | { requestKey: string; status: "error" };

type PlanResult =
  | { requestKey: string; route: RoutePlanResponse }
  | { requestKey: string; error: unknown };

/** Displays the Shah Alam fleet preview and recalculates it when simulated stock changes. */
export function FleetPage() {
  const { language, t } = useLanguage();
  const { isConfigured, user } = useAuth();
  const [showDemo, setShowDemo] = useState(false);
  const [stockPercent, setStockPercent] = useState(FULL_STOCK_PERCENT);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<PlanResult | null>(null);
  const [sampleAudits, setSampleAudits] = useState<Record<string, DexIngestResponse>>({});
  const [approvalRefreshKey, setApprovalRefreshKey] = useState(0);
  const [sendState, setSendState] = useState<SendState | null>(null);

  const requestKey = `${stockPercent}-${retry}`;
  const current = result?.requestKey === requestKey ? result : null;
  const route = current && "route" in current ? current.route : null;
  const error = current && "error" in current ? current.error : null;
  const orderedStops = route
    ? [...route.ordered_stops].sort((first, second) => first.sequence - second.sequence)
    : [];
  const fleet = t.fleet;
  // A new slider value or retry is a different trip, so an old "sent" note no longer applies.
  const send = sendState?.requestKey === requestKey ? sendState : null;

  useEffect(() => {
    if (!showDemo) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void requestDemoRoute(stockPercent, controller.signal, sampleAudits)
        .then((nextRoute) => {
          if (controller.signal.aborted) return;
          setResult({ requestKey, route: nextRoute });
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

  /**
   * Saves the trip on screen for the signed-in owner, once, then reloads the
   * Approval Inbox. Older waiting trips are closed by the server.
   */
  async function sendForApproval(): Promise<void> {
    const sentKey = requestKey;
    setSendState({ requestKey: sentKey, status: "sending" });
    try {
      const saved = await requestDemoRoute(stockPercent, new AbortController().signal, sampleAudits, true);
      setSendState({
        requestKey: sentKey,
        status: "sent",
        autoApproved: saved.approval_evaluation.auto_approved,
      });
      setApprovalRefreshKey((value) => value + 1);
    } catch {
      setSendState({ requestKey: sentKey, status: "error" });
    }
  }

  /** Turns on the 20-machine Shah Alam demo at 50% depot stock in a single click. */
  function startHalfStockExample(): void {
    setResult(null);
    setStockPercent(MIN_STOCK_PERCENT);
    setShowDemo(true);
  }

  const errorMessage = error instanceof ApiClientError
    ? error.statusCode === 501
      ? fleet.routeUnavailable
      : language === "ms" ? error.messageMs : error.message
    : fleet.routeError;

  return (
    <div className="min-w-0 space-y-5">
      <div data-reveal="load">
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">{fleet.title}</h1>
        <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted">{fleet.subtitle}</p>
      </div>
      <section aria-labelledby="fleet-step-1" className="space-y-4" data-reveal="load">
        <h2 id="fleet-step-1" className="text-base font-bold leading-tight tracking-tight text-ink">
          {fleet.step1Heading}
        </h2>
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
          {!showDemo && (
            <button
              type="button"
              onClick={startHalfStockExample}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              data-sample="true"
            >
              {fleet.tryExample}
            </button>
          )}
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
      </section>
      {showDemo && (
        <div data-sample="true" className="flex flex-wrap gap-2" aria-label={fleet.legend} role="group">
          <StatusBadge tone="success" label={fleet.refill} />
          <StatusBadge tone="warning" label={fleet.bundled} />
          <StatusBadge tone="neutral" label={fleet.healthy} />
        </div>
      )}
      <div data-reveal="">
        <Suspense fallback={<LoadingState message={fleet.mapLoading} />}>
          <ShahAlamMap showDemo={showDemo} orderedStops={orderedStops} sampleAudits={sampleAudits} />
        </Suspense>
      </div>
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
      {showDemo && route && user && (
        <Card className="space-y-3" data-sample="true">
          <p className="max-w-prose text-sm leading-relaxed text-muted">{fleet.sendHint}</p>
          <button
            type="button"
            onClick={() => void sendForApproval()}
            disabled={send?.status === "sending" || send?.status === "sent"}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {send?.status === "sending" ? fleet.sending : fleet.sendForApproval}
          </button>
          <div aria-live="polite">
            {send?.status === "sent" && (
              <StatusBadge tone="success" label={send.autoApproved ? fleet.savedAuto : fleet.sent} />
            )}
            {send?.status === "error" && (
              <ErrorBanner
                message={fleet.sendError}
                retryLabel={t.errors.retry}
                onRetry={() => void sendForApproval()}
              />
            )}
          </div>
        </Card>
      )}
      <section aria-labelledby="fleet-step-2" className="space-y-3" data-reveal="">
        <h2 id="fleet-step-2" className="text-base font-bold leading-tight tracking-tight text-ink">
          {fleet.step2Heading}
        </h2>
        <DexUploader onParsed={refreshDemoAudit} />
      </section>
      <section aria-labelledby="fleet-step-3" className="space-y-3" data-reveal="">
        <h2 id="fleet-step-3" className="text-base font-bold leading-tight tracking-tight text-ink">
          {fleet.step3Heading}
        </h2>
        {isConfigured && !user && (
          <p className="text-sm text-muted">{fleet.guestApprovalHint}</p>
        )}
        <ApprovalInbox refreshKey={approvalRefreshKey} />
      </section>
    </div>
  );
}
