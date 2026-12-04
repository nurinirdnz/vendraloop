import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { cn } from "../lib/cn";

export type BadgeTone = "success" | "warning" | "neutral";

interface StatusBadgeProps {
  tone: BadgeTone;
  label: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  success: "bg-success-soft text-success border-success/25",
  warning: "bg-accent-soft text-accent border-accent/25",
  neutral: "bg-slate-100 text-muted border-border",
};

/**
 * Semantic status pill pairing an icon with text so colour is never the sole indicator.
 */
export function StatusBadge({ tone, label }: StatusBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        TONE_CLASSES[tone],
      )}
    >
      {tone === "success" && <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}
      {tone === "warning" && <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}
      {tone === "neutral" && <Clock className="h-3.5 w-3.5" aria-hidden="true" />}
      <span>{label}</span>
    </span>
  );
}
