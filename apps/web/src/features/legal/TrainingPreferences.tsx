import { useState } from "react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import { useAcceptedLegalStatus } from "./LegalAccess";
import { TRAINING_VERSION } from "./documents";
import { saveTrainingPreference } from "./legalApi";

/** Lets a private owner grant or withdraw optional future use of stock and sales records. */
export function TrainingPreferences() {
  const { t } = useLanguage();
  const legal = useAcceptedLegalStatus();
  const [draft, setDraft] = useState<boolean | null>(null);
  const [outcome, setOutcome] = useState<"idle" | "saving" | "saved" | "error">("idle");
  if (!legal || legal.status.is_demo) return null;

  const currentVersion = legal.status.training_version === TRAINING_VERSION;
  const allowed = draft ?? legal.status.training_allowed;

  const save = async (): Promise<void> => {
    if (!currentVersion || allowed === legal.status.training_allowed || outcome === "saving") return;
    setOutcome("saving");
    try {
      const status = await saveTrainingPreference(allowed);
      if (status.training_version !== TRAINING_VERSION || status.training_allowed !== allowed) {
        throw new Error("Training choice was not confirmed");
      }
      legal.updateStatus(status);
      setDraft(null);
      setOutcome("saved");
    } catch {
      setOutcome("error");
    }
  };

  return (
    <Card>
      <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">{t.legal.trainingTitle}</h2>
      <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted">{t.legal.trainingHelp}</p>
      {currentVersion ? (
        <div className="mt-4 space-y-3">
          <label className="flex min-h-11 cursor-pointer items-start gap-2 text-sm leading-relaxed text-ink">
            <input
              type="checkbox"
              checked={allowed}
              disabled={outcome === "saving"}
              onChange={(event) => {
                setDraft(event.target.checked);
                setOutcome("idle");
              }}
              className="mt-1 h-4 w-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
            {t.legal.trainingChoice}
          </label>
          <button
            type="button"
            disabled={allowed === legal.status.training_allowed || outcome === "saving"}
            onClick={() => void save()}
            className="min-h-11 cursor-pointer rounded-md bg-primary px-4 text-sm font-medium text-white hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {outcome === "saving" ? t.legal.saving : t.legal.trainingSave}
          </button>
          {outcome === "saved" && <p role="status" className="text-sm text-success">{t.legal.trainingSaved}</p>}
          {outcome === "error" && <ErrorBanner message={t.legal.trainingError} />}
        </div>
      ) : <div className="mt-4"><ErrorBanner message={t.legal.reloadError} /></div>}
    </Card>
  );
}
