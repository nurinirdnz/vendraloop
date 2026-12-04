import { Link } from "react-router-dom";
import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  actionTo?: string;
}

/** Number of empty shelves drawn in the little machine illustration. */
const EMPTY_SHELVES = 6;

/**
 * Calm empty-state container used when no owner data has been added yet.
 * A small drawing of an empty vending machine sits beside the message
 * (decoration only), then one clear next-step link.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  actionTo,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col gap-6 rounded-2xl border border-black/[0.06] bg-surface p-6 shadow-[0_1px_2px_rgb(11_11_31/0.04),0_12px_32px_-18px_rgb(11_11_31/0.18)] text-left sm:flex-row-reverse sm:items-center sm:justify-between sm:p-8">
      <EmptyMachineDrawing />
      <div className="min-w-0">
        <Icon className="h-6 w-6 text-primary" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-bold leading-tight tracking-tight text-ink">{title}</h2>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted">{description}</p>
        {actionLabel && actionTo && (
          <div className="mt-5">
            <Link
              to={actionTo}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {actionLabel}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

/** Tiny empty vending machine: glowing sign, empty shelves with coils, pick-up tray. */
function EmptyMachineDrawing() {
  return (
    <div aria-hidden="true" className="machine-cabinet w-28 shrink-0 p-1.5! sm:w-32">
      <div className="aurora h-4 rounded-md" />
      <div className="mt-1.5 grid grid-cols-2 gap-1.5 rounded-md bg-white/70 p-1.5">
        {Array.from({ length: EMPTY_SHELVES }, (_, index) => (
          <div key={index} className="flex h-6 flex-col justify-end rounded-sm bg-white p-1">
            <div className="machine-coil" />
          </div>
        ))}
      </div>
      <div className="mx-auto mt-1.5 h-2.5 w-2/3 rounded-sm bg-slate-300" />
    </div>
  );
}
