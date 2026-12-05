import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronRight, Plus, Search } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge, type BadgeTone } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import type { VisitUrgency } from "../../types/api";
import { useAuth } from "../auth/useAuth";
import { machineAnchorId } from "../machines/MachineList";
import { getStockAge } from "../machines/stockAge";
import { loadMachinePlans, type MachineVisit } from "./loadMachinePlans";
import { actionReasonsToday, formatVisitDate, pickUrgentItems, type ActionReason } from "./nextVisit";

type UrgencyLabelKey = "urgencyCritical" | "urgencyHigh" | "urgencyModerate" | "urgencyLow";

/** Badge colour and label key per urgency (the label text always goes with the colour). */
const URGENCY_BADGE: Record<VisitUrgency, { tone: BadgeTone; labelKey: UrgencyLabelKey }> = {
  critical: { tone: "warning", labelKey: "urgencyCritical" },
  high: { tone: "warning", labelKey: "urgencyHigh" },
  moderate: { tone: "neutral", labelKey: "urgencyModerate" },
  low: { tone: "success", labelKey: "urgencyLow" },
};

/**
 * Home "Next visit" card for signed-in owners. Shows when to visit each machine,
 * the RM restock cost and expected profit, what to refill first, slots that
 * sold out early, and problems to fix on that visit. Renders nothing for guests
 * or when Supabase is not set up (the sample preview and account card cover those).
 * Reloads every time Home opens, so a stock update on Machines shows straight away.
 */
