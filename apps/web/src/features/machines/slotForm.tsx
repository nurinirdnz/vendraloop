import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import type { TranslationDictionary } from "../../i18n/en";
import { cn } from "../../lib/cn";
import { formatText } from "../../lib/format";
import {
  SLOT_CATEGORIES,
  SLOT_LIMITS,
  type NewSlotInput,
  type SlotCategory,
} from "../../lib/supabase";

/**
 * Shared slot form pieces used by the Add Machine wizard and the
 * "Add item" form on an existing machine, so both check slots the same way
 * and both show the "sell price is lower than buy price" warning.
 */

/** One slot as the owner is typing it (all text, parsed on save). */
export interface SlotDraft {
  key: string;
  selection_code: string;
  product_name: string;
  category: SlotCategory;
  capacity: string;
  current_stock: string;
  wholesale_cost_rm: string;
  retail_price_rm: string;
}

export type SlotField = Exclude<keyof SlotDraft, "key" | "category">;
export type SlotFieldErrors = Partial<Record<SlotField, string>>;
export type SlotErrors = Record<string, SlotFieldErrors>;

/** Default capacity (units) suggested for a new slot. */
const DEFAULT_CAPACITY = "10";

let slotKeyCounter = 0;

/** Creates an empty slot draft with the given slot code, e.g. "A4". */
export function newSlotDraft(selectionCode: string): SlotDraft {
  slotKeyCounter += 1;
  return {
    key: `slot-${slotKeyCounter}`,
    selection_code: selectionCode,
    product_name: "",
    category: "chilled_beverage",
    capacity: DEFAULT_CAPACITY,
    current_stock: "",
    wholesale_cost_rm: "",
    retail_price_rm: "",
  };
}

/** Creates a draft from a saved slot, for the "Change item" form. */
export function slotDraftFromRow(row: {
  id: string;
  selection_code: string;
  product_name: string;
  category: SlotCategory;
  capacity: number;
  current_stock: number;
  wholesale_cost_rm: number;
  retail_price_rm: number;
}): SlotDraft {
  return {
    key: row.id,
    selection_code: row.selection_code,
    product_name: row.product_name,
    category: row.category,
    capacity: String(row.capacity),
    current_stock: String(row.current_stock),
    wholesale_cost_rm: row.wholesale_cost_rm.toFixed(2),
    retail_price_rm: row.retail_price_rm.toFixed(2),
  };
}

/**
 * Suggests the next free slot code after the codes a machine already has:
 * A1, A2, A3 → "A4"; 101, 102 → "103". Falls back to "A{n}" when the codes
 * have no number at the end. The owner can always change the suggestion.
 */
export function suggestNextSlotCode(existingCodes: string[]): string {
  const taken = new Set(existingCodes.map((code) => code.trim().toUpperCase()));
  const sorted = [...taken].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const match = /^(.*?)(\d+)$/.exec(sorted[sorted.length - 1] ?? "");
  const prefix = match ? match[1] : "A";
  let next = match ? Number(match[2]) + 1 : taken.size + 1;
  while (taken.has(`${prefix}${next}`)) {
    next += 1;
  }
  return `${prefix}${next}`;
}

/** Parses a whole number, or returns null for blank / decimal / invalid input. */
function parseWhole(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  return Number(trimmed);
}

/** Parses an RM amount with at most 2 decimal places, or returns null. */
function parseMoney(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const amount = Number(trimmed);
  return amount <= SLOT_LIMITS.maxPriceRm ? amount : null;
}

/**
 * Returns the RM lost on each item when the sell price is lower than the buy
 * price, or null when either price is not a valid amount yet or there is no loss.
 * This is a warning only: owners may sell below cost on purpose (for example, to clear stock).
 */
export function lossPerItemRm(costValue: string, priceValue: string): number | null {
  const cost = parseMoney(costValue);
  const price = parseMoney(priceValue);
  if (cost === null || price === null || price <= 0 || price >= cost) {
    return null;
  }
  // Round to sen to avoid floating-point noise such as 0.30000000000000004.
  return Math.round((cost - price) * 100) / 100;
}

