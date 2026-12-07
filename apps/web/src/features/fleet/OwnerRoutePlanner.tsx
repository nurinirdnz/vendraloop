import { useEffect, useState } from "react";
import { Navigation, Package, Route as RouteIcon, Wrench } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import type { TranslationDictionary } from "../../i18n/en";
import { formatText } from "../../lib/format";
import type { MachineWithSlots } from "../../lib/supabase";
import { planMachines } from "../decision/loadMachinePlans";
import { buildOwnerRoute, listOpenProblems, type OpenProblem, type OwnerRouteStop, type PlannedRestock } from "./ownerRoute";
import { buildWazeUrl } from "./routePlan";

type ProblemsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; problems: OpenProblem[]; plans: PlannedRestock | undefined };

/**
 * Loads the same restock plans as Home and the Restock list, keyed by machine.
 * Resolves to undefined (never throws) so the route still shows, with
 * fill-to-full amounts, when the plans cannot be loaded.
 */
async function loadPlannedRestock(
  ownerId: string | undefined,
  machines: readonly MachineWithSlots[],
): Promise<PlannedRestock | undefined> {
  if (!ownerId) return undefined;
  try {
    const { visits } = await planMachines(ownerId, machines);
    return new Map(visits.map((visit) => [visit.machine.id, visit.plan.slot_decisions] as const));
  } catch {
    return undefined;
  }
}

/** Plain name of one open problem, in the current language. */
function problemLabel(problem: OpenProblem, t: TranslationDictionary): string {
  if (problem.kind === "issue" && problem.issueType) return t.issues[problem.issueType];
  if (problem.kind === "report" && problem.reportCategory) return t.customerReport[problem.reportCategory];
  return t.issues.other;
}

/** What the owner does at a stop, as a badge word and tone. */
function stopAction(stop: OwnerRouteStop, t: TranslationDictionary): { label: string; tone: "success" | "warning" } {
  const refill = stop.refill.length > 0;
  const repair = stop.problems.length > 0;
  if (refill && repair) return { label: t.fleet.bundled, tone: "warning" };
  if (repair) return { label: t.fleet.repair, tone: "warning" };
  return { label: t.fleet.refill, tone: "success" };
}

/**
 * "Today's route" for a signed-in owner (the demo account included), built from
 * their own machines: Low/Empty slots, open repair problems and open customer
 * problem reports. Most urgent machine first, then the nearest next. Each stop
 * lists what to bring (the restock plan's amounts, the same as Home and the
 * Restock list) and what to fix, with a Waze link. Nothing is saved.
 */
export function OwnerRoutePlanner({ machines, ownerId }: {
  machines: readonly MachineWithSlots[];
  /** Signed-in owner; without it the route falls back to filling Low/Empty slots to full. */
  ownerId?: string;
}) {
  const { language, t } = useLanguage();
  const fleet = t.fleet;
  const [state, setState] = useState<ProblemsState>({ status: "loading" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    Promise.all([listOpenProblems(), loadPlannedRestock(ownerId, machines)])
      .then(([problems, plans]) => {
        if (active) setState({ status: "ready", problems, plans });
      })
      .catch(() => {
        if (active) setState({ status: "error" });
      });
    return () => {
      active = false;
    };
    // `machines` is replaced on every Fleet refresh and pin save, so the
    // problems and the restock plan reload once per refresh, from the stock shown.
  }, [reload, ownerId, machines]);

  const km = new Intl.NumberFormat(language === "ms" ? "ms-MY" : "en-MY", { maximumFractionDigits: 1 });

  const renderBody = () => {
    if (state.status === "loading") return <LoadingState message={fleet.routeLoading} />;
    if (state.status === "error") {
      return <ErrorBanner message={fleet.routeError} retryLabel={t.errors.retry} onRetry={() => setReload((value) => value + 1)} />;
    }
    const route = buildOwnerRoute(machines, state.problems, state.plans);
    return (
      <>
        {route.stops.length === 0 ? (
          route.unpinnedNeedingVisit === 0 && <p className="text-sm text-muted">{fleet.routeEmpty}</p>
        ) : (
          <>
            <p className="text-sm font-semibold text-ink">
              {formatText(fleet.routeSummaryLine, { stops: route.stops.length, km: km.format(route.totalKm) })}
            </p>
            <p className="max-w-prose text-xs leading-relaxed text-muted">
              {fleet.routeKmNote}
              {route.stops.some((stop) => stop.refill.length > 0 && !stop.fillToFull) && ` ${fleet.routeAmountsNote}`}
            </p>
            <ol className="divide-y divide-border border-y border-border">
              {route.stops.map((stop) => {
                const action = stopAction(stop, t);
                return (
                  <li key={stop.machineId} className="flex min-w-0 gap-3 py-3">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary">
                      {stop.sequence}
                    </span>
                    <div className="min-w-0 flex-1 space-y-2">
                      <div>
                        <p className="wrap-anywhere text-sm font-semibold text-ink">
                          {stop.name} · {stop.machineCode}
                        </p>
                        <p className="wrap-anywhere text-xs text-muted">
                          {stop.locationName}
                          {" · "}
                          {stop.sequence === 1 ? fleet.routeFirst : formatText(fleet.routeLegKm, { km: km.format(stop.legKm) })}
                        </p>
                      </div>
                      <StatusBadge tone={action.tone} label={action.label} />
                      {stop.refill.length > 0 && (
                        <p className="flex items-start gap-1.5 text-sm text-ink">
                          <Package className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                          <span className="min-w-0 wrap-anywhere">
                            <span className="font-medium">{fleet.bring}:</span>{" "}
                            {stop.refill.map((item) => `${item.productName} × ${item.items}`).join(", ")}
                          </span>
                        </p>
                      )}
                      {stop.fillToFull && <p className="max-w-prose text-xs leading-relaxed text-muted">{fleet.routeFillToFull}</p>}
                      {stop.problems.length > 0 && (
                        <p className="flex items-start gap-1.5 text-sm text-ink">
                          <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                          <span className="min-w-0 wrap-anywhere">
                            <span className="font-medium">{fleet.fix}:</span>{" "}
                            {stop.problems.map((problem) => problemLabel(problem, t)).join(", ")}
                          </span>
                        </p>
                      )}
                      <a
                        href={buildWazeUrl(stop.lat, stop.lng)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-xs font-semibold text-primary transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {fleet.openInWaze}
                        <span className="sr-only">{` — ${stop.name}`}</span>
                      </a>
                    </div>
                  </li>
                );
              })}
            </ol>
          </>
        )}
        {route.unpinnedNeedingVisit > 0 && (
          <p className="text-sm text-muted">{formatText(fleet.routeUnpinned, { count: route.unpinnedNeedingVisit })}</p>
        )}
      </>
    );
  };

  return (
    <Card className="min-w-0 space-y-3" data-reveal="">
      <h2 className="flex items-center gap-2 text-base font-bold leading-tight tracking-tight text-ink">
        <RouteIcon className="h-5 w-5 text-primary" aria-hidden="true" />
        {fleet.routeTitle}
      </h2>
      <p className="max-w-prose text-sm text-muted">{fleet.routeIntro}</p>
      {renderBody()}
    </Card>
  );
}
