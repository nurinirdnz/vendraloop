import { useState, type FormEvent } from "react";
import { Calculator } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge } from "../../components/StatusBadge";
import { useLanguage } from "../../i18n/LanguageContext";
import { ApiClientError, fetchDecisionRecommendation } from "../../lib/api";
import type { MachineDecisionSignal } from "../../types/api";

const SAMPLE_SLOT_CAPACITY = 20;

/**
 * Interactive verification form calling `POST /api/v1/decision/recommend` with
 * clearly labelled sample Malaysian slot data to confirm live Decision Engine integration.
 */
export function DecisionPreviewPanel() {
  const { language, t } = useLanguage();
  const [stockInput, setStockInput] = useState("3");
  const [emptyEarlier, setEmptyEarlier] = useState(true);
  const [validationError, setValidationError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [apiError, setApiError] = useState<{ en: string; ms: string } | null>(null);
  const [result, setResult] = useState<MachineDecisionSignal | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const parsedStock = Number(stockInput);
    if (
      !Number.isInteger(parsedStock) ||
      parsedStock < 0 ||
      parsedStock > SAMPLE_SLOT_CAPACITY
    ) {
      setValidationError(t.decision.stockError);
      return;
    }

    setValidationError("");
    setApiError(null);
    setIsLoading(true);

    try {
      const response = await fetchDecisionRecommendation({
        machine_id: "sample-vm-04",
        machine_name: "Sample Shah Alam Machine",
        horizon_days: 2,
        slots: [
          {
            sku_code: "SKU-ICED-COFFEE",
            product_name: "Iced Coffee 240ml",
            category: "coffee_tea",
            capacity: SAMPLE_SLOT_CAPACITY,
            current_stock: parsedStock,
            wholesale_cost_rm: 2.1,
            retail_price_rm: 4.5,
            observed_daily_sales_mean: 4.5,
            history_days: 5,
            empty_earlier_flag: emptyEarlier,
          },
        ],
      });
      setResult(response);
    } catch (error) {
      if (error instanceof ApiClientError) {
        setApiError({ en: error.message, ms: error.messageMs });
      } else {
        setApiError({
          en: "We couldn't prepare your stock forecast right now. Please try again.",
          ms: "Kami tidak dapat menyediakan ramalan stok anda sekarang. Sila cuba lagi.",
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Card data-sample="true">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Calculator className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
            {t.decision.title}
          </h2>
        </div>
        <StatusBadge tone="neutral" label={t.decision.sampleBadge} />
      </div>

      <p className="mt-2 max-w-prose text-xs leading-relaxed text-muted">
        {t.decision.sampleNotice}
      </p>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4" noValidate>
        <div>
          <label htmlFor="sample-stock-input" className="block text-sm font-medium text-ink">
            {t.decision.stockLabel}
          </label>
          <input
            id="sample-stock-input"
            type="number"
            min={0}
            max={SAMPLE_SLOT_CAPACITY}
            step={1}
            value={stockInput}
            onChange={(e) => setStockInput(e.target.value)}
            aria-describedby={validationError ? "sample-stock-error" : "sample-stock-help"}
            aria-invalid={Boolean(validationError)}
            className="mt-1.5 w-full max-w-xs rounded-md border border-border bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
          {validationError ? (
            <p id="sample-stock-error" role="alert" className="mt-1.5 text-xs font-medium text-red-700">
              {validationError}
            </p>
          ) : (
            <p id="sample-stock-help" className="mt-1.5 text-xs text-muted">
              {t.decision.stockHelper}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <input
            id="sample-empty-earlier"
            type="checkbox"
            checked={emptyEarlier}
            onChange={(e) => setEmptyEarlier(e.target.checked)}
            className="h-4 w-4 rounded-sm border-border text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
          <label htmlFor="sample-empty-earlier" className="text-sm text-ink">
            {t.decision.emptyFlagLabel}
          </label>
        </div>

        <button
          type="submit"
          disabled={isLoading}
          className="inline-flex cursor-pointer items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {t.decision.submitButton}
        </button>
      </form>

      <div className="mt-4 space-y-3">
        {isLoading && <LoadingState message={t.decision.loading} />}
        {apiError && (
          <ErrorBanner message={language === "ms" ? apiError.ms : apiError.en} />
        )}
        {result && !isLoading && (
          <div role="status" aria-live="polite" className="rounded-lg bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <StatusBadge
                tone={result.inference_mode === "calibrated_quantile_lgbm" ? "success" : "neutral"}
                label={
                  result.inference_mode === "calibrated_quantile_lgbm"
                    ? t.decision.modeMl
                    : t.decision.modeColdStart
                }
              />
              <span className="text-xs text-muted">{result.model_version}</span>
            </div>

            <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-xs text-muted">{t.decision.nextVisitLabel}</dt>
                <dd className="mt-0.5 text-sm font-bold text-ink">{result.next_best_visit_date}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t.decision.restockQtyLabel}</dt>
                <dd className="mt-0.5 text-sm font-bold text-ink">
                  {result.total_recommended_units} {t.decision.unitsSuffix}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t.decision.costLabel}</dt>
                <dd className="mt-0.5 text-sm font-bold text-ink">
                  RM {result.estimated_restock_cost_rm.toFixed(2)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t.decision.regretLabel}</dt>
                <dd className="mt-0.5 text-sm font-bold text-accent">
                  RM {result.total_stockout_regret_rm.toFixed(2)}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </div>
    </Card>
  );
}
