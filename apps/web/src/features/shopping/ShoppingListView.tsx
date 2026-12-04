import { useState } from "react";
import { CheckCircle2, Copy, Lightbulb, MessageCircle, Package, Truck } from "lucide-react";
import { Card } from "../../components/Card";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import { buildWhatsAppText, buildWhatsAppUrl, type ShoppingList } from "../../lib/shopping";
import { useShoppingTicks } from "./useShoppingTicks";

type CopyStatus = "idle" | "copied" | "failed";

/** One number in the trip summary, on its own soft tile. */
const STAT_TILE = "rounded-xl bg-slate-50 p-3 ring-1 ring-black/[0.04]";

interface ShoppingListViewProps {
  list: ShoppingList;
}

/**
 * The owner's shopping list: RM cost vs. profit summary tiles with Share to
 * WhatsApp and Copy text, one card per product (two columns on wide screens)
 * with Bought / Packed pill toggles that turn green when ticked, and
 * slow-seller swap tips kept in their own section below the urgent items.
 */
export function ShoppingListView({ list }: ShoppingListViewProps) {
  const { language, t } = useLanguage();
  const copy = t.shopping;
  const { ticks, toggle } = useShoppingTicks();
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");

  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date());
  const message = buildWhatsAppText(
    list,
    {
      heading: copy.waHeading,
      itemLine: copy.waItemLine,
      totalLine: copy.waTotalLine,
      profitLine: copy.waProfitLine,
      nothingToBuy: copy.nothingToBuy,
    },
    dateLabel,
  );

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(message);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  };

  const packedCount = list.items.filter((item) => ticks[item.key]?.packed).length;
  const packedRatio = list.items.length > 0 ? packedCount / list.items.length : 0;
  const isAllPacked = list.items.length > 0 && packedCount === list.items.length;

  return (
    <div className="space-y-5">
      <Card>
        <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
          {copy.summaryTitle}
        </h2>
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <div className={STAT_TILE}>
            <dt className="text-xs text-muted">{copy.itemsLabel}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-ink">{list.totalUnits}</dd>
          </div>
          <div className={STAT_TILE}>
            <dt className="text-xs text-muted">{copy.cartonsLabel}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-ink">{list.totalCartons}</dd>
          </div>
          <div className={STAT_TILE}>
            <dt className="text-xs text-muted">{copy.costLabel}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-ink">
              RM {list.totalCostRm.toFixed(2)}
            </dd>
          </div>
          <div className={STAT_TILE}>
            <dt className="text-xs text-muted">{copy.profitLabel}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-primary">
              RM {list.totalProfitRm.toFixed(2)}
            </dd>
          </div>
        </dl>

        <div className="mt-4 flex flex-wrap gap-3">
          <a
            href={buildWhatsAppUrl(message)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {copy.shareWhatsApp}
          </a>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
            {copy.copyText}
          </button>
        </div>
        <p aria-live="polite" className="mt-2 min-h-5 text-sm">
          {copyStatus === "copied" && <span className="text-success">{copy.copied}</span>}
          {copyStatus === "failed" && <span className="text-red-700">{copy.copyFailed}</span>}
        </p>

        <details className="mt-1 text-sm">
          <summary className="cursor-pointer rounded-md font-medium text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            {copy.previewToggle}
          </summary>
          <label htmlFor="wa-message" className="mt-3 block text-xs font-medium text-muted">
            {copy.previewLabel}
          </label>
          <textarea
            id="wa-message"
            readOnly
            value={message}
            rows={Math.min(14, message.split("\n").length + 1)}
            className="mt-1 w-full rounded-md border border-border bg-canvas p-3 font-mono text-xs leading-relaxed text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
        </details>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Package className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
              {copy.listTitle}
            </h2>
          </div>
          {list.items.length > 0 && (
            <p className="text-sm text-muted">
              {formatText(copy.packedProgress, { done: packedCount, total: list.items.length })}
            </p>
          )}
        </div>

        {list.items.length > 0 && (
          <div className="mt-3">
            {/* Car-boot progress: fills as items are ticked Packed. */}
            <div aria-hidden="true" className="flex items-center gap-2">
              <Truck className="h-4 w-4 shrink-0 text-success" />
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="stock-fill h-full w-full rounded-full bg-success"
                  style={{ transform: `scaleX(${packedRatio})` }}
                />
              </div>
            </div>
            {isAllPacked && (
              <p
                role="status"
                className="mt-3 flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {copy.allPacked}
              </p>
            )}
          </div>
        )}

        {list.items.length === 0 ? (
          <p className="mt-3 text-sm leading-relaxed text-ink">{copy.nothingToBuy}</p>
        ) : (
          <ul className="mt-4 grid gap-3 lg:grid-cols-2">
            {list.items.map((item) => {
              const itemTicks = ticks[item.key] ?? { bought: false, packed: false };
              return (
                <li
                  key={item.key}
                  className={cn(
                    "flex flex-col rounded-xl border p-4 transition-colors duration-150",
                    itemTicks.packed
                      ? "border-success/30 bg-success-soft"
                      : "border-border bg-surface",
                  )}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="flex items-center gap-1.5 font-semibold text-ink">
                      {itemTicks.packed && (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-success"
                          aria-hidden="true"
                        />
                      )}
                      {item.productName}
                    </p>
                    <p className="text-sm font-semibold tabular-nums text-ink">
                      RM {item.costRm.toFixed(2)}
                    </p>
                  </div>
                  <p className="mt-0.5 text-sm text-muted">
                    {formatText(copy.itemDetail, {
                      units: item.units,
                      cartons: item.cartons,
                      pack: item.packSize,
                    })}
                  </p>
                  {item.machineNames.length > 1 && (
                    <p className="mt-0.5 text-xs text-muted">
                      {formatText(copy.forMachines, { machines: item.machineNames.join(", ") })}
                    </p>
                  )}
                  <div className="mt-auto flex flex-wrap gap-2 pt-3">
                    {(["bought", "packed"] as const).map((field) => (
                      <label
                        key={field}
                        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-surface px-3.5 text-sm font-medium text-ink transition-colors duration-150 hover:border-slate-300 has-[:checked]:border-success/40 has-[:checked]:bg-success-soft has-[:checked]:text-success has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
                      >
                        <input
                          type="checkbox"
                          checked={itemTicks[field]}
                          onChange={() => toggle(item.key, field)}
                          className="h-5 w-5 shrink-0 cursor-pointer accent-success"
                        />
                        {field === "bought" ? copy.bought : copy.packed}
                        <span className="sr-only">{item.productName}</span>
                      </label>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 max-w-prose text-xs leading-relaxed text-muted">{copy.cartonNote}</p>
      </Card>

      {list.slowSellers.length > 0 && (
        <Card>
          <div className="flex items-center gap-2.5">
            <Lightbulb className="h-5 w-5 text-accent" aria-hidden="true" />
            <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
              {copy.slowTitle}
            </h2>
          </div>
          <ul className="mt-3 space-y-2">
            {list.slowSellers.map((tip) => (
              <li key={tip.key} className="text-sm leading-relaxed text-ink">
                {formatText(copy.slowTip, { product: tip.productName, machine: tip.machineName })}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
