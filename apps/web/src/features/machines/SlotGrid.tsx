import { useState } from "react";
import { AlertTriangle, CheckCircle2, CircleX, Minus, Plus, RotateCcw } from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import { saveStockUpdate, type SlotRow, type SlotStockChange } from "../../lib/supabase";
import { getSlotStatus, type SlotStatus } from "./slotStatus";

interface SlotDraft {
  stock: number;
  emptyEarlier: boolean;
}

type DraftMap = Record<string, SlotDraft>;

function toDraftMap(slots: SlotRow[]): DraftMap {
  return Object.fromEntries(
    slots.map((slot) => [
      slot.id,
      { stock: slot.current_stock, emptyEarlier: slot.empty_earlier_flag },
    ]),
  );
}

const STATUS_STYLES: Record<SlotStatus, { card: string; badge: string }> = {
  healthy: {
    card: "border-l-primary",
    badge: "border-primary/25 bg-primary-soft text-primary",
  },
  low: {
    card: "border-l-accent",
    badge: "border-accent/25 bg-accent-soft text-accent",
  },
  empty: {
    card: "border-l-red-700",
    badge: "border-red-200 bg-red-50 text-red-800",
  },
};

const STEP_BUTTON =
  "inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40";

interface SlotGridProps {
  ownerId: string;
  machineId: string;
  slots: SlotRow[];
}

/**
 * 30-second stock check-in: one card per slot with − / + buttons, a status
 * badge (text + icon + colour) and a "Ran empty earlier?" flag. Saving writes
 * the new counts to Supabase `slots`, plus `sales_logs` / `restock_logs`.
 */
export function SlotGrid({ ownerId, machineId, slots }: SlotGridProps) {
  const { t } = useLanguage();
  // `saved` mirrors what is in the database; `draft` is what the owner is editing.
  const [savedSlots, setSavedSlots] = useState<SlotRow[]>(slots);
  const [draft, setDraft] = useState<DraftMap>(() => toDraftMap(slots));
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [showSaved, setShowSaved] = useState(false);

  const changes: SlotStockChange[] = savedSlots
    .filter((slot) => {
      const current = draft[slot.id];
      return (
        current.stock !== slot.current_stock || current.emptyEarlier !== slot.empty_earlier_flag
      );
    })
    .map((slot) => ({
      slot,
      newStock: draft[slot.id].stock,
      emptyEarlier: draft[slot.id].emptyEarlier,
    }));

  const updateDraft = (slotId: string, patch: Partial<SlotDraft>) => {
    setShowSaved(false);
    setSaveError("");
    setDraft((current) => ({ ...current, [slotId]: { ...current[slotId], ...patch } }));
  };

  const handleSave = async (): Promise<void> => {
    setIsSaving(true);
    setSaveError("");
    try {
      await saveStockUpdate(ownerId, machineId, changes);
      const updated = savedSlots.map((slot) => ({
        ...slot,
        current_stock: draft[slot.id].stock,
        empty_earlier_flag: draft[slot.id].emptyEarlier,
      }));
      setSavedSlots(updated);
      setShowSaved(true);
    } catch {
      setSaveError(t.grid.saveError);
    } finally {
      setIsSaving(false);
    }
  };

  const statusLabel: Record<SlotStatus, string> = {
    healthy: t.grid.statusHealthy,
    low: t.grid.statusLow,
    empty: t.grid.statusEmpty,
  };

  return (
    <section aria-labelledby={`${machineId}-grid-title`}>
      <h3 id={`${machineId}-grid-title`} className="text-base font-bold text-ink">
        {t.grid.title}
      </h3>
      <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{t.grid.hint}</p>
      <p className="mt-0.5 max-w-prose text-xs leading-relaxed text-muted">{t.grid.help}</p>

      <ul className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {savedSlots.map((slot) => {
          const current = draft[slot.id];
          const status = getSlotStatus(current.stock, slot.capacity);
          const isChanged =
            current.stock !== slot.current_stock ||
            current.emptyEarlier !== slot.empty_earlier_flag;
          const StatusIcon =
            status === "healthy" ? CheckCircle2 : status === "low" ? AlertTriangle : CircleX;
          const flagId = `${slot.id}-empty-earlier`;

          return (
            <li
              key={slot.id}
              className={cn(
                "flex min-w-0 flex-col rounded-lg border border-l-4 bg-surface p-3",
                STATUS_STYLES[status].card,
                isChanged ? "border-y-primary border-r-primary" : "border-y-border border-r-border",
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-xs font-bold text-muted">{slot.selection_code}</span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
                    STATUS_STYLES[status].badge,
                  )}
                >
                  <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  {statusLabel[status]}
                </span>
              </div>

              <p className="mt-1.5 line-clamp-2 break-words text-sm font-medium leading-snug text-ink">
                {slot.product_name}
              </p>

              <div className="mt-2 flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => updateDraft(slot.id, { stock: current.stock - 1 })}
                  disabled={current.stock <= 0 || isSaving}
                  aria-label={formatText(t.grid.removeOne, { product: slot.product_name })}
                  className={STEP_BUTTON}
                >
                  <Minus className="h-5 w-5" aria-hidden="true" />
                </button>
                <p className="min-w-0 text-center" aria-live="polite">
                  <span className="sr-only">
                    {formatText(t.grid.stockFor, { product: slot.product_name })}:{" "}
                  </span>
                  <span className="block font-display text-2xl font-bold leading-none text-ink">
                    {current.stock}
                  </span>
                  <span className="block text-xs text-muted">
                    {formatText(t.grid.ofCapacity, { capacity: slot.capacity })}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => updateDraft(slot.id, { stock: current.stock + 1 })}
                  disabled={current.stock >= slot.capacity || isSaving}
                  aria-label={formatText(t.grid.addOne, { product: slot.product_name })}
                  className={STEP_BUTTON}
                >
                  <Plus className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              <label
                htmlFor={flagId}
                className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-1 text-xs font-medium text-ink hover:bg-slate-50"
              >
                <input
                  id={flagId}
                  type="checkbox"
                  checked={current.emptyEarlier}
                  onChange={(e) => updateDraft(slot.id, { emptyEarlier: e.target.checked })}
                  disabled={isSaving}
                  className="h-5 w-5 shrink-0 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                />
                {t.grid.emptyEarlier}
              </label>

              {isChanged && (
                <span className="mt-1 text-xs font-medium text-primary">{t.grid.changed}</span>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 space-y-3">
        {saveError && <ErrorBanner message={saveError} />}
        {showSaved && changes.length === 0 && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary-soft p-3 text-sm font-medium text-primary"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t.grid.saved}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={changes.length === 0 || isSaving}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? t.grid.saving : t.grid.save}
          </button>
          {changes.length > 0 && !isSaving && (
            <>
              <button
                type="button"
                onClick={() => {
                  setDraft(toDraftMap(savedSlots));
                  setSaveError("");
                }}
                className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                {t.grid.undo}
              </button>
              <span className="text-xs text-muted">
                {formatText(t.grid.changedCount, { count: changes.length })}
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
