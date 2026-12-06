import { Lock } from "lucide-react";
import { useLanguage } from "../../i18n/LanguageContext";

/**
 * Short grey note shown in place of a save button while the shared demo
 * account is signed in. The demo is view only (the database refuses every
 * change to it), so every visitor sees the same sample.
 */
export function DemoViewOnlyNote() {
  const { t } = useLanguage();
  return (
    <p className="flex max-w-prose items-start gap-1.5 text-sm leading-relaxed text-muted">
      <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {t.demoAccount.viewOnly}
    </p>
  );
}
