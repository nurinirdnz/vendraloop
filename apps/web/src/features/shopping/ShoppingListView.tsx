import { useState } from "react";
import {
  CheckCircle2,
  Clock,
  Copy,
  Lightbulb,
  MessageCircle,
  Package,
  PackageOpen,
  Truck,
} from "lucide-react";
import { Card } from "../../components/Card";
import { listFromItems, planWithinBudget } from "../decision/budgetPlan";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import {
  buildWhatsAppText,
  buildWhatsAppUrl,
  type ShoppingItem,
  type ShoppingList,
} from "../../lib/shopping";
import { parseBudgetText, useSavedBudget } from "./useSavedBudget";
import { useShoppingTicks } from "./useShoppingTicks";
import { useIsDemoUser } from "../auth/demoAccount";
import { DemoViewOnlyNote } from "../auth/DemoViewOnlyNote";

type CopyStatus = "idle" | "copied" | "failed";

/** One number in the trip summary, on its own soft tile. */
const STAT_TILE = "rounded-xl bg-slate-50 p-3 ring-1 ring-black/[0.04]";

interface ShoppingListViewProps {
  list: ShoppingList;
  /** Estimated profit at risk per SKU (RM), from `riskBySku`; used to pick what to buy first. */
  riskRm: Map<string, number>;
  /** Signed-in owner, whose budget is saved to their account. */
  ownerId: string;
}

/**
 * The owner's shopping list: an optional RM budget box, RM cost vs. profit
 * summary tiles with Share to WhatsApp and Copy text, one card per product
 * (two columns on wide screens) with Bought / Packed pill toggles that turn
 * green when ticked, and slow-seller swap tips below the urgent items.
 *
 * With a budget, items split into "Buy first" and "Can wait"; the tiles,
 * packing progress and WhatsApp message then cover "Buy first" only.
 * An empty budget box shows the full list, as before. The budget is saved to
 * the owner's account (with a copy on this phone) by `useSavedBudget`.
 */
