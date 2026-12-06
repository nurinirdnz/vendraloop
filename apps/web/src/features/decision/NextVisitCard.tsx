import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Info,
  Plus,
  Search,
  Sunrise,
  type LucideIcon,
} from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge, type BadgeTone } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import type { VisitUrgency } from "../../types/api";
import { useAuth } from "../auth/useAuth";
import { machineAnchorId } from "../machines/MachineList";
import { getStockAge } from "../machines/stockAge";
import { loadMachinePlans, type MachineVisit } from "./loadMachinePlans";
import { formatVisitDate, localDateString, pickUrgentItems, type ActionReason } from "./nextVisit";
import { groupVisits, MS_PER_DAY, VISIT_SOON_DAYS, type GroupedVisit } from "./visitGroups";

/** The day tabs on Home, in order. */
type DayTab = "today" | "tomorrow" | "soon" | "fine";
const DAY_TABS: DayTab[] = ["today", "tomorrow", "soon", "fine"];
const DAY_TAB_ICON: Record<DayTab, LucideIcon> = {
  today: CalendarClock,
  tomorrow: Sunrise,
  soon: CalendarDays,
  fine: CheckCircle2,
};

type UrgencyLabelKey = "urgencyCritical" | "urgencyHigh" | "urgencyModerate" | "urgencyLow";

/** Badge colour and label key per urgency (the label text always goes with the colour). */
const URGENCY_BADGE: Record<VisitUrgency, { tone: BadgeTone; labelKey: UrgencyLabelKey }> = {
  critical: { tone: "warning", labelKey: "urgencyCritical" },
  high: { tone: "warning", labelKey: "urgencyHigh" },
  moderate: { tone: "neutral", labelKey: "urgencyModerate" },
  low: { tone: "success", labelKey: "urgencyLow" },
};