/**
 * Validates every slot against the same limits as the database CHECK constraints.
 * `takenCodes` are slot codes already saved on the machine; reusing one is an error
 * because the database allows each code only once per machine.
 */
export function validateSlots(
  slots: SlotDraft[],
  t: TranslationDictionary,
  takenCodes: string[] = [],
): SlotErrors {
  const errors: SlotErrors = {};
  const codeCounts = new Map<string, number>();
  for (const code of takenCodes) {
    const normalised = code.trim().toUpperCase();
    codeCounts.set(normalised, (codeCounts.get(normalised) ?? 0) + 1);
  }
  for (const slot of slots) {
    const code = slot.selection_code.trim().toUpperCase();
    if (code) codeCounts.set(code, (codeCounts.get(code) ?? 0) + 1);
  }

  for (const slot of slots) {
    const slotErrors: SlotFieldErrors = {};
    const code = slot.selection_code.trim().toUpperCase();
    if (!/^[A-Z0-9-]{1,10}$/.test(code)) {
      slotErrors.selection_code = t.wizard.slotCodeError;
    } else if ((codeCounts.get(code) ?? 0) > 1) {
      slotErrors.selection_code = t.wizard.slotCodeDuplicate;
    }
    if (!slot.product_name.trim()) {
      slotErrors.product_name = t.wizard.productError;
    }
    const capacity = parseWhole(slot.capacity);
    const capacityOk =
      capacity !== null &&
      capacity >= SLOT_LIMITS.minCapacity &&
      capacity <= SLOT_LIMITS.maxCapacity;
    if (!capacityOk) {
      slotErrors.capacity = t.wizard.capacityError;
    }
    const stock = parseWhole(slot.current_stock);
    if (stock === null || (capacityOk && capacity !== null && stock > capacity)) {
      slotErrors.current_stock = t.wizard.stockError;
    }
    if (parseMoney(slot.wholesale_cost_rm) === null) {
      slotErrors.wholesale_cost_rm = t.wizard.costError;
    }
    const price = parseMoney(slot.retail_price_rm);
    if (price === null || price <= 0) {
      slotErrors.retail_price_rm = t.wizard.priceError;
    }
    if (Object.keys(slotErrors).length > 0) {
      errors[slot.key] = slotErrors;
    }
  }
  return errors;
}

/** Converts a validated draft into the numbers the database expects. */
export function toNewSlotInput(slot: SlotDraft): NewSlotInput {
  return {
    selection_code: slot.selection_code,
    product_name: slot.product_name,
    category: slot.category,
    capacity: Number(slot.capacity.trim()),
    current_stock: Number(slot.current_stock.trim()),
    wholesale_cost_rm: Number(slot.wholesale_cost_rm.trim()),
    retail_price_rm: Number(slot.retail_price_rm.trim()),
  };
}

const INPUT_CLASS =
  "mt-1.5 w-full rounded-md border bg-surface px-3 py-2.5 text-base text-ink sm:text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  help?: string;
  /** Id of an extra message outside the field (for example, a warning) to link for screen readers. */
  extraDescribedBy?: string;
  inputMode?: "text" | "numeric" | "decimal";
  autoComplete?: string;
  className?: string;
}

