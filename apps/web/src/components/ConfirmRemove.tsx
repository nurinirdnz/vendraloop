import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { ErrorBanner } from "./ErrorBanner";

/** Words for one remove control, already in the owner's language. */
export interface ConfirmRemoveCopy {
  /** First button, e.g. "Remove this item". */
  trigger: string;
  /** Question shown after the first tap, e.g. "Remove Iced Coffee from this machine?". */
  question: string;
  /** What will be deleted and that it cannot be undone. */
  warning: string;
  confirm: string;
  removing: string;
  keep: string;
  error: string;
}

interface ConfirmRemoveProps {
  copy: ConfirmRemoveCopy;
  /** Deletes the thing. Throw to show `copy.error` and keep the question open. */
  onConfirm: () => Promise<void>;
  /** Disables the first button, e.g. while the surrounding form is saving. */
  disabled?: boolean;
}

const DANGER_OUTLINE =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-red-200 bg-surface px-4 py-2 text-sm font-medium text-red-700 transition-colors duration-150 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const DANGER_SOLID =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const NEUTRAL =
  "inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Two-step remove: the first tap only asks "Remove …?" with a plain warning of
 * what gets deleted; nothing is deleted until the owner taps the red confirm
 * button. "Keep it" closes the question and returns focus to the first button.
 * While removing, both buttons are disabled so a double tap cannot repeat it.
 */
export function ConfirmRemove({ copy, onConfirm, disabled = false }: ConfirmRemoveProps) {
  const questionId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState("");
  const [focusTrigger, setFocusTrigger] = useState(false);

  useEffect(() => {
    if (isAsking) keepRef.current?.focus();
  }, [isAsking]);

  useEffect(() => {
    if (!focusTrigger) return;
    triggerRef.current?.focus();
    setFocusTrigger(false);
  }, [focusTrigger]);

  const handleConfirm = async (): Promise<void> => {
    setIsRemoving(true);
    setError("");
    try {
      await onConfirm();
    } catch {
      setError(copy.error);
      setIsRemoving(false);
    }
  };

  if (!isAsking) {
    return (
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsAsking(true)}
        disabled={disabled}
        className={DANGER_OUTLINE}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
        {copy.trigger}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-4"
    >
      <p id={questionId} className="flex items-start gap-2 text-sm font-semibold text-red-800">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {copy.question}
      </p>
      <p className="max-w-prose text-sm leading-relaxed text-ink">{copy.warning}</p>
      {error && <ErrorBanner message={error} />}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => void handleConfirm()}
          disabled={isRemoving}
          className={DANGER_SOLID}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          {isRemoving ? copy.removing : copy.confirm}
        </button>
        <button
          ref={keepRef}
          type="button"
          onClick={() => {
            setIsAsking(false);
            setError("");
            setFocusTrigger(true);
          }}
          disabled={isRemoving}
          className={NEUTRAL}
        >
          {copy.keep}
        </button>
      </div>
    </div>
  );
}
