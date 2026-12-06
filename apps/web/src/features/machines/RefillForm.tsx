import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Minus, Plus, Ruler } from "lucide-react";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { useLanguage } from "../../i18n/LanguageContext";
import { formatText } from "../../lib/format";
import {
  saveStockUpdate,
  StockChangedError,
  updateSlotDetails,
  type MachineWithSlots,
  type SlotRow,
} from "../../lib/supabase";
import { useIsDemoUser } from "../auth/demoAccount";
import { DemoViewOnlyNote } from "../auth/DemoViewOnlyNote";
import { loadMachinePlan } from "../decision/loadMachinePlans";
import {
  applySuggestions,
  buildRefillChanges,
  clampRow,
  findCapacityAsks,
  findLeftovers,
  initialRefillRows,
  refillTotals,
  rowFor,
  suggestionsBySlot,
  type CapacityAsk,
  type RefillRow,
  type RefillRows,
} from "./refill";

interface RefillFormProps {
  ownerId: string;
  machine: MachineWithSlots;
  /** Id for the panel, so the "Complete refill" button can point at it. */
  panelId: string;
  /** Called when the owner cancels or taps Done. */
  onClose: () => void;
  /** Called with the saved slots and the stock check time (ISO) after the refill is saved. */
  onSaved: (slots: SlotRow[], checkedAtIso: string) => void;
  /** Called with a slot whose capacity the owner changed after the refill. */
  onSlotChanged: (slot: SlotRow) => void;
}

const PRIMARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-white transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const SECONDARY_BUTTON =
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60";
const STEP_BUTTON =
  "inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-ink transition-colors duration-150 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40";

type PlanState = "loading" | "ready" | "error";
type AskState = "open" | "saving" | "changed" | "kept" | "error";

interface StepperProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  lessLabel: string;
  moreLabel: string;
  disabled: boolean;
  onChange: (value: number) => void;
}

