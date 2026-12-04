import type { ReactNode } from "react";
import { cn } from "../lib/cn";

interface CardProps {
  children: ReactNode;
  className?: string;
  "data-sample"?: "true";
}

/**
 * Standard surface container: solid white (text stays crisp over the galaxy
 * background), a hairline border and a soft, wide shadow so cards float
 * gently off the page, Apple-style.
 */
export function Card({ children, className, ...rest }: CardProps) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-black/[0.06] bg-surface p-4 shadow-[0_1px_2px_rgb(11_11_31/0.04),0_12px_32px_-18px_rgb(11_11_31/0.18)] sm:p-6",
        className,
      )}
      {...rest}
    >
      {children}
    </section>
  );
}
