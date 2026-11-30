import { BarChart3 } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { useLanguage } from "../i18n/LanguageContext";

/** Forecast comparison and profit insights route shell (Phase 2 analytics). */
export function InsightsPage() {
  const { t } = useLanguage();

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">
        {t.insights.title}
      </h1>
      <EmptyState
        icon={BarChart3}
        title={t.insights.emptyTitle}
        description={t.insights.emptyDescription}
        actionLabel={t.insights.emptyAction}
        actionTo="/"
      />
    </div>
  );
}
