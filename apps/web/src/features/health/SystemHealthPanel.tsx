import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Server } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge, type BadgeTone } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { ApiClientError, fetchBackendHealth, fetchBackendReadiness } from "../../lib/api";
import type { ComponentStatus, HealthResponse, ReadinessResponse } from "../../types/api";

interface HealthState {
  status: "loading" | "ready" | "error";
  health: HealthResponse | null;
  readiness: ReadinessResponse | null;
  errorEn: string;
  errorMs: string;
}

/**
 * Displays live connectivity and subsystem readiness from `/api/v1/health` and
 * `/api/v1/ready`, handling loading, error, and retry states cleanly.
 */
export function SystemHealthPanel() {
  const { language, t } = useLanguage();
  const [state, setState] = useState<HealthState>({
    status: "loading",
    health: null,
    readiness: null,
    errorEn: "",
    errorMs: "",
  });

  const loadHealth = useCallback(async (signal?: AbortSignal) => {
    setState((prev) => ({ ...prev, status: "loading" }));
    try {
      const [health, readiness] = await Promise.all([
        fetchBackendHealth(signal),
        fetchBackendReadiness(signal),
      ]);
      setState({
        status: "ready",
        health,
        readiness,
        errorEn: "",
        errorMs: "",
      });
    } catch (error) {
      if (signal?.aborted) {
        return;
      }
      if (error instanceof ApiClientError) {
        setState({
          status: "error",
          health: null,
          readiness: null,
          errorEn: error.message,
          errorMs: error.messageMs,
        });
        return;
      }
      setState({
        status: "error",
        health: null,
        readiness: null,
        errorEn: "We couldn't check the server connection. Please try again.",
        errorMs: "Kami tidak dapat menyemak sambungan pelayan. Sila cuba lagi.",
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadHealth(controller.signal);
    return () => controller.abort();
  }, [loadHealth]);

  const mapComponentStatus = (componentStatus: ComponentStatus): { tone: BadgeTone; label: string } => {
    if (componentStatus === "ready") {
      return { tone: "success", label: t.health.statusReady };
    }
    if (componentStatus === "degraded") {
      return { tone: "warning", label: t.health.statusDegraded };
    }
    return { tone: "neutral", label: t.health.statusUnconfigured };
  };

  const overallTone: BadgeTone =
    state.status === "ready"
      ? state.readiness?.status === "degraded"
        ? "warning"
        : "success"
      : state.status === "error"
        ? "warning"
        : "neutral";

  const overallLabel =
    state.status === "ready"
      ? state.readiness?.status === "degraded"
        ? t.health.degraded
        : t.health.connected
      : state.status === "error"
        ? t.health.offline
        : t.health.checking;

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Server className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
            {t.health.title}
          </h2>
        </div>

        <div className="flex items-center gap-2.5">
          <StatusBadge tone={overallTone} label={overallLabel} />
          <button
            type="button"
            onClick={() => void loadHealth()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.health.refresh}</span>
          </button>
        </div>
      </div>

      <div className="mt-4">
        {state.status === "loading" && <LoadingState message={t.health.checking} />}

        {state.status === "error" && (
          <ErrorBanner
            message={language === "ms" ? state.errorMs : state.errorEn}
            retryLabel={t.errors.retry}
            onRetry={() => void loadHealth()}
          />
        )}

        {state.status === "ready" && state.health && state.readiness && (
          <dl className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-md bg-canvas p-3">
              <dt className="text-xs font-medium text-muted">{t.health.versionLabel}</dt>
              <dd className="mt-1 text-sm font-semibold text-ink">
                {state.health.version} ({state.health.environment})
              </dd>
            </div>

            {state.readiness.checks.database && (
              <div className="rounded-md bg-canvas p-3">
                <dt className="text-xs font-medium text-muted">{t.health.databaseLabel}</dt>
                <dd className="mt-1 flex items-center gap-2">
                  <StatusBadge {...mapComponentStatus(state.readiness.checks.database.status)} />
                </dd>
              </div>
            )}

            {state.readiness.checks.decision_engine_artefacts && (
              <div className="rounded-md bg-canvas p-3 sm:col-span-2">
                <dt className="text-xs font-medium text-muted">{t.health.modelLabel}</dt>
                <dd className="mt-1 flex flex-wrap items-center gap-2">
                  <StatusBadge
                    {...mapComponentStatus(state.readiness.checks.decision_engine_artefacts.status)}
                  />
                  <span className="text-xs text-muted">
                    {state.readiness.checks.decision_engine_artefacts.detail}
                  </span>
                </dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </Card>
  );
}
