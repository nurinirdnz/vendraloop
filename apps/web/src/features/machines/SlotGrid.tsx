import { useEffect, useState, type RefObject } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CircleX,
  History,
  Minus,
  PackageCheck,
  Pencil,
  Plus,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { useLanguage } from "../../i18n/LanguageContext";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import {
  saveStockUpdate,
  StockChangedError,
  type SlotRow,
  type SlotStockChange,
} from "../../lib/supabase";
import { useIsDemoUser } from "../auth/demoAccount";
import { DemoViewOnlyNote } from "../auth/DemoViewOnlyNote";
import { getSlotStatus, type SlotStatus } from "./slotStatus";
import { loadStockDraft, serializeStockDraft, writeStockDraft } from "./stockDraft";

interface SlotDraft {
  stock: number;
  emptyEarlier: boolean;
}

type DraftMap = Record<string, SlotDraft>;

/** Slots in slot-code order: A1, A2, A10 (numbers compared as numbers). */
function sortByCode(slots: SlotRow[]): SlotRow[] {
  return [...slots].sort((a, b) =>
    a.selection_code.localeCompare(b.selection_code, undefined, { numeric: true }),
  );
}

function toDraftMap(slots: SlotRow[]): DraftMap {
  return Object.fromEntries(
    slots.map((slot) => [
      slot.id,
      { stock: slot.current_stock, emptyEarlier: slot.empty_earlier_flag },
    ]),
  );
}

const STATUS_STYLES: Record<SlotStatus, { card: string; badge: string; fill: string }> = {
  healthy: {
    card: "border-l-success",
    badge: "border-success/25 bg-success-soft text-success",
    fill: "bg-success",
  },
  low: {
    card: "border-l-accent",
    badge: "border-accent/25 bg-accent-soft text-accent",
    fill: "bg-accent",
  },
  empty: {
    card: "border-l-red-700",
    badge: "border-red-200 bg-red-50 text-red-800",
    fill: "bg-red-700",
  },
};

/** Status icon shown with every status colour (colour is never used alone). */
const STATUS_ICON: Record<SlotStatus, LucideIcon> = {
  healthy: CheckCircle2,
  low: AlertTriangle,
  empty: CircleX,
};

/** Order of the summary chips: problems first, so they are seen first. */
const SUMMARY_ORDER: SlotStatus[] = ["empty", "low", "healthy"];

const STEP_BUTTON =
  "inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40";

/** The "Add item" tile shown as the last, empty slot of the machine. */
interface AddItemTile {
  onClick: () => void;
  /** Whether the Add item form is open (for `aria-expanded`). */
  isOpen: boolean;
  /** Id of the Add item form panel (for `aria-controls`). */
  panelId: string;
  buttonRef: RefObject<HTMLButtonElement | null>;
}

interface SlotGridProps {
  ownerId: string;
  machineId: string;
  slots: SlotRow[];
  /** Optional "Add item" tile at the end of the grid, like an empty slot. */
  addItem?: AddItemTile;
  /** Called with the saved slots and check time (ISO) after stock is saved or confirmed. */
  onSaved?: (slots: SlotRow[], checkedAtIso: string) => void;
  /** Optional "Change" button on each item, to fix its name, prices or capacity. */
  changeItem?: {
    onClick: (slot: SlotRow) => void;
    /** Slot whose "Change" form is open (for `aria-expanded`), or null. */
    openSlotId: string | null;
    /** Id of the "Change" form panel (for `aria-controls`). */
    panelId: string;
  };
}

/** Id of an item's "Change" button, so focus can return to it when the form closes. */
export function changeItemButtonId(slotId: string): string {
  return `${slotId}-change`;
}

