import { Loader2 } from "lucide-react";

interface LoadingStateProps {
  message: string;
}

/**
 * Accessible loading feedback announced politely to assistive technologies.
 */
export function LoadingState({ message }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 rounded-lg border border-border bg-surface p-4 text-sm text-muted"
    >
      <Loader2 className="h-4 w-4 motion-safe:animate-spin text-primary" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