export function ShoppingListView({ list, riskRm, ownerId }: ShoppingListViewProps) {
  const { language, t } = useLanguage();
  const copy = t.shopping;
  const { ticks, toggle } = useShoppingTicks();
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");
  // The shared demo is view only: a budget can be tried here but is not kept.
  const isDemo = useIsDemoUser();
  const { budgetText, setBudgetText, saveStatus } = useSavedBudget(ownerId, !isDemo);

  const budgetValue = parseBudgetText(budgetText);
  const isBudgetInvalid = budgetValue === "invalid";
  const budgetPlan =
    budgetValue !== null && budgetValue !== "invalid"
      ? planWithinBudget(list, riskRm, budgetValue)
      : null;
  // What the owner buys on this trip: "Buy first" with a budget, otherwise everything.
  const tripList = budgetPlan
    ? listFromItems(
        budgetPlan.buyNow.map((pick) => pick.item),
        list,
      )
    : list;

  const locale = language === "ms" ? "ms-MY" : "en-MY";
  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date());
  const message = buildWhatsAppText(
    tripList,
    {
      heading: copy.waHeading,
      itemLine: copy.waItemLine,
      totalLine: copy.waTotalLine,
      profitLine: copy.waProfitLine,
      // With a budget, an empty trip means "budget too small", not "nothing needed".
      nothingToBuy: budgetPlan ? copy.buyFirstNone : copy.nothingToBuy,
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

  const packedCount = tripList.items.filter((item) => ticks[item.key]?.packed).length;
  const packedRatio = tripList.items.length > 0 ? packedCount / tripList.items.length : 0;
  const isAllPacked = tripList.items.length > 0 && packedCount === tripList.items.length;

  /**
   * Why the item is on the list, from the fewest days until any of its slots
   * runs out (days). Under 1 day reads as "today"; 0 means a slot is empty now.
   * Returns the words and whether they are urgent (shown in amber).
   */
  const runsOutReason = (daysToEmpty: number): { text: string; isUrgent: boolean } => {
    if (daysToEmpty <= 0) return { text: copy.runsOutNow, isUrgent: true };
    if (daysToEmpty < 1) return { text: copy.runsOutToday, isUrgent: true };
    return {
      text: formatText(copy.runsOutInDays, { days: Math.round(daysToEmpty) }),
      isUrgent: false,
    };
  };

  /** Product cards with Bought / Packed toggles, for the full list or one budget group. */
  const renderItems = (items: ShoppingItem[]) => (
    <ul className="mt-4 grid gap-3 lg:grid-cols-2">
      {items.map((item) => {
        const itemTicks = ticks[item.key] ?? { bought: false, packed: false };
        const reason = runsOutReason(item.daysToEmpty);
        // Whole cartons usually hold more than the machines need this visit.
        const sparePieces = item.cartons * item.packSize - item.units;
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
            <p
              className={cn(
                "mt-1 flex items-center gap-1.5 text-sm",
                reason.isUrgent ? "font-medium text-accent" : "text-muted",
              )}
            >
              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
              {reason.text}
            </p>
            {sparePieces > 0 && (
              <p className="mt-0.5 flex items-start gap-1.5 text-xs leading-relaxed text-muted">
                <PackageOpen className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {formatText(copy.sparePieces, { spare: sparePieces })}
              </p>
            )}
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
  );

  return (
    <div className="space-y-5">
      <Card>
        <h2 className="text-lg font-bold leading-tight tracking-tight text-ink">
          {copy.summaryTitle}
        </h2>
        {list.items.length > 0 && (
          <div className="mt-4 max-w-xs">
            <label htmlFor="shopping-budget" className="block text-sm font-medium text-ink">
              {copy.budgetLabel}
            </label>
            <input
              id="shopping-budget"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={budgetText}
              onChange={(event) => setBudgetText(event.target.value)}
              aria-describedby="shopping-budget-help"
              aria-invalid={isBudgetInvalid}
              className="mt-1 min-h-11 w-full rounded-md border border-border bg-surface px-3 py-2 text-base tabular-nums text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
            <p
              id="shopping-budget-help"
              className={cn("mt-1 text-xs leading-relaxed", isBudgetInvalid ? "text-red-700" : "text-muted")}
            >
              {isBudgetInvalid ? copy.budgetInvalid : copy.budgetHint}
            </p>
            {isDemo && (
              <div className="mt-1">
                <DemoViewOnlyNote />
              </div>
            )}
            <p aria-live="polite" className="mt-1 min-h-5 text-xs">
              {saveStatus === "saved" && (
                <span className="inline-flex items-center gap-1 text-success">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {copy.budgetSaved}
                </span>
              )}
              {saveStatus === "failed" && <span className="text-accent">{copy.budgetSaveFailed}</span>}
            </p>
          </div>
        )}
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <div className={STAT_TILE}>
            <dt className="text-xs text-muted">{copy.itemsLabel}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-ink">{tripList.totalUnits}</dd>
          </div>
          <div className={STAT_TILE}>
            <dt className="text-xs text-muted">{copy.cartonsLabel}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-ink">{tripList.totalCartons}</dd>
          </div>
          <div className={STAT_TILE}>
            <dt className="text-xs text-muted">{copy.costLabel}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-ink">
              RM {tripList.totalCostRm.toFixed(2)}
            </dd>
          </div>
          <div className={STAT_TILE}>
            <dt className="text-xs text-muted">{copy.profitLabel}</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-primary">
              RM {tripList.totalProfitRm.toFixed(2)}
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
          {tripList.items.length > 0 && (
            <p className="text-sm text-muted">
              {formatText(copy.packedProgress, { done: packedCount, total: tripList.items.length })}
            </p>
          )}
        </div>

        {tripList.items.length > 0 && (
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
        ) : budgetPlan ? (
          <>
            <section aria-labelledby="buy-first-title" className="mt-4">
              <h3 id="buy-first-title" className="text-base font-semibold leading-tight text-ink">
                {copy.buyFirstTitle}
              </h3>
              <p className="mt-1 text-sm tabular-nums text-muted">
                {formatText(copy.budgetUsed, {
                  used: budgetPlan.buyNowCostRm.toFixed(2),
                  budget: budgetPlan.budgetRm.toFixed(2),
                  left: budgetPlan.leftoverRm.toFixed(2),
                })}
              </p>
              {budgetPlan.buyNow.length === 0 ? (
                <p className="mt-3 text-sm leading-relaxed text-ink">{copy.buyFirstNone}</p>
              ) : (
                renderItems(budgetPlan.buyNow.map((pick) => pick.item))
              )}
            </section>
            {budgetPlan.buyLater.length > 0 && (
              <section aria-labelledby="can-wait-title" className="mt-6 border-t border-border pt-5">
                <h3 id="can-wait-title" className="text-base font-semibold leading-tight text-ink">
                  {copy.canWaitTitle}
                </h3>
                <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">
                  {budgetPlan.riskLeftRm > 0
                    ? formatText(copy.canWaitRisk, { risk: budgetPlan.riskLeftRm.toFixed(2) })
                    : copy.canWaitNoRisk}
                </p>
                {renderItems(budgetPlan.buyLater.map((pick) => pick.item))}
              </section>
            )}
          </>
        ) : (
          renderItems(list.items)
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
