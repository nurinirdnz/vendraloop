import type { ReactNode } from "react";
import { cn } from "../lib/cn";

interface CardProps {
  children: ReactNode;
  className?: string;
  "data-sample"?: "true";
}

/**
 * Standard surface container: crisp border plus one very soft shadow so cards
 * lift slightly off the page, like a native mobile app.
 */
export function Card({ children, className, ...rest }: CardProps) {
  return (
    <section
      className={cn(
        "rounded-lg border border-border bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.05)] sm:p-5",
        className,
      )}
      {...rest}
    >
      {children}
    </section>
  );
}