/** A labelled − / number / + control for one amount. */
function Stepper({ id, label, value, min, max, lessLabel, moreLabel, disabled, onChange }: StepperProps) {
  return (
    <div role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className="text-xs font-medium text-muted">
        {label}
      </p>
      <div className="mt-1 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange(value - 1)}
          disabled={disabled || value <= min}
          aria-label={lessLabel}
          className={STEP_BUTTON}
        >
          <Minus className="h-5 w-5" aria-hidden="true" />
        </button>
        <span className="min-w-8 text-center font-display text-xl font-bold tabular-nums text-ink" aria-live="polite">
          <span className="sr-only">{label}: </span>
          {value}
        </span>
        <button
          type="button"
          onClick={() => onChange(value + 1)}
          disabled={disabled || value >= max}
          aria-label={moreLabel}
          className={STEP_BUTTON}
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * "Complete refill" panel (team feedback #9). For each slot the owner sets what
 * was left before refilling and what they actually put in. "Put in" starts at
 * the restock plan's suggestion, never more than fits. One save records what
 * sold, what was put in, and the new stock (or nothing, if it fails). Then it
 * lists items planned but not put in, and asks, for any slot marked "full" with
 * fewer items than its capacity, whether to lower that capacity. The owner
 * decides; nothing is changed on its own. Home works out the next visit again
 * from the new stock.
 */
export function RefillForm({
  ownerId,
  machine,
  panelId,
  onClose,
  onSaved,
  onSlotChanged,
}: RefillFormProps) {
  const { t } = useLanguage();
  const copy = t.refill;
  const isDemo = useIsDemoUser();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const machineAtOpen = useRef(machine);
  const touched = useRef(new Set<string>());

  const [rows, setRows] = useState<RefillRows>(() => initialRefillRows(machine.slots));
  const [planState, setPlanState] = useState<PlanState>("loading");
  const [suggestions, setSuggestions] = useState<Map<string, number>>(() => new Map());
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [asks, setAsks] = useState<CapacityAsk[] | null>(null);
  const [askStates, setAskStates] = useState<Record<string, AskState>>({});

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // Load the suggested amounts once, from the stock as it was when the form opened.
  useEffect(() => {
    let active = true;
    const opened = machineAtOpen.current;
    loadMachinePlan(ownerId, opened)
      .then((visit) => {
        if (!active) return;
        const found = suggestionsBySlot(opened.slots, visit.plan.slot_decisions);
        setSuggestions(found);
        setRows((current) => applySuggestions(opened.slots, current, found, touched.current));
        setPlanState("ready");
      })
      .catch(() => {
        if (active) setPlanState("error");
      });
    return () => {
      active = false;
    };
  }, [ownerId]);

  const slots = machine.slots;
  const changes = buildRefillChanges(slots, rows);
  const totals = refillTotals(slots, rows);
  const leftovers = findLeftovers(slots, rows, suggestions);

  const updateRow = (slot: SlotRow, patch: Partial<RefillRow>): void => {
    touched.current.add(slot.id);
    setSaveError("");
    setRows((current) => ({
      ...current,
      [slot.id]: clampRow({ ...rowFor(current, slot), ...patch }, slot.capacity),
    }));
  };

  const handleSave = async (): Promise<void> => {
    setIsSaving(true);
    setSaveError("");
    try {
      const checkedAt = await saveStockUpdate(ownerId, machine.id, changes);
      const newStock = new Map(changes.map((change) => [change.slot.id, change.newStock]));
      onSaved(
        slots.map((slot) => ({ ...slot, current_stock: newStock.get(slot.id) ?? slot.current_stock })),
        checkedAt,
      );
      setAsks(findCapacityAsks(slots, rows));
    } catch (error) {
      setSaveError(error instanceof StockChangedError ? t.grid.stockChanged : copy.saveError);
    } finally {
      setIsSaving(false);
    }
  };

  /** Lowers one slot's capacity to what fitted, after the owner says yes. */
  const changeCapacity = async ({ slot, fit }: CapacityAsk): Promise<void> => {
    const latest = slots.find((item) => item.id === slot.id) ?? slot;
    setAskStates((current) => ({ ...current, [slot.id]: "saving" }));
    try {
      const saved = await updateSlotDetails(slot.id, {
        product_name: latest.product_name,
        category: latest.category,
        capacity: fit,
        wholesale_cost_rm: latest.wholesale_cost_rm,
        retail_price_rm: latest.retail_price_rm,
      });
      onSlotChanged(saved);
      setAskStates((current) => ({ ...current, [slot.id]: "changed" }));
    } catch {
      setAskStates((current) => ({ ...current, [slot.id]: "error" }));
    }
  };

  const renderAsk = (ask: CapacityAsk) => {
    const state = askStates[ask.slot.id] ?? "open";
    if (state === "kept") return null;
    if (state === "changed") {
      return (
        <li key={ask.slot.id} className="flex items-center gap-2 text-sm font-medium text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {formatText(copy.capacityChanged, { product: ask.slot.product_name, fit: ask.fit })}
        </li>
      );
    }
    return (
      <li key={ask.slot.id} className="rounded-lg border border-border bg-surface p-3">
        <p className="text-sm leading-relaxed text-ink">
          {formatText(copy.capacityAsk, {
            fit: ask.fit,
            product: ask.slot.product_name,
            capacity: ask.slot.capacity,
          })}
        </p>
        {state === "error" && <div className="mt-2"><ErrorBanner message={copy.capacityError} /></div>}
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void changeCapacity(ask)}
            disabled={state === "saving"}
            className={PRIMARY_BUTTON}
          >
            {formatText(copy.capacityChange, { fit: ask.fit })}
          </button>
          <button
            type="button"
            onClick={() => setAskStates((current) => ({ ...current, [ask.slot.id]: "kept" }))}
            disabled={state === "saving"}
            className={SECONDARY_BUTTON}
          >
            {formatText(copy.capacityKeep, { capacity: ask.slot.capacity })}
          </button>
        </div>
      </li>
    );
  };

  return (
    <section
      id={panelId}
      aria-labelledby={`${panelId}-title`}
      className="mt-4 rounded-2xl border border-primary/25 bg-primary-soft/60 p-4"
    >
      <h3
        id={`${panelId}-title`}
        ref={headingRef}
        tabIndex={-1}
        className="text-base font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {copy.title}
      </h3>

      {asks !== null ? (
        <div className="mt-3 space-y-4">
          <p
            role="status"
            className="flex items-center gap-2 rounded-lg border border-success/25 bg-success-soft p-3 text-sm font-medium text-success"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {copy.saved}
          </p>
          {asks.length > 0 && (
            <section aria-labelledby={`${panelId}-capacity`}>
              <h4 id={`${panelId}-capacity`} className="flex items-center gap-2 text-sm font-bold text-ink">
                <Ruler className="h-4 w-4 text-primary" aria-hidden="true" />
                {copy.capacityTitle}
              </h4>
              <ul className="mt-2 space-y-2">{asks.map(renderAsk)}</ul>
            </section>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={onClose} className={PRIMARY_BUTTON}>
              {copy.done}
            </button>
            <Link
              to="/"
              className="rounded-md text-sm font-medium text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {copy.seeNextVisit}
            </Link>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{copy.intro}</p>
          <div className="mt-3" aria-live="polite">
            {planState === "loading" && <LoadingState message={copy.loadingPlan} />}
            {planState === "error" && (
              <p className="max-w-prose text-sm leading-relaxed text-muted">{copy.planUnavailable}</p>
            )}
          </div>

          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {slots.map((slot) => {
              const row = clampRow(rowFor(rows, slot), slot.capacity);
              const after = row.left + row.putIn;
              const suggested = suggestions.get(slot.id);
              const idBase = `${panelId}-${slot.id}`;
              return (
                <li key={slot.id} className="rounded-lg border border-border bg-surface p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-sm bg-slate-700 px-1.5 py-0.5 font-mono text-xs font-bold text-white">
                      {slot.selection_code}
                    </span>
                    <span className="min-w-0 break-words text-sm font-semibold text-ink">
                      {slot.product_name}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted">
                    {suggested === undefined
                      ? copy.noSuggestion
                      : formatText(copy.suggested, { qty: suggested })}
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <Stepper
                      id={`${idBase}-left`}
                      label={copy.leftLabel}
                      value={row.left}
                      min={0}
                      max={slot.capacity}
                      lessLabel={formatText(copy.lessLeft, { product: slot.product_name })}
                      moreLabel={formatText(copy.moreLeft, { product: slot.product_name })}
                      disabled={isSaving}
                      onChange={(left) => updateRow(slot, { left })}
                    />
                    <Stepper
                      id={`${idBase}-put`}
                      label={copy.putInLabel}
                      value={row.putIn}
                      min={0}
                      max={slot.capacity - row.left}
                      lessLabel={formatText(copy.putInLess, { product: slot.product_name })}
                      moreLabel={formatText(copy.putInMore, { product: slot.product_name })}
                      disabled={isSaving}
                      onChange={(putIn) => updateRow(slot, { putIn })}
                    />
                  </div>
                  <p className="mt-2 text-sm font-medium text-ink">
                    {formatText(copy.afterRefill, { stock: after, capacity: slot.capacity })}
                  </p>
                  {after < slot.capacity && after > 0 && (
                    <label
                      htmlFor={`${idBase}-full`}
                      className="mt-1 flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-1 text-sm text-ink hover:bg-slate-50"
                    >
                      <input
                        id={`${idBase}-full`}
                        type="checkbox"
                        checked={row.full}
                        onChange={(e) => updateRow(slot, { full: e.target.checked })}
                        disabled={isSaving}
                        className="h-5 w-5 shrink-0 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      />
                      {copy.fullLabel}
                    </label>
                  )}
                </li>
              );
            })}
          </ul>

          <p className="mt-4 text-sm font-semibold text-ink">
            {formatText(copy.total, { count: totals.count, cost: totals.costRm.toFixed(2) })}
          </p>

          {leftovers.length > 0 && (
            <div className="mt-3 rounded-lg border border-border bg-surface p-3">
              <p className="text-sm font-semibold text-ink">{copy.leftoverTitle}</p>
              <ul className="mt-1 space-y-0.5 text-sm text-ink">
                {leftovers.map(({ slot, qty }) => (
                  <li key={slot.id}>
                    {formatText(copy.leftoverItem, { product: slot.product_name, qty })}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted">{copy.leftoverHint}</p>
            </div>
          )}

          <div className="mt-4 space-y-3">
            {saveError && <ErrorBanner message={saveError} />}
            {isDemo && <DemoViewOnlyNote />}
            <div className="flex flex-wrap items-center gap-3">
              {!isDemo && (
                <button
                  type="button"
                  onClick={() => void handleSave()}
                  disabled={changes.length === 0 || isSaving}
                  className={PRIMARY_BUTTON}
                >
                  {isSaving ? copy.saving : copy.save}
                </button>
              )}
              <button type="button" onClick={onClose} disabled={isSaving} className={SECONDARY_BUTTON}>
                {copy.cancel}
              </button>
              {!isDemo && changes.length === 0 && !isSaving && (
                <span className="text-xs text-muted">{copy.nothingToSave}</span>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
