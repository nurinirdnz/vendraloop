import { AuthStatusCard } from "../features/auth/AuthStatusCard";
import { DecisionPreviewPanel } from "../features/decision/DecisionPreviewPanel";
import { SystemHealthPanel } from "../features/health/SystemHealthPanel";
import { useLanguage } from "../i18n/LanguageContext";

/**
 * Primary workspace landing screen with asymmetric layout: live backend status
 * and account readiness paired with an interactive Decision Engine check.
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

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <SystemHealthPanel />
        <AuthStatusCard />
      </div>

      <DecisionPreviewPanel />
    </div>
  );
}
