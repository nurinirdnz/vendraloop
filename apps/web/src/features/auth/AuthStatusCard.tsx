import { ShieldCheck } from "lucide-react";
import { Card } from "../../components/Card";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { getSupabaseClient } from "../../lib/supabase";

/**
 * Displays Supabase Authentication readiness for multi-owner workspace isolation.
 */
export function AuthStatusCard() {
  const { t } = useLanguage();
  const isConfigured = getSupabaseClient() !== null;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
            {t.auth.title}
          </h2>
        </div>
        <StatusBadge
          tone={isConfigured ? "success" : "neutral"}
          label={isConfigured ? t.auth.statusConfigured : t.auth.statusUnconfigured}
        />
      </div>
      <p className="mt-3 max-w-prose text-sm leading-relaxed text-muted">
        {isConfigured ? t.auth.configuredNote : t.auth.unconfiguredNote}
      </p>
    </Card>
  );
}