/**
 * Home "Next visit" card for signed-in owners. Machines are grouped by the day
 * of their next visit: Today, Tomorrow and In 2–3 days, each machine a short
 * row (name, reasons, what to bring, RM cost) that opens to its full plan
 * (refill first, slots that sold out early, problems to fix); the rest sit in
 * a closed "All good for now" list. Renders nothing for guests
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
  /** Tab the owner picked; null = the first day that has machines. */
  const [pickedTab, setPickedTab] = useState<DayTab | null>(null);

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
   * When to visit, cost, refill first, sold out early, stale stock and problems
   * for one machine. `showDate` is off inside a day group, whose heading already
   * says the day.
   */
  const renderPlanDetails = ({ machine, plan, issues }: MachineVisit, showDate = true) => {
    const urgentItems = pickUrgentItems(plan.slot_decisions);
    const soldOutEarly = plan.slot_decisions
      .filter((decision) => decision.censoring_adjusted)
      .map((decision) => decision.product_name);
    const badge = URGENCY_BADGE[plan.visit_urgency];
    const stockAge = getStockAge(machine.stock_checked_at);
    return (
      <>
        {showDate && (
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="font-display text-3xl font-bold leading-tight tracking-tight text-ink">
              {formatVisitDate(plan.next_best_visit_date, locale, dateLabels)}
            </p>
            <StatusBadge tone={badge.tone} label={copy[badge.labelKey]} />
          </div>
        )}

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
                <li key={item.sku_code} className="flex flex-wrap justify-between gap-x-3 text-sm text-ink">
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
          <p className="mt-3 max-w-prose text-xs leading-relaxed text-muted">{copy.starterNote}</p>
        )}
      </>
    );
  };

  /** Machine name and place, as the heading of a plan. */
  const renderMachineName = (machine: MachineVisit["machine"]) => (
    <>
      <p className="text-sm font-semibold text-ink">{machine.name}</p>
      {machine.location_name && <p className="text-xs text-muted">{machine.location_name}</p>}
    </>
  );

  /**
   * One machine's full plan, the usual way: a tappable row with the reasons it
   * needs the owner (opens it on Machines), or just its name when it needs
   * nothing, then the plan. `showDate` shows the visit day and urgency badge.
   */
  const renderPlanCard = ({ visit, reasons }: GroupedVisit, showDate: boolean) => (
    <li key={visit.machine.id} className="rounded-lg bg-canvas p-4">
      {reasons.length > 0 ? (
        <Link
          to={`/machines#${machineAnchorId(visit.machine.id)}`}
          aria-label={`${formatText(copy.openMachine, { machine: visit.machine.name })}: ${reasons
            .map(describeReason)
            .join(", ")}`}
          className="-m-1 flex min-h-11 items-center gap-3 rounded-md bg-accent-soft p-3 text-ink transition-colors duration-150 hover:bg-accent-soft/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{visit.machine.name}</span>
            <span className="block text-sm text-muted">{reasons.map(describeReason).join(" · ")}</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        </Link>
      ) : (
        renderMachineName(visit.machine)
      )}
      {renderPlanDetails(visit, showDate)}
    </li>
  );

  /**
   * The one machine of a single-machine owner: its full plan, no groups. When it
   * needs the owner today, a tappable row with the reasons leads; otherwise a
   * calm "nothing today" line.
   */
  const renderSingle = (row: GroupedVisit, isToday: boolean) => (
    <section aria-labelledby="action-today-title">
      <h3 id="action-today-title" className="text-base font-bold text-ink">
        {copy.actionTodayTitle}
      </h3>
      <div className="mt-2 rounded-lg bg-canvas p-4">
        {isToday && row.reasons.length > 0 ? (
          <Link
            to={`/machines#${machineAnchorId(row.visit.machine.id)}`}
            aria-label={`${formatText(copy.openMachine, { machine: row.visit.machine.name })}: ${row.reasons
              .map(describeReason)
              .join(", ")}`}
            className="-m-1 flex min-h-11 items-center gap-3 rounded-md bg-accent-soft p-3 text-ink transition-colors duration-150 hover:bg-accent-soft/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{row.visit.machine.name}</span>
              <span className="block text-sm text-muted">{row.reasons.map(describeReason).join(" · ")}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
          </Link>
        ) : (
          <>
            <p className="mb-3 flex items-center gap-2 text-sm text-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              {copy.actionTodayNone}
            </p>
            {renderMachineName(row.visit.machine)}
          </>
        )}
        {renderPlanDetails(row.visit)}
      </div>
    </section>
  );

  /**
   * The plans by day of the next visit, as tabs across the top: Today,
   * Tomorrow, In 2–3 days and All good, each with its count. The open tab shows
   * its machines' full plans the usual way (All good: name and next visit
   * date). It opens on the first day that has machines. One machine only: its
   * full plan, no tabs.
   */
  const renderGroups = (rows: MachineVisit[]) => {
    const now = new Date();
    const soonEnd = localDateString(new Date(now.getTime() + VISIT_SOON_DAYS * MS_PER_DAY));
    const groups = groupVisits(rows, now, soonEnd);

    if (rows.length === 1) {
      const only = groups.today[0] ?? groups.tomorrow[0] ?? groups.soon[0] ?? { visit: rows[0], reasons: [] };
      return renderSingle(only, groups.today.length === 1);
    }

    const counts: Record<DayTab, number> = {
      today: groups.today.length,
      tomorrow: groups.tomorrow.length,
      soon: groups.soon.length,
      fine: groups.fine.length,
    };
    const labels: Record<DayTab, string> = {
      today: copy.today,
      tomorrow: copy.tomorrow,
      soon: copy.soonTitle,
      fine: copy.fineTab,
    };
    const active = pickedTab ?? DAY_TABS.find((tab) => counts[tab] > 0) ?? "today";

    const selectTab = (tab: DayTab): void => {
      setPickedTab(tab);
      document.getElementById(`day-tab-${tab}`)?.focus();
    };
    const handleKey = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
      const last = DAY_TABS.length - 1;
      const target =
        event.key === "ArrowRight" ? DAY_TABS[index === last ? 0 : index + 1]
        : event.key === "ArrowLeft" ? DAY_TABS[index === 0 ? last : index - 1]
        : event.key === "Home" ? DAY_TABS[0]
        : event.key === "End" ? DAY_TABS[last]
        : null;
      if (!target) return;
      event.preventDefault();
      selectTab(target);
    };

    const planList = (list: GroupedVisit[], showDate: boolean) => (
      <ul className="space-y-3">{list.map((row) => renderPlanCard(row, showDate))}</ul>
    );
    const emptyLine = (text: string) => (
      <p className="flex items-center gap-2 text-sm text-success">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        {text}
      </p>
    );

    const panels: Record<DayTab, ReactNode> = {
      today: groups.today.length > 0 ? planList(groups.today, false) : emptyLine(copy.actionTodayNone),
      tomorrow: groups.tomorrow.length > 0 ? planList(groups.tomorrow, false) : emptyLine(copy.noneTomorrow),
      soon: groups.soon.length > 0 ? planList(groups.soon, true) : emptyLine(copy.noneSoon),
      fine: groups.fine.length > 0 ? (
        <>
          <p className="text-xs text-muted">{copy.fineHint}</p>
          <ul className="mt-2 divide-y divide-border rounded-lg border border-border px-4">
            {groups.fine.map(({ machine, plan }) => (
              <li key={machine.id} className="flex flex-wrap items-center justify-between gap-x-3 py-2 text-sm">
                <span className="min-w-0 text-ink">{machine.name}</span>
                <span className="tabular-nums text-muted">
                  {formatText(copy.nextOn, {
                    date: formatVisitDate(plan.next_best_visit_date, locale, dateLabels),
                  })}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-muted">{copy.noneFine}</p>
      ),
    };

    return (
      <div>
        <div
          role="tablist"
          aria-label={copy.dayTabsLabel}
          className="grid grid-cols-4 rounded-xl border border-border bg-surface px-1 sm:flex sm:gap-1 sm:px-2"
        >
          {DAY_TABS.map((tab, index) => {
            const Icon = DAY_TAB_ICON[tab];
            const isActive = tab === active;
            return (
              <button
                key={tab}
                id={`day-tab-${tab}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`day-panel-${tab}`}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setPickedTab(tab)}
                onKeyDown={(event) => handleKey(event, index)}
                className={cn(
                  // Phone: four equal tabs, label above the count. Wider screens: one row with icons.
                  "-mb-px flex min-h-12 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 border-b-2 px-1 py-2 text-center text-xs leading-tight font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:shrink-0 sm:flex-row sm:gap-2 sm:px-3 sm:py-0 sm:text-sm",
                  isActive ? "border-primary text-primary" : "border-transparent text-muted hover:text-ink",
                )}
              >
                <Icon className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
                {labels[tab]}
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-bold tabular-nums",
                    isActive ? "bg-primary-soft text-primary" : "bg-slate-100 text-muted",
                  )}
                >
                  <span className="sr-only">: </span>
                  {counts[tab]}
                </span>
              </button>
            );
          })}
        </div>

        {DAY_TABS.map((tab) => (
          <div
            key={tab}
            role="tabpanel"
            id={`day-panel-${tab}`}
            aria-labelledby={`day-tab-${tab}`}
            hidden={tab !== active}
            className="mt-4"
          >
            {panels[tab]}
          </div>
        ))}
      </div>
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
        {renderGroups(visits)}
        <Link
          to="/how-it-works"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t.howItWorks.fromNextVisit}
        </Link>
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
