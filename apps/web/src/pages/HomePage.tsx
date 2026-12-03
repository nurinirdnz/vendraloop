import { AuthStatusCard } from "../features/auth/AuthStatusCard";
import { DecisionPreviewPanel } from "../features/decision/DecisionPreviewPanel";
import { SystemHealthPanel } from "../features/health/SystemHealthPanel";
import { NextVisitCard } from "../features/decision/NextVisitCard";
import { useLanguage } from "../i18n/LanguageContext";

/**
 * Primary workspace landing screen: the signed-in owner's live Next visit card
 * first, then backend status and account readiness, then the sample estimate check.
 */
export function HomePage() {
  const { t } = useLanguage();

  return (
    <div className="space-y-6">
      <div className="py-2">
        <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink sm:text-3xl">
          {t.home.title}
        </h1>
        <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted sm:text-base">
          {t.home.subtitle}
        </p>
      </div>

      {/* Signed-in owners see their live Next visit first (renders nothing for guests). */}
      <NextVisitCard />

      {/* On phones the account card comes first so guests see "Sign in" right away. */}
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="min-w-0 lg:order-2">
          <AuthStatusCard />
        </div>
        <div className="min-w-0 lg:order-1">
          <SystemHealthPanel />
        </div>
      </div>

      <DecisionPreviewPanel />
    </div>
  );
}
