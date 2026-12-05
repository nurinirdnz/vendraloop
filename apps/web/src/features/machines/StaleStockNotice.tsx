import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import { machineAnchorId } from "./MachineList";
import type { StaleMachine } from "./stockAge";

interface StaleStockNoticeProps {
  machines: StaleMachine[];
}

/**
 * Warning shown above the Restock list when some machines have old stock
 * numbers, so the owner checks them before buying. Each machine links to its
 * card on the Machines page. Renders nothing when every count is recent.
 */
export function StaleStockNotice({ machines }: StaleStockNoticeProps) {
  const { t } = useLanguage();
  const copy = t.shopping;
  if (machines.length === 0) {
    return null;
  }
  return (
    <section
      aria-labelledby="stale-stock-title"
      className="flex items-start gap-3 rounded-2xl border border-accent/25 bg-accent-soft p-4 text-ink"
    >
      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
      <div className="min-w-0">
        <h2 id="stale-stock-title" className="text-sm font-bold">
          {copy.staleTitle}
        </h2>
        <p className="mt-1 max-w-prose text-sm leading-relaxed">{copy.staleBody}</p>
        <ul className="mt-2 space-y-1">
          {machines.map((machine) => (
            <li key={machine.id}>
              <Link
                to={`/machines#${machineAnchorId(machine.id)}`}
                className="rounded-md text-sm font-medium text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {formatText(copy.staleItem, { machine: machine.name, days: machine.daysAgo })}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
