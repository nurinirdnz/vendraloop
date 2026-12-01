import { Map } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { useLanguage } from "../i18n/LanguageContext";

/** Fleet Mode route shell. Map and route planning are built in VEN-17 (feat/ui-fleet). */
export function FleetPage() {
  const { t } = useLanguage();

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">
        {t.fleet.title}
      </h1>
      <EmptyState
        icon={Map}
        title={t.fleet.emptyTitle}
        description={t.fleet.emptyDescription}
        actionLabel={t.fleet.emptyAction}
        actionTo="/"
      />
    </div>
  );
}
