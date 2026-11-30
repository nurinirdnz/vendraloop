import { AlertCircle } from "lucide-react";

interface ErrorBannerProps {
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
}

/**
 * Semantic error alert with icon, plain-language copy, and optional retry button.
 */
export function ErrorBanner({ message, retryLabel, onRetry }: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 border-l-4 border-l-red-700 bg-red-50 p-4 text-sm text-red-900"
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
        <p className="max-w-prose leading-relaxed">{message}</p>
      </div>
      {onRetry && retryLabel && (
        <button
          type="button"
          onClick={onRetry}
          className="cursor-pointer rounded-md border border-red-300 bg-surface px-3 py-1.5 text-xs font-medium text-red-900 transition-colors duration-150 hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}
