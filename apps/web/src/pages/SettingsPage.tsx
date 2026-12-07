import { Info } from "lucide-react";
import { Link } from "react-router-dom";
import { Card } from "../components/Card";
import { StatusBadge } from "../components/StatusBadge";
import { AuthStatusCard } from "../features/auth/AuthStatusCard";
import { NotificationSettings } from "../features/notifications/NotificationSettings";
import { SystemHealthPanel } from "../features/health/SystemHealthPanel";
import { TrainingPreferences } from "../features/legal/TrainingPreferences";
import { useLanguage } from "../i18n/LanguageContext";
import { getFrontendEnv } from "../lib/env";

/**
 * Settings: display language, alerts (phone alerts, quiet hours; signed in
 * only), connection details, the server status check,
 * and last the owner account (email and Sign out). Account and technical
 * details were moved here from Home so owners only see them when they look.
 */
export function SettingsPage() {
  const { language, setLanguage, t } = useLanguage();
  const env = getFrontendEnv();

  return (
    <div className="space-y-5">
      <h1
        data-reveal="load"
        className="text-2xl font-bold leading-tight tracking-tight text-ink"
      >
        {t.settings.title}
      </h1>

      <div className="space-y-5" data-reveal-group="">
        <div data-reveal="">
          <Card>
        <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
          {t.settings.languageSectionTitle}
        </h2>
        <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted">
          {t.settings.languageSectionHelp}
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => setLanguage("en")}
            aria-pressed={language === "en"}
            className={
              language === "en"
                ? "min-h-11 cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                : "min-h-11 cursor-pointer rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            }
          >
            {t.language.switchToEn}
          </button>
          <button
            type="button"
            onClick={() => setLanguage("ms")}
            aria-pressed={language === "ms"}
            className={
              language === "ms"
                ? "min-h-11 cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                : "min-h-11 cursor-pointer rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            }
          >
            {t.language.switchToMs}
          </button>
        </div>
      </Card>
        </div>

        <div data-reveal="">
          <NotificationSettings />
        </div>

        <TrainingPreferences />

        <div data-reveal="">
          <Card>
            <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
              {t.settings.envSectionTitle}
        </h2>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <dt className="text-muted">{t.settings.apiEndpointLabel}</dt>
            <dd className="break-all font-medium text-ink">{env.apiBaseUrl}</dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <dt className="text-muted">{t.settings.supabaseStatusLabel}</dt>
            <dd>
              <StatusBadge
                tone={env.isSupabaseConfigured ? "success" : "neutral"}
                label={
                  env.isSupabaseConfigured ? t.auth.statusConfigured : t.auth.statusUnconfigured
                }
              />
            </dd>
          </div>
        </dl>
      </Card>
        </div>

        <div data-reveal="">
          <Card>
            <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
              {t.howItWorks.title}
            </h2>
            <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-muted">{t.howItWorks.subtitle}</p>
            <Link
              to="/how-it-works"
              className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
              {t.howItWorks.fromInsights}
            </Link>
          </Card>
        </div>

        <div data-reveal="">
          <SystemHealthPanel />
        </div>

        <div data-reveal="">
          <AuthStatusCard />
        </div>
      </div>
    </div>
  );
}
