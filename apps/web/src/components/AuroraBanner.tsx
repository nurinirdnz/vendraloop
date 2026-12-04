import type { ReactNode } from "react";
import { cn } from "../lib/cn";

interface AuroraBannerProps {
  /** Page title, rendered as the page's single `<h1>`. */
  title: string;
  subtitle?: string;
  /** Small line above the title, e.g. a greeting with today's date. */
  eyebrow?: ReactNode;
  /** Optional buttons or links under the subtitle. */
  children?: ReactNode;
  className?: string;
}

/**
 * Page header drawn as the lit sign panel on top of a vending machine: a light
 * aluminium edge around the pastel aurora glow, with dark text on a soft white
 * wash so it stays readable wherever the glow drifts. Purely presentational.
 */
export function AuroraBanner({ title, subtitle, eyebrow, children, className }: AuroraBannerProps) {
  return (
    <div className={cn("machine-cabinet", className)} data-reveal="load">
      <div className="aurora rounded-2xl px-5 py-7 text-ink sm:px-8 sm:py-10">
        {/* Soft white wash on the text side keeps dark text easy to read over the glow. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-[1] bg-gradient-to-r from-white/85 via-white/50 to-white/0"
        />
        {eyebrow && <p className="text-sm font-medium text-muted">{eyebrow}</p>}
        <h1 className="mt-1 max-w-xl text-3xl font-extrabold leading-[1.1] tracking-tight sm:text-4xl">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-2 max-w-prose text-base leading-relaxed text-muted">
            {subtitle}
          </p>
        )}
        {children && <div className="mt-5 flex flex-wrap gap-3">{children}</div>}
      </div>
    </div>
  );
}
