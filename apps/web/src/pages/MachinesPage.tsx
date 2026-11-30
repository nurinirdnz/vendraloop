import { Box } from "lucide-react";
import { EmptyState } from "../components/EmptyState";
import { useLanguage } from "../i18n/LanguageContext";

/** Machine registry route shell awaiting Phase 2 Supabase machine/slot flows. */
export function MachinesPage() {
  const { t } = useLanguage();

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">
        {t.machines.title}
      </h1>
      <EmptyState
        icon={Box}
        title={t.machines.emptyTitle}
        description={t.machines.emptyDescription}
        actionLabel={t.machines.emptyAction}
        actionTo="/settings"
      />
    </div>
  );
}
