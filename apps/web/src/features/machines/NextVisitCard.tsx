import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarClock, Plus } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge, type BadgeTone } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { fetchDecisionRecommendation } from "../../lib/api";
import { formatText } from "../../lib/format";
import {
  listOpenHealthIssues,
  listOwnerMachines,
  type HealthIssueRow,
  type MachineWithSlots,
} from "../../lib/supabase";
import type { MachineDecisionSignal, VisitUrgency } from "../../types/api";
import { useAuth } from "../auth/useAuth";
import { buildDecisionRequest, formatVisitDate, pickUrgentItems } from "./nextVisit";

/** One machine's live plan: its stock forecast plus problems still open. */
interface MachineVisit {
  machine: MachineWithSlots;
  plan: MachineDecisionSignal;
  issues: HealthIssueRow[];
}

/** Badge colour and label key per urgency (the label text always goes with the colour). */
const URGENCY_BADGE: Record<
  VisitUrgency,
  { tone: BadgeTone; labelKey: "urgencyCritical" | "urgencyHigh" | "urgencyModerate" | "urgencyLow" }
> = {
  critical: { tone: "warning", labelKey: "urgencyCritical" },
  high: { tone: "warning", labelKey: "urgencyHigh" },
  moderate: { tone: "neutral", labelKey: "urgencyModerate" },
  low: { tone: "success", labelKey: "urgencyLow" },
};

/**
 * Loads every machine the owner has (RLS), asks the server for each machine's
 * next visit, and fetches its open problems. Results are sorted so the machine
 * that needs a visit first is on top.
 */
async function loadMachineVisits(ownerId: string): Promise<MachineVisit[]> {
  const machines = await listOwnerMachines();
  const visits = await Promise.all(
    machines
      .filter((machine) => machine.slots.length > 0)
      .map(async (machine) => {
        const [plan, issues] = await Promise.all([
          fetchDecisionRecommendation(buildDecisionRequest(machine, ownerId)),
          listOpenHealthIssues(machine.id),
        ]);
        return { machine, plan, issues };
      }),
  );
  return visits.sort((first, second) =>
    first.plan.next_best_visit_date.localeCompare(second.plan.next_best_visit_date),
  );
}

/**
 * Home "Next visit" card for signed-in owners. Shows when to visit each machine,
 * what to bring (top items + RM cost), and problems to fix on that visit.
 * Renders nothing for guests or when Supabase is not set up (the account card
 * covers those cases).
 */
export function NextVisitCard() {
  const { language, t } = useLanguage();
  const { isConfigured, isLoading: isAuthLoading, user } = useAuth();
  const userId = user?.id ?? null;
  const copy = t.nextVisit;

  const [visits, setVisits] = useState<MachineVisit[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!userId) {
      setVisits(null);
      return;
    }
    let active = true;
    setLoadError(false);
    loadMachineVisits(userId)
      .then((rows) => {
        if (active) setVisits(rows);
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
      <ul className="space-y-4">
        {visits.map(({ machine, plan, issues }) => {
          const urgentItems = pickUrgentItems(plan.slot_decisions);
          return (
            <li key={machine.id} className="rounded-lg border border-border p-4">
              <p className="text-sm font-semibold text-ink">{machine.name}</p>
              {machine.location_name && (
                <p className="text-xs text-muted">{machine.location_name}</p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="font-display text-2xl font-bold leading-tight tracking-tight text-ink">
                  {formatVisitDate(plan.next_best_visit_date, locale, dateLabels)}
                </p>
                <StatusBadge
                  tone={URGENCY_BADGE[plan.visit_urgency].tone}
                  label={copy[URGENCY_BADGE[plan.visit_urgency].labelKey]}
                />
              </div>

              <p className="mt-2 text-sm leading-relaxed text-ink">
                {plan.total_recommended_units > 0
                  ? formatText(copy.bringSummary, {
                      units: plan.total_recommended_units,
                      cost: plan.estimated_restock_cost_rm.toFixed(2),
                    })
                  : copy.enoughStock}
              </p>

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