/**
 * 30-second stock check-in, drawn as the inside of a vending machine: a dark
 * cabinet holding one "shelf" per slot with its selection code plate, a stock
 * bar over a spiral coil, − / + buttons, a status badge (text + icon + colour)
 * and a "Ran empty earlier?" flag. Saving writes
 * the new counts to Supabase `slots`, plus `sales_logs` / `restock_logs`.
 * When nothing changed, "Stock is still the same" saves only the check time,
 * so the owner can show the numbers are up to date without changing them.
 * Unsaved counts are kept on the phone (`stockDraft.ts`) until saved or undone,
 * and closing the page with unsaved counts asks the browser to warn first.
 */
export function SlotGrid({
  ownerId,
  machineId,
  slots,
  addItem,
  onSaved,
  changeItem,
}: SlotGridProps) {
  const { t } = useLanguage();
  // The shared demo is view only: counts can be tried on screen, never saved.
  const isDemo = useIsDemoUser();
  // `saved` mirrors what is in the database; `draft` is what the owner is editing.
  const [savedSlots, setSavedSlots] = useState<SlotRow[]>(slots);
  // Unsaved counts kept on the phone from last time (tab switch, refresh, phone lock).
  const [restoredDraft] = useState(() => loadStockDraft(machineId, slots));
  const [showRestored, setShowRestored] = useState(restoredDraft !== null);
  const [draft, setDraft] = useState<DraftMap>(() => ({
    ...toDraftMap(slots),
    ...(restoredDraft ?? {}),
  }));
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [showSaved, setShowSaved] = useState(false);
  // True when the last save only confirmed the stock (no numbers changed).
  const [confirmedOnly, setConfirmedOnly] = useState(false);
  const [knownSlots, setKnownSlots] = useState<SlotRow[]>(slots);

  // The page's slots changed: an item was added or changed, or a refill was
  // saved. Show the new values. Unsaved counts on a slot are kept, unless that
  // slot's saved stock changed elsewhere (then the new saved count is shown).
  if (slots !== knownSlots) {
    setKnownSlots(slots);
    const before = new Map(savedSlots.map((slot) => [slot.id, slot]));
    setSavedSlots(sortByCode(slots));
    setDraft((current) =>
      Object.fromEntries(
        slots.map((slot) => {
          const old = before.get(slot.id);
          const editing = current[slot.id];
          const sameSaved =
            old !== undefined &&
            old.current_stock === slot.current_stock &&
            old.empty_earlier_flag === slot.empty_earlier_flag;
          if (sameSaved && editing) {
            return [slot.id, { ...editing, stock: Math.min(editing.stock, slot.capacity) }];
          }
          return [slot.id, { stock: slot.current_stock, emptyEarlier: slot.empty_earlier_flag }];
        }),
      ),
    );
  }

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

  // Keep unsaved counts on the phone so they are not lost, and clear them once saved.
  const draftSnapshot = serializeStockDraft(changes);
  useEffect(() => {
    writeStockDraft(machineId, draftSnapshot);
  }, [machineId, draftSnapshot]);

  // Warn before the page is closed or refreshed with counts not yet saved.
  const hasUnsaved = changes.length > 0;
  useEffect(() => {
    if (!hasUnsaved) return;
    const warn = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsaved]);

  const updateDraft = (slotId: string, patch: Partial<SlotDraft>) => {
    setShowSaved(false);
    setSaveError("");
    setDraft((current) => ({
      ...current,
      [slotId]: { ...current[slotId], ...patch },
    }));
  };

  const handleSave = async (): Promise<void> => {
    setIsSaving(true);
    setSaveError("");
    try {
      const checkedAt = await saveStockUpdate(ownerId, machineId, changes);
      setConfirmedOnly(changes.length === 0);
      const updated = savedSlots.map((slot) => ({
        ...slot,
        current_stock: draft[slot.id].stock,
        empty_earlier_flag: draft[slot.id].emptyEarlier,
      }));
      setSavedSlots(updated);
      setShowSaved(true);
      setShowRestored(false);
      onSaved?.(updated, checkedAt);
    } catch (error) {
      setSaveError(error instanceof StockChangedError ? t.grid.stockChanged : t.grid.saveError);
    } finally {
      setIsSaving(false);
    }
  };

  const statusCounts: Record<SlotStatus, number> = { healthy: 0, low: 0, empty: 0 };
  savedSlots.forEach((slot) => {
    statusCounts[getSlotStatus(draft[slot.id].stock, slot.capacity)] += 1;
  });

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

      {/* Live count of slots per status, updated as the owner taps. */}
      <ul className="mt-3 flex flex-wrap gap-2" aria-label={t.grid.summaryLabel}>
        {SUMMARY_ORDER.map((status) => {
          const Icon = STATUS_ICON[status];
          return (
            <li
              key={status}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                STATUS_STYLES[status].badge,
              )}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="tabular-nums">{`${statusCounts[status]} ${statusLabel[status]}`}</span>
            </li>
          );
        })}
      </ul>

      <div className="machine-cabinet mt-3">
        {/* One card per row on phones so the buttons and the count never squeeze; 2-3 columns on wider screens. */}
        <ul className="grid grid-cols-1 gap-2 rounded-2xl bg-white/70 p-2 sm:grid-cols-2 sm:gap-3 sm:p-3 xl:grid-cols-3">
          {savedSlots.map((slot) => {
            const current = draft[slot.id];
            const status = getSlotStatus(current.stock, slot.capacity);
            const isChanged =
              current.stock !== slot.current_stock ||
              current.emptyEarlier !== slot.empty_earlier_flag;
            const StatusIcon = STATUS_ICON[status];
            const flagId = `${slot.id}-empty-earlier`;
            const fillRatio = slot.capacity > 0 ? Math.min(current.stock / slot.capacity, 1) : 0;

            return (
              <li
                key={slot.id}
                className={cn(
                  "flex min-w-0 flex-col gap-2 rounded-lg border border-l-4 bg-surface p-3",
                  STATUS_STYLES[status].card,
                  isChanged
                    ? "border-y-primary border-r-primary"
                    : "border-y-border border-r-border",
                )}
              >
                {/* Top line: slot code, product name, status. */}
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 shrink-0 rounded-sm bg-slate-700 px-1.5 py-0.5 font-mono text-xs font-bold text-white">
                    {slot.selection_code}
                  </span>
                  <p className="min-w-0 flex-1 line-clamp-2 break-words text-sm font-semibold leading-snug text-ink">
                    {slot.product_name}
                  </p>
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
                      STATUS_STYLES[status].badge,
                    )}
                  >
                    <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    {statusLabel[status]}
                  </span>
                </div>

                {/* Stock bar over the spiral coil (the number below says the same in words). */}
                <div aria-hidden="true">
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={cn(
                        "stock-fill h-full w-full rounded-full",
                        STATUS_STYLES[status].fill,
                      )}
                      style={{ transform: `scaleX(${fillRatio})` }}
                    />
                  </div>
                  <div className="machine-coil mt-1" />
                </div>

                {/* - and + at the edges with the count centred between them, then Fill to full on its own line. */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateDraft(slot.id, { stock: current.stock - 1 })}
                      disabled={current.stock <= 0 || isSaving}
                      aria-label={formatText(t.grid.removeOne, {
                        product: slot.product_name,
                      })}
                      className={STEP_BUTTON}
                    >
                      <Minus className="h-5 w-5" aria-hidden="true" />
                    </button>
                    <p
                      className="flex min-w-0 flex-1 items-baseline justify-center gap-1 whitespace-nowrap"
                      aria-live="polite"
                    >
                      <span className="sr-only">
                        {formatText(t.grid.stockFor, {
                          product: slot.product_name,
                        })}
                        :{" "}
                      </span>
                      {/* `key` replays the small settle animation each time the number changes. */}
                      <span
                        key={current.stock}
                        className="count-settle inline-block font-display text-2xl font-bold leading-none tabular-nums text-ink"
                      >
                        {current.stock}
                      </span>
                      <span className="text-xs text-muted">
                        {formatText(t.grid.ofCapacity, {
                          capacity: slot.capacity,
                        })}
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={() => updateDraft(slot.id, { stock: current.stock + 1 })}
                      disabled={current.stock >= slot.capacity || isSaving}
                      aria-label={formatText(t.grid.addOne, {
                        product: slot.product_name,
                      })}
                      className={STEP_BUTTON}
                    >
                      <Plus className="h-5 w-5" aria-hidden="true" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateDraft(slot.id, { stock: slot.capacity })}
                    disabled={current.stock >= slot.capacity || isSaving}
                    aria-label={formatText(t.grid.fillFullLabel, { product: slot.product_name })}
                    className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-dashed border-primary/40 px-3 text-xs font-medium text-primary transition-colors duration-150 hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:border-border disabled:text-muted"
                  >
                    <PackageCheck className="h-4 w-4" aria-hidden="true" />
                    {t.grid.fillFull}
                  </button>
                </div>

                {/* Bottom line: "Ran empty earlier?" and Change. */}
                <div className="flex flex-wrap items-center justify-between gap-x-2">
                  <label
                    htmlFor={flagId}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md pr-1 text-xs font-medium text-ink hover:bg-slate-50"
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
                  {changeItem && (
                    <button
                      id={changeItemButtonId(slot.id)}
                      type="button"
                      onClick={() => changeItem.onClick(slot)}
                      disabled={isSaving}
                      aria-label={formatText(t.editItem.changeLabel, { product: slot.product_name })}
                      aria-expanded={changeItem.openSlotId === slot.id}
                      aria-controls={changeItem.openSlotId === slot.id ? changeItem.panelId : undefined}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      {t.editItem.change}
                    </button>
                  )}
                </div>

                {isChanged && (
                  <span className="text-xs font-medium text-primary">{t.grid.changed}</span>
                )}
              </li>
            );
          })}
          {addItem && (
            <li className="flex min-w-0">
              <button
                ref={addItem.buttonRef}
                type="button"
                onClick={addItem.onClick}
                aria-expanded={addItem.isOpen}
                aria-controls={addItem.isOpen ? addItem.panelId : undefined}
                aria-label={t.machines.addItem}
                aria-describedby={`${addItem.panelId}-hint`}
                className="flex min-h-24 w-full sm:min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-primary/40 bg-primary-soft p-3 text-center text-primary transition-colors duration-150 hover:border-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-expanded:border-primary aria-expanded:bg-primary/10"
              >
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-primary text-white">
                  <Plus className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-sm font-bold">{t.machines.addItem}</span>
                <span
                  id={`${addItem.panelId}-hint`}
                  className="max-w-[14rem] text-xs leading-snug text-primary/80"
                >
                  {t.machines.addItemTileHint}
                </span>
              </button>
            </li>
          )}
        </ul>
      </div>

      <div className="mt-4 space-y-3">
        {showRestored && hasUnsaved && (
          <p
            role="status"
            className="flex items-start gap-2 rounded-lg border border-primary/25 bg-primary-soft p-3 text-sm text-ink"
          >
            <History className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            {t.grid.draftRestored}
          </p>
        )}
        {saveError && <ErrorBanner message={saveError} />}
        {showSaved && changes.length === 0 && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {confirmedOnly ? t.grid.confirmed : t.grid.saved}
          </p>
        )}
        {isDemo && <DemoViewOnlyNote />}
        <div className="flex flex-wrap items-center gap-3">
          {!isDemo && (
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={changes.length === 0 || isSaving}
            className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSaving ? t.grid.saving : t.grid.save}
          </button>
          )}
          {!isDemo && changes.length === 0 && !isSaving && !showSaved && (
            <button
              type="button"
              onClick={() => void handleSave()}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
              {t.grid.confirmSame}
            </button>
          )}
          {changes.length > 0 && !isSaving && (
            <>
              <button
                type="button"
                onClick={() => {
                  setDraft(toDraftMap(savedSlots));
                  setSaveError("");
                  setShowRestored(false);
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