/** Labelled text input with optional help text and an inline error message. */
export function TextField({
  id,
  label,
  value,
  onChange,
  error,
  help,
  extraDescribedBy,
  inputMode = "text",
  autoComplete = "off",
  className,
}: TextFieldProps) {
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const describedBy = [help ? helpId : "", error ? errorId : "", extraDescribedBy ?? ""]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode={inputMode}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy || undefined}
        className={cn(INPUT_CLASS, error ? "border-red-700" : "border-border")}
      />
      {help && (
        <p id={helpId} className="mt-1.5 text-xs text-muted">
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1.5 text-xs font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

interface SlotFieldsetProps {
  /** Unique id prefix for this slot's inputs. */
  idPrefix: string;
  legend: string;
  slot: SlotDraft;
  errors: SlotFieldErrors;
  onChange: (field: keyof SlotDraft, value: string) => void;
  t: TranslationDictionary;
  /** Optional extra control in the top-right corner, such as a remove button. */
  corner?: ReactNode;
  /**
   * "edit" hides the slot code and stock fields: changing an item keeps its code,
   * and stock is counted in the stock grid. Defaults to "new".
   */
  mode?: "new" | "edit";
}

/**
 * All the inputs for one slot (code, type, product, capacity, stock, buy and
 * sell price) plus a live, non-blocking warning when the sell price is below
 * the buy price. In "edit" mode the slot code and stock are not shown.
 */
export function SlotFieldset({
  idPrefix,
  legend,
  slot,
  errors,
  onChange,
  t,
  corner,
  mode = "new",
}: SlotFieldsetProps) {
  const isNew = mode === "new";
  const fieldId = (field: string) => `${idPrefix}-${field}`;
  const loss = lossPerItemRm(slot.wholesale_cost_rm, slot.retail_price_rm);
  const lossWarningId = fieldId("loss-warning");

  const categoryLabels: Record<SlotCategory, string> = {
    chilled_beverage: t.wizard.categoryChilled,
    coffee_tea: t.wizard.categoryCoffee,
    ambient_snack: t.wizard.categorySnack,
    fresh_chilled: t.wizard.categoryFresh,
  };

  return (
    <fieldset className="relative rounded-lg border border-border bg-canvas p-4">
      <legend className="px-1 text-sm font-bold text-ink">{legend}</legend>
      {corner}

      <div className="grid grid-cols-2 gap-3">
        {isNew && (
          <TextField
            id={fieldId("code")}
            label={t.wizard.slotCodeLabel}
            value={slot.selection_code}
            onChange={(value) => onChange("selection_code", value)}
            error={errors.selection_code}
          />
        )}
        <div>
          <label htmlFor={fieldId("category")} className="block text-sm font-medium text-ink">
            {t.wizard.categoryLabel}
          </label>
          <select
            id={fieldId("category")}
            value={slot.category}
            onChange={(e) => onChange("category", e.target.value)}
            className={cn(INPUT_CLASS, "border-border")}
          >
            {SLOT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {categoryLabels[category]}
              </option>
            ))}
          </select>
        </div>
        <TextField
          id={fieldId("product")}
          label={t.wizard.productLabel}
          value={slot.product_name}
          onChange={(value) => onChange("product_name", value)}
          error={errors.product_name}
          className="col-span-2"
        />
        <TextField
          id={fieldId("capacity")}
          label={t.wizard.capacityLabel}
          inputMode="numeric"
          value={slot.capacity}
          onChange={(value) => onChange("capacity", value)}
          error={errors.capacity}
        />
        {isNew && (
          <TextField
            id={fieldId("stock")}
            label={t.wizard.stockLabel}
            inputMode="numeric"
            value={slot.current_stock}
            onChange={(value) => onChange("current_stock", value)}
            error={errors.current_stock}
          />
        )}
        <TextField
          id={fieldId("cost")}
          label={t.wizard.costLabel}
          inputMode="decimal"
          value={slot.wholesale_cost_rm}
          onChange={(value) => onChange("wholesale_cost_rm", value)}
          error={errors.wholesale_cost_rm}
        />
        <TextField
          id={fieldId("price")}
          label={t.wizard.priceLabel}
          inputMode="decimal"
          value={slot.retail_price_rm}
          onChange={(value) => onChange("retail_price_rm", value)}
          error={errors.retail_price_rm}
          extraDescribedBy={loss !== null ? lossWarningId : undefined}
        />
      </div>
      {/* Always mounted so screen readers announce the warning when it appears. */}
      <div role="status">
        {loss !== null && (
          <p
            id={lossWarningId}
            className="mt-3 flex items-start gap-2 rounded-md border border-accent/25 bg-accent-soft p-3 text-sm leading-relaxed text-accent"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{formatText(t.wizard.priceBelowCostWarning, { loss: loss.toFixed(2) })}</span>
          </p>
        )}
      </div>
    </fieldset>
  );
}
