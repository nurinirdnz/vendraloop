import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import type { TripDetails } from "./tripDetails";

/** Machine lists up to this length open by themselves; longer ones start folded. */
const OPEN_STOP_LIST_MAX = 3;

interface TripBreakdownProps {
  /** Stops and price parts of the saved trip, or null/undefined when not available. */
  trip: TripDetails | null | undefined;
  /** Total shown on the approval (RM); the driving and stop parts add up to it. */
  totalRm: number;
  approvalId: string;
}

/**
 * Shows where an approval's price comes from (driving + stops), that stock is
 * not included, and which machines the trip visits and what each needs, so an
 * owner with many machines can tell trips apart before deciding.
 */
export function TripBreakdown({ trip, totalRm, approvalId }: TripBreakdownProps) {
  const { language, t } = useLanguage();
  const copy = t.approvals;
  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "MYR" });
  const km = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

  if (!trip) {
    return <p className="text-sm text-muted">{copy.tripUnavailable}</p>;
  }

  const stopCount = trip.stops.length;
  const actionLabels = {
    refill: copy.stopRefill,
    repair: copy.stopRepair,
    refill_and_repair: copy.stopRefillAndRepair,
  } as const;
  const costHeadingId = `${approvalId}-cost`;

  return (
    <div className="space-y-3 text-sm" data-sample={trip.isSample ? "true" : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium">
          {formatText(stopCount === 1 ? copy.tripSizeOne : copy.tripSizeMany, {
            count: stopCount,
            km: km.format(trip.distanceKm),
          })}
        </p>
        {trip.isSample && <StatusBadge tone="neutral" label={copy.sampleTrip} />}
      </div>

      <section aria-labelledby={costHeadingId} className="space-y-1">
        <h4 id={costHeadingId} className="font-medium">{copy.costTitle}</h4>
        <dl className="max-w-sm divide-y divide-border rounded-md border border-border">
          <div className="flex justify-between gap-3 px-3 py-1.5">
            <dt className="text-muted">{formatText(copy.costDriving, { km: km.format(trip.distanceKm) })}</dt>
            <dd className="tabular-nums">{money.format(trip.travelCostRm)}</dd>
          </div>
          <div className="flex justify-between gap-3 px-3 py-1.5">
            <dt className="text-muted">
              {formatText(stopCount === 1 ? copy.costStopsOne : copy.costStopsMany, { count: stopCount })}
            </dt>
            <dd className="tabular-nums">{money.format(trip.stopCostRm)}</dd>
          </div>
          <div className="flex justify-between gap-3 px-3 py-1.5 font-semibold">
            <dt>{copy.costTotal}</dt>
            <dd className="tabular-nums">{money.format(totalRm)}</dd>
          </div>
        </dl>
        <p className="max-w-prose text-xs leading-relaxed text-muted">{copy.costNote}</p>
      </section>

      {stopCount > 0 && (
        <details open={stopCount <= OPEN_STOP_LIST_MAX} className="group">
          <summary className="cursor-pointer font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            {formatText(copy.machinesTitle, { count: stopCount })}
          </summary>
          <ol className="mt-2 space-y-2">
            {trip.stops.map((stop) => (
              <li key={`${stop.sequence}-${stop.machineId}`} className="flex min-w-0 gap-2">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-bold text-primary">
                  {stop.sequence}
                </span>
                <div className="min-w-0">
                  <p className="break-words font-medium">{stop.machineName}</p>
                  <p className="break-words text-muted">
                    {actionLabels[stop.action]}
                    {stop.items > 0 && ` · ${formatText(copy.stopItems, { count: stop.items })}`}
                    {stop.spareParts.length > 0 && ` · ${formatText(copy.stopParts, { parts: stop.spareParts.join(", ") })}`}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
