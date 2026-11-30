import type { ReactNode } from "react";
import { cn } from "../lib/cn";

interface CardProps {
  children: ReactNode;
  className?: string;
  "data-sample"?: "true";
}

/**
 * Standard surface container using a crisp border without doubled shadow clutter.
 */
export function Card({ children, className, ...rest }: CardProps) {
  return (
    <section
      className={cn("rounded-lg border border-border bg-surface p-5", className)}
      {...rest}
    >
      {children}
    </section>
  );
}
