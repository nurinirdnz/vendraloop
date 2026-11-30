import { Link } from "react-router-dom";
import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  actionTo?: string;
}

/**
 * Calm empty-state container used when no owner data has been added yet.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  actionTo,
}: EmptyStateProps) {
  return (
    <div className="rounded-lg border border-border bg-surface p-8 text-left">
      <Icon className="h-6 w-6 text-primary" aria-hidden="true" />
      <h2 className="mt-3 text-lg font-bold leading-tight tracking-tight text-ink">{title}</h2>
      <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted">{description}</p>
      {actionLabel && actionTo && (
        <div className="mt-5">
          <Link
            to={actionTo}
            className="inline-flex cursor-pointer items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {actionLabel}
          </Link>
        </div>
      )}
    </div>
  );
}
