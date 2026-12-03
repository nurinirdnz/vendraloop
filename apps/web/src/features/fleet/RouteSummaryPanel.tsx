import { Navigation } from "lucide-react";
import { Card } from "../../components/Card";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import type { PlannedRouteStop, RoutePlanResponse } from "../../types/api";
import { SPARKLING_WATER_SKU } from "./demoFleet";
import { buildWazeUrl } from "./routePlan";

interface RouteSummaryPanelProps {
  route: RoutePlanResponse;
  orderedStops: readonly PlannedRouteStop[];
}

/** Displays the API-computed route costs, packing items, allocations and approval status. */
export function RouteSummaryPanel({ route, orderedStops }: RouteSummaryPanelProps) {
  const { language, t } = useLanguage();
  const fleet = t.fleet;
  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "MYR" });
  const distance = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const metrics = [
    [fleet.distance, `${distance.format(route.total_distance_km)} km`],
    [fleet.travelCost, money.format(route.estimated_travel_cost_rm)],
    [fleet.emergencyCost, money.format(route.prevented_emergency_cost_rm)],
  ];
  const approval = route.approval_evaluation;

  return (
    <Card className="space-y-5" data-sample="true">
      <h2 className="text-lg font-bold tracking-tight">{fleet.routeSummary}</h2>
      {approval.tier === "tier_2_owner_approval" && (
        <div role="status" className="rounded-lg border border-accent/25 bg-accent-soft p-3 text-sm">
          <StatusBadge tone="warning" label={fleet.tierTwo} />
          <p className="mt-2 leading-relaxed">
            {language === "ms" ? approval.owner_summary_ms : approval.owner_summary_en}
          </p>
          <a
            href="#approval-inbox"
            className="mt-2 inline-flex min-h-11 items-center font-semibold text-primary underline focus-visible:outline-2 focus-visible:outline-primary"
          >
            {t.approvals.openInbox}
          </a>
        </div>
      )}
      {approval.tier === "tier_1_auto" && approval.auto_approved && (
        <div className="space-y-2 rounded-lg border border-primary/25 bg-primary-soft p-3 text-sm">
          <StatusBadge tone="success" label={t.approvals.autoApproved} />
          <p>{language === "ms" ? approval.owner_summary_ms : approval.owner_summary_en}</p>
        </div>
      )}
      <dl className="grid gap-3 sm:grid-cols-3">
        {metrics.map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-lg border border-border bg-canvas p-3">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {route.scarcity_shortages.length > 0 && (
        <div>
          <h3 className="font-semibold">{fleet.stockShortage}</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            {route.scarcity_shortages.map(({ sku_code, requested, available }) => (
              <li key={sku_code} className="break-words">
                {sku_code === SPARKLING_WATER_SKU ? fleet.sparklingWater : sku_code}
                {" · "}{fleet.available} {available} {fleet.units}
                {" · "}{fleet.requested} {requested} {fleet.units}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="font-semibold">{fleet.stops}</h3>
        {orderedStops.length === 0 ? (
          <p className="mt-2 text-sm text-muted">{fleet.emptyRoute}</p>
        ) : (
          <ol className="mt-2 divide-y divide-border border-y border-border">
            {orderedStops.map((stop) => {
              const bundled = stop.is_bundled_repair || stop.action_type === "refill_and_repair";
              const allocated = stop.allocated_units_by_sku[SPARKLING_WATER_SKU];
              const label = bundled ? fleet.bundled : stop.action_type === "repair" ? fleet.repair : fleet.refill;
              const machineNumber = stop.machine_id.startsWith("VM-") ? ` #${stop.machine_id.slice(-2)}` : "";

              return (
                <li key={stop.machine_id} className="flex min-w-0 gap-3 py-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary">{stop.sequence}</span>
                  <div className="min-w-0 space-y-2">
                    <p className="break-words text-sm font-semibold">{stop.machine_name}{machineNumber}</p>
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge tone={stop.action_type === "refill" && !bundled ? "success" : "warning"} label={label} />
                      {stop.spare_parts.map((part) => (
                        <span key={part} className="break-all rounded-full border border-border bg-canvas px-2.5 py-0.5 text-xs font-medium">{part}</span>
                      ))}
                    </div>
                    {allocated !== undefined && (
                      <p className="text-sm text-muted">{fleet.sparklingWater}: {allocated} {fleet.units}</p>
                    )}
                    <a
                      href={buildWazeUrl(stop.lat, stop.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-2 text-xs font-semibold text-primary transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {fleet.openInWaze}
                      <span className="sr-only">{` — ${stop.machine_name}`}</span>
                    </a>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Card>
  );
}