export function NextVisitCard() {
  const { language, t } = useLanguage();
  const { isConfigured, isLoading: isAuthLoading, user } = useAuth();
  const userId = user?.id ?? null;
  const copy = t.nextVisit;

  const [visits, setVisits] = useState<MachineVisit[] | null>(null);
  const [failedMachines, setFailedMachines] = useState<string[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!userId) {
      setVisits(null);
      return;
    }
    let active = true;
    setLoadError(false);
    loadMachinePlans(userId)
      .then((result) => {
        if (!active) return;
        setVisits(result.visits);
        setFailedMachines(result.failedMachines);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, [userId, reloadKey]);

  if (!isConfigured || (!isAuthLoading && !user)) {
    return null;
  }

  const reload = (): void => {
    setVisits(null);
    setReloadKey((key) => key + 1);
  };

  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const dateLabels = { today: copy.today, tomorrow: copy.tomorrow };

  /** Plain words for one reason, e.g. "Empty slots: 2" or "Problem: Warm fridge". */
  const describeReason = (reason: ActionReason): string => {
    switch (reason.kind) {
      case "empty":
        return formatText(copy.reasonEmpty, { count: reason.count });
      case "almostEmpty":
        return formatText(copy.reasonAlmostEmpty, { count: reason.count });
      case "problem":
        return formatText(copy.reasonProblem, {
          issues: reason.issueTypes.map((type) => t.issues[type]).join(", "),
        });
      case "restockDue":
        return copy.reasonRestockDue;
      case "staleStock":
        return formatText(copy.reasonStaleStock, { days: reason.days });
    }
  };

  /**
   * "Needs action today" summary: one tappable row per machine that needs the
   * owner today, with the reasons in plain words. Tapping opens that machine
   * on the Machines page. Shows a calm "nothing today" line otherwise.
   */
  const renderActionToday = (rows: MachineVisit[]) => {
    const now = new Date();
    const needingAction = rows
      .map((visit) => ({
        machine: visit.machine,
        reasons: actionReasonsToday(
          visit.plan,
          visit.issues.map((issue) => issue.issue_type),
          now,
          visit.machine.stock_checked_at,
        ),
      }))
      .filter((row) => row.reasons.length > 0);

    return (
      <section aria-labelledby="action-today-title" className="rounded-lg border border-border p-4">
        <h3 id="action-today-title" className="text-sm font-bold text-ink">
          {copy.actionTodayTitle}
        </h3>
        {needingAction.length === 0 ? (
          <p className="mt-2 flex items-center gap-2 text-sm text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {copy.actionTodayNone}
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {needingAction.map(({ machine, reasons }) => (
              <li key={machine.id}>
                <Link
                  to={`/machines#${machineAnchorId(machine.id)}`}
                  aria-label={`${formatText(copy.openMachine, { machine: machine.name })}: ${reasons
                    .map(describeReason)
                    .join(", ")}`}
                  className="flex min-h-11 items-center gap-3 rounded-md bg-accent-soft p-3 text-ink transition-colors duration-150 hover:bg-accent-soft/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{machine.name}</span>
                    <span className="block text-sm text-muted">
                      {reasons.map(describeReason).join(" · ")}
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  };

  const renderBody = () => {
    if (loadError) {
      return <ErrorBanner message={copy.loadError} retryLabel={t.errors.retry} onRetry={reload} />;
    }
    if (isAuthLoading || visits === null) {
      return <LoadingState message={copy.loading} />;
    }
    if (visits.length === 0) {
      return (
        <div>
          <p className="max-w-prose text-sm leading-relaxed text-muted">{copy.noMachines}</p>
          <Link
            to="/machines"
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {copy.addMachine}
          </Link>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        {failedMachines.length > 0 && (
          <ErrorBanner
            message={formatText(copy.partialError, { machines: failedMachines.join(", ") })}
            retryLabel={t.errors.retry}
            onRetry={reload}
          />
        )}
        {renderActionToday(visits)}
        <ul className="space-y-4">
          {visits.map(({ machine, plan, issues }) => {
            const urgentItems = pickUrgentItems(plan.slot_decisions);
            const soldOutEarly = plan.slot_decisions
              .filter((decision) => decision.censoring_adjusted)
              .map((decision) => decision.product_name);
            const badge = URGENCY_BADGE[plan.visit_urgency];
            const stockAge = getStockAge(machine.stock_checked_at);
            return (
              <li key={machine.id} className="rounded-lg bg-canvas p-4">
                <p className="text-sm font-semibold text-ink">{machine.name}</p>
                {machine.location_name && (
                  <p className="text-xs text-muted">{machine.location_name}</p>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                  <p className="font-display text-3xl font-bold leading-tight tracking-tight text-ink">
                    {formatVisitDate(plan.next_best_visit_date, locale, dateLabels)}
                  </p>
                  <StatusBadge tone={badge.tone} label={copy[badge.labelKey]} />
                </div>

                {plan.total_recommended_units > 0 ? (
                  <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-muted">{copy.itemsLabel}</dt>
                      <dd className="mt-0.5 text-base font-bold tabular-nums text-ink">
                        {plan.total_recommended_units}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted">{copy.costLabel}</dt>
                      <dd className="mt-0.5 text-base font-bold tabular-nums text-ink">
                        RM {plan.estimated_restock_cost_rm.toFixed(2)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted">{copy.profitLabel}</dt>
                      <dd className="mt-0.5 text-base font-bold tabular-nums text-primary">
                        RM {plan.estimated_gross_profit_rm.toFixed(2)}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-2 text-sm leading-relaxed text-ink">{copy.enoughStock}</p>
                )}

                {urgentItems.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-semibold text-muted">{copy.refillFirst}</p>
                    <ul className="mt-1 space-y-1">
                      {urgentItems.map((item) => (
                        <li
                          key={item.sku_code}
                          className="flex flex-wrap justify-between gap-x-3 text-sm text-ink"
                        >
                          <span>{item.product_name}</span>
                          <span className="font-semibold tabular-nums">
                            {formatText(copy.bringItem, { qty: item.recommended_restock_qty })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {soldOutEarly.length > 0 && (
                  <p className="mt-3 flex items-start gap-2 rounded-md border border-primary/25 bg-primary-soft p-2.5 text-sm text-ink">
                    <Search className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>
                      <span className="font-semibold">{copy.soldOutTitle}</span>{" "}
                      {formatText(copy.soldOutBody, { products: soldOutEarly.join(", ") })}
                    </span>
                  </p>
                )}

                {stockAge?.isStale && (
                  <p className="mt-3 flex items-start gap-2 rounded-md bg-accent-soft p-2.5 text-sm text-ink">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                    <span>{formatText(copy.staleNote, { days: stockAge.daysAgo })}</span>
                  </p>
                )}

                {issues.length > 0 && (
                  <p className="mt-3 flex items-start gap-2 rounded-md bg-accent-soft p-2.5 text-sm text-ink">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                    <span>
                      {formatText(copy.fixOnVisit, {
                        issues: issues.map((issue) => t.issues[issue.issue_type]).join(", "),
                      })}
                    </span>
                  </p>
                )}

                {plan.inference_mode !== "calibrated_quantile_lgbm" && (
                  <p className="mt-3 max-w-prose text-xs leading-relaxed text-muted">
                    {copy.starterNote}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <CalendarClock className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">{copy.title}</h2>
        </div>
        {visits && visits.length > 0 && (
          <Link
            to="/machines"
            className="rounded-md text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {copy.updateStock}
          </Link>
        )}
      </div>
      <div className="mt-4" aria-live="polite">
        {renderBody()}
      </div>
    </Card>
  );
}
