import { Card } from "../components/Card";
import { StatusBadge } from "../components/StatusBadge";
import { useLanguage } from "../i18n/LanguageContext";
import { getFrontendEnv } from "../lib/env";

/** Workspace language and environment connection settings screen. */
export function SettingsPage() {
  const { language, setLanguage, t } = useLanguage();
  const env = getFrontendEnv();

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold leading-tight tracking-tight text-ink">
        {t.settings.title}
      </h1>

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
                ? "cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                : "cursor-pointer rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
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
                ? "cursor-pointer rounded-md bg-primary px-4 py-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                : "cursor-pointer rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            }
          >
            {t.language.switchToMs}
          </button>
        </div>
      </Card>

      <Card>
        <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
          {t.settings.envSectionTitle}
        </h2>
        <dl className="mt-4 space-y-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <dt className="text-muted">{t.settings.apiEndpointLabel}</dt>
            <dd className="font-medium text-ink">{env.apiBaseUrl}</dd>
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
  );
}
