interface LoadingStateProps {
  message: string;
}

/**
 * Accessible skeleton loading placeholder announced politely to assistive
 * technologies. Uses soft pulsing bars (`motion-safe:animate-pulse`) that fall
 * back to static bars under `prefers-reduced-motion: reduce`.
 */
export function LoadingState({ message }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="space-y-3 rounded-lg border border-border bg-surface p-4"
    >
      <div className="space-y-2.5" aria-hidden="true">
        <div className="h-4 w-2/5 rounded-md bg-slate-200/90 motion-safe:animate-pulse" />
        <div className="h-3 w-full rounded-md bg-slate-200/75 motion-safe:animate-pulse" />
        <div className="h-3 w-3/4 rounded-md bg-slate-200/75 motion-safe:animate-pulse" />
      </div>
      <p className="text-xs leading-relaxed text-muted">{message}</p>
    </div>
  );
}
